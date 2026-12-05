import { Synth } from '../../engine/js/audio.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Звуки бокса: удары по голове, корпусу и в перчатки, гонг, счёт рефери, зал.
export class Sfx extends Synth {
  constructor() {
    super(0.6);
    this.ambT = 1;
    this.heartT = 0;
  }

  // Удар игрока дошёл до цели: zone — 'head' | 'body', power — 0..1.
  punch(zone, power) {
    const v = clamp(0.18 + power * 0.5, 0.18, 0.7);
    if (zone === 'head') {
      this.noise(0.07, v, 'bandpass', 1500, 500);
      this.tone('sine', 190, 70, 0.11, v * 0.9);
    } else {
      this.noise(0.09, v * 0.8, 'lowpass', 700, 180);
      this.tone('sine', 120, 48, 0.16, v);
    }
    if (power > 0.7) this.noise(0.05, v * 0.5, 'highpass', 2600, 1800);
  }

  // Удар в перчатки: шлепок кожи о кожу.
  block(power) {
    const v = clamp(0.1 + power * 0.3, 0.1, 0.4);
    this.noise(0.045, v, 'bandpass', 2300, 1100);
    this.tone('triangle', 320, 170, 0.05, v * 0.5);
  }

  // Выпад соперника: свист перчатки.
  swing() {
    this.noise(0.13, 0.07, 'bandpass', 500, 1700);
  }

  // Игрок пропустил удар.
  hurt(power) {
    const v = clamp(0.25 + power * 0.45, 0.25, 0.7);
    this.tone('sine', 150, 42, 0.22, v);
    this.noise(0.1, v * 0.7, 'lowpass', 900, 200);
    if (power > 0.6) this.tone('sine', 2800, 2700, 0.5, 0.035);   // звон в ушах
  }

  // Гонг: n ударов.
  bell(n = 1) {
    for (let i = 0; i < n; i++) {
      const d = i * 0.32;
      this.tone('triangle', 1960, 1940, 0.9, 0.22, d);
      this.tone('sine', 2940, 2920, 0.6, 0.1, d);
      this.tone('sine', 980, 975, 1.1, 0.12, d);
    }
  }

  down() {
    this.tone('sine', 110, 40, 0.4, 0.5);
    this.noise(0.3, 0.3, 'lowpass', 500, 90);
  }

  count(n) {
    this.tone('square', n >= 8 ? 880 : 660, n >= 8 ? 880 : 660, 0.09, 0.09);
  }

  result(win) {
    const notes = win ? [523, 659, 784, 1047, 1319, 1568] : [392, 370, 349, 330, 294, 262];
    notes.forEach((f, i) => this.tone('triangle', f, f, 0.24, 0.2, 0.9 + i * 0.14));
    if (win) this.tone('sine', 262, 262, 1.3, 0.18, 1.75);
  }

  cash() {
    this.tone('triangle', 1320, 1320, 0.07, 0.16);
    this.tone('triangle', 1760, 1760, 0.2, 0.18, 0.07);
    this.noise(0.05, 0.08, 'highpass', 4000, 3000, 0.07);
  }

  deny() {
    this.tone('square', 180, 150, 0.16, 0.1);
  }

  // Зал: гул и хлопки; amount — 0..1, size — насколько зал велик (0..1).
  cheer(amount, size) {
    const k = 0.35 + size * 0.65;
    this.noise(0.7 + amount, (0.03 + amount * 0.1) * k, 'bandpass', 600, 1500);
    for (let i = 0; i < (4 + amount * 14) * k; i++) this.noise(0.03, 0.03 + Math.random() * 0.05, 'highpass', 1600, 1100, Math.random() * (0.5 + amount));
  }

  // Фон площадки и сердце, когда здоровья мало. Звать каждый кадр.
  ambient(kind, dt, lowHealth) {
    if (!this.ctx) return;
    this.ambT -= dt;
    if (this.ambT <= 0) {
      if (kind === 'yard') {
        this.ambT = 2.5 + Math.random() * 5;
        const f = 2300 + Math.random() * 1600, n = 2 + ((Math.random() * 3) | 0);
        for (let i = 0; i < n; i++) this.tone('sine', f, f * (1.1 + Math.random() * 0.25), 0.07, 0.022, i * 0.11);
      } else if (kind === 'arena' || kind === 'hall') {
        this.ambT = 1.6 + Math.random();
        this.noise(2.4, kind === 'arena' ? 0.022 : 0.012, 'bandpass', 380, 520);
      } else if (kind === 'club') {
        this.ambT = 0.5;   // глухой бит из-за стены
        this.tone('sine', 62, 40, 0.18, 0.12);
      } else {
        this.ambT = 2 + Math.random() * 2;
        this.noise(2.2, 0.008, 'bandpass', 300, 420);
      }
    }
    if (lowHealth) {
      this.heartT -= dt;
      if (this.heartT <= 0) {
        this.heartT = 0.62;
        this.tone('sine', 62, 40, 0.11, 0.3);
        this.tone('sine', 56, 36, 0.13, 0.22, 0.17);
      }
    }
  }
}
