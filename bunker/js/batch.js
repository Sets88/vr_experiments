import * as THREE from 'three';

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
export function compile(list) {
  const out = new Float32Array(list.length * 9);
  list.forEach((b, i) => {
    out.set(b.slice(0, 6), i * 9);
    out.set(rgbOf(b[6]), i * 9 + 6);
  });
  return out;
}

export class BoxBatch {
  constructor(scene, max, { glow = false } = {}) {
    const mat = glow
      ? new THREE.MeshBasicMaterial({ toneMapped: false, fog: false })
      : new THREE.MeshLambertMaterial();
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, _c.set(0xffffff));
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.m = this.mesh.instanceMatrix.array;
    this.c = this.mesh.instanceColor.array;
    this.max = max;
    this.n = 0;
    scene.add(this.mesh);
  }

  begin() { this.n = 0; }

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
    this.n++;
  }

  // То же с цветом 0xRRGGBB.
  box(e, ox, oy, oz, sx, sy, sz, hex, k = 1) {
    const c = rgbOf(hex);
    this.put(e, ox, oy, oz, sx, sy, sz, c[0], c[1], c[2], k);
  }

  // Набор коробок, собранный compile(). tint — цвет [r, g, b], к которому подмешивается каждая коробка (mix 0..1).
  boxes(e, list, k = 1, tint = null, mix = 0) {
    for (let i = 0; i < list.length; i += 9) {
      let r = list[i + 6], g = list[i + 7], b = list[i + 8];
      if (tint) {
        r += (tint[0] - r) * mix; g += (tint[1] - g) * mix; b += (tint[2] - b) * mix;
      }
      this.put(e, list[i], list[i + 1], list[i + 2], list[i + 3], list[i + 4], list[i + 5], r, g, b, k);
    }
  }

  end() {
    const mesh = this.mesh;
    mesh.count = this.n;
    mesh.visible = this.n > 0;
    if (!this.n) return;
    // в видеокарту уходит только занятая часть буферов
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, this.n * 16);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.clearUpdateRanges();
    mesh.instanceColor.addUpdateRange(0, this.n * 3);
    mesh.instanceColor.needsUpdate = true;
  }
}
