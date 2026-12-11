// Procedural looping music. A look-ahead step sequencer (16th notes) plays bass/arp/pad/drums,
// parametrised by "mood". setIntensity(0..1) speeds up the tempo and fades in extra layers.
import { midiToHz, noise, osc } from './synth';

export type MusicArea = 'start' | 'lobby' | 'intro' | 'game' | 'results' | 'final';
export type Mood = 'hype' | 'tense' | 'chill' | 'funky' | 'epic';
export interface MusicSpec { bpm: number; mood: Mood; root?: number }

type Pat = (number | null)[];
interface MoodDef {
  scale: number[]; prog: number[][];  // chord = scale degrees, one chord per bar
  bass: Pat; arp: Pat; kick: number[]; snare: number[]; hat: number[]; pad: boolean;
  bassType: OscillatorType; arpType: OscillatorType;
}
const S = (xs: number[], len = 16): Pat => Array.from({ length: len }, (_, i) => (xs.includes(i) ? 1 : null));
const MOODS: Record<Mood, MoodDef> = {
  hype: { scale: [0, 2, 4, 5, 7, 9, 11], prog: [[0, 2, 4], [3, 5, 7], [4, 6, 8], [0, 2, 4]], bass: S([0, 3, 6, 8, 11, 14]), arp: S([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]),
    kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14], pad: false, bassType: 'sawtooth', arpType: 'square' },
  tense: { scale: [0, 2, 3, 5, 7, 8, 11], prog: [[0, 2, 4], [5, 7, 9], [3, 5, 7], [4, 6, 8]], bass: S([0, 2, 4, 6, 8, 10, 12, 14]), arp: S([0, 3, 6, 10, 12, 14]),
    kick: [0, 6, 8, 11], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], pad: false, bassType: 'sawtooth', arpType: 'square' },
  chill: { scale: [0, 2, 4, 7, 9], prog: [[0, 2, 4], [1, 3, 5], [2, 4, 6], [1, 3, 5]], bass: S([0, 8]), arp: S([0, 4, 8, 12]),
    kick: [0, 10], snare: [], hat: [4, 12], pad: true, bassType: 'triangle', arpType: 'triangle' },
  funky: { scale: [0, 2, 3, 5, 7, 9, 10], prog: [[0, 2, 4], [0, 2, 4], [3, 5, 7], [4, 6, 8]], bass: S([0, 3, 5, 6, 10, 12, 13]), arp: S([2, 7, 10, 15]),
    kick: [0, 5, 8, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], pad: false, bassType: 'sawtooth', arpType: 'square' },
  epic: { scale: [0, 2, 3, 5, 7, 8, 10], prog: [[0, 2, 4], [6, 8, 10], [5, 7, 9], [4, 6, 8]], bass: S([0, 2, 4, 6, 8, 10, 12, 14]), arp: S([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]),
    kick: [0, 4, 8, 12, 14], snare: [4, 12], hat: [2, 6, 10, 14], pad: true, bassType: 'sawtooth', arpType: 'square' },
};

export const AREA_SPECS: Record<Exclude<MusicArea, 'game'>, MusicSpec> = {
  start: { bpm: 112, mood: 'funky', root: 57 },
  lobby: { bpm: 96, mood: 'chill', root: 60 },
  intro: { bpm: 124, mood: 'hype', root: 62 },
  results: { bpm: 108, mood: 'hype', root: 65 },
  final: { bpm: 132, mood: 'epic', root: 60 },
};

const degToMidi = (root: number, scale: number[], deg: number): number => {
  const n = scale.length;
  return root + scale[((deg % n) + n) % n] + 12 * Math.floor(deg / n);
};

export class MusicPlayer {
  private spec: MusicSpec | null = null;
  private track: GainNode | null = null;
  private timer: number | null = null;
  private step = 0;
  private nextTime = 0;
  private intensity = 0;
  private tempoNow = 100;
  constructor(private ac: AudioContext, private bus: AudioNode) {}

  play(spec: MusicSpec): void {
    if (this.spec && this.spec.bpm === spec.bpm && this.spec.mood === spec.mood && this.spec.root === spec.root && this.timer != null) return;
    this.stop(0.25);
    this.spec = spec;
    this.track = this.ac.createGain();
    this.track.gain.value = 0.0001;
    this.track.gain.linearRampToValueAtTime(1, this.ac.currentTime + 0.4);
    this.track.connect(this.bus);
    this.step = 0;
    this.nextTime = this.ac.currentTime + 0.08;
    this.tempoNow = spec.bpm;
    this.timer = window.setInterval(() => this.pump(), 40);
  }

  stop(fade = 0.3): void {
    if (this.timer != null) clearInterval(this.timer);
    this.timer = null;
    const tr = this.track;
    if (tr) {
      const now = this.ac.currentTime;
      tr.gain.cancelScheduledValues(now);
      tr.gain.setValueAtTime(tr.gain.value, now);
      tr.gain.linearRampToValueAtTime(0.0001, now + fade);
      setTimeout(() => tr.disconnect(), fade * 1000 + 100);
    }
    this.track = null;
    this.spec = null;
  }

  setIntensity(x: number): void { this.intensity = Math.min(1, Math.max(0, x)); }

  private pump(): void {
    if (!this.spec || !this.track) return;
    const target = this.spec.bpm * (1 + 0.28 * this.intensity);
    while (this.nextTime < this.ac.currentTime + 0.18) {
      this.tempoNow += (target - this.tempoNow) * 0.15;
      this.playStep(this.step, this.nextTime);
      this.nextTime += 60 / this.tempoNow / 4;
      this.step++;
    }
  }

  private playStep(step: number, t: number): void {
    const spec = this.spec!;
    const m = MOODS[spec.mood];
    const out = this.track!;
    const ac = this.ac;
    const i = step % 16;
    const bar = Math.floor(step / 16) % m.prog.length;
    const chord = m.prog[bar];
    const root = spec.root ?? 60;
    const I = this.intensity;
    const beat = 60 / this.tempoNow;
    // drums
    if (m.kick.includes(i)) osc(ac, out, { f: 150, f2: 42, t, d: 0.14, v: 0.55 });
    if (m.snare.includes(i)) { noise(ac, out, { t, d: 0.14, v: 0.22, type: 'bandpass', f: 1900, q: 0.8 }); osc(ac, out, { type: 'triangle', f: 190, f2: 120, t, d: 0.08, v: 0.2 }); }
    const hatOn = m.hat.includes(i) || (I > 0.25 && i % 2 === 0) || (I > 0.55 && i % 2 === 1);
    if (hatOn) noise(ac, out, { t, d: 0.035, v: 0.07 + 0.05 * I, type: 'highpass', f: 7000 });
    // bass
    if (m.bass[i]) osc(ac, out, { type: m.bassType, f: midiToHz(degToMidi(root - 24, m.scale, chord[0])), t, d: beat * 0.42, v: 0.28, lp: 520 });
    // arp / stabs (denser when intense)
    const arpHit = m.arp[i] || (I > 0.6 && i % 2 === 1 && spec.mood !== 'chill');
    if (arpHit) {
      const deg = chord[(i * 7 + (I > 0.7 ? i : 0)) % chord.length];
      const oct = I > 0.75 && i % 4 === 2 ? 24 : 12;
      osc(ac, out, { type: m.arpType, f: midiToHz(degToMidi(root + oct, m.scale, deg)), t, d: beat * 0.22, v: 0.09, lp: 2600 + 1800 * I });
    }
    // pad on bar start
    if (m.pad && i === 0) for (const d of chord) osc(ac, out, { type: 'triangle', f: midiToHz(degToMidi(root, m.scale, d)), t, d: beat * 3.6, v: 0.07, a: 0.3, lp: 1500 });
    // lead flourish on top of the bar for epic/hype when intense
    if (I > 0.8 && i % 8 === 0) osc(ac, out, { type: 'square', f: midiToHz(degToMidi(root + 24, m.scale, chord[2])), t, d: beat * 1.5, v: 0.06, a: 0.02, lp: 3500 });
  }
}
