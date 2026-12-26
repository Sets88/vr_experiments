// Случайные числа города. Всё в игре выводится из зерна и номеров (квартал, дом, этаж, квартира, ящик), поэтому
// одно и то же место всегда одинаково — и в воркере, и на главном потоке, и в node. Без three.js и DOM.

// Хеш нескольких целых → целое без знака.
export function hash(...v) {
  let h = 0x9e3779b9;
  for (let i = 0; i < v.length; i++) {
    h = Math.imul(h ^ (v[i] | 0), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return h >>> 0;
}

// Хеш строки → целое без знака (имя помещения, имя места).
export function hashStr(str, h = 0x811c9dc5) {
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
  return hash(h);
}

// Генератор mulberry32: () → [0, 1).
export function rng(seed) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.int = (n) => Math.floor(r() * n);                 // 0 … n−1
  r.range = (a0, a1) => a0 + (a1 - a0) * r();
  r.pick = (list) => list[Math.floor(r() * list.length)];
  r.chance = (p) => r() < p;
  // выбор по весам: [[значение, вес], …]
  r.weighted = (table) => {
    let sum = 0;
    for (const t of table) sum += t[1];
    let x = r() * sum;
    for (const t of table) { x -= t[1]; if (x <= 0) return t[0]; }
    return table[table.length - 1][0];
  };
  r.shuffle = (list) => {
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = list[i]; list[i] = list[j]; list[j] = t; }
    return list;
  };
  return r;
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;

// Поворот вокруг вертикали на r четвертей: местные (x, z) → (x′, z′). r = 0 — как есть, 1 — «вперёд» (+z)
// становится −x, 2 — разворот, 3 — «вперёд» становится +x.
export function rotX(x, z, r) { return r === 0 ? x : r === 1 ? -z : r === 2 ? -x : z; }
export function rotZ(x, z, r) { return r === 0 ? z : r === 1 ? x : r === 2 ? -z : -x; }
