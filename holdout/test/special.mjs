// Особые кварталы, дорога по крышам, истории квартир, живность, случаи на улице (стадия 10). node holdout/test/special.mjs
import { pickPlaces, keepOf, initPlaces } from '../js/pick.js';
import { PLACE, PLACE_IDS, moverX, moverN } from '../js/special.js';
import { quarter, setPlaces, PLACES, zoneOf, groundBase, specials, footprint, inDistrict } from '../js/citygen.js';
import { havens, jobPlace, JOB_IDS, yardSpot } from '../js/npc.js';
import { sabSites } from '../js/sabotage.js';
import { roofRoute } from '../js/roofs.js';
import { Town, buildUnit, buildSite } from '../js/citymesh.js';
import { furnishUnit } from '../js/bldgen.js';
import { TALES, talesOf } from '../js/stories.js';
import { Robots, yardSpawns } from '../js/robots.js';
import { Body } from '../js/phys.js';
import { flockAt, scareR } from '../js/critters.js';
import { pickEvent, eventLoot, eventGuards, compassOf } from '../js/events.js';
import { dropSite } from '../js/drops.js';
import { gleanPlan } from '../js/gleaner.js';
import { ITEMS, isNote } from '../js/items.js';
import { makeWorld } from './world.mjs';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; if (bad < 40) console.log(`  FAIL ${m}`); } };

// --- где стоят
for (const seed of [1, 2, 7, 12345]) {
  setPlaces({});
  const was = JSON.stringify([[...havens(seed).values()], JOB_IDS.map((i) => jobPlace(seed, i)), sabSites(seed).map((s) => s.id + s.x), specials(seed).map((s) => s.use).sort()]);
  const list = pickPlaces(seed), kinds = Object.values(list);
  ok(kinds.length === PLACE_IDS.length && new Set(kinds).size === kinds.length, `seed ${seed}: every place is there (${kinds})`);
  for (const [k, id] of Object.entries(list)) {
    const [x, z] = k.split('_').map(Number), q = quarter(seed, x, z);
    ok(zoneOf(z) === PLACE[id].zone && k !== '0_0' && q.special && q.special.kind === id && q.buildings.length >= 1, `seed ${seed}: ${id} in its district`);
    ok(!q.buildings.some((b) => { const f = footprint(b); return q.special.boxes.some((o) => o[0] < f[1] && o[1] > f[0] && o[4] < f[3] && o[5] > f[2]); }), `seed ${seed}: ${id} does not cut into houses`);
  }
  ok(JSON.stringify([[...havens(seed).values()], JOB_IDS.map((i) => jobPlace(seed, i)), sabSites(seed).map((s) => s.id + s.x), specials(seed).map((s) => s.use).sort()]) === was, `seed ${seed}: survivors, jobs, sites and shops stay`);
  ok(JSON.stringify(pickPlaces(seed)) === JSON.stringify(list), `seed ${seed}: the same every time`);
}
{ // старое сохранение: где игрок был, ничего не меняется
  const first = pickPlaces(1), k0 = Object.keys(first)[0], k1 = Object.keys(first)[1], save = { told: 1, city: { seen: { [`q${k0}_0/0.1`]: { total: 3 } }, loose: [] }, homes: [{ key: `q${k1}_0/1.0` }] };
  const k = keepOf(save); ok(k.avoid.has(k0) && k.avoid.has(k1) && k.plain.length === 2, `keeps ${[...k.avoid]}`);
  const p = initPlaces(1, save); ok(!p.list[k0] && !p.list[k1] && Object.keys(p.list).length === PLACE_IDS.length && PLACES.plain.size === 2, 'an old save keeps its blocks');
  const again = JSON.stringify(PLACES.list); setPlaces({}); initPlaces(1, save); ok(JSON.stringify(PLACES.list) === again, 'and is read back the same');
}
// --- внутри: машины стоят на полу и ходят, грузы падают в стороне, лестницы ведут наверх
const seed = 1, list = pickPlaces(seed), DT = 1 / 60;
const climb = (env, l, tag) => {
  // то же, что Game.ladderStep: снизу до края и на него
  const out = l.rope ? 0.58 : 0.43, s = env.solids; let y = l.y0 + 0.05, stop = -1;
  for (; y < l.top; y += 0.1) if (!s.fits(l.x + l.nx * out, y, l.z + l.nz * out, 0.24, 1.7)) { stop = y; break; }
  ok(stop < 0, `${tag}: nothing in the way of the ladder (at ${stop.toFixed(1)} of ${l.top.toFixed(1)})`);
  ok(s.fits(l.x - l.nx * 0.2, l.top + 0.03, l.z - l.nz * 0.2, 0.24, 1.2), `${tag}: room at the top`);
  const b = new Body(s); b.place(l.x - l.nx * 0.2, l.top + 0.03, l.z - l.nz * 0.2);
  for (let i = 0; i < 60; i++) b.step(DT, -l.nx * 0.03, -l.nz * 0.03);
  ok(b.y > l.top - 1.2, `${tag}: stands on top (${b.y.toFixed(1)} of ${l.top.toFixed(1)})`);
};
for (const [k, id] of Object.entries(list)) {
  const [x, z] = k.split('_').map(Number), q = quarter(seed, x, z), env = makeWorld(seed, [[x, z]]), S = q.special;
  for (const [i, l] of S.ladders.entries()) climb(env, l, `${id} ladder ${i}`);
  for (const it of S.items) ok(env.solids.ground(it.x, it.y + 0.02, it.z, 0.05) > it.y - 0.06, `${id}: ${it.id} stands on something at ${(it.x - q.cx).toFixed(1)}, ${it.y}, ${(it.z - q.cz).toFixed(1)}`);
  const sp = yardSpawns(seed, q).filter((s) => s.id.startsWith('p')); ok(sp.length === S.posts.length, `${id}: machines inside (${sp.length})`);
  const R = new Robots(env, seed, {}); R.list.length = 0; R.squads.length = 0; R.quarterIn(q); env.player.x = q.cx; env.player.z = q.cz; env.player.y = -50; R.sense = () => 0;
  const own = R.list.filter((r) => r.id.startsWith('p')), y0 = own.map((r) => r.y), go = own.map(() => 0);
  for (const r of own) ok(env.solids.fits(r.x, r.y + 0.02, r.z, r.d.r, 1), `${id}: ${r.kind} ${r.id} has room at ${(r.x - q.cx).toFixed(1)}, ${(r.z - q.cz).toFixed(1)}`);
  for (let t = 0; t < 40; t += 1 / 30) { const a = own.map((r) => [r.x, r.z]); R.update(1 / 30); own.forEach((r, i) => { go[i] += Math.hypot(r.x - a[i][0], r.z - a[i][1]); }); }
  own.forEach((r, i) => { ok(go[i] > 3, `${id}: ${r.id} walks (${go[i].toFixed(1)} m)`); ok(Math.abs(r.y - y0[i]) < 1.6, `${id}: ${r.id} stays on its level (${y0[i].toFixed(1)} → ${r.y.toFixed(1)})`); });
  for (let i = 0; i < 20; i++) { const p = yardSpot(seed, x, z, i); if (p) ok(!S.blocks.some((b) => p.x > b[0] && p.x < b[1] && p.z > b[2] && p.z < b[3]), `${id}: a yard spot is outside the stalls`); }
  const st = buildSite(seed, x, z); console.log(`  ${id} ${k}: ${st.geo.idx.length / 3 | 0} triangles, ${st.solids.length / 6} boxes, ${st.spots.length} things, ${st.parts.length} lids, ${st.ladders.length} ladders`);
  ok(st.spots.length >= 3, `${id}: something to find`);
  for (const m of S.movers) { ok(moverN(m) >= 5 && moverX(m, 0, 3) !== moverX(m, 0, 4) && moverX(m, 1, 1e4) >= m.x0 && moverX(m, 1, 1e4) <= m.x1, 'belts run'); }
}
// парковка: пешком по пандусам до крыши — на разных зёрнах машины стоят по-разному
for (const sd of [1, 2, 3, 7, 42, 12345]) {
  const l = pickPlaces(sd); setPlaces(l);
  const [x, z] = Object.keys(l).find((k) => l[k] === 'parking').split('_').map(Number), q = quarter(sd, x, z), env = makeWorld(sd, [[x, z]]), b = new Body(env.solids);
  b.place(q.cx + 21.2, 0.15, q.cz + 33);
  const walk = (tx, tz, sec) => { for (let t = 0; t < sec; t += DT) { const dx = tx - b.x, dz = tz - b.z, d = Math.hypot(dx, dz); if (d < 0.3) break; b.step(DT, dx / d * 2.6 * DT, dz / d * 2.6 * DT); } };
  walk(q.cx + 21.2, q.cz + 4, 20); const y1 = b.y; walk(q.cx + 15, q.cz + 4, 5); walk(q.cx + 15, q.cz + 32.5, 14); walk(q.cx + 21.2, q.cz + 32.5, 6); walk(q.cx + 21.2, q.cz + 4, 20);
  ok(q.special.ramps.length === 2 && y1 > 3.2 && b.y > 6.4, `parking, seed ${sd}: on foot to deck two and the roof (${y1.toFixed(1)}, ${b.y.toFixed(1)})`);
}
setPlaces(list);
{ // груз и сборщик рядом с парком не попадают внутрь построек
  for (let k = 1; k < 25; k++) { const d = dropSite(seed, k), q = quarter(seed, d.qx, d.qz); ok(!q.special || !q.special.blocks.some((b) => d.x > b[0] && d.x < b[1] && d.z > b[2] && d.z < b[3]), 'a drop never lands in a stall'); }
  const [k] = Object.entries(list).find((e) => e[1] === 'park'), [x, z] = k.split('_').map(Number); let got = 0; for (let i = 1; i < 6; i++) if (gleanPlan(seed, 0, i, Math.min(2, x + 1), z)) got++; ok(got >= 4, `gleaners find their way by the park (${got}/5)`);
}
// --- крыши
{
  let routes = 0, total = 0, both = 0; const show = [];
  for (let x = -2; x <= 2; x++) for (let z = -14; z <= 0; z++) { const q = quarter(seed, x, z); total++; const r = roofRoute(seed, q); if (!r) continue; routes++; if (r.ladders.length === 2) both++; if (r.ladders.length) show.push([x, z, q, r]); }
  ok(routes > total * 0.2, `roof routes in ${routes} of ${total} blocks, ${both} with a way up and down`); console.log(`  roofs: ${routes} of ${total}, both ends ${both}`);
  for (const [x, z, q, r] of show.slice(0, 7)) {
    const env = makeWorld(seed, [[x, z]]);
    r.ladders.forEach((l, i) => climb(env, l, `roof ${x}_${z} ${i}`));
    for (const p of r.planks) { // пройти по доске из конца в конец
      const b = new Body(env.solids), ax = p.ax === 'x', a = ax ? [p.x0 - 0.35, (p.z0 + p.z1) / 2] : [(p.x0 + p.x1) / 2, p.z0 - 0.35], e = ax ? [p.x1 + 0.6, a[1]] : [a[0], p.z1 + 0.6];
      b.place(a[0], p.y - 0.3, a[1]); let low = 99;
      for (let t = 0; t < 9; t += DT) { const dx = e[0] - b.x, dz = e[1] - b.z, l = Math.hypot(dx, dz); if (l < 0.1) break; b.step(DT, dx / l * 1.5 * DT, dz / l * 1.5 * DT); low = Math.min(low, b.y); }
      ok(Math.hypot(e[0] - b.x, e[1] - b.z) < 0.4 && low > p.y - 0.8, `roof ${x}_${z}: the plank holds (${low.toFixed(1)} of ${p.y.toFixed(1)}, left ${Math.hypot(e[0] - b.x, e[1] - b.z).toFixed(1)})`);
    }
  }
}
// --- истории
{
  const T = new Town(seed), c = {}; let units = 0, tales = 0, notes = 0, links = 0;
  for (let x = -2; x <= 2; x++) for (let z = -8; z <= 0; z++) for (const b of T.quarter(x, z).buildings) {
    const p = T.plan(b.id);
    for (const u of p.units) {
      units++; if (!u.tale) continue;
      tales++; c[u.tale.kind] = (c[u.tale.kind] || 0) + 1;
      ok(!u.haven && u.kind !== 'shop' && u.state !== 'burnt' && p.cache !== u.key, 'only in ordinary flats');
      const t = u.tale, a = furnishUnit(p, u); u.tale = null; const o = furnishUnit(p, u); u.tale = t;
      ok(a.length > o.length && JSON.stringify(a.slice(0, o.length)) === JSON.stringify(o), `${u.key}: the old furniture keeps its numbers`);
      const s = buildUnit(p, u, {}).spots, note = s.find((q) => q.item.startsWith('note:'));
      ok(!!note === !!t.note, `${u.key}: the letter is there`); if (note) { notes++; ok(isNote(note.item) && Number.isFinite(note.x) && Number.isFinite(note.y), 'letter in place'); }
      if (t.to) { links++; ok(p.byKey.get(t.to).tale.kind === 'hoard' && t.note.includes(`apartment ${p.byKey.get(t.to).num}`), 'the letter tells where'); }
      if (t.kind === 'hoard') ok(s.filter((q) => q.tag === 'st_hoard').length >= 1, `${u.key}: a hoard is not empty`);
    }
  }
  ok(tales / units > 0.05 && tales / units < 0.3 && Object.keys(c).length === Object.keys(TALES).length, `stories in ${tales} of ${units}`); console.log(`  stories: ${tales} of ${units} flats`, JSON.stringify(c), `letters ${notes}, leading on ${links}`);
}
// --- живность и случаи
{
  let f = 0, t = 0; for (let x = -2; x <= 2; x++) for (let z = -12; z <= 0; z++) for (let d = 1; d < 4; d++) { t++; const a = flockAt(seed, quarter(seed, x, z), d); if (a) { f++; ok(a.birds.length >= 4 && (a.roof || !quarter(seed, x, z).buildings.some((b) => { const g = footprint(b); return a.x > g[0] && a.x < g[1] && a.z > g[2] && a.z < g[3]; })), 'crows sit outside'); } }
  ok(f / t > 0.35 && f / t < 0.65, `flocks ${f}/${t}`); ok(scareR(0, 1.6) < scareR(1, 1) && scareR(1, 1) < scareR(2.5, 1.6) && scareR(2.5, 1.6) < scareR(4.5, 1.6), 'the quieter, the closer');
  const kinds = {}; let none = 0, prev = '';
  for (let k = 1; k <= 120; k++) {
    const px = (k % 5) - 2, pz = -(k % 15), e = pickEvent(seed, k, px, pz, () => false, prev); if (!e) { none++; continue; }
    prev = e.kind; kinds[e.kind] = (kinds[e.kind] || 0) + 1;
    ok(inDistrict(e.qx, e.qz) && Math.max(Math.abs(e.qx - px), Math.abs(e.qz - pz)) === 1, 'it happens next door'); ok(eventLoot(seed, e).every(([id, c]) => ITEMS[id] && c > 0), 'its loot exists');
    const q = quarter(seed, e.qx, e.qz); for (const g of eventGuards(e)) ok(!q.buildings.some((b) => { const r = footprint(b, 0.3); return g.x > r[0] && g.x < r[1] && g.z > r[2] && g.z < r[3]; }), `${e.kind}: machines stand in the open`);
  }
  ok(none < 12 && Object.keys(kinds).length === 4, `events ${JSON.stringify(kinds)}, none ${none}`);
  ok(compassOf(0, -1) === 'north' && compassOf(1, 0) === 'east' && compassOf(-1, 1) === 'south-west', 'compass'); void groundBase;
}
console.log(bad ? `special: ${bad} of ${n} FAILED` : `special: ${n} checks passed`);
process.exit(bad ? 1 : 0);
