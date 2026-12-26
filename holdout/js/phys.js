// Тело игрока и твёрдый мир из коробок. Чистый модуль (без three.js и DOM) — проверяется в node.
//
// Весь твёрдый мир — коробки по осям: стены, перекрытия, мебель, машины, перила. На верх любой коробки можно
// встать, за верхний край любой коробки можно схватиться рукой (см. ledge) — так устроен паркур: отдельных
// «мест для лазания» нет. Лестничный марш — коробка с наклонным верхом (ramp).
//
// Коробка: { x0, x1, y0, y1, z0, z1, on — действует ли (закрытая дверь действует, открытая — нет), own — чья }.
// Пандус: то же и ещё ramp: { ax: 'x' | 'z', ya, yb } — высота верха у меньшего и у большего края по оси ax.
// th — толщина наклонной плиты (лестничный марш): под ней пусто, туда проходят рука, взгляд и пуля. Без th
// пандус сплошной до своего низа (скат крыши).

const CELL = 4;
const key = (ix, iz) => (ix + 2048) + (iz + 2048) * 4096;

// Урон от приземления со скоростью v (м/с).
export const fallDamage = (v) => Math.max(0, (v - PH.fallSafe) * PH.fallK);

export const PH = {
  step: 0.45,          // на такую высоту тело поднимается само
  gravity: 16,
  jump: 5.4,           // прыжок: ~0.9 м
  rise: 5,             // м/с — с какой скоростью тело встаёт на ступень
  reach: 0.16,         // м — на таком расстоянии от края рука за него берётся
  airReach: 0.24,      // в прыжке и в полёте — шире: рука движется быстро
  ledgeMin: 1.0,       // за край ниже этого над ногами не хватаются: на него встают или запрыгивают
  // на экране: в прыжке, идя в стену, игрок хватается за край над собой и повисает
  hangReach: [0.95, 2.2],     // край над ногами — от и до: ниже — запрыгивают, выше — не достать
  hangDrop: 1.5,       // висит — ноги на столько ниже края
  hangSide: 1.5,       // вдоль края, м/с
  hangUp: 0.4,         // секунд — перелезть через край
  hangCool: 0.35,      // после того как отпустил, столько секунд не схватиться
  hangFall: 9,         // падая быстрее, за край не схватиться
  // падение: приземление быстрее fallSafe (с высоты ~3,1 м) ранит — fallK здоровья за каждый м/с сверх того.
  // Окно второго этажа (4,1 м) — около 10, третьего — 36, четвёртого — 56, пятого — 73.
  fallSafe: 10, fallK: 7,
};

export class Solids {
  constructor() {
    this.cells = new Map();
    this.owners = new Map();     // own → [коробки]
    this.stamp = 0;
    this.ver = 0;                // растёт, когда мир меняется: по нему пересчитывают пути
    this.base = () => 0;         // высота земли в точке (x, z) для того, кто на высоте y (под городом — пол метро): задаёт город
    this.out = [];
  }

  add(box) {
    box.on = box.on !== false;
    box.q = 0;
    const ix0 = Math.floor(box.x0 / CELL), ix1 = Math.floor(box.x1 / CELL), iz0 = Math.floor(box.z0 / CELL), iz1 = Math.floor(box.z1 / CELL);
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
      const k = key(ix, iz);
      let c = this.cells.get(k);
      if (!c) this.cells.set(k, c = []);
      c.push(box);
    }
    let o = this.owners.get(box.own);
    if (!o) this.owners.set(box.own, o = []);
    o.push(box);
    return box;
  }

  // Коробки пачкой: массив по 6 чисел (x0, x1, y0, y1, z0, z1).
  addMany(own, arr) {
    for (let i = 0; i + 5 < arr.length; i += 6) this.add({ x0: arr[i], x1: arr[i + 1], y0: arr[i + 2], y1: arr[i + 3], z0: arr[i + 4], z1: arr[i + 5], own });
  }

  remove(own) {
    const list = this.owners.get(own);
    if (!list) return;
    this.owners.delete(own);
    const dead = new Set(list);
    const seen = new Set();
    for (const b of list) {
      const ix0 = Math.floor(b.x0 / CELL), ix1 = Math.floor(b.x1 / CELL), iz0 = Math.floor(b.z0 / CELL), iz1 = Math.floor(b.z1 / CELL);
      for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) seen.add(key(ix, iz));
    }
    for (const k of seen) {
      const c = this.cells.get(k);
      if (!c) continue;
      const left = c.filter((b) => !dead.has(b));
      if (left.length) this.cells.set(k, left); else this.cells.delete(k);
    }
  }

  // Коробки, чьи клетки задевает прямоугольник; каждая — один раз. Результат живёт до следующего вызова.
  near(x0, x1, z0, z1) {
    const out = this.out, st = ++this.stamp;
    out.length = 0;
    const ix0 = Math.floor(x0 / CELL), ix1 = Math.floor(x1 / CELL), iz0 = Math.floor(z0 / CELL), iz1 = Math.floor(z1 / CELL);
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
      const c = this.cells.get(key(ix, iz));
      if (!c) continue;
      for (let i = 0; i < c.length; i++) { const b = c[i]; if (b.q !== st && b.on) { b.q = st; out.push(b); } }
    }
    return out;
  }

  // Занята ли точка коробкой.
  solidAt(x, y, z) {
    const c = this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (y < this.base(x, z, y)) return true;
    if (!c) return false;
    for (let i = 0; i < c.length; i++) {
      const b = c[i];
      if (b.on && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && y > lowAt(b, x, z) && y < topAt(b, x, z)) return true;
    }
    return false;
  }

  // Помещается ли стоящее тело: цилиндр радиуса r, ноги на y, рост h.
  fits(x, y, z, r, h) {
    if (y < this.base(x, z, y) - 0.01) return false;
    const list = this.near(x - r, x + r, z - r, z + r);
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.y0 >= y + h || topAt(b, x, z) <= y + 0.02) continue;
      const cx = x < b.x0 ? b.x0 : x > b.x1 ? b.x1 : x, cz = z < b.z0 ? b.z0 : z > b.z1 ? b.z1 : z;
      if (b.ramp && lowAt(b, cx, cz) >= y + h) continue;      // под маршем, где до него не достать головой
      if ((cx - x) * (cx - x) + (cz - z) * (cz - z) < r * r * 0.9) return false;
    }
    return true;
  }

  // Высота опоры под телом: самая высокая из тех, на которые тело с ногами на y ещё встаёт.
  ground(x, y, z, r) {
    let g = this.base(x, z, y);
    const rr = r * 0.7, list = this.near(x - rr, x + rr, z - rr, z + rr), lim = y + PH.step + 0.02;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const cx = x < b.x0 ? b.x0 : x > b.x1 ? b.x1 : x, cz = z < b.z0 ? b.z0 : z > b.z1 ? b.z1 : z;
      if ((cx - x) * (cx - x) + (cz - z) * (cz - z) > rr * rr) continue;
      const t = b.ramp ? topAt(b, cx, cz) : b.y1;
      if (t <= lim && t > g) g = t;
    }
    return g;
  }

  // Луч (o, единичный d) до первой коробки: расстояние или max. Для «видно ли» и для прицела на экране.
  ray(ox, oy, oz, dx, dy, dz, max, sight = false) {
    let best = max;
    const ex = ox + dx * max, ez = oz + dz * max;
    const list = this.near(Math.min(ox, ex), Math.max(ox, ex), Math.min(oz, ez), Math.max(oz, ez));
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (sight && b.glass) continue;      // взгляд и пуля проходят сквозь стекло
      let t0 = 0, t1 = best, a, c, t;
      if (Math.abs(dx) < 1e-9) { if (ox < b.x0 || ox > b.x1) continue; } else { a = (b.x0 - ox) / dx; c = (b.x1 - ox) / dx; if (a > c) { t = a; a = c; c = t; } if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 > t1) continue; }
      if (Math.abs(dy) < 1e-9) { if (oy < b.y0 || oy > b.y1) continue; } else { a = (b.y0 - oy) / dy; c = (b.y1 - oy) / dy; if (a > c) { t = a; a = c; c = t; } if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 > t1) continue; }
      if (Math.abs(dz) < 1e-9) { if (oz < b.z0 || oz > b.z1) continue; } else { a = (b.z0 - oz) / dz; c = (b.z1 - oz) / dz; if (a > c) { t = a; a = c; c = t; } if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 > t1) continue; }
      if (b.ramp) {
        // наклонная плита: высота точки луча над верхом пандуса f(t) = A + B·t, внутри плиты −th ≤ f ≤ 0
        const r = b.ramp, X = r.ax === 'x', k = (r.yb - r.ya) / (X ? b.x1 - b.x0 : b.z1 - b.z0);
        const A = oy - r.ya - k * (X ? ox - b.x0 : oz - b.z0), B = dy - k * (X ? dx : dz), lo = r.th ? -r.th : -Infinity;
        if (Math.abs(B) < 1e-9) { if (A > 0 || A < lo) continue; }
        else { a = (lo - A) / B; c = -A / B; if (a > c) { t = a; a = c; c = t; } if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 > t1) continue; }
      }
      if (t0 < best) best = t0;
    }
    if (dy < -1e-6) { const g = this.base(ox, oz, oy), t = (g - oy) / dy; if (t >= 0 && t < best) best = t; }
    return best;
  }

  // Край, за который может взяться рука в точке (x, y, z): верх коробки рядом с рукой, над которым у руки пусто.
  // Возвращает коробку или null. minTop — ниже этой высоты края не в счёт.
  ledge(x, y, z, minTop = -Infinity, R = PH.reach) {
    const list = this.near(x - R, x + R, z - R, z + R);
    let best = null, bd = Infinity;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.ramp || b.nogrip) continue;
      const top = b.y1;
      if (top < minTop || Math.abs(y - top) > R + 0.06) continue;
      const cx = x < b.x0 ? b.x0 : x > b.x1 ? b.x1 : x, cz = z < b.z0 ? b.z0 : z > b.z1 ? b.z1 : z;
      const d = Math.hypot(cx - x, cz - z);
      if (d > R || d >= bd) continue;
      // рука должна быть у самого края, а не посреди пола: от неё до границы коробки не больше R
      const edge = Math.min(cx - b.x0, b.x1 - cx, cz - b.z0, b.z1 - cz);
      if (edge > R) continue;
      best = b; bd = d;
    }
    if (!best) return null;
    // над рукой пусто (иначе это не край, а стык стены с потолком)
    const cx = x < best.x0 ? best.x0 : x > best.x1 ? best.x1 : x, cz = z < best.z0 ? best.z0 : z > best.z1 ? best.z1 : z;
    const ox = x === cx && z === cz ? x : x + (x - cx) * 0.5, oz = x === cx && z === cz ? z : z + (z - cz) * 0.5;
    if (this.solidAt(ox, best.y1 + 0.12, oz) && this.solidAt(cx, best.y1 + 0.12, cz)) return null;
    return best;
  }
}

// Низ коробки в точке: у марша с толщиной — наклонный, под ним пусто.
export function lowAt(b, x, z) { return b.ramp && b.ramp.th ? Math.max(b.y0, topAt(b, x, z) - b.ramp.th) : b.y0; }

export function topAt(b, x, z) {
  if (!b.ramp) return b.y1;
  const r = b.ramp, t = r.ax === 'x' ? (x - b.x0) / (b.x1 - b.x0) : (z - b.z0) / (b.z1 - b.z0);
  return r.ya + (r.yb - r.ya) * (t < 0 ? 0 : t > 1 ? 1 : t);
}

const DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export class Body {
  constructor(solids) {
    this.s = solids;
    this.x = 0; this.y = 0; this.z = 0;
    this.r = 0.24; this.h = 1.75;
    this.vy = 0;
    this.onGround = true;
    this.fell = 0;            // с какой скоростью приземлился в этом шаге (0 — не приземлялся)
    this.blocked = false;     // в этом шаге упёрся в стену
    this.hangBy = false;      // висит на руках (шлем): не падает
    // вис на краю (экран)
    this.hang = { on: false, nx: 0, nz: 0, top: 0, cool: 0, go: null, box: null };
  }

  place(x, y, z) { this.x = x; this.y = y; this.z = z; this.vy = 0; this.hang.on = false; this.hang.go = null; this.onGround = false; }

  // Сдвиг по земле с выталкиванием из коробок.
  slide(dx, dz) {
    const s = this.s, r = this.r;
    let x = this.x + dx, z = this.z + dz;
    this.blocked = false;
    for (let it = 0; it < 3; it++) {
      const list = s.near(x - r, x + r, z - r, z + r);
      let moved = false;
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (b.ramp || b.y0 >= this.y + this.h || b.y1 <= this.y + PH.step) continue;
        const cx = x < b.x0 ? b.x0 : x > b.x1 ? b.x1 : x, cz = z < b.z0 ? b.z0 : z > b.z1 ? b.z1 : z;
        let ex = x - cx, ez = z - cz;
        const d2 = ex * ex + ez * ez;
        if (d2 >= r * r) continue;
        if (d2 > 1e-10) { const d = Math.sqrt(d2), k = (r - d) / d; x += ex * k; z += ez * k; }
        else {
          // середина тела внутри коробки: наружу через ближайшую грань
          const a = x - b.x0, c = b.x1 - x, e = z - b.z0, f = b.z1 - z, m = Math.min(a, c, e, f);
          if (m === a) x = b.x0 - r; else if (m === c) x = b.x1 + r; else if (m === e) z = b.z0 - r; else z = b.z1 + r;
        }
        moved = true;
      }
      if (!moved) break;
      this.blocked = true;
    }
    this.x = x; this.z = z;
  }

  // Потолок: тело с ногами на y не должно головой входить в коробку над собой.
  ceil(y) {
    const s = this.s, r = this.r * 0.7, list = s.near(this.x - r, this.x + r, this.z - r, this.z + r);
    let top = Infinity;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.ramp || b.y0 < this.y + 0.5) continue;
      const cx = this.x < b.x0 ? b.x0 : this.x > b.x1 ? b.x1 : this.x, cz = this.z < b.z0 ? b.z0 : this.z > b.z1 ? b.z1 : this.z;
      if ((cx - this.x) ** 2 + (cz - this.z) ** 2 > r * r) continue;
      if (b.y0 < top) top = b.y0;
    }
    return Math.min(y, top - this.h);
  }

  // Шаг тела. dx, dz — сдвиг за кадр по земле; jump — прыжок; pull — тело висит на руке и идёт за ней
  // (вектор сдвига за кадр или null); h — рост (присел — меньше).
  step(dt, dx, dz, jump = false, pull = null, h = this.h) {
    const s = this.s;
    this.fell = 0;
    // выпрямиться можно, только если над головой есть место
    if (h < this.h || h === this.h) this.h = h;
    else { const old = this.h; this.h = h; if (this.ceil(this.y) < this.y - 0.001) this.h = old; }
    if (pull) {
      const l = Math.hypot(pull.x, pull.y, pull.z), k = l > 0.25 ? 0.25 / l : 1;
      dx += pull.x * k; dz += pull.z * k;
    }
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (this.r * 0.8)));
    for (let i = 0; i < n; i++) this.slide(dx / n, dz / n);
    const g = s.ground(this.x, this.y, this.z, this.r);
    this.hangBy = !!pull;
    if (pull) {
      const l = Math.hypot(pull.x, pull.y, pull.z), k = l > 0.25 ? 0.25 / l : 1;
      let y = this.y + pull.y * k;
      if (y < g) y = g;
      this.y = this.ceil(y);
      this.vy = dt > 0 ? Math.max(-2, Math.min(3.5, (pull.y * k) / dt)) : 0;
      this.onGround = this.y <= g + 0.001;
      return;
    }
    if (this.y <= g + 0.001 || (this.onGround && !jump && this.vy <= 0 && this.y - g <= PH.step)) {
      // на опоре: ступенька поднимает тело плавно, а на спуске по лестнице тело не отрывается от неё
      const up = g - this.y;
      if (up < -0.02) this.y = Math.max(g, this.y - Math.max(PH.rise * dt, -up * Math.min(1, dt * 14)));
      else this.y = up > 0.02 ? Math.min(g, this.y + Math.max(PH.rise * dt, up * Math.min(1, dt * 14))) : g;
      if (this.vy < -3) this.fell = -this.vy;
      this.vy = 0;
      this.onGround = true;
      if (jump) { this.vy = PH.jump; this.onGround = false; this.y += 0.002; }
    } else {
      this.onGround = false;
      this.vy -= PH.gravity * dt;
      let y = this.y + this.vy * dt;
      if (this.vy > 0) { const c = this.ceil(y); if (c < y) { y = c; this.vy = 0; } }
      if (y <= g) { y = g; this.fell = -this.vy; this.vy = 0; this.onGround = true; }
      this.y = y;
    }
  }

  // ---------------------------------------------------------------- вис на краю (игра на экране)
  //
  // То же, что в шлеме делают руками. В прыжке, идя в стену, тело хватается за край над собой и повисает.
  // Вися: вперёд — перелезть (на край или на то, что на нём стоит невысокого — перила), влево и вправо — вдоль
  // края, присесть — отпустить, назад с прыжком — оттолкнуться.

  // Ищет край перед телом по направлению (fx, fz) и повисает. true — схватился.
  catch(fx, fz) {
    const H = this.hang, s = this.s;
    if (H.on || H.cool > 0 || this.vy < -PH.hangFall) return false;
    // из четырёх сторон света — та, куда идём
    let best = null, bd = 0.5;
    for (const [nx, nz] of DIR4) { const d = nx * fx + nz * fz; if (d > bd) { bd = d; best = [nx, nz]; } }
    if (!best) return false;
    const [nx, nz] = best;
    let box = null;
    for (const b of this.edges(this.x, this.z, nx, nz)) {
      const up = b.y1 - this.y;
      if (up < PH.hangReach[0] || up > PH.hangReach[1]) continue;
      if (!box || b.y1 > box.y1) box = b;
    }
    if (!box) return false;
    const face = nx > 0 ? box.x0 : nx < 0 ? box.x1 : nz > 0 ? box.z0 : box.z1;
    const tx = nx ? face - nx * (this.r + 0.02) : this.x, tz = nz ? face - nz * (this.r + 0.02) : this.z, ty = box.y1 - PH.hangDrop;
    H.on = true; H.nx = nx; H.nz = nz; H.top = box.y1; H.box = box;
    H.go = { t: 0, dur: 0.12, x0: this.x, y0: this.y, z0: this.z, x1: tx, y1: Math.max(ty, Math.min(this.y, s.ground(tx, this.y, tz, this.r))), z1: tz, stand: false };
    this.vy = 0;
    return true;
  }

  // Коробки, за верхний край которых можно взяться, стоя в (x, z) лицом по (nx, nz): грань коробки — прямо перед
  // телом (щуп от поверхности тела на 0.16 м вперёд), над краем у тела пусто. Годятся и тонкие: перила, подоконник.
  edges(x, z, nx, nz) {
    const s = this.s, r = this.r, a = r - 0.06, c = r + 0.16, w = 0.06, out = [];
    const x0 = nx ? x + Math.min(nx * a, nx * c) : x - w, x1 = nx ? x + Math.max(nx * a, nx * c) : x + w;
    const z0 = nz ? z + Math.min(nz * a, nz * c) : z - w, z1 = nz ? z + Math.max(nz * a, nz * c) : z + w;
    for (const b of s.near(x0, x1, z0, z1).slice()) {
      if (b.ramp || b.nogrip || b.x1 < x0 || b.x0 > x1 || b.z1 < z0 || b.z0 > z1) continue;
      const face = nx > 0 ? b.x0 : nx < 0 ? b.x1 : nz > 0 ? b.z0 : b.z1, pos = nx ? x : z;
      if ((nx + nz) * (face - pos) < r - 0.07) continue;
      if (s.solidAt(x + nx * (r - 0.08), b.y1 + 0.15, z + nz * (r - 0.08))) continue;
      out.push(b);
    }
    return out;
  }

  drop(hop = false) {
    const H = this.hang;
    if (!H.on) return;
    H.on = false; H.go = null; H.cool = PH.hangCool;
    this.vy = hop ? 3.2 : 0;
    if (hop) { this.x -= H.nx * 0.1; this.z -= H.nz * 0.1; }
  }

  // Шаг виса: fwd, side — ввод (вперёд и вправо, −1 … 1) относительно стены; возвращает true, пока тело висит
  // или лезет (обычный шаг тогда не нужен).
  hangStep(dt, fwd, side, crouch, jump) {
    const H = this.hang, s = this.s;
    if (H.cool > 0) H.cool -= dt;
    if (!H.on) return false;
    this.fell = 0; this.onGround = false; this.vy = 0;
    if (H.go) {
      const g = H.go;
      g.t = Math.min(1, g.t + dt / g.dur);
      const k = g.t * g.t * (3 - 2 * g.t);
      // перелезая, тело сначала идёт вверх, потом вперёд
      const ky = g.stand ? Math.min(1, k * 1.6) : k, kx = g.stand ? Math.max(0, (k - 0.4) / 0.6) : k;
      this.x = g.x0 + (g.x1 - g.x0) * kx; this.z = g.z0 + (g.z1 - g.z0) * kx; this.y = g.y0 + (g.y1 - g.y0) * ky;
      if (g.t >= 1) { H.go = null; if (g.stand) { H.on = false; H.cool = PH.hangCool; this.onGround = true; } }
      return true;
    }
    if (!H.box.on) { this.drop(); return false; }
    if (crouch) { this.drop(); return false; }
    if (jump && fwd < -0.3) { this.drop(true); return false; }
    if (fwd > 0.5) {
      // перелезть: встать за краем — на него или на то, что там стоит, если оно невысокое
      const tx = this.x + H.nx * (this.r * 2 + 0.1), tz = this.z + H.nz * (this.r * 2 + 0.1);
      let ty = H.top;
      for (let i = 0; i < 4 && !s.fits(tx, ty, tz, this.r, Math.min(this.h, 1.2)); i++) {
        const list = s.near(tx - this.r, tx + this.r, tz - this.r, tz + this.r);
        let up = Infinity;
        for (const b of list) { if (b.y1 > ty + 0.02 && b.y1 <= H.top + 1.3 && b.y1 < up && b.x0 < tx + this.r && b.x1 > tx - this.r && b.z0 < tz + this.r && b.z1 > tz - this.r) up = b.y1; }
        if (up === Infinity) { ty = NaN; break; }
        ty = up;
      }
      if (ty === ty && s.fits(tx, ty, tz, this.r, Math.min(this.h, 1.2))) {
        H.go = { t: 0, dur: PH.hangUp * (1 + (ty - H.top) * 0.6), x0: this.x, y0: this.y, z0: this.z, x1: tx, y1: ty, z1: tz, stand: true };
        return true;
      }
    }
    if (Math.abs(side) > 0.3) {
      // вдоль края: вправо от смотрящего в стену — (−nz, nx)
      const sx = -H.nz * Math.sign(side), sz = H.nx * Math.sign(side), st = PH.hangSide * dt;
      const x = this.x + sx * st, z = this.z + sz * st;
      let ok = null;
      for (const b of this.edges(x, z, H.nx, H.nz)) if (Math.abs(b.y1 - H.top) < 0.08) ok = b;
      if (ok && s.fits(x, this.y, z, this.r * 0.9, PH.hangDrop - 0.1)) { this.x = x; this.z = z; H.box = ok; }
    }
    return true;
  }
}
