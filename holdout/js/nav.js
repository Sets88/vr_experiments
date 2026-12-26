// Пути машин: сетка проходимости вокруг места и поле путей до цели. Чистый модуль — проверяется в node.
//
// Слой — квадрат SIZE × SIZE клеток по CELL метров на своей высоте y: клетка занята, если в ней тело машины
// (радиус R, рост H) задело бы коробку мира. Коробки, на которые тело поднимается само (ступень), и лестничные
// марши проходимы. Поле путей — расстояния от цели по свободным клеткам (как в Bunker): машина шагает в соседнюю
// клетку, где расстояние меньше. Слой пересобирается, когда мир изменился (Solids.ver): открылась дверь,
// построилась квартира.

// R — запас до стен. Он меньше радиуса тела часового (0.33): иначе в дверном проёме 0.75–0.85 м не остаётся
// ни одной свободной клетки и машина не видит пути через дверь; от стены тело отодвигает само столкновение.
const CELL = 0.25, SIZE = 256, R = 0.24, H = 0.9, STEP = 0.45, FAR = 0xffff, REACH = 400, MASK = SIZE * SIZE - 1;
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1], COST = [10, 10, 10, 10, 14, 14, 14, 14];

export class NavLayer {
  constructor(solids, x, y, z) {
    this.s = solids;
    this.y = y;
    // начало — кратно 8 м: слой не пересобирается от каждого шага
    this.x0 = Math.round(x / 8) * 8 - SIZE * CELL / 2; this.z0 = Math.round(z / 8) * 8 - SIZE * CELL / 2;
    this.blocked = new Uint8Array(SIZE * SIZE);
    this.fields = [];                // { g — клетка цели, d — расстояния, used }
    this.ver = -1; this.used = 0;
    this.q = new Int32Array(SIZE * SIZE); this.inq = new Uint8Array(SIZE * SIZE);
  }

  // Подходит ли слой точке: та же высота и точка не у самого края.
  fits(x, y, z, m = 10) {
    return Math.abs(y - this.y) < 0.6 && x > this.x0 + m && x < this.x0 + SIZE * CELL - m && z > this.z0 + m && z < this.z0 + SIZE * CELL - m;
  }

  cell(x, z) {
    const i = Math.floor((x - this.x0) / CELL), j = Math.floor((z - this.z0) / CELL);
    return i < 0 || j < 0 || i >= SIZE || j >= SIZE ? -1 : i + j * SIZE;
  }

  build() {
    const s = this.s, b = this.blocked, y = this.y, x0 = this.x0, z0 = this.z0, W = SIZE * CELL;
    b.fill(0);
    const list = s.near(x0, x0 + W, z0, z0 + W);
    for (let k = 0; k < list.length; k++) {
      const q = list[k];
      if (q.ramp || q.y1 <= y + STEP || q.y0 >= y + H) continue;
      const i0 = Math.max(0, Math.ceil((q.x0 - R - x0) / CELL - 0.5)), i1 = Math.min(SIZE - 1, Math.floor((q.x1 + R - x0) / CELL - 0.5));
      const j0 = Math.max(0, Math.ceil((q.z0 - R - z0) / CELL - 0.5)), j1 = Math.min(SIZE - 1, Math.floor((q.z1 + R - z0) / CELL - 0.5));
      for (let j = j0; j <= j1; j++) b.fill(1, i0 + j * SIZE, i1 + j * SIZE + 1);
    }
    this.ver = s.ver;
    this.fields.length = 0;
  }

  // Ближайшая свободная клетка к точке (сама клетка или рядом, до 1 м); −1 — нет.
  free(x, z) {
    const c = this.cell(x, z);
    if (c < 0) return -1;
    if (!this.blocked[c]) return c;
    const i = c % SIZE, j = (c / SIZE) | 0;
    let best = -1, bd = Infinity;
    for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) {
      const a = i + di, e = j + dj;
      if (a < 0 || e < 0 || a >= SIZE || e >= SIZE || this.blocked[a + e * SIZE]) continue;
      const d = di * di + dj * dj;
      if (d < bd) { bd = d; best = a + e * SIZE; }
    }
    return best;
  }

  // Поле путей до точки (x, z): расстояния в десятых долях клетки, FAR — не дойти. null — цель вне слоя.
  field(x, z) {
    const g = this.free(x, z);
    if (g < 0) return null;
    for (const f of this.fields) if (f.g === g) { f.used = ++this.used; return f.d; }
    let f;
    if (this.fields.length >= 6) { f = this.fields.reduce((a, c) => (c.used < a.used ? c : a)); } else { f = { g: 0, d: new Uint16Array(SIZE * SIZE), used: 0 }; this.fields.push(f); }
    f.g = g; f.used = ++this.used;
    const d = f.d, q = this.q, b = this.blocked, lim = REACH * 10;
    d.fill(FAR);
    d[g] = 0;
    const inq = this.inq;
    let head = 0, tail = 0;
    q[tail++] = g;
    // обход в ширину с повтором клетки, если нашёлся путь короче: веса 10 и 14 близки, очередь почти упорядочена.
    // Очередь — кольцо: клетка стоит в ней не больше одного раза.
    while (head !== tail) {
      const c = q[head]; head = (head + 1) & MASK;
      inq[c] = 0;
      const dc = d[c];
      if (dc >= lim) continue;
      const i = c % SIZE, j = (c / SIZE) | 0;
      for (let k = 0; k < 8; k++) {
        const a = i + DX[k], e = j + DZ[k];
        if (a < 0 || e < 0 || a >= SIZE || e >= SIZE) continue;
        const n = a + e * SIZE;
        if (b[n]) continue;
        if (k > 3 && (b[i + DX[k] + j * SIZE] || b[i + e * SIZE])) continue;      // углы не срезаются
        const nd = dc + COST[k];
        if (nd < d[n]) { d[n] = nd; if (!inq[n]) { inq[n] = 1; q[tail] = n; tail = (tail + 1) & MASK; } }
      }
    }
    return d;
  }

  // Куда шагнуть из (x, z) по полю d: пишет единичный вектор в out и возвращает расстояние до цели в метрах;
  // −1 — пути нет.
  dir(d, x, z, out) {
    const c = this.free(x, z);
    if (c < 0 || d[c] === FAR) return -1;
    const i = c % SIZE, j = (c / SIZE) | 0, b = this.blocked;
    let best = d[c], bk = -1;
    for (let k = 0; k < 8; k++) {
      const a = i + DX[k], e = j + DZ[k];
      if (a < 0 || e < 0 || a >= SIZE || e >= SIZE) continue;
      if (k > 3 && (b[i + DX[k] + j * SIZE] || b[i + e * SIZE])) continue;
      const v = d[a + e * SIZE];
      if (v < best) { best = v; bk = k; }
    }
    if (bk < 0) { out.x = 0; out.z = 0; return d[c] * CELL / 10; }
    // целимся в середину следующей клетки: так тело не цепляет углы
    const tx = this.x0 + (i + DX[bk] + 0.5) * CELL - x, tz = this.z0 + (j + DZ[bk] + 0.5) * CELL - z, l = Math.hypot(tx, tz) || 1;
    out.x = tx / l; out.z = tz / l;
    return d[c] * CELL / 10;
  }
}

export class Nav {
  constructor(solids) { this.s = solids; this.layers = []; this.t = 0; }

  // Слой для точки: готовый или новый. Старые слои вытесняются.
  layer(x, y, z) {
    let L = null;
    for (const l of this.layers) if (l.fits(x, y, z)) { L = l; break; }
    if (!L) {
      L = new NavLayer(this.s, x, y, z);
      if (this.layers.length >= 8) this.layers.splice(this.layers.indexOf(this.layers.reduce((a, c) => (c.stamp < a.stamp ? c : a))), 1);
      this.layers.push(L);
    }
    if (L.ver !== this.s.ver) L.build();
    L.stamp = ++this.t;
    return L;
  }
}

export const NAV = { CELL, SIZE, R, FAR };
