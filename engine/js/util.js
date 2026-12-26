import * as THREE from 'three';

// Рисованные картинки (табло, надписи) уходят в видеокарту до начала кадра. Сам three грузит их по ходу отрисовки, а
// видеокарта шлема рисует кадр плитками: загрузка, а тем более сборка мип-уровней, посреди кадра может заставить её
// сбросить плитки в память и поднять обратно. early(tex, obj) — следить за текстурой, пока виден obj;
// uploadEarly(renderer) — app.js зовёт перед render.
let watched = [];
export function early(tex, obj) { watched.push({ tex: new WeakRef(tex), obj: new WeakRef(obj), v: 0 }); }
export function uploadEarly(renderer) {
  let gone = false;
  for (const w of watched) {
    const tex = w.tex.deref();
    if (!tex) { gone = true; continue; }
    if (tex.version === w.v) continue;
    let o = w.obj.deref();
    while (o && o.visible && !o.isScene) o = o.parent;
    if (!o || !o.visible) continue;      // не виден или не в сцене — загрузится, когда покажут
    w.v = tex.version;
    renderer.initTexture(tex);
  }
  if (gone) watched = watched.filter((w) => w.tex.deref());
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Детерминированный генератор случайных чисел (mulberry32) — окружения всегда строятся одинаково.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- value noise -----------------------------------------------------------

function hash3(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let xf = x - xi, yf = y - yi, zf = z - zi;
  xf = xf * xf * (3 - 2 * xf);
  yf = yf * yf * (3 - 2 * yf);
  zf = zf * zf * (3 - 2 * zf);
  const a = hash3(xi, yi, zi), b = hash3(xi + 1, yi, zi);
  const c = hash3(xi, yi + 1, zi), d = hash3(xi + 1, yi + 1, zi);
  const e = hash3(xi, yi, zi + 1), f = hash3(xi + 1, yi, zi + 1);
  const g = hash3(xi, yi + 1, zi + 1), h = hash3(xi + 1, yi + 1, zi + 1);
  const x1 = a + (b - a) * xf, x2 = c + (d - c) * xf;
  const x3 = e + (f - e) * xf, x4 = g + (h - g) * xf;
  const y1 = x1 + (x2 - x1) * yf, y2 = x3 + (x4 - x3) * yf;
  return y1 + (y2 - y1) * zf;
}

export function fbm3(x, y, z, oct = 4) {
  let amp = 0.5, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * noise3(x, y, z);
    norm += amp;
    x *= 2.03; y *= 2.03; z *= 2.03;
    amp *= 0.5;
  }
  return sum / norm;
}

export const fbm2 = (x, y, oct = 4) => fbm3(x, y, 7.31, oct);

// --- canvas-текстуры -------------------------------------------------------

export function canvasTex(w, h, draw, opts = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = opts.aniso ?? 4;
  if (opts.repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  return tex;
}

let _glow = null;
// Мягкое радиальное пятно — для солнца, фонарей, свечения. Общая, не уничтожается.
export function glowTex() {
  if (!_glow) {
    _glow = canvasTex(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
      g.addColorStop(0.6, 'rgba(255,255,255,0.18)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
    });
    _glow.userData.keep = true;
  }
  return _glow;
}

// --- сборка геометрии ------------------------------------------------------

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3();

// Кусок составной модели: геометрия + трансформация + цвет вершин.
export function part(geo, o = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  _e.set(o.rx || 0, o.ry || 0, o.rz || 0);
  _q.setFromEuler(_e);
  _p.set(o.x || 0, o.y || 0, o.z || 0);
  const s = o.s ?? 1;
  _s.set(o.sx ?? s, o.sy ?? s, o.sz ?? s);
  g.applyMatrix4(_m.compose(_p, _q, _s));
  if (o.color !== undefined) {
    const c = new THREE.Color(o.color);
    const n = g.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  }
  return g;
}

// Склейка нескольких кусков (после part) в одну геометрию — один draw call на модель.
export function merge(parts) {
  let n = 0;
  for (const p of parts) n += p.attributes.position.count;
  const hasColor = parts.every((p) => p.attributes.color);
  const hasUv = parts.every((p) => p.attributes.uv);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  const col = hasColor ? new Float32Array(n * 3) : null;
  const uv = hasUv ? new Float32Array(n * 2) : null;
  let o = 0;
  for (const p of parts) {
    pos.set(p.attributes.position.array, o * 3);
    nor.set(p.attributes.normal.array, o * 3);
    if (col) col.set(p.attributes.color.array, o * 3);
    if (uv) uv.set(p.attributes.uv.array, o * 2);
    o += p.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// items: [{x, y, z, s | sx/sy/sz, rx, ry, rz, color}]
export function instanced(geo, mat, items) {
  const im = new THREE.InstancedMesh(geo, mat, items.length);
  const c = new THREE.Color();
  items.forEach((it, i) => {
    _e.set(it.rx || 0, it.ry || 0, it.rz || 0);
    _q.setFromEuler(_e);
    _p.set(it.x || 0, it.y || 0, it.z || 0);
    const s = it.s ?? 1;
    _s.set(it.sx ?? s, it.sy ?? s, it.sz ?? s);
    im.setMatrixAt(i, _m.compose(_p, _q, _s));
    if (it.color !== undefined) im.setColorAt(i, c.set(it.color));
  });
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  return im;
}

// Коробка с UV в «метрах»: текстура повторяется каждые uSize × vSize метров,
// крыша и дно схлопнуты в угловой тексель (там цвет стены).
export function boxUV(w, h, d, uSize, vSize, snap = true) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      if (f === 2 || f === 3) {
        uv.setXY(k, 0.004, 0.004);
      } else {
        let su = (f < 2 ? d : w) / uSize, sv = h / vSize;
        if (snap) { su = Math.max(1, Math.round(su * 8)) / 8; sv = Math.max(1, Math.round(sv * 8)) / 8; }
        uv.setXY(k, uv.getX(k) * su, uv.getY(k) * sv);
      }
    }
  }
  g.translate(0, h / 2, 0);
  return g;
}

// Объёмное сердечко ~0.75 м шириной (центр в начале координат) — бонусы и жизни.
export function heartGeo() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.3);
  s.bezierCurveTo(-0.55, 0.05, -0.3, 0.45, 0, 0.18);
  s.bezierCurveTo(0.3, 0.45, 0.55, 0.05, 0, -0.3);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.12, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2, curveSegments: 10,
  });
  g.center();
  return g;
}

// Освобождение ресурсов (геометрия, материалы, текстуры) поддерева сцены.
export function disposeTree(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      for (const k of ['map', 'emissiveMap', 'alphaMap']) {
        const t = m[k];
        if (t && !t.userData.keep) t.dispose();
      }
      m.dispose();
    }
    if (o.isInstancedMesh) o.dispose();
  });
}

// Точка в (dx, dy, dz) от головы — за спиной, если смотреть вдоль f (единичный): в кадр не попадёт. Конус с большим запасом (≈ 81° от взгляда и ещё три
// метра на размер): в шлеме взгляд известен по прошлому кадру, а край поля зрения — около 60°.
export const behind = (f, dx, dy, dz) => { const t = dx * f.x + dy * f.y + dz * f.z + 3; return t < 0 || t * t < 0.0225 * (dx * dx + dy * dy + dz * dz); };
