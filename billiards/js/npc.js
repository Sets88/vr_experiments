import * as THREE from 'three';
import { part, merge, clamp, lerp } from '../../engine/js/util.js';
import { TABLE, BALL, HL, HW } from './config.js';
import { planShot } from './ai.js';
import { createCue, REACH } from './cue.js';

// Соперник: фигурка с кием. Ходит вокруг стола по «дорожке», встаёт за битком на линии удара,
// наклоняется, делает пару примерочных движений и бьёт. Что именно бить — решает ai.js.
// Пока ходит игрок, отходит на другую сторону стола, чтобы не мешать.

const R = BALL.r;
const EDGE_X = HW + TABLE.cushion + TABLE.rail, EDGE_Z = HL + TABLE.cushion + TABLE.rail;
const LX = EDGE_X + 0.45, LZ = EDGE_Z + 0.45;     // дорожка, по которой он ходит
const TX = EDGE_X + 0.2, TZ = EDGE_Z + 0.2;       // вплотную к столу: сюда он подступает для удара
const PERIM = 4 * (LX + LZ);
const SPEED = 1.5;

const HIP = 0.9, SHOULDER = 0.5, SHOULDER_X = 0.19;
const UPPER = 0.3, FORE = 0.28, THIGH = 0.46, SHIN = 0.46;
const SKIN = 0xe0ac7e;

const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, -1);
const _a = new THREE.Vector3(), _d = new THREE.Vector3(), _t = new THREE.Vector3(), _c = new THREE.Vector3();
const _mid = new THREE.Vector3(), _end = new THREE.Vector3(), _k1 = new THREE.Vector3(), _k2 = new THREE.Vector3();
const _pole = new THREE.Vector3(), _hand = new THREE.Vector3(), _dir = new THREE.Vector3(), _tip = new THREE.Vector3();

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

// Дорожка — прямоугольник; s — путь вдоль неё от угла (-LX, -LZ) по часовой, если смотреть сверху.
function trackPoint(s, out) {
  s = ((s % PERIM) + PERIM) % PERIM;
  if (s < 2 * LX) return out.set(-LX + s, 0, -LZ);
  s -= 2 * LX;
  if (s < 2 * LZ) return out.set(LX, 0, -LZ + s);
  s -= 2 * LZ;
  if (s < 2 * LX) return out.set(LX - s, 0, LZ);
  s -= 2 * LX;
  return out.set(-LX, 0, LZ - s);
}

function trackParam(x, z) {
  // ближайшая сторона прямоугольника
  const dx = LX - Math.abs(x), dz = LZ - Math.abs(z);
  const cx = clamp(x, -LX, LX), cz = clamp(z, -LZ, LZ);
  if (dz < dx) return z < 0 ? cx + LX : 2 * LX + 2 * LZ + (LX - cx);
  return x > 0 ? 2 * LX + (cz + LZ) : 4 * LX + 2 * LZ + (LZ - cz);
}

// Где луч из (x, z) по направлению (dx, dz) выходит из прямоугольника ±hx, ±hz.
function exitRect(x, z, dx, dz, hx, hz, out) {
  let t = Infinity;
  if (dx > 1e-9) t = Math.min(t, (hx - x) / dx); else if (dx < -1e-9) t = Math.min(t, (-hx - x) / dx);
  if (dz > 1e-9) t = Math.min(t, (hz - z) / dz); else if (dz < -1e-9) t = Math.min(t, (-hz - z) / dz);
  if (!Number.isFinite(t)) t = 0;
  return out.set(x + dx * t, 0, z + dz * t);
}

export class Npc {
  constructor(scene) {
    this.root = new THREE.Group();
    this.root.visible = false;
    scene.add(this.root);

    const std = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0 });
    this.shirt = std(0x3fa7d6);
    const skin = std(SKIN), dark = std(0x22252c);
    const seg = new THREE.CylinderGeometry(1, 0.86, 1, 8).translate(0, 0.5, 0);
    const mk = (mat) => { const m = new THREE.Mesh(seg, mat); this.root.add(m); return m; };

    // корпус с головой наклоняется как целое вокруг таза; лицо смотрит в +Z
    this.torso = new THREE.Group();
    this.root.add(this.torso);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, SHOULDER + 0.04, 10).translate(0, SHOULDER / 2 + 0.02, 0), this.shirt);
    body.scale.z = 0.62;
    const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.2, 10).translate(0, -0.04, 0), dark);
    hips.scale.z = 0.66;
    this.head = new THREE.Mesh(merge([
      part(new THREE.SphereGeometry(0.105, 16, 12), { y: 0.02, color: SKIN }),
      part(new THREE.SphereGeometry(0.11, 16, 8, 0, Math.PI * 2, 0, 1.25), { y: 0.03, z: -0.012, color: 0x2a1c12 }),
      part(new THREE.SphereGeometry(0.013, 8, 6), { x: 0.038, y: 0.03, z: 0.096, color: 0x15161a }),
      part(new THREE.SphereGeometry(0.013, 8, 6), { x: -0.038, y: 0.03, z: 0.096, color: 0x15161a }),
      part(new THREE.CylinderGeometry(0.04, 0.045, 0.09, 8), { y: -0.11, color: SKIN }),
    ]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
    this.head.position.y = SHOULDER + 0.17;
    this.torso.add(body, hips, this.head);

    this.arms = [0, 1].map(() => ({ up: mk(this.shirt), fore: mk(skin), hand: new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), skin) }));
    this.legs = [0, 1].map(() => ({ up: mk(dark), low: mk(dark), shoe: new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 0.24).translate(0, 0.035, 0.04), std(0x2b2b30)) }));
    for (const a of this.arms) this.root.add(a.hand);
    for (const l of this.legs) this.root.add(l.shoe);

    const blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.34, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    );
    blob.position.y = 0.013;
    this.root.add(blob);

    // кий живёт в мире, а не в фигурке: его положение задаётся линией удара
    this.cue = createCue(0xd9b77a, 0x4a1f1f);
    this.cue.visible = false;
    scene.add(this.cue);

    this.mats = [];
    this.root.traverse((o) => { if (o.material && !this.mats.includes(o.material) && o !== blob) this.mats.push(o.material); });
    this.mats.push(this.cue.material);
    this.opacity = 1;
    this.level = null;
    this.reset();
  }

  // Прозрачность фигурки: на экране он не должен заслонять стол, когда стоит перед камерой.
  fade(opacity) {
    if (Math.abs(opacity - this.opacity) < 0.01) return;
    this.opacity = opacity;
    for (const m of this.mats) {
      m.transparent = opacity < 1;
      m.opacity = opacity;
      m.depthWrite = opacity >= 1;
      m.needsUpdate = true;
    }
  }

  setLevel(level) {
    this.level = level;
    this.shirt.color.set(level.shirt);
  }

  set visible(v) {
    this.root.visible = v;
    this.cue.visible = v;
  }

  reset() {
    this.state = 'wait';        // wait — ждёт своего хода, think, walk, aim, follow — доводка после удара
    this.s = trackParam(-LX, -0.6);   // где он на дорожке
    this.goal = this.s;
    this.yaw = Math.PI / 2;     // куда смотрит: (sin, cos)
    this.pose = 0;              // 0 — стоит прямо, 1 — в стойке над столом
    this.step = 0;              // 0 — на дорожке, 1 — подступил к столу
    this.walk = 0;              // фаза шага
    this.moving = 0;
    this.plan = null;
    this.gen = null;
    this.shot = null;
    this.t = 0;
    this.pull = 0;              // на сколько кий отведён от битка
    this.aim = { x: 0, z: 0, dx: 0, dz: -1 };
    this.waitGoalSet = false;
  }

  // Начать ход: balls — стол, ctx — что можно бить (см. ai.js).
  begin(balls, ctx) {
    this.gen = planShot(balls, ctx, this.level);
    this.shot = null;
    this.state = 'think';
    this.t = 0;
  }

  // Отойти и ждать (ходит игрок).
  wait() {
    if (this.state === 'follow') return;   // доиграет удар и отойдёт сам
    this.state = 'wait';
    this.waitGoalSet = false;
  }

  // Раз в кадр. game — чтобы поставить биток с руки; head — где игрок. Возвращает удар в тот кадр, когда бьёт.
  update(dt, game, head) {
    let out = null;
    const cueBall = game.balls[0];
    this.t += dt;

    if (this.state === 'think') {
      // считает понемногу: не дольше пары миллисекунд за кадр
      const until = performance.now() + 2.5;
      while (!this.shot && performance.now() < until) {
        const r = this.gen.next();
        if (r.done) this.shot = r.value;
      }
      if (this.shot && this.t >= this.level.think) {
        if (this.shot.place) game.placeCue(this.shot.place.x, this.shot.place.z, true);
        this.aim.x = cueBall.x; this.aim.z = cueBall.z;
        this.aim.dx = this.shot.dx; this.aim.dz = this.shot.dz;
        exitRect(cueBall.x, cueBall.z, -this.shot.dx, -this.shot.dz, LX, LZ, _a);
        this.goal = trackParam(_a.x, _a.z);
        this.state = 'walk';
        this.t = 0;
      }
    } else if (this.state === 'walk') {
      if (this._arrived() && this.t > 0.3) {
        this.state = 'aim';
        this.t = 0;
      }
    } else if (this.state === 'aim') {
      // подступить и наклониться, две примерки, замах, удар
      const T0 = 0.75, SW = 0.62, n = 2, T1 = T0 + SW * n, BACK = 0.34, HIT = 0.085;
      if (this.t < T0) this.pull = 0.02;
      else if (this.t < T1) this.pull = 0.02 + 0.1 * Math.sin(((this.t - T0) / SW) * Math.PI) ** 2;
      else if (this.t < T1 + BACK) this.pull = 0.02 + 0.17 * Math.sin((((this.t - T1) / BACK) * Math.PI) / 2);
      else if (this.t < T1 + BACK + HIT) this.pull = 0.19 * (1 - (this.t - T1 - BACK) / HIT);
      else {
        out = this.shot;
        this.state = 'follow';
        this.t = 0;
      }
    } else if (this.state === 'follow') {
      this.pull = Math.max(-0.07, this.pull - dt * 1.5);
      if (this.t > 0.7) {
        this.state = 'wait';
        this.waitGoalSet = false;
      }
    } else if (this.state === 'wait') {
      this.pull = 0.02;
      // встать на дорожку с той стороны стола, где игрока нет
      if (head && (!this.waitGoalSet || this._nearHead(head))) {
        const l = Math.hypot(head.x, head.z);
        if (l > 0.3) exitRect(0, 0, -head.x / l, -head.z / l, LX, LZ, _a);
        else _a.set(-LX, 0, 0);
        this.goal = trackParam(_a.x, _a.z);
        this.waitGoalSet = true;
      }
    }

    const posed = this.state === 'aim' || this.state === 'follow';
    const k = 1 - Math.exp(-dt * 5);
    this.pose = lerp(this.pose, posed ? 1 : 0, k);
    this.step = lerp(this.step, posed ? 1 : 0, k);

    // идти по дорожке к цели короткой дорогой; пока не выпрямился — стоит
    let ds = ((this.goal - this.s) % PERIM + PERIM * 1.5) % PERIM - PERIM / 2;
    this.moving = 0;
    if (Math.abs(ds) > 0.02 && this.pose < 0.25) {
      const mv = clamp(ds, -SPEED * dt, SPEED * dt);
      this.s += mv;
      this.walk += Math.abs(mv) * 4.2;
      this.moving = Math.sign(mv);
    }
    trackPoint(this.s, _a);
    let x = _a.x, z = _a.z, yaw;
    if (posed || (this.state === 'walk' && this._arrived())) {
      yaw = Math.atan2(this.aim.dx, this.aim.dz);
      // к столу — по линии удара, и на полшага влево от неё: кий идёт у правого бедра
      exitRect(this.aim.x, this.aim.z, -this.aim.dx, -this.aim.dz, TX, TZ, _t);
      x = lerp(x, _t.x + this.aim.dz * 0.17, this.step);
      z = lerp(z, _t.z - this.aim.dx * 0.17, this.step);
    } else if (this.moving) {
      trackPoint(this.s + this.moving * 0.3, _t);
      yaw = Math.atan2(_t.x - _a.x, _t.z - _a.z);
    } else yaw = Math.atan2(-x, -z);   // стоит лицом к столу
    const dy = ((yaw - this.yaw) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    this.yaw += dy * (1 - Math.exp(-dt * 7));

    this._draw(x, z, cueBall);
    return out;
  }

  _arrived() {
    const ds = ((this.goal - this.s) % PERIM + PERIM * 1.5) % PERIM - PERIM / 2;
    return Math.abs(ds) < 0.03;
  }

  _nearHead(head) {
    trackPoint(this.goal, _c);
    return Math.hypot(_c.x - head.x, _c.z - head.z) < 1.3;
  }

  _draw(x, z, cueBall) {
    const root = this.root, p = this.pose;
    root.position.set(x, 0, z);
    root.rotation.y = this.yaw;
    root.updateMatrixWorld(true);

    const hipY = lerp(HIP, 0.8, p), tilt = lerp(0.04, 1.02, p);
    this.torso.position.set(0, hipY, lerp(0, -0.06, p));
    this.torso.rotation.x = tilt;
    this.head.rotation.x = -tilt * 0.72;

    // кий и кисти — в мире, потом переводятся в систему фигурки
    const d = this.aim;
    _dir.set(d.dx, -0.1, d.dz).normalize();                                        // кий чуть наклонён к столу
    _tip.set(d.x, TABLE.H + R, d.z).addScaledVector(_dir, -(R + this.pull));
    const idleHand = _a.set(-0.27, 0.98, 0.14).applyMatrix4(root.matrixWorld);     // стоя кий держит вертикально у ноги
    _hand.copy(_tip).addScaledVector(_dir, -REACH).lerp(idleHand, 1 - p);
    _dir.lerp(UP, 1 - p).normalize();
    if (p < 0.5) _hand.y = lerp(0.42, _hand.y, p * 2);                             // турняк стоит на полу
    this.cue.position.copy(_hand);
    this.cue.quaternion.setFromUnitVectors(FWD, _dir);

    const local = (v) => root.worldToLocal(v);
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;   // 0 — правая рука (кий), 1 — левая (мост); лицо в +Z, значит правая сторона — это -X
      const arm = this.arms[i];
      _c.set(s * SHOULDER_X, SHOULDER - 0.04, 0).applyAxisAngle(_k1.set(1, 0, 0), tilt).add(this.torso.position);
      const sh = _t.copy(_c);
      let target;
      if (i === 0) {
        // стоя рука держит кий повыше турняка
        target = _a.copy(_hand);
        if (p < 0.5) target.y = lerp(0.98, target.y, p * 2);
        local(target);
      } else {
        target = _a.copy(_tip).addScaledVector(_dir, -0.22);
        target.y = TABLE.H + 0.03;
        local(target).lerp(_k2.set(0.25, hipY - 0.12, 0.06), 1 - p);
      }
      _pole.set(s * 0.5, -1, -0.5);
      ik(sh, target, UPPER, FORE, _pole);
      limb(arm.up, sh, _mid, 0.052);
      limb(arm.fore, _mid, _end, 0.042);
      arm.hand.position.copy(_end);
    }

    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, leg = this.legs[i];
      const ph = this.walk + (i ? Math.PI : 0), amt = this.moving ? 1 : 0;
      // в стойке левая нога впереди, правая сзади
      const fz = lerp(Math.sin(ph) * 0.2 * amt, i ? 0.2 : -0.24, p);
      const fy = Math.max(0, Math.cos(ph)) * 0.06 * amt * (1 - p);
      const foot = _a.set(s * 0.12, fy, fz);
      const hip = _t.set(s * 0.1, hipY - 0.04, lerp(0, -0.06, p));
      ik(hip, _c.copy(foot).setY(fy + 0.08), THIGH, SHIN, _pole.set(0, 0, 1));
      limb(leg.up, hip, _mid, 0.075);
      limb(leg.low, _mid, _end, 0.058);
      leg.shoe.position.copy(foot);
    }
  }
}
