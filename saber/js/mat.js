// Математика без three.js: жёсткие преобразования (поворот и сдвиг) в массивах из 16 чисел, уложенных как
// Matrix4.elements, кватернионы [x, y, z, w] и расстояние между отрезками. Модуль читают и разрез, и физика
// тел — они проверяются отдельно, без браузера.

export const mat = () => { const e = new Float64Array(16); e[0] = e[5] = e[10] = e[15] = 1; return e; };

// out = e × сдвиг (tx, ty, tz) × поворот: вокруг Y на ry, потом вокруг X на rx, потом вокруг Z на rz.
// out и e могут быть одним массивом.
export function joint(out, e, tx, ty, tz, rx, ry, rz) {
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  const r00 = cy * cz + sy * sx * sz, r01 = -cy * sz + sy * sx * cz, r02 = sy * cx;
  const r10 = cx * sz, r11 = cx * cz, r12 = -sx;
  const r20 = -sy * cz + cy * sx * sz, r21 = sy * sz + cy * sx * cz, r22 = cy * cx;
  for (let i = 0; i < 3; i++) {
    const a = e[i], b = e[4 + i], c = e[8 + i];
    out[i] = a * r00 + b * r10 + c * r20;
    out[4 + i] = a * r01 + b * r11 + c * r21;
    out[8 + i] = a * r02 + b * r12 + c * r22;
    out[12 + i] = a * tx + b * ty + c * tz + e[12 + i];
  }
  out[3] = out[7] = out[11] = 0; out[15] = 1;
  return out;
}

// Матрица из трёх осей (единичных и взаимно перпендикулярных) и начала координат.
export function basis(e, xx, xy, xz, yx, yy, yz, zx, zy, zz, px, py, pz) {
  e[0] = xx; e[1] = xy; e[2] = xz; e[3] = 0;
  e[4] = yx; e[5] = yy; e[6] = yz; e[7] = 0;
  e[8] = zx; e[9] = zy; e[10] = zz; e[11] = 0;
  e[12] = px; e[13] = py; e[14] = pz; e[15] = 1;
  return e;
}

// Точка из системы матрицы в мир и обратно; то же для направлений.
export function tp(o, e, x, y, z) {
  o[0] = e[0] * x + e[4] * y + e[8] * z + e[12];
  o[1] = e[1] * x + e[5] * y + e[9] * z + e[13];
  o[2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  return o;
}
export function td(o, e, x, y, z) {
  o[0] = e[0] * x + e[4] * y + e[8] * z;
  o[1] = e[1] * x + e[5] * y + e[9] * z;
  o[2] = e[2] * x + e[6] * y + e[10] * z;
  return o;
}
export function itp(o, e, x, y, z) {
  x -= e[12]; y -= e[13]; z -= e[14];
  o[0] = e[0] * x + e[1] * y + e[2] * z;
  o[1] = e[4] * x + e[5] * y + e[6] * z;
  o[2] = e[8] * x + e[9] * y + e[10] * z;
  return o;
}
export function itd(o, e, x, y, z) {
  o[0] = e[0] * x + e[1] * y + e[2] * z;
  o[1] = e[4] * x + e[5] * y + e[6] * z;
  o[2] = e[8] * x + e[9] * y + e[10] * z;
  return o;
}

// Поворот вектора кватернионом и обратным к нему.
export function qrot(o, q, x, y, z) {
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[0] = x + qw * tx + qy * tz - qz * ty;
  o[1] = y + qw * ty + qz * tx - qx * tz;
  o[2] = z + qw * tz + qx * ty - qy * tx;
  return o;
}
export function qirot(o, q, x, y, z) {
  const qx = -q[0], qy = -q[1], qz = -q[2], qw = q[3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[0] = x + qw * tx + qy * tz - qz * ty;
  o[1] = y + qw * ty + qz * tx - qx * tz;
  o[2] = z + qw * tz + qx * ty - qy * tx;
  return o;
}

// Матрица: поворот q, начало координат (x, y, z).
export function fromQuat(e, q, x, y, z) {
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const xx = qx * qx, yy = qy * qy, zz = qz * qz, xy = qx * qy, xz = qx * qz, yz = qy * qz, wx = qw * qx, wy = qw * qy, wz = qw * qz;
  e[0] = 1 - 2 * (yy + zz); e[1] = 2 * (xy + wz); e[2] = 2 * (xz - wy); e[3] = 0;
  e[4] = 2 * (xy - wz); e[5] = 1 - 2 * (xx + zz); e[6] = 2 * (yz + wx); e[7] = 0;
  e[8] = 2 * (xz + wy); e[9] = 2 * (yz - wx); e[10] = 1 - 2 * (xx + yy); e[11] = 0;
  e[12] = x; e[13] = y; e[14] = z; e[15] = 1;
  return e;
}

// Кватернион поворота матрицы (её оси единичные).
export function toQuat(q, e) {
  const m00 = e[0], m10 = e[1], m20 = e[2], m01 = e[4], m11 = e[5], m21 = e[6], m02 = e[8], m12 = e[9], m22 = e[10];
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    q[3] = 0.25 / s; q[0] = (m21 - m12) * s; q[1] = (m02 - m20) * s; q[2] = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    q[3] = (m21 - m12) / s; q[0] = 0.25 * s; q[1] = (m01 + m10) / s; q[2] = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    q[3] = (m02 - m20) / s; q[0] = (m01 + m10) / s; q[1] = 0.25 * s; q[2] = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    q[3] = (m10 - m01) / s; q[0] = (m02 + m20) / s; q[1] = (m12 + m21) / s; q[2] = 0.25 * s;
  }
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  q[0] /= l; q[1] /= l; q[2] /= l; q[3] /= l;
  return q;
}

const c01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// Ближайшие точки двух отрезков p1→q1 и p2→q2 (массивы по три числа). Возвращает квадрат расстояния;
// в o: s и t — доли вдоль отрезков, a и b — сами точки.
export function segSeg(p1, q1, p2, q2, o) {
  const d1x = q1[0] - p1[0], d1y = q1[1] - p1[1], d1z = q1[2] - p1[2];
  const d2x = q2[0] - p2[0], d2y = q2[1] - p2[1], d2z = q2[2] - p2[2];
  const rx = p1[0] - p2[0], ry = p1[1] - p2[1], rz = p1[2] - p2[2];
  const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z, f = d2x * rx + d2y * ry + d2z * rz;
  let s = 0, t = 0;
  if (a > 1e-12 || e > 1e-12) {
    if (a <= 1e-12) t = c01(f / e);
    else {
      const c = d1x * rx + d1y * ry + d1z * rz;
      if (e <= 1e-12) s = c01(-c / a);
      else {
        const b = d1x * d2x + d1y * d2y + d1z * d2z, den = a * e - b * b;
        s = den > 1e-12 ? c01((b * f - c * e) / den) : 0;
        t = (b * s + f) / e;
        if (t < 0) { t = 0; s = c01(-c / a); } else if (t > 1) { t = 1; s = c01((b - c) / a); }
      }
    }
  }
  const ax = p1[0] + d1x * s, ay = p1[1] + d1y * s, az = p1[2] + d1z * s;
  const bx = p2[0] + d2x * t, by = p2[1] + d2y * t, bz = p2[2] + d2z * t;
  if (o) { o.s = s; o.t = t; o.a[0] = ax; o.a[1] = ay; o.a[2] = az; o.b[0] = bx; o.b[1] = by; o.b[2] = bz; }
  return (ax - bx) * (ax - bx) + (ay - by) * (ay - by) + (az - bz) * (az - bz);
}
export const segOut = () => ({ s: 0, t: 0, a: [0, 0, 0], b: [0, 0, 0] });

// Единичный вектор на месте; возвращает прежнюю длину.
export function norm(v) {
  const l = Math.hypot(v[0], v[1], v[2]);
  if (l > 1e-12) { v[0] /= l; v[1] /= l; v[2] /= l; }
  return l;
}
export function cross(o, a, b) {
  const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
  o[0] = x; o[1] = y; o[2] = z;
  return o;
}
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
