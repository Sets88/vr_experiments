import { ITEMS, RECIPES, BUILD, BUILD_PLAN, progression } from './items.js';

// Исследования: дерево, по которому игрок открывает рецепты, машины и разделы меню. Узел стоит ресурсов —
// добытых или сделанных на прежних шагах (не обязательно тех, из которых потом делают открытое). Часть узлов
// не видна, пока игрок не встретился с тем, к чему они относятся: дошёл до пояса или подержал вещь в руках.
// Модуль не знает ни о three.js, ни об игре: проверяется в node (researchProblems в конце).
//
// Узел: { id, name, branch, at: [столбец, строка] — место в дереве своей ветки, cost: [[предмет, сколько]…],
//   need: [узлы, без которых его не открыть] (могут быть из другой ветки), see — когда узел появляется:
//   { belt: N } — игрок заходил в пояс N; { item: [id…] } — держал в руках хоть одну из этих вещей;
//   recipes: [предметы — открываются все рецепты, дающие их, кроме рецептов по чертежам из бункеров],
//   build: [машины вкладки BUILD], feat: [разделы меню: 'build', 'layouts'], text — что это даёт }.
// Рецепты с пометкой basic (items.js) исследований не требуют.

export const R_BRANCHES = [
  { id: 'basics', name: 'BASICS' },
  { id: 'metal', name: 'METAL' },
  { id: 'guns', name: 'GUNS' },
  { id: 'factory', name: 'FACTORY' },
  { id: 'marsh', name: 'MARSHES' },
  { id: 'archery', name: 'ARCHERY' },
  { id: 'plateau', name: 'PLATEAU' },
];

// Разделы меню, которые открывают исследования: имя — для строк «что открывает».
export const FEATS = {
  build: { name: 'Factory page of the BUILD tab', icon: 'maker', text: 'Machines join the stations of the BUILD tab: they are built from parts, a project in the hand. With them comes the top view of the factory' },
  layouts: { name: 'LAYOUTS tab of the menu', icon: 'layout', text: 'A new tab of the menu: save a piece of the factory as a layout, draw one on a squared sheet, build it in one press' },
};

export const RESEARCH = [
  // ---- основы
  { id: 'planks', name: 'Planks', branch: 'basics', at: [0, 0], cost: [['log', 5]], need: [], recipes: ['planks'],
    text: 'Logs sawn into planks: the start of everything made of wood — sticks, a workbench, the first tools.' },
  { id: 'workbench', name: 'Workbench', branch: 'basics', at: [1, 0], cost: [['planks', 8]], need: ['planks'], build: ['workbench'],
    text: 'The first station, and with it the BUILD tab of the menu: stations and chests are not crafted but built on the spot from what is in the bag. Stay next to the workbench: tools and furniture are made there.' },
  { id: 'woodtools', name: 'Wooden tools', branch: 'basics', at: [2, 0], cost: [['stick', 4], ['planks', 4]], need: ['workbench'], recipes: ['pick_wood', 'axe_wood'],
    text: 'A pickaxe that digs stone and an axe that fells trees faster than bare hands.' },
  { id: 'stonetools', name: 'Stone tools', branch: 'basics', at: [3, 0], cost: [['stone', 12], ['stick', 4]], need: ['woodtools'], recipes: ['pick_stone', 'axe_stone'],
    text: 'A stone pickaxe takes coal, copper, lead, sulfur and saltpeter.' },
  { id: 'masonry', name: 'Masonry', branch: 'basics', at: [4, 0], cost: [['stone', 24]], need: ['stonetools'], recipes: ['stairs_stone'], build: ['chest_stone'],
    text: 'Stone chests and stairs: storage and steps for where there is no wood.' },
  { id: 'carpentry', name: 'Carpentry', branch: 'basics', at: [2, 1], cost: [['planks', 16]], need: ['workbench'], recipes: ['door', 'ladder', 'stairs_planks', 'fence', 'table', 'stool'], build: ['chest'],
    text: 'Everything a shelter is made of: a chest, a door, ladders, stairs, fences and furniture.' },
  { id: 'bricks', name: 'Brick and glass', branch: 'basics', at: [4, 1], cost: [['clay', 8], ['sand', 8]], need: ['masonry', 'smelting'], recipes: ['brick', 'bricks', 'glass', 'stairs_bricks'],
    text: 'Clay fired into brick and sand into glass, in a furnace. Brick is what the alloy kiln is built of.' },
  { id: 'cloth', name: 'Cloth and dressings', branch: 'basics', at: [0, 2], cost: [['fiber', 9]], need: [], recipes: ['cloth', 'bandage'],
    text: 'String woven into cloth, and cloth into bandages that stop the bleeding and give health back.' },

  // ---- металл
  { id: 'smelting', name: 'Smelting', branch: 'metal', at: [0, 0], cost: [['stone', 16], ['coal', 6]], need: ['stonetools'],
    recipes: ['ingot_copper', 'ingot_lead', 'ingot_iron', 'ingot_zinc', 'charcoal', 'torch'], build: ['furnace'],
    text: 'A furnace: ore into ingots, logs into charcoal. Coal and charcoal also make four torches where fiber made one.' },
  { id: 'anvil', name: 'Anvil', branch: 'metal', at: [1, 0], cost: [['ingot_copper', 8]], need: ['smelting'], recipes: ['sheet_copper'], build: ['anvil'],
    text: 'Metal work: sheets, tools and armor are hammered out on it; it also repairs, refines and recycles.' },
  { id: 'coppertools', name: 'Copper tools', branch: 'metal', at: [2, 0], cost: [['ingot_copper', 6], ['stick', 4]], need: ['anvil'], recipes: ['pick_copper', 'axe_copper'],
    text: 'A copper pickaxe is the first that takes iron, zinc and tin.' },
  { id: 'irontools', name: 'Iron tools', branch: 'metal', at: [3, 0], cost: [['ingot_iron', 6]], need: ['coppertools'], recipes: ['pick_iron', 'axe_iron', 'knife_iron', 'lantern'],
    text: 'Iron pickaxe and axe, a knife that knocks small machines back, and a lantern.' },
  { id: 'ironarmor', name: 'Iron armor', branch: 'metal', at: [4, 0], cost: [['ingot_iron', 10], ['cloth', 4]], need: ['irontools', 'cloth'], recipes: ['helmet_iron', 'vest_iron'],
    text: 'A helmet and a plate vest: less damage while the plates hold.' },
  { id: 'alloys', name: 'Alloys', branch: 'metal', at: [2, 1], cost: [['ingot_copper', 8], ['brick', 12]], need: ['anvil', 'bricks'], recipes: ['ingot_brass', 'ingot_steel', 'sheet_brass'], build: ['kiln'],
    text: 'An alloy kiln: copper and zinc into brass, iron and coal into steel.' },
  { id: 'steeltools', name: 'Steel working', branch: 'metal', at: [3, 1], cost: [['ingot_steel', 8]], need: ['alloys'], recipes: ['pick_steel', 'axe_steel', 'knife_steel', 'rod_steel'],
    text: 'Steel tools, a machete that cuts armor of class 1, and steel rod.' },
  { id: 'steelarmor', name: 'Steel armor', branch: 'metal', at: [4, 1], cost: [['ingot_steel', 12], ['cloth', 6]], need: ['steeltools', 'cloth'], recipes: ['plate_steel', 'helmet_steel', 'vest_steel'],
    text: 'Steel plate, and a helmet and a vest made of it.' },

  { id: 'headlamp', name: 'Headlamp', branch: 'metal', at: [0, 1], cost: [['ingot_iron', 4], ['glass', 2], ['coal', 4]], need: ['smelting', 'bricks'], recipes: ['headlamp'],
    text: 'A lamp worn on the head — a place of its own, so both hands stay free. Raise a hand to your head and press the trigger to switch it; on a screen, the L key.' },
  { id: 'arclamp', name: 'Arc headlamp', branch: 'metal', at: [0, 2], cost: [['lens', 1], ['ingot_steel', 4]], need: ['headlamp', 'alloys'], see: { item: ['powercell', 'lens'] }, recipes: ['headlamp_arc'],
    text: 'A headlamp built around a power cell and a lens off the machines: the beam reaches almost twice as far.' },

  // ---- оружие
  { id: 'gunbench', name: 'Gunsmithing', branch: 'guns', at: [0, 0], cost: [['ingot_iron', 8], ['ingot_copper', 8]], need: ['anvil'],
    recipes: ['frame_pistol', 'barrel_pistol', 'slide_pistol', 'spring_pistol', 'mag_pistol'], build: ['gunbench'],
    text: 'A gun bench and the pistol, part by part: frame, barrel, slide, spring and magazine.' },
  { id: 'leadpowder', name: 'Lead and gunpowder', branch: 'guns', at: [1, 0],
    cost: [['ingot_copper', 24], ['ingot_iron', 12], ['niter', 12], ['sulfur', 6], ['charcoal', 6]], need: ['gunbench'],
    recipes: ['powder', 'primer', 'case_copper', 'bullet_lead', 'round_lead'],
    text: 'The whole ammunition line at once: black powder, primers, copper cases, lead bullets and the finished lead round.' },
  { id: 'fmj', name: 'Jacketed rounds', branch: 'guns', at: [2, 0], cost: [['ingot_brass', 16], ['ingot_lead', 16], ['powder', 24]], need: ['leadpowder', 'alloys'],
    recipes: ['case_brass', 'bullet_fmj', 'round_fmj'],
    text: 'Brass cases and jacketed bullets: rounds that pierce armor of class 1 — the Rust flats.' },
  { id: 'carbine', name: 'Carbine', branch: 'guns', at: [1, 1], cost: [['ingot_steel', 12], ['planks', 8]], need: ['gunbench', 'alloys'],
    recipes: ['frame_carbine', 'barrel_carbine', 'slide_carbine', 'spring_carbine', 'mag_carbine'],
    text: 'A two-handed steel gun: hits far harder and far truer than the pistol.' },
  { id: 'ap', name: 'Steel-core rounds', branch: 'guns', at: [3, 0], cost: [['ingot_steel', 12], ['lubricant', 6]], need: ['fmj', 'distill', 'steeltools'], see: { belt: 2 },
    recipes: ['core_steel', 'bullet_ap', 'round_ap'],
    text: 'Rounds with a steel core pierce armor of class 2 — what the machines of the marshes wear.' },
  { id: 'p3', name: 'Tungsten-core rounds', branch: 'guns', at: [4, 0], cost: [['blank_tungsten', 6], ['smokeless', 12]], need: ['ap', 'tungsten', 'smokeless'], see: { belt: 3 },
    recipes: ['core_tungsten', 'bullet_t', 'round_t'],
    text: 'Rounds with a tungsten core on smokeless powder pierce armor of class 3 — what the machines of the Frozen plateau wear.' },
  { id: 'rifle', name: 'Rifle', branch: 'guns', at: [3, 1], cost: [['ingot_aluminum', 8], ['rod_steel', 8]], need: ['carbine', 'aluminum', 'ap'], see: { belt: 3 },
    recipes: ['frame_rifle', 'barrel_rifle', 'slide_rifle', 'spring_rifle', 'mag_rifle'],
    text: 'A long two-handed gun: one slow shot that hits three times as hard as a pistol and lands where it is aimed — for optics and power cells from far away.' },
  { id: 'smg', name: 'Submachine gun', branch: 'guns', at: [2, 1], cost: [['ingot_steel', 12], ['plastic', 8]], need: ['carbine', 'distill', 'steeltools', 'filter'], see: { belt: 2 },
    recipes: ['frame_smg', 'barrel_smg', 'slide_smg', 'spring_smg', 'mag_smg'],
    text: 'Fires in bursts while the trigger is held: weaker and wider than a pistol, and just right against a swarm.' },
  { id: 'grenade', name: 'Grenades', branch: 'guns', at: [2, 2], cost: [['sheet_tin', 6], ['powder', 30]], need: ['leadpowder', 'filter'], see: { belt: 2 },
    recipes: ['grenade'],
    text: 'A tin can of powder with a primer: thrown by hand, it clears a swarm and breaks blocks.' },

  // ---- завод
  { id: 'building', name: 'Factory building', branch: 'factory', at: [0, 0], cost: [['ingot_iron', 12], ['sheet_copper', 6]], need: ['anvil'],
    feat: ['build'], recipes: ['gear_iron'], build: ['belt', 'loader', 'chest_sec'],
    text: 'The FACTORY page of the BUILD tab: machines are built from parts like stations, a project in the hand. Starts with gears, conveyors, loaders and the sectioned chest; the top view of the factory comes with it.' },
  { id: 'power', name: 'Steam power', branch: 'factory', at: [1, 0], cost: [['sheet_copper', 12], ['ingot_iron', 8], ['coal', 12]], need: ['building'], build: ['boiler', 'pylon'],
    text: 'A boiler burns fuel and powers the machines around it; pylons carry its power further.' },
  { id: 'drilling', name: 'Drilling', branch: 'factory', at: [2, 0], cost: [['gear_iron', 10], ['ingot_iron', 8]], need: ['power'], recipes: ['bit_iron'], build: ['drill'],
    text: 'A drill takes a hundred ore from every ore block under it, also while you are away. It wears drill bits.' },
  { id: 'deepdrill', name: 'Deep drilling', branch: 'factory', at: [3, 0], cost: [['ingot_steel', 12], ['gear_iron', 12]], need: ['drilling', 'alloys'], recipes: ['bit_steel'], build: ['deepdrill'],
    text: 'A drill that reaches the rich lodes deep under the surface, and steel bits that last.' },
  { id: 'logistics', name: 'Logistics', branch: 'factory', at: [1, 1], cost: [['gear_iron', 8], ['ingot_iron', 6]], need: ['building'], build: ['splitter', 'lift'],
    text: 'A splitter deals a line three ways; a vertical conveyor carries it up and down.' },
  { id: 'autofurnace', name: 'Auto furnace', branch: 'factory', at: [2, 1], cost: [['stone', 24], ['ingot_iron', 8], ['coal', 12]], need: ['power'], build: ['smelter'],
    text: 'A furnace that smelts whatever a belt or a chest brings it; the boiler is its fire.' },
  { id: 'constructor', name: 'Constructor', branch: 'factory', at: [3, 1], cost: [['gear_iron', 12], ['sheet_copper', 8]], need: ['autofurnace'], build: ['maker'],
    text: 'One machine for everything you can make by hand and at the benches: sheets, powder, rounds, parts, tools.' },
  { id: 'recycling', name: 'Recycling', branch: 'factory', at: [4, 1], cost: [['scrap', 12], ['gear_iron', 6]], need: ['constructor'], build: ['recycler'],
    text: 'Melts the common output of a line back into metal and lets the better grades pass.' },
  { id: 'concrete', name: 'Reinforced concrete', branch: 'factory', at: [2, 2], cost: [['stone', 16], ['sand', 8], ['ingot_iron', 4]], need: ['building'], recipes: ['concrete'],
    text: 'Stone, sand and clay poured over iron bars. No blast takes it — a floor and walls for the factory where machines come with cannons. Only a pickaxe cuts it.' },
  { id: 'layouts', name: 'Layouts', branch: 'factory', at: [1, 2], cost: [['planks', 20], ['glass', 6], ['gear_iron', 8]], need: ['building', 'bricks'], feat: ['layouts'],
    text: 'The LAYOUTS tab: frame a piece of the factory and save it, or draw one on a squared sheet — and build the whole piece in one press.' },
  { id: 'beacon', name: 'Respawn beacon', branch: 'factory', at: [0, 2], cost: [['lens', 1], ['ingot_steel', 4]], need: ['alloys'], see: { item: ['powercell', 'lens'] }, build: ['beacon'],
    text: 'Built of trophies shot off machines: after a death you wake up next to the last beacon you placed.' },
  { id: 'turret', name: 'Turret', branch: 'factory', at: [4, 0], cost: [['lens', 2], ['ingot_steel', 10], ['plastic', 4]], need: ['constructor', 'distill'], see: { belt: 2 }, build: ['turret'],
    text: 'Shoots machines that come near, with the rounds you feed it. Needs no power.' },
  { id: 'generator', name: 'Generator', branch: 'factory', at: [3, 2], cost: [['ingot_steel', 10], ['plastic', 6], ['fuel', 4]], need: ['power', 'distill'], see: { belt: 2 }, build: ['generator'],
    text: 'Burns fuel canisters and powers four times what a boiler does.' },

  // ---- топи: вся ветка появляется с первым заходом в пояс 2
  { id: 'filter', name: 'Air filters', branch: 'marsh', at: [0, 0], cost: [['ore_tin', 10], ['coal', 12], ['cloth', 4]], need: ['anvil', 'cloth'], see: { belt: 2 },
    recipes: ['ingot_tin', 'sheet_tin', 'filter_case', 'carbon', 'filter'],
    text: 'Tin smelted and pressed into a casing, activated carbon and cloth inside: six minutes of clean air in the marshes. Tin ore lies on the Rust flats.' },
  { id: 'dome', name: 'Air dome', branch: 'marsh', at: [1, 0], cost: [['glass', 16], ['ingot_steel', 8], ['filter', 4]], need: ['filter', 'building', 'alloys'], see: { belt: 2 }, build: ['dome'],
    text: 'A machine that keeps a bubble of clean dry air around itself: inside it the marshes do nothing to you — no filter is spent, nothing rusts, the water does not burn.' },
  { id: 'distill', name: 'Shale distilling', branch: 'marsh', at: [0, 1], cost: [['shale', 12]], need: ['alloys'], see: { belt: 2 }, recipes: ['fuel', 'lubricant', 'plastic'],
    text: 'Oil shale of the marshes distilled in an alloy kiln into fuel, lubricant and plastic. An auto furnace does it by itself: fed shale, it makes the three in turn — or only the one picked in its menu.' },
  { id: 'grease', name: 'Protective grease', branch: 'marsh', at: [1, 1], cost: [['lubricant', 4], ['biomass', 8]], need: ['distill'], see: { belt: 2 }, recipes: ['coating'],
    text: 'Lubricant thickened with biomass: ten minutes in which tools, guns and armor do not rust.' },
  { id: 'nvg', name: 'Night vision', branch: 'marsh', at: [2, 1], cost: [['plastic', 4], ['biomass', 8], ['lens', 1]], need: ['distill', 'arclamp'], see: { belt: 2 }, recipes: ['nvg'],
    text: 'Goggles worn in place of a headlamp: a lens, a power cell and the glowing bloom of the marshes pressed between plastic. No beam — everything around shows in the dark, in green.' },

  // ---- луки: тихое оружие. Стрела, как и патрон, берёт броню своим классом — новый пояс открывает новая стрела
  { id: 'bow', name: 'Bow and arrows', branch: 'archery', at: [0, 0], cost: [['stick', 8], ['string', 4]], need: ['workbench'], recipes: ['bow_wood', 'arrow_wood', 'arrow_stone'],
    text: 'A wooden bow, and arrows — sharpened sticks or stone-tipped. A bow is silent: neither the machines nor the belt hear it, and a machine that has not noticed you takes half as much again.' },
  { id: 'ironbow', name: 'Iron bow', branch: 'archery', at: [1, 0], cost: [['ingot_iron', 6], ['string', 4]], need: ['bow', 'irontools'], recipes: ['bow_iron', 'arrow_iron'],
    text: 'Iron limbs throw an arrow harder and faster; iron broadheads cut deeper.' },
  { id: 'steelbow', name: 'Steel bow', branch: 'archery', at: [2, 0], cost: [['ingot_steel', 8], ['string', 4]], need: ['ironbow', 'steeltools'], recipes: ['bow_steel', 'arrow_steel'],
    text: 'A steel recurve bow and bodkin arrows that pierce armor of class 1 — the Rust flats, without a sound.' },
  { id: 'compound', name: 'Compound bow', branch: 'archery', at: [3, 0], cost: [['ingot_steel', 10], ['plastic', 6]], need: ['steelbow', 'distill'], see: { belt: 2 }, recipes: ['bow_compound'],
    text: 'Cams and plastic limbs: the hardest-hitting bow there is, and the quickest to draw.' },
  { id: 'blastarrow', name: 'Blast arrows', branch: 'archery', at: [1, 1], cost: [['powder', 20], ['arrow_iron', 8]], need: ['ironbow', 'leadpowder'], recipes: ['arrow_blast'],
    text: 'An arrow with a charge of powder: it goes off where it lands. Loud — the one arrow the belt hears.' },
  { id: 'aparrow', name: 'Steel-core arrows', branch: 'archery', at: [2, 1], cost: [['core_steel', 12]], need: ['steelbow', 'ap'], see: { belt: 2 }, recipes: ['arrow_ap'],
    text: 'Arrows with a hardened steel core pierce armor of class 2 — what the machines of the marshes wear.' },
  { id: 'tarrow', name: 'Tungsten-core arrows', branch: 'archery', at: [3, 1], cost: [['core_tungsten', 12]], need: ['aparrow', 'p3'], see: { belt: 3 }, recipes: ['arrow_t'],
    text: 'Arrows with a tungsten core pierce armor of class 3 — the Frozen plateau, without a sound.' },

  // ---- плато: вся ветка появляется с первым заходом в пояс 3
  { id: 'heat', name: 'Heat packs', branch: 'plateau', at: [0, 0], cost: [['sheet_tin', 6], ['fuel', 4], ['cloth', 4]], need: ['filter', 'distill'], see: { belt: 3 }, recipes: ['heater'],
    text: 'A tin can of fuel wrapped in cloth: five minutes of warmth on the Frozen plateau. Everything it is made of comes from the marshes.' },
  { id: 'wgrease', name: 'Winter grease', branch: 'plateau', at: [1, 0], cost: [['lithium', 8], ['lubricant', 4]], need: ['heat'], see: { belt: 3 }, recipes: ['wgrease'],
    text: 'Lubricant thickened with lithium salt does not stiffen in the cold: ten minutes in which guns feed and fire as they should.' },
  { id: 'aluminum', name: 'Aluminum', branch: 'plateau', at: [0, 1], cost: [['ore_bauxite', 12], ['coal', 6]], need: ['alloys'], see: { belt: 3 }, recipes: ['ingot_aluminum'],
    text: 'Bauxite of the plateau reduced in an alloy kiln: a light metal for the frame of a rifle.' },
  { id: 'quartz', name: 'Quartz optics', branch: 'plateau', at: [1, 1], cost: [['quartz', 12]], need: ['alloys'], see: { belt: 3 }, recipes: ['lens'],
    text: 'Quartz melted and ground into lenses: turrets, arc headlamps and beacons no longer wait for a trophy.' },
  { id: 'smokeless', name: 'Smokeless powder', branch: 'plateau', at: [0, 2], cost: [['biomass', 12], ['niter', 8], ['sulfur', 4]], need: ['alloys', 'leadpowder'], see: { belt: 3 },
    recipes: ['cellulose', 'acid_nitric', 'smokeless'],
    text: 'Cellulose from biomass, nitric acid from saltpeter and sulfur: a powder that burns clean and leaves a third of the fouling.' },
  { id: 'tungsten', name: 'Tungsten sintering', branch: 'plateau', at: [1, 2], cost: [['ore_tungsten', 12], ['coal', 12]], need: ['alloys'], see: { belt: 3 }, recipes: ['powder_tungsten', 'blank_tungsten'],
    text: 'Tungsten ore reduced to powder with coal and sintered into blanks. The ore is sealed until the Director of the plateau is destroyed.' },
];

export const RNODE = Object.fromEntries(RESEARCH.map((n) => [n.id, n]));
for (const n of RESEARCH) { n.recipes ||= []; n.build ||= []; n.feat ||= []; }

// Какой узел открывает рецепт (по тому, что он даёт), машину вкладки BUILD и раздел меню.
const BY_OUT = {}, BY_BUILD = {}, BY_FEAT = {};
for (const n of RESEARCH) {
  for (const id of n.recipes) BY_OUT[id] = n;
  for (const k of n.build) BY_BUILD[k] = n;
  for (const f of n.feat) BY_FEAT[f] = n;
}
// Узел рецепта r или null: рецепт известен сразу (basic) либо открывается чертежом (plan).
export const nodeOfRecipe = (r) => (r.basic || r.plan ? null : BY_OUT[r.out] || null);
export const nodeOfBuild = (kind) => BY_BUILD[kind] || null;
export const nodeOfFeat = (feat) => BY_FEAT[feat] || null;
// Узел, после которого игрок умеет делать предмет id (не по чертежу), или null — умеет сразу либо не делает вовсе.
export const nodeOfItem = (id) => (BUILD[id] ? BY_BUILD[id] || null : RECIPES.some((r) => r.out === id && r.basic) ? null : BY_OUT[id] || null);

// Виден ли узел игроку p ({ belts, known, research }): открытый виден всегда.
export function nodeSeen(n, p) {
  if (p.research.has(n.id) || !n.see) return true;
  if (n.see.belt !== undefined && p.belts < n.see.belt) return false;
  if (n.see.item && !n.see.item.some((id) => p.known.has(id))) return false;
  return true;
}

// Что узел открывает, предметами (для плиток): то, что делают по его рецептам, и машины.
export const nodeGives = (n) => [...n.recipes, ...n.build];

// Узлы, которые игрок со старым сохранением (до исследований) уже прошёл делом: рецепт тогда был виден, как
// только игрок подержал его главный материал, а машины строились сразу, были бы детали. Открытым считается
// узел, если игрок держал хоть что-то из того, что узел открывает, или видел по старому правилу все его
// рецепты; узел машины — если она у него стоит (built — виды машин) или он держал все её детали; разделы меню
// — если ими уже пользовались (layouts — есть ли макеты). Вместе с узлом — все, от которых он зависит.
// Один подержанный материал целый узел не открывает: иначе уголь в сумке открывал бы фильтры.
export function researchFromOld(known, built = new Set(), layouts = false) {
  const got = new Set();
  const add = (n) => { if (got.has(n.id)) return; got.add(n.id); for (const id of n.need) add(RNODE[id]); };
  const knew = (id) => RECIPES.some((r) => r.out === id && !r.basic && !r.plan && (known.has(id) || known.has(r.ins[0][0])));
  for (const n of RESEARCH) {
    if (n.recipes.some((id) => known.has(id) && knew(id)) || (n.recipes.length && n.recipes.every(knew)) || n.build.some((k) => built.has(k) || known.has(k) || BUILD[k].every(([id]) => known.has(id)))) add(n);
    if (n.feat.includes('build') && built.size) add(n);
    if (n.feat.includes('layouts') && (layouts || built.size)) add(n);
  }
  return got;
}

// Проверка дерева: всё, что делают и строят, открывается узлом, чертежом или сразу; узлы ссылаются на то, что есть.
export function researchProblems() {
  const out = [], ids = new Set();
  for (const n of RESEARCH) {
    if (ids.has(n.id)) out.push(`duplicate node ${n.id}`);
    ids.add(n.id);
    if (!R_BRANCHES.some((b) => b.id === n.branch)) out.push(`${n.id}: unknown branch ${n.branch}`);
    for (const [id, c] of n.cost) if (!ITEMS[id] || !(c > 0)) out.push(`${n.id}: bad cost ${id}`);
    for (const id of n.need) if (!RNODE[id]) out.push(`${n.id}: needs unknown ${id}`);
    for (const id of n.recipes) if (!RECIPES.some((r) => r.out === id && !r.plan)) out.push(`${n.id}: no recipe gives ${id}`);
    for (const k of n.build) if (!BUILD[k]) out.push(`${n.id}: no machine ${k}`);
    for (const f of n.feat) if (!FEATS[f]) out.push(`${n.id}: unknown feature ${f}`);
    if (RESEARCH.some((o) => o !== n && o.branch === n.branch && o.at[0] === n.at[0] && o.at[1] === n.at[1])) out.push(`${n.id}: its place in the tree is taken`);
    // зависимости не ходят по кругу
    const seen = new Set(), walk = (m) => { if (seen.has(m.id)) return false; seen.add(m.id); return m.need.some((id) => id === n.id || (RNODE[id] && walk(RNODE[id]))); };
    if (walk(n)) out.push(`${n.id}: depends on itself`);
  }
  for (const r of RECIPES) if (!r.basic && !r.plan && !BY_OUT[r.out]) out.push(`recipe for ${r.out}: no research opens it`);
  for (const k of Object.keys(BUILD)) if (!BY_BUILD[k] && !BUILD_PLAN[k]) out.push(`machine ${k}: no research opens it`);
  for (const f of Object.keys(FEATS)) if (!BY_FEAT[f]) out.push(`feature ${f}: no research opens it`);
  // цена узла должна быть достижима до него: всё, что в ней, — сырьё либо открыто узлами, от которых он зависит
  for (const n of RESEARCH) {
    const before = new Set(), walk = (m) => { for (const id of m.need) if (!before.has(id)) { before.add(id); walk(RNODE[id]); } };
    walk(n);
    for (const [id] of n.cost) {
      const rs = RECIPES.filter((r) => r.out === id && !r.plan);
      if (!rs.length || rs.some((r) => r.basic) || ITEMS[id].trophy) continue;      // трофей достаётся и без рецепта
      if (!BY_OUT[id] || !before.has(BY_OUT[id].id)) out.push(`${n.id}: its cost ${id} is not made before it (${BY_OUT[id]?.id})`);
    }
  }
  return out;
}

// Проходимо ли дерево по порядку: тот же обход, что progression() в items.js, но рецепт и машина доступны только
// после своего узла, а узел — когда открыты те, от которых он зависит, и всё из его цены уже можно достать.
export function researchOrder() {
  const done = new Set(), order = [];
  const res = progression({
    tick(have) {
      let ch = false;
      for (const n of RESEARCH) if (!done.has(n.id) && n.need.every((id) => done.has(id)) && n.cost.every(([id]) => have.has(id))) { done.add(n.id); order.push(n.id); ch = true; }
      return ch;
    },
    recipe: (r) => { const n = nodeOfRecipe(r); return !n || done.has(n.id); },
    build: (k) => !BY_BUILD[k] || done.has(BY_BUILD[k].id),
  });
  return { problems: [...res.problems, ...RESEARCH.filter((n) => !done.has(n.id)).map((n) => `research ${n.id}: can never be paid for`)], order };
}
