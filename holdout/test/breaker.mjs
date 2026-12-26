// Разборочный станок (breaker.js): что он берёт и что отдаёт. Главное — им нельзя печатать материалы.
import { ITEMS, WEAPONS, AMMO } from '../js/items.js';
import { RECIPES } from '../js/craft.js';
import { breakdown, breakable, madeOf, isHeap, isGun, lot, fullLot } from '../js/breaker.js';
import { rollGun, plainGun } from '../js/guns.js';
import { PERKS } from '../js/perks.js';
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('  FAIL', m); } };
const press = Math.max(1, ...PERKS.maker.tiers.map((t) => t[2].press || 1));

for (const id of Object.keys(ITEMS)) {
  if (!breakable(id)) continue;
  const all = breakdown(id, { n: isHeap(id) ? 60 : 1 });
  ok(Object.keys(all).length, `${id}: gives something`);
  for (const [k, v] of Object.entries(all)) ok(ITEMS[k] && k !== id && Number.isInteger(v) && v > 0, `${id} → ${k} ${v}`);
}
// круг «сделал — разобрал» не в прибыль ни по одному материалу, и с навыком пресса, сколько ни ломай разом
for (const r of RECIPES) {
  if (!r.out || r.up || !breakable(r.out) || isGun(r.out)) continue;
  if (madeOf(r.out).cost !== r.cost) continue;      // второй рецепт той же вещи (firebomb2)
  for (const batches of isHeap(r.out) ? [1, 2, 3, 10, 40] : [1]) {
    const made = (r.at === 'press' ? Math.round(r.n * press) : r.n) * batches, out = breakdown(r.out, { n: made });
    for (const [k, v] of Object.entries(out)) ok(v <= r.cost[k] * batches, `${r.id} ×${batches}: ${v} ${k} back of ${r.cost[k] * batches}`);
    const spent = Object.values(r.cost).reduce((a, b) => a + b, 0) * batches, back = Object.values(out).reduce((a, b) => a + b, 0);
    if (Math.max(...Object.values(r.cost)) > 1) ok(back < spent, `${r.id} ×${batches}: ${back} back of ${spent}`);
  }
}
// дёшево починить и разобрать — тоже не в прибыль
for (const r of RECIPES) if (r.repair && madeOf(r.repair)) {
  const a = breakdown(r.repair, { cond: 0 }), b = breakdown(r.repair, { cond: 1 });
  const gain = Object.keys(b).reduce((s, k) => s + b[k] - (a[k] || 0), 0), cost = Object.values(r.cost).reduce((s, v) => s + v, 0);
  ok(Object.keys(b).every((k) => b[k] >= (a[k] || 0)), `${r.id}: a better thing gives no less`);
  for (const k of Object.keys(b)) if (['tungsten', 'hubsteel'].includes(k)) ok(b[k] - (a[k] || 0) <= (r.cost[k] || 0), `${r.id}: no free ${k}`);
  if (gain > cost) console.log(`  note ${r.id}: repair costs ${cost}, gives ${gain} more`);
}
// штучное: меньше партии — ничего, партия — хоть что-то; одной кучей не хуже, чем частями
for (const id of Object.keys(ITEMS)) if (breakable(id) && isHeap(id)) {
  const m = lot(id), z = (k) => Object.keys(breakdown(id, { n: k })).length;
  ok(m >= 1 && z(m) > 0 && (m === 1 || z(m - 1) === 0), `${id}: a lot is ${m}`);
  ok(Object.keys(madeOf(id).cost).every((k) => breakdown(id, { n: fullLot(id) })[k] > 0), `${id}: a full lot of ${fullLot(id)} gives every part`);
}
// стволы: детали, обвес, заряженное
const g = plainGun('pistol'); g.a = ['att_sil']; g.mag = 5; g.ch = true;
const o = breakdown('pistol', { g });
ok(o.gunparts >= 1 && o.att_sil === 1 && o[g.am] === 6 && o.iron === 2, `pistol: ${JSON.stringify(o)}`);
ok(breakdown('pistol', { g, parts: 1 }).gunparts === o.gunparts + 1, 'the perk adds a part');
ok(breakdown('rifle').gunparts >= 1, 'a gun with no instance');
for (let s = 0; s < 40; s++) for (const id of Object.keys(WEAPONS).filter(isGun)) { const x = rollGun(id, 'k', s, 0.3); ok(breakdown(id, { g: x }).gunparts > 0, `${id} ${s}`); }
for (const id of ['iron', 'wood', 'cloth', 'can', 'water', 'pills', 'powder', 'tungsten', 'nails']) ok(!breakable(id), `${id}: raw, not taken`);
for (const id of [...Object.keys(AMMO), 'crowbar', 'vest_plate', 'pack', 'machete', 'picks', 'sheet']) ok(breakable(id), `${id}: taken`);
console.log(`knife ${JSON.stringify(breakdown('knife'))}, heavy plates new ${JSON.stringify(breakdown('vest_heavy'))}, worn ${JSON.stringify(breakdown('vest_heavy', { cond: 0 }))}, 20 tungsten rounds ${JSON.stringify(breakdown('ammo76t', { n: 20 }))}`);
console.log(fails ? `${fails} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
