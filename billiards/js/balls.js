import * as THREE from 'three';
import { canvasTex } from '../../engine/js/util.js';
import { FONT } from '../../engine/js/ui3d.js';
import { TABLE, BALL, ballColor, isStripe } from './config.js';
import { POCKETS } from './physics.js';

// Шары на столе: модели с номерами, вращение по угловой скорости из физики, тени-пятна
// и короткая анимация падения в лузу.

const R = BALL.r, Y = TABLE.H + R;
const SINK = 0.3;   // сколько длится падение в лузу, с
const _axis = new THREE.Vector3(), _q = new THREE.Quaternion(), _dummy = new THREE.Object3D();

// Развёртка шара: цвет, белые кружки с номером на двух сторонах, у полосатых — белые «шапки».
function ballTexture(n) {
  return canvasTex(256, 128, (c, w, h) => {
    const color = ballColor(n);
    if (n === 0) {
      c.fillStyle = color;
      c.fillRect(0, 0, w, h);
      // красные точки — по ним видно, как крутится биток
      c.fillStyle = '#c8242b';
      for (const u of [0, 0.25, 0.5, 0.75, 1]) {
        c.beginPath();
        c.arc(u * w, h / 2, 5, 0, Math.PI * 2);
        c.fill();
      }
      c.fillRect(0, 0, w, 3);
      c.fillRect(0, h - 3, w, 3);
      return;
    }
    c.fillStyle = isStripe(n) ? '#f4f1e6' : color;
    c.fillRect(0, 0, w, h);
    if (isStripe(n)) {
      c.fillStyle = color;
      c.fillRect(0, h * 0.27, w, h * 0.46);
    }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `800 ${n > 9 ? 25 : 29}px ${FONT}`;
    for (const u of [0.25, 0.75]) {
      c.fillStyle = '#f7f4ea';
      c.beginPath();
      c.arc(u * w, h / 2, 19, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#111';
      c.fillText(String(n), u * w, h / 2 + 2);
    }
  }, { aniso: 8 });
}

export class BallsView {
  constructor(scene, count = 16) {
    this.group = new THREE.Group();
    scene.add(this.group);
    const geo = new THREE.SphereGeometry(R, 32, 20);
    this.meshes = [];
    this.sink = [];
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: ballTexture(i), roughness: 0.18, metalness: 0.05 }));
      m.visible = false;
      this.group.add(m);
      this.meshes.push(m);
      this.sink.push({ t: 0, x: 0, z: 0, px: 0, pz: 0 });
    }

    // тени: одно пятно на шар
    this.shadows = new THREE.InstancedMesh(
      new THREE.CircleGeometry(R * 1.35, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: canvasTex(64, 64, (c) => {
          const g = c.createRadialGradient(32, 32, 4, 32, 32, 32);
          g.addColorStop(0, 'rgba(0,0,0,0.75)');
          g.addColorStop(0.55, 'rgba(0,0,0,0.42)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          c.fillStyle = g;
          c.fillRect(0, 0, 64, 64);
        }),
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      }),
      count,
    );
    this.shadows.frustumCulled = false;
    this.shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.shadows);

    // кольцо вокруг битка, когда его можно переставить
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(R * 1.25, R * 1.55, 36).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }),
    );
    this.ring.visible = false;
    this.group.add(this.ring);
    // подсветка шаров, которые сейчас можно бить
    this.marks = new THREE.InstancedMesh(
      new THREE.RingGeometry(R * 1.12, R * 1.3, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x7dffb0, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }),
      count,
    );
    this.marks.frustumCulled = false;
    this.marks.count = 0;
    this.group.add(this.marks);
  }

  set visible(v) { this.group.visible = v; }

  // Новая партия: шары повёрнуты как попало.
  reset() {
    for (let i = 0; i < this.meshes.length; i++) {
      this.meshes[i].quaternion.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      this.sink[i].t = 0;
    }
  }

  // Шар id упал в лузу p — доиграть падение.
  drop(id, ball, p) {
    const s = this.sink[id];
    s.t = SINK;
    s.x = ball.x; s.z = ball.z;
    s.px = POCKETS[p].x; s.pz = POCKETS[p].z;
  }

  // Какие шары обвести (те, что можно бить первыми); пустой список — убрать.
  mark(balls, ids) {
    let n = 0;
    for (const id of ids) {
      const b = balls[id];
      if (!b?.on) continue;
      _dummy.position.set(b.x, TABLE.H + 0.0016, b.z);
      _dummy.updateMatrix();
      this.marks.setMatrixAt(n++, _dummy.matrix);
    }
    this.marks.count = n;
    this.marks.instanceMatrix.needsUpdate = true;
  }

  update(balls, dt, now, inHand) {
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i], m = this.meshes[i], s = this.sink[i];
      let shadow = false;
      if (b.on) {
        m.visible = true;
        m.position.set(b.x, Y, b.z);
        m.scale.setScalar(1);
        const w = Math.hypot(b.wx, b.wy, b.wz);
        if (w > 1e-3) m.quaternion.premultiply(_q.setFromAxisAngle(_axis.set(b.wx / w, b.wy / w, b.wz / w), w * dt));
        shadow = true;
      } else if (s.t > 0) {
        s.t -= dt;
        const k = 1 - Math.max(0, s.t) / SINK;
        m.position.set(s.x + (s.px - s.x) * k, Y - k * k * 0.075, s.z + (s.pz - s.z) * k);
        m.visible = s.t > 0;
      } else m.visible = false;
      _dummy.position.set(b.x, TABLE.H + 0.0012, b.z);
      _dummy.scale.setScalar(shadow ? 1 : 0);
      _dummy.updateMatrix();
      this.shadows.setMatrixAt(i, _dummy.matrix);
    }
    _dummy.scale.setScalar(1);
    this.shadows.instanceMatrix.needsUpdate = true;

    const cue = balls[0];
    this.ring.visible = !!inHand && cue.on;
    if (this.ring.visible) {
      this.ring.position.set(cue.x, TABLE.H + 0.002, cue.z);
      this.ring.scale.setScalar(1 + Math.sin(now * 5) * 0.08);
    }
  }
}
