import { rng, hash } from './rnd.js';
import { floorY, CURB } from './consts.js';
import { footprint, toWorldX, toWorldZ } from './citygen.js';
import { planBuilding } from './bldgen.js';

// Дорога по крышам: соседние плоские крыши одной высоты соединены досками (какие — решает citygen, q.route), на
// первую ведёт пожарная лестница, с последней спущена верёвка. Чистый модуль. Доски и лестницы собирает
// citymesh.buildSite; лезут по ним руками (шлем) или идя в стену (экран, Game.ladderStep).

export const PARAPET = 0.7;
const near = (x, z, r, pad) => x > r[0] - pad && x < r[1] + pad && z > r[2] - pad && z < r[3] + pad;

// Место для лестницы на стенах дома b: глухой простенок на всю высоту, снаружи свободно. { x, z, nx, nz } или null.
function wallSpot(seed, q, b, r, skip = null) {
  const plan = planBuilding(b, seed), out = [], D = b.D;
  for (const [ax, c, L] of [['v', 0, D], ['v', b.L, D], ['u', 0, b.L]]) for (let p = 0.9; p < L - 0.8; p += 0.4) {
    if (plan.wins.some((w) => w.ax === ax && Math.abs(w.c - c) < 0.01 && Math.abs(w.p - p) < w.w / 2 + 0.45)) continue;
    const s = c === 0 ? -1 : 1, at = (k) => (ax === 'v' ? [toWorldX(b, c + s * k, p), toWorldZ(b, c + s * k, p)] : [toWorldX(b, p, c + s * k), toWorldZ(b, p, c + s * k)]);
    const [x, z] = at(0), [ox, oz] = at(0.9), a = at(1), nx = Math.round(a[0] - x), nz = Math.round(a[1] - z);
    if (Math.abs(ox - q.cx) > 41 || Math.abs(oz - q.cz) > 41 || (skip && Math.hypot(skip.x - x, skip.z - z) < 4)) continue;
    if (q.buildings.some((h) => h !== b && near(ox, oz, footprint(h), 0.5)) || q.garages.some((g) => near(ox, oz, [g.x0, g.x1, g.z0, g.z1], 0.6)) || q.props.some((k) => Math.hypot(k.x - ox, k.z - oz) < (k.id === 'car' || k.id === 'wreck' ? 2.8 : 1.2))) continue;
    if (q.trees.some((t) => Math.hypot(t.x - ox, t.z - oz) < (t.kind === 'tree' ? 1.2 : t.r + 0.3)) || q.route.planks.some((k) => near(x, z, [k.x0, k.x1, k.z0, k.z1], 0.8))) continue;
    out.push({ x, z, nx, nz });
  }
  return out.length ? r.pick(out) : null;
}

const cache = new Map();
// { planks, ladders: [{ x, z, nx, nz, y0, y1, top, rope }], gear: [{ id, x, y, z, rot, seed, o }], post } или null.
export function roofRoute(seed, q) {
  if (!q.route) return null;
  const k = `${seed}:${q.key}`, had = cache.get(k);
  if (had && had.q === q) return had.out;
  if (cache.size > 40) cache.clear();
  const r = rng(hash(seed, q.qx, q.qz, 0x400f)), ids = q.route.ids, A = q.buildings[ids[0]], Z = q.buildings[ids[ids.length - 1]], out = { planks: q.route.planks, ladders: [], gear: [], post: null };
  const y = floorY(A.floors), a = wallSpot(seed, q, A, r), z = wallSpot(seed, q, Z, r, a);
  if (a) out.ladders.push({ ...a, y0: CURB, y1: y + PARAPET, top: y + PARAPET, rope: false });
  if (z) out.ladders.push({ ...z, y0: CURB, y1: y + PARAPET, top: y + PARAPET, rope: true });
  // что лежит наверху: ящики на средней и последней крыше
  for (const n of ids.slice(1)) {
    const b = q.buildings[n];
    for (let t = 0; t < 12; t++) {
      const u = b.L * r.range(0.25, 0.75), v = b.D * r.range(0.3, 0.7), x = toWorldX(b, u, v), w = toWorldZ(b, u, v);
      if (q.route.planks.some((p) => near(x, w, [p.x0, p.x1, p.z0, p.z1], 1.6))) continue;
      out.gear.push({ id: 'crate', x, y, z: w, rot: r.int(4), seed: r.int(0x7fffffff), o: { tag: 'roof' } });
      const s = r.chance(0.5) ? 1 : -1, vu = u + s * 2.4 > 1 && u + s * 2.4 < b.L - 1 ? u + s * 2.4 : u - s * 2.4;
      if (!out.post) out.post = { x: toWorldX(b, vu, v), y, z: toWorldZ(b, vu, v) };
      break;
    }
  }
  cache.set(k, { q, out });
  return out;
}
