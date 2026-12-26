// Метро и охота: node test/metro.mjs
// План ветки на многих зёрнах; входы не режут домов и машин; по лестнице спускаются и поднимаются игрок и машина; из
// любой точки станции и тоннеля не выпасть; свет, ток, дрезина; следы в кругах, логова, насадки.
import { Solids, Body } from '../js/phys.js';
import { Nav } from '../js/nav.js';
import { Robots, ROBOTS } from '../js/robots.js';
import { makeWorld } from './world.mjs';
import { buildMetro } from '../js/metromesh.js';
import { buildSite } from '../js/citymesh.js';
import { metroPlan, metroBase, metroLight, metroSpawns, nearEntry, Metro, TF, PF, SL, SW, CAR, UNDER } from '../js/metro.js';
import { quarter, footprint, zoneOf, zoneAt, groundBase, inDistrict } from '../js/citygen.js';
import { huntPlan, BEASTS, HUNT, Hunt, awake } from '../js/hunt.js';
import { ATTACH, fits, plainGun, gunStats, magCap, clash } from '../js/guns.js';
import { ITEMS } from '../js/items.js';
import { LOOT } from '../js/loot.js';
import { CURB, QUARTER } from '../js/consts.js';
import { questOf } from '../js/journal.js';

let failed = 0, checks = 0;
const ok = (c, m) => { checks++; if (!c) { failed++; console.log('  FAIL', m); } };

// ---------------------------------------------------------------- план
let two = 0, all = 0;
for (let seed = 1; seed <= 40; seed++) {
  const P = metroPlan(seed);
  ok(P.stations.length === 5, `${seed}: five stations`);
  P.stations.forEach((S, i) => {
    all++; if (S.entries.length === 2) two++;
    ok(S.entries.length > 0, `${seed}: station ${i} has a way in`); ok(zoneOf(S.qz) === i && zoneAt(S.z) === i, `${seed}: station ${i} in its district`);
    for (const e of S.entries) for (const k of [P.k, P.k + 1]) for (const b of quarter(seed, k, S.qz).buildings) { const f = footprint(b); ok(!(f[0] < e.hole[1] && f[1] > e.hole[0] && f[2] < e.hole[3] && f[3] > e.hole[2]), `${seed}: hole of ${i} is not under a house`); }
  });
  const ps = [...P.pieces].sort((a, b) => a.z0 - b.z0);
  ok(Math.abs(ps[0].z0 - P.z0) < 1e-6 && Math.abs(ps.at(-1).z1 - P.z1) < 1e-6 && ps.every((p, i) => !i || Math.abs(p.z0 - ps[i - 1].z1) < 1e-6), `${seed}: the line has no gaps`);
}
console.log(`stations with two ways in: ${two} of ${all}`);
ok(two > all * 0.8, 'most stations have two ways in');

// ---------------------------------------------------------------- проём: в сетке двора и дальнего плана над ним пусто
for (const seed of [1, 2, 3, 4]) {
  const P = metroPlan(seed);
  for (const S of P.stations) for (const e of S.entries) {
    const h = e.hole, c = buildSite(seed, e.s > 0 ? P.k + 1 : P.k, S.qz), s = c.solids;
    let hit = 0;
    for (let i = 0; i < s.length; i += 6) if (s[i] < h[1] && s[i + 1] > h[0] && s[i + 4] < h[3] + 1.5 && s[i + 5] > h[2] - 1.5 && s[i + 2] < 2) hit++;
    ok(!hit, `${seed}: nothing of the yard stands on the stairs of station ${S.i} (${hit})`);
  }
}

// ---------------------------------------------------------------- ходить: сборка всей ветки
const load = (seed, env, keys = null) => {
  const P = metroPlan(seed), s = env.solids;
  for (const p of P.pieces) {
    if (keys && !keys.includes(p.key)) continue;
    const c = buildMetro(seed, p.key, {});
    s.addMany(c.key, c.solids);
    for (const r of c.ramps) s.add({ x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1, z0: r.z0, z1: r.z1, ramp: { ax: r.ax, ya: r.ya, yb: r.yb, th: r.th }, own: c.key });
  }
  s.ver++;
};
const walk = (b, x, z, n = 1200, v = 0.03) => { for (let i = 0; i < n; i++) { const dx = x - b.x, dz = z - b.z, d = Math.hypot(dx, dz); if (d < 0.08) return true; b.step(1 / 60, dx / d * Math.min(v, d), dz / d * Math.min(v, d)); } return Math.hypot(x - b.x, z - b.z) < 0.4; };
for (const seed of [1, 2, 5]) {
  const P = metroPlan(seed), env = makeWorld(seed, [[P.k, P.stations[0].qz], [P.k + 1, P.stations[0].qz]], { frames: false }); load(seed, env);
  for (const S of P.stations) for (const e of S.entries) {
    const b = new Body(env.solids); b.place(e.top.x, CURB, e.top.z);
    const zb = S.z + e.d * (SL - 1.2);
    ok(walk(b, e.top.x, zb) && Math.abs(b.y - PF) < 0.05, `${seed}: down the stairs of ${S.i} (${b.x.toFixed(1)} ${b.y.toFixed(2)} ${b.z.toFixed(1)})`);
    ok(walk(b, e.top.x, e.top.z) && Math.abs(b.y - CURB) < 0.05, `${seed}: and back up (${b.y.toFixed(2)} ${b.z.toFixed(1)})`);
  }
  // по всей ветке, по пути дрезины; потом вбок на платформу
  const b = new Body(env.solids); b.place(P.x + CAR.x, TF, P.stations[0].z);
  ok(walk(b, P.x + CAR.x, P.stations[4].z, 30000, 0.12) && Math.abs(b.y - TF) < 0.05, `${seed}: the car track is clear to the last station (${b.z.toFixed(0)} of ${P.stations[4].z})`);
  ok(walk(b, P.x - 5.4, P.stations[4].z) && Math.abs(b.y - PF) < 0.05, `${seed}: up onto the platform`);
  // во все стороны из каждого куска: наружу не выйти
  for (const p of P.pieces) for (let a = 0; a < 12; a++) {
    b.place(P.x - 1.6, TF, (p.z0 + p.z1) / 2 + (p.end ? -p.end * 3 : 0));
    for (let i = 0; i < 260; i++) b.step(1 / 60, Math.cos(a * 0.524) * 0.08, Math.sin(a * 0.524) * 0.08);
    ok(Math.abs(b.x - P.x) < SW + 0.2 + 3.7 && b.y >= TF - 0.05 && b.z > P.z0 - 0.1 && b.z < P.z1 + 0.1, `${seed}: ${p.key} holds the player (${b.x - P.x | 0} ${b.y.toFixed(1)})`);
  }
  // сквозь улицу не видно
  const S = P.stations[1]; ok(env.solids.ray(P.x, PF + 1.5, S.z, 0, 1, 0, 20, true) < 3, `${seed}: the ceiling stops a shot`);
  ok(env.solids.base(P.x, S.z, 0) === groundBase(P.x, S.z) && env.solids.base(P.x, S.z, -5) === TF, `${seed}: street above, track below`);
}

// ---------------------------------------------------------------- машины: слышат, почти не видят, поднимаются по лестнице
{
  const seed = 1, P = metroPlan(seed), S = P.stations[0], env = makeWorld(seed, [[P.k, S.qz], [P.k + 1, S.qz]], { frames: false }), e = S.entries[0], p = env.player;
  load(seed, env); env.nav = new Nav(env.solids); env.lightAt = (x, y, z) => (y < UNDER ? metroLight(P, [], x, y, z) : 1);
  const R = new Robots(env, seed, {}); R.squads.length = 0;
  const one = (x, y, z, yaw) => { R.list.length = 0; const r = R.make('listener0', 'L', x, y, z, yaw); R.list.push(r); return r; };
  const run = (t, f) => { for (let i = 0; i < t * 60; i++) { if (f) f(i / 60); R.update(1 / 60); } };
  p.x = P.x - 5.4; p.z = S.z; p.y = PF; p.speed = 0; p.eye = 1.1;
  let r = one(P.x - 5.4, PF, S.z + 10, 0); run(6); ok(r.state !== 'alert', `a quiet, dark player ten metres away goes unseen (${r.state})`);
  p.lamp = true; r = one(P.x - 5.4, PF, S.z + 10, 0); run(6); ok(r.state === 'alert', `with a lamp it sees them (${r.state})`); p.lamp = false;
  r = one(P.x - 5.4, PF, S.z + 14, Math.PI); run(3, (t) => { if (Math.abs(t % 0.5) < 0.01) R.noise(p.x, p.y, p.z, 13, 'step'); }); ok(r.state !== 'idle', `it hears running (${r.state})`);
  p.dead = false; r = one(P.x - 5.4, PF, S.z + 10, Math.PI); r.y = CURB; r.x = e.top.x - e.s * 5; r.z = S.z; run(2, () => R.noise(p.x, p.y, p.z, 13, 'step')); ok(r.state === 'idle', `nothing on the street hears the metro (${r.state})`);
  // погоня вверх по лестнице
  r = one(e.foot.x, PF, S.z + e.d * (SL - 4), 0); p.x = e.top.x; p.z = e.top.z + e.d * 1.5; p.y = CURB; p.eye = 1.6;
  let top = -9; run(30, () => { r.state = 'suspect'; r.stateT = 2; r.hurry = true; r.target = { x: p.x, y: p.y, z: p.z }; r.stuck = Math.min(r.stuck, 1); top = Math.max(top, r.y); });
  ok(top > -0.3, `a machine climbs the stairs (${top.toFixed(2)})`);
  for (const q of P.pieces) for (const m of metroSpawns(seed, q.key)) { ok(ROBOTS[m.kind] && env.solids.fits(m.x, m.y + 0.02, m.z, 0.24, 0.6), `${m.id}: ${m.kind} has room`); ok(m.kind === `listener${zoneAt(m.z)}`, `${m.id}: of its district`); }
}

// ---------------------------------------------------------------- ток и дрезина
{
  const seed = 1, solids = new Solids(); solids.base = metroBase(seed);
  const say = [], noop = () => {}, sfx = new Proxy({}, { get: () => noop }), unlocked = [];
  const g = { seed, save: {}, body: { x: 0, y: PF, z: 0 }, city: { solids, unlock: (q) => unlocked.push(q.lock), chunks: new Map(), rebuildMetro: noop }, hud: { toast: (t) => say.push(t) }, sfx, ui: {}, noise: noop, robots: { list: [], damage: noop, knock: noop } };
  const M = new Metro(g), P = M.P, b = g.body;
  b.x = P.x + CAR.x; b.z = P.stations[0].z; b.y = CAR.top; M.slow();
  const car = () => M.levers().find((l) => l.k === 'car' && l.d === -1), br = () => M.levers().find((l) => l.k === 'breaker');
  M.use(car()); ok(!M.v, 'no power — no ride'); M.use(br()); ok(M.on(0) && unlocked[0] === 'metro:S0', 'the breaker gives power and opens the room');
  M.use(car()); ok(!M.v && /No power at/.test(say.at(-1)), 'the next station needs power too');
  M.s.on.push(1); M.use(car()); ok(M.v < 0, 'off to the north');
  let t = 0; while (M.goal && t < 90) { b.z += M.drag(1 / 60); M.step(1 / 60); t += 1 / 60; }
  ok(Math.abs(M.z - P.stations[1].z) < 0.1 && Math.abs(b.z - M.z) < 0.6 && M.s.car === 1, `the car brings its rider (${t.toFixed(0)} s, ${Math.abs(b.z - M.z).toFixed(2)} m off)`);
  ok(t < 45, 'and quickly'); console.log(`one hop: ${Math.abs(P.stations[0].z - P.stations[1].z)} m in ${t.toFixed(0)} s`);
  {
    // во вкладке QUEST: пока есть станции без тока — ведёт к ближайшему входу, под землёй — к рубильнику
    const G = { ...g, metro: M, people: { folk: {} } }, y = b.y;
    b.y = CURB; let q = questOf(G, 'metro'); ok(q.steps.filter((s) => s.done).length === 2 && q.state === 'on' && Math.abs(q.at.y - CURB) < 0.01, 'the quest leads to an entrance');
    b.y = PF; q = questOf(G, 'metro'); ok(q.at.y < UNDER, 'and below, to a breaker'); const was = M.s.on; M.s.on = [0, 1, 2, 3, 4]; q = questOf(G, 'metro'); ok(q.state === 'done' && !q.at, 'five breakers end it'); M.s.on = was; b.y = y;
    G.save = { hunt: { 1: { f: 1, st: 'on', hp: 0, mv: 0 } } }; G.hunt = new Hunt(G); q = questOf(G, 'hunt:1'); ok(q.title === BEASTS[1].name && q.at && /1\/3/.test(q.steps[0].t), 'a hunt is a quest');
  }
  ok(metroLight(P, [0], P.x, PF, P.stations[0].z) > 0.4 && metroLight(P, [], P.x, PF, P.stations[0].z) < 0.06, 'power means light');
  ok(M.way(1).S.i === 0 && nearEntry(P, P.stations[2].entries[0].top.x, P.stations[2].z).S.i === 2, 'levers and entries agree');
}

// ---------------------------------------------------------------- охота
for (let seed = 1; seed <= 25; seed++) for (let z = 0; z < 5; z++) for (const mv of z === 4 ? [0, 1, 2] : [0]) {
  const H = huntPlan(seed, z, mv), L = H.lair, t = `${seed}/${z}/${mv}`;
  ok(inDistrict(L.qx, L.qz) && zoneOf(L.qz) === z, `${t}: lair in the district`);
  H.rings.forEach((c, i) => ok(Math.hypot(L.x - c.x, L.z - c.z) < c.r, `${t}: ring ${i} holds the lair`));
  H.clues.forEach((c, i) => { ok(Math.hypot(c.x - H.rings[i].x, c.z - H.rings[i].z) < H.rings[i].r + 12, `${t}: trace ${i} is in its circle (${Math.hypot(c.x - H.rings[i].x, c.z - H.rings[i].z) | 0} of ${H.rings[i].r})`); ok(zoneAt(c.z) === z, `${t}: trace ${i} is in the district`); });
}
for (const seed of [1, 2, 3]) for (let z = 0; z < 5; z++) {
  const L = huntPlan(seed, z).lair, d = ROBOTS[`hunt${z}`], env = makeWorld(seed, [[L.qx, L.qz]], { frames: false });
  ok(env.solids.fits(L.x, env.solids.ground(L.x, L.y + 0.2, L.z, 0.2) + 0.01, L.z, d.r, Math.min(2.2, d.h * d.scale)), `${seed}/${z}: ${d.name} has room at its lair${L.garage ? ' (garage)' : ''}`);
}
{
  // вся охота без сетки: следы → логово → бой → награда
  const seed = 1, noop = () => {}, sfx = new Proxy({}, { get: () => noop }), drops = [], solids = new Solids(); solids.base = metroBase(seed);
  const env = { solids, base: solids.base, player: { x: 0, y: 0, z: 0, eye: 1.6 }, bushes: () => [], lightAt: () => 1, event: noop, drop: noop, hurt: noop }, R = new Robots(env, seed, {});
  R.squads.length = 0; R.list.length = 0;
  const g = { seed, save: { robots: {} }, body: { x: 0, y: CURB, z: 0 }, needs: { day: 1, hour: 12 }, deadT: 0, robots: R, player: env.player, ui: {}, sfx, hud: { toast: noop }, smoke: noop, city: { solids, sites: new Map(), drop: (id) => drops.push(id) } }, H = new Hunt(g);
  H.slow(); ok(!H.s[0], 'nothing on the first day'); g.needs.day = 2;
  for (let z = 0; z < 5; z++) {
    const go = (p) => { g.body.x = p.x; g.body.z = p.z; g.body.y = CURB; H.slow(); };
    go({ x: 0, z: huntPlan(seed, z).lair.qz * QUARTER + 47 }); ok(H.s[z], `hunt ${z} begins`);
    for (let i = 0; i < 3; i++) go(huntPlan(seed, z).clues[i]);
    ok(H.s[z].f === 3, `three traces of ${BEASTS[z].name}`);
    g.needs.hour = 23;
    for (let k = 0; k < 4 && H.s[z].st === 'on'; k++) {
      const L = H.plan(z).lair; g.city.sites.set(`${L.qx}_${L.qz}`, { st: 'ready' }); go({ x: L.x + 20, z: L.z });
      const r = H.beast(z); ok(r && r.hunt === z, `${BEASTS[z].name} is at its lair (${k})`); if (!r) break;
      if (r.wait) { env.player.x = g.body.x = L.x + 6; g.body.z = L.z; H.step(0.1); ok(!r.wait && r.state === 'alert', `${BEASTS[z].name} springs its ambush`); }
      R.alert(r, true); H.step(0.1);
      if (BEASTS[z].habit === 'brood') ok(R.list.filter((o) => o.kind === 'tick').length >= 3, 'the brood comes out');
      if (BEASTS[z].habit === 'runner' && k < 2) { r.hp = r.max * (HUNT.flee[k] - 0.05); H.step(0.1); ok(H.s[z].mv === k + 1 && !H.beast(z), `it flees (${k + 1})`); continue; }
      R.kill(r, false, 'shot'); H.killed(r);
    }
    ok(H.s[z].st === 'done' && drops.includes(BEASTS[z].att), `${BEASTS[z].name}: down, ${BEASTS[z].att} dropped`);
  }
  ok(!awake(0, 12) && awake(0, 23) && awake(0, 3) && awake(3, 12), 'night habits');
}
for (const B of BEASTS) { ok(ITEMS[B.att] && ATTACH[B.att] && ATTACH[B.att].only, `${B.att} exists`); ok(fits(B.att, 'pistol') && !fits(B.att, 'launcher'), `${B.att} fits a pistol`); }
{ const q = plainGun('pistol', 0), s = gunStats(q), w = (a) => gunStats({ ...q, a: [a] });
  ok(w('att_owl').spread < s.spread * 0.4 && w('att_hush').noise < s.noise * 0.2 && w('att_coil').dmg > s.dmg * 1.2 && w('att_zero').pen === s.pen + 1 && magCap({ ...q, a: ['att_drum'] }) === magCap(q) * 2, 'each does what it says');
  ok(clash({ ...q, a: ['att_scope'] }, 'att_owl') === 'att_scope' && !clash({ ...q, a: ['att_scope'] }, 'att_coil'), 'one attachment to a seat'); }
for (const k of ['metro', ...[0, 1, 2, 3, 4].map((i) => `metro${i}`)]) ok(LOOT[k], `loot ${k}`);

console.log(failed ? `FAILED ${failed} of ${checks}` : `ok — ${checks} checks`);
process.exit(failed ? 1 : 0);
