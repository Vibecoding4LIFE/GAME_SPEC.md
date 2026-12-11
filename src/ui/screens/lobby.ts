import type { Player, RoomState } from '../../core/types';
import type { Session } from '../../net/session-api';
import { audio } from '../../audio';
import { t } from '../../i18n';
import { h, ICONS, setKids, svgIcon } from '../dom';
import { avatar, btn, chip, iconBtn, openSheet, teamName, teamSymbol, textField } from '../kit';
import { createReactionBar } from '../reactions';
import { openSettingsSheet } from '../host-settings';
import { inviteUrl, qrSvg } from '../qr';
import { toast } from '../toast';
import type { Screen } from '../router';

export interface LobbyActions { leave(): void }

const PLAYER_CAP = 12;

function pingClass(p: Player): string {
  if (!p.connected) return 'off';
  if (p.pingMs == null) return 'unk';
  return p.pingMs < 90 ? 'good' : p.pingMs < 200 ? 'mid' : 'bad';
}

export function createLobbyScreen(session: Session, a: LobbyActions): Screen {
  let revealed = false;
  let state: RoomState = session.state!;
  const url = inviteUrl(session.code);
  const cards = new Map<string, HTMLElement>();

  // ---- code card ------------------------------------------------------------
  const codeEl = h('div', { class: 'code-big', 'aria-live': 'polite' });
  const eye = iconBtn(ICONS.eye, t('lobby.toggleCode'), () => { revealed = !revealed; renderCode(); });
  const qrBox = h('div', { class: 'qr' });
  qrBox.innerHTML = qrSvg(url); // generated SVG from qrcode-generator
  const copyBtn = btn(t('lobby.copy'), { kind: 'cyan', icon: ICONS.copy, onClick: async () => { try { await navigator.clipboard.writeText(url); toast(t('lobby.copied'), 'good'); } catch { toast(url); } } });
  const shareBtn = typeof navigator.share === 'function'
    ? btn(t('lobby.share'), { kind: 'yellow', icon: ICONS.share, onClick: () => { void navigator.share({ title: '1-2-34', text: t('lobby.shareText', { code: session.code }), url }).catch(() => undefined); } })
    : null;
  const qrBtn = btn('QR', { kind: 'ghost', class: 'qr-open', onClick: () => { const big = h('div', { class: 'qr big' }); big.innerHTML = qrSvg(url); openSheet(t('lobby.qrTitle'), h('div', { class: 'qr-sheet' }, big, h('p', null, t('lobby.qrHint', { code: session.code })))); } });
  const nameEl = h('h2', { class: 'lobby-name' });
  const codeCard = h('section', { class: 'card code-card' },
    nameEl,
    h('div', { class: 'code-row' }, h('div', null, h('span', { class: 'row-label' }, t('lobby.code')), codeEl), eye),
    qrBox,
    h('div', { class: 'row-btns' }, copyBtn, shareBtn, qrBtn));
  const renderCode = () => {
    const hide = state.settings.hideCode && !revealed;
    codeEl.replaceChildren(...[...session.code].map((c) => h('span', { class: 'code-ch' }, hide ? '•' : c)));
    codeEl.setAttribute('aria-label', hide ? t('lobby.codeHidden') : session.code.split('').join(' '));
    qrBox.classList.toggle('blur', hide);
    eye.replaceChildren(svgIcon(hide ? ICONS.eyeOff : ICONS.eye));
    eye.hidden = !state.settings.hideCode;
  };

  // ---- settings summary -------------------------------------------------------
  const sumChips = h('div', { class: 'chips' });
  const setBtn = btn('', { kind: 'mint', onClick: () => openSettingsSheet(session) });
  const setCard = h('section', { class: 'card set-card' }, h('h3', null, t('lobby.settings')), sumChips, setBtn);
  const renderSummary = () => {
    const s = state.settings;
    const dur = typeof s.duration === 'number' ? `${s.duration} s` : t(`hs.${s.duration}`);
    setKids(sumChips,
      chip(s.rounds >= 25 ? t('hs.all25') : t('lobby.sumRounds', { n: s.rounds }), 'c1'), chip(dur, 'c2'), chip(t(`hs.${s.order === 'random' ? 'random' : s.order === 'fixed' ? 'fixed' : 'pickOwn'}`), 'c3'),
      s.teamMode ? chip(t('hs.team'), 'c4') : null, chip(t(`hs.d${s.difficulty}`), 'c5'), s.win.kind === 'firstTo' ? chip(t('lobby.sumFirst', { n: s.win.points }), 'c1') : null);
    setBtn.querySelector('.btn-label')!.textContent = session.isHost() ? t('lobby.editSettings') : t('lobby.viewSettings');
  };

  // ---- players ------------------------------------------------------------------
  const grid = h('div', { class: 'players' });
  const count = h('span', { class: 'count' });
  const addBot = btn('🤖 ' + t('lobby.addBot'), { kind: 'ghost', class: 'add-bot', onClick: () => session.host({ a: 'addBot' }) });
  const waitTip = h('small', null, t('lobby.tipBots'));
  const waiting = h('div', { class: 'pcard ghost-card' }, h('span', { class: 'dots' }, h('i'), h('i'), h('i')), h('div', { class: 'wtxt' }, t('lobby.waiting'), waitTip));

  function openPlayerMenu(p: Player) {
    const me = p.id === session.me;
    const name = textField(t('lobby.rename'), p.name, () => undefined, { max: 16 });
    const input = name.el.querySelector('input')!;
    const list = h('div', { class: 'menu-list' }, name.el,
      btn(t('lobby.saveName'), { kind: 'mint', onClick: () => { const v = input.value.trim(); if (v) session.host({ a: 'rename', id: p.id, name: v.slice(0, 16) }); sheet.close(); } }),
      !me && !p.isBot ? btn(p.muted ? t('lobby.unmute') : t('lobby.mute'), { kind: 'yellow', onClick: () => { session.host({ a: 'mute', id: p.id, muted: !p.muted }); sheet.close(); } }) : null,
      state.settings.teamMode ? btn(`${t('lobby.team')}: ${teamSymbol(p.team === 1 ? 0 : 1)} ${teamName(p.team === 1 ? 0 : 1)}`, { kind: 'cyan', onClick: () => { session.host({ a: 'team', id: p.id, team: p.team === 1 ? 0 : 1 }); sheet.close(); } }) : null,
      p.isBot ? btn(t('lobby.removeBot'), { kind: 'danger', onClick: () => { session.host({ a: 'removeBot', id: p.id }); sheet.close(); } })
        : !me ? btn(t('lobby.kick'), { kind: 'danger', onClick: () => { session.host({ a: 'kick', id: p.id }); sheet.close(); } }) : null);
    const sheet = openSheet(p.name, list);
  }

  function paintCard(el: HTMLElement, p: Player) {
    const isHost = p.id === state.hostId;
    const ready = p.ready || p.isBot;
    el.className = `pcard${ready ? ' ready' : ''}${p.connected ? '' : ' off'}${p.id === session.me ? ' me' : ''}${p.spectator ? ' spec' : ''}`;
    el.style.setProperty('--c', p.color);
    const ping = pingClass(p);
    const link = p.isBot ? 'BOT' : p.link === 'p2p' ? 'P2P' : p.link === 'relay' ? 'Relay' : '';
    setKids(el,
      h('div', { class: 'pc-av' }, avatar(p, 60), isHost ? h('span', { class: 'crown', title: 'Host' }, svgIcon(ICONS.crown)) : null,
        h('span', { class: `rdy ${ready ? 'y' : 'n'}`, 'aria-label': ready ? t('lobby.ready') : t('lobby.notReady') }, ready ? svgIcon(ICONS.check) : '…')),
      h('div', { class: 'pc-info' },
        h('div', { class: 'pc-name' }, p.name, p.id === session.me ? h('small', null, ` (${t('lobby.you')})`) : null),
        h('div', { class: 'pc-meta' },
          p.connected ? h('span', { class: `ping ${ping}`, title: p.pingMs != null ? `${p.pingMs} ms` : '' }, h('i'), h('i'), h('i'), p.pingMs != null ? h('b', null, `${Math.round(p.pingMs)}`) : null) : h('span', { class: 'offline' }, t('lobby.offline')),
          link ? h('span', { class: 'tag' }, link) : null,
          p.spectator ? h('span', { class: 'tag' }, t('lobby.spectator')) : null,
          state.settings.teamMode ? h('span', { class: `tag team t${p.team ?? 0}` }, `${teamSymbol(p.team ?? 0)} ${teamName(p.team ?? 0)}`) : null,
          p.muted ? h('span', { class: 'tag', title: t('lobby.muted') }, '🔇') : null)),
      session.isHost() ? iconBtn(ICONS.dots, t('lobby.playerMenu', { name: p.name }), () => openPlayerMenu(p), 'pc-menu') : null);
  }

  function renderPlayers() {
    const seen = new Set<string>();
    const ordered = [...state.players].sort((x, y) => (x.id === state.hostId ? -1 : y.id === state.hostId ? 1 : x.joinedAt - y.joinedAt));
    for (const p of ordered) {
      seen.add(p.id);
      let el = cards.get(p.id);
      if (!el) { el = h('div', { class: 'pcard hop' }); cards.set(p.id, el); audio.sfx('pop', { pitch: 1.3 }); setTimeout(() => el!.classList.remove('hop'), 800); }
      paintCard(el, p);
      grid.appendChild(el); // re-appends in order
    }
    for (const [id, el] of cards) if (!seen.has(id)) { cards.delete(id); el.classList.add('leave'); setTimeout(() => el.remove(), 250); }
    const humans = state.players.filter((p) => !p.spectator).length;
    count.textContent = `${state.players.length}/${state.settings.maxPlayers || PLAYER_CAP}`;
    if (state.players.length < Math.min(2, state.settings.maxPlayers)) grid.appendChild(waiting); else waiting.remove();
    if (session.isHost()) { addBot.hidden = state.players.length >= state.settings.maxPlayers; grid.appendChild(addBot); } else addBot.remove();
    void humans;
  }

  // ---- bottom bar ---------------------------------------------------------------
  const readyBtn = btn('', { kind: 'mint', class: 'big', onClick: () => session.setReady(!session.meAsPlayer()?.ready) });
  const startBtn = btn(t('lobby.start'), { kind: 'pink', class: 'big', onClick: () => session.requestStart() }); // host or (unless hostOnlyStart) any player
  const startHint = h('p', { class: 'waiting', hidden: true }, t('lobby.waitHost'));
  const forceBtn = btn(t('lobby.force'), { kind: 'ghost', onClick: () => session.host({ a: 'start', force: true }) });
  const bottom = h('footer', { class: 'lobby-bottom' }, createReactionBar(session), h('div', { class: 'lb-btns' }, readyBtn, startBtn, forceBtn, startHint));
  const renderBottom = () => {
    const me = session.meAsPlayer();
    const host = session.isHost();
    const others = state.players.filter((p) => !p.isBot && !p.spectator && p.connected && p.id !== state.hostId);
    const waitingFor = others.filter((p) => !p.ready).length;
    const allReady = waitingFor === 0;
    readyBtn.hidden = host;
    readyBtn.classList.toggle('on', !!me?.ready);
    readyBtn.querySelector('.btn-label')!.textContent = me?.ready ? t('lobby.readyOn') : t('lobby.readyOff');
    // hostOnlyStart=false (default): every player sees the start button once it is allowed; true: only the host.
    const canStart = host || !state.settings.hostOnlyStart;
    startBtn.hidden = !canStart; forceBtn.hidden = !host || allReady;
    startHint.hidden = canStart;
    startBtn.disabled = !allReady;
    startBtn.querySelector('.btn-label')!.textContent = allReady ? t('lobby.start') : t('lobby.waitingFor', { n: waitingFor });
    waitTip.hidden = !host;
  };

  const el = h('div', { class: 'lobby' },
    h('header', { class: 'page-head' }, iconBtn(ICONS.back, t('lobby.leave'), a.leave), h('h1', null, t('lobby.title'))),
    h('div', { class: 'lobby-cols' },
      h('div', { class: 'lobby-left' }, codeCard, setCard),
      h('div', { class: 'lobby-right' }, h('div', { class: 'section-h' }, h('h3', null, t('lobby.players')), count), grid)),
    bottom);

  const render = () => {
    nameEl.textContent = state.settings.lobbyName || t('lobby.defaultName');
    renderCode(); renderSummary(); renderPlayers(); renderBottom();
  };
  render();
  return {
    el,
    update(s) { state = s; render(); },
    shown: () => audio.music('lobby'),
  };
}
