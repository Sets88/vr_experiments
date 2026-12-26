// Свойства эпического и легендарного оружия (affix.js) и холодное 2-го и 3-го класса. Запуск из корня:
// node holdout/test/affix.mjs
//
// Проверяется: у каждого свойства есть имя, описание, виды и что оно меняет; эпическое получает одно, легендарное
// два разных и только своего вида; находка огнестрела бросает свойства, не меняя прежнего броска; свойства идут
// с вещью — в место, на пол, в ящик, в сохранение; старое сохранение получает свои один раз; каждое свойство
// действует там, где сказано (урон, класс брони, модули, добивание, замыкание, вампир, стрелы); кувалда берёт
// класс 2, тесак — класс 3, со «Пробивающим» — на класс выше.
import { register } from 'node:module';
import { AFFIXES, rollFx, fxMod, hitFx, fxCount, affixesFor, fxClass, isAdd } from '../js/affix.js';
import { WEAPONS, ITEMS, AMMO, ARROWS, ARROW_IDS } from '../js/items.js';
import { rollGun, gunStats, gunCard, GRADES } from '../js/guns.js';
import { RECIPES, BLUEPRINTS } from '../js/craft.js';
import { makeWorld } from './world.mjs';
import { Robots, ROBOTS, penMul } from '../js/robots.js';
import { series } from './bot.mjs';

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, n) { return s === 'three' ? { url: ${JSON.stringify(new URL('../../engine/vendor/three.module.js', import.meta.url).href)}, shortCircuit: true } : n(s, c); }`));
const { Arms } = await import('../js/weapons.js');
const { weaponStats } = await import('../js/ui.js');

let failed = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failed++; console.log('  FAIL', msg); } };
const rnd = (() => { let a = 99; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();

// 1. описания
for (const [k, a] of Object.entries(AFFIXES)) {
  ok(a.name && a.desc && a.on.length && Object.keys(a.mods).length, `${k}: has a name, a description, kinds and an effect`);
  ok(a.on.every((c) => ['melee', 'bow', 'gun'].includes(c)), `${k}: kinds are melee, bow, gun`);
}
for (const cls of ['melee', 'bow', 'gun']) ok(affixesFor(cls).length >= 6 && affixesFor(cls).includes('piercing'), `${cls}: ${affixesFor(cls).length} properties, piercing among them`);
ok(fxCount(0) + fxCount(1) + fxCount(2) === 0 && fxCount(3) === 1 && fxCount(4) === 2, 'epic — one property, legendary — two, below — none');
// 2. бросок
for (const cls of ['melee', 'bow', 'gun']) for (let g = 0; g < 5; g++) for (let i = 0; i < 60; i++) {
  const f = rollFx(cls, g, rnd);
  if (f.length !== fxCount(g) || new Set(f).size !== f.length || !f.every((x) => AFFIXES[x].on.includes(cls))) { ok(false, `${cls} grade ${g}: ${f.join(',')}`); break; }
}
ok(true, 'rolls: the right count, different, of their own kind');
ok(fxMod(['piercing', 'piercing'], 'pen') === 2 && fxMod(['keen'], 'dmg') === 1.25 && fxMod([], 'dmg') === 1 && fxMod([], 'pen') === 0 && isAdd('pen') && !isAdd('dmg'), 'additions add, multipliers multiply');
ok(hitFx([]) === null && hitFx(['piercing']).pen === 1 && hitFx(['surgeon']).modDmg === 2, 'what goes into a hit');
// 3. огнестрел: находки
{
  let ep = 0, leg = 0;
  for (let i = 0; i < 4000; i++) {
    const q = rollGun('rifle', 1234 + i, 0, 0.6);
    if (q.fx.length !== fxCount(q.g)) { ok(false, `found rifle grade ${q.g} has ${q.fx.length} properties`); break; }
    if (q.g === 3) ep++; if (q.g === 4) leg++;
  }
  ok(ep > 10 && leg > 2, `epic (${ep}) and legendary (${leg}) finds roll their properties`);
  const q = rollGun('rifle', 77, 0, 0); q.fx = ['piercing'];
  ok(gunStats(q, 'ammo76c').pen === AMMO.ammo76c.pen + 1, 'a piercing barrel fires a class higher');
  ok(gunCard(q).rows.some((r) => r.startsWith('Piercing')), 'the gun card lists the property');
}
// 4. новое холодное
ok(WEAPONS.sledge.pen === 2 && WEAPONS.cleaver.pen === 3 && ITEMS.sledge && ITEMS.cleaver, 'a sledgehammer breaks class 2, a tungsten cleaver class 3');
ok(RECIPES.some((r) => r.out === 'sledge' && r.bp === 'sledge') && RECIPES.some((r) => r.out === 'cleaver' && r.bp === 'cleaver') && RECIPES.some((r) => r.repair === 'sledge') && RECIPES.some((r) => r.repair === 'cleaver'), 'both are made and repaired at the anvil');
ok(BLUEPRINTS.sledge && BLUEPRINTS.cleaver, 'both have blueprints');
ok(weaponStats('cleaver', {}).some((r) => r.includes('class 3')) && weaponStats('blade', { fx: ['piercing'] }).some((r) => r.includes('up to class 2')), 'GEAR shows the class, with piercing too');

// 5. в бою: урон через robots.damage
const env = makeWorld(1, [[0, 0], [0, -1]], { frames: false }), events = [];
env.event = (kind, r, data) => events.push({ kind, r, data });
const R = new Robots(env, 1, {});
const X = 6, Z = -48;
const make = (kind) => { R.list.length = 0; const r = R.make(kind, `a-${kind}`, X, env.base(X, Z), Z, 0); R.list.push(r); R.alert(r, true); return r; };
const hit = (kind, dmg, o) => { const r = make(kind); if (o.cell) o.mod = r.mods.find((m) => m.def.kind === 'cell'); if (o.half) r.hp = r.max * 0.3; const h0 = r.hp; R.damage(r, dmg, o); return { r, got: h0 - r.hp }; };
ok(Math.abs(hit('enforcer', 20, { pen: 1, fx: hitFx(['piercing']) }).got - 20) < 1e-9, 'piercing: a steel blade goes through class 2');
ok(Math.abs(hit('enforcer', 20, { pen: 1 }).got - 4) < 1e-9, '…without it, a fifth');
ok(Math.abs(hit('hulk', 20, { pen: WEAPONS.sledge.pen }).got - 4) < 1e-9 && Math.abs(hit('hulk', 20, { pen: WEAPONS.cleaver.pen }).got - 20) < 1e-9, 'a sledgehammer does a fifth to a hulk, a cleaver all of it');
{
  const a = hit('guard', 10, { pen: 1, cell: true }), b = hit('guard', 10, { pen: 1, cell: true, fx: hitFx(['surgeon']) });
  ok(b.r.mods.find((m) => m.def.kind === 'cell').hp < a.r.mods.find((m) => m.def.kind === 'cell').hp, 'surgical: modules take double');
}
ok(hit('guard', 10, { pen: 1, half: true, fx: hitFx(['finisher']) }).got === 20 && hit('guard', 10, { pen: 1, fx: hitFx(['finisher']) }).got === 10, 'finishing: double below a third only');
ok(hit('guard', 10, { pen: 1, fx: hitFx(['opener']) }).got === 15, 'opening: +50% at full health');
{
  const r = make('guard'); R.damage(r, 5, { pen: 1, fx: hitFx(['shorting']) });
  ok(r.stun >= 1 && events.some((e) => e.kind === 'hit' && e.data.zap), 'shorting: the machine stands a second, the hit says so');
  const d = make('director2'); R.damage(d, 5, { pen: 9, fx: hitFx(['shorting']) });
  ok(!(d.stun >= 1), 'shorting does not stop a director');
}

// 6. экземпляр: свойства идут с вещью
const game = {
  mods: { dur: 1, mwear: 1, melee: 1, mknock: 1, gun: 1, spread: 1, noise: 1, gwear: 1 }, weak: { power: 1, spread: 1 },
  bag: { n: {}, count(id) { return this.n[id] || 0; }, add(id, k) { this.n[id] = (this.n[id] || 0) + k; }, take(id, k) { return 0; } },
  sfx: new Proxy({}, { get: () => () => {} }), hud: { toast() {} }, needs: { blow() {} }, noise() {}, time: 0, hp: 50, dirty: false,
  app: { state: { mode: 'desktop' } }, robots: R, city: { solids: env.solids }, body: { x: X - 1.5, y: env.base(X, Z), z: Z },
};
{
  const A = new Arms(game);
  const i = A.give('machete', { q: 4, wear: 3, fx: ['keen', 'leech'] });
  ok(A.q[i] === 4 && A.fx[i].join() === 'keen,leech' && A.wear[i] === 3, 'a legendary machete from a crate keeps its properties');
  ok(Math.abs(A.statOf(i) - GRADES[4].stat * 1.25) < 1e-9, 'keen counts in the damage');
  A.drop(i);
  ok(A.lastGun.fx.join() === 'keen,leech' && A.lastGun.q === 4, 'put away, it takes them along');
  const j = A.give('bow', null, 0, 3);
  ok(A.fx[j].length === 1 && AFFIXES[A.fx[j][0]].on.includes('bow'), `a newly made epic bow gets one bow property (${A.fx[j]})`);
  const k = A.give('knife', null, 0, 1);
  ok(A.fx[k].length === 0, 'a good knife has none');
  const save = JSON.parse(JSON.stringify(A));
  const B = new Arms(game, save);
  ok(B.fx[j].join() === A.fx[j].join(), 'properties survive a save');
  delete save.fx;
  const C = new Arms(game, save);
  ok(C.fx[j].length === 1 && C.fx[k].length === 0, 'an older save: an epic bow gets its property once, a good knife none');
  const gun = rollGun('pistol', 5, 0, 0); gun.g = 4; delete gun.fx;
  const gi = C.give('pistol', gun);
  ok(C.st[gi].fx.length === 2, 'a legendary pistol found before properties gets two');
  ok(C.fxOf(gi) === C.st[gi].fx, 'a firearm keeps its properties on the gun itself');
}
// вампир и разборщик — через удар (landed)
{
  const A = new Arms(game), i = A.give('blade', { q: 3, wear: 0, fx: ['leech'] });
  A.select(i);
  const r = make('guard'); game.hp = 50;
  A.landed(r, WEAPONS.blade, 1, null);
  ok(game.hp === 53, 'leeching: a hit gives back 3 health');
  const dropped = [];
  env.drop = (id, n) => dropped.push([id, n]);
  A.fx[i] = ['salvage']; r.hp = 1; A.landed(r, WEAPONS.blade, 1, null);
  ok(r.dead && dropped.some(([id, n]) => id === 'iron' && n === 2), 'salvaging: a machine it destroys leaves 2 iron');
  A.fx[i] = ['sturdy']; const w0 = A.wear[i]; A.use();
  ok(Math.abs(A.wear[i] - w0 - 0.7) < 1e-9, 'sturdy: wears 30% slower');
  A.fx[i] = ['mend']; A.wear[i] = 50; game.time = 100; A.usedT = 0;
  A.step(1, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 });
  ok(A.wear[i] < 50, 'self-mending: mends itself when nothing is happening');
}

// 7. бот: кувалда — против класса 2, тесак — со спины по батарее класса 3
const R7 = {
  bladeEnf: series('steel blade vs enforcer', 'blade', [['enforcer', 10]]),
  sledgeEnf: series('sledgehammer vs enforcer', 'sledge', [['enforcer', 10]]),
};
ok(R7.bladeEnf.win <= 4 && R7.sledgeEnf.win >= 34, `class 2: a blade loses (${R7.bladeEnf.win}/40), a sledgehammer wins (${R7.sledgeEnf.win}/40)`);
{
  const r = make('hulk'), cell = r.mods.find((m) => m.def.kind === 'cell');
  let n = 0;
  while (!cell.broken && n < 20) { R.damage(r, WEAPONS.cleaver.dmg, { pen: WEAPONS.cleaver.pen, mod: cell, melee: true }); n++; }
  ok(cell.broken && n <= 2 && r.stun >= 3, `a cleaver knocks a hulk's cell out in ${n} blows, and it stands`);
  const r2 = make('hulk'), c2 = r2.mods.find((m) => m.def.kind === 'cell'); let m2 = 0;
  while (!c2.broken && m2 < 40) { R.damage(r2, WEAPONS.sledge.dmg, { pen: WEAPONS.sledge.pen, mod: c2, melee: true }); m2++; }
  ok(m2 >= 6, `a sledgehammer needs ${m2} blows for the same`);
}
ok(penMul(3, 3) === 1, 'class 3 against class 3 — full');

// 8. стрелы под классы брони
{
  ok(ARROW_IDS.map((id) => ARROWS[id].pen).join() === '0,1,2,3,4' && ARROW_IDS.every((id) => ITEMS[id]), 'arrows for classes 0 to 4');
  ok(ARROW_IDS.every((id) => RECIPES.some((r) => r.out === id)), 'every kind is made');
  ok(['core', 'tungsten', 'pen4'].every((bp) => RECIPES.some((r) => r.out.startsWith('arrow_') && r.bp === bp)), 'class 2 and up — by the blueprints of rounds of that class');
  const A = new Arms(game), i = A.give('bow', { q: 0, wear: 0, fx: [] });
  A.select(i); game.bag.n = { arrow: 3, arrow_tung: 2 };
  game.bag.take = function (id, k) { if ((this.n[id] || 0) < k) return 0; this.n[id] -= k; return k; };
  ok(A.arrowAm() === 'arrow', 'plain arrows first');
  A.nextArrow();
  ok(A.arrowId === 'arrow_tung', 'switching skips kinds not in the bag');
  A.fly.length = 0; A.fireArrow({ x: X - 3, y: env.base(X, Z) + 1.3, z: Z }, { x: 1, y: 0, z: 0 }, 1);
  ok(A.fly[0].id === 'arrow_tung' && A.fly[0].pen === 3 && game.bag.n.arrow_tung === 1, 'a tungsten arrow flies with class 3 and leaves the bag');
  A.fireArrow({ x: X - 3, y: env.base(X, Z) + 1.3, z: Z }, { x: 1, y: 0, z: 0 }, 1); A.fly.length = 0;
  A.fireArrow({ x: X - 3, y: env.base(X, Z) + 1.3, z: Z }, { x: 1, y: 0, z: 0 }, 1);
  ok(A.fly[0].id === 'arrow' && A.arrowId === 'arrow_tung', 'run out — plain arrows go, the choice stays');
  ok(new Arms(game, JSON.parse(JSON.stringify(A))).arrowId === 'arrow_tung', 'the choice survives a save');
  ok(Math.abs(hit('hulk', 20, { pen: ARROWS.arrow_tung.pen, arrow: true }).got - 20) < 1e-9 && Math.abs(hit('hulk', 20, { pen: ARROWS.arrow_cored.pen, arrow: true }).got - 4) < 1e-9, 'a tungsten arrow — full into a hulk, a cored one a fifth');
  ok(weaponStats('bow', { arrow: 'arrow_cored' }).some((r) => r.includes('up to class 2')) && weaponStats('bow', { arrow: 'arrow_cored', fx: ['piercing'] }).some((r) => r.includes('up to class 3')), 'GEAR: the class of a bow is that of its arrows, piercing on top');
  const war = series('bow, plain arrows, vs warden', 'bow', [['warden', 10]], { arrows: 30 }), ste = series('bow, steel arrows, vs warden', 'bow', [['warden', 10]], { arrows: 30, ammo: 'arrow_steel' });
  const cor = series('bow, cored arrows, vs enforcer', 'bow', [['enforcer', 10]], { arrows: 30, ammo: 'arrow_cored' });
  ok(war.win <= 4 && ste.win >= 34 && cor.win >= 28, `bow: plain vs class 1 ${war.win}/40, steel ${ste.win}/40; cored vs class 2 ${cor.win}/40`);
}

console.log(failed ? `${failed} of ${checks} checks failed` : `all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
