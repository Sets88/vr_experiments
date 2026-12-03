// Ввод: клавиатура, обзор мышью с захватом указателя, стики VR-контроллеров.

// Набор зажатых клавиш (по event.code). codes — какие клавиши считать игровыми
// (для них гасится действие браузера по умолчанию, пока active() возвращает true).
export class Keys {
  constructor(codes = [], active = () => true) {
    this.down = new Set();
    this.onPress = null; // (code) => void — разовое нажатие
    window.addEventListener('keydown', (e) => {
      if (!codes.includes(e.code) || !active()) return;
      if (!e.repeat) this.onPress?.(e.code);
      this.down.add(e.code);
      e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
  }

  has(code) { return this.down.has(code); }
  any(...codes) { return codes.some((c) => this.down.has(c)); }
  clear() { this.down.clear(); }
}

// Обзор мышью, как в шутерах: указатель захватывается, движение мыши крутит yaw / pitch.
export class PointerLook {
  constructor(canvas, { sensitivity = 0.0023, maxPitch = 1.45 } = {}) {
    this.canvas = canvas;
    this.yaw = 0;
    this.pitch = 0;
    this.sensitivity = sensitivity;
    this.maxPitch = maxPitch;
    this.onUnlock = null; // указатель отпущен (Esc) — обычно это пауза
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.rotate(-e.movementX * this.sensitivity, -e.movementY * this.sensitivity);
    });
    this._wasLocked = false;
    document.addEventListener('pointerlockchange', () => {
      // событие приходит и при захвате, и при отказе — нас интересует только настоящая потеря захвата
      if (this._wasLocked && !this.locked) this.onUnlock?.();
      this._wasLocked = this.locked;
    });
  }

  get locked() { return document.pointerLockElement === this.canvas; }

  rotate(dYaw, dPitch) {
    this.yaw += dYaw;
    this.pitch = Math.min(this.maxPitch, Math.max(-this.maxPitch, this.pitch + dPitch));
  }

  // Только из обработчика пользовательского жеста.
  lock() {
    try {
      const p = this.canvas.requestPointerLock?.();
      p?.catch?.(() => {});
    } catch { /* браузер не дал захватить указатель — останутся стрелки */ }
  }

  unlock() {
    if (this.locked) document.exitPointerLock();
  }
}

const _stick = { x: 0, y: 0 };

// Стик контроллера: {x, y}, y > 0 — на себя. Мёртвая зона уже учтена.
// В раскладке xr-standard стик — оси 2 и 3 (0 и 1 — тачпад).
export function stick(ctrl, deadzone = 0.15) {
  _stick.x = _stick.y = 0;
  const axes = ctrl?.userData.source?.gamepad?.axes;
  if (!axes || axes.length < 2) return _stick;
  const i = axes.length >= 4 ? 2 : 0;
  const x = axes[i] || 0, y = axes[i + 1] || 0;
  const len = Math.hypot(x, y);
  if (len < deadzone) return _stick;
  const k = Math.min(1, (len - deadzone) / (1 - deadzone)) / len;
  _stick.x = x * k;
  _stick.y = y * k;
  return _stick;
}
