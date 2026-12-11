// Drawing surface helper (for "Mal-Raten"). Strokes use normalised 0..1 coordinates so they
// look identical on every screen size.
export interface Stroke { c: string; w: number; p: [number, number][] }   // colour, width (fraction of min side), points
export interface DrawOpts {
  canvas: HTMLCanvasElement;
  color?: () => string;
  width?: () => number;               // fraction of the canvas' short side, default 0.012
  onStroke?(s: Stroke, final: boolean): void;   // called on every new segment batch and at stroke end
  enabled?: () => boolean;
}
export interface DrawHandle { destroy(): void }

export function createDrawSurface(o: DrawOpts): DrawHandle {
  const cv = o.canvas;
  cv.style.touchAction = 'none';
  let id = -1;
  let cur: Stroke | null = null;
  const norm = (e: PointerEvent): [number, number] => {
    const r = cv.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const down = (e: PointerEvent) => {
    if (id >= 0 || (o.enabled && !o.enabled())) return;
    id = e.pointerId; cv.setPointerCapture?.(id);
    cur = { c: o.color?.() ?? '#ffffff', w: o.width?.() ?? 0.012, p: [norm(e)] };
    e.preventDefault();
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== id || !cur) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of evs.length ? evs : [e]) cur.p.push(norm(ev));
    o.onStroke?.(cur, false);
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = -1;
    if (cur) { o.onStroke?.(cur, true); cur = null; }
  };
  cv.addEventListener('pointerdown', down);
  cv.addEventListener('pointermove', move);
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  return { destroy: () => { cv.removeEventListener('pointerdown', down); cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); } };
}

/** Draw strokes onto a 2D context of the given CSS size. */
export function renderStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], w: number, h: number): void {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const m = Math.min(w, h);
  for (const s of strokes) {
    if (!s.p.length) continue;
    ctx.strokeStyle = s.c; ctx.fillStyle = s.c; ctx.lineWidth = Math.max(1, s.w * m);
    if (s.p.length === 1) { ctx.beginPath(); ctx.arc(s.p[0][0] * w, s.p[0][1] * h, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill(); continue; }
    ctx.beginPath(); ctx.moveTo(s.p[0][0] * w, s.p[0][1] * h);
    for (let i = 1; i < s.p.length; i++) ctx.lineTo(s.p[i][0] * w, s.p[i][1] * h);
    ctx.stroke();
  }
}
