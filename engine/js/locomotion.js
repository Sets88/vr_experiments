import { stick } from './input.js';

// Перемещение в шлеме: левый стик — ходьба относительно взгляда, правый — поворот рывками.
// Двигает app.rig; столкновения — забота игры (после update проверить голову и сдвинуть rig обратно).
export class Locomotion {
  constructor(app, { speed = 3, snapAngle = Math.PI / 6, moveHand = 'left', turnHand = 'right' } = {}) {
    this.app = app;
    this.speed = speed;
    this.snapAngle = snapAngle;
    this.moveHand = moveHand;
    this.turnHand = turnHand;
    this._snapArmed = true;
  }

  // Возвращает true, если в этом кадре игрок шёл стиком.
  update(dt) {
    const app = this.app;
    let moved = false;

    let move = app.hand(this.moveHand), turn = app.hand(this.turnHand);
    // контроллер всего один — он и ходит
    if (!move && !turn) move = app.controllers.find((c) => c.userData.connected && c.userData.source?.gamepad) || null;
    else if (!move) { move = turn; turn = null; }

    const m = stick(move);
    if (m.x || m.y) {
      const yaw = app.headYaw();
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      // вперёд по взгляду — (-sin, -cos), вправо — (cos, -sin); стик «от себя» даёт y < 0
      const fwd = -m.y, right = m.x;
      app.rig.position.x += (-sin * fwd + cos * right) * this.speed * dt;
      app.rig.position.z += (-cos * fwd - sin * right) * this.speed * dt;
      moved = true;
    }

    const t = stick(turn, 0.3);
    if (Math.abs(t.x) > 0.6) {
      if (this._snapArmed) {
        this._snapArmed = false;
        app.turn(-Math.sign(t.x) * this.snapAngle);
      }
    } else if (Math.abs(t.x) < 0.3) {
      this._snapArmed = true;
    }

    if (moved) app.rig.updateMatrixWorld(true);
    return moved;
  }
}
