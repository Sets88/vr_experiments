import { ITEMS } from './items.js';
import { LOOT } from './loot.js';

// Рецепты, разбор мебели и «откуда что берётся». Чистый модуль — проверяется в node.
//
// at — где делают: 'hand' — с рук, 'bench' — на верстаке, 'stove' — на печи. Печь на каждое дело сжигает
// кусок дерева (он уже в cost). repair — починка: возвращает полную прочность оружию или инструменту.

export const RECIPES = [
  { id: 'bandage', out: 'bandage', n: 1, at: 'hand', cost: { cloth: 2 } },
  { id: 'club', out: 'club', n: 1, at: 'hand', cost: { wood: 2, nails: 4 } },
  { id: 'firebomb', out: 'firebomb', n: 1, at: 'hand', cost: { glass: 1, cloth: 1, glue: 1 } },
  { id: 'nails', out: 'nails', n: 6, at: 'bench', cost: { iron: 1 } },
  { id: 'arrow', out: 'arrow', n: 4, at: 'bench', cost: { wood: 1, iron: 1 } },
  // стрелы под классы: стальные — на наковальне без чертежа, дальше — по тем же чертежам, что патроны того же класса
  { id: 'arrow_steel', out: 'arrow_steel', n: 4, at: 'anvil', cost: { wood: 1, sheet: 1 } },
  { id: 'arrow_cored', out: 'arrow_cored', n: 4, at: 'anvil', bp: 'core', cost: { wood: 1, sheet: 2 } },
  { id: 'arrow_tung', out: 'arrow_tung', n: 4, at: 'anvil', bp: 'tungsten', cost: { wood: 1, tungsten: 1 } },
  { id: 'arrow_pen', out: 'arrow_pen', n: 4, at: 'anvil', bp: 'pen4', cost: { wood: 1, hubsteel: 1, tungsten: 1 } },
  { id: 'knife', out: 'knife', n: 1, at: 'bench', cost: { iron: 2, cloth: 1 } },
  { id: 'bat', out: 'bat', n: 1, at: 'bench', cost: { wood: 3, tape: 1 } },
  { id: 'spear', out: 'spear', n: 1, at: 'bench', cost: { wood: 3, iron: 2, tape: 1 } },
  { id: 'bow', out: 'bow', n: 1, at: 'bench', cost: { wood: 3, cloth: 2, glue: 1 } },
  { id: 'xbow', out: 'xbow', n: 1, at: 'bench', bp: 'xbow', cost: { wood: 4, iron: 2, spring: 2, wire: 2 } },
  { id: 'hammer', out: 'hammer', n: 1, at: 'bench', cost: { iron: 2, wood: 1 } },
  { id: 'crowbar', out: 'crowbar', n: 1, at: 'bench', cost: { iron: 3 } },
  { id: 'chute', out: 'chute', n: 1, at: 'bench', cost: { cloth: 10, wire: 4, leather: 2 } },
  { id: 'picks', out: 'picks', n: 3, at: 'bench', cost: { spring: 2, iron: 1 } },
  { id: 'medkit', out: 'medkit', n: 1, at: 'bench', cost: { bandage: 2, pills: 1, tape: 1 } },
  // надеваемое (wear.js): выходит с грейдом и ложится на своё место, если оно свободно, иначе — в сумку
  { id: 'pack_sack', out: 'pack_sack', n: 1, at: 'hand', cost: { cloth: 4, tape: 1 } },
  { id: 'pack', out: 'pack', n: 1, at: 'bench', bp: 'pack', cost: { cloth: 6, leather: 3, tape: 2 } },
  { id: 'pack_hike', out: 'pack_hike', n: 1, at: 'bench', bp: 'hikepack', cost: { cloth: 6, leather: 4, rubber: 2, plastic: 2, wire: 2 } },
  { id: 'pack_frame', out: 'pack_frame', n: 1, at: 'anvil', bp: 'framepack', cost: { iron: 4, sheet: 2, cloth: 6, leather: 4 } },
  { id: 'headlamp', out: 'headlamp', n: 1, at: 'bench', cost: { flashlight: 1, tape: 1, cloth: 1 } },
  { id: 'nvg', out: 'nvg', n: 1, at: 'bench', bp: 'nvg', cost: { electronics: 6, glass: 2, wire: 3, hubsteel: 1 } },
  { id: 'vest_soft', out: 'vest_soft', n: 1, at: 'bench', cost: { cloth: 6, leather: 3, tape: 2 } },
  { id: 'vest_plate', out: 'vest_plate', n: 1, at: 'anvil', bp: 'carrier', cost: { sheet: 4, cloth: 4, leather: 2 } },
  { id: 'vest_heavy', out: 'vest_heavy', n: 1, at: 'anvil', bp: 'heavyvest', cost: { sheet: 4, tungsten: 3, leather: 3, cloth: 2 } },
  { id: 'boil', out: 'water', n: 2, at: 'stove', cost: { dwater: 2, wood: 1 } },
  { id: 'meal', out: 'meal', n: 1, at: 'stove', cost: { grain: 1, water: 1, wood: 1 } },
  { id: 'sheet', out: 'sheet', n: 1, at: 'anvil', cost: { iron: 3 } },
  { id: 'machete', out: 'machete', n: 1, at: 'anvil', cost: { iron: 4, wood: 1, leather: 1 } },
  { id: 'blade', out: 'blade', n: 1, at: 'anvil', bp: 'blade', cost: { iron: 4, sheet: 1, leather: 1 } },
  { id: 'sledge', out: 'sledge', n: 1, at: 'anvil', bp: 'sledge', cost: { iron: 6, sheet: 2, wood: 2, rubber: 1 } },
  { id: 'cleaver', out: 'cleaver', n: 1, at: 'anvil', bp: 'cleaver', cost: { tungsten: 2, sheet: 1, iron: 2, leather: 1 } },
  { id: 'ammo9', out: 'ammo9', n: 6, at: 'press', cost: { casing: 6, lead: 1, powder: 1, primer: 6 } },
  { id: 'ammo9j', out: 'ammo9j', n: 6, at: 'press', bp: 'jacket', cost: { casing: 6, lead: 1, powder: 1, primer: 6, wire: 1 } },
  { id: 'ammo76', out: 'ammo76', n: 5, at: 'press', cost: { casing: 5, lead: 2, powder: 2, primer: 5 } },
  { id: 'ammo76j', out: 'ammo76j', n: 5, at: 'press', bp: 'jacket', cost: { casing: 5, lead: 2, powder: 2, primer: 5, wire: 1 } },
  { id: 'shell', out: 'shell', n: 4, at: 'press', bp: 'shell', cost: { plastic: 1, paper: 1, lead: 2, powder: 2, primer: 4 } },
  { id: 'slug', out: 'slug', n: 4, at: 'press', bp: 'shell', cost: { plastic: 1, iron: 1, lead: 2, powder: 2, primer: 4 } },
  { id: 'powder', out: 'powder', n: 3, at: 'press', bp: 'powder', cost: { chem: 2, paper: 1 } },
  { id: 'primer', out: 'primer', n: 6, at: 'press', bp: 'primer', cost: { chem: 1, aluminum: 1 } },
  // стадия 6: сердечники и вольфрам, респиратор и фильтры, топливо
  { id: 'ammo9c', out: 'ammo9c', n: 6, at: 'press', bp: 'core', cost: { casing: 6, lead: 1, powder: 1, primer: 6, sheet: 1 } },
  { id: 'ammo76c', out: 'ammo76c', n: 5, at: 'press', bp: 'core', cost: { casing: 5, lead: 1, powder: 2, primer: 5, sheet: 1 } },
  { id: 'ammo76t', out: 'ammo76t', n: 5, at: 'press', bp: 'tungsten', cost: { casing: 5, tungsten: 1, powder: 2, primer: 5 } },
  { id: 'ammo76p', out: 'ammo76p', n: 5, at: 'press', bp: 'pen4', cost: { casing: 5, hubsteel: 1, tungsten: 1, powder: 2, primer: 5 } },
  { id: 'mask', out: 'mask', n: 1, at: 'bench', cost: { rubber: 2, plastic: 2, cloth: 2, tape: 1 } },
  { id: 'filter', out: 'filter', n: 2, at: 'bench', cost: { cloth: 1, chem: 1, plastic: 1 } },
  { id: 'firebomb2', out: 'firebomb', n: 2, at: 'hand', cost: { glass: 2, cloth: 1, fuel: 1 } },
  { id: 'att_sil', out: 'att_sil', n: 1, at: 'anvil', bp: 'sil', cost: { iron: 2, sheet: 1, rubber: 2 } },
  { id: 'att_scope', out: 'att_scope', n: 1, at: 'anvil', bp: 'scope', cost: { glass: 2, aluminum: 2, screws: 4 } },
  { id: 'att_laser', out: 'att_laser', n: 1, at: 'anvil', bp: 'laser', cost: { electronics: 2, glass: 1, wire: 1 } },
  { id: 'att_mag', out: 'att_mag', n: 1, at: 'anvil', bp: 'mag', cost: { sheet: 1, spring: 2 } },
  // стадия 8: гранаты к гранатомёту и батарея дуговой турели
  { id: 'gren', out: 'gren', n: 2, at: 'press', bp: 'gren', cost: { powder: 3, primer: 2, sheet: 1, nails: 4 } },
  { id: 'grenheat', out: 'grenheat', n: 2, at: 'press', bp: 'grenheat', cost: { powder: 4, primer: 2, sheet: 1, tungsten: 1 } },
  { id: 'grenemp', out: 'grenemp', n: 2, at: 'press', bp: 'emp', cost: { powder: 1, primer: 2, electronics: 3, wire: 2 } },
  { id: 'battery', out: 'battery', n: 1, at: 'bench', cost: { electronics: 1, wire: 1, chem: 1 } },
  { id: 'fix-knife', repair: 'knife', at: 'bench', cost: { iron: 1 } },
  { id: 'fix-bat', repair: 'bat', at: 'bench', cost: { wood: 1, tape: 1 } },
  { id: 'fix-spear', repair: 'spear', at: 'bench', cost: { wood: 1, iron: 1 } },
  { id: 'fix-bow', repair: 'bow', at: 'bench', cost: { wood: 1, cloth: 1 } },
  { id: 'fix-xbow', repair: 'xbow', at: 'bench', cost: { wood: 1, spring: 1 } },
  { id: 'fix-hammer', repair: 'hammer', at: 'bench', cost: { iron: 1, wood: 1 } },
  { id: 'fix-crowbar', repair: 'crowbar', at: 'bench', cost: { iron: 1 } },
  { id: 'fix-machete', repair: 'machete', at: 'anvil', cost: { iron: 1 } },
  { id: 'fix-blade', repair: 'blade', at: 'anvil', cost: { iron: 1 } },
  { id: 'fix-sledge', repair: 'sledge', at: 'anvil', cost: { iron: 2, wood: 1 } },
  { id: 'fix-cleaver', repair: 'cleaver', at: 'anvil', cost: { tungsten: 1 } },
  // жилеты чинят надетыми или из сумки
  { id: 'fix-vest_soft', repair: 'vest_soft', at: 'bench', cost: { cloth: 3, leather: 1 } },
  { id: 'fix-vest_plate', repair: 'vest_plate', at: 'anvil', cost: { sheet: 2, cloth: 1 } },
  { id: 'fix-vest_heavy', repair: 'vest_heavy', at: 'anvil', cost: { tungsten: 1, sheet: 1 } },
];
export const AT = { hand: 'by hand', bench: 'workbench', stove: 'stove', anvil: 'anvil', press: 'ammo press' };
export const STATIONS = Object.keys(AT);
// Что делается без рецепта-вещи: up — улучшение самого игрока.
// Улучшения навсегда. Сшитый рюкзак был таким (+8 клеток); теперь он надевается (wear.js) — старое сохранение
// получает его надетым (loadWorn).
export const UPS = { pack: { name: 'Backpack', about: 'Sewn out of cloth and leather: sixteen more cells on your back.', cells: 16 } };
// Чертежи: вещи в мире (журнал, тетрадь). Взял — рецепты с этим чертежом открыты. where — в зданиях каких видов
// лежит (places.js раскладывает по району); пока чертежа нет, рецепт виден карточкой «?» с этой подсказкой.
export const BLUEPRINTS = {
  xbow: { name: 'Crossbow', where: ['hardware', 'depot'] },
  pack: { name: 'Backpack', where: ['hotel', 'depot'] },
  blade: { name: 'Steel blade', where: ['hardware', 'depot'] },
  jacket: { name: 'Jacketed rounds', where: ['station', 'gunshop'] },
  shell: { name: 'Shotgun shells', where: ['gunshop', 'depot'] },
  powder: { name: 'Gunpowder', where: ['pharmacy', 'hardware'] },
  primer: { name: 'Primers', where: ['station', 'pharmacy'] },
  sil: { name: 'Suppressor', where: ['gunshop', 'hotel'] },
  scope: { name: 'Scope', where: ['gunshop', 'hotel'] },
  laser: { name: 'Laser sight', where: ['station', 'depot'] },
  mag: { name: 'Extended magazine', where: ['gunshop', 'depot'] },
  core: { name: 'Cored rounds', where: ['bank', 'servers'] },
  tungsten: { name: 'Tungsten rounds', where: ['foundry', 'plant'] },
  pen4: { name: 'Penetrator rounds', where: ['relay', 'relay'] },
  sledge: { name: 'Sledgehammer', where: ['office', 'bank'] },
  cleaver: { name: 'Tungsten cleaver', where: ['plant', 'scrap'] },
  // (новые — в конец: порядок решает, в каком доме какой чертёж, и прежние не должны переехать)
  carrier: { name: 'Plate carrier', where: ['station', 'depot'] },
  shock: { name: 'Shock trap', where: ['hardware', 'station'] },
  hikepack: { name: 'Hiking pack', where: ['office', 'bank'] },
  heavyvest: { name: 'Heavy plates', where: ['foundry', 'plant'] },
  framepack: { name: 'Frame pack', where: ['scrap', 'fuel'] },
  nvg: { name: 'Night vision goggles', where: ['assembly', 'relay'] },
  charge: { name: 'Remote charges', where: ['station', 'hardware'] },
  mine: { name: 'Pressure mines', where: ['gunshop', 'depot'] },
  emp: { name: 'EMP plates and grenades', where: ['servers', 'bank'] },
  gren: { name: 'Frag grenades', where: ['station', 'gunshop'] },
  turret: { name: 'Machine-gun turret', where: ['gunshop', 'depot'] },
  arc: { name: 'Arc turret', where: ['servers', 'office'] },
  grenheat: { name: 'HEAT grenades', where: ['foundry', 'plant'] },
};
export const USE_NAMES = { station: 'the police station', gunshop: 'a gun shop', hardware: 'a hardware store', pharmacy: 'a pharmacy', depot: 'a warehouse', hotel: 'a hotel', diner: 'a diner',
  office: 'an office block', bank: 'a bank', servers: 'a server hall', plant: 'a machine shop', scrap: 'a scrapyard', fuel: 'a fuel depot', foundry: 'a foundry', assembly: 'an assembly hall', relay: 'a relay depot' };
const BP_ZONE = { emp: 'the Glass mile', arc: 'the Glass mile', grenheat: 'Foundry row', core: 'the Glass mile', tungsten: 'Foundry row', pen4: 'the Hub', sledge: 'the Glass mile', cleaver: 'Foundry row', hikepack: 'the Glass mile', heavyvest: 'Foundry row', framepack: 'Foundry row', nvg: 'the Hub' };
export const bpHint = (bp) => `The blueprint is in ${BLUEPRINTS[bp].where.map((u) => USE_NAMES[u]).join(' or ')} of ${BP_ZONE[bp] || 'the Old market'} — in the safe, or on the office desk.`;
// Известен ли рецепт: has(id) — есть ли вещь в связке.
export const known = (r, has) => !r.bp || has(`bp:${r.bp}`);
export const recipeName = (r) => (r.repair ? `Repair: ${ITEMS[r.repair].name}` : r.up ? UPS[r.up].name : `${ITEMS[r.out].name}${r.n > 1 ? ` ×${r.n}` : ''}`);

// Разбор мебели: [ударов ломом, что даёт]. Чего здесь нет — не разбирается (кафель, мелочь). Молотком тоже
// можно, но вдвое дольше, и крепёж гнётся: гвоздей и шурупов не остаётся (PRY).
const D = (blows, give) => ({ blows, give });
export const DISMANTLE = {
  chair: D(2, { wood: 2, nails: 2 }), stool: D(1, { wood: 1, nails: 1 }), table: D(3, { wood: 4, nails: 4 }), ktable: D(3, { wood: 3, nails: 3 }),
  coffee: D(2, { wood: 2, nails: 2 }), nightstand: D(2, { wood: 2, nails: 2 }), dresser: D(3, { wood: 4, nails: 4 }), wardrobe: D(5, { wood: 6, nails: 6 }),
  bookshelf: D(4, { wood: 5, nails: 4 }), tvstand: D(3, { wood: 3, nails: 3 }), desk: D(3, { wood: 4, nails: 4, screws: 2 }),
  bed: D(4, { wood: 4, cloth: 3, nails: 4, spring: 2 }), bed2: D(5, { wood: 6, cloth: 4, nails: 4, spring: 3 }), sofa: D(4, { wood: 3, cloth: 4, spring: 2 }),
  armchair: D(3, { wood: 2, cloth: 3, spring: 1 }), wallshelf: D(1, { wood: 1, nails: 1 }), coatrack: D(1, { wood: 1, iron: 1 }), shoerack: D(2, { wood: 2, nails: 2 }),
  hallcab: D(3, { wood: 3, nails: 4 }), kbase: D(3, { wood: 3, nails: 3 }), ksink: D(3, { wood: 2, iron: 2, rubber: 1 }), kwall: D(2, { wood: 2, nails: 2 }),
  stove: D(4, { iron: 4, wire: 1 }), fridge: D(5, { iron: 3, plastic: 3, wire: 2, electronics: 1 }), washer: D(5, { iron: 3, plastic: 2, rubber: 2, wire: 1, electronics: 1 }),
  radiator: D(3, { iron: 4 }), curtain: D(1, { cloth: 2 }), carpet: D(1, { cloth: 3 }), crate: D(2, { wood: 3, nails: 2 }), toolcab: D(3, { iron: 3, screws: 3 }),
  workbench: D(4, { wood: 5, iron: 2, screws: 4 }), shopshelf: D(4, { iron: 3, wood: 2, screws: 4 }), counter: D(4, { wood: 5, nails: 4 }), rack: D(4, { iron: 4, screws: 4 }),
  bathtub: D(5, { iron: 5 }), medcab: D(2, { plastic: 1, glass: 1, iron: 1 }), lamp: D(1, { iron: 1, wire: 1 }), mirror: D(1, { glass: 1 }), picture: D(1, { wood: 1, glass: 1 }),
};
export const PRY = { crowbar: { blows: 1, lose: [] }, hammer: { blows: 2, lose: ['nails', 'screws'] } };
// Что даёт мебель id, разобранная инструментом tool.
export function pryGive(id, tool) {
  const out = {};
  for (const [k, n] of Object.entries(DISMANTLE[id].give)) if (!PRY[tool].lose.includes(k)) out[k] = n;
  return out;
}
export const BEDS = ['bed', 'bed2', 'sofa'];      // на чём можно спать, если застелить

for (const r of RECIPES) { for (const id of [...Object.keys(r.cost), ...(r.up ? [] : [r.out || r.repair])]) if (!ITEMS[id]) throw new Error(`recipe ${r.id}: no item ${id}`); if (r.bp && !BLUEPRINTS[r.bp]) throw new Error(`recipe ${r.id}: no blueprint ${r.bp}`); }
for (const [f, d] of Object.entries(DISMANTLE)) for (const id of Object.keys(d.give)) if (!ITEMS[id]) throw new Error(`dismantle ${f}: no item ${id}`);

// Хватает ли на рецепт: have(id) → сколько есть.
export const canMake = (r, have) => Object.entries(r.cost).every(([id, n]) => have(id) >= n);

const PLACES = {
  night: 'nightstands', nighttop: 'nightstands', dresser: 'dressers', wardrobe: 'wardrobes', wardtop: 'wardrobes', shelf: 'bookshelves', tv: 'TV stands', desk: 'desks', desktop: 'desks',
  table: 'tables', top: 'tables', bed: 'beds', sofa: 'sofas', kdrawer: 'kitchen drawers', kcutlery: 'kitchen drawers', kbase: 'kitchen cupboards', ksink: 'sink cupboards', ktop: 'kitchen counters',
  ktable: 'kitchen tables', kwall: 'kitchen wall cupboards', oven: 'ovens', fridge: 'fridges', freezer: 'fridges', bath: 'bathroom cupboards', medic: 'medicine cabinets', washer: 'washing machines',
  bathtop: 'bathroom shelves', tub: 'bathtubs', shoe: 'shoe racks', hall: 'hallway drawers', hallcab: 'hallway cabinets', halltop: 'hallway cabinets', mail: 'mailboxes', crate: 'balcony crates',
  junk: 'balcony junk', storage: 'shop storerooms', shop_food: 'food shop shelves', shop_tool: 'hardware shop shelves', cash: 'cash registers', counter: 'shop counters', tools: 'garage tool cabinets',
  benchtop: 'garage workbenches', trash: 'dumpsters', bench: 'street benches', trunk: 'car trunks', glove: 'glove boxes',
  shop_gun: 'gun shop shelves', gunwall: 'gun shop displays', gunrack: 'gun racks behind locked doors', armory: 'armory lockers and crates', locker: 'police lockers', evidence: 'the evidence room',
  shop_pharm: 'pharmacy shelves', pharm_store: 'pharmacy storerooms', depot: 'warehouse racks', smith: 'gunsmith workshops', linen: 'hotel linen rooms', diner: 'diner kitchens',
  files: 'office filing racks', server: 'server cabinets', vault: 'bank vaults', works: 'machine shop benches', scrap: 'scrapyard racks', fuel: 'fuel depot racks', alloy: 'foundry stores', line: 'assembly lines in the Hub', sealed: 'sealed relay stores',
};
const FURN_NAMES = { bed2: 'double beds', ktable: 'kitchen tables', kbase: 'kitchen cupboards', kwall: 'wall cupboards', ksink: 'sink cupboards', tvstand: 'TV stands', hallcab: 'hallway cabinets', toolcab: 'tool cabinets', shopshelf: 'shop shelves', medcab: 'medicine cabinets', bookshelf: 'bookshelves', wallshelf: 'wall shelves', coatrack: 'coat racks', shoerack: 'shoe racks' };
const plural = (id) => FURN_NAMES[id] || `${id}s`;
const DROPS = { hubsteel: 'sentinels and lancers of the Hub', ammo76p: 'sentinels of the Hub', tungsten: 'hulks of Foundry row', fuel: 'hulks', ammo9c: 'enforcers of the Glass mile', ammo76c: 'marksmen on the roofs', iron: 'crawlers and sentries', nails: 'crawlers and sentries', wire: 'crawlers and drones', spring: 'crawlers', electronics: 'drones, sentries and cameras', plastic: 'drones', ammo9: 'sentries', glass: 'cameras', casing: 'every shot you fire', gunparts: 'wardens and guards', lead: 'wardens', ammo9j: 'guards', sheet: 'hunters' };

// Насадки именных машин (hunt.js).
const HUNTED = { att_owl: 'the Lamplighter of the Quiet blocks', att_hush: 'the Lodger of the Old market', att_coil: 'Echo of the Glass mile', att_drum: 'Mother Rust of Foundry row', att_zero: 'Zero of the Hub' };

// Откуда берётся вещь — строки для карточки: где лежит (три самых щедрых места), что разобрать, кто роняет,
// на чём делают.
export function whereFrom(id) {
  const out = [], found = new Map();
  for (const [tag, t] of Object.entries(LOOT)) {
    const total = t.items.reduce((a, x) => a + x[1], 0);
    for (const x of t.items) if (x[0] === id && PLACES[tag]) found.set(PLACES[tag], Math.max(found.get(PLACES[tag]) || 0, t.p * x[1] / total * (x[2] + x[3]) / 2));
  }
  const top = [...found].sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]);
  if (top.length) out.push(`Found in ${top.join(', ')}.`);
  const dis = Object.entries(DISMANTLE).filter(([, d]) => d.give[id]).sort((a, b) => b[1].give[id] - a[1].give[id]).slice(0, 4).map(([f]) => plural(f));
  if (dis.length) out.push(`${PRY.hammer.lose.includes(id) ? 'A crowbar gets' : 'A crowbar or a hammer gets'} it out of ${dis.join(', ')}.`);
  if (DROPS[id]) out.push(`Left by ${DROPS[id]}.`);
  const r = RECIPES.find((x) => x.out === id);
  if (r) out.push(`Made ${AT[r.at] === 'by hand' ? 'by hand' : `at ${/^[aeiou]/.test(AT[r.at]) ? 'an' : 'a'} ${AT[r.at]}`}.`);
  if (id === 'pistol') out.push('Only found: a cache is marked on the map.');
  if (id === 'launcher') out.push('Only found: one lies in the armory of the police station, one in the alloy store of a foundry.');
  if (['gren', 'grenheat', 'grenemp'].includes(id)) out.push('Haulers of the convoys carry them.');
  if (id === 'gunparts') out.push('A firearm you do not need comes apart into them at a workbench (GEAR).');
  if (HUNTED[id]) out.push(`Only found: ${HUNTED[id]} carries it (QUEST, the hunt).`);
  if (id === 'brick') out.push('Lies in the rubble on the roads.');
  if (id === 'dwater') out.push('A rain collector on the balcony fills with it.');
  return out;
}
