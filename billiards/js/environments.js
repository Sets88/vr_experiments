import * as THREE from 'three';
import { rng, canvasTex, part, merge } from '../../engine/js/util.js';
import { glow } from '../../engine/js/scenery.js';
import { FONT } from '../../engine/js/ui3d.js';
import { ROOM } from './config.js';
import { vertexLit, cells as cut } from '../../engine/js/vlit.js';

const cells = (len) => cut(len, 0.3);      // клетка, м

// Залы. Соглашение: стол стоит в начале координат вдоль Z, пол — y = 0, комната — прямоугольник
// ±ROOM.x на ±ROOM.z высотой ROOM.h; вокруг стола свободный проход не уже полутора метров.
// Середина каждой стены на высоте 1.6–2.5 м занята табло. Каждый build() возвращает
//   { group, lamp — лампа над столом (её прячут в виде сверху), fog, background,
//     cloth — цвет сукна, wood — цвет дерева стола, update(dt, t) }.

const PI = Math.PI;
const X = ROOM.x, Z = ROOM.z, H = ROOM.h;
const flat = (geo) => geo.rotateX(-PI / 2);
// Свет в залах считается в вершинах (vlit.js), поэтому всё длиннее трети метра нарезано на клетки.
const lam = vertexLit;
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d, cells(w), cells(h), cells(d));
const plane = (w, h) => new THREE.PlaneGeometry(w, h, cells(w), cells(h));

// Коробка комнаты: пол с текстурой, четыре стены (дальняя, ближняя, левая, правая), потолок, плинтус.
function room(g, { floor, repeat, walls, ceiling, skirting }) {
  floor.wrapS = floor.wrapT = THREE.RepeatWrapping;
  floor.repeat.set(repeat[0], repeat[1]);
  g.add(new THREE.Mesh(flat(plane(X * 2, Z * 2)), lam({ map: floor })));
  const wall = (w, h, color, x, y, z, ry, rx = 0) => {
    const m = new THREE.Mesh(plane(w, h), lam({ color }));
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    g.add(m);
  };
  wall(X * 2, H, walls[0], 0, H / 2, -Z, 0);
  wall(X * 2, H, walls[1], 0, H / 2, Z, PI);
  wall(Z * 2, H, walls[2], -X, H / 2, 0, PI / 2);
  wall(Z * 2, H, walls[3], X, H / 2, 0, -PI / 2);
  wall(X * 2, Z * 2, ceiling, 0, H, 0, 0, PI / 2);
  const p = [];
  for (const s of [-1, 1]) {
    p.push(part(B(X * 2, 0.1, 0.03), { y: 0.05, z: s * (Z - 0.015), color: skirting }));
    p.push(part(B(0.03, 0.1, Z * 2), { x: s * (X - 0.015), y: 0.05, color: skirting }));
  }
  return p;
}

// Лампа над столом: длинный плафон на двух штангах и свет под ним. Висит выше головы.
// Возвращает группу с самой лампой: её прячут, когда камера смотрит на стол сверху (свет остаётся).
function lamp(g, { shade, light, intensity = 13 }) {
  const y = 2.18, lg = new THREE.Group(), p = [];
  p.push(part(B(0.5, 0.16, 1.9), { y: y + 0.08, color: shade }));
  p.push(part(B(0.56, 0.03, 1.96), { y: y + 0.005, color: 0x16161a }));
  for (const z of [-0.6, 0.6]) p.push(part(B(0.02, H - y - 0.16, 0.02), { y: (H + y + 0.16) / 2, z, color: 0x16161a }));
  lg.add(new THREE.Mesh(merge(p), vc()));
  const bulb = new THREE.Mesh(B(0.4, 0.02, 1.8), new THREE.MeshBasicMaterial({ color: light, toneMapped: false }));
  bulb.position.y = y - 0.005;
  lg.add(bulb);
  for (const z of [-0.6, 0, 0.6]) {
    lg.add(glow(light, 0.9, 0, y - 0.04, z, 0.5));
    const l = new THREE.PointLight(light, intensity / 3, 7, 1.7);
    l.position.set(0, y - 0.25, z);
    g.add(l);
  }
  g.add(lg);
  return lg;
}

// Стойка с киями на стене x = sx · X.
function cueRack(p, sx, z, wood) {
  const x = sx * (X - 0.05);
  p.push(part(B(0.06, 0.08, 0.9), { x, y: 1.55, z, color: wood }));
  p.push(part(B(0.1, 0.05, 0.9), { x: x - sx * 0.02, y: 0.32, z, color: wood }));
  for (let i = 0; i < 5; i++) {
    p.push(part(new THREE.CylinderGeometry(0.007, 0.014, 1.45, 8), { x: x - sx * 0.05, y: 1.07, z: z - 0.32 + i * 0.16, rz: sx * 0.03, color: i % 2 ? 0xd9b77a : 0xe3c58d }));
  }
}

// Вывеска: светящаяся надпись на стене.
function sign(text, color, w, h) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({
    map: canvasTex(512, Math.round((512 * h) / w), (c, cw, ch) => {
      c.clearRect(0, 0, cw, ch);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = `italic 800 ${Math.round(ch * 0.62)}px ${FONT}`;
      c.shadowColor = color;
      c.shadowBlur = 26;
      c.fillStyle = color;
      c.fillText(text, cw / 2, ch / 2);
      c.shadowBlur = 8;
      c.fillStyle = '#ffffff';
      c.globalAlpha = 0.75;
      c.fillText(text, cw / 2, ch / 2);
    }),
    transparent: true, toneMapped: false, depthWrite: false,
  }));
  return m;
}

const vc = () => vertexLit({ vertexColors: true });

// ================================================================== ПАБ

function buildPub() {
  const g = new THREE.Group(), R = rng(31);
  g.add(new THREE.HemisphereLight(0xffe2b8, 0x3a2414, 0.9));
  const fill = new THREE.DirectionalLight(0xffd9a8, 0.5);
  fill.position.set(2, 3, 4);
  g.add(fill);

  const planks = canvasTex(256, 256, (c) => {
    for (let row = 0; row < 8; row++) {
      for (let x = -((row * 70) % 128); x < 256; x += 128) {
        c.fillStyle = `hsl(${22 + R() * 6},${38 + R() * 10}%,${17 + R() * 7}%)`;
        c.fillRect(x, row * 32, 127, 31);
        c.fillStyle = 'rgba(0,0,0,0.3)';
        for (let k = 0; k < 4; k++) c.fillRect(x + R() * 110, row * 32 + R() * 30, 12 + R() * 30, 1);
      }
    }
  });
  const p = room(g, { floor: planks, repeat: [X / 0.9, Z / 0.9], walls: [0x6b2e24, 0x7a3a2c, 0x7a3a2c, 0x7a3a2c], ceiling: 0x2a1c14, skirting: 0x2a170c });
  const box = (w, h, d, x, y, z, color, o = {}) => p.push(part(B(w, h, d), { x, y, z, color, ...o }));
  const lampGroup = lamp(g, { shade: 0x1f6b3f, light: 0xffe9c4 });

  // деревянные панели по низу стен
  const wood = 0x4a2a16;
  for (const s of [-1, 1]) {
    box(X * 2, 1.0, 0.04, 0, 0.5, s * (Z - 0.02), wood);
    box(0.04, 1.0, Z * 2, s * (X - 0.02), 0.5, 0, wood);
    box(X * 2, 0.05, 0.07, 0, 1.02, s * (Z - 0.035), 0x321a0c);
    box(0.07, 0.05, Z * 2, s * (X - 0.035), 1.02, 0, 0x321a0c);
  }
  // барная стойка в дальнем левом углу, табуреты, полки с бутылками
  const bx = -X + 0.75, bz = -Z + 1.55;
  box(0.62, 1.05, 2.5, bx, 0.525, bz, 0x3a2012);
  box(0.74, 0.06, 2.6, bx + 0.04, 1.08, bz, 0x1c110a);
  for (const z of [-0.8, 0, 0.8]) {
    p.push(part(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 14), { x: bx + 0.75, y: 0.76, z: bz + z, color: 0x7a1f1f }));
    p.push(part(new THREE.CylinderGeometry(0.025, 0.025, 0.73, 8), { x: bx + 0.75, y: 0.37, z: bz + z, color: 0x9a9aa2 }));
    p.push(part(new THREE.CylinderGeometry(0.19, 0.19, 0.02, 14), { x: bx + 0.75, y: 0.01, z: bz + z, color: 0x9a9aa2 }));
  }
  for (const y of [1.45, 1.85]) {
    box(0.2, 0.03, 2.3, -X + 0.12, y, bz, 0x321a0c);
    for (let z = bz - 1.05; z < bz + 1.05; z += 0.13 + R() * 0.06) {
      const h = 0.2 + R() * 0.12;
      p.push(part(new THREE.CylinderGeometry(0.03, 0.036, h, 8), { x: -X + 0.12, y: y + 0.015 + h / 2, z, color: new THREE.Color().setHSL(0.05 + R() * 0.35, 0.55, 0.22 + R() * 0.25).getHex() }));
    }
  }
  cueRack(p, 1, -2.6, 0x321a0c);
  // картины
  box(0.04, 0.7, 1.0, X - 0.03, 1.75, 2.5, 0x1c110a);
  box(0.045, 0.6, 0.9, X - 0.03, 1.75, 2.5, 0x8a6a3a);
  g.add(new THREE.Mesh(merge(p), vc()));

  const neon = sign('Pool & Bar', '#ff5a3c', 1.9, 0.5);
  neon.position.set(-1.9, 2.25, Z - 0.03);
  neon.rotation.y = PI;
  g.add(neon);
  const neon2 = sign('Cues & Brews', '#ffd24a', 1.8, 0.42);
  neon2.position.set(1.9, 2.3, -Z + 0.03);
  g.add(neon2);

  return {
    group: g, lamp: lampGroup, fog: null, background: 0x120b08, cloth: '#1f7a4d', wood: 0x5a3018,
    update(dt, t) { neon.material.opacity = 0.86 + Math.sin(t * 13) * 0.04 + (Math.sin(t * 0.7) > 0.97 ? -0.4 : 0); },
  };
}

// ================================================================= КЛУБ

function buildClub() {
  const g = new THREE.Group(), R = rng(47);
  g.add(new THREE.HemisphereLight(0x8fa8ff, 0x10121c, 0.75));
  const fill = new THREE.DirectionalLight(0x9fb4ff, 0.35);
  fill.position.set(-2, 3, 3);
  g.add(fill);

  const carpet = canvasTex(256, 256, (c) => {
    c.fillStyle = '#161a2a';
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = R() < 0.5 ? 'rgba(90,110,190,0.16)' : 'rgba(0,0,0,0.25)';
      c.fillRect(R() * 256, R() * 256, 2, 2);
    }
    c.strokeStyle = 'rgba(90,130,255,0.22)';
    c.lineWidth = 2;
    for (let k = -256; k < 512; k += 64) {
      c.beginPath(); c.moveTo(k, 0); c.lineTo(k + 256, 256); c.stroke();
      c.beginPath(); c.moveTo(k + 256, 0); c.lineTo(k, 256); c.stroke();
    }
  });
  const p = room(g, { floor: carpet, repeat: [X / 0.8, Z / 0.8], walls: [0x171a28, 0x171a28, 0x1c2032, 0x1c2032], ceiling: 0x0c0d14, skirting: 0x0a0b10 });
  const box = (w, h, d, x, y, z, color, o = {}) => p.push(part(B(w, h, d), { x, y, z, color, ...o }));
  const lampGroup = lamp(g, { shade: 0x16161c, light: 0xf2f6ff, intensity: 15 });

  // светящиеся полосы под потолком и вертикальные — по углам
  const strips = [];
  const strip = (w, h, d, x, y, z, color) => {
    const m = new THREE.Mesh(B(w, h, d), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    m.position.set(x, y, z);
    g.add(m);
    strips.push(m);
  };
  for (const s of [-1, 1]) {
    strip(X * 2 - 0.3, 0.035, 0.035, 0, H - 0.22, s * (Z - 0.03), 0x2f7bff);
    strip(0.035, 0.035, Z * 2 - 0.3, s * (X - 0.03), H - 0.22, 0, 0xc23bff);
    for (const sz of [-1, 1]) strip(0.035, H - 0.5, 0.035, s * (X - 0.04), H / 2, sz * (Z - 0.04), 0x2f7bff);
  }
  const l1 = new THREE.PointLight(0x2f7bff, 9, 9, 1.6), l2 = new THREE.PointLight(0xc23bff, 9, 9, 1.6);
  l1.position.set(0, 2.7, -Z + 0.5);
  l2.position.set(X - 0.5, 2.7, 0);
  g.add(l1, l2);

  // диваны вдоль ближней стены и столики
  for (const sx of [-1, 1]) {
    const x = sx * 1.9, z = Z - 0.5;
    box(1.9, 0.38, 0.75, x, 0.21, z, 0x2a2f4a);
    box(1.9, 0.5, 0.2, x, 0.65, z + 0.3, 0x232842);
    for (const s of [-1, 1]) box(0.16, 0.56, 0.75, x + s * 0.95, 0.3, z, 0x1f2338);
    p.push(part(new THREE.CylinderGeometry(0.3, 0.3, 0.035, 18), { x, y: 0.52, z: z - 0.95, color: 0x0e0f16 }));
    p.push(part(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8), { x, y: 0.26, z: z - 0.95, color: 0x6a6f85 }));
    p.push(part(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 14), { x, y: 0.01, z: z - 0.95, color: 0x6a6f85 }));
  }
  cueRack(p, -1, -2.7, 0x0e0f16);
  g.add(new THREE.Mesh(merge(p), vc()));

  const neon = sign('NIGHT POOL', '#39d6ff', 2.0, 0.46);
  neon.position.set(-1.95, 2.3, -Z + 0.03);
  g.add(neon);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.018, 8, 40), new THREE.MeshBasicMaterial({ color: 0xff3d9a, toneMapped: false }));
  ring.position.set(2.1, 2.2, -Z + 0.05);
  g.add(ring);
  const eight = sign('8', '#ff3d9a', 0.5, 0.6);
  eight.position.set(2.1, 2.2, -Z + 0.04);
  g.add(eight);

  return {
    group: g, lamp: lampGroup, fog: null, background: 0x05060a, cloth: '#1b4fa0', wood: 0x1a1a20,
    update(dt, t) {
      const k = 0.85 + Math.sin(t * 1.3) * 0.15;
      l1.intensity = 9 * k;
      l2.intensity = 9 * (1.7 - k);
    },
  };
}

// ================================================================= ЛОФТ

function buildLoft() {
  const g = new THREE.Group(), R = rng(63);
  g.add(new THREE.HemisphereLight(0xfff6e8, 0x6a6258, 1.5));
  const sun = new THREE.DirectionalLight(0xfff0d8, 1.2);
  sun.position.set(-2, 3, -5);
  g.add(sun);

  const concrete = canvasTex(256, 256, (c) => {
    c.fillStyle = '#8f8b84';
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1800; i++) {
      c.fillStyle = R() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
      c.fillRect(R() * 256, R() * 256, 2 + R() * 6, 2 + R() * 6);
    }
    c.strokeStyle = 'rgba(40,36,30,0.35)';
    c.lineWidth = 2;
    c.strokeRect(1, 1, 254, 254);
  });
  const p = room(g, { floor: concrete, repeat: [X / 1.2, Z / 1.2], walls: [0xe6e0d4, 0xe6e0d4, 0xa2553c, 0xe6e0d4], ceiling: 0xf2efe8, skirting: 0x3a3a3c });
  const box = (w, h, d, x, y, z, color, o = {}) => p.push(part(B(w, h, d), { x, y, z, color, ...o }));
  const lampGroup = lamp(g, { shade: 0x23252b, light: 0xfff4dc, intensity: 7 });

  // кирпичная кладка на левой стене
  const brick = new THREE.Mesh(plane(Z * 2, H), lam({
    map: canvasTex(256, 128, (c) => {
      c.fillStyle = '#6e5a50';
      c.fillRect(0, 0, 256, 128);
      for (let row = 0; row < 8; row++) {
        for (let x = row % 2 ? -16 : 0; x < 256; x += 32) {
          c.fillStyle = `hsl(${12 + R() * 8},${42 + R() * 14}%,${34 + R() * 12}%)`;
          c.fillRect(x + 1, row * 16 + 1, 30, 14);
        }
      }
    }, { repeat: [Z * 2 / 1.6, H / 0.8] }),
  }));
  brick.position.set(-X + 0.005, H / 2, 0);
  brick.rotation.y = PI / 2;
  g.add(brick);

  // два окна на дальней стене — по бокам от табло
  for (const sx of [-1, 1]) {
    const view = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.9), new THREE.MeshBasicMaterial({
      map: canvasTex(128, 192, (c, w, h) => {
        const gr = c.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, '#6db4f2');
        gr.addColorStop(0.7, '#dcefff');
        c.fillStyle = gr;
        c.fillRect(0, 0, w, h);
        for (let i = 0; i < 9; i++) {
          const bw = 10 + R() * 14, bh = 30 + R() * 60;
          c.fillStyle = `hsl(215,${10 + R() * 10}%,${50 + R() * 20}%)`;
          c.fillRect(i * 15 - 4, h - bh, bw, bh);
        }
      }),
    }));
    view.position.set(sx * 2.2, 1.65, -Z + 0.02);
    g.add(view);
    box(1.4, 0.07, 0.1, sx * 2.2, 2.63, -Z + 0.05, 0x2b2c30);
    box(1.4, 0.07, 0.14, sx * 2.2, 0.67, -Z + 0.07, 0x2b2c30);
    for (const s of [-1, 0, 1]) box(0.06, 1.96, 0.08, sx * 2.2 + s * 0.67, 1.65, -Z + 0.05, 0x2b2c30);
    box(1.34, 0.05, 0.08, sx * 2.2, 1.65, -Z + 0.05, 0x2b2c30);
  }
  // диван и ковёр у ближней стены, растения в углах
  box(2.2, 0.36, 0.85, -1.6, 0.2, Z - 0.55, 0x8c8478);
  box(2.2, 0.5, 0.22, -1.6, 0.62, Z - 0.22, 0x7d766b);
  for (const s of [-1, 1]) box(0.18, 0.52, 0.85, -1.6 + s * 1.1, 0.28, Z - 0.55, 0x736c62);
  for (const [x, z] of [[X - 0.45, Z - 0.45], [X - 0.45, -Z + 0.45]]) {
    p.push(part(new THREE.CylinderGeometry(0.2, 0.15, 0.4, 12), { x, y: 0.2, z, color: 0x3a3a3c }));
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * PI * 2, l = 0.55 + R() * 0.5;
      p.push(part(new THREE.ConeGeometry(0.07, l, 5), { x: x + Math.cos(a) * 0.14, y: 0.4 + l / 2 - 0.05, z: z + Math.sin(a) * 0.14, rx: Math.sin(a) * 0.35, rz: -Math.cos(a) * 0.35, color: new THREE.Color().setHSL(0.3 + R() * 0.06, 0.5, 0.22 + R() * 0.12).getHex() }));
    }
  }
  cueRack(p, 1, 2.6, 0x2b2c30);
  g.add(new THREE.Mesh(merge(p), vc()));

  return { group: g, lamp: lampGroup, fog: null, background: 0xdcd6ca, cloth: '#7c2030', wood: 0x2a2c31, update() {} };
}

// ---------------------------------------------------------------------------

export const ENVS = [
  {
    id: 'pub', name: 'Pub', short: 'Pub', desc: 'Warm wood, a bar and green cloth',
    thumb: 'radial-gradient(ellipse at 50% 62%,#1f7a4d 0 26%,transparent 27%),linear-gradient(180deg,#2a1c14 0%,#6b2e24 22%,#6b2e24 55%,#4a2a16 56%,#3a2012 100%)', build: buildPub,
  },
  {
    id: 'club', name: 'Night club', short: 'Night club', desc: 'Dark hall, neon and blue cloth',
    thumb: 'radial-gradient(ellipse at 50% 62%,#1b4fa0 0 26%,transparent 27%),linear-gradient(180deg,#2f7bff 0 4%,#0c0d14 5%,#171a28 55%,#c23bff 56% 58%,#161a2a 59%)', build: buildClub,
  },
  {
    id: 'loft', name: 'Loft', short: 'Loft', desc: 'Daylight, brick and burgundy cloth',
    thumb: 'radial-gradient(ellipse at 50% 62%,#7c2030 0 26%,transparent 27%),linear-gradient(180deg,#f2efe8 0%,#e6e0d4 20%,#a2553c 21%,#a2553c 55%,#8f8b84 56%,#8f8b84 100%)', build: buildLoft,
  },
];
