import { rng, hash } from './rnd.js';

// Погода: ясно, дождь, туман, гроза. Чистый модуль — проверяется в node; картинка — rain.js, звук — audio.js.
//
// Погода — функция зерна и часа игры: ничего не хранится, после сна и загрузки она та же. Сутки — четыре отрезка
// по шесть часов; смена идёт полчаса игры. Первый день ясный.
//   дождь  — шум слышен ближе, машины видят чуть хуже, сборщик воды наполняется вчетверо быстрее;
//   туман  — машины и игрок видят вдвое ближе;
//   гроза  — дождь и гром: вспышка, через секунду-две раскат; пока он гремит, выстрел слышен втрое ближе.

export const WX = {
  slot: 6, blend: 0.5,                 // часов в отрезке; за сколько погода сменяется
  hush: { rain: 0.35, storm: 0.5 },    // какую долю дальности шума съедает дождь и ливень
  sight: { fog: 0.55, rain: 0.15, storm: 0.25 },      // и какую долю зрения машин
  thunder: { every: 0.32, chance: 0.85, loud: 3, k: 0.3, min: 12 },      // часов между вспышками; с гремит; множитель шумов громче min
  water: 4,                            // во столько раз быстрее дождь наполняет сборщик
};
export const WX_NAME = { clear: 'Clear', rain: 'Rain', fog: 'Fog', storm: 'Storm' };
// веса по отрезкам: ночь, утро, день, вечер
const W = [
  [['clear', 60], ['rain', 18], ['fog', 16], ['storm', 6]],
  [['clear', 48], ['rain', 18], ['fog', 30], ['storm', 4]],
  [['clear', 62], ['rain', 22], ['fog', 4], ['storm', 12]],
  [['clear', 55], ['rain', 23], ['fog', 8], ['storm', 14]],
];
const LEVEL = { clear: [0, 0, 0], rain: [0.65, 0, 0], fog: [0, 1, 0], storm: [1, 0, 1] };      // дождь, туман, гроза

// Погода отрезка i (с начала игры).
export function slotKind(seed, i) { return i < 24 / WX.slot ? 'clear' : rng(hash(seed, i, 0x7ea7)).weighted(W[i % 4]); }

export class Weather {
  constructor(seed) { this.seed = seed; this.k = { rain: 0, fog: 0, storm: 0, kind: 'clear' }; this.t = 0; this.th = { flash: 0, loud: false, i: -1, boom: -1 }; }

  // Погода в час t: силы 0…1 и вид. Пишет в out.
  at(t, out = {}) {
    const i = Math.floor(t / WX.slot), kind = slotKind(this.seed, i), a = LEVEL[i ? slotKind(this.seed, i - 1) : 'clear'], b = LEVEL[kind];
    let f = Math.min(1, (t - i * WX.slot) / WX.blend);
    f = f * f * (3 - 2 * f);
    out.rain = a[0] + (b[0] - a[0]) * f; out.fog = a[1] + (b[1] - a[1]) * f; out.storm = a[2] + (b[2] - a[2]) * f; out.kind = kind;
    return out;
  }

  // Молния: hour — секунд игры в часе. flash 0…1 — вспышка, loud — сейчас гремит, boom — номер раската, если он начался.
  thunder(t, hour, out = {}) {
    const T = WX.thunder, i = Math.floor(t / T.every);
    out.flash = 0; out.loud = false; out.boom = -1;
    if (this.k.storm < 0.6) return out;
    for (const n of [i - 1, i]) {
      const r = rng(hash(this.seed, n, 0xb017));
      if (!r.chance(T.chance)) continue;
      const s = (t - (n + r.range(0, 0.6)) * T.every) * hour, lag = r.range(0.8, 2.2);      // секунд после вспышки
      if (s >= 0 && s < 0.6) out.flash = Math.max(out.flash, 1 - s / 0.6);
      if (s >= lag && s < lag + T.loud) { out.loud = true; out.boom = n; }
    }
    return out;
  }

  step(t, hour) { this.t = t; this.at(t, this.k); this.thunder(t, hour, this.th); }

  // Во сколько раз ближе слышен шум дальностью r и насколько хуже видят машины.
  hush(r) { const k = this.k, T = WX.thunder; return this.th.loud && r > T.min ? T.k : 1 - Math.max(WX.hush.rain * k.rain, WX.hush.storm * k.storm); }
  sight() { const k = this.k, S = WX.sight; return (1 - S.fog * k.fog) * (1 - Math.max(S.rain * k.rain, S.storm * k.storm)); }

  // Сколько часов шёл дождь между a и b (не больше двух суток назад).
  rained(a, b) {
    let h = 0, t = Math.max(a, b - 48);
    const o = {};
    while (t < b) { const d = Math.min(0.25, b - t); this.at(t + d / 2, o); h += d * Math.min(1, o.rain / 0.65); t += d; }
    return h;
  }

  // Прогноз до конца суток: [[с какого часа, вид], …], соседние одинаковые слиты.
  forecast(t) {
    const out = [], i0 = Math.floor(t / WX.slot), end = (Math.floor(t / 24) + 1) * 24 / WX.slot;
    for (let i = i0; i < end; i++) { const k = slotKind(this.seed, i); if (!out.length || out[out.length - 1][1] !== k) out.push([(i * WX.slot) % 24, k]); }
    return out;
  }
}
export const forecastText = (f) => f.map(([h, k], i) => (i ? `${k} from ${h}:00` : WX_NAME[k].toLowerCase())).join(', ');
