// Мир для проверок в node: столкновения нескольких кварталов, кусты, пути — то же, что игра даёт машинам.
import { Solids } from '../js/phys.js';
import { Nav } from '../js/nav.js';
import { Town, buildSite, buildFrame, buildFar } from '../js/citymesh.js';
import { inDistrict } from '../js/citygen.js';
import { metroBase } from '../js/metro.js';
import { DOOR, doorHp, doorBreakable, doorFace } from '../js/robots.js';

export function makeWorld(seed, quarters, { frames = true } = {}) {
  const s = new Solids(), town = new Town(seed), bushes = [], spots = [], doors = [];
  s.base = metroBase(seed);
  const add = (c) => {
    s.addMany(c.key, c.solids);
    for (const r of c.ramps) s.add({ x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1, z0: r.z0, z1: r.z1, ramp: { ax: r.ax, ya: r.ya, yb: r.yb, th: r.th }, own: c.key });
    for (const bl of c.blocks) {
      const P = c.parts[bl.part], box = s.add({ x0: bl.box[0], x1: bl.box[1], y0: bl.box[2], y1: bl.box[3], z0: bl.box[4], z1: bl.box[5], own: c.key, on: !(Math.abs(P.init) > 0.45) });
      if (!P.door) continue;
      // дверь для машин: то же, что отдаёт город в игре (city.js: doorsNear)
      const D = { ...doorFace(bl.box), id: `${c.key}:${P.id}`, P, box, hp: doorHp(P), breakable: doorBreakable(P), out: !!P.out, shut: () => box.on, hit: null, name: P.name };
      D.hit = (dmg) => { if (D.hp <= 0) D.hp = DOOR.again; D.hp -= dmg; if (D.hp > 0) return false; box.on = false; s.ver++; return true; };
      D.set = (shut) => { if (box.on !== shut) { box.on = shut; s.ver++; } };
      doors.push(D);
    }
  };
  const far = buildFar(seed), mine = new Set(quarters.map((q) => `q${q[0]}_${q[1]}`));
  s.addMany('far', far.solids);
  // дома без каркаса — силуэты-преграды
  for (const sh of far.shells) if (!frames || !mine.has(sh.id.replace(/^place:(.*):\d+$/, 'q$1_0').replace(/_\d+$/, ''))) s.add({ x0: sh.box[0], x1: sh.box[1], y0: sh.box[2], y1: sh.box[3], z0: sh.box[4], z1: sh.box[5], own: 'far' });
  for (const [qx, qz] of quarters) {
    if (!inDistrict(qx, qz)) continue;
    const site = buildSite(seed, qx, qz);
    add(site); bushes.push(site.bushes); spots.push(...site.spots);
    if (frames) for (const b of town.quarter(qx, qz).buildings) add(buildFrame(town.plan(b.id)));
  }
  s.ver++;
  const player = { x: 0, y: 0, z: 0, eye: 1.62, speed: 0, lamp: false, dead: false, hp: 100 };
  const log = [];
  const env = {
    solids: s, nav: new Nav(s), base: s.base, lightAt: () => 1, bushes: () => bushes, player, town, log, drops: [],
    allDoors: doors,
    doors: (x, y, z, rad) => doors.filter((D) => D.y <= y + 1.2 && D.box.y1 >= y + 0.6 && Math.abs(D.x - x) <= rad && Math.abs(D.z - z) <= rad),
    hurt(dmg, x, y, z, kind) { player.hp -= dmg; log.push(['hurt', dmg, kind]); if (player.hp <= 0) player.dead = true; },
    drop(id, n) { env.drops.push([id, n]); },
    event(kind, r) { log.push([kind, r ? r.id : null]); },
  };
  return env;
}
