import { furnishTale } from './stories.js';
import { rng, hash, clamp } from './rnd.js';
import { FURN } from './furn.js';
import { keyOf } from './items.js';
import { ROLES, STORE_LOCK, SAFES, STOCK, bpPlan, storeKey, safeCode } from './places.js';
import { WALL_EXT, WALL_IN, WALL_PART, DOOR_W, DOOR_H, WIN_W, WIN_Y0, WIN_Y1, BDOOR_W, BDOOR_Y1, BALCONY_D, ROOM_H } from './consts.js';

// План дома: секции (подъезды), помещения по этажам, их комнаты, двери и окна — и расстановка мебели.
// Чистый модуль: считается одинаково в воркере, на главном потоке и в node.
//
// Своя система координат дома: u — вдоль дома (0 … L), v — поперёк (0 … D). v = D — лицо дома: сторона двора,
// туда выходят подъезды; v = 0 — тыл. Этаж f стоит на высоте floorY(f).
//
// Секция — подъезд: лестничная клетка у лицевой стены посередине секции и помещения по бокам.
//   тип A — две квартиры на площадке, каждая во всю глубину дома;
//   тип B — четыре: две большие по краям секции и две однокомнатные у лестницы, к ним ведёт коридор вдоль лица.
// За лестницей до тыльной стены — глухая шахта (лифт стоит; в первой стадии туда хода нет).
//
// Стены заданы осями: комнаты — прямоугольники по осям стен, толщина стены — зазор между «чистыми» прямоугольниками
// комнат (room.i). Дверь и окно лежат на оси стены: ax — вдоль какой оси идёт стена ('u' или 'v'), c — где она
// стоит по другой оси, p — середина проёма вдоль стены, w — ширина.

export const CORE_W = 2.8;      // лестничная клетка: ширина по осям стен
export const CORE_D = 5.4;      // и глубина от лицевой стены
export const LAND = 1.5;        // глубина площадки этажа (и коридора типа B) от лицевой стены
export const CORR = 3.4;        // ширина однокомнатной квартиры у лестницы — она же длина коридора
export const RUN = 2.52;        // заложение лестничного марша
export const ENTRY_V = 0.75;    // дверь квартиры: от лицевой стены до середины проёма

const EPS = 1e-6;

// ------------------------------------------------------------------- планировки (в местных осях a, b)
//
// a — поперёк квартиры: a = w — стена, что к лестнице; b — вглубь: b = 0 — тыльная стена дома.
// Стена планировки: dir 'a' — идёт вдоль a и стоит на b = c; dir 'b' — идёт вдоль b и стоит на a = c.

function tplFull(w, d, o) {
  const rooms = [], doors = [], wins = [];
  const R = (t, a0, a1, b0, b1) => rooms.push({ t, a0, a1, b0, b1 }) - 1;
  const H = 1.5, bB = 5.0, bM = 7.4, bathW = 2.2, three = w >= 7.6;
  const kw = clamp(Math.round(w * 4.2) / 10, 2.4, 3.2), aL0 = three ? 3.4 : 0;
  const hall = R('hall', w - H, w, bB, d);
  const living = R('living', aL0, w - H, bM, d);
  const bath = R('bath', 0, bathW, bB, bM);
  const inner = R('inner', bathW, w - H, bB, bM);
  const kitchen = R('kitchen', w - kw, w, 0, bB);
  const bed = R('bed', 0, w - kw, 0, bB);
  const bed2 = three ? R('bed', 0, aL0, bM, d) : -1;
  doors.push({ dir: 'b', c: w, p: d - ENTRY_V, w: DOOR_W, a: hall, b: -1, kind: 'entry' });
  doors.push({ dir: 'b', c: w - H, p: d - 2.5, w: DOOR_W, a: hall, b: living, kind: 'door' });
  doors.push({ dir: 'b', c: w - H, p: (bB + bM) / 2, w: 1.5, a: hall, b: inner, kind: 'arch' });
  doors.push({ dir: 'a', c: bB, p: w - H / 2, w: DOOR_W, a: hall, b: kitchen, kind: 'door' });
  doors.push({ dir: 'b', c: bathW, p: (bB + bM) / 2, w: 0.75, a: inner, b: bath, kind: 'door' });
  doors.push({ dir: 'a', c: bB, p: (bathW + w - kw) / 2, w: DOOR_W, a: inner, b: bed, kind: 'door' });
  if (three) doors.push({ dir: 'a', c: bM, p: (bathW + aL0) / 2, w: DOOR_W, a: inner, b: bed2, kind: 'door' });
  // окна: гостиная и вторая спальня — на лицо дома, кухня и спальня — на тыл
  // В узкой гостиной (трёхкомнатная квартира в коротком доме) два проёма не помещаются рядом: остаётся один.
  const len = w - H - aL0, two = len >= 3.5, half = two ? Math.max(len * 0.21, 0.875) : 0, mid = aL0 + len * (len * 0.21 >= 0.875 ? 0.51 : 0.5);
  const pb = mid - half, pw = mid + half;
  let balcony = null;
  if (o.ground) wins.push({ dir: 'a', c: d, p: pb, kind: 'win', room: living, out: 1 });
  else {
    wins.push({ dir: 'a', c: d, p: pb, kind: 'bdoor', room: living, out: 1 });
    balcony = { a0: Math.max(aL0 + 0.15, pb - 0.9), a1: Math.min(w - H - 0.1, pw + 0.95) };
  }
  if (two) wins.push({ dir: 'a', c: d, p: pw, kind: 'win', room: living, out: 1 });
  if (three) wins.push({ dir: 'a', c: d, p: aL0 / 2, kind: 'win', room: bed2, out: 1 });
  wins.push({ dir: 'a', c: 0, p: w - kw / 2, kind: 'win', room: kitchen, out: -1 });
  const bl = w - kw;
  if (bl > 4.6) { wins.push({ dir: 'a', c: 0, p: bl * 0.27, kind: 'win', room: bed, out: -1 }); wins.push({ dir: 'a', c: 0, p: bl * 0.73, kind: 'win', room: bed, out: -1 }); }
  else wins.push({ dir: 'a', c: 0, p: bl / 2, kind: 'win', room: bed, out: -1 });
  if (o.end) {      // торец дома: окна ещё и в боковой стене
    wins.push({ dir: 'b', c: 0, p: 2.5, kind: 'win', room: bed, out: -1 });
    wins.push({ dir: 'b', c: 0, p: 9.7, kind: 'win', room: three ? bed2 : living, out: -1 });
  }
  return { rooms, doors, wins, balcony, kind: three ? 'apt3' : 'apt2' };
}

function tplStudio(w, d) {
  const rooms = [], doors = [], wins = [];
  const R = (t, a0, a1, b0, b1) => rooms.push({ t, a0, a1, b0, b1 }) - 1;
  const b1 = d - 2.3, b2 = d - 4.9;
  const hall = R('hall', 0, 1.5, b1, d);
  const bath = R('bath', 1.5, w, b1, d);
  const kitchen = R('kitchen', 0, w, b2, b1);
  const room = R('studio', 0, w, 0, b2);
  doors.push({ dir: 'a', c: d, p: 0.75, w: DOOR_W, a: hall, b: -1, kind: 'entry' });
  doors.push({ dir: 'b', c: 1.5, p: d - 1.15, w: 0.75, a: hall, b: bath, kind: 'door' });
  doors.push({ dir: 'a', c: b1, p: 0.75, w: 1.1, a: hall, b: kitchen, kind: 'arch' });
  doors.push({ dir: 'a', c: b2, p: w / 2, w: DOOR_W, a: kitchen, b: room, kind: 'door' });
  wins.push({ dir: 'a', c: 0, p: w / 2, kind: 'win', room, out: -1 });
  return { rooms, doors, wins, balcony: null, kind: 'apt1' };
}

// Магазин на первом этаже: зал с витринами на улицу (тыл дома), за ним склад и контора. split — у здания с
// назначением: и склад, и контора открываются из зала, друг с другом не связаны (склад бывает заперт, а ключ от
// него или записка с кодом лежат в конторе).
function tplShop(w, d, split = false) {
  const rooms = [], doors = [], wins = [];
  const R = (t, a0, a1, b0, b1) => rooms.push({ t, a0, a1, b0, b1 }) - 1;
  const bS = 7.6, aO = w - 2.6;
  const sales = R('sales', 0, w, 0, bS);
  const store = R('store', 0, aO, bS, d);
  const office = R('office', aO, w, bS, d);
  doors.push({ dir: 'a', c: 0, p: w / 2, w: 1.0, a: sales, b: -1, kind: 'sdoor' });
  doors.push({ dir: 'a', c: bS, p: aO / 2, w: DOOR_W, a: sales, b: store, kind: 'door', tag: 'store' });
  if (split) doors.push({ dir: 'a', c: bS, p: (aO + w) / 2, w: DOOR_W, a: sales, b: office, kind: 'door' });
  else doors.push({ dir: 'b', c: aO, p: (bS + d) / 2, w: DOOR_W, a: store, b: office, kind: 'door' });
  const sw = Math.min(2.4, w / 2 - 1.3);
  for (const s of [-1, 1]) wins.push({ dir: 'a', c: 0, p: w / 2 + s * (0.5 + 0.35 + sw / 2), w: sw, y0: 0.55, y1: 2.45, kind: 'shopwin', room: sales, out: -1 });
  wins.push({ dir: 'a', c: d, p: aO / 2, kind: 'win', room: store, out: 1 });
  wins.push({ dir: 'a', c: d, p: (aO + w) / 2, kind: 'win', room: office, out: 1 });
  return { rooms, doors, wins, balcony: null, kind: 'shop' };
}

// ------------------------------------------------------------------- план дома

// b — дом из citygen: { id, L, D, floors, nsec, type: 'A' | 'B', shop — на первом этаже магазины }.
export function planBuilding(b, seed) {
  const plan = { b, secs: [], units: [], byKey: new Map(), wins: [], commons: [] };
  const Ws = b.L / b.nsec, D = b.D;
  let num = 1;
  for (let s = 0; s < b.nsec; s++) {
    const sec = { i: s, u0: s * Ws, u1: (s + 1) * Ws, uc: (s + 0.5) * Ws, type: b.type, units: [] };
    plan.secs.push(sec);
    const slots = b.type === 'A' ? ['L', 'R'] : ['L', 'l', 'r', 'R'];
    for (let f = 0; f < b.floors; f++) {
      for (const slot of slots) {
        const u = makeUnit(plan, sec, f, slot, seed);
        u.num = u.kind === 'shop' ? 0 : num++;
        u.i = plan.units.length;
        plan.units.push(u);
        plan.byKey.set(u.key, u);
        sec.units.push(u);
      }
    }
  }
  assignStates(plan, seed);
  assignPlaces(plan, seed);
  // окна и наружные двери дома — одним списком: по нему строится фасад и стёкла
  for (const u of plan.units) {
    for (const w of u.wins) { w.gi = plan.wins.length; w.unit = u.i; plan.wins.push(w); }
  }
  for (const sec of plan.secs) {
    sec.wins = [];
    for (let f = 0; f < b.floors; f++) {
      if (f === 0) continue;      // на первом этаже на месте окна площадки — дверь подъезда
      const w = { ax: 'u', c: D, p: sec.uc, w: 1.2, y0: 1.0, y1: 2.2, kind: 'fixed', f, out: 1, unit: -1, sec: sec.i, gi: plan.wins.length };
      plan.wins.push(w); sec.wins.push(w);
    }
  }
  return plan;
}

function makeUnit(plan, sec, f, slot, seed) {
  const b = plan.b, D = b.D, uc = sec.uc, hw = CORE_W / 2;
  let U0, U1, V1 = D, du, studio = false;
  if (slot === 'L') { U0 = sec.u0; U1 = uc - hw - (sec.type === 'B' ? CORR : 0); du = 1; }
  else if (slot === 'R') { U0 = uc + hw + (sec.type === 'B' ? CORR : 0); U1 = sec.u1; du = -1; }
  else if (slot === 'l') { U0 = uc - hw - CORR; U1 = uc - hw; V1 = D - LAND; du = 1; studio = true; }
  else { U0 = uc + hw; U1 = uc + hw + CORR; V1 = D - LAND; du = -1; studio = true; }
  const w = U1 - U0, d = V1;
  const end = (slot === 'L' && sec.i === 0) || (slot === 'R' && sec.i === b.nsec - 1);
  const shop = b.shop && f === 0 && !studio;
  // здание с назначением: его помещения — в первом подъезде, слева одна роль, справа другая
  const use = shop && b.use && sec.i === 0 ? ROLES[b.use][slot === 'L' ? 0 : 1] : null;
  const tpl = shop ? tplShop(w, d, !!use) : studio ? tplStudio(w, d) : tplFull(w, d, { end, ground: f === 0 });
  const mapA = (a) => (du > 0 ? U0 + a : U1 - a);
  const unit = {
    key: `${b.id}/${sec.i}/${f}/${slot}`, hash: hash(b.h, sec.i, f, slot.charCodeAt(0)), sec: sec.i, f, slot, kind: tpl.kind,
    u0: U0, u1: U1, v0: 0, v1: V1, du, state: 'open', keyAt: null, extra: [], rooms: [], doors: [], wins: [], balcony: null,
    use, place: use ? b.use : null,
  };
  for (const r of tpl.rooms) {
    const ua = mapA(r.a0), ub = mapA(r.a1);
    const room = { t: r.t, u0: Math.min(ua, ub), u1: Math.max(ua, ub), v0: r.b0, v1: r.b1 };
    const inset = (c, lo, hi, ulo, uhi) => (Math.abs(c - lo) < EPS || Math.abs(c - hi) < EPS ? WALL_EXT : Math.abs(c - ulo) < EPS || Math.abs(c - uhi) < EPS ? WALL_IN / 2 : WALL_PART / 2);
    room.i = {
      u0: room.u0 + inset(room.u0, 0, b.L, U0, U1), u1: room.u1 - inset(room.u1, 0, b.L, U0, U1),
      v0: room.v0 + inset(room.v0, 0, D, 0, V1), v1: room.v1 - inset(room.v1, 0, D, 0, V1),
    };
    unit.rooms.push(room);
  }
  const r = rng(hash(unit.hash, 77));
  for (const o of tpl.doors) {
    const dd = o.dir === 'a' ? { ax: 'u', c: o.c, p: mapA(o.p) } : { ax: 'v', c: mapA(o.c), p: o.p };
    // hs — с какой стороны проёма петля (−1 — со стороны меньшей координаты), sw — в какую сторону от стены дверь
    // открывается. Входная — внутрь квартиры, межкомнатная — в комнату b.
    const into = o.b < 0 ? o.a : o.b, rm = unit.rooms[into];
    const mid = dd.ax === 'u' ? (rm.v0 + rm.v1) / 2 : (rm.u0 + rm.u1) / 2;
    unit.doors.push({ ...dd, w: o.w, h: o.kind === 'arch' ? 2.15 : DOOR_H, a: o.a, b: o.b, kind: o.kind, hs: r.chance(0.5) ? 1 : -1, sw: mid > dd.c ? 1 : -1, lock: use && o.tag === 'store' && STORE_LOCK[use] ? { id: storeKey(unit.key), lvl: STORE_LOCK[use] } : null });
  }
  for (const o of tpl.wins) {
    const ww = o.dir === 'a' ? { ax: 'u', c: o.c, p: mapA(o.p), out: o.out } : { ax: 'v', c: mapA(o.c), p: o.p, out: -du };
    const kind = o.kind;
    unit.wins.push({
      ...ww, kind, room: o.room, f,
      w: o.w ?? (kind === 'bdoor' ? BDOOR_W : WIN_W), y0: o.y0 ?? (kind === 'bdoor' ? 0.08 : WIN_Y0), y1: o.y1 ?? (kind === 'bdoor' ? BDOOR_Y1 : WIN_Y1),
      hs: r.chance(0.5) ? 1 : -1,
    });
  }
  // наружная дверь магазина — и дверь, и проём в фасаде
  for (const dr of unit.doors) if (dr.kind === 'sdoor') unit.wins.push({ ax: dr.ax, c: dr.c, p: dr.p, w: dr.w, y0: 0, y1: DOOR_H + 0.1, kind: 'sdoor', room: dr.a, f, out: -1, hs: dr.hs, door: true });
  if (tpl.balcony) {
    const ua = mapA(tpl.balcony.a0), ub = mapA(tpl.balcony.a1);
    unit.balcony = { u0: Math.min(ua, ub), u1: Math.max(ua, ub), v0: D, v1: D + BALCONY_D };
  }
  unit.entry = unit.doors.find((x) => x.kind === 'entry' || x.kind === 'sdoor');
  return unit;
}

// Какие квартиры заперты, какие сгорели и где лежат ключи. Ключ запертой квартиры всегда лежит в том же подъезде
// и всегда там, куда можно попасть без него: под ковриком у двери, в почтовом ящике или у соседей, чья дверь открыта.
function assignStates(plan, seed) {
  for (const sec of plan.secs) {
    const r = rng(hash(plan.b.h, sec.i, 0xbeef));
    const apts = sec.units.filter((u) => u.kind !== 'shop');
    // Узел — не жильё: все двери открыты, ничего не сгорело
    for (const u of apts) u.state = plan.b.use === 'node' ? 'open' : r.weighted([['open', 66], ['locked', 24], ['burnt', 10]]);
    let open = apts.filter((u) => u.state === 'open');
    if (!open.length && apts.length) { apts[0].state = 'open'; open = [apts[0]]; }
    for (const u of apts) {
      if (u.state !== 'locked') continue;
      const where = r.weighted([['mat', 35], ['mail', 30], ['neighbor', 35]]);
      if (where === 'neighbor') {
        // ближайшая по этажу открытая квартира подъезда
        const host = open.slice().sort((x, y) => Math.abs(x.f - u.f) - Math.abs(y.f - u.f) || x.i - y.i)[r.int(Math.min(3, open.length))];
        u.keyAt = { where, unit: host.key };
        host.extra.push({ tag: 'keyhook', id: keyOf(u.key) });
      } else u.keyAt = { where };
    }
  }
}

// Здание с назначением: ключ от запертого склада и записка с кодом сейфа лежат в соседнем помещении того же
// здания (или в конторе своего, если соседа нет) — всегда там, куда попадают без этого замка. Чертежи района
// раскладываются по сейфам и конторским столам.
function assignPlaces(plan, seed) {
  const sp = plan.units.filter((u) => u.use);
  if (!sp.length) return;
  const other = (u) => sp.find((x) => x !== u) || u;
  for (const u of sp) {
    if (STORE_LOCK[u.use]) other(u).extra.push({ tag: 'keyhook', id: storeKey(u.key) });
    for (const [id, n] of STOCK[u.use] || []) u.extra.push({ tag: 'stock', id, n });
    if (SAFES[u.use]) { u.safe = { id: safeCode(u.key), ...SAFES[u.use] }; other(u).extra.push({ tag: 'desk', id: u.safe.id }); }
  }
  const bps = bpPlan(seed).get(plan.b.id) || [], safe = sp.find((u) => u.safe);
  for (const id of bps) (safe || sp[0]).extra.push({ tag: safe ? 'safe' : 'desk', id: `bp:${id}` });
}

// Помещение, в котором находится точка дома (u, v) на этаже f; null — лестница, коридор, шахта или улица.
export function unitAt(plan, u, v, f, pad = 0) {
  for (const sec of plan.secs) {
    if (u < sec.u0 - pad || u > sec.u1 + pad) continue;
    for (const un of sec.units) {
      if (un.f !== f) continue;
      const v1 = un.balcony && u > un.balcony.u0 - pad && u < un.balcony.u1 + pad ? un.balcony.v1 : un.v1;
      if (u >= un.u0 - pad && u <= un.u1 + pad && v >= un.v0 - pad && v <= v1 + pad) return un;
    }
  }
  return null;
}

// ------------------------------------------------------------------- расстановка мебели
//
// Комната обставляется по своему виду: список желаемого, каждый предмет ищет место у стены так, чтобы не закрыть
// дверь и окно, не встать в чужой предмет и оставить перед собой место, с которого до него дотянется рука.
// Результат — список { id, u, v, y, rot, seed, o, room }: середина основания, высота над полом, поворот в четвертях.

const SIDES = ['v0', 'v1', 'u0', 'u1'];
const ROT = { v0: 0, v1: 2, u0: 3, u1: 1 };
const hit = (a, b, m = 0) => a.u0 < b.u1 - m && a.u1 > b.u0 + m && a.v0 < b.v1 - m && a.v1 > b.v0 + m;

class RoomCtx {
  constructor(unit, ri, r, items, opt = {}) {
    this.unit = unit; this.ri = ri; this.r = r; this.items = items;
    this.room = unit.rooms[ri];
    this.in = opt.rect || this.room.i;
    this.solid = [];        // занятое на полу: { u0, u1, v0, v1, h }
    this.zone = [];         // место перед предметами: туда ничего не ставят
    this.block = [];        // проходы у дверей
    this.wall = [];         // занятое на стенах
    this.spans = { v0: [], v1: [], u0: [], u1: [] };      // проёмы на стенах: { s0, s1, kind }
    this.density = opt.density ?? 1;
    if (!opt.rect) this.openings();
  }

  openings() {
    const { unit, ri, room } = this, I = this.in;
    const sideOf = (ax, c) => (ax === 'u' ? (Math.abs(c - room.v0) < EPS ? 'v0' : Math.abs(c - room.v1) < EPS ? 'v1' : null) : (Math.abs(c - room.u0) < EPS ? 'u0' : Math.abs(c - room.u1) < EPS ? 'u1' : null));
    for (const d of unit.doors) {
      if (d.a !== ri && d.b !== ri) continue;
      const side = sideOf(d.ax, d.c);
      if (!side) continue;
      const s0 = d.p - d.w / 2 - 0.08, s1 = d.p + d.w / 2 + 0.08;
      this.spans[side].push({ s0, s1, kind: 'door' });
      // проход: перед проёмом на глубину створки (дверь открывается сюда) или шага
      const inward = (side === 'v0' || side === 'u0') ? 1 : -1;
      const opens = d.kind !== 'arch' && ((d.sw > 0) === (inward > 0));
      const dep = opens ? d.w + 0.1 : 0.75;
      const c0 = side[0] === 'v' ? I[side] : I[side];
      const lo = inward > 0 ? c0 : c0 - dep, hi = inward > 0 ? c0 + dep : c0;
      this.block.push(side[0] === 'v' ? { u0: s0, u1: s1, v0: lo, v1: hi } : { u0: lo, u1: hi, v0: s0, v1: s1 });
    }
    for (const w of unit.wins) {
      if (w.room !== ri || w.door) continue;
      const side = sideOf(w.ax, w.c);
      if (!side) continue;
      const m = w.kind === 'bdoor' ? 0.1 : 0.05;
      this.spans[side].push({ s0: w.p - w.w / 2 - m, s1: w.p + w.w / 2 + m, kind: w.kind === 'bdoor' ? 'door' : 'win' });
      if (w.kind === 'bdoor') {
        const inward = (side === 'v0' || side === 'u0') ? 1 : -1, c0 = I[side], dep = w.w + 0.1, lo = inward > 0 ? c0 : c0 - dep, hi = inward > 0 ? c0 + dep : c0;
        const s0 = w.p - w.w / 2 - 0.1, s1 = w.p + w.w / 2 + 0.1;
        this.block.push(side[0] === 'v' ? { u0: s0, u1: s1, v0: lo, v1: hi } : { u0: lo, u1: hi, v0: s0, v1: s1 });
      }
    }
  }

  // Прямоугольник предмета шириной w и глубиной d у стены side, начиная с s вдоль неё; front — ещё и зона перед ним.
  rectAt(side, s, w, d, extra = 0) {
    const I = this.in;
    if (side === 'v0') return { u0: s, u1: s + w, v0: I.v0, v1: I.v0 + d + extra };
    if (side === 'v1') return { u0: s, u1: s + w, v0: I.v1 - d - extra, v1: I.v1 };
    if (side === 'u0') return { u0: I.u0, u1: I.u0 + d + extra, v0: s, v1: s + w };
    return { u0: I.u1 - d - extra, u1: I.u1, v0: s, v1: s + w };
  }

  range(side) { const I = this.in; return side[0] === 'v' ? [I.u0, I.u1] : [I.v0, I.v1]; }

  fits(def, side, s, y) {
    const [lo, hi] = this.range(side);
    if (s < lo - EPS || s + def.w > hi + EPS) return false;
    const I = this.in, perp = side[0] === 'v' ? I.v1 - I.v0 : I.u1 - I.u0;
    if (def.d > perp - 0.5 && !def.wall) return false;
    for (const sp of this.spans[side]) {
      if (s < sp.s1 && s + def.w > sp.s0) {
        if (!def.wall || sp.kind === 'door') return false;
        if (y < 2.35 && y + def.h > 0.85) return false;      // на окно не вешают
      }
    }
    const rc = this.rectAt(side, s, def.w, def.d);
    if (def.wall) {
      for (const o of this.wall) if (hit(rc, o.rc, 0.01) && y < o.y1 && y + def.h > o.y0) return false;
      for (const o of this.solid) if (hit(rc, o, 0.01) && o.h > y - 0.03) return false;
      // дверца навесного шкафчика не должна открываться в дверной проём соседней стены
      if (def.use) for (const o of this.block) if (hit(rc, o, 0.01) && y < 2.1) return false;
      return true;
    }
    for (const o of this.solid) if (hit(rc, o, 0.01)) return false;
    for (const o of this.zone) if (hit(rc, o, 0.01)) return false;
    for (const o of this.block) if (hit(rc, o, 0.01)) return false;
    for (const o of this.wall) if (hit(rc, o.rc, 0.01) && def.h > o.y0 - 0.03) return false;
    if (def.use) {
      const zr = this.rectAt(side, s, def.w, def.d, def.use);
      for (const o of this.solid) if (hit(zr, o, 0.01)) return false;
    }
    return true;
  }

  commit(id, def, side, s, y, o) {
    const rc = this.rectAt(side, s, def.w, def.d);
    const it = { id, u: (rc.u0 + rc.u1) / 2, v: (rc.v0 + rc.v1) / 2, y, rot: ROT[side], seed: this.r.int(0x7fffffff), o: o || null, room: this.ri, side, s };
    this.items.push(it);
    if (def.wall) this.wall.push({ rc, y0: y, y1: y + def.h });
    else if (def.solid) {
      this.solid.push({ ...rc, h: def.h });
      if (def.use) this.zone.push(this.rectAt(side, s, def.w, def.d, def.use));
    }
    return it;
  }

  // Поставить предмет у стены. how: 'corner' — в угол, 'center' — к середине стены, иначе где придётся.
  // at — желаемое начало вдоль стены (тогда берётся ближайшее годное место, не дальше tol).
  place(id, { sides = SIDES, how = 'any', o = null, at = null, tol = 0.6, must = false, y = null } = {}) {
    const def = FURN[id];
    if (!must && this.density < 1 && !this.r.chance(this.density)) return null;
    const yy = y ?? def.y ?? 0;
    let best = null, bs = Infinity;
    for (const side of sides) {
      const [lo, hi] = this.range(side);
      if (hi - lo < def.w) continue;
      const n = Math.floor((hi - lo - def.w) / 0.1 + EPS);
      for (let k = 0; k <= n + 1; k++) {
        const s = k > n ? hi - def.w : lo + k * 0.1;
        if (!this.fits(def, side, s, yy)) continue;
        let score;
        if (at != null) { score = Math.abs(s - at); if (score > tol) continue; }
        else if (how === 'corner') score = Math.min(s - lo, hi - def.w - s) + this.r() * 0.05;
        else if (how === 'center') score = Math.abs(s + def.w / 2 - (lo + hi) / 2) + this.r() * 0.05;
        else score = this.r();
        if (score < bs) { bs = score; best = [side, s]; }
      }
    }
    return best ? this.commit(id, def, best[0], best[1], yy, o) : null;
  }

  // Поставить предмет не у стены: середина (u, v), поворот rot. Ничего не должно мешать.
  free(id, u, v, rot, { o = null, must = false, pad = 0.04 } = {}) {
    const def = FURN[id], odd = rot & 1, hw = (odd ? def.d : def.w) / 2, hd = (odd ? def.w : def.d) / 2, I = this.in;
    const rc = { u0: u - hw, u1: u + hw, v0: v - hd, v1: v + hd };
    if (rc.u0 < I.u0 + pad || rc.u1 > I.u1 - pad || rc.v0 < I.v0 + pad || rc.v1 > I.v1 - pad) return null;
    if (def.solid) {
      for (const x of this.solid) if (hit(rc, x, -pad)) return null;
      for (const x of this.zone) if (hit(rc, x, 0.01)) return null;
      for (const x of this.block) if (hit(rc, x, 0.01)) return null;
    }
    if (!must && this.density < 1 && !this.r.chance(this.density)) return null;
    const it = { id, u, v, y: 0, rot, seed: this.r.int(0x7fffffff), o, room: this.ri };
    this.items.push(it);
    if (def.solid) this.solid.push({ ...rc, h: def.h });
    return it;
  }

  // Самый длинный свободный отрезок стены без дверей и окон: [side, s0, s1].
  longest(depth) {
    let best = null;
    for (const side of SIDES) {
      const [lo, hi] = this.range(side);
      const cuts = [lo];
      for (const sp of this.spans[side]) cuts.push(sp.s0, sp.s1);
      for (const b of this.block) { const rc = this.rectAt(side, lo, hi - lo, depth); if (hit(rc, b, 0.01)) { if (side[0] === 'v') cuts.push(b.u0, b.u1); else cuts.push(b.v0, b.v1); } }
      cuts.push(hi);
      cuts.sort((a, b) => a - b);
      for (let i = 0; i + 1 < cuts.length; i++) {
        const a = clamp(cuts[i], lo, hi), b = clamp(cuts[i + 1], lo, hi), mid = (a + b) / 2;
        if (b - a < 0.6) continue;
        if (this.spans[side].some((sp) => mid > sp.s0 && mid < sp.s1)) continue;
        const rc = this.rectAt(side, a + 0.01, b - a - 0.02, depth);
        if (this.block.some((x) => hit(rc, x, 0.01)) || this.solid.some((x) => hit(rc, x, 0.01))) continue;
        if (!best || b - a > best[2] - best[1]) best = [side, a, b];
      }
    }
    return best;
  }

  // Ряд предметов вплотную вдоль одной стены (кухонный гарнитур). Возвращает поставленное.
  run(ids, depth = 0.66) {
    const seg = this.longest(depth), out = [];
    if (!seg) return out;
    const [side, a, b] = seg, [lo, hi] = this.range(side);
    const fromLo = a - lo <= hi - b;      // начинаем от того конца отрезка, что ближе к углу
    let s = fromLo ? a : b;
    for (const [id, o] of ids) {
      const def = FURN[id], s0 = fromLo ? s : s - def.w;
      if (s0 < a - EPS || s0 + def.w > b + EPS || !this.fits(def, side, s0, 0)) continue;
      out.push(this.commit(id, def, side, s0, 0, o));
      s = fromLo ? s0 + def.w : s0;
    }
    return out;
  }

  // Окна комнаты: батарея под окном и шторы по бокам.
  windows(curtains = true) {
    const { unit, ri, room } = this, I = this.in;
    for (const w of unit.wins) {
      if (w.room !== ri || w.door || w.kind === 'shopwin') continue;
      const side = w.ax === 'u' ? (Math.abs(w.c - room.v0) < EPS ? 'v0' : 'v1') : (Math.abs(w.c - room.u0) < EPS ? 'u0' : 'u1');
      const put = (id, p, y) => {
        const def = FURN[id], [lo, hi] = this.range(side), s = p - def.w / 2;
        if (s < lo || s + def.w > hi) return;
        const rc = this.rectAt(side, s, def.w, def.d);
        if (this.solid.some((x) => hit(rc, x, 0.01) && x.h > y) || this.wall.some((x) => hit(rc, x.rc, 0.01) && y < x.y1 && y + def.h > x.y0)) return;
        if (this.spans[side].some((sp) => sp.kind === 'door' && s < sp.s1 && s + def.w > sp.s0)) return;
        this.items.push({ id, u: (rc.u0 + rc.u1) / 2, v: (rc.v0 + rc.v1) / 2, y, rot: ROT[side], seed: this.r.int(0x7fffffff), o: null, room: ri });
        this.wall.push({ rc, y0: y, y1: y + def.h });
      };
      if (w.kind === 'win') put('radiator', w.p, FURN.radiator.y);
      if (curtains && this.r.chance(0.7 * this.density)) { put('curtain', w.p - w.w / 2 - 0.3, FURN.curtain.y); put('curtain', w.p + w.w / 2 + 0.3, FURN.curtain.y); }
    }
  }
}

// Куда смотрит лицо предмета с поворотом rot: [du, dv].
const FRONT = [[0, 1], [-1, 0], [0, -1], [1, 0]];

function furnishRoom(c) {
  const t = c.room.t, r = c.r, I = c.in, W = I.u1 - I.u0, Dp = I.v1 - I.v0, cu = (I.u0 + I.u1) / 2, cv = (I.v0 + I.v1) / 2;
  const chairsAt = (tb, id = 'chair') => {
    if (!tb) return;
    const def = FURN[tb.id], odd = tb.rot & 1, hw = (odd ? def.d : def.w) / 2, hd = (odd ? def.w : def.d) / 2;
    for (const [du, dv, rot] of r.shuffle([[0, -1, 0], [0, 1, 2], [-1, 0, 3], [1, 0, 1]])) {
      if (r.chance(0.3)) continue;
      c.free(id, tb.u + du * (hw + 0.26), tb.v + dv * (hd + 0.26), rot, { pad: 0.02 });
    }
  };
  if (t === 'hall') {
    c.place('keyrack', { must: c.unit.extra.some((e) => e.tag === 'keyhook') });
    c.place(r.chance(0.5) ? 'hallcab' : 'shoerack', { how: 'corner' });
    c.place('coatrack');
    if (r.chance(0.6)) c.place('mirror');
    if (r.chance(0.4)) c.place('shoerack', { how: 'corner' });
    if (r.chance(0.3)) c.place('picture');
  } else if (t === 'living' || t === 'studio') {
    c.windows();
    if (t === 'studio') { c.place('bed', { how: 'corner' }); c.place('nightstand'); c.place('wardrobe', { how: 'corner' }); }
    const sofa = c.place('sofa', { how: 'center' });
    if (sofa) { const f = FRONT[sofa.rot]; c.free('coffee', sofa.u + f[0] * 1.05, sofa.v + f[1] * 1.05, sofa.rot); }
    c.place('tvstand', { how: 'center' });
    c.place('bookshelf', { how: 'corner' });
    if (r.chance(0.6)) c.place('armchair', { how: 'corner' });
    if (r.chance(0.5)) c.place('dresser');
    if (r.chance(0.5)) c.place('bookshelf');
    if (W * Dp > 15 && r.chance(0.6)) chairsAt(c.free('table', cu + r.range(-0.4, 0.4), cv + r.range(-0.4, 0.4), r.int(2)));
    if (r.chance(0.6)) c.place('plant', { how: 'corner' });
    if (r.chance(0.5)) c.place('lamp', { how: 'corner' });
    c.free('carpet', cu, cv, W > Dp ? 0 : 1);
    for (let i = 1 + r.int(2); i > 0; i--) c.place('picture');
    if (r.chance(0.5)) c.place('wallshelf');
  } else if (t === 'bed') {
    c.windows();
    const bed = c.place(W * Dp > 13 && r.chance(0.65) ? 'bed2' : 'bed', { how: r.chance(0.5) ? 'corner' : 'center', must: true });
    if (bed) {
      const def = FURN[bed.id];
      if (!c.place('nightstand', { sides: [bed.side], at: bed.s + def.w + 0.03, tol: 0.25 })) c.place('nightstand', { sides: [bed.side], at: bed.s - 0.48, tol: 0.25 });
    }
    c.place('wardrobe', { how: 'corner' });
    if (r.chance(0.6)) c.place('dresser');
    if (r.chance(0.6)) { const d = c.place('desk'); if (d) { const f = FRONT[d.rot]; c.free('chair', d.u + f[0] * 0.62 - f[1] * 0.2, d.v + f[1] * 0.62 + f[0] * 0.2, (d.rot + 2) & 3, { pad: 0.02 }); } }
    if (r.chance(0.4)) c.place('bookshelf');
    if (r.chance(0.4)) c.place('plant', { how: 'corner' });
    if (r.chance(0.6)) c.free('carpet', cu, cv, W > Dp ? 0 : 1);
    if (r.chance(0.7)) c.place('picture');
    if (r.chance(0.4)) c.place('wallshelf');
  } else if (t === 'kitchen') {
    c.windows(false);
    const col = r.pick([0xe9e6dd, 0xdcd8cc, 0xcfd3d6, 0xb9c4a8, 0xc9b79a, 0x9fb0b8]);
    const set = c.run([['fridge'], ['kbase', { c: col, drawers: true }], ['ksink', { c: col }], ['stove'], ['kbase', { c: col }], ['kbase', { c: col, drawers: r.chance(0.4) }]]);
    for (const it of set) {
      if (it.id === 'fridge' || !r.chance(0.75)) continue;
      const def = FURN.kwall, s = it.s + (FURN[it.id].w - def.w) / 2;
      if (c.fits(def, it.side, s, def.y)) c.commit('kwall', def, it.side, s, def.y, { c: col });
    }
    const tb = c.place('ktable', { how: 'corner' });
    if (tb) { const f = FRONT[tb.rot]; c.free(r.chance(0.5) ? 'stool' : 'chair', tb.u + f[0] * 0.68, tb.v + f[1] * 0.68, (tb.rot + 2) & 3, { pad: 0.02 }); }
    if (r.chance(0.3)) c.place('picture');
  } else if (t === 'bath') {
    const tub = c.place('bathtub', { how: 'corner', must: true });
    const bs = c.place('basin', { must: true });
    if (bs) { const def = FURN.medcab; const s = bs.s + (FURN.basin.w - def.w) / 2; if (c.fits(def, bs.side, s, def.y)) c.commit('medcab', def, bs.side, s, def.y, null); }
    c.place('toilet', { must: true });
    if (!tub || r.chance(0.7)) c.place('washer');
  } else if (t === 'inner') {
    c.place(r.chance(0.5) ? 'wardrobe' : 'hallcab', { how: 'corner' });
    if (r.chance(0.5)) c.place('boxes', { how: 'corner' });
    if (r.chance(0.4)) c.place('bookshelf');
    if (r.chance(0.5)) c.place('picture');
  } else if (t === 'sales') {
    const sh = c.unit.shop, S = SHOP[sh] || SHOP.food;
    // прилавок у входа, лицом (стороной продавца) к боковой стене
    if (S.counter) {
      const side = r.chance(0.5) ? 'u0' : 'u1';
      const cn = c.place('counter', { sides: [side], how: 'corner', must: true, at: I.v0 + 1.2, tol: 3 });
      if (cn) {
        // прилавок отодвигается от стены: за ним стоит продавец
        const f = FRONT[cn.rot];
        c.solid.pop(); c.zone.pop();
        cn.u += f[0] * 0.9; cn.v += f[1] * 0.9; cn.rot = (cn.rot + 2) & 3;
        const def = FURN.counter;
        c.solid.push({ u0: cn.u - def.d / 2 - 0.9, u1: cn.u + def.d / 2 + 0.9, v0: cn.v - def.w / 2, v1: cn.v + def.w / 2, h: def.h });
        if (S.counter > 1) c.items.push({ id: 'register', u: cn.u, v: cn.v + 0.35, y: FURN.register.y, rot: cn.rot, seed: r.int(0x7fffffff), o: null, room: c.ri });
      }
    }
    for (const [id, n, o] of S.wall || []) for (let i = 0; i < n; i++) c.place(id, { o, must: true });
    // островные стеллажи посреди зала, спинами друг к другу
    if (S.island) for (let v = I.v0 + 3.2; v < I.v1 - 1.6; v += 2.3) {
      for (let u = I.u0 + 2.2; u < I.u1 - 2.2; u += 1.25) { c.free('shopshelf', u, v - 0.24, 2, { o: { tag: S.island }, must: true, pad: 0.9 }); c.free('shopshelf', u, v + 0.24, 0, { o: { tag: S.island }, must: true, pad: 0.9 }); }
    }
    // столики или верстаки по сетке зала
    if (S.grid) for (let v = I.v0 + 2.0; v < I.v1 - 1.2; v += S.grid[1]) for (let u = I.u0 + 1.6; u < I.u1 - 1.6; u += S.grid[2]) {
      const tb = c.free(S.grid[0], u + r.range(-0.15, 0.15), v + r.range(-0.15, 0.15), r.int(2), { pad: 0.5, o: S.grid[3] || null });
      if (S.chairs) chairsAt(tb);
    }
    for (const id of S.soft || []) c.place(id, { how: 'corner' });
  } else if (t === 'store') {
    c.windows(false);
    const S = SHOP[c.unit.shop] || SHOP.food;
    if (S.kitchen) {
      const col = 0xcfd3d6;
      c.run([['fridge'], ['kbase', { c: col, drawers: true }], ['ksink', { c: col }], ['stove'], ['kbase', { c: col }], ['fridge']]);
      c.place('rack', { o: { tag: 'diner' } });
    } else {
      for (const [id, n, o] of S.store || [['rack', 3, null]]) for (let i = 0; i < n; i++) c.place(id, { o, must: true });
      for (let i = 0; i < (S.boxes ?? 3); i++) c.place(r.chance(0.5) ? 'crate' : 'boxes', { o: S.crate ? { tag: S.crate } : null });
    }
  } else if (t === 'office') {
    c.windows(false);
    if (c.unit.safe) c.place('safe', { how: 'corner', must: true });
    const d = c.place('desk', { must: true });
    if (d) { const f = FRONT[d.rot]; c.free('chair', d.u + f[0] * 0.62, d.v + f[1] * 0.62, (d.rot + 2) & 3, { pad: 0.02 }); }
    c.place('keyrack', { must: c.unit.extra.some((e) => e.tag === 'keyhook') });
    c.place('hallcab'); c.place('bookshelf'); c.place('picture');
  }
}

// Чем обставлен магазин или особое помещение. counter: 1 — стойка, 2 — прилавок с кассой; wall — что стоит у стен:
// [мебель, сколько, её настройка]; island — метка островных стеллажей; grid — [мебель, шаг по v, шаг по u] посреди
// зала; store — что на складе; crate — метка ящиков склада; kitchen — вместо склада кухня.
const SHOP = {
  food: { counter: 2, wall: [['shopshelf', 12, { tag: 'shop_food' }]], island: 'shop_food' },
  tool: { counter: 2, wall: [['shopshelf', 12, { tag: 'shop_tool' }]], island: 'shop_tool' },
  pharm: { counter: 2, wall: [['shopshelf', 10, { tag: 'shop_pharm' }], ['medcab', 2, null]], island: 'shop_pharm', store: [['rack', 3, { tag: 'pharm_store' }], ['medcab', 2, null]], crate: 'pharm_store', boxes: 2 },
  guns: { counter: 2, wall: [['gunrack', 2, { tag: 'gunwall' }], ['shopshelf', 6, { tag: 'shop_gun' }]], store: [['gunrack', 2, { tag: 'gunrack' }], ['toolcab', 1, { tag: 'smith' }]], crate: 'armory', boxes: 2 },
  smith: { wall: [['workbench', 2, { tag: 'smith' }], ['toolcab', 3, { tag: 'smith' }], ['rack', 2, { tag: 'smith' }]], grid: ['crate', 2.6, 2.4, { tag: 'smith' }], store: [['rack', 3, { tag: 'smith' }]], crate: 'smith' },
  duty: { counter: 1, wall: [['locker', 4, { tag: 'locker' }], ['desk', 2, null], ['bookshelf', 1, null]], soft: ['armchair', 'plant'], store: [['rack', 3, { tag: 'evidence' }], ['locker', 1, { tag: 'evidence' }]], crate: 'evidence', boxes: 2 },
  armory: { wall: [['desk', 3, null], ['locker', 2, { tag: 'locker' }], ['hallcab', 1, null], ['bookshelf', 1, null]], store: [['gunrack', 3, { tag: 'gunrack' }], ['locker', 2, { tag: 'armory' }]], crate: 'armory', boxes: 2 },
  depot: { wall: [['rack', 9, { tag: 'depot' }]], grid: ['crate', 2.2, 1.8, { tag: 'depot' }], store: [['rack', 4, { tag: 'depot' }]], crate: 'depot', boxes: 4 },
  lobby: { counter: 1, wall: [['sofa', 2, null], ['bookshelf', 1, null]], soft: ['armchair', 'armchair', 'plant', 'plant', 'lamp'], grid: ['coffee', 3.2, 3.4], store: [['rack', 3, { tag: 'linen' }]], crate: 'linen' },
  laundry: { wall: [['washer', 5, null], ['rack', 3, { tag: 'linen' }], ['hallcab', 1, null]], grid: ['table', 3.0, 3.4], store: [['rack', 3, { tag: 'linen' }], ['wardrobe', 1, null]], crate: 'linen' },
  diner: { counter: 2, wall: [['kwall', 2, { c: 0xcfd3d6 }]], grid: ['table', 2.3, 2.5], chairs: true, soft: ['plant'], kitchen: true },
  // стадия 6: деловой район и промзона
  cubicle: { wall: [['bookshelf', 2, null], ['hallcab', 2, null], ['locker', 1, { tag: 'files' }], ['rack', 1, { tag: 'files' }]], grid: ['desk', 2.2, 2.8], soft: ['plant', 'plant'], store: [['rack', 3, { tag: 'files' }]], crate: 'files', boxes: 2 },
  teller: { counter: 2, wall: [['desk', 2, null], ['locker', 1, { tag: 'files' }]], soft: ['armchair', 'plant', 'plant'], store: [['rack', 2, { tag: 'vault' }], ['locker', 2, { tag: 'vault' }]], crate: 'vault', boxes: 2 },
  servers: { wall: [['server', 8, { tag: 'server' }]], grid: ['server', 1.9, 1.5, { tag: 'server' }], store: [['server', 4, { tag: 'server' }]], crate: 'server', boxes: 1 },
  works: { wall: [['workbench', 3, { tag: 'works' }], ['toolcab', 3, { tag: 'works' }], ['rack', 2, { tag: 'works' }]], grid: ['workbench', 2.6, 2.8, { tag: 'works' }], store: [['rack', 3, { tag: 'works' }]], crate: 'works' },
  scrap: { wall: [['rack', 8, { tag: 'scrap' }]], grid: ['crate', 2.0, 1.8, { tag: 'scrap' }], store: [['rack', 3, { tag: 'scrap' }]], crate: 'scrap', boxes: 4 },
  fuel: { wall: [['rack', 6, { tag: 'fuel' }], ['toolcab', 1, { tag: 'works' }]], grid: ['crate', 2.4, 2.2, { tag: 'fuel' }], store: [['rack', 3, { tag: 'fuel' }]], crate: 'fuel', boxes: 3 },
  // стадия 7: центр — сборочная линия машин и запечатанный склад реле
  line: { wall: [['workbench', 3, { tag: 'line' }], ['rack', 3, { tag: 'line' }], ['server', 1, { tag: 'server' }]], grid: ['workbench', 2.6, 2.8, { tag: 'line' }], store: [['rack', 3, { tag: 'line' }]], crate: 'line', boxes: 2 },
  sealed: { wall: [['server', 4, { tag: 'server' }], ['locker', 2, { tag: 'sealed' }]], grid: ['server', 1.9, 1.5, { tag: 'server' }], store: [['rack', 3, { tag: 'sealed' }], ['locker', 1, { tag: 'sealed' }]], crate: 'sealed', boxes: 2 },
  melt: { wall: [['workbench', 2, { tag: 'works' }], ['rack', 4, { tag: 'scrap' }]], grid: ['crate', 2.6, 2.4, { tag: 'scrap' }], store: [['rack', 3, { tag: 'alloy' }], ['toolcab', 1, { tag: 'alloy' }]], crate: 'alloy', boxes: 2 },
};

export function furnishUnit(plan, unit) {
  const items = [], r = rng(hash(unit.hash, 0xf0));
  const density = unit.state === 'burnt' ? 0.4 : 1;
  unit.shop = unit.kind === 'shop' ? (unit.use || ((unit.hash & 1) ? 'tool' : 'food')) : null;
  const ctx = unit.rooms.map((_, i) => { const c = new RoomCtx(unit, i, rng(hash(unit.hash, 0xf1, i)), items, { density }); furnishRoom(c); return c; });
  if (unit.balcony) {
    const b = unit.balcony, rect = { u0: b.u0 + 0.08, u1: b.u1 - 0.08, v0: b.v0 + 0.02, v1: b.v1 - 0.08 };
    const c = new RoomCtx(unit, 0, r, items, { rect, density });
    c.room = { t: 'balcony' }; c.ri = -1;
    // у перил, спиной к ним: к стене дома не ставим — там окно и дверь
    for (let i = 0; i < 3; i++) if (r.chance(0.6)) c.place(r.pick(['junk', 'crate', 'boxes']), { sides: ['u0', 'u1', 'v1'] });
  }
  if (unit.tale) furnishTale(unit, ctx);      // квартира с историей (stories.js)
  return items;
}

// Коврики и почтовые ящики подъездов: «мебель» общих мест дома. Возвращает [{ id, u, v, y, rot, seed, f, unit }].
// Коврик лежит перед дверью снаружи квартиры; ящики висят на боковой стене лестничной клетки первого этажа.
export function furnishCommons(plan) {
  const out = [], b = plan.b, D = b.D;
  for (const sec of plan.secs) {
    const r = rng(hash(plan.b.h, sec.i, 0xc0));
    const apts = sec.units.filter((u) => u.kind !== 'shop');
    apts.forEach((un, k) => {
      const e = un.entry;
      if (un.state !== 'burnt') {
        // снаружи — там, куда дверь не открывается
        const off = -e.sw * 0.36;
        const it = { id: 'mat', y: 0, seed: r.int(0x7fffffff), f: un.f, unit: un.key, o: null };
        if (e.ax === 'v') { it.u = e.c + off; it.v = e.p; it.rot = e.sw > 0 ? 1 : 3; } else { it.u = e.p; it.v = e.c + off; it.rot = e.sw > 0 ? 2 : 0; }
        out.push(it);
      }
      // ящик k: ряды на левой стене клетки, под маршем; в большом подъезде ряды короче и ниже — марш над ними спускается
      const many = apts.length > 24, cols = many ? 6 : 8, col = k % cols, row = Math.floor(k / cols), def = FURN.mailbox;
      out.push({ id: 'mailbox', u: sec.uc - CORE_W / 2 + WALL_IN / 2 + def.d / 2, v: D - LAND - 0.2 - col * 0.31, y: (many ? 0.5 : 0.72) + row * 0.215, rot: 3, seed: r.int(0x7fffffff), f: 0, unit: un.key, o: null, mail: true });
    });
  }
  return out;
}

export { ROOM_H };
