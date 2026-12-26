import * as THREE from 'three';

// Большая неподвижная сетка, из которой каждый кадр рисуются только нужные куски индексного буфера.
//
// Индексы заранее сложены по клеткам пространства, а внутри клетки — по дальности, на которой деталь нужна (это
// делает сборщик, у Holdout — js/lod.js). Перед отрисовкой для каждого глаза отбираются клетки в поле зрения и
// их куски, подходящие по расстоянию; всё уходит одним вызовом (WEBGL_multi_draw; где его нет, three рисует куски
// по одному). Клетки идут от ближней к дальней: закрытое
// ближним видеокарта отбрасывает до раскраски.
//
// cells: { box — по 6 чисел на клетку (x0, x1, y0, y1, z0, z1), first — номер первого куска клетки (на один
// длиннее числа клеток), seg — по 4 числа на кусок: начало и длина в индексах, ближняя и дальняя граница, м; sort —
// до какого расстояния ставить клетки от ближней к дальней (дальше — по порядку: соседние куски сливаются в один);
// last — с какой клетки идут те, что рисуются после остальных }.
// Дальняя граница со знаком минус считается по глубине, а не по расстоянию: за ней всё закрыто дымкой, а дымка
// считается по глубине.

const _M = new THREE.Matrix4();

export class RangedMesh extends THREE.Mesh {
  constructor(geometry, material, cells) {
    super(geometry, material);
    // three рисует сетку с этим признаком списком кусков (renderBufferDirect); остального от BatchedMesh не нужно
    this.isBatchedMesh = true;
    this._colorsTexture = null; this._matricesTexture = null; this._indirectTexture = null;
    this.cells = cells;
    const n = cells.first.length - 1, m = cells.seg.length / 4;
    this._multiDrawStarts = new Int32Array(m);
    this._multiDrawCounts = new Int32Array(m);
    this._multiDrawCount = 0;
    this.near = new Float32Array(n);      // расстояние до клетки
    this.deep = new Float32Array(n);      // глубина её ближнего угла
    this.order = [];
    this.rank = new Float32Array(n);      // очередь клетки
    this.byNear = (a, b) => this.rank[a] - this.rank[b] || a - b;
    this.frustumCulled = false;           // отбор — свой, по клеткам
  }

  // Зовёт three перед отрисовкой, в шлеме — для каждого глаза со своей камерой. Сетка стоит в мировых координатах.
  onBeforeRender(renderer, scene, camera) {
    const e = _M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements, w = camera.matrixWorld.elements;
    const { box, first, seg, sort, last } = this.cells, { near, deep, order } = this, cx = w[12], cy = w[13], cz = w[14];
    order.length = 0;
    for (let i = 0, o = 0; i < near.length; i++, o += 6) {
      const hx = (box[o + 1] - box[o]) / 2, hy = (box[o + 3] - box[o + 2]) / 2, hz = (box[o + 5] - box[o + 4]) / 2;
      const x = box[o] + hx, y = box[o + 2] + hy, z = box[o + 4] + hz;
      const W = e[3] * x + e[7] * y + e[11] * z + e[15];
      let out = false;
      // боковые плоскости: W ± X и W ± Y
      for (let a = 0; a < 2 && !out; a++) {
        const P = e[a] * x + e[4 + a] * y + e[8 + a] * z + e[12 + a];
        for (let s = -1; s <= 1; s += 2) {
          const r = Math.abs(e[3] + s * e[a]) * hx + Math.abs(e[7] + s * e[4 + a]) * hy + Math.abs(e[11] + s * e[8 + a]) * hz;
          if (W + s * P + r < 0) { out = true; break; }
        }
      }
      if (out) continue;
      const rw = Math.abs(e[3]) * hx + Math.abs(e[7]) * hy + Math.abs(e[11]) * hz;
      if (W + rw < 0) continue;      // целиком за спиной
      deep[i] = W - rw;
      near[i] = Math.hypot(Math.max(0, Math.abs(cx - x) - hx), Math.max(0, Math.abs(cy - y) - hy), Math.max(0, Math.abs(cz - z) - hz));
      this.rank[i] = Math.min(near[i], sort) + (i < last ? 0 : 2e9);
      order.push(i);
    }
    order.sort(this.byNear);
    const S = this._multiDrawStarts, C = this._multiDrawCounts, B = this.geometry.index.array.BYTES_PER_ELEMENT;
    let n = 0, end = -1;
    for (const i of order) {
      const d = near[i];
      for (let k = first[i] * 4; k < first[i + 1] * 4; k += 4) {
        const far = seg[k + 3];
        if (d < seg[k + 2] || (far >= 0 ? d >= far : deep[i] >= -far)) continue;
        if (seg[k] === end) C[n - 1] += seg[k + 1];      // куски подряд — один
        else { S[n] = seg[k] * B; C[n] = seg[k + 1]; n++; }
        end = seg[k] + seg[k + 1];
      }
    }
    this._multiDrawCount = n;
  }
}
