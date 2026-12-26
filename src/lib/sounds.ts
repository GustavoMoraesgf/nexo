export type SoundEffectType =
  | 'timer_start'
  | 'timer_pause'
  | 'timer_resume'
  | 'timer_stop'
  | 'pomodoro_phase'
  | 'hour_milestone'
  | 'task_done'
  | 'save_item'
  | 'backup_done';

interface NoteStep {
  freq: number;
  delay: number;
  duration: number;
  gain: number;
  wave?: OscillatorType;
}

const SOUND_PATTERNS: Record<SoundEffectType, NoteStep[]> = {
  timer_start: [
    { freq: 440, delay: 0, duration: 0.16, gain: 0.09, wave: 'sine' },
    { freq: 659.25, delay: 0.09, duration: 0.24, gain: 0.11, wave: 'sine' },
  ],
  timer_pause: [
    { freq: 523.25, delay: 0, duration: 0.14, gain: 0.08, wave: 'triangle' },
    { freq: 392.0, delay: 0.09, duration: 0.2, gain: 0.07, wave: 'sine' },
  ],
  timer_resume: [
    { freq: 493.88, delay: 0, duration: 0.13, gain: 0.08, wave: 'sine' },
    { freq: 659.25, delay: 0.08, duration: 0.2, gain: 0.1, wave: 'sine' },
  ],
  timer_stop: [
    { freq: 587.33, delay: 0, duration: 0.26, gain: 0.1, wave: 'sine' },
    { freq: 880.0, delay: 0.12, duration: 0.28, gain: 0.11, wave: 'sine' },
    { freq: 1174.66, delay: 0.24, duration: 0.36, gain: 0.1, wave: 'sine' },
  ],
  pomodoro_phase: [
    { freq: 523.25, delay: 0, duration: 0.24, gain: 0.1, wave: 'sine' },
    { freq: 783.99, delay: 0.14, duration: 0.28, gain: 0.11, wave: 'sine' },
    { freq: 1046.5, delay: 0.28, duration: 0.38, gain: 0.09, wave: 'sine' },
  ],
  hour_milestone: [
    { freq: 523.25, delay: 0, duration: 0.18, gain: 0.1, wave: 'triangle' },
    { freq: 659.25, delay: 0.1, duration: 0.18, gain: 0.1, wave: 'triangle' },
    { freq: 783.99, delay: 0.2, duration: 0.2, gain: 0.11, wave: 'sine' },
    { freq: 1046.5, delay: 0.32, duration: 0.44, gain: 0.12, wave: 'sine' },
  ],
  task_done: [
    { freq: 659.25, delay: 0, duration: 0.12, gain: 0.08, wave: 'sine' },
    { freq: 987.77, delay: 0.07, duration: 0.22, gain: 0.1, wave: 'sine' },
  ],
  save_item: [
    { freq: 587.33, delay: 0, duration: 0.11, gain: 0.07, wave: 'sine' },
    { freq: 783.99, delay: 0.07, duration: 0.18, gain: 0.08, wave: 'sine' },
  ],
  backup_done: [
    { freq: 440.0, delay: 0, duration: 0.16, gain: 0.08, wave: 'sine' },
    { freq: 554.37, delay: 0.09, duration: 0.16, gain: 0.08, wave: 'sine' },
    { freq: 659.25, delay: 0.18, duration: 0.2, gain: 0.09, wave: 'sine' },
    { freq: 880.0, delay: 0.28, duration: 0.34, gain: 0.1, wave: 'sine' },
  ],
};

let sharedAudioCtx: AudioContext | null = null;
let noiseDuckHandler: ((durationSec: number) => void) | null = null;

export function registerNoiseDuckHandler(handler: ((durationSec: number) => void) | null): void {
  noiseDuckHandler = handler;
}

export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function playSoundEffect(type: SoundEffectType): void {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    const notes = SOUND_PATTERNS[type] ?? SOUND_PATTERNS.save_item;
    const maxEnd = notes.reduce((m, s) => Math.max(m, s.delay + s.duration), 0.35);
    if (noiseDuckHandler) {
      try {
        noiseDuckHandler(maxEnd);
      } catch {
        // ignore ducking failure
      }
    }
    const now = ctx.currentTime;

    for (const step of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.wave ?? 'sine';
      osc.frequency.setValueAtTime(step.freq, now + step.delay);

      gain.gain.setValueAtTime(0.0001, now + step.delay);
      gain.gain.exponentialRampToValueAtTime(step.gain, now + step.delay + 0.022);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + step.delay + step.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + step.delay);
      osc.stop(now + step.delay + step.duration + 0.02);
    }
  } catch {
    // Ignore autoplay / Web Audio restrictions
  }
}

export function playTimerChime(): void {
  playSoundEffect('timer_stop');
}
