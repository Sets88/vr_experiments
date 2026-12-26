// Подрывное дело (sapper.js, стадия 8а). Запуск из корня: node holdout/test/sapper.mjs
//
// Проверяется на настоящей улице и настоящих машинах: заряд прилипает к стене и к машине и рвётся с пульта; броня
// считается по классам; стена заслоняет; мина калечит; растяжка встаёт только между близкими стенами и рвётся под
// первой машиной; ЭМИ останавливает группу; приманка собирает машины; соседние заряды рвутся следом; пределы,
// чертежи, сохранение. Последнее — засада на троих стражей против них же без засады.
import { BOMBS, SAPPER, Sapper, stickAt, wireAt, bombDamage, isBomb } from '../js/sapper.js';
import { BUILD, isFree } from '../js/shelter.js';
import { ITEMS } from '../js/items.js';
import { BLUEPRINTS, bpHint } from '../js/craft.js';
import { bpWhere } from '../js/places.js';
import { Robots, ROBOTS } from '../js/robots.js';
import { env, seed, p } from './bot.mjs';

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const X = 6, Z = -48, Y = env.base(X, Z), log = [];

function world(list = []) {
  const R = new Robots(env, seed, {});
  R.list.length = 0; R.squads.length = 0; log.length = 0;
  p.x = X - 60; p.z = Z; p.y = env.base(p.x, Z); p.dead = false; p.hp = 100; p.speed = 0; p.eye = 1.62;
  const S = new Sapper({ robots: R, solids: env.solids, base: env.base, player: p, hurt: (d) => { p.hp -= d; }, event: (k, t, data) => log.push([k, t, data]) }, list);
  const put = (kind, x, z = Z, yaw = Math.PI / 2) => { const r = R.make(kind, `m${R.list.length}`, x, env.base(x, z), z, yaw); R.list.push(r); return r; };
  return { R, S, put };
}
const floor = (x, z = Z) => ({ x, y: env.base(x, z), z, nx: 0, ny: 1, nz: 0 });
const run = (w, s) => { for (let t = 0; t < s; t += 1 / 60) { w.S.step(1 / 60); w.R.update(1 / 60); } };

// --- таблицы
for (const k of Object.keys(BOMBS)) {
  const d = BUILD[k];
  ok(d && isFree(k) && d.hits === 0, `${k}: on the BUILD page, placed without a shelter or a hammer`);
  for (const id of Object.keys(d.cost)) ok(ITEMS[id], `${k}: costs ${id}`);
  if (d.bp) { ok(BLUEPRINTS[d.bp] && bpHint(d.bp).length > 20, `${k}: a blueprint with a hint`); for (const s of [1, 2, 7]) ok(bpWhere(s, d.bp).length > 0, `${k}: the blueprint lies in city ${s}`); }
}
ok(!isBomb('trap') && !isBomb('shock') && !isBomb(undefined), 'spikes and the shock trap are not bombs');
ok(bombDamage('charge', 1) >= ROBOTS.warden.hp && bombDamage('charge', 4) < ROBOTS.sentinel.hp / 4, 'a charge kills a warden; Hub armour laughs at it');

// --- заряд
{
  const w = world(), r = w.put('warden', X + 1);
  w.S.add('charge', floor(X));
  run(w, 1); ok(!r.dead && w.S.count(true) === 1, 'a charge waits for the detonator');
  ok(w.S.detonate() === 1, 'one charge answers'); run(w, 0.2);
  ok(r.dead && w.S.count(true) === 0 && log.some((e) => e[0] === 'boom'), 'the warden next to it is gone');
  ok(p.hp === 100, 'sixty metres away — unhurt');
}
{
  const w = world(); w.S.add('charge', floor(X)); p.x = X + 1.5; w.S.detonate(); run(w, 0.1);
  ok(p.hp < 70 && p.hp > 0, `a step and a half away it hurts, not kills (${p.hp.toFixed(0)})`);
}
{
  const w = world(); w.S.add('charge', floor(X)); p.x = X - SAPPER.range - 5; ok(w.S.detonate() === 0 && w.S.count(true) === 1, 'out of range nothing goes');
}
{
  // к машине: едет с ней, бьёт сильнее; машины не стало — упал
  const w = world(), r = w.put('enforcer', X), t = w.S.add('charge', { x: X + 0.3, y: Y + 1, z: Z, nx: 1, ny: 0, nz: 0 }, r);
  r.x += 3; w.S.step(1 / 60); ok(Math.hypot(t.x - r.x, t.z - r.z) < 0.5, 'a charge rides the machine');
  w.S.detonate(); w.S.step(0.1); ok(r.dead, 'and kills an enforcer');
  const w2 = world(), r2 = w2.put('hulk', X), t2 = w2.S.add('charge', { x: X + 0.4, y: Y + 1, z: Z, nx: 1, ny: 0, nz: 0 }, r2);
  w2.R.kill(r2, false); w2.S.step(1 / 60); ok(t2.ride === undefined && Math.abs(t2.y - Y) < 0.3, 'the machine is down — the charge lies on the ground');
  const s = JSON.parse(JSON.stringify([{ ...t2, ride: 5, y: 9 }])); new Sapper({ base: env.base }, s); ok(s[0].ride === undefined && s[0].y < 2, 'a loaded charge does not hang in the air');
}
{
  const w = world(); const wall = { x0: X + 1, x1: X + 1.2, y0: Y, y1: Y + 3, z0: Z - 4, z1: Z + 4, own: 'tw' };
  env.solids.add(wall); env.solids.ver++;
  const r = w.put('warden', X + 2);
  const at = stickAt(env.solids, { x: X, y: Y + 1.2, z: Z }, { x: 1, y: 0, z: 0 }, 2.6);
  ok(at && Math.abs(at.x - X - 1) < 0.01 && at.nx === -1, 'sticks to a wall, facing out');
  ok(!stickAt(env.solids, { x: X, y: Y + 1.2, z: Z }, { x: -1, y: 0, z: 0 }, 0.5), 'nothing in reach — nowhere to stick');
  w.S.add('charge', at); w.S.detonate(); w.S.step(0.1);
  ok(r.hp === r.max, 'a wall stops the blast');
  // растяжка: две стены в двух метрах
  ok(!wireAt(env.solids, X - 1, Y, Z), 'no second wall — no tripwire');
  env.solids.add({ ...wall, x0: X - 1.2, x1: X - 1 }); env.solids.ver++;
  const a = wireAt(env.solids, X, Y, Z);
  ok(a && a.ax === 'x' && Math.abs(a.b - a.a - 2) < 0.02, 'a tripwire from wall to wall');
  const w3 = world(); w3.S.add('wire', { x: X, y: Y, z: Z, ...a });
  const s1 = w3.put('sentry', X, Z + 2); w3.S.step(1 / 60); ok(w3.S.count(false) === 1, 'two metres short of the wire');
  s1.z = Z + 0.2; w3.S.step(1 / 60); ok(w3.S.count(false) === 0 && s1.hp < s1.max * 0.4, 'the first one through sets it off');
  env.solids.remove('tw'); env.solids.ver++;
}

// --- мина, цепочка
{
  const w = world(), r = w.put('enforcer', X + 3), f = w.put('drone', X); f.y += 0.2;
  w.S.add('mine', floor(X)); w.S.step(1 / 60); ok(w.S.count(false) === 1, 'drones do not press a mine');
  f.dead = true; r.x = X + 0.2; w.S.step(1 / 60);
  ok(!r.dead && r.lame && r.hp < r.max / 2, 'an enforcer survives a mine — and limps');
  const go = (lame) => { const q = world(), m = q.put('sentry', X, Z, -Math.PI / 2); m.lame = lame; for (let i = 0; i < 60; i++) q.R.move(m, X + 9, Z, 3, 1 / 60); return m.x - X; };
  const a = go(false), b = go(true); ok(a > 1 && b < a * 0.65, `lame is slower (${a.toFixed(1)} m against ${b.toFixed(1)})`);
}
{
  const w = world(); w.S.add('mine', floor(X)); w.S.add('charge', floor(X + 2)); w.S.add('mine', floor(X + 20));
  w.S.detonate(); run(w, 0.5); ok(w.S.list.length === 1 && w.S.list[0].x > X + 10, 'a blast sets off what lies near, not what lies far');
}

// --- ЭМИ, приманка
{
  const w = world(), g = [0, 1.5, 3].map((d) => w.put('sentinel', X + d)), out = w.put('sentinel', X + 9);
  w.S.add('emp', floor(X)); w.S.step(1 / 60);
  ok(g.every((r) => r.stun > 4 && r.hp === r.max) && !(out.stun > 0), 'EMP stops the group, harms nobody, leaves the far one');
  w.S.step(1 / 60); ok(w.S.list[0].n === 1, 'it recharges between pulses');
  for (let i = 0; i < 540; i++) w.S.step(1 / 60); ok(!w.S.list.length, 'two pulses and it is flat');
}
{
  const w = world(); p.x = X - 45;      // далеко, чтобы не видели, но ближе RCFG.active
  const g = [w.put('sentry', X + 14, Z), w.put('sentry', X + 11, Z + 1)];
  w.S.add('decoy', floor(X)); run(w, 5); ok(!log.some((e) => e[0] === 'ping'), 'the decoy gives you time to leave');
  run(w, 22); const near = g.filter((r) => Math.hypot(r.x - X, r.z - Z) < BOMBS.charge.r).length;
  ok(near === 2, `both sentries came to the decoy (${near})`);
  run(w, 25); ok(!w.S.list.length && log.some((e) => e[0] === 'spent'), 'it runs flat');
}

// --- пределы
{
  const w = world(); for (let i = 0; i < SAPPER.charges; i++) w.S.add('charge', floor(X + i * 9));
  ok(w.S.full('charge') && !w.S.full('mine'), 'charges and traps are counted apart');
  for (let i = 0; i < SAPPER.traps; i++) w.S.add('mine', floor(X + i * 3, Z + 3)); ok(w.S.full('wire'), 'and traps have a limit');
}

// --- директор: взрыв берёт узел, не корпус
{
  const w = world(), r = w.put('director2', X + 1.5); w.S.add('charge', floor(X)); w.S.detonate(); w.S.step(0.1);
  ok(r.hp === r.max && r.mods.some((m) => m.hp < m.def.hp), 'a charge hurts a node of the director, not the shut body');
}

// --- засада: приманка, ЭМИ и два заряда против троих стражей
{
  let win = 0; const N = 20;
  for (let i = 0; i < N; i++) {
    const w = world(); p.x = X - 45;
    const g = [0, 1, 2].map((k) => w.put('warden', X + 12 + k * 1.5, Z + (k - 1) * 1.4));
    w.S.add('decoy', floor(X)); w.S.add('charge', floor(X + 1.2, Z - 0.8)); w.S.add('charge', floor(X + 1.2, Z + 0.8));
    run(w, 24); w.S.detonate(); run(w, 0.5);
    if (g.filter((r) => r.dead).length >= 2 && p.hp === 100) win++;
  }
  console.log(`ambush on three wardens: at least two down without a scratch in ${win}/${N}`);
  ok(win >= N * 0.7, 'an ambush pays');
}

console.log(fails ? `${fails} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
