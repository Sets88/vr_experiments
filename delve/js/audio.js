import { Synth } from '../../engine/js/audio.js';

// Звуки: всё из тонов и шума, без файлов. У далёких звуков громкость падает с расстоянием.
const far = (d, near = 6) => 1 / (1 + (d / near) ** 2);

export class Sfx extends Synth {
  // ---- копание: kind — чем отзывается блок (stone | wood | soft | leaf)
  dig(kind) {
    if (kind === 'stone') { this.noise(0.05, 0.45, 'bandpass', 2600, 1400); this.tone('triangle', 520 + Math.random() * 120, 260, 0.05, 0.2); }
    else if (kind === 'wood') { this.noise(0.06, 0.4, 'bandpass', 900, 500); this.tone('square', 190 + Math.random() * 40, 120, 0.06, 0.16); }
    else if (kind === 'leaf') this.noise(0.07, 0.25, 'highpass', 3000, 1800);
    else this.noise(0.08, 0.4, 'lowpass', 900, 300);
  }

  broke(kind) {
    if (kind === 'stone') { this.noise(0.2, 0.55, 'bandpass', 1800, 500); this.tone('triangle', 300, 110, 0.15, 0.25); }
    else if (kind === 'wood') { this.noise(0.18, 0.5, 'bandpass', 700, 300); this.tone('square', 150, 80, 0.12, 0.2); }
    else if (kind === 'leaf') this.noise(0.14, 0.3, 'highpass', 2600, 1200);
    else this.noise(0.18, 0.5, 'lowpass', 700, 180);
  }

  clink() { this.tone('triangle', 1900, 1400, 0.06, 0.2); this.noise(0.04, 0.25, 'highpass', 4000, 2500); }
  place() { this.noise(0.08, 0.4, 'lowpass', 500, 220); this.tone('sine', 180, 110, 0.08, 0.3); }
  pickup() { this.tone('triangle', 700, 1050, 0.07, 0.16); }
  craft() { this.noise(0.06, 0.3, 'bandpass', 1800, 900); this.tone('triangle', 520, 780, 0.09, 0.22, 0.04); this.tone('triangle', 780, 1040, 0.11, 0.2, 0.12); }
  smelted() { this.noise(0.25, 0.25, 'highpass', 5000, 2000); this.tone('sine', 880, 1320, 0.14, 0.18, 0.05); }
  deny() { this.tone('square', 200, 170, 0.09, 0.2); this.tone('square', 150, 140, 0.12, 0.2, 0.1); }
  equip() { this.noise(0.08, 0.3, 'bandpass', 1200, 2400); this.tone('triangle', 400, 600, 0.08, 0.18); }
  eat() { this.noise(0.07, 0.35, 'lowpass', 900, 400); this.noise(0.07, 0.35, 'lowpass', 900, 400, 0.14); this.tone('sine', 520, 780, 0.12, 0.2, 0.28); }
  swap() { this.noise(0.06, 0.18, 'bandpass', 900, 1900); }

  // ---- бой
  swing() { this.noise(0.14, 0.22, 'bandpass', 500, 2200); }
  hitMob() { this.noise(0.09, 0.5, 'lowpass', 1500, 300); this.tone('sine', 170, 70, 0.1, 0.35); }
  block() { this.tone('triangle', 520, 300, 0.1, 0.3); this.noise(0.1, 0.5, 'bandpass', 1800, 700); }
  creak() { this.tone('sawtooth', 90, 130, 0.25, 0.08); }
  twang(p) { this.tone('triangle', 240 + p * 160, 120, 0.22, 0.3); this.noise(0.1, 0.25, 'bandpass', 2200, 900); }
  arrowHit() { this.noise(0.05, 0.3, 'bandpass', 1500, 600); this.tone('square', 260, 150, 0.05, 0.12); }
  hurt() { this.tone('sawtooth', 220, 90, 0.2, 0.28); this.noise(0.12, 0.35, 'lowpass', 900, 200); }
  dead() { [330, 262, 196, 131].forEach((f, i) => this.tone('sawtooth', f, f * 0.94, 0.4, 0.2, i * 0.24)); this.tone('sine', 90, 40, 1.4, 0.35, 0.7); }
  thud() { this.noise(0.14, 0.5, 'lowpass', 400, 100); this.tone('sine', 110, 50, 0.16, 0.4); }
  splash() { this.noise(0.35, 0.4, 'bandpass', 1400, 400); }

  mobAlert(d) {
    const v = far(d, 10);
    if (v < 0.05) return;
    this.tone('sawtooth', 180, 250, 0.14, 0.2 * v);
    this.tone('sawtooth', 240, 150, 0.2, 0.2 * v, 0.13);
  }

  mobAttack(big) { this.tone('sawtooth', big ? 110 : 210, big ? 60 : 120, 0.2, 0.22); this.noise(0.12, 0.3, 'lowpass', big ? 500 : 1200, 200); }
  mobShoot(d) { const v = far(d, 9); this.noise(0.14, 0.35 * v, 'bandpass', 800, 2200); this.tone('sine', 320, 140, 0.14, 0.22 * v); }
  mobDie(small) { this.tone('sawtooth', small ? 520 : 260, 70, 0.4, 0.2); this.noise(0.22, 0.28, 'lowpass', 500, 120, 0.2); }

  // ---- прочее
  step(kind) {
    if (kind === 'stone') this.noise(0.04, 0.1, 'bandpass', 1400, 700);
    else if (kind === 'water') this.noise(0.12, 0.12, 'bandpass', 900, 400);
    else this.noise(0.05, 0.1, 'lowpass', 600, 250);
  }

  dawn() { [392, 523, 659].forEach((f, i) => this.tone('triangle', f, f, 0.5, 0.12, i * 0.22)); }
  dusk() { [330, 277, 220].forEach((f, i) => this.tone('triangle', f, f, 0.6, 0.12, i * 0.28)); }
  crate() { [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.16, 0.2, i * 0.08)); }
}
