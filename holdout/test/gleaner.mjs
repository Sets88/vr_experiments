// Сборщик (js/gleaner.js, robots.gleanStep): круг, тайник, добыча, бегство, слежка. node holdout/test/gleaner.mjs
import { gleanPlan, denLoot, tripLoot, GL } from '../js/gleaner.js';
import { Robots, ROBOTS } from '../js/robots.js';
import { quarter, footprint, inDistrict, zoneOf } from '../js/citygen.js';
import { QUARTER } from '../js/consts.js';
import { ITEMS } from '../js/items.js';
import { makeWorld } from './world.mjs';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; if (bad < 30) console.log(`  FAIL ${m}`); } };
const starts = [[0, 0], [1, -4], [0, -6], [-1, -9], [2, -12]];
let made = 0, tries = 0, len = 0, slowest = 0;
for (const seed of [1, 2, 7, 12345]) for (const [px, pz] of starts) for (let k = 1; k <= 4; k++) {
  const zone = Math.min(3, zoneOf(pz)), t0 = performance.now(), p = gleanPlan(seed, zone, k, px, pz), ms = performance.now() - t0, tag = `seed ${seed} zone ${zone} n ${k}`;
  tries++; if (made > 3) slowest = Math.max(slowest, ms);
  if (!p) continue;
  made++; len += p.total;
  if (k === 1) ok(JSON.stringify(p) === JSON.stringify(gleanPlan(seed, zone, k, px, pz)), `${tag}: the same plan every time`);
  ok(zoneOf(p.den.qz) === zone && inDistrict(p.den.qx, p.den.qz) && !(p.den.qx === 0 && p.den.qz === 0), `${tag}: the hoard is in its district, not in the first yard`);
  ok(Math.max(Math.abs(p.qx - px), Math.abs(p.qz - pz)) <= 3 && !(p.qx === px && p.qz === pz), `${tag}: it works near you, not on your head`);
  ok(p.stops.length >= 3 && p.stops.filter((s) => s.den).length === 1 && p.stops.every((s) => s.s >= 0 && s.s < p.total), `${tag}: stops`);
  ok(p.total > 80 && p.total < 700, `${tag}: a round of ${Math.round(p.total)} m`);
  ok(!!p.guard === zone > 0, `${tag}: guarded beyond the avenue`);
  // круг не идёт сквозь дома и гаражи
  const near = [];
  for (let x = p.qx - 2; x <= p.qx + 2; x++) for (let z = p.qz - 2; z <= p.qz + 2; z++) { const q = quarter(seed, x, z); near.push(...q.buildings.map((b) => footprint(b, 0.2)), ...q.garages.map((g) => [g.x0 - 0.2, g.x1 + 0.2, g.z0 - 0.2, g.z1 + 0.2])); }
  let hit = 0;
  p.route.forEach((a, i) => { const b = p.route[(i + 1) % p.route.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s < l; s += 0.4) { const x = a[0] + (b[0] - a[0]) * s / l, z = a[1] + (b[1] - a[1]) * s / l; if (near.some((r) => x > r[0] && x < r[1] && z > r[2] && z < r[3])) hit++; } });
  ok(!hit, `${tag}: the round never crosses a wall (${hit})`);
  ok(!near.some((r) => p.den.x > r[0] - 1 && p.den.x < r[1] + 1 && p.den.z > r[2] - 1 && p.den.z < r[3] + 1), `${tag}: room around the hoard`);
}
ok(made / tries > 0.95, `a round is found nearly always (${made} of ${tries})`);
ok(slowest < 250, `and quickly (${slowest.toFixed(0)} ms at worst)`);
for (let zone = 0; zone < 4; zone++) for (let k = 1; k < 30; k++) {
  const a = denLoot(1, zone, k, GL.trips[0]), b = denLoot(1, zone, k, GL.trips[1]), sum = (l) => l.reduce((s, x) => s + x[1], 0);
  ok([...a, ...b, ...tripLoot(1, zone, k, 77)].every(([id, c]) => ITEMS[id] && c > 0), 'loot exists');
  ok(sum(b) > sum(a) && a.length >= 4 && b.length <= 16, `zone ${zone}: the hoard grows (${a.length} → ${b.length} kinds)`);
}

// --- ход на настоящих кварталах
const seed = 1, plan = gleanPlan(seed, 0, 1, 0, 0), qs = [[plan.qx, plan.qz], [plan.den.qx, plan.den.qz]], env = makeWorld(seed, qs, { frames: false }), p = env.player, log = [];
env.event = (k, r, d) => { if (k === 'glean') log.push(d); };
const spawn = (s = 0) => {
  const R = new Robots(env, seed, {}); R.list.length = 0; R.squads.length = 0; log.length = 0;
  p.x = 5000; p.z = 5000; p.y = 0; p.eye = 1.62; p.speed = 0; p.dead = false; p.lamp = false;
  const sq = R.addSquad({ id: 'gl0_1', route: plan.route, n: 1, s, kind: 'gleaner0', glean: { stops: plan.stops, i: 0 } });
  return { R, sq, r: sq.members[0] };
};
const run = (w, sec, f) => { for (let t = 0; t < sec; t += 1 / 30) { if (f && f(t) === false) return t; w.R.update(1 / 30); } return sec; };
{
  const w = spawn(1), round = plan.total / ROBOTS.gleaner0.slow + GL.den + GL.door * (plan.stops.length - 1);
  let far = 0, px = w.r.x, pz = w.r.z;
  run(w, round * 2 + 10, () => { far = Math.max(far, Math.hypot(w.r.x - px, w.r.z - pz)); px = w.r.x; pz = w.r.z; });
  ok(log.filter((x) => x === 'load').length === 2, `two rounds bring two loads (${log})`);
  ok(far < 0.2, `it never jumps (${far.toFixed(2)} m a step)`);
}
{ // выстрел — бежит и пропадает
  const w = spawn(60); p.x = w.r.x + 25; p.z = w.r.z; p.y = env.base(p.x, p.z);
  run(w, 0.5); w.R.noise(p.x, p.y, p.z, 48, 'shot'); run(w, 0.3);
  ok(w.r.state === 'alert' && log[0] === 'spook', 'a shot makes it bolt');
  p.x = 5000; run(w, 3);
  ok(log.includes('away'), 'out of sight it is gone');
}
{ // удар исподтишка и ружьё
  const w = spawn(60); p.x = w.r.x + 1; p.z = w.r.z;
  w.R.damage(w.r, 10, { melee: true, x: p.x, z: p.z });
  ok(w.r.state === 'alert' && !w.r.dead, 'a light blow startles it');
  w.R.damage(w.r, 200, { melee: true }); ok(w.r.dead, 'a heavy one breaks it');
}
{ // в упор на виду — замечает; держась в 24 м позади — провожает до тайника
  const w = spawn(40); const t = run(w, 30, () => { const f = [-Math.sin(w.r.yaw), -Math.cos(w.r.yaw)]; p.x = w.r.x + f[0] * 6; p.z = w.r.z + f[1] * 6; p.y = env.base(p.x, p.z); p.speed = 3; return w.r.state !== 'alert'; });
  ok(t < 6, `six metres in front of it you are seen (${t.toFixed(1)} s)`);
  let done = 0;
  for (const s0 of [20, 60, 100]) { const v = spawn(s0), trail = []; let go = false; run(v, 320, () => { trail.push([v.r.x, v.r.z]); const i = trail.findIndex((a) => Math.hypot(a[0] - v.r.x, a[1] - v.r.z) < 24), q = i > 0 || go ? trail[Math.max(0, i)] : [5000, 5000]; if (i > 0) { go = true; trail.splice(0, i); } p.x = q[0]; p.z = q[1]; p.y = env.base(p.x, p.z); p.speed = 1.5; p.eye = 1.1; return v.r.state !== 'alert' && !log.includes('load'); }); if (log.includes('load')) done++; else console.log('   trail', s0, v.r.state, v.r.meter.toFixed(2), Math.round(v.sq.s), Math.round(plan.total), log.join(), Math.hypot(p.x - v.r.x, p.z - v.r.z).toFixed(1)); }
  ok(done >= 2, `trailing it crouched from 24 m leads to the hoard (${done} of 3)`);
}
{ // дождь и туман доходят до машин
  const w = spawn(60); let heard = 0; const R = w.R; env.hush = () => 0.5; R.noise(0, 0, 0, 20); heard = R.heardNow[0].r; delete env.hush; ok(heard === 10, 'rain shortens a noise');
}
console.log(`${made} rounds, ${Math.round(len / made)} m on average, plan ${slowest.toFixed(0)} ms at worst`);
console.log(bad ? `${bad} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(bad ? 1 : 0);
