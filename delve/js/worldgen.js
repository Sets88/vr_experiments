import { CS, H, SEA, DEEP_Y, ABYSS_Y, B, ORES, ORE0, idx } from './blocks.js';
import { makeNoise, mulberry, hash2 } from './noise.js';

// Генератор мира. Всё, что он делает, — функция от зерна и координат: чанк можно выбросить и построить
// заново, и он выйдет тем же. Поэтому деревья и рудные жилы, которые переходят через границу чанка,
// не «дорисовываются» соседу, а каждый чанк сам просчитывает и соседские — и берёт из них свою часть.
//
// Порядок: климат (тепло, влага) → биом и его рельеф → высота колонки (холмы, горы, русла рек) →
// слои породы → пещеры → руды → деревья и трава.
// Модуль работает и в воркере (строит чанки), и в главном потоке (биом и высота места — для врагов).

export const BIOMES = ['Plains', 'Forest', 'Steppe', 'Swamp', 'Desert', 'Tundra', 'Taiga'];
export const PLAINS = 0, FOREST = 1, STEPPE = 2, SWAMP = 3, DESERT = 4, TUNDRA = 5, TAIGA = 6;
const NB = BIOMES.length;

// Место биома на карте климата (тепло, влага) и его рельеф: base — высота над водой, cont — как сильно
// его поднимает и топит «материк», amp — холмы, rough — мелкие неровности, mnt — доля гор.
//                 t      m     base cont  amp rough mnt
const BIO = [
  /* plains */ [0.0, 0.0, 4, 8, 5, 1.2, 0.6],
  /* forest */ [0.05, 0.55, 6, 8, 9, 2, 0.9],
  /* steppe */ [0.3, -0.55, 6, 7, 4, 1, 0.5],
  /* swamp  */ [0.5, 0.95, 0.3, 1.5, 1.3, 0.7, 0],
  /* desert */ [0.85, -0.5, 5, 6, 4, 1, 0.7],
  /* tundra */ [-0.75, -0.35, 5, 8, 7, 1.5, 1],
  /* taiga  */ [-0.65, 0.45, 7, 8, 10, 2, 1],
];

// Цвета травы и листвы по биомам — смешиваются по тем же весам, что и рельеф, так что на границах
// биомов трава меняет цвет плавно.
const GRASS = [0x7cb04a, 0x4f9a3c, 0xb3ad55, 0x4d7a3c, 0xb9b560, 0xa3b79e, 0x5a8f6a];
const LEAVES = [0x58a23c, 0x3f8a34, 0x86993f, 0x3d6b33, 0x7f9a45, 0x6f9a7a, 0x3f7f55];
const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const GRASS_RGB = GRASS.map(rgb), LEAVES_RGB = LEAVES.map(rgb);

const smooth = (a, b, x) => {
  const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return t * t * (3 - 2 * t);
};

const M = 4;                    // поля вокруг чанка, на которых тоже считаются колонки (деревья соседей, уклон)
const EW = CS + 2 * M;          // сторона расширенной области
const LAT = 4;                  // шаг решётки, на которой считается шум пещер
const LW = CS / LAT + 1, LH = H / LAT + 1;

export function createGen(seed) {
  const N = makeNoise(seed);
  const w = new Float32Array(NB);
  // col — итог последнего вызова column() / climate(): заводить объект на каждую колонку слишком дорого
  const col = { t: 0, m: 0, biome: 0, h: 0, river: 0, w };

  function climate(x, z) {
    const t = Math.max(-1.3, Math.min(1.3, N.fbm2(x / 430 + 31.7, z / 430 - 12.3, 3) * 2.1));
    const m = Math.max(-1.3, Math.min(1.3, N.fbm2(x / 390 - 77.1, z / 390 + 45.9, 3) * 2.1));
    // на границе биомы слегка перемешаны, чтобы она не была ровной линией
    const jt = t + (hash2(seed, x, z, 11) - 0.5) * 0.07, jm = m + (hash2(seed, x, z, 12) - 0.5) * 0.07;
    let sum = 0, best = 0, bd = Infinity;
    for (let i = 0; i < NB; i++) {
      const dt = t - BIO[i][0], dm = m - BIO[i][1], d2 = dt * dt + dm * dm;
      const v = 1 / (d2 * d2 + 0.0004);
      w[i] = v;
      sum += v;
      const jd = (jt - BIO[i][0]) ** 2 + (jm - BIO[i][1]) ** 2;
      if (jd < bd) { bd = jd; best = i; }
    }
    for (let i = 0; i < NB; i++) w[i] /= sum;
    col.t = t; col.m = m; col.biome = best;
    return col;
  }

  // Высота поверхности (y верхнего твёрдого блока), биом и близость русла реки в колонке (x, z).
  function column(x, z) {
    climate(x, z);
    let base = 0, cont = 0, amp = 0, rough = 0, mnt = 0;
    for (let i = 0; i < NB; i++) {
      const b = BIO[i], k = w[i];
      base += b[2] * k; cont += b[3] * k; amp += b[4] * k; rough += b[5] * k; mnt += b[6] * k;
    }
    const land = N.fbm2(x / 1100 + 5.2, z / 1100 - 7.9, 2) * 1.6;
    const hills = N.fbm2(x / 150, z / 150, 4) * 1.7;
    const detail = N.fbm2(x / 37 + 40, z / 37 + 40, 2);
    const mask = smooth(0.1, 0.55, N.fbm2(x / 800 + 210.5, z / 800 - 99.5, 2) * 1.8) * mnt;
    let ridge = Math.max(0, 1 - Math.abs(N.fbm2(x / 260 - 31, z / 260 + 57, 3) * 1.9));
    ridge *= ridge;
    let h = SEA + base + land * cont + hills * amp + detail * rough + mask * (ridge * 50 + 8);
    if (w[DESERT] > 0.05) h += (1 - Math.abs(N.n2(x / 44, z / 80))) * 3.2 * w[DESERT];   // барханы
    // русло: узкая полоса вдоль нулевой линии шума, в горах сходит на нет
    const rv = Math.abs(N.fbm2(x / 520 + 9.1, z / 520 + 3.3, 2) * 1.8);
    let river = 1 - smooth(0, 0.075, rv);
    if (river > 0) {
      river *= 1 - smooth(SEA + 22, SEA + 40, h);
      const bed = SEA - 3.6;
      if (h > bed) h -= (h - bed) * river * river * (3 - 2 * river);
    }
    col.h = Math.max(4, Math.min(H - 14, Math.floor(h)));
    col.river = river;
    return col;
  }

  // Цвет травы или листвы в колонке, 0..255 → out[0..2].
  function tint(x, z, leaves, out) {
    climate(x, z);
    const pal = leaves ? LEAVES_RGB : GRASS_RGB;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < NB; i++) {
      const k = w[i], c = pal[i];
      r += c[0] * k; g += c[1] * k; b += c[2] * k;
    }
    out[0] = r; out[1] = g; out[2] = b;
    return col.t;
  }

  // ---- расширенная область чанка: колонки с полями
  const eh = new Int16Array(EW * EW), eb = new Uint8Array(EW * EW), er = new Float32Array(EW * EW);
  const esurf = new Uint8Array(EW * EW);
  const la = new Float32Array(LW * LW * LH), lb = new Float32Array(LW * LW * LH), lc = new Float32Array(LW * LW * LH);
  const ca = new Float32Array(LH), cb = new Float32Array(LH), cc = new Float32Array(LH);

  // Блок на поверхности колонки расширенной области (ex, ez — в её координатах, не на самом краю).
  function surface(ex, ez, wx, wz) {
    const i = ez * EW + ex, h = eh[i], biome = eb[i], alt = h - SEA;
    if (h < SEA - 1) {                                    // дно
      if (biome === SWAMP) return B.MUD;
      if (er[i] > 0.45) return hash2(seed, wx >> 2, wz >> 2, 21) < 0.45 ? B.CLAY : B.GRAVEL;
      return alt < -7 ? B.GRAVEL : B.SAND;
    }
    const slope = Math.max(
      Math.abs(eh[i - 1] - h), Math.abs(eh[i + 1] - h), Math.abs(eh[i - EW] - h), Math.abs(eh[i + EW] - h),
    );
    const j = hash2(seed, wx, wz, 22);
    if (alt > 50 + j * 5) return B.SNOW;                  // снежные шапки
    if (alt > 36 + j * 6 || slope >= 3) return biome === DESERT ? B.SANDSTONE : B.STONE;
    if (biome === DESERT) return B.SAND;
    if (alt <= 1 && biome !== SWAMP && biome !== TUNDRA) return B.SAND;   // берег
    if (biome === TUNDRA) return B.SNOW;
    if (biome === TAIGA) return j < 0.22 ? B.SNOW : B.GRASS;
    if (biome === SWAMP) return alt <= 0 && j < 0.5 ? B.MUD : B.GRASS;
    return B.GRASS;
  }

  // Рудные жилы чанка (ccx, ccz); в blocks чанка (cx, cz) попадает только то, что на него приходится.
  function veins(ccx, ccz, cx, cz, blocks) {
    const R = mulberry((hash2(seed, ccx, ccz, 31) * 4294967296) >>> 0);
    const ox = cx * CS, oz = cz * CS;
    for (let o = 0; o < ORES.length; o++) {
      const ore = ORES[o], id = ORE0 + o;
      const n = Math.floor(ore.veins) + (R() < ore.veins % 1 ? 1 : 0);
      for (let v = 0; v < n; v++) {
        let x = ccx * CS + Math.floor(R() * CS), z = ccz * CS + Math.floor(R() * CS);
        let y = ore.y[0] + Math.floor(((R() + R()) / 2) * (ore.y[1] - ore.y[0] + 1));
        const size = ore.size[0] + Math.floor(R() * (ore.size[1] - ore.size[0] + 1));
        for (let s = 0; s < size; s++) {
          const lx = x - ox, lz = z - oz;
          if (lx >= 0 && lx < CS && lz >= 0 && lz < CS && y > 0 && y < H) {
            const i = idx(lx, y, lz), cur = blocks[i];
            if (cur === B.STONE || cur === B.DEEPSTONE || cur === B.ABYSS) blocks[i] = id;
          }
          const d = Math.floor(R() * 6);
          if (d === 0) x++; else if (d === 1) x--; else if (d === 2) z++; else if (d === 3) z--;
          else if (d === 4) y++; else y--;
        }
      }
    }
  }

  // Дерево с корнем в (wx, wz) на высоте y; ставит только блоки, попадающие в чанк.
  function tree(blocks, ox, oz, wx, wz, y, kind, r1, r2) {
    const put = (x, yy, z, id, force) => {
      const lx = x - ox, lz = z - oz;
      if (lx < 0 || lx >= CS || lz < 0 || lz >= CS || yy < 1 || yy >= H) return;
      const i = idx(lx, yy, lz), cur = blocks[i];
      if (cur === B.AIR || (force && (cur === B.LEAVES || cur === B.NEEDLES)) || cur === B.TALLGRASS || cur === B.FLOWER) blocks[i] = id;
    };
    const blob = (cy, r, hgt, id, cut) => {
      for (let dy = 0; dy < hgt; dy++) {
        const rr = dy === hgt - 1 && r > 1 ? r - 1 : r;
        for (let dz = -rr; dz <= rr; dz++) {
          for (let dx = -rr; dx <= rr; dx++) {
            if (Math.abs(dx) === rr && Math.abs(dz) === rr && rr > 0 && hash2(seed, wx + dx * 7 + dy, wz + dz * 13, 41) < cut) continue;
            put(wx + dx, cy + dy, wz + dz, id, false);
          }
        }
      }
    };
    // корни: ствол уходит вниз до земли, если под ним пещера
    const trunk = (hgt, id) => { for (let i = -3; i < hgt; i++) put(wx, y + i, wz, id, i >= 0); };
    if (kind === 'oak') {
      const hgt = 4 + Math.floor(r1 * 3);
      trunk(hgt, B.LOG);
      blob(y + hgt - 2, 2, 3, B.LEAVES, 0.7);
      put(wx, y + hgt + 1, wz, B.LEAVES, false);
    } else if (kind === 'birch') {
      const hgt = 5 + Math.floor(r1 * 3);
      trunk(hgt, B.BIRCH_LOG);
      blob(y + hgt - 2, 1 + (r2 > 0.5 ? 1 : 0), 3, B.LEAVES, 0.9);
      put(wx, y + hgt + 1, wz, B.LEAVES, false);
    } else if (kind === 'pine') {
      const hgt = 6 + Math.floor(r1 * 4);
      trunk(hgt, B.PINE_LOG);
      for (let i = 2; i <= hgt; i++) {
        const r = i === hgt ? 0 : (hgt - i) % 2 ? (hgt - i > 4 ? 2 : 1) : (hgt - i > 3 ? 1 : 0);
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) if (Math.abs(dx) + Math.abs(dz) <= r + (r > 1 ? 1 : 0)) put(wx + dx, y + i, wz + dz, B.NEEDLES, false);
        }
      }
      put(wx, y + hgt + 1, wz, B.NEEDLES, false);
    } else if (kind === 'willow') {
      const hgt = 3 + Math.floor(r1 * 2);
      trunk(hgt, B.LOG);
      blob(y + hgt - 1, 3, 2, B.LEAVES, 1);
      for (let k = 0; k < 10; k++) {                       // свисающие пряди
        const a = hash2(seed, wx + k, wz, 42) * 6.283, len = 1 + Math.floor(hash2(seed, wx, wz + k, 43) * 3);
        const dx = Math.round(Math.cos(a) * 3), dz = Math.round(Math.sin(a) * 3);
        for (let d = 1; d <= len; d++) put(wx + dx, y + hgt - 1 - d, wz + dz, B.LEAVES, false);
      }
    } else if (kind === 'acacia') {
      const hgt = 3 + Math.floor(r1 * 3);
      trunk(hgt, B.LOG);
      blob(y + hgt, 3, 1, B.LEAVES, 1);
      blob(y + hgt + 1, 2, 1, B.LEAVES, 0.5);
    } else if (kind === 'cactus') {
      const hgt = 2 + Math.floor(r1 * 3);
      for (let i = 0; i < hgt; i++) put(wx, y + i, wz, B.CACTUS, false);
    } else {                                               // сухое дерево
      const hgt = 2 + Math.floor(r1 * 3);
      trunk(hgt, B.LOG);
    }
  }

  // Какое дерево растёт в биоме и как часто (доля клеток 5×5, в которых оно есть).
  function treeFor(biome, r) {
    if (biome === FOREST) return r < 0.62 ? (r < 0.4 ? 'oak' : 'birch') : null;
    if (biome === TAIGA) return r < 0.55 ? 'pine' : null;
    if (biome === PLAINS) return r < 0.07 ? (r < 0.05 ? 'oak' : 'birch') : null;
    if (biome === SWAMP) return r < 0.3 ? 'willow' : null;
    if (biome === STEPPE) return r < 0.035 ? (r < 0.028 ? 'acacia' : 'dead') : null;
    if (biome === DESERT) return r < 0.11 ? (r < 0.09 ? 'cactus' : 'dead') : null;
    return r < 0.05 ? (r < 0.035 ? 'pine' : 'dead') : null;   // тундра
  }

  // Заполняет blocks (Uint8Array на VOL) чанка (cx, cz).
  function chunk(cx, cz, blocks) {
    const ox = cx * CS, oz = cz * CS;
    blocks.fill(0);
    for (let ez = 0; ez < EW; ez++) {
      for (let ex = 0; ex < EW; ex++) {
        const c = column(ox + ex - M, oz + ez - M), i = ez * EW + ex;
        eh[i] = c.h; eb[i] = c.biome; er[i] = c.river;
      }
    }
    for (let ez = 1; ez < EW - 1; ez++) {
      for (let ex = 1; ex < EW - 1; ex++) esurf[ez * EW + ex] = surface(ex, ez, ox + ex - M, oz + ez - M);
    }

    // шум пещер на редкой решётке: между узлами он меняется плавно, его хватает интерполировать
    let hmax = 0;
    for (let z = 0; z < CS; z++) for (let x = 0; x < CS; x++) hmax = Math.max(hmax, eh[(z + M) * EW + x + M]);
    const ltop = Math.min(LH, Math.ceil(hmax / LAT) + 2);
    for (let ly = 0; ly < ltop; ly++) {
      const y = ly * LAT;
      for (let lz = 0; lz < LW; lz++) {
        for (let lx = 0; lx < LW; lx++) {
          const x = ox + lx * LAT, z = oz + lz * LAT, i = (ly * LW + lz) * LW + lx;
          la[i] = N.n3(x / 46, y / 27, z / 46);
          lb[i] = N.n3(x / 46 + 91.3, y / 27 + 17.7, z / 46 - 33.1);
          lc[i] = N.fbm3(x / 80 - 13.1, y / 44 + 7.7, z / 80 + 29.3, 2);
        }
      }
    }

    for (let z = 0; z < CS; z++) {
      for (let x = 0; x < CS; x++) {
        const ei = (z + M) * EW + x + M, h = eh[ei], biome = eb[ei], top = esurf[ei];
        const wx = ox + x, wz = oz + z;
        const j = hash2(seed, wx, wz, 23);
        const deepY = DEEP_Y + Math.floor(j * 3), abyssY = ABYSS_Y + Math.floor(j * 2);
        const soil = top === B.STONE || top === B.SANDSTONE ? 0 : 3 + Math.floor(j * 2);
        const sandy = top === B.SAND && biome === DESERT;
        const wet = h < SEA + 2 || er[ei] > 0.3;
        // пещеры: шум в колонке по уровням решётки
        const fx = x / LAT, fz = z / LAT, ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
        for (let ly = 0; ly < ltop; ly++) {
          const i0 = (ly * LW + iz) * LW + ix, i1 = i0 + LW;
          const k00 = (1 - tx) * (1 - tz), k10 = tx * (1 - tz), k01 = (1 - tx) * tz, k11 = tx * tz;
          ca[ly] = la[i0] * k00 + la[i0 + 1] * k10 + la[i1] * k01 + la[i1 + 1] * k11;
          cb[ly] = lb[i0] * k00 + lb[i0 + 1] * k10 + lb[i1] * k01 + lb[i1 + 1] * k11;
          cc[ly] = lc[i0] * k00 + lc[i0 + 1] * k10 + lc[i1] * k01 + lc[i1 + 1] * k11;
        }
        blocks[idx(x, 0, z)] = B.BEDROCK;
        for (let y = 1; y <= h; y++) {
          const depth = h - y;
          let id;
          if (depth === 0) id = top;
          else if (depth <= soil) id = sandy ? B.SAND : top === B.SNOW && depth === 1 && h - SEA > 40 ? B.SNOW : B.DIRT;
          else if (sandy && depth <= soil + 5) id = B.SANDSTONE;
          else id = y < abyssY ? B.ABYSS : y < deepY ? B.DEEPSTONE : B.STONE;
          if (y >= 3) {
            const fy = y / LAT, iy = Math.floor(fy), ty = fy - iy;
            const a = ca[iy] + (ca[iy + 1] - ca[iy]) * ty, b = cb[iy] + (cb[iy + 1] - cb[iy]) * ty;
            const c = cc[iy] + (cc[iy + 1] - cc[iy]) * ty;
            const tun = a * a + b * b;
            // тоннели везде, залы — чем глубже, тем чаще; у поверхности пещера выходит наружу только «сердцевиной» тоннеля
            let open = tun < 0.0075 || c > 0.2 + (y / H) * 0.42;
            if (open && depth < 5) open = !wet && tun < 0.0032;
            if (open) id = B.AIR;
          }
          blocks[idx(x, y, z)] = id;
        }
        if (h < SEA - 1) {
          const frozen = biome === TUNDRA || biome === TAIGA;
          for (let y = h + 1; y < SEA; y++) blocks[idx(x, y, z)] = frozen && y === SEA - 1 ? B.ICE : B.WATER;
        }
      }
    }

    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) veins(cx + dx, cz + dz, cx, cz, blocks);

    // светящиеся грибы на полу пещер
    for (let z = 0; z < CS; z++) {
      for (let x = 0; x < CS; x++) {
        if (hash2(seed, ox + x, oz + z, 24) > 0.045) continue;
        const h = eh[(z + M) * EW + x + M];
        const y0 = 4 + Math.floor(hash2(seed, ox + x, oz + z, 25) * Math.max(1, h - 12));
        for (let y = y0; y < Math.min(h - 6, y0 + 14); y++) {
          const i = idx(x, y, z);
          if (blocks[i] === B.AIR && blocks[i - 256] !== B.AIR && blocks[i - 256] !== B.WATER) { blocks[i] = B.MUSHROOM; break; }
        }
      }
    }

    // деревья: по одному возможному на клетку 5×5, клетки берутся с запасом на крону
    const G = 5;
    const g0x = Math.floor((ox - 3) / G), g1x = Math.floor((ox + CS + 2) / G);
    const g0z = Math.floor((oz - 3) / G), g1z = Math.floor((oz + CS + 2) / G);
    for (let gz = g0z; gz <= g1z; gz++) {
      for (let gx = g0x; gx <= g1x; gx++) {
        const wx = gx * G + Math.floor(hash2(seed, gx, gz, 51) * G), wz = gz * G + Math.floor(hash2(seed, gx, gz, 52) * G);
        const ex = wx - ox + M, ez = wz - oz + M;
        if (ex < 1 || ex >= EW - 1 || ez < 1 || ez >= EW - 1) continue;
        const ei = ez * EW + ex, h = eh[ei], top = esurf[ei];
        if (h < SEA - 1) continue;
        const kind = treeFor(eb[ei], hash2(seed, gx, gz, 53));
        if (!kind) continue;
        const soil = top === B.GRASS || top === B.MUD || top === B.SNOW || top === B.DIRT;
        if (kind === 'cactus' || kind === 'dead' ? !(soil || top === B.SAND) : !soil) continue;
        if (top === B.SNOW && h - SEA > 44) continue;      // на снежных шапках гор деревьев нет
        tree(blocks, ox, oz, wx, wz, h + 1, kind, hash2(seed, gx, gz, 54), hash2(seed, gx, gz, 55));
      }
    }

    // трава, цветы, камыш, сухие кусты
    for (let z = 0; z < CS; z++) {
      for (let x = 0; x < CS; x++) {
        const ei = (z + M) * EW + x + M, h = eh[ei], biome = eb[ei];
        if (h < SEA - 1 || h >= H - 2) continue;
        const i = idx(x, h + 1, z), top = blocks[i - 256];
        if (blocks[i] !== B.AIR) continue;
        const r = hash2(seed, ox + x, oz + z, 61);
        let d = 0;
        if (top === B.GRASS) {
          const grass = biome === PLAINS ? 0.26 : biome === FOREST ? 0.16 : biome === STEPPE ? 0.22 : biome === SWAMP ? 0.24 : 0.06;
          const flower = biome === PLAINS ? 0.035 : biome === FOREST ? 0.02 : 0.004;
          if (biome === SWAMP && h <= SEA && r > 0.7) d = B.REEDS;
          else if (r < flower) d = B.FLOWER;
          else if (r < flower + grass) d = B.TALLGRASS;
          else if (biome === STEPPE && r > 0.985) d = B.DEADBUSH;
        } else if (top === B.MUD && h <= SEA) {
          if (r < 0.35) d = B.REEDS;
        } else if (top === B.SAND && biome === DESERT) {
          if (r < 0.012) d = B.DEADBUSH;
        }
        if (d) blocks[i] = d;
      }
    }
  }

  // Место, где игрок появляется: ближайшая к началу координат ровная суша в спокойном биоме.
  // Место появления игрока: суша у леса (первым делом нужны брёвна), не на горе и не у реки.
  // Лес ищется в 300 м от начала координат; нет его — равнина, потом степь, потом любая суша.
  function findSpawn() {
    const best = [null, null, null, null];
    for (let r = 0; r < 120; r++) {
      const n = Math.max(1, r * 6);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + r * 0.7;
        const x = Math.round(Math.cos(a) * r * 8), z = Math.round(Math.sin(a) * r * 8);
        const c = column(x, z);
        if (c.h < SEA + 1 || c.river > 0.05) continue;
        const low = c.h < SEA + 18;
        const rank = low && c.biome === FOREST ? 0 : low && c.biome === PLAINS ? 1 : low && c.biome === STEPPE ? 2 : 3;
        if (!best[rank]) best[rank] = { x, z, y: c.h + 1 };
        if (rank === 0) return best[0];
      }
      if (r > 38 && (best[1] || best[2])) break;
    }
    return best[0] || best[1] || best[2] || best[3] || { x: 0, z: 0, y: SEA + 30 };
  }

  return { seed, column, climate, tint, chunk, findSpawn };
}
