import { CS, H, SEA, DEEP_Y, ABYSS_Y, B, ORES, ORE_ID, LODE, MOTHER, idx, beltOf, veinsOf, BELT_R, RELAY, BOSS, BUNKER, MINE, SOLID, MARSH, FROST, WORKS, TOWER } from './blocks.js';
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
const SICK_GRASS = rgb(0x9aa03c), SICK_LEAF = rgb(0x7f8a2e);
const COLD_GRASS = rgb(0xc4d2cc), COLD_LEAF = rgb(0x4f7f6a);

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
  const col = { t: 0, m: 0, biome: 0, h: 0, river: 0, marsh: 0, frost: 0, w };

  // Насколько место (x, z) — топи: 0 вне пояса топей, 1 в его глубине; у границ пояса сходит на нет за MARSH.ramp
  // метров. Пока место высадки ищется (finding), топей нет: оно само от них зависеть не должно.
  let center = null, finding = false;
  const M0 = BELT_R[MARSH.belt], M1 = BELT_R[MARSH.belt + 1];
  function marsh(x, z) {
    if (finding) return 0;
    if (!center) { finding = true; center = findSpawn(); finding = false; }
    const d = Math.hypot(x - center.x, z - center.z);
    if (d <= M0 || d >= M1) return 0;
    return Math.min(1, (d - M0) / MARSH.ramp, (M1 - d) / MARSH.ramp);
  }
  // Насколько место (x, z) — мёрзлое плато: так же, как топи, только для пояса FROST.belt.
  const F0 = BELT_R[FROST.belt], F1 = BELT_R[FROST.belt + 1];
  function frost(x, z) {
    if (finding) return 0;
    if (!center) { finding = true; center = findSpawn(); finding = false; }
    const d = Math.hypot(x - center.x, z - center.z);
    if (d <= F0 || d >= F1) return 0;
    return Math.min(1, (d - F0) / FROST.ramp, (F1 - d) / FROST.ramp);
  }

  function climate(x, z) {
    let t = Math.max(-1.3, Math.min(1.3, N.fbm2(x / 430 + 31.7, z / 430 - 12.3, 3) * 2.1));
    let m = Math.max(-1.3, Math.min(1.3, N.fbm2(x / 390 - 77.1, z / 390 + 45.9, 3) * 2.1));
    // топи: климат пояса стянут к болоту (тёплому и сырому), что бы там ни росло прежде
    const mk = marsh(x, z) * MARSH.bias;
    if (mk > 0) { t += (BIO[SWAMP][0] - t) * mk; m += (BIO[SWAMP][1] - m) * mk; }
    col.marsh = mk;
    // плато: холодно всегда — тундра там, где сухо, тайга там, где сыро (влага остаётся своей)
    const fk = frost(x, z) * FROST.bias;
    if (fk > 0) t += (-0.72 - t) * fk;
    col.frost = fk;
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
    // плато — ровное нагорье: гор и крутых холмов на нём меньше, чем в обычной тундре
    if (col.frost > 0) { const fr = col.frost / FROST.bias; mnt *= 1 - FROST.flat * fr; amp *= 1 - 0.4 * fr; }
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
    // топь: по низинам шума земля проседает под воду — кислотные лужи и протоки между кочками
    if (col.marsh > 0 && h < SEA + MARSH.poolTop) {
      const pool = smooth(MARSH.pool[0], MARSH.pool[1], N.fbm2(x / 31 + 91.3, z / 31 - 17.7, 2) * 1.8) * (col.marsh / MARSH.bias) * (1 - smooth(SEA + MARSH.poolTop - 4, SEA + MARSH.poolTop, h));
      const bed = SEA - 2.6;
      if (pool > 0 && h > bed) h -= (h - bed) * pool;
    }
    // плато приподнято над соседними поясами: по краю — подъём, вода остаётся только в руслах и котловинах
    if (col.frost > 0) h += FROST.lift * smooth(0, 1, col.frost / FROST.bias);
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
    // в топях трава и листва желтеют и жухнут
    const mk = col.marsh;
    if (mk > 0) { const c = leaves ? SICK_LEAF : SICK_GRASS, k = mk * 0.75; r += (c[0] - r) * k; g += (c[1] - g) * k; b += (c[2] - b) * k; }
    // на плато трава под инеем, хвоя темнее
    const fk = col.frost;
    if (fk > 0) { const c = leaves ? COLD_LEAF : COLD_GRASS, k = fk * 0.7; r += (c[0] - r) * k; g += (c[1] - g) * k; b += (c[2] - b) * k; }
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
    if (frost(wx, wz) > 0.3 + j * 0.3) return B.SNOW;     // плато целиком под снегом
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
    const belt = beltAt(ccx * CS + 8, ccz * CS + 8);        // чем дальше пояс, тем богаче его руды
    for (let o = 0; o < ORES.length; o++) {
      const ore = ORES[o], id = ORE_ID[o], per = veinsOf(ore, belt);
      const n = Math.floor(per) + (R() < per % 1 ? 1 : 0);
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
    // богатые залежи — своим генератором случайных чисел: обычные жилы от них не сдвигаются, и миры, начатые
    // до залежей, остаются теми же (залежь лишь заменяет глубинный камень, которого игрок не трогал)
    const L = mulberry((hash2(seed, ccx, ccz, 47) * 4294967296) >>> 0);
    const per = LODE.per[Math.min(belt, LODE.per.length - 1)], n = Math.floor(per) + (L() < per % 1 ? 1 : 0);
    for (let v = 0; v < n; v++) {
      // руда залежи — любая из тех, что в этом поясе вообще встречаются
      // (поздние руды — олово, сланец — в этот выбор не входят: иначе залежи в уже начатых мирах сменили бы руду)
      const kinds = [], late = [];
      for (let o = 0; o < ORES.length; o++) if (veinsOf(ORES[o], belt) > 0) (ORES[o].late ? late : kinds).push(o);
      let id = ORE_ID[kinds[Math.floor(L() * kinds.length)]];
      // с пояса топей часть залежей сложена его собственным сырьём
      if (belt >= FROST.belt) {
        // на плато — его собственное сырьё (то, чего нет в топях)
        const own = late.filter((o) => !veinsOf(ORES[o], FROST.belt - 1));
        if (own.length && hash2(seed, ccx * 3 + v, ccz, 48) < FROST.lode) id = ORE_ID[own[Math.floor(hash2(seed, ccx, ccz * 3 + v, 49) * own.length)]];
      } else if (belt >= MARSH.belt && late.length && hash2(seed, ccx * 3 + v, ccz, 48) < MARSH.lode) id = ORE_ID[late[Math.floor(hash2(seed, ccx, ccz * 3 + v, 49) * late.length)]];
      const x0 = ccx * CS + Math.floor(L() * CS), z0 = ccz * CS + Math.floor(L() * CS), y0 = LODE.y[0] + Math.floor(L() * (LODE.y[1] - LODE.y[0] + 1));
      const size = LODE.size[0] + Math.floor(L() * (LODE.size[1] - LODE.size[0] + 1));
      let x = x0, y = y0, z = z0;
      for (let s = 0; s < size; s++) {
        const lx = x - ox, lz = z - oz;
        if (lx >= 0 && lx < CS && lz >= 0 && lz < CS && y > 0 && y < H) {
          const i = idx(lx, y, lz), cur = blocks[i];
          if (cur === B.STONE || cur === B.DEEPSTONE || cur === B.ABYSS) blocks[i] = id;
        }
        const d = Math.floor(L() * 6);
        if (d === 0) x++; else if (d === 1) x--; else if (d === 2) z++; else if (d === 3) z--;
        else if (d === 4) y++; else y--;
        // залежь — комок, а не нитка: ушла далеко от середины — возвращается к ней
        if (Math.abs(x - x0) > 3 || Math.abs(z - z0) > 3 || Math.abs(y - y0) > 4) { x = x0 + Math.round((x - x0) / 2); y = y0 + Math.round((y - y0) / 2); z = z0 + Math.round((z - z0) / 2); }
      }
    }
    // сверхбогатая залежь — третьим генератором: ни жилы, ни прежние залежи от неё не сдвигаются, а в мирах,
    // начатых раньше, она лишь заменяет породу на дне, которой игрок не трогал
    const M = mulberry((hash2(seed, ccx, ccz, 57) * 4294967296) >>> 0);
    if (M() < MOTHER.per[Math.min(belt, MOTHER.per.length - 1)]) {
      const kinds = [];
      for (let o = 0; o < ORES.length; o++) if (veinsOf(ORES[o], belt) > 0) kinds.push(o);
      const id = ORE_ID[kinds[Math.floor(M() * kinds.length)]];
      const x0 = ccx * CS + Math.floor(M() * CS), z0 = ccz * CS + Math.floor(M() * CS), y0 = MOTHER.y[0] + Math.floor(M() * (MOTHER.y[1] - MOTHER.y[0] + 1));
      const size = MOTHER.size[0] + Math.floor(M() * (MOTHER.size[1] - MOTHER.size[0] + 1));
      let x = x0, y = y0, z = z0;
      for (let s = 0; s < size; s++) {
        const lx = x - ox, lz = z - oz;
        if (lx >= 0 && lx < CS && lz >= 0 && lz < CS && y > 0 && y < H) {
          const i = idx(lx, y, lz), cur = blocks[i];
          if (cur === B.STONE || cur === B.DEEPSTONE || cur === B.ABYSS) blocks[i] = id;
        }
        const d = Math.floor(M() * 6);
        if (d === 0) x++; else if (d === 1) x--; else if (d === 2) z++; else if (d === 3) z--;
        else if (d === 4) y++; else y--;
        if (Math.abs(x - x0) > MOTHER.wide || Math.abs(z - z0) > MOTHER.wide || Math.abs(y - y0) > MOTHER.high) { x = x0 + Math.round((x - x0) / 2); y = y0 + Math.round((y - y0) / 2); z = z0 + Math.round((z - z0) / 2); }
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

    // мины на полу пещер: со второго пояса, чем дальше, тем гуще; только на целом блоке и не у самой поверхности
    if (Math.hypot(ox + 8 - origin().x, oz + 8 - origin().z) > BELT_R[1] - 24) {
      for (let z = 0; z < CS; z++) {
        for (let x = 0; x < CS; x++) {
          const rate = MINE.rate[Math.min(beltAt(ox + x, oz + z), MINE.rate.length - 1)];
          if (!rate || hash2(seed, ox + x, oz + z, 71) > rate * 4) continue;      // ×4: пол пещеры находится не в каждой колонке
          const h = eh[(z + M) * EW + x + M];
          const y0 = 4 + Math.floor(hash2(seed, ox + x, oz + z, 72) * Math.max(1, h - 14));
          for (let y = y0; y < Math.min(h - 7, y0 + 18); y++) {
            const i = idx(x, y, z);
            if (blocks[i] === B.AIR && blocks[i + 256] === B.AIR && SOLID[blocks[i - 256]]) { blocks[i] = B.MINE; break; }
          }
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
        // болотный цвет — только в топях, на траве и грязи
        if (top === B.GRASS || top === B.MUD) { const mk = marsh(ox + x, oz + z); if (mk > 0.25 && hash2(seed, ox + x, oz + z, 62) < 0.016 * mk) d = B.BOGBLOOM; }
        if (d) blocks[i] = d;
      }
    }

    // ретрансляторы — последними: они расчищают себе место
    for (const s of relays()) {
      if (s.x + 2 < ox || s.x - 2 >= ox + CS || s.z + 2 < oz || s.z - 2 >= oz + CS) continue;
      const put = (dx, y, dz, id) => {
        const x = s.x + dx - ox, z = s.z + dz - oz;
        if (x >= 0 && x < CS && z >= 0 && z < CS && y > 0 && y < H) blocks[idx(x, y, z)] = id;
      };
      const T = RELAY.top;
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          for (let y = s.y - 4; y < s.y; y++) put(dx, y, dz, B.RELAY_PLATE);        // плита-основание вровень с землёй
          for (let y = s.y; y <= s.y + T + 3; y++) put(dx, y, dz, B.AIR);
        }
      }
      for (let y = s.y; y < s.y + T; y++) { put(0, y, 0, B.RELAY_PLATE); put(1, y, 0, B.LADDER_1); }   // мачта и лестница по ней
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if ((dx || dz) && !(dx === 1 && !dz)) put(dx, s.y + T - 2, dz, B.RELAY_PLATE);   // площадка
      put(0, s.y + T, 0, B.RELAY_CORE);
    }
    // двор директора: ровная плита с четырьмя столбами по углам
    for (const s of bosses()) {
      const Y = BOSS.yard;
      if (s.x + Y < ox || s.x - Y >= ox + CS || s.z + Y < oz || s.z - Y >= oz + CS) continue;
      for (let dz = -Y; dz <= Y; dz++) {
        for (let dx = -Y; dx <= Y; dx++) {
          const x = s.x + dx - ox, z = s.z + dz - oz;
          if (x < 0 || x >= CS || z < 0 || z >= CS) continue;
          const post = Math.abs(dx) === Y && Math.abs(dz) === Y;
          for (let y = s.y - 3; y < s.y; y++) blocks[idx(x, y, z)] = B.RELAY_PLATE;
          for (let y = s.y; y <= Math.min(H - 1, s.y + 12); y++) blocks[idx(x, y, z)] = post && y < s.y + 4 ? B.RELAY_PLATE : B.AIR;
        }
      }
    }
    // бункеры: будка с маяком на мачте, лестница вниз в зал, из зала — в хранилище с терминалом
    for (const s of bunkers()) {
      if (s.x + 6 < ox || s.x - 6 >= ox + CS || s.z + 11 < oz || s.z - 4 >= oz + CS) continue;
      const put = (dx, y, dz, id) => {
        const x = s.x + dx - ox, z = s.z + dz - oz;
        if (x >= 0 && x < CS && z >= 0 && z < CS && y > 0 && y < H) blocks[idx(x, y, z)] = id;
      };
      const box = (x0, y0, z0, x1, y1, z1, id) => { for (let y = y0; y <= y1; y++) for (let dz = z0; dz <= z1; dz++) for (let dx = x0; dx <= x1; dx++) put(dx, y, dz, id); };
      const Y = s.y, A = Y - BUNKER.depth[0], V = Y - BUNKER.depth[1];
      // будка 5 × 5: фундамент, стены с крышей, проём на юг (+z), перед ним расчищено
      box(-2, Y - 3, -2, 2, Y + 3, 2, B.BUNKER);
      box(-1, Y, -1, 1, Y + 2, 1, B.AIR);
      box(-1, Y, 3, 1, Y + 3, 5, B.AIR);
      box(-1, Y - 2, 3, 1, Y - 1, 5, B.BUNKER);
      box(0, Y, 2, 0, Y + 1, 2, B.AIR);
      put(0, Y + 3, 1, B.BUNKER_LAMP);
      // мачта с маяком: по нему бункер видно издалека
      for (let y = Y + 4; y < Y + BUNKER.mast; y++) put(0, y, 0, B.BUNKER);
      put(0, Y + BUNKER.mast, 0, B.BUNKER_LAMP);
      // зал: 7 × 9 в свету, три блока высотой
      box(-4, A - 1, -2, 4, A + 3, 8, B.BUNKER);
      box(-3, A, -1, 3, A + 2, 7, B.AIR);
      // хранилище: 5 × 5, под дальним углом зала
      box(-4, V - 1, 3, 2, V + 3, 9, B.BUNKER);
      box(-3, V, 4, 1, V + 2, 8, B.AIR);
      // шахты: из будки в зал у северной стены, из зала в хранилище у западной; стенки обложены бетоном
      box(-1, A + 4, -2, 1, Y - 1, 0, B.BUNKER);
      for (let y = A; y <= Y + 1; y++) put(0, y, -1, B.LADDER_3);
      box(-4, V + 4, 3, -2, A - 2, 5, B.BUNKER);
      for (let y = V; y <= A + 1; y++) put(-3, y, 4, B.LADDER_1);
      // лампы в потолке — через три-четыре блока: свет блока быстро гаснет
      for (const [dx, dz] of [[-2, 1], [2, 1], [0, 3], [-2, 5], [2, 5]]) put(dx, A + 3, dz, B.BUNKER_LAMP);
      for (const [dx, dz] of [[-2, 5], [0, 5], [-2, 7], [0, 7]]) put(dx, V + 3, dz, B.BUNKER_LAMP);
      // тайники и терминал
      put(3, A, 7, B.CACHE); put(-3, A, 7, B.CACHE); put(3, A, -1, B.CACHE);
      put(1, V, 4, B.CACHE); put(-3, V, 8, B.CACHE);
      put(1, V, 8, B.TERMINAL);
    }
    // заводы машин — последними: здание целиком из неразрушаемых блоков, над крышей расчищено
    for (const s of works()) {
      if (s.x0 + s.w < ox || s.x0 >= ox + CS || s.z0 + s.d < oz || s.z0 - 6 >= oz + CS) continue;
      const pl = worksPlan(s), Y = s.y, HI = WORKS.high, top = Math.min(H - 1, Y + HI + 40), gate = s.ex * WP + 4;
      for (let z = 0; z < CS; z++) {
        for (let x = 0; x < CS; x++) {
          const lx = ox + x - s.x0, lz = oz + z - s.z0;
          if (lx < 0 || lx > s.w || lz > s.d || lz < -6) continue;
          if (lz < 0) {
            // площадка перед воротами: ровная плита, над ней расчищено
            if (Math.abs(lx - gate) > 3) continue;
            for (let y = Y - 3; y < Y; y++) blocks[idx(x, y, z)] = B.WORKS_WALL;
            for (let y = Y; y <= top; y++) blocks[idx(x, y, z)] = B.AIR;
            continue;
          }
          // фундамент — до земли, если она ниже
          for (let y = Y - 1; y >= Y - 4; y--) blocks[idx(x, y, z)] = B.WORKS_WALL;
          // свет — полосами в полу, через две клетки: потолок высоко, одной лампы под ним мало. В тёмных клетках их нет
          if (lx % 3 === 1 && lz % 3 === 1 && lx % WP && lz % WP && lx < s.w && lz < s.d && pl.lit[Math.floor(lz / WP) * WGW + Math.floor(lx / WP)]) blocks[idx(x, Y - 1, z)] = B.WORKS_LAMP;
          for (let y = Y - 5; y > Math.max(1, Y - 20) && !SOLID[blocks[idx(x, y, z)]]; y--) blocks[idx(x, y, z)] = B.WORKS_WALL;
          for (let ly = 0; ly <= HI; ly++) blocks[idx(x, Y + ly, z)] = worksCell(s, pl, lx, lz, ly);
          for (let y = Y + HI + 1; y <= top; y++) blocks[idx(x, y, z)] = B.AIR;
        }
      }
    }
    // радиовышки: башня на плите, вокруг и над ней расчищено
    for (const s of towers()) {
      if (s.x + TPAD < ox || s.x - TPAD >= ox + CS || s.z + TPAD < oz || s.z - TPAD >= oz + CS) continue;
      const pl = towerPlan(s), hi = Math.min(H - 1, pl.top + TOWER.mast + 4);
      for (let z = 0; z < CS; z++) {
        for (let x = 0; x < CS; x++) {
          const dx = ox + x - s.x, dz = oz + z - s.z;
          if (Math.abs(dx) > TPAD || Math.abs(dz) > TPAD) continue;
          for (let y = s.y - 6; y <= hi; y++) { const id = towerCell(s, pl, dx, dz, y); if (id >= 0) blocks[idx(x, y, z)] = id; }
        }
      }
    }
  }

  // ---------------------------------------------------------------- радиовышки
  // Вышка — столб 7 × 7 (THALF в каждую сторону от оси) на плите. Вверх ведут пролёты: пролёт k идёт по грани с
  // нормалью TN[k % 4] в сторону TN[(k + 1) % 4] — для того, кто висит лицом к стене, это влево. В осях пролёта
  // клетка (a, b) — a вдоль нормали, b вдоль хода. Обшивка грани — слой a = THALF; уступ в столбце b — жёлтый
  // блок, над которым вырезана щель в один блок: за кромку хватаются (тело висит снаружи, в a = THALF + 1), а
  // встать в щель нельзя. Уступы идут лесенкой: каждый следующий столбец — на той же высоте или на блок выше.
  // Пролёт начинается с балкона (первый — с плиты у земли) и кончается углом следующего балкона: он висит на
  // соседней грани, клетки a = 4…5, b = -3…4 в её осях, и его угол (4, -3) — последний уступ пролёта: на него
  // вылезают. Наверху — крыша столба и последний балкон; посреди крыши — станция с антенной.
  const THALF = 3, TPAD = 6, TN = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const tkey = (dx, dz, y) => dx + 8 + (dz + 8) * 16 + y * 256;
  // Клетка (a, b) пролёта k в осях вышки: [dx, dz].
  const tcell = (k, a, b) => { const n = TN[k % 4], t = TN[(k + 1) % 4]; return [n[0] * a + t[0] * b, n[1] * a + t[1] * b]; };

  // План вышки: { top — уровень крыши (на ней стоят), core: [x, y, z] — ядро станции, stages: [{ y — уровень
  // балкона, с которого пролёт начинается, tops: [верх уступа в столбцах b = -3…3], end — уровень следующего
  // балкона }], put — Map клетка → блок, cut — Set вырезанных клеток (щели) }.
  function towerPlan(s) {
    if (s.plan) return s.plan;
    const rnd = mulberry((hash2(seed, s.belt * 8 + s.i, 3, 97) * 4294967296) >>> 0);
    const N = TOWER.stages, W = TOWER.side, room = H - 3 - (TOWER.mast + 2) - s.y;
    // подъём каждого пролёта: первый уступ — в двух блоках над балконом, дальше — столько ступеней, сколько выпало
    const steps = [];
    for (let k = 0; k < N; k++) {
      const inc = new Array(W - 1).fill(0), n = TOWER.rise[0] - 3 + Math.floor(rnd() * (TOWER.rise[1] - TOWER.rise[0] + 1));
      for (let q = 0; q < n; q++) { let i = Math.floor(rnd() * (W - 1)); while (inc[i]) i = (i + 1) % (W - 1); inc[i] = 1; }
      steps.push(inc);
    }
    // вышка не должна упереться в потолок мира: лишние ступени снимаются с самых высоких пролётов
    const rise = (inc) => 3 + inc.reduce((a, v) => a + v, 0);
    for (let total = steps.reduce((a, inc) => a + rise(inc), 0); total > room; total--) {
      const inc = steps.reduce((a, q) => (rise(q) > rise(a) ? q : a));
      inc[inc.indexOf(1)] = 0;
    }
    const put = new Map(), cut = new Set(), stages = [];
    let y = s.y;
    const slab = (k, lvl) => {
      for (let a = THALF + 1; a <= THALF + 2; a++) for (let b = -THALF; b <= THALF + 1; b++) { const [dx, dz] = tcell(k, a, b); put.set(tkey(dx, dz, lvl - 1), B.TOWER_PLATE); }
      const [dx, dz] = tcell(k, THALF + 1, -THALF);
      put.set(tkey(dx, dz, lvl - 1), B.TOWER_LEDGE);      // угол, на который вылезают с предыдущего пролёта
    };
    for (let k = 0; k < N; k++) {
      const tops = [];
      let t = y + 2;
      for (let i = 0; i < W; i++) {
        if (i) t += steps[k][i - 1];
        tops.push(t);
        const [dx, dz] = tcell(k, THALF, i - THALF);
        put.set(tkey(dx, dz, t - 1), B.TOWER_LEDGE);
        cut.add(tkey(dx, dz, t));
      }
      const end = t + 1;
      stages.push({ y, tops, end });
      slab(k + 1, end);
      y = end;
    }
    // станция: тумба, ядро, антенна с перекладиной и огонь наверху
    put.set(tkey(0, 0, y), B.TOWER_PLATE);
    put.set(tkey(0, 0, y + 1), B.RADIO_CORE);
    for (let i = 0; i < TOWER.mast; i++) put.set(tkey(0, 0, y + 2 + i), B.TOWER_PLATE);
    put.set(tkey(1, 0, y + 3), B.TOWER_PLATE); put.set(tkey(-1, 0, y + 3), B.TOWER_PLATE);
    put.set(tkey(0, 0, y + 2 + TOWER.mast), B.TOWER_LAMP);
    s.plan = { top: y, core: [s.x, y + 1, s.z], stages, put, cut };
    return s.plan;
  }

  // Блок вышки в клетке (dx, dz) от её оси на высоте y; -1 — здесь вышка ничего не меняет.
  function towerCell(s, pl, dx, dz, y) {
    const k = tkey(dx, dz, y);
    if (pl.cut.has(k)) return B.AIR;
    const v = pl.put.get(k);
    if (v !== undefined) return v;
    const r = Math.max(Math.abs(dx), Math.abs(dz));
    if (r <= THALF && y < pl.top) return B.TOWER_PLATE;
    if (y < s.y) return y >= s.y - 4 ? B.TOWER_PLATE : -1;      // плита-основание
    return B.AIR;
  }

  // Где стоят радиовышки: TOWER.per на пояс, поровну по кругу, на ровной суше не выше TOWER.maxY, не ближе 70 м к
  // ретрансляторам и бункерам, 160 м ко двору директора, 60 м к стенам завода машин и 140 м друг к другу.
  // [{ belt, i, key, x, z, y — клетка над плитой, top — уровень крыши }]. Зависит только от зерна. Место, для
  // которого ровной суши не нашлось, пропускается: вышек в поясе может оказаться меньше.
  let masts = null;
  function towers() {
    if (masts) return masts;
    origin();
    const list = [];
    for (let b = 1; b < BELT_R.length; b++) {
      const per = TOWER.per[b] || 0, r0 = BELT_R[b], wid = (BELT_R[b + 1] ?? r0 + 500) - r0;
      const a0 = hash2(seed, b, 0, 96) * Math.PI * 2;
      for (let i = 0; i < per; i++) {
        let best = null;
        for (let k = 0; k < 64 && !best; k++) {
          const r = r0 + wid * (0.2 + 0.6 * hash2(seed, b * 8 + i, k, 98));
          const a = a0 + ((i + 0.5 + (hash2(seed, b * 8 + i, k, 99) - 0.5) * Math.min(0.9, 0.2 + k * 0.03)) / per) * Math.PI * 2;
          const x = Math.round(center.x + Math.cos(a) * r), z = Math.round(center.z + Math.sin(a) * r);
          const c = column(x, z), h = c.h;
          if (h < SEA + 1 || h >= TOWER.maxY || c.river > 0.05) continue;
          let ok = true;
          for (const [dx, dz] of [[6, 0], [-6, 0], [0, 6], [0, -6], [6, 6], [-6, -6], [6, -6], [-6, 6]]) { const q = column(x + dx, z + dz); if (Math.abs(q.h - h) > 3 || q.h < SEA) { ok = false; break; } }
          if (!ok) continue;
          if (relays().some((t) => Math.hypot(t.x - x, t.z - z) < 70) || bunkers().some((t) => Math.hypot(t.x - x, t.z - z) < 70) || bosses().some((t) => Math.hypot(t.x - x, t.z - z) < 160)) continue;
          if (works().some((t) => x > t.x0 - 60 && x < t.x0 + t.w + 60 && z > t.z0 - 60 && z < t.z0 + t.d + 60)) continue;
          if (list.some((t) => Math.hypot(t.x - x, t.z - z) < 140)) continue;
          best = { belt: b, i, key: `${b}:${i}`, x, z, y: h + 1, top: 0 };
        }
        if (!best) continue;
        best.top = towerPlan(best).top;
        list.push(best);
      }
    }
    masts = list;
    return masts;
  }

  // ---------------------------------------------------------------- заводы машин
  // Где стоят заводы машин: WORKS.per на пояс, поровну по кругу, на самом ровном из опробованных мест, не ближе
  // 90 м к ретрансляторам, 150 м ко двору директора и 70 м к бункерам. [{ belt, i, key, x0, z0 — угол с меньшими
  // x и z, w, d — размеры по x и z, y — пол, ex — клетка ворот (ворота — в стене z0) }]. Зависит только от зерна.
  const WP = WORKS.cell, WGW = WORKS.grid[0], WGD = WORKS.grid[1], WW = WGW * WP, WD = WGD * WP;
  let wsites = null;
  function works() {
    if (wsites) return wsites;
    origin();
    const list = [];
    for (let b = 1; b < BELT_R.length; b++) {
      const per = WORKS.per[b] || 0, r0 = BELT_R[b], wid = (BELT_R[b + 1] ?? r0 + 500) - r0;
      const a0 = hash2(seed, b, 0, 91) * Math.PI * 2;
      for (let i = 0; i < per; i++) {
        let best = null;
        for (let k = 0; k < 40 && !(best && best.bad <= 3); k++) {
          const r = r0 + wid * (0.32 + 0.36 * hash2(seed, b * 8 + i, k, 92));
          const a = a0 + ((i + 0.5 + (hash2(seed, b * 8 + i, k, 93) - 0.5) * Math.min(0.9, 0.15 + k * 0.03)) / per) * Math.PI * 2;
          const x0 = Math.round(center.x + Math.cos(a) * r - WW / 2), z0 = Math.round(center.z + Math.sin(a) * r - WD / 2);
          let lo = 1e9, hi = -1e9, bad = 0;
          for (let j = 0; j <= 4; j++) {
            for (let q = 0; q <= 4; q++) {
              const c = column(Math.round(x0 + (WW * q) / 4), Math.round(z0 + (WD * j) / 4)), h = c.h;
              if (h < SEA + 1 || c.river > 0.05) bad += 6;
              lo = Math.min(lo, h); hi = Math.max(hi, h);
            }
          }
          bad += hi - lo;
          const mx = x0 + WW / 2, mz = z0 + WD / 2;
          if (relays().some((t) => Math.hypot(t.x - mx, t.z - mz) < 90) || bosses().some((t) => Math.hypot(t.x - mx, t.z - mz) < 150) || bunkers().some((t) => Math.hypot(t.x - mx, t.z - mz) < 70)) bad += 200;
          if (!best || bad < best.bad) best = { belt: b, i, key: `${b}:${i}`, x0, z0, w: WW, d: WD, y: 0, ex: Math.floor(hash2(seed, b * 8 + i, k, 94) * WGW), bad };
        }
        // пол — вровень с землёй перед воротами
        best.y = Math.max(column(best.x0 + best.ex * WP + 4, best.z0 - 2).h, SEA) + 1;
        list.push(best);
      }
    }
    wsites = list;
    return wsites;
  }

  // План завода: лабиринт комнат и всё, что в них стоит. Считается один раз на завод, только из зерна.
  //   E, S — стена к востоку и к югу от клетки: 0 — глухая, 1 — её нет (комнаты слиты), 2..5 — дверь в две клетки
  //          шириной, начиная с этого места в клетке;
  //   deco — Map «lz * 256 + lx» → [[высота над полом, блок]]; lit — горит ли лампа клетки;
  //   posts — [{ x, y, z, kind: 'grunt' | 'big', yaw }] — посты охраны; cores — [[x, y, z]] — ядра зала;
  //   caches — [[x, y, z]]; hall — [x, z] — середина зала; rooms — сколько комнат.
  function worksPlan(s) {
    if (s.plan) return s.plan;
    const rnd = mulberry((hash2(seed, s.belt * 8 + s.i, 7, 95) * 4294967296) >>> 0);
    const N = WGW * WGD, at = (cx, cz) => cz * WGW + cx;
    const E = new Uint8Array(N), S = new Uint8Array(N), room = Array.from({ length: N }, (_, i) => i), lit = new Uint8Array(N);
    const deco = new Map(), posts = [], cores = [], caches = [];
    const put = (lx, lz, ly, id) => { const k = lz * 256 + lx; if (!deco.has(k)) deco.set(k, []); deco.get(k).push([ly, id]); };
    const free = (lx, lz) => !deco.has(lz * 256 + lx);
    const post = (lx, lz, kind) => { if (free(lx, lz)) posts.push({ x: s.x0 + lx, y: s.y, z: s.z0 + lz, kind, yaw: rnd() * 6.283 }); };
    // зал: 2 × 2 клетки у дальней стены
    const hx = 1 + Math.floor(rnd() * (WGW - 3)), hz = WGD - 2, HALL = at(hx, hz);
    for (const [cx, cz] of [[hx, hz], [hx + 1, hz], [hx, hz + 1], [hx + 1, hz + 1]]) room[at(cx, cz)] = HALL;
    E[at(hx, hz)] = E[at(hx, hz + 1)] = S[at(hx, hz)] = S[at(hx + 1, hz)] = 1;
    // большие комнаты: две клетки в ряд
    const big = [];
    for (let k = 0; k < 8 && big.length < 3; k++) {
      const cx = Math.floor(rnd() * (WGW - 1)), cz = 1 + Math.floor(rnd() * (WGD - 3)), a = at(cx, cz), b = at(cx + 1, cz);
      if (room[a] !== a || room[b] !== b || big.some((q) => q === a || q === b)) continue;
      room[b] = a; E[a] = 1; big.push(a, b);
    }
    // лабиринт: обход в глубину от клетки ворот; зал в него не входит — к нему ведёт одна дверь из самой дальней клетки
    const depth = new Int16Array(N).fill(-1), door = () => 2 + Math.floor(rnd() * 4);
    const DIR = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const link = (cx, cz, dx, dz, v) => { if (dx > 0) E[at(cx, cz)] = v; else if (dx < 0) E[at(cx - 1, cz)] = v; else if (dz > 0) S[at(cx, cz)] = v; else S[at(cx, cz - 1)] = v; };
    const stack = [[s.ex, 0]];
    depth[at(s.ex, 0)] = 0;
    while (stack.length) {
      const [cx, cz] = stack[stack.length - 1];
      const open = DIR.map((d, i) => i).sort(() => rnd() - 0.5).map((i) => DIR[i]).find(([dx, dz]) => {
        const nx = cx + dx, nz = cz + dz;
        return nx >= 0 && nx < WGW && nz >= 0 && nz < WGD && depth[at(nx, nz)] < 0 && room[at(nx, nz)] !== HALL;
      });
      if (!open) { stack.pop(); continue; }
      const nx = cx + open[0], nz = cz + open[1];
      if (room[at(nx, nz)] !== room[at(cx, cz)]) link(cx, cz, open[0], open[1], door());
      depth[at(nx, nz)] = depth[at(cx, cz)] + 1;
      stack.push([nx, nz]);
    }
    let far = null;
    for (const [cx, cz] of [[hx, hz], [hx + 1, hz], [hx, hz + 1], [hx + 1, hz + 1]]) {
      for (const [dx, dz] of DIR) {
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nx >= WGW || nz < 0 || nz >= WGD || room[at(nx, nz)] === HALL) continue;
        if (!far || depth[at(nx, nz)] > far.d) far = { cx, cz, dx, dz, d: depth[at(nx, nz)] };
      }
    }
    link(far.cx, far.cz, far.dx, far.dz, door());
    // пара лишних дверей: в лабиринте есть петли
    for (let k = 0; k < 3; k++) {
      const cx = Math.floor(rnd() * (WGW - 1)), cz = Math.floor(rnd() * (WGD - 1)), east = rnd() < 0.5, a = at(cx, cz), b = east ? at(cx + 1, cz) : at(cx, cz + 1);
      if (room[a] === HALL || room[b] === HALL || (east ? E[a] : S[a])) continue;
      if (east) E[a] = door(); else S[a] = door();
    }
    // сколько выходов у клетки: тупики — кладовые
    const exits = (cx, cz) => (cx < WGW - 1 && E[at(cx, cz)] ? 1 : 0) + (cx > 0 && E[at(cx - 1, cz)] ? 1 : 0) + (cz < WGD - 1 && S[at(cx, cz)] ? 1 : 0) + (cz > 0 && S[at(cx, cz - 1)] ? 1 : 0);
    const hull = (lx, lz) => { put(lx, lz, 0, B.WORKS_HULL); put(lx, lz, 1, B.WORKS_HULL); if (rnd() < 0.5) put(lx, lz, 2, B.WORKS_GEAR); };
    let rooms = 1;
    for (let cz = 0; cz < WGD; cz++) {
      for (let cx = 0; cx < WGW; cx++) {
        const c = at(cx, cz), X = cx * WP, Z = cz * WP;
        if (room[c] === HALL) { lit[c] = 1; continue; }
        lit[c] = rnd() > 0.12 ? 1 : 0;
        if (room[c] === c) rooms++;
        if (cx === s.ex && cz === 0) { lit[c] = 1; continue; }              // у ворот пусто: есть где оглядеться
        if (big.includes(c)) {
          // большая комната: недособранные машины по углам, крупная машина посередине (ставится из левой клетки)
          hull(X + (room[c] === c ? 2 : 6), Z + 2); hull(X + (room[c] === c ? 2 : 6), Z + 6);
          if (room[c] === c) { post(X + WP, Z + 4, 'big'); post(X + 4, Z + 2, 'grunt'); } else post(X + 4, Z + 6, 'grunt');
          continue;
        }
        const r = rnd(), dead = exits(cx, cz) === 1;
        if (dead && r < 0.7) {
          // кладовая: тайники в углах, ящики-ленты рядом
          put(X + 1, Z + 1, 0, B.CACHE); caches.push([s.x0 + X + 1, s.y, s.z0 + Z + 1]);
          if (rnd() < 0.5) { put(X + 7, Z + 7, 0, B.CACHE); caches.push([s.x0 + X + 7, s.y, s.z0 + Z + 7]); }
          put(X + 7, Z + 1, 0, B.WORKS_BELT); put(X + 7, Z + 1, 1, B.WORKS_BELT); put(X + 1, Z + 7, 0, B.WORKS_BELT);
          post(X + 4, Z + 4, 'grunt'); post(X + 3, Z + 6, 'grunt');
        } else if (r < 0.3) {
          // линия: лента через комнату, станки по концам, заготовка на ленте
          const along = rnd() < 0.5;
          for (let q = 2; q <= 6; q++) put(along ? X + q : X + 4, along ? Z + 4 : Z + q, 0, B.WORKS_BELT);
          for (const q of [2, 6]) { put(along ? X + q : X + 4, along ? Z + 4 : Z + q, 1, B.WORKS_GEAR); put(along ? X + q : X + 4, along ? Z + 4 : Z + q, 2, B.WORKS_GEAR); }
          put(X + 4, Z + 4, 1, B.WORKS_HULL);
          post(X + 2, Z + 2, 'grunt'); if (rnd() < 0.6) post(X + 6, Z + 6, 'grunt');
        } else if (r < 0.5) {
          // недособранные машины
          for (const [qx, qz] of [[2, 2], [6, 2], [2, 6], [6, 6], [4, 4]]) if (rnd() < 0.5) hull(X + qx, Z + qz);
          post(X + 4, Z + 2, 'grunt'); if (rnd() < 0.5) post(X + 4, Z + 6, 'grunt');
        } else if (r < 0.68) {
          // перегородка поперёк комнаты: за ней не видно, кто стоит
          const along = rnd() < 0.5;
          for (let q = 2; q <= 5; q++) for (let ly = 0; ly < WORKS.high; ly++) put(along ? X + q : X + 4, along ? Z + 4 : Z + q, ly, B.WORKS_WALL);
          post(X + 2, Z + 2, 'grunt'); post(X + 6, Z + 6, 'grunt');
        } else {
          if (rnd() < 0.6) { put(X + 1, Z + 4, 0, B.WORKS_GEAR); put(X + 1, Z + 4, 1, B.WORKS_GEAR); }
          post(X + 4, Z + 4, 'grunt'); if (rnd() < 0.35) post(X + 6, Z + 2, 'grunt');
        }
      }
    }
    // зал: пять ядер на станинах — крестом, между ними ленты; охрана по краям, крупные — у боковых стен
    const HX = hx * WP + WP, HZ = hz * WP + WP;
    for (const [dx, dz] of [[0, 0], [-4, -4], [4, -4], [-4, 4], [4, 4]].slice(0, WORKS.cores)) {
      put(HX + dx, HZ + dz, 0, B.WORKS_GEAR); put(HX + dx, HZ + dz, 1, B.WORKS_CORE);
      cores.push([s.x0 + HX + dx, s.y + 1, s.z0 + HZ + dz]);
    }
    for (const dz of [-4, 4]) for (let dx = -3; dx <= 3; dx++) put(HX + dx, HZ + dz, 0, B.WORKS_BELT);
    for (const dx of [-7, 7]) for (const dz of [-2, 2]) hull(HX + dx, HZ + dz);
    post(HX - 6, HZ, 'big'); post(HX + 6, HZ, s.belt > 1 ? 'big' : 'grunt');
    for (const [dx, dz] of [[0, -6], [0, 6], [-6, -6], [6, 6], [2, 2]]) post(HX + dx, HZ + dz, 'grunt');
    s.plan = { E, S, deco, lit, posts, cores, caches, hall: [s.x0 + HX, s.z0 + HZ], rooms, gate: [s.x0 + s.ex * WP + 4, s.z0] };
    return s.plan;
  }

  // Блок завода в клетке (lx, lz) от его угла на высоте ly над полом (0..WORKS.high; последняя — крыша).
  function worksCell(s, pl, lx, lz, ly) {
    const cx = Math.floor(lx / WP), cz = Math.floor(lz / WP), mx = lx % WP, mz = lz % WP, at = (x, z) => z * WGW + x;
    if (lx === s.w || lz === s.d) return B.WORKS_WALL;
    if (ly === WORKS.high) return mx === 4 && mz === 4 && pl.lit[at(cx, cz)] ? B.WORKS_LAMP : B.WORKS_WALL;
    if (mx === 0 && mz === 0) {
      // столб на стыке четырёх клеток: его нет только внутри слитой комнаты 2 × 2
      if (!(cx > 0 && cz > 0 && pl.E[at(cx - 1, cz - 1)] === 1 && pl.E[at(cx - 1, cz)] === 1 && pl.S[at(cx - 1, cz - 1)] === 1 && pl.S[at(cx, cz - 1)] === 1)) return B.WORKS_WALL;
    } else if (mx === 0) {
      if (cx === 0) return B.WORKS_WALL;
      const v = pl.E[at(cx - 1, cz)];
      if (!v || (v > 1 && !(mz >= v && mz <= v + 1 && ly < 3))) return B.WORKS_WALL;
    } else if (mz === 0) {
      if (cz === 0) return cx === s.ex && mx >= 3 && mx <= 5 && ly < 4 ? B.AIR : B.WORKS_WALL;
      const v = pl.S[at(cx, cz - 1)];
      if (!v || (v > 1 && !(mx >= v && mx <= v + 1 && ly < 3))) return B.WORKS_WALL;
    }
    const d = pl.deco.get(lz * 256 + lx);
    if (d) for (const q of d) if (q[0] === ly) return q[1];
    return B.AIR;
  }

  // Где стоят ретрансляторы: по RELAY.per на пояс, рядом друг с другом вдоль пояса (RELAY.gap метров), на
  // ровной суше. [{ belt, i, x, z, y }], y — клетка над землёй. Зависит только от зерна мира.
  let sites = null;
  function relays() {
    if (sites) return sites;
    origin();
    const list = [];
    for (const b of [RELAY.belt]) {
      const r0 = BELT_R[b], wid = (BELT_R[b + 1] ?? r0 + 500) - r0;
      const a0 = hash2(seed, b, 0, 71) * Math.PI * 2;
      for (let i = 0; i < RELAY.per; i++) {
        let best = null;
        for (let k = 0; k < 48 && !best?.ok; k++) {
          // чем дальше попытка, тем шире разброс вокруг задуманного места
          const r = r0 + wid * (0.3 + 0.2 * ((i * 2) % 3) / 2) + (hash2(seed, b * 8 + i, k, 72) - 0.5) * Math.min(k * 3, wid * 0.3);
          const a = a0 + (i * RELAY.gap + (hash2(seed, b * 8 + i, k, 73) - 0.5) * Math.min(k * 4, 90)) / (r0 + wid * 0.4);
          const x = Math.round(center.x + Math.cos(a) * r), z = Math.round(center.z + Math.sin(a) * r);
          const c = column(x, z), h = c.h;
          let ok = h >= SEA + 1 && h <= SEA + 44 && c.river < 0.05;
          for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) if (ok && Math.abs(column(x + dx, z + dz).h - h) > 2) ok = false;
          if (!best || ok) best = { belt: b, i, x, z, y: Math.max(h, SEA) + 1, ok };
        }
        list.push(best);
      }
    }
    sites = list;
    return sites;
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

  // Пояс места (x, z): по расстоянию от точки высадки. Она же — место появления игрока.
  const origin = () => { if (!center) { finding = true; center = findSpawn(); finding = false; } return center; };
  function beltAt(x, z) {
    const c = origin();
    return beltOf(Math.hypot(x - c.x, z - c.z));
  }
  function centerDist(x, z) {
    const c = origin();
    return Math.hypot(x - c.x, z - c.z);
  }

  // Дворы директоров: по одному на пояс из BOSS.belts, на другой стороне пояса от ретрансляторов, на ровной
  // суше. [{ belt, x, z, y }], y — клетка над плитой.
  let yards = null;
  function bosses() {
    if (yards) return yards;
    origin();
    const list = [];
    for (const b of BOSS.belts) {
      const r0 = BELT_R[b], wid = (BELT_R[b + 1] ?? r0 + 500) - r0;
      const a0 = hash2(seed, b, 0, 71) * Math.PI * 2 + Math.PI;
      let best = null;
      for (let k = 0; k < 64 && !best?.ok; k++) {
        const r = r0 + wid * 0.55 + (hash2(seed, b, k, 74) - 0.5) * Math.min(k * 3, wid * 0.4);
        const a = a0 + ((hash2(seed, b, k, 75) - 0.5) * Math.min(k * 6, 240)) / r;
        const x = Math.round(center.x + Math.cos(a) * r), z = Math.round(center.z + Math.sin(a) * r);
        const c = column(x, z), h = c.h;
        let ok = h >= SEA + 1 && h <= SEA + 40 && c.river < 0.05;
        for (const [dx, dz] of [[7, 0], [-7, 0], [0, 7], [0, -7], [7, 7], [-7, -7], [7, -7], [-7, 7]]) if (ok && Math.abs(column(x + dx, z + dz).h - h) > 3) ok = false;
        if (!best || ok) best = { belt: b, x, z, y: Math.max(h, SEA) + 1, ok };
      }
      list.push(best);
    }
    yards = list;
    return yards;
  }

  // Бункеры: по BUNKER.sites — столько-то на пояс, поровну по кругу, на ровной суше, не ближе 50 м к ретрансляторам
  // и 120 м ко двору директора (он просыпается издалека). [{ belt, i, x, z, y, level }], y — клетка над землёй (пол
  // будки), level — уровень охраны. Зависит только от зерна мира. Пояс 1 считается теми же числами, что и раньше:
  // его бункеры в старых мирах стоят на прежних местах.
  let dens = null;
  function bunkers() {
    if (dens) return dens;
    origin();
    const list = [];
    for (const site of BUNKER.sites) {
      const b = site.belt, r0 = BELT_R[b], wid = (BELT_R[b + 1] ?? r0 + 500) - r0, salt = b === 1 ? 0 : 100 + b * 16;
      const a0 = hash2(seed, b, 0, 81) * Math.PI * 2, [f0, f1] = site.ring;
      for (let i = 0; i < site.per; i++) {
        let best = null;
        for (let k = 0; k < 64 && !best?.ok; k++) {
          const r = r0 + wid * (f0 + (f1 - f0) * hash2(seed, i + salt, k, 82)), a = a0 + ((i + (hash2(seed, i + salt, k, 83) - 0.5) * Math.min(0.9, 0.2 + k * 0.03)) / site.per) * Math.PI * 2;
          const x = Math.round(center.x + Math.cos(a) * r), z = Math.round(center.z + Math.sin(a) * r);
          const c = column(x, z), h = c.h;
          let ok = h >= SEA + 2 && h <= SEA + 40 && c.river < 0.05;
          for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3], [0, 6], [3, 6], [-3, 6]]) if (ok && Math.abs(column(x + dx, z + dz).h - h) > 2) ok = false;
          if (ok && (relays().some((t) => Math.hypot(t.x - x, t.z - z) < 50) || bosses().some((t) => Math.hypot(t.x - x, t.z - z) < 120))) ok = false;
          if (!best || ok) best = { belt: b, i, x, z, y: Math.max(h, SEA) + 1, level: site.level, ok };
        }
        list.push(best);
      }
    }
    dens = list;
    return dens;
  }

  return { seed, column, climate, tint, chunk, findSpawn: origin, beltAt, centerDist, marsh, frost, relays, bosses, bunkers, works, worksPlan, towers, towerPlan };
}
