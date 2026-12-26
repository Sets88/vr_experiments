import * as THREE from 'three';
import { tp, td } from './mat.js';

// Кровь: капли, пятна на земле и раны, из которых она бьёт.
//
// Капля летит по дуге и, упав, оставляет пятно. Рана — срез на куске тела: несколько секунд из неё толчками
// (как бьётся сердце) вылетают капли по нормали среза; рана привязана к куску и движется вместе с ним — с
// живым врагом, с падающим телом, с отлетевшей рукой.

const N_DROPS = 520, N_SPLATS = 360, SPLAT_LIFE = 38;
const _m = new THREE.Matrix4(), _p = [0, 0, 0], _n = [0, 0, 0];
const rand = (a, b) => a + Math.random() * (b - a);

export class Blood {
  constructor(scene) {
    this.d = new Float32Array(N_DROPS * 8);      // x, y, z, vx, vy, vz, жизнь, размер
    this.cursor = 0;
    this.live = 0;
    this.drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0xa30d0d, emissive: 0x2c0303 }), N_DROPS);
    this.splats = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x4f0707, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), N_SPLATS);
    for (const m of [this.drops, this.splats]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.visible = false; scene.add(m); }
    this.splats.renderOrder = 3;
    this.s = [];                // пятна: { x, z, rx, rz, a, t }
    this.wounds = [];           // { body, p, n, t, life, rate, speed, acc }
  }

  clear() { this.d.fill(0); this.live = 0; this.s.length = 0; this.wounds.length = 0; this.drops.count = 0; this.splats.count = 0; this.drops.visible = this.splats.visible = false; }

  drop(x, y, z, vx, vy, vz, size) {
    const d = this.d, o = this.cursor * 8;
    this.cursor = (this.cursor + 1) % N_DROPS;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = vx; d[o + 4] = vy; d[o + 5] = vz; d[o + 6] = 2.2; d[o + 7] = size;
  }

  // Брызги из точки в сторону (dx, dy, dz): n капель, speed — м/с, spread — разброс (0 — строго туда).
  burst(x, y, z, dx, dy, dz, n, speed, spread = 0.6, size = 1) {
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = Math.sqrt(1 - u * u), v = speed * rand(0.25, 1);
      let vx = dx + r * Math.cos(a) * spread, vy = dy + u * spread, vz = dz + r * Math.sin(a) * spread;
      const k = v / (Math.hypot(vx, vy, vz) || 1);
      vx *= k; vy *= k; vz *= k;
      this.drop(x + vx * 0.012, y + vy * 0.012, z + vz * 0.012, vx, vy + speed * 0.12, vz, size * rand(0.5, 1.25) * 0.012);
    }
  }

  // Рана на куске body: точка p и нормаль n — в осях его кости. life — сколько секунд бьёт, rate — капель в
  // секунду в начале, speed — м/с.
  wound(body, p, n, life, rate, speed) {
    if (this.wounds.length >= 28) this.wounds.shift();
    this.wounds.push({ body, p: [p[0], p[1], p[2]], n: [n[0], n[1], n[2]], t: 0, life, rate, speed, acc: Math.random() });
  }

  update(dt) {
    // раны
    for (let i = this.wounds.length - 1; i >= 0; i--) {
      const w = this.wounds[i], b = w.body;
      w.t += dt;
      if (w.t >= w.life || b.gone || (b.doll && b.doll.sink > 0)) { this.wounds.splice(i, 1); continue; }
      const k = 1 - w.t / w.life, beat = 0.3 + 0.7 * Math.max(0, Math.sin(w.t * 9.5)) ** 2;
      w.acc += w.rate * k * beat * dt;
      if (w.acc < 1) continue;
      tp(_p, b.M, w.p[0], w.p[1], w.p[2]); td(_n, b.M, w.n[0], w.n[1], w.n[2]);
      const bv = b.doll ? b.v : b.pv || null, sp = w.speed * (0.35 + 0.65 * k) * beat;
      while (w.acc >= 1) {
        w.acc -= 1;
        const v = sp * rand(0.6, 1.1);
        this.drop(_p[0], _p[1], _p[2], _n[0] * v + rand(-0.35, 0.35) + (bv ? bv[0] : 0), _n[1] * v + rand(-0.2, 0.5) + (bv ? bv[1] * 0.5 : 0), _n[2] * v + rand(-0.35, 0.35) + (bv ? bv[2] : 0), rand(0.007, 0.014));
      }
    }
    // капли
    const d = this.d, dm = this.drops.instanceMatrix.array;
    let n = 0;
    for (let i = 0; i < N_DROPS; i++) {
      const o = i * 8;
      if (d[o + 6] <= 0) continue;
      d[o + 6] -= dt;
      d[o + 4] -= 9.8 * dt;
      d[o] += d[o + 3] * dt; d[o + 1] += d[o + 4] * dt; d[o + 2] += d[o + 5] * dt;
      if (d[o + 1] <= 0.015 && !(this.pitAt && this.pitAt(d[o + 2]))) {      // над провалом капля летит дальше вниз
        // упала: пятно тем больше, чем крупнее капля; летевшая вбок — вытянуто по ходу
        const sz = d[o + 7], hv = Math.hypot(d[o + 3], d[o + 5]), r = sz * rand(2.2, 4.6);
        this.splat(d[o], d[o + 2], r * (1 + Math.min(1.6, hv * 0.22)), r, Math.atan2(d[o + 5], d[o + 3]));
        d[o + 6] = 0;
        continue;
      }
      if (d[o + 6] <= 0) continue;
      // вытянута вдоль полёта
      const vx = d[o + 3], vy = d[o + 4], vz = d[o + 5], v = Math.hypot(vx, vy, vz) || 1, s = d[o + 7], st = s * (1 + Math.min(2.5, v * 0.16));
      const zx = vx / v, zy = vy / v, zz = vz / v;
      let xx, xy, xz;
      if (Math.abs(zy) < 0.95) { xx = zz; xy = 0; xz = -zx; } else { xx = 1; xy = 0; xz = 0; }
      const xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx, q = n * 16;
      dm[q] = xx * s; dm[q + 1] = xy * s; dm[q + 2] = xz * s; dm[q + 3] = 0;
      dm[q + 4] = yx * s; dm[q + 5] = yy * s; dm[q + 6] = yz * s; dm[q + 7] = 0;
      dm[q + 8] = zx * st; dm[q + 9] = zy * st; dm[q + 10] = zz * st; dm[q + 11] = 0;
      dm[q + 12] = d[o]; dm[q + 13] = d[o + 1]; dm[q + 14] = d[o + 2]; dm[q + 15] = 1;
      n++;
    }
    this.drops.count = n;
    this.drops.visible = n > 0;
    if (n) this.drops.instanceMatrix.needsUpdate = true;
    // пятна: быстро расплываются, под конец высыхают
    const S = this.s, sm = this.splats.instanceMatrix.array;
    let k = 0;
    for (let i = S.length - 1; i >= 0; i--) {
      const s = S[i];
      s.t += dt;
      if (s.t >= SPLAT_LIFE) { S.splice(i, 1); continue; }
      const g = Math.min(1, 0.35 + s.t * 5) * Math.min(1, (SPLAT_LIFE - s.t) / 3), c = Math.cos(s.a) * g, sn = Math.sin(s.a) * g, q = k * 16;
      sm[q] = c * s.rx; sm[q + 1] = 0; sm[q + 2] = sn * s.rx; sm[q + 3] = 0;
      sm[q + 4] = 0; sm[q + 5] = 1; sm[q + 6] = 0; sm[q + 7] = 0;
      sm[q + 8] = -sn * s.rz; sm[q + 9] = 0; sm[q + 10] = c * s.rz; sm[q + 11] = 0;
      sm[q + 12] = s.x; sm[q + 13] = 0.012 + (i % 7) * 0.0006; sm[q + 14] = s.z; sm[q + 15] = 1;
      k++;
    }
    this.splats.count = k;
    this.splats.visible = k > 0;
    if (k) this.splats.instanceMatrix.needsUpdate = true;
  }

  splat(x, z, rx, rz, a) {
    if (this.s.length >= N_SPLATS) this.s.shift();
    this.s.push({ x, z, rx, rz, a, t: 0 });
  }
}
