import * as THREE from 'three';
import { CFG } from './config.js';
import { glow } from '../../engine/js/scenery.js';
import { part, merge } from '../../engine/js/util.js';
import { segSphere } from '../../engine/js/hit.js';

const POOL = 48;
const HIT_R = 0.3; // «мишень» для стрелы — чуть больше самой мины, иначе в неё не попасть

// Мины, которые сбрасывают летуны: падают на землю, через mineArm секунд взводятся и ждут.
// Сами ничего не решают — взрывает их игра:
//   onFuse(mine) — у мины догорел запал (её задело чужим взрывом)
// Игра же проверяет, наступил ли игрок (live) и попала ли стрела (segment).
export class Mines {
  constructor(scene, { fx }) {
    this.fx = fx;
    this.onFuse = null;
    this.time = 0;

    const parts = [
      part(new THREE.CylinderGeometry(0.2, 0.23, 0.07, 12), { y: 0.035, color: 0x33382c }),
      part(new THREE.CylinderGeometry(0.09, 0.12, 0.04, 10), { y: 0.085, color: 0x1f221b }),
    ];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      parts.push(part(new THREE.ConeGeometry(0.028, 0.07, 5), { x: Math.cos(a) * 0.17, y: 0.095, z: Math.sin(a) * 0.17, color: 0x6b7078 }));
    }
    const geo = merge(parts);
    for (const p of parts) p.dispose();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const lampGeo = new THREE.SphereGeometry(0.04, 8, 6);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false });

    this.pool = [];
    for (let i = 0; i < POOL; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.y = 0.12;
      const halo = glow(0xff3a1a, 0.55, 0, 0.14, 0, 0.8); // мигающий огонёк — чтобы мину было видно издалека
      mesh.add(lamp, halo);
      mesh.visible = false;
      scene.add(mesh);
      this.pool.push({ isMine: true, uid: 0, mesh, halo, live: false, x: 0, y: 0, z: 0, vy: 0, landed: false, armT: 0, fuse: 0, phase: 0 });
    }
    this.live = []; // мины на карте (и ещё падающие)
  }

  // Сбросить мину из точки (x, y, z). Возвращает её или null, если пул кончился.
  drop(x, y, z) {
    const m = this.pool.find((v) => !v.live);
    if (!m) return null;
    m.live = true;
    m.uid = 0;   // номер в сетевой игре — его ставит игра
    m.x = x; m.y = y; m.z = z;
    m.vy = 0;
    m.landed = false;
    m.armT = CFG.mineArm;
    m.fuse = 0;
    m.phase = Math.random();
    m.mesh.position.set(x, y, z);
    m.mesh.rotation.set(0, Math.random() * 6.28, 0);
    m.mesh.visible = true;
    m.halo.material.opacity = 0.1;
    this.live.push(m);
    return m;
  }

  remove(m) {
    if (!m.live) return;
    m.live = false;
    m.mesh.visible = false;
    this.live.splice(this.live.indexOf(m), 1);
  }

  clear() {
    for (const m of this.live) {
      m.live = false;
      m.mesh.visible = false;
    }
    this.live.length = 0;
  }

  armed(m) { return m.landed && m.armT <= 0; }

  // Есть ли мина ближе r к точке.
  near(x, z, r) {
    return this.live.some((m) => Math.hypot(m.x - x, m.z - z) < r);
  }

  // Ближайшая мина на отрезке a→b: { t, mine } или null.
  segment(a, b) {
    let best = Infinity, mine = null;
    for (const m of this.live) {
      const t = segSphere(a, b, m.x, m.y + 0.08, m.z, HIT_R);
      if (t < best) { best = t; mine = m; }
    }
    return mine ? { t: best, mine } : null;
  }

  // Взрыв рядом: мины в радиусе r рванут следом, с небольшой задержкой (цепочкой).
  ignite(point, r) {
    for (const m of this.live) {
      if (m.fuse <= 0 && Math.hypot(m.x - point.x, m.y - point.y, m.z - point.z) < r) m.fuse = 0.12 + Math.random() * 0.12;
    }
  }

  update(dt) {
    this.time += dt;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const m = this.live[i];
      if (!m.landed) {
        m.vy -= CFG.gravity * dt;
        m.y += m.vy * dt;
        m.mesh.rotation.x += dt * 5;
        if (m.y <= 0.02) {
          m.y = 0.02;
          m.landed = true;
          m.mesh.rotation.x = 0;
          this.fx.burst(m.mesh.position.set(m.x, m.y, m.z), 0xc9b183, 6, 1.5, 0.5);
        }
        m.mesh.position.y = m.y;
      } else if (m.armT > 0) {
        m.armT -= dt;
      }
      // взведённая мигает, невзведённая едва тлеет
      const blink = (this.time * 1.4 + m.phase) % 1 < 0.22;
      m.halo.material.opacity = this.armed(m) ? (blink ? 0.95 : 0.12) : 0.1;
      if (m.fuse > 0) {
        m.fuse -= dt;
        if (m.fuse <= 0) this.onFuse?.(m);
      }
    }
  }
}
