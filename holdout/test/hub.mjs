// Стадия 7: центр (The Hub) и Узел. Запуск из корня репозитория: node holdout/test/hub.mjs
//
// Что проверяется: район 4 на месте и за своим проспектом; Узел — одна башня в своём квартале, все её квартиры
// открыты, ядра стоят на своих этажах и под постами; директор — на площади перед башней; классы брони и пробития
// (бронебойный берёт часового центра, вольфрам — на пятую часть); бот-стрелок против часового и копейщика; щит
// ядер, волны штурма и развязка — на настоящих машинах (robots.js) и NodeRun (node.js) без браузера.
import { makeWorld } from './world.mjs';
import { trial, series } from './bot.mjs';
import { ZONES, AVENUES, DISTRICT, NODE, quarter, footprint, specials, zoneOf, districtUses, useZone } from '../js/citygen.js';
import { planBuilding } from '../js/bldgen.js';
import { buildFrame, buildUnit } from '../js/citymesh.js';
import { Robots, ROBOTS, RCFG, penMul, unitSpawns, yardSpawns, bossSpot, coreUnit } from '../js/robots.js';
import { NodeRun, nodeCores, epilogue } from '../js/node.js';
import { Folk, STORY, JOBS } from '../js/npc.js';
import { AMMO, ITEMS } from '../js/items.js';
import { RECIPES, BLUEPRINTS } from '../js/craft.js';
import { bpWhere, STORE_LOCK, SAFES } from '../js/places.js';
import { LOOT } from '../js/loot.js';

let failed = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failed++; console.log('  FAIL', msg); } };

// ------------------------------------------------------------------ район и Узел по зерну
ok(ZONES.length === 5 && ZONES[4].cls === 4 && AVENUES.length === 4, 'five districts, the Hub is class 4 behind the fourth avenue');
ok(DISTRICT.z0 === ZONES[4].z0 && zoneOf(NODE.qz) === 4, 'the city reaches the Hub; the Node quarter is in it');
for (const seed of [1, 2, 7, 42]) {
  const q = quarter(seed, NODE.qx, NODE.qz), nb = q.buildings.filter((b) => b.use === 'node');
  ok(q.layout === 'node' && nb.length === 1 && q.buildings.length === 1, `seed ${seed}: the Node quarter holds the Node and nothing else`);
  const b = nb[0];
  if (!b) continue;
  ok(b.type === 'B' && b.floors === NODE.floors && b.nsec === NODE.nsec && !b.shop, `seed ${seed}: the Node is an ${NODE.floors}-floor tower on ${NODE.nsec} stairs`);
  const plan = planBuilding(b, seed);
  ok(plan.units.every((u) => u.state === 'open' && u.kind !== 'shop'), `seed ${seed}: every flat of the Node is open`);
  const cores = nodeCores(seed);
  ok(cores.length === RCFG.node.cores.length && cores.every((c, i) => c.f === RCFG.node.cores[i]), `seed ${seed}: ${cores.length} cores on floors ${cores.map((c) => c.f + 1).join(',')}`);
  let posts = 0, kinds = {};
  for (const u of plan.units) for (const sp of unitSpawns(seed, plan, u)) { kinds[sp.kind] = (kinds[sp.kind] || 0) + 1; if (sp.kind !== 'core') posts++; ok(sp.indoor && Math.abs(sp.y - (u.f * 3)) < 3.5, `${sp.id}: on its floor`); }
  ok(kinds.core === cores.length, `seed ${seed}: the cores spawn as machines`);
  ok(posts >= 30 && posts <= 60, `seed ${seed}: ${posts} posts in the Node (${JSON.stringify(kinds)})`);
  for (const c of cores) { const u = plan.units.find((x) => `core:${x.key}` === c.id); ok(u && coreUnit(u) && unitSpawns(seed, plan, u).some((s) => s.kind === 'sentinel'), `${c.id}: a sentinel stands by the core`); }
  const B = bossSpot(seed, 4), f = footprint(b, 1);
  ok(B && B.qx === NODE.qx && B.qz === NODE.qz && !(B.x > f[0] && B.x < f[1] && B.z > f[2] && B.z < f[3]), `seed ${seed}: the Hub director stands on the plaza, not in the tower`);
  ok(yardSpawns(seed, q).filter((s) => s.kind === 'director4').length === 1 && yardSpawns(seed, q).filter((s) => s.kind === 'sentinel').length === RCFG.boss.escort[2], `seed ${seed}: the director and its ${RCFG.boss.escort[2]} sentinels`);
  // здания центра: сборочные цеха и склады реле, в своём районе; склад реле заперт замком 3, в сейфе — бронебойные
  const sp = specials(seed).filter((x) => x.zone === 4 && x.use !== 'node');
  ok(sp.some((x) => x.use === 'assembly') && sp.some((x) => x.use === 'relay') && sp.every((x) => useZone(x.use) === 4 && x.b.floors <= 3), `seed ${seed}: assembly halls and relay depots stand in the Hub (${sp.length})`);
  ok(![...districtUses(seed, 4).keys()].includes(`${NODE.qx}_${NODE.qz}`), `seed ${seed}: no other special building in the Node quarter`);
  ok(bpWhere(seed, 'pen4').length >= 1 && bpWhere(seed, 'pen4').every((x) => x.use === 'relay'), `seed ${seed}: the penetrator blueprint lies in a relay depot`);
  // треугольники: каркас башни и квартира этажа
  const fr = buildFrame(plan), u = plan.units.find((x) => x.f === 3), cu = buildUnit(plan, u);
  ok(fr.geo.tris < 60000 && cu.geo.tris < 28000, `seed ${seed}: the Node frame ${fr.geo.tris} triangles, a flat ${cu.geo.tris}`);
  // остальные кварталы центра — без гаражей и площадок, дома низкие или шпили
  for (let qx = DISTRICT.x0; qx <= DISTRICT.x1; qx++) for (let qz = ZONES[4].z0; qz <= ZONES[4].z1; qz++) {
    const h = quarter(seed, qx, qz);
    ok(!h.garages.length && !h.play && h.buildings.every((x) => x.roof === 'flat'), `seed ${seed}: ${h.key} is machine-built (flat roofs, no garages)`);
  }
}

// ------------------------------------------------------------------ броня и патроны
ok(AMMO.ammo76p.pen === 4 && AMMO.ammo76p.cal === '76' && ITEMS.hubsteel && ITEMS.ammo76p, 'the penetrator: rifle, class 4');
ok(penMul(4, ROBOTS.sentinel.armor) === 1 && Math.abs(penMul(3, ROBOTS.sentinel.armor) - 0.2) < 1e-9 && Math.abs(penMul(2, ROBOTS.lancer.armor) - 0.04) < 1e-9, 'class 4: penetrator full, tungsten a fifth, cored a twenty-fifth');
const rec = RECIPES.find((r) => r.out === 'ammo76p');
ok(rec && rec.bp === 'pen4' && rec.at === 'press' && BLUEPRINTS.pen4 && rec.cost.hubsteel && rec.cost.tungsten, 'penetrators come off the press by the pen4 blueprint: machine steel and tungsten');
ok(STORE_LOCK.sealed === 3 && SAFES.sealed && SAFES.sealed.loot.some(([id]) => id === 'ammo76p') && LOOT.line.items.some((x) => x[0] === 'hubsteel'), 'the sealed store (lock 3) and the assembly lines hold what the Hub needs');
ok(ROBOTS.sentinel.drops.some(([id]) => id === 'hubsteel') && ROBOTS.lancer.drops.some(([id]) => id === 'hubsteel'), 'machine steel comes off sentinels and lancers too');
ok(JOBS.h4 && JOBS.h4.reward.some((x) => x.bp === 'pen4') && JOBS.h4.after.includes('h3') && STORY.node && STORY.end, 'Hollis gives the pattern after the hulk; the story names the Node and the end');

// ------------------------------------------------------------------ бот против машин центра
const pen = series('rifle penetrator vs sentinel', 'rifle', [['sentinel', 26]], { ammo: 'ammo76p', rounds: 30 });
const tung = series('rifle tungsten vs sentinel', 'rifle', [['sentinel', 26]], { ammo: 'ammo76t', rounds: 30 });
const lan = series('rifle penetrator vs two lancers', 'rifle', [['lancer', 22], ['lancer', 24]], { ammo: 'ammo76p', rounds: 30 });
ok(pen.win >= 30, `a sentinel falls to penetrators (${pen.win}/40, ${pen.shots.toFixed(1)} rounds)`);
ok(tung.win < pen.win && (tung.win === 0 || tung.shots > pen.shots * 1.8), `tungsten barely scratches it (${tung.win}/40)`);
ok(lan.win >= 20, `two lancers can be stopped with penetrators (${lan.win}/40)`);

// ------------------------------------------------------------------ щит, ядра, волны, развязка
{
  const seed = 1, env = makeWorld(seed, [[NODE.qx, NODE.qz]]), p = env.player, town = env.town;
  let shield = true;
  env.shielded = () => shield;
  const save = {}, R = new Robots(env, seed, save);
  R.list.length = 0; R.squads.length = 0;
  const b = town.quarter(NODE.qx, NODE.qz).buildings.find((x) => x.use === 'node'), plan = town.plan(b.id);
  for (const u of plan.units) R.unitIn(plan, u);
  const cores = R.list.filter((r) => r.d.core);
  ok(cores.length === 5, `the cores stand in the built Node (${cores.length})`);
  // игрок у входа
  const door = { x: b.ox, z: b.oz };
  p.x = cores[0].x; p.z = cores[0].z + 1; p.y = cores[0].y; p.dead = false;
  const hit = R.damage(cores[0], 500, { pen: 4, shot: true });
  ok(hit === 0 && !cores[0].dead, 'under the shield a core takes nothing');
  ok(cores[0].state !== 'alert', 'a core does not wake up');
  shield = false;
  // NodeRun на поддельной игре: те же поля, что у Game
  const toasts = [], cards = [];
  const g = { seed, save: { bosses: { director4: 1 }, npc: {} }, robots: R, body: p, deadT: 0, needs: { t: 30 },
    hud: { toast: (s) => toasts.push(s), card: (c) => cards.push(c) }, sfx: { done() {}, spotted() {} }, ui: {}, store() {}, dirty: false };
  g.people = { folk: new Folk(g.save.npc, seed) };
  const node = new NodeRun(g);
  env.event = (kind, r) => { if (kind === 'kill') node.killed(r); };
  ok(!node.shielded(), 'the director down — the shield is down');
  R.damage(cores[0], 1000, { pen: 3, shot: true });
  ok(cores[0].dead && g.save.node.wave === 1, 'the first core breaks and the assault begins');
  const w1 = R.list.filter((r) => r.wave && !r.dead);
  ok(w1.length === RCFG.node.waves[0] && w1.every((r) => r.state === 'alert' && Math.hypot(r.x - p.x, r.z - p.z) < RCFG.active), `wave 1: ${w1.length} machines, all know where the player is, within reach`);
  for (const r of w1) R.kill(r, false, 'shot');
  node.step(0.5);
  ok(g.save.node.wave === 2, 'wave 1 down — wave 2 comes');
  node.step(RCFG.node.gap + 1);
  ok(g.save.node.wave === 3, 'not beaten in time — wave 3 comes anyway');
  for (const r of R.list) if (r.wave && !r.dead) R.kill(r, false, 'shot');
  node.step(0.5);
  ok(g.save.node.wave === 0, 'after the third wave the assault is over');
  // уйти от Узла посреди штурма — штурм кончается
  R.damage(cores[1], 1000, { pen: 3, shot: true });
  ok(g.save.node.wave === 1, 'the next core starts a new assault');
  const was = { x: p.x, z: p.z };
  p.x += 400; node.step(0.5); p.x = was.x;
  ok(g.save.node.wave === 0, 'walking away ends the assault');
  for (const c of cores.slice(2)) R.damage(c, 1000, { pen: 3, shot: true });
  ok(g.save.node.ended && R.quiet && cards.some((c) => c.title === 'The Node is silent') && g.people.folk.s.log.includes('end'), 'the last core: the end — the machines go deaf, the journal has it');
  ok(node.count().broken === 5, 'all five cores broken');
  // после развязки: тревога не поднимается, видят вполовину
  const a = R.alarm; R.raise(2, p.x, p.z);
  ok(R.alarm === a, 'after the end nobody raises the alarm');
  const ep = epilogue(new Folk({ jobs: { t3: 'done', h3: 'done' } }, 1));
  ok(ep.length === 4 && ep[0].includes('Vera') && ep[3].includes('Hollis') && !ep[1].includes('Ines climbs'), 'the epilogue follows what the player did for the survivors');
}

console.log(failed ? `${failed} of ${checks} checks FAILED` : `all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
