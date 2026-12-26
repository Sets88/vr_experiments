// Конвои (стадия 8, 8б). Запуск из корня: node holdout/test/convoy.mjs
//
// Состав, строй и путь колонны; остановка: охрана кругом, вызов подмоги; тягач: гусеница и груз; колонна уходит из
// города, продолжает путь после загрузки; подмога доходит до места. Боты: с одной винтовкой против колонны — почти
// всегда гибель, с засадой — почти всегда победа; груз окупает взрывчатку, но не больше чем вдвое.
import { env, p, trial } from './bot.mjs';
import { Robots, ROBOTS, RCFG, patrolSpawns } from '../js/robots.js';
import { Sapper, SAPPER } from '../js/sapper.js';
import { CONVOY, convoyDay, convoyZone, convoyKinds, convoyRoute, convoyForm, convoySquad, cargoLoot, cargoBlast } from '../js/convoy.js';
import { AVENUES, BOUNDS } from '../js/citygen.js';
import { makeWorld } from './world.mjs';
import { BUILD } from '../js/shelter.js';
import { ITEMS } from '../js/items.js';

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('  FAIL', m); } };
const SEEDS = [1, 2, 7];

// --- таблицы
for (let z = 1; z <= 4; z++) {
  const k = convoyKinds(z), h = k.filter((x) => x.startsWith('hauler')), F = convoyForm(k);
  ok(k.length >= 6 && k.length <= 10 && h.length >= 1 && h.length <= 2, `zone ${z}: ${k.length} machines, ${h.length} haulers`);
  ok(k.every((x) => ROBOTS[x]) && h.every((x) => ROBOTS[x].armor === z) && ROBOTS[k[0]].armor === z && !k[0].startsWith('hauler'), `zone ${z}: district armour, an escort machine leads`);
  ok(F.every((f, i) => !i || f.off - F[i - 1].off >= 1.3), `zone ${z}: nobody walks inside another`);
  ok(convoyKinds(z, 99, true).length === 3, `zone ${z}: a stray convoy is small`);
  for (const [id] of cargoLoot(1, 5, z, 2)) ok(ITEMS[id], `zone ${z}: cargo ${id}`);
}
for (const seed of SEEDS) {
  const zones = new Set();
  for (let d = 1; d <= 90; d++) {
    ok(convoyZone(seed, d, 0) === 1, `${seed}: only the first avenue until you get farther`);
    if (!convoyDay(seed, d)) { ok(!convoyDay(seed, d, true), 'no stray convoy on a quiet day'); continue; }
    const z = convoyZone(seed, d, 4), r = convoyRoute(seed, d, z); zones.add(z);
    ok(r.every((a) => a[0] > BOUNDS[0] && a[0] < BOUNDS[1] && a[1] + 2 < AVENUES[z - 1] + 1.6 && a[1] - 2.3 > AVENUES[z - 1] - 5.2), `${seed} day ${d}: between the barriers and the kerb`);
  }
  ok(zones.size === 4, `${seed}: every avenue sees convoys`);
}
{
  // плотность: больше патрулей с района 1, спальный — как был
  const P = RCFG.zones.map((z) => z.patrols);
  ok(P.join() === '4,4,4,3,6', `patrols by district: ${P}`);
  ok(patrolSpawns(1).every((s) => (s.kind === 'sentry' ? s.n >= 2 && s.n <= 3 : s.kind === 'hulk' ? s.n >= 2 && s.n <= 3 : s.n >= 3 && s.n <= 4)), 'and their size');
}

// --- полоса свободна: ни брошенных машин, ни завалов, ни заграждений (на настоящих проспектах)
for (const seed of SEEDS) for (let z = 1; z <= 4; z++) {
  const row = Math.round((AVENUES[z - 1] - 48) / 96), quarters = [];
  for (let x = -2; x <= 2; x++) quarters.push([x, row], [x, row + 1]);
  const s = makeWorld(seed, quarters, { frames: false }).solids, Zc = convoyRoute(seed, 3, z)[0][1];
  let bad = 0;
  for (let x = -236; x < 236; x += 2) for (const b of s.near(x - 1, x + 1, Zc - 1.9, Zc + 1.9)) if (b.x1 > x - 1 && b.x0 < x + 1 && b.z1 > Zc - 1.9 && b.z0 < Zc + 1.9 && b.y1 > 0.3 && b.y0 < 1.9) bad++;
  ok(!bad, `${seed} avenue ${z}: the lane is clear (${bad})`);
}

// --- колонна на улице у старта (та же ширина, что у проспекта)
const log = [];
const Z = -48 + CONVOY.lane;
function column(zone, { s = 0, stray = false, gone = [], day = 30, R = null, weak = false } = {}) {
  R = R || new Robots(env, 1, {}); R.list.length = 0; R.squads.length = 0;
  p.x = 6; p.z = 400; p.y = env.base(6, 400); p.dead = false; p.hp = 100; p.speed = 0; p.eye = 1.62;
  const S = new Sapper({ robots: R, solids: env.solids, base: env.base, player: p, hurt: env.hurt, event() {}, breach() {} }, []);
  env.event = (kind, r, data) => { log.push([kind, r, data]); if (kind === 'cargo') S.blast(r.x, r.y + 1, r.z, cargoBlast(r.d.hauler)); };
  const sp = { ...convoySquad(1, day, zone, { at: s, gone, stray, weak }), route: [[70, Z], [-70, Z]] };
  return { R, S, sq: R.addSquad(sp, true) };
}
const run = (w, t, f) => { for (let i = 0; i < t * 60; i++) { w.S.step(1 / 60); w.R.update(1 / 60); if (f && f()) return true; } return false; };
{
  const w = column(2, { s: 40 }), h = w.sq.members.find((r) => r.d.hauler), x0 = h.x;
  run(w, 5);
  ok(Math.abs(x0 - h.x - CONVOY.speed * 5) < 0.2 && Math.abs(h.z - Z) < 0.01, `the hauler rolls along the lane (${(x0 - h.x).toFixed(1)} m in 5 s)`);
  ok(run(w, 200, () => !w.R.squads.includes(w.sq)) && !w.R.list.length, 'untouched, it leaves the city');
}
{
  // убита машина в середине: колонна встала, круг, вызов, через время — дальше
  const w = column(1, { s: 60, R: null }); log.length = 0;
  p.x = 20; p.z = 0;      // за домами: слышно, но не видно
  const v = w.sq.members[4], h = w.sq.members.find((r) => r.d.hauler), hx = h.x, s0 = w.sq.s;
  w.R.damage(v, 999, { pen: 5, x: v.x, z: v.z + 1 });
  ok(v.dead && !h.rail && w.sq.members.filter((r) => !r.d.hauler && !r.dead).every((r) => r.state === 'suspect'), 'one down — the column stops, the escort goes searching');
  run(w, 5); ok(Math.abs(h.x - hx) < 0.01 && !w.sq.called, 'the hauler stands; no backup yet');
  const g = w.sq.members.filter((r) => !r.d.hauler && !r.dead), sp = Math.max(...g.map((a) => Math.max(...g.map((b) => Math.hypot(a.x - b.x, a.z - b.z)))));
  ok(sp > 7, `the escort spreads (${sp.toFixed(1)} m)`);
  run(w, 5); ok(w.sq.called && log.some((e) => e[0] === 'backup'), 'the leader has called');
  ok(run(w, 90, () => w.sq.s > s0 + 3), 'nobody found — the convoy moves on');
}
{
  const w = column(1, { s: 60 }), lead = w.sq.members.find((r) => r.leader); log.length = 0; p.x = 20; p.z = 0;
  ok(lead && lead.slot === 0, 'the leader walks in front');
  w.R.damage(lead, 999, { pen: 5 }); run(w, 20);
  ok(!w.sq.called, 'the leader down first — nobody to call');
  const q = column(1, { s: 60 }); q.R.quiet = true; log.length = 0; q.R.damage(q.sq.members[1], 999, { pen: 5 }); run(q, 20);
  ok(!q.sq.called && !log.some((e) => e[0] === 'backup' || e[0] === 'call'), 'after the Node falls no one answers');
}
{
  // тягач: гусеница, груз
  const w = column(3, { s: 60 }), h = w.sq.members.find((r) => r.d.hauler), tr = h.mods.find((m) => m.def.id === 'trackL'), x = h.x;
  w.R.damage(h, 80, { pen: 2, mod: tr }); ok(tr.broken && !h.dead && h.halted, 'a broken track');
  run(w, 90); ok(Math.abs(h.x - x) < 0.01 && !h.rail, 'stops it for good');
  const near = w.sq.members.filter((r) => r !== h && !r.dead && Math.hypot(r.x - h.x, r.z - h.z) < 5), hp = near.map((r) => r.hp);
  log.length = 0; w.R.damage(h, 130, { pen: 2, mod: h.mods.find((m) => m.def.id === 'cargo') });
  ok(h.dead && h.blown && log.filter((e) => e[0] === 'cargo').length === 1, 'the cargo takes the hauler with it, once');
  ok(near.length > 0 && near.every((r, i) => r.dead || r.hp < hp[i]), `and hurts the escort around it (${near.length})`);
  const w2 = column(3, { s: 60 }), h2 = w2.sq.members.find((r) => r.d.hauler);
  w2.S.add('mine', { x: h2.x - 2.2, y: env.base(h2.x, Z), z: Z - 0.6 }); w2.sq.members.filter((r) => r !== h2).forEach((r) => { r.dead = true; }); run(w2, 4);
  ok(h2.halted && !h2.dead, 'a mine takes the track off a class-3 hauler');
  for (let z = 1; z <= 4; z++) { const a = cargoLoot(1, 9, z, 2).reduce((q, [, k]) => q + k, 0), b = cargoLoot(1, 9, z, 2, true).reduce((q, [, k]) => q + k, 0); ok(b > 0 && b <= a * 0.4, `zone ${z}: blown cargo leaves a third (${b} of ${a})`); }
}
{
  // после загрузки: те, кто остался, там, где были
  const w = column(4, { s: 50, gone: [1, 3] });
  ok(w.sq.members.length === 8 && !w.sq.members.some((r) => r.slot === 1 || r.slot === 3) && Math.abs(w.sq.members[0].x - 20) < 0.1, 'a loaded convoy goes on without its dead');
}
{
  // подмога доходит до места тревоги, а не возвращается к перекрёстку
  const w = column(1); w.R.list.length = 0; w.R.squads.length = 0; p.z = 90; p.x = 0;
  const sq = w.R.backup(20, -48); let d = 99;
  run(w, 120, () => { if (sq.done) { d = Math.hypot(sq.members[0].x - 20, sq.members[0].z + 48); return true; } });
  ok(sq.done && d < 6, `backup gets to the place (${d.toFixed(1)} m)`);
}

// --- боты
const N = 30;
const GUN = [null, ['rifle', 'ammo76j'], ['rifle', 'ammo76c'], null, null];
// колонна идёт на бота; он стоит посреди улицы
const attack = (zone, plan) => {
  let S = null, blown = false, hold = null;
  return trial(...(plan.gun), {
    ...plan.o,
    scene: (R) => {
      const w = column(zone, { s: plan.s, R }); S = w.S; hold = w;
      p.x = plan.x; p.z = plan.z; p.y = env.base(p.x, p.z);
      for (const [k, x, z] of plan.bombs || []) S.add(k, { x, y: env.base(x, z), z, nx: 0, ny: 1, nz: 0 });
    },
    step: (R, dt) => {
      S.step(dt);
      if (!plan.bombs || blown) return false;
      const h = hold.sq.members.find((r) => r.d.hauler);
      if (!h || h.x < plan.at || hold.sq.members.some((r) => r.state === 'alert')) { S.detonate(); blown = true; }
      return !blown;
    },
  });
};
for (const zone of [1, 2]) {
  const kinds = convoyKinds(zone), F = convoyForm(kinds), hi = kinds.findIndex((k) => k.startsWith('hauler')), at = 4, X = (i) => at + F[i].off - F[hi].off, last = kinds.length - 1;
  const gun = GUN[zone], o = { ammo: gun[1], rounds: 60 };
  // заряды — под голову, под груз и под хвост; мины — где побежит охрана
  const bombs = [['charge', X(0) + 0.6, Z], ['charge', at + 1, Z - 1], ['charge', X(last - 2), Z], ['charge', X(last) - 0.6, Z], ['mine', at - 14, Z + 1.5], ['mine', at - 14, Z - 1]];
  let a = 0, b = 0;
  for (let i = 0; i < N; i++) if (attack(zone, { gun: [gun[0], []], o, s: 45, x: -10, z: -48 }).win) a++;
  for (let i = 0; i < N; i++) if (attack(zone, { gun: [gun[0], []], o, s: 40, x: at - 46, z: -48, at, bombs }).win) b++;
  console.log(`zone ${zone}, ${kinds.length} machines: a rifle alone wins ${a}/${N}, with an ambush ${b}/${N}`);
  ok(a < N * 0.1, `zone ${zone}: a rifle alone is not enough (${a}/${N})`);
  ok(b > N * 0.7, `zone ${zone}: an ambush is (${b}/${N})`);
}

// --- взорван склад машин: колонна вдвое слабее — одной винтовке легче, но и это бой
for (const zone of [1, 2]) {
  const kinds = convoyKinds(zone, 30, false, true), gun = GUN[zone]; let w = 0;
  for (let i = 0; i < N; i++) if (trial(gun[0], [], { ammo: gun[1], rounds: 60, scene: (R) => { column(zone, { s: 45, R, weak: true }); p.x = -10; p.z = -48; p.y = env.base(p.x, p.z); } }).win) w++;
  console.log(`zone ${zone}, weak convoy, ${kinds.length} machines: a rifle alone wins ${w}/${N}`);
}

// --- груз против цены засады (единицы: сколько труда стоит вещь — по обменам и рецептам)
{
  const V = { powder: 3, primer: 0.4, electronics: 3, tape: 2, sheet: 3, spring: 1, iron: 1, wire: 1, nails: 0.3, plastic: 1, gunparts: 5, ammo9j: 1, ammo9c: 1.5, fuel: 4, tungsten: 6, ammo76t: 3, hubsteel: 7, ammo76p: 4, gren: 7, grenheat: 11, grenemp: 7 };
  const price = (list) => list.reduce((s, [id, k]) => { ok(V[id], `value of ${id}`); return s + V[id] * k; }, 0);
  let prev = 0;
  const cost = SAPPER.charges * price(Object.entries(BUILD.charge.cost)) + 2 * price(Object.entries(BUILD.mine.cost));
  for (let z = 1; z <= 4; z++) {
    let all = 0; const M = 40, h = convoyKinds(z).map((k, i) => (k.startsWith('hauler') ? i : -1)).filter((i) => i >= 0);
    for (let d = 0; d < M; d++) for (const i of h) all += price(cargoLoot(1, d, z, i));
    const k = all / M / cost;
    console.log(`zone ${z}: cargo is worth ${(all / M).toFixed(0)} against ${cost.toFixed(0)} spent — ×${k.toFixed(2)}`);
    // дальние районы — крупная добыча (там два тягача и машины класса 3–4), ближние — не больше двух засад
    const top = z > 2 ? 4.5 : 2;
    ok(k >= 1 && k <= top, `zone ${z}: the cargo pays for the ambush, no more than ×${top} (×${k.toFixed(2)})`);
    // и один тягач дальше ценнее, чем ближе: иначе половинный конвой Центра хуже конвоя рынка
    const one = all / M / h.length;
    ok(one > prev, `zone ${z}: one hauler is worth ${one.toFixed(0)}, more than ${prev.toFixed(0)} a district before`);
    prev = one;
  }
}

console.log(fails ? `${fails} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
