import { Synth } from '../../engine/js/audio.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Звуки бильярда: удар кия, стук шаров, борт, луза, судейские сигналы.
export class Sfx extends Synth {
  constructor() {
    super(0.6);
  }

  // Удар кием по битку: глухой щелчок наклейки.
  cue(speed) {
    const v = clamp(0.12 + speed * 0.05, 0.12, 0.6);
    this.tone('triangle', 520, 240, 0.05, v);
    this.noise(0.035, v * 0.8, 'bandpass', 1800, 700);
  }

  miscue() {
    this.noise(0.12, 0.3, 'highpass', 3200, 1800);
    this.tone('square', 900, 300, 0.07, 0.08);
  }

  // Шар о шар: короткий звонкий «клак».
  ball(speed) {
    const v = clamp(0.03 + speed * 0.09, 0.03, 0.55);
    this.tone('sine', 2500, 1900, 0.028, v);
    this.noise(0.012, v * 0.9, 'highpass', 4200, 2600);
  }

  cushion(speed) {
    const v = clamp(0.03 + speed * 0.05, 0.03, 0.32);
    this.tone('sine', 190, 110, 0.07, v);
    this.noise(0.045, v * 0.5, 'lowpass', 600, 220);
  }

  // Шар падает в лузу и катится по жёлобу.
  pocket() {
    this.tone('sine', 150, 70, 0.16, 0.34);
    this.noise(0.5, 0.11, 'lowpass', 420, 140, 0.05);
    this.tone('sine', 1500, 1200, 0.03, 0.1, 0.3);
  }

  // Биток поставили на сукно.
  place() {
    this.tone('sine', 300, 180, 0.05, 0.18);
  }

  foul() {
    this.tone('sine', 300, 210, 0.3, 0.22);
    this.tone('sine', 240, 170, 0.3, 0.18, 0.12);
  }

  turn() {
    this.tone('triangle', 660, 660, 0.09, 0.16);
    this.tone('triangle', 880, 880, 0.14, 0.16, 0.1);
  }

  match(win) {
    const notes = win ? [523, 659, 784, 1047, 1319, 1568] : [392, 370, 349, 330, 294, 262];
    notes.forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.24, i * 0.14));
    if (win) this.tone('sine', 262, 262, 1.2, 0.2, 0.84);
  }
}
