import * as THREE from 'three';
import { canvasTex, part, merge, rng } from '../../engine/js/util.js';
import { TABLE, HL, HW, HEAD_Z, FOOT_Z } from './config.js';
import { POCKETS, RAILS } from './physics.js';
import { vertexLit, cells } from '../../engine/js/vlit.js';

// Бильярдный стол. Игровое поле — вокруг начала координат, длинная сторона вдоль Z, сукно на высоте TABLE.H.
// Борта и лузы строятся из той же геометрии, по которой считает физика (RAILS, POCKETS).

const PI = Math.PI;

// Призма: многоугольник pts ([x, z]) от высоты y0 до y1. Плоские нормали, дно не строится.
function prism(pts, y0, y1) {
  const pos = [];
  let cx = 0, cz = 0;
  for (const p of pts) { cx += p[0] / pts.length; cz += p[1] / pts.length; }
  const tri = (a, b, c, nx, ny, nz) => {
    // порядок вершин подбирается под нужную сторону нормали
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const d = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
    if (d >= 0) pos.push(...a, ...b, ...c); else pos.push(...a, ...c, ...b);
  };
  for (let i = 1; i < pts.length - 1; i++) {
    tri([pts[0][0], y1, pts[0][1]], [pts[i][0], y1, pts[i][1]], [pts[i + 1][0], y1, pts[i + 1][1]], 0, 1, 0);
  }
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const nx = (p[0] + q[0]) / 2 - cx, nz = (p[1] + q[1]) / 2 - cz;
    tri([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], nx, 0, nz);
    tri([p[0], y0, p[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], nx, 0, nz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  return g;
}

export function createTable() {
  const { H, cushion: c, rail, railH } = TABLE;
  const X = HW + c, Z = HL + c;          // внутренний край деревянного поручня
  const OX = X + rail, OZ = Z + rail;    // габарит стола
  const g = new THREE.Group();

  // --- сукно: линия дома и две отметки
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const cushionMat = new THREE.MeshStandardMaterial({ color: 0x1f7a4d, roughness: 0.95, metalness: 0 });
  const paint = (color) => {
    const w = canvas.width, h = canvas.height, R = rng(5);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i++) {
      ctx.fillStyle = R() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(R() * w, R() * h, 1.5, 1.5);
    }
    // освещённая середина, тёмные края
    const gr = ctx.createRadialGradient(w / 2, h / 2, h * 0.15, w / 2, h / 2, h * 0.62);
    gr.addColorStop(0, 'rgba(255,255,255,0.07)');
    gr.addColorStop(1, 'rgba(0,0,0,0.2)');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);
    const vz = (z) => ((Z - z) / (2 * Z)) * h;   // z → строка текстуры (верх холста — ближний торец, +Z)
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect((c / (2 * X)) * w, vz(HEAD_Z) - 0.75, w - (c / X) * w, 1.5);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (const z of [HEAD_Z, FOOT_Z]) {
      ctx.beginPath();
      ctx.arc(w / 2, vz(z), 2.6, 0, PI * 2);
      ctx.fill();
    }
    tex.needsUpdate = true;
    cushionMat.color.set(color).multiplyScalar(0.82);
  };
  // у плоскости после поворота v = 1 — дальний торец (-Z); с выключенным flipY верх холста — это v = 0
  tex.flipY = false;
  const bed = new THREE.Mesh(
    new THREE.PlaneGeometry(X * 2, Z * 2, cells(X * 2, 0.08), cells(Z * 2, 0.08)).rotateX(-PI / 2),
    vertexLit({ map: tex, haze: 0.022 }),
  );
  bed.position.y = H;
  g.add(bed);

  // --- резиновые борта
  const cushions = RAILS.map((r) => prism([r.a, r.b, r.jb, r.ja], H - 0.002, H + railH));
  g.add(new THREE.Mesh(merge(cushions), cushionMat));

  // --- деревянный поручень с вырезами под лузы
  const RV = 0.007;   // вырез чуть шире самой лузы
  const outer = new THREE.Shape();
  const cr = 0.085;
  outer.moveTo(-OX + cr, -OZ);
  outer.lineTo(OX - cr, -OZ);
  outer.absarc(OX - cr, -OZ + cr, cr, -PI / 2, 0);
  outer.lineTo(OX, OZ - cr);
  outer.absarc(OX - cr, OZ - cr, cr, 0, PI / 2);
  outer.lineTo(-OX + cr, OZ);
  outer.absarc(-OX + cr, OZ - cr, cr, PI / 2, PI);
  outer.lineTo(-OX, -OZ + cr);
  outer.absarc(-OX + cr, -OZ + cr, cr, PI, PI * 1.5);
  // контур выреза — объединение прямоугольника поля и кругов луз; строится обходом по лучам из центра
  const hole = new THREE.Path(), N = 900;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * PI * 2, dx = Math.cos(a), dz = Math.sin(a);
    const tr = Math.min(X / Math.abs(dx || 1e-9), Z / Math.abs(dz || 1e-9));
    let t = tr;
    for (const P of POCKETS) {
      const r = P.r + RV, b = P.x * dx + P.z * dz, disc = b * b - (P.x * P.x + P.z * P.z - r * r);
      if (disc <= 0) continue;
      const s = Math.sqrt(disc);
      if (b - s <= tr && b + s > t) t = b + s;
    }
    if (i === 0) hole.moveTo(dx * t, dz * t); else hole.lineTo(dx * t, dz * t);
  }
  hole.closePath();
  outer.holes.push(hole);
  const woodTex = canvasTex(256, 256, (cx, w, h) => {
    const R = rng(21);
    cx.fillStyle = '#ffffff';
    cx.fillRect(0, 0, w, h);
    for (let i = 0; i < 240; i++) {
      cx.fillStyle = `rgba(0,0,0,${0.03 + R() * 0.1})`;
      cx.fillRect(R() * w, 0, 1 + R() * 2.5, h);   // волокна — вдоль длинных бортов
    }
  }, { repeat: [1.5, 3] });
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a3018, map: woodTex, roughness: 0.42, metalness: 0 });
  const frame = new THREE.Mesh(
    new THREE.ExtrudeGeometry(outer, { depth: railH + 0.06, bevelEnabled: false, curveSegments: 8 }).rotateX(-PI / 2),
    wood,
  );
  frame.position.y = H - 0.06;
  g.add(frame);

  // --- лузы: чёрное пятно на сукне и чёрная стенка в вырезе поручня
  const black = [], liner = [];
  for (const P of POCKETS) {
    black.push(part(new THREE.CircleGeometry(P.r, 28).rotateX(-PI / 2), { x: P.x, y: H + 0.0007, z: P.z }));
    const r = P.r + RV - 0.0012, M = 48;
    const out = (k) => {
      const a = (k / M) * PI * 2, x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r;
      return Math.abs(x) > X - 0.002 || Math.abs(z) > Z - 0.002 ? [x, z] : null;
    };
    for (let k = 0; k < M; k++) {
      const p = out(k), q = out(k + 1);
      if (!p || !q) continue;
      const y0 = H - 0.05, y1 = H + railH - 0.003;
      liner.push(p[0], y0, p[1], q[0], y0, q[1], q[0], y1, q[1], p[0], y0, p[1], q[0], y1, q[1], p[0], y1, p[1]);
    }
  }
  const dark = new THREE.MeshBasicMaterial({ color: 0x050506, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  g.add(new THREE.Mesh(merge(black), dark));
  const linerGeo = new THREE.BufferGeometry();
  linerGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(liner), 3));
  g.add(new THREE.Mesh(linerGeo, new THREE.MeshBasicMaterial({ color: 0x0b0b0d, side: THREE.DoubleSide })));

  // --- ромбики-прицелы на поручне, царга, ноги
  const p = [];
  const dot = new THREE.CylinderGeometry(0.007, 0.007, 0.002, 10);
  for (let i = 1; i < 8; i++) {
    if (i === 4) continue;
    for (const s of [-1, 1]) p.push(part(dot, { x: s * (X + rail / 2), y: H + railH + 0.0005, z: -HL + (i * TABLE.L) / 8, color: 0xf2ead6 }));
  }
  for (let i = 1; i < 4; i++) {
    for (const s of [-1, 1]) p.push(part(dot, { x: -HW + (i * TABLE.W) / 4, y: H + railH + 0.0005, z: s * (Z + rail / 2), color: 0xf2ead6 }));
  }
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  p.push(part(B(OX * 2 - 0.05, 0.17, OZ * 2 - 0.05), { y: H - 0.06 - 0.085, color: 0x3a1f10 }));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      p.push(part(B(0.15, H - 0.23, 0.15), { x: sx * (OX - 0.2), y: (H - 0.23) / 2, z: sz * (OZ - 0.28), color: 0x2c170c }));
      p.push(part(B(0.17, 0.035, 0.17), { x: sx * (OX - 0.2), y: 0.0175, z: sz * (OZ - 0.28), color: 0x191009 }));
    }
  }
  g.add(new THREE.Mesh(merge(p), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 })));

  // --- мягкая тень под столом
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(OX * 2 + 1.1, OZ * 2 + 1.1).rotateX(-PI / 2),
    new THREE.MeshBasicMaterial({
      map: canvasTex(64, 64, (cx) => {
        const gr = cx.createRadialGradient(32, 32, 8, 32, 32, 32);
        gr.addColorStop(0, 'rgba(0,0,0,0.7)');
        gr.addColorStop(0.62, 'rgba(0,0,0,0.5)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        cx.fillStyle = gr;
        cx.fillRect(0, 0, 64, 64);
      }),
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }),
  );
  shadow.position.y = 0.012;
  g.add(shadow);

  paint('#1f7a4d');
  return {
    group: g,
    // цвет сукна и дерева задаёт окружение
    setColor(cloth, woodColor = 0x5a3018) {
      paint(cloth);
      wood.color.set(woodColor);
    },
  };
}
