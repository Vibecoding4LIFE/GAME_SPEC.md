// Device helpers: haptics, wake lock, safe-area, DPR-aware canvas.
import { getSettings, onSettings } from '../core/app-settings';
import { h } from './dom';

export function vibrate(pattern: number | number[]): void {
  const s = getSettings();
  if (!s.haptics || !('vibrate' in navigator) || navigator.userActivation?.hasBeenActive === false) return;
  const k = s.hapticStrength;
  const p = Array.isArray(pattern) ? pattern.map((x, i) => (i % 2 === 0 ? Math.round(x * k) : x)) : Math.round(pattern * k);
  try { navigator.vibrate(p); } catch { /* unsupported */ }
}

/** Safe-area insets in CSS px (notch / home indicator), measured with a probe element. */
export function getSafeInsets(): { top: number; right: number; bottom: number; left: number } {
  const probe = h('div', { style: 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)' });
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const r = { top: parseFloat(cs.paddingTop) || 0, right: parseFloat(cs.paddingRight) || 0, bottom: parseFloat(cs.paddingBottom) || 0, left: parseFloat(cs.paddingLeft) || 0 };
  probe.remove();
  return r;
}

// --- Wake Lock -------------------------------------------------------------------------------
let lock: WakeLockSentinel | null = null;
async function acquire(): Promise<void> {
  if (!getSettings().keepAwake || document.hidden || lock) return;
  try { lock = (await navigator.wakeLock?.request('screen')) ?? null; lock?.addEventListener('release', () => { lock = null; }); } catch { lock = null; }
}
export function initWakeLock(): void {
  void acquire();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void acquire(); });
  onSettings((s) => { if (s.keepAwake) void acquire(); else { void lock?.release(); lock = null; } });
}

// --- Canvas ----------------------------------------------------------------------------------
export function dprFor(): number {
  const s = getSettings();
  const cap = s.dataSaver || s.quality === 'low' ? 1 : s.quality === 'medium' ? 1.5 : 2;
  return Math.min(window.devicePixelRatio || 1, cap);
}

export interface GameCanvas { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; resize(): void; width(): number; height(): number }

/** Creates a canvas filling `el`, DPR-aware, auto-resizing (ResizeObserver). Returns also a dispose fn via `disposers`. */
export function createGameCanvas(el: HTMLElement, disposers: (() => void)[]): GameCanvas {
  const canvas = h('canvas', { class: 'game-canvas' });
  el.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;
  let w = 1, hh = 1;
  const resize = () => {
    // clientWidth/Height = layout size, unaffected by CSS transforms (the stage animates in with a scale/translate,
    // which made getBoundingClientRect() report ~2 % too small and no ResizeObserver fired afterwards).
    w = Math.max(1, el.clientWidth); hh = Math.max(1, el.clientHeight);
    const d = dprFor();
    canvas.width = Math.round(w * d); canvas.height = Math.round(hh * d);
    canvas.style.width = `${w}px`; canvas.style.height = `${hh}px`;
    ctx.setTransform(d, 0, 0, d, 0, 0);
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  const onOrient = () => setTimeout(resize, 120);
  window.addEventListener('orientationchange', onOrient);
  disposers.push(() => { ro.disconnect(); window.removeEventListener('orientationchange', onOrient); canvas.remove(); });
  return { canvas, ctx, resize, width: () => w, height: () => hh };
}
