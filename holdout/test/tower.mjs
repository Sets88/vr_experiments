// Высотка: подъём пешком по всем путям, закрытые этажи, прибор, парашют, старые сохранения. node holdout/test/tower.mjs
import { pickPlaces, initPlaces } from '../js/pick.js';
import { quarter, setPlaces, PLACES } from '../js/citygen.js';
import { T, TY, LINKS, VIEW, TOP } from '../js/tower.js';
import { Lookout, GLIDE, VIEW_H } from '../js/lookout.js';
import { metroPlan } from '../js/metro.js';
import { huntPlan } from '../js/hunt.js';
import { questOf } from '../js/journal.js';
import { Body, fallDamage } from '../js/phys.js';
import { makeWorld } from './world.mjs';

let n = 0, bad = 0; const DT = 1 / 60;
const ok = (c, m) => { n++; if (!c) { bad++; if (bad < 40) console.log(`  FAIL ${m}`); } };

for (const seed of [1, 2, 7, 42]) {
  const list = pickPlaces(seed); setPlaces(list);
  const k = Object.keys(list).find((c) => list[c] === 'tower'); ok(!!k, `seed ${seed}: the tower stands`); if (!k) continue;
  const [qx, qz] = k.split('_').map(Number), q = quarter(seed, qx, qz), env = makeWorld(seed, [[qx, qz]]), S = q.special, b = new Body(env.solids);
  const go = (tx, tz, what, sec = 20) => { let d = 9; for (let t = 0; t < sec; t += DT) { const dx = q.cx + tx - b.x, dz = q.cz + tz - b.z; d = Math.hypot(dx, dz); if (d < 0.12) break; const v = Math.min(2.2 * DT, d); b.step(DT, dx / d * v, dz / d * v); } ok(d < 0.2, `seed ${seed}: ${what}: got to ${(b.x - q.cx).toFixed(1)}, ${b.y.toFixed(1)}, ${(b.z - q.cz).toFixed(1)} instead of ${tx}, ${tz}`); return d < 0.2; };
  const at = (f, what) => ok(Math.abs(b.y - TY(f)) < 0.12, `seed ${seed}: ${what}: on floor ${f} (${b.y.toFixed(2)} of ${TY(f).toFixed(2)})`);
  const lad = (i, what) => { const l = S.ladders[i]; for (let y = b.y; y < l.top; y += 0.1) if (!env.solids.fits(l.x + l.nx * 0.43, y + 0.02, l.z, 0.24, 1.7)) { ok(false, `${what}: blocked at ${y.toFixed(1)}`); break; } ok(env.solids.fits(l.x - l.nx * 0.2, l.top + 0.03, l.z, 0.24, 1.2), `${what}: room at the top`); b.place(l.x - l.nx * 0.2, l.top + 0.03, l.z); b.step(DT, 0, 0); };
  // марш с этажа f: к его низу по проходу у z = 6, вверх, выйти на этаж
  const c = (T.sx[0] + T.sx[1]) / 2, up = (f) => { const x = (LINKS[f] === 'w' ? -1 : 1) * c; go(x, 5.4, `floor ${f} to the stairs`); go(x, 13.6, `stairs from ${f}`); at(f + 1, `stairs from ${f}`); };
  const cross = (f) => { go(0, 14.3, `floor ${f}, past the core`); go(4.6 * (LINKS[f] === 'w' ? -1 : 1), 13.6, `floor ${f}, across`); go(4.6 * (LINKS[f] === 'w' ? -1 : 1), 5.4, `floor ${f}, along`); };
  b.place(q.cx - 1.8, TY(0), q.cz - 5); go(-1.8, 5.4, 'in at the door');
  up(0); cross(1); up(1); cross(2); up(2);
  // 3 → 5 с восточного балкона
  go(-5, 14.4, 'floor 3'); go(5, 14.4, 'floor 3'); go(5, 5, 'floor 3'); go(11.8, 4.6, 'onto the balcony'); go(11.6, 8.2, 'to the ladder'); at(3, 'balcony'); lad(0, 'east ladder'); at(5, 'window of floor 5');
  // 4-й — только сверху, вниз по западной лестнице
  { const y = [b.x, b.y, b.z]; go(9.6, 5.4, 'floor 5'); go(5, 5.2, 'floor 5'); go(-4.6, 5.2, 'floor 5'); go(-4.6, 14.3, 'floor 5'); go(-c, 14.3, 'floor 5'); go(-c, 5.6, 'down to 4'); at(4, 'the shut floor'); b.place(...y); }
  go(9.6, 5.4, 'floor 5'); up(5);
  // 6: стена поперёк, обход по карнизу
  go(4.6, 14.3, 'floor 6'); go(4.6, 4, 'floor 6'); go(1.8, 1, 'floor 6'); go(1.8, -1.45, 'out on the ledge'); go(-1.8, -1.45, 'along the ledge'); at(6, 'ledge'); go(-1.8, 1, 'back in'); go(-4.6, 4, 'floor 6, west'); up(6);
  cross(7); up(7);
  // 8 → 10 по шахте
  go(4.6, 14, 'floor 8'); go(4.6, 6.5, 'floor 8'); go(0, 6.5, 'floor 8'); go(0, 10, 'into the shaft'); lad(1, 'lift shaft'); at(10, 'out of the shaft');
  { const y = [b.x, b.y, b.z]; go(4.6, 10, 'floor 10'); go(4.6, 14.3, 'floor 10'); go(c, 14.3, 'floor 10'); go(c, 5.6, 'down to 9'); at(9, 'the nest'); b.place(...y); }
  go(3.6, 10, 'floor 10'); go(3.6, 5.6, 'floor 10'); go(-c, 5.4, 'floor 10'); up(10); cross(11); up(11);
  go(4.6, 14.3, 'floor 12'); go(-4.6, 14.3, 'floor 12'); go(-9.4, 11.8, 'floor 12'); go(-11.6, 11.8, 'west balcony'); go(-11.6, 15.5, 'west balcony'); at(12, 'west balcony'); lad(2, 'to the roof'); at(13, 'roof');
  go(-6, 14, 'roof'); go(VIEW.x, 0.7, 'to the viewer');
  // с этажа 3 внутри на 4-й и с 8-го на 9-й пути нет
  ok(LINKS[3] === undefined && LINKS[8] === undefined && LINKS[12] === undefined && TOP > TY(13) + 10, 'three gaps in the stairs');

  // парашют
  const toasts = [], g = { seed, save: { metro: { on: [], seen: [], near: [] } }, body: b, city: { solids: env.solids }, bag: { has: () => true }, needs: { t: 10 }, yaw: () => 0, noise() {}, dirty: false, ui: {}, sfx: { done() {}, creak() {} }, hud: { toast: (m) => toasts.push(m) }, people: { folk: { met: () => false, s: { known: [] } } } };
  g.lookout = new Lookout(g); const O = g.lookout;
  ok(O.floor() === 13 && O.pick({ x: b.x, y: b.y + 1.6, z: b.z }, { x: 0, y: -0.35 / Math.hypot(0.35, 0.8), z: -0.8 / Math.hypot(0.35, 0.8) }), 'the viewer is in reach'); ok(!O.open(), 'a canopy does not open on the ground');
  O.slow(); ok(g.save.tower.f === 13 && toasts.length === 1, 'the roof is remembered'); O.use(); ok(O.on() && g.save.metro.near.length === 5 && g.people.folk.s.known.length > 0, 'the viewer opens the map'); g.needs.t += VIEW_H + 1; ok(!O.on(), 'for a day');
  const Q = questOf(g, 'tower'); ok(Q.state === 'done' && Q.steps.every((s) => s.done), 'the quest is done');
  b.place(q.cx, TY(13) + 0.5, q.cz - 3); let fell = 0, t = 0; const z0 = b.z;
  for (; t < 60 && !b.onGround; t += DT) { let d = [0, 0]; if (!O.chute) O.open(); if (O.chute) d = O.glide(DT, 0, 0); b.step(DT, ...d); fell = Math.max(fell, b.fell); }
  ok(b.onGround && fell < 4 && fallDamage(fell) === 0 && t > 12 && z0 - b.z > 30, `glides down: ${t.toFixed(0)} s, ${(z0 - b.z).toFixed(0)} m, lands at ${fell.toFixed(1)} m/s (sinks ${GLIDE.sink})`);
  // старое сохранение получает башню, остальное — на месте
  const older = { ...list }; delete older[k]; setPlaces(older); const metro = JSON.stringify(metroPlan(seed)), hunt = JSON.stringify(huntPlan(seed, 2, 0)), save = { told: 1, places: { list: older, plain: ['x'] }, city: { seen: { [`q${k}_0/0.1`]: {} } } };
  initPlaces(seed, save); const L2 = save.places.list, k2 = Object.keys(L2).find((c) => L2[c] === 'tower');
  ok(k2 && k2 !== k && Object.keys(older).every((c) => L2[c] === older[c]) && PLACES.plain.has('x'), `seed ${seed}: an old save gets the tower where the player has not been (${k2})`);
  ok(JSON.stringify(metroPlan(seed)) === metro, `seed ${seed}: the metro stays`); console.log(`  seed ${seed}: tower ${k}, in an old save ${k2}, the hunt ${JSON.stringify(huntPlan(seed, 2, 0)) === hunt ? 'stays' : 'moves'}`);
  const again = JSON.stringify(L2); initPlaces(seed, save); ok(JSON.stringify(save.places.list) === again, 'and keeps it');
}
console.log(bad ? `tower: ${bad} of ${n} FAILED` : `tower: ${n} checks passed`);
process.exit(bad ? 1 : 0);
