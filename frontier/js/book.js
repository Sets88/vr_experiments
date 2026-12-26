import { ORES, BELTS, RELAY, ENV } from './blocks.js';
import { ITEMS, RECIPES, BUILD, GUNS, CATEGORIES, recipeOf } from './items.js';
import { MACHINES } from './factory.js';
import { oreInfo, SOURCES, an } from './guide.js';

// Раздел RECIPES в меню: карточка любого предмета — для чего он, откуда берётся и во что идёт. В списке — то,
// что игроку уже открыто: что делают известные ему рецепты, всё, что в них участвует, машины вкладки BUILD с их
// деталями и всё, что он хоть раз держал. По плиткам деталей можно уйти на карточку любого предмета, даже если
// его в списке ещё нет.
//
// Модуль не зависит от three.js: проверяется в node (см. bookProblems в конце).

// Для чего предмет. У сырья запись обязательна (bookProblems следит), у остального — по желанию: инструментам,
// оружию и броне хватает строк свойств, которые меню пишет само.
const TROPHY_NOTE = 'A trophy the factory cannot make. Nothing uses it yet: keep it for research.';
export const ABOUT = {
  dirt: 'Filler block: ramps, walls, plugging holes.',
  sand: 'Smelts into glass; also a building block.',
  gravel: 'A loose building block.',
  stone: 'The first real material: stone tools, the furnace, the anvil, stairs — and the bodies of factory furnaces.',
  deepstone: 'Hard dark rock from the depths: a strong building block.',
  abyssrock: 'The hardest rock there is: a building block for now.',
  sandstone: 'A desert building block.',
  snow: 'A building block.',
  log: 'Wood: planks, sticks and charcoal all start here. Burns as weak fuel.',
  fiber: 'Twists into string, and string weaves into cloth; also binds the first torches.',
  clay: 'Fires into bricks for the alloy kiln.',
  coal: 'The main fuel of furnaces and boilers; also turns iron into steel and goes into torches and lanterns.',
  sulfur: 'One of the three parts of black powder.',
  niter: 'The main part of black powder.',
  scrap: 'Wreckage of machines: two pieces smelt into an iron ingot.',
  sight_reflex: 'A gun add-on: a small window with a red dot. Raise the gun to your eye and look through it — the dot lies where the shot will land. A gun takes one add-on; put it on in the Bench tab. It wears with every shot and cannot be repaired.',
  sight_laser: 'A gun add-on: a laser under the barrel. It puts a dot of light on whatever the gun points at, from any hold, and the dot changes colour on a module. A gun takes one add-on; put it on in the Bench tab. It wears with every shot and cannot be repaired.',
  compensator: 'A gun add-on for the muzzle: recoil drops by 40%, so the next shot is on target sooner. A gun takes one add-on; put it on in the Bench tab. It wears with every shot and cannot be repaired.',
  suppressor: 'A gun add-on for the muzzle: machines hear the shot from half as far and the belt takes half the alarm from it. A gun takes one add-on; put it on in the Bench tab. It wears with every shot and cannot be repaired.',
  bayonet: 'A gun add-on: a blade under the muzzle. Thrust the gun at a machine — on a screen, the right button at arm\'s length — and it cuts like a knife, through armor of class 1. A gun takes one add-on; put it on in the Bench tab. It wears with every thrust and cannot be repaired.',
  foregrip: 'A gun add-on for a pistol or a submachine gun: a handle under the barrel for the other hand. Held, it halves the recoil and tightens the spread by 30%. A gun takes one add-on; put it on in the Bench tab. It wears with every shot and cannot be repaired.',
  analyzer: 'A gun add-on: the readout of the gun names the machine under the barrel, its health, and the health of the module you point at. A gun takes one add-on; put it on in the Bench tab. It wears with every shot and cannot be repaired.',
  actuator: 'A small drive off a drone or a crawler. The frame and the slide of a pistol each take one — and no bench makes it.',
  trigger_unit: 'The firing unit of a machine that shoots or bites. The frame and the slide of a carbine each take one — and no bench makes it.',
  recoil_damper: 'What lets a spitter lob shell after shell. The frame and the slide of a submachine gun each take one — and no bench makes it.',
  guide_servo: 'The drive that holds a marksman\'s beam on you. The frame and the slide of a rifle each take one — and no bench makes it.',
  medkit: 'Restores 100 health at once — three bandages in one. Keep it for the fight you cannot leave.',
  glowcap: 'A cave mushroom: eat it to heal a little.',
  ore_copper: 'Smelts into copper — the first metal: tools, the anvil, the kiln, sheets for cases and machines.',
  ore_lead: 'Smelts into lead for bullets.',
  ore_iron: 'Smelts into iron: tools, armor, the pistol and every machine of the factory.',
  ore_zinc: 'Smelts into zinc; with copper it makes brass — carbine magazines and jacketed rounds.',
  ore_tin: 'Smelts into tin: tinplate for filter casings, grenades and submachine-gun magazines.',
  shale: 'Rock soaked with oil. An alloy kiln or an auto furnace distils it into fuel, lubricant and plastic.',
  ore_bauxite: 'Smelts into aluminum: the frame, bolt and magazine of the rifle.',
  quartz: 'Melts into optic lenses: the eye of a turret, arc headlamps and beacons — no trophy needed.',
  lithium: 'Thickens lubricant into winter grease, which keeps guns from freezing on the plateau.',
  ore_tungsten: 'Reduced to powder and sintered into blanks: the cores of class 3 rounds and arrows.',
  biomass: 'Bog bloom pulp: with lubricant it makes protective grease. Burns as weak fuel.',
  lens: 'A trophy off machine optics, and from the Frozen plateau on — melted from quartz: the eye of a turret and half of a respawn beacon.', powercell: TROPHY_NOTE, gun_blank: TROPHY_NOTE,
  core_director: 'The heart of a Director. Nothing uses it yet: keep it for research.',

  planks: 'The basic wood: the workbench, the first tools, chests, doors and gun frames.',
  stick: 'Handles of tools and knives, torches, ladders and fences.',
  string: 'Three fibers twisted together: cloth and lanterns.',
  cloth: 'Bandages, the padding of armor, and cleaning a fouled gun at the gun bench.',
  brick: 'Fired clay: four make a block of bricks.',
  bricks: 'A sturdy building block; eight build the alloy kiln.',
  concrete: 'A building block no blast takes: neither a machine\'s shell nor your own grenade. Lay it under and around the factory. Only a pickaxe cuts it.',
  charcoal: 'Burnt wood: fuel as good as coal, and a part of black powder.',
  ingot_copper: 'The first metal: copper tools, the anvil, the kiln, the gun bench and sheets.',
  ingot_lead: 'Cast into bullets.',
  ingot_iron: 'The working metal: tools, armor, pistol parts, gears, drill bits and machines.',
  ingot_zinc: 'Alloyed with copper into brass.',
  ingot_brass: 'Hammered into brass sheet.',
  ingot_steel: 'Iron hardened with coal: steel tools, armor plates, drill bits and the carbine.',
  sheet_copper: 'Cases, primers, bullet jackets, pistol magazines and machine parts.',
  sheet_brass: 'Brass cases and carbine magazines.',
  plate_steel: 'Steel armor is made of these.',
  gear_iron: 'The moving part of machines: conveyors, loaders, drills, the constructor.',
  powder: 'Black powder: goes into primers and rounds.',
  primer: 'Sets off the powder: one in every round.',
  case_copper: 'The case of a lead round.',
  case_brass: 'The case of a jacketed round.',
  bullet_lead: 'The bullet of a lead round.',
  bullet_fmj: 'The bullet of a jacketed round: lead in a copper jacket.',
  glass: 'A see-through building block.',
  ingot_tin: 'A soft white metal: rolled into tinplate.',
  sheet_tin: 'Tinplate: filter casings, grenade bodies and submachine-gun magazines.',
  carbon: 'Coal baked with steam until it soaks up poison: the filling of an air filter.',
  filter_case: 'The tin body of an air filter.',
  filter: 'Lets you breathe toxic air. Keep them in the bag: one goes in by itself where the air is bad and lasts six minutes; the next follows when it is spent. Also stops the gas of a Fumigator — and wears out four times faster in it.',
  fuel: 'Distilled from oil shale: the only thing a generator burns. A boiler takes it too — it burns almost four times as long as coal.',
  lubricant: 'Distilled from oil shale: steel cores are turned with it, and protective grease is made of it.',
  plastic: 'Distilled from oil shale: generators, turrets and the submachine-gun frame.',
  coating: 'Stops rust where everything rusts. Keep it in the bag: a tin goes on by itself and covers all you carry for ten minutes.',
  rod_steel: 'Steel drawn into a rod: turned into steel cores and submachine-gun barrels and springs.',
  core_steel: 'A hardened steel core, turned from a rod with lubricant: the heart of a steel-core bullet.',
  bullet_ap: 'A steel core in lead and a copper jacket.',
  grenade: 'Take it in hand and throw it: it bounces, and goes off in a couple of seconds — or at once if it hits a machine. Clears a swarm; breaks blocks; hurts you too.',
};
Object.assign(ABOUT, {
  chest: 'Holds things; machines next to it take their inputs from it and put their product into it. Thirty cells, a stack or one graded thing in each; its menu can limit how many of them conveyors and machines may fill. Made of planks.',
  beacon: 'Put it down at a base: after a death you wake up next to the last beacon you placed or touched instead of the landing. Break it and you wake at the landing again.',
  sapling: 'Plant it on dirt or grass under the open sky: in a few minutes it grows into a tree. Leaves drop new ones now and then.',
  chest_stone: 'The same chest made of stone, for where there is no wood.',
  dome: `An air dome: within ${ENV.dome.r} blocks of it the marshes do nothing to you — no filter is spent, nothing rusts, the water does not burn. A glowing line on the ground shows where it ends. Needs no power. Built on the Build tab after its research.`,
  chest_sec: 'A chest of four sections, two cells each, one kind of thing per section. A full section takes no more of its kind, so one input cannot crowd out the others: stand it against a machine that needs several. Built on the Build tab.',
  workbench: 'The first station: tools, blocks and furniture are made next to it. Built on the Build tab, like every station and chest.',
  furnace: 'Smelts ore into ingots, sand into glass, clay into brick and logs into charcoal. Burns fuel.',
  anvil: 'Metal work: tools, sheets, armor, gears and drill bits. Also repairs, refines and recycles things — the Bench tab.',
  kiln: 'Makes the alloys: brass and steel. Burns fuel.',
  gunbench: 'Gun parts, magazines and ammunition. Also repairs gun parts and cleans guns — the Bench tab.',
});
for (const g of Object.values(GUNS)) ABOUT[g.id] = `${g.two ? 'A two-handed' : 'A one-handed'} gun: ${g.mag} rounds in the magazine${g.dmg !== 1 ? `, hits ×${g.dmg} as hard as the pistol` : ''}. Built of four parts; each wears on its own.`;
for (const m of ['copper', 'lead', 'iron', 'zinc']) ABOUT['crushed_' + m] = 'Ore crushed by a constructor: smelts like raw ore, but one ore gives two of it — twice the metal. The constructor needs the blueprint “Ore crushing” from a bunker.';

const ORE = Object.fromEntries(ORES.map((o) => [o.id, o]));
const GROUP_NAME = Object.fromEntries(MACHINES.maker.groups.map((g) => [g.id, g.name]));
const MAKERS = [MACHINES.maker, MACHINES.smelter];

// Как получить предмет: список способов. kind: 'craft' — рецепт игрока (r); 'build' — машина из деталей на
// вкладке BUILD; 'gun' — оружие собирается из деталей; 'machine' — делает только машина завода (дроблёная руда).
// Пустой список — сырьё: его не делают, а добывают.
const WAYS = {};
export function ways(id) {
  if (WAYS[id]) return WAYS[id];
  const out = [], it = ITEMS[id];
  if (BUILD[id]) out.push({ kind: 'build', n: 1, ins: BUILD[id] });
  for (const r of RECIPES) if (r.out === id) out.push({ kind: 'craft', r, n: r.n, ins: r.ins, at: r.at, fuel: r.fuel });
  if (it.kind === 'gun') out.push({ kind: 'gun', n: 1, ins: [...Object.values(GUNS[id].parts), GUNS[id].magItem].map((p) => [p, 1]) });
  if (!out.length) {
    for (const m of MAKERS) for (const r of m.make) if (r.out === id && !r.gone) out.push({ kind: 'machine', n: r.n, ins: r.ins, machine: m.id, grp: r.grp || '' });
  }
  return (WAYS[id] = out);
}
// Сырьё — то, что добывают, даже если его можно ещё и сделать (волокно — из бревна).
export const isRaw = (id) => !!SOURCES[id] || ways(id).length === 0;

// Какие машины завода делают предмет сами: ['Constructor (PRESS)', 'Auto furnace'].
export function madeBy(id) {
  const out = [];
  for (const m of MAKERS) {
    const r = m.make.find((q) => q.out === id && !q.gone);
    if (r) out.push(r.grp ? `${m.name} (${GROUP_NAME[r.grp]})` : m.name);
  }
  return out;
}

// С каких машин падает предмет и с каких отстреленных модулей: это знает игра (noteDrops), а не этот модуль.
const DROPS = {};
const MOD_WORDS = { optics: 'optics shot off a machine', cell: 'a blown power cell', gun: 'a gun shot off a machine', plate: 'an armor plate shot off a machine' };
export function noteDrops(mobs, trophies = {}) {
  for (const k of Object.keys(DROPS)) delete DROPS[k];
  for (const m of Object.values(mobs)) for (const [id] of m.drops || []) (DROPS[id] ||= []).push(m.name);
  for (const [kind, t] of Object.entries(trophies)) (DROPS[t[0]] ||= []).push(MOD_WORDS[kind] || kind);
}
export const dropsOf = (id) => DROPS[id] || [];

// Откуда берётся сырьё: { text, ore } — ore — запись руды (у неё в меню рисуется образец и нужная кирка).
export function rawSource(id) {
  const oid = id.startsWith('ore_') ? id.slice(4) : id, o = ORE[oid];
  if (o) {
    const k = oreInfo(oid);
    let text = `Ore in stone at ${k.from}–${k.to} m, most near ${k.best} m${k.where ? ` — ${k.where}` : ''}. Needs ${an(k.pickName)}.`;
    if (o.seal) text += ` Beyond the ${BELTS[0]} it is sealed until the ${RELAY.per} relays of the ${BELTS[RELAY.belt]} are broken.`;
    if (o.boss) text += ` It is sealed until the Director of the ${BELTS[o.boss]} is destroyed.`;
    return { text, ore: oid, pick: k.pick };
  }
  return { text: SOURCES[id] ? `${SOURCES[id][0].toUpperCase()}${SOURCES[id].slice(1)}.` : '', ore: null, pick: null };
}

// Во что идёт предмет: { ids — что из него делают (по порядку таблицы предметов), hidden — сколько ещё рецептов
// с ним игрок пока не открыл }. knows(r) — знает ли игрок рецепт; без него считаются все.
export function usedIn(id, knows = null) {
  const set = new Set(), dark = new Set(), it = ITEMS[id];
  for (const r of RECIPES) if (r.ins.some(([i]) => i === id)) (!knows || knows(r) ? set : dark).add(r.out);
  for (const [b, ins] of Object.entries(BUILD)) if (ins.some(([i]) => i === id)) set.add(b);
  for (const r of MACHINES.maker.make) if (r.grp === 'crush' && r.ins[0][0] === id) set.add(r.out);
  if ((it.kind === 'part' || it.kind === 'mag') && it.gun) set.add(it.gun);
  if (it.kind === 'bit') { set.add('drill'); set.add('deepdrill'); }
  for (const k of set) dark.delete(k);
  return { ids: Object.keys(ITEMS).filter((k) => set.has(k)), hidden: dark.size };
}

// Что делают на станке (известными игроку рецептами).
export function madeAt(station, knows = null) {
  const set = new Set();
  for (const r of RECIPES) if (r.at === station && (!knows || knows(r))) set.add(r.out);
  return Object.keys(ITEMS).filter((k) => set.has(k));
}

// Разделы списка: всё, сырьё и разделы крафта.
export const BOOK_CATS = [{ id: 'all', name: 'All' }, { id: 'raw', name: 'Raw' }, ...CATEGORIES];
export function bookCat(id) {
  if (isRaw(id)) return 'raw';
  if (BUILD[id]) return ITEMS[id].machine ? 'factory' : 'basic';      // станки, сундуки и маяк — рядом с тем, что делают на верстаке
  const r = recipeOf(id);
  if (r) return r.cat;
  return ITEMS[id].kind === 'gun' ? 'weapon' : 'mat';
}
const CAT_ORDER = Object.fromEntries(BOOK_CATS.map((c, i) => [c.id, i]));

// Что игроку открыто, по разделам: сырьё первым. player — { knows(r), known }.
export function openItems(player) {
  const s = new Set();
  const add = (id) => { if (ITEMS[id]) s.add(id); };
  for (const r of RECIPES) {
    if (!player.knows(r)) continue;
    add(r.out);
    for (const [i] of r.ins) add(i);
    if (r.at) add(r.at);
  }
  // машины завода в списке всегда; станки, сундуки и маяк — когда их проект открыт исследованием
  for (const [b, ins] of Object.entries(BUILD)) {
    if (!ITEMS[b].machine && player.canBuildKind && !player.canBuildKind(b)) continue;
    add(b);
    for (const [i] of ins) add(i);
  }
  for (const id of player.known) add(id);
  // рамка — это оружие: вместе с ней в списке и оно само, и остальные его детали
  for (const id of [...s]) {
    const it = ITEMS[id], gun = it.kind === 'gun' ? id : it.kind === 'part' && it.slot === 'frame' ? it.gun : null;
    if (gun) { add(gun); for (const [p] of ways(gun)[0].ins) add(p); }
  }
  // всё, из чего делают открытое, — тоже в списке, до самого сырья: иначе видно, что нужен кирпич, но не видно
  // ни глины, из которой он, ни где её взять (рецепт при этом может быть ещё не открыт — карточка так и скажет)
  const todo = [...s];
  while (todo.length) {
    for (const w of ways(todo.pop())) {
      for (const k of [...w.ins.map(([i]) => i), w.at, w.machine]) if (k && ITEMS[k] && !s.has(k)) { s.add(k); todo.push(k); }
    }
  }
  return Object.keys(ITEMS).filter((id) => s.has(id)).sort((a, b) => CAT_ORDER[bookCat(a)] - CAT_ORDER[bookCat(b)]);
}

// Проверка: у каждого предмета есть способ получить его или описание, откуда он берётся; у сырья — для чего оно.
export function bookProblems() {
  const out = [];
  for (const id of Object.keys(ITEMS)) {
    if (!isRaw(id)) continue;
    if (!rawSource(id).text) out.push(`no source for raw ${id}`);
    if (!ABOUT[id]) out.push(`no purpose for raw ${id}`);
  }
  for (const id of Object.keys(ABOUT)) if (!ITEMS[id]) out.push(`about: unknown item ${id}`);
  return out;
}
