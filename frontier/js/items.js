import { B, BLOCKS, TIERS, TIER, ORES, MACHINE_BLOCKS, machineBlock, toolSpeed } from './blocks.js';
import { ATTACH, setDur } from './quality.js';

// Предметы и рецепты. Два рода предметов:
//   стопки — сырьё, полуфабрикаты, патроны, блоки: в сумке лежит число;
//   вещи (inst) — конечные изделия с грейдом и прочностью: инструменты, детали оружия, магазины, броня,
//   станки. Каждая — отдельный экземпляр (см. quality.js). cls — класс изделия: по нему выпадают свойства.
// Модуль не зависит от three.js: дерево рецептов проверяется в node (см. progression в конце).

export const ITEMS = {};
export const RECIPES = [];

export const ARMOR_SLOTS = ['head', 'chest'];
export const SLOTS = [...ARMOR_SLOTS, 'lamp', 'off', 'main'];      // lamp — налобный фонарь; main — главное оружие за спиной (ключ вещи)
// Что можно носить за спиной как главное оружие.
export const mainOk = (it) => !!it && (it.kind === 'gun' || it.kind === 'weapon' || it.kind === 'bow');

function item(id, name, kind, o = {}) {
  ITEMS[id] = { id, name, kind, tier: -1, color: 0xffffff, icon: kind, ...o };
  if (o.inst && o.dur > 1) setDur(id, o.dur);      // исходная прочность — для предела ремонтов (quality.js)
  return id;
}

// out — что получится, n — сколько; ins — [[предмет, сколько]…], первым — главный материал (им же чинят
// изделие); at — станок (null — в руках); fuel и time — для плавки.
// basic — рецепт известен с самого начала; остальные открывают исследования (research.js) или чертежи (plan).
// Номер рецепта (id) лежит в сохранениях — в очередях печей; по порядку рецептов считает свои номера и
// конструктор завода. Поэтому номер не равен месту в списке: рецепт, которого больше нет, оставляет свой номер
// занятым (retired) и лежит в RETIRED — станки, сундуки и маяк переехали на вкладку BUILD (см. BUILD ниже).
let nextRecipe = 0;
const RECIPE_BY_ID = [];
export const RETIRED = [];
function recipe(out, n, ins, at = null, o = {}) {
  const r = { id: nextRecipe++, out, n, ins, at, basic: false, fuel: 0, time: 0, ...o };
  RECIPES.push(r);
  RECIPE_BY_ID[r.id] = r;
}
function retired(out, n, ins, at = null, o = {}) {
  RETIRED.push({ id: nextRecipe++, out, n, ins, at, basic: false, fuel: 0, time: 0, cat: 'basic', ...o, gone: true });
}
export const recipeById = (id) => RECIPE_BY_ID[id] || null;

// ------------------------------------------------------------------ блоки и сырьё

const blockItem = (id, block, o = {}) => item(id, BLOCKS[block].label, 'block', { place: block, color: colorOf(block), icon: 'cube', ...o });
function colorOf(block) {
  const c = BLOCKS[block].color;
  return Array.isArray(c) ? c[1] : c;
}

blockItem('dirt', B.DIRT);
blockItem('sand', B.SAND);
blockItem('gravel', B.GRAVEL);
blockItem('stone', B.STONE);
blockItem('deepstone', B.DEEPSTONE);
blockItem('abyssrock', B.ABYSS);
blockItem('sandstone', B.SANDSTONE);
blockItem('snow', B.SNOW);
blockItem('log', B.LOG, { name: 'Log', fuel: 2 });
blockItem('planks', B.PLANKS, { fuel: 1 });
blockItem('bricks', B.BRICKS);
blockItem('concrete', B.CONCRETE);
// для базы. orient — блок встаёт по-разному смотря откуда его ставят; place — первое из его положений
blockItem('glass', B.GLASS, { icon: 'glass' });
blockItem('door', B.DOOR_000, { icon: 'door', orient: 'door', fuel: 1 });
blockItem('ladder', B.LADDER_0, { icon: 'ladder', orient: 'ladder', fuel: 1 });
blockItem('stairs_planks', B.STAIRS_PLANKS_0, { icon: 'stairs', orient: 'stairs', fuel: 1 });
blockItem('stairs_stone', B.STAIRS_STONE_0, { icon: 'stairs', orient: 'stairs' });
blockItem('stairs_bricks', B.STAIRS_BRICKS_0, { icon: 'stairs', orient: 'stairs' });
blockItem('fence', B.FENCE, { icon: 'fence', fuel: 1 });
blockItem('table', B.TABLE, { icon: 'table' });
blockItem('stool', B.STOOL, { icon: 'table' });
blockItem('chest', B.CHEST, { icon: 'chest' });
blockItem('chest_stone', B.CHEST_STONE, { icon: 'chest' });
// сундук с разделами не делают на верстаке: его ставят из деталей на вкладке BUILD (см. BUILD ниже)
blockItem('chest_sec', B.CHEST_SEC, { icon: 'chest_sec' });

const COPPER = 0xd0793a, LEAD = 0x6f7a8c, IRON = 0xc4c8cc, ZINC = 0xb9d6e2, BRASS = 0xd9b24a, STEEL = 0x8497a6;

item('stick', 'Stick', 'mat', { color: 0x9a6b3a, icon: 'stick' });
item('fiber', 'Plant fiber', 'mat', { color: 0x8fb04a, icon: 'fiber' });
item('string', 'String', 'mat', { color: 0xe6e2d0, icon: 'string' });
item('cloth', 'Cloth', 'mat', { color: 0xd8d2bc, icon: 'hide' });
item('clay', 'Clay', 'mat', { color: 0x9aa3ad, icon: 'lump' });
item('brick', 'Fired brick', 'mat', { color: 0xa4533c, icon: 'ingot' });
item('coal', 'Coal', 'mat', { color: 0x26262b, icon: 'lump', fuel: 8 });
item('charcoal', 'Charcoal', 'mat', { color: 0x3a3430, icon: 'lump', fuel: 8 });
item('sulfur', 'Sulfur', 'mat', { color: 0xf0e040, icon: 'lump' });
item('niter', 'Saltpeter', 'mat', { color: 0xf3f0e0, icon: 'lump' });
item('scrap', 'Scrap metal', 'mat', { color: 0x7a6a5c, icon: 'gear' });
item('glowcap', 'Glowcap', 'food', { color: 0x7de8d0, icon: 'mushroom', heal: 6 });
item('bandage', 'Bandage', 'food', { color: 0xf0ece0, icon: 'bandage', heal: 35 });
// аптечка не делается: её находят в редких событиях (events.js)
item('medkit', 'Medkit', 'food', { color: 0xd8483c, icon: 'medkit', heal: 100 });

item('shale', 'Oil shale', 'mat', { color: 0x7a5520, icon: 'lump' });
// сырьё плато, которое падает готовым (как уголь): заводится до руд, чтобы у него не было «… ore»
item('quartz', 'Quartz', 'mat', { color: 0xf2f4ff, icon: 'gem' });
item('lithium', 'Lithium salt', 'mat', { color: 0xe9a6d8, icon: 'lump' });
for (const o of ORES) if (!ITEMS[o.id]) item('ore_' + o.id, `${o.name} ore`, 'mat', { color: o.color, icon: 'lump' });
// дроблёная руда (из дробилки): из неё выходит вдвое больше металла
for (const m of ['copper', 'lead', 'iron', 'zinc']) item('crushed_' + m, `Crushed ${ORES.find((o) => o.id === m).name.toLowerCase()} ore`, 'mat', { color: ORES.find((o) => o.id === m).color, icon: 'powder' });
item('gear_iron', 'Iron gear', 'mat', { color: 0xb9bcc4, icon: 'gear' });
const TIN = 0xdfe6d2;
const METALS = [['copper', 'Copper', COPPER], ['lead', 'Lead', LEAD], ['iron', 'Iron', IRON], ['zinc', 'Zinc', ZINC], ['brass', 'Brass', BRASS], ['steel', 'Steel', STEEL], ['tin', 'Tin', TIN], ['aluminum', 'Aluminum', 0xc9d2da]];
for (const [id, name, color] of METALS) item('ingot_' + id, `${name} ingot`, 'mat', { color, icon: 'ingot' });
item('sheet_copper', 'Copper sheet', 'mat', { color: COPPER, icon: 'plate' });
item('sheet_brass', 'Brass sheet', 'mat', { color: BRASS, icon: 'plate' });
item('plate_steel', 'Steel plate', 'mat', { color: STEEL, icon: 'plate' });
// трофеи с отстреленных модулей машин: на заводе их пока не сделать — они пойдут в исследования
item('lens', 'Optic lens', 'mat', { color: 0xff9a4d, icon: 'gem', trophy: true });
item('powercell', 'Power cell', 'mat', { color: 0x40d8ff, icon: 'core', trophy: true });
item('gun_blank', 'Barrel blank', 'mat', { color: 0x4a5560, icon: 'rod', trophy: true });
item('core_director', 'Director core', 'mat', { color: 0xc77dff, icon: 'core', trophy: true });
// Узлы оружия: на заводе их не сделать — только снять с уничтоженной машины (mobs.js, drops), и падают они редко.
// Чем сложнее оружие, тем дальше пояс, где ходят машины с его узлом: привод — с дронов и ползунов Котловины,
// спусковой блок — с часовых, охотников и стражей (с Пустошей), демпфер — с плевунов топей, сервопривод
// наведения — со стрелков и шагоходов плато. Узел идёт в рамку и в затвор (GUN_KIT — какой узел какому оружию).
item('actuator', 'Drone actuator', 'mat', { color: 0xd9913f, icon: 'gear', trophy: true, kit: true });
item('trigger_unit', 'Trigger unit', 'mat', { color: 0xb8c4d0, icon: 'unit', trophy: true, kit: true });
item('recoil_damper', 'Recoil damper', 'mat', { color: 0x5fd0a0, icon: 'spring', trophy: true, kit: true });
item('guide_servo', 'Guidance servo', 'mat', { color: 0x7fb8ff, icon: 'unit', trophy: true, kit: true });
export const GUN_KIT = { pistol: 'actuator', carbine: 'trigger_unit', smg: 'recoil_damper', rifle: 'guide_servo' };
// Узел по поясам: машина, уничтоженная ближе к высадке, чем пояс её узла, оставляет узел того пояса, где её
// уничтожили (тяжёлая машина топей, пришедшая в Пустоши, даёт спусковой блок, а не демпфер).
export const KIT_BELT = ['actuator', 'trigger_unit', 'recoil_damper', 'guide_servo'];
// Обвес оружия (quality.js, ATTACH): прицелы и дульные устройства в единственную ячейку оружия. На верстаке его
// не сделать — изредка остаётся от тяжёлой машины. Это вещь с прочностью, но чинить её нельзя.
for (const [id, a] of Object.entries(ATTACH)) item(id, a.name, 'att', { color: a.color, icon: id, trophy: true, att: true, inst: true, cls: 'att', dur: a.dur });

// ---- стадия 4: топи. Фильтр и смазка — «картриджи защиты» (cart): сами расходуются там, где среда опасна
// (blocks.js ENV); time — на сколько секунд хватает одного.
item('biomass', 'Biomass', 'mat', { color: 0xa8c850, icon: 'fiber', fuel: 1 });
item('sheet_tin', 'Tinplate', 'mat', { color: TIN, icon: 'plate' });
item('carbon', 'Activated carbon', 'mat', { color: 0x18181c, icon: 'powder' });
item('filter_case', 'Filter casing', 'mat', { color: TIN, icon: 'case' });
item('filter', 'Air filter', 'mat', { color: 0xb8c8a0, icon: 'can', cart: 'toxic', time: 360 });
item('fuel', 'Fuel canister', 'mat', { color: 0xd04a30, icon: 'can', fuel: 30 });
item('lubricant', 'Lubricant', 'mat', { color: 0xd8b040, icon: 'can' });
item('plastic', 'Plastic', 'mat', { color: 0xe8e4d8, icon: 'plate' });
item('coating', 'Protective grease', 'mat', { color: 0x6a8a5a, icon: 'can', cart: 'rust', time: 600 });
item('rod_steel', 'Steel rod', 'mat', { color: STEEL, icon: 'rod' });
item('core_steel', 'Steel core', 'mat', { color: 0x5a6a78, icon: 'bullet' });
item('bullet_ap', 'Steel-core bullet', 'mat', { color: 0x5a6a78, icon: 'bullet' });
// граната: берут в руку и бросают; fuse — секунд до взрыва, blast — радиус урона, boom — радиус, в котором выносит блоки
item('grenade', 'Grenade', 'throw', { color: 0x4a5a3a, icon: 'grenade', fuse: 2.4, dmg: 70, blast: 5, boom: 1.2, pen: 1 });

// ---- стадия 5: Мёрзлое плато. Грелка и зимняя смазка — картриджи защиты от холода (blocks.js ENV.cold, ENV.frost).
item('heater', 'Heat pack', 'mat', { color: 0xe07a3a, icon: 'can', cart: 'cold', time: 300 });
item('wgrease', 'Winter grease', 'mat', { color: 0xb8d8f0, icon: 'can', cart: 'frost', time: 600 });
// вольфрам: руда → порошок (восстановление углём) → спечённая заготовка → сердечник → пуля → патрон П3
item('powder_tungsten', 'Tungsten powder', 'mat', { color: 0x4f6f8f, icon: 'powder' });
item('blank_tungsten', 'Sintered tungsten', 'mat', { color: 0x3f5a78, icon: 'ingot' });
item('core_tungsten', 'Tungsten core', 'mat', { color: 0x3f5a78, icon: 'bullet' });
item('bullet_t', 'Tungsten-core bullet', 'mat', { color: 0x3f5a78, icon: 'bullet' });
// бездымный порох: чище чёрного — меньше нагара
item('cellulose', 'Cellulose', 'mat', { color: 0xe8e2c8, icon: 'fiber' });
item('acid_nitric', 'Nitric acid', 'mat', { color: 0xd8e060, icon: 'can' });
item('smokeless', 'Smokeless powder', 'mat', { color: 0x8a8f7a, icon: 'powder' });

// то, из чего собирают патрон
item('powder', 'Black powder', 'mat', { color: 0x2c2c30, icon: 'powder' });
item('primer', 'Primer', 'mat', { color: COPPER, icon: 'primer' });
item('case_copper', 'Copper case', 'mat', { color: COPPER, icon: 'case' });
item('case_brass', 'Brass case', 'mat', { color: BRASS, icon: 'case' });
item('bullet_lead', 'Lead bullet', 'mat', { color: LEAD, icon: 'bullet' });
item('bullet_fmj', 'Jacketed bullet', 'mat', { color: COPPER, icon: 'bullet' });

// Патроны. pen — класс пробития: броня класса выше гасит урон в пять раз за каждый недостающий класс.
// dmg — урон из пистолета; foul — нагар за выстрел (ствол полностью забит при 1); dud — доля осечек;
// shell — гильза (её иногда возвращает затвор со свойством «гильзоулавливатель»).
export const AMMO = {
  round_lead: { pen: 0, dmg: 18, foul: 0.004, dud: 0.03, shell: 'case_copper' },
  round_fmj: { pen: 1, dmg: 22, foul: 0.0028, dud: 0.012, shell: 'case_brass' },
  round_ap: { pen: 2, dmg: 24, foul: 0.0028, dud: 0.01, shell: 'case_brass' },
  // вольфрамовый сердечник на бездымном порохе: класс 3, нагара втрое меньше
  round_t: { pen: 3, dmg: 27, foul: 0.001, dud: 0.006, shell: 'case_brass' },
};
item('round_lead', 'Lead round', 'ammo', { color: LEAD, icon: 'round', case: COPPER });
item('round_fmj', 'Jacketed round', 'ammo', { color: COPPER, icon: 'round', case: BRASS });
item('round_ap', 'Steel-core round', 'ammo', { color: 0x5a6a78, icon: 'round', case: BRASS });
item('round_t', 'Tungsten-core round', 'ammo', { color: 0x3f5a78, icon: 'round', case: BRASS });
export const AMMO_ORDER = ['round_t', 'round_ap', 'round_fmj', 'round_lead'];      // магазины набиваются лучшим из того, что есть
// Урон по броне: pen — пробитие патрона или удара, armor — класс брони цели.
export const PEN_STEP = 0.2;
export const penMul = (pen, armor) => PEN_STEP ** Math.max(0, armor - pen);

// ------------------------------------------------------------------ свет и станки

item('torch', 'Torch', 'light', { place: B.TORCH, color: 0xffb040, icon: 'torch', light: 9 });
item('sapling', 'Sapling', 'block', { place: B.SAPLING, color: 0x5faa3c, icon: 'fiber' });
item('beacon', 'Respawn beacon', 'block', { place: B.BEACON, color: 0x40d8ff, icon: 'core' });
item('lantern', 'Lantern', 'light', { place: B.LANTERN, color: 0xffe08a, icon: 'lantern', light: 14 });

// Станки — тоже изделия с грейдом: чем он выше, тем чаще из станка выходят вещи получше.
export const STATIONS = {
  workbench: { name: 'Workbench', tag: 'Bench', block: B.WORKBENCH },
  furnace: { name: 'Furnace', tag: 'Furnace', block: B.FURNACE, smelt: true, time: 4 },
  anvil: { name: 'Anvil', tag: 'Anvil', block: B.ANVIL, fix: true },
  kiln: { name: 'Alloy kiln', tag: 'Kiln', block: B.KILN, smelt: true, time: 6 },
  gunbench: { name: 'Gun bench', tag: 'Gun bench', block: B.GUNBENCH, fix: true, guns: true },
};
for (const [id, s] of Object.entries(STATIONS)) {
  s.id = id;
  item(id, s.name, 'station', { place: s.block, color: colorOf(s.block), icon: 'station', inst: true, cls: 'station', dur: 1 });
}

// ------------------------------------------------------------------ инструменты, ножи, броня

const pow = (base, t, k = 1.25) => Math.round(base * k ** t);
const TOOL_DUR = [70, 150, 280, 520, 900];           // сколько блоков выдержит инструмент уровня
TIERS.forEach((T, t) => {
  item('pick_' + T.id, `${T.name} pickaxe`, 'tool', { tier: t, color: T.color, icon: 'pick', tool: 'pick', speed: toolSpeed(t), dmg: pow(3, t), pen: 0, inst: true, cls: 'tool', dur: TOOL_DUR[t] });
  item('axe_' + T.id, `${T.name} axe`, 'tool', { tier: t, color: T.color, icon: 'axe', tool: 'axe', speed: toolSpeed(t), dmg: pow(5, t), pen: 0, inst: true, cls: 'tool', dur: TOOL_DUR[t] });
});
item('knife_iron', 'Iron knife', 'weapon', { tier: TIER.iron, color: IRON, icon: 'sword', dmg: 16, pen: 0, inst: true, cls: 'knife', dur: 260 });
item('knife_steel', 'Steel machete', 'weapon', { tier: TIER.steel, color: STEEL, icon: 'sword', dmg: 24, pen: 1, inst: true, cls: 'knife', dur: 480 });

// броня: armor — единицы защиты (каждая — урон меньше в 1.17 раза), пока пластины целы
item('helmet_iron', 'Iron helmet', 'armor', { tier: TIER.iron, color: IRON, icon: 'helmet', slot: 'head', armor: 1.2, inst: true, cls: 'armor', dur: 160 });
item('vest_iron', 'Iron plate vest', 'armor', { tier: TIER.iron, color: IRON, icon: 'vest', slot: 'chest', armor: 2.4, inst: true, cls: 'armor', dur: 320 });
item('helmet_steel', 'Steel helmet', 'armor', { tier: TIER.steel, color: STEEL, icon: 'helmet', slot: 'head', armor: 2, inst: true, cls: 'armor', dur: 280 });
item('vest_steel', 'Steel plate vest', 'armor', { tier: TIER.steel, color: STEEL, icon: 'vest', slot: 'chest', armor: 4, inst: true, cls: 'armor', dur: 560 });

// ------------------------------------------------------------------ оружие
//
// Оружие собирают на оружейном верстаке из четырёх деталей; у каждой свой грейд и своя прочность (в выстрелах).
// rate — пауза между выстрелами; spread — разброс; kick — отдача; dmg — множитель урона патрона;
// two — двуручное: с одной руки его задирает и водит; mag — патронов в магазине.
export const GUNS = {
  pistol: { name: 'Pistol', metal: 'iron', color: 0x3a3f4a, rate: 0.17, auto: false, spread: 0.011, kick: 1, noise: 1, dmg: 1, two: false, mag: 8 },
  carbine: { name: 'Carbine', metal: 'steel', color: 0x4a5560, rate: 0.2, auto: false, spread: 0.0045, kick: 0.8, noise: 1.25, dmg: 1.7, two: true, mag: 15 },
  // пистолет-пулемёт: очередями, пока зажат курок; бьёт слабее и кучнее не станет — зато по рою в самый раз
  smg: { name: 'Submachine gun', metal: 'steel', color: 0x3c4450, rate: 0.085, auto: true, spread: 0.019, kick: 0.55, noise: 1.1, dmg: 0.8, two: false, mag: 28 },
  // винтовка: редкий, тяжёлый и очень точный выстрел — по оптике и ячейкам издалека
  rifle: { name: 'Rifle', metal: 'steel', color: 0x39404a, rate: 0.85, auto: false, spread: 0.0014, kick: 1.5, noise: 1.6, dmg: 3.2, two: true, mag: 5 },
};
const PART_NAMES = { frame: 'frame', barrel: 'barrel', slide: 'slide', spring: 'recoil spring' };
const PART_DUR = { pistol: { frame: 2500, barrel: 700, slide: 1200, spring: 900, mag: 500 }, carbine: { frame: 3500, barrel: 1100, slide: 1600, spring: 1200, mag: 700 }, smg: { frame: 6000, barrel: 2200, slide: 3200, spring: 2400, mag: 1400 }, rifle: { frame: 3000, barrel: 600, slide: 900, spring: 800, mag: 400 } };
for (const [id, g] of Object.entries(GUNS)) {
  g.id = id;
  g.parts = {};
  const color = g.metal === 'steel' ? STEEL : IRON;
  for (const [slot, word] of Object.entries(PART_NAMES)) {
    g.parts[slot] = item(`${slot}_${id}`, `${g.name} ${word}`, 'part', { color, icon: slot, gun: id, slot, inst: true, cls: slot, dur: PART_DUR[id][slot] });
  }
  g.magItem = item('mag_' + id, `${g.name} magazine`, 'mag', { color: 0x2a2d33, icon: 'mag', gun: id, cap: g.mag, inst: true, cls: 'mag', dur: PART_DUR[id].mag });
  item(id, g.name, 'gun', { color: g.color, icon: 'gun', gun: id, inst: true, cls: 'gun', dur: 1 });
}

// ------------------------------------------------------------------ луки и стрелы
//
// Лук — тихое оружие (bow.js): выстрел не слышат ни машины, ни пояс. Лук — вещь с грейдом и прочностью (в
// выстрелах); стрелы — стопками, как патроны. dmg — множитель урона стрелы; speed — скорость стрелы при полном
// натяжении, м/с; draw — секунд до полного натяжения на экране (в шлеме тетиву тянут рукой).
export const BOWS = {
  bow_wood: { name: 'Wooden bow', color: 0x9a6b3a, limb: 0x8a5f35, dmg: 1, speed: 36, draw: 0.9, dur: 240, tier: TIER.wood },
  bow_iron: { name: 'Iron-limbed bow', color: IRON, limb: 0xb9bcc4, dmg: 1.35, speed: 44, draw: 1, dur: 480, tier: TIER.iron },
  bow_steel: { name: 'Steel recurve bow', color: STEEL, limb: 0x8497a6, dmg: 1.75, speed: 54, draw: 1.05, dur: 900, tier: TIER.steel },
  bow_compound: { name: 'Compound bow', color: 0x3c4450, limb: 0x2a2f38, dmg: 2.2, speed: 66, draw: 0.85, dur: 1600, tier: TIER.steel, cams: true },
};
for (const [id, b] of Object.entries(BOWS)) {
  b.id = id;
  item(id, b.name, 'bow', { tier: b.tier, color: b.color, icon: 'bow', inst: true, cls: 'bow', dur: b.dur });
}
// Стрелы. pen — класс пробития (как у патронов: новый пояс открывает новая стрела, а не лучший лук); dmg — урон
// из деревянного лука при полном натяжении; blast — разрывная: радиус взрыва (и она шумит, как граната).
export const ARROWS = {
  // 2026-12-12: урон всех стрел снижен в полтора раза (было 14, 20, 28, 34, 38, 42 и 45)
  arrow_wood: { pen: 0, dmg: 9.3 },
  arrow_stone: { pen: 0, dmg: 13.3 },
  arrow_iron: { pen: 0, dmg: 18.7 },
  arrow_steel: { pen: 1, dmg: 22.7 },
  arrow_ap: { pen: 2, dmg: 25.3 },
  arrow_t: { pen: 3, dmg: 28 },
  arrow_blast: { pen: 1, dmg: 30, blast: 3.2, boom: 0.7 },
};
item('arrow_wood', 'Wooden arrow', 'arrow', { color: 0x9a6b3a, icon: 'arrow', head: 0x7a5530 });
item('arrow_stone', 'Stone-tipped arrow', 'arrow', { color: 0x9aa0a6, icon: 'arrow', head: 0x8a9096 });
item('arrow_iron', 'Iron broadhead arrow', 'arrow', { color: IRON, icon: 'arrow', head: IRON });
item('arrow_steel', 'Steel bodkin arrow', 'arrow', { color: STEEL, icon: 'arrow', head: STEEL });
item('arrow_ap', 'Steel-core arrow', 'arrow', { color: 0x5a6a78, icon: 'arrow', head: 0x3c4a58 });
item('arrow_blast', 'Blast arrow', 'arrow', { color: 0xd04a30, icon: 'arrow', head: 0xd04a30 });
item('arrow_t', 'Tungsten-core arrow', 'arrow', { color: 0x3f5a78, icon: 'arrow', head: 0x2f4a68 });
// Лук берёт лучшую стрелу из тех, что есть; разрывную — только если её выбрали сами (кнопка второй руки).
export const ARROW_ORDER = ['arrow_t', 'arrow_ap', 'arrow_steel', 'arrow_iron', 'arrow_stone', 'arrow_wood', 'arrow_blast'];

// Налобный фонарь: своё место снаряжения (lamp). light — на сколько блоков бьёт луч, cone — половина угла луча
// (косинус края). Включают курком у головы, на экране — клавишей L. Не изнашивается.
item('headlamp', 'Headlamp', 'lamp', { color: 0xffe08a, icon: 'headlamp', slot: 'lamp', light: 20, cone: 0.8, inst: true, cls: 'lamp', dur: 1 });
item('headlamp_arc', 'Arc headlamp', 'lamp', { color: 0x9fe8ff, icon: 'headlamp', slot: 'lamp', light: 34, cone: 0.76, inst: true, cls: 'lamp', dur: 1 });
// очки ночного видения — следующая ступень фонаря: не луч, а всё вокруг видно в темноте на nv блоков, в зелёном
item('nvg', 'Night-vision goggles', 'lamp', { color: 0x58e07a, icon: 'nvg', slot: 'lamp', light: 0, cone: 1, nv: 48, inst: true, cls: 'lamp', dur: 1 });

// ------------------------------------------------------------------ завод

// Машины завода (что они делают — в factory.js). Лента и загрузчик — стопками, остальные — вещи с грейдом,
// как станки: грейд ускоряет машину и улучшает шансы того, что она делает. orient — встаёт выходом туда,
// куда смотрит тот, кто ставит.
const STACKED = new Set(['belt', 'loader', 'splitter', 'lift', 'pylon']);
for (const m of MACHINE_BLOCKS) {
  if (m.as) continue;
  item(m.id, m.label, 'machine', { place: machineBlock(m.id, 0), machine: m.id, orient: 'machine', color: m.color, icon: m.id === 'belt' ? 'belt' : 'machine',
    ...(STACKED.has(m.id) ? {} : { inst: true, cls: 'station', dur: 1 }) });
}
// Из чего строится то, что стоит на месте и работает: станки, сундуки, маяк и машины завода. Их не делают
// предметом: проект выбирают на вкладке BUILD и ставят прямо из деталей в сумке; разобранное возвращает ровно то
// же. Предметы станков и машин остались только как описание (имя, значок, блок) и ради старых сохранений, где
// они лежат в сумке или в сундуке. Порядок — порядок строк на вкладке: сначала мастерская, потом завод.
export const BUILD = {
  workbench: [['planks', 4]],
  furnace: [['stone', 8]],
  anvil: [['ingot_copper', 6], ['stone', 4]],
  kiln: [['ingot_copper', 4], ['bricks', 8]],
  gunbench: [['ingot_iron', 4], ['ingot_copper', 4], ['planks', 6]],
  chest: [['planks', 8]],
  chest_stone: [['stone', 12]],
  chest_sec: [['planks', 8], ['ingot_iron', 2]],
  beacon: [['powercell', 1], ['lens', 1], ['ingot_steel', 4]],
  belt: [['gear_iron', 1]],
  loader: [['ingot_iron', 2], ['gear_iron', 2]],
  splitter: [['ingot_iron', 2], ['gear_iron', 2]],
  lift: [['ingot_iron', 1], ['gear_iron', 1]],
  pylon: [['ingot_iron', 2], ['sheet_copper', 1]],
  boiler: [['sheet_copper', 6], ['ingot_iron', 4]],
  drill: [['ingot_iron', 6], ['gear_iron', 4], ['sheet_copper', 2]],
  smelter: [['ingot_iron', 4], ['sheet_copper', 2], ['stone', 12]],
  maker: [['ingot_iron', 6], ['gear_iron', 4], ['sheet_copper', 2]],
  recycler: [['ingot_iron', 6], ['gear_iron', 2], ['stone', 8]],
  deepdrill: [['ingot_steel', 8], ['gear_iron', 6], ['sheet_copper', 4]],
  farm: [['ingot_iron', 4], ['glass', 4], ['dirt', 4], ['log', 1]],
  generator: [['ingot_steel', 6], ['sheet_copper', 6], ['gear_iron', 4], ['plastic', 2]],
  turret: [['ingot_steel', 6], ['gear_iron', 4], ['lens', 1], ['plastic', 2]],
  // воздушный купол: внутри него среда топей не действует (blocks.js ENV.dome)
  dome: [['glass', 12], ['ingot_steel', 6], ['sheet_copper', 6], ['filter', 4]],
};
// Страница вкладки BUILD, на которой стоит вид: 'shop' — мастерская (станки, сундуки, маяк), 'factory' — завод.
export const buildPage = (kind) => (ITEMS[kind]?.machine ? 'factory' : 'shop');
// Буровые коронки — расходник бура: с грейдом, прочностью и свойствами, как инструмент.
item('bit_iron', 'Iron drill bit', 'bit', { color: 0xb9bcc4, icon: 'bit', speed: 1, inst: true, cls: 'bit', dur: 160 });
item('bit_steel', 'Steel drill bit', 'bit', { color: 0x8497a6, icon: 'bit', speed: 1.5, inst: true, cls: 'bit', dur: 420 });

// ------------------------------------------------------------------ рецепты

// в руках; известны сразу — только палка, факел и верёвка (basic)
recipe('planks', 4, [['log', 1]]);
recipe('stick', 4, [['planks', 2]], null, { basic: true });
retired('workbench', 1, [['planks', 4]]);
recipe('torch', 1, [['stick', 1], ['fiber', 1]], null, { basic: true });
recipe('torch', 4, [['stick', 1], ['coal', 1]]);
recipe('torch', 4, [['stick', 1], ['charcoal', 1]]);
recipe('string', 1, [['fiber', 3]], null, { basic: true });
recipe('cloth', 1, [['string', 2]]);
recipe('bandage', 1, [['cloth', 1]]);

// верстак
const W = 'workbench';
for (const [t, mat] of [[0, 'planks'], [1, 'stone']]) {
  const id = TIERS[t].id;
  recipe('pick_' + id, 1, [[mat, 3], ['stick', 2]], W);
  recipe('axe_' + id, 1, [[mat, 3], ['stick', 2]], W);
}
retired('furnace', 1, [['stone', 8]], W);
recipe('bricks', 1, [['brick', 4]], W);
recipe('door', 1, [['planks', 6]], W);
recipe('ladder', 3, [['stick', 7]], W);
recipe('stairs_planks', 4, [['planks', 6]], W);
recipe('fence', 3, [['planks', 2], ['stick', 4]], W);
recipe('table', 1, [['planks', 3], ['stick', 4]], W);
recipe('stool', 1, [['planks', 1], ['stick', 3]], W);
retired('chest', 1, [['planks', 8]], W);
recipe('stairs_stone', 4, [['stone', 6]], W);
recipe('stairs_bricks', 4, [['bricks', 6]], W);
retired('anvil', 1, [['ingot_copper', 6], ['stone', 4]], W);
recipe('powder', 6, [['niter', 2], ['sulfur', 1], ['charcoal', 1]], W);

// печь
const F = 'furnace';
for (const m of ['copper', 'lead', 'iron', 'zinc']) recipe('ingot_' + m, 1, [['ore_' + m, 1]], F, { fuel: 1 });
for (const m of ['copper', 'lead', 'iron', 'zinc']) recipe('ingot_' + m, 1, [['crushed_' + m, 1]], F, { fuel: 1 });
recipe('ingot_iron', 1, [['scrap', 2]], F, { fuel: 1 });
recipe('charcoal', 1, [['log', 1]], F, { fuel: 1 });
recipe('brick', 1, [['clay', 1]], F, { fuel: 1 });
recipe('glass', 1, [['sand', 1]], F, { fuel: 1 });

// печь для сплавов
const K = 'kiln';
recipe('ingot_brass', 4, [['ingot_copper', 3], ['ingot_zinc', 1]], K, { fuel: 2 });
recipe('ingot_steel', 2, [['ingot_iron', 2], ['coal', 2]], K, { fuel: 2 });

// наковальня: металл в инструменты, листы и броню
const A = 'anvil';
for (const id of ['copper', 'iron', 'steel']) {
  recipe('pick_' + id, 1, [['ingot_' + id, 3], ['stick', 2]], A);
  recipe('axe_' + id, 1, [['ingot_' + id, 3], ['stick', 2]], A);
}
recipe('sheet_copper', 2, [['ingot_copper', 1]], A);
recipe('sheet_brass', 2, [['ingot_brass', 1]], A);
recipe('plate_steel', 1, [['ingot_steel', 2]], A);
retired('kiln', 1, [['ingot_copper', 4], ['bricks', 8]], A);
recipe('lantern', 1, [['ingot_iron', 2], ['coal', 2], ['string', 1]], A);
recipe('knife_iron', 1, [['ingot_iron', 2], ['stick', 1]], A);
recipe('knife_steel', 1, [['ingot_steel', 3], ['stick', 1]], A);
recipe('helmet_iron', 1, [['ingot_iron', 3], ['cloth', 1]], A);
recipe('vest_iron', 1, [['ingot_iron', 6], ['cloth', 2]], A);
recipe('helmet_steel', 1, [['plate_steel', 2], ['cloth', 1]], A);
recipe('vest_steel', 1, [['plate_steel', 4], ['cloth', 2]], A);
retired('gunbench', 1, [['ingot_iron', 4], ['ingot_copper', 4], ['planks', 6]], A);

// оружейный верстак: детали, магазины и патроны
const G = 'gunbench';
recipe('frame_pistol', 1, [['ingot_iron', 2], ['planks', 1], ['actuator', 1]], G);
recipe('barrel_pistol', 1, [['ingot_iron', 2]], G);
recipe('slide_pistol', 1, [['ingot_iron', 2], ['actuator', 1]], G);
recipe('spring_pistol', 1, [['ingot_iron', 1]], G);
recipe('mag_pistol', 1, [['ingot_iron', 1], ['sheet_copper', 1]], G);
recipe('frame_carbine', 1, [['ingot_steel', 3], ['planks', 2], ['trigger_unit', 1]], G);
recipe('barrel_carbine', 1, [['ingot_steel', 3]], G);
recipe('slide_carbine', 1, [['ingot_steel', 2], ['trigger_unit', 1]], G);
recipe('spring_carbine', 1, [['ingot_steel', 1]], G);
recipe('mag_carbine', 1, [['ingot_steel', 1], ['sheet_brass', 1]], G);
// 2026-12-12: патроны вдвое дороже — гильз, пуль и капсюлей с заготовки выходит вдвое меньше (было 6, 6 и 12),
// заряд пороха вдвое больше (было 3 на шесть патронов). Сердечники (они идут и в стрелы) стоят прежнее.
recipe('case_copper', 3, [['sheet_copper', 1]], G);
recipe('case_brass', 3, [['sheet_brass', 1]], G);
recipe('bullet_lead', 3, [['ingot_lead', 1]], G);
recipe('bullet_fmj', 3, [['ingot_lead', 1], ['sheet_copper', 1]], G);
recipe('primer', 6, [['sheet_copper', 1], ['powder', 1]], G);
recipe('round_lead', 6, [['case_copper', 6], ['bullet_lead', 6], ['powder', 6], ['primer', 6]], G);
recipe('round_fmj', 6, [['case_brass', 6], ['bullet_fmj', 6], ['powder', 6], ['primer', 6]], G);

// завод: всё собирается на наковальне
recipe('gear_iron', 2, [['ingot_iron', 1]], A);
recipe('bit_iron', 1, [['ingot_iron', 2]], A);
recipe('bit_steel', 1, [['ingot_steel', 2]], A);
// новые рецепты — только в конец: конструктор помнит рецепт по номеру
retired('chest_stone', 1, [['stone', 12]], W);
// late — рецепт появился после того, как конструкторы запомнили номера своих рецептов: в его списке такой
// рецепт встаёт в самый конец, хотя группа у него своя
recipe('fiber', 3, [['log', 1]], null, { basic: true, late: true });

// ------------------------------------------------------------------ чертежи из бункеров
// Чертёж открывает то, чего иначе не сделать: машину (BUILD_PLAN), умение машины (sort — списки выходов
// разветвителя) или другой рецепт уже знакомой вещи (recipe с plan). Порядок — тот, в котором они достаются:
// терминал любого бункера отдаёт первый чертёж из списка, которого у игрока ещё нет. use — насколько полезен.
export const PLANS = [
  // дробление — не рецепт станка, а умение конструктора (группа CRUSH в factory.js): без чертежа её рецептов нет
  { id: 'crush', name: 'Ore crushing', use: 'very useful', text: 'A constructor crushes ore (CRUSH): one ore gives two crushed ore, and each smelts into an ingot — twice the metal' },
  { id: 'sort', name: 'Sorting splitter', use: 'very useful', text: 'A splitter output can be given a list: those things go only there, the rest are dealt among the other outputs' },
  { id: 'farm', name: 'Greenhouse', use: 'very useful', text: 'A machine in the BUILD tab that grows logs from power alone — wood, charcoal and fiber without trees' },
  { id: 'corned', name: 'Corned powder', use: 'very useful', text: 'The same saltpeter, sulfur and charcoal give 9 powder instead of 6' },
  { id: 'coalpowder', name: 'Coal powder', use: 'useful', text: 'Powder with coal in place of charcoal: no wood in the ammunition line' },
  { id: 'cases', name: 'Deep-drawn cases', use: 'useful', text: 'A sheet gives 4 cases instead of 3, copper or brass' },
  { id: 'gears', name: 'Cast gears', use: 'useful', text: 'An iron ingot gives 3 gears instead of 2' },
  { id: 'bandage', name: 'Field dressing', use: 'of limited use', text: 'A bandage straight from 4 plant fiber, by hand, without string and cloth' },
  { id: 'scrapbit', name: 'Scrap drill bit', use: 'of limited use', text: 'An iron drill bit from 6 scrap instead of iron ingots' },
];
export const PLAN = Object.fromEntries(PLANS.map((p) => [p.id, p]));
// Машины, которые не построить без чертежа.
export const BUILD_PLAN = { farm: 'farm' };
// Рецепты по чертежам: все late — в конце списка, чтобы номера прежних рецептов не сдвигались.
recipe('powder', 9, [['niter', 2], ['sulfur', 1], ['charcoal', 1]], W, { plan: 'corned', late: true });
recipe('powder', 6, [['niter', 2], ['sulfur', 1], ['coal', 1]], W, { plan: 'coalpowder', late: true });
recipe('case_copper', 4, [['sheet_copper', 1]], G, { plan: 'cases', late: true });
recipe('case_brass', 4, [['sheet_brass', 1]], G, { plan: 'cases', late: true });
recipe('gear_iron', 3, [['ingot_iron', 1]], A, { plan: 'gears', late: true });
recipe('bandage', 1, [['fiber', 4]], null, { plan: 'bandage', late: true });
recipe('bit_iron', 1, [['scrap', 6]], A, { plan: 'scrapbit', late: true });
// Маяк возрождения — из трофеев: ядро питания и линза с машин. late: в конструкторе его номер — в конце списка.
retired('beacon', 1, [['powercell', 1], ['lens', 1], ['ingot_steel', 4]], W, { late: true });

// ---- стадия 4: топи. Все рецепты late — в конструкторе их номера стоят в конце списка.
for (const m of ['tin']) recipe('ingot_' + m, 1, [['ore_' + m, 1]], F, { fuel: 1, late: true });
recipe('sheet_tin', 2, [['ingot_tin', 1]], A, { late: true });
recipe('filter_case', 2, [['sheet_tin', 1]], A, { late: true });
recipe('carbon', 2, [['coal', 3]], W, { late: true });
recipe('filter', 1, [['filter_case', 1], ['carbon', 2], ['cloth', 1]], W, { late: true });
// перегонка сланца — в печи для сплавов: три продукта из одного сырья (автопечь выдаёт их по очереди)
recipe('fuel', 1, [['shale', 2]], K, { fuel: 2, late: true });
recipe('lubricant', 1, [['shale', 2]], K, { fuel: 2, late: true });
recipe('plastic', 1, [['shale', 2]], K, { fuel: 2, late: true });
recipe('coating', 2, [['lubricant', 1], ['biomass', 2]], W, { late: true });
recipe('rod_steel', 2, [['ingot_steel', 1]], A, { late: true });
recipe('core_steel', 6, [['rod_steel', 1], ['lubricant', 1]], G, { late: true });
recipe('bullet_ap', 3, [['core_steel', 3], ['ingot_lead', 1], ['sheet_copper', 1]], G, { late: true });
recipe('round_ap', 6, [['case_brass', 6], ['bullet_ap', 6], ['powder', 6], ['primer', 6]], G, { late: true });
recipe('grenade', 2, [['sheet_tin', 1], ['powder', 6], ['primer', 1]], G, { late: true });
recipe('frame_smg', 1, [['ingot_steel', 3], ['plastic', 2], ['recoil_damper', 1]], G, { late: true });
recipe('barrel_smg', 1, [['rod_steel', 2]], G, { late: true });
recipe('slide_smg', 1, [['ingot_steel', 2], ['recoil_damper', 1]], G, { late: true });
recipe('spring_smg', 1, [['rod_steel', 1]], G, { late: true });
recipe('mag_smg', 1, [['ingot_steel', 1], ['sheet_tin', 1]], G, { late: true });

// ---- луки, стрелы и налобный фонарь. Все late: в конструкторе их номера — в конце списка.
// Стрелы с 2026-12-12 вдвое дороже: из тех же материалов выходит вдвое меньше (у разрывной стрела-основа
// подорожала сама, а пороха и капсюлей идёт по два на стрелу).
recipe('bow_wood', 1, [['stick', 3], ['string', 2]], W, { late: true });
recipe('arrow_wood', 2, [['stick', 2], ['fiber', 1]], null, { late: true });
recipe('arrow_stone', 2, [['stick', 2], ['stone', 1], ['fiber', 1]], W, { late: true });
recipe('bow_iron', 1, [['ingot_iron', 2], ['stick', 2], ['string', 2]], A, { late: true });
recipe('arrow_iron', 4, [['ingot_iron', 1], ['stick', 4], ['fiber', 2]], A, { late: true });
recipe('bow_steel', 1, [['ingot_steel', 3], ['stick', 2], ['string', 3]], A, { late: true });
recipe('arrow_steel', 4, [['ingot_steel', 1], ['stick', 4], ['fiber', 2]], A, { late: true });
recipe('bow_compound', 1, [['ingot_steel', 3], ['gear_iron', 2], ['plastic', 2], ['string', 3]], A, { late: true });
recipe('arrow_ap', 3, [['core_steel', 6], ['stick', 3], ['fiber', 2]], G, { late: true });
recipe('arrow_blast', 4, [['arrow_iron', 4], ['powder', 8], ['primer', 8]], G, { late: true });
recipe('headlamp', 1, [['ingot_iron', 2], ['glass', 1], ['coal', 2], ['cloth', 1]], A, { late: true });
recipe('headlamp_arc', 1, [['ingot_steel', 2], ['lens', 1], ['powercell', 1], ['cloth', 1]], A, { late: true });

// ---- стадия 5: Мёрзлое плато. Все late.
recipe('heater', 2, [['sheet_tin', 1], ['fuel', 1], ['cloth', 1]], W, { late: true });
recipe('wgrease', 2, [['lubricant', 1], ['lithium', 2]], W, { late: true });
recipe('ingot_aluminum', 1, [['ore_bauxite', 2], ['coal', 1]], K, { fuel: 2, late: true });
// линза — раньше только трофей с оптики машин — теперь плавится из кварца
recipe('lens', 1, [['quartz', 2]], K, { fuel: 2, late: true });
recipe('powder_tungsten', 1, [['ore_tungsten', 1], ['coal', 1]], K, { fuel: 2, late: true });
recipe('blank_tungsten', 1, [['powder_tungsten', 2]], K, { fuel: 3, late: true });
recipe('cellulose', 1, [['biomass', 2]], W, { late: true });
recipe('acid_nitric', 2, [['niter', 2], ['sulfur', 1]], K, { fuel: 1, late: true });
recipe('smokeless', 6, [['cellulose', 1], ['acid_nitric', 1]], W, { late: true });
recipe('core_tungsten', 6, [['blank_tungsten', 1], ['lubricant', 1]], G, { late: true });
recipe('bullet_t', 3, [['core_tungsten', 3], ['ingot_lead', 1], ['sheet_copper', 1]], G, { late: true });
recipe('round_t', 6, [['case_brass', 6], ['bullet_t', 6], ['smokeless', 6], ['primer', 6]], G, { late: true });
recipe('arrow_t', 3, [['core_tungsten', 6], ['stick', 3], ['fiber', 2]], G, { late: true });
recipe('frame_rifle', 1, [['ingot_aluminum', 3], ['plastic', 2], ['guide_servo', 1]], G, { late: true });
recipe('barrel_rifle', 1, [['rod_steel', 4]], G, { late: true });
recipe('slide_rifle', 1, [['ingot_steel', 2], ['ingot_aluminum', 1], ['guide_servo', 1]], G, { late: true });
recipe('spring_rifle', 1, [['rod_steel', 1]], G, { late: true });
recipe('mag_rifle', 1, [['ingot_aluminum', 1], ['sheet_tin', 1]], G, { late: true });

// ---- очки ночного видения: всё, кроме трофеев, — из Кислотных топей (пластик из сланца, биомасса — светящийся слой)
recipe('nvg', 1, [['plastic', 4], ['lens', 2], ['powercell', 1], ['sheet_tin', 2], ['biomass', 6]], A, { late: true });
recipe('concrete', 8, [['stone', 4], ['sand', 2], ['clay', 1], ['ingot_iron', 1]], W, { late: true });

// Разделы меню крафта.
export const CATEGORIES = [
  { id: 'basic', name: 'Basics' },
  { id: 'tool', name: 'Tools' },
  { id: 'weapon', name: 'Weapons' },
  { id: 'ammo', name: 'Ammo' },
  { id: 'armor', name: 'Armor' },
  { id: 'factory', name: 'Factory' },
  { id: 'mat', name: 'Materials' },
];
const AMMO_PARTS = new Set(['powder', 'primer', 'case_copper', 'case_brass', 'bullet_lead', 'bullet_fmj', 'bullet_ap', 'core_steel', 'rod_steel', 'bullet_t', 'core_tungsten', 'smokeless']);
for (const r of RECIPES) {
  const k = ITEMS[r.out].kind;
  r.cat = k === 'machine' || k === 'bit' || r.out === 'gear_iron' ? 'factory' : k === 'tool' ? 'tool' : k === 'weapon' || k === 'part' || k === 'mag' || k === 'throw' || k === 'bow' ? 'weapon' : k === 'ammo' || k === 'arrow' || AMMO_PARTS.has(r.out) ? 'ammo'
    : k === 'armor' || k === 'lamp' ? 'armor' : k === 'mat' || k === 'food' ? 'mat' : 'basic';
  r.time = r.fuel ? STATIONS[r.at].time : 0;
}

// Первый рецепт предмета (по нему чинят и переплавляют изделие).
export const recipeOf = (id) => RECIPES.find((r) => r.out === id) || null;

// Чем топить: предмет → единицы топлива.
export const FUELS = Object.values(ITEMS).filter((i) => i.fuel).sort((a, b) => b.fuel - a.fuel).map((i) => i.id);

// Что падает с блока: [предмет, сколько] или null. rnd — число 0..1.
// ------------------------------------------------------------------ стопки и ячейки сундука

// Стопка — сколько штук предмета лежит в одной ячейке сундука. Вещь с грейдом занимает ячейку одна. Сумка игрока
// стопок не знает: в ней нет предела. STACK — размер по умолчанию; мелочь для патронов и сами патроны лежат
// плотнее, еда, свет и машины — реже.
export const STACK = 100;
const STACK_KIND = { ammo: 200, food: 20, light: 50, machine: 50 };
const STACK_ID = { heater: 20, wgrease: 20, bullet_t: 200, core_tungsten: 200, smokeless: 200, filter: 20, coating: 20, fuel: 20, grenade: 20, bullet_ap: 200, core_steel: 200, powder: 200, primer: 200, case_copper: 200, case_brass: 200, bullet_lead: 200, bullet_fmj: 200, bandage: 20, sapling: 50, beacon: 10, door: 20, chest: 20, chest_sec: 20, chest_stone: 20 };
export function stackOf(id) {
  const it = ITEMS[id];
  if (!it || it.inst) return 1;
  return it.stack ?? STACK_ID[id] ?? STACK_KIND[it.kind] ?? STACK;
}

// Сундук: { items: [[предмет, сколько]…] — по записи на вид, gear: [вещи с грейдом], lim — предел для автоматики }.
// Ячеек в нём CHEST_CELLS; идут они так, как их показывает меню: сначала вещи с грейдом, потом виды по порядку,
// каждый — полными стопками и остатком.
export const CHEST_CELLS = 30;
// Сундук с разделами (c.sec): держит не больше secs видов вещей, каждого — не больше cells ячеек. Так один
// вид не забивает сундук, из которого машина берёт несколько видов сырья. Раздел занимает вид, который в нём
// лежит; опустев, раздел свободен — если игрок не закрепил его за видом (c.pins: [предмет или null] по разделам).
export const CHEST_SEC = { secs: 4, cells: 2 };
// Какой вид держит каждый раздел: [предмет или null…]. Закреплённые стоят на своих местах, остальные виды — в
// свободных разделах по порядку.
export function chestSecs(c) {
  const out = [];
  for (let i = 0; i < CHEST_SEC.secs; i++) out.push(c.pins?.[i] && ITEMS[c.pins[i]] ? c.pins[i] : null);
  const add = (id) => { if (out.includes(id)) return; const i = out.indexOf(null); if (i >= 0) out[i] = id; else out.push(id); };
  for (const q of c.gear || []) add(q.id);
  for (const q of c.items) add(q[0]);
  return out;
}
// Сколько штук вида id лежит в сундуке (вещей с грейдом — сколько таких вещей).
export function chestCount(c, id) {
  if (ITEMS[id]?.inst) { let n = 0; for (const q of c.gear || []) if (q.id === id) n++; return n; }
  return c.items.find((q) => q[0] === id)?.[1] || 0;
}
// Сколько ещё штук вида id примет сундук с разделами: у вида должен быть раздел (свой или свободный).
function secRoom(c, id) {
  const secs = chestSecs(c);
  if (!ITEMS[id] || (!secs.includes(id) && !secs.includes(null))) return 0;
  return Math.max(0, CHEST_SEC.cells * stackOf(id) - chestCount(c, id));
}
// Войдёт ли в сундук ещё одна вещь с грейдом q (lim — сколько ячеек можно занимать).
export const chestFits = (c, q, lim = CHEST_CELLS) => (c.sec ? chestRoom(c, q.id) > 0 : chestCells(c) < lim);
export function chestCells(c) {
  let n = c.gear ? c.gear.length : 0;
  for (const q of c.items) n += Math.ceil(q[1] / stackOf(q[0]));
  return n;
}
// Сколько ещё штук предмета id войдёт в сундук, если заполнять можно только первые lim ячеек (игроку — все,
// автоматике — сколько он ей оставил): место в неполной стопке этого вида, если она лежит в этих ячейках, и
// свободные ячейки целиком. Сундук, переполненный в старом сохранении, ничего не принимает, пока не опустеет.
export function chestRoom(c, id, lim = CHEST_CELLS) {
  if (c.sec) return secRoom(c, id);
  const st = stackOf(id);
  let used = c.gear ? c.gear.length : 0, last = -1, part = 0;
  for (const q of c.items) {
    used += Math.ceil(q[1] / stackOf(q[0]));
    if (q[0] === id) { last = used - 1; part = q[1] % st ? st - (q[1] % st) : 0; }
  }
  return (part && last < lim ? part : 0) + Math.max(0, lim - used) * st;
}

export function dropOf(block, rnd) {
  const d = BLOCKS[block].drop;
  if (!d) return null;
  if (d[2] !== undefined && rnd > d[2]) return null;
  return d;
}

// Проверка дерева рецептов: начиная с пустых рук, идём по уровням кирки и смотрим, что становится доступно.
// Возвращает список проблем (пустой — всё достижимо) и порядок, в котором открываются кирки.
// gate — необязательные запреты (исследования, research.js): { tick(have) — шаг, вернуть true, если что-то
// открылось; recipe(r), build(kind) — можно ли уже }.
export function progression(gate) {
  const have = new Set(['log', 'fiber', 'stick', 'sapling', 'dirt', 'sand', 'gravel', 'snow', 'clay', 'glowcap', 'scrap', 'biomass', 'lens', 'powercell', 'gun_blank', 'core_director', 'medkit', 'actuator', 'trigger_unit', 'recoil_damper', 'guide_servo', ...Object.keys(ATTACH)]);
  const stations = new Set();
  const order = [];
  let pick = -1, changed = true;
  const mineable = () => {
    for (const b of BLOCKS) {
      if (!b.drop || b.tool !== 'pick' || b.need > pick) continue;
      if (b.need >= 0 && pick < 0) continue;
      have.add(b.drop[0]);
    }
  };
  while (changed) {
    changed = false;
    mineable();
    if (gate?.tick(have)) changed = true;
    // машины строятся из деталей без станка
    // (блок станка «добывается» киркой и попадает в have раньше, чем станок построен: станок считается отдельно)
    for (const [id, ins] of Object.entries(BUILD)) {
      const st = ITEMS[id].kind === 'station';
      if ((st ? stations.has(id) : have.has(id)) || (gate && !gate.build(id)) || !ins.every(([i]) => have.has(i))) continue;
      have.add(id);
      if (st) stations.add(id);
      changed = true;
    }
    // дроблёная руда — из дробилки, а не из рецепта
    if (have.has('maker')) for (const m of ['copper', 'lead', 'iron', 'zinc']) if (have.has('ore_' + m) && !have.has('crushed_' + m)) { have.add('crushed_' + m); changed = true; }
    for (const r of RECIPES) {
      if (have.has(r.out) && (ITEMS[r.out].kind !== 'station' || stations.has(r.out))) continue;
      if (r.at && !stations.has(r.at)) continue;
      if (gate && !gate.recipe(r)) continue;
      if (!r.ins.every(([id]) => have.has(id))) continue;
      have.add(r.out);
      changed = true;
      const it = ITEMS[r.out];
      if (it.kind === 'station') stations.add(r.out);
      if (it.tool === 'pick' && it.tier > pick) { pick = it.tier; order.push(it.id); }
    }
  }
  // оружие собирают из деталей: оно есть, если есть все четыре
  for (const g of Object.values(GUNS)) if (Object.values(g.parts).every((p) => have.has(p))) have.add(g.id);
  const problems = [];
  for (const r of RECIPES) {
    for (const [id] of r.ins) if (!ITEMS[id]) problems.push(`recipe for ${r.out}: unknown item ${id}`);
    if (!ITEMS[r.out]) problems.push(`unknown output ${r.out}`);
    else if (!have.has(r.out)) problems.push(`unreachable: ${r.out}`);
  }
  for (const b of BLOCKS) if (b.drop && !ITEMS[b.drop[0]]) problems.push(`block ${b.name} drops unknown ${b.drop[0]}`);
  for (const it of Object.values(ITEMS)) if (!have.has(it.id)) problems.push(`no way to get ${it.id}`);
  return { problems, order };
}
