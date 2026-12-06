import { CS, H, VOL, NSEC, OPAQUE, DIM, EMIT, ckey } from './blocks.js';
import { createGen } from './worldgen.js';
import { Mesher } from './mesher.js';

// Мир со стороны воркера: чанки, свет, очередь работы. Без three.js и без API воркера — проверяется в node.
//
// Чанк проходит три ступени:
//   1 — блоки построены (генератор + правки игрока), солнечный свет пролит сверху вниз по колонкам;
//   2 — свет разошёлся в стороны (для этого нужны все восемь соседей на ступени 1);
//   меш — секции построены и отданы главному потоку (нужны все восемь соседей на ступени 2).
// Поэтому вокруг игрока на радиус R чанки рисуются, на R + 1 освещены, на R + 2 только построены.
//
// Свет — два числа 0..15 на блок в одном байте: старшая половина — небо, младшая — факелы. Шаг в сторону
// гасит свет на единицу (листва и вода — сильнее), свет неба строго вниз не гаснет. Днём и ночью меняется
// только яркость неба в шейдере, сами числа остаются.
//
// Работа идёт шагами (step): один шаг — построить, осветить или собрать в меш один чанк. Между шагами
// воркер читает сообщения, так что копнутый блок не ждёт, пока догрузится горизонт.

const DX = [1, -1, 0, 0, 0, 0], DY = [0, 0, 1, -1, 0, 0], DZ = [0, 0, 0, 0, 1, -1];

// Смещения чанков по возрастанию расстояния: ближние к игроку делаются первыми.
const SPIRAL = [];
for (let dz = -14; dz <= 14; dz++) for (let dx = -14; dx <= 14; dx++) SPIRAL.push([dx, dz, dx * dx + dz * dz]);
SPIRAL.sort((a, b) => a[2] - b[2]);

export class Core {
  constructor({ seed, edits = null }) {
    this.seed = seed;
    this.gen = createGen(seed);
    this.chunks = new Map();
    this.edits = edits || new Map();      // ckey → Map(индекс блока → id): всё, что изменил игрок
    this.editDirty = new Set();           // ckey чанков, правки которых ещё не записаны на диск
    this.cx = 0; this.cz = 0; this.radius = 0;
    this.active = false;
    this.dirty = new Set();               // секции, которые надо пересобрать: ckey * 8 + sy
    this.lightDirty = new Set();          // чанки, у которых изменился свет
    this.out = [];                        // сообщения главному потоку: { msg, transfer }
    this.mesher = new Mesher(this);
    this._c = null;                       // последний найденный чанк: соседние запросы почти всегда к нему же
    this.q = new Int32Array(3 * 4096); this.qn = 0;
    this.rq = new Int32Array(4 * 4096); this.rn = 0;
    this.settled = false;
  }

  chunkAt(cx, cz) {
    const c = this._c;
    if (c && c.cx === cx && c.cz === cz) return c;
    const n = this.chunks.get(ckey(cx, cz));
    if (n) this._c = n;
    return n;
  }

  // ------------------------------------------------------------------ ступень 1

  build(cx, cz) {
    const key = ckey(cx, cz);
    const c = {
      cx, cz, key, blocks: new Uint8Array(VOL), light: new Uint8Array(VOL), top: new Uint8Array(CS * CS),
      stage: 1, meshed: false, tint: null,
    };
    this.gen.chunk(cx, cz, c.blocks);
    const ed = this.edits.get(key);
    if (ed) for (const [i, id] of ed) c.blocks[i] = id;
    for (let col = 0; col < CS * CS; col++) this._rescan(c, col);
    this.chunks.set(key, c);
    return c;
  }

  // ------------------------------------------------------------------ свет

  _push(x, y, z) {
    if (this.qn + 3 > this.q.length) {
      const n = new Int32Array(this.q.length * 2);
      n.set(this.q);
      this.q = n;
    }
    const q = this.q, n = this.qn;
    q[n] = x; q[n + 1] = y; q[n + 2] = z;
    this.qn = n + 3;
  }

  // Блок изменился или его свет: какие секции пересобрать. Свет вершины усредняется по соседним блокам,
  // так что затронуты все секции, которых касается куб 3×3×3 вокруг блока.
  _mark(c, lx, y, lz) {
    this.lightDirty.add(c.key);
    const sy = y >> 4, ly = y & 15;
    if (lx > 0 && lx < 15 && lz > 0 && lz < 15 && ly > 0 && ly < 15) {
      if (c.meshed) this.dirty.add(c.key * 8 + sy);
      return;
    }
    for (let dz = -1; dz <= 1; dz++) {
      const z = lz + dz, cz = c.cz + (z < 0 ? -1 : z > 15 ? 1 : 0);
      if (dz && z >= 0 && z <= 15) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const x = lx + dx, cx = c.cx + (x < 0 ? -1 : x > 15 ? 1 : 0);
        if (dx && x >= 0 && x <= 15) continue;
        const n = cx === c.cx && cz === c.cz ? c : this.chunks.get(ckey(cx, cz));
        if (!n || !n.meshed) continue;
        this.dirty.add(n.key * 8 + sy);
        if (ly === 0 && sy > 0) this.dirty.add(n.key * 8 + sy - 1);
        if (ly === 15 && sy < NSEC - 1) this.dirty.add(n.key * 8 + sy + 1);
      }
    }
  }

  // Разносит свет из очереди: каждый блок отдаёт соседям свой свет минус единица.
  _spread(sky) {
    const sh = sky ? 4 : 0, keep = sky ? 0x0f : 0xf0;
    for (let head = 0; head < this.qn; head += 3) {
      const q = this.q, x = q[head], y = q[head + 1], z = q[head + 2];
      const c = this.chunkAt(x >> 4, z >> 4);
      if (!c) continue;
      const L = (c.light[(x & 15) + ((z & 15) << 4) + (y << 8)] >> sh) & 15;
      if (L <= 1) continue;
      for (let d = 0; d < 6; d++) {
        const ny = y + DY[d];
        if (ny < 0 || ny >= H) continue;
        const nx = x + DX[d], nz = z + DZ[d];
        const nc = (nx >> 4) === c.cx && (nz >> 4) === c.cz ? c : this.chunkAt(nx >> 4, nz >> 4);
        if (!nc) continue;
        const lx = nx & 15, lz = nz & 15, ni = lx + (lz << 4) + (ny << 8), nb = nc.blocks[ni];
        if (OPAQUE[nb]) continue;
        const nl = sky && d === 3 && L === 15 && !DIM[nb] ? 15 : L - 1 - DIM[nb];
        const cur = nc.light[ni];
        if (nl > ((cur >> sh) & 15)) {
          nc.light[ni] = (cur & keep) | (nl << sh);
          this._mark(nc, lx, ny, lz);
          this._push(nx, ny, nz);
        }
      }
    }
    this.qn = 0;
  }

  // Убирает свет, который шёл от блока (x, y, z) с яркостью old: гасит всё, что светилось слабее и по цепочке
  // от него, а соседей с другим источником ставит в очередь — они зальют освободившееся место заново.
  _unspread(sky, x, y, z, old) {
    const sh = sky ? 4 : 0, keep = sky ? 0x0f : 0xf0;
    let rq = this.rq;
    rq[0] = x; rq[1] = y; rq[2] = z; rq[3] = old;
    this.rn = 4;
    for (let head = 0; head < this.rn; head += 4) {
      const px = rq[head], py = rq[head + 1], pz = rq[head + 2], L = rq[head + 3];
      for (let d = 0; d < 6; d++) {
        const ny = py + DY[d];
        if (ny < 0 || ny >= H) continue;
        const nx = px + DX[d], nz = pz + DZ[d];
        const nc = this.chunkAt(nx >> 4, nz >> 4);
        if (!nc) continue;
        const lx = nx & 15, lz = nz & 15, ni = lx + (lz << 4) + (ny << 8);
        const cur = nc.light[ni], nl = (cur >> sh) & 15;
        if (!nl) continue;
        if (nl < L || (sky && d === 3 && L === 15)) {
          const own = sky ? (ny === H - 1 ? 15 : 0) : EMIT[nc.blocks[ni]];   // блок светит сам
          nc.light[ni] = (cur & keep) | (own << sh);
          this._mark(nc, lx, ny, lz);
          if (own) this._push(nx, ny, nz);
          if (this.rn + 4 > rq.length) {
            const n = new Int32Array(rq.length * 2);
            n.set(rq);
            this.rq = rq = n;
          }
          rq[this.rn] = nx; rq[this.rn + 1] = ny; rq[this.rn + 2] = nz; rq[this.rn + 3] = nl;
          this.rn += 4;
        } else {
          this._push(nx, ny, nz);
        }
      }
    }
    this.rn = 0;
  }

  // Ступень 2: свет чанка расходится в стороны — по своим блокам и через границы с соседями.
  propagate(c) {
    const ox = c.cx * CS, oz = c.cz * CS;
    for (const sky of [1, 0]) {
      const sh = sky ? 4 : 0;
      // свои колонки и по одной колонке соседей вдоль каждой стороны
      for (let z = -1; z <= CS; z++) {
        for (let x = -1; x <= CS; x++) {
          const edge = x < 0 || x >= CS || z < 0 || z >= CS;
          if (edge && (x < 0 || x >= CS) && (z < 0 || z >= CS)) continue;
          const n = edge ? this.chunkAt((ox + x) >> 4, (oz + z) >> 4) : c;
          if (!n) continue;
          const lx = x & 15, lz = z & 15, col = lx + (lz << 4);
          let y1 = H - 1;
          if (sky) {
            // выше самой высокой из соседних колонок свет полный со всех сторон — разносить нечего
            let t = n.top[col];
            for (let d = 0; d < 6; d++) {
              if (DY[d]) continue;
              const ax = ox + x + DX[d], az = oz + z + DZ[d], a = this.chunkAt(ax >> 4, az >> 4);
              if (a) t = Math.max(t, a.top[(ax & 15) + ((az & 15) << 4)]);
            }
            y1 = Math.min(H - 1, t + 1);
          }
          for (let y = y1; y >= 0; y--) {
            if (((n.light[col + (y << 8)] >> sh) & 15) > 1) this._push(ox + x, y, oz + z);
          }
        }
      }
      this._spread(sky);
    }
    c.stage = 2;
  }

  // ------------------------------------------------------------------ правки

  getBlock(x, y, z) {
    if (y < 0 || y >= H) return 0;
    const c = this.chunkAt(x >> 4, z >> 4);
    return c ? c.blocks[(x & 15) + ((z & 15) << 4) + (y << 8)] : 0;
  }

  getLight(x, y, z) {
    if (y < 0 || y >= H) return y < 0 ? 0 : 0xf0;
    const c = this.chunkAt(x >> 4, z >> 4);
    return c ? c.light[(x & 15) + ((z & 15) << 4) + (y << 8)] : 0;
  }

  // Игрок поставил или убрал блок. Свет пересчитывается только там, куда доходило влияние блока.
  setBlock(x, y, z, id) {
    if (y < 1 || y >= H) return;
    const cx = x >> 4, cz = z >> 4, key = ckey(cx, cz);
    const lx = x & 15, lz = z & 15, i = lx + (lz << 4) + (y << 8);
    let ed = this.edits.get(key);
    if (!ed) this.edits.set(key, ed = new Map());
    ed.set(i, id);
    this.editDirty.add(key);
    const c = this.chunkAt(cx, cz);
    if (!c || c.blocks[i] === id) return;
    c.blocks[i] = id;
    const old = c.light[i];
    c.light[i] = 0;
    this._mark(c, lx, y, lz);
    if (c.stage < 2) {                       // свет чанка ещё не расходился — разойдётся сразу с новым блоком
      this._rescan(c, lx + (lz << 4));
      return;
    }
    for (const sky of [0, 1]) {
      const L = (old >> (sky ? 4 : 0)) & 15;
      if (L) this._unspread(sky, x, y, z, L);
      const own = sky ? (y === H - 1 && !OPAQUE[id] ? 15 : 0) : EMIT[id];   // светящаяся руда светит, хотя сама непрозрачна
      if (own) {
        c.light[i] |= own << (sky ? 4 : 0);
        this._push(x, y, z);
      }
      if (!OPAQUE[id]) for (let d = 0; d < 6; d++) this._push(x + DX[d], y + DY[d], z + DZ[d]);
      this._spread(sky);
    }
    const col = lx + (lz << 4);
    if (y > c.top[col] && (OPAQUE[id] || DIM[id])) c.top[col] = y;
  }

  // Свет неба льётся по колонке сверху вниз до первого непрозрачного блока; светящиеся блоки получают
  // свой свет. top — высота, выше которой в колонке свет полный.
  _rescan(c, col) {
    const { blocks, light } = c;
    let l = 15, t = 0;
    for (let y = H - 1; y >= 0; y--) {
      const i = col + (y << 8), b = blocks[i];
      if (OPAQUE[b]) { l = 0; if (!t) t = y; light[i] = EMIT[b]; continue; }
      if (l !== 15 || DIM[b]) { l = Math.max(0, l - 1 - DIM[b]); if (!t) t = y; }
      light[i] = (l << 4) | EMIT[b];
    }
    c.top[col] = t;
  }

  // ------------------------------------------------------------------ очередь работы

  setCenter(cx, cz, radius) {
    this.cx = cx; this.cz = cz; this.radius = radius;
    this.active = true;
    this.settled = false;
    // далёкие чанки: сначала главный поток перестаёт их рисовать, потом они уходят из памяти совсем
    for (const c of this.chunks.values()) {
      const d = Math.max(Math.abs(c.cx - cx), Math.abs(c.cz - cz));
      if (c.meshed && d > radius + 1) {
        c.meshed = false;
        this.out.push({ msg: { type: 'unload', cx: c.cx, cz: c.cz } });
      }
      if (d > radius + 4) {
        this.chunks.delete(c.key);
        if (this._c === c) this._c = null;
      }
    }
  }

  _ready(cx, cz, stage) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const c = this.chunkAt(cx + dx, cz + dz);
        if (!c || c.stage < stage) return false;
      }
    }
    return true;
  }

  // Один шаг работы. false — делать нечего.
  step() {
    if (this.dirty.size) { this.flush(); return true; }
    if (!this.active || this.settled) return false;
    const R = this.radius, r2 = (R + 0.5) * (R + 0.5);
    for (const [dx, dz, d2] of SPIRAL) {
      if (d2 > r2) break;
      const cx = this.cx + dx, cz = this.cz + dz;
      const c = this.chunkAt(cx, cz);
      if (c && c.meshed) continue;
      // сначала соседи: построить, потом осветить
      for (let az = -1; az <= 1; az++) {
        for (let ax = -1; ax <= 1; ax++) {
          const n = this.chunkAt(cx + ax, cz + az);
          if (n && n.stage >= 2) continue;
          for (let bz = -1; bz <= 1; bz++) {
            for (let bx = -1; bx <= 1; bx++) {
              if (!this.chunkAt(cx + ax + bx, cz + az + bz)) { this.build(cx + ax + bx, cz + az + bz); return true; }
            }
          }
          this.propagate(n);
          return true;
        }
      }
      this._emit(c);
      return true;
    }
    this.settled = true;
    this.out.push({ msg: { type: 'settled' } });
    return false;
  }

  // Чанк целиком — блоки, свет и меши всех секций — уходит главному потоку.
  _emit(c) {
    c.meshed = true;
    const sections = [], transfer = [];
    for (let sy = 0; sy < NSEC; sy++) {
      const m = this.mesher.section(c, sy);
      this.dirty.delete(c.key * 8 + sy);
      if (m) { sections.push(m); this.mesher.buffers(m, transfer); }
    }
    this.lightDirty.delete(c.key);
    const blocks = c.blocks.slice(), light = c.light.slice();
    transfer.push(blocks.buffer, light.buffer);
    this.out.push({ msg: { type: 'chunk', cx: c.cx, cz: c.cz, blocks, light, sections }, transfer });
  }

  // Пересобирает секции, задетые правками и светом, и отдаёт их одним сообщением вместе с новым светом.
  flush() {
    if (!this.dirty.size && !this.lightDirty.size) return;
    const list = [], lights = [], transfer = [];
    for (const k of this.dirty) {
      const key = Math.floor(k / 8), sy = k - key * 8, c = this.chunks.get(key);
      if (!c || !c.meshed) continue;
      const m = this.mesher.section(c, sy) || { cx: c.cx, cz: c.cz, sy, opaque: null, water: null, lit: false };
      list.push(m);
      this.mesher.buffers(m, transfer);
    }
    this.dirty.clear();
    for (const key of this.lightDirty) {
      const c = this.chunks.get(key);
      if (!c || !c.meshed) continue;
      const light = c.light.slice();
      lights.push({ cx: c.cx, cz: c.cz, light });
      transfer.push(light.buffer);
    }
    this.lightDirty.clear();
    if (list.length || lights.length) this.out.push({ msg: { type: 'mesh', list, lights }, transfer });
  }

  edit(x, y, z, id) {
    this.setBlock(x, y, z, id);
  }
}

