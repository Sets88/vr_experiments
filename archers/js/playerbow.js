import * as THREE from 'three';
import { CFG } from './config.js';
import { createBow, arrowGeo, arrowMat, ARROW_LEN, STRING_REST } from './bow.js';
import { clamp, lerp } from '../../engine/js/util.js';

// Лук игрока в шлеме. В одной руке лук, другая свободна: подносишь её к тетиве, зажимаешь курок,
// оттягиваешь и отпускаешь. Сила выстрела — насколько рука с тетивой отведена от лука,
// направление — от руки с тетивой к руке с луком.
//   ammo: { peek() → вид следующей стрелы, take() → вид стрелы, которая улетает (и списать её) }
export class PlayerBow {
  constructor(app, { arrows, sfx, ammo = null }) {
    this.app = app;
    this.arrows = arrows;
    this.sfx = sfx;
    this.ammo = ammo;
    this._style = 'normal'; // какая стрела сейчас показана на луке и в руке
    this.bowCtrl = null;     // контроллер с луком
    this.drawCtrl = null;    // свободная рука
    this.drawing = false;
    this.power = 0;          // 0..1
    this.reloadT = 0;
    this.near = false;       // свободная рука у тетивы
    this.aimDir = new THREE.Vector3(0, 0, -1);
    this._tickAt = 0;

    this.bow = createBow();
    this.bow.object.visible = false;
    app.scene.add(this.bow.object);

    // подсветка места, за которое берётся рука
    this.glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0x7dffb0, transparent: true, opacity: 0.9, depthTest: false, toneMapped: false }),
    );
    this.glow.renderOrder = 20;
    this.glow.visible = false;
    this.bow.nock.add(this.glow);

    // запасная стрела в свободной руке
    this.handArrow = new THREE.Mesh(arrowGeo(), arrowMat);
    this.handArrow.rotation.y = Math.PI;
    this.handArrow.position.set(0, 0, -ARROW_LEN * 0.72);
    this.handArrow.visible = false;

    this._p = new THREE.Vector3();
    this._h = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._x = new THREE.Vector3();
    this._y = new THREE.Vector3();
    this._z = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this._first = true;
  }

  setHands(bowCtrl, drawCtrl) {
    if (this.drawing) this._cancel();
    this.bowCtrl = bowCtrl;
    this.drawCtrl = drawCtrl;
    this.handArrow.removeFromParent();
    drawCtrl?.add(this.handArrow);
    this._first = true;
  }

  hide() {
    this.bow.object.visible = false;
    this.handArrow.visible = false;
    if (this.drawing) this._cancel();
  }

  _cancel() {
    this.drawing = false;
    this.power = 0;
    this.bow.setDraw(0);
    this.bow.arrow.visible = false;
  }

  _nockDistance() {
    this.bow.object.updateMatrixWorld(true);
    this.bow.nock.getWorldPosition(this._p);
    this.drawCtrl.getWorldPosition(this._h);
    return this._p.distanceTo(this._h);
  }

  // Курок свободной руки: взяться за тетиву. true — взялся.
  tryNock(ctrl) {
    if (ctrl !== this.drawCtrl || !this.bowCtrl || this.drawing || this.reloadT > 0) return false;
    if (this._nockDistance() > CFG.nockRadius) return false;
    this.drawing = true;
    this.power = 0;
    this._tickAt = 0;
    this.bow.arrow.visible = true;
    this.sfx.creak();
    this.app.pulse(ctrl, 0.4, 30);
    return true;
  }

  // Курок отпущен: выстрел. Возвращает true, если стрела улетела.
  release(ctrl) {
    if (!this.drawing || ctrl !== this.drawCtrl) return false;
    const power = this.power, d = this.bow.draw;
    this._cancel();
    if (power < CFG.minPower) return false;
    this.bowCtrl.getWorldPosition(this._p);
    const tip = this._h.copy(this.aimDir).multiplyScalar(ARROW_LEN - STRING_REST - d).add(this._p);
    const vel = this._x.copy(this.aimDir).multiplyScalar(lerp(CFG.arrowSpeedMin, CFG.arrowSpeedMax, power));
    this.arrows.spawn(tip, vel, 'player', this.ammo?.take() ?? 'normal');
    this.sfx.twang(1, power);
    this.app.pulse(this.bowCtrl, 0.5 + power * 0.5, 70);
    this.app.pulse(this.drawCtrl, 0.3, 40);
    this.reloadT = CFG.reloadTime;
    return true;
  }

  update(dt) {
    const bow = this.bow;
    if (!this.bowCtrl) {
      this.hide();
      return;
    }
    if (this.reloadT > 0) this.reloadT -= dt;
    const style = this.ammo?.peek() ?? 'normal';
    if (style !== this._style) {
      this._style = style;
      bow.setArrow(style);
      this.handArrow.geometry = arrowGeo(style);
    }
    const P = this._p, H = this._h, Q = this._q;
    this.bowCtrl.getWorldPosition(P);
    this.bowCtrl.getWorldQuaternion(Q);

    if (this.drawing && this.drawCtrl) {
      this.drawCtrl.getWorldPosition(H);
      const z = this._z.copy(H).sub(P);            // +Z лука — на лучника, к руке с тетивой
      const dist = z.length();
      const d = clamp(dist - STRING_REST, 0, CFG.maxDraw);
      this.power = d / CFG.maxDraw;
      if (dist > 0.06) {
        z.divideScalar(dist);
        this.aimDir.copy(z).negate();
        // плечи лука — как держит рука с луком, но строго поперёк стрелы
        const up = this._y.set(0, 1, 0).applyQuaternion(Q);
        const x = this._x.crossVectors(up, z);
        if (x.lengthSq() < 1e-4) x.set(1, 0, 0).applyQuaternion(Q);
        x.normalize();
        up.crossVectors(z, x);
        Q.setFromRotationMatrix(this._m.makeBasis(x, up, z));
      }
      bow.setDraw(d);
      // «трещотка» при натяжении: чем сильнее, тем выше щелчки
      if (Math.abs(d - this._tickAt) > 0.035) {
        this._tickAt = d;
        this.sfx.tick(this.power);
        this.app.pulse(this.drawCtrl, 0.15 + this.power * 0.35, 12);
      }
      this.glow.visible = false;
    } else {
      this.aimDir.set(0, 0, -1).applyQuaternion(Q);
      if (this.drawCtrl && this.reloadT <= 0) {
        this.drawCtrl.getWorldPosition(H);
        bow.nock.getWorldPosition(this._x);
        const near = this._x.distanceTo(H) < CFG.nockRadius;
        if (near && !this.near) this.app.pulse(this.drawCtrl, 0.25, 20);
        this.near = near;
      } else {
        this.near = false;
      }
      this.glow.visible = this.near;
    }

    bow.object.position.copy(P);
    if (this._first) bow.object.quaternion.copy(Q);
    else bow.object.quaternion.slerp(Q, Math.min(1, dt * 45));
    this._first = false;
    bow.object.visible = true;
    this.handArrow.visible = !this.drawing && this.reloadT <= 0 && !!this.drawCtrl;
  }
}
