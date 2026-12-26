import * as THREE from 'three';
import { rgbOf } from '../../engine/js/batch.js';
const _id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// Обломки машин: куски летят от удара, падают, раз-другой подпрыгивают, лежат и съёживаются. Как во Frontier,
// только пол — коробки города.

const G = 9.8, MAX = 170;
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _ax = new THREE.Vector3(), _p = new THREE.Vector3();

export class Debris {
  constructor(game) { this.g = game; this.list = []; }

  // Один кусок: коробки list (вокруг своей середины) отрываются от точки (lx, ly, lz) модели с позой e и летят
  // от её оси наружу и вверх. top — высота модели; big — целый модуль (кувыркается медленнее, лежит дольше).
  piece(e, list, lx, ly, lz, power, k, top, big = false, h = 0.03) {
    const S = Math.hypot(e[0], e[1], e[2]) || 1;
    let ox = lx, oy = ly - top * 0.45, oz = lz;
    const ol = Math.hypot(ox, oy, oz) || 1;
    ox = (ox / ol) * 0.7 + (Math.random() * 2 - 1) * 0.5; oz = (oz / ol) * 0.7 + (Math.random() * 2 - 1) * 0.5; oy = (oy / ol) * 0.4 + 0.5 + Math.random() * 0.6;
    const v = power * (0.45 + Math.random() * 0.55) / S, u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = Math.sqrt(1 - u * u);
    this.list.push({
      list, s: S, k, big, h: Math.max(0.02, h * S),
      x: e[0] * lx + e[4] * ly + e[8] * lz + e[12], y: e[1] * lx + e[5] * ly + e[9] * lz + e[13], z: e[2] * lx + e[6] * ly + e[10] * lz + e[14],
      vx: (e[0] * ox + e[8] * oz) * v, vy: oy * v * S, vz: (e[2] * ox + e[10] * oz) * v,
      yaw: Math.atan2(e[8], e[10]), ax: r * Math.cos(a), ay: u, az: r * Math.sin(a), ang: 0, w: (big ? 2 + Math.random() * 4 : 4 + Math.random() * 10) * (Math.random() < 0.5 ? -1 : 1),
      t: 0, life: (big ? 7 : 4.5) + Math.random() * 3, rest: false, hits: 0,
    });
    if (this.list.length > MAX) this.list.splice(0, this.list.length - MAX);
  }

  // Модель рассыпается на коробки: не больше max кусков (остальные пропускаются через один-два).
  // Доски, щепки или осколки из точки мира: разобранная мебель, сломанный щит, разбитая бутылка.
  // n штук цвета hex; len — длина самых больших, power — как сильно разлетаются, k — свет в этом месте.
  chips(x, y, z, n, hex, len = 0.45, power = 2.6, k = 1) {
    const c = rgbOf(hex);
    _id[12] = x; _id[13] = y; _id[14] = z;
    for (let i = 0; i < n; i++) {
      const l = len * (0.35 + Math.random() * 0.65), q = 0.75 + Math.random() * 0.4;
      const one = new Float32Array([0, 0, 0, l, Math.max(0.006, len * 0.045), Math.max(0.012, Math.min(0.11, l * 0.3)), c[0] * q, c[1] * q, c[2] * q]);
      this.piece(_id, one, (Math.random() - 0.5) * len, Math.random() * len * 0.6, (Math.random() - 0.5) * len, power, k, 0.3, false, 0.012);
    }
  }

  scatter(e, list, power, max, k, top) {
    const n = list.length / 9, every = Math.max(1, Math.ceil(n / max));
    for (let i = Math.floor(Math.random() * every); i < n; i += every) {
      const j = i * 9, one = list.slice(j, j + 9);
      one[0] = one[1] = one[2] = 0;
      this.piece(e, one, list[j], list[j + 1], list[j + 2], power, k, top, false, Math.min(list[j + 3], list[j + 4], list[j + 5]) * 0.5);
    }
  }

  step(dt) {
    const g = this.g, s = g.city.solids, D = this.list;
    for (let i = D.length - 1; i >= 0; i--) {
      const p = D[i];
      if ((p.t += dt) > p.life) { D.splice(i, 1); continue; }
      if (p.rest) continue;
      p.vy -= G * dt;
      const sp = Math.hypot(p.vx, p.vz);
      if (sp > 0.3 && s.ray(p.x, p.y, p.z, p.vx / sp, 0, p.vz / sp, sp * dt + 0.05) < sp * dt + 0.05) { p.vx *= -0.3; p.vz *= -0.3; }
      else { p.x += p.vx * dt; p.z += p.vz * dt; }
      p.y += p.vy * dt;
      p.ang += p.w * dt;
      if (p.vy < 0) {
        const gy = s.ground(p.x, p.y, p.z, 0.05);
        if (p.y - p.h <= gy) {
          p.y = gy + p.h;
          if (p.vy > -2.2) { p.rest = true; continue; }
          p.vy *= -0.32; p.vx *= 0.55; p.vz *= 0.55; p.w *= 0.5;
          if (!p.hits++) { if (p.big) { _p.set(p.x, p.y, p.z); g.fx.burst(_p, 0xffc050, 4, 3, 0.35); } g.sfx.clink(); }
        }
      }
    }
  }

  draw(lit, light) {
    for (const p of this.list) {
      const left = p.life - p.t, sc = p.s * (left < 0.5 ? left / 0.5 : 1);
      _m.makeRotationY(p.yaw).multiply(_r.makeRotationAxis(_ax.set(p.ax, p.ay, p.az), p.ang)).scale(_p.set(sc, sc, sc)).setPosition(p.x, p.y, p.z);
      lit.boxes(_m.elements, p.list, p.k * light(p.x, p.y + 0.1, p.z));
    }
  }
}
