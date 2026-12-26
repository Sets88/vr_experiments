import * as THREE from 'three';
import { rng, canvasTex, part, merge, instanced } from '../../engine/js/util.js';
import { sky, glow } from '../../engine/js/scenery.js';
import { FONT } from '../../engine/js/ui3d.js';
import { RING } from './config.js';
import { vertexLit, cells as cut, faceted } from '../../engine/js/vlit.js';

const cells = (len) => cut(len, 0.8);      // клетка, м

// Площадки. Ринг везде один и тот же по размерам — настил на высоте y = 0, пол площадки на RING.height ниже, —
// но цвета настила, канатов и помоста у каждого турнира свои (их задаёт зерно). Вокруг ринга — одно из шести
// мест: двор, старый зал, подвал, школьный спортзал, ночной клуб и большая арена.
// build(seed) возвращает { group, fog, background, kind, update(dt, t), cheer(amount) }.

const PI = Math.PI;
const FLOOR = -RING.height;
const flat = (geo) => geo.rotateX(-PI / 2);
// Свет на площадке считается в вершинах (vlit.js): то, что стоит под лампой (стены, пол, ринг, обстановка), нарезано
// на клетки — BC и plane; трибуны и зрители далеко от неё, им хватает обычных коробок B.
const lam = vertexLit;
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const BC = (w, h, d) => new THREE.BoxGeometry(w, h, d, cells(w), cells(h), cells(d));
const plane = (w, h) => new THREE.PlaneGeometry(w, h, cells(w), cells(h));
const vc = () => vertexLit({ vertexColors: true });
const pickOf = (R, list) => list[(R() * list.length) | 0];

export const VENUE_NAMES = {
  yard: 'Backyard', gym: 'Old gym', basement: 'Basement', hall: 'Sports hall', club: 'Night club', arena: 'Grand arena',
};

function speckle(base, colors, n, size = 256, dot = 3, seed = 7) {
  return (c) => {
    const R = rng(seed + n);
    c.fillStyle = base;
    c.fillRect(0, 0, size, size);
    for (let i = 0; i < n; i++) {
      c.fillStyle = colors[(R() * colors.length) | 0];
      c.fillRect(R() * size, R() * size, 1 + R() * dot, 1 + R() * dot);
    }
  };
}

function board(w, h, pw, ph, draw, Mat = THREE.MeshBasicMaterial) {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new Mat({ map: canvasTex(pw, ph, draw) }));
}

function poster(text, sub, bg, fg) {
  return (c, w, h) => {
    c.fillStyle = bg; c.fillRect(0, 0, w, h);
    c.strokeStyle = fg; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16);
    c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `900 ${Math.round(h * 0.3)}px ${FONT}`; c.fillText(text, w / 2, h * 0.4, w - 30);
    c.font = `700 ${Math.round(h * 0.14)}px ${FONT}`; c.fillText(sub, w / 2, h * 0.74, w - 30);
  };
}

// ------------------------------------------------------------------ ринг

const CANVAS = ['#2d5fa8', '#b9bec6', '#a83a3a', '#1f7f86', '#34373f', '#c9b68a', '#3d7a4a'];
const ROPES = [[0xc8242b, 0xf2f2f2, 0x1f4fc4, 0xf2f2f2], [0xf2f2f2, 0xf2f2f2, 0xf2f2f2, 0xf2f2f2], [0xc8242b, 0xc8242b, 0xc8242b, 0xc8242b],
  [0x16181d, 0xe0a020, 0x16181d, 0xe0a020], [0x1f4fc4, 0xf2f2f2, 0x1f4fc4, 0xf2f2f2], [0xe0a020, 0xe0a020, 0xe0a020, 0xe0a020]];
const SKIRT = [0x1c2233, 0x7a1620, 0x16181d, 0x1f3a6a, 0x3a3f4a, 0x26402e];

function ring(g, R) {
  const base = pickOf(R, CANVAS), ropes = pickOf(R, ROPES), skirt = pickOf(R, SKIRT);
  const SIZE = 6.5, px = 512 / SIZE;   // сторона помоста, пикселей на метр
  const top = new THREE.Mesh(flat(plane(SIZE, SIZE)), lam({
    map: canvasTex(512, 512, (c) => {
      c.fillStyle = base; c.fillRect(0, 0, 512, 512);
      const Q = rng(3);
      for (let i = 0; i < 2600; i++) {   // потёртости
        c.fillStyle = Q() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
        c.fillRect(Q() * 512, Q() * 512, 1 + Q() * 5, 1 + Q() * 2);
      }
      // за канатами настил темнее
      const e = (SIZE / 2 - RING.half) * px;
      c.fillStyle = 'rgba(0,0,0,0.28)';
      c.fillRect(0, 0, 512, e); c.fillRect(0, 512 - e, 512, e); c.fillRect(0, e, e, 512 - e * 2); c.fillRect(512 - e, e, e, 512 - e * 2);
      c.strokeStyle = 'rgba(255,255,255,0.42)';
      c.lineWidth = 5;
      c.beginPath(); c.arc(256, 256, 0.95 * px, 0, 7); c.stroke();
      c.lineWidth = 2;
      c.beginPath(); c.arc(256, 256, 0.8 * px, 0, 7); c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.3)';
      c.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = (i % 2 ? 0.22 : 0.52) * px, a = -PI / 2 + (i * PI) / 5;
        c.lineTo(256 + Math.cos(a) * r, 256 + Math.sin(a) * r);
      }
      c.closePath(); c.fill();
    }),
  }));
  g.add(top);

  const p = [];
  p.push(part(BC(SIZE, RING.height, SIZE), { y: FLOOR / 2 - 0.004, color: skirt }));
  p.push(part(BC(SIZE + 0.04, 0.07, SIZE + 0.04), { y: -0.045, color: 0xe9e9e9 }));
  const P = RING.post, PAD = [0xc8242b, 0xf2f2f2, 0xf2f2f2, 0x1f4fc4];
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sz], i) => {
    p.push(part(new THREE.CylinderGeometry(0.055, 0.055, 2.35, 10), { x: sx * P, y: 0.275, z: sz * P, color: 0x2c3038 }));
    p.push(part(BC(0.2, 1.08, 0.2), { x: sx * (P - 0.1), y: 0.9, z: sz * (P - 0.1), ry: PI / 4, color: PAD[i] }));
  });
  const rope = new THREE.CylinderGeometry(0.017, 0.017, RING.half * 2 + 0.12, 8, cells(RING.half * 2));
  [0.45, 0.75, 1.05, 1.35].forEach((y, k) => {
    for (const s of [-1, 1]) {
      p.push(part(rope, { x: 0, y, z: s * RING.half, rz: PI / 2, color: ropes[k] }));
      p.push(part(rope, { x: s * RING.half, y, z: 0, rx: PI / 2, color: ropes[k] }));
    }
  });
  // ступеньки в углу
  for (let k = 0; k < 3; k++) p.push(part(B(0.9, 0.3, 0.34), { x: 3.25 + 0.17 + k * 0.34, y: -0.15 - k * 0.3, z: 2.3, color: 0x3a3f4a }));
  g.add(new THREE.Mesh(merge(p), vc()));
}

// ------------------------------------------------------------------ зрители

const SHIRTS = [0xd94f4f, 0x3c7bd9, 0xf2c14e, 0xf2f2f2, 0x4fae6a, 0x8a5bd1, 0x2b2f3a, 0xe8873c, 0x7a8798];
const SKINS = [0xe8c4a0, 0xd9a878, 0xb98a5e, 0x8a5f3c, 0xf0d2b4];
const standGeo = merge([
  part(B(0.44, 0.62, 0.25), { y: 1.18, color: 0xffffff }),
  part(B(0.36, 0.88, 0.21), { y: 0.44, color: 0x3a3a3a }),
]);
const sitGeo = B(0.42, 0.52, 0.28).translate(0, 0.26, 0);
const headGeo = (y, detail) => {
  const g = new THREE.IcosahedronGeometry(0.12, detail);
  g.attributes.normal.array.set(g.attributes.position.array.map((v) => v / 0.12));
  return g.translate(0, y, 0);
};

// items: [{ x, y, z, ry }]. Туловища и головы — отдельными инстансами: цвет рубашки не должен красить лицо.
// Возвращает группу (её можно покачивать, когда зал шумит).
function crowd(g, items, R, { seated = false, dim = 1 } = {}) {
  const grp = new THREE.Group();
  if (!items.length) { g.add(grp); return grp; }
  const list = items.map((s) => ({ ...s, s: 0.92 + R() * 0.16 }));
  const tint = (hex) => new THREE.Color(hex).multiplyScalar(dim).getHex();
  const bodies = instanced(seated ? sitGeo : standGeo, lam({ vertexColors: !seated }), list.map((s) => ({ ...s, color: tint(pickOf(R, SHIRTS)) })));
  const heads = instanced(headGeo(seated ? 0.66 : 1.62, seated ? 0 : 1), lam({}), list.map((s) => ({ ...s, color: tint(pickOf(R, SKINS)) })));
  bodies.frustumCulled = heads.frustumCulled = false;
  grp.add(bodies, heads);
  g.add(grp);
  return grp;
}

// Зрители стоят кольцом вокруг ринга, лицом к нему.
function standing(R, n, r0, r1) {
  const items = [];
  for (let i = 0; i < n; i++) {
    const side = (R() * 4) | 0, t = (R() - 0.5) * 2, d = r0 + R() * (r1 - r0);
    const x = side < 2 ? t * (d + 0.5) : (side === 2 ? d : -d), z = side < 2 ? (side === 0 ? d : -d) : t * (d + 0.5);
    items.push({ x, y: FLOOR, z, ry: Math.atan2(-x, -z) });
  }
  return items;
}

function bob(groups) {
  let v = 0;
  return {
    cheer(amount) { v = Math.max(v, amount); },
    update(dt, t) {
      v = Math.max(0, v - dt * 0.5);
      groups.forEach((m, i) => { m.position.y = Math.abs(Math.sin(t * (2.3 + i * 0.6) + i * 2)) * (0.01 + v * 0.14); });
      return v;
    },
  };
}

// ------------------------------------------------------------------ двор

function buildYard(seed) {
  const g = new THREE.Group(), R = rng(seed);
  g.add(new THREE.HemisphereLight(0xcfe6ff, 0x5a6a3a, 1.7));
  const sun = new THREE.DirectionalLight(0xfff0d0, 2);
  sun.position.set(6, 10, 4);
  g.add(sun);
  const dome = sky({ top: 0x3f86d9, horizon: 0xcfe6f7, bottom: 0x7a8a66 });
  dome.renderOrder = 10;
  g.add(dome, glow(0xfff3c4, 160, 380, 520, 260, 0.9));
  ring(g, R);

  const grass = new THREE.Mesh(flat(new THREE.PlaneGeometry(120, 120)), lam({
    map: canvasTex(256, 256, speckle('#5f8a45', ['#557d3c', '#6c9a50', '#4c7236', '#7aa65a'], 5000), { repeat: [30, 30] }),
  }));
  grass.position.y = FLOOR;
  g.add(grass);

  const p = [];
  const box = (w, h, d, x, y, z, color, o = {}) => p.push(part(BC(w, h, d), { x, y: FLOOR + y, z, color, ...o }));
  // забор из досок
  for (let i = -9; i <= 9; i++) {
    const c = [0x8a6a44, 0x7d5f3c, 0x93734c][(i + 9) % 3];
    box(0.92, 1.9 + ((i * 7) % 3) * 0.06, 0.05, i, 0.95, -9.5, c);
    box(0.05, 1.9, 0.92, -9.5, 0.95, i, c);
    box(0.05, 1.9, 0.92, 9.5, 0.95, i, c);
  }
  // дом за забором, сарай, бочки, покрышки
  box(9, 4.4, 6, -3, 2.2, -15, 0xd9cdb8);
  box(9.6, 0.3, 6.6, -3, 4.5, -15, 0x7a3b2e);
  p.push(part(new THREE.ConeGeometry(6.6, 2.4, 4), { x: -3, y: FLOOR + 5.8, z: -15, ry: PI / 4, sz: 0.74, color: 0x8a4434 }));
  for (const x of [-5.5, -0.5]) box(1.4, 1.5, 0.1, x, 2.4, -11.95, 0x7fb4d9);
  box(3.4, 2.6, 3, 7, 1.3, -7.6, 0x6f7a80);
  box(3.7, 0.2, 3.3, 7, 2.7, -7.6, 0x4a5258);
  for (const [x, z] of [[-7.4, -7.8], [-6.5, -8.3], [-7.1, -6.9]]) p.push(part(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 12), { x, y: FLOOR + 0.45, z, color: 0x2f6a8a }));
  for (const [x, z, y] of [[6.6, 5.4, 0.12], [6.75, 5.5, 0.36], [7.5, 4.6, 0.12]]) p.push(part(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14), { x, y: FLOOR + y, z, color: 0x1c1c1f }));
  // деревья
  for (const [x, z, s] of [[-13, -6, 1.2], [12, -12, 1.5], [14, 3, 1.1], [-12, 8, 1.3], [3, -22, 1.6], [-16, -18, 1.4]]) {
    p.push(part(new THREE.CylinderGeometry(0.22, 0.3, 3, 8), { x, y: FLOOR + 1.5 * s, z, sy: s, color: 0x5a4030 }));
    p.push(part(new THREE.IcosahedronGeometry(2, 1), { x, y: FLOOR + 4.2 * s, z, s, color: 0x3f7a3a }));
    p.push(part(new THREE.IcosahedronGeometry(1.4, 1), { x: x + 1.1, y: FLOOR + 3.5 * s, z: z + 0.6, s, color: 0x4a8a44 }));
  }
  g.add(new THREE.Mesh(faceted(merge(p)), vc()));
  const people = bob([crowd(g, standing(R, 22, 4.1, 6), R)]);
  return { group: g, fog: null, background: 0xcfe6f7, kind: 'yard', cheer: people.cheer, update: (dt, t) => { people.update(dt, t); } };
}

// ------------------------------------------------------------------ старый зал

function room(g, X, Z, H, floorMat, wallMat, ceil) {
  const floor = new THREE.Mesh(flat(plane(X * 2, Z * 2)), floorMat);
  floor.position.y = FLOOR;
  g.add(floor);
  const wh = H - FLOOR, wy = FLOOR + wh / 2;
  const walls = merge([
    part(plane(X * 2, wh), { y: wy, z: -Z }),
    part(plane(X * 2, wh), { y: wy, z: Z, ry: PI }),
    part(plane(Z * 2, wh), { x: -X, y: wy, ry: PI / 2 }),
    part(plane(Z * 2, wh), { x: X, y: wy, ry: -PI / 2 }),
  ]);
  g.add(new THREE.Mesh(walls, wallMat));
  const top = new THREE.Mesh(plane(X * 2, Z * 2).rotateX(PI / 2), lam({ color: ceil }));
  top.position.y = H;
  g.add(top);
}

const bricks = (base, mortar, R) => (c, w, h) => {
  c.fillStyle = mortar; c.fillRect(0, 0, w, h);
  for (let row = 0; row < 16; row++) {
    for (let x = -((row % 2) * 16); x < w; x += 32) {
      c.fillStyle = `hsl(${base[0] + R() * 8},${base[1] + R() * 10}%,${base[2] + R() * 9}%)`;
      c.fillRect(x + 1, row * 16 + 1, 30, 14);
    }
  }
};

function buildGym(seed) {
  const g = new THREE.Group(), R = rng(seed);
  const X = 8, Z = 7.5, H = 4.4;
  g.add(new THREE.HemisphereLight(0xfff0dc, 0x6a5540, 1.5));
  const key = new THREE.DirectionalLight(0xfff2dd, 1.4);
  key.position.set(-3, 8, 5);
  g.add(key);
  const lamp = new THREE.PointLight(0xffe2b0, 30, 12, 1.6);
  lamp.position.set(0, 3.6, 0);
  g.add(lamp);
  ring(g, R);
  room(g, X, Z, H,
    lam({ map: canvasTex(256, 256, (c) => {
      for (let row = 0; row < 8; row++) for (let x = -((row * 90) % 128); x < 256; x += 128) {
        c.fillStyle = `hsl(${28 + R() * 6},${36 + R() * 10}%,${30 + R() * 10}%)`;
        c.fillRect(x, row * 32, 127, 31);
      }
    }, { repeat: [X / 1.4, Z / 1.4] }) }),
    lam({ map: canvasTex(256, 256, bricks([12, 38, 30], '#4a4038', R), { repeat: [6, 2] }) }),
    0x2a2622);

  const p = [];
  const box = (w, h, d, x, y, z, color, o = {}) => p.push(part(BC(w, h, d), { x, y, z, color, ...o }));
  // балки под потолком, лампы над рингом
  for (const z of [-5, -2.5, 0, 2.5, 5]) box(X * 2, 0.22, 0.22, 0, H - 0.12, z, 0x3a2f26);
  for (const [x, z] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) {
    box(0.02, 0.7, 0.02, x, H - 0.45, z, 0x15130f);
    p.push(part(new THREE.ConeGeometry(0.3, 0.24, 12, 1, true), { x, y: H - 0.86, z, color: 0x2f4a3a }));
    g.add(glow(0xffe9c0, 1.1, x, H - 0.98, z, 0.9));
  }
  // груши вдоль стены
  for (const [x, c] of [[-6.2, 0x7a1f1f], [-4.4, 0x24242a], [-2.6, 0x5a3a1e]]) {
    box(0.03, 1.1, 0.03, x, H - 0.55, -5.6, 0x15130f);
    p.push(part(new THREE.CylinderGeometry(0.2, 0.2, 1.25, 12), { x, y: H - 1.7, z: -5.6, color: c }));
  }
  // скамья, стойка с блинами, шкафчики
  box(2.4, 0.08, 0.4, 5, FLOOR + 0.48, -6.6, 0x6a5136);
  for (const x of [4, 6]) box(0.08, 0.48, 0.36, x, FLOOR + 0.24, -6.6, 0x2a2622);
  for (let i = 0; i < 6; i++) box(0.5, 1.9, 0.5, X - 0.3, FLOOR + 0.95, -5 + i * 0.52, i % 2 ? 0x556b7a : 0x4a5f6d);
  for (const [z, r] of [[3.2, 0.3], [3.5, 0.26], [3.76, 0.22]]) p.push(part(new THREE.CylinderGeometry(r, r, 0.07, 14), { x: -X + 0.5, y: FLOOR + r, z, rz: PI / 2, color: 0x1d1d20 }));
  g.add(new THREE.Mesh(faceted(merge(p)), vc()));

  // окна под потолком: за ними день
  const win = (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#bfe0ff'); gr.addColorStop(1, '#eef6ff');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    c.fillStyle = '#3a2f26';
    for (let x = 0; x <= w; x += w / 4) c.fillRect(x - 3, 0, 6, h);
    c.fillRect(0, h / 2 - 3, w, 6); c.fillRect(0, 0, w, 6); c.fillRect(0, h - 6, w, 6);
  };
  for (const z of [-4, 0, 4]) {
    const m = board(2.6, 1.2, 128, 64, win);
    m.position.set(-X + 0.02, 3.3, z);
    m.rotation.y = PI / 2;
    g.add(m);
  }
  const posters = [['BOXING', 'CLUB · EST. 1962', '#e9dfc8', '#7a1f1f'], ['FIGHT', 'NIGHT · EVERY FRIDAY', '#1c2233', '#ffe14d'], ['NO PAIN', 'NO GAIN', '#7a1f1f', '#f2f2f2']];
  posters.forEach(([a, b, bg, fg], i) => {
    const m = board(1.5, 1, 256, 170, poster(a, b, bg, fg), THREE.MeshLambertMaterial);
    m.position.set(1.5 + i * 2, 2.2, -Z + 0.02);
    g.add(m);
  });
  const people = bob([crowd(g, standing(R, 18, 4.1, 5.6), R)]);
  return { group: g, fog: null, background: 0x2a2622, kind: 'room', cheer: people.cheer, update: (dt, t) => { people.update(dt, t); } };
}

// ------------------------------------------------------------------ подвал

function buildBasement(seed) {
  const g = new THREE.Group(), R = rng(seed);
  const X = 8.5, Z = 8.5, H = 3.3;
  g.add(new THREE.HemisphereLight(0xb9b2a0, 0x2a2824, 0.75));
  const lamp = new THREE.PointLight(0xffd9a0, 46, 13, 1.5);
  lamp.position.set(0, 2.9, 0);
  g.add(lamp);
  const fill = new THREE.DirectionalLight(0xffe2b8, 0.7);
  fill.position.set(2, 6, 4);
  g.add(fill);
  ring(g, R);
  const concrete = (base) => canvasTex(256, 256, speckle(base, ['rgba(0,0,0,0.08)', 'rgba(255,255,255,0.05)', 'rgba(60,50,40,0.1)'], 3500, 256, 6));
  const fl = concrete('#55524c'); fl.wrapS = fl.wrapT = THREE.RepeatWrapping; fl.repeat.set(5, 5);
  const wl = concrete('#6a665e'); wl.wrapS = wl.wrapT = THREE.RepeatWrapping; wl.repeat.set(6, 2);
  room(g, X, Z, H, lam({ map: fl }), lam({ map: wl }), 0x34322e);

  const p = [];
  const box = (w, h, d, x, y, z, color, o = {}) => p.push(part(BC(w, h, d), { x, y, z, color, ...o }));
  for (const x of [-5.2, 5.2]) for (const z of [-5.2, 5.2]) box(0.6, H - FLOOR, 0.6, x, (H + FLOOR) / 2, z, 0x5c5952);
  // трубы под потолком
  for (const [z, r, c] of [[-6.6, 0.11, 0x7a4a30], [-6.2, 0.07, 0x4a5a66], [6.4, 0.09, 0x5a5a5a]]) {
    p.push(part(new THREE.CylinderGeometry(r, r, X * 2, 8, cells(X * 2)), { y: H - 0.3, z, rz: PI / 2, color: c }));
  }
  p.push(part(new THREE.CylinderGeometry(0.09, 0.09, Z * 2, 8, cells(Z * 2)), { x: 6.8, y: H - 0.5, rx: PI / 2, color: 0x6a4a30 }));
  // ящики и бочки по углам
  for (const [x, z, s] of [[-7.4, -7.2, 1], [-6.4, -7.5, 0.7], [-7.5, -6.2, 0.6], [7.2, 6.8, 0.9]]) box(s, s, s, x, FLOOR + s / 2, z, 0x7a6244, { ry: R() });
  for (const [x, z] of [[7.4, -7.3], [6.6, -7.6]]) p.push(part(new THREE.CylinderGeometry(0.32, 0.32, 0.95, 12), { x, y: FLOOR + 0.475, z, color: 0x4a3a2a }));
  // голые лампочки
  for (const [x, z] of [[0, 0], [-4, -4], [4, -4], [-4, 4], [4, 4]]) {
    box(0.015, 0.4, 0.015, x, H - 0.2, z, 0x15130f);
    g.add(glow(0xffdfa8, x || z ? 0.8 : 1.5, x, H - 0.45, z, 0.95));
  }
  g.add(new THREE.Mesh(faceted(merge(p)), vc()));
  const tag = board(3.2, 1.3, 256, 104, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.font = `900 70px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 8; c.strokeStyle = '#16181d'; c.strokeText('FIGHT!', w / 2, h / 2);
    c.fillStyle = '#e0a020'; c.fillText('FIGHT!', w / 2, h / 2);
  }, THREE.MeshLambertMaterial);
  tag.material.transparent = true;
  tag.position.set(0, 1.5, -Z + 0.02);
  g.add(tag);
  const people = bob([crowd(g, standing(R, 44, 3.9, 5.4), R, { dim: 0.8 })]);
  return {
    group: g, fog: new THREE.Fog(0x1c1a17, 6, 19), background: 0x1c1a17, kind: 'room', cheer: people.cheer,
    update: (dt, t) => { people.update(dt, t); lamp.intensity = 46 * (0.94 + 0.06 * Math.sin(t * 23) * Math.sin(t * 3.1)); },
  };
}

// ------------------------------------------------------------------ школьный спортзал

function bleachers(p, seats, R, { rows, x0, len, rise = 0.42, tread = 0.8, fill = 0.85, color = 0x6a5136, y0 = FLOOR }) {
  for (let k = 0; k < rows; k++) {
    const h = rise * (k + 1), o = tread * k + tread / 2;
    for (const s of [-1, 1]) {
      p.push(part(B(tread, h, len), { x: s * (x0 + o), y: y0 + h / 2, color }));
      for (let z = -len / 2 + 0.4; z < len / 2; z += 0.6) if (R() < fill) seats.push({ x: s * (x0 + o), y: y0 + h, z, ry: -s * PI / 2 });
    }
  }
}

function buildHall(seed) {
  const g = new THREE.Group(), R = rng(seed);
  const X = 13, Z = 11, H = 7.5;
  g.add(new THREE.HemisphereLight(0xf4f8ff, 0x8a7a5a, 1.7));
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(4, 10, 6);
  g.add(key);
  ring(g, R);
  room(g, X, Z, H,
    lam({ map: canvasTex(512, 512, (c) => {
      for (let x = 0; x < 512; x += 16) { c.fillStyle = `hsl(${32 + R() * 5},${48 + R() * 8}%,${52 + R() * 8}%)`; c.fillRect(x, 0, 15, 512); }
      c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 5;
      c.strokeRect(60, 40, 392, 432);
      c.beginPath(); c.arc(256, 256, 70, 0, 7); c.stroke();
      c.strokeStyle = 'rgba(200,40,40,0.7)';
      c.beginPath(); c.moveTo(60, 256); c.lineTo(452, 256); c.stroke();
    }) }),
    lam({ map: canvasTex(64, 128, (c, w, h) => {
      c.fillStyle = '#e6e0d0'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#5a8a6a'; c.fillRect(0, h * 0.72, w, h * 0.28);
      c.fillStyle = '#3f6a4e'; c.fillRect(0, h * 0.7, w, 3);
    }) }),
    0xdcd8cc);

  const p = [], seats = [];
  const box = (w, h, d, x, y, z, color, o = {}) => p.push(part(BC(w, h, d), { x, y, z, color, ...o }));
  bleachers(p, seats, R, { rows: 5, x0: 6.3, len: 17 });
  // щиты с кольцами на торцах, шведская стенка
  for (const s of [-1, 1]) {
    box(1.8, 1.1, 0.06, 0, 3.6, s * (Z - 0.5), 0xf4f4f4);
    box(0.6, 0.45, 0.07, 0, 3.4, s * (Z - 0.53), 0xd94f4f);
    box(0.12, 0.12, 0.5, 0, 3.6, s * (Z - 0.25), 0x4a4a4a);
    p.push(part(new THREE.TorusGeometry(0.23, 0.02, 6, 16), { y: 3.15, z: s * (Z - 0.85), rx: PI / 2, color: 0xe8643c }));
  }
  for (let i = 0; i < 12; i++) box(1.6, 0.04, 0.05, -8.5, FLOOR + 0.3 + i * 0.25, -Z + 0.1, 0xc9a66a);
  for (const x of [-9.3, -7.7]) box(0.07, 3.1, 0.08, x, FLOOR + 1.6, -Z + 0.1, 0xb08a4a);
  for (const x of [-9, -3, 3, 9]) box(0.3, 0.12, Z * 2, x, H - 0.4, 0, 0xb9b4a6);
  g.add(new THREE.Mesh(faceted(merge(p)), vc()));

  const win = (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#9fd0ff'); gr.addColorStop(1, '#f0f8ff');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f4f4f4';
    for (let x = 0; x <= w; x += w / 6) c.fillRect(x - 2, 0, 4, h);
    c.fillRect(0, 0, w, 4); c.fillRect(0, h - 4, w, 4);
  };
  for (const s of [-1, 1]) {
    const m = board(20, 2.2, 256, 32, win);
    m.position.set(s * (X - 0.02), 5.6, 0);
    m.rotation.y = -s * PI / 2;
    g.add(m);
  }
  const ban = board(7, 1.1, 512, 80, (c, w, h) => {
    c.fillStyle = '#1f3a6a'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#ffffff'; c.font = `900 52px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('BOXING TOURNAMENT', w / 2, h / 2 + 2, w - 30);
  }, THREE.MeshLambertMaterial);
  ban.position.set(4, 5.2, -Z + 0.03);
  g.add(ban);
  const people = bob([0, 1].map((k) => crowd(g, seats.filter((_, i) => i % 2 === k), R, { seated: true })));
  return { group: g, fog: null, background: 0xdcd8cc, kind: 'hall', cheer: people.cheer, update: (dt, t) => { people.update(dt, t); } };
}

// ------------------------------------------------------------------ ночной клуб

function buildClub(seed) {
  const g = new THREE.Group(), R = rng(seed);
  const X = 10, Z = 10, H = 6;
  g.add(new THREE.HemisphereLight(0x9a8cff, 0x241a3a, 0.8));
  const lamp = new THREE.PointLight(0xffffff, 60, 14, 1.5);
  lamp.position.set(0, 4.8, 0);
  g.add(lamp);
  const rim = new THREE.DirectionalLight(0xff5ac8, 0.9);
  rim.position.set(-6, 5, -4);
  g.add(rim);
  ring(g, R);
  room(g, X, Z, H, lam({ color: 0x17141f }), lam({ color: 0x1a1626 }), 0x0d0b14);

  const p = [];
  const box = (w, h, d, x, y, z, color, o = {}) => p.push(part(BC(w, h, d), { x, y, z, color, ...o }));
  // ферма со светом над рингом
  for (const s of [-1, 1]) { box(7, 0.16, 0.16, 0, 5.2, s * 3.4, 0x0a0a0e); box(0.16, 0.16, 7, s * 3.4, 5.2, 0, 0x0a0a0e); }
  // барная стойка и столики
  box(7, 1.1, 0.7, 0, FLOOR + 0.55, -Z + 1, 0x2a2038);
  box(7.2, 0.08, 0.9, 0, FLOOR + 1.14, -Z + 1, 0x4a3a6a);
  box(7, 2.2, 0.3, 0, FLOOR + 1.9, -Z + 0.2, 0x15101f);
  const tables = [];
  for (const [x, z] of [[-7, -3], [-7.6, 2.5], [7, -2.5], [7.5, 3.5], [-5, 7.3], [4.5, 7.5], [0, 7.8]]) {
    p.push(part(new THREE.CylinderGeometry(0.45, 0.45, 0.05, 16), { x, y: FLOOR + 1.05, z, color: 0x3a2f55 }));
    p.push(part(new THREE.CylinderGeometry(0.05, 0.05, 1.05, 8), { x, y: FLOOR + 0.52, z, color: 0x15101f }));
    for (let k = 0; k < 3; k++) {
      const a = R() * PI * 2;
      tables.push({ x: x + Math.cos(a) * 0.85, y: FLOOR, z: z + Math.sin(a) * 0.85, ry: Math.atan2(-x, -z) });
    }
  }
  g.add(new THREE.Mesh(faceted(merge(p)), vc()));

  // неоновые трубки: цвет плавно меняется
  const neonA = new THREE.MeshBasicMaterial({ color: 0xff3ac8, fog: false, toneMapped: false });
  const neonB = new THREE.MeshBasicMaterial({ color: 0x3ad8ff, fog: false, toneMapped: false });
  const tubes = (mat, list) => g.add(new THREE.Mesh(merge(list.map(([w, h, d, x, y, z]) => part(B(w, h, d), { x, y, z }))), mat));
  tubes(neonA, [[X * 2 - 1, 0.06, 0.06, 0, 4.6, -Z + 0.05], [0.06, 0.06, Z * 2 - 1, -X + 0.05, 2.2, 0], [6.6, 0.05, 0.05, 0, FLOOR + 3.05, -Z + 0.4], [0.06, 3, 0.06, X - 0.05, 2.4, -5], [0.06, 3, 0.06, X - 0.05, 2.4, 5]]);
  tubes(neonB, [[X * 2 - 1, 0.06, 0.06, 0, 4.6, Z - 0.05], [0.06, 0.06, Z * 2 - 1, X - 0.05, 4.6, 0], [0.06, 3, 0.06, -X + 0.05, 2.9, -5], [0.06, 3, 0.06, -X + 0.05, 2.9, 5], [6.6, 0.05, 0.05, 0, FLOOR + 1.22, -Z + 1.46]]);
  const sign = board(4.2, 1.1, 512, 128, (c, w, h) => {
    c.fillStyle = '#0d0b14'; c.fillRect(0, 0, w, h);
    c.font = `900 84px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.shadowColor = '#ff3ac8'; c.shadowBlur = 22; c.fillStyle = '#ffd0f2';
    c.fillText('NEON GLOVES', w / 2, h / 2 + 4, w - 30);
  });
  sign.position.set(0, 3.5, -Z + 0.36);
  g.add(sign);
  // лучи прожекторов на ринг
  for (const [x, z, col] of [[-3.4, -3.4, 0xff7ad8], [3.4, -3.4, 0x7ae0ff], [-3.4, 3.4, 0x7ae0ff], [3.4, 3.4, 0xff7ad8]]) {
    g.add(glow(col, 1.6, x, 5.05, z, 0.95));
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2, 5.4, 16, 1, true).translate(0, -2.7, 0), new THREE.MeshBasicMaterial({
      color: col, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide, fog: false,
    }));
    cone.position.set(x, 5.05, z);
    cone.lookAt(0, -30, 0);
    cone.rotateX(-PI / 2);
    g.add(cone);
  }
  const people = bob([crowd(g, [...standing(R, 46, 4, 5.6), ...tables], R, { dim: 0.75 })]);
  const ca = new THREE.Color(), cb = new THREE.Color();
  return {
    group: g, fog: new THREE.Fog(0x120e1c, 9, 26), background: 0x120e1c, kind: 'club', cheer: people.cheer,
    update: (dt, t) => {
      people.update(dt, t);
      neonA.color.copy(ca.setHSL(0.88 + Math.sin(t * 0.4) * 0.06, 1, 0.58));
      neonB.color.copy(cb.setHSL(0.53 + Math.sin(t * 0.33 + 1) * 0.06, 1, 0.58));
    },
  };
}

// ------------------------------------------------------------------ большая арена

function buildArena(seed) {
  const g = new THREE.Group(), R = rng(seed);
  g.add(new THREE.HemisphereLight(0xb4c2ff, 0x1c1e28, 1));
  const key = new THREE.DirectionalLight(0xffffff, 2);
  key.position.set(3, 14, 6);
  g.add(key);
  const lamp = new THREE.PointLight(0xfff6e6, 70, 16, 1.4);
  lamp.position.set(0, 6, 0);
  g.add(lamp);
  ring(g, R);
  const floor = new THREE.Mesh(flat(new THREE.PlaneGeometry(90, 90, 60, 60)), lam({ color: 0x15171f }));
  floor.position.y = FLOOR;
  g.add(floor);

  // трибуны ступенями с четырёх сторон
  const ROWS = 10, RISE = 0.44, TREAD = 0.85, S0 = 7, LEN = 13;
  const p = [], seats = [];
  for (let k = 0; k < ROWS; k++) {
    const h = RISE * (k + 1), o = TREAD * k + TREAD / 2, len = LEN + o;
    for (const s of [-1, 1]) {
      p.push(part(B(TREAD, h, len * 2), { x: s * (S0 + o), y: FLOOR + h / 2, color: 0x232839 }));
      p.push(part(B(len * 2, h, TREAD), { y: FLOOR + h / 2, z: s * (S0 + o), color: 0x1f2433 }));
      for (let t = -len + 0.4; t < len; t += 0.58) {
        if (R() < 0.87) seats.push({ x: s * (S0 + o), y: FLOOR + h, z: t, ry: -s * PI / 2 });
        if (R() < 0.87) seats.push({ x: t, y: FLOOR + h, z: s * (S0 + o), ry: s > 0 ? PI : 0 });
      }
    }
  }
  // ферма со светом, столы судей у ринга
  for (const s of [-1, 1]) {
    p.push(part(B(9, 0.3, 0.3), { y: 8.2, z: s * 4.4, color: 0x0c0e14 }));
    p.push(part(B(0.3, 0.3, 9), { x: s * 4.4, y: 8.2, color: 0x0c0e14 }));
    p.push(part(B(2.6, 0.75, 0.6), { x: s * 4.3, y: FLOOR + 0.375, z: 0, ry: PI / 2, color: 0x16409a }));
  }
  g.add(new THREE.Mesh(faceted(merge(p)), vc()));
  const groups = [0, 1, 2].map((k) => crowd(g, seats.filter((_, i) => i % 3 === k), R, { seated: true }));
  // первые ряды стоят у ринга
  groups.push(crowd(g, standing(R, 36, 4.6, 6), R, { dim: 0.85 }));

  for (const [x, z] of [[-4.4, -4.4], [4.4, -4.4], [-4.4, 4.4], [4.4, 4.4], [0, -4.4], [0, 4.4], [-4.4, 0], [4.4, 0]]) {
    g.add(glow(0xf4f7ff, 3.2, x, 8, z, 0.95));
    if (x && z) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(3.2, 8.6, 18, 1, true).translate(0, -4.3, 0), new THREE.MeshBasicMaterial({
        color: 0xdfe8ff, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide, fog: false,
      }));
      cone.position.set(x, 8, z);
      cone.lookAt(0, -40, 0);
      cone.rotateX(-PI / 2);
      g.add(cone);
    }
  }
  // куб с экранами под крышей
  const face = (c, w, h) => {
    c.fillStyle = '#0a1230'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#c8242b'; c.fillRect(0, 0, w, 12); c.fillRect(0, h - 12, w, 12);
    c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `900 84px ${FONT}`; c.fillText('FIGHT NIGHT', w / 2, 92, w - 30);
    c.fillStyle = '#ffe14d'; c.font = `700 40px ${FONT}`; c.fillText('LIVE  ·  MAIN EVENT', w / 2, 170);
  };
  const tex = canvasTex(512, 256, face);
  const cube = new THREE.Mesh(B(4.6, 2.3, 4.6), [0, 1, 2, 3, 4, 5].map((i) => (i === 2 || i === 3 ? new THREE.MeshBasicMaterial({ color: 0x0a0c12 }) : new THREE.MeshBasicMaterial({ map: tex }))));
  cube.position.y = 10.4;
  g.add(cube);

  const flashes = [0, 1, 2, 3, 4, 5].map(() => { const f = glow(0xffffff, 1.5, 0, -20, 0, 0); g.add(f); return f; });
  const people = bob(groups);
  let flashT = 0;
  return {
    group: g, fog: null, background: 0x06070d, kind: 'arena', cheer: people.cheer,
    update: (dt, t) => {
      const v = people.update(dt, t);
      flashT -= dt * (1 + v * 6);
      if (flashT <= 0) {
        flashT = 0.12 + Math.random() * 0.5;
        const s = seats[(Math.random() * seats.length) | 0], f = flashes[(Math.random() * flashes.length) | 0];
        f.position.set(s.x, s.y + 0.7, s.z);
        f.material.opacity = 1;
      }
      for (const f of flashes) f.material.opacity = Math.max(0, f.material.opacity - dt * 7);
    },
  };
}

const BUILD = { yard: buildYard, gym: buildGym, basement: buildBasement, hall: buildHall, club: buildClub, arena: buildArena };

export function buildVenue(id, seed) {
  const venue = (BUILD[id] || buildGym)(seed);
  venue.id = id;
  return venue;
}
