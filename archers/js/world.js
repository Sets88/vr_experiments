import * as THREE from 'three';
import { CFG } from './config.js';
import { rng, canvasTex, merge, part, clamp, lerp, instanced, glowTex } from '../../engine/js/util.js';
import { rayBox } from '../../engine/js/hit.js';
import { sky, glow, stars } from '../../engine/js/scenery.js';
import { vertexLit } from '../../engine/js/vlit.js';

// Арена — квадрат size × size клеток по 1 м с центром в начале координат (размер меняется: setSize).
// Стены — коробки по осям от земли до своей высоты; клетки под ними закрыты для ходьбы
// (blocked: 1 — стена, которую летун перелетает, 2 — высокая, её облетает и он).
// У каждого куска внутренней стены есть прочность (hp): стрелы её снимают (damageWall), кусок темнеет
// и на нуле рассыпается. Взрыв сносит куски сразу: blast().
// Среди «стен» числятся и взрывные бочки (barrel: true): для ходьбы, обзора и стрел это такая же
// низкая коробка, только в общую сетку кладки она не входит (рисует её barrels.js), прочности у неё нет,
// а убирает её игра — когда бочка взорвалась (removeWall).
//
// Вид карты складывается из оформления (THEMES: день, закат, ночь, снег, пустыня — выбирается по зерну
// карты, на игру не влияет) и модификатора раунда (setLook: туман или тёмная ночь с факелами).
const BASE = 40;                // для карты такого размера заданы количества стен в CFG
const TILE = 2;                 // шаг текстуры кладки, м
const NIGHT_CELL = 0.7;         // ночью стены и пол нарезаны на клетки, м: свет факелов считается в вершинах (vlit.js)
const AGENT = 0.33;             // «толщина» ходока при сглаживании пути
const SQRT2 = Math.SQRT2;

// Туман считается по расстоянию до глаз, а не по глубине кадра (как в three.js по умолчанию): иначе
// по краям поля зрения — а в шлеме оно широкое — видно дальше, чем прямо перед собой, и граница
// видимости ползёт при каждом повороте головы.
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n\tvFogDepth = length( mvPosition.xyz );\n#endif';

// Оформления карты.
//   sky: [зенит, горизонт, низ, показатель градиента]; fog: [цвет, от, до] — дымка вдали;
//   hemi: [небо, земля, сила] и sun: [цвет, сила, x, y, z] — свет; disc: [цвет, размер, яркость] — солнце или луна;
//   mist — цвет тумана, если раунд выпал туманным; ground и floor: [основа, крапины] — земля вокруг и пол арены;
//   hills, trees — по два оттенка (trees: null — деревьев нет); wall — оттенок кладки,
//   cap — цвет верхушек стен (снег); stars — звёзды; snow — идёт снег.
const GRASS = ['#5f9a45', ['#4f8739', '#6fae52', '#77b05a', '#4a7d36']];
const SAND_FLOOR = ['#c9b183', ['#b89f72', '#d6c193', '#a8916a', '#cdb98d']];
export const THEMES = {
  day: {
    sky: [0x2f6fd0, 0xcfe4f5, 0x7b9a6a, 0.55], fog: [0xcfe4f5, 70, 420],
    hemi: [0xdcecff, 0x6b7a4a, 1.25], sun: [0xfff0d0, 1.9, -60, 90, 40], disc: [0xfff3c4, 260, 0.9],
    mist: 0xc3ccd4, ground: GRASS, floor: SAND_FLOOR,
    hills: [0x4f8a45, 0x5b9650], trees: [0x2f6b3a, 0x3a7a40], wall: 0xffffff,
  },
  sunset: {
    sky: [0x2b2f6e, 0xff9c5c, 0x6a4a3a, 0.5], fog: [0xf2a777, 60, 400],
    hemi: [0xffc9a8, 0x5a4048, 1.0], sun: [0xff8f4a, 1.7, -95, 26, 30], disc: [0xffb060, 340, 0.95],
    mist: 0xd9a98a, ground: GRASS, floor: SAND_FLOOR,
    hills: [0x55683a, 0x667240], trees: [0x2a4a30, 0x35553a], wall: 0xffffff,
  },
  night: {
    sky: [0x040818, 0x1c2a4a, 0x0c1220, 0.6], fog: [0x18243e, 50, 360],
    hemi: [0xa9bcff, 0x1c2434, 0.95], sun: [0xbfd0ff, 1.15, 55, 90, -30], disc: [0xe6eeff, 95, 0.95],
    mist: 0x232c40, ground: GRASS, floor: SAND_FLOOR,
    hills: [0x2a4a3c, 0x325646], trees: [0x2f6b3a, 0x3a7a40], wall: 0xffffff, stars: true,
  },
  snow: {
    sky: [0x6f95c8, 0xe6eef6, 0xdfe6ee, 0.6], fog: [0xe6eef6, 55, 360],
    hemi: [0xeaf2ff, 0xa9b6c6, 1.2], sun: [0xffffff, 1.35, -50, 80, 60], disc: [0xffffff, 220, 0.55],
    mist: 0xdfe6ee, ground: ['#e9eef4', ['#dfe6ee', '#f7fafc', '#d5dde8', '#eef2f6']],
    floor: ['#c9d4e0', ['#bcc8d6', '#d8e1ea', '#b3c0d0', '#e3eaf1']],
    hills: [0xdfe7f0, 0xcdd8e4], trees: [0x2c5a3c, 0x3f6e52], wall: 0xe6ecf5, cap: 0xf6f9ff, snow: true,
  },
  desert: {
    sky: [0x3b8fe0, 0xf3e2b8, 0xd9b77a, 0.5], fog: [0xf0deb4, 80, 440],
    hemi: [0xfff1d0, 0xc8ab7a, 1.1], sun: [0xfff2d8, 1.75, -30, 100, 20], disc: [0xfff6d8, 300, 0.95],
    mist: 0xe0cfa8, ground: ['#d9b872', ['#cfa962', '#e3c684', '#c79f58', '#dcc07c']],
    floor: ['#b99258', ['#a9844c', '#c7a066', '#9f7b46', '#c29a5e']],
    hills: [0xd8b56e, 0xcda55c], trees: null, wall: 0xfff0d8,
  },
};
// Раунд «ночь с факелами»: небо и свет — отсюда, каким бы ни было оформление (земля и стены остаются его).
// Света (hemi, sun) — в обрез: вне факелов темно, но силуэт врага в пределах CFG.nightView разобрать можно.
const DARK = {
  sky: [0x010208, 0x050810, 0x020308, 0.6], fog: [0x020409, 6, 60],
  hemi: [0x7080b8, 0x0a0c14, 0.12], sun: [0x8090c0, 0.07, 55, 90, -30], disc: [0xcfd8ff, 60, 0.5], stars: true,
};
const TORCH_H = 2.1;            // высота чаши факела, м
const SNOW_N = 420, SNOW_BOX = 13;   // снежинки: сколько и в кубе какой полуширины вокруг глаз

function stoneTexture() {
  return canvasTex(256, 256, (c) => {
    const R = rng(11);
    c.fillStyle = '#b9b3a6';
    c.fillRect(0, 0, 256, 256);
    // кладка: 4 ряда, каждый второй со сдвигом
    for (let row = 0; row < 4; row++) {
      const y = row * 64, off = row % 2 ? 64 : 0;
      for (let k = -1; k < 2; k++) {
        const x = k * 128 + off;
        const shade = 150 + R() * 60;
        c.fillStyle = `rgb(${shade + 12 | 0},${shade + 6 | 0},${shade - 8 | 0})`;
        c.fillRect(x + 3, y + 3, 122, 58);
      }
    }
    for (let i = 0; i < 900; i++) {
      c.fillStyle = R() < 0.5 ? 'rgba(60,55,45,0.18)' : 'rgba(255,250,235,0.16)';
      c.fillRect(R() * 256, R() * 256, 1 + R() * 3, 1 + R() * 3);
    }
  }, { repeat: [1, 1] });
}

function groundTexture(base, dots, seed) {
  return canvasTex(256, 256, (c) => {
    const R = rng(seed);
    c.fillStyle = base;
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = dots[(R() * dots.length) | 0];
      c.fillRect(R() * 256, R() * 256, 1 + R() * 3, 1 + R() * 3);
    }
  }, { repeat: [1, 1] });
}

// Коробка стены с UV «в метрах» и цветом вершин (верхняя грань светлее). Кладка привязана к миру,
// а не к коробке: на стыке двух кусков одной стены шва нет, и после взрыва рисунок не съезжает.
// cell — на какие клетки резать грани.
function wallBox(x0, x1, z0, z1, h, side, top, cell = Infinity) {
  const w = x1 - x0, d = z1 - z0;
  const n = (len) => Math.max(1, Math.ceil(len / cell)), nw = n(w), nh = n(h), nd = n(d);
  const g = new THREE.BoxGeometry(w, h, d, nw, nh, nd);
  const uv = g.attributes.uv;
  const col = new Float32Array(uv.count * 3);
  let k = 0;
  for (let f = 0; f < 6; f++) {
    // грани BoxGeometry: +X, -X, +Y, -Y, +Z, -Z; u на них растёт вдоль -Z, +Z, +X, +X, +X, -X
    const u0 = f === 0 ? -z1 : f === 1 ? z0 : f === 5 ? -x1 : x0;
    const v0 = f === 2 || f === 3 ? -z1 : 0;
    const count = ((f < 2 ? nd : nw) + 1) * ((f === 2 || f === 3 ? nd : nh) + 1);
    for (let i = 0; i < count; i++, k++) {
      const su = f < 2 ? d : w, sv = f === 2 || f === 3 ? d : h;
      uv.setXY(k, (uv.getX(k) * su + u0) / TILE, (uv.getY(k) * sv + v0) / TILE);
      const c = f === 2 ? top : side;
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.translate((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
  const out = g.toNonIndexed();
  out.userData.top = g.groups[2];   // вершины верхней грани (+Y): { start, count }
  return out;
}

// Очередь с приоритетом для A* (двоичная куча по f).
class Heap {
  constructor(f) { this.f = f; this.a = []; }
  get size() { return this.a.length; }
  clear() { this.a.length = 0; }
  push(v) {
    const a = this.a, f = this.f;
    let i = a.length;
    a.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (f[a[p]] <= f[v]) break;
      a[i] = a[p];
      i = p;
    }
    a[i] = v;
  }
  pop() {
    const a = this.a, f = this.f, top = a[0], v = a.pop();
    const n = a.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && f[a[c + 1]] < f[a[c]]) c++;
        if (f[a[c]] >= f[v]) break;
        a[i] = a[c];
        i = c;
      }
      a[i] = v;
    }
    return top;
  }
}

export class World {
  static _c1 = new THREE.Color();
  static _c2 = new THREE.Color();
  static fixedTheme = '';   // отладка (?theme=snow): все карты — в этом оформлении

  // camera — чтобы завеса и снег держались вокруг глаз игрока (без неё их просто нет).
  constructor(scene, cells = BASE, camera = null) {
    this.scene = scene;
    this.camera = camera;
    this.size = 0;
    this.half = 0;
    this.walls = [];                       // {x0, x1, z0, z1, h, c: цвет, hp: прочность, vi: её вершины в сетке, id}
    this.wallSeq = 0;                      // последний выданный id стены (по нему стену называют в сетевой игре)
    this.blocked = null;                   // Uint8Array: 0 — свободно, 1 — стена не выше CFG.flyOver, 2 — высокая
    this.spawn = { x: 0, z: 0, yaw: 0 };
    this.spawn2 = { x: 0, z: 0, yaw: Math.PI };   // напротив — для второго игрока в дуэли
    this.mesh = null;
    this.arena = null;                     // пол и деревья вокруг — зависят от размера
    this.hitWall = null;
    this._d = { x: 0, y: 0, z: 0 };

    this.stoneMat = vertexLit({ map: stoneTexture(), vertexColors: true });
    this.floorMat = vertexLit();   // текстуры земли и пола — от оформления (setLook)
    this.themeId = '';                     // оформление карты (ключ THEMES) и модификатор раунда: см. setLook
    this.theme = null;
    this.mod = null;
    this.cap = null;                       // цвет верхушек стен (снег) или null
    this.barrels = [];                     // стены-бочки этой карты
    this.torchSpots = [];                  // где стоят факелы (горят они только ночью)
    this.torches = null;                   // …и сами факелы, пока ночь: { group, flames: [{ x, z, a, b, phase }] }
    this.lights = [];                      // настоящие источники света: их немного, светят ближние к игроку факелы
    this.blind = 0;                        // 0..1 — насколько игрок ослеплён (задаёт игра): вокруг смыкается чернота
    this.time = 0;
    this._base = { color: new THREE.Color(), near: 70, far: 420, veil: Infinity };
    this._tex = new Map();
    this._eye = new THREE.Vector3();
    this._order = [];
    this.treeGeo = new THREE.ConeGeometry(1.3, 4.4, 7);
    this.treeMat = new THREE.MeshLambertMaterial({ flatShading: true });
    this.trunkGeo = new THREE.CylinderGeometry(0.16, 0.2, 1, 6);
    this.trunkMat = new THREE.MeshLambertMaterial({ color: 0x5a3d25 });
    this._buildBackdrop();
    this.setLook('day');
    this.setSize(cells);
  }

  // Меняет размер арены. Стены после этого нужно построить заново: generate().
  setSize(cells) {
    if (cells === this.size) return;
    const N = this.size = cells;
    const HALF = this.half = N / 2;
    this.blocked = new Uint8Array(N * N);
    this.walls.length = 0;
    this.spawn = { x: 0.5, z: HALF - 3.5, yaw: 0 };
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    // буферы A*
    this._g = new Float32Array(N * N);
    this._f = new Float32Array(N * N);
    this._from = new Int32Array(N * N);
    this._closed = new Uint8Array(N * N);
    this._heap = new Heap(this._f);

    if (this.arena) {
      this.scene.remove(this.arena);
      this.arena.traverse((o) => {
        if (o.isInstancedMesh) o.dispose();
        else if (o.isMesh) o.geometry.dispose();
      });
    }
    const arena = this.arena = new THREE.Group();
    const floor = this.floor = new THREE.Mesh(new THREE.PlaneGeometry(N, N).rotateX(-Math.PI / 2), this.floorMat);
    this.floorMat.map.repeat.set(N / 4, N / 4);
    floor.renderOrder = 4;
    arena.add(floor);
    // редкие ёлки вокруг ограды
    const R = rng(77);
    const trees = [], trunks = [];
    for (let i = 0; i < 70; i++) {
      const a = R() * Math.PI * 2, r = HALF * 1.42 + 6 + R() * 60;
      const sc = 0.8 + R() * 1.1;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      trees.push({ x, y: 2.6 * sc, z, s: sc, color: R() < 0.5 ? 0x2f6b3a : 0x3a7a40 });
      trunks.push({ x, y: 0.5 * sc, z, s: sc });
    }
    this.trees = instanced(this.treeGeo, this.treeMat, trees);
    this.trunks = instanced(this.trunkGeo, this.trunkMat, trunks);
    arena.add(this.trees, this.trunks);
    this.scene.add(arena);
    this._dropTorches();
    this.torchSpots.length = 0;
    this.barrels.length = 0;
    this._tintArena();
  }

  // Небо, свет, трава и холмы на горизонте — общие для всех карт; цвета им задаёт оформление (setLook).
  _buildBackdrop() {
    const s = this.scene;
    s.fog = new THREE.Fog(0xcfe4f5, 70, 420);
    this.sky = sky({ top: 0x2f6fd0, horizon: 0xcfe4f5, bottom: 0x7b9a6a, exp: 0.55 });
    this.hemi = new THREE.HemisphereLight(0xdcecff, 0x6b7a4a, 1.25);
    this.sun = new THREE.DirectionalLight(0xfff0d0, 1.9);
    // купол рисуется после всего непрозрачного (и звёзды — поверх него): закрашивается только та его часть,
    // что осталась видна между стенами. Так же, после стен, идут пол арены и трава.
    this.sky.renderOrder = 10;
    this.disc = glow(0xfff3c4, 260, -420, 630, 280, 0.9);
    this.stars = stars(900, 5, { minY: 0.04 });
    this.stars.renderOrder = 11;
    this.stars.visible = false;
    s.add(this.sky, this.hemi, this.sun, this.disc, this.stars);

    this.grassMat = new THREE.MeshLambertMaterial();
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2), this.grassMat);
    grass.position.y = -0.02;
    grass.renderOrder = 5;
    s.add(grass);

    // пологие холмы на горизонте — чтобы арена не висела в пустоте
    const R = rng(78);
    const hills = [];
    this._hillMix = [];
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + R() * 0.2, r = 190 + R() * 150;
      const sc = 50 + R() * 70;
      hills.push({ x: Math.cos(a) * r, y: -sc * 0.25, z: Math.sin(a) * r, sx: sc * 1.6, sy: sc * (0.32 + R() * 0.3), sz: sc * 1.6, color: 0xffffff });
      this._hillMix.push(R() < 0.5 ? 0 : 1);
    }
    this.hills = instanced(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshLambertMaterial(), hills);
    s.add(this.hills);

    // Завеса: шар вокруг глаз цвета тумана. Всё, что дальше, она закрывает наглухо — и то, на что туман
    // не действует (небо, солнце, огоньки, сердечки над врагами). Нужна в туманном раунде и ослеплённому игроку.
    this.veil = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 16),
      new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, transparent: true, fog: false, toneMapped: false }),
    );
    this.veil.renderOrder = -5;   // раньше всего прозрачного: что за завесой, то не рисуется
    this.veil.frustumCulled = false;
    this.veil.visible = false;

    // снег: точки в кубе вокруг глаз; улетевшая за край возвращается с другой стороны
    const pos = new Float32Array(SNOW_N * 3);
    const S = rng(79);
    for (let i = 0; i < pos.length; i++) pos[i] = (S() * 2 - 1) * SNOW_BOX;
    const flakes = new THREE.BufferGeometry();
    flakes.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.snow = new THREE.Points(flakes, new THREE.PointsMaterial({
      color: 0xffffff, size: 0.07, map: glowTex(), transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false,
    }));
    this.snow.frustumCulled = false;
    this.snow.visible = false;
    s.add(this.snow);
    if (this.camera) this.camera.add(this.veil);
  }

  // ------------------------------------------------------------ оформление

  _ground(kind, [base, dots], seed) {
    const key = `${kind}:${base}`;
    let t = this._tex.get(key);
    if (!t) this._tex.set(key, t = groundTexture(base, dots, seed));
    return t;
  }

  // Оформление карты themeId (ключ THEMES) и модификатор раунда: 'fog' — туман, 'night' — тёмная ночь
  // с факелами; любой другой на вид карты не влияет.
  setLook(themeId, mod = null) {
    const T = THEMES[themeId] || THEMES.day;
    mod = mod === 'fog' || mod === 'night' ? mod : null;
    if (T === this.theme && mod === this.mod) return;
    this.theme = T;
    this.themeId = THEMES[themeId] ? themeId : 'day';
    this.mod = mod;
    const L = mod === 'night' ? DARK : T, fog = mod === 'fog';

    const u = this.sky.material.uniforms;
    u.top.value.set(L.sky[0]);
    u.horizon.value.set(L.sky[1]);
    u.bottom.value.set(L.sky[2]);
    u.ex.value = L.sky[3];
    this.hemi.color.set(L.hemi[0]);
    this.hemi.groundColor.set(L.hemi[1]);
    this.hemi.intensity = L.hemi[2];
    this.sun.color.set(L.sun[0]);
    this.sun.intensity = L.sun[1] * (fog ? 0.55 : 1);   // в тумане солнце — сквозь пелену
    this.sun.position.set(L.sun[2], L.sun[3], L.sun[4]);
    this.disc.material.color.set(L.disc[0]);
    this.disc.material.opacity = L.disc[2];
    this.disc.scale.set(L.disc[1], L.disc[1], 1);
    this.disc.position.copy(this.sun.position).multiplyScalar(7);
    this.stars.visible = !!L.stars;

    const b = this._base;
    if (fog) {
      b.color.set(T.mist);
      b.near = 1.5;
      b.far = b.veil = CFG.fogView;
    } else {
      b.color.set(L.fog[0]);
      b.near = L.fog[1];
      b.far = L.fog[2];
      b.veil = Infinity;
    }
    this._fog();

    this.grassMat.map = this._ground('out', T.ground, 3);
    this.grassMat.map.repeat.set(350, 350);
    this.floorMat.map = this._ground('floor', T.floor, 5);
    this.floorMat.map.repeat.set(this.size / 4 || 10, this.size / 4 || 10);
    this.stoneMat.color.set(T.wall);
    this.cap = T.cap ? (this.cap || new THREE.Color()).set(T.cap) : null;
    const c = World._c1;
    this._hillMix.forEach((m, i) => this.hills.setColorAt(i, c.set(T.hills[m])));
    this.hills.instanceColor.needsUpdate = true;
    this.snow.visible = !!T.snow;
    this._tintArena();

    if (mod === 'night') this._lightTorches();
    else this._dropTorches();
  }

  // Деревья вокруг арены — в цветах оформления (в пустыне их нет).
  _tintArena() {
    const T = this.theme;
    if (!T || !this.trees) return;
    this.trees.visible = this.trunks.visible = !!T.trees;
    if (!T.trees) return;
    const R = rng(177), c = World._c1;
    for (let i = 0; i < this.trees.count; i++) this.trees.setColorAt(i, c.set(T.trees[R() < 0.5 ? 0 : 1]));
    this.trees.instanceColor.needsUpdate = true;
  }

  // Туман и завеса на этот кадр: то, что задано оформлением и раундом, а поверх — слепота игрока.
  _fog() {
    const b = this._base, f = this.scene.fog, k = this.blind;
    let veil = b.veil;
    f.color.copy(b.color);
    f.near = b.near;
    f.far = b.far;
    if (k > 0) {
      f.color.lerp(World._c2.set(0x000000), Math.min(1, k * 1.6));
      f.far = lerp(Math.min(b.far, 80), CFG.blindPlayerView, k);
      f.near = Math.min(b.near, f.far * 0.25);
      veil = Math.min(veil, f.far);
    }
    this.scene.background.copy(f.color);
    const v = this.veil;
    v.visible = veil < 1e3;
    if (v.visible) {
      v.scale.setScalar(veil);
      v.material.color.copy(f.color);
      // слепота проходит — завеса не пропадает разом, а тает
      v.material.opacity = b.veil < 1e3 ? 1 : Math.min(1, k * 4);
    }
  }

  // ---------------------------------------------------------------- факелы

  // Есть ли в точке свет факела (только ночью): того, кто в нём стоит, видно издалека.
  lit(x, z) {
    if (!this.torches) return false;
    const r2 = CFG.torchRadius * CFG.torchRadius;
    for (const t of this.torchSpots) {
      const dx = t.x - x, dz = t.z - z;
      if (dx * dx + dz * dz < r2) return true;
    }
    return false;
  }

  // С какого расстояния видно то, что находится в точке (x, z): туман и ночная темнота прячут дальнее.
  sightAt(x, z) {
    if (this.mod === 'fog') return CFG.fogView;
    if (this.mod === 'night') return this.lit(x, z) ? Infinity : CFG.nightView;
    return Infinity;
  }

  _dropTorches() {
    const t = this.torches;
    if (!t) return;
    this.torches = null;
    this.scene.remove(t.group);
    t.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      else if (o.isSprite) o.material.dispose();
    });
    for (const l of this.lights) this.scene.remove(l);
    this._cutFloor(false);
  }

  // Пол: ночью — сеткой из клеток (на ней виден свет факелов), в остальное время — одним квадратом.
  _cutFloor(fine) {
    const f = this.floor, N = this.size, n = fine ? Math.ceil(N / Math.max(NIGHT_CELL, N / 64)) : 1;
    if (!f || f.geometry.parameters.widthSegments === n) return;
    f.geometry.dispose();
    f.geometry = new THREE.PlaneGeometry(N, N, n, n);
    f.geometry.rotateX(-Math.PI / 2);
  }

  // Зажечь факелы на местах torchSpots: шест с чашей, огонёк, пятно света на земле.
  _lightTorches() {
    this._dropTorches();
    if (!World.torchGeo) {
      const parts = [
        part(new THREE.CylinderGeometry(0.035, 0.05, TORCH_H, 6), { y: TORCH_H / 2, color: 0x3a2a1c }),
        part(new THREE.CylinderGeometry(0.14, 0.07, 0.16, 8), { y: TORCH_H, color: 0x2c2c30 }),
      ];
      World.torchGeo = merge(parts);
      for (const p of parts) p.dispose();
      World.torchMat = new THREE.MeshLambertMaterial({ vertexColors: true });
      World.poolGeo = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
      World.poolMat = new THREE.MeshBasicMaterial({
        map: glowTex(), color: 0xff9a40, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
    }
    const spots = this.torchSpots;
    const group = new THREE.Group();
    group.add(instanced(World.torchGeo, World.torchMat, spots.map((t) => ({ x: t.x, z: t.z }))));
    group.add(instanced(World.poolGeo, World.poolMat, spots.map((t) => ({ x: t.x, y: 0.03, z: t.z, s: CFG.torchRadius }))));
    const flames = spots.map((t, i) => {
      const a = glow(0xff8a2a, 1.5, t.x, TORCH_H + 0.28, t.z, 0.95);
      const b = glow(0xffe6a0, 0.55, t.x, TORCH_H + 0.2, t.z, 1);
      group.add(a, b);
      return { x: t.x, z: t.z, a, b, phase: i * 1.7, d: 0 };
    });
    this.scene.add(group);
    this.torches = { group, flames };
    this._cutFloor(true);
    while (this.lights.length < CFG.torchLights) {
      const l = new THREE.PointLight(0xffa24a, 0, CFG.torchRadius * 1.7, 1.5);
      l.position.y = TORCH_H + 0.25;
      this.lights.push(l);
    }
    for (const l of this.lights) {
      l.intensity = 0;
      this.scene.add(l);
    }
  }

  // ------------------------------------------------------------------ кадр

  // Раз в кадр: туман (слепота игрока меняется плавно), огонь факелов, снег.
  update(dt) {
    this.time += dt;
    const eye = this._eye;
    if (this.camera) this.camera.getWorldPosition(eye);
    this._fog();

    const T = this.torches;
    if (T) {
      // настоящих источников света мало: их получают ближние к глазам факелы, и чем ближе факел
      // к тому, чтобы уступить свой источник другому, тем слабее светит — без скачков
      const order = this._order;
      order.length = 0;
      for (const f of T.flames) {
        f.d = Math.hypot(f.x - eye.x, f.z - eye.z);
        const k = 1 + Math.sin(this.time * 11 + f.phase) * 0.07 + Math.sin(this.time * 23.7 + f.phase * 2.3) * 0.05;
        f.k = k;
        f.a.scale.set(1.5 * k, 1.5 * k, 1);
        f.b.scale.set(0.55 * k, 0.55 * k * 1.25, 1);
        order.push(f);
      }
      order.sort((p, q) => p.d - q.d);
      const n = this.lights.length;
      const cut = order.length > n ? order[n].d : Infinity;
      this.lights.forEach((l, i) => {
        const f = order[i];
        if (!f) { l.intensity = 0; return; }
        l.position.x = f.x;
        l.position.z = f.z;
        l.intensity = 16 * f.k * clamp((cut - f.d) / 5, 0, 1);
      });
    }

    if (this.snow.visible) {
      const a = this.snow.geometry.attributes.position, p = a.array, B = SNOW_BOX;
      const wrap = (v, c) => c + ((((v - c + B) % (2 * B)) + 2 * B) % (2 * B)) - B;
      for (let i = 0; i < p.length; i += 3) {
        const sway = Math.sin(this.time * 0.9 + i) * 0.35;
        p[i] = wrap(p[i] + (0.5 + sway) * dt, eye.x);
        p[i + 1] = wrap(p[i + 1] - (1.1 + (i % 7) * 0.09) * dt, eye.y + 3);
        p[i + 2] = wrap(p[i + 2] + sway * 0.6 * dt, eye.z);
      }
      a.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------ генерация

  // Карта по зерну seed: одинаковое зерно — одинаковая карта (так её и получают все игроки в сети).
  // Оформление тоже берётся из зерна. twoSided — оставить свободным и место напротив точки появления
  // (spawn2): дуэль; barrels — сколько поставить взрывных бочек; hp — прочность кусков стен;
  // mod — модификатор раунда (на вид карты влияют туман и ночь).
  generate(seed, { twoSided = false, barrels = 0, hp = CFG.wallHp, mod = null } = {}) {
    const N = this.size, HALF = this.half;
    this._dropTorches();   // прежние факелы стоят на прежней карте
    this.torchSpots.length = 0;
    this.setLook(World.themeOf(seed), mod);
    const idx = (i, j) => j * N + i;
    const area = (N / BASE) ** 2;
    const R = rng(seed);
    const rnd = (a, b) => a + R() * (b - a);
    const rint = (a, b) => a + Math.floor(R() * (b - a + 1));
    this.walls.length = 0;
    this.blocked.fill(0);

    // игрок появляется у южного края, спиной к ограде
    const si = Math.floor(N / 2), sj = N - 4;
    this.spawn = { x: si + 0.5 - HALF, z: sj + 0.5 - HALF, yaw: 0 };
    // второй — у северного края, лицом к первому
    const si2 = N - 1 - si, sj2 = N - 1 - sj;
    this.spawn2 = { x: si2 + 0.5 - HALF, z: sj2 + 0.5 - HALF, yaw: Math.PI };

    const T = CFG.wallThickness, pad = (1 - T) / 2;
    const height = (kind) => {
      const [a, b] = kind === 'low' ? CFG.heightLow : kind === 'mid' ? CFG.heightMid : CFG.heightHigh;
      return rnd(a, b);
    };
    const pickKind = () => { const r = R(); return r < 0.36 ? 'low' : r < 0.62 ? 'mid' : 'high'; };

    // Прямоугольник клеток свободен вместе с полосой в одну клетку вокруг (стены не слипаются,
    // между ними всегда есть проход) и не задевает место появления игрока.
    const rectFree = (i0, j0, w, d) => {
      if (i0 < 1 || j0 < 1 || i0 + w > N - 1 || j0 + d > N - 1) return false;
      for (let j = j0 - 1; j <= j0 + d; j++) {
        for (let i = i0 - 1; i <= i0 + w; i++) {
          if (this.blocked[idx(i, j)]) return false;
          if (Math.hypot(i - si, j - sj) < 3.6) return false;
          if (twoSided && Math.hypot(i - si2, j - sj2) < 3.6) return false;
        }
      }
      return true;
    };
    const mark = (i0, j0, w, d, v) => {
      for (let j = j0; j < j0 + d; j++) for (let i = i0; i < i0 + w; i++) this.blocked[idx(i, j)] = v;
    };

    // Прямая стена из 1–3 кусков разной высоты. horiz — вдоль X.
    const straight = (i0, j0, len, horiz, ext0 = 0, ext1 = 0) => {
      const out = [];
      const cuts = [0];
      if (len >= 4 && R() < 0.7) cuts.push(rint(2, len - 2));
      if (len >= 7 && R() < 0.4) {
        const c = rint(2, len - 2);
        if (!cuts.includes(c)) cuts.push(c);
      }
      cuts.sort((a, b) => a - b);
      cuts.push(len);
      let prev = '';
      for (let k = 0; k < cuts.length - 1; k++) {
        let kind;
        do { kind = pickKind(); } while (kind === prev);
        prev = kind;
        const h = height(kind);
        const v = 0.82 + R() * 0.18, c = [v, v * 0.98, v * 0.94];
        // длинный участок одной высоты — несколько кусков: выглядят одной стеной, а прочность у каждого своя
        const c0 = cuts[k], span = cuts[k + 1] - c0, n = Math.ceil(span / CFG.wallChunk);
        for (let m = 0; m < n; m++) {
          let a = c0 + Math.round((span * m) / n), b = c0 + Math.round((span * (m + 1)) / n);
          if (k === 0 && m === 0) a -= ext0;
          if (k === cuts.length - 2 && m === n - 1) b += ext1;
          if (horiz) out.push({ x0: i0 + a - HALF, x1: i0 + b - HALF, z0: j0 + pad - HALF, z1: j0 + 1 - pad - HALF, h, c });
          else out.push({ x0: i0 + pad - HALF, x1: i0 + 1 - pad - HALF, z0: j0 + a - HALF, z1: j0 + b - HALF, h, c });
        }
      }
      return out;
    };

    const place = (count, make) => {
      let done = 0;
      for (let tries = 0; tries < count * 40 && done < count; tries++) if (make()) done++;
    };

    place(Math.round(CFG.wallStraight * area), () => {
      const horiz = R() < 0.5, len = rint(3, 9);
      const w = horiz ? len : 1, d = horiz ? 1 : len;
      const i0 = rint(1, N - 1 - w), j0 = rint(1, N - 1 - d);
      if (!rectFree(i0, j0, w, d)) return false;
      mark(i0, j0, w, d, 1);
      this.walls.push(...straight(i0, j0, len, horiz));
      return true;
    });

    // Уголок: две стены, сходящиеся в одной клетке.
    place(Math.round(CFG.wallCorners * area), () => {
      const lx = rint(3, 6), lz = rint(3, 6);
      const i0 = rint(1, N - 2 - lx), j0 = rint(1, N - 2 - lz);
      if (!rectFree(i0, j0, lx, lz)) return false;
      const east = R() < 0.5, south = R() < 0.5;          // в каком углу прямоугольника стык
      const jRow = south ? j0 + lz - 1 : j0, iCol = east ? i0 + lx - 1 : i0;
      mark(i0, jRow, lx, 1, 1);
      mark(iCol, j0, 1, lz, 1);
      this.walls.push(...straight(i0, jRow, lx, true));
      // вертикальная часть без угловой клетки, но дотянута до грани горизонтальной стены
      const jv = south ? j0 : j0 + 1;
      this.walls.push(...straight(iCol, jv, lz - 1, false, south ? 0 : pad, south ? pad : 0));
      return true;
    });

    // Тумбы и ящики во всю клетку.
    place(Math.round(CFG.wallBlocks * area), () => {
      const w = rint(1, 2), d = rint(1, 2);
      const i0 = rint(1, N - 1 - w), j0 = rint(1, N - 1 - d);
      if (!rectFree(i0, j0, w, d)) return false;
      mark(i0, j0, w, d, 1);
      const m = 0.06;
      this.walls.push({
        x0: i0 + m - HALF, x1: i0 + w - m - HALF, z0: j0 + m - HALF, z1: j0 + d - m - HALF,
        h: R() < 0.6 ? rnd(0.8, 1.25) : rnd(1.9, 2.7), block: true,
      });
      return true;
    });

    // Взрывные бочки: на свободном месте, не у самого места появления игроков и подальше друг от друга.
    const spawnDist = (i, j) => Math.min(Math.hypot(i - si, j - sj), Math.hypot(i - si2, j - sj2));
    this.barrels.length = 0;
    for (let tries = 0; tries < barrels * 80 && this.barrels.length < barrels; tries++) {
      const i = rint(2, N - 3), j = rint(2, N - 3);
      const x = i + 0.5 - HALF, z = j + 0.5 - HALF;
      if (spawnDist(i, j) < CFG.barrelKeepOff || !rectFree(i, j, 1, 1)) continue;
      if (this.barrels.some((b) => Math.hypot((b.x0 + b.x1) / 2 - x, (b.z0 + b.z1) / 2 - z) < CFG.barrelGap)) continue;
      mark(i, j, 1, 1, 1);
      const w = { x0: x - 0.3, x1: x + 0.3, z0: z - 0.3, z1: z + 0.3, h: 0.95, barrel: true };
      this.barrels.push(w);
      this.walls.push(w);
    }

    // Места факелов (горят они только в ночном раунде): в свободных клетках, не над головой у появившихся
    // игроков и не кучей. Ходить они не мешают.
    const want = Math.max(2, Math.round((N * N) / CFG.torchPer));
    for (let tries = 0; tries < want * 60 && this.torchSpots.length < want; tries++) {
      const i = rint(1, N - 2), j = rint(1, N - 2);
      const x = i + 0.5 - HALF, z = j + 0.5 - HALF;
      const gap = tries < want * 40 ? CFG.torchRadius * 1.5 : CFG.torchRadius * 0.8;
      if (this.blocked[idx(i, j)] || spawnDist(i, j) < CFG.torchRadius + 1.5) continue;
      if (this.torchSpots.some((t) => Math.hypot(t.x - x, t.z - z) < gap)) continue;
      this.torchSpots.push({ x, z });
    }

    // ограда арены
    const B = CFG.borderHeight, t = 1;
    this.walls.push(
      { x0: -HALF - t, x1: HALF + t, z0: -HALF - t, z1: -HALF, h: B, border: true },
      { x0: -HALF - t, x1: HALF + t, z0: HALF, z1: HALF + t, h: B, border: true },
      { x0: -HALF - t, x1: -HALF, z0: -HALF, z1: HALF, h: B, border: true },
      { x0: HALF, x1: HALF + t, z0: -HALF, z1: HALF, h: B, border: true },
    );

    // цвет у каждой стены свой и запоминается: после взрыва сетка собирается заново, а оттенки остаются
    this.wallSeq = 0;
    for (const w of this.walls) {
      if (w.border) w.c = [0.62, 0.6, 0.58];
      else if (w.block) w.c = [0.8 + R() * 0.12, 0.66 + R() * 0.1, 0.46 + R() * 0.08];
      if (!w.border && !w.barrel) w.hp = hp;
      w.id = ++this.wallSeq;
    }
    this._regrid();
    this._buildMesh();
    if (this.mod === 'night') this._lightTorches();
    return this;
  }

  // Оформление карты с зерном seed.
  static themeOf(seed) {
    return World.fixedTheme || CFG.themes[(seed >>> 0) % CFG.themes.length];
  }

  _buildMesh() {
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    const side = new THREE.Color(), top = new THREE.Color();
    // бочки в кладку не входят
    let at = 0;
    const cell = this.mod === 'night' ? NIGHT_CELL : Infinity;
    const parts = this.walls.filter((w) => !w.barrel).map((w) => {
      this._wallColor(w, side, top);
      const g = wallBox(w.x0, w.x1, w.z0, w.z1, w.h, side, top, cell), n = g.attributes.position.count, t = g.userData.top;
      w.vi = { from: at, to: at + n, top0: at + t.start, top1: at + t.start + t.count };
      at += n;
      return g;
    });
    this.mesh = new THREE.Mesh(merge(parts), this.stoneMat);
    this.scene.add(this.mesh);
    for (const p of parts) p.dispose();
  }

  // Цвет стены с учётом повреждений: чем меньше осталось прочности, тем темнее.
  // Верхушка чуть светлее боков, а в снежном оформлении — белая.
  _wallColor(w, side, top) {
    const k = w.border ? 1 : 0.4 + 0.6 * clamp(w.hp / CFG.wallHp, 0, 1);
    side.setRGB(w.c[0] * k, w.c[1] * k * (0.9 + 0.1 * k), w.c[2] * k * (0.8 + 0.2 * k));
    if (this.cap) top.copy(this.cap);
    else top.copy(side).multiplyScalar(1.12);
  }

  // ------------------------------------------------------------ прочность

  // Стена по её id (или undefined, если её уже снесли).
  byId(id) {
    return this.walls.find((w) => w.id === id);
  }

  // Попадание по стене w снимает n прочности. Пока стена стоит — она темнеет (возвращается null);
  // на нуле рассыпается целиком — возвращаются её обломки [{ x, z, h }], по одному на метр длины.
  damageWall(w, n = 1) {
    const i = w && !w.border && !w.barrel ? this.walls.indexOf(w) : -1;
    if (i < 0) return null;
    w.hp -= n;
    if (w.hp > 0) {
      // перекрасить вершины этой коробки прямо в общей сетке
      const col = this.mesh.geometry.attributes.color;
      const side = World._c1, top = World._c2;
      this._wallColor(w, side, top);
      const { from, to, top0, top1 } = w.vi;
      for (let v = from; v < to; v++) {
        const c = v >= top0 && v < top1 ? top : side;
        col.setXYZ(v, c.r, c.g, c.b);
      }
      col.needsUpdate = true;
      return null;
    }
    this.walls.splice(i, 1);
    const gone = [];
    const horiz = w.x1 - w.x0 >= w.z1 - w.z0;
    const len = horiz ? w.x1 - w.x0 : w.z1 - w.z0, n2 = Math.max(1, Math.round(len));
    for (let k = 0; k < n2; k++) {
      const t = (k + 0.5) / n2;
      gone.push({ x: horiz ? w.x0 + len * t : (w.x0 + w.x1) / 2, z: horiz ? (w.z0 + w.z1) / 2 : w.z0 + len * t, h: w.h });
    }
    this._regrid();
    this._buildMesh();
    return gone;
  }

  // Убрать стену-бочку (она взорвалась): клетка под ней снова свободна. Кладку пересобирать не нужно.
  removeWall(w) {
    const i = this.walls.indexOf(w);
    if (i < 0) return false;
    this.walls.splice(i, 1);
    const b = this.barrels.indexOf(w);
    if (b >= 0) this.barrels.splice(b, 1);
    this._regrid();
    return true;
  }

  // Клетки заново — по списку стен (после генерации и после взрыва).
  _regrid() {
    const N = this.size, HALF = this.half;
    this.blocked.fill(0);
    for (const w of this.walls) {
      if (w.border) continue;
      const v = w.h > CFG.flyOver ? 2 : 1;
      const i0 = Math.max(0, Math.floor(w.x0 + HALF + 1e-6)), i1 = Math.min(N - 1, Math.ceil(w.x1 + HALF - 1e-6) - 1);
      const j0 = Math.max(0, Math.floor(w.z0 + HALF + 1e-6)), j1 = Math.min(N - 1, Math.ceil(w.z1 + HALF - 1e-6) - 1);
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          if (this.blocked[j * N + i] < v) this.blocked[j * N + i] = v;
        }
      }
    }
  }

  // ---------------------------------------------------------------- взрывы

  // Взрыв в точке (x, y, z) сносит внутренние стены в радиусе r: тумбы и ящики — целиком, из длинной
  // стены вырывает кусок по клеткам, остатки по краям стоят. Ограду арены не берёт, а взрыв высоко
  // над стеной её не задевает. Возвращает снесённые куски [{ x, z, h }] (пусто — ничего не задело).
  blast(x, y, z, r) {
    const HALF = this.half;
    const gone = [], keep = [];
    for (const w of this.walls) {
      const dx = x - clamp(x, w.x0, w.x1), dz = z - clamp(z, w.z0, w.z1);
      const d2 = dx * dx + dz * dz;
      // бочку взрыв не сносит, а поджигает — это дело игры
      if (w.border || w.barrel || d2 >= r * r || y > w.h + r * 0.5) { keep.push(w); continue; }
      if (w.block) {
        gone.push({ x: (w.x0 + w.x1) / 2, z: (w.z0 + w.z1) / 2, h: w.h });
        continue;
      }
      // вдоль стены взрыв достаёт на half в обе стороны; границы выреза — по клеткам
      const horiz = w.x1 - w.x0 >= w.z1 - w.z0;
      const a0 = horiz ? w.x0 : w.z0, a1 = horiz ? w.x1 : w.z1, p = horiz ? x : z;
      const half = Math.sqrt(r * r - d2);
      let lo = Math.round(p - half + HALF) - HALF, hi = Math.round(p + half + HALF) - HALF;
      if (hi <= lo) {
        if (half < 0.3) { keep.push(w); continue; }   // едва задело
        lo = Math.floor(clamp(p, a0, a1 - 1e-3) + HALF) - HALF;
        hi = lo + 1;
      }
      // огрызок короче трети клетки не оставляем
      if (lo - a0 < 0.34) lo = a0;
      if (a1 - hi < 0.34) hi = a1;
      // остатки — новые стены со своими id (у всех игроков взрывы идут в одном порядке, и id совпадают)
      if (lo > a0) keep.push({ ...w, ...(horiz ? { x1: lo } : { z1: lo }), id: ++this.wallSeq });
      if (hi < a1) keep.push({ ...w, ...(horiz ? { x0: hi } : { z0: hi }), id: ++this.wallSeq });
      for (let c = lo; c < hi - 1e-3; c += 1) {
        const m = Math.min(c + 0.5, (c + hi) / 2);
        gone.push(horiz ? { x: m, z: (w.z0 + w.z1) / 2, h: w.h } : { x: (w.x0 + w.x1) / 2, z: m, h: w.h });
      }
    }
    if (!gone.length) return gone;
    // ограда остаётся в конце списка, как и была
    keep.sort((a, b) => (a.border ? 1 : 0) - (b.border ? 1 : 0));
    this.walls.length = 0;
    this.walls.push(...keep);
    this._regrid();
    this._buildMesh();
    return gone;
  }

  // Самая высокая стена не выше maxH в радиусе r от точки (0 — рядом таких нет): над ней поднимается летун.
  topNear(x, z, r, maxH = Infinity) {
    let top = 0;
    for (const w of this.walls) {
      if (w.h > maxH || w.h <= top) continue;
      const dx = x - clamp(x, w.x0, w.x1), dz = z - clamp(z, w.z0, w.z1);
      if (dx * dx + dz * dz < r * r) top = w.h;
    }
    return top;
  }

  // Точка внутри какой-нибудь стены (с допуском m)?
  inWall(p, m = 0) {
    for (const w of this.walls) {
      if (p.x >= w.x0 - m && p.x <= w.x1 + m && p.z >= w.z0 - m && p.z <= w.z1 + m && p.y <= w.h + m) return true;
    }
    return false;
  }

  // -------------------------------------------------------------- клетки

  // level: 1 — для ходоков (закрыта любая клетка со стеной), 2 — для летунов (только с высокой).
  cellBlocked(i, j, level = 1) {
    const N = this.size;
    return i < 0 || j < 0 || i >= N || j >= N || this.blocked[j * N + i] >= level;
  }

  blockedAt(x, z, level = 1) {
    return this.cellBlocked(Math.floor(x + this.half), Math.floor(z + this.half), level);
  }

  // Центр ближайшей к точке свободной клетки (сама точка, если она не в стене).
  nearestFree(x, z) {
    if (!this.blockedAt(x, z)) return { x, z };
    const N = this.size, HALF = this.half;
    const c = this._nearestFree(Math.floor(x + HALF), Math.floor(z + HALF));
    return c < 0 ? { x, z } : { x: (c % N) + 0.5 - HALF, z: ((c / N) | 0) + 0.5 - HALF };
  }

  // Случайная свободная клетка, подходящая под условие ok(x, z). Возвращает {x, z} или null.
  randomFree(ok = null, tries = 200) {
    const N = this.size, HALF = this.half;
    for (let t = 0; t < tries; t++) {
      const i = 1 + Math.floor(Math.random() * (N - 2)), j = 1 + Math.floor(Math.random() * (N - 2));
      if (this.blocked[j * N + i]) continue;
      const x = i + 0.5 - HALF, z = j + 0.5 - HALF;
      if (!ok || ok(x, z)) return { x, z };
    }
    return null;
  }

  // ------------------------------------------------------- лучи и отрезки

  // Доля отрезка a→b до первой стены (Infinity — стен нет). Попавшая стена — в this.hitWall.
  segmentHit(a, b) {
    const d = this._d;
    d.x = b.x - a.x; d.y = b.y - a.y; d.z = b.z - a.z;
    const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x);
    const minZ = Math.min(a.z, b.z), maxZ = Math.max(a.z, b.z);
    const minY = Math.min(a.y, b.y);
    let best = Infinity;
    this.hitWall = null;
    for (const w of this.walls) {
      if (maxX < w.x0 || minX > w.x1 || maxZ < w.z0 || minZ > w.z1 || minY > w.h) continue;
      const t = rayBox(a, d, w.x0, w.x1, 0, w.h, w.z0, w.z1);
      if (t <= 1 && t < best) { best = t; this.hitWall = w; }
    }
    return best;
  }

  // Видна ли точка b из точки a (стены разной высоты учитываются честно, в 3D).
  los(a, b) {
    return this.segmentHit(a, b) === Infinity;
  }

  // ------------------------------------------------------------ столкновения

  // Выталкивает круг радиуса r с центром p (поля x, z) из стен выше minTop.
  resolve(p, r, minTop = 0) {
    for (let it = 0; it < 2; it++) {
      for (const w of this.walls) {
        if (w.h <= minTop) continue;
        const cx = clamp(p.x, w.x0, w.x1), cz = clamp(p.z, w.z0, w.z1);
        const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          p.x = cx + (dx / d) * r;
          p.z = cz + (dz / d) * r;
        } else {
          // центр внутри коробки — выходим через ближайшую грань
          const l = p.x - w.x0, rt = w.x1 - p.x, n = p.z - w.z0, f = w.z1 - p.z;
          const m = Math.min(l, rt, n, f);
          if (m === l) p.x = w.x0 - r;
          else if (m === rt) p.x = w.x1 + r;
          else if (m === n) p.z = w.z0 - r;
          else p.z = w.z1 + r;
        }
      }
    }
    const HALF = this.half;
    p.x = clamp(p.x, -HALF + r, HALF - r);
    p.z = clamp(p.z, -HALF + r, HALF - r);
    return p;
  }

  // Можно ли пройти (level 2 — пролететь) по прямой, не задев закрытых клеток.
  walkable(x0, z0, x1, z1, level = 1) {
    const dx = x1 - x0, dz = z1 - z0;
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.25));
    for (let k = 0; k <= n; k++) {
      const x = x0 + (dx * k) / n, z = z0 + (dz * k) / n;
      if (this.blockedAt(x - AGENT, z - AGENT, level) || this.blockedAt(x + AGENT, z - AGENT, level)
        || this.blockedAt(x - AGENT, z + AGENT, level) || this.blockedAt(x + AGENT, z + AGENT, level)) return false;
    }
    return true;
  }

  // ------------------------------------------------------------ поиск пути

  // Ближайшая к (i, j) свободная клетка (сама она, если свободна). Возвращает индекс или -1.
  _nearestFree(i, j, level = 1) {
    const N = this.size;
    const idx = (a, b) => b * N + a;
    i = clamp(i, 0, N - 1); j = clamp(j, 0, N - 1);
    if (this.blocked[idx(i, j)] < level) return idx(i, j);
    for (let r = 1; r < 6; r++) {
      let best = -1, bd = Infinity;
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const a = i + di, b = j + dj;
          if (this.cellBlocked(a, b, level)) continue;
          const d = di * di + dj * dj;
          if (d < bd) { bd = d; best = idx(a, b); }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  // A* по клеткам (8 направлений, углы не срезаются) + спрямление. Возвращает [{x, z}, …] или null.
  // level 2 — путь для летуна: невысокие стены ему не помеха.
  findPath(ax, az, bx, bz, level = 1) {
    const N = this.size, HALF = this.half;
    const start = this._nearestFree(Math.floor(ax + HALF), Math.floor(az + HALF), level);
    const goal = this._nearestFree(Math.floor(bx + HALF), Math.floor(bz + HALF), level);
    if (start < 0 || goal < 0) return null;
    const g = this._g, f = this._f, from = this._from, closed = this._closed, heap = this._heap;
    g.fill(Infinity);
    closed.fill(0);
    heap.clear();
    const gi = goal % N, gj = (goal / N) | 0;
    const h = (i, j) => {
      const dx = Math.abs(i - gi), dz = Math.abs(j - gj);
      return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz);
    };
    g[start] = 0;
    f[start] = h(start % N, (start / N) | 0);
    from[start] = -1;
    heap.push(start);
    let found = false;
    while (heap.size) {
      const cur = heap.pop();
      if (cur === goal) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const ci = cur % N, cj = (cur / N) | 0;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = ci + di, nj = cj + dj;
          if (this.cellBlocked(ni, nj, level)) continue;
          if (di && dj && (this.cellBlocked(ci + di, cj, level) || this.cellBlocked(ci, cj + dj, level))) continue;
          const n = nj * N + ni;
          if (closed[n]) continue;
          const ng = g[cur] + (di && dj ? SQRT2 : 1);
          if (ng < g[n]) {
            g[n] = ng;
            f[n] = ng + h(ni, nj);
            from[n] = cur;
            heap.push(n);
          }
        }
      }
    }
    if (!found) return null;

    const cells = [];
    for (let c = goal; c !== -1; c = from[c]) cells.push({ x: (c % N) + 0.5 - HALF, z: ((c / N) | 0) + 0.5 - HALF });
    cells.reverse();
    // точная цель вместо центра клетки, если до неё можно дойти
    const last = cells[cells.length - 1];
    if (!this.blockedAt(bx, bz, level) && this.walkable(last.x, last.z, bx, bz, level)) cells.push({ x: bx, z: bz });

    // спрямление: из каждой точки идём к самой дальней, до которой есть прямой проход
    const path = [];
    let px = ax, pz = az, i = 0;
    if (!this.walkable(ax, az, cells[0].x, cells[0].z, level)) { path.push(cells[0]); px = cells[0].x; pz = cells[0].z; }
    while (i < cells.length - 1) {
      let j = cells.length - 1;
      while (j > i + 1 && !this.walkable(px, pz, cells[j].x, cells[j].z, level)) j--;
      path.push(cells[j]);
      px = cells[j].x; pz = cells[j].z;
      i = j;
    }
    if (!path.length) path.push(cells[cells.length - 1]);
    return path;
  }
}
