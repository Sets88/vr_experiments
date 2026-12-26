import { rng, hash } from './rnd.js';
import { TEX, CURB } from './consts.js';
import { tower } from './tower.js';

// Особые кварталы (стадия 10): парк, крытый рынок, многоярусная парковка, грузовой двор, сборочная линия — по одному
// на район. Чистый модуль: место описано данными, сетку из них собирает citymesh.buildSite.
//
// Дома особого квартала стоят у северной улицы, остальное — место AREA. build(kind, q, seed) возвращает:
//   boxes  — [x0, x1, y0, y1, z0, z1, цвет, слой, свет (−1 — улица), преграда ли];
//   ramps  — пандусы вдоль z: { x0, x1, z0, z1, ya, yb, th, col };      quads — плоские пятна [x0, x1, z0, z1, y, цвет, слой];
//   rounds — круглое: { ax, x, y, z, sx, sy, sz, col, layer, k };       items — мебель и машины { id, x, y, z, rot, seed, o, k };
//   ladders — лестницы { x, z, nx, nz, y0, y1, top };                   trees — деревья и кусты, как у квартала;
//   blocks — занятое: сюда не ставят грузы, посты, патрули;            roofs — навесы [x0, x1, z0, z1, верх];
//   dark   — полумрак [x0, x1, y0, y1, z0, z1, свет];                  clutter — хлам под ногами: x, z, x, z…;
//   movers — то, что едет по лентам;  posts — где стоят машины { x, y, z, who, wander };  far — силуэт издалека.

export const PLACE = {
  park: { name: 'City park', mark: 'T', color: '#7fbf6a', zone: 0, about: 'trees, hedges and a pond: hardly a wall to hide behind, but green everywhere' },
  bazaar: { name: 'Covered bazaar', mark: 'Z', color: '#ff9a5a', zone: 1, about: 'rows of stalls under one roof; tins and glass underfoot give you away' },
  parking: { name: 'Car park', mark: 'C', color: '#8ec8ff', zone: 2, about: 'three dark decks of cars with their boots shut' },
  cargo: { name: 'Container yard', mark: 'K', color: '#e0b25a', zone: 3, about: 'stacks of containers: ladders and planks lead over the top' },
  line: { name: 'Assembly line', mark: 'L', color: '#c77dff', zone: 4, about: 'belts that never stopped: the cover moves' },
  tower: { name: 'The Spire', mark: 'S', color: '#ff7a7a', zone: 2, about: 'thirteen floors and a roof over the whole city; where the stairs are gone, the way up is outside' },
};
export const AREA = [-37, 37, -18, 37];      // место в осях квартала

class Lay {
  constructor(q, seed) {
    this.cx = q.cx; this.cz = q.cz; this.r = rng(seed);
    for (const k of ['boxes', 'ramps', 'quads', 'rounds', 'items', 'ladders', 'trees', 'blocks', 'roofs', 'dark', 'clutter', 'movers', 'posts', 'far', 'gifts']) this[k] = [];
  }
  box(x0, x1, y0, y1, z0, z1, col, layer = TEX.concrete, k = -1, solid = true) { this.boxes.push([this.cx + x0, this.cx + x1, y0, y1, this.cz + z0, this.cz + z1, col, layer, k, solid]); return this; }
  quad(x0, x1, z0, z1, y, col, layer) { this.quads.push([this.cx + x0, this.cx + x1, this.cz + z0, this.cz + z1, y, col, layer]); }
  round(ax, x, y, z, sx, sy, sz, col, layer = 0, k = 3) { this.rounds.push({ ax, x: this.cx + x, y, z: this.cz + z, sx, sy, sz, col, layer, k }); }
  ramp(x0, x1, z0, z1, ya, yb, col, th = 0.25, k = -1) { this.ramps.push({ x0: this.cx + x0, x1: this.cx + x1, z0: this.cz + z0, z1: this.cz + z1, ya, yb, th, col, k }); }
  item(id, x, y, z, rot = 0, o = null, k = -1) { this.items.push({ id, x: this.cx + x, y, z: this.cz + z, rot, seed: this.r.int(0x7fffffff), o, k }); }
  ladder(x, z, nx, nz, y0, top) { this.ladders.push({ x: this.cx + x, z: this.cz + z, nx, nz, y0, y1: top, top }); }
  tree(kind, x, z, r, h) { this.trees.push({ kind, x: this.cx + x, z: this.cz + z, r, h, s: this.r.int(0x7fffffff) }); }
  block(x0, x1, z0, z1) { this.blocks.push([this.cx + x0, this.cx + x1, this.cz + z0, this.cz + z1]); }
  roof(x0, x1, z0, z1, h) { this.roofs.push([this.cx + x0, this.cx + x1, this.cz + z0, this.cz + z1, h]); }
  shade(x0, x1, y0, y1, z0, z1, k) { this.dark.push([this.cx + x0, this.cx + x1, y0, y1, this.cz + z0, this.cz + z1, k]); }
  post(x, y, z, who, wander = 3) { this.posts.push({ x: this.cx + x, y, z: this.cz + z, who, wander }); }
  gift(id, item, x, y, z) { this.gifts.push({ id, item, x: this.cx + x, y, z: this.cz + z }); }
  tin(x, z) { this.clutter.push(this.cx + x, this.cz + z); }
  sil(x0, x1, y0, y1, z0, z1, col) { this.far.push([this.cx + x0, this.cx + x1, y0, y1, this.cz + z0, this.cz + z1, col]); }
}

// ------------------------------------------------------------------ парк

function park(L) {
  const r = L.r, y = CURB, W = TEX.planks, px = 12, pz = 14;
  // дорожки крестом и кругом, пруд с каменным краем
  L.quad(-38, 38, -13, -10.6, y + 0.012, 0xa39a80, TEX.dirt); L.quad(-15, -12.6, -10.6, 38, y + 0.012, 0xa39a80, TEX.dirt); L.quad(-12.6, 38, 28.6, 31, y + 0.012, 0xa39a80, TEX.dirt);
  L.round(1, px, y + 0.03, pz, 25, 0.05, 19, 0x9a9484, TEX.concrete, 7); L.round(1, px, y + 0.045, pz, 23, 0.05, 17, 0x35606c, TEX.glass, 7);
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * 6.283, x = px + Math.cos(a) * 12, z = pz + Math.sin(a) * 9;
    if (Math.abs(x - px) < 1.7) continue;      // под мостиком камней нет
    const s = r.range(0.55, 0.9), h = r.range(0.25, 0.5);
    L.box(x - s / 2, x + s / 2, y, y + h, z - s / 2, z + s / 2, r.pick([0x8a867a, 0x9a958a, 0x77746a]));
  }
  // мостик через пруд
  L.ramp(px - 1, px + 1, pz - 12, pz - 7, y, y + 1.1, 0x8a6238, 0.15); L.box(px - 1, px + 1, y + 0.95, y + 1.1, pz - 7, pz + 7, 0x8a6238, W); L.ramp(px - 1, px + 1, pz + 7, pz + 12, y + 1.1, y, 0x8a6238, 0.15);
  for (const s of [-1, 1]) { for (let t = -7; t <= 7; t += 3.5) L.box(px + s - 0.05, px + s + 0.05, y, y + 1.95, pz + t - 0.05, pz + t + 0.05, 0x5b4a3a, W); L.box(px + s - 0.04, px + s + 0.04, y + 1.95, y + 2.03, pz - 7, pz + 7, 0x6f4d2b, W); }
  // беседка: помост, столбы, крыша ступенями
  const gx = -26, gz = 14;
  L.box(gx - 3, gx + 3, y, y + 0.22, gz - 3, gz + 3, 0x9c7a52, W);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) L.box(gx + sx * 2.7 - 0.1, gx + sx * 2.7 + 0.1, y + 0.22, y + 2.8, gz + sz * 2.7 - 0.1, gz + sz * 2.7 + 0.1, 0xd9d2c0, W);
  for (let i = 0; i < 4; i++) L.box(gx - 3.4 + i * 0.85, gx + 3.4 - i * 0.85, y + 2.8 + i * 0.3, y + 3.1 + i * 0.3, gz - 3.4 + i * 0.85, gz + 3.4 - i * 0.85, i % 2 ? 0x5f7a5c : 0x4f6b52, W);
  L.roof(gx - 3.4, gx + 3.4, gz - 3.4, gz + 3.4, y + 3.1);
  L.item('crate', gx + 1.8, y + 0.22, gz + 1.9, 1); L.item('bench', gx, y + 0.22, gz + 2.3, 2); L.item('bench', gx - 2.2, y + 0.22, gz, 1);
  // киоск: прилавок, крыша; товар внутри
  const kx = 28, kz = -5;
  L.box(kx - 2, kx + 2, y, y + 2.5, kz - 1.6, kz - 1.5, 0xb84a3a, W); L.box(kx - 2, kx - 1.9, y, y + 2.5, kz - 1.5, kz + 1.4, 0xd9d2c0, W); L.box(kx - 2, kx + 2, y, y + 1, kz + 1.4, kz + 1.6, 0xb84a3a, W);
  L.box(kx - 2.3, kx + 2.3, y + 2.5, y + 2.62, kz - 1.9, kz + 2.2, 0xd9d2c0, TEX.metal); L.roof(kx - 2.3, kx + 2.3, kz - 1.9, kz + 2.2, y + 2.6);
  L.item('shopshelf', kx - 0.6, y, kz - 1.2, 0, { tag: 'shop_food' }, 0.6); L.item('crate', kx - 1.4, y, kz + 0.7, 1, { tag: 'diner' }, 0.6);
  // памятник на развилке
  L.box(-15.4, -12.2, y, y + 0.35, -13.4, -10.2, 0x8f8d86); L.box(-14.6, -13, y + 0.35, y + 1.9, -12.6, -11, 0x77746a); L.box(-14.2, -13.4, y + 1.9, y + 3.6, -12.1, -11.5, 0x4f6b5a, TEX.metal); L.box(-14.05, -13.55, y + 3.6, y + 4.1, -12.05, -11.55, 0x4f6b5a, TEX.metal);
  for (const [x, z, q] of [[-9, -8.8, 0], [5, -8.8, 0], [22, -14.8, 2], [-17, 4, 3], [-10.8, 22, 1], [10, 32.4, 2], [27, 27.2, 0]]) L.item('bench', x, y, z, q);
  L.item('bin', -10.9, y, 2, 1); L.item('bin', 16, y, -9.6, 0); L.item('junk', 33, y, 30, 1); L.item('crate', -33, y, 33, 0);
  // зелень: деревья и много кустов — от одного до другого несколько шагов
  const free = (x, z, m) => !(Math.abs(z + 11.8) < 1.6 + m || (Math.abs(x + 13.8) < 1.6 + m && z > -12) || (Math.abs(z - 29.8) < 1.6 + m && x > -14) || ((x - px) / (13.5 + m)) ** 2 + ((z - pz) / (10.5 + m)) ** 2 < 1 || (Math.abs(x - px) < 2 + m && Math.abs(z - pz) < 13 + m)
    || Math.hypot(x - gx, z - gz) < 5 + m || Math.hypot(x - kx, z - kz) < 3.6 + m || L.items.some((i) => Math.hypot(i.x - L.cx - x, i.z - L.cz - z) < 1.4 + m) || L.trees.some((t) => Math.hypot(t.x - L.cx - x, t.z - L.cz - z) < m + t.r + (t.kind === 'tree' ? 1 : 0.5)));
  for (let i = 0; i < 700 && L.trees.length < 26; i++) { const x = r.range(-36, 36), z = r.range(-17, 36); if (free(x, z, 1.6)) L.tree('tree', x, z, 0.3, r.range(7, 12)); }
  const n = L.trees.length;
  for (let i = 0; i < 1500 && L.trees.length < n + 74; i++) { const x = r.range(-37, 37), z = r.range(-17, 37); if (free(x, z, 0.5)) L.tree('bush', x, z, r.range(0.8, 1.4), r.range(1.2, 2)); }
  L.block(px - 14, px + 14, pz - 12.5, pz + 12.5); L.block(gx - 4, gx + 4, gz - 4, gz + 4); L.block(kx - 3, kx + 3, kz - 3, kz + 3);
}

// ------------------------------------------------------------------ крытый рынок

function bazaar(L) {
  const r = L.r, y = CURB, X0 = -33, X1 = 33, Z0 = -15, Z1 = 35, H = 5, K = 0.5;
  L.quad(X0, X1, Z0, Z1, y + 0.012, 0x8a857a, TEX.concrete);
  // стены по кругу: в каждой стороне два широких входа
  const wall = (ax, c, a, b) => { const g = (b - a) / 6; for (const [s0, s1] of [[a, a + g], [a + g + 4.4, b - g - 4.4], [b - g, b]]) if (ax === 'x') L.box(s0, s1, y, 3.2, c - 0.12, c + 0.12, 0x9c6a52, TEX.brick); else L.box(c - 0.12, c + 0.12, y, 3.2, s0, s1, 0x9c6a52, TEX.brick); };
  wall('x', Z0, X0, X1); wall('x', Z1, X0, X1); wall('z', X0, Z0 + 0.12, Z1 - 0.12); wall('z', X1, Z0 + 0.12, Z1 - 0.12);
  for (let x = X0 + 1; x <= X1 - 0.9; x += 8) for (let z = Z0 + 1; z <= Z1 - 0.9; z += 8) L.box(x - 0.14, x + 0.14, y, H, z - 0.14, z + 0.14, 0x4f5a5f, TEX.metal, K);
  // крыша полосами: между ними — щели фонарей, от них светло
  for (let z = Z0 - 0.5; z < Z1; z += 8.5) L.box(X0 - 0.5, X1 + 0.5, H, H + 0.16, z, z + 7.9, 0x5b6b62, TEX.rust, -1);
  L.roof(X0 - 0.5, X1 + 0.5, Z0 - 0.5, Z1 + 0.5, H); L.shade(X0, X1, y - 0.2, H, Z0, Z1, 0.5); L.sil(X0, X1, y, H, Z0, Z1, 0x7d5f50);
  // ряды прилавков: задняя стенка закрывает взгляд, проходы сквозь ряд — в разных местах, выходит лабиринт
  const CLOTH = [0xb84a3a, 0x3f7fa8, 0xc9a23a, 0x5f7a5c, 0x8a5a8a, 0xd9772e], TAG = ['shop_food', 'shop_tool', 'linen', 'shop_food', 'diner', 'shop_pharm'];
  let row = 0;
  for (let z = Z0 + 5; z < Z1 - 4; z += 5.4, row++) {
    const holes = new Set([(row * 3 + r.int(2)) % 7, (row * 3 + 4) % 7]);
    for (let i = 0; i < 7; i++) {
      const x0 = -26.5 + i * 7.6, x1 = x0 + 5.8, xm = (x0 + x1) / 2, side = r.chance(0.5) ? 1 : -1, c = r.pick(CLOTH), tag = r.pick(TAG);
      if (holes.has(i)) { if (r.chance(0.6)) L.item('crate', xm + r.range(-0.8, 0.8), y, z, r.int(4), { tag }, K); continue; }
      L.box(x0, x1, y, 2.3, z - 0.05, z + 0.05, r.pick([0x8a6238, 0x6f4d2b, 0xa67c49]), TEX.planks, K);
      L.box(x0 + 0.2, x1 - 0.2, y, 0.95, z + side * 1.25 - 0.3, z + side * 1.25 + 0.3, 0x9c8a6e, TEX.planks, K);
      L.box(x0, x1, 2.3, 2.36, side > 0 ? z - 0.1 : z - 1.9, side > 0 ? z + 1.9 : z + 0.1, c, 0, 0.75, false);
      for (const x of [x0 + 0.08, x1 - 0.08]) L.box(x - 0.04, x + 0.04, 0.95, 2.3, z + side * 1.5 - 0.04, z + side * 1.5 + 0.04, 0x4a4d52, 0, K, false);
      L.item('shopshelf', x0 + 0.9, y, z + side * 0.27, side > 0 ? 0 : 2, { tag }, K);
      if (r.chance(0.45)) L.item('crate', x1 - 0.9, y, z + side * 0.45, side > 0 ? 0 : 2, { tag }, K);
    }
    // проходы между рядами усеяны банками и стеклом
    for (let i = 0; i < 9; i++) L.tin(r.range(-29, 29), z + 2.7 + r.range(-0.8, 0.8));
  }
  L.block(X0 - 1, X1 + 1, Z0 - 1, Z1 + 1);
  L.post(-29.5, y, 8, 'patrol', 5); L.post(29.5, y, 14, 'yard', 5); L.post(0, y, 32.5, 'yard', 5); L.post(8, y, -12.8, 'patrol', 4);
}

// ------------------------------------------------------------------ парковка

function parking(L) {
  const r = L.r, X0 = -28, X1 = 18, XB = 24.5, Z0 = -14, Z1 = 35, zt = 8, zb = 30, Y = [CURB, 3.35, 6.6], C = 0x8f8f8a, D = 0x77777a, TH = 0.25;
  L.quad(X0, XB, Z0, Z1, CURB + 0.012, 0x5a5a5c, TEX.asphalt);
  for (const f of [1, 2]) {
    const y1 = Y[f], y0 = y1 - TH, k = f === 2 ? -1 : 0.34;
    L.box(X0, X1, y0, y1, Z0, Z1, C, TEX.concrete, k);
    L.box(X1, XB, y0, y1, Z0, zt, C, TEX.concrete, k); L.box(X1, XB, y0, y1, zb, Z1, C, TEX.concrete, k);      // площадки у пандусов
    L.ramp(X1 + 0.3, XB - 0.3, zt, zb, y1, Y[f - 1], D, TH, f === 2 ? 0.6 : 0.34);      // пандусы один над другим
    // ограждение яруса и проёма
    for (const [a, b, c, d] of [[X0, XB, Z0, Z0 + 0.2], [X0, XB, Z1 - 0.2, Z1], [X0, X0 + 0.2, Z0 + 0.2, Z1 - 0.2], [XB - 0.2, XB, Z0 + 0.2, Z1 - 0.2]]) L.box(a, b, y1, y1 + 1, c, d, 0xa8a59a, TEX.concrete, k);
    L.box(X1 - 0.1, X1 + 0.1, y1, y1 + 0.95, zt, zb, 0xd9b23c, TEX.metal, k);
    if (f === 2) L.box(X1 + 0.1, XB - 0.2, y1, y1 + 0.95, zb - 0.1, zb + 0.1, 0xd9b23c, TEX.metal, k);
  }
  // первый ярус: стены с широкими въездами
  for (const [a, b, c, d] of [[X0, -12, Z0, Z0 + 0.2], [-2, XB, Z0, Z0 + 0.2], [X0, X0 + 0.2, Z0 + 0.2, 4], [X0, X0 + 0.2, 14, Z1 - 0.2], [X0, 6, Z1 - 0.2, Z1], [XB - 0.2, XB, Z0 + 0.2, 26]]) L.box(a, b, CURB, 1.5, c, d, 0xa8a59a, TEX.concrete, -1);
  for (const f of [0, 1]) for (let x = X0 + 5; x < X1; x += 9) for (let z = Z0 + 7; z < Z1; z += 9) { L.box(x - 0.28, x + 0.28, Y[f], Y[f + 1] - TH, z - 0.28, z + 0.28, C, TEX.concrete, 0.34); L.box(x - 0.3, x + 0.3, Y[f] + 0.5, Y[f] + 0.9, z - 0.3, z + 0.3, 0xd9b23c, 0, 0.4, false); }
  // машины в рядах; на крыше их меньше
  for (const f of [0, 1, 2]) for (const [z, q] of [[Z0 + 2.9, 0], [Z0 + 16, 2], [Z0 + 25, 0], [Z1 - 2.9, 2]]) for (let x = X0 + 2.4; x < X1 - 1.5; x += 3) {
    const col = ((x - X0 - 5) % 9 + 9) % 9;
    if ((col < 1.4 || col > 7.6) && z > Z0 + 3 && z < Z1 - 3) continue;      // у колонн не ставят
    if (f === 0 && ((z < 0 && x > -13.5 && x < -0.5) || (z > 30 && x > 4.5))) continue;      // въезды
    if (x > X1 - 4.5) continue;      // проезд к пандусам всегда свободен
    if (!r.chance(f === 2 ? 0.16 : 0.3)) continue;
    L.item(r.chance(0.4) ? 'wreck' : 'car', x, Y[f], z, q, null, f === 2 ? -1 : 0.34);
  }
  for (let f = 0; f < 3; f++) L.item('crate', XB - 1.2, Y[f], Z0 + 1.4, 3, { tag: f === 2 ? 'vault' : 'trunk' }, f === 2 ? -1 : 0.34);
  L.ladder(X0, 24, -1, 0, CURB, Y[2] + 1);
  L.shade(X0, XB, 0, Y[2] - 0.1, Z0, Z1, 0.3); L.roof(X0, XB, Z0, Z1, Y[2]); L.block(X0 - 1, XB + 1, Z0 - 1, Z1 + 1);
  L.sil(X0, XB, CURB, Y[2] + 1, Z0, Z1, 0x85857f);
  L.post(-6, Y[0], 13, 'patrol', 5); L.post(-10, Y[1], 5, 'yard', 5); L.post(10, Y[1], 13, 'yard', 5); L.post(-4, Y[2], 14, 'patrol', 5);
}

// ------------------------------------------------------------------ грузовой двор

function cargo(L) {
  const r = L.r, y = CURB, CH = 2.6, COL = [0x8a3f2f, 0x2f5f7a, 0x5f7a4a, 0xa8782f, 0x6b6f76, 0x7a4a3a], XS = [-29, -20, -11, -2, 7, 16, 25], ZS = [-13, -5, 3, 11, 19, 27], top = (n) => y + CH * n;
  L.quad(-37, 37, -18, 37, y + 0.01, 0x55555a, TEX.asphalt);
  // дорога поверху: стопки в два контейнера, между ними доски
  const way = [[0, 4], [0, 3], [1, 3], [2, 3], [2, 2], [3, 2], [4, 2], [4, 1], [5, 1], [5, 0]], on = new Map(way.map(([i, j]) => [`${i}_${j}`, 2]));
  const box = (x, z, n, col) => {
    const y0 = top(n), a = 1.2, b = 3;
    L.box(x - a, x + a, y0, y0 + CH, z - b, z + b, col, TEX.metal);
    for (const s of [-1, 1]) { L.box(x + s * a - 0.03, x + s * a + 0.03, y0 + 0.2, y0 + CH - 0.2, z - 0.05, z + 0.05, 0x2f3338, 0, -1, false); L.box(x + s * 0.03 - 0.02, x + s * 0.03 + 0.02, y0 + 0.1, y0 + CH - 0.1, z + b, z + b + 0.03, 0x2f3338, 0, -1, false); }
  };
  XS.forEach((x, i) => ZS.forEach((z, j) => {
    const w = on.get(`${i}_${j}`), n = w || (r.chance(0.3) ? 0 : 1 + r.int(3));
    if (!w && n === 1 && r.chance(0.75)) {
      // открытый контейнер: внутри ящики
      const c = r.pick(COL), T = 0.08, k = 0.35;
      L.box(x - 1.2, x - 1.2 + T, y, top(1), z - 3, z + 3, c, TEX.metal); L.box(x + 1.2 - T, x + 1.2, y, top(1), z - 3, z + 3, c, TEX.metal); L.box(x - 1.2 + T, x + 1.2 - T, y, top(1), z - 3, z - 3 + T, c, TEX.metal); L.box(x - 1.2 + T, x + 1.2 - T, top(1) - T, top(1), z - 3 + T, z + 3, c, TEX.metal);
      L.shade(x - 1.2, x + 1.2, y, top(1), z - 3, z + 2.8, k); L.roof(x - 1.2, x + 1.2, z - 3, z + 3, top(1));
      L.item('crate', x - 0.6, y, z - 2.3, 0, { tag: r.pick(['depot', 'scrap', 'fuel', 'works']) }, k); L.item(r.chance(0.5) ? 'crate' : 'boxes', x + 0.55, y, z - 1.2, 3, { tag: 'depot' }, k);
    } else for (let f = 0; f < n; f++) box(x, z, f, r.pick(COL));
    if (n) L.block(x - 1.2, x + 1.2, z - 3, z + 3);
  }));
  // доски между стопками дороги
  for (let i = 0; i + 1 < way.length; i++) {
    const [a, b] = way[i], [c, d] = way[i + 1], xa = XS[a], xb = XS[c], za = ZS[b], zb = ZS[d], t = top(2);
    if (b === d) L.box(Math.min(xa, xb) + 0.7, Math.max(xa, xb) - 0.7, t, t + 0.07, za - 0.4, za + 0.4, 0xa67c49, TEX.planks); else L.box(xa - 0.4, xa + 0.4, t, t + 0.07, Math.min(za, zb) + 2.4, Math.max(za, zb) - 2.4, 0xa67c49, TEX.planks);
  }
  // лестницы на дорогу с двух концов и посередине; наверху — ящики
  for (const [i, j] of [way[0], way[4], way[9]]) L.ladder(XS[i] - 1.2, ZS[j] + 1.4, -1, 0, y, top(2));
  L.item('crate', XS[5], top(2), ZS[0] - 1.8, 0, { tag: 'alloy' }); L.item('crate', XS[2], top(2), ZS[3] + 1.8, 2, { tag: 'fuel' }); L.item('crate', XS[0] + 0.4, top(2), ZS[4] + 2, 1, { tag: 'works' });
  // козловой кран над двором, на крюке — контейнер
  for (const s of [-1, 1]) { for (const z of [-15.5, 34]) L.box(s * 34 - 0.35, s * 34 + 0.35, y, 13, z - 0.35, z + 0.35, 0xd9b23c, TEX.metal); L.box(s * 34 - 0.45, s * 34 + 0.45, 13, 13.8, -16.5, 35, 0xd9b23c, TEX.metal); }
  L.box(-35, 35, 13.8, 14.9, 13.6, 14.6, 0xc9a02c, TEX.metal); L.box(-35, 35, 13.8, 14.9, 17, 18, 0xc9a02c, TEX.metal); L.box(10, 13, 14.9, 16.4, 13.4, 18.2, 0x4a4d52, TEX.metal);
  for (const z of [14, 17.6]) L.box(11.45, 11.55, 10.6, 13.8, z - 0.05, z + 0.05, 0x24262a, 0, -1, false);
  L.box(10.3, 12.7, 8, 10.6, 12.8, 18.8, 0x2f5f7a, TEX.metal);
  L.sil(-35, 35, 13, 14.9, 13.6, 18, 0xc9a02c); for (const s of [-1, 1]) L.sil(s * 34 - 0.4, s * 34 + 0.4, CURB, 13.8, -15.9, 34.4, 0xb8952c); L.sil(-30, 26, CURB, 5.3, -15, 30, 0x6b5f50);
  L.post(-15.5, y, 6, 'patrol', 4); L.post(11.5, y, 14, 'patrol', 4); L.post(20.5, y, 24, 'yard', 4); L.post(-24.5, y, -10, 'yard', 4);
}

// ------------------------------------------------------------------ сборочная линия

function line(L) {
  const r = L.r, y = CURB, X0 = -35, X1 = 35, Z0 = -15, Z1 = 35, H = 6, K = 0.5, M = TEX.metal;
  L.quad(X0, X1, Z0, Z1, y + 0.012, 0x3a3a42, TEX.metal);
  for (let x = X0; x <= X1; x += 14) for (const z of [Z0, 1, 15, Z1 - 6]) L.box(x - 0.25, x + 0.25, y, H, z - 0.25, z + 0.25, 0x2b2a33, M, K);
  for (let x = X0 - 0.5; x < X1; x += 10) L.box(x, x + 9, H, H + 0.25, Z0 - 0.5, Z1 + 0.5, 0x23222a, M, -1);
  L.roof(X0 - 0.5, X1 + 0.5, Z0 - 0.5, Z1 + 0.5, H); L.shade(X0, X1, 0, H, Z0, Z1, 0.45); L.sil(X0, X1, H - 1, H + 0.25, Z0, Z1, 0x2b2a33);
  [[-6, 1], [8, -1], [22, 1]].forEach(([z, dir], n) => {
    // лента, ворота на концах и посередине, ступени через ленту
    L.box(-28, 28, y, 0.62, z - 0.9, z + 0.9, 0x24262d, M, K); for (const s of [-1, 1]) L.box(-28, 28, 0.62, 0.66, z + s * 0.9 - 0.06, z + s * 0.9 + 0.06, 0x9a6aff, 0, 1, false);
    for (const x of [-28, 28]) { L.box(x - 1.4, x + 1.4, 2.7, 3.6, z - 1.5, z + 1.5, 0x3a3842, M, K); for (const s of [-1, 1]) L.box(x - 1.4, x + 1.4, y, 2.7, z + s * 1.5 - 0.15, z + s * 1.5 + 0.15, 0x3a3842, M, K); L.box(x - Math.sign(x) * 1.5 - 0.04, x - Math.sign(x) * 1.5 + 0.04, 3, 3.2, z - 1, z + 1, 0xff4adf, 0, 1, false); }
    for (const x of [-9, 9]) for (const s of [-1, 1]) L.box(x - 0.7, x + 0.7, y, 0.38, z + s * 1.25 - 0.3, z + s * 1.25 + 0.3, 0x4a4d57, M, K);
    // манипуляторы над лентой
    for (const x of [-18 + n * 3, 2 - n * 2, 17]) { L.box(x - 0.4, x + 0.4, y, 1.1, z + 1.7, z + 2.5, 0x45434e, M, K); L.box(x - 0.18, x + 0.18, 1.1, 3.3, z + 1.9, z + 2.26, 0xc77dff, M, 0.6); L.box(x - 0.15, x + 0.15, 3, 3.3, z - 0.2, z + 1.9, 0xc77dff, M, 0.6); L.box(x - 0.08, x + 0.08, 2.45, 3, z - 0.18, z - 0.02, 0x2b2d31, M, K); }
    L.movers.push({ x0: L.cx - 27, x1: L.cx + 27, z: L.cz + z, y: 0.62, w: 1.5, h: 1.35, d: 1.3, v: 0.75 * dir, gap: 6.75, n });
    L.block(-30, 30, z - 2, z + 3);
  });
  for (const [x, z, q] of [[-33, -12, 3], [-33, 14, 3], [33, 1, 1], [33, 28, 1], [-10, 33.5, 2], [14, 33.5, 2]]) L.item(r.chance(0.5) ? 'crate' : 'rack', x, y, z, q, { tag: 'line' }, K);
  L.item('locker', 0, y, 33.8, 2, { tag: 'sealed' }, K); L.item('workbench', -20, y, 33.6, 2, { tag: 'line' }, K);
  L.post(-32, y, 1, 'patrol', 3); L.post(32, y, 15, 'patrol', 3); L.post(0, y, 30, 'yard', 4); L.post(-4, y, 1.4, 'yard', 4);
}

const BUILD = { park, bazaar, parking, cargo, line, tower };
export const PLACE_IDS = Object.keys(BUILD);
export function buildPlace(kind, q, seed) { const L = new Lay(q, hash(seed, q.qx, q.qz, 0x51ec)); BUILD[kind](L); return { kind, ...L }; }

// Где сейчас i-я вещь на ленте m в момент t: x её середины (от x0 до x1 по кругу).
export const moverN = (m) => Math.floor((m.x1 - m.x0) / m.gap);
export function moverX(m, i, t) { const L = m.x1 - m.x0; return m.x0 + ((((i * m.gap + m.v * t) % L) + L) % L); }
