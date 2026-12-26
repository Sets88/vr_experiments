import { rng, hash, rotX, rotZ } from './rnd.js';
import { TEX, FLOOR_H, ROOM_H, BASE_Y, WALL_EXT, floorY, QUARTER, LOT, WALK, CURB, GRAB, BEVEL, BEVELS } from './consts.js';
import { Geo, LightGrid, wallFace, flatFace, wallPieces, boxShade, mixHex, scaleHex } from './geo.js';
import { planBuilding, furnishUnit, furnishCommons, LAND, RUN } from './bldgen.js';
import { makeFurn } from './furn.js';
import { rollSpot, LOOT } from './loot.js';
import { keyOf } from './items.js';
import { quarter, footprint, groundBase, parseId, inDistrict, DISTRICT, BOUNDS, cacheHouse, USES, AVENUE_Z, AVENUES } from './citygen.js';
import { havenIn, findMarks } from './npc.js';
import { roofRoute } from './roofs.js';
import { talesOf, TOPS } from './stories.js';
import { metroPlan, onEntry } from './metro.js';
import { metroSurface } from './metromesh.js';

// Сборка кусков города: двор с улицей (site), каркас дома (frame) и помещение (unit). Чистый модуль: работает
// в воркере, на главном потоке (запасной путь) и в node (проверки).
//
// Каждый кусок — одно и то же: { key, geo — неподвижная сетка, solids — коробки для столкновений (по 6 чисел),
// ramps — лестничные марши, blocks — коробки дверей (действуют, пока дверь закрыта), parts — подвижные части
// с ручками, spots — лежащие вещи, glass — стёкла балконных дверей в сетке (их прячут, когда дверь открыта),
// light — решётка света помещения }.
//
// Каркас — всё, что у дома есть всегда: фасад с настоящими проёмами, стёкла, балконы, крыша, лестничные клетки
// и стены между квартирами (как столкновения). Стёкла снаружи тёмные и непрозрачные, а изнутри их не видно
// (грань рисуется с одной стороны) — поэтому помещения можно строить, только когда игрок рядом: с улицы в
// квартиру всё равно не заглянуть.

const EPS = 1e-6, SOOT = 0x17130f;
const FRAME = 0xd8d6cf, GLASS = 0x1b2833, GLASS_IN = 0xa9c4cf;
const WALLP = [0xd9d2c0, 0xc9cfc4, 0xd6c7b0, 0xbfc9d2, 0xd8cbbd, 0xc7bfae, 0xb8c4b0, 0xd2c4c9];
const FLOORS = [0x9c7a52, 0x8a6a45, 0xa88a60, 0x7d5f3e];
const DOORS = [0x8a6238, 0x6f4d2b, 0xd9d4c4, 0x9c8a6e, 0x5b3f27];

// Собирать ли упрощения для дальних деталей (lod.js): включает сборка для игры (worker.js), проверкам хватает подробной сетки.
export const lod = { on: false };

export class Chunk {
  constructor(key, xf) {
    this.key = key; this.xf = xf; this.geo = new Geo(xf, lod.on);
    this.sol = []; this.ramps = []; this.block = []; this.parts = []; this.spots = []; this.glass = []; this.panes = []; this.paneV = [];
    this.items = 0;
    this.pend = [];      // части мебели: какие из них останутся подвижными, решается в конце (prune)
  }

  wx(u, v) { return this.xf.ox + rotX(u, v, this.xf.r); }
  wz(u, v) { return this.xf.oz + rotZ(u, v, this.xf.r); }

  aabb(u0, u1, y0, y1, v0, v1) {
    const xa = this.wx(u0, v0), xb = this.wx(u1, v1), za = this.wz(u0, v0), zb = this.wz(u1, v1);
    return [Math.min(xa, xb), Math.max(xa, xb), y0, y1, Math.min(za, zb), Math.max(za, zb)];
  }

  solid(u0, u1, y0, y1, v0, v1) { const a = this.aabb(u0, u1, y0, y1, v0, v1); this.sol.push(a[0], a[1], a[2], a[3], a[4], a[5]); }

  // Коробка в сетке и она же — в столкновениях.
  wall(u0, u1, y0, y1, v0, v1, col, layer, light, mask = 63) { this.geo.box(u0, u1, y0, y1, v0, v1, col, layer, light, mask); this.solid(u0, u1, y0, y1, v0, v1); }

  // Пандус вдоль своей оси v: высота верха ya у v0 и yb у v1. th — толщина наклонной плиты (лестничный марш:
  // под ним пусто); 0 — сплошной до низа (скат крыши).
  ramp(u0, u1, v0, v1, ya, yb, th = 0) {
    const a = this.aabb(u0, u1, Math.min(ya, yb) - 0.2, Math.max(ya, yb), v0, v1), r = this.xf.r, flip = r === 1 || r === 2;
    this.ramps.push({ x0: a[0], x1: a[1], y0: a[2], y1: a[3], z0: a[4], z1: a[5], ax: r & 1 ? 'x' : 'z', ya: flip ? yb : ya, yb: flip ? ya : yb, th });
  }

  // Предмет из каталога: корпус — в сетку, подвижные части и вещи — списками. light: 0…1 в помещении, −1 на улице.
  // it: { id, u, v, y, rot, seed, o }; baseY — пол. opt: { burnt, key — число помещения для броска добычи,
  // loot(spot, i) → { id, n } | null | undefined (undefined — бросать по таблице), far, nosolid, tag }.
  item(it, baseY, light, opt = {}) {
    const { xf, geo } = this, f = makeFurn(it.id, rng(it.seed), it.o || {});
    const idx = this.items++;
    // плоское (коврик, ковёр) лежит чуть выше или ниже соседа: два коврика у соседних дверей заходят друг на друга
    const q = (it.rot + xf.r) & 3, X = this.wx(it.u, it.v), Z = this.wz(it.u, it.v), Y = baseY + (it.y || 0) + (f.flat ? 0.003 * (idx % 3) : 0);
    const tint = opt.burnt ? (c) => mixHex(c, SOOT, 0.72) : (c) => c;
    const lf = light < 0 ? -1 : (nx, ny, nz) => light * boxShade(nx, ny, nz);
    geo.xf = { ox: X, oz: Z, r: q };
    geo.bev = BEVELS[it.id] ?? BEVEL;      // мебель — со скруглёнными рёбрами: рёбра не режут глаз
    for (const b of f.boxes) {
      const sh = b[8];
      if (!sh) geo.cbox(b[0], Y + b[1], b[2], b[3], b[4], b[5], tint(b[6]), b[7] || 0, lf, b[1] - b[4] / 2 < 0.004 && !f.wall ? 59 : 63);
      else if (sh.ball) geo.blob(b[0], Y + b[1] + (sh.from === 0 ? -b[4] / 2 : 0), b[2], b[3], sh.from === 0 ? b[4] * 2 : b[4], b[5], tint(b[6]), b[7] || 0, light, sh.n || 12, sh.m || 6, sh.from ?? -1, sh.rough || 0, it.seed % 97);
      else geo.prism(sh.ax, b[0], Y + b[1], b[2], b[3], b[4], b[5], tint(b[6]), b[7] || 0, light, sh.r ?? 1e9, sh.k || 2, sh.taper ?? 1, sh.caps ?? 3);
    }
    geo.xf = xf; geo.bev = 0;
    if (f.solid && !opt.nosolid) {
      const xa = X + rotX(-f.w / 2, -f.d / 2, q), xb = X + rotX(f.w / 2, f.d / 2, q), za = Z + rotZ(-f.w / 2, -f.d / 2, q), zb = Z + rotZ(f.w / 2, f.d / 2, q);
      this.sol.push(Math.min(xa, xb), Math.max(xa, xb), Y, Y + f.h, Math.min(za, zb), Math.max(za, zb));
    }
    const base = this.parts.length, full = new Set();
    f.spots.forEach((s, i) => {
      let loot = opt.loot ? opt.loot(s, i) : undefined;
      if (loot === undefined) loot = rollSpot(s.tag, hash(opt.key | 0, it.seed), i, !!opt.burnt);
      if (!loot) return;
      this.spot(`${idx}.${i}`, loot, s, X, Y, Z, q, base);
      if (s.part >= 0) full.add(s.part);
      if (s.need) for (const j of s.need) full.add(j);
    });
    f.parts.forEach((p, i) => {
      this.pend.push({ i: this.parts.length, full: full.has(i), locked: !!opt.lock, rank: hash(opt.key | 0, it.seed, i, 0x9a7), X, Y, Z, q, o: p.o, lf, hb: p.hb ?? -1 });
      this.parts.push({
        id: `${idx}.${i}`, kind: p.kind, x: X + rotX(p.o[0], p.o[2], q), y: Y + p.o[1], z: Z + rotZ(p.o[0], p.o[2], q), q,
        axis: p.axis, max: p.max, boxes: p.boxes.map((b) => [b[0], b[1], b[2], b[3], b[4], b[5], tint(b[6]), b[7] || 0]), handle: p.handle,
        closed: p.closed, snd: p.snd, k: light < 0 ? 1 : light, out: light < 0, far: opt.far || 14, init: 0, name: it.id, hb: p.hb ?? -1,
        lock: opt.lock || null, lvl: opt.lvl || 0,
      });
    });
    return { f, X, Y, Z, q, idx };
  }

  spot(id, loot, s, X, Y, Z, q, base = 0) {
    const sp = { id, tag: s.tag, item: loot.id, n: loot.n, part: s.part >= 0 ? base + s.part : -1, need: s.need ? s.need.map((j) => base + j) : null, q };
    if (s.part >= 0) { sp.lx = s.p[0]; sp.ly = s.p[1]; sp.lz = s.p[2]; }
    else { sp.x = X + rotX(s.p[0], s.p[2], q); sp.y = Y + s.p[1]; sp.z = Z + rotZ(s.p[0], s.p[2], q); }
    this.spots.push(sp);
  }

  // Дверь на петлях в проёме стены. d: { ax, c — где стоит полотно, p, w, h, hs — с какой стороны петля,
  // sw — в какую сторону от стены открывается }; y — низ полотна; o: { id, col, k, lock, init, far, half — половина
  // толщины стены (коробка-преграда), boxes — своё полотно, glass, name, out }.
  door(d, y, o) {
    const dir = d.hs < 0 ? 1 : -1;      // куда от петли идёт полотно вдоль стены
    // свои оси полотна: x — от петли к ручке, z — поперёк стены; rho — поворот к осям дома, zs — куда смотрит z
    const rho = d.ax === 'u' ? (dir > 0 ? 0 : 2) : (dir > 0 ? 1 : 3), zs = d.ax === 'u' ? dir : -dir;
    const hs = d.p + d.hs * d.w / 2, hu = d.ax === 'u' ? hs : d.c, hv = d.ax === 'u' ? d.c : hs;
    const w = d.w - 0.03, h = d.h - 0.02, th = 0.04, col = o.col;
    const boxes = o.boxes ? o.boxes(w, h) : [[w / 2 + 0.015, h / 2 + 0.005, 0, w, h, th, col, o.snd === 'metal' ? TEX.metal : TEX.planks],
      [w - 0.07, 1.0, th / 2 + 0.02, 0.03, 0.12, 0.04, GRAB], [w - 0.07, 1.0, -th / 2 - 0.02, 0.03, 0.12, 0.04, GRAB]];
    const i = this.parts.length, half = o.half || 0.05;
    this.parts.push({
      id: o.id, kind: 'hinge', x: this.wx(hu, hv), y, z: this.wz(hu, hv), q: (rho + this.xf.r) & 3, axis: [0, 1, 0],
      max: -(d.sw * zs) * (o.ang || 1.75), boxes, handle: [w - 0.07, 1.0, 0], closed: 99, snd: o.snd || 'door', k: o.k, out: !!o.out,
      far: o.far || 14, init: o.init || 0, lock: o.lock || null, lvl: o.lvl || (o.lock ? 1 : 0), door: true, both: true, glass: o.glass ?? -1, name: o.name || 'door', num: o.num || 0,
    });
    const a = d.p - d.w / 2, b = d.p + d.w / 2;
    this.block.push({ part: i, box: d.ax === 'u' ? this.aabb(a, b, y, y + d.h, d.c - half, d.c + half) : this.aabb(d.c - half, d.c + half, y, y + d.h, a, b) });
    return i;
  }

  // Какие ящики и дверцы открываются. Игрок не должен перебирать пустые: подвижными остаются части, за которыми
  // что-то лежит, и пустые — столько, сколько частей с добычей осталось закрытыми (какие — по зерну). У них ручка
  // жёлтая. Остальные вплавляются в корпус закрытыми, ручка — в цвет лица: видно, что тянуть не за что. Что лежало,
  // определяется броском добычи, а не тем, забрали ли вещь: опустевший ящик остаётся ящиком.
  prune(SHUT = 2) {
    const pend = this.pend;
    if (!pend.length) return;
    // с добычей закрытыми остаются не больше SHUT частей на помещение (и столько же пустых рядом с ними): остальные
    // уже выдвинуты и распахнуты — что в них лежит, видно с порога, и тянуть за ручку не нужно
    const byRank = (a, b) => a.rank - b.rank || a.i - b.i;
    // (запертое — сейф — не в счёт: оно закрыто, пока не открыт замок)
    const fulls = pend.filter((x) => x.full && !x.locked).sort(byRank), shut = Math.min(SHUT, fulls.length);
    const ajar = new Set(fulls.slice(shut).map((x) => x.i));
    const spare = pend.filter((x) => !x.full).sort(byRank).slice(0, shut);
    const live = new Set(spare.map((x) => x.i));
    const by = new Map(pend.map((x) => [x.i, x])), map = new Int32Array(this.parts.length).fill(-1), parts = [], geo = this.geo, xf = geo.xf;
    this.parts.forEach((p, i) => {
      const x = by.get(i);
      if (x && !x.full && !live.has(i) && !x.locked) {
        geo.xf = { ox: x.X, oz: x.Z, r: x.q }; geo.bev = BEVEL;
        const n = Math.min(p.closed, p.boxes.length), face = p.boxes[0][6];
        for (let j = 0; j < n; j++) {
          // коробка на 2 мм меньше: дверца и ящик стоят вплотную к соседней мебели, и их грани не должны лечь в её плоскость
          const b = p.boxes[j], cut = (v) => Math.max(v * 0.5, v - 0.002);
          geo.cbox(x.o[0] + b[0], x.Y + x.o[1] + b[1], x.o[2] + b[2], cut(b[3]), cut(b[4]), cut(b[5]), j === x.hb ? face : b[6], b[7] || 0, x.lf, 63);
        }
        return;
      }
      if (x && x.hb >= 0 && p.boxes[x.hb]) p.boxes[x.hb][6] = GRAB;
      if (ajar.has(i)) p.init = p.max * (p.kind === 'hinge' ? 0.8 : 0.9);
      map[i] = parts.length; parts.push(p);
    });
    geo.xf = xf; geo.bev = 0;
    for (const s of this.spots) { if (s.part >= 0) s.part = map[s.part]; if (s.need) s.need = s.need.map((j) => map[j]).filter((j) => j >= 0); }
    for (const bl of this.block) bl.part = map[bl.part];
    this.parts = parts; this.pend = [];
  }

  finish(extra = {}, shut = 2) {
    this.prune(shut);
    return { key: this.key, geo: this.geo.finish(), solids: new Float32Array(this.sol), ramps: this.ramps, blocks: this.block, parts: this.parts, spots: this.spots, glass: this.glass, panes: this.panes, paneV: this.paneV, ...extra };
  }
}

// Что из куска передаётся между потоками без копии.
export function transfers(c) {
  const t = [c.geo.pos.buffer, c.geo.nrm.buffer, c.geo.col.buffer, c.geo.idx.buffer, c.solids.buffer];
  if (c.geo.cells) t.push(c.geo.cells.box.buffer, c.geo.cells.first.buffer, c.geo.cells.seg.buffer);
  if (c.light) t.push(c.light.L.buffer);
  return t;
}

// Коробка стены по её оси: ax — вдоль какой оси идёт, s0…s1 — отрезок, c0…c1 — поперёк.
const along = (ax, s0, s1, c0, c1) => (ax === 'u' ? [s0, s1, Math.min(c0, c1), Math.max(c0, c1)] : [Math.min(c0, c1), Math.max(c0, c1), s0, s1]);

// Свет лестничной клетки: у окна площадки светло, в глубине и в коридоре — сумрак.
const commonsLight = (D, uc) => (u, v) => {
  const k = Math.max(0, Math.min(1, 1 - (D - WALL_EXT - v) / 4.6)), side = Math.max(0, Math.min(1, (Math.abs(u - uc) - 1.3) / 3));
  return (0.13 + 0.42 * k) * (1 - 0.55 * side);
};

// ----------------------------------------------------------------------------------------------- помещение

// opts: { shut — номера окон (gi), закрытых щитами: света от них нет; gone — номера разобранной мебели }.
export function buildUnit(plan, unit, opts = {}) {
  const shut = new Set(opts.shut || []), gone = new Set(opts.gone || []);
  const b = plan.b, xf = { ox: b.ox, oz: b.oz, r: b.r }, ch = new Chunk(unit.key, xf), geo = ch.geo, D = b.D;
  const fy = floorY(unit.f), burnt = unit.state === 'burnt', r = rng(hash(unit.hash, 0xa11));
  const tale = unit.tale ? unit.tale.kind : '', scorch = tale === 'fire';
  const tint = (c) => (burnt ? mixHex(c, SOOT, 0.7) : scorch ? mixHex(c, SOOT, 0.5) : c);

  // свет: окна светят, двери пропускают
  const grid = new LightGrid(unit.u0, unit.v0, unit.u1, unit.v1);
  grid.rooms(unit.rooms);
  for (const w of unit.wins) if (!w.door && !shut.has(w.gi)) grid.source(w.ax, w.c, w.p, w.w, -w.out, w.kind === 'shopwin' ? 1 : 0.92);
  for (const d of unit.doors) if (d.b >= 0) grid.link(d.ax, d.c, d.p, d.w);
  grid.solve();

  const wallA = tint(r.pick(WALLP)), wallB = tint(r.pick(WALLP)), floorA = tint(r.pick(FLOORS));
  unit.rooms.forEach((room, ri) => {
    const I = room.i, t = room.t, L = (u, v) => grid.at(u, v, ri);
    const wet = t === 'bath' || t === 'kitchen', shop = t === 'sales' || t === 'store' || t === 'office';
    const fc = wet ? tint(t === 'bath' ? 0xb4c0c6 : 0xc9c2ad) : shop ? tint(0x9a9a94) : floorA;
    const fl = wet ? TEX.tile : shop ? TEX.concrete : TEX.planks;
    const wc = t === 'bath' ? tint(0xc4d2d6) : shop ? tint(0xcfcabd) : t === 'bed' ? wallB : wallA;
    flatFace(geo, I.u0, I.u1, I.v0, I.v1, fy, true, fc, fl, L);
    flatFace(geo, I.u0, I.u1, I.v0, I.v1, fy + ROOM_H, false, tint(0xdedbd2), TEX.plaster, L, 0.85);
    for (const side of ['v0', 'v1', 'u0', 'u1']) {
      const ax = side[0] === 'v' ? 'u' : 'v', line = room[side], face = I[side], nrm = side[1] === '0' ? 1 : -1, ops = [], dops = [];
      for (const d of unit.doors) {
        if (d.kind === 'sdoor' || d.ax !== ax || Math.abs(d.c - line) > EPS || (d.a !== ri && d.b !== ri)) continue;
        ops.push({ a: d.p - d.w / 2, b: d.p + d.w / 2, y0: 0, y1: d.h });
        dops.push({ a: d.p - d.w / 2, b: d.p + d.w / 2, y0: fy, y1: fy + d.h });
      }
      for (const w of unit.wins) {
        if (w.room !== ri || w.ax !== ax || Math.abs(w.c - line) > EPS) continue;
        ops.push({ a: w.p - w.w / 2, b: w.p + w.w / 2, y0: w.y0, y1: w.y1, ext: true });
      }
      const s0 = ax === 'u' ? I.u0 : I.v0, s1 = ax === 'u' ? I.u1 : I.v1;
      wallFace(geo, { ax, c: face, s0, s1, y0: fy, y1: fy + ROOM_H, nrm, ops, col: wc, layer: t === 'bath' ? TEX.tile : TEX.plaster, L, depth: Math.abs(face - line), floorCol: fc, floorLayer: fl });
      // перегородка как преграда; стены по границе помещения и наружные держит каркас дома
      const edge = ax === 'u' ? (line < EPS || Math.abs(line - unit.v1) < EPS) : (Math.abs(line - unit.u0) < EPS || Math.abs(line - unit.u1) < EPS);
      if (!edge) {
        const o0 = ax === 'u' ? room.u0 : room.v0, o1 = ax === 'u' ? room.u1 : room.v1;
        for (const [a, c, ya, yb] of wallPieces(o0, o1, fy, fy + ROOM_H, dops)) { const q = along(ax, a, c, line - 0.05, line + 0.05); ch.solid(q[0], q[1], ya, yb, q[2], q[3]); }
      }
    }
  });

  // двери между комнатами
  unit.doors.forEach((d, i) => {
    if (d.kind !== 'door' || (burnt && r.chance(0.6))) return;
    const lr = unit.rooms[d.b].i, L = grid.at(Math.min(lr.u1 - 0.3, Math.max(lr.u0 + 0.3, d.ax === 'u' ? d.p : d.c)), Math.min(lr.v1 - 0.3, Math.max(lr.v0 + 0.3, d.ax === 'u' ? d.c : d.p)), d.b);
    // запертый склад здания с назначением: стальная дверь, закрыта
    if (d.lock) ch.door(d, fy, { id: `d${i}`, col: 0x4a525c, k: Math.max(0.12, L), init: 0, name: 'storeroom', lock: d.lock.id, lvl: d.lock.lvl, snd: 'metal' });
    else ch.door(d, fy, { id: `d${i}`, col: tint(r.pick(DOORS)), k: Math.max(0.12, L), init: r.chance(0.35) ? r.range(0.5, 1) : 0, name: 'door' });
  });
  // балконная дверь: рама без стекла (стекло — в сетке каркаса, его прячут, пока дверь открыта)
  for (const w of unit.wins) {
    if (w.kind !== 'bdoor') continue;
    const c = w.c - w.out * (WALL_EXT - 0.08), col = tint(FRAME);
    ch.door({ ax: w.ax, c, p: w.p, w: w.w, h: w.y1 - w.y0, hs: w.hs, sw: -w.out }, fy + w.y0, {
      id: `b${w.gi}`, col, k: 0.8, glass: w.gi, half: 0.2, name: 'balcony door', ang: 1.6,
      boxes: (W, H) => [[0.045, H / 2, 0, 0.07, H, 0.045, col], [W - 0.02, H / 2, 0, 0.07, H, 0.045, col], [W / 2 + 0.01, 0.04, 0, W - 0.1, 0.08, 0.045, col],
        [W / 2 + 0.01, H - 0.035, 0, W - 0.1, 0.07, 0.045, col], [W / 2 + 0.01, 0.95, 0, W - 0.1, 0.06, 0.045, col],
        [W - 0.07, 1.05, 0.04, 0.03, 0.12, 0.04, GRAB], [W - 0.07, 1.05, -0.04, 0.03, 0.12, 0.04, GRAB]],
    });
  }

  // мебель и то, что в ней лежит
  const items = furnishUnit(plan, unit), keys = unit.extra.filter((e) => e.tag === 'keyhook');
  let rack = null, desk = null, top = null;
  // сейф: чертежи района и то, что положено роли (GUN — ствол по зерну помещения)
  const inSafe = unit.safe ? [...unit.extra.filter((e) => e.tag === 'safe').map((e) => ({ id: e.id, n: 1 })), ...unit.safe.loot.map(([id, n]) => ({ id: id === 'GUN' ? rng(hash(unit.hash, 0x6a5)).weighted(LOOT.gunrack.items.map((x) => [x[0], x[1]])) : id, n }))] : [];
  for (let ii = 0; ii < items.length; ii++) {
    const it = items[ii];
    if (gone.has(ii)) { ch.items++; continue; }      // номера остальных не сдвигаются
    const L = it.room >= 0 ? Math.max(0.05, grid.at(it.u, it.v, it.room)) : -1;
    const safe = it.id === 'safe' && unit.safe;
    const res = ch.item(it, fy, L, { burnt, key: unit.hash, loot: it.id === 'keyrack' || unit.haven ? () => null : safe ? (s, i) => inSafe[i] || null : undefined, lock: safe ? unit.safe.id : null, lvl: safe ? 9 : 0 });
    if (it.id === 'keyrack') rack = res;
    if (TOPS[it.id] && it.room >= 0 && !top) { top = res; top.h = TOPS[it.id]; }
    if (it.id === 'desk' && it.room >= 0 && unit.rooms[it.room].t === 'office' && !desk) desk = res;
  }
  // квартира с историей: записка на столе или кровати (нет их — на полу), доски на окнах, счёт дней на стене
  if (tale) {
    const o = unit.rooms.find((x) => x.t === 'living' || x.t === 'studio') || unit.rooms[0], I = o.i, ri = unit.rooms.indexOf(o), cu = (I.u0 + I.u1) / 2, cv = (I.v0 + I.v1) / 2;
    if (unit.tale.note) ch.spot('tale', { id: `note:${unit.key}`, n: 1 }, { tag: 'note', part: -1, need: null, p: [0, top ? top.h : 0, 0] }, top ? top.X : ch.wx(cu, cv), top ? top.Y : fy + 0.006, top ? top.Z : ch.wz(cu, cv), top ? top.q : 0);
    if (tale === 'siege') {
      for (const w of unit.wins) {
        if (w.door || w.kind === 'bdoor' || shut.has(w.gi)) continue;
        const c = w.c - w.out * (WALL_EXT + 0.03), k = Math.max(0.12, grid.at(w.ax === 'u' ? w.p : w.c - w.out * 0.7, w.ax === 'u' ? w.c - w.out * 0.7 : w.p, w.room));
        for (const [i, y] of [0.15, 0.5, 0.82].entries()) { const y0 = fy + w.y0 + (w.y1 - w.y0) * y, q = along(w.ax, w.p - w.w / 2 - 0.12, w.p + w.w / 2 + 0.12, c - 0.015, c + 0.015); geo.box(q[0], q[1], y0, y0 + 0.15, q[2], q[3], i & 1 ? 0xa67c49 : 0x7d5a33, TEX.planks, k); }
      }
      // зарубки: по три в день
      const k = Math.max(0.15, grid.at(I.u0 + 0.4, cv, ri));
      if (!unit.doors.some((d) => d.ax === 'v' && (d.a === ri || d.b === ri) && Math.abs(d.c - I.u0) < 0.3 && Math.abs(d.p - cv) < 1.2) && !unit.wins.some((w) => w.ax === 'v' && w.room === ri && Math.abs(w.c - I.u0) < 0.5 && Math.abs(w.p - cv) < 1.4)) for (let i = 0; i < 27; i++) { const z = cv - 0.5 + (i % 9) * 0.09 + Math.floor((i % 9) / 3) * 0.06, y = fy + 1.75 - Math.floor(i / 9) * 0.2; geo.box(I.u0 + 0.001, I.u0 + 0.004, y, y + 0.13, z, z + 0.012, 0x3a2f2a, 0, k); }
    }
  }
  // записки с кодами и чертежи — на столе конторы (нет стола — на полу), вместе с тем, что не влезло в сейф
  const papers = [...unit.extra.filter((e) => e.tag === 'desk'), ...inSafe.slice(5).filter((e) => e.id.startsWith('bp:'))];
  papers.forEach((e, j) => {
    if (desk) ch.spot(`n${j}`, { id: e.id, n: 1 }, { tag: 'note', part: -1, need: null, p: [0.2 + (j % 2) * 0.22, 0.752, -0.14 + Math.floor(j / 2) * 0.2] }, desk.X, desk.Y, desk.Z, desk.q);
    else { const o = unit.rooms.find((x) => x.t === 'office') || unit.rooms[0]; ch.spot(`n${j}`, { id: e.id, n: 1 }, { tag: 'note', part: -1, need: null, p: [0, 0, 0] }, ch.wx((o.i.u0 + o.i.u1) / 2 + j * 0.2, (o.i.v0 + o.i.v1) / 2), fy + 0.005, ch.wz((o.i.u0 + o.i.u1) / 2 + j * 0.2, (o.i.v0 + o.i.v1) / 2), j); }
  });
  // вещь задания на полу склада (за стальной дверью), а склада нет — на столе конторы
  unit.extra.filter((e) => e.tag === 'shelf').forEach((e, j) => {
    const o = unit.rooms.find((x) => x.t === 'store');
    if (!o) { if (desk) ch.spot(`s${j}`, { id: e.id, n: 1 }, { tag: 'note', part: -1, need: null, p: [-0.2, 0.752, 0.1] }, desk.X, desk.Y, desk.Z, desk.q); return; }
    const cu = (o.i.u0 + o.i.u1) / 2 + j * 0.3, cv = (o.i.v0 + o.i.v1) / 2;
    ch.spot(`s${j}`, { id: e.id, n: 1 }, { tag: 'note', part: -1, need: null, p: [0, 0, 0] }, ch.wx(cu, cv), fy + 0.005, ch.wz(cu, cv), 0);
  });
  // запас склада (places.STOCK): рядом с серединой пола, номера свои — вещь задания не сдвигают
  unit.extra.filter((e) => e.tag === 'stock').forEach((e, j) => {
    const o = unit.rooms.find((x) => x.t === 'store');
    if (!o) return;
    const cu = (o.i.u0 + o.i.u1) / 2 - 0.1 + j * 0.3, cv = (o.i.v0 + o.i.v1) / 2 + 0.35;
    ch.spot(`k${j}`, { id: e.id, n: e.n }, { tag: 'note', part: -1, need: null, p: [0, 0, 0] }, ch.wx(cu, cv), fy + 0.005, ch.wz(cu, cv), 0);
  });
  // ключи соседей: на крючках ключницы, а если её некуда было повесить — на полу прихожей
  keys.forEach((e, j) => {
    if (rack) ch.spot(`k${j}`, { id: e.id, n: 1 }, { tag: 'keyhook', part: -1, need: null, p: [-0.1 + (j % 3) * 0.1, 0.03 - Math.floor(j / 3) * 0.06, 0.012] }, rack.X, rack.Y, rack.Z, rack.q);
    else {
      const h = unit.rooms.find((x) => x.t === 'hall') || unit.rooms[0];
      ch.spot(`k${j}`, { id: e.id, n: 1 }, { tag: 'keyhook', part: -1, need: null, p: [0, 0, 0] }, ch.wx((h.i.u0 + h.i.u1) / 2 + j * 0.12, (h.i.v0 + h.i.v1) / 2), fy + 0.005, ch.wz((h.i.u0 + h.i.u1) / 2 + j * 0.12, (h.i.v0 + h.i.v1) / 2), 0);
    }
  });
  if (plan.cache === unit.key) {
    // тайник: пистолет, патроны и аптечка на полу прихожей
    const h = unit.rooms.find((x) => x.t === 'hall') || unit.rooms[0], cu = (h.i.u0 + h.i.u1) / 2, cv = (h.i.v0 + h.i.v1) / 2;
    [['pistol', 1], ['ammo9', 14], ['medkit', 1]].forEach(([id, n], j) => {
      ch.spot(`cache${j}`, { id, n }, { tag: 'cache', part: -1, need: null, p: [0, 0, 0] }, ch.wx(cu + (j - 1) * 0.22, cv + 0.3), fy + 0.005, ch.wz(cu + (j - 1) * 0.22, cv + 0.3), j);
    });
  }
  return ch.finish({ light: grid.pack(xf, fy, fy + ROOM_H), unit: unit.key, D });
}

// ----------------------------------------------------------------------------------------------- каркас дома

// Двускатная крыша в осях дома: конёк вдоль дома посередине, свесы на OVER за стены. Скаты видны и снизу
// (свес), торцы — треугольники цвета стены. Рисуется и на каркасе дома, и на его дальнем силуэте.
const OVER = 0.45;
export function gableRoof(geo, b, topY, wallLayer) {
  const L = b.L, D = b.D, h = b.roofH, m = D / 2, o = OVER, ye = topY - (o * h) / m, yr = topY + h, col = b.roofCol, dark = scaleHex(col, 0.55);
  const nl = Math.hypot(h, m), ny = m / nl, nz = h / nl;
  geo.quad(-o, ye, -o, L + o, ye, -o, L + o, yr, m, -o, yr, m, 0, ny, -nz, col, -1, -1, -1, -1, TEX.rust);
  geo.quad(-o, ye, D + o, L + o, ye, D + o, L + o, yr, m, -o, yr, m, 0, ny, nz, col, -1, -1, -1, -1, TEX.rust);
  geo.quad(-o, ye - 0.02, -o, L + o, ye - 0.02, -o, L + o, yr - 0.02, m, -o, yr - 0.02, m, 0, -ny, nz, dark, 0.5, 0.5, 0.5, 0.5, 0);
  geo.quad(-o, ye - 0.02, D + o, L + o, ye - 0.02, D + o, L + o, yr - 0.02, m, -o, yr - 0.02, m, 0, -ny, -nz, dark, 0.5, 0.5, 0.5, 0.5, 0);
  geo.quad(0, topY, 0, 0, topY, D, 0, yr, m, 0, yr, m, -1, 0, 0, b.wall, -1, -1, -1, -1, wallLayer);
  geo.quad(L, topY, 0, L, topY, D, L, yr, m, L, yr, m, 1, 0, 0, b.wall, -1, -1, -1, -1, wallLayer);
}

export function buildFrame(plan) {
  const b = plan.b, xf = { ox: b.ox, oz: b.oz, r: b.r }, ch = new Chunk(`frame:${b.id}`, xf), geo = ch.geo, L = b.L, D = b.D;
  const topY = floorY(b.floors), wallL = TEX[b.tex] || TEX.concrete, r = rng(hash(b.h, 0xf7a));
  const sun = () => -1;

  // цоколь, крыша, парапет
  // цоколь: бока — до пола первого этажа, а верх чуть ниже: с ним в одной плоскости лежали бы полы квартир и площадок
  geo.box(-0.04, L + 0.04, 0, BASE_Y, -0.04, D + 0.04, scaleHex(b.wall, 0.62), TEX.concrete, -1, 51);
  geo.box(-0.04, L + 0.04, 0, BASE_Y - 0.015, -0.04, D + 0.04, scaleHex(b.wall, 0.62), TEX.concrete, -1, 8);
  if (b.roof === 'gable') {
    // двускатная: по скатам можно ходить (пандусы), торцы — глухие ступени, труба
    const h = b.roofH, m = D / 2;
    gableRoof(geo, b, topY, wallL);
    ch.ramp(-OVER, L + OVER, 0, m, topY, topY + h); ch.ramp(-OVER, L + OVER, m, D, topY + h, topY);
    for (let k = 0; k < 4; k++) for (const u0 of [0, L - 0.3]) ch.solid(u0, u0 + 0.3, topY + (h * k) / 4, topY + (h * (k + 1)) / 4, (m * k) / 4, D - (m * k) / 4);
    const cu = L * (0.25 + 0.5 * r()), cv = m - 1.6, cy = topY + h * (cv / m);
    ch.wall(cu - 0.3, cu + 0.3, cy - 0.3, topY + h + 0.55, cv - 0.3, cv + 0.3, 0x7d5546, TEX.brick, -1, 59);
    geo.box(cu - 0.36, cu + 0.36, topY + h + 0.55, topY + h + 0.63, cv - 0.36, cv + 0.36, 0x55504a, TEX.concrete, -1);
  } else {
    geo.quad(0, topY, 0, 0, topY, D, L, topY, D, L, topY, 0, 0, 1, 0, 0x4c4b48, -1, -1, -1, -1, TEX.gravel);
    for (const [u0, u1, v0, v1] of [[0, L, 0, 0.25], [0, L, D - 0.25, D], [0, 0.25, 0.25, D - 0.25], [L - 0.25, L, 0.25, D - 0.25]]) ch.wall(u0, u1, topY, topY + 0.7, v0, v1, b.trim, TEX.concrete, -1, 59);
  }
  if (b.zone === 4) {
    // центр перестроен машинами: по каждому перекрытию — светлый шов (цвет отделки), на крыше башен и Узла —
    // мачта с фонарём; так дома читаются не как жильё
    for (let f = 1; f <= b.floors; f++) {
      const y = floorY(f) - 0.06, e = 0.06;
      geo.box(-e, L + e, y, y + 0.12, -e, 0, b.trim, TEX.metal, 1); geo.box(-e, L + e, y, y + 0.12, D, D + e, b.trim, TEX.metal, 1);
      geo.box(-e, 0, y, y + 0.12, 0, D, b.trim, TEX.metal, 1); geo.box(L, L + e, y, y + 0.12, 0, D, b.trim, TEX.metal, 1);
    }
    if (b.roof === 'flat' && (b.floors >= 8 || b.use === 'node')) for (const u of b.use === 'node' ? [L * 0.25, L * 0.75] : [L * 0.5]) {
      const h = b.use === 'node' ? 14 : 8;
      ch.wall(u - 0.25, u + 0.25, topY, topY + h, D / 2 - 0.25, D / 2 + 0.25, 0x1c1b22, TEX.metal, -1);
      geo.box(u - 0.6, u + 0.6, topY + h, topY + h + 0.5, D / 2 - 0.6, D / 2 + 0.6, b.use === 'node' ? 0xff4adf : b.trim, TEX.metal, 1);
    }
  }

  // фасады по этажам: настоящие проёмы. Стекло окна — отдельная преграда (panes): тело и рука в него упираются,
  // а взгляд машины и пуля проходят
  const sides = [{ ax: 'u', c: 0, nrm: -1, s0: 0, s1: L }, { ax: 'u', c: D, nrm: 1, s0: 0, s1: L }, { ax: 'v', c: 0, nrm: -1, s0: 0, s1: D }, { ax: 'v', c: L, nrm: 1, s0: 0, s1: D }];
  for (let f = 0; f < b.floors; f++) {
    const fy = floorY(f);
    for (const sd of sides) {
      const ops = [], dops = [];
      for (const w of plan.wins) {
        if (w.f !== f || w.ax !== sd.ax || Math.abs(w.c - sd.c) > EPS) continue;
        ops.push({ a: w.p - w.w / 2, b: w.p + w.w / 2, y0: w.y0, y1: w.y1 });
        dops.push({ a: w.p - w.w / 2, b: w.p + w.w / 2, y0: fy + w.y0, y1: fy + w.y1 });
      }
      if (f === 0 && sd.ax === 'u' && sd.c === D) for (const sec of plan.secs) { ops.push({ a: sec.uc - 0.55, b: sec.uc + 0.55, y0: 0, y1: 2.15 }); dops.push({ a: sec.uc - 0.55, b: sec.uc + 0.55, y0: fy, y1: fy + 2.15 }); }
      wallFace(geo, { ...sd, y0: fy, y1: fy + FLOOR_H, ops, col: b.wall, layer: wallL, L: sun, depth: WALL_EXT, seg: 1e9, floorCol: 0x8a8a86, floorLayer: TEX.concrete, revCol: 0xcfccc2, revLayer: 0 });
      for (const [a, c, ya, yb] of wallPieces(sd.s0, sd.s1, fy, fy + FLOOR_H, dops)) { const q = along(sd.ax, a, c, sd.c, sd.c - sd.nrm * WALL_EXT); ch.solid(q[0], q[1], ya, yb, q[2], q[3]); }
    }
  }

  // окна: стекло (видно только снаружи), рама, отлив
  for (const w of plan.wins) {
    if (w.kind === 'sdoor') continue;
    const fy = floorY(w.f), y0 = fy + w.y0, y1 = fy + w.y1, a = w.p - w.w / 2, c = w.p + w.w / 2, g = w.c - w.out * 0.1;
    const un = w.unit >= 0 ? plan.units[w.unit] : null, fc = un && un.state === 'burnt' ? mixHex(FRAME, SOOT, 0.7) : FRAME;
    const gv = geo.count;      // первая вершина стекла: выбитое стекло прячут (city.js: breakPane)
    if (w.kind === 'bdoor') ch.glass.push({ gi: w.gi, v: geo.count });
    if (w.ax === 'u') geo.quad(a, y0, g, c, y0, g, c, y1, g, a, y1, g, 0, 0, w.out, GLASS, -1, -1, -1, -1, TEX.glass);
    else geo.quad(g, y0, a, g, y0, c, g, y1, c, g, y1, a, w.out, 0, 0, GLASS, -1, -1, -1, -1, TEX.glass);
    // изнутри — вторая грань, сразу за первой: по ней видно, что стекло на месте (выбивают обе — восемь вершин)
    { const gi = g - w.out * 0.004;
      if (w.ax === 'u') geo.quad(a, y0, gi, c, y0, gi, c, y1, gi, a, y1, gi, 0, 0, -w.out, GLASS_IN, 0.8, 0.8, 0.8, 0.8, TEX.glassIn);
      else geo.quad(gi, y0, a, gi, y0, c, gi, y1, c, gi, y1, a, -w.out, 0, 0, GLASS_IN, 0.8, 0.8, 0.8, 0.8, TEX.glassIn); }
    if (w.kind === 'bdoor') continue;
    { const q = along(w.ax, a, c, g - 0.06, g + 0.06); ch.panes.push(ch.aabb(q[0], q[1], y0, y1, q[2], q[3])); ch.paneV.push(gv); }
    const T = 0.05, bx = (s0, s1, ya, yb, c0, c1, col, solid) => { const q = along(w.ax, s0, s1, c0, c1); geo.box(q[0], q[1], ya, yb, q[2], q[3], col, 0, -1); if (solid) ch.solid(q[0], q[1], ya, yb, q[2], q[3]); };
    bx(a, a + T, y0, y1, g - 0.035, g + 0.035, fc); bx(c - T, c, y0, y1, g - 0.035, g + 0.035, fc);
    bx(a + T, c - T, y0, y0 + T, g - 0.035, g + 0.035, fc); bx(a + T, c - T, y1 - T, y1, g - 0.035, g + 0.035, fc);
    if (w.kind === 'win') bx(w.p - 0.025, w.p + 0.025, y0 + T, y1 - T, g - 0.03, g + 0.03, fc);
    else if (w.kind === 'fixed') bx(a + T, c - T, (y0 + y1) / 2 - 0.02, (y0 + y1) / 2 + 0.02, g - 0.03, g + 0.03, fc);
    bx(a - 0.06, c + 0.06, y0 - 0.04, y0, w.c, w.c + w.out * 0.1, 0x8f9498, true);      // отлив: за него можно взяться
  }

  // балконы: плита и глухое ограждение с трёх сторон
  for (const u of plan.units) {
    if (!u.balcony) continue;
    const bc = u.balcony, fy = floorY(u.f), T = 0.05, H = 1.05;
    ch.wall(bc.u0, bc.u1, fy - 0.15, fy, bc.v0, bc.v1, 0xa9a69c, TEX.concrete, -1);
    ch.wall(bc.u0, bc.u1, fy, fy + H, bc.v1 - T, bc.v1, b.trim, TEX.metal, -1, 59);
    ch.wall(bc.u0, bc.u0 + T, fy, fy + H, bc.v0, bc.v1 - T, b.trim, TEX.metal, -1, 59);
    ch.wall(bc.u1 - T, bc.u1, fy, fy + H, bc.v0, bc.v1 - T, b.trim, TEX.metal, -1, 59);
  }

  // перекрытия: сплошные, кроме проёма лестницы
  for (let f = 0; f <= b.floors; f++) {
    const y1 = floorY(f), y0 = f === 0 ? 0 : y1 - 0.25;
    if (f === 0 || f === b.floors) { ch.solid(0, L, y0, y1, 0, D); continue; }
    ch.solid(0, L, y0, y1, 0, D - 5.4);
    for (const sec of plan.secs) {
      ch.solid(sec.u0, sec.uc - 1.4, y0, y1, D - 5.4, D); ch.solid(sec.uc + 1.4, sec.u1, y0, y1, D - 5.4, D);
      ch.solid(sec.uc - 1.4, sec.uc + 1.4, y0, y1, D - LAND, D);
    }
  }

  // стены по границам помещений и входные двери
  for (const u of plan.units) {
    const fy = floorY(u.f), e = u.entry, cl = commonsLight(D, plan.secs[u.sec].uc);
    const side = (ax, c, s0, s1) => {
      const ops = e && e.kind === 'entry' && e.ax === ax && Math.abs(e.c - c) < EPS ? [{ a: e.p - e.w / 2, b: e.p + e.w / 2, y0: fy, y1: fy + e.h }] : [];
      for (const [a, bb, ya, yb] of wallPieces(s0, s1, fy, fy + ROOM_H, ops)) { const q = along(ax, a, bb, c - 0.1, c + 0.1); ch.solid(q[0], q[1], ya, yb, q[2], q[3]); }
    };
    if (u.u0 > EPS) side('v', u.u0, u.v0, u.v1);
    if (u.u1 < L - EPS) side('v', u.u1, u.v0, u.v1);
    if (u.v1 < D - EPS) side('u', u.v1, u.u0, u.u1);
    if (e && e.kind === 'entry' && u.state !== 'burnt') {
      const k = cl(e.ax === 'u' ? e.p : e.c, e.ax === 'u' ? e.c : e.p) * 0.9;
      ch.door(e, fy, { id: `e${u.i}`, col: r.pick(DOORS), k, half: 0.1, lock: u.state === 'locked' ? keyOf(u.key) : null, name: 'apartment', num: u.num, init: u.state === 'open' && r.chance(0.3) ? r.range(0.3, 1.2) : 0 });
    } else if (e && e.kind === 'sdoor') {
      ch.door({ ...e, c: e.c + 0.15 }, fy, { id: `e${u.i}`, col: u.place ? scaleHex(USES[u.place].sign, 0.7) : 0x5b4a3a, k: 1, out: true, half: 0.15, far: 70, name: u.place || 'shop', init: r.chance(0.5) ? 0.9 : 0 });
      // вывеска здания с назначением: цветная доска над входом и знак на ней — видно с другой стороны улицы
      if (u.place) {
        const S = USES[u.place], p = e.p, y = fy + 2.47, hi = 0xf2ede0;
        geo.box(p - 1.9, p + 1.9, y, y + 0.5, -0.16, -0.02, S.sign, 0, -1, 59);
        geo.box(p - 1.9, p + 1.9, y + 0.5, y + 0.55, -0.2, -0.02, scaleHex(S.sign, 0.6), 0, -1, 63);
        const m = (x0, x1, y0, y1) => geo.box(p + x0, p + x1, y + y0 * 0.8, y + y1 * 0.8, -0.19, -0.16, hi, 0, -1, 59);
        if (u.place === 'pharmacy') { m(-0.08, 0.08, 0.1, 0.52); m(-0.22, 0.22, 0.24, 0.38); }
        else if (u.place === 'station') { m(-0.26, 0.26, 0.3, 0.5); m(-0.18, 0.18, 0.18, 0.3); m(-0.08, 0.08, 0.08, 0.18); }
        else if (u.place === 'gunshop') { m(-0.36, 0.2, 0.32, 0.42); m(0.08, 0.2, 0.14, 0.32); m(-0.36, -0.3, 0.42, 0.48); }
        else if (u.place === 'hardware') { m(-0.05, 0.05, 0.08, 0.4); m(-0.2, 0.2, 0.4, 0.52); }
        else if (u.place === 'depot') { m(-0.3, 0.3, 0.1, 0.16); m(-0.3, -0.04, 0.2, 0.44); m(0.04, 0.3, 0.2, 0.44); }
        else if (u.place === 'hotel') { m(-0.3, 0.3, 0.12, 0.24); m(-0.3, -0.22, 0.24, 0.5); m(-0.16, 0.02, 0.24, 0.34); }
        else { m(-0.24, 0.24, 0.14, 0.2); m(-0.2, 0.2, 0.24, 0.3); m(-0.06, 0.06, 0.3, 0.5); }
        for (const sx of [-1, 1]) { m(sx * 1.7 - 0.05, sx * 1.7 + 0.05, 0.1, 0.52); m(sx * 1.2 - 0.3, sx * 1.2 + 0.3, 0.26, 0.36); }
      }
    }
  }

  // лестничные клетки
  const wc = 0xb9c2b4, wc2 = 0xcfcabd, stepC = 0x9a9a94, fc = 0x8f8d86;
  for (const sec of plan.secs) {
    const uc = sec.uc, a0 = uc - 1.3, a1 = uc + 1.3, vb = D - 5.3, vf = D - WALL_EXT, vl = D - LAND, vh = vl - RUN, B = sec.type === 'B';
    const cl = commonsLight(D, uc), lite = (k) => (nx, ny, nz) => k * boxShade(nx, ny, nz);
    ch.solid(uc - 1.4, uc + 1.4, BASE_Y, topY - 0.25, D - 5.5, vb);
    if (b.floors > 1) ch.wall(uc - 0.05, uc + 0.05, BASE_Y, floorY(b.floors - 1) + 1.0, vh, vl, wc2, TEX.plaster, lite(0.3), 59);
    // подъезд: дверь, козырёк и приступок сбоку — с него достают до козырька
    // Козырёк тянется влево до балконов второго этажа: с него перелезают через их ограждение. Приступок стоит
    // справа от козырька, не под ним — иначе на нём не выпрямиться.
    const hw = Math.min(B ? 6.3 : 2.9, uc - 0.3);
    ch.wall(uc - hw, uc + 1.8, BASE_Y + 2.5, BASE_Y + 2.62, D, D + 1.4, b.trim, TEX.concrete, -1);
    ch.wall(uc + 1.85, uc + 2.15, CURB, 1.3, D, D + 1.3, scaleHex(b.wall, 0.75), TEX.concrete, -1, 59);
    geo.box(uc - 1.3, uc - 1.22, CURB, BASE_Y + 2.5, D + 1.3, D + 1.38, 0x55595c, TEX.metal, -1, 51);
    geo.box(uc - 1.3, uc + 1.05, CURB, BASE_Y, D, D + 1.0, 0x8a8a86, TEX.concrete, -1, 59);      // ступень крыльца
    ch.solid(uc - 1.3, uc + 1.05, CURB, BASE_Y, D, D + 1.0);
    ch.door({ ax: 'u', c: D - 0.15, p: uc, w: 1.1, h: 2.15, hs: sec.i & 1 ? 1 : -1, sw: 1 }, BASE_Y, { id: `in${sec.i}`, col: 0x4f5a5f, k: 1, out: true, half: 0.15, far: 70, snd: 'metal', name: 'entrance', init: r.chance(0.6) ? r.range(0.6, 1.5) : 0 });

    for (let f = 0; f < b.floors; f++) {
      const fy = floorY(f), top = f === b.floors - 1, floorHere = sec.units.filter((u) => u.f === f);
      const face = (o) => wallFace(geo, { y0: fy, y1: fy + (top ? ROOM_H : FLOOR_H), col: f === 0 ? wc : wc2, layer: TEX.plaster, L: cl, depth: 0.1, floorCol: fc, floorLayer: TEX.concrete, ops: [], ...o });
      const entries = (ax, c) => floorHere.filter((u) => u.entry.kind === 'entry' && u.entry.ax === ax && Math.abs(u.entry.c - c) < EPS).map((u) => ({ a: u.entry.p - u.entry.w / 2, b: u.entry.p + u.entry.w / 2, y0: 0, y1: u.entry.h }));
      // стены клетки
      face({ ax: 'v', c: a0, s0: vb, s1: B ? vl + 0.1 : vf, nrm: 1, ops: entries('v', uc - 1.4) });
      face({ ax: 'v', c: a1, s0: vb, s1: B ? vl + 0.1 : vf, nrm: -1, ops: entries('v', uc + 1.4) });
      face({ ax: 'u', c: vb, s0: a0, s1: a1, nrm: 1 });
      const front = f === 0 ? [{ a: uc - 0.55, b: uc + 0.55, y0: 0, y1: 2.15, ext: true }] : sec.wins.filter((w) => w.f === f).map((w) => ({ a: w.p - w.w / 2, b: w.p + w.w / 2, y0: w.y0, y1: w.y1, ext: true }));
      face({ ax: 'u', c: vf, s0: B ? uc - 4.7 : a0, s1: B ? uc + 4.7 : a1, nrm: -1, ops: front });
      // пол площадки и потолок над ней
      if (f === 0) flatFace(geo, a0, a1, vb, vf, fy, true, fc, TEX.concrete, cl);
      else {
        flatFace(geo, a0, a1, vl, vf, fy, true, fc, TEX.concrete, cl);
        geo.quad(a0, fy - 0.25, vl, a1, fy - 0.25, vl, a1, fy, vl, a0, fy, vl, 0, 0, -1, fc, 0.2, 0.2, 0.2, 0.2, TEX.concrete);
      }
      if (top) flatFace(geo, a0, a1, vb, vf, fy + ROOM_H, false, 0xd6d3ca, TEX.plaster, cl, 0.8);
      else flatFace(geo, a0, a1, vl, vf, fy + ROOM_H, false, 0xd6d3ca, TEX.plaster, cl, 0.8);
      // коридор к квартирам (тип B): два крыла вдоль лицевой стены
      if (B) for (const s of [-1, 1]) {
        const u0 = s < 0 ? uc - 4.7 : a1, u1 = s < 0 ? a0 : uc + 4.7;
        flatFace(geo, u0, u1, vl + 0.1, vf, fy, true, fc, TEX.concrete, cl);
        flatFace(geo, u0, u1, vl + 0.1, vf, fy + ROOM_H, false, 0xd6d3ca, TEX.plaster, cl, 0.8);
        face({ ax: 'u', c: vl + 0.1, s0: u0, s1: u1, nrm: 1, y1: fy + ROOM_H, ops: entries('u', vl) });
        face({ ax: 'v', c: s < 0 ? uc - 4.7 : uc + 4.7, s0: vl + 0.1, s1: vf, nrm: -s, y1: fy + ROOM_H, ops: entries('v', uc + s * 4.8) });
      }
      if (top) {
        // ограждение последней площадки: марша вверх нет, за краем — пролёт
        if (b.floors > 1) ch.wall(uc + 0.05, a1, fy, fy + 1.0, vl - 0.06, vl, 0x55595c, TEX.metal, lite(0.4), 59);
        continue;
      }
      // марши: первый — по правой половине вглубь, до промежуточной площадки; второй — по левой обратно, на этаж выше
      const rise = 1.5 / 9, tread = RUN / 9;
      for (let i = 0; i < 9; i++) {
        const v1 = vl - i * tread, y = fy + (i + 1) * rise, k = cl(uc, v1 - tread / 2);
        geo.box(uc + 0.05, a1, y - rise, y, v1 - tread, v1, stepC, TEX.concrete, lite(k), 8 | 32);
        const v0 = vh + i * tread, y2 = fy + 1.5 + (i + 1) * rise;
        geo.box(a0, uc - 0.05, y2 - rise, y2, v0, v0 + tread, stepC, TEX.concrete, lite(cl(uc, v0 + tread / 2)), 8 | 16);
      }
      const ku = 0.16;
      geo.quad(uc + 0.05, fy - 0.2, vl, a1, fy - 0.2, vl, a1, fy + 1.3, vh, uc + 0.05, fy + 1.3, vh, 0, -0.86, 0.51, stepC, ku, ku, ku, ku, TEX.concrete);
      geo.quad(a0, fy + 1.3, vh, uc - 0.05, fy + 1.3, vh, uc - 0.05, fy + 2.8, vl, a0, fy + 2.8, vl, 0, -0.86, -0.51, stepC, ku, ku, ku, ku, TEX.concrete);
      ch.ramp(uc, uc + 1.4, vh, vl, fy + 1.5, fy, 0.2);
      ch.ramp(uc - 1.4, uc, vh, vl, fy + 1.5, fy + 3.0, 0.2);
      ch.wall(a0, a1, fy + 1.35, fy + 1.5, vb, vh, stepC, TEX.concrete, lite(cl(uc, vb + 0.6)));
    }
  }

  // коврики и почтовые ящики
  for (const it of furnishCommons(plan)) {
    const u = plan.byKey.get(it.unit), where = u.keyAt ? u.keyAt.where : null, cl = commonsLight(D, plan.secs[u.sec].uc);
    const key = { id: keyOf(u.key), n: 1 };
    ch.item(it, floorY(it.f), cl(it.u, it.v), { key: u.hash, far: 10, nosolid: true, loot: (s) => (s.tag === 'mat' ? (where === 'mat' ? key : null) : s.tag === 'mail' && where === 'mail' ? key : undefined) });
  }
  return ch.finish({ building: b.id });
}

// ----------------------------------------------------------------------------------------------- двор и улица

export function buildSite(seed, qx = 0, qz = 0) {
  const q = quarter(seed, qx, qz), ch = new Chunk(`site:${qx}_${qz}`, { ox: 0, oz: 0, r: 0 }), geo = ch.geo, cx = q.cx, cz = q.cz;
  const r = rng(hash(seed, qx, qz, 0x517e)), bushes = [];
  const flat = (x0, x1, z0, z1, y, col, layer) => geo.quad(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0, 0, 1, 0, col, -1, -1, -1, -1, layer);

  // двор: отмостка у домов, проезды, песок площадки
  for (const b of q.buildings) { const f = footprint(b, 2.2); flat(f[0], f[1], f[2], f[3], CURB + 0.008, 0x8f8d86, TEX.concrete); }
  for (const p of q.paved) flat(cx + p[0], cx + p[1], cz + p[2], cz + p[3], CURB + 0.012, 0x55555a, TEX.asphalt);
  if (q.play) flat(q.play.x - 5, q.play.x + 5, q.play.z - 5, q.play.z + 5, CURB + 0.014, 0xb9a47a, TEX.dirt);

  // машины, баки, скамейки
  for (const p of q.props) {
    if (p.gone) { ch.items++; continue; }      // номера остальных предметов — те же, что были
    ch.item({ id: p.id, u: p.x, v: p.z, y: 0, rot: p.rot, seed: p.seed, o: p.o }, groundBase(p.x, p.z), -1, {
      key: hash(seed, qx, qz, 0x51e), far: 30, loot: p.o && p.o.start ? (s) => (s.tag === 'glove' ? { id: 'flashlight', n: 1 } : s.tag === 'trunk' && p.o.hammer ? { id: 'hammer', n: 1 } : undefined) : undefined,
    });
  }

  // гаражи: коробки с плоской крышей — на неё можно влезть; открытые — с верстаком внутри
  for (const g of q.garages) {
    const T = 0.12, y0 = CURB, y1 = 2.4, wc = 0x7d6f5c;
    ch.wall(g.x0, g.x0 + T, y0, y1, g.z0, g.z1, wc, TEX.brick, -1, 59); ch.wall(g.x1 - T, g.x1, y0, y1, g.z0, g.z1, wc, TEX.brick, -1, 59);
    ch.wall(g.x0 + T, g.x1 - T, y0, y1, g.z1 - T, g.z1, wc, TEX.brick, -1, 59);
    const nb = (x) => q.garages.some((o) => o !== g && Math.abs(o.z0 - g.z0) < 0.01 && (Math.abs(o.x0 - x) < 0.01 || Math.abs(o.x1 - x) < 0.01));
    ch.wall(g.x0 - (nb(g.x0) ? 0 : 0.1), g.x1 + (nb(g.x1) ? 0 : 0.1), y1, y1 + 0.14, g.z0 - 0.25, g.z1 + 0.1, 0x55595c, TEX.rust, -1, nb(g.x0) ? (nb(g.x1) ? 60 : 62) : nb(g.x1) ? 61 : 63);
    geo.quad(g.x0 + T, y0 + 0.01, g.z0, g.x0 + T, y0 + 0.01, g.z1 - T, g.x1 - T, y0 + 0.01, g.z1 - T, g.x1 - T, y0 + 0.01, g.z0, 0, 1, 0, 0x7a7a76, 0.6, 0.35, 0.35, 0.6, TEX.concrete);
    if (!g.open) { ch.wall(g.x0 + T, g.x1 - T, y0, y1, g.z0, g.z0 + 0.06, 0x5a6a5c, TEX.rust, -1, 59); continue; }
    geo.box(g.x0 + T, g.x1 - T, y1 - 0.35, y1, g.z0, g.z0 + 0.05, 0x5a6a5c, TEX.rust, -1, 59);      // поднятые ворота
    const cxg = (g.x0 + g.x1) / 2, rr = rng(g.seed), o = { key: hash(seed, g.seed), far: 20 };
    ch.item({ id: 'workbench', u: cxg - 0.3, v: g.z1 - T - 0.33, y: 0, rot: 2, seed: rr.int(1e9), o: null }, y0, 0.36, o);
    // подарок стартового двора: в шкафу с инструментом точно лежит молоток
    let gift = g.gift;
    ch.item({ id: 'toolcab', u: g.x1 - T - 0.23, v: g.z0 + 2.0, y: 0, rot: 1, seed: rr.int(1e9), o: null }, y0, 0.45, gift ? { ...o, loot: (s) => { if (!gift || s.tag !== 'tools') return undefined; const id = gift; gift = null; return { id, n: 1 }; } } : o);
    // и бита на полу у входа: с первой минуты есть чем отбиться
    if (g.gift) ch.spot('giftbat', { id: 'bat', n: 1 }, { tag: 'gift', part: -1, need: null, p: [0, 0, 0] }, ch.wx(cxg + 0.4, g.z0 + 1.3), y0 + 0.012, ch.wz(cxg + 0.4, g.z0 + 1.3), 1);
    ch.item({ id: 'rack', u: g.x0 + T + 0.26, v: g.z0 + 2.6, y: 0, rot: 3, seed: rr.int(1e9), o: null }, y0, 0.45, o);
  }

  // площадка: горка (на помост влезают), качели, песочница
  if (q.play) {
    const px = q.play.x, pz = q.play.z, y = CURB, red = 0x9a4d43, blue = 0x3f5a7a, yel = 0xb59a54;
    for (const [dx, dz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) geo.prism(1, px - 3 + dx, y + 1.0, pz + dz, 0.1, 2.0, 0.1, blue, TEX.metal, -1, 1e9, 2, 1, 2);
    ch.wall(px - 3.65, px - 2.35, y + 1.15, y + 1.25, pz - 0.65, pz + 0.65, yel, TEX.planks, -1);
    geo.box(px - 3.65, px - 2.35, y + 1.95, y + 2.0, pz - 0.65, pz - 0.6, red, 0, -1); geo.box(px - 3.65, px - 2.35, y + 1.95, y + 2.0, pz + 0.6, pz + 0.65, red, 0, -1);
    geo.quad(px - 2.35, y + 1.25, pz - 0.35, px - 2.35, y + 1.25, pz + 0.35, px - 0.2, y + 0.1, pz + 0.35, px - 0.2, y + 0.1, pz - 0.35, 0.47, 0.88, 0, 0xb9bcc0, -1, -1, -1, -1, TEX.metal);
    geo.quad(px - 2.35, y + 1.2, pz - 0.35, px - 0.2, y + 0.05, pz - 0.35, px - 0.2, y + 0.05, pz + 0.35, px - 2.35, y + 1.2, pz + 0.35, -0.47, -0.88, 0, 0x7a7d80, -1, -1, -1, -1, TEX.metal);
    for (let i = 0; i < 4; i++) geo.box(px - 3.9, px - 3.65, y + 0.25 + i * 0.28, y + 0.29 + i * 0.28, pz - 0.3, pz + 0.3, red, 0, -1);
    // качели
    for (const s of [-1, 1]) { geo.prism(1, px + 2.5 + s * 1.4, y + 1.1, pz + 2.5, 0.1, 2.2, 0.1, blue, TEX.metal, -1, 1e9, 2, 1, 0); }
    geo.prism(0, px + 2.5, y + 2.24, pz + 2.5, 2.9, 0.1, 0.1, blue, TEX.metal, -1);
    for (const s of [-0.6, 0.6]) { geo.box(px + 2.5 + s - 0.22, px + 2.5 + s + 0.22, y + 0.5, y + 0.54, pz + 2.38, pz + 2.62, yel, TEX.planks, -1); for (const e of [-0.2, 0.2]) geo.box(px + 2.5 + s + e - 0.01, px + 2.5 + s + e + 0.01, y + 0.54, y + 2.2, pz + 2.49, pz + 2.51, 0x55595c, 0, -1, 51); }
    // песочница
    for (const [x0, x1, z0, z1] of [[1, 3.4, -3.4, -3.3], [1, 3.4, -1.1, -1], [1, 1.1, -3.3, -1.1], [3.3, 3.4, -3.3, -1.1]]) geo.box(px + x0, px + x1, y, y + 0.22, pz + z0, pz + z1, red, TEX.planks, -1, 59);
  }

  // завалы: куски бетона на проезжей части — за ними сидят, на них влезают; в них лежат обломки кирпича
  q.rubble.forEach((rb, ri) => {
    if (rb.gone) return;
    const rr = rng(rb.seed), n = 4 + rr.int(3);
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * 1.15 + rr.range(-0.3, 0.3), c = rr.range(-0.7, 0.7), w = rr.range(0.7, 1.5), d = rr.range(0.6, 1.2), h = rr.range(0.45, 1.35);
      const x = rb.x + (rb.along === 'x' ? a : c), z = rb.z + (rb.along === 'x' ? c : a);
      ch.wall(x - w / 2, x + w / 2, 0, h, z - d / 2, z + d / 2, rr.pick([0x8a8a86, 0x7d7b74, 0x9a958a]), rr.chance(0.3) ? TEX.brick : TEX.concrete, -1, 59);
      if (rr.chance(0.5)) ch.spots.push({ id: `rb${ri}.${i}`, tag: 'rubble', item: 'brick', n: 1 + rr.int(2), part: -1, need: null, q: rr.int(4), x: x + rr.range(-0.2, 0.2), y: h, z: z + rr.range(-0.15, 0.15) });
    }
  });

  // особый квартал (special.js)
  const P = q.special, ladders = [];
  if (P) {
    for (const b of P.quads) flat(b[0], b[1], b[2], b[3], b[4], b[5], b[6]);
    for (const b of P.boxes) { if (b[9]) ch.wall(b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8]); else geo.box(b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8]); }
    for (const o of P.rounds) geo.prism(o.ax, o.x, o.y, o.z, o.sx, o.sy, o.sz, o.col, o.layer, -1, 1e9, o.k);
    for (const R of P.ramps) {
      ch.ramp(R.x0, R.x1, R.z0, R.z1, R.ya, R.yb, R.th);
      const l = R.z1 - R.z0, h = R.yb - R.ya, n = Math.hypot(l, h), ny = l / n, nz = -h / n, k = R.k, T = TEX.concrete, t = R.th, dk = scaleHex(R.col, 0.7);
      geo.quad(R.x0, R.ya, R.z0, R.x0, R.yb, R.z1, R.x1, R.yb, R.z1, R.x1, R.ya, R.z0, 0, ny, nz, R.col, k, k, k, k, T);
      geo.quad(R.x0, R.ya - t, R.z0, R.x1, R.ya - t, R.z0, R.x1, R.yb - t, R.z1, R.x0, R.yb - t, R.z1, 0, -ny, -nz, dk, k, k, k, k, T);
      for (const [x, s] of [[R.x0, -1], [R.x1, 1]]) geo.quad(x, R.ya - t, R.z0, x, R.yb - t, R.z1, x, R.yb, R.z1, x, R.ya, R.z0, s, 0, 0, dk, k, k, k, k, T);
    }
    P.items.forEach((it) => ch.item({ id: it.id, u: it.x, v: it.z, y: 0, rot: it.rot, seed: it.seed, o: it.o }, it.y, it.k, { key: hash(seed, qx, qz, 0x9ace), far: 30 }));
    ladders.push(...P.ladders);
    for (const p of P.gifts) ch.spots.push({ id: p.id, tag: 'gift', item: p.item, n: 1, part: -1, need: null, q: 0, x: p.x, y: p.y + 0.02, z: p.z });
    // хлам под ногами: банки и осколки
    for (let i = 0; i < P.clutter.length; i += 2) {
      const x = P.clutter[i], z = P.clutter[i + 1];
      for (let k = 0; k < 4; k++) { const a = k * 1.7 + i, d = 0.1 + k * 0.08, cxx = x + Math.cos(a) * d, czz = z + Math.sin(a) * d; if (k & 1) geo.box(cxx - 0.05, cxx + 0.05, CURB + 0.013, CURB + 0.03, czz - 0.03, czz + 0.03, 0xa8c8c4, 0, 0.7); else geo.prism(k ? 0 : 2, cxx, CURB + 0.05, czz, k ? 0.11 : 0.07, 0.07, k ? 0.07 : 0.11, [0xb84a3a, 0x9aa1a9][k >> 1], TEX.metal, 0.7); }
    }
  }
  // дорога по крышам (roofs.js): доски, ступени к ним, вещи
  const RR = roofRoute(seed, q);
  if (RR) {
    for (const p of RR.planks) {
      ch.wall(p.x0, p.x1, p.y, p.y + 0.06, p.z0, p.z1, 0xa67c49, TEX.planks, -1);
      const cxp = (p.x0 + p.x1) / 2, czp = (p.z0 + p.z1) / 2;
      for (const s of [-1, 1]) { const e = p.ax === 'x' ? [s < 0 ? p.x0 : p.x1, czp] : [cxp, s < 0 ? p.z0 : p.z1], o = s * 0.32, bx = p.ax === 'x' ? e[0] + o : e[0], bz = p.ax === 'x' ? e[1] : e[1] + o; ch.wall(bx - 0.3, bx + 0.3, p.y - 0.7, p.y - 0.33, bz - 0.3, bz + 0.3, 0x8a6238, TEX.planks, -1); }
    }
    for (const g of RR.gear) ch.item({ id: g.id, u: g.x, v: g.z, y: 0, rot: g.rot, seed: g.seed, o: g.o }, g.y, -1, { key: hash(seed, qx, qz, 0x400f), far: 30 });
    ladders.push(...RR.ladders);
  }
  // лестницы: каждая перекладина — коробка, за край которой берётся рука; верёвка — узлы на канате
  for (const l of ladders) {
    const tx = Math.abs(l.nz), tz = Math.abs(l.nx), bar = (a, b, o0, o1, y0, y1, col, solid) => {
      const x = [l.x + l.nx * o0 - tx * a, l.x + l.nx * o1 + tx * b], z = [l.z + l.nz * o0 - tz * a, l.z + l.nz * o1 + tz * b], A = [Math.min(...x), Math.max(...x), y0, y1, Math.min(...z), Math.max(...z)];
      geo.box(...A, col, l.rope ? 0 : TEX.metal, -1); if (solid) ch.solid(...A);
    };
    if (l.rope) { bar(0.02, 0.02, 0.24, 0.28, l.y0 + 0.4, l.y1 + 0.12, 0xb59a6a, false); bar(0.05, 0.05, -0.2, 0.32, l.y1, l.y1 + 0.1, 0x5b4a3a, false); } else for (const s of [-0.27, 0.27]) bar(0.025 - s, 0.025 + s, 0.1, 0.15, l.y0, l.y1 + 0.25, 0x5a4a42, false);
    for (let y = l.y0 + 0.5; y < l.y1 - 0.05; y += 0.35) { if (l.rope) bar(0.05, 0.05, 0.21, 0.31, y, y + 0.09, 0x9a8052, true); else bar(0.25, 0.25, 0.1, 0.15, y, y + 0.04, 0x7a5a48, true); }
  }

  // деревья и кусты
  for (const t of q.trees) {
    if (onEntry(seed, t.x, t.z, t.r)) continue;      // тут вход в метро
    const y = groundBase(t.x, t.z), rr = rng(t.s);
    if (t.kind === 'tree') {
      const th = t.h * 0.42;
      ch.solid(t.x - t.r, t.x + t.r, y, y + th, t.z - t.r, t.z + t.r);
      geo.prism(1, t.x, y + th * 0.6, t.z, t.r * 2.5, th * 1.2, t.r * 2.5, 0x5b4a3a, TEX.bark, -1, 1e9, 2, 0.6, 0);
      for (let i = 0; i < 3; i++) {
        const s = rr.range(1.6, 2.6) * (1 - i * 0.18), cy = y + th + (t.h - th) * (0.2 + i * 0.3), ox = rr.range(-0.8, 0.8), oz = rr.range(-0.8, 0.8);
        geo.blob(t.x + ox, cy, t.z + oz, s * 2.3, s * 1.3, s * 2.3, rr.pick([0x4f6a3a, 0x5a7340, 0x466033, 0x6a7a3c]), TEX.leaves, -1, 12, 6, -1, 0.1, t.s + i);
      }
    } else {
      bushes.push(t.x, t.z, t.r, t.h);
      for (let i = 0; i < 2; i++) {
        const s = t.r * (i ? 0.7 : 1), ox = i ? rr.range(-0.5, 0.5) : 0, oz = i ? rr.range(-0.5, 0.5) : 0, h = t.h * (i ? 0.75 : 1);
        geo.blob(t.x + ox, y - 0.05, t.z + oz, s * 2.5, h * 2.1, s * 2.5, rr.pick([0x4a6436, 0x56703c, 0x3f5830]), TEX.leaves, -1, 12, 5, 0, 0.09, t.s + i);
      }
    }
  }

  // фонари, светофоры, остановка
  for (const l of q.lamps) {
    if (onEntry(seed, l.x, l.z, 0.15)) continue;
    const y = groundBase(l.x, l.z), dx = rotX(0, 1, l.rot), dz = rotZ(0, 1, l.rot);
    geo.prism(1, l.x, y + 3.27, l.z, 0.2, 6.54, 0.2, 0x55595c, TEX.metal, -1, 1e9, 2, 0.6, 2);
    geo.prism(dx ? 0 : 2, l.x + dx * 0.8, y + 6.45, l.z + dz * 0.8, dx ? 1.7 : 0.09, 0.09, dx ? 0.09 : 1.7, 0x55595c, TEX.metal, -1);
    geo.prism(1, l.x + dx * 1.5, y + 6.35, l.z + dz * 1.5, 0.34, 0.12, 0.34, 0x8d949c, 0, -1, 1e9, 3, 0.6);
  }
  for (const l of q.lights) {
    const y = groundBase(l.x, l.z);
    geo.prism(1, l.x, y + 1.6, l.z, 0.13, 3.2, 0.13, 0x3a3d42, TEX.metal, -1, 1e9, 2, 1, 0);
    geo.cbox(l.x, y + 3.65, l.z, 0.3, 0.9, 0.3, 0x24262a, 0, -1);
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { geo.cbox(l.x + s * 0.155, y + 3.95 - i * 0.28, l.z, 0.02, 0.18, 0.18, [0x4a1c18, 0x4a3c14, 0x163a1c][i], 0, -1); geo.cbox(l.x, y + 3.95 - i * 0.28, l.z + s * 0.155, 0.18, 0.18, 0.02, [0x4a1c18, 0x4a3c14, 0x163a1c][i], 0, -1); }
  }
  if (q.stop) {
    const s = q.stop, y = CURB;
    for (const dx of [-1.5, 1.5]) for (const dz of [-0.55, 0.55]) geo.prism(1, s.x + dx, y + 1.15, s.z + dz, 0.08, 2.3, 0.08, 0x55595c, TEX.metal, -1, 1e9, 2, 1, 0);
    ch.wall(s.x - 1.6, s.x + 1.6, y + 2.3, y + 2.38, s.z - 0.7, s.z + 0.7, 0x4f6b7a, TEX.metal, -1);
    ch.wall(s.x - 1.5, s.x + 1.5, y + 0.3, y + 2.2, s.z - 0.58, s.z - 0.54, 0x6f7f8a, 0, -1);
    ch.item({ id: 'bench', u: s.x, v: s.z - 0.2, y: 0, rot: 0, seed: r.int(1e9), o: null }, y, -1, { key: hash(seed, qx, qz, 0x57), far: 20 });
  }
  return ch.finish({ bushes: new Float32Array(bushes), quarter: [qx, qz], ladders, dark: P ? P.dark : [], clutter: P ? P.clutter : [], movers: P ? P.movers : [] }, P ? 9 : 2);
}

// ----------------------------------------------------------------------------------------------- дальний план
//
// Один кусок на весь район: асфальт, разметка, бордюры и газоны всех кварталов и дома-силуэты — окна на них
// рисует шейдер. Силуэт дома района прячут (сводят его вершины в точку), пока построен его каркас: shells —
// где в сетке лежит каждый и его коробка. Дома кольца вокруг района остаются силуэтами всегда.
export function buildFar(seed) {
  const ch = new Chunk('far', { ox: 0, oz: 0, r: 0 }), geo = ch.geo, E = LOT + WALK, D = DISTRICT, H = QUARTER / 2, shells = [];
  const X0 = (D.x0 - 1.5) * QUARTER, X1 = (D.x1 + 1.5) * QUARTER, Z0 = (D.z0 - 1.5) * QUARTER, Z1 = (D.z1 + 1.5) * QUARTER;
  const flat = (x0, x1, z0, z1, y, col, layer) => geo.quad(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0, 0, 1, 0, col, -1, -1, -1, -1, layer);
  // входы в метро — проёмы в земле: полоса режется на части вокруг них
  const MP = metroPlan(seed), holed = (x0, x1, z0, z1, y, col, layer) => {
    const hs = MP.holes.filter((h) => h[0] < x1 && h[1] > x0 && h[2] < z1 && h[3] > z0).sort((a, b) => a[2] - b[2]);
    let z = z0;
    while (hs.length) {
      const h = hs.shift();
      if (h[2] > z) flat(x0, x1, z, h[2], y, col, layer);
      flat(x0, h[0], h[2], h[3], y, col, layer); flat(h[1], x1, h[2], h[3], y, col, layer); z = h[3];
    }
    if (z < z1) flat(x0, x1, z, z1, y, col, layer);
  };
  holed(X0, X1, Z0, Z1, 0, 0x4a4a4c, TEX.asphalt);
  metroSurface(ch, MP);
  // разметка: осевая на всех улицах
  for (let k = D.x0 - 1; k <= D.x1; k++) { const x = k * QUARTER + H; for (let t = Z0 + 2; t < Z1; t += 6) flat(x - 0.07, x + 0.07, t, t + 2.4, 0.004, 0xb9b6a8, 0); }
  for (let k = D.z0 - 1; k <= D.z1; k++) { const z = k * QUARTER + H; for (let t = X0 + 2; t < X1; t += 6) flat(t, t + 2.4, z - 0.07, z + 0.07, 0.004, 0xb9b6a8, 0); }
  for (let qx = D.x0 - 1; qx <= D.x1 + 1; qx++) for (let qz = D.z0 - 1; qz <= D.z1 + 1; qz++) {
    const q = quarter(seed, qx, qz), cx = q.cx, cz = q.cz;
    if (MP.holes.some((h) => h[0] < cx + E && h[1] > cx - E && h[2] < cz + E && h[3] > cz - E)) { geo.box(cx - E, cx + E, 0, CURB, cz - E, cz + E, 0x9a9a94, TEX.slab, -1, 51); holed(cx - E, cx + E, cz - E, cz + E, CURB, 0x9a9a94, TEX.slab); }
    else geo.box(cx - E, cx + E, 0, CURB, cz - E, cz + E, 0x9a9a94, TEX.slab, -1, 59);
    flat(cx - LOT, cx + LOT, cz - LOT, cz + LOT, CURB + 0.004, q.inside ? 0x6f8050 : 0x66704e, TEX.grass);
    for (const b of q.buildings) {
      const gable = b.roof === 'gable', topY = floorY(b.floors);
      const f = footprint(b), box = [f[0], f[1], CURB, topY + (gable ? b.roofH : 0.7), f[2], f[3]], v0 = geo.count;
      if (!q.inside) ch.sol.push(...box);
      geo.box(box[0], box[1], box[2], gable ? topY : box[3], box[4], box[5], b.wall, TEX.facade, -1, 59);
      if (gable) { const xf = geo.xf; geo.xf = { ox: b.ox, oz: b.oz, r: b.r }; gableRoof(geo, b, topY, 0); geo.xf = xf; }
      if (q.inside) shells.push({ id: b.id, v: v0, n: geo.count - v0, box });
    }
    // силуэт особого квартала: по коробке на часть; прячется, пока двор построен
    if (q.special) q.special.far.forEach((b, i) => { const v0 = geo.count; geo.box(b[0], b[1], b[2], b[3], b[4], b[5], b[6], TEX.concrete, -1, 59); geo.quad(b[0], b[3], b[4], b[0], b[3], b[5], b[1], b[3], b[5], b[1], b[3], b[4], 0, 1, 0, b[6], -1, -1, -1, -1, TEX.concrete); shells.push({ id: `place:${qx}_${qz}:${i}`, v: v0, n: geo.count - v0, box: b.slice(0, 6) }); });
  }
  // заграждения на границе района: бетонные блоки поперёк улиц, что уходят из него
  const [bx0, bx1, bz0, bz1] = BOUNDS;
  const block = (x, z, ax) => { const w = ax === 'x' ? 2.6 : 0.7, d = ax === 'x' ? 0.7 : 2.6; ch.wall(x - w / 2, x + w / 2, 0, 0.9, z - d / 2, z + d / 2, 0xa8a49a, TEX.concrete, -1, 59); geo.box(x - w / 2, x + w / 2, 0.9, 1.0, z - d / 2, z + d / 2, 0xb8892e, 0, -1, 59); };
  for (let k = D.x0 - 1; k <= D.x1; k++) for (const z of [bz0 + 1.2, bz1 - 1.2]) for (const o of [-3, 0, 3]) block(k * QUARTER + H + o, z, 'x');
  for (let k = D.z0 - 1; k <= D.z1; k++) for (const x of [bx0 + 1.2, bx1 - 1.2]) for (const o of [-3, 0, 3]) block(x, k * QUARTER + H + o, 'z');
  // проспект между районами: цепь блоков чуть южнее оси, проходы — через каждые 24 м (и на перекрёстках), у прохода —
  // полосатые столбы: видно издалека, где граница и где через неё идут
  for (const AZ of AVENUES) for (let x = Math.ceil((bx0 + 2) / 3) * 3; x < bx1 - 2; x += 3) {
    const g = ((x % 24) + 24) % 24, off = Math.min(g, 24 - g);
    if (off > 2.9) block(x, AZ + 1.6, 'x');
    else if (off > 1.4) {
      ch.wall(x - 0.12, x + 0.12, 0, 2.3, AZ + 1.48, AZ + 1.72, 0x2b2d31, TEX.metal, -1, 59);
      for (let k = 0; k < 3; k++) geo.box(x - 0.14, x + 0.14, 0.5 + k * 0.6, 0.8 + k * 0.6, AZ + 1.46, AZ + 1.74, 0xd9b23c, 0, -1, 51);
      geo.box(x - 0.4, x + 0.4, 2.3, 2.75, AZ + 1.55, AZ + 1.65, 0xb8372f, 0, -1, 63);
    }
  }
  return ch.finish({ shells });
}

// Город по зерну: кварталы и планы домов по мере надобности — общие для всех сборок.
export class Town {
  constructor(seed) { this.seed = seed; this.plans = new Map(); }

  quarter(qx, qz) { return quarter(this.seed, qx, qz); }

  // План дома по его имени ('q<qx>_<qz>_<n>'); null — такого дома нет.
  plan(id) {
    let p = this.plans.get(id);
    if (p) return p;
    const a = parseId(id);
    if (!a || !inDistrict(a[0], a[1])) return null;
    const b = this.quarter(a[0], a[1]).buildings[a[2]];
    if (!b) return null;
    this.plans.set(id, p = planBuilding(b, this.seed));
    // отмеченный дом: в одной из открытых квартир выше первого этажа лежит тайник
    const c = cacheHouse(this.seed);
    if (a[0] === c.qx && a[1] === c.qz && a[2] === c.n) {
      // (в одноэтажном доме — в любой открытой)
      const all = p.units.filter((u) => u.state === 'open' && u.kind !== 'shop'), up = all.filter((u) => u.f >= 1), open = up.length ? up : all, u = open[Math.min(open.length - 1, 2)];
      if (u) p.cache = u.key;
    }
    // укрытие выжившего (npc.js): квартира открыта, обжита, своей добычи и машин в ней нет
    const hv = havenIn(this.seed, id), hu = hv ? p.byKey.get(hv.key) : null;
    if (hu) { hu.state = 'open'; hu.keyAt = null; hu.haven = hv.who; }
    // вещи заданий «найти»: на полу склада, на столе конторы или в сейфе нужного помещения
    for (const m of findMarks(this.seed)) {
      const u = m.bid === id ? p.byKey.get(m.key) : null;
      if (!u) continue;
      if (m.tag === 'safe' && u.safe) u.extra.unshift({ tag: 'safe', id: m.id });      // первым: в сейфе мест немного
      else u.extra.push({ tag: m.tag === 'safe' ? 'desk' : m.tag, id: m.id });
    }
    for (const [k, t] of talesOf(this.seed, p)) p.byKey.get(k).tale = t;      // квартиры с историей
    return p;
  }

  forget(id) { this.plans.delete(id); }
}
