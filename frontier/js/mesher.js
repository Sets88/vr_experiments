import { CS, H, B, BLOCKS, FULL, rockAt, turnBox, DIR_TURNS, STAIRS, doorId, OLD_MACHINES, TEX_OF, CROWN, CROWN_BIT, SEAM_OF } from './blocks.js';
import { hash3 } from './noise.js';

// Сборка меша секции (16×16×16 блоков) из блоков и света. Без three.js: на выходе плоские массивы,
// которые главный поток кладёт в BufferGeometry как есть.
//
// Вершина — 18 байт в четырёх атрибутах:
//   pos (Uint16 ×3)  — место в секции, 1/256 блока;
//   col (Uint8 ×4)   — цвет в sRGB: цвет блока × затенение грани × затенение в углах (ambient occlusion);
//   dat (Uint8 ×4)   — свет неба, свет факелов (0..255), вид поверхности (0 — обычная, 1 — руда, 2 — светится сама,
//                      3 — стекло), номер руды;
//   uv  (Uint8 ×4)   — угол грани (u, v) и случайное число грани: по ним шейдер рисует вкрапления руды.
// Текстур нет вовсе. Свет вершины — среднее по четырём блокам вокруг неё со стороны воздуха, поэтому
// освещение плавное, а в углах и щелях само собой темнее.
//
// Чтобы не ходить к соседним чанкам за каждым блоком, секция сначала копируется с каймой в один блок
// в массивы 18×18×18.

const P = 18, PP = P * P, PV = PP * P;
const OFF = [1, -1, PP, -PP, P, -P];                        // сосед по грани в массиве с каймой
export const SHADE = [0.8, 0.8, 1, 0.55, 0.9, 0.9];                // затенение граней: +x -x +y -y +z -z
const AOF = [0.5, 0.68, 0.84, 1];
// Углы грани против часовой стрелки, если смотреть снаружи; у боковых граней первые два — нижние.
const CORNERS = [
  [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
  [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
  [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
  [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
  [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
];
const UV = [[0, 0], [255, 0], [255, 255], [0, 255]];
// Рёбра граней кубов. Мешер помечает каждое из четырёх рёбер грани, а рисует их шейдер мира (world.js):
//   1 — внешнее ребро: по ту сторону нет куба ни вровень с гранью, ни перед ней. Вдоль него — скос (фаска):
//       полоса, освещённая как кромка, срезанная под 45°;
//   2 — внутренний угол: перед гранью по ту сторону ребра стоит куб. Вдоль него — мягкая тень;
//   3 — стык: поверхность идёт дальше, но там другая порода (SEAM_OF в blocks.js). Край грани редеет, и сквозь
//       него виден сосед. У грани один сосед под стык — старший по списку пород.
// Состояния лежат по два бита на ребро в свободном байте цвета вершины; номер грани (+1) — в старших битах
// «вида» (FACE_SHIFT): по нему шейдер ещё и освещает бока по солнцу. Сосед под стык — в байте руды (у руды
// стыков нет): место в таблице uSeam; в байте «зерна» — самая яркая составляющая своего цвета до затенения.
// Рёбра грани по порядку: u = 0, u = 1, v = 0, v = 1 (u, v — как в UV). BEVEL_DIR[d * 4 + e] — в какую сторону
// от грани d лежит ребро e (номер направления, как у OFF).
export const FACE_SHIFT = 4;
export const BEVEL_DIR = new Uint8Array(24);
for (let d = 0; d < 6; d++) {
  const c = CORNERS[d], dirOf = (v, sign) => { const a = v[0] ? 0 : v[1] ? 1 : 2; return a * 2 + (v[a] * sign > 0 ? 0 : 1); };
  const du = [c[1][0] - c[0][0], c[1][1] - c[0][1], c[1][2] - c[0][2]], dv = [c[3][0] - c[0][0], c[3][1] - c[0][1], c[3][2] - c[0][2]];
  BEVEL_DIR[d * 4] = dirOf(du, -1); BEVEL_DIR[d * 4 + 1] = dirOf(du, 1); BEVEL_DIR[d * 4 + 2] = dirOf(dv, -1); BEVEL_DIR[d * 4 + 3] = dirOf(dv, 1);
}
const FENCE_OFF = [1, -1, P, -P];                            // соседи забора: +x -x +z -z
const FENCE_ARM = [[0.62, 0.45, 1, 0.55], [0, 0.45, 0.38, 0.55], [0.45, 0.62, 0.55, 1], [0.45, 0, 0.55, 0.38]];
const STRIDE = [1, PP, P];                                   // шаг по x, y, z
// Для каждого угла каждой грани — смещения двух соседей по сторонам (третий, по диагонали, — их сумма).
const SIDE = CORNERS.map((face, d) => {
  const axis = d >> 1;
  return face.map((c) => {
    const o = [];
    for (let a = 0; a < 3; a++) if (a !== axis) o.push(c[a] ? STRIDE[a] : -STRIDE[a]);
    return o;
  });
});

const hex = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
// цвет блока по граням: верх, бок, низ
const COL = BLOCKS.map((b) => {
  const c = Array.isArray(b.color) ? b.color : [b.color, b.color, b.color];
  return c.map(hex);
});
const FACE_COL = [1, 1, 0, 2, 1, 1];
const CUBE = 1, WATER = 2, CROSS = 3, MODEL = 4, GLASS = 5, FENCE = 6;
const SHAPE = new Uint8Array(256);
BLOCKS.forEach((b) => { SHAPE[b.id] = { cube: CUBE, water: WATER, cross: CROSS, model: MODEL, glass: GLASS, fence: FENCE }[b.shape] || 0; });

const SNOW = hex(0xf2f6fa), WATER_RGB = hex(0x2f6fb5), ACID_RGB = hex(0x8fb030), BLOOM = hex(0xe8ff70), STALK = [112, 128, 52];
const FLOWERS = [0xf2d24a, 0xe8504a, 0xf4f4ee, 0xa070e0, 0x5a8cf0, 0xf09a3a].map(hex);

// Блоки-модели: коробки [x0, y0, z0, x1, y1, z1, цвет, светится].
const WOOD = 0xb08650, WOOD_D = 0x7a5a36, STONE = 0x808286, STONE_D = 0x5c5e63, IRON = 0x4a4d55, FIRE = 0xff9a30;
const STEEL = 0x8497a6, BRICK = 0x9c4d38;
export const MODELS = {
  [B.TORCH]: [[0.44, 0, 0.44, 0.56, 0.56, 0.56, WOOD_D], [0.41, 0.56, 0.41, 0.59, 0.74, 0.59, 0xffc050, 1]],
  [B.LANTERN]: [
    [0.3, 0, 0.3, 0.7, 0.08, 0.7, IRON], [0.36, 0.08, 0.36, 0.64, 0.46, 0.64, 0xffe9a0, 1],
    [0.3, 0.46, 0.3, 0.7, 0.54, 0.7, IRON], [0.45, 0.54, 0.45, 0.55, 0.66, 0.55, IRON],
  ],
  [B.SAPLING]: [[0.46, 0, 0.46, 0.54, 0.42, 0.54, 0x6b4a2c], [0.32, 0.36, 0.32, 0.68, 0.66, 0.68, 0x4f9a3c], [0.4, 0.66, 0.4, 0.6, 0.82, 0.6, 0x5faa3c]],
  [B.MUSHROOM]: [[0.45, 0, 0.45, 0.55, 0.2, 0.55, 0xd8d2c0], [0.33, 0.2, 0.33, 0.67, 0.34, 0.67, 0x7de8d0, 1]],
  [B.WORKBENCH]: [
    [0, 0.72, 0, 1, 0.94, 1, WOOD], [0.06, 0, 0.06, 0.22, 0.72, 0.22, WOOD_D], [0.78, 0, 0.06, 0.94, 0.72, 0.22, WOOD_D],
    [0.06, 0, 0.78, 0.22, 0.72, 0.94, WOOD_D], [0.78, 0, 0.78, 0.94, 0.72, 0.94, WOOD_D],
    [0.12, 0.94, 0.55, 0.5, 1, 0.68, STONE], [0.6, 0.94, 0.2, 0.7, 1, 0.75, IRON],
  ],
  [B.FURNACE]: [
    [0.03, 0, 0.03, 0.97, 0.86, 0.97, STONE], [0.3, 0.86, 0.3, 0.7, 1, 0.7, STONE_D],
    [0.28, 0.14, 0, 0.72, 0.5, 0.05, FIRE, 1], [0.28, 0.14, 0.95, 0.72, 0.5, 1, FIRE, 1],
    [0, 0.14, 0.28, 0.05, 0.5, 0.72, FIRE, 1], [0.95, 0.14, 0.28, 1, 0.5, 0.72, FIRE, 1],
  ],
  [B.ANVIL]: [
    [0.18, 0, 0.22, 0.82, 0.18, 0.78, IRON], [0.34, 0.18, 0.34, 0.66, 0.52, 0.66, 0x3c3f46],
    [0.08, 0.52, 0.26, 0.92, 0.78, 0.74, IRON], [0, 0.6, 0.38, 0.08, 0.74, 0.62, 0x5a5e68],
  ],
  [B.KILN]: [
    [0.04, 0, 0.04, 0.96, 0.62, 0.96, BRICK], [0.16, 0.62, 0.16, 0.84, 0.86, 0.84, 0x8c4432],
    [0.36, 0.86, 0.36, 0.64, 1, 0.64, 0x5c2e22], [0.3, 0.1, 0, 0.7, 0.42, 0.06, 0xffb040, 1],
    [0.3, 0.1, 0.94, 0.7, 0.42, 1, 0xffb040, 1],
  ],
  [B.GUNBENCH]: [
    [0, 0.7, 0, 1, 0.9, 1, STEEL], [0.05, 0, 0.05, 0.2, 0.7, 0.2, 0x4a5560], [0.8, 0, 0.05, 0.95, 0.7, 0.2, 0x4a5560],
    [0.05, 0, 0.8, 0.2, 0.7, 0.95, 0x4a5560], [0.8, 0, 0.8, 0.95, 0.7, 0.95, 0x4a5560],
    [0.08, 0.9, 0.62, 0.34, 1.08, 0.9, 0x3a424a], [0.14, 1.0, 0.7, 0.28, 1.06, 0.82, 0x23272d],
    [0.5, 0.9, 0.3, 0.92, 0.96, 0.44, 0x2b2f38], [0.2, 0.25, 0.2, 0.8, 0.4, 0.8, 0x3a424a],
  ],
  [B.CRATE]: [
    [0.1, 0, 0.1, 0.9, 0.7, 0.9, 0x8a6236], [0.07, 0.24, 0.07, 0.93, 0.34, 0.93, 0xc9a23a],
    [0.07, 0.6, 0.07, 0.93, 0.72, 0.93, 0xc9a23a], [0.4, 0.3, 0.05, 0.6, 0.52, 0.95, 0xffe060, 1],
  ],
  // тайник бункера: стальной ящик с голубой светящейся полосой
  [B.CACHE]: [
    [0.08, 0, 0.14, 0.92, 0.6, 0.86, 0x4a5560], [0.05, 0.6, 0.11, 0.95, 0.7, 0.89, 0x2f363e],
    [0.05, 0.26, 0.11, 0.95, 0.36, 0.89, 0x8fe8ff, 1], [0.4, 0.7, 0.4, 0.6, 0.76, 0.6, 0x9aa2ac],
  ],
  // мина: низкая тёмная плита с нажимной крышкой
  [B.MINE]: [[0.3, 0, 0.3, 0.7, 0.06, 0.7, 0x34373c], [0.4, 0.06, 0.4, 0.6, 0.1, 0.6, 0x26282c]],
  // маяк возрождения: стальное основание, стойка и светящееся голубое кольцо с ядром
  [B.BEACON]: [
    [0.12, 0, 0.12, 0.88, 0.14, 0.88, 0x3a424a], [0.26, 0.14, 0.26, 0.74, 0.24, 0.74, 0x2f363e], [0.42, 0.24, 0.42, 0.58, 0.78, 0.58, 0x9aa2ac],
    [0.3, 0.44, 0.3, 0.7, 0.52, 0.7, 0x40d8ff, 1], [0.36, 0.78, 0.36, 0.64, 0.98, 0.64, 0x8fe8ff, 1],
  ],
  // терминал с чертежом: тумба, наклонный светящийся экран
  [B.TERMINAL]: [
    [0.2, 0, 0.2, 0.8, 0.1, 0.8, 0x23272d], [0.34, 0.1, 0.34, 0.66, 0.8, 0.66, 0x3a424a],
    [0.14, 0.8, 0.2, 0.86, 0.9, 0.8, 0x2f363e], [0.18, 0.9, 0.24, 0.82, 1.26, 0.34, 0x23272d],
    [0.22, 0.94, 0.33, 0.78, 1.22, 0.36, 0x35c8f5, 1], [0.24, 0.9, 0.5, 0.76, 0.93, 0.74, 0x8fe8ff, 1],
  ],
};
// ---- дом
const PLANK = 0xa67c49, PLANK_D = 0x86602f, CLAY = 0xb5613f;
MODELS[B.TABLE] = [
  [0, 0.8, 0, 1, 0.94, 1, WOOD], [0.08, 0, 0.08, 0.2, 0.8, 0.2, WOOD_D], [0.8, 0, 0.08, 0.92, 0.8, 0.2, WOOD_D],
  [0.08, 0, 0.8, 0.2, 0.8, 0.92, WOOD_D], [0.8, 0, 0.8, 0.92, 0.8, 0.92, WOOD_D],
];
MODELS[B.STOOL] = [
  [0.22, 0.4, 0.22, 0.78, 0.5, 0.78, WOOD], [0.25, 0, 0.25, 0.34, 0.4, 0.34, WOOD_D], [0.66, 0, 0.25, 0.75, 0.4, 0.34, WOOD_D],
  [0.25, 0, 0.66, 0.34, 0.4, 0.75, WOOD_D], [0.66, 0, 0.66, 0.75, 0.4, 0.75, WOOD_D],
];
// ступеньки: те же две коробки, что и для тела; нижняя — цветом бока, верхняя — цветом верха
for (const [mat] of STAIRS) {
  const c = BLOCKS[B[mat]].color, top = Array.isArray(c) ? c[0] : c, side = Array.isArray(c) ? c[1] : c;
  for (let d = 0; d < 4; d++) {
    MODELS[B[`STAIRS_${mat}_${d}`]] = [[0, 0, 0, 1, 0.5, 1, side], [0.5, 0.5, 0, 1, 1, 1, top]].map((b) => turnBox(b, DIR_TURNS[d]));
  }
}
// лестница у стены +x: две стойки и четыре перекладины через 25 см
const LADDER = [[0.88, 0, 0.14, 0.96, 1, 0.22, PLANK_D], [0.88, 0, 0.78, 0.96, 1, 0.86, PLANK_D]];
for (let i = 0; i < 4; i++) LADDER.push([0.895, 0.095 + i * 0.25, 0.14, 0.945, 0.155 + i * 0.25, 0.86, PLANK]);
for (let d = 0; d < 4; d++) MODELS[B['LADDER_' + d]] = LADDER.map((b) => turnBox(b, DIR_TURNS[d]));
// дверь, сквозь которую идут вдоль x: полотно посреди клетки; в верхней половине окошко с переплётом.
// Открытая — то же полотно, повёрнутое на петлях к краю клетки.
const DOOR = [
  [[0.44, 0, 0, 0.56, 1, 1, PLANK], [0.4, 0.86, 0.8, 0.6, 0.94, 0.88, IRON], [0.42, 0.08, 0.1, 0.58, 0.78, 0.9, PLANK_D]],
  [[0.44, 0, 0, 0.56, 1, 0.2, PLANK], [0.44, 0, 0.8, 0.56, 1, 1, PLANK], [0.44, 0, 0.2, 0.56, 0.22, 0.8, PLANK],
    [0.44, 0.78, 0.2, 0.56, 1, 0.8, PLANK], [0.47, 0.22, 0.47, 0.53, 0.78, 0.53, PLANK_D], [0.47, 0.47, 0.2, 0.53, 0.53, 0.8, PLANK_D]],
];
const swing = (b) => [b[2], b[1], Math.max(0, b[0] - 0.44), b[5], b[4], b[3] - 0.44, b[6]];
const swap = (b) => [b[2], b[1], b[0], b[5], b[4], b[3], b[6]];
for (let ax = 0; ax < 2; ax++) {
  for (let open = 0; open < 2; open++) {
    for (let top = 0; top < 2; top++) {
      let m = DOOR[top];
      if (open) m = m.map(swing);
      if (ax) m = m.map(swap);
      MODELS[doorId(ax, open, top)] = m;
    }
  }
}
MODELS[B.CHEST] = [
  [0.06, 0, 0.06, 0.94, 0.56, 0.94, PLANK], [0.04, 0.56, 0.04, 0.96, 0.84, 0.96, WOOD], [0.03, 0.5, 0.03, 0.97, 0.6, 0.97, IRON],
  [0.03, 0, 0.03, 0.15, 0.5, 0.15, PLANK_D], [0.85, 0, 0.03, 0.97, 0.5, 0.15, PLANK_D], [0.03, 0, 0.85, 0.15, 0.5, 0.97, PLANK_D], [0.85, 0, 0.85, 0.97, 0.5, 0.97, PLANK_D],
  [0.43, 0.4, 0.01, 0.57, 0.64, 0.06, 0xd0a040], [0.43, 0.4, 0.94, 0.57, 0.64, 0.99, 0xd0a040],
  [0.01, 0.4, 0.43, 0.06, 0.64, 0.57, 0xd0a040], [0.94, 0.4, 0.43, 0.99, 0.64, 0.57, 0xd0a040],
];
// каменный сундук: та же форма, что у деревянного, — каменные стенки, тёмная крышка, медные застёжки
MODELS[B.CHEST_STONE] = [
  [0.06, 0, 0.06, 0.94, 0.56, 0.94, STONE], [0.04, 0.56, 0.04, 0.96, 0.84, 0.96, STONE_D], [0.03, 0.5, 0.03, 0.97, 0.6, 0.97, IRON],
  [0.03, 0, 0.03, 0.15, 0.5, 0.15, STONE_D], [0.85, 0, 0.03, 0.97, 0.5, 0.15, STONE_D], [0.03, 0, 0.85, 0.15, 0.5, 0.97, STONE_D], [0.85, 0, 0.85, 0.97, 0.5, 0.97, STONE_D],
  [0.43, 0.4, 0.01, 0.57, 0.64, 0.06, 0xb5683a], [0.43, 0.4, 0.94, 0.57, 0.64, 0.99, 0xb5683a],
  [0.01, 0.4, 0.43, 0.06, 0.64, 0.57, 0xb5683a], [0.94, 0.4, 0.43, 0.99, 0.64, 0.57, 0xb5683a],
];
// сундук с разделами: железный ящик без крышки, крест перегородок и четыре цветных отсека
MODELS[B.CHEST_SEC] = [
  [0.05, 0, 0.05, 0.95, 0.66, 0.95, 0x5a7088], [0.03, 0, 0.03, 0.97, 0.1, 0.97, IRON], [0.03, 0.6, 0.03, 0.97, 0.74, 0.97, IRON],
  [0.46, 0.66, 0.05, 0.54, 0.86, 0.95, IRON], [0.05, 0.66, 0.46, 0.95, 0.86, 0.54, IRON],
  [0.1, 0.66, 0.1, 0.44, 0.8, 0.44, 0xd0a030], [0.56, 0.66, 0.1, 0.9, 0.8, 0.44, 0xb5683a], [0.1, 0.66, 0.56, 0.44, 0.8, 0.9, 0x4f8a5a], [0.56, 0.66, 0.56, 0.9, 0.8, 0.9, 0x8fb8d8],
];
// ---- машины завода: модель смотрит выходом в +x и поворачивается под каждое положение блока
{
  const DARK = 0x23272d, RUBBER = 0x2a2c30, RAIL = 0x6a727c, BRASS = 0xc9a23a, COPPER = 0xb5683a, HAZ = 0xd0a030;
  // корпус станка: ящик цвета c с приёмной воронкой сверху и выходным окном в +x
  const body = (c, top = DARK) => [[0.04, 0, 0.04, 0.96, 0.84, 0.96, c], [0.02, 0, 0.02, 0.98, 0.1, 0.98, DARK], [0.22, 0.84, 0.22, 0.78, 0.98, 0.78, top],
    [0.3, 0.9, 0.3, 0.7, 1.0, 0.7, 0x111316], [0.96, 0.16, 0.3, 1.0, 0.46, 0.7, 0x111316], [0.9, 0.5, 0.42, 0.97, 0.56, 0.58, HAZ]];
  const M = {
    belt: [[0, 0, 0.06, 1, 0.14, 0.94, DARK], [0, 0.14, 0.1, 1, 0.19, 0.9, RUBBER], [0, 0.14, 0.03, 1, 0.26, 0.1, RAIL], [0, 0.14, 0.9, 1, 0.26, 0.97, RAIL],
      [0.7, 0.19, 0.44, 0.82, 0.2, 0.56, HAZ], [0.52, 0.19, 0.34, 0.64, 0.2, 0.66, HAZ], [0.14, 0.19, 0.34, 0.26, 0.2, 0.66, 0x4a4d55]],
    loader: [[0.14, 0, 0.2, 0.86, 0.3, 0.8, DARK], [0.38, 0.3, 0.38, 0.62, 0.44, 0.62, RAIL], [0, 0.36, 0.42, 1, 0.46, 0.58, HAZ],
      [0.88, 0.22, 0.34, 1, 0.5, 0.66, HAZ], [0, 0.26, 0.36, 0.1, 0.5, 0.64, 0x8a6a20]],
    boiler: [[0.04, 0, 0.04, 0.96, 0.12, 0.96, DARK], [0.12, 0.12, 0.12, 0.88, 0.9, 0.88, COPPER], [0.1, 0.34, 0.1, 0.9, 0.4, 0.9, BRASS], [0.1, 0.7, 0.1, 0.9, 0.76, 0.9, BRASS],
      [0.4, 0.9, 0.4, 0.6, 1.18, 0.6, DARK], [0.32, 0.14, 0.09, 0.68, 0.3, 0.12, 0xff9a30, 1], [0.32, 0.14, 0.88, 0.68, 0.3, 0.91, 0xff9a30, 1],
      [0.09, 0.14, 0.32, 0.12, 0.3, 0.68, 0xff9a30, 1], [0.88, 0.14, 0.32, 0.91, 0.3, 0.68, 0xff9a30, 1]],
    drill: [[0.06, 0, 0.06, 0.2, 0.62, 0.2, RAIL], [0.8, 0, 0.06, 0.94, 0.62, 0.2, RAIL], [0.06, 0, 0.8, 0.2, 0.62, 0.94, RAIL], [0.8, 0, 0.8, 0.94, 0.62, 0.94, RAIL],
      [0.1, 0.56, 0.1, 0.9, 0.96, 0.9, 0x5c6670], [0.4, 0, 0.4, 0.6, 0.56, 0.6, 0x9aa2ac], [0.34, 0, 0.34, 0.66, 0.1, 0.66, 0x3c444c],
      [0.9, 0.6, 0.32, 1, 0.84, 0.68, 0x111316], [0.3, 0.96, 0.3, 0.7, 1.04, 0.7, HAZ]],
    smelter: [...body(0x9c4d38, 0x5c2e22), [0.3, 0.14, 0.01, 0.7, 0.4, 0.04, 0xffb040, 1], [0.3, 0.14, 0.96, 0.7, 0.4, 0.99, 0xffb040, 1]],
    splitter: [[0.02, 0, 0.02, 0.98, 0.16, 0.98, DARK], [0.1, 0.16, 0.1, 0.9, 0.3, 0.9, 0x4a6a8a], [0.36, 0.3, 0.36, 0.64, 0.4, 0.64, RAIL],
      [0.86, 0.16, 0.38, 1, 0.34, 0.62, HAZ], [0.38, 0.16, 0, 0.62, 0.34, 0.14, HAZ], [0.38, 0.16, 0.86, 0.62, 0.34, 1, HAZ], [0, 0.16, 0.4, 0.12, 0.3, 0.6, 0x23272d]],
    // вертикальная труба: толстая, одинаковая со всех сторон — ни входа, ни выхода; четыре стойки, обручи
    // снизу, сверху и посередине, между ними видно, что по ней едет
    lift: [[0.08, 0, 0.08, 0.24, 1, 0.24, RAIL], [0.76, 0, 0.08, 0.92, 1, 0.24, RAIL], [0.08, 0, 0.76, 0.24, 1, 0.92, RAIL], [0.76, 0, 0.76, 0.92, 1, 0.92, RAIL],
      [0.04, 0, 0.04, 0.96, 0.1, 0.12, DARK], [0.04, 0, 0.88, 0.96, 0.1, 0.96, DARK], [0.04, 0, 0.12, 0.12, 0.1, 0.88, DARK], [0.88, 0, 0.12, 0.96, 0.1, 0.88, DARK],
      [0.04, 0.9, 0.04, 0.96, 1, 0.12, DARK], [0.04, 0.9, 0.88, 0.96, 1, 0.96, DARK], [0.04, 0.9, 0.12, 0.12, 1, 0.88, DARK], [0.88, 0.9, 0.12, 0.96, 1, 0.88, DARK],
      [0.06, 0.46, 0.06, 0.94, 0.54, 0.1, HAZ], [0.06, 0.46, 0.9, 0.94, 0.54, 0.94, HAZ], [0.06, 0.46, 0.1, 0.1, 0.54, 0.9, HAZ], [0.9, 0.46, 0.1, 0.94, 0.54, 0.9, HAZ]],
    // опора ЛЭП: столб с перекладиной и двумя изоляторами
    pylon: [[0.3, 0, 0.3, 0.7, 0.12, 0.7, DARK], [0.44, 0.12, 0.44, 0.56, 1.7, 0.56, 0x7a5a3a], [0.08, 1.46, 0.45, 0.92, 1.54, 0.55, 0x7a5a3a],
      [0.1, 1.54, 0.45, 0.2, 1.68, 0.55, 0x9fd8ff], [0.8, 1.54, 0.45, 0.9, 1.68, 0.55, 0x9fd8ff], [0.4, 1.7, 0.4, 0.6, 1.76, 0.6, COPPER]],
    maker: [...body(0x5a7088, 0x2c3440), [0.04, 0.6, 0.04, 0.96, 0.68, 0.96, BRASS], [0.4, 0.98, 0.4, 0.6, 1.16, 0.6, RAIL], [0.3, 1.12, 0.3, 0.7, 1.2, 0.7, DARK],
      [0.0, 0.3, 0.42, 0.04, 0.5, 0.58, RAIL], [0.42, 0.3, 0.0, 0.58, 0.5, 0.04, RAIL]],
    recycler: [...body(0x5c6f5a), [0.04, 0.6, 0.04, 0.96, 0.68, 0.96, HAZ], [0.3, 0.14, 0.01, 0.7, 0.34, 0.04, 0xff7030, 1]],
    // глубокий бур: вышка в полтора блока — тёмный корпус, четыре стойки сходятся к оголовку, толстая штанга
    deepdrill: [[0.04, 0, 0.04, 0.2, 0.7, 0.2, RAIL], [0.8, 0, 0.04, 0.96, 0.7, 0.2, RAIL], [0.04, 0, 0.8, 0.2, 0.7, 0.96, RAIL], [0.8, 0, 0.8, 0.96, 0.7, 0.96, RAIL],
      [0.06, 0.6, 0.06, 0.94, 0.98, 0.94, 0x46505c], [0.36, 0, 0.36, 0.64, 0.6, 0.64, 0x9aa2ac], [0.28, 0, 0.28, 0.72, 0.12, 0.72, 0x3c444c],
      [0.9, 0.64, 0.32, 1, 0.88, 0.68, 0x111316], [0.04, 0.74, 0.04, 0.96, 0.8, 0.96, HAZ],
      [0.2, 0.98, 0.2, 0.3, 1.5, 0.3, RAIL], [0.7, 0.98, 0.2, 0.8, 1.5, 0.3, RAIL], [0.2, 0.98, 0.7, 0.3, 1.5, 0.8, RAIL], [0.7, 0.98, 0.7, 0.8, 1.5, 0.8, RAIL],
      [0.18, 1.5, 0.18, 0.82, 1.6, 0.82, DARK], [0.42, 0.98, 0.42, 0.58, 1.5, 0.58, 0x9aa2ac]],
    // теплица: тёмный поддон с землёй, стеклянные стенки на стойках, лампа под крышей, внутри саженец
    farm: [[0.02, 0, 0.02, 0.98, 0.2, 0.98, DARK], [0.08, 0.2, 0.08, 0.92, 0.28, 0.92, 0x6b4a2e],
      [0.04, 0.2, 0.04, 0.12, 0.92, 0.12, RAIL], [0.88, 0.2, 0.04, 0.96, 0.92, 0.12, RAIL], [0.04, 0.2, 0.88, 0.12, 0.92, 0.96, RAIL], [0.88, 0.2, 0.88, 0.96, 0.92, 0.96, RAIL],
      [0.02, 0.92, 0.02, 0.98, 1.0, 0.98, 0x4f8a5a], [0.3, 0.86, 0.3, 0.7, 0.92, 0.7, 0xfff0b0, 1],
      [0.46, 0.28, 0.46, 0.54, 0.62, 0.54, 0x7a5a36], [0.32, 0.56, 0.32, 0.68, 0.8, 0.68, 0x4f9a48],
      [0.96, 0.24, 0.3, 1.0, 0.5, 0.7, 0x111316], [0.9, 0.54, 0.42, 0.97, 0.6, 0.58, HAZ]],
    // генератор: жёлтый кожух на раме, бак сбоку, выхлопная труба, светящаяся панель
    generator: [[0.02, 0, 0.02, 0.98, 0.12, 0.98, DARK], [0.1, 0.12, 0.14, 0.72, 0.78, 0.86, 0x8a7a3a], [0.08, 0.4, 0.12, 0.74, 0.46, 0.88, HAZ],
      [0.74, 0.12, 0.24, 0.94, 0.6, 0.76, 0x4a4d55], [0.78, 0.6, 0.4, 0.9, 0.68, 0.6, BRASS], [0.2, 0.78, 0.26, 0.34, 1.16, 0.4, DARK], [0.18, 1.1, 0.24, 0.36, 1.18, 0.42, RAIL],
      [0.4, 0.78, 0.3, 0.66, 0.86, 0.7, RAIL], [0.3, 0.5, 0.11, 0.56, 0.68, 0.14, 0x7fe6ff, 1], [0.3, 0.5, 0.86, 0.56, 0.68, 0.89, 0x7fe6ff, 1]],
    // турель: тумба и поворотный круг; голову со стволом рисует игра — она поворачивается к цели
    turret: [[0.08, 0, 0.08, 0.92, 0.14, 0.92, DARK], [0.22, 0.14, 0.22, 0.78, 0.62, 0.78, 0x4a5560], [0.18, 0.3, 0.18, 0.82, 0.36, 0.82, HAZ],
      [0.3, 0.62, 0.3, 0.7, 0.74, 0.7, RAIL], [0.0, 0.2, 0.36, 0.22, 0.48, 0.64, 0x23272d]],
    // воздушный купол: тумба с решётками, на ней светящийся излучатель под колпаком на четырёх стойках
    dome: [[0.04, 0, 0.04, 0.96, 0.14, 0.96, DARK], [0.14, 0.14, 0.14, 0.86, 0.6, 0.86, 0x58b8c8], [0.1, 0.3, 0.1, 0.9, 0.38, 0.9, HAZ],
      [0.26, 0.6, 0.26, 0.74, 0.7, 0.74, RAIL], [0.38, 0.7, 0.38, 0.62, 1.08, 0.62, 0x9ff4ff, 1],
      [0.28, 0.7, 0.28, 0.34, 1.12, 0.34, RAIL], [0.66, 0.7, 0.28, 0.72, 1.12, 0.34, RAIL], [0.28, 0.7, 0.66, 0.34, 1.12, 0.72, RAIL], [0.66, 0.7, 0.66, 0.72, 1.12, 0.72, RAIL],
      [0.24, 1.12, 0.24, 0.76, 1.2, 0.76, DARK], [0.42, 1.2, 0.42, 0.58, 1.28, 0.58, BRASS]],
  };
  for (const [kind, boxes] of Object.entries(M)) {
    for (let d = 0; d < 4; d++) MODELS[B[`M_${kind.toUpperCase()}_${d}`]] = boxes.map((b) => turnBox(b, DIR_TURNS[d]));
  }
  // блоки прежних видов машин выглядят как тот вид, которым они стали
  for (const [old, now] of Object.entries(OLD_MACHINES)) for (let d = 0; d < 4; d++) MODELS[B[`M_${old.toUpperCase()}_${d}`]] = MODELS[B[`M_${now.toUpperCase()}_${d}`]];
}
const FENCE_RGB = hex(WOOD), FENCE_D = hex(WOOD_D), GLASS_RGB = hex(0xcfeaf2);
for (const k of Object.keys(MODELS)) MODELS[k] = MODELS[k].map((b) => [...b.slice(0, 6), hex(b[6]), b[7] ? 2 : 0]);

class Buf {
  constructor() {
    this.cap = 4096;
    this.pos = new Uint16Array(this.cap * 3);
    this.col = new Uint8ClampedArray(this.cap * 4);   // цвет с затенением может выйти за 255 — обрезается, а не заворачивается
    this.dat = new Uint8Array(this.cap * 4);
    this.uv = new Uint8Array(this.cap * 4);
    this.idx = new Uint16Array(this.cap * 6);
    this.nv = 0; this.ni = 0; this.lit = false;
    this.bev = 0;      // рёбра грани следующих вершин: по два бита на ребро (см. BEVEL_DIR)
    this.mat = 0;      // фото-материал следующих вершин: слой (0 — нет) и ось грани в двух старших битах (см. world.js)
  }

  reset() { this.nv = 0; this.ni = 0; this.lit = false; this.mat = 0; this.bev = 0; }

  room(v, i) {
    if (this.nv + v > this.cap) {
      this.cap *= 2;
      for (const [k, n] of [['pos', 3], ['col', 4], ['dat', 4], ['uv', 4]]) {
        const a = new this[k].constructor(this.cap * n);
        a.set(this[k]);
        this[k] = a;
      }
    }
    if (this.ni + i > this.idx.length) {
      const a = new Uint16Array(this.idx.length * 2);
      a.set(this.idx);
      this.idx = a;
    }
  }

  // x, y, z — в блоках от угла секции
  vert(x, y, z, r, g, b, sky, blk, kind, pal, u, v, seed) {
    const n = this.nv, p = n * 3, c = n * 4;
    this.pos[p] = x < 0 ? 0 : x * 256; this.pos[p + 1] = y < 0 ? 0 : y * 256; this.pos[p + 2] = z < 0 ? 0 : z * 256;
    this.col[c] = r; this.col[c + 1] = g; this.col[c + 2] = b; this.col[c + 3] = this.bev;
    this.dat[c] = sky; this.dat[c + 1] = blk; this.dat[c + 2] = kind; this.dat[c + 3] = pal;
    this.uv[c] = u; this.uv[c + 1] = v; this.uv[c + 2] = seed; this.uv[c + 3] = this.mat;
    if (sky) this.lit = true;
    this.nv = n + 1;
    return n;
  }

  quad(a, flip) {
    const i = this.idx, n = this.ni;
    if (flip) { i[n] = a; i[n + 1] = a + 1; i[n + 2] = a + 3; i[n + 3] = a + 1; i[n + 4] = a + 2; i[n + 5] = a + 3; } else {
      i[n] = a; i[n + 1] = a + 1; i[n + 2] = a + 2; i[n + 3] = a; i[n + 4] = a + 2; i[n + 5] = a + 3;
    }
    this.ni = n + 6;
  }

  take() {
    if (!this.nv) return null;
    return {
      pos: this.pos.slice(0, this.nv * 3), col: this.col.slice(0, this.nv * 4), dat: this.dat.slice(0, this.nv * 4),
      uv: this.uv.slice(0, this.nv * 4), idx: this.idx.slice(0, this.ni),
    };
  }
}

export class Mesher {
  constructor(core) {
    this.core = core;
    this.seed = core.seed;
    this.pb = new Uint8Array(PV);
    this.pl = new Uint8Array(PV);
    this.o = new Buf();
    this.w = new Buf();
    this.cs = new Uint8Array(4); this.cl = new Uint8Array(4); this.ca = new Uint8Array(4);
    this._t = [0, 0, 0];
  }

  buffers(m, transfer) {
    for (const part of [m.opaque, m.water]) {
      if (part) transfer.push(part.pos.buffer, part.col.buffer, part.dat.buffer, part.uv.buffer, part.idx.buffer);
    }
  }

  // Цвета травы и листвы по колонкам чанка — считаются один раз.
  tints(c) {
    if (c.tint) return c.tint;
    const g = new Uint8Array(CS * CS * 3), l = new Uint8Array(CS * CS * 3), cold = new Uint8Array(CS * CS), acid = new Float32Array(CS * CS);
    const t = this._t, gen = this.core.gen;
    for (let z = 0; z < CS; z++) {
      for (let x = 0; x < CS; x++) {
        const i = (z * CS + x) * 3, wx = c.cx * CS + x, wz = c.cz * CS + z;
        const temp = gen.tint(wx, wz, false, t);
        g[i] = t[0]; g[i + 1] = t[1]; g[i + 2] = t[2];
        gen.tint(wx, wz, true, t);
        l[i] = t[0]; l[i + 1] = t[1]; l[i + 2] = t[2];
        cold[z * CS + x] = temp < -0.38 ? 1 : 0;
        acid[z * CS + x] = gen.marsh(wx, wz);       // в топях вода — кислота: она зеленеет
      }
    }
    return (c.tint = { g, l, cold, acid });
  }

  // Копия секции с каймой в один блок. false — секция пуста.
  pad(c, sy) {
    const y0 = sy * 16, slab = c.blocks.subarray(y0 << 8, (y0 + 16) << 8);
    let any = false;
    for (let i = 0; i < slab.length; i++) if (slab[i]) { any = true; break; }
    if (!any) return false;
    const { pb, pl } = this, core = this.core;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const n = dx || dz ? core.chunkAt(c.cx + dx, c.cz + dz) : c;
        const x0 = dx < 0 ? -1 : dx > 0 ? 16 : 0, x1 = dx < 0 ? 0 : dx > 0 ? 17 : 16;
        const z0 = dz < 0 ? -1 : dz > 0 ? 16 : 0, z1 = dz < 0 ? 0 : dz > 0 ? 17 : 16;
        for (let z = z0; z < z1; z++) {
          for (let x = x0; x < x1; x++) {
            const src = (x & 15) + ((z & 15) << 4);
            let dst = (z + 1) * P + x + 1;
            for (let y = y0 - 1; y <= y0 + 16; y++, dst += PP) {
              if (y < 0) { pb[dst] = B.BEDROCK; pl[dst] = 0; } else if (y >= H) { pb[dst] = 0; pl[dst] = 0xf0; } else if (n) {
                const i = src + (y << 8);
                pb[dst] = n.blocks[i]; pl[dst] = n.light[i];
              } else { pb[dst] = B.BEDROCK; pl[dst] = 0; }
            }
          }
        }
      }
    }
    return true;
  }

  // Меш секции sy чанка c: { cx, cz, sy, opaque, water, lit } или null, если рисовать нечего.
  section(c, sy) {
    if (!this.pad(c, sy)) return null;
    const { pb, pl, o, w, seed } = this;
    const tint = this.tints(c);
    o.reset(); w.reset();
    const ox = c.cx * CS, oz = c.cz * CS, oy = sy * 16;
    const cs = this.cs, cl = this.cl, ca = this.ca;

    for (let y = 0; y < 16; y++) {
      for (let z = 0; z < 16; z++) {
        for (let x = 0; x < 16; x++) {
          const p = ((y + 1) * P + z + 1) * P + x + 1, b = pb[p];
          if (!b) continue;
          const shape = SHAPE[b];
          if (shape === CUBE) {
            // сначала быстрый ответ: блок со всех сторон закрыт
            if (FULL[pb[p + 1]] && FULL[pb[p - 1]] && FULL[pb[p + PP]] && FULL[pb[p - PP]] && FULL[pb[p + P]] && FULL[pb[p - P]]) continue;
            const wy = oy + y, ti = (z * CS + x) * 3;
            const h = hash3(seed, ox + x, wy, oz + z);
            const info = BLOCKS[b], ore = info.ore;
            let jit = 0.94 + h * 0.12, kind = 0, pal = 0;
            let colors = COL[b];
            if (ore >= 0) { colors = COL[rockAt(wy)]; kind = 1; pal = ore; }
            const leaf = info.tint === 'leaves' || info.tint === 'needles';
            if (leaf) jit = 0.86 + h * 0.24;
            if (CROWN[b]) kind |= CROWN_BIT;      // листву и стволы прячет срез крон в виде сверху
            for (let d = 0; d < 6; d++) {
              const A = p + OFF[d];
              if (FULL[pb[A]]) continue;
              let r, g, bl;
              const base = colors[FACE_COL[d]];
              r = base[0]; g = base[1]; bl = base[2];
              let strip = false;
              if (info.tint) {
                if (info.tint === 'grass') {
                  if (d === 2) { r = tint.g[ti]; g = tint.g[ti + 1]; bl = tint.g[ti + 2]; } else if (d !== 3) strip = true;
                } else if (d === 2 && tint.cold[z * CS + x]) { r = SNOW[0]; g = SNOW[1]; bl = SNOW[2]; } else {
                  r = tint.l[ti]; g = tint.l[ti + 1]; bl = tint.l[ti + 2];
                  if (info.tint === 'needles') { r *= 0.62; g *= 0.78; bl *= 0.74; }
                }
              }
              const k = jit * SHADE[d], side = SIDE[d], corners = CORNERS[d];
              const la = pl[A];
              for (let q = 0; q < 4; q++) {
                const s1 = side[q][0], s2 = side[q][1];
                const f1 = FULL[pb[A + s1]], f2 = FULL[pb[A + s2]], f3 = FULL[pb[A + s1 + s2]];
                let sky = la >> 4, blk = la & 15, n = 1;
                if (!f1) { const l = pl[A + s1]; sky += l >> 4; blk += l & 15; n++; }
                if (!f2) { const l = pl[A + s2]; sky += l >> 4; blk += l & 15; n++; }
                if (!(f1 && f2) && !f3) { const l = pl[A + s1 + s2]; sky += l >> 4; blk += l & 15; n++; }
                cs[q] = (sky * 17) / n; cl[q] = (blk * 17) / n;
                ca[q] = f1 && f2 ? 0 : 3 - f1 - f2 - f3;
              }
              const fseed = (h * 255 + d * 37) & 255;
              o.room(8, 12);
              const tex = TEX_OF[b * 3 + FACE_COL[d]];
              o.mat = tex ? tex | (d >> 1) << 6 : 0;
              const flip = ca[0] + ca[2] + (cs[0] + cs[2] + cl[0] + cl[2]) / 64 < ca[1] + ca[3] + (cs[1] + cs[3] + cl[1] + cl[3]) / 64;
              // рёбра грани: внешнее, внутренний угол или стык с другой породой
              const own = strip || kind ? 0 : SEAM_OF[b];
              let edges = 0, seam = 0;
              for (let e = 0; e < 4; e++) {
                const S = OFF[BEVEL_DIR[d * 4 + e]], n1 = pb[p + S];
                if (SHAPE[pb[A + S]] === CUBE) edges |= 2 << e * 2;
                else if (SHAPE[n1] !== CUBE) edges |= 1 << e * 2;
                else if (own && SEAM_OF[n1] > own && (!seam || SEAM_OF[n1] < SEAM_OF[seam])) seam = n1;
              }
              if (seam) for (let e = 0; e < 4; e++) { const S = OFF[BEVEL_DIR[d * 4 + e]]; if (pb[p + S] === seam && SHAPE[pb[A + S]] !== CUBE) edges |= 3 << e * 2; }
              o.bev = edges;
              const fk = kind | (d + 1) << FACE_SHIFT;
              if (!strip) {
                const a = o.nv;
                const sp = seam ? (SEAM_OF[seam] - 1) * 3 + FACE_COL[d] + 1 : pal, ss = seam ? Math.max(1, Math.min(255, Math.round(Math.max(r, g, bl)))) : fseed;
                for (let q = 0; q < 4; q++) {
                  const cq = corners[q], f = k * AOF[ca[q]];
                  o.vert(x + cq[0], y + cq[1], z + cq[2], r * f, g * f, bl * f, cs[q], cl[q], fk, sp, UV[q][0], UV[q][1], ss);
                }
                o.quad(a, flip);
              } else {
                // бок дёрна: земля, а по верхней кромке — полоса травы; свет в месте стыка — между нижним и верхним
                const T = 0.78, gr = tint.g[ti] * 0.9, gg = tint.g[ti + 1] * 0.9, gb = tint.g[ti + 2] * 0.9;
                const c0 = corners[0], c1 = corners[1];
                const m0s = cs[0] + (cs[3] - cs[0]) * T, m1s = cs[1] + (cs[2] - cs[1]) * T;
                const m0l = cl[0] + (cl[3] - cl[0]) * T, m1l = cl[1] + (cl[2] - cl[1]) * T;
                const m0a = k * (AOF[ca[0]] + (AOF[ca[3]] - AOF[ca[0]]) * T), m1a = k * (AOF[ca[1]] + (AOF[ca[2]] - AOF[ca[1]]) * T);
                const f0 = k * AOF[ca[0]], f1 = k * AOF[ca[1]], f2 = k * AOF[ca[2]], f3 = k * AOF[ca[3]];
                let a = o.nv;
                const TV = T * 255;
                o.vert(x + c0[0], y, z + c0[2], r * f0, g * f0, bl * f0, cs[0], cl[0], fk, 0, 0, 0, 0);
                o.vert(x + c1[0], y, z + c1[2], r * f1, g * f1, bl * f1, cs[1], cl[1], fk, 0, 255, 0, 0);
                o.vert(x + c1[0], y + T, z + c1[2], r * m1a, g * m1a, bl * m1a, m1s, m1l, fk, 0, 255, TV, 0);
                o.vert(x + c0[0], y + T, z + c0[2], r * m0a, g * m0a, bl * m0a, m0s, m0l, fk, 0, 0, TV, 0);
                o.quad(a, false);
                a = o.nv;
                { const top = TEX_OF[b * 3]; o.mat = top ? top | (d >> 1) << 6 : 0; }      // полоса травы — материалом верха
                o.vert(x + c0[0], y + T, z + c0[2], gr * m0a, gg * m0a, gb * m0a, m0s, m0l, fk, 0, 0, TV, 0);
                o.vert(x + c1[0], y + T, z + c1[2], gr * m1a, gg * m1a, gb * m1a, m1s, m1l, fk, 0, 255, TV, 0);
                o.vert(x + c1[0], y + 1, z + c1[2], gr * f2, gg * f2, gb * f2, cs[2], cl[2], fk, 0, 255, 255, 0);
                o.vert(x + c0[0], y + 1, z + c0[2], gr * f3, gg * f3, gb * f3, cs[3], cl[3], fk, 0, 0, 255, 0);
                o.quad(a, false);
              }
              o.mat = 0; o.bev = 0;
            }
          } else if (shape === WATER) {
            const up = pb[p + PP], surf = up !== B.WATER && !FULL[up];
            const top = surf ? 0.875 : 1, ti = (z * CS + x) * 3;
            const ak = tint.acid[z * CS + x], w0 = WATER_RGB[0] + (ACID_RGB[0] - WATER_RGB[0]) * ak, w1 = WATER_RGB[1] + (ACID_RGB[1] - WATER_RGB[1]) * ak, w2 = WATER_RGB[2] + (ACID_RGB[2] - WATER_RGB[2]) * ak;
            const r = w0 * 0.7 + tint.g[ti] * 0.3 * 0.6, g = w1 * 0.7 + tint.g[ti + 1] * 0.3 * 0.6;
            const bl = w2 * 0.7 + tint.g[ti + 2] * 0.3 * 0.6;
            if (surf) {
              const l = pl[p + PP], sky = (l >> 4) * 17, blk = (l & 15) * 17;
              w.room(4, 6);
              const a = w.nv;
              for (let q = 0; q < 4; q++) {
                const cq = CORNERS[2][q];
                w.vert(x + cq[0], y + top, z + cq[2], r, g, bl, sky, blk, 0, 0, 0, 0, 0);
              }
              w.quad(a, false);
            }
            for (let d = 0; d < 6; d++) {
              if (d === 2 || d === 3) continue;
              const nb = pb[p + OFF[d]];
              if (nb === B.WATER || FULL[nb]) continue;
              const l = pl[p + OFF[d]], sky = (l >> 4) * 17, blk = (l & 15) * 17, k = SHADE[d];
              w.room(4, 6);
              const a = w.nv;
              for (let q = 0; q < 4; q++) {
                const cq = CORNERS[d][q];
                w.vert(x + cq[0], y + cq[1] * top, z + cq[2], r * k, g * k, bl * k, sky, blk, 0, 0, 0, 0, 0);
              }
              w.quad(a, false);
            }
          } else if (shape === CROSS) {
            this.plant(b, x, y, z, pl[p], hash3(seed, ox + x, oy + y, oz + z), tint.g, (z * CS + x) * 3);
          } else if (shape === MODEL) {
            const l = pl[p], sky = (l >> 4) * 17, blk = (l & 15) * 17;
            this.bm = TEX_OF[b * 3 + 1];
            for (const m of MODELS[b]) this.box(x + m[0], y + m[1], z + m[2], x + m[3], y + m[4], z + m[5], m[6], sky, blk, m[7]);
            this.bm = 0;
          } else if (shape === GLASS) {
            // стекло — грани куба в прозрачном меше; между двумя стёклами и у сплошной стены грани нет
            for (let d = 0; d < 6; d++) {
              const A = p + OFF[d], nb = pb[A];
              if (nb === b || FULL[nb]) continue;
              const l = pl[A], sky = (l >> 4) * 17, blk = (l & 15) * 17, k = SHADE[d];
              w.room(4, 6);
              const a = w.nv;
              for (let q = 0; q < 4; q++) {
                const cq = CORNERS[d][q];
                w.vert(x + cq[0], y + cq[1], z + cq[2], GLASS_RGB[0] * k, GLASS_RGB[1] * k, GLASS_RGB[2] * k, sky, blk, 3, 0, UV[q][0], UV[q][1], 0);
              }
              w.quad(a, false);
            }
          } else if (shape === FENCE) {
            // забор: столб и по две жерди к каждому соседу — забору или сплошному блоку
            const l = pl[p], sky = (l >> 4) * 17, blk = (l & 15) * 17;
            this.bm = TEX_OF[b * 3 + 1];
            this.box(x + 0.38, y, z + 0.38, x + 0.62, y + 1, z + 0.62, FENCE_RGB, sky, blk, 0);
            for (let d = 0; d < 4; d++) {
              const nb = pb[p + FENCE_OFF[d]];
              if (nb !== b && !FULL[nb]) continue;
              const f = FENCE_ARM[d];
              for (const h of [0.34, 0.72]) this.box(x + f[0], y + h, z + f[1], x + f[2], y + h + 0.14, z + f[3], FENCE_D, sky, blk, 0);
            }
            this.bm = 0;
          }
        }
      }
    }
    const opaque = o.take(), water = w.take();
    if (!opaque && !water) return null;
    return { cx: c.cx, cz: c.cz, sy, opaque, water, lit: o.lit || w.lit };
  }

  // Коробка без отсечения граней: модели станков, факел, головка цветка.
  box(x0, y0, z0, x1, y1, z1, rgb, sky, blk, kind) {
    const o = this.o;
    o.room(24, 36);
    for (let d = 0; d < 6; d++) {
      // у несветящихся частей в «виде» — номер грани: бока освещаются по солнцу, как у кубов
      const k = kind === 2 ? 1 : SHADE[d], a = o.nv, fk = kind === 2 ? kind : kind | (d + 1) << FACE_SHIFT;
      o.mat = this.bm && kind !== 2 ? this.bm | (d >> 1) << 6 : 0;      // светящиеся части модели — без материала
      for (let q = 0; q < 4; q++) {
        const c = CORNERS[d][q];
        o.vert(c[0] ? x1 : x0, c[1] ? y1 : y0, c[2] ? z1 : z0, rgb[0] * k, rgb[1] * k, rgb[2] * k, sky, blk, fk, 0, 0, 0, 0);
      }
      o.quad(a, false);
      o.mat = 0;
    }
  }

  // Травинка — треугольник остриём вверх, видимый с обеих сторон.
  blade(cx, y, cz, yaw, width, hgt, lean, r, g, b, sky, blk) {
    const o = this.o;
    o.room(3, 6);
    const dx = Math.cos(yaw) * width * 0.5, dz = Math.sin(yaw) * width * 0.5;
    const a = o.vert(cx - dx, y, cz - dz, r * 0.72, g * 0.72, b * 0.72, sky, blk, 0, 0, 0, 0, 0);
    o.vert(cx + dx, y, cz + dz, r * 0.72, g * 0.72, b * 0.72, sky, blk, 0, 0, 0, 0, 0);
    o.vert(cx - dz * lean * 6, y + hgt, cz + dx * lean * 6, r, g, b, sky, blk, 0, 0, 0, 0, 0);
    const i = o.idx, n = o.ni;
    i[n] = a; i[n + 1] = a + 1; i[n + 2] = a + 2; i[n + 3] = a; i[n + 4] = a + 2; i[n + 5] = a + 1;
    o.ni = n + 6;
  }

  plant(b, x, y, z, l, h, tg, ti) {
    const sky = (l >> 4) * 17, blk = (l & 15) * 17;
    const rnd = (k) => { const v = Math.sin(h * 91.7 + k * 12.9898) * 43758.5453; return v - Math.floor(v); };
    let r = tg[ti], g = tg[ti + 1], bl = tg[ti + 2];
    if (b === B.TALLGRASS || b === B.FLOWER) {
      const n = b === B.FLOWER ? 2 : 4;
      for (let k = 0; k < n; k++) {
        this.blade(x + 0.25 + rnd(k) * 0.5, y, z + 0.25 + rnd(k + 9) * 0.5, rnd(k + 20) * 6.283, 0.2, 0.34 + rnd(k + 30) * 0.42,
          (rnd(k + 40) - 0.5) * 0.5, r, g, bl, sky, blk);
      }
      if (b === B.FLOWER) {
        const fx = x + 0.4 + rnd(50) * 0.2, fz = z + 0.4 + rnd(51) * 0.2, fh = 0.38 + rnd(52) * 0.22;
        this.blade(fx, y, fz, rnd(53) * 6.283, 0.07, fh, 0, r * 0.8, g * 0.8, bl * 0.8, sky, blk);
        this.blade(fx, y, fz, rnd(53) * 6.283 + 1.57, 0.07, fh, 0, r * 0.8, g * 0.8, bl * 0.8, sky, blk);
        this.box(fx - 0.07, y + fh - 0.04, fz - 0.07, fx + 0.07, y + fh + 0.1, fz + 0.07, FLOWERS[Math.floor(rnd(54) * FLOWERS.length)], sky, blk, 0);
      }
    } else if (b === B.BOGBLOOM) {
      // болотный цвет: три толстых стебля со светящимися коробочками
      for (let k = 0; k < 3; k++) {
        const bx = x + 0.25 + rnd(k) * 0.5, bz = z + 0.25 + rnd(k + 9) * 0.5, hh = 0.3 + rnd(k + 30) * 0.4;
        this.blade(bx, y, bz, rnd(k + 20) * 6.283, 0.1, hh, 0, STALK[0], STALK[1], STALK[2], sky, blk);
        this.blade(bx, y, bz, rnd(k + 20) * 6.283 + 1.57, 0.1, hh, 0, STALK[0], STALK[1], STALK[2], sky, blk);
        this.box(bx - 0.08, y + hh - 0.06, bz - 0.08, bx + 0.08, y + hh + 0.1, bz + 0.08, BLOOM, sky, blk, 2);
      }
    } else if (b === B.REEDS) {
      r = 127; g = 154; bl = 74;
      for (let k = 0; k < 4; k++) {
        const bx = x + 0.2 + rnd(k) * 0.6, bz = z + 0.2 + rnd(k + 9) * 0.6, hh = 0.8 + rnd(k + 30) * 0.7;
        this.blade(bx, y, bz, rnd(k + 20) * 6.283, 0.11, hh, (rnd(k + 40) - 0.5) * 0.25, r, g, bl, sky, blk);
        if (k === 0) this.box(bx - 0.035, y + hh - 0.3, bz - 0.035, bx + 0.035, y + hh - 0.06, bz + 0.035, [110, 72, 40], sky, blk, 0);
      }
    } else {
      r = 138; g = 110; bl = 69;
      for (let k = 0; k < 5; k++) {
        this.blade(x + 0.4 + rnd(k) * 0.2, y, z + 0.4 + rnd(k + 9) * 0.2, k * 1.26 + rnd(k + 20), 0.1, 0.28 + rnd(k + 30) * 0.32, 0.5, r, g, bl, sky, blk);
      }
    }
  }
}
