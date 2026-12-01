import { BellRingtoneId } from '../types/academic';

export interface BellRingtoneOption {
  id: BellRingtoneId;
  label: string;
  description: string;
  accent: string;
}

export const BELL_RINGTONE_CATALOG: BellRingtoneOption[] = [
  {
    id: 'brass_school_bell',
    label: 'Classic Brass School Bell',
    description: 'Traditional metallic school bell hammer ring — cuts through classroom noise.',
    accent: 'text-amber-700',
  },
  {
    id: 'campus_carillon',
    label: 'Campus Carillon',
    description: 'Resonant 4-note university clocktower chime.',
    accent: 'text-indigo-700',
  },
  {
    id: 'crystal_chime',
    label: 'Crystal Chime',
    description: 'Bright high-clarity harmonics for focused study blocks.',
    accent: 'text-sky-700',
  },
  {
    id: 'digital_exam_alert',
    label: 'Digital Exam Alert',
    description: 'Sharp 4-pulse rhythmic beeper for exam countdowns & deadlines.',
    accent: 'text-rose-700',
  },
  {
    id: 'warm_marimba',
    label: 'Warm Marimba',
    description: 'Smooth wooden mallet chord progression.',
    accent: 'text-emerald-700',
  },
  {
    id: 'dual_hallway_bell',
    label: 'Dual-Tone Hallway Bell',
    description: 'Alternating high-low period changeover ringtone.',
    accent: 'text-violet-700',
  },
  {
    id: 'urgent_exam_siren',
    label: 'Urgent Exam Siren',
    description: 'High-attention dual-sweep alarm when you cannot miss a start time.',
    accent: 'text-red-700',
  },
  {
    id: 'gentle_harp',
    label: 'Gentle Harp Arpeggio',
    description: 'Ascending serene major-ninth chord.',
    accent: 'text-teal-700',
  },
  {
    id: 'broadcast_ping',
    label: 'Broadcast Ping',
    description: 'Crisp three-tone intercom announcement chime.',
    accent: 'text-blue-700',
  },
  {
    id: 'zen_temple_bowl',
    label: 'Deep Zen Temple Bowl',
    description: 'Rich, sustained low singing-bowl resonance.',
    accent: 'text-slate-700',
  },
];

let sharedAudioCtx: AudioContext | null = null;
let repeatIntervalTimer: number | null = null;
let unlockBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/**
 * Unlocks Web Audio on the user's first tap/click/keydown so iOS Safari,
 * Android Chrome, Windows, and macOS browsers can play scheduled bells later.
 */
export function bindBellAudioUnlockListeners(): void {
  if (typeof window === 'undefined' || unlockBound) return;
  unlockBound = true;
  const unlock = () => {
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      // Silent 1-sample buffer wake-up for iOS WebKit
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    } catch {
      // Ignore locked audio state
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true, once: true });
  window.addEventListener('touchstart', unlock, { passive: true, once: true });
  window.addEventListener('keydown', unlock, { passive: true, once: true });
}

interface ToneStep {
  delaySec: number;
  freq: number;
  freqEnd?: number;
  durationSec: number;
  type: OscillatorType;
  level?: number;
}

function getToneSequence(ringtone: BellRingtoneId): ToneStep[] {
  switch (ringtone) {
    case 'brass_school_bell': {
      const steps: ToneStep[] = [];
      for (let i = 0; i < 16; i += 1) {
        steps.push({
          delaySec: i * 0.065,
          freq: i % 2 === 0 ? 1568 : 1975.5,
          durationSec: 0.06,
          type: 'triangle',
          level: 0.85,
        });
        steps.push({
          delaySec: i * 0.065,
          freq: i % 2 === 0 ? 3136 : 3951,
          durationSec: 0.055,
          type: 'sine',
          level: 0.45,
        });
      }
      return steps;
    }
    case 'campus_carillon':
      return [
        { delaySec: 0.0, freq: 523.25, durationSec: 0.55, type: 'triangle', level: 0.9 },
        { delaySec: 0.28, freq: 659.25, durationSec: 0.55, type: 'triangle', level: 0.9 },
        { delaySec: 0.56, freq: 783.99, durationSec: 0.65, type: 'triangle', level: 0.95 },
        { delaySec: 0.86, freq: 1046.5, durationSec: 1.0, type: 'sine', level: 1.0 },
      ];
    case 'crystal_chime':
      return [
        { delaySec: 0.0, freq: 1046.5, durationSec: 0.45, type: 'sine', level: 0.85 },
        { delaySec: 0.14, freq: 1318.51, durationSec: 0.5, type: 'sine', level: 0.85 },
        { delaySec: 0.28, freq: 1567.98, durationSec: 0.65, type: 'sine', level: 0.9 },
        { delaySec: 0.42, freq: 2093.0, durationSec: 0.85, type: 'sine', level: 0.9 },
      ];
    case 'digital_exam_alert':
      return [
        { delaySec: 0.0, freq: 1760, durationSec: 0.16, type: 'square', level: 0.65 },
        { delaySec: 0.22, freq: 1760, durationSec: 0.16, type: 'square', level: 0.65 },
        { delaySec: 0.44, freq: 2217.46, durationSec: 0.22, type: 'square', level: 0.72 },
        { delaySec: 0.72, freq: 2217.46, durationSec: 0.34, type: 'square', level: 0.75 },
      ];
    case 'warm_marimba':
      return [
        { delaySec: 0.0, freq: 440, durationSec: 0.32, type: 'sine', level: 0.95 },
        { delaySec: 0.14, freq: 554.37, durationSec: 0.36, type: 'sine', level: 0.95 },
        { delaySec: 0.28, freq: 659.25, durationSec: 0.42, type: 'sine', level: 0.95 },
        { delaySec: 0.42, freq: 880, durationSec: 0.65, type: 'sine', level: 1.0 },
      ];
    case 'dual_hallway_bell':
      return [
        { delaySec: 0.0, freq: 987.77, durationSec: 0.26, type: 'sawtooth', level: 0.55 },
        { delaySec: 0.28, freq: 783.99, durationSec: 0.32, type: 'sawtooth', level: 0.55 },
        { delaySec: 0.64, freq: 987.77, durationSec: 0.26, type: 'sawtooth', level: 0.55 },
        { delaySec: 0.92, freq: 783.99, durationSec: 0.45, type: 'sawtooth', level: 0.6 },
      ];
    case 'urgent_exam_siren':
      return [
        { delaySec: 0.0, freq: 880, freqEnd: 1760, durationSec: 0.38, type: 'sawtooth', level: 0.65 },
        { delaySec: 0.44, freq: 1760, freqEnd: 880, durationSec: 0.38, type: 'sawtooth', level: 0.65 },
        { delaySec: 0.88, freq: 1046.5, freqEnd: 2093, durationSec: 0.42, type: 'triangle', level: 0.85 },
      ];
    case 'gentle_harp':
      return [
        { delaySec: 0.0, freq: 392.0, durationSec: 0.5, type: 'triangle', level: 0.75 },
        { delaySec: 0.12, freq: 493.88, durationSec: 0.5, type: 'triangle', level: 0.75 },
        { delaySec: 0.24, freq: 587.33, durationSec: 0.55, type: 'triangle', level: 0.8 },
        { delaySec: 0.36, freq: 739.99, durationSec: 0.65, type: 'triangle', level: 0.85 },
        { delaySec: 0.48, freq: 880.0, durationSec: 0.85, type: 'sine', level: 0.9 },
      ];
    case 'broadcast_ping':
      return [
        { delaySec: 0.0, freq: 659.25, durationSec: 0.24, type: 'sine', level: 0.9 },
        { delaySec: 0.2, freq: 830.61, durationSec: 0.26, type: 'sine', level: 0.9 },
        { delaySec: 0.4, freq: 987.77, durationSec: 0.6, type: 'sine', level: 1.0 },
      ];
    case 'zen_temple_bowl':
      return [
        { delaySec: 0.0, freq: 293.66, durationSec: 1.45, type: 'sine', level: 1.0 },
        { delaySec: 0.02, freq: 587.33, durationSec: 1.1, type: 'sine', level: 0.45 },
        { delaySec: 0.04, freq: 880.0, durationSec: 0.8, type: 'sine', level: 0.2 },
      ];
    default:
      return [
        { delaySec: 0.0, freq: 587.33, durationSec: 0.4, type: 'sine', level: 0.9 },
        { delaySec: 0.16, freq: 880.0, durationSec: 0.45, type: 'sine', level: 0.9 },
        { delaySec: 0.32, freq: 1174.66, durationSec: 0.65, type: 'sine', level: 0.95 },
      ];
  }
}

export function triggerMobileBellVibration(intense = false): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(intense ? [260, 110, 260, 110, 340] : [180, 90, 220]);
    }
  } catch {
    // Unsupported or blocked vibration API
  }
}

export function playBellOnce(
  ringtone: BellRingtoneId = 'brass_school_bell',
  volumePct = 140
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const safePct = Math.max(0, Math.min(200, Number.isFinite(volumePct) ? volumePct : 140));
    if (safePct <= 0) return;

    // Normalize 0–200% through a protective DynamicsCompressorNode so 200% boost is loud yet crisp
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime((safePct / 100) * 0.62, ctx.currentTime);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, ctx.currentTime);
    compressor.knee.setValueAtTime(16, ctx.currentTime);
    compressor.ratio.setValueAtTime(12, ctx.currentTime);
    compressor.attack.setValueAtTime(0.004, ctx.currentTime);
    compressor.release.setValueAtTime(0.18, ctx.currentTime);

    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    const now = ctx.currentTime + 0.02;
    const sequence = getToneSequence(ringtone);
    for (const step of sequence) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = step.type;
      const start = now + step.delaySec;
      const end = start + step.durationSec;

      osc.frequency.setValueAtTime(step.freq, start);
      if (step.freqEnd && step.freqEnd !== step.freq) {
        osc.frequency.linearRampToValueAtTime(step.freqEnd, end);
      }

      const peak = Math.max(0.05, Math.min(1.0, step.level ?? 0.85));
      env.gain.setValueAtTime(0.0001, start);
      env.gain.exponentialRampToValueAtTime(peak, start + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(env);
      env.connect(masterGain);
      osc.start(start);
      osc.stop(end + 0.03);
    }
  } catch {
    // Autoplay policy or audio backend unavailable
  }
}

export function stopRepeatingBellAlarm(): void {
  if (typeof window !== 'undefined' && repeatIntervalTimer !== null) {
    window.clearInterval(repeatIntervalTimer);
    repeatIntervalTimer = null;
  }
}

export function startRepeatingBellAlarm(options: {
  ringtone?: BellRingtoneId;
  volumePct?: number;
  repeatUntilDismissed?: boolean;
}): void {
  stopRepeatingBellAlarm();
  const ringtone = options.ringtone || 'brass_school_bell';
  const volumePct = typeof options.volumePct === 'number' ? options.volumePct : 140;

  playBellOnce(ringtone, volumePct);
  triggerMobileBellVibration(volumePct >= 130 || ringtone === 'urgent_exam_siren');

  if (options.repeatUntilDismissed && typeof window !== 'undefined') {
    let cycles = 0;
    repeatIntervalTimer = window.setInterval(() => {
      cycles += 1;
      if (cycles >= 12) {
        stopRepeatingBellAlarm();
        return;
      }
      playBellOnce(ringtone, volumePct);
      triggerMobileBellVibration(volumePct >= 130);
    }, 3200);
  }
}
