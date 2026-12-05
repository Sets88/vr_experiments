import { TABLE, BALL, PHYS, HL, HW } from './config.js';

// Физика бильярда. Шары катаются по плоскости стола (x, z), но вращение у каждого полное (wx, wy, wz):
//   — после удара шар сначала скользит: трение о сукно тормозит точку касания, пока шар не покатится.
//     Отсюда сами собой получаются накат, оттяжка и «клапштос» — биток уносит своё вращение за удар;
//   — катящийся шар медленно тормозит сопротивление качению;
//   — wy (боковой винт) гаснет сам и меняет отскок от борта;
//   — шары одинаковой массы обмениваются скоростью вдоль линии центров (без трения между шарами);
//   — борта — отрезки с губками у луз; шар, центр которого зашёл в круг лузы, сыгран.
// Шаг фиксированный, поэтому расчёт соперника «в уме» (simulate) точно совпадает с тем, что будет на столе.

export const STEP = 1 / 600;
const R = BALL.r, G = PHYS.g;

// ------------------------------------------------------------------ геометрия стола

// Лузы: 0..3 — угловые, 4..5 — средние. (ax, az) — куда целить шар, чтобы он зашёл.
export const POCKETS = [];
// Борта: нос (a → b) и две губки (от концов носа наружу, к лузам). ja / jb — внешние концы губок.
export const RAILS = [];
// Все отрезки, от которых отскакивает шар.
export const SEGS = [];

{
  const { cornerCut: m, sideCut: s, cushion: c, cornerPocket: cp, sidePocket: sp } = TABLE;
  for (const sz of [1, -1]) {
    for (const sx of [1, -1]) {
      POCKETS.push({ x: sx * (HW + cp.off), z: sz * (HL + cp.off), r: cp.r, corner: true, ax: sx * (HW - 0.012), az: sz * (HL - 0.012), sx, sz });
    }
  }
  for (const sx of [1, -1]) POCKETS.push({ x: sx * (HW + sp.off), z: 0, r: sp.r, corner: false, ax: sx * (HW + 0.004), az: 0, sx, sz: 0 });

  for (const sx of [1, -1]) {
    for (const sz of [1, -1]) {
      // половина длинного борта: от средней лузы до угловой
      RAILS.push({
        a: [sx * HW, sz * s], b: [sx * HW, sz * (HL - m)],
        ja: [sx * (HW + c), sz * (s - 0.01)], jb: [sx * (HW + c), sz * (HL - m + c)],
      });
    }
  }
  for (const sz of [1, -1]) {
    RAILS.push({
      a: [-(HW - m), sz * HL], b: [HW - m, sz * HL],
      ja: [-(HW - m + c), sz * (HL + c)], jb: [HW - m + c, sz * (HL + c)],
    });
  }
  for (const r of RAILS) {
    SEGS.push([r.a[0], r.a[1], r.b[0], r.b[1]], [r.a[0], r.a[1], r.ja[0], r.ja[1]], [r.b[0], r.b[1], r.jb[0], r.jb[1]]);
  }
}

// ------------------------------------------------------------------------ шары

export function makeBall(id) {
  return { id, x: 0, z: 0, vx: 0, vz: 0, wx: 0, wy: 0, wz: 0, on: false };
}

export function makeBalls(n = 16) {
  return Array.from({ length: n }, (_, i) => makeBall(i));
}

export function copyBalls(dst, src) {
  for (let i = 0; i < src.length; i++) {
    const a = dst[i], b = src[i];
    a.x = b.x; a.z = b.z; a.vx = b.vx; a.vz = b.vz; a.wx = b.wx; a.wy = b.wy; a.wz = b.wz; a.on = b.on;
  }
  return dst;
}

export function halt(b) {
  b.vx = b.vz = b.wx = b.wy = b.wz = 0;
}

export const isMoving = (b) => b.on && (b.vx !== 0 || b.vz !== 0 || b.wx !== 0 || b.wz !== 0);

export function anyMoving(balls) {
  for (const b of balls) if (isMoving(b)) return true;
  return false;
}

// Удар кием: направление (dx, dz) — единичное, speed — скорость битка,
// a / b — смещение точки удара от центра в радиусах: a > 0 — правее, b > 0 — выше (накат), b < 0 — оттяжка.
export function strike(ball, dx, dz, speed, a = 0, b = 0) {
  ball.vx = dx * speed;
  ball.vz = dz * speed;
  const k = (2.5 * speed) / R;
  // ось наката — (ŷ × d) = (dz, 0, -dx); правый винт крутит шар против часовой, если смотреть сверху
  ball.wx = k * b * dz;
  ball.wz = -k * b * dx;
  ball.wy = k * a;
}

// --------------------------------------------------------------------------- шаг

const NEAR_X = HW - R - 0.002, NEAR_Z = HL - R - 0.002;

// ev — куда сообщать о событиях (любой метод можно не задавать):
//   ball(i, j, speed) — шары столкнулись,  cushion(i, speed) — шар ударился о борт,  pocket(i, p) — шар в лузе.
export function step(balls, dt, ev) {
  const n = balls.length;

  for (let i = 0; i < n; i++) {
    const b = balls[i];
    if (!b.on) continue;
    if (b.wy !== 0) {
      const dw = ((2.5 * PHYS.spin * G) / R) * dt;
      b.wy = Math.abs(b.wy) <= dw ? 0 : b.wy - Math.sign(b.wy) * dw;
    }
    if (b.vx === 0 && b.vz === 0 && b.wx === 0 && b.wz === 0) continue;
    // скорость точки касания относительно сукна
    const ux = b.vx + R * b.wz, uz = b.vz - R * b.wx;
    const u = Math.hypot(ux, uz);
    if (u > 0.003) {
      const du = 3.5 * PHYS.slide * G * dt;
      if (du >= u) {
        // проскальзывание кончилось — дальше шар катится
        b.vx -= (2 / 7) * ux;
        b.vz -= (2 / 7) * uz;
        b.wx = b.vz / R;
        b.wz = -b.vx / R;
      } else {
        const kx = ux / u, kz = uz / u, f = PHYS.slide * G * dt;
        b.vx -= f * kx;
        b.vz -= f * kz;
        b.wx += (2.5 / R) * f * kz;
        b.wz -= (2.5 / R) * f * kx;
      }
    } else {
      const sp = Math.hypot(b.vx, b.vz), dv = PHYS.roll * G * dt;
      if (dv >= sp) b.vx = b.vz = b.wx = b.wz = 0;
      else {
        const k = (sp - dv) / sp;
        b.vx *= k;
        b.vz *= k;
        b.wx = b.vz / R;
        b.wz = -b.vx / R;
      }
    }
    b.x += b.vx * dt;
    b.z += b.vz * dt;
  }

  // шар о шар
  for (let i = 0; i < n; i++) {
    const a = balls[i];
    if (!a.on) continue;
    for (let j = i + 1; j < n; j++) {
      const b = balls[j];
      if (!b.on) continue;
      const dx = b.x - a.x;
      if (dx > 2 * R || dx < -2 * R) continue;
      const dz = b.z - a.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= 4 * R * R || d2 < 1e-12) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
      const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      // раздвинуть, чтобы не слипались
      const push = (2 * R - d) / 2;
      a.x -= nx * push; a.z -= nz * push;
      b.x += nx * push; b.z += nz * push;
      if (rel >= 0) continue;
      const p = ((1 + PHYS.ballE) / 2) * rel;
      a.vx += p * nx; a.vz += p * nz;
      b.vx -= p * nx; b.vz -= p * nz;
      ev?.ball?.(i, j, -rel);
    }
  }

  // борта и лузы
  for (let i = 0; i < n; i++) {
    const b = balls[i];
    if (!b.on) continue;
    if (b.x < NEAR_X && b.x > -NEAR_X && b.z < NEAR_Z && b.z > -NEAR_Z) continue;
    let gone = -1;
    for (let p = 0; p < 6; p++) {
      const P = POCKETS[p], dx = b.x - P.x, dz = b.z - P.z;
      if (dx * dx + dz * dz < P.r * P.r) { gone = p; break; }
    }
    // страховка: шар, каким-то чудом вылетевший за борта, считается упавшим в ближайшую лузу
    if (gone < 0 && (Math.abs(b.x) > HW + 0.07 || Math.abs(b.z) > HL + 0.07)) gone = nearestPocket(b.x, b.z);
    if (gone >= 0) {
      b.on = false;
      halt(b);
      ev?.pocket?.(i, gone);
      continue;
    }
    for (let s = 0; s < SEGS.length; s++) {
      const S = SEGS[s];
      const ex = S[2] - S[0], ez = S[3] - S[1];
      let t = ((b.x - S[0]) * ex + (b.z - S[1]) * ez) / (ex * ex + ez * ez);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const cx = S[0] + ex * t, cz = S[1] + ez * t;
      const dx = b.x - cx, dz = b.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= R * R || d2 < 1e-12) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
      b.x = cx + nx * R;
      b.z = cz + nz * R;
      const vn = b.vx * nx + b.vz * nz;
      if (vn >= 0) continue;
      // касательная t̂ = ŷ × n̂; боковой винт двигает точку касания вдоль борта
      const tx = nz, tz = -nx;
      let vt = b.vx * tx + b.vz * tz;
      const slip = vt - R * b.wy, lim = PHYS.cushionMu * (1 + PHYS.cushionE) * -vn;
      const dvt = -Math.max(-lim, Math.min(lim, (2 / 7) * slip));
      vt += dvt;
      b.wy -= (2.5 / R) * dvt;
      const vn2 = -PHYS.cushionE * vn;
      b.vx = vn2 * nx + vt * tx;
      b.vz = vn2 * nz + vt * tz;
      b.wx = (PHYS.cushionRoll * b.vz) / R;
      b.wz = (-PHYS.cushionRoll * b.vx) / R;
      ev?.cushion?.(i, -vn);
    }
  }
}

export function nearestPocket(x, z) {
  let best = 0, bd = Infinity;
  for (let p = 0; p < 6; p++) {
    const d = Math.hypot(x - POCKETS[p].x, z - POCKETS[p].z);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

// Прогон удара до полной остановки шаров. Возвращает итог: первый задетый битком шар, сыгранные шары,
// упал ли биток, сколько шло времени. balls меняется на месте — передавайте копию.
const _res = { first: -1, pocketed: [], scratch: false, cushions: 0, time: 0 };
const _simEv = {
  ball(i, j) { if (_res.first < 0 && (i === 0 || j === 0)) _res.first = i === 0 ? j : i; },
  cushion() { _res.cushions++; },
  pocket(i) { if (i === 0) _res.scratch = true; else _res.pocketed.push(i); },
};

export function simulate(balls, maxTime = 25) {
  _res.first = -1;
  _res.pocketed = [];
  _res.scratch = false;
  _res.cushions = 0;
  let t = 0;
  while (t < maxTime && anyMoving(balls)) {
    step(balls, STEP, _simEv);
    t += STEP;
  }
  _res.time = t;
  return _res;
}

// ------------------------------------------------------------------- геометрия ударов

// Свободен ли путь шара из (x0, z0) в (x1, z1): не задевает ли он другие шары. skip — номера, которые не считать.
export function pathClear(balls, x0, z0, x1, z1, skipA = -1, skipB = -1, gap = 2 * R) {
  const ex = x1 - x0, ez = z1 - z0, len2 = ex * ex + ez * ez;
  for (const b of balls) {
    if (!b.on || b.id === skipA || b.id === skipB) continue;
    let t = len2 > 0 ? ((b.x - x0) * ex + (b.z - z0) * ez) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = b.x - (x0 + ex * t), dz = b.z - (z0 + ez * t);
    if (dx * dx + dz * dz < gap * gap) return false;
  }
  return true;
}

// Куда прикатится биток по прямой (dx, dz): до первого шара или борта. Для линии прицела.
//   out: { dist, ball (номер или -1), gx, gz — где окажется биток в момент касания,
//          ox, oz — куда пойдёт задетый шар, cx, cz — куда отойдёт биток (единичные векторы) }
export function castAim(balls, cue, dx, dz, out) {
  let best = Infinity, hit = -1;
  for (const b of balls) {
    if (!b.on || b === cue) continue;
    const px = b.x - cue.x, pz = b.z - cue.z;
    const along = px * dx + pz * dz;
    if (along <= 0) continue;
    const perp2 = px * px + pz * pz - along * along;
    if (perp2 >= 4 * R * R) continue;
    const t = along - Math.sqrt(4 * R * R - perp2);
    if (t < best) { best = t; hit = b.id; }
  }
  // борта — как прямоугольник, отступивший на радиус
  let wall = Infinity;
  if (dx > 1e-9) wall = Math.min(wall, (HW - R - cue.x) / dx);
  else if (dx < -1e-9) wall = Math.min(wall, (-HW + R - cue.x) / dx);
  if (dz > 1e-9) wall = Math.min(wall, (HL - R - cue.z) / dz);
  else if (dz < -1e-9) wall = Math.min(wall, (-HL + R - cue.z) / dz);
  wall = Math.max(0, wall);

  if (hit < 0 || wall < best) {
    out.ball = -1;
    out.dist = wall;
    out.gx = cue.x + dx * wall;
    out.gz = cue.z + dz * wall;
    out.ox = out.oz = out.cx = out.cz = 0;
    return out;
  }
  const b = balls[hit];
  out.ball = hit;
  out.dist = Math.max(0, best);
  out.gx = cue.x + dx * out.dist;
  out.gz = cue.z + dz * out.dist;
  const nx = (b.x - out.gx) / (2 * R), nz = (b.z - out.gz) / (2 * R);
  out.ox = nx;
  out.oz = nz;
  // биток без вращения уходит по касательной
  const dn = dx * nx + dz * nz;
  let tx = dx - dn * nx, tz = dz - dn * nz;
  const tl = Math.hypot(tx, tz);
  if (tl > 1e-4) { tx /= tl; tz /= tl; } else tx = tz = 0;
  out.cx = tx;
  out.cz = tz;
  out.cut = dn;   // косинус угла резки
  return out;
}

// ------------------------------------------------------------------ расстановка

// Можно ли поставить шар id в (x, z): в поле и не вплотную к другим шарам.
export function spotFree(balls, x, z, id = -1, gap = 2 * R + 0.0005) {
  if (Math.abs(x) > HW - R || Math.abs(z) > HL - R) return false;
  for (const b of balls) {
    if (!b.on || b.id === id) continue;
    const dx = b.x - x, dz = b.z - z;
    if (dx * dx + dz * dz < gap * gap) return false;
  }
  return true;
}

// Ближайшее к (x, z) свободное место (поиск по спирали). zMin / zMax ограничивают зону (дом при разбое).
export function freeSpot(balls, x, z, id = -1, zMin = -HL + R, zMax = HL - R) {
  x = Math.max(-HW + R, Math.min(HW - R, x));
  z = Math.max(zMin, Math.min(zMax, z));
  if (spotFree(balls, x, z, id)) return { x, z };
  for (let ring = 1; ring < 60; ring++) {
    const rad = ring * 0.012, n = 8 + ring * 4;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const px = x + Math.cos(a) * rad, pz = z + Math.sin(a) * rad;
      if (pz < zMin || pz > zMax) continue;
      if (spotFree(balls, px, pz, id)) return { x: px, z: pz };
    }
  }
  return { x, z };
}

// Пирамида: возвращает позиции для ids по порядку рядов, вершина — в (0, apexZ), ряды уходят в -Z.
export function rackSpots(rows, apexZ) {
  const d = 2 * R + 0.0004, spots = [];
  rows.forEach((count, row) => {
    for (let k = 0; k < count; k++) spots.push({ x: (k - (count - 1) / 2) * d, z: apexZ - row * d * Math.sqrt(3) / 2 });
  });
  return spots;
}

// Нормальное распределение (Бокс — Мюллер) от заданного генератора.
export function gauss(rnd = Math.random) {
  let u = 0;
  while (u < 1e-9) u = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}
