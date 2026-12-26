// Сброшенный груз (js/drops.js): место, добыча и охрана. node test/drops.mjs
import { DROP, dropSite, dropLoot, dropGuards, dropSpot, guardSpot } from '../js/drops.js';
import { quarter, footprint, inDistrict } from '../js/citygen.js';
import { ITEMS } from '../js/items.js';
import { ROBOTS } from '../js/robots.js';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log(`  FAIL ${m}`); } };

for (const seed of [1, 2, 7, 12345]) {
  for (let k = 1; k <= 12; k++) {
    const s = dropSite(seed, k, { qx: 0, qz: 0 }), again = dropSite(seed, k, { qx: 0, qz: 0 });
    ok(!!s, `seed ${seed} drop ${k}: a site is found`);
    if (!s) continue;
    ok(JSON.stringify(s) === JSON.stringify(again), `seed ${seed} drop ${k}: the site is the same every time`);
    ok(inDistrict(s.qx, s.qz) && !(s.qx === 0 && s.qz === 0), `seed ${seed} drop ${k}: quarter ${s.qx},${s.qz} is in the district and not the start`);
    if (k <= 2) ok(Math.abs(s.qx) + Math.abs(s.qz) === 1, `seed ${seed} drop ${k}: next door, ${s.qx},${s.qz}`);
    const q = quarter(seed, s.qx, s.qz), loot = dropLoot(k), guards = dropGuards(k);
    const pts = [s, ...loot.map((_, i) => dropSpot(s, i, loot.length)), ...guards.map((_, i) => guardSpot(s, i, guards.length))];
    for (const p of pts) ok(!q.buildings.some((b) => { const f = footprint(b, 0.3); return p.x > f[0] && p.x < f[1] && p.z > f[2] && p.z < f[3]; }), `seed ${seed} drop ${k}: nothing lands inside a house`);
    for (const [id, c] of loot) ok(ITEMS[id] && c > 0, `drop ${k}: ${id} ×${c} is a thing`);
    for (const g of guards) ok(ROBOTS[g] && !ROBOTS[g].fly, `drop ${k}: guard ${g} walks`);
    ok(loot.find((x) => x[0] === 'wood')[1] >= 8 && loot.find((x) => x[0] === 'nails')[1] >= 16, `drop ${k}: enough boards and nails for a shield or two`);
    for (const p of pts.slice(1)) ok(Math.hypot(p.x - s.x, p.z - s.z) < 8, `drop ${k}: loot and guards stay by the wreck`);
  }
}
ok(dropGuards(6).length > dropGuards(1).length, 'later drops are guarded harder');
ok(DROP.reach > 1, 'the wreck is reached by walking up to it');
console.log(bad ? `${bad} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(bad ? 1 : 0);
