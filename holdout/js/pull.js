// Притянуть вещь рывком руки. Чистый модуль — проверяется в node.
//
// Рука показывает на вещь (луч контроллера), хват «цепляет» её — и вещь летит по дуге в руку, пока хват держат.
// Рывок руки на себя или вверх торопит её: чем сильнее рывок, тем короче полёт. Ни ловить, ни целиться точно не
// нужно. В сумку вещь кладут рукой за плечо — сама она туда не летит.

export const PULL = {
  range: 5,            // дальше не достать, м
  near: 0.1,           // ближе вдоль луча вещь уже не «под лучом»
  hand: 0.45,          // а вещь не дальше этого от руки берётся, куда бы рука ни смотрела
  base: 0.16, cone: 0.2,        // вещь «под лучом», если от луча до неё не больше base + cone · расстояние (в 1 м — 36 см, в 2 м — 56 см)
  keep: 1.4,           // уже подсвеченная вещь держится, пока от луча не дальше в keep раз: рамка не скачет между соседями
  lifts: [6.5, 3.2, 1.2, 0, -2.5],      // какой дугой лететь: пробуем от высокой к прямой и к провисшей — первая свободная
  flat: [0, 1.2, -2.5, 3.2, 6.5],        // из ящика и из шкафа — сначала прямая
  skipHand: 0.2,       // у самой руки преграды не в счёт
  follow: 10,          // вещь летит к руке, где бы та ни оказалась после рывка: цель догоняет руку с такой скоростью, 1/с
  reach: 1.0,          // ближе этого от руки вещь летит сразу, как сжат хват
  auto: 0.3,           // хват держат дольше стольких секунд — вещь летит в руку и без рывка; отпустили раньше — зацеп снят
  flick: 1.15,         // рывок: рука быстрее стольких м/с
  strong: 3.2,         // рывок сильнее этого уже не ускоряет
  tMin: 0.3, tMax: 0.95,        // полёт длится от tMin (рванул) до tMax (еле дёрнул) секунд
  g: 6.5,              // вещь летит по дуге: тяжесть в полёте мягче настоящей, дугу успеваешь прочесть
  open: 0.6,           // вещь долетела в раскрытую руку: столько секунд, чтобы сжать хват, — потом выпадет
  catchR: 0.2,         // летящую вещь можно перехватить хватом не дальше стольких метров от ладони
  buffer: 0.25,        // хват, нажатый не раньше чем за столько секунд до подлёта или до рамки, — ещё в счёт
  throwV: 1.5,         // отпустил руку быстрее — бросок, медленнее — просто уронил
};

// Под лучом ли точка p: луч из o по единичному d. Возвращает { t, score } (меньше — точнее) или null.
export function aimAt(ox, oy, oz, dx, dy, dz, px, py, pz, P = PULL, k = 1) {
  const x = px - ox, y = py - oy, z = pz - oz, t = x * dx + y * dy + z * dz;
  if (t < P.near || t > P.range) return null;
  const off = Math.sqrt(Math.max(0, x * x + y * y + z * z - t * t)), lim = (P.base + P.cone * t) * k;
  return off <= lim ? { t, score: off / lim + t * 0.04 } : null;
}

// Рывок ли это: v — скорость руки, u — единичное направление от руки к вещи. Возвращает силу рывка (м/с) или 0.
export function flick(vx, vy, vz, ux, uy, uz, P = PULL) {
  const sp = Math.hypot(vx, vy, vz);
  if (sp < P.flick) return 0;
  const back = -(vx * ux + vy * uy + vz * uz) / sp;      // 1 — точно на себя
  return back > 0.3 || vy / sp > 0.65 ? sp : 0;
}

// Вещь из (x, y, z) летит в руку (hx, hy, hz): по силе рывка sp — время полёта T и начальная скорость.
export function launch(x, y, z, hx, hy, hz, sp, P = PULL) {
  const d = Math.hypot(hx - x, hy - y, hz - z);
  const k = Math.max(0, Math.min(1, (sp - P.flick) / (P.strong - P.flick)));
  // вблизи полёт короче: вещь в полуметре от руки не должна лететь полсекунды
  const T = Math.max(P.tMin * Math.min(1, 0.5 + d * 0.25), (P.tMax - (P.tMax - P.tMin) * k) * Math.min(1, 0.2 + d * 0.3));
  return { T, vx: (hx - x) / T, vy: (hy - y) / T + 0.5 * P.g * T, vz: (hz - z) / T };
}

// Точка дуги: из s в h за время T, доля пути u (0…1), g — подъём (0 — прямая, меньше нуля — провис).
export function arcAt(sx, sy, sz, hx, hy, hz, T, g, u, out) {
  out.x = sx + (hx - sx) * u; out.y = sy + (hy - sy) * u + 0.5 * g * T * T * u * (1 - u); out.z = sz + (hz - sz) * u;
  return out;
}

// Какой дугой лететь из s в h. ray(x, y, z, dx, dy, dz, len) — расстояние до стены или len. skip — столько метров
// от вещи преграды не в счёт (она лежит на столе, в ящике). Возвращает { g, hits }: первая свободная дуга из
// lifts, а если свободной нет — та, что задевает меньше всего (hits — сколько её отрезков из 14 упёрлись).
const _a = { x: 0, y: 0, z: 0 }, _b = { x: 0, y: 0, z: 0 };
export function pickArc(ray, sx, sy, sz, hx, hy, hz, T, skip, P = PULL, lifts = P.lifts) {
  const N = 14;
  let best = null;
  for (const g of lifts) {
    let hits = 0;
    arcAt(sx, sy, sz, hx, hy, hz, T, g, 0, _a);
    for (let i = 1; i <= N; i++) {
      arcAt(sx, sy, sz, hx, hy, hz, T, g, i / N, _b);
      const dx = _b.x - _a.x, dy = _b.y - _a.y, dz = _b.z - _a.z, l = Math.hypot(dx, dy, dz);
      const free = Math.hypot(_a.x - sx, _a.y - sy, _a.z - sz) < skip || Math.hypot(_b.x - hx, _b.y - hy, _b.z - hz) < P.skipHand;
      if (!free && l > 1e-6 && ray(_a.x, _a.y, _a.z, dx / l, dy / l, dz / l, l) < l - 1e-5) hits++;
      _a.x = _b.x; _a.y = _b.y; _a.z = _b.z;
    }
    if (!hits) return { g, hits };
    if (!best || hits < best.hits) best = { g, hits };
  }
  return best;
}

// Зона за плечом: за головой, от плеч до макушки. Сюда убирают вещи и отсюда берут магазин.
export function overShoulder(px, py, pz, hx, hy, hz, yaw) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw), rx = px - hx, rz = pz - hz;
  const back = rx * sin + rz * cos, side = rx * cos - rz * sin, up = py - hy;
  return back > 0.02 && back < 0.5 && Math.abs(side) < 0.5 && up > -0.42 && up < 0.3;
}

// Как вещь лежит в кулаке. boxes — её модель [x, y, z, sx, sy, sz, …] (начало — середина основания).
// Возвращает { c — середина габарита, axis — 0 | 1 | 2, какая ось вещи встаёт вдоль кулака, thick — толщина
// поперёк ладони, fist — обхватывается ли кулаком (иначе лежит в горсти) }.
export function holdOf(boxes) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], b[a] - b[a + 3] / 2); hi[a] = Math.max(hi[a], b[a] + b[a + 3] / 2); }
  const d = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  let axis = 0;
  for (let a = 1; a < 3; a++) if (d[a] > d[axis] + 1e-6) axis = a;
  const other = [0, 1, 2].filter((a) => a !== axis).map((a) => d[a]), mid = Math.max(other[0], other[1]), thin = Math.min(other[0], other[1]);
  const long = d[axis] >= mid * 1.6 && mid <= 0.075;
  return { c, d, axis: long ? axis : 1, thick: long ? thin : d[0], fist: long };
}
