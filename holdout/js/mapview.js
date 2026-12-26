import * as THREE from 'three';
import { panel } from '../../engine/js/ui3d.js';

// Карта города в меню, которую двигают и приближают без перерисовки холста. Раньше на каждое движение заново
// рисовался весь холст меню (1000 × 700) и уходил в видеокарту — в шлеме это пропущенные кадры, и всё моргало.
//
// Здесь карта — отдельные плоскости над полотном меню:
//   base  — кварталы и дома: цветные прямоугольники в координатах мира; сдвиг и приближение — матрица сетки;
//   layer — значки, подписи, линии: холст с запасом по краям. Пока карту двигают, он едет и растягивается вместе с
//           ней (сдвиг текстуры), а рисуется заново один раз, когда рука остановилась (settled);
//   ring  — рамка значка под лучом; keys — кнопки + и −.
//
// Координаты: точки холста меню (px, 1000 × 700); окно карты — квадрат SIZE с центром (cx, cy). u — метров плоскости
// меню на точку холста.

const SIZE = 560, LAYER = 700;
const REST = 180, HELD = 500;      // мс без движения, после которых значки рисуются заново (HELD — пока курок держат)

export class MapView {
  constructor(menu, { w, h, u, cx, cy }) {
    this.u = u; this.cx = cx; this.cy = cy;
    this.g = new THREE.Group();
    this.g.visible = false;
    menu.add(this.g);
    this.at = (x, y) => [(x - w / 2) * u, (h / 2 - y) * u];
    const [ox, oy] = this.at(cx, cy);
    this.clip = { value: new THREE.Vector4(ox, oy, SIZE / 2 * u, 14 * u) };      // окно: центр, полуразмер, радиус углов
    this.move = { value: new THREE.Vector3(0, 0, 1) };
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uClip = this.clip; sh.uniforms.uMove = this.move;
      sh.vertexShader = `uniform vec3 uMove;\nvarying vec2 vAt;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position.xy * uMove.z + uMove.xy;');
      sh.fragmentShader = `uniform vec4 uClip;\nvarying vec2 vAt;\n${sh.fragmentShader}`.replace('#include <clipping_planes_fragment>', `
        vec2 q = abs(vAt - uClip.xy) - (uClip.z - uClip.w);
        if (length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) > uClip.w) discard;`);
    };
    mat.customProgramCacheKey = () => 'map-base';
    this.base = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    this.base.frustumCulled = false;
    this.p = panel(SIZE * u, SIZE * u, LAYER, LAYER, { mips: false });
    this.p.mesh.position.set(ox, oy, 0);
    this.p.mesh.material.side = THREE.DoubleSide;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(14 * u, 17 * u, 28), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide }));
    this.ring.visible = false;
    this.keys = panel(44 * u, 94 * u, 88, 188, { mips: false });
    this.keys.mesh.material.side = THREE.DoubleSide;
    { const [x, y] = this.at(558, 165); this.keys.mesh.position.set(x, y, 0); }
    this.parts = [this.base, this.p.mesh, this.ring, this.keys.mesh];
    this.g.add(...this.parts);
    this.key = null; this.spots = []; this.t = 0; this.drawn = null; this.S = 1; this.c = { x: 0, z: 0 };
    this.order(0, true);
  }

  // Порядок рисования — сразу за полотном меню (r — его очередь).
  order(r, depth) { this.parts.forEach((m, i) => { m.renderOrder = r + 0.1 * (i + 1); m.material.depthTest = depth; }); }
  show(on) { this.g.visible = on; if (!on) { this.ring.visible = false; this.t = 0; } }

  // Прямоугольники [x0, x1, z0, z1, цвет 0xRRGGBB] снизу вверх; key — что на них показано (тот же — не собирать).
  rects(key, make) {
    if (key === this.key) return;
    this.key = key;
    const list = make(), n = list.length, pos = new Float32Array(n * 12), col = new Float32Array(n * 12), idx = new Uint32Array(n * 6), c = new THREE.Color();
    list.forEach(([x0, x1, z0, z1, hex], i) => {
      c.setHex(hex);
      [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].forEach(([x, z], k) => { pos.set([x, -z, 0], i * 12 + k * 3); col.set([c.r, c.g, c.b], i * 12 + k * 3); });
      idx.set([0, 1, 2, 0, 2, 3].map((k) => i * 4 + k), i * 6);
    });
    this.base.geometry.dispose();
    const g = this.base.geometry = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }

  // Куда смотрит карта: середина окна c (мир), S — точек холста на метр. Ни холст, ни буферы не трогает.
  look(c, S) {
    const u = this.u;
    this.c.x = c.x; this.c.z = c.z; this.S = S;
    const [x, y] = this.at(this.cx - c.x * S, this.cy - c.z * S);
    this.base.position.set(x, y, 0); this.base.scale.set(S * u, S * u, 1);
    this.move.value.set(x, y, S * u);
    const d = this.drawn;
    if (!d) return;
    const k = d.S / S, tex = this.p.tex, half = SIZE / 2 * k;
    tex.repeat.set(SIZE * k / LAYER, SIZE * k / LAYER);
    tex.offset.set((LAYER / 2 + (c.x - d.x) * d.S - half) / LAYER, 1 - (LAYER / 2 + (c.z - d.z) * d.S + half) / LAYER);
  }
  moved() { this.t = performance.now(); }
  settled(held) { return this.t > 0 && performance.now() - this.t > (held ? HELD : REST); }

  // Нарисовать значки: draw(ctx) рисует в координатах холста меню.
  layer(draw) {
    const { ctx, tex } = this.p;
    this.t = 0; this.spots.length = 0;
    ctx.clearRect(0, 0, LAYER, LAYER);
    ctx.save(); ctx.translate(LAYER / 2 - this.cx, LAYER / 2 - this.cy);
    ctx.textBaseline = 'middle';
    draw(ctx);
    ctx.restore();
    // край холста — прозрачный: за ним текстура повторяет последнюю точку
    ctx.clearRect(0, 0, LAYER, 2); ctx.clearRect(0, LAYER - 2, LAYER, 2); ctx.clearRect(0, 0, 2, LAYER); ctx.clearRect(LAYER - 2, 0, 2, LAYER);
    tex.needsUpdate = true;
    this.drawn = { x: this.c.x, z: this.c.z, S: this.S };
    this.look(this.c, this.S);
  }

  // Значок, на который можно нажать: место в мире, радиус и сдвиг в точках холста.
  spot(x, z, r, id, fn) { this.spots.push({ x, z, r, id, fn }); }
  // Значок под точкой холста (px, py) или null; рамка встаёт на него.
  hit(px, py) {
    let best = null, bd = Infinity;
    if (px !== null && Math.abs(px - this.cx) <= SIZE / 2 && Math.abs(py - this.cy) <= SIZE / 2) for (const s of this.spots) {
      const x = this.cx + (s.x - this.c.x) * this.S, y = this.cy + (s.z - this.c.z) * this.S, d = Math.hypot(px - x, py - y);
      if (d <= s.r && d < bd) { bd = d; best = s; }
    }
    this.ring.visible = !!best;
    if (best) { const [x, y] = this.at(this.cx + (best.x - this.c.x) * this.S, this.cy + (best.z - this.c.z) * this.S); this.ring.position.set(x, y, 0); }
    return best;
  }
}
