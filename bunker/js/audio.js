import { Synth } from '../../engine/js/audio.js';

// Звуки бункера. У далёких звуков громкость падает с расстоянием (far), совсем тихие не играются вовсе.
const far = (d, near = 5) => 1 / (1 + (d / near) ** 2);

export class Sfx extends Synth {
  // ---- оружие игрока
  shot(id) {
    if (id === 'pistol') {
      this.noise(0.12, 0.6, 'highpass', 1200, 300);
      this.tone('square', 620, 80, 0.1, 0.25);
      this.tone('sine', 170, 50, 0.14, 0.45);
    } else if (id === 'rifle') {
      this.noise(0.1, 0.6, 'bandpass', 2200, 500);
      this.tone('sawtooth', 420, 70, 0.09, 0.22);
      this.tone('sine', 150, 45, 0.12, 0.45);
    } else if (id === 'mg') {
      this.noise(0.09, 0.7, 'bandpass', 1500, 380);
      this.tone('sawtooth', 300, 60, 0.08, 0.26);
      this.tone('sine', 120, 40, 0.11, 0.5);
    } else if (id === 'shotgun') {
      this.noise(0.3, 0.9, 'lowpass', 3200, 200);
      this.tone('sine', 130, 35, 0.3, 0.7);
      this.tone('square', 260, 50, 0.12, 0.25);
    } else if (id === 'launcher') {
      this.noise(0.18, 0.5, 'lowpass', 900, 200);
      this.tone('sine', 220, 60, 0.22, 0.6);
    } else if (id === 'plasma') {
      this.tone('sawtooth', 1500, 260, 0.13, 0.22);
      this.tone('sine', 880, 180, 0.16, 0.3);
    } else if (id === 'rail') {
      this.tone('sawtooth', 2400, 120, 0.5, 0.3);
      this.tone('sine', 90, 30, 0.6, 0.7);
      this.noise(0.4, 0.5, 'bandpass', 5000, 600);
    }
  }

  dryFire() { this.tone('square', 1800, 900, 0.03, 0.2); this.noise(0.03, 0.25, 'highpass', 3000, 2000); }
  magOut() { this.noise(0.06, 0.35, 'bandpass', 1400, 700); this.tone('square', 300, 180, 0.05, 0.15); }
  magIn() { this.noise(0.05, 0.45, 'bandpass', 2400, 900); this.tone('square', 240, 420, 0.05, 0.22, 0.03); }
  grabMag() { this.noise(0.08, 0.2, 'bandpass', 900, 500); }
  rackBack() { this.noise(0.06, 0.4, 'bandpass', 2000, 1200); this.tone('square', 520, 300, 0.04, 0.15); }
  rack() { this.noise(0.07, 0.5, 'bandpass', 2600, 1400); this.tone('square', 300, 620, 0.05, 0.22); }
  grip() { this.noise(0.05, 0.18, 'lowpass', 700, 300); }
  swap() { this.noise(0.1, 0.22, 'bandpass', 800, 1800); }
  toss() { this.noise(0.25, 0.25, 'bandpass', 500, 1500); }
  clatter() { this.noise(0.07, 0.25, 'bandpass', 2600, 900); this.tone('triangle', 900, 500, 0.06, 0.1); }
  swing() { this.noise(0.16, 0.25, 'bandpass', 600, 2400); }
  stab() { this.noise(0.12, 0.5, 'lowpass', 1600, 300); this.tone('sine', 180, 70, 0.12, 0.4); }

  // ---- враги
  eshot(kind, d) {
    const v = far(d, 7);
    if (v < 0.03) return;
    if (kind === 'plasma') { this.tone('sawtooth', 900, 200, 0.14, 0.2 * v); return; }
    if (kind === 'rocket') { this.noise(0.4, 0.5 * v, 'lowpass', 1200, 200); this.tone('sine', 160, 60, 0.3, 0.4 * v); return; }
    if (kind === 'sniper') { this.noise(0.25, 0.8 * v, 'highpass', 800, 200); this.tone('sine', 140, 40, 0.3, 0.6 * v); return; }
    const low = kind === 'shotgun';
    this.noise(low ? 0.22 : 0.1, 0.5 * v, low ? 'lowpass' : 'bandpass', low ? 2400 : 1700, 300);
    this.tone('sine', 140, 50, 0.1, 0.3 * v);
  }

  windup(d) { this.tone('sawtooth', 120, 520, 0.55, 0.16 * far(d, 8)); }
  lock(d) { const v = far(d, 12); this.tone('square', 1900, 1900, 0.07, 0.2 * v); this.tone('square', 2500, 2500, 0.1, 0.2 * v, 0.12); }
  throw(d) { this.noise(0.18, 0.25 * far(d, 8), 'bandpass', 500, 1800); }
  clink(d) { const v = far(d, 6); if (v > 0.04) this.tone('triangle', 1700, 900, 0.07, 0.25 * v); }
  whizz() { this.noise(0.14, 0.3, 'bandpass', 3600, 1200); }

  alert(dog, d) {
    const v = far(d, 9);
    if (v < 0.04) return;
    if (dog) { this.tone('sawtooth', 260, 130, 0.13, 0.3 * v); this.tone('sawtooth', 300, 140, 0.13, 0.3 * v, 0.17); } else {
      this.tone('sawtooth', 190, 250, 0.12, 0.2 * v);
      this.tone('sawtooth', 250, 170, 0.18, 0.2 * v, 0.12);
    }
  }

  pain(dog, d) {
    const v = far(d, 8);
    if (v < 0.04) return;
    this.tone('sawtooth', dog ? 620 : 300, dog ? 320 : 160, 0.14, 0.2 * v);
  }

  die(dog, d) {
    const v = far(d, 9);
    if (v < 0.04) return;
    this.tone('sawtooth', dog ? 520 : 260, 70, 0.45, 0.24 * v);
    this.noise(0.25, 0.3 * v, 'lowpass', 500, 120, 0.25);
  }

  bite(dog) {
    this.noise(0.1, 0.5, 'lowpass', dog ? 1800 : 900, 300);
    this.tone('sine', 150, 60, 0.12, 0.4);
  }

  boom(d) {
    const v = Math.max(0.12, far(d, 9));
    this.noise(0.7, 0.9 * v, 'lowpass', 1400, 60);
    this.tone('sine', 110, 30, 0.7, 0.8 * v);
    this.tone('square', 190, 45, 0.3, 0.2 * v);
  }

  // ---- игрок и этаж
  hurt() { this.tone('sawtooth', 210, 90, 0.2, 0.3); this.noise(0.12, 0.35, 'lowpass', 900, 200); }
  armorHit() { this.tone('triangle', 1300, 700, 0.08, 0.2); this.noise(0.08, 0.3, 'bandpass', 2400, 900); }
  dead() { [330, 262, 196, 131].forEach((f, i) => this.tone('sawtooth', f, f * 0.94, 0.4, 0.22, i * 0.24)); this.tone('sine', 90, 40, 1.4, 0.4, 0.7); }
  pickup() { this.tone('triangle', 660, 990, 0.08, 0.22); }
  heal() { this.tone('sine', 520, 780, 0.12, 0.25); this.tone('sine', 780, 1040, 0.14, 0.22, 0.09); }
  armor() { this.tone('triangle', 400, 600, 0.1, 0.25); this.noise(0.08, 0.2, 'bandpass', 2000, 1200, 0.05); }
  weapon() { this.noise(0.08, 0.4, 'bandpass', 2400, 1200); this.tone('square', 220, 440, 0.08, 0.2, 0.06); this.tone('square', 440, 660, 0.1, 0.2, 0.14); }
  key() { [880, 1108, 1320, 1760].forEach((f, i) => this.tone('triangle', f, f, 0.12, 0.24, i * 0.07)); }
  door(d, close) { const v = far(d, 7); if (v > 0.04) { this.noise(0.38, 0.35 * v, 'bandpass', close ? 900 : 400, close ? 300 : 1100); this.tone('sine', close ? 140 : 80, close ? 70 : 150, 0.38, 0.25 * v); } }
  locked() { this.tone('square', 220, 200, 0.1, 0.25); this.tone('square', 160, 150, 0.16, 0.25, 0.13); }
  // не unlock(): так зовётся метод Synth, который включает звук по жесту игрока
  unlocked() { this.tone('triangle', 520, 520, 0.08, 0.25); this.tone('triangle', 780, 780, 0.14, 0.25, 0.09); this.noise(0.1, 0.3, 'bandpass', 2000, 900, 0.05); }
  floorDone() { [392, 523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.2, 0.25, i * 0.1)); }
}
