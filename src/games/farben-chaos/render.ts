// DOM view of Farben-Chaos: one word card + four colour buttons (colour + shape + name).
import type { ClientCtx } from '../../core/game-api';
import { COLORS, FREEZE_MS, MIN_ANSWER_MS, correctChoice, scoreAnswer, type Item } from './logic';

const CSS = `
.fc-root{position:absolute;inset:0;display:flex;flex-direction:column;gap:12px;padding:10px 12px 40px;box-sizing:border-box;font-family:system-ui,sans-serif;user-select:none;-webkit-user-select:none;touch-action:manipulation}
.fc-root{padding-right:96px}
.fc-main{max-width:1000px;width:100%;margin:0 auto}
.fc-top{display:flex;justify-content:space-between;align-items:center;gap:8px;color:#fff;font-weight:800;font-size:17px;min-height:28px}
.fc-top span{background:rgba(255,255,255,.1);padding:3px 10px;border-radius:99px;white-space:nowrap}
.fc-main{flex:1;display:flex;flex-direction:column;gap:12px;min-height:0}
.fc-card{flex:1.1;min-height:120px;border-radius:26px;background:#120a26;border:4px solid #4b3a86;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;position:relative;overflow:hidden;transition:border-color .1s}
.fc-card.ok{border-color:#2fe071;box-shadow:0 0 24px #2fe07188}
.fc-card.bad{border-color:#ff3d52;box-shadow:0 0 24px #ff3d5288;animation:fcshake .3s}
@keyframes fcshake{25%{transform:translateX(-8px)}75%{transform:translateX(8px)}}
.fc-cue{font-weight:900;font-size:16px;letter-spacing:.04em;padding:4px 14px;border-radius:99px;background:#4b3a86;color:#fff}
.fc-cue.word{background:#fff;color:#1c1038}
.fc-word{font-weight:900;font-size:min(22vw,22vh,120px);line-height:1.2;letter-spacing:.02em;text-shadow:0 4px 0 rgba(0,0,0,.45)}
.fc-mark{font-size:34px;line-height:1;height:34px;color:#fff;opacity:.95}
.fc-pop{position:absolute;right:16px;top:10px;font-weight:900;font-size:22px;animation:fcpop .6s forwards;pointer-events:none}
@keyframes fcpop{to{transform:translateY(-22px);opacity:0}}
.fc-grid{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:10px;min-height:0}
.fc-btn{border:4px solid rgba(0,0,0,.35);border-radius:22px;color:#14102a;font-weight:900;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:64px;cursor:pointer;box-shadow:0 6px 0 rgba(0,0,0,.4);touch-action:manipulation;padding:4px}
.fc-btn:active{transform:translateY(4px);box-shadow:0 2px 0 rgba(0,0,0,.4)}
.fc-btn b{font-size:min(11vw,9vh,56px);line-height:1}
.fc-btn small{font-size:16px;font-weight:900;letter-spacing:.05em;color:#14102a;opacity:1}
.fc-btn i{position:absolute;left:8px;top:6px;font-size:16px;font-style:normal;opacity:.7}
.fc-btn{position:relative}
.fc-root.fc-frozen .fc-btn{opacity:.45}
.fc-root.fc-wide .fc-main{flex-direction:row}
.fc-root.fc-wide .fc-card{flex:1}
.fc-root.fc-wide .fc-grid{flex:1}
.fc-root.fc-wide{padding-bottom:36px}
`;

export class ChaosView {
  private root = document.createElement('div');
  private style = document.createElement('style');
  private card!: HTMLElement; private cue!: HTMLElement; private word!: HTMLElement; private mark!: HTMLElement;
  private scoreEl!: HTMLElement; private streakEl!: HTMLElement;
  private btns: HTMLElement[] = [];
  private idx = 0;
  private availAt = 0;
  private streak = 0;
  private localScore = 0;
  private myIdx: number;
  private cardTimer = 0;
  private onKey = (e: KeyboardEvent) => { const n = Number(e.key); if (n >= 1 && n <= 4) { e.preventDefault(); this.answer(n - 1); } };
  private ro: ResizeObserver | null = null;

  constructor(private ctx: ClientCtx, private el: HTMLElement, private seq: Item[]) {
    this.myIdx = ctx.players.findIndex((p) => p.id === ctx.me);
    this.style.textContent = CSS;
    this.root.className = 'fc-root';
    this.root.innerHTML = `<div class="fc-top"><span class="fc-sc">0 Pkt</span><span class="fc-st"></span></div>
      <div class="fc-main"><div class="fc-card"><div class="fc-cue"></div><div class="fc-word"></div><div class="fc-mark"></div></div><div class="fc-grid"></div></div>`;
    el.append(this.style, this.root);
    const q = (s: string) => this.root.querySelector(s) as HTMLElement;
    this.card = q('.fc-card'); this.cue = q('.fc-cue'); this.word = q('.fc-word'); this.mark = q('.fc-mark');
    this.scoreEl = q('.fc-sc'); this.streakEl = q('.fc-st');
    const grid = q('.fc-grid');
    COLORS.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'fc-btn'; b.style.background = c.hex;
      b.innerHTML = `<i>${i + 1}</i><b>${c.symbol}</b><small>${c.word}</small>`;
      b.setAttribute('aria-label', c.name);
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.answer(i); });
      grid.append(b); this.btns.push(b);
    });
    if (ctx.isSpectator) this.btns.forEach((b) => ((b as HTMLButtonElement).disabled = true));
    window.addEventListener('keydown', this.onKey);
    this.layout();
    if (typeof ResizeObserver !== 'undefined') { this.ro = new ResizeObserver(() => this.layout()); this.ro.observe(el); }
    this.availAt = ctx.now();
    this.show();
  }

  private layout(): void {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    this.root.classList.toggle('fc-narrow', w < 700 || h < 420);
    this.root.classList.toggle('fc-wide', w > h * 1.2);
  }

  begin(): void { this.availAt = this.ctx.now(); }

  private show(): void {
    const it = this.seq[this.idx % this.seq.length];
    const c = COLORS[it.ink], wd = COLORS[it.word];
    this.word.textContent = wd.word;
    this.word.style.color = c.hex;
    this.cue.textContent = it.mode === 1 ? '📖 WORT LESEN!' : '🎨 SCHRIFTFARBE!';
    this.cue.classList.toggle('word', it.mode === 1);
    this.mark.textContent = it.mode === 0 ? c.symbol : '';
  }

  private answer(choice: number): void {
    if (this.ctx.isSpectator) return;
    const now = this.ctx.now();
    if (now < this.availAt + MIN_ANSWER_MS) return;
    const it = this.seq[this.idx];
    const right = choice === correctChoice(it);
    const step = scoreAnswer(right, now - this.availAt, this.streak);
    this.ctx.send({ i: this.idx, choice, t: now });
    this.streak = step.streak; this.localScore += step.delta;
    this.idx++;
    this.availAt = now + (right ? 0 : FREEZE_MS);
    this.flash(right, step.delta);
    this.ctx.audio.sfx(right ? 'coin' : 'error', right ? { pitch: 1 + Math.min(8, this.streak) * 0.05 } : undefined);
    this.ctx.haptics(right ? 10 : [40, 30, 40]);
    this.updateTop();
    this.show();
  }

  private flash(ok: boolean, delta: number): void {
    this.card.classList.remove('ok', 'bad'); void this.card.offsetWidth;
    this.card.classList.add(ok ? 'ok' : 'bad');
    const pop = document.createElement('div');
    pop.className = 'fc-pop'; pop.style.color = ok ? '#2fe071' : '#ff3d52'; pop.textContent = (delta > 0 ? '+' : '') + delta;
    this.card.append(pop); setTimeout(() => pop.remove(), 650);
    clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => this.card.classList.remove('ok', 'bad'), 350);
    this.root.classList.toggle('fc-frozen', !ok);
    if (!ok) setTimeout(() => this.root.classList.remove('fc-frozen'), FREEZE_MS);
  }

  private updateTop(): void {
    this.scoreEl.textContent = `${this.localScore} Pkt`;
    this.streakEl.textContent = this.streak >= 2 ? `🔥 Serie ${this.streak}` : '';
  }

  applySnapshot(s: { s: number[]; n: number[] }): void {
    // the host is authoritative: adopt its score once it has seen all of my answers
    if (this.myIdx >= 0 && s.n[this.myIdx] === this.idx && typeof s.s[this.myIdx] === 'number') { this.localScore = s.s[this.myIdx]; this.updateTop(); }
  }

  render(_dt?: number): void { /* DOM driven */ }
  hud(): string { return `${this.idx} gelöst`; }

  destroy(): void {
    window.removeEventListener('keydown', this.onKey);
    this.ro?.disconnect();
    clearTimeout(this.cardTimer);
    this.root.remove(); this.style.remove();
  }
}
