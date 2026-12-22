/**
 * 100% procedural Web Audio Japanese dark-fantasy soundtrack + shrine ambience + combat SFX:
 * - Atmospheric In-sen / Hirajoshi dark-fantasy BGM: plucked koto motifs, breathy shakuhachi flute,
 *   deep taiko drum pulse, and warm nocturnal D-minor bowed drone bed (68 BPM)
 * - Soft filtered mountain wind + distant bronze shrine bell harmonics
 * - Punchy layered katana slash, ink whip/splash crack, heavy impact sub-thump, and footstep SFX
 * - Autoplay-safe (starts only after user gesture), clean mute toggle & master volume control
 */

import type { CombatAudioEvent } from './types';

// Japanese In-sen scale in D (D, Eb, G, A, C) across 3 octaves — moody dark-fantasy shrine color
const INSEN_KOTO_NOTES = [
  146.83, // D3
  155.56, // Eb3
  196.0, // G3
  220.0, // A3
  261.63, // C4
  293.66, // D4
  311.13, // Eb4
  392.0, // G4
  440.0, // A4
  523.25, // C5
];

// 32-step (4-bar, 8th-note) evolving koto arpeggio phrases (-1 = rest)
const KOTO_PATTERNS: readonly (readonly number[])[] = [
  [0, -1, 3, 5, -1, 6, 5, 3, 2, -1, 3, 5, 4, -1, 3, -1, 0, -1, 5, 7, -1, 6, 5, 3, 1, -1, 3, 2, 0, -1, -1, -1],
  [5, -1, 6, 5, 3, -1, 2, 3, 5, -1, 8, 7, 6, -1, 5, -1, 3, -1, 5, 6, -1, 8, 9, 8, 6, -1, 5, 3, 2, -1, 0, -1],
  [0, 3, 5, -1, 6, -1, 5, 3, 2, -1, 0, 1, 2, -1, 3, -1, 5, -1, 7, -1, 6, 5, 3, 2, 1, -1, 0, -1, 3, -1, -1, -1],
];

// Sparse haunting shakuhachi phrases [stepIndex, freqHz, durationSec, bendToHz]
const SHAKUHACHI_PHRASES: readonly (readonly [number, number, number, number])[] = [
  [0, 293.66, 3.1, 311.13], // D4 -> Eb4 mournful swell
  [8, 440.0, 2.8, 392.0], // A4 -> G4 falling breath
  [16, 311.13, 3.0, 293.66], // Eb4 -> D4 nocturnal resolve
  [24, 261.63, 3.2, 220.0], // C4 -> A3 fading shadow
];

export class ShrineAmbienceAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private combatNoiseBuffer: AudioBuffer | null = null;
  private hitNoiseBuffer: AudioBuffer | null = null;
  private lastCombatSoundAt = new Map<string, number>();
  private chimeTimer: number | null = null;
  private bgmTimer: number | null = null;
  private enabled = false;
  private volume = 0.72; // 0..1 user master volume
  private bgmStep = 0;
  private bgmBarCycle = 0;

  private ensureCombatNoiseBuffers(ctx: AudioContext): void {
    if (!this.combatNoiseBuffer) {
      const len = Math.floor(ctx.sampleRate * 2);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      this.combatNoiseBuffer = buf;
    }
    if (!this.hitNoiseBuffer) {
      const len = Math.floor(ctx.sampleRate * 0.22);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        ch[i] = (Math.random() * 2 - 1) * Math.exp((-i / len) * 5.6);
      }
      this.hitNoiseBuffer = buf;
    }
  }

  private createNoiseBurstSource(
    ctx: AudioContext,
    dur: number,
    useDecayingHitBuffer = false
  ): { src: AudioBufferSourceNode; offset: number; playDur: number } {
    this.ensureCombatNoiseBuffers(ctx);
    const src = ctx.createBufferSource();
    if (useDecayingHitBuffer && this.hitNoiseBuffer) {
      src.buffer = this.hitNoiseBuffer;
      return { src, offset: 0, playDur: Math.min(dur, this.hitNoiseBuffer.duration) };
    }
    const buf = this.combatNoiseBuffer!;
    src.buffer = buf;
    const maxOffset = Math.max(0, buf.duration - dur - 0.02);
    const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;
    return { src, offset, playDur: dur };
  }

  private bindAutoDisconnect(
    source: AudioScheduledSourceNode,
    ...nodes: AudioNode[]
  ): void {
    source.onended = () => {
      try {
        source.disconnect();
      } catch {
        // Already disconnected
      }
      for (let i = 0; i < nodes.length; i++) {
        try {
          nodes[i].disconnect();
        } catch {
          // Already disconnected
        }
      }
    };
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(nextVolume: number): void {
    this.volume = Math.max(0, Math.min(1, nextVolume));
    if (this.enabled && this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      const targetGain = Math.max(0.0001, this.volume * 0.44);
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(targetGain, now, 0.05);
    }
  }

  public toggle(): boolean {
    if (this.enabled) {
      this.stop();
    } else {
      this.start();
    }
    return this.enabled;
  }

  public start(): void {
    if (this.enabled) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.0001;
      this.masterGain.connect(this.ctx.destination);

      // Shared 2-second pink-tinted noise buffer for wind, shakuhachi breath, and ink/blade slashes
      const bufferSize = this.ctx.sampleRate * 2;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2) * 0.42;
      }
      this.noiseBuffer = noiseBuffer;
      this.ensureCombatNoiseBuffers(this.ctx);

      // 1. Soft nocturnal mountain wind bed
      const windSource = this.ctx.createBufferSource();
      windSource.buffer = noiseBuffer;
      windSource.loop = true;

      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 250;
      windFilter.Q.value = 1.5;

      const windLfo = this.ctx.createOscillator();
      windLfo.type = 'sine';
      windLfo.frequency.value = 0.085;
      const windLfoGain = this.ctx.createGain();
      windLfoGain.gain.value = 88;
      windLfo.connect(windLfoGain);
      windLfoGain.connect(windFilter.frequency);

      const windGain = this.ctx.createGain();
      windGain.gain.value = 0.2;

      windSource.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(this.masterGain);

      windSource.start();
      windLfo.start();

      // 2. Warm nocturnal D2 + A2 dark shrine drone pad (low-pass filtered bowed strings feel)
      const droneFilter = this.ctx.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.frequency.value = 210;
      droneFilter.Q.value = 0.9;

      const droneGain = this.ctx.createGain();
      droneGain.gain.value = 0.085;

      const droneOsc1 = this.ctx.createOscillator();
      droneOsc1.type = 'sawtooth';
      droneOsc1.frequency.value = 73.42; // D2
      const droneOsc2 = this.ctx.createOscillator();
      droneOsc2.type = 'triangle';
      droneOsc2.frequency.value = 110.0; // A2
      const droneOsc3 = this.ctx.createOscillator();
      droneOsc3.type = 'sine';
      droneOsc3.frequency.value = 73.85; // Gentle chorus beating

      const droneLfo = this.ctx.createOscillator();
      droneLfo.type = 'sine';
      droneLfo.frequency.value = 0.11;
      const droneLfoGain = this.ctx.createGain();
      droneLfoGain.gain.value = 55;
      droneLfo.connect(droneLfoGain);
      droneLfoGain.connect(droneFilter.frequency);

      droneOsc1.connect(droneFilter);
      droneOsc2.connect(droneFilter);
      droneOsc3.connect(droneFilter);
      droneFilter.connect(droneGain);
      droneGain.connect(this.masterGain);

      droneOsc1.start();
      droneOsc2.start();
      droneOsc3.start();
      droneLfo.start();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      const targetGain = Math.max(0.0001, this.volume * 0.44);
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.exponentialRampToValueAtTime(targetGain, now + 0.75);
    }

    this.enabled = true;
    this.scheduleChime();
    this.startBgmLoop();
  }

  private startBgmLoop(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
    }
    // 68 BPM -> 8th-note step = 441 ms
    const stepMs = 441;
    this.tickBgmStep();
    this.bgmTimer = window.setInterval(() => {
      if (!this.enabled || !this.ctx || !this.masterGain) return;
      this.tickBgmStep();
    }, stepMs);
  }

  private tickBgmStep(): void {
    if (!this.ctx || !this.masterGain) return;
    const stepInPhrase = this.bgmStep % 32;
    const pattern = KOTO_PATTERNS[this.bgmBarCycle % KOTO_PATTERNS.length];
    const noteIdx = pattern[stepInPhrase];

    // Plucked Koto arpeggio voice
    if (noteIdx >= 0) {
      const freq = INSEN_KOTO_NOTES[noteIdx];
      const accent = stepInPhrase % 8 === 0 ? 1.0 : stepInPhrase % 4 === 0 ? 0.82 : 0.65;
      this.playKotoPluck(freq, accent);
    }

    // Subtle deep Taiko pulse on dark phrase downbeats & syncopations
    if (stepInPhrase === 0 || stepInPhrase === 16) {
      this.playTaikoPulse(0.95);
    } else if (stepInPhrase === 12 || stepInPhrase === 28) {
      this.playTaikoPulse(0.55);
    } else if (stepInPhrase === 14 && this.bgmBarCycle % 2 === 1) {
      this.playTaikoPulse(0.4);
    }

    // Breathy Shakuhachi bamboo flute phrases on alternating cycles
    if (this.bgmBarCycle % 2 === 0 || stepInPhrase === 16) {
      for (let i = 0; i < SHAKUHACHI_PHRASES.length; i++) {
        const [triggerStep, freq, dur, bendTo] = SHAKUHACHI_PHRASES[i];
        if (stepInPhrase === triggerStep) {
          this.playShakuhachiPhrase(freq, bendTo, dur);
        }
      }
    }

    this.bgmStep++;
    if (this.bgmStep % 32 === 0) {
      this.bgmBarCycle++;
    }
  }

  private playKotoPluck(freq: number, velocity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc2.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, now);
    osc2.frequency.setValueAtTime(freq * 2.003, now);

    // Bright initial silk-string pluck darkening swiftly into warm woody resonance
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(3400, freq * 6.5), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(260, freq * 1.4), now + 0.85);
    filter.Q.value = 1.6;

    const env = ctx.createGain();
    const peak = 0.082 * velocity;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(peak, now + 0.009);
    env.gain.exponentialRampToValueAtTime(peak * 0.28, now + 0.22);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.55);

    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.24;

    osc1.connect(filter);
    osc2.connect(harmGain);
    harmGain.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 1.6);
    osc2.stop(now + 1.6);
  }

  private playShakuhachiPhrase(startFreq: number, bendFreq: number, duration: number): void {
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(bendFreq, now + duration * 0.62);

    // Gentle expressive vibrato
    const vib = ctx.createOscillator();
    vib.type = 'sine';
    vib.frequency.value = 4.6;
    const vibGain = ctx.createGain();
    vibGain.gain.setValueAtTime(0.0, now);
    vibGain.gain.linearRampToValueAtTime(startFreq * 0.014, now + duration * 0.45);
    vib.connect(vibGain);
    vibGain.connect(osc.frequency);

    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = 'lowpass';
    toneFilter.frequency.value = 1150;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.058, now + duration * 0.26);
    env.gain.exponentialRampToValueAtTime(0.044, now + duration * 0.72);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(toneFilter);
    toneFilter.connect(env);
    env.connect(this.masterGain);

    // Subtle airy bamboo breath layer
    if (this.noiseBuffer) {
      const breath = ctx.createBufferSource();
      breath.buffer = this.noiseBuffer;
      breath.loop = true;

      const breathBand = ctx.createBiquadFilter();
      breathBand.type = 'bandpass';
      breathBand.frequency.setValueAtTime(startFreq * 2.2, now);
      breathBand.Q.value = 3.2;

      const breathEnv = ctx.createGain();
      breathEnv.gain.setValueAtTime(0.0001, now);
      breathEnv.gain.exponentialRampToValueAtTime(0.022, now + duration * 0.24);
      breathEnv.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.95);

      breath.connect(breathBand);
      breathBand.connect(breathEnv);
      breathEnv.connect(this.masterGain);
      breath.start(now);
      breath.stop(now + duration + 0.05);
    }

    osc.start(now);
    vib.start(now);
    osc.stop(now + duration + 0.05);
    vib.stop(now + duration + 0.05);
  }

  private playTaikoPulse(intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(104, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.34);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.145 * intensity, now + 0.016);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 220;

    osc.connect(lp);
    lp.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.58);
  }

  private scheduleChime(): void {
    if (this.chimeTimer !== null) {
      window.clearTimeout(this.chimeTimer);
    }
    const delayMs = 8500 + Math.random() * 11000;
    this.chimeTimer = window.setTimeout(() => {
      if (!this.enabled || !this.ctx || !this.masterGain) return;
      this.playDistantBell();
      this.scheduleChime();
    }, delayMs);
  }

  private playDistantBell(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [220, 261.63, 293.66, 392.0, 440];
    const baseFreq = notes[Math.floor(Math.random() * notes.length)];

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(baseFreq, now);
    osc2.frequency.setValueAtTime(baseFreq * 2.01, now);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.048, now + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 4.4);

    osc1.connect(env);
    osc2.connect(env);
    env.connect(this.masterGain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 4.5);
    osc2.stop(now + 4.5);
  }

  /** Subtle two-tone Japanese harmonic when discovering a forgotten relic or shrine site */
  public playDiscoveryChime(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const freqs = [293.66, 440.0]; // D4 -> A4 resonant shrine fifth

    freqs.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + idx * 0.14;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.exponentialRampToValueAtTime(0.085, start + 0.03);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 2.8);

      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 2.9);
    });
  }

  /** Subtle muffled stone/earth footstep or landing tap. */
  public playFootstep(type: 'step' | 'land' | 'jump', intensity: number): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const gainScale = Math.min(1, Math.max(0.15, intensity));

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    const baseFreq = type === 'land' ? 88 : type === 'jump' ? 148 : 114 + Math.random() * 24;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + (type === 'land' ? 0.12 : 0.065));

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = type === 'land' ? 290 : 440;

    const env = this.ctx.createGain();
    const peak = (type === 'land' ? 0.11 : type === 'jump' ? 0.058 : 0.05) * gainScale;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(peak, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + (type === 'land' ? 0.14 : 0.075));

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  /** Punchy layered katana draw/sheathe, slash whoosh, blade-on-enemy hit impact, and dodge SFX. */
  public playCombatSound(kind: CombatAudioEvent['kind'], intensity = 1): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const gainScale = Math.min(1, Math.max(0.25, intensity));

    // Coalesce identical rapid-fire combat SFX (e.g., cleaving 3 surrounding enemies in one frame)
    const minInterval =
      kind === 'hit_light' || kind === 'hit_heavy' || kind === 'spark' || kind === 'block' || kind === 'parry'
        ? 0.038
        : kind === 'enemy_death'
          ? 0.055
          : kind === 'slash_light' || kind === 'slash_heavy' || kind === 'thrust' || kind === 'shadow_dash'
            ? 0.045
            : 0;
    if (minInterval > 0) {
      const prevAt = this.lastCombatSoundAt.get(kind);
      if (prevAt !== undefined && now - prevAt < minInterval) {
        return;
      }
      this.lastCombatSoundAt.set(kind, now);
    }

    if (kind === 'hit_light' || kind === 'hit_heavy') {
      const heavy = kind === 'hit_heavy';
      // 1. Crisp blade-bite crunch transient (reuses precomputed decaying noise buffer)
      const dur = heavy ? 0.19 : 0.12;
      const { src, offset, playDur } = this.createNoiseBurstSource(ctx, dur, true);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(heavy ? 1850 : 2450, now);
      bp.frequency.exponentialRampToValueAtTime(heavy ? 480 : 720, now + dur);
      bp.Q.value = heavy ? 1.4 : 1.9;

      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0001, now);
      nEnv.gain.exponentialRampToValueAtTime((heavy ? 0.34 : 0.24) * gainScale, now + 0.005);
      nEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      src.connect(bp);
      bp.connect(nEnv);
      nEnv.connect(this.masterGain);
      this.bindAutoDisconnect(src, bp, nEnv);
      src.start(now, offset, playDur);

      // 2. Metallic steel-armor resonance clang
      const clang = ctx.createOscillator();
      clang.type = 'triangle';
      clang.frequency.setValueAtTime(heavy ? 940 : 1420, now);
      clang.frequency.exponentialRampToValueAtTime(heavy ? 290 : 510, now + (heavy ? 0.16 : 0.095));
      const cEnv = ctx.createGain();
      cEnv.gain.setValueAtTime(0.0001, now);
      cEnv.gain.exponentialRampToValueAtTime((heavy ? 0.12 : 0.085) * gainScale, now + 0.004);
      cEnv.gain.exponentialRampToValueAtTime(0.0001, now + (heavy ? 0.18 : 0.1));
      clang.connect(cEnv);
      cEnv.connect(this.masterGain);
      this.bindAutoDisconnect(clang, cEnv);
      clang.start(now);
      clang.stop(now + (heavy ? 0.19 : 0.11));

      // 3. Visceral body-impact low thud
      const thud = ctx.createOscillator();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(heavy ? 165 : 138, now);
      thud.frequency.exponentialRampToValueAtTime(heavy ? 36 : 52, now + (heavy ? 0.18 : 0.1));
      const tEnv = ctx.createGain();
      tEnv.gain.setValueAtTime(0.0001, now);
      tEnv.gain.exponentialRampToValueAtTime((heavy ? 0.32 : 0.18) * gainScale, now + 0.006);
      tEnv.gain.exponentialRampToValueAtTime(0.0001, now + (heavy ? 0.2 : 0.11));
      thud.connect(tEnv);
      tEnv.connect(this.masterGain);
      this.bindAutoDisconnect(thud, tEnv);
      thud.start(now);
      thud.stop(now + (heavy ? 0.21 : 0.12));
      return;
    }

    if (kind === 'enemy_telegraph') {
      // Eerie rising bronze-guttural warning cue so player can read incoming attacks by ear
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(165, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.24);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520, now);
      bp.frequency.exponentialRampToValueAtTime(1250, now + 0.24);
      bp.Q.value = 3.2;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.11 * gainScale, now + 0.08);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.connect(bp);
      bp.connect(env);
      env.connect(this.masterGain);
      this.bindAutoDisconnect(osc, bp, env);
      osc.start(now);
      osc.stop(now + 0.3);
      return;
    }

    if (kind === 'enemy_attack') {
      // Heavy low-pitched dark claw / ink-wind swipe (reuses shared precomputed noise buffer)
      const dur = 0.24;
      const { src, offset, playDur } = this.createNoiseBurstSource(ctx, dur, false);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(760, now);
      bp.frequency.exponentialRampToValueAtTime(180, now + dur);
      bp.Q.value = 1.4;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.22 * gainScale, now + 0.018);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(bp);
      bp.connect(env);
      env.connect(this.masterGain);
      this.bindAutoDisconnect(src, bp, env);
      src.start(now, offset, playDur);

      const growl = ctx.createOscillator();
      growl.type = 'triangle';
      growl.frequency.setValueAtTime(145, now);
      growl.frequency.exponentialRampToValueAtTime(52, now + 0.2);
      const gEnv = ctx.createGain();
      gEnv.gain.setValueAtTime(0.0001, now);
      gEnv.gain.exponentialRampToValueAtTime(0.14 * gainScale, now + 0.015);
      gEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      growl.connect(gEnv);
      gEnv.connect(this.masterGain);
      this.bindAutoDisconnect(growl, gEnv);
      growl.start(now);
      growl.stop(now + 0.24);
      return;
    }

    if (kind === 'enemy_death') {
      // Hollow spirit dissipation + wet ink mist hiss (reuses shared precomputed noise buffer)
      const dur = 0.55;
      const { src, offset, playDur } = this.createNoiseBurstSource(ctx, dur, false);
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(1280, now);
      hp.frequency.exponentialRampToValueAtTime(260, now + dur);
      hp.Q.value = 1.8;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.16 * gainScale, now + 0.04);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(hp);
      hp.connect(env);
      env.connect(this.masterGain);
      this.bindAutoDisconnect(src, hp, env);
      src.start(now, offset, playDur);

      const fall = ctx.createOscillator();
      fall.type = 'sine';
      fall.frequency.setValueAtTime(190, now);
      fall.frequency.exponentialRampToValueAtTime(42, now + 0.48);
      const fEnv = ctx.createGain();
      fEnv.gain.setValueAtTime(0.0001, now);
      fEnv.gain.exponentialRampToValueAtTime(0.2 * gainScale, now + 0.02);
      fEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
      fall.connect(fEnv);
      fEnv.connect(this.masterGain);
      this.bindAutoDisconnect(fall, fEnv);
      fall.start(now);
      fall.stop(now + 0.55);
      return;
    }

    if (kind === 'player_hit') {
      // Visceral armor impact + low somatic thump
      const thud = ctx.createOscillator();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(152, now);
      thud.frequency.exponentialRampToValueAtTime(38, now + 0.19);
      const tEnv = ctx.createGain();
      tEnv.gain.setValueAtTime(0.0001, now);
      tEnv.gain.exponentialRampToValueAtTime(0.32 * gainScale, now + 0.006);
      tEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);
      thud.connect(tEnv);
      tEnv.connect(this.masterGain);
      thud.start(now);
      thud.stop(now + 0.22);

      const crunch = ctx.createOscillator();
      crunch.type = 'sawtooth';
      crunch.frequency.setValueAtTime(420, now);
      crunch.frequency.exponentialRampToValueAtTime(110, now + 0.12);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 980;
      const cEnv = ctx.createGain();
      cEnv.gain.setValueAtTime(0.0001, now);
      cEnv.gain.exponentialRampToValueAtTime(0.14 * gainScale, now + 0.005);
      cEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      crunch.connect(lp);
      lp.connect(cEnv);
      cEnv.connect(this.masterGain);
      crunch.start(now);
      crunch.stop(now + 0.15);
      return;
    }

    if (kind === 'player_death') {
      // Deep fallen samurai bronze resonance
      const gong = ctx.createOscillator();
      gong.type = 'triangle';
      gong.frequency.setValueAtTime(118, now);
      gong.frequency.exponentialRampToValueAtTime(52, now + 1.15);
      const gEnv = ctx.createGain();
      gEnv.gain.setValueAtTime(0.0001, now);
      gEnv.gain.exponentialRampToValueAtTime(0.28 * gainScale, now + 0.03);
      gEnv.gain.exponentialRampToValueAtTime(0.0001, now + 1.25);
      gong.connect(gEnv);
      gEnv.connect(this.masterGain);
      gong.start(now);
      gong.stop(now + 1.3);
      return;
    }

    if (kind === 'encounter_complete') {
      // Serene Japanese In-sen pentatonic victory chime (D4 - A4 - D5)
      const freqs = [293.66, 440.0, 587.33];
      freqs.forEach((freq, idx) => {
        const t0 = now + idx * 0.12;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.exponentialRampToValueAtTime(0.11 * gainScale, t0 + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.1);
        osc.connect(env);
        env.connect(this.masterGain!);
        osc.start(t0);
        osc.stop(t0 + 1.15);
      });
      return;
    }

    if (kind === 'encounter_start') {
      // Deep shrine taiko double-strike heralding newly awakened Shadow-Oni
      [0, 0.18].forEach((offset, idx) => {
        const t0 = now + offset;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(idx === 0 ? 112 : 96, t0);
        osc.frequency.exponentialRampToValueAtTime(42, t0 + 0.36);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.exponentialRampToValueAtTime((idx === 0 ? 0.18 : 0.24) * gainScale, t0 + 0.015);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.45);
        osc.connect(env);
        env.connect(this.masterGain!);
        osc.start(t0);
        osc.stop(t0 + 0.48);
      });
      return;
    }

    if (kind === 'gate_unlock') {
      // Resonant bronze temple bell + shimmering spirit ward shatter
      const bellFreqs = [146.83, 220.0, 293.66, 440.0];
      bellFreqs.forEach((freq, idx) => {
        const t0 = now + idx * 0.07;
        const osc = ctx.createOscillator();
        osc.type = idx < 2 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.exponentialRampToValueAtTime((0.14 - idx * 0.02) * gainScale, t0 + 0.025);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.1);
        osc.connect(env);
        env.connect(this.masterGain!);
        osc.start(t0);
        osc.stop(t0 + 2.2);
      });
      return;
    }

    if (kind === 'boss_approach') {
      // Subtle ominous low-register shrine horn & deep sub-pulse on entering Area 5
      const drone = ctx.createOscillator();
      drone.type = 'sawtooth';
      drone.frequency.setValueAtTime(65.41, now); // C2
      drone.frequency.exponentialRampToValueAtTime(55.0, now + 1.8); // A1 ominous descent
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(190, now);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.16 * gainScale, now + 0.45);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
      drone.connect(lp);
      lp.connect(env);
      env.connect(this.masterGain);
      drone.start(now);
      drone.stop(now + 2.3);
      return;
    }

    if (kind === 'boss_intro') {
      // Ominous royal bronze war horn + deep twin taiko tolls announcing The Skeletal King
      const hornFreqs = [73.42, 110.0]; // D2 + A2 hollow sovereign fifth
      hornFreqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(f * 0.94, now);
        osc.frequency.exponentialRampToValueAtTime(f, now + 0.55);
        osc.frequency.setValueAtTime(f, now + 1.8);
        osc.frequency.exponentialRampToValueAtTime(f * 0.92, now + 2.6);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(140, now);
        lp.frequency.exponentialRampToValueAtTime(idx === 0 ? 480 : 620, now + 0.7);
        lp.frequency.exponentialRampToValueAtTime(160, now + 2.6);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.exponentialRampToValueAtTime((idx === 0 ? 0.16 : 0.1) * gainScale, now + 0.35);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 2.7);
        osc.connect(lp);
        lp.connect(env);
        env.connect(this.masterGain!);
        this.bindAutoDisconnect(osc, lp, env);
        osc.start(now);
        osc.stop(now + 2.75);
      });
      [0.0, 0.36].forEach((offset, idx) => {
        const t0 = now + offset;
        const drum = ctx.createOscillator();
        drum.type = 'sine';
        drum.frequency.setValueAtTime(idx === 0 ? 118 : 92, t0);
        drum.frequency.exponentialRampToValueAtTime(34, t0 + 0.55);
        const dEnv = ctx.createGain();
        dEnv.gain.setValueAtTime(0.0001, t0);
        dEnv.gain.exponentialRampToValueAtTime((idx === 0 ? 0.24 : 0.3) * gainScale, t0 + 0.015);
        dEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.65);
        drum.connect(dEnv);
        dEnv.connect(this.masterGain!);
        this.bindAutoDisconnect(drum, dEnv);
        drum.start(t0);
        drum.stop(t0 + 0.68);
      });
      return;
    }

    if (kind === 'boss_charge') {
      // Heavy skeletal warhorse hoof thunder + metallic naginata wind rush
      [0, 0.11, 0.22].forEach((offset, idx) => {
        const t0 = now + offset;
        const hoof = ctx.createOscillator();
        hoof.type = 'triangle';
        hoof.frequency.setValueAtTime(104 - idx * 8, t0);
        hoof.frequency.exponentialRampToValueAtTime(38, t0 + 0.09);
        const hEnv = ctx.createGain();
        hEnv.gain.setValueAtTime(0.0001, t0);
        hEnv.gain.exponentialRampToValueAtTime((0.18 + idx * 0.03) * gainScale, t0 + 0.006);
        hEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.11);
        hoof.connect(hEnv);
        hEnv.connect(this.masterGain!);
        this.bindAutoDisconnect(hoof, hEnv);
        hoof.start(t0);
        hoof.stop(t0 + 0.12);
      });
      const dur = 0.36;
      const { src, offset, playDur } = this.createNoiseBurstSource(ctx, dur, false);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(380, now);
      bp.frequency.exponentialRampToValueAtTime(1400, now + dur * 0.55);
      bp.frequency.exponentialRampToValueAtTime(220, now + dur);
      bp.Q.value = 1.6;
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0001, now);
      nEnv.gain.exponentialRampToValueAtTime(0.2 * gainScale, now + 0.08);
      nEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(bp);
      bp.connect(nEnv);
      nEnv.connect(this.masterGain);
      this.bindAutoDisconnect(src, bp, nEnv);
      src.start(now, offset, playDur);
      return;
    }

    if (kind === 'boss_slam') {
      // Seismic naginata shockwave impact + stone fracture crunch
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(135, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + 0.48);
      const sEnv = ctx.createGain();
      sEnv.gain.setValueAtTime(0.0001, now);
      sEnv.gain.exponentialRampToValueAtTime(0.38 * gainScale, now + 0.01);
      sEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
      sub.connect(sEnv);
      sEnv.connect(this.masterGain);
      this.bindAutoDisconnect(sub, sEnv);
      sub.start(now);
      sub.stop(now + 0.58);

      const dur = 0.34;
      const { src, offset, playDur } = this.createNoiseBurstSource(ctx, dur, true);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, now);
      lp.frequency.exponentialRampToValueAtTime(190, now + dur);
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0001, now);
      nEnv.gain.exponentialRampToValueAtTime(0.34 * gainScale, now + 0.006);
      nEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(lp);
      lp.connect(nEnv);
      nEnv.connect(this.masterGain);
      this.bindAutoDisconnect(src, lp, nEnv);
      src.start(now, offset, playDur);
      return;
    }

    if (kind === 'boss_phase2') {
      // Shattering spectral steed roar + rising cursed minor-second sovereign chord
      const dur = 0.85;
      const { src, offset, playDur } = this.createNoiseBurstSource(ctx, dur, false);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1800, now);
      bp.frequency.exponentialRampToValueAtTime(240, now + dur);
      bp.Q.value = 1.9;
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0001, now);
      nEnv.gain.exponentialRampToValueAtTime(0.28 * gainScale, now + 0.04);
      nEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(bp);
      bp.connect(nEnv);
      nEnv.connect(this.masterGain);
      this.bindAutoDisconnect(src, bp, nEnv);
      src.start(now, offset, playDur);

      [73.42, 110.0, 155.56].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(freq * 0.85, now);
        osc.frequency.exponentialRampToValueAtTime(freq, now + 0.42);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(280, now);
        lp.frequency.exponentialRampToValueAtTime(980, now + 0.45);
        lp.frequency.exponentialRampToValueAtTime(220, now + 1.5);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.exponentialRampToValueAtTime((0.14 - idx * 0.025) * gainScale, now + 0.1);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 1.55);
        osc.connect(lp);
        lp.connect(env);
        env.connect(this.masterGain!);
        this.bindAutoDisconnect(osc, lp, env);
        osc.start(now);
        osc.stop(now + 1.6);
      });
      return;
    }

    if (kind === 'boss_defeat') {
      // Solemn descending bronze temple bell chord releasing the forgotten sovereign
      const chord = [293.66, 220.0, 146.83, 110.0];
      chord.forEach((freq, idx) => {
        const t0 = now + idx * 0.18;
        const osc = ctx.createOscillator();
        osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.985, t0 + 3.2);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.exponentialRampToValueAtTime((0.15 - idx * 0.018) * gainScale, t0 + 0.04);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 3.4);
        osc.connect(env);
        env.connect(this.masterGain!);
        this.bindAutoDisconnect(osc, env);
        osc.start(t0);
        osc.stop(t0 + 3.5);
      });
      return;
    }

    if (kind === 'level_complete') {
      // Noble ascending In-sen resolution chord (D4 -> A4 -> D5 -> F#5/E5 shrine bell)
      const freqs = [293.66, 440.0, 587.33, 659.25];
      freqs.forEach((freq, idx) => {
        const t0 = now + idx * 0.16;
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.exponentialRampToValueAtTime(0.12 * gainScale, t0 + 0.03);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.4);
        osc.connect(env);
        env.connect(this.masterGain!);
        osc.start(t0);
        osc.stop(t0 + 2.5);
      });
      return;
    }

    if (kind === 'magic_soul_flame') {
      // Searing blade ignition: sweeping filtered crimson flame burst + steel harmonic shimmer
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.18);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.58);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(480, now);
      bp.frequency.exponentialRampToValueAtTime(1600, now + 0.22);
      bp.Q.value = 1.4;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.18 * gainScale, now + 0.05);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
      osc.connect(bp);
      bp.connect(env);
      env.connect(this.masterGain!);
      this.bindAutoDisconnect(osc, bp, env);
      osc.start(now);
      osc.stop(now + 0.65);
      return;
    }

    if (kind === 'magic_fireball_cast') {
      // Whooshing launch of compressed dark-crimson ember sphere
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.34);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.2 * gainScale, now + 0.03);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
      osc.connect(env);
      env.connect(this.masterGain!);
      this.bindAutoDisconnect(osc, env);
      osc.start(now);
      osc.stop(now + 0.42);
      return;
    }

    if (kind === 'magic_fireball_hit') {
      // Deep punchy crimson fire detonation
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.48);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1200, now);
      lp.frequency.exponentialRampToValueAtTime(160, now + 0.46);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.26 * gainScale, now + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
      osc.connect(lp);
      lp.connect(env);
      env.connect(this.masterGain!);
      this.bindAutoDisconnect(osc, lp, env);
      osc.start(now);
      osc.stop(now + 0.56);
      return;
    }

    if (kind === 'magic_frost_seal') {
      // Crystalline icy bell chime + high frost shimmer chord
      [880, 1318.5, 1760].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.035);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.96, now + 0.95);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now + idx * 0.035);
        env.gain.exponentialRampToValueAtTime((0.11 - idx * 0.02) * gainScale, now + idx * 0.035 + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
        osc.connect(env);
        env.connect(this.masterGain!);
        this.bindAutoDisconnect(osc, env);
        osc.start(now + idx * 0.035);
        osc.stop(now + 1.04);
      });
      return;
    }

    if (kind === 'magic_no_energy') {
      // Muted hollow low tick when Soul Energy is too low
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(88, now + 0.14);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.11 * gainScale, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      osc.connect(env);
      env.connect(this.masterGain!);
      this.bindAutoDisconnect(osc, env);
      osc.start(now);
      osc.stop(now + 0.18);
      return;
    }

    if (kind === 'block') {
      // Crisp katana metallic guard clash + braced stance thump
      const dur = 0.14;
      const { src, offset, playDur } = this.createNoiseBurstSource(ctx, dur, true);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400, now);
      bp.frequency.exponentialRampToValueAtTime(860, now + dur);
      bp.Q.value = 2.6;
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0001, now);
      nEnv.gain.exponentialRampToValueAtTime(0.24 * gainScale, now + 0.004);
      nEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(bp);
      bp.connect(nEnv);
      nEnv.connect(this.masterGain);
      this.bindAutoDisconnect(src, bp, nEnv);
      src.start(now, offset, playDur);

      const steel = ctx.createOscillator();
      steel.type = 'triangle';
      steel.frequency.setValueAtTime(1520, now);
      steel.frequency.exponentialRampToValueAtTime(680, now + 0.16);
      const sEnv = ctx.createGain();
      sEnv.gain.setValueAtTime(0.0001, now);
      sEnv.gain.exponentialRampToValueAtTime(0.18 * gainScale, now + 0.004);
      sEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      steel.connect(sEnv);
      sEnv.connect(this.masterGain);
      this.bindAutoDisconnect(steel, sEnv);
      steel.start(now);
      steel.stop(now + 0.19);

      const brace = ctx.createOscillator();
      brace.type = 'sine';
      brace.frequency.setValueAtTime(132, now);
      brace.frequency.exponentialRampToValueAtTime(48, now + 0.12);
      const bEnv = ctx.createGain();
      bEnv.gain.setValueAtTime(0.0001, now);
      bEnv.gain.exponentialRampToValueAtTime(0.2 * gainScale, now + 0.005);
      bEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      brace.connect(bEnv);
      bEnv.connect(this.masterGain);
      this.bindAutoDisconnect(brace, bEnv);
      brace.start(now);
      brace.stop(now + 0.14);
      return;
    }

    if (kind === 'parry') {
      // Resonant crystalline Perfect Parry deflect ring + crisp spark transient
      const dur = 0.11;
      const { src, offset, playDur } = this.createNoiseBurstSource(ctx, dur, true);
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(3400, now);
      hp.Q.value = 3.2;
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0001, now);
      nEnv.gain.exponentialRampToValueAtTime(0.22 * gainScale, now + 0.003);
      nEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(hp);
      hp.connect(nEnv);
      nEnv.connect(this.masterGain);
      this.bindAutoDisconnect(src, hp, nEnv);
      src.start(now, offset, playDur);

      const harmonics = [1680, 2520, 3760];
      harmonics.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.94, now + 0.42);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.exponentialRampToValueAtTime((0.16 - idx * 0.04) * gainScale, now + 0.004);
        env.gain.exponentialRampToValueAtTime(0.0001, now + (0.44 - idx * 0.07));
        osc.connect(env);
        env.connect(this.masterGain!);
        this.bindAutoDisconnect(osc, env);
        osc.start(now);
        osc.stop(now + 0.46);
      });
      return;
    }

    if (kind === 'guard_break') {
      // Heavy posture-shatter metallic discord + sub crash
      const dur = 0.28;
      const { src, offset, playDur } = this.createNoiseBurstSource(ctx, dur, true);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, now);
      bp.frequency.exponentialRampToValueAtTime(240, now + dur);
      bp.Q.value = 1.4;
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0001, now);
      nEnv.gain.exponentialRampToValueAtTime(0.32 * gainScale, now + 0.006);
      nEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(bp);
      bp.connect(nEnv);
      nEnv.connect(this.masterGain);
      this.bindAutoDisconnect(src, bp, nEnv);
      src.start(now, offset, playDur);

      [520, 390].forEach((freq) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.42, now + 0.26);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.exponentialRampToValueAtTime(0.11 * gainScale, now + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.27);
        osc.connect(env);
        env.connect(this.masterGain!);
        this.bindAutoDisconnect(osc, env);
        osc.start(now);
        osc.stop(now + 0.29);
      });
      return;
    }

    if (kind === 'shadow_dash') {
      // Swift high-velocity dark ink-wind snap burst (distinct from regular dodge)
      const dur = 0.22;
      const { src, offset, playDur } = this.createNoiseBurstSource(ctx, dur, false);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1900, now);
      bp.frequency.exponentialRampToValueAtTime(230, now + dur);
      bp.Q.value = 1.65;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.24 * gainScale, now + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(bp);
      bp.connect(env);
      env.connect(this.masterGain);
      this.bindAutoDisconnect(src, bp, env);
      src.start(now, offset, playDur);

      const rush = ctx.createOscillator();
      rush.type = 'triangle';
      rush.frequency.setValueAtTime(420, now);
      rush.frequency.exponentialRampToValueAtTime(92, now + 0.16);
      const rEnv = ctx.createGain();
      rEnv.gain.setValueAtTime(0.0001, now);
      rEnv.gain.exponentialRampToValueAtTime(0.13 * gainScale, now + 0.01);
      rEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      rush.connect(rEnv);
      rEnv.connect(this.masterGain);
      this.bindAutoDisconnect(rush, rEnv);
      rush.start(now);
      rush.stop(now + 0.19);
      return;
    }

    if (kind === 'draw' || kind === 'sheathe') {
      const osc = ctx.createOscillator();
      osc.type = kind === 'draw' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(kind === 'draw' ? 1740 : 620, now);
      osc.frequency.exponentialRampToValueAtTime(
        kind === 'draw' ? 3150 : 210,
        now + (kind === 'draw' ? 0.2 : 0.08)
      );

      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = kind === 'draw' ? 2550 : 900;
      hp.Q.value = kind === 'draw' ? 5.2 : 2.2;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime((kind === 'draw' ? 0.11 : 0.115) * gainScale, now + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'draw' ? 0.32 : 0.11));

      osc.connect(hp);
      hp.connect(env);
      env.connect(this.masterGain);
      this.bindAutoDisconnect(osc, hp, env);
      osc.start(now);
      osc.stop(now + 0.34);
      return;
    }

    // Layer 1: Crisp blade air-cut + wet ink brush whip noise burst (reuses shared precomputed noise buffer)
    const dur = kind === 'slash_heavy' ? 0.28 : kind === 'thrust' ? 0.19 : 0.21;
    const { src, offset, playDur } = this.createNoiseBurstSource(ctx, dur, false);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const startFreq =
      kind === 'slash_heavy' ? 980 : kind === 'thrust' ? 1750 : kind === 'dodge' ? 460 : 1380;
    const endFreq =
      kind === 'slash_heavy' ? 220 : kind === 'thrust' ? 520 : kind === 'dodge' ? 170 : 340;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
    filter.Q.value = kind === 'dodge' ? 1.15 : 1.9;

    const env = ctx.createGain();
    const peak = (kind === 'slash_heavy' ? 0.26 : kind === 'dodge' ? 0.13 : 0.19) * gainScale;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(peak, now + 0.016);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    this.bindAutoDisconnect(src, filter, env);
    src.start(now, offset, playDur);

    if (kind !== 'dodge') {
      // Layer 2: Razor katana steel ring harmonic
      const steel = ctx.createOscillator();
      steel.type = 'triangle';
      steel.frequency.setValueAtTime(
        kind === 'slash_heavy' ? 1180 : kind === 'thrust' ? 1960 : 1580,
        now
      );
      steel.frequency.exponentialRampToValueAtTime(420, now + dur * 0.85);
      const sEnv = ctx.createGain();
      sEnv.gain.setValueAtTime(0.0001, now);
      sEnv.gain.exponentialRampToValueAtTime(
        (kind === 'slash_heavy' ? 0.068 : 0.048) * gainScale,
        now + 0.012
      );
      sEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.9);
      steel.connect(sEnv);
      sEnv.connect(this.masterGain);
      this.bindAutoDisconnect(steel, sEnv);
      steel.start(now);
      steel.stop(now + dur);

      // Layer 3: Visceral low impact punch / ink-cleave sub-thump
      const punch = ctx.createOscillator();
      punch.type = 'sine';
      punch.frequency.setValueAtTime(kind === 'slash_heavy' ? 150 : 122, now);
      punch.frequency.exponentialRampToValueAtTime(38, now + (kind === 'slash_heavy' ? 0.19 : 0.11));
      const pEnv = ctx.createGain();
      pEnv.gain.setValueAtTime(0.0001, now);
      pEnv.gain.exponentialRampToValueAtTime(
        (kind === 'slash_heavy' ? 0.24 : 0.12) * gainScale,
        now + 0.01
      );
      pEnv.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'slash_heavy' ? 0.21 : 0.12));
      punch.connect(pEnv);
      pEnv.connect(this.masterGain);
      this.bindAutoDisconnect(punch, pEnv);
      punch.start(now);
      punch.stop(now + 0.22);
    }
  }

  public stop(): void {
    this.enabled = false;
    if (this.chimeTimer !== null) {
      window.clearTimeout(this.chimeTimer);
      this.chimeTimer = null;
    }
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    }
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
