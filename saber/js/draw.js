import * as THREE from 'three';

export { PieceBatch, BladeBatch, Trail } from '../../engine/js/blades.js';

// Отрисовка того, чего нет в движке: целые тела и тени под ногами. Куски, клинки и след меча — engine/js/blades.js.
//
// Тела рисуются двумя путями. Целые куски (а их почти все) — SkinBatch: геометрия облика лежит в видеокарте
// один раз, каждый кадр туда уходят только матрицы костей. Разрезанные куски и рукояти — PieceBatch: их
// треугольники пишутся заново каждый кадр.

// Целые куски всех людей одного облика одним вызовом. Геометрия — все куски и накладки облика в осях своих
// костей, у каждой вершины — номер кости; на человека (или упавшее тело) — строка текстуры из 16 матриц.
// Кость, которой нет (отрублена, разрезана), получает нулевую матрицу и не рисуется.
export class SkinBatch {
  constructor(scene, tpl, max = 96) {
    const pos = [], nrm = [], col = [], bone = [];
    tpl.main.forEach((main, b) => {
      for (const poly of [main, ...tpl.decor[b]]) {
        for (const f of poly.f) {
          const p = f.p, k = p.length / 3;
          for (let j = 1; j + 1 < k; j++) {
            for (const v of [0, j, j + 1]) {
              pos.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]);
              if (f.vn) nrm.push(f.vn[v * 3], f.vn[v * 3 + 1], f.vn[v * 3 + 2]); else nrm.push(f.n[0], f.n[1], f.n[2]);
              col.push(f.col[0], f.col[1], f.col[2]);
              bone.push(b);
            }
          }
        }
      }
    });
    this.tris = pos.length / 9;
    const g = this.geo = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aBone', new THREE.Float32BufferAttribute(bone, 1));
    const rows = new Float32Array(max);
    for (let i = 0; i < max; i++) rows[i] = i;
    g.setAttribute('aRow', new THREE.InstancedBufferAttribute(rows, 1));
    g.instanceCount = 0;
    this.max = max;
    this.data = new Float32Array(max * 16 * 16);
    const tex = this.tex = new THREE.DataTexture(this.data, 64, max, THREE.RGBAFormat, THREE.FloatType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uBones = { value: tex };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aBone;\nattribute float aRow;\nuniform highp sampler2D uBones;')
        .replace('#include <beginnormal_vertex>', `
          int bx = int(aBone + 0.5) * 4, by = int(aRow + 0.5);
          mat4 boneM = mat4(texelFetch(uBones, ivec2(bx, by), 0), texelFetch(uBones, ivec2(bx + 1, by), 0), texelFetch(uBones, ivec2(bx + 2, by), 0), texelFetch(uBones, ivec2(bx + 3, by), 0));
          vec3 objectNormal = mat3(boneM) * normal;`)
        .replace('#include <begin_vertex>', 'vec3 transformed = (boneM * vec4(position, 1.0)).xyz;');
    };
    mat.customProgramCacheKey = () => 'saber-skin';
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.n = 0;
    scene.add(this.mesh);
  }

  begin() { this.n = 0; }

  // Строка: кости parts[0…15] (тела или null). Рисуются только целые.
  put(parts) {
    if (this.n >= this.max) return;
    const d = this.data;
    let o = this.n * 256, any = false;
    for (let b = 0; b < 16; b++, o += 16) {
      const body = parts[b];
      if (body && body.intact && !body.holes) { const M = body.M; for (let i = 0; i < 16; i++) d[o + i] = M[i]; any = true; } else d.fill(0, o, o + 16);
    }
    if (any) this.n++;
  }

  end() {
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) this.tex.needsUpdate = true;
  }
}

// Тени-пятна под живыми врагами.
export class Shadows {
  constructor(scene, max = 48) {
    const geo = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }), max);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = 2;
    this.mesh.count = 0;
    this.max = max;
    this.n = 0;
    scene.add(this.mesh);
  }

  begin() { this.n = 0; }

  put(x, z, r) {
    if (this.n >= this.max) return;
    const m = this.mesh.instanceMatrix.array, o = this.n++ * 16;
    m.fill(0, o, o + 16);
    m[o] = r; m[o + 5] = 1; m[o + 10] = r; m[o + 12] = x; m[o + 13] = 0.03; m[o + 14] = z; m[o + 15] = 1;
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) { this.mesh.instanceMatrix.clearUpdateRanges(); this.mesh.instanceMatrix.addUpdateRange(0, this.n * 16); this.mesh.instanceMatrix.needsUpdate = true; }
  }
}
