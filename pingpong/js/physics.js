import { TABLE, BALL, PHYS } from './config.js';

// Физика мяча без three.js и без аллокаций: полёт (тяжесть, сопротивление воздуха, эффект Магнуса),
// отскоки с учётом вращения, сетка, прогноз траектории и подбор удара в заданную точку стола.
// Мяч — простой объект: позиция, скорость, угловая скорость (рад/с) и своё время t.

const R = BALL.r;
const G = PHYS.g;
const TOP = TABLE.H + R;                   // высота центра мяча, лежащего на столе
const HW = TABLE.W / 2, HL = TABLE.L / 2;
const NET_TOP = TABLE.H + TABLE.netH;
const NET_HX = HW + TABLE.netOver;
const CORD = 0.004;                        // радиус троса по верху сетки

// Шаг симуляции. Игра, прогноз и подбор ударов шагают одинаково — поэтому расчётный удар
// прилетает ровно туда, куда его рассчитали.
export const STEP = 1 / 360;

export const EV = { TABLE: 1, NET: 2, FLOOR: 3, WALL: 4, ROLL: 5 };

export const rnd = (a, b) => a + Math.random() * (b - a);
export function gauss() {
  return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
}

export function makeBall() {
  return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, t: 0 };
}

export function copyBall(dst, src) {
  dst.x = src.x; dst.y = src.y; dst.z = src.z;
  dst.vx = src.vx; dst.vy = src.vy; dst.vz = src.vz;
  dst.wx = src.wx; dst.wy = src.wy; dst.wz = src.wz;
  dst.t = src.t;
  return dst;
}

// Свободный полёт на h секунд, метод средней точки.
function integrate(b, h) {
  const kD = PHYS.drag, kM = PHYS.magnus;
  let sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
  let ax = -kD * sp * b.vx + kM * (b.wy * b.vz - b.wz * b.vy);
  let ay = -kD * sp * b.vy + kM * (b.wz * b.vx - b.wx * b.vz) - G;
  let az = -kD * sp * b.vz + kM * (b.wx * b.vy - b.wy * b.vx);
  const mx = b.vx + ax * h * 0.5, my = b.vy + ay * h * 0.5, mz = b.vz + az * h * 0.5;
  sp = Math.sqrt(mx * mx + my * my + mz * mz);
  ax = -kD * sp * mx + kM * (b.wy * mz - b.wz * my);
  ay = -kD * sp * my + kM * (b.wz * mx - b.wx * mz) - G;
  az = -kD * sp * mz + kM * (b.wx * my - b.wy * mx);
  b.x += mx * h; b.y += my * h; b.z += mz * h;
  b.vx += ax * h; b.vy += ay * h; b.vz += az * h;
  const d = 1 - PHYS.spinDecay * h;
  b.wx *= d; b.wy *= d; b.wz *= d;
  b.t += h;
}

// Отскок от неподвижной поверхности с нормалью n (единичной, навстречу мячу).
// e — упругость по нормали, mu — трение, grip — какую долю скольжения точки касания гасит поверхность.
// Трение меняет и скорость, и вращение: топспин после отскока ускоряет мяч, подрезка — тормозит.
export function bounce(b, nx, ny, nz, e, mu, grip) {
  const vn = b.vx * nx + b.vy * ny + b.vz * nz;
  // скорость точки касания вдоль поверхности: u = v_t - r·(ω × n)
  const ux = b.vx - vn * nx - R * (b.wy * nz - b.wz * ny);
  const uy = b.vy - vn * ny - R * (b.wz * nx - b.wx * nz);
  const uz = b.vz - vn * nz - R * (b.wx * ny - b.wy * nx);
  const ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
  const jn = -(1 + e) * vn;
  const k = ul > 1e-9 ? Math.min(grip, (mu * jn) / ul) : 0;
  const dx = -k * ux, dy = -k * uy, dz = -k * uz;
  b.vx += jn * nx + dx; b.vy += jn * ny + dy; b.vz += jn * nz + dz;
  // Δω = -(3 / 2r) · n × Δv — мяч полый, момент инерции ⅔·m·r²
  const f = 1.5 / R;
  b.wx -= f * (ny * dz - nz * dy);
  b.wy -= f * (nz * dx - nx * dz);
  b.wz -= f * (nx * dy - ny * dx);
}

// Отскок от горизонтальной плоскости на высоте центра yc. Момент касания ищется внутри шага:
// скорость откатывается к нему, а остаток шага мяч летит уже после отскока. Так итог плавно зависит
// от начальных условий — без этого подбор ударов «спотыкается» на границах шагов.
// Возвращает скорость удара о плоскость.
function hitPlane(b, px, py, pz, h, yc, e, mu) {
  const f = py > yc ? (py - yc) / (py - b.y) : 0;
  const rest = (1 - f) * h;
  b.x = px + (b.x - px) * f;
  b.z = pz + (b.z - pz) * f;
  b.y = yc;
  b.vy += G * rest;
  const sp = -b.vy;
  bounce(b, 0, 1, 0, e, mu, PHYS.roll);
  b.x += b.vx * rest;
  b.y += b.vy * rest - 0.5 * G * rest * rest;
  b.z += b.vz * rest;
  b.vy -= G * rest;
  return sp;
}

const REST = 0.3; // отскок слабее этого — мяч уже катится

function roll(b, yc, h) {
  b.y = yc;
  b.vy = 0;
  const k = 1 - 1.6 * h;
  b.vx *= k; b.vz *= k;
}

// Один шаг мяча в мире: стол, сетка, пол, стены комнаты.
//   world: { floorE, floorMu, bounds: {x0, x1, z0, z1, y1} | null }
// Возвращает код события EV.* (0 — ничего не задели); в ev кладёт скорость удара и точку.
export function step(b, h, world, ev) {
  const px = b.x, py = b.y, pz = b.z;
  integrate(b, h);

  // --- сетка: плоскость z = 0 от стола до троса
  const crossed = (pz > 0) !== (b.z > 0);
  if ((crossed || (Math.abs(b.z) < R && b.z * b.vz < 0)) && Math.abs(b.x) < NET_HX + R * 0.5) {
    const yc = crossed ? py + (b.y - py) * (pz / (pz - b.z)) : b.y;
    if (yc > TABLE.H - R && yc < NET_TOP + R + CORD) {
      const side = pz !== 0 ? Math.sign(pz) : -Math.sign(b.vz);
      const d = yc - NET_TOP;
      ev.speed = Math.abs(b.vz); ev.x = b.x; ev.y = yc; ev.z = 0;
      if (d > 0) {
        // зацепил трос: отскок от цилиндра — низкое касание отбрасывает назад, высокое лишь подбрасывает
        const rr = R + CORD;
        const zc = side * Math.sqrt(Math.max(0, rr * rr - d * d));
        const ny = d / rr, nz = zc / rr;
        if (b.vy * ny + b.vz * nz < 0) {
          b.y = NET_TOP + d;
          b.z = zc;
          bounce(b, 0, ny, nz, PHYS.cordE, 0.3, PHYS.roll);
          return EV.NET;
        }
      } else {
        b.y = yc;
        b.z = side * (R + 0.001);
        b.vz *= -PHYS.netE;
        b.vx *= 0.5; b.vy *= 0.5;
        b.wx *= 0.4; b.wy *= 0.4; b.wz *= 0.4;
        return EV.NET;
      }
    }
  }

  // --- стол: только сверху
  if (b.y < TOP && b.vy < 0 && py >= TOP - 0.015) {
    const f = py > TOP ? (py - TOP) / (py - b.y) : 0;
    const cx = px + (b.x - px) * f, cz = pz + (b.z - pz) * f;
    if (Math.abs(cx) <= HW + 0.008 && Math.abs(cz) <= HL + 0.008) {
      ev.x = cx; ev.y = TOP; ev.z = cz;
      if (-b.vy < REST) {
        roll(b, TOP, h);
        return EV.ROLL;
      }
      ev.speed = hitPlane(b, px, py, pz, h, TOP, PHYS.tableE, PHYS.tableMu);
      return EV.TABLE;
    }
  }

  // --- пол
  if (b.y < R && b.vy < 0) {
    ev.x = b.x; ev.y = R; ev.z = b.z;
    if (-b.vy < REST) {
      roll(b, R, h);
      return EV.ROLL;
    }
    ev.speed = hitPlane(b, px, py, pz, h, R, world.floorE, world.floorMu);
    return EV.FLOOR;
  }

  // --- стены и потолок комнаты
  const w = world.bounds;
  if (w) {
    let hit = false;
    if (b.x < w.x0 + R && b.vx < 0) { b.x = w.x0 + R; b.vx *= -0.6; hit = true; }
    else if (b.x > w.x1 - R && b.vx > 0) { b.x = w.x1 - R; b.vx *= -0.6; hit = true; }
    if (b.z < w.z0 + R && b.vz < 0) { b.z = w.z0 + R; b.vz *= -0.6; hit = true; }
    else if (b.z > w.z1 - R && b.vz > 0) { b.z = w.z1 - R; b.vz *= -0.6; hit = true; }
    if (b.y > w.y1 - R && b.vy > 0) { b.y = w.y1 - R; b.vy *= -0.6; hit = true; }
    if (hit) {
      ev.speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
      ev.x = b.x; ev.y = b.y; ev.z = b.z;
      return EV.WALL;
    }
  }
  return 0;
}

// ------------------------------------------------------------------ прогноз

// Прогноз полёта: по отсчёту на каждый шаг (t, позиция, скорость, вращение) и список событий.
// Один общий буфер — следующий вызов trace() затирает предыдущий прогноз.
const STRIDE = 10, MAXN = 900;
export const TR = { n: 0, stride: STRIDE, data: new Float32Array(STRIDE * MAXN), events: [] };
const _t = makeBall(), _ev = { speed: 0, x: 0, y: 0, z: 0 };

export function trace(b0, world, tMax = 2.4) {
  copyBall(_t, b0);
  TR.events.length = 0;
  const n = Math.min(MAXN, Math.ceil(tMax / STEP)), d = TR.data;
  let i = 0;
  for (; i < n; i++) {
    const code = step(_t, STEP, world, _ev);
    const o = i * STRIDE;
    d[o] = _t.t; d[o + 1] = _t.x; d[o + 2] = _t.y; d[o + 3] = _t.z;
    d[o + 4] = _t.vx; d[o + 5] = _t.vy; d[o + 6] = _t.vz;
    d[o + 7] = _t.wx; d[o + 8] = _t.wy; d[o + 9] = _t.wz;
    if (code === EV.ROLL) { i++; break; }
    if (code) TR.events.push({ code, i, x: _ev.x, z: _ev.z });
  }
  TR.n = i;
  return TR;
}

// Отсчёт прогноза — обратно в объект-мяч. Время в прогнозе хранится во float32, поэтому
// точное время отсчёта считается от t0 — времени мяча, с которого строили прогноз.
export function sample(tr, i, out, t0) {
  const d = tr.data, o = i * STRIDE;
  out.t = t0 === undefined ? d[o] : t0 + (i + 1) * STEP;
  out.x = d[o + 1]; out.y = d[o + 2]; out.z = d[o + 3];
  out.vx = d[o + 4]; out.vy = d[o + 5]; out.vz = d[o + 6];
  out.wx = d[o + 7]; out.wy = d[o + 8]; out.wz = d[o + 9];
  return out;
}

// ------------------------------------------------------------ подбор удара

const _s = makeBall();
const _info = { netY: NaN, bx: 0, bz: 0, lx: 0, lz: 0, t: 0 };

function launch(p0, vx, vy, vz, w) {
  const b = _s;
  b.x = p0.x; b.y = p0.y; b.z = p0.z;
  b.vx = vx; b.vy = vy; b.vz = vz;
  b.wx = w.x; b.wy = w.y; b.wz = w.z;
  b.t = 0;
  _info.netY = NaN;
  return b;
}

// Полёт для подбора удара: ровно T секунд, без стола, сетки и пола — невязка в точке прилёта гладкая.
function fly(p0, vx, vy, vz, w, T) {
  const b = launch(p0, vx, vy, vz, w);
  while (b.t < T - 1e-9) {
    const h = Math.min(STEP, T - b.t), py = b.y, pz = b.z;
    integrate(b, h);
    if ((pz > 0) !== (b.z > 0)) _info.netY = py + (b.y - py) * (pz / (pz - b.z));
  }
}

// Полёт подачи: до первого отскока от стола и дальше до второго касания. Точки обоих касаний
// считаются внутри шага. false — мяч не долетел за разумное время.
function flyServe(p0, vx, vy, vz, w) {
  const b = launch(p0, vx, vy, vz, w);
  let bounced = false;
  while (b.t < 3) {
    const px = b.x, py = b.y, pz = b.z;
    integrate(b, STEP);
    if ((pz > 0) !== (b.z > 0)) _info.netY = py + (b.y - py) * (pz / (pz - b.z));
    if (b.y < TOP && b.vy < 0) {
      const f = py > TOP ? (py - TOP) / (py - b.y) : 0;
      const cx = px + (b.x - px) * f, cz = pz + (b.z - pz) * f;
      if (bounced) {
        _info.lx = cx; _info.lz = cz; _info.t = b.t - (1 - f) * STEP;
        return true;
      }
      _info.bx = cx; _info.bz = cz;
      bounced = true;
      hitPlane(b, px, py, pz, STEP, TOP, PHYS.tableE, PHYS.tableMu);
    }
  }
  return false;
}

// Метод Ньютона для трёх неизвестных (скорость удара) с численным якобианом.
// res(vx, vy, vz) кладёт невязку в _r и возвращает false, если мяч вообще не долетел.
const _r = [0, 0, 0], _v = [0, 0, 0];

function newton(res, tol) {
  const D = 0.02;
  for (let it = 0; it < 14; it++) {
    if (!res(_v[0], _v[1], _v[2])) return false;
    const rx = _r[0], ry = _r[1], rz = _r[2];
    if (Math.abs(rx) < tol && Math.abs(ry) < tol && Math.abs(rz) < tol) return true;
    if (!res(_v[0] + D, _v[1], _v[2])) return false;
    const a11 = (_r[0] - rx) / D, a21 = (_r[1] - ry) / D, a31 = (_r[2] - rz) / D;
    if (!res(_v[0], _v[1] + D, _v[2])) return false;
    const a12 = (_r[0] - rx) / D, a22 = (_r[1] - ry) / D, a32 = (_r[2] - rz) / D;
    if (!res(_v[0], _v[1], _v[2] + D)) return false;
    const a13 = (_r[0] - rx) / D, a23 = (_r[1] - ry) / D, a33 = (_r[2] - rz) / D;
    const det = a11 * (a22 * a33 - a23 * a32) - a12 * (a21 * a33 - a23 * a31) + a13 * (a21 * a32 - a22 * a31);
    if (Math.abs(det) < 1e-9) return false;
    let d1 = -(rx * (a22 * a33 - a23 * a32) - a12 * (ry * a33 - a23 * rz) + a13 * (ry * a32 - a22 * rz)) / det;
    let d2 = -(a11 * (ry * a33 - a23 * rz) - rx * (a21 * a33 - a23 * a31) + a13 * (a21 * rz - ry * a31)) / det;
    let d3 = -(a11 * (a22 * rz - ry * a32) - a12 * (a21 * rz - ry * a31) + rx * (a21 * a32 - a22 * a31)) / det;
    const m = Math.max(Math.abs(d1), Math.abs(d2), Math.abs(d3));
    if (m > 2.5) { const s = 2.5 / m; d1 *= s; d2 *= s; d3 *= s; }
    _v[0] += d1; _v[1] += d2; _v[2] += d3;
  }
  return false;
}

let _p0 = null, _wv = null, _tx = 0, _tz = 0, _T = 0;

// Удар в розыгрыше: через T секунд мяч должен опуститься на стол в точке (tx, tz).
function resRally(vx, vy, vz) {
  fly(_p0, vx, vy, vz, _wv, _T);
  _r[0] = _s.x - _tx; _r[1] = _s.y - TOP; _r[2] = _s.z - _tz;
  return true;
}

// Ищет скорость удара в розыгрыше. В out: vx, vy, vz и netY — высота мяча над плоскостью сетки.
export function solveShot(p0, tx, tz, T, w, out) {
  const dx = tx - p0.x, dz = tz - p0.z;
  const k = (1 + 0.06 * Math.hypot(dx, dz)) / T;
  _v[0] = dx * k; _v[1] = (TOP - p0.y + 0.5 * G * T * T) / T; _v[2] = dz * k;
  _p0 = p0; _wv = w; _tx = tx; _tz = tz; _T = T;
  if (!newton(resRally, 0.003) || Number.isNaN(_info.netY)) return false;
  out.vx = _v[0]; out.vy = _v[1]; out.vz = _v[2];
  out.netY = _info.netY;
  return true;
}

let _zb = 0;

// Подача: первый отскок — на линии z = zb, второй — в точке (tx, tz).
function resServe(vx, vy, vz) {
  if (!flyServe(_p0, vx, vy, vz, _wv)) return false;
  _r[0] = _info.lx - _tx; _r[1] = _info.bz - _zb; _r[2] = _info.lz - _tz;
  return true;
}

// Ищет подачу, у которой первый отскок приходится на долю frac пути от точки удара до цели.
// Чем ближе отскок к подающему, тем круче мяч вбит в стол и тем выше он идёт над сеткой.
// warm — начать с прошлого решения (соседнее frac). В out — ещё и bx, bz (первый отскок) и T.
export function solveServe(p0, tx, tz, frac, w, out, warm = false) {
  const dx = tx - p0.x, dz = tz - p0.z, d = Math.hypot(dx, dz);
  if (!warm) {
    // без воздуха и трения: t1² = h / (g · (d2 / (2·e·d1) - ½))
    const d1 = d * frac, d2 = d - d1, h = Math.max(0.03, p0.y - TOP);
    const q = d2 / (2 * PHYS.tableE * d1) - 0.5;
    if (q <= 0.02) return false;
    const t1 = Math.sqrt(h / (G * q)), vh = (d1 / t1) * 1.15;
    _v[0] = (dx / d) * vh; _v[1] = 0.5 * G * t1 - h / t1; _v[2] = (dz / d) * vh;
  }
  _p0 = p0; _wv = w; _tx = tx; _tz = tz; _zb = p0.z + dz * frac;
  if (!newton(resServe, 0.003) || Number.isNaN(_info.netY)) return false;
  out.vx = _v[0]; out.vy = _v[1]; out.vz = _v[2];
  out.netY = _info.netY; out.bx = _info.bx; out.bz = _info.bz; out.T = _info.t;
  return true;
}

const _w = { x: 0, y: 0, z: 0 }, _try = {};

// Удар из p0 в точку (tx, tz) стола. o: { pace — предел горизонтальной скорости, м/с;
// top — топспин (+) или подрезка (-), рад/с; side — боковое вращение вокруг вертикали;
// cork — «штопор» вдоль полёта; margin — запас над сеткой; serve — подача (с отскоком от своей половины) }.
// Из всех подходящих берётся самый быстрый и низкий удар, который проходит над сеткой с запасом
// и не быстрее pace. В out — скорость и вращение (vx..wz) и время полёта T. false — такого удара нет.
export function planShot(p0, tx, tz, o, out) {
  const dx = tx - p0.x, dz = tz - p0.z, d = Math.hypot(dx, dz) || 1;
  const ux = dx / d, uz = dz / d;
  const top = o.top || 0, side = o.side || 0, cork = o.cork || 0;
  // ось топспина — «вверх × направление полёта»
  _w.x = top * uz + cork * ux;
  _w.y = side;
  _w.z = -top * ux + cork * uz;
  const margin = o.margin ?? 0.04, pace = Math.max(1, o.pace ?? Infinity);
  if (o.serve) {
    const home = Math.sign(p0.z);
    // От пологой подачи к крутой: первая, что проходит над сеткой, — самая низкая и быстрая;
    // если она быстрее заданного темпа, идём дальше — к более высокой и медленной.
    let found = false, warm = false;
    for (let frac = 0.46; frac > 0.03; frac -= 0.015) {
      warm = solveServe(p0, tx, tz, frac, _w, _try, warm);
      if (!warm) continue;
      const bz = _try.bz * home;
      if (bz > HL - 0.05) break;     // дальше отскок уже мимо своей половины
      if (bz < 0.12 || Math.abs(_try.bx) > HW - 0.04) continue;
      if (_try.netY - (NET_TOP + R) < margin) continue;
      out.vx = _try.vx; out.vy = _try.vy; out.vz = _try.vz; out.T = _try.T;
      out.netY = _try.netY; out.bx = _try.bx; out.bz = _try.bz;
      found = true;
      if (Math.hypot(_try.vx, _try.vz) <= pace) break;
    }
    if (!found) return false;
    out.wx = _w.x; out.wy = _w.y; out.wz = _w.z;
    return true;
  }
  let T = d / Math.min(pace, 30);
  for (let i = 0; i < 30; i++, T *= 1.06) {
    if (!solveShot(p0, tx, tz, T, _w, out)) continue;
    if (out.netY - (NET_TOP + R) < margin) continue;
    out.wx = _w.x; out.wy = _w.y; out.wz = _w.z;
    out.T = T;
    return true;
  }
  return false;
}
