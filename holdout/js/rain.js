import * as THREE from 'three';
import { quarter, footprint, quarterOf } from './citygen.js';
import { floorY } from './consts.js';

// Дождь вокруг камеры: одна сетка тонких полос, движет их вершинный шейдер — за кадр меняются только числа. Под
// крышами дождя нет: полоса, что попала в габарит дома или гаража ниже его верха, схлопывается, и дождь видно из
// окна, но не в комнате.
const N = 900, BOX = [14, 9, 14], MAXB = 8;

export class Rain {
  constructor(scene, seed) {
    this.seed = seed;
    const pos = new Float32Array(N * 12), at = new Float32Array(N * 16), idx = new Uint16Array(N * 6);
    for (let i = 0; i < N; i++) {
      const p = [Math.random(), Math.random(), Math.random()];
      for (let k = 0; k < 4; k++) { pos.set(p, i * 12 + k * 3); at.set([k & 1 ? 1 : -1, k >> 1, i / N, 0.8 + p[0] * 0.4], i * 16 + k * 4); }
      idx.set([0, 1, 2, 1, 3, 2].map((v) => v + i * 4), i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('at', new THREE.BufferAttribute(at, 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.u = { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uK: { value: 0 }, uCol: { value: new THREE.Color() }, uB: { value: Array.from({ length: MAXB }, () => new THREE.Vector4()) }, uH: { value: new Float32Array(MAXB) } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.u,
      vertexShader: /* glsl */`
        attribute vec4 at;
        uniform float uT, uK; uniform vec3 uC; uniform vec4 uB[${MAXB}]; uniform float uH[${MAXB}];
        const vec3 B = vec3(${BOX.map((v) => v.toFixed(1)).join(', ')});
        void main() {
          vec3 v = vec3(1.1, -11.0, 0.5) * at.w;
          vec3 p = uC + (fract(position + (v * uT - uC) / B) - 0.5) * B;
          float on = step(at.z, uK);
          for (int i = 0; i < ${MAXB}; i++) if (p.x > uB[i].x && p.x < uB[i].y && p.z > uB[i].z && p.z < uB[i].w && p.y < uH[i]) on = 0.0;
          vec3 eye = cameraPosition - p;
          float d = length(eye);
          on *= step(0.7, d);
          vec3 side = normalize(cross(v, eye)) * max(0.003, d * 0.0014);
          gl_Position = projectionMatrix * viewMatrix * vec4(p + (v * 0.06 * at.y + side * at.x) * on, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uCol;
        void main() { gl_FragColor = vec4(uCol, 0.42); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 5;
    scene.add(this.mesh);
    this.key = '';
  }

  // k — сила дождя 0…1, head — где камера, t — время, light — свет улицы 0…1.
  step(k, head, t, light) {
    this.mesh.visible = k > 0.02;
    if (!this.mesh.visible) return;
    const u = this.u;
    u.uT.value = t % 3600; u.uC.value.copy(head); u.uK.value = k; u.uCol.value.setRGB(0.78, 0.84, 0.9).multiplyScalar(0.12 + 0.88 * light);
    const key = `${Math.round(head.x)}_${Math.round(head.z)}`;
    if (key === this.key) return;
    this.key = key;
    const m = BOX[0] / 2 + 1, list = [], add = (x0, x1, z0, z1, h) => { if (head.x > x0 - m && head.x < x1 + m && head.z > z0 - m && head.z < z1 + m) list.push([Math.max(x0 - head.x, head.x - x1, z0 - head.z, head.z - z1), x0, x1, z0, z1, h]); };
    const qs = new Set();
    for (const sx of [-m, m]) for (const sz of [-m, m]) qs.add(`${quarterOf(head.x + sx)},${quarterOf(head.z + sz)}`);
    for (const s of qs) {
      const [qx, qz] = s.split(',').map(Number), q = quarter(this.seed, qx, qz);
      for (const b of q.buildings) add(...footprint(b, 0.12), floorY(b.floors) + 0.3);
      if (q.special) for (const b of q.special.roofs) add(...b);
      for (const g of q.garages) add(g.x0, g.x1, g.z0, g.z1, 2.9);
    }
    list.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < MAXB; i++) { const b = list[i]; if (b) { u.uB.value[i].set(b[1], b[2], b[3], b[4]); u.uH.value[i] = b[5]; } else u.uH.value[i] = -99; }
  }
}
