import { TEX } from './consts.js';

// Раскладка индексов куска города по клеткам пространства и по дальности (рисует engine/js/ranged.js).
// Чистый модуль: работает в воркере и на главном потоке.
//
// Деталь (коробка, цилиндр, шар, отдельная грань) целиком принадлежит клетке, где её середина. Мелкая деталь дальше
// своей границы не рисуется — она меньше точки экрана; скруглённая коробка и круглое вдали заменяются простыми
// (их собирает Geo, см. lo). Вершины остаются на своих местах: по ним прячут стёкла и силуэты домов.

// Упрощать ли дальнее. false — только раскладка по клеткам: картинка та же до точки, треугольников больше.
export const LOD = true;
const DROP = 800;                                     // во сколько раз дальше своего размера деталь перестаёт рисоваться: 1/800 рад — меньше точки в шлеме
const STEPS = [12, 20, 30, 45, 65, 90, 130];          // границы дальности, м
export const FAR = 1e9;
const FOG = 330;                                      // дальше — сплошная дымка (game.js: fog.far днём), низкое в ней неотличимо от земли

// Ближайшая граница не ближе d.
export const step = (d) => { for (const s of STEPS) if (d <= s) return s; return FAR; };

// Размеры клеток: двор, каркас дома, помещение, дальний план — по земле и по высоте.
const CELL = { site: [16, 1e4], frame: [12, 1e4], far: [96, 1e4], unit: [4, 1e4] };

export function cluster(chunk) {
  const g = chunk.geo, lo = g.lo, kind = CELL[chunk.key.split(':')[0]] ? chunk.key.split(':')[0] : 'unit', [cs, ch] = CELL[kind];
  const nv = g.pos.length / 3;
  const join = (T, a, b) => { const o = new T(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
  const pos = lo ? join(Float32Array, g.pos, lo.pos) : g.pos, cells = new Map();
  // раскладка: клетка → границы → индексы
  const put = (idx, pr, shift) => {
    for (let p = 0; p < pr.length; p += 3) {
      const i0 = pr[p], i1 = p + 3 < pr.length ? pr[p + 3] : idx.length;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      const tri = [];
      for (let i = i0; i < i1; i += 3) {
        const a = (idx[i] + shift) * 3, b = (idx[i + 1] + shift) * 3, c = (idx[i + 2] + shift) * 3;
        // вырожденный треугольник (полюс шара, веер торца): рисовать в нём нечего
        const same = (u, v) => pos[u] === pos[v] && pos[u + 1] === pos[v + 1] && pos[u + 2] === pos[v + 2];
        if (same(a, b) || same(b, c) || same(a, c)) continue;
        tri.push(a / 3, b / 3, c / 3);
        for (const v of [a, b, c]) {
          const x = pos[v], y = pos[v + 1], z = pos[v + 2];
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
        }
      }
      if (!tri.length) continue;
      const d = [x1 - x0, y1 - y0, z1 - z0].sort((a, b) => b - a), size = Math.sqrt(d[0] * d[1]);
      let far = LOD ? step(size * DROP) : FAR;
      if (pr[p + 2]) far = Math.min(far, pr[p + 2]);
      if (LOD && far === FAR && kind === 'far' && y1 < 3) far = -FOG;
      if (far >= 0 && far <= pr[p + 1]) continue;
      const big = Math.max(x1 - x0, z1 - z0) > cs * 1.5;
      // стёкла изнутри — отдельными клетками: у них особая раскраска, их можно рисовать своим вызовом (geo.inner)
      const clear = g.nrm[idx[i0] * 4 + 3] === TEX.glassIn && !shift;
      const low = kind === 'far' && y1 < 3;      // дальний план: низкое (разметка, бордюры) — отдельно от домов, у него своя граница
      const X = Math.floor((x0 + x1) / 2 / cs), Z = Math.floor((z0 + z1) / 2 / cs), key = (clear ? 'i' : low ? 'l' : '') + (big ? 'big' : `${X}:${Math.floor((y0 + y1) / 2 / ch)}:${Z}`);
      let c = cells.get(key);
      if (!c) cells.set(key, c = { clear, low: low ? (big ? 2 : 1) : 0, X, Z, b: [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity], s: new Map() });
      const B = c.b;
      B[0] = Math.min(B[0], x0); B[1] = Math.max(B[1], x1); B[2] = Math.min(B[2], y0); B[3] = Math.max(B[3], y1); B[4] = Math.min(B[4], z0); B[5] = Math.max(B[5], z1);
      const sk = `${pr[p + 1]}:${far}`;
      let s = c.s.get(sk);
      if (!s) c.s.set(sk, s = { near: pr[p + 1], far, hi: pr[p + 2] ? 1 : 0, idx: [] });
      // земля лежит слоями (асфальт, тротуар, газон): верхний слой — первым, чтобы нижние под ним не раскрашивались
      if (low) (s.top || (s.top = [])).push({ y: y1, tri }); else for (const v of tri) s.idx.push(v);
    }
  };
  put(g.idx, g.pr, 0);
  if (lo) put(lo.idx, lo.pr, nv);
  // порядок кусков в клетке: вдали нужные упрощения, общее, подробное вблизи — чтобы нужное шло подряд
  const reach = (s) => (s.far < 0 ? FAR : s.far), rank = (s) => (s.near > 0 ? 0 : s.hi ? 2 : 1), out = [], box = [], first = [0], seg = [];
  // клетки подряд — соседние: вдали они рисуются без сортировки, и видимые сливаются в немногие куски
  let last = 0;      // с какой клетки идёт земля дальнего плана: она рисуется после домов
  const inner = { cell: 0, at: 0 };      // с какой клетки и с какого индекса идут стёкла изнутри: они в конце
  for (const c of [...cells.values()].sort((a, b) => a.clear - b.clear || a.low - b.low || a.X - b.X || a.Z - b.Z)) {
    if (!c.clear) inner.cell = first.length;
    if (!c.low) last = first.length;
    box.push(...c.b);
    for (const s of [...c.s.values()].sort((a, b) => rank(a) - rank(b) || b.near - a.near || reach(b) - reach(a))) {
      if (s.top) for (const t of s.top.sort((a, b) => b.y - a.y)) for (const v of t.tri) s.idx.push(v);
      seg.push(out.length, s.idx.length, s.near, s.far);
      for (const v of s.idx) out.push(v);
    }
    first.push(seg.length / 4);
    if (!c.clear) inner.at = out.length;
  }
  chunk.geo = {
    pos, nrm: lo ? join(Int8Array, g.nrm, lo.nrm) : g.nrm, col: lo ? join(Uint8Array, g.col, lo.col) : g.col,
    idx: pos.length / 3 <= 65535 ? new Uint16Array(out) : new Uint32Array(out), tris: g.tris,
    cells: { box: new Float32Array(box), first: new Uint32Array(first), seg: new Float32Array(seg), last, sort: kind === 'far' ? 150 : FAR }, inner,
  };
  return chunk;
}
