// Бот-экономика стадии 3: сколько вылазок нужно до первого убежища с честной сумкой на 20 клеток.
//
// Бот — новичок: берёт всё, что находит (он ещё не знает, что пригодится), и идёт домой, когда находка не
// лезет в сумку. Дома вываливает всё на пол. Дом — первая подходящая квартира выше первого этажа. После дома
// идёт во двор своего квартала (туда ведёт задание про молоток), потом по квартирам от ближних к дальним; запертые — если ключ уже в связке. С молотком или ломом разбирает мебель там,
// где стоит, пока не хватает досок (молотком — без гвоздей); доски — тоже в сумку. Считаем вылазки, пока дома не наберётся на SAFE и не найдётся молоток.
//
//   node holdout/test/economy.mjs [seed …]
import { Town, buildSite, buildFrame, buildUnit } from '../js/citymesh.js';
import { furnishUnit } from '../js/bldgen.js';
import { toWorldX, toWorldZ } from '../js/citygen.js';
import { Bag } from '../js/player.js';
import { ITEMS } from '../js/items.js';
import { verdict, safeCost, lacking } from '../js/shelter.js';
import { DISMANTLE, BEDS, pryGive } from '../js/craft.js';

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
const QUARTERS = [[0, 0], [0, -1], [-1, 0], [1, 0], [-1, -1], [1, -1]];

export function run(seed, { pry = true, log = false } = {}) {
  const town = new Town(seed), start = town.quarter(0, 0).start;
  // все помещения ближних кварталов: середина, этаж, что лежит
  const units = [];
  for (const [qx, qz] of QUARTERS) for (const b of town.quarter(qx, qz).buildings) {
    const plan = town.plan(b.id);
    for (const u of plan.units) {
      const cu = (u.u0 + u.u1) / 2, cv = (u.v0 + u.v1) / 2;
      units.push({ plan, u, x: toWorldX(b, cu, cv), z: toWorldZ(b, cu, cv), f: u.f });
    }
  }
  const dist = (a, x, z, f = 0) => Math.hypot(a.x - x, a.z - z) + Math.abs(a.f - f) * 6;
  units.sort((a, b) => dist(a, start.x, start.z) - dist(b, start.x, start.z));
  const keys = new Set(), enterable = (e) => e.u.state !== 'locked' || keys.has(`key:${e.u.key}`);
  // (в районе из одноэтажных домов «выше первого этажа» может не найтись рядом — тогда любая подходящая)
  const fit = (e) => e.u.state === 'open' && verdict(e.u).ok && e.u.wins.length <= 7;
  const home = units.slice(0, 60).find((e) => e.f >= 1 && fit(e)) || units.find(fit);
  const furn = furnishUnit(home.plan, home.u), homeFurn = furn, cost = safeCost(home.u.wins.filter((w) => w.kind !== 'sdoor').length, furn.some((f) => BEDS.includes(f.id)));
  units.sort((a, b) => dist(a, home.x, home.z, home.f) - dist(b, home.x, home.z, home.f));
  const stock = {}, bag = new Bag(), seenFrames = new Set();
  const have = (id) => (stock[id] || 0) + bag.count(id);
  const ready = () => lacking(cost, (id) => stock[id] || 0).length === 0 && (stock.hammer || 0) > 0;
  let sorties = 0, apts = 0, done = false, crowbar = false, hammer = false, yard = false, i = 0, pried = 0;
  const dump = () => { for (let k = 0; k < bag.size; k++) { const c = bag.takeAt(k); if (c) stock[c.id] = (stock[c.id] || 0) + c.n; } };
  // взять находку; false — не влезла целиком (пора домой)
  const take = (id, n) => {
    if (id.startsWith('key:')) { keys.add(id); return true; }
    if (id.startsWith('note:')) return true;             // письмо — в журнал, не в сумку
    if (ITEMS[id].group === 'weapon') return true;      // оружие — не в сумку
    return bag.add(id, n) === n;
  };
  const queue = [];        // что осталось забрать в помещении, где сумка переполнилась
  while (!done && sorties < 40) {
    sorties++;
    let full = false;
    while (!full) {
      if (!queue.length) {
        // следующее помещение: дом — первым
        let e = null;
        if (i === 0) { e = home; i = 1; }
        else if (!yard) {
          // задание «найди молоток» ведёт во двор: гаражи, багажники, контейнеры своего квартала
          yard = true; apts++;
          for (const sp of buildSite(seed, 0, 0).spots) queue.push([sp.item, sp.n]);
          continue;
        } else { while (i <= units.length) { const c = units[i - 1]; i++; if (c !== home && enterable(c) && c.u.kind !== undefined) { e = c; break; } } }
        if (!e) { full = true; done = true; break; }
        apts++;
        const bid = e.plan.b.id;
        if (!seenFrames.has(bid)) { seenFrames.add(bid); for (const s of buildFrame(e.plan).spots) queue.push([s.item, s.n]); }
        for (const s of buildUnit(e.plan, e.u).spots) queue.push([s.item, s.n]);
        if (queue.some((q) => q[0] === 'crowbar') || have('crowbar') > 0) crowbar = true;
        if (queue.some((q) => q[0] === 'hammer') || have('hammer') > 0) hammer = true;      // молоток из гаража во дворе — тоже молоток
        const tool = pry && crowbar ? 'crowbar' : hammer ? 'hammer' : null;
        // с инструментом мебель идёт на доски, пока их не хватает (кровать дома не трогаем)
        if (tool) for (const f of e === home ? homeFurn : furnishUnit(e.plan, e.u)) {
          const d = DISMANTLE[f.id];
          if (f.gone || !d || !d.give.wood || (e === home && BEDS.includes(f.id))) continue;
          const lack = lacking(cost, (id) => have(id) + queue.reduce((a, q) => a + (q[0] === id ? q[1] : 0), 0));
          if (!lack.some(([id]) => id === 'wood' || (tool === 'crowbar' && id === 'nails'))) break;
          f.gone = true; pried++;
          for (const [id, n] of Object.entries(pryGive(f.id, tool))) queue.push([id, n]);
        }
      }
      while (queue.length) {
        const [id, n] = queue[0];
        if (!take(id, n)) { full = true; break; }
        queue.shift();
      }
      // хватит ли уже? — тогда домой
      if (lacking(cost, have).length === 0 && have('hammer') > 0) { full = true; done = true; }
    }
    dump();
    // дома, с инструментом: своя мебель идёт на доски, пока их не хватает (сумка тут не нужна)
    const tool = pry && (stock.crowbar || 0) > 0 ? 'crowbar' : (stock.hammer || 0) > 0 ? 'hammer' : null;
    if (tool) for (const f of homeFurn) {
      const d = DISMANTLE[f.id];
      if (f.gone || !d || !d.give.wood || BEDS.includes(f.id)) continue;
      if (!lacking(cost, (id) => stock[id] || 0).some(([id]) => id === 'wood' || (tool === 'crowbar' && id === 'nails'))) break;
      f.gone = true; pried++;
      for (const [id, n] of Object.entries(pryGive(f.id, tool))) stock[id] = (stock[id] || 0) + n;
    }
    if (ready()) done = true;
  }
  if (log) console.log(`seed ${seed}${pry ? '' : ' (hammer only)'}: home ${home.u.key} — ${home.u.wins.length} windows, cost ${JSON.stringify(cost)}; ${sorties} sorties, ${apts} places searched, ${pried} pieces of furniture taken apart; stock wood ${stock.wood || 0}, nails ${stock.nails || 0}, iron ${stock.iron || 0}, cloth ${stock.cloth || 0}, hammer ${stock.hammer || 0}`);
  return { sorties, apts, ok: ready(), cost, pried };
}

if (process.argv[1] && process.argv[1].endsWith('economy.mjs')) {
  const seeds = process.argv.slice(2).map(Number).filter(Boolean);
  const list = seeds.length ? seeds : Array.from({ length: 24 }, (_, k) => k + 1);
  const a = list.map((s) => run(s, { log: true })), b = list.map((s) => run(s, { pry: false, log: true }));
  const mean = (l) => l.reduce((x, y) => x + y.sorties, 0) / l.length, med = (l) => l.map((x) => x.sorties).sort((x, y) => x - y)[Math.floor(l.length / 2)];
  console.log(`crowbar if found: sorties median ${med(a)}, mean ${mean(a).toFixed(1)}, range ${Math.min(...a.map((x) => x.sorties))}…${Math.max(...a.map((x) => x.sorties))}`);
  console.log(`hammer only:      sorties median ${med(b)}, mean ${mean(b).toFixed(1)}, range ${Math.min(...b.map((x) => x.sorties))}…${Math.max(...b.map((x) => x.sorties))}`);
  ok(a.every((x) => x.ok), 'every seed reaches SAFE');
  // цель плана — 4–6 вылазок; бот не пропускает ни одного ящика, живой игрок медленнее, поэтому нижняя граница 3,5
  for (const [l, name] of [[a, 'with a crowbar'], [b, 'with a hammer only']]) ok(mean(l) >= 3.5 && mean(l) <= 6, `mean sorties to the first shelter ${name} is 3.5…6 (got ${mean(l).toFixed(1)})`);
  ok(b.every((x) => x.ok), 'every seed reaches SAFE with a hammer only');
  ok(Math.max(...a.map((x) => x.sorties)) <= 10, 'no seed needs more than ten sorties');
  console.log(fails ? `${fails} checks failed` : 'all checks passed');
  process.exit(fails ? 1 : 0);
}
