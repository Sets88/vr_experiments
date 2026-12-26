// Шум для генератора мира. Градиентный (Перлина), с таблицей перестановок от зерна мира.
// Без three.js: модуль работает в воркере, куда карта импортов страницы не доходит.

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Случайное число 0..1 от целых координат — «бросок кости» для колонки или клетки.
export function hash2(seed, x, z, salt = 0) {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(salt + seed, 1274126177);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export function hash3(seed, x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(seed, 362437);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const G2 = [1, 0, -1, 0, 0, 1, 0, -1, 0.7071, 0.7071, -0.7071, 0.7071, 0.7071, -0.7071, -0.7071, -0.7071];
const G3 = [1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1];

export function makeNoise(seed) {
  const R = mulberry(seed);
  const p = new Uint8Array(512);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(R() * (i + 1)), t = p[i];
    p[i] = p[j]; p[j] = t;
  }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];

  // значения примерно в -1..1
  function n2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const a = (p[p[X] + Y] & 7) * 2, b = (p[p[X + 1] + Y] & 7) * 2;
    const c = (p[p[X] + Y + 1] & 7) * 2, d = (p[p[X + 1] + Y + 1] & 7) * 2;
    const na = G2[a] * xf + G2[a + 1] * yf;
    const nb = G2[b] * (xf - 1) + G2[b + 1] * yf;
    const nc = G2[c] * xf + G2[c + 1] * (yf - 1);
    const nd = G2[d] * (xf - 1) + G2[d + 1] * (yf - 1);
    const x1 = na + (nb - na) * u, x2 = nc + (nd - nc) * u;
    return (x1 + (x2 - x1) * v) * 1.5;
  }

  function n3(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const X = xi & 255, Y = yi & 255, Z = zi & 255;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const w = zf * zf * zf * (zf * (zf * 6 - 15) + 10);
    const A = p[X] + Y, Bq = p[X + 1] + Y;
    const AA = p[A] + Z, AB = p[A + 1] + Z, BA = p[Bq] + Z, BB = p[Bq + 1] + Z;
    const g = (h, dx, dy, dz) => {
      const k = (h % 12) * 3;
      return G3[k] * dx + G3[k + 1] * dy + G3[k + 2] * dz;
    };
    const x1 = g(p[AA], xf, yf, zf), x2 = g(p[BA], xf - 1, yf, zf);
    const x3 = g(p[AB], xf, yf - 1, zf), x4 = g(p[BB], xf - 1, yf - 1, zf);
    const x5 = g(p[AA + 1], xf, yf, zf - 1), x6 = g(p[BA + 1], xf - 1, yf, zf - 1);
    const x7 = g(p[AB + 1], xf, yf - 1, zf - 1), x8 = g(p[BB + 1], xf - 1, yf - 1, zf - 1);
    const y1 = x1 + (x2 - x1) * u, y2 = x3 + (x4 - x3) * u;
    const y3 = x5 + (x6 - x5) * u, y4 = x7 + (x8 - x7) * u;
    const z1 = y1 + (y2 - y1) * v, z2 = y3 + (y4 - y3) * v;
    return z1 + (z2 - z1) * w;
  }

  function fbm2(x, y, oct) {
    let amp = 1, sum = 0, norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += amp * n2(x, y);
      norm += amp;
      x = x * 2.03 + 17.3; y = y * 2.03 - 9.1;
      amp *= 0.5;
    }
    return sum / norm;
  }

  function fbm3(x, y, z, oct) {
    let amp = 1, sum = 0, norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += amp * n3(x, y, z);
      norm += amp;
      x = x * 2.03 + 11.7; y = y * 2.03 + 5.3; z = z * 2.03 - 3.9;
      amp *= 0.5;
    }
    return sum / norm;
  }

  return { n2, n3, fbm2, fbm3 };
}
