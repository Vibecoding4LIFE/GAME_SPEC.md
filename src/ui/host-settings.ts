// Host settings panel. Everyone sees the values live; only the host can edit (fieldset[disabled] for others).
import type { Category, RoomSettings, RoomState } from '../core/types';
import { ALL_CATEGORIES, DEFAULT_SETTINGS } from '../core/defaults';
import type { Session } from '../net/session-api';
import { t } from '../i18n';
import { audio } from '../audio';
import { h } from './dom';
import { btn, openSheet, seg, stepper, textField, toggle, type Field } from './kit';
import { pickableGames } from './catalog';

export const CAT_EMOJI: Record<Category, string> = { action: '⚡', race: '🏁', arena: '🥊', brain: '🧠', memory: '🎵', creative: '🎨' };
export const CAT_SYM: Record<Category, string> = { action: '▲', race: '●', arena: '■', brain: '◆', memory: '★', creative: '✚' };

export interface SettingsPanel { el: HTMLElement; update(s: RoomSettings, isHost: boolean): void }

function parseQuestions(txt: string): RoomSettings['customQuestions'] {
  return txt.split('\n').map((l) => l.split('|').map((x) => x.trim()).filter(Boolean)).filter((p) => p.length >= 3).slice(0, 100)
    .map((p) => ({ q: p[0], a: p.slice(1, 5), correct: 0 }));
}
const questionsToText = (q: RoomSettings['customQuestions']): string => q.map((x) => [x.q, x.a[x.correct], ...x.a.filter((_, i) => i !== x.correct)].join(' | ')).join('\n');

export function createSettingsPanel(session: Pick<Session, 'updateSettings'>): SettingsPanel {
  const ups: ((s: RoomSettings) => void)[] = [];
  let cur: RoomSettings = DEFAULT_SETTINGS;
  const patch = (p: Partial<RoomSettings>) => session.updateSettings(p);
  const reg = <T,>(f: Field<T>, get: (s: RoomSettings) => T): HTMLElement => { ups.push((s) => f.set(get(s))); return f.el; };

  // --- Spielablauf
  const rounds = reg(seg<number>(t('hs.rounds'), [3, 5, 10, 25].map((n) => ({ value: n, label: n === 25 ? t('hs.all') : String(n) })), cur.rounds, (v) => patch({ rounds: v })), (s) => s.rounds);
  const durKind = (d: RoomSettings['duration']): string => (typeof d === 'number' ? 'custom' : d);
  const durSeg = seg<string>(t('hs.duration'), [{ value: 'short', label: t('hs.short') }, { value: 'normal', label: t('hs.normal') }, { value: 'long', label: t('hs.long') }, { value: 'custom', label: t('hs.custom') }], durKind(cur.duration),
    (v) => patch({ duration: v === 'custom' ? 45 : (v as 'short' | 'normal' | 'long') }));
  const durStep = stepper(t('hs.seconds'), typeof cur.duration === 'number' ? cur.duration : 45, 15, 180, (v) => patch({ duration: v }), (v) => `${v} s`, 5);
  const durWrap = h('div', null, durSeg.el, durStep.el);
  ups.push((s) => { durSeg.set(durKind(s.duration)); durWrap.classList.toggle('hide-second', typeof s.duration !== 'number'); durStep.el.hidden = typeof s.duration !== 'number'; if (typeof s.duration === 'number') durStep.set(s.duration); });
  const pts = [0, 1, 2].map((i) => stepper(t('hs.place', { n: i + 1 }), cur.pointsPerPlace[i] ?? 0, 0, 50, (v) => { const a = [...cur.pointsPerPlace]; a[i] = v; patch({ pointsPerPlace: a }); }));
  pts.forEach((f, i) => ups.push((s) => f.set(s.pointsPerPlace[i] ?? 0)));
  const presets: Record<string, number[]> = { std: DEFAULT_SETTINGS.pointsPerPlace, lin: [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1], win: [10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  const presetSeg = seg<string>(t('hs.points'), [{ value: 'std', label: t('hs.pStd') }, { value: 'lin', label: t('hs.pLin') }, { value: 'win', label: t('hs.pWin') }], 'std', (v) => patch({ pointsPerPlace: presets[v] }));
  ups.push((s) => { const m = Object.entries(presets).find(([, a]) => a.join() === s.pointsPerPlace.join()); presetSeg.set(m ? m[0] : ''); });
  const finalDouble = reg(toggle(t('hs.finalDouble'), cur.finalDouble, (v) => patch({ finalDouble: v })), (s) => s.finalDouble);
  const comeback = reg(toggle(t('hs.comeback'), cur.comebackBonus, (v) => patch({ comebackBonus: v }), t('hs.comebackHint')), (s) => s.comebackBonus);
  const winSeg = seg<'rounds' | 'firstTo'>(t('hs.win'), [{ value: 'rounds', label: t('hs.winRounds') }, { value: 'firstTo', label: t('hs.winFirst') }], cur.win.kind, (v) => patch({ win: v === 'rounds' ? { kind: 'rounds' } : { kind: 'firstTo', points: 50 } }));
  const winPts = stepper(t('hs.winPoints'), cur.win.kind === 'firstTo' ? cur.win.points : 50, 10, 300, (v) => patch({ win: { kind: 'firstTo', points: v } }), String, 10);
  ups.push((s) => { winSeg.set(s.win.kind); winPts.el.hidden = s.win.kind !== 'firstTo'; if (s.win.kind === 'firstTo') winPts.set(s.win.points); });
  const diff = reg(seg<1 | 2 | 3>(t('hs.difficulty'), [{ value: 1, label: t('hs.easy') }, { value: 2, label: t('hs.normal') }, { value: 3, label: t('hs.hard') }], cur.difficulty, (v) => patch({ difficulty: v })), (s) => s.difficulty);
  const speed = reg(seg<1 | 2 | 3>(t('hs.speed'), [{ value: 1, label: t('hs.slow') }, { value: 2, label: t('hs.normal') }, { value: 3, label: t('hs.fast') }], cur.speed, (v) => patch({ speed: v })), (s) => s.speed);
  const team = reg(toggle(t('hs.team'), cur.teamMode, (v) => patch({ teamMode: v }), t('hs.teamHint')), (s) => s.teamMode);
  const skipIntros = reg(toggle(t('hs.skipIntros'), cur.skipIntros, (v) => patch({ skipIntros: v })), (s) => s.skipIntros);
  const practice = reg(toggle(t('hs.practice'), cur.practice, (v) => patch({ practice: v })), (s) => s.practice);

  // --- Spiele
  const order = reg(seg<RoomSettings['order']>(t('hs.order'), [{ value: 'random', label: t('hs.random') }, { value: 'fixed', label: t('hs.fixed') }, { value: 'custom', label: t('hs.pickOwn') }], cur.order, (v) => patch({ order: v })), (s) => s.order);
  const cats = h('div', { class: 'chips' }, ALL_CATEGORIES.map((c) => {
    const b = h('button', { type: 'button', class: 'chip-b', 'aria-pressed': 'true' }, h('span', { class: 'sym', 'aria-hidden': 'true' }, `${CAT_EMOJI[c]}`), t(`cat.${c}`), h('span', { class: 'sym cb-only', 'aria-hidden': 'true' }, CAT_SYM[c]));
    b.addEventListener('click', () => { audio.sfx('tap'); patch({ categories: { ...cur.categories, [c]: !cur.categories[c] } }); });
    ups.push((s) => { b.classList.toggle('on', s.categories[c]); b.setAttribute('aria-pressed', String(s.categories[c])); });
    return b;
  }));
  const { metas, preview } = pickableGames();
  const gameBtns = new Map<string, HTMLButtonElement>();
  const gameGrid = h('div', { class: 'gpick' }, metas.map((m) => {
    const b = h('button', { type: 'button', class: 'gp', style: `--ac:${m.theme.accent}`, title: m.description },
      h('span', { class: 'gp-e', 'aria-hidden': 'true' }, m.emoji), h('span', { class: 'gp-n' }, m.name),
      h('small', null, `${CAT_SYM[m.category]} ${m.minPlayers}–${m.maxPlayers}`), h('i', { class: 'gp-num' }));
    b.addEventListener('click', () => {
      audio.sfx('tap');
      if (cur.order === 'random') {
        const ex = new Set(cur.excludedGameIds); if (ex.has(m.id)) ex.delete(m.id); else ex.add(m.id);
        patch({ excludedGameIds: [...ex] });
      } else {
        const ids = cur.gameIds.includes(m.id) ? cur.gameIds.filter((x) => x !== m.id) : [...cur.gameIds, m.id];
        patch({ gameIds: ids });
      }
    });
    gameBtns.set(m.id, b);
    return b;
  }));
  ups.push((s) => {
    const seq = s.order !== 'random';
    for (const [id, b] of gameBtns) {
      const idx = s.gameIds.indexOf(id);
      const on = seq ? (s.gameIds.length === 0 || idx >= 0) : !s.excludedGameIds.includes(id);
      b.classList.toggle('on', on); b.classList.toggle('seq', seq && idx >= 0); b.setAttribute('aria-pressed', String(on));
      (b.querySelector('.gp-num') as HTMLElement).textContent = seq && idx >= 0 ? String(idx + 1) : '';
    }
  });
  const gameBtnsRow = h('div', { class: 'row-btns' },
    btn(t('hs.allGames'), { kind: 'ghost', onClick: () => patch({ gameIds: [], excludedGameIds: [] }) }),
    btn(t('hs.noGames'), { kind: 'ghost', onClick: () => patch(cur.order === 'random' ? { excludedGameIds: metas.map((m) => m.id) } : { gameIds: [] }) }));

  // --- Raum
  const lobbyName = reg(textField(t('hs.lobbyName'), cur.lobbyName, (v) => patch({ lobbyName: v.trim().slice(0, 24) }), { max: 24, placeholder: t('hs.lobbyNamePh') }), (s) => s.lobbyName);
  const password = reg(textField(t('hs.password'), '', (v) => patch({ password: v }), { max: 30, type: 'password', placeholder: t('hs.passwordPh') }), () => '');
  const maxPl = reg(stepper(t('hs.maxPlayers'), cur.maxPlayers, 2, 12, (v) => patch({ maxPlayers: v })), (s) => s.maxPlayers);
  const bots = reg(stepper(t('hs.bots'), cur.fillWithBots, 0, 11, (v) => patch({ fillWithBots: v })), (s) => s.fillWithBots);
  const hideCode = reg(toggle(t('hs.hideCode'), cur.hideCode, (v) => patch({ hideCode: v }), t('hs.hideCodeHint')), (s) => s.hideCode);
  const hostOnly = reg(toggle(t('hs.hostOnly'), cur.hostOnlyStart, (v) => patch({ hostOnlyStart: v })), (s) => s.hostOnlyStart);
  const spectators = reg(toggle(t('hs.spectators'), cur.allowSpectators, (v) => patch({ allowSpectators: v })), (s) => s.allowSpectators);

  // --- Eigene Inhalte
  const words = reg(textField(t('hs.words'), cur.customWords.join('\n'), (v) => patch({ customWords: v.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean).slice(0, 300) }), { area: true, max: 4000, placeholder: t('hs.wordsPh'), hint: t('hs.wordsHint') }), (s) => s.customWords.join('\n'));
  const questions = reg(textField(t('hs.questions'), questionsToText(cur.customQuestions), (v) => patch({ customQuestions: parseQuestions(v) }), { area: true, max: 8000, placeholder: t('hs.questionsPh'), hint: t('hs.questionsHint') }), (s) => questionsToText(s.customQuestions));

  const acc = (title: string, open: boolean, ...kids: (HTMLElement | null)[]) => h('details', { class: 'acc', open }, h('summary', null, title), h('div', { class: 'acc-body' }, kids));
  const reset = btn(t('hs.reset'), { kind: 'danger', onClick: () => { patch({ ...DEFAULT_SETTINGS, lobbyName: cur.lobbyName }); } });
  const fs = h('fieldset', { class: 'hs' },
    acc(t('hs.secMatch'), true, rounds, durWrap, presetSeg.el, ...pts.map((p) => p.el), finalDouble, comeback, winSeg.el, winPts.el),
    acc(t('hs.secGames'), true, order, preview ? h('p', { class: 'hint' }, t('hs.preview')) : null, gameGrid, gameBtnsRow, h('span', { class: 'row-label' }, t('hs.categories')), cats),
    acc(t('hs.secRules'), false, diff, speed, team, skipIntros, practice),
    acc(t('hs.secRoom'), false, lobbyName, password, maxPl, bots, hideCode, hostOnly, spectators),
    acc(t('hs.secContent'), false, words, questions),
    reset);
  const el = h('div', { class: 'hs-wrap' }, h('p', { class: 'ro-note' }, t('hs.readOnly')), fs);
  void durStep; void Object.values({ presetSeg });
  return {
    el,
    update(s, isHost) {
      cur = s; fs.disabled = !isHost; el.classList.toggle('ro', !isHost);
      for (const u of ups) u(s);
    },
  };
}

/** Opens the panel in a sheet and keeps it live-updated from the session. */
export function openSettingsSheet(session: Session): { close(): void } {
  const panel = createSettingsPanel(session);
  const apply = (st: RoomState | null) => { if (st) panel.update(st.settings, session.isHost()); };
  apply(session.state);
  const off = session.on('state', (st) => apply(st));
  const sheet = openSheet(t('hs.title'), panel.el, { wide: true, onClose: off });
  return sheet;
}
