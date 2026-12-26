// Выпуклые многогранники и их разрез плоскостью. Тело человека собрано из таких кусков; меч режет кусок
// ровно по плоскости, в которой прошёл клинок, и на обеих половинах остаётся срез.
//
// Многогранник — { f: [грань…] }; грань — { n: [x, y, z] наружу, d (n·p = d на грани), p: [x, y, z, x, y, z…] —
// вершины против часовой стрелки, если смотреть снаружи, col: [r, g, b], hot: 0 или время, когда грань срезана,
// vn: нормали в вершинах (как p) — у округлых поверхностей, чтобы свет ложился гладко; у плоских граней его нет }.
// Многогранники человека общие на всех людей одного облика: их никто не правит, разрез строит новые.

const EPS = 1e-6;

// Коробка с центром (cx, cy, cz) и размерами (w, h, d).
export function box(cx, cy, cz, w, h, d, col) {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  const face = (n, dd, p) => ({ n, d: dd, p, col, hot: 0, vn: null });
  return {
    f: [
      face([1, 0, 0], x1, [x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1]),
      face([-1, 0, 0], -x0, [x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0]),
      face([0, 1, 0], y1, [x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0]),
      face([0, -1, 0], -y0, [x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1]),
      face([0, 0, 1], z1, [x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]),
      face([0, 0, -1], -z0, [x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0]),
    ],
  };
}

// Сечение для prism(): выпуклый многоугольник в плоскости XZ с нормалями в вершинах. Суперэллипс
// |x/rx|^e + |z/rz|^e = 1: e = 2 — овал, больше — скруглённый прямоугольник. a0…a1 — дуга (рад; перед, −Z, —
// на угле −π/2): дугу замыкает плоская хорда.
export function oval(n, rx, rz, e = 2, a0 = 0, a1 = Math.PI * 2) {
  const full = a1 - a0 > Math.PI * 2 - 1e-6, m = full ? n : n + 1, pts = [], nrm = [];
  for (let i = 0; i < m; i++) {
    const a = a0 + ((a1 - a0) * i) / n, c = Math.cos(a), s = Math.sin(a);
    const x = Math.sign(c) * Math.abs(c) ** (2 / e), z = Math.sign(s) * Math.abs(s) ** (2 / e);
    let nx = (Math.sign(x) * Math.abs(x) ** (e - 1)) / rx, nz = (Math.sign(z) * Math.abs(z) ** (e - 1)) / rz;
    const l = Math.hypot(nx, nz) || 1;
    pts.push([x * rx, z * rz]); nrm.push([nx / l, nz / l]);
  }
  return { p: pts, n: nrm, chord: !full };
}

// Тело из колец: сечение sec, растянутое в k раз, стоит на высотах y — rings: [[y, k, излом?]…] снизу вверх.
// Чтобы тело было выпуклым, k(y) должна быть вогнутой: наклон от кольца к кольцу не растёт. k = 0 на конце —
// остриё. Излом — ребро, через которое свет не сглаживается. Центр колец — (cx, cz).
export function prism(sec, rings, col, cx = 0, cz = 0) {
  const m = sec.p.length, R = rings.length, f = [];
  const P = (j, i) => { const r = rings[j], q = sec.p[i % m]; return [cx + q[0] * r[1], r[0], cz + q[1] * r[1]]; };
  // нормаль поверхности между кольцами s и s + 1 у вершины i
  const segN = (s, i) => {
    const dy = rings[s + 1][0] - rings[s][0], dk = rings[s + 1][1] - rings[s][1], q = sec.p[i % m], n = sec.n[i % m];
    const h = q[0] * n[0] + q[1] * n[1], x = n[0] * dy, y = -h * dk, z = n[1] * dy, l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  };
  const N = (j, i, s) => {
    if (j === 0 || j === R - 1 || rings[j][2]) return segN(s, i);
    const a = segN(j - 1, i), b = segN(j, i), l = Math.hypot(a[0] + b[0], a[1] + b[1], a[2] + b[2]) || 1;
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l, (a[2] + b[2]) / l];
  };
  // середина тела — среднее всех вершин (у дуги центр колец лежит вне тела)
  let mx = 0, my = 0, mz = 0;
  for (let j = 0; j < R; j++) for (let i = 0; i < m; i++) { const q = P(j, i); mx += q[0] / (R * m); my += q[1] / (R * m); mz += q[2] / (R * m); }
  const add = (pts, nrm) => {
    const p = [].concat(...pts);
    // нормаль грани (по Ньюэллу) — наружу от середины тела
    let nx = 0, ny = 0, nz = 0, gx = 0, gy = 0, gz = 0;
    const k = pts.length;
    for (let i = 0; i < k; i++) {
      const a = pts[i], b = pts[(i + 1) % k];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
      gx += a[0] / k; gy += a[1] / k; gz += a[2] / k;
    }
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) return;
    nx /= l; ny /= l; nz /= l;
    let vn = nrm ? [].concat(...nrm) : null;
    if (nx * (gx - mx) + ny * (gy - my) + nz * (gz - mz) < 0) {
      nx = -nx; ny = -ny; nz = -nz;
      const rp = [], rn = vn ? [] : null;
      for (let i = k - 1; i >= 0; i--) { rp.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); if (vn) rn.push(vn[i * 3], vn[i * 3 + 1], vn[i * 3 + 2]); }
      p.length = 0; p.push(...rp); vn = rn;
    }
    f.push({ n: [nx, ny, nz], d: nx * p[0] + ny * p[1] + nz * p[2], p, col, hot: 0, vn });
  };
  for (let j = 0; j + 1 < R; j++) {
    const k0 = rings[j][1], k1 = rings[j + 1][1];
    for (let i = 0; i < m; i++) {
      if (sec.chord && i === m - 1) { if (k0 > 0 || k1 > 0) add(k0 > 0 && k1 > 0 ? [P(j, i), P(j, 0), P(j + 1, 0), P(j + 1, i)] : k0 > 0 ? [P(j, i), P(j, 0), P(j + 1, 0)] : [P(j, i), P(j + 1, 0), P(j + 1, i)], null); continue; }
      const i1 = i + 1;
      if (k0 > 0 && k1 > 0) add([P(j, i), P(j, i1), P(j + 1, i1), P(j + 1, i)], [N(j, i, j), N(j, i1, j), N(j + 1, i1, j), N(j + 1, i, j)]);
      else if (k0 > 0) add([P(j, i), P(j, i1), P(j + 1, i)], [N(j, i, j), N(j, i1, j), [0, 1, 0]]);
      else if (k1 > 0) add([P(j, i), P(j + 1, i1), P(j + 1, i)], [[0, -1, 0], N(j + 1, i1, j), N(j + 1, i, j)]);
    }
  }
  for (const j of [0, R - 1]) {
    if (rings[j][1] <= 0) continue;
    const pts = [];
    for (let i = 0; i < m; i++) pts.push(P(j, i));
    add(pts, null);
  }
  return { f };
}

// Тот же многогранник, повёрнутый и сдвинутый матрицей e (жёсткой).
export function xf(poly, e) {
  const rot = (v, o, w) => {
    for (let i = 0; i < v.length; i += 3) {
      const x = v[i], y = v[i + 1], z = v[i + 2];
      o.push(e[0] * x + e[4] * y + e[8] * z + e[12] * w, e[1] * x + e[5] * y + e[9] * z + e[13] * w, e[2] * x + e[6] * y + e[10] * z + e[14] * w);
    }
    return o;
  };
  return { f: poly.f.map((f) => {
    const p = rot(f.p, [], 1), n = rot(f.n, [], 0);
    return { n, d: n[0] * p[0] + n[1] * p[1] + n[2] * p[2], p, col: f.col, hot: f.hot, vn: f.vn ? rot(f.vn, [], 0) : null };
  }) };
}

// Зеркальное отражение (x → −x): для парных частей.
export function mirror(poly) {
  const flip = (v) => { const o = []; for (let i = v.length - 3; i >= 0; i -= 3) o.push(-v[i], v[i + 1], v[i + 2]); return o; };
  return { f: poly.f.map((f) => ({ n: [-f.n[0], f.n[1], f.n[2]], d: f.d, p: flip(f.p), col: f.col, hot: f.hot, vn: f.vn ? flip(f.vn) : null })) };
}

// Часть отрезка a→b внутри многогранника: out[0] и out[1] — доли отрезка, где он входит и выходит.
export function clipSeg(poly, ax, ay, az, bx, by, bz, out) {
  let t0 = 0, t1 = 1;
  const f = poly.f;
  for (let i = 0; i < f.length; i++) {
    const n = f[i].n, d = f[i].d;
    const da = n[0] * ax + n[1] * ay + n[2] * az - d, db = n[0] * bx + n[1] * by + n[2] * bz - d;
    if (da > 0 && db > 0) return false;
    if (da > 0) { const t = da / (da - db); if (t > t0) t0 = t; } else if (db > 0) { const t = da / (da - db); if (t < t1) t1 = t; }
    if (t0 > t1) return false;
  }
  out[0] = t0; out[1] = t1;
  return true;
}

// Точка внутри многогранника (с запасом pad наружу).
export function inside(poly, x, y, z, pad = 0) {
  const f = poly.f;
  for (let i = 0; i < f.length; i++) { const n = f[i].n; if (n[0] * x + n[1] * y + n[2] * z - f[i].d > pad) return false; }
  return true;
}

// Габариты: min, max, середина c и радиус r описанной сферы.
export function bounds(poly) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const f of poly.f) {
    for (let i = 0; i < f.p.length; i += 3) {
      for (let k = 0; k < 3; k++) { const v = f.p[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
    }
  }
  const c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  let r = 0;
  for (const f of poly.f) for (let i = 0; i < f.p.length; i += 3) r = Math.max(r, Math.hypot(f.p[i] - c[0], f.p[i + 1] - c[1], f.p[i + 2] - c[2]));
  return { min, max, c, r };
}

// Сечение многогранника плоскостью n·p = d: по отрезку на каждую грань, которую плоскость пересекает.
// out — плоский массив [номер грани, ax, ay, az, bx, by, bz, …]; возвращает число отрезков.
export function section(poly, nx, ny, nz, d, out) {
  out.length = 0;
  const F = poly.f;
  for (let k = 0; k < F.length; k++) {
    const p = F[k].p, n = p.length;
    let c = 0, x0 = 0, y0 = 0, z0 = 0;
    for (let i = 0; i < n && c < 2; i += 3) {
      const j = (i + 3) % n;
      const da = nx * p[i] + ny * p[i + 1] + nz * p[i + 2] - d, db = nx * p[j] + ny * p[j + 1] + nz * p[j + 2] - d;
      if ((da > 0) === (db > 0)) continue;
      const t = da / (da - db), x = p[i] + (p[j] - p[i]) * t, y = p[i + 1] + (p[j + 1] - p[i + 1]) * t, z = p[i + 2] + (p[j + 2] - p[i + 2]) * t;
      if (c++ === 0) { x0 = x; y0 = y; z0 = z; } else out.push(k, x0, y0, z0, x, y, z);
    }
  }
  return out.length / 7;
}

// Где отрезок a→b проходит сквозь грани многогранника — годится и для невыпуклых накладок. В hit копятся
// первая и последняя встречи: { t0, f0, t1, f1 } (доля отрезка и грань); перед первым вызовом t0 = 2, t1 = −1.
export function pierced(poly, ax, ay, az, bx, by, bz, hit) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  for (const f of poly.f) {
    const n = f.n, den = n[0] * dx + n[1] * dy + n[2] * dz;
    if (Math.abs(den) < 1e-9) continue;
    const t = (f.d - n[0] * ax - n[1] * ay - n[2] * az) / den;
    if (t <= 0 || t >= 1 || (t >= hit.t0 && t <= hit.t1)) continue;
    const x = ax + dx * t, y = ay + dy * t, z = az + dz * t, p = f.p, m = p.length;
    let inside = true;
    for (let i = 0; i < m && inside; i += 3) {
      const j = (i + 3) % m, ex = p[j] - p[i], ey = p[j + 1] - p[i + 1], ez = p[j + 2] - p[i + 2], wx = x - p[i], wy = y - p[i + 1], wz = z - p[i + 2];
      inside = (ey * wz - ez * wy) * n[0] + (ez * wx - ex * wz) * n[1] + (ex * wy - ey * wx) * n[2] >= -1e-7;
    }
    if (!inside) continue;
    if (t < hit.t0) { hit.t0 = t; hit.f0 = f; }
    if (t > hit.t1) { hit.t1 = t; hit.f1 = f; }
  }
}

// Вершины без повторов — плоским массивом.
export function verts(poly) {
  const out = [], seen = new Set();
  for (const f of poly.f) {
    for (let i = 0; i < f.p.length; i += 3) {
      const k = `${Math.round(f.p[i] * 2e4)},${Math.round(f.p[i + 1] * 2e4)},${Math.round(f.p[i + 2] * 2e4)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(f.p[i], f.p[i + 1], f.p[i + 2]);
    }
  }
  return out;
}

// Объём и центр масс (грани — веера треугольников, тетраэдры от начала координат).
export function volume(poly, com = null) {
  let v = 0, cx = 0, cy = 0, cz = 0;
  for (const f of poly.f) {
    const p = f.p;
    for (let i = 3; i + 3 < p.length; i += 3) {
      const ax = p[0], ay = p[1], az = p[2], bx = p[i], by = p[i + 1], bz = p[i + 2], qx = p[i + 3], qy = p[i + 4], qz = p[i + 5];
      const t = (ax * (by * qz - bz * qy) + ay * (bz * qx - bx * qz) + az * (bx * qy - by * qx)) / 6;
      v += t;
      cx += t * (ax + bx + qx) / 4; cy += t * (ay + by + qy) / 4; cz += t * (az + bz + qz) / 4;
    }
  }
  if (com) { if (Math.abs(v) > 1e-12) { com[0] = cx / v; com[1] = cy / v; com[2] = cz / v; } else { const b = bounds(poly); com[0] = b.c[0]; com[1] = b.c[1]; com[2] = b.c[2]; } }
  return v;
}

// На сколько многогранник выступает по обе стороны плоскости n·p = d: [за плоскость, перед ней].
export function span(poly, nx, ny, nz, d) {
  let lo = 0, hi = 0;
  for (const f of poly.f) {
    for (let i = 0; i < f.p.length; i += 3) {
      const s = nx * f.p[i] + ny * f.p[i + 1] + nz * f.p[i + 2] - d;
      if (s < lo) lo = s; else if (s > hi) hi = s;
    }
  }
  return [lo, hi];
}

// Разрез плоскостью n·p = d (n единичный). Возвращает [перед плоскостью, за ней] или null, если плоскость
// многогранник не делит (или одна из половин вышла бы тоньше thin). Срезы получают цвет cap и время hot.
export function split(poly, nx, ny, nz, d, cap, hot, thin = 0.006) {
  const sp = span(poly, nx, ny, nz, d);
  if (sp[1] < thin || -sp[0] < thin) return null;
  const front = [], back = [], ring = [];
  const E = 1e-5;
  for (const f of poly.f) {
    const p = f.p, n = p.length, vn = f.vn || null, fp = [], bp = [], fv = vn ? [] : null, bv = vn ? [] : null;
    for (let i = 0; i < n; i += 3) {
      const j = (i + 3) % n;
      const ax = p[i], ay = p[i + 1], az = p[i + 2], bx = p[j], by = p[j + 1], bz = p[j + 2];
      const da = nx * ax + ny * ay + nz * az - d, db = nx * bx + ny * by + nz * bz - d;
      if (da >= -E) { fp.push(ax, ay, az); if (vn) fv.push(vn[i], vn[i + 1], vn[i + 2]); }
      if (da <= E) { bp.push(ax, ay, az); if (vn) bv.push(vn[i], vn[i + 1], vn[i + 2]); }
      if (Math.abs(da) <= E) ring.push(ax, ay, az);
      if ((da > E && db < -E) || (da < -E && db > E)) {
        const t = da / (da - db), x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t;
        fp.push(x, y, z); bp.push(x, y, z); ring.push(x, y, z);
        if (vn) {
          const vx = vn[i] + (vn[j] - vn[i]) * t, vy = vn[i + 1] + (vn[j + 1] - vn[i + 1]) * t, vz = vn[i + 2] + (vn[j + 2] - vn[i + 2]) * t;
          fv.push(vx, vy, vz); bv.push(vx, vy, vz);
        }
      }
    }
    if (fp.length >= 9 && area(fp) > EPS) front.push({ n: f.n, d: f.d, p: fp, col: f.col, hot: f.hot, vn: fv });
    if (bp.length >= 9 && area(bp) > EPS) back.push({ n: f.n, d: f.d, p: bp, col: f.col, hot: f.hot, vn: bv });
  }
  // срез: точки пересечения по кругу вокруг своей середины
  const pts = [];
  for (let i = 0; i < ring.length; i += 3) {
    let dup = false;
    for (let j = 0; j < pts.length && !dup; j += 3) dup = Math.abs(pts[j] - ring[i]) < 1e-4 && Math.abs(pts[j + 1] - ring[i + 1]) < 1e-4 && Math.abs(pts[j + 2] - ring[i + 2]) < 1e-4;
    if (!dup) pts.push(ring[i], ring[i + 1], ring[i + 2]);
  }
  const k = pts.length / 3;
  if (k < 3 || front.length < 3 || back.length < 3) return null;
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < pts.length; i += 3) { cx += pts[i]; cy += pts[i + 1]; cz += pts[i + 2]; }
  cx /= k; cy /= k; cz /= k;
  // оси в плоскости: u × v = n
  let ux, uy, uz;
  if (Math.abs(nx) < 0.8) { ux = 0; uy = -nz; uz = ny; } else { ux = nz; uy = 0; uz = -nx; }
  const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
  const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
  const order = [];
  for (let i = 0; i < k; i++) {
    const x = pts[i * 3] - cx, y = pts[i * 3 + 1] - cy, z = pts[i * 3 + 2] - cz;
    order.push([Math.atan2(x * vx + y * vy + z * vz, x * ux + y * uy + z * uz), i]);
  }
  order.sort((a, b) => a[0] - b[0]);
  const ccw = [], cw = [];
  for (let i = 0; i < k; i++) { const j = order[i][1] * 3; ccw.push(pts[j], pts[j + 1], pts[j + 2]); }
  for (let i = k - 1; i >= 0; i--) { const j = order[i][1] * 3; cw.push(pts[j], pts[j + 1], pts[j + 2]); }
  if (area(ccw) < EPS) return null;
  // у передней половины срез смотрит назад (−n), у задней — вперёд
  front.push({ n: [-nx, -ny, -nz], d: -d, p: cw, col: cap, hot, vn: null });
  back.push({ n: [nx, ny, nz], d, p: ccw, col: cap, hot, vn: null });
  return [{ f: front }, { f: back }];
}

function area(p) {
  let x = 0, y = 0, z = 0;
  for (let i = 3; i + 3 < p.length; i += 3) {
    const ax = p[i] - p[0], ay = p[i + 1] - p[1], az = p[i + 2] - p[2], bx = p[i + 3] - p[0], by = p[i + 4] - p[1], bz = p[i + 5] - p[2];
    x += ay * bz - az * by; y += az * bx - ax * bz; z += ax * by - ay * bx;
  }
  return Math.hypot(x, y, z) / 2;
}
