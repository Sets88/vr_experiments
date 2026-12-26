// Суставы для моделей из коробок: матрицы — массивы из 16 чисел (как Matrix4.elements).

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

// Сдвиг матрицы в её собственных осях.
export function shift(e, x, y, z) {
  for (let i = 0; i < 3; i++) e[12 + i] += e[i] * x + e[4 + i] * y + e[8 + i] * z;
  return e;
}
