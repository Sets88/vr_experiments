import { penMul } from './robots.js';
import { AMMO } from './items.js';

// Подрывное дело (стадия 8): заряд с пультом, мина, растяжка, ЭМИ-плита, приманка — и сам взрыв. Чистый модуль
// (без three.js) — проверяется в node. Всё поставленное лежит в save.traps вместе с шипами и электрической
// ловушкой (те считает game.trapStep): { k — вид, x, y, z, n — на сколько раз, … }.
//
// Взрыв бьёт по тому же правилу брони, что пуля: pen против класса машины. Достаёт до того, что видно из его
// середины; к краю слабее. Игроку — тоже (self). Взрыв подрывает соседние заряды, мины и растяжки.

export const BOMBS = {
  // r — докуда достаёт, dmg — урон машине в середине, self — игроку, pen — класс пробития, noise — слышно на
  charge: { r: 4.5, dmg: 160, pen: 3, self: 80, noise: 60 },
  // trig — наступила ближе этого; выжившая хромает (r.lame)
  mine: { r: 2.6, dmg: 130, pen: 2, self: 60, noise: 50, trig: 0.35 },
  // len — между стенами не дальше
  wire: { r: 3.2, dmg: 70, pen: 1, self: 45, noise: 45, len: 4 },
  // урона нет: замыкает всех в r на stun секунд (директора — на boss); uses разрядов, между ними cd
  emp: { r: 4, stun: 5, boss: 2, uses: 2, cd: 8, trig: 0.6, noise: 7 },
  // пищит life секунд раз в gap, через delay после установки; слышно на noise
  decoy: { noise: 24, life: 40, gap: 2.2, delay: 6 },
};
export const SAPPER = {
  charges: 4,          // зарядов с пультом разом
  traps: 10,           // всего прочего — разом
  range: 120,          // пульт достаёт
  chain: 0.6,          // соседнее рвётся, если ближе этой доли радиуса
  stuck: 1.5,          // заряд, прилепленный к машине, бьёт её во столько раз сильнее
  edge: 0.4,           // доля урона на краю
  lame: 0.5,           // хромая машина идёт во столько раз медленнее
  safeLoss: 1 / 3,     // доля вещей сейфа, которую губит взрыв
  door: 1.6,           // двери и замки не дальше этого от заряда вылетают
};
export const isBomb = (k) => k in BOMBS;

const AXES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

// Куда прилипнет заряд на луче (o, d): { x, y, z, nx, ny, nz } или null — дальше max ничего нет.
export function stickAt(solids, o, d, max) {
  const t = solids.ray(o.x, o.y, o.z, d.x, d.y, d.z, max);
  if (t >= max) return null;
  const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t, e = 0.04;
  let best = null, bd = -0.02;
  for (const [nx, ny, nz] of AXES) {
    const c = d.x * nx + d.y * ny + d.z * nz;
    if (c < bd && solids.solidAt(x - nx * e, y - ny * e, z - nz * e) && !solids.solidAt(x + nx * e, y + ny * e, z + nz * e)) { bd = c; best = [nx, ny, nz]; }
  }
  const n = best || [-d.x, -d.y, -d.z];
  return { x, y, z, nx: n[0], ny: n[1], nz: n[2] };
}

// Растяжка через точку пола: { ax: 'x' | 'z', a, b } — от стены до стены по той оси, где у́же; null — негде.
export function wireAt(solids, x, y, z) {
  const L = BOMBS.wire.len, h = y + 0.22;
  let best = null;
  for (const ax of ['x', 'z']) {
    const ux = ax === 'x' ? 1 : 0, uz = 1 - ux, p = solids.ray(x, h, z, ux, 0, uz, L), m = solids.ray(x, h, z, -ux, 0, -uz, L);
    if (p + m > L || p + m < 0.5) continue;
    const c = ax === 'x' ? x : z;
    if (!best || p + m < best.b - best.a) best = { ax, a: c - m, b: c + p };
  }
  return best;
}

// Сколько урона взрыв B в d метрах от середины.
export const falloff = (dmg, d, r) => (d > r ? 0 : dmg * (1 - (1 - SAPPER.edge) * d / r));
// Что дойдёт до машины класса cls без модулей.
export const bombDamage = (k, cls, d = 0) => falloff(BOMBS[k].dmg, d, BOMBS[k].r) * penMul(BOMBS[k].pen, cls);

export class Sapper {
  // env: { robots, solids, base(x, z), player, hurt(dmg, x, y, z, kind), event(kind, t, data),
  //        breach(x, y, z, r, B) — двери, замки и стёкла рядом }; list — save.traps.
  constructor(env, list) {
    this.env = env; this.list = list; this.time = 0;
    // машина, на которой висел заряд, после загрузки другая: заряд лежит на земле
    for (const t of list) { t.fuse = undefined; delete t.cdT; delete t.lit; /* часы игры начались заново */ if (t.ride !== undefined) { delete t.ride; t.y = env.base(t.x, t.z); t.nx = 0; t.ny = 1; t.nz = 0; } }
  }

  count(charges) { let n = 0; for (const t of this.list) if ((t.k === 'charge') === charges) n++; return n; }

  // Почему нельзя поставить ещё один k; '' — можно.
  full(k) {
    if (k === 'charge') return this.count(true) >= SAPPER.charges ? `No more than ${SAPPER.charges} charges at a time — set them off first` : '';
    return this.count(false) >= SAPPER.traps ? `No more than ${SAPPER.traps} traps at a time — the oldest must be sprung first` : '';
  }

  // Поставить: p — место (stickAt, wireAt или точка пола), ride — машина, к которой прилепили.
  add(k, p, ride = null) {
    const B = BOMBS[k], q = (v) => +v.toFixed(2), t = { k, x: q(p.x), y: q(p.y), z: q(p.z), n: B.uses || 1 };
    if (k === 'charge') { t.nx = p.nx; t.ny = p.ny; t.nz = p.nz; }
    if (k === 'wire') { t.ax = p.ax; t.a = q(p.a); t.b = q(p.b); }
    if (k === 'decoy') { t.t = B.life + B.delay; }
    if (ride) { t.ride = ride.uid; t.dy = q(p.y - ride.y); t.da = Math.atan2(p.x - ride.x, p.z - ride.z) - ride.yaw; t.dr = q(Math.hypot(p.x - ride.x, p.z - ride.z)); }
    this.list.push(t);
    return t;
  }

  // Пульт: все заряды в досягаемости — почти разом. Возвращает, сколько.
  detonate() {
    const p = this.env.player;
    let n = 0;
    for (const t of this.list) if (t.k === 'charge' && t.fuse === undefined && Math.hypot(t.x - p.x, t.z - p.z) < SAPPER.range) t.fuse = 0.06 * n++;
    return n;
  }

  step(dt) {
    this.time += dt;
    const env = this.env;
    for (const t of this.list.slice()) {
      const B = BOMBS[t.k];
      if (!B || !this.list.includes(t)) continue;
      if (t.ride !== undefined) {
        const r = env.robots.list.find((x) => x.uid === t.ride);
        if (r && !r.dead) { const a = t.da + r.yaw; t.x = r.x + Math.sin(a) * t.dr; t.z = r.z + Math.cos(a) * t.dr; t.y = r.y + t.dy; t.nx = Math.sin(a); t.ny = 0; t.nz = Math.cos(a); }
        else { delete t.ride; t.y = env.solids.ground(t.x, t.y + 0.1, t.z, 0.05); t.nx = 0; t.ny = 1; t.nz = 0; }      // машины не стало — заряд упал
      }
      if (t.fuse !== undefined) { if ((t.fuse -= dt) <= 0) this.boom(t); continue; }
      if (t.k === 'decoy') { this.decoy(t, B, dt); continue; }
      if (t.k === 'charge') continue;
      if (t.k === 'emp' && (t.cdT || 0) > this.time) continue;
      const r = this.tripped(t, B);
      if (!r) continue;
      if (t.k === 'emp') this.emp(t, B); else this.boom(t);
    }
  }

  // Машина, что наступила или задела растяжку.
  tripped(t, B) {
    for (const r of this.env.robots.list) {
      if (r.dead || r.d.fly || r.d.fixed || Math.abs(r.y - t.y) > 0.8) continue;
      const R = r.d.r * r.d.scale;
      if (t.k === 'wire') {
        const X = t.ax === 'x', u = X ? r.x : r.z, v = X ? r.z - t.z : r.x - t.x;
        if (Math.abs(v) < R + 0.08 && u > t.a - R && u < t.b + R) return r;
      } else if (Math.hypot(r.x - t.x, r.z - t.z) < B.trig + R * 0.7) return r;
    }
    return null;
  }

  decoy(t, B, dt) {
    const was = t.t;
    t.t -= dt;
    if (t.t > B.life) return;
    if (t.t <= 0) { this.drop(t); this.env.event('spent', t); return; }
    if (Math.floor(was / B.gap) === Math.floor(t.t / B.gap) && was <= B.life) return;
    this.env.robots.noise(t.x, t.y, t.z, B.noise, 'impact');
    this.env.event('ping', t);
  }

  emp(t, B) {
    t.cdT = this.time + B.cd;
    const hit = [];
    for (const r of this.env.robots.list) {
      if (r.dead || r.d.core || this.reach(t.x, t.y + 0.3, t.z, r, B.r) < 0) continue;
      r.stun = Math.max(r.stun, r.d.boss ? B.boss : B.stun); hit.push(r);
    }
    this.env.robots.noise(t.x, t.y, t.z, B.noise, 'impact');
    if (--t.n <= 0) this.drop(t);
    this.env.event('emp', t, { hit });
  }

  drop(t) { const i = this.list.indexOf(t); if (i >= 0) this.list.splice(i, 1); }

  // Расстояние от точки до машины, если она не дальше R и между ними нет стены; иначе −1.
  reach(x, y, z, r, R) {
    const H = r.d.h * r.d.scale, cy = Math.max(r.y + 0.15, Math.min(r.y + H * 0.9, y)), dx = r.x - x, dy = cy - y, dz = r.z - z, l = Math.hypot(dx, dy, dz), d = Math.max(0, l - r.d.r * r.d.scale);
    if (d > R) return -1;
    return l > 0.4 && this.env.solids.ray(x, y, z, dx / l, dy / l, dz / l, l, true) < l - 0.3 ? -1 : d;
  }

  // Подорвать поставленное.
  boom(t) {
    const B = BOMBS[t.k];
    this.drop(t);
    // середина — чуть отступив от стены или пола, иначе её заслонит то, на чём заряд висит
    const x = t.x + (t.nx || 0) * 0.12, y = t.y + (t.k === 'charge' ? (t.ny || 0) * 0.12 : 0.25), z = t.z + (t.nz || 0) * 0.12;
    this.blast(x, y, z, B, t);
  }

  // Граната гранатомёта am рвётся в точке. hit — { r, mod }, если попала в машину; k — множитель урона ствола;
  // from — откуда стреляли.
  grenade(am, x, y, z, hit = null, k = 1, from = null) {
    const A = AMMO[am];
    if (A.emp) { this.emp({ k: 'emp', x, y, z, n: 1 }, A.emp); return; }
    if (A.direct && hit && !hit.r.dead) this.env.robots.damage(hit.r, A.direct * k, { pen: A.pen, mod: hit.mod, x: from ? from.x : x, z: from ? from.z : z, px: x, py: y, pz: z });
    this.blast(x, y, z, { ...A.blast, dmg: A.blast.dmg * k });
  }

  // Взрыв B = { r, dmg, pen, self, noise } в точке. t — что взорвалось (мина калечит, заряд сидел на машине).
  blast(x, y, z, B, t = null) {
    const env = this.env, R = env.robots, p = env.player;
    env.event('boom', t, { x, y, z, r: B.r, dmg: B.dmg });
    // двери вылетают первыми: машины за ними взрыв достаёт
    env.breach?.(x, y, z, SAPPER.door, B);
    for (const r of R.list.slice()) {
      if (r.dead) continue;
      const stuck = t && t.ride !== undefined && t.ride === r.uid, d = stuck ? 0 : this.reach(x, y, z, r, B.r);
      if (d < 0) continue;
      // у директора корпус закрыт — достаётся ближнему целому узлу; у тягача — гусенице или грузу, что ближе
      let mod = null;
      if (r.d.boss || r.d.hauler) { let bd = Infinity; const o = [0, 0, 0]; for (const m of r.mods) { if (m.broken) continue; R.modPos(r, m, o); const q = Math.hypot(o[0] - x, o[1] - y, o[2] - z); if (q < bd) { bd = q; mod = m; } } }
      R.damage(r, falloff(B.dmg, d, B.r) * (stuck ? SAPPER.stuck : 1), { pen: B.pen, mod, x, z });
      if (t && t.k === 'mine' && !r.dead && d < 0.8 && !r.d.fly && !r.d.fixed) r.lame = true;
    }
    for (const o of this.list) if (o !== t && o.fuse === undefined && ['charge', 'mine', 'wire'].includes(o.k) && Math.hypot(o.x - x, o.y - y, o.z - z) < B.r * SAPPER.chain) o.fuse = 0.12;
    R.noise(x, y, z, B.noise, 'impact');
    R.raise(0.34, x, z, false);
    if (p.dead || !B.self) return;
    const py = p.y + p.eye * 0.6, dx = p.x - x, dy = py - y, dz = p.z - z, l = Math.hypot(dx, dy, dz);
    if (l < B.r && (l < 0.4 || env.solids.ray(x, y, z, dx / l, dy / l, dz / l, l, true) >= l - 0.1)) env.hurt(falloff(B.self, l, B.r), x, y, z, 'blast');
  }
}
