import * as THREE from 'three';
import { rng, canvasTex, glowTex, part, merge, instanced } from '../../engine/js/util.js';
import { sky, glow } from '../../engine/js/scenery.js';
import { FONT } from '../../engine/js/ui3d.js';
import { vertexLit, cells as cut, faceted } from '../../engine/js/vlit.js';

const cells = (len) => cut(len, 0.5);      // клетка, м

// Окружения. Соглашение: стол стоит в начале координат вдоль Z, игрок — на стороне +Z, пол — y = 0,
// вокруг стола свободно хотя бы 3 м в стороны и 4.5 м вдоль. Каждый build() возвращает
//   { group, fog, background, update(dt, t),
//     floor: { e, mu, kind } — как мяч отскакивает от пола (kind — для звука),
//     bounds — стены комнаты для мяча или null,  ball / table — цвета мяча и стола,
//     cheer(amount) — зрители (если есть) реагируют на очко }.

const PI = Math.PI;
const flat = (geo) => geo.rotateX(-PI / 2);
// Свет считается в вершинах (vlit.js). На улице он одинаков по всей грани, и резать её не нужно; в квартире над
// столом висит лампа, поэтому стены и пол там нарезаны на клетки (plane).
const lam = vertexLit;
const plane = (w, h) => new THREE.PlaneGeometry(w, h, cells(w), cells(h));
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const decal = (params, Mat = null) => {
  const p = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...params };
  return Mat ? new Mat(p) : lam(p);
};
const vcMat = () => lam({ vertexColors: true });   // для граней — вместе с faceted()

// Небо рисуется после всего непрозрачного: закрашиваются только те его пиксели, что остались видны,
// а не весь кадр, поверх которого потом ложатся земля и деревья.
const lateSky = (o) => {
  const m = sky(o);
  m.renderOrder = 10;
  return m;
};

// Ближние к столу экземпляры — первыми: дальние, которые они заслоняют, видеокарта отбросит по глубине,
// не закрашивая. Игрок стоит у стола, так что порядок считается от него.
const nearFirst = (items) => items.sort((a, b) => Math.hypot(a.x, a.z - 1.9) - Math.hypot(b.x, b.z - 1.9));

function speckle(base, colors, n, size = 256, dot = 3) {
  return (c) => {
    const R = rng(n);
    c.fillStyle = base;
    c.fillRect(0, 0, size, size);
    for (let i = 0; i < n; i++) {
      c.fillStyle = colors[(R() * colors.length) | 0];
      c.fillRect(R() * size, R() * size, 1 + R() * dot, 1 + R() * dot);
    }
  };
}

// Картина / экран: плоскость с нарисованной на canvas текстурой.
function board(w, h, pw, ph, draw, Mat = THREE.MeshBasicMaterial) {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new Mat({ map: canvasTex(pw, ph, draw) }));
}

// ============================================================== КВАРТИРА

function buildApartment() {
  const g = new THREE.Group(), R = rng(11);
  const X = 3.6, Z0 = -4.9, Z1 = 4.7, H = 2.8;   // полуширина комнаты, дальняя и ближняя стены, потолок
  const D = Z1 - Z0, zc = (Z0 + Z1) / 2;

  g.add(new THREE.HemisphereLight(0xfff3e0, 0x77614a, 1.7));
  const sun = new THREE.DirectionalLight(0xfff1d6, 1.5);
  sun.position.set(-1.5, 3, -6);
  g.add(sun);
  const bulb = new THREE.PointLight(0xffe0ad, 16, 10, 1.6);
  bulb.position.set(0, 2.2, 0);
  g.add(bulb);

  // паркет
  const parquet = canvasTex(256, 256, (c) => {
    for (let row = 0; row < 8; row++) {
      for (let x = -((row * 90) % 128); x < 256; x += 128) {
        const l = 30 + R() * 12;
        c.fillStyle = `hsl(${26 + R() * 6},${42 + R() * 10}%,${l}%)`;
        c.fillRect(x, row * 32, 127, 31);
        c.fillStyle = 'rgba(40,22,8,0.35)';
        for (let k = 0; k < 5; k++) c.fillRect(x + R() * 120, row * 32 + R() * 30, 14 + R() * 30, 1);
      }
    }
  }, { repeat: [(X * 2) / 1.6, D / 1.6] });
  const floor = new THREE.Mesh(flat(plane(X * 2, D)), lam({ map: parquet }));
  floor.position.z = zc;
  g.add(floor);

  // стены и потолок: дальняя стена — акцентная
  const wall = (w, h, color, x, y, z, ry, rx = 0) => {
    const m = new THREE.Mesh(plane(w, h), lam({ color }));
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    g.add(m);
  };
  wall(X * 2, H, 0x7f9f97, 0, H / 2, Z0, 0);
  wall(X * 2, H, 0xece3d2, 0, H / 2, Z1, PI);
  wall(D, H, 0xece3d2, -X, H / 2, zc, PI / 2);
  wall(D, H, 0xece3d2, X, H / 2, zc, -PI / 2);
  wall(X * 2, D, 0xf6f3ec, 0, H, zc, 0, PI / 2);

  const p = [];
  const box = (w, h, d, x, y, z, color, o = {}) => p.push(part(B(w, h, d), { x, y, z, color, ...o }));
  // плинтусы
  box(X * 2, 0.09, 0.03, 0, 0.045, Z0 + 0.015, 0xf4f1ea);
  box(X * 2, 0.09, 0.03, 0, 0.045, Z1 - 0.015, 0xf4f1ea);
  box(0.03, 0.09, D, -X + 0.015, 0.045, zc, 0xf4f1ea);
  box(0.03, 0.09, D, X - 0.015, 0.045, zc, 0xf4f1ea);

  // окно на дальней стене: за ним день
  const view = board(2.7, 1.45, 256, 128, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#6db4f2');
    gr.addColorStop(0.75, '#d6ecff');
    c.fillStyle = gr;
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(255,255,255,0.85)';
    for (const [x, y, r] of [[50, 30, 16], [70, 34, 20], [95, 30, 14], [190, 46, 15], [208, 50, 18]]) {
      c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    }
    for (let i = 0; i < 14; i++) {
      const bw = 12 + R() * 16, bh = 22 + R() * 40;
      c.fillStyle = `hsl(215,${12 + R() * 10}%,${52 + R() * 18}%)`;
      c.fillRect(i * 19 - 4, h - bh, bw, bh);
    }
    c.fillStyle = '#6f9f5a';
    c.fillRect(0, h - 10, w, 10);
  });
  view.position.set(0, 1.7, Z0 + 0.02);
  g.add(view);
  box(2.9, 0.08, 0.1, 0, 2.46, Z0 + 0.05, 0xfafafa);
  box(2.9, 0.08, 0.1, 0, 0.94, Z0 + 0.05, 0xfafafa);
  box(3.1, 0.05, 0.24, 0, 0.9, Z0 + 0.12, 0xfafafa);
  for (const x of [-1.41, -0.47, 0.47, 1.41]) box(0.07, 1.5, 0.08, x, 1.7, Z0 + 0.05, 0xfafafa);
  box(3.9, 0.04, 0.04, 0, 2.62, Z0 + 0.14, 0x4a3a2a);
  for (const s of [-1, 1]) {
    for (let k = 0; k < 4; k++) box(0.13, 1.95, 0.06, s * (1.5 + k * 0.12), 1.63, Z0 + 0.13 + (k % 2) * 0.03, k % 2 ? 0xd9c49b : 0xcdb686);
  }

  // диван у правой стены, подушки
  const sofa = 0x5c7590;
  box(0.95, 0.4, 2.2, X - 0.55, 0.22, -1.7, sofa);
  box(0.24, 0.55, 2.2, X - 0.14, 0.68, -1.7, sofa);
  for (const z of [-2.9, -0.5]) box(0.95, 0.6, 0.2, X - 0.55, 0.32, z, 0x4f667f);
  for (const z of [-2.35, -1.7, -1.05]) box(0.66, 0.12, 0.6, X - 0.62, 0.48, z, 0x6a849f);
  box(0.14, 0.34, 0.4, X - 0.36, 0.7, -2.45, 0xe0a03a, { rz: 0.25 });
  box(0.14, 0.34, 0.4, X - 0.36, 0.7, -0.95, 0xd9644a, { rz: 0.25 });

  // стеллаж с книгами у левой стены
  const wood = 0x6d4a2c, sx = -X + 0.2;
  box(0.04, 2.1, 1.9, -X + 0.03, 1.05, -2.6, wood);
  for (const z of [-3.55, -1.65]) box(0.36, 2.1, 0.04, sx, 1.05, z, wood);
  for (let k = 0; k < 6; k++) {
    const y = 0.04 + k * 0.41;
    box(0.36, 0.035, 1.9, sx, y, -2.6, wood);
    if (k === 5) break;
    for (let z = -3.5; z < -1.75;) {
      const w = 0.035 + R() * 0.045, h = 0.2 + R() * 0.15;
      if (R() < 0.82) box(0.2 + R() * 0.08, h, w, sx + 0.02, y + 0.018 + h / 2, z + w / 2, new THREE.Color().setHSL(R(), 0.35 + R() * 0.4, 0.3 + R() * 0.35).getHex());
      z += w + 0.004;
    }
  }

  // тумба с телевизором ближе к игроку
  box(0.45, 0.5, 1.7, -X + 0.25, 0.25, 1.6, 0x3b2c20);
  box(0.05, 0.78, 1.36, -X + 0.14, 1.03, 1.6, 0x0d0e11);
  box(0.02, 0.7, 1.28, -X + 0.17, 1.03, 1.6, 0x1c2c44);

  // ковёр под столом
  const rug = new THREE.Mesh(flat(plane(3.0, 4.6)), decal({
    map: canvasTex(128, 192, (c, w, h) => {
      c.fillStyle = '#8c3b36'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#e0c48a'; c.lineWidth = 3; c.strokeRect(7, 7, w - 14, h - 14);
      c.strokeStyle = '#3d2a52'; c.lineWidth = 6; c.strokeRect(18, 18, w - 36, h - 36);
      c.fillStyle = '#e0c48a';
      for (let y = 40; y < h - 30; y += 28) for (let x = 36; x < w - 26; x += 28) { c.beginPath(); c.arc(x, y, 3, 0, 7); c.fill(); }
    }),
  }));
  rug.position.y = 0.006;
  g.add(rug);

  // растение в углу, торшер у дивана, подвес над столом
  p.push(part(new THREE.CylinderGeometry(0.2, 0.15, 0.38, 10), { x: X - 0.5, y: 0.19, z: Z0 + 0.5, color: 0xb86b45 }));
  p.push(part(new THREE.CylinderGeometry(0.025, 0.03, 0.9, 6), { x: X - 0.5, y: 0.8, z: Z0 + 0.5, color: 0x5a4028 }));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * PI * 2;
    p.push(part(new THREE.IcosahedronGeometry(0.26, 1), { x: X - 0.5 + Math.cos(a) * 0.3, y: 1.25 + (i % 3) * 0.2, z: Z0 + 0.5 + Math.sin(a) * 0.3, sy: 0.55, color: i % 2 ? 0x3f8f45 : 0x2f7438 }));
  }
  p.push(part(new THREE.CylinderGeometry(0.015, 0.015, 1.5, 6), { x: X - 0.45, y: 0.75, z: 0.2, color: 0x2a2a2e }));
  p.push(part(new THREE.CylinderGeometry(0.16, 0.02, 0.03, 12), { x: X - 0.45, y: 0.015, z: 0.2, color: 0x2a2a2e }));
  p.push(part(new THREE.CylinderGeometry(0.13, 0.22, 0.3, 12, 1, true), { x: X - 0.45, y: 1.6, z: 0.2, color: 0xf0d9a8 }));
  p.push(part(new THREE.CylinderGeometry(0.006, 0.006, 0.42, 4), { y: H - 0.21, color: 0x222222 }));
  p.push(part(new THREE.CylinderGeometry(0.1, 0.34, 0.2, 16, 1, true), { y: H - 0.5, color: 0x2f3a44 }));
  // дверь за спиной
  box(0.95, 2.08, 0.05, 1.9, 1.04, Z1 - 0.03, 0x8a633e);
  box(1.11, 0.08, 0.07, 1.9, 2.12, Z1 - 0.04, 0xf4f1ea);
  for (const s of [-1, 1]) box(0.08, 2.12, 0.07, 1.9 + s * 0.515, 1.06, Z1 - 0.04, 0xf4f1ea);
  box(0.03, 0.03, 0.12, 1.53, 1.02, Z1 - 0.09, 0xc9c9c9);
  const stuff = new THREE.Mesh(merge(p), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  g.add(stuff);
  g.add(glow(0xffe2ad, 0.9, 0, H - 0.55, 0, 0.9), glow(0xffe2ad, 0.7, X - 0.45, 1.6, 0.2, 0.7));

  // картины
  const art = (w, h, x, y, z, ry, hue) => {
    const m = board(w, h, 96, 96, (c) => {
      c.fillStyle = `hsl(${hue},30%,88%)`; c.fillRect(0, 0, 96, 96);
      for (let i = 0; i < 6; i++) {
        c.fillStyle = `hsla(${hue + R() * 120},60%,${40 + R() * 30}%,0.85)`;
        c.beginPath(); c.arc(R() * 96, R() * 96, 8 + R() * 22, 0, 7); c.fill();
      }
      c.strokeStyle = '#2b2118'; c.lineWidth = 8; c.strokeRect(0, 0, 96, 96);
    }, THREE.MeshLambertMaterial);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    g.add(m);
  };
  art(0.8, 0.6, X - 0.02, 1.75, -2.2, -PI / 2, 20);
  art(0.5, 0.7, X - 0.02, 1.7, -1.2, -PI / 2, 190);
  art(0.9, 0.65, X - 0.02, 1.7, 2.4, -PI / 2, 300);
  art(1.1, 0.75, -1.2, 1.65, Z1 - 0.02, PI, 130);

  return {
    group: g, fog: null, background: 0x15120f,
    floor: { e: 0.8, mu: 0.3, kind: 'wood' },
    bounds: { x0: -X, x1: X, z0: Z0, z1: Z1, y1: H },
    ball: 0xffa733, table: '#1e6b4a',
    update() {},
  };
}

// ================================================================== ПЛЯЖ

function buildBeach() {
  const g = new THREE.Group(), R = rng(23);
  g.add(lateSky({ top: 0x1f7fd6, horizon: 0xc9ecff, bottom: 0xe9d9ae, exp: 0.5 }));
  g.add(new THREE.HemisphereLight(0xe6f5ff, 0xdcc48e, 2.1));
  const sun = new THREE.DirectionalLight(0xfff2d2, 2.6);
  sun.position.set(50, 90, -40);
  g.add(sun);
  g.add(glow(0xfff6d0, 280, 380, 520, -380));

  const sand = canvasTex(256, 256, speckle('#e6d3a3', ['#dcc793', '#efdfb4', '#d3bd86', '#f3e6c0'], 3200), { repeat: [170, 170] });
  g.add(new THREE.Mesh(flat(new THREE.CircleGeometry(520, 48)), lam({ map: sand })));

  // море начинается в 36 метрах перед игроком
  const SHORE = -36;
  const sea = new THREE.Mesh(flat(new THREE.PlaneGeometry(1600, 700)), decal({
    map: canvasTex(8, 256, (c) => {
      const gr = c.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, '#12508f');
      gr.addColorStop(0.7, '#1f86c2');
      gr.addColorStop(0.95, '#58d3d8');
      gr.addColorStop(1, '#bff3ee');
      c.fillStyle = gr;
      c.fillRect(0, 0, 8, 256);
    }),
  }, THREE.MeshBasicMaterial));
  sea.position.set(0, 0.03, SHORE - 350);
  g.add(sea);
  const wet = new THREE.Mesh(flat(new THREE.PlaneGeometry(1600, 7)), decal({ color: 0xc2ab7a }));
  wet.position.set(0, 0.015, SHORE + 3);
  g.add(wet);
  const foam = [0, 1, 2].map((i) => {
    const m = new THREE.Mesh(flat(new THREE.PlaneGeometry(1600, 0.7 - i * 0.15)), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }));
    m.position.y = 0.04;
    g.add(m);
    return m;
  });

  // пальмы: изогнутый ствол и веер листьев
  const palmParts = [];
  let px = 0;
  for (let i = 0; i < 6; i++) {
    palmParts.push(part(new THREE.CylinderGeometry(0.17 - i * 0.012, 0.2 - i * 0.012, 1.25, 7), { x: px, y: 0.6 + i * 1.18, rz: -0.07 - i * 0.035, color: i % 2 ? 0x8a6a45 : 0x7b5d3c }));
    px += 0.1 + i * 0.045;
  }
  const topY = 6 * 1.18 + 0.1;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * PI * 2, droop = 0.25 + (i % 3) * 0.16;
    palmParts.push(part(new THREE.ConeGeometry(0.42, 3.4, 4), {
      x: px + Math.cos(a) * 1.5, y: topY - droop * 1.2, z: -Math.sin(a) * 1.5,
      rz: -(PI / 2 + droop), ry: a, sz: 0.12, color: i % 2 ? 0x3f9a4a : 0x2f8040,
    }));
  }
  for (let i = 0; i < 3; i++) palmParts.push(part(new THREE.SphereGeometry(0.13, 8, 6), { x: px + Math.cos(i * 2.1) * 0.22, y: topY - 0.25, z: Math.sin(i * 2.1) * 0.22, color: 0x5a3f22 }));
  const palms = [[-6.5, -7], [7, -11], [-9, 4], [8.5, 3], [-14, -18], [15, -22], [-20, -6], [22, -4], [-11, 16], [12, 18], [-26, -26], [28, -28], [4, 24], [-30, 12], [32, 10]];
  g.add(instanced(faceted(merge(palmParts)), vcMat(), palms.map(([x, z]) => ({ x, z, s: 0.85 + R() * 0.5, ry: R() * 6 }))));

  // зонты, лежаки, полотенца
  const spots = [[-5.5, -1.5], [6, -4], [-8, -11], [10, -14], [-13, 6], [5.5, 9], [-4, 12], [16, 4], [-18, -14]];
  const colors = [0xff5d5d, 0xffc93c, 0x3cb6ff, 0xff8a3c, 0x7bd66a, 0xff6fb1, 0x4fd1c5, 0xf2f2f2, 0xb58cff];
  g.add(instanced(faceted(new THREE.ConeGeometry(1.5, 0.6, 10)), lam({}), spots.map(([x, z], i) => ({ x, y: 2.25, z, color: colors[i] }))));
  g.add(instanced(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6), lam({ color: 0xf2f2f2 }), spots.map(([x, z]) => ({ x, y: 1.15, z }))));
  const lounger = merge([
    part(B(0.65, 0.07, 1.35), { y: 0.3, z: 0.2, color: 0xffffff }),
    part(B(0.65, 0.07, 0.75), { y: 0.5, z: -0.72, rx: 0.65, color: 0xffffff }),
    part(B(0.6, 0.28, 0.05), { y: 0.14, z: 0.7, color: 0xd9d9d9 }),
    part(B(0.6, 0.28, 0.05), { y: 0.14, z: -0.3, color: 0xd9d9d9 }),
  ]);
  const beds = [];
  spots.forEach(([x, z], i) => {
    beds.push({ x: x - 0.75, z: z + 0.3, ry: R() * 0.5 - 0.25 + (x > 0 ? 0.6 : -0.6), color: colors[(i + 3) % colors.length] });
    if (i % 2) beds.push({ x: x + 0.8, z: z + 0.2, ry: R() * 0.5 - 0.25 + (x > 0 ? 0.6 : -0.6), color: colors[(i + 5) % colors.length] });
  });
  g.add(instanced(lounger, lam({ vertexColors: true }), beds));

  // мелочи на песке: мяч, замок, доски для сёрфа, вышка спасателей
  const p = [];
  p.push(part(new THREE.SphereGeometry(0.22, 14, 10), { x: -3.2, y: 0.22, z: -3.6, color: 0xff5d5d }));
  p.push(part(new THREE.SphereGeometry(0.221, 14, 10, 0, 1.05), { x: -3.2, y: 0.22, z: -3.6, color: 0xffffff }));
  p.push(part(new THREE.SphereGeometry(0.221, 14, 10, 2.1, 1.05), { x: -3.2, y: 0.22, z: -3.6, color: 0xffd23c }));
  for (const [x, z, s] of [[3.4, 3.2, 1], [3.9, 2.8, 0.7], [3.0, 2.7, 0.6]]) {
    p.push(part(new THREE.CylinderGeometry(0.2 * s, 0.26 * s, 0.34 * s, 8), { x, y: 0.17 * s, z, color: 0xd8c18c }));
    p.push(part(new THREE.ConeGeometry(0.2 * s, 0.26 * s, 8), { x, y: 0.47 * s, z, color: 0xcdb47c }));
  }
  for (const [x, z, c, a] of [[-10.5, -4, 0x3cb6ff, 0.2], [-11.1, -4.3, 0xffc93c, -0.15], [11.5, -8, 0xff6fb1, 0.1]]) {
    p.push(part(new THREE.SphereGeometry(1, 12, 8), { x, y: 1.05, z, sx: 0.26, sy: 1.1, sz: 0.04, rz: a, ry: 0.5, color: c }));
  }
  const tx = 17, tz = -19;
  for (const [dx, dz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) p.push(part(B(0.12, 2.6, 0.12), { x: tx + dx, y: 1.3, z: tz + dz, color: 0xf2f2f2 }));
  p.push(part(B(2.4, 0.12, 2.4), { x: tx, y: 2.6, z: tz, color: 0xe9e2d0 }));
  p.push(part(B(2.0, 1.5, 1.6), { x: tx, y: 3.4, z: tz - 0.3, color: 0xd94f4f }));
  p.push(part(B(2.5, 0.1, 2.5), { x: tx, y: 4.25, z: tz, rx: 0.12, color: 0xffffff }));
  // острова на горизонте
  p.push(part(new THREE.IcosahedronGeometry(1, 2), { x: -210, y: -4, z: -520, sx: 110, sy: 26, sz: 50, color: 0x3f7a55 }));
  p.push(part(new THREE.IcosahedronGeometry(1, 2), { x: 260, y: -4, z: -600, sx: 150, sy: 34, sz: 60, color: 0x4a8560 }));
  g.add(new THREE.Mesh(faceted(merge(p)), vcMat()));

  // парусники
  const boatGeo = merge([
    part(B(1.2, 0.5, 3.6), { y: 0.25, color: 0xf4f4f4 }),
    part(new THREE.CylinderGeometry(0.05, 0.05, 4.6, 5), { y: 2.6, color: 0x444444 }),
    part(new THREE.ConeGeometry(1.5, 4.0, 3), { y: 2.9, z: 0.5, sx: 0.04, color: 0xffffff }),
  ]);
  const boats = [[-55, -95], [40, -130], [95, -180]].map(([x, z], i) => {
    const m = new THREE.Mesh(faceted(boatGeo), vcMat());
    m.position.set(x, 0, z);
    m.rotation.y = 0.6 + i;
    m.scale.setScalar(1.5 + i * 0.5);
    g.add(m);
    return m;
  });

  // облака
  const blobs = [];
  for (let i = 0; i < 14; i++) {
    const a = R() * PI * 2, d = 220 + R() * 380, y = 120 + R() * 60;
    const cx = Math.cos(a) * d, cz = Math.sin(a) * d, k = 0.7 + R() * 0.9;
    for (let j = 0; j < 5; j++) blobs.push({ x: cx + (R() - 0.5) * 60 * k, y: y + (R() - 0.5) * 8, z: cz + (R() - 0.5) * 34 * k, sx: (18 + R() * 16) * k, sy: (7 + R() * 5) * k, sz: (13 + R() * 10) * k });
  }
  const clouds = instanced(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9fb4c8, fog: false }), blobs);
  clouds.frustumCulled = false;
  g.add(clouds);

  return {
    group: g, fog: new THREE.Fog(0xc9ecff, 140, 900), background: 0xc9ecff,
    floor: { e: 0.22, mu: 0.7, kind: 'sand' }, bounds: null,
    ball: 0xff9a1f, table: '#1f4f9c',
    update(dt, t) {
      clouds.rotation.y += dt * 0.003;
      foam.forEach((m, i) => {
        const ph = t * 0.55 + i * 1.9;
        m.position.z = SHORE + 1.5 + Math.sin(ph) * 2.2 + i * 1.6;
        m.material.opacity = 0.35 + 0.45 * Math.max(0, Math.cos(ph));
      });
      boats.forEach((m, i) => {
        m.position.y = Math.sin(t * 0.9 + i * 2) * 0.12;
        m.rotation.z = Math.sin(t * 0.7 + i) * 0.05;
      });
    },
  };
}

// =================================================================== ЛЕС

function buildForest() {
  const g = new THREE.Group(), R = rng(37);
  g.add(lateSky({ top: 0x5a9bd8, horizon: 0xd6ebc8, bottom: 0x35502c, exp: 0.7 }));
  g.add(new THREE.HemisphereLight(0xd6f0c8, 0x3a4a28, 1.8));
  const sun = new THREE.DirectionalLight(0xfff0c2, 2.3);
  sun.position.set(-25, 60, 30);
  g.add(sun);

  const ground = canvasTex(256, 256, speckle('#3f6b34', ['#4a7a3c', '#35592c', '#56803f', '#4b4a2a', '#2f5228'], 3200), { repeat: [110, 110] });
  g.add(new THREE.Mesh(flat(new THREE.CircleGeometry(280, 48)), lam({ map: ground })));
  // поляна: вытоптанная трава
  const glade = canvasTex(256, 256, speckle('#718c48', ['#7d9850', '#66803f', '#8a8a52', '#93a35c', '#5f7a3c'], 3000), { repeat: [7, 7] });
  const clearing = new THREE.Mesh(flat(new THREE.CircleGeometry(7.2, 40)), decal({ map: glade }));
  clearing.position.y = 0.01;
  g.add(clearing);

  // деревья кольцом вокруг поляны
  const ico = (r) => new THREE.IcosahedronGeometry(r, 1);
  const pine = merge([
    part(new THREE.CylinderGeometry(0.16, 0.26, 3.2, 6), { y: 1.6, color: 0x5d4025 }),
    part(new THREE.ConeGeometry(1.7, 2.6, 7), { y: 3.6, color: 0x2a5f35 }),
    part(new THREE.ConeGeometry(1.35, 2.3, 7), { y: 4.9, color: 0x2f6b3a }),
    part(new THREE.ConeGeometry(0.95, 2.0, 7), { y: 6.1, color: 0x357a40 }),
    part(new THREE.ConeGeometry(0.55, 1.6, 7), { y: 7.2, color: 0x3d8748 }),
  ]);
  const leafy = merge([
    part(new THREE.CylinderGeometry(0.2, 0.32, 3.4, 6), { y: 1.7, color: 0x6b4a2b }),
    part(ico(1.7), { y: 4.4, color: 0x3f8f3a }),
    part(ico(1.25), { x: 1.0, y: 3.8, z: 0.3, color: 0x4aa044 }),
    part(ico(1.15), { x: -0.9, y: 4.0, z: -0.5, color: 0x37803a }),
    part(ico(1.0), { x: 0.1, y: 5.6, z: 0.2, color: 0x55ab4c }),
  ]);
  const tint = () => new THREE.Color().setHSL(0, 0, 0.7 + R() * 0.3).getHex();
  const pines = [], leafies = [];
  for (let i = 0; i < 420; i++) {
    const a = R() * PI * 2, d = 10 + Math.pow(R(), 1.6) * 90;
    (R() < 0.6 ? pines : leafies).push({ x: Math.cos(a) * d, z: Math.sin(a) * d, s: 1.1 + R() * 1.1, ry: R() * 6, color: tint() });
  }
  g.add(instanced(faceted(pine), vcMat(), nearFirst(pines)), instanced(faceted(leafy), vcMat(), nearFirst(leafies)));

  // подлесок: кусты, папоротники, камни, грибы
  const bushes = [], ferns = [], rocks = [], caps = [], stems = [];
  for (let i = 0; i < 90; i++) {
    const a = R() * PI * 2, d = 7 + R() * 26;
    bushes.push({ x: Math.cos(a) * d, y: 0.3, z: Math.sin(a) * d, sx: 0.6 + R() * 0.8, sy: 0.45 + R() * 0.4, sz: 0.6 + R() * 0.8, ry: R() * 6, color: [0x3c8a3a, 0x4b9c44, 0x2f7434][(R() * 3) | 0] });
  }
  for (let i = 0; i < 110; i++) {
    const a = R() * PI * 2, d = 5.2 + R() * 18;
    ferns.push({ x: Math.cos(a) * d, y: 0.16, z: Math.sin(a) * d, sx: 0.5 + R() * 0.6, sy: 0.35 + R() * 0.3, sz: 0.5 + R() * 0.6, ry: R() * 6, color: [0x4f9a3f, 0x5fae4a, 0x3d8436][(R() * 3) | 0] });
  }
  for (let i = 0; i < 26; i++) {
    const a = R() * PI * 2, d = 4.6 + R() * 22, s = 0.2 + R() * 0.6;
    rocks.push({ x: Math.cos(a) * d, y: s * 0.3, z: Math.sin(a) * d, sx: s * 1.3, sy: s * 0.8, sz: s, ry: R() * 6, color: [0x8b8f8a, 0x777b76, 0x9a9d96][(R() * 3) | 0] });
  }
  for (let k = 0; k < 12; k++) {
    const a = R() * PI * 2, d = 3.8 + R() * 6, cx = Math.cos(a) * d, cz = Math.sin(a) * d;
    for (let i = 0; i < 4; i++) {
      const x = cx + (R() - 0.5) * 0.7, z = cz + (R() - 0.5) * 0.7, s = 0.6 + R() * 0.8;
      stems.push({ x, y: 0.06 * s, z, s });
      caps.push({ x, y: 0.12 * s, z, s, color: k % 3 ? 0xd9442f : 0xc98b4a });
    }
  }
  g.add(instanced(faceted(ico(1)), lam({}), nearFirst(bushes)));
  g.add(instanced(faceted(new THREE.ConeGeometry(1, 1, 7)), lam({}), nearFirst(ferns)));
  g.add(instanced(faceted(new THREE.DodecahedronGeometry(1, 0)), lam({}), rocks));
  g.add(instanced(new THREE.CylinderGeometry(0.02, 0.026, 0.12, 6), lam({ color: 0xf1ead8 }), stems));
  g.add(instanced(faceted(new THREE.SphereGeometry(0.07, 10, 6, 0, PI * 2, 0, PI / 2)), lam({}), caps));

  // брёвна, пень, домик лесника вдалеке
  const p = [];
  p.push(part(new THREE.CylinderGeometry(0.22, 0.24, 3.2, 9), { x: -4.4, y: 0.23, z: -3.4, rz: PI / 2, ry: 0.5, color: 0x6b4a2b }));
  p.push(part(new THREE.CylinderGeometry(0.17, 0.19, 2.4, 9), { x: 4.8, y: 0.18, z: 1.6, rz: PI / 2, ry: -0.9, color: 0x74522f }));
  p.push(part(new THREE.CylinderGeometry(0.34, 0.4, 0.45, 10), { x: 3.4, y: 0.22, z: 3.3, color: 0x6b4a2b }));
  p.push(part(new THREE.CylinderGeometry(0.33, 0.33, 0.02, 10), { x: 3.4, y: 0.455, z: 3.3, color: 0xcfa970 }));
  const cx = -15, cz = -17;
  p.push(part(B(5, 2.6, 4), { x: cx, y: 1.3, z: cz, color: 0x7a5533 }));
  p.push(part(new THREE.CylinderGeometry(0.01, 3.6, 1.8, 4), { x: cx, y: 3.5, z: cz, ry: PI / 4, sz: 1.2, color: 0x4a2f22 }));
  p.push(part(B(0.9, 1.8, 0.1), { x: cx + 0.8, y: 0.9, z: cz + 2.02, color: 0x3d2a1a }));
  p.push(part(B(1.0, 0.8, 0.1), { x: cx - 1.2, y: 1.5, z: cz + 2.02, color: 0xffe9a8 }));
  g.add(new THREE.Mesh(faceted(merge(p)), vcMat()));

  // лучи солнца сквозь кроны и пыльца в воздухе
  const shafts = [];
  for (let i = 0; i < 7; i++) {
    const a = R() * PI * 2, d = 6 + R() * 9;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6 + R() * 1.8, 17), new THREE.MeshBasicMaterial({
      color: 0xfff4c0, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false,
    }));
    m.position.set(Math.cos(a) * d, 7.5, Math.sin(a) * d);
    m.rotation.set(0, R() * PI, 0.42);
    g.add(m);
    shafts.push(m);
  }
  const N = 220, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) pos.set([(R() - 0.5) * 26, 0.4 + R() * 4.5, (R() - 0.5) * 26], i * 3);
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xfff7c9, size: 0.05, map: glowTex(), transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
  g.add(dust);

  return {
    group: g, fog: new THREE.Fog(0xa9c8a0, 18, 100), background: 0xa9c8a0,
    floor: { e: 0.45, mu: 0.55, kind: 'grass' }, bounds: null,
    ball: 0xffffff, table: '#1f4f9c',
    update(dt, t) {
      dust.rotation.y += dt * 0.02;
      dust.position.y = Math.sin(t * 0.3) * 0.25;
      shafts.forEach((m, i) => { m.material.opacity = 0.055 + Math.sin(t * 0.4 + i * 1.7) * 0.025; });
    },
  };
}

// ================================================================= АРЕНА

function buildArena() {
  const g = new THREE.Group(), R = rng(51);
  g.add(new THREE.HemisphereLight(0xb4c2ff, 0x1c1e28, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(3, 14, 6);
  const fill = new THREE.DirectionalLight(0xcfd8ff, 1.0);
  fill.position.set(-4, 10, -8);
  g.add(key, fill);

  const hall = new THREE.Mesh(flat(new THREE.PlaneGeometry(90, 110)), lam({ color: 0x171a24 }));
  g.add(hall);
  // красное покрытие корта
  const CX = 4, CZ = 8;
  const court = new THREE.Mesh(flat(new THREE.PlaneGeometry(CX * 2, CZ * 2)), decal({
    map: canvasTex(128, 256, (c, w, h) => {
      c.fillStyle = '#a5323a'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) { c.fillStyle = R() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)'; c.fillRect(R() * w, R() * h, 2, 2); }
    }),
  }));
  court.position.y = 0.01;
  g.add(court);

  // бортики вокруг корта
  const panelTex = canvasTex(256, 128, (c, w, h) => {
    c.fillStyle = '#16409a'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#0f2f78'; c.fillRect(0, h - 14, w, 14);
    c.fillStyle = '#ffffff';
    c.font = `900 54px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('VR OPEN', w / 2, h / 2 - 4);
  });
  const boards = [];
  for (let x = -CX + 0.7; x < CX; x += 1.42) for (const s of [-1, 1]) boards.push({ x, y: 0.36, z: s * CZ, ry: s > 0 ? PI : 0 });
  for (let z = -CZ + 0.7; z < CZ; z += 1.42) for (const s of [-1, 1]) boards.push({ x: s * CX, y: 0.36, z, ry: -s * PI / 2 });
  const mats = [0, 1, 2, 3].map(() => lam({ color: 0x16409a }));
  mats.push(lam({ map: panelTex }), lam({ map: panelTex }));
  g.add(instanced(B(1.4, 0.72, 0.05), mats, boards));

  // трибуны ступенями с четырёх сторон и зрители на них
  const ROWS = 11, RISE = 0.42, TREAD = 0.85, SX = 6.2, SZ = 11, LX = 13.5, LZ = 15;
  const p = [], seats = [];
  for (let k = 0; k < ROWS; k++) {
    const h = RISE * (k + 1), o = TREAD * k + TREAD / 2;
    for (const s of [-1, 1]) {
      p.push(part(B(TREAD, h, LZ * 2), { x: s * (SX + o), y: h / 2, color: 0x232839 }));
      p.push(part(B((SX + TREAD * ROWS) * 2, h, TREAD), { y: h / 2, z: s * (SZ + o), color: 0x1f2433 }));
      for (let z = -LZ + 0.4; z < LZ; z += 0.56) if (R() < 0.86) seats.push({ x: s * (SX + o), y: h, z, ry: PI / 2 });
      for (let x = -LX + 0.4; x < LX; x += 0.56) if (R() < 0.86) seats.push({ x, y: h, z: s * (SZ + o), ry: 0 });
    }
  }
  // ферма под крышей и судейский столик
  for (const z of [-7, 0, 7]) p.push(part(B(26, 0.3, 0.3), { y: 11.6, z, color: 0x0c0e14 }));
  for (const x of [-9, 9]) p.push(part(B(0.3, 0.3, 30), { x, y: 11.6, color: 0x0c0e14 }));
  p.push(part(B(0.45, 0.72, 0.7), { x: 3.05, y: 0.36, z: 0, color: 0x16409a }));
  p.push(part(B(0.5, 0.45, 0.5), { x: 3.6, y: 0.22, z: 0, color: 0x22252c }));
  p.push(part(B(0.42, 0.55, 0.3), { x: 3.6, y: 0.75, z: 0, ry: PI / 2, color: 0xe9e9e9 }));
  p.push(part(new THREE.IcosahedronGeometry(0.13, 1), { x: 3.6, y: 1.17, z: 0, color: 0xe0ac7e }));
  g.add(new THREE.Mesh(merge(p), new THREE.MeshLambertMaterial({ vertexColors: true })));

  // зритель — туловище и голова отдельными инстансами: цвет рубашки не должен красить лицо
  const bodyGeo = B(0.42, 0.52, 0.28).translate(0, 0.26, 0);
  // голов почти две тысячи, а до ближайшей семь метров: хватает двадцати граней со сглаженными нормалями
  const headGeo = new THREE.IcosahedronGeometry(0.125, 0);
  headGeo.attributes.normal.array.set(headGeo.attributes.position.array.map((v) => v / 0.125));
  headGeo.translate(0, 0.66, 0);
  const shirts = [0xd94f4f, 0x3c7bd9, 0xf2c14e, 0xf2f2f2, 0x4fae6a, 0x8a5bd1, 0x2b2f3a, 0xe8873c];
  const skins = [0xe8c4a0, 0xd9a878, 0xb98a5e, 0x8a5f3c, 0xf0d2b4];
  const crowd = [0, 1, 2].map((k) => {
    const items = seats.filter((_, i) => i % 3 === k).map((s) => ({ ...s, s: 0.9 + R() * 0.2 }));
    const grp = new THREE.Group();
    const bodies = instanced(bodyGeo, lam({}), items.map((s) => ({ ...s, color: shirts[(R() * shirts.length) | 0] })));
    const heads = instanced(headGeo, lam({}), items.map((s) => ({ ...s, color: skins[(R() * skins.length) | 0] })));
    bodies.frustumCulled = heads.frustumCulled = false;
    grp.add(bodies, heads);
    g.add(grp);
    return grp;
  });

  // свет: прожекторы на ферме и их лучи
  for (const [x, z] of [[-9, -7], [9, -7], [-9, 7], [9, 7], [-9, 0], [9, 0], [0, -7], [0, 7]]) {
    g.add(glow(0xf4f7ff, 5, x, 11.3, z, 0.95));
    // только изнанка: дальняя стенка конуса видна и снаружи, и изнутри, а слоёв на экране вдвое меньше
    const cone = new THREE.Mesh(new THREE.ConeGeometry(4.5, 12, 20, 1, true).translate(0, -6, 0), new THREE.MeshBasicMaterial({
      color: 0xdfe8ff, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide, fog: false,
    }));
    cone.position.set(x, 11.3, z);
    cone.lookAt(0, -40, 0);
    cone.rotateX(-PI / 2);
    g.add(cone);
  }

  // экраны над торцевыми трибунами
  for (const s of [-1, 1]) {
    const scr = board(11, 3.4, 512, 160, (c, w, h) => {
      c.fillStyle = '#0a1230'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#16409a'; c.fillRect(0, 0, w, 10); c.fillRect(0, h - 10, w, 10);
      c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = `900 70px ${FONT}`; c.fillText('VR OPEN', w / 2, 62);
      c.fillStyle = '#ffe14d'; c.font = `700 34px ${FONT}`; c.fillText('TABLE 1  ·  LIVE', w / 2, 122);
    });
    scr.position.set(0, 8.4, s * (SZ + TREAD * ROWS + 0.6));
    scr.rotation.y = s > 0 ? PI : 0;
    g.add(scr);
  }

  // вспышки фотоаппаратов на трибунах
  const flashes = [0, 1, 2, 3, 4, 5].map(() => {
    const f = glow(0xffffff, 1.6, 0, -10, 0, 0);
    g.add(f);
    return f;
  });
  let flashT = 0, cheerV = 0;

  return {
    group: g, fog: null, background: 0x06070d,
    floor: { e: 0.78, mu: 0.4, kind: 'court' }, bounds: null,
    ball: 0xffffff, table: '#1b4fa0',
    cheer(amount) { cheerV = Math.max(cheerV, amount); },
    update(dt, t) {
      cheerV = Math.max(0, cheerV - dt * 0.45);
      crowd.forEach((m, i) => { m.position.y = Math.abs(Math.sin(t * (2.2 + i * 0.5) + i * 2)) * (0.012 + cheerV * 0.16); });
      flashT -= dt * (1 + cheerV * 6);
      if (flashT <= 0) {
        flashT = 0.15 + Math.random() * 0.5;
        const s = seats[(Math.random() * seats.length) | 0], f = flashes[(Math.random() * flashes.length) | 0];
        f.position.set(s.x, s.y + 0.7, s.z);
        f.material.opacity = 1;
      }
      for (const f of flashes) f.material.opacity = Math.max(0, f.material.opacity - dt * 7);
    },
  };
}

// ---------------------------------------------------------------------------

export const ENVS = [
  {
    id: 'apartment', name: 'Apartment', short: 'Apartment', desc: 'A living room with a window to the city',
    thumb: 'linear-gradient(180deg,#7f9f97 0%,#7f9f97 30%,#d6ecff 31%,#d6ecff 52%,#ece3d2 53%,#ece3d2 66%,#8a5a35 67%,#6b4424 100%)', build: buildApartment,
  },
  {
    id: 'beach', name: 'Beach', short: 'Beach', desc: 'Sand, palms and the sea',
    thumb: 'linear-gradient(180deg,#1f7fd6 0%,#c9ecff 48%,#1f86c2 49%,#58d3d8 60%,#e6d3a3 61%,#d3bd86 100%)', build: buildBeach,
  },
  {
    id: 'forest', name: 'Forest', short: 'Forest', desc: 'A sunny glade among the pines',
    thumb: 'linear-gradient(180deg,#5a9bd8 0%,#d6ebc8 34%,#2a5f35 35%,#357a40 62%,#718c48 63%,#3f6b34 100%)', build: buildForest,
  },
  {
    id: 'arena', name: 'Arena', short: 'Arena', desc: 'A tournament hall with a crowd',
    thumb: 'radial-gradient(circle at 50% 0%,#f4f7ff 0 6%,transparent 30%),linear-gradient(180deg,#06070d 0%,#232839 45%,#16409a 58%,#16409a 62%,#a5323a 63%,#7a242b 100%)', build: buildArena,
  },
];
