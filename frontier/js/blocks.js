// Размеры мира и таблица блоков. Модуль не зависит от three.js и от браузера: его читают и воркер
// (генерация, свет, меши), и главный поток (физика, копание), и проверки в node.

export const CS = 16;            // сторона чанка в плане, блоков (блок — 1 м)
export const H = 128;            // высота мира
export const SEC = 16;           // высота секции — куска чанка, который рисуется одним мешем
export const NSEC = H / SEC;
export const VOL = CS * CS * H;
export const SEA = 64;           // уровень воды: верхний блок воды лежит на SEA - 1
export const DEEP_Y = 36;        // ниже — глубинный камень (нужна железная кирка)
export const ABYSS_Y = 14;       // ниже — порода бездны (нужна стальная кирка)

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
  { id: 'iron', name: 'Iron', color: 0xc4c8cc },
  { id: 'steel', name: 'Steel', color: 0x8497a6 },
];
export const TIER = Object.fromEntries(TIERS.map((t, i) => [t.id, i]));

// Пояса: кольца вокруг места высадки. Номер пояса — расстояние от неё по земле; чем дальше, тем богаче руды
// и опаснее машины. BELT_R[i] — с какого расстояния начинается пояс i.
export const BELT_R = [0, 190, 430, 760, 1200, 1700];
export const BELTS = ['Basin', 'Rust flats', 'Acid marshes', 'Frozen plateau', 'Reactor belt', 'The Core'];
export const beltOf = (d) => { let b = 0; while (b + 1 < BELT_R.length && d >= BELT_R[b + 1]) b++; return b; };

// Руды. need — какой уровень кирки нужен; y — в каком диапазоне высот лежит; veins — жил на чанк: число
// или список по поясам (последнее число — для всех дальних); size — блоков в жиле.
// pat — узор вкраплений (orepat.js): руды близких цветов различаются рисунком.
export const ORES = [
  { id: 'coal', name: 'Coal', color: 0x1c1c20, pat: 'chunks', need: 1, y: [30, 112], veins: 20, size: [8, 18] },
  { id: 'copper', name: 'Copper', color: 0xd0793a, pat: 'nuggets', need: 1, y: [34, 92], veins: 14, size: [6, 13] },
  { id: 'lead', name: 'Lead', color: 0x5f6f96, pat: 'grit', need: 1, y: [30, 84], veins: 9, size: [5, 10] },
  { id: 'sulfur', name: 'Sulfur', color: 0xf0e040, pat: 'sparks', need: 1, y: [24, 76], veins: 7, size: [4, 9] },
  { id: 'niter', name: 'Saltpeter', color: 0xf3f0e0, pat: 'veins', need: 1, y: [44, 104], veins: 8, size: [5, 10] },
  { id: 'iron', name: 'Iron', color: 0xa5492f, pat: 'bands', need: 2, y: [26, 70], veins: [3, 13], size: [6, 12], seal: 1 },
  { id: 'zinc', name: 'Zinc', color: 0x9fd0e6, pat: 'drips', need: 2, y: [30, 84], veins: [0, 9, 12], size: [5, 10], seal: 1 },
  // late — руда заведена позже: её блок стоит в самом конце списка блоков (номера прежних не сдвигаются);
  // late: 2 — ещё позже (плато): после воздушного купола.
  // label — как называется блок, если не «… ore»; raw — падает готовой, без переплавки.
  { id: 'tin', name: 'Tin', color: 0xdfe6d2, pat: 'rings', need: 2, y: [30, 88], veins: [0, 3, 10], size: [5, 10], seal: 1, late: true },
  { id: 'shale', name: 'Oil shale', label: 'Oil shale', color: 0x7a5520, pat: 'crystals', need: 2, y: [24, 72], veins: [0, 0, 9], size: [8, 16], late: true, raw: true },
  // стадия 5: сырьё Мёрзлого плато. Вольфрам запечатан директором плато (boss) — остальное берётся сразу.
  { id: 'bauxite', name: 'Bauxite', label: 'Bauxite', color: 0xb5553a, pat: 'chunks', need: 3, y: [40, 100], veins: [0, 0, 0, 11], size: [7, 14], late: 2 },
  { id: 'quartz', name: 'Quartz', label: 'Quartz vein', color: 0xf2f4ff, pat: 'pairs', need: 3, y: [30, 92], veins: [0, 0, 0, 9], size: [5, 10], late: 2, raw: true },
  { id: 'lithium', name: 'Lithium', label: 'Lithium salt', color: 0xe9a6d8, pat: 'sparks', need: 3, y: [26, 76], veins: [0, 0, 0, 8], size: [5, 9], late: 2, raw: true },
  { id: 'tungsten', name: 'Tungsten', color: 0x4f6f8f, pat: 'star', need: 4, y: [16, 56], veins: [0, 0, 0, 7], size: [5, 10], late: 2, boss: 3 },
];
// Богатые залежи: крупные жилы тех же руд в глубине. per — сколько их на чанк по поясам (дальше — чаще),
// y — на какой высоте их середина, size — сколько шагов делает жила (блоков выходит около двух третей).
// С поверхности до них достаёт только глубокий бур; обычный — из штольни.
export const LODE = { per: [0.5, 0.8, 1.1, 1.4, 1.7, 2], y: [26, 44], size: [60, 110] };
// Сверхбогатые залежи: редкие (per — доля чанков, в которых такая есть, по поясам), но огромные комья руды
// на самом дне: середина на высоте y, вся залежь ниже 30 м. wide и high — на сколько она расходится от
// середины в стороны и по высоте; size — шагов жилы. Глубокий бур с поверхности цепляет в лучшем случае их
// верх: за ними буровую ставят в штольне.
export const MOTHER = { per: [0.05, 0.06, 0.07, 0.08, 0.09, 0.1], y: [8, 24], size: [700, 1000], wide: 4, high: 5 };
// Ретрансляторы машин. Руда с пометкой seal: N за Котловиной запечатана — её не берёт ни кирка, ни бур, — пока
// стоят ретрансляторы пояса N; сломаны все — она открыта во всех поясах. Ретрансляторы есть только в поясе
// RELAY.belt: их per, они стоят на поверхности (worldgen.js), и к ядру надо подняться по мачте.
// gap — метров между соседними вдоль пояса; alarm — с какого расстояния ретранслятор зовёт охрану,
// again — как часто, пока игрок рядом; core — сколько секунд голой рукой ломать ядро (киркой — быстрее).
export const RELAY = { belt: 1, per: 3, gap: 200, alarm: 26, again: 40, core: 40, hits: 20, top: 8 };      // hits — ударов в полную силу на ядро, чем бы ни били
// Директор пояса — босс: стоит на своём дворе (плита yard блоков в каждую сторону) на поверхности пояса из
// belts. Просыпается, когда игрок ближе wake метров; дальше leave метров — засыпает и чинится.
// Руда с пометкой boss: N запечатана, пока жив директор пояса N (вольфрам плато).
// escort — сколько обычных машин пояс подводит к игроку, пока директор не спит (0 — он дерётся один: новые
// машины, патрули и тяжёлые не приходят, а выстрелы тревогу пояса не поднимают).
// hull — класс брони корпуса директора по поясам: на класс толще лучшего патрона, который у игрока есть до боя
// (в полях — оболочка П1, на плато — сердечник П2: вольфрам для П3 запечатан самим директором).
// level — уровень директора, если он не равен уровню машин пояса: на плато 4, а не 6 — вдвое крепче первого, а не втрое.
export const BOSS = { belts: [1, 3], wake: 75, leave: 170, yard: 6, escort: 0, hull: { 1: 2, 3: 3 }, level: { 3: 4 } };
// Среда поясов — второй барьер после брони. Топи (пояс MARSH.belt): воздух ядовит — его держит фильтр (ENV.toxic),
// всё железное ржавеет втрое быстрее — это держит защитная смазка (ENV.rust), вода — кислота (ENV.acid).
// ramp — на скольких метрах от границы пояса местность становится болотом; lode — доля богатых залежей пояса,
// которые сложены его собственным сырьём (олово, сланец).
export const MARSH = { belt: 2, ramp: 60, bias: 0.82, lode: 0.4, pool: [0.3, 0.55], poolTop: 9 };
// Мёрзлое плато (пояс FROST.belt): климат стянут к холоду (тундра и тайга, вода под льдом), всё под снегом, а сама
// земля приподнята на lift блоков и выровнена (flat — на какую долю срезаны горы). ramp — на скольких метрах от границы пояса это нарастает; lode — доля богатых
// залежей пояса, сложенных его собственным сырьём.
export const FROST = { belt: 3, ramp: 70, bias: 0.9, lift: 9, flat: 0.8, lode: 0.45 };
// toxic — воздух: без фильтра dps здоровья в секунду мимо брони; фильтр держит и газ травителя (в газе он
// тратится в gas раз быстрее). rust — коррозия: без смазки инструменты, оружие и броня изнашиваются в wear раз
// быстрее. acid — вода топей: dps здоровья в секунду и wear прочности брони, пока стоишь в ней.
// На сколько секунд хватает фильтра и банки смазки — в items.js (time).
export const ENV = {
  toxic: { belts: [2], item: 'filter', dps: 5, gas: 4 },
  rust: { belts: [2], item: 'coating', wear: 3 },
  acid: { belts: [2], dps: 6, wear: 8 },
  // холод плато: без грелки dps здоровья в секунду мимо брони; frost — оружие без зимней смазки клинит в jam раз
  // чаще (и даёт осечки в dud раз чаще)
  cold: { belts: [3], item: 'heater', dps: 4 },
  frost: { belts: [3], item: 'wgrease', jam: 8, dud: 3 },
  // воздушный купол (машина dome): в r метрах от него (× грейд купола) среда пояса не действует — сфера в 50
  // блоков поперёк: под одним куполом помещается база
  dome: { r: 25 },
};
export const veinsOf = (ore, belt) => (Array.isArray(ore.veins) ? ore.veins[Math.min(belt, ore.veins.length - 1)] : ore.veins);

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
// stairs, ladder — куда смотрит (0..3: +x, -x, +z, -z);  door — { ax, open, top };
// machine — машина завода (см. factory.js), mdir — куда она выдаёт (0..3).

export const BLOCKS = [];
export const B = {};
// Своё — станки, сундуки, элементы завода — снимают чем угодно, но не одним случайным ударом: столько ударов
// в полную силу (или столько же раз по CFG.strikeWork секунд зажатой кнопки). Лента, погрузчик, опора — меньше.
export const OWN_HITS = 6, OWN_HITS_LOW = 3;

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
    sec: !!o.sec,
    machine: o.machine || null,
    mdir: o.mdir ?? 0,
    tall: o.tall || 0,
    hits: o.hits || 0,          // снимается чем угодно, но не меньше чем за столько ударов в полную силу (см. game.work)
    proof: !!o.proof,           // взрыв его не берёт
  });
  B[name] = id;
  return id;
}

def('AIR', { shape: 'none', hard: 0 });
def('BEDROCK', { color: 0x1b1b1f, hard: Infinity, tool: 'pick', need: 99 });
def('STONE', { color: [0x8a8c8f, 0x7f8184, 0x74767a], hard: 4, tool: 'pick', need: 0, drop: ['stone', 1] });
def('DEEPSTONE', { label: 'Deep stone', color: [0x4b4f5a, 0x444852, 0x3c4049], hard: 10, tool: 'pick', need: 3, drop: ['deepstone', 1] });
def('ABYSS', { label: 'Abyss rock', color: [0x2b2233, 0x261e2e, 0x201928], hard: 20, tool: 'pick', need: 4, drop: ['abyssrock', 1] });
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
def('BRICKS', { label: 'Brick block', color: [0xa4533c, 0x9c4d38, 0x934733], hard: 5, tool: 'pick', need: 0, drop: ['bricks', 1] });
def('TALLGRASS', { label: 'Grass', shape: 'cross', hard: 0.12, color: 0x6aa84a, tint: 'grass', drop: ['fiber', 1, 0.6] });
def('FLOWER', { shape: 'cross', hard: 0.12, color: 0xf2d24a, drop: ['fiber', 1, 0.4] });
def('REEDS', { shape: 'cross', hard: 0.15, color: 0x7f9a4a, drop: ['fiber', 2] });
def('DEADBUSH', { label: 'Dry bush', shape: 'cross', hard: 0.15, color: 0x8a6e45, drop: ['stick', 1, 0.7] });
def('MUSHROOM', { label: 'Glowcap', shape: 'model', hard: 0.15, color: 0x7de8d0, emit: 6, drop: ['glowcap', 1] });
def('TORCH', { shape: 'model', hard: 0.1, emit: 13, color: 0xffb040, drop: ['torch', 1] });
def('LANTERN', { shape: 'model', hard: 0.4, emit: 15, color: 0xffe08a, drop: ['lantern', 1] });
// станки: блок-модель, сквозь которую проходит свет
def('WORKBENCH', { shape: 'model', solid: true, hard: 2.5, tool: 'axe', hits: OWN_HITS, color: 0xb08650, drop: ['workbench', 1], station: 'workbench' });
def('FURNACE', { shape: 'model', solid: true, hard: 4, tool: 'pick', need: 0, hits: OWN_HITS, color: 0x77797d, drop: ['furnace', 1], station: 'furnace' });
def('ANVIL', { shape: 'model', solid: true, hard: 5, tool: 'pick', need: 0, hits: OWN_HITS, color: 0x4a4d55, drop: ['anvil', 1], station: 'anvil' });
def('KILN', { label: 'Alloy kiln', shape: 'model', solid: true, hard: 5, tool: 'pick', need: 0, hits: OWN_HITS, color: 0x9c4d38, drop: ['kiln', 1], station: 'kiln' });
def('GUNBENCH', { label: 'Gun bench', shape: 'model', solid: true, hard: 5, tool: 'pick', need: 0, hits: OWN_HITS, color: 0x8497a6, drop: ['gunbench', 1], station: 'gunbench' });
def('CRATE', { label: 'Death crate', shape: 'model', solid: true, hard: Infinity, color: 0xc9a23a, emit: 8 });

const RAW = new Set(['coal', 'sulfur', 'niter']);   // падают готовыми, без переплавки
export const ORE0 = BLOCKS.length;   // первый блок руды; руда i — блок ORE0 + i
export const ORE_ID = [];            // блок руды i (поздние руды стоят не подряд — только через этот список)
const defOre = (o, i) => {
  ORE_ID[i] = def('ORE_' + o.id.toUpperCase(), {
    label: o.label || `${o.name} ore`,
    color: 0x808285, ore: i, emit: o.glow || 0,
    hard: Math.round(3 * (2 + 0.75 * o.need) * 10) / 10, tool: 'pick', need: o.need,
    drop: [RAW.has(o.id) || o.raw ? o.id : 'ore_' + o.id, 1],
  });
};
ORES.forEach((o, i) => { if (!o.late) defOre(o, i); });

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
def('CHEST', { shape: 'model', solid: true, hard: 2.5, tool: 'axe', hits: OWN_HITS, color: 0xa67c49, drop: ['chest', 1], chest: true });

// Машины завода. У каждой четыре положения: mdir — сторона, в которую она выдаёт (лента — куда везёт).
// Что машина делает — в factory.js; саму машину при сносе возвращает игра, поэтому drop у блока нет.
// low — машина ниже блока: через неё шагают.
export const MACHINE_BLOCKS = [
  { id: 'belt', label: 'Conveyor', color: 0x3a3d44, low: 0.22, hard: 1.2 },
  { id: 'loader', label: 'Loader', color: 0xd0a030, low: 0.5, hard: 1.5 },
  { id: 'boiler', label: 'Steam boiler', color: 0xb5683a },
  { id: 'drill', label: 'Drill', color: 0x5c6670 },
  { id: 'crusher', as: 'maker' },
  { id: 'smelter', label: 'Auto furnace', color: 0x9c4d38 },
  { id: 'press', as: 'maker' },
  { id: 'mill', as: 'maker' },
  { id: 'cartridge', as: 'maker' },
  { id: 'partsmith', as: 'maker' },
  { id: 'magloader', as: 'maker' },
  { id: 'recycler', label: 'Recycler', color: 0x5c6f5a },
  // новые виды — только в конец: номера блоков уже стоящих машин не должны сдвигаться
  { id: 'splitter', label: 'Splitter', color: 0x4a6a8a, low: 0.4, hard: 1.5 },
  { id: 'maker', label: 'Constructor', color: 0x5a7088 },
  { id: 'lift', label: 'Vertical conveyor', color: 0x4a4d55, hard: 1.5 },
  { id: 'pylon', label: 'Power pylon', color: 0x7a5a3a, hard: 1.5, box: [[0.3, 0, 0.3, 0.7, 1, 0.7]], tall: 0.8 },
  // late — блоки этих машин заведены позже прочих, в самом конце списка блоков (после ретранслятора и
  // каменного сундука): иначе сдвинулись бы номера блоков, уже лежащих в сохранённых мирах
  { id: 'deepdrill', label: 'Deep drill', color: 0x46505c, tall: 0.6, late: true },
  { id: 'farm', label: 'Greenhouse', color: 0x4f8a5a, late: true },
  // late: 2 — ещё позже: блоки этих машин стоят в самом конце списка (после мины)
  { id: 'generator', label: 'Generator', color: 0x8a7a3a, late: 2 },
  { id: 'turret', label: 'Turret', color: 0x4a5560, late: 2, tall: 0.5 },
  // late: 3 — позже всех: после сундука с разделами
  { id: 'dome', label: 'Air dome', color: 0x58b8c8, late: 3, tall: 0.3 },
];
// as — вид, которого больше нет (дробилка, пресс, мельница, патронный станок, станок деталей, набивщик): их
// объединил конструктор. Блоки остались, чтобы уже стоящие машины не пропали; они работают и выглядят как он.
export const OLD_MACHINES = Object.fromEntries(MACHINE_BLOCKS.filter((m) => m.as).map((m) => [m.id, m.as]));
for (const m of MACHINE_BLOCKS) if (m.as) { const t = MACHINE_BLOCKS.find((o) => o.id === m.as); m.label = t.label; m.color = t.color; }
export const MACHINE0 = BLOCKS.length;
const defMachine = (m) => {
  for (let d = 0; d < 4; d++) {
    def(`M_${m.id.toUpperCase()}_${d}`, { label: m.label, shape: 'model', solid: true, hard: m.hard || 3.5, tool: 'pick', need: 0, hits: m.hard < 2 ? OWN_HITS_LOW : OWN_HITS, color: m.color, machine: m.as || m.id, mdir: d,
      box: m.box || (m.low ? [[0, 0, 0, 1, m.low, 1]] : null), tall: m.tall || 0 });
  }
};
for (const m of MACHINE_BLOCKS) if (!m.late) defMachine(m);
export const machineBlock = (kind, d) => B[`M_${kind.toUpperCase()}_${d}`];
// Ретранслятор: обшивку не берёт ничто, ядро ломают киркой. Новые блоки — только сюда, в конец списка.
def('RELAY_PLATE', { label: 'Relay plating', color: [0x343946, 0x272b36, 0x1c1f28], hard: Infinity, tool: 'pick', need: 99 });
def('RELAY_CORE', { label: 'Relay core', color: 0xff5a3a, emit: 13, hard: RELAY.core, tool: 'pick', need: 0, hits: RELAY.hits, drop: ['scrap', 10] });
// Каменный сундук: то же, что деревянный, но из камня — под землёй дерева нет. Ломается киркой.
def('CHEST_STONE', { label: 'Stone chest', shape: 'model', solid: true, hard: 3, tool: 'pick', need: 0, hits: OWN_HITS, color: 0x808286, drop: ['chest_stone', 1], chest: true });
for (const m of MACHINE_BLOCKS) if (m.late === true) defMachine(m);
// Бункеры: будка с маяком на поверхности, под ней два этажа. Бетон берёт железная кирка; тайник и терминал
// не ломаются — их открывают. per — сколько бункеров в поясе; depth — на сколько ниже земли пол зала и хранилища.
// guards — посты охраны: [dx, этаж (0 — зал, 1 — хранилище), dz, куда смотрит (рад)] от точки бункера; wake — с
// какого расстояния по земле охрана встаёт на посты.
def('BUNKER', { label: 'Bunker concrete', color: [0x73767d, 0x5d6067, 0x4c4f56], hard: 9, tool: 'pick', need: 3, drop: ['stone', 1] });
def('BUNKER_LAMP', { label: 'Bunker lamp', color: 0xfff0b0, emit: 15, hard: 2, tool: 'pick', need: 0, drop: ['glass', 1] });
def('CACHE', { label: 'Supply cache', shape: 'model', solid: true, hard: Infinity, color: 0x4f7a8c, emit: 7 });
def('TERMINAL', { label: 'Blueprint terminal', shape: 'model', solid: true, hard: Infinity, color: 0x35c8f5, emit: 11 });
// sites — где бункеры стоят: belt — пояс, per — сколько, ring — в какой доле ширины пояса (от и до), level — уровень
// охраны (здоровье ×1.2 и урон ×1.17 за уровень; брони у охраны столько, сколько положено поясу: в Котловане её
// нет вовсе, зато охрана там намного крепче). belt и per — пояс, в котором бункеров больше всего (для подсказок).
export const BUNKER = { belt: 1, per: 8, depth: [8, 14], mast: 10, wake: 40, guards: [[2, 0, 5, 0], [-2, 0, 6, 0], [-1, 1, 7, 0]],
  sites: [{ belt: 1, per: 8, ring: [0.25, 0.75], level: 0 }, { belt: 0, per: 2, ring: [0.58, 0.86], level: 4 }] };
BUNKER.where = `in the ${BELTS[0]} and on the ${BELTS[1]}`;
// Саженец: ставится на землю или траву под открытым небом и через grow секунд (от и до) вырастает в дерево;
// seed — с какой вероятностью он падает с блока листвы; retry — через сколько пробует снова, если расти некуда.
def('SAPLING', { label: 'Sapling', shape: 'model', hard: 0.15, color: 0x5faa3c, drop: ['sapling', 1] });
export const TREE = { grow: [240, 420], seed: 0.12, retry: 30, sky: 4 };
// Маяк возрождения: после смерти игрок приходит в себя у последнего включённого маяка, а не у места высадки.
def('BEACON', { label: 'Respawn beacon', shape: 'model', solid: true, hard: 2, tool: 'pick', need: 0, hits: OWN_HITS, color: 0x40d8ff, emit: 10, drop: ['beacon', 1] });
// Мина: тёмная плита на полу пещеры. Наступил — взрыв. Её подрывают выстрелом издали или снимают руками:
// «копают», как блок, не наступая (тогда из неё достаются порох и капсюли).
// rate — доля колонок пещер с миной по поясам; dmg — урон в упор, blast — радиус урона, boom — радиус, в
// котором взрыв выносит блоки; step — на каком расстоянии от середины плиты она срабатывает; see — с какого
// расстояния виден её огонёк, beep — с какого слышен писк; loot — что достаётся тому, кто снял её руками.
def('MINE', { label: 'Mine', shape: 'model', hard: 1.4, color: 0x34373c, drop: ['powder', 4] });
export const MINE = { rate: [0, 0.007, 0.009, 0.011, 0.013, 0.016], dmg: 65, blast: 4, boom: 1.3, step: 0.55, see: 9, beep: 3.2, loot: [['primer', 2], ['scrap', 1]] };

// ---- стадия 4: пояс 2. Всё новое — сюда, в конец.
ORES.forEach((o, i) => { if (o.late === true) defOre(o, i); });
// Болотный цвет: растёт только в топях, светится в сумерках; с него собирают биомассу.
def('BOGBLOOM', { label: 'Bog bloom', shape: 'cross', hard: 0.15, color: 0xc8e060, emit: 4, drop: ['biomass', 1] });
for (const m of MACHINE_BLOCKS) if (m.late === 2) defMachine(m);
// Сундук с разделами (sec): четыре вида вещей, по две ячейки на вид (items.js, CHEST_SEC). Заведён последним.
def('CHEST_SEC', { label: 'Sectioned chest', shape: 'model', solid: true, hard: 3, tool: 'pick', need: 0, hits: OWN_HITS, color: 0x5a7088, drop: ['chest_sec', 1], chest: true, sec: true });
for (const m of MACHINE_BLOCKS) if (m.late === 3) defMachine(m);
// руды плато (late: 2) — после всего, что было до них: номера прежних блоков не сдвигаются
ORES.forEach((o, i) => { if (o.late === 2) defOre(o, i); });

// ---- заводы машин (стадия 5, второй проход). Блоки — в самом конце списка.
// Завод машин — здание-лабиринт на поверхности: сетка grid комнат с шагом cell (стена + 7 клеток в свету), высота
// комнат high. Стены, пол, крыша, лампы и техника неразрушаемы: завод проходят его ходами. В дальнем конце —
// производственный зал с cores сборочными ядрами (ломаются киркой; core — прочность, у ядра ретранслятора 40):
// все сломаны — завод остановлен. per — сколько заводов в поясе (дальше пояса 3 их пока нет). near — «рядом»: метров от стен. wake — с какого расстояния встаёт
// охрана комнаты, sleep — с какого она, не заметив игрока, уходит (иначе по зданию набегает полсотни машин разом). forget — через сколько секунд без игрока успех штурма сбрасывается. share — на сколько слабее
// набирается тревога пояса, когда остановлены все его заводы.
// Отбить обратно: раз в every секунд игры машины идут на остановленный завод пояса, где ещё есть работающий;
// warn секунд предупреждения; игрок рядом — через delay секунд приходит рейд из waves волн с перерывом gap; ушёл
// от стен дольше away секунд или не пришёл — завод захвачен. Волна: n машин (+1 с каждой волной, +grow за каждый
// пояс дальше первого), из них bite быстрых «кусающих» (biter), остальные — стрелки из raiders пояса.
// crew — кто стоит в комнатах: grunt — обычная охрана, big — крупная машина больших комнат и зала.
export const WORKS = { per: [0, 1, 2, 3], grid: [6, 7], cell: 8, high: 5, cores: 5, core: 30, hits: 15, near: 50, wake: 20, sleep: 28, forget: 1800, share: 0.3,
  every: 14400, warn: 1800, delay: 180, away: 25, waves: 3, gap: 20,
  raid: { n: 10, grow: 2, bite: [3, 3, 4], biter: 'hound' },
  raiders: [null, [['sentry', 5], ['warden', 0.6]], [['sentry', 4], ['spitter', 1.5], ['warden', 0.8]], [['sentry', 3], ['sniper', 1.5], ['warden', 0.8], ['strider', 0.5]]],
  crew: [null,
    { grunt: [['android', 3], ['sentry', 2], ['hound', 1.5]], big: [['warden', 1]] },
    { grunt: [['android', 2], ['sentry', 2], ['hound', 1.5], ['spitter', 1]], big: [['warden', 1]] },
    { grunt: [['android', 2], ['sentry', 2], ['hound', 1.5], ['sniper', 0.8]], big: [['warden', 1], ['strider', 1]] }] };
def('WORKS_WALL', { label: 'Works plating', color: [0xa4acb6, 0x8a929c, 0x6e767e], hard: Infinity, tool: 'pick', need: 99 });
def('WORKS_LAMP', { label: 'Works lamp', color: 0xffe2b0, emit: 15, hard: Infinity, tool: 'pick', need: 99 });
def('WORKS_GEAR', { label: 'Assembly machinery', color: [0x6a5a2c, 0x4c5560, 0x30363e], hard: Infinity, tool: 'pick', need: 99 });
def('WORKS_BELT', { label: 'Assembly line', color: [0x23272d, 0x3a4048, 0x23272d], hard: Infinity, tool: 'pick', need: 99 });
def('WORKS_HULL', { label: 'Unfinished machine', color: [0x8a5a3c, 0x6a4430, 0x4c3020], hard: Infinity, tool: 'pick', need: 99 });
def('WORKS_CORE', { label: 'Assembly core', color: 0xff8a2a, emit: 13, hard: WORKS.core, tool: 'pick', need: 0, hits: WORKS.hits, drop: ['scrap', 12] });

// Редкие события (events.js): раз в несколько игровых суток рядом с игроком что-то происходит — падает
// летательный аппарат, на парашюте спускается грузовой ящик, бьёт метеорит, появляется машина-одиночка,
// начинается магнитная буря. every — через сколько суток следующее (случайно в этих пределах: в среднем раз в
// неделю); ring — на каком расстоянии от игрока, м (не дальше, чем видно); clear — не ближе к постройкам
// игрока (машинам, лентам, сундукам, станкам, маяку, месту высадки): на завод ничего не падает;
// keep — сколько суток место события держится на карте; smoke — сколько секунд дымят свежие обломки и воронка; kinds — что случается и как часто относительно
// друг друга; grades — грейды найденного оружия, поровну (отличное, эпическое, легендарное).
// storm: time — секунд бури, sight — во сколько раз хуже видят машины; тревога пояса в бурю не растёт.
// rogue: kinds — кто бродит, по поясам; level — на сколько он сильнее обычных машин пояса; life — суток.
// meteor: ore — сколько блоков руды в воронке, boom — радиус воронки.
export const EVENTS = {
  every: [5, 9], ring: [36, 58], clear: 40, keep: 3, smoke: 240,
  kinds: [['crash', 3], ['drop', 3], ['meteor', 2], ['rogue', 2], ['storm', 2]],
  grades: [2, 3, 4],
  storm: { time: 480, sight: 0.5 },
  rogue: { kinds: ['sentry', 'warden', 'warden', 'strider'], level: 5, life: 1 },
  meteor: { ore: [14, 22], boom: 3.4 },
};
// Блоки событий — в самом конце списка: номера прежних блоков не сдвигаются.
def('WRECK', { label: 'Wreck plating', color: [0x59616b, 0x474e57, 0x363b42], hard: 5, tool: 'pick', need: 1, drop: ['scrap', 2] });
def('WRECK_HOT', { label: 'Smouldering wreckage', color: [0x8a3a1c, 0x5a2a18, 0x2e2420], emit: 9, hard: 5, tool: 'pick', need: 1, drop: ['scrap', 1] });
def('SCORCH', { label: 'Scorched earth', color: [0x2c2622, 0x3a2f28, 0x2a2420], hard: 1.2, tool: 'pick', drop: ['dirt', 1] });
// Железобетон: взрыв его не берёт, снимается только киркой — основание под завод там, куда приходят машины с орудиями.
def('CONCRETE', { label: 'Reinforced concrete', color: [0xc2c7cc, 0xafb4ba, 0x9a9fa6], hard: 8, tool: 'pick', need: 0, drop: ['concrete', 1], proof: true });

// ---- радиовышки. Блоки — в самом конце списка.
// Радиовышка — высокая башня на поверхности каждого пояса за Котловиной (per — сколько их в поясе). По ней поднимаются
// на руках: в обшивке вырезаны уступы — жёлтая кромка, над ней щель в блок высотой: за кромку хватаются, встать
// на неё нельзя. Уступы идут лесенкой вдоль грани (side — столбцов на грани), от балкона к балкону; stages —
// сколько таких пролётов, rise — на сколько блоков поднимает пролёт (от и до). Наверху — радиостанция: её ядро
// ломают, как ядро ретранслятора (core — прочность, hits — ударов).
// Сломанная станция: тревога пояса падает на drop сразу и дальше набирается слабее, а машин в поясе меньше —
// когда сломаны все вышки пояса, на quiet и на calm соответственно; каждая вышка — равная доля.
// clear — в стольких блоках от оси вышки нельзя строить, пока её станция цела (иначе к ней пристроили бы лестницу).
export const TOWER = { per: [0, 3, 4, 5, 5, 5], stages: 5, side: 7, rise: [5, 7], maxY: SEA + 24, core: 30, hits: 15, drop: 60, quiet: 0.3, calm: 0.3, clear: 10, mast: 3 };
def('TOWER_PLATE', { label: 'Tower plating', color: [0x4a5360, 0x3a424d, 0x2a3038], hard: Infinity, tool: 'pick', need: 99 });
def('TOWER_LEDGE', { label: 'Tower ledge', color: [0xf2c230, 0xd0a020, 0x3a424d], hard: Infinity, tool: 'pick', need: 99 });
def('RADIO_CORE', { label: 'Radio station', color: 0x3ad0ff, emit: 13, hard: TOWER.core, tool: 'pick', need: 0, hits: TOWER.hits, drop: ['scrap', 12] });
def('TOWER_LAMP', { label: 'Tower beacon', color: 0xff3a2a, emit: 15, hard: Infinity, tool: 'pick', need: 99 });

// Фото-материалы (assets/tex/NN_имя.jpg, слой NN в массиве текстур): какой гранью блока какой материал лежит.
// Текстура не красит, а детализирует: она нормирована к среднему серому и умножает цвет блока (world.js).
// TEX_PERIOD — на сколько блоков растянута одна плитка (делитель 16: секции стыкуются без шва).
export const TEX_NAMES = ['stone', 'dirt', 'grass', 'sand', 'gravel', 'snow', 'bark', 'planks', 'brick', 'concrete', 'metal', 'rust', 'deeprock', 'leaves',
  'sandstone', 'slab', 'clay', 'tread'];
export const TEX_PERIOD = { stone: 2, dirt: 2, grass: 2, sand: 2, gravel: 2, snow: 4, bark: 2, planks: 2, brick: 2, concrete: 4, metal: 2, rust: 2, deeprock: 4,
  leaves: 2, sandstone: 2, slab: 2, clay: 2, tread: 1 };
const TEX_BY = { BEDROCK: 'deeprock', STONE: 'stone', DEEPSTONE: 'deeprock', ABYSS: 'deeprock', DIRT: 'dirt', GRASS: ['grass', 'dirt', 'dirt'], SAND: 'sand',
  SANDSTONE: 'sandstone', GRAVEL: 'gravel', CLAY: 'clay', MUD: 'clay', SNOW: 'snow', LOG: 'bark', PINE_LOG: 'bark', BIRCH_LOG: 'bark', LEAVES: 'leaves',
  NEEDLES: 'leaves', PLANKS: 'planks', BRICKS: 'brick', RELAY_PLATE: 'metal', BUNKER: 'concrete', WORKS_WALL: 'metal', WORKS_GEAR: 'metal', WORKS_BELT: 'tread',
  WORKS_HULL: 'rust', TOWER_PLATE: 'metal', TOWER_LEDGE: 'metal', WRECK: 'rust', WRECK_HOT: 'rust', SCORCH: 'dirt', CONCRETE: 'slab', FURNACE: 'stone', KILN: 'brick', CHEST_STONE: 'stone', FENCE: 'planks' };
// слой (1…; 0 — без текстуры) для верха, бока и низа блока id: TEX_OF[id * 3 + 0…2]
export const TEX_OF = new Uint8Array(256 * 3);
for (const b of BLOCKS) {
  let t = TEX_BY[b.name];
  if (!t && b.ore >= 0) t = 'stone';
  if (!t && b.name.startsWith('STAIRS_')) t = { PLANKS: 'planks', STONE: 'stone', BRICKS: 'brick' }[b.name.split('_')[1]];
  // модели: деревянное — доски, станки и элементы завода — листовой металл
  if (!t && b.shape === 'model') t = b.tool === 'axe' ? 'planks' : b.machine || b.station || b.chest ? 'metal' : null;
  if (!t) continue;
  const f = Array.isArray(t) ? t : [t, t, t];
  for (let i = 0; i < 3; i++) TEX_OF[b.id * 3 + i] = TEX_NAMES.indexOf(f[i]) + 1;
}

const N = BLOCKS.length;
// Мягкий стык пород: там, где на одной поверхности встречаются два разных природных блока, верхний по этому
// списку у самой границы редеет рваным краем, и сквозь него видно соседа (шейдер мира, mesher.js). Трава —
// первая: её цвет зависит от места, и показать её «на соседе» шейдер не может, а на ней самой — может.
// SEAM_OF[id] — место блока в списке (с единицы), 0 — блок не из списка: у построек стыки остаются ровными.
export const SEAM_NAMES = ['GRASS', 'SNOW', 'SAND', 'GRAVEL', 'MUD', 'DIRT', 'CLAY', 'SANDSTONE', 'STONE', 'DEEPSTONE', 'ABYSS'];
export const SEAM_OF = new Uint8Array(256);
SEAM_NAMES.forEach((n, i) => { if (B[n] !== undefined) SEAM_OF[B[n]] = i + 1; });
// Дерево как оно растёт: листва, хвоя и стволы. Дрон вида сверху пролетает сквозь них, и только их прячет срез
// крон (topview.js, шейдер мира); в вершинах это бит CROWN_BIT в «виде» (mesher.js).
export const CROWN = new Uint8Array(256);
export const CROWN_BIT = 8;
BLOCKS.forEach((b, i) => { if (b && (b.tint === 'leaves' || b.tint === 'needles' || /(^|_)LOG$/.test(b.name))) CROWN[i] = 1; });
export const SOLID = new Uint8Array(256);
export const OPAQUE = new Uint8Array(256);
export const FULL = new Uint8Array(256);
export const DIM = new Uint8Array(256);     // сколько света съедает прозрачный блок сверх обычной единицы
export const EMIT = new Uint8Array(256);
export const VEIL = new Uint8Array(256);    // закрывает обзор: непрозрачные, целые кубы и закрытая дверь
export const LADDER = new Int8Array(256).fill(-1);   // у какой стены лестница (-1 — это не лестница)
export const TALL = new Float32Array(256);  // на сколько модель блока выше своей клетки (опора ЛЭП): эта часть тоже ловит луч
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
  TALL[i] = b.tall || 0;
}

// Чанк ещё не загружен: для физики и лучей это сплошная стена, чтобы никто не провалился за край мира.
export const UNLOADED = 255;
SOLID[UNLOADED] = OPAQUE[UNLOADED] = FULL[UNLOADED] = VEIL[UNLOADED] = 1;

// Скорость работы инструментом уровня tier (голая рука — 1): каждый следующий материал — примерно в полтора
// раза быстрее, чтобы разница между кирками чувствовалась в числе ударов.
export const TOOL_SPEED = [2, 3, 4.5, 6.5, 9.5];
export const toolSpeed = (tier) => TOOL_SPEED[tier] ?? TOOL_SPEED[TOOL_SPEED.length - 1];

// Порода, в которой лежит всё на высоте y (у руды цвет основы — по ней).
export const rockAt = (y) => (y < ABYSS_Y ? B.ABYSS : y < DEEP_Y ? B.DEEPSTONE : B.STONE);
