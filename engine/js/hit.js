// Пересечения лучей и отрезков с простыми телами. Без аллокаций — можно звать сотни раз за кадр.
// Точки и векторы — любые объекты с полями x, y, z.

// Луч (o, единичный d) со сферой. Возвращает дистанцию до входа или Infinity.
// grow — прибавка к радиусу на метр дистанции (помощь в прицеливании по дальним целям).
export function raySphere(o, d, cx, cy, cz, r, grow = 0) {
  const ox = cx - o.x, oy = cy - o.y, oz = cz - o.z;
  const tca = ox * d.x + oy * d.y + oz * d.z;
  if (tca < 0) return Infinity;
  const d2 = ox * ox + oy * oy + oz * oz - tca * tca;
  const rr = r + tca * grow;
  if (d2 > rr * rr) return Infinity;
  return Math.max(0, tca - Math.sqrt(rr * rr - d2));
}

// Луч с коробкой по осям. d не обязан быть единичным: результат — параметр t вдоль d
// (для d = b - a попадание на отрезке — это t <= 1). Изнутри коробки возвращает 0.
export function rayBox(o, d, x0, x1, y0, y1, z0, z1) {
  let tmin = 0, tmax = Infinity, t1, t2, t;

  if (Math.abs(d.x) < 1e-9) {
    if (o.x < x0 || o.x > x1) return Infinity;
  } else {
    t1 = (x0 - o.x) / d.x; t2 = (x1 - o.x) / d.x;
    if (t1 > t2) { t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }

  if (Math.abs(d.y) < 1e-9) {
    if (o.y < y0 || o.y > y1) return Infinity;
  } else {
    t1 = (y0 - o.y) / d.y; t2 = (y1 - o.y) / d.y;
    if (t1 > t2) { t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }

  if (Math.abs(d.z) < 1e-9) {
    if (o.z < z0 || o.z > z1) return Infinity;
  } else {
    t1 = (z0 - o.z) / d.z; t2 = (z1 - o.z) / d.z;
    if (t1 > t2) { t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }

  return tmin;
}

// Отрезок a→b со сферой. Возвращает t в [0, 1] (доля отрезка до входа) или Infinity.
export function segSphere(a, b, cx, cy, cz, r) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const fx = a.x - cx, fy = a.y - cy, fz = a.z - cz;
  const C = fx * fx + fy * fy + fz * fz - r * r;
  if (C <= 0) return 0;
  const A = dx * dx + dy * dy + dz * dz;
  if (A < 1e-12) return Infinity;
  const B = fx * dx + fy * dy + fz * dz;
  if (B >= 0) return Infinity;
  const disc = B * B - A * C;
  if (disc < 0) return Infinity;
  const t = (-B - Math.sqrt(disc)) / A;
  return t <= 1 ? t : Infinity;
}

// Отрезок a→b с вертикальным цилиндром (ось в (cx, cz), от y0 до y1, радиус r).
// Возвращает t в [0, 1] или Infinity.
export function segCylinderY(a, b, cx, cz, y0, y1, r) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const fx = a.x - cx, fz = a.z - cz;
  const A = dx * dx + dz * dz;
  const C = fx * fx + fz * fz - r * r;
  let ta = 0, tb = 1;
  if (A < 1e-12) {
    if (C > 0) return Infinity; // вертикальный отрезок мимо цилиндра
  } else {
    const B = fx * dx + fz * dz;
    const disc = B * B - A * C;
    if (disc < 0) return Infinity;
    const s = Math.sqrt(disc);
    ta = Math.max(0, (-B - s) / A);
    tb = Math.min(1, (-B + s) / A);
    if (ta > tb) return Infinity;
  }
  // на участке [ta, tb] отрезок внутри бесконечного цилиндра — ищем вход в диапазон высот
  const ya = a.y + dy * ta;
  if (ya >= y0 && ya <= y1) return ta;
  if (Math.abs(dy) < 1e-12) return Infinity;
  const ty = ((ya > y1 ? y1 : y0) - a.y) / dy;
  return ty >= ta && ty <= tb ? ty : Infinity;
}

// Квадрат расстояния от точки p до отрезка a→b.
export function distToSegSq(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const len2 = dx * dx + dy * dy + dz * dz;
  let t = len2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = a.x + dx * t - p.x, y = a.y + dy * t - p.y, z = a.z + dz * t - p.z;
  return x * x + y * y + z * z;
}
