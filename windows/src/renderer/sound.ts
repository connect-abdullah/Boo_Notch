import type { SoundName } from '../shared/types';

/**
 * Small synthesized sounds. The Mac build uses system sounds (Pop, Glass) that Windows doesn't have,
 * so these are generated with Web Audio: no audio files to ship, and each play is independent, so two
 * completions in a row both sound.
 */
let ctx: AudioContext | null = null;

function tone(c: AudioContext, freq: number, start: number, dur: number, type: OscillatorType, gain: number, glideTo?: number) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, start);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, start + dur);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(c.destination);
  o.start(start);
  o.stop(start + dur + 0.02);
}

export function playSound(name: SoundName) {
  if (name === 'None') return;
  ctx ??= new AudioContext();
  const c = ctx;
  if (c.state === 'suspended') void c.resume();
  const t = c.currentTime + 0.01;
  switch (name) {
    case 'Pop':
      tone(c, 520, t, 0.09, 'sine', 0.35, 900);
      break;
    case 'Glass':
      tone(c, 1318.5, t, 0.9, 'sine', 0.22);
      tone(c, 1975.5, t, 0.7, 'sine', 0.08);
      break;
    case 'Chime':
      tone(c, 880, t, 0.5, 'triangle', 0.2);
      tone(c, 1174.7, t + 0.12, 0.6, 'triangle', 0.18);
      break;
    case 'Ping':
      tone(c, 1760, t, 0.35, 'sine', 0.18);
      break;
    case 'Bloop':
      tone(c, 300, t, 0.18, 'sine', 0.3, 160);
      break;
  }
}
