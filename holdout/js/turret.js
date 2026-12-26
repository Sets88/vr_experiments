import { AMMO } from './items.js';
import { penMul } from './robots.js';
import { falloff } from './sapper.js';

// Турели (стадия 8): пулемётная — на патронах из сумки, класс пробития у неё от патрона; дуговая — на батареях,
// бьёт разрядом всех, кто подошёл вплотную. Чистый модуль (без three.js) — проверяется в node. Поставленное лежит
// в save.turrets: { k — вид, x, y, z, yaw, hp, n — патронов или разрядов, am — какой патрон, home — в убежище }.
//
// Турель шумит как выстрел, и машины сходятся к ней, а не к игроку. Кто не занят игроком, бьёт по ней: стрелки —
// издали, остальные — вплотную. Сама она ничего не чинит и не подбирает: заряжают рукой, чинят молотком, снимают ломом.

export const TURRETS = {
  // r — докуда стреляет, spread — разброс (рад), eye — высота ствола
  turret: { hp: 180, r: 26, spread: 0.03, eye: 0.86, turn: 3.6, noise: 48 },
  // r — докуда достаёт разряд, max — скольких разом, cd — между разрядами, per — разрядов в батарее
  arc: { hp: 220, r: 5.5, dmg: 26, pen: 4, stun: 1.3, max: 3, cd: 2.4, eye: 1.05, noise: 16, load: 18, per: 6 },
};
// Пулемётная берёт два калибра: урон пули, пауза между выстрелами, сколько входит.
export const BELT = { 9: { dmg: 13, cd: 0.16, load: 48 }, 76: { dmg: 28, cd: 0.34, load: 30 } };
export const TURRET = {
  field: 2, home: 2,     // сколько разом — вне убежища и в нём
  wake: 3,               // после установки молчит столько секунд
  near: 90,              // дальше от игрока город не построен: турель стоит
  over: 1,               // по броне, что выше класса патрона больше чем на столько, не стреляет — жалеет патроны
  mad: 6,                // столько секунд после выстрела или разряда машины считают её целью
  repair: 40,            // удар молотка возвращает столько прочности
  pry: 3, pryGap: 3,     // лом снимает за столько ударов
};
export const isTurret = (k) => k in TURRETS;
// Патроны, которые она берёт: сильные — первыми.
export const BELTS = Object.keys(AMMO).filter((id) => BELT[AMMO[id].cal]).sort((a, b) => AMMO[b].pen - AMMO[a].pen || (AMMO[a].cal === '76' ? -1 : 1));
export const loadOf = (t) => (t.k === 'arc' ? TURRETS.arc.load : BELT[(AMMO[t.am] || AMMO.ammo9).cal].load);

const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 0.87;      // σ ≈ 0.5

export class Turrets {
  // env: { robots, solids, player, event(kind, t, data) }; list — save.turrets.
  constructor(env, list) { this.env = env; this.list = list; this.time = 0; this.rt = new Map(); }

  // То, что в сохранение не идёт: куда повёрнута, цель, паузы.
  live(t) {
    let q = this.rt.get(t);
    if (!q) this.rt.set(t, q = { yaw: t.yaw, pitch: 0, cd: 0, look: Math.random() * 0.2, tg: null, wake: 0, off: 0, mad: 0, kick: 0, pry: 0, pryT: -99 });
    return q;
  }

  count(home) { return this.list.filter((t) => !!t.home === !!home).length; }
  full(home) { const n = home ? TURRET.home : TURRET.field; return this.count(home) >= n ? `No more than ${n} turrets ${home ? 'in the shelter' : 'in the field'} — take one down with a crowbar` : ''; }

  add(k, p, yaw, home) {
    const q = (v) => +v.toFixed(2), t = { k, x: q(p.x), y: q(p.y), z: q(p.z), yaw: q(yaw), hp: TURRETS[k].hp, n: 0, am: null };
    if (home) t.home = 1;
    this.list.push(t); this.live(t).wake = TURRET.wake;
    return t;
  }
  drop(t) { const i = this.list.indexOf(t); if (i >= 0) this.list.splice(i, 1); this.rt.delete(t); }

  // Что в ней лежит — вещами сумки (неполная батарея пропадает).
  inside(t) { const n = t.k === 'arc' ? Math.floor(t.n / TURRETS.arc.per) : t.n; return n > 0 ? { [t.k === 'arc' ? 'battery' : t.am]: n } : {}; }

  // Зарядить из сумки. Сперва добирает тем же патроном; полна или его нет — меняет на следующий, какой есть в сумке.
  // Возвращает { id, n } или null — нечем.
  load(t, bag) {
    if (t.k === 'arc') {
      const { load, per } = TURRETS.arc, n = bag.take('battery', Math.min(bag.count('battery'), Math.floor((load - t.n) / per)));
      t.n += n * per;
      return n ? { id: 'battery', n } : null;
    }
    const put = (am) => { const n = bag.take(am, BELT[AMMO[am].cal].load - t.n); t.am = am; t.n += n; return { id: am, n }; };
    if (t.am && t.n < loadOf(t) && bag.count(t.am)) return put(t.am);
    const at = BELTS.indexOf(t.am);
    for (let i = 1; i <= BELTS.length; i++) {
      const am = BELTS[(at + i) % BELTS.length];
      if (am === t.am || !bag.count(am)) continue;
      if (t.n) { bag.add(t.am, t.n); t.n = 0; }
      return put(am);
    }
    return null;
  }

  // Ближайшая к лучу (o, d) или к руке (tip) турель.
  pick(o, d, tip, max = 2.4) {
    let best = null, bd = max;
    for (const t of this.list) {
      const H = TURRETS[t.k].eye + 0.15;
      if (tip) { const l = Math.hypot(t.x - tip.x, t.z - tip.z); if (l < 0.35 && tip.y > t.y - 0.1 && tip.y < t.y + H + 0.2 && l < bd) { bd = l; best = t; } continue; }
      // столбик: где луч ближе всего к оси
      const h = d.x * d.x + d.z * d.z || 1e-6, s = Math.max(0, ((t.x - o.x) * d.x + (t.z - o.z) * d.z) / h), y = o.y + d.y * s;
      if (s > bd || Math.hypot(o.x + d.x * s - t.x, o.z + d.z * s - t.z) > 0.32 || y < t.y - 0.05 || y > t.y + H) continue;
      if (this.env.solids.ray(o.x, o.y, o.z, d.x, d.y, d.z, s) < s - 0.35) continue;
      bd = s; best = t;
    }
    return best;
  }

  // Видно ли из точки (x, y, z) середину машины; расстояние или −1.
  sees(x, y, z, r, R) {
    const dx = r.x - x, dy = r.y + r.d.h * r.d.scale * 0.55 - y, dz = r.z - z, l = Math.hypot(dx, dy, dz);
    return l > R || (l > 0.4 && this.env.solids.ray(x, y, z, dx / l, dy / l, dz / l, l, true) < l - 0.35) ? -1 : l;
  }

  // Стоит ли тратить патрон класса pen на машину r.
  worth(r, pen) { return !r.dead && !r.d.core && !r.d.boss && r.d.armor - pen <= TURRET.over; }

  step(dt) {
    this.time += dt;
    const p = this.env.player;
    for (const t of this.list.slice()) {
      if (Math.hypot(t.x - p.x, t.z - p.z) > TURRET.near) continue;
      const q = this.live(t), T = TURRETS[t.k];
      if (q.kick > 0) q.kick = Math.max(0, q.kick - dt * 8);
      if (q.cd > 0) q.cd -= dt;
      if (q.mad > 0) q.mad -= dt;
      if (q.mad > 0) this.struck(t, q, dt);
      if (t.hp <= 0) continue;
      if (q.wake > 0) { q.wake -= dt; continue; }
      if (q.off > 0) { q.off -= dt; continue; }
      if (t.k === 'arc') this.arc(t, q, T); else this.gun(t, q, T, dt);
    }
  }

  gun(t, q, T, dt) {
    const ex = t.x, ey = t.y + T.eye, ez = t.z;
    if (!t.n) { q.tg = null; return; }
    const A = AMMO[t.am], B = BELT[A.cal];
    if ((q.look -= dt) <= 0) {
      q.look = 0.2;
      // ближняя из тех, кого берёт патрон; тягач и глаз на столбе — если больше некого
      let best = null, bd = Infinity;
      for (const r of this.env.robots.list) {
        if (!this.worth(r, A.pen)) continue;
        const l = this.sees(ex, ey, ez, r, T.r), c = l + (r.d.hauler || !r.d.dmg && !r.d.shot ? 100 : 0);
        if (l >= 0 && c < bd) { bd = c; best = r; }
      }
      q.tg = best;
    }
    const r = q.tg;
    if (!r || r.dead) { q.tg = null; return; }
    const dx = r.x - ex, dy = r.y + r.d.h * r.d.scale * 0.55 - ey, dz = r.z - ez, l = Math.hypot(dx, dy, dz) || 1;
    let a = Math.atan2(-dx, -dz) - q.yaw; a = Math.atan2(Math.sin(a), Math.cos(a));
    q.yaw += Math.max(-T.turn * dt, Math.min(T.turn * dt, a)); q.pitch = Math.asin(dy / l);
    if (Math.abs(a) > 0.08 || q.cd > 0) return;
    q.cd = B.cd; q.kick = 1; q.mad = TURRET.mad; t.n--;
    let vx = dx / l + gauss() * 2 * T.spread, vy = dy / l + gauss() * 2 * T.spread, vz = dz / l + gauss() * 2 * T.spread;
    const v = Math.hypot(vx, vy, vz); vx /= v; vy /= v; vz /= v;
    const R = this.env.robots, wall = this.env.solids.ray(ex, ey, ez, vx, vy, vz, T.r + 10, true), hit = R.hitRay(ex, ey, ez, vx, vy, vz, wall), s = hit ? hit.t : wall;
    if (hit) R.damage(hit.r, B.dmg * A.k, { pen: A.pen, mod: hit.mod, shot: true, x: t.x, z: t.z, px: ex + vx * s, py: ey + vy * s, pz: ez + vz * s });
    R.noise(t.x, t.y + T.eye, t.z, T.noise, 'shot');
    this.env.event('fire', t, { x: ex + vx * s, y: ey + vy * s, z: ez + vz * s, hit: !!hit });
    if (!t.n) this.env.event('empty', t);
  }

  arc(t, q, T) {
    if (!t.n || q.cd > 0) return;
    const R = this.env.robots, near = [];
    for (const r of R.list) {
      if (r.dead || r.d.core) continue;
      const l = this.sees(t.x, t.y + T.eye, t.z, r, T.r + r.d.r * r.d.scale);
      if (l >= 0) near.push([l, r]);
    }
    if (!near.length) return;
    const hit = near.sort((a, b) => a[0] - b[0]).slice(0, T.max).map((x) => x[1]);
    q.cd = T.cd; q.mad = TURRET.mad; q.kick = 1; t.n--;
    for (const r of hit) { R.damage(r, T.dmg, { pen: T.pen, x: t.x, z: t.z }); if (!r.dead && !r.d.boss) r.stun = Math.max(r.stun, T.stun); }
    R.noise(t.x, t.y, t.z, T.noise, 'impact');
    this.env.event('arc', t, { hit });
    if (!t.n) this.env.event('empty', t);
  }

  // Машины, которым досталось, отвечают. Занятые игроком — нет.
  struck(t, q, dt) {
    const y = t.y + TURRETS[t.k].eye * 0.7;
    for (const r of this.env.robots.list) {
      if (r.dead || r.stun > 0 || r.d.hauler || r.d.core || r.halted || (r.state === 'alert' && r.since < 0.5)) continue;
      if (r.turT > 0) { r.turT -= dt; continue; }
      const far = Math.hypot(r.x - t.x, r.z - t.z), d = r.d;
      if (far < d.reach + 0.6 && Math.abs(r.y - t.y) < (d.fly ? 3 : 1.3)) { r.turT = d.cd + d.wind; this.hurt(t, d.dmg, r, 'blow'); }
      else {
        const lob = d.lob && r.mods.some((m) => m.def.kind === 'launcher' && !m.broken) ? d.lob : null, S = d.shot && !r.nogun ? d.shot : null, G = S || lob;
        if (!G || far > G.range || r.blind) continue;
        if (this.sees(t.x, y, t.z, r, G.range) < 0) { r.turT = 0.3; continue; }
        r.turT = G.cd + (G.wind || G.fuse);
        // дальний выстрел чаще мимо
        if (lob || Math.random() < 0.9 - 0.4 * far / G.range) this.hurt(t, G.dmg, r, lob ? 'lob' : 'shot'); else this.env.event('miss', t, { r });
      }
      if (t.hp <= 0) return;
    }
  }

  hurt(t, dmg, r = null, kind = 'blow') {
    if (t.hp <= 0) return;
    t.hp = Math.max(0, Math.round(t.hp - dmg));
    this.env.event('hurt', t, { r, kind });
    if (t.hp <= 0) { this.drop(t); this.env.event('dead', t, { left: this.inside(t) }); }
  }

  // Взрыв и ЭМИ не разбирают, чьё это.
  blast(x, y, z, r, dmg) { for (const t of this.list.slice()) { const d = Math.hypot(t.x - x, t.y + 0.5 - y, t.z - z); if (d < r) this.hurt(t, falloff(dmg, d, r), null, 'blast'); } }
  emp(x, y, z, r, s) { for (const t of this.list) if (Math.hypot(t.x - x, t.y - y, t.z - z) < r) this.live(t).off = s; }

  mend(t) { const max = TURRETS[t.k].hp; if (t.hp >= max) return false; t.hp = Math.min(max, t.hp + TURRET.repair); return true; }
  // Удар ломом: true — снята.
  pry(t) {
    const q = this.live(t);
    if (this.time - q.pryT > TURRET.pryGap) q.pry = 0;
    q.pryT = this.time;
    if (++q.pry < TURRET.pry) return false;
    this.drop(t);
    return true;
  }
}

// Чего ждать от турели против класса брони cls: урон в секунду с патроном am, если всё попало.
export const beltDps = (am, cls) => BELT[AMMO[am].cal].dmg * AMMO[am].k * penMul(AMMO[am].pen, cls) / BELT[AMMO[am].cal].cd;
