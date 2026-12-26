import { ITEMS, RECIPES, RETIRED, AMMO, AMMO_ORDER, recipeOf, CHEST_CELLS, chestFits, chestRoom } from './items.js';
import { RECYCLE, makeInst, rollGrade, stationU, mod, magCap, gstat, wear, broken, spent } from './quality.js';

// Завод: машины, поставленные в мире, и то, что по ним движется. Симуляция идёт шагами по STEP секунд (10 Гц),
// не зависит от частоты кадров и от случая вне своего генератора — один и тот же завод при одном и том же
// сохранении считается одинаково (это пригодится и для досчёта после выхода из игры, и для кооператива).
// Модуль не знает ни о three.js, ни о мире: всё, что ему нужно снаружи, даёт host:
//   chest(x, y, z)   — сундук в этой клетке ({ items: [[предмет, сколько]…], gear: [вещи] }) или null;
//   findOre(x, y, z) — блоки руды под буром, от ближних к дальним: [[x, y, z, предмет]…] (пустой список —
//                      руды нет) | undefined, если мир там не загружен;
//   dig(x, y, z)     — блок руды выработан (становится пустой породой); false — мир там не загружен.
//
// Бур помнит, что под ним лежит (vein), поэтому работает и тогда, когда игрок далеко и мир вокруг бура выгружен:
// выработанные блоки копятся в digs и превращаются в породу, когда мир там снова появится. Сколько руды осталось
// в начатом блоке, записано не в буре, а в заводе (part): переставив бур, блок не «перезарядить».
//
// Машина — запись { kind, x, y, z, d — куда выдаёт (0..3: +x, -x, +z, -z), g, fx — грейд и свойства изделия,
// из которого её поставили, … }. У каждой свой набор полей:
//   belt      — items: [{ id, q — вещь или null, p — где на клетке, 0..1 }], от переднего к заднему;
//   lift      — вертикальная труба: items: [{ id, q, p, v }], v — куда едет: 1 вверх, −1 вниз, 0 — насквозь (труба
//               в одну клетку). Столб труб не имеет ни входа, ни выхода: что вошло у одного конца, выйдет у другого;
//   loader    — перекладывает из клетки позади себя в клетку перед собой;
//   splitter  — items: до двух предметов внутри; раздаёт вперёд, влево и вправо по очереди (turn — куда был прошлый);
//   boiler    — in: топливо, burn — сколько секунд ещё горит; крутит машины вокруг себя;
//   drill     — bit — коронка (вещь), ore — что добывать, left — сколько ещё даст текущий блок;
//   splitter  — items, turn — какой выход был последним; filt — [[id…], [id…], [id…]] — что пускать вперёд, влево и
//               вправо (нет записи — всё на все выходы); seen — что через него недавно проходило (для меню);
//   станок    — rec — выбранный рецепт (−1 — любой подходящий), in — сырьё, cur и t — что делается и сколько
//               уже сделано, out — готовое: [{ id, n } или { q }];
//   recycler  — maxG — до какого грейда переплавлять (выше — пропускает дальше как есть);
//   magloader — mags — магазины в работе, in — патроны.
// Статус st — одно слово для лампы на машине и строки в меню: work | wait | full | stock | nopower | emp | nobit | noore | sealed | far.
//
// Как машины снабжаются. Готовое машина выкладывает в клетку перед собой: на ленту, в сундук, в другую машину.
// Сырьё берёт сама из любого сундука, который её касается (и из того, что перед ней) — только то, что ей
// нужно, и не больше своего буфера. Поэтому простейший завод — сундук, вокруг которого стоят машины лицом
// к нему. Чтобы одна машина не перевела всё сырьё в один продукт, она останавливается, когда в сундуке перед
// ней уже лежит keep штук этого продукта (в режиме «любой рецепт» — берётся за следующий).

export const STEP = 0.1;

export const FCFG = {
  beltSpeed: 1.6,      // клеток в секунду
  beltGap: 0.25,       // предметы на ленте не ближе этого друг к другу (4 на клетку)
  sideList: 4,         // сколько видов вещей можно задать одному выходу разветвителя
  loaderEvery: 0.4,    // загрузчик переносит предмет раз в столько секунд
  outEvery: 0.2,       // машина выкладывает готовое по одному предмету раз в столько секунд
  bufMul: 3,           // во входном буфере помещается столько партий сырья
  outCap: 24,          // больше этого готового машина не держит — встаёт
  boilerRange: 10,     // котёл и опора ЛЭП питают машины не дальше этого по каждой оси
  pylonLink: 16,       // опора соединяется с котлом или другой опорой не дальше этого по каждой оси
  boilerPower: 6,      // столько машин разом (× грейд котла)
  // источники питания: power — сколько машин тянет (× грейд), only — жжёт только это топливо (иначе любое)
  sources: { boiler: { power: 6 }, generator: { power: 24, only: 'fuel' } },
  // турель: range — как далеко бьёт, every — пауза между выстрелами, ammo — сколько патронов держит,
  // spread — разброс, рад; питание ей не нужно
  turret: { range: 26, every: 0.45, ammo: 120, spread: 0.02, dmg: 1 },
  onlyList: 4,         // сколько видов вещей можно задать загрузчику
  fuelTime: 5,         // секунд работы котла на единицу топлива (уголь — 8 единиц)
  drillTime: 5,        // секунд на единицу руды (÷ скорость коронки и грейд бура)
  drillYield: 100,     // столько руды бур берёт с одного блока — рука берёт одну
  drillDepth: 24, drillSide: 2,   // бур достаёт на столько блоков вниз и в стороны (5 × 5 колонок)
  // виды буров: глубокий достаёт дальше вниз и шире (7 × 7 колонок) — до богатых залежей с поверхности
  drills: { drill: { side: 2, depth: 24 }, deepdrill: { side: 3, depth: 48 } },
  farmTime: 12,        // секунд на бревно в теплице
  recycleTime: 3,
  magRound: 0.15,      // секунд на патрон в набивщике
  keep: [60, 120, 240, 0, 30],   // сколько продукта держать в сундуке впереди (0 — без предела); первое — по умолчанию
  stealEvery: 1.5,
  show: 26,            // груз на лентах и лампы машин рисуются не дальше этого от игрока, м
  icons: 12,           // значки груза (а не одни коробочки) — не дальше этого, м
};

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const key = (x, y, z) => `${x},${y},${z}`;

// ------------------------------------------------------------------ рецепты машин

const mr = (out, time, at = null) => {
  const r = RECIPES.find((q) => q.out === out && (!at || q.at === at));
  if (!r) throw new Error('no recipe for ' + out);
  return { out, n: r.n, ins: r.ins, time };
};
const ORE_METALS = ['copper', 'lead', 'iron', 'zinc'];

// Что умеет конструктор: группы рецептов. Машина делает один выбранный рецепт своей группы; пока он не выбран —
// ждёт (rec = -1). Последняя группа — не рецепты, а набивка магазинов патронами.
// В какую из первых групп конструктора идут поздние рецепты (детали оружия — в PARTS сами).
const LATE_GRP = { sheet_tin: 'press', filter_case: 'press', rod_steel: 'press', core_steel: 'press', bullet_ap: 'press', round_ap: 'ammo', grenade: 'ammo',
  arrow_wood: 'ammo', arrow_stone: 'ammo', arrow_iron: 'ammo', arrow_steel: 'ammo', arrow_ap: 'ammo', arrow_blast: 'ammo',
  core_tungsten: 'press', bullet_t: 'press', round_t: 'ammo', arrow_t: 'ammo', smokeless: 'powder' };
const GROUPS = [
  { id: 'crush', name: 'CRUSH', hint: 'Crushed ore smelts into twice the metal', 
    // src.plan — дробление открывает чертёж из бункера (PLANS.crush): до него конструктор этих рецептов не показывает
    make: ORE_METALS.map((m) => ({ out: 'crushed_' + m, n: 2, ins: [['ore_' + m, 1]], time: 2, src: { plan: 'crush' } })) },
  { id: 'press', name: 'PRESS', hint: 'Sheets, cases, bullets and gears',
    make: [mr('sheet_copper', 2), mr('sheet_brass', 2), mr('case_copper', 2), mr('case_brass', 2), mr('bullet_lead', 2), mr('bullet_fmj', 2), mr('gear_iron', 2), mr('plate_steel', 3)] },
  { id: 'powder', name: 'POWDER', hint: 'Saltpeter, sulfur and charcoal into powder', make: [mr('powder', 3)] },
  { id: 'ammo', name: 'AMMO', hint: 'Primers and finished rounds', make: [mr('primer', 2), mr('round_lead', 3), mr('round_fmj', 3)] },
  { id: 'parts', name: 'PARTS', hint: 'Gun parts, magazines and drill bits; the grade of the constructor sets their grade odds',
    make: RECIPES.filter((r) => !r.late && ((r.at === 'gunbench' && ITEMS[r.out].inst) || ITEMS[r.out].kind === 'bit')).map((r) => ({ out: r.out, n: r.n, ins: r.ins, time: 8 })) },
  { id: 'mags', name: 'LOAD MAGS', hint: 'Empty magazines and rounds in, loaded magazines out', make: [] },
];
// Всё остальное, что игрок делает руками и на станках (кроме плавки — она у печи), конструктор тоже умеет:
// рецепты разложены по группам. Новые группы — только в конец: машина помнит рецепт по его номеру в общем списке.
{
  const made = new Set(GROUPS.flatMap((g) => g.make.map((r) => r.out)));
  const more = {
    tools: { id: 'tools', name: 'TOOLS', hint: 'Pickaxes, axes and knives; the grade of the constructor sets their grade odds', make: [] },
    armor: { id: 'armor', name: 'ARMOR', hint: 'Helmets and vests; the grade of the constructor sets their grade odds', make: [] },
    goods: { id: 'goods', name: 'SUPPLIES', hint: 'Planks, sticks, string, cloth, bandages, torches and lanterns', make: [] },
    blocks: { id: 'blocks', name: 'BLOCKS', hint: 'Building blocks, stairs, doors and furniture', make: [] },
  };
  // рецепты, которых больше нет (станки и сундуки строят на вкладке BUILD), держат своё место в списке, чтобы
  // номера остальных не сдвинулись: конструктор их не показывает и не делает (gone)
  for (const r of [...RECIPES, ...RETIRED].sort((a, b) => a.id - b.id)) {
    if (r.fuel) continue;
    if (made.has(r.out)) {
      // другой рецепт вещи из первых групп (по чертежу) — в ту же группу, со временем прежнего
      if (r.late) { const g = GROUPS.find((q) => q.make.some((o) => o.out === r.out)); g.make.push({ out: r.out, n: r.n, ins: r.ins, time: g.make.find((o) => o.out === r.out).time, src: r, late: true }); }
      continue;
    }
    const it = ITEMS[r.out];
    // поздние рецепты могут лечь и в первые группы: в общем списке они всё равно стоят в конце
    const lg = r.late ? LATE_GRP[r.out] || (r.at === 'gunbench' && it.inst ? 'parts' : null) : null;
    if (lg) { GROUPS.find((q) => q.id === lg).make.push({ out: r.out, n: r.n, ins: r.ins, time: lg === 'parts' ? 8 : lg === 'ammo' ? 3 : 2, src: r, late: true }); continue; }
    const g = r.cat === 'tool' || r.cat === 'weapon' ? 'tools' : r.cat === 'armor' ? 'armor' : r.cat === 'mat' || it.kind === 'light' || r.out === 'planks' ? 'goods' : 'blocks';
    more[g].make.push({ out: r.out, n: r.n, ins: r.ins, time: it.inst ? 8 : 2, src: r, late: !!r.late, gone: !!r.gone });
  }
  GROUPS.push(...Object.values(more));
}
// Прежние виды машин, которые стали группами конструктора (для старых сохранений).
const OLD_GROUP = { crusher: 'crush', press: 'press', mill: 'powder', cartridge: 'ammo', partsmith: 'parts', magloader: 'mags' };

export const MACHINES = {
  belt: { name: 'Conveyor', hint: 'Carries things the way it points; turns and steps up or down by itself. A conveyor that ends on the roof of a machine or a chest drops its load into it — the way in when every side is taken' },
  loader: { name: 'Loader', hint: 'Takes things out of the chest or machine behind it and puts them on the belt, chest or machine in front. A belt cannot take from a chest by itself — a loader does that' },
  splitter: { name: 'Splitter', hint: 'Deals what comes in to the front, the left and the right in turn — to belts, chests and machines that take it. Give an output a list and only those things go there; everything else is dealt among the outputs without a list' },
  boiler: { name: 'Steam boiler', hint: `Burns fuel and powers up to ${FCFG.boilerPower} machines within ${FCFG.boilerRange} blocks of itself or of any pylon linked to it` },
  pylon: { name: 'Power pylon', hint: `Carries the power of boilers: links to boilers and other pylons within ${FCFG.pylonLink} blocks and feeds machines within ${FCFG.boilerRange} blocks of itself` },
  lift: { name: 'Vertical conveyor', hint: 'A pipe with no front or back. Stack them into a column: what a belt or a machine pushes in at one end rides to the other end and leaves there — onto a belt that leads away, or into a chest or machine beside or beyond it. Works up and down, even both at once. A single pipe on the roof of a machine drops what a belt brings into the machine' },
  drill: { name: 'Drill', power: true, hint: `Drills the ground under itself: an area of ${FCFG.drillSide * 2 + 1} × ${FCFG.drillSide * 2 + 1} blocks (${FCFG.drillSide} to each side) down to ${FCFG.drillDepth} blocks below it, block by block from the top, ${FCFG.drillYield} ore from every ore block. Drills the one ore you choose, also while you are far from it; needs a drill bit — a worn-out bit stays inside until you take it, or leaves with the ore: your choice in its menu` },
  smelter: { name: 'Auto furnace', power: true, hint: 'Smelts what arrives; the boiler is its fire',
    make: [...ORE_METALS.map((m) => ({ out: 'ingot_' + m, n: 1, ins: [['crushed_' + m, 1]], time: 3 })),
      ...ORE_METALS.map((m) => ({ out: 'ingot_' + m, n: 1, ins: [['ore_' + m, 1]], time: 3 })),
      { out: 'ingot_iron', n: 1, ins: [['scrap', 2]], time: 3 }, mr('charcoal', 3), mr('ingot_brass', 5), mr('ingot_steel', 5), mr('glass', 3), mr('brick', 3),
      // новое — только в конец: печь помнит начатую плавку по номеру
      mr('ingot_tin', 3), mr('fuel', 4), mr('lubricant', 4), mr('plastic', 4),
      // стадия 5
      mr('ingot_aluminum', 5), mr('lens', 5), mr('powder_tungsten', 5), mr('blank_tungsten', 6), mr('acid_nitric', 4)] },
  maker: { name: 'Constructor', power: true, hint: 'Makes what you choose in its menu',
    groups: GROUPS.map((g) => ({ id: g.id, name: g.name, hint: g.hint })),
    // поздние рецепты (late) — в самом конце общего списка: номера прежних не сдвигаются
    // и стоят там в том порядке, в каком рецепты заведены
    make: [false, true].flatMap((late) => GROUPS.flatMap((g) => g.make.filter((r) => !!r.late === late).map((r) => ({ ...r, grp: g.id }))).sort((a, b) => (late ? a.src.id - b.src.id : 0))) },
  recycler: { name: 'Recycler', power: true, hint: `Melts things of the chosen grade and below for ${Math.round(RECYCLE * 100)}% of their metal; better ones pass through` },
  deepdrill: { name: 'Deep drill', power: true, hint: `Drills the ground under itself: an area of ${FCFG.drills.deepdrill.side * 2 + 1} × ${FCFG.drills.deepdrill.side * 2 + 1} blocks (${FCFG.drills.deepdrill.side} to each side) down to ${FCFG.drills.deepdrill.depth} blocks below it — from the surface it gets to the rich lodes that lie deep; the mother lodes under 30 m it reaches only from a gallery. ${FCFG.drillYield} ore from every ore block; drills the one ore you choose; needs a drill bit` },
  generator: { name: 'Generator', hint: `Burns fuel canisters and powers up to ${FCFG.sources.generator.power} machines — four boilers in one block. Joins the same network: boilers, generators and pylons add up` },
  turret: { name: 'Turret', hint: `Shoots machines that come within ${FCFG.turret.range} blocks and in its sight, with the rounds you feed it — by hand, from a chest beside it or by belt; the best rounds first. Needs no power. A sorting loader or splitter keeps the wrong rounds out` },
  farm: { name: 'Greenhouse', power: true, hint: 'Grows wood under lamps, anywhere, with no input: logs for charcoal, planks and plant fiber',
    make: [{ out: 'log', n: 1, ins: [], time: FCFG.farmTime }] },
  // воздушный купол: завод его не считает — что он делает с игроком, решает игра (Game.domeAt, blocks.js ENV.dome)
  dome: { name: 'Air dome', hint: 'Keeps a bubble of clean, dry air around itself: inside it the air of the marshes does no harm and spends no filter, nothing rusts and the acid water does not burn. Needs no power and no fuel; a better grade covers more' },
};
// Берёт ли t груз сверху — с ленты, что кончается на его крыше, или из трубы над ним: машины и сундуки, но не
// сам транспорт (лента над лентой — два этажа линии, они не смешиваются).
export const takesTop = (t) => !!t && t.kind !== 'belt' && t.kind !== 'lift' && t.kind !== 'splitter' && t.kind !== 'loader' && t.kind !== 'pylon' && t.kind !== 'dome';
// Бур ли это (обычный или глубокий): его размах, иначе undefined.
const drillOf = (e) => FCFG.drills[e.kind];
for (const [id, m] of Object.entries(MACHINES)) {
  m.id = id;
  // полуфабрикаты: то, что машина делает и сама же потребляет
  // (у конструктора — в пределах одной группы: гильза пресса не полуфабрикат оттого, что её берёт патронная группа)
  if (m.make) m.mid = new Set(m.make.filter((p) => !p.gone && m.make.some((r) => !r.gone && r.grp === p.grp && r.ins.some(([i]) => i === p.out))).map((p) => p.out));
}
const MAKER = MACHINES.maker, NONE = [];
MAKER.by = Object.fromEntries(GROUPS.map((g) => [g.id, MAKER.make.filter((r) => r.grp === g.id)]));
const loadsMags = (e) => e.kind === 'maker' && e.grp === 'mags';

const isAmmo = (id) => !!AMMO[id];
// Источник питания (котёл, генератор): его запись из FCFG.sources или undefined.
const srcOf = (e) => FCFG.sources[e.kind];
const srcPower = (e) => Math.round(FCFG.sources[e.kind].power * gstat(e) * mod(e, 'power'));
const fuelOf = (id) => ITEMS[id]?.fuel || 0;

// Генератор случайных чисел с состоянием в одном числе (mulberry32).
function rnd(f) {
  let t = (f.seed = (f.seed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export class Factory {
  constructor(host) {
    this.host = host;
    this.ents = new Map();
    this.seed = 12345;
    this.acc = 0;
    this.digs = [];         // выработанные блоки, которые ещё не удалось убрать из мира: [x, y, z]
    this.part = {};         // начатые блоки руды: «x,y,z» → сколько в нём осталось
    this.spare = {};        // грейды разобранных машин: вид → [{ g, fx }] — их получит следующая машина этого вида
    this.tick = 0;
    this.topo = 0;          // растёт, когда машины ставят и сносят: по нему пересчитываются котлы рядом
    this.rnd = () => rnd(this);
  }

  get(x, y, z) { return this.ents.get(key(x, y, z)) || null; }

  // Поставить машину. inst — вещь, из которой она поставлена (грейд и свойства остаются за машиной).
  add(kind, x, y, z, d, inst = null) {
    const e = { kind, x, y, z, d, g: inst?.g || 0, fx: inst?.fx ? [...inst.fx] : [], st: 'wait', keep: FCFG.keep[0] };
    if (kind === 'belt' || kind === 'lift') e.items = [];
    else if (kind === 'pylon') e.st = 'wait';
    else if (kind === 'loader') e.t = 0;
    else if (kind === 'splitter') { e.items = []; e.turn = 0; }
    else if (FCFG.sources[kind]) { e.in = {}; e.burn = 0; e.load = 0; e.used = 0; }
    else if (kind === 'turret') { e.in = {}; e.t = 0; e.yaw = 0; e.shots = 0; }
    else if (kind === 'dome') e.st = 'work';
    else {
      e.out = []; e.ot = 0; e.t = 0;
      if (FCFG.drills[kind]) { e.bit = null; e.ore = null; e.left = 0; e.tgt = null; e.scan = 0; e.found = undefined; e.vein = null; e.keepBit = true; e.spent = []; }
      else if (kind === 'recycler') { e.maxG = 0; e.inq = []; }
      else if (kind === 'maker') { e.grp = null; e.rec = -1; e.in = {}; e.cur = -1; e.mags = []; }
      else { e.rec = MACHINES[kind].make.length === 1 ? 0 : -1; e.in = {}; e.cur = -1; }
    }
    this.ents.set(key(x, y, z), e);
    this.topo++;
    return e;
  }

  // Снести машину. Возвращает её и всё, что в ней было: { e, stacks: [[предмет, сколько]], gear: [вещи] }.
  remove(x, y, z) {
    const k = key(x, y, z), e = this.ents.get(k);
    if (!e) return null;
    this.ents.delete(k);
    this.topo++;
    return { e, ...this.contents(e) };
  }

  contents(e) {
    const stacks = new Map(), gear = [];
    const add = (id, n) => { if (n > 0) stacks.set(id, (stacks.get(id) || 0) + n); };
    for (const it of e.items || []) { if (it.q) gear.push(it.q); else add(it.id, 1); }
    for (const [id, n] of Object.entries(e.in || {})) add(id, n);
    for (const o of e.out || []) { if (o.q) gear.push(o.q); else add(o.id, o.n); }
    if (e.cur >= 0) for (const [id, n] of MACHINES[e.kind].make[e.cur].ins) add(id, n);
    if (e.bit) gear.push(e.bit);
    for (const q of e.spent || []) gear.push(q);
    for (const q of e.inq || []) gear.push(q);
    for (const q of e.mags || []) gear.push(q);
    return { stacks: [...stacks], gear };
  }

  // ------------------------------------------------------------------ кто что принимает

  // Клетка-сосед: машина или сундук ({ kind: 'chest', c }) или null.
  at(x, y, z) {
    const e = this.ents.get(key(x, y, z));
    if (e) return e;
    const c = this.host.chest(x, y, z);
    return c ? { kind: 'chest', c } : null;
  }

  // Куда машина выдаёт: клетка перед ней; лента ещё и поднимается или спускается на блок, если впереди пусто.
  front(e) {
    const [dx, dz] = DIRS[e.d], x = e.x + dx, z = e.z + dz;
    let t = this.at(x, e.y, z);
    if (!t && e.kind === 'belt') {
      // лента, которая кончается на крыше машины или сундука, сбрасывает груз в них: вход сверху — четвёртый,
      // когда бока заняты. Лента, что идёт по крыше дальше (впереди есть кому принять), — просто мост
      const under = this.at(e.x, e.y - 1, e.z);
      if (takesTop(under)) return under;
      t = this.ents.get(key(x, e.y + 1, z)) || this.ents.get(key(x, e.y - 1, z)) || null;
    }
    // лента навстречу ничего не примет
    if (t && t.kind === 'belt' && t.d === (e.d ^ 1)) return null;
    return t;
  }

  // Какие рецепты станок сейчас готов делать: выбранный или все.
  recipes(e) {
    const all = MACHINES[e.kind].make;
    if (e.rec >= 0) return [all[e.rec]];
    return e.kind === 'maker' ? NONE : all;      // конструктор без выбранного рецепта ничего не берёт и не делает
  }

  // Сколько предмета id станок согласен держать во входном буфере (0 — не нужен вовсе).
  cap(e, id) {
    let need = 0;
    for (const r of this.recipes(e)) for (const [i, n] of r.ins) if (i === id) need = Math.max(need, n);
    return need ? Math.max(6, need * FCFG.bufMul) : 0;
  }

  // Примет ли t одну штуку предмета id (или вещь q).
  accepts(t, id, q = null, from = null) {
    if (!t) return false;
    switch (t.kind) {
      case 'chest': {
        // сундук — ячейки со стопками (items.js). Предел lim ставит игрок в меню сундука: автоматика заполняет
        // только первые lim ячеек — не докладывает в стопку за пределом и новую ячейку за ним не занимает.
        const c = t.c, lim = c.lim > 0 ? Math.min(c.lim, CHEST_CELLS) : CHEST_CELLS;
        // сундук с разделами (c.sec) считает по-своему: у вида должен быть раздел, а в разделе — место
        return q ? chestFits(c, q, lim) : chestRoom(c, id, lim) > 0;
      }
      case 'belt': return t.items.length < 4 && (!t.items.length || t.items[t.items.length - 1].p >= FCFG.beltGap);
      case 'lift': {
        // встречные потоки друг другу не мешают: место считается только среди едущих в ту же сторону
        const v = this.liftDir(t, from);
        let n = 0, last = null;
        for (const it of t.items) if ((it.v ?? 1) === v) { n++; last = it; }
        return n < 4 && (!last || last.p >= FCFG.beltGap);
      }
      case 'pylon': case 'dome': return false;
      case 'boiler': return !q && fuelOf(id) > 0 && (t.in[id] || 0) < 16;
      case 'generator': return !q && id === FCFG.sources.generator.only && (t.in[id] || 0) < 16;
      case 'turret': { if (q || !isAmmo(id)) return false; let n = 0; for (const k of Object.keys(t.in)) n += t.in[k]; return n < FCFG.turret.ammo; }
      case 'drill': case 'deepdrill': return !!q && ITEMS[id].kind === 'bit' && !t.bit;
      case 'recycler': return !!q && !q.parts && t.inq.length < 4;
      case 'loader': return false;
      case 'splitter': return t.items.length < 2;
      default:
        if (loadsMags(t)) return q ? ITEMS[id].kind === 'mag' && t.mags.length < 4 : isAmmo(id) && (t.in[id] || 0) < 60;
        return !q && (t.in[id] || 0) < this.cap(t, id);
    }
  }

  insert(t, id, q = null, from = null) {
    switch (t.kind) {
      case 'chest': {
        const c = t.c;
        if (q) c.gear.push(q);
        else { const s = c.items.find((o) => o[0] === id); if (s) s[1]++; else c.items.push([id, 1]); }
        break;
      }
      case 'belt': case 'splitter': t.items.push({ id, q, p: 0 }); break;
      case 'lift': t.items.push({ id, q, p: 0, v: this.liftDir(t, from) }); break;
      case 'drill': case 'deepdrill': t.bit = q; break;
      case 'recycler': t.inq.push(q); break;
      default: if (q) t.mags.push(q); else t.in[id] = (t.in[id] || 0) + 1;
    }
  }

  // Взять из s одну штуку того, что годится (ok(id, q)): из готового у машины, из сундука — что угодно.
  pull(s, ok) {
    if (!s) return null;
    if (s.kind === 'chest') {
      const c = s.c;
      for (let i = 0; i < c.items.length; i++) {
        const it = c.items[i];
        if (!ok(it[0], null)) continue;
        if (--it[1] <= 0) c.items.splice(i, 1);
        return { id: it[0], q: null };
      }
      for (let i = 0; i < c.gear.length; i++) if (ok(c.gear[i].id, c.gear[i])) return { id: c.gear[i].id, q: c.gear.splice(i, 1)[0] };
      return null;
    }
    if (!s.out) return null;
    for (let i = 0; i < s.out.length; i++) {
      const o = s.out[i];
      if (o.q) { if (ok(o.q.id, o.q)) { s.out.splice(i, 1); return { id: o.q.id, q: o.q }; } continue; }
      if (!ok(o.id, null)) continue;
      if (--o.n <= 0) s.out.splice(i, 1);
      return { id: o.id, q: null };
    }
    return null;
  }

  outCount(e) { let n = 0; for (const o of e.out) n += o.q ? 1 : o.n; return n; }

  // Сколько предмета id уже лежит в сундуке перед машиной (0, если там не сундук).
  stock(e, id) {
    const [dx, dz] = DIRS[e.d], c = this.host.chest(e.x + dx, e.y, e.z + dz);
    if (!c) return 0;
    if (ITEMS[id].inst) { let n = 0; for (const q of c.gear) if (q.id === id) n++; return n; }
    const s = c.items.find((o) => o[0] === id);
    return s ? s[1] : 0;
  }

  // Хватит ли уже продукта id впереди. Полуфабрикат, который эта же машина сама и потребляет (капсюль у
  // патронного станка, лист у пресса), ограничен всегда — иначе он съест всё сырьё.
  enough(e, id) {
    const keep = e.keep || (MACHINES[e.kind].mid?.has(id) ? FCFG.keep[0] : 0);
    return keep > 0 && this.stock(e, id) >= keep;
  }

  // Из сундука машина не берёт вещь, которую сама же туда и положит обратно: полный магазин, стёртую коронку,
  // вещь грейдом выше того, что велено плавить.
  wants(e, q) {
    if (!q) return true;
    if (loadsMags(e)) return (q.n || 0) < magCap(q, ITEMS[q.id]);
    if (e.kind === 'recycler') return q.g <= e.maxG;
    if (drillOf(e)) return !broken(q);
    return true;
  }

  // Машина сама берёт из сундуков вокруг то, что ей нужно: по одной штуке за шаг.
  feed(e) {
    for (const [dx, dz] of DIRS) {
      const c = this.host.chest(e.x + dx, e.y, e.z + dz);
      if (!c || (!c.items.length && !c.gear.length)) continue;
      const got = this.pull({ kind: 'chest', c }, (id, q) => this.accepts(e, id, q) && this.wants(e, q));
      if (got) { this.insert(e, got.id, got.q); return true; }
    }
    return false;
  }

  give(e, id, n) {
    const last = e.out[e.out.length - 1];
    if (last && !last.q && last.id === id) last.n += n; else e.out.push({ id, n });
    e.made = (e.made || 0) + n;
  }

  // ------------------------------------------------------------------ пар

  // Сети питания. Узлы — котлы и опоры ЛЭП; два узла соединены, если стоят не дальше FCFG.pylonLink по каждой
  // оси. Сеть — связный набор узлов; её мощность — сумма её котлов. Заодно собирает провода для показа: остов
  // сети из самых коротких связей (и только те, где хоть один конец — опора).
  nets() {
    if (this._nt === this.topo) return;
    this._nt = this.topo;
    const nodes = this.nodes = [], L = FCFG.pylonLink;
    for (const e of this.ents.values()) if (srcOf(e) || e.kind === 'pylon') nodes.push(e);
    const par = nodes.map((_, i) => i);
    const find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    const pairs = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j], dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        if (Math.abs(dx) <= L && Math.abs(dy) <= L && Math.abs(dz) <= L) pairs.push([dx * dx + dy * dy + dz * dz, i, j]);
      }
    }
    pairs.sort((p, q) => p[0] - q[0]);
    this.wires = [];
    for (const [, i, j] of pairs) {
      const a = find(i), b = find(j);
      if (a === b) continue;
      par[a] = b;
      if (nodes[i].kind === 'pylon' || nodes[j].kind === 'pylon') this.wires.push([nodes[i], nodes[j]]);
    }
    this.netB = [];
    nodes.forEach((e, i) => { e._net = find(i); (this.netB[e._net] ||= []); });
    for (const e of nodes) if (srcOf(e)) this.netB[e._net].push(e);
  }

  // Котлы, от которых машина может питаться: все котлы сетей, чей узел (котёл или опора) стоит не дальше
  // FCFG.boilerRange от неё.
  boilers(e) {
    if (e._topo === this.topo) return e._b;
    e._topo = this.topo;
    e._b = this.reach(e.x, e.y, e.z);
    return e._b;
  }

  reach(x, y, z) {
    this.nets();
    const R = FCFG.boilerRange, out = [], seen = new Set();
    for (const n of this.nodes) {
      if (seen.has(n._net) || Math.abs(n.x - x) > R || Math.abs(n.y - y) > R || Math.abs(n.z - z) > R) continue;
      seen.add(n._net);
      for (const b of this.netB[n._net]) out.push(b);
    }
    return out;
  }

  // Есть ли в точке питание: 0 — узлов рядом нет, 1 — есть узел, но в его сети нет котла, 2 — есть котёл.
  // link — мерить дальностью связи опор (для самой опоры), а не дальностью питания.
  powerAt(x, y, z, link = false) {
    this.nets();
    const R = link ? FCFG.pylonLink : FCFG.boilerRange;
    let best = 0;
    for (const n of this.nodes) {
      if (Math.abs(n.x - x) > R || Math.abs(n.y - y) > R || Math.abs(n.z - z) > R) continue;
      best = Math.max(best, this.netB[n._net].length ? 2 : 1);
    }
    return best;
  }

  // Сеть котла или опоры одной строкой чисел: котлов, сколько машин они тянут и сколько могут.
  netInfo(e) {
    this.nets();
    const bs = this.netB[e._net] || [];
    let load = 0, cap = 0;
    for (const b of bs) { load += b.last || 0; cap += srcPower(b); }
    return { boilers: bs.length, pylons: this.nodes.filter((n) => n._net === e._net && n.kind === 'pylon').length, load, cap };
  }

  // Есть ли машине пар на этот шаг. Котёл, которому нечем гореть, сам берёт топливо из своего запаса.
  power(e) {
    if (this.jammed(e)) return false;
    for (const b of this.boilers(e)) {
      if (b.load >= srcPower(b)) continue;
      if (b.burn <= 0 && !this.ignite(b)) continue;
      b.load++;
      return true;
    }
    return false;
  }

  ignite(b) {
    let best = null;
    for (const id of Object.keys(b.in)) if (b.in[id] > 0 && (!best || fuelOf(id) > fuelOf(best))) best = id;
    if (!best) return false;
    if (!(this.rnd() < mod(b, 'thrift'))) b.in[best]--;
    b.burn += fuelOf(best) * FCFG.fuelTime / mod(b, 'fuel');      // «экономный» котёл горит на том же топливе вдвое дольше
    b.used += fuelOf(best);
    return true;
  }

  // ------------------------------------------------------------------ шаг

  // dt — прошло секунд. Завод считается, только пока идёт игра: время, когда игрок вышел, для него не идёт.
  // Импульс: всё, что питается от котла, в радиусе r от (x, y, z) стоит sec секунд.
  jam(x, y, z, r, sec) { this.jamAt = { x, y, z, r, t: sec }; }

  jammed(e) {
    const j = this.jamAt;
    return !!j && j.t > 0 && Math.hypot(e.x + 0.5 - j.x, e.y + 0.5 - j.y, e.z + 0.5 - j.z) < j.r;
  }

  update(dt) {
    if (this.jamAt && (this.jamAt.t -= dt) <= 0) this.jamAt = null;
    this.acc = Math.min(this.acc + dt, STEP * 5);
    while (this.acc >= STEP) { this.acc -= STEP; this.step(); }
  }

  step() {
    this.tick++;
    if (this.digs.length && this.tick % 50 === 0) this.flush();
    for (const e of this.ents.values()) {
      switch (e.kind) {
        case 'belt': this.stepBelt(e); break;
        case 'lift': this.stepLift(e); break;
        case 'pylon': this.stepPylon(e); break;
        case 'dome': break;
        case 'loader': this.stepLoader(e); break;
        case 'splitter': this.stepSplitter(e); break;
        case 'boiler': case 'generator': this.stepBoiler(e); break;
        case 'turret': this.stepTurret(e); break;
        case 'drill': case 'deepdrill': this.stepDrill(e); break;
        case 'recycler': this.stepRecycler(e); break;
        case 'maker':
          if (!e.grp) { this.pushOut(e); e.st = 'norec'; } else if (e.grp === 'mags') this.stepMags(e); else this.stepMaker(e);
          break;
        default: this.stepMaker(e);
      }
    }
  }

  stepBelt(e) {
    const its = e.items;
    if (!its.length) return;
    const v = FCFG.beltSpeed * STEP;
    let lim = 1;
    for (let i = 0; i < its.length; i++) {
      const it = its[i];
      it._o = it.p;                    // где был шаг назад: по этому груз рисуется плавно
      it.p = Math.min(it.p + v, lim);
      lim = it.p - FCFG.beltGap;
    }
    const head = its[0];
    if (head.p >= 1) {
      const t = this.front(e);
      if (t && this.accepts(t, head.id, head.q, e)) { its.shift(); this.insert(t, head.id, head.q, e); }
    }
  }

  // ---- вертикальная труба

  // Концы столба труб, в котором стоит t: [нижняя, верхняя] высота.
  liftEnds(t) {
    if (t._ct !== this.topo) {
      let y0 = t.y, y1 = t.y;
      while (this.ents.get(key(t.x, y0 - 1, t.z))?.kind === 'lift') y0--;
      while (this.ents.get(key(t.x, y1 + 1, t.z))?.kind === 'lift') y1++;
      t._ct = this.topo; t._y0 = y0; t._y1 = y1;
    }
    return [t._y0, t._y1];
  }

  // Куда поедет то, что входит в трубу t из from: из трубы снизу или сверху — дальше в ту же сторону; сбоку —
  // к дальнему концу столба (вошло внизу — вверх, вошло наверху — вниз); труба в одну клетку пропускает насквозь.
  liftDir(t, from) {
    if (from && from.x === t.x && from.z === t.z && from.y !== undefined && from.y !== t.y) return t.y > from.y ? 1 : -1;
    const [y0, y1] = this.liftEnds(t);
    if (y0 === y1) return 0;
    return y1 - t.y >= t.y - y0 ? 1 : -1;
  }

  // Выдаёт ли сосед t в клетку e (тогда он вход, а не выход): лента или машина, смотрящая в неё.
  feeds(t, e) {
    if (t.kind === 'chest' || srcOf(t) || t.kind === 'turret' || t.kind === 'pylon' || t.kind === 'dome' || t.kind === 'lift') return false;
    const [dx, dz] = DIRS[t.d];
    if (t.kind === 'splitter') return !(t.x - dx === e.x && t.z - dz === e.z);
    return t.x + dx === e.x && t.z + dz === e.z;
  }

  // Кому труба e отдаст то, что доехало до её конца: следующей трубе столба, а у конца столба — тому, кто стоит
  // рядом и берёт (лента, ведущая прочь, сундук, машина; лента может быть и на блок выше или ниже), или тому,
  // кто стоит за концом (сундук под трубой, машина над ней). Несколько выходов чередуются.
  liftOut(e, it, v) {
    if (v) {
      const n = this.ents.get(key(e.x, e.y + v, e.z));
      if (n && n.kind === 'lift') return this.accepts(n, it.id, it.q, e) ? n : null;
    }
    const turn = e.turn || 0;
    // есть кому отдать на своей высоте — ленты ступенькой выше и ниже не в счёт: иначе столб посреди завода
    // раздавал бы груз и на чужие линии у своего подножия
    let flat = false;
    for (let s = 0; s < 4 && !flat; s++) { const t = this.at(e.x + DIRS[s][0], e.y, e.z + DIRS[s][1]); flat = !!t && t.kind !== 'lift' && t.kind !== 'loader' && t.kind !== 'pylon' && !this.feeds(t, e); }
    for (let j = 1; j <= 5; j++) {
      const s = (turn + j) % 5;
      let t;
      if (s === 4) {
        // за концом столба; труба в одну клетку на крыше машины или сундука пропускает груз вниз, в них
        t = v ? this.at(e.x, e.y + v, e.z) : this.at(e.x, e.y - 1, e.z);
        if (!v && !takesTop(t)) continue;
      } else {
        const x = e.x + DIRS[s][0], z = e.z + DIRS[s][1];
        t = this.at(x, e.y, z);
        if (!t && !flat) { t = this.ents.get(key(x, e.y + 1, z)) || this.ents.get(key(x, e.y - 1, z)) || null; if (t && t.kind !== 'belt') t = null; }
      }
      if (!t || t.kind === 'lift' || t.kind === 'loader' || this.feeds(t, e) || !this.accepts(t, it.id, it.q, e)) continue;
      e.turn = s;
      return t;
    }
    return null;
  }

  stepLift(e) {
    const its = e.items;
    if (!its.length) return;
    const sp = FCFG.beltSpeed * STEP, lim = [1, 1, 1];        // предел хода: вниз, насквозь, вверх
    for (const it of its) {
      const v = it.v ?? 1;                                    // в прежних сохранениях лифт вёз только вверх
      it._o = it.p;
      it.p = Math.min(it.p + sp, lim[v + 1]);
      lim[v + 1] = it.p - FCFG.beltGap;
    }
    for (let v = -1; v <= 1; v++) {
      const i = its.findIndex((it) => (it.v ?? 1) === v);
      if (i < 0 || its[i].p < 1) continue;
      const it = its[i], t = this.liftOut(e, it, v);
      if (t) { its.splice(i, 1); this.insert(t, it.id, it.q, e); }
    }
  }

  // Опора: горит зелёным, когда в её сети есть работающий котёл.
  stepPylon(e) {
    this.nets();
    const bs = this.netB[e._net];
    e.st = !bs.length ? 'nopower' : bs.some((b) => b.last > 0) ? 'work' : bs.some((b) => b.st !== 'nofuel') ? 'wait' : 'nofuel';
  }

  stepLoader(e) {
    e.t -= STEP;
    if (e.t > 0) return;
    const [dx, dz] = DIRS[e.d], src = this.at(e.x - dx, e.y, e.z - dz), dst = this.front(e);
    if (!src || !dst || src.kind === 'belt' || src.kind === 'lift') { e.st = 'wait'; return; }
    // загрузчик со списком берёт только названное в нём
    const got = this.pull(src, (id, q) => (!e.only || e.only.includes(id)) && this.accepts(dst, id, q, e));
    if (!got) { e.st = 'wait'; return; }
    this.insert(dst, got.id, got.q, e);
    e.t = FCFG.loaderEvery;
    e.st = 'work';
  }

  // Разветвитель: один предмет за шаг — в следующую по кругу сторону (вперёд, влево, вправо), которая его
  // берёт. Лента, которая сама везёт в разветвитель, выходом не считается. Слияние лент отдельной машины не
  // требует: лента принимает груз и сзади, и с боков.
  stepSplitter(e) {
    const it = e.items[0];
    if (!it) { e.st = 'wait'; return; }
    let fit = false;
    for (let j = 1; j <= 3; j++) {
      const s = (e.turn + j) % 3;
      if (!this.sideOk(e, s, it.id, it.q)) continue;
      fit = true;
      const [x, z] = this.sideCell(e, s), t = this.at(x, e.y, z);
      if (!t || t.kind === 'loader') continue;
      if (t.kind === 'belt' && t.x + DIRS[t.d][0] === e.x && t.z + DIRS[t.d][1] === e.z) continue;
      if (!this.accepts(t, it.id, it.q, e)) continue;
      e.items.shift();
      this.insert(t, it.id, it.q, e);
      e.turn = s;
      e.st = 'work';
      // что проходило — меню предложит это в списки выходов
      const seen = (e.seen ||= []);
      if (!seen.includes(it.id)) { seen.push(it.id); if (seen.length > 8) seen.shift(); }
      return;
    }
    // nofit — вещи нет ни в одном списке, а выходов без списка не осталось
    e.st = fit ? 'full' : 'nofit';
  }

  // То, из чего берёт загрузчик: сундук или машина за его спиной (или null).
  behind(e) { const [dx, dz] = DIRS[e.d]; return this.at(e.x - dx, e.y, e.z - dz); }

  // Клетка у выхода s разветвителя: 0 — вперёд, 1 — влево, 2 — вправо (если смотреть по ходу).
  sideCell(e, s) {
    const [dx, dz] = DIRS[e.d];
    return s === 0 ? [e.x + dx, e.z + dz] : s === 1 ? [e.x + dz, e.z - dx] : [e.x - dz, e.z + dx];
  }

  // Пускает ли выход s вещь id. Вещь, названная в списке хоть одного выхода, идёт только на такие выходы;
  // остальное делится между выходами без списка.
  // Метка грейда (gmin — наименьший грейд для каждого выхода, 0 — без метки): вещь с грейдом идёт на выход с
  // самой высокой меткой, до которой она дотягивает; не дотягивает ни до одной — на выходы без метки. Список
  // вещей важнее метки; стопки (сырьё, патроны) без грейда идут на выходы без метки, пока такие есть.
  sideOk(e, s, id, q = null) {
    const F = e.filt, G = e.gmin;
    if (F && (F[0].includes(id) || F[1].includes(id) || F[2].includes(id))) return F[s].includes(id);
    if (G && !q && G[s] > 0 && G.includes(0)) return false;
    if (G && q) {
      let best = 0;
      for (let k = 0; k < 3; k++) if (G[k] <= (q.g || 0) && G[k] > best) best = G[k];
      if (best > 0) return G[s] === best;
      if (G[s] > 0) return false;
    }
    return !F || !F[s].length;
  }

  // Метка грейда выхода s разветвителя: g — наименьший грейд (0 — снять метку).
  setGrade(e, s, g) {
    const G = (e.gmin ||= [0, 0, 0]);
    G[s] = g;
    if (!G[0] && !G[1] && !G[2]) delete e.gmin;
  }

  // Список загрузчика: только эти вещи он и берёт (пустой — всё подряд).
  setOnly(e, id, on) {
    const a = (e.only ||= []), i = a.indexOf(id);
    if (on ? i >= 0 || a.length >= FCFG.onlyList || !ITEMS[id] : i < 0) return false;
    if (on) a.push(id); else a.splice(i, 1);
    if (!a.length) delete e.only;
    return true;
  }

  // Добавить вещь в список выхода или убрать из него (не больше FCFG.sideList видов на выход).
  setFilter(e, s, id, on) {
    const F = (e.filt ||= [[], [], []]), a = F[s], i = a.indexOf(id);
    if (on ? i >= 0 || a.length >= FCFG.sideList || !ITEMS[id] : i < 0) return false;
    if (on) a.push(id); else a.splice(i, 1);
    if (!F[0].length && !F[1].length && !F[2].length) delete e.filt;
    return true;
  }

  stepBoiler(e) {
    this.feed(e);
    if (e.load > 0) { e.burn = Math.max(0, e.burn - STEP); e.st = 'work'; } else e.st = e.burn > 0 || Object.values(e.in).some((n) => n > 0) ? 'wait' : 'nofuel';
    e.last = e.load;
    e.load = 0;
  }

  // Турель: патроны берёт из сундуков рядом; стреляет ею игра (ей виден мир и враги) — см. turretRound.
  stepTurret(e) {
    // из сундука рядом — сначала лучшие патроны
    feed: for (const id of AMMO_ORDER) {
      if (!this.accepts(e, id, null)) break;
      for (const [dx, dz] of DIRS) {
        const c = this.host.chest(e.x + dx, e.y, e.z + dz);
        if (c && this.pull({ kind: 'chest', c }, (i) => i === id)) { this.insert(e, id, null); break feed; }
      }
    }
    if (e.t > 0) e.t -= STEP;
    let n = 0;
    for (const k of Object.keys(e.in)) n += e.in[k];
    e.st = n ? (e.hot > 0 ? 'work' : 'wait') : 'noammo';
    if (e.hot > 0) e.hot -= STEP;
  }

  // Патрон для выстрела турели: лучший из тех, что в ней есть. Возвращает его id или null; патрон тратится.
  turretRound(e) {
    for (const id of AMMO_ORDER) {
      if (!(e.in[id] > 0)) continue;
      if (--e.in[id] <= 0) delete e.in[id];
      e.t = FCFG.turret.every / this.speed(e) / (this.turretK || 1);      // turretK — мастерство игрока (game.js)
      e.hot = 3;
      e.shots = (e.shots || 0) + 1;
      return id;
    }
    return null;
  }

  // Выложить одну штуку готового в клетку перед машиной.
  pushOut(e) {
    e.ot -= STEP;
    if (e.ot > 0 || !e.out.length) return;
    const t = this.front(e);
    if (!t) return;
    const o = e.out[0];
    if (o.q) { if (!this.accepts(t, o.q.id, o.q, e)) return; e.out.shift(); this.insert(t, o.q.id, o.q, e); }
    else { if (!this.accepts(t, o.id, null, e)) return; if (--o.n <= 0) e.out.shift(); this.insert(t, o.id, null, e); }
    e.ot = FCFG.outEvery;
  }

  speed(e) { return gstat(e) * mod(e, 'speed'); }

  stepMaker(e) {
    this.pushOut(e);
    // конструктор ждёт явного выбора: группа выбрана, рецепт — ещё нет (начатое доделывает)
    if (e.kind === 'maker' && e.rec < 0 && e.cur < 0) { e.st = 'norec'; return; }
    this.feed(e);
    const make = MACHINES[e.kind].make;
    if (e.cur < 0) {
      if (this.outCount(e) >= FCFG.outCap) { e.st = 'full'; return; }
      // первый рецепт, на который хватает сырья и продукта которого впереди ещё не довольно
      let pick = -1, stocked = false;
      // в режиме «любой» рецепты идут по кругу, начиная со следующего за только что сделанным
      for (let j = 0; j < make.length; j++) {
        const i = (j + (e.last ?? -1) + 1) % make.length;
        if (e.rec >= 0 ? i !== e.rec : e.grp !== undefined && make[i].grp !== e.grp) continue;
        if (!make[i].ins.every(([id, n]) => (e.in[id] || 0) >= n)) continue;
        if (this.enough(e, make[i].out)) { stocked = true; continue; }
        pick = i;
        break;
      }
      if (pick < 0) { e.st = stocked ? 'stock' : 'wait'; return; }
      if (!(this.rnd() < mod(e, 'thrift'))) for (const [id, n] of make[pick].ins) e.in[id] -= n;
      e.cur = pick;
      e.last = pick;
      e.t = 0;
    }
    if (!this.power(e)) { e.st = this.jammed(e) ? 'emp' : 'nopower'; return; }
    e.st = 'work';
    const r = make[e.cur];
    e.t += STEP * this.speed(e);
    if (e.t < r.time) return;
    e.cur = -1;
    const n = r.n * (this.rnd() < mod(e, 'bounty') ? 2 : 1);      // «щедрая» машина иногда выдаёт двойную партию
    if (ITEMS[r.out].inst) {
      // вещь: её грейд — бросок с шансом повышения от грейда самой машины («двойной бросок» — лучший из двух)
      const u = stationU(e), roll = () => (mod(e, 'twin') > 0 ? Math.max(rollGrade(u, this.rnd), rollGrade(u, this.rnd)) : rollGrade(u, this.rnd));
      for (let i = 0; i < n; i++) e.out.push({ q: makeInst(0, ITEMS[r.out], roll(), this.rnd) });
      e.made = (e.made || 0) + n;
    } else this.give(e, r.out, n);
  }

  stepDrill(e) {
    this.pushOut(e);
    // стёртая коронка — как задано в меню бура (keepBit): остаётся в нём, пока её не заберут рукой (так она не
    // встанет поперёк линии у печи), или уходит в готовое и едет по ленте вместе с рудой (разветвитель, которому на
    // одном выходе заданы коронки, отведёт их в сундук или в переплавку). Новая берётся из сундука рядом.
    // У буров из прежних сохранений настройки нет — они выпускают, как раньше
    // сработанная коронка возвращается; та, что уже не чинится (spent), рассыпается в буре
    if (e.bit && broken(e.bit)) { if (!spent(e.bit)) { if (e.keepBit) (e.spent ||= []).push(e.bit); else e.out.push({ q: e.bit }); } e.bit = null; }
    if (!e.bit && !this.feed(e)) { e.st = 'nobit'; return; }
    if (this.outCount(e) >= FCFG.outCap) { e.st = 'full'; return; }
    if (e.ore && this.enough(e, e.ore)) { e.st = 'stock'; return; }
    // бур, под которым есть запечатанная руда, изредка смотрит под себя заново: вдруг пояс уже открыли
    if (e.sealed && e.left > 0 && (e.look = (e.look || 0) - STEP) <= 0) { e.look = 5; this.nextOre(e); }
    if (e.left <= 0) {
      // новый блок руды — не чаще раза в три секунды
      if ((e.scan -= STEP) > 0) return;
      e.scan = 3;
      const t = this.nextOre(e);
      // руда не выбрана (их под буром несколько) — ждёт выбора; выбранная кончилась — стоит, пока не выберут другую
      if (!t) { e.st = t === undefined ? 'far' : Object.keys(e.found).length ? (e.ore ? 'out' : 'pick') : e.sealed ? 'sealed' : 'noore'; return; }
      e.tgt = t;
      e.left = this.part[key(t.x, t.y, t.z)] ?? FCFG.drillYield;
      e.scan = 0;
    }
    if (!this.power(e)) { e.st = this.jammed(e) ? 'emp' : 'nopower'; return; }
    e.st = 'work';
    e.t += STEP * this.speed(e) * (ITEMS[e.bit.id].speed || 1) * gstat(e.bit) * mod(e.bit, 'speed');
    if (e.t < FCFG.drillTime) return;
    e.t = 0;
    // свойства коронки: «дробящая» выдаёт дроблёную руду (вдвое больше металла), «бережная» вдвое дольше ест блок
    const more = 1 + (this.rnd() < mod(e.bit, 'ore') + mod(e, 'ore') ? 1 : 0), fine = mod(e.bit, 'crush') > 0 ? 'crushed_' + e.ore.slice(4) : '';
    if (ITEMS[fine] && e.ore.startsWith('ore_')) this.give(e, fine, more * 2); else this.give(e, e.ore, more);
    wear(e.bit, mod(e, 'bitwear'));
    const t = e.tgt, k = key(t.x, t.y, t.z);
    if (this.rnd() < mod(e.bit, 'spare')) return;
    if (--e.left > 0) { this.part[k] = e.left; return; }
    // блок выработан
    delete this.part[k];
    if (e.vein) e.vein = e.vein.filter((v) => v[0] !== t.x || v[1] !== t.y || v[2] !== t.z);
    if (!this.host.dig(t.x, t.y, t.z)) this.digs.push([t.x, t.y, t.z]);
    e.tgt = null;
  }

  // Грейд машины — бросок при постройке. Чтобы его нельзя было перебросить, разобрав машину и поставив заново,
  // грейд разобранной откладывается в запас, и следующая машина того же вида берёт из запаса лучший.
  keepSpare(kind, e) { (this.spare[kind] ||= []).push({ g: e.g || 0, fx: [...(e.fx || [])] }); }
  bestSpare(kind) {
    const list = this.spare[kind];
    if (!list?.length) return null;
    let b = 0;
    for (let i = 1; i < list.length; i++) if (list[i].g > list[b].g) b = i;
    return list[b];
  }
  takeSpare(kind) {
    const q = this.bestSpare(kind);
    if (q) this.spare[kind].splice(this.spare[kind].indexOf(q), 1);
    return q;
  }

  // Выработанные блоки, которые не удалось убрать (мир там был выгружен), — убрать, где уже можно.
  flush() {
    if (this.digs.length) this.digs = this.digs.filter((d) => !this.host.dig(d[0], d[1], d[2]));
  }

  // Следующий блок руды для бура: { x, y, z } | null — руды нет | undefined — бур ещё ни разу не видел, что под
  // ним. Пока мир вокруг бура загружен, список блоков берётся из мира; иначе — тот, что бур запомнил.
  // Заодно считает e.found ({ предмет: блоков }) и выбирает руду, если она не выбрана или кончилась.
  nextOre(e) {
    this.flush();
    const c = drillOf(e), list = this.host.findOre(e.x, e.y, e.z, c.side, c.depth);
    if (list) e.sealed = !!list.sealed;
    if (list) e.vein = list.filter((v) => !this.digs.some((d) => d[0] === v[0] && d[1] === v[1] && d[2] === v[2]));
    if (!e.vein) { e.found = undefined; return undefined; }
    const ores = {};
    for (const v of e.vein) ores[v[3]] = (ores[v[3]] || 0) + 1;
    e.found = ores;
    // бур берёт одну руду — ту, что выбрал игрок. Сам он выбирает, только когда выбирать не из чего: руда под
    // ним одна. Выбранная кончилась — бур стоит: на другую его переводит игрок
    if (!e.ore) { const ids = Object.keys(ores); if (ids.length === 1) e.ore = ids[0]; }
    const v = e.ore ? e.vein.find((q) => q[3] === e.ore) : null;
    return v ? { x: v[0], y: v[1], z: v[2] } : null;
  }

  // Что лежит под буром вида kind, если поставить его в клетку (x, y, z): { ores: { предмет: штук руды }, sealed }
  // или undefined, если мир там не загружен. Для проекта в руке — до постройки.
  survey(kind, x, y, z) {
    const c = FCFG.drills[kind], list = this.host.findOre(x, y, z, c.side, c.depth);
    if (!list) return undefined;
    const ores = {};
    for (const v of list) {
      if (this.digs.some((d) => d[0] === v[0] && d[1] === v[1] && d[2] === v[2])) continue;
      ores[v[3]] = (ores[v[3]] || 0) + (this.part[key(v[0], v[1], v[2])] ?? FCFG.drillYield);
    }
    return { ores, sealed: !!list.sealed };
  }

  // Сколько руды id осталось под буром (для меню).
  oreLeft(e, id) {
    let n = 0;
    for (const v of e.vein || []) if (v[3] === id) n += this.part[key(v[0], v[1], v[2])] ?? FCFG.drillYield;
    return n;
  }

  stepRecycler(e) {
    this.pushOut(e);
    this.feed(e);
    const q = e.inq[0];
    if (!q) { e.st = 'wait'; return; }
    if (this.outCount(e) >= FCFG.outCap) { e.st = 'full'; return; }
    if (q.g > e.maxG) { e.inq.shift(); e.out.push({ q }); return; }      // слишком хороша, чтобы плавить
    if (!this.power(e)) { e.st = this.jammed(e) ? 'emp' : 'nopower'; return; }
    e.st = 'work';
    e.t += STEP * this.speed(e);
    if (e.t < FCFG.recycleTime) return;
    e.t = 0;
    e.inq.shift();
    if (q.n) this.give(e, q.a, q.n);                                     // патроны из магазина — отдельно
    const r = recipeOf(q.id);
    if (!r) return;
    const [mat, k] = r.ins[0], want = k * RECYCLE, n = Math.floor(want) + (this.rnd() < want % 1 ? 1 : 0);
    if (n) this.give(e, mat, n);
  }

  stepMags(e) {
    this.pushOut(e);
    this.feed(e);
    const m = e.mags[0];
    if (!m) { e.st = 'wait'; return; }
    const cap = magCap(m, ITEMS[m.id]), n = m.n || 0;
    if (n >= cap) { e.mags.shift(); e.out.push({ q: m }); e.made = (e.made || 0) + 1; return; }
    // чем набивать: тем же, что уже в магазине, а в пустой — что есть
    let a = n > 0 ? m.a : null;
    if (!a) for (const id of Object.keys(e.in)) if (e.in[id] > 0) { a = id; break; }
    if (!a || !(e.in[a] > 0)) { e.st = 'wait'; return; }
    if (this.outCount(e) >= FCFG.outCap) { e.st = 'full'; return; }
    if (!this.power(e)) { e.st = this.jammed(e) ? 'emp' : 'nopower'; return; }
    e.st = 'work';
    e.t += STEP * this.speed(e);
    if (e.t < FCFG.magRound) return;
    e.t = 0;
    e.in[a]--;
    m.a = a;
    m.n = n + 1;
    m.f = m.n >= cap ? 1 : 0;      // набит доверху (см. Player.loadMag)
  }

  // ------------------------------------------------------------------ руками (меню машины)

  // Положить в машину n штук предмета (или вещь q). Возвращает, сколько вошло.
  put(e, id, n = 1, q = null) {
    let done = 0;
    for (; done < n && this.accepts(e, id, q); done++) { this.insert(e, id, q); if (q) { done++; break; } }
    if (e.kind === 'belt' || e.kind === 'lift') for (const it of e.items) if (it.p === 0) it.p = 0.5;
    return done;
  }

  // Забрать готовое: (id, n) и (q) уходят в give(id, n) и giveInst(q).
  takeOut(e, give, giveInst) {
    let n = 0;
    for (const o of e.out || []) { if (o.q) giveInst(o.q); else give(o.id, o.n); n += o.q ? 1 : o.n; }
    if (e.out) e.out.length = 0;
    return n;
  }

  // Забрать сырьё и то, что лежит на ленте.
  takeIn(e, give, giveInst) {
    let n = 0;
    for (const [id, k] of Object.entries(e.in || {})) if (k > 0) { give(id, k); n += k; }
    if (e.in) e.in = {};
    for (const q of e.inq || []) { giveInst(q); n++; }
    if (e.inq) e.inq.length = 0;
    for (const q of e.mags || []) { giveInst(q); n++; }
    if (e.mags) e.mags.length = 0;
    for (const it of e.items || []) { if (it.q) giveInst(it.q); else give(it.id, 1); n++; }
    if (e.items) e.items.length = 0;
    return n;
  }

  takeBit(e) { const q = e.bit; e.bit = null; return q; }

  // Стёртые коронки: оставлять в буре (on) или выпускать на выход; при смене на «выпускать» накопленные уходят туда же.
  setKeepBit(e, on) {
    e.keepBit = !!on;
    if (!on && e.spent?.length) { for (const q of e.spent) e.out.push({ q }); e.spent = []; }
  }

  // Забрать стёртые коронки, что лежат в буре.
  takeSpent(e, giveInst) {
    const n = e.spent?.length || 0;
    for (const q of e.spent || []) giveInst(q);
    e.spent = [];
    return n;
  }

  // Сменить рецепт (−1 — любой, у конструктора — любой из его группы). Начатая партия доделывается.
  setRecipe(e, i) { e.rec = i; if (e.kind === 'maker' && i < 0 && e.cur < 0) e.st = 'norec'; }

  // Чем занят конструктор: группа рецептов. Рецепт в группе один — он и выбран, иначе ждёт выбора.
  setGroup(e, grp) {
    if (e.grp === grp) return;
    e.grp = grp;
    // рецепт в группе один (не считая тех, что по чертежам) — он и выбран
    const list = MAKER.by[grp].filter((r) => !r.src?.plan && !r.gone);
    e.rec = list.length === 1 ? MAKER.make.indexOf(list[0]) : -1;
    if (e.rec < 0 && grp !== 'mags' && e.cur < 0) e.st = 'norec';
    e.last = undefined;
    // магазины, ждавшие набивки, уходят в готовое
    for (const q of e.mags) e.out.push({ q });
    e.mags.length = 0;
  }

  // Настройки машины, которые макет завода переносит на её копию (layout.js): чем занят конструктор и что он
  // делает, что плавит печь, сколько держать впереди, списки и метки выходов разветвителя, список загрузчика,
  // грейд переплавки, судьба стёртой коронки. Содержимое и выбранная руда не переносятся. null — всё по умолчанию.
  cfgOf(e) {
    const c = {}, make = MACHINES[e.kind]?.make;
    if (e.kind === 'maker') { if (e.grp) { c.grp = e.grp; if (e.rec >= 0) c.rec = e.rec; } }
    else if (make && make.length > 1 && e.rec >= 0) c.rec = e.rec;
    if (e.out && e.keep !== undefined && e.keep !== FCFG.keep[0]) c.keep = e.keep;
    if (e.filt) c.filt = e.filt.map((a) => [...a]);
    if (e.gmin) c.gmin = [...e.gmin];
    if (e.only?.length) c.only = [...e.only];
    if (e.kind === 'recycler' && e.maxG) c.maxG = e.maxG;
    if (drillOf(e) && e.keepBit === false) c.keepBit = false;
    return Object.keys(c).length ? c : null;
  }

  // Настроить только что поставленную машину по записи cfgOf. Чего машина не умеет или чего уже нет в игре —
  // пропускается: запись приходит из сохранения.
  setCfg(e, c) {
    if (!c || typeof c !== 'object') return;
    const make = MACHINES[e.kind]?.make;
    if (e.kind === 'maker') {
      if (typeof c.grp === 'string' && MAKER.by[c.grp]) {
        this.setGroup(e, c.grp);
        if (Number.isInteger(c.rec) && MAKER.make[c.rec]?.grp === c.grp && !MAKER.make[c.rec].gone) this.setRecipe(e, c.rec);
      }
    } else if (make && make.length > 1 && Number.isInteger(c.rec) && make[c.rec]) this.setRecipe(e, c.rec);
    if (e.out && FCFG.keep.includes(c.keep)) e.keep = c.keep;
    if (e.kind === 'splitter') {
      const ids = (a) => (Array.isArray(a) ? a.filter((id) => ITEMS[id]).slice(0, FCFG.sideList) : []);
      if (Array.isArray(c.filt) && c.filt.length === 3) { const F = c.filt.map(ids); if (F.some((a) => a.length)) e.filt = F; }
      if (Array.isArray(c.gmin) && c.gmin.length === 3) { const G = c.gmin.map((g) => (g > 0 && g < 4 ? g | 0 : 0)); if (G.some(Boolean)) e.gmin = G; }
    }
    if (e.kind === 'loader' && Array.isArray(c.only)) { const a = c.only.filter((id) => ITEMS[id]).slice(0, FCFG.onlyList); if (a.length) e.only = a; }
    if (e.kind === 'recycler' && c.maxG > 0 && c.maxG < 4) e.maxG = c.maxG | 0;
    if (drillOf(e) && c.keepBit === false) e.keepBit = false;
  }

  // Повернуть машину на четверть оборота по часовой стрелке. Возвращает новое направление.
  turn(e) { e.d = [2, 3, 1, 0][e.d]; this.topo++; return e.d; }

  // Какую руду бурить. Начатый блок бур бросает — остаток в нём записан в part.
  setOre(e, id) { e.want = id; e.ore = id; e.left = 0; e.scan = 0; e.tgt = null; }

  // Строка о том, чем машина занята.
  status(e) {
    if (e.kind === 'dome') return 'Working — the air around it is clean';
    return { norec: 'Choose what it makes', work: 'Working', wait: srcOf(e) || e.kind === 'pylon' ? 'Idle — nothing to power' : e.kind === 'turret' ? 'Watching — nothing in sight' : 'Waiting for input', noammo: 'Out of rounds', full: 'Output is full — nothing takes it', stock: 'Enough of it in the chest ahead', emp: 'Knocked out by an EMP pulse — it restarts by itself in a few seconds', nopower: e.kind === 'pylon' ? `Not linked: no boiler or linked pylon within ${FCFG.pylonLink} blocks` : `No power: needs a fuelled boiler, or a pylon linked to one, within ${FCFG.boilerRange} blocks`,
      nofit: 'Stuck: this thing is on no list, and every output has a list', nobit: 'Needs a drill bit', noore: 'No ore under the drill', pick: 'Several ores below: choose which one to drill',
      out: `${ITEMS[e.ore]?.name || 'The chosen ore'} has run out here: choose another ore, or move the drill`, sealed: 'The ore below is sealed: break the relays of this belt (red marks on the map)', far: 'Has not seen the ground under it yet — come closer', nofuel: e.kind === 'generator' ? 'Out of fuel — it burns fuel canisters only' : 'Out of fuel' }[e.st] || '';
  }

  // ------------------------------------------------------------------ воры

  // Ближайшая лента с грузом не дальше r от точки.
  lootNear(x, y, z, r) {
    let best = null, bd = r * r;
    for (const e of this.ents.values()) {
      if (e.kind !== 'belt' || !e.items.length) continue;
      const d = (e.x + 0.5 - x) ** 2 + (e.y - y) ** 2 + (e.z + 0.5 - z) ** 2;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  // Утащить с ленты один предмет: { id, q } или null.
  steal(e) {
    const it = e.items?.shift();
    return it ? { id: it.id, q: it.q } : null;
  }

  // ------------------------------------------------------------------ сохранение

  save() {
    const strip = (k, v) => (k[0] === '_' ? undefined : v);
    return { v: 2, seed: this.seed, digs: this.digs, part: this.part, spare: this.spare, ents: JSON.parse(JSON.stringify([...this.ents.values()], strip)) };
  }

  load(d) {
    this.ents.clear();
    this.digs = d?.digs || [];
    this.part = d?.part || {};
    this.spare = d?.spare || {};
    this.acc = 0;
    this.topo++;
    if (!d) return 0;
    this.seed = d.seed | 0;
    // прежние виды машин стали группами конструктора
    for (const [old, grp] of Object.entries(OLD_GROUP)) {
      if (this.spare[old]) { (this.spare.maker ||= []).push(...this.spare[old]); delete this.spare[old]; }
      const off = MAKER.make.findIndex((r) => r.grp === grp);
      for (const e of d.ents || []) {
        if (e.kind !== old) continue;
        e.kind = 'maker';
        e.grp = grp;
        e.mags ||= [];
        e.in ||= {};
        if (grp === 'mags') { e.rec = -1; e.cur = -1; } else {
          if (e.rec >= 0) e.rec += off;
          if (e.cur >= 0) e.cur += off;
          if (e.last >= 0) e.last += off;
        }
      }
    }
    for (const e of d.ents || []) {
      if (!MACHINES[e.kind]) continue;
      if (e.items) e.items = e.items.filter((it) => ITEMS[it.id]);
      // прежде конструктор без выбранного рецепта делал всё из группы по кругу; теперь он ждёт выбора. Чтобы
      // работавшие линии не встали, такой конструктор продолжает делать то, что делал последним
      if (!d.v && e.kind === 'maker' && e.grp && e.grp !== 'mags' && e.rec < 0 && e.last >= 0 && MAKER.make[e.last]?.grp === e.grp) e.rec = e.last;
      // конструктор, делавший станки или сундуки: их больше не делают предметом — он ждёт нового выбора
      // (начатую партию он доделает: такой предмет по-прежнему ставится с пояса)
      if (e.kind === 'maker') for (const k of ['rec', 'last']) if (e[k] >= 0 && MAKER.make[e[k]]?.gone) e[k] = -1;
      // недолго стёртые коронки копились в самом буре (worn): они возвращаются на выход
      if (drillOf(e) && e.worn) { for (const q of e.worn) (e.out ||= []).push({ q }); delete e.worn; }
      this.ents.set(key(e.x, e.y, e.z), e);
    }
  }
}
