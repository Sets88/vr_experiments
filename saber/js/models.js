import * as THREE from 'three';

// Вещи игрока и его руки — настоящими мешами (их видно в упор, коробками тут не обойтись): рукоять меча,
// метательный нож, лук, стрела, кисть в перчатке — сжатая на рукояти и раскрытая. Каждая вещь — одна геометрия с
// цветами в вершинах; оси — те же, что были у коробок: рукоять меча, нож и лук стоят вдоль Y,
// наконечник стрелы смотрит в −Z.

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);
const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const RX = (a) => new THREE.Matrix4().makeRotationX(a), RZ = (a) => new THREE.Matrix4().makeRotationZ(a), RY = (a) => new THREE.Matrix4().makeRotationY(a);
const mul = (...ms) => ms.reduce((a, b) => a.clone().multiply(b));

// Склеивает части [геометрия, цвет, матрица или null] в одну геометрию без индексов.
function merge(list) {
  const parts = [];
  let n = 0;
  for (const [g, hex, m] of list) {
    const q = g.index ? g.toNonIndexed() : g.clone();
    if (m) q.applyMatrix4(m);
    n += q.attributes.position.count;
    parts.push([q, new THREE.Color(hex)]);
  }
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const [q, c] of parts) {
    const k = q.attributes.position.count;
    pos.set(q.attributes.position.array.subarray(0, k * 3), o * 3);
    nrm.set(q.attributes.normal.array.subarray(0, k * 3), o * 3);
    for (let i = 0; i < k; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; }
    o += k;
    q.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// Тело вращения вокруг Y по точкам [радиус, y].
const lathe = (pts, seg = 20) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
// Капсула от a до b.
function capsule(a, b, r, hex, seg = 8) {
  _a.set(a[0], a[1], a[2]); _b.set(b[0], b[1], b[2]);
  const len = _a.distanceTo(_b);
  _b.sub(_a).normalize();
  _q.setFromUnitVectors(UP, _b);
  _a.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return [new THREE.CapsuleGeometry(r, len, 4, seg), hex, new THREE.Matrix4().compose(_a, _q, _s)];
}
// Плашка со скруглёнными рёбрами: контур pts [[x, y]…] в плоскости XY, толщина depth вдоль Z (середина — в нуле).
function slab(pts, depth, bevel = 0.003) {
  const sh = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: depth - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -(depth - bevel * 2) / 2);
  return g;
}

const STEEL = 0x9aa0aa, DARK = 0x23262d, BLACK = 0x15171b, RED = 0xc0392b, BRASS = 0xa8883c;

// Рукоять светового меча: ноль — середина, клинок выходит вверх.
export function hiltGeo() {
  const list = [
    [lathe([[0, -0.136], [0.013, -0.136], [0.0205, -0.129], [0.0205, -0.113], [0.016, -0.108], [0.016, -0.1]]), DARK, null],                       // навершие
    [lathe([[0.016, -0.1], [0.0165, -0.01], [0.0185, -0.004], [0.0185, 0.07], [0.015, 0.076], [0.014, 0.09]]), STEEL, null],                      // корпус
    [lathe([[0.014, 0.09], [0.021, 0.096], [0.0235, 0.12], [0.0195, 0.124], [0.0125, 0.124], [0.0125, 0.1], [0, 0.1]]), DARK, null],              // раструб
    [new THREE.CylinderGeometry(0.0115, 0.0115, 0.004, 16), 0xdde4ee, T(0, 0.103, 0)],                                                             // линза
    [new THREE.BoxGeometry(0.007, 0.03, 0.013), RED, T(0.0195, 0.04, 0)],                                                                          // включатель
    [new THREE.CylinderGeometry(0.004, 0.004, 0.006, 10), BRASS, mul(T(0.0215, 0.015, 0), RZ(Math.PI / 2))],
    [new THREE.BoxGeometry(0.006, 0.05, 0.02), DARK, T(-0.0185, 0.03, 0)],                                                                         // скоба для пояса
    [new THREE.TorusGeometry(0.007, 0.002, 6, 12), STEEL, mul(T(-0.0235, 0.008, 0), RY(Math.PI / 2))],
  ];
  for (let i = 0; i < 7; i++) list.push([lathe([[0.0165, -0.006], [0.0195, -0.003], [0.0195, 0.003], [0.0165, 0.006]], 18), BLACK, T(0, -0.092 + i * 0.0125, 0)]);      // рёбра хвата
  return merge(list);
}

// Метательный нож: стоит вдоль Y — рукоять в нуле (её держит кулак), клинок вверх, остриё в (0, 0.235, 0).
export function knifeGeo() {
  const list = [
    [slab([[-0.016, 0.06], [0.016, 0.06], [0.0145, 0.165], [0, 0.235], [-0.0145, 0.165]], 0.005, 0.002), 0xcfd5de, null],              // клинок
    [slab([[-0.004, 0.064], [0.004, 0.064], [0.003, 0.17], [-0.003, 0.17]], 0.0066, 0.001), 0x8a909a, null],                           // дол
    [new THREE.BoxGeometry(0.05, 0.008, 0.014), DARK, T(0, 0.056, 0)],                                                                // гарда
    [lathe([[0, -0.066], [0.0115, -0.066], [0.014, -0.058], [0.0125, -0.01], [0.0135, 0.05], [0, 0.05]], 12), BLACK, null],          // рукоять
    [lathe([[0, -0.076], [0.011, -0.076], [0.0145, -0.07], [0.011, -0.064], [0, -0.064]], 12), BRASS, null],                          // навершие
  ];
  for (let i = 0; i < 4; i++) list.push([lathe([[0.0125, -0.004], [0.0148, -0.002], [0.0148, 0.002], [0.0125, 0.004]], 12), RED, T(0, -0.045 + i * 0.024, 0)]);
  return merge(list);
}
export const KNIFE_TIP = 0.235;

// Лук: рукоять в нуле, плечи вдоль Y, концы отогнуты к стрелку (+Z) — тетива цепляется в (0, ±0.56, 0.075).
export function bowGeo() {
  const half = [[0.56, 0.075], [0.53, 0.058], [0.47, 0.03], [0.38, 0.0], [0.28, -0.022], [0.17, -0.03], [0.075, -0.022]];
  const line = [...half.map(([y, z]) => [y, z]), [0, -0.016], ...half.slice().reverse().map(([y, z]) => [-y, z])];
  const curve = new THREE.CatmullRomCurve3(line.map(([y, z]) => new THREE.Vector3(0, y, z)));
  const N = 56, R = 8, pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, p = curve.getPoint(u), t = curve.getTangent(u), y = Math.abs(p.y);
    // плечо: широкое и тонкое, к концу сужается; у рукояти — круглее
    const k = Math.min(1, y / 0.1), w = 0.017 - 0.008 * (y / 0.56) + (1 - k) * 0.001, th = 0.0065 + (1 - k) * 0.012 - 0.002 * (y / 0.56);
    const nx = 0, ny = -t.z, nz = t.y;      // нормаль в плоскости лука
    for (let j = 0; j < R; j++) {
      const a = (j / R) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(p.x + c * w, p.y + ny * s * th, p.z + nz * s * th);
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < R; j++) {
    const a = i * R + j, b = i * R + ((j + 1) % R), c = a + R, d = b + R;
    idx.push(a, c, b, b, c, d);
  }
  const limbs = new THREE.BufferGeometry();
  limbs.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  limbs.setIndex(idx);
  limbs.computeVertexNormals();
  const list = [
    [limbs, 0x8a6a3a, null],
    [lathe([[0.0, -0.07], [0.017, -0.07], [0.0205, -0.06], [0.0205, 0.06], [0.017, 0.07], [0, 0.07]], 14), 0x3a2618, T(0, 0, -0.018)],        // обмотка рукояти
    [new THREE.BoxGeometry(0.03, 0.008, 0.03), 0x5a4326, T(0.006, 0.074, -0.02)],                                                           // полочка для стрелы
  ];
  for (const q of [1, -1]) {
    list.push([new THREE.SphereGeometry(0.0085, 8, 6), 0x5a4326, T(0, q * 0.562, 0.076)]);
    for (let i = 0; i < 3; i++) list.push([lathe([[0.0, -0.006], [0.0215, -0.006], [0.0215, 0.006], [0, 0.006]], 12), 0x241810, T(0, q * (0.03 + i * 0.016), -0.018)]);
  }
  return merge(list);
}

// Стрела: наконечник в нуле, древко тянется назад (+Z) на 0.72 м.
export function arrowGeo() {
  const list = [
    [new THREE.CylinderGeometry(0.0042, 0.0042, 0.69, 8), 0xc8a878, mul(T(0, 0, 0.375), RX(Math.PI / 2))],
    [new THREE.ConeGeometry(0.0105, 0.05, 8), 0x9aa0aa, mul(T(0, 0, 0.005), RX(-Math.PI / 2))],
    [new THREE.CylinderGeometry(0.0055, 0.0055, 0.012, 8), 0x9aa0aa, mul(T(0, 0, 0.034), RX(Math.PI / 2))],
    [new THREE.CylinderGeometry(0.005, 0.005, 0.012, 8), 0x7a2a22, mul(T(0, 0, 0.716), RX(Math.PI / 2))],
  ];
  for (let i = 0; i < 3; i++) list.push([slab([[-0.04, 0.004], [0.035, 0.004], [0.04, 0.012], [0.02, 0.019], [-0.03, 0.019]], 0.0016, 0.0004), 0xd8d2c0, mul(T(0, 0, 0.66), RZ((i * Math.PI * 2) / 3), RY(Math.PI / 2))]);
  return merge(list);
}

const GLOVE = 0x2a2d34, PAD = 0x3d4350, CUFF = 0x4a5060;
// Кисть в перчатке в осях того, что она держит: предмет — вдоль Y сквозь кулак, запястье — к +Z. side: +1 —
// правая. grip — пальцы сомкнуты вокруг оси Y; иначе ладонь раскрыта, пальцы чуть согнуты и смотрят в −Z.
export function handGeo(side, grip) {
  const list = [], X = (x) => x * side;
  const fr = [0.0098, 0.0102, 0.0096, 0.0086];
  if (grip) {
    list.push(capsule([X(0.03), 0.026, 0.012], [X(0.03), -0.03, 0.016], 0.022, GLOVE, 10));                    // пясть: тыльная сторона
    list.push(capsule([X(0.012), 0.02, 0.034], [X(0.014), -0.03, 0.036], 0.02, GLOVE, 10));                    // основание ладони
    const R = 0.03, ang = [28, 100, 168, 228].map((d) => (d * Math.PI) / 180);
    for (let k = 0; k < 4; k++) {
      const y = 0.035 - k * 0.0225, r = fr[k], pts = ang.map((a, i) => [X(R * Math.cos(a) * (1 - 0.06 * i)), y - 0.002 * i, -R * Math.sin(a) * (1 - 0.06 * i) - 0.002]);
      for (let i = 0; i < 3; i++) list.push(capsule(pts[i], pts[i + 1], r * (1 - 0.07 * i), GLOVE));
      list.push([new THREE.SphereGeometry(r * 1.25, 8, 6), PAD, T(pts[0][0] + X(0.003), pts[0][1], pts[0][2])]);      // костяшки
    }
    // большой палец — поверх остальных
    list.push(capsule([X(0.02), 0.03, 0.036], [X(0.0), 0.052, 0.018], 0.0125, GLOVE));
    list.push(capsule([X(0.0), 0.052, 0.018], [X(-0.024), 0.056, -0.004], 0.0108, GLOVE));
  } else {
    list.push(capsule([X(0.012), 0.028, 0.004], [X(0.012), -0.03, 0.008], 0.017, GLOVE, 10));
    list.push(capsule([X(0.012), 0.022, 0.032], [X(0.013), -0.028, 0.034], 0.018, GLOVE, 10));
    for (let k = 0; k < 4; k++) {
      const y = 0.036 - k * 0.023, r = fr[k], len = [0.9, 1, 0.95, 0.78][k], sp = (1.5 - k) * 0.004;
      const pts = [[X(0.012), y, -0.02], [X(0.009), y + sp, -0.02 - 0.04 * len], [X(0.001), y + sp * 1.7, -0.02 - 0.066 * len], [X(-0.011), y + sp * 2.2, -0.02 - 0.085 * len]];
      for (let i = 0; i < 3; i++) list.push(capsule(pts[i], pts[i + 1], r * (1 - 0.07 * i), GLOVE));
      list.push([new THREE.SphereGeometry(r * 1.2, 8, 6), PAD, T(pts[0][0] + X(0.004), pts[0][1], pts[0][2])]);
    }
    list.push(capsule([X(0.008), 0.034, 0.03], [X(-0.002), 0.064, 0.006], 0.0125, GLOVE));
    list.push(capsule([X(-0.002), 0.064, 0.006], [X(-0.01), 0.078, -0.02], 0.0108, GLOVE));
  }
  // запястье и крага
  const wx = grip ? 0.022 : 0.012;
  list.push([lathe([[0.0, -0.005], [0.027, -0.005], [0.03, 0.0], [0.031, 0.05], [0.033, 0.055], [0.036, 0.12], [0.033, 0.125], [0, 0.125]], 14), CUFF, mul(T(X(wx), -0.004, 0.048), RX(Math.PI / 2 - 0.08))]);
  list.push([lathe([[0.0325, -0.006], [0.0345, -0.003], [0.0345, 0.003], [0.0325, 0.006]], 14), PAD, mul(T(X(wx), -0.006, 0.075), RX(Math.PI / 2 - 0.08))]);
  return merge(list);
}

// Пачка одинаковых предметов (стрелы).
export class Props {
  constructor(scene, geo, mat, max) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.max = max;
    this.n = 0;
    scene.add(this.mesh);
  }

  begin() { this.n = 0; }

  // e — матрица (16 чисел).
  put(e) {
    if (this.n >= this.max) return;
    this.mesh.instanceMatrix.array.set(e, this.n++ * 16);
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// Один предмет: меш, которому каждый кадр ставят матрицу (или прячут).
export function prop(scene, geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.matrixAutoUpdate = false;
  m.frustumCulled = false;
  m.visible = false;
  scene.add(m);
  return m;
}
// Показывает меш с матрицей e (Float64Array или Matrix4.elements).
export function show(mesh, e) {
  const d = mesh.matrix.elements;
  for (let i = 0; i < 16; i++) d[i] = e[i];
  mesh.matrixWorldNeedsUpdate = true;
  mesh.visible = true;
}
