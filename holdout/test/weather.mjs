// Погода (js/weather.js): смена, доли, слух и зрение, гром, сборщик воды. node holdout/test/weather.mjs
import { Weather, WX, slotKind, forecastText } from '../js/weather.js';
import { NEEDS } from '../js/needs.js';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log(`  FAIL ${m}`); } };
const count = { clear: 0, rain: 0, fog: 0, storm: 0 };
for (let seed = 1; seed <= 60; seed++) for (let i = 0; i < 80; i++) { const k = slotKind(seed, i); if (i < 4) ok(k === 'clear', `seed ${seed}: the first day is clear`); else count[k]++; }
const all = 60 * 76;
ok(count.clear / all > 0.45 && count.clear / all < 0.68, `clear most of the time (${(count.clear / all).toFixed(2)})`);
for (const [k, lo, hi] of [['rain', 0.13, 0.28], ['fog', 0.08, 0.22], ['storm', 0.05, 0.15]]) ok(count[k] / all > lo && count[k] / all < hi, `${k}: ${(count[k] / all).toFixed(2)}`);

const find = (seed, kind) => { for (let i = 5; i < 400; i++) if (slotKind(seed, i) === kind) return i * WX.slot + 2; return null; };
for (const seed of [1, 2, 7, 12345]) {
  const w = new Weather(seed), v = new Weather(seed);
  let last = null;
  for (let t = 20; t < 24 * 12; t += 0.01) {
    w.step(t, NEEDS.hour);
    if (last) ok(Math.abs(w.k.rain - last.rain) < 0.05 && Math.abs(w.k.fog - last.fog) < 0.05, `seed ${seed}, hour ${t.toFixed(2)}: weather changes smoothly`);
    last = { ...w.k };
    if (n > 200000) break;
  }
  v.step(100, NEEDS.hour); w.step(100, NEEDS.hour);
  ok(JSON.stringify(v.k) === JSON.stringify(w.k), 'the same hour gives the same weather');
  w.step(10, NEEDS.hour); ok(w.hush(48) === 1 && w.sight() === 1, 'a clear day changes nothing');
  w.step(find(seed, 'rain'), NEEDS.hour); ok(w.hush(12) < 0.85 && w.hush(12) > 0.6 && w.sight() > 0.8, 'rain muffles noise and barely hides');
  w.step(find(seed, 'fog'), NEEDS.hour); ok(w.hush(12) === 1 && w.sight() < 0.5, 'fog halves sight and does not muffle');
  // гроза: вспышка всегда раньше раската, раскат — около трёх секунд, выстрел под ним втрое тише
  const t0 = find(seed, 'storm');
  let flash = -1, loud = 0, booms = new Set(), quiet = 1;
  for (let s = 0; s < 400; s += 0.05) {
    w.step(t0 + s / NEEDS.hour, NEEDS.hour);
    if (w.th.flash > 0) flash = s;
    if (w.th.loud) { loud += 0.05; if (!booms.has(w.th.boom)) { booms.add(w.th.boom); ok(flash >= 0 && s - flash < 2.4, `seed ${seed}: a flash comes before thunder`); } quiet = Math.min(quiet, w.hush(48)); ok(w.hush(5) >= 0.5, 'steps are not muffled further by thunder'); }
  }
  ok(booms.size >= 3 && booms.size <= 12, `seed ${seed}: ${booms.size} thunderclaps in 400 s`);
  ok(Math.abs(quiet - WX.thunder.k) < 1e-9, 'a shot under thunder');
  ok(Math.abs(loud / booms.size - WX.thunder.loud) < 0.7, `thunder rolls ${(loud / booms.size).toFixed(1)} s`);
  const r0 = find(seed, 'storm') - 2 + 1;
  ok(Math.abs(w.rained(r0, r0 + 3) - 3) < 0.01 && w.rained(5, 20) === 0, 'hours of rain are counted');
  ok(Math.abs(w.rained(24, 24 * 3) - (w.rained(24, 40) + w.rained(40, 72))) < 0.2, 'and add up');
  const f = w.forecast(24 * 3 + 8); ok(f.length >= 1 && f[0][0] === 6 && forecastText(f).length > 2, `forecast: ${forecastText(f)}`);
}
console.log(bad ? `${bad} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(bad ? 1 : 0);
