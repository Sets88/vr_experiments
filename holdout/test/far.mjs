// Стадия 6 — дальние районы. Запуск из корня репозитория: node holdout/test/far.mjs
//
// 1. Мир: Стеклянная миля и Литейный ряд по зерну — свои здания, чертежи, директора, машины.
// 2. Бот-стрелок (bot.mjs) на каждый район и каждый патрон: чем района не взять, а чем — можно.
// 3. Бот-экономика: что нести из района 1, чтобы поставить передовое убежище, и окупается ли вылазка в район 2
//    без него и с ним.
import { trial, series } from './bot.mjs';
import { Town, buildUnit } from '../js/citymesh.js';
import { ZONES, DISTRICT, AVENUES, zoneOf, quarter, specials, useZone, toWorldX, toWorldZ, footprint } from '../js/citygen.js';
import { ROBOTS, RCFG, patrolSpawns, droneSpawns, yardSpawns, bossSpot, penMul } from '../js/robots.js';
import { BLUEPRINTS, RECIPES } from '../js/craft.js';
import { bpWhere } from '../js/places.js';
import { ITEMS, AMMO, MAX_HP } from '../js/items.js';
import { BUILD, PLATES, safeCost, needCls, status, verdict, openings } from '../js/shelter.js';
import { NEEDS } from '../js/needs.js';
import { BAG_CELLS } from '../js/player.js';
import { floorY } from '../js/consts.js';
import { FOLK, JOBS, havens, jobPlace } from '../js/npc.js';

let failed = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failed++; console.log('  FAIL', msg); } };

// ------------------------------------------------------------------------------------------------ 1. мир
for (const seed of [1, 2, 7]) {
  const sp = specials(seed);
  for (const zone of [2, 3]) {
    const Z = ZONES[zone], here = sp.filter((x) => x.zone === zone), uses = new Set(here.map((x) => x.use));
    ok(here.length >= 12 && here.every((x) => zoneOf(x.qz) === zone && useZone(x.use) === zone), `seed ${seed}: ${Z.name} has its own buildings (${here.length}: ${[...uses].join(', ')})`);
    // кварталы района: дома и их вид
    let tall = 0, low = 0, trees = 0, n = 0;
    for (let qz = Z.z0; qz <= Z.z1; qz++) for (let qx = DISTRICT.x0; qx <= DISTRICT.x1; qx++) {
      const q = quarter(seed, qx, qz);
      n++; trees += q.trees.length;
      for (const b of q.buildings) { if (b.floors >= 8) tall++; if (b.floors <= 2) low++; }
      ok(q.zone === zone, `seed ${seed}: quarter ${qx},${qz} belongs to ${Z.name}`);
    }
    if (zone === 2) ok(tall >= n, `seed ${seed}: the Glass mile has towers — ${tall} of eight floors and more in ${n} quarters`);
    else ok(low >= n * 3 && tall === 0, `seed ${seed}: Foundry row is low halls (${low} of one or two floors, ${tall} towers)`);
    ok(trees / n < 20, `seed ${seed}: ${Z.name} is bare (${(trees / n).toFixed(1)} trees and bushes a quarter; the quiet blocks have 50 and more)`);
    // директор: во дворе квартала своего района, не в доме
    const B = bossSpot(seed, zone);
    ok(!!B && zoneOf(B.qz) === zone && B.qz < Z.z1, `seed ${seed}: the ${Z.name} director has a yard deeper than the first row`);
    if (B) ok(!quarter(seed, B.qx, B.qz).buildings.some((b) => { const f = footprint(b, 1); return B.x > f[0] && B.x < f[1] && B.z > f[2] && B.z < f[3]; }), `seed ${seed}: the director stands outside the houses`);
    const ys = yardSpawns(seed, quarter(seed, B.qx, B.qz));
    ok(ys.filter((s) => s.kind === `director${zone}`).length === 1 && ys.filter((s) => s.kind === (zone === 2 ? 'enforcer' : 'hulk')).length >= RCFG.boss.escort[zone - 2], `seed ${seed}: the director has an escort`);
  }
  // машины районов: патрули своего класса, на крышах башен — стрелки, в промзоне — рои клещей
  const ps = patrolSpawns(seed);
  ok(ps.some((p) => p.kind === 'enforcer') && ps.some((p) => p.kind === 'hulk'), `seed ${seed}: enforcers walk the Glass mile, hulks — Foundry row`);
  let perch = 0, ticks = 0, high = 0;
  for (const zone of [2, 3]) {
    const Z = ZONES[zone];
    for (let qz = Z.z0; qz <= Z.z1; qz++) for (let qx = DISTRICT.x0; qx <= DISTRICT.x1; qx++) {
      for (const s of yardSpawns(seed, quarter(seed, qx, qz))) {
        if (s.kind === 'marksman') { perch++; if (s.y >= floorY(6)) high++; }
        if (s.kind === 'tick') ticks++;
      }
    }
  }
  ok(perch >= 5 && high === perch, `seed ${seed}: marksmen sit on tower roofs (${perch}, ${high} above the sixth floor)`);
  ok(ticks >= 12, `seed ${seed}: tick swarms in Foundry row (${ticks})`);
  // чертежи района: где лежат — и правда там, в сейфе или на столе
  for (const bp of ['core', 'tungsten']) {
    const w = bpWhere(seed, bp), zone = bp === 'core' ? 2 : 3;
    ok(w.length >= 1 && w.every((x) => x && x.zone === zone), `seed ${seed}: the ${BLUEPRINTS[bp].name} blueprint lies in ${ZONES[zone].name}`);
    const town = new Town(seed);
    for (const x of w) {
      const plan = town.plan(x.id);
      let found = 0;
      for (const u of plan.units) if (u.use) { for (const s of buildUnit(plan, u).spots) if (s.item === `bp:${bp}`) found++; if (u.safe && u.extra.some((e) => e.id === `bp:${bp}`)) found++; }
      ok(found >= 1, `seed ${seed}: ${BLUEPRINTS[bp].name} is really in ${x.use} ${x.id}`);
    }
  }
  // выжившие дальних районов живут в своих районах, их дела — там же
  const hv = havens(seed);
  for (const who of ['marek', 'hollis']) ok(hv.has(who) && zoneOf(hv.get(who).qz) === FOLK[who].zone, `seed ${seed}: ${who} lives in ${ZONES[FOLK[who].zone].name}`);
  for (const id of ['m2', 'm3', 'h2', 'h3']) { const p = jobPlace(seed, id); ok(!!p && zoneOf(Math.round(p.z / 96)) === FOLK[JOBS[id].who].zone, `seed ${seed}: ${id} is in its district`); }
}

// таблицы: патроны сердечника, вольфрам — только винтовочный калибр, рецепты ведут к ним
ok(AMMO.ammo9c.pen === 2 && AMMO.ammo76c.pen === 2 && AMMO.ammo76t.pen === 3 && !Object.values(AMMO).some((a) => a.cal === '9' && a.pen >= 3), 'class 2 rounds in both calibres, class 3 — rifle only');
ok(RECIPES.some((r) => r.out === 'ammo9c' && r.bp === 'core') && RECIPES.some((r) => r.out === 'ammo76t' && r.bp === 'tungsten' && r.cost.tungsten), 'cored rounds need the core blueprint, tungsten rounds — the tungsten one and tungsten');
ok(ROBOTS.enforcer.armor === 2 && ROBOTS.hulk.armor === 3 && ROBOTS.tick.armor === 1, 'district classes: enforcer 2, hulk 3, ticks 1');
ok(penMul(1, 2) === 0.2 && penMul(0, 2) < 0.05 && penMul(2, 3) === 0.2, 'jacketed rounds do a fifth to class 2, lead a twenty-fifth; cored — a fifth to class 3');

// ------------------------------------------------------------------------------------------------ 2. бой
console.log('\n— the fight bot, district by district');
const N = 30;
const R = {
  leadEnf: series('pistol, lead, vs enforcer', 'pistol', [['enforcer', 24]], { rounds: 40 }, N),
  jackEnf: series('pistol, jacketed, vs enforcer', 'pistol', [['enforcer', 24]], { rounds: 40, ammo: 'ammo9j' }, N),
  coreEnf: series('pistol, cored, vs enforcer', 'pistol', [['enforcer', 24]], { rounds: 40, ammo: 'ammo9c' }, N),
  coreTwo: series('carbine, cored, vs two enforcers', 'carbine', [['enforcer', 24], ['enforcer', 25.5]], { rounds: 50, ammo: 'ammo76c' }, N),
  jackMark: series('rifle, jacketed, vs marksman 60 m', 'rifle', [['marksman', 60]], { rounds: 20, ammo: 'ammo76j' }, N),
  coreMark: series('rifle, cored, vs marksman 60 m', 'rifle', [['marksman', 60]], { rounds: 20, ammo: 'ammo76c' }, N),
  coreHulk: series('rifle, cored, vs hulk', 'rifle', [['hulk', 26]], { rounds: 40, ammo: 'ammo76c' }, N),
  tungHulk: series('rifle, tungsten, vs hulk', 'rifle', [['hulk', 26]], { rounds: 40, ammo: 'ammo76t' }, N),
  tungHulkL: series('carbine, tungsten, launcher first', 'carbine', [['hulk', 26]], { rounds: 40, ammo: 'ammo76t', nodes: true }, N),
  jackTicks: series('pistol, jacketed, vs four ticks', 'pistol', [['tick', 16], ['tick', 17], ['tick', 18], ['tick', 19]], { rounds: 40, ammo: 'ammo9j' }, N),
  bladeTicks: series('steel blade vs four ticks', 'blade', [['tick', 16], ['tick', 17], ['tick', 18], ['tick', 19]], {}, N),
  dir2body: series('carbine, cored, director 2 — body', 'carbine', [['director2', 30]], { rounds: 90, ammo: 'ammo76c' }, N),
  dir2jack: series('carbine, jacketed, director 2 — nodes', 'carbine', [['director2', 30]], { rounds: 90, ammo: 'ammo76j', nodes: true }, N),
  dir2core: series('carbine, cored, director 2 — nodes', 'carbine', [['director2', 30]], { rounds: 90, ammo: 'ammo76c', nodes: true }, N),
  dir3core: series('carbine, cored, director 3 — nodes', 'carbine', [['director3', 30]], { rounds: 90, ammo: 'ammo76c', nodes: true }, N),
  dir3tung: series('rifle, tungsten, director 3 — nodes', 'rifle', [['director3', 30]], { rounds: 90, ammo: 'ammo76t', nodes: true }, N),
};
ok(R.leadEnf.win === 0 && R.jackEnf.win <= 3, `the Glass mile: lead and jacketed rounds do not take an enforcer (${R.leadEnf.win}, ${R.jackEnf.win} of ${N})`);
ok(R.coreEnf.win >= N * 0.8, `cored rounds do (${R.coreEnf.win} of ${N})`);
ok(R.coreTwo.win >= N * 0.6, `a carbine with cored rounds takes a pair of enforcers more often than not (${R.coreTwo.win} of ${N})`);
ok(R.jackMark.win <= 2 && R.coreMark.win >= N * 0.3, `a marksman at 60 m: cored rounds only, and it is hard (${R.jackMark.win}, ${R.coreMark.win} of ${N})`);
ok(R.coreHulk.win === 0 && R.tungHulk.win >= N * 0.9, `Foundry row: a hulk takes tungsten (${R.coreHulk.win} with cored, ${R.tungHulk.win} with tungsten)`);
ok(R.jackTicks.win >= N * 0.6 && R.jackTicks.hp < 75, `ticks: class 1, but a swarm costs health (${R.jackTicks.win} of ${N}, ${R.jackTicks.hp.toFixed(0)} left)`);
ok(R.bladeTicks.win >= R.jackTicks.win, 'a steel blade handles ticks no worse than a pistol');
ok(R.dir2body.win === 0, 'a director does not take damage while a node holds');
ok(R.dir2core.win >= N * 0.6 && R.dir2jack.win <= N * 0.2, `the Glass mile director comes apart by nodes, with cored rounds (${R.dir2core.win}; jacketed ${R.dir2jack.win})`);
ok(R.dir3tung.win >= N * 0.6 && R.dir3core.win === 0, `the Foundry director — with tungsten only (${R.dir3tung.win}; cored ${R.dir3core.win})`);

// ------------------------------------------------------------------------------------------------ 3. экономика
// Модель дня (час игры — NEEDS.hour с, светло с 5 до 21). Игрок идёт пешком (WALK 3.4 м/с), обходя патрули:
// в среднем 2 м/с по прямой. Ходит он по зданиям с вывесками (там и лежит добро района): одно — за час игры.
// Встречи: на каждый проход через район 1 — патруль из двух стражей с вероятностью P1 (обойти удаётся не
// всегда); в районе 2 бой с силовиком, от которого не уйти, — раз в пять часов. Расход патронов на машину — из
// боя выше; с силовика падает то, что в его drops. Счёт — в патронах: сердечник, найденный или сделанный из
// листа стали на прессе (лист — шесть патронов), против истраченных патронов (оболочечные в пути — тоже, один
// к одному). Без передового убежища ночевать в районе 2 негде: светлое время минус дорога туда и обратно и
// полчаса запаса. С убежищем — весь день там, вечером домой — в соседний квартал.
console.log('\n— the economy bot: a run to the Glass mile');
const town = new Town(1), Z2 = ZONES[2];
let shops = 0, cored = 0, sheets = 0;
for (let qz = Z2.z0; qz <= Z2.z1; qz++) for (let qx = DISTRICT.x0; qx <= DISTRICT.x1; qx++) {
  for (const b of quarter(1, qx, qz).buildings) {
    const plan = town.plan(b.id);
    for (const u of plan.units) {
      if (u.kind !== 'shop' || u.state === 'burnt') continue;
      shops++;
      const add = (id, n) => { if (id === 'ammo9c' || id === 'ammo76c') cored += n; if (id === 'sheet') sheets += n; };
      for (const s of buildUnit(plan, u).spots) add(s.item, s.n);
      if (u.safe) for (const [id, n] of u.safe.loot) add(id, n);
    }
  }
}
const SHEET = RECIPES.find((r) => r.out === 'ammo9c').n / RECIPES.find((r) => r.out === 'ammo9c').cost.sheet;
const perShop = (cored + sheets * SHEET) / shops;
const drop = ROBOTS.enforcer.drops.reduce((a, [id, n, p]) => a + (id === 'ammo9c' ? n * p : id === 'sheet' ? n * p * SHEET : 0), 0);
const home = { z: -1 * 96 }, mid2 = (Z2.z0 + Z2.z1) / 2 * 96, dist = Math.abs(mid2 - home.z), V = 2, travelH = dist / V / NEEDS.hour;
const DAY = 21 - 5, SEARCH = 1, P1 = 0.6, ENC2 = 1 / 5;
const jackPerCross = P1 * 2 * R.coreTwo.shots;            // пара стражей оболочечными: порядок — как пара силовиков сердечником
const rate = perShop / SEARCH - ENC2 * (R.coreEnf.shots - drop);      // патронов в час работы в районе 2
const dayNo = () => { const h = DAY - 2 * travelH - 0.5; return { h, net: h * rate - 2 * jackPerCross }; };
const dayYes = () => { const h = DAY - 1; return { h, net: h * rate }; };
const d0 = dayNo(), d1 = dayYes();
// передовое убежище: доски, гвозди, засов и стальная обшивка на щиты и дверь (needCls(2) = 1) — из района 1
const OWN = 8;      // клеток своего в сумке: оружие, патроны, вода, еда, аптечка, бинты
const WINS = 4, setup = safeCost(WINS, true, 2), setupCells = Object.entries(setup).reduce((a, [id, n]) => a + Math.ceil(n / ITEMS[id].stack), 0);
const trips = Math.ceil(setupCells / (BAG_CELLS - OWN)), payback = Math.ceil((trips * 2 * jackPerCross) / Math.max(0.1, d1.net));
console.log(`  district 2: ${shops} rooms under signs, ${perShop.toFixed(1)} cored rounds in each (found, or pressed from its sheet metal)`);
console.log(`  an enforcer that could not be avoided: ${R.coreEnf.shots.toFixed(1)} cored rounds, ${drop.toFixed(1)} back from the wreck; ${rate.toFixed(2)} rounds an hour of work`);
console.log(`  the walk: ${Math.round(dist)} m, ${travelH.toFixed(1)} h of the game each way; ${jackPerCross.toFixed(1)} jacketed rounds a crossing of the Old market`);
console.log(`  without a forward shelter: ${d0.h.toFixed(1)} h there, ${d0.net >= 0 ? '+' : ''}${d0.net.toFixed(1)} rounds a day`);
console.log(`  with one: ${d1.h.toFixed(1)} h there, ${d1.net >= 0 ? '+' : ''}${d1.net.toFixed(1)} rounds a day`);
console.log(`  to set it up: ${Object.entries(setup).map(([id, n]) => `${n} ${ITEMS[id].name.toLowerCase()}`).join(', ')} — ${setupCells} cells, ${trips} trip${trips > 1 ? 's' : ''} from district 1; pays back in about ${payback} day${payback > 1 ? 's' : ''}`);
ok(d0.net <= 0.2 * d1.net, `without a forward shelter a day on the Glass mile does not pay (${d0.net.toFixed(1)} rounds against ${d1.net.toFixed(1)} with one)`);
ok(d1.net > 5 && payback <= 7, `with one it does, and pays back within a week (${payback} days)`);
ok(setup.sheet >= WINS * 2 && trips <= 3, `the forward shelter is set up from what district 1 gives: ${setup.sheet} sheets, ${trips} trips`);
// сама цепочка правил: в районе 2 щиты без стали — не убежище
const st0 = status({ threats: 0, open: WINS, shields: WINS, door: true, bed: true, need: needCls(2), armoured: 0 });
const st1 = status({ threats: 0, open: WINS, shields: WINS, door: true, bed: true, need: needCls(2), armoured: WINS + 1 });
ok(!st0.safe && st1.safe && needCls(0) === 0 && needCls(1) === 0 && needCls(3) === 2, 'a far shelter is safe only with plated shields and door: steel on the Glass mile, reinforced in Foundry row');
ok(PLATES[2].cls === 2 && PLATES[3].cls === 3 && BUILD.plate3.cost.tungsten, 'reinforced plate is class 2, armour plate (tungsten) — class 3');

console.log(failed ? `${failed} of ${checks} checks FAILED` : `all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
