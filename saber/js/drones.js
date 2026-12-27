import { CFG } from './config.js';
import { Body, Doll } from './ragdoll.js';
import { box, oval, prism, xf } from '../../engine/js/cut.js';
import { mat, joint } from './mat.js';
import { lin } from './people.js';

// Дроны. Налетают стайкой в несколько штук, кружат над головой игрока — выше, чем достаёт меч, — и по одному
// (на поздних кругах — по двое) пикируют ему в шлем. Перед пике дрон на полсекунды зависает, его глаз ярко
// горит. Пикирующего надо встретить клинком (или уйти с его пути: он доворачивает за головой не мгновенно);
// того, что ещё кружит, достаёт нож или стрела. Под крышу и за стену дрон не пикирует.
//
// Дрон — один кусок (тело из cut.js) с накладками: клинок режет его той же плоскостью, что и всё остальное
// (game.js), и половины падают обломками.

const rand = (a, b) => a + Math.random() * (b - a);
const I = mat(), R = mat();
const _A = { x: 0, y: 0, z: 0 }, _B = { x: 0, y: 0, z: 0 };
const ARM = 0.22;      // винты — в (±ARM, ±ARM)

let MODEL = null;
function model() {
  if (MODEL) return MODEL;
  const hull = lin(0x2c3038), dark = lin(0x16181c), steel = lin(0x8d939e), eye = [3.2, 0.25, 0.12];
  const main = prism(oval(12, 0.15, 0.17, 2.4), [[-0.06, 0.5], [-0.04, 0.9], [0.015, 1], [0.045, 0.82], [0.062, 0.45]], hull);
  const decor = [];
  for (const a of [Math.PI / 4, -Math.PI / 4]) decor.push(xf(box(0, 0.012, 0, 0.66, 0.02, 0.032, dark), joint(mat(), I, 0, 0, 0, 0, a, 0)));      // лучи
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) decor.push(prism(oval(6, 0.024, 0.024), [[0, 0.9], [0.008, 1], [0.05, 1], [0.058, 0.8]], steel, sx * ARM, sz * ARM));      // моторы
  decor.push(box(0, -0.012, -0.166, 0.075, 0.036, 0.022, eye));                                              // глаз
  decor.push(prism(oval(6, 0.02, 0.02), [[-0.15, 0.2], [-0.1, 0.8], [-0.055, 1]], steel, 0, -0.06));         // жало
  decor.push(box(0, 0.07, 0.03, 0.09, 0.016, 0.12, dark));
  return (MODEL = { main, decor });
}

export class Drones {
  constructor(game) {
    this.game = game;
    this.list = [];
  }

  clear() { this.list.length = 0; }

  get count() { return this.list.length; }

  // Стайка из n дронов вылетает из дымки впереди.
  pack(n) {
    const g = this.game, head = g.player.head, D = CFG.drone, m = model();
    const pk = { divers: 0, max: g.level >= 4 ? 2 : 1, cool: 1.2 }, dir = Math.random() < 0.5 ? -1 : 1, a0 = rand(0, 6.28);
    for (let i = 0; i < n; i++) {
      const body = new Body(m.main, m.decor);
      const d = {
        body, pk, x: rand(-7, 7), y: rand(6, 9), z: Math.max(head[2] - CFG.spawnAhead, -CFG.length - 4) + rand(-5, 5), vx: 0, vy: 0, vz: 0,
        state: 'come', t: 0, ang: a0 + (i / n) * Math.PI * 2, dir, r: rand(D.orbit[0], D.orbit[1]), h: rand(D.height[0], D.height[1]), seed: rand(0, 6), yaw: 0, pitch: 0,
      };
      body.drone = d;
      joint(body.M, I, d.x, d.y, d.z, 0, 0, 0);
      this.list.push(d);
    }
  }

  // Отрезок a→b (не дальше доли tmax): дрон, в чей шар он попал первым, или null.
  strike(a, b, tmax) {
    const r2 = CFG.drone.r * CFG.drone.r, ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], l2 = ex * ex + ey * ey + ez * ez || 1;
    let best = null, bt = tmax;
    for (const d of this.list) {
      const rx = d.x - a[0], ry = d.y - a[1], rz = d.z - a[2];
      const t = Math.max(0, Math.min(1, (rx * ex + ry * ey + rz * ez) / l2));
      if (t > bt) continue;
      const qx = rx - ex * t, qy = ry - ey * t, qz = rz - ez * t;
      if (qx * qx + qy * qy + qz * qz > r2) continue;
      best = d; bt = t;
    }
    return best;
  }

  // Дрон сбит: дальше он — обломок, падает со скоростью своей и (vx, vy, vz). Возвращает куклу.
  kill(d, vx = 0, vy = 0, vz = 0, loud = false) {
    const i = this.list.indexOf(d), g = this.game;
    if (i < 0) return null;
    this.list.splice(i, 1);
    if (d.state === 'tell' || d.state === 'dive') d.pk.divers--;
    const b = d.body, doll = new Doll();
    b.drone = null;
    doll.debris = true;
    doll.metal = true;
    b.fromM();
    b.v[0] = d.vx * 0.6 + vx; b.v[1] = d.vy * 0.6 + vy; b.v[2] = d.vz * 0.6 + vz;
    b.w[0] = rand(-7, 7); b.w[1] = rand(-5, 5); b.w[2] = rand(-7, 7);
    doll.add(b);
    g.dolls.push(doll);
    g.onKill(d);
    g.spark(b.x, 0xffd27a, 10, 3.5);
    g.sfx.zap(Math.min(1, 8 / Math.hypot(d.x - g.player.head[0], d.z - g.player.head[2], 1)));
    if (loud) g.sfx.hit(0.6);
    return doll;
  }

  update(dt) {
    const g = this.game, head = g.player.head, D = CFG.drone, list = this.list, road = g.road, play = g.state === 'play', now = g.now;
    const packs = this.packs || (this.packs = new Set());
    packs.clear();
    for (const d of list) packs.add(d.pk);
    for (const pk of packs) pk.cool -= dt;
    for (let i = list.length - 1; i >= 0; i--) {
      const d = list[i], pk = d.pk;
      d.t += dt;
      const hx = head[0] - d.x, hy = head[1] - d.y, hz = head[2] - d.z, hl = Math.hypot(hx, hy, hz) || 1e-4;
      let pitch = 0;
      if (d.state === 'tell') {
        // завис перед пике: глаз горит
        const k = Math.max(0, 1 - dt * 8);
        d.vx *= k; d.vy *= k; d.vz *= k;
        if (!play) this.settle(d);
        else if (d.t >= D.tell) { d.state = 'dive'; d.t = 0; d.vx = (hx / hl) * D.dive; d.vy = (hy / hl) * D.dive; d.vz = (hz / hl) * D.dive; g.sfx.dive(Math.min(1, 5 / hl)); }
        pitch = -0.5 * Math.min(1, d.t / D.tell);
      } else if (d.state === 'dive') {
        pitch = -0.9;
        if (hl < D.hit && play) {
          g.hurt(D.dmg, d.vx, d.vz);
          g.spark([d.x, d.y, d.z], 0xff5030, 8, 3);
          // отскакивает вверх и назад
          const l = Math.hypot(d.vx, d.vz) || 1;
          d.vx = (-d.vx / l) * 3; d.vz = (-d.vz / l) * 3; d.vy = 4;
          this.settle(d);
        } else if (hx * d.vx + hy * d.vy + hz * d.vz < 0 || d.y < 0.45 || d.t > 2.5 || !play) this.settle(d);      // промахнулся
        else {
          // доворачивает за головой — не мгновенно: от него можно уйти
          const k = Math.min(1, dt * D.steer);
          d.vx += ((hx / hl) * D.dive - d.vx) * k; d.vy += ((hy / hl) * D.dive - d.vy) * k; d.vz += ((hz / hl) * D.dive - d.vz) * k;
          const l = Math.hypot(d.vx, d.vy, d.vz) || 1;
          d.vx *= D.dive / l; d.vy *= D.dive / l; d.vz *= D.dive / l;
          // в стену или крышу не лезет
          _A.x = d.x; _A.y = d.y; _A.z = d.z; _B.x = d.x + d.vx * dt * 2; _B.y = d.y + d.vy * dt * 2; _B.z = d.z + d.vz * dt * 2;
          if (road.blocked(_A, _B) <= 1) { d.vx *= -0.3; d.vz *= -0.3; d.vy = 2.5; this.settle(d); }
        }
      } else {
        // к своему месту на круге над игроком и дальше по кругу
        d.ang += d.dir * D.turn * dt;
        const ox = Math.max(-9.3, Math.min(9.3, head[0] + Math.cos(d.ang) * d.r)), oz = head[2] + Math.sin(d.ang) * d.r;
        let oy = Math.max(2.5, head[1] + d.h) + 0.14 * Math.sin(now * 2.3 + d.seed);
        if (road.inRoom(d.x, d.z) || road.inRoom(ox, oz)) oy = Math.max(oy, 3.9);      // над домиком — выше крыши
        { const w = road.wallAt(d.z, 0.8) || road.wallAt(oz, 0.8); if (w) oy = Math.max(oy, w.h + 0.9); }      // и выше стены
        const tx = ox - d.x, ty = oy - d.y, tz = oz - d.z, tl = Math.hypot(tx, ty, tz) || 1e-4;
        const sp = Math.min(d.state === 'come' ? D.speed : 7, tl * 4), k = Math.min(1, dt * 5);
        d.vx += ((tx / tl) * sp - d.vx) * k; d.vy += ((ty / tl) * sp - d.vy) * k; d.vz += ((tz / tl) * sp - d.vz) * k;
        if (d.state !== 'orbit' && tl < 0.9) d.state = 'orbit';
        // чей черёд пикировать: тот, кто на месте и видит игрока
        // …и кого видит сам игрок: из-за спины дрон не пикирует (разве что игрок давно ни на кого из них не смотрит)
        if (d.state === 'orbit' && play && pk.cool <= 0 && pk.divers < pk.max && tl < 1.6
          && (pk.cool < -D.blind || hx * Math.sin(g.player.yaw) + hz * Math.cos(g.player.yaw) > Math.cos(D.view) * Math.hypot(hx, hz))) {
          _A.x = d.x; _A.y = d.y; _A.z = d.z; _B.x = head[0]; _B.y = head[1]; _B.z = head[2];
          if (road.blocked(_A, _B) === Infinity) {
            d.state = 'tell'; d.t = 0;
            pk.divers++;
            pk.cool = rand(D.cool[0], D.cool[1]) / (1 + 0.06 * (g.level - 1));
            g.sfx.beep(Math.min(1, 5 / hl));
          } else pk.cool = 0.3;
        }
        pitch = -Math.min(0.5, Math.hypot(d.vx, d.vz) * 0.04);
      }
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      if (d.y < 0.3) d.y = 0.3;
      // глазом к игроку (на подлёте — по ходу)
      const far = d.state === 'come' && hl > 12, yaw = far ? Math.atan2(-d.vx, -d.vz) : Math.atan2(-hx, -hz);
      let dy = yaw - d.yaw;
      while (dy > Math.PI) dy -= 2 * Math.PI;
      while (dy < -Math.PI) dy += 2 * Math.PI;
      d.yaw += dy * Math.min(1, dt * 10);
      d.pitch += (pitch - d.pitch) * Math.min(1, dt * 10);
      joint(d.body.M, I, d.x, d.y, d.z, d.pitch, d.yaw, 0);
    }
  }

  // Пике кончилось: обратно на круг.
  settle(d) {
    if (d.state === 'tell' || d.state === 'dive') d.pk.divers--;
    d.state = 'climb'; d.t = 0;
  }

  // Корпуса — в пачку кусков, винты — коробками, глаза — огоньками, под каждым — тень.
  draw(pieces, lit, glow, shadows, now) {
    const head = this.game.player.head, road = this.game.road;
    for (const d of this.list) {
      if (Math.abs(d.z - head[2]) > 140) continue;
      const M = d.body.M;
      pieces.put(d.body, now);
      const hot = d.state === 'tell' || d.state === 'dive';
      glow.put(M, 0, -0.012, -0.172, hot ? 0.11 : 0.075, hot ? 0.06 : 0.036, 0.02, 1, 0.16, 0.08, hot ? 1.6 + 0.6 * Math.sin(now * 40) : 0.9);
      for (let k = 0; k < 4; k++) {
        joint(R, M, k & 1 ? ARM : -ARM, 0.064, k & 2 ? ARM : -ARM, 0, now * 55 * (k & 1 ? 1 : -1) + k, 0);
        lit.put(R, 0, 0, 0, 0.21, 0.004, 0.024, 0.07, 0.07, 0.08);
        lit.put(R, 0, 0, 0, 0.024, 0.004, 0.21, 0.07, 0.07, 0.08);
      }
      if (d.y < 7 && !road.pitAt(d.z)) shadows.put(d.x, d.z, 0.2);
    }
  }
}
