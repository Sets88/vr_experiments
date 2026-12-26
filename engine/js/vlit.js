import * as THREE from 'three';

// Матовый материал, у которого свет считается в вершинах, а не в пикселях. Обычный Lambert в three обходит
// все источники сцены в каждом пикселе, а стены, пол и зрители занимают весь экран. Здесь
// вершина считает ту же сумму (те же функции three, те же лампы, их яркость можно менять на ходу), а пикселю
// остаётся умножить её на цвет. Плата — сетка должна быть нарезана мельче, чем меняется свет: см. cells().
// Отражённый блик, тени, карты нормалей и DoubleSide не поддерживаются; вместо flatShading — faceted(геометрия).

const VERT = /* glsl */`
vec3 vertexLight(const in vec3 n, const in vec3 p) {
  vec3 sum = ambientLightColor;
  IncidentLight l;
  #if NUM_HEMI_LIGHTS > 0
  #pragma unroll_loop_start
  for (int i = 0; i < NUM_HEMI_LIGHTS; i ++) {
    sum += getHemisphereLightIrradiance(hemisphereLights[ i ], n);
  }
  #pragma unroll_loop_end
  #endif
  #if NUM_DIR_LIGHTS > 0
  #pragma unroll_loop_start
  for (int i = 0; i < NUM_DIR_LIGHTS; i ++) {
    getDirectionalLightInfo(directionalLights[ i ], l);
    sum += saturate(dot(n, l.direction)) * l.color;
  }
  #pragma unroll_loop_end
  #endif
  #if NUM_POINT_LIGHTS > 0
  #pragma unroll_loop_start
  for (int i = 0; i < NUM_POINT_LIGHTS; i ++) {
    getPointLightInfo(pointLights[ i ], p, l);
    sum += saturate(dot(n, l.direction)) * l.color;
  }
  #pragma unroll_loop_end
  #endif
  return sum * RECIPROCAL_PI;
}`;

// haze — сколько света ткань отражает белым, поверх своего цвета: этим шероховатый MeshStandardMaterial отличается
// от чистого Lambert (сукно выглядит чуть припылённым).
export function vertexLit({ haze = 0, ...params } = {}) {
  const m = new THREE.MeshLambertMaterial(params);
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('void main() {', `#include <lights_pars_begin>\nvarying vec3 vLit;\n${VERT}\nvoid main() {`)
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvLit = vertexLight(normalize(transformedNormal), mvPosition.xyz);');
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', 'varying vec3 vLit;\nvoid main() {')
      .replace('#include <lights_lambert_fragment>', `reflectedLight.directDiffuse = vLit * (diffuseColor.rgb${haze ? ` + ${haze.toFixed(4)}` : ''});`)
      .replace('#include <lights_fragment_begin>', '')
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '');
  };
  m.customProgramCacheKey = () => `vertexLit${haze}`;
  return m;
}

// На сколько частей резать сторону длиной len метров, если клетка — cell. Чем ближе лампа к поверхности, тем мельче.
export const cells = (len, cell) => Math.max(1, Math.ceil(len / cell));

// Плоские грани: нормаль треугольника — в самих вершинах (вместо flatShading, который считает её в пикселе).
export function faceted(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  return g;
}
