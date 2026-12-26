import { rng, hash } from './rnd.js';
import { ITEMS } from './items.js';

// Что где лежит. У каждого места добычи есть метка (tag) — её ставит каталог мебели: ящик тумбочки, полка
// холодильника, багажник. Таблица метки: p — доля мест, где вообще что-то есть, и список [вещь, вес, от, до].
// Бросок — по зерну и номеру места: одно и то же место всегда даёт одно и то же. Чистый модуль.
//
// Тон стадии: почти все ящики пусты — в квартире находится пять-семь вещей, и каждая чего-то стоит. Еда редка,
// инструмент — находка, гвозди лежат коробками.

const T = (p, ...items) => ({ p, items });

export const LOOT = {
  // --- комнаты
  night: T(0.05, ['pills', 3, 1, 2], ['paper', 2, 1, 2], ['casing', 1, 2, 5], ['primer', 1, 2, 4], ['flashlight', 1, 1, 1], ['tape', 1, 1, 1], ['glue', 1, 1, 1], ['wire', 1, 1, 2], ['spring', 1, 1, 2], ['ammo9', 1, 3, 6]),
  nighttop: T(0.03, ['paper', 3, 1, 2], ['glass', 2, 1, 1], ['pills', 1, 1, 1], ['water', 1, 1, 1]),
  dresser: T(0.05, ['cloth', 6, 1, 2], ['leather', 1, 1, 1], ['paper', 1, 1, 2], ['tape', 1, 1, 1]),
  wardrobe: T(0.05, ['cloth', 5, 1, 2], ['leather', 2, 1, 2], ['rubber', 1, 1, 1], ['plastic', 1, 1, 2], ['bat', 1, 1, 1], ['powder', 1, 1, 1], ['shell', 1, 2, 4], ['ammo9', 1, 2, 5]),
  wardtop: T(0.04, ['cloth', 3, 1, 2], ['paper', 1, 1, 2], ['lead', 1, 1, 2], ['casing', 1, 3, 6], ['plastic', 1, 1, 2], ['electronics', 1, 1, 1], ['arrow', 1, 2, 3]),
  shelf: T(0.03, ['paper', 2, 1, 2], ['lead', 1, 1, 1], ['glass', 2, 1, 1], ['plastic', 1, 1, 1], ['glue', 1, 1, 1], ['wire', 1, 1, 1]),
  tv: T(0.05, ['electronics', 3, 1, 2], ['wire', 3, 1, 3], ['plastic', 2, 1, 2], ['paper', 1, 1, 2]),
  desk: T(0.06, ['paper', 2, 1, 3], ['casing', 1, 2, 5], ['tape', 2, 1, 1], ['glue', 2, 1, 1], ['electronics', 1, 1, 1], ['screwdriver', 1, 1, 1], ['wire', 1, 1, 2], ['spring', 1, 1, 2], ['ammo9', 1, 1, 3]),
  desktop: T(0.03, ['paper', 2, 1, 2], ['electronics', 1, 1, 1], ['tape', 1, 1, 1]),
  table: T(0.02, ['paper', 2, 1, 2], ['glass', 2, 1, 1], ['plastic', 1, 1, 1], ['soda', 1, 1, 1]),
  top: T(0.02, ['paper', 2, 1, 2], ['glass', 2, 1, 1], ['plastic', 1, 1, 1], ['electronics', 1, 1, 1]),
  bed: T(0.02, ['cloth', 4, 1, 2], ['paper', 1, 1, 1]),
  sofa: T(0.02, ['cloth', 2, 1, 1], ['paper', 1, 1, 1], ['spring', 1, 1, 2]),
  // --- кухня
  kdrawer: T(0.05, ['tape', 2, 1, 1], ['glue', 1, 1, 1], ['plastic', 2, 1, 2], ['aluminum', 2, 1, 2], ['paper', 1, 1, 2], ['nails', 1, 4, 8], ['rubber', 1, 1, 1]),
  kcutlery: T(0.06, ['knife', 2, 1, 1], ['aluminum', 3, 1, 3], ['iron', 2, 1, 1]),
  kbase: T(0.11, ['aluminum', 3, 1, 3], ['iron', 3, 1, 2], ['glass', 2, 1, 2], ['can', 1, 1, 1], ['plastic', 1, 1, 2], ['grain', 2, 1, 2]),
  ksink: T(0.05, ['rubber', 3, 1, 2], ['plastic', 2, 1, 2], ['glue', 1, 1, 1], ['iron', 1, 1, 1], ['cloth', 1, 1, 1], ['dwater', 1, 1, 1], ['chem', 2, 1, 1]),
  ktop: T(0.03, ['glass', 3, 1, 1], ['aluminum', 2, 1, 1], ['knife', 1, 1, 1]),
  ktable: T(0.06, ['glass', 2, 1, 1], ['paper', 1, 1, 1], ['soda', 1, 1, 1], ['crackers', 1, 1, 1]),
  kwall: T(0.1, ['can', 3, 1, 2], ['crackers', 3, 1, 1], ['glass', 3, 1, 2], ['soda', 1, 1, 1], ['aluminum', 1, 1, 1], ['grain', 2, 1, 2]),
  oven: T(0.06, ['aluminum', 3, 1, 2], ['iron', 3, 1, 2]),
  fridge: T(0.05, ['water', 3, 1, 1], ['soda', 3, 1, 2], ['can', 2, 1, 1], ['glass', 2, 1, 1]),
  freezer: T(0.02, ['plastic', 1, 1, 2]),
  // --- ванная
  bath: T(0.05, ['cloth', 3, 1, 2], ['rubber', 2, 1, 1], ['plastic', 2, 1, 2], ['glue', 1, 1, 1], ['bandage', 1, 1, 1]),
  medic: T(0.17, ['bandage', 4, 1, 2], ['pills', 4, 1, 2], ['glass', 1, 1, 1], ['tape', 1, 1, 1], ['medkit', 1, 1, 1]),
  washer: T(0.05, ['cloth', 5, 1, 2], ['rubber', 1, 1, 1], ['spring', 1, 1, 2]),
  bathtop: T(0.02, ['cloth', 2, 1, 1], ['plastic', 2, 1, 1]),
  tub: T(0.03, ['plastic', 1, 1, 1], ['cloth', 1, 1, 1], ['dwater', 3, 1, 2]),
  // --- прихожая
  shoe: T(0.03, ['leather', 3, 1, 1], ['rubber', 2, 1, 1], ['cloth', 1, 1, 1]),
  hall: T(0.17, ['tape', 2, 1, 1], ['wire', 2, 1, 2], ['screws', 2, 3, 8], ['nails', 3, 5, 10], ['flashlight', 1, 1, 1], ['screwdriver', 1, 1, 1], ['paper', 1, 1, 2], ['glue', 1, 1, 1], ['iron', 1, 1, 2], ['lead', 1, 1, 1]),
  hallcab: T(0.12, ['leather', 2, 1, 1], ['cloth', 2, 1, 2], ['hammer', 1, 1, 1], ['nails', 3, 5, 10], ['screws', 1, 3, 8], ['plastic', 1, 1, 2], ['bat', 1, 1, 1], ['iron', 2, 1, 2], ['powder', 1, 1, 1], ['primer', 1, 3, 6], ['shell', 1, 2, 4]),
  halltop: T(0.02, ['paper', 2, 1, 2], ['glass', 1, 1, 1], ['plastic', 1, 1, 1]),
  keyhook: T(0),            // сюда кладут только ключи — их назначает план дома
  mat: T(0),
  mail: T(0.04, ['paper', 4, 1, 3], ['plastic', 1, 1, 1]),
  // --- балкон, кладовая, склад
  crate: T(0.25, ['iron', 4, 1, 3], ['lead', 1, 1, 2], ['casing', 1, 3, 6], ['wood', 3, 1, 3], ['nails', 3, 6, 12], ['screws', 1, 4, 8], ['rubber', 1, 1, 2], ['wire', 1, 1, 3], ['hammer', 1, 1, 1], ['glass', 1, 1, 2], ['arrow', 1, 2, 4]),
  junk: T(0.07, ['rubber', 3, 1, 2], ['iron', 4, 1, 3], ['lead', 1, 1, 2], ['wood', 2, 1, 2], ['plastic', 2, 1, 2], ['aluminum', 1, 1, 2], ['dwater', 1, 1, 1]),
  storage: T(0.13, ['can', 2, 1, 2], ['water', 2, 1, 2], ['plastic', 2, 1, 3], ['paper', 1, 1, 3], ['tape', 1, 1, 2], ['glue', 1, 1, 2], ['iron', 2, 1, 3], ['lead', 1, 1, 2], ['wood', 1, 1, 3], ['crowbar', 1, 1, 1], ['grain', 2, 1, 2]),
  // --- магазины: продуктовый давно вынесен, хозяйственный держится лучше
  shop_food: T(0.05, ['can', 3, 1, 2], ['crackers', 3, 1, 2], ['soda', 3, 1, 2], ['water', 2, 1, 2], ['glass', 2, 1, 2], ['grain', 2, 1, 2]),
  shop_tool: T(0.1, ['nails', 4, 8, 16], ['screws', 4, 4, 12], ['tape', 3, 1, 2], ['glue', 3, 1, 2], ['wire', 2, 2, 5], ['rubber', 2, 1, 3], ['hammer', 1, 1, 1], ['screwdriver', 1, 1, 1], ['flashlight', 1, 1, 1], ['spring', 1, 2, 4], ['crowbar', 1, 1, 1], ['chem', 2, 1, 2], ['lead', 1, 1, 2]),
  cash: T(0.25, ['paper', 3, 1, 4], ['aluminum', 2, 1, 3]),
  counter: T(0.12, ['tape', 2, 1, 1], ['paper', 2, 1, 3], ['plastic', 2, 1, 2], ['bandage', 1, 1, 1], ['flashlight', 1, 1, 1]),
  // --- район 1: здания с назначением
  shop_gun: T(0.18, ['ammo9', 4, 3, 8], ['shell', 3, 2, 5], ['ammo76', 2, 2, 5], ['powder', 3, 1, 3], ['primer', 3, 4, 10], ['casing', 3, 4, 10], ['gunparts', 1, 1, 1], ['cloth', 1, 1, 2], ['lead', 3, 1, 3]),
  gunwall: T(0.05, ['pistol', 4, 1, 1], ['revolver', 3, 1, 1], ['shotgun', 2, 1, 1]),
  gunrack: T(0.3, ['pistol', 4, 1, 1], ['revolver', 4, 1, 1], ['shotgun', 4, 1, 1], ['smg', 3, 1, 1], ['carbine', 3, 1, 1], ['rifle', 2, 1, 1]),
  armory: T(0.4, ['ammo9j', 4, 4, 10], ['ammo9', 4, 6, 12], ['shell', 3, 4, 8], ['slug', 2, 2, 5], ['ammo76', 3, 4, 8], ['ammo76j', 2, 3, 6], ['gunparts', 2, 1, 2], ['medkit', 1, 1, 1], ['powder', 2, 1, 3], ['primer', 2, 4, 8], ['lead', 1, 1, 3]),
  locker: T(0.2, ['cloth', 3, 1, 2], ['bandage', 2, 1, 2], ['ammo9', 3, 2, 5], ['flashlight', 1, 1, 1], ['pills', 2, 1, 2], ['leather', 2, 1, 1], ['picks', 1, 1, 2], ['water', 1, 1, 1]),
  evidence: T(0.25, ['lead', 1, 1, 2], ['casing', 1, 3, 8], ['knife', 2, 1, 1], ['bat', 1, 1, 1], ['picks', 3, 1, 3], ['pills', 2, 1, 2], ['electronics', 2, 1, 2], ['ammo9', 3, 3, 6], ['shell', 2, 2, 4], ['crowbar', 1, 1, 1], ['chem', 2, 1, 2], ['firebomb', 1, 1, 1], ['powder', 1, 1, 1]),
  shop_pharm: T(0.14, ['pills', 4, 1, 2], ['bandage', 4, 1, 2], ['chem', 3, 1, 2], ['glass', 2, 1, 2], ['medkit', 1, 1, 1], ['water', 1, 1, 1]),
  pharm_store: T(0.4, ['medkit', 3, 1, 1], ['bandage', 3, 2, 3], ['pills', 3, 2, 3], ['chem', 4, 2, 3]),
  depot: T(0.3, ['iron', 5, 3, 5], ['wood', 3, 3, 5], ['lead', 4, 1, 3], ['powder', 1, 1, 2], ['rubber', 2, 2, 3], ['glue', 2, 1, 2], ['nails', 3, 8, 16], ['screws', 3, 6, 12], ['wire', 2, 2, 5], ['sheet', 2, 1, 2], ['tape', 2, 1, 2], ['plastic', 2, 2, 4], ['chem', 1, 1, 2]),
  smith: T(0.4, ['gunparts', 4, 1, 2], ['spring', 3, 2, 4], ['screws', 2, 4, 8], ['powder', 3, 1, 3], ['primer', 3, 4, 8], ['casing', 3, 4, 10], ['lead', 3, 1, 3], ['cloth', 1, 1, 1]),
  linen: T(0.35, ['cloth', 6, 2, 4], ['leather', 2, 1, 1], ['tape', 1, 1, 1], ['rubber', 1, 1, 2], ['bandage', 1, 1, 2]),
  diner: T(0.3, ['can', 4, 1, 2], ['grain', 3, 1, 2], ['water', 3, 1, 2], ['soda', 2, 1, 2], ['knife', 1, 1, 1], ['glass', 1, 1, 2], ['crackers', 2, 1, 2], ['aluminum', 1, 1, 2]),
  safe: T(0),               // что в сейфе, решает план здания
  // --- стадия 6: дальние районы
  files: T(0.2, ['paper', 3, 1, 3], ['casing', 1, 3, 6], ['electronics', 2, 1, 2], ['tape', 1, 1, 1], ['glue', 1, 1, 1], ['screws', 1, 2, 6], ['wire', 1, 1, 2], ['bandage', 1, 1, 1]),
  server: T(0.3, ['electronics', 5, 1, 3], ['wire', 4, 2, 4], ['plastic', 2, 1, 2], ['aluminum', 2, 1, 2], ['screws', 1, 2, 6], ['sheet', 3, 1, 2]),
  vault: T(0.45, ['ammo9c', 3, 4, 8], ['ammo76c', 2, 3, 6], ['gunparts', 2, 1, 2], ['medkit', 1, 1, 1], ['electronics', 2, 1, 2], ['ammo9j', 2, 4, 8], ['sheet', 2, 1, 2], ['powder', 2, 1, 3], ['primer', 2, 4, 8]),
  works: T(0.3, ['iron', 5, 2, 4], ['lead', 2, 1, 2], ['powder', 1, 1, 2], ['screws', 3, 4, 10], ['spring', 3, 1, 3], ['sheet', 2, 1, 2], ['gunparts', 1, 1, 1], ['rubber', 2, 1, 2], ['wire', 2, 1, 3], ['crowbar', 1, 1, 1], ['hammer', 1, 1, 1], ['chem', 1, 1, 2], ['fuel', 1, 1, 1]),
  scrap: T(0.34, ['iron', 6, 2, 5], ['aluminum', 3, 1, 3], ['lead', 4, 2, 4], ['sheet', 2, 1, 2], ['rubber', 2, 1, 2], ['wire', 2, 1, 3], ['tungsten', 1, 1, 1]),
  fuel: T(0.32, ['fuel', 5, 1, 3], ['chem', 4, 1, 3], ['powder', 1, 1, 2], ['rubber', 2, 1, 2], ['plastic', 2, 1, 2], ['filter', 2, 1, 2], ['cloth', 1, 1, 2]),
  line: T(0.32, ['hubsteel', 3, 1, 2], ['casing', 1, 4, 8], ['primer', 1, 4, 8], ['electronics', 3, 1, 3], ['wire', 2, 2, 4], ['gunparts', 2, 1, 2], ['sheet', 2, 1, 2], ['spring', 2, 1, 3], ['screws', 2, 4, 10]),
  sealed: T(0.5, ['ammo76p', 3, 3, 5], ['ammo76t', 2, 3, 5], ['hubsteel', 2, 1, 2], ['medkit', 1, 1, 1], ['electronics', 2, 1, 3]),
  alloy: T(0.45, ['tungsten', 4, 1, 3], ['sheet', 3, 1, 2], ['lead', 3, 2, 4], ['iron', 3, 2, 4]),
  // --- стадия 10: крыши и квартиры с историей (stories.js)
  roof: T(0.7, ['arrow', 3, 2, 4], ['ammo9', 2, 4, 8], ['bandage', 3, 1, 2], ['can', 2, 1, 2], ['water', 2, 1, 2], ['wire', 2, 2, 4], ['electronics', 2, 1, 2], ['picks', 2, 1, 2], ['medkit', 1, 1, 1], ['battery', 1, 1, 1]),
  st_siege: T(0.6, ['can', 4, 1, 2], ['water', 3, 1, 2], ['ammo9', 3, 4, 8], ['nails', 2, 8, 14], ['bandage', 2, 1, 1], ['shell', 1, 2, 4]),
  st_pack: T(0.65, ['cloth', 3, 2, 3], ['water', 3, 1, 2], ['crackers', 3, 1, 2], ['flashlight', 1, 1, 1], ['bandage', 3, 1, 2], ['pills', 2, 1, 2], ['tape', 2, 1, 2], ['leather', 1, 1, 2]),
  st_hunt: T(0.6, ['arrow', 4, 2, 5], ['electronics', 3, 1, 2], ['gunparts', 1, 1, 1], ['casing', 2, 4, 10], ['spring', 2, 1, 3], ['wire', 2, 1, 3], ['powder', 1, 1, 2]),
  st_med: T(0.6, ['bandage', 4, 1, 2], ['pills', 4, 1, 3], ['medkit', 1, 1, 1], ['chem', 1, 1, 1], ['dwater', 1, 1, 1]),
  st_hoard: T(0.95, ['can', 4, 2, 3], ['water', 4, 2, 3], ['medkit', 2, 1, 1], ['ammo9', 3, 8, 14], ['picks', 2, 2, 3], ['gunparts', 2, 1, 2], ['electronics', 2, 2, 3], ['battery', 1, 1, 2], ['tape', 2, 2, 3]),
  // --- метро: станции и вагоны; metro0…4 — служебная комната станции
  metro: T(0.6, ['cloth', 3, 1, 3], ['water', 3, 1, 2], ['crackers', 3, 1, 2], ['battery', 3, 1, 1], ['pills', 2, 1, 2], ['bandage', 3, 1, 2], ['wire', 3, 2, 4], ['electronics', 2, 1, 2], ['ammo9', 2, 4, 8], ['picks', 2, 1, 2], ['flashlight', 1, 1, 1]),
  metro0: T(0.8, ['ammo9', 4, 6, 12], ['bandage', 3, 1, 2], ['gunparts', 3, 1, 2], ['electronics', 3, 1, 3], ['medkit', 1, 1, 1], ['powder', 2, 1, 3], ['iron', 2, 2, 5]),
  metro1: T(0.8, ['ammo9j', 4, 5, 10], ['ammo76', 3, 4, 8], ['gunparts', 3, 1, 2], ['medkit', 2, 1, 1], ['electronics', 3, 1, 3], ['powder', 2, 2, 3], ['sheet', 2, 1, 2]),
  metro2: T(0.8, ['ammo9c', 4, 4, 8], ['ammo76c', 3, 4, 7], ['gunparts', 3, 1, 3], ['medkit', 2, 1, 1], ['electronics', 3, 2, 4], ['battery', 2, 1, 2]),
  metro3: T(0.8, ['tungsten', 3, 1, 2], ['ammo76t', 3, 3, 6], ['filter', 4, 1, 2], ['medkit', 2, 1, 1], ['gunparts', 2, 1, 3], ['fuel', 2, 1, 2]),
  metro4: T(0.8, ['hubsteel', 3, 1, 3], ['ammo76p', 3, 3, 6], ['medkit', 3, 1, 1], ['electronics', 2, 2, 4], ['gunparts', 2, 2, 3]),
  // --- гараж, двор, улица
  tools: T(0.23, ['hammer', 2, 1, 1], ['screwdriver', 2, 1, 1], ['nails', 4, 8, 14], ['screws', 4, 4, 12], ['tape', 2, 1, 2], ['wire', 2, 1, 4], ['spring', 2, 1, 4], ['glue', 1, 1, 1], ['iron', 3, 1, 3], ['bow', 1, 1, 1], ['arrow', 2, 3, 6], ['lead', 2, 1, 2], ['powder', 1, 1, 1], ['primer', 1, 2, 5], ['arrow_steel', 1, 2, 4], ['lead', 2, 1, 2]),
  benchtop: T(0.15, ['iron', 4, 1, 3], ['lead', 1, 1, 2], ['screws', 2, 3, 8], ['hammer', 1, 1, 1], ['rubber', 1, 1, 1]),
  trash: T(0.06, ['plastic', 3, 1, 3], ['glass', 3, 1, 2], ['aluminum', 3, 1, 3], ['paper', 1, 1, 2], ['casing', 1, 2, 5], ['cloth', 1, 1, 1]),
  bench: T(0.02, ['paper', 1, 1, 1], ['glass', 1, 1, 1]),
  trunk: T(0.2, ['rubber', 3, 1, 3], ['iron', 3, 1, 3], ['wire', 2, 1, 3], ['tape', 1, 1, 1], ['hammer', 1, 1, 1], ['cloth', 1, 1, 2], ['water', 1, 1, 1], ['screwdriver', 1, 1, 1], ['bat', 1, 1, 1], ['medkit', 1, 1, 1], ['lead', 3, 1, 3], ['casing', 1, 3, 6], ['shell', 1, 2, 4]),
  glove: T(0.25, ['paper', 2, 1, 2], ['flashlight', 2, 1, 1], ['tape', 1, 1, 1], ['pills', 1, 1, 1], ['bandage', 1, 1, 1], ['electronics', 1, 1, 1], ['ammo9', 1, 2, 4]),
};

// Сгоревшая квартира: почти ничего не уцелело.
const BURNT = T(0.03, ['iron', 4, 1, 2], ['aluminum', 2, 1, 1], ['glass', 1, 1, 1], ['spring', 1, 1, 2]);

for (const [tag, t] of Object.entries(LOOT)) for (const it of t.items) if (!ITEMS[it[0]]) throw new Error(`loot ${tag}: no item ${it[0]}`);

// Что лежит в месте: { id, n } или null. key — число, своё у каждого помещения (hash зерна и номеров), i — номер места.
export function rollSpot(tag, key, i, burnt = false) {
  const t = burnt ? BURNT : LOOT[tag];
  if (!t || !t.p) return null;
  const r = rng(hash(key, i, 0x51ed));
  if (!r.chance(t.p)) return null;
  const it = r.weighted(t.items.map((x) => [x, x[1]]));
  return { id: it[0], n: it[2] + r.int(it[3] - it[2] + 1) };
}
