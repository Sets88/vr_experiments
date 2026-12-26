// Машины в домах: идут за игроком по лестнице, выбивают закрытые двери на пути, после погони заглядывают в
// ближние комнаты и возвращаются. Игрок здесь стоит на месте; «шумит» — значит ходит (шаги слышны через дверь).
//   node holdout/test/indoor.mjs
import { makeWorld } from './world.mjs';
import { Robots, ROBOTS, RCFG, DOOR, doorHp, doorBreakable } from '../js/robots.js';
import { toWorldX, toWorldZ } from '../js/citygen.js';
import { floorY, WIN_Y0 } from '../js/consts.js';
import { PH, fallDamage } from '../js/phys.js';
import { buildFrame } from '../js/citymesh.js';
import { STORE_LOCK } from '../js/places.js';

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.log('FAIL', msg); } };

const seed = 1, env = makeWorld(seed, [[0, 0]]), p = env.player, town = env.town;
const b = town.quarter(0, 0).buildings.find((x) => x.floors >= 4), plan = town.plan(b.id), sec = plan.secs[0];
const W = (u, v) => ({ x: toWorldX(b, u, v), z: toWorldZ(b, u, v) });
const porch = W(sec.uc, b.D + 6), hall = W(sec.uc, b.D - 0.85);      // площадка — между дверью подъезда и маршем
const entrance = env.allDoors.find((D) => D.id === `frame:${b.id}:in${sec.i}`);
ok(!!entrance, 'the entrance door is in the door list');
// квартира этажа f в этом подъезде: дверь, точка за ней внутри и точка перед ней на площадке
function flat(f, k = 0) {
  const us = plan.units.filter((u) => u.sec === sec.i && u.f === f && u.entry && u.entry.kind === 'entry' && env.allDoors.some((d) => d.id === `frame:${b.id}:e${u.i}`));
  const u = us[k % us.length], e = u.entry, D = env.allDoors.find((d) => d.id === `frame:${b.id}:e${u.i}`);
  const du = e.ax === 'u' ? 0 : -e.sw, dv = e.ax === 'u' ? -e.sw : 0, eu = e.ax === 'u' ? e.p : e.c, ev = e.ax === 'u' ? e.c : e.p;      // (du, dv) — наружу, на площадку
  return { u, D, y: floorY(f), in: W(eu - du * 1.7, ev - dv * 1.7), out: W(eu + du * 0.9, ev + dv * 0.9), n: us.length };
}

// Прогон: машина kind у крыльца уже видела игрока (тревога), игрок в точке at на высоте y. noisy — ходит.
// last — где машина видела игрока в последний раз (иначе — там, где он стоит).
function run(kind, at, y, { noisy = false, T = 70, setup = null, until = null, last = null } = {}) {
  for (const D of env.allDoors) { D.set(Math.abs(D.P.init) < 0.45); D.hp = doorHp(D.P); }
  if (setup) setup();
  const R = new Robots(env, seed, {});
  R.list.length = 0; R.squads.length = 0;
  Object.assign(p, { x: at.x, y, z: at.z, dead: false, hp: 100, speed: noisy ? 3 : 0 });
  env.log.length = 0;
  const r = R.make(kind, 't', porch.x, env.base(porch.x, porch.z), porch.z, 0);
  R.list.push(r); R.alert(r, true);
  if (last) Object.assign(r.last, last);
  let t = 0, hurt = -1, top = r.y, nt = 0;
  for (; t < T && !p.dead; t += 1 / 60) {
    if (noisy && (nt -= 1 / 60) <= 0) { nt = 0.4; R.noise(p.x, p.y, p.z, 9, 'step'); }
    R.update(1 / 60);
    top = Math.max(top, r.y);
    if (p.hp < 100 && hurt < 0) { hurt = t; if (!until) break; }
    if (until && until(r, t)) break;
  }
  const cnt = (k) => env.log.filter((e) => e[0] === k).length;
  const blast = env.log.filter((e) => e[0] === 'hurt' && e[2] === 'blast').map((e) => e[1]);
  return { r, t, hurt, top, broke: cnt('doorbreak'), bashes: cnt('bash'), charges: cnt('charge'), beeps: cnt('beep'), blasts: cnt('blast'), blast, state: r.state };
}

const open = () => entrance.set(false), shut = () => entrance.set(true);
const line = (name, q) => console.log(`  ${name.padEnd(58)} ${q.hurt >= 0 ? `reaches the player in ${q.hurt.toFixed(0)} s` : `does not reach (${q.state})`}, doors broken ${q.broke}, blows ${q.bashes}, charges ${q.charges}, highest y ${q.top.toFixed(1)}`);

for (const kind of ['crawler', 'sentry', 'hunter', 'warden']) {
  console.log(kind);
  // 1. лестница: игрок ходит по площадке третьего этажа, подъезд открыт
  let q = run(kind, hall, floorY(2), { noisy: true, setup: open });
  line('player walks on the landing two floors up, entrance open', q);
  ok(q.hurt >= 0 && q.hurt < 60, `${kind}: climbs two floors to a player it hears (${q.hurt.toFixed(0)} s)`);
  ok(q.top > floorY(2) - 1.6, `${kind}: got up the stairs (y ${q.top.toFixed(1)})`);
  ok(q.broke === 0, `${kind}: no doors broken on an open way`);

  // 2. закрытый подъезд: игрок в подъезде за железной дверью
  q = run(kind, hall, floorY(0), { noisy: true, setup: shut });
  line('player behind the shut entrance door', q);
  ok(q.broke >= 1, `${kind}: breaks the entrance door down`);
  ok(q.hurt >= 0, `${kind}: gets to the player behind the entrance door`);
  const need = Math.ceil(DOOR.metal / q.r.d.dmg);
  if (ROBOTS[kind].breach) ok(q.bashes === 0 && q.charges === 1 && q.blasts === 1 && q.beeps >= 4, `${kind}: one charge takes the entrance door, no blows (${q.charges} charges, ${q.beeps} beeps, ${q.bashes} blows)`);
  else ok(q.bashes >= need && q.charges === 0, `${kind}: the entrance door takes ${need} blows (${q.bashes})`);

  // 3. закрытая квартира этажом выше, игрок в ней ходит
  const F = flat(1);
  q = run(kind, F.in, F.y, { noisy: true, setup: () => { open(); F.D.set(true); } });
  line('player walks inside a shut flat one floor up', q);
  ok(!F.D.shut(), `${kind}: the flat door is broken`);
  ok(q.hurt >= 0, `${kind}: gets into the flat`);

  // 4. игрок юркнул в квартиру первого этажа и затих; машина видела его у этой двери: заглядывает в ближние двери
  const G = flat(0);
  q = run(kind, G.in, G.y, { setup: () => { open(); G.D.set(true); }, T: 90, last: { ...G.out, y: G.y } });
  line('player slips into a ground-floor flat and keeps silent', q);
  ok(q.hurt >= 0, `${kind}: looks behind the door where the player vanished`);
  ok(q.broke <= RCFG.rooms + 1, `${kind}: breaks no more doors than it has rooms to check (${q.broke})`);

  // 5. машина видела игрока в подъезде внизу, а он тихо сидит тремя этажами выше за закрытой дверью: не находит,
  // заглядывает в двери у подъезда и уходит назад
  const H = flat(3);
  q = run(kind, H.in, H.y, { setup: () => { open(); H.D.set(true); }, T: 200, until: (r) => r.state === 'idle', last: { ...hall, y: floorY(0) } });
  line('seen in the hall, now silent behind a door three floors up', q);
  ok(q.broke <= RCFG.rooms, `${kind}: checks ${RCFG.rooms} doors by the hall and no more (${q.broke})`);
  ok(q.hurt < 0, `${kind}: a silent player far upstairs is not found`);
  ok(H.D.shut(), `${kind}: the far door is left alone`);
  ok(q.state === 'idle', `${kind}: gives up and goes back (${q.state})`);
  ok(Math.abs(q.r.y - env.base(q.r.x, q.r.z)) < 0.8 || q.top < 1, `${kind}: ends on the ground, not stuck upstairs (y ${q.r.y.toFixed(1)})`);
}

// 6. заряд стража: игрок у самой двери получает вспышку и по ту сторону; в пяти метрах или за углом — нет;
// дверь квартиры сносит один заряд; от установки до взрыва есть время отойти
{
  const F = flat(1), B = RCFG.breach, setup = () => { open(); F.D.set(true); };
  const at = (k) => ({ x: F.D.x + (F.in.x - F.D.x) * k, z: F.D.z + (F.in.z - F.D.z) * k });      // k = 1 — в 1,7 м за дверью
  let q = run('warden', at(0.8), F.y, { noisy: true, setup });
  ok(q.blast.length === 1 && q.blast[0] > B.dmg * 0.5 && q.blast[0] <= B.dmg, `a player 1.4 m behind the door takes the blast (${q.blast.map((v) => v.toFixed(0))})`);
  ok(!F.D.shut() && q.bashes === 0, 'one charge takes a flat door');
  console.log(`  warden: charge on a flat door — blast ${q.blast.map((v) => v.toFixed(0))} at 1.4 m, door open ${!F.D.shut()}, ${q.beeps} beeps`);
  // далеко от двери в той же квартире: ищем точку дальше радиуса вспышки
  const u = F.u, far = [];
  for (let uu = u.u0 + 0.6; uu < u.u1 - 0.5; uu += 0.5) for (let vv = u.v0 + 0.6; vv < u.v1 - 0.5; vv += 0.5) {
    const w = W(uu, vv), d = Math.hypot(w.x - F.D.x, w.z - F.D.z);
    if (d > B.r + 0.8 && !env.solids.solidAt(w.x, F.y + 0.9, w.z)) far.push({ ...w, d });
  }
  far.sort((a, b) => a.d - b.d);
  ok(far.length > 0, 'the flat has room to step back from the door');
  q = run('warden', far[0], F.y, { noisy: true, setup, until: (r, t) => !F.D.shut() && t > 0 && env.log.some((e) => e[0] === 'blast') });
  ok(q.blasts === 1 && q.blast.length === 0, `a player ${far[0].d.toFixed(1)} m from the door is not hurt by the blast (${q.blast})`);
  ok(RCFG.breach.plant + RCFG.breach.fuse >= 3, 'there are three seconds between the machine reaching the door and the blast');
  ok(doorHp({ snd: 'metal', lock: 'k' }) < B.door, 'a charge takes any ordinary door');
}

// 7. склады с замком второго уровня и выше машинам не по зубам; квартиры и подъезды — ломаются
for (const [k, v] of Object.entries(STORE_LOCK)) ok(doorBreakable({ lvl: v }) === (v <= DOOR.maxLvl), `store lock ${k} (level ${v}) breakable only at level 1`);
ok(!doorBreakable({ lvl: 9 }), 'a safe is not broken by machines');
ok(env.allDoors.filter((D) => D.breakable).length > 20, 'ordinary doors are breakable');

// 8. окна: у каждого окна (кроме балконной и магазинной двери) есть стекло-преграда и его место в сетке; урон
// от падения — по этажам
{
  const fr = buildFrame(plan), wins = plan.wins.filter((w) => w.kind !== 'bdoor' && w.kind !== 'sdoor').length;
  ok(fr.panes.length === wins && fr.paneV.length === wins && wins > 20, `every window has a breakable pane (${fr.panes.length} of ${wins})`);
  ok(new Set(fr.paneV).size === wins && fr.paneV.every((v) => v >= 0), 'each pane points at its own glass in the mesh');
  const v = (h) => Math.sqrt(2 * PH.gravity * h), sill = (f) => floorY(f) + WIN_Y0;
  ok(fallDamage(v(0.9)) === 0 && fallDamage(v(2.6)) === 0 && fallDamage(v(3.0)) === 0, 'a jump, a garage roof and a balcony drop of 3 m do not hurt');
  const d = [1, 2, 3, 4].map((f) => fallDamage(v(sill(f))));
  ok(d[0] > 5 && d[0] < 15 && d[1] > 25 && d[1] < 45 && d[2] > 45 && d[3] > 65 && d[3] < 100, `out of a window: floor 2 — ${d[0].toFixed(0)}, 3 — ${d[1].toFixed(0)}, 4 — ${d[2].toFixed(0)}, 5 — ${d[3].toFixed(0)} health`);
  ok(fallDamage(v(sill(6))) >= 100, 'the seventh floor is not survivable');
  console.log(`  windows: ${wins} panes in the house; a drop from the sill of floor 2…5 costs ${d.map((x) => x.toFixed(0)).join(', ')}`);
}

console.log(fails ? `${fails} of ${n} checks failed` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
