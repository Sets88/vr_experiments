import * as THREE from 'three';
import { CFG, MOBS } from './config.js';
import { humanRig, dogRig, drawHuman, drawDog } from './models.js';
import { raySphere, segCylinderY, distToSegSq } from '../../engine/js/hit.js';
import { clamp } from '../../engine/js/util.js';

// Враги. Тип (MOBS в config.js) задаёт здоровье, скорость и оружие:
//   gun   — стреляет очередями летящими пулями (от них можно уйти); дробь, плазма и ракеты — те же пули;
//   melee — бежит к игроку и бьёт вплотную (собака, громила);
//   nade  — вдобавок к пистолету кидает гранаты, в том числе за угол, туда, где видел игрока;
//   snipe — снайпер: наводит красный луч, тот замирает и разгорается, через полсекунды — выстрел по лучу.
//
// Состояния: idle — стоит и не знает об игроке; alert — заметил, поворачивается (время реакции);
// fight — видит и воюет; hunt — потерял из виду и идёт по полю путей (level.flow) туда, где игрок сейчас;
// dead. Выстрел игрока слышно: все, до кого по коридорам ближе CFG.noiseCells клеток, идут на звук.
// Модель смотрит вдоль +Z: курс yaw = atan2(dx, dz).
//
// Отрисовка: враг рисуется, только если его видно от головы игрока (луч по клеткам, три точки по ширине
// тела) — за стеной коробки не тратятся совсем.

const TAU = Math.PI * 2;
const rigs = {};
for (const [id, m] of Object.entries(MOBS)) rigs[id] = m.look.kind === 'dog' ? dogRig(m.look) : humanRig(m.look);

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _t = new THREE.Vector3(), _e = new THREE.Vector3();
const _step = { x: 0, z: 0 }, _b = { x: 0, y: 0, z: 0 }, _a = { x: 0, y: 0, z: 0 };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), ZAXIS = new THREE.Vector3(0, 0, 1);
const angDiff = (a, b) => {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return d;
};
const rnd = (a, b) => a + Math.random() * (b - a);

export class Npcs {
  constructor({ level, shots, fx, sfx }) {
    this.level = level;
    this.shots = shots;
    this.fx = fx;
    this.sfx = sfx;
    this.list = [];
    this.alive = 0;
    this.fs = null;
    this.diff = null;
    this.onKill = null;      // (npc)
    this.onDrop = null;      // (type, x, z)
    this.hitPlayer = null;   // (dmg, x, z, kind)
    this._hit = { npc: null, t: 0, head: false };
    this.shotAt = 0;
    this.time = 0;
    this.drawn = 0;
  }

  // Расставить врагов этажа. fs — floorScale(этаж), diff — сложность.
  reset(mobs, fs, diff) {
    this.list.length = 0;
    this.fs = fs;
    this.diff = diff;
    const CS = CFG.cell;
    for (const m of mobs) this.spawn(m.type, m.x * CS, m.y * CS, m.yaw);
    this.alive = this.list.length;
  }

  spawn(type, x, z, yaw) {
    const spec = MOBS[type], rig = rigs[type], fs = this.fs;
    const n = {
      type, spec, rig, x, z, yaw, y: 0,
      hp: spec.hp * fs.hp, alive: true, state: 'idle', hunting: false,
      r: rig.bodyR * rig.scale + 0.05, speed: spec.speed * fs.speed,
      t: 0, think: Math.random() * 0.2, sees: false, seeT: 9, cd: rnd(0.2, 0.8), burst: 0, wind: 0,
      strafe: 0, strafeT: 0, nadeT: rnd(1.5, 4), phase: 0, pt: 0, bx: 0, by: 0, bz: 0,
      vx: 0, vz: 0, hit: 0,
      // поза
      walk: Math.random() * 6, move: 0, aim: 0, pitch: 0, recoil: 0, swing: 0, flinch: 0, dead: 0, fall: 1, flash: 0, k: 1,
      idleYaw: yaw, idleT: Math.random() * 10,
    };
    this.list.push(n);
    return n;
  }

  // ------------------------------------------------------------------ попадания

  // Ближайший враг на луче (o, единичный d) не дальше max: { npc, t, head } или null.
  hitRay(o, d, max) {
    const hit = this._hit;
    let best = max, found = null, head = false;
    _b.x = o.x + d.x * max; _b.y = o.y + d.y * max; _b.z = o.z + d.z * max;
    for (const n of this.list) {
      if (!n.alive) continue;
      const rx = n.x - o.x, rz = n.z - o.z, along = rx * d.x + rz * d.z;
      if (along < -1.5 || along > max + 1.5) continue;
      const rig = n.rig, s = rig.scale;
      if (rx * rx + rz * rz - along * along > 2.2) continue;
      // голова
      let hx = n.x, hz = n.z;
      if (rig.headZ) { hx += Math.sin(n.yaw) * rig.headZ * s; hz += Math.cos(n.yaw) * rig.headZ * s; }
      const th = raySphere(o, d, hx, rig.headY * s, hz, rig.headR * s + 0.02);
      if (th < best) { best = th; found = n; head = true; }
      const f = segCylinderY(o, _b, n.x, n.z, 0, rig.top * s, rig.bodyR * s);
      if (f <= 1 && f * max < best) { best = f * max; found = n; head = false; }
    }
    if (!found) return null;
    hit.npc = found;
    hit.t = best;
    hit.head = head;
    return hit;
  }

  // Все враги на луче — рельса пробивает насквозь. Возвращает, скольких задело.
  pierce(o, d, max, dmg) {
    let hits = 0;
    _b.x = o.x + d.x * max; _b.y = o.y + d.y * max; _b.z = o.z + d.z * max;
    for (const n of this.list.slice()) {
      if (!n.alive) continue;
      const rig = n.rig, s = rig.scale;
      let hx = n.x, hz = n.z;
      if (rig.headZ) { hx += Math.sin(n.yaw) * rig.headZ * s; hz += Math.cos(n.yaw) * rig.headZ * s; }
      const th = raySphere(o, d, hx, rig.headY * s, hz, rig.headR * s + 0.02);
      const f = segCylinderY(o, _b, n.x, n.z, 0, rig.top * s, rig.bodyR * s);
      const t = Math.min(th, f <= 1 ? f * max : Infinity);
      if (t > max) continue;
      _e.set(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t);
      this.damage(n, dmg, d, th <= t, _e);
      hits++;
    }
    return hits;
  }

  // Урон врагу n. dir — откуда летело (единичный вектор), point — куда попало.
  damage(n, dmg, dir, head, point, silent = false) {
    if (!n.alive) return;
    if (head) dmg *= CFG.headshot;
    n.hp -= dmg;
    n.flash = 1;
    n.flinch = 1;
    this.fx.burst(point, 0xa81818, head ? 10 : 6, 3, 0.7);
    const kb = Math.min(dmg, 70) * 0.035;
    n.vx += dir.x * kb;
    n.vz += dir.z * kb;
    // от боли сбивается очередь и прицел снайпера
    if (Math.random() < 0.45) {
      n.burst = 0;
      n.cd = Math.max(n.cd, 0.35);
      n.phase = 0;
      n.swing = 0;
    }
    if (n.hp <= 0) {
      this.kill(n, dir, dmg);
      return;
    }
    if (!n.hunting) this.wake(n, 0.25);
    if (!silent) this.sfx.pain(n.spec.look.kind === 'dog', this.dist(n));
  }

  kill(n, dir, dmg = 0) {
    n.alive = false;
    n.state = 'dead';
    n.hunting = false;
    n.phase = 0;
    // падает по направлению удара: попали в спину — лицом вперёд
    n.fall = dir.x * Math.sin(n.yaw) + dir.z * Math.cos(n.yaw) > 0 ? -1 : 1;
    n.deadAt = this.time;
    this.alive--;
    _t.set(n.x, 1, n.z);
    if (dmg > 90) this.fx.burst(_t, 0x8a1010, 22, 6, 1.2);
    this.sfx.die(n.spec.look.kind === 'dog', this.dist(n));
    for (const [type, p] of n.spec.drop) {
      if (Math.random() < p * this.diff.loot) {
        this.onDrop?.(type, n.x, n.z);
        break;
      }
    }
    this.onKill?.(n);
    // тел на полу — не больше CFG.corpseMax
    let dead = 0;
    for (const m of this.list) if (!m.alive) dead++;
    if (dead > CFG.corpseMax) this.list.splice(this.list.findIndex((m) => !m.alive), 1);
  }

  // Взрыв: урон всем, кого он достаёт не через стену.
  blast(x, y, z, radius, dmg) {
    for (const n of this.list) {
      if (!n.alive) continue;
      const d = Math.hypot(n.x - x, 0.9 - y, n.z - z);
      if (d > radius || !this.level.los(x, z, n.x, n.z)) continue;
      _d.set(n.x - x, 0, n.z - z);
      if (_d.lengthSq() < 1e-6) _d.set(1, 0, 0);
      _d.normalize();
      _t.set(n.x, 1, n.z);
      this.damage(n, dmg * Math.max(0.2, 1 - d / radius), _d, false, _t, true);
    }
  }

  // Удар ножом из точки o по направлению d: ближайший враг в пределах reach и конуса.
  // Возвращает врага или null.
  melee(o, d, reach, dmg) {
    let best = null, bd = reach;
    for (const n of this.list) {
      if (!n.alive) continue;
      const dx = n.x - o.x, dz = n.z - o.z, dist = Math.hypot(dx, dz) - n.r;
      if (dist > bd) continue;
      const len = Math.hypot(dx, dz) || 1;
      if ((dx * d.x + dz * d.z) / len < 0.55 && dist > 0.2) continue;
      best = n;
      bd = dist;
    }
    if (best) this.stab(best, d, dmg);
    return best;
  }

  // Нож попал во врага: удар по тому, кто игрока ещё не заметил, — в несколько раз сильнее.
  stab(n, d, dmg) {
    _t.set(n.x, 1.2 * n.rig.scale, n.z);
    this.damage(n, dmg * (n.hunting || n.state === 'alert' ? 1 : CFG.knifeBackstab), d, false, _t);
  }

  dist(n) {
    const h = this.player.head;
    return Math.hypot(n.x - h.x, n.z - h.z);
  }

  wake(n, react) {
    if (n.hunting || !n.alive) return;
    n.state = 'alert';
    n.t = react;
    if (Math.random() < 0.5) this.sfx.alert(n.spec.look.kind === 'dog', this.dist(n));
  }

  // Шум в точке, где стоит игрок (выстрел): кто близко по коридорам — идёт на звук.
  noise(k = 1) {
    const max = CFG.noiseCells * k;
    for (const n of this.list) {
      if (!n.alive || n.state !== 'idle') continue;
      const len = this.level.pathLen(n.x, n.z);
      if (len >= 0 && len <= max) {
        n.state = 'alert';
        n.t = n.spec.react * this.fs.react * this.diff.react * rnd(0.8, 1.6) + len * 0.05;
        n.heard = true;
      }
    }
  }

  // ------------------------------------------------------------------ шаг

  update(dt, player) {
    this.player = player;
    this.time += dt;
    const { level, fs, diff } = this;
    const h = player.head, px = h.x, pz = h.z;
    const list = this.list;
    for (const n of list) {
      if (n.flash > 0) n.flash = Math.max(0, n.flash - dt * 7);
      if (n.flinch > 0) n.flinch = Math.max(0, n.flinch - dt * 5);
      if (n.recoil > 0) n.recoil = Math.max(0, n.recoil - dt * 9);
      if (!n.alive) {
        if (n.dead < 1) n.dead = Math.min(1, n.dead + dt * 2.6);
        continue;
      }
      if (n.swingNade && (n.swing += dt * 2.4) >= 1) {
        // замах броска гранаты — та же анимация удара, только без урона
        n.swing = 0;
        n.swingNade = false;
      }
      const dx = px - n.x, dz = pz - n.z, dist = Math.hypot(dx, dz) || 1e-3;
      const toYaw = Math.atan2(dx, dz);

      if ((n.think -= dt) <= 0) {
        n.think = n.hunting ? 0.09 : 0.16 + Math.random() * 0.08;
        n.sees = player.alive && dist < n.spec.sight && level.los(n.x, n.z, px, pz);
      }

      if (n.state === 'idle') {
        // озирается по сторонам
        n.idleT += dt;
        n.yaw = n.idleYaw + Math.sin(n.idleT * 0.5) * 0.7;
        n.move += (0 - n.move) * Math.min(1, dt * 8);
        n.aim += (0 - n.aim) * Math.min(1, dt * 6);
        if (n.sees && (Math.abs(angDiff(toYaw, n.yaw)) < 1.2 || dist < 3.2)) this.wake(n, n.spec.react * fs.react * diff.react);
        continue;
      }

      if (n.state === 'alert') {
        n.aim += (1 - n.aim) * Math.min(1, dt * 6);
        if (n.sees || !n.heard) n.yaw += clamp(angDiff(toYaw, n.yaw), -dt * 7, dt * 7);
        if ((n.t -= dt) <= 0) {
          n.state = n.sees ? 'fight' : 'hunt';
          n.hunting = true;
          n.seeT = n.sees ? 0 : 9;
        }
        continue;
      }

      // ---- fight / hunt
      if (n.sees) {
        n.seeT = 0;
        n.state = 'fight';
      } else if ((n.seeT += dt) > 0.45) n.state = 'hunt';
      const spec = n.spec, fight = n.state === 'fight';
      let mx = 0, mz = 0, speed = n.speed, face = toYaw;
      const melee = spec.melee;

      if (!fight) {
        // идёт по полю путей к игроку
        if (level.step(n.x, n.z, _step)) {
          mx = _step.x - n.x; mz = _step.z - n.z;
          const len = Math.hypot(mx, mz);
          if (len > 0.05) { mx /= len; mz /= len; face = Math.atan2(mx, mz); } else mx = mz = 0;
        }
        n.burst = 0;
        if (n.phase) n.phase = 0;
      } else if (melee) {
        if (dist > melee.reach * 0.75) { mx = dx / dist; mz = dz / dist; }
      } else {
        const [r0, r1] = spec.range;
        if (dist > r1) { mx = dx / dist; mz = dz / dist; } else if (dist < r0) { mx = -dx / dist; mz = -dz / dist; speed *= 0.7; } else {
          // на своей дистанции — ходит боком, время от времени меняя сторону
          if ((n.strafeT -= dt) <= 0) {
            n.strafeT = rnd(0.8, 2.4);
            n.strafe = Math.random() < 0.3 ? 0 : Math.random() < 0.5 ? 1 : -1;
          }
          mx = (dz / dist) * n.strafe; mz = (-dx / dist) * n.strafe;
          speed *= 0.55;
        }
        if (n.burst > 0 || n.wind > 0 || n.phase) speed *= spec.gun?.plant || spec.snipe ? 0 : 0.4;
      }

      n.yaw += clamp(angDiff(face, n.yaw), -dt * 8, dt * 8);
      const facing = Math.abs(angDiff(toYaw, n.yaw));
      n.aim += ((fight || n.seeT < 2 ? 1 : 0.3) - n.aim) * Math.min(1, dt * 7);
      if (fight) n.pitch += (clamp(Math.atan2(h.y - 0.3 - 1.38 * n.rig.scale, dist), -0.7, 0.7) - n.pitch) * Math.min(1, dt * 8);

      // ---- атака
      n.cd -= dt;
      if (melee) {
        if (n.swing > 0) {
          const before = n.swing;
          n.swing += dt / (melee.wind + 0.22);
          const at = melee.wind / (melee.wind + 0.22);
          // через угол стены не достать
          if (before < at && n.swing >= at && dist < melee.reach + 0.3 && player.alive && level.los(n.x, n.z, px, pz)) {
            this.hitPlayer(melee.dmg * fs.dmg, n.x, n.z, 'melee');
            this.sfx.bite(spec.look.kind === 'dog');
          }
          if (n.swing >= 1) n.swing = 0;
          speed *= 0.3;
        } else if (fight && n.cd <= 0 && dist < melee.reach && facing < 0.6) {
          n.swing = 0.001;
          n.cd = melee.rate * rnd(0.85, 1.2);
          if (spec.look.kind === 'dog') this.sfx.alert(true, dist);
        }
      } else if (fight) {
        if (spec.snipe) this.snipe(n, dt, player, dist);
        else if (spec.gun) this.shoot(n, dt, player, dist, facing);
        if (spec.nade && (n.nadeT -= dt) <= 0 && dist > spec.nade.min && dist < spec.nade.max) {
          n.nadeT = spec.nade.every * rnd(0.8, 1.3);
          this.lob(n, px, pz, dist);
        }
      } else if (spec.nade && n.seeT < 3.5 && (n.nadeT -= dt) <= 0) {
        // гренадёр кидает и туда, где игрок только что скрылся
        const d2 = Math.hypot(player.lastX - n.x, player.lastZ - n.z);
        if (d2 > spec.nade.min && d2 < spec.nade.max) {
          n.nadeT = spec.nade.every;
          this.lob(n, player.lastX, player.lastZ, d2);
        }
      }

      // ---- движение
      n.vx *= Math.max(0, 1 - dt * 7);
      n.vz *= Math.max(0, 1 - dt * 7);
      const sx = mx * speed + n.vx, sz = mz * speed + n.vz;
      n.x += sx * dt;
      n.z += sz * dt;
      const moving = mx || mz ? Math.min(1, speed / 2) : 0;
      n.move += (moving - n.move) * Math.min(1, dt * 9);
      n.walk += Math.hypot(mx, mz) * speed * dt * (spec.look.kind === 'dog' ? 3.2 : 3.6);
      level.resolve(n, n.r);
    }

    // враги не входят друг в друга (и в игрока)
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive || a.state === 'idle') continue;
      for (let j = 0; j < list.length; j++) {
        const b = list[j];
        if (i === j || !b.alive || (b.state !== 'idle' && j < i)) continue;
        const dx = b.x - a.x, dz = b.z - a.z, rr = a.r + b.r, d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr || d2 < 1e-8) continue;
        const d = Math.sqrt(d2), k = (rr - d) / d;
        if (b.state === 'idle') { a.x -= dx * k; a.z -= dz * k; } else {
          a.x -= dx * k * 0.5; a.z -= dz * k * 0.5;
          b.x += dx * k * 0.5; b.z += dz * k * 0.5;
        }
      }
      const dx = a.x - px, dz = a.z - pz, rr = a.r + 0.28, d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-8) {
        const d = Math.sqrt(d2), k = (rr - d) / d;
        a.x += dx * k;
        a.z += dz * k;
      }
    }
  }

  // Точка, откуда вылетает пуля: у правого плеча, чуть впереди.
  muzzle(n, out) {
    const s = n.rig.scale, sin = Math.sin(n.yaw), cos = Math.cos(n.yaw);
    return out.set(n.x + sin * 0.6 * s - cos * 0.18 * s, 1.38 * s, n.z + cos * 0.6 * s + sin * 0.18 * s);
  }

  shoot(n, dt, player, dist, facing) {
    const g = n.spec.gun, fs = this.fs;
    if (n.wind > 0) {
      // раскрутка пулемёта: ствол уже поднят, огонь — через мгновение
      if ((n.wind -= dt) <= 0) n.cd = 0;
      return;
    }
    if (n.cd > 0 || facing > 0.3) return;
    if (n.burst <= 0) {
      n.burst = Math.round(rnd(g.burst[0], g.burst[1]));
      if (g.wind) {
        n.wind = g.wind;
        this.sfx.windup(dist);
        return;
      }
    }
    const o = this.muzzle(n, _o), h = player.head;
    // пуля не должна родиться за стеной, к которой враг прижался
    if (!this.level.los(n.x, n.z, o.x, o.z)) o.set(n.x, o.y, n.z);
    const speed = g.speed * fs.shot;
    // упреждение растёт с этажом: на первом стреляют туда, где игрок сейчас
    const lead = (1 - fs.aim) * 1.2 * (dist / speed);
    _t.set(h.x + player.vel.x * lead, h.y - 0.32, h.z + player.vel.z * lead).sub(o).normalize();
    const spread = g.spread * fs.aim;
    for (let i = g.pellets || 1; i > 0; i--) {
      _d.set(_t.x + rnd(-spread, spread), _t.y + rnd(-spread, spread) * 0.7, _t.z + rnd(-spread, spread)).normalize();
      this.shots.fire(o, _d, speed, {
        dmg: g.dmg * fs.dmg, owner: 'npc', kind: g.rocket ? 'rocket' : g.plasma ? 'eplasma' : g.pellets ? 'pellet' : 'bullet', blast: g.radius || 0,
      });
    }
    n.recoil = 1;
    if (this.time - this.shotAt > 0.045) {
      this.shotAt = this.time;
      this.sfx.eshot(g.rocket ? 'rocket' : g.plasma ? 'plasma' : g.pellets ? 'shotgun' : 'gun', dist);
    }
    n.burst--;
    n.cd = n.burst > 0 ? g.gap : g.rest * rnd(0.7, 1.3);
  }

  lob(n, tx, tz, dist) {
    const nd = n.spec.nade, o = this.muzzle(n, _o);
    o.y = 1.7 * n.rig.scale;
    // бросок под 40°: скорость по дальности, цель — у ног
    const v = Math.sqrt((9.8 * Math.max(2, dist - 0.8)) / Math.sin(2 * 0.7)) * rnd(0.92, 1.06);
    const dx = (tx - n.x) / dist, dz = (tz - n.z) / dist;
    _t.set(dx * v * Math.cos(0.7), v * Math.sin(0.7) * 0.86, dz * v * Math.cos(0.7));
    this.shots.nade(o, _t, { dmg: nd.dmg * this.fs.dmg, radius: nd.radius, fuse: nd.fuse, owner: 'npc' });
    n.swing = 0.4;
    n.swingNade = true;
    this.sfx.throw(dist);
  }

  // Снайпер: phase 1 — луч ведёт игрока, 2 — замер, потом выстрел по лучу.
  snipe(n, dt, player, dist) {
    const sp = n.spec.snipe, h = player.head, s = n.rig.scale;
    if (!n.phase) {
      if (n.cd > 0) return;
      n.phase = 1;
      n.pt = sp.aim * this.fs.react;
      n.bx = h.x; n.by = h.y - 0.25; n.bz = h.z;
    }
    if (n.phase === 1) {
      // луч догоняет цель: на бегу игрок чуть впереди него
      const k = Math.min(1, dt * 6);
      n.bx += (h.x - n.bx) * k; n.by += (h.y - 0.25 - n.by) * k; n.bz += (h.z - n.bz) * k;
      if ((n.pt -= dt) <= 0) {
        n.phase = 2;
        n.pt = sp.lock;
        this.sfx.lock(dist);
      }
      return;
    }
    if ((n.pt -= dt) > 0) return;
    n.phase = 0;
    n.cd = sp.rest * rnd(0.8, 1.2);
    n.recoil = 1;
    const o = _o.set(n.x, n.rig.headY * s, n.z);
    _d.set(n.bx - o.x, n.by - o.y, n.bz - o.z).normalize();
    const t = this.level.ray(o, _d, 90);
    _e.copy(o).addScaledVector(_d, t);
    this.shots.beam(o, _e, 0xff4030, 0.05, 0.3);
    this.sfx.eshot('sniper', dist);
    // попал, если голова или грудь игрока в четверти метра от линии выстрела — и не за углом: от снайпера
    // до этой точки ничего не стоит (луч, прошедший вплотную к углу, спрятавшегося не задевает)
    _a.x = h.x; _a.y = h.y - 0.7; _a.z = h.z;
    if (player.alive && ((distToSegSq(h, o, _e) < 0.075 && !this.shots.covered(o, h.x, h.y, h.z))
      || (distToSegSq(_a, o, _e) < 0.075 && !this.shots.covered(o, _a.x, _a.y, _a.z)))) {
      this.hitPlayer(sp.dmg * this.fs.dmg, n.x, n.z, 'sniper');
    }
  }

  // ------------------------------------------------------------------ отрисовка

  draw(lit, glow, head) {
    const level = this.level;
    let drawn = 0;
    for (const n of this.list) {
      const dx = n.x - head.x, dz = n.z - head.z, d = Math.hypot(dx, dz) || 1;
      if (d > 70) continue;
      const ox = (-dz / d) * 0.42, oz = (dx / d) * 0.42;
      if (!level.los(head.x, head.z, n.x, n.z) && !level.los(head.x, head.z, n.x + ox, n.z + oz) && !level.los(head.x, head.z, n.x - ox, n.z - oz)) continue;
      drawn++;
      n.k = 0.55 + level.lumAt(n.x, n.z) * 0.6;
      if (n.rig.kind === 'dog') drawDog(lit, glow, n.rig, n);
      else drawHuman(lit, glow, n.rig, n);
      if (n.phase) {
        // луч прицела снайпера: тонкий, пока ведёт, толстый и яркий, когда замер
        const s = n.rig.scale;
        _o.set(n.x, n.rig.headY * s, n.z);
        _t.set(n.bx - _o.x, n.by - _o.y, n.bz - _o.z);
        const len = _t.length();
        _t.divideScalar(len);
        const t = Math.min(level.ray(_o, _t, 90), n.phase === 2 ? 90 : len + 3);
        _m.compose(_e.copy(_o).addScaledVector(_t, t / 2), _q.setFromUnitVectors(ZAXIS, _t), _s);
        const w = n.phase === 2 ? 0.035 : 0.012;
        glow.box(_m.elements, 0, 0, 0, w, w, t, 0xff2a2a, n.phase === 2 ? 1 : 0.6);
      }
    }
    this.drawn = drawn;
  }
}
