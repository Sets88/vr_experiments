import * as THREE from 'three';
import { CFG } from './config.js';
import { glow } from '../../engine/js/scenery.js';

const RADIUS = 0.09;

// Гранаты: летят по крутой дуге, взрываются при первом касании земли, стены или игрока.
// Урон по площади и снесённые стены считает игра: onExplode(point, owner, radius).
// Взрывные стрелы игрока рвутся так же: blast(point, 'player', radius).
// Гранату может бросить и игрок (навык): её хозяин — 'player' или другой игрок.
//   hitPlayer(a, b, g) → доля отрезка до того, в кого граната g может врезаться, или Infinity
//   onSpawn(g)         — граната брошена
//   onBurst(g, point)  — граната во что-то врезалась. Если задано, взрывает её тот, кто это слушает
//                        (в сетевой игре — только хост: у гостей граната просто гаснет и ждёт его слова)
export class Grenades {
  constructor(scene, world, { fx, sfx, arrows }) {
    this.scene = scene;
    this.world = world;
    this.fx = fx;
    this.sfx = sfx;
    this.arrows = arrows; // громкость по расстоянию до игрока
    this.onExplode = null;
    this.hitPlayer = null;
    this.onSpawn = null;
    this.onBurst = null;
    this.slow = 1;   // множитель времени для гранат врагов (навык «замедление времени»)

    const geo = new THREE.IcosahedronGeometry(RADIUS, 1);
    const mat = new THREE.MeshLambertMaterial({ color: 0x2f3a22, flatShading: true });
    this.pool = [];
    for (let i = 0; i < 12; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      const spark = glow(0xff5a2a, 0.5, 0, RADIUS, 0, 0.9); // тлеющий запал — чтобы гранату было видно в полёте
      mesh.add(spark);
      mesh.visible = false;
      scene.add(mesh);
      this.pool.push({ mesh, spark, live: false, uid: 0, age: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3() });
    }

    // вспышка взрыва: шар, раздувающийся до радиуса поражения
    const blastGeo = new THREE.SphereGeometry(1, 20, 12);
    this.blasts = [];
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(blastGeo, new THREE.MeshBasicMaterial({
        color: 0xffb040, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
      }));
      mesh.visible = false;
      scene.add(mesh);
      this.blasts.push({ mesh, t: 0, r: CFG.grenadeRadius });
    }
    this.blastI = 0;
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
  }

  get flying() {
    let n = 0;
    for (const g of this.pool) if (g.live) n++;
    return n;
  }

  spawn(pos, vel, owner = null) {
    const g = this.pool.find((x) => !x.live) || this.pool[0];
    g.live = true;
    g.owner = owner;
    g.age = 0;
    g.pos.copy(pos);
    g.vel.copy(vel);
    g.mesh.position.copy(pos);
    g.mesh.visible = true;
    g.uid = 0;
    this.onSpawn?.(g);
    return g;
  }

  // Убрать гранату без взрыва.
  remove(g) {
    g.live = false;
    g.mesh.visible = false;
  }

  clear() {
    for (const g of this.pool) {
      g.live = false;
      g.mesh.visible = false;
    }
    for (const b of this.blasts) {
      b.t = 0;
      b.mesh.visible = false;
    }
  }

  _explode(g, point) {
    this.remove(g);
    if (this.onBurst) this.onBurst(g, point);
    else this.blast(point, g.owner);
  }

  // Взрыв в точке: вспышка, грохот и onExplode. owner — кто виноват: NPC или 'player' (взрывная стрела).
  // dmg — урон врагам, если он не такой, как у взрывной стрелы (граната игрока); просто передаётся дальше.
  blast(point, owner = null, radius = CFG.grenadeRadius, dmg = null) {
    point.y = Math.max(point.y, 0.15);
    this.fx.burst(point, 0xffa030, 36, 9, 1.5);
    this.fx.burst(point, 0x4a4036, 18, 5, 1.3);
    const b = this.blasts[this.blastI];
    this.blastI = (this.blastI + 1) % this.blasts.length;
    b.t = 0.3;
    b.r = radius;
    b.mesh.position.copy(point);
    b.mesh.visible = true;
    this.sfx.boom(Math.min(1, this.arrows.volumeAt(point) * 1.6));
    this.onExplode?.(point, owner, radius, dmg);
  }

  update(dt) {
    const A = this._a, B = this._b;
    for (const g of this.pool) {
      if (!g.live) continue;
      const gdt = g.owner === 'player' || g.owner?.isPlayer ? dt : dt * this.slow;
      g.age += gdt;
      const steps = Math.max(1, Math.ceil((g.vel.length() * gdt) / 0.3));
      const h = gdt / steps;
      for (let s = 0; s < steps && g.live; s++) {
        A.copy(g.pos);
        g.vel.y -= CFG.gravity * h;
        B.copy(g.vel).multiplyScalar(h).add(A);
        let t = this.world.segmentHit(A, B);
        if (B.y <= RADIUS && A.y > B.y) t = Math.min(t, Math.max(0, (A.y - RADIUS) / (A.y - B.y)));
        const tp = this.hitPlayer?.(A, B, g) ?? Infinity;
        t = Math.min(t, tp);
        if (t <= 1) {
          B.sub(A).multiplyScalar(Math.max(0, t - 0.02)).add(A); // чуть не доходя до препятствия
          this._explode(g, B);
        } else {
          g.pos.copy(B);
          if (g.age > 8) g.live = false;
        }
      }
      g.mesh.visible = g.live;
      if (g.live) {
        g.mesh.position.copy(g.pos);
        g.mesh.rotation.x += dt * 9;
        g.mesh.rotation.z += dt * 6;
        g.spark.scale.setScalar(0.35 + Math.abs(Math.sin(g.age * 18)) * 0.35);
      }
    }
    for (const b of this.blasts) {
      if (b.t <= 0) continue;
      b.t -= dt;
      const k = 1 - Math.max(0, b.t) / 0.3;
      b.mesh.scale.setScalar(b.r * (0.25 + 0.75 * k));
      b.mesh.material.opacity = 0.55 * (1 - k);
      if (b.t <= 0) b.mesh.visible = false;
    }
  }
}
