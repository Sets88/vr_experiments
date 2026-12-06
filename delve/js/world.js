import * as THREE from 'three';
import { CS, H, NSEC, B, SOLID, VEIL, ORES, UNLOADED, ckey } from './blocks.js';
import { ORE_GLSL, ORE_PATTERNS } from './orepat.js';

// Мир со стороны главного потока. Тяжёлое — генерация, свет, сборка мешей — делает воркер (core.js);
// сюда приходят готовые массивы. Здесь лежат копии блоков и света (для физики, лучей и врагов),
// меши секций и материал, которым они рисуются.
//
// Ради 120 Гц в шлеме:
//   — секция (16×16×16 блоков) — один вызов отрисовки, без текстур: цвет и свет лежат в вершинах;
//   — за кадр в видеокарту уходит не больше нескольких новых секций (applyPerFrame), остальные ждут;
//   — секции, куда не попадает ни луча неба (пещеры), рисуются только рядом с игроком: издали их всё
//     равно не видно, а вершин в них больше, чем на поверхности;
//   — смена дня и ночи и факел в руке — это uniform'ы, меши не пересобираются.

const VERT = /* glsl */`
attribute vec4 aCol;
attribute vec4 aDat;
attribute vec4 aUv;
uniform vec3 uSky;
uniform vec3 uTorch;
uniform vec3 uAmb;
uniform vec4 uHeld;
uniform vec3 uPal[${ORES.length}];
uniform float uPat[${ORES.length}];
varying vec3 vCol;
varying vec3 vLight;
varying vec3 vOre;
varying float vPat;
varying vec3 vUv;
varying float vKind;
#include <fog_pars_vertex>
float curve(float l) { return l * l * (0.35 + 0.65 * l); }
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  float kind = floor(aDat.z * 255.0 + 0.5);
  float held = uHeld.w > 0.0 ? clamp(1.0 - distance(wp.xyz, uHeld.xyz) / uHeld.w, 0.0, 1.0) : 0.0;
  vec3 l = uSky * curve(aDat.x) + uTorch * curve(max(aDat.y, held)) + uAmb;
  vLight = kind > 1.5 && kind < 2.5 ? vec3(1.15) : min(l, vec3(1.3));
  vCol = pow(aCol.rgb, vec3(2.2));
  vKind = kind;
  int ore = int(aDat.w * 255.0 + 0.5);
  vOre = uPal[ore];
  vPat = uPat[ore];
  vUv = aUv.xyz;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */`
varying vec3 vCol;
varying vec3 vLight;
varying vec3 vOre;
varying float vPat;
varying vec3 vUv;
varying float vKind;
uniform float uAlpha;
#include <fog_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
${ORE_GLSL}
void main() {
  vec3 col = vCol;
  // руда: порода с вкраплениями, у каждой руды — своего рисунка (orepat.js)
  if (vKind > 0.5 && vKind < 1.5) col = mix(col, vOre * 1.1, oreMask(floor(vPat + 0.5), vUv.xy, floor(vUv.z * 255.0 + 0.5) * 7.0));
  float alpha = uAlpha;
  // стекло: по краю грани переплёт, внутри почти прозрачно, наискось — блик
  if (vKind > 2.5) {
    vec2 f = abs(vUv.xy - 0.5);
    float edge = step(0.435, max(f.x, f.y));
    float glare = step(abs(vUv.x + vUv.y - 0.72), 0.035) + step(abs(vUv.x + vUv.y - 0.9), 0.015);
    alpha = max(mix(0.1, 0.96, edge), glare * 0.3);
    col = mix(col, col * vec3(0.36, 0.4, 0.42), edge);
  }
  gl_FragColor = vec4(col * vLight, alpha);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;


export class World {
  constructor(scene, { seed, id, wipe = null, radius = 5, caveRadius = 44, applyPerFrame = 5 }) {
    this.scene = scene;
    this.seed = seed;
    this.radius = radius;
    this.caveRadius = caveRadius;
    this.applyPerFrame = applyPerFrame;
    this.chunks = new Map();
    this.pending = [];             // секции, пришедшие от воркера и ещё не превращённые в меши
    this.urgent = [];              // то же, но после правок игрока: они применяются первыми и все сразу
    this.ready = false;            // воркер ответил: зерно принято, место появления известно
    this.spawn = null;
    this.settled = false;          // всё вокруг игрока построено
    this.onReady = null;
    this._c = null;
    this.cx = NaN; this.cz = NaN;
    this.sections = 0;
    this.cullT = 0;

    this.uniforms = {
      uSky: { value: new THREE.Color(1, 1, 1) },
      uTorch: { value: new THREE.Color(1.0, 0.78, 0.5) },
      uAmb: { value: new THREE.Color(0.012, 0.014, 0.02) },
      uHeld: { value: new THREE.Vector4(0, 0, 0, 0) },
      uPal: { value: ORES.map((o) => new THREE.Color(o.color)) },
      uPat: { value: ORES.map((o) => ORE_PATTERNS.indexOf(o.pat)) },
    };
    const mk = (water) => new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...this.uniforms, uAlpha: { value: water ? 0.72 : 1 } },
      vertexShader: VERT, fragmentShader: FRAG, fog: true,
      transparent: water, depthWrite: !water, side: water ? THREE.DoubleSide : THREE.FrontSide,
    });
    this.mat = mk(false);
    this.waterMat = mk(true);
    this.group = new THREE.Group();
    scene.add(this.group);
    this.sphere = new THREE.Sphere(new THREE.Vector3(2048, 2048, 2048), 3700);

    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this._message(e.data);
    // воркер не загрузился или упал — мир не появится; пусть об этом будет видно (boot.js)
    this.worker.onerror = (e) => globalThis.delveError?.(`${e.message || 'the world worker failed to load'} (${e.filename || ''}:${e.lineno || ''})`, 'world worker');
    this.worker.postMessage({ type: 'init', seed, world: id, wipe });
  }

  // flush — дать воркеру дописать правки блоков (мир ещё пригодится); без него мир просто бросают.
  dispose(flush = true) {
    const wk = this.worker;
    wk.onmessage = null;
    if (flush) { wk.postMessage({ type: 'close' }); setTimeout(() => wk.terminate(), 4000); } else wk.terminate();
    for (const c of this.chunks.values()) this._drop(c);
    this.chunks.clear();
    this.scene.remove(this.group);
    this.mat.dispose();
    this.waterMat.dispose();
  }

  save() { this.worker.postMessage({ type: 'save' }); }

  _message(m) {
    if (m.type === 'ready') {
      this.ready = true;
      this.spawn = m.spawn;
      this.onReady?.(m.spawn);
    } else if (m.type === 'chunk') {
      const key = ckey(m.cx, m.cz);
      let c = this.chunks.get(key);
      if (!c) this.chunks.set(key, c = { cx: m.cx, cz: m.cz, key, blocks: null, light: null, secs: new Array(NSEC).fill(null), got: new Array(NSEC).fill(false) });
      c.blocks = m.blocks;
      c.light = m.light;
      const has = new Set(m.sections.map((s) => s.sy));
      for (const s of m.sections) this.pending.push(s);
      for (let sy = 0; sy < NSEC; sy++) if (!has.has(sy) && c.secs[sy]) this.pending.push({ cx: m.cx, cz: m.cz, sy, opaque: null, water: null, lit: false });
    } else if (m.type === 'mesh') {
      for (const l of m.lights) {
        const c = this.chunks.get(ckey(l.cx, l.cz));
        if (c) c.light = l.light;
      }
      // правки игрока — вне очереди: выкопанный блок должен исчезнуть сразу. Порядок сообщений сохраняется,
      // а более старый меш той же секции из обеих очередей выбрасывается: иначе он лёг бы поверх нового
      for (const s of m.list) {
        const same = (q) => q.cx !== s.cx || q.cz !== s.cz || q.sy !== s.sy;
        this.urgent = this.urgent.filter(same);
        this.pending = this.pending.filter(same);
        this.urgent.push(s);
      }
    } else if (m.type === 'unload') {
      const key = ckey(m.cx, m.cz), c = this.chunks.get(key);
      if (c) {
        this._drop(c);
        this.chunks.delete(key);
        if (this._c === c) this._c = null;
        this.pending = this.pending.filter((s) => s.cx !== m.cx || s.cz !== m.cz);
        this.urgent = this.urgent.filter((s) => s.cx !== m.cx || s.cz !== m.cz);
      }
    } else if (m.type === 'settled') {
      this.settled = true;
    }
  }

  _drop(c) {
    for (let sy = 0; sy < NSEC; sy++) this._clear(c, sy);
  }

  _clear(c, sy) {
    const s = c.secs[sy];
    if (!s) return;
    for (const m of [s.mesh, s.water]) {
      if (!m) continue;
      this.group.remove(m);
      m.geometry.dispose();
    }
    c.secs[sy] = null;
    this.sections--;
  }

  _mesh(part, mat, c, sy) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(part.pos, 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(part.col, 4, true));
    g.setAttribute('aDat', new THREE.BufferAttribute(part.dat, 4, true));
    g.setAttribute('aUv', new THREE.BufferAttribute(part.uv, 4, true));
    g.setIndex(new THREE.BufferAttribute(part.idx, 1));
    g.boundingSphere = this.sphere;
    const m = new THREE.Mesh(g, mat);
    m.position.set(c.cx * CS, sy * 16, c.cz * CS);
    m.scale.setScalar(1 / 256);
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    if (mat === this.waterMat) m.renderOrder = 5;
    this.group.add(m);
    return m;
  }

  _apply(s) {
    const c = this.chunks.get(ckey(s.cx, s.cz));
    if (!c) return;
    this._clear(c, s.sy);
    c.got[s.sy] = true;
    if (!s.opaque && !s.water) return;
    c.secs[s.sy] = {
      mesh: s.opaque ? this._mesh(s.opaque, this.mat, c, s.sy) : null,
      water: s.water ? this._mesh(s.water, this.waterMat, c, s.sy) : null,
      lit: s.lit,
    };
    this.sections++;
  }

  // Игрок в (x, z): воркер достраивает чанки вокруг и забывает далёкие.
  setCenter(x, z) {
    const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
    if (cx === this.cx && cz === this.cz) return;
    this.cx = cx; this.cz = cz;
    this.settled = false;
    this.worker.postMessage({ type: 'center', cx, cz, radius: this.radius });
  }

  setRadius(r) {
    if (r === this.radius) return;
    this.radius = r;
    if (!Number.isNaN(this.cx)) this.worker.postMessage({ type: 'center', cx: this.cx, cz: this.cz, radius: r });
  }

  // Каждый кадр: превратить несколько пришедших секций в меши и спрятать тёмные секции вдали от головы.
  // all — без ограничения (на экране загрузки).
  update(dt, head, all = false) {
    for (const s of this.urgent) this._apply(s);
    this.urgent.length = 0;
    let n = all ? 1e9 : this.applyPerFrame;
    while (n-- > 0 && this.pending.length) this._apply(this.pending.shift());
    this.cullT -= dt;
    if (this.cullT > 0) return;
    this.cullT = 0.2;
    const r2 = this.caveRadius * this.caveRadius;
    for (const c of this.chunks.values()) {
      const dx = c.cx * CS + 8 - head.x, dz = c.cz * CS + 8 - head.z, d2 = dx * dx + dz * dz;
      for (let sy = 0; sy < NSEC; sy++) {
        const s = c.secs[sy];
        if (!s) continue;
        const dy = sy * 16 + 8 - head.y;
        const v = s.lit || d2 + dy * dy < r2;
        if (s.mesh) s.mesh.visible = v;
        if (s.water) s.water.visible = v;
      }
    }
  }

  // Построен ли мир вокруг точки настолько, чтобы там можно было стоять.
  loadedAround(x, z, r = 1) {
    const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const c = this.chunks.get(ckey(cx + dx, cz + dz));
        if (!c || !c.blocks) return false;
      }
    }
    return !this.pending.some((s) => Math.abs(s.cx - cx) <= r && Math.abs(s.cz - cz) <= r);
  }

  chunkAt(cx, cz) {
    const c = this._c;
    if (c && c.cx === cx && c.cz === cz) return c;
    const n = this.chunks.get(ckey(cx, cz));
    if (n) this._c = n;
    return n;
  }

  // Блок в мировых координатах; UNLOADED — чанк не загружен.
  getBlock(x, y, z) {
    if (y < 0) return B.BEDROCK;
    if (y >= H) return B.AIR;
    const c = this.chunkAt(x >> 4, z >> 4);
    return c ? c.blocks[(x & 15) + ((z & 15) << 4) + (y << 8)] : UNLOADED;
  }

  solid(x, y, z) { return SOLID[this.getBlock(x, y, z)] === 1; }

  // Свет блока: старшие 4 бита — небо, младшие — факелы.
  getLight(x, y, z) {
    if (y < 0) return 0;
    if (y >= H) return 0xf0;
    const c = this.chunkAt(x >> 4, z >> 4);
    return c ? c.light[(x & 15) + ((z & 15) << 4) + (y << 8)] : 0;
  }

  setBlock(x, y, z, id) {
    const c = this.chunkAt(x >> 4, z >> 4);
    if (!c || y < 1 || y >= H) return false;
    c.blocks[(x & 15) + ((z & 15) << 4) + (y << 8)] = id;
    this.worker.postMessage({ type: 'edit', x, y, z, id });
    return true;
  }

  // Верхний твёрдый блок колонки (его y) или -1.
  topSolid(x, z, from = H - 1) {
    for (let y = from; y > 0; y--) if (SOLID[this.getBlock(x, y, z)] && this.getBlock(x, y, z) !== UNLOADED) return y;
    return -1;
  }

  // Насколько светло в точке, 0..1: sky — яркость неба сейчас (0..1), held — учитывать факел в руке.
  brightness(x, y, z, sky) {
    const l = this.getLight(Math.floor(x), Math.floor(y), Math.floor(z));
    const s = (l >> 4) / 15, b = (l & 15) / 15, u = this.uniforms.uHeld.value;
    let held = 0;
    if (u.w > 0) held = Math.max(0, 1 - Math.hypot(x - u.x, y - u.y, z - u.z) / u.w);
    const k = Math.max(b, held);
    return Math.min(1.2, sky * s * s * (0.35 + 0.65 * s) + k * k * (0.35 + 0.65 * k) * 0.85 + 0.02);
  }

  // Луч по блокам (обход сетки). mode: 'target' — первый блок, который можно копать (и трава, и факел);
  // 'solid' — первый твёрдый; 'sight' — первый, закрывающий обзор. Итог пишется в out:
  // { hit, x, y, z — блок; nx, ny, nz — грань, через которую вошёл луч; t — расстояние; id }.
  raycast(ox, oy, oz, dx, dy, dz, max, mode, out) {
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx ? Math.abs(1 / dx) : Infinity, tdy = dy ? Math.abs(1 / dy) : Infinity, tdz = dz ? Math.abs(1 / dz) : Infinity;
    let tx = dx ? ((dx > 0 ? x + 1 - ox : ox - x) * tdx) : Infinity;
    let ty = dy ? ((dy > 0 ? y + 1 - oy : oy - y) * tdy) : Infinity;
    let tz = dz ? ((dz > 0 ? z + 1 - oz : oz - z) * tdz) : Infinity;
    let t = 0, nx = 0, ny = 0, nz = 0;
    out.hit = false;
    for (let i = 0; i < 400; i++) {
      const id = this.getBlock(x, y, z);
      const stop = mode === 'solid' ? SOLID[id] : mode === 'sight' ? VEIL[id] : id !== B.AIR && id !== B.WATER;
      if (stop) {
        out.hit = true; out.x = x; out.y = y; out.z = z; out.nx = nx; out.ny = ny; out.nz = nz; out.t = t; out.id = id;
        return out;
      }
      if (tx < ty && tx < tz) { t = tx; tx += tdx; x += sx; nx = -sx; ny = 0; nz = 0; } else if (ty < tz) { t = ty; ty += tdy; y += sy; nx = 0; ny = -sy; nz = 0; } else { t = tz; tz += tdz; z += sz; nx = 0; ny = 0; nz = -sz; }
      if (t > max) break;
    }
    out.t = max;
    return out;
  }

  // Видно ли из точки a точку b (между ними нет блоков, закрывающих обзор).
  sees(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.hypot(dx, dy, dz);
    if (d < 0.01) return true;
    return !this.raycast(ax, ay, az, dx / d, dy / d, dz / d, d, 'sight', _ray).hit;
  }

  setHeldLight(x, y, z, radius) { this.uniforms.uHeld.value.set(x, y, z, radius); }
}

const _ray = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };
