import { rgbOf } from '../../engine/js/batch.js';
import { segSphere, distToSegSq } from '../../engine/js/hit.js';
import { makeBody, moveBody, hits } from './physics.js';
import { clamp } from '../../engine/js/util.js';
import { B, SOLID, SEA, DEEP_Y, ABYSS_Y, H } from './blocks.js';
import { PLAINS, FOREST, STEPPE, SWAMP, DESERT, TUNDRA, TAIGA } from './worldgen.js';
import { MOB_MODELS } from './models.js';

// Враги. Появляются только там, где темно: ночью под открытым небом и всегда — в пещерах, куда не достаёт
// свет факелов. Кто появится, решает место: на поверхности — биом, под землёй — глубина. Увидев игрока,
// идут на него: одни кусают вблизи, другие держат дистанцию и стреляют.
//
// Сила врага растёт с уровнем: здоровье ×1.2 и урон ×1.17 за уровень — тем же шагом, каким растут мечи
// и броня. Уровень задаёт глубина (и немного — удаление от места появления игрока).

// hp, dmg — на нулевом уровне; reach — дальность укуса; cd — пауза между атаками; shot — стреляет:
// { dmg, speed, cd, range, color, g — тяжесть снаряда }; keep — на каком расстоянии держится стрелок;
// drops — [предмет, сколько, вероятность].
export const MOBS = {
  wolf: { name: 'Wolf', hp: 34, dmg: 7, speed: 5, r: 0.36, h: 0.95, reach: 1.5, cd: 1.1, drops: [['hide', 1, 0.7], ['raw_meat', 1, 0.6], ['bone', 1, 0.5]] },
  spider: { name: 'Spider', hp: 24, dmg: 5, speed: 4.2, r: 0.4, h: 0.6, reach: 1.4, cd: 0.9, climb: true, drops: [['string', 1, 0.85]] },
  bear: { name: 'Bear', hp: 110, dmg: 16, speed: 3.7, r: 0.45, h: 1.35, reach: 1.9, cd: 1.7, drops: [['hide', 2, 1], ['raw_meat', 2, 1], ['bone', 2, 0.8]] },
  toad: { name: 'Bog toad', hp: 26, dmg: 4, speed: 2.4, r: 0.38, h: 0.62, reach: 1.2, cd: 1.5, keep: 7, shot: { dmg: 6, speed: 12, cd: 2.6, range: 15, color: 0x9adf40, g: 6 }, drops: [['hide', 1, 0.4], ['raw_meat', 1, 0.4]] },
  scorpion: { name: 'Scorpion', hp: 38, dmg: 6, speed: 4.2, r: 0.4, h: 0.5, reach: 1.5, cd: 1.3, poison: 2, drops: [['bone', 1, 0.5], ['string', 1, 0.3]] },
  mole: { name: 'Mole', hp: 30, dmg: 6, speed: 5.4, r: 0.34, h: 0.5, reach: 1.3, cd: 1.2, drops: [['hide', 1, 0.6], ['raw_meat', 1, 0.5], ['bone', 1, 0.3]] },
  cavespider: { name: 'Venom spider', hp: 28, dmg: 5, speed: 3.8, r: 0.4, h: 0.6, reach: 1.4, cd: 1.2, climb: true, keep: 6, shot: { dmg: 7, speed: 13, cd: 2.8, range: 13, color: 0x9aff40, g: 5 }, drops: [['string', 2, 0.8]] },
  bat: { name: 'Bat', hp: 12, dmg: 4, speed: 6.5, r: 0.25, h: 0.3, reach: 1.1, cd: 1.2, fly: true, drops: [['hide', 1, 0.25]] },
  golem: { name: 'Rock golem', hp: 100, dmg: 14, speed: 2.3, r: 0.48, h: 2, reach: 2.2, cd: 2.4, shot: { dmg: 14, speed: 13, cd: 4, range: 18, color: 0x8a8c94, g: 9, size: 0.2 }, drops: [['stone', 3, 1], ['coal', 2, 0.6], ['ruby', 1, 0.08], ['sapphire', 1, 0.08], ['emerald', 1, 0.08]] },
  imp: { name: 'Ember imp', hp: 44, dmg: 6, speed: 4.5, r: 0.3, h: 0.7, reach: 1.2, cd: 1.5, fly: true, keep: 8, shot: { dmg: 9, speed: 15, cd: 2.6, range: 18, color: 0xff7020, g: 0 }, drops: [['coal', 2, 0.8], ['ruby', 1, 0.06]] },
  crawler: { name: 'Abyss crawler', hp: 70, dmg: 11, speed: 6, r: 0.48, h: 0.6, reach: 1.7, cd: 1, drops: [['bone', 2, 0.8], ['hide', 1, 0.6], ['diamond', 1, 0.05]] },
};

// Кто где водится: [вид, вес].
const SURFACE = {
  [PLAINS]: [['wolf', 3], ['spider', 2]],
  [FOREST]: [['wolf', 3], ['spider', 2], ['bear', 1]],
  [STEPPE]: [['wolf', 2], ['spider', 1], ['scorpion', 2]],
  [SWAMP]: [['toad', 3], ['spider', 2]],
  [DESERT]: [['scorpion', 3], ['spider', 1]],
  [TUNDRA]: [['wolf', 3], ['bear', 1]],
  [TAIGA]: [['wolf', 2], ['bear', 2], ['spider', 1]],
};
const CAVES = [['mole', 3], ['cavespider', 2], ['bat', 3], ['spider', 1]];
const DEEP = [['golem', 2], ['cavespider', 2], ['bat', 2], ['mole', 2]];
const ABYSS = [['imp', 3], ['crawler', 3], ['golem', 1]];

function pick(table, r) {
  let sum = 0;
  for (const [, w] of table) sum += w;
  r *= sum;
  for (const [id, w] of table) { r -= w; if (r <= 0) return id; }
  return table[0][0];
}

// Уровень врага на высоте y; far — расстояние от места появления игрока (для поверхности).
// Уровень примерно равен уровню снаряжения, с которым игрок приходит на эту глубину: в камне — от дерева
// до железа (0–3), в глубинном камне, который берёт железная кирка, — 4–9, в бездне (титановая кирка) — 10–16.
export function levelAt(y, surface, far) {
  if (surface) return Math.min(3, Math.floor(far / 400));
  if (y >= DEEP_Y) return Math.round(clamp((SEA - 2 - y) / 9, 0, 3));
  if (y >= ABYSS_Y) return Math.round(4 + ((DEEP_Y - y) / (DEEP_Y - ABYSS_Y)) * 5);
  return Math.round(10 + ((ABYSS_Y - y) / ABYSS_Y) * 6);
}

const WHITE = [1, 1, 1], HURT = [1, 0.25, 0.2];
const _e = new Float64Array(16);
const _a = { x: 0, y: 0, z: 0 }, _b = { x: 0, y: 0, z: 0 }, _p = { x: 0, y: 0, z: 0 };
const _ray = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };

export class Mobs {
  // game: { world, sky, gen, player: { body, head }, spawn, hurt(dmg, x, y, z, opts), killed(mob), sfx, fx }
  constructor(game, lit, glow) {
    this.game = game;
    this.lit = lit;
    this.glow = glow;
    this.list = [];
    this.shots = [];
    this.max = 8;
    this.spawnT = 2;
    this.enabled = true;
  }

  clear() {
    this.list.length = 0;
    this.shots.length = 0;
  }

  spawn(id, x, y, z, level = 0, tint = null) {
    const d = MOBS[id], k = 1 + Math.min(0.45, level * 0.022);
    const body = makeBody(d.r * k, d.h * k);
    body.x = x; body.y = y; body.z = z; body.peak = y;
    body.fly = !!d.fly;
    body.climb = !!d.climb;
    const m = {
      id, d, body, level, scale: k, tint,
      hp: d.hp * 1.2 ** level, max: d.hp * 1.2 ** level, dmg: d.dmg * 1.17 ** level,
      yaw: Math.random() * 6.28, walk: 0, moving: 0,
      aggro: false, sees: false, seeT: Math.random() * 0.3, lostT: 0, lx: x, ly: y, lz: z,
      atkT: 0.4 + Math.random(), wind: 0, shotT: 1 + Math.random() * 2, shotWind: 0,
      wanderT: 0, wyaw: 0, avoidT: 0, avoid: 0, stuckT: 0,
      hitT: 0, immune: 0, kx: 0, kz: 0, age: 0, brightT: 0, dead: false, k: 1,
    };
    this.list.push(m);
    return m;
  }

  // Пробует поселить врага в тёмном месте вокруг игрока.
  trySpawn() {
    const g = this.game, w = g.world, pb = g.player.body;
    const a = Math.random() * 6.283, dist = 16 + Math.random() * 20;
    const x = Math.floor(pb.x + Math.cos(a) * dist), z = Math.floor(pb.z + Math.sin(a) * dist);
    // пол ищем около высоты игрока: на поверхности — сверху вниз, в пещере — рядом по высоте
    let y = Math.min(H - 3, Math.floor(pb.y + 10 - Math.random() * 14));
    let found = false;
    for (let i = 0; i < 22 && y > 2; i++, y--) {
      const below = w.getBlock(x, y - 1, z);
      if (below === 255) return false;
      if (SOLID[below] && w.getBlock(x, y, z) === B.AIR && w.getBlock(x, y + 1, z) === B.AIR) { found = true; break; }
    }
    if (!found) return false;
    const l = w.getLight(x, y, z), sky = l >> 4, blk = l & 15;
    if (Math.max(blk, sky * g.sky.lum) > 3.2) return false;        // светло: солнце или факел рядом
    const surface = sky >= 7;
    let table;
    if (surface) table = SURFACE[g.gen.climate(x, z).biome];
    else table = y < ABYSS_Y ? ABYSS : y < DEEP_Y ? DEEP : CAVES;
    const id = pick(table, Math.random()), d = MOBS[id];
    const far = Math.hypot(x - g.spawn.x, z - g.spawn.z);
    const level = levelAt(y, surface, far);
    if (hits(w, x + 0.5, y, z + 0.5, d.r, d.h)) return false;
    if (w.sees(x + 0.5, y + 0.8, z + 0.5, g.player.head.x, g.player.head.y, g.player.head.z) && dist < 22) return false;   // не на глазах
    const tint = id === 'wolf' && surface && g.gen.climate(x, z).biome === TUNDRA ? 0.7 : null;
    this.spawn(id, x + 0.5, d.fly ? y + 1 : y, z + 0.5, level, tint);
    return true;
  }

  // Удар по врагу. dir — откуда (для отброса). Возвращает true, если удар прошёл (враг не в «окне неуязвимости»).
  damage(m, dmg, dx, dz, knock = 3) {
    if (m.dead || m.immune > 0) return false;
    const g = this.game;
    m.hp -= dmg;
    m.hitT = 0.14;
    m.immune = 0.5;
    m.aggro = true;
    m.lostT = 0;
    const len = Math.hypot(dx, dz) || 1, kb = knock / (0.6 + m.d.r * 2);
    m.kx = (dx / len) * kb; m.kz = (dz / len) * kb;
    _p.x = m.body.x; _p.y = m.body.y + m.body.h * 0.7; _p.z = m.body.z;
    g.fx.popup(String(Math.max(1, Math.round(dmg))), _p, '#ffe14d', 0.7);
    g.sfx.hitMob();
    if (m.hp <= 0) {
      m.dead = true;
      g.fx.burst(_p, 0xb03030, 14, 3.5, 1.2);
      g.sfx.mobDie(m.d.fly);
      g.killed(m);
    }
    return true;
  }

  shoot(x, y, z, vx, vy, vz, o) {
    this.shots.push({ x, y, z, vx, vy, vz, g: o.g || 0, dmg: o.dmg, from: o.from, color: o.color, size: o.size || 0.11, life: 5, arrow: !!o.arrow, poison: o.poison || 0, sx: x, sy: y, sz: z });
  }

  update(dt) {
    const g = this.game, w = g.world, pb = g.player.body, head = g.player.head;
    if (this.enabled) {
      this.spawnT -= dt;
      if (this.spawnT <= 0) {
        // новый враг — не чаще раза в две с половиной секунды: ночь наполняется постепенно
        this.spawnT = 0.4;
        if (this.list.length < this.max) for (let i = 0; i < 3; i++) if (this.trySpawn()) { this.spawnT = 2.5; break; }
      }
    }

    for (let i = this.list.length - 1; i >= 0; i--) {
      const m = this.list[i], b = m.body, d = m.d;
      m.age += dt;
      if (m.hitT > 0) m.hitT -= dt;
      if (m.immune > 0) m.immune -= dt;
      const dx = pb.x - b.x, dz = pb.z - b.z, dy = pb.y - b.y, d2 = Math.hypot(dx, dz), dist = Math.hypot(d2, dy);
      // далёкие и засидевшиеся на свету исчезают
      const l = w.getLight(Math.floor(b.x), Math.floor(b.y + 0.3), Math.floor(b.z));
      if ((l >> 4) * g.sky.lum > 11 && !m.aggro) m.brightT += dt; else m.brightT = 0;
      if (m.dead || dist > 70 || m.brightT > 12 || w.getBlock(Math.floor(b.x), Math.floor(b.y), Math.floor(b.z)) === 255) {
        if (!m.dead && m.brightT > 12) { _p.x = b.x; _p.y = b.y + 0.5; _p.z = b.z; g.fx.burst(_p, 0x555560, 8, 2, 1); }
        this.list.splice(i, 1);
        continue;
      }

      // видит ли игрока
      m.seeT -= dt;
      if (m.seeT <= 0) {
        m.seeT = 0.3;
        const sight = g.dead ? 0 : m.aggro ? 34 : 22;
        m.sees = dist < sight && w.sees(b.x, b.y + b.h * 0.8, b.z, head.x, head.y, head.z);
        if (m.sees) {
          if (!m.aggro) g.sfx.mobAlert(dist);
          m.aggro = true; m.lostT = 0; m.lx = pb.x; m.ly = pb.y; m.lz = pb.z;
        }
      }
      if (m.aggro && !m.sees) { m.lostT += dt; if (m.lostT > 9) m.aggro = false; }

      // куда идти
      let tx = 0, tz = 0, speed = 0, face = m.yaw;
      if (m.aggro) {
        const gx = m.sees ? dx : m.lx - b.x, gz = m.sees ? dz : m.lz - b.z, gd = Math.hypot(gx, gz) || 1;
        tx = gx / gd; tz = gz / gd; speed = d.speed;
        face = Math.atan2(-tx, -tz);
        if (d.shot && m.sees && d.keep) {
          if (dist < d.keep * 0.55) { tx = -tx; tz = -tz; speed *= 0.8; } else if (dist < d.keep) speed = 0;
        }
        if (!m.sees && gd < 1) speed = 0;
        // вплотную не лезет: останавливается там, откуда достаёт, и его видно целиком
        if (m.sees && !d.keep && d2 < Math.max(d.reach * 0.7, b.r + 0.75)) speed = 0;
      } else {
        m.wanderT -= dt;
        if (m.wanderT <= 0) { m.wanderT = 2 + Math.random() * 4; m.wyaw = Math.random() < 0.4 ? NaN : Math.random() * 6.283; }
        if (!Number.isNaN(m.wyaw)) { tx = -Math.sin(m.wyaw); tz = -Math.cos(m.wyaw); speed = d.speed * 0.3; face = m.wyaw; }
      }
      // упёрся в стену — на время обходит её боком
      if (m.avoidT > 0) {
        m.avoidT -= dt;
        const ax = -tz * m.avoid, az = tx * m.avoid;
        tx = tx * 0.2 + ax; tz = tz * 0.2 + az;
      }
      if (m.wind > 0 || m.shotWind > 0) speed *= 0.25;

      const acc = Math.min(1, dt * 8);
      b.vx += (tx * speed + m.kx - b.vx) * acc;
      b.vz += (tz * speed + m.kz - b.vz) * acc;
      m.kx *= Math.max(0, 1 - dt * 7); m.kz *= Math.max(0, 1 - dt * 7);
      if (d.fly) {
        const want = m.aggro ? (m.sees ? head.y - 0.3 : m.ly + 1.2) + Math.sin(m.age * 3 + i) * 0.5 + (d.keep ? 1.2 : 0) : b.y + Math.sin(m.age * 1.3 + i) * 0.5;
        b.vy += ((want - b.y) * 2.5 - b.vy) * Math.min(1, dt * 4);
        if (b.blocked) b.vy = 2.5;
      }
      // паук лезет по стене только к цели, которая выше него: иначе он забирается на каждое дерево на пути
      if (d.climb) b.climb = m.aggro && (m.sees ? pb.y : m.ly) > b.y + 0.6;
      const px = b.x, pz = b.z;
      moveBody(w, b, dt);
      const moved = Math.hypot(b.x - px, b.z - pz);
      m.moving += ((moved > dt * 0.3 ? 1 : 0) - m.moving) * Math.min(1, dt * 10);
      m.walk += moved * 1.6;
      if (speed > 0.5 && moved < speed * dt * 0.25) {
        m.stuckT += dt;
        if (m.stuckT > 0.35 && m.avoidT <= 0) { m.avoidT = 0.7 + Math.random() * 0.6; m.avoid = Math.random() < 0.5 ? 1 : -1; m.stuckT = 0; }
      } else m.stuckT = 0;
      let dyaw = face - m.yaw;
      dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      m.yaw += dyaw * Math.min(1, dt * 8);

      // атака вблизи: замах, потом укус, если игрок не ушёл
      m.atkT -= dt;
      if (m.wind > 0) {
        m.wind -= dt;
        if (m.wind <= 0) {
          if (d2 < d.reach + 0.5 && Math.abs(dy) < 1.9 && !g.dead) {
            g.hurt(m.dmg, b.x, b.y + b.h * 0.6, b.z, { poison: d.poison ? d.poison * 1.17 ** m.level : 0, mob: m });
          }
          m.atkT = d.cd;
        }
      } else if (m.aggro && m.sees && m.atkT <= 0 && d2 < d.reach && Math.abs(dy) < 1.7 && !g.dead) {
        m.wind = 0.34;
        g.sfx.mobAttack(d.r > 0.45);
      }
      // выстрел: видимый замах, потом снаряд с упреждением
      if (d.shot) {
        m.shotT -= dt;
        if (m.shotWind > 0) {
          m.shotWind -= dt;
          if (m.shotWind <= 0) {
            const s = d.shot, oy = b.y + b.h * 0.75;
            const t = dist / s.speed;
            const ax = head.x + g.player.vel.x * t * 0.6 - b.x, az = head.z + g.player.vel.z * t * 0.6 - b.z;
            const ay = head.y - 0.25 - oy + 0.5 * s.g * t * t;
            const al = Math.hypot(ax, ay, az) || 1;
            this.shoot(b.x, oy, b.z, (ax / al) * s.speed, (ay / al) * s.speed, (az / al) * s.speed,
              { g: s.g, dmg: s.dmg * 1.17 ** m.level, from: m, color: s.color, size: s.size });
            g.sfx.mobShoot(dist);
            m.shotT = s.cd * (0.8 + Math.random() * 0.4);
          }
        } else if (m.aggro && m.sees && m.shotT <= 0 && dist < d.shot.range && dist > d.reach + 0.6 && !g.dead) {
          m.shotWind = 0.55;
        }
      }
      m.k = w.brightness(b.x, b.y + b.h * 0.6, b.z, g.sky.lum);
    }

    // не стоят друг в друге и в игроке
    const L = this.list;
    for (const m of L) {
      const a = m.body, dx = a.x - pb.x, dz = a.z - pb.z, min = a.r + pb.r + 0.25, d2 = dx * dx + dz * dz;
      if (d2 > min * min || d2 < 1e-6 || a.y > pb.y + pb.h || a.y + a.h < pb.y) continue;
      const dd = Math.sqrt(d2), push = (min - dd) * Math.min(1, dt * 10) * 20;
      a.vx += (dx / dd) * push; a.vz += (dz / dd) * push;
    }
    for (let i = 0; i < L.length; i++) {
      for (let j = i + 1; j < L.length; j++) {
        const a = L[i].body, c = L[j].body, dx = c.x - a.x, dz = c.z - a.z, min = a.r + c.r;
        const d2 = dx * dx + dz * dz;
        if (d2 > min * min || d2 < 1e-6 || Math.abs(a.y - c.y) > 1.2) continue;
        const dd = Math.sqrt(d2), push = (min - dd) * 0.5 * Math.min(1, dt * 10);
        a.vx -= (dx / dd) * push * 20; a.vz -= (dz / dd) * push * 20;
        c.vx += (dx / dd) * push * 20; c.vz += (dz / dd) * push * 20;
      }
    }

    this.updateShots(dt);
  }

  updateShots(dt) {
    const g = this.game, w = g.world, head = g.player.head, pb = g.player.body;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.life -= dt;
      s.vy -= s.g * dt;
      _a.x = s.x; _a.y = s.y; _a.z = s.z;
      const sp = Math.hypot(s.vx, s.vy, s.vz), len = sp * dt;
      _b.x = s.x + s.vx * dt; _b.y = s.y + s.vy * dt; _b.z = s.z + s.vz * dt;
      let gone = s.life <= 0;
      if (!gone && w.raycast(s.x, s.y, s.z, s.vx / sp, s.vy / sp, s.vz / sp, len, 'solid', _ray).hit) {
        gone = true;
        _p.x = s.x + (s.vx / sp) * _ray.t; _p.y = s.y + (s.vy / sp) * _ray.t; _p.z = s.z + (s.vz / sp) * _ray.t;
        g.fx.burst(_p, s.color, 5, 2, 0.6);
        if (s.arrow) g.sfx.arrowHit();
      }
      if (!gone && s.from === 'player') {
        for (const m of this.list) {
          const b = m.body;
          if (segSphere(_a, _b, b.x, b.y + b.h * 0.5, b.z, Math.max(b.r, b.h * 0.5) + 0.12) === Infinity) continue;
          this.damage(m, s.dmg, s.vx, s.vz, 4);
          gone = true;
          break;
        }
      } else if (!gone && !g.dead) {
        // игрок: голова и корпус
        _p.x = head.x; _p.y = head.y; _p.z = head.z;
        let hit = distToSegSq(_p, _a, _b) < 0.3 * 0.3;
        _p.x = pb.x; _p.y = (pb.y + head.y) * 0.5; _p.z = pb.z;
        if (!hit) hit = distToSegSq(_p, _a, _b) < 0.42 * 0.42;
        if (hit) {
          g.hurt(s.dmg, s.sx, s.sy, s.sz, { shot: true, poison: s.poison, mob: s.from, px: s.x, py: s.y, pz: s.z });
          gone = true;
        }
      }
      if (gone) { this.shots.splice(i, 1); continue; }
      s.x = _b.x; s.y = _b.y; s.z = _b.z;
    }
  }

  // Матрица «стоит в (x, y, z), смотрит по курсу yaw, растянут в s раз» → _e.
  static pose(x, y, z, yaw, s = 1) {
    const c = Math.cos(yaw) * s, n = Math.sin(yaw) * s;
    _e[0] = c; _e[1] = 0; _e[2] = -n; _e[3] = 0;
    _e[4] = 0; _e[5] = s; _e[6] = 0; _e[7] = 0;
    _e[8] = n; _e[9] = 0; _e[10] = c; _e[11] = 0;
    _e[12] = x; _e[13] = y; _e[14] = z; _e[15] = 1;
    return _e;
  }

  draw(now) {
    const lit = this.lit, glow = this.glow;
    for (const m of this.list) {
      const b = m.body, model = MOB_MODELS[m.id];
      const wind = m.wind > 0 ? 1 - m.wind / 0.34 : 0;
      // замах: рывок вперёд; у летунов — покачивание
      const lunge = Math.sin(wind * Math.PI) * 0.35;
      const e = Mobs.pose(b.x - Math.sin(m.yaw) * lunge, b.y + (m.d.fly ? 0.15 : 0), b.z - Math.cos(m.yaw) * lunge, m.yaw, m.scale);
      const hurt = m.hitT > 0;
      const tint = hurt ? HURT : m.tint ? WHITE : null, mix = hurt ? 0.7 : m.tint || 0;
      lit.boxes(e, model.body, m.k, tint, mix);
      for (const l of model.legs) {
        const ph = (m.walk + l[7]) * 6.283, c = rgbOf(l[6]);
        const dz = Math.sin(ph) * model.stride * m.moving, dy = Math.max(0, Math.cos(ph)) * model.stride * 0.6 * m.moving;
        let r = c[0], gg = c[1], bb = c[2];
        if (tint) { r += (tint[0] - r) * mix; gg += (tint[1] - gg) * mix; bb += (tint[2] - bb) * mix; }
        lit.put(e, l[0], l[1] + dy, l[2] + dz, l[3], l[4], l[5], r, gg, bb, m.k);
      }
      for (const wg of model.wings) {
        const c = rgbOf(wg[6]), up = Math.sin(now * 22 + b.x) * 0.5 + 0.5;
        lit.put(e, wg[0], wg[1] + up * 0.16, wg[2], wg[3], wg[4] + up * 0.12, wg[5], c[0], c[1], c[2], m.k);
      }
      if (model.eyes) glow.boxes(e, model.eyes, m.shotWind > 0 ? 1.8 : 1);
      // полоска здоровья над раненым врагом
      if (m.hp < m.max) {
        const f = Math.max(0, m.hp / m.max), yy = (b.h + 0.35) / m.scale;
        glow.put(e, 0, yy, 0, 0.62, 0.05, 0.02, 0.05, 0.05, 0.05);
        glow.put(e, (f - 1) * 0.3, yy, 0, 0.6 * f, 0.04, 0.03, 1 - f * 0.7, 0.2 + f * 0.7, 0.15);
      }
      // заряд перед выстрелом
      if (m.shotWind > 0) {
        const c = rgbOf(m.d.shot.color), s = (1 - m.shotWind / 0.55) * 0.16 + 0.04;
        glow.put(e, 0, (b.h * 0.75) / m.scale, -m.d.r * 1.3, s, s, s, c[0], c[1], c[2], 1.4);
      }
    }
    for (const s of this.shots) {
      const c = rgbOf(s.color);
      if (s.arrow) {
        // стрела смотрит туда, куда летит: ось -Z — вдоль скорости, наконечник впереди, древко тянется следом
        const sp = Math.hypot(s.vx, s.vy, s.vz) || 1, zx = -s.vx / sp, zy = -s.vy / sp, zz = -s.vz / sp;
        const hl = Math.hypot(zx, zz) || 1, xx = zz / hl, xz = -zx / hl;          // вправо: up × z
        _e[0] = xx; _e[1] = 0; _e[2] = xz; _e[3] = 0;
        _e[4] = zy * xz; _e[5] = zz * xx - zx * xz; _e[6] = -zy * xx; _e[7] = 0;  // вверх: z × x
        _e[8] = zx; _e[9] = zy; _e[10] = zz; _e[11] = 0;
        _e[12] = s.x; _e[13] = s.y; _e[14] = s.z; _e[15] = 1;
        lit.put(_e, 0, 0, 0.3, 0.02, 0.02, 0.7, 0.79, 0.66, 0.47, 1);
        lit.put(_e, 0, 0, -0.06, 0.04, 0.04, 0.08, c[0], c[1], c[2], 1);
      } else {
        const e = Mobs.pose(s.x, s.y, s.z, now * 9, 1);
        glow.put(e, 0, 0, 0, s.size, s.size, s.size, c[0], c[1], c[2], 1.3);
        glow.put(e, 0, 0, 0, s.size * 1.7, s.size * 0.5, s.size * 0.5, c[0], c[1], c[2], 0.6);
      }
    }
  }
}
