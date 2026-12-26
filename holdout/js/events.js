import { rng, hash } from './rnd.js';
import { quarter, groundBase, inDistrict, quarterOf, zoneOf, toWorldX, toWorldZ } from './citygen.js';
import { yardSpot } from './npc.js';
import { RCFG } from './robots.js';
import { tripLoot } from './gleaner.js';

// Случаи на улице (стадия 10): раз в несколько часов в соседнем квартале что-то происходит, и мимо можно пройти.
//   repair — две машины чинят третью: не помешать — встанет и она; survivor — человек на крыше гаража, под ним машины;
//   drone  — разбился малый дрон: добыча ничья, пока за ней не пришёл патруль; alarm — на доме воет сигнализация:
//            машины идут на неё, а под ней брошена сумка того, кто лез в дом.
// Что и где — чистая функция зерна и номера (pickEvent); ход — Events. Состояние — save.event.

export const EV = {
  first: 9.5, gap: [2.5, 5], last: 2.2,        // первый — в этот час первого дня; часов между случаями; сколько длится
  hours: [7, 20], fix: 0.7, look: 0.45,        // выходят днём; за сколько часов чинят третью; когда за дроном придут
  near: 130, far: 230, reach: 2.4,
};
export const EV_NAME = { repair: 'Machines at work', survivor: 'Someone on a roof', drone: 'A drone came down', alarm: 'An alarm' };
const KINDS = [['repair', 3], ['survivor', 3], ['drone', 3], ['alarm', 3]];
const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compassOf = (dx, dz) => DIRS[((Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) % 8) + 8) % 8];

// Случай номер n, если игрок в квартале (px, pz): { n, kind, zone, qx, qz, x, y, z, … } или null. avoid(qx, qz) — занято.
export function pickEvent(seed, n, px, pz, avoid = () => false, prev = '') {
  const r = rng(hash(seed, n, 0xe7e4)), zone = zoneOf(pz), cells = [];
  for (let x = px - 1; x <= px + 1; x++) for (let z = pz - 1; z <= pz + 1; z++) if ((x !== px || z !== pz) && inDistrict(x, z) && zoneOf(z) === zone && !(x === 0 && z === 0) && !avoid(x, z)) cells.push([x, z]);
  r.shuffle(cells);
  const kinds = r.shuffle(KINDS.map((k) => k[0])).filter((k) => k !== prev);
  for (const kind of kinds) for (const [qx, qz] of cells) {
    const q = quarter(seed, qx, qz), base = { n, kind, zone, qx, qz };
    if (q.layout === 'node') continue;
    if (kind === 'survivor') {
      if (!q.garages.length) continue;
      const g = r.pick(q.garages), x = (g.x0 + g.x1) / 2, z = (g.z0 + g.z1) / 2;
      return { ...base, x, y: 2.54, z, gx: x, gz: g.z0 - 3.2 };
    }
    if (kind === 'alarm') {
      const b = r.pick(q.buildings), u = b.L * (Math.floor(r() * b.nsec) + 0.5) / b.nsec, at = (du, v) => [toWorldX(b, u + du, v), toWorldZ(b, u + du, v)], [x, z] = at(0, b.D + 1.8), [bx, bz] = at(1.95, b.D + 0.08);
      return { ...base, x, y: groundBase(x, z), z, bx, bz, rot: b.r };
    }
    const p = yardSpot(seed, qx, qz, hash(n, 0xe7e5));
    if (p) return { ...base, x: p.x, y: p.y, z: p.z };
  }
  return null;
}
// Что достаётся: стопки [вещь, сколько].
export function eventLoot(seed, e) {
  const Z = Math.min(3, e.zone), k = e.kind === 'survivor' ? 2 : e.kind === 'repair' ? 1 : e.kind === 'drone' ? 2 : 1, sum = new Map();
  const add = (id, n) => sum.set(id, (sum.get(id) || 0) + n);
  for (let t = 0; t < k; t++) for (const [id, n] of tripLoot(seed, Z, 5000 + e.n, t)) add(id, n);
  if (e.kind === 'repair') { add('electronics', 2); add('wire', 2); add('spring', 1); }
  if (e.kind === 'alarm') { add('crowbar', 1); add('picks', 1); }
  return [...sum];
}
// Машины случая: [{ kind, x, z, yaw, sick }].
export function eventGuards(e) {
  const C = RCFG.zones[e.zone], out = [];
  if (e.kind === 'repair') { out.push({ kind: C.yard, x: e.x, z: e.z, yaw: e.n % 6, sick: true }); for (let i = 0; i < 2; i++) { const a = e.n + i * Math.PI, x = e.x + Math.cos(a) * 1.7, z = e.z + Math.sin(a) * 1.7; out.push({ kind: C.yard, x, z, yaw: Math.atan2(-(e.x - x), -(e.z - z)) }); } }
  if (e.kind === 'survivor') for (let i = 0; i < 2 + (e.zone > 0 ? 0 : 1); i++) out.push({ kind: C.yard, x: e.gx + (i - 1) * 1.6, z: e.gz - (i % 2) * 1.1, yaw: Math.PI });
  return out;
}

export class Events {
  constructor(g) { this.g = g; const s = g.save; s.event = s.event || { n: 0, next: 0, cur: null }; this.weldT = 0; this.sirT = 0; }
  get s() { return this.g.save.event; }
  get cur() { return this.s.cur; }

  busy(qx, qz) {
    const s = this.g.save, at = (o) => o && o.qx === qx && o.qz === qz, G = this.g.gleaners.now();
    return (s.drop && !s.drop.done && at(s.drop)) || (G && s.gleaner.st === 'on' && (at(G) || at(G.den))) || this.g.home.list.some((h) => h.key.startsWith(`q${qx}_${qz}_`));
  }

  slow() {
    const g = this.g, b = g.body, nd = g.needs, s = this.s, out = !g.city.where(b.x, b.y + 1, b.z);
    let e = s.cur;
    if (!s.next) s.next = Math.max(nd.t + 0.6, EV.first);
    if (!e) {
      if (nd.t < s.next || !out || g.deadT > 0 || nd.hour < EV.hours[0] || nd.hour > EV.hours[1]) return;
      e = pickEvent(g.seed, s.n + 1, quarterOf(b.x), quarterOf(b.z), (x, z) => this.busy(x, z), s.prev || '');
      s.n++; s.next = nd.t + EV.gap[0] + ((hash(g.seed, s.n) % 100) / 100) * (EV.gap[1] - EV.gap[0]); g.dirty = true;
      if (!e) return;
      s.prev = e.kind; s.cur = { ...e, t: nd.t, st: 'on' }; e = s.cur;
      this.begin(e);
    }
    const d = Math.hypot(e.x - b.x, e.z - b.z), age = nd.t - e.t;
    this.guards(e);
    if (e.st === 'on') this.run(e, d, age);
    if (age > EV.last || age < -0.1 || d > EV.far || (e.st !== 'on' && d > 60)) this.end(e, d);
  }

  begin(e) {
    const g = this.g, b = g.body, dir = compassOf(e.x - b.x, e.z - b.z), m = Math.round(Math.hypot(e.x - b.x, e.z - b.z) / 10) * 10;
    const say = { repair: `Welding sparks ${m} m to the ${dir}: two machines are putting a third back together.`, survivor: `Someone is shouting ${m} m to the ${dir} — up on a garage roof, with machines below.`,
      drone: `A small drone hit the ground ${m} m to the ${dir}. A patrol will come for what it carried.`, alarm: `An alarm goes off ${m} m to the ${dir}. Every machine around will go and look.` }[e.kind];
    g.hud.toast(`${say} Marked on the map.`, 7);
    if (e.kind === 'drone') { g.sfx.crash(); this.drop(e, e.x, e.z, 0.9); }
    if (e.kind === 'alarm') { this.drop(e, e.x, e.z, 0.5); this.call(e); }
    if (e.kind === 'survivor') g.sfx.shout(0.6);
  }
  drop(e, x, z, R) { const g = this.g, L = eventLoot(g.seed, e); L.forEach(([id, k], i) => { const a = i / L.length * 6.283, px = x + Math.cos(a) * R, pz = z + Math.sin(a) * R; g.city.drop(id, k, px, groundBase(px, pz), pz); }); e.out = 1; }
  call(e) { const R = this.g.robots; R.noise(e.x, e.y + 1, e.z, 70, 'impact'); R.backup(e.x, e.z, 45); }

  // Машины встают, когда двор построен; убитые не возвращаются.
  guards(e) {
    const g = this.g, R = g.robots, S = g.city.sites.get(`${e.qx}_${e.qz}`);
    if (!S || S.st !== 'ready' || e.st === 'over') return;
    eventGuards(e).forEach((p, i) => {
      const id = `ev${e.n}.${i}`;
      if (R.dead.has(id) || R.list.some((r) => r.id === id)) return;
      const r = R.make(p.kind, id, p.x, groundBase(p.x, p.z), p.z, p.yaw);
      r.group = `q${e.qx}_${e.qz}`;
      if (p.sick && !e.up) { r.hp = r.max * 0.35; r.stun = 1e6; r.stage = 1; }
      R.list.push(r);
    });
  }
  live(e) { const R = this.g.robots; return eventGuards(e).map((_, i) => `ev${e.n}.${i}`).filter((id) => !R.dead.has(id)); }

  run(e, d, age) {
    const g = this.g, b = g.body, R = g.robots, left = eventGuards(e).length ? this.live(e) : null;
    if (e.kind === 'repair') {
      const sick = R.list.find((r) => r.id === `ev${e.n}.0`), hands = left.filter((id) => id !== `ev${e.n}.0`);
      if (!left.length) { this.drop(e, e.x, e.z, 0.8); this.done(e, 'Three machines fewer. Their spare parts are on the ground.'); return; }
      if (!e.up && hands.length && age > EV.fix) { e.up = 1; if (sick) { sick.stun = 0; sick.hp = sick.max; sick.stage = 0; } for (const r of R.list) if (r.id.startsWith(`ev${e.n}.`)) r.wander = 9; g.dirty = true; if (d < EV.near) g.hud.toast('The third machine is on its feet again', 4); }
    } else if (e.kind === 'survivor') {
      if (!left.length && !e.safe) { e.safe = 1; g.dirty = true; g.hud.toast('The roof is clear. Come closer: they want to thank you.', 5); }
      if (e.safe && Math.hypot(e.gx - b.x, e.gz - b.z) < 5 && b.y < 3.4) { this.drop(e, e.gx, e.gz, 0.7); g.sfx.shout(0.4); this.done(e, '“I thought nobody was left. Take it — I was saving it for someone.”'); }
    } else if (e.kind === 'drone') {
      if (d < EV.reach) { this.done(e, 'You got to the drone first'); return; }
      if (!e.sent && age > EV.look) { e.sent = 1; g.dirty = true; if (R.backup(e.x, e.z, 45) && d < EV.near) g.hud.toast('A patrol is on its way to the drone', 4); }
    } else if (d < EV.reach + 0.3) this.done(e, 'You tear the wire off the bell. Whoever set it off left a bag behind.');
  }
  done(e, text) { const g = this.g; e.st = 'done'; g.dirty = true; g.ui.dirty = true; g.sfx.done(); g.hud.toast(text, 6); }
  end(e, d) {
    const g = this.g, R = g.robots, s = this.s;
    if (e.st === 'on' && d < EV.near) { if (e.kind === 'survivor') g.hud.toast('The shouting has stopped. They found their own way down.', 4); if (e.kind === 'alarm') g.hud.toast('The alarm has run down', 3); }
    // оставшиеся машины остаются во дворе, пока двор стоит
    for (const r of R.list) if (r.id.startsWith(`ev${e.n}.`)) { if (r.stun > 1000) r.stun = 0; if (!r.wander) r.wander = 8; }
    s.cur = null; g.dirty = true; g.ui.dirty = true;
  }

  // Искры сварки, сирена, крики — слышны и видны издалека.
  step(dt, fx, v) {
    const e = this.cur, g = this.g;
    if (!e || e.st !== 'on') return;
    const b = g.body, d = Math.hypot(e.x - b.x, e.z - b.z), vol = Math.max(0, 1 - d / 110);
    if (e.kind === 'repair' && !e.up && d < 90 && (this.weldT -= dt) <= 0 && g.robots.list.some((r) => r.id === `ev${e.n}.1` && r.state === 'idle')) { this.weldT = 0.25 + Math.random() * 0.9; v.set(e.x + (Math.random() - 0.5) * 0.4, e.y + 0.5, e.z + (Math.random() - 0.5) * 0.4); fx.burst(v, 0xbfe8ff, 9, 2.6, 0.5); if (vol > 0) g.sfx.zap(0.35 * vol); }
    if (e.kind === 'alarm' && (this.sirT -= dt) <= 0) { this.sirT = 1.1; g.sfx.bell(vol * (g.outside ? 1 : 0.4)); e.ring = (e.ring || 0) + 1; if (e.ring % 9 === 0) g.robots.noise(e.x, e.y + 1, e.z, 70, 'impact'); }
    if (e.kind === 'survivor' && !e.safe && (this.sirT -= dt) <= 0) { this.sirT = 6 + Math.random() * 5; g.sfx.shout(0.7 * vol); }
  }

  // C: { man: { body, head }, wreck }.
  draw(lit, glow, C, head, m, light, time) {
    const e = this.cur;
    if (!e || Math.hypot(e.x - head.x, e.z - head.z) > 120) return;
    if (e.kind === 'drone') { m.makeRotationY(e.n * 1.3).setPosition(e.x, e.y, e.z); lit.boxes(m.elements, C.wreck, light(e.x, e.y + 0.3, e.z)); }
    if (e.kind === 'alarm') { m.makeRotationY(-(e.rot || 0) * Math.PI / 2).setPosition(e.bx, 2.95, e.bz); lit.boxes(m.elements, C.bell, 0.9); if (e.st === 'on' && (time * 2.2) % 1 < 0.5) glow.put(m.elements, 0, 0.17, 0, 0.12, 0.1, 0.12, 1, 0.25, 0.15, 1.6); }
    if (e.kind === 'survivor' && !(e.st === 'done' && Math.hypot(e.x - head.x, e.z - head.z) > 45)) {
      // машет, пока внизу машины; потом смотрит на игрока
      const yaw = e.safe ? Math.atan2(-(head.x - e.x), -(head.z - e.z)) : Math.sin(time * 0.6) * 1.2, k = light(e.x, e.y + 1, e.z), bob = e.safe ? 0 : Math.abs(Math.sin(time * 4)) * 0.05;
      m.makeRotationY(yaw).setPosition(e.x, e.y + bob, e.z); lit.boxes(m.elements, C.man.body, k);
      m.makeRotationY(yaw).setPosition(e.x, e.y + 1.56 + bob, e.z); lit.boxes(m.elements, C.man.head, k);
    }
  }
}
