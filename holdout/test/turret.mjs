// Гранатомёт и турели (стадия 8в). Запуск из корня: node holdout/test/turret.mjs
//
// Гранаты: осколочная берёт толпу, кумулятивная — одну толстую броню, ЭМИ — никого не ранит. Турели: стреляют по
// тому, кого видят и кого берёт патрон, шумят, машины бьют в ответ; зарядка, починка, снятие, пределы, сохранение.
// В конце — бои на настоящей улице: один гранатомёт, одна турель, без них.
import { WEAPONS, AMMO, ITEMS, ammoFor } from '../js/items.js';
import { rollGun, gunStats, gunCard, plainGun, magCap, ATTACH, fits } from '../js/guns.js';
import { Sapper } from '../js/sapper.js';
import { Turrets, TURRETS, TURRET, BELTS, BELT, isTurret, loadOf, beltDps } from '../js/turret.js';
import { BUILD, isFree } from '../js/shelter.js';
import { BLUEPRINTS, RECIPES, bpHint, whereFrom } from '../js/craft.js';
import { bpWhere, STOCK, STORE_LOCK } from '../js/places.js';
import { cargoLoot } from '../js/convoy.js';
import { specials } from '../js/citygen.js';
import { planBuilding } from '../js/bldgen.js';
import { buildUnit } from '../js/citymesh.js';
import { Robots, ROBOTS } from '../js/robots.js';
import { Bag } from '../js/player.js';
import { env, seed, p } from './bot.mjs';

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const X = 6, Z = -48, Y = env.base(X, Z), log = [];
function world(list = []) {
  const R = new Robots(env, seed, {});
  R.list.length = 0; R.squads.length = 0; log.length = 0;
  p.x = X - 60; p.z = Z; p.y = env.base(p.x, Z); p.dead = false; p.hp = 100; p.speed = 0; p.eye = 1.62;
  const event = (k, t, data) => log.push([k, t, data]);
  const S = new Sapper({ robots: R, solids: env.solids, base: env.base, player: p, hurt: (d) => { p.hp -= d; }, event }, []);
  const T = new Turrets({ robots: R, solids: env.solids, player: p, event }, list);
  const put = (kind, x, z = Z, yaw = Math.PI / 2) => { const r = R.make(kind, `m${R.list.length}`, x, env.base(x, z), z, yaw); R.list.push(r); return r; };
  return { R, S, T, put };
}
const at = (x, z = Z) => ({ x, y: env.base(x, z), z });
const run = (w, s, f = null) => { for (let t = 0; t < s; t += 1 / 60) { w.T.step(1 / 60); w.S.step(1 / 60); w.R.update(1 / 60); if (f && f()) return t; } return s; };
const bag = (o = {}) => { const b = new Bag(60); for (const [id, k] of Object.entries(o)) b.add(id, k); return b; };

// --- гранатомёт: таблицы
const L = WEAPONS.launcher;
ok(L.slot === 'fire' && L.lob > 20 && L.mag === 1 && ammoFor('40').length === 3, 'one round, three kinds, a firearm slot');
for (let i = 0; i < 200; i++) { const q = rollGun('launcher', 9, i, 0.6); ok(!q.mag && !q.ch && !q.p.includes('deep') && magCap(q) === 1 && gunStats(q).jam === 0 && gunCard(q).rows[0].includes('blast'), `launcher ${i}: empty when found, one round, never jams`); }
ok(!plainGun('launcher', 5).ch && Object.keys(ATTACH).every((a) => !fits(a, 'launcher')), 'nothing screws onto it');
for (const id of ['gren', 'grenheat', 'grenemp']) {
  const r = RECIPES.find((x) => x.out === id);
  ok(ITEMS[id].model.length && r && r.at === 'press' && BLUEPRINTS[r.bp] && bpHint(r.bp).length > 20, `${id}: pressed by a blueprint`);
  ok(whereFrom(id).some((s) => /convoy/.test(s)), `${id}: the card says where it comes from`);
}
ok([1, 2, 3, 4].every((z) => cargoLoot(1, 9, z, 0).some(([id]) => AMMO[id] && AMMO[id].cal === '40')), 'every convoy carries grenades');
for (const s of [1, 2, 7]) {
  for (const [use, role] of [['station', 'armory'], ['foundry', 'melt']]) {
    const sp = specials(s).find((x) => x.use === use), plan = planBuilding(sp.b, s), u = plan.units.find((x) => x.use === role), got = buildUnit(plan, u).spots.filter((q) => q.id.startsWith('k'));
    ok(STORE_LOCK[role] && got.length === STOCK[role].length && got[0].item === 'launcher', `seed ${s}: a launcher behind the locked door of the ${use} (${got.map((q) => q.item)})`);
  }
  for (const bp of ['gren', 'grenheat', 'turret', 'arc']) ok(bpWhere(s, bp).length > 0, `seed ${s}: blueprint ${bp}`);
}

// --- гранаты: что делают
{
  const w = world(), g = [0, 2, 3.4].map((d) => w.put('warden', X + d)), far = w.put('warden', X + 9);
  w.S.grenade('gren', X, Y + 0.4, Z); ok(g[0].hp < g[0].max * 0.4 && g[2].hp < g[2].max && far.hp === far.max, `frag: three hurt (${g.map((r) => Math.round(r.hp))}), the far one whole`);
  w.S.grenade('gren', X, Y + 0.4, Z); ok(g[0].dead, 'the second finishes the nearest warden');
}
{
  const w = world(), h = w.put('hulk', X), t = w.put('tick', X + 3);
  w.S.grenade('gren', X + 1, Y + 0.5, Z, { r: h }); const a = h.max - h.hp; h.hp = h.max;
  w.S.grenade('grenheat', X + 1, Y + 0.8, Z, { r: h }); const b = h.max - h.hp;
  ok(a < 10 && b > 200 && b < h.max / 2 && !w.R.list[1].dead === !t.dead, `a hulk: frag ${a.toFixed(0)}, HEAT ${b.toFixed(0)} of ${h.max}`);
}
{
  const w = world(), h = w.put('hauler3', X), m = h.mods[0];
  w.S.grenade('grenheat', X, Y + 0.4, Z + 1, { r: h, mod: m }); ok(m.broken && h.halted, 'one HEAT grenade stops a class 3 hauler');
}
{
  const w = world(), g = [0, 2].map((d) => w.put('sentinel', X + d)), far = w.put('sentinel', X + 6);
  w.S.grenade('grenemp', X, Y + 0.3, Z); ok(g.every((r) => r.stun >= 4 && r.hp === r.max) && !(far.stun > 0) && !w.S.list.length, 'EMP: stopped, unharmed, nothing left lying');
}
{ const w = world(); p.x = X + 1.5; w.S.grenade('gren', X, Y + 0.4, Z); ok(p.hp < 75 && p.hp > 0, `your own grenade hurts you (${p.hp.toFixed(0)})`); }

// --- турели: таблицы, пределы, зарядка
for (const k of Object.keys(TURRETS)) { const d = BUILD[k]; ok(isTurret(k) && isFree(k) && d.hits === 0 && BLUEPRINTS[d.bp] && Object.keys(d.cost).every((id) => ITEMS[id]), `${k}: on the BUILD page, by a blueprint`); }
ok(!isTurret('mine') && BELTS[0] === 'ammo76p' && BELTS.length === 8, 'eight kinds of rounds, the best first');
{
  const w = world(); w.T.add('turret', at(X), 0, false); w.T.add('arc', at(X + 3), 0, false);
  ok(w.T.full(false) && !w.T.full(true), 'two in the field, the shelter counts apart');
  w.T.add('arc', at(X + 6), 0, true); ok(w.T.count(true) === 1 && w.T.count(false) === 2, 'counted by place');
}
{
  const w = world(), t = w.T.add('turret', at(X), 0, false), b = bag({ ammo9: 60, ammo9j: 20 });
  let r = w.T.load(t, b); ok(r.id === 'ammo9j' && t.n === 20, 'the best rounds go first');
  r = w.T.load(t, b); ok(r.id === 'ammo9' && t.n === BELT[9].load && b.count('ammo9j') === 20, 'again — the next kind, the old back in the bag');
  ok(b.count('ammo9') === 12, 'no round lost');
  t.n -= 5; r = w.T.load(t, b); ok(r.id === 'ammo9' && r.n === 5 && t.n === loadOf(t), 'a half-empty belt is topped up');
  ok(w.T.load(t, bag()) === null, 'nothing in the bag — nothing to load');
  const a = w.T.add('arc', at(X + 3), 0, false), c = bag({ battery: 4 }); ok(w.T.load(a, c).n === 3 && a.n === 18 && c.count('battery') === 1 && w.T.load(a, c) === null, 'three battery packs');
  a.n = 13; ok(w.T.inside(a).battery === 2 && w.T.inside(t).ammo9 === 48, 'what comes back when it is taken down');
  ok(!w.T.pry(t) && !w.T.pry(t) && w.T.pry(t) && w.T.list.length === 1, 'three blows of a crowbar');
  a.hp = 100; ok(w.T.mend(a) && a.hp === 140, 'a hammer mends'); a.hp = TURRETS.arc.hp; ok(!w.T.mend(a), 'nothing to mend');
  const s = JSON.parse(JSON.stringify(w.T.list)); const q = new Turrets(w.T.env, s); q.step(1 / 60); ok(s[0].n === 13 && JSON.stringify(s).length < 200, 'the save holds only what it must');
}
{
  const w = world(), t = w.T.add('turret', at(X), 0, false), o = { x: X - 1.5, y: Y + 1.5, z: Z }, l = Math.hypot(1.5, 0.8);
  ok(w.T.pick(o, { x: 1.5 / l, y: -0.8 / l, z: 0 }, null) === t && !w.T.pick(o, { x: -1, y: 0, z: 0 }, null) && !w.T.pick(o, { x: 0, y: 0, z: 1 }, null), 'found by a look');
  ok(w.T.pick(null, null, { x: X + 0.1, y: Y + 0.8, z: Z }) === t && !w.T.pick(null, null, { x: X + 1, y: Y + 0.8, z: Z }), 'and by a hand');
}

// --- пулемётная
const armed = (w, am, x = X) => { const t = w.T.add('turret', at(x), -Math.PI / 2, false); t.am = am; t.n = loadOf(t); return t; };
{
  const w = world(), t = armed(w, 'ammo9j'), r = w.put('warden', X + 14);
  run(w, TURRET.wake - 0.1); ok(t.n === loadOf(t), 'it sleeps for three seconds');
  run(w, 8, () => r.dead); ok(r.dead && t.n > 10, `a warden falls to jacketed rounds, ${loadOf(t) - t.n} spent`);
  ok(log.some((e) => e[0] === 'fire') && p.hp === 100, 'heard and seen');
}
{
  const w = world(), t = armed(w, 'ammo9'); w.put('enforcer', X + 10); run(w, 5); ok(t.n === loadOf(t), 'lead is not wasted on class 2');
  const w2 = world(), t2 = armed(w2, 'ammo9'), s = w2.put('sentry', X + 10);
  const wall = { x0: X + 4, x1: X + 4.2, y0: Y, y1: Y + 3, z0: Z - 5, z1: Z + 5, own: 'tt' }; env.solids.add(wall); env.solids.ver++;
  run(w2, 5); ok(t2.n === loadOf(t2) && s.hp === s.max, 'it does not shoot through walls'); env.solids.remove('tt'); env.solids.ver++;
  const w3 = world(), t3 = armed(w3, 'ammo9'); w3.put('sentry', X + 10); w3.T.emp(X, Y, Z, 4, 9); run(w3, 8); ok(t3.n === loadOf(t3), 'an EMP silences it too');
  const w4 = world(), t4 = armed(w4, 'ammo9'); p.x = X - TURRET.near - 5; w4.put('sentry', X + 10); run(w4, 5); ok(t4.n === loadOf(t4), 'far from you it stands still');
}
{
  // в ответ: бьют по ней, пока игрока не видят; добитая роняет, что в ней было
  const w = world(), t = armed(w, 'ammo9j'); for (let i = 0; i < 6; i++) w.put('enforcer', X + 12 + i * 1.2, Z + (i % 3 - 1) * 2);
  const s = run(w, 60, () => !w.T.list.length); ok(!w.T.list.length && log.some((e) => e[0] === 'dead'), `six enforcers take a turret with weak rounds down (${s.toFixed(0)} s)`);
  ok(p.hp === 100, 'and never look at you');
  const w2 = world(), t2 = armed(w2, 'ammo9j'); w2.T.blast(X + 1, Y + 0.5, Z, 4.5, 120); ok(t2.hp < TURRETS.turret.hp && t2.hp > 0, 'your blast does not spare it');
}

// --- дуговая
{
  const w = world(), t = w.T.add('arc', at(X), 0, false), g = [2, 3, 3.5, 4].map((d, i) => w.put('sentinel', X + d, Z + (i - 1.5))), far = w.put('sentinel', X + 12);
  t.n = 18; w.T.live(t).wake = 0; w.T.step(1 / 60);
  ok(g.filter((r) => r.hp < r.max && r.stun > 1).length === 3 && far.hp === far.max && t.n === 17, 'an arc strikes three, whatever their class');
  w.T.step(1 / 60); ok(t.n === 17, 'and gathers for the next');
  t.n = 0; ok(run(w, 3) && !log.slice(5).some((e) => e[0] === 'arc'), 'no battery — no arc');
}

// --- бои: машины идут на шум; игрок стоит в стороне и не вмешивается
function defend(k, am, kinds, N = 20) {
  let win = 0, left = 0, dead = 0, shots = 0;
  for (let i = 0; i < N; i++) {
    const w = world(); let t;
    if (k === 'arc') { t = w.T.add('arc', at(X), 0, false); t.n = 18; } else t = armed(w, am);
    const g = kinds.map((q, j) => w.put(q, X + 22 + j * 1.5, Z + (j % 3 - 1) * 1.6)), full = t.n;
    for (const r of g) w.R.suspect(r, X, Y, Z, true);
    run(w, 60, () => !w.T.list.length || g.every((r) => r.dead));
    if (g.every((r) => r.dead)) win++; dead += g.filter((r) => r.dead).length; left += w.T.list.length ? t.hp : 0; shots += full - t.n;
  }
  console.log(`${k.padEnd(6)} ${(am || '').padEnd(8)} against ${kinds.join(', ').padEnd(40)} clears ${win}/${N}, kills ${(dead / N).toFixed(1)} of ${kinds.length}, strength left ${(left / N).toFixed(0)}, spent ${(shots / N).toFixed(0)}`);
  return { win: win / N, dead: dead / N, shots: shots / N };
}
const A = defend('turret', 'ammo9j', ['warden', 'guard']), B = defend('turret', 'ammo9j', ['warden', 'guard', 'warden', 'guard', 'warden', 'guard']);
const C2 = defend('turret', 'ammo9c', ['enforcer', 'enforcer']), C3 = defend('turret', 'ammo76t', ['hulk', 'tick', 'tick']), C4 = defend('turret', 'ammo76p', ['sentinel', 'lancer']);
const D = defend('arc', null, ['hunter', 'hunter']), E = defend('arc', null, ['sentinel', 'lancer', 'lancer']);
ok(A.win >= 0.7, 'a turret deals with a patrol of two'); ok(B.win <= 0.3 && B.dead >= 1, 'but not with a squad of six');
ok(C2.win >= 0.4 && C4.win >= 0.2, 'and holds its own in the far districts with the right rounds'); ok(D.win >= 0.7, 'an arc turret holds a door against runners'); ok(E.win <= 0.6, 'but does not hold the Hub alone');
ok(beltDps('ammo9j', 1) > beltDps('ammo9', 1) * 4 && C3.shots <= BELT[76].load, 'the class of the round decides');

console.log(fails ? `${fails} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
