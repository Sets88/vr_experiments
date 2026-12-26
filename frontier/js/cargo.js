import * as THREE from 'three';
import { ITEMS } from './items.js';
import { drawIcon } from './icons.js';

// Значки груза. Коробочка цвета предмета на ленте мало что говорит: слитки, листы и руда разных металлов почти
// одного цвета. Поэтому над каждой вещью, что едет рядом с игроком, стоит её значок — тот же, что в меню, —
// повёрнутый к глазам. Все значки — один вызов отрисовки: общий холст-атлас (значок рисуется в него, когда вещь
// встретилась впервые) и InstancedBufferGeometry с местом, клеткой атласа и яркостью на каждый значок.

const GRID = 16, CELL = 64;          // 16 × 16 клеток по 64 точки — 256 видов вещей

export class IconBatch {
  constructor(scene, max = 700, size = 0.33) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = GRID * CELL;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.slots = new Map();           // id вещи → [столбец, строка снизу]
    this.max = max;
    this.n = 0;
    const g = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('uv', quad.getAttribute('uv'));
    this.pos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.pos);
    g.setAttribute('iInfo', this.info);
    g.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: this.tex }, size: { value: size } },
      vertexShader: `
        attribute vec3 iPos;
        attribute vec3 iInfo;
        uniform float size;
        varying vec2 vUv;
        varying float vK;
        void main() {
          vUv = (uv + iInfo.xy) / ${GRID}.0;
          vK = iInfo.z;
          vec4 mv = viewMatrix * vec4(iPos, 1.0);
          mv.xy += position.xy * size;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D map;
        varying vec2 vUv;
        varying float vK;
        void main() {
          vec4 c = texture2D(map, vUv);
          if (c.a < 0.45) discard;
          gl_FragColor = vec4(c.rgb * vK, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  // Клетка атласа для вещи; при первой встрече значок рисуется.
  slot(id) {
    let s = this.slots.get(id);
    if (s) return s;
    const i = this.slots.size;
    if (i >= GRID * GRID || !ITEMS[id]) return null;
    const col = i % GRID, row = Math.floor(i / GRID);
    drawIcon(this.ctx, ITEMS[id], col * CELL + 3, row * CELL + 3, CELL - 6);
    this.tex.needsUpdate = true;
    s = [col, GRID - 1 - row];
    this.slots.set(id, s);
    return s;
  }

  begin() { this.n = 0; }

  // Значок вещи id с центром в (x, y, z); k — яркость места (как у коробок).
  add(id, x, y, z, k = 1) {
    if (this.n >= this.max) return;
    const s = this.slot(id);
    if (!s) return;
    const i = this.n * 3, p = this.pos.array, q = this.info.array;
    p[i] = x; p[i + 1] = y; p[i + 2] = z;
    q[i] = s[0]; q[i + 1] = s[1]; q[i + 2] = k;
    this.n++;
  }

  end() {
    const g = this.mesh.geometry;
    g.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    for (const a of [this.pos, this.info]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 3); a.needsUpdate = true; }
  }
}
