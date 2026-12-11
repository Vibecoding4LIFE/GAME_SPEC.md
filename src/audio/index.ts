// Audio facade: buses (master/music/sfx/voice), SFX, area music, speech. Implements GameAudio.
import { getSettings, onSettings } from '../core/app-settings';
import type { GameAudio, SfxName } from '../core/game-api';
import { AREA_SPECS, MusicPlayer, type MusicArea, type MusicSpec } from './music';
import { playSfx } from './sfx';

class AudioFacade implements GameAudio {
  private ac: AudioContext | null = null;
  private master!: GainNode; private musicBus!: GainNode; private sfxBus!: GainNode;
  private player: MusicPlayer | null = null;
  private wantArea: { area: MusicArea; spec?: MusicSpec } | null = null;
  private intensity = 0;
  private lastSfx = new Map<string, number>();

  constructor() {
    onSettings(() => this.applyVolumes());
    document.addEventListener('visibilitychange', () => {
      if (!this.ac) return;
      if (document.hidden) void this.ac.suspend(); else if (!getSettings().mute) void this.ac.resume();
    });
    const unlock = () => { this.unlock(); };
    for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(ev, unlock, { passive: true });
  }

  /** Must be called from a user gesture (done automatically on the first input event). */
  unlock(): void {
    if (!this.ac) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ac = new Ctor({ latencyHint: 'interactive' });
      this.ac = ac;
      const comp = ac.createDynamicsCompressor();
      this.master = ac.createGain(); this.musicBus = ac.createGain(); this.sfxBus = ac.createGain();
      this.musicBus.connect(this.master); this.sfxBus.connect(this.master);
      this.master.connect(comp).connect(ac.destination);
      this.player = new MusicPlayer(ac, this.musicBus);
      this.applyVolumes();
      this.player.setIntensity(this.intensity);
      if (this.wantArea) this.music(this.wantArea.area, this.wantArea.spec);
    }
    if (this.ac.state === 'suspended' && !document.hidden) void this.ac.resume();
  }

  private applyVolumes(): void {
    if (!this.ac) return;
    const s = getSettings();
    const t = this.ac.currentTime;
    this.master.gain.setTargetAtTime(s.mute ? 0 : s.volMaster, t, 0.03);
    this.musicBus.gain.setTargetAtTime(s.volMusic * 0.55, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(s.volSfx, t, 0.03);
    if (!s.mute && s.voiceOn === false) window.speechSynthesis?.cancel();
  }

  sfx(name: SfxName, opts?: { pitch?: number; volume?: number }): void {
    if (!this.ac || this.ac.state !== 'running' || getSettings().mute) return;
    const now = performance.now();
    if (now - (this.lastSfx.get(name) ?? 0) < 25) return; // avoid stacking identical sounds
    this.lastSfx.set(name, now);
    playSfx(this.ac, this.sfxBus, name, opts?.pitch ?? 1, opts?.volume ?? 1);
  }

  setIntensity(x: number): void { this.intensity = x; this.player?.setIntensity(x); }

  /** Switch background music. For area 'game' pass the game's GameMeta.music. */
  music(area: MusicArea | 'off', spec?: MusicSpec): void {
    if (area === 'off') { this.wantArea = null; this.player?.stop(); return; }
    this.wantArea = { area, spec };
    if (area !== 'game') this.intensity = 0;
    this.player?.setIntensity(this.intensity);
    const sp = area === 'game' ? spec ?? { bpm: 120, mood: 'hype' as const, root: 60 } : AREA_SPECS[area];
    if (area === 'game' && !sp.root) sp.root = 55 + (sp.bpm % 7);
    this.player?.play(sp);
  }

  /** Moderator voice (speechSynthesis, de-DE). Volume = master * voice. */
  speak(text: string): void {
    const s = getSettings();
    if (!s.voiceOn || s.mute || s.volVoice <= 0 || !('speechSynthesis' in window)) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = s.lang === 'de' ? 'de-DE' : 'en-US';
      u.volume = Math.min(1, s.volMaster * s.volVoice);
      u.rate = 1.08; u.pitch = 1.15;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch { /* speech not available */ }
  }
}

export const audio = new AudioFacade();
export type { MusicArea };
