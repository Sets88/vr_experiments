import * as THREE from 'three';
import { clamp } from '../../engine/js/util.js';
import { createGlove } from './boxer.js';

// Руки игрока. Индексы: 0 — левая, 1 — правая.
//
// У каждой перчатки две точки: target — где рука на самом деле (контроллер или мышь), и pos — где перчатка
// нарисована. Обычно они совпадают, но сквозь соперника перчатка не проходит: бой (fight.js) ведёт pos
// к target маленькими шагами и выталкивает её из тела, головы и рук соперника. Рука прошла дальше —
// перчатка остаётся на поверхности.
//
// Соперник смотрит на руки игрока с опозданием, поэтому их путь за последнюю секунду записывается (at()).

const HN = 160;   // отсчётов истории: секунда с запасом и при 144 кадрах в секунду
const _v = new THREE.Vector3(), _k1 = new THREE.Vector3(), _k2 = new THREE.Vector3(), _sh = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();

// Перчатка смотрит костяшками вдоль своей оси +Y. В пространстве рукояти контроллера костяшки кулака — это -Y
// (ось -Z идёт вдоль рукояти к большому пальцу, X — сквозь ладонь), большой палец перчатки — сверху.
export const GRIP_FIX = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(_x.set(0, 0, -1), _y.set(0, -1, 0), _z.set(-1, 0, 0)));
// То же для луча-указки и для камеры: вперёд — это -Z, большой палец — вверх.
export const RAY_FIX = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(_x.set(0, 1, 0), _y.set(0, 0, -1), _z.set(-1, 0, 0)));

export class Hands {
  constructor(scene) {
    this.g = [0, 1].map((i) => {
      const mesh = createGlove(0x6b4a36);
      mesh.visible = false;
      mesh.scale.z = i ? 1 : -1;   // левая перчатка — зеркало правой
      scene.add(mesh);
      return {
        mesh,
        target: new THREE.Vector3(), quat: new THREE.Quaternion(), pos: new THREE.Vector3(),
        prev: new THREE.Vector3(), vel: new THREE.Vector3(), speed: 0,
        own: new THREE.Vector3(),   // скорость самой перчатки, когда она не поспевает за рукой (игрок выдохся)
        elbow: new THREE.Vector3(),
        valid: false,     // поза уже известна (после паузы и входа в шлем — нет)
        free: 1,          // сколько перчатка не касалась соперника, с
        hist: new Float32Array(HN * 3), histT: new Float32Array(HN), hi: 0, hn: 0,
      };
    });
    this.g[0].mesh.material = this.g[1].mesh.material;
    this.material = this.g[1].mesh.material;
    this.time = 0;
  }

  set visible(v) { for (const g of this.g) g.mesh.visible = v; }
  setColor(hex) { this.material.color.set(hex); }

  // Забыть скорость и историю: руки могли оказаться где угодно (вход в шлем, пауза, начало боя).
  reset() {
    for (const g of this.g) {
      g.valid = false;
      g.vel.set(0, 0, 0);
      g.speed = 0;
      g.free = 1;
      g.hn = 0;
    }
  }

  // Каждый кадр после того, как target и quat выставлены: скорость руки и запись пути.
  track(dt) {
    this.time += dt;
    for (const g of this.g) {
      if (!g.valid) {
        g.pos.copy(g.target);
        g.prev.copy(g.target);
        g.valid = true;
      }
      if (dt > 0) {
        _v.subVectors(g.target, g.prev).divideScalar(dt);
        if (_v.lengthSq() > 900) _v.set(0, 0, 0);   // скачок трекинга, а не удар
        g.vel.lerp(_v, 0.6);
      }
      g.speed = g.vel.length();
      g.prev.copy(g.target);
      g.hi = (g.hi + 1) % HN;
      g.hn = Math.min(HN, g.hn + 1);
      g.hist.set([g.target.x, g.target.y, g.target.z], g.hi * 3);
      g.histT[g.hi] = this.time;
    }
  }

  // Разгон руки i: сколько она прошла вдоль dir (единичный вектор удара) одним движением до этого кадра.
  // Идём по истории назад, пока рука шла в ту же сторону, но не дальше window секунд.
  stroke(i, dir, window) {
    const g = this.g[i], h = g.hist, t0 = this.time - window;
    let k = g.hi, sum = 0;
    for (let n = 1; n < g.hn; n++) {
      const p = (k + HN - 1) % HN;
      if (g.histT[p] < t0) break;
      const d = (h[k * 3] - h[p * 3]) * dir.x + (h[k * 3 + 1] - h[p * 3 + 1]) * dir.y + (h[k * 3 + 2] - h[p * 3 + 2]) * dir.z;
      if (d < -0.004) break;   // здесь рука шла назад — замах; удар начался после него
      sum += d;
      k = p;
    }
    return sum;
  }

  // Где была рука i ago секунд назад (в мире).
  at(i, ago, out) {
    const g = this.g[i], t = this.time - ago;
    let k = g.hi;
    for (let n = 1; n < g.hn; n++) {
      if (g.histT[k] <= t) break;
      k = (k + HN - 1) % HN;
    }
    return g.hn ? out.fromArray(g.hist, k * 3) : out.copy(g.target);
  }

  // Локти по положению головы и кистей: предплечья тоже защищают, как и в жизни.
  // head — центр головы, yaw — курс взгляда (0 — вдоль -Z).
  elbows(head, yaw) {
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    for (let i = 0; i < 2; i++) {
      const g = this.g[i], s = i ? 1 : -1;
      _sh.set(head.x + rx * s * 0.19, head.y - 0.23, head.z + rz * s * 0.19);
      _k1.subVectors(g.pos, _sh);
      const len = _k1.length() || 1e-4, l = 0.3;
      const dist = clamp(len, 0.05, l * 2 - 0.005);
      _k1.divideScalar(len);
      const h = Math.sqrt(Math.max(0, l * l - (dist * dist) / 4));
      _k2.set(rx * s * 0.45, -1, rz * s * 0.45).addScaledVector(_k1, -_k2.dot(_k1));
      if (_k2.lengthSq() < 1e-6) _k2.set(0, -1, 0);
      // локоть считается от кисти, а не от плеча: кисть известна точно, плечо — нет
      g.elbow.copy(g.pos).addScaledVector(_k1, -dist / 2).addScaledVector(_k2.normalize(), h);
    }
  }

  // Нарисовать перчатки там, куда их поставил бой.
  draw() {
    for (const g of this.g) {
      g.mesh.position.copy(g.pos);
      g.mesh.quaternion.copy(g.quat);
    }
  }
}

// Игра на экране: руки ведёт мышь и клавиатура.
//   кнопки мыши — удар левой / правой в точку под курсором,
//   W — прикрыть голову, S — прикрыть корпус, A / D — уклон.
const REST = [new THREE.Vector3(-0.21, -0.31, -0.42), new THREE.Vector3(0.21, -0.31, -0.42)];
// перчатки у висков: закрывают и прямые, и боковые; середина экрана остаётся видна
const HIGH = [new THREE.Vector3(-0.15, -0.06, -0.21), new THREE.Vector3(0.15, -0.06, -0.21)];
const LOW = [new THREE.Vector3(-0.11, -0.47, -0.27), new THREE.Vector3(0.11, -0.47, -0.27)];
const PUNCH_SPEED = 9, REACH = 0.8;

export class Desk {
  constructor(camera, hands) {
    this.camera = camera;
    this.hands = hands;
    this.guard = 'none';     // none | high | low
    this.slip = 0;           // -1 влево, 1 вправо
    this.lean = 0;
    this.punch = [null, null];
    this.local = [REST[0].clone(), REST[1].clone()];   // перчатки в пространстве камеры
    this.base = new THREE.Vector3(0, 1.62, 0);
    this.look = new THREE.Vector3(0, 1.5, -1);
  }

  reset(x, y, z) {
    this.base.set(x, y, z);
    this.lean = 0;
    this.slip = 0;
    this.guard = 'none';
    this.punch[0] = this.punch[1] = null;
    for (let i = 0; i < 2; i++) this.local[i].copy(REST[i]);
  }

  // Удар рукой i в точку мира aim (если рука свободна).
  hit(i, aim) {
    if (this.punch[i]) return false;
    const cam = this.camera;
    cam.updateMatrixWorld();
    const from = this.local[i].clone().applyMatrix4(cam.matrixWorld);
    // плечо: дальше него рука не достаёт
    const sh = new THREE.Vector3(i ? 0.2 : -0.2, -0.22, 0).applyMatrix4(cam.matrixWorld);
    const to = aim.clone().sub(sh);
    if (to.length() > REACH) to.setLength(REACH);
    to.add(sh);
    const dist = from.distanceTo(to);
    this.punch[i] = { from, to, t: 0, out: clamp(dist / PUNCH_SPEED, 0.06, 0.16), back: 0.2 };
    return true;
  }

  // Ставит камеру и руки. target — куда смотреть (голова соперника) или null.
  update(dt, target) {
    const cam = this.camera, hands = this.hands;
    this.lean += (this.slip - this.lean) * (1 - Math.exp(-dt * 16));
    if (target) this.look.lerp(target, 1 - Math.exp(-dt * 6));
    // уклон: голова уходит вбок и немного вниз
    _v.subVectors(this.look, this.base).setY(0).normalize();
    cam.position.set(
      this.base.x - _v.z * this.lean * 0.27,
      this.base.y - Math.abs(this.lean) * 0.07,
      this.base.z + _v.x * this.lean * 0.27,
    );
    cam.lookAt(this.look.x, clamp(this.look.y, this.base.y - 0.25, this.base.y + 0.1), this.look.z);
    cam.updateMatrixWorld();

    const pose = this.guard === 'high' ? HIGH : this.guard === 'low' ? LOW : REST;
    for (let i = 0; i < 2; i++) {
      const g = hands.g[i], p = this.punch[i];
      this.local[i].lerp(pose[i], 1 - Math.exp(-dt * 20));
      g.target.copy(this.local[i]).applyMatrix4(cam.matrixWorld);
      if (p) {
        p.t += dt;
        const home = g.target;
        if (p.t < p.out) g.target.lerpVectors(p.from, p.to, p.t / p.out);
        else if (p.t < p.out + 0.04) g.target.copy(p.to);
        else if (p.t < p.out + 0.04 + p.back) {
          const u = (p.t - p.out - 0.04) / p.back;
          g.target.copy(_k1.lerpVectors(p.to, home, u * u * (3 - 2 * u)));
        } else this.punch[i] = null;
      }
      g.quat.copy(cam.quaternion).multiply(RAY_FIX);
    }
  }
}
