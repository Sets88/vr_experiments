import { compile } from './batch.js';

// Машины из коробок: как описана модель и как из описания получается то, что рисуют и по чему считают попадания.
// Общие для Frontier и Holdout: сам сборщик (buildMachine), ноги (walkLeg, crawlLeg) и три машины — дрон,
// ползун и часовой.
//
// body — коробки корпуса; deco — мелкие детали поверх него (в попаданиях не участвуют); trim — броневые листы
// и накладки, которые отлетают по мере того, как машину бьют (чётные — на двух третях здоровья, нечётные — на
// трети); eyes — светящиеся коробки. Нос смотрит в -Z, ноги стоят на y = 0.
//
// legs — ноги с суставами (walkLeg, crawlLeg): { ph — фаза шага, hip, knee — где сгибается, up, low — коробки
// бедра и голени со ступнёй }. Шагающая нога качается в тазу вперёд-назад и сгибается в колене; нога ползуна
// торчит вбок, ходит в тазу вокруг вертикали и поднимается. step — сколько метров машина проходит за один
// цикл шага; размах ног считается из него.
// rotors — винты: [x, y, z, радиус]; spin — части, которые вертятся вокруг оси Z: { at, boxes }.
//
// mods — модули, которые можно отстрелить (что каждый значит — в MOBS, mobs.js): { boxes — коробки модуля
// (по ним считаются попадания), deco — детали на нём, glow — его светящиеся коробки, stump — что остаётся на
// его месте, muzzle — дульный срез (у орудий), at — середина модуля: оттуда бьёт дуга и летят искры }.
// Попадания: hit — [x, y, z, полуширина ×3, номер модуля или -1 для корпуса], rad и top — габариты модели.

const PAD = 0.03;
export const mir = (b) => [b, [-b[0], b[1], b[2], b[3], b[4], b[5], b[6]]];
export const pair = (...bs) => bs.flatMap(mir);
export const rel = (list, p) => compile(list.map((b) => [b[0] - p[0], b[1] - p[1], b[2] - p[2], b[3], b[4], b[5], b[6]]));

export const RUST = 0x8a5a3c, RUST_D = 0x6a4430, STEEL = 0x5c6670, STEEL_D = 0x3c444c, GUN = 0x23272d, HAZ = 0xd0a030, HAZ_D = 0xa87c20, BURNT = 0x1a1c20, CELL = 0x40d8ff;
export const LIGHT = 0x8a949e;

// Нога шагающей машины под точкой (x, z), таз на высоте hip. o: w, d — толщина, knee — высота колена,
// foot — [ширина, высота, длина] ступни, c, c2 — цвета бедра и голени, guard — цвет щитков, ph — фаза.
export function walkLeg(x, z, hip, o) {
  const w = o.w, d = o.d ?? w, kn = o.knee ?? hip * 0.52, f = o.foot ?? [w * 1.25, Math.max(0.03, hip * 0.09), d * 1.9];
  const c = o.c ?? STEEL_D, c2 = o.c2 ?? c, j = o.j ?? GUN, s = x < 0 ? -1 : 1;
  const up = [[x, (hip + kn) / 2, z, w, hip - kn, d, c], [x, hip - w * 0.2, z, w * 1.12, w * 0.5, d * 1.12, j]];
  const low = [[x, kn, z, w * 1.1, w * 0.6, d * 1.1, j], [x, (kn + f[1]) / 2, z, w * 0.76, kn - f[1], d * 0.76, c2],
    [x, f[1] / 2, z - f[2] * 0.14, f[0], f[1], f[2], j], [x, kn * 0.55, z + d * 0.44, w * 0.24, kn * 0.5, w * 0.24, j]];
  if (o.guard != null) {
    up.push([x + s * w * 0.53, (hip + kn) / 2, z, w * 0.1, (hip - kn) * 0.72, d * 0.8, o.guard]);
    low.push([x, (kn + f[1]) / 2, z - d * 0.42, w * 0.6, (kn - f[1]) * 0.7, d * 0.1, o.guard]);
  }
  return { kind: 'walk', ph: o.ph, hip: [x, hip, z], knee: [x, kn, z], up, low, len: hip };
}

// Нога ползуна: бедро торчит из борта (от |x| = in до out) на высоте y, голень стоит на земле. s — борт (±1).
export function crawlLeg(s, z, y, o) {
  const t = o.t, xi = o.in, xo = o.out, c = o.c ?? STEEL, j = o.j ?? GUN;
  return { kind: 'crawl', s, ph: o.ph, hip: [s * xi, y, z], knee: [s * xo, y, z], len: xo - xi,
    up: [[s * (xi + xo) / 2, y, z, xo - xi + t, t, t * 1.2, c]],
    low: [[s * xo, y, z, t * 1.5, t * 1.5, t * 1.5, j], [s * xo, y / 2, z, t, y, t, c], [s * xo, 0.015, z, t * 1.7, 0.03, t * 1.7, j]] };
}

export function buildMachine(def) {
  const mods = {}, hit = [], names = Object.keys(def.mods || {});
  let rad = 0, top = 0;
  const add = (b, mod) => {
    hit.push(b[0], b[1], b[2], b[3] / 2 + PAD, b[4] / 2 + PAD, b[5] / 2 + PAD, mod);
    rad = Math.max(rad, Math.abs(b[0]) + b[3] / 2, Math.abs(b[2]) + b[5] / 2);
    top = Math.max(top, b[1] + b[4] / 2);
  };
  const legs = def.legs || [], deco = def.deco || [], trim = def.trim || [], rotors = def.rotors || [];
  for (const b of def.body) add(b, -1);
  for (const l of legs) for (const b of [...l.up, ...l.low]) add(b, -1);
  names.forEach((id, i) => {
    const m = def.mods[id];
    for (const b of m.boxes) add(b, i);
    const c = m.boxes[0];
    // габарит модуля: [середина, полуразмеры] по всем его коробкам — по нему бегает искра от попадания (mobs.js)
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const b of m.boxes) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b[k] - b[k + 3] / 2); hi[k] = Math.max(hi[k], b[k] + b[k + 3] / 2); }
    const bb = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2, (hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2];
    const at = m.at || [c[0], c[1], c[2]], all = [...m.boxes, ...(m.deco || [])];
    // отдача: модуль с дульным срезом при выстреле отходит назад — от среза к своей середине
    let kick = null;
    if (m.muzzle) {
      const dx = bb[0] - m.muzzle[0], dy = bb[1] - m.muzzle[1], dz = bb[2] - m.muzzle[2], l = Math.hypot(dx, dy, dz) || 1, k = Math.min(0.3, l * 0.22);
      kick = [(dx / l) * k, (dy / l) * k, (dz / l) * k];
    }
    // chunk — тот же модуль вокруг своей середины: так он отлетает целым куском
    mods[id] = { i, bb, lit: compile(all), chunk: rel([...all, ...(m.glow || []).map((g) => [...g.slice(0, 6), BURNT])], bb), glow: m.glow ? compile(m.glow) : null,
      stump: m.stump ? compile(m.stump) : null, muzzle: m.muzzle || null, at, kick, scan: id === 'optics', spin: !!m.spin };
  });
  // размах шага — такой, чтобы ступня на земле не скользила (но не шире 0.6 рад)
  const step = def.step ?? 1.4, len = legs.length ? Math.max(...legs.map((l) => l.len)) : 1;
  const swing = def.swing ?? Math.min(0.6, Math.asin(Math.min(1, step / (4 * len))));
  const walkers = legs.filter((l) => l.kind === 'walk'), hipY = legs.length ? Math.max(...legs.map((l) => l.hip[1])) : top * 0.5;
  // корпус проседает на шаге только у тех, чьи ноги ходят в противофазе (двуногие, рысь, «тренога» шестиногих)
  const even = legs.length > 0 && legs.every((l) => Math.abs(((l.ph * 2) % 1 + 1) % 1) < 0.01);
  const rot = rotors.flatMap((r) => [[r[0], r[1], r[2], r[3] * 2, 0.012, 0.05, STEEL], [r[0], r[1] - 0.03, r[2], 0.04, 0.05, 0.04, GUN]]);
  const spins = (def.spin || []).map((s) => ({ at: s.at, lit: rel(s.boxes, s.at) }));
  return {
    body: compile([...def.body, ...deco]), far: compile(def.body), trim: [compile(trim.filter((_, i) => i % 2 === 0)), compile(trim.filter((_, i) => i % 2 === 1))],
    legs: legs.map((l) => ({ kind: l.kind, s: l.s || 0, ph: l.ph, hip: l.hip, knee: [l.knee[0] - l.hip[0], l.knee[1] - l.hip[1], l.knee[2] - l.hip[2]], len: l.len, up: rel(l.up, l.hip), low: rel(l.low, l.knee) })),
    // всё, кроме модулей и накладок, в осях модели — на это машина разваливается
    rest: compile([...def.body, ...deco, ...legs.flatMap((l) => [...l.up, ...l.low]), ...rot, ...(def.spin || []).flatMap((s) => s.boxes)]),
    eyes: def.eyes ? compile(def.eyes) : null, rotors, spins, step, swing, hipY, bob: even && walkers.length ? hipY * 0.5 : 0, sway: walkers.length === 2 ? 0.035 : 0.012,
    mods, hit: new Float32Array(hit), rad: rad + PAD, top: top + PAD, precise: names.length > 0,
  };
}

const defs = {};

// дрон-падальщик: корпус с четырьмя винтами на балках, ствол под брюхом
defs.scav = {
  body: [[0, 0.12, 0, 0.3, 0.14, 0.34, RUST], [0, 0.2, -0.04, 0.18, 0.08, 0.2, STEEL_D]],
  deco: [[0, 0.12, -0.2, 0.2, 0.1, 0.08, RUST_D], [0, 0.13, 0.21, 0.12, 0.08, 0.1, STEEL_D], [0, 0.23, 0.22, 0.02, 0.14, 0.09, HAZ],
    ...pair([0.2, 0.16, -0.2, 0.14, 0.03, 0.04, STEEL_D], [0.2, 0.16, 0.2, 0.14, 0.03, 0.04, STEEL_D], [0.09, 0.02, 0.04, 0.02, 0.07, 0.22, STEEL_D]),
    [0, 0.04, -0.14, 0.06, 0.1, 0.06, GUN], [0, 0.04, -0.2, 0.1, 0.03, 0.08, GUN], [0, 0.03, -0.28, 0.03, 0.03, 0.1, GUN], [0.06, 0.3, 0.05, 0.012, 0.13, 0.012, GUN]],
  trim: [...pair([0.158, 0.12, 0, 0.02, 0.1, 0.24, RUST_D]), [0, 0.247, -0.04, 0.14, 0.02, 0.16, RUST], [0, 0.047, 0.06, 0.22, 0.02, 0.2, RUST_D]],
  rotors: [[-0.26, 0.21, -0.2, 0.13], [0.26, 0.21, -0.2, 0.13], [-0.26, 0.21, 0.2, 0.13], [0.26, 0.21, 0.2, 0.13]],
  eyes: [[0, 0.215, -0.145, 0.1, 0.04, 0.01, 0xff4030]],
};

{ // ползун из лома: низкий, на шести ногах, с жвалами
  const legs = [];
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) legs.push(crawlLeg(s, -0.22 + i * 0.26, 0.3, { in: 0.28, out: 0.56, t: 0.055, ph: ((i + (s > 0 ? 1 : 0)) % 2) * 0.5 }));
  defs.crawler = {
    body: [[0, 0.3, 0.05, 0.56, 0.26, 0.7, RUST], [0, 0.44, 0.12, 0.36, 0.12, 0.4, RUST_D], [0, 0.34, -0.4, 0.34, 0.2, 0.2, STEEL_D],
      [-0.16, 0.22, -0.56, 0.06, 0.06, 0.2, GUN], [0.16, 0.22, -0.56, 0.06, 0.06, 0.2, GUN]],
    deco: [[0, 0.455, -0.4, 0.26, 0.03, 0.16, RUST_D], ...pair([0.12, 0.22, -0.68, 0.04, 0.04, 0.08, STEEL], [0.12, 0.54, 0.27, 0.05, 0.1, 0.05, GUN], [0.3, 0.3, -0.22, 0.06, 0.1, 0.1, STEEL_D], [0.3, 0.3, 0.04, 0.06, 0.1, 0.1, STEEL_D], [0.3, 0.3, 0.3, 0.06, 0.1, 0.1, STEEL_D]),
      [0, 0.3, 0.46, 0.3, 0.16, 0.14, STEEL_D], [0, 0.15, 0.05, 0.36, 0.06, 0.5, GUN], [0, 0.27, -0.52, 0.2, 0.05, 0.06, GUN]],
    trim: [...pair([0.292, 0.36, 0.05, 0.03, 0.16, 0.56, RUST_D]), [0, 0.512, 0, 0.3, 0.03, 0.14, RUST], [0, 0.512, 0.22, 0.3, 0.03, 0.14, RUST], ...pair([0.2, 0.445, -0.24, 0.12, 0.05, 0.1, RUST]), [0, 0.32, 0.545, 0.34, 0.18, 0.03, RUST_D]],
    legs, step: 1.2, swing: 0.5,
    eyes: [[-0.09, 0.47, -0.085, 0.07, 0.05, 0.01, 0xff4030], [0.09, 0.47, -0.085, 0.07, 0.05, 0.01, 0xff4030]],
  };
}

// часовой: двуногий, ствол на правом плече, оптика в голове, силовая ячейка за левым плечом
defs.sentry = {
  body: [[0, 1.06, 0, 0.5, 0.56, 0.34, STEEL], [0, 0.72, 0, 0.36, 0.14, 0.26, STEEL_D], [-0.34, 1.0, 0, 0.12, 0.5, 0.14, STEEL_D],
    [0, 1.1, 0.2, 0.3, 0.36, 0.1, STEEL_D]],
  deco: [[0, 1.16, -0.175, 0.36, 0.2, 0.02, STEEL_D], [0, 0.94, -0.175, 0.3, 0.035, 0.02, GUN], [0, 0.87, -0.175, 0.3, 0.035, 0.02, GUN], [0, 1.36, 0, 0.3, 0.05, 0.26, GUN],
    [0, 1.38, -0.02, 0.12, 0.08, 0.12, GUN], [-0.3, 1.26, 0, 0.1, 0.12, 0.17, GUN], [0.3, 1.14, 0.02, 0.08, 0.12, 0.14, GUN],
    [-0.34, 0.72, -0.02, 0.1, 0.08, 0.12, GUN], [-0.34, 0.66, -0.07, 0.08, 0.06, 0.04, STEEL], [0, 0.63, 0, 0.2, 0.06, 0.2, GUN]],
  trim: [[-0.37, 1.3, 0, 0.18, 0.08, 0.2, STEEL], ...pair([0.262, 1.08, -0.02, 0.03, 0.4, 0.28, STEEL_D]), [0, 0.8, -0.14, 0.3, 0.1, 0.03, STEEL], [0, 1.3, 0.21, 0.26, 0.05, 0.12, STEEL]],
  legs: [walkLeg(-0.16, 0, 0.68, { w: 0.14, d: 0.16, knee: 0.36, ph: 0, guard: STEEL }), walkLeg(0.16, 0, 0.68, { w: 0.14, d: 0.16, knee: 0.36, ph: 0.5, guard: STEEL })],
  step: 1.45,
  mods: {
    gun: { boxes: [[0.34, 1.2, -0.16, 0.12, 0.14, 0.62, GUN], [0.34, 1.2, -0.52, 0.06, 0.06, 0.2, 0x111316]], muzzle: [0.34, 1.2, -0.64], at: [0.34, 1.2, -0.2],
      deco: [[0.34, 1.1, -0.04, 0.1, 0.08, 0.16, HAZ], [0.34, 1.2, -0.44, 0.14, 0.16, 0.04, STEEL_D], [0.34, 1.285, -0.1, 0.03, 0.03, 0.14, STEEL_D], [0.34, 1.2, -0.62, 0.085, 0.085, 0.04, GUN]],
      stump: [[0.31, 1.2, 0.02, 0.08, 0.1, 0.16, BURNT]] },
    optics: { boxes: [[0, 1.5, -0.02, 0.3, 0.3, 0.3, STEEL_D]], glow: [[0, 1.52, -0.175, 0.2, 0.07, 0.01, 0xff3020]],
      deco: [[0, 1.66, -0.02, 0.32, 0.03, 0.26, GUN], [0.165, 1.58, 0.04, 0.03, 0.22, 0.03, GUN], [-0.16, 1.5, -0.04, 0.03, 0.1, 0.1, HAZ], [0, 1.4, -0.13, 0.16, 0.05, 0.08, GUN]],
      stump: [[0, 1.38, 0, 0.16, 0.08, 0.16, BURNT]] },
    cell: { boxes: [[-0.17, 1.47, 0.2, 0.15, 0.3, 0.15, HAZ]], glow: [[-0.17, 1.5, 0.2, 0.16, 0.06, 0.16, CELL]],
      deco: [[-0.17, 1.63, 0.2, 0.1, 0.03, 0.1, GUN], [-0.06, 1.36, 0.2, 0.1, 0.03, 0.03, GUN]], stump: [[-0.17, 1.36, 0.2, 0.12, 0.06, 0.12, BURNT]] },
  },
};

// Описания общих машин; собранные модели — buildMachine(MACHINES.sentry).
export const MACHINES = defs;
