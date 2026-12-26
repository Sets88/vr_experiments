import * as THREE from 'three';
import { TEX_NAMES, TEX } from './consts.js';
import { RangedMesh } from '../../engine/js/ranged.js';

// Материал города: один на двор, каркасы домов и помещения.
//
// Цвет вершины — цвет поверхности, альфа — запечённый свет (см. geo.js). Слой текстуры лежит в четвёртом числе
// нормали; картинка накладывается по месту точки в мире (метр — он и на стене метр), без своих координат.
// Картинки — фото Poly Haven (CC0), 512 × 512, приведены к среднему 0.5: шейдер умножает цвет на них (× 2),
// так что цвета задаёт игра, а текстура даёт только рисунок. Два особых «слоя»: фасад дальнего дома (окна рисует
// шейдер) и стекло.
//
// Фонарь — пятно света по каждой точке: в тёмной ванной он рисует круг на стене, а не красит комнату целиком.

const SIZE = 512;
const GLASS_FAR = 15;      // с какого расстояния до дома рисуются стёкла его окон изнутри, м
const _box = new THREE.Vector3();

export class CityMat {
  constructor(scene) {
    const flat = new THREE.DataArrayTexture(new Uint8Array(TEX_NAMES.length * 4).fill(128), 1, 1, TEX_NAMES.length);
    flat.needsUpdate = true;
    this.uniforms = {
      uTex: { value: flat },
      uFogColor: { value: scene.fog.color }, uFogNear: { value: scene.fog.near }, uFogFar: { value: scene.fog.far },
      uLampPos: { value: new THREE.Vector3() }, uLampDir: { value: new THREE.Vector3(0, 0, -1) }, uLamp: { value: 0 }, uNv: { value: 0 },
      uSky: { value: new THREE.Color(0x9fb4c4) },
      uDay: { value: 1 }, uGlowPos: { value: new THREE.Vector3() }, uGlow: { value: 0 },
    };
    // Стекло изнутри (дизеринг с discard) — отдельная программа: один discard в шейдере стен лишает видеокарту
    // раннего отсева закрытых точек у всего города. Рисуется после непрозрачного.
    // Стен — две: без фонаря, лампы и ПНВ (обычный день) считать почти нечего; всё это — только в dyn.
    this.panes = new Set(); this.meshes = new Set();
    this.lite = this.make({});
    this.dyn = this.make({ DYN: '' });
    this.glass = this.make({ DYN: '', GLASS: '' });
    this.mat = this.lite;
  }

  // Точность: место и расстояния — highp, цвет и свет — mediump: на мобильной видеокарте это вдвое дешевле.
  // Всё, что линейно по грани (доля тумана, запечённый свет × время суток), считает вершина. Координаты рисунка —
  // по-прежнему точка: на фаске нормаль плавно идёт от грани к грани, и рисунок по вершинам там размазывался.
  make(defines) {
    const m = new THREE.ShaderMaterial({
      uniforms: this.uniforms, defines,
      vertexShader: /* glsl */`
        attribute vec4 nrm;
        attribute vec4 col;
        uniform float uFogNear; uniform float uFogFar; uniform float uDay;
        varying mediump vec4 vCol; varying mediump vec3 vN; varying vec3 vW; varying mediump float vLayer; varying mediump float vFog;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz; vN = nrm.xyz;
          vLayer = floor(nrm.w * 127.0 + 0.5);
          vCol = vec4(pow(col.rgb, vec3(2.2)), col.a);
          if (vLayer > 20.5) vCol.a = 1.0;                                                         // стекло
          if (vLayer > 19.5 && vLayer < 20.5 && abs(vN.y) >= 0.5) { vLayer = 0.0; vCol.rgb = vec3(0.07); }      // крыша дальнего дома
          vCol.a *= uDay;                      // ночью темно и на улице, и у окна
          vec4 mv = viewMatrix * w;
          vFog = (-mv.z - uFogNear) / (uFogFar - uFogNear);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        precision mediump float;
        uniform sampler2DArray uTex;
        uniform vec3 uFogColor; uniform vec3 uSky;
        varying vec4 vCol; varying vec3 vN; varying highp vec3 vW; varying float vLayer; varying float vFog;
        #ifdef DYN
          uniform highp vec3 uLampPos; uniform vec3 uLampDir; uniform float uLamp;
          uniform highp vec3 uGlowPos; uniform float uGlow; uniform float uNv;
        #endif
        // место точки на грани, м. Как abs(normalize(vN)) > 0.5, но без корня
        highp vec2 face() {
          vec3 q = vN * vN;
          float e = 0.25 * (q.x + q.y + q.z);
          return q.y > e ? vW.xz : q.x > e ? vW.zy : vW.xy;
        }
        // доля взгляда вдоль грани: 0 — прямо в стекло, 1 — вскользь
        float graze() { highp vec3 v = cameraPosition - vW; return 1.0 - max(dot(vN, vec3(v * inversesqrt(dot(v, v)))), 0.0); }
        void main() {
          vec3 c = vCol.rgb;
          float light = vCol.a;
          #ifdef GLASS
            // стекло изнутри: прозрачное, но видно, что оно есть — мягкие косые полосы отражения, блик под
            // скользящим взглядом, лёгкая пыль. Где ничего нет — точка выбрасывается (сквозь стекло видно улицу)
            float fr = graze(); fr *= fr;
            highp vec2 uv = face();
            highp float s = uv.x + uv.y * 0.55;
            float band = smoothstep(0.7, 0.95, sin(s * 3.1) * 0.5 + 0.5) * 0.8 + smoothstep(0.85, 0.99, sin(s * 7.3 + 1.7) * 0.5 + 0.5) * 0.5;
            float dust = texture(uTex, vec3(uv * 0.35, ${TEX.concrete - 1}.0)).r;
            float a = clamp(0.1 + band * (0.4 + 0.6 * fr) + fr * 0.45 + smoothstep(0.62, 0.8, dust) * 0.1, 0.0, 1.0);
            // упорядоченный дизеринг 4 × 4: доля точек = непрозрачность, без мельтешения случайного шума
            ivec2 q = ivec2(gl_FragCoord.xy) & 3;
            const vec4 B[4] = vec4[4](vec4(0.0, 8.0, 2.0, 10.0), vec4(12.0, 4.0, 14.0, 6.0), vec4(3.0, 11.0, 1.0, 9.0), vec4(15.0, 7.0, 13.0, 5.0));
            if (B[q.y][q.x] + 0.5 > a * 16.0) discard;
            c = mix(c, uSky * 1.15 + 0.08, 0.6);
            light *= 0.55 + 0.45 * fr;
          #else
          if (vLayer > 20.5) {
            // стекло: тёмное, с отблеском неба под скользящим взглядом
            float fr = graze();
            c = mix(c, uSky, 0.12 + 0.55 * fr * fr * fr);
          } else if (vLayer > 19.5) {
            // дальний дом: окна по сетке этажей
            highp vec2 uv = face(), g = fract(vec2(uv.x / 3.2, (uv.y - 0.2) / 3.0));
            float win = step(0.28, g.x) * step(g.x, 0.72) * step(0.3, g.y) * step(g.y, 0.78);
            c *= texture(uTex, vec3(uv * 0.25, ${TEX.concrete - 1}.0)).rgb * 2.0;
            c = mix(c, vec3(0.02, 0.035, 0.05), win);
          } else if (vLayer > 0.5) {
            // штукатурка в комнатах — едва заметный рисунок, остальное — в полную силу
            vec3 t = texture(uTex, vec3(face() * 0.5, vLayer - 1.0)).rgb * 2.0;
            c *= abs(vLayer - ${TEX.plaster}.0) < 0.5 ? mix(vec3(1.0), t, 0.3) : t;
          }
          #endif
          #ifdef DYN
          vec3 n = normalize(vN);
          if (uGlow > 0.0) {
            // лампа убежища: светит во все стороны, на несколько метров
            highp vec3 g = uGlowPos - vW;
            highp float gd = length(g);
            light += uGlow * (0.35 + 0.65 * max(dot(n, vec3(g / gd)), 0.0)) * max(0.0, 1.0 - gd / 6.0) / (1.0 + gd * gd * 0.12);
          }
          if (uLamp > 0.0) {
            highp vec3 d = vW - uLampPos;
            highp float dist = length(d);
            vec3 dn = vec3(d / dist);
            float spot = smoothstep(0.84, 0.97, dot(dn, uLampDir)) * max(dot(n, -dn), 0.0);
            light += spot * uLamp * 1.5 / (1.0 + dist * dist * 0.1);
          }
          light = mix(light, max(light, 0.42), uNv);      // ПНВ: тёмное — как в сумерках
          #endif
          c *= light;
          float f = clamp(vFog, 0.0, 1.0);
          c = mix(c, uFogColor, f * f * (3.0 - 2.0 * f));
          #ifdef DYN
          if (uNv > 0.0) {
            // и всё зелёное: яркость сохранена, цвет ушёл
            float l = dot(c, vec3(0.3, 0.59, 0.11));
            c = mix(c, vec3(0.3, 1.0, 0.38) * (l * 1.1 + 0.02), uNv);
          }
          #endif
          #ifdef SRGB_OUT
            // то же, что colorspace_fragment, но в mediump
            gl_FragColor = vec4(mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))), 1.0);
          #else
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          #endif
        }`,
    });
    // в какой цвет писать, решает three (экран, шлем, промежуточная цель): это часть его ключа программ
    m.onBeforeCompile = (sh) => { if (sh.outputColorSpace === THREE.SRGBColorSpace) sh.fragmentShader = `#define SRGB_OUT\n${sh.fragmentShader}`; };
    return m;
  }

  // Фонарь, лампа убежища, ПНВ — полный шейдер, без них — короткий; все куски города переходят разом.
  pick() {
    const u = this.uniforms, m = u.uLamp.value > 0 || u.uGlow.value > 0 || u.uNv.value > 0 ? this.dyn : this.lite;
    if (m === this.mat) return;
    this.mat = m;
    for (const x of this.meshes) x.material = m;
  }

  // Образцы обеих программ стен — для app.warmup: иначе полная собиралась бы в кадр, когда включили фонарь.
  samples() {
    const g = new THREE.BufferGeometry();
    for (const [k, n] of [['position', 3], ['nrm', 4], ['col', 4]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(3 * n), n));
    return [this.lite, this.dyn, this.glass].map((m) => new THREE.Mesh(g, m));
  }

  // Картинки текстур: грузятся один раз; пока не пришли — слой серый (множитель 1).
  // Мобильная видеокарта берёт сжатый массив (city.etc2, собирает tools/etc2.mjs): из памяти идёт в восемь раз
  // меньше, уровни уже готовы. Нет формата или файла — обычные картинки.
  load(aniso = 4, renderer = null) {
    if (!renderer || !renderer.extensions.has('WEBGL_compressed_texture_etc')) return this.loadPlain(aniso);
    return fetch(new URL('../assets/tex/city.etc2', import.meta.url)).then((q) => { if (!q.ok) throw new Error(q.status); return q.arrayBuffer(); }).then((buf) => {
      const n = TEX_NAMES.length, mips = [];
      let o = 0;
      for (let s = SIZE; s >= 1; s >>= 1) { const k = Math.max(1, s >> 2), len = k * k * 8 * n; mips.push({ data: new Uint8Array(buf, o, len), width: s, height: s }); o += len; }
      if (o !== buf.byteLength) throw new Error('city.etc2: size');
      this.setTex(new THREE.CompressedArrayTexture(mips, SIZE, SIZE, n, THREE.RGB_ETC2_Format), aniso);
    }).catch((e) => { console.warn(e); return this.loadPlain(aniso); });
  }

  setTex(t, aniso) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = aniso;
    t.needsUpdate = true;
    this.uniforms.uTex.value.dispose();
    this.uniforms.uTex.value = t;
  }

  loadPlain(aniso) {
    const n = TEX_NAMES.length, data = new Uint8Array(SIZE * SIZE * 4 * n).fill(128);
    const cv = document.createElement('canvas');
    cv.width = cv.height = SIZE;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const one = (name, i) => new Promise((done) => {
      const img = new Image();
      img.onload = () => { ctx.drawImage(img, 0, 0, SIZE, SIZE); data.set(ctx.getImageData(0, 0, SIZE, SIZE).data, i * SIZE * SIZE * 4); done(); };
      img.onerror = () => done();
      img.src = new URL(`../assets/tex/${name}.jpg`, import.meta.url).href;
    });
    return Promise.all(TEX_NAMES.map(one)).then(() => {
      const t = new THREE.DataArrayTexture(data, SIZE, SIZE, n);
      t.generateMipmaps = true;
      this.setTex(t, aniso);
    });
  }

  // Сетка куска города из массивов сборщика.
  mesh(geo) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(geo.pos, 3));
    g.setAttribute('nrm', new THREE.BufferAttribute(geo.nrm, 4, true));
    g.setAttribute('col', new THREE.BufferAttribute(geo.col, 4, true));
    const idx = geo.idx, inner = (i) => geo.nrm[idx[i] * 4 + 3] === TEX.glassIn;
    let n = 0, gi = null;
    // сетка, разложенная по клеткам (lod.js): стёкла изнутри уже собраны в конце, в своих клетках
    const cl = geo.cells;
    if (cl) {
      if (geo.inner.at < idx.length) gi = idx.slice(geo.inner.at);
      cl.first = cl.first.slice(0, geo.inner.cell + 1);
    } else for (let i = 0; i < idx.length; i += 3) if (inner(i)) n += 3;
    if (n) {
      const a = new Uint32Array(idx.length - n);
      gi = new Uint32Array(n);
      for (let i = 0, j = 0, k = 0; i < idx.length; i += 3) {
        const q = inner(i);
        for (let t = 0; t < 3; t++) if (q) gi[k++] = idx[i + t]; else a[j++] = idx[i + t];
      }
      g.setIndex(new THREE.BufferAttribute(a, 1));
    } else g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    const m = geo.cells ? new RangedMesh(g, this.mat, geo.cells) : new THREE.Mesh(g, this.mat);
    m.matrixAutoUpdate = false;
    this.meshes.add(m);
    g.addEventListener('dispose', () => this.meshes.delete(m));
    if (gi) {
      // стёкла: те же буферы вершин (выбитое стекло сводится в точку в обеих сетках разом), свой список индексов
      const pg = new THREE.BufferGeometry(), p = new THREE.Mesh(pg, this.glass);
      for (const k in g.attributes) pg.setAttribute(k, g.attributes[k]);
      pg.setIndex(new THREE.BufferAttribute(gi, 1));
      pg.boundingSphere = g.boundingSphere;
      p.matrixAutoUpdate = false; p.renderOrder = 5; p.visible = false;
      m.add(p);
      this.panes.add(p);
      g.addEventListener('dispose', () => { this.panes.delete(p); pg.dispose(); });
    }
    return m;
  }

  // Стёкла изнутри видно только из самого дома (снаружи их закрывает наружное стекло): вызовы отрисовки тратятся
  // лишь на дом, где игрок, и на соседний — через выбитое окно или открытый балкон.
  near(x, y, z) {
    _box.set(x, y, z);
    for (const p of this.panes) p.visible = p.parent.geometry.boundingBox.distanceToPoint(_box) < GLASS_FAR;
  }

  // Время суток: k — множитель света (1 — день), sky — цвет неба для отблеска в стёклах.
  day(k, sky) { this.uniforms.uDay.value = k; this.uniforms.uSky.value.copy(sky); }

  // Лампа убежища: on — сила, pos — где стоит.
  nv(k) { this.uniforms.uNv.value = k; this.pick(); }
  glow(on, pos) { this.uniforms.uGlow.value = on; if (on) this.uniforms.uGlowPos.value.copy(pos); this.pick(); }

  lamp(on, pos, dir) {
    this.uniforms.uLamp.value = on;
    if (on) { this.uniforms.uLampPos.value.copy(pos); this.uniforms.uLampDir.value.copy(dir); }
    this.pick();
  }
}
