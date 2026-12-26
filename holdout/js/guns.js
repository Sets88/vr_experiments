import { rng, hash } from './rnd.js';
import { WEAPONS, AMMO, ITEMS } from './items.js';
import { rollFx, fxMod, fxRows } from './affix.js';

// Огнестрельное оружие как находка: грейд, свойства, состояние, нагар, обвес и настройка. Чистый модуль —
// проверяется в node. Стволы не делают, их только находят; у каждого места — своё оружие, одно и то же при
// перезагрузке (бросок по номеру места).
//
// Экземпляр: { id, g — грейд 0…4, p — свойства, w — сделано выстрелов (износ), f — нагар 0…1, a — обвес,
// t — ступень настройки, mag — патронов в магазине (−1 — магазина нет), ch — патрон в патроннике, am — каким
// патроном заряжено, fx — свойства эпического и легендарного (affix.js) }.

// Грейды — как во Frontier: шанс, множитель урона, множитель ресурса.
export const GRADES = [
  { name: 'Common', color: '#e8ecf2', hex: 0xe8ecf2, chance: 70, stat: 1, dur: 1 },
  { name: 'Good', color: '#4fd96a', hex: 0x4fd96a, chance: 25, stat: 1.1, dur: 1.25 },
  { name: 'Excellent', color: '#4f9dff', hex: 0x4f9dff, chance: 3, stat: 1.2, dur: 1.5 },
  { name: 'Epic', color: '#b667ff', hex: 0xb667ff, chance: 1.9, stat: 1.3, dur: 2 },
  { name: 'Legendary', color: '#ffc531', hex: 0xffc531, chance: 0.1, stat: 1.45, dur: 3 },
];
// Сдвиг шанса: с вероятностью u находка поднимается на ступень, и с половиной её — ещё на одну. Район добавляет
// DISTRICT_U за номер, место — своё (оружейная комната щедрее тумбочки).
export const DISTRICT_U = 0.12, U_CAP = 0.6;
export function rollGrade(r, u = 0) {
  let x = r() * 100, g = 0;
  for (; g < GRADES.length - 1; g++) { x -= GRADES[g].chance; if (x < 0) break; }
  const k = Math.min(U_CAP, Math.max(0, u));
  if (g < GRADES.length - 1 && r() < k) g++;
  if (g < GRADES.length - 1 && r() < k / 2) g++;
  return g;
}

// Свойства: у отличного и эпического ствола одно, у легендарного два разных. Что меняют — множители.
export const PROPS = {
  hard: { name: 'Hard-hitting', text: '+15% damage', dmg: 1.15 },
  true: { name: 'True', text: 'scatters a third less', spread: 0.67 },
  tough: { name: 'Tough', text: 'wears half as fast', wear: 0.5 },
  hush: { name: 'Hushed', text: 'heard from a quarter less far', noise: 0.75 },
  deep: { name: 'Deep', text: 'holds a quarter more rounds', mag: 1.25 },
  clean: { name: 'Clean', text: 'fouls half as fast', foul: 0.5 },
};
const PROP_IDS = Object.keys(PROPS);
export const propCount = (g) => (g >= 4 ? 2 : g >= 2 ? 1 : 0);

// Обвес: что ставится и что меняет. Глушитель — не на револьвер и не на дробовик; прицел — на длинное.
export const ATTACH = {
  att_sil: { name: 'Suppressor', text: 'heard from a third as far', noise: 0.34, not: ['revolver', 'shotgun', 'launcher'] },
  att_scope: { name: 'Scope', text: 'half the scatter', spread: 0.5, not: ['pistol', 'revolver', 'shotgun', 'smg', 'launcher'] },
  att_laser: { name: 'Laser sight', text: 'a dot where the shot lands', laser: 1, not: ['launcher'] },
  att_mag: { name: 'Extended magazine', text: 'half as many rounds again', mag: 1.5, not: ['revolver', 'shotgun', 'rifle', 'launcher'] },
  // насадки именных машин (hunt.js): по одной на игру. seat — место: на одном месте одна насадка
  att_owl: { name: 'Owl sight', text: 'a third of the scatter, on any gun', spread: 0.34, seat: 'top', only: true, not: ['launcher'] },
  att_hush: { name: 'Lodger’s baffle', text: 'heard from an eighth as far, on any gun', noise: 0.13, seat: 'muzzle', only: true, not: ['launcher'] },
  att_coil: { name: 'Echo coil', text: 'a quarter more damage', dmg: 1.25, only: true, not: ['launcher'] },
  att_drum: { name: 'Rust drum', text: 'twice the rounds', mag: 2, seat: 'mag', only: true, not: ['revolver', 'launcher'] },
  att_zero: { name: 'Zero bolt', text: 'one class deeper, half the wear', pen: 1, wear: 0.5, only: true, not: ['launcher'] },
};
ATTACH.att_sil.seat = 'muzzle'; ATTACH.att_scope.seat = 'top'; ATTACH.att_mag.seat = 'mag';
// Что снять со ствола, чтобы встала насадка att: та, что занимает её место.
export const clash = (q, att) => (q.a || []).find((x) => x !== att && ATTACH[x] && ATTACH[att].seat && ATTACH[x].seat === ATTACH[att].seat) || '';
export const fits = (att, id) => !!ATTACH[att] && !ATTACH[att].not.includes(id);
// Настройка на станке: ступень даёт TUNE.dmg урона и убирает TUNE.spread разброса; не меняет грейд и класс пробития.
export const TUNE = { max: 3, dmg: 0.05, spread: 0.08, cost: [{ gunparts: 1, screws: 4 }, { gunparts: 2, spring: 2 }, { gunparts: 3, electronics: 1 }] };
export const REPAIR = { parts: 2 };               // починка: столько оружейных частей (и ещё по одной за грейд выше первого)
export const repairCost = (q) => ({ gunparts: REPAIR.parts + Math.max(0, q.g - 1) });
export const CLEAN = { cloth: 1 };                // чистка: кусок ткани
export const JAM = { foul: 0.5, k: 0.35, worn: 0.25, wornK: 0.04 };      // с какого нагара клинит и как часто; изношенный клинит сам

// Оружие места: key — число помещения, i — номер места, u — сдвиг шанса грейда. Состояние — 15–60%.
export function rollGun(id, key, i, u = 0) {
  const r = rng(hash(key, i, 0x9a11)), g = rollGrade(r, u), p = [], lob = WEAPONS[id].lob, IDS = lob ? PROP_IDS.filter((k) => !['deep', 'clean'].includes(k)) : PROP_IDS;      // у гранатомёта патрон один, и он не клинит
  for (let n = propCount(g); n > 0;) { const k = IDS[r.int(IDS.length)]; if (!p.includes(k)) { p.push(k); n--; } }
  const q = { id, g, p, w: 0, f: +(r.range(0.1, 0.6)).toFixed(2), a: [], t: 0, mag: 0, ch: false, am: WEAPONS[id].ammo };
  q.w = Math.round(maxShots(q) * (1 - r.range(0.15, 0.6)));
  if (!lob) q.mag = r.int(Math.max(2, Math.floor(magCap(q) * 0.7)));
  q.ch = !lob && (q.mag > 0 || r.chance(0.5));
  q.fx = rollFx('gun', g, r);      // после остального: прежние находки остались теми же
  return q;
}
// Ствол без истории: для сохранений прошлых стадий и для тайника первой стадии.
export function plainGun(id, mag = 0) { if (WEAPONS[id].lob) mag = 0; return { id, g: 0, p: [], fx: [], w: Math.round(WEAPONS[id].dur * 0.45), f: 0.2, a: [], t: 0, mag, ch: mag > 0, am: WEAPONS[id].ammo }; }

const mul = (q, key) => {
  let k = 1;
  for (const p of q.p || []) if (PROPS[p] && PROPS[p][key]) k *= PROPS[p][key];
  for (const a of q.a || []) if (ATTACH[a] && ATTACH[a][key]) k *= ATTACH[a][key];
  return k;
};
export const maxShots = (q) => Math.round(WEAPONS[q.id].dur * GRADES[q.g].dur / mul(q, 'wear'));
export const cond = (q) => Math.max(0, 1 - q.w / maxShots(q));
export const magCap = (q) => Math.round(WEAPONS[q.id].mag * mul(q, 'mag'));
export const hasLaser = (q) => (q.a || []).includes('att_laser');

// Что ствол делает сейчас, с патроном ammo: { dmg — урон одной пули или дробины, pellets, pen, spread, noise, cd, jam —
// шанс, что следующий выстрел заклинит, foul — нагар за выстрел }.
export function gunStats(q, ammo = q.am) {
  const w = WEAPONS[q.id], a = AMMO[ammo] || AMMO[w.ammo], c = cond(q);
  const one = a.one && w.pellets;
  let jam = 0;
  if (!w.wheel) { if (q.f > JAM.foul) jam += (q.f - JAM.foul) * JAM.k; if (c < JAM.worn) jam += JAM.wornK; }
  return {
    dmg: w.dmg * (one ? a.one : 1) * a.k * GRADES[q.g].stat * mul(q, 'dmg') * (1 + TUNE.dmg * (q.t || 0)) * (c < 0.25 ? 0.8 : 1),
    pellets: one ? 1 : w.pellets || 1, pen: a.pen + fxMod(q.fx, 'pen') + (q.a || []).reduce((n, x) => n + ((ATTACH[x] && ATTACH[x].pen) || 0), 0),
    spread: w.spread * (one ? 0.25 : 1) * mul(q, 'spread') * (1 - TUNE.spread * (q.t || 0)) * (c < 0.25 ? 1.6 : 1) * (1 + q.f * 0.8),
    noise: w.noise * mul(q, 'noise'), cd: w.cd, jam, foul: a.foul * mul(q, 'foul'),
  };
}

// Разобрать лишний ствол на части: чем он целее и выше грейдом, тем больше; обвес возвращается.
export function stripGun(q) { return { gunparts: 1 + Math.round(cond(q) * 2) + (q.g >= 2 ? 1 : 0), give: [...(q.a || [])] }; }

export const gunName = (q) => `${q.g ? `${GRADES[q.g].name} ` : ''}${ITEMS[q.id].name.toLowerCase()}`;
// Строки карточки находки.
export function gunCard(q) {
  const s = gunStats(q), w = WEAPONS[q.id], rows = [];
  if (w.lob) rows.push(`${Math.round(s.dmg)} blast · one round · ${ITEMS[q.am || w.ammo].name.toLowerCase()}`);
  else rows.push(`${Math.round(s.dmg)}${s.pellets > 1 ? ` × ${s.pellets}` : ''} damage · ${magCap(q)} rounds · ${ITEMS[q.am || w.ammo].name.toLowerCase()}`);
  rows.push(`Condition ${Math.round(cond(q) * 100)}%${q.f > JAM.foul ? ' · fouled — it will jam' : ''}`);
  for (const p of q.p) rows.push(`${PROPS[p].name}: ${PROPS[p].text}`);
  for (const f of fxRows(q.fx)) rows.push(f);
  return { title: `${GRADES[q.g].name} ${ITEMS[q.id].name.toLowerCase()}`, color: GRADES[q.g].color, rows };
}
