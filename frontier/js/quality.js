// Качество и износ. Грейд есть только у конечных изделий — у того, что берут в руки, надевают или ставят:
// инструменты, детали оружия, магазины, броня, станки. Сырьё, полуфабрикаты и патроны — без грейда и лежат стопками.
//
// Изделие — отдельная вещь (экземпляр): { u — номер, id — предмет, g — грейд 0..4, d — прочность сейчас,
// c — потолок прочности (каждый полный ремонт срезает с него 5%), fx — случайные свойства (у эпических одно,
// у легендарных два) }. Модуль не зависит от three.js и от браузера: проверяется в node.

export const GRADES = [
  { id: 'common', name: 'Common', color: '#e8ecf2', hex: 0xe8ecf2, chance: 70, stat: 1, dur: 1, fx: 0 },
  { id: 'good', name: 'Good', color: '#4fd96a', hex: 0x4fd96a, chance: 25, stat: 1.1, dur: 1.25, fx: 0 },
  { id: 'fine', name: 'Excellent', color: '#4f9dff', hex: 0x4f9dff, chance: 3, stat: 1.2, dur: 1.5, fx: 0 },
  { id: 'epic', name: 'Epic', color: '#b667ff', hex: 0xb667ff, chance: 1.9, stat: 1.3, dur: 2, fx: 1 },
  { id: 'legend', name: 'Legendary', color: '#ffc531', hex: 0xffc531, chance: 0.1, stat: 1.45, dur: 3, fx: 2 },
];

// Шанс повышения на ступень (U): после броска по таблице изделие с этим шансом поднимается на грейд.
// Складывается из грейда станка и его свойств; потолок — половина.
export const U_CAP = 0.5;
export const STATION_U = [0, 0.07, 0.15, 0.22, 0.3];

export const REPAIRS = 5;             // столько ремонтов выдерживает обычная вещь без свойств прочности
export const REPAIR_FLOOR = 0.5;      // до этой доли исходного ремонты равными шагами сводят потолок прочности
export const REPAIR_FX = 3;           // столько ремонтов прибавляет каждое свойство прочности (Sturdy, Self-mending)
export const MERGE_N = 5;             // доводка: столько одинаковых вещей одного грейда дают одну следующего
export const MERGE_TOP = 2;           // …но не выше «отличного»: эпическое и легендарное — только удачей
export const RECYCLE = 0.6;           // доля главного материала, которую возвращает переплавка
export const DEATH_WEAR = 0.25;       // столько прочности теряет надетое и то, что было в руках, при гибели

// Вероятности грейдов при шансе повышения u.
export function gradeOdds(u = 0) {
  u = Math.min(U_CAP, Math.max(0, u));
  const base = GRADES.map((g) => g.chance / 100), out = [];
  for (let i = 0; i < base.length; i++) {
    const stay = i === base.length - 1 ? 1 : 1 - u;
    out.push(base[i] * stay + (i ? base[i - 1] * u : 0));
  }
  return out;
}

// Ручная ковка на наковальне: hits ударов по заготовке. Метка бегает по полосе туда-обратно (sweep секунд в одну
// сторону, с каждым ударом быстрее в faster раз); чем ближе к середине пришёлся удар, тем он точнее: в середине
// точность 1, дальше чем на reach полосы от неё — 0. Средняя точность × max — прибавка к шансу повышения грейда.
export const FORGE = { hits: 3, sweep: 1.15, faster: 1.25, reach: 0.36, max: 0.2 };
// Где метка в момент t секунд от начала удара номер i: 0..1.
export function forgePos(t, i = 0) { const x = (t * FORGE.faster ** i) / FORGE.sweep % 2; return x < 1 ? x : 2 - x; }
export const forgeAcc = (pos) => Math.max(0, 1 - Math.abs(pos - 0.5) / FORGE.reach);
export const forgeBonus = (accs) => (accs.length ? (accs.reduce((a, b) => a + b, 0) / accs.length) * FORGE.max : 0);

export function rollGrade(u = 0, rnd = Math.random) {
  let r = rnd() * 100, g = 0;
  for (; g < GRADES.length - 1; g++) { r -= GRADES[g].chance; if (r < 0) break; }
  if (g < GRADES.length - 1 && rnd() < Math.min(U_CAP, Math.max(0, u))) g++;
  return g;
}

// Случайные свойства: у эпической вещи одно, у легендарной два разных. on — классы изделий (item.cls), которым
// свойство может выпасть; if — уточнение по самому предмету (кирка, а не топор; печь, а не верстак): свойство
// выпадает только тому, у кого оно что-то делает. mods — что оно меняет: ключ → число. Ключи читает mod():
// у «прибавок» (ADD) числа складываются, у остальных — перемножаются; нет свойства — 0 и 1. Что каждый ключ
// значит, написано в desc; где он действует — в файле, названном в скобках у раздела.
const kindOf = (it) => it.machine || it.id;
const one = (...ids) => (it) => ids.includes(kindOf(it));
const TIMED = one('furnace', 'kiln', 'maker', 'smelter', 'drill', 'deepdrill', 'farm', 'recycler');      // у кого есть время работы
const MAKES = one('workbench', 'anvil', 'gunbench', 'furnace', 'kiln', 'maker', 'smelter');             // кто делает из сырья
const GRADES_OUT = one('workbench', 'anvil', 'gunbench', 'maker');                                        // кто делает вещи с грейдом
export const AFFIXES = {
  // ---- общие
  sturdy: { name: 'Sturdy', desc: 'wears 30% slower', on: ['tool', 'knife', 'armor', 'mag', 'frame', 'barrel', 'slide', 'spring', 'bit', 'bow'], mods: { wear: 0.7 } },
  mend: { name: 'Self-mending', desc: 'slowly restores itself out of a fight', on: ['armor', 'tool', 'knife', 'bow'], mods: { mend: 1 } },
  glow: { name: 'Glowing', desc: 'lights your way like a torch while in your hand', on: ['tool', 'knife'], mods: { glow: 8 } },

  // ---- инструменты (game.js: work, breakBlock, strikeMob)
  swift: { name: 'Swift', desc: 'works 20% faster', on: ['tool', 'station', 'bit'], if: (it) => it.cls !== 'station' || TIMED(it), mods: { speed: 1.2 } },
  vein: { name: 'Vein-finder', desc: '15% chance of a second ore', on: ['tool', 'bit'], if: (it) => it.tool !== 'axe', mods: { ore: 0.15 } },
  smelt: { name: 'Smelting', desc: 'ore it digs comes out as ingots', on: ['tool'], if: (it) => it.tool === 'pick', mods: { smelt: 1 } },
  tunnel: { name: 'Tunnelling', desc: 'takes the block above along with the one it breaks', on: ['tool'], if: (it) => it.tool === 'pick', mods: { tunnel: 1 } },
  timber: { name: 'Timber', desc: 'a felled log brings down the trunk above it', on: ['tool'], if: (it) => it.tool === 'axe', mods: { timber: 1 } },
  brutal: { name: 'Brutal', desc: 'hits machines twice as hard', on: ['tool'], mods: { dmg: 2 } },

  // ---- клинки (game.js: strikeMob)
  keen: { name: 'Keen', desc: '25% more melee damage', on: ['knife'], mods: { dmg: 1.25 } },
  leech: { name: 'Leeching', desc: 'each hit restores 3 health', on: ['knife'], mods: { leech: 3 } },
  stagger: { name: 'Staggering', desc: 'knocks machines back twice as far', on: ['knife'], mods: { knock: 2 } },
  surgeon: { name: 'Surgical', desc: 'double damage to modules: optics, cells, guns', on: ['knife'], mods: { modDmg: 2 } },
  ambush: { name: 'Ambush', desc: 'triple damage to a machine that has not noticed you', on: ['knife'], mods: { ambush: 3 } },
  finisher: { name: 'Finishing', desc: 'double damage to a machine below a third of its health', on: ['knife'], mods: { finish: 2 } },
  flurry: { name: 'Flurry', desc: 'strikes follow one another without a pause', on: ['knife'], mods: { flurry: 0.35 } },
  salvage: { name: 'Salvaging', desc: 'machines it destroys drop 2 more scrap', on: ['knife'], mods: { salvage: 2 } },
  shorting: { name: 'Shorting', desc: 'a hit shorts a machine out for a second', on: ['knife', 'bow'], mods: { short: 1 } },

  // ---- броня (player.js: worn; game.js: hurt, timers, move, useCart, growth)
  padded: { name: 'Padded', desc: '15% more protection', on: ['armor'], mods: { armor: 1.15 } },
  vital: { name: 'Vital', desc: '+15 to your maximum health', on: ['armor'], mods: { hp: 15 } },
  thorns: { name: 'Reactive', desc: 'a machine that strikes you takes 12 damage', on: ['armor'], mods: { thorns: 12 } },
  dodge: { name: 'Deflecting', desc: '12% chance that a hit does nothing', on: ['armor'], mods: { dodge: 0.12 } },
  stand: { name: 'Last stand', desc: 'once in five minutes a deadly hit leaves you with 1 health', on: ['armor'], mods: { stand: 1 } },
  restore: { name: 'Restoring', desc: 'health starts coming back twice as soon', on: ['armor'], mods: { regen: 0.5 } },
  cushion: { name: 'Cushioned', desc: 'falls hurt half as much', on: ['armor'], mods: { fall: 0.5 } },
  sealed: { name: 'Sealed', desc: 'air filters and grease last 40% longer', on: ['armor'], mods: { cart: 0.7 } },
  fleet: { name: 'Light', desc: 'you move 6% faster', on: ['armor'], mods: { pace: 0.06 } },
  muffled: { name: 'Muffled', desc: 'machines notice you from 20% closer', on: ['armor'], mods: { hush: 0.2 } },

  // ---- магазин (guns.js: feed, insert, fire; player.js: loadMag; game.js: growth)
  smooth: { name: 'Smooth', desc: 'jams half as often', on: ['slide', 'spring', 'mag'], mods: { jam: 0.5 } },
  extended: { name: 'Extended', desc: 'holds twice the rounds', on: ['mag'], mods: { cap: 2 } },
  hot: { name: 'Hot-loaded', desc: 'rounds from it hit twice as hard', on: ['mag'], mods: { magDmg: 2 } },
  wind: { name: 'Second wind', desc: 'emptying it, loaded full, restores 20% of your health', on: ['mag'], mods: { wind: 0.2 } },
  wave: { name: 'Shock wave', desc: 'emptying it, loaded full, sends out a wave: 14 damage to machines within 6 m', on: ['mag'], mods: { wave: 14 } },
  bottomless: { name: 'Bottomless', desc: '15% chance that a shot takes no round from it', on: ['mag'], mods: { free: 0.15 } },
  selfload: { name: 'Self-loading', desc: 'tops itself up from the loose rounds in your bag, a round a second', on: ['mag'], mods: { selfload: 1 } },
  chamber: { name: 'Chambering', desc: 'chambers the first round by itself: no racking after a reload', on: ['mag'], mods: { chamber: 1 } },
  marking: { name: 'Marking', desc: 'machines its rounds hit take 20% more damage for 5 seconds', on: ['mag'], mods: { mark: 1 } },
  opening: { name: 'Opening shot', desc: 'the first round of a full load hits three times as hard', on: ['mag'], mods: { first: 3 } },
  parting: { name: 'Parting shot', desc: 'the last round of a full load hits three times as hard', on: ['mag'], mods: { last: 3 } },

  // ---- рамка (guns.js: fire; game.js: shotNoise)
  gentle: { name: 'Gentle', desc: 'the other parts wear 20% slower', on: ['frame'], mods: { gunwear: 0.8 } },
  steady: { name: 'Steady', desc: 'recoil −30%', on: ['frame', 'spring'], mods: { kick: 0.7 } },
  momentum: { name: 'Momentum', desc: '+6% damage for every hit in a row, up to +48%; a miss resets it', on: ['frame'], mods: { momentum: 0.06 } },
  closer: { name: 'Closing', desc: '+50% damage to a machine below a third of its health', on: ['frame'], mods: { finish: 1.5 } },
  opener: { name: 'Opening', desc: '+50% damage to a machine at full health', on: ['frame'], mods: { opener: 1.5 } },
  adrenal: { name: 'Adrenaline', desc: 'a machine it destroys restores 6 health', on: ['frame'], mods: { killHeal: 6 } },
  scavenger: { name: 'Scavenging', desc: 'a machine it destroys gives back 2 rounds', on: ['frame'], mods: { killAmmo: 2 } },
  balanced: { name: 'Balanced', desc: 'shoots from one hand as steadily as from two', on: ['frame'], if: (it) => it.gun === 'carbine', mods: { onehand: 1 } },
  cool: { name: 'Low-profile', desc: 'its shots raise half the alarm of the belt', on: ['frame'], mods: { alarm: 0.5 } },
  lasered: { name: 'Laser-sighted', desc: 'a built-in laser puts a dot of light where the shot will land', on: ['frame'], mods: { laser: 1 } },

  // ---- ствол (guns.js: fire)
  tight: { name: 'Tight', desc: 'spread −25%', on: ['barrel'], mods: { spread: 0.75 } },
  cold: { name: 'Cold', desc: 'fouling −40%', on: ['barrel'], mods: { foul: 0.6 } },
  quiet: { name: 'Quiet', desc: 'shots are heard 30% closer', on: ['barrel'], mods: { noise: 0.7 } },
  heavy: { name: 'Heavy', desc: 'bullets hit 20% harder', on: ['barrel'], mods: { shot: 1.2 } },
  through: { name: 'Through-and-through', desc: 'the shot goes on through the machine into the next one, at half strength', on: ['barrel', 'bow'], mods: { pierce: 1 } },
  deadeye: { name: 'Deadeye', desc: '+40% damage to modules and weak spots', on: ['barrel'], mods: { modDmg: 1.4 } },
  stopping: { name: 'Stopping', desc: 'hits knock machines back twice as hard', on: ['barrel'], mods: { knock: 2 } },
  arc: { name: 'Arcing', desc: 'a hit has a 20% chance to short a machine out for a second', on: ['barrel'], mods: { short: 0.2 } },

  // ---- затвор и пружина (guns.js: fire, update)
  sure: { name: 'Sure-fire', desc: 'never misfires', on: ['slide'], mods: { dud: 0 } },
  rapid: { name: 'Rapid', desc: 'fires 20% faster', on: ['slide'], mods: { rate: 0.8 } },
  catcher: { name: 'Brass catcher', desc: '40% chance to get the empty case back', on: ['slide'], mods: { brass: 0.4 } },
  selfclear: { name: 'Self-clearing', desc: 'clears a jam or a misfire by itself in a second', on: ['slide'], mods: { selfclear: 1 } },
  snappy: { name: 'Snappy', desc: 'the muzzle settles twice as fast', on: ['spring'], mods: { settle: 2 } },
  doubletap: { name: 'Double tap', desc: '10% chance of a second bullet from the same round', on: ['spring'], mods: { double: 0.1 } },

  // ---- коронка бура (factory.js: stepDrill)
  crushing: { name: 'Crushing', desc: 'the drill puts out crushed ore: twice the metal', on: ['bit'], mods: { crush: 1 } },
  sparing: { name: 'Sparing', desc: 'an ore block lasts twice as long under it', on: ['bit'], mods: { spare: 0.5 } },

  // ---- станки и машины (player.js: craft; factory.js)
  thrifty: { name: 'Thrifty', desc: '10% chance to keep the materials', on: ['station'], if: one('workbench', 'anvil', 'gunbench', 'furnace', 'kiln', 'maker', 'boiler', 'generator'), mods: { thrift: 0.1 } },
  master: { name: 'Masterwork', desc: '+5% to the chance of a better grade', on: ['station'], if: GRADES_OUT, mods: { luck: 0.05 } },
  bounty: { name: 'Bountiful', desc: '10% chance of a double batch', on: ['station'], if: MAKES, mods: { bounty: 0.1 } },
  twin: { name: 'Twin-rolled', desc: 'graded things are rolled twice and the better one is kept', on: ['station'], if: GRADES_OUT, mods: { twin: 1 } },
  frugal: { name: 'Fuel-saving', desc: 'burns half the fuel', on: ['station'], if: one('furnace', 'kiln', 'boiler', 'generator'), mods: { fuel: 0.5 } },
  charged: { name: 'Overcharged', desc: '+25% power', on: ['station'], if: one('boiler', 'generator'), mods: { power: 1.25 } },
  reach: { name: 'Far-reaching', desc: 'reaches 30% further', on: ['station'], if: one('dome', 'turret'), mods: { reach: 1.3 } },
  lode: { name: 'Lode-finding', desc: '20% chance of double ore', on: ['station'], if: one('drill', 'deepdrill'), mods: { ore: 0.2 } },
  lighttouch: { name: 'Light-touch', desc: 'drill bits in it last twice as long', on: ['station'], if: one('drill', 'deepdrill'), mods: { bitwear: 0.5 } },
  harvest: { name: 'Heavy-cropping', desc: '10% chance of a double harvest', on: ['station'], if: one('farm'), mods: { bounty: 0.1 } },
  haven: { name: 'Healing', desc: 'health comes back twice as fast under it', on: ['station'], if: one('dome'), mods: { heal: 2 } },
  sharp: { name: 'Sharpshooting', desc: 'its shots hit 30% harder', on: ['station'], if: one('turret'), mods: { shot: 1.3 } },

  // ---- лук (bow.js)
  quickdraw: { name: 'Quick draw', desc: 'draws 30% faster', on: ['bow'], mods: { draw: 0.7 } },
  heavydraw: { name: 'Heavy draw', desc: 'arrows hit 25% harder', on: ['bow'], mods: { shot: 1.25 } },
  twinstring: { name: 'Twin string', desc: '20% chance to loose a second arrow for free', on: ['bow'], mods: { double: 0.2 } },
  returning: { name: 'Returning', desc: '35% chance that the arrow comes back to the quiver', on: ['bow'], mods: { keep: 0.35 } },
  hunter: { name: 'Hunter', desc: 'double damage to a machine that has not noticed you', on: ['bow'], mods: { ambush: 2 } },
  flat: { name: 'Flat-shooting', desc: 'arrows fly 40% faster and drop less', on: ['bow'], mods: { fly: 1.4 } },

  // ---- налобный фонарь (game.js: lampTick)
  widebeam: { name: 'Wide beam', desc: 'the beam is half as wide again', on: ['lamp'], if: (it) => !it.nv, mods: { cone: 1.5 } },
  farbeam: { name: 'Far beam', desc: 'reaches 40% further', on: ['lamp'], mods: { reach: 1.4 } },
  flood: { name: 'Flood', desc: 'also lights everything within 6 blocks of you', on: ['lamp'], if: (it) => !it.nv, mods: { flood: 6 } },
};

// Какие свойства могут выпасть предмету item (запись ITEMS; можно и просто класс — строкой).
export function affixesFor(item) {
  const it = typeof item === 'string' ? { cls: item } : item;
  return Object.keys(AFFIXES).filter((k) => AFFIXES[k].on.includes(it.cls) && (typeof item === 'string' || !AFFIXES[k].if || AFFIXES[k].if(it)));
}

// Новая вещь. item — запись из ITEMS (у неё cls и dur); grade — грейд; rnd — источник случайности.
export function makeInst(u, item, grade = 0, rnd = Math.random) {
  const c = Math.round((item.dur || 1) * GRADES[grade].dur);
  const pool = affixesFor(item), fx = [];
  for (let i = 0; i < GRADES[grade].fx && pool.length; i++) fx.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  return { u, id: item.id, g: grade, d: c, c, fx };
}

// Число свойства key у вещи: произведение множителей (нет таких — 1), а для «прибавок» — сумма (нет — 0).
const ADD = new Set(['ore', 'thrift', 'luck', 'mend', 'glow', 'smelt', 'tunnel', 'timber', 'leech', 'salvage', 'short', 'hp', 'thorns', 'dodge', 'stand',
  'pace', 'hush', 'wind', 'wave', 'free', 'selfload', 'chamber', 'mark', 'momentum', 'killHeal', 'killAmmo', 'onehand', 'pierce', 'brass', 'selfclear',
  'double', 'crush', 'spare', 'bounty', 'twin', 'keep', 'flood', 'laser', 'reflex', 'stab', 'grip', 'scan']);
export const isAdd = (key) => ADD.has(key);
export function mod(inst, key) {
  let v = ADD.has(key) ? 0 : 1;
  if (!inst?.fx) return v;
  for (const f of inst.fx) {
    const m = AFFIXES[f]?.mods[key];
    if (m !== undefined) v = ADD.has(key) ? v + m : v * m;
  }
  return v;
}
// То же по нескольким вещам сразу (детали оружия, надетая броня): суммы складываются, множители перемножаются.
export function modAll(list, key) {
  let v = ADD.has(key) ? 0 : 1;
  for (const q of list) if (q) v = ADD.has(key) ? v + mod(q, key) : v * mod(q, key);
  return v;
}
// Сколько патронов держит магазин (вещь): «удлинённый» — вдвое.
export const magCap = (mag, item) => Math.round(item.cap * mod(mag, 'cap'));

export const gstat = (inst) => GRADES[inst?.g || 0].stat;
export const worn = (inst) => (inst && inst.c > 0 ? Math.min(1, Math.max(0, 1 - inst.d / inst.c)) : 1);
export const broken = (inst) => !inst || inst.d <= 0;

// Износ: вещь теряет n единиц прочности (с учётом её свойств). true — сломалась этим ударом.
export function wear(inst, n = 1) {
  if (!inst || inst.d <= 0) return false;
  inst.d = Math.max(0, inst.d - n * mod(inst, 'wear'));
  return inst.d <= 0;
}

// Исходная прочность предметов (обычного грейда): её записывает items.js — этому модулю ITEMS не виден.
const BASE_DUR = {};
export function setDur(id, dur) { BASE_DUR[id] = dur; }
// Потолок прочности новой вещи того же вида и грейда; 0 — у вещи нет износа (или вид неизвестен).
export const topOf = (inst) => (inst && !inst.parts && BASE_DUR[inst.id] > 1 ? Math.round(BASE_DUR[inst.id] * GRADES[inst.g || 0].dur) : 0);
// Ремонтов не бесконечно: каждый срезает потолок прочности на равный шаг, и за положенное вещи число ремонтов
// потолок сходит до половины исходного (REPAIR_FLOOR). После последнего вещь «отжила» (spent): её больше не
// чинят, а износившись, она рассыпается (player.crumble).
// Сколько ремонтов выдерживает вещь: обычная — REPAIRS; грейд прибавляет во столько же раз, во сколько
// прибавляет прочности; каждое свойство прочности (медленный износ, самовосстановление) — ещё REPAIR_FX.
const tough = (f) => { const m = AFFIXES[f]?.mods; return !!m && (m.wear < 1 || m.mend > 0); };
export const repairsMax = (inst) => Math.round(REPAIRS * GRADES[inst.g || 0].dur) + REPAIR_FX * (inst.fx || []).filter(tough).length;
// Сколько ремонтов уже было: по тому, на сколько шагов опустился потолок (в сохранении счётчика нет).
export function repairsDone(inst) {
  const top = topOf(inst);
  if (!top) return 0;
  return Math.max(0, Math.ceil((top - inst.c) / (top * (1 - REPAIR_FLOOR) / repairsMax(inst)) - 0.5 - 1e-6));
}
export const spent = (inst) => topOf(inst) > 0 && repairsDone(inst) >= repairsMax(inst);
// Сколько ещё ремонтов выдержит вещь.
export function repairsLeft(inst) {
  if (!topOf(inst) || inst.nr || ATTACH[inst.id]) return 0;
  return Math.max(0, repairsMax(inst) - repairsDone(inst));
}
// Потолок прочности после следующего ремонта.
export function repairTop(inst) {
  const top = topOf(inst);
  if (!top) return inst.c;
  return Math.max(1, Math.round(top * (1 - (1 - REPAIR_FLOOR) * Math.min(1, (repairsDone(inst) + 1) / repairsMax(inst)))));
}

// nr — запрет на ремонт: вещь из редкого события (events.js) служит, пока не износится
export function canRepair(inst) { return !!inst && !inst.nr && !ATTACH[inst.id] && !spent(inst) && inst.d < inst.c * 0.98; }

// Полный ремонт: прочность — до потолка, сам потолок опускается на шаг.
export function repair(inst) {
  inst.c = repairTop(inst);
  inst.d = inst.c;
}

// Шанс повышения у станка: st — его запись { g, fx }.
export function stationU(st) {
  if (!st) return 0;
  return Math.min(U_CAP, STATION_U[st.g || 0] + mod(st, 'luck'));
}

// Строка о состоянии: «Good · 412 / 500».
export function condition(inst) {
  return `${Math.ceil(inst.d)} / ${inst.c}`;
}

// ------------------------------------------------------------------ оружие
//
// Оружие — тоже вещь, но собранная: { u, id, parts: { frame, barrel, slide, spring } — вещи-детали, foul —
// нагар 0..1, mag — вставленный магазин (вещь) или null, ch — патрон в патроннике (id) или null, jam,
// att — обвес в единственной ячейке (вещь, см. ATTACH) или пусто }.
// Грейд оружия на вид — грейд рамки. Каждая деталь отвечает за своё.

export const PART_SLOTS = ['frame', 'barrel', 'slide', 'spring'];

// Обвес. У оружия одна ячейка (gun.att — вещь-обвес или пусто): в неё встаёт что-то одно, так что это выбор.
// Обвес не делают на верстаке: его очень редко оставляют тяжёлые машины (ATT_DROP; game.js, killed). Это вещь
// с прочностью, но без ремонта: служит, пока не износится, — и после этого стоит в ячейке без толку.
// where — куда встаёт на модели (guns.js): top — на крышку, rail — под ствол, muzzle — на дульный срез;
// w — вес при выпадении; dur — прочность: в выстрелах, а у штыка (use: 'stab') — в ударах; guns — каким оружием
// годится (нет — любому); mods — что меняет, теми же ключами, что и свойства деталей.
export const ATTACH = {
  sight_reflex: { name: 'Reflex sight', where: 'top', w: 3, dur: 3000, color: 0x4a5560, mods: { reflex: 1 },
    desc: 'a red dot in its window marks where the shot will land' },
  sight_laser: { name: 'Laser sight', where: 'rail', w: 2, dur: 3000, color: 0xd9423a, mods: { laser: 1 },
    desc: 'a dot of light on the target itself, seen from any hold' },
  compensator: { name: 'Compensator', where: 'muzzle', w: 3, dur: 2500, color: 0x8d939e, mods: { kick: 0.6 },
    desc: 'recoil −40%' },
  suppressor: { name: 'Suppressor', where: 'muzzle', w: 2, dur: 1500, color: 0x23262d, mods: { noise: 0.5 },
    desc: 'heard from half as far, half the belt alarm' },
  // штык: выпад оружием — удар клинка (game.js, stab); stab — урон, pen — класс брони, который он берёт
  bayonet: { name: 'Bayonet', where: 'muzzle', w: 3, dur: 400, use: 'stab', color: 0xc9ced6, mods: { stab: 20 }, pen: 1,
    desc: 'a thrust of the gun cuts: 20 damage, pierces armor class 1' },
  // рукоять-упор: место для второй руки у оружия без цевья; brace — что даёт хват за неё (guns.js, fire)
  foregrip: { name: 'Fore grip', where: 'rail', w: 3, dur: 3000, guns: ['pistol', 'smg'], color: 0x3a3f4a, mods: { grip: 1 }, brace: { kick: 0.5, spread: 0.7 },
    desc: 'held with the other hand: recoil −50%, spread −30%' },
  // анализатор: табло оружия называет машину под стволом, её прочность и модуль, в который смотрит ствол
  analyzer: { name: 'Target analyzer', where: 'rail', w: 2, dur: 3000, color: 0x40d8ff, mods: { scan: 1 },
    desc: 'the readout shows the health of the machine and module you aim at' },
};
// Шанс, что уничтоженная тяжёлая машина оставит обвес, по её классу (heavy 1…3); директор оставляет всегда.
export const ATT_DROP = { heavy: [0, 0.14, 0.17, 0.2], boss: 1 };
// Какой обвес выпал: по весам w.
export function rollAttach(rnd = Math.random) {
  const ids = Object.keys(ATTACH);
  let r = rnd() * ids.reduce((a, id) => a + ATTACH[id].w, 0);
  for (const id of ids) if ((r -= ATTACH[id].w) < 0) return id;
  return ids[ids.length - 1];
}
// Годится ли обвес id оружию gunId.
export const attFits = (id, gunId) => !!ATTACH[id] && (!ATTACH[id].guns || ATTACH[id].guns.includes(gunId));
// Запись обвеса, который стоит на оружии и ещё не изношен, или null.
export const attOf = (gun) => (gun?.att && gun.att.d > 0 && ATTACH[gun.att.id]) || null;
// Число свойства key у обвеса оружия: как mod() у вещи. Изношенный обвес ничего не даёт.
export function attMod(gun, key) {
  const m = attOf(gun)?.mods[key];
  return m !== undefined ? m : ADD.has(key) ? 0 : 1;
}
// Обвес изнашивается: от выстрела (use — 'shot') или от удара штыком ('stab'). true — этим разом износился.
export function attWear(gun, use = 'shot') {
  const a = gun?.att, def = a && ATTACH[a.id];
  return !!def && (def.use || 'shot') === use && wear(a, 1);
}
// Светит ли оружие лазером (обвес или свойство рамки) и стоит ли на нём коллиматор.
export const gunLaser = (gun) => attMod(gun, 'laser') + mod(gun.parts.frame, 'laser') > 0;
export const gunReflex = (gun) => attMod(gun, 'reflex') > 0;

// Оружие — это рамка, в которую вставлены остальные детали. Пока вставлены не все, стрелять из него нельзя.
// Каких деталей не хватает: список мест (пустой — оружие собрано).
export function gunLacks(gun) { return PART_SLOTS.filter((s) => !gun.parts[s]); }
export function gunWhole(gun) { return PART_SLOTS.every((s) => gun.parts[s]); }

// Чего оружию не хватает, чтобы стрелять: название сломанной детали или ''.
export function gunFault(gun) {
  for (const s of PART_SLOTS) if (broken(gun.parts[s])) return s;
  return '';
}

// Числа выстрела. def — запись оружия из GUNS, ammo — запись патрона из AMMO.
export function gunStats(gun, def, ammo) {
  const p = gun.parts, mag = gun.mag;
  const w = (s) => worn(p[s]);
  const jamMod = mod(p.slide, 'jam') * mod(p.spring, 'jam') * (mag ? mod(mag, 'jam') : 1);
  const foul = Math.min(1, gun.foul || 0);
  return {
    spread: def.spread * (1 + 1.5 * w('barrel') ** 2 + 0.6 * foul) / gstat(p.barrel) * mod(p.barrel, 'spread'),
    kick: def.kick / gstat(p.frame) * mod(p.frame, 'kick') * mod(p.spring, 'kick') * attMod(gun, 'kick'),
    // клин: следующий патрон не дошёл — лечится передёргиванием затвора
    jam: (0.003 + 0.1 * w('spring') ** 2 + 0.12 * foul ** 2 + (mag ? 0.08 * worn(mag) ** 2 : 0)) / gstat(p.spring) * jamMod,
    // осечка: патрон не выстрелил
    dud: ((ammo ? ammo.dud : 0) + 0.06 * w('slide') ** 2 / gstat(p.slide)) * mod(p.slide, 'dud'),
    foul: (ammo ? ammo.foul : 0) * mod(p.barrel, 'foul'),
    noise: def.noise * mod(p.barrel, 'noise') * attMod(gun, 'noise'),
    wear: mod(p.frame, 'gunwear'),
    // свойства деталей (AFFIXES): темп, урон пули, урон по модулям, отброс, замыкание, пробой насквозь…
    rate: mod(p.slide, 'rate'), shot: mod(p.barrel, 'shot'), modDmg: mod(p.barrel, 'modDmg'), knock: mod(p.barrel, 'knock'),
    short: mod(p.barrel, 'short'), pierce: mod(p.barrel, 'pierce'), double: mod(p.spring, 'double'),
    brass: mod(p.slide, 'brass'), selfclear: mod(p.slide, 'selfclear'),
    momentum: mod(p.frame, 'momentum'), finish: mod(p.frame, 'finish'), opener: mod(p.frame, 'opener'),
    killHeal: mod(p.frame, 'killHeal'), killAmmo: mod(p.frame, 'killAmmo'), alarm: mod(p.frame, 'alarm') * attMod(gun, 'alarm'),
    mark: mag ? mod(mag, 'mark') : 0,
  };
}

// Один выстрел изнашивает детали. Возвращает название детали, которая этим выстрелом сломалась, или ''.
export function gunWear(gun, st) {
  const p = gun.parts, k = st.wear;
  let out = '';
  if (wear(p.barrel, k)) out = 'barrel';
  if (wear(p.slide, k)) out = out || 'slide';
  if (wear(p.spring, k)) out = out || 'spring';
  if (wear(p.frame, 0.5 * (st.rust || 1))) out = out || 'frame';
  gun.foul = Math.min(1, (gun.foul || 0) + st.foul);
  return out;
}
