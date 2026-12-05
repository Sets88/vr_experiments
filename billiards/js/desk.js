import * as THREE from 'three';
import { clamp } from '../../engine/js/util.js';
import { TABLE, BALL, PHYS, HL, HW } from './config.js';
import { REACH } from './cue.js';

// Игра на экране. Кием мышью не взмахнёшь, поэтому управление такое:
//   — биток целится в точку под курсором (Q / E или колесо — довести прицел на волосок);
//   — зажать кнопку мыши и потянуть назад, от цели: кий отводится, чем дальше — тем сильнее удар;
//     отпустить — удар. Вернуть мышь на место и отпустить — передумать;
//   — W A S D — куда на битке придётся наклейка: выше — накат, ниже — оттяжка, вбок — боковой винт;
//   — биток «с руки» перетаскивается мышью;  C — вид сверху.
// Шары после удара катятся по той же физике, что и в шлеме.

const R = BALL.r;
const OX = HW + TABLE.cushion + TABLE.rail, OZ = HL + TABLE.cushion + TABLE.rail;
const FWD = new THREE.Vector3(0, 0, -1);
const ELEV = 0.11;   // кий чуть наклонён к столу, рад
const STROKE = 0.085;   // длительность удара, с

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(TABLE.H + R));

export class DeskPlayer {
  constructor(camera, cue) {
    this.camera = camera;
    this.cue = cue;
    this.pointer = new THREE.Vector2(0, -0.3);
    this.ray = new THREE.Raycaster();
    this.point = new THREE.Vector3();      // точка под курсором на высоте центра шаров
    this.dx = 0; this.dz = -1;             // направление удара
    this.fine = 0;                         // доводка прицела, рад
    this.spin = { a: 0, b: 0 };
    this.power = 0;
    this.charging = false;
    this.dragging = false;                 // тащим биток «с руки»
    this.press = new THREE.Vector2();
    this.back = new THREE.Vector2();       // куда на экране тянуть мышь, чтобы отвести кий
    this.stroke = 0;                       // > 0 — кий летит к шару
    this.pull = 0;
    this.top = false;
    this.pos = new THREE.Vector3(0, TABLE.H + 1.3, 2.4);
    this.look = new THREE.Vector3(0, TABLE.H, 0.1);
    this.camUp = new THREE.Vector3(0, 1, 0);
    this.snap = true;
  }

  setPointer(x, y) { this.pointer.set(x, y); }

  reset() {
    this.charging = this.dragging = false;
    this.power = this.stroke = this.fine = 0;
    this.spin.a = this.spin.b = 0;
    this.snap = true;
  }

  // Кнопка мыши нажата: начать замах или взять биток.
  down(game) {
    if (!game.canShoot || this.stroke > 0) return;
    this._locate();
    const c = game.cueBall;
    if (game.inHand && Math.hypot(this.point.x - c.x, this.point.z - c.z) < R * 1.8) {
      this.dragging = true;
      return;
    }
    this.charging = true;
    this.power = 0;
    this.press.copy(this.pointer);
    // направление удара на экране: тянуть надо в обратную сторону
    const asp = this.camera.aspect;
    _a.set(c.x, TABLE.H + R, c.z).project(this.camera);
    _b.set(c.x + this.dx * 0.3, TABLE.H + R, c.z + this.dz * 0.3).project(this.camera);
    this.back.set((_a.x - _b.x) * asp, _a.y - _b.y);
    if (this.back.lengthSq() < 1e-8) this.back.set(0, -1);
    this.back.normalize();
  }

  // Кнопка отпущена: удар, если кий отведён.
  up() {
    this.dragging = false;
    if (!this.charging) return;
    this.charging = false;
    if (this.power > 0.03) {
      this.stroke = STROKE;
      this.pull = this.power * 0.3;
    } else this.power = 0;
  }

  cancel() {
    this.charging = this.dragging = false;
    this.power = 0;
  }

  // Клавиша. Возвращает true, если она наша.
  key(code) {
    const s = this.spin, k = 0.1;
    if (code === 'KeyW' || code === 'ArrowUp') s.b += k;
    else if (code === 'KeyS' || code === 'ArrowDown') s.b -= k;
    else if (code === 'KeyA' || code === 'ArrowLeft') s.a -= k;
    else if (code === 'KeyD' || code === 'ArrowRight') s.a += k;
    else if (code === 'KeyX') s.a = s.b = 0;
    else if (code === 'KeyQ') this.fine += 0.003;
    else if (code === 'KeyE') this.fine -= 0.003;
    else if (code === 'KeyC') this.top = !this.top;
    else return false;
    const len = Math.hypot(s.a, s.b);
    if (len > PHYS.maxOffset) {
      s.a *= PHYS.maxOffset / len;
      s.b *= PHYS.maxOffset / len;
    }
    return true;
  }

  wheel(dy) {
    this.fine -= clamp(dy, -200, 200) * 0.00002;
  }

  _locate() {
    this.camera.updateMatrixWorld();
    this.ray.setFromCamera(this.pointer, this.camera);
    if (!this.ray.ray.intersectPlane(_plane, this.point)) this.point.set(0, TABLE.H + R, 0);
  }

  // Камера: вид на стол от ближнего торца, вид сверху или вид на меню.
  _camera(dt, menu) {
    const cam = this.camera;
    let px = 0, py = 0, pz = 0, lx = 0, ly = TABLE.H, lz = 0, ux = 0, uy = 1, uz = 0;
    const t = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    if (menu) { py = 1.5; pz = 3.2; ly = 1.5; lz = 0.8; }
    else if (this.top) {
      // длинная сторона стола — по горизонтали экрана
      py = TABLE.H + Math.max((OX * 2 + 0.45) / (2 * t), (OZ * 2 + 0.3) / (2 * t * cam.aspect));
      pz = 0; lz = 0; ux = -1; uy = 0;
    } else {
      // на узком экране отойти подальше, чтобы стол влезал по ширине
      const k = Math.max(1, 1.05 / cam.aspect);
      py = TABLE.H + 1.3 * k; pz = 0.1 + 2.3 * k;   // ниже лампы: она не лезет в кадр
    }
    const k = this.snap ? 1 : 1 - Math.exp(-dt * 7);
    this.snap = false;
    this.pos.lerp(_v.set(px, py, pz), k);
    this.look.lerp(_v.set(lx, ly, lz), k);
    this.camUp.lerp(_v.set(ux, uy, uz), k).normalize();
    cam.position.copy(this.pos);
    cam.up.copy(this.camUp);
    cam.lookAt(this.look);
  }

  // Раз в кадр. Возвращает удар в тот кадр, когда кий дошёл до битка, иначе null.
  update(dt, game, menu) {
    this._camera(dt, menu);
    const can = game.canShoot && !menu;
    const c = game.cueBall;
    let shot = null;
    if (!can) {
      this.charging = this.dragging = false;
      if (this.stroke <= 0) this.power = 0;
    }
    this._locate();

    if (this.dragging) game.placeCue(this.point.x, this.point.z);
    else if (this.charging) {
      const asp = this.camera.aspect;
      const d = (this.pointer.x - this.press.x) * asp * this.back.x + (this.pointer.y - this.press.y) * this.back.y;
      this.power = clamp(d / 0.55, 0, 1);
      this.pull = this.power * 0.3;
    } else if (this.stroke > 0) {
      this.stroke -= dt;
      this.pull = Math.max(0, this.power * 0.3 * (this.stroke / STROKE));
      if (this.stroke <= 0) {
        if (can) {
          shot = { dx: this.dx, dz: this.dz, speed: 0.3 + (PHYS.maxSpeed - 1.3) * this.power ** 1.7, a: this.spin.a, b: this.spin.b };
        }
        this.power = 0;
        this.fine = 0;
        this.spin.a = this.spin.b = 0;
      }
    } else if (can) {
      // прицел — в точку под курсором
      const vx = this.point.x - c.x, vz = this.point.z - c.z;
      if (Math.hypot(vx, vz) > 0.03) {
        const ang = Math.atan2(vx, vz) + this.fine;
        this.dx = Math.sin(ang);
        this.dz = Math.cos(ang);
      }
      this.pull = 0;
    }

    // кий: наклейка смотрит в выбранную точку битка
    const show = can && !this.dragging || this.stroke > 0;
    this.cue.visible = show;
    if (show) {
      const ce = Math.cos(ELEV);
      _d.set(this.dx * ce, -Math.sin(ELEV), this.dz * ce);
      _a.set(-this.dz, 0, this.dx);                 // вправо от направления удара
      _b.crossVectors(_a, _d);                      // вверх поперёк кия
      _v.set(c.x, TABLE.H + R, c.z).addScaledVector(_a, this.spin.a * R).addScaledVector(_b, this.spin.b * R)
        .addScaledVector(_d, -(R + 0.012 + this.pull));
      this.cue.position.copy(_v).addScaledVector(_d, -REACH);
      this.cue.quaternion.setFromUnitVectors(FWD, _d);
    }
    return shot;
  }

  // Видна ли сейчас линия прицела.
  get aiming() { return !this.dragging; }
}
