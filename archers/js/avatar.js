import * as THREE from 'three';
import { createBow, ARROW_STYLES } from './bow.js';
import { part, merge } from '../../engine/js/util.js';
import { FONT } from '../../engine/js/ui3d.js';

// Другой игрок в сетевой игре: голова, туловище с ногами, две руки и лук. Позу он присылает сам,
// раз двадцать в секунду, — пакетом из POSE_LEN чисел (собирает его multi.js):
//   [0]      1 — вид пакета
//   [1..3]   голова (мир)            [4..7]   её поворот (кватернион)
//   [8..10]  рукоять лука            [11..14] поворот лука
//   [15..17] рука на тетиве          [18]     натяг, м
//   [19]     флаги (см. FLAG)        [20]     вид стрелы на тетиве (номер в STYLES)
//   [21, 22] скорость по x и z — по ней враги берут упреждение
//   [23]     сердечки
// Между пакетами фигура плавно догоняет последнюю присланную позу.
export const POSE_LEN = 24;
export const FLAG = { alive: 1, down: 2, synced: 4, bow: 8, hand: 16, loaded: 32 };
export const STYLES = Object.keys(ARROW_STYLES);

// цвета игроков по порядку: синий, оранжевый, зелёный, лиловый
export const PLAYER_COLORS = [0x2f8fe0, 0xf08a24, 0x38b56a, 0xc04fd0];

const SKIN = 0xe2b48c, CLOTH = 0xf1ede2, EYE = 0x15120f;
const SHOULDER_X = 0.27, SHOULDER_DROP = 0.27, ARM = 0.6, ARM_MAX = 0.9;

const torsoGeo = new THREE.BoxGeometry(0.42, 0.56, 0.24);
const legGeo = new THREE.BoxGeometry(0.14, 1, 0.16).translate(0, -0.5, 0);   // единичной длины, вниз от бедра
const armGeo = new THREE.BoxGeometry(0.1, 1, 0.1).translate(0, -0.5, 0);     // единичной длины, вниз от плеча
// голова в светлом капюшоне, лицом в +Z; начало координат — между глаз
const headGeo = (() => {
  const parts = [
    part(new THREE.SphereGeometry(0.14, 14, 10), { color: SKIN }),
    part(new THREE.BoxGeometry(0.034, 0.034, 0.02), { x: 0.05, y: 0.015, z: 0.13, color: EYE }),
    part(new THREE.BoxGeometry(0.034, 0.034, 0.02), { x: -0.05, y: 0.015, z: 0.13, color: EYE }),
    part(new THREE.SphereGeometry(0.158, 14, 8, 0, Math.PI * 2, 0, 1.85), { rx: -0.6, color: CLOTH }),
  ];
  const g = merge(parts);
  for (const p of parts) p.dispose();
  return g;
})();
const headMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const clothMat = new THREE.MeshLambertMaterial({ color: CLOTH });

const DOWN = new THREE.Vector3(0, -1, 0);
const TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);   // взгляд камеры (-Z) → лицо модели (+Z)
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class Avatar {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);

    this.mat = new THREE.MeshLambertMaterial({ color: PLAYER_COLORS[0] });
    this.body = new THREE.Group();
    this.torso = new THREE.Mesh(torsoGeo, this.mat);
    this.legL = new THREE.Mesh(legGeo, clothMat);
    this.legR = new THREE.Mesh(legGeo, clothMat);
    this.body.add(this.torso, this.legL, this.legR);
    this.head = new THREE.Mesh(headGeo, headMat);
    this.armBow = new THREE.Mesh(armGeo, this.mat);
    this.armDraw = new THREE.Mesh(armGeo, this.mat);
    this.bow = createBow();
    this.group.add(this.body, this.head, this.armBow, this.armDraw, this.bow.object);

    // метка над головой («P2»): по ней своих видно издалека и сквозь стены. Только в кооперативе.
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    this.tagCanvas = canvas;
    this.tagTex = new THREE.CanvasTexture(canvas);
    this.tagTex.colorSpace = THREE.SRGBColorSpace;
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.tagTex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    }));
    this.tag.renderOrder = 40;
    this.tag.scale.set(0.44, 0.22, 1);
    this.group.add(this.tag);

    // куда идти (последний пакет) и где сейчас
    this.tHead = new THREE.Vector3(0, -100, 0);
    this.tHeadQ = new THREE.Quaternion();
    this.tBow = new THREE.Vector3();
    this.tBowQ = new THREE.Quaternion();
    this.tHand = new THREE.Vector3();
    this.pos = new THREE.Vector3(0, -100, 0);
    this.hand = new THREE.Vector3();
    this.draw = 0;
    this.flags = 0;
    this.style = -1;
    this.yaw = 0;
    this.fresh = true;   // следующий пакет — первый после перерыва: встать на место сразу
    this.setSlot(0);
  }

  // Номер игрока: цвет одежды и надпись на метке.
  setSlot(i) {
    const color = PLAYER_COLORS[i % PLAYER_COLORS.length];
    this.mat.color.setHex(color);
    const c = this.tagCanvas.getContext('2d');
    c.clearRect(0, 0, 128, 64);
    c.font = `900 46px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineWidth = 9;
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(0,0,0,0.8)';
    c.strokeText(`P${i + 1}`, 64, 34);
    c.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    c.fillText(`P${i + 1}`, 64, 34);
    this.tagTex.needsUpdate = true;
  }

  // Пакет позы (см. выше).
  set(f) {
    this.tHead.set(f[1], f[2], f[3]);
    this.tHeadQ.set(f[4], f[5], f[6], f[7]);
    this.tBow.set(f[8], f[9], f[10]);
    this.tBowQ.set(f[11], f[12], f[13], f[14]);
    this.tHand.set(f[15], f[16], f[17]);
    this.draw = f[18];
    this.flags = f[19];
    if (f[20] !== this.style) {
      this.style = f[20];
      this.bow.setArrow(STYLES[this.style] || 'normal');
    }
  }

  // show — показывать ли фигуру; tag — и метку над ней.
  update(dt, show, tag) {
    this.group.visible = show;
    if (!show) {
      this.fresh = true;
      return;
    }
    const jump = this.fresh || this.pos.distanceToSquared(this.tHead) > 9;
    this.fresh = false;
    const k = jump ? 1 : 1 - Math.exp(-dt * 18);
    const p = this.pos.lerp(this.tHead, k);
    this.head.position.copy(p);
    this.head.quaternion.slerp(_q.copy(this.tHeadQ).multiply(TURN), k);

    // туловище стоит под головой и смотрит туда же, куда она (без наклонов); присел — ноги короче
    const f = _v.set(0, 0, -1).applyQuaternion(this.tHeadQ);
    if (Math.hypot(f.x, f.z) > 0.2) {
      const yaw = Math.atan2(-f.x, -f.z);
      let d = (yaw - this.yaw) % (Math.PI * 2);
      if (d > Math.PI) d -= Math.PI * 2;
      else if (d < -Math.PI) d += Math.PI * 2;
      this.yaw += d * k;
    }
    const hip = Math.max(0.15, p.y - 0.76);
    this.body.position.set(p.x, 0, p.z);
    this.body.rotation.y = this.yaw + Math.PI;
    this.torso.position.y = hip + 0.28;
    this.legL.position.set(0.1, hip, 0);
    this.legR.position.set(-0.1, hip, 0);
    this.legL.scale.y = this.legR.scale.y = hip;

    const bow = this.bow.object;
    const hasBow = !!(this.flags & FLAG.bow);
    bow.visible = hasBow;
    if (hasBow) {
      if (jump) bow.position.copy(this.tBow);
      else bow.position.lerp(this.tBow, k);
      bow.quaternion.slerp(this.tBowQ, k);
      this.bow.setDraw(this.draw);
      this.bow.arrow.visible = !!(this.flags & FLAG.loaded);
    }
    const hasHand = !!(this.flags & FLAG.hand);
    if (hasHand) {
      if (jump) this.hand.copy(this.tHand);
      else this.hand.lerp(this.tHand, k);
    }

    // руки: от плеч к луку и к тетиве; лук берёт то плечо, что к нему ближе
    const c = Math.cos(this.body.rotation.y), s = Math.sin(this.body.rotation.y), sy = p.y - SHOULDER_DROP;
    const left = _a.set(p.x + c * SHOULDER_X, sy, p.z - s * SHOULDER_X);
    const right = _b.set(p.x - c * SHOULDER_X, sy, p.z + s * SHOULDER_X);
    const bowLeft = !hasBow || left.distanceToSquared(bow.position) <= right.distanceToSquared(bow.position);
    this._arm(this.armBow, bowLeft ? left : right, hasBow ? bow.position : null);
    this._arm(this.armDraw, bowLeft ? right : left, hasHand ? this.hand : null);

    this.tag.visible = tag;
    if (tag) this.tag.position.set(p.x, p.y + 0.44, p.z);
  }

  // Рука от плеча from до точки to; to === null — просто висит.
  _arm(mesh, from, to) {
    mesh.position.copy(from);
    if (!to) {
      mesh.quaternion.identity();
      mesh.scale.y = ARM;
      return;
    }
    const d = _v.copy(to).sub(from);
    const len = d.length();
    if (len < 1e-3) return;
    mesh.quaternion.setFromUnitVectors(DOWN, d.divideScalar(len));
    mesh.scale.y = Math.min(len, ARM_MAX);
  }

  dispose() {
    this.group.removeFromParent();
    this.mat.dispose();
    this.tagTex.dispose();
    this.tag.material.dispose();
  }
}
