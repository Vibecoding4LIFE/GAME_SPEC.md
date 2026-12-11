// Keyboard + Gamepad mapping for PC. Both feed the same stick/button/swipe model as touch widgets.
export interface KeyHandlers {
  onStick(x: number, y: number): void;
  onButton(index: number, down: boolean): void;
  onArrow?(dir: 'up' | 'down' | 'left' | 'right'): void;
}
const BTN_CODES: string[][] = [['Space', 'Enter', 'KeyJ'], ['ShiftLeft', 'ShiftRight', 'KeyK'], ['KeyE', 'KeyL'], ['KeyQ', 'KeyU'], ['KeyR'], ['KeyF']];
const DIRS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
};
const DIR_NAME: Record<string, 'up' | 'down' | 'left' | 'right'> = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down' };

/** Keyboard: WASD/arrows = stick, Space/Enter/J = button 0, Shift/K = 1, E/L = 2, Q/U = 3. */
export function createKeyboard(h: KeyHandlers): () => void {
  const held = new Set<string>();
  const btn = new Set<number>();
  const emit = () => {
    let x = 0, y = 0;
    for (const c of held) { const d = DIRS[c]; if (d) { x += d[0]; y += d[1]; } }
    const m = Math.hypot(x, y);
    h.onStick(m ? x / Math.max(1, m) : 0, m ? y / Math.max(1, m) : 0);
  };
  const kd = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (DIRS[e.code]) { if (!held.has(e.code)) { held.add(e.code); emit(); h.onArrow?.(DIR_NAME[e.code]); } e.preventDefault(); return; }
    const bi = BTN_CODES.findIndex((a) => a.includes(e.code));
    if (bi >= 0) { if (!btn.has(bi)) { btn.add(bi); h.onButton(bi, true); } e.preventDefault(); }
  };
  const ku = (e: KeyboardEvent) => {
    if (DIRS[e.code]) { held.delete(e.code); emit(); return; }
    const bi = BTN_CODES.findIndex((a) => a.includes(e.code));
    if (bi >= 0 && btn.delete(bi)) h.onButton(bi, false);
  };
  const blur = () => { held.clear(); emit(); for (const b of btn) h.onButton(b, false); btn.clear(); };
  window.addEventListener('keydown', kd);
  window.addEventListener('keyup', ku);
  window.addEventListener('blur', blur);
  return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('blur', blur); };
}

/** Gamepad (standard mapping): left stick / d-pad = stick, A/B/X/Y = buttons 0..3. Polls only while a pad is connected. */
export function createGamepad(h: KeyHandlers): () => void {
  let raf = 0;
  let alive = true;
  const prev: boolean[] = [];
  let lastX = 0, lastY = 0;
  const poll = () => {
    if (!alive) return;
    const pad = (navigator.getGamepads?.() ?? []).find((p) => p && p.connected);
    if (pad) {
      let x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0;
      if (pad.buttons[14]?.pressed) x = -1; if (pad.buttons[15]?.pressed) x = 1;
      if (pad.buttons[12]?.pressed) y = -1; if (pad.buttons[13]?.pressed) y = 1;
      if (Math.abs(x - lastX) > 0.01 || Math.abs(y - lastY) > 0.01) { lastX = x; lastY = y; h.onStick(x, y); }
      for (let i = 0; i < 4; i++) {
        const d = !!pad.buttons[i]?.pressed;
        if (d !== !!prev[i]) { prev[i] = d; h.onButton(i, d); }
      }
    }
    raf = requestAnimationFrame(poll);
  };
  raf = requestAnimationFrame(poll);
  return () => { alive = false; cancelAnimationFrame(raf); };
}
