// Проверки стадии 3: правила убежища, шкалы, время суток, рецепты, разбор мебели, задания, стекло в физике.
// Запуск из корня репозитория: node holdout/test/shelter.mjs [зерно…]. Без зависимостей.
import { quarter, DISTRICT } from '../js/citygen.js';
import { planBuilding, furnishUnit } from '../js/bldgen.js';
import { FURN } from '../js/furn.js';
import { LOOT } from '../js/loot.js';
import { ITEMS, TOOLS, WEAPONS } from '../js/items.js';
import { buildFrame, buildUnit, buildSite } from '../js/citymesh.js';
import { Solids } from '../js/phys.js';
import { SH, BUILD, MEND, WHY, structDamage, openings, verdict, status, safeCost, lacking } from '../js/shelter.js';
import { NEEDS, FOOD, Needs, daylight, isNight, clockText } from '../js/needs.js';
import { RECIPES, AT, DISMANTLE, PRY, pryGive, BEDS, canMake, whereFrom, UPS } from '../js/craft.js';
import { WEAR } from '../js/wear.js';
import { QUESTS, currentQuest } from '../js/quests.js';
import { ROBOTS } from '../js/robots.js';

let failed = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failed++; if (failed <= 25) console.log('  FAIL', msg); } };
const seeds = process.argv.slice(2).map(Number).filter((n) => n > 0);
if (!seeds.length) seeds.push(1, 2, 7);

// --- каждое помещение района: годится или отклонено с причиной; проёмы — там, где окна каркаса
for (const seed of seeds) {
  const stat = { units: 0, ok: 0, why: {}, open: {}, bed: 0 };
  for (let qx = DISTRICT.x0; qx <= DISTRICT.x1; qx++) for (let qz = DISTRICT.z0; qz <= DISTRICT.z1; qz++) {
    const deep = qx === 0 && qz === 0;      // свой квартал — с каркасом и мебелью, остальные — по плану
    for (const b of quarter(seed, qx, qz).buildings) {
      const plan = planBuilding(b, seed), panes = deep ? buildFrame(plan).panes : null;
      for (const u of plan.units) {
        stat.units++;
        const v = verdict(u);
        ok(typeof v.ok === 'boolean' && (v.ok ? v.why === '' : !!WHY[v.why]), `${u.key}: verdict has a reason`);
        if (!v.ok) { stat.why[v.why] = (stat.why[v.why] || 0) + 1; continue; }
        stat.ok++;
        const ops = openings(plan, u);
        stat.open[ops.length] = (stat.open[ops.length] || 0) + 1;
        ok(ops.length >= 1 && ops.length <= SH.maxOpen, `${u.key}: 1…${SH.maxOpen} openings (${ops.length})`);
        ok(new Set(ops.map((o) => o.id)).size === ops.length, `${u.key}: opening ids are unique`);
        for (const o of ops) {
          ok(Math.abs(o.nx) + Math.abs(o.nz) === 1, `${u.key} ${o.id}: outward normal is a unit axis`);
          const [x0, x1, y0, y1, z0, z1] = o.box;
          ok(x1 > x0 && y1 > y0 && z1 > z0 && Math.min(x1 - x0, z1 - z0) < 0.1 && Math.max(x1 - x0, z1 - z0) > 0.5, `${u.key} ${o.id}: the shield is a thin slab`);
          // щит закрывает стекло: стекло окна лежит сразу за ним снаружи, в тех же пределах
          if (panes && o.kind !== 'bdoor') {
            const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, cy = (y0 + y1) / 2;
            const p = panes.find((g) => {
              const dx = (g[0] + g[1]) / 2 - cx, dz = (g[4] + g[5]) / 2 - cz, out = dx * o.nx + dz * o.nz, side = Math.abs(dx * o.nz) + Math.abs(dz * o.nx);
              return out > 0.05 && out < 0.3 && side < 0.05 && Math.abs((g[2] + g[3]) / 2 - cy) < 0.05;
            });
            ok(!!p, `${u.key} ${o.id}: a glass pane stands in the opening`);
            if (p) ok(Math.abs((p[3] - p[2]) - o.h) < 0.05, `${u.key} ${o.id}: the shield is as tall as the pane`);
          }
        }
        if (deep) {
          const furn = furnishUnit(plan, u), bed = furn.some((f) => BEDS.includes(f.id));
          if (bed) stat.bed++;
          const cost = safeCost(ops.length, bed);
          ok(cost.wood >= BUILD.shield.cost.wood * ops.length && cost.nails > 0 && cost.iron === BUILD.door.cost.iron, `${u.key}: SAFE cost adds up`);
          // своя мебель одна почти закрывает нужду в досках: дом не требует таскать доски издалека
          let wood = 0; for (const f of furn) { const d = DISMANTLE[f.id]; if (d && !BEDS.includes(f.id)) wood += d.give.wood || 0; }
          if (u.kind === 'apt' && u.state !== 'looted') ok(wood >= cost.wood * 0.5, `${u.key}: its own furniture holds half the boards it needs (${wood} of ${cost.wood})`);
        }
      }
    }
  }
  ok(stat.ok > stat.units * 0.7, `seed ${seed}: most places can be held (${stat.ok} of ${stat.units})`);
  console.log(`seed ${seed}: ${stat.units} places, ${stat.ok} can be held; rejected ${JSON.stringify(stat.why)}; openings ${JSON.stringify(stat.open)}; with a bed or a sofa (quarter 0,0) ${stat.bed}`);
}

// --- SAFE достижимо из того, что лежит в двух кварталах: гвозди, железо, ткань, молоток — в тайниках, доски — в мебели
for (const seed of seeds) {
  const have = {};
  const add = (id, n) => { have[id] = (have[id] || 0) + n; };
  for (const [qx, qz] of [[0, 0], [0, -1]]) {
    for (const s of buildSite(seed, qx, qz).spots) add(s.item, s.n);
    for (const b of quarter(seed, qx, qz).buildings) {
      const plan = planBuilding(b, seed);
      for (const s of buildFrame(plan).spots) add(s.item, s.n);
      for (const u of plan.units) {
        if (u.state === 'locked') continue;
        for (const s of buildUnit(plan, u).spots) add(s.item, s.n);
        for (const f of furnishUnit(plan, u)) if (DISMANTLE[f.id]) for (const [id, n] of Object.entries(pryGive(f.id, 'hammer'))) add(id, n);
      }
    }
  }
  const worst = safeCost(SH.maxOpen, false);
  ok(lacking(worst, (id) => have[id] || 0).length === 0, `seed ${seed}: two quarters hold enough for the costliest shelter (${JSON.stringify(lacking(worst, (id) => have[id] || 0))})`);
  ok((have.hammer || 0) >= 3, `seed ${seed}: hammers lie about (${have.hammer || 0})`);
  // (вещей в квартирах стало вчетверо меньше: запас гвоздей — вдвое против самого дорогого убежища, и это без лома)
  ok((have.nails || 0) >= worst.nails * 2, `seed ${seed}: nails are not a bottleneck over two quarters (${have.nails})`);
  // кирпич для печи — только в завалах на дорогах: в своём квартале или в соседних
  for (const [qx, qz] of [[-1, 0], [1, 0], [-1, -1], [1, -1]]) for (const s of buildSite(seed, qx, qz).spots) if (s.item === 'brick') add('brick', s.n);
  // пресс и стальная обшивка — из района 1 (оружейные части, листовая сталь): в тихих кварталах их и не должно быть
  for (const [k, def] of Object.entries(BUILD)) if (k !== 'press' && k !== 'plate' && k !== 'plate2' && k !== 'plate3' && !def.bp) ok(lacking(def.cost, (id) => have[id] || 0).length === 0, `seed ${seed}: materials for ${k} exist nearby`);
}

// --- что строят
for (const [k, d] of Object.entries(BUILD)) {
  for (const id of Object.keys(d.cost)) ok(ITEMS[id] && ITEMS[id].group === 'mat', `build ${k}: ${id} is a material`);
  ok((d.hits >= 1 || (d.hits === 0 && ['ground', 'plate', 'stick', 'wire'].includes(d.where))) && d.name && d.about, `build ${k}: blows, name, text`);
  ok(['opening', 'door', 'floor', 'balcony', 'ground', 'plate', 'stick', 'wire'].includes(d.where), `build ${k}: where`);
  if (d.where === 'floor' || d.where === 'balcony') ok(d.size && d.size.every((v) => v > 0 && v <= 2), `build ${k}: size`);
  if (d.hp) ok(d.cls === 0, `build ${k}: plank class`);
}
for (const id of Object.keys(MEND)) ok(ITEMS[id], `mend: ${id}`);
ok(structDamage(8, 0, 0) === 8 && structDamage(8, 1, 0) === 40 && structDamage(8, 0, 2) === 8, 'structure damage: ×5 per machine class above the shield');
// щит и засов держат машину нулевого класса заметное время, но не вечно
{
  const c = ROBOTS.crawler, d = ROBOTS.drone;
  const blowsDoor = Math.ceil(BUILD.door.hp / structDamage(c.dmg, c.cls || 0, 0)), blowsShield = Math.ceil(BUILD.shield.hp / structDamage(d.dmg, d.cls || 0, 0));
  ok(blowsDoor >= 8 && blowsDoor <= 30, `a crawler needs 8…30 blows for a barred door (${blowsDoor})`);
  ok(blowsShield >= 8 && blowsShield <= 30, `a drone needs 8…30 pecks for a shield (${blowsShield})`);
}
{
  const s0 = status({ threats: 1, open: 4, shields: 0, door: false, bed: false });
  ok(!s0.safe && s0.steps.length === 4 && s0.steps.every((s) => !s.done), 'status: nothing done');
  ok(!status({ threats: 0, open: 4, shields: 3, door: true, bed: true }).safe, 'status: one window open — not safe');
  ok(!status({ threats: 0, open: 4, shields: 4, door: false, bed: true }).safe, 'status: no bar — not safe');
  ok(!status({ threats: 0, open: 4, shields: 4, door: true, bed: false }).safe, 'status: no bed — not safe');
  ok(!status({ threats: 2, open: 4, shields: 4, door: true, bed: true }).safe, 'status: a machine inside — not safe');
  ok(status({ threats: 0, open: 4, shields: 4, door: true, bed: true }).safe, 'status: all four — SAFE');
  const c = safeCost(5, true), c2 = safeCost(5, false);
  ok(c.cloth === MEND.cloth && c2.cloth === BUILD.bed.cost.cloth && c2.wood === c.wood + BUILD.bed.cost.wood, 'a found bed is cheaper than a new one');
  ok(JSON.stringify(lacking({ wood: 5, nails: 2 }, (id) => (id === 'wood' ? 3 : 9))) === '[["wood",2]]', 'lacking lists the shortfall');
}

// --- шкалы и время
{
  // сутки без еды и воды, пятая часть времени бегом: шкалы пустеют, здоровья это не касается — только сил
  const n = new Needs();
  ok(n.weak().n === 0 && n.weak().run && n.weak().spread === 1 && n.weak().power === 1, 'fed and watered: no weakness');
  for (let i = 0; i < 24 * 60; i++) n.step(1 / 60, { run: 0.2 });
  ok(n.food > 10 && n.water > 5, `a day without food or water does not empty the scales from the start (food ${n.food.toFixed(0)}, water ${n.water.toFixed(0)})`);
  for (let i = 0; i < 24 * 60; i++) n.step(1 / 60, {});
  ok(n.food === 0 && n.water === 0, 'two days without food or water empty both');
  const wk = n.weak();
  ok(wk.n === 2 && !wk.run && wk.spread > 2 && wk.power < 0.6, `both empty: no running, the gun wanders, blows are weak (${wk.spread.toFixed(2)}, ${wk.power.toFixed(2)})`);
  const w1 = new Needs({ food: 0, water: 50 }).weak();
  ok(w1.n === 1 && !w1.run && w1.spread === NEEDS.weak.spread && w1.power === NEEDS.weak.power, 'one empty: one step of weakness');
  ok(new Needs({ food: 0.5, water: 0.5 }).weak().run, 'a little left is enough to run');
  for (let i = 0; i < 24 * 60; i++) n.step(1 / 60, {});
  ok(n.speed() === 0.7 && n.energy === 0, 'no sleep for three days: the slowest walk');
  // банка и бутылка в сутки держат шкалы
  const m = new Needs();
  for (let h = 0; h < 24; h++) { m.step(1, { run: 0.1 }); if (h === 12) { m.eat('can'); m.eat('water'); } }
  ok(m.food > 50 && m.water > 40, `a can and a bottle a day keep you going (food ${m.food.toFixed(0)}, water ${m.water.toFixed(0)})`);
  ok(m.day === 2 && Math.abs(m.hour - 8) < 1e-9, 'a day later it is 08:00 of day two');
  // сон
  const s = new Needs({ food: 60, water: 60, energy: 20, t: 22 });
  ok(s.canSleep(), 'night: can sleep');
  const r = s.sleep();
  ok(Math.abs(r.hours - 9) < 1e-9 && r.hp === NEEDS.sleepHp && s.energy === 100 && Math.abs(s.hour - NEEDS.wake) < 1e-9 && s.day === 2, 'sleep from 22:00 ends at 07:00, full energy');
  ok(s.food > 40 && s.water > 40, 'asleep the scales drain at half speed');
  ok(!new Needs({ energy: 90, t: 12 }).canSleep() && new Needs({ energy: 40, t: 12 }).canSleep() && new Needs({ energy: 90, t: 19.5 }).canSleep() && new Needs({ energy: 90, t: 24 + 3 }).canSleep(), 'sleep: evening, night or tired');
  const hungry = new Needs({ food: 0, water: 0, energy: 10, t: 23 }), rh = hungry.sleep();
  ok(rh.hp === NEEDS.sleepHp, 'sleeping hungry heals the same: hunger takes strength, not health');
  ok(new Needs({ t: 13, energy: 30 }).sleep().hours === 10, 'a daytime sleep is capped at ten hours');
  // что съесть
  const b = new Needs({ food: 20, water: 80 }), stock = { can: 1, water: 1, dwater: 1 };
  ok(b.best((id) => stock[id] || 0) === 'can', 'hungry: the can first');
  const t = new Needs({ food: 80, water: 20 });
  ok(t.best((id) => stock[id] || 0) === 'water', 'thirsty: clean water before dirty');
  ok(t.best((id) => (id === 'dwater' ? 1 : 0)) === 'dwater', 'thirsty with nothing else: dirty water');
  ok(new Needs({ food: 95, water: 95 }).best(() => 1) === null, 'full: nothing');
  ok(t.eat('brick') === null && t.eat('water').water === 40 && t.water === 60, 'eating moves the scales');
  for (const id of Object.keys(FOOD)) ok(ITEMS[id] && ITEMS[id].group === 'food', `food ${id} is an item`);
  for (const [id, d] of Object.entries(ITEMS)) if (d.group === 'food') ok(FOOD[id] || id === 'grain', `food item ${id} can be eaten or cooked`);
  // сутки
  ok(daylight(12) === 1 && daylight(0) === 0 && daylight(23) === 0 && daylight(4) === 0 && daylight(8) === 1, 'day and night');
  ok(daylight(5.75) > 0.4 && daylight(5.75) < 0.6 && daylight(20.25) > 0.4 && daylight(20.25) < 0.6 && daylight(36) === 1 && daylight(-1) === 0, 'dusk and dawn, any hour wraps');
  let mono = true; for (let h = 5; h < 6.5; h += 0.05) if (daylight(h + 0.05) < daylight(h)) mono = false;
  ok(mono, 'dawn only brightens');
  ok(isNight(22) && !isNight(10) && clockText(8) === '08:00' && clockText(24 + 21.5) === '21:30' && clockText(7.99) === '07:50', 'clock text');
  ok(Math.abs(24 * NEEDS.hour - 3600) < 1e-9, 'a game day is an hour');
  const j = new Needs(JSON.parse(JSON.stringify(new Needs({ food: 12.34, water: 5, energy: 77, t: 30.5 }))));
  ok(Math.abs(j.food - 12.3) < 1e-9 && j.t === 30.5 && j.day === 2, 'needs survive a save');
}

// --- рецепты и разбор
{
  const ids = new Set();
  for (const r of RECIPES) {
    ok(!ids.has(r.id), `recipe ${r.id}: unique`); ids.add(r.id);
    ok(AT[r.at], `recipe ${r.id}: station`);
    for (const [id, n] of Object.entries(r.cost)) ok(ITEMS[id] && n > 0, `recipe ${r.id}: ingredient ${id}`);
    if (r.repair) ok((WEAPONS[r.repair] && WEAPONS[r.repair].dur > 0) || TOOLS[r.repair] || (WEAR[r.repair] && WEAR[r.repair].dur > 0), `recipe ${r.id}: repairs something that wears`);
    else if (r.up) ok(UPS[r.up] && UPS[r.up].cells > 0, `recipe ${r.id}: an upgrade that exists`);
    else ok(ITEMS[r.out] && r.n >= 1, `recipe ${r.id}: makes an item`);
    ok(canMake(r, () => 99) && !canMake(r, () => 0), `recipe ${r.id}: canMake`);
  }
  // оружие — только самодельное; у всего, что изнашивается, есть починка
  for (const r of RECIPES) if (r.out && ITEMS[r.out].group === 'weapon') ok(WEAPONS[r.out].slot === 'hand' && WEAPONS[r.out].kind !== 'gun', `recipe ${r.id}: firearms are never made`);
  for (const id of [...Object.keys(TOOLS), ...Object.keys(WEAPONS).filter((k) => WEAPONS[k].slot === 'hand' && k !== 'club')]) ok(RECIPES.some((r) => r.repair === id), `${id}: can be repaired`);
  for (const id of Object.keys(TOOLS)) ok(TOOLS[id].dur > 50 && ITEMS[id] && RECIPES.some((r) => r.out === id), `tool ${id}: wears, can be made`);
  // печь всегда сжигает дерево; кипячение не теряет воду
  for (const r of RECIPES) if (r.at === 'stove') ok(r.cost.wood >= 1, `recipe ${r.id}: the stove burns wood`);
  const boil = RECIPES.find((r) => r.id === 'boil');
  ok(boil.n === boil.cost.dwater, 'boiling gives as much water as went in');
  for (const [id, d] of Object.entries(DISMANTLE)) {
    ok(FURN[id], `dismantle ${id}: furniture exists`);
    ok(d.blows >= 1 && d.blows <= 8 && Object.keys(d.give).length > 0, `dismantle ${id}: blows and yield`);
    for (const [k, n] of Object.entries(d.give)) ok(ITEMS[k] && ITEMS[k].group === 'mat' && n > 0, `dismantle ${id}: gives ${k}`);
    const h = pryGive(id, 'hammer'), c = pryGive(id, 'crowbar');
    ok(!h.nails && !h.screws && JSON.stringify(c) === JSON.stringify(d.give), `dismantle ${id}: a hammer bends the nails, a crowbar saves all`);
  }
  ok(PRY.hammer.blows > PRY.crowbar.blows, 'a crowbar is faster than a hammer');
  for (const id of BEDS) ok(FURN[id], `bed ${id}: furniture exists`);
  // у каждой вещи есть источник: тайник, рецепт или разбор
  for (const id of Object.keys(ITEMS)) ok(whereFrom(id).length > 0, `${id}: the card says where it comes from`);
  for (const t of Object.values(LOOT)) for (const x of t.items) ok(ITEMS[x[0]], `loot: ${x[0]} is an item`);
  ok(whereFrom('wood').some((l) => /hammer/.test(l)) && whereFrom('nails').some((l) => /crowbar/i.test(l) && !/hammer/.test(l)), 'the item card says which tool gets boards and which gets nails');
}

// --- задания: цепочка идёт по порядку и доходит до конца
{
  const s = { visited: 0, hammer: false, home: false, threats: 0, open: 4, shields: 0, door: false, bed: false, slept: 0, bench: false };
  const want = ['search', 'hammer', 'home', 'shields', 'door', 'bed', 'sleep', 'bench'], got = [];
  const steps = [() => { s.visited = 1; }, () => { s.hammer = true; }, () => { s.home = true; }, () => { s.shields = 4; }, () => { s.door = true; }, () => { s.bed = true; }, () => { s.slept = 1; }, () => { s.bench = true; }];
  for (const st of steps) { got.push(currentQuest(s).id); st(); }
  ok(JSON.stringify(got) === JSON.stringify(want), `quests go in order (${got.join(' ')})`);
  ok(currentQuest(s) === null, 'the chain ends');
  ok(currentQuest({ ...s, bench: false, home: true, threats: 2, shields: 0, door: false, bed: false, slept: 0 }).id === 'clear', 'a machine inside: clear it first');
  ok(QUESTS.every((q) => q.text.length <= 28 && q.hint), 'quest lines fit the chip and carry a hint');
}

// --- стекло: тело не пускает, взгляд и пулю — да
{
  const s = new Solids();
  s.add({ x0: -1, x1: 1, y0: 0, y1: 2, z0: 4.94, z1: 5.06, glass: true });
  s.add({ x0: -1, x1: 1, y0: 0, y1: 2, z0: 8, z1: 8.2 });
  ok(Math.abs(s.ray(0, 1, 0, 0, 0, 1, 20) - 4.94) < 1e-6, 'a body ray stops at the glass');
  ok(Math.abs(s.ray(0, 1, 0, 0, 0, 1, 20, true) - 8) < 1e-6, 'a sight ray passes the glass and stops at the wall');
  ok(s.solidAt(0, 1, 5), 'glass is solid to a body');
}

console.log(failed ? `${failed} of ${checks} checks FAILED` : `all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
