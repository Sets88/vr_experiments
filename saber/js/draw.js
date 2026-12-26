import * as THREE from 'three';

// Отрисовка того, чего нет в движке: тела, клинки и их след, тени под ногами.
//
// Тела рисуются двумя путями. Целые куски (а их почти все) — SkinBatch: геометрия облика лежит в видеокарте
// один раз, каждый кадр туда уходят только матрицы костей. Разрезанные куски и рукояти — PieceBatch: их
// треугольники пишутся заново каждый кадр.

const HOT = [5.5, 1.7, 0.25];      // срез раскалён, потом остывает до своего цвета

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

// Разрезанные куски: один меш на все. Каждая грань — веер треугольников в мировых координатах с нормалью
// (у округлых поверхностей — своей в каждой вершине) и цветом; свежий срез светится и за пару секунд остывает.
//
// holed — пачка для тел с дырами (body.holes: отрезки a→b в осях кости, радиус r у начала и rb у конца). Дыра настоящая: пиксели куска
// ближе r к отрезку не рисуются, и сквозь неё видно, что за телом. Отрезки каждого тела лежат (уже в мире)
// строкой в текстуре, вершина знает номер строки и число дыр. Изнанка таких тел рисуется обугленной.
const HOLES = 8, HOLE_ROWS = 192;
export class PieceBatch {
  constructor(scene, max = 96000, holed = false) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.nrm = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    const g = this.geo = new THREE.BufferGeometry();
    const attrs = [['position', this.pos, 3], ['normal', this.nrm, 3], ['color', this.col, 3]];
    if (holed) attrs.push(['aHole', this.hole = new Float32Array(max * 2), 2]);
    for (const [name, arr, size] of attrs) {
      const a = new THREE.BufferAttribute(arr, size);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
    }
    g.setDrawRange(0, 0);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: holed ? THREE.DoubleSide : THREE.FrontSide });
    this.holed = holed;
    this.rows = 0; this.row = 0; this.cnt = 0;
    if (holed) {
      this.data = new Float32Array(HOLES * 2 * HOLE_ROWS * 4);
      const tex = this.tex = new THREE.DataTexture(this.data, HOLES * 2, HOLE_ROWS, THREE.RGBAFormat, THREE.FloatType);
      tex.minFilter = tex.magFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uHoles = { value: tex };
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec2 aHole;\nflat varying vec2 vHole;\nvarying vec3 vHoleP;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHole = aHole; vHoleP = position;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nflat varying vec2 vHole;\nvarying vec3 vHoleP;\nuniform highp sampler2D uHoles;')
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
            int holeN = int(vHole.y + 0.5), holeY = int(vHole.x + 0.5);
            for (int i = 0; i < ${HOLES}; i++) {
              if (i >= holeN) break;
              vec4 hA = texelFetch(uHoles, ivec2(i * 2, holeY), 0);
              vec4 hE = texelFetch(uHoles, ivec2(i * 2 + 1, holeY), 0);
              vec3 hB = hE.xyz - hA.xyz, hP = vHoleP - hA.xyz;
              float hT = clamp(dot(hP, hB) / dot(hB, hB), 0.0, 1.0), hR = mix(hA.w, hE.w, hT);
              vec3 hQ = hP - hB * hT;
              if (dot(hQ, hQ) < hR * hR) discard;
            }`)
          .replace('#include <color_fragment>', '#include <color_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = vec3(0.016, 0.009, 0.007);');
      };
      mat.customProgramCacheKey = () => 'saber-holed';
    }
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.n = 0;
    this.t = new Float64Array(96 * 3); this.tn = new Float64Array(96 * 3);
    scene.add(this.mesh);
  }

  begin() { this.n = 0; this.rows = 0; this.cnt = 0; }

  // Есть ли ещё место под тело с дырами.
  get room() { return this.rows < HOLE_ROWS; }

  // Тело (кусок и накладки) по матрице его кости. now — время игры: по нему остывают срезы.
  put(body, now) {
    if (this.holed) {
      // дыры тела — в мире — строкой в текстуру
      const H = body.holes, e = body.M, d = this.data, n = Math.min(HOLES, H.length);
      let o = this.rows * HOLES * 8;
      for (let i = 0; i < n; i++, o += 8) {
        const h = H[H.length - n + i], a = h.a, b = h.b;
        d[o] = e[0] * a[0] + e[4] * a[1] + e[8] * a[2] + e[12]; d[o + 1] = e[1] * a[0] + e[5] * a[1] + e[9] * a[2] + e[13]; d[o + 2] = e[2] * a[0] + e[6] * a[1] + e[10] * a[2] + e[14]; d[o + 3] = h.r;
        d[o + 4] = e[0] * b[0] + e[4] * b[1] + e[8] * b[2] + e[12]; d[o + 5] = e[1] * b[0] + e[5] * b[1] + e[9] * b[2] + e[13]; d[o + 6] = e[2] * b[0] + e[6] * b[1] + e[10] * b[2] + e[14]; d[o + 7] = h.rb;
      }
      this.row = this.rows++; this.cnt = n;
    }
    this.poly(body.main, body.M, now);
    const d = body.decor, x = body.extra;
    for (let i = 0; i < d.length; i++) this.poly(d[i], body.M, now);
    if (x) for (let i = 0; i < x.length; i++) this.poly(x[i], body.M, now);
  }

  poly(poly, e, now) {
    const faces = poly.f, pos = this.pos, nrm = this.nrm, col = this.col, t = this.t, tn = this.tn;
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i], p = f.p, k = p.length / 3;
      if (this.n + (k - 2) * 3 > this.max) return;
      const n = f.n, vn = f.vn, nx = e[0] * n[0] + e[4] * n[1] + e[8] * n[2], ny = e[1] * n[0] + e[5] * n[1] + e[9] * n[2], nz = e[2] * n[0] + e[6] * n[1] + e[10] * n[2];
      let r = f.col[0], g = f.col[1], b = f.col[2];
      if (f.hot) {
        const a = Math.max(0, 1 - (now - f.hot) / 2.6), h = a * a;
        r += (HOT[0] - r) * h; g += (HOT[1] - g) * h * a; b += (HOT[2] - b) * h * a;      // срез остывает до своего цвета
      }
      for (let j = 0; j < k; j++) {
        const x = p[j * 3], y = p[j * 3 + 1], z = p[j * 3 + 2];
        t[j * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
        t[j * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        t[j * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        if (vn) {
          const a = vn[j * 3], b2 = vn[j * 3 + 1], c = vn[j * 3 + 2];
          tn[j * 3] = e[0] * a + e[4] * b2 + e[8] * c; tn[j * 3 + 1] = e[1] * a + e[5] * b2 + e[9] * c; tn[j * 3 + 2] = e[2] * a + e[6] * b2 + e[10] * c;
        }
      }
      let o = this.n * 3;
      for (let j = 1; j + 1 < k; j++) {
        for (let c = 0; c < 3; c++) {
          const s = (c === 0 ? 0 : c === 1 ? j : j + 1) * 3;
          pos[o] = t[s]; pos[o + 1] = t[s + 1]; pos[o + 2] = t[s + 2];
          if (vn) { nrm[o] = tn[s]; nrm[o + 1] = tn[s + 1]; nrm[o + 2] = tn[s + 2]; } else { nrm[o] = nx; nrm[o + 1] = ny; nrm[o + 2] = nz; }
          col[o] = r; col[o + 1] = g; col[o + 2] = b;
          o += 3;
        }
      }
      if (this.holed) { const h = this.hole; for (let v = this.n; v < o / 3; v++) { h[v * 2] = this.row; h[v * 2 + 1] = this.cnt; } }
      this.n = o / 3;
    }
  }

  end() {
    const g = this.geo;
    g.setDrawRange(0, this.n);
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    for (const name of ['position', 'normal', 'color']) {
      const a = g.attributes[name];
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * 3);
      a.needsUpdate = true;
    }
    if (this.holed) {
      const a = g.attributes.aHole;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * 2);
      a.needsUpdate = true;
      this.tex.needsUpdate = true;
    }
  }
}

const _c = new THREE.Color();

// Клинки: белая сердцевина и два светящихся ореола — три меша на все мечи разом.
export class BladeBatch {
  constructor(scene, max = 96) {
    const geo = new THREE.CylinderGeometry(1, 1, 1, 10, 1).translate(0, 0.5, 0);
    const mk = (mat, order) => {
      const m = new THREE.InstancedMesh(geo, mat, max);
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, _c.set(0xffffff));
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.renderOrder = order;
      scene.add(m);
      return m;
    };
    const add = (opacity) => new THREE.MeshBasicMaterial({ transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
    this.core = mk(new THREE.MeshBasicMaterial({ toneMapped: false, fog: false }), 0);
    this.halo = mk(add(0.55), 20);
    this.aura = mk(add(0.16), 21);
    this.max = max;
    this.nc = this.nh = 0;
  }

  begin() { this.nc = this.nh = 0; }

  put(mesh, i, a, b, r, cr, cg, cb) {
    let yx = b[0] - a[0], yy = b[1] - a[1], yz = b[2] - a[2];
    const len = Math.hypot(yx, yy, yz) || 1e-6;
    // любая пара осей поперёк клинка
    let xx, xy, xz;
    if (Math.abs(yy) < 0.9 * len) { xx = -yz; xy = 0; xz = yx; } else { xx = 0; xy = yz; xz = -yy; }
    const xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
    const zx = (xy * yz - xz * yy) / len, zy = (xz * yx - xx * yz) / len, zz = (xx * yy - xy * yx) / len;
    const m = mesh.instanceMatrix.array, o = i * 16;
    m[o] = xx * r; m[o + 1] = xy * r; m[o + 2] = xz * r; m[o + 3] = 0;
    m[o + 4] = yx; m[o + 5] = yy; m[o + 6] = yz; m[o + 7] = 0;
    m[o + 8] = zx * r; m[o + 9] = zy * r; m[o + 10] = zz * r; m[o + 11] = 0;
    m[o + 12] = a[0]; m[o + 13] = a[1]; m[o + 14] = a[2]; m[o + 15] = 1;
    const c = mesh.instanceColor.array;
    c[i * 3] = cr; c[i * 3 + 1] = cg; c[i * 3 + 2] = cb;
  }

  // Клинок от a до b цвета rgb (линейного). k — яркость; ghost — голограмма: только ореол, без сердцевины.
  blade(a, b, rgb, k = 1, ghost = false) {
    if (this.nh >= this.max) return;
    if (!ghost) {
      this.put(this.core, this.nc++, a, b, 0.011, 0.75 + rgb[0] * 0.25, 0.75 + rgb[1] * 0.25, 0.75 + rgb[2] * 0.25);
    }
    this.put(this.halo, this.nh, a, b, ghost ? 0.02 : 0.024, rgb[0] * k, rgb[1] * k, rgb[2] * k);
    this.put(this.aura, this.nh, a, b, ghost ? 0.05 : 0.055, rgb[0] * k, rgb[1] * k, rgb[2] * k);
    this.nh++;
  }

  end() {
    for (const [m, n] of [[this.core, this.nc], [this.halo, this.nh], [this.aura, this.nh]]) {
      m.count = n;
      m.visible = n > 0;
      if (!n) continue;
      m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, n * 16); m.instanceMatrix.needsUpdate = true;
      m.instanceColor.clearUpdateRanges(); m.instanceColor.addUpdateRange(0, n * 3); m.instanceColor.needsUpdate = true;
    }
  }
}

// След клинка игрока: лента через его последние положения, гаснет к хвосту.
export class Trail {
  constructor(scene, len = 9) {
    this.len = len;
    this.hist = [];           // [ax, ay, az, bx, by, bz], новые в начале
    this.pos = new Float32Array((len - 1) * 6 * 3);
    this.col = new Float32Array((len - 1) * 6 * 3);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false, fog: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 19;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  clear() { this.hist.length = 0; this.mesh.visible = false; }

  // Новое положение клинка (или null — меч убран) и перерисовка.
  push(a, b, rgb) {
    const h = this.hist;
    if (!a) { if (h.length) this.clear(); return; }
    h.unshift([a[0], a[1], a[2], b[0], b[1], b[2]]);
    if (h.length > this.len) h.pop();
    const pos = this.pos, col = this.col;
    let o = 0;
    for (let i = 0; i + 1 < h.length; i++) {
      const p = h[i], q = h[i + 1], k0 = 0.3 * (1 - i / (this.len - 1)) ** 2, k1 = 0.3 * (1 - (i + 1) / (this.len - 1)) ** 2;
      const quad = [[p, 0, k0], [p, 3, k0], [q, 3, k1], [p, 0, k0], [q, 3, k1], [q, 0, k1]];
      for (const [s, j, k] of quad) {
        pos[o] = s[j]; pos[o + 1] = s[j + 1]; pos[o + 2] = s[j + 2];
        col[o] = rgb[0] * k; col[o + 1] = rgb[1] * k; col[o + 2] = rgb[2] * k;
        o += 3;
      }
    }
    this.geo.setDrawRange(0, o / 3);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.mesh.visible = o > 0;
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
