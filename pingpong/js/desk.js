import * as THREE from 'three';
import { clamp, lerp } from '../../engine/js/util.js';
import { TABLE, RACKET } from './config.js';
import { sample, makeBall, gauss, STEP } from './physics.js';

// Игра на экране. Мышью ракетку не взмахнёшь, как рукой, поэтому здесь управление с помощью:
// ракетка ходит за курсором в вертикальной плоскости, куда прилетит мяч (игра сама подбирает её
// глубину, кольцо показывает точку встречи), а удар рассчитывается по движению мыши в момент касания:
//   быстрее движение — сильнее и глубже удар,   влево / вправо — направление,
//   вверх — топспин, вниз — подрезка,           попадание краем ракетки и резкий удар добавляют разброс.
// Летит мяч после этого по той же физике, что и в шлеме.

const HL = TABLE.L / 2, HW = TABLE.W / 2;
const REST_Z = HL + 0.12;
const ASSIST = 0.045;   // прибавка к радиусу ракетки — на экране глубину видно хуже

const _ball = makeBall();
const _v = { x: 0, y: 0 };

export class DeskPlayer {
  constructor(camera, racket, scene) {
    this.camera = camera;
    this.racket = racket;
    this.pointer = new THREE.Vector2(0, -0.2);
    this.history = [];                               // [t, x, y] — последние положения курсора
    this.ray = new THREE.Raycaster();
    this.pos = new THREE.Vector3(0.2, 1.0, REST_Z);   // центр лопасти
    this.zPlane = REST_Z;                            // плоскость, в которой встречаем мяч
    this.zShow = REST_Z;
    this.armed = false;
    this.swing = 0;
    this.serveSpot = new THREE.Vector3(-0.26, TABLE.H + 0.2, HL + 0.1);  // где мяч лежит перед подачей

    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.075, 0.09, 32),
      new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.75, depthTest: false, depthWrite: false, toneMapped: false, fog: false }),
    );
    this.marker.renderOrder = 20;
    this.marker.visible = false;
    scene.add(this.marker);
  }

  // Курсор: x, y в долях экрана -1..1, t — время в секундах.
  setPointer(x, y, t) {
    this.pointer.set(x, y);
    this.history.push([t, x, y]);
    while (this.history.length > 2 && t - this.history[0][0] > 0.09) this.history.shift();
  }

  // Скорость курсора в «высотах экрана в секунду» за последние ~80 мс.
  velocity(now) {
    const h = this.history;
    _v.x = _v.y = 0;
    if (h.length < 2 || now - h[h.length - 1][0] > 0.07) return _v;
    const a = h[0], b = h[h.length - 1], dt = Math.max(0.016, b[0] - a[0]);
    _v.x = ((b[1] - a[1]) / dt) * 0.5 * this.camera.aspect;
    _v.y = ((b[2] - a[2]) / dt) * 0.5;
    return _v;
  }

  reset() {
    this.plan(null);
    this.swing = 0;
  }

  // Мяч летит к игроку: выбрать плоскость встречи. tr — прогноз, win — отсчёты, когда можно бить.
  plan(tr, win) {
    this.armed = false;
    this.marker.visible = false;
    this.zPlane = REST_Z;
    if (!tr || !win) return;
    let pick = -1, last = -1;
    for (let i = win[0] + Math.round(0.04 / STEP); i < win[1]; i++) {
      sample(tr, i, _ball);
      if (_ball.y > 1.85 || _ball.y < TABLE.H - 0.15 || _ball.z < 0.3) continue;
      if (_ball.z > HL + 0.5) break;
      last = i;
      // верхняя точка после отскока, а длинный мяч — на подъёме за краем стола
      if (_ball.vy <= 0 || _ball.z >= HL + 0.35) { pick = i; break; }
    }
    if (pick < 0) pick = last;
    if (pick < 0) return;
    sample(tr, pick, _ball);
    this.zPlane = _ball.z;
    this.marker.position.set(_ball.x, _ball.y, _ball.z);
    this.marker.visible = true;
    this.armed = true;
  }

  // Шаг физики: мяч перелетел из pz. Возвращает задуманный удар или null.
  check(b, pz, game) {
    if (game.state === 'toss') {
      // подача: по опускающемуся мячу, когда ракетка его накрыла
      if (game.server !== 'player' || b.vy >= 0 || b.y < TABLE.H + 0.07) return null;
      const dx = b.x - this.pos.x, dy = b.y - this.pos.y;
      return Math.hypot(dx, dy) < RACKET.hit + ASSIST ? this.shot(b, true, Math.hypot(dx, dy)) : null;
    }
    if (game.state !== 'rally' || !this.armed || pz >= this.zPlane || b.z < this.zPlane) return null;
    this.armed = false;
    this.marker.visible = false;
    const d = Math.hypot(b.x - this.pos.x, b.y - this.pos.y);
    return d < RACKET.hit + ASSIST ? this.shot(b, false, d) : null;
  }

  shot(b, serve, miss) {
    const v = this.velocity(performance.now() / 1000);
    const p = clamp((Math.hypot(v.x, v.y) - 0.15) / 2.4, 0, 1);      // сила удара 0..1
    const off = miss / RACKET.hit;                                    // 0 — центром, 1 — краем
    const spin = Math.hypot(b.wx, b.wy, b.wz);
    const sigma = 0.02 + 0.08 * off * off + 0.07 * p * p + spin * 0.0004;
    const tx = clamp(b.x * 0.3 + v.x * 0.3, -(HW - 0.12), HW - 0.12) + gauss() * sigma;
    this.swing = 1;
    if (serve) {
      return {
        serve: true, tx, tz: -HL * (0.42 + 0.48 * p) + gauss() * sigma,
        top: clamp(v.y * 50, -110, 110), side: clamp(v.x * 60, -120, 120), margin: lerp(0.14, 0.025, p),
      };
    }
    return {
      tx, tz: -HL * (0.5 + 0.4 * p) + gauss() * sigma * 1.5,
      pace: 4.2 + 8.3 * p, top: clamp(v.y * 55, -110, 160), side: clamp(v.x * 25, -50, 50), margin: lerp(0.09, 0.03, p),
    };
  }

  // Раз в кадр: ракетка идёт за курсором в плоскости встречи.
  update(dt, game) {
    if (game.state === 'serve' || game.state === 'toss') {
      if (game.server === 'player') this.zPlane = this.serveSpot.z;
      else this.zPlane = REST_Z;
    }
    this.zShow = lerp(this.zShow, this.zPlane, 1 - Math.exp(-dt * 12));
    this.camera.updateMatrixWorld();
    this.ray.setFromCamera(this.pointer, this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    const k = d.z < -1e-4 ? (this.zShow - o.z) / d.z : 1;
    this.pos.set(clamp(o.x + d.x * k, -1.4, 1.4), clamp(o.y + d.y * k, 0.5, 1.9), this.zShow);

    const v = this.velocity(performance.now() / 1000);
    this.swing = Math.max(0, this.swing - dt * 5);
    const s = Math.sin((1 - this.swing) * Math.PI) * (this.swing > 0 ? 1 : 0);
    const r = this.racket;
    r.position.copy(this.pos);
    r.position.z -= s * 0.16;
    // красная накладка — к сопернику, рукоять вниз и вбок; лопасть «закрывается» при движении вверх
    r.rotation.set(clamp(-0.15 + v.y * 0.25, -0.7, 0.7) - s * 0.5, Math.PI + clamp(v.x * 0.2, -0.5, 0.5), 0.5);
    if (this.marker.visible) this.marker.material.opacity = 0.55 + Math.sin(performance.now() / 90) * 0.25;
  }
}
