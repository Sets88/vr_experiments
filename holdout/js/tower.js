import { CURB, TEX } from './consts.js';

// Высотка Glass mile — шестой особый квартал (special.js): тринадцать этажей и крыша, откуда видно весь город. Чистый
// модуль: только план башни; прибор на крыше, парашют и силуэт в дымке — lookout.js и game.js.
//
// Лестницы стоят то у западной, то у восточной стены, и каждый этаж приходится пересекать. Где лестница обрушена —
// другой путь: с балкона по пожарной лестнице (3 → 5 и 12 → крыша), по карнизу вокруг стены поперёк этажа (6), по шахте
// лифта (8 → 10). На 4-й и 9-й этажи попадают только сверху: там добыча. Лаз — всегда w (запад) или e (восток).

export const T = { n: 13, h: 3.4, x0: -11, x1: 11, z0: -1, z1: 21, th: 0.25, zs: 7, ze: 13, sx: [6.5, 8.3] };
export const TY = (f) => CURB + f * T.h;
export const LINKS = { 0: 'w', 1: 'e', 2: 'w', 4: 'w', 5: 'e', 6: 'w', 7: 'e', 9: 'e', 10: 'w', 11: 'e' };      // этаж → где лестница на следующий
export const VIEW = { x: 6, z: -0.1 };      // прибор у северного края крыши
export const TOP = TY(T.n) + 34;
const S = 1.2, BAY = (T.x1 - T.x0) / 6, K = [0.6, 0.5, 0.12, 0.45, 0.35, 0.5, 0.45, 0.3, 0.07, 0.25, 0.55, 0.14, 0.5];

export function tower(L) {
  const r = L.r, { x0, x1, z0, z1, th, zs, ze } = T, C = TEX.concrete, M = TEX.metal, WALL = 0x9aa3ab, GL = 0x3f5f78, RAIL = 0x5a6068;
  L.quad(-17, 17, -7, 27, CURB + 0.012, 0x8f8d86, TEX.slab);
  const lane = (s) => (s === 'w' ? [-T.sx[1], -T.sx[0]] : T.sx);
  // плита этажа f с дырами [x0, x1, z0, z1]
  const slab = (f, holes) => {
    const y = TY(f), k = f === T.n ? -1 : K[f], put = (a, b, c, d) => { if (b - a > 0.01 && d - c > 0.01) L.box(a, b, y - th, y, c, d, 0x85857f, C, k); };
    let x = x0;
    for (const h of holes.sort((a, b) => a[0] - b[0])) { put(x, h[0], z0, z1); put(h[0], h[1], z0, h[2]); put(h[0], h[1], h[3], z1); x = h[1]; }
    put(x, x1, z0, z1);
  };
  // Наружная стена этажа: шесть пролётов. kinds — что в пролёте: 'd' — проём до пола, 'w' — глухой; остальные — окно,
  // разбитое или с тёмным стеклом.
  const side = (f, ax, c, dir, kinds) => {
    const y = TY(f), H = y + T.h - th, a0 = ax === 'x' ? x0 : z0, k = K[f], t = 0.2;
    const b = (p0, p1, ya, yb, col, tex, w = t, solid = true) => { const q0 = dir > 0 ? c - w : c, q1 = dir > 0 ? c : c + w; if (ax === 'x') L.box(p0, p1, ya, yb, q0, q1, col, tex, k, solid); else L.box(q0, q1, ya, yb, p0, p1, col, tex, k, solid); };
    b(a0, a0 + BAY * 6, H - 0.35, H, WALL, C);
    for (let i = 0; i < 6; i++) {
      const p = a0 + i * BAY, e = p + BAY, w = kinds[i];
      if (w === 'w') { b(p, e, y, H - 0.35, WALL, C); continue; }
      b(p, p + 0.18, y, H - 0.35, WALL, C); b(e - 0.18, e, y, H - 0.35, WALL, C);
      if (w === 'd') continue;
      b(p + 0.18, e - 0.18, y, y + 0.85, WALL, C);
      if (r.chance(f ? 0.5 : 0.2)) b(p + 0.18, e - 0.18, y + 0.85, H - 0.35, GL, TEX.glass, 0.08);
    }
  };
  const rail = (a, b, y, c, d) => L.box(a, b, y, y + 1, c, d, RAIL, M, -1);
  for (let f = 0; f < T.n; f++) {
    const y = TY(f), H = y + T.h - th, k = K[f], link = LINKS[f], holes = [];
    // дыра в полу этажа — над лестницей, что приходит снизу
    if (f && LINKS[f - 1]) { const [a, b] = lane(LINKS[f - 1]); holes.push([a, b, zs, ze]); for (const x of [a - 0.08, b]) L.box(x, x + 0.08, y, y + 1, zs, ze, RAIL, M, k); L.box(a, b, y, y + 1, zs - 0.08, zs, RAIL, M, k); }
    const shaft = f === 9 || f === 10;
    if (shaft) holes.push([-S, S, 10 - S, 10 + S]);
    if (f) slab(f, holes);
    L.shade(x0, x1, y - th, H, z0, z1, k);
    const Kn = { n: ['', '', '', '', '', ''], s: ['', '', '', '', '', ''], w: ['', '', '', '', '', ''], e: ['', '', '', '', '', ''] };
    if (!f) { Kn.n[2] = Kn.n[3] = Kn.s[1] = Kn.s[4] = 'd'; }
    if (f === 3) { Kn.e[1] = 'd'; Kn.e[2] = 'w'; }
    if (f === 4) { Kn.e[1] = Kn.e[2] = Kn.e[3] = 'w'; }
    if (f === 5) Kn.e[2] = 'd';
    if (f === 6) Kn.n[2] = Kn.n[3] = 'd';
    if (f === 12) { Kn.w[3] = 'd'; Kn.w[4] = 'w'; }
    side(f, 'x', z0, -1, Kn.n); side(f, 'x', z1, 1, Kn.s); side(f, 'z', x0, -1, Kn.w); side(f, 'z', x1, 1, Kn.e);
    // лестница вверх: марш между двумя стенками
    if (link) { const [a, b] = lane(link); L.ramp(a, b, zs, ze, y, y + T.h, 0x77777a, 0.22, k); for (const x of [a - 0.1, b]) L.box(x, x + 0.1, y, H, zs + 1.4, ze, 0x8a8a86, C, k); L.box(a, b, y, H, ze, ze + 0.1, 0x8a8a86, C, k); }
    // середина: глухой ствол с дверями лифта; на 8–10 он открыт
    if (f === 8 || f === 9) {
      for (const s of [-1, 1]) L.box(s > 0 ? S : -S - 0.15, s > 0 ? S + 0.15 : -S, y, f === 9 && s > 0 ? TY(10) : H, 10 - S - 0.15, 10 + S + 0.15, 0x6b6f76, C, k);
      L.box(-S, S, y, H, 10 + S, 10 + S + 0.15, 0x6b6f76, C, k);
      if (f === 9) L.box(-S, S, y, H, 10 - S - 0.15, 10 - S, 0x6b6f76, C, k); else L.box(-S, S, y + 2.3, H, 10 - S - 0.15, 10 - S, 0x6b6f76, C, k);
    } else if (f === 10) { L.box(-S - 0.08, -S, y, y + 1, 10 - S, 10 + S, RAIL, M, k); for (const z of [10 - S - 0.08, 10 + S]) L.box(-S, S, y, y + 1, z, z + 0.08, RAIL, M, k); }
    else {
      L.box(-1.35, 1.35, y, H, 8.65, 11.35, 0x6b6f76, C, k);
      for (const s of [-1, 1]) L.box(s * 0.45 - 0.42, s * 0.45 + 0.42, y, y + 2.1, 8.6, 8.65, 0x8d939a, M, k, false);
    }
    // перегородки: за ними прячутся; на 6-м стена делит этаж надвое
    if (f === 6) { L.box(-0.1, 0.1, y, H, z0 + 0.2, 8.65, 0x9c8a7a, TEX.plaster ?? C, k); L.box(-0.1, 0.1, y, H, 11.35, z1 - 0.2, 0x9c8a7a, TEX.plaster ?? C, k); }
    else if (f) for (const [x, a, b] of [[-3.2, z0 + 0.2, 3.9], [3.2, z0 + 0.2, 3.9], [-3.2, 16.4, z1 - 0.2], [3.2, 16.4, z1 - 0.2]]) if (r.chance(0.6)) L.box(x - 0.07, x + 0.07, y, H, a, b, 0xa39a8c, C, k);
  }
  // крыша: лаз с запада, край, мачта, площадка
  const yr = TY(T.n);
  slab(T.n, []); L.roof(x0, x1, z0, z1, yr);
  const edge = (a, b, c, d) => L.box(a, b, yr, yr + 0.9, c, d, WALL, C, -1);
  edge(x0, x1, z0, z0 + 0.2); edge(x0, x1, z1 - 0.2, z1); edge(x1 - 0.2, x1, z0 + 0.2, z1 - 0.2); edge(x0, x0 + 0.2, z0 + 0.2, 14.6); edge(x0, x0 + 0.2, 16.4, z1 - 0.2);
  L.box(-1.6, 1.6, yr, yr + 2.4, 8.4, 11.6, 0x7d8288, C, -1); L.box(-0.3, 0.3, yr + 2.4, TOP, 9.7, 10.3, 0xb8372f, M, -1);
  for (const [h, w] of [[7, 2.6], [12, 2.2], [17, 1.8], [22, 1.4], [27, 1]]) L.box(-w, w, yr + h, yr + h + 0.12, 9.94, 10.06, 0xd9d2c0, M, -1, false);
  L.quad(-9.5, -3.5, 1, 7, yr + 0.012, 0xc9a23a, C); L.quad(-9.1, -3.9, 1.4, 6.6, yr + 0.02, 0x5a5a5c, TEX.asphalt);
  L.box(VIEW.x - 0.09, VIEW.x + 0.09, yr, yr + 1.12, VIEW.z - 0.09, VIEW.z + 0.09, 0x4a4d52, M, -1);      // стойка прибора
  // балконы пожарных лестниц и карниз шестого этажа
  const y3 = TY(3), y12 = TY(12), y6 = TY(6);
  L.box(x1, x1 + 1.6, y3 - 0.2, y3, 2.4, 10, 0x6b6f76, M); rail(x1 + 1.52, x1 + 1.6, y3, 2.4, 6.4); rail(x1, x1 + 1.52, y3, 2.4, 2.48);
  L.box(x0 - 1.6, x0, y12 - 0.2, y12, 9.8, 17.2, 0x6b6f76, M); rail(x0 - 1.6, x0 - 1.52, y12, 9.8, 13.2); rail(x0 - 1.52, x0, y12, 9.8, 9.88);
  L.box(-3.9, 3.9, y6 - 0.2, y6, z0 - 0.85, z0, 0x85857f, C);
  L.ladder(x1, 8.2, 1, 0, y3, TY(5)); L.ladder(S, 10, -1, 0, TY(8), TY(10)); L.ladder(x0, 15.5, -1, 0, y12, yr);
  // обстановка: вдоль северной и южной стены и у перегородок
  const put = (f, id, x, z, q, tag = null) => L.item(id, x, TY(f), z, q, tag ? { tag } : null, f === T.n ? -1 : K[f]);
  const N = 0.05, Z = 19.95;
  put(0, 'sofa', -7.5, Z - 0.1, 2); put(0, 'plant', -10.2, Z, 2); put(0, 'counter', 6, 3.2, 2); put(0, 'crate', 9.8, Z, 2, 'roof'); put(0, 'bin', 9.8, N + 0.2, 0);
  for (const f of [1, 3, 5, 12]) for (const [x, z, q] of [[-8.8, N, 0], [-5.2, N, 0], [5.2, N, 0], [8.8, N, 0], [-8.8, Z, 2], [-5.4, Z, 2], [5.4, Z, 2], [8.8, Z, 2]]) if (r.chance(0.55)) put(f, r.pick(['desk', 'desk', 'boxes', 'plant', 'armchair']), x, z, q);
  for (let x = -9.4; x < 10; x += 2.1) { if (Math.abs(x) > 3.9) { put(2, 'rack', x, Z, 2, r.chance(0.4) ? 'linen' : null); if (r.chance(0.6)) put(2, 'boxes', x, N, 0); } }
  put(4, 'locker', -8.6, N, 0, 'locker'); put(4, 'crate', -5.6, N, 0, 'vault'); put(4, 'crate', 5.4, Z, 2, 'vault'); put(4, 'crate', 8.8, Z, 2, 'shop_pharm'); put(4, 'safe', 9.6, N + 0.05, 0);
  put(6, 'crate', -9.2, Z, 2, 'vault'); put(6, 'desk', -6.2, N, 0); put(6, 'desk', 7, Z, 2); put(6, 'boxes', 9.4, N, 0);
  for (const x of [-9, -7.6, -6.2, 5, 6.4, 7.8]) { put(7, 'server', x, 4.6, 0); if (r.chance(0.7)) put(7, 'server', x, 16.4, 2); }
  put(8, 'boxes', -9.4, Z, 2); put(8, 'crate', 9.4, N, 0, 'roof'); put(8, 'locker', -5, N, 0, 'locker');
  put(9, 'crate', -9, N, 0, 'vault'); put(9, 'crate', -5.4, Z, 2, 'vault'); put(9, 'crate', 9, Z, 2, 'roof'); put(9, 'workbench', -9, Z - 0.1, 2);
  for (const x of [-8, -5, 5, 8]) { put(10, r.chance(0.5) ? 'sofa' : 'table', x, 1.6, 0); if (r.chance(0.6)) put(10, 'armchair', x, 18.6, 2); } put(10, 'fridge', -10.1, N + 0.1, 0); put(10, 'crate', 9.8, Z, 2, 'diner');
  put(11, 'crate', 9, N, 0, 'vault'); put(11, 'desk', -8, Z, 2);
  put(T.n, 'crate', 9.6, 19.6, 2, 'vault'); put(T.n, 'crate', 8.4, 19.6, 2, 'roof'); put(T.n, 'bench', 9.9, 6, 1);
  L.gift('chute', 'chute', 4.6, yr, 1.2);
  // двор вокруг
  for (const [x, z, q] of [[-14.5, 4, 3], [-14.5, 14, 3], [15, 16, 1], [6, -5.6, 2]]) L.item('bench', x, CURB, z, q);
  for (let i = 0; i < 400 && L.trees.length < 34; i++) { const x = r.range(-36, 36), z = r.range(-17, 36), t = r.chance(0.4); if ((Math.abs(x) < 19 && z > -9 && z < 29) || Math.abs(x) < 3 || L.trees.some((o) => Math.hypot(o.x - L.cx - x, o.z - L.cz - z) < 3)) continue; if (t) L.tree('tree', x, z, 0.3, r.range(7, 11)); else L.tree('bush', x, z, r.range(0.8, 1.3), r.range(1.2, 1.8)); }
  L.block(x0 - 3, x1 + 3, z0 - 3, z1 + 3);
  L.sil(x0, x1, CURB, yr + 0.9, z0, z1, 0x73828f); L.sil(-1.6, 1.6, yr + 0.9, yr + 2.4, 8.4, 11.6, 0x7d8288); L.sil(-0.3, 0.3, yr + 2.4, TOP, 9.7, 10.3, 0xb8372f);
  // охрана: где — через этаж, на закрытом девятом — двое
  for (const [f, x, z, who] of [[0, -3.5, 5, 'patrol'], [2, 4, 15, 'yard'], [5, -4, 4, 'patrol'], [7, 0, 14.5, 'yard'], [9, 4, 15, 'yard'], [9, -4, 14.8, 'patrol'], [10, 4, 5, 'yard'], [11, -4.6, 15, 'patrol']]) L.post(x, TY(f), z, who, 4);
}
