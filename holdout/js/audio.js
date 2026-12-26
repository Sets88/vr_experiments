import { Synth } from '../../engine/js/audio.js';

// Звуки Holdout: всё из тонов и шума. Громкость скрипа задаёт скорость руки — её же слышат машины.
//
// Громкость общая — как во Frontier. Всё идёт через сжатие (выстрел не хрипит), поверх — ровный ветер: в городе
// без людей тишина не должна быть полной, и по нему слышно, что звук вообще есть.
// Громкость ветра: на улице и в доме. До правки было 0,042 и 0,018 плюс порывы ±0,018 поверх — в квартире ветер
// шумел почти как шаги.
const WIND = { out: 0.024, in: 0.0035 };

export class Sfx extends Synth {
  constructor() { super(0.6); this.last = 0; this.wind = null; }

  unlock() {
    const fresh = !this.ctx;
    super.unlock();
    const ctx = this.ctx;
    if (!ctx) return;
    if (fresh) {
      // всё идёт через сжатие: громкие звуки не хрипят, тихие — слышны
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2;
      this.master.disconnect();
      this.master.connect(comp).connect(ctx.destination);
      // ветер: шум через полосу; порывы (gust) качают громкость долей от уровня, а не добавкой — иначе в доме,
      // где уровень мал, порыв звучал бы почти как на улице. Уровень и тон задаёт air().
      const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), gust = ctx.createGain(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain(), lf = ctx.createGain();
      src.buffer = this.noiseBuf; src.loop = true;
      f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 0.6;
      gust.gain.value = 1; g.gain.value = WIND.out;
      lfo.frequency.value = 0.09; lg.gain.value = 0.4; lf.gain.value = 180;
      lfo.connect(lg).connect(gust.gain); lfo.connect(lf).connect(f.frequency);
      src.connect(f).connect(gust).connect(g).connect(this.master);
      src.start(); lfo.start();
      this.wind = g; this.windF = f; this.windLf = lf;
      // дождь: тот же шум через верх; уровень и глухость — rain()
      const rs = ctx.createBufferSource(), rf = ctx.createBiquadFilter(), rg = ctx.createGain();
      rs.buffer = this.noiseBuf; rs.loop = true; rs.playbackRate.value = 0.83; rf.type = 'lowpass'; rf.frequency.value = 5200; rg.gain.value = 0;
      rs.connect(rf).connect(rg).connect(this.master); rs.start();
      this.rainG = rg; this.rainF = rf;
    }
    if (ctx.state !== 'running') ctx.resume?.();
  }

  // Ветер: k = 1 — на улице, 0 — в доме: там он в несколько раз тише и глуше (тон ниже, порывы тон почти не водят).
  air(k) {
    if (!this.wind || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.wind.gain.setTargetAtTime(WIND.in + (WIND.out - WIND.in) * k, t, 0.5);
    this.windF.frequency.setTargetAtTime(230 + 290 * k, t, 0.5);
    this.windLf.gain.setTargetAtTime(40 + 140 * k, t, 0.5);
  }

  // Дождь силой k 0…1: out = 1 — на улице, 0 — в доме, там он глухо стучит по крыше.
  rain(k, out) {
    if (!this.rainG || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.rainG.gain.setTargetAtTime(k * (0.012 + 0.043 * out), t, 0.6);
    this.rainF.frequency.setTargetAtTime(650 + 4600 * out, t, 0.6);
  }
  thunder(out = 1) { const v = 0.45 + 0.55 * out; this.noise(2.8, 0.6 * v, 'lowpass', 260, 45); this.noise(0.5, 0.35 * v, 'lowpass', 700, 120); this.noise(1.6, 0.35 * v, 'lowpass', 180, 60, 0.9); this.tone('sine', 52, 30, 2.2, 0.25 * v); }
  // живность и случаи на улице
  caw(vol = 1) { for (let i = 0; i < 4; i++) { const t = i * 0.17 + Math.random() * 0.06; this.tone('sawtooth', 780 + Math.random() * 160, 520, 0.13, 0.1 * vol, t); this.noise(0.12, 0.12 * vol, 'bandpass', 1500, 900, t); } for (let i = 0; i < 8; i++) this.noise(0.05, 0.14 * vol, 'lowpass', 900, 300, i * 0.08); }
  growl(vol = 1) { for (let i = 0; i < 7; i++) this.tone('sawtooth', 92 + (i % 2) * 14, 74, 0.13, 0.13 * vol, i * 0.12); this.noise(0.9, 0.16 * vol, 'lowpass', 320, 200); }
  bark(vol = 1) { for (const t of [0, 0.24]) { this.tone('sawtooth', 430, 180, 0.11, 0.2 * vol, t); this.noise(0.09, 0.22 * vol, 'bandpass', 900, 400, t); } }
  shout(vol = 1) { for (const [t, f] of [[0, 300], [0.32, 360]]) { this.tone('sawtooth', f, f * 0.8, 0.24, 0.1 * vol, t); this.noise(0.22, 0.1 * vol, 'bandpass', 1100, 800, t); } }
  bell(vol = 1) { if (vol <= 0) return; for (let i = 0; i < 9; i++) this.tone('square', 1250, 1210, 0.05, 0.06 * vol, i * 0.09); }
  tin(vol = 1) { this.noise(0.07, 0.24 * vol, 'highpass', 3000, 1800); this.tone('triangle', 1500 + Math.random() * 500, 900, 0.06, 0.12 * vol); this.tone('triangle', 1100, 700, 0.05, 0.08 * vol, 0.07); }
  // дрезина: стук на стыке рельсов
  rail(vol = 1) { for (const t of [0, 0.11]) { this.noise(0.09, 0.3 * vol, 'lowpass', 420, 120, t); this.tone('square', 150, 90, 0.05, 0.12 * vol, t); } this.noise(0.9, 0.09 * vol, 'bandpass', 300, 220); }
  // сборщик: копается в хламе и посвистывает
  rummage(vol = 1) { this.noise(0.08, 0.16 * vol, 'bandpass', 1700, 700); this.noise(0.06, 0.13 * vol, 'bandpass', 900, 1500, 0.13); this.tone('sine', 980, 1240, 0.09, 0.07 * vol, 0.24); }

  // Скрип подвижной части: kind — 'wood' | 'metal' | 'door' | 'cloth', vol 0…1.
  creak(kind, vol) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (t - this.last < 0.05) return;
    this.last = t;
    const v = Math.max(0.02, Math.min(1, vol));
    if (kind === 'metal') { this.noise(0.07, 0.16 * v, 'bandpass', 1800, 900); this.tone('square', 210, 150, 0.06, 0.05 * v); }
    else if (kind === 'door') { this.tone('sawtooth', 95 + Math.random() * 50, 70, 0.12, 0.09 * v); this.noise(0.09, 0.08 * v, 'bandpass', 700, 300); }
    else if (kind === 'cloth') this.noise(0.1, 0.1 * v, 'lowpass', 900, 400);
    else this.noise(0.07, 0.2 * v, 'bandpass', 520 + Math.random() * 200, 260);
  }

  stop(kind) { this.noise(0.06, kind === 'metal' ? 0.3 : 0.22, 'lowpass', kind === 'metal' ? 900 : 320, 90); }
  pick() { this.tone('triangle', 620, 880, 0.08, 0.16); }
  key() { this.tone('triangle', 1250, 1500, 0.05, 0.13); this.tone('triangle', 1500, 1900, 0.06, 0.1, 0.06); }
  full() { this.tone('square', 190, 140, 0.16, 0.1); }
  locked() { this.tone('square', 150, 120, 0.05, 0.14); this.tone('square', 150, 120, 0.05, 0.14, 0.11); }
  // замок открылся ключом (не unlock: так зовётся включение звука, одноимённый метод его затирал — и звука не было вовсе)
  unbolt() { this.noise(0.04, 0.2, 'bandpass', 2400, 1200); this.tone('triangle', 520, 760, 0.1, 0.14, 0.05); }
  step(k = 1) { this.noise(0.06, 0.16 * k, 'bandpass', 900, 320); this.noise(0.04, 0.07 * k, 'lowpass', 420, 160); }
  land(k = 1) { this.noise(0.12, Math.min(0.5, 0.2 * k), 'bandpass', 700, 200); this.tone('sine', 160, 70, 0.1, Math.min(0.3, 0.1 * k)); }
  drop() { this.noise(0.07, 0.2, 'bandpass', 900, 300); }
  click() { this.tone('square', 700, 600, 0.03, 0.06); }
  grab() { this.noise(0.05, 0.18, 'bandpass', 1000, 400); }
  // вещь прилетела в руку; вещь убрана за спину
  catch() { this.noise(0.04, 0.2, 'bandpass', 1400, 600); this.tone('triangle', 520, 700, 0.05, 0.1); }
  stow() { this.noise(0.09, 0.16, 'bandpass', 700, 1600); this.tone('triangle', 420, 620, 0.07, 0.1, 0.03); }
  pull() { this.noise(0.12, 0.12, 'bandpass', 600, 2200); }
  // удар по машине: звонкий металл — тем громче, чем сильнее
  clang(k = 1) { this.tone('square', 520, 260, 0.07, 0.2 * k); this.tone('triangle', 1700, 900, 0.09, 0.14 * k); this.noise(0.08, 0.3 * k, 'bandpass', 2400, 700); }
  // пуля не пробила броню: высокий звон рикошета с посвистом
  ping(k = 1) { this.tone('triangle', 3200, 2400, 0.12, 0.13 * k); this.tone('sine', 1900, 900, 0.22, 0.07 * k, 0.02); this.noise(0.05, 0.12 * k, 'highpass', 5000, 3000); }
  // попали в батарею (или она искрит): электрический треск — сухие щелчки шума
  zap(k = 1) { for (let i = 0; i < 3; i++) this.noise(0.025, (0.16 - i * 0.03) * k, 'highpass', 3600 + i * 700, 2000, i * 0.035); this.tone('sawtooth', 120, 90, 0.08, 0.05 * k); }
  // попадание — слышно всегда, как бы далеко ни была машина: короткий звон и глухой стук «дошло»
  hitmark(k = 1) { this.tone('triangle', 2600, 1900, 0.05, 0.16 * k); this.tone('square', 260, 150, 0.06, 0.1 * k); this.noise(0.04, 0.14 * k, 'bandpass', 3200, 1800); }
  // обломок упал
  clink() { this.tone('triangle', 1300 + Math.random() * 600, 800, 0.04, 0.08); this.noise(0.03, 0.08, 'highpass', 2600, 1500); }
  lamp() { this.tone('square', 1100, 900, 0.025, 0.08); }
  // --- оружие
  equip() { this.noise(0.06, 0.12, 'bandpass', 1400, 700); }
  // k — высота: дробовик и винтовка ниже и гуще; 1.5 — выстрел с глушителем, короткий и тихий
  shot(k = 1) { const q = k > 1.3 ? 0.35 : 1; this.noise(0.22 * (k < 1 ? 1.3 : 1) * (q < 1 ? 0.5 : 1), 0.75 * q, 'lowpass', 2600 * k, 260 * k); this.tone('square', 190 * k, 60 * k, 0.11, 0.3 * q); }
  dry() { this.tone('square', 1500, 1200, 0.02, 0.1); }
  magOut() { this.noise(0.05, 0.2, 'bandpass', 1500, 800); this.tone('square', 320, 240, 0.04, 0.07, 0.04); }
  magIn() { this.noise(0.05, 0.24, 'bandpass', 1100, 1900); this.tone('square', 260, 340, 0.04, 0.08, 0.03); }
  rack() { this.noise(0.05, 0.26, 'bandpass', 2200, 1200); this.noise(0.05, 0.26, 'bandpass', 1300, 2400, 0.09); }
  twang(k = 1) { this.tone('triangle', 240 + 120 * k, 110, 0.16, 0.2 * (0.5 + k)); this.noise(0.05, 0.1, 'highpass', 1800, 900); }
  whoosh() { this.noise(0.14, 0.14, 'bandpass', 500, 1500); }
  thud(k = 1) { this.noise(0.09, 0.32 * k, 'bandpass', 900, 200); this.tone('square', 180, 80, 0.07, 0.14 * k); }
  smash() { this.noise(0.22, 0.4, 'highpass', 3200, 1400); this.tone('triangle', 2400, 1300, 0.08, 0.1); }
  clank() { this.tone('square', 640, 420, 0.05, 0.14); this.noise(0.08, 0.2, 'bandpass', 1900, 700); }
  rip() { this.noise(0.3, 0.16, 'bandpass', 1600, 500); }
  // --- убежище
  hammer() { this.noise(0.05, 0.4, 'bandpass', 1500, 500); this.tone('square', 220, 120, 0.06, 0.16); }
  place() { this.noise(0.1, 0.24, 'lowpass', 600, 160); this.tone('triangle', 300, 220, 0.08, 0.1); }
  done() { this.tone('triangle', 520, 520, 0.09, 0.14); this.tone('triangle', 780, 780, 0.14, 0.14, 0.1); }
  crack() { this.noise(0.18, 0.4, 'bandpass', 900, 300); this.tone('sawtooth', 160, 70, 0.12, 0.12); }
  eat() { for (let i = 0; i < 3; i++) this.noise(0.06, 0.12, 'lowpass', 700, 300, i * 0.16); }
  drink() { for (let i = 0; i < 3; i++) this.tone('sine', 300 + i * 40, 220, 0.09, 0.1, i * 0.17); }
  sleep() { this.tone('sine', 330, 110, 1.6, 0.16); }
  // --- машины: vol — громкость по расстоянию
  spotted(vol = 1) { this.tone('square', 880, 1320, 0.09, 0.2 * vol); this.tone('square', 1320, 1760, 0.12, 0.2 * vol, 0.1); }
  wary(vol = 1) { this.tone('triangle', 520, 660, 0.14, 0.14 * vol); }
  calling(vol = 1) { for (let i = 0; i < 3; i++) this.tone('square', 1500, 1500, 0.05, 0.1 * vol, i * 0.14); }
  // Вдалеке падает грузовой дрон: вой вниз и удар.
  crash() { this.tone('sawtooth', 880, 110, 1.2, 0.1); this.noise(0.6, 0.3, 'lowpass', 600, 70, 1.15); this.tone('square', 90, 40, 0.4, 0.2, 1.15); }
  siren() { this.tone('sawtooth', 420, 760, 0.5, 0.16); this.tone('sawtooth', 760, 420, 0.5, 0.16, 0.5); }
  laser(vol = 1) { this.tone('sawtooth', 1500, 320, 0.16, 0.22 * vol); this.noise(0.08, 0.14 * vol, 'highpass', 2400, 1200); }
  charge(vol = 1) { this.tone('sine', 300, 1100, 0.5, 0.1 * vol); }
  // заряд на двери: писк и взрыв
  beep(vol = 1) { this.tone('square', 2300, 2300, 0.06, 0.16 * vol); }
  boom(vol = 1) { this.noise(0.7, 0.75 * vol, 'lowpass', 900, 50); this.tone('sine', 110, 28, 0.6, 0.5 * vol); this.noise(0.18, 0.4 * vol, 'highpass', 2600, 900); }
  wreck(vol = 1) { this.noise(0.4, 0.4 * vol, 'lowpass', 1400, 90); this.tone('square', 220, 40, 0.3, 0.2 * vol); }
  hurt() { this.noise(0.14, 0.4, 'lowpass', 520, 120); this.tone('sine', 190, 90, 0.2, 0.3); }
  dead() { this.tone('sine', 220, 50, 1.1, 0.35); }
}
