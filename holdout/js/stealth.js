// Скрытность: видит ли машина игрока и как быстро она его замечает. Чистый модуль — проверяется в node.
//
// У каждой машины своя шкала замеченности, 0…1. Пока игрок у неё на виду, шкала растёт — тем быстрее, чем он
// ближе, выше (стоит или присел — по высоте головы), быстрее движется и лучше освещён. Пропал из виду — шкала
// держится секунду и спадает. Пороги: ST.suspect — машина насторожилась и идёт проверить место, ST.seen —
// увидела. Слух добавляет к шкале разом: шум слышен в своём радиусе, чем ближе — тем сильнее.
//
// Куст прячет полностью того, кто сидит в нём ниже его верха, — кроме машины, которая видела, как он туда вошёл,
// и машины ближе ST.bushNear метров. Сквозь куст не видно и того, кто стоит за ним.

export const ST = {
  K: 2.2,            // скорость шкалы в упор, на свету, стоя и на бегу, 1/с
  pow: 1.5,          // как быстро она падает с расстоянием
  suspect: 0.35,     // насторожилась
  seen: 1,           // увидела
  hold: 1.0,         // столько секунд шкала держится, когда игрок пропал из виду
  decay: 0.22,       // и так спадает, 1/с
  close: 2.5,        // ближе этого машина чует игрока и спиной
  closeRate: 2.5,
  bushNear: 2.0,     // с такого расстояния куст не прячет
  half: 0.6,         // видна только голова или только корпус
  still: 0.55,       // доля для стоящего неподвижно; на бегу — 1
  run: 3.4,          // скорость бега игрока, м/с
  eye: 1.6,          // высота головы стоящего; ниже — заметен хуже
  lamp: 0.9,         // включённый фонарь виден как свет
  dark: 0.12,        // меньше этого освещённость не считается
  alarm: 0.2,        // прибавка к скорости шкалы за каждую ступень тревоги района
  enter: 1.0,        // машина «видела, как вошёл»: игрок был у неё на виду не раньше этого, с
  enterMin: 0.15,    // и её шкала была не ниже этого
};

// Радиусы, в которых слышен шум, м. Ящики, дверцы и двери шума не дают: обыск машин не зовёт.
export const NOISE = { run: 12, sneak: 1.2, land: 8, shot: 48, impact: 14, hit: 7, drop: 4, glass: 26 };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Скорость роста шкалы, 1/с. o: { d — расстояние от глаза машины до головы, sight — как далеко машина видит,
// light — освещённость игрока 0…1, eye — высота его головы над ногами, speed — его скорость, lamp — горит ли
// фонарь, frac — какая часть тела видна (1, 0.5 или 0), alarm — тревога района, infov — в поле ли зрения }.
export function exposure(o) {
  if (o.frac <= 0 || o.d >= o.sight) return 0;
  // за спиной машина чует только вплотную — и тем хуже, чем ниже и медленнее игрок: подкрасться сзади можно
  if (!o.infov) return o.d < ST.close ? ST.closeRate * 0.5 * clamp(o.eye / ST.eye, 0.4, 1.1) * (ST.still + (1 - ST.still) * Math.min(1, o.speed / ST.run)) : 0;
  const light = clamp(Math.max(o.light, o.lamp ? ST.lamp : 0), ST.dark, 1);
  const posture = clamp(o.eye / ST.eye, 0.4, 1.1);
  const move = ST.still + (1 - ST.still) * Math.min(1, o.speed / ST.run);
  const k = ST.K * (1 - o.d / o.sight) ** ST.pow * light * posture * move * (o.frac < 1 ? ST.half : 1) * (1 + ST.alarm * (o.alarm || 0));
  return o.d < ST.close ? Math.max(k, ST.closeRate) : k;
}

// Шаг шкалы: rate — скорость роста (0 — не видит), since — сколько секунд не видит. Возвращает новую шкалу.
export function meterStep(m, rate, since, dt) {
  if (rate > 0) return Math.min(1.2, m + rate * dt);
  return since > ST.hold ? Math.max(0, m - ST.decay * dt) : m;
}

// Прибавка к шкале от шума в d метрах, слышного на r метров.
export const heard = (d, r) => (d >= r ? 0 : 0.25 + 0.5 * (1 - d / r));

// Сидит ли в кусте: bush — [x, z, полуширина, высота], headY — высота головы над землёй у куста.
export const hiddenIn = (bush, x, z, headY) => Math.abs(x - bush[0]) < bush[2] && Math.abs(z - bush[1]) < bush[2] && headY <= bush[3] + 0.15;

// Пересекает ли отрезок коробку.
export function segBox(ax, ay, az, bx, by, bz, x0, x1, y0, y1, z0, z1) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  for (let i = 0; i < 3; i++) {
    const o = i === 0 ? ax : i === 1 ? ay : az, d = i === 0 ? dx : i === 1 ? dy : dz, lo = i === 0 ? x0 : i === 1 ? y0 : z0, hi = i === 0 ? x1 : i === 1 ? y1 : z1;
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return false; continue; }
    let a = (lo - o) / d, b = (hi - o) / d;
    if (a > b) { const t = a; a = b; b = t; }
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return false;
  }
  return true;
}

// Закрывают ли кусты отрезок от глаза до точки. bushes — массив по 4 числа (x, z, полуширина, высота), base(x, z) —
// высота земли; skip — номер куста, который не в счёт (тот, в котором сидит сам игрок).
export function bushBlocks(bushes, base, ax, ay, az, bx, by, bz, skip = -1) {
  for (let i = 0; i < bushes.length; i += 4) {
    if (i === skip) continue;
    const x = bushes[i], z = bushes[i + 1], r = bushes[i + 2];
    if ((ax < x - r && bx < x - r) || (ax > x + r && bx > x + r) || (az < z - r && bz < z - r) || (az > z + r && bz > z + r)) continue;
    const g = base(x, z);
    if (segBox(ax, ay, az, bx, by, bz, x - r, x + r, g, g + bushes[i + 3], z - r, z + r)) return true;
  }
  return false;
}
