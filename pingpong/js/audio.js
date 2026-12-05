import { Synth } from '../../engine/js/audio.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Звуки настольного тенниса: стук мяча о стол и ракетку, сетка, пол, судейские сигналы, зал.
export class Sfx extends Synth {
  constructor() {
    super(0.6);
    this.ambT = 2;
  }

  table(speed) {
    const v = clamp(0.06 + speed * 0.08, 0.06, 0.5);
    this.tone('sine', 1320, 860, 0.045, v);
    this.noise(0.016, v * 0.7, 'highpass', 2800, 1900);
  }

  racket(speed) {
    const v = clamp(0.1 + speed * 0.045, 0.1, 0.55);
    this.tone('triangle', 760, 430, 0.055, v);
    this.noise(0.03, v * 0.6, 'bandpass', 1500, 800);
  }

  net(speed = 3) {
    this.noise(0.14, clamp(0.06 + speed * 0.03, 0.06, 0.3), 'lowpass', 900, 220);
  }

  // kind — покрытие: wood (паркет), court (спортивный пол), sand, grass
  floor(speed, kind) {
    const v = clamp(0.05 + speed * 0.06, 0.05, 0.4);
    if (kind === 'sand') this.noise(0.13, v, 'lowpass', 480, 140);
    else if (kind === 'grass') this.noise(0.09, v * 0.9, 'lowpass', 900, 260);
    else {
      this.tone('sine', kind === 'court' ? 820 : 980, 560, 0.05, v);
      this.noise(0.02, v * 0.6, 'highpass', 2000, 1400);
    }
  }

  toss() {
    this.noise(0.09, 0.07, 'bandpass', 900, 1700);
  }

  point(win) {
    if (win) {
      this.tone('triangle', 660, 660, 0.1, 0.2);
      this.tone('triangle', 990, 990, 0.16, 0.2, 0.1);
    } else {
      this.tone('sine', 330, 247, 0.28, 0.22);
    }
  }

  let() {
    this.tone('sine', 520, 520, 0.09, 0.16);
    this.tone('sine', 520, 520, 0.09, 0.16, 0.15);
  }

  game(win) {
    const notes = win ? [523, 659, 784, 1047] : [392, 349, 311, 262];
    notes.forEach((f, i) => this.tone('triangle', f, f, 0.16, 0.22, i * 0.12));
  }

  match(win) {
    const notes = win ? [523, 659, 784, 1047, 1319, 1568] : [392, 370, 349, 330, 294, 262];
    notes.forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.24, i * 0.14));
    if (win) this.tone('sine', 262, 262, 1.2, 0.2, 0.84);
  }

  // Зрители: гул и хлопки.
  cheer(amount) {
    this.noise(0.9 + amount * 0.9, 0.05 + amount * 0.12, 'bandpass', 600, 1500);
    for (let i = 0; i < 6 + amount * 16; i++) this.noise(0.03, 0.05 + Math.random() * 0.06, 'highpass', 1600, 1100, Math.random() * (0.6 + amount));
  }

  // Фон окружения: прибой, птицы, гул зала. Звать каждый кадр.
  ambient(kind, dt) {
    if (!this.ctx) return;
    this.ambT -= dt;
    if (this.ambT > 0) return;
    if (kind === 'sand') {
      this.ambT = 5 + Math.random() * 4;
      this.noise(3.4, 0.045, 'lowpass', 240, 900);
      this.noise(2.2, 0.03, 'bandpass', 1200, 500, 1.6);
    } else if (kind === 'grass') {
      this.ambT = 2.5 + Math.random() * 5;
      const f = 2300 + Math.random() * 1600, n = 2 + ((Math.random() * 4) | 0);
      for (let i = 0; i < n; i++) this.tone('sine', f, f * (1.1 + Math.random() * 0.25), 0.07, 0.028, i * 0.11);
    } else if (kind === 'court') {
      this.ambT = 1.6 + Math.random();
      this.noise(2.4, 0.016, 'bandpass', 380, 520);
    } else this.ambT = 5;
  }
}
