import { rotX, rotZ } from './rnd.js';
import { cornerLattice } from '../../engine/js/round.js';
import { step } from './lod.js';

// Сборка неподвижной геометрии города и запечённого в вершины света. Чистый модуль: работает в воркере и в node.
//
// Вершина: место (3 числа), нормаль и слой текстуры (4 байта со знаком: nx, ny, nz, слой), цвет и свет
// (4 байта: r, g, b — цвет поверхности как в 0xRRGGBB, a — запечённый свет, 0…255 ↔ 0…1).
// Всё строится в своих осях дома (u, y, v) и переводится в мир при записи вершины: xf = { ox, oz, r }.

// Солнце стоит на юго-востоке; свет на улице считается по нормали грани в мире.
const SUN = [0.42, 0.8, 0.43];
export function sunShade(nx, ny, nz) {
  if (ny > 0.5) return 1;
  if (ny < -0.5) return 0.45;
  return 0.6 + 0.4 * Math.max(0, nx * SUN[0] + nz * SUN[2]) / 0.6;
}

// То же без ступеней — для круглого: свет плавно идёт по нормали.
export function sunSoft(nx, ny, nz) {
  const side = 0.6 + 0.4 * Math.max(0, nx * SUN[0] + nz * SUN[2]) / 0.6;
  return ny >= 0 ? side + (1 - side) * ny : side + (0.45 - side) * -ny;
}
// Круглое в помещении.
export const roundShade = (nx, ny, nz) => { const side = 0.72 + 0.12 * nx * nx; return ny >= 0 ? side + (1 - side) * ny : side + (0.5 - side) * -ny; };

// Тень грани в помещении: верх светлее, бока по-разному — иначе коробки сливаются.
export const boxShade = (nx, ny, nz) => (ny > 0.5 ? 1 : ny < -0.5 ? 0.5 : nx !== 0 ? 0.84 : 0.72);

export const mixHex = (c, to, k) => {
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255, r2 = (to >> 16) & 255, g2 = (to >> 8) & 255, b2 = to & 255;
  return (Math.round(r + (r2 - r) * k) << 16) | (Math.round(g + (g2 - g) * k) << 8) | Math.round(b + (b2 - b) * k);
};
export const scaleHex = (c, k) => (Math.min(255, Math.round(((c >> 16) & 255) * k)) << 16) | (Math.min(255, Math.round(((c >> 8) & 255) * k)) << 8) | Math.min(255, Math.round((c & 255) * k));

const LAT = {};      // решётки углов скруглённых коробок по числу сегментов

export class Geo {
  constructor(xf = null, lo = false) {
    this.xf = xf || { ox: 0, oz: 0, r: 0 };
    this.p = []; this.n = []; this.c = []; this.i = [];
    this.count = 0;
    this.pr = [];      // детали для раскладки по клеткам (lod.js): начало в индексах, ближняя и дальняя граница (0 — нет)
    this.hold = false; // грани, что добавляются сейчас, — части одной детали
    this.lo = lo ? new Geo(this.xf) : null;      // упрощённые детали, которые рисуются вдали вместо подробных
    this.bev = 0;      // ширина фаски у коробок cbox, м (0 — без фаски): мебель — с фаской, стены — без
  }

  // Деталь: всё, что добавит fn, — одно целое, видное на расстояниях от near до far.
  part(near, far, fn) {
    if (this.hold) { fn(); return; }
    this.pr.push(this.i.length, near, far);
    this.hold = true; fn(); this.hold = false;
  }
  // Деталь с упрощением: ближе d — full, дальше — lite (пишет в Geo, который ему дадут).
  pair(d, full, lite) {
    if (!this.lo) { this.part(0, 0, full); return; }
    const far = step(d);
    this.part(0, far, full);
    this.lo.xf = this.xf;
    this.lo.part(far, 0, () => lite(this.lo));
  }

  // Четырёхугольник a-b-c-d по кругу с нормалью (nx, ny, nz) в своих осях. Свет вершин la…ld: 0…1, либо −1 —
  // «улица»: тогда свет берётся по нормали в мире. Порядок вершин сохраняется (по нему потом находят стёкла),
  // сторона грани задаётся порядком индексов.
  quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, col, la, lb, lc, ld, layer = 0) {
    const { ox, oz, r } = this.xf, p = this.p, k = this.count;
    if (!this.hold) this.pr.push(this.i.length, 0, 0);
    const wnx = rotX(nx, nz, r), wnz = rotZ(nx, nz, r);
    const X0 = ox + rotX(ax, az, r), Z0 = oz + rotZ(ax, az, r), X1 = ox + rotX(bx, bz, r), Z1 = oz + rotZ(bx, bz, r);
    const X2 = ox + rotX(cx, cz, r), Z2 = oz + rotZ(cx, cz, r), X3 = ox + rotX(dx, dz, r), Z3 = oz + rotZ(dx, dz, r);
    p.push(X0, ay, Z0, X1, by, Z1, X2, cy, Z2, X3, dy, Z3);
    const ux = X1 - X0, uy = by - ay, uz = Z1 - Z0, vx = X2 - X0, vy = cy - ay, vz = Z2 - Z0;
    const flip = (uy * vz - uz * vy) * wnx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * wnz < 0;
    if (flip) this.i.push(k, k + 2, k + 1, k, k + 3, k + 2); else this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
    const N = this.n, bnx = Math.round(wnx * 127), bny = Math.round(ny * 127), bnz = Math.round(wnz * 127);
    N.push(bnx, bny, bnz, layer, bnx, bny, bnz, layer, bnx, bny, bnz, layer, bnx, bny, bnz, layer);
    const cr = (col >> 16) & 255, cg = (col >> 8) & 255, cb = col & 255, C = this.c;
    const sun = la < 0 ? sunShade(wnx, ny, wnz) : 0;
    const L = (l) => Math.max(0, Math.min(255, Math.round((l < 0 ? sun : l) * 255)));
    C.push(cr, cg, cb, L(la), cr, cg, cb, L(lb), cr, cg, cb, L(lc), cr, cg, cb, L(ld));
    this.count += 4;
    return k;
  }

  // Коробка по границам. mask — какие грани нужны: 1 −x, 2 +x, 4 −y, 8 +y, 16 −z, 32 +z (в своих осях).
  // light — число (−1 — улица), либо функция (nx, ny, nz) → свет грани.
  box(x0, x1, y0, y1, z0, z1, col, layer = 0, light = -1, mask = 63) {
    if (!this.hold) { this.part(0, 0, () => this.box(x0, x1, y0, y1, z0, z1, col, layer, light, mask)); return; }
    const f = typeof light === 'function' ? light : null, l = (nx, ny, nz) => (f ? f(nx, ny, nz) : light);
    let v;
    if (mask & 1) { v = l(-1, 0, 0); this.quad(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, col, v, v, v, v, layer); }
    if (mask & 2) { v = l(1, 0, 0); this.quad(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1, 1, 0, 0, col, v, v, v, v, layer); }
    if (mask & 4) { v = l(0, -1, 0); this.quad(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, col, v, v, v, v, layer); }
    if (mask & 8) { v = l(0, 1, 0); this.quad(x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0, 0, 1, 0, col, v, v, v, v, layer); }
    if (mask & 16) { v = l(0, 0, -1); this.quad(x0, y0, z0, x0, y1, z0, x1, y1, z0, x1, y0, z0, 0, 0, -1, col, v, v, v, v, layer); }
    if (mask & 32) { v = l(0, 0, 1); this.quad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, col, v, v, v, v, layer); }
  }

  // Коробка по середине и размерам; с фаской, если задана bev.
  cbox(x, y, z, sx, sy, sz, col, layer = 0, light = -1, mask = 63) {
    if (this.bev > 0) this.rbox(x - sx / 2, x + sx / 2, y - sy / 2, y + sy / 2, z - sz / 2, z + sz / 2, col, layer, light, mask, this.bev);
    else this.box(x - sx / 2, x + sx / 2, y - sy / 2, y + sy / 2, z - sz / 2, z + sz / 2, col, layer, light, mask);
  }

  // Коробка со скруглёнными рёбрами радиуса rad (у тонкой — не больше 0,4 толщины): маленький радиус — фаска
  // в один сегмент, большой (матрас, подушка, кузов) — в два. У каждого угла — решётка точек на восьмушке шара
  // (cornerLattice); нормаль и свет вершины — по её направлению, поэтому свет по ребру переходит плавно. Грань,
  // которой нет в mask (стоит на полу, прижата к соседней), скругления не даёт: коробка доходит до неё ровно.
  rbox(x0, x1, y0, y1, z0, z1, col, layer = 0, light = -1, mask = 63, rad = 0.012) {
    const r = Math.min(rad, 0.4 * Math.min(x1 - x0, y1 - y0, z1 - z0));
    // мелочь и тонкое (корешки книг, ручки, накладки, филёнки и полки тоньше 3 см) остаётся простой коробкой:
    // скругления в сантиметр на них не разглядеть, а треугольников почти вчетверо больше
    if (!(r >= 0.011) || Math.max(x1 - x0, y1 - y0, z1 - z0) < 0.16) { this.box(x0, x1, y0, y1, z0, z1, col, layer, light, mask); return; }
    // скругление уже точки — простая коробка тех же размеров
    this.pair(r * 900, () => this.round(x0, x1, y0, y1, z0, z1, col, layer, light, mask, r), (g) => g.box(x0, x1, y0, y1, z0, z1, col, layer, light, mask));
  }

  round(x0, x1, y0, y1, z0, z1, col, layer, light, mask, r) {
    const lo = [x0, y0, z0], hi = [x1, y1, z1];
    const seg = r > 0.03 ? 2 : 1, L = LAT[seg] || (LAT[seg] = cornerLattice(seg)), n = L.dirs.length;
    const has = (a, pos) => (mask >> (a * 2 + (pos ? 1 : 0))) & 1;
    const f = typeof light === 'function' ? light : null, { ox, oz, r: rot } = this.xf, k = this.count, P = this.p, N = this.n, C = this.c;
    const cr = (col >> 16) & 255, cg = (col >> 8) & 255, cb = col & 255, pts = [];
    for (let c = 0; c < 8; c++) {
      const sg = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1];
      for (const d of L.dirs) {
        const v = [0, 0, 0], nv = [0, 0, 0];
        for (let b = 0; b < 3; b++) {
          const pos = sg[b] > 0;
          if (has(b, pos)) { nv[b] = d[b] * sg[b]; v[b] = (pos ? hi[b] - r : lo[b] + r) + nv[b] * r; } else v[b] = pos ? hi[b] : lo[b];
        }
        const nl = Math.hypot(nv[0], nv[1], nv[2]);
        if (nl > 1e-6) { nv[0] /= nl; nv[1] /= nl; nv[2] /= nl; } else { nv[0] = d[0] * sg[0]; nv[1] = d[1] * sg[1]; nv[2] = d[2] * sg[2]; }
        const wnx = rotX(nv[0], nv[2], rot), wnz = rotZ(nv[0], nv[2], rot);
        // свет грани задан по осям — между гранями смешиваем по квадратам долей нормали
        const l = f ? nv[0] * nv[0] * f(sg[0], 0, 0) + nv[1] * nv[1] * f(0, sg[1], 0) + nv[2] * nv[2] * f(0, 0, sg[2]) : light;
        P.push(ox + rotX(v[0], v[2], rot), v[1], oz + rotZ(v[0], v[2], rot));
        N.push(Math.round(wnx * 127), Math.round(nv[1] * 127), Math.round(wnz * 127), layer);
        C.push(cr, cg, cb, Math.max(0, Math.min(255, Math.round((l < 0 ? sunShade(wnx, nv[1], wnz) : l) * 255))));
        pts.push(v);
      }
    }
    this.count += 8 * n;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2, I = this.i;
    const tri = (i, j, l) => {
      const a = pts[i], b = pts[j], c = pts[l], ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const out = (uy * vz - uz * vy) * ((a[0] + b[0] + c[0]) / 3 - cx) + (uz * vx - ux * vz) * ((a[1] + b[1] + c[1]) / 3 - cy) + (ux * vy - uy * vx) * ((a[2] + b[2] + c[2]) / 3 - cz);
      if (out >= 0) I.push(k + i, k + j, k + l); else I.push(k + i, k + l, k + j);
    };
    const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
    const V = (c, ijk) => c * n + L.id(ijk[0], ijk[1]);
    const on = (a, b, t) => { const v = [0, 0, 0]; v[a] = seg - t; v[b] = t; return v; };      // t шагов по дуге от оси a к оси b
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3, c = (a + 2) % 3, ba = 1 << a, bb = 1 << b, bc = 1 << c;
      for (const sa of [0, ba]) if (has(a, sa)) quad(V(sa, on(a, b, 0)), V(sa | bb, on(a, b, 0)), V(sa | bb | bc, on(a, b, 0)), V(sa | bc, on(a, b, 0)));
      for (const sb of [0, bb]) for (const sc of [0, bc]) if (has(b, sb) && has(c, sc)) { const c0 = sb | sc, c1 = c0 | ba; for (let t = 0; t < seg; t++) quad(V(c0, on(b, c, t)), V(c1, on(b, c, t)), V(c1, on(b, c, t + 1)), V(c0, on(b, c, t + 1))); }
    }
    for (let c = 0; c < 8; c++) if (has(0, c & 1) && has(1, c & 2) && has(2, c & 4)) for (const t of L.tris) tri(c * n + t[0], c * n + t[1], c * n + t[2]);
  }

  // Свет вершины круглого: light — число < 0 (улица), число (свет помещения) или функция (nx, ny, nz).
  shade(light, nx, ny, nz) {
    if (typeof light === 'function') return light(nx, ny, nz);
    if (light >= 0) return light * roundShade(nx, ny, nz);
    const r = this.xf.r;
    return sunSoft(rotX(nx, nz, r), ny, rotZ(nx, nz, r));
  }

  // Призма вдоль оси ax (0 — x, 1 — y, 2 — z) со скруглённым сечением, вписанная в коробку с серединой (x, y, z)
  // и размерами (sx, sy, sz). rad — радиус скругления углов сечения (больше половины стороны — выйдет цилиндр),
  // k — сколько граней на угол, taper — во сколько раз дальний конец уже ближнего (конус, абажур, ствол),
  // caps: 1 — ближний торец, 2 — дальний. Свет считается по вершинам: грани не видны ступенями.
  prism(ax, x, y, z, sx, sy, sz, col, layer = 0, light = -1, rad = 1e9, k = 2, taper = 1, caps = 3) {
    if (!this.hold) {
      const a = (g, q) => g.prism(ax, x, y, z, sx, sy, sz, col, layer, light, rad, q, taper, caps), s = [sx, sy, sz], q = Math.min(rad, s[(ax + 1) % 3] / 2, s[(ax + 2) % 3] / 2);
      // граней вдвое меньше — когда разница контура (0,08 радиуса) меньше точки
      if (k > 2) this.pair(q * 0.08 * 800, () => a(this, k), (g) => a(g, 2)); else this.part(0, 0, () => a(this, k));
      return;
    }
    const S = [sx, sy, sz], C = [x, y, z], pa = (ax + 1) % 3, pb = (ax + 2) % 3, ha = S[pa] / 2, hb = S[pb] / 2, len = S[ax];
    const r = Math.min(rad, ha, hb), ring = [];
    for (let c = 0; c < 4; c++) {
      const ca = (c === 0 || c === 3 ? 1 : -1) * (ha - r), cb = (c < 2 ? 1 : -1) * (hb - r);
      for (let i = 0; i <= k; i++) {
        const a = (c + i / k) * Math.PI / 2, co = Math.cos(a), si = Math.sin(a);
        const q = [ca + co * r, cb + si * r, co, si], last = ring[ring.length - 1];
        if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 1e-6) ring.push(q);      // у круга углы смыкаются: вершина одна
      }
    }
    if (Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) < 1e-6) ring.pop();
    const P = (q, t, sc) => { const v = [0, 0, 0]; v[ax] = C[ax] + t * len; v[pa] = C[pa] + q[0] * sc; v[pb] = C[pb] + q[1] * sc; return v; };
    const Nv = (na, nb) => { const v = [0, 0, 0]; v[pa] = na; v[pb] = nb; return v; };
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const q0 = ring[i], q1 = ring[(i + 1) % n];
      if (Math.hypot(q1[0] - q0[0], q1[1] - q0[1]) < 1e-5) continue;
      const a = P(q0, -0.5, 1), b = P(q1, -0.5, 1), c = P(q1, 0.5, taper), d = P(q0, 0.5, taper);
      const n0 = Nv(q0[2], q0[3]), n1 = Nv(q1[2], q1[3]), nm = Nv(q0[2] + q1[2], q0[3] + q1[3]), l = Math.hypot(nm[0], nm[1], nm[2]) || 1;
      const l0 = this.shade(light, n0[0], n0[1], n0[2]), l1 = this.shade(light, n1[0], n1[1], n1[2]);
      this.quad(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2], nm[0] / l, nm[1] / l, nm[2] / l, col, l0, l1, l1, l0, layer);
    }
    for (const end of [0, 1]) {
      if (!(caps & (end ? 2 : 1))) continue;
      const t = end ? 0.5 : -0.5, sc = end ? taper : 1, nn = [0, 0, 0]; nn[ax] = end ? 1 : -1;
      if (sc < 1e-4) continue;
      const li = this.shade(light, nn[0], nn[1], nn[2]), o = P([0, 0], t, 1);
      // веер от середины; первой тройкой идут середина и две разные вершины — по ней определяется сторона грани
      for (let i = 0; i < n; i += 2) {
        const a = P(ring[i], t, sc), b = P(ring[(i + 1) % n], t, sc), c = i + 2 > n ? b : P(ring[(i + 2) % n], t, sc);
        this.quad(o[0], o[1], o[2], a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], nn[0], nn[1], nn[2], col, li, li, li, li, layer);
      }
    }
  }

  // Шар (эллипсоид) в коробке с серединой (x, y, z) и размерами (sx, sy, sz): n долей по кругу, m поясов.
  // from — с какой широты начинать (−1 — целый, 0 — верхняя половина: купол стоит на y). rough — на сколько
  // (доля радиуса) вершины сдвинуты вразнобой: крона и куст не должны быть гладкими; seed — рисунок сдвигов.
  blob(x, y, z, sx, sy, sz, col, layer = 0, light = -1, n = 8, m = 4, from = -1, rough = 0, seed = 0, lite = false) {
    if (!this.hold) {
      const a = (g, l, k) => g.blob(x, y, z, sx * k, sy * k, sz * k, col, layer, light, n, m, from, rough, seed, l);
      if (n >= 12) this.pair(Math.max(sx, sz) * 35, () => a(this, false, 1), (g) => a(g, true, 1.05)); else this.part(0, 0, () => a(this, false, 1));
      return;
    }
    const b0 = Math.asin(Math.max(-1, Math.min(1, from))), rx = sx / 2, ry = sy / 2, rz = sz / 2;
    const V = (i, j) => {
      const a = ((i % n) / n) * Math.PI * 2, b = b0 + (j / m) * (Math.PI / 2 - b0), cb = Math.cos(b), nx = cb * Math.cos(a), ny = Math.sin(b), nz = cb * Math.sin(a);
      let q = 1;
      if (rough && j > 0 && j < m) { const h = Math.sin((i % n) * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; q = 1 + rough * ((h - Math.floor(h)) * 2 - 1); }
      return [x + nx * rx * q, y + ny * ry * q, z + nz * rz * q, nx, ny, nz];
    };
    // вдали — те же вершины через одну
    const q = lite ? 2 : 1;
    for (let j = 0; j < m; j += q) for (let i = 0; i < n; i += q) {
      const e = Math.min(m, j + q), a = V(i, j), b = V(i + q, j), c = V(i + q, e), d = V(i, e);
      const nx = a[3] + b[3] + c[3] + d[3], ny = a[4] + b[4] + c[4] + d[4], nz = a[5] + b[5] + c[5] + d[5], l = Math.hypot(nx, ny, nz) || 1;
      const L = (v) => this.shade(light, v[3], v[4], v[5]);
      // у полюса две вершины сливаются — первой тройкой идут несовпавшие, иначе не определить сторону грани
      if (j === 0 && from <= -1) this.quad(c[0], c[1], c[2], d[0], d[1], d[2], a[0], a[1], a[2], b[0], b[1], b[2], nx / l, ny / l, nz / l, col, L(c), L(d), L(a), L(b), layer);
      else this.quad(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2], nx / l, ny / l, nz / l, col, L(a), L(b), L(c), L(d), layer);
    }
  }

  get tris() { return this.i.length / 3; }

  finish() {
    return { pos: new Float32Array(this.p), nrm: new Int8Array(this.n), col: new Uint8Array(this.c), idx: new Uint32Array(this.i), tris: this.i.length / 3, pr: this.pr, lo: this.lo ? this.lo.finish() : null };
  }
}

// Отрезок стены [s0, s1], разрезанный проёмами: [{ a, b, o — проём или null }] по порядку. Проём: { a, b, … }.
export function cut(s0, s1, ops) {
  const out = [], list = ops.filter((o) => o.b > s0 + 1e-6 && o.a < s1 - 1e-6).sort((x, y) => x.a - y.a);
  let s = s0;
  for (const o of list) {
    const a = Math.max(s0, o.a), b = Math.min(s1, o.b);
    if (a > s + 1e-6) out.push({ a: s, b: a, o: null });
    if (b > a + 1e-6) out.push({ a, b, o });
    s = Math.max(s, b);
  }
  if (s1 > s + 1e-6) out.push({ a: s, b: s1, o: null });
  return out;
}

// Стена с проёмами как набор сплошных коробок: простенки, подоконные части и перемычки.
// Возвращает [[a, b, y0, y1], …] — отрезок вдоль стены и высоты.
export function wallPieces(s0, s1, y0, y1, ops) {
  const out = [];
  for (const sg of cut(s0, s1, ops)) {
    if (!sg.o) { out.push([sg.a, sg.b, y0, y1]); continue; }
    if (sg.o.y0 > y0 + 1e-6) out.push([sg.a, sg.b, y0, Math.min(y1, sg.o.y0)]);
    if (sg.o.y1 < y1 - 1e-6) out.push([sg.a, sg.b, Math.max(y0, sg.o.y1), y1]);
  }
  return out;
}

// --------------------------------------------------------------------- свет помещения
//
// Свет считается по клеткам пола (CELL × CELL м): от окон он растекается по клеткам своей комнаты и через двери
// в соседние, слабея с каждым шагом; сквозь стены не проходит. Комната без окна и без открытой в свет двери
// остаётся тёмной — туда ходят с фонарём.

const CELL = 0.5, FALL = 0.87, DOORK = 0.72, AMBIENT = 0.045;

export class LightGrid {
  constructor(u0, v0, u1, v1) {
    this.u0 = u0; this.v0 = v0;
    this.w = Math.max(1, Math.ceil((u1 - u0) / CELL - 1e-6)); this.h = Math.max(1, Math.ceil((v1 - v0) / CELL - 1e-6));
    this.room = new Int8Array(this.w * this.h).fill(-1);
    this.L = new Float32Array(this.w * this.h).fill(0);
    this.links = new Set();
  }

  idx(u, v) {
    const i = Math.floor((u - this.u0) / CELL), j = Math.floor((v - this.v0) / CELL);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : i + j * this.w;
  }

  // Комнаты: клетка принадлежит комнате, в чьём прямоугольнике её середина.
  rooms(list) {
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) {
      const u = this.u0 + (i + 0.5) * CELL, v = this.v0 + (j + 0.5) * CELL;
      for (let k = 0; k < list.length; k++) { const r = list[k]; if (u >= r.u0 && u < r.u1 && v >= r.v0 && v < r.v1) { this.room[i + j * this.w] = k; break; } }
    }
  }

  // Источник: окно шириной w на стене (ax, c) с серединой p светит в клетки комнаты у стены.
  source(ax, c, p, w, inward, val) {
    for (let s = p - w / 2 + 0.05; s < p + w / 2; s += CELL * 0.5) {
      const k = ax === 'u' ? this.idx(s, c + inward * 0.45) : this.idx(c + inward * 0.45, s);
      if (k >= 0 && this.room[k] >= 0 && this.L[k] < val) this.L[k] = val;
    }
  }

  // Дверь или проём: свет проходит между клетками по обе стороны стены.
  link(ax, c, p, w) {
    for (let s = p - w / 2 + 0.05; s < p + w / 2; s += CELL * 0.5) {
      const a = ax === 'u' ? this.idx(s, c - 0.3) : this.idx(c - 0.3, s), b = ax === 'u' ? this.idx(s, c + 0.3) : this.idx(c + 0.3, s);
      if (a >= 0 && b >= 0 && a !== b) { this.links.add(a * 65536 + b); this.links.add(b * 65536 + a); }
    }
  }

  solve() {
    const { w, h, L, room } = this;
    for (let pass = 0; pass < 60; pass++) {
      let ch = false;
      for (let dir = 0; dir < 2; dir++) {
        for (let n = 0; n < w * h; n++) {
          const k = dir ? w * h - 1 - n : n;
          if (room[k] < 0) continue;
          const i = k % w, j = (k - i) / w;
          let best = L[k];
          for (let q = 0; q < 4; q++) {
            const ni = i + (q === 0 ? 1 : q === 1 ? -1 : 0), nj = j + (q === 2 ? 1 : q === 3 ? -1 : 0);
            if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
            const m = ni + nj * w;
            if (room[m] < 0) continue;
            const v = room[m] === room[k] ? L[m] * FALL : this.links.has(m * 65536 + k) ? L[m] * FALL * DOORK : 0;
            if (v > best) best = v;
          }
          if (best > L[k] + 1e-4) { L[k] = best; ch = true; }
        }
      }
      if (!ch) break;
    }
    for (let k = 0; k < w * h; k++) if (room[k] >= 0 && L[k] < AMBIENT) L[k] = AMBIENT;
  }

  // Свет в точке комнаты ri: среднее по соседним клеткам той же комнаты (чужие и стены не в счёт).
  at(u, v, ri) {
    const fx = (u - this.u0) / CELL - 0.5, fy = (v - this.v0) / CELL - 0.5, i0 = Math.floor(fx), j0 = Math.floor(fy), tx = fx - i0, ty = fy - j0;
    let sum = 0, ws = 0;
    for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) {
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= this.w || j >= this.h) continue;
      const k = i + j * this.w;
      if (this.room[k] !== ri) continue;
      const wgt = (di ? tx : 1 - tx) * (dj ? ty : 1 - ty) + 1e-4;
      sum += this.L[k] * wgt; ws += wgt;
    }
    if (ws > 0) return sum / ws;
    const k = this.idx(u, v);
    return k >= 0 && this.room[k] >= 0 ? this.L[k] : AMBIENT;
  }

  // Свет в точке без оглядки на комнату (для вещей и рук): ближайшая клетка.
  near(u, v) {
    const k = this.idx(u, v);
    return k >= 0 && this.room[k] >= 0 ? this.L[k] : -1;
  }

  // Для главного потока: байты света и где решётка стоит.
  pack(xf, y0, y1) {
    const L = new Uint8Array(this.w * this.h);
    for (let k = 0; k < L.length; k++) L[k] = this.room[k] < 0 ? 0 : Math.max(1, Math.min(255, Math.round(this.L[k] * 255)));
    return { u0: this.u0, v0: this.v0, w: this.w, h: this.h, cell: CELL, y0, y1, L, ox: xf.ox, oz: xf.oz, r: xf.r };
  }
}

// Внутренняя грань стены комнаты с проёмами.
//   ax — вдоль какой оси идёт стена; c — где стоит её грань; s0…s1 — отрезок; y0…y1 — высоты; nrm — куда смотрит
//   грань по другой оси (+1 или −1); ops — проёмы [{ a, b, y0, y1, ext — проём в наружной стене (откосы даёт фасад) }];
//   L(u, v) — свет; depth — на сколько стена уходит за грань до своей оси (на эту глубину делаются откосы и порог).
export function wallFace(geo, { ax, c, s0, s1, y0, y1, nrm, ops = [], col, layer = 0, L, depth = 0.05, floorCol = col, floorLayer = 0, k = 1, seg = 1.2, revCol = col, revLayer = layer }) {
  const P = (s, y, out) => (ax === 'u' ? [s, y, c + out] : [c + out, y, s]);
  const nx = ax === 'u' ? 0 : nrm, nz = ax === 'u' ? nrm : 0;
  const lit = (s, y) => { const q = P(s, y, nrm * 0.25); return L(q[0], q[2]) * k * (y - y0 < 0.3 ? 0.9 : y1 - y < 0.3 ? 0.82 : 1); };
  const rect = (a, b, ya, yb) => {
    const n = Math.max(1, Math.ceil((b - a) / seg)), rows = yb - ya > 1.8 && seg < 5 ? [ya, ya + (yb - ya) * 0.5, yb] : [ya, yb];
    for (let i = 0; i < n; i++) {
      const sa = a + ((b - a) * i) / n, sb = a + ((b - a) * (i + 1)) / n;
      for (let j = 0; j + 1 < rows.length; j++) {
        const p0 = P(sa, rows[j], 0), p1 = P(sb, rows[j], 0), p2 = P(sb, rows[j + 1], 0), p3 = P(sa, rows[j + 1], 0);
        geo.quad(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2], nx, 0, nz, col, lit(sa, rows[j]), lit(sb, rows[j]), lit(sb, rows[j + 1]), lit(sa, rows[j + 1]), layer);
      }
    }
  };
  for (const sg of cut(s0, s1, ops)) {
    const o = sg.o;
    if (!o) { rect(sg.a, sg.b, y0, y1); continue; }
    const oy0 = y0 + o.y0, oy1 = Math.min(y1, y0 + o.y1);
    if (o.y0 > 1e-3) rect(sg.a, sg.b, y0, oy0);
    if (oy1 < y1 - 1e-3) rect(sg.a, sg.b, oy1, y1);
    if (o.ext) continue;      // проём в наружной стене: откосы и порог рисует фасад
    const lm = lit((sg.a + sg.b) / 2, y0 + 1) * 0.9, back = -nrm * depth;
    // порог: полоска пола под стеной
    if (o.y0 < 1e-3) {
      const p0 = P(sg.a, y0, 0), p1 = P(sg.b, y0, 0), p2 = P(sg.b, y0, back), p3 = P(sg.a, y0, back);
      geo.quad(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2], 0, 1, 0, floorCol, lm, lm, lm, lm, floorLayer);
    }
    // откосы и верх проёма; подоконник — если проём начинается не от пола
    for (const [s, sgn] of [[sg.a, 1], [sg.b, -1]]) {
      if ((sgn > 0 && Math.abs(s - o.a) > 1e-3) || (sgn < 0 && Math.abs(s - o.b) > 1e-3)) continue;
      const p0 = P(s, oy0, 0), p1 = P(s, oy0, back), p2 = P(s, oy1, back), p3 = P(s, oy1, 0);
      geo.quad(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2], ax === 'u' ? sgn : 0, 0, ax === 'u' ? 0 : sgn, revCol, lm, lm, lm, lm, revLayer);
    }
    if (oy1 < y1 - 1e-3) {
      const p0 = P(sg.a, oy1, 0), p1 = P(sg.b, oy1, 0), p2 = P(sg.b, oy1, back), p3 = P(sg.a, oy1, back);
      geo.quad(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2], 0, -1, 0, revCol, lm * 0.8, lm * 0.8, lm * 0.8, lm * 0.8, revLayer);
    }
    if (o.y0 > 1e-3) {
      const p0 = P(sg.a, oy0, 0), p1 = P(sg.b, oy0, 0), p2 = P(sg.b, oy0, back), p3 = P(sg.a, oy0, back);
      geo.quad(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2], 0, 1, 0, revCol, lm, lm, lm, lm, revLayer);
    }
  }
}

// Пол или потолок: прямоугольник плитками не больше метра, свет — в каждой вершине.
export function flatFace(geo, u0, u1, v0, v1, y, up, col, layer, L, k = 1) {
  const nu = Math.max(1, Math.ceil((u1 - u0) / 1.0)), nv = Math.max(1, Math.ceil((v1 - v0) / 1.0));
  const l = (u, v) => L(Math.min(u1 - 0.15, Math.max(u0 + 0.15, u)), Math.min(v1 - 0.15, Math.max(v0 + 0.15, v))) * k;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = u0 + ((u1 - u0) * i) / nu, b = u0 + ((u1 - u0) * (i + 1)) / nu, c = v0 + ((v1 - v0) * j) / nv, d = v0 + ((v1 - v0) * (j + 1)) / nv;
    geo.quad(a, y, c, a, y, d, b, y, d, b, y, c, 0, up ? 1 : -1, 0, col, l(a, c), l(a, d), l(b, d), l(b, c), layer);
  }
}

// Развести грани, лежащие в одной плоскости. Модели собраны из коробок, и там, где у двух коробок совпадает
// грань (колесо вровень с бортом, накладка вровень с дверцей), видеокарта не знает, какую рисовать, — поверхность
// рябит. Грань меньшей коробки выдвигается наружу на d: мелкая деталь остаётся видна поверх крупной.
// boxes — [x, y, z, sx, sy, sz, …] (середина и размеры), правятся на месте; fixed — соседи, которые не двигаются.
export function unclash(boxes, fixed = [], d = 0.002) {
  const vol = (b) => b[3] * b[4] * b[5];
  for (let pass = 0; pass < 8; pass++) {
    let any = false;
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      for (let j = -fixed.length; j < i; j++) {
        const b = j < 0 ? fixed[-j - 1] : boxes[j];
        for (let ax = 0; ax < 3; ax++) {
          const p = (ax + 1) % 3, q = (ax + 2) % 3;
          const wp = Math.min(a[p] + a[p + 3] / 2, b[p] + b[p + 3] / 2) - Math.max(a[p] - a[p + 3] / 2, b[p] - b[p + 3] / 2);
          if (wp <= 0.004) continue;
          const wq = Math.min(a[q] + a[q + 3] / 2, b[q] + b[q + 3] / 2) - Math.max(a[q] - a[q + 3] / 2, b[q] - b[q + 3] / 2);
          if (wq <= 0.004 || wp * wq < 0.0004) continue;
          for (let s = -1; s <= 1; s += 2) {
            if (Math.abs(a[ax] + s * a[ax + 3] / 2 - b[ax] - s * b[ax + 3] / 2) > d * 0.45) continue;
            const m = j < 0 || vol(a) <= vol(b) ? a : b;
            m[ax + 3] += d; m[ax] += s * d / 2; any = true;
          }
        }
      }
    }
    if (!any) break;
  }
  return boxes;
}
