import * as THREE from 'three';
import { rng, canvasTex, part, merge } from '../../engine/js/util.js';
import { sky, glow } from '../../engine/js/scenery.js';
import { rayBox } from '../../engine/js/hit.js';
import { CFG } from './config.js';
import { box, clipSeg, bounds, split, verts, inside } from '../../engine/js/cut.js';
import { Body, cleave } from './ragdoll.js';
import { lin } from './people.js';

// Дорога: полоса 20 × 500 м между стенами, вход позади, выход с силовым полем впереди, укрытия — домики,
// баррикады и ящики. Стены и земля склеены в один меш.
//
// Укрытие (block) — набор выпуклых ячеек (solids — все ячейки всех укрытий; ячейка — такое же тело, как кусок
// человека, только неподвижное), склеенных друг с другом. Склейка (bond) — точки на общей грани двух ячеек.
// Домик — пустотелый: четыре стены-плиты и крыша. Меч режет так (carve): ячейка, в которой прошёл клинок,
// делится плоскостью его прохода на две; на их общей грани остаются точки склейки там, где клинок НЕ прошёл.
// Ячейки, которые после этого ни через что не держатся за стоящее на земле, выпадают — так несколькими
// надрезами из стены или ящика вырезается кусок любой (гранёной) формы. Из того, что стоит на земле, стоять
// остаётся самое тяжёлое; остальное падает.
//
// Ещё дорогу перегораживает стена (walls) — от стены до стены, выше роста: на ближней её стороне три лестницы из
// скоб, наверху площадка, а с дальнего края площадки вниз идут три троса со скользящими рукоятями (trol).
// Стену меч не берёт, заряды в ней гаснут.
//
// Дорогу в трёх местах пересекают провалы — от стены до стены (pits); над каждым — три рукохода: перекладины
// рисуются коробками каждый кадр (bars), потому что их высота зависит от роста игрока (climb.js).
//
// Отсюда же — столкновения: для ходьбы — выпуклый след каждой ячейки на высоте от колена до головы (в
// прорезанную дверь можно войти), для зарядов и взгляда — сами ячейки.

const MAX_CELLS = 140;         // ячеек в одном укрытии; дальше клинок оставляет только следы
const STEP_LO = 0.4, STEP_HI = 1.5;      // высоты, между которыми ячейка мешает пройти

const SAND = 0xc9b48a, WALL = 0x8d806a, WALL_D = 0x6e6454, HUT = 0xbcab8c, ROOF = 0x7d6f5c, DOOR = 0x2c2a2a, CRATE = 0x5c6b4a, CRATE_2 = 0x80603a, METAL = 0x4a4f58;
const HORIZON = 0xd8c6a4;

export class Road {
  constructor(scene) {
    const L = CFG.length, R = rng(7741);
    scene.background = new THREE.Color(HORIZON);
    scene.fog = new THREE.Fog(HORIZON, CFG.fogNear, CFG.fogFar);
    // порядок непрозрачного: стены и укрытия, полотно, земля, небо — заслонённые пиксели не закрашиваются дважды
    const dome = sky({ top: 0x3f7fc8, horizon: HORIZON, bottom: 0xb09a78, exp: 0.55 });
    dome.renderOrder = 10;
    scene.add(dome);
    scene.add(glow(0xfff2c8, 260, -260, 330, -820, 0.9));
    scene.add(new THREE.HemisphereLight(0xdfeaff, 0x8a7558, 2.1));
    const sun = new THREE.DirectionalLight(0xfff0d0, 2.6);
    sun.position.set(-0.45, 0.8, -0.4);
    scene.add(sun);

    // земля и полотно дороги
    const noise = (c, w, h, base, d, n) => {
      c.fillStyle = base; c.fillRect(0, 0, w, h);
      for (let i = 0; i < n; i++) {
        const v = Math.floor(R() * d);
        c.fillStyle = R() < 0.5 ? `rgba(0,0,0,${v / 255})` : `rgba(255,255,255,${v / 255})`;
        c.fillRect(R() * w, R() * h, 1 + R() * 3, 1 + R() * 3);
      }
    };
    // провалы: полосы поперёк дороги, от стены до стены
    const PIT = CFG.pit, pits = this.pits = PIT.at.map((zc) => ({ zc, z0: zc - PIT.half, z1: zc + PIT.half }));
    // стены поперёк дороги; zs…ze — спуск по тросу: u — сколько рукоять проехала по земле, v — её скорость
    const WL = CFG.wall;
    this.walls = WL.at.map((zc) => {
      const z0 = zc - WL.depth / 2, z1 = zc + WL.depth / 2, zs = z0 + 0.55;
      return { zc, z0, z1, h: WL.h, zf: z1 + WL.out, zs, ze: zs - WL.zip, trol: WL.lanes.map(() => ({ u: 0, v: 0, held: false, idle: 0 })) };
    });
    // земля — по бокам от дороги и за её концами (под полотном её нет: там провалы)
    const gz0 = -L / 2 - (L + 500) / 2, gz1 = -L / 2 + (L + 500) / 2, guv = (x, z) => [(x + 350) / 700, (z - gz0) / (gz1 - gz0)];
    const ground = new THREE.Mesh(quads([[-350, -10, gz0, gz1], [10, 350, gz0, gz1], [-10, 10, 10, gz1], [-10, 10, gz0, -L - 6]], -0.02, guv),
      new THREE.MeshLambertMaterial({ map: canvasTex(256, 256, (c, w, h) => noise(c, w, h, '#c9b48a', 26, 2600), { repeat: [90, 130] }) }));
    ground.renderOrder = 5;
    scene.add(ground);
    // полотно — кусками между провалами
    const strips = [];
    let zt = 10;
    for (const p of pits) { strips.push([-CFG.width / 2, CFG.width / 2, p.z1, zt]); zt = p.z0; }
    strips.push([-CFG.width / 2, CFG.width / 2, -L - 6, zt]);
    const slab = new THREE.Mesh(quads(strips, 0, (x, z) => [x / CFG.width + 0.5, (z + L + 6) / (L + 16)]),
      new THREE.MeshLambertMaterial({
        map: canvasTex(256, 256, (c, w, h) => {
          noise(c, w, h, '#8f8674', 22, 2200);
          c.strokeStyle = 'rgba(40,34,26,0.55)'; c.lineWidth = 3;
          c.strokeRect(1.5, 1.5, w - 3, h - 3);
          c.beginPath(); c.moveTo(w / 2, 0); c.lineTo(w / 2, h); c.stroke();
        }, { repeat: [4, (L + 16) / 5] }),
      }));
    slab.renderOrder = 4;
    scene.add(slab);

    const parts = [], specs = this.specs = [];
    const B = (x, y, z, w, h, d, color, ry = 0) => parts.push(part(new THREE.BoxGeometry(w, h, d), { x, y: y + h / 2, z, ry, color }));
    // укрытие: коробка [x, низ, z, ширина, высота, глубина, цвет], накладки на ней и номера укрытий, на которых
    // оно стоит; возвращает свой номер
    const solid = (main, decor = [], on = []) => specs.push({ cells: [{ main, decor }], on }) - 1;
    const rooms = this.rooms = [];      // нутро домиков: там враги не появляются

    // стены вдоль дороги и опоры
    for (let z = 8; z > -L - 8; z -= 8) {
      for (const s of [-1, 1]) {
        const h = 3.4 + R() * 1.2;
        B(s * 10.5, 0, z - 4, 1, h, 8, R() < 0.5 ? WALL : WALL_D);
        if (Math.round(z / 8) % 2 === 0) { B(s * 10.3, 0, z, 1.3, h + 1.1, 1.3, METAL); B(s * 10.3, h + 1.1, z, 0.5, 0.25, 0.5, 0xffd9a0); }
      }
    }
    // стенки и дно провалов: чем глубже, тем темнее; по краям — жёлтая кромка
    for (const p of pits) {
      const len = p.z1 - p.z0, D = PIT.depth;
      for (const [t0, t1, col] of [[0.03, 1.1, 0x6a6050], [1.1, 2.8, 0x3a342b], [2.8, D, 0x191612]]) {
        B(0, -t1, p.z1 + 0.3, 21.2, t1 - t0, 0.6, col); B(0, -t1, p.z0 - 0.3, 21.2, t1 - t0, 0.6, col);
        for (const sd of [-1, 1]) B(sd * 10.3, -t1, p.zc, 0.6, t1 - t0, len, col);
      }
      B(0, -D - 0.3, p.zc, 21.2, 0.3, len + 1.2, 0x0b0a08);
      for (const z of [p.z1 + 0.17, p.z0 - 0.17]) B(0, 0, z, 20, 0.012, 0.3, 0xe8c24a);
    }
    // стена: глыба с площадкой, лестницы из скоб, рамы и тросы спуска
    for (const w of this.walls) {
      const H = w.h, D = WL.depth, STEEL = 0x5b6470, RUNG = 0xd9a441;
      B(0, 0, w.zc, 20, H - 0.12, D, WALL_D);
      B(0, H - 0.12, w.zc, 20, 0.12, D + 0.16, METAL);
      for (const z of [w.z1 - 0.12, w.z0 + 0.12]) B(0, H, z, 20, 0.012, 0.24, 0xe8c24a);
      for (let x = -8.75; x < 9; x += 2.5) B(x, 0, w.z1 + 0.04, 0.5, H - 0.12, 0.1, WALL);      // рёбра на ближней стороне
      for (const lx of WL.lanes) {
        // лестница: две стойки до поручней над площадкой и скобы
        for (const sd of [-1, 1]) {
          const x = lx + sd * WL.rail;
          B(x, 0, w.zf, 0.05, H + WL.above, 0.05, STEEL);
          B(x, H + WL.top - 0.025, w.zf - WL.topLen / 2, 0.05, 0.05, WL.topLen, STEEL);
          B(x, H, w.zf - WL.topLen, 0.05, WL.top, 0.05, STEEL);
        }
        for (let y = WL.rung; y < H - 0.02; y += WL.rung) { B(lx, y - 0.018, w.zf, WL.rail * 2, 0.036, 0.036, RUNG); for (const sd of [-1, 1]) B(lx + sd * WL.rail, y - 0.018, w.zf - WL.out / 2, 0.036, 0.036, WL.out, RUNG); }
        // рамы спуска — на краю площадки и внизу — и трос между ними
        const zg = w.ze - 0.6, len = Math.hypot(w.zs - zg, H);
        for (const [z, y0] of [[w.zs, H], [zg, 0]]) {
          for (const sd of [-1, 1]) B(lx + sd * 0.75, y0, z, 0.09, WL.cable + 0.2, 0.09, STEEL);
          B(lx, y0 + WL.cable + 0.11, z, 1.6, 0.09, 0.09, STEEL);
        }
        parts.push(part(new THREE.BoxGeometry(0.025, 0.025, len), { x: lx, y: H / 2 + WL.cable, z: (w.zs + zg) / 2, rx: -Math.asin(H / len), color: 0x23262b }));
        B(lx, 0, w.ze, 1.3, 0.012, 0.9, 0xe8c24a);      // куда приезжаешь
      }
    }
    // отметки на полотне каждые 100 м: столько полос, сколько сотен метров осталось
    for (let m = 100; m < L; m += 100) {
      const left = Math.round((L - m) / 100);
      for (let i = 0; i < left; i++) B(-8.6 + i * 0.7, 0, -m, 0.4, 0.012, 2.2, 0xe8c24a);
      B(0, 0, -m, 16, 0.01, 0.16, 0xe8c24a);
    }
    // вход: глухая стена с воротами
    B(0, 0, 6.5, 22, 6, 1, WALL_D);
    B(0, 0, 5.95, 6, 4.4, 0.2, DOOR);
    B(0, 4.4, 5.9, 7, 0.5, 0.4, METAL);
    // выход: две стены и проём между ними
    for (const s of [-1, 1]) B(s * 7.25, 0, -L - 1, 6.5, 6, 1.2, WALL_D);
    B(0, 4.6, -L - 1, 8.4, 1.4, 1.4, METAL);
    for (const s of [-1, 1]) B(s * 4.1, 0, -L - 0.9, 0.5, 4.6, 1.6, METAL);

    // укрытия
    this.covers = [];
    let z = -22;
    while (z > -L + 22) {
      // у провала укрытий нет
      if (this.pitAt(z, 6.5) || this.walls.some((w) => z < w.z1 + 6.5 && z > w.ze - 6)) { z -= 4; continue; }      // и у стены, и под тросами
      const kind = R(), x = (R() * 2 - 1) * 7.3, ry = 0;
      if (kind < 0.45) {
        const w = 3 + R() * 0.8, d = 3 + R() * 0.8, h = 2.5 + R() * 0.4;
        // домик: четыре стены-плиты и крыша; дверь и окна — накладки на стенах
        const door = [x + (R() - 0.5) * 0.8, 0, z + d / 2 + 0.03, 0.95, 1.95, 0.08, DOOR], t = 0.18;
        specs.push({
          on: [],
          cells: [
            { main: [x, 0, z + d / 2 - t / 2, w, h, t, HUT], decor: [door] },
            { main: [x, 0, z - d / 2 + t / 2, w, h, t, HUT], decor: [] },
            { main: [x - w / 2 + t / 2, 0, z, t, h, d - 2 * t, HUT], decor: [[x - w / 2 - 0.03, 1.25, z, 0.08, 0.5, 0.7, DOOR]] },
            { main: [x + w / 2 - t / 2, 0, z, t, h, d - 2 * t, HUT], decor: [[x + w / 2 + 0.03, 1.25, z, 0.08, 0.5, 0.7, DOOR]] },
            { main: [x, h, z, w + 0.5, 0.2, d + 0.5, ROOF], decor: [[x + w * 0.3, h + 0.2, z - d * 0.3, 0.08, 1.3, 0.08, METAL]] },
          ],
        });
        rooms.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
      } else if (kind < 0.75) {
        const w = 2.6 + R() * 1.6;
        solid([x, 0, z, w, 1.15, 0.55, WALL], [[x, 1.15, z, w + 0.1, 0.08, 0.65, METAL]]);
      } else {
        const a = solid([x, 0, z, 1.25, 1.25, 1.25, CRATE]), b = solid([x + 1.3, 0, z + 0.1, 1.2, 1.2, 1.2, CRATE_2]);
        solid([x + 0.6, 1.25, z, 1.15, 1.15, 1.15, CRATE_2], [], [a, b]);
      }
      this.covers.push({ x, z });
      z -= 17 + R() * 9;
    }
    // скалы за стенами
    for (let i = 0; i < 46; i++) {
      const s = R() < 0.5 ? -1 : 1, w = 14 + R() * 40, h = 6 + R() * 30;
      B(s * (26 + R() * 150), 0, 40 - R() * (L + 120), w, h, 14 + R() * 40, R() < 0.5 ? 0xa8946f : 0x97835f, R() * 3);
    }
    const mesh = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);

    // силовое поле на выходе: красное, пока живы враги
    this.field = new THREE.Mesh(new THREE.PlaneGeometry(7.7, 4.6), new THREE.MeshBasicMaterial({
      color: 0xff3030, transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false, fog: false,
    }));
    this.field.position.set(0, 2.3, -L);
    this.field.renderOrder = 15;
    scene.add(this.field);
    this.open = false;
    this.hit = null;
    this.zip = [null, 0];
    this.reset();
  }

  // Все укрытия — целые, как в начале круга.
  reset() {
    for (const w of this.walls) for (const t of w.trol) { t.u = t.v = t.idle = 0; t.held = false; }
    const mk = (b) => box(b[0], b[1] + b[4] / 2, b[2], b[3], b[4], b[5], lin(b[6]));
    const solids = this.solids = [];
    const blocks = this.blocks = this.specs.map((sp) => {
      const block = { cells: [], bonds: [], up: [], y0: Infinity };      // up — укрытия, которые на нём стоят
      for (const c of sp.cells) {
        const s = new Body(mk(c.main), c.decor.map(mk));
        s.fixed = true; s.block = block; s.cuts = 0;
        refit(s);
        block.cells.push(s); solids.push(s);
        block.y0 = Math.min(block.y0, s.box.y0);
      }
      // ячейки держатся друг за друга там, где соприкасаются
      const C = block.cells;
      for (let i = 0; i < C.length; i++) for (let j = i + 1; j < C.length; j++) {
        let pts = contact(C[i], C[j]);
        if (!pts.length) pts = contact(C[j], C[i]);
        if (pts.length) block.bonds.push({ a: C[i], b: C[j], pts });
      }
      return block;
    });
    this.specs.forEach((sp, i) => { for (const j of sp.on) blocks[j].up.push(blocks[i]); });
  }

  // Провал, над которым лежит z (pad — запас за его краями), или null.
  pitAt(z, pad = 0) {
    const pits = this.pits;
    for (let i = 0; i < pits.length; i++) if (z > pits[i].z0 - pad && z < pits[i].z1 + pad) return pits[i];
    return null;
  }

  // Стена, в чьей толще лежит z (pad — запас за её сторонами), или null.
  wallAt(z, pad = 0) {
    const walls = this.walls;
    for (let i = 0; i < walls.length; i++) if (z > walls[i].z0 - pad && z < walls[i].z1 + pad) return walls[i];
    return null;
  }

  // Высота пола под игроком: площадка стены или дорога.
  floorAt(z) {
    const w = this.wallAt(z, 0.2);
    return w ? w.h : 0;
  }

  // Рука в точке (x, y, z) у скобы, стойки или поручня лестницы на стене? Возвращает стену или null.
  rungAt(x, y, z) {
    const W = CFG.wall, r = CFG.pit.grab;
    for (const w of this.walls) {
      if (z > w.zf + r || z < w.zf - W.topLen - r || y > w.h + W.above + r) continue;
      for (const lx of W.lanes) {
        const dx = Math.abs(x - lx), dz = z - w.zf;
        if (dx > W.rail + r) continue;
        if (Math.hypot(dx - W.rail, dz) < r) return w;                                              // стойка
        if (dz < r && Math.hypot(dx - W.rail, y - w.h - W.top) < r) return w;                        // поручень
        const k = Math.round(y / W.rung);
        if (k >= 1 && k * W.rung < w.h - 0.02 && Math.hypot(dz, y - k * W.rung) < r) return w;      // скоба
      }
    }
    return null;
  }

  // Где сейчас рукоять троса li стены w (её середина): в out [x, y, z]. barY — высота хвата над ногами.
  handle(w, li, barY, out) {
    const W = CFG.wall, u = w.trol[li].u;
    out[0] = W.lanes[li]; out[1] = w.h * (1 - u / (W.zip + 0.6)) + barY; out[2] = w.zs - u;
    return out;
  }

  // Рукоять троса у руки в точке (x, y, z)? Пишет в this.zip [стена, номер троса] и возвращает true.
  handleAt(x, y, z, barY) {
    const W = CFG.wall, r = CFG.pit.grab + 0.03;
    for (const w of this.walls) {
      if (z > w.zs + 1 || z < w.ze - 1) continue;
      for (let li = 0; li < W.lanes.length; li++) {
        this.handle(w, li, barY, _h);
        const dx = Math.max(0, Math.abs(x - _h[0]) - W.grip);
        if (Math.hypot(dx, y - _h[1], z - _h[2]) < r) { this.zip[0] = w; this.zip[1] = li; return true; }
      }
    }
    return false;
  }

  // Рука в точке (x, y, z) у перекладины или продольной жерди рукохода (те — на высоте barY)?
  holdAt(x, y, z, barY) {
    const P = CFG.pit, r = P.grab, dy = y - barY;
    if (Math.abs(dy) > r) return false;
    for (const p of this.pits) {
      const za = p.z0 - P.over, zb = p.z1 + P.over;
      if (z < za - r || z > zb + r) continue;
      for (const lx of P.lanes) {
        const dx = Math.abs(x - lx);
        if (dx > P.rail + r) continue;
        if (Math.hypot(dx - P.rail, dy) < r) return true;
        const zr = za + Math.round((z - za) / P.rung) * P.rung;
        if (dx <= P.rail && Math.hypot(z - zr, dy) < r) return true;
      }
    }
    return false;
  }

  // Рукоходы над провалами вокруг z — коробками: стойки по краям, две жерди, перекладины на высоте barY.
  bars(lit, z, barY) {
    const P = CFG.pit;
    for (const p of this.pits) {
      if (p.z0 > z + 45 || p.z1 < z - 150) continue;
      const za = p.z0 - P.over, zb = p.z1 + P.over, n = Math.round((zb - za) / P.rung);
      for (const lx of P.lanes) {
        for (const sd of [-1, 1]) {
          const x = lx + sd * P.rail;
          lit.box(ID, x, barY, (za + zb) / 2, 0.05, 0.05, zb - za + 0.06, METAL);
          lit.box(ID, x, barY / 2, za, 0.08, barY, 0.08, METAL);
          lit.box(ID, x, barY / 2, zb, 0.08, barY, 0.08, METAL);
        }
        for (let k = 0; k <= n; k++) lit.box(ID, lx, barY, za + k * P.rung, P.rail * 2, 0.036, 0.036, 0xd9a441);
      }
    }
  }

  // Рукояти тросов вокруг z: каретка на тросе, ремень и сама рукоять на высоте хвата.
  handles(lit, z, barY) {
    const W = CFG.wall;
    for (const w of this.walls) {
      if (w.ze > z + 45 || w.z1 < z - 150) continue;
      for (let li = 0; li < W.lanes.length; li++) {
        this.handle(w, li, barY, _h);
        const top = _h[1] - barY + W.cable;
        lit.box(ID, _h[0], top, _h[2], 0.07, 0.1, 0.2, 0x2a2d33);
        lit.box(ID, _h[0], (top + _h[1]) / 2, _h[2], 0.03, top - _h[1], 0.012, 0x2a2d33);
        lit.box(ID, _h[0], _h[1], _h[2], W.grip * 2, 0.034, 0.034, w.trol[li].held ? 0xffd070 : 0xe07a2a);
      }
    }
  }

  // Точка в нутре домика?
  inRoom(x, z) {
    for (const r of this.rooms) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return true;
    return false;
  }

  // Ячейки, чьи габариты по z ближе range к z, — в out.
  near(z, range, out) {
    out.length = 0;
    for (const s of this.solids) if (s.box.z0 < z + range && s.box.z1 > z - range) out.push(s);
    return out;
  }

  // Клинок прошёл в ячейке cell по плоскости n·p = d; cov(x, y, z, tol) — прошёл ли он через эту точку
  // плоскости. Ячейка делится надвое, склейка половин — там, где клинок не прошёл; а где плоскость легла на
  // прежний разрез (его дорезают), прорезанное пропадает из прежней склейки. Возвращает группы ячеек, которые
  // после этого ни за что не держатся и падают: [{ cells, grounded }]; пустой список — что-то прорезано, но
  // всё держится; null — резать нечего.
  carve(cell, nx, ny, nz, d, cap, now, cov) {
    const block = cell.block;
    if (!block) return null;
    const bonds = block.bonds;
    // прежние склейки ячейки: прорезанные заново точки пропадают
    let changed = false;
    for (let i = bonds.length - 1; i >= 0; i--) {
      const b = bonds[i];
      if (b.a !== cell && b.b !== cell) continue;
      const p = b.pts;
      let o = 0;
      for (let k = 0; k < p.length; k += 3) {
        if (Math.abs(nx * p[k] + ny * p[k + 1] + nz * p[k + 2] - d) < 0.03 && cov(p[k], p[k + 1], p[k + 2], 0.02)) continue;
        p[o++] = p[k]; p[o++] = p[k + 1]; p[o++] = p[k + 2];
      }
      if (o === p.length) continue;
      changed = true;
      p.length = o;
      if (!o) bonds.splice(i, 1);
    }
    const res = block.cells.length < MAX_CELLS ? split(cell.main, nx, ny, nz, d, cap, now) : null;
    // общая грань половин: что на ней прорезано, а что держит; царапина по краю ячейку не делит
    const pts = [];
    if (res && sample(res[0].f[res[0].f.length - 1].p, nx, ny, nz, cov, pts) >= (pts.length ? 2 : 1)) {
      const other = cleave(cell, nx, ny, nz, d, cap, now);
      if (other) {
        changed = true;
        other.fixed = true; other.block = block;
        cell.cuts++; other.cuts = cell.cuts;
        refit(cell); refit(other);
        block.cells.push(other); this.solids.push(other);
        // прежние склейки ячейки достаются той половине, на чьей стороне их точки
        for (let i = bonds.length - 1; i >= 0; i--) {
          const b = bonds[i];
          if (b.a !== cell && b.b !== cell) continue;
          const front = [], back = [], p = b.pts;
          for (let k = 0; k < p.length; k += 3) (nx * p[k] + ny * p[k + 1] + nz * p[k + 2] - d >= 0 ? front : back).push(p[k], p[k + 1], p[k + 2]);
          const peer = b.a === cell ? b.b : b.a;
          bonds.splice(i, 1);
          if (front.length) bonds.push({ a: cell, b: peer, pts: front });
          if (back.length) bonds.push({ a: other, b: peer, pts: back });
        }
        if (pts.length) bonds.push({ a: cell, b: other, pts });
      }
    }
    return changed ? this.settle(block) : null;
  }

  // Что в укрытии больше ни за что не держится — группами, которые падают. Держится то, что склейками связано
  // со стоящим на земле (на опоре); если таких частей несколько, стоять остаётся самая тяжёлая.
  settle(block) {
    const cells = block.cells, bonds = block.bonds, comp = new Map(), groups = [];
    for (const c of cells) {
      if (comp.has(c)) continue;
      const g = { cells: [c], welds: [], mass: 0, grounded: false };
      comp.set(c, g);
      for (let i = 0; i < g.cells.length; i++) {
        const q = g.cells[i];
        g.mass += q.mass;
        if (q.box.y0 <= block.y0 + 0.02) g.grounded = true;
        for (const b of bonds) {
          const o = b.a === q ? b.b : b.b === q ? b.a : null;
          if (o && !comp.has(o)) { comp.set(o, g); g.cells.push(o); }
        }
      }
      groups.push(g);
    }
    if (groups.length < 2) return [];
    let keep = null;
    for (const g of groups) if (g.grounded && (!keep || g.mass > keep.mass)) keep = g;
    const loose = groups.filter((g) => g !== keep);
    for (const g of loose) for (const c of g.cells) this.drop(c);
    block.cells = keep ? keep.cells : [];
    block.bonds = bonds.filter((b) => b.a.fixed && b.b.fixed);
    // то, что на укрытии стояло и осталось без опоры
    const up = block.up;
    block.up = [];
    for (const u of up) {
      let held = false;
      for (const c of block.cells) {
        if (c.box.h < u.y0 - 0.03) continue;
        for (const q of u.cells) if (q.box.x0 < c.box.x1 && q.box.x1 > c.box.x0 && q.box.z0 < c.box.z1 && q.box.z1 > c.box.z0) held = true;
      }
      if (held) block.up.push(u); else this.release(u, loose);
    }
    return loose;
  }

  drop(cell) {
    const i = this.solids.indexOf(cell);
    if (i >= 0) this.solids.splice(i, 1);
    cell.fixed = false; cell.block = null;
  }

  // Укрытие целиком становится падающей группой.
  release(block, out) {
    if (!block.cells.length) return;
    out.push({ cells: block.cells, grounded: false });
    for (const c of block.cells) this.drop(c);
    block.cells = []; block.bonds = [];
    for (const u of block.up) this.release(u, out);
    block.up = [];
  }

  // Укрытия вокруг z — в пачку кусков (с дырами — в свою), следы на ближних — в пачку следов.
  draw(pieces, holed, marks, now, z) {
    for (const s of this.solids) {
      const b = s.box;
      if (b.z0 > z + 40 || b.z1 < z - 135) continue;
      (s.holes && holed.room ? holed : pieces).put(s, now);
      if (s.marks && b.z0 < z + 30 && b.z1 > z - 45) marks.put(s, now);
    }
  }

  // Поле на выходе: open — враги перебиты, можно идти.
  setExit(open, now = 0) {
    this.open = open;
    const m = this.field.material;
    m.color.setHex(open ? 0x40ff80 : 0xff3030);
    m.opacity = (open ? 0.22 : 0.36) + 0.06 * Math.sin(now * 5);
  }

  // Выталкивает круг радиуса r из укрытий и держит его на дороге. Пишет в out [x, z]; возвращает true, если
  // круг во что-то упирался.
  collide(x, z, r, out) {
    let hit = false;
    const solids = this.solids;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < solids.length; i++) {
        const s = solids[i], b = s.box, f = s.foot;
        if (!f || z < b.z0 - r || z > b.z1 + r || x < b.x0 - r || x > b.x1 + r) continue;
        // след ячейки — выпуклый многоугольник против часовой стрелки: ближайшая точка его границы
        const n = f.length;
        let inside = true, best = -Infinity, bnx = 0, bnz = 0, cd = Infinity, cx = 0, cz = 0;
        for (let k = 0; k < n; k += 2) {
          const ax = f[k], az = f[k + 1], ex = f[(k + 2) % n] - ax, ez = f[(k + 3) % n] - az, l = Math.hypot(ex, ez) || 1;
          const ox = ez / l, oz = -ex / l, dist = (x - ax) * ox + (z - az) * oz;      // наружу от ребра
          if (dist > 0) inside = false;
          if (dist > best) { best = dist; bnx = ox; bnz = oz; }
          let t = ((x - ax) * ex + (z - az) * ez) / (l * l);
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const qx = ax + ex * t, qz = az + ez * t, dd = (x - qx) * (x - qx) + (z - qz) * (z - qz);
          if (dd < cd) { cd = dd; cx = qx; cz = qz; }
        }
        if (inside) { x += bnx * (r - best); z += bnz * (r - best); hit = true; continue; }
        if (cd >= r * r) continue;
        hit = true;
        const dl = Math.sqrt(cd);
        if (dl > 1e-6) { x = cx + ((x - cx) / dl) * r; z = cz + ((z - cz) / dl) * r; } else { x += bnx * r; z += bnz * r; }
      }
    }
    const wx = CFG.wallX - r + 0.3;
    if (x < -wx) { x = -wx; hit = true; } else if (x > wx) { x = wx; hit = true; }
    if (z > 5.2) { z = 5.2; hit = true; }
    out[0] = x; out[1] = z;
    return hit;
  }

  // Отрезок a→b и укрытия: доля отрезка до первой стенки или Infinity. a и b — объекты с x, y, z. В this.hit —
  // ячейка, в которую отрезок упёрся.
  blocked(a, b) {
    _d.x = b.x - a.x; _d.y = b.y - a.y; _d.z = b.z - a.z;
    let best = Infinity;
    const zl = Math.min(a.z, b.z), zh = Math.max(a.z, b.z), solids = this.solids;
    this.hit = null;
    for (let i = 0; i < solids.length; i++) {
      const s = solids[i], c = s.box;
      if (c.z1 < zl || c.z0 > zh) continue;
      let t = rayBox(a, _d, c.x0, c.x1, c.y0, c.h, c.z0, c.z1);
      if (t > 1 || t >= best) continue;
      // разрезанное — уже не коробка: по самой ячейке
      if (s.cuts) {
        if (!clipSeg(s.main, a.x, a.y, a.z, b.x, b.y, b.z, _o)) continue;
        t = _o[0];
        if (t >= best) continue;
      }
      best = t; this.hit = s;
    }
    // стена поперёк дороги: сплошная
    for (const w of this.walls) {
      if (w.z1 < zl || w.z0 > zh) continue;
      const t = rayBox(a, _d, -11, 11, 0, w.h, w.z0, w.z1);
      if (t <= 1 && t < best) { best = t; this.hit = null; }
    }
    return best;
  }
}

const ID = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const _h = [0, 0, 0];

// Горизонтальные прямоугольники [x0, x1, z0, z1] на высоте y одной геометрией; uv(x, z) — координаты текстуры.
function quads(list, y, uv) {
  const pos = [], nrm = [], uvs = [];
  for (const [x0, x1, z0, z1] of list) {
    for (const [x, z] of [[x0, z1], [x1, z1], [x1, z0], [x0, z1], [x1, z0], [x0, z0]]) {
      pos.push(x, y, z); nrm.push(0, 1, 0);
      const t = uv(x, z);
      uvs.push(t[0], t[1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

// Габариты ячейки и её след для ходьбы — по тому, что от неё осталось. След — выпуклая оболочка (в плане) той
// части ячейки, что между коленом и макушкой; его нет, если там ничего нет.
function refit(s) {
  const b = bounds(s.main), o = s.box || (s.box = {});
  o.x0 = b.min[0]; o.x1 = b.max[0]; o.y0 = b.min[1]; o.h = b.max[1]; o.z0 = b.min[2]; o.z1 = b.max[2];
  s.foot = null;
  if (o.h <= STEP_LO || o.y0 >= STEP_HI) return;
  let poly = s.main;
  if (o.y0 < STEP_LO) { const r = split(poly, 0, 1, 0, STEP_LO, null, 0, 1e-4); if (r) poly = r[0]; }
  if (o.h > STEP_HI) { const r = split(poly, 0, -1, 0, -STEP_HI, null, 0, 1e-4); if (r) poly = r[0]; }
  const v = verts(poly), pts = [];
  for (let i = 0; i < v.length; i += 3) pts.push([v[i], v[i + 2]]);
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o2, p, q) => (p[0] - o2[0]) * (q[1] - o2[1]) - (p[1] - o2[1]) * (q[0] - o2[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 1e-12) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 1e-12) up.pop(); up.push(p); }
  lo.pop(); up.pop();
  const hull = lo.concat(up);
  if (hull.length < 3) return;
  // оболочка обходится по часовой, если смотреть сверху при z «вниз»; collide ждёт, что наружу — (ez, −ex)
  let area = 0;
  for (let i = 0; i < hull.length; i++) { const p = hull[i], q = hull[(i + 1) % hull.length]; area += p[0] * q[1] - q[0] * p[1]; }
  if (area < 0) hull.reverse();
  s.foot = [];
  for (const p of hull) s.foot.push(p[0], p[1]);
}

// Где ячейка a касается ячейки b: точки на гранях a, лежащие на b. (Грани исходных ячеек — прямоугольники.)
function contact(a, b) {
  const pts = [];
  for (const f of a.main.f) {
    const p = f.p;
    if (p.length !== 12) continue;
    const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2], vx = p[9] - p[0], vy = p[10] - p[1], vz = p[11] - p[2];
    const nu = Math.max(1, Math.ceil(Math.hypot(ux, uy, uz) / 0.08)), nv = Math.max(1, Math.ceil(Math.hypot(vx, vy, vz) / 0.08));
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const s = (i + 0.5) / nu, t = (j + 0.5) / nv, x = p[0] + ux * s + vx * t, y = p[1] + uy * s + vy * t, z = p[2] + uz * s + vz * t;
      if (inside(b.main, x, y, z, 0.004)) pts.push(x, y, z);
    }
  }
  return pts;
}

// Точки на общей грани половин (sec — её вершины по кругу, n — нормаль плоскости), через которые клинок НЕ
// прошёл, — в pts. Возвращает, через сколько точек он прошёл.
function sample(sec, nx, ny, nz, cov, pts) {
  const k = sec.length / 3;
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < sec.length; i += 3) { cx += sec[i] / k; cy += sec[i + 1] / k; cz += sec[i + 2] / k; }
  let ux, uy, uz;
  if (Math.abs(nx) < 0.8) { ux = 0; uy = -nz; uz = ny; } else { ux = nz; uy = 0; uz = -nx; }
  const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
  const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
  const P = [];
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, area = 0;
  for (let i = 0; i < sec.length; i += 3) {
    const x = sec[i] - cx, y = sec[i + 1] - cy, z = sec[i + 2] - cz, u = x * ux + y * uy + z * uz, v = x * vx + y * vy + z * vz;
    P.push(u, v);
    if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
  }
  for (let i = 0; i < P.length; i += 2) { const j = (i + 2) % P.length; area += P[i] * P[j + 1] - P[j] * P[i + 1]; }
  const sg = area < 0 ? -1 : 1, step = Math.min(0.1, Math.max(0.025, Math.sqrt(Math.abs(area) / 2 / 400)));
  let cut = 0;
  const put = (u, v) => {
    const x = cx + ux * u + vx * v, y = cy + uy * u + vy * v, z = cz + uz * u + vz * v;
    if (cov(x, y, z, 0.02)) cut++; else pts.push(x, y, z);
  };
  put(0, 0);
  for (let u = u0 + step / 2; u < u1; u += step) for (let v = v0 + step / 2; v < v1; v += step) {
    let inside_ = true;
    for (let i = 0; i < P.length && inside_; i += 2) { const j = (i + 2) % P.length; inside_ = sg * ((P[j] - P[i]) * (v - P[i + 1]) - (P[j + 1] - P[i + 1]) * (u - P[i])) >= 0; }
    if (inside_) put(u, v);
  }
  return cut;
}

const _o = [0, 0];
const _d = { x: 0, y: 0, z: 0 };
