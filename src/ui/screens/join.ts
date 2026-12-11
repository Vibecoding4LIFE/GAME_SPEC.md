import { audio } from '../../audio';
import { t } from '../../i18n';
import { h, ICONS } from '../dom';
import { btn, iconBtn } from '../kit';
import type { Screen } from '../router';

/** Accepts a bare code, a full invite link or pasted text; returns an upper-case code or ''. */
export function parseCode(raw: string): string {
  let s = raw.trim();
  try { const u = new URL(s); const r = u.searchParams.get('r'); if (r) s = r; } catch { /* not a URL */ }
  const m = s.match(/[?&]r=([A-Za-z0-9]+)/);
  if (m) s = m[1];
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function createJoinScreen(o: { onJoin(code: string, password?: string): void; onBack(): void; error?: string; needPassword?: boolean; code?: string }): Screen {
  let code = o.code ?? '';
  const input = h('input', { class: 'code-inp', type: 'text', inputMode: 'text', autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, maxLength: 80, 'aria-label': t('join.code'), value: code, enterKeyHint: 'go' });
  const tiles = h('div', { class: 'code-tiles', 'aria-hidden': 'true' }, Array.from({ length: 6 }, () => h('span', { class: 'code-tile' })));
  const pw = h('input', { class: 'inp', type: 'password', maxLength: 40, placeholder: t('join.password'), autocomplete: 'off' });
  const go = btn(t('join.go'), { kind: 'pink', class: 'big', onClick: () => submit() });
  const paint = () => {
    [...tiles.children].forEach((c, i) => { c.textContent = code[i] ?? ''; c.classList.toggle('on', i === code.length); c.classList.toggle('full', !!code[i]); });
    go.disabled = code.length < 6;
  };
  const submit = () => { if (code.length === 6) o.onJoin(code, o.needPassword ? pw.value : undefined); };
  input.addEventListener('input', () => { const c = parseCode(input.value); code = c; input.value = c; audio.sfx('tap'); paint(); if (c.length === 6 && !o.needPassword) submit(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  tiles.addEventListener('click', () => input.focus());
  const paste = btn('📋 ' + t('join.paste'), { kind: 'ghost', onClick: async () => { try { const txt = await navigator.clipboard.readText(); input.value = txt; input.dispatchEvent(new Event('input')); } catch { input.focus(); } } });
  const el = h('div', { class: 'page join' },
    h('header', { class: 'page-head' }, iconBtn(ICONS.back, t('common.back'), o.onBack), h('h1', null, t('join.title'))),
    h('div', { class: 'join-body' },
      h('p', { class: 'lead' }, t('join.lead')),
      h('div', { class: 'code-wrap' }, tiles, input),
      o.error ? h('p', { class: 'err', role: 'alert' }, o.error) : null,
      o.needPassword ? h('label', { class: 'row col' }, h('span', { class: 'row-label' }, t('join.password')), pw) : null,
      h('div', { class: 'join-actions' }, go, paste)));
  paint();
  return { el, shown: () => input.focus({ preventScroll: true }) };
}
