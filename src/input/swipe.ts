// Swipe + tap detector on any element (one pointer at a time).
export type SwipeDir = 'up' | 'down' | 'left' | 'right';
export interface SwipeOpts {
  minDist?: number;   // px, default 32
  maxMs?: number;     // default 600
  onSwipe?(dir: SwipeDir, dx: number, dy: number, speed: number): void;
  onTap?(x: number, y: number): void;   // coordinates relative to el
}
export function createSwipe(el: HTMLElement, o: SwipeOpts): () => void {
  const minDist = o.minDist ?? 32, maxMs = o.maxMs ?? 600;
  let id = -1, sx = 0, sy = 0, st = 0;
  const down = (e: PointerEvent) => { if (id >= 0) return; id = e.pointerId; sx = e.clientX; sy = e.clientY; st = performance.now(); };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = -1;
    const dx = e.clientX - sx, dy = e.clientY - sy, dt = performance.now() - st;
    const d = Math.hypot(dx, dy);
    if (d >= minDist && dt <= maxMs) {
      const dir: SwipeDir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      o.onSwipe?.(dir, dx, dy, d / Math.max(1, dt));
    } else if (d < minDist) {
      const r = el.getBoundingClientRect();
      o.onTap?.(e.clientX - r.left, e.clientY - r.top);
    }
  };
  const cancel = () => { id = -1; };
  el.style.touchAction = 'none';
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', cancel);
  return () => { el.removeEventListener('pointerdown', down); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', cancel); };
}
