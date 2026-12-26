import * as THREE from 'three';
import { cornerLattice } from './round.js';

// Всё подвижное в игре — враги, вещи, двери, пули — собрано из коробок, и все коробки рисуются одним
// InstancedMesh: один вызов отрисовки на сотни предметов вместо нескольких на каждый. Каждый кадр набор
// коробок пишется заново (begin → box… → end): это дешевле, чем следить, что изменилось.
//
// Таких пачек две: lit — освещённые (враги, вещи, двери) и glow — светящиеся (пули, лучи, линзы, ключи).

const _c = new THREE.Color();
const cache = new Map();

// Цвет 0xRRGGBB → [r, g, b] в рабочем (линейном) пространстве; запоминается.
export function rgbOf(hex) {
  let v = cache.get(hex);
  if (!v) {
    _c.setHex(hex);
    cache.set(hex, v = [_c.r, _c.g, _c.b]);
  }
  return v;
}

// Список коробок [x, y, z, sx, sy, sz, цвет] → плоский массив по 9 чисел (цвет уже разложен).
// Восьмым в записи может стоять форма: 'x' | 'y' | 'z' — цилиндр вдоль этой оси, вписанный в коробку, 'o' — шар
// (эллипсоид). Формы уходят в out.shape (по байту на коробку) и рисуются, только если у BoxBatch есть { round }.
// Число восьмым (или девятым, после формы) — слой текстуры, 1…: уходит в out.tex и рисуется, только если у BoxBatch
// есть { tex }. Объект { r, a } там же — поворот коробки вокруг своего центра на r рад вокруг оси a ('x' — по
// умолчанию, 'y', 'z'; как makeRotationX/Y/Z): рукоять с наклоном, приклад, скос клинка. Уходит в out.rot, out.rax.
export const SHAPES = { x: 1, y: 2, z: 3, o: 4 };
export function compile(list) {
  const out = new Float32Array(list.length * 9);
  let shape = null, tex = null, rot = null, rax = null;
  list.forEach((b, i) => {
    out.set(b.slice(0, 6), i * 9);
    out.set(rgbOf(b[6]), i * 9 + 6);
    for (let j = 7; j < b.length; j++) {
      const v = b[j];
      if (typeof v === 'string' && v) (shape || (shape = new Uint8Array(list.length)))[i] = SHAPES[v] || 0;
      else if (typeof v === 'number' && v > 0) (tex || (tex = new Uint8Array(list.length)))[i] = v;
      else if (v && typeof v === 'object' && v.r) { (rot || (rot = new Float32Array(list.length)))[i] = v.r; (rax || (rax = new Uint8Array(list.length)))[i] = v.a === 'y' ? 1 : v.a === 'z' ? 2 : 0; }
    }
  });
  // все четыре поля — всегда и в одном порядке: списки одного вида, иначе boxes читает их медленно и с мусором
  out.shape = shape; out.tex = tex; out.rot = rot; out.rax = rax;
  return out;
}

// Текстура на коробках: слой массива текстур по месту точки на коробке в метрах (как у стен города: рисунок не
// растягивается вместе с коробкой и едет вместе с дверцей). Множитель × 2 — картинки приведены к среднему 0,5.
function texPatch(sh, T) {
  sh.uniforms.uBoxTex = T.uniform;
  sh.vertexShader = `attribute float aTex;\nvarying float vTexL;\nvarying vec3 vTexP;\nvarying vec3 vTexN;\n${sh.vertexShader}`
    .replace('#include <project_vertex>', `{
        vec3 tSc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vTexL = aTex; vTexP = transformed * tSc; vTexN = objectNormal;
      }
      #include <project_vertex>`);
  sh.fragmentShader = `uniform highp sampler2DArray uBoxTex;\nvarying float vTexL;\nvarying vec3 vTexP;\nvarying vec3 vTexN;\n${sh.fragmentShader}`
    .replace('#include <color_fragment>', `#include <color_fragment>
      if (vTexL > 0.5) {
        vec3 an = abs(vTexN);
        vec2 tuv = an.y > an.x && an.y > an.z ? vTexP.xz : an.x > an.z ? vTexP.zy : vTexP.xy;
        diffuseColor.rgb *= texture(uBoxTex, vec3(tuv * ${T.scale.toFixed(3)}, vTexL - 1.0)).rgb * 2.0;
      }`);
}

// Буферы в видеокарте — не на max коробок, а на столько, сколько бывает занято: драйвер, пока прошлый кадр ещё
// рисуется, при дозаписи в занятый буфер может скопировать его целиком (на 14 000 коробок это больше мегабайта за
// кадр). Массивы JS (all.m, all.c, all.t) — сразу полные; атрибут смотрит на их начало (cap коробок), а не
// хватило — заводится новый, в полтора раза больше.
const CAP = 128;
const attr = (array, size) => { const a = new THREE.InstancedBufferAttribute(array, size); a.setUsage(THREE.DynamicDrawUsage); return a; };

function resize(mesh, cap) {
  const u = mesh.userData;
  mesh.dispose();                                  // прежние буферы матриц и цветов — вон из видеокарты
  if (u.t) mesh.geometry.dispose();                // слои текстур живут в геометрии
  u.cap = cap;
  mesh.instanceMatrix = attr(u.m.subarray(0, cap * 16), 16);
  mesh.instanceColor = attr(u.c.subarray(0, cap * 3), 3);
  if (u.t) mesh.geometry.setAttribute('aTex', attr(u.t.subarray(0, cap), 1));
}

function instanced(scene, geometry, mat, max) {
  const mesh = new THREE.InstancedMesh(geometry, mat, 1);
  mesh.frustumCulled = false;
  mesh.userData = { m: new Float32Array(max * 16), c: new Float32Array(max * 3), t: null, max, cap: 0 };
  resize(mesh, Math.min(max, CAP));
  mesh.count = 0;
  scene.add(mesh);
  return mesh;
}

function flush(mesh, n) {
  mesh.count = n;
  mesh.visible = n > 0;
  if (!n) return;
  const u = mesh.userData;
  if (n > u.cap) resize(mesh, Math.min(u.max, Math.ceil(n * 1.5)));
  // в видеокарту уходит только занятая часть буферов
  send(mesh.instanceMatrix, n * 16);
  send(mesh.instanceColor, n * 3);
  if (u.t) send(mesh.geometry.attributes.aTex, n);
}

function send(a, n) {
  a.clearUpdateRanges();
  a.addUpdateRange(0, n);
  a.needsUpdate = true;
}

// Коробка со скруглёнными рёбрами: у каждого угла — решётка точек на восьмушке шара (cornerLattice), между
// углами — полоски вдоль рёбер и плоские грани. Нормаль вершины — её направление на шаре, поэтому свет по ребру
// переходит плавно. seg = 1 — фаска (24 вершины, 44 треугольника), seg = 2 — угол в два сегмента (48 и 92).
// Положение вершины считает шейдер (bevelMaterial): скругление одного радиуса в мире, какого бы размера ни была
// коробка. aCorner — угол (±1, ±1, ±1), aDir — направление вершины на шаре.
function bevelGeometry(seg = 1) {
  const L = cornerLattice(seg), n = L.dirs.length, corner = [], dir = [], pos = [], idx = [], P = [];
  for (let c = 0; c < 8; c++) {
    const s = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1];
    for (const d of L.dirs) {
      const v = [d[0] * s[0], d[1] * s[1], d[2] * s[2]];
      corner.push(...s); dir.push(...v); pos.push(s[0] * 0.5, s[1] * 0.5, s[2] * 0.5);
      P.push([s[0] * 0.4 + v[0] * 0.1, s[1] * 0.4 + v[1] * 0.1, s[2] * 0.4 + v[2] * 0.1]);      // где примерно стоит вершина — чтобы развернуть треугольник наружу
    }
  }
  const tri = (i, j, k) => {
    const a = P[i], b = P[j], c = P[k], ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const out = (uy * vz - uz * vy) * (a[0] + b[0] + c[0]) + (uz * vx - ux * vz) * (a[1] + b[1] + c[1]) + (ux * vy - uy * vx) * (a[2] + b[2] + c[2]);
    if (out >= 0) idx.push(i, j, k); else idx.push(i, k, j);
  };
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  // точка решётки угла c с долями (i, j, k) по осям x, y, z
  const V = (c, ijk) => c * n + L.id(ijk[0], ijk[1]);
  const on = (a, b, t) => { const v = [0, 0, 0]; v[a] = seg - t; v[b] = t; return v; };      // t шагов от оси a к оси b
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, c = (a + 2) % 3, ba = 1 << a, bb = 1 << b, bc = 1 << c;
    for (const sa of [0, ba]) quad(V(sa, on(a, b, 0)), V(sa | bb, on(a, b, 0)), V(sa | bb | bc, on(a, b, 0)), V(sa | bc, on(a, b, 0)));
    // рёбра вдоль оси a: дуга от грани b к грани c, по полоске на сегмент
    for (const sb of [0, bb]) for (const sc of [0, bc]) { const c0 = sb | sc, c1 = c0 | ba; for (let t = 0; t < seg; t++) quad(V(c0, on(b, c, t)), V(c1, on(b, c, t)), V(c1, on(b, c, t + 1)), V(c0, on(b, c, t + 1))); }
  }
  for (let c = 0; c < 8; c++) for (const t of L.tris) tri(c * n + t[0], c * n + t[1], c * n + t[2]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(dir, 3));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 3));
  g.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 3));
  g.setIndex(idx);
  return g;
}

// Материал для bevelGeometry: r — радиус скругления в метрах (у тонкой коробки — не больше 0,42 её толщины:
// тонкий брусок выходит почти круглым).
function bevelMaterial(mat, r, T = null) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBevel = { value: r };
    sh.vertexShader = `attribute vec3 aCorner;\nattribute vec3 aDir;\nuniform float uBevel;\n${sh.vertexShader}`
      .replace('#include <beginnormal_vertex>', `
        vec3 bSc = max(vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)), vec3(1e-5));
        float bR = min(uBevel, 0.42 * min(bSc.x, min(bSc.y, bSc.z)));
        vec3 objectNormal = aDir * bSc;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = aCorner * (0.5 - bR / bSc) + aDir * (bR / bSc);');
    if (T) texPatch(sh, T);
  };
  mat.customProgramCacheKey = () => (T ? 'bevel-box-tex' : 'bevel-box');
  return mat;
}

// Лёгкий материал коробок — для игр, где свет один и тот же: рассеянный (amb) и солнце (sun, сторона dir), доли 0…1.
// Свет считает вершина (у MeshLambertMaterial — каждая точка), точке остаются рисунок, туман и перевод цвета.
// На гранях коробок результат тот же, на круглом разницы не видно. Свет сцены (AmbientLight …) он не читает.
function sunMaterial({ amb, sun, dir }, T, r = 0) {
  const defines = {};
  if (T) defines.BOX_TEX = '';
  if (r) defines.BEVEL = '';
  const uniforms = THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  uniforms.uSun = { value: new THREE.Vector3(...dir).normalize().multiplyScalar(sun) };
  uniforms.uAmb = { value: amb };
  if (r) uniforms.uBevel = { value: r };
  if (T) uniforms.uBoxTex = T.uniform;
  const mat = new THREE.ShaderMaterial({
    uniforms, defines, fog: true,
    vertexShader: /* glsl */`
      uniform vec3 uSun; uniform float uAmb; uniform float fogNear; uniform float fogFar;
      varying mediump vec3 vCol; varying mediump float vFog;
      #ifdef BEVEL
        attribute vec3 aCorner; attribute vec3 aDir; uniform float uBevel;
      #endif
      #ifdef BOX_TEX
        attribute float aTex; varying mediump float vTexL; varying vec3 vTexP; varying vec3 vTexN;
      #endif
      void main() {
        mat3 im = mat3(instanceMatrix);
        vec3 sc = max(vec3(length(im[0]), length(im[1]), length(im[2])), vec3(1e-5));
        #ifdef BEVEL
          float bR = min(uBevel, 0.42 * min(sc.x, min(sc.y, sc.z)));
          vec3 on = aDir * sc, p = aCorner * (0.5 - bR / sc) + aDir * (bR / sc);
        #else
          vec3 on = normal, p = position;
        #endif
        #ifdef BOX_TEX
          vTexL = aTex; vTexP = p * sc; vTexN = on;
        #endif
        vec3 n = normalize(mat3(modelMatrix) * (im * (on / (sc * sc))));
        vCol = instanceColor * (uAmb + max(dot(n, uSun), 0.0));
        vec4 mv = modelViewMatrix * (instanceMatrix * vec4(p, 1.0));
        vFog = (-mv.z - fogNear) / (fogFar - fogNear);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      precision mediump float;
      uniform vec3 fogColor;
      varying vec3 vCol; varying float vFog;
      #ifdef BOX_TEX
        uniform mediump sampler2DArray uBoxTex; varying float vTexL; varying highp vec3 vTexP; varying highp vec3 vTexN;
      #endif
      void main() {
        vec3 c = vCol;
        #ifdef BOX_TEX
          if (vTexL > 0.5) {
            highp vec3 an = abs(vTexN);
            highp vec2 uv = an.y > an.x && an.y > an.z ? vTexP.xz : an.x > an.z ? vTexP.zy : vTexP.xy;
            c *= texture(uBoxTex, vec3(uv * ${(T ? T.scale : 1).toFixed(3)}, vTexL - 1.0)).rgb * 2.0;
          }
        #endif
        #ifdef SRGB_OUT
          // то же, что colorspace_fragment, но в mediump
          gl_FragColor = vec4(mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))), 1.0);
        #else
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        #endif
        // туман — после перевода цвета, как в самом three: fogColor приходит уже в цвете экрана
        float f = clamp(vFog, 0.0, 1.0);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, f * f * (3.0 - 2.0 * f));
      }`,
  });
  mat.onBeforeCompile = (sh) => { if (sh.outputColorSpace === THREE.SRGBColorSpace) sh.fragmentShader = `#define SRGB_OUT\n${sh.fragmentShader}`; };
  return mat;
}

const _R = new Float64Array(16), _E = new Float64Array(16);

export class BoxBatch {
  // round — сколько круглых деталей (цилиндров и шаров) может понадобиться за кадр: тогда коробки с формой
  // (см. compile) рисуются круглыми; без round они остаются коробками. bevel — радиус скругления рёбер коробок, м
  // (0 — обычные коробки), seg — сегментов на скругление (1 — фаска, 2 — круглее и вдвое больше треугольников);
  // smooth — во сколько раз больше граней у цилиндров и шаров. tex — { uniform: { value: DataArrayTexture },
  // scale — повторов на метр }: коробки со слоем текстуры (compile, или this.tex перед put) рисуются с рисунком.
  // light — { amb, sun, dir }: постоянный свет, посчитанный по вершинам (sunMaterial) вместо света сцены.
  constructor(scene, max, { glow = false, round = 0, bevel = 0, seg = 1, smooth = 1, tex = null, light = null } = {}) {
    const mat = glow
      ? new THREE.MeshBasicMaterial({ toneMapped: false, fog: false })
      : light ? sunMaterial(light, tex) : new THREE.MeshLambertMaterial();
    if (tex && !glow && !light) { mat.onBeforeCompile = (sh) => texPatch(sh, tex); mat.customProgramCacheKey = () => 'box-tex'; }
    this.mesh = bevel ? instanced(scene, bevelGeometry(seg), light && !glow ? sunMaterial(light, tex, bevel) : bevelMaterial(mat.clone(), bevel, tex && !glow ? tex : null), max) : instanced(scene, new THREE.BoxGeometry(1, 1, 1), mat, max);
    this.m = this.mesh.userData.m;
    this.c = this.mesh.userData.c;
    this.tex = 0;            // слой текстуры для следующих put (0 — без рисунка)
    this.t = null;
    if (tex && !glow) {
      this.addT = (mesh, n) => { const u = mesh.userData; u.t = new Float32Array(n); resize(mesh, u.cap); return u.t; };
      this.t = this.addT(this.mesh, max);
    }
    this.max = max;
    this.n = 0;
    this.cyl = this.ball = null;
    if (round) {
      // цилиндр стоит вдоль своей оси y, диаметр и высота — 1; шар — диаметра 1
      this.cyl = { mesh: instanced(scene, new THREE.CylinderGeometry(0.5, 0.5, 1, Math.round(12 * smooth)), mat, round), n: 0, max: round };
      this.ball = { mesh: instanced(scene, new THREE.SphereGeometry(0.5, Math.round(12 * smooth), Math.round(7 * smooth)), mat, round), n: 0, max: round };
      for (const q of [this.cyl, this.ball]) { q.m = q.mesh.userData.m; q.c = q.mesh.userData.c; if (this.addT) this.addT(q.mesh, round); }
    }
  }

  begin() { this.n = 0; if (this.cyl) this.cyl.n = this.ball.n = 0; }

  // Круглая деталь в габаритах коробки: shape — 1, 2, 3 — цилиндр вдоль x, y, z; 4 — шар.
  putRound(shape, e, ox, oy, oz, sx, sy, sz, r, g, b, k = 1) {
    const q = shape === 4 ? this.ball : this.cyl;
    if (!q) { this.put(e, ox, oy, oz, sx, sy, sz, r, g, b, k); return; }
    if (q.n >= q.max) return;
    const m = q.m, i = q.n * 16, j = q.n * 3;
    // куда смотрят оси заготовки (x, y, z): цилиндр кладётся своей осью y на нужную ось модели, без зеркала
    let a = 0, as = sx, bq = 4, bs = sy, c = 8, cs = sz;
    if (shape === 1) { a = 4; as = sy; bq = 0; bs = sx; cs = -sz; }
    else if (shape === 3) { bq = 8; bs = sz; c = 4; cs = -sy; }
    m[i] = e[a] * as; m[i + 1] = e[a + 1] * as; m[i + 2] = e[a + 2] * as; m[i + 3] = 0;
    m[i + 4] = e[bq] * bs; m[i + 5] = e[bq + 1] * bs; m[i + 6] = e[bq + 2] * bs; m[i + 7] = 0;
    m[i + 8] = e[c] * cs; m[i + 9] = e[c + 1] * cs; m[i + 10] = e[c + 2] * cs; m[i + 11] = 0;
    m[i + 12] = e[0] * ox + e[4] * oy + e[8] * oz + e[12];
    m[i + 13] = e[1] * ox + e[5] * oy + e[9] * oz + e[13];
    m[i + 14] = e[2] * ox + e[6] * oy + e[10] * oz + e[14];
    m[i + 15] = 1;
    q.c[j] = r * k; q.c[j + 1] = g * k; q.c[j + 2] = b * k;
    q.n++;
  }

  // Коробка в системе координат матрицы e (Matrix4.elements): центр (ox, oy, oz), размеры (sx, sy, sz),
  // цвет (r, g, b), умноженный на k.
  put(e, ox, oy, oz, sx, sy, sz, r, g, b, k = 1) {
    if (this.n >= this.max) return;
    const m = this.m, i = this.n * 16, j = this.n * 3;
    m[i] = e[0] * sx; m[i + 1] = e[1] * sx; m[i + 2] = e[2] * sx; m[i + 3] = 0;
    m[i + 4] = e[4] * sy; m[i + 5] = e[5] * sy; m[i + 6] = e[6] * sy; m[i + 7] = 0;
    m[i + 8] = e[8] * sz; m[i + 9] = e[9] * sz; m[i + 10] = e[10] * sz; m[i + 11] = 0;
    m[i + 12] = e[0] * ox + e[4] * oy + e[8] * oz + e[12];
    m[i + 13] = e[1] * ox + e[5] * oy + e[9] * oz + e[13];
    m[i + 14] = e[2] * ox + e[6] * oy + e[10] * oz + e[14];
    m[i + 15] = 1;
    this.c[j] = r * k; this.c[j + 1] = g * k; this.c[j + 2] = b * k;
    if (this.t) this.t[this.n] = this.tex;
    this.n++;
  }

  // То же с цветом 0xRRGGBB.
  box(e, ox, oy, oz, sx, sy, sz, hex, k = 1) {
    const c = rgbOf(hex);
    this.put(e, ox, oy, oz, sx, sy, sz, c[0], c[1], c[2], k);
  }

  // Набор коробок, собранный compile(). tint — цвет [r, g, b], к которому подмешивается каждая коробка (mix 0..1).
  // Матрицы пишутся прямо здесь, а не через put / putRound: дробные числа, переданные в вызов, движок JS кладёт в
  // кучу, и на сотнях коробок набиралось 100–150 КБ мусора за кадр.
  // Матрица приводится к Float64Array по той же причине: чтение из массивов разных видов (Matrix4.elements бывает
  // и целочисленным, и дробным) тоже возвращает числа через кучу.
  boxes(e, list, k = 1, tint = null, mix = 0) {
    if (!(e instanceof Float64Array)) { _E.set(e); e = _E; }
    const shape = this.cyl ? list.shape : null, tex = this.t ? list.tex : null, rot = list.rot, max = this.max, len = list.length;
    for (let i = 0, at = 0; i < len; i += 9, at++) {
      const sh = shape ? shape[at] : 0, q = sh ? (sh === 4 ? this.ball : this.cyl) : this;
      if (q.n >= (sh ? q.max : max)) continue;
      const a = rot ? rot[at] : 0, ox = list[i], oy = list[i + 1], oz = list[i + 2];
      let sx = list[i + 3], sy = list[i + 4], sz = list[i + 5], E = e;
      if (a) {
        // повёрнутая коробка: две её оси повёрнуты вокруг третьей (p, q — смещения столбцов матрицы), центр — на месте
        const c = Math.cos(a), s = Math.sin(a), R = _R, ax = list.rax[at];
        const p = ax === 0 ? 4 : ax === 1 ? 8 : 0, w = ax === 0 ? 8 : ax === 1 ? 0 : 4, o = ax * 4;
        R[o] = e[o]; R[o + 1] = e[o + 1]; R[o + 2] = e[o + 2];
        R[p] = e[p] * c + e[w] * s; R[p + 1] = e[p + 1] * c + e[w + 1] * s; R[p + 2] = e[p + 2] * c + e[w + 2] * s;
        R[w] = e[w] * c - e[p] * s; R[w + 1] = e[w + 1] * c - e[p + 1] * s; R[w + 2] = e[w + 2] * c - e[p + 2] * s;
        E = R;
      }
      // куда смотрят оси заготовки: у цилиндра вдоль x или z — как в putRound
      let c0 = 0, c1 = 4, c2 = 8;
      if (sh === 1) { const t = sx; c0 = 4; c1 = 0; sx = sy; sy = t; sz = -sz; }
      else if (sh === 3) { const t = sy; c1 = 8; c2 = 4; sy = sz; sz = -t; }
      const m = q.m, col = q.c, n = q.n++, d = n * 16, j = n * 3;
      m[d] = E[c0] * sx; m[d + 1] = E[c0 + 1] * sx; m[d + 2] = E[c0 + 2] * sx; m[d + 3] = 0;
      m[d + 4] = E[c1] * sy; m[d + 5] = E[c1 + 1] * sy; m[d + 6] = E[c1 + 2] * sy; m[d + 7] = 0;
      m[d + 8] = E[c2] * sz; m[d + 9] = E[c2 + 1] * sz; m[d + 10] = E[c2 + 2] * sz; m[d + 11] = 0;
      m[d + 12] = e[0] * ox + e[4] * oy + e[8] * oz + e[12];
      m[d + 13] = e[1] * ox + e[5] * oy + e[9] * oz + e[13];
      m[d + 14] = e[2] * ox + e[6] * oy + e[10] * oz + e[14];
      m[d + 15] = 1;
      if (tint) {
        const r = list[i + 6], g = list[i + 7], b = list[i + 8];
        col[j] = (r + (tint[0] - r) * mix) * k; col[j + 1] = (g + (tint[1] - g) * mix) * k; col[j + 2] = (b + (tint[2] - b) * mix) * k;
      } else { col[j] = list[i + 6] * k; col[j + 1] = list[i + 7] * k; col[j + 2] = list[i + 8] * k; }
      if (!sh && this.t) this.t[n] = tex ? tex[at] : this.tex;
    }
    if (tex) this.tex = 0;
  }

  end() {
    flush(this.mesh, this.n);
    if (this.cyl) { flush(this.cyl.mesh, this.cyl.n); flush(this.ball.mesh, this.ball.n); }
  }
}
