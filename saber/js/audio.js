import { Synth } from '../../engine/js/audio.js';

// Звуки игры — из тонов и шума. Гул меча — два генератора, которые звучат, пока клинок горит; взмах поднимает
// их тон и громкость.
export class Sfx extends Synth {
  constructor() {
    super(0.5);
    this.h = null;
  }

  unlock() {
    super.unlock();
    if (!this.ctx || this.h) return;
    const c = this.ctx, g = c.createGain(), f = c.createBiquadFilter(), a = c.createOscillator(), b = c.createOscillator();
    g.gain.value = 0;
    f.type = 'lowpass'; f.frequency.value = 520;
    a.type = 'sawtooth'; a.frequency.value = 58;
    b.type = 'square'; b.frequency.value = 87.4;
    a.connect(f); b.connect(f); f.connect(g).connect(this.master);
    a.start(); b.start();
    this.h = { g, f, a, b };
  }

  // on — клинок горит; speed — скорость его конца, м/с.
  hum(on, speed) {
    const h = this.h;
    if (!h) return;
    const t = this.ctx.currentTime, k = Math.min(1, speed / 14);
    h.g.gain.setTargetAtTime(on ? 0.011 + 0.034 * k : 0, t, 0.04);      // гул тихий: он звучит всё время, пока меч в руке
    h.a.frequency.setTargetAtTime(58 + 34 * k, t, 0.05);
    h.b.frequency.setTargetAtTime(87.4 + 52 * k, t, 0.05);
    h.f.frequency.setTargetAtTime(520 + 1400 * k, t, 0.05);
  }

  ignite() { this.tone('sawtooth', 70, 190, 0.28, 0.12); this.noise(0.3, 0.09, 'bandpass', 500, 2600); }
  retract() { this.tone('sawtooth', 180, 60, 0.3, 0.11); this.noise(0.25, 0.07, 'bandpass', 2200, 400); }
  swing() { this.noise(0.22, 0.08, 'bandpass', 300, 1100); }
  clash(k = 1) { this.noise(0.22, 0.3 * k + 0.12, 'highpass', 2400, 900); this.tone('square', 240, 90, 0.18, 0.16 * k + 0.06); this.tone('sawtooth', 1300, 500, 0.09, 0.1); }
  sizzle() { this.noise(0.12, 0.12, 'highpass', 3200, 1800); }
  slice() { this.noise(0.26, 0.26, 'bandpass', 2600, 500); this.tone('sawtooth', 320, 70, 0.2, 0.14); }
  shot(vol = 1) { this.tone('sawtooth', 900, 220, 0.16, 0.14 * vol); this.noise(0.08, 0.06 * vol, 'highpass', 2000, 1200); }
  deflect(perfect, vol = 1) {
    this.tone('triangle', perfect ? 1500 : 880, perfect ? 2400 : 420, 0.16, 0.24 * vol);
    this.noise(0.1, 0.14 * vol, 'highpass', 3000, 1500);
    if (perfect) this.tone('sine', 2100, 3100, 0.2, 0.12, 0.05);
  }
  hit(vol = 1) { this.noise(0.16, 0.2 * vol, 'lowpass', 900, 200); this.tone('sine', 170, 60, 0.18, 0.2 * vol); }
  hurt() { this.noise(0.28, 0.34, 'lowpass', 1200, 160); this.tone('sawtooth', 150, 50, 0.3, 0.26); }
  // враг вскрикнул от раны
  hurtFoe(k = 1) { this.tone('sawtooth', 420, 190, 0.28, 0.2 * k); this.noise(0.16, 0.16 * k, 'bandpass', 900, 500); }
  die() { this.tone('sawtooth', 220, 36, 1.1, 0.3); this.noise(0.9, 0.2, 'lowpass', 700, 80); }
  // бросок ножа, сбитый дрон, дрон перед пике и в пике
  toss(k = 1) { this.noise(0.16, 0.1 + 0.1 * k, 'bandpass', 700, 2400); }
  zap(vol = 1) { this.noise(0.2, 0.22 * vol, 'highpass', 1800, 600); this.tone('square', 520, 60, 0.3, 0.14 * vol); }
  beep(vol = 1) { this.tone('square', 1500, 1500, 0.07, 0.1 * vol); this.tone('square', 1900, 1900, 0.09, 0.1 * vol, 0.11); }
  dive(vol = 1) { this.tone('sawtooth', 380, 760, 0.5, 0.12 * vol); }
  // бегун бросается
  cry(vol = 1) { this.tone('sawtooth', 330, 560, 0.16, 0.2 * vol); this.noise(0.12, 0.1 * vol, 'bandpass', 1400, 900); }
  grab() { this.noise(0.06, 0.12, 'bandpass', 1200, 700); this.tone('sine', 300, 220, 0.06, 0.1); }
  nock() { this.tone('square', 520, 380, 0.05, 0.1); }
  twang(p = 1) { this.tone('triangle', 190 + 90 * p, 80, 0.28, 0.22); this.noise(0.12, 0.1 * p, 'bandpass', 900, 300); }
  thunk() { this.noise(0.07, 0.16, 'lowpass', 700, 250); this.tone('sine', 150, 80, 0.08, 0.14); }
  win() { this.tone('sine', 520, 520, 0.16, 0.18); this.tone('sine', 660, 660, 0.16, 0.18, 0.14); this.tone('sine', 880, 880, 0.3, 0.2, 0.28); }
}
