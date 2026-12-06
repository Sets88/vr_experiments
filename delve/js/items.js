import { B, BLOCKS, TIERS, TIER, ORES, toolSpeed } from './blocks.js';

// Предметы и рецепты. Почти всё здесь порождается из списка материалов TIERS: у каждого уровня есть кирка,
// топор, меч, щит и четыре части брони, а чем их делать и из чего — зависит от «эпохи» уровня:
//   дерево и камень — на верстаке из досок, камня, шкур и костей;
//   медь … электрум — на наковальне из слитков;
//   титан … иридий  — на слесарном станке из листов и прутков;
//   эмберит … звёздный металл — в дуговой кузне, с сердечником из драгоценного камня.
// Модуль не зависит от three.js: дерево рецептов проверяется в node (см. progression в конце).

export const ITEMS = {};
export const RECIPES = [];

const ARMOR_SLOTS = ['head', 'chest', 'legs', 'feet'];
const ARMOR_WEIGHT = { head: 0.2, chest: 0.35, legs: 0.3, feet: 0.15 };
export const SLOTS = [...ARMOR_SLOTS, 'off'];

function item(id, name, kind, o = {}) {
  ITEMS[id] = { id, name, kind, tier: -1, color: 0xffffff, icon: kind, ...o };
  return id;
}

// out — что получится, n — сколько; ins — [[предмет, сколько]…], первым — главный материал: рецепт появляется
// у игрока, когда тот его добыл; at — станок (null — в руках);
// basic — рецепт известен с самого начала; fuel и time — для плавки.
function recipe(out, n, ins, at = null, o = {}) {
  RECIPES.push({ id: RECIPES.length, out, n, ins, at, basic: false, fuel: 0, time: 0, ...o });
}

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
// для дома. orient — блок встаёт по-разному смотря откуда его ставят; place — первое из его положений
blockItem('glass', B.GLASS, { icon: 'glass' });
blockItem('door', B.DOOR_000, { icon: 'door', orient: 'door', fuel: 1 });
blockItem('ladder', B.LADDER_0, { icon: 'ladder', orient: 'ladder', fuel: 1 });
blockItem('stairs_planks', B.STAIRS_PLANKS_0, { icon: 'stairs', orient: 'stairs', fuel: 1 });
blockItem('stairs_stone', B.STAIRS_STONE_0, { icon: 'stairs', orient: 'stairs' });
blockItem('stairs_bricks', B.STAIRS_BRICKS_0, { icon: 'stairs', orient: 'stairs' });
blockItem('fence', B.FENCE, { icon: 'fence', fuel: 1 });
blockItem('table', B.TABLE, { icon: 'table' });
blockItem('stool', B.STOOL, { icon: 'table' });
blockItem('flowerpot', B.FLOWERPOT, { icon: 'pot' });
blockItem('chest', B.CHEST, { icon: 'chest' });

item('stick', 'Stick', 'mat', { color: 0x9a6b3a, icon: 'stick' });
item('fiber', 'Plant fiber', 'mat', { color: 0x8fb04a, icon: 'fiber' });
item('string', 'String', 'mat', { color: 0xe6e2d0, icon: 'string' });
item('hide', 'Hide', 'mat', { color: 0x9a6a44, icon: 'hide' });
item('strap', 'Leather strap', 'mat', { color: 0x7a4e2c, icon: 'strap' });
item('padding', 'Padding', 'mat', { color: 0xb08a6a, icon: 'hide' });
item('bone', 'Bone', 'mat', { color: 0xe8e2cc, icon: 'bone' });
item('clay', 'Clay', 'mat', { color: 0x9aa3ad, icon: 'lump' });
item('brick', 'Brick', 'mat', { color: 0xa4533c, icon: 'ingot' });
item('coal', 'Coal', 'mat', { color: 0x26262b, icon: 'lump', fuel: 8 });
item('charcoal', 'Charcoal', 'mat', { color: 0x3a3430, icon: 'lump', fuel: 8 });
item('glowcap', 'Glowcap', 'food', { color: 0x7de8d0, icon: 'mushroom', heal: 6 });
item('raw_meat', 'Raw meat', 'food', { color: 0xc8504a, icon: 'meat', heal: 8 });
item('cooked_meat', 'Cooked meat', 'food', { color: 0x9a5a30, icon: 'meat', heal: 35 });

for (const o of ORES) {
  if (o.gem) item(o.id, o.name, 'mat', { color: o.color, icon: 'gem' });
  else if (o.id !== 'coal') item('ore_' + o.id, `${o.name} ore`, 'mat', { color: o.color, icon: 'lump' });
}
for (let t = 2; t < TIERS.length; t++) {
  const T = TIERS[t];
  item('ingot_' + T.id, `${T.name} ingot`, 'mat', { color: T.color, icon: 'ingot', tier: t });
}
item('ingot_tin', 'Tin ingot', 'mat', { color: 0xcfd6c8, icon: 'ingot' });   // олово — не уровень, а добавка к бронзе
const PLATED = [TIER.steel, ...TIERS.map((_, i) => i).filter((i) => i >= TIER.titanium)];
for (const t of PLATED) {
  const T = TIERS[t];
  item('plate_' + T.id, `${T.name} plate`, 'mat', { color: T.color, icon: 'plate', tier: t });
  item('rod_' + T.id, `${T.name} rod`, 'mat', { color: T.color, icon: 'rod', tier: t });
}
item('gear', 'Steel gear', 'mat', { color: TIERS[TIER.steel].color, icon: 'gear' });
const CORES = { emberite: 'ruby', azurium: 'sapphire', voidsteel: 'emerald', starmetal: 'diamond' };
for (const gem of Object.values(CORES)) {
  const o = ORES.find((x) => x.id === gem);
  item('core_' + gem, `${o.name} core`, 'mat', { color: o.color, icon: 'core' });
}

// ------------------------------------------------------------------ свет и станки

item('torch', 'Torch', 'light', { place: B.TORCH, color: 0xffb040, icon: 'torch', light: 9 });
item('lantern', 'Lantern', 'light', { place: B.LANTERN, color: 0xffe08a, icon: 'lantern', light: 14 });

export const STATIONS = {
  workbench: { name: 'Workbench', tag: 'Bench', block: B.WORKBENCH },
  furnace: { name: 'Furnace', tag: 'Furnace', block: B.FURNACE, smelt: true, time: 4 },
  anvil: { name: 'Anvil', tag: 'Anvil', block: B.ANVIL },
  kiln: { name: 'Alloy kiln', tag: 'Kiln', block: B.KILN, smelt: true, time: 6 },
  blast: { name: 'Blast furnace', tag: 'Blast', block: B.BLAST, smelt: true, time: 8 },
  machine: { name: 'Machine bench', tag: 'Machine', block: B.MACHINE },
  arcforge: { name: 'Arc forge', tag: 'Arc forge', block: B.ARCFORGE, smelt: true, time: 10 },
};
for (const [id, s] of Object.entries(STATIONS)) {
  s.id = id;
  item(id, s.name, 'station', { place: s.block, color: colorOf(s.block), icon: 'station' });
}

// ------------------------------------------------------------------ снаряжение по уровням

const pow = (base, t, k = 1.2) => Math.round(base * k ** t);
export const armorName = (t) => (t === 0 ? 'Hide' : t === 1 ? 'Bone' : TIERS[t].name);
const PIECE = { head: ['helmet', 'helmet'], chest: ['chest', 'chestplate'], legs: ['legs', 'leggings'], feet: ['boots', 'boots'] };

TIERS.forEach((T, t) => {
  item('pick_' + T.id, `${T.name} pickaxe`, 'tool', { tier: t, color: T.color, icon: 'pick', tool: 'pick', speed: toolSpeed(t), dmg: pow(3, t) });
  item('axe_' + T.id, `${T.name} axe`, 'tool', { tier: t, color: T.color, icon: 'axe', tool: 'axe', speed: toolSpeed(t), dmg: pow(5, t) });
  item('sword_' + T.id, `${T.name} sword`, 'weapon', { tier: t, color: T.color, icon: 'sword', dmg: pow(8, t) });
  item('shield_' + T.id, `${T.name} shield`, 'shield', { tier: t, color: T.color, icon: 'shield', slot: 'off', block: Math.min(0.95, 0.45 + 0.03 * t) });
  for (const slot of ARMOR_SLOTS) {
    const [key, word] = PIECE[slot];
    item(`${key}_${T.id}`, `${armorName(t)} ${word}`, 'armor', {
      tier: t, color: t === 0 ? 0x9a6a44 : t === 1 ? 0xe8e2cc : T.color, icon: key, slot, armor: ARMOR_WEIGHT[slot] * (t + 1),
    });
  }
});

// луки: mult — множитель урона стрелы; стрелы: dmg — урон при полном натяжении
const BOWS = [['wood', 'Wooden bow'], ['iron', 'Iron-bound bow'], ['titanium', 'Compound bow'], ['starmetal', 'Starmetal bow']];
for (const [mat, name] of BOWS) {
  const t = TIER[mat];
  item('bow_' + mat, name, 'bow', { tier: t, color: TIERS[t].color, icon: 'bow', mult: 1.2 ** t });
}
item('arrow', 'Stone arrow', 'arrow', { color: 0x8d8f92, icon: 'arrow', dmg: 11, tier: 1 });
item('arrow_iron', 'Iron arrow', 'arrow', { color: 0xc4c8cc, icon: 'arrow', dmg: 15, tier: 4 });
item('arrow_titanium', 'Titanium arrow', 'arrow', { color: 0x9fb4c6, icon: 'arrow', dmg: 21, tier: 9 });
export const ARROWS = ['arrow_titanium', 'arrow_iron', 'arrow'];   // лук берёт лучшие из тех, что есть

// ------------------------------------------------------------------ рецепты

// в руках, известны сразу
recipe('planks', 4, [['log', 1]], null, { basic: true });
recipe('stick', 4, [['planks', 2]], null, { basic: true });
recipe('workbench', 1, [['planks', 4]], null, { basic: true });
recipe('torch', 1, [['stick', 1], ['fiber', 1]], null, { basic: true });
recipe('torch', 4, [['stick', 1], ['coal', 1]]);
recipe('torch', 4, [['stick', 1], ['charcoal', 1]]);
recipe('string', 1, [['fiber', 3]], null, { basic: true });
recipe('strap', 2, [['hide', 1]]);

// верстак: дерево, камень, шкуры и кости
const W = 'workbench';
for (const [t, mat] of [[0, 'planks'], [1, 'stone']]) {
  const id = TIERS[t].id, basic = t === 0;
  recipe('pick_' + id, 1, [[mat, 3], ['stick', 2]], W, { basic });
  recipe('axe_' + id, 1, [[mat, 3], ['stick', 2]], W, { basic });
  recipe('sword_' + id, 1, [[mat, 2], ['stick', 1]], W, { basic });
  recipe('shield_' + id, 1, t ? [[mat, 6], ['planks', 2]] : [[mat, 6], ['stick', 1]], W, { basic });
}
recipe('helmet_wood', 1, [['hide', 3]], W);
recipe('chest_wood', 1, [['hide', 5]], W);
recipe('legs_wood', 1, [['hide', 4]], W);
recipe('boots_wood', 1, [['hide', 2]], W);
recipe('helmet_stone', 1, [['bone', 4], ['string', 1]], W);
recipe('chest_stone', 1, [['bone', 7], ['string', 2]], W);
recipe('legs_stone', 1, [['bone', 6], ['string', 2]], W);
recipe('boots_stone', 1, [['bone', 3], ['string', 1]], W);
recipe('bow_wood', 1, [['stick', 3], ['string', 3]], W, { basic: true });
recipe('arrow', 4, [['stick', 1], ['stone', 1]], W, { basic: true });
recipe('furnace', 1, [['stone', 8]], W);
recipe('bricks', 1, [['brick', 4]], W);
// дом
recipe('door', 1, [['planks', 6]], W, { basic: true });
recipe('ladder', 3, [['stick', 7]], W, { basic: true });
recipe('stairs_planks', 4, [['planks', 6]], W, { basic: true });
recipe('fence', 3, [['planks', 2], ['stick', 4]], W, { basic: true });
recipe('table', 1, [['planks', 3], ['stick', 4]], W, { basic: true });
recipe('stool', 1, [['planks', 1], ['stick', 3]], W, { basic: true });
recipe('chest', 1, [['planks', 8]], W, { basic: true });
recipe('stairs_stone', 4, [['stone', 6]], W);
recipe('stairs_bricks', 4, [['bricks', 6]], W);
recipe('flowerpot', 1, [['brick', 1], ['fiber', 2]], W);
recipe('anvil', 1, [['ingot_copper', 6], ['stone', 4]], W);
recipe('padding', 1, [['hide', 2], ['string', 2]], W);

// печь
const F = 'furnace';
for (const m of ['copper', 'tin', 'iron', 'silver', 'gold']) {
  recipe('ingot_' + m, 1, [['ore_' + m, 1]], F, { fuel: 1 });
}
recipe('charcoal', 1, [['log', 1]], F, { fuel: 1 });
recipe('brick', 1, [['clay', 1]], F, { fuel: 1 });
recipe('glass', 1, [['sand', 1]], F, { fuel: 1 });
recipe('cooked_meat', 1, [['raw_meat', 1]], F, { fuel: 1 });

// печь для сплавов
const K = 'kiln';
recipe('ingot_bronze', 4, [['ingot_copper', 3], ['ingot_tin', 1]], K, { fuel: 2 });
recipe('ingot_steel', 2, [['ingot_iron', 2], ['coal', 2]], K, { fuel: 2 });
recipe('ingot_electrum', 2, [['ingot_silver', 1], ['ingot_gold', 1]], K, { fuel: 2 });

// наковальня: медь … электрум
const A = 'anvil';
for (let t = TIER.copper; t <= TIER.electrum; t++) {
  const id = TIERS[t].id, ing = 'ingot_' + id;
  recipe('pick_' + id, 1, [[ing, 3], ['stick', 2], ['strap', 1]], A);
  recipe('axe_' + id, 1, [[ing, 3], ['stick', 2], ['strap', 1]], A);
  recipe('sword_' + id, 1, [[ing, 3], ['stick', 1], ['strap', 1]], A);
  recipe('shield_' + id, 1, [[ing, 5], ['planks', 2], ['strap', 2]], A);
  recipe('helmet_' + id, 1, [[ing, 4], ['strap', 1]], A);
  recipe('chest_' + id, 1, [[ing, 7], ['strap', 2]], A);
  recipe('legs_' + id, 1, [[ing, 6], ['strap', 2]], A);
  recipe('boots_' + id, 1, [[ing, 3], ['strap', 1]], A);
}
recipe('kiln', 1, [['ingot_copper', 4], ['bricks', 8]], A);
recipe('lantern', 1, [['ingot_iron', 2], ['coal', 2], ['string', 1]], A);
recipe('bow_iron', 1, [['ingot_iron', 2], ['stick', 2], ['string', 3]], A);
recipe('arrow_iron', 8, [['ingot_iron', 1], ['stick', 2]], A);
recipe('plate_steel', 1, [['ingot_steel', 2]], A);
recipe('rod_steel', 2, [['ingot_steel', 1]], A);
recipe('gear', 1, [['plate_steel', 1], ['rod_steel', 1]], A);
recipe('blast', 1, [['plate_steel', 6], ['bricks', 8], ['coal', 8]], A);
recipe('machine', 1, [['plate_steel', 6], ['gear', 4], ['planks', 8]], A);

// домна
for (const m of ['titanium', 'cobalt', 'tungsten', 'platinum', 'iridium']) recipe('ingot_' + m, 1, [['ore_' + m, 1]], 'blast', { fuel: 2 });

// слесарный станок: титан … иридий; дуговая кузня: эмберит … звёздный металл
const Mb = 'machine', Af = 'arcforge';
for (let t = TIER.titanium; t < TIERS.length; t++) {
  const id = TIERS[t].id, at = t >= TIER.emberite ? Af : Mb, pl = 'plate_' + id, rod = 'rod_' + id;
  const core = CORES[id] ? [['core_' + CORES[id], 1]] : null;
  recipe(pl, 1, [['ingot_' + id, 2]], at);
  recipe(rod, 2, [['ingot_' + id, 1]], at);
  recipe('pick_' + id, 1, [[pl, 2], [rod, 2], ...(core || [['gear', 1]])], at);
  recipe('axe_' + id, 1, [[pl, 2], [rod, 2], ...(core || [['gear', 1]])], at);
  recipe('sword_' + id, 1, [[pl, 3], [rod, 1], ...(core || [['strap', 1]])], at);
  recipe('shield_' + id, 1, [[pl, 4], [rod, 1], ['padding', 1]], at);
  recipe('helmet_' + id, 1, [[pl, 3], ['padding', 1]], at);
  recipe('chest_' + id, 1, [[pl, 5], ['padding', 2], ...(core || [])], at);
  recipe('legs_' + id, 1, [[pl, 4], ['padding', 2]], at);
  recipe('boots_' + id, 1, [[pl, 2], ['padding', 1]], at);
}
recipe('bow_titanium', 1, [['rod_titanium', 3], ['gear', 2], ['string', 4]], Mb);
recipe('arrow_titanium', 12, [['rod_titanium', 1], ['stick', 2]], Mb);
for (const gem of Object.values(CORES)) recipe('core_' + gem, 1, [['plate_iridium', 1], [gem, 1]], Mb);
recipe('arcforge', 1, [['plate_iridium', 8], ['gear', 4], ['diamond', 2], ['ruby', 2], ['sapphire', 2], ['emerald', 2]], Mb);
for (const m of ['emberite', 'azurium', 'starmetal']) recipe('ingot_' + m, 1, [['ore_' + m, 1]], Af, { fuel: 3 });
recipe('ingot_voidsteel', 2, [['ingot_emberite', 1], ['ingot_azurium', 1], ['ingot_iridium', 1]], Af, { fuel: 3 });
recipe('bow_starmetal', 1, [['rod_starmetal', 3], ['core_diamond', 1], ['string', 4]], Af);

// Разделы меню крафта.
export const CATEGORIES = [
  { id: 'basic', name: 'Basics' },
  { id: 'tool', name: 'Tools' },
  { id: 'weapon', name: 'Weapons' },
  { id: 'armor', name: 'Armor' },
  { id: 'mat', name: 'Materials' },
];
for (const r of RECIPES) {
  const k = ITEMS[r.out].kind;
  r.cat = k === 'tool' ? 'tool' : k === 'weapon' || k === 'shield' || k === 'bow' || k === 'arrow' ? 'weapon'
    : k === 'armor' ? 'armor' : k === 'mat' || k === 'food' ? 'mat' : 'basic';
  r.time = r.fuel ? STATIONS[r.at].time : 0;
}

// Чем топить: предмет → единицы топлива.
export const FUELS = Object.values(ITEMS).filter((i) => i.fuel).sort((a, b) => b.fuel - a.fuel).map((i) => i.id);

// Что падает с блока: [предмет, сколько] или null. rnd — число 0..1.
export function dropOf(block, rnd) {
  const d = BLOCKS[block].drop;
  if (!d) return null;
  if (d[2] !== undefined && rnd > d[2]) return null;
  return d;
}

// Проверка дерева рецептов: начиная с пустых рук, идём по уровням кирки и смотрим, что становится доступно.
// Возвращает список проблем (пустой — всё достижимо) и порядок, в котором открываются кирки.
export function progression() {
  const have = new Set(['log', 'fiber', 'stick', 'dirt', 'sand', 'gravel', 'snow', 'clay', 'hide', 'bone', 'raw_meat', 'glowcap', 'string']);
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
    for (const r of RECIPES) {
      if (have.has(r.out) && (ITEMS[r.out].kind !== 'station' || stations.has(r.out))) continue;
      if (r.at && !stations.has(r.at)) continue;
      if (!r.ins.every(([id]) => have.has(id))) continue;
      have.add(r.out);
      changed = true;
      const it = ITEMS[r.out];
      if (it.kind === 'station') stations.add(r.out);
      if (it.tool === 'pick' && it.tier > pick) { pick = it.tier; order.push(it.id); }
    }
  }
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
