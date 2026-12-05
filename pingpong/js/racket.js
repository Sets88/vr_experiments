import * as THREE from 'three';
import { part, merge, clamp } from '../../engine/js/util.js';
import { BALL, PHYS, RACKET } from './config.js';
import { bounce } from './physics.js';

// Модель ракетки. Центр лопасти — в начале координат, лопасть лежит в плоскости XY (нормаль ±Z),
// рукоять уходит в -Y. Красная накладка смотрит в +Z.
export function createRacket(front = 0xc8242b, back = 0x17181c) {
  const r = RACKET.radius, wood = 0xc9a05f;
  const disc = (rad, h) => new THREE.CylinderGeometry(rad, rad, h, 28).rotateX(Math.PI / 2);
  const geo = merge([
    part(disc(r, 0.006), { sy: 1.04, color: wood }),
    part(disc(r - 0.0015, 0.0025), { sy: 1.04, z: 0.0042, color: front }),
    part(disc(r - 0.0015, 0.0025), { sy: 1.04, z: -0.0042, color: back }),
    part(new THREE.BoxGeometry(0.03, 0.1, 0.024), { y: -RACKET.blade, color: 0x8a5a2b }),
    part(new THREE.BoxGeometry(0.036, 0.03, 0.01), { y: -r - 0.004, color: wood }),
  ]);
  return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
}

const _v = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion();
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
const _l0 = new THREE.Vector3(), _l1 = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Vector3();

// Ракетка в руке (шлем): следит за позой модели и честно сталкивает её с мячом.
// Между кадрами ракетка успевает пролететь десятки сантиметров, поэтому на каждом шаге физики
// её поза интерполируется, а касание ищется по пересечению плоскости лопасти — мяч не проскочит насквозь.
export class HandRacket {
  constructor(object) {
    this.object = object;
    this.p0 = new THREE.Vector3(); this.q0 = new THREE.Quaternion();   // поза в начале кадра
    this.p1 = new THREE.Vector3(); this.q1 = new THREE.Quaternion();   // и в конце
    this.vel = new THREE.Vector3();   // скорость центра лопасти, сглаженная
    this.ang = new THREE.Vector3();   // угловая скорость
    this.valid = false;
  }

  reset() { this.valid = false; }

  // Раз в кадр, когда позы контроллеров уже обновлены.
  track(dt) {
    this.object.updateWorldMatrix(true, false);
    this.p0.copy(this.p1);
    this.q0.copy(this.q1);
    this.object.matrixWorld.decompose(this.p1, this.q1, _s);
    if (!this.valid || dt <= 0 || this.p0.distanceToSquared(this.p1) > 0.36) {
      // первый кадр или скачок (перенос игрока) — скорости нет
      this.p0.copy(this.p1);
      this.q0.copy(this.q1);
      this.vel.set(0, 0, 0);
      this.ang.set(0, 0, 0);
      this.valid = true;
      return;
    }
    this.vel.lerp(_v.subVectors(this.p1, this.p0).divideScalar(dt), 0.65);
    _q.copy(this.q0).invert().premultiply(this.q1);   // поворот за кадр
    if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
    const sin = Math.sqrt(Math.max(0, 1 - _q.w * _q.w));
    const k = sin > 1e-6 ? (2 * Math.acos(clamp(_q.w, -1, 1))) / (sin * dt) : 0;
    this.ang.lerp(_v.set(_q.x * k, _q.y * k, _q.z * k), 0.65);
  }

  // Шаг физики: мяч b только что перелетел из (px, py, pz); a0 и a1 — доли кадра до и после шага.
  // Если задел лопасть — отскок с трением накладки (она и закручивает мяч). В out.speed — сила удара.
  collide(b, px, py, pz, a0, a1, out) {
    if (!this.valid) return false;
    _pa.lerpVectors(this.p0, this.p1, a0);
    _qa.slerpQuaternions(this.q0, this.q1, a0);
    _pb.lerpVectors(this.p0, this.p1, a1);
    _qb.slerpQuaternions(this.q0, this.q1, a1);
    // мяч в системе ракетки до и после шага
    _l0.set(px, py, pz).sub(_pa).applyQuaternion(_q.copy(_qa).invert());
    _l1.set(b.x, b.y, b.z).sub(_pb).applyQuaternion(_q.copy(_qb).invert());
    const zc = BALL.r + RACKET.half, z0 = _l0.z, z1 = _l1.z;
    if (Math.abs(z1) >= zc && z0 * z1 > 0) return false;
    const side = Math.abs(z0) > 1e-6 ? Math.sign(z0) : Math.sign(z1) || 1;
    let f = 0;
    if (Math.abs(z0) > zc && Math.abs(z0 - z1) > 1e-9) f = clamp((z0 - side * zc) / (z0 - z1), 0, 1);
    const lx = _l0.x + (_l1.x - _l0.x) * f, ly = _l0.y + (_l1.y - _l0.y) * f;
    if (lx * lx + ly * ly > RACKET.hit * RACKET.hit) return false;

    _n.set(0, 0, side).applyQuaternion(_qb);
    _c.set(lx, ly, 0).applyQuaternion(_qb);              // точка касания относительно центра лопасти
    _v.crossVectors(this.ang, _c).add(this.vel);         // скорость ракетки в этой точке
    b.vx -= _v.x; b.vy -= _v.y; b.vz -= _v.z;
    const vn = b.vx * _n.x + b.vy * _n.y + b.vz * _n.z;
    if (vn >= 0) {
      b.vx += _v.x; b.vy += _v.y; b.vz += _v.z;
      return false;
    }
    bounce(b, _n.x, _n.y, _n.z, PHYS.racketE, PHYS.racketMu, PHYS.racketGrip);
    b.vx += _v.x; b.vy += _v.y; b.vz += _v.z;
    _c.add(_pb).addScaledVector(_n, zc + 0.001);
    b.x = _c.x; b.y = _c.y; b.z = _c.z;
    out.speed = -vn;
    return true;
  }
}
