import * as THREE from 'three';
import { part, merge, clamp, lerp, smoothstep } from '../../engine/js/util.js';
import { TABLE, BALL, RACKET, GAME } from './config.js';
import { planShot, sample, makeBall, gauss, rnd, STEP } from './physics.js';
import { createRacket } from './racket.js';

// Соперник: фигурка на дальней стороне стола и её «голова».
// Он не жульничает с физикой: по прогнозу полёта выбирает, где встретить мяч, идёт туда ногами
// со своей скоростью, а удар рассчитывает так, чтобы мяч по законам той же физики упал в выбранную
// точку стола. Ошибки (разброс, непрочитанное вращение, не успел дойти) зависят от уровня.

const HL = TABLE.L / 2, HW = TABLE.W / 2;
const HOME_Z = -(HL + 0.6);
const Z_NEAR = -(HL + 0.14), Z_FAR = -(HL + 2.1), X_MAX = 2.4;  // где он может стоять
const Z_COMFORT = -(HL + 0.25);  // за этой линией бьёт, не дожидаясь верхней точки отскока
const Z_REACH = -(HL + 2.3);     // дальше мяч уже не догнать

const HIP = 0.86, SHOULDER = 0.5, SHOULDER_X = 0.2;   // высота таза, плечи над тазом, полуширина плеч
const UPPER = 0.28, FORE = 0.27, THIGH = 0.45, SHIN = 0.45;
const SKIN = 0xe0ac7e;

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _mid = new THREE.Vector3(), _end = new THREE.Vector3(), _k1 = new THREE.Vector3(), _k2 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _ball = makeBall(), _out = {};

// Цилиндр между двумя точками (геометрия — единичной высоты, основание в начале координат).
function limb(mesh, a, b, r) {
  _d.subVectors(b, a);
  const len = _d.length() || 1e-4;
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(UP, _d.divideScalar(len));
  mesh.scale.set(r, len, r);
}

// Двухзвенная конечность: от a тянется к target, сустав отгибается в сторону pole.
// Сустав кладётся в _mid, конец — в _end.
function ik(a, target, l1, l2, pole) {
  _k1.subVectors(target, a);
  const len = _k1.length() || 1e-4;
  const dist = clamp(len, Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.004);
  _k1.divideScalar(len);
  _end.copy(a).addScaledVector(_k1, dist);
  const x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  _k2.copy(pole).addScaledVector(_k1, -pole.dot(_k1));
  if (_k2.lengthSq() < 1e-6) _k2.set(0, 0, 1);
  _mid.copy(a).addScaledVector(_k1, x).addScaledVector(_k2.normalize(), h);
}

export class Npc {
  constructor(scene) {
    this.root = new THREE.Group();
    scene.add(this.root);

    const std = (color) => new THREE.MeshLambertMaterial({ color });
    this.shirt = std(0x3fa7d6);
    const skin = std(SKIN), dark = std(0x22252c);
    const seg = new THREE.CylinderGeometry(1, 0.86, 1, 8).translate(0, 0.5, 0);
    const mk = (mat) => { const m = new THREE.Mesh(seg, mat); this.root.add(m); return m; };

    // корпус с головой наклоняется как целое вокруг таза
    this.torso = new THREE.Group();
    this.root.add(this.torso);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, SHOULDER + 0.04, 10).translate(0, SHOULDER / 2 + 0.02, 0), this.shirt);
    body.scale.z = 0.62;
    const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.2, 10).translate(0, -0.04, 0), dark);
    hips.scale.z = 0.66;
    this.head = new THREE.Mesh(merge([
      part(new THREE.SphereGeometry(0.105, 16, 12), { y: 0.02, color: SKIN }),
      part(new THREE.SphereGeometry(0.11, 16, 8, 0, Math.PI * 2, 0, 1.25), { y: 0.03, z: -0.012, color: 0x2a1c12 }),
      part(new THREE.CylinderGeometry(0.108, 0.108, 0.026, 16), { y: 0.058, color: 0xffffff }),
      part(new THREE.SphereGeometry(0.013, 8, 6), { x: 0.038, y: 0.03, z: 0.096, color: 0x15161a }),
      part(new THREE.SphereGeometry(0.013, 8, 6), { x: -0.038, y: 0.03, z: 0.096, color: 0x15161a }),
      part(new THREE.CylinderGeometry(0.04, 0.045, 0.09, 8), { y: -0.11, color: SKIN }),
    ]), new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.head.position.y = SHOULDER + 0.17;
    this.torso.add(body, hips, this.head);

    this.arms = [0, 1].map(() => ({ up: mk(this.shirt), fore: mk(skin), hand: new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), skin) }));
    this.legs = [0, 1].map(() => ({ up: mk(dark), low: mk(skin), shoe: new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 0.24).translate(0, 0.035, 0.04), std(0xf2f2f2)) }));
    for (const a of this.arms) this.root.add(a.hand);
    for (const l of this.legs) this.root.add(l.shoe);

    this.racket = createRacket(0x1f1f24, 0xc8242b);
    this.root.add(this.racket);

    const blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.34, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    );
    blob.position.y = 0.013;
    this.root.add(blob);

    this.level = null;
    this.aside = false;                       // отойти в сторону (пока открыто меню)
    this.x = 0; this.z = HOME_Z; this.vx = 0; this.vz = 0;
    this.time = 0;
    this.feet = [{ p: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1 },
      { p: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1 }];
    this.blade = new THREE.Vector3();         // центр лопасти в мире
    this.bladeDir = new THREE.Vector3(0, 1, 0);
    this.normal = new THREE.Vector3(0, 0, 1);
    this.free = new THREE.Vector3();          // свободная рука
    this.contact = makeBall();
    this.swingDir = new THREE.Vector3();
    this.spinTop = 0; this.spinSide = 0;      // как игрок закрутил мяч последним ударом, рад/с
    this.reset();
  }

  setLevel(level) {
    this.level = level;
    this.shirt.color.set(level.shirt);
  }

  reset() {
    this.plan = null;
    this.follow = null;   // доводка ракетки после удара
    this.serve = null;
    this.tossT = 0;
    this.x = 0; this.z = HOME_Z; this.vx = this.vz = 0;
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i];
      f.p.set(this.x + (i ? 0.17 : -0.17), 0, this.z);
      f.t = 1;
    }
    this.blade.set(this.x - 0.3, 1.05, this.z + 0.3);
    this.free.set(this.x + 0.26, 0.98, this.z + 0.2);
  }

  // ------------------------------------------------------------------ голова

  relax() { this.plan = null; }

  // Игрок ударил по мячу: запомнить, как он его закрутил (+ топспин, - подрезка; боковое — вокруг вертикали).
  // Не прочитать соперник может только это вращение. То, которое мяч сам набирает на отскоке от стола
  // (а это под сотню рад/с даже у плоского удара), знакомо любому и ошибок не вызывает.
  noteSpin(ball) {
    const hv = Math.hypot(ball.vx, ball.vz) || 1;
    this.spinTop = (ball.wx * ball.vz - ball.wz * ball.vx) / hv;
    this.spinSide = ball.wy;
  }

  // Мяч летит к нам: выбрать, где его встретить и куда отправить.
  //   tr — прогноз полёта, win — отсчёты, в которые по мячу можно бить, ball — мяч сейчас.
  think(tr, win, ball, playerX) {
    this.plan = null;
    if (!win) return;
    let pick = -1, last = -1;
    for (let i = win[0] + Math.round(0.05 / STEP); i < win[1]; i++) {
      sample(tr, i, _ball);
      if (_ball.z < Z_REACH) break;
      if (_ball.y > 1.75 || _ball.y < TABLE.H - 0.25 || _ball.z > -0.2) continue;
      last = i;
      // лучший момент — верхняя точка после отскока; длинный мяч приходится брать на подъёме
      if (_ball.vy <= 0 || _ball.z <= Z_COMFORT) { pick = i; break; }
    }
    if (pick < 0) pick = last;
    if (pick < 0) return;
    const c = sample(tr, pick, this.contact, ball.t);

    // мяч удобнее справа от себя (он правша и стоит лицом к +Z, значит справа — это -X); слева — бэкхенд
    const fx = c.x + 0.36, bx = c.x - 0.14;
    const fore = Math.abs(fx - this.x) <= Math.abs(bx - this.x) + 0.3;
    this.plan = {
      t: c.t, fore, serve: false, shot: null,
      bodyX: clamp(fore ? fx : bx, -X_MAX, X_MAX),
      bodyZ: clamp(c.z - 0.42, Z_FAR, Z_NEAR),
      react: ball.t + this.level.reaction,
    };
    this.chooseShot(this.plan, c, playerX);
  }

  chooseShot(plan, c, playerX) {
    const L = this.level;
    let pace, top, margin = rnd(L.margin[0], L.margin[1]), depth = rnd(L.depth[0], L.depth[1]);
    if (c.y > TABLE.H + 0.36 && c.z > -(HL + 0.7) && Math.random() < L.smash) {
      // высокий мяч у стола — добить
      pace = L.pace[1] * 1.4; top = 30; margin = 0.03; depth = rnd(0.5, 0.85);
    } else if (Math.random() < L.chop) {
      pace = lerp(L.pace[0], L.pace[1], 0.25); top = L.top[0];
    } else {
      pace = rnd(L.pace[0], L.pace[1]); top = rnd(Math.max(0, L.top[0]), L.top[1]);
    }
    const span = (HW - 0.1) * L.wide;
    let tx = rnd(-span, span);
    if (Math.random() < L.away) {
      // подальше от игрока; если он по центру — в любой угол
      const s = Math.abs(playerX) > 0.15 ? -Math.sign(playerX) : Math.random() < 0.5 ? -1 : 1;
      tx = s * rnd(0.55, 1) * span;
    }
    const o = { pace, top, side: L.side * rnd(-1, 1), margin };
    if (!planShot(c, tx, depth * HL, o, _out)) {
      // так не выходит — просто перекинуть через сетку
      o.pace = L.pace[0]; o.top = 0; o.side = 0; o.margin = 0.08;
      if (!planShot(c, tx * 0.5, 0.6 * HL, o, _out)) return;
    }
    plan.shot = { vx: _out.vx, vy: _out.vy, vz: _out.vz, wx: _out.wx, wy: _out.wy, wz: _out.wz };
    this.swingDir.set(_out.vx, _out.vy * 0.5 + top * 0.012, _out.vz).normalize();
  }

  // --- подача

  beginServe() {
    this.plan = null;
    this.serve = { x: rnd(-0.3, 0.3), z: HOME_Z + 0.1, timer: GAME.npcServeWait + rnd(0, 0.7), tossed: false };
  }

  // Где лежит мяч на ладони перед подачей.
  holdPos(out) {
    out.x = this.free.x; out.y = this.free.y + 0.055; out.z = this.free.z;
    return out;
  }

  // Пора подбрасывать? (встал на место и выждал паузу)
  serveReady() {
    const s = this.serve;
    return !!s && !s.tossed && s.timer <= 0;
  }

  // Мяч подброшен: решить, где и как по нему ударить. tr — прогноз полёта подброшенного мяча.
  planServe(tr, ball) {
    const L = this.level, s = this.serve;
    s.tossed = true;
    this.tossT = 0.3;
    let total = 0;
    for (const sv of L.serves) total += sv.w;
    let k = Math.random() * total, sv = L.serves[0];
    for (const it of L.serves) { k -= it.w; if (k <= 0) { sv = it; break; } }
    // бить по опускающемуся мячу на высоте h над столом
    let pick = -1;
    for (let i = 0; i < tr.n; i++) {
      sample(tr, i, _ball);
      if (_ball.vy < 0 && _ball.y <= TABLE.H + sv.h) { pick = i; break; }
    }
    if (pick < 0) return;
    const c = sample(tr, pick, this.contact, ball.t);
    const sign = Math.random() < 0.5 ? -1 : 1;
    const tx = rnd(-1, 1) * sv.wide * (HW - 0.1), tz = rnd(sv.depth[0], sv.depth[1]) * HL;
    const o = { serve: true, top: sv.top, side: sv.side * sign, cork: sv.cork * sign, margin: rnd(sv.margin[0], sv.margin[1]) };
    this.plan = { t: c.t, fore: true, serve: true, shot: null, bodyX: this.x, bodyZ: this.z, react: 0 };
    if (!planShot(c, tx, tz, o, _out) && !planShot(c, tx * 0.4, 0.6 * HL, { serve: true, margin: 0.08 }, _out)) return;
    this.plan.shot = { vx: _out.vx, vy: _out.vy, vz: _out.vz, wx: _out.wx, wy: _out.wy, wz: _out.wz };
    this.swingDir.set(_out.vx, _out.vy * 0.4 + sv.top * 0.012, _out.vz).normalize();
  }

  // Каждый шаг физики: пришло время удара — бьём (или промахиваемся).
  tick(ball, game) {
    const p = this.plan;
    if (!p || ball.t < p.t - 1e-6) return;
    this.plan = null;
    if (p.serve) this.serve = null;
    const L = this.level, s = p.shot;
    this.follow = { t0: this.time, x: ball.x, y: ball.y, z: ball.z };
    // дотянулся ли: от плеча до мяча
    const stretch = Math.hypot(ball.x - (this.x - SHOULDER_X), ball.y - (HIP + SHOULDER), ball.z - this.z) / L.reach;
    const vin = Math.hypot(ball.vx, ball.vy, ball.vz);
    const hard = p.serve ? 0.5 : 1 + Math.max(0, stretch - 0.72) * 4 + (Math.max(0, vin - L.comfort) / L.comfort) * 1.5;
    if (!s || (!p.serve && (stretch > 1 || Math.random() < L.whiff * hard))) return;

    let vx = s.vx, vy = s.vy, vz = s.vz;
    if (!p.serve) {
      // непрочитанное вращение игрока: топспин уходит с ракетки вверх, подрезка — в сетку, боковое — вбок
      const unread = (1 - L.read) * BALL.r * 0.4;
      vy += this.spinTop * unread * rnd(0.5, 1.5);
      vx += this.spinSide * unread * rnd(0.5, 1.5);
    }
    // разброс: направление, высота, сила. Изредка удар срывается (slip): мяч задет, но летит куда попало —
    // так ошибаются на трудных мячах, а простые почти всегда возвращают
    const slip = !p.serve && Math.random() < L.slip * hard;
    const e = L.err * hard + (slip ? 0.3 : 0), yaw = gauss() * e, cs = Math.cos(yaw), sn = Math.sin(yaw);
    const sp = Math.hypot(vx, vy, vz), k = 1 + gauss() * e * 0.6;
    const rx = vx * cs - vz * sn, rz = vx * sn + vz * cs;
    vy += gauss() * e * sp * 0.5;
    game.npcHit(rx * k, vy * k, rz * k, s.wx, s.wy, s.wz);
  }

  // ------------------------------------------------------------------- тело

  update(dt, ball, ballActive) {
    const L = this.level, p = this.plan, s = this.serve;
    this.time += dt;

    // куда идти
    let tx = 0, tz = HOME_Z, speed = L.speed * 0.8;
    if (this.aside) { tx = 2.1; tz = HOME_Z - 0.5; speed = 2.2; }
    else if (p && !p.serve) {
      if (ball.t >= p.react) { tx = p.bodyX; tz = p.bodyZ; speed = L.speed; } else { tx = this.x; tz = this.z; }
    } else if (s) {
      tx = s.x; tz = s.z; speed = 1.6;
      if (Math.hypot(tx - this.x, tz - this.z) < 0.08) s.timer -= dt;
    }
    const dx = tx - this.x, dz = tz - this.z, dist = Math.hypot(dx, dz);
    const want = Math.min(speed, dist * 9), acc = speed * 9 * dt;
    const wx = dist > 1e-4 ? (dx / dist) * want : 0, wz = dist > 1e-4 ? (dz / dist) * want : 0;
    this.vx += clamp(wx - this.vx, -acc, acc);
    this.vz += clamp(wz - this.vz, -acc, acc);
    this.x = clamp(this.x + this.vx * dt, -X_MAX, X_MAX);
    this.z = clamp(this.z + this.vz * dt, Z_FAR, Z_NEAR);
    this.root.position.set(this.x, 0, this.z);

    // --- куда тянется ракетка (центр лопасти, в мире)
    const moving = Math.hypot(this.vx, this.vz);
    const bob = Math.sin(this.time * 5.5) * 0.012;
    const goal = _a.set(this.x - 0.3, 1.03 + bob, this.z + 0.32);
    const dirGoal = _b.set(-0.25, 0.9, 0.3);
    let rate = 14;
    if (p && p.shot) {
      const c = this.contact, tau = ball.t - p.t, side = p.fore ? -1 : 1;
      dirGoal.set(side * 0.62, 0.62, 0.12);
      _c.set(c.x, c.y, c.z);
      if (tau > -0.13) {
        // мах вперёд: в момент удара лопасть проходит точку встречи
        goal.copy(_c).addScaledVector(this.swingDir, 0.34 * (tau / 0.13));
        rate = 60;
      } else if (tau > -0.55) {
        // замах
        const k = smoothstep(-0.55, -0.2, tau);
        _c.addScaledVector(this.swingDir, -0.34).y -= 0.04;
        goal.lerp(_c, k);
        rate = 22;
      }
    } else if (this.follow) {
      const u = this.time - this.follow.t0, f = this.follow;
      if (u < 0.14) {
        goal.set(f.x, f.y, f.z).addScaledVector(this.swingDir, 0.1 + 0.36 * (u / 0.14));
        rate = 60;
      } else if (u > 0.45) this.follow = null;
    }
    if (p && p.shot) _c.set(this.swingDir.x, 0.1, Math.max(0.3, this.swingDir.z));
    else _c.set(0.15, 0.1, 1);
    this.normal.lerp(_c.normalize(), 1 - Math.exp(-dt * 12)).normalize();
    this.blade.lerp(goal, 1 - Math.exp(-dt * rate));
    this.bladeDir.lerp(dirGoal.normalize(), 1 - Math.exp(-dt * 12)).normalize();

    // --- свободная рука: держит мяч перед подачей и подбрасывает его
    this.tossT = Math.max(0, this.tossT - dt);
    const fg = _a.set(this.x + 0.27, 0.97 - bob, this.z + 0.18);
    if (s && !s.tossed) fg.set(this.x + 0.2, TABLE.H + 0.11, this.z + 0.42);
    else if (this.tossT > 0) fg.set(this.x + 0.2, TABLE.H + 0.32, this.z + 0.42);
    this.free.lerp(fg, 1 - Math.exp(-dt * (this.tossT > 0 ? 30 : 10)));

    this.pose(dt, ball, ballActive, moving);
  }

  // Расставляет части фигурки. Всё считается в координатах root (он стоит в (x, 0, z) без поворота).
  pose(dt, ball, ballActive, moving) {
    const ox = this.x, oz = this.z;
    const hipY = HIP - Math.min(0.07, moving * 0.03) + Math.sin(this.time * 5.5) * 0.008;

    // корпус клонится к мячу, когда рука не достаёт
    const hx = this.blade.x - ox, hy = this.blade.y, hz = this.blade.z - oz;
    const ex = hx + SHOULDER_X, ez = hz, flat = Math.hypot(ex, ez) || 1;
    const over = clamp(Math.hypot(ex, hy - hipY - SHOULDER, ez) - 0.5, 0, 0.45);
    const lx = (ex / flat) * over, lz = (ez / flat) * over;
    const t = this.torso;
    t.position.set(0, hipY, 0);
    t.rotation.set(lerp(t.rotation.x, 0.12 + lz / 0.6, 0.3), 0, lerp(t.rotation.z, -lx / 0.6, 0.3));
    if (ballActive) this.head.rotation.y = lerp(this.head.rotation.y, clamp(Math.atan2(ball.x - ox, ball.z - oz), -0.7, 0.7), 0.15);

    // руки: 0 — с ракеткой (справа, -X), 1 — свободная
    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i];
      const sh = _a.set(i ? SHOULDER_X : -SHOULDER_X, SHOULDER - 0.03, 0).applyEuler(t.rotation).add(t.position);
      const target = _b;
      if (i === 0) target.set(hx, hy, hz).addScaledVector(this.bladeDir, -RACKET.blade);
      else target.set(this.free.x - ox, this.free.y, this.free.z - oz);
      ik(sh, target, UPPER, FORE, _c.set(i ? 0.5 : -0.5, -1, -0.35));
      limb(arm.up, sh, _mid, 0.05);
      limb(arm.fore, _mid, _end, 0.04);
      arm.hand.position.copy(_end);
      if (i === 0) {
        // ракетка: рукоять в кисти, лопасть смотрит на игрока
        const y = _a.copy(this.bladeDir);
        const z = _b.copy(this.normal).addScaledVector(y, -this.normal.dot(y)).normalize();
        const x = _d.crossVectors(y, z);
        this.racket.quaternion.setFromRotationMatrix(_m.makeBasis(x, y, z));
        this.racket.position.copy(_end).addScaledVector(y, RACKET.blade);
      }
    }

    // ноги: ступни переставляются шагами вслед за телом
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i], other = this.feet[1 - i], leg = this.legs[i];
      const ix = ox + (i ? 0.17 : -0.17) + this.vx * 0.1, iz = oz + this.vz * 0.1;
      if (f.t >= 1 && other.t >= 1 && Math.hypot(ix - f.p.x, iz - f.p.z) > 0.2) {
        f.from.copy(f.p);
        f.t = 0;
      }
      if (f.t < 1) {
        f.t = Math.min(1, f.t + dt / 0.15);
        f.to.set(ix + this.vx * 0.08, 0, iz + this.vz * 0.08);
        f.p.lerpVectors(f.from, f.to, f.t);
        f.p.y = Math.sin(f.t * Math.PI) * 0.06;
      }
      const hip = _a.set(i ? 0.1 : -0.1, hipY - 0.06, 0);
      const ankle = _b.set(f.p.x - ox, f.p.y + 0.07, f.p.z - oz);
      ik(hip, ankle, THIGH, SHIN, _c.set(0, 0, 1));
      limb(leg.up, hip, _mid, 0.075);
      limb(leg.low, _mid, _end, 0.05);
      leg.shoe.position.set(_end.x, _end.y - 0.07, _end.z);
    }
  }
}
