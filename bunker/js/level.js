import * as THREE from 'three';
import { CFG, KEY_COLORS } from './config.js';
import { SOLID, DOOR } from './gen.js';
import { THEMES, exitSign } from './textures.js';
import { rayBox, segCylinderY } from '../../engine/js/hit.js';
import { disposeTree, clamp } from '../../engine/js/util.js';
import { rgbOf } from '../../engine/js/batch.js';

// Этаж в мире: геометрия по карте генератора, двери, столкновения, лучи и поле путей.
//
// Клетка (cx, cy) карты занимает в мире x от cx·CS до (cx+1)·CS и z от cy·CS до (cy+1)·CS.
// Вся неподвижная геометрия — пять сеток (стены коридоров, стены комнат, пол, потолок и «плоская» без
// текстуры: дверные рамы, лампы, ящики, колонны), все на MeshBasicMaterial: свет ламп запечён в цвета вершин.
// Свет считается по клеткам: от каждой лампы он растекается заливкой по открытым клеткам (сквозь стены не
// проходит) и гаснет с расстоянием; цвет вершины — среднее по клеткам вокруг неё, а чем больше среди них
// стен, тем темнее (углы получаются затенёнными сами собой).
// Двери рисуются в общей пачке коробок (draw), бочки — отдельным InstancedMesh.

const CS = CFG.cell, WH = CFG.wallH, DH = CFG.doorH;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const AO = [0.5, 0.56, 0.7, 0.84, 1];   // по числу открытых клеток вокруг вершины
const AMBIENT = 0.1;
const BARREL_R = 0.3, BARREL_H = 0.95;

class Geo {
  constructor(uv) {
    this.p = [];
    this.c = [];
    this.u = uv ? [] : null;
    this.i = [];
    this.n = 0;
  }

  // Четырёхугольник a-b-c-d (по кругу), видимый со стороны нормали n. cols и uvs — по одному на вершину.
  quad(a, b, c, d, n, cols, uvs) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const flip = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0;
    const k = this.n;
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    for (const col of cols) this.c.push(col[0], col[1], col[2]);
    if (this.u) for (const uv of uvs) this.u.push(uv[0], uv[1]);
    if (flip) this.i.push(k, k + 2, k + 1, k, k + 3, k + 2);
    else this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
    this.n += 4;
  }

  // Коробка с центром (cx, cz), половинами hx, hz, от y0 до y1, повёрнутая на rot вокруг вертикали.
  // rgb — цвет, light — свет [r, g, b]; грани затенены по направлению.
  box(cx, cz, hx, hz, y0, y1, rot, rgb, light) {
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const P = (sx, y, sz) => [cx + sx * hx * cos + sz * hz * sin, y, cz - sx * hx * sin + sz * hz * cos];
    const col = (k) => {
      const c = [rgb[0] * light[0] * k, rgb[1] * light[1] * k, rgb[2] * light[2] * k];
      return [c, c, c, c];
    };
    const N = (x, z) => [x * cos + z * sin, 0, -x * sin + z * cos];
    this.quad(P(-1, y1, -1), P(-1, y1, 1), P(1, y1, 1), P(1, y1, -1), [0, 1, 0], col(1));
    if (y0 > 0.01) this.quad(P(-1, y0, -1), P(-1, y0, 1), P(1, y0, 1), P(1, y0, -1), [0, -1, 0], col(0.45));
    this.quad(P(-1, y0, 1), P(1, y0, 1), P(1, y1, 1), P(-1, y1, 1), N(0, 1), col(0.8));
    this.quad(P(-1, y0, -1), P(1, y0, -1), P(1, y1, -1), P(-1, y1, -1), N(0, -1), col(0.74));
    this.quad(P(1, y0, -1), P(1, y0, 1), P(1, y1, 1), P(1, y1, -1), N(1, 0), col(0.64));
    this.quad(P(-1, y0, -1), P(-1, y0, 1), P(-1, y1, 1), P(-1, y1, -1), N(-1, 0), col(0.58));
  }

  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.u) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i);
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;   // сетка на весь этаж: игрок всегда внутри неё
    m.matrixAutoUpdate = false;
    return m;
  }
}

function push(p, r, x0, x1, z0, z1) {
  const qx = p.x < x0 ? x0 : p.x > x1 ? x1 : p.x, qz = p.z < z0 ? z0 : p.z > z1 ? z1 : p.z;
  const dx = p.x - qx, dz = p.z - qz, d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return;
  if (d2 > 1e-10) {
    const d = Math.sqrt(d2), k = (r - d) / d;
    p.x += dx * k;
    p.z += dz * k;
    return;
  }
  // центр внутри: наружу через ближайшую грань
  const l = p.x - x0, rt = x1 - p.x, t = p.z - z0, b = z1 - p.z, m = Math.min(l, rt, t, b);
  if (m === l) p.x = x0 - r;
  else if (m === rt) p.x = x1 + r;
  else if (m === t) p.z = z0 - r;
  else p.z = z1 + r;
}

const _b = { x: 0, y: 0, z: 0 };
const IDENT = new THREE.Matrix4().elements;
const _mat = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

export class Level {
  constructor(scene) {
    this.scene = scene;
    this.group = null;
    this.map = null;
    this.themeI = -1;
    this.tex = null;
    this.w = this.h = 0;
    this.cells = null;
    this.doors = [];
    this.doorAt = new Map();
    this.boxes = [];
    this.barrels = [];
    this.dist = null;
    this.flowCell = -1;
    this.seen = null;
    this.mapDirty = false;
    this.lum = null;
    this.hit = { kind: null, nx: 0, ny: 0, nz: 0, barrel: null, door: null };
    this.onBarrel = null;   // (barrel) — бочка взорвалась

    // бочки: красные, с тёмными обручами; до 40 на этаж
    const bg = new THREE.CylinderGeometry(BARREL_R, BARREL_R, BARREL_H, 10).translate(0, BARREL_H / 2, 0);
    const col = new Float32Array(bg.attributes.position.count * 3), red = rgbOf(0xa02a1c), dark = rgbOf(0x3a1410);
    for (let i = 0; i < col.length / 3; i++) {
      const y = bg.attributes.position.getY(i), band = Math.abs(y - BARREL_H * 0.3) < 0.04 || Math.abs(y - BARREL_H * 0.7) < 0.04 || y > BARREL_H - 0.01;
      col.set(band ? dark : red, i * 3);
    }
    bg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.barrelMesh = new THREE.InstancedMesh(bg, new THREE.MeshLambertMaterial({ vertexColors: true }), 40);
    this.barrelMesh.frustumCulled = false;
    this.barrelMesh.count = 0;
    scene.add(this.barrelMesh);
  }

  at(cx, cy) {
    return cx < 0 || cy < 0 || cx >= this.w || cy >= this.h ? SOLID : this.cells[cy * this.w + cx];
  }

  build(map) {
    if (this.group) {
      this.scene.remove(this.group);
      disposeTree(this.group);
    }
    const ti = (map.floor - 1) % THEMES.length;
    if (ti !== this.themeI) {
      if (this.tex) for (const t of Object.values(this.tex)) t.dispose();
      this.tex = THEMES[ti].build();
      for (const t of Object.values(this.tex)) t.userData.keep = true;
      this.themeI = ti;
    }
    this.theme = THEMES[ti];
    this.map = map;
    const W = this.w = map.w, H = this.h = map.h, cells = this.cells = map.cells;
    const featOf = new Map(map.feats.map((f) => [f.id, f]));
    this.featOf = featOf;
    this.seen = new Uint8Array(W * H);
    this.mapDirty = true;
    this.curFeat = -2;
    this.dist = new Int16Array(W * H).fill(-1);
    this.flowCell = -1;
    this.queue = new Int32Array(W * H);

    // ---- свет по клеткам
    const light = new Float32Array(W * H * 3);
    for (let i = 0; i < W * H; i++) if (cells[i] !== SOLID) light[i * 3] = light[i * 3 + 1] = light[i * 3 + 2] = AMBIENT;
    const stamp = new Int32Array(W * H), steps = new Int16Array(W * H), q = this.queue;
    map.lamps.forEach((lamp, li) => {
      const lx = Math.floor(lamp.x), ly = Math.floor(lamp.y);
      let head = 0, tail = 0;
      q[tail++] = ly * W + lx;
      stamp[ly * W + lx] = li + 1;
      steps[ly * W + lx] = 0;
      while (head < tail) {
        const c = q[head++], x = c % W, y = (c / W) | 0, st = steps[c];
        // расстояние — среднее между прямым и по пути: за угол свет заходит, но слабее
        const d = (Math.hypot(x - lx, y - ly) + st) / 2;
        const k = lamp.power / (1 + (d / 1.9) ** 2);
        light[c * 3] += lamp.color[0] * k;
        light[c * 3 + 1] += lamp.color[1] * k;
        light[c * 3 + 2] += lamp.color[2] * k;
        if (st >= 8) continue;
        for (const [dx, dy] of DIRS) {
          const n = (y + dy) * W + x + dx;
          if (cells[n] === SOLID || stamp[n] === li + 1) continue;
          stamp[n] = li + 1;
          steps[n] = st + (cells[n] === DOOR ? 3 : 1);   // дверь обычно закрыта: за неё света проходит мало
          q[tail++] = n;
        }
      }
    });
    this.lum = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) this.lum[i] = Math.min(1, light[i * 3] * 0.3 + light[i * 3 + 1] * 0.5 + light[i * 3 + 2] * 0.2);
    this.light = light;

    // свет в вершинах сетки: среднее по открытым клеткам вокруг
    const CW = W + 1;
    const cl = new Float32Array(CW * (H + 1) * 3);
    for (let j = 0; j <= H; j++) {
      for (let i = 0; i <= W; i++) {
        let r = 0, g = 0, b = 0, n = 0;
        for (let dj = -1; dj <= 0; dj++) {
          for (let di = -1; di <= 0; di++) {
            const x = i + di, y = j + dj;
            if (x < 0 || y < 0 || x >= W || y >= H || cells[y * W + x] === SOLID) continue;
            const c = (y * W + x) * 3;
            r += light[c]; g += light[c + 1]; b += light[c + 2];
            n++;
          }
        }
        if (!n) continue;
        const k = AO[n] / n, o = (j * CW + i) * 3;
        cl[o] = r * k; cl[o + 1] = g * k; cl[o + 2] = b * k;
      }
    }
    const L = (i, j, k) => {
      const o = (j * CW + i) * 3;
      return [cl[o] * k, cl[o + 1] * k, cl[o + 2] * k];
    };
    const cellLight = (x, y, min = 0) => {
      const o = (y * W + x) * 3;
      return [Math.max(min, light[o]), Math.max(min, light[o + 1]), Math.max(min, light[o + 2])];
    };

    // ---- стены, пол, потолок
    const wallA = new Geo(true), wallB = new Geo(true), floor = new Geo(true), ceil = new Geo(true), flat = new Geo(false);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const c = cells[y * W + x];
        if (c === SOLID) continue;
        const x0 = x * CS, x1 = x0 + CS, z0 = y * CS, z1 = z0 + CS;
        const uv = [[x, y], [x, y + 1], [x + 1, y + 1], [x + 1, y]];
        floor.quad([x0, 0, z0], [x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [0, 1, 0], [L(x, y, 1), L(x, y + 1, 1), L(x + 1, y + 1, 1), L(x + 1, y, 1)], uv);
        ceil.quad([x0, WH, z0], [x0, WH, z1], [x1, WH, z1], [x1, WH, z0], [0, -1, 0], [L(x, y, 0.7), L(x, y + 1, 0.7), L(x + 1, y + 1, 0.7), L(x + 1, y, 0.7)], uv);
        const f = featOf.get(map.feat[y * W + x]);
        const wall = f && f.kind === 'room' ? wallB : wallA;
        for (const [dx, dy] of DIRS) {
          if (this.at(x + dx, y + dy) !== SOLID) continue;
          // грань между клеткой и стеной: два угла сетки (i0, j0) и (i1, j1)
          let i0, j0, i1, j1;
          if (dx) { i0 = i1 = dx > 0 ? x + 1 : x; j0 = y; j1 = y + 1; } else { j0 = j1 = dy > 0 ? y + 1 : y; i0 = x; i1 = x + 1; }
          const sh = dx ? 0.8 : 1;
          const a = [i0 * CS, 0, j0 * CS], b = [i1 * CS, 0, j1 * CS], u0 = dx ? j0 : i0, u1 = dx ? j1 : i1;
          wall.quad(a, b, [b[0], WH, b[2]], [a[0], WH, a[2]], [-dx, 0, -dy],
            [L(i0, j0, 0.78 * sh), L(i1, j1, 0.78 * sh), L(i1, j1, sh), L(i0, j0, sh)],
            [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]);
        }
      }
    }

    // ---- двери: рама из двух стоек и притолоки
    this.boxes = new Array(W * H);
    const addBox = (ci, b) => (this.boxes[ci] || (this.boxes[ci] = [])).push(b);
    this.doors = [];
    this.doorAt = new Map();
    const group = this.group = new THREE.Group();
    for (const d of map.doors) {
      const wx = (d.x + 0.5) * CS, wz = (d.y + 0.5) * CS, ci = d.y * W + d.x;
      const door = {
        x: d.x, y: d.y, ax: d.ax, key: d.key, exit: d.exit, wx, wz, ci,
        open: 0, hold: 0, unlocked: !d.key, said: -10,
      };
      this.doors.push(door);
      this.doorAt.set(ci, door);
      const bright = d.key || d.exit;
      const rgb = rgbOf(d.key ? KEY_COLORS[d.key] : d.exit ? 0x30d060 : 0x4c535c);
      const lt = bright ? [0.9, 0.9, 0.9] : cellLight(d.x, d.y, 0.3);
      const T = 0.25, J = 0.2;   // половина толщины рамы вдоль прохода и ширина стойки
      for (const s of [-1, 1]) {
        const off = s * (CS / 2 - J / 2);
        const cx = d.ax ? wx + off : wx, cz = d.ax ? wz : wz + off;
        const hx = d.ax ? J / 2 : T, hz = d.ax ? T : J / 2;
        flat.box(cx, cz, hx, hz, 0, DH, 0, rgb, lt);
        addBox(ci, { x0: cx - hx, x1: cx + hx, z0: cz - hz, z1: cz + hz, y0: 0, y1: DH });
      }
      const hx = d.ax ? CS / 2 : T, hz = d.ax ? T : CS / 2;
      flat.box(wx, wz, hx, hz, DH, WH, 0, rgb, lt);
      addBox(ci, { x0: wx - hx, x1: wx + hx, z0: wz - hz, z1: wz + hz, y0: DH, y1: WH, high: true });
      if (d.exit) {
        // табличка над дверью — со стороны комнаты
        const nx = d.x - map.exit.x, nz = d.y - map.exit.y;
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.38), new THREE.MeshBasicMaterial({ map: exitSign(), toneMapped: false, fog: false }));
        sign.position.set(wx + nx * (T + 0.012), DH + 0.35, wz + nz * (T + 0.012));
        sign.rotation.y = Math.atan2(nx, nz);
        group.add(sign);
      }
    }

    // ---- лампы и обстановка
    for (const lamp of map.lamps) {
      const k = 1.15;
      flat.box(lamp.x * CS, lamp.y * CS, 0.34, 0.34, WH - 0.05, WH, 0, [1, 1, 1], [lamp.color[0] * k, lamp.color[1] * k, lamp.color[2] * k]);
      flat.box(lamp.x * CS, lamp.y * CS, 0.4, 0.4, WH - 0.02, WH, 0, rgbOf(0x202428), [1, 1, 1]);
    }
    this.barrels = [];
    for (const p of map.props) {
      const x = p.x * CS, z = p.y * CS, cx = Math.floor(p.x), cy = Math.floor(p.y), ci = cy * W + cx;
      const lt = cellLight(cx, cy, 0.16);
      if (p.type === 'crate') {
        const h = p.s * CS, wood = rgbOf(0x8a6236), dark = rgbOf(0x4a321a);
        flat.box(x, z, h, h, 0, h * 2, p.rot, wood, lt);
        // обвязка: две тёмные полосы чуть шире ящика
        flat.box(x, z, h * 1.02, h * 1.02, h * 0.3, h * 0.42, p.rot, dark, lt);
        flat.box(x, z, h * 1.02, h * 1.02, h * 1.58, h * 1.7, p.rot, dark, lt);
        let top = h * 2;
        if (p.h > 1) {
          flat.box(x + h * 0.1, z - h * 0.08, h * 0.78, h * 0.78, top, top + h * 1.56, p.rot + 0.5, wood, lt);
          top += h * 1.56;
        }
        const e = h * (1 + Math.abs(p.rot) * 0.6);
        addBox(ci, { x0: x - e, x1: x + e, z0: z - e, z1: z + e, y0: 0, y1: top });
      } else if (p.type === 'pillar') {
        const h = p.s * CS;
        flat.box(x, z, h, h, 0, WH, 0, rgbOf(0x7c7c78), lt);
        flat.box(x, z, h * 1.25, h * 1.25, 0, 0.18, 0, rgbOf(0x5a5a56), lt);
        flat.box(x, z, h * 1.25, h * 1.25, WH - 0.18, WH, 0, rgbOf(0x5a5a56), lt);
        addBox(ci, { x0: x - h, x1: x + h, z0: z - h, z1: z + h, y0: 0, y1: WH, high: true });
      } else if (p.type === 'barrel' && this.barrels.length < 40) {
        this.barrels.push({ x, z, alive: true, i: this.barrels.length });
      }
    }
    this.barrelMesh.count = this.barrels.length;
    for (const b of this.barrels) this.barrelMesh.setMatrixAt(b.i, _mat.compose(_v.set(b.x, 0, b.z), _q.identity(), _s.set(1, 1, 1)));
    this.barrelMesh.instanceMatrix.needsUpdate = true;
    this.barrelMesh.visible = this.barrels.length > 0;

    const mat = (map) => new THREE.MeshBasicMaterial({ map, vertexColors: true });
    group.add(wallA.mesh(mat(this.tex.wallA)), wallB.mesh(mat(this.tex.wallB)), floor.mesh(mat(this.tex.floor)), ceil.mesh(mat(this.tex.ceil)));
    group.add(flat.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));
    for (const m of group.children) m.updateMatrix();
    this.scene.add(group);
  }

  // ------------------------------------------------------------------ столкновения

  // Круг радиуса r с центром p (поля x, z) выталкивается из стен, закрытых дверей, обстановки и бочек.
  // low: true — невысокая обстановка (ящики) не мешает: так проверяется голова игрока, когда он наклонился.
  resolve(p, r) {
    const W = this.w;
    for (let it = 0; it < 2; it++) {
      const cx = Math.floor(p.x / CS), cy = Math.floor(p.z / CS);
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (let i = cx - 1; i <= cx + 1; i++) {
          const c = this.at(i, j);
          if (c === SOLID) {
            push(p, r, i * CS, i * CS + CS, j * CS, j * CS + CS);
            continue;
          }
          const ci = j * W + i;
          if (c === DOOR) {
            const d = this.doorAt.get(ci);
            if (d.open < 0.7) {
              if (d.ax) push(p, r, i * CS, i * CS + CS, d.wz - 0.1, d.wz + 0.1);
              else push(p, r, d.wx - 0.1, d.wx + 0.1, j * CS, j * CS + CS);
            }
          }
          const list = this.boxes[ci];
          if (list) for (const b of list) if (b.y0 < 1) push(p, r, b.x0, b.x1, b.z0, b.z1);
        }
      }
      for (const b of this.barrels) {
        if (!b.alive) continue;
        const dx = p.x - b.x, dz = p.z - b.z, d2 = dx * dx + dz * dz, rr = r + BARREL_R;
        if (d2 >= rr * rr || d2 < 1e-8) continue;
        const d = Math.sqrt(d2), k = (rr - d) / d;
        p.x += dx * k;
        p.z += dz * k;
      }
    }
  }

  // Луч (o, единичный d) до первого препятствия не дальше max: стены, пол, потолок, закрытые двери, обстановка,
  // бочки. Возвращает расстояние; что задето — в this.hit (kind: wall | floor | ceil | door | prop | barrel | null).
  ray(o, d, max = 200) {
    const hit = this.hit, W = this.w;
    hit.kind = null;
    hit.barrel = null;
    hit.nx = hit.ny = hit.nz = 0;
    let cx = Math.floor(o.x / CS), cy = Math.floor(o.z / CS);
    if (this.at(cx, cy) === SOLID || o.y < 0 || o.y > WH) {
      hit.kind = 'wall';
      return 0;
    }
    let best = max;
    if (d.y < -1e-6) {
      const t = -o.y / d.y;
      if (t < best) { best = t; hit.kind = 'floor'; hit.ny = 1; }
    } else if (d.y > 1e-6) {
      const t = (WH - o.y) / d.y;
      if (t < best) { best = t; hit.kind = 'ceil'; hit.ny = -1; }
    }
    const sx = d.x > 0 ? 1 : -1, sz = d.z > 0 ? 1 : -1;
    const tdx = d.x ? CS / Math.abs(d.x) : Infinity, tdz = d.z ? CS / Math.abs(d.z) : Infinity;
    let tx = d.x > 0 ? ((cx + 1) * CS - o.x) / d.x : d.x < 0 ? (cx * CS - o.x) / d.x : Infinity;
    let tz = d.z > 0 ? ((cy + 1) * CS - o.z) / d.z : d.z < 0 ? (cy * CS - o.z) / d.z : Infinity;
    for (let n = 0; n < 160; n++) {
      const ci = cy * W + cx;
      if (this.cells[ci] === DOOR) {
        const dr = this.doorAt.get(ci);
        if (dr.open < 1) {
          const y0 = dr.open * DH;
          const t = dr.ax ? rayBox(o, d, cx * CS, cx * CS + CS, y0, DH, dr.wz - 0.08, dr.wz + 0.08)
            : rayBox(o, d, dr.wx - 0.08, dr.wx + 0.08, y0, DH, cy * CS, cy * CS + CS);
          if (t < best) { best = t; hit.kind = 'door'; hit.door = dr; hit.ny = 0; }
        }
      }
      const list = this.boxes[ci];
      if (list) {
        for (const b of list) {
          const t = rayBox(o, d, b.x0, b.x1, b.y0, b.y1, b.z0, b.z1);
          if (t < best) { best = t; hit.kind = 'prop'; hit.ny = 0; }
        }
      }
      let t, ax;
      if (tx < tz) { t = tx; tx += tdx; cx += sx; ax = 0; } else { t = tz; tz += tdz; cy += sz; ax = 1; }
      if (t >= best) break;
      if (this.at(cx, cy) === SOLID) {
        best = t;
        hit.kind = 'wall';
        hit.ny = 0;
        hit.nx = ax ? 0 : -sx;
        hit.nz = ax ? -sz : 0;
        break;
      }
    }
    // бочки
    _b.x = o.x + d.x * best; _b.y = o.y + d.y * best; _b.z = o.z + d.z * best;
    for (const b of this.barrels) {
      if (!b.alive) continue;
      const f = segCylinderY(o, _b, b.x, b.z, 0, BARREL_H, BARREL_R);
      if (f <= 1 && f * best < best) {
        best *= f;
        hit.kind = 'barrel';
        hit.barrel = b;
        hit.nx = hit.ny = hit.nz = 0;
        _b.x = o.x + d.x * best; _b.y = o.y + d.y * best; _b.z = o.z + d.z * best;
      }
    }
    return best;
  }

  // Видно ли из (x0, z0) точку (x1, z1): мешают стены, закрытые двери и высокая обстановка (колонны).
  los(x0, z0, x1, z1) {
    const W = this.w;
    let cx = Math.floor(x0 / CS), cy = Math.floor(z0 / CS);
    const ex = Math.floor(x1 / CS), ey = Math.floor(z1 / CS);
    const dx = x1 - x0, dz = z1 - z0;
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx ? CS / Math.abs(dx) : Infinity, tdz = dz ? CS / Math.abs(dz) : Infinity;
    let tx = dx > 0 ? ((cx + 1) * CS - x0) / dx : dx < 0 ? (cx * CS - x0) / dx : Infinity;
    let tz = dz > 0 ? ((cy + 1) * CS - z0) / dz : dz < 0 ? (cy * CS - z0) / dz : Infinity;
    for (let n = 0; n < 160; n++) {
      const c = this.at(cx, cy);
      if (c === SOLID) return false;
      if (c === DOOR && this.doorAt.get(cy * W + cx).open < 0.6 && n > 0 && !(cx === ex && cy === ey)) return false;
      if (cx === ex && cy === ey) return true;
      if (tx < tz) { tx += tdx; cx += sx; } else { tz += tdz; cy += sz; }
    }
    return false;
  }

  // ------------------------------------------------------------------ пути

  // Поле путей: число клеток пути от каждой клетки до игрока. Запертые на ключ двери непроходимы.
  flow(px, pz, force = false) {
    const W = this.w, H = this.h, cells = this.cells;
    const sx = Math.floor(px / CS), sy = Math.floor(pz / CS), start = sy * W + sx;
    if (!force && start === this.flowCell) return;
    if (this.at(sx, sy) === SOLID) return;
    this.flowCell = start;
    const dist = this.dist, q = this.queue;
    dist.fill(-1);
    let head = 0, tail = 0;
    dist[start] = 0;
    q[tail++] = start;
    while (head < tail) {
      const c = q[head++], x = c % W, y = (c / W) | 0, nd = dist[c] + 1;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (dist[n] >= 0 || cells[n] === SOLID) continue;
        if (cells[n] === DOOR && !this.doorAt.get(n).unlocked) continue;
        dist[n] = nd;
        q[tail++] = n;
      }
    }
  }

  // Число клеток пути от точки до игрока (−1 — пути нет).
  pathLen(x, z) {
    const cx = Math.floor(x / CS), cy = Math.floor(z / CS);
    return this.at(cx, cy) === SOLID ? -1 : this.dist[cy * this.w + cx];
  }

  // Куда шагнуть из (x, z), чтобы приблизиться к игроку: середина соседней клетки с меньшим расстоянием.
  // Возвращает false, если пути нет.
  step(x, z, out) {
    const W = this.w, cx = Math.floor(x / CS), cy = Math.floor(z / CS);
    let best = this.at(cx, cy) === SOLID ? -1 : this.dist[cy * W + cx], bx = cx, by = cy;
    if (best < 0) return false;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (this.at(nx, ny) === SOLID) continue;
      const d = this.dist[ny * W + nx];
      if (d >= 0 && d < best) { best = d; bx = nx; by = ny; }
    }
    out.x = (bx + 0.5) * CS;
    out.z = (by + 0.5) * CS;
    return true;
  }

  // ------------------------------------------------------------------ двери

  // ctx: x, z — игрок; keys — Set его ключей; npcs — враги (x, z, alive, hunting); now — время;
  // event(type, door) — 'open' | 'close' | 'unlock' | 'locked'.
  update(dt, ctx) {
    const R2 = CFG.doorRange * CFG.doorRange;
    for (const d of this.doors) {
      const dx = ctx.x - d.wx, dz = ctx.z - d.wz, pd2 = dx * dx + dz * dz;
      let want = false, inside = pd2 < 1.3;
      if (pd2 < R2) {
        if (!d.unlocked) {
          if (ctx.keys.has(d.key)) {
            d.unlocked = true;
            this.flowCell = -1;
            ctx.event('unlock', d);
          } else if (ctx.now - d.said > 4) {
            d.said = ctx.now;
            ctx.event('locked', d);
          }
        }
        want = d.unlocked;
      }
      if (d.unlocked && (!want || !inside)) {
        for (const n of ctx.npcs) {
          if (!n.alive) continue;
          const nx = n.x - d.wx, nz = n.z - d.wz, nd2 = nx * nx + nz * nz;
          if (nd2 > 4) continue;
          if (nd2 < 1.3) inside = true;
          if (n.hunting && !d.exit) want = true;
        }
      }
      if (want) d.hold = CFG.doorHold;
      else if (inside && d.open > 0) d.hold = Math.max(d.hold, 0.3);   // в проёме кто-то стоит — не закрываться
      else d.hold -= dt;
      const prev = d.open;
      d.open = clamp(d.open + (d.hold > 0 ? dt : -dt) * CFG.doorSpeed, 0, 1);
      if (prev === 0 && d.open > 0) ctx.event('open', d);
      else if (prev === 1 && d.open < 1) ctx.event('close', d);
    }
  }

  // Полотна дверей — в общие пачки коробок.
  draw(lit, glow) {
    for (const d of this.doors) {
      if (d.open >= 1) continue;
      const y = DH / 2 + d.open * (DH - 0.03), w = CS - 0.4, k = 0.45 + this.lum[d.ci] * 0.7;
      const sx = d.ax ? w : 0.12, sz = d.ax ? 0.12 : w;
      lit.box(IDENT, d.wx, y, d.wz, sx, DH, sz, 0x59626e, k);
      lit.box(IDENT, d.wx, y - 0.75, d.wz, d.ax ? w : 0.14, 0.5, d.ax ? 0.14 : w, 0x3a4048, k);
      const e = d.ax ? 0.16 : w * 0.8, f = d.ax ? w * 0.8 : 0.16;
      if (d.key) glow.box(IDENT, d.wx, y + 0.2, d.wz, f, 0.16, e, KEY_COLORS[d.key], d.unlocked ? 0.5 : 1);
      else if (d.exit) glow.box(IDENT, d.wx, y + 0.2, d.wz, f, 0.16, e, 0x30ff70);
      else lit.box(IDENT, d.wx, y + 0.2, d.wz, f, 0.1, e, 0xc9a23a, k);
    }
  }

  // ------------------------------------------------------------------ бочки

  // Бочка взорвалась: убрать её с этажа. Сам взрыв — дело игры (onBarrel).
  popBarrel(b) {
    if (!b.alive) return;
    b.alive = false;
    this.barrelMesh.setMatrixAt(b.i, _mat.makeScale(0, 0, 0));
    this.barrelMesh.instanceMatrix.needsUpdate = true;
    this.onBarrel?.(b);
  }

  // ------------------------------------------------------------------ карта

  // Игрок в точке (x, z): часть этажа, где он оказался, появляется на карте (вместе с дверями из неё).
  // Возвращает номер части (комнаты, коридора) или −1.
  enter(x, z) {
    const W = this.w, cx = Math.floor(x / CS), cy = Math.floor(z / CS);
    if (this.at(cx, cy) === SOLID) return this.curFeat;
    const ci = cy * W + cx;
    if (this.cells[ci] === DOOR) {
      if (!this.seen[ci]) { this.seen[ci] = 1; this.mapDirty = true; }
      return this.curFeat;
    }
    const id = this.map.feat[ci];
    if (id === this.curFeat) return id;
    this.curFeat = id;
    const f = this.featOf.get(id);
    if (f && !f.seen) {
      f.seen = true;
      this.mapDirty = true;
      for (const [fx, fy] of f.cells) {
        this.seen[fy * W + fx] = 1;
        for (const [dx, dy] of DIRS) if (this.at(fx + dx, fy + dy) === DOOR) this.seen[(fy + dy) * W + fx + dx] = 1;
      }
    }
    return id;
  }

  // Яркость света в точке (0..1) — враги и вещи в тёмной комнате темнее.
  lumAt(x, z) {
    const cx = Math.floor(x / CS), cy = Math.floor(z / CS);
    return cx < 0 || cy < 0 || cx >= this.w || cy >= this.h ? 0 : this.lum[cy * this.w + cx];
  }
}

export { BARREL_H, BARREL_R };
