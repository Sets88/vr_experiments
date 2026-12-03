import { Synth } from '../../engine/js/audio.js';

// Звуки тира.
export class Sfx extends Synth {
  shot() {
    this.noise(0.11, 0.5, 'highpass', 900, 300);
    this.tone('square', 760, 90, 0.12, 0.22);
    this.tone('sine', 160, 50, 0.14, 0.4);
  }

  hit(mult = 1) {
    const k = 1 + (mult - 1) * 0.12;
    this.noise(0.22, 0.35, 'lowpass', 2600, 300);
    this.tone('triangle', 520 * k, 1040 * k, 0.09, 0.3);
    this.tone('sine', 780 * k, 1560 * k, 0.12, 0.2, 0.05);
  }

  ricochet() {
    this.tone('triangle', 2100, 700, 0.16, 0.22);
    this.noise(0.05, 0.25, 'bandpass', 3000, 2000);
  }

  lifeLost() {
    this.tone('sawtooth', 240, 60, 0.5, 0.3);
    this.tone('sine', 120, 45, 0.5, 0.45);
  }

  crash() {
    this.noise(0.6, 0.8, 'lowpass', 900, 60);
    this.tone('sine', 95, 35, 0.6, 0.6);
    this.tone('square', 180, 50, 0.3, 0.18);
  }

  bonus() {
    [660, 880, 1100, 1320].forEach((f, i) => this.tone('triangle', f, f, 0.12, 0.25, i * 0.07));
  }

  levelUp() {
    this.tone('triangle', 520, 520, 0.12, 0.22);
    this.tone('triangle', 780, 780, 0.2, 0.22, 0.12);
  }

  dodge() {
    this.noise(0.25, 0.18, 'bandpass', 500, 1800);
  }

  gameOver() {
    [440, 370, 294, 220].forEach((f, i) => this.tone('sawtooth', f, f * 0.97, 0.32, 0.22, i * 0.22));
    this.tone('sine', 110, 55, 1.2, 0.35, 0.66);
  }
}
