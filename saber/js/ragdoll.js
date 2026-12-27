import { mat, fromQuat, toQuat, qrot, qirot, tp, td, segSeg, segOut } from './mat.js';
import { split, bounds, verts, volume, span } from '../../engine/js/cut.js';
import { splitMarks } from './marks.js';

// Тела и их падение. Человек — это кости, на каждой кости кусок (выпуклый многогранник) и накладки на нём
// (шлем, пластины). Пока человек жив, куски ставит анимация. Убитый становится куклой: каждый кусок — твёрдое
// тело, соседние связаны шарнирами, всё падает и ложится на землю. Меч делит кусок плоскостью на два тела;
// шарниры остаются у той половины, на чьей стороне их точка, — отрезанное отваливается само.
//
// Решатель — XPBD для твёрдых тел (Müller и др., 2020): шаг делится на подшаги, связи и опора на землю
// правят положения, скорости выводятся из того, что получилось. Кроме точки, сустав держит и углы: колено и
// локоть гнутся в одну сторону, плечо, бедро, шея и поясница — в пределах своего конуса и не перекручиваются.
// Части одного тела не проходят друг сквозь друга: каждая для этого — капсула вдоль своей длинной стороны.
//
// Обломки укрытий (doll.statics — неподвижные куски рядом) ещё и опираются на то, от чего их отрезали: вершина
// обломка, зашедшая в неподвижный выпуклый кусок, выталкивается через ближайшую его грань и скользит по ней.

export const RCFG = {
  gravity: 9.8,
  density: 950,          // кг/м³
  sub: 0.0045,           // подшаг не длиннее этого, с
  maxSub: 6,
  friction: 0.75,
  slide: 0.5,            // трение обломка о срез, с которого он съезжает
  kerf: 0.02,            // щель от клинка: на столько обломок может войти в неподвижный кусок, м
  sleepV: 0.14,          // тело медленнее этого (м/с и рад/с × 0.25) считается лежащим
  sleepT: 0.8,           // столько секунд все тела куклы лежат — кукла засыпает
};

const _a = [0, 0, 0], _b = [0, 0, 0], _c = [0, 0, 0], _r = [0, 0, 0], _e = [0, 0, 0], _f = [0, 0, 0], _g = [0, 0, 0], _h = [0, 0, 0];
const _ss = segOut();
const DIRS = [];
for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) { const l = Math.hypot(x, y, z); if (l > 0.5 && l !== Math.SQRT2) DIRS.push([x / l, y / l, z / l]); }
let seq = 0;

// Всё, что физике нужно знать о куске: габариты, масса, центр масс, точки опоры и капсула. Считается один раз
// на многогранник (куски общие на всех людей одного облика).
function fit(poly) {
  const b = bounds(poly), com = [0, 0, 0];
  const vol = Math.max(volume(poly, com), 2e-5), m = Math.max(0.15, vol * RCFG.density);
  const size = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
  // момент инерции — как у коробки по габаритам; тонкие осколки считаются не тоньше 5 см, иначе их крутит
  const sx = Math.max(0.05, size[0]), sy = Math.max(0.05, size[1]), sz = Math.max(0.05, size[2]);
  // точки опоры: самые дальние вершины в 14 направлениях
  const all = verts(poly), pts = [], seen = new Set();
  for (const d of DIRS) {
    let best = -1, bv = -Infinity;
    for (let i = 0; i < all.length; i += 3) { const v = all[i] * d[0] + all[i + 1] * d[1] + all[i + 2] * d[2]; if (v > bv) { bv = v; best = i; } }
    if (best >= 0 && !seen.has(best)) { seen.add(best); pts.push(all[best], all[best + 1], all[best + 2]); }
  }
  const ax = size[0] >= size[1] && size[0] >= size[2] ? 0 : size[1] >= size[2] ? 1 : 2;
  const cr = Math.max(0.012, 0.225 * (size[(ax + 1) % 3] + size[(ax + 2) % 3])), half = Math.max(0, size[ax] / 2 - cr);
  const ca = [b.c[0], b.c[1], b.c[2]], cb = [b.c[0], b.c[1], b.c[2]];
  ca[ax] -= half; cb[ax] += half;
  return { c: b.c, r: b.r, com, mass: m, ii: [12 / (m * (sy * sy + sz * sz)), 12 / (m * (sx * sx + sz * sz)), 12 / (m * (sx * sx + sy * sy))], pts, ca, cb, cr };
}

// То же — для тела из нескольких кусков (обломок укрытия из склеенных ячеек): масса и центр масс — общие,
// габариты, точки опоры и капсула — по всем вершинам разом.
function fitMany(polys) {
  const com = [0, 0, 0], t = [0, 0, 0], min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], all = [];
  let vol = 0;
  for (const poly of polys) {
    const v = Math.max(volume(poly, t), 1e-6);
    vol += v; com[0] += t[0] * v; com[1] += t[1] * v; com[2] += t[2] * v;
    const vs = verts(poly);
    for (let i = 0; i < vs.length; i++) { const k = i % 3; all.push(vs[i]); if (vs[i] < min[k]) min[k] = vs[i]; if (vs[i] > max[k]) max[k] = vs[i]; }
  }
  com[0] /= vol; com[1] /= vol; com[2] /= vol;
  const m = Math.max(0.15, vol * RCFG.density), c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  let r = 0;
  for (let i = 0; i < all.length; i += 3) r = Math.max(r, Math.hypot(all[i] - c[0], all[i + 1] - c[1], all[i + 2] - c[2]));
  const sx = Math.max(0.05, size[0]), sy = Math.max(0.05, size[1]), sz = Math.max(0.05, size[2]);
  const pts = [], seen = new Set();
  for (const d of DIRS) {
    let best = -1, bv = -Infinity;
    for (let i = 0; i < all.length; i += 3) { const v = all[i] * d[0] + all[i + 1] * d[1] + all[i + 2] * d[2]; if (v > bv) { bv = v; best = i; } }
    if (best >= 0 && !seen.has(best)) { seen.add(best); pts.push(all[best], all[best + 1], all[best + 2]); }
  }
  const ax = size[0] >= size[1] && size[0] >= size[2] ? 0 : size[1] >= size[2] ? 1 : 2;
  const cr = Math.max(0.012, 0.225 * (size[(ax + 1) % 3] + size[(ax + 2) % 3])), half = Math.max(0, size[ax] / 2 - cr);
  const ca = [c[0], c[1], c[2]], cb = [c[0], c[1], c[2]];
  ca[ax] -= half; cb[ax] += half;
  return { c, r, com, mass: m, ii: [12 / (m * (sy * sy + sz * sz)), 12 / (m * (sx * sx + sz * sz)), 12 / (m * (sx * sx + sy * sy))], pts, ca, cb, cr };
}

// Провалы в дороге (road.js): над ними пол — на глубине PIT_D.
let PITS = null, PIT_D = 0, WALLS = null;
export function setPits(pits, depth, walls = null) { PITS = pits; PIT_D = depth; WALLS = walls; }

export class Body {
  // main — кусок, decor — накладки на нём; всё в осях кости. extra — ещё куски того же тела, такие же
  // настоящие, как main (обломок укрытия из нескольких склеенных ячеек; main — самый крупный из них).
  constructor(main, decor = [], extra = null) {
    this.main = main;
    this.decor = decor;
    this.extra = extra;
    this.M = mat();                 // оси кости в мире
    this.cut = null;                // клинок внутри: откуда он вошёл (см. Slicer)
    this.owner = null;              // живой человек, которому принадлежит кусок
    this.doll = null;
    this.bone = -1;
    this.x = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.v = [0, 0, 0]; this.w = [0, 0, 0];
    this.px = [0, 0, 0]; this.pq = [0, 0, 0, 1];
    this.touch = false;
    this.slip = false;              // касается неподвижного куска; sn — нормаль его грани
    this.sn = [0, 1, 0];
    this.marks = null;              // следы клинка и зарядов (marks.js)
    this.holes = null;              // сквозные дыры: отрезки в осях кости (marks.js)
    this.fixed = false;             // неподвижный кусок укрытия: физика его не трогает
    this.intact = false;            // кусок — нетронутый кусок своего облика: его рисует SkinBatch
    this.gone = false;              // кости больше нет (рука отрублена)
    this.id = ++seq;
    this.refit();
  }

  // Габариты, масса, центр масс, точки опоры и капсула — по куску.
  refit() {
    const f = this.extra ? fitMany([this.main, ...this.extra]) : this.main._fit || (this.main._fit = fit(this.main));
    this.c = f.c; this.r = f.r; this.com = f.com;
    this.mass = f.mass; this.im = 1 / f.mass; this.ii = f.ii;
    this.pts = f.pts; this.ca = f.ca; this.cb = f.cb; this.cr = f.cr;
    return this;
  }

  // Положение тела — из матрицы кости (при смерти человека и после разреза).
  fromM() {
    toQuat(this.q, this.M);
    tp(this.x, this.M, this.com[0], this.com[1], this.com[2]);
    this.px[0] = this.x[0]; this.px[1] = this.x[1]; this.px[2] = this.x[2];
    this.pq[0] = this.q[0]; this.pq[1] = this.q[1]; this.pq[2] = this.q[2]; this.pq[3] = this.q[3];
  }

  // Матрица кости — из положения тела.
  toM() {
    fromQuat(this.M, this.q, 0, 0, 0);
    td(_a, this.M, this.com[0], this.com[1], this.com[2]);
    this.M[12] = this.x[0] - _a[0]; this.M[13] = this.x[1] - _a[1]; this.M[14] = this.x[2] - _a[2];
  }

  // Точка в осях кости → мир (по положению тела, а не по матрице: внутри подшага матрица ещё старая).
  world(o, lx, ly, lz) {
    qrot(o, this.q, lx - this.com[0], ly - this.com[1], lz - this.com[2]);
    o[0] += this.x[0]; o[1] += this.x[1]; o[2] += this.x[2];
    return o;
  }

  // Обобщённая обратная масса для поправки вдоль n в точке p.
  invMass(nx, ny, nz, px, py, pz) {
    const rx = px - this.x[0], ry = py - this.x[1], rz = pz - this.x[2];
    qirot(_r, this.q, ry * nz - rz * ny, rz * nx - rx * nz, rx * ny - ry * nx);
    return this.im + _r[0] * _r[0] * this.ii[0] + _r[1] * _r[1] * this.ii[1] + _r[2] * _r[2] * this.ii[2];
  }

  // Поправка положения (cx, cy, cz) — уже умноженная на множитель связи — в точке p.
  correct(cx, cy, cz, px, py, pz) {
    const rx = px - this.x[0], ry = py - this.x[1], rz = pz - this.x[2];
    this.x[0] += cx * this.im; this.x[1] += cy * this.im; this.x[2] += cz * this.im;
    qirot(_r, this.q, ry * cz - rz * cy, rz * cx - rx * cz, rx * cy - ry * cx);
    qrot(_r, this.q, _r[0] * this.ii[0], _r[1] * this.ii[1], _r[2] * this.ii[2]);
    this.spin(_r[0], _r[1], _r[2]);
  }

  // Малый поворот на вектор (в мире).
  spin(dx, dy, dz) {
    const l = Math.hypot(dx, dy, dz);
    if (l > 0.5) { const k = 0.5 / l; dx *= k; dy *= k; dz *= k; }
    const q = this.q, qx = q[0], qy = q[1], qz = q[2], qw = q[3];
    q[0] += 0.5 * (dx * qw + dy * qz - dz * qy);
    q[1] += 0.5 * (dy * qw + dz * qx - dx * qz);
    q[2] += 0.5 * (dz * qw + dx * qy - dy * qx);
    q[3] -= 0.5 * (dx * qx + dy * qy + dz * qz);
    const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    q[0] /= n; q[1] /= n; q[2] /= n; q[3] /= n;
  }

  // Насколько легко тело поворачивается вокруг оси n (мир).
  rotW(nx, ny, nz) {
    qirot(_r, this.q, nx, ny, nz);
    return _r[0] * _r[0] * this.ii[0] + _r[1] * _r[1] * this.ii[1] + _r[2] * _r[2] * this.ii[2];
  }

  // Поворот вокруг оси n (мир) на свою долю поправки l.
  turn(nx, ny, nz, l) {
    qirot(_r, this.q, nx, ny, nz);
    qrot(_r, this.q, _r[0] * this.ii[0] * l, _r[1] * this.ii[1] * l, _r[2] * this.ii[2] * l);
    this.spin(_r[0], _r[1], _r[2]);
  }

  // Толчок j (кг·м/с) в точке p мира.
  impulse(px, py, pz, jx, jy, jz) {
    const rx = px - this.x[0], ry = py - this.x[1], rz = pz - this.x[2];
    this.v[0] += jx * this.im; this.v[1] += jy * this.im; this.v[2] += jz * this.im;
    qirot(_r, this.q, ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx);
    qrot(_r, this.q, _r[0] * this.ii[0], _r[1] * this.ii[1], _r[2] * this.ii[2]);
    this.w[0] += _r[0]; this.w[1] += _r[1]; this.w[2] += _r[2];
  }
}

export class Doll {
  constructor() {
    this.bodies = [];
    this.joints = [];             // { a, la: [x, y, z] в осях кости a, b, lb, lim: пределы углов или null }
    this.pairs = null;            // пары тел, которые могут столкнуться (не соседи по суставу)
    this.tpl = null;              // облик человека, чьи это кости, и кости по номерам — для SkinBatch
    this.skin = null;
    this.age = 0;
    this.still = 0;
    this.asleep = false;
    this.sink = 0;                // > 0 — кукла уходит под землю и исчезает
    this.debris = false;          // обломок укрытия, а не тело
    this.statics = null;          // неподвижные куски рядом, на которые обломок опирается
  }

  add(body) { body.doll = this; body.owner = null; this.bodies.push(body); this.pairs = null; return body; }

  // lim — пределы углов сустава (b относительно a):
  //   { hinge: [lo, hi] } — петля вокруг оси X обеих костей, угол от Y кости a до Y кости b;
  //   { ref: [x, y, z] в осях a, axis: [x, y, z] в осях b, cone, twist } — ось кости b не дальше cone от ref,
  //     и кость не перекручена вокруг своей оси больше чем на twist.
  // Сустав запоминает, как кости стояли в этот миг: перекрученность считается от этой позы, а если поза уже
  // за пределами — предел стягивается к своему не сразу, а за треть секунды (иначе тело дёргается).
  link(a, la, b, lb, lim = null) {
    const j = { a, la, b, lb, lim, t0: 0, s0: 0, s1: 0 };
    if (lim) measure(j);
    this.joints.push(j);
    this.pairs = null;
  }

  wake() { this.asleep = false; this.still = 0; }

  // Середина куклы (первое тело) — для отбора по расстоянию.
  get at() { return this.bodies[0].x; }
}

// Шаг куклы на dt секунд.
export function stepDoll(doll, dt) {
  doll.age += dt;
  if (doll.asleep) return;
  const n = Math.min(RCFG.maxSub, Math.max(1, Math.ceil(dt / RCFG.sub))), h = dt / n, bodies = doll.bodies, joints = doll.joints, debris = doll.debris;
  for (let s = 0; s < n; s++) {
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i], x = b.x, q = b.q, v = b.v, w = b.w;
      b.px[0] = x[0]; b.px[1] = x[1]; b.px[2] = x[2];
      b.pq[0] = q[0]; b.pq[1] = q[1]; b.pq[2] = q[2]; b.pq[3] = q[3];
      v[1] -= RCFG.gravity * h;
      x[0] += v[0] * h; x[1] += v[1] * h; x[2] += v[2] * h;
      b.spin(w[0] * h, w[1] * h, w[2] * h);
      b.touch = false; b.slip = false;
    }
    for (let i = 0; i < joints.length; i++) {
      const j = joints[i], A = j.a, B = j.b;
      A.world(_a, j.la[0], j.la[1], j.la[2]);
      B.world(_b, j.lb[0], j.lb[1], j.lb[2]);
      let cx = _b[0] - _a[0], cy = _b[1] - _a[1], cz = _b[2] - _a[2];
      const C = Math.hypot(cx, cy, cz);
      if (C < 1e-7) continue;
      cx /= C; cy /= C; cz /= C;
      const wa = A.invMass(cx, cy, cz, _a[0], _a[1], _a[2]), wb = B.invMass(cx, cy, cz, _b[0], _b[1], _b[2]);
      const l = C / (wa + wb);
      const ax = _a[0], ay = _a[1], az = _a[2], bx = _b[0], by = _b[1], bz = _b[2];
      A.correct(cx * l, cy * l, cz * l, ax, ay, az);
      B.correct(-cx * l, -cy * l, -cz * l, bx, by, bz);
    }
    const slack = Math.max(0, 1 - doll.age / 0.33);
    for (let i = 0; i < joints.length; i++) if (joints[i].lim) limit(joints[i], slack);
    collide(doll);
    if (doll.statics) rest(doll);
    // стена поперёк дороги (road.js) — сплошная глыба: точку в её толще выталкивает наверх, если она у самого
    // верха, иначе — к ближней стороне
    if (WALLS) for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i], p = b.pts;
      let w = null;
      for (let q = 0; q < WALLS.length; q++) if (b.x[2] > WALLS[q].z0 - b.r && b.x[2] < WALLS[q].z1 + b.r && b.x[1] - b.r < WALLS[q].h) w = WALLS[q];
      if (!w) continue;
      for (let k = 0; k < p.length; k += 3) {
        b.world(_a, p[k], p[k + 1], p[k + 2]);
        if (_a[2] <= w.z0 || _a[2] >= w.z1 || _a[1] >= w.h) continue;
        const up = w.h - _a[1], d0 = _a[2] - w.z0, d1 = w.z1 - _a[2];
        if (up < 0.3 || up < Math.min(d0, d1)) { b.correct(0, up / b.invMass(0, 1, 0, _a[0], _a[1], _a[2]), 0, _a[0], _a[1], _a[2]); b.touch = true; }
        else { const pz = d0 < d1 ? -d0 : d1; b.correct(0, 0, pz / b.invMass(0, 0, 1, _a[0], _a[1], _a[2]), _a[0], _a[1], _a[2]); }
      }
    }
    // опора на землю: вершины куска ниже нуля выталкиваются вверх
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i], p = b.pts;
      if (b.x[1] - b.r > 0.02) continue;
      // тело у провала: его точки над провалом падают до дна; а если оно уже в провале — стенки его не выпускают
      let pit = null;
      if (PITS) for (let q = 0; q < PITS.length; q++) if (b.x[2] > PITS[q].z0 - b.r && b.x[2] < PITS[q].z1 + b.r) pit = PITS[q];
      for (let k = 0; k < p.length; k += 3) {
        b.world(_a, p[k], p[k + 1], p[k + 2]);
        let fl = 0;
        if (pit) {
          if (_a[2] > pit.z0 && _a[2] < pit.z1) fl = -PIT_D;
          else if (b.x[1] < -0.12) {
            if (_a[1] < 0) { const pz = (_a[2] <= pit.z0 ? pit.z0 : pit.z1) - _a[2]; b.correct(0, 0, pz / b.invMass(0, 0, 1, _a[0], _a[1], _a[2]), _a[0], _a[1], _a[2]); }
            continue;
          }
        }
        if (_a[1] >= fl) continue;
        const pen = fl - _a[1], wn = b.invMass(0, 1, 0, _a[0], _a[1], _a[2]);
        b.correct(0, pen / wn, 0, _a[0], _a[1], _a[2]);
        b.touch = true;
        if (!debris) continue;
        // обломок: трение — в самой точке опоры (она не едет по земле, пока хватает сцепления), а не тормозом
        // на всё тело: иначе стоящая плита не может опрокинуться через своё ребро
        b.world(_a, p[k], p[k + 1], p[k + 2]);
        qrot(_b, b.pq, p[k] - b.com[0], p[k + 1] - b.com[1], p[k + 2] - b.com[2]);
        let tx = _a[0] - _b[0] - b.px[0], tz = _a[2] - _b[2] - b.px[2];
        const tl = Math.hypot(tx, tz);
        if (tl < 1e-9) continue;
        const lim = RCFG.friction * pen, sc = tl > lim ? lim / tl : 1;
        tx /= tl; tz /= tl;
        const l = (-tl * sc) / b.invMass(tx, 0, tz, _a[0], _a[1], _a[2]);
        b.correct(tx * l, 0, tz * l, _a[0], _a[1], _a[2]);
      }
    }
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i], x = b.x, q = b.q, v = b.v, w = b.w, pq = b.pq;
      v[0] = (x[0] - b.px[0]) / h; v[1] = (x[1] - b.px[1]) / h; v[2] = (x[2] - b.px[2]) / h;
      // dq = q × pq⁻¹
      const ix = -pq[0], iy = -pq[1], iz = -pq[2], iw = pq[3];
      let dx = q[3] * ix + q[0] * iw + q[1] * iz - q[2] * iy;
      let dy = q[3] * iy - q[0] * iz + q[1] * iw + q[2] * ix;
      let dz = q[3] * iz + q[0] * iy - q[1] * ix + q[2] * iw;
      const dw = q[3] * iw - q[0] * ix - q[1] * iy - q[2] * iz;
      const k = (dw < 0 ? -2 : 2) / h;
      dx *= k; dy *= k; dz *= k;
      w[0] = dx; w[1] = dy; w[2] = dz;
      // воздух и трение о землю
      const air = 1 - 0.25 * h, turn = 1 - 1.2 * h;
      v[0] *= air; v[1] *= air; v[2] *= air; w[0] *= turn; w[1] *= turn; w[2] *= turn;
      if (b.slip) {
        // на срезе: внутрь него скорости нет, вдоль — трение
        const n = b.sn, vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2], k = vn < 0 ? vn : 0;
        let tx = v[0] - n[0] * vn, ty = v[1] - n[1] * vn, tz = v[2] - n[2] * vn;
        const sp = Math.hypot(tx, ty, tz), drop = RCFG.slide * RCFG.gravity * h, f = sp > drop ? 1 - drop / sp : 0;
        v[0] = tx * f + n[0] * (vn - k); v[1] = ty * f + n[1] * (vn - k); v[2] = tz * f + n[2] * (vn - k);
        const roll = Math.max(0, 1 - 5 * h);
        w[0] *= roll; w[1] *= roll; w[2] *= roll;
      }
      if (b.touch && debris) {
        const roll = Math.max(0, 1 - 2 * h);
        w[0] *= roll; w[1] *= roll; w[2] *= roll;
      } else if (b.touch) {
        const sp = Math.hypot(v[0], v[2]), drop = RCFG.friction * RCFG.gravity * h;
        const f = sp > drop ? 1 - drop / sp : 0;
        v[0] *= f; v[2] *= f;
        const roll = Math.max(0, 1 - 7 * h);
        w[0] *= roll; w[1] *= roll; w[2] *= roll;
        if (v[1] < 0) v[1] = 0;
      }
      const sv = Math.hypot(v[0], v[1], v[2]), sw = Math.hypot(w[0], w[1], w[2]);
      if (sv > 30) { const f = 30 / sv; v[0] *= f; v[1] *= f; v[2] *= f; }
      if (sw > 45) { const f = 45 / sw; w[0] *= f; w[1] *= f; w[2] *= f; }
    }
    // суставы гасят относительное вращение: тело падает как тяжёлое, а не как цепочка
    const jk = Math.min(1, (7 + 16 * Math.max(0, 1 - doll.age / 0.5)) * h);      // первые полсекунды мышцы ещё держат
    for (let i = 0; i < joints.length; i++) {
      const A = joints[i].a, B = joints[i].b, ka = A.im / (A.im + B.im), kb = 1 - ka;
      for (let c = 0; c < 3; c++) { const d = (B.w[c] - A.w[c]) * jk; A.w[c] += d * ka; B.w[c] -= d * kb; }
    }
  }
  let calm = true;
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    b.toM();
    if (Math.hypot(b.v[0], b.v[1], b.v[2]) > RCFG.sleepV || Math.hypot(b.w[0], b.w[1], b.w[2]) > RCFG.sleepV * 4) calm = false;
  }
  doll.still = calm ? doll.still + dt : 0;
  if (doll.still > RCFG.sleepT) {
    doll.asleep = true;
    for (const b of bodies) { b.v[0] = b.v[1] = b.v[2] = 0; b.w[0] = b.w[1] = b.w[2] = 0; }
  }
}

// Поворачивает A и B навстречу: B повёрнута относительно A вокруг оси (x, y, z) на лишние ang радиан.
function unturn(A, B, x, y, z, ang) {
  const l = Math.hypot(x, y, z);
  if (l < 1e-9) return;
  x /= l; y /= l; z /= l;
  const k = (ang * 0.6) / (A.rotW(x, y, z) + B.rotW(x, y, z));
  A.turn(x, y, z, k); B.turn(x, y, z, -k);
}

// Углы сустава сейчас: у петли out[0] — перекос осей, out[1] — сгиб; у конуса out[0] — отклонение, out[1] —
// перекрученность (или NaN, если её не измерить). В _e — ось для первой поправки, в _f — для второй.
const _ang = [0, 0];
function angles(j) {
  const A = j.a, B = j.b, L = j.lim;
  if (L.hinge) {
    qrot(_e, A.q, 1, 0, 0); qrot(_f, B.q, 1, 0, 0);
    const nx = _e[1] * _f[2] - _e[2] * _f[1], ny = _e[2] * _f[0] - _e[0] * _f[2], nz = _e[0] * _f[1] - _e[1] * _f[0];
    _ang[0] = Math.atan2(Math.hypot(nx, ny, nz), _e[0] * _f[0] + _e[1] * _f[1] + _e[2] * _f[2]);
    qrot(_g, A.q, 0, 1, 0); qrot(_h, B.q, 0, 1, 0);
    const cx = _g[1] * _h[2] - _g[2] * _h[1], cy = _g[2] * _h[0] - _g[0] * _h[2], cz = _g[0] * _h[1] - _g[1] * _h[0];
    _ang[1] = Math.atan2(cx * _e[0] + cy * _e[1] + cz * _e[2], _g[0] * _h[0] + _g[1] * _h[1] + _g[2] * _h[2]);
    _f[0] = _e[0]; _f[1] = _e[1]; _f[2] = _e[2];
    _e[0] = nx; _e[1] = ny; _e[2] = nz;
    return;
  }
  qrot(_e, A.q, L.ref[0], L.ref[1], L.ref[2]); qrot(_f, B.q, L.axis[0], L.axis[1], L.axis[2]);
  const nx = _e[1] * _f[2] - _e[2] * _f[1], ny = _e[2] * _f[0] - _e[0] * _f[2], nz = _e[0] * _f[1] - _e[1] * _f[0];
  _ang[0] = Math.atan2(Math.hypot(nx, ny, nz), _e[0] * _f[0] + _e[1] * _f[1] + _e[2] * _f[2]);
  _e[0] = nx; _e[1] = ny; _e[2] = nz;
  // перекрученность: ось X родителя, уложенная поперёк оси кости, против оси X самой кости
  qrot(_g, A.q, 1, 0, 0); qrot(_h, B.q, 1, 0, 0);
  const k = _g[0] * _f[0] + _g[1] * _f[1] + _g[2] * _f[2];
  _g[0] -= _f[0] * k; _g[1] -= _f[1] * k; _g[2] -= _f[2] * k;
  if (Math.hypot(_g[0], _g[1], _g[2]) < 0.3) { _ang[1] = NaN; return; }
  const cx = _g[1] * _h[2] - _g[2] * _h[1], cy = _g[2] * _h[0] - _g[0] * _h[2], cz = _g[0] * _h[1] - _g[1] * _h[0];
  _ang[1] = Math.atan2(cx * _f[0] + cy * _f[1] + cz * _f[2], _g[0] * _h[0] + _g[1] * _h[1] + _g[2] * _h[2]);
}

const wrap = (a) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);

function measure(j) {
  const L = j.lim;
  angles(j);
  if (L.hinge) { j.s0 = Math.min(0, _ang[1] - L.hinge[0]); j.s1 = Math.max(0, _ang[1] - L.hinge[1]); } else { j.s0 = Math.max(0, _ang[0] - L.cone); j.t0 = _ang[1] || 0; }
}

function limit(j, slack) {
  const A = j.a, B = j.b, L = j.lim;
  angles(j);
  if (L.hinge) {
    if (_ang[0] > 1e-4) unturn(A, B, _e[0], _e[1], _e[2], _ang[0]);
    const lo = L.hinge[0] + j.s0 * slack, hi = L.hinge[1] + j.s1 * slack, a = _ang[1];
    if (a < lo) unturn(A, B, _f[0], _f[1], _f[2], a - lo); else if (a > hi) unturn(A, B, _f[0], _f[1], _f[2], a - hi);
    return;
  }
  const cone = L.cone + j.s0 * slack, t = _ang[1];
  const fx = _f[0], fy = _f[1], fz = _f[2];
  if (_ang[0] > cone) unturn(A, B, _e[0], _e[1], _e[2], _ang[0] - cone);
  if (t !== t) return;
  const d = wrap(t - j.t0);
  if (d > L.twist) unturn(A, B, fx, fy, fz, d - L.twist); else if (d < -L.twist) unturn(A, B, fx, fy, fz, d + L.twist);
}

// Опора на неподвижные куски: их оси — оси мира.
function rest(doll) {
  const bodies = doll.bodies, st = doll.statics;
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i], p = b.pts;
    for (let s = 0; s < st.length; s++) {
      const S = st[s], rr = S.r + b.r, dx = b.x[0] - S.c[0], dy = b.x[1] - S.c[1], dz = b.x[2] - S.c[2];
      if (dx * dx + dy * dy + dz * dz > rr * rr) continue;
      const F = S.main.f;
      for (let k = 0; k < p.length; k += 3) {
        // точка опоры — чуть в глубине обломка: клинок выжег щель, вырезанное не сидит в проёме как пробка
        const cx = p[k] - b.com[0], cy = p[k + 1] - b.com[1], cz = p[k + 2] - b.com[2], sh = 1 - Math.min(0.5, RCFG.kerf / (Math.hypot(cx, cy, cz) || 1));
        b.world(_a, b.com[0] + cx * sh, b.com[1] + cy * sh, b.com[2] + cz * sh);
        let best = -Infinity, bf = null;
        for (let j = 0; j < F.length; j++) {
          const n = F[j].n, v = n[0] * _a[0] + n[1] * _a[1] + n[2] * _a[2] - F[j].d;
          if (v > best) { best = v; bf = F[j]; if (v >= 0) break; }
        }
        if (best >= 0 || !bf) continue;
        const n = bf.n, wn = b.invMass(n[0], n[1], n[2], _a[0], _a[1], _a[2]), l = -best / wn;
        b.correct(n[0] * l, n[1] * l, n[2] * l, _a[0], _a[1], _a[2]);
        b.slip = true; b.sn[0] = n[0]; b.sn[1] = n[1]; b.sn[2] = n[2];
      }
    }
  }
}

// Части одного тела расталкиваются как капсулы. Соседи по суставу не считаются: они и должны соприкасаться.
function collide(doll) {
  let pairs = doll.pairs;
  if (!pairs) {
    pairs = doll.pairs = [];
    const bodies = doll.bodies, near = new Set();
    for (const j of doll.joints) near.add(j.a.id < j.b.id ? j.a.id * 1e6 + j.b.id : j.b.id * 1e6 + j.a.id);
    for (let i = 0; i < bodies.length; i++) for (let k = i + 1; k < bodies.length; k++) {
      const a = bodies[i], b = bodies[k];
      if (!near.has(a.id < b.id ? a.id * 1e6 + b.id : b.id * 1e6 + a.id)) pairs.push(a, b);
    }
  }
  for (let i = 0; i < pairs.length; i += 2) {
    const A = pairs[i], B = pairs[i + 1], rr = A.r + B.r;
    const dx = A.x[0] - B.x[0], dy = A.x[1] - B.x[1], dz = A.x[2] - B.x[2];
    if (dx * dx + dy * dy + dz * dz > rr * rr) continue;
    A.world(_e, A.ca[0], A.ca[1], A.ca[2]); A.world(_f, A.cb[0], A.cb[1], A.cb[2]);
    B.world(_g, B.ca[0], B.ca[1], B.ca[2]); B.world(_h, B.cb[0], B.cb[1], B.cb[2]);
    const R = A.cr + B.cr, d2 = segSeg(_e, _f, _g, _h, _ss);
    if (d2 >= R * R) continue;
    const d = Math.sqrt(d2);
    let nx = 0, ny = 1, nz = 0;
    if (d > 1e-6) { nx = (_ss.a[0] - _ss.b[0]) / d; ny = (_ss.a[1] - _ss.b[1]) / d; nz = (_ss.a[2] - _ss.b[2]) / d; }
    const ax = _ss.a[0] - nx * A.cr, ay = _ss.a[1] - ny * A.cr, az = _ss.a[2] - nz * A.cr, bx = _ss.b[0] + nx * B.cr, by = _ss.b[1] + ny * B.cr, bz = _ss.b[2] + nz * B.cr;
    const l = ((R - d) * 0.35) / (A.invMass(nx, ny, nz, ax, ay, az) + B.invMass(nx, ny, nz, bx, by, bz));
    A.correct(nx * l, ny * l, nz * l, ax, ay, az);
    B.correct(-nx * l, -ny * l, -nz * l, bx, by, bz);
  }
}

// Отделяет от тела ту его часть, что за плоскостью n·p = d (в осях кости): само тело остаётся с частью перед
// плоскостью, отрезанное возвращается новым телом на том же месте (или null, если плоскость тело не делит).
// Накладки режутся той же плоскостью.
export function cleave(body, nx, ny, nz, d, cap, now) {
  // кусок — на свою сторону плоскости; пересечённый делится
  const part = (p, thin, F, B) => {
    const sp = span(p, nx, ny, nz, d);
    if (sp[0] > -0.004) F.push(p);
    else if (sp[1] < 0.004) B.push(p);
    else {
      const r = split(p, nx, ny, nz, d, cap, now, thin);
      if (r) { F.push(r[0]); B.push(r[1]); } else if (sp[1] > -sp[0]) F.push(p); else B.push(p);
    }
  };
  let res, fx = null, bx = null;
  if (!body.extra) {
    res = split(body.main, nx, ny, nz, d, cap, now);
    if (!res) return null;
  } else {
    // тело из нескольких кусков: у каждой половины главным становится самый крупный из доставшихся ей
    const F = [], B = [];
    part(body.main, 0.006, F, B);
    for (const p of body.extra) part(p, 0.006, F, B);
    if (!F.length || !B.length) return null;
    for (const L of [F, B]) {
      let k = 0, bv = -1;
      for (let i = 0; i < L.length; i++) { const v = volume(L[i]); if (v > bv) { bv = v; k = i; } }
      const t = L[0]; L[0] = L[k]; L[k] = t;
    }
    res = [F[0], B[0]];
    if (F.length > 1) fx = F.slice(1);
    if (B.length > 1) bx = B.slice(1);
  }
  const fd = [], bd = [];
  for (const p of body.decor) part(p, 0.002, fd, bd);
  const other = new Body(res[1], bd, bx);
  other.bone = body.bone;
  other.M.set(body.M);
  body.main = res[0];
  body.decor = fd;
  body.extra = fx;
  body.cut = null;
  body.intact = false;
  body.refit();
  splitMarks(body, other, nx, ny, nz, d);
  // дыра достаётся той половине, через которую идёт (или обеим)
  const H = body.holes;
  if (H) {
    const fh = [], bh = [];
    for (const h of H) {
      const da = nx * h.a[0] + ny * h.a[1] + nz * h.a[2] - d, db = nx * h.b[0] + ny * h.b[1] + nz * h.b[2] - d, m = Math.max(h.r, h.rb) + 0.01;
      if (Math.max(da, db) > -m) fh.push(h);
      if (Math.min(da, db) < m) bh.push(h);
    }
    body.holes = fh.length ? fh : null;
    other.holes = bh.length ? bh : null;
  }
  return other;
}

// Склеенные ячейки укрытия (все — в мире, матрицы единичные) — одним телом: оно падает как целое.
export function weld(cells) {
  let big = cells[0];
  for (const c of cells) if (c.mass > big.mass) big = c;
  if (cells.length === 1) return big;
  const decor = [], extra = [];
  let marks = null, holes = null;
  for (const c of cells) {
    for (const p of c.decor) decor.push(p);
    if (c !== big) extra.push(c.main);
    if (c.marks) marks = marks ? marks.concat(c.marks) : c.marks;
    if (c.holes) holes = holes ? holes.concat(c.holes) : c.holes;
  }
  const b = new Body(big.main, decor, extra);
  b.marks = marks && marks.length > 72 ? marks.slice(-72) : marks;
  b.holes = holes && holes.length > 8 ? holes.slice(-8) : holes;
  return b;
}

// Делит тело куклы плоскостью n·p = d (в осях кости). Возвращает [перед плоскостью, за ней] или null. Шарниры
// уходят к той половине, на чьей стороне их точка. push — скорость, с которой половины расходятся, м/с.
export function splitBody(doll, body, nx, ny, nz, d, cap, now, push = 0.4) {
  // скорость точки прежнего тела — чтобы обе половины продолжили его движение
  const ox = body.x[0], oy = body.x[1], oz = body.x[2], v = body.v, w = body.w;
  const other = cleave(body, nx, ny, nz, d, cap, now);
  if (!other) return null;
  td(_c, body.M, nx, ny, nz);          // нормаль плоскости в мире
  for (const b of [body, other]) {
    const sign = b === body ? 1 : -1;
    b.fromM();
    const rx = b.x[0] - ox, ry = b.x[1] - oy, rz = b.x[2] - oz;
    const vx = v[0] + w[1] * rz - w[2] * ry, vy = v[1] + w[2] * rx - w[0] * rz, vz = v[2] + w[0] * ry - w[1] * rx;
    b.w = [w[0], w[1], w[2]];
    // лёгкая половина отлетает сильнее
    const k = push * sign * Math.min(2.2, Math.sqrt(8 / b.mass));
    b.v = [vx + _c[0] * k, vy + _c[1] * k, vz + _c[2] * k];
  }
  doll.add(other);
  for (const j of doll.joints) {
    if (j.a === body && nx * j.la[0] + ny * j.la[1] + nz * j.la[2] - d < 0) j.a = other;
    if (j.b === body && nx * j.lb[0] + ny * j.lb[1] + nz * j.lb[2] - d < 0) j.b = other;
  }
  doll.pairs = null;
  doll.wake();
  return [body, other];
}
