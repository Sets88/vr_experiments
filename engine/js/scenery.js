import * as THREE from 'three';
import { rng, glowTex } from './util.js';

const PI = Math.PI;

// Небесный купол с вертикальным градиентом: bottom → horizon → top.
// last — рисовать купол последним из непрозрачного, на дальней плоскости: шейдер неба считается только там, где
// его видно, а не под всей сценой. Такой купол всегда стоит вокруг камеры: из большого города игрок выходил
// за его край. Не годится, если на купол кладётся непрозрачное без записи глубины (stars,
// луна): купол его закроет.
export function sky({ top, horizon, bottom, exp = 0.6, last = false }) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(950, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(top) },
        horizon: { value: new THREE.Color(horizon) },
        bottom: { value: new THREE.Color(bottom) },
        ex: { value: exp },
      },
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() {
          vDir = position;
          ${last ? 'gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position.z = gl_Position.w;' : 'gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);'}
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform float ex;
        varying vec3 vDir;
        void main() {
          float h = normalize(vDir).y;
          vec3 c = h > 0.0 ? mix(horizon, top, pow(h, ex)) : mix(horizon, bottom, pow(-h, 0.35));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.renderOrder = last ? 1000 : -10;
  mesh.frustumCulled = false;
  return mesh;
}

// Звёздное небо точками. minY отсекает звёзды ниже заданной высоты (-1..1).
export function stars(count, seed, { size = 1.7, minY = -1, radius = 900 } = {}) {
  const R = rng(seed);
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    let y;
    do { y = R() * 2 - 1; } while (y < minY);
    const a = R() * PI * 2, r = Math.sqrt(1 - y * y);
    pos.set([r * Math.cos(a) * radius, y * radius, r * Math.sin(a) * radius], i * 3);
    const b = 0.35 + R() * R() * 0.65, tint = R();
    col.set([b * (tint > 0.7 ? 1 : 0.85), b * 0.92, b * (tint < 0.3 ? 1 : 0.85)], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({
    size, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false, toneMapped: false,
  }));
  pts.frustumCulled = false;
  return pts;
}

// Светящееся пятно-спрайт: солнце, фонарь, ореол.
export function glow(color, size, x, y, z, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex(), color, transparent: true, opacity, blending: THREE.AdditiveBlending,
    depthWrite: false, fog: false, toneMapped: false,
  }));
  s.position.set(x, y, z);
  s.scale.set(size, size, 1);
  return s;
}
