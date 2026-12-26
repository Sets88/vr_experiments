import { rng, hash } from './rnd.js';
import { DISTRICT, ZONES, AVENUES } from './citygen.js';
import { QUARTER } from './consts.js';

// Конвои (стадия 8): в иные дни после двух по северной стороне одного из проспектов из конца в конец идёт колонна —
// охрана района и тягачи с грузом. Чистый модуль: состав, строй, путь и добыча — по зерну и дню; ходит колонна в
// robots.js (addSquad с convoy: true), заводит её people.js.
//
// Проспект k (1…4) — южная граница района k; колонна — машины этого района, броня его класса.

export const CONVOY = {
  first: 3, every: 3,      // с какого дня и как часто (в среднем раз в столько дней)
  small: 7,                // до этого дня колонна Old market малая
  lane: -2.6,              // середина колонны от оси проспекта: севернее заграждений (они на +1,6)
  side: 1.2,               // охрана идёт уступом: на столько вбок от середины; тягачи — посередине
  speed: 1.3,
  blown: 1 / 3,            // взорванный груз: остаётся такая доля
  late: 21,                // после этого часа колонна, что встала и далеко от игрока, пропадает
};

const H = (k) => `hauler${k}`;
// Голова — ведущий с антенной: он и зовёт подмогу.
const KINDS = [null,
  ['warden', 'guard', H(1), 'guard', 'warden', 'guard', 'warden', 'warden'],
  ['enforcer', 'enforcer', H(2), 'enforcer', 'enforcer', 'enforcer', 'enforcer', 'enforcer'],
  ['hulk', 'tick', 'tick', H(3), 'hulk', 'tick', 'tick', H(3), 'hulk'],
  ['sentinel', 'lancer', 'sentinel', H(4), 'sentinel', 'lancer', H(4), 'sentinel', 'lancer', 'sentinel'],
];
const SMALL = ['warden', H(1), 'guard', 'warden'];
const LEAD = [null, 'warden', 'enforcer', 'hulk', 'sentinel'];

// Идёт ли в этот день колонна. stray — после развязки (Узел молчит): вдвое реже.
export const convoyDay = (seed, day, stray = false) => day >= CONVOY.first && hash(seed, day, 0xc0f0) % CONVOY.every === 0 && !(stray && hash(seed, day, 0xc0f3) & 1);
// По какому проспекту: из тех районов, до которых игрок дошёл (far — save.far), но первый есть всегда.
export const convoyZone = (seed, day, far = 0) => 1 + hash(seed, day, 0xc0f2) % Math.max(1, Math.min(4, far));

// weak — взорван склад машин (sabotage.js): половина колонны, тягач один.
export function convoyKinds(zone, day = 99, stray = false, weak = false) {
  const full = stray ? [LEAD[zone], H(zone), LEAD[zone]] : (zone === 1 && day < CONVOY.small ? SMALL : KINDS[zone]).slice();
  if (!weak) return full;
  let left = Math.ceil(full.length / 2) - 1, haul = 1;
  return full.filter((k) => (k.startsWith('hauler') ? haul-- > 0 : left-- > 0));
}

export function convoyRoute(seed, day, zone = 1) {
  const x0 = (DISTRICT.x0 - 0.5) * QUARTER + 2, x1 = (DISTRICT.x1 + 0.5) * QUARTER - 2, z = AVENUES[zone - 1] + CONVOY.lane;
  return hash(seed, day, 0xc0f1) & 1 ? [[x0, z], [x1, z]] : [[x1, z], [x0, z]];
}
export const convoyHeading = (seed, day) => (hash(seed, day, 0xc0f1) & 1 ? 'east' : 'west');

// Строй: для каждой машины — на сколько метров она позади головной и на сколько вбок от середины.
const HALF = (k) => (k.startsWith('hauler') ? 2.3 : k === 'hulk' ? 1.6 : k === 'tick' ? 0.7 : 1.2);
export function convoyForm(kinds) {
  let off = 0, e = 0;
  return kinds.map((k, i) => {
    if (i) off += HALF(kinds[i - 1]) + HALF(k);
    return { off, side: k.startsWith('hauler') ? 0 : CONVOY.side * (e++ % 2 ? -1 : 1) };
  });
}

// Груз одного тягача: чем дальше район, тем ценнее. blown — груз взорван, остаётся треть.
const CARGO = [null,
  [['powder', 10], ['primer', 14], ['electronics', 5], ['sheet', 3], ['gunparts', 3], ['ammo9j', 16], ['gren', 2]],
  [['powder', 10], ['primer', 14], ['electronics', 6], ['sheet', 4], ['gunparts', 4], ['ammo9c', 12], ['gren', 2], ['grenemp', 1]],
  [['powder', 8], ['primer', 12], ['fuel', 3], ['sheet', 3], ['gunparts', 3], ['tungsten', 4], ['ammo76t', 10], ['grenheat', 2]],
  [['powder', 8], ['primer', 12], ['electronics', 5], ['gunparts', 4], ['hubsteel', 4], ['tungsten', 3], ['ammo76p', 10], ['grenheat', 2]],
];
export function cargoLoot(seed, day, zone, slot, blown = false) {
  const r = rng(hash(seed, day, zone, slot, 0xca60)), out = [];
  for (const [id, n] of CARGO[zone]) {
    const m = Math.max(1, Math.round(n * r.range(0.8, 1.2))), k = blown ? Math.floor(m * CONVOY.blown) : m;
    if (k > 0) out.push([id, k]);
  }
  return out;
}

// Груз рвётся: бьёт охрану своего района в полную силу (класс пробития — класс района).
export const cargoBlast = (zone) => ({ r: 5.5, dmg: 110, pen: zone, self: 70, noise: 70 });

export const zoneName = (zone) => ZONES[zone].name;
// Описание отряда для Robots.addSquad. at — сколько метров прошла голова, gone — номера уже убитых машин.
export function convoySquad(seed, day, zone, { stray = false, weak = false, at = 0, gone = [] } = {}) {
  const kinds = convoyKinds(zone, day, stray, weak);
  return { id: `cv${day}`, convoy: { day, zone, stray, weak }, route: convoyRoute(seed, day, zone), kinds, form: convoyForm(kinds), n: kinds.length, s: at, gone, kind: kinds[0], once: true, speed: CONVOY.speed };
}
