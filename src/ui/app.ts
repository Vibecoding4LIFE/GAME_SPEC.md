// App controller: owns the router, the active Session, and maps room phases to screens.
import { getSettings, onSettings } from '../core/app-settings';
import { loadProfile, randomProfile, saveProfile } from '../core/profile';
import type { Profile, RoomState } from '../core/types';
import type { Session, SessionFactory } from '../net/session-api';
import { getSessionFactory, isMock } from '../app-session';
import { audio } from '../audio';
import { setLang, t } from '../i18n';
import { createGameStage } from './game-stage';
import { mascot } from './mascot';
import { floatReaction } from './reactions';
import { Router, type Screen } from './router';
import { createCountdownScreen } from './screens/countdown';
import { createFinalScreen } from './screens/final';
import { createInfoPage, createLoadingScreen, createMessageScreen } from './screens/info';
import { createIntroScreen } from './screens/intro';
import { createJoinScreen } from './screens/join';
import { createLobbyScreen } from './screens/lobby';
import { createProfileScreen } from './screens/profile';
import { createResultsScreen } from './screens/results';
import { createStartScreen } from './screens/start';
import { createTransitionScreen } from './screens/transition';
import { openSettings } from './settings-modal';
import { setBanner, toast } from './toast';
import { inviteUrl } from './qr';
import { isDebug } from './debug';

const DENIED_KEYS = ['password', 'full', 'kicked', 'version', 'started'];

export class App {
  private factory: Promise<SessionFactory> = getSessionFactory();
  private session: Session | null = null;
  private offs: (() => void)[] = [];
  private screenKey = '';
  private rerender: (() => void) | null = null;
  private prevIds = new Set<string>();
  private prevLeader = '';
  stageGameId: string | undefined;
  /** Debug menu hook: called whenever the session or its state changes. */
  onUpdate?: () => void;
  get activeSession(): Session | null { return this.session; }

  constructor(private router: Router) {
    onSettings((s, changed) => { if (changed.includes('lang')) { setLang(s.lang); this.rerender?.(); if (this.session) { this.screenKey = ''; this.sync(this.session.state!); } } });
  }

  // ---- boot -------------------------------------------------------------------
  async boot(): Promise<void> {
    const q = new URLSearchParams(location.search);
    const dbg = q.get('screen');
    const code = (q.get('r') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (!dbg && !q.get('auto')) {
      const loading = createLoadingScreen();
      this.router.show(loading);
      const t0 = performance.now();
      const anim = setInterval(() => loading.progress(Math.min(0.95, (performance.now() - t0) / 1100)), 50);
      await Promise.all([this.factory, new Promise((r) => setTimeout(r, 900))]);
      clearInterval(anim); loading.progress(1);
      await new Promise((r) => setTimeout(r, 120));
    }
    if (dbg) return this.debugScreen(dbg);
    if (q.get('auto') === 'create') return void this.create(true);
    if (q.get('auto') === 'join') return void this.join(code || 'ABC234', true);
    if (code.length === 6) return void this.join(code);
    this.goStart();
  }

  private debugScreen(name: string): void {
    const back = () => this.goStart();
    if (name === 'settings') { this.goStart(); openSettings(); }
    else if (name === 'controls') { this.goStart(); void import('./controls-editor').then((m) => m.openControlEditor(new URLSearchParams(location.search).get('game') ?? undefined)); }
    else if (name === 'profile') this.showProfile(null, t('profile.save'), () => back(), back);
    else if (name === 'join') this.showJoin();
    else if (name === 'loading') { const l = createLoadingScreen(); l.progress(0.62); this.router.show(l); }
    else if (name === 'howto' || name === 'leaderboards' || name === 'stats') this.router.show(createInfoPage(name, back));
    else if (name === 'denied') this.showDenied('password');
    else this.goStart();
  }

  // ---- start & navigation -------------------------------------------------------
  goStart(): void {
    this.endSession();
    mascot.hide();
    const a = this.stageGameId = undefined;
    void a;
    const build = () => this.router.show(createStartScreen({
      me: loadProfile(),
      create: () => void this.create(), join: () => this.showJoin(),
      leaderboards: () => this.router.show(createInfoPage('leaderboards', () => this.goStart()), { wipe: true }),
      stats: () => this.router.show(createInfoPage('stats', () => this.goStart()), { wipe: true }),
      howto: () => this.router.show(createInfoPage('howto', () => this.goStart()), { wipe: true }),
      settings: () => openSettings(),
      profile: () => this.showProfile(loadProfile(), t('profile.save'), () => this.goStart(), () => this.goStart()),
    }), { wipe: true });
    this.rerender = build;
    history.replaceState(null, '', isMock() ? location.search.replace(/[?&]r=\w+/, '') || location.pathname : location.pathname);
    build();
  }

  private showProfile(initial: Profile | null, label: string, done: (p: Profile) => void, back: () => void): void {
    const build = () => this.router.show(createProfileScreen({ initial, submitLabel: label, onBack: back, onDone: (p) => { saveProfile(p); done(p); } }), { wipe: true });
    this.rerender = build; build();
  }

  private showJoin(error?: string, needPassword = false, code?: string): void {
    const build = () => this.router.show(createJoinScreen({ error, needPassword, code, onBack: () => this.goStart(), onJoin: (c, pw) => void this.join(c, false, pw) }), { wipe: true });
    this.rerender = build; build();
  }

  private showDenied(reason: string): void {
    this.endSession();
    const msg = DENIED_KEYS.includes(reason) ? reason : 'generic';
    const emoji = { password: '🔒', full: '🚪', kicked: '👢', version: '🔄', started: '🎬', generic: '😕' }[msg] ?? '😕';
    const build = () => this.router.show(createMessageScreen({ emoji, title: t(`denied.${msg}.title`), text: t(`denied.${msg}.text`), action: t('denied.back'), onAction: () => this.goStart() }), { wipe: true });
    this.rerender = build; build();
  }

  private withProfile(next: (p: Profile) => void, auto = false): void {
    const p = loadProfile();
    if (p) return next(p);
    if (auto) { const r = randomProfile(); saveProfile(r); return next(r); }
    this.showProfile(null, t('profile.continue'), next, () => this.goStart());
  }

  private showLoading(): void { const l = createLoadingScreen(); l.progress(0.7); this.router.show(l, { wipe: true }); this.rerender = null; }

  // ---- create / join -----------------------------------------------------------
  async create(auto = false): Promise<void> {
    this.withProfile(async (profile) => {
      this.showLoading();
      try { this.attach(await (await this.factory).create(profile)); } catch (e) { this.fail(e); }
    }, auto);
  }

  async join(code: string, auto = false, password?: string): Promise<void> {
    this.withProfile(async (profile) => {
      this.showLoading();
      try { this.attach(await (await this.factory).join(code, profile, password)); } catch (e) { this.fail(e, code); }
    }, auto);
  }

  private fail(e: unknown, code?: string): void {
    const msg = e instanceof Error ? e.message : String(e);
    const reason = DENIED_KEYS.find((k) => msg.includes(k));
    if (reason === 'password') return this.showJoin(t('denied.password.text'), true, code);
    if (reason) return this.showDenied(reason);
    if (code) return this.showJoin(t('join.notFound'), false, code);
    toast(t('err.generic'), 'bad'); this.goStart();
  }

  // ---- session -------------------------------------------------------------------
  private attach(s: Session): void {
    this.endSession();
    this.session = s;
    if (isDebug()) (window as unknown as { __s?: Session }).__s = s; // test/debug hook (?debug=1, remembered in sessionStorage)
    this.rerender = null;
    if (!isMock()) history.replaceState(null, '', inviteUrl(s.code));
    this.offs.push(
      s.on('state', (st) => this.sync(st)),
      s.on('status', (st) => this.onStatus(st)),
      s.on('denied', (r) => this.showDenied(r)),
      s.on('react', (from, emoji) => { if (from === s.me) return; floatReaction(emoji, s.state?.players.find((p) => p.id === from)?.name); }),
    );
    this.onStatus(s.status);
    this.prevIds = new Set(); this.prevLeader = ''; this.screenKey = '';
    if (s.state) this.sync(s.state);
    this.onUpdate?.();
  }

  private onStatus(st: string): void {
    if (st === 'reconnecting') setBanner(t('conn.reconnecting'), 'warn');
    else if (st === 'closed' && this.session) { setBanner(null); this.showDenied('generic'); }
    else setBanner(null);
  }

  private endSession(): void {
    this.offs.forEach((o) => o()); this.offs = [];
    const s = this.session; this.session = null;
    if (s) void s.leave().catch(() => undefined);
    setBanner(null); this.screenKey = '';
    audio.setIntensity(0);
    this.onUpdate?.();
  }

  async leave(): Promise<void> { this.goStart(); }

  private keyFor(s: RoomState): string {
    switch (s.phase) {
      case 'lobby': return 'lobby';
      case 'countdown': return `cd:${s.matchId}`;
      case 'intro': return `intro:${s.matchId}:${s.round}`;
      case 'practice': case 'playing': return `game:${s.matchId}:${s.round}:${s.phase}`;
      case 'results': return `res:${s.matchId}:${s.round}`;
      case 'transition': return `tr:${s.matchId}:${s.round}`;
      case 'final': return `final:${s.matchId}`;
    }
  }

  private build(s: RoomState): Screen {
    const sess = this.session!;
    this.stageGameId = undefined;
    switch (s.phase) {
      case 'lobby': return createLobbyScreen(sess, { leave: () => void this.leave() });
      case 'countdown': return createCountdownScreen(sess);
      case 'intro': return createIntroScreen(sess);
      case 'practice': case 'playing': this.stageGameId = s.playlist[s.round]; return createGameStage(sess);
      case 'results': return createResultsScreen(sess);
      case 'transition': return createTransitionScreen(sess);
      case 'final': return createFinalScreen(sess, { leave: () => void this.leave() });
    }
  }

  private sync(s: RoomState): void {
    if (!this.session) return;
    this.onUpdate?.();
    const key = this.keyFor(s);
    this.commentate(s, key);
    if (key === this.screenKey) { this.router.current?.update?.(s); return; }
    const first = this.screenKey === '';
    this.screenKey = key;
    this.router.show(this.build(s), { wipe: !first });
  }

  /** Moderator comments on events. */
  private commentate(s: RoomState, key: string): void {
    const me = this.session!.me;
    const ids = new Set(s.players.map((p) => p.id));
    if (this.prevIds.size && s.phase === 'lobby') {
      for (const p of s.players) if (!this.prevIds.has(p.id) && p.id !== me) mascot.say(t('mascot.joined', { name: p.name }), { ms: 2600 });
    }
    if (!this.prevIds.size && s.phase === 'lobby') setTimeout(() => mascot.say(t('mascot.welcome')), 600);
    this.prevIds = ids;
    if (key === this.screenKey) return;
    const ranked = [...s.players].filter((p) => !p.spectator).sort((a, b) => (s.totals[b.id] ?? 0) - (s.totals[a.id] ?? 0));
    const [a, b] = ranked;
    if (s.phase === 'countdown') mascot.say(t('mascot.go'), { ms: 2500 });
    else if (s.phase === 'results' && a) {
      const rec = s.history[s.history.length - 1];
      const win = rec?.ranking.placements.find((p) => p.place === 1);
      const wn = s.players.find((p) => p.id === win?.playerId)?.name;
      const gap = b ? (s.totals[a.id] ?? 0) - (s.totals[b.id] ?? 0) : 99;
      let line = wn ? t('mascot.roundWin', { name: wn }) : '';
      const lead = gap <= 3 && b ? t('mascot.close', { a: a.name, b: b.name }) : this.prevLeader && this.prevLeader !== a.id ? t('mascot.newLeader', { a: a.name }) : t('mascot.leads', { a: a.name });
      this.prevLeader = a.id;
      setTimeout(() => mascot.say(`${line ? line + ' ' : ''}${lead}`), 3200);
    } else if (s.phase === 'final' && a) {
      const top = ranked.filter((p) => (s.totals[p.id] ?? 0) === (s.totals[a.id] ?? 0)).map((p) => p.name); // tie for 1st: name everybody
      setTimeout(() => mascot.say(top.length > 1 ? t('mascot.finalTie', { names: top.slice(0, -1).join(', ') + t('final.and') + top[top.length - 1] }) : t('mascot.final', { name: a.name })), 2600);
    }
    else if (s.phase === 'intro' && s.round === s.playlist.length - 1 && s.settings.finalDouble) mascot.say(t('mascot.double'));
    void getSettings;
  }
}
