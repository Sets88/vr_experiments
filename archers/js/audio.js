import { Synth } from '../../engine/js/audio.js';

// Звуки «Лучников». vol — громкость 0..1 (для событий вдали от игрока).
export class Sfx extends Synth {
  // тетива начинает натягиваться
  creak(vol = 1) {
    this.noise(0.16, 0.12 * vol, 'bandpass', 500, 1400);
  }

  // щелчок при натяжении (чем сильнее натяг, тем выше)
  tick(power = 0) {
    this.tone('triangle', 500 + power * 700, 420 + power * 600, 0.03, 0.08);
  }

  // спуск тетивы
  twang(vol = 1, power = 1) {
    this.tone('triangle', 190 + power * 90, 70, 0.22, 0.4 * vol);
    this.noise(0.14, 0.3 * vol, 'bandpass', 2400, 500);
  }

  // стрела воткнулась в стену или землю
  thunk(vol = 1, soft = false) {
    this.noise(0.07, 0.5 * vol, 'lowpass', soft ? 700 : 1700, 180);
    this.tone('sine', soft ? 120 : 190, 55, 0.11, 0.45 * vol);
  }

  // стрела пролетела у самой головы
  whoosh() {
    this.noise(0.26, 0.4, 'bandpass', 2600, 600);
  }

  hit() {
    this.noise(0.1, 0.4, 'lowpass', 1300, 220);
    this.tone('sine', 230, 80, 0.15, 0.4);
    this.tone('triangle', 660, 880, 0.08, 0.2, 0.03);
  }

  headshot() {
    this.noise(0.09, 0.45, 'lowpass', 2200, 300);
    this.tone('triangle', 880, 1760, 0.12, 0.3);
    this.tone('sine', 1320, 2640, 0.16, 0.22, 0.06);
  }

  // попали в игрока
  hurt() {
    this.noise(0.25, 0.6, 'lowpass', 1000, 100);
    this.tone('sawtooth', 220, 60, 0.4, 0.3);
    this.tone('sine', 110, 45, 0.45, 0.45);
  }

  // лучник заметил игрока
  alert(vol = 1) {
    this.tone('square', 620, 930, 0.09, 0.14 * vol);
    this.tone('square', 930, 930, 0.12, 0.14 * vol, 0.1);
  }

  // замах гранатой: шипит запал
  fuse(vol = 1) {
    this.noise(0.5, 0.16 * vol, 'highpass', 3500, 6000);
  }

  // бросок
  toss(vol = 1) {
    this.noise(0.18, 0.25 * vol, 'bandpass', 700, 1800);
  }

  boom(vol = 1) {
    this.noise(0.7, 0.9 * vol, 'lowpass', 1400, 50);
    this.tone('sine', 110, 28, 0.7, 0.8 * vol);
    this.tone('square', 190, 40, 0.25, 0.25 * vol);
  }

  // босс зовёт подмогу
  summon(vol = 1) {
    this.tone('sawtooth', 130, 196, 0.5, 0.28 * vol);
    this.tone('sawtooth', 196, 262, 0.6, 0.28 * vol, 0.25);
    this.noise(0.6, 0.15 * vol, 'bandpass', 400, 1600);
  }

  // лучник выхватил нож
  unsheathe(vol = 1) {
    this.noise(0.12, 0.3 * vol, 'highpass', 2500, 6500);
    this.tone('triangle', 1500, 2600, 0.1, 0.1 * vol);
  }

  // взмах ножом
  slash(vol = 1) {
    this.noise(0.14, 0.4 * vol, 'bandpass', 3200, 700);
  }

  // пробивная стрела прошла сквозь стену
  pierce(vol = 1) {
    this.noise(0.06, 0.35 * vol, 'highpass', 2000, 5000);
    this.tone('sine', 1500, 700, 0.1, 0.18 * vol);
  }

  // взрыв разнёс укрытие
  crumble(vol = 1) {
    this.noise(0.55, 0.5 * vol, 'lowpass', 900, 120);
    this.noise(0.3, 0.25 * vol, 'bandpass', 1800, 500);
  }

  // летун сбросил мину
  mineDrop(vol = 1) {
    this.tone('square', 990, 990, 0.05, 0.12 * vol);
    this.tone('square', 660, 660, 0.07, 0.12 * vol, 0.09);
  }

  // из убитого что-то выпало
  drop(vol = 1) {
    this.tone('sine', 1320, 1760, 0.12, 0.2 * vol);
    this.tone('sine', 1760, 2640, 0.16, 0.16 * vol, 0.09);
  }

  // удар молнии: сухой треск и раскат
  thunder(vol = 1) {
    this.noise(0.09, 0.9 * vol, 'highpass', 5000, 1200);
    this.noise(0.25, 0.7 * vol, 'bandpass', 2600, 300, 0.03);
    this.noise(1.3, 0.75 * vol, 'lowpass', 700, 45, 0.08);
    this.tone('sine', 85, 30, 1.1, 0.6 * vol, 0.08);
  }

  // игрок подобрал особые стрелы или усиление
  powerup() {
    [523, 784, 1047, 1568].forEach((f, i) => this.tone('square', f, f, 0.1, 0.13, i * 0.06));
    this.tone('triangle', 2093, 2093, 0.25, 0.18, 0.24);
  }

  // на выбор предложены карты усилений
  cards() {
    [392, 523, 659].forEach((f, i) => this.tone('sine', f, f * 1.5, 0.16, 0.2, i * 0.09));
  }

  // активный навык сработал
  skill() {
    this.tone('triangle', 520, 1040, 0.14, 0.22);
    this.noise(0.18, 0.14, 'bandpass', 1200, 3600);
  }

  // удар рукой
  punch() {
    this.noise(0.09, 0.6, 'lowpass', 900, 160);
    this.tone('sine', 150, 50, 0.16, 0.6);
  }

  // щит или жилет принял попадание
  block() {
    this.tone('triangle', 1400, 900, 0.12, 0.25);
    this.noise(0.08, 0.3, 'bandpass', 2600, 1200);
  }

  // снайпер начал целиться: тонкий нарастающий писк
  charge(vol = 1) {
    this.tone('sine', 900, 1900, 0.5, 0.1 * vol);
  }

  // снайпер взял прицел: два коротких сигнала — сейчас выстрелит
  lock(vol = 1) {
    this.tone('square', 2200, 2200, 0.06, 0.16 * vol);
    this.tone('square', 2200, 2200, 0.06, 0.16 * vol, 0.11);
  }

  // выстрел снайпера: сухой хлёсткий щелчок
  snipe(vol = 1) {
    this.noise(0.07, 0.8 * vol, 'highpass', 4200, 1500);
    this.tone('sawtooth', 620, 110, 0.16, 0.3 * vol);
  }

  // шаман лечит соседа
  chant(vol = 1) {
    this.tone('sine', 330, 495, 0.28, 0.2 * vol);
    this.tone('sine', 495, 660, 0.3, 0.16 * vol, 0.12);
  }

  heartSpawn(vol = 1) {
    this.tone('sine', 880, 1320, 0.18, 0.16 * vol);
  }

  pickup(vol = 1) {
    [660, 880, 1100, 1320].forEach((f, i) => this.tone('triangle', f, f, 0.12, 0.25 * vol, i * 0.07));
  }

  round() {
    this.tone('triangle', 392, 392, 0.14, 0.22);
    this.tone('triangle', 523, 523, 0.14, 0.22, 0.14);
    this.tone('triangle', 784, 784, 0.26, 0.22, 0.28);
  }

  win() {
    [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.2, 0.24, i * 0.12));
  }

  gameOver() {
    [440, 370, 294, 220].forEach((f, i) => this.tone('sawtooth', f, f * 0.97, 0.32, 0.22, i * 0.22));
    this.tone('sine', 110, 55, 1.2, 0.35, 0.66);
  }
}
