/**
 * Original Web Audio API sound identity for Concession Recon Engine.
 * Warm e-commerce / logistics mood: soft wooden marimba tones, subtle clicks,
 * and a filtered noise swipe-away swoosh. Zero external or copyrighted audio.
 */

export type SoundEffect =
  | 'upload'
  | 'rejected'
  | 'run'
  | 'copy'
  | 'duplicate'
  | 'clear'
  | 'undo';

export interface SoundPreferences {
  muted: boolean;
  /** Master volume from 0.0 to 1.0 */
  volume: number;
}

const SOUND_PREFS_KEY = 'cre_sound_prefs_v1';
const DEFAULT_PREFS: SoundPreferences = { muted: false, volume: 0.45 };

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function clampVolume(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : DEFAULT_PREFS.volume;
  return Math.max(0, Math.min(1, Math.round(n * 100) / 100));
}

export function loadSoundPrefs(): SoundPreferences {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_PREFS };
    const raw = localStorage.getItem(SOUND_PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<SoundPreferences>;
    return {
      muted: Boolean(parsed.muted),
      volume: clampVolume(parsed.volume),
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveSoundPrefs(prefs: SoundPreferences): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      SOUND_PREFS_KEY,
      JSON.stringify({ muted: Boolean(prefs.muted), volume: clampVolume(prefs.volume) }),
    );
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.4);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

/**
 * Helper to synthesize a single warm wooden/marimba note with soft low-pass filtering.
 */
function playTone(
  ctx: AudioContext,
  dest: AudioNode,
  opts: {
    freq: number;
    endFreq?: number;
    startTime: number;
    duration: number;
    gain: number;
    type?: OscillatorType;
    filterFreq?: number;
  },
): void {
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const env = ctx.createGain();

  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(opts.freq, opts.startTime);
  if (opts.endFreq && opts.endFreq !== opts.freq) {
    osc.frequency.exponentialRampToValueAtTime(opts.endFreq, opts.startTime + opts.duration);
  }

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(opts.filterFreq ?? 2400, opts.startTime);

  const attack = Math.min(0.012, opts.duration * 0.2);
  env.gain.setValueAtTime(0.0001, opts.startTime);
  env.gain.linearRampToValueAtTime(opts.gain, opts.startTime + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, opts.startTime + opts.duration);

  osc.connect(filter);
  filter.connect(env);
  env.connect(dest);

  osc.start(opts.startTime);
  osc.stop(opts.startTime + opts.duration + 0.02);
}

/**
 * Plays a short, subtle, original Web Audio cue if unmuted and volume > 0.
 * Never throws in unsupported environments.
 */
export function playSoundEffect(effect: SoundEffect, prefs?: SoundPreferences): void {
  const active = prefs ?? loadSoundPrefs();
  if (active.muted || active.volume <= 0) return;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime + 0.005;
    const master = ctx.createGain();
    // Scale down gently so 100% slider stays pleasant and subtle for warehouse/office work
    master.gain.setValueAtTime(clampVolume(active.volume) * 0.36, now);
    master.connect(ctx.destination);

    switch (effect) {
      case 'upload': {
        // Warm rising two-note wooden chime (D5 -> F#5) — parcel checked in smoothly
        playTone(ctx, master, { freq: 587.33, startTime: now, duration: 0.14, gain: 0.72, type: 'sine', filterFreq: 2200 });
        playTone(ctx, master, { freq: 1174.66, startTime: now, duration: 0.08, gain: 0.12, type: 'triangle', filterFreq: 2600 });
        playTone(ctx, master, { freq: 739.99, startTime: now + 0.075, duration: 0.21, gain: 0.85, type: 'sine', filterFreq: 2400 });
        playTone(ctx, master, { freq: 1479.98, startTime: now + 0.075, duration: 0.11, gain: 0.14, type: 'triangle', filterFreq: 2800 });
        break;
      }

      case 'rejected': {
        // Soft muted low double-knock (G3 -> E3) — gentle rejection
        playTone(ctx, master, { freq: 207.65, endFreq: 185, startTime: now, duration: 0.11, gain: 0.78, type: 'triangle', filterFreq: 680 });
        playTone(ctx, master, { freq: 164.81, endFreq: 142, startTime: now + 0.1, duration: 0.16, gain: 0.86, type: 'triangle', filterFreq: 560 });
        break;
      }

      case 'run': {
        // Crisp uplifting warm triad (C5 -> E5 -> G5) — reconciliation finished
        playTone(ctx, master, { freq: 523.25, startTime: now, duration: 0.16, gain: 0.65, type: 'sine', filterFreq: 2400 });
        playTone(ctx, master, { freq: 659.25, startTime: now + 0.07, duration: 0.18, gain: 0.72, type: 'sine', filterFreq: 2600 });
        playTone(ctx, master, { freq: 783.99, startTime: now + 0.145, duration: 0.31, gain: 0.88, type: 'sine', filterFreq: 2900 });
        playTone(ctx, master, { freq: 1567.98, startTime: now + 0.145, duration: 0.14, gain: 0.12, type: 'sine', filterFreq: 3400 });
        break;
      }

      case 'copy': {
        // Tight soft tactile click-blip — crisp copy confirmation
        playTone(ctx, master, { freq: 880, endFreq: 1120, startTime: now, duration: 0.065, gain: 0.52, type: 'sine', filterFreq: 3000 });
        playTone(ctx, master, { freq: 1320, endFreq: 980, startTime: now + 0.032, duration: 0.055, gain: 0.25, type: 'triangle', filterFreq: 2800 });
        break;
      }

      case 'duplicate': {
        // Warm amber cautionary two-pulse nudge (F5 -> D5) — heads-up warning
        playTone(ctx, master, { freq: 698.46, startTime: now, duration: 0.11, gain: 0.62, type: 'triangle', filterFreq: 1500 });
        playTone(ctx, master, { freq: 587.33, startTime: now + 0.115, duration: 0.17, gain: 0.68, type: 'triangle', filterFreq: 1350 });
        break;
      }

      case 'clear': {
        // Short soft "swipe away" filtered-noise swoosh
        const src = ctx.createBufferSource();
        src.buffer = getNoiseBuffer(ctx);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.setValueAtTime(1.4, now);
        bp.frequency.setValueAtTime(1600, now);
        bp.frequency.exponentialRampToValueAtTime(290, now + 0.24);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.95, now + 0.045);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.27);

        src.connect(bp);
        bp.connect(env);
        env.connect(master);

        src.start(now);
        src.stop(now + 0.29);
        break;
      }

      case 'undo': {
        // Gentle descending two-note rewind (E5 -> B4)
        playTone(ctx, master, { freq: 659.25, endFreq: 622.25, startTime: now, duration: 0.12, gain: 0.62, type: 'sine', filterFreq: 1900 });
        playTone(ctx, master, { freq: 493.88, startTime: now + 0.075, duration: 0.19, gain: 0.68, type: 'sine', filterFreq: 1700 });
        break;
      }
    }
  } catch {
    // Gracefully ignore audio errors
  }
}
