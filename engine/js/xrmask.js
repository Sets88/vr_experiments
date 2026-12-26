// Маска невидимой части глаза. Углы картинки, которую рисует игра, линзы шлема не показывают; шлем сообщает,
// какая часть видна (событие visibilitymaskchange, список треугольников). Здесь по краю этой части строится
// кольцо до границ картинки: оно рисуется первым на самой ближней глубине, и всё, что за ним, видеокарта отбрасывает
// до закраски. На картинке в шлеме это не видно. Шлем без маски события не присылает — тогда ничего не меняется.
//   xrmask=0   (параметр адреса) выключить
import * as THREE from 'three';

// Кольцо вокруг видимой области. vertices — x, y на плоскости z = -1, indices — треугольники видимой части.
// null — маски нет или область не «звёздная» (её край виден из центра не весь): кольцо закрыло бы лишнее.
export function maskRing(vertices, indices, far = 12) {
  const n = indices.length - (indices.length % 3);
  if (n < 3 || vertices.length < 6) return null;
  // одинаковые вершины могут повторяться под разными номерами
  const ids = new Map(), at = new Array(vertices.length / 2), xy = [];
  for (let i = 0; i < at.length; i++) {
    const x = vertices[i * 2], y = vertices[i * 2 + 1], key = `${Math.round(x * 1e5)},${Math.round(y * 1e5)}`;
    if (!ids.has(key)) { ids.set(key, xy.length); xy.push([x, y]); }
    at[i] = ids.get(key);
  }
  // край — рёбра, которые есть только у одного треугольника; заодно площадь и центр
  const edges = new Map();
  let area = 0, cx = 0, cy = 0;
  for (let i = 0; i < n; i += 3) {
    const t = [at[indices[i]], at[indices[i + 1]], at[indices[i + 2]]];
    if (t.includes(undefined)) return null;
    const [a, b, c] = t.map((k) => xy[k]);
    const s = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    if (!(s > 1e-10)) continue;
    area += s; cx += (s * (a[0] + b[0] + c[0])) / 3; cy += (s * (a[1] + b[1] + c[1])) / 3;
    for (let j = 0; j < 3; j++) {
      const p = t[j], q = t[(j + 1) % 3], key = p < q ? `${p}_${q}` : `${q}_${p}`;
      if (edges.has(key)) edges.set(key, null); else edges.set(key, [p, q]);
    }
  }
  if (!(area > 0)) return null;
  cx /= area; cy /= area;
  const pos = [];
  let fan = 0, turn = 0;
  for (const e of edges.values()) {
    if (!e) continue;
    const [a, b] = e.map((k) => xy[k]);
    const ax = a[0] - cx, ay = a[1] - cy, bx = b[0] - cx, by = b[1] - cy;
    fan += Math.abs(ax * by - ay * bx) / 2;
    turn += Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
    const A = [cx + ax * far, cy + ay * far], B = [cx + bx * far, cy + by * far];
    for (const p of [a, b, B, a, B, A]) pos.push(p[0], p[1], -1);
  }
  // веер из центра по краю должен дать ту же площадь и ровно один оборот
  if (Math.abs(fan - area) > area * 0.01 || Math.abs(turn - 2 * Math.PI) > 0.01) return null;
  return new Float32Array(pos);
}

export function createXrMask({ scene, on, remark }) {
  const meshes = new Map();
  let material = null;

  function drop(i) {
    const m = meshes.get(i);
    if (!m) return;
    scene.remove(m);
    m.geometry.dispose();
    meshes.delete(i);
  }

  function change(e) {
    if (e.index > 1) return;
    drop(e.index);
    const ring = maskRing(e.vertices, e.indices);
    if (e.indices.length) remark?.(`visibility mask: eye ${e.index}, ${e.indices.length / 3} triangles${ring ? '' : ', not used'}`);
    if (!ring) return;
    // Глубина сравнивается обычным «ближе или равно»: с «всегда» Adreno отключает ранний отсев на весь кадр.
    material ||= new THREE.ShaderMaterial({
      vertexShader: 'void main() { gl_Position = projectionMatrix * vec4(position, 1.0); gl_Position.z = -gl_Position.w; }',
      fragmentShader: 'void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }',
      side: THREE.DoubleSide, colorWrite: false, toneMapped: false,
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(ring, 3));
    const m = new THREE.Mesh(geo, material);
    m.name = 'xr-mask';
    m.layers.set(e.index + 1);   // слой 1 three показывает только первому глазу, слой 2 — второму
    m.renderOrder = -1e6;
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    m.raycast = () => {};
    scene.add(m);
    meshes.set(e.index, m);
  }

  return {
    get eyes() { return meshes.size; },
    // звать сразу, как сессия получена: первую маску шлем присылает немедленно
    attach(session) { if (on) session.addEventListener('visibilitymaskchange', change); },
    end() { for (const i of [...meshes.keys()]) drop(i); },
  };
}
