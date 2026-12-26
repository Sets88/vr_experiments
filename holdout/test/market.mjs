// Район 1 и стадия «Арсенал»: здания с назначением, замки, сейфы, чертежи, грейды. Запуск: node holdout/test/market.mjs [зерно…]
import { specials, marketUses, USES, quarter, zoneOf, ZONES, DISTRICT, toLocal, useZone } from '../js/citygen.js';
import { planBuilding } from '../js/bldgen.js';
import { buildFrame, buildUnit } from '../js/citymesh.js';
import { bpPlan, bpWhere, ROLES, STORE_LOCK, SAFES, LOCKS, pinAngle, PICK, codeDigits } from '../js/places.js';
import { RECIPES, BLUEPRINTS, known } from '../js/craft.js';
import { BUILD } from '../js/shelter.js';
import { GRADES, rollGrade, rollGun, gunStats, cond, magCap, maxShots, PROPS, propCount, ATTACH, fits, stripGun, gunCard } from '../js/guns.js';
import { WEAPONS, AMMO, ITEMS, ammoFor } from '../js/items.js';
import { rng } from '../js/rnd.js';

let failed = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failed++; if (failed <= 30) console.log('  FAIL', msg); } };
const seeds = process.argv.slice(2).map(Number).filter((n) => n > 0);
if (!seeds.length) seeds.push(1, 2, 7);

// --- грейды и стволы
ok(Math.abs(GRADES.reduce((a, g) => a + g.chance, 0) - 100) < 1e-9, 'grade chances add up to 100');
{
  const r = rng(11), n = [0, 0, 0, 0, 0], N = 40000;
  for (let i = 0; i < N; i++) n[rollGrade(r, 0)]++;
  GRADES.forEach((g, i) => ok(Math.abs(n[i] / N * 100 - g.chance) < Math.max(0.6, g.chance * 0.06), `grade ${g.name}: ${(n[i] / N * 100).toFixed(2)}% of ${g.chance}%`));
  const up = [0, 0, 0, 0, 0];
  for (let i = 0; i < N; i++) up[rollGrade(r, 0.5)]++;
  ok(up[0] < n[0] && up[2] > n[2], 'a better place shifts grades up');
}
for (const id of Object.keys(WEAPONS)) {
  const w = WEAPONS[id];
  if (w.kind !== 'gun') continue;
  ok(AMMO[w.ammo] && AMMO[w.ammo].cal === w.cal && ammoFor(w.cal).length >= 2, `${id}: lead and a class 1 round of its calibre`);
  for (let i = 0; i < 40; i++) {
    const q = rollGun(id, 777, i, 0.3), s = gunStats(q), q2 = rollGun(id, 777, i, 0.3);
    ok(JSON.stringify(q) === JSON.stringify(q2), `${id} ${i}: the same place gives the same gun`);
    ok(cond(q) >= 0.14 && cond(q) <= 0.61, `${id} ${i}: found at ${Math.round(cond(q) * 100)}% (15–60)`);
    ok(q.p.length === propCount(q.g) && new Set(q.p).size === q.p.length && q.p.every((p) => PROPS[p]), `${id} ${i}: ${q.p.length} properties for grade ${q.g}`);
    ok(s.dmg > 0 && s.spread > 0 && s.jam >= 0 && s.jam < 0.5 && q.mag <= magCap(q), `${id} ${i}: sane numbers`);
    ok(gunCard(q).rows.length >= 2 && stripGun(q).gunparts >= 1, `${id} ${i}: card and parts`);
  }
  for (const a of Object.keys(ATTACH)) ok(typeof fits(a, id) === 'boolean' && ITEMS[a], `${a} on ${id}`);
}
{
  const q = rollGun('pistol', 1, 1, 0), base = gunStats(q);
  const j = gunStats(q, 'ammo9j'), sil = gunStats({ ...q, a: ['att_sil'] }), tuned = gunStats({ ...q, t: 3 });
  ok(j.pen === 1 && base.pen === 0 && j.dmg > base.dmg, 'jacketed rounds are class 1');
  ok(sil.noise < base.noise * 0.4 && tuned.dmg > base.dmg * 1.14 && magCap({ ...q, a: ['att_mag'] }) === Math.round(magCap(q) * 1.5), 'attachments and tuning change the numbers');
  ok(gunStats({ ...q, f: 0.9 }).jam > gunStats({ ...q, f: 0.2 }).jam && gunStats({ id: 'revolver', g: 0, p: [], w: 0, f: 0.95, a: [], t: 0 }).jam === 0, 'a fouled gun jams; a revolver never');
  ok(gunStats({ id: 'shotgun', g: 0, p: [], w: 0, f: 0, a: [], t: 0 }, 'slug').pellets === 1 && gunStats({ id: 'shotgun', g: 0, p: [], w: 0, f: 0, a: [], t: 0 }, 'slug').pen === 1, 'a slug is one class 1 projectile');
}
// --- рецепты и чертежи
for (const r of RECIPES) ok(!r.bp || BLUEPRINTS[r.bp], `${r.id}: blueprint exists`);
for (const bp of Object.keys(BLUEPRINTS)) ok(RECIPES.some((r) => r.bp === bp) || Object.values(BUILD).some((d) => d.bp === bp), `blueprint ${bp} opens a recipe or a build`);
ok(known({ bp: 'xbow' }, (id) => id === 'bp:xbow') && !known({ bp: 'xbow' }, () => false) && known({}, () => false), 'a recipe is known when its blueprint is held');
for (const lvl of [1, 2, 3]) for (let k = 0; k < LOCKS[lvl].pins; k++) { const a = pinAngle('key:x#store', k); ok(Math.abs(a) <= PICK.sweep && a === pinAngle('key:x#store', k), `pin ${k} of a level ${lvl} lock sits within the sweep`); }

for (const seed of seeds) {
  // Узел (стадия 7) — свой: башня в восемь этажей без помещений с ролями; его проверяет hub.mjs
  const sp = specials(seed).filter((x) => x.use !== 'node'), stat = { buildings: sp.length, guns: 0, safes: 0, locked: 0, bps: 0, tris: 0, maxUnit: 0, gunsBy: {} };
  for (const use of Object.keys(USES).filter((u) => u !== 'node')) ok(sp.some((x) => x.use === use), `seed ${seed}: a ${use} exists`);
  ok(sp.filter((x) => x.use === 'station').length === 1, `seed ${seed}: one police station`);
  ok(sp.every((x) => zoneOf(x.qz) >= 1 && zoneOf(x.qz) === x.zone && x.b.floors <= 3), `seed ${seed}: special buildings stand beyond the avenue, in their district, and are low`);
  ok(sp.every((x) => useZone(x.use) === x.zone), `seed ${seed}: every kind of building stands in its own district`);
  for (const [k, v] of marketUses(seed)) { const [qx, qz] = k.split('_').map(Number); ok(quarter(seed, qx, qz).buildings.filter((b) => b.use).length === v.length, `seed ${seed}: quarter ${k} has its ${v.length} special buildings`); }
  // каждый чертёж где-то лежит
  for (const bp of Object.keys(BLUEPRINTS)) ok(bpWhere(seed, bp).length >= 1, `seed ${seed}: blueprint ${bp} has a place`);
  const foundBp = new Set();
  for (const x of sp) {
    const plan = planBuilding(x.b, seed), frame = buildFrame(plan), units = plan.units.filter((u) => u.use), chunks = new Map();
    stat.tris += frame.geo.tris;
    ok(units.length === 2 && units[0].use === ROLES[x.use][0] && units[1].use === ROLES[x.use][1], `${x.b.id}: two rooms of a ${x.use}`);
    for (const u of plan.units.filter((v) => v.f === 0)) { const c = buildUnit(plan, u); chunks.set(u.key, c); stat.tris += c.geo.tris; stat.maxUnit = Math.max(stat.maxUnit, c.geo.tris); ok(c.geo.tris < 28000, `${u.key}: ${c.geo.tris} triangles`); }
    const all = [...chunks].flatMap(([key, c]) => c.spots.map((s) => ({ ...s, unit: key, c })));
    const inRoom = (u, t, s) => { const room = u.rooms.find((m) => m.t === t), p = toLocal(x.b, s.x ?? 0, s.z ?? 0, {}); return s.x !== undefined && p.u > room.u0 && p.u < room.u1 && p.v > room.v0 && p.v < room.v1; };
    for (const u of units) {
      const c = chunks.get(u.key);
      // запертый склад: ключ лежит не в нём, а дверь заперта этим ключом
      if (STORE_LOCK[u.use]) {
        stat.locked++;
        const door = c.parts.find((p) => p.door && p.lock), key = all.filter((s) => s.item === door?.lock);
        ok(door && door.lvl === STORE_LOCK[u.use] && door.init === 0, `${u.key}: storeroom door is locked, level ${STORE_LOCK[u.use]}`);
        ok(key.length === 1 && !(key[0].unit === u.key && inRoom(u, 'store', key[0])), `${u.key}: its key lies outside it (${key.length})`);
        ok(c.blocks.some((bl) => c.parts[bl.part] === door), `${u.key}: the locked door blocks the way`);
      }
      // сейф: записка лежит не в нём; внутри — чертежи здания и своё
      if (SAFES[u.use]) {
        stat.safes++;
        const pi = c.parts.findIndex((p) => p.name === 'safe' && p.lock), note = all.filter((s) => s.item === u.safe.id);
        ok(pi >= 0 && c.parts[pi].lock === u.safe.id && c.parts[pi].init === 0, `${u.key}: the safe is shut with a code`);
        ok(note.length === 1 && !(note[0].need && note[0].need.includes(pi) && note[0].unit === u.key), `${u.key}: the note with the code is outside the safe (${note.length})`);
        const inside = c.spots.filter((s) => s.need && s.need.includes(pi));
        ok(inside.length >= SAFES[u.use].loot.length && inside.length <= 5, `${u.key}: ${inside.length} things in the safe`);
        ok(/^\d{3}$/.test(codeDigits(u.safe.id)), `${u.key}: a three-digit code`);
      }
    }
    for (const s of all) {
      if (s.item.startsWith('bp:')) { foundBp.add(s.item.slice(3)); stat.bps++; ok(BLUEPRINTS[s.item.slice(3)], `${x.b.id}: blueprint ${s.item} is real`); }
      else if (s.item.startsWith('key:') || s.item.startsWith('code:')) ok(true, '');
      else ok(ITEMS[s.item], `${x.b.id}: item ${s.item} exists`);
      if (WEAPONS[s.item] && WEAPONS[s.item].kind === 'gun') { stat.guns++; stat.gunsBy[x.use] = (stat.gunsBy[x.use] || 0) + 1; }
    }
    ok((bpPlan(seed).get(x.b.id) || []).every((bp) => all.some((s) => s.item === `bp:${bp}`)), `${x.b.id}: its blueprints are inside`);
    // оружие — только за замком (кроме витрины оружейного)
    if (x.use === 'station') ok(all.filter((s) => WEAPONS[s.item] && WEAPONS[s.item].kind === 'gun').every((s) => (s.unit === units[1].key)), `${x.b.id}: firearms of a station are in the armory wing`);
  }
  for (const bp of Object.keys(BLUEPRINTS)) ok(foundBp.has(bp), `seed ${seed}: blueprint ${bp} lies somewhere in the world`);
  ok(stat.guns >= 6, `seed ${seed}: ${stat.guns} firearms in the district`);
  console.log(`seed ${seed}: ${JSON.stringify(stat)}`);
}
console.log(failed ? `${failed} of ${checks} checks FAILED` : `all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
