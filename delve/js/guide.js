import { ORES, TIERS } from './blocks.js';
import { ITEMS, RECIPES, STATIONS } from './items.js';

// Справочник игрока: что искать дальше. Страницы открываются по мере игры — по тому, что игрок уже держал
// в руках (player.known): вначале видны только первые две, остальные появляются, когда до них дошло дело.
// Числа в тексте не написаны руками, а берутся из таблиц руд и рецептов: поменяются они — поменяется и текст.
//
// Строка страницы: { text } — абзац; { ore } — руда: где лежит и какой киркой берётся;
// { make } — предмет: из чего и на каком станке делается; { note } — пояснение мелким шрифтом.

const ORE = Object.fromEntries(ORES.map((o) => [o.id, o]));

// Что игрок получает из руды (то, что попадает в сумку): уголь и самоцветы падают как есть.
// «a stone pickaxe», но «an iron pickaxe».
export const an = (word) => (/^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`);

export const oreItem = (id) => (ITEMS[id] ? id : 'ore_' + id);

// Где искать руду: высоты и самая богатая (жилы кладутся гуще к середине диапазона).
export function oreInfo(id) {
  const o = ORE[id];
  return {
    item: oreItem(id), name: o.gem || id === 'coal' ? o.name : `${o.name} ore`,
    from: o.y[0], to: o.y[1], best: Math.round((o.y[0] + o.y[1]) / 2),
    need: o.need, pick: 'pick_' + TIERS[o.need].id, pickName: `${TIERS[o.need].name.toLowerCase()} pickaxe`,
  };
}

// Из чего делается предмет: первый рецепт. { n, ins: [[имя, сколько]], at — название станка или null }.
export function makeInfo(id) {
  const r = RECIPES.find((q) => q.out === id);
  return { item: id, name: ITEMS[id].name, n: r.n, ins: r.ins.map(([i, n]) => [ITEMS[i].name, n]), at: r.at ? STATIONS[r.at].name : null };
}

// Откуда берётся то, что не делается, а добывается.
const SOURCES = {
  log: 'hit tree trunks', fiber: 'drops from grass', stone: 'lies under the soil — any pickaxe digs it',
  sand: 'deserts and shores', gravel: 'river beds and shores', clay: 'lies on river beds', snow: 'tundra and mountain tops', dirt: 'dig the ground',
  hide: 'drops from wolves, bears and moles', bone: 'drops from wolves, bears and scorpions', raw_meat: 'drops from wolves and bears',
  glowcap: 'grows in caves', deepstone: 'the rock below 36 m', abyssrock: 'the rock below 14 m', sandstone: 'under desert sand',
};

// Одной строкой — где взять предмет: для подсказки в рецепте, когда его не хватает.
export function sourceOf(id) {
  const ore = id.startsWith('ore_') ? id.slice(4) : id;
  if (ORE[ore]) { const o = oreInfo(ore); return `ore at ${o.from}–${o.to} m, most near ${o.best} m; needs ${an(o.pickName)}`; }
  if (id === 'string') return 'drops from spiders, or 3 plant fiber by hand';
  if (SOURCES[id]) return SOURCES[id];
  const r = RECIPES.find((q) => q.out === id);
  if (!r) return '';
  // если главное сырьё само не делается, а добывается — сразу и про него: «1 hide by hand; hide drops from wolves…»
  const raw = r.ins[0][0], more = SOURCES[raw] ? `; ${ITEMS[raw].name.toLowerCase()}: ${SOURCES[raw]}` : '';
  return `${r.ins.map(([i, n]) => `${n} ${ITEMS[i].name.toLowerCase()}`).join(' + ')} ${r.at ? `at the ${STATIONS[r.at].name.toLowerCase()}` : 'by hand'}${more}`;
}

const has = (...ids) => (known) => ids.some((id) => known.has(id));

export const GUIDE = [
  {
    id: 'start', title: 'First steps', when: () => true,
    lines: [
      { text: 'Hit tree trunks to get logs. Logs become planks, planks become sticks and a workbench — all by hand, in the Craft tab.' },
      { make: 'workbench' },
      { text: 'Place the workbench and stay next to it: the first tools are made there. A wooden pickaxe digs stone, and stone makes the next pickaxe.' },
      { make: 'pick_wood' },
      { make: 'pick_stone' },
      { make: 'torch' },
      { make: 'chest' },
      { note: 'Creatures appear only where it is dark — at night and in caves. A torch in the off hand lights your way; torches placed around keep the place safe. Plant fiber drops from grass. A chest keeps what you do not want to carry; what you do not need at all can be destroyed in the Bag tab.' },
    ],
  },
  {
    id: 'coal', title: 'Coal and copper', when: () => true,
    lines: [
      { text: 'Ore shows as coloured specks in stone, and every ore has its own pattern — the pictures below show them. Look at cliffs, hillsides and cave walls, or dig a stairway down. Height is the number on your panel next to the biome; the sea is at 64 m.' },
      { ore: 'coal' },
      { ore: 'copper' },
      { ore: 'tin' },
      { note: 'Coal is fuel and makes four torches at once. Keep the tin: later it turns copper into bronze.' },
      { make: 'furnace' },
      { make: 'ingot_copper' },
      { make: 'anvil' },
      { note: 'The anvil is the next step: metal tools, weapons and armor are forged on it.' },
    ],
  },
  {
    id: 'iron', title: 'Bronze and iron', when: has('anvil'),
    lines: [
      { text: 'Forge a copper pickaxe on the anvil — it is the first one that takes iron. Straps are cut from hides: wolves, bears and moles drop them.' },
      { make: 'pick_copper' },
      { ore: 'iron' },
      { note: 'Iron lies lower than copper: go below sea level. A cave is the fastest way down — take torches.' },
      { make: 'kiln' },
      { make: 'ingot_bronze' },
      { note: 'Bronze is a tier above copper and needs no new ore. Bricks are baked from clay, which lies on river beds.' },
    ],
  },
  {
    id: 'steel', title: 'Iron, steel and silver', when: has('ore_iron', 'ingot_iron'),
    lines: [
      { make: 'ingot_iron' },
      { make: 'pick_iron' },
      { text: 'An iron pickaxe digs the deep stone below 36 m, and with it silver and the first gems. Steel is iron smelted with coal in the kiln; a steel pickaxe takes gold.' },
      { make: 'ingot_steel' },
      { ore: 'silver' },
      { ore: 'gold' },
      { make: 'ingot_electrum' },
      { make: 'lantern' },
    ],
  },
  {
    id: 'titanium', title: 'Machines and titanium', when: has('ingot_steel', 'ore_silver', 'ore_gold'),
    lines: [
      { text: 'Steel plates and gears build two new stations: the blast furnace smelts the hard ores, the machine bench makes gear out of them.' },
      { make: 'plate_steel' },
      { make: 'gear' },
      { make: 'blast' },
      { make: 'machine' },
      { ore: 'titanium' },
      { note: 'Titanium and everything below it melts only in the blast furnace. Tools and armor from here on are made of plates and rods.' },
    ],
  },
  {
    id: 'abyss', title: 'The abyss', when: has('ore_titanium', 'ingot_titanium'),
    lines: [
      { text: 'Below 14 m the rock itself needs a titanium pickaxe. From here each metal makes the pickaxe that opens the next one.' },
      { ore: 'cobalt' },
      { ore: 'tungsten' },
      { ore: 'platinum' },
      { ore: 'iridium' },
      { note: 'Creatures of the abyss are far stronger than those above. Go down in the best armor you can make, with a shield and a bow.' },
    ],
  },
  {
    id: 'gems', title: 'Gems and the arc forge', when: has('ore_iridium', 'ingot_iridium'),
    lines: [
      { text: 'The last station is built of iridium plates and gems. Gems drop ready from their ore — no smelting.' },
      { make: 'arcforge' },
      { ore: 'emerald' },
      { ore: 'ruby' },
      { ore: 'sapphire' },
      { ore: 'diamond' },
      { make: 'core_ruby' },
      { note: 'A core is a gem set in an iridium plate; the tools of the last four tiers each need one.' },
    ],
  },
  {
    id: 'star', title: 'Starmetal', when: has('arcforge'),
    lines: [
      { text: 'The arc forge smelts what lies at the very bottom of the world. Its ores glow in the dark.' },
      { ore: 'emberite' },
      { ore: 'azurium' },
      { make: 'ingot_voidsteel' },
      { ore: 'starmetal' },
      { note: 'Starmetal is the last tier. There is nothing below it.' },
    ],
  },
];

// Страницы, открытые игроку с таким набором известных предметов.
export const guidePages = (known) => GUIDE.filter((g) => g.when(known));
