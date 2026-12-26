import * as THREE from 'three';
import { TEX_NAMES } from './blocks.js';
import { ORE_PATTERNS } from './orepat.js';

// Фото-материалы: массив текстур, слой i — assets/tex/NN_имя.jpg (NN = i + 1, имена — TEX_NAMES в blocks.js).
// Картинки подготовлены заранее: 512 × 512, бесшовные, в линейном пространстве и нормированы к среднему 0.5 —
// шейдер умножает на них цвет блока (× 2), так что цвета игры остаются прежними, а текстура даёт только рисунок
// поверхности. Источник — фотосканы Poly Haven (CC0), список в assets/tex/SOURCES.md.
//
// Пока картинки не пришли (и если какая-то не пришла вовсе), слой серый: множитель ровно 1.
//
// Следом за материалами в том же массиве лежат текстуры руд — по слою на узор из ORE_PATTERNS
// (assets/tex/NN_ore_имя.jpg, делает их assets/tex/gen_ore.py). Это не цвет, а данные: R — рисунок вкрапления,
// G — маска, B — тень на породе у его края; в картинке четыре варианта в клетках 2 × 2. TexSet.ore — номер
// первого такого слоя + 1, когда пришли все; пока нет — 0, и мир рисует руду прежним узором из клеток.
export const TEX_SIZE = 512;
const FILES = [...TEX_NAMES, ...ORE_PATTERNS.map((p) => `ore_${p}`)];

const flat = () => {
  const t = new THREE.DataArrayTexture(new Uint8Array(TEX_NAMES.length * 4).fill(128), 1, 1, TEX_NAMES.length);
  t.needsUpdate = true;
  return t;
};

export class TexSet {
  constructor() {
    this.uniform = { value: flat() };     // общий uniform: его берут и мир, и коробки
    this.state = 'none';                  // none → loading → ready
    this.ore = 0;                         // первый слой текстур руд + 1 (0 — их нет)
    this.oreImg = [];                     // сами картинки руд по номеру узора — для образцов в меню
  }

  // Загрузить картинки (один раз). aniso — анизотропная фильтрация: на экране 4, в шлеме хватит 2.
  load(aniso = 4) {
    if (this.state !== 'none') return;
    this.state = 'loading';
    const S = TEX_SIZE, n = FILES.length, data = new Uint8Array(S * S * 4 * n).fill(128);
    let ores = 0;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const one = (name, i) => new Promise((done) => {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, S, S);
        data.set(ctx.getImageData(0, 0, S, S).data, i * S * S * 4);
        if (i >= TEX_NAMES.length) { ores++; this.oreImg[i - TEX_NAMES.length] = img; }
        done();
      };
      img.onerror = () => done();
      img.src = new URL(`../assets/tex/${String(i + 1).padStart(2, '0')}_${name}.jpg`, import.meta.url).href;
    });
    Promise.all(FILES.map(one)).then(() => {
      const t = new THREE.DataArrayTexture(data, S, S, n);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = aniso;
      t.needsUpdate = true;
      this.uniform.value.dispose();
      this.uniform.value = t;
      this.state = 'ready';
      this.ore = ores === ORE_PATTERNS.length ? TEX_NAMES.length + 1 : 0;
    });
  }
}

// Коробки (машины, оружие, вещи — пачка lit из engine/js/batch.js) с тем же массивом текстур: материал пачки
// дополняется выборкой по месту на грани коробки. Размеры коробки — из её матрицы, так что рисунок не тянется.
// Материала у коробки нет, есть только цвет, поэтому пока правило простое: серое и тёмное (сталь, воронение,
// резина) покрывается листовым металлом, цветное (кожа рук, дерево, краска, светящиеся детали) остаётся гладким.
// Плитка — метр на крупных коробках и 25 см на мелких (оружие у глаз).
export function texBoxes(mat, tex) {
  const metal = TEX_NAMES.indexOf('metal') + 1;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTex = tex.uniform;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n#ifdef BOXTEX\nvarying vec3 vTex;\n#endif')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
#ifdef BOXTEX
{
  vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vec3 lp = position * sc, an = abs(normal);
  vec2 tuv = an.x > 0.5 ? vec2(lp.z, -lp.y) : an.y > 0.5 ? lp.xz : vec2(lp.x, -lp.y);
  vec3 c = sqrt(max(instanceColor, vec3(0.0)));
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float grey = step((mx - mn) / max(mx, 0.001), 0.33);
  vTex = vec3(tuv * (max(sc.x, max(sc.y, sc.z)) > 0.6 ? 1.0 : 4.0) + 0.5, grey * ${metal.toFixed(1)});
}
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n#ifdef BOXTEX\nuniform mediump sampler2DArray uTex;\nvarying vec3 vTex;\n#endif')
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
#ifdef BOXTEX
diffuseColor.rgb *= mix(vec3(1.0), texture(uTex, vec3(vTex.xy, max(vTex.z - 1.0, 0.0))).rgb * 2.0, step(0.5, vTex.z));
#endif`);
  };
  mat.defines = mat.defines || {};
  return (on) => {
    if (on) mat.defines.BOXTEX = 1; else delete mat.defines.BOXTEX;
    mat.needsUpdate = true;
  };
}
