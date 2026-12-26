import { TEX } from './consts.js';
import { unclash } from './geo.js';

// Каталог мебели и уличных вещей. Каждый предмет описан данными: неподвижные коробки (корпус), подвижные части
// с ручками (ящики, дверцы, крышки) и места, где может лежать добыча. Чистый модуль — проверяется в node.
//
// Своя система координат предмета: начало — середина основания на полу, x — вдоль фасада, y — вверх,
// z — «вперёд»: задняя стенка на z = −d/2 (ею предмет стоит к стене), лицо — на z = +d/2.
//
// Что получается (makeFurn):
//   boxes — корпус: [x, y, z, sx, sy, sz, цвет, слой текстуры], x y z — середина коробки;
//   parts — подвижные части: { kind: 'slide' | 'hinge', o — где часть в закрытом виде (для петли — точка на оси),
//           axis — ось хода или петли, max — ход в метрах или угол в радианах (со знаком), boxes — коробки части
//           относительно o, handle — середина ручки относительно o, closed — сколько первых коробок рисовать,
//           пока часть закрыта (остальные не видны), snd — чем скрипит, hb — номер коробки-ручки: у части,
//           которая открывается, она жёлтая, у заглушённой — в цвет корпуса (решает citymesh, см. prune) };
//   spots — места добычи: { p, tag — что здесь может лежать (таблицы в loot.js), part — номер части, вместе с
//           которой место едет (ящик), или −1; need — номера частей, из которых должна быть открыта хоть одна,
//           чтобы место было видно (дверцы шкафа), или null — лежит на виду }.

const WOODS = [0xa67c49, 0x8a6238, 0x6f4d2b, 0xb9925c, 0x9c8a6e, 0x5b3f27];
const WHITES = [0xe9e6dd, 0xdcd8cc, 0xcfd3d6];
const FABRICS = [0x6f7f95, 0x8a5a4a, 0x5f7a5c, 0x8c8470, 0x4f5a6e, 0x93705a, 0x6b6f76];
const CLOTHES = [0x7f93a8, 0x9a4d43, 0x4f6b52, 0xd9d2c0, 0x2f3540, 0xb08a4a, 0x6a5a7a, 0x8c8f93];
const BOOKS = [0x8a3b34, 0x345a7a, 0x4b6b45, 0xb59a54, 0x5a4a6a, 0xc9c2ad, 0x3a3d42];
const HANDLE = 0xc9ced6, STEEL = 0x8d949c, DARK = 0x2a2d33, INNER = 0xcbb894, CHROME = 0xd0d5db;
const dark = (c, k = 0.8) => (((((c >> 16) & 255) * k) | 0) << 16) | (((((c >> 8) & 255) * k) | 0) << 8) | (((c & 255) * k) | 0);

// Рисунок лица дверцы, ящика, крышки: по звуку — дерево или металл (как корпус по умолчанию).
const faceTex = (snd) => (snd === 'metal' ? TEX.metal : TEX.planks);

class Fb {
  constructor(def, r) {
    this.w = def.w; this.h = def.h; this.d = def.d;
    this.r = r;
    this.boxes = [];
    this.parts = [];
    this.spots = [];
  }

  // коробка по середине и размерам
  box(x, y, z, sx, sy, sz, c, t = 0) { this.boxes.push([x, y, z, sx, sy, sz, c, t]); return this; }
  // Круглое в габаритах коробки. Цилиндр вдоль оси ax (0 — x, 1 — y, 2 — z); o: { k — граней на четверть круга,
  // taper — во сколько раз дальний конец уже, caps — торцы (1 — ближний, 2 — дальний) }.
  cyl(ax, x, y, z, sx, sy, sz, c, t = 0, o = {}) { this.boxes.push([x, y, z, sx, sy, sz, c, t, { ax, k: 2, ...o }]); return this; }
  // Коробка со скруглёнными рёбрами вдоль оси ax: r — радиус скругления.
  soft(ax, x, y, z, sx, sy, sz, r, c, t = 0, o = {}) { this.boxes.push([x, y, z, sx, sy, sz, c, t, { ax, r, k: 2, ...o }]); return this; }
  softSlab(ax, x0, x1, y0, y1, z0, z1, r, c, t = 0, o = {}) { return this.soft(ax, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, r, c, t, o); }
  // Шар или купол (from: 0 — верхняя половина, стоит на нижней грани коробки); rough — неровность.
  ball(x, y, z, sx, sy, sz, c, t = 0, o = {}) { this.boxes.push([x, y, z, sx, sy, sz, c, t, { ball: true, ...o }]); return this; }
  // коробка по границам
  slab(x0, x1, y0, y1, z0, z1, c, t = 0) { return this.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, c, t); }

  part(p) { this.parts.push({ closed: 99, snd: 'wood', ...p }); return this.parts.length - 1; }
  spot(x, y, z, tag, part = -1, need = null) { this.spots.push({ p: [x, y, z], tag, part, need }); }
  // ряд мест на полке: n штук от x0 до x1
  row(x0, x1, y, z, n, tag, need = null) { for (let i = 0; i < n; i++) this.spot(x0 + ((i + 0.5) / n) * (x1 - x0), y, z, tag, -1, need); }

  // Корпус шкафа: бока, верх, низ, задняя стенка и полки. Лицо открыто.
  carcass(x0, x1, y0, y1, c, { shelves = [], t = 0.02, tex = TEX.planks, z0 = -this.d / 2, z1 = this.d / 2 } = {}) {
    this.slab(x0, x0 + t, y0, y1, z0, z1, c, tex).slab(x1 - t, x1, y0, y1, z0, z1, c, tex);
    this.slab(x0 + t, x1 - t, y1 - t, y1, z0, z1, c, tex).slab(x0 + t, x1 - t, y0, y0 + t, z0, z1, c, tex);
    this.slab(x0 + t, x1 - t, y0 + t, y1 - t, z0, z0 + 0.012, dark(c, 0.85), tex);
    for (const y of shelves) this.slab(x0 + t, x1 - t, y - t / 2, y + t / 2, z0 + 0.012, z1 - 0.025, c, tex);
    return this;
  }

  // Ящик: лицо вровень с z = zf, выдвигается вперёд. Внутри — места для вещей (едут вместе с ящиком).
  drawer(x, y, w, h, depth, c, { tag, n, zf = this.d / 2, snd = 'wood', hc = HANDLE, inner = INNER, tex = faceTex(snd) } = {}) {
    const boxes = [
      [0, 0, 0.009, w - 0.006, h - 0.006, 0.018, c, tex],
      [0, 0, 0.03, Math.min(0.14, w * 0.4), 0.018, 0.024, hc],
      [0, -h / 2 + 0.016, -depth / 2, w - 0.03, 0.012, depth, inner],
      [-(w / 2 - 0.021), -0.004, -depth / 2, 0.012, h - 0.04, depth, inner],
      [w / 2 - 0.021, -0.004, -depth / 2, 0.012, h - 0.04, depth, inner],
      [0, -0.004, -depth + 0.006, w - 0.03, h - 0.04, 0.012, inner],
    ];
    const i = this.part({ kind: 'slide', o: [x, y, zf], axis: [0, 0, 1], max: depth * 0.82, boxes, handle: [0, 0, 0.04], closed: 2, snd, hb: 1 });
    if (tag) {
      const k = n ?? Math.max(1, Math.min(4, Math.floor((w - 0.06) / 0.17)));
      for (let j = 0; j < k; j++) this.spot(((j + 0.5) / k - 0.5) * (w - 0.1), -h / 2 + 0.024, -depth * 0.46, tag, i);
    }
    return i;
  }

  // Дверца на вертикальной петле: side — с какой стороны петля ('l' — слева, если смотреть на лицо).
  door(x, y, w, h, side, c, { zf = this.d / 2, th = 0.018, hy = 0, hl = 0.1, hc = HANDLE, max = 1.9, snd = 'wood', extra = [], tex = faceTex(snd) } = {}) {
    const s = side === 'l' ? 1 : -1, hx = s * (w - 0.045);
    const boxes = [[s * w / 2, 0, th / 2, w - 0.005, h - 0.005, th, c, tex], [hx, hy, th + 0.012, 0.016, hl, 0.024, hc]];
    for (const e of extra) boxes.push([s * w / 2 + e[0], e[1], th / 2 + e[2], e[3], e[4], e[5], e[6]]);
    return this.part({ kind: 'hinge', o: [x - s * w / 2, y, zf], axis: [0, 1, 0], max: -s * max, boxes, handle: [hx, hy, th + 0.022], closed: 99, snd, hb: 1 });
  }

  // Откидная дверца на нижней петле (духовка, бардачок): открывается вперёд-вниз.
  flap(x, y, w, h, c, { zf = this.d / 2, th = 0.02, max = 1.45, hc = HANDLE, snd = 'metal', extra = [], tex = faceTex(snd) } = {}) {
    const boxes = [[0, h / 2, th / 2, w - 0.005, h - 0.005, th, c, tex], [0, h - 0.04, th + 0.014, w * 0.6, 0.018, 0.026, hc]];
    for (const e of extra) boxes.push([e[0], h / 2 + e[1], th / 2 + e[2], e[3], e[4], e[5], e[6]]);
    return this.part({ kind: 'hinge', o: [x, y - h / 2, zf], axis: [1, 0, 0], max, boxes, handle: [0, h - 0.04, th + 0.024], closed: 99, snd, hb: 1 });
  }

  // Крышка на задней петле: лежит на высоте y, закрывает прямоугольник x ± w/2, z от zb вперёд на len.
  lid(x, y, w, len, c, { zb = -this.d / 2, th = 0.025, max = 1.35, hc = HANDLE, snd = 'wood', tex = faceTex(snd) } = {}) {
    const boxes = [[0, th / 2, len / 2, w, th, len, c, tex], [0, th / 2, len + 0.012, w * 0.35, 0.02, 0.024, hc]];
    return this.part({ kind: 'hinge', o: [x, y, zb], axis: [1, 0, 0], max: -max, boxes, handle: [0, th / 2, len + 0.02], closed: 99, snd, hb: 1 });
  }
}

// --------------------------------------------------------------------- каталог

const F = {};
const def = (id, w, h, d, o, build) => { F[id] = { id, w, h, d, solid: true, wall: false, use: 0, ...o, build }; };

// --- комнаты

def('bed', 0.95, 0.55, 2.0, { use: 0.5, side: true }, (f, r) => {
  const c = r.pick(WOODS), fab = r.pick(FABRICS), W = f.w, D = f.d;
  f.slab(-W / 2, W / 2, 0.12, 0.3, -D / 2, D / 2, c, TEX.planks);                            // рама
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(sx * (W / 2 - 0.04), 0.06, sz * (D / 2 - 0.04), 0.06, 0.12, 0.06, dark(c));
  f.slab(-W / 2, W / 2, 0.3, 0.95, -D / 2, -D / 2 + 0.05, c, TEX.planks);                    // изголовье
  f.slab(-W / 2 + 0.03, W / 2 - 0.03, 0.3, 0.48, -D / 2 + 0.05, D / 2 - 0.02, 0xd8d4c6);     // матрас
  f.slab(-W / 2 + 0.02, W / 2 - 0.02, 0.44, 0.52, -D / 2 + 0.75, D / 2 - 0.03, fab);         // одеяло
  f.slab(-W / 2 + 0.12, W / 2 - 0.12, 0.48, 0.58, -D / 2 + 0.1, -D / 2 + 0.5, 0xe9e6dd);     // подушка
  f.spot(0, 0.52, 0.1, 'bed');
});

def('bed2', 1.6, 0.55, 2.05, { use: 0.5, side: true }, (f, r) => {
  const c = r.pick(WOODS), fab = r.pick(FABRICS), W = f.w, D = f.d;
  f.slab(-W / 2, W / 2, 0.12, 0.3, -D / 2, D / 2, c, TEX.planks);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(sx * (W / 2 - 0.04), 0.06, sz * (D / 2 - 0.04), 0.06, 0.12, 0.06, dark(c));
  f.slab(-W / 2, W / 2, 0.3, 1.0, -D / 2, -D / 2 + 0.05, c, TEX.planks);
  f.slab(-W / 2 + 0.03, W / 2 - 0.03, 0.3, 0.48, -D / 2 + 0.05, D / 2 - 0.02, 0xd8d4c6);
  f.slab(-W / 2 + 0.02, W / 2 - 0.02, 0.44, 0.52, -D / 2 + 0.8, D / 2 - 0.03, fab);
  for (const s of [-1, 1]) f.slab(s * 0.4 - 0.3, s * 0.4 + 0.3, 0.48, 0.58, -D / 2 + 0.1, -D / 2 + 0.5, 0xe9e6dd);
  f.spot(-0.3, 0.52, 0.2, 'bed'); f.spot(0.35, 0.52, 0.5, 'bed');
});

def('sofa', 2.0, 0.85, 0.9, { use: 0.45 }, (f, r) => {
  const c = r.pick(FABRICS), W = f.w, D = f.d;
  f.slab(-W / 2, W / 2, 0.08, 0.3, -D / 2, D / 2, dark(c, 0.8));
  f.softSlab(0, -W / 2 + 0.16, W / 2 - 0.16, 0.26, 0.44, -D / 2 + 0.2, D / 2, 0.06, c);        // сиденье
  f.softSlab(0, -W / 2, W / 2, 0.26, 0.85, -D / 2, -D / 2 + 0.22, 0.08, c);                    // спинка
  for (const s of [-1, 1]) f.softSlab(2, s > 0 ? W / 2 - 0.16 : -W / 2, s > 0 ? W / 2 : -W / 2 + 0.16, 0.26, 0.6, -D / 2 + 0.2, D / 2, 0.07, dark(c, 0.9));
  f.slab(-0.01, 0.01, 0.44, 0.445, -D / 2 + 0.22, D / 2, dark(c, 0.6));                       // шов между подушками
  f.spot(-0.5, 0.445, 0.15, 'sofa'); f.spot(0.45, 0.445, 0.2, 'sofa');
});

def('armchair', 0.85, 0.85, 0.85, { use: 0.4 }, (f, r) => {
  const c = r.pick(FABRICS), W = f.w, D = f.d;
  f.slab(-W / 2, W / 2, 0.08, 0.3, -D / 2, D / 2, dark(c, 0.8));
  f.softSlab(0, -W / 2 + 0.14, W / 2 - 0.14, 0.26, 0.44, -D / 2 + 0.2, D / 2, 0.06, c);
  f.softSlab(0, -W / 2, W / 2, 0.26, 0.85, -D / 2, -D / 2 + 0.2, 0.08, c);
  for (const s of [-1, 1]) f.softSlab(2, s > 0 ? W / 2 - 0.14 : -W / 2, s > 0 ? W / 2 : -W / 2 + 0.14, 0.26, 0.58, -D / 2 + 0.2, D / 2, 0.06, dark(c, 0.9));
  f.spot(0, 0.445, 0.15, 'sofa');
});

def('coffee', 1.0, 0.42, 0.55, { use: 0.3 }, (f, r) => {
  const c = r.pick(WOODS), W = f.w, D = f.d;
  f.slab(-W / 2, W / 2, 0.38, 0.42, -D / 2, D / 2, c, TEX.planks);
  f.slab(-W / 2 + 0.05, W / 2 - 0.05, 0.14, 0.16, -D / 2 + 0.05, D / 2 - 0.05, c, TEX.planks);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.cyl(1, sx * (W / 2 - 0.05), 0.19, sz * (D / 2 - 0.05), 0.05, 0.38, 0.05, dark(c), 0, { caps: 0 });
  f.row(-0.35, 0.35, 0.42, 0, 2, 'table'); f.spot(0, 0.16, 0, 'table');
});

def('table', 1.2, 0.75, 0.8, { use: 0.35 }, (f, r) => {
  const c = r.pick(WOODS), W = f.w, D = f.d;
  f.slab(-W / 2, W / 2, 0.71, 0.75, -D / 2, D / 2, c, TEX.planks);
  f.slab(-W / 2 + 0.06, W / 2 - 0.06, 0.63, 0.71, -D / 2 + 0.06, D / 2 - 0.06, dark(c));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.cyl(1, sx * (W / 2 - 0.06), 0.355, sz * (D / 2 - 0.06), 0.065, 0.71, 0.065, dark(c), 0, { caps: 0 });
  f.row(-0.4, 0.4, 0.75, 0, 3, 'table');
});

def('ktable', 0.8, 0.75, 0.8, { use: 0.35 }, (f, r) => {
  const c = r.pick(WHITES), W = f.w, D = f.d;
  f.slab(-W / 2, W / 2, 0.71, 0.75, -D / 2, D / 2, c);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.cyl(1, sx * (W / 2 - 0.05), 0.355, sz * (D / 2 - 0.05), 0.04, 0.71, 0.04, STEEL, TEX.metal, { caps: 0 });
  f.row(-0.25, 0.25, 0.75, 0, 2, 'ktable');
});

def('chair', 0.42, 0.9, 0.42, {}, (f, r) => {
  const c = r.pick(WOODS), W = f.w, D = f.d;
  f.slab(-W / 2, W / 2, 0.43, 0.46, -D / 2, D / 2, c, TEX.planks);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.cyl(1, sx * (W / 2 - 0.025), 0.215, sz * (D / 2 - 0.025), 0.04, 0.43, 0.04, dark(c), 0, { caps: 0 });
  for (const sx of [-1, 1]) f.box(sx * (W / 2 - 0.025), 0.68, -D / 2 + 0.025, 0.04, 0.44, 0.04, dark(c));
  f.slab(-W / 2, W / 2, 0.7, 0.9, -D / 2, -D / 2 + 0.03, c, TEX.planks);
});

def('stool', 0.36, 0.45, 0.36, {}, (f, r) => {
  const c = r.pick(WOODS), W = f.w;
  f.slab(-W / 2, W / 2, 0.42, 0.45, -W / 2, W / 2, c, TEX.planks);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.cyl(1, sx * (W / 2 - 0.03), 0.21, sz * (W / 2 - 0.03), 0.04, 0.42, 0.04, dark(c), 0, { caps: 0 });
});

def('nightstand', 0.45, 0.52, 0.4, { use: 0.6 }, (f, r) => {
  const c = r.pick(WOODS);
  f.carcass(-0.225, 0.225, 0.04, 0.52, c, { shelves: [0.28] });
  f.drawer(0, 0.16, 0.41, 0.22, 0.34, dark(c, 0.92), { tag: 'night' });
  f.drawer(0, 0.395, 0.41, 0.2, 0.34, dark(c, 0.92), { tag: 'night' });
  f.spot(0, 0.52, 0, 'nighttop');
});

def('dresser', 0.9, 0.86, 0.45, { use: 0.65 }, (f, r) => {
  const c = r.pick(WOODS);
  f.carcass(-0.45, 0.45, 0.05, 0.86, c, { shelves: [0.25, 0.45, 0.65] });
  for (let i = 0; i < 4; i++) f.drawer(0, 0.16 + i * 0.2, 0.86, 0.19, 0.38, dark(c, 0.93), { tag: 'dresser' });
  f.row(-0.3, 0.3, 0.86, 0, 2, 'top');
});

def('wardrobe', 1.2, 2.0, 0.6, { use: 0.7 }, (f, r) => {
  const c = r.pick(WOODS);
  f.carcass(-0.6, 0.6, 0.06, 2.0, c, { shelves: [1.72] });
  f.slab(-0.56, 0.56, 1.62, 1.645, -0.01, 0.015, STEEL);                                      // штанга
  const n = 4 + r.int(5);
  for (let i = 0; i < n; i++) {                                                               // одежда на вешалках
    const x = -0.48 + (i / Math.max(1, n - 1)) * 0.96 + r.range(-0.02, 0.02), len = r.range(0.6, 1.1);
    f.box(x, 1.6 - len / 2, 0, 0.035, len, r.range(0.36, 0.46), r.pick(CLOTHES));
  }
  const a = f.door(-0.3, 1.03, 0.598, 1.93, 'l', dark(c, 0.95), { hl: 0.16 });
  const b = f.door(0.3, 1.03, 0.598, 1.93, 'r', dark(c, 0.95), { hl: 0.16 });
  f.row(-0.45, 0.45, 0.08, 0.05, 3, 'wardrobe', [a, b]);
  f.row(-0.4, 0.4, 1.73, 0.05, 2, 'wardtop', [a, b]);
});

def('bookshelf', 0.9, 1.9, 0.3, { use: 0.45 }, (f, r) => {
  const c = r.pick(WOODS), ys = [0.42, 0.8, 1.18, 1.56];
  f.carcass(-0.45, 0.45, 0.04, 1.9, c, { shelves: ys });
  for (const y0 of [0.06, ...ys.map((y) => y + 0.01)]) {
    let x = -0.42;
    const stop = r.range(-0.1, 0.42);
    while (x < stop) {                                                                        // книги
      const t = r.range(0.025, 0.05), h = r.range(0.2, 0.3);
      f.box(x + t / 2, y0 + h / 2, -0.02, t - 0.003, h, 0.2, r.pick(BOOKS));
      x += t;
    }
    if (stop < 0.2) f.spot(Math.min(0.32, stop + 0.14), y0, 0.02, 'shelf');
  }
});

def('tvstand', 1.2, 0.5, 0.42, { use: 0.6 }, (f, r) => {
  const c = r.pick(WOODS);
  f.carcass(-0.6, 0.6, 0.05, 0.5, c, { shelves: [] });
  f.slab(-0.01, 0.01, 0.07, 0.48, -0.19, 0.18, c, TEX.planks);
  const a = f.door(-0.3, 0.275, 0.588, 0.41, 'l', dark(c, 0.93));
  const b = f.door(0.3, 0.275, 0.588, 0.41, 'r', dark(c, 0.93));
  f.spot(-0.3, 0.07, 0, 'tv', -1, [a]); f.spot(0.3, 0.07, 0, 'tv', -1, [b]);
  // телевизор
  f.box(0, 0.53, -0.02, 0.36, 0.05, 0.22, DARK);
  f.box(0, 0.86, -0.04, 0.95, 0.6, 0.07, 0x1c1d20);
  f.box(0, 0.86, -0.003, 0.88, 0.53, 0.004, 0x27313a);
  f.spot(0.48, 0.5, 0.08, 'top');
});

def('desk', 1.25, 0.75, 0.62, { use: 0.7 }, (f, r) => {
  const c = r.pick(WOODS), W = f.w, D = f.d;
  f.slab(-W / 2, W / 2, 0.71, 0.75, -D / 2, D / 2, c, TEX.planks);
  f.slab(-W / 2, -W / 2 + 0.03, 0, 0.71, -D / 2, D / 2, dark(c), TEX.planks);
  f.slab(-W / 2 + 0.03, W / 2 - 0.42, 0.25, 0.71, -D / 2, -D / 2 + 0.02, dark(c), TEX.planks);
  f.carcass(W / 2 - 0.42, W / 2, 0.02, 0.71, c, { shelves: [0.25, 0.48] });                   // тумба с ящиками
  for (let i = 0; i < 3; i++) f.drawer(W / 2 - 0.21, 0.135 + i * 0.23, 0.38, 0.22, 0.5, dark(c, 0.93), { tag: 'desk' });
  // компьютер
  f.box(-0.2, 0.77, -0.12, 0.22, 0.03, 0.18, DARK); f.box(-0.2, 0.84, -0.14, 0.04, 0.12, 0.04, DARK);
  f.box(-0.2, 1.05, -0.14, 0.52, 0.34, 0.04, 0x1c1d20); f.box(-0.2, 1.05, -0.118, 0.47, 0.29, 0.004, 0x25303a);
  f.box(-0.2, 0.762, 0.12, 0.42, 0.022, 0.14, 0x3a3d42);
  f.spot(0.35, 0.75, 0, 'desktop');
});

def('carpet', 2.0, 0.02, 1.4, { solid: false, flat: true }, (f, r) => {
  const c = r.pick([0x7a4a40, 0x54627a, 0x6d6a4f, 0x7b6f8a, 0x8a7355]), W = f.w, D = f.d;
  f.slab(-W / 2, W / 2, 0.002, 0.014, -D / 2, D / 2, c);
  f.slab(-W / 2 + 0.15, W / 2 - 0.15, 0.014, 0.018, -D / 2 + 0.15, D / 2 - 0.15, dark(c, 0.8));
  f.slab(-W / 2 + 0.3, W / 2 - 0.3, 0.018, 0.021, -D / 2 + 0.3, D / 2 - 0.3, c);
});

def('plant', 0.4, 1.2, 0.4, {}, (f, r) => {
  f.cyl(1, 0, 0.15, 0, 0.22, 0.3, 0.22, r.pick([0xa6573f, 0xd8d4c6, 0x6f7f95]), 0, { taper: 1.36, k: 3 });
  f.cyl(1, 0, 0.3, 0, 0.26, 0.012, 0.26, 0x4a3a2a, TEX.dirt, { k: 3 });
  if (r.chance(0.55)) {                                                                       // разрослось
    const g = r.pick([0x4f7d3f, 0x3f6a38, 0x5c8a45]);
    f.box(0, 0.6, 0, 0.04, 0.6, 0.04, 0x5a4a30);
    f.ball(0, 0.85, 0, 0.5, 0.42, 0.5, g, TEX.leaves, { rough: 0.14 }); f.ball(0.1, 1.1, -0.05, 0.36, 0.3, 0.36, dark(g, 1.15), TEX.leaves, { rough: 0.14 });
    f.ball(-0.18, 0.62, 0.12, 0.26, 0.2, 0.26, dark(g, 0.9), TEX.leaves, { rough: 0.14 });
  } else {                                                                                    // засохло
    f.box(0, 0.5, 0, 0.025, 0.4, 0.025, 0x6b5a40); f.box(0.07, 0.6, 0.02, 0.16, 0.02, 0.02, 0x6b5a40); f.box(-0.05, 0.5, -0.04, 0.02, 0.02, 0.14, 0x6b5a40);
  }
});

def('lamp', 0.36, 1.6, 0.36, {}, (f, r) => {
  f.cyl(1, 0, 0.015, 0, 0.3, 0.03, 0.3, DARK, 0, { k: 3 }); f.cyl(1, 0, 0.7, 0, 0.03, 1.36, 0.03, STEEL, 0, { caps: 0 });
  f.cyl(1, 0, 1.46, 0, 0.36, 0.28, 0.36, r.pick([0xd9c9a0, 0xc9b08a, 0xa9b4a0]), 0, { k: 3, taper: 0.62 });
});

// --- на стену (y — от пола, задняя стенка на стене)

def('picture', 0.7, 0.5, 0.04, { wall: true, solid: false, y: 1.35 }, (f, r) => {
  f.box(0, 0.25, 0, 0.7, 0.5, 0.03, r.pick(WOODS));
  f.box(0, 0.25, 0.016, 0.62, 0.42, 0.004, r.pick([0x7f93a8, 0x9a8a6a, 0x5f7a5c, 0xb08a70, 0x4a5a6a]));
  f.box(r.range(-0.15, 0.15), 0.2, 0.019, 0.2, 0.16, 0.002, r.pick([0xd9c9a0, 0x3f4a55, 0x8a4a40]));
});

def('mirror', 0.5, 0.9, 0.04, { wall: true, solid: false, y: 0.9 }, (f, r) => {
  f.box(0, 0.45, 0, 0.5, 0.9, 0.025, r.pick(WOODS)); f.box(0, 0.45, 0.014, 0.44, 0.84, 0.004, 0x9fb4bd);
});

def('wallshelf', 0.8, 0.04, 0.22, { wall: true, solid: false, y: 1.45 }, (f, r) => {
  const c = r.pick(WOODS);
  f.slab(-0.4, 0.4, 0, 0.03, -0.11, 0.11, c, TEX.planks);
  for (const s of [-1, 1]) f.box(s * 0.3, -0.07, -0.08, 0.02, 0.14, 0.04, DARK);
  f.row(-0.3, 0.3, 0.03, 0, 3, 'shelf');
});

def('coatrack', 0.9, 0.5, 0.2, { wall: true, solid: false, y: 1.25 }, (f, r) => {
  f.box(0, 0.4, -0.085, 0.9, 0.1, 0.03, r.pick(WOODS), TEX.planks);
  for (let i = 0; i < 4; i++) f.box(-0.33 + i * 0.22, 0.38, -0.05, 0.02, 0.02, 0.07, STEEL);
  const n = r.int(4);
  for (let i = 0; i < n; i++) f.box(-0.33 + r.int(4) * 0.22, 0.0, -0.02, 0.2, 0.75, 0.1, r.pick(CLOTHES));   // пальто
});

def('keyrack', 0.3, 0.2, 0.06, { wall: true, solid: false, y: 1.4 }, (f, r) => {
  f.box(0, 0.1, -0.02, 0.3, 0.14, 0.02, r.pick(WOODS), TEX.planks);
  for (let i = 0; i < 3; i++) f.box(-0.1 + i * 0.1, 0.07, 0, 0.012, 0.012, 0.03, STEEL);
  f.spot(0, 0.03, 0.012, 'keyhook');
});

def('curtain', 0.5, 2.3, 0.1, { wall: true, solid: false, y: 0.15 }, (f, r) => {
  const c = r.pick(FABRICS);
  f.box(0, 1.15, 0, 0.42, 2.3, 0.05, c); f.box(-0.1, 1.15, 0.02, 0.06, 2.3, 0.04, dark(c, 0.85)); f.box(0.12, 1.15, 0.02, 0.05, 2.3, 0.04, dark(c, 0.88));
});

def('radiator', 1.0, 0.6, 0.12, { wall: true, solid: false, y: 0.12 }, (f) => {
  for (let i = 0; i < 8; i++) f.box(-0.42 + i * 0.12, 0.3, 0, 0.09, 0.56, 0.09, 0xd9d6cc);
  f.box(0, 0.05, 0, 1.0, 0.03, 0.03, 0xbdbab0); f.box(0, 0.55, 0, 1.0, 0.03, 0.03, 0xbdbab0);
});

// --- кухня

def('kbase', 0.6, 0.88, 0.6, { use: 0.65 }, (f, r, o) => {
  const c = o.c ?? r.pick(WHITES);
  f.carcass(-0.3, 0.3, 0.1, 0.84, c, { shelves: o.drawers ? [0.36, 0.6] : [0.48], tex: 0 });
  f.slab(-0.3, 0.3, 0, 0.1, -0.3, 0.24, DARK);                                                // цоколь
  f.slab(-0.3, 0.3, 0.84, 0.88, -0.3, 0.31, 0x4a4d52, TEX.concrete);                          // столешница
  if (o.drawers) {
    f.drawer(0, 0.23, 0.57, 0.24, 0.5, c, { tag: 'kdrawer' });
    f.drawer(0, 0.48, 0.57, 0.22, 0.5, c, { tag: 'kdrawer' });
    f.drawer(0, 0.72, 0.57, 0.2, 0.5, c, { tag: 'kcutlery' });
  } else {
    const a = f.door(0, 0.47, 0.57, 0.72, r.chance(0.5) ? 'l' : 'r', c, { hy: 0.26 });
    f.row(-0.18, 0.18, 0.13, 0, 2, 'kbase', [a]); f.spot(0, 0.5, -0.02, 'kbase', -1, [a]);
  }
  if (r.chance(0.5)) f.spot(r.range(-0.15, 0.15), 0.88, 0, 'ktop');
});

def('ksink', 0.8, 0.88, 0.6, { use: 0.65 }, (f, r, o) => {
  const c = o.c ?? r.pick(WHITES);
  f.carcass(-0.4, 0.4, 0.1, 0.84, c, { tex: 0 });
  f.slab(-0.4, 0.4, 0, 0.1, -0.3, 0.24, DARK);
  f.slab(-0.4, 0.4, 0.84, 0.88, -0.3, 0.31, 0x4a4d52, TEX.concrete);
  f.slab(-0.28, 0.2, 0.845, 0.885, -0.2, 0.2, CHROME, TEX.metal);                             // мойка
  f.slab(-0.24, 0.16, 0.86, 0.89, -0.16, 0.16, 0x6a7078);
  f.box(-0.04, 0.99, -0.24, 0.03, 0.2, 0.03, CHROME); f.box(-0.04, 1.08, -0.16, 0.03, 0.03, 0.18, CHROME);   // кран
  f.box(0, 0.4, -0.2, 0.05, 0.6, 0.05, 0x9a9da0);                                             // труба
  const a = f.door(-0.2, 0.47, 0.385, 0.72, 'l', c, { hy: 0.26 });
  const b = f.door(0.2, 0.47, 0.385, 0.72, 'r', c, { hy: 0.26 });
  f.spot(-0.22, 0.13, 0.06, 'ksink', -1, [a, b]); f.spot(0.22, 0.13, 0.06, 'ksink', -1, [a, b]);
});

def('stove', 0.6, 0.9, 0.6, { use: 0.7 }, (f) => {
  const c = 0xdedbd2;
  f.slab(-0.3, -0.28, 0.04, 0.86, -0.3, 0.29, c).slab(0.28, 0.3, 0.04, 0.86, -0.3, 0.29, c);
  f.slab(-0.28, 0.28, 0.04, 0.86, -0.3, -0.28, c).slab(-0.28, 0.28, 0.04, 0.14, -0.28, 0.29, c);
  f.slab(-0.3, 0.3, 0.86, 0.9, -0.3, 0.3, 0x2a2d33, TEX.metal);
  f.slab(-0.28, 0.28, 0.72, 0.86, -0.28, 0.3, c);                                             // панель ручек
  for (let i = 0; i < 4; i++) f.box(-0.2 + i * 0.13, 0.79, 0.31, 0.04, 0.04, 0.025, DARK);
  for (const [x, z] of [[-0.14, -0.13], [0.14, -0.13], [-0.14, 0.13], [0.14, 0.13]]) f.box(x, 0.905, z, 0.16, 0.012, 0.16, 0x16171a);
  f.slab(-0.27, 0.27, 0.4, 0.41, -0.26, 0.26, STEEL);                                         // противень
  const a = f.flap(0, 0.43, 0.555, 0.57, 0x2f3238, { zf: 0.29, extra: [[0, 0.02, 0.011, 0.38, 0.3, 0.003, 0x14181c]] });
  f.spot(0, 0.41, 0, 'oven', -1, [a]);
});

def('fridge', 0.62, 1.8, 0.66, { use: 0.75 }, (f, r) => {
  const c = r.pick(WHITES), W = 0.62;
  f.slab(-W / 2, -W / 2 + 0.035, 0.04, 1.8, -0.33, 0.29, c).slab(W / 2 - 0.035, W / 2, 0.04, 1.8, -0.33, 0.29, c);
  f.slab(-W / 2, W / 2, 0.04, 1.8, -0.33, -0.3, c).slab(-W / 2, W / 2, 1.76, 1.8, -0.3, 0.29, c).slab(-W / 2, W / 2, 0.04, 0.1, -0.3, 0.29, c);
  f.slab(-W / 2 + 0.035, W / 2 - 0.035, 1.24, 1.28, -0.3, 0.29, c);                           // между камерами
  for (const y of [0.45, 0.78]) f.slab(-W / 2 + 0.035, W / 2 - 0.035, y, y + 0.012, -0.3, 0.24, 0xb9c4c9);
  const side = r.chance(0.5) ? 'l' : 'r';
  const a = f.door(0, 0.67, W - 0.01, 1.14, side, c, { zf: 0.29, th: 0.04, hy: 0.35, hl: 0.3, snd: 'metal', max: 1.8 });
  const b = f.door(0, 1.52, W - 0.01, 0.48, side, c, { zf: 0.29, th: 0.04, hy: -0.12, hl: 0.16, snd: 'metal', max: 1.8 });
  f.row(-0.18, 0.18, 0.1, -0.04, 2, 'fridge', [a]); f.row(-0.18, 0.18, 0.462, -0.04, 2, 'fridge', [a]); f.row(-0.18, 0.18, 0.792, -0.04, 2, 'fridge', [a]);
  f.spot(0, 1.28, -0.04, 'freezer', -1, [b]);
  f.spot(0, 1.8, 0, 'top');
});

def('kwall', 0.6, 0.6, 0.32, { wall: true, solid: false, y: 1.45, use: 0.5 }, (f, r, o) => {
  const c = o.c ?? r.pick(WHITES);
  f.carcass(-0.3, 0.3, 0, 0.6, c, { shelves: [0.3], tex: 0 });
  const a = f.door(0, 0.3, 0.57, 0.575, r.chance(0.5) ? 'l' : 'r', c, { hy: -0.2 });
  f.spot(-0.1, 0.02, 0, 'kwall', -1, [a]); f.spot(0.08, 0.31, 0, 'kwall', -1, [a]);
});

// --- ванная

def('bathtub', 1.6, 0.58, 0.72, { use: 0.4 }, (f) => {
  const c = 0xe6e4dc, W = 1.6, D = 0.72;
  f.slab(-W / 2, W / 2, 0, 0.14, -D / 2, D / 2, c);
  f.slab(-W / 2, -W / 2 + 0.07, 0.14, 0.58, -D / 2, D / 2, c).slab(W / 2 - 0.07, W / 2, 0.14, 0.58, -D / 2, D / 2, c);
  f.slab(-W / 2 + 0.07, W / 2 - 0.07, 0.14, 0.58, -D / 2, -D / 2 + 0.07, c).slab(-W / 2 + 0.07, W / 2 - 0.07, 0.14, 0.58, D / 2 - 0.07, D / 2, c);
  f.slab(-W / 2 + 0.07, W / 2 - 0.07, 0.14, 0.17, -D / 2 + 0.07, D / 2 - 0.07, 0xb9b6ac);
  f.cyl(1, -W / 2 + 0.12, 0.72, -D / 2 + 0.06, 0.03, 0.28, 0.03, CHROME); f.cyl(2, -W / 2 + 0.12, 0.84, -D / 2 + 0.16, 0.03, 0.03, 0.2, CHROME);
  f.spot(0.3, 0.17, 0, 'tub');
});

def('basin', 0.6, 0.86, 0.46, { use: 0.6 }, (f, r) => {
  const c = r.pick(WHITES);
  f.carcass(-0.3, 0.3, 0.08, 0.78, c, { tex: 0 });
  f.slab(-0.31, 0.31, 0.78, 0.86, -0.23, 0.24, 0xe9e7df);
  f.slab(-0.2, 0.2, 0.8, 0.865, -0.13, 0.16, 0xa9aba6);
  f.cyl(1, 0, 0.94, -0.17, 0.03, 0.14, 0.03, CHROME); f.cyl(2, 0, 1.0, -0.11, 0.03, 0.03, 0.14, CHROME);
  const a = f.door(-0.15, 0.43, 0.285, 0.68, 'l', c, { hy: 0.2 });
  const b = f.door(0.15, 0.43, 0.285, 0.68, 'r', c, { hy: 0.2 });
  f.spot(-0.14, 0.1, 0.02, 'bath', -1, [a, b]); f.spot(0.14, 0.1, 0.02, 'bath', -1, [a, b]);
});

def('toilet', 0.42, 0.8, 0.68, { use: 0.4 }, (f) => {
  const c = 0xe9e7df;
  f.soft(1, 0, 0.2, 0.1, 0.26, 0.4, 0.36, 0.12, c, 0, { k: 3, taper: 1.3 }); f.soft(1, 0, 0.42, 0.08, 0.4, 0.05, 0.5, 0.19, 0xdcdad2, 0, { k: 3 });
  f.box(0, 0.6, -0.25, 0.4, 0.42, 0.18, c); f.box(0, 0.82, -0.25, 0.42, 0.03, 0.2, 0xdcdad2);
  f.box(0.1, 0.845, -0.25, 0.05, 0.02, 0.05, CHROME);
});

def('medcab', 0.5, 0.6, 0.15, { wall: true, solid: false, y: 1.25, use: 0.5 }, (f) => {
  const c = 0xe2e0d8;
  f.carcass(-0.25, 0.25, 0, 0.6, c, { shelves: [0.3], tex: 0, t: 0.015 });
  const a = f.door(0, 0.3, 0.47, 0.575, 'l', 0x9fb4bd, { hy: -0.18, hl: 0.06, snd: 'metal' });
  f.spot(-0.1, 0.017, 0, 'medic', -1, [a]); f.spot(0.1, 0.31, 0, 'medic', -1, [a]); f.spot(-0.08, 0.31, 0, 'medic', -1, [a]);
});

def('washer', 0.6, 0.86, 0.58, { use: 0.6 }, (f) => {
  const c = 0xe4e2da;
  f.slab(-0.3, -0.27, 0, 0.86, -0.29, 0.27, c).slab(0.27, 0.3, 0, 0.86, -0.29, 0.27, c);
  f.slab(-0.27, 0.27, 0, 0.86, -0.29, -0.26, c).slab(-0.27, 0.27, 0.82, 0.86, -0.26, 0.27, c).slab(-0.27, 0.27, 0, 0.14, -0.26, 0.27, c);
  f.slab(-0.27, 0.27, 0.68, 0.82, -0.26, 0.28, c);                                            // панель
  f.box(0.16, 0.75, 0.285, 0.08, 0.08, 0.02, DARK); f.box(-0.12, 0.75, 0.284, 0.2, 0.05, 0.012, 0x3a4a55);
  f.cyl(2, 0, 0.41, 0, 0.44, 0.44, 0.4, 0x6a7078, TEX.metal, { k: 3 });                        // барабан
  const a = f.door(0, 0.41, 0.5, 0.5, 'l', 0xcfd3d6, { zf: 0.27, th: 0.03, hl: 0.08, snd: 'metal', max: 1.7, extra: [[0, 0, 0.016, 0.3, 0.3, 0.004, 0x27313a]] });
  f.spot(0, 0.22, 0.02, 'washer', -1, [a]);
  f.spot(-0.1, 0.86, 0, 'bathtop');
});

// --- прихожая

def('shoerack', 0.8, 0.5, 0.32, { use: 0.45 }, (f, r) => {
  const c = r.pick(WOODS);
  f.carcass(-0.4, 0.4, 0.02, 0.5, c, { shelves: [0.26] });
  const n = 1 + r.int(4);
  for (let i = 0; i < n; i++) { const x = -0.28 + r.int(4) * 0.19, y = r.chance(0.5) ? 0.04 : 0.27; f.box(x, y + 0.045, 0.02, 0.09, 0.09, 0.24, r.pick([0x2a2d33, 0x6b4630, 0x8c8f93, 0x4a3a2a])); }
  f.spot(0.3, 0.04, 0.02, 'shoe'); f.spot(0, 0.5, 0, 'halltop');
});

def('hallcab', 0.8, 0.9, 0.36, { use: 0.6 }, (f, r) => {
  const c = r.pick(WOODS);
  f.carcass(-0.4, 0.4, 0.05, 0.9, c, { shelves: [0.68] });
  f.drawer(0, 0.79, 0.76, 0.19, 0.3, dark(c, 0.93), { tag: 'hall' });
  const a = f.door(-0.19, 0.365, 0.378, 0.6, 'l', dark(c, 0.93));
  const b = f.door(0.19, 0.365, 0.378, 0.6, 'r', dark(c, 0.93));
  f.row(-0.2, 0.2, 0.07, 0, 2, 'hallcab', [a, b]);
  f.spot(0.1, 0.9, 0, 'halltop');
});

// --- балкон, кладовка

def('crate', 0.55, 0.42, 0.42, { use: 0.5 }, (f, r, o) => {
  const c = r.pick([0x8a6a3a, 0x7d5a33, 0x9c8a6e]), W = 0.55, D = 0.42;
  f.slab(-W / 2, W / 2, 0, 0.03, -D / 2, D / 2, c, TEX.planks);
  f.slab(-W / 2, -W / 2 + 0.025, 0.03, 0.4, -D / 2, D / 2, c, TEX.planks).slab(W / 2 - 0.025, W / 2, 0.03, 0.4, -D / 2, D / 2, c, TEX.planks);
  f.slab(-W / 2 + 0.025, W / 2 - 0.025, 0.03, 0.4, -D / 2, -D / 2 + 0.025, c, TEX.planks).slab(-W / 2 + 0.025, W / 2 - 0.025, 0.03, 0.4, D / 2 - 0.025, D / 2, c, TEX.planks);
  const a = f.lid(0, 0.4, W, D, dark(c, 0.9));
  f.row(-0.15, 0.15, 0.035, 0, 2, o.tag || 'crate', [a]);
});

def('junk', 0.8, 0.6, 0.5, {}, (f, r) => {
  f.box(-0.18, 0.12, 0, 0.36, 0.24, 0.36, 0x26282c);                                          // покрышка
  f.box(0.2, 0.15, -0.05, 0.3, 0.3, 0.34, 0xb89a6a); f.box(0.22, 0.4, -0.03, 0.26, 0.2, 0.3, 0xa88a5a);   // коробки
  f.box(-0.15, 0.3, -0.18, 0.04, 0.12, 0.04, 0x8a5a3c, TEX.rust);
  f.spot(-0.18, 0.24, 0, 'junk'); f.spot(0.22, 0.5, -0.03, 'junk');
});

def('boxes', 0.6, 0.7, 0.45, {}, (f, r) => {
  const c = r.pick([0xb89a6a, 0xa88a5a, 0x9c8a6e]);
  f.box(0, 0.17, 0, 0.56, 0.34, 0.42, c); f.box(-0.06, 0.5, 0.01, 0.42, 0.3, 0.36, dark(c, 0.92));
  f.box(0, 0.345, 0, 0.06, 0.012, 0.42, 0xcfc8b0);
  f.spot(0.2, 0.34, 0.05, 'junk'); f.spot(-0.06, 0.65, 0, 'junk');
});

// --- подъезд

def('mailbox', 0.3, 0.2, 0.12, { wall: true, solid: false, y: 1.1, use: 0.4 }, (f) => {
  const c = 0x4f6b7a;
  f.carcass(-0.15, 0.15, 0, 0.2, c, { tex: TEX.metal, t: 0.012 });
  const a = f.door(0, 0.1, 0.276, 0.176, 'l', dark(c, 1.1), { hl: 0.04, snd: 'metal', th: 0.012 });
  f.spot(0, 0.013, 0, 'mail', -1, [a]);
});

def('mat', 0.7, 0.03, 0.45, { solid: false, flat: true }, (f, r) => {
  const c = r.pick([0x5a4a3a, 0x4a5340, 0x6a4a40, 0x3f4550]);
  // загнутый угол — метка: коврик, который можно сдвинуть, виден по нему
  const boxes = [[0, 0.012, 0, 0.7, 0.024, 0.45, c], [0, 0.026, 0, 0.56, 0.006, 0.32, dark(c, 0.75)], [0.27, 0.03, 0.185, 0.12, 0.012, 0.06, c]];
  const a = f.part({ kind: 'slide', o: [0, 0, 0], axis: [0, 0, 1], max: 0.4, boxes, handle: [0, 0.03, 0.2], closed: 99, snd: 'cloth', hb: 2 });
  f.spot(0, 0.002, -0.05, 'mat', -1, [a]);
});

// --- магазин

def('shopshelf', 1.2, 1.8, 0.45, { use: 0.5 }, (f, r, o) => {
  const c = 0xb9bec4, ys = [0.2, 0.6, 1.0, 1.4];
  f.slab(-0.6, -0.57, 0, 1.8, -0.225, 0.225, c, TEX.metal).slab(0.57, 0.6, 0, 1.8, -0.225, 0.225, c, TEX.metal);
  f.slab(-0.57, 0.57, 0, 1.8, -0.225, -0.21, dark(c, 0.9), TEX.metal);
  for (const y of ys) { f.slab(-0.57, 0.57, y - 0.02, y, -0.21, 0.225, c, TEX.metal); f.row(-0.45, 0.45, y, 0.03, 3, o.tag || 'shop_food'); }
});

def('counter', 1.6, 0.95, 0.6, { use: 0.6 }, (f, r) => {
  const c = r.pick(WOODS);
  f.carcass(-0.8, 0.8, 0.06, 0.91, c, { shelves: [0.5] });
  f.slab(-0.82, 0.82, 0.91, 0.95, -0.32, 0.32, 0x3a3d42, TEX.concrete);
  // лицо предмета (+z) — сторона продавца: полки под прилавком открыты к нему, к покупателю — глухая стенка
  f.row(-0.5, 0.5, 0.08, 0, 2, 'counter'); f.row(-0.5, 0.5, 0.51, 0, 2, 'counter');
});

def('register', 0.4, 0.14, 0.44, { wall: true, solid: false, y: 0.955, use: 0.5 }, (f) => {
  f.slab(-0.2, 0.2, 0, 0.012, -0.22, 0.2, 0x2f3238).slab(-0.2, -0.188, 0.012, 0.14, -0.22, 0.2, 0x2f3238).slab(0.188, 0.2, 0.012, 0.14, -0.22, 0.2, 0x2f3238);
  f.slab(-0.2, 0.2, 0.128, 0.14, -0.22, 0.2, 0x2f3238).slab(-0.188, 0.188, 0.012, 0.128, -0.22, -0.2, 0x2f3238);
  f.box(0, 0.2, -0.06, 0.34, 0.12, 0.26, 0x3a3d42); f.box(0, 0.28, 0.02, 0.28, 0.06, 0.08, 0x25303a);
  f.drawer(0, 0.07, 0.37, 0.11, 0.36, 0x45484e, { tag: 'cash', zf: 0.2, snd: 'metal', inner: 0x5a5d62, n: 2 });
});

def('rack', 1.4, 2.0, 0.5, { use: 0.5 }, (f, r, o) => {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(sx * 0.68, 1.0, sz * 0.23, 0.04, 2.0, 0.04, 0x4f5a66, TEX.metal);
  for (const y of [0.15, 0.75, 1.35]) {
    f.slab(-0.7, 0.7, y - 0.03, y, -0.25, 0.25, 0x8a6a3a, TEX.planks);
    const n = r.int(3);
    for (let i = 0; i < n; i++) { const x = -0.45 + r.int(3) * 0.45; f.box(x, y + 0.14, 0, 0.36, 0.28, 0.36, r.pick([0xb89a6a, 0xa88a5a])); }
    f.row(-0.5, 0.5, y, 0.14, 2, o.tag || 'storage');
  }
});

// --- здания с назначением

// Сейф: стальной ящик с толстой дверцей. Открывается кодом — записка с ним лежит в том же здании.
def('safe', 0.62, 0.95, 0.56, { use: 0.6 }, (f) => {
  const c = 0x3f4650, W = 0.62, D = 0.56;
  f.slab(-W / 2, -W / 2 + 0.05, 0, 0.95, -D / 2, D / 2, c, TEX.metal).slab(W / 2 - 0.05, W / 2, 0, 0.95, -D / 2, D / 2, c, TEX.metal);
  f.slab(-W / 2 + 0.05, W / 2 - 0.05, 0.9, 0.95, -D / 2, D / 2, c, TEX.metal).slab(-W / 2 + 0.05, W / 2 - 0.05, 0, 0.06, -D / 2, D / 2, c, TEX.metal);
  f.slab(-W / 2 + 0.05, W / 2 - 0.05, 0.06, 0.9, -D / 2, -D / 2 + 0.05, dark(c, 0.8), TEX.metal);
  f.slab(-W / 2 + 0.05, W / 2 - 0.05, 0.47, 0.49, -D / 2 + 0.05, D / 2 - 0.07, 0x5a626c, TEX.metal);
  const a = f.door(0, 0.48, 0.5, 0.82, 'l', 0x4a525c, { zf: D / 2 - 0.045, th: 0.045, hy: 0, hl: 0.14, max: 1.7, snd: 'metal', extra: [[0.08, 0.16, 0.03, 0.09, 0.09, 0.016, 0x1c1d20], [0.08, 0.16, 0.04, 0.05, 0.012, 0.012, 0xd9b23c]] });
  f.spot(-0.1, 0.065, 0, 'safe', -1, [a]); f.spot(0.1, 0.065, 0, 'safe', -1, [a]); f.spot(0, 0.495, -0.02, 'safe', -1, [a]); f.spot(-0.14, 0.495, 0.06, 'safe', -1, [a]); f.spot(0.14, 0.495, 0.06, 'safe', -1, [a]);
});

// Оружейная стойка: щит с гнёздами, оружие лежит на полке и стоит в гнёздах.
def('gunrack', 1.3, 1.5, 0.34, { use: 0.6 }, (f, r, o) => {
  const c = 0x5b4a3a, W = 1.3;
  f.slab(-W / 2, W / 2, 0, 1.5, -0.17, -0.14, dark(c, 0.85), TEX.planks);
  f.slab(-W / 2, -W / 2 + 0.03, 0, 1.5, -0.14, 0.17, c, TEX.planks).slab(W / 2 - 0.03, W / 2, 0, 1.5, -0.14, 0.17, c, TEX.planks);
  for (const y of [0.3, 0.9]) f.slab(-W / 2 + 0.03, W / 2 - 0.03, y - 0.03, y, -0.14, 0.17, c, TEX.planks);
  for (let i = 0; i < 4; i++) f.box(-0.45 + i * 0.3, 1.36, -0.06, 0.06, 0.05, 0.16, 0x3a3d42, TEX.metal);
  f.row(-0.42, 0.42, 0.3, 0.02, 2, o.tag || 'gunrack'); f.row(-0.42, 0.42, 0.9, 0.02, 2, o.tag || 'gunrack');
});

// Шкафчики раздевалки: три узких дверцы.
def('locker', 0.96, 1.8, 0.45, { use: 0.6 }, (f, r, o) => {
  const c = r.pick([0x6f7f8a, 0x5f6f62, 0x7a7060]);
  f.carcass(-0.48, 0.48, 0.06, 1.8, c, { tex: TEX.metal, shelves: [1.3], t: 0.015 });
  for (const s of [-1, 1]) f.slab(s * 0.16 - 0.006, s * 0.16 + 0.006, 0.075, 1.785, -0.21, 0.2, c, TEX.metal);
  for (let i = 0; i < 3; i++) {
    const x = -0.32 + i * 0.32, a = f.door(x, 0.93, 0.305, 1.7, i & 1 ? 'r' : 'l', dark(c, 1.08), { hy: 0.1, hl: 0.08, snd: 'metal', extra: [[0, 0.6, 0.012, 0.16, 0.05, 0.004, dark(c, 0.7)]] });
    f.spot(x, 0.078, 0.02, o.tag || 'locker', -1, [a]); f.spot(x, 1.31, 0.02, o.tag || 'locker', -1, [a]);
  }
});

// --- гараж и двор

def('workbench', 1.6, 0.92, 0.65, { use: 0.7 }, (f, r, o) => {
  const c = 0x7d5a33;
  f.slab(-0.8, 0.8, 0.86, 0.92, -0.325, 0.325, c, TEX.planks);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(sx * 0.74, 0.43, sz * 0.27, 0.07, 0.86, 0.07, 0x3f4a55, TEX.metal);
  f.slab(-0.72, 0.72, 0.18, 0.21, -0.28, 0.28, c, TEX.planks);
  f.carcass(0.2, 0.7, 0.5, 0.86, 0x4f5a66, { tex: TEX.metal, shelves: [0.68] });
  f.drawer(0.45, 0.59, 0.46, 0.16, 0.5, 0x5f6a76, { tag: o.tag || 'tools', snd: 'metal', inner: 0x4a525c });
  f.drawer(0.45, 0.77, 0.46, 0.16, 0.5, 0x5f6a76, { tag: o.tag || 'tools', snd: 'metal', inner: 0x4a525c });
  f.box(-0.5, 0.97, -0.1, 0.14, 0.1, 0.2, 0x3a4048, TEX.metal); f.box(-0.5, 1.05, -0.02, 0.1, 0.06, 0.06, 0x2a2d33);   // тиски
  f.row(-0.3, 0.1, 0.92, 0.05, 2, 'benchtop'); f.row(-0.5, 0.4, 0.21, 0, 2, 'storage');
});

// Шкаф серверной (стадия 6): стойка блоков с огоньками сверху, две открытые полки снизу за стеклянной дверцей.
def('server', 0.62, 2.0, 0.8, { use: 0.6 }, (f, r, o) => {
  const c = 0x23262d;
  f.carcass(-0.31, 0.31, 0.05, 2.0, c, { tex: TEX.metal, t: 0.02, shelves: [0.5, 0.98] });
  for (const s of [-1, 1]) f.box(s * 0.26, 0.025, 0, 0.06, 0.05, 0.7, DARK);
  for (let i = 0; i < 4; i++) {
    const y = 1.12 + i * 0.21;
    f.box(0, y, -0.02, 0.54, 0.15, 0.7, 0x2f3540, TEX.metal);
    for (let k = 0; k < 3; k++) f.box(-0.2 + k * 0.05, y + 0.03, 0.335, 0.018, 0.018, 0.006, r.pick([0x4fd96a, 0xd9b23c, 0x4f9dff, 0x4fd96a]));
  }
  const a = f.door(0, 1.025, 0.6, 1.93, 'l', 0x3a3f4a, { th: 0.02, snd: 'metal', hy: 0, hl: 0.3, extra: [[0, 0.2, 0.012, 0.46, 1.2, 0.004, 0x25303a]] });
  f.row(-0.2, 0.2, 0.08, 0.05, 2, o.tag || 'server', [a]); f.row(-0.2, 0.2, 0.51, 0.05, 2, o.tag || 'server', [a]);
});

def('toolcab', 0.7, 1.0, 0.45, { use: 0.65 }, (f, r, o) => {
  const c = 0xa33a30;
  f.carcass(-0.35, 0.35, 0.08, 1.0, c, { tex: TEX.metal, shelves: [0.31, 0.54, 0.77] });
  for (const s of [-1, 1]) f.box(s * 0.28, 0.04, 0, 0.06, 0.08, 0.3, DARK);
  for (let i = 0; i < 4; i++) f.drawer(0, 0.2 + i * 0.23, 0.66, 0.21, 0.38, dark(c, 1.1), { tag: o.tag || 'tools', snd: 'metal', inner: 0x4a525c });
});

def('bin', 0.6, 1.0, 0.7, { use: 0.4 }, (f) => {
  const c = 0x3f5a48;
  f.slab(-0.3, 0.3, 0.1, 0.13, -0.35, 0.35, c, TEX.metal);
  f.slab(-0.3, -0.28, 0.13, 0.95, -0.35, 0.35, c, TEX.metal).slab(0.28, 0.3, 0.13, 0.95, -0.35, 0.35, c, TEX.metal);
  f.slab(-0.28, 0.28, 0.13, 0.95, -0.35, -0.33, c, TEX.metal).slab(-0.28, 0.28, 0.13, 0.95, 0.33, 0.35, c, TEX.metal);
  for (const s of [-1, 1]) f.cyl(0, s * 0.24, 0.05, 0.28, 0.06, 0.1, 0.1, DARK);
  const a = f.lid(0, 0.95, 0.62, 0.72, dark(c, 1.15), { zb: -0.36, snd: 'metal', max: 1.5 });
  f.spot(-0.1, 0.13, 0, 'trash', -1, [a]); f.spot(0.12, 0.13, 0.1, 'trash', -1, [a]);
});

def('bench', 1.6, 0.85, 0.5, {}, (f) => {
  const c = 0x7d6a45;
  for (const s of [-1, 1]) { f.box(s * 0.65, 0.21, 0, 0.07, 0.42, 0.42, 0x3a4048, TEX.metal); f.box(s * 0.65, 0.62, -0.2, 0.07, 0.42, 0.05, 0x3a4048, TEX.metal); }
  for (let i = 0; i < 3; i++) f.box(0, 0.44, -0.14 + i * 0.14, 1.6, 0.035, 0.11, c, TEX.planks);
  for (let i = 0; i < 2; i++) f.box(0, 0.6 + i * 0.16, -0.21, 1.6, 0.11, 0.03, c, TEX.planks);
  f.spot(0.4, 0.46, 0, 'bench');
});

// Машина: сгнившая, без стёкол. Багажник — крышка на задней петле (лицо предмета, +z, — корма); бардачок — через
// проём передней двери справа, которой нет.
def('car', 1.75, 1.42, 4.2, { use: 0.6, outdoor: true }, (f, r) => {
  const c = r.pick([0x7a3a30, 0x3f5a6a, 0x8c8f8a, 0x4f6a4a, 0x8a7a4a, 0x2f3238, 0xb9b6a8]), ru = 0x6b4a34, W = 1.75;
  const tyre = 0x1c1d20;
  // днище, пороги, колёса
  f.slab(-W / 2 + 0.05, W / 2 - 0.05, 0.22, 0.3, -2.05, 2.05, 0x2a2d33, TEX.metal);
  for (const sx of [-1, 1]) for (const z of [-1.3, 1.25]) { f.cyl(0, sx * (W / 2 - 0.085), 0.3, z, 0.21, 0.6, 0.6, tyre, 0, { k: 4 }); f.cyl(0, sx * (W / 2 + 0.012), 0.3, z, 0.03, 0.32, 0.32, 0x6e737a, TEX.metal, { k: 3 }); }
  // нос: капот и крылья
  f.softSlab(0, -W / 2, W / 2, 0.3, 0.84, -2.1, -0.95, 0.13, c, TEX.rust, { k: 3 }).softSlab(2, -W / 2 + 0.1, W / 2 - 0.1, 0.8, 0.87, -1.98, -0.97, 0.03, c, TEX.rust);
  f.slab(-W / 2 + 0.15, W / 2 - 0.15, 0.42, 0.62, -2.13, -2.1, 0x2a2d33);                     // решётка
  for (const s of [-1, 1]) f.cyl(2, s * 0.6, 0.66, -2.105, 0.19, 0.19, 0.04, 0xd9d6c0, 0, { k: 3 });   // фары
  f.softSlab(0, -W / 2 - 0.02, W / 2 + 0.02, 0.28, 0.41, -2.2, -2.07, 0.05, 0x4a4d52, TEX.metal);    // бампер
  // салон: левый борт цел, правой передней двери нет
  f.slab(-W / 2, -W / 2 + 0.06, 0.3, 0.86, -0.95, 1.2, c, TEX.rust);
  f.slab(W / 2 - 0.06, W / 2, 0.3, 0.86, 0.1, 1.2, c, TEX.rust);                              // правая задняя дверь
  f.slab(W / 2 - 0.06, W / 2, 0.3, 0.42, -0.95, 0.1, ru, TEX.rust);                           // порог на месте двери
  // стойки и крыша
  for (const s of [-1, 1]) for (const z of [-0.93, 0.1, 1.18]) f.box(s * (W / 2 - 0.05), 1.1, z, 0.06, 0.5, 0.06, c, TEX.rust);
  f.softSlab(2, -W / 2 - 0.01, W / 2 + 0.01, 1.34, 1.42, -0.98, 1.23, 0.04, c, TEX.rust);
  // приборная панель и руль
  f.slab(-W / 2 + 0.06, 0.2, 0.62, 0.9, -0.95, -0.62, 0x2a2d33);
  f.slab(0.2, W / 2 - 0.06, 0.82, 0.9, -0.95, -0.62, 0x2a2d33).slab(0.2, W / 2 - 0.06, 0.6, 0.62, -0.95, -0.62, 0x2a2d33);   // над и под бардачком
  f.slab(0.2, W / 2 - 0.06, 0.62, 0.82, -0.95, -0.9, 0x2a2d33).slab(0.64, W / 2 - 0.06, 0.62, 0.82, -0.9, -0.62, 0x2a2d33);
  f.cyl(2, -0.4, 0.92, -0.52, 0.34, 0.34, 0.04, 0x1c1d20, 0, { k: 3 }); f.cyl(2, -0.4, 0.92, -0.6, 0.05, 0.05, 0.14, 0x1c1d20);
  // сиденья
  for (const s of [-1, 1]) { f.box(s * 0.4, 0.44, -0.2, 0.5, 0.16, 0.5, 0x3f4550); f.box(s * 0.4, 0.8, 0.05, 0.5, 0.62, 0.12, 0x3f4550); }
  f.slab(-W / 2 + 0.08, W / 2 - 0.08, 0.36, 0.52, 0.45, 1.0, 0x3f4550).slab(-W / 2 + 0.08, W / 2 - 0.08, 0.52, 1.1, 1.0, 1.14, 0x3f4550);
  // корма: багажник — ящик без крышки
  f.slab(-W / 2, -W / 2 + 0.06, 0.3, 0.86, 1.2, 2.08, c, TEX.rust).slab(W / 2 - 0.06, W / 2, 0.3, 0.86, 1.2, 2.08, c, TEX.rust);
  f.slab(-W / 2 + 0.06, W / 2 - 0.06, 0.3, 0.86, 2.02, 2.08, c, TEX.rust);
  f.slab(-W / 2 + 0.06, W / 2 - 0.06, 0.3, 0.34, 1.2, 2.02, 0x33363b);
  f.softSlab(0, -W / 2 - 0.02, W / 2 + 0.02, 0.28, 0.41, 2.07, 2.18, 0.05, 0x4a4d52, TEX.metal);
  for (const s of [-1, 1]) f.box(s * 0.66, 0.68, 2.085, 0.26, 0.12, 0.02, 0x8a2f2a);
  const t = f.lid(0, 0.86, W - 0.04, 0.88, c, { zb: 1.2, snd: 'metal', max: 1.25, th: 0.04 });
  f.row(-0.5, 0.5, 0.34, 1.6, 3, 'trunk', [t]);
  // бардачок: откидывается к пассажиру (на корму), петля снизу
  const g = f.flap(0.42, 0.72, 0.4, 0.2, 0x33363b, { zf: -0.62, snd: 'plastic', max: 1.3, hc: 0x8d949c });
  f.spot(0.42, 0.622, -0.76, 'glove', -1, [g]);
});

// Обгоревший остов: ничего не открывается.
def('wreck', 1.75, 1.3, 4.2, { outdoor: true }, (f) => {
  const c = 0x3a2f2a, W = 1.75;
  f.softSlab(0, -W / 2, W / 2, 0.18, 0.78, -2.1, -0.95, 0.12, c, TEX.rust, { k: 3 }).softSlab(0, -W / 2, W / 2, 0.18, 0.8, 1.2, 2.1, 0.1, c, TEX.rust);
  f.slab(-W / 2, -W / 2 + 0.06, 0.18, 0.8, -0.95, 1.2, c, TEX.rust).slab(W / 2 - 0.06, W / 2, 0.18, 0.8, -0.95, 1.2, c, TEX.rust);
  f.slab(-W / 2 + 0.06, W / 2 - 0.06, 0.18, 0.26, -0.95, 1.2, 0x241f1c, TEX.rust);
  for (const s of [-1, 1]) for (const z of [-0.93, 1.18]) f.box(s * (W / 2 - 0.05), 1.03, z, 0.06, 0.5, 0.06, c, TEX.rust);
  f.slab(-W / 2 + 0.02, W / 2 - 0.02, 1.26, 1.3, -0.95, 1.2, c, TEX.rust);
  for (const sx of [-1, 1]) for (const z of [-1.3, 1.25]) f.cyl(0, sx * (W / 2 - 0.085), 0.2, z, 0.21, 0.4, 0.52, 0x16171a, 0, { k: 3 });
});

export const FURN = F;

// Собрать предмет: id — из каталога, r — генератор случайных чисел (цвета, книги, одежда), o — параметры вида.
export function makeFurn(id, r, o = {}) {
  const def = F[id];
  if (!def) throw new Error(`no furniture: ${id}`);
  const f = new Fb(def, r);
  def.build(f, r, o);
  // грани в одной плоскости разводятся (см. unclash): большим вещам, которые видно издалека, — зазор больше
  const gap = Math.min(0.006, Math.max(0.002, 0.0015 * Math.max(def.w, def.h, def.d)));
  unclash(f.boxes, [], gap);
  for (const p of f.parts) {
    unclash(p.boxes, [], gap);
    // и закрытая дверца или ящик — против корпуса
    for (const b of p.boxes) { b[0] += p.o[0]; b[1] += p.o[1]; b[2] += p.o[2]; }
    unclash(p.boxes, f.boxes, gap);
    for (const b of p.boxes) { b[0] -= p.o[0]; b[1] -= p.o[1]; b[2] -= p.o[2]; }
  }
  // закрытые части — друг против друга: заглушённые ящики и дверцы вплавляются в корпус (citymesh, prune) и там
  // стоят рядом как обычные коробки
  const shut = [];
  for (const p of f.parts) p.boxes.forEach((b, j) => { b[0] += p.o[0]; b[1] += p.o[1]; b[2] += p.o[2]; if (j < p.closed) shut.push(b); });
  unclash(shut, f.boxes, gap);
  for (const p of f.parts) for (const b of p.boxes) { b[0] -= p.o[0]; b[1] -= p.o[1]; b[2] -= p.o[2]; }
  return { id, w: def.w, h: def.h, d: def.d, solid: def.solid, wall: def.wall, flat: !!def.flat, y: def.y || 0, use: def.use, boxes: f.boxes, parts: f.parts, spots: f.spots };
}
