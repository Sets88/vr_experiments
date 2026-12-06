// Размеры мира и таблица блоков. Модуль не зависит от three.js и от браузера: его читают и воркер
// (генерация, свет, меши), и главный поток (физика, копание), и проверки в node.

export const CS = 16;            // сторона чанка в плане, блоков (блок — 1 м)
export const H = 128;            // высота мира
export const SEC = 16;           // высота секции — куска чанка, который рисуется одним мешем
export const NSEC = H / SEC;
export const VOL = CS * CS * H;
export const SEA = 64;           // уровень воды: верхний блок воды лежит на SEA - 1
export const DEEP_Y = 36;        // ниже — глубинный камень (нужна железная кирка)
export const ABYSS_Y = 14;       // ниже — порода бездны (нужна титановая кирка)

// Блок (x, y, z) внутри чанка: слои по высоте идут подряд, секция — сплошной кусок массива.
export const idx = (x, y, z) => x + (z << 4) + (y << 8);
// Номер чанка (cx, cz) одним числом — ключ для Map.
export const ckey = (cx, cz) => (cx + 0x8000) * 0x10000 + (cz + 0x8000);

// Материалы инструментов и брони по возрастанию. Номер в списке — «уровень»: кирка уровня n берёт
// породу с need <= n. Сплавы (alloy) не добываются, а выплавляются из двух слитков.
export const TIERS = [
  { id: 'wood', name: 'Wooden', color: 0x9a6b3a },
  { id: 'stone', name: 'Stone', color: 0x8d8f92 },
  { id: 'copper', name: 'Copper', color: 0xd0793a },
  { id: 'bronze', name: 'Bronze', color: 0xb5863c },
  { id: 'iron', name: 'Iron', color: 0xc4c8cc },
  { id: 'steel', name: 'Steel', color: 0x8497a6 },
  { id: 'silver', name: 'Silver', color: 0xe4edf2 },
  { id: 'gold', name: 'Gold', color: 0xf2c230 },
  { id: 'electrum', name: 'Electrum', color: 0xe9dc8c },
  { id: 'titanium', name: 'Titanium', color: 0x9fb4c6 },
  { id: 'cobalt', name: 'Cobalt', color: 0x2f62c9 },
  { id: 'tungsten', name: 'Tungsten', color: 0x55675c },
  { id: 'platinum', name: 'Platinum', color: 0xe6e2d2 },
  { id: 'iridium', name: 'Iridium', color: 0xb9a6e0 },
  { id: 'emberite', name: 'Emberite', color: 0xff6a2a },
  { id: 'azurium', name: 'Azurium', color: 0x2ad4ff },
  { id: 'voidsteel', name: 'Voidsteel', color: 0x7a48d0 },
  { id: 'starmetal', name: 'Starmetal', color: 0xfff2a8 },
];
export const TIER = Object.fromEntries(TIERS.map((t, i) => [t.id, i]));

// Руды. tier — уровень материала, который из неё выходит (у угля и камней его нет), need — какой уровень
// кирки нужен; y — в каком диапазоне высот лежит; veins — жил на чанк; size — блоков в жиле.
// gem — драгоценный камень: падает сразу готовым, без переплавки.
// pat — узор вкраплений (orepat.js): руды близких цветов различаются рисунком, а у одинаковых узоров цвета далёкие.
export const ORES = [
  { id: 'coal', name: 'Coal', color: 0x1c1c20, pat: 'chunks', need: 1, y: [30, 112], veins: 20, size: [8, 18] },
  { id: 'copper', name: 'Copper', color: 0xd0793a, pat: 'nuggets', need: 1, y: [34, 92], veins: 14, size: [6, 13] },
  { id: 'tin', name: 'Tin', color: 0xcfd6c8, pat: 'grit', need: 1, y: [34, 82], veins: 9, size: [5, 10] },
  { id: 'iron', name: 'Iron', color: 0xa5492f, pat: 'bands', need: 2, y: [26, 66], veins: 10, size: [6, 12] },
  { id: 'silver', name: 'Silver', color: 0xe4edf2, pat: 'veins', need: 4, y: [20, 46], veins: 5, size: [4, 9] },
  { id: 'gold', name: 'Gold', color: 0xf2c230, pat: 'sparks', need: 5, y: [15, 40], veins: 4.2, size: [4, 8] },
  { id: 'titanium', name: 'Titanium', color: 0x9fd0e6, pat: 'drips', need: 7, y: [14, 34], veins: 4.5, size: [4, 8] },
  { id: 'cobalt', name: 'Cobalt', color: 0x2f62c9, pat: 'rings', need: 8, y: [8, 28], veins: 4, size: [4, 8] },
  { id: 'tungsten', name: 'Tungsten', color: 0x7fd18a, pat: 'pairs', need: 9, y: [5, 24], veins: 3.6, size: [4, 8] },
  { id: 'platinum', name: 'Platinum', color: 0xf3f0e0, pat: 'chunks', need: 10, y: [3, 20], veins: 3.2, size: [4, 7] },
  { id: 'iridium', name: 'Iridium', color: 0xb9a6e0, pat: 'grit', need: 11, y: [2, 16], veins: 3, size: [3, 6] },
  { id: 'emberite', name: 'Emberite', color: 0xff6a2a, pat: 'veins', need: 12, y: [1, 13], veins: 3.2, size: [4, 7], glow: 5 },
  { id: 'azurium', name: 'Azurium', color: 0x2ad4ff, pat: 'bands', need: 13, y: [1, 12], veins: 3, size: [4, 6], glow: 5 },
  { id: 'starmetal', name: 'Starmetal', color: 0xfff2a8, pat: 'star', need: 15, y: [1, 8], veins: 1.8, size: [3, 5], glow: 7 },
  { id: 'ruby', name: 'Ruby', color: 0xff2f55, pat: 'crystals', need: 4, y: [8, 40], veins: 1.3, size: [2, 4], gem: true },
  { id: 'sapphire', name: 'Sapphire', color: 0x3c6cff, pat: 'crystals', need: 4, y: [8, 40], veins: 1.3, size: [2, 4], gem: true },
  { id: 'emerald', name: 'Emerald', color: 0x2fe07a, pat: 'crystals', need: 4, y: [14, 60], veins: 1.3, size: [2, 4], gem: true },
  { id: 'diamond', name: 'Diamond', color: 0xbff6ff, pat: 'crystals', need: 6, y: [2, 22], veins: 1.1, size: [2, 4], gem: true },
];

// --------------------------------------------------------------------------- блоки
//
// solid  — в него нельзя войти;  opaque — не пропускает свет;  full — куб, целиком закрывающий соседние грани
// (листва — куб, но свет сквозь неё проходит);
// dim    — на сколько сильнее обычного он гасит проходящий свет (листва, вода);
// emit   — светит (0..15);  hard — «прочность»: секунд копания голой рукой;
// tool   — чем копается быстрее: 'pick' | 'axe' | null;  need — нужный уровень этого инструмента
//          (-1 — можно и руками);  drop — что падает: [предмет, сколько, вероятность];
// shape  — как рисуется: cube | water | cross (трава, цветы) | model (верстак, факел) | glass | fence | none;
// color  — цвет: число или [верх, бок, низ]; tint — подкрашивается по климату места (трава, листва);
// box    — из чего блок состоит для тела, если он не целый куб: коробки [x0, y0, z0, x1, y1, z1] в долях блока
//          (ступеньки, забор выше своей клетки, полотно двери);
// veil   — сквозь него не видно, хотя свет проходит (закрытая дверь);  hang — держится не на блоке под собой;
// stairs, ladder — куда смотрит (0..3: +x, -x, +z, -z);  door — { ax, open, top }.

export const BLOCKS = [];
export const B = {};

function def(name, o) {
  const id = BLOCKS.length;
  if (id > 255) throw new Error('too many blocks');
  const shape = o.shape || 'cube';
  const cube = shape === 'cube';
  BLOCKS.push({
    id, name, label: o.label || name[0] + name.slice(1).toLowerCase().replace(/_/g, ' '),
    shape,
    solid: o.solid ?? cube,
    opaque: o.opaque ?? cube,
    full: cube,
    dim: o.dim || 0,
    emit: o.emit || 0,
    hard: o.hard ?? 1,
    tool: o.tool || null,
    need: o.need ?? -1,
    drop: o.drop === undefined ? null : o.drop,
    color: o.color ?? 0xff00ff,
    tint: o.tint || null,
    ore: o.ore ?? -1,
    station: o.station || null,
    box: o.box || null,
    veil: !!o.veil,
    hang: !!o.hang,
    stairs: o.stairs ?? -1,
    ladder: o.ladder ?? -1,
    door: o.door || null,
    chest: !!o.chest,
  });
  B[name] = id;
  return id;
}

def('AIR', { shape: 'none', hard: 0 });
def('BEDROCK', { color: 0x1b1b1f, hard: Infinity, tool: 'pick', need: 99 });
def('STONE', { color: [0x8a8c8f, 0x7f8184, 0x74767a], hard: 4, tool: 'pick', need: 0, drop: ['stone', 1] });
def('DEEPSTONE', { label: 'Deep stone', color: [0x4b4f5a, 0x444852, 0x3c4049], hard: 10, tool: 'pick', need: 4, drop: ['deepstone', 1] });
def('ABYSS', { label: 'Abyss rock', color: [0x2b2233, 0x261e2e, 0x201928], hard: 20, tool: 'pick', need: 9, drop: ['abyssrock', 1] });
def('DIRT', { color: 0x80583a, hard: 1.2, tool: 'pick', drop: ['dirt', 1] });
def('GRASS', { color: [0x6aa84a, 0x80583a, 0x80583a], tint: 'grass', hard: 1.3, tool: 'pick', drop: ['dirt', 1] });
def('SAND', { color: 0xdccb8f, hard: 1, tool: 'pick', drop: ['sand', 1] });
def('SANDSTONE', { color: [0xcdb67a, 0xc2aa70, 0xb69e66], hard: 3, tool: 'pick', need: 0, drop: ['sandstone', 1] });
def('GRAVEL', { color: 0x8f8a84, hard: 1.3, tool: 'pick', drop: ['gravel', 1] });
def('CLAY', { color: 0x9aa3ad, hard: 1.3, tool: 'pick', drop: ['clay', 2] });
def('MUD', { color: 0x4d4033, hard: 1.2, tool: 'pick', drop: ['dirt', 1] });
def('SNOW', { color: [0xf2f6fa, 0xe6edf3, 0xdfe7ee], hard: 0.8, tool: 'pick', drop: ['snow', 1] });
def('ICE', { color: 0xa9d4ee, hard: 1.5, tool: 'pick', drop: null });
def('WATER', { shape: 'water', solid: false, opaque: false, dim: 2, hard: Infinity, color: 0x2f6fb5 });
def('LOG', { color: [0xa98a5a, 0x6b4a2c, 0xa98a5a], hard: 3.5, tool: 'axe', drop: ['log', 1] });
def('PINE_LOG', { label: 'Pine log', color: [0x9a7a52, 0x4a3524, 0x9a7a52], hard: 3.5, tool: 'axe', drop: ['log', 1] });
def('BIRCH_LOG', { label: 'Birch log', color: [0xcdbf9a, 0xd9d6cc, 0xcdbf9a], hard: 3.5, tool: 'axe', drop: ['log', 1] });
def('LEAVES', { color: 0x4f9a3c, tint: 'leaves', opaque: false, dim: 1, hard: 0.35, tool: 'axe', drop: ['stick', 1, 0.2] });
def('NEEDLES', { label: 'Pine needles', color: 0x2f6b45, tint: 'needles', opaque: false, dim: 1, hard: 0.35, tool: 'axe', drop: ['stick', 1, 0.2] });
def('CACTUS', { color: [0x5f9a48, 0x4f8a3e, 0x5f9a48], hard: 1, tool: 'axe', drop: ['fiber', 2] });
def('PLANKS', { color: [0xb98d55, 0xb08650, 0xa67c49], hard: 2.5, tool: 'axe', drop: ['planks', 1] });
def('BRICKS', { color: [0xa4533c, 0x9c4d38, 0x934733], hard: 5, tool: 'pick', need: 0, drop: ['bricks', 1] });
def('TALLGRASS', { label: 'Grass', shape: 'cross', hard: 0.12, color: 0x6aa84a, tint: 'grass', drop: ['fiber', 1, 0.6] });
def('FLOWER', { shape: 'cross', hard: 0.12, color: 0xf2d24a, drop: ['fiber', 1, 0.4] });
def('REEDS', { shape: 'cross', hard: 0.15, color: 0x7f9a4a, drop: ['fiber', 2] });
def('DEADBUSH', { label: 'Dry bush', shape: 'cross', hard: 0.15, color: 0x8a6e45, drop: ['stick', 1, 0.7] });
def('MUSHROOM', { label: 'Glowcap', shape: 'model', hard: 0.15, color: 0x7de8d0, emit: 6, drop: ['glowcap', 1] });
def('TORCH', { shape: 'model', hard: 0.1, emit: 13, color: 0xffb040, drop: ['torch', 1] });
def('LANTERN', { shape: 'model', hard: 0.4, emit: 15, color: 0xffe08a, drop: ['lantern', 1] });
// станки: блок-модель, сквозь которую проходит свет
def('WORKBENCH', { shape: 'model', solid: true, hard: 2.5, tool: 'axe', color: 0xb08650, drop: ['workbench', 1], station: 'workbench' });
def('FURNACE', { shape: 'model', solid: true, hard: 4, tool: 'pick', need: 0, color: 0x77797d, drop: ['furnace', 1], station: 'furnace' });
def('ANVIL', { shape: 'model', solid: true, hard: 5, tool: 'pick', need: 0, color: 0x4a4d55, drop: ['anvil', 1], station: 'anvil' });
def('KILN', { label: 'Alloy kiln', shape: 'model', solid: true, hard: 5, tool: 'pick', need: 0, color: 0x9c4d38, drop: ['kiln', 1], station: 'kiln' });
def('BLAST', { label: 'Blast furnace', shape: 'model', solid: true, hard: 6, tool: 'pick', need: 0, color: 0x5a6570, drop: ['blast', 1], station: 'blast' });
def('MACHINE', { label: 'Machine bench', shape: 'model', solid: true, hard: 6, tool: 'pick', need: 0, color: 0x8497a6, drop: ['machine', 1], station: 'machine' });
def('ARCFORGE', { label: 'Arc forge', shape: 'model', solid: true, hard: 8, tool: 'pick', need: 0, color: 0xb9a6e0, emit: 9, drop: ['arcforge', 1], station: 'arcforge' });
def('CRATE', { label: 'Death crate', shape: 'model', solid: true, hard: Infinity, color: 0xc9a23a, emit: 8 });

export const ORE0 = BLOCKS.length;   // первый блок руды; руда i — блок ORE0 + i
ORES.forEach((o, i) => {
  def('ORE_' + o.id.toUpperCase(), {
    label: o.gem ? `${o.name} ore` : `${o.name} ore`,
    color: 0x808285, ore: i, emit: o.glow || 0,
    hard: Math.round(3 * (2 + 0.75 * o.need) * 10) / 10, tool: 'pick', need: o.need,
    drop: [o.id === 'coal' || o.gem ? o.id : 'ore_' + o.id, 1],
  });
});

// ---- дом. Всё новое дописывается в конец: номера блоков лежат в сохранённых мирах, и прежние менять нельзя.
// У блока, который может стоять по-разному, каждое положение — свой номер.

// Коробка, повёрнутая вокруг вертикальной оси клетки на turns четвертей: +x → +z → -x → -z.
export function turnBox(b, turns) {
  let [x0, y0, z0, x1, y1, z1] = b;
  for (let i = 0; i < turns; i++) [x0, z0, x1, z1] = [1 - z1, x0, 1 - z0, x1];
  return [x0, y0, z0, x1, y1, z1, ...b.slice(6)];
}
export const DIR_TURNS = [0, 2, 1, 3];                      // сколько четвертей до направления 0..3
export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// Направление 0..3, ближайшее к (dx, dz).
export const dirOf = (dx, dz) => (Math.abs(dx) >= Math.abs(dz) ? (dx >= 0 ? 0 : 1) : dz >= 0 ? 2 : 3);

def('GLASS', { shape: 'glass', solid: true, hard: 0.5, tool: 'pick', color: 0xcfeaf2, drop: ['glass', 1] });
def('FENCE', { shape: 'fence', solid: true, hard: 2, tool: 'axe', color: 0xb08650, drop: ['fence', 1], box: [[0.2, 0, 0.2, 0.8, 1.5, 0.8]] });
def('TABLE', { shape: 'model', solid: true, hard: 2, tool: 'axe', color: 0xb08650, drop: ['table', 1] });
def('STOOL', { shape: 'model', solid: true, hard: 1.2, tool: 'axe', color: 0xb08650, drop: ['stool', 1], box: [[0.2, 0, 0.2, 0.8, 0.5, 0.8]] });
def('FLOWERPOT', { label: 'Flower pot', shape: 'model', hard: 0.2, color: 0xb5613f, drop: ['flowerpot', 1] });

// ступеньки: нижняя половина целиком и верхняя — с той стороны, куда они поднимаются
export const STAIRS = [['PLANKS', 'Plank stairs'], ['STONE', 'Stone stairs'], ['BRICKS', 'Brick stairs']];
const STAIR_BOX = [[0, 0, 0, 1, 0.5, 1], [0.5, 0.5, 0, 1, 1, 1]];
for (const [mat, label] of STAIRS) {
  const base = BLOCKS[B[mat]];
  for (let d = 0; d < 4; d++) {
    def(`STAIRS_${mat}_${d}`, {
      label, shape: 'model', solid: true, hard: base.hard, tool: base.tool, need: base.need, color: base.color,
      drop: ['stairs_' + mat.toLowerCase(), 1], stairs: d, box: STAIR_BOX.map((b) => turnBox(b, DIR_TURNS[d])),
    });
  }
}
// приставная лестница: тонкая, у стены со стороны d; пройти сквозь неё можно, а в её клетке тело не падает
for (let d = 0; d < 4; d++) def('LADDER_' + d, { label: 'Ladder', shape: 'model', hard: 0.8, tool: 'axe', color: 0xa67c49, drop: ['ladder', 1], ladder: d, hang: true });
// дверь: две клетки по высоте; ax — вдоль какой оси сквозь неё идут (0 — x, 1 — z). Открытая не мешает пройти.
export const DOOR0 = BLOCKS.length;
export const doorId = (ax, open, top) => DOOR0 + ax * 4 + (open ? 2 : 0) + (top ? 1 : 0);
for (let ax = 0; ax < 2; ax++) {
  for (let open = 0; open < 2; open++) {
    for (let top = 0; top < 2; top++) {
      def(`DOOR_${ax}${open}${top}`, {
        label: 'Door', shape: 'model', solid: !open, veil: !open, hang: true, hard: 2.5, tool: 'axe', color: 0xa67c49, drop: ['door', 1],
        door: { ax, open: !!open, top: !!top }, box: [ax ? [0, 0, 0.4, 1, 1, 0.6] : [0.4, 0, 0, 0.6, 1, 1]],
      });
    }
  }
}
// сундук: что в нём лежит, помнит игра (Stations), а не блок
def('CHEST', { shape: 'model', solid: true, hard: 2.5, tool: 'axe', color: 0xa67c49, drop: ['chest', 1], chest: true });

const N = BLOCKS.length;
export const SOLID = new Uint8Array(256);
export const OPAQUE = new Uint8Array(256);
export const FULL = new Uint8Array(256);
export const DIM = new Uint8Array(256);     // сколько света съедает прозрачный блок сверх обычной единицы
export const EMIT = new Uint8Array(256);
export const VEIL = new Uint8Array(256);    // закрывает обзор: непрозрачные, целые кубы и закрытая дверь
export const LADDER = new Int8Array(256).fill(-1);   // у какой стены лестница (-1 — это не лестница)
export const BOXES = new Array(256).fill(null);      // коробки неполного блока подряд по шесть чисел; null — целый куб
for (let i = 0; i < N; i++) {
  const b = BLOCKS[i];
  SOLID[i] = b.solid ? 1 : 0;
  OPAQUE[i] = b.opaque ? 1 : 0;
  FULL[i] = b.full ? 1 : 0;
  DIM[i] = b.dim;
  EMIT[i] = b.emit;
  VEIL[i] = b.opaque || b.full || b.veil ? 1 : 0;
  LADDER[i] = b.ladder;
  if (b.solid && b.box) BOXES[i] = new Float32Array(b.box.flat());
}

// Чанк ещё не загружен: для физики и лучей это сплошная стена, чтобы никто не провалился за край мира.
export const UNLOADED = 255;
SOLID[UNLOADED] = OPAQUE[UNLOADED] = FULL[UNLOADED] = VEIL[UNLOADED] = 1;

// Скорость работы инструментом уровня tier (голая рука — 1).
export const toolSpeed = (tier) => 2 + 0.75 * tier;

// Порода, в которой лежит всё на высоте y (у руды цвет основы — по ней).
export const rockAt = (y) => (y < ABYSS_Y ? B.ABYSS : y < DEEP_Y ? B.DEEPSTONE : B.STONE);
