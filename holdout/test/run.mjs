// Проверки чистых модулей Holdout: генератор домов, мебель, добыча, ключи, сумка, физика тела.
// Запуск из корня репозитория: node holdout/test/run.mjs [зерно…]. Без зависимостей.
import { quarter, toWorldX, toWorldZ } from '../js/citygen.js';
import { planBuilding, furnishUnit, furnishCommons } from '../js/bldgen.js';
import { FURN, makeFurn } from '../js/furn.js';
import { LOOT, rollSpot } from '../js/loot.js';
import { ITEMS, keyOf } from '../js/items.js';
import { Bag } from '../js/player.js';
import { buildSite, buildFrame, buildUnit } from '../js/citymesh.js';
import { Solids, Body } from '../js/phys.js';
import { rng } from '../js/rnd.js';
import { floorY, ROOM_H, GRAB } from '../js/consts.js';
import { groundBase } from '../js/citygen.js';

let failed = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failed++; if (failed <= 25) console.log('  FAIL', msg); } };
const seeds = process.argv.slice(2).map(Number).filter((n) => n > 0);
if (!seeds.length) seeds.push(1, 2, 7);

function addChunk(s, c) {
  s.addMany(c.key, c.solids);
  for (const r of c.ramps) s.add({ x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1, z0: r.z0, z1: r.z1, ramp: { ax: r.ax, ya: r.ya, yb: r.yb, th: r.th }, own: c.key });
}

for (const seed of seeds) {
  const q = quarter(seed, 0, 0);
  const stat = { units: 0, items: 0, parts: 0, spots: 0, loot: 0, locked: 0, burnt: 0, tris: 0, maxUnit: 0 };
  for (const b of q.buildings) {
    const plan = planBuilding(b, seed), frame = buildFrame(plan);
    stat.tris += frame.geo.tris;
    const keysFound = new Map();
    const note = (c) => { for (const s of c.spots) if (s.item.startsWith('key:')) keysFound.set(s.item, (keysFound.get(s.item) || 0) + 1); };
    note(frame);
    ok(furnishCommons(plan).filter((i) => i.id === 'mailbox').length === plan.units.filter((u) => u.kind !== 'shop').length, `${b.id}: a mailbox per apartment`);
    for (const u of plan.units) {
      stat.units++;
      if (u.state === 'locked') stat.locked++; else if (u.state === 'burnt') stat.burnt++;
      // вход и связность комнат
      ok(!!u.entry, `${u.key}: has an entry`);
      const seen = new Set([u.entry.a]);
      for (let ch = true; ch;) { ch = false; for (const d of u.doors) { if (d.b < 0) continue; if (seen.has(d.a) !== seen.has(d.b)) { seen.add(d.a); seen.add(d.b); ch = true; } } }
      ok(seen.size === u.rooms.length, `${u.key}: all rooms reachable (${seen.size}/${u.rooms.length})`);
      for (const r of u.rooms) ok(r.i.u1 - r.i.u0 > 0.9 && r.i.v1 - r.i.v0 > 0.9, `${u.key}: room ${r.t} is not a slit`);
      for (const w of u.wins) ok(w.p - w.w / 2 > (w.ax === 'u' ? u.u0 : u.v0) + 0.1 && w.p + w.w / 2 < (w.ax === 'u' ? u.u1 : u.v1) - 0.1, `${u.key}: window inside its wall`);
      // ключ запертой квартиры: в том же подъезде, у открытых соседей
      if (u.state === 'locked') {
        ok(!!u.keyAt, `${u.key}: locked has a key place`);
        if (u.keyAt && u.keyAt.where === 'neighbor') { const host = plan.byKey.get(u.keyAt.unit); ok(host && host.state === 'open' && host.sec === u.sec, `${u.key}: key host is an open neighbour`); }
      }
      // мебель: в своей комнате, не в проёмах, не друг в друге
      const items = furnishUnit(plan, u), rects = [];
      for (const it of items) {
        stat.items++;
        const def = FURN[it.id], odd = it.rot & 1, hw = (odd ? def.d : def.w) / 2, hd = (odd ? def.w : def.d) / 2;
        const rc = { u0: it.u - hw, u1: it.u + hw, v0: it.v - hd, v1: it.v + hd, id: it.id, y0: it.y, y1: it.y + def.h };
        if (it.room >= 0) { const I = u.rooms[it.room].i; ok(rc.u0 > I.u0 - 0.02 && rc.u1 < I.u1 + 0.02 && rc.v0 > I.v0 - 0.02 && rc.v1 < I.v1 + 0.02, `${u.key}: ${it.id} inside room ${u.rooms[it.room].t}`); }
        if (def.solid && it.room >= 0 && it.id !== 'counter') {
          for (const d of u.doors) {
            if (d.a !== it.room && d.b !== it.room) continue;
            const a = d.p - d.w / 2 + 0.05, c = d.p + d.w / 2 - 0.05, zone = d.ax === 'u' ? { u0: a, u1: c, v0: d.c - 0.45, v1: d.c + 0.45 } : { u0: d.c - 0.45, u1: d.c + 0.45, v0: a, v1: c };
            ok(!(rc.u0 < zone.u1 && rc.u1 > zone.u0 && rc.v0 < zone.v1 && rc.v1 > zone.v0), `${u.key}: ${it.id} blocks a door of ${u.rooms[it.room].t}`);
          }
          for (const o of rects) ok(!(rc.u0 < o.u1 - 0.03 && rc.u1 > o.u0 + 0.03 && rc.v0 < o.v1 - 0.03 && rc.v1 > o.v0 + 0.03), `${u.key}: ${it.id} overlaps ${o.id}`);
          rects.push(rc);
        }
      }
      // сборка помещения: числа, ручки, вещи
      const c = buildUnit(plan, u);
      stat.tris = Math.max(stat.tris, 0); stat.maxUnit = Math.max(stat.maxUnit, c.geo.tris);
      stat.parts += c.parts.length; stat.spots += c.spots.length;
      ok(c.geo.tris < 28000, `${u.key}: ${c.geo.tris} triangles`);
      let bad = 0; for (const v of c.geo.pos) if (!Number.isFinite(v)) bad++;
      ok(!bad, `${u.key}: no NaN in the mesh`);
      const fy = floorY(u.f);
      for (const p of c.parts) {
        const hy = p.y + p.handle[1] - fy;
        ok(hy > -0.01 && hy < 2.25, `${u.key}: handle of ${p.name} at ${hy.toFixed(2)} m is within reach`);
        ok(Number.isFinite(p.max) && Math.abs(p.max) > 0.05, `${u.key}: ${p.name} moves`);
      }
      // открывается только то, за чем что-то лежит, и столько же пустого; ручка у такого жёлтая
      {
        const furn = c.parts.filter((p) => !p.door), fullSet = new Set();
        for (const s of c.spots) { if (s.part >= 0) fullSet.add(s.part); if (s.need) for (const i of s.need) fullSet.add(i); }
        const full = [...fullSet].filter((i) => !c.parts[i].door).length;
        ok(furn.length <= full * 2, `${u.key}: ${furn.length} parts open for ${full} that hold something`);
        ok(c.spots.every((s) => s.part >= -1 && (!s.need || s.need.length > 0)), `${u.key}: every hidden item is behind a part that opens`);
        ok(c.parts.every((p) => p.door ? p.boxes.some((b) => b[6] === GRAB) : p.hb < 0 || p.boxes[p.hb][6] === GRAB), `${u.key}: what opens has a yellow handle`);
        stat.open = (stat.open || 0) + furn.length;
      }
      for (const s of c.spots) {
        ok(ITEMS[s.item] || s.item.startsWith('key:'), `${u.key}: item ${s.item} exists`);
        ok(s.part < c.parts.length && (!s.need || s.need.every((i) => i < c.parts.length)), `${u.key}: spot refers to its parts`);
        if (!s.item.startsWith('key:')) stat.loot += s.n;
      }
      note(c);
      // та же квартира второй раз — та же самая
      if (u.i % 17 === 0) { const c2 = buildUnit(plan, u); ok(c2.geo.tris === c.geo.tris && JSON.stringify(c2.spots) === JSON.stringify(c.spots), `${u.key}: deterministic`); }
    }
    for (const u of plan.units) if (u.state === 'locked') ok(keysFound.get(keyOf(u.key)) === 1, `${u.key}: exactly one key in the world (${keysFound.get(keyOf(u.key)) || 0})`);
    ok(keysFound.size === plan.units.filter((u) => u.state === 'locked').length, `${b.id}: no stray keys`);

    // лестница: тело поднимается с первого этажа на последний и стоит на площадке
    const s = new Solids(); s.base = groundBase; addChunk(s, frame);
    const sec = plan.secs[0], body = new Body(s), W = (u, v) => [toWorldX(b, u, v), toWorldZ(b, u, v)];
    const goTo = (u, v) => { const [tx, tz] = W(u, v); for (let i = 0; i < 900; i++) { const dx = tx - body.x, dz = tz - body.z, d = Math.hypot(dx, dz); if (d < 0.12) return true; const st = Math.min(d, 3.4 / 60); body.step(1 / 60, dx / d * st, dz / d * st); } return false; };
    let [x, z] = W(sec.uc - 0.6, b.D - 0.9);
    body.place(x, floorY(0), z); body.step(1 / 60, 0, 0);
    let climbed = true;
    for (let f = 0; f < b.floors - 1 && climbed; f++) climbed = goTo(sec.uc + 0.7, b.D - 1.2) && goTo(sec.uc + 0.7, b.D - 4.6) && goTo(sec.uc - 0.7, b.D - 4.6) && goTo(sec.uc - 0.7, b.D - 0.9);
    ok(climbed && Math.abs(body.y - floorY(b.floors - 1)) < 0.02, `${b.id}: stairs lead to the top floor (y ${body.y.toFixed(2)} of ${floorY(b.floors - 1)})`);
    // под маршем пусто: у почтовых ящиков луч руки и взгляд ничем не задеты, а сам марш — плита в 0.2 м
    if (b.floors > 1) {
      const f0 = floorY(0), R = (u0, y0, v0, u1, y1, v1) => { const [ax, az] = W(u0, v0), [bx, bz] = W(u1, v1), dx = bx - ax, dy = y1 - y0, dz = bz - az, l = Math.hypot(dx, dy, dz); return s.ray(ax, y0, az, dx / l, dy / l, dz / l, l) / l; };
      const vl = b.D - 1.5, uL = sec.uc - 0.7, uR = sec.uc + 0.7;
      ok(R(uL, f0 + 1.45, vl + 0.5, uL - 0.4, f0 + 1.2, vl - 0.6) >= 1, `${b.id}: a hand reaches the mailboxes under the flight`);
      ok(R(uL, f0 + 1.0, vl + 0.3, uL, f0 + 1.0, vl - 2.3) >= 1, `${b.id}: clear sight under the second flight`);
      const up = R(uL, f0 + 0.5, vl - 0.84, uL, f0 + 3.5, vl - 0.84) * 3;
      ok(Math.abs(up - 1.8) < 0.02, `${b.id}: the second flight's underside is where it is drawn (${up.toFixed(2)} m above the hand, want 1.80)`);
      ok(!s.solidAt(...((p) => [p[0], f0 + 1.6, p[1]])(W(uL, vl - 0.84))) && s.solidAt(...((p) => [p[0], f0 + 2.4, p[1]])(W(uL, vl - 0.84))), `${b.id}: air under the flight, concrete inside it`);
      // над первым маршем — воздух, а сверху вниз луч упирается в ступени
      ok(R(uR, f0 + 1.2, vl + 0.3, uR, f0 + 1.2, vl - 0.6) >= 1, `${b.id}: nothing in the air above the first steps`);
      const down = R(uR, f0 + 2.5, vl - 1.26, uR, f0, vl - 1.26) * 2.5;
      ok(Math.abs(down - 1.75) < 0.02, `${b.id}: a ray from above lands on the first flight (${down.toFixed(2)}, want 1.75)`);
    }
    // и не проваливается сквозь перекрытие, и не проходит сквозь стену квартиры
    ok(s.fits(body.x, body.y, body.z, body.r, 1.75), `${b.id}: body fits on the top landing`);
    // стена между площадкой и квартирой цела: с площадки в неё не пройти мимо двери
    const side = plan.units.find((un) => un.sec === 0 && un.f === b.floors - 1 && un.entry.ax === 'v');
    if (side) { const dir = Math.sign(side.entry.c - sec.uc), [wx2, wz2] = W(side.entry.c + dir * 0.5, b.D - 3.0); ok(!goTo(side.entry.c + dir * 0.5, b.D - 3.0) && Math.hypot(wx2 - body.x, wz2 - body.z) > 0.3, `${b.id}: the wall between landing and apartment holds`); }
  }
  const site = buildSite(seed);
  stat.tris += site.geo.tris;
  ok(site.spots.some((sp) => sp.item === 'flashlight' && sp.tag === 'glove'), 'a flashlight waits in the glove box of the start car');
  ok(stat.tris < 180000, `static city is ${stat.tris} triangles`);
  console.log(`seed ${seed}:`, JSON.stringify(stat));
}

// --- добыча
for (const [tag, t] of Object.entries(LOOT)) { ok(t.p >= 0 && t.p <= 1, `loot ${tag}: chance`); for (const it of t.items) ok(ITEMS[it[0]] && it[2] >= 1 && it[3] >= it[2] && it[3] <= ITEMS[it[0]].stack * 2, `loot ${tag}: ${it[0]} amounts`); }
{ let n = 0; for (let i = 0; i < 4000; i++) if (rollSpot('fridge', 12345, i)) n++; ok(Math.abs(n / 4000 - LOOT.fridge.p) < 0.03, `fridge chance holds (${(n / 4000).toFixed(3)} vs ${LOOT.fridge.p})`); }
ok(JSON.stringify(rollSpot('kdrawer', 77, 3)) === JSON.stringify(rollSpot('kdrawer', 77, 3)), 'loot roll is deterministic');
for (const id of Object.keys(FURN)) { const f = makeFurn(id, rng(5), {}); for (const sp of f.spots) ok(LOOT[sp.tag], `furniture ${id}: loot table ${sp.tag}`); for (const p of f.parts) ok(p.boxes.length && p.handle.length === 3, `furniture ${id}: part has a handle`); }

// --- сумка
{
  const bag = new Bag();
  ok(bag.add('nails', 45) === 45 && bag.used() === Math.ceil(45 / ITEMS.nails.stack), 'nails stack into cells');
  ok(bag.add('nails', 5) === 5 && bag.count('nails') === 50, 'a started stack is topped up first');
  for (let i = 0; i < 40; i++) bag.add('hammer', 1);
  ok(bag.used() === bag.size && bag.add('can', 1) === 0, 'a full bag takes nothing');
  ok(bag.room('nails') === bag.cells.filter((c) => c && c.id === 'nails').reduce((a, c) => a + ITEMS.nails.stack - c.n, 0), 'room counts only its own stacks when full');
  ok(bag.add('key:a/0/1/L') === 1 && bag.add('key:a/0/1/L') === 0 && bag.used() === bag.size, 'keys take no cells and do not repeat');
  const got = bag.takeAt(0, 3);
  ok(got && got.n === 3, 'takeAt gives what was asked');
  const copy = new Bag().load(JSON.parse(JSON.stringify(bag.toJSON())));
  ok(JSON.stringify(copy.toJSON()) === JSON.stringify(bag.toJSON()), 'bag survives save and load');
}

// --- тело: ступень, стена, край
{
  const s = new Solids();
  s.add({ x0: 2, x1: 4, y0: 0, y1: 0.4, z0: -1, z1: 1, own: 'a' });        // ступень: тело встаёт само
  s.add({ x0: 6, x1: 8, y0: 0, y1: 2.0, z0: -1, z1: 1, own: 'a' });        // стена с краем: только схватившись
  s.add({ x0: 5.9, x1: 6, y0: 0, y1: 1.2, z0: -1, z1: 1, own: 'a' });      // тонкий выступ перед ней
  const b = new Body(s);
  b.place(0, 0, 0);
  for (let i = 0; i < 60; i++) b.step(1 / 60, 3 / 60, 0);
  ok(Math.abs(b.y - 0.4) < 0.01 && b.x > 2.5, `body steps up 0.4 m (y ${b.y.toFixed(2)})`);
  for (let i = 0; i < 200; i++) b.step(1 / 60, 3 / 60, 0);
  ok(b.x < 5.9 - b.r + 0.01 && b.onGround, `a wall stops the body (x ${b.x.toFixed(2)})`);
  b.step(1 / 60, 0, 0, true);
  let caught = false;
  for (let i = 0; i < 40 && !caught; i++) { b.step(1 / 60, 3 / 60, 0); caught = b.catch(1, 0); }
  ok(caught, 'a jump at the wall catches an edge');
  ok(b.hang.top === 2.0, `of the two edges in front, the higher one within reach is taken (${b.hang.top})`);
  for (let i = 0; i < 400 && b.hang.on; i++) b.hangStep(1 / 60, 1, 0, false, false);
  for (let i = 0; i < 10; i++) b.step(1 / 60, 0, 0);
  ok(Math.abs(b.y - 2.0) < 0.01 && b.onGround && b.x > 6, `climbs over the edge (y ${b.y.toFixed(2)})`);
  ok(s.ledge(5.95, 1.2, 0, 0.5) !== null && s.ledge(7, 2.0, 0, 0.5) === null, 'a hand finds an edge, not the middle of a roof');
  s.remove('a');
  ok(s.near(-10, 10, -10, 10).length === 0, 'removed boxes are gone');
}

// --- притяжение: широкое наведение и дуга, которая обходит преграду
{
  const { PULL, aimAt, pickArc, arcAt } = await import('../js/pull.js');
  ok(aimAt(0, 1, 0, 0, 0, -1, 0.35, 1, -1.5) && aimAt(0, 1, 0, 0, 0, -1, 0.5, 1, -2) && !aimAt(0, 1, 0, 0, 0, -1, 1.2, 1, -1.5), 'a beam passing 35–50 cm from an item still marks it; 1.2 m away — does not');
  ok(aimAt(0, 1, 0, 0, 0, -1, 0.05, 1, -1.5).score < aimAt(0, 1, 0, 0, 0, -1, 0.3, 1, -1.5).score, 'the nearer to the beam, the better');
  ok(!aimAt(0, 1, 0, 0, 0, -1, 0.5, 1, -1.5) && aimAt(0, 1, 0, 0, 0, -1, 0.5, 1, -1.5, PULL, PULL.keep), 'an item already marked holds on a little farther from the beam');
  // полка над вещью: высокая дуга в неё упирается, прямая — нет
  const s = new Solids();
  s.addMany('t', [-1, 1, 1.25, 1.3, -2.4, -0.6]);
  const ray = (x, y, z, dx, dy, dz, len) => s.ray(x, y, z, dx, dy, dz, len);
  const under = pickArc(ray, 0, 0.9, -2, 0, 1.0, 0, 0.8, 0.25), open = pickArc(ray, 3, 0.9, -2, 3, 1.0, 0, 0.8, 0.25);
  ok(open.g === PULL.lifts[0] && open.hits === 0, 'in the open the item flies the high arc');
  ok(under.hits === 0 && under.g < PULL.lifts[0], `under a shelf it takes a lower one that clears it (lift ${under.g})`);
  const pt = arcAt(0, 0, 0, 2, 1, 0, 1, 4, 0.5, {});
  ok(Math.abs(pt.x - 1) < 1e-9 && Math.abs(pt.y - 1) < 1e-9, 'an arc is the straight line plus its lift');
}

console.log(failed ? `${failed} of ${checks} checks FAILED` : `all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
