import { rng, hash, rotX, rotZ } from './rnd.js';
import { QUARTER, LOT, WALK, CURB, floorY } from './consts.js';
import { buildPlace } from './special.js';

// Квартал по зерну: дома, двор, улица. Чистый модуль.
//
// Квартал (qx, qz) — клетка QUARTER × QUARTER с серединой в (qx · QUARTER, qz · QUARTER). В середине — участок
// ±LOT с домами и двором, вокруг него тротуар шириной WALK и половина проезжей части; вторая половина и
// тротуар напротив принадлежат соседнему кварталу.
//
// Дом: { id, n, ox, oz, r — начало своих осей в мире и поворот в четвертях, L, D, floors, nsec, type, shop, wall,
// trim, tex }. Свои оси дома (u вдоль, v поперёк, v = D — лицо во двор) переводятся в мир функциями ниже.

export const toWorldX = (b, u, v) => b.ox + rotX(u, v, b.r);
export const toWorldZ = (b, u, v) => b.oz + rotZ(u, v, b.r);
// мир → свои оси дома
export function toLocal(b, x, z, out) {
  const dx = x - b.ox, dz = z - b.oz, r = (4 - b.r) & 3;
  out.u = rotX(dx, dz, r); out.v = rotZ(dx, dz, r);
  return out;
}
// Прямоугольник дома в мире: [x0, x1, z0, z1].
export function footprint(b, pad = 0) {
  const xa = toWorldX(b, -pad, -pad), xb = toWorldX(b, b.L + pad, b.D + pad), za = toWorldZ(b, -pad, -pad), zb = toWorldZ(b, b.L + pad, b.D + pad);
  return [Math.min(xa, xb), Math.max(xa, xb), Math.min(za, zb), Math.max(za, zb)];
}

// Цвет стен по районам: деловой — сталь и стекло, промзона — ржавчина, металл и тёмный кирпич.
const WALLS2 = [{ wall: 0x8fa3b0, trim: 0x3a4652, tex: 'concrete' }, { wall: 0x6f8494, trim: 0xc9d2d9, tex: 'concrete' }, { wall: 0xb7c3cc, trim: 0x2f3a46, tex: 'concrete' }, { wall: 0x5f6f7c, trim: 0x9fb4c4, tex: 'metal' }];
const WALLS3 = [{ wall: 0x7a5a48, trim: 0x3a3f44, tex: 'brick' }, { wall: 0x6b6f76, trim: 0xb8892e, tex: 'metal' }, { wall: 0x8a6a4a, trim: 0x4a4f54, tex: 'rust' }, { wall: 0x5c5f63, trim: 0xa83a2a, tex: 'metal' }];
// Центр, перестроенный машинами: чёрный металл, светящиеся швы — дома больше не для людей.
const WALLS4 = [{ wall: 0x2b2a33, trim: 0x9a6aff, tex: 'metal' }, { wall: 0x3a3842, trim: 0x6ad8ff, tex: 'metal' }, { wall: 0x23222a, trim: 0xc77dff, tex: 'metal' }, { wall: 0x45434e, trim: 0x8a5aff, tex: 'concrete' }];
const WALLS = [
  { wall: 0xb9b4a6, trim: 0x6f7f8a, tex: 'concrete' }, { wall: 0xa9a08c, trim: 0x8a5a4a, tex: 'concrete' },
  { wall: 0x9c6a52, trim: 0xd9d2c0, tex: 'brick' }, { wall: 0xa7adb0, trim: 0x4f6b7a, tex: 'concrete' },
  { wall: 0xc2b08a, trim: 0x5f7a5c, tex: 'concrete' }, { wall: 0x8a5a48, trim: 0xcfc8b0, tex: 'brick' },
];

// Высота земли в точке мира: участок и тротуары подняты над дорогой на бордюр.
export function groundBase(x, z) {
  const lx = x - Math.round(x / QUARTER) * QUARTER, lz = z - Math.round(z / QUARTER) * QUARTER;
  return Math.abs(lx) <= LOT + WALK && Math.abs(lz) <= LOT + WALK ? CURB : 0;
}

// Город — прямоугольник кварталов DISTRICT (включительно); вокруг — кольцо кварталов-силуэтов: в них не войти.
// Районы (ZONES) идут от старта на север, граница каждого — проспект. Стартовый квартал (0, 0) — на южном краю.
//   0 — Quiet blocks, спальный: ряды z от −4 до 0;
//   1 — Old market, торговый: ряды z от −7 до −5; машины класса 1, здания с назначением;
//   2 — Glass mile, деловой: ряды от −10 до −8; башни, пустые площади, офисы, банк, серверные; машины класса 2;
//   3 — Foundry row, промзона: ряды от −13 до −11; цеха и склады вместо квартир, смог; машины класса 3;
//   4 — The Hub, центр, перестроенный машинами: ряды от −16 до −14; глухие блоки и шпили, Узел посередине; класс 4.
export const ZONES = [
  { id: 0, name: 'Quiet blocks', z0: -4, z1: 0, cls: 0, danger: 'low', color: '#b9e6a8', map: '#3d4a36' },
  { id: 1, name: 'Old market', z0: -7, z1: -5, cls: 1, danger: 'high', color: '#ff9a5a', map: '#4a3a34' },
  { id: 2, name: 'Glass mile', z0: -10, z1: -8, cls: 2, danger: 'severe', color: '#8ec8ff', map: '#2f3a48' },
  { id: 3, name: 'Foundry row', z0: -13, z1: -11, cls: 3, danger: 'extreme', color: '#e0b25a', map: '#45402f' },
  { id: 4, name: 'The Hub', z0: -16, z1: -14, cls: 4, danger: 'lethal', color: '#c77dff', map: '#352d45' },
];
export const DISTRICT = { x0: -2, x1: 2, z0: -16, z1: 0 };
// Узел — комплекс машин посередине центра: квартал (NODE.qx, NODE.qz), в нём одна башня в NODE.floors этажей на
// два подъезда — лабиринт квартир с охраной на постах и ядрами (robots.js unitSpawns), перед ней — директор.
export const NODE = { qx: 0, qz: -15, floors: 8, nsec: 2 };
export const isNode = (qx, qz) => qx === NODE.qx && qz === NODE.qz;
export const inDistrict = (qx, qz) => qx >= DISTRICT.x0 && qx <= DISTRICT.x1 && qz >= DISTRICT.z0 && qz <= DISTRICT.z1;
// Район квартала (по ряду); за городом — ближайший.
export const zoneOf = (qz) => { for (let k = ZONES.length - 1; k > 0; k--) if (qz <= ZONES[k].z1) return k; return 0; };
export const zoneAt = (z) => zoneOf(Math.round(z / QUARTER));
// Проспекты между районами: AVENUES[k − 1] — ось улицы на южной границе района k. AVENUE_Z — первый из них.
export const AVENUES = ZONES.slice(1).map((Z) => (Z.z1 + 0.5) * QUARTER);
export const AVENUE_Z = AVENUES[0];
export const BOUNDS = [(DISTRICT.x0 - 0.5) * QUARTER - 4.4, (DISTRICT.x1 + 0.5) * QUARTER + 4.4, (DISTRICT.z0 - 0.5) * QUARTER - 4.4, (DISTRICT.z1 + 0.5) * QUARTER + 4.4];
export const quarterOf = (x) => Math.round(x / QUARTER);
// Дом по его имени: 'q<qx>_<qz>_<n>' → [qx, qz, n].
export function parseId(id) { const m = /^q(-?\d+)_(-?\d+)_(\d+)/.exec(id); return m ? [+m[1], +m[2], +m[3]] : null; }

// Дом с тайником — цель стадии: в трёх кварталах к северу от старта. { qx, qz, n }
export function cacheHouse(seed) {
  const r = rng(hash(seed, 0xcac4e));
  return { qx: r.int(3) - 1, qz: -3, n: r.int(2) };
}

// Здания с назначением (район 1). sign — цвет вывески, mark — буква на карте, about — за чем сюда идут.
export const USES = {
  station: { name: 'Police station', sign: 0x2f4f8a, mark: 'P', about: 'firearms, rounds — behind a locked door' },
  gunshop: { name: 'Gun shop', sign: 0x7a2f2a, mark: 'G', about: 'rounds, powder, gun parts, blueprints' },
  hardware: { name: 'Hardware store', sign: 0xb8892e, mark: 'H', about: 'tools, nails, chemicals, sheet metal' },
  pharmacy: { name: 'Pharmacy', sign: 0x3f8a5a, mark: '+', about: 'medicine, chemicals' },
  depot: { name: 'Warehouse', sign: 0x6b6f76, mark: 'W', about: 'metal, lead, rubber, glue — in bulk' },
  hotel: { name: 'Hotel', sign: 0x7a4f8a, mark: 'B', about: 'cloth, a safe in the office' },
  diner: { name: 'Diner', sign: 0xb85a2e, mark: 'R', about: 'food, water, knives' },
  // район 2
  office: { name: 'Office block', sign: 0x3f7fa8, mark: 'O', about: 'electronics, paper, copper wire' },
  bank: { name: 'Bank', sign: 0xc9a23a, mark: '$', about: 'a vault behind a steel door, a safe — cored rounds' },
  servers: { name: 'Server hall', sign: 0x2fa89a, mark: 'S', about: 'electronics and wire by the rack, a locked machine room' },
  // район 3
  plant: { name: 'Machine shop', sign: 0x8a6a3a, mark: 'M', about: 'sheet metal, springs, gun parts, tools' },
  scrap: { name: 'Scrapyard', sign: 0x6b5f50, mark: 'Y', about: 'metal of every kind, now and then tungsten' },
  fuel: { name: 'Fuel depot', sign: 0xa83a2a, mark: 'F', about: 'fuel, chemicals, filter cartridges' },
  foundry: { name: 'Foundry', sign: 0xd96a2a, mark: 'X', about: 'tungsten in a locked store — class 3 cores' },
  // район 4
  assembly: { name: 'Assembly hall', sign: 0x9a6aff, mark: 'A', about: 'machine steel and parts off the assembly line' },
  relay: { name: 'Relay depot', sign: 0x6ad8ff, mark: 'R', about: 'penetrator rounds in a sealed store, the blueprint for them' },
  node: { name: 'The Node', sign: 0xff4adf, mark: 'N', about: 'the machines\' own building: guards on every floor, five cores to break' },
};
// В каком районе какие здания с назначением: по одному-два на квартал; первое — не в первом ряду за проспектом.
const POOLS = {
  1: ['station', 'gunshop', 'hardware', 'pharmacy', 'depot', 'hotel', 'diner', 'hardware', 'pharmacy', 'depot', 'diner', 'gunshop', 'hotel', 'diner', 'depot', 'hardware', 'pharmacy', 'diner'],
  2: ['bank', 'servers', 'office', 'office', 'servers', 'office', 'bank', 'office', 'servers', 'office', 'office', 'office', 'office', 'servers', 'office'],
  3: ['foundry', 'plant', 'scrap', 'fuel', 'plant', 'scrap', 'fuel', 'plant', 'scrap', 'foundry', 'plant', 'fuel', 'scrap', 'plant', 'scrap'],
  4: ['relay', 'assembly', 'assembly', 'relay', 'assembly', 'assembly', 'relay', 'assembly', 'assembly', 'assembly'],
};
export const useZone = (use) => +Object.keys(POOLS).find((k) => POOLS[k].includes(use));
// Особые кварталы (special.js): какие и где — решает pick.js при начале игры и хранит сохранение. list — { 'qx_qz': вид },
// plain — помещения, что должны остаться такими, как были до стадии 10 (stories.js). Пустой список — город без них.
export const PLACES = { list: {}, plain: new Set(), ver: 0 };
const resets = [];
export const onPlaces = (fn) => resets.push(fn);      // чьи запомненные места зависят от кварталов
export function setPlaces(list = {}, plain = []) { PLACES.list = list; PLACES.plain = new Set(plain); PLACES.ver++; cache.clear(); specCache.clear(); for (const f of resets) f(); }
export const placeOf = (qx, qz) => PLACES.list[`${qx}_${qz}`] || null;
// Занято ли место (x, z) постройкой особого квартала; pad — запас.
export const blockedAt = (q, x, z, pad = 0) => !!q.special && q.special.blocks.some((b) => x > b[0] - pad && x < b[1] + pad && z > b[2] - pad && z < b[3] + pad);

const usesCache = new Map();
// Что в каком квартале района zone: Map 'qx_qz' → [назначения]. По зерну. Район 1 — как до стадии 6.
export function districtUses(seed, zone) {
  const ck = `${seed}:${zone}`;
  let m = usesCache.get(ck);
  if (m) return m;
  if (usesCache.size > 24) usesCache.clear();
  const Z = ZONES[zone], pool = POOLS[zone], cells = [], r = rng(zone === 1 ? hash(seed, 0x3a7e) : hash(seed, zone, 0x3a7e));
  for (let qz = Z.z0; qz <= Z.z1; qz++) for (let qx = DISTRICT.x0; qx <= DISTRICT.x1; qx++) if (!isNode(qx, qz)) cells.push(`${qx}_${qz}`);
  const order = r.shuffle(cells.slice());
  m = new Map(cells.map((c) => [c, []]));
  // главное здание района (участок, банк, литейный) — не в первом ряду за проспектом
  const deep = order.filter((c) => +c.split('_')[1] < Z.z1), st = deep[0] || order[0];
  m.get(st).push(pool[0]);
  const rest = order.filter((c) => c !== st);
  pool.slice(1).forEach((u, i) => m.get(i < rest.length ? rest[i] : order[(i - rest.length) % order.length]).push(u));
  usesCache.set(ck, m);
  return m;
}
export const marketUses = (seed) => districtUses(seed, 1);
const specCache = new Map();
// Все здания с назначением: [{ id — имя дома, use, qx, qz, b, zone }]. Для карты, чертежей и проверок.
export function specials(seed) {
  let out = specCache.get(seed);
  if (out) return out;
  if (specCache.size > 8) specCache.clear();
  out = [];
  for (const zone of [1, 2, 3, 4]) for (const key of districtUses(seed, zone).keys()) { const [qx, qz] = key.split('_').map(Number); for (const b of quarter(seed, qx, qz).buildings) if (b.use) out.push({ id: b.id, use: b.use, qx, qz, b, zone }); }
  for (const b of quarter(seed, NODE.qx, NODE.qz).buildings) if (b.use === 'node') out.push({ id: b.id, use: 'node', qx: NODE.qx, qz: NODE.qz, b, zone: 4 });
  specCache.set(seed, out);
  return out;
}

// Застройка квартала. Район — окраина: в основном дома в один-два этажа на один подъезд, реже — двух- и
// трёхподъездные в три-пять этажей, и изредка высотка. Дома не стоят по линейке: у каждого своя длина, свой
// отступ от улицы и своя посадка — лицом во двор, лицом к улице или торцом к ней; часть стоит в глубине двора.
//
// Вид квартала (kind): village — частные дома; rows — дома на два-три подъезда; mixed — одна пятиэтажка среди
// низких домов; tower — высотка среди низких домов.
const KINDS = [['village', 40], ['rows', 30], ['mixed', 20], ['tower', 10]];
const DEPTH = 12;                                   // глубина дома
const FACE = [[0, 1], [-1, 0], [0, -1], [1, 0]];    // куда смотрит лицо дома (v = D) при повороте r
const SIDE_IN = [0, 1, 2, 3];                       // сторона участка (север, восток, юг, запад) → поворот «лицом во двор»
const over = (a, b, m = 0) => a[0] < b[1] + m && a[1] > b[0] - m && a[2] < b[3] + m && a[3] > b[2] - m;
// Прямоугольник дома в осях квартала [x0, x1, z0, z1] по середине, повороту и длине.
const rectOf = (mx, mz, r, L) => (r & 1 ? [mx - DEPTH / 2, mx + DEPTH / 2, mz - L / 2, mz + L / 2] : [mx - L / 2, mx + L / 2, mz - DEPTH / 2, mz + DEPTH / 2]);
// Полоса перед лицом дома глубиной d: крыльцо, балконы, подход к подъезду.
function frontOf(rc, r, d) {
  const [fx, fz] = FACE[r];
  return fx > 0 ? [rc[1], rc[1] + d, rc[2], rc[3]] : fx < 0 ? [rc[0] - d, rc[0], rc[2], rc[3]] : fz > 0 ? [rc[0], rc[1], rc[3], rc[3] + d] : [rc[0], rc[1], rc[2] - d, rc[2]];
}

// Какой дом поставить: { L, nsec, type, floors, roof }.
function houseSpec(r, kind) {
  // деловой район: конторы в два-четыре этажа; промзона: широкие цеха в один-два
  if (kind === 'glass') { const nsec = r.weighted([[1, 50], [2, 50]]); return { L: r.pick([20, 22, 24]) * nsec, nsec, type: 'A', floors: r.weighted([[2, 40], [3, 40], [4, 20]]) }; }
  // центр: глухие блоки в три-пять этажей, без балконов и скатных крыш
  if (kind === 'hub') { const nsec = r.weighted([[1, 45], [2, 55]]); return { L: r.pick([20, 22, 24]) * nsec, nsec, type: 'A', floors: r.weighted([[3, 35], [4, 40], [5, 25]]) }; }
  if (kind === 'works') { const nsec = r.weighted([[1, 25], [2, 45], [3, 30]]); return { L: r.pick([20, 22, 24]) * nsec, nsec, type: 'A', floors: r.weighted([[1, 75], [2, 25]]) }; }
  const low = kind === 'rows';
  const nsec = low ? r.weighted([[1, 25], [2, 50], [3, 25]]) : r.weighted([[1, 80], [2, 20]]);
  const floors = low ? r.weighted([[1, 20], [2, 55], [3, 20], [4, 5]]) : r.weighted([[1, 52], [2, 42], [3, 6]]);
  const ws = r.pick([18, 18, 20, 20, 22]);
  return { L: ws * nsec, nsec, type: 'A', floors };
}

function plan(r, kind, home) {
  const out = [], LIM = 38;
  const fits = (rc, rot) => {
    if (rc[0] < -LIM || rc[1] > LIM || rc[2] < -LIM || rc[3] > LIM) return false;
    const fr = frontOf(rc, rot, 5), f3 = frontOf(rc, rot, 3);
    if (f3[0] < -LOT - 0.5 || f3[1] > LOT + 0.5 || f3[2] < -LOT - 0.5 || f3[3] > LOT + 0.5) return false;
    for (const h of out) if (over(rc, h.rc, 4) || over(fr, h.rc) || over(rc, h.front)) return false;
    return true;
  };
  const put = (mx, mz, rot, sp) => {
    const rc = rectOf(mx, mz, rot, sp.L);
    if (!fits(rc, rot)) return false;
    out.push({ ...sp, mx, mz, r: rot, rc, front: frontOf(rc, rot, 5) });
    return true;
  };
  // дом на стороне side: t — где вдоль неё его середина, set — отступ от края участка, way — посадка
  const onSide = (side, t, set, way, sp) => {
    const rin = SIDE_IN[side], rot = way === 'in' ? rin : way === 'out' ? (rin + 2) & 3 : (rin + (way === 'perpA' ? 1 : 3)) & 3;
    const deep = way === 'in' || way === 'out' ? DEPTH : sp.L, c = LOT - set - deep / 2;
    return side === 0 ? put(t, -c, rot, sp) : side === 1 ? put(c, t, rot, sp) : side === 2 ? put(-t, c, rot, sp) : put(-c, -t, rot, sp);
  };
  if (kind === 'place') {
    // особый квартал: один-два дома у северной улицы, остальное занимает место
    const z = home, sp = () => ({ L: 20, nsec: 1, type: 'A', floors: z === 0 || z === 3 ? 1 + r.int(2) : z === 1 ? 2 : 3 });
    onSide(0, -17, 3, 'in', sp()); if (z) onSide(0, 17, 3, 'in', sp());
    return out;
  }
  const first = r.int(4);
  // главный дом квартала — пятиэтажка или высотка
  if (kind === 'mixed') {
    const nsec = 2 + r.int(2), sp = { L: 20 * nsec, nsec, type: 'A', floors: home ? 4 : 4 + r.int(2) };
    onSide(first, r.range(-6, 6), r.range(2, 4), 'in', sp);
  } else if (kind === 'glass') {
    // башни делового района: одна-две в квартале, по краю площади
    onSide(first, r.range(-10, 10), r.range(3, 6), 'in', { L: 24, nsec: 1, type: 'B', floors: 9 + r.int(6) });
    if (r.chance(0.55)) onSide((first + 2) & 3, r.range(-12, 12), r.range(3, 6), 'in', { L: 24, nsec: 1, type: 'B', floors: 8 + r.int(5) });
  } else if (kind === 'hub') {
    // шпиль машин: башня в 11–15 этажей на краю площади
    onSide(first, r.range(-10, 10), r.range(3, 6), 'in', { L: 24, nsec: 1, type: 'B', floors: 11 + r.int(5) });
  } else if (kind === 'node') {
    // Узел: одна башня на два подъезда посередине северной стороны, лицом на юг — к площади перед ней
    onSide(0, 0, 8, 'in', { L: 48, nsec: NODE.nsec, type: 'B', floors: NODE.floors, node: true });
    return out;
  } else if (kind === 'tower') {
    onSide(first, r.range(-10, 10), r.range(3, 6), 'in', { L: 24, nsec: 1, type: 'B', floors: 7 + r.int(3) });
    if (r.chance(0.35)) onSide((first + 2) & 3, r.range(-12, 12), r.range(3, 6), 'in', { L: 24, nsec: 1, type: 'B', floors: 6 + r.int(3) });
  }
  // дома вдоль улиц
  for (let k = 0; k < 4; k++) {
    const side = (first + k) & 3;
    // на площади делового района дома стоят реже: между ними пусто
    for (let t = -37 + r.range(0, 7); t < 30;) {
      const sp = houseSpec(r, kind);
      if ((kind === 'glass' && r.chance(0.45)) || (kind === 'hub' && r.chance(0.35))) { t += 14 + r.range(0, 8); continue; }
      const way = sp.nsec === 1 && r.chance(0.22) ? (r.chance(0.5) ? 'perpA' : 'perpB') : r.chance(0.68) ? 'in' : 'out';
      const along = way === 'in' || way === 'out' ? sp.L : DEPTH;
      const set = way === 'out' ? r.range(3.2, 8) : way === 'in' ? r.range(2, 9) : r.range(2, 5);
      if (t + along <= LIM && onSide(side, t + along / 2, set, way, sp)) t += along + r.range(4, 11);
      else t += 3 + r.range(0, 3);
    }
  }
  // и в глубине двора (на площади делового района — никого)
  const inner = kind === 'village' ? 2 : kind === 'glass' || kind === 'hub' ? 0 : 1;
  for (let i = 0, n = 0; i < 24 && n < inner; i++) {
    const sp = houseSpec(r, 'village');
    if (sp.nsec === 1 && put(r.range(-16, 16), r.range(-16, 16), r.int(4), sp)) n++;
  }
  return out;
}

const cache = new Map();

// Квартал по зерну: { qx, qz, cx, cz, key, layout, buildings, props — машины, баки, скамейки, trees — деревья и
// кусты, garages, play — площадка, paved — асфальт двора [x0, x1, z0, z1], rubble — завалы на улице, lamps,
// lights, stop, start }. Кварталы вне района — только дома (силуэты).
export function quarter(seed, qx, qz) {
  const ck = `${seed}:${qx}:${qz}`;
  let q = cache.get(ck);
  if (q) return q;
  if (cache.size > 80) cache.clear();
  cache.set(ck, q = make(seed, qx, qz));
  return q;
}

const ROOFS = [0x7a4436, 0x8a4b3a, 0x5c6066, 0x4f6355, 0x6b5a48, 0x3f444a];

function make(seed, qx, qz) {
  const r = rng(hash(seed, qx, qz, 0xc17)), cx = qx * QUARTER, cz = qz * QUARTER, home = qx === 0 && qz === 0, inside = inDistrict(qx, qz);
  // стартовый квартал — всегда с одним домом повыше: в нём проще найти первое убежище
  const zone = zoneOf(qz);
  // торговый район — низкий и плотный: ни пятиэтажек, ни башен
  const place = inside && !home && !isNode(qx, qz) ? placeOf(qx, qz) : null;
  const layout = home ? 'mixed' : place ? 'place' : isNode(qx, qz) ? 'node' : zone === 1 ? r.weighted([['village', 45], ['rows', 55]]) : zone === 2 ? 'glass' : zone === 3 ? 'works' : zone === 4 ? 'hub' : r.weighted(KINDS);
  const q = { qx, qz, cx, cz, key: `q${qx}_${qz}`, layout, home, inside, zone, buildings: [], props: [], trees: [], garages: [], paved: [], rubble: [], lamps: [], lights: [], play: null, stop: null, start: null };
  const houses = plan(r, layout, place ? zone : home), shopAt = r.chance(0.55) ? 1 + r.int(Math.max(1, houses.length - 1)) : -1;
  houses.forEach((o, n) => {
    const st = zone === 4 ? WALLS4[r.int(WALLS4.length)] : zone === 2 ? WALLS2[r.int(WALLS2.length)] : zone === 3 ? WALLS3[r.int(WALLS3.length)] : zone === 1 && r.chance(0.6) ? WALLS[[2, 5, 1][r.int(3)]] : WALLS[r.int(WALLS.length)], D = DEPTH, L = o.L;
    // за районом город выше: там силуэты
    const floors = o.floors + (!inside && r.chance(0.3) ? 3 + r.int(6) : 0);
    const ox = o.r === 0 ? o.mx - L / 2 : o.r === 1 ? o.mx + D / 2 : o.r === 2 ? o.mx + L / 2 : o.mx - D / 2;
    const oz = o.r === 0 ? o.mz - D / 2 : o.r === 1 ? o.mz - L / 2 : o.r === 2 ? o.mz + D / 2 : o.mz + L / 2;
    // крыша: у низких домов чаще двускатная, у высоких — плоская с парапетом
    const gable = zone >= 2 ? false : r.chance(floors <= 2 ? 0.75 : floors === 3 ? 0.4 : 0);
    q.buildings.push({
      id: `${q.key}_${n}`, n, q: q.key, qx, qz, zone, use: o.node ? 'node' : null, h: hash(seed, qx, qz, n, 0xb1d), D, shop: (n === shopAt || (zone === 1 && inside && r.chance(0.45)) || (zone === 2 && inside && r.chance(0.5)) || (zone === 3 && inside) || (zone === 4 && inside && r.chance(0.4))) && floors <= 3 && !o.node, ...st, r: o.r, L, nsec: o.nsec, type: o.type, floors,
      ox: cx + ox, oz: cz + oz, roof: gable ? 'gable' : 'flat', roofH: gable ? r.range(2.0, 3.2) : 0, roofCol: r.pick(ROOFS),
    });
  });
  if (inside && zone >= 1 && layout !== 'node') {
    // здания с назначением: сперва дома в один подъезд и пониже, потом какие есть
    const want = districtUses(seed, zone).get(`${qx}_${qz}`) || [];
    const cand = q.buildings.slice().sort((a, b) => ((a.type === 'B') - (b.type === 'B')) || (a.nsec - b.nsec) || (Math.min(a.floors, 3) - Math.min(b.floors, 3)) || (a.n - b.n));
    want.forEach((use, i) => { const b = cand[i]; if (!b) return; b.use = use; b.shop = true; if (b.floors > 3) { b.floors = 3; b.roof = 'flat'; b.roofH = 0; } });
  }
  if (!inside) return q;
  if (place) q.special = buildPlace(place, q, seed);
  else if (layout !== 'node') q.route = roofPairs(seed, q);

  const P = (id, x, z, rot, o = null) => q.props.push({ id, x: cx + x, z: cz + z, rot, seed: r.int(0x7fffffff), o });
  const E = LOT + WALK, avenue = zone >= 1 && qz === ZONES[zone].z1;      // южный край квартала — проспект
  if (home) {
    // машины у бордюров (на проезжей части)
    P('car', -26, 45.2, 1, { start: true });                 // у точки старта: в бардачке — фонарь
    P('car', -6, 45.3, 1); P('wreck', 12, 45.1, 3); P('car', 31, 45.4, 3);
    P('car', -45.2, -12, 0); P('wreck', -45.3, 9, 2); P('car', 45.3, 2, 0); P('car', 45.2, -27, 2);
    P('car', -12, -45.3, 3); P('wreck', 20, -45.2, 1);
  } else {
    // машины вдоль четырёх улиц — на своей половине проезжей части; северная сторона проспекта пуста (gone): по ней
    // ходят конвои. Случайные числа тянутся всё равно — остальной квартал от этого не меняется.
    for (const [ax, sg] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]]) {
      for (let t = -36 + r.range(0, 9); t < 36; t += r.range(7, 17)) {
        if (!r.chance(0.5)) continue;
        const id = r.chance(0.3) ? 'wreck' : 'car', off = sg * (45.1 + r.range(0, 0.35));
        if (ax === 'x') { P(id, t, off, r.chance(0.5) ? 1 : 3); if (sg > 0 && avenue) q.props[q.props.length - 1].gone = true; } else P(id, off, t, r.chance(0.5) ? 0 : 2);
      }
    }
  }
  // двор: всё, что занято, — прямоугольники в осях квартала
  const taken = [];
  for (const h of houses) taken.push([h.rc[0] - 1, h.rc[1] + 1, h.rc[2] - 1, h.rc[3] + 1], frontOf(h.rc, h.r, 4));
  if (place) taken.push([-38, 38, -19, 38]);
  const clear = (rc, m = 0) => rc[0] > -38 && rc[1] < 38 && rc[2] > -38 && rc[3] < 38 && !taken.some((t) => over(rc, t, m));
  // дорожки от подъездов
  q.buildings.forEach((b, i) => {
    const h = houses[i];
    for (let s = 0; s < b.nsec; s++) {
      const uc = (s + 0.5) * b.L / b.nsec, len = 3.2 + ((i + s) % 3);
      const xa = toWorldX(b, uc - 0.75, b.D + 1) - cx, xb = toWorldX(b, uc + 0.75, b.D + 1 + len) - cx, za = toWorldZ(b, uc - 0.75, b.D + 1) - cz, zb = toWorldZ(b, uc + 0.75, b.D + 1 + len) - cz;
      q.paved.push([Math.max(-E, Math.min(xa, xb)), Math.min(E, Math.max(xa, xb)), Math.max(-E, Math.min(za, zb)), Math.min(E, Math.max(za, zb))]);
    }
    // скамейка у подъезда и баки у торца
    if (r.chance(0.6)) { const u = b.L / b.nsec / 2 + 2.6, x = toWorldX(b, u, b.D + 2.3) - cx, z = toWorldZ(b, u, b.D + 2.3) - cz; if (Math.abs(x) < 39 && Math.abs(z) < 39) P('bench', x, z, b.r); }
    if (r.chance(0.5)) {
      const x = toWorldX(b, -1.3, b.D - 2.2) - cx, z = toWorldZ(b, -1.3, b.D - 2.2) - cz, rc = [x - 0.8, x + 0.8, z - 0.8, z + 0.8];
      if (!houses.some((o) => o !== h && over(rc, o.rc, 0.3)) && Math.abs(x) < 39 && Math.abs(z) < 39) { P('bin', x, z, b.r); taken.push(rc); }
    }
  });
  // гаражи: ряд, ворота на север; перед воротами — асфальт
  // (в стартовом дворе гаражи есть всегда: в открытом лежит молоток — с него начинается стройка)
  for (let i = 0, want = home ? 4 : zone === 4 ? 0 : r.weighted([[0, 2], [2, 2], [3, 3], [4, 2], [5, 1]]); i < (home ? 3000 : 240) && want && !q.garages.length; i++) {
    if (i % 60 === 59 && want > 2) want--;      // не влезает — ряд короче
    const w = want * 3.6, x0 = r.range(-36, 36 - w), z0 = r.range(-28, 30), rc = [x0 - 1, x0 + w + 1, z0 - 5, z0 + 7];
    if (!clear(rc, 0.5)) continue;
    for (let k = 0; k < want; k++) q.garages.push({ x0: cx + x0 + k * 3.6, x1: cx + x0 + (k + 1) * 3.6, z0: cz + z0, z1: cz + z0 + 6, open: home ? k === 1 || k === 2 : r.chance(0.4), seed: r.int(0x7fffffff), gift: home && k === 1 ? 'hammer' : null });
    q.paved.push([x0 - 0.6, x0 + w + 0.6, z0 - 4.6, z0]);
    taken.push(rc);
    if (home || r.chance(0.6)) P(r.chance(0.6) ? 'car' : 'wreck', x0 + 2.4 + r.range(0, Math.max(0, w - 5)), z0 - 2.3, r.chance(0.5) ? 1 : 3);
  }
  if (home && !q.garages.length) q.props[0].o.hammer = true;      // гаражам не нашлось места — молоток в багажнике машины у старта
  // детская площадка
  for (let i = 0; i < 200 && !q.play && zone < 4; i++) {
    const x = r.range(-31, 31), z = r.range(-31, 31), rc = [x - 5.6, x + 5.6, z - 5.6, z + 5.6];
    if (!clear(rc, 0.3)) continue;
    q.play = { x: cx + x, z: cz + z };
    taken.push(rc);
  }
  // машина во дворе и ещё пара скамеек, где свободно
  for (let i = 0, n = home ? 2 : r.int(3); i < 40 && n > 0; i++) {
    const x = r.range(-34, 34), z = r.range(-34, 34), rot = r.int(4), rc = rot & 1 ? [x - 2.6, x + 2.6, z - 1.3, z + 1.3] : [x - 1.3, x + 1.3, z - 2.6, z + 2.6];
    if (!clear(rc, 1)) continue;
    P(r.chance(0.5) ? 'car' : 'wreck', x, z, rot); taken.push(rc); n--;
  }
  // завалы на проезжей части: куски бетона, за которыми можно сидеть. На улице у старта их нет.
  if (!home) for (const [ax, sg] of [['x', 1], ['z', 1]]) {
    if (!r.chance(0.45)) continue;
    const t = r.range(-30, 30), off = sg * (46 + r.range(0, 1.4));
    q.rubble.push({ x: cx + (ax === 'x' ? t : off), z: cz + (ax === 'x' ? off : t), along: ax, seed: r.int(0x7fffffff), gone: ax === 'x' && avenue });
  }
  // деревья и кусты: во дворе и вдоль тротуаров — всё заросло
  const hits = (x, z, pad, rc) => x > rc[0] - pad && x < rc[1] + pad && z > rc[2] - pad && z < rc[3] + pad;
  const free = (x, z, pad) => {
    if (Math.abs(x) > E - 0.6 || Math.abs(z) > E - 0.6) return false;
    for (const b of q.buildings) { const f = footprint(b, pad + 1.4); if (x + cx > f[0] && x + cx < f[1] && z + cz > f[2] && z + cz < f[3]) return false; }
    for (const g of q.garages) if (x + cx > g.x0 - pad && x + cx < g.x1 + pad && z + cz > g.z0 - pad - 2.5 && z + cz < g.z1 + pad) return false;
    for (const p of q.props) if (Math.hypot(p.x - cx - x, p.z - cz - z) < pad + 2.4) return false;
    if (place && z > -18.5 && Math.abs(x) < 38.5) return false;
    if (q.play && Math.hypot(x + cx - q.play.x, z + cz - q.play.z) < 6 + pad) return false;
    for (const rc of q.paved) if (hits(x, z, pad + 0.2, rc)) return false;
    for (const t of q.trees) if (Math.hypot(t.x - cx - x, t.z - cz - z) < pad + t.r + 0.6) return false;
    return true;
  };
  // деловой район почти без зелени — площади простреливаются; в промзоне смог выжег всё, кроме бурьяна
  const nt = home ? 20 : zone === 2 ? 2 + r.int(4) : zone >= 3 ? r.int(zone === 4 ? 1 : 3) : 12 + r.int(12), nb = home ? 55 : zone === 2 ? 8 + r.int(7) : zone === 3 ? 5 + r.int(5) : zone === 4 ? 2 + r.int(3) : 40 + r.int(26);
  for (let i = 0; i < 400 && q.trees.length < nt; i++) {
    const x = r.range(-42, 42), z = r.range(-42, 42);
    if (free(x, z, 1.2)) q.trees.push({ kind: 'tree', x: cx + x, z: cz + z, r: 0.28, h: r.range(6, 11), s: r.int(0x7fffffff) });
  }
  // живая изгородь вдоль тротуаров: кусты через несколько шагов — от одного до другого добегают присев
  const lampAt = (t) => Math.abs(((t + 40) % 20) - 10) < 1.3;
  for (const [ax, sg] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]]) {
    if (zone >= 2) break;      // живых изгородей дальше рынка нет
    for (let t = -39 + r.range(0, 4); t < 39; t += r.range(4.5, 8.5)) {
      if (lampAt(t) || r.chance(0.12)) continue;
      const off = sg * (41.2 + r.range(0, 0.5)), x = ax === 'x' ? t : off, z = ax === 'x' ? off : t;
      if (free(x, z, 0.3)) q.trees.push({ kind: 'bush', x: cx + x, z: cz + z, r: r.range(0.75, 1.05), h: r.range(1.25, 1.8), s: r.int(0x7fffffff) });
    }
  }
  const hedge = q.trees.length - nt;
  for (let i = 0; i < 900 && q.trees.length < nt + nb + hedge; i++) {
    const x = r.range(-42.5, 42.5), z = r.range(-42.5, 42.5);
    if (free(x, z, 0.5)) q.trees.push({ kind: 'bush', x: cx + x, z: cz + z, r: r.range(0.7, 1.3), h: r.range(1.1, 1.9), s: r.int(0x7fffffff) });
  }
  if (place) q.trees.push(...q.special.trees);
  // фонари по тротуарам и светофоры на двух углах
  for (const s of [-1, 1]) for (let t = -30; t <= 30; t += 20) { q.lamps.push({ x: cx + t, z: cz + s * (E - 0.5), rot: s > 0 ? 2 : 0 }); q.lamps.push({ x: cx + s * (E - 0.5), z: cz + t, rot: s > 0 ? 1 : 3 }); }
  q.lights = [{ x: cx - (E - 0.6), z: cz + (E - 0.6), rot: 0 }, { x: cx + (E - 0.6), z: cz - (E - 0.6), rot: 2 }];
  if (home || r.chance(0.4)) q.stop = { x: cx + 4, z: cz + E - 0.9, seed: r.int(0x7fffffff) };      // автобусная остановка на южной улице
  if (home) q.start = { x: cx - 23, z: cz + 47.2, yaw: 0 };      // игрок появляется на южной улице, лицом к проходу во двор
  return q;
}

// Дорога по крышам: два-три дома одной высоты, что стоят друг против друга не дальше 9 м. Их крыши становятся
// плоскими. { ids — номера домов, planks: [{ x0, x1, z0, z1, y, ax }] } или null.
function roofPairs(seed, q) {
  const r = rng(hash(seed, q.qx, q.qz, 0x400f5)), bs = q.buildings;
  if (!q.home && !r.chance(0.75)) return null;
  const link = (a, b) => {
    if (a.floors !== b.floors || a.floors > 5) return null;
    const A = footprint(a), B = footprint(b), y = floorY(a.floors) + 0.7;
    for (const [i, ax] of [[0, 'x'], [2, 'z']]) {
      const o = 2 - i, lo = Math.max(A[o], B[o]), hi = Math.min(A[o + 1], B[o + 1]), g0 = Math.min(A[i + 1], B[i + 1]), g1 = Math.max(A[i], B[i]);
      if (hi - lo < 2.4 || g1 - g0 < 1 || g1 - g0 > 9) continue;
      const c = r.range(lo + 1.2, hi - 1.2), s0 = g0 - 0.3, s1 = g1 + 0.3;
      if (bs.some((h) => { if (h === a || h === b || h.floors < a.floors) return false; const f = footprint(h, 0.5); return ax === 'x' ? s1 > f[0] && s0 < f[1] && c > f[2] && c < f[3] : s1 > f[2] && s0 < f[3] && c > f[0] && c < f[1]; })) continue;
      return ax === 'x' ? { x0: s0, x1: s1, z0: c - 0.4, z1: c + 0.4, y, ax } : { x0: c - 0.4, x1: c + 0.4, z0: s0, z1: s1, y, ax };
    }
    return null;
  };
  const all = [];
  bs.forEach((a, i) => bs.forEach((b, j) => { if (i < j) { const p = link(a, b); if (p) all.push([i, j, p]); } }));
  if (!all.length) return null;
  const [i, j, p] = r.pick(all), ids = [i, j], planks = [p], next = all.filter((e) => e[2] !== p && (e[0] === j || e[1] === j) && e[0] !== i && e[1] !== i);
  if (next.length) { const e = r.pick(next); ids.push(e[0] === j ? e[1] : e[0]); planks.push(e[2]); }
  for (const n of ids) { bs[n].roof = 'flat'; bs[n].roofH = 0; }
  return { ids, planks };
}

export { QUARTER, LOT, WALK, CURB };
