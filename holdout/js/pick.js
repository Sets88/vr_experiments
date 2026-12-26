import { rng, hash } from './rnd.js';
import { DISTRICT, ZONES, isNode, cacheHouse, districtUses, specials, setPlaces, parseId, quarterOf } from './citygen.js';
import { PLACE, PLACE_IDS } from './special.js';
import { havens, jobPlace, JOB_IDS } from './npc.js';
import { bossSpot } from './robots.js';
import { sabSites } from './sabotage.js';
import { bpPlan } from './places.js';
import { metroPlan } from './metro.js';
import { huntPlan } from './hunt.js';

// Где стоят особые кварталы (special.js). Решается один раз — в начале игры или когда сохранение до стадии 10
// открыли впервые — и хранится в сохранении: { list: { 'qx_qz': вид }, plain: [помещения] }. Чистый модуль.
//
// Ни укрытия выживших, ни места заданий, ни директора, ни чертежи от этого не сдвигаются (stamp сверяет их до и
// после). В старом сохранении не трогаются и кварталы, где игрок уже что-то открывал, строил или оставил, а
// помещения, в которых он был (plain), остаются без историй.

const cell = (qx, qz) => `${qx}_${qz}`;
function stamp(seed) {
  return JSON.stringify([[...havens(seed).values()], JOB_IDS.map((id) => jobPlace(seed, id)), [2, 3, 4].map((z) => bossSpot(seed, z)), sabSites(seed).map((s) => [s.id, s.x, s.z]), [...bpPlan(seed)], specials(seed).map((s) => `${cell(s.qx, s.qz)}:${s.use}`).sort()]);
}

// list — виды и места по зерну; avoid — кварталы ('qx_qz'), которые трогать нельзя. Оставляет город с этим списком.
// had — что уже стоит в этом сохранении: добавляются только недостающие виды.
export function pickPlaces(seed, avoid = new Set(), plain = [], had = {}) {
  setPlaces(had, plain);
  const was = stamp(seed), no = new Set([...avoid, '0_0', ...Object.keys(had)]), c = cacheHouse(seed), list = { ...had }, old = Object.keys(had).length > 0;
  // в начатой игре на месте должны остаться и метро, и следы охоты; не выходит — хотя бы метро
  const later = (h) => (old ? JSON.stringify([metroPlan(seed), h ? [0, 1, 2].map((mv) => huntPlan(seed, 2, mv)) : 0]) : ''), was2 = [later(false), later(true)];
  no.add(cell(c.qx, c.qz));
  for (const h of havens(seed).values()) no.add(cell(h.qx, h.qz));
  for (const id of JOB_IDS) { const p = jobPlace(seed, id); if (!p) continue; if (p.bid) { const a = parseId(p.bid); no.add(cell(a[0], a[1])); } else no.add(cell(p.qx, p.qz)); }
  for (const z of [2, 3, 4]) { const b = bossSpot(seed, z); if (b) no.add(cell(b.qx, b.qz)); }
  for (const s of sabSites(seed)) no.add(cell(s.qx, s.qz));
  for (const id of PLACE_IDS) {
    if (Object.values(had).includes(id)) continue;
    const zone = PLACE[id].zone, Z = ZONES[zone], r = rng(hash(seed, zone, 0x5bec)), cells = [];
    for (let qz = Z.z0; qz <= Z.z1; qz++) for (let qx = DISTRICT.x0; qx <= DISTRICT.x1; qx++) if (!isNode(qx, qz) && !no.has(cell(qx, qz)) && !list[cell(qx, qz)] && (!zone || (districtUses(seed, zone).get(cell(qx, qz)) || []).length <= 2)) cells.push([qx, qz]);
    r.shuffle(cells);
    // парк — поближе к началу: его видят в первые дни
    if (!zone) cells.sort((a, b) => Math.max(1, Math.abs(a[0]) + Math.abs(a[1]) >> 1) - Math.max(1, Math.abs(b[0]) + Math.abs(b[1]) >> 1));
    for (const h of old ? [true, false] : [false]) {
      const got = cells.slice(0, old ? 20 : 10).find(([qx, qz]) => { setPlaces({ ...list, [cell(qx, qz)]: id }, plain); return stamp(seed) === was && later(h) === was2[+h]; });
      if (got) { list[cell(...got)] = id; break; }
    }
  }
  setPlaces(list, plain);
  return list;
}

// Что в старом сохранении трогать нельзя: { avoid, plain }.
export function keepOf(save) {
  const avoid = new Set(), plain = new Set(), at = (o) => { if (o && Number.isFinite(o.x) && Number.isFinite(o.z)) avoid.add(cell(quarterOf(o.x), quarterOf(o.z))); };
  const key = (k) => {
    const m = /^(?:site:|frame:q|q)(-?\d+)_(-?\d+)/.exec(k);
    if (m) avoid.add(`${+m[1]}_${+m[2]}`);
    if (k.includes('/')) plain.add(k);
  };
  const c = save.city || {};
  for (const n of ['parts', 'taken', 'seen', 'gone', 'touched', 'kept', 'panes']) for (const k of Object.keys(c[n] || {})) key(k);
  for (const h of save.homes || []) key(h.key);
  if (save.home) key(save.home.key);
  if (save.goal) key(save.goal);
  for (const o of [save.pos, save.crate, save.drop, ...(c.loose || []), ...(save.traps || []), ...(save.turrets || []), ...((save.npc && save.npc.stash) || [])]) at(o);
  const G = save.gleaner;
  if (G && G.st === 'on') for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) avoid.add(cell(G.px + x, G.pz + z));
  return { avoid, plain: [...plain] };
}

// Подготовить город к сохранению: вызывается до всего остального (Game).
export function initPlaces(seed, save) {
  if (!save.places) {
    const old = !!(save.told || (save.city && Object.keys(save.city.seen || {}).length)), k = old ? keepOf(save) : { avoid: new Set(), plain: [] };
    save.places = { list: pickPlaces(seed, k.avoid, k.plain), plain: k.plain, v: 2 };
  } else if (save.places.v !== 2) {
    // сохранение стадий 10–11: высотки в нём ещё нет
    const p = save.places; p.list = pickPlaces(seed, keepOf(save).avoid, p.plain, p.list); p.v = 2;
  } else setPlaces(save.places.list, save.places.plain);
  return save.places;
}
