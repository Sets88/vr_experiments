import * as THREE from 'three';

// Следы на телах и стенах: дыра от заряда, дыра и прорез от клинка, который вошёл, но насквозь — от края до
// края — не прошёл. След лежит на грани куска и записан в его осях: кусок падает, его режут — след остаётся
// на своём месте. Рисуется накладкой: тёмное нутро и кайма, которая сначала раскалена, потом остывает в копоть.
//
// След — «капсула» на грани: отрезок a→b радиуса r (a = b — круглая дыра).
//
// Дыра бывает и настоящей, сквозной (body.holes, её рисует PieceBatch): тогда след — только кайма вокруг неё.
// Сквозных дыр у тела не больше восьми: самая старая «затягивается» — остаётся обычным следом.

const MAX_HOLES = 8;

// Сквозная дыра в теле: отрезок a→b в осях кости, радиус r на входе и rb на выходе. Возвращает её запись.
export function addHole(body, ax, ay, az, bx, by, bz, r, rb = r) {
  const H = body.holes || (body.holes = []), h = { a: [ax, ay, az], b: [bx, by, bz], r, rb, dead: false };
  if (H.length >= MAX_HOLES) H.shift().dead = true;
  H.push(h);
  return h;
}

const MAX_ON_BODY = 72;

export function addMark(body, ax, ay, az, bx, by, bz, n, r, now, hole = null) {
  const m = body.marks || (body.marks = []);
  if (m.length >= MAX_ON_BODY) m.shift();
  m.push({ a: [ax, ay, az], b: [bx, by, bz], n: [n[0], n[1], n[2]], r, t: now, hole });
}

// Следы тела делятся между половинами разреза: след — той, на чьей он стороне; прорез, который плоскость
// пересекла, делится на два — иначе его часть висела бы в воздухе, когда половина отвалится.
export function splitMarks(front, back, nx, ny, nz, d) {
  const all = front.marks;
  if (!all) return;
  const f = [], b = [];
  for (const m of all) {
    const p = m.a, q = m.b, da = nx * p[0] + ny * p[1] + nz * p[2] - d, db = nx * q[0] + ny * q[1] + nz * q[2] - d;
    if (da >= 0 === db >= 0 || Math.abs(da - db) < 1e-6) { (da + db >= 0 ? f : b).push(m); continue; }
    const t = da / (da - db), x = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    const rest = { a: [x[0], x[1], x[2]], b: q, n: m.n, r: m.r, t: m.t, hole: m.hole };
    m.b = x;
    (da >= 0 ? f : b).push(m);
    (da >= 0 ? b : f).push(rest);
  }
  front.marks = f.length ? f : null;
  back.marks = b.length ? b : null;
}

const SEG = 5, RING = (SEG + 1) * 2;
const CORE = [0.012, 0.008, 0.007], SOOT = [0.055, 0.04, 0.032], HOT = [3.2, 1.25, 0.3];
const _ring = new Float64Array(RING * 3), _in = new Float64Array(RING * 3);
const COS = [], SIN = [];
for (let i = 0; i <= SEG; i++) { const a = -Math.PI / 2 + (Math.PI * i) / SEG; COS.push(Math.cos(a)); SIN.push(Math.sin(a)); }

// Один слой следов: кайма или нутро. Нутро рисуется после всей каймы — иначе кайма соседнего куска прореза
// ложилась бы поверх нутра этого.
class Layer {
  constructor(scene, max, order) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    const g = this.geo = new THREE.BufferGeometry();
    for (const [name, arr] of [['position', this.pos], ['color', this.col]]) {
      const a = new THREE.BufferAttribute(arr, 3);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
    }
    g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.n = 0;
    scene.add(this.mesh);
  }

  // Веер по обводу _ring одним цветом.
  fan(r, g, b) {
    const pos = this.pos, col = this.col;
    let o = this.n * 3;
    for (let j = 1; j + 1 < RING; j++) {
      for (let c = 0; c < 3; c++) {
        const v = (c === 0 ? 0 : c === 1 ? j : j + 1) * 3;
        pos[o] = _ring[v]; pos[o + 1] = _ring[v + 1]; pos[o + 2] = _ring[v + 2];
        col[o] = r; col[o + 1] = g; col[o + 2] = b;
        o += 3;
      }
    }
    this.n = o / 3;
  }

  // Полоса между обводом _in и обводом _ring — кайма вокруг сквозной дыры.
  band(r, g, b) {
    const pos = this.pos, col = this.col;
    let o = this.n * 3;
    for (let j = 0; j < RING; j++) {
      const k = (j + 1) % RING;
      for (let c = 0; c < 6; c++) {
        const src = c === 0 || c === 3 || c === 4 ? _in : _ring, v = (c === 0 || c === 1 || c === 3 ? j : k) * 3;
        pos[o] = src[v]; pos[o + 1] = src[v + 1]; pos[o + 2] = src[v + 2];
        col[o] = r; col[o + 1] = g; col[o + 2] = b;
        o += 3;
      }
    }
    this.n = o / 3;
  }

  end() {
    const g = this.geo;
    g.setDrawRange(0, this.n);
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    for (const name of ['position', 'color']) {
      const a = g.attributes[name];
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * 3);
      a.needsUpdate = true;
    }
  }
}

export class MarkBatch {
  constructor(scene, max = 1600) {
    const verts = max * RING * 6;
    this.rim = new Layer(scene, verts, 2);
    this.core = new Layer(scene, verts, 3);
  }

  begin() { this.rim.n = this.core.n = 0; }

  // Все следы тела — по матрице его кости. now — время игры: по нему остывает кайма.
  put(body, now) {
    const marks = body.marks, e = body.M;
    if (!marks) return;
    for (let i = 0; i < marks.length; i++) {
      if (this.rim.n + RING * 6 > this.rim.max) return;
      const m = marks[i], a = m.a, b = m.b, n = m.n;
      // оси следа: t — вдоль прореза, s — поперёк, обе на грани
      let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2];
      const k = tx * n[0] + ty * n[1] + tz * n[2];
      tx -= n[0] * k; ty -= n[1] * k; tz -= n[2] * k;
      let l = Math.hypot(tx, ty, tz);
      if (l < 1e-5) { if (Math.abs(n[1]) < 0.9) { tx = -n[2]; ty = 0; tz = n[0]; } else { tx = 1; ty = 0; tz = 0; } l = Math.hypot(tx, ty, tz); }
      tx /= l; ty /= l; tz /= l;
      const sx = n[1] * tz - n[2] * ty, sy = n[2] * tx - n[0] * tz, sz = n[0] * ty - n[1] * tx;
      const h = Math.max(0, 1 - (now - m.t) / 2.6), h2 = h * h;
      const open = m.hole && !m.hole.dead;
      // обвод капсулы: полукруг у b, полукруг у a
      const outline = (out, R, off) => {
        for (let j = 0; j < RING; j++) {
          const end = j <= SEG ? b : a, q = j <= SEG ? j : j - SEG - 1, sg = j <= SEG ? 1 : -1;
          const c = COS[q] * R * sg, d = SIN[q] * R * sg;
          const x = end[0] + tx * c + sx * d + n[0] * off, y = end[1] + ty * c + sy * d + n[1] * off, z = end[2] + tz * c + sz * d + n[2] * off;
          out[j * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
          out[j * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
          out[j * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        }
      };
      const rr = SOOT[0] + (HOT[0] - SOOT[0]) * h2, rg = SOOT[1] + (HOT[1] - SOOT[1]) * h2 * h, rb = SOOT[2] + (HOT[2] - SOOT[2]) * h2 * h;
      outline(_ring, m.r * 1.75, 0.0025);
      if (open) { outline(_in, m.r * 0.98, 0.0025); this.rim.band(rr, rg, rb); continue; }
      this.rim.fan(rr, rg, rb);
      outline(_ring, m.r, 0.004);
      this.core.fan(CORE[0] + 0.5 * h2 * h2, CORE[1] + 0.09 * h2 * h2, CORE[2]);
    }
  }

  end() { this.rim.end(); this.core.end(); }
}
