// Проверки скрытности и машин. Запуск из корня репозитория: node holdout/test/robots.mjs
import { makeWorld } from './world.mjs';
import { Robots, ROBOTS, RCFG, patrolSpawns, droneSpawns, yardSpawns } from '../js/robots.js';
import { ST, NOISE, exposure, meterStep, heard, segBox } from '../js/stealth.js';
import { Solids } from '../js/phys.js';
import { DISTRICT, quarter, zoneOf, ZONES } from '../js/citygen.js';
import { WEAPONS } from '../js/items.js';

let failed = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failed++; console.log('  FAIL', msg); } };

// --- правила шкалы
{
  const base = { d: 15, sight: 34, light: 1, eye: 1.62, speed: 3.4, lamp: false, frac: 1, alarm: 0, infov: true };
  const e = (o) => exposure({ ...base, ...o });
  ok(e({ d: 8 }) > e({ d: 15 }) * 1.5 && e({ d: 15 }) > e({ d: 28 }) * 3, 'closer is noticed faster');
  ok(e({ eye: 0.98 }) < e({}) * 0.7, 'crouching is noticed slower');
  ok(e({ light: 0.2 }) < e({}) * 0.3, 'darkness hides');
  ok(e({ light: 0.2, lamp: true }) > e({ light: 0.2 }) * 3, 'a flashlight gives you away');
  ok(e({ speed: 0 }) < e({}) * 0.6, 'standing still is noticed slower');
  ok(e({ frac: 0.5 }) < e({}) && e({ frac: 0 }) === 0, 'half hidden is half seen');
  ok(e({ d: 40 }) === 0, 'beyond sight nothing is seen');
  ok(e({ infov: false }) === 0 && e({ infov: false, d: 2 }) > 0, 'behind its back only up close');
  ok(e({ alarm: 2 }) > e({}) * 1.3, 'district alarm makes machines sharper');
  ok(meterStep(0.5, 0, 0.5, 1) === 0.5 && meterStep(0.5, 0, 2, 1) < 0.5 && meterStep(0.5, 1, 0, 0.3) > 0.79, 'meter holds, then decays');
  ok(heard(2, 10) > heard(8, 10) && heard(11, 10) === 0, 'noise fades with distance');
  ok(segBox(0, 1, 0, 10, 1, 0, 4, 6, 0, 2, -1, 1) && !segBox(0, 3, 0, 10, 3, 0, 4, 6, 0, 2, -1, 1), 'segment against a box');
}

// --- стена, дверь, куст: машина и игрок в пустом мире с одной преградой
{
  const s = new Solids();
  const bushes = [new Float32Array([0, 6, 1.0, 1.4])];
  const player = { x: 0, y: 0, z: 0, eye: 1.62, speed: 0, lamp: false, dead: false };
  const env = { solids: s, nav: null, base: () => 0, lightAt: () => 1, bushes: () => bushes, player, hurt() {}, drop() {}, event() {} };
  const R = new Robots(env, 1, {});
  R.list.length = 0; R.squads.length = 0;
  const r = R.make('sentry', 't', 0, 0, -10, Math.PI);      // смотрит на +z
  R.list.push(r);
  player.z = 2;
  ok(R.sense(r) > 0, 'a sentry sees a player 12 m in front of it');
  r.yaw = 0;
  ok(R.sense(r) === 0, 'and does not see behind its back');
  r.yaw = Math.PI;
  const wall = s.add({ x0: -3, x1: 3, y0: 0, y1: 2.5, z0: -4, z1: -3.8, own: 'w' });
  ok(R.sense(r) === 0, 'a wall hides');
  wall.y1 = 1.2;
  const half = R.sense(r);
  ok(half > 0, 'over a low wall the head is seen');
  player.eye = 0.98;
  ok(R.sense(r) === 0, 'crouched behind a low wall — hidden');
  player.eye = 1.62; wall.on = false;
  ok(R.sense(r) > half, 'an open door hides nothing');
  // куст: стоя за ним — видна голова; сидя в нём — не виден
  player.z = 8; player.eye = 1.62;
  const behind = R.sense(r);
  player.eye = 0.98;
  ok(R.sense(r) === 0 && behind > 0, 'a bush between hides a crouching player, not a standing one');
  player.z = 6; R.bushStep();
  ok(R.bush && R.sense(r) === 0, 'in a bush, crouched — not seen');
  const st = R.status({});
  ok(st.hidden, 'HIDDEN is shown');
  r.z = 4.6;
  ok(R.sense(r) > 0, 'a machine closer than 2 m sees into the bush');
  r.z = -10;
  // видела, как вошёл
  player.z = 2; player.eye = 1.62; R.bushStep();
  r.meter = 0.3; r.since = 0;
  player.z = 6; player.eye = 0.98; R.bushStep();
  ok(r.sawBush === R.bushIdx && R.sense(r) > 0 && !R.status({}).hidden, 'a machine that saw the player enter the bush still sees him, and HIDDEN is off');
  // шум: идёт проверить
  r.meter = 0; r.sawBush = -1; r.state = 'idle'; r.since = 99; player.z = 40; R.bushStep();
  R.noise(5, 0, -6, 14, 'impact');
  R.update(0.1);
  ok(r.state === 'suspect' && Math.hypot(r.target.x - 5, r.target.z + 6) < 2, 'a thrown thing sends the machine to where it landed');
  for (let i = 0; i < 300 && r.state !== 'search'; i++) R.update(0.05);
  ok(r.state === 'search' && Math.hypot(r.x - 5, r.z + 6) < 3.2, `it walks there and looks around (${r.state} at ${r.x.toFixed(1)}, ${r.z.toFixed(1)})`);
  for (let i = 0; i < 400 && r.state !== 'idle'; i++) R.update(0.05);
  ok(r.state === 'idle' && Math.hypot(r.x, r.z + 10) < 1.5, 'and goes back to its post');
  // урон: броня, модули, скрытный удар
  const c = R.make('crawler', 'c', 20, 0, 20, 0); R.list.push(c);
  R.damage(c, WEAPONS.knife.dmg, { melee: true });
  ok(c.dead, 'a knife in the back of an unaware crawler kills it (×3)');
  const c2 = R.make('crawler', 'c2', 20, 0, 20, 0); R.list.push(c2); c2.state = 'alert'; c2.meter = 1.2;
  R.damage(c2, WEAPONS.knife.dmg, { melee: true });
  ok(!c2.dead && Math.abs(c2.hp - (ROBOTS.crawler.hp - WEAPONS.knife.dmg)) < 1e-6, 'an alerted one takes plain damage');
  r.state = 'alert'; r.meter = 1.2; r.hp = 60;
  const cell = r.mods.find((m) => m.def.kind === 'cell');
  R.damage(r, 10, { mod: cell });
  ok(Math.abs(r.hp - 35) < 1e-6 && r.stun > 0, 'a hit to the power cell does ×2.5 and shorts the machine');
  const h = R.hitRay(r.x, 1.0, r.z - 5, 0, 0, 1, 20);
  ok(h && h.r === r, 'a ray finds the machine');
  // модули отбиваются: оптика — с любой стороны, ячейка на спине — сзади, но не сквозь грудь, орудие — спереди
  const m0 = R.make('sentry', 'm0', 40, 0, 40, 0); R.list.push(m0);
  const at = (id) => { const a = m0.mods.find((m) => m.def.id === id).def.at; return [m0.x + a[0], a[1], m0.z + a[2]]; };
  const shotAt = (id, ox, oz) => { const [x, y, z] = at(id), sx = m0.x + ox, sz = m0.z + oz, l = Math.hypot(x - sx, z - sz); const q = R.hitRay(sx, y, sz, (x - sx) / l, 0, (z - sz) / l, 30); return q && q.r === m0 ? (q.mod ? q.mod.def.id : 'body') : 'none'; };
  ok(['optics', 'gun'].every((id) => shotAt(id, 0, -8) === id), 'from the front: the optics and the gun');
  ok([[0, 8], [-8, 0], [8, 0]].every(([x, z]) => shotAt('optics', x, z) === 'optics'), 'the optics from behind and from either side');
  ok(shotAt('cell', 0, 8) === 'cell' && shotAt('cell', 0, -8) !== 'cell', `the power cell from behind, not through the chest (${shotAt('cell', 0, 8)}, ${shotAt('cell', 0, -8)})`);
  R.list.splice(R.list.indexOf(m0), 1);
  // охотник: оптика на голове — спереди и сбоку, ячейка на спине — сзади и сверху, но не спереди
  const h0 = R.make('hunter', 'h0', 40, 0, 40, 0); R.list.push(h0);
  ok(h0.mods.map((m) => m.def.id).join() === 'optics,cell', 'the hunter carries optics and a power cell');
  const S = h0.d.scale, hat = (id) => { const a = h0.mods.find((m) => m.def.id === id).def.at; return [h0.x + a[0] * S, a[1] * S, h0.z + a[2] * S]; };
  const hshot = (id, ox, oy, oz) => { const [x, y, z] = hat(id), sx = h0.x + ox, sy = y + oy, sz = h0.z + oz, l = Math.hypot(x - sx, y - sy, z - sz); const q = R.hitRay(sx, sy, sz, (x - sx) / l, (y - sy) / l, (z - sz) / l, 30); return q && q.r === h0 ? (q.mod ? q.mod.def.id : 'body') : 'none'; };
  ok([[0, 0, -8], [-8, 0, 0], [8, 0, 0]].every(([x, y, z]) => hshot('optics', x, y, z) === 'optics'), 'hunter optics from the front and the sides');
  ok(hshot('cell', 0, 0, 8) === 'cell' && hshot('cell', 0, 4, 4) === 'cell' && hshot('cell', 0, 0, -8) !== 'cell', `hunter cell from behind and from above, not from the front (${hshot('cell', 0, 0, -8)})`);
  const opt = h0.mods[0]; h0.state = 'alert'; h0.meter = 1.2;
  while (!opt.broken) R.damage(h0, 10, { pen: 1, mod: opt });
  ok(h0.blind, 'a hunter without optics is blind');
  R.list.splice(R.list.indexOf(h0), 1);
}

// --- места по зерну
for (const seed of [1, 2, 7]) {
  const ps = patrolSpawns(seed), ds = droneSpawns(seed);
  ok(ps.length === RCFG.zones.reduce((a, z) => a + z.patrols, 0) && ps.every((p) => p.route.every((a) => a[1] <= -47)), `seed ${seed}: patrols keep away from the start street`);
  // каждый район обходят свои машины: часовые, стражи, силовики, тяжёлые; чужих маршрутов нет
  ok(ps.filter((p) => p.kind === 'warden').length === RCFG.patrols1 && ps.every((p) => RCFG.zones.findIndex((z) => z.patrol === p.kind) === zoneOf(Math.round((p.route[0][1] + p.route[2][1]) / 2 / 96))), `seed ${seed}: every district is walked by its own machines`);
  ok(ps.every((p) => { const k = RCFG.zones.findIndex((z) => z.patrol === p.kind), Z = ZONES[k]; return p.route.every((a) => a[1] >= (Z.z0 - 0.5) * 96 - 1 && a[1] <= (Z.z1 + 0.5) * 96 + 1); }), `seed ${seed}: patrol routes stay inside their district`);
  ok(ds.every((d) => !(Math.abs(d.route[0][0] + 44.5) < 1 && Math.abs(d.route[0][1] + 44.5) < 1)), `seed ${seed}: no drone over the home block`);
  let yard = 0, watch = 0;
  for (let qx = DISTRICT.x0; qx <= DISTRICT.x1; qx++) for (let qz = DISTRICT.z0; qz <= DISTRICT.z1; qz++) for (const sp of yardSpawns(seed, quarter(seed, qx, qz))) { if (sp.kind === 'watcher') watch++; else yard++; }
  ok(yardSpawns(seed, quarter(seed, 0, 0)).length === 0, `seed ${seed}: the home block is empty`);
  console.log(`seed ${seed}: ${ps.reduce((a, p) => a + p.n, 0)} sentries in ${ps.length} patrols, ${ds.length} drones, ${yard} yard crawlers, ${watch} watchers`);
}

// --- бот-прохожий: перейти улицу, по которой ходит патруль, тремя способами
//
// Улица между стартовым кварталом и кварталом к северу от него (ось z = −48). Патруль из трёх часовых ходит по
// ней туда и обратно. Бот идёт с южного тротуара (x = −30) на северный (x = +30): бегом по середине дороги;
// шагом вдоль стены дома и поперёк; присев, от куста к кусту, пережидая в кустах, пока патруль рядом.
{
  const seed = 1, env = makeWorld(seed, [[0, 0], [0, -1]], { frames: false }), p = env.player;
  const allBushes = [];
  for (const a of env.bushes()) for (let i = 0; i < a.length; i += 4) allBushes.push([a[i], a[i + 1], a[i + 2], a[i + 3]]);
  const A = [-30, -41.5], B = [30, -54.5];
  // кусты вдоль пути: на южной стороне улицы — по ходу, потом ближайшие к переходу на северной
  const near = allBushes.filter((b) => b[1] < -38.5 && b[1] > -43 && b[0] > -34 && b[0] < 34).sort((a, b) => a[0] - b[0]);
  const farSide = allBushes.filter((b) => b[1] < -53 && b[1] > -58 && Math.abs(b[0] - 30) < 16).sort((a, b) => Math.abs(a[0] - 30) - Math.abs(b[0] - 30));
  const plans = {
    run: { speed: 3.4, eye: 1.62, pts: [[-30, -48], [30, -48], B], hide: false },
    walk: { speed: 1.5, eye: 1.62, pts: [[-30, -39.2], [30, -39.2], B], hide: false },
    bushes: { speed: 1.3, eye: 0.98, pts: [...near.map((b) => [b[0], b[1]]), ...(farSide.length ? [[farSide[0][0], farSide[0][1]]] : []), B], hide: true },
  };
  const rnd = (() => { let a = 12345; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
  const trial = (plan, phase) => {
    const R = new Robots(env, seed, {});
    R.list.length = 0; R.squads.length = 0;
    const sq = R.addSquad({ id: 't', route: [[-150, -48], [150, -48]], n: 3, at: phase, kind: 'sentry' });
    // тот, кто идёт кустами, и начинает из куста: он не выходит на улицу, не осмотревшись
    const S0 = plan.hide ? plan.pts[0] : A;
    p.x = S0[0]; p.z = S0[1]; p.y = env.base(p.x, p.z); p.eye = plan.eye; p.dead = false; p.hp = 100; p.speed = 0;
    if (plan.hide) R.bushStep();
    let i = 0, t = 0, seen = false, suspected = false, stepT = 0;
    const dt = 0.05;
    while (t < 400 && i < plan.pts.length) {
      const [tx, tz] = plan.pts[i], dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
      // в кусте бот ждёт, пока патруль не уйдёт за пределы своего зрения
      let wait = false;
      if (plan.hide && R.bush) for (const r of R.list) {
        const rx = p.x - r.x, rz = p.z - r.z, rd = Math.hypot(rx, rz);
        if (rd < 36) wait = true;
      }
      if (d < 0.25) { i++; p.speed = 0; } else if (wait) p.speed = 0;
      else { const st = Math.min(d, plan.speed * dt); p.x += dx / d * st; p.z += dz / d * st; p.y = env.base(p.x, p.z); p.speed = plan.speed; }
      if (p.speed > 3) { stepT += dt; if (stepT > 0.5) { stepT = 0; R.noise(p.x, p.y, p.z, NOISE.run, 'step'); } }
      R.update(dt);
      t += dt;
      for (const r of R.list) { if (r.state === 'alert') seen = true; else if (r.state === 'suspect' || r.state === 'search') suspected = true; }
      if (seen) break;
    }
    return { seen, suspected, t, done: i >= plan.pts.length };
  };
  const N = 40, res = {};
  for (const [name, plan] of Object.entries(plans)) {
    let seen = 0, susp = 0, done = 0, time = 0;
    for (let k = 0; k < N; k++) {
      // патруль в начале — где-то в пределах семидесяти метров от перехода, идёт в любую сторону
      const s = 150 + (rnd() * 2 - 1) * 70, ph = (rnd() < 0.5 ? s : 600 - s) / 600;
      const o = trial(plan, ph);
      if (o.seen) seen++; else { if (o.suspected) susp++; if (o.done) { done++; time += o.t; } }
    }
    res[name] = { seen, susp, done, avg: done ? time / done : 0 };
    console.log(`walker ${name}: seen ${seen}/${N}, crossed unseen ${done} (suspected on the way ${susp}), ${done ? (time / done).toFixed(0) : '—'} s on average`);
  }
  ok(near.length >= 3 && farSide.length >= 1, `there are bushes along the way (${near.length} + ${farSide.length})`);
  ok(res.run.seen >= N * 0.5, `running down the road is usually seen (${res.run.seen}/${N})`);
  ok(res.bushes.done >= 3 * Math.max(1, res.run.done), `through the bushes three times as many get across as running (${res.bushes.done} vs ${res.run.done})`);
  ok(res.walk.seen < res.run.seen && res.bushes.seen < res.walk.seen, `walking along the wall is between the two (${res.walk.seen})`);
}

console.log(failed ? `${failed} of ${checks} checks FAILED` : `all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
