import * as THREE from 'three';
import { part, merge } from '../../engine/js/util.js';
import { TABLE, BALL, CUE, PHYS, HL, HW } from './config.js';

// Кий: модель, кий в руках игрока в шлеме и линия прицела на сукне.

const R = BALL.r;
export const REACH = CUE.length - CUE.hold;   // от руки до наклейки

// Модель кия. Начало координат — там, где его держит рука; наклейка — в (0, 0, -REACH), турняк — в +Z.
export function createCue(shaft = 0xe3c58d, butt = 0x2a1a12) {
  const rad = (z) => CUE.tipR + ((z + REACH) / CUE.length) * (CUE.buttR - CUE.tipR);
  const seg = (z0, z1, color) => {
    const g = new THREE.CylinderGeometry(rad(z0), rad(z1), z1 - z0, 14).rotateX(-Math.PI / 2);
    return part(g, { z: (z0 + z1) / 2, color });
  };
  const geo = merge([
    seg(-REACH, -REACH + 0.008, 0x3d6fb5),            // наклейка в мелу
    seg(-REACH + 0.008, -REACH + 0.032, 0xf4f1e6),    // костяной наконечник
    seg(-REACH + 0.032, -0.3, shaft),
    seg(-0.3, -0.27, 0xb08a3a),
    seg(-0.27, 0.12, butt),
    seg(0.12, 0.14, 0xb08a3a),
    seg(0.14, CUE.hold - 0.02, butt),
    seg(CUE.hold - 0.02, CUE.hold, 0x101012),
  ]);
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0 }));
}

const FWD = new THREE.Vector3(0, 0, -1), UP = new THREE.Vector3(0, 1, 0);
const _g = new THREE.Vector3(), _q = new THREE.Quaternion(), _d0 = new THREE.Vector3(), _b = new THREE.Vector3();
const _v = new THREE.Vector3(), _p0 = new THREE.Vector3(), _p1 = new THREE.Vector3(), _e = new THREE.Vector3();
const _right = new THREE.Vector3(), _up = new THREE.Vector3();

// Кий в руках (шлем). Одна рука держит кий за турняк, вторая — «мост», как у настоящих игроков:
//   — пока вторая рука далеко, кий жёстко сидит в кулаке и смотрит туда, куда кулак;
//   — вторая рука легла на стол (или зажат её курок) — кий опирается на неё: его ось проходит от руки
//     с кием через мост, а рука с кием двигает его вдоль этой оси. Целиться так намного точнее;
//   — курок руки с кием замораживает линию прицела: остаётся только движение вперёд-назад — удар.
// Удар — настоящий: наклейка должна войти в биток. Скорость кия вдоль оси задаёт силу,
// точка касания — винт (выше центра — накат, ниже — оттяжка, сбоку — боковой).
export class HandCue {
  constructor(mesh) {
    this.mesh = mesh;
    this.tip = new THREE.Vector3();       // наклейка сейчас
    this.tipPrev = new THREE.Vector3();   // и кадр назад
    this.dir = new THREE.Vector3(0, 0, -1);
    this.hold = new THREE.Vector3();      // где кий держит рука (на оси кия)
    this.bridge = new THREE.Vector3();    // сглаженная точка моста
    this.bridgeOn = false;
    this.locked = false;
    this.lockO = new THREE.Vector3();
    this.lockD = new THREE.Vector3();
    this.valid = false;
    this.armed = false;                   // наклейка побывала вне битка — можно бить
    this.hist = [];                       // [dt, сдвиг вдоль оси] за последние кадры
  }

  reset() {
    this.valid = false;
    this.armed = false;
    this.locked = false;
    this.bridgeOn = false;
    this.hist.length = 0;
  }

  disarm() { this.armed = false; }

  // Раз в кадр. grip — рука с кием, off — вторая рука (или null);
  // bridge — мост включён принудительно (курок или хват второй руки), lock — заморозить линию прицела,
  // tilt — наклон кия в кулаке, рад: у разных контроллеров рукоять лежит в руке по-разному,
  // shift — на сколько за этот кадр игрока сдвинули по миру вместе с руками (зацеп): это не движение кия.
  update(dt, grip, off, { bridge = false, lock = false, tilt = 0, shift = null } = {}) {
    grip.getWorldPosition(_g);
    grip.getWorldQuaternion(_q);
    // в пространстве рукояти ось -Z идёт вдоль зажатого в кулаке стержня, к большому пальцу
    _d0.set(0, -Math.sin(tilt), -Math.cos(tilt)).applyQuaternion(_q);

    let on = false;
    if (off) {
      off.getWorldPosition(_b);
      _b.y += 0.03;   // кий лежит на кисти, а не проходит сквозь неё
      const X = HW + TABLE.cushion + TABLE.rail + 0.15, Z = HL + TABLE.cushion + TABLE.rail + 0.15;
      const onTable = Math.abs(_b.x) < X && Math.abs(_b.z) < Z && _b.y > TABLE.H - 0.1 && _b.y < TABLE.H + 0.32;
      const len = _v.subVectors(_b, _g).length();
      // мост впереди руки с кием; выключается он позже, чем включается, чтобы не дрожал на границе
      on = (bridge || onTable) && len > 0.28 && _v.dot(_d0) / len > (this.bridgeOn ? -0.1 : 0.25);
    }
    if (on) {
      if (!this.bridgeOn) this.bridge.copy(_b);
      else this.bridge.lerp(_b, 1 - Math.exp(-dt * 28));
      this.dir.subVectors(this.bridge, _g).normalize();
    } else this.dir.copy(_d0);
    this.bridgeOn = on;

    if (lock) {
      if (!this.locked) {
        this.locked = true;
        this.lockO.copy(_g);
        this.lockD.copy(this.dir);
      }
      this.dir.copy(this.lockD);
      this.hold.copy(this.lockO).addScaledVector(this.lockD, _v.subVectors(_g, this.lockO).dot(this.lockD));
    } else {
      this.locked = false;
      this.hold.copy(_g);
    }

    this.mesh.position.copy(this.hold);
    this.mesh.quaternion.setFromUnitVectors(FWD, this.dir);

    this.tipPrev.copy(this.tip);
    if (shift) this.tipPrev.add(shift);   // мир уехал под кием — наклейка сама никуда не шла
    this.tip.copy(this.hold).addScaledVector(this.dir, REACH);
    if (!this.valid || dt <= 0 || this.tip.distanceToSquared(this.tipPrev) > 0.36) {
      // первый кадр или скачок (перенос игрока) — движения не было
      this.tipPrev.copy(this.tip);
      this.hist.length = 0;
      this.valid = true;
      return;
    }
    this.hist.push([dt, _v.subVectors(this.tip, this.tipPrev).dot(this.dir)]);
    if (this.hist.length > 3) this.hist.shift();
  }

  // Скорость наклейки вдоль оси кия за последние кадры, м/с.
  speed() {
    let t = 0, s = 0;
    for (const h of this.hist) { t += h[0]; s += h[1]; }
    return t > 0 ? s / t : 0;
  }

  // Задел ли кий биток с центром c за этот кадр. Возвращает удар
  // { dx, dz, speed, a, b, miscue } или null. Звать, только когда игроку можно бить.
  hit(c) {
    if (!this.valid) return null;
    const rc = R + CUE.tipR;
    _p0.subVectors(this.tipPrev, c);
    _p1.subVectors(this.tip, c);
    const d1 = _p1.length();
    if (!this.armed) {
      if (d1 > rc + 0.012) this.armed = true;
      return null;
    }
    // ближайшая к центру битка точка пути наклейки за кадр
    _e.subVectors(_p1, _p0);
    const len2 = _e.lengthSq();
    let f = len2 > 1e-12 ? -_p0.dot(_e) / len2 : 1;
    f = Math.min(1, Math.max(0, f));
    _v.copy(_p0).addScaledVector(_e, f);
    if (_v.length() >= rc) return null;
    // точка входа в шар: |p0 + e·t| = rc
    if (_p0.length() > rc && len2 > 1e-12) {
      const b = _p0.dot(_e), cc = _p0.lengthSq() - rc * rc;
      const t = (-b - Math.sqrt(Math.max(0, b * b - len2 * cc))) / len2;
      _v.copy(_p0).addScaledVector(_e, Math.min(1, Math.max(0, t)));
    } else _v.copy(_p0);

    this.armed = false;
    const flat = Math.hypot(this.dir.x, this.dir.z);
    const v = this.speed();
    // кий должен идти вперёд, наклейка — быть позади центра шара, а сам кий — не стоять торчком
    if (v < 0.06 || _v.dot(this.dir) > 0 || flat < 0.35) return null;
    // смещение точки касания от центра поперёк оси кия, в радиусах
    _right.crossVectors(this.dir, UP).normalize();
    _up.crossVectors(_right, this.dir);
    _e.copy(_v).addScaledVector(this.dir, -_v.dot(this.dir));
    let a = _e.dot(_right) / rc, b = _e.dot(_up) / rc;
    const off = Math.hypot(a, b);
    const shot = { dx: this.dir.x / flat, dz: this.dir.z / flat, speed: Math.min(PHYS.maxSpeed, v * PHYS.cue * flat), a, b, miscue: false };
    if (off > PHYS.maxOffset + 0.08) {
      // кикс: наклейка соскользнула — биток еле катится и уходит вбок
      shot.miscue = true;
      shot.speed *= 0.3;
      const ang = Math.atan2(shot.dx, shot.dz) - Math.sign(a || 1) * (0.25 + Math.random() * 0.3);
      shot.dx = Math.sin(ang);
      shot.dz = Math.cos(ang);
      shot.a = shot.b = 0;
    } else if (off > PHYS.maxOffset) {
      a *= PHYS.maxOffset / off;
      b *= PHYS.maxOffset / off;
      shot.a = a;
      shot.b = b;
    }
    return shot;
  }
}

// Линия прицела на сукне: путь битка до первого шара или борта, контур битка в момент касания
// и два коротких отрезка — куда пойдёт задетый шар и куда отойдёт биток.
export class AimGuide {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    const mat = (color, opacity) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, toneMapped: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    });
    // полоска единичной длины вдоль -Z
    const strip = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5);
    const line = (color, opacity) => {
      const m = new THREE.Mesh(strip, mat(color, opacity));
      m.position.y = TABLE.H + 0.0022;
      this.group.add(m);
      return m;
    };
    this.path = line(0xffffff, 0.5);
    this.obj = line(0xffe14d, 0.75);
    this.cue = line(0xffffff, 0.35);
    this.ghost = new THREE.Mesh(new THREE.RingGeometry(R - 0.0035, R, 36).rotateX(-Math.PI / 2), mat(0xffffff, 0.7));
    this.ghost.position.y = TABLE.H + 0.0024;
    this.group.add(this.ghost);
  }

  hide() { this.group.visible = false; }

  _set(m, x, z, dx, dz, len, width) {
    m.visible = len > 0.004;
    m.position.x = x;
    m.position.z = z;
    m.rotation.y = Math.atan2(-dx, -dz);
    m.scale.set(width, 1, Math.max(len, 0.001));
  }

  // ball — биток, (dx, dz) — направление удара, cast — результат castAim.
  show(ball, dx, dz, cast, balls) {
    this.group.visible = true;
    this._set(this.path, ball.x + dx * R, ball.z + dz * R, dx, dz, cast.dist - R, 0.004);
    this.ghost.position.x = cast.gx;
    this.ghost.position.z = cast.gz;
    if (cast.ball >= 0) {
      const o = balls[cast.ball];
      this._set(this.obj, o.x + cast.ox * R, o.z + cast.oz * R, cast.ox, cast.oz, 0.1 + 0.32 * cast.cut, 0.005);
      this._set(this.cue, cast.gx + cast.cx * R, cast.gz + cast.cz * R, cast.cx, cast.cz, cast.cx || cast.cz ? 0.06 + 0.22 * (1 - cast.cut) : 0, 0.004);
    } else {
      this.obj.visible = false;
      this.cue.visible = false;
    }
  }
}
