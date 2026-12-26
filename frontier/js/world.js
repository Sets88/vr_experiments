import * as THREE from 'three';
import { CS, H, NSEC, B, BLOCKS, SOLID, VEIL, TALL, BOXES, ORES, UNLOADED, ckey, TEX_NAMES, TEX_PERIOD, TEX_OF, SEAM_NAMES } from './blocks.js';
import { ORE_GLSL, ORE_PATTERNS } from './orepat.js';
import { SHADE, BEVEL_DIR, FACE_SHIFT } from './mesher.js';

// Мир со стороны главного потока. Тяжёлое — генерация, свет, сборка мешей — делает воркер (core.js);
// сюда приходят готовые массивы. Здесь лежат копии блоков и света (для физики, лучей и врагов),
// меши секций и материал, которым они рисуются.
//
// Ради 120 Гц в шлеме:
//   — секция (16×16×16 блоков) — один вызов отрисовки; цвет и свет лежат в вершинах. Фото-материалы (TEX,
//     см. tex.js) — одна выборка из массива текстур на пиксель, и их можно выключить: шейдер собирается без них;
//   — за кадр в видеокарту уходит не больше нескольких новых секций (applyPerFrame), остальные ждут;
//   — секции, куда не попадает ни луча неба (пещеры), рисуются только рядом с игроком: издали их всё
//     равно не видно, а вершин в них больше, чем на поверхности;
//   — смена дня и ночи и факел в руке — это uniform'ы, меши не пересобираются.

// Очки ночного видения: floor — насколько светло вплотную (в долях полного света), у края дальности — 0.
export const NV = { floor: 0.6 };
// Рёбра кубов (какое ребро какое — помечает мешер, см. BEVEL_DIR в mesher.js):
//   скос внешнего ребра — полоса шириной width (в блоках), гаснет от near до far метров: дальше он мельче пикселя;
//   тень внутреннего угла — темнее на crease у самого ребра, сходит на нет за creaseW;
//   стык пород — у ребра грань принимает цвет соседа рваной волнистой кромкой, не дальше seam от ребра.
export const BEVEL = { width: 0.07, near: 14, far: 30, crease: -0.3, creaseW: 0.24, seam: 0.4 };
// Боковой свет: насколько бок, обращённый к солнцу, светлее обычного, а противоположный — темнее (в долях
// затенения граней SHADE); moon — то же для луны.
export const SIDE = { sun: 0.17, moon: 0.05 };
const SEAM_N = SEAM_NAMES.length * 3;

const VERT = /* glsl */`
attribute vec4 aCol;
attribute vec4 aDat;
attribute vec4 aUv;
uniform vec3 uSky;
uniform vec3 uTorch;
uniform vec3 uAmb;
uniform vec4 uHeld;
uniform vec4 uLamp;
uniform vec4 uLampDir;
uniform float uLampNear;
uniform vec4 uNv;
uniform vec3 uPal[${ORES.length}];
uniform float uPat[${ORES.length}];
varying vec3 vCol;
varying vec3 vLight;
varying vec3 vOre;
varying float vPat;
varying vec3 vUv;
uniform float uSide[7];
uniform float uTexScl[${TEX_NAMES.length + 1}];
uniform vec4 uBevel;
uniform vec2 uEdge;
#ifdef EDGES
uniform vec4 uBevTab[6];
varying vec4 vM;
varying vec4 vBev;
#endif
#ifdef SEAMS
uniform vec4 uSeam[${SEAM_N}];
varying vec4 vS;
varying vec3 vNb;
#endif
varying float vKind;
#ifdef TEX
varying vec3 vTex;
#endif
#ifdef CUT
varying float vY;
#endif
#ifdef DOME
varying vec3 vWp;
#endif
#include <fog_pars_vertex>
float curve(float l) { return l * l * (0.35 + 0.65 * l); }
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  float kind = floor(aDat.z * 255.0 + 0.5);
  // в «виде» кроме вида: старшие биты — номер грани куба + 1 (0 — не грань), бит 8 — листва и ствол дерева
  // (только их прячет срез крон)
  float face = floor(kind / ${(1 << FACE_SHIFT).toFixed(1)});
  kind -= face * ${(1 << FACE_SHIFT).toFixed(1)};
  float crown = step(7.5, kind);
  kind -= crown * 8.0;
  float held = uHeld.w > 0.0 ? clamp(1.0 - distance(wp.xyz, uHeld.xyz) / uHeld.w, 0.0, 1.0) : 0.0;
  // налобный фонарь: конус от головы вдоль взгляда (uLamp — где и как далеко, uLampDir — куда и косинус края)
  if (uLamp.w > 0.0) {
    vec3 dl = wp.xyz - uLamp.xyz;
    float dist = max(length(dl), 0.001), q = dist / uLamp.w;
    float cone = smoothstep(uLampDir.w, uLampDir.w + 0.14, dot(dl / dist, uLampDir.xyz));
    held = max(held, max(clamp(1.0 - q * q, 0.0, 1.0) * cone, clamp(1.0 - dist / uLampNear, 0.0, 1.0) * 0.6));
  }
  // свет неба на боках зависит от того, где солнце (uSide): утром светлее восток, вечером — запад
  vec3 l = uSky * (curve(aDat.x) * uSide[int(face)]) + uTorch * curve(max(aDat.y, held)) + uAmb;
  // очки ночного видения (uNv — где голова и как далеко видно): свет становится зелёным, а вблизи не бывает
  // темнее порога, который сходит на нет к краю дальности
  if (uNv.w > 0.0) {
    float q = distance(wp.xyz, uNv.xyz) / uNv.w;
    l = vec3(0.34, 1.0, 0.44) * max(dot(min(l, vec3(1.3)), vec3(0.3, 0.59, 0.11)), ${NV.floor.toFixed(2)} * clamp(1.0 - q * q, 0.0, 1.0)) * 1.1;
  }
  vLight = kind > 1.5 && kind < 2.5 ? vec3(1.15) : min(l, vec3(1.3));
  vCol = pow(aCol.rgb, vec3(2.2));
  vKind = kind;
  // у руды в этом байте — её номер, у остальных граней — сосед под стык
  int ore = kind > 0.5 && kind < 1.5 ? int(aDat.w * 255.0 + 0.5) : 0;
  vOre = uPal[ore];
  vPat = uPat[ore];
  vUv = aUv.xyz;
  // Рёбра грани (mesher.js): в aCol.a по два бита на ребро — 1 скос, 2 внутренний угол, 3 стык. Всё, что можно,
  // считается здесь, в вершинах: пикселю достаются величины, которые меняются по грани линейно, и ему остаётся
  // обрезать их и перемножить — без ветвлений, производных и второй выборки (иначе в шлеме это стоит кадров).
  #if defined(EDGES) || defined(SEAMS)
  vec4 es = mod(floor(floor(aCol.a * 255.0 + 0.5) / vec4(1.0, 4.0, 16.0, 64.0)), 4.0);
  // расстояние вершины до каждого из четырёх рёбер грани, в блоках
  vec4 ed = vec4(aUv.x, 1.0 - aUv.x, aUv.y, 1.0 - aUv.y);
  #endif
  #ifdef EDGES
  {
    vec4 bev = step(0.5, es) * step(es, vec4(1.5)), crease = step(1.5, es) * step(es, vec4(2.5));
    // vM — «сила» полосы у ребра: 1 у самого ребра и 0 на её краю (скос — ровная полоса uBevel.x с узким
    // переходом, тень угла — плавный спад за uEdge.y); у остальных рёбер — −1, то есть ничего.
    // vBev — на сколько полоса светлее грани: у скоса — как срез под 45° (вдали сходит на нет), у угла — тень
    vM = bev * ((uBevel.x - ed) * (5.0 / uBevel.x)) + crease * (1.0 - ed / uEdge.y) - (1.0 - bev - crease);
    vBev = bev * (uBevTab[int(max(face - 1.0, 0.0))] - 1.0) * clamp((uBevel.z + mvPosition.z) / (uBevel.z - uBevel.y), 0.0, 1.0) + crease * uBevel.w;
  }
  #endif
  #ifdef SEAMS
  {
    // стык: цвет соседа (uSeam), затенённый так же, как своя вершина, — свою яркость до затенения мешер положил
    // в aUv.z. vS — 1 у ребра стыка и 0 там, куда сосед уже не заходит; глубина захода у каждой вершины своя
    // (по её месту в мире — общая для всех граней, что в ней сходятся), поэтому кромка идёт волной
    vec4 sm = step(2.5, es);
    float seam = max(max(sm.x, sm.y), max(sm.z, sm.w));
    float lit = max(aCol.r, max(aCol.g, aCol.b)) / max(aUv.z, 0.004);
    vNb = pow(uSeam[int(seam * max(aDat.w * 255.0 - 0.5, 0.0))].rgb * lit, vec3(2.2));
    float wob = fract(sin(dot(floor(wp.xyz + 0.5), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    vS = sm * (1.0 - ed / (uEdge.x * (1.0 - 0.6 * wob))) - (1.0 - sm);
  }
  #endif
  #ifdef TEX
  // фото-материал: в aUv.w — слой и ось грани; плитка кладётся по месту в секции (в блоках), чтобы соседние
  // грани и секции стыковались без шва
  float tm = floor(aUv.w * 255.0 + 0.5), ta = floor(tm / 64.0), tl = tm - ta * 64.0;
  vec3 bp = position / 256.0;
  vec2 tuv = ta < 0.5 ? vec2(bp.z, -bp.y) : ta < 1.5 ? bp.xz : vec2(bp.x, -bp.y);
  vTex = vec3(tuv * uTexScl[int(tl)], tl);
  #endif
  #ifdef CUT
  vY = crown > 0.5 ? wp.y : -1e6;
  #endif
  #ifdef DOME
  vWp = wp.xyz;
  #endif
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
#ifdef EDGES
varying vec4 vM;
varying vec4 vBev;
#endif
#ifdef SEAMS
varying vec4 vS;
varying vec3 vNb;
#endif
#ifdef TEX
uniform mediump sampler2DArray uTex;
uniform float uOreTex;
varying vec3 vTex;
#endif
#ifdef CUT
uniform float uCut;
varying float vY;
#endif
#ifdef DOME
uniform vec4 uDome[3];
varying vec3 vWp;
#endif
#include <fog_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
${ORE_GLSL}
void main() {
  #ifdef CUT
  if (vY > uCut) discard;
  #endif
  vec3 col = vCol;
  #ifdef TEX
  vec3 tx = texture(uTex, vec3(vTex.xy, max(vTex.z - 1.0, 0.0))).rgb;
  #endif
  #ifdef TEX
  // рисунок поверхности: текстура нормирована к 0.5, поэтому × 2 — средний цвет блока остаётся прежним
  float txOn = step(0.5, vTex.z);
  col *= mix(vec3(1.0), tx * 2.0, txOn);
  #endif
  #ifdef SEAMS
  {
    // стык с другой породой: у ребра грань принимает цвет соседа. Кромка рваная — порог берётся из зерна
    // собственной текстуры (она уже выбрана) — и идёт волной (vS). Рисунок под цветом соседа остаётся своим,
    // но без оттенка (только светлее-темнее): на полосе в ладонь шириной подмены не видно, а вторая выборка
    // стоила бы кадров
    #ifdef TEX
    float lum = dot(tx, vec3(0.3333));
    float grain = clamp(lum * 1.5 - 0.15, 0.2, 1.0);
    vec3 nb = vNb * mix(1.0, lum * 2.0, txOn);
    #else
    float grain = 0.6;
    vec3 nb = vNb;
    #endif
    col = mix(col, nb, clamp((max(max(vS.x, vS.y), max(vS.z, vS.w)) - 1.0 + grain) * 6.0, 0.0, 1.0));
  }
  #endif
  #ifdef TEX
  // шаг текстуры руды на экране считается здесь, а не в ветке: в ветке производные не определены
  vec2 oreDx = dFdx(vUv.xy) * 0.5, oreDy = dFdy(vUv.xy) * 0.5;
  #endif
  // руда: порода с вкраплениями, у каждой руды — своего рисунка. С фото-материалами вкрапления — из текстуры
  // (assets/tex/NN_ore_*.jpg: R — рисунок вкрапления, G — маска, B — тень на породе у его края; четыре варианта
  // в клетках 2 × 2, грань берёт один и зеркалит его по своему зерну); без них — узор из клеток (orepat.js)
  if (vKind > 0.5 && vKind < 1.5) {
    float os = floor(vUv.z * 255.0 + 0.5);
    #ifdef TEX
    if (uOreTex > 0.5) {
      vec3 ob = mod(floor(os / vec3(1.0, 2.0, 4.0)), 2.0);
      vec4 o = textureGrad(uTex, vec3((vec2(ob.x > 0.5 ? 1.0 - vUv.x : vUv.x, vUv.y) + ob.yz) * 0.5, uOreTex - 1.0 + floor(vPat + 0.5)), oreDx, oreDy);
      col = mix(col * o.b, vOre * (o.r * 2.2), o.g);
    } else
    #endif
    col = mix(col, vOre * 1.1, oreMask(floor(vPat + 0.5), vUv.xy, os * 7.0));
  }
  #ifdef EDGES
  {
    // скос и тень внутреннего угла: полосы у рёбер грани (vM) со своей яркостью (vBev)
    vec4 em = clamp(vM, 0.0, 1.0);
    col *= max(1.0 + dot(em * em, vBev), 0.5);
  }
  #endif
  float alpha = uAlpha;
  // стекло: по краю грани переплёт, внутри почти прозрачно, наискось — блик
  if (vKind > 2.5) {
    vec2 f = abs(vUv.xy - 0.5);
    float edge = step(0.435, max(f.x, f.y));
    float glare = step(abs(vUv.x + vUv.y - 0.72), 0.035) + step(abs(vUv.x + vUv.y - 0.9), 0.015);
    alpha = max(mix(0.1, 0.96, edge), glare * 0.3);
    col = mix(col, col * vec3(0.36, 0.4, 0.42), edge);
  }
  col *= vLight;
  #ifdef DOME
  {
    // граница воздушного купола: светящаяся линия там, где его сфера пересекает землю, стены и воду, и слабое
    // зарево вокруг неё. Линия не тоньше полутора пикселей — издалека не рябит и не пропадает
    // ширина считается по расстоянию со знаком: у модуля на самой линии производная обнуляется, и линия рвётся
    float s0 = distance(vWp, uDome[0].xyz) - uDome[0].w, s1 = distance(vWp, uDome[1].xyz) - uDome[1].w, s2 = distance(vWp, uDome[2].xyz) - uDome[2].w;
    float sn = abs(s0) < abs(s1) ? s0 : s1;
    sn = abs(sn) < abs(s2) ? sn : s2;
    float dd = abs(sn), lw = max(0.08, fwidth(sn) * 1.5);
    col = mix(col, vec3(0.42, 0.95, 1.0), (1.0 - smoothstep(lw * 0.6, lw, dd)) * 0.9) + vec3(0.02, 0.075, 0.085) * (1.0 - smoothstep(0.0, 0.6, dd));
  }
  #endif
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;


export class World {
  constructor(scene, { seed, id, wipe = null, radius = 5, caveRadius = 44, applyPerFrame = 5, tex = null }) {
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
      uLamp: { value: new THREE.Vector4(0, 0, 0, 0) },
      uLampDir: { value: new THREE.Vector4(0, 0, -1, 0.8) },
      uLampNear: { value: 2.5 },
      uNv: { value: new THREE.Vector4(0, 0, 0, 0) },
      uPal: { value: ORES.map((o) => new THREE.Color(o.color)) },
      uPat: { value: ORES.map((o) => ORE_PATTERNS.indexOf(o.pat)) },
      uCut: { value: 1e9 },
      // рёбра кубов (BEVEL): скос — ширина, откуда гаснет, где погас; тень внутреннего угла; ширина стыка и тени
      uBevel: { value: new THREE.Vector4(BEVEL.width, BEVEL.near, BEVEL.far, BEVEL.crease) },
      uEdge: { value: new THREE.Vector2(BEVEL.seam, BEVEL.creaseW) },
      uBevTab: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector4(1, 1, 1, 1)) },
      // стык пород: цвет (как в таблице блоков, до перевода в линейный свет) и слой материала соседа —
      // по три на породу из SEAM_NAMES: верх, бок, низ
      uSeam: { value: SEAM_NAMES.flatMap((n) => [0, 1, 2].map((f) => {
        const b = BLOCKS[B[n]], c = b ? (Array.isArray(b.color) ? b.color[f] : b.color) : 0x808080;
        return new THREE.Vector4((c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255, b ? TEX_OF[b.id * 3 + f] : 0);
      })) },
      // боковой свет: во сколько раз свет неба на грани ярче заложенного в цвет вершин (0 — не грань куба)
      uSide: { value: [1, 1, 1, 1, 1, 1, 1] },
      // воздушные купола рядом: середина и радиус сферы (радиус −1e4 — купола нет); см. setDomes
      uDome: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 0, 0, -1e4)) },
      // текстуры руд: номер первого слоя + 1, пока не загружены — 0 (тогда узор из клеток)
      uOreTex: { value: 0 },
      // фото-материалы: массив текстур (tex.js) и масштаб каждого слоя — 1 / на сколько блоков растянута плитка
      uTex: tex ? tex.uniform : { value: null },
      uTexScl: { value: [1, ...TEX_NAMES.map((n) => 1 / TEX_PERIOD[n])] },
    };
    // cut — те же материалы со срезом крон: листва и стволы выше uCut не рисуются (вид сверху в лесу — setCut).
    // Срез собран отдельным шейдером, чтобы обычный рисовался без discard.
    const mk = (water, cut = false) => new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...this.uniforms, uAlpha: { value: water ? 0.72 : 1 } },
      vertexShader: VERT, fragmentShader: FRAG, fog: true, defines: cut ? { CUT: 1 } : {},
      transparent: water, depthWrite: !water, side: water ? THREE.DoubleSide : THREE.FrontSide,
    });
    this.tex = tex;
    this.setSun(0, 0, 0);
    this.mat = mk(false);
    this.waterMat = mk(true);
    this.cutMat = mk(false, true);
    this.cutWater = mk(true, true);
    this.cut = false;              // рисуется ли мир со срезом
    this.textured = false;
    this.amb0 = this.uniforms.uAmb.value.clone();
    this.group = new THREE.Group();
    scene.add(this.group);
    this.sphere = new THREE.Sphere(new THREE.Vector3(2048, 2048, 2048), 3700);

    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this._message(e.data);
    // воркер не загрузился или упал — мир не появится; пусть об этом будет видно (boot.js)
    this.worker.onerror = (e) => globalThis.frontierError?.(`${e.message || 'the world worker failed to load'} (${e.filename || ''}:${e.lineno || ''})`, 'world worker');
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
    this.cutMat.dispose();
    this.cutWater.dispose();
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
      this.onChunk?.(key);      // игра сверяет чанк с сохранением (Game.repair)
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
    } else if (m.type === 'stored') {
      this.stored = m;      // { blocks, chunks } — сколько блоков изменено в этом мире (см. worker.js)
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

  // Срез крон по высоте y: листва и стволы выше не рисуются (Infinity — снять срез); порода и постройки
  // остаются — сквозь них вид сверху не смотрит. amb — во сколько раз светлее обычного то, куда не доходит свет.
  setCut(y, amb = 1) {
    const on = Number.isFinite(y);
    this.uniforms.uCut.value = on ? y : 1e9;
    this.uniforms.uAmb.value.copy(this.amb0).multiplyScalar(amb);
    if (on === this.cut) return;
    this.cut = on;
    for (const c of this.chunks.values()) {
      for (const s of c.secs) {
        if (!s) continue;
        if (s.mesh) s.mesh.material = on ? this.cutMat : this.mat;
        if (s.water) s.water.material = on ? this.cutWater : this.waterMat;
      }
    }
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
    if (mat === this.waterMat || mat === this.cutWater) m.renderOrder = 5;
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
      mesh: s.opaque ? this._mesh(s.opaque, this.cut ? this.cutMat : this.mat, c, s.sy) : null,
      water: s.water ? this._mesh(s.water, this.cut ? this.cutWater : this.waterMat, c, s.sy) : null,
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
    this.uniforms.uOreTex.value = this.tex?.ore || 0;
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

  // Много правок разом (взрыв): list — подряд x, y, z, id. Воркер пересобирает задетые секции один раз.
  setBlocks(list) {
    const out = [];
    for (let i = 0; i < list.length; i += 4) {
      const x = list[i], y = list[i + 1], z = list[i + 2], c = this.chunkAt(x >> 4, z >> 4);
      if (!c || y < 1 || y >= H) continue;
      c.blocks[(x & 15) + ((z & 15) << 4) + (y << 8)] = list[i + 3];
      out.push(x, y, z, list[i + 3]);
    }
    if (out.length) this.worker.postMessage({ type: 'edits', list: out });
    return out.length / 4;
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
    // налобный фонарь — тот же расчёт, что в шейдере
    const L = this.uniforms.uLamp.value;
    if (L.w > 0) {
      const D = this.uniforms.uLampDir.value, dx = x - L.x, dy = y - L.y, dz = z - L.z, dist = Math.max(Math.hypot(dx, dy, dz), 0.001), q = dist / L.w;
      const c = (dx * D.x + dy * D.y + dz * D.z) / dist, e = Math.min(1, Math.max(0, (c - D.w) / 0.14)), cone = e * e * (3 - 2 * e);
      held = Math.max(held, Math.max(0, 1 - q * q) * cone, Math.max(0, 1 - dist / this.uniforms.uLampNear.value) * 0.6);
    }
    const k = Math.max(b, held), out = Math.min(1.2, sky * s * s * (0.35 + 0.65 * s) + k * k * (0.35 + 0.65 * k) * 0.85 + 0.02);
    // очки ночного видения: машины и вещи вблизи тоже не темнее порога (в шейдере блоков — то же)
    const N = this.uniforms.uNv.value;
    if (N.w > 0) { const q = Math.hypot(x - N.x, y - N.y, z - N.z) / N.w; return Math.max(out, NV.floor * Math.max(0, 1 - q * q)); }
    return out;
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
      // луч руки («что под прицелом») у неполного блока — ленты, ступеней, опоры — попадает в его коробки, а не
      // во всю клетку: иначе, целясь в ленту через соседнюю, выбираешь соседнюю
      const bx = stop && mode === 'target' ? BOXES[id] : null, bt = bx ? rayBoxes(ox, oy, oz, dx, dy, dz, bx, x, y, z, max) : 0;
      if (stop && bt >= 0) {
        out.hit = true; out.x = x; out.y = y; out.z = z; out.t = bx ? bt : t; out.id = id;
        if (bx) { out.nx = _bn[0]; out.ny = _bn[1]; out.nz = _bn[2]; } else { out.nx = nx; out.ny = ny; out.nz = nz; }
        return out;
      }
      if (mode === 'target' && y > 0) {
        // блок под этой клеткой выше своей клетки (опора ЛЭП): луч, прошедший через его верх, попал в него
        const low = this.getBlock(x, y - 1, z), h = TALL[low];
        if (h && rayBox(ox, oy, oz, dx, dy, dz, x + 0.2, y, z + 0.2, x + 0.8, y + h, z + 0.8, max)) {
          out.hit = true; out.x = x; out.y = y - 1; out.z = z; out.nx = ny ? 0 : nx; out.ny = ny > 0 ? 1 : 0; out.nz = ny ? 0 : nz; out.t = t; out.id = low;
          if (!out.nx && !out.ny && !out.nz) out.ny = 1;
          return out;
        }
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
  // Налобный фонарь: из (x, y, z) вдоль (dx, dy, dz) на range блоков; cos — косинус края конуса. range 0 — выключен.
  // near — на сколько блоков фонарь светит вокруг себя, во все стороны (слабее луча).
  // Очки ночного видения: голова и дальность в блоках (0 — выключены).
  // Воздушные купола: any — есть ли они в мире вообще (тогда шейдеры собраны с линией границы), list — до трёх
  // ближайших: [[x, y, z, r]…] — середина и радиус сферы.
  setDomes(any, list) {
    any = !!any;
    if (any !== this.domed) {
      this.domed = any;
      for (const m of [this.mat, this.cutMat, this.waterMat]) {
        if (any) m.defines.DOME = 1; else delete m.defines.DOME;
        m.needsUpdate = true;
      }
    }
    const u = this.uniforms.uDome.value;
    for (let i = 0; i < u.length; i++) { const q = list[i]; if (q) u[i].set(q[0], q[1], q[2], q[3]); else u[i].set(0, 0, 0, -1e4); }
  }

  // Рёбра кубов (BEVEL): 0 — нет, 1 — скос и тень внутренних углов, 2 — ещё и мягкий стык пород. Шейдеры
  // пересобираются под уровень: чего нет в уровне, то не стоит ничего.
  setEdges(level) {
    level = Math.max(0, Math.min(2, +level || 0));
    if (level === this.edges) return;
    this.edges = level;
    for (const m of [this.mat, this.cutMat]) {
      if (level >= 1) m.defines.EDGES = 1; else delete m.defines.EDGES;
      if (level >= 2) m.defines.SEAMS = 1; else delete m.defines.SEAMS;
      m.needsUpdate = true;
    }
  }

  // Где солнце (или луна): (x, z) — горизонтальная часть направления на него, k — насколько оно сейчас светит
  // сбоку (0 — никак: у горизонта и под землёй; для луны — меньше). Бок, обращённый к светилу, получает больше
  // света неба, противоположный — меньше; полосы скосов считаются по тем же яркостям.
  setSun(x, z, k) {
    const e = this.shade || (this.shade = SHADE.slice()), u = this.uniforms;
    e[0] = SHADE[0] + x * k; e[1] = SHADE[1] - x * k; e[4] = SHADE[4] + z * k; e[5] = SHADE[5] - z * k;
    for (let d = 0; d < 6; d++) u.uSide.value[d + 1] = (e[d] / SHADE[d]) ** 2.2;
    for (let i = 0; i < 24; i++) {
      const d = i >> 2, s = BEVEL_DIR[i], up = d === 2 || s === 2, down = d === 3 || s === 3;
      // затенение граней заложено в цвет вершин до перевода в линейный свет — отсюда степень 2.2; кромка,
      // обращённая к небу, ловит чуть больше света, обращённая вниз — чуть меньше
      u.uBevTab.value[d].setComponent(i & 3, (((e[d] + e[s]) / 2 / e[d]) * (up ? 1.07 : down ? 0.94 : 1)) ** 2.2);
    }
  }

  // Фото-материалы на блоках: шейдеры пересобираются с выборкой из массива текстур или без неё.
  setTextures(on) {
    on = !!on && !!this.uniforms.uTex.value;
    if (on === this.textured) return;
    this.textured = on;
    for (const m of [this.mat, this.cutMat]) {
      if (on) m.defines.TEX = 1; else delete m.defines.TEX;
      m.needsUpdate = true;
    }
  }

  setNv(x, y, z, range) { this.uniforms.uNv.value.set(x, y, z, range); }
  setLamp(x, y, z, dx, dy, dz, range, cos, near = 2.5) { this.uniforms.uLamp.value.set(x, y, z, range); this.uniforms.uLampDir.value.set(dx, dy, dz, cos); this.uniforms.uLampNear.value = near; }
}

const _ray = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };

// Где луч длиной max входит в коробки неполного блока клетки (x, y, z): расстояние или -1; грань входа — в _bn.
// Коробки берутся с небольшим запасом: в тонкий столб должно быть нетрудно попасть.
const _bn = [0, 0, 0], BOX_PAD = 0.07;
function rayBoxes(ox, oy, oz, dx, dy, dz, bx, x, y, z, max) {
  let best = -1;
  const o = [ox - x, oy - y, oz - z], d = [dx, dy, dz];
  for (let i = 0; i < bx.length; i += 6) {
    let a = 0, b = max, ax = -1, ok = true;
    for (let k = 0; k < 3 && ok; k++) {
      const lo = Math.max(0, bx[i + k] - BOX_PAD), hi = Math.min(1, bx[i + 3 + k] + BOX_PAD);
      if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo || o[k] > hi) ok = false; continue; }
      const p = (lo - o[k]) / d[k], q = (hi - o[k]) / d[k], n = Math.min(p, q);
      if (n > a) { a = n; ax = k; }
      b = Math.min(b, Math.max(p, q));
      if (a > b) ok = false;
    }
    if (!ok || (best >= 0 && a >= best)) continue;
    best = a;
    _bn[0] = _bn[1] = _bn[2] = 0;
    if (ax >= 0) _bn[ax] = d[ax] > 0 ? -1 : 1;
  }
  return best;
}

// Проходит ли луч длиной max через коробку.
function rayBox(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1, max) {
  let a = 0, b = max;
  for (let i = 0; i < 3; i++) {
    const o = i === 0 ? ox : i === 1 ? oy : oz, d = i === 0 ? dx : i === 1 ? dy : dz, lo = i === 0 ? x0 : i === 1 ? y0 : z0, hi = i === 0 ? x1 : i === 1 ? y1 : z1;
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return false; continue; }
    const p = (lo - o) / d, q = (hi - o) / d;
    a = Math.max(a, Math.min(p, q)); b = Math.min(b, Math.max(p, q));
    if (a > b) return false;
  }
  return true;
}
