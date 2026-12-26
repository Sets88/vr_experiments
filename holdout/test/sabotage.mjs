// Диверсии (стадия 8, 8г). Запуск из корня: node holdout/test/sabotage.mjs
//
// Места узлов связи и складов; чем их берут; подмога не приходит; лишние патрули на сутки; починка; ослабленный
// конвой; сохранение посреди всего этого; к постройке можно подойти.
import { makeWorld } from './world.mjs';
import { Robots, ROBOTS, RCFG, bossSpot } from '../js/robots.js';
import { Sapper, BOMBS } from '../js/sapper.js';
import { Sabotage, SAB, SITES, sabSites, siteGuard } from '../js/sabotage.js';
import { convoyKinds, convoySquad } from '../js/convoy.js';
import { quarter, footprint, zoneOf, isNode, inDistrict } from '../js/citygen.js';
import { ITEMS, AMMO } from '../js/items.js';
import { havens } from '../js/npc.js';

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; if (fails < 40) console.log('  FAIL', m); } };

// --- места
for (const S of Object.values(SITES)) { for (const [id] of S.loot) ok(ITEMS[id], `loot ${id}`); for (let z = 1; z <= 4; z++) ok(S.guards[z].every((k) => ROBOTS[k]) && S.guards[z].some((k) => ROBOTS[k].armor === z), `${S.name} ${z}: guards of the district`); }
for (const seed of [1, 2, 7, 3, 4, 5, 11, 19, 42, 77, 100, 256]) {
  const all = sabSites(seed), homes = new Set([...havens(seed).values()].map((h) => `${h.qx}_${h.qz}`));
  ok(all.length === 8 && new Set(all.map((s) => `${s.qx}_${s.qz}`)).size === 8, `${seed}: a node and a depot in each machine district, each in its own block (${all.length})`);
  ok(sabSites(seed) === all, 'cached');
  for (const s of all) {
    const q = quarter(seed, s.qx, s.qz), R = SITES[s.kind].R, boss = s.zone > 1 ? bossSpot(seed, s.zone) : null;
    ok(inDistrict(s.qx, s.qz) && zoneOf(s.qz) === s.zone && !isNode(s.qx, s.qz), `${seed} ${s.id}: in its district`);
    ok(!homes.has(`${s.qx}_${s.qz}`) && !(boss && boss.qx === s.qx && boss.qz === s.qz), `${seed} ${s.id}: not by a survivor or a director`);
    const k = SITES[s.kind].guards[s.zone].length;
    for (const p of [{ x: s.x, z: s.z }, ...s.parts, ...Array.from({ length: k }, (_, i) => siteGuard(s, i, k))]) ok(!q.buildings.some((b) => { const f = footprint(b, 0.6); return p.x > f[0] && p.x < f[1] && p.z > f[2] && p.z < f[3]; }), `${seed} ${s.id}: in the open`);
    ok(!q.trees.some((t) => t.kind === 'tree' && Math.hypot(t.x - s.x, t.z - s.z) < R), `${seed} ${s.id}: no tree through it`);
    ok(Math.abs(s.x - q.cx) < 42 && Math.abs(s.z - q.cz) < 42, `${seed} ${s.id}: inside the block`);
  }
}

// --- мир: район 1, узел и склад
const seed = 1, sites = sabSites(seed), C1 = sites.find((s) => s.id === 'c1'), M1 = sites.find((s) => s.id === 'm1');
const env = makeWorld(seed, [[C1.qx, C1.qz], [M1.qx, M1.qz]], { frames: false }), p = env.player;
let log = [], time = 100, quiet = false;
const make = (s = {}) => {
  const R = new Robots(env, seed, {}); R.list.length = 0; R.squads.length = 0; R.quiet = quiet;
  const B = new Sabotage({ now: () => time, quiet: () => quiet, robots: R, player: p, event: (k, S, d) => log.push([k, S.id, d]) }, s, seed);
  env.cut = (z) => B.cut(z);
  const P = new Sapper({ robots: R, solids: env.solids, base: env.base, player: p, hurt() {}, event: (k, t, d) => { if (k === 'boom') B.blast(d.x, d.y, d.z, d.r, d.dmg); }, breach() {} }, []);
  return { R, B, P, s };
};
const far = () => { p.x = 0; p.z = 0; p.y = env.base(0, 0); p.dead = false; };
const charge = (w, x, z) => { w.P.add('charge', { x, y: env.base(x, z), z, nx: 0, ny: 1, nz: 0 }); };
const boom = (w) => { w.P.detonate(); for (let i = 0; i < 60; i++) w.P.step(1 / 60); };
const near = (s) => { p.x = s.x + 30; p.z = s.z; };

// --- чем берут
{
  const w = make(); near(C1); log = [];
  charge(w, C1.x + 1, C1.z); boom(w);
  ok(w.B.down('c1') && log.filter((e) => e[0] === 'down').length === 1, 'one charge next to the box takes the comm node');
  const w2 = make(); charge(w2, C1.x + 4.2, C1.z); boom(w2); ok(!w2.B.down('c1'), 'four metres away it does not');
  const w3 = make(), g = AMMO.gren.blast; w3.B.blast(C1.x + 0.6, C1.y + 0.8, C1.z, g.r, g.dmg); ok(!w3.B.down('c1') && log.at(-1)[0] === 'hit', 'one grenade cracks it');
  w3.B.blast(C1.x + 0.6, C1.y + 0.8, C1.z, g.r, g.dmg); ok(w3.B.down('c1'), 'two finish it');
  near(M1);
  const w4 = make(), [a, b, c] = M1.parts, mid = (u, v) => [(u.x + v.x) / 2, (u.z + v.z) / 2];
  charge(w4, ...mid(a, b)); boom(w4);
  ok(!w4.B.down('m1') && w4.B.of('m1').hp.filter((h) => h > 0).length === 1, `a charge between two posts takes both (${w4.B.of('m1').hp})`);
  charge(w4, ...mid(b, c)); boom(w4); ok(w4.B.down('m1') && w4.s.weak, 'the second charge finishes the depot');
  const w5 = make(); charge(w5, b.x, b.z); boom(w5); ok(!w5.B.down('m1'), 'one charge never takes a depot');
}

// --- подмога
{
  const w = make(); far(); near(C1);
  ok(!!w.R.backup(C1.x, C1.z), 'with the node up, backup comes');
  w.B.blast(C1.x, C1.y + 0.8, C1.z, 4.5, 160);
  ok(w.B.cut(1) && !w.B.cut(2) && w.R.backup(C1.x, C1.z) === null, 'with the node down, nobody comes');
  ok(!!w.R.backup(M1.x, 0 - 48), 'the next district still answers');
  // ведущий патруля зовёт — и никто не отвечает
  const call = (cut) => {
    const v = make(); if (cut) v.B.blast(C1.x, C1.y + 0.8, C1.z, 4.5, 160);
    env.log.length = 0; p.x = C1.x; p.z = C1.z + 200; p.hp = 1e9; const N0 = v.R.backupN;
    const sq = v.R.addSquad(convoySquad(seed, 30, 1, { at: 200 }), true), r = sq.members[4]; v.R.damage(r, 999, { pen: 5, x: r.x, z: r.z + 1 });
    for (let i = 0; i < 60 * 12; i++) v.R.update(1 / 60);
    return { n: v.R.backupN - N0, ev: env.log.map((e) => e[0]).filter((k) => k === 'cut' || k === 'backup') };
  };
  const a = call(false), b = call(true);
  ok(a.n >= 1 && a.ev.join() === 'backup', `a stopped convoy gets backup (${a.n}, ${a.ev})`);
  ok(b.n === 0 && b.ev.join() === 'cut', `without the node it calls in vain (${b.n}, ${b.ev})`);
}

// --- ответ, починка, сохранение
{
  time = 100; far(); let w = make({}); log = [];
  near(C1); w.B.blast(C1.x, C1.y + 0.8, C1.z, 4.5, 160); w.B.step();
  const mine = (q) => q.R.squads.filter((x) => x.resp), live = (q) => mine(q).reduce((k, x) => k + x.members.filter((r) => !r.dead).length, 0);
  ok(mine(w).length === SAB.squads && mine(w).every((x) => x.members.every((r) => r.kind === RCFG.zones[1].patrol)), `the district sends ${SAB.squads} more patrols`);
  ok(mine(w).every((x) => Math.hypot(x.members[0].x - p.x, x.members[0].z - p.z) > SAB.away), 'out of sight');
  const all = live(w);
  for (let i = 0; i < 5; i++) w.B.step(); ok(live(w) === all, 'once');
  const v = mine(w)[0].members[1]; v.dead = true; w.B.killed(v);
  // загрузка
  w = make(JSON.parse(JSON.stringify(w.s))); w.B.step();
  ok(live(w) === all - 1 && w.B.cut(1), 'after loading: the same patrols without the dead, the node still down');
  // вторая диверсия в том же районе не удваивает отряды, а продлевает
  time = 110; w.B.blast(...[M1.parts[0], M1.parts[0]].slice(0, 1).flatMap((q) => [q.x, q.y, q.z]), 20, 400); w.B.step();
  ok(w.B.down('m1') && live(w) === all - 1 && w.s.resp[1].until === 110 + SAB.boost, 'a second blast makes them stay longer, not more');
  time = 110 + SAB.boost + 1; p.x = mine(w)[0].members[0].x; p.z = mine(w)[0].members[0].z; w.B.step();
  ok(mine(w).some((x) => x.members.length), 'a day later: not before your eyes');
  p.x = 0; p.z = 300; w.B.step(); w.R.update(1 / 60); w.B.step(); ok(!live(w) && !w.s.resp[1], 'then they are gone');
  // починка узла
  time = 100 + SAB.down + 1; near(C1); w.B.step(); ok(w.B.cut(1), 'nobody repairs it while you watch');
  far(); w.B.step(); ok(!w.B.cut(1) && w.B.of('c1').n === 1 && w.B.of('c1').hp[0] === SAB.hp, 'repaired in two days, with a new guard');
  // склад: до ослабленного конвоя
  time = 400; w.B.step(); ok(w.B.down('m1') && w.s.weak, 'the depot lies until the next convoy');
  ok(w.B.convoyOut() === true && !w.s.weak && w.B.convoyOut() === false, 'one convoy goes out weak, not two');
  w.B.step(); ok(w.B.down('m1'), 'the same day it still lies'); time = 432; w.B.step(); ok(!w.B.down('m1'), 'the next day it works again');
  // после развязки
  quiet = true; const e = make({}); far(); e.B.blast(C1.x, C1.y + 0.8, C1.z, 4.5, 160); e.B.step(); ok(e.B.down('c1') && !Object.keys(e.s.resp).length && !e.R.squads.length, 'after the Node nobody answers'); time += 500; e.B.step(); ok(e.B.down('c1'), 'and nobody repairs'); quiet = false;
}

// --- ослабленный конвой
for (let z = 1; z <= 4; z++) for (const [day, stray] of [[30, false], [30, true], [4, false]]) {
  const full = convoyKinds(z, day, stray), half = convoyKinds(z, day, stray, true);
  ok(half.length === Math.ceil(full.length / 2) && half[0] === full[0] && half.filter((k) => k.startsWith('hauler')).length === 1, `zone ${z} day ${day}${stray ? ' stray' : ''}: ${full.length} → ${half.length}, leader and one hauler stay`);
}

console.log(fails ? `${fails} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
