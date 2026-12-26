// Прокладка конвейера одним движением: игрок нажал в одной клетке, довёл луч до другой — здесь ищется путь
// между ними: ленты по земле (лента сама берёт ступеньку в один блок), а где перепад больше — столб
// вертикальных труб. Модуль не знает ни о мире, ни о заводе: ему дают три вопроса о клетке —
//   free(x, y, z)  — сюда можно поставить ленту (пусто; стоящий в клетке ногами ленте не мешает);
//   tall(x, y, z)  — здесь никто не стоит: годится и для трубы, она в полный блок (вопроса может не быть);
//   solid(x, y, z) — здесь сплошной блок (опора для ленты, ступенька);
//   ent(x, y, z)   — что здесь из завода: 'lift', 'other' (машина, лента, сундук) или null.
//
// Путь — поиск A* по состояниям «клетка + чем она станет»: лента, труба вверх, труба вниз (и только что начатая
// труба: выйти из трубы вбок можно, лишь проехав по вертикали хотя бы блок). Цены подобраны так, чтобы путь шёл
// по земле и прямо: лента без опоры и труба дороже, поворот чуть дороже прямой.
//
// Поиск идёт по частям: laySearch возвращает задание, игра каждый кадр даёт ему LAY.ms миллисекунд —
// так долгий поиск (обрыв, преграда, «пути нет») не роняет кадр в шлеме. layPath — то же самое разом.

export const LAY = {
  reach: 20,        // как далеко достаёт луч прокладки, м
  max: 48,          // длиннее путь не строится
  budget: 6000,     // сколько состояний разрешено раскрыть за один поиск
  slice: 40, ms: 0.8, // за кадр поиск идёт кусками по slice состояний, пока не истратит ms миллисекунд
  greed: 1.15,      // во сколько раз поиск верит оценке «сколько осталось»: быстрее, путь чуть менее выгодный
  rough: 8,         // не уложился в budget (длинная линия по обрыву, через уступы) — поиск идёт заново, грубее:
                    // состояний нужно в десятки раз меньше, путь выходит чуть менее ровным
  pad: 5, padY: 4,  // запас вокруг начала и конца, в котором ищется путь
  belt: 1, step: 1.3, air: 4, turn: 0.35, pipeIn: 0.8, pipe: 2.2, pipeOut: 1,
};
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const B = 0, U0 = 1, U1 = 2, D0 = 3, D1 = 4;

// Куча пар [цена, ключ] с наименьшей наверху.
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(f, k) {
    const a = this.a;
    let i = a.length;
    a.push([f, k]);
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

// start — { x, y, z } первая клетка; d0 — куда в неё выдаёт машина, от которой ведут (−1 — ниоткуда);
// goal — { x, y, z } клетка, до которой довести, или { into: { x, y, z, out: [[x, z]…], top } } — машина, сундук или
// лента, к которой подвести (out — клетки, куда она сама выдаёт: туда путь не приходит; top — годится и клетка
// над ней: вход сверху, когда бока заняты); look — куда смотрит
// игрок (так встанет одиночная лента, которой некуда вести); force — ход, который игрок задал кнопкой поворота
// именно в этой клетке (−1 — не задавал): одиночная лента встанет так, что бы ни стояло рядом.
// Возвращает задание { done, path, why, run(n) }: run раскрывает до n состояний и говорит, кончен ли поиск; path —
// { cells: [{ x, y, z, kind: 'belt' | 'lift', d }], belts, lifts } или null, если пути нет.
export function laySearch(w, start, d0, goal, look = 0, force = -1) {
  // why — почему пути нет: 'start' — в первой клетке нет места, 'long' — путь длиннее LAY.max, 'none' — не нашёлся
  const job = { done: false, path: null, n: 0, run: null, why: 'none' };
  const into = goal.into || null, gx = into ? into.x : goal.x, gy = into ? into.y : goal.y, gz = into ? into.z : goal.z;
  const x0 = Math.min(start.x, gx) - LAY.pad, x1 = Math.max(start.x, gx) + LAY.pad, z0 = Math.min(start.z, gz) - LAY.pad, z1 = Math.max(start.z, gz) + LAY.pad;
  const y0 = Math.max(1, Math.min(start.y, gy) - LAY.padY), y1 = Math.min(126, Math.max(start.y, gy) + LAY.padY);
  const SX = x1 - x0 + 1, SZ = z1 - z0 + 1;
  const cell = (x, y, z) => (y - y0) * SX * SZ + (z - z0) * SX + (x - x0);
  const inBox = (x, y, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1 && y >= y0 && y <= y1;
  // ответы мира запоминаются на время поиска
  const fc = new Map(), sc = new Map();
  const free = (x, y, z) => { if (!inBox(x, y, z)) return false; const k = cell(x, y, z); let v = fc.get(k); if (v === undefined) { v = !!w.free(x, y, z); fc.set(k, v); } return v; };
  const solid = (x, y, z) => { const k = `${x},${y},${z}`; let v = sc.get(k); if (v === undefined) { v = !!w.solid(x, y, z); sc.set(k, v); } return v; };
  const lift = (x, y, z) => w.ent(x, y, z) === 'lift';
  // труба — полный блок: ей мешает и тот, кто в клетке просто стоит
  const tc = new Map();
  const pipe = (x, y, z) => { if (!free(x, y, z)) return false; if (!w.tall) return true; const k = cell(x, y, z); let v = tc.get(k); if (v === undefined) { v = !!w.tall(x, y, z); tc.set(k, v); } return v; };
  if (!free(start.x, start.y, start.z)) { job.done = true; job.why = 'start'; job.run = () => true; return job; }
  const banned = new Set((into?.out || []).map(([x, z]) => `${x},${z}`));
  const isGoal = (x, y, z, m) => {
    if (m === U0 || m === D0) return false;
    if (!into) return m === B && x === gx && y === gy && z === gz;
    // вход сверху: лента, что кончается на крыше машины или сундука, сбрасывает груз в них (factory.front)
    if (into.top && m === B && x === gx && z === gz && y === gy + 1) return true;
    if (y !== gy || Math.abs(x - gx) + Math.abs(z - gz) !== 1 || banned.has(`${x},${z}`)) return false;
    // труба годится, только если это конец её столба — и подводят не к трубе: труба трубе вбок не отдаёт
    return m === B || (!into.belt && !lift(x, y + (m === U1 ? 1 : -1), z));
  };
  const h = (x, y, z) => {
    const est = (a, v) => (Math.max(0, a) + Math.min(v, Math.max(0, a)) * (LAY.step - LAY.belt) + (v > a ? (v - a) * LAY.pipe : 0)) * greed;
    const m = Math.abs(x - gx) + Math.abs(z - gz), side = est(m - (into ? 1 : 0), Math.abs(y - gy));
    // до крыши цели может быть ближе, чем до её бока
    return into?.top ? Math.min(side, est(m, Math.abs(y - gy - 1))) : side;
  };
  let g, from, din, heap, greed = LAY.greed, spent = 0;
  const open = (k, cost, parent, d, x, y, z) => {
    const old = g.get(k);
    if (old !== undefined && old <= cost) return;
    g.set(k, cost); from.set(k, parent); din.set(k, d);
    heap.push(cost + h(x, y, z), k);
  };
  const sk = cell(start.x, start.y, start.z) * 5;
  // начать поиск (заново): gr — насколько он верит оценке
  const begin = (gr) => {
    g = new Map(); from = new Map(); din = new Map(); heap = new Heap(); greed = gr; spent = 0;
    open(sk + B, 0, -1, d0, start.x, start.y, start.z);
    // от машины можно сразу уйти трубой
    if (pipe(start.x, start.y, start.z)) {
      if (!lift(start.x, start.y - 1, start.z)) open(sk + U0, LAY.pipeIn + LAY.pipe, -1, d0, start.x, start.y, start.z);
      if (!lift(start.x, start.y + 1, start.z)) open(sk + D0, LAY.pipeIn + LAY.pipe, -1, d0, start.x, start.y, start.z);
    }
  };
  begin(LAY.greed);
  let end = -1;
  const search = (count) => {
  for (let n = 0; n < count; n++) {
    if (!heap.size) return true;
    if (spent >= LAY.budget) {
      if (greed >= LAY.rough) return true;
      begin(LAY.rough);
    }
    job.n++; spent++;
    const [f, k] = heap.pop(), cost = g.get(k);
    const m = k % 5, c = (k - m) / 5, x = x0 + (c % SX), z = z0 + (Math.floor(c / SX) % SZ), y = y0 + Math.floor(c / (SX * SZ));
    if (f > cost + h(x, y, z) + 1e-6) continue;             // устаревшая запись кучи
    if (isGoal(x, y, z, m)) { end = k; return true; }
    if (cost > LAY.max * 3) continue;
    const dPrev = din.get(k);
    if (m === B) {
      for (let d = 0; d < 4; d++) {
        const nx = x + DIRS[d][0], nz = z + DIRS[d][1], turn = dPrev >= 0 && dPrev !== d ? LAY.turn : 0;
        if (free(nx, y, nz)) {
          open(cell(nx, y, nz) * 5 + B, cost + LAY.belt + turn + (solid(nx, y - 1, nz) ? 0 : LAY.air), k, d, nx, y, nz);
          // ступенька вниз
          if (free(nx, y - 1, nz)) open(cell(nx, y - 1, nz) * 5 + B, cost + LAY.step + turn + (solid(nx, y - 2, nz) ? 0 : LAY.air), k, d, nx, y - 1, nz);
          // труба: лента упирается в её конец
          if (pipe(nx, y, nz)) {
            if (!lift(nx, y - 1, nz)) open(cell(nx, y, nz) * 5 + U0, cost + LAY.pipeIn + LAY.pipe + turn, k, d, nx, y, nz);
            if (!lift(nx, y + 1, nz)) open(cell(nx, y, nz) * 5 + D0, cost + LAY.pipeIn + LAY.pipe + turn, k, d, nx, y, nz);
          }
        } else if (solid(nx, y, nz) && !w.ent(nx, y, nz) && free(nx, y + 1, nz)) {
          // ступенька вверх: на блок, в который лента упёрлась
          open(cell(nx, y + 1, nz) * 5 + B, cost + LAY.step + turn, k, d, nx, y + 1, nz);
        }
      }
    } else {
      const v = m === U0 || m === U1 ? 1 : -1;
      if (pipe(x, y + v, z)) open(cell(x, y + v, z) * 5 + (v > 0 ? U1 : D1), cost + LAY.pipe, k, dPrev, x, y + v, z);
      if ((m === U1 || m === D1) && !lift(x, y + v, z)) {
        for (let d = 0; d < 4; d++) {
          const nx = x + DIRS[d][0], nz = z + DIRS[d][1];
          if (free(nx, y, nz)) open(cell(nx, y, nz) * 5 + B, cost + LAY.pipeOut + LAY.belt + (solid(nx, y - 1, nz) ? 0 : LAY.air), k, d, nx, y, nz);
        }
      }
    }
  }
  return false;
  };
  const finish = () => {
  if (end < 0) return null;
  const cells = [];
  for (let k = end; k >= 0; k = from.get(k)) {
    const m = k % 5, c = (k - m) / 5;
    cells.push({ x: x0 + (c % SX), z: z0 + (Math.floor(c / SX) % SZ), y: y0 + Math.floor(c / (SX * SZ)), kind: m === B ? 'belt' : 'lift', d: 0 });
  }
  cells.reverse();
  if (cells.length > LAY.max) { job.why = 'long'; return null; }
  // лента смотрит на следующую клетку пути; последняя — в то, к чему подвели, иначе продолжает прежний ход
  let belts = 0, lifts = 0, last = d0 >= 0 ? d0 : look;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i], n = cells[i + 1];
    if (c.kind === 'lift') { lifts++; if (n && (n.x !== c.x || n.z !== c.z)) last = DIRS.findIndex(([dx, dz]) => dx === n.x - c.x && dz === n.z - c.z); continue; }
    belts++;
    const tx = n ? n.x : into ? gx : c.x, tz = n ? n.z : into ? gz : c.z;
    if (tx !== c.x || tz !== c.z) last = DIRS.findIndex(([dx, dz]) => dx === Math.sign(tx - c.x) && dz === Math.sign(tz - c.z));
    c.d = last;
  }
  if (cells.length === 1 && force >= 0 && cells[0].kind === 'belt') cells[0].d = force;
  return { cells, belts, lifts };
  };
  job.run = (count) => {
    if (!job.done && search(count)) { job.done = true; job.path = finish(); }
    return job.done;
  };
  return job;
}

// Весь поиск разом: путь или null.
export function layPath(w, start, d0, goal, look = 0, force = -1) {
  const job = laySearch(w, start, d0, goal, look, force);
  job.run(Infinity);
  return job.path;
}
