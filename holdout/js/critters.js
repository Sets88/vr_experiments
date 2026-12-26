import { rng, hash } from './rnd.js';
import { quarter, footprint, groundBase, inDistrict, quarterOf, zoneOf, blockedAt } from './citygen.js';
import { floorY } from './consts.js';
import { compassOf } from './events.js';

// Живность (стадия 10). Вороны сидят стаями во дворах и на плоских крышах и взлетают от того, кто идёт мимо: от
// игрока — и тогда машины рядом идут посмотреть, — и от машины за углом: тогда это знак игроку. Бродячая собака
// боится, но её можно прикормить; прикормленная ходит следом и рычит, когда рядом машина.

export const CROW = {
  p: 0.5,                              // в скольких кварталах есть стая
  still: 2.5, crouch: 4.5, slow: 6.5, walk: 10, run: 15,      // с какого расстояния взлетают от игрока
  robot: 8, loud: 26,                  // от машины; на сколько метров слышен взлёт
  gone: 80, back: 24, show: 70,        // секунд нет стаи; ближе игрока не садятся; дальше не рисуются
};
// Стая квартала q в день day: { key, x, y, z, roof, birds: [[dx, dz, поворот, фаза]] } или null.
export function flockAt(seed, q, day) {
  const r = rng(hash(seed, q.qx, q.qz, day, 0xc40e));
  if (!q.inside || q.layout === 'node' || !r.chance(CROW.p)) return null;
  const n = 4 + r.int(4), roofs = q.buildings.filter((b) => b.roof === 'flat' && b.floors <= 3);
  let at = null;
  if (roofs.length && r.chance(0.35)) { const f = footprint(r.pick(roofs), -2), b = roofs.find((x) => { const g = footprint(x, -2); return g[0] === f[0] && g[2] === f[2]; }); at = { x: r.range(f[0], f[1]), z: r.range(f[2], f[3]), y: floorY(b.floors), roof: true }; }
  for (let t = 0; t < 30 && !at; t++) {
    const x = q.cx + r.range(-34, 34), z = q.cz + r.range(-34, 34);
    if (blockedAt(q, x, z, 2.5) || q.buildings.some((b) => { const f = footprint(b, 3); return x > f[0] && x < f[1] && z > f[2] && z < f[3]; })) continue;
    if (q.garages.some((g) => x > g.x0 - 2.5 && x < g.x1 + 2.5 && z > g.z0 - 2.5 && z < g.z1 + 2.5) || q.props.some((p) => Math.hypot(p.x - x, p.z - z) < 4) || q.trees.some((p) => Math.hypot(p.x - x, p.z - z) < 1.6)) continue;
    at = { x, z, y: groundBase(x, z), roof: false };
  }
  if (!at) return null;
  return { key: `${q.qx}_${q.qz}:${day}`, ...at, birds: Array.from({ length: n }, (_, i) => [Math.cos(i * 2.4) * (0.5 + i * 0.22), Math.sin(i * 2.4) * (0.5 + i * 0.22), r.range(0, 6.283), r()]) };
}
// С какого расстояния стая взлетает от идущего: скорость, м/с, и высота глаз.
export const scareR = (speed, eye) => (speed < 0.3 ? CROW.still : eye < 1.2 ? CROW.crouch : speed < 1.6 ? CROW.slow : speed < 3.4 ? CROW.walk : CROW.run);

export const DOG = {
  day: 2, feeds: 2, hungry: 4,         // с какого дня; сколько раз накормить; без еды столько дней — уходит
  shy: 8, eatFar: 2.6, food: 12,       // ближе стоящего не подпускает; ест, если игрок не ближе; чует еду
  warn: 32, every: 14,                 // за сколько метров чует машину; не чаще, с
  speed: 4.6, walk: 1.5,
};
export const DOGFOOD = ['can', 'meal', 'crackers', 'grain'];

export class Critters {
  // g — игра. Состояние собаки — save.dog: { st: 'wild' | 'friend', fed, day, x, z }.
  constructor(g) { this.g = g; this.fl = new Map(); this.flocks = []; this.day = -1; this.at = ''; this.dog = null; this.growlT = 0; }

  // ------------------------------------------------------------------ вороны

  near() {
    const g = this.g, b = g.body, qx = quarterOf(b.x), qz = quarterOf(b.z), at = `${qx}_${qz}`, day = g.needs.day;
    if (at === this.at && day === this.day) return;
    this.at = at; this.day = day; this.flocks = [];
    for (let x = qx - 1; x <= qx + 1; x++) for (let z = qz - 1; z <= qz + 1; z++) {
      if (!inDistrict(x, z)) continue;
      const f = flockAt(g.seed, quarter(g.seed, x, z), day);
      if (f) this.flocks.push(f);
    }
    for (const k of this.fl.keys()) if (!this.flocks.some((f) => f.key === k)) this.fl.delete(k);
  }

  // Стая взлетела: by — 'player', 'robot' или 'noise' (выстрел — о нём и так все знают).
  scare(f, by) {
    const g = this.g, b = g.body, d = Math.hypot(f.x - b.x, f.z - b.z), s = g.save;
    this.fl.set(f.key, { t: 0, a: by === 'player' ? Math.atan2(f.x - b.x, f.z - b.z) : f.birds[0][2] });
    g.sfx.caw(Math.max(0, 1 - d / 60));
    if (by === 'player') g.noise(f.x, f.y, f.z, CROW.loud, 'impact');
    if (d < 45 && !s.toldCrow) { s.toldCrow = 1; g.dirty = true; g.hud.card({ title: 'Crows', color: '#cfd6dc', rows: ['They take off when anyone walks close', 'You startled them: machines come to look', 'You did not: something is walking there'] }, 8); }
  }
  heard(x, y, z, r) { if (r >= 30) for (const f of this.flocks) if (!this.fl.has(f.key) && Math.hypot(f.x - x, f.z - z) < r * 0.6) this.scare(f, 'noise'); }

  crows(dt) {
    const g = this.g, b = g.body, p = g.player, night = g.city.day < 0.3, wet = g.weather.k.rain > 0.6;
    this.near();
    this.hush = night || wet;      // ночью и в ливень стай нет
    for (const f of this.flocks) {
      const s = this.fl.get(f.key), d = Math.hypot(f.x - b.x, f.z - b.z);
      if (s) { s.t += dt; if (s.t > CROW.gone && d > CROW.back) this.fl.delete(f.key); continue; }
      if (this.hush || d > CROW.show) continue;
      if (d < scareR(p.speed, p.eye) && Math.abs(b.y - f.y) < 5 && g.deadT <= 0) { this.scare(f, 'player'); continue; }
      if (g.robots.list.some((r) => !r.dead && !r.d.fixed && !r.d.fly && r.moving > 0.4 && Math.abs(r.y - f.y) < 3 && Math.hypot(r.x - f.x, r.z - f.z) < CROW.robot)) this.scare(f, 'robot');
    }
  }

  // ------------------------------------------------------------------ собака

  get s() { return this.g.save.dog || null; }
  place(x, z) { const g = this.g; this.dog = { x, y: groundBase(x, z), z, yaw: 0, mv: 0, walk: 0, tx: x, tz: z, wait: 0, run: false, eat: 0, field: null, L: null, ft: 0, growl: 0, stuck: 0 }; const s = this.s; s.x = Math.round(x); s.z = Math.round(z); g.dirty = true; }
  // Свободное место на земле в кольце r0…r1 вокруг игрока, до которого можно дойти.
  spot(r0, r1) {
    const g = this.g, b = g.body, S = g.city.solids, L = g.robots.env.nav.layer(b.x, groundBase(b.x, b.z), b.z);
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * 6.283, d = r0 + Math.random() * (r1 - r0), x = b.x + Math.cos(a) * d, z = b.z + Math.sin(a) * d, c = L.cell(x, z), y = groundBase(x, z);
      if (c >= 0 && !L.blocked[c] && S.ground(x, y, z, 0.2) < y + 0.3 && S.fits(x, y, z, 0.3, 0.8) && !g.city.where(x, y + 0.5, z)) return [x, z];
    }
    return null;
  }

  dogSlow() {
    const g = this.g, b = g.body, nd = g.needs, out = !g.city.where(b.x, b.y + 1, b.z);
    let s = this.s;
    if (!s) { if (nd.day < DOG.day || !out || zoneOf(quarterOf(b.z)) > 2) return; s = g.save.dog = { st: 'wild', fed: 0, day: nd.day, x: 0, z: 0 }; }
    if (s.st === 'friend' && nd.day - s.day > DOG.hungry) { s.st = 'wild'; s.fed = 1; g.dirty = true; g.hud.toast('The dog has gone off to look for food. Feed it again, and it will stay.', 5); }
    const D = this.dog, far = D ? Math.hypot(D.x - b.x, D.z - b.z) : Infinity;
    if (out && b.y < 1.2 && g.deadT <= 0 && (!D || far > (s.st === 'friend' ? 55 : 95))) { const p = s.st === 'friend' ? this.spot(9, 16) : this.spot(26, 40); if (p) this.place(...p); }
    if (!this.dog) return;
    const d = this.dog, dist = Math.hypot(d.x - b.x, d.z - b.z), list = g.robots.list.filter((r) => !r.dead && !r.d.fixed && Math.abs(r.y - d.y) < 4);
    const near = (R, f = () => true) => list.filter((r) => f(r) && Math.hypot(r.x - d.x, r.z - d.z) < R).sort((a, c) => Math.hypot(a.x - d.x, a.z - d.z) - Math.hypot(c.x - d.x, c.z - d.z))[0];
    // бой рядом — убегает; вернётся, когда стихнет
    const foe = near(14, (r) => r.state === 'alert') || (s.st === 'wild' ? near(9) : null);
    if (foe) { const l = Math.hypot(d.x - foe.x, d.z - foe.z) || 1; this.go(d.x + (d.x - foe.x) / l * 16, d.z + (d.z - foe.z) / l * 16, true); d.eat = 0; return; }
    if (d.eat > 0) return;
    const food = g.city.loose.spots.filter((S) => DOGFOOD.includes(S.item) && Math.abs(S.y - d.y) < 0.8 && Math.hypot(S.x - d.x, S.z - d.z) < DOG.food && Math.hypot(S.x - b.x, S.z - b.z) > (s.st === 'friend' ? 0.8 : DOG.eatFar))[0];
    const full = s.st === 'friend' && s.day === nd.day;
    if (food && !full) { if (Math.hypot(food.x - d.x, food.z - d.z) < 0.7) { d.eat = 2.5; d.bite = food; d.yaw = Math.atan2(-(food.x - d.x), -(food.z - d.z)); } else this.go(food.x, food.z, dist > 14); return; }
    if (s.st === 'friend') {
      const w = near(DOG.warn, (r) => r.state !== 'alert' && !(r.squad && r.squad.glean));
      if (w && dist < 25 && g.time > this.growlT) {
        this.growlT = g.time + DOG.every; d.growl = 2.2; d.look = w;
        g.sfx.growl(Math.max(0.25, 1 - dist / 30));
        g.hud.toast(`The dog growls: something to the ${compassOf(w.x - b.x, w.z - b.z)}`, 3);
      }
      if (!out) return;
      if (dist > 4.5) this.go(b.x + (d.x - b.x) / dist * 2.4, b.z + (d.z - b.z) / dist * 2.4, dist > 9); else if (d.run) this.go(d.x, d.z, false);
      return;
    }
    if (dist < DOG.shy && g.player.eye > 1.2 && g.deadT <= 0) { this.go(d.x + (d.x - b.x) / dist * 9, d.z + (d.z - b.z) / dist * 9, dist < 5); if (!s.told && dist < DOG.shy) { s.told = 1; g.dirty = true; g.hud.card({ title: 'A stray dog', color: '#e8c08a', rows: ['It keeps away from anyone standing', 'Drop food on the ground and step back', 'Feed it on two days, and it is yours'] }, 8); } return; }
    if ((d.wait -= 0.5) <= 0) { d.wait = 5 + Math.random() * 8; this.go(d.x + (Math.random() - 0.5) * 14, d.z + (Math.random() - 0.5) * 14, false); }
  }

  go(x, z, run) { const d = this.dog; d.tx = x; d.tz = z; d.run = run; d.ft = 0; }

  fed() {
    const g = this.g, s = this.s, d = this.dog, S = d.bite, nd = g.needs;
    d.bite = null;
    if (!S || !g.city.loose.spots.includes(S)) return;
    if (S.n > 1) { S.n--; const q = g.city.save.loose.find((o) => o.k === S.id); if (q) q.n = S.n; } else g.city.take(S);
    const again = s.fedDay === nd.day;
    s.day = nd.day; g.dirty = true;
    if (s.st === 'friend') { g.sfx.bark(0.6); return; }
    if (again) { g.hud.toast('It eats, and watches you. Come back with food another day.', 4); return; }
    s.fedDay = nd.day; s.fed++;
    if (s.fed >= DOG.feeds) { s.st = 'friend'; g.sfx.bark(0.8); g.sfx.done(); g.hud.card({ title: 'The dog is with you', color: '#e8c08a', rows: ['It follows you outdoors and waits at doors', 'It growls when a machine is near', 'Leave it food every few days'] }, 9); }
    else { g.sfx.bark(0.4); g.hud.toast('It takes the food and does not run. Once more, on another day.', 5); }
  }

  dogStep(dt) {
    const d = this.dog, g = this.g;
    if (!d) return;
    if (d.growl > 0) { d.growl -= dt; if (d.look) d.yaw += Math.atan2(Math.sin(Math.atan2(-(d.look.x - d.x), -(d.look.z - d.z)) - d.yaw), Math.cos(Math.atan2(-(d.look.x - d.x), -(d.look.z - d.z)) - d.yaw)) * Math.min(1, dt * 6); d.mv *= 0.9; return; }
    if (d.eat > 0) { d.mv *= 0.9; if ((d.eat -= dt) <= 0) this.fed(); return; }
    const dx = d.tx - d.x, dz = d.tz - d.z, l = Math.hypot(dx, dz);
    if (l < 0.35) { d.mv *= Math.max(0, 1 - dt * 8); d.run = false; return; }
    let ux = dx / l, uz = dz / l;
    if ((d.ft -= dt) <= 0) { d.ft = 0.5; d.L = g.robots.env.nav.layer(d.x, d.y, d.z); d.field = d.L.field(d.tx, d.tz); }
    if (d.field && d.L.ver === g.city.solids.ver) { const o = this.o || (this.o = { x: 0, z: 0 }), left = d.L.dir(d.field, d.x, d.z, o); if (left < 0) { d.tx = d.x; d.tz = d.z; return; } if (o.x || o.z) { ux = o.x; uz = o.z; } }
    const v = d.run ? DOG.speed : DOG.walk, st = Math.min(l, v * dt), S = g.city.solids, nx = d.x + ux * st, nz = d.z + uz * st;
    const y = S.ground(nx, d.y, nz, 0.15);
    if (S.fits(nx, y, nz, 0.17, 0.6)) { d.x = nx; d.z = nz; d.y += (y - d.y) * Math.min(1, dt * 12); d.walk += st; d.stuck = 0; } else if ((d.stuck += dt) > 0.6) { d.tx = d.x; d.tz = d.z; d.stuck = 0; }
    d.mv += ((d.run ? 1 : 0.5) - d.mv) * Math.min(1, dt * 8);
    const want = Math.atan2(-ux, -uz); d.yaw += Math.atan2(Math.sin(want - d.yaw), Math.cos(want - d.yaw)) * Math.min(1, dt * 9);
  }

  slow() { this.dogSlow(); }
  step(dt) { this.crows(dt); this.dogStep(dt); }

  // C — собранные модели: { crow, wing, body, head, leg, tail }; m, m2 — запасные матрицы.
  draw(lit, C, head, m, m2, light) {
    const t = this.g.time;
    for (const f of this.flocks) {
      const s = this.fl.get(f.key), d = Math.hypot(f.x - head.x, f.z - head.z);
      if (d > CROW.show || (!s && this.hush) || (s && s.t > 9)) continue;
      const k = light(f.x, f.y + 0.3, f.z);
      f.birds.forEach(([dx, dz, yaw, ph], i) => {
        let x = f.x + dx, y = f.y, z = f.z + dz, a = yaw, fold = 1;
        if (s) {
          const q = Math.max(0, s.t - ph * 0.35), dir = s.a + (ph - 0.5) * 1.5;
          x += Math.sin(dir) * q * (3 + q * 0.7); z += Math.cos(dir) * q * (3 + q * 0.7); y += Math.min(26, q * 2.9 + ph); a = dir + Math.PI; fold = q > 0 ? 0 : 1;
        } else if ((t * 0.5 + ph * 7) % 3 < 0.3) y += 0.03;      // клюёт и переступает
        m.makeRotationY(a); if (!s && (t * 0.4 + ph * 5) % 4 < 0.6) m.multiply(m2.makeRotationX(-0.55)); m.setPosition(x, y, z);
        lit.boxes(m.elements, C.crow, k);
        if (d > 45 && fold) return;
        const w = fold ? 1.25 : Math.sin(t * 17 + ph * 9) * 0.85;
        for (const sd of [-1, 1]) { m.makeRotationY(a); m.multiply(m2.makeTranslation(sd * 0.045, 0.15, 0)); m.multiply(m2.makeRotationZ(fold ? -sd * w : sd * w)); const e = m.elements; e[12] += x; e[13] += y; e[14] += z; if (sd < 0) m.multiply(m2.makeRotationY(Math.PI)); lit.boxes(m.elements, C.wing, k); }
      });
    }
    const d = this.dog;
    if (!d || Math.hypot(d.x - head.x, d.z - head.z) > 70) return;
    const k = light(d.x, d.y + 0.5, d.z), sit = d.mv < 0.05 && this.s.st === 'friend' && !(d.growl > 0) && !(d.eat > 0), w = d.walk * (d.run ? 5 : 8), bob = Math.abs(Math.sin(w)) * 0.03 * d.mv;
    const at = (x, y, z, rx = 0) => { m.makeRotationY(d.yaw); m.multiply(m2.makeTranslation(x, y, z)); if (rx) m.multiply(m2.makeRotationX(rx)); const e = m.elements; e[12] += d.x; e[13] += d.y + bob; e[14] += d.z; return e; };
    lit.boxes(at(0, sit ? 0.36 : 0.43, 0, sit ? 0.5 : 0), C.body, k);
    lit.boxes(at(0, d.eat > 0 ? 0.32 : sit ? 0.66 : d.growl > 0 ? 0.52 : 0.6, -0.34, d.eat > 0 ? -0.8 : 0), C.head, k);
    [[-0.09, -0.24, 0], [0.09, -0.24, Math.PI], [-0.09, 0.22, Math.PI], [0.09, 0.22, 0]].forEach(([x, z, ph], i) => lit.boxes(at(x, i > 1 && sit ? 0.2 : 0.38, z, i > 1 && sit ? 1.3 : Math.sin(w + ph) * 0.6 * Math.min(1, d.mv * 1.5)), C.leg, k));
    lit.boxes(at(0, sit ? 0.18 : 0.5, 0.3, this.s.st === 'friend' ? 0.9 + Math.sin(t * 9) * 0.15 : -0.5), C.tail, k);
  }
}

// Модели: [x, y, z, sx, sy, sz, цвет, форма]; морда — к −z.
const BL = 0x1d2024, FUR = 0x8a6a45, DK = 0x4f3c28;
export const CRITTER = {
  crow: [[0, 0.13, 0, 0.09, 0.1, 0.2, BL, 'o'], [0, 0.2, -0.1, 0.07, 0.07, 0.08, BL, 'o'], [0, 0.195, -0.16, 0.02, 0.02, 0.06, 0x3a3d42], [0, 0.13, 0.14, 0.06, 0.015, 0.12, BL], [-0.02, 0.04, 0, 0.01, 0.08, 0.01, 0x3a3d42], [0.02, 0.04, 0, 0.01, 0.08, 0.01, 0x3a3d42]],
  wing: [[0.13, 0, 0.01, 0.26, 0.012, 0.13, 0x24282e], [0.3, 0, 0.03, 0.12, 0.01, 0.09, BL]],
  body: [[0, 0, 0, 0.2, 0.22, 0.6, FUR, 'z'], [0, -0.01, -0.2, 0.23, 0.26, 0.22, FUR, 'o'], [0, 0.09, 0.02, 0.12, 0.06, 0.5, DK]],
  head: [[0, 0, 0, 0.16, 0.16, 0.18, FUR, 'o'], [0, -0.03, -0.13, 0.08, 0.075, 0.14, DK], [0, -0.01, -0.205, 0.035, 0.03, 0.02, BL], [-0.06, 0.09, 0.03, 0.045, 0.09, 0.03, DK], [0.06, 0.09, 0.03, 0.045, 0.09, 0.03, DK], [-0.045, 0.025, -0.075, 0.02, 0.02, 0.012, BL], [0.045, 0.025, -0.075, 0.02, 0.02, 0.012, BL], [0, -0.09, 0.09, 0.13, 0.2, 0.13, FUR]],
  leg: [[0, -0.17, 0, 0.055, 0.36, 0.065, FUR], [0, -0.355, -0.015, 0.06, 0.05, 0.09, DK]],
  tail: [[0, 0, 0.13, 0.045, 0.045, 0.28, FUR]],
};
