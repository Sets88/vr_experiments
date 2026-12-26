import { rng, hash } from './rnd.js';
import { TEX, CURB } from './consts.js';
import { Chunk } from './citymesh.js';
import { scaleHex } from './geo.js';
import { metroPlan, metroLight, TF, PF, CEIL, TCEIL, TW, SW, SL, RUNL, HOLE, ROOM } from './metro.js';

// Сетка метро (план — metro.js): станция с платформами, лестницами наружу и служебной комнатой; кусок тоннеля с путями,
// брошенными вагонами и нишами. Свет запечён по вершинам: на станции с током — лампы, без тока почти темно.

const TILE = [0xb9b4a0, 0xa8604a, 0x7f98a8, 0xb08a4a, 0x8a7aa8];      // плитка станции по районам
const GREY = 0x77766f, DARK = 0x4a4946, FLOORC = 0x8d8a82, STEELC = 0x5a5f66;

export function buildMetro(seed, key, opts = {}) {
  const P = metroPlan(seed), p = P.byKey.get(key), on = opts.on || [];
  if (!p) throw new Error(`no metro ${key}`);
  const ch = new Chunk(key, { ox: 0, oz: 0, r: 0 }), geo = ch.geo, X = P.x, r = rng(hash(seed, p.i, p.j ?? 91, 0x3e70));
  const L = (x, y, z) => metroLight(P, on, x, y, z);
  // Плоскости, видимые изнутри: свет — в каждом углу, длинные режутся на куски по 4 м.
  const cuts = (a, b, s = 4) => { const n = Math.max(1, Math.round((b - a) / s)); return Array.from({ length: n }, (_, i) => [a + (b - a) * i / n, a + (b - a) * (i + 1) / n]); };
  const floor = (x0, x1, z0, z1, y, col, tex = TEX.concrete, k = 1) => { for (const [a, b] of cuts(z0, z1)) geo.quad(x0, y, a, x0, y, b, x1, y, b, x1, y, a, 0, 1, 0, col, k * L(x0, y, a), k * L(x0, y, b), k * L(x1, y, b), k * L(x1, y, a), tex); };
  const ceil = (x0, x1, z0, z1, y, col, tex = TEX.concrete) => { for (const [a, b] of cuts(z0, z1)) geo.quad(x0, y, a, x1, y, a, x1, y, b, x0, y, b, 0, -1, 0, col, 0.7 * L(x0, y, a), 0.7 * L(x1, y, a), 0.7 * L(x1, y, b), 0.7 * L(x0, y, b), tex); };
  // стена вдоль z на x, смотрит в сторону s; вдоль x на z, смотрит в сторону s
  const wallX = (x, s, z0, z1, y0, y1, col, tex = TEX.concrete) => { for (const [a, b] of cuts(z0, z1)) { const A = 0.85 * L(x, y0, a), B = 0.85 * L(x, y0, b); if (s > 0) geo.quad(x, y0, a, x, y1, a, x, y1, b, x, y0, b, 1, 0, 0, col, A, A, B, B, tex); else geo.quad(x, y0, a, x, y0, b, x, y1, b, x, y1, a, -1, 0, 0, col, A, B, B, A, tex); } };
  const wallZ = (z, s, x0, x1, y0, y1, col, tex = TEX.concrete) => { for (const [a, b] of cuts(x0, x1)) { const A = 0.92 * L(a, y0, z), B = 0.92 * L(b, y0, z); if (s > 0) geo.quad(a, y0, z, b, y0, z, b, y1, z, a, y1, z, 0, 0, 1, col, A, B, B, A, tex); else geo.quad(a, y0, z, a, y1, z, b, y1, z, b, y0, z, 0, 0, -1, col, A, A, B, B, tex); } };
  const box = (x0, x1, y0, y1, z0, z1, col, tex = 0, solid = true, mask = 63, k = 1) => { const l = Math.max(0.03, k * L((x0 + x1) / 2, y0, (z0 + z1) / 2)); geo.box(x0, x1, y0, y1, z0, z1, col, tex, (nx, ny) => l * (ny > 0 ? 1 : ny < 0 ? 0.5 : nx ? 0.85 : 0.92), mask); if (solid) ch.solid(x0, x1, y0, y1, z0, z1); };
  const item = (id, x, z, y, rot, o = null, extra = {}) => ch.item({ id, u: x, v: z, y: 0, rot, seed: r.int(1e9), o }, y, Math.max(0.05, L(x, y, z)), { key: hash(seed, p.i, p.j ?? 91, 0x3e71), far: 24, ...extra });
  const rails = (z0, z1) => {
    floor(X - TW, X + TW, z0, z1, TF, 0x5a5650, TEX.gravel);
    for (const c of [-1.6, 1.6]) for (const s of [-0.72, 0.72]) for (const [a, b] of cuts(z0, z1, 11)) box(X + c + s - 0.04, X + c + s + 0.04, TF, TF + 0.12, a, b, 0x7a6a5c, TEX.metal, false, 11);
    for (let z = Math.ceil(z0 / 1.4) * 1.4; z < z1; z += 1.4) for (const c of [-1.6, 1.6]) box(X + c - 1.15, X + c + 1.15, TF, TF + 0.05, z - 0.11, z + 0.11, 0x4a3d30, TEX.planks, false, 59);
  };
  // Брошенный вагон на правом пути: по нему можно пройти насквозь. Двери сбоку и в торцах открыты.
  const carriage = (z0, z1) => {
    const a = X + 0.32, b = X + 2.88, y = PF, h = y + 2.3, c = r.pick([0x5f7a8a, 0x8a5a4a, 0x6a7a5a]), T = 0.08, mid = (z0 + z1) / 2, D = 0.75;
    box(a, b, TF + 0.12, y, z0, z1, DARK, TEX.metal, true, 59); box(a, b, h, h + 0.12, z0, z1, scaleHex(c, 0.6), TEX.metal);
    for (const x of [a, b - T]) for (const [s0, s1] of [[z0, mid - 4 - D], [mid - 4 + D, mid + 4 - D], [mid + 4 + D, z1]]) {
      box(x, x + T, y, y + 0.95, s0, s1, c, TEX.metal); box(x, x + T, y + 1.75, h, s0, s1, c, TEX.metal, false);
      for (let z = s0; z < s1 - 0.05; z += 1.6) box(x, x + T, y + 0.95, y + 1.75, z, z + 0.12, c, TEX.metal, false, 51);
    }
    for (const z of [z0, z1 - T]) for (const [s0, s1] of [[a, X + 1.12], [X + 2.08, b]]) box(s0, s1, y, h, z, z + T, c, TEX.metal);
    for (const x of [a + T, b - T - 0.46]) for (const [s0, s1] of [[z0 + 0.3, mid - 4 - D - 0.25], [mid - 4 + D + 0.25, mid + 4 - D - 0.25], [mid + 4 + D + 0.25, z1 - 0.3]]) box(x, x + 0.46, y, y + 0.45, s0, s1, 0x5a4636, TEX.planks, true, 59);
    for (const z of [z0 + 1.4, mid + 1, z1 - 1.6]) if (r.chance(0.7)) item('boxes', X + 1.6, z, y, 1, null, { nosolid: true });
    item('crate', X + 1.6, r.pick([z0 + 3, z1 - 3]), y, 1, { tag: 'metro' }, { nosolid: true });
  };

  if (p.kind === 'S') {
    const S = P.stations[p.i], z0 = p.z0, z1 = p.z1, tile = TILE[p.i], door = S.z, rx0 = SW, rx1 = SW + ROOM.d;
    rails(z0, z1); ceil(X - SW, X + SW, z0, z1, CEIL, GREY);
    ch.solid(X - SW - 0.3, X + SW + 0.3, CEIL, CEIL + 0.4, z0, z1);
    for (const s of [-1, 1]) {
      const a = Math.min(X + s * TW, X + s * SW), b = Math.max(X + s * TW, X + s * SW);
      ch.solid(a, b, TF - 0.2, PF, z0, z1); floor(a, b, z0, z1, PF, FLOORC, TEX.tile); wallX(X + s * TW, -s, z0, z1, TF, PF, DARK);
      box(X + s * (TW + 0.02) - 0.12, X + s * (TW + 0.02) + 0.12, PF, PF + 0.012, z0, z1, 0xc9a23a, 0, false, 8);      // жёлтая линия у края
      // боковая стена; у служебной комнаты — проём двери
      const w = (y0, y1, a0, a1) => { wallX(X + s * SW, -s, a0, a1, y0, y1, tile, TEX.tile); ch.solid(Math.min(X + s * SW, X + s * (SW + 0.3)), Math.max(X + s * SW, X + s * (SW + 0.3)), y0, y1, a0, a1); };
      if (s === S.side) { w(PF, CEIL, z0, door - 0.45); w(PF, CEIL, door + 0.45, z1); w(PF + 2.05, CEIL, door - 0.45, door + 0.45); } else w(PF, CEIL, z0, z1);
      box(Math.min(X + s * SW, X + s * (SW - 0.03)), Math.max(X + s * SW, X + s * (SW - 0.03)), PF + 1.9, PF + 2.25, z0 + 1, S.side === s ? door - 1 : z1 - 1, scaleHex(tile, 0.45), 0, false, s > 0 ? 1 : 2);
      // торцы: лестница или глухая стена
      for (const d of [-1, 1]) {
        const z = d > 0 ? z1 : z0, e = S.entries.find((q) => q.s === s && q.d === d), y1 = CEIL, seg = (x0, x1, ya, yb) => { if (x1 - x0 < 0.02) return; wallZ(z, -d, x0, x1, ya, yb, tile, TEX.tile); ch.solid(x0, x1, ya, yb, Math.min(z, z + d * 0.3), Math.max(z, z + d * 0.3)); };
        if (!e) { seg(a, b, PF, y1); continue; }
        const h0 = e.hole[0], h1 = e.hole[1];
        seg(a, h0, PF, y1); seg(h1, b, PF, y1);
        shaft(S, e);
      }
      for (let z = z0 + 3; z < z1 - 1; z += 5.4) if (!(s === S.side && Math.abs(z - door) < 1.2)) { box(X + s * 4.1 - 0.24, X + s * 4.1 + 0.24, PF, CEIL, z - 0.24, z + 0.24, scaleHex(tile, 0.8), TEX.concrete, true, 51); }
      for (const z of [S.z - 9, S.z + 8]) item('bench', X + s * 7.2, z, PF, s > 0 ? 1 : 3);
      item('bin', X + s * 7.1, S.z + s * 13, PF, 0);
    }
    // торцы над путями
    for (const [z, d] of [[z0, -1], [z1, 1]]) { wallZ(z, -d, X - TW, X + TW, TCEIL, CEIL, GREY); ch.solid(X - TW, X + TW, TCEIL, CEIL, Math.min(z, z + d * 0.3), Math.max(z, z + d * 0.3)); }
    // лампы: горят, когда есть ток
    const lit = on.includes(p.i);
    for (let z = z0 + 3.5; z < z1; z += 7.5) for (const s of [-1, 1]) geo.box(X + s * 5.4 - 0.1, X + s * 5.4 + 0.1, CEIL - 0.09, CEIL, z - 0.8, z + 0.8, lit ? 0xfff2d0 : 0x6a6a64, 0, lit ? 1 : 0.05, 55);
    // киоск и ящики на платформе
    const ks = -S.side, kz = S.z + 1.5;
    item('counter', X + ks * 5.8, kz, PF, ks > 0 ? 3 : 1); item('shopshelf', X + ks * 7.3, kz, PF, ks > 0 ? 3 : 1, { tag: 'metro' });
    item('crate', X + S.side * 7.1, S.z + 5 * (r.int(2) ? 1 : -1), PF, r.int(4), { tag: 'metro' }); item('junk', X + ks * 6.6, S.z - 5.5, PF, r.int(4));
    // щит рубильника
    const q = S.sw; box(q.x - 0.06, q.x + 0.06, q.y - 0.4, q.y + 0.4, q.z - 0.28, q.z + 0.28, STEELC, TEX.metal, false);
    box(q.x - 0.09, q.x + 0.09, q.y + 0.5, q.y + 0.6, q.z - 0.1, q.z + 0.1, lit ? 0x50ff80 : 0xff4030, 0, false, 63, 30);
    // служебная комната: заперта, пока нет тока
    const s = S.side, a = Math.min(X + s * (rx0 + 0.3), X + s * rx1), b = Math.max(X + s * (rx0 + 0.3), X + s * rx1), w0 = door - ROOM.w, w1 = door + ROOM.w, ry = PF + ROOM.h, th = 0.3;
    floor(a, b, w0, w1, PF, FLOORC, TEX.concrete); ch.solid(Math.min(X + s * rx0, X + s * rx1), Math.max(X + s * rx0, X + s * rx1), TF - 0.2, PF, w0, w1); ceil(a, b, w0, w1, ry, GREY); ch.solid(a, b, ry, ry + 0.3, w0, w1);
    const inn = X + s * (rx0 + 0.3), out = X + s * rx1;
    for (const [y0, y1, m, n] of [[PF, ry, w0, door - 0.45], [PF, ry, door + 0.45, w1], [PF + 2.05, ry, door - 0.45, door + 0.45]]) wallX(inn, s, m, n, y0, y1, GREY);
    wallX(out, -s, w0, w1, PF, ry, GREY); ch.solid(Math.min(out, out + s * th), Math.max(out, out + s * th), PF, ry, w0, w1);
    for (const [z, d] of [[w0, 1], [w1, -1]]) { wallZ(z, d, a, b, PF, ry, GREY); ch.solid(a, b, PF, ry, Math.min(z, z - d * th), Math.max(z, z - d * th)); }
    floor(Math.min(X + s * SW, inn), Math.max(X + s * SW, inn), door - 0.45, door + 0.45, PF, FLOORC); wallZ(door - 0.45, 1, Math.min(X + s * SW, inn), Math.max(X + s * SW, inn), PF, PF + 2.05, GREY); wallZ(door + 0.45, -1, Math.min(X + s * SW, inn), Math.max(X + s * SW, inn), PF, PF + 2.05, GREY); ceil(Math.min(X + s * SW, inn), Math.max(X + s * SW, inn), door - 0.45, door + 0.45, PF + 2.05, GREY);
    ch.door({ ax: 'v', c: X + s * (SW + 0.15), p: door, w: 0.9, h: 2.05, hs: -1, sw: s }, PF, { id: 'service', col: 0x5f6b73, k: lit ? 0.5 : 0.06, lock: `metro:S${p.i}`, lvl: 8, snd: 'metal', far: 24, half: 0.15, name: 'service room' });
    const rot = s > 0 ? 3 : 1;
    item('locker', X + s * (rx1 - 0.25), door - 1.9, PF, rot, { tag: `metro${p.i}` }); item('rack', X + s * (rx1 - 0.28), door + 1.7, PF, rot, { tag: `metro${p.i}` }); item('toolcab', X + s * (rx0 + 1.6), w1 - 0.26, PF, 2);
  } else {
    rails(p.z0, p.z1); ceil(X - TW, X + TW, p.z0, p.z1, TCEIL, DARK); ch.solid(X - TW - 0.3, X + TW + 0.3, TCEIL, TCEIL + 0.4, p.z0, p.z1);
    const mid = (p.z0 + p.z1) / 2, wreck = !p.end && r.chance(0.5), niche = !p.end ? { s: -1, z: r.range(p.z0 + 5, p.z1 - 5) } : null;
    for (const s of [-1, 1]) {
      const w = (a, b) => { wallX(X + s * TW, -s, a, b, TF, TCEIL, GREY); ch.solid(Math.min(X + s * TW, X + s * (TW + 0.3)), Math.max(X + s * TW, X + s * (TW + 0.3)), TF, TCEIL, a, b); };
      for (const y of [TF + 1.9, TF + 2.15]) box(Math.min(X + s * TW, X + s * (TW - 0.07)), Math.max(X + s * TW, X + s * (TW - 0.07)), y, y + 0.07, p.z0, niche && niche.s === s ? niche.z - 1.1 : p.z1, 0x2f3236, 0, false, s > 0 ? 13 : 14);
      if (!niche || niche.s !== s) { w(p.z0, p.z1); continue; }
      // ниша: спрятаться от дрезины и от слухачей, в ней — шкаф
      const n0 = niche.z - 1.1, n1 = niche.z + 1.1, xo = X + s * (TW + 1.5), a = Math.min(X + s * TW, xo), b = Math.max(X + s * TW, xo), y1 = TF + 2.3;
      w(p.z0, n0); w(n1, p.z1); wallX(X + s * TW, -s, n0, n1, y1, TCEIL, GREY); ch.solid(a, b, y1, TCEIL, n0, n1);
      floor(a, b, n0, n1, TF, DARK); ceil(a, b, n0, n1, y1, DARK); wallX(xo, -s, n0, n1, TF, y1, GREY); ch.solid(Math.min(xo, xo + s * 0.3), Math.max(xo, xo + s * 0.3), TF, y1, n0, n1);
      for (const [z, d] of [[n0, 1], [n1, -1]]) { wallZ(z, d, a, b, TF, y1, GREY); ch.solid(a, b, TF, y1, Math.min(z, z - d * 0.3), Math.max(z, z - d * 0.3)); }
      item('locker', X + s * (TW + 1.25), niche.z, TF, s > 0 ? 3 : 1, { tag: 'metro' });
    }
    if (p.end) { const z = p.end > 0 ? p.z1 : p.z0; wallZ(z, -p.end, X - TW, X + TW, TF, TCEIL, GREY); ch.solid(X - TW, X + TW, TF, TCEIL, Math.min(z, z + p.end * 0.4), Math.max(z, z + p.end * 0.4)); box(X - TW, X + TW, TF, TF + 0.9, z - p.end * 1 - 0.4, z - p.end * 1 + 0.4, DARK, TEX.concrete); }
    if (wreck) carriage(mid - 8, mid + 8);
    else if (!p.end) for (let i = 0, n = 2 + r.int(3); i < n; i++) { const w = r.range(0.4, 0.9), h = r.range(0.25, 0.8), x = X + r.range(0.6, 2.5), z = r.range(p.z0 + 3, p.z1 - 3); box(x - w / 2, x + w / 2, TF, TF + h, z - w / 2, z + w / 2, r.pick([0x8a8a86, 0x6f6c64]), TEX.concrete, true, 59); }
  }

  // Лестница на улицу: марш со ступенями, стены, потолок там, где над ней уже земля.
  function shaft(S, e) {
    const [x0, x1] = e.hole, d = e.d, zb = S.z + d * SL, zt = zb + d * RUNL, lo = Math.min(zb, zt), hi = Math.max(zb, zt), n = 40, rise = (CURB - PF) / n, run = RUNL / n, zh = zt - d * HOLE;
    ch.ramp(x0, x1, lo, hi, d > 0 ? PF : CURB, d > 0 ? CURB : PF, 0.4);
    for (let i = 0; i < n; i++) {
      const a = zb + d * run * i, b = a + d * run, y = PF + rise * (i + 1), m = Math.min(a, b), M = Math.max(a, b), k = L((x0 + x1) / 2, y, (a + b) / 2);
      geo.quad(x0, y, m, x0, y, M, x1, y, M, x1, y, m, 0, 1, 0, FLOORC, k, k, k, k, TEX.concrete);
      if (d > 0) geo.quad(x0, y - rise, a, x0, y, a, x1, y, a, x1, y - rise, a, 0, 0, -1, FLOORC, k * 0.7, k * 0.7, k * 0.7, k * 0.7, TEX.concrete);
      else geo.quad(x0, y - rise, a, x1, y - rise, a, x1, y, a, x0, y, a, 0, 0, 1, FLOORC, k * 0.7, k * 0.7, k * 0.7, k * 0.7, TEX.concrete);
    }
    for (const [x, s] of [[x0, 1], [x1, -1]]) {
      const tile = TILE[S.i], ox = [Math.min(x, x - s * 0.14), Math.max(x, x - s * 0.14)];
      wallX(x, s, lo, hi, TF, CURB, tile, TEX.tile); ch.solid(ox[0], ox[1], TF, CURB - 0.02, lo, hi);
      const rx = x + s * 0.05;      // поручень
      for (let i = 0; i < 4; i++) {
        const za = lo + RUNL * i / 4, ze = lo + RUNL * (i + 1) / 4, Y = (z) => PF + (CURB - PF) * (z - zb) * d / RUNL + 0.9, a = Y(za), b = Y(ze), ka = Math.max(0.05, L(rx, a, za)), kb = Math.max(0.05, L(rx, b, ze)), xa = Math.min(x + s * 0.005, x + s * 0.07), xb = Math.max(x + s * 0.005, x + s * 0.07), xi = x + s * 0.07;
        geo.quad(xa, a, za, xa, b, ze, xb, b, ze, xb, a, za, 0, 1, 0, 0x8a7a5a, ka, kb, kb, ka, TEX.metal);
        if (s > 0) geo.quad(xi, a - 0.07, za, xi, a, za, xi, b, ze, xi, b - 0.07, ze, 1, 0, 0, 0x8a7a5a, ka, ka, kb, kb, TEX.metal); else geo.quad(xi, a - 0.07, za, xi, b - 0.07, ze, xi, b, ze, xi, a, za, -1, 0, 0, 0x8a7a5a, ka, kb, kb, ka, TEX.metal);
      }
    }
    // потолок опускается уступом: над верхней половиной хода — под самой улицей
    const step = zb + d * 2.6, s0 = Math.min(zb, step), s1 = Math.max(zb, step), t0 = Math.min(step, zh), t1 = Math.max(step, zh);
    ceil(x0, x1, s0, s1, CEIL, GREY); ch.solid(x0, x1, CEIL, CEIL + 0.3, s0, s1); ceil(x0, x1, t0, t1, -0.35, GREY); ch.solid(x0, x1, -0.35, -0.03, t0, t1);
    wallZ(step, d, x0, x1, CEIL, -0.35, GREY); ch.solid(x0, x1, CEIL, -0.35, Math.min(step, step - d * 0.3), Math.max(step, step - d * 0.3)); wallZ(zh, d, x0, x1, -0.35, 0, GREY);
    // глухая стена за верхней ступенью — земля
    wallZ(zt, -d, x0, x1, PF, CURB, GREY);
  }
  return ch.finish({ metro: true }, 4);
}

// Что видно от метро с улицы: ограда проёма и столб с буквой. В дальний план (citymesh.buildFar). ch — его кусок.
export function metroSurface(ch, P) {
  const geo = ch.geo;
  for (const S of P.stations) for (const e of S.entries) {
    const [x0, x1, z0, z1] = e.hole, d = e.d, back = d > 0 ? z0 : z1, T = 0.14, c = 0x8d8a82, y = CURB, h = CURB + 1;
    ch.wall(x0 - T, x0, 0, h, z0, z1, c, TEX.concrete, -1, 63); ch.wall(x1, x1 + T, 0, h, z0, z1, c, TEX.concrete, -1, 63);
    ch.wall(x0 - T, x1 + T, 0, h, Math.min(back, back - d * T), Math.max(back, back - d * T), c, TEX.concrete, -1, 63);
    const px = e.s > 0 ? x0 - 0.07 : x1 + 0.07, pz = d > 0 ? z1 - 0.1 : z0 + 0.1;
    ch.wall(px - 0.06, px + 0.06, y, y + 2.9, pz - 0.06, pz + 0.06, 0x3a3d42, TEX.metal, -1, 59);
    // щит с буквой M на обе стороны
    geo.box(px - 0.4, px + 0.4, y + 2.6, y + 3.4, pz - 0.05, pz + 0.05, 0xb8372f, 0, -1);
    for (const s of [-1, 1]) for (const [bx, w, y0, y1] of [[-0.22, 0.08, 2.75, 3.25], [0.22, 0.08, 2.75, 3.25], [-0.11, 0.1, 2.98, 3.2], [0.11, 0.1, 2.98, 3.2], [0, 0.1, 2.86, 3.06]]) geo.box(px + bx - w / 2, px + bx + w / 2, y + y0, y + y1, pz + s * 0.05 - 0.01, pz + s * 0.05 + 0.01, 0xf4f0e0, 0, -1, s > 0 ? 47 : 31);
  }
}
