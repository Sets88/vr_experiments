import { Synth } from '../../engine/js/audio.js';

// Звуки: всё из тонов и шума, без файлов. У далёких звуков громкость падает с расстоянием.
const far = (d, near = 6) => 1 / (1 + (d / near) ** 2);

export class Sfx extends Synth {
  // ---- оружие
  // k — во сколько раз выстрел тише (глушитель): глуше, короче и без звонкого верха
  shot(id, k = 1) {
    const v = k < 1 ? 0.25 + 0.5 * k : 1, hi = k < 1 ? 0.45 : 1;
    if (id === 'smg') {
      this.noise(0.07, 0.5 * v, 'highpass', 1700 * hi, 500 * hi);
      this.tone('square', 760 * hi, 120, 0.06, 0.2 * v * hi);
      this.tone('sine', 190, 60, 0.09, 0.36 * v);
    } else if (id === 'rifle') {
      this.noise(0.16, 0.8 * v, 'bandpass', 1500 * hi, 400 * hi);
      this.tone('sawtooth', 300 * hi, 50, 0.13, 0.28 * v * hi);
      this.tone('sine', 110, 36, 0.2, 0.6 * v);
    } else if (id === 'carbine') {
      this.noise(0.11, 0.65 * v, 'bandpass', 2200 * hi, 500 * hi);
      this.tone('sawtooth', 420 * hi, 70, 0.09, 0.22 * v * hi);
      this.tone('sine', 150, 45, 0.13, 0.5 * v);
    } else {
      this.noise(0.12, 0.6 * v, 'highpass', 1200 * hi, 300 * hi);
      this.tone('square', 620 * hi, 80, 0.1, 0.25 * v * hi);
      this.tone('sine', 170, 50, 0.14, 0.45 * v);
    }
  }

  // стадия 4: бросок гранаты, выстрел турели, щелчок нового фильтра
  toss() { this.noise(0.12, 0.22, 'bandpass', 700, 300); }
  turret(d) { const v = far(d, 10); if (v < 0.03) return; this.noise(0.07, 0.42 * v, 'bandpass', 1900, 600); this.tone('square', 520, 90, 0.07, 0.16 * v); }
  shiver() { this.noise(0.18, 0.16, 'highpass', 2600, 1800); this.tone('sine', 880, 660, 0.12, 0.05); }
  filter() { this.noise(0.09, 0.3, 'bandpass', 1500, 500); this.tone('sine', 520, 780, 0.12, 0.16, 0.05); }
  dryFire() { this.tone('square', 1800, 900, 0.03, 0.2); this.noise(0.03, 0.25, 'highpass', 3000, 2000); }
  magOut() { this.noise(0.06, 0.35, 'bandpass', 1400, 700); this.tone('square', 300, 180, 0.05, 0.15); }
  magIn() { this.noise(0.05, 0.45, 'bandpass', 2400, 900); this.tone('square', 240, 420, 0.05, 0.22, 0.03); }
  grabMag() { this.noise(0.08, 0.2, 'bandpass', 900, 500); }
  rackBack() { this.noise(0.06, 0.4, 'bandpass', 2000, 1200); this.tone('square', 520, 300, 0.04, 0.15); }
  rack() { this.noise(0.07, 0.5, 'bandpass', 2600, 1400); this.tone('square', 300, 620, 0.05, 0.22); }
  grip() { this.noise(0.05, 0.18, 'lowpass', 700, 300); }
  // дуга из силовой ячейки; big — ячейку выбило
  zap(big) {
    const n = big ? 5 : 2;
    for (let i = 0; i < n; i++) { this.noise(0.05, big ? 0.5 : 0.35, 'highpass', 5200, 2600, i * 0.07); this.tone('sawtooth', 1900 - i * 150, 240, 0.06, 0.14, i * 0.07); }
    if (big) this.tone('sine', 120, 40, 0.5, 0.4);
  }

  modBreak() { this.noise(0.22, 0.6, 'bandpass', 1500, 300); this.tone('square', 380, 70, 0.2, 0.25); this.tone('triangle', 1400, 500, 0.1, 0.15, 0.05); }

  // из станка вышла вещь: чем выше грейд, тем выше и длиннее звон
  grade(g) { for (let i = 0; i <= g; i++) this.tone('triangle', 660 * 1.26 ** i, 660 * 1.26 ** i, 0.12 + g * 0.03, 0.2, i * 0.09); }

  // ---- копание: kind — чем отзывается блок (stone | wood | soft | leaf)
  // k — сила удара (0.5 — слабый, 1 — обычный, до 1.6 — со всего замаха): сильный громче, ниже и чуть дольше
  dig(kind, k = 1) {
    const v = Math.min(1.5, 0.55 + 0.45 * k), low = 1.15 - 0.2 * k, len = 0.8 + 0.3 * k;
    if (kind === 'stone') { this.noise(0.05 * len, 0.45 * v, 'bandpass', 2600 * low, 1400 * low); this.tone('triangle', (520 + Math.random() * 120) * low, 260 * low, 0.05 * len, 0.2 * v); if (k > 1.15) this.tone('sine', 150, 70, 0.09, 0.3 * (k - 1)); }
    else if (kind === 'wood') { this.noise(0.06 * len, 0.4 * v, 'bandpass', 900 * low, 500 * low); this.tone('square', (190 + Math.random() * 40) * low, 120 * low, 0.06 * len, 0.16 * v); if (k > 1.15) this.tone('sine', 120, 60, 0.09, 0.28 * (k - 1)); }
    else if (kind === 'leaf') this.noise(0.07 * len, 0.25 * v, 'highpass', 3000, 1800);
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
  machine(d) { const v = Math.max(0.02, 0.16 * (1 - d / 12)); this.noise(0.09, v, 'lowpass', 420, 140); this.tone('square', 62, 48, 0.08, v * 0.7); }
  pickup() { this.tone('triangle', 700, 1050, 0.07, 0.16); }
  craft() { this.noise(0.06, 0.3, 'bandpass', 1800, 900); this.tone('triangle', 520, 780, 0.09, 0.22, 0.04); this.tone('triangle', 780, 1040, 0.11, 0.2, 0.12); }
  smelted() { this.noise(0.25, 0.25, 'highpass', 5000, 2000); this.tone('sine', 880, 1320, 0.14, 0.18, 0.05); }
  deny() { this.tone('square', 200, 170, 0.09, 0.2); this.tone('square', 150, 140, 0.12, 0.2, 0.1); }
  equip() { this.noise(0.08, 0.3, 'bandpass', 1200, 2400); this.tone('triangle', 400, 600, 0.08, 0.18); }
  eat() { this.noise(0.07, 0.35, 'lowpass', 900, 400); this.noise(0.07, 0.35, 'lowpass', 900, 400, 0.14); this.tone('sine', 520, 780, 0.12, 0.2, 0.28); }
  swap() { this.noise(0.06, 0.18, 'bandpass', 900, 1900); }
  // дрон вида сверху взлетает: винты раскручиваются
  drone() { this.tone('sawtooth', 90, 260, 0.55, 0.1); this.tone('square', 180, 520, 0.55, 0.05); this.noise(0.6, 0.16, 'bandpass', 500, 2600); }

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
  cannon(d) { const v = far(d, 22); this.noise(0.3, 0.5 * v, 'lowpass', 900, 120); this.tone('sine', 120, 40, 0.3, 0.5 * v); }
  boom(d) { const v = far(d, 16); if (v < 0.03) return; this.noise(0.55, 0.9 * v, 'lowpass', 700, 60); this.tone('sine', 90, 28, 0.5, 0.8 * v); this.noise(0.2, 0.4 * v, 'highpass', 2500, 800); }
  mobShoot(d) { const v = far(d, 9); this.noise(0.14, 0.35 * v, 'bandpass', 800, 2200); this.tone('sine', 320, 140, 0.14, 0.22 * v); }
  // тяжёлые машины: удар в землю, пуск дрона, шипение облака, импульс
  quake(d) { const v = far(d, 26); this.noise(0.7, 0.9 * v, 'lowpass', 300, 40); this.tone('sine', 70, 22, 0.8, 0.9 * v); this.noise(0.25, 0.5 * v, 'bandpass', 900, 200, 0.05); }
  launch(d) { const v = far(d, 14); this.noise(0.3, 0.4 * v, 'bandpass', 600, 2600); this.tone('triangle', 300, 900, 0.25, 0.2 * v); }
  hiss(d) { const v = far(d, 12); if (v < 0.03) return; this.noise(1.1, 0.4 * v, 'highpass', 3800, 1800); }
  emp() { this.tone('sawtooth', 2400, 60, 0.7, 0.3); this.noise(0.5, 0.5, 'highpass', 6000, 800); this.tone('sine', 60, 30, 0.9, 0.5, 0.1); }
  mineBeep(d) { this.tone('square', 2300, 2300, 0.035, 0.05 + 0.1 * Math.max(0, 1 - d / 3.5)); }
  cough() { this.noise(0.12, 0.3, 'bandpass', 700, 400); this.noise(0.1, 0.25, 'bandpass', 600, 350, 0.18); }
  mobDie(small) { this.tone('sawtooth', small ? 520 : 260, 70, 0.4, 0.2); this.noise(0.22, 0.28, 'lowpass', 500, 120, 0.2); }

  // ---- прочее
  step(kind) {
    if (kind === 'stone') this.noise(0.04, 0.1, 'bandpass', 1400, 700);
    else if (kind === 'water') this.noise(0.12, 0.12, 'bandpass', 900, 400);
    else this.noise(0.05, 0.1, 'lowpass', 600, 250);
  }

  dawn() { [392, 523, 659].forEach((f, i) => this.tone('triangle', f, f, 0.5, 0.12, i * 0.22)); }
  dusk() { [330, 277, 220].forEach((f, i) => this.tone('triangle', f, f, 0.6, 0.12, i * 0.28)); }
  // редкие события: что-то падает с неба — и удар о землю (слышен издалека)
  incoming(sec = 2.5) { this.tone('sawtooth', 1100, 160, sec, 0.1); this.noise(sec, 0.14, 'bandpass', 1500, 250); }
  impact(d) { const v = Math.max(0.3, 1 - d / 140); this.noise(1.3, 0.95 * v, 'lowpass', 520, 40); this.tone('sine', 72, 22, 1.1, 0.9 * v); this.noise(0.5, 0.5 * v, 'bandpass', 1800, 300); }
  landed(d) { const v = Math.max(0.2, 1 - d / 90); this.noise(0.3, 0.6 * v, 'lowpass', 300, 60); this.tone('sine', 110, 50, 0.25, 0.6 * v); }
  crate() { [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.16, 0.2, i * 0.08)); }
}
