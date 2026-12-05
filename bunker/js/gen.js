import { MOBS, KEY_ORDER, floorScale } from './config.js';

// Генератор этажа. Чистая логика без three.js: карта клеток, комнаты и коридоры, двери, ключи, расстановка
// врагов, вещей и обстановки. Проверяется отдельно (node), см. check() в конце.
//
// Этаж растёт как дерево: к уже вырытой комнате или коридору пристраивается новая часть — только в сплошную
// породу и с запасом в клетку вокруг, так что случайных проходов не возникает. Между комнатой и чем угодно
// стоит дверь, коридор в коридор переходит без двери. Дальняя от старта комната получает дверь выхода и
// кабину лифта за ней.
//
// Замки. Все двери на пути от старта к выходу — мосты дерева, поэтому любая из них делит этаж на «до» и
// «после». Запертые двери выбираются на этом пути, по порядку: красная, синяя, жёлтая. Зона — это число
// запертых дверей между частью этажа и стартом; ключ от j-й двери лежит в зоне j, то есть за дверью
// предыдущего ключа. Лишние проходы (петли) добавляются только внутри одной зоны и порядок не ломают.
// В конце прохождение проигрывается заливкой (check): каждый следующий ключ должен стать доступен только
// после предыдущего, а лифт — после последнего.

export const SOLID = 0, FLOOR = 1, DOOR = 2;

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];   // север (−y), восток, юг, запад

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Этаж floor (с 1) по зерну seed. diff — уровень сложности из DIFFS.
export function generate(seed, floor = 1, diff = { mobs: 1, loot: 1 }) {
  for (let i = 0; i < 60; i++) {
    const map = attempt(rng(seed + i * 7919), floor, diff);
    if (map && check(map) === null) {
      map.seed = seed;
      map.floor = floor;
      return map;
    }
  }
  throw new Error('level generation failed');
}

function attempt(R, floor, diff) {
  const fs = floorScale(floor);
  const W = fs.size, H = fs.size;
  const cells = new Uint8Array(W * H);
  const feat = new Int16Array(W * H).fill(-1);
  const feats = [], doors = [];
  const ri = (n) => Math.floor(R() * n);
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : cells[y * W + x]);
  const solid = (x, y) => at(x, y) === SOLID;

  // прямоугольник (с краями) целиком в породе и не у самой границы карты
  const free = (x0, y0, x1, y1) => {
    if (x0 < 1 || y0 < 1 || x1 > W - 2 || y1 > H - 2) return false;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (cells[y * W + x] !== SOLID) return false;
    return true;
  };

  const add = (kind, x, y, w, h, parent) => {
    const f = { id: feats.length, kind, x, y, w, h, parent: parent ? parent.id : -1, via: -1, link: null, kids: [], cells: [], zone: 0, dead: false };
    for (let j = y; j < y + h; j++) {
      for (let i = x; i < x + w; i++) {
        cells[j * W + i] = FLOOR;
        feat[j * W + i] = f.id;
        f.cells.push([i, j]);
      }
    }
    feats.push(f);
    parent?.kids.push(f.id);
    return f;
  };

  // соединение части f с родителем через клетку (cx, cy): дверь или открытый проход
  const connect = (f, parent, cx, cy, dir, door) => {
    if (door) {
      cells[cy * W + cx] = DOOR;
      f.via = doors.length;
      doors.push({ x: cx, y: cy, ax: dir & 1 ? 0 : 1, a: parent.id, b: f.id, key: null, exit: false });
    } else {
      cells[cy * W + cx] = FLOOR;
      feat[cy * W + cx] = f.id;
      f.cells.push([cx, cy]);
      f.link = [cx, cy];
    }
  };

  // Клетка стены на стороне side части f и проверка, что по бокам от неё порода (дверь не должна
  // оказаться вплотную к другой двери или углу).
  const spot = (f, side) => {
    const [dx, dy] = DIRS[side];
    const cx = dx ? (dx > 0 ? f.x + f.w : f.x - 1) : f.x + ri(f.w);
    const cy = dy ? (dy > 0 ? f.y + f.h : f.y - 1) : f.y + ri(f.h);
    if (!solid(cx, cy) || !solid(cx + dy, cy + dx) || !solid(cx - dy, cy - dx)) return null;
    return { cx, cy, dx, dy };
  };

  const start = add('room', 3 + ri(W - 9), 3 + ri(H - 9), 3, 3, null);
  let rooms = 1;
  for (let tries = 0; rooms < fs.rooms && tries < 6000; tries++) {
    // чаще растём от недавних частей: этаж получается вытянутым, с длинным главным путём
    const f = R() < 0.6 ? feats[Math.max(0, feats.length - 1 - ri(5))] : feats[ri(feats.length)];
    const side = ri(4);
    const s = spot(f, side);
    if (!s) continue;
    const { cx, cy, dx, dy } = s;
    const room = f.kind === 'room' ? R() < 0.3 : R() < 0.72;
    if (room) {
      let w = 2 + ri(4), h = 2 + ri(4);
      if (w * h <= 4 && R() < 0.6) { w++; h++; }
      const rx = dx ? (dx > 0 ? cx + 1 : cx - w) : cx - ri(w);
      const ry = dy ? (dy > 0 ? cy + 1 : cy - h) : cy - ri(h);
      if (!free(rx - 1, ry - 1, rx + w, ry + h)) continue;
      connect(add('room', rx, ry, w, h, f), f, cx, cy, side, true);
      rooms++;
    } else {
      const len = 2 + ri(6);
      const rx = dx ? (dx > 0 ? cx + 1 : cx - len) : cx;
      const ry = dy ? (dy > 0 ? cy + 1 : cy - len) : cy;
      const w = dx ? len : 1, h = dy ? len : 1;
      if (!free(rx - 1, ry - 1, rx + w, ry + h)) continue;
      connect(add('hall', rx, ry, w, h, f), f, cx, cy, side, f.kind === 'room');
    }
  }

  // коридоры-тупики убираются (пока не останется ни одного)
  for (let again = true; again;) {
    again = false;
    for (const f of feats) {
      if (f.dead || f.kind !== 'hall' || f.kids.length) continue;
      for (const [x, y] of f.cells) {
        cells[y * W + x] = SOLID;
        feat[y * W + x] = -1;
      }
      if (f.via >= 0) {
        const d = doors[f.via];
        cells[d.y * W + d.x] = SOLID;
        d.dead = true;
      }
      const p = feats[f.parent];
      p.kids.splice(p.kids.indexOf(f.id), 1);
      f.dead = true;
      again = true;
    }
  }
  if (feats.filter((f) => !f.dead && f.kind === 'room').length < Math.min(7, fs.rooms)) return null;

  // расстояние в клетках пути от старта (двери проходимы)
  const sx = start.x + 1, sy = start.y + 1;
  const dist = flood(cells, W, H, sx, sy, () => true);

  // выход: кабина лифта за дверью в стене одной из дальних комнат
  const far = feats.filter((f) => !f.dead && f.kind === 'room' && f !== start)
    .sort((a, b) => dist[b.cells[0][1] * W + b.cells[0][0]] - dist[a.cells[0][1] * W + a.cells[0][0]]);
  let exit = null;
  for (const f of far.slice(0, Math.max(3, far.length >> 1))) {
    for (let k = 0; k < 24 && !exit; k++) {
      const side = ri(4), s = spot(f, side);
      if (!s) continue;
      const ex = s.cx + s.dx, ey = s.cy + s.dy;
      if (!free(ex - 1, ey - 1, ex + 1, ey + 1)) continue;
      exit = add('exit', ex, ey, 1, 1, f);
      connect(exit, f, s.cx, s.cy, side, true);
      doors[exit.via].exit = true;
    }
    if (exit) break;
  }
  if (!exit) return null;

  // двери главного пути, от старта к выходу
  const path = [], main = new Set();
  for (let f = exit; f; f = feats[f.parent]) {
    main.add(f.id);
    if (f.via >= 0) path.unshift(f.via);
  }
  const want = Math.min(fs.keys, path.length);
  const locked = [];
  for (let j = 1; j <= want; j++) {
    let i = Math.round((j * path.length) / want) - 1;
    if (j < want && i > 0 && R() < 0.5) i--;
    if (!locked.includes(path[i])) locked.push(path[i]);
  }
  locked.forEach((d, j) => { doors[d].key = KEY_ORDER[j]; });

  // зоны: родители созданы раньше детей, так что хватает одного прохода
  for (const f of feats) {
    if (f.dead || f.parent < 0) continue;
    f.zone = feats[f.parent].zone + (f.via >= 0 && doors[f.via].key ? 1 : 0);
  }

  // петли: лишние проходы между частями одной зоны, разделёнными одной клеткой стены
  const loops = [];
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      if (cells[y * W + x] !== SOLID) continue;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const a = feat[(y - dy) * W + x - dx], b = feat[(y + dy) * W + x + dx];
        if (a < 0 || b < 0 || a === b) continue;
        const fa = feats[a], fb = feats[b];
        if (fa.zone !== fb.zone || fa.kind === 'exit' || fb.kind === 'exit') continue;
        if (!solid(x + dy, y + dx) || !solid(x - dy, y - dx)) continue;
        // короткая петля ничего не даёт: нужна та, что срезает хотя бы восемь клеток пути
        if (Math.abs(dist[(y - dy) * W + x - dx] - dist[(y + dy) * W + x + dx]) < 8) continue;
        loops.push({ x, y, ax: dx ? 0 : 1, a, b });
      }
    }
  }
  for (let n = Math.min(4, 1 + Math.floor(floor / 2)); n > 0 && loops.length; n--) {
    const l = loops.splice(ri(loops.length), 1)[0];
    if (cells[l.y * W + l.x] !== SOLID) continue;
    // рядом с другой дверью вторую не ставим
    let near = false;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (at(l.x + i, l.y + j) === DOOR) near = true;
    if (near) continue;
    if (feats[l.a].kind === 'room' || feats[l.b].kind === 'room') {
      cells[l.y * W + l.x] = DOOR;
      doors.push({ x: l.x, y: l.y, ax: l.ax, a: l.a, b: l.b, key: null, exit: false });
    } else {
      cells[l.y * W + l.x] = FLOOR;
      feat[l.y * W + l.x] = l.a;
      feats[l.a].cells.push([l.x, l.y]);
    }
  }

  const live = feats.filter((f) => !f.dead);
  const liveDoors = doors.filter((d) => !d.dead);
  const dOf = (f) => dist[f.cells[0][1] * W + f.cells[0][0]];
  const doorNear = (x, y) => DIRS.some(([dx, dy]) => at(x + dx, y + dy) === DOOR);

  // ---- ключи: в своей зоне, подальше от старта, лучше в стороне от главного пути и не у своей двери
  const keys = [];
  const used = new Set();   // клетки, занятые ключом, обстановкой или вещью покрупнее
  const keyRooms = new Set();
  locked.forEach((d, j) => {
    let best = null, top = -Infinity;
    for (const f of live) {
      if (f.zone !== j || f.kind === 'exit') continue;
      // у самой двери, которую ключ отпирает, ему не место: за ним надо сходить
      const atDoor = doors[d].a === f.id || doors[d].b === f.id;
      const score = dOf(f) + (f.kind === 'room' ? 30 : 0) + (main.has(f.id) ? 0 : 14) + (f.kids.length ? 0 : 8) - (f === start ? 60 : 0) - (atDoor ? 45 : 0) + R() * 6;
      if (score > top) { top = score; best = f; }
    }
    const [x, y] = best.cells[ri(best.cells.length)];
    keys.push({ color: KEY_ORDER[j], x, y });
    used.add(y * W + x);
    keyRooms.add(best.id);
  });

  // ---- обстановка: ящики у стен, бочки, колонны; лампы
  const props = [], lamps = [];
  const cellPos = (x, y, jx = 0, jy = 0) => ({ x: x + 0.5 + jx, y: y + 0.5 + jy });
  for (const f of live) {
    const mood = R();
    // цвет света комнаты: чаще тёплый белый, иногда холодный, красный аварийный, зелёный; изредка темно
    const color = mood < 0.62 ? [1, 0.93, 0.8] : mood < 0.76 ? [0.78, 0.9, 1] : mood < 0.86 ? [1, 0.35, 0.25] : mood < 0.93 ? [0.5, 1, 0.6] : null;
    const power = f.kind === 'exit' ? 1 : 0.75 + R() * 0.45;
    f.light = f.kind === 'exit' ? [0.5, 1, 0.6] : color;
    if (f.light) {
      if (f.kind === 'hall') {
        const n = f.cells.length, step = 3;
        for (let i = 1 + ri(2); i < n; i += step) lamps.push({ ...cellPos(...f.cells[i]), color: f.light, power: power * 0.85 });
        if (n < 2) lamps.push({ ...cellPos(...f.cells[0]), color: f.light, power: power * 0.85 });
      } else {
        const nx = Math.ceil(f.w / 3), ny = Math.ceil(f.h / 3);
        for (let j = 0; j < ny; j++) {
          for (let i = 0; i < nx; i++) {
            lamps.push({ ...cellPos(f.x + Math.floor(((i + 0.5) * f.w) / nx), f.y + Math.floor(((j + 0.5) * f.h) / ny)), color: f.light, power });
          }
        }
      }
    }
    if (f.kind !== 'room' || f === start) continue;
    const area = f.w * f.h;
    if (f.w >= 4 && f.h >= 4 && R() < 0.4) {
      // четыре колонны по углам зала
      for (const [i, j] of [[1, 1], [f.w - 2, 1], [1, f.h - 2], [f.w - 2, f.h - 2]]) {
        const x = f.x + i, y = f.y + j;
        if (used.has(y * W + x)) continue;
        used.add(y * W + x);
        props.push({ type: 'pillar', ...cellPos(x, y), s: 0.16 });
      }
    }
    if (f.w >= 3 || f.h >= 3) {
      for (let n = Math.floor((area / 5) * R() + 0.5); n > 0; n--) {
        const [x, y] = f.cells[ri(f.cells.length)];
        if (used.has(y * W + x) || doorNear(x, y)) continue;
        // ящик прижат к стене, если она рядом; посреди зала — стоит по центру клетки
        let jx = 0, jy = 0;
        const s = 0.17 + R() * 0.08;   // половина стороны в клетках: ящик от 0.7 до 1 м
        if (at(x - 1, y) === SOLID) jx = -(0.47 - s); else if (at(x + 1, y) === SOLID) jx = 0.47 - s;
        if (at(x, y - 1) === SOLID) jy = -(0.47 - s); else if (at(x, y + 1) === SOLID) jy = 0.47 - s;
        if (!jx && !jy && R() < 0.5) continue;
        used.add(y * W + x);
        props.push({ type: 'crate', ...cellPos(x, y, jx, jy), s, h: R() < 0.25 ? 2 : 1, rot: (R() - 0.5) * 0.24 });
      }
    }
    if (area >= 6 && R() < 0.32) {
      for (let n = 1 + ri(2); n > 0; n--) {
        const [x, y] = f.cells[ri(f.cells.length)];
        if (used.has(y * W + x) || doorNear(x, y)) continue;
        used.add(y * W + x);
        props.push({ type: 'barrel', ...cellPos(x, y, (R() - 0.5) * 0.5, (R() - 0.5) * 0.5) });
      }
    }
  }

  // ---- враги
  const mobs = [];
  const kinds = Object.entries(MOBS).filter(([, m]) => m.from <= floor)
    .map(([id, m]) => ({ id, w: Math.max(0.5, m.w + m.wUp * (floor - m.from)) }));
  const total = kinds.reduce((s, k) => s + k.w, 0);
  const pick = () => {
    let r = R() * total;
    for (const k of kinds) if ((r -= k.w) <= 0) return k.id;
    return kinds[0].id;
  };
  const place = (f, type) => {
    for (let k = 0; k < 8; k++) {
      const [x, y] = f.cells[ri(f.cells.length)];
      if (used.has(y * W + x)) continue;
      mobs.push({ type, x: x + 0.3 + R() * 0.4, y: y + 0.3 + R() * 0.4, yaw: R() * Math.PI * 2, feat: f.id });
      return;
    }
  };
  for (const f of live) {
    if (f === start || f.kind === 'exit') continue;
    const area = f.cells.length, d = dOf(f);
    let n = area * (f.kind === 'room' ? 0.2 : 0.13) * fs.density * diff.mobs;
    if (d < 7) n *= 0.5;                                      // у самого старта — поспокойнее
    if (keyRooms.has(f.id) || f.kids.includes(exit.id)) n += 1.5;   // ключ и выход охраняют
    n = Math.min(Math.floor(n + R()), Math.ceil(area * 0.7));
    while (n > 0 && mobs.length < 90) {
      const type = pick();
      const pack = type === 'dog' ? Math.min(n, 1 + ri(3)) : 1;   // собаки ходят стаей
      for (let i = 0; i < pack; i++) place(f, type);
      n -= pack;
    }
  }

  // ---- вещи
  const items = [];
  const drop = (f, type, extra) => {
    for (let k = 0; k < 10; k++) {
      const [x, y] = f.cells[ri(f.cells.length)];
      if (used.has(y * W + x)) continue;
      items.push({ type, x: x + 0.2 + R() * 0.6, y: y + 0.2 + R() * 0.6, ...extra });
      return true;
    }
    return false;
  };
  const guns = [['rifle', 1, 5], ['shotgun', 1, 5], ['mg', 2, 3], ['launcher', 3, 2.5], ['plasma', 4, 2.5], ['rail', 5, 2]].filter((g) => g[1] <= floor);
  const gun = () => {
    let r = R() * guns.reduce((s, g) => s + g[2], 0);
    for (const g of guns) if ((r -= g[2]) <= 0) return g[0];
    return guns[0][0];
  };
  const L = diff.loot;
  const lootRooms = live.filter((f) => f.kind === 'room');
  for (const f of lootRooms) {
    const leaf = !f.kids.length && f !== start;      // тупиковая комната — награда за то, что заглянул
    const k = (leaf ? 1.8 : 1) * L * Math.min(1.6, 0.6 + f.cells.length / 12);
    if (f === start) {
      if (R() < 0.6) drop(f, 'ammo');
      continue;
    }
    if (R() < 0.42 * k) for (let n = 1 + ri(3); n > 0; n--) drop(f, 'health5');
    if (R() < 0.26 * k) drop(f, 'health10');
    if (R() < 0.09 * k) drop(f, 'health50');
    if (R() < 0.025 * k) drop(f, 'health100');
    if (R() < 0.5 * k) drop(f, 'ammo');
    if (R() < 0.14 * k) drop(f, 'ammobox');
    if (R() < 0.16 * k) for (let n = 1 + ri(3); n > 0; n--) drop(f, 'armor5');
    if (R() < 0.09 * k) drop(f, 'armor25');
    if (R() < 0.035 * k) drop(f, 'armor50');
    if (R() < 0.012 * k) drop(f, 'armor100');
    if (R() < 0.07 * k) drop(f, 'w:' + gun());
  }
  // то, что на этаже есть наверняка: оружие в стороне от главного пути, аптечка на полпути и патроны
  const side = lootRooms.filter((f) => f !== start && !main.has(f.id));
  const mid = lootRooms.filter((f) => f !== start && main.has(f.id));
  const some = (list) => list[ri(list.length)] || lootRooms[ri(lootRooms.length)];
  drop(some(side), 'w:' + gun());
  if (floor > 1 || R() < 0.5) drop(some(side.length > 1 ? side : mid), 'w:' + gun());
  drop(some(mid), 'health50');
  drop(some(mid), 'ammobox');
  drop(some(side), 'armor25');

  // игрок появляется в середине стартовой комнаты лицом к её первой двери
  let yaw = 0;
  const first = liveDoors.find((d) => d.a === start.id || d.b === start.id);
  if (first) yaw = Math.atan2(-(first.x - sx), -(first.y - sy));

  return {
    w: W, h: H, cells, feat, feats: live, doors: liveDoors, keys, props, lamps, mobs, items,
    start: { x: sx + 0.5, y: sy + 0.5, yaw, feat: start.id },
    exit: { x: exit.x, y: exit.y, feat: exit.id },
  };
}

// Заливка по проходимым клеткам от (sx, sy). pass(door) — открыта ли дверь. Возвращает расстояния (−1 — недоступно).
export function flood(cells, W, H, sx, sy, pass, doorAt = null) {
  const dist = new Int16Array(W * H).fill(-1);
  const q = new Int32Array(W * H);
  let head = 0, tail = 0;
  dist[sy * W + sx] = 0;
  q[tail++] = sy * W + sx;
  while (head < tail) {
    const c = q[head++], x = c % W, y = (c / W) | 0;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (dist[n] >= 0 || cells[n] === SOLID) continue;
      if (cells[n] === DOOR && doorAt && !pass(doorAt.get(n))) continue;
      dist[n] = dist[c] + 1;
      q[tail++] = n;
    }
  }
  return dist;
}

// Проходим этаж: каждый ключ должен стать доступен ровно после предыдущего, выход — после всех.
// Возвращает null или описание ошибки.
export function check(map) {
  const { w: W, h: H, cells } = map;
  const doorAt = new Map(map.doors.map((d) => [d.y * W + d.x, d]));
  for (const d of map.doors) {
    // дверь стоит в стене: по бокам порода, вдоль прохода — пол
    const [lx, ly] = d.ax ? [1, 0] : [0, 1];
    if (cells[(d.y + ly) * W + d.x + lx] !== SOLID || cells[(d.y - ly) * W + d.x - lx] !== SOLID) return 'door without jambs';
    if (cells[(d.y + lx) * W + d.x + ly] === SOLID || cells[(d.y - lx) * W + d.x - ly] === SOLID) return 'door into rock';
  }
  const have = new Set();
  const sx = Math.floor(map.start.x), sy = Math.floor(map.start.y);
  for (let step = 0; step <= map.keys.length; step++) {
    const dist = flood(cells, W, H, sx, sy, (d) => !d.key || have.has(d.key), doorAt);
    const seen = map.keys.filter((k) => dist[k.y * W + k.x] >= 0 && !have.has(k.color));
    const out = dist[map.exit.y * W + map.exit.x] >= 0;
    if (step === map.keys.length) return out ? null : 'exit unreachable';
    if (out) return 'exit open too early';
    if (seen.length !== 1 || seen[0].color !== KEY_ORDER[step]) return `keys out of order at step ${step}`;
    have.add(seen[0].color);
  }
  return null;
}
