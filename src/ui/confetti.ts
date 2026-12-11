// Canvas confetti burst / rain. No-ops (or tiny) under reduced motion.
import { getSettings, reducedMotion } from '../core/app-settings';

const COLORS = ['#ff3d7f', '#ffd23f', '#22e3a0', '#35c8ff', '#9b6bff', '#ff7a3d', '#ffffff'];
interface P { x: number; y: number; vx: number; vy: number; r: number; vr: number; w: number; h: number; c: string; life: number; shape: number }

export interface ConfettiHandle { burst(x: number, y: number, n?: number): void; rain(on: boolean): void; destroy(): void }

export function createConfetti(host: HTMLElement): ConfettiHandle {
  const cv = document.createElement('canvas');
  cv.className = 'confetti';
  host.appendChild(cv);
  const ctx = cv.getContext('2d')!;
  let w = 0, hgt = 0;
  const resize = () => { const r = host.getBoundingClientRect(); w = r.width; hgt = r.height; cv.width = w; cv.height = hgt; };
  resize();
  const ro = new ResizeObserver(resize); ro.observe(host);
  let parts: P[] = [];
  let raining = false;
  let raf = 0, last = performance.now(), alive = true;
  const scale = getSettings().quality === 'low' || getSettings().dataSaver ? 0.4 : 1;

  const spawn = (x: number, y: number, vx: number, vy: number) => parts.push({
    x, y, vx, vy, r: Math.random() * 6, vr: (Math.random() - 0.5) * 12, w: 6 + Math.random() * 8, h: 4 + Math.random() * 6,
    c: COLORS[(Math.random() * COLORS.length) | 0], life: 3 + Math.random() * 2, shape: (Math.random() * 3) | 0,
  });
  const loop = (now: number) => {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (raining && parts.length < 160 * scale) for (let i = 0; i < 2; i++) spawn(Math.random() * w, -10, (Math.random() - 0.5) * 60, 90 + Math.random() * 120);
    ctx.clearRect(0, 0, w, hgt);
    parts = parts.filter((p) => p.life > 0 && p.y < hgt + 20);
    for (const p of parts) {
      p.vy += 520 * dt * (p.life > 2.5 ? 1 : 0.6); p.vx *= 0.995; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt; p.life -= dt;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.globalAlpha = Math.min(1, p.life);
      if (p.shape === 0) ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      else if (p.shape === 1) { ctx.beginPath(); ctx.arc(0, 0, p.h / 1.4, 0, 6.3); ctx.fill(); }
      else { ctx.beginPath(); ctx.moveTo(0, -p.h); ctx.lineTo(p.w / 2, p.h / 2); ctx.lineTo(-p.w / 2, p.h / 2); ctx.fill(); }
      ctx.restore();
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return {
    burst(x, y, n = 70) {
      if (reducedMotion()) return;
      for (let i = 0; i < n * scale; i++) { const a = Math.random() * Math.PI * 2, s = 150 + Math.random() * 420; spawn(x, y, Math.cos(a) * s, Math.sin(a) * s - 260); }
    },
    rain(on) { raining = on && !reducedMotion(); },
    destroy() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); cv.remove(); },
  };
}
