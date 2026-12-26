// Сборка assets/tex/city.etc2 из картинок города: node holdout/tools/etc2.mjs   (нужен macOS: картинки читает sips)
//
// ETC2 RGB8 — 4 бита на точку вместо 32: видеокарта тянет из памяти в восемь раз меньше. Формат есть у любой
// мобильной видеокарты с WebGL 2; где его нет, игра берёт сами картинки (mats.js). После замены картинок или
// порядка TEX_NAMES собрать заново.
//
// Файл: уровни подряд, от 512 × 512 до 1 × 1; в уровне — слои по порядку TEX_NAMES; в слое — блоки 4 × 4 по 8 байт.
// Из режимов ETC2 берутся те, что были в ETC1 (раздельный и разностный): для шероховатых рисунков их хватает.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEX_NAMES } from '../js/consts.js';

const SIZE = 512, DIR = join(dirname(fileURLToPath(import.meta.url)), '../assets/tex');
const MOD = [[2, 8], [5, 17], [9, 29], [13, 42], [18, 60], [24, 80], [33, 106], [47, 183]];

function read(file, tmp) {
  const bmp = join(tmp, 'a.bmp');
  execFileSync('sips', ['-s', 'format', 'bmp', file, '--out', bmp], { stdio: 'ignore' });
  const b = readFileSync(bmp), off = b.readUInt32LE(10), w = b.readInt32LE(18), h = b.readInt32LE(22), bpp = b.readUInt16LE(28) / 8, row = Math.ceil(w * bpp / 4) * 4;
  if (w !== SIZE || Math.abs(h) !== SIZE) throw new Error(`${file}: ${w} × ${h}`);
  const out = new Float32Array(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) for (let c = 0; c < 3; c++) out[(y * SIZE + x) * 3 + c] = b[off + (h > 0 ? SIZE - 1 - y : y) * row + x * bpp + 2 - c];
  return out;
}

function half(a, n) {
  const m = n >> 1, out = new Float32Array(m * m * 3);
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) for (let c = 0; c < 3; c++) {
    const i = (y * 2 * n + x * 2) * 3 + c;
    out[(y * m + x) * 3 + c] = (a[i] + a[i + 3] + a[i + n * 3] + a[i + n * 3 + 3]) / 4;
  }
  return out;
}

const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
// Лучшие основы половины блока: P — 8 точек по 3 числа, bits — 4 или 5. Список [ошибка, r, g, b, таблица].
function bases(P, bits) {
  const hi = (1 << bits) - 1, m = [0, 0, 0], out = [];
  for (let i = 0; i < 24; i++) m[i % 3] += P[i] / 8;
  const q = m.map((v) => Math.round(v * hi / 255)), ex = (v) => (bits === 5 ? (v << 3) | (v >> 2) : v * 17);
  for (let dr = -1; dr <= 1; dr++) for (let dg = -1; dg <= 1; dg++) for (let db = -1; db <= 1; db++) {
    const r = q[0] + dr, g = q[1] + dg, b = q[2] + db;
    if (r < 0 || g < 0 || b < 0 || r > hi || g > hi || b > hi) continue;
    const R = ex(r), G = ex(g), B = ex(b);
    let be = Infinity, bt = 0;
    for (let t = 0; t < 8; t++) {
      let e = 0;
      for (let i = 0; i < 24 && e < be; i += 3) {
        let pe = Infinity;
        for (let k = 0; k < 4; k++) {
          const d = k & 2 ? -MOD[t][k & 1] : MOD[t][k & 1], x = clamp(R + d) - P[i], y = clamp(G + d) - P[i + 1], z = clamp(B + d) - P[i + 2], v = x * x + y * y + z * z;
          if (v < pe) pe = v;
        }
        e += pe;
      }
      if (e < be) { be = e; bt = t; }
    }
    out.push([be, r, g, b, bt]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

const P1 = new Float32Array(24), P2 = new Float32Array(24);
function block(px, out, o) {
  let best = null;
  for (let flip = 0; flip < 2; flip++) {
    let a = 0, b = 0;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const s = (flip ? y : x) < 2, i = (y * 4 + x) * 3; for (let c = 0; c < 3; c++) if (s) P1[a++] = px[i + c]; else P2[b++] = px[i + c]; }
    const A = bases(P1, 5), B = bases(P2, 5);
    for (const p of A) for (const q of B) {
      const e = p[0] + q[0];
      if (best && e >= best.e) break;
      if ([1, 2, 3].every((c) => q[c] - p[c] >= -4 && q[c] - p[c] <= 3)) { best = { e, flip, diff: 1, p, q }; break; }
    }
    const C = bases(P1, 4)[0], D = bases(P2, 4)[0];
    if (!best || C[0] + D[0] < best.e) best = { e: C[0] + D[0], flip, diff: 0, p: C, q: D };
  }
  const { flip, diff, p, q } = best;
  for (let c = 1; c < 4; c++) out[o + c - 1] = diff ? (p[c] << 3) | ((q[c] - p[c]) & 7) : (p[c] << 4) | q[c];
  out[o + 3] = (p[4] << 5) | (q[4] << 2) | (diff << 1) | flip;
  const ex = (v) => (diff ? (v << 3) | (v >> 2) : v * 17);
  let ms = 0, ls = 0;
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const S = (flip ? y : x) < 2 ? p : q, i = (y * 4 + x) * 3;
    let pe = Infinity, k = 0;
    for (let j = 0; j < 4; j++) {
      const d = j & 2 ? -MOD[S[4]][j & 1] : MOD[S[4]][j & 1];
      let v = 0;
      for (let c = 0; c < 3; c++) v += (clamp(ex(S[c + 1]) + d) - px[i + c]) ** 2;
      if (v < pe) { pe = v; k = j; }
    }
    ms |= (k >> 1) << (x * 4 + y); ls |= (k & 1) << (x * 4 + y);
  }
  out[o + 4] = ms >> 8; out[o + 5] = ms & 255; out[o + 6] = ls >> 8; out[o + 7] = ls & 255;
  return best.e;
}

const tmp = mkdtempSync(join(tmpdir(), 'etc2-')), levels = [];
for (const name of TEX_NAMES) {
  let a = read(join(DIR, `${name}.jpg`), tmp), err = 0;
  for (let n = SIZE, l = 0; ; n >>= 1, l++) {
    const k = Math.max(1, n >> 2), out = new Uint8Array(k * k * 8), px = new Float32Array(48);
    for (let by = 0; by < k; by++) for (let bx = 0; bx < k; bx++) {
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) for (let c = 0; c < 3; c++) px[(y * 4 + x) * 3 + c] = a[(Math.min(n - 1, by * 4 + y) * n + Math.min(n - 1, bx * 4 + x)) * 3 + c];
      const e = block(px, out, (by * k + bx) * 8);
      if (!l) err += e;
    }
    (levels[l] || (levels[l] = [])).push(out);
    if (n === 1) break;
    a = half(a, n);
  }
  console.log(name, 'PSNR', (10 * Math.log10(255 * 255 / (err / (SIZE * SIZE * 3)))).toFixed(1), 'dB');
}
rmSync(tmp, { recursive: true });
writeFileSync(join(DIR, 'city.etc2'), Buffer.concat(levels.flat()));
