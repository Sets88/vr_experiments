import { rng, hash } from './rnd.js';
import { QUARTER, CURB } from './consts.js';
import { ZONES, quarter, footprint, groundBase, zoneAt, onPlaces } from './citygen.js';

// Метро: одна ветка под улицей с юга на север, по станции на район. План по зерну, свет, дрезина и машины под землёй.
// Чистый модуль: сетку кусков собирает metromesh.js, показывает game.js.
//
// Всё стоит на своих местах мира под городом: ось ветки — середина улицы (x), пол путей — на TF, платформы на шаг выше.
// Входы — лестницы на тротуаре: проём в земле (hole), под ним марш до торца платформы. Высоту земли в точке отдаёт
// metroBase(seed)(x, z, y): под городом и в проёме это пол путей, иначе — улица.
//
// На станции есть рубильник: он зажигает свет и отпирает служебную комнату. Между станциями с током ходит дрезина.

export const TF = -7.02, PF = -6.6;             // пол путей и платформы
export const CEIL = -2.7, TCEIL = -3.4;         // потолок станции и тоннеля
export const TW = 3.2, SW = 7.6, SL = 22;       // полуширина тоннеля и станции, полудлина станции
export const SHAFT = [5.5, 7.5], RUNL = 10.6, HOLE = 5;      // лестница: от и до оси, длина в плане, длина проёма
export const UNDER = -1.2;                      // ниже этого — под землёй
export const ROOM = { d: 3.6, w: 3, h: 2.6 };   // служебная комната: глубина, полуширина, высота
export const CAR = { x: -1.6, hw: 1.5, hl: 1.7, top: TF + 0.42, v: 12, a: 2.6, hit: 90, loud: 26 };

const cache = new Map();
onPlaces(() => cache.clear());

// Свободен ли тротуар для входа: s — сторона улицы, d — куда уходит лестница от станции.
function clear(seed, lx, k, qz, s, d) {
  const q = quarter(seed, s > 0 ? k + 1 : k, qz), a = qz * QUARTER + d * SL, b = qz * QUARTER + d * (SL + RUNL + 3), z0 = Math.min(a, b), z1 = Math.max(a, b);
  const x0 = Math.min(lx + s * SHAFT[0], lx + s * SHAFT[1]), x1 = Math.max(lx + s * SHAFT[0], lx + s * SHAFT[1]), hit = (x, z, r) => x > x0 - r && x < x1 + r && z > z0 - r && z < z1 + r;
  if (q.buildings.some((h) => { const f = footprint(h, 0.6); return f[1] > x0 && f[0] < x1 && f[3] > z0 && f[2] < z1; })) return false;
  if (q.garages.some((g) => g.x1 > x0 - 0.4 && g.x0 < x1 + 0.4 && g.z1 > z0 && g.z0 < z1)) return false;
  if (q.special && q.special.blocks.some((h) => h[1] > x0 && h[0] < x1 && h[3] > z0 && h[2] < z1)) return false;
  const all = [quarter(seed, k, qz), quarter(seed, k + 1, qz)];
  if (all.some((p) => p.props.some((o) => !o.gone && hit(o.x, o.z, o.id === 'car' || o.id === 'wreck' ? 2.4 : 0.9)) || p.rubble.some((o) => !o.gone && hit(o.x, o.z, 3)))) return false;
  if (all.some((p) => (p.stop && hit(p.stop.x, p.stop.z, 2)) || p.lights.some((o) => hit(o.x, o.z, 0.4)))) return false;
  return true;
}

// План ветки: { x, z0 — северный тупик, z1 — южный, stations: [{ i, zone, qz, z, entries: [{ s, d, hole, top }] , sw — рубильник,
// side — с какой стороны служебная комната }], pieces: [{ key, kind: 'S' | 'T', i, z0, z1 }], holes }.
export function metroPlan(seed) {
  let P = cache.get(seed);
  if (P) return P;
  if (cache.size > 8) cache.clear();
  let best = null;
  for (const k of [0, -1]) {
    const lx = (k + 0.5) * QUARTER, st = [];
    for (const Z of ZONES) {
      const mid = Math.round((Z.z0 + Z.z1) / 2), rows = [mid, mid + 1, mid - 1, mid - 2, mid + 2].filter((q) => q >= Z.z0 && q <= Z.z1 && !(q === 0));
      let got = null;
      for (const qz of rows) {
        const ok = []; for (const s of [1, -1]) for (const d of [1, -1]) if (clear(seed, lx, k, qz, s, d)) ok.push([s, d]);
        // лучше два входа с разных торцов
        const pair = ok.flatMap((a) => ok.filter((b) => b[1] === -a[1]).map((b) => [a, b])).sort((a, b) => (a[0][0] === a[1][0]) - (b[0][0] === b[1][0]))[0], use = pair || ok.slice(0, 1);
        if (!got || use.length > got.use.length) got = { qz, use };
        if (use.length === 2) break;
      }
      st.push(got);
    }
    const score = st.reduce((a, g) => a + (g.use.length ? 10 : 0) + g.use.length, 0);
    if (!best || score > best.score) best = { score, lx, k, st };
  }
  const { lx, k } = best, stations = best.st.map((g, i) => {
    const z = g.qz * QUARTER, entries = g.use.map(([s, d]) => {
      const x0 = Math.min(lx + s * SHAFT[0], lx + s * SHAFT[1]), x1 = Math.max(lx + s * SHAFT[0], lx + s * SHAFT[1]), a = z + d * (SL + RUNL), b = a - d * HOLE;
      return { s, d, hole: [x0, x1, Math.min(a, b), Math.max(a, b)], top: { x: (x0 + x1) / 2, y: CURB, z: a + d * 0.9 }, foot: { x: (x0 + x1) / 2, y: PF, z: z + d * (SL - 1.2) } };
    }), [s, d] = g.use[0] || [1, 1];
    return { i, zone: ZONES[i].id, name: ZONES[i].name, qz: g.qz, z, entries, side: s, sw: { x: lx - s * (SW - 0.12), y: PF + 1.35, z: z - d * 15, s: -s } };
  });
  const pieces = [], tail = 14;
  const tun = (i, a, b) => { const n = Math.max(1, Math.ceil((b - a) / 42)), l = (b - a) / n; for (let j = 0; j < n; j++) pieces.push({ key: `metro:T${i}_${j}`, kind: 'T', i, j, z0: a + j * l, z1: a + (j + 1) * l, end: i === 0 && j === n - 1 ? 1 : i === 5 && j === 0 ? -1 : 0 }); };
  stations.forEach((S, i) => { pieces.push({ key: `metro:S${i}`, kind: 'S', i, z0: S.z - SL, z1: S.z + SL, end: 0 }); });
  tun(0, stations[0].z + SL, stations[0].z + SL + tail);      // южный тупик
  for (let i = 1; i < 5; i++) tun(i, stations[i].z + SL, stations[i - 1].z - SL);
  tun(5, stations[4].z - SL - tail, stations[4].z - SL);
  P = { seed, x: lx, k, z0: stations[4].z - SL - tail, z1: stations[0].z + SL + tail, stations, pieces, holes: stations.flatMap((S) => S.entries.map((e) => e.hole)), byKey: new Map(pieces.map((p) => [p.key, p])) };
  cache.set(seed, P);
  return P;
}

// Опора мира: улица, а под землёй и в проёмах лестниц — пол путей.
export function metroBase(seed) {
  return (x, z, y) => {
    if (y !== undefined && y < UNDER) return TF;
    const P = metroPlan(seed), a = Math.abs(x - P.x);
    if (a > SHAFT[0] && a < SHAFT[1]) for (const h of P.holes) if (x > h[0] && x < h[1] && z > h[2] && z < h[3]) return TF;
    return groundBase(x, z);
  };
}
// Стоит ли точка (фонарь, куст) на входе: такое во дворе не ставится. r — радиус вещи.
export const onEntry = (seed, x, z, r) => metroPlan(seed).stations.some((S) => S.entries.some((e) => x > e.hole[0] - 0.2 - r && x < e.hole[1] + 0.2 + r && z > e.hole[2] - 0.2 - r - (e.d < 0 ? 1.8 : 0) && z < e.hole[3] + 0.2 + r + (e.d > 0 ? 1.8 : 0)));
// Ближайший вход: { S, e, d }.
export function nearEntry(P, x, z) {
  let best = null, bd = Infinity;
  for (const S of P.stations) for (const e of S.entries) { const d = Math.hypot(e.top.x - x, e.top.z - z); if (d < bd) { bd = d; best = { S, e, d }; } }
  return best;
}

// Свет в точке под землёй, 0…1. on — номера станций с током.
export function metroLight(P, on, x, y, z) {
  let k = 0.03;
  for (const S of P.stations) {
    const dz = Math.max(0, Math.abs(z - S.z) - SL);
    if (dz > 24) continue;
    if (on.includes(S.i)) k = Math.max(k, 0.5 * Math.max(0, 1 - dz / 14) ** 2);
    else { const d = Math.hypot(x - S.sw.x, z - S.sw.z); if (d < 7) k = Math.max(k, 0.03 + 0.22 * (1 - d / 7) ** 2); }      // аварийная лампа у рубильника
    // с лестницы падает свет улицы
    for (const e of S.entries) {
      const u = (S.z + e.d * (SL + RUNL) - z) * e.d;      // метров от верха лестницы
      if (x > e.hole[0] - 0.3 && x < e.hole[1] + 0.3 && u > -1 && u < RUNL + 0.1) k = Math.max(k, u < HOLE ? 1 - 0.55 * Math.max(0, u) / HOLE : 0.45 - 0.27 * (u - HOLE) / (RUNL - HOLE));
      else if (dz === 0) { const d = Math.hypot(x - e.foot.x, z - e.foot.z); if (d < 9) k = Math.max(k, 0.03 + 0.15 * (1 - d / 9)); }
    }
  }
  return k;
}

// Машины куска: слухачи. Они почти слепы, но слышат каждый шаг. На станции — двое-трое, в тоннеле — реже.
export function metroSpawns(seed, key) {
  const P = metroPlan(seed), p = P.byKey.get(key), out = [];
  if (!p || p.end) return out;
  const r = rng(hash(seed, p.i, p.j ?? 77, 0x3e7a)), n = p.kind === 'S' ? 2 + (p.i > 0 ? r.int(2) : 0) : r.weighted([[0, 4], [1, 4], [2, p.i > 1 ? 3 : 1]]);
  for (let i = 0; i < n; i++) {
    const z = r.range(p.z0 + 5, p.z1 - 5), s = i & 1 ? 1 : -1, x = p.kind === 'S' ? P.x + s * 5.6 : P.x - 1.5;
    out.push({ id: `mt:${key.slice(6)}:${i}`, kind: `listener${zoneAt(z)}`, x, y: p.kind === 'S' ? PF : TF, z, yaw: r.range(0, 6.28), wander: p.kind === 'S' ? 8 : 12 });
  }
  return out;
}

const _k = [];
export class Metro {
  constructor(g) {
    this.g = g; const s = g.save.metro = g.save.metro || { on: [], seen: [], car: 0 };
    this.P = metroPlan(g.seed); this.v = 0; this.goal = null; this.ride = false; this.joint = 0; this.noiseT = 0; this.hitT = 0;
    const S = this.P.stations[s.car] || this.P.stations[0];
    this.z = S.z; this.box = g.city.solids.add({ x0: this.P.x + CAR.x - CAR.hw, x1: this.P.x + CAR.x + CAR.hw, y0: TF + 0.25, y1: CAR.top, z0: this.P.z0, z1: this.P.z1, own: 'railcar', nogrip: true });      // клетки мира — на всю ветку
    this.put();
  }
  get s() { return this.g.save.metro; }
  on(i) { return this.s.on.includes(i); }
  put() { this.box.z0 = this.z - CAR.hl; this.box.z1 = this.z + CAR.hl; }
  under() { return this.g.body.y < UNDER; }
  station(z = this.g.body.z) { return this.P.stations.find((S) => Math.abs(S.z - z) < SL + 1) || null; }
  aboard() { const b = this.g.body, B = this.box; return b.x > B.x0 - 0.1 && b.x < B.x1 + 0.1 && b.z > B.z0 - 0.1 && b.z < B.z1 + 0.1 && Math.abs(b.y - B.y1) < 0.3; }

  // Куда поедет дрезина рычагом d (−1 — север, 1 — юг): { S, why }.
  way(d) {
    const i = this.P.stations.reduce((a, S) => (Math.abs(S.z - this.z) < Math.abs(this.P.stations[a].z - this.z) ? S.i : a), 0), S = this.P.stations[i - d];
    if (!S) return { S: null, why: 'The line ends here' };
    if (!this.on(i)) return { S, why: 'No power here — throw the breaker of this station' };
    return { S, why: this.on(S.i) ? '' : `No power at ${S.name} — walk there and throw its breaker` };
  }
  // Рычаги в мире: рубильник станции и два рычага дрезины. { k, x, y, z, S | d }.
  levers() {
    const out = _k; out.length = 0;
    if (!this.under()) return out;
    const S = this.station();
    if (S) out.push({ k: 'breaker', x: S.sw.x + S.sw.s * -0.14, y: S.sw.y, z: S.sw.z, S });
    for (const d of [-1, 1]) out.push({ k: 'car', x: this.P.x + CAR.x, y: CAR.top + 1.02, z: this.z + d * (CAR.hl - 0.3), d });
    return out;
  }
  // Рычаг под рукой (tip) или под взглядом (o, d).
  pick(o, d, tip = null) {
    let best = null, bs = Infinity;
    for (const L of this.levers()) {
      if (tip) { const l = Math.hypot(L.x - tip.x, L.y - tip.y, L.z - tip.z); if (l < 0.24 && l < bs) { bs = l; best = L; } continue; }
      const x = L.x - o.x, y = L.y - o.y, z = L.z - o.z, t = x * d.x + y * d.y + z * d.z, pp = Math.sqrt(Math.max(0, x * x + y * y + z * z - t * t));
      if (t > 0.05 && t < 2.2 && pp < 0.2 && t + pp < bs) { bs = t + pp; best = L; }
    }
    return best;
  }
  label(L) {
    if (L.k === 'breaker') return this.on(L.S.i) ? 'Breaker — the power is on' : 'Breaker — throw it. It will be loud';
    if (this.v) return 'Railcar — moving';
    const w = this.way(L.d);
    return w.why || `Railcar — ${L.d < 0 ? 'north' : 'south'}, to ${w.S.name}`;
  }
  use(L) {
    const g = this.g, s = this.s;
    if (L.k === 'breaker') {
      const i = L.S.i;
      if (this.on(i)) { g.hud.toast('The power is on here', 2); return; }
      s.on.push(i); g.dirty = g.ui.dirty = true;
      g.city.metroOn = s.on; g.city.unlock({ lock: `metro:S${i}` });
      for (const key of g.city.chunks.keys()) if (key.startsWith('metro:')) g.city.rebuildMetro(key);
      g.sfx.zap(1); g.sfx.clank(); g.noise(L.x, L.y, L.z, 60, 'impact');
      g.hud.toast(s.on.length === 5 ? 'The whole line has power. The railcar now runs under the entire city.' : `The lights come on, and the service room unlocks. ${s.on.length > 1 ? 'The railcar runs between stations with power.' : 'Give power to the next station, and the railcar will run there.'}`, 7);
      if (s.on.length === 5) g.sfx.done();
      return;
    }
    if (this.v) return;
    const w = this.way(L.d);
    if (w.why) { g.sfx.full(); g.hud.toast(w.why, 4); return; }
    if (!this.aboard()) { g.hud.toast('Step onto the railcar first', 3); return; }
    this.goal = w.S; this.dir = Math.sign(w.S.z - this.z); this.v = 0.01 * this.dir; g.sfx.clank();
    if (!s.rode) { s.rode = 1; g.hud.toast('The railcar is fast, but everything in the tunnel hears it', 5); }
  }
  // Насколько дрезина везёт того, кто на ней стоит, за dt.
  drag(dt) { return this.v && this.aboard() ? this.v * dt : 0; }

  // Дрезина едет: разгон, торможение, стук на стыках, удар по машине на пути.
  step(dt) {
    const g = this.g, b = g.body;
    if (this.goal) {
      const left = Math.abs(this.goal.z - this.z), v = Math.min(CAR.v, Math.abs(this.v) + CAR.a * dt, Math.sqrt(2 * CAR.a * left) + 0.05), mv = Math.min(left, v * dt);
      this.v = v * this.dir; this.z += mv * this.dir; this.put();
      const near = Math.abs(b.z - this.z) < 60 && this.under();
      if ((this.joint -= mv) <= 0) { this.joint = 12; if (near) g.sfx.rail(Math.min(1, v / CAR.v)); }
      if ((this.noiseT -= dt) <= 0 && v > 2) { this.noiseT = 0.6; g.noise(b.x, b.y, this.z, CAR.loud, 'step'); }
      this.hitT -= dt;
      if (this.hitT <= 0 && v > 3) for (const r of g.robots.list) {
        if (r.dead || r.y > UNDER || Math.abs(r.x - this.P.x - CAR.x) > CAR.hw + 0.2 || Math.abs(r.z - this.z - this.dir * CAR.hl) > 0.8) continue;
        this.hitT = 0.4; this.v *= 0.6;
        g.robots.damage(r, CAR.hit * v / CAR.v, { pen: 9, by: 'car' }); if (!r.dead) g.robots.knock(r, 0.9, this.dir * 0.4, 5);
        g.sfx.crash(); break;
      }
      if (left - mv < 0.03) { this.s.car = this.goal.i; this.goal = null; this.v = 0; g.dirty = true; if (near) g.sfx.clank(); }
      return;
    }
    // пришёл на другую станцию с током — дрезина уже там: пустая она приезжает сама, пока никто не видит
    const S = this.under() ? this.station() : null;
    if (S && S.i !== this.s.car && this.on(S.i) && Math.abs(this.z - b.z) > 70) { this.s.car = S.i; this.z = S.z; this.put(); g.dirty = true; }
  }

  // Раз в секунду: где игрок, что он уже видел.
  slow() {
    const g = this.g, s = this.s, b = g.body, S = this.under() ? this.station() : null;
    if (!this.under()) { const n = nearEntry(this.P, b.x, b.z); if (n && n.d < 16 && !(s.near = s.near || []).includes(n.S.i)) { s.near.push(n.S.i); g.dirty = g.ui.dirty = true; if (s.near.length === 1) g.hud.toast('A metro entrance. One line runs under the whole city: dark, short — and not empty.', 6); } return; }
    if (S && !s.seen.includes(S.i)) {
      s.seen.push(S.i); g.dirty = g.ui.dirty = true;
      g.hud.toast(`${S.name} station.${s.seen.length === 1 ? ' The machines down here hardly see, but they hear every step. A lamp gives you away: crouch, go slowly, and look for the breaker.' : ''}`, 8);
    }
  }
}
export const inTunnel = (P, x, z) => Math.abs(x - P.x) < SW + ROOM.d && z > P.z0 && z < P.z1;
