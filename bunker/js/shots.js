import * as THREE from 'three';
import { segSphere, segCylinderY, distToSegSq } from '../../engine/js/hit.js';
import { rgbOf } from '../../engine/js/batch.js';
import { clamp } from '../../engine/js/util.js';

// Всё, что летит: пули врагов (медленные, от них можно уйти), заряды плазмы, ракеты, гранаты по дуге,
// а ещё взрывы и короткие лучи (рельса, выстрел снайпера). Пули игрока из обычного оружия долетают
// мгновенно и сюда не попадают — см. arsenal.js.
//
// Пуля — отрезок, который за кадр проходит speed·dt: сначала луч по этажу (стены, двери, ящики, бочки),
// потом на оставшемся отрезке ищется цель — игрок (у пуль врагов) или враг (у зарядов игрока).

const GRAVITY = 9.8;
const Z = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _d = new THREE.Vector3();
const _eu = new THREE.Euler();
const _end = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _zero = new THREE.Vector3();

// виды пуль: размеры коробки (толщина, длина) и цвет
const LOOKS = {
  bullet: { w: 0.035, len: 0.55, color: 0xffc050 },
  pellet: { w: 0.03, len: 0.3, color: 0xffe0a0 },
  plasma: { w: 0.09, len: 0.34, color: 0x40e8ff },
  eplasma: { w: 0.1, len: 0.3, color: 0x7dff5a },
  rocket: { w: 0.1, len: 0.42, color: 0xff7a20 },
};

export class Shots {
  constructor({ scene, level, fx, sfx }) {
    this.level = level;
    this.fx = fx;
    this.sfx = sfx;
    this.npcs = null;          // задаёт игра
    this.player = null;        // { head: Vector3, alive }
    this.hitPlayer = null;     // (dmg, x, z, kind)
    this.bullets = [];
    this.pool = [];
    this.nades = [];
    this.beams = [];
    this.pending = [];         // отложенные взрывы (цепочка бочек)
    // вспышки взрывов: шар, который быстро растёт и гаснет
    this.blasts = [];
    const geo = new THREE.SphereGeometry(1, 14, 10);
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: 0xffb040, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
      }));
      m.visible = false;
      scene.add(m);
      this.blasts.push({ m, life: 0, r: 1 });
    }
    this.blastI = 0;
  }

  // Образцы материалов для app.warmup().
  samples() {
    return [new THREE.Mesh(this.blasts[0].m.geometry, this.blasts[0].m.material)];
  }

  clear() {
    this.pool.push(...this.bullets);
    this.bullets.length = 0;
    this.nades.length = 0;
    this.beams.length = 0;
    this.pending.length = 0;
    for (const b of this.blasts) {
      b.life = 0;
      b.m.visible = false;
    }
  }

  // Пуля из точки o по единичному направлению d. opts: dmg, owner ('npc' | 'player'), kind (LOOKS), blast — радиус взрыва.
  fire(o, d, speed, opts) {
    const b = this.pool.pop() || { e: new Float32Array(16), p: new THREE.Vector3(), d: new THREE.Vector3(), o: new THREE.Vector3() };
    b.p.copy(o);
    b.o.copy(o);   // откуда выпущена: по этой точке проверяется, не за углом ли игрок
    b.d.copy(d);
    b.speed = speed;
    b.life = 5;
    b.dmg = opts.dmg;
    b.owner = opts.owner;
    b.kind = opts.kind || 'bullet';
    b.blast = opts.blast || 0;
    b.near = false;
    _m.compose(_zero, _q.setFromUnitVectors(Z, d), _s);
    b.e.set(_m.elements);
    this.bullets.push(b);
    return b;
  }

  // Граната: скорость v, взрыв через fuse секунд или при первом касании (impact).
  nade(o, v, opts) {
    this.nades.push({
      p: new THREE.Vector3().copy(o), v: new THREE.Vector3().copy(v), fuse: opts.fuse ?? 2.5, impact: !!opts.impact,
      dmg: opts.dmg, radius: opts.radius, owner: opts.owner, spin: Math.random() * 6,
    });
  }

  // Короткий луч от a до b (рельса, выстрел снайпера).
  beam(a, b, color, width = 0.04, life = 0.22) {
    const len = a.distanceTo(b);
    if (len < 1e-3) return;
    _d.copy(b).sub(a).divideScalar(len);
    _m.compose(_v.copy(a).addScaledVector(_d, len / 2), _q.setFromUnitVectors(Z, _d), _s);
    this.beams.push({ e: Float32Array.from(_m.elements), len, color, width, life, max: life });
  }

  explode(x, y, z, radius, dmg, owner, delay = 0) {
    if (delay > 0) {
      this.pending.push({ x, y, z, radius, dmg, owner, t: delay });
      return;
    }
    const { fx, level, player } = this;
    _v.set(x, Math.max(0.2, y), z);
    fx.burst(_v, 0xffa030, 26, 9, 1.6);
    fx.burst(_v, 0xffe9a0, 14, 5, 1.1);
    fx.burst(_v, 0x3a3632, 14, 6, 1.4);
    const bl = this.blasts[this.blastI];
    this.blastI = (this.blastI + 1) % this.blasts.length;
    bl.m.position.copy(_v);
    bl.m.visible = true;
    bl.life = 0.32;
    bl.r = radius * 0.62;
    const pd = player ? Math.hypot(player.head.x - x, player.head.z - z) : 99;
    this.sfx.boom(pd);
    this.npcs?.blast(x, y, z, radius, dmg, owner);
    if (player?.alive) {
      const d = Math.hypot(player.head.x - x, player.head.y - 0.7 - y, player.head.z - z);
      if (d < radius && level.los(x, z, player.head.x, player.head.z)) {
        this.hitPlayer(dmg * Math.max(0.15, 1 - d / radius) * (owner === 'player' ? 0.45 : 1), x, z, 'blast');
      }
    }
    // бочки рядом взрываются следом, с небольшой задержкой
    for (const b of level.barrels) {
      if (b.alive && Math.hypot(b.x - x, b.z - z) < radius * 0.85) level.popBarrel(b);
    }
  }

  // Закрыта ли точка (x, y, z) от o стеной, рамой или створкой двери, обстановкой: укрытие от пуль.
  covered(o, x, y, z) {
    _d.set(x - o.x, y - o.y, z - o.z);
    const len = _d.length();
    return len > 0.05 && this.level.ray(o, _d.divideScalar(len), len) < len - 0.02;
  }

  update(dt) {
    const { level, player, npcs, fx } = this;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if ((p.t -= dt) > 0) continue;
      this.pending.splice(i, 1);
      this.explode(p.x, p.y, p.z, p.radius, p.dmg, p.owner);
    }

    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i], step = b.speed * dt;
      let t = level.ray(b.p, b.d, step), dead = t < step, world = dead, kind = level.hit.kind, barrel = level.hit.barrel;
      _end.copy(b.p).addScaledVector(b.d, t);
      if (b.owner === 'npc' || b.owner === 'barrel') {
        if (player?.alive) {
          const h = player.head;
          const f = Math.min(segSphere(b.p, _end, h.x, h.y, h.z, 0.14), segCylinderY(b.p, _end, h.x, h.z, 0.1, h.y - 0.12, 0.23));
          // Тело игрока шире его глаз: из-за угла оно выступает, когда сам он стрелка ещё не видит. Такая пуля
          // не в счёт: попадание засчитывается, только если от места выстрела до оси тела ничего не стоит.
          if (f <= 1 && this.covered(b.o, h.x, clamp(b.p.y + b.d.y * t * f, 0.1, h.y), h.z)) {
            if (!b.near) {
              b.near = true;
              this.sfx.whizz();
            }
          } else if (f <= 1) {
            _end.copy(b.p).addScaledVector(b.d, t * f);
            dead = true;
            world = false;
            if (b.blast) this.explode(_end.x, _end.y, _end.z, b.blast, b.dmg, b.owner);
            else this.hitPlayer(b.dmg, b.p.x - b.d.x * 3, b.p.z - b.d.z * 3, b.kind);
          } else if (!b.near && distToSegSq(h, b.p, _end) < 0.5) {
            b.near = true;
            this.sfx.whizz();
          }
        }
      } else if (npcs) {
        const hit = npcs.hitRay(b.p, b.d, t);
        if (hit) {
          _end.copy(b.p).addScaledVector(b.d, hit.t);
          dead = true;
          world = false;
          if (b.blast) this.explode(_end.x, _end.y, _end.z, b.blast, b.dmg, b.owner);
          else npcs.damage(hit.npc, b.dmg, b.d, hit.head, _end);
        }
      }
      if (world) {
        if (barrel) level.popBarrel(barrel);
        if (b.blast) this.explode(_end.x - b.d.x * 0.1, _end.y, _end.z - b.d.z * 0.1, b.blast, b.dmg, b.owner);
        else fx.burst(_end, kind === 'door' || kind === 'prop' ? 0xc9a060 : 0x9a9a92, 4, 2.2, 0.5);
      }
      b.p.copy(_end);
      if (dead || (b.life -= dt) <= 0) {
        this.bullets[i] = this.bullets[this.bullets.length - 1];
        this.bullets.pop();
        this.pool.push(b);
      }
    }

    for (let i = this.nades.length - 1; i >= 0; i--) {
      const g = this.nades[i];
      g.v.y -= GRAVITY * dt;
      g.spin += dt * 9;
      const speed = g.v.length(), step = speed * dt;
      let boom = (g.fuse -= dt) <= 0;
      if (!boom && step > 1e-5) {
        _d.copy(g.v).divideScalar(speed);
        let t = level.ray(g.p, _d, step + 0.06);
        const h = level.hit;
        // граната игрока взрывается и от попадания во врага
        if (g.impact && g.owner === 'player' && npcs) {
          const hit = npcs.hitRay(g.p, _d, Math.min(t, step));
          if (hit) { t = hit.t; boom = true; }
        }
        if (t < step + 0.06 && !boom) {
          if (h.barrel) level.popBarrel(h.barrel);
          if (g.impact) boom = true;
          else {
            // отскок: от пола и потолка — по вертикали, от стены — по её нормали, от остального — назад
            g.p.addScaledVector(_d, Math.max(0, t - 0.06));
            if (h.ny) { g.v.y *= -0.42; g.v.x *= 0.7; g.v.z *= 0.7; } else if (h.nx) g.v.x *= -0.45; else if (h.nz) g.v.z *= -0.45; else { g.v.x *= -0.4; g.v.z *= -0.4; }
            if (g.p.y < 0.07) g.p.y = 0.07;
            if (Math.abs(g.v.y) > 1.2 || g.v.lengthSq() > 4) this.sfx.clink(Math.hypot(player.head.x - g.p.x, player.head.z - g.p.z));
            if (h.ny && Math.abs(g.v.y) < 0.6) g.v.y = 0;
          }
        } else if (!boom) {
          g.p.addScaledVector(_d, step);
        } else {
          g.p.addScaledVector(_d, Math.max(0, t - 0.05));
        }
      }
      if (boom) {
        this.nades.splice(i, 1);
        this.explode(g.p.x, g.p.y, g.p.z, g.radius, g.dmg, g.owner);
      }
    }

    for (let i = this.beams.length - 1; i >= 0; i--) if ((this.beams[i].life -= dt) <= 0) this.beams.splice(i, 1);
    for (const b of this.blasts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      const k = 1 - Math.max(0, b.life) / 0.32;
      b.m.scale.setScalar(b.r * (0.25 + k * 0.75));
      b.m.material.opacity = (1 - k) * 0.85;
      if (b.life <= 0) b.m.visible = false;
    }
  }

  draw(lit, glow) {
    for (const b of this.bullets) {
      const L = LOOKS[b.kind] || LOOKS.bullet, e = b.e, c = rgbOf(L.color);
      e[12] = b.p.x; e[13] = b.p.y; e[14] = b.p.z;
      glow.put(e, 0, 0, -L.len / 2, L.w, L.w, L.len, c[0], c[1], c[2]);
      if (b.kind === 'rocket') lit.box(e, 0, 0, 0.1, 0.12, 0.12, 0.3, 0x4a4f48);
    }
    for (const g of this.nades) {
      _m.makeRotationFromEuler(_eu.set(g.spin, g.spin * 0.7, 0));
      _m.elements[12] = g.p.x; _m.elements[13] = g.p.y; _m.elements[14] = g.p.z;
      lit.box(_m.elements, 0, 0, 0, 0.11, 0.13, 0.11, 0x35402a);
      // огонёк мигает тем чаще, чем ближе взрыв
      if (g.impact || Math.sin(g.fuse * (g.fuse < 0.8 ? 40 : 14)) > 0) glow.box(_m.elements, 0, 0.08, 0, 0.04, 0.04, 0.04, 0xff3020);
    }
    for (const b of this.beams) {
      const k = b.life / b.max, w = b.width * (0.3 + k * 0.7);
      glow.box(b.e, 0, 0, 0, w, w, b.len, b.color, k);
    }
  }
}
