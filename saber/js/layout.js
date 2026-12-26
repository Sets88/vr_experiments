import { CFG } from './config.js';

// Раскладка дороги для одного круга: где провалы и стены, какие укрытия и где, какое небо. Всё выводится из
// зерна забега и номера круга: один и тот же круг после гибели — та же дорога, следующий круг — другая.
// Модуль не зависит от three.js: его можно проверять в node.
//
// Дорога между преградами делится на участки по 35–55 м, у каждого своя застройка (THEMES): деревня с улицей
// посередине, заставы — ряды стенок с проходами, змейка из высоких стен, склад с контейнерами и штабелями,
// колоннада с арками, пустырь. У круга две «любимые» застройки — они встречаются на нём чаще остальных, так
// что круги отличаются не только расстановкой, но и характером.
//
// Расстояния вдоль дороги ниже — d = −z: от входа (0) к выходу (CFG.length).

// mulberry32 — тот же генератор, что в engine/js/util.js (тот модуль тянет three.js).
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const METAL = 0x4a4f58, DOOR = 0x2c2a2a, CRATE = 0x5c6b4a, CRATE_2 = 0x80603a;
const CANS = [0x8a4a3a, 0x3f6f73, 0xa8873a, 0x5a6270];      // контейнеры

// Небо и свет круга. sun и glow: [цвет, сила или размер, x, y, z(, яркость)]; ground и slab — подкраска земли
// и полотна; wall — два цвета стен вдоль дороги; rock — скал за ними; hut и roof — домиков.
export const SKIES = [
  {
    id: 'noon', name: 'Noon', top: 0x3f7fc8, horizon: 0xd8c6a4, bottom: 0xb09a78, exp: 0.55,
    hemi: [0xdfeaff, 0x8a7558, 2.1], sun: [0xfff0d0, 2.6, -0.45, 0.8, -0.4], glow: [0xfff2c8, 260, -260, 330, -820, 0.9], stars: false,
    ground: 0xffffff, slab: 0xffffff, wall: [0x8d806a, 0x6e6454], rock: [0xa8946f, 0x97835f], hut: 0xbcab8c, roof: 0x7d6f5c, lamp: 0xffd9a0,
  },
  {
    id: 'dusk', name: 'Sundown', top: 0x3d4a8a, horizon: 0xf0a25e, bottom: 0x8a5f4a, exp: 0.42,
    hemi: [0xffc9a0, 0x6a4a40, 1.75], sun: [0xff9a55, 2.5, 0.55, 0.3, -0.78], glow: [0xffb070, 420, 330, 110, -820, 1],  stars: false,
    ground: 0xffe2c8, slab: 0xf2d6c4, wall: [0x9a6f58, 0x7a5546], rock: [0xa87458, 0x8f5f4a], hut: 0xc79a78, roof: 0x7a4f40, lamp: 0xffc27a,
  },
  {
    id: 'overcast', name: 'Grey morning', top: 0x8597a8, horizon: 0xbfc7cc, bottom: 0x7f868c, exp: 0.7,
    hemi: [0xe6eef8, 0x6c7278, 2.5], sun: [0xe8eef5, 1.3, -0.3, 0.9, 0.3], glow: [0xffffff, 300, -200, 420, -820, 0.35], stars: false,
    ground: 0xc9d0d6, slab: 0xc4ccd4, wall: [0x7d8288, 0x60656b], rock: [0x858a8c, 0x6f7478], hut: 0xa9aeb0, roof: 0x5c6268, lamp: 0xd8f0ff,
  },
  {
    id: 'night', name: 'Moonlight', top: 0x0b1430, horizon: 0x2f4266, bottom: 0x141b2a, exp: 0.5,
    hemi: [0x9db8f2, 0x2c3448, 1.9], sun: [0xb4c8ff, 1.5, 0.4, 0.75, -0.5], glow: [0xdde8ff, 90, 310, 420, -820, 1], stars: true,
    ground: 0x8fa3cc, slab: 0x97a8cc, wall: [0x6a7288, 0x4f5668], rock: [0x596480, 0x485068], hut: 0x8f98b0, roof: 0x4a5066, lamp: 0xffc46a,
  },
  {
    id: 'storm', name: 'Dust storm', top: 0xb98f52, horizon: 0xe2bb78, bottom: 0xa27c44, exp: 0.8,
    hemi: [0xffe2b0, 0x8a6a3c, 2.2], sun: [0xffd28a, 1.6, -0.2, 0.7, -0.6], glow: [0xffe0a0, 520, -120, 300, -820, 0.5], stars: false,
    ground: 0xf2d8a4, slab: 0xe8cfa0, wall: [0x98794c, 0x785e3a], rock: [0xb08c54, 0x97753f], hut: 0xc9a66c, roof: 0x80603a, lamp: 0xfff0c0,
  },
];

// Небо круга level: первый круг — полдень, дальше небо меняется и не повторяется три круга подряд.
export function skyOf(seed, level) {
  const R = rng((seed ^ 0x5bd1e995) >>> 0), recent = [0];
  let s = 0;
  for (let k = 2; k <= level; k++) {
    const free = [];
    for (let i = 0; i < SKIES.length; i++) if (!recent.includes(i)) free.push(i);
    s = free[Math.floor(R() * free.length)];
    recent.push(s);
    if (recent.length > SKIES.length - 2) recent.shift();
  }
  return SKIES[s];
}

export const THEMES = ['scatter', 'village', 'checkpoint', 'slalom', 'depot', 'colonnade', 'sparse'];
const WEIGHT = { scatter: 1.6, village: 2, checkpoint: 2, slalom: 1.3, depot: 2, colonnade: 1.6, sparse: 0.7 };

// Раскладка круга: { sky, pits: [{ zc, half }], walls: [{ zc, h }], specs, rooms, zones, seed }.
// specs — укрытия: { cells: [{ main, decor }], on } (коробка — [x, низ, z, ширина, высота, глубина, цвет];
// on — номера укрытий, на которых это стоит); rooms — нутро домиков; zones — участки: { a, b, theme }.
export function layout(seed, level) {
  const own = (seed + Math.imul(level, 0x9e3779b1)) >>> 0;
  const R = rng(own), L = CFG.length, P = CFG.pit, W = CFG.wall;
  const rr = (a, b) => a + R() * (b - a), pick = (list) => list[Math.floor(R() * list.length)];
  const sky = skyOf(seed, level);

  // ---------------------------------------------------------------- преграды
  // Три–пять на круг (на первом — не больше четырёх), из них одна-две стены; порядок и промежутки случайны.
  const n = 3 + Math.floor(R() * (level === 1 ? 2 : 3)), nWalls = n >= 4 && R() < 0.55 ? 2 : 1;
  const obs = [];
  for (let i = 0; i < n; i++) obs.push(i < nWalls ? { wall: true, h: pick([9, 10, 10, 11]) * W.rung } : { wall: false, half: pick([1.8, 2.2, 2.2, 2.6]) });
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)), t = obs[i]; obs[i] = obs[j]; obs[j] = t; }
  // pre и post — сколько дороги до и после середины преграды остаётся без укрытий (подход, а за стеной — тросы)
  for (const o of obs) {
    o.pre = (o.wall ? W.depth / 2 : o.half) + 5;
    o.post = o.wall ? W.depth / 2 - 0.55 + W.zip + 4.5 : o.half + 5;
  }
  const D0 = 48, D1 = L - 40, GAP = 16;
  let free = D1 - D0 - (n - 1) * GAP, sw = 0;
  for (const o of obs) free -= o.pre + o.post;
  const wts = [];
  for (let i = 0; i <= n; i++) { wts.push(rr(0.25, 1)); sw += wts[i]; }
  // отметки сотен метров на полотне: преграда на них не встаёт
  const onMark = (o) => {
    for (let m = 100; m < L; m += 100) {
      if (o.wall ? Math.abs(o.d - m) < W.depth / 2 + 1.7 || (m > o.d + o.post - 5.2 && m < o.d + o.post - 3.4) : Math.abs(o.d - m) < o.half + 1.6) return true;
    }
    return false;
  };
  let d = D0;
  obs.forEach((o, i) => {
    d += (i ? GAP : 0) + (free * wts[i]) / sw;
    o.d = Math.round((d + o.pre) * 10) / 10;
    while (onMark(o)) o.d += 0.5;
    d = o.d + o.post;
  });
  const pits = obs.filter((o) => !o.wall).map((o) => ({ zc: -o.d, half: o.half }));
  const walls = obs.filter((o) => o.wall).map((o) => ({ zc: -o.d, h: o.h }));

  // ---------------------------------------------------------------- укрытия
  const specs = [], rooms = [], used = [];
  let lo = 0, hi = 0;      // свободный отрезок дороги, который сейчас застраивается
  // Место под укрытие: свободно ли оно (и целиком ли на своём отрезке) — тогда занято им.
  const claim = (x0, x1, z0, z1) => {
    if (x0 < -10.001 || x1 > 10.001 || z1 > -lo || z0 < -hi) return false;
    for (const u of used) if (x0 < u[1] && x1 > u[0] && z0 < u[3] && z1 > u[2]) return false;
    used.push([x0, x1, z0, z1]);
    return true;
  };
  const solid = (main, decor = [], on = []) => specs.push({ cells: [{ main, decor }], on }) - 1;
  const fit = (x, hw) => Math.max(-9.4 + hw, Math.min(9.4 - hw, x));

  // домик: четыре стены-плиты и крыша; дверь и окна — накладки на стенах
  const hut = (x, z, w, dd, h) => {
    x = fit(x, w / 2 + 0.25);
    if (!claim(x - w / 2 - 0.3, x + w / 2 + 0.3, z - dd / 2 - 0.3, z + dd / 2 + 0.3)) return false;
    const t = 0.18, HUT = sky.hut, door = [x + (R() - 0.5) * (w - 2.1), 0, z + dd / 2 + 0.03, 0.95, 1.95, 0.08, DOOR];
    specs.push({
      on: [],
      cells: [
        { main: [x, 0, z + dd / 2 - t / 2, w, h, t, HUT], decor: [door] },
        { main: [x, 0, z - dd / 2 + t / 2, w, h, t, HUT], decor: [] },
        { main: [x - w / 2 + t / 2, 0, z, t, h, dd - 2 * t, HUT], decor: [[x - w / 2 - 0.03, 1.25, z, 0.08, 0.5, 0.7, DOOR]] },
        { main: [x + w / 2 - t / 2, 0, z, t, h, dd - 2 * t, HUT], decor: [[x + w / 2 + 0.03, 1.25, z, 0.08, 0.5, 0.7, DOOR]] },
        { main: [x, h, z, w + 0.5, 0.2, dd + 0.5, sky.roof], decor: [[x + w * 0.3, h + 0.2, z - dd * 0.3, 0.08, 1.3, 0.08, METAL]] },
      ],
    });
    rooms.push({ x0: x - w / 2, x1: x + w / 2, z0: z - dd / 2, z1: z + dd / 2 });
    return true;
  };
  // стенка от x0 до x1: низкая баррикада (за ней можно присесть) или высокая стена с рёбрами
  const fence = (x0, x1, z, tall) => {
    const w = x1 - x0, x = (x0 + x1) / 2, h = tall ? rr(2.3, 2.7) : 1.15, t = tall ? 0.4 : 0.55;
    if (w < 1 || !claim(x0, x1, z - t / 2 - 0.15, z + t / 2 + 0.15)) return false;
    const decor = [[x, h, z, w + 0.1, 0.08, t + 0.1, METAL]];
    if (tall) for (let k = 1, m = Math.min(3, Math.floor(w / 3)); k <= m; k++) decor.push([x0 + (w * k) / (m + 1), 0, z + t / 2 + 0.04, 0.3, h, 0.08, sky.wall[0]]);
    solid([x, 0, z, w, h, t, sky.wall[tall ? 1 : 0]], decor);
    return true;
  };
  // три ящика: два на земле и третий на них
  const stack = (x, z) => {
    x = fit(x + 0.65, 1.3) - 0.65;
    if (!claim(x - 0.7, x + 1.95, z - 0.7, z + 0.75)) return false;
    const a = solid([x, 0, z, 1.25, 1.25, 1.25, CRATE]), b = solid([x + 1.3, 0, z + 0.1, 1.2, 1.2, 1.2, CRATE_2]);
    solid([x + 0.6, 1.25, z, 1.15, 1.15, 1.15, CRATE_2], [], [a, b]);
    return true;
  };
  // пирамида: три, на них два, на них один
  const pyramid = (x, z) => {
    x = fit(x, 2);
    if (!claim(x - 2, x + 2, z - 0.7, z + 0.7)) return false;
    const a = solid([x - 1.3, 0, z, 1.25, 1.25, 1.25, CRATE]), b = solid([x, 0, z, 1.25, 1.25, 1.25, CRATE_2]), c = solid([x + 1.3, 0, z, 1.25, 1.25, 1.25, CRATE]);
    const e = solid([x - 0.65, 1.25, z, 1.2, 1.2, 1.2, CRATE_2], [], [a, b]), f = solid([x + 0.65, 1.25, z, 1.2, 1.2, 1.2, CRATE], [], [b, c]);
    solid([x, 2.45, z, 1.1, 1.1, 1.1, CRATE_2], [], [e, f]);
    return true;
  };
  // ряд ящиков вдоль или поперёк дороги; на одном из них иногда стоит ещё один
  const row = (x, z, k, along) => {
    const len = k * 1.3;
    x = fit(x, along ? 0.7 : len / 2 + 0.1);
    if (!claim(x - (along ? 0.7 : len / 2 + 0.1), x + (along ? 0.7 : len / 2 + 0.1), z - (along ? len / 2 + 0.1 : 0.7), z + (along ? len / 2 + 0.1 : 0.7))) return false;
    const top = R() < 0.5 ? Math.floor(R() * k) : -1;
    for (let i = 0; i < k; i++) {
      const o = (i - (k - 1) / 2) * 1.3, cx = along ? x : x + o, cz = along ? z + o : z, col = (i & 1) ? CRATE_2 : CRATE;
      const a = solid([cx, 0, cz, 1.22, 1.22, 1.22, col]);
      if (i === top) solid([cx, 1.22, cz, 1.1, 1.1, 1.1, col === CRATE ? CRATE_2 : CRATE], [], [a]);
    }
    return true;
  };
  // контейнер: вдоль дороги или поперёк
  const container = (x, z, along) => {
    const len = rr(4.6, 5.8), w = along ? 2.4 : len, dd = along ? len : 2.4, h = 2.5, col = pick(CANS);
    x = fit(x, w / 2);
    if (!claim(x - w / 2 - 0.1, x + w / 2 + 0.1, z - dd / 2 - 0.1, z + dd / 2 + 0.15)) return false;
    solid([x, 0, z, w, h, dd, col], [
      [x - w / 4, 0.1, z + dd / 2 + 0.03, 0.12, h - 0.2, 0.06, METAL], [x + w / 4, 0.1, z + dd / 2 + 0.03, 0.12, h - 0.2, 0.06, METAL],
      [x, h, z, w + 0.06, 0.06, dd + 0.06, METAL],
    ]);
    return true;
  };
  const pillar = (x, z, h) => {
    x = fit(x, 0.5);
    if (!claim(x - 0.5, x + 0.5, z - 0.5, z + 0.5)) return false;
    solid([x, 0, z, 0.75, h, 0.75, sky.wall[1]], [[x, h, z, 0.95, 0.14, 0.95, METAL]]);
    return true;
  };
  // арка: два столба и перекладина на них — одно укрытие из трёх ячеек
  const arch = (x, z, span, h) => {
    if (!claim(x - span / 2 - 0.5, x + span / 2 + 0.5, z - 0.5, z + 0.5)) return false;
    specs.push({
      on: [],
      cells: [
        { main: [x - span / 2, 0, z, 0.75, h, 0.75, sky.wall[1]], decor: [] },
        { main: [x + span / 2, 0, z, 0.75, h, 0.75, sky.wall[1]], decor: [] },
        { main: [x, h, z, span + 0.95, 0.45, 0.9, sky.wall[0]], decor: [[x, h + 0.45, z, span + 1.05, 0.07, 1, METAL]] },
      ],
    });
    return true;
  };

  const FILL = {
    // вразброс, как было: что-нибудь одно каждые 15–23 м
    scatter(a, b) {
      for (let q = a + rr(2, 7); q < b - 2; q += rr(15, 23)) {
        const k = R(), x = rr(-7.3, 7.3), z = -q;
        if (k < 0.38) hut(x, z, rr(3, 3.8), rr(3, 3.8), rr(2.5, 2.9));
        else if (k < 0.62) { const w = rr(2.6, 4.2), c = fit(x, w / 2); fence(c - w / 2, c + w / 2, z, false); }
        else if (k < 0.82) stack(x, z);
        else if (k < 0.92) container(x, z, R() < 0.5);
        else pillar(x, z, rr(2.6, 3.4));
      }
    },
    // деревня: домики по обе стороны, улица посередине
    village(a, b) {
      for (let q = a + rr(3, 5); q < b - 3; q += rr(9, 12)) {
        for (const s of [-1, 1]) if (R() < 0.78) hut(s * rr(5.6, 7.4), -q + rr(-1.2, 1.2), rr(3, 4.4), rr(3, 4.2), rr(2.4, 3));
        if (R() < 0.3) { const c = rr(-1.8, 1.8); if (R() < 0.5) stack(c - 0.6, -q); else fence(c - 1.5, c + 1.5, -q, false); }
      }
    },
    // заставы: ряды стенок от стены до стены с проходами
    checkpoint(a, b) {
      let side = R() < 0.5 ? 1 : -1;
      for (let q = a + rr(3, 6); q < b - 2; q += rr(10.5, 14.5)) {
        const z = -q, tall = R() < 0.35, k = R();
        if (k < 0.4) {
          const g = rr(3.2, 4.6), c = rr(-1, 1) * (g / 2 - 0.9);
          fence(-10, c - g / 2, z, tall); fence(c + g / 2, 10, z, tall);
        } else if (k < 0.75) {
          const c = rr(-0.6, 0.6), m = rr(1.3, 2.1);
          fence(-10, -rr(5.2, 6.5), z, tall); fence(c - m, c + m, z, tall && R() < 0.5); fence(rr(5.2, 6.5), 10, z, tall);
        } else {
          side = -side;
          const e = rr(0.8, 2.5);
          if (side < 0) fence(-10, -e, z, tall); else fence(e, 10, z, tall);
        }
      }
    },
    // змейка: высокие стены поочерёдно от левой и от правой стены, каждая — за середину дороги
    slalom(a, b) {
      let side = R() < 0.5 ? 1 : -1;
      for (let q = a + rr(3, 5); q < b - 2; q += rr(9, 12), side = -side) {
        const e = rr(1.5, 3.5);
        if (side < 0) fence(-10, e, -q, true); else fence(-e, 10, -q, true);
      }
    },
    // склад: контейнеры, штабели и ряды ящиков
    depot(a, b) {
      const some = (x, z) => {
        const k = R();
        if (k < 0.26) container(x, z, R() < 0.6); else if (k < 0.46) pyramid(x, z); else if (k < 0.76) stack(x, z); else row(x, z, 2 + Math.floor(R() * 3), R() < 0.5);
      };
      for (let q = a + rr(3, 5); q < b - 3.5; q += rr(7, 10)) {
        const x = rr(-7.6, 7.6);
        some(x, -q);
        if (R() < 0.45) some((x < 0 ? 1 : -1) * rr(3, 7.6), -q + rr(-1, 1));
      }
    },
    // колоннада: арки поперёк дороги через равные промежутки
    colonnade(a, b) {
      const span = rr(3.6, 5), h = pick([2.9, 3.2, 3.5]), two = R() < 0.4, step = rr(8, 10.5);
      for (let q = a + rr(3, 5); q < b - 2; q += step) {
        const z = -q;
        if (two) {
          for (const s of [-1, 1]) if (R() < 0.85) arch(s * 5, z, 3.4, h); else pillar(s * (5 + 1.7 * (R() < 0.5 ? 1 : -1)), z, h);
        } else {
          if (R() < 0.85) arch(0, z, span, h); else pillar((span / 2) * (R() < 0.5 ? 1 : -1), z, h);
          pillar(-7.6, z, h + 0.45); pillar(7.6, z, h + 0.45);
          if (R() < 0.35) { if (R() < 0.5) fence(-10, -8.15, z, false); else fence(8.15, 10, z, false); }
        }
      }
    },
    // пустырь: почти ничего
    sparse(a, b) {
      for (let q = a + rr(6, 14); q < b - 2; q += rr(20, 28)) {
        const x = rr(-6, 6);
        if (R() < 0.5) fence(x - 1.6, x + 1.6, -q, false); else stack(x, -q);
      }
    },
  };

  // участки: дорога между преградами кусками по 34–56 м, у соседних застройка разная
  const fav = [];
  while (fav.length < 2) { const t = pick(THEMES); if (t !== 'sparse' && !fav.includes(t)) fav.push(t); }
  const zones = [], count = {};
  let last = '';
  const theme = () => {
    let sum = 0;
    const w = THEMES.map((t) => { const v = t === last ? 0 : (WEIGHT[t] * (fav.includes(t) ? 3.5 : 1)) / (1 + 1.5 * (count[t] || 0)); sum += v; return v; });
    let r = R() * sum, i = 0;
    while (i < w.length - 1 && r >= w[i]) r -= w[i++];
    last = THEMES[i]; count[last] = (count[last] || 0) + 1;
    return last;
  };
  const build = (a, b) => {
    lo = a; hi = b;
    while (b - a > 5) {
      let len = rr(34, 56);
      if (b - a - len < 22) len = b - a;
      const t = theme();
      zones.push({ a, b: a + len, theme: t });
      FILL[t](a, a + len);
      a += len;
    }
  };
  let from = 22;
  for (const o of obs) { build(from, o.d - o.pre); from = o.d + o.post; }
  build(from, L - 22);

  return { sky, pits, walls, specs, rooms, zones, fav, seed: own };
}
