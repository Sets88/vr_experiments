import { rng, hash } from './rnd.js';
import { quarter, footprint, groundBase, inDistrict, toWorldX, toWorldZ, quarterOf, zoneOf } from './citygen.js';
import { QUARTER } from './consts.js';
import { ITEMS } from './items.js';

// Сборщик (gleaner): машина, которая не дерётся, а ходит по дворам от подъезда к подъезду, собирает добро и носит в
// тайник. Подстрелил — достанется то, что на нём; прошёл следом незамеченным — весь тайник. Заметил игрока или
// услышал выстрел — убегает, и тайник пропадает: наутро новый сборщик ходит по другому кругу.
//
// План (gleanPlan) — чистая функция зерна, района и номера: кварталы, подъезды, тайник, круг. Ход машины —
// robots.gleanStep; здесь же — Gleaners: когда он появляется, что в тайнике и что об этом знает игрок.

export const GL = {
  day: 2,             // первый — на второй день
  hours: [7, 20],     // выходит в эти часы
  zones: 4,           // районы 0–3
  doors: 3,           // подъездов на круге
  door: 14, den: 9,   // секунд у подъезда и у тайника
  trips: [2, 5],      // ходок в тайнике сразу и самое большее
  reach: 3, show: 24, // тайник найден; с какого расстояния вещи уже лежат
  told: 34, seen: 40, // подсказка; последнее место на карте
};

const P = 1;      // клетка сетки, м
// Свободно ли место: прямоугольники домов, гаражей, машин и прочего квартала с запасом pad.
function blocks(q, pad) {
  const out = q.buildings.map((b) => footprint(b, pad));
  for (const g of q.garages) out.push([g.x0 - pad, g.x1 + pad, g.z0 - pad, g.z1 + pad]);
  for (const p of q.props) {
    if (p.gone) continue;
    const car = p.id === 'car' || p.id === 'wreck', a = car ? 2.3 : 0.8, b = car ? 1 : 0.8, k = pad * 0.6;
    out.push(p.rot & 1 ? [p.x - a - k, p.x + a + k, p.z - b - k, p.z + b + k] : [p.x - b - k, p.x + b + k, p.z - a - k, p.z + a + k]);
  }
  for (const r of q.rubble) if (!r.gone) out.push([r.x - 1.6 - pad, r.x + 1.6 + pad, r.z - 1.6 - pad, r.z + 1.6 + pad]);
  for (const t of q.trees) if (t.kind === 'tree') out.push([t.x - 0.3 - pad * 0.6, t.x + 0.3 + pad * 0.6, t.z - 0.3 - pad * 0.6, t.z + 0.3 + pad * 0.6]);
  if (q.special) { for (const b of q.special.blocks) out.push([b[0] - pad, b[1] + pad, b[2] - pad, b[3] + pad]); for (const p of q.special.items) if (p.y < 0.5) out.push([p.x - 0.8 - pad * 0.6, p.x + 0.8 + pad * 0.6, p.z - 0.8 - pad * 0.6, p.z + 0.8 + pad * 0.6]); }
  if (q.play) out.push([q.play.x - 4.6, q.play.x + 4.6, q.play.z - 4.6, q.play.z + 4.6]);
  return out;
}
const inside = (rs, x, z) => rs.some((r) => x > r[0] && x < r[1] && z > r[2] && z < r[3]);

// Сетка проходимости кварталов x0…x1, z0…z1 и путь по ней.
class Grid {
  constructor(seed, qx0, qx1, qz0, qz1) {
    const Q = QUARTER;
    this.x0 = (qx0 - 0.5) * Q - 4; this.z0 = (qz0 - 0.5) * Q - 4;
    this.w = Math.ceil(((qx1 - qx0 + 1) * Q + 8) / P); this.h = Math.ceil(((qz1 - qz0 + 1) * Q + 8) / P);
    this.a = new Uint8Array(this.w * this.h);
    for (let qx = qx0 - 1; qx <= qx1 + 1; qx++) for (let qz = qz0 - 1; qz <= qz1 + 1; qz++) for (const r of blocks(quarter(seed, qx, qz), 0.9)) {
      const i0 = Math.max(0, Math.ceil((r[0] - this.x0) / P)), i1 = Math.min(this.w - 1, Math.floor((r[1] - this.x0) / P)), j0 = Math.max(0, Math.ceil((r[2] - this.z0) / P)), j1 = Math.min(this.h - 1, Math.floor((r[3] - this.z0) / P));
      for (let j = j0; j <= j1; j++) this.a.fill(1, j * this.w + i0, j * this.w + i1 + 1);
    }
  }
  cell(x, z) {
    const ci = Math.round((x - this.x0) / P), cj = Math.round((z - this.z0) / P);
    for (let r = 0; r < 5; r++) for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) === r && i > 0 && j > 0 && i < this.w - 1 && j < this.h - 1 && !this.a[j * this.w + i]) return j * this.w + i;
    return -1;
  }
  see(a, b) {
    const w = this.w, ax = a % w, ay = (a / w) | 0, dx = (b % w) - ax, dy = ((b / w) | 0) - ay, n = Math.ceil(Math.hypot(dx, dy) * 4);
    for (let k = 1; k < n; k++) if (this.a[Math.round(ay + dy * k / n) * w + Math.round(ax + dx * k / n)]) return false;
    return true;
  }
  // Кратчайший путь между точками: спрямлённая ломаная [[x, z], …] или null.
  path(from, to) {
    const s = this.cell(...from), g = this.cell(...to), w = this.w;
    if (s < 0 || g < 0) return null;
    const cost = new Float32Array(this.a.length).fill(Infinity), prev = new Int32Array(this.a.length).fill(-1), B = [[g]], N = [[1, 1], [-1, 1], [w, 1], [-w, 1], [w + 1, 1.414], [w - 1, 1.414], [-w + 1, 1.414], [-w - 1, 1.414]];
    cost[g] = 0;
    // волна от цели по корзинам в метр
    for (let d = 0; d < B.length && cost[s] === Infinity; d++) for (const c of B[d] || []) {
      if (Math.floor(cost[c]) < d) continue;
      for (const [o, k] of N) {
        const n = c + o, v = cost[c] + k, i = n % w;
        if (n < 0 || n >= this.a.length || i === 0 || i === w - 1 || this.a[n] || v >= cost[n]) continue;
        cost[n] = v; prev[n] = c; (B[Math.floor(v)] || (B[Math.floor(v)] = [])).push(n);
      }
    }
    if (cost[s] === Infinity) return null;
    const cells = [s];
    while (cells[cells.length - 1] !== g) cells.push(prev[cells[cells.length - 1]]);
    const out = [s];
    for (let i = 0; i < cells.length - 1;) { let j = Math.min(cells.length - 1, i + 60); while (j > i + 1 && !this.see(cells[i], cells[j])) j--; out.push(cells[j]); i = j; }
    return out.map((c) => [this.x0 + (c % w) * P, this.z0 + ((c / w) | 0) * P]);
  }
}

// Подъезды квартала, у которых он останавливается: точка перед дверью.
function doorsOf(q) {
  const out = [];
  for (const b of q.buildings) for (let s = 0; s < b.nsec; s++) { const u = (s + 0.5) * b.L / b.nsec; out.push([toWorldX(b, u, b.D + 2), toWorldZ(b, u, b.D + 2)]); }
  return out;
}

// План сборщика номер n района zone, если игрок в квартале (px, pz): { zone, n, qx, qz — где собирает, den: { qx, qz,
// x, y, z }, guard: [x, z] | null, route — замкнутый круг, stops: [{ s, den }], total } или null.
export function gleanPlan(seed, zone, n, px, pz) {
  const r = rng(hash(seed, zone, n, 0x91ea)), near = [], ok = (x, z) => inDistrict(x, z) && zoneOf(z) === zone;
  for (let d = 1; d <= 3 && near.length < 3; d++) for (let x = px - d; x <= px + d; x++) for (let z = pz - d; z <= pz + d; z++) if (Math.max(Math.abs(x - px), Math.abs(z - pz)) === d && ok(x, z)) near.push([x, z]);
  for (let t = 0; t < 14 && near.length; t++) {
    const [qx, qz] = r.pick(near), side = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [qx + a, qz + b]).filter(([x, z]) => ok(x, z) && !(x === 0 && z === 0));
    if (!side.length) continue;
    const [dx, dz] = r.pick(side), q = quarter(seed, dx, dz), rs = blocks(q, 1.7), tight = blocks(q, 0.4);
    // тайник — за домом, у глухой стены
    let den = null;
    for (let k = 0; k < 40 && !den; k++) {
      const b = r.pick(q.buildings), u = b.L * r.range(0.1, 0.9), v = k & 1 ? b.D + r.range(2.4, 5) : -r.range(2.4, 4), x = toWorldX(b, u, v), z = toWorldZ(b, u, v);
      if (Math.abs(x - q.cx) < 39 && Math.abs(z - q.cz) < 39 && !inside(rs, x, z)) den = { qx: dx, qz: dz, x: +x.toFixed(2), y: groundBase(x, z), z: +z.toFixed(2) };
    }
    if (!den) continue;
    const grid = new Grid(seed, Math.min(qx, dx), Math.max(qx, dx), Math.min(qz, dz), Math.max(qz, dz));
    const doors = doorsOf(quarter(seed, qx, qz)).map((p) => [p, r()]).sort((a, b) => a[1] - b[1]).slice(0, GL.doors).map((x) => x[0]);
    if (doors.length < 2) continue;
    // по кругу: чтобы не бегал взад-вперёд, подъезды — по углу вокруг середины квартала
    doors.sort((a, b) => Math.atan2(a[1] - qz * QUARTER, a[0] - qx * QUARTER) - Math.atan2(b[1] - qz * QUARTER, b[0] - qx * QUARTER));
    const pts = [[den.x, den.z], ...doors], route = [], stops = [];
    let total = 0, bad = false;
    for (let i = 0; i < pts.length && !bad; i++) {
      const leg = grid.path(pts[i], pts[(i + 1) % pts.length]);
      if (!leg) { bad = true; break; }
      stops.push({ s: total, den: i === 0, wait: i ? GL.door : GL.den });
      for (let k = 0; k < leg.length - 1; k++) { route.push(leg[k]); total += Math.hypot(leg[k + 1][0] - leg[k][0], leg[k + 1][1] - leg[k][1]); }
    }
    if (bad || total < 80) continue;
    let guard = null;
    for (let k = 0; zone && k < 30 && !guard; k++) { const a = r.range(0, 6.283), d = r.range(3, 6), x = den.x + Math.cos(a) * d, z = den.z + Math.sin(a) * d; if (!inside(tight, x, z)) guard = [x, z]; }
    return { zone, n, qx, qz, den, guard, route, stops, total };
  }
  return null;
}

// Что приносит одна ходка: три стопки по району. Первой в тайнике лежит вещь подороже.
const LOOT = [
  [[['can', 1, 2], 5], [['water', 1, 2], 5], [['cloth', 2, 3], 3], [['tape', 1, 2], 4], [['wire', 2, 3], 4], [['electronics', 1, 2], 3], [['glass', 1, 2], 2], [['glue', 1, 2], 2], [['bandage', 1, 2], 4], [['ammo9', 4, 8], 3], [['nails', 5, 9], 4], [['spring', 1, 2], 2]],
  [[['can', 1, 2], 4], [['water', 1, 2], 4], [['lead', 2, 3], 3], [['powder', 1, 2], 3], [['chem', 1, 2], 3], [['sheet', 1, 2], 3], [['ammo9j', 4, 8], 3], [['shell', 3, 5], 3], [['bandage', 1, 2], 3], [['picks', 1, 2], 3], [['electronics', 1, 3], 3]],
  [[['can', 1, 2], 3], [['water', 1, 2], 3], [['electronics', 2, 4], 4], [['wire', 2, 4], 3], [['sheet', 1, 3], 4], [['ammo76j', 3, 6], 3], [['battery', 1, 2], 3], [['powder', 1, 3], 3], [['medkit', 1, 1], 2], [['gunparts', 1, 2], 3]],
  [[['can', 1, 2], 3], [['water', 1, 2], 3], [['fuel', 1, 3], 4], [['sheet', 2, 3], 4], [['filter', 1, 2], 4], [['ammo76c', 2, 5], 3], [['battery', 1, 2], 3], [['gunparts', 1, 3], 3], [['medkit', 1, 1], 2], [['lead', 2, 4], 2]],
];
const PRIZE = [[['medkit', 1], ['gunparts', 2], ['picks', 3], ['battery', 1]], [['medkit', 1], ['gunparts', 3], ['gren', 1]], [['ammo76c', 5], ['gunparts', 4], ['gren', 2]], [['tungsten', 2], ['grenheat', 1], ['ammo76t', 4]]];
export function tripLoot(seed, zone, n, trip) { const r = rng(hash(seed, zone, n, trip, 0x100d)); return Array.from({ length: 3 }, () => { const [id, a, b] = r.weighted(LOOT[zone]); return [id, a + r.int(b - a + 1)]; }); }
export function denLoot(seed, zone, n, trips) {
  const sum = new Map(), add = ([id, k]) => sum.set(id, (sum.get(id) || 0) + k);
  add(rng(hash(seed, zone, n, 0x9412)).pick(PRIZE[zone]));
  for (let t = 0; t < trips; t++) tripLoot(seed, zone, n, t).forEach(add);
  return [...sum];
}
for (const list of [...LOOT.map((l) => l.map((x) => x[0])), ...PRIZE]) for (const [id] of list) if (!ITEMS[id]) throw new Error(`gleaner: no item ${id}`);

// Тайник: ящики, мешок и груда хлама под навесом из листа.
export const DEN = [[0, 0.2, 0, 0.62, 0.4, 0.46, 0x6f5a3a], [0, 0.41, 0, 0.66, 0.03, 0.5, 0x57452c], [0.5, 0.14, 0.22, 0.36, 0.28, 0.3, 0x55606a], [-0.46, 0.16, 0.2, 0.34, 0.3, 0.34, 0x4c5a3a, 'o'], [0.08, 0.5, 0.02, 0.4, 0.16, 0.34, 0x5c6670],
  [-0.12, 0.6, 0.06, 0.2, 0.1, 0.2, 0x8a5a3c], [0.3, 0.06, -0.42, 0.3, 0.12, 0.2, 0x3a424a], [-0.4, 0.05, -0.36, 0.34, 0.08, 0.1, 0x8a949e], [0.56, 0.5, -0.1, 0.04, 1, 0.04, 0x3a424a], [-0.62, 0.5, -0.1, 0.04, 1, 0.04, 0x3a424a], [0, 1.02, -0.06, 1.4, 0.03, 0.9, 0x5b616b]];

export class Gleaners {
  constructor(g) { this.g = g; this.plan = null; }
  get s() { return this.g.save.gleaner || null; }
  squad() { return this.g.robots.squads.find((q) => q.glean) || null; }
  // План того, кто сейчас в сохранении.
  now() {
    const s = this.s;
    if (!s) return null;
    if (!this.plan || this.plan.n !== s.n || this.plan.zone !== s.zone) this.plan = gleanPlan(this.g.seed, s.zone, s.n, s.px, s.pz);
    return this.plan;
  }
  live() { const s = this.s; return !!s && s.st !== 'gone'; }

  remove() {
    const R = this.g.robots, sq = this.squad();
    if (!sq) return;
    R.list = R.list.filter((r) => r.squad !== sq); R.squads.splice(R.squads.indexOf(sq), 1);
  }

  slow() {
    const g = this.g, b = g.body, nd = g.needs, z = Math.min(GL.zones - 1, zoneOf(quarterOf(b.z)));
    let s = this.s, sq = this.squad();
    const r = sq && sq.members[0], far = r ? Math.hypot(r.x - b.x, r.z - b.z) : Infinity;
    if (g.deadT > 0) return;
    const due = !s ? nd.day >= GL.day : nd.day > s.day && (s.st !== 'on' || s.zone !== z) && far > 70;
    if (due && nd.hour >= GL.hours[0] && nd.hour < GL.hours[1]) {
      this.remove(); sq = null;
      const px = quarterOf(b.x), pz = quarterOf(b.z), n = s ? s.n + 1 : 1, p = gleanPlan(g.seed, z, n, px, pz);
      s = g.save.gleaner = { zone: z, n, px, pz, day: nd.day, st: p ? 'on' : 'gone', trips: GL.trips[0], s: p ? Math.round(p.total * 0.4) : 0 };
      this.plan = p; g.dirty = true;
    }
    if (!s) return;
    const p = this.now();
    if (!p) return;
    if (s.st === 'on' && !sq) {
      sq = g.robots.addSquad({ id: `gl${s.zone}_${s.n}`, route: p.route, n: 1, s: s.s, kind: `gleaner${s.zone}`, glean: { stops: p.stops, i: 0 } });
      if (!sq.members.length) { g.robots.squads.splice(g.robots.squads.indexOf(sq), 1); s.st = 'dead'; }
    }
    if (sq && r && s.st === 'on') {
      s.s = Math.round(sq.s);
      if (far < GL.seen && !g.city.where(b.x, b.y + 1, b.z)) s.seen = [Math.round(r.x), Math.round(r.z)];
      if (far < GL.told && !g.save.toldGlean && s.seen) { g.save.toldGlean = 1; g.hud.card({ title: 'Gleaner', color: '#7fe0ff', rows: ['It does not fight: it carries loot to a hoard', 'Follow it unseen — the hoard is the prize', 'Startled, it runs and the hoard is gone'] }, 10); }
    }
    if (s.st === 'gone' || s.st === 'done') return;
    const d = Math.hypot(p.den.x - b.x, p.den.z - b.z);
    if (d < GL.show && !s.out) {
      const loot = denLoot(g.seed, s.zone, s.n, s.trips);
      s.out = 1;
      loot.forEach(([id, k], i) => { const a = i / loot.length * 6.283, x = p.den.x + Math.cos(a) * (1 + (i % 2) * 0.25), z2 = p.den.z + Math.sin(a) * (1 + (i % 2) * 0.25); g.city.drop(id, k, x, groundBase(x, z2), z2); });
      g.dirty = true;
    }
    if (d < GL.reach && Math.abs(b.y - p.den.y) < 2) {
      s.st = 'done'; s.day = nd.day; g.dirty = true; g.ui.dirty = true;
      g.sfx.done(); g.hud.toast('A gleaner’s hoard — everything it carried off is yours. Another will walk its own round tomorrow.', 6); g.perk('shadow');
    }
    this.guard(p, s);
  }

  // У тайника за проспектом сидит машина района.
  guard(p, s) {
    const g = this.g, R = g.robots, e = p.guard && g.city.sites.get(`${p.den.qx}_${p.den.qz}`), id = `glg${s.zone}_${s.n}`;
    if (!e || e.st !== 'ready' || R.dead.has(id) || R.list.some((r) => r.id === id)) return;
    const r = R.make(['crawler', 'hunter', 'enforcer', 'tick'][s.zone], id, p.guard[0], groundBase(...p.guard), p.guard[1], 0);
    r.wander = 3; r.group = `q${p.den.qx}_${p.den.qz}`; R.list.push(r);
  }

  // События машины: принёс ходку, спугнули, ушла, убита.
  event(kind, r) {
    const g = this.g, s = this.s;
    if (!s) return;
    if (kind === 'load') { if (!s.out && s.trips < GL.trips[1]) s.trips++; g.dirty = true; return; }
    if (kind === 'spook') { g.hud.toast('The gleaner bolted. Catch it now, or its hoard will be gone.', 4); return; }
    if (kind === 'away') {
      this.remove();
      if (s.st === 'on') { s.st = 'gone'; s.day = g.needs.day; s.seen = null; g.hud.toast('The gleaner got away and cleared its hoard', 4); }
    }
    if (kind === 'kill') {
      for (const [id, k] of tripLoot(g.seed, s.zone, s.n, 77)) g.city.drop(id, k, r.x + (Math.random() - 0.5) * 0.8, groundBase(r.x, r.z), r.z + (Math.random() - 0.5) * 0.8);
      if (s.st === 'on') { s.st = 'dead'; s.day = g.needs.day; g.hud.toast('It dropped what it had on its back. The hoard is still out there — until morning.', 5); }
    }
    g.dirty = true; g.ui.dirty = true;
  }

  // boxes — собранная модель DEN.
  draw(lit, boxes, head, m, light) {
    const s = this.s;
    if (!this.live()) return;
    const p = this.now();
    if (!p || Math.hypot(p.den.x - head.x, p.den.z - head.z) > 80) return;
    m.makeRotationY(s.n * 1.7); m.setPosition(p.den.x, p.den.y, p.den.z);
    lit.boxes(m.elements, boxes, light(p.den.x, p.den.y + 0.4, p.den.z));
  }
}
