import * as THREE from 'three';
import { part, merge, clamp, lerp, rng } from '../../engine/js/util.js';
import { BODY as B } from './config.js';

// Фигура бойца: тело из простых частей, лицо и торс нарисованы на canvas (у каждого соперника свои),
// руки и ноги ставятся обратной кинематикой. Сам боец ничего не решает — куда тянуть перчатки, как стоять
// и куда идти, задаёт Brain (brain.js); здесь только поза, ссадины и тела столкновений.
//
// Своё пространство бойца: он стоит в начале координат лицом к +Z, правая рука — на стороне -X.
// Индексы рук и ног: 0 — правая, 1 — левая.
//
// Ссадины рисуются не на самой текстуре лица, а на прозрачной оболочке поверх головы и торса: её текстура
// маленькая и без мип-уровней, так что обновить её после удара почти ничего не стоит.

const PI = Math.PI;
const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _k1 = new THREE.Vector3(), _k2 = new THREE.Vector3();
const _mid = new THREE.Vector3(), _end = new THREE.Vector3();
const _col = new THREE.Color();

const HEAD_W = 1024, HEAD_H = 512, CHEST_W = 512, CHEST_H = 256, MARK_W = 512, MARK_H = 256;
const CHEST_LEN = B.chest + 0.06;   // высота «бочки» торса

// Цилиндр между двумя точками (геометрия — единичной высоты, основание в начале координат).
function limb(mesh, a, b, r) {
  _d.subVectors(b, a);
  const len = _d.length() || 1e-4;
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(UP, _d.divideScalar(len));
  mesh.scale.set(r, len, r);
}

// Двухзвенная конечность: от a тянется к target, сустав отгибается в сторону pole.
// Сустав кладётся в _mid, конец — в _end (он не дальше, чем дотягивается рука).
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

// Перчатка: ось +Y смотрит от запястья к костяшкам, центр ударной части — в начале координат.
// Цвет задаёт материал; манжета темнее за счёт цвета вершин.
let _gloveGeo = null;
export function createGlove(color) {
  if (!_gloveGeo) {
    _gloveGeo = merge([
      part(new THREE.SphereGeometry(1, 16, 12), { sx: 0.074, sy: 0.092, sz: 0.08, color: 0xffffff }),
      part(new THREE.SphereGeometry(1, 10, 8), { sx: 0.03, sy: 0.05, sz: 0.034, x: 0.06, y: -0.012, z: 0.02, rz: 0.25, color: 0xe2e2e2 }),
      part(new THREE.CylinderGeometry(0.05, 0.056, 0.085, 12), { y: -0.118, color: 0x4d4d4d }),
      part(new THREE.CylinderGeometry(0.058, 0.058, 0.018, 12), { y: -0.152, color: 0xffffff }),
    ]);
  }
  return new THREE.Mesh(_gloveGeo, new THREE.MeshLambertMaterial({ color, vertexColors: true }));
}

const css = (hex, k = 1) => {
  _col.set(hex);
  return `rgb(${Math.round(_col.r * 255 * k)},${Math.round(_col.g * 255 * k)},${Math.round(_col.b * 255 * k)})`;
};
const rgba = (hex, a, k = 1) => {
  _col.set(hex);
  return `rgba(${Math.round(_col.r * 255 * k)},${Math.round(_col.g * 255 * k)},${Math.round(_col.b * 255 * k)},${a})`;
};

// ------------------------------------------------------------------ лицо

// Развёртка головы: по горизонтали — вокруг головы (лицо на четверти ширины), по вертикали — от макушки к шее.
// Справа на холсте — то, что зритель видит справа, стоя лицом к бойцу.
function paintHead(c, look) {
  const W = HEAD_W, H = HEAD_H, k = W / 360, cx = W / 4;
  const X = (deg) => cx + deg * k, Y = (deg) => deg * k;
  const hair = look.hair.color, dark = css(look.skin, 0.42);

  c.globalAlpha = 1;
  c.fillStyle = css(look.skin);
  c.fillRect(0, 0, W, H);
  const shade = c.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0.4, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.22)');
  c.fillStyle = shade;
  c.fillRect(0, 0, W, H);
  // скулы и глазницы — немного объёма
  c.fillStyle = 'rgba(0,0,0,0.07)';
  for (const s of [-1, 1]) {
    c.beginPath(); c.ellipse(X(s * 17), Y(80), 34, 20, 0, 0, 7); c.fill();
    c.beginPath(); c.ellipse(X(s * 38), Y(108), 30, 44, 0, 0, 7); c.fill();
  }

  // борода и щетина
  const jaw = (alpha) => {
    c.fillStyle = rgba(hair, alpha, 0.9);
    c.beginPath(); c.ellipse(X(0), Y(132), 66 * k, 30 * k, 0, 0, 7); c.fill();
    c.beginPath(); c.ellipse(X(0), Y(108), 15 * k, 5 * k, 0, 0, 7); c.fill();
  };
  if (look.beard === 'stubble') jaw(0.2);
  else if (look.beard === 'full') jaw(0.93);
  else if (look.beard === 'goatee') {
    c.fillStyle = rgba(hair, 0.92, 0.9);
    c.beginPath(); c.ellipse(X(0), Y(124), 14 * k, 12 * k, 0, 0, 7); c.fill();
  }
  if (look.beard === 'moustache' || look.beard === 'goatee') {
    c.strokeStyle = rgba(hair, 0.95, 0.9);
    c.lineWidth = 10;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(X(-11), Y(109.5)); c.quadraticCurveTo(X(0), Y(105.5), X(11), Y(109.5)); c.stroke();
  }

  // рот: сжатые губы уголками вниз
  c.lineCap = 'round';
  c.strokeStyle = dark;
  c.lineWidth = 5;
  c.beginPath(); c.moveTo(X(-10.5), Y(114.5)); c.quadraticCurveTo(X(0), Y(111.5), X(10.5), Y(114.5)); c.stroke();
  c.strokeStyle = 'rgba(255,255,255,0.1)';
  c.lineWidth = 6;
  c.beginPath(); c.moveTo(X(-7), Y(117.5)); c.quadraticCurveTo(X(0), Y(116.5), X(7), Y(117.5)); c.stroke();

  // нос (сам он объёмный): ноздри и тень переносицы
  c.fillStyle = 'rgba(0,0,0,0.42)';
  for (const s of [-1, 1]) { c.beginPath(); c.ellipse(X(s * 3.6), Y(101.5), 5, 3.4, 0, 0, 7); c.fill(); }
  c.strokeStyle = 'rgba(0,0,0,0.1)';
  c.lineWidth = 5;
  for (const s of [-1, 1]) { c.beginPath(); c.moveTo(X(s * 4.5), Y(80)); c.lineTo(X(s * 6), Y(98)); c.stroke(); }

  // глаза
  for (const s of [-1, 1]) {
    const ex = X(s * 17), ey = Y(81);
    c.fillStyle = '#f1ece6';
    c.beginPath(); c.ellipse(ex, ey, 18, 8.5, 0, 0, 7); c.fill();
    c.fillStyle = css(look.eyes);
    c.beginPath(); c.arc(ex, ey, 7.2, 0, 7); c.fill();
    c.fillStyle = '#0b0b0d';
    c.beginPath(); c.arc(ex, ey, 3.4, 0, 7); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.8)';
    c.beginPath(); c.arc(ex + 2.5, ey - 2.5, 1.5, 0, 7); c.fill();
    c.strokeStyle = dark;
    c.lineWidth = 3.5;
    c.beginPath(); c.ellipse(ex, ey, 18.5, 9, 0, PI, PI * 2); c.stroke();
  }
  // брови: внутренний край ниже — хмурый взгляд
  c.strokeStyle = css(hair, 0.85);
  c.lineWidth = 7 * look.brow;
  for (const s of [-1, 1]) {
    c.beginPath(); c.moveTo(X(s * 7.5), Y(73.5)); c.quadraticCurveTo(X(s * 17), Y(68.5), X(s * 27), Y(71)); c.stroke();
  }

  // волосы: линия роста высоко надо лбом, у висков спускается к ушам, сзади — до шеи
  const style = look.hair.style;
  if (style === 'bald') return;
  const line = (x, lift) => {
    let d = Math.abs(x - cx) / k;
    if (d > 180) d = 360 - d;
    const side = style === 'top' ? 58 : d < 35 ? 49 : d < 80 ? lerp(49, 79, (d - 35) / 45) : d < 100 ? lerp(79, 97, (d - 80) / 20) : 100;
    return Y((d < 35 ? Math.min(side, 49) : side) - lift);
  };
  const cap = (lift, alpha) => {
    c.fillStyle = rgba(hair, alpha);
    c.beginPath();
    c.moveTo(0, 0);
    for (let x = 0; x <= W; x += 8) c.lineTo(x, line(x, lift));
    c.lineTo(W, 0);
    c.closePath();
    c.fill();
  };
  if (style === 'top') {
    // выбритые виски и затылок под шапкой волос
    c.fillStyle = rgba(hair, 0.28);
    c.beginPath();
    c.moveTo(0, 0);
    for (let x = 0; x <= W; x += 8) {
      let d = Math.abs(x - cx) / k;
      if (d > 180) d = 360 - d;
      c.lineTo(x, Y(d < 40 ? 58 : d < 80 ? lerp(58, 80, (d - 40) / 40) : d < 100 ? lerp(80, 97, (d - 80) / 20) : 100));
    }
    c.lineTo(W, 0);
    c.closePath();
    c.fill();
  }
  const a = style === 'buzz' ? 0.5 : 1;
  cap(-2.5, a * 0.4);
  cap(0, a);
}

// ------------------------------------------------------------------ торс

// Развёртка торса: по горизонтали — вокруг (грудь посередине холста, спина на краях), сверху — плечи, снизу — пояс.
function paintChest(c, look) {
  const W = CHEST_W, H = CHEST_H, cx = W / 2;
  c.globalAlpha = 1;
  c.fillStyle = css(look.skin);
  c.fillRect(0, 0, W, H);
  // бока темнее — торс кажется круглее
  for (const x of [W / 4, (W * 3) / 4]) {
    const g = c.createLinearGradient(x - 70, 0, x + 70, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(x - 70, 0, 140, H);
  }

  if (!look.top) {
    c.strokeStyle = 'rgba(0,0,0,0.2)';
    c.lineCap = 'round';
    c.lineWidth = 4;
    for (const s of [-1, 1]) {   // грудные мышцы
      c.beginPath(); c.moveTo(cx + s * 6, 108); c.quadraticCurveTo(cx + s * 44, 126, cx + s * 78, 92); c.stroke();
    }
    c.lineWidth = 3;
    c.beginPath(); c.moveTo(cx, 60); c.lineTo(cx, 226); c.stroke();
    for (const y of [146, 176, 204]) {   // пресс
      c.beginPath(); c.moveTo(cx - 30, y); c.lineTo(cx + 30, y); c.stroke();
    }
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.beginPath(); c.ellipse(cx, 228, 3, 4.5, 0, 0, 7); c.fill();
    for (const s of [-1, 1]) { c.beginPath(); c.arc(cx + s * 46, 104, 3.2, 0, 7); c.fill(); }
    // лопатки и позвоночник на спине
    c.strokeStyle = 'rgba(0,0,0,0.14)';
    for (const x of [0, W]) { c.beginPath(); c.moveTo(x, 40); c.lineTo(x, 240); c.stroke(); }

    if (look.tattoo) {
      c.strokeStyle = c.fillStyle = 'rgba(24,40,58,0.72)';
      c.lineWidth = 4;
      const tx = cx + (look.tattoo === 2 ? -44 : 44), ty = 82;
      if (look.tattoo === 1) {   // звезда
        c.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 ? 7 : 17, a = -PI / 2 + (i * PI) / 5;
          c.lineTo(tx + Math.cos(a) * r, ty + Math.sin(a) * r);
        }
        c.closePath(); c.fill();
      } else if (look.tattoo === 2) {   // полосы
        for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(tx - 20, ty - 12 + i * 9); c.quadraticCurveTo(tx, ty - 22 + i * 9, tx + 20, ty - 10 + i * 9); c.stroke(); }
      } else {   // крест в круге
        c.beginPath(); c.arc(tx, ty, 16, 0, 7); c.stroke();
        c.beginPath(); c.moveTo(tx, ty - 11); c.lineTo(tx, ty + 11); c.moveTo(tx - 8, ty - 3); c.lineTo(tx + 8, ty - 3); c.stroke();
      }
    }
    return;
  }

  // майка: вырезы горловины (спереди глубже) и пройм, кант по вырезам, вставки по бокам
  const top = look.top;
  c.fillStyle = css(top.color);
  c.fillRect(0, 0, W, H);
  c.fillStyle = css(top.trim);
  c.fillRect(W / 4 - 9, 96, 18, H);
  c.fillRect((W * 3) / 4 - 9, 96, 18, H);
  c.fillRect(0, H - 14, W, 14);
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.18)');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  const cut = (x, rx, ry) => {
    c.fillStyle = css(look.skin);
    c.beginPath(); c.ellipse(x, 0, rx, ry, 0, 0, 7); c.fill();
    c.strokeStyle = css(top.trim);
    c.lineWidth = 6;
    c.beginPath(); c.ellipse(x, 0, rx, ry, 0, 0, 7); c.stroke();
  };
  cut(cx, 44, 58);
  cut(0, 40, 30); cut(W, 40, 30);
  cut(W / 4, 40, 84); cut((W * 3) / 4, 40, 84);
}

// Ссадина: красное пятно с тёмными царапинами. sx — растяжение по горизонтали (у макушки и шеи развёртка шире).
function paintMark(c, x, y, r, sx, strength, R) {
  const n = 3 + Math.round(strength * 3);
  for (let i = 0; i < n; i++) {
    const ox = (R() - 0.5) * r * 1.1 * sx, oy = (R() - 0.5) * r * 1.1, rr = r * (0.45 + R() * 0.6);
    c.save();
    c.translate(x + ox, y + oy);
    c.scale(sx, 1);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, rr);
    const a = 0.22 + strength * 0.3;
    g.addColorStop(0, `rgba(168,22,30,${a})`);
    g.addColorStop(0.55, `rgba(120,24,64,${a * 0.6})`);
    g.addColorStop(1, 'rgba(90,20,70,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(0, 0, rr, 0, 7); c.fill();
    c.restore();
  }
  c.strokeStyle = `rgba(118,8,14,${0.5 + strength * 0.4})`;
  c.lineWidth = 1.6;
  c.lineCap = 'round';
  const ang = R() * PI, m = 2 + Math.round(strength * 3);
  for (let i = 0; i < m; i++) {
    const off = (i - (m - 1) / 2) * r * 0.24, len = r * (0.5 + R() * 0.7), a = ang + (R() - 0.5) * 0.3;
    const mx = x + Math.cos(ang + PI / 2) * off * sx, my = y + Math.sin(ang + PI / 2) * off;
    c.beginPath();
    c.moveTo(mx - Math.cos(a) * len * sx, my - Math.sin(a) * len);
    c.lineTo(mx + Math.cos(a) * len * sx, my + Math.sin(a) * len);
    c.stroke();
  }
}

function canvasTexture(w, h, mips) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (mips) tex.anisotropy = 4;
  else {
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
  }
  return { canvas, ctx: canvas.getContext('2d'), tex };
}

// Затухающая пружина: отдача головы и корпуса после удара.
function spring(s, dt, stiff, damp) {
  for (const k of ['x', 'z']) {
    const v = 'v' + k;
    s[v] += (-stiff * s[k] - damp * s[v]) * dt;
    s[k] = clamp(s[k] + s[v] * dt, -0.7, 0.7);
  }
}

const seg = () => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), r: 0 });

export class Boxer {
  constructor(scene) {
    this.root = new THREE.Group();
    this.root.rotation.order = 'YXZ';
    this.root.visible = false;
    scene.add(this.root);

    const lam = (o) => new THREE.MeshLambertMaterial(o);
    this.skin = lam({ color: 0xd9a273 });
    this.shortsMat = lam({ color: 0xc8242b });
    this.trimMat = lam({ color: 0xffffff });
    this.bootMat = lam({ color: 0x16181d });
    this.headTex = canvasTexture(HEAD_W, HEAD_H, true);
    this.chestTex = canvasTexture(CHEST_W, CHEST_H, true);
    this.headMark = canvasTexture(MARK_W, MARK_H, false);
    this.chestMark = canvasTexture(MARK_W, MARK_H, false);
    const mark = (t) => lam({ map: t.tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

    // --- торс с шеей и головой: наклоняется и скручивается как целое вокруг таза
    this.torso = new THREE.Group();
    this.torso.rotation.order = 'YXZ';
    this.root.add(this.torso);
    // шов развёртки цилиндра уведён на спину
    const chestGeo = new THREE.CylinderGeometry(0.205, 0.152, CHEST_LEN, 20, 1, true).translate(0, CHEST_LEN / 2 - 0.02, 0).rotateY(PI);
    this.chest = new THREE.Mesh(chestGeo, lam({ map: this.chestTex.tex }));
    const chestMark = new THREE.Mesh(chestGeo, mark(this.chestMark));
    chestMark.scale.set(1.012, 1, 1.012);
    chestMark.renderOrder = 2;
    this.chest.add(chestMark);
    this.yoke = new THREE.Mesh(merge([
      part(new THREE.SphereGeometry(0.205, 20, 6, 0, PI * 2, 0, PI / 2), { y: CHEST_LEN - 0.02, sy: 0.34 }),
      part(new THREE.CylinderGeometry(0.052, 0.062, 0.14, 10), { y: CHEST_LEN + 0.07 }),
    ]), this.skin);
    this.torso.add(this.chest, this.yoke);

    this.neck = new THREE.Group();
    this.neck.position.set(0, B.chest + 0.06, 0);
    this.torso.add(this.neck);
    const headGeo = new THREE.SphereGeometry(B.head, 28, 18);
    this.head = new THREE.Mesh(headGeo, lam({ map: this.headTex.tex }));
    this.head.position.set(0, B.neck - 0.06, 0.012);
    this.head.scale.set(0.9, 1.12, 1);
    const headMark = new THREE.Mesh(headGeo, mark(this.headMark));
    headMark.scale.setScalar(1.012);
    headMark.renderOrder = 2;
    this.head.add(headMark);
    const hy = B.neck - 0.06;
    this.face = new THREE.Mesh(merge([
      part(new THREE.SphereGeometry(1, 8, 6), { sx: 0.014, sy: 0.03, sz: 0.02, x: 0.097, y: hy - 0.002, z: 0.004 }),
      part(new THREE.SphereGeometry(1, 8, 6), { sx: 0.014, sy: 0.03, sz: 0.02, x: -0.097, y: hy - 0.002, z: 0.004 }),
      part(new THREE.SphereGeometry(1, 8, 6), { sx: 0.017, sy: 0.026, sz: 0.022, y: hy - 0.016, z: 0.112 }),
    ]), this.skin);
    this.neck.add(this.head, this.face);

    // --- трусы: пояс, боковые лампасы
    this.shorts = new THREE.Group();
    this.root.add(this.shorts);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.178, 0.25, 16).translate(0, -0.035, 0), this.shortsMat);
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.177, 0.177, 0.05, 16).translate(0, 0.075, 0), this.trimMat);
    this.stripes = new THREE.Mesh(merge([
      part(new THREE.BoxGeometry(0.02, 0.2, 0.07), { x: 0.172, y: -0.06 }),
      part(new THREE.BoxGeometry(0.02, 0.2, 0.07), { x: -0.172, y: -0.06 }),
    ]), this.trimMat);
    this.shorts.add(trunk, belt, this.stripes);

    // --- руки и ноги
    const tube = new THREE.CylinderGeometry(1, 0.84, 1, 10).translate(0, 0.5, 0);
    // плечо — с шаром у основания (дельта); шар сплющен заранее, потому что сегмент растянут в длину
    const upperGeo = merge([part(tube), part(new THREE.SphereGeometry(1, 10, 8), { sx: 1.28, sy: 0.23, sz: 1.28, y: 0.04 })]);
    const mk = (geo, mat) => { const m = new THREE.Mesh(geo, mat); this.root.add(m); return m; };
    this.arms = [0, 1].map(() => {
      const glove = createGlove(0xc8242b);
      this.root.add(glove);
      return { up: mk(upperGeo, this.skin), fore: mk(tube, this.skin), glove };
    });
    this.gloveMat = this.arms[0].glove.material;
    this.arms[1].glove.material = this.gloveMat;
    const bootGeo = merge([
      part(new THREE.BoxGeometry(0.095, 0.06, 0.25), { y: 0.03, z: 0.045 }),
      part(new THREE.CylinderGeometry(0.052, 0.056, 0.16, 10), { y: 0.13 }),
    ]);
    this.legs = [0, 1].map(() => ({ up: mk(tube, this.shortsMat), low: mk(tube, this.skin), boot: mk(bootGeo, this.bootMat) }));

    this.blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.36, 20).rotateX(-PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    );
    this.blob.visible = false;
    scene.add(this.blob);

    // --- состояние позы (его ведёт Brain)
    this.x = 0; this.z = 0; this.yaw = 0;
    this.vx = 0; this.vz = 0;              // скорость по рингу — нужна, чтобы считать силу удара по идущему бойцу
    this.scale = 1; this.bulk = 1;
    this.side = 1;                         // 1 — обычная стойка (впереди левая рука), -1 — стойка левши
    this.gl = [new THREE.Vector3(), new THREE.Vector3()];   // куда тянутся перчатки
    this.gc = [new THREE.Vector3(), new THREE.Vector3()];   // где они на самом деле (рука не бесконечная)
    this.sh = [new THREE.Vector3(), new THREE.Vector3()];
    this.el = [new THREE.Vector3(), new THREE.Vector3()];
    this.twist = 0; this.lean = 0.14; this.sway = 0; this.crouch = 0.07;
    this.headKick = { x: 0, z: 0, vx: 0, vz: 0 };
    this.bodyKick = { x: 0, z: 0, vx: 0, vz: 0 };
    this.fall = 0;                         // 0 — стоит, 1 — лежит на спине
    this.open = 0.5;                       // небрежность стойки, см. home()
    this.time = Math.random() * 10;
    this.feet = [0, 1].map(() => ({ p: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1 }));
    this.R = rng(1);

    // тела столкновений в мире — обновляются в pose()
    this.col = {
      head: { c: new THREE.Vector3(), r: 0 },
      body: [seg(), seg()],
      gloves: [{ c: new THREE.Vector3(), r: 0 }, { c: new THREE.Vector3(), r: 0 }],
      fore: [seg(), seg()],
      upper: [seg(), seg()],
    };
    this.guardPose();
  }

  get visible() { return this.root.visible; }
  set visible(v) { this.root.visible = v; this.blob.visible = v; }

  // Внешность и одежда нового соперника.
  setLook(look) {
    this.look = look;
    this.R = rng(look.skin + look.gloves);
    this.skin.color.set(look.skin);
    this.shortsMat.color.set(look.shorts.color);
    this.trimMat.color.set(look.shorts.trim);
    this.stripes.visible = look.shorts.stripe;
    this.bootMat.color.set(look.boots);
    this.gloveMat.color.set(look.gloves);
    paintHead(this.headTex.ctx, look);
    this.headTex.tex.needsUpdate = true;
    paintChest(this.chestTex.ctx, look);
    this.chestTex.tex.needsUpdate = true;
    this.clearMarks();
    this.scale = look.height;
    this.bulk = look.bulk;
    this.side = look.southpaw ? -1 : 1;
    this.root.scale.setScalar(this.scale);
    this.blob.scale.setScalar(this.scale * this.bulk);
    const w = this.bulk, d = 0.62 * Math.sqrt(this.bulk);
    this.chest.scale.set(w, 1, d);
    this.yoke.scale.set(w, 1, d);
    this.shorts.scale.set(w, 1, 0.68 * Math.sqrt(this.bulk));
  }

  clearMarks() {
    for (const m of [this.headMark, this.chestMark]) {
      m.ctx.clearRect(0, 0, MARK_W, MARK_H);
      m.tex.needsUpdate = true;
    }
  }

  // Ссадина там, куда пришёл удар. zone: 'head' | 'body', point — точка касания в мире, strength — 0..1.
  bruise(zone, point, strength) {
    const R = this.R;
    let m, x, y, sx = 1;
    if (zone === 'head') {
      m = this.headMark;
      this.head.worldToLocal(_a.copy(point)).normalize();
      const theta = Math.acos(clamp(_a.y, -1, 1));
      let phi = Math.atan2(_a.z, -_a.x);
      if (phi < 0) phi += PI * 2;
      x = (phi / (PI * 2)) * MARK_W;
      y = (theta / PI) * MARK_H;
      sx = 1 / Math.max(0.4, Math.sin(theta));
    } else {
      m = this.chestMark;
      this.chest.worldToLocal(_a.copy(point));
      let a = Math.atan2(-_a.x, -_a.z);
      if (a < 0) a += PI * 2;
      x = (a / (PI * 2)) * MARK_W;
      y = (1 - clamp((_a.y + 0.02) / CHEST_LEN, 0.04, 0.96)) * MARK_H;
      sx = 0.75;
    }
    const r = (zone === 'head' ? 15 : 13) * (0.7 + strength * 0.6);
    for (const dx of [0, -MARK_W, MARK_W]) {
      if (x + dx > -60 && x + dx < MARK_W + 60) paintMark(m.ctx, x + dx, y, r, sx, strength, R);
    }
    m.tex.needsUpdate = true;
  }

  // Отдача: dx, dz — направление удара в мире (по горизонтали), strength — 0..1.
  recoil(zone, dx, dz, strength) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const k = zone === 'head' ? this.headKick : this.bodyKick, f = (zone === 'head' ? 9 : 4) * strength;
    k.vx += lz * f;
    k.vz -= lx * f;
  }

  place(x, z, yaw) {
    this.x = x; this.z = z; this.yaw = yaw;
    this.vx = this.vz = 0;
    this.fall = 0;
    this.headKick.x = this.headKick.z = this.headKick.vx = this.headKick.vz = 0;
    this.bodyKick.x = this.bodyKick.z = this.bodyKick.vx = this.bodyKick.vz = 0;
    for (let i = 0; i < 2; i++) {
      this.footHome(i, this.feet[i].p);
      this.feet[i].t = 1;
    }
    this.guardPose();
  }

  // Перчатки — в исходную стойку: обе у подбородка, передняя рука чуть впереди.
  guardPose() {
    for (let i = 0; i < 2; i++) this.gl[i].copy(this.home(i, _a));
    this.twist = -0.32 * this.side;
    this.lean = 0.14;
    this.sway = 0;
    this.crouch = 0.07;
  }

  // Место перчатки в стойке. open (0..1) — насколько стойка небрежна: у новичка руки ниже и шире,
  // лицо открыто; у мастера перчатки у скул.
  home(i, out) {
    const lead = (i === 1) === (this.side === 1), open = this.open;
    const y = B.hip - this.crouch + B.chest + B.neck - 0.1 - open * 0.17;
    return out.set((i ? 1 : -1) * (0.105 + open * 0.05), lead ? y - 0.02 : y + 0.01, lead ? 0.3 : 0.2);
  }

  // Подогнать рост под игрока: k — во сколько раз игрок выше или ниже среднего.
  fit(k) {
    this.scale = this.look.height * k;
    this.root.scale.setScalar(this.scale);
    this.blob.scale.setScalar(this.scale * this.bulk);
  }

  // Где должна стоять ступня (в мире).
  footHome(i, out) {
    const lead = (i === 1) === (this.side === 1);
    const lx = (i ? 0.15 : -0.15) * this.scale, lz = (lead ? 0.17 : -0.15) * this.scale;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return out.set(this.x + lx * c + lz * s, 0, this.z - lx * s + lz * c);
  }

  // Высота центра головы в стойке (в своём пространстве) — по ней Brain целит защиту.
  get headY() { return B.hip - this.crouch + B.chest + B.neck; }

  // Расставляет части и пересчитывает тела столкновений.
  pose(dt) {
    this.time += dt;
    spring(this.headKick, dt, 110, 12);
    spring(this.bodyKick, dt, 80, 13);
    const f = this.fall, e = f * f * (3 - 2 * f), up = 1 - e;
    const root = this.root, t = this.torso;
    root.position.set(this.x, e * 0.13, this.z);
    root.rotation.set(-e * PI / 2, this.yaw, 0);
    this.blob.position.set(this.x - Math.sin(this.yaw) * e * 0.8, 0.012, this.z - Math.cos(this.yaw) * e * 0.8);

    const moving = Math.hypot(this.vx, this.vz);
    const hipY = B.hip - (this.crouch + Math.min(0.05, moving * 0.03)) * up + Math.sin(this.time * 5.2) * 0.008 * up;
    t.position.set(this.sway * 0.4, hipY, 0);
    t.rotation.set((this.lean + this.bodyKick.x) * up, this.twist * up, (-this.sway * 0.9 + this.bodyKick.z) * up);
    // голова остаётся повёрнутой к сопернику, как бы ни скручивались плечи
    this.neck.rotation.set(0.12 - this.lean * 0.5 + this.headKick.x, -this.twist * 0.75 * up, this.headKick.z);
    this.shorts.position.set(this.sway * 0.2, hipY, 0);
    this.shorts.rotation.y = this.twist * 0.35 * up;

    const w = this.bulk;
    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i], s = i ? 1 : -1;
      const sh = this.sh[i].set(s * B.shoulder * (0.5 + w * 0.5), B.chest - 0.03, 0).applyEuler(t.rotation).add(t.position);
      const target = _b.copy(this.gl[i]);
      if (e > 0) target.lerp(_c.set(s * 0.5, B.hip + B.chest - 0.1, 0.12), e);   // лёжа руки раскинуты
      ik(sh, target, B.upper, B.fore + B.wrist, _c.set(s * 0.3, -1, -0.3));
      this.el[i].copy(_mid);
      this.gc[i].copy(_end);
      limb(arm.up, sh, _mid, 0.052 * w);
      const dir = _a.subVectors(_end, _mid).normalize();
      limb(arm.fore, _mid, _b.copy(_mid).addScaledVector(dir, B.fore), 0.043 * w);
      arm.glove.position.copy(_end);
      arm.glove.quaternion.setFromUnitVectors(UP, dir);
    }

    // ноги: ступни переставляются шагами вслед за телом
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    for (let i = 0; i < 2; i++) {
      const ft = this.feet[i], other = this.feet[1 - i], leg = this.legs[i];
      const home = this.footHome(i, _a);
      home.x += this.vx * 0.1; home.z += this.vz * 0.1;
      if (ft.t >= 1 && other.t >= 1 && Math.hypot(home.x - ft.p.x, home.z - ft.p.z) > 0.16) {
        ft.from.copy(ft.p);
        ft.t = 0;
      }
      if (ft.t < 1) {
        ft.t = Math.min(1, ft.t + dt / 0.14);
        ft.to.set(home.x + this.vx * 0.07, 0, home.z + this.vz * 0.07);
        ft.p.lerpVectors(ft.from, ft.to, ft.t);
        ft.p.y = Math.sin(ft.t * PI) * 0.05;
      }
      // ступня — в своё пространство бойца
      const dx = (ft.p.x - this.x) / this.scale, dz = (ft.p.z - this.z) / this.scale;
      const foot = _b.set(dx * cy - dz * sy, ft.p.y / this.scale + 0.08, dx * sy + dz * cy);
      if (e > 0) foot.lerp(_c.set(i ? 0.16 : -0.16, 0.08, 0.04), e);
      const hip = _a.set((i ? 0.1 : -0.1) * w, hipY - 0.07, 0);
      ik(hip, foot, B.thigh, B.shin, _c.set(i ? 0.25 : -0.25, 0, 1));
      limb(leg.up, hip, _mid, 0.088 * w);
      limb(leg.low, _mid, _end, 0.055 * w);
      leg.boot.position.set(_end.x, _end.y - 0.08, _end.z);
    }

    // --- тела столкновений (в мире)
    root.updateMatrixWorld(true);
    const col = this.col, k = this.scale, m = root.matrixWorld;
    this.head.getWorldPosition(col.head.c);
    col.head.r = B.head * 1.04 * k;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, body = col.body[i];
      // торс — два столба бок о бок: вместе они близки к его сплющенному сечению
      t.localToWorld(body.a.set(s * 0.065 * w, -0.08, 0));
      t.localToWorld(body.b.set(s * 0.075 * w, B.chest - 0.1, 0));
      body.r = 0.128 * Math.sqrt(w) * k;
      col.gloves[i].c.copy(this.gc[i]).applyMatrix4(m);
      col.gloves[i].r = B.glove * k;
      col.fore[i].a.copy(this.el[i]).applyMatrix4(m);
      col.fore[i].b.copy(col.gloves[i].c);
      col.fore[i].r = 0.05 * w * k;
      col.upper[i].a.copy(this.sh[i]).applyMatrix4(m);
      col.upper[i].b.copy(col.fore[i].a);
      col.upper[i].r = 0.058 * w * k;
    }
  }

  // Точка мира → своё пространство бойца (без учёта падения).
  toLocal(p, out) {
    const dx = (p.x - this.x) / this.scale, dz = (p.z - this.z) / this.scale;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return out.set(dx * c - dz * s, p.y / this.scale, dx * s + dz * c);
  }
}
