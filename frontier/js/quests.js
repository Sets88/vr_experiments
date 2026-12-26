// Начальные задания: цепочка, которая ведёт игрока от первого бревна до победы над директором Ржавых пустошей и
// по дороге показывает всё, что есть в игре, — исследования, станки, руду, оружие, завод, бункеры, ретрансляторы,
// радиовышки, заводы машин. Только данные и чистые функции — проверяется в node.
//
// Задания идут строго по порядку: текущее — первое несделанное. Сделанное запоминается (Player.quests) и обратно
// не открывается, даже если условие перестало выполняться (брёвна потратили). Условие смотрит на то, что игрок
// уже успел: одно действие может закрыть несколько заданий подряд, а старое сохранение при первой проверке
// проходит цепочку молча до того места, где игрок на самом деле находится.
//
// Задание: { id, title — коротко, что сделать; text(f) — как; done(f); prog(f) → [есть, надо] — счётчик (не у
// всех); mark — на что показывает стрелка на карте: 'out' — граница Ржавых пустошей, 'relay', 'bunker', 'tower',
// 'works', 'boss' — ближайшее такое место (см. Game.questTarget) }.
// f — факты об игре (questFacts): has(id) — вещь когда-либо была в руках или построена; n(id) — сколько её в
// сумке; res(id) — исследование открыто; ents(kind) — сколько таких машин стоит; made(kind) — сколько они
// выдали; kills; belts — самый дальний пояс, где был игрок; relays — сломано ретрансляторов Ржавых пустошей;
// bunkers — терминалов открыто; towers — радиостанций сломано; works — заводов машин остановлено; boss —
// директор Ржавых пустошей побеждён; vr — игра в шлеме.
import { ITEMS, BOWS, ARROWS } from './items.js';
import { RNODE } from './research.js';
import { BELTS, RELAY } from './blocks.js';

const low = (id) => ITEMS[id].name.toLowerCase();
// Цена исследования, как её пишет справочник: «8 iron ingot + 8 copper ingot».
const cost = (id) => RNODE[id].cost.map(([i, n]) => `${n} ${low(i)}`).join(' + ');
const node = (id) => RNODE[id].name;

export const QUESTS = [
  {
    id: 'wood', title: 'Get wood',
    text: (f) => (f.vr ? 'Hold the grip button and hit a tree trunk until it breaks. Gather 5 logs' : 'Hit a tree trunk until it breaks: hold the left mouse button. Gather 5 logs'),
    prog: (f) => [f.n('log'), 5], done: (f) => f.n('log') >= 5 || f.res('planks'),
  },
  {
    id: 'planks', title: 'Research planks',
    text: (f) => `Recipes are bought with what you gather. Open the menu (${f.vr ? 'X on the off hand' : 'E or Tab'}), RESEARCH tab, and pay ${cost('planks')} for ${node('planks')}`,
    done: (f) => f.res('planks'),
  },
  {
    id: 'workbench', title: 'Build a workbench',
    text: () => `CRAFT tab: make planks from logs. RESEARCH tab: ${node('workbench')} costs ${cost('workbench')}. Then the BUILD tab: pick the workbench and put it down — it is built on the spot from 4 planks`,
    done: (f) => f.has('workbench'),
  },
  {
    id: 'pick', title: 'Make a wooden pickaxe',
    text: () => `RESEARCH tab: ${node('woodtools')} cost ${cost('woodtools')} (sticks are made from planks). Then stand next to the workbench and craft the pickaxe in the CRAFT tab`,
    done: (f) => f.has('pick_wood') || f.has('pick_stone'),
  },
  {
    id: 'stonepick', title: 'Make a stone pickaxe',
    text: () => `Dig down to stone with the wooden pickaxe. ${node('stonetools')} cost ${cost('stonetools')}; the pickaxe itself is made at the workbench from 3 stone and 2 sticks`,
    done: (f) => f.has('pick_stone'),
  },
  {
    id: 'coal', title: 'Find coal',
    text: () => 'Black specks in stone: look at cliffs, hillsides and cave walls, or dig a stairway down. The GUIDE tab shows how every ore looks. Gather 6 coal',
    prog: (f) => [f.n('coal'), 6], done: (f) => (f.has('coal') && f.n('coal') >= 6) || f.res('smelting'),
  },
  {
    id: 'copper', title: 'Mine copper ore',
    text: () => 'Orange nuggets in stone, in the same cliffs and caves as coal. A stone pickaxe takes it. Gather 8 copper ore',
    prog: (f) => [f.n('ore_copper'), 8], done: (f) => (f.has('ore_copper') && f.n('ore_copper') >= 8) || f.has('ingot_copper'),
  },
  {
    id: 'smelt', title: 'Build a furnace and smelt copper',
    text: () => `RESEARCH tab: ${node('smelting')} costs ${cost('smelting')}. BUILD tab: a furnace is 8 stone. Next to it, CRAFT tab: copper ingots from ore, with coal as fuel. Smelting takes time — the ingots come to the bag when you walk up`,
    done: (f) => f.has('ingot_copper'),
  },
  {
    id: 'anvil', title: 'Build an anvil',
    text: () => `RESEARCH tab: ${node('anvil')} costs ${cost('anvil')}. BUILD tab: the anvil itself is 6 copper ingots and 4 stone. Metal tools and sheets are made at it, and worn things are repaired`,
    done: (f) => f.has('anvil'),
  },
  {
    id: 'copperpick', title: 'Forge a copper pickaxe',
    text: () => `RESEARCH tab: ${node('coppertools')} cost ${cost('coppertools')}. The pickaxe is forged at the anvil from 3 copper ingots and 2 sticks. It is the first that takes iron ore`,
    done: (f) => f.has('pick_copper') || f.has('pick_iron'),
  },
  {
    // у кого уже есть пистолет (старое сохранение), того к луку не возвращают
    id: 'bow', title: 'Make a bow and arrows',
    text: (f) => `RESEARCH tab, Archery branch: ${node('bow')} cost ${cost('bow')} — string is made from plant fiber, fiber from logs. The bow is made at the workbench, arrows by hand. No machine hears an arrow. ${f.vr
      ? 'Take an arrow from over your shoulder with the other hand, bring it to the string, pull back and let go'
      : 'Hold the left button to draw, release to shoot'}`,
    done: (f) => (Object.keys(BOWS).some(f.has) && Object.keys(ARROWS).some(f.has)) || f.has('pistol'),
  },
  {
    id: 'kill', title: 'Destroy a machine',
    text: () => 'Away from the landing site machines find you — drones and crawlers at first. Shoot one with the bow or break it with a tool in your hand. What is left of it is scrap: two pieces smelt into an iron ingot',
    done: (f) => f.kills > 0,
  },
  {
    id: 'iron', title: 'Smelt iron',
    text: () => 'Iron ore is rust-red bands in stone, deeper than copper and scarce in the Basin; a copper pickaxe takes it. Scrap from machines smelts into iron too: 2 scrap — one ingot. Gather 12 iron ingots',
    prog: (f) => [f.n('ingot_iron'), 12], done: (f) => (f.has('ingot_iron') && f.n('ingot_iron') >= 12) || f.res('building') || f.res('gunbench'),
  },
  {
    id: 'gun', title: 'Make a pistol',
    text: () => `RESEARCH tab: ${node('gunbench')} costs ${cost('gunbench')}. Build the gun bench (BUILD tab) and make the pistol at it part by part: frame, barrel, slide, spring, magazine. The frame needs a part no bench makes — the ${low('actuator')}: machines you destroy leave one now and then`,
    done: (f) => f.has('pistol'),
  },
  {
    id: 'ammo', title: 'Make rounds and load the pistol',
    text: (f) => `RESEARCH tab: ${node('leadpowder')}. A round is a case, a bullet, powder and a primer — copper, lead, saltpeter, sulfur and charcoal, all of it lies in the Basin; the GUIDE tab has the recipes. ${f.vr ? 'To reload, squeeze the grip of the gun hand to drop the magazine and take a loaded one from over your shoulder' : 'R reloads'}`,
    done: (f) => f.has('round_lead'),
  },
  {
    id: 'building', title: 'Research factory building',
    text: () => `RESEARCH tab, Factory branch: ${node('building')} costs ${cost('building')} (sheets are pressed at the anvil). It opens conveyors and the FACTORY page of the BUILD tab`,
    done: (f) => f.res('building'),
  },
  {
    id: 'power', title: 'Build a boiler and a drill',
    text: () => `Research ${node('power')} and ${node('drilling')}. Stand a drill on the ground above ore — the project in your hand says what lies below — and a boiler within a few blocks of it. Feed the boiler coal and give the drill an iron drill bit`,
    prog: (f) => [Math.min(1, f.ents('boiler')) + Math.min(1, f.ents('drill')), 2], done: (f) => f.ents('boiler') > 0 && f.ents('drill') > 0,
  },
  {
    id: 'line', title: 'Build a line: drill, conveyor, furnace, chest',
    text: () => `Research ${node('autofurnace')}. Lead a conveyor from the front of the drill into an electric furnace, stand a chest in front of the furnace, keep the boiler fed. The task is done when the furnace gives its first ingot`,
    prog: (f) => [Math.min(1, f.ents('belt')) + Math.min(1, f.ents('smelter')) + Math.min(1, f.made('smelter')), 3], done: (f) => f.made('smelter') > 0,
  },
  {
    id: 'out', title: `Go to the ${BELTS[1]}`, mark: 'out',
    text: () => `The dashed arc on the map is the edge of the next belt; the number under the map is the distance to it. Machines there are armored: take the pistol, rounds and bandages. Noise raises the alarm of a belt — the bar next to your health`,
    done: (f) => f.belts >= 1,
  },
  {
    id: 'bunker', title: 'Open a bunker terminal', mark: 'bunker',
    text: () => 'A concrete hut under a mast with a light, a blue square on the map. Ladders lead down to a hall and a vault; androids guard both. The terminal in the vault gives a blueprint — a recipe no research opens',
    done: (f) => f.bunkers > 0,
  },
  {
    id: 'relay', title: 'Break the relays', mark: 'relay',
    text: () => `Red triangles on the map: masts that seal the ores of the ${BELTS[1]} and call machines while you are near. Climb the ladder inside and break the core on top. There are ${RELAY.per}`,
    prog: (f) => [f.relays, RELAY.per], done: (f) => f.relays >= RELAY.per,
  },
  {
    id: 'tower', title: 'Climb a radio tower and break its station', mark: 'tower',
    text: (f) => (f.vr
      ? 'A tall dark tower with yellow ledges, an orange mast on the map. Squeeze the grip at a ledge and pull yourself along and up, hand over hand, from balcony to balcony. Break the blue core on top: the belt hears you worse and sends fewer machines'
      : 'A tall dark tower with yellow ledges, an orange mast on the map. Jump at a ledge holding forward to catch it; left and right move along and up; forward climbs over onto a balcony. Break the blue core on top: the belt hears you worse and sends fewer machines'),
    done: (f) => f.towers > 0,
  },
  {
    id: 'works', title: 'Stop a machine works', mark: 'works',
    text: () => 'A walled yard on the map: machines are built there. Fight your way in and break its cores; then hold it — the machines come to take it back, wave after wave. A stopped works means a quieter belt',
    done: (f) => f.works > 0,
  },
  {
    id: 'boss', title: `Defeat the Director of the ${BELTS[1]}`, mark: 'boss',
    text: () => 'The violet diamond on the map is its yard. It wakes when you come close and fights alone. Its hull holds: shoot off the plates and guns first. Bring armor, jacketed rounds, bandages and a full belt of magazines',
    done: (f) => f.boss,
  },
];

export const QUEST = Object.fromEntries(QUESTS.map((q) => [q.id, q]));

// Факты для условий заданий — из игры g.
export function questFacts(g) {
  const p = g.player;
  let kinds = null, made = null;
  const scan = () => {
    kinds = {}; made = {};
    for (const e of g.factory.ents.values()) { kinds[e.kind] = (kinds[e.kind] || 0) + 1; made[e.kind] = (made[e.kind] || 0) + (e.made || 0); }
  };
  return {
    vr: !!g.ctl?.vr,
    has: (id) => p.known.has(id),
    n: (id) => p.count(id),
    res: (id) => p.research.has(id),
    ents: (kind) => { if (!kinds) scan(); return kinds[kind] || 0; },
    made: (kind) => { if (!made) scan(); return made[kind] || 0; },
    kills: p.stats.kills || 0,
    belts: p.belts || 0,
    relays: g.relaysDown(RELAY.belt),
    bunkers: g.bunkers.size,
    towers: g.towers.size,
    works: g.works.stopped.size,
    boss: g.bosses.has(1),
  };
}

// Текущее задание: первое, которого нет в done (Set id); null — цепочка пройдена.
export function questNow(done) {
  for (const q of QUESTS) if (!done.has(q.id)) return q;
  return null;
}

// Закрыть всё, что уже выполнено, начиная с текущего; возвращает закрытые задания по порядку.
export function questStep(done, f) {
  const out = [];
  for (let q = questNow(done); q && q.done(f); q = questNow(done)) { done.add(q.id); out.push(q); }
  return out;
}

// Проверка таблицы при запуске с ?debug: [строки о том, что не так].
export function questProblems() {
  const bad = [], seen = new Set();
  const f = { vr: false, has: () => false, n: () => 0, res: () => false, ents: () => 0, made: () => 0, kills: 0, belts: 0, relays: 0, bunkers: 0, towers: 0, works: 0, boss: false };
  for (const q of QUESTS) {
    if (seen.has(q.id)) bad.push(`${q.id}: twice`);
    seen.add(q.id);
    if (q.done(f)) bad.push(`${q.id}: done in an empty game`);
    for (const vr of [false, true]) { const t = q.text({ ...f, vr }); if (!t || t.length > 330) bad.push(`${q.id}: text ${t ? t.length : 0}`); }
    if (q.title.length > 46) bad.push(`${q.id}: title ${q.title.length}`);
    if (q.prog) { const [a, b] = q.prog(f); if (a !== 0 || !(b > 0)) bad.push(`${q.id}: prog`); }
  }
  return bad;
}
