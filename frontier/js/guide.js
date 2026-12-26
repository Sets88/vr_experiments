import { ORES, TIERS, BELTS, BELT_R, RELAY, BOSS, LODE, MOTHER, BUNKER, TREE, MINE, ENV, WORKS, EVENTS, TOWER, CS, veinsOf } from './blocks.js';
import { ITEMS, RECIPES, STATIONS, AMMO, ARROWS, BUILD, PLANS, GUNS, STACK, CHEST_CELLS, stackOf } from './items.js';
import { GRADES, MERGE_N, REPAIRS, REPAIR_FX, REPAIR_FLOOR, RECYCLE, FORGE, ATTACH, ATT_DROP } from './quality.js';
import { ALARM, LEVEL_MAX, PERK_MAX, MASTER_COST } from './perks.js';
import { FCFG } from './factory.js';
import { MOBS, HEAVY, CLOUD, CFG_SPAWN, levelIn } from './mobs.js';

// Справочник игрока: что искать дальше. Страницы открываются по мере игры — по тому, что игрок уже держал
// в руках (player.known): вначале видны только первые, остальные появляются, когда до них дошло дело.
// Числа в тексте не написаны руками, а берутся из таблиц руд, рецептов и качества: поменяются они — поменяется и текст.
//
// Строка страницы: { text } — абзац; { ore } — руда: где лежит и какой киркой берётся;
// { make } — предмет: из чего и на каком станке делается; { note } — пояснение мелким шрифтом.

const ORE = Object.fromEntries(ORES.map((o) => [o.id, o]));

// «a stone pickaxe», но «an iron pickaxe».
export const an = (word) => (/^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`);

// Что игрок получает из руды (то, что попадает в сумку): уголь, сера и селитра падают как есть.
export const oreItem = (id) => (ITEMS[id] ? id : 'ore_' + id);

// Где искать руду: высоты, самая богатая (жилы кладутся гуще к середине диапазона) и с какого пояса она есть.
export function oreInfo(id) {
  const o = ORE[id];
  let belt = 0;
  while (belt < BELTS.length - 1 && !veinsOf(o, belt)) belt++;
  const rich = Array.isArray(o.veins) && veinsOf(o, belt + 1) > veinsOf(o, belt) * 2;
  return {
    item: oreItem(id), name: ITEMS[id] ? o.name : `${o.name} ore`,
    from: o.y[0], to: o.y[1], best: Math.round((o.y[0] + o.y[1]) / 2),
    belt, where: belt ? (rich ? `scarce on the ${BELTS[belt]}, rich from the ${BELTS[belt + 1]} on` : `only from the ${BELTS[belt]} on`) : rich ? `scarce here, rich from the ${BELTS[belt + 1]} on` : '',
    need: o.need, pick: 'pick_' + TIERS[o.need].id, pickName: `${TIERS[o.need].name.toLowerCase()} pickaxe`,
  };
}

// Из чего делается предмет: первый рецепт. { n, ins: [[имя, сколько]], at — название станка или null }.
export function makeInfo(id) {
  if (BUILD[id]) return { item: id, name: ITEMS[id].name, n: 1, ins: BUILD[id].map(([i, n]) => [ITEMS[i].name, n]), at: null, build: true };
  const r = RECIPES.find((q) => q.out === id);
  return { item: id, name: ITEMS[id].name, n: r.n, ins: r.ins.map(([i, n]) => [ITEMS[i].name, n]), at: r.at ? STATIONS[r.at].name : null };
}

// Обвес оружия: только с тяжёлых машин и директора (quality.js, ATT_DROP).
const ATT_SRC = `cannot be made: a destroyed heavy machine leaves a gun add-on very rarely — ${Math.round(ATT_DROP.heavy[1] * 100)}–${Math.round(ATT_DROP.heavy[3] * 100)} times in a hundred; a Director always leaves one`;
// Откуда берётся то, что не делается, а добывается.
export const SOURCES = {
  log: 'hit tree trunks; plant saplings to grow new trees; a greenhouse grows it too', sapling: 'drops from leaves now and then', fiber: 'drops from grass; also made of a log', stone: 'lies under the soil — any pickaxe digs it',
  sand: 'deserts and shores', gravel: 'river beds and shores', clay: 'river beds, under the water: grey-blue patches among the gravel (swamps have mud instead). Any tool digs it', snow: 'tundra and mountain tops', dirt: 'dig the ground',
  scrap: 'drops from every machine you destroy', glowcap: 'grows in caves', deepstone: 'the rock below 36 m', abyssrock: 'the rock below 14 m', sandstone: 'under desert sand',
  lens: 'may drop when you shoot the optics off a machine', powercell: 'may drop when you blow the power cell of a machine',
  gun_blank: 'may drop when you shoot a gun off a machine', core_director: 'drops from the Director of a belt',
  biomass: `pick the glowing bog blooms of the ${BELTS[2]}`,
  actuator: `cannot be made: now and then it is left by a destroyed ${MOBS.scav.name.toLowerCase()}, ${MOBS.picker.name.toLowerCase()} or ${MOBS.crawler.name.toLowerCase()} — the machines of the ${BELTS[0]} and of caves`,
  trigger_unit: `cannot be made: now and then it is left by a destroyed ${MOBS.sentry.name.toLowerCase()}, ${MOBS.hound.name.toLowerCase()}, ${MOBS.android.name.toLowerCase()} or ${MOBS.warden.name.toLowerCase()} — machines that live from the ${BELTS[1]} on; heavy machines and a Director always carry some`,
  recoil_damper: `cannot be made: now and then it is left by a destroyed ${MOBS.spitter.name.toLowerCase()} — a machine of the ${BELTS[2]}; a ${MOBS.fumigator.name} always carries two`,
  guide_servo: `cannot be made: now and then it is left by a destroyed ${MOBS.sniper.name.toLowerCase()} or ${MOBS.strider.name.toLowerCase()} — machines of the ${BELTS[3]}; its heavy machines carry them too`,
  ...Object.fromEntries(Object.keys(ATTACH).map((id) => [id, ATT_SRC])),
  medkit: 'cannot be made: found in crashed craft, cargo crates and the caches of rogue machines — the rare events',
};

// Одной строкой — где взять предмет: для подсказки в рецепте, когда его не хватает.
export function sourceOf(id) {
  const ore = id.startsWith('ore_') ? id.slice(4) : id;
  if (ORE[ore]) { const o = oreInfo(ore); return `ore at ${o.from}–${o.to} m${o.belt ? `, ${o.where}` : ''}; needs ${an(o.pickName)}`; }
  if (SOURCES[id]) return SOURCES[id];
  // станки, сундуки и машины не делают, а строят
  if (BUILD[id]) return `built in the BUILD tab of the menu from ${BUILD[id].map(([i, n]) => `${n} ${ITEMS[i].name.toLowerCase()}`).join(' + ')}`;
  const r = RECIPES.find((q) => q.out === id);
  if (!r) return '';
  // если главное сырьё само не делается, а добывается — сразу и про него
  const raw = r.ins[0][0], more = SOURCES[raw] ? `; ${ITEMS[raw].name.toLowerCase()}: ${SOURCES[raw]}` : '';
  return `${r.ins.map(([i, n]) => `${n} ${ITEMS[i].name.toLowerCase()}`).join(' + ')} ${r.at ? `at the ${STATIONS[r.at].name.toLowerCase()}` : 'by hand'}${more}`;
}

const has = (...ids) => (known) => ids.some((id) => known.has(id));
// С какой вероятностью машина mob роняет предмет id, в процентах.
const drop = (mob, id) => Math.round((MOBS[mob].drops.find((d) => d[0] === id)?.[2] || 0) * 100);
const odds = GRADES.map((g) => `${g.name} ${g.chance}%`).join(', ');

export const GUIDE = [
  {
    id: 'start', title: 'First steps', when: () => true,
    lines: [
      { text: 'Hit tree trunks to get logs. Recipes are not known from the start: they are opened on the Research tab of the menu and paid for with what you gather. Five logs open planks, planks open the workbench, sticks and planks open the first tools. What you carry is then made in the Craft tab; what stands in the world and works — the workbench, later the furnace, the anvil, chests — is built in the Build tab.' },
      { note: 'Research is a tree: a card waits for the ones before it, and its price is spent from the bag. A green dot on the tab — something can be paid for right now. One research may open several recipes at once, a machine, or a whole tab of this menu: BUILD and LAYOUTS come from it. Some research shows itself only when you meet what it is about — a belt further out, a trophy shot off a machine.' },
      { note: `Trees do not grow back by themselves. Leaves drop a sapling now and then: plant it on dirt or grass under the open sky, and in ${Math.round(TREE.grow[0] / 60)}–${Math.round(TREE.grow[1] / 60)} minutes it is a tree — also while you are far from it.` },
      { make: 'workbench' },
      { text: 'A workbench is not crafted: open the Build tab, pick it and put it down — it is built on the spot from four planks in the bag. Stay next to it: the first tools are made there. A wooden pickaxe digs stone, and stone makes the next pickaxe.' },
      { note: 'In the headset the blow counts: a full swing of the arm takes several times more off a block than a flick of the wrist — you hear it, feel it in the hand and see it in the chips.' },
      { make: 'pick_wood' },
      { make: 'pick_stone' },
      { make: 'torch' },
      { make: 'bandage' },
      { note: 'The quick menu: two wheels of places for the things you reach for most — tools, a gun, blocks, grenades, machine projects from the Build tab. Fill them in the menu, QUICK tab. In the headset hold B on the main hand (on a screen: G) and a wheel opens in front of the hand: tilt the controller towards a place and let go — it is in your hand. A short press of B takes the last pick again, and one more puts it away. The far right place of the first wheel is an arrow: keep the mark on it for a second and the second wheel opens, with an arrow back on its far left. The wheel you turned to stays the one that opens until you turn back.' },
      { note: 'The RECIPES tab of the menu has a page for everything you can make and everything it is made of: what it is for, where it comes from and what it goes into. Lines marked with a blue i here open those pages; so does every component in the Craft tab.' },
      { note: 'A map is on your off hand: in the headset raise that hand and look at it, on a screen it sits in the corner. Up on the map is where you look. The white house is the landing site — your home, where you wake up after dying — and the number under the map is the distance to it. Yellow dots are your machines. The dashed line is the border of the next belt — on the ground it is a row of thin posts of light — and the second number is the distance to it.' },
      { note: `The landing site itself is quiet. Further out the machines find you — drones and crawlers at first. A stone tool is enough to break those; anything armored is not for it. Tools wear out: watch the bar under the icon.` },
    ],
  },
  {
    id: 'coal', title: 'Coal, copper and iron', when: () => true,
    lines: [
      { text: 'Ore shows as coloured specks in stone, and every ore has its own pattern — the pictures below show them. Look at cliffs, hillsides and cave walls, or dig a stairway down. Height is the number on your panel; the sea is at 64 m.' },
      { ore: 'coal' },
      { ore: 'copper' },
      { ore: 'iron' },
      { make: 'furnace' },
      { make: 'ingot_copper' },
      { note: 'Smelting takes time and goes on while you are away; what is ready comes to the bag when you walk up. On the page of anything that is smelted the QUEUE button shows what the furnaces next to you are doing: every line can be taken off — its materials return to the bag, the fuel stays in the furnace — and CLEAR ALL empties them. Two furnaces side by side share the work: a new batch goes to the one that will be free first, so two smelt twice as fast as one.' },
      { make: 'anvil' },
      { make: 'pick_copper' },
      { note: 'A copper pickaxe is the first that takes iron. Iron is scarce in the Basin — but two pieces of scrap from wrecked machines smelt into an ingot too.' },
    ],
  },
  {
    id: 'gun', title: 'The first pistol', when: has('anvil'),
    lines: [
      { text: 'Guns are made at the gun bench, part by part. The frame is the gun itself: once it is made, the pistol is in your bag — one thing, not four. The barrel, slide, spring and magazine you make next go straight into it, and it fires when all four parts are in. Pick the gun in the Bag tab to see what is inside: any part can be taken out or swapped for a spare from the bag.' },
      { text: 'To take the gun in hand, choose its slot on the belt: the number keys or the wheel on a screen, the A button of the main hand in the headset — or put the gun on the quick menu. If the belt was full when the frame was made, pick the gun in the Bag tab and press ADD TO BELT. Until the frame, barrel, slide and spring are all in, the hand stays empty and the slot is marked PARTS?. A magazine is not needed to hold the gun, only to fire it.' },
      { make: 'gunbench' },
      { note: `Two parts of every gun — the frame and the slide — need a piece no bench can make: it is taken off a destroyed machine, and not often. For the pistol it is a ${ITEMS.actuator.name.toLowerCase()}: a ${MOBS.crawler.name.toLowerCase()} leaves one ${drop('crawler', 'actuator')} times in a hundred, a ${MOBS.scav.name.toLowerCase()} ${drop('scav', 'actuator')}. Hunt them with a knife or a bow, on the surface and in caves, until you have two. Every better gun asks for a piece of machines that live further out — and it has to be taken out there: a machine destroyed nearer to the landing than its piece belongs leaves the piece of the belt where it fell.` },
      { make: 'frame_pistol' },
      { make: 'barrel_pistol' },
      { make: 'slide_pistol' },
      { make: 'spring_pistol' },
      { make: 'mag_pistol' },
      { text: 'In the headset a gun is aimed along its own sights: bring it up to your eye and set the post at the muzzle into the notch at the back. A plain gun shows no dot on the target.' },
      { note: `Every gun has one add-on slot (BENCH tab → pick the gun → the Add-on row): ${Object.values(ATTACH).map((a) => `${a.name.toLowerCase()} — ${a.desc}`).join('; ')}. One add-on at a time, so it is a choice. An add-on wears — with every shot, a bayonet with every thrust — and cannot be repaired: worn out, it does nothing. No bench makes them — see Heavy machines.` },
      { note: 'Every part wears with every shot and each answers for its own: a worn barrel scatters, a worn spring jams, a worn slide misfires. A broken part stops the gun until it is repaired or swapped.' },
    ],
  },
  {
    id: 'bow', title: 'The bow', when: has('workbench'),
    lines: [
      { text: 'A bow is the quiet weapon. A gunshot is heard by every machine around and raises the alarm of the belt; an arrow is heard by nobody. A machine that has not noticed you takes one and a half times the damage — so a bow opens the fight, and often ends it.' },
      { text: 'In the headset the bow is in your main hand. Every arrow comes from behind your back: reach over your shoulder with the other hand and squeeze, bring the arrow to the string — it snaps on — pull back and let go. The arrow flies along the line of your two hands; the further you pull, the harder and flatter it goes. Let go without pulling and the arrow stays on the string. Which hand holds the bow is yours to choose: pick the bow in the Bag tab and press BOW HAND — the choice is remembered. On a screen: hold the button to draw, release to shoot; the right button cancels.' },
      { text: 'An arrow is a real thing in flight: it drops with distance, sticks where it lands and can be picked up by walking past. One that hits a machine is gone. Y on the other hand (Q on a screen) picks the kind of arrow; blast arrows are never taken by themselves.' },
      { make: 'bow_wood' },
      { make: 'arrow_wood' },
      { make: 'arrow_stone' },
      { note: 'Arrows pierce armor by their class, like rounds: iron bows and arrows after iron tools, steel bodkins (class 1) after steel, steel-core arrows (class 2) with armor-piercing rounds. The ARCHERY branch of the Research tab has them all.' },
    ],
  },
  {
    id: 'lamp', title: 'The headlamp', when: has('ingot_iron', 'glass'),
    lines: [
      { text: 'A torch takes a hand. A headlamp takes none: it has a place of its own in the Bag tab, next to the helmet, and throws a beam wherever you look.' },
      { text: 'To switch it in the headset, raise a hand to your forehead — the controller ticks — and press the trigger. On a screen it is the L key; the Bag tab has a switch too. The hand that holds a gun or a bow does not count: use the other one.' },
      { make: 'headlamp' },
      { note: 'A better grade reaches further. The arc headlamp, built around a power cell and a lens off the machines, reaches almost twice as far.' },
      { note: `The last step is not a lamp at all: night-vision goggles, researched in the ${BELTS[2]} (Night vision) and made of their plastic and biomass around lenses and a power cell. They go into the headlamp place and switch the same way; instead of a beam, everything within ${ITEMS.nvg.nv} blocks shows in the dark, in green.` },
    ],
  },
  {
    id: 'ammo', title: 'Ammunition', when: has('anvil'),
    lines: [
      { text: 'A round is a case, a bullet, powder and a primer. Powder is saltpeter, sulfur and charcoal; all of it lies in the Basin.' },
      { ore: 'niter' },
      { ore: 'sulfur' },
      { ore: 'lead' },
      { make: 'charcoal' },
      { make: 'powder' },
      { make: 'primer' },
      { make: 'case_copper' },
      { make: 'bullet_lead' },
      { make: 'round_lead' },
      { note: 'Load magazines in the Bag tab. In the headset: squeeze the grip of the gun hand to drop the empty magazine (a magazine with rounds in it stays — hold the gun as tight as you like; the other hand pulls a loaded one out), take a loaded one from over your shoulder, push it in and rack the slide. On a screen all of that is the R key.' },
      { note: 'Your main weapon hangs on your back — a place of its own in the Bag tab, next to the armor, so it needs no belt slot. The first gun you get goes there by itself; any gun or melee weapon can: pick it in the bag, ON THE BACK. In the headset reach over your shoulder with either hand and squeeze: the weapon is in your main hand. With it in hand the same reach of the free hand brings a loaded magazine, and the main hand\'s grip over the shoulder puts the weapon back. On a screen: the X key.' },
    ],
  },
  {
    id: 'grades', title: 'Grades, wear and repair', when: has('pick_stone', 'anvil'),
    lines: [
      { text: `Everything you make to hold, wear or place comes out in one of five grades: ${odds}. A better grade works better and lasts longer; Epic gets one random property, Legendary two — marked ✦ on the tile and spelled out in the Bag tab.` },
      { note: 'There are dozens of such properties, each kind of thing has its own: a magazine may hold twice as many rounds, hit twice as hard, heal you when it runs dry or throw a shock wave; a pickaxe may smelt the ore as it digs or take two blocks at once; armor may turn a blow aside or save you from a killing one; a station may give a double batch. Two things of the same grade are rarely the same.' },
      { text: 'A better station gives better odds: its own grade adds a chance for each thing made on it to step up one grade. A station gets its grade when it is built; take it apart and the grade waits for the next station of that kind you build.' },
      { note: 'Repair, refining and recycling live in the Bench tab of the menu; it appears once the Anvil is researched.' },
      { text: `Refining, in the Bench tab: ${MERGE_N} identical things of one grade become one of the next — up to Excellent. Epic and Legendary come only by luck.` },
      { text: `Repair at an anvil or a gun bench costs one piece of the main material and takes an equal slice off the top condition every time, down to ${Math.round(REPAIR_FLOOR * 100)}% of what the thing had when new. A Common thing stands ${REPAIRS} repairs; a better grade stands more (${GRADES.slice(1).map((g) => `${g.name} ${Math.round(REPAIRS * g.dur)}`).join(', ')}), and each of the properties Sturdy and Self-mending adds ${REPAIR_FX}. After its last repair a thing cannot be repaired again and falls apart when it wears out: nothing lasts forever. Recycling returns about ${Math.round(RECYCLE * 100)}% of the main material.` },
      { text: `Forging by hand: a tool, a blade or a piece of armor made at the anvil can be hammered out yourself — FORGE BY HAND under the recipe. ${FORGE.hits} strikes, each when the running mark crosses the middle of the bar; clean strikes add up to +${Math.round(FORGE.max * 100)}% to the chance of a better grade, careless ones add nothing and cost nothing.` },
      { note: 'Guns foul with every shot: a dirty gun scatters and jams. Clean it with cloth at the gun bench. Dying costs a quarter of the condition of what you wore and carried on the belt.' },
    ],
  },
  {
    id: 'armor', title: 'Armor classes', when: has('pistol', 'round_lead', 'gunbench'),
    lines: [
      { text: `Machines carry armor of a class, and every round pierces up to a class. Each class a round lacks cuts its damage to a fifth. Lead rounds pierce class ${AMMO.round_lead.pen}, jacketed rounds class ${AMMO.round_fmj.pen}.` },
      { note: 'A grey ARMOR number means the armor held and that little reached the hull. Hit a part — a gun, the optics, a leg drive — and a small arc runs over it and the number carries its name: the part itself took that much, even through armor, and enough hits shoot it off. The denser the arc, the closer the part is to breaking.' },
      { text: 'Bigger machines are built of parts you can shoot off. A gun that is shot off stops firing — a machine left without guns has to come at you. The head holds the optics: its armor is a class thinner, and a machine without it sees only up close and shoots wide.' },
      { text: 'The power cell — yellow, with a blue glowing band, on the back or the shoulder — is the vulnerable spot: no armor covers it, a hit there arcs and shorts the machine for a moment, and a blown cell freezes it for seconds and takes a third of its health. Wardens also have a leg drive at the waist: wreck it and they can barely walk.' },
      { text: 'A knife or a machete reaches the same parts: a blade that lands on the optics or the cell hits it the way a round would — past the thicker armor of the body, and without a sound.' },
      { note: 'Small machines — drones and crawlers — have no parts to shoot off: their weak point is the optics on top. The aiming dot turns blue on a power cell and yellow on other parts.' },
      { text: `The ${BELTS[0]} holds unarmored drones and crawlers. In the ${BELTS[1]} sentries and hunters wear class 1: lead barely scratches them. Jacketed rounds need zinc, which stays sealed until the relays of that belt fall — so the first trip is made with lead: aim for the weak parts, and do not stay long.` },
      { make: 'helmet_iron' },
      { make: 'vest_iron' },
      { note: 'Your own armor takes a share of every hit while its plates hold, and wears out doing it.' },
    ],
  },
  {
    id: 'growth', title: 'Levels and skills', when: has('ore_copper', 'ore_iron', 'anvil', 'pistol'),
    lines: [
      { text: `Levels, up to ${LEVEL_MAX}, come from discoveries, not kills: a thing you hold for the first time, a cache or a blueprint terminal in a bunker, a relay brought down, a Director, the first step into a new belt.` },
      { text: `Every level gives a perk point: BAG → SKILLS. The perks lie on five sheets — GUNS, BOW & BLADE, BODY, WORK and FIELD — three branches on each. A branch holds three perks of ${PERK_MAX} ranks, a point a rank, and one mastery: a single rank for ${MASTER_COST} points that gives what plain ranks do not — bullets that go through, a second arrow for free, a killing blow survived, turrets that fire faster.` },
      { text: 'There are far more perks than points: nobody takes them all. Put the points where you spend your time — a gunner, an archer, a miner and a turret builder want different sheets.' },
      { note: 'Points are not taken back: read what the next rank gives before you spend one.' },
    ],
  },
  {
    id: 'alarm', title: 'Alarm, patrols and beacons', when: has('pistol', 'round_lead', 'round_fmj', 'ore_zinc'),
    lines: [
      { text: `Every belt listens. Each shot raises its alarm, and the louder the gun, the more: ${ALARM.names.slice(1).join(', then ')}. On ALERT more machines roam around you and new ones come sooner; from ${ALARM.names[ALARM.squadAt]} squads are sent straight to you. The level shows next to the name of the place.` },
      { text: `The alarm fades by itself all the time, and every machine you destroy takes a good part of it off — about what ${Math.round(ALARM.kill / ALARM.shot)} pistol shots add. Fight off what comes with a few aimed rounds each and the belt stays quiet; pour lead into armor that shrugs it off and the alarm climbs. A blade makes no noise at all.` },
      { text: 'The landing is out of earshot, and underground the shots carry badly. A belt whose Director is down hears less than half of what it used to.' },
      { note: `Every machine works you stop and every Director you bring down thins the belt out: up to ${Math.round(CFG_SPAWN.calm * 100)}% fewer machines roam it and new ones come that much more rarely. Where a belt has both, the works give half of that — each an equal share — and the Director the other half. Once all of it is done the belt is yours: one machine wanders in about once in ${Math.round(CFG_SPAWN.rest.every / 60)} minutes, heavy machines come ${CFG_SPAWN.rest.heavy} times more rarely and patrols stop — time to build and get ready for the next belt. The ${BELTS[0]} has no works of its own: it calms down when the ${BELTS[1]} are cleared. What the alarm adds on top stays as it was, so keep the noise down.` },
      { text: `Radio towers stand in every belt past the ${BELTS[0]} — ${TOWER.per[1]} in the ${BELTS[1]}, more further out: tall dark towers with a red light on top, orange masts on the map. On top of each is a radio station with a blue core. Break it: the alarm of the belt drops at once, and for good the belt hears you worse and sends fewer machines — with every station of a belt down, its alarm builds ${Math.round(TOWER.quiet * 100)}% slower and ${Math.round(TOWER.calm * 100)}% fewer machines roam it, each tower an equal share. This adds to what the works and the Director give.` },
      { text: 'A tower has no ladder and its plating cannot be cut. The way up is its yellow ledges: they run along a wall like a stair, from one balcony to the next, around the tower. In the headset squeeze the grip at a ledge and pull yourself along, hand over hand. On a screen stand before a ledge, jump and hold forward to catch it; left and right move along it, and where it ends you take the next one, a step up or down; forward climbs over where there is room to stand — on a balcony; crouch lets go, back with jump pushes off. Nothing can be built next to a tower while its station works.' },
      { note: 'Ledges are not only on towers: the top edge of any block holds you the same way — a cliff, a wall, the rim of a pit. On a screen, crouch with your back to a drop and you climb down and hang on the edge; forward brings you back up.' },
      { text: `Patrols walk the ${BELTS[1]} in a ring: a sentry with an antenna and a yellow lamp leads two hunters. Seen by any of them, you have a few seconds while the lamp blinks red — then the leader calls for backup and the alarm jumps. Kill the leader or shoot out its optics before that, or stay out of sight.` },
      { text: 'Mining rigs — yellow, low, with a drill in front and a hopper of ore — do not mind you at all until you touch one. Then it fights back and wakes every machine around. Its hopper holds iron ore, coal and copper ore.' },
      { text: `From the ${BELTS[1]} on, cave floors are mined, and the further out, the more thickly. A mine is a low dark plate: step on it and the blast takes more than half your health. Up close it gives itself away — a short red blink every couple of seconds and a beep that quickens as you near it. Shoot it from more than ${MINE.blast} m, or dig it out by hand without stepping on it: a mine taken by hand gives powder and primers.` },
      { make: 'beacon' },
      { note: 'After a death you wake at the last respawn beacon you placed or touched, not at the landing. Break the beacon and it is the landing again. Its parts are trophies: a power cell and a lens shot off machines.' },
    ],
  },
  {
    id: 'heavy', title: 'Heavy machines', when: has('pistol', 'round_lead', 'round_fmj', 'ore_zinc'),
    lines: [
      { text: `From the ${BELTS[1]} on, heavy machines walk the surface: as tall as a house, with many times the health of a Warden. They come rarely — about once in ${Math.round(HEAVY.every[1] / 60)} minutes there, once in ${Math.round(HEAVY.every[5] / 60)} in ${BELTS[5]} — alone there, further out sometimes two together — and the stronger the kind, the rarer it is. While a belt is on alarm they almost never come, and not for a while after it dies down. They do not come underground or to the landing.` },
      { text: 'Each can do one thing no other machine can, and that thing hangs on a single part. The part blinks while the machine gets ready: shoot it off and the machine cannot do it again. They turn slowly — the power cell is on the back — nothing shorts or pushes them, and they plough through trees and walls.' },
      { note: 'Do not grind through the hull: take the machine apart. Every part shot off — a gun, the optics, the cell, a leg drive, the special part — takes its share of the machine\'s health with it, and a machine stripped of all its parts has almost nothing left, or falls with the last one.' },
      { text: `${MOBS.bulwark.name} — four legs and a pile driver under the belly. It rears up and slams the ground: everyone standing within ${MOBS.bulwark.abil[0].r} m is hurt and thrown back. Be in the air when it lands, or outside the ring.` },
      { text: `${MOBS.shroud.name} — fires smoke shells from the rack on its back. In smoke you see a few steps, and other machines fire blind into it; the ${MOBS.shroud.name} itself sees through. Walk out: a cloud hangs for ${CLOUD.smoke.life} s.` },
      { text: `${MOBS.carrier.name} — six legs and a hangar on its back that launches drones, up to ${MOBS.carrier.abil[0].max} at a time. Shoot the bay off first, then the drones.` },
      { text: `${MOBS.fumigator.name} — lobs gas shells. Gas takes ${CLOUD.gas.dps} health a second past any armor while you stand in the green cloud. The two tanks on its back feed the launcher: burst them and the gas takes a quarter of its own health.` },
      { text: `${MOBS.pulsar.name} — a tripod with a mast. The mast sparks, then an EMP pulse knocks out your map and every machine a boiler powers within ${MOBS.pulsar.abil[0].r} m for ${MOBS.pulsar.abil[0].time} s. Its cannon fires shells that blow blocks away.` },
      { text: `${MOBS.colossus.name} — the biggest: a pile driver for one arm, a cannon for the other, a mortar and an antenna on its back. It slams the ground and calls ${MOBS.colossus.abil[1].n} machines for backup; shoot the antenna off while its lamp blinks.` },
      { text: `A heavy machine takes dozens of rounds, so while one is fighting you within ${ALARM.nearR} m the alarm of the belt fades ${ALARM.near} times faster: the fight itself does not bring squads. Destroyed, it takes far more off the alarm than a small machine.` },
      { note: 'They carry what a factory cannot make: power cells, lenses, gun blanks — and a lot of steel and jacketed rounds.' },
      { note: `Very rarely a destroyed heavy machine leaves a gun add-on — ${Object.values(ATTACH).map((a) => a.name.toLowerCase()).join(', ')}: ${Math.round(ATT_DROP.heavy[1] * 100)} times in a hundred from the smaller ones, up to ${Math.round(ATT_DROP.heavy[3] * 100)} from the biggest; a Director always leaves one. It goes into the add-on slot of a gun, and no bench makes it.` },
      { note: 'Their shells tear the ground out from under a factory. Reinforced concrete (RESEARCH → Factory) is the one block no blast takes: lay it as a floor under the machines and as walls around them. Only a pickaxe cuts it.' },
    ],
  },
  {
    id: 'steel', title: 'Brass, steel and the carbine', when: has('ore_iron', 'ingot_iron'),
    lines: [
      { make: 'pick_iron' },
      { ore: 'zinc' },
      { make: 'kiln' },
      { make: 'ingot_brass' },
      { make: 'case_brass' },
      { make: 'bullet_fmj' },
      { make: 'round_fmj' },
      { make: 'ingot_steel' },
      { make: 'plate_steel' },
      { make: 'frame_carbine' },
      { note: `The frame and the slide of a carbine each take a ${ITEMS.trigger_unit.name.toLowerCase()} — a piece of the machines of the ${BELTS[1]}: a ${MOBS.sentry.name.toLowerCase()} leaves one ${drop('sentry', 'trigger_unit')} times in a hundred, a ${MOBS.hound.name.toLowerCase()} ${drop('hound', 'trigger_unit')}, a ${MOBS.warden.name.toLowerCase()} ${drop('warden', 'trigger_unit')}; heavy machines carry them more often than not, and a Director always has ${MOBS.director.drops.find((d) => d[0] === 'trigger_unit')[1]}.` },
      { text: `Zinc, rich iron and the first tin lie in the ${BELTS[1]}, beyond ${BELT_R[1]} m from the landing site — but out there they are sealed: neither a pickaxe nor a drill takes them while the machines' relays stand. There are ${RELAY.per} relays, all in the ${BELTS[RELAY.belt]}, on the surface, shown as red triangles on the map (a red arrow with the distance points to the nearest). A relay is a mast with a ladder: climb it and break the glowing core with a pickaxe. It calls guards while you are near. When all ${RELAY.per} are down, iron, zinc and tin are yours for good in every belt; digging to them underground does not help before that.` },
      { note: ` The carbine is a two-handed gun of steel parts: hold the fore-end with the other hand, or it kicks out of line.` },
    ],
  },
  {
    id: 'marsh', title: 'The Acid marshes', when: has('ore_zinc', 'ingot_steel', 'ore_tin', 'filter', 'shale', 'biomass'),
    lines: [
      { text: `Beyond ${BELT_R[2]} m from the landing lie the ${BELTS[2]}: flat bog under a yellow haze. Armor is not what keeps you out of them — the place itself is. The air is toxic: without an air filter it takes ${ENV.toxic.dps} health a second, past any armor. A filter lasts ${Math.round(ITEMS.filter.time / 60)} minutes; keep them in the bag — one goes in by itself, the next follows when it is spent, and the panel shows the time left. Take three or four for a trip, and turn back while the last one still has air to get you out. The research of filters shows itself after your first step into the marshes: step in, step out, and look at the Research tab.` },
      { ore: 'tin' },
      { make: 'ingot_tin' },
      { make: 'sheet_tin' },
      { make: 'filter_case' },
      { make: 'carbon' },
      { make: 'filter' },
      { note: `Everything a filter is made of lies this side of the marshes: tin in the ${BELTS[1]} — sealed by the relays, like iron and zinc — coal and cloth at home. A constructor makes every step of it (SUPPLIES and PRESS) — a filter line is the first thing the marshes ask of your factory.` },
      { text: `The water of the marshes is acid: it takes ${ENV.acid.dps} health a second and eats armor while you stand in it — go round, or bridge it with blocks. And everything rusts: tools, gun parts and armor wear ${ENV.rust.wear} times faster there. Protective grease stops the rust; like a filter, a tin goes on by itself and lasts ${Math.round(ITEMS.coating.time / 60)} minutes. It is made of what the marshes themselves give: lubricant from oil shale and biomass from the glowing bog blooms.` },
      { make: 'coating' },
      { note: `An air dome ends all of it in one place. It is a machine from the Build tab (research "Air dome", after the filters): it needs no power and no fuel, and within ${ENV.dome.r} blocks of it — further for a better grade — the air is clean, nothing rusts and the water does not burn. No filter is spent inside the bubble; the panel says DOME. Where the bubble ends, a glowing line runs over the ground, the walls and the water, and its wall shows a grid as you come close. A base in the marshes starts with one, and a chain of them makes a road.` },
      { text: `Machines there wear armor up to class 2: jacketed rounds do a fifth of their damage to a sentry or a hunter. Steel-core rounds pierce it. The core is turned from a steel rod with lubricant — so the first trips are made with jacketed rounds, aimed at optics and power cells, to bring back oil shale.` },
      { ore: 'shale' },
      { make: 'lubricant' },
      { make: 'rod_steel' },
      { make: 'core_steel' },
      { make: 'bullet_ap' },
      { make: 'round_ap' },
      { text: `Two machines live only there. The ${MOBS.spitter.name} keeps its distance and lobs acid: the shell does no harm, but the pool it leaves burns for ${CLOUD.acid.life} s — ${CLOUD.acid.dps} health a second and your armor with it. Step out of the pool; do not fight standing in one. ${MOBS.mite.name}s come as a swarm of ${MOBS.mite.swarm[0]}–${MOBS.mite.swarm[1]}: each falls to one round, but there are many and they are small. A grenade or a submachine gun is made for them. Both also live in the caves under the marshes.` },
      { make: 'grenade' },
      { note: 'Take a grenade in hand and throw it: on a screen it flies where you look; in the headset hold the trigger, swing your arm and let go — it flies as fast as the hand moved. It bounces, and goes off in a couple of seconds, or at once when it hits a machine. It is loud and it hurts you too.' },
      { make: 'frame_smg' },
      { note: `Its frame and slide each take a ${ITEMS.recoil_damper.name.toLowerCase()}, and only the ${BELTS[2]} have it: a ${MOBS.spitter.name.toLowerCase()} leaves one ${drop('spitter', 'recoil_damper')} times in a hundred, a ${MOBS.fumigator.name} always two.` },
      { note: `The submachine gun fires as long as the trigger is held: ${GUNS.smg.mag} rounds in a magazine, each a little weaker than from a pistol and far less accurate. One hand is enough.` },
      { text: `Oil shale is distilled in an alloy kiln or an auto furnace into three things: fuel, lubricant and plastic — a furnace fed shale makes them in turn. Fuel is what a generator burns: one generator powers ${FCFG.sources.generator.power} machines, as much as ${FCFG.sources.generator.power / FCFG.sources.boiler.power} boilers, and joins the same network of pylons. A boiler burns fuel canisters too.` },
      { make: 'fuel' },
      { make: 'plastic' },
      { make: 'generator' },
      { make: 'turret' },
      { note: `A turret needs no power, only rounds: by hand, from a chest beside it or by belt. It fires at any machine it sees within ${FCFG.turret.range} blocks — pickers too, mining rigs not — and uses its best rounds first. Its eye is a lens shot off a machine. An EMP pulse stops it like the rest of the factory.` },
      { note: 'A loader can be given a list (open it and click things in the bag): then it carries only those — the right rounds into a turret, one ore out of a mixed chest. With the Sorting splitter blueprint a splitter output can also be marked with a grade: things of that grade or better go there, the rest to the other outputs — the good parts into one chest, the common ones to a recycler.' },
    ],
  },
  {
    id: 'plateau', title: 'The Frozen plateau', when: has('filter', 'ingot_tin', 'fuel', 'plastic', 'round_ap', 'heater', 'quartz', 'lithium', 'ore_bauxite'),
    lines: [
      { text: `Beyond ${BELT_R[3]} m from the landing the ground rises into the ${BELTS[3]}: a flat highland under snow, its water under ice, the sky white with rime. What keeps you out is the cold: without a heat pack it takes ${ENV.cold.dps} health a second, past any armor. A heat pack burns for ${Math.round(ITEMS.heater.time / 60)} minutes; keep them in the bag — one lights by itself, the next follows when it burns out, and the panel shows the time left.` },
      { make: 'heater' },
      { note: `A heat pack is tin, fuel and cloth — all of it from this side of the plateau: research "Heat packs" shows itself on your first step into the snow. A constructor makes them (SUPPLIES). Sealed armor and the Filter skills stretch a heat pack like they stretch a filter.` },
      { text: `Guns freeze there: without winter grease they jam ${ENV.frost.jam} times as often and misfire ${ENV.frost.dud} times as often — the panel shows FROST. Winter grease is lubricant thickened with lithium salt, which lies only on the plateau: the first trip is made on a freezing gun. A tin goes on by itself and lasts ${Math.round(ITEMS.wgrease.time / 60)} minutes. Bows and blades do not freeze.` },
      { ore: 'lithium' },
      { make: 'wgrease' },
      { note: 'An air dome is warm inside: under it no heat pack is spent and guns do not freeze. A dome by the edge of the plateau is a camp to warm up in.' },
      { text: 'The plateau has four things of its own. Rich lodes there are often made of them.' },
      { ore: 'bauxite' },
      { ore: 'quartz' },
      { ore: 'tungsten' },
      { make: 'ingot_aluminum' },
      { make: 'lens' },
      { note: 'Quartz ends the hunt for lenses: an alloy kiln or an auto furnace melts two quartz into one. Turrets, arc headlamps and beacons no longer wait for a trophy.' },
      { text: `Tungsten is sealed, like iron once was by the relays: no pick and no rig takes it until the Director of the ${BELTS[3]} is destroyed. It stands on a dark yard on the far side of the belt (a purple diamond on the map). Its hull is a class thicker than steel-core rounds pierce, exactly as the first one's was for jacketed rounds — plates off, then the red hull — but every part of it is twice as tough and hits nearly twice as hard.` },
      { make: 'powder_tungsten' },
      { make: 'blank_tungsten' },
      { make: 'core_tungsten' },
      { make: 'smokeless' },
      { make: 'round_t' },
      { note: `Tungsten-core rounds are class ${AMMO.round_t.pen}: full damage to everything the plateau sends. They are loaded with smokeless powder — cellulose from biomass and nitric acid from saltpeter and sulfur — which leaves a third of the fouling of black powder. The whole chain is nine steps from ore to round: reduce, sinter, turn the core, jacket it, and the powder beside it. A constructor and an auto furnace make every step. Tungsten-core arrows (class ${ARROWS.arrow_t.pen}) come from the same cores.` },
      { make: 'frame_rifle' },
      { note: `Its frame and slide each take a ${ITEMS.guide_servo.name.toLowerCase()} — a piece of the machines of the ${BELTS[3]}: a ${MOBS.sniper.name.toLowerCase()} leaves one ${drop('sniper', 'guide_servo')} times in a hundred, a ${MOBS.strider.name.toLowerCase()} ${drop('strider', 'guide_servo')}; a ${MOBS.pulsar.name} and a ${MOBS.colossus.name} carry them almost always.` },
      { note: `The rifle is a long two-handed gun on an aluminum frame: ${GUNS.rifle.mag} rounds, a shot every ${GUNS.rifle.rate} s, each ${Math.round((GUNS.rifle.dmg / GUNS.pistol.dmg) * 10) / 10} times a pistol's and landing where it is aimed. It is made for one thing: a scope or a power cell from far away.` },
      { text: `Two machines live only there. The ${MOBS.sniper.name} stays ${MOBS.sniper.keep} m away and sees you from ${MOBS.sniper.sight}. Before it fires it holds a red beam on you for ${MOBS.sniper.shots[0].wind} s — the beam blinks just before the shot: break the line of sight, behind a rock or below a ridge, and the shot is wasted. Its shot is too fast to sidestep and takes about ${Math.round(MOBS.sniper.shots[0].dmg * 1.17 ** levelIn(3))} health before armor. Its scope is its weak spot: one good hit and it is blind. The ${MOBS.strider.name} is a walker as tall as a tree with two cannons, an autogun under the belly and class 3 armor: steel-core rounds do a fifth of their damage to its hull. Take it apart — the power cell is in its back, a drive on each hip; with one drive gone it limps.` },
    ],
  },
  {
    id: 'director', title: 'The Director', when: has('round_fmj', 'frame_carbine', 'ingot_brass', 'lens', 'powercell', 'gun_blank', 'core_director'),
    lines: [
      { text: `Every machine part you shoot off may drop a trophy the factory cannot make yet: optics drop lenses, power cells drop cells, guns drop barrel blanks. Keep them — research will need them.` },
      { text: `The ${BELTS[1]} have a master: the Director, a machine the height of a house that stands on a dark yard marked with a purple diamond on the map (once the relays are down, the map arrow leads to it). It wakes when you come within ${BOSS.wake} m and goes back to sleep, fully repaired, if you leave or die. It fights alone: while it is awake the belt sends no new machines and your shots do not raise the alarm — but machines already near still come, so clear them first. The ${BELTS[3]} has a Director of its own.` },
      { text: `Its hull is a class thicker than jacketed rounds pierce: a body shot does a fifth of its damage. Take it apart instead. Two armor plates cover the chest: they soak up hits, and when a plate is shot off the red hull behind it is open — shoot there. A third plate on the back covers the power cell.` },
      { text: `It carries two cannons with explosive shells, two autoguns and a mortar. The shells dig craters and fell trees, so cover does not last; the mortar reaches you behind a hill. Every gun can be shot off, and each one gone is less fire coming at you — guns first, plates after is the cheaper way. Its direct guns fire only where it faces and it turns slowly: get close behind it and only the mortar answers, but do not stand under its feet.` },
      { note: `Bring a carbine, jacketed rounds — a few hundred — armor and bandages. Lead and a pistol will not do it.` },
    ],
  },
  {
    id: 'events', title: 'Rare events', when: () => true,
    lines: [
      { text: `Once in a long while something happens close to you: about once a week — never sooner than ${EVENTS.every[0]} days after the last time, never later than ${EVENTS.every[1]}. A line on the screen tells what it is; the map marks the place with a yellow diamond and names the nearest one under it, with the distance. It always happens ${EVENTS.ring[0]}–${EVENTS.ring[1]} m from you and on the surface: while you are underground it waits for you to come up.` },
      { note: `Nothing ever comes down within ${EVENTS.clear} m of your machines, conveyors, chests, stations, respawn beacon or landing place. Your factory is safe.` },
      { text: `A crash. A craft comes down trailing smoke and breaks up on the ground. Nobody aboard lives through it — the crew lies in the wreck and around it, not all of them in one piece. What they carried is still there, in three caches: a weapon locker — a whole loaded weapon and rounds for it; a medical bag — medkits and bandages; an ammunition box — grenades and rounds. The plating of the wreck is scrap metal for a pick. The wreck smokes for a few minutes: look for the smoke.` },
      { text: `A cargo drop. A crate comes down on a parachute, slowly — you have time to walk to where it lands. Rounds, grenades, medkits and bandages; every second crate holds a weapon as well.` },
      { note: `A salvaged weapon is ${GRADES[EVENTS.grades[0]].name}, ${GRADES[EVENTS.grades[1]].name} or ${GRADES[EVENTS.grades[EVENTS.grades.length - 1]].name}, each as likely as the others — and it cannot be repaired, neither with tools nor at a bench: every part of it serves until it wears out. Its parts can be moved to another weapon; the ban goes with them. What weapon and what rounds depends on the belt where it fell: a pistol with lead rounds in the ${BELTS[0]}, carbines, submachine guns and rifles with better rounds further out. A medkit restores ${ITEMS.medkit.heal} health at once; it cannot be made.` },
      { text: `A meteorite. It strikes hard enough to dig a crater, and at the bottom lies what is left of it: a lump of ${EVENTS.meteor.ore[0]}–${EVENTS.meteor.ore[1]} blocks of ore — where it can, an ore that the belt around you does not have at all, one of the next belt out. A pick takes a piece from each block; a drill set over the crater takes a hundred.` },
      { text: `A rogue machine. One machine far stronger than its kind — ${EVENTS.rogue.level} levels above the belt — walks around one spot and answers to nobody: no belt sends help. Destroy it and a cache is left where it fell: two gun parts of the same high grades and under the same ban on repair, rounds and a medkit. Leave it alone and it is gone in a day.` },
      { text: `A magnetic storm. The sky turns green and violet for ${Math.round(EVENTS.storm.time / 60)} minutes, and the map counts them down. While it lasts machines see ${Math.round((1 - EVENTS.storm.sight) * 100)}% less far and no belt hears you: the alarm does not build, whatever you fire. It is the hour for a relay, a bunker or a machine works.` },
      { note: `A place stays on the map for ${EVENTS.keep} days, or until you have emptied it. Caches do not rot: an unopened one still waits after the mark is gone.` },
    ],
  },
  {
    id: 'works', title: 'Machine works', when: has('round_fmj', 'frame_carbine', 'ingot_brass', 'ore_zinc', 'ingot_steel'),
    lines: [
      { text: `The machines are built somewhere. Every belt past the ${BELTS[0]} has its works: one on the ${BELTS[1]}, ${WORKS.per[2]} in the ${BELTS[2]}, ${WORKS.per[3]} on the ${BELTS[3]}. On the map a running works is an orange factory mark. It is a building the size of a village: about ${WORKS.grid[0] * WORKS.grid[1] - 5} rooms behind plating that no pick and no blast can break — walls, floor and roof. The only way in is the gate, and the only way through is the rooms.` },
      { text: `Inside it is a maze. Every room has its guard, and it stands up only when you come close: androids and sentries, hunters that run you down, and in the wide rooms something big. Some rooms are dark; some are cut by a wall you cannot see behind. Dead ends are store rooms: their caches hold rounds, grenades or bandages and a gun part of a good grade.` },
      { text: `At the far end is the assembly hall: ${WORKS.cores} glowing cores on their beds. Break all of them — blows of anything in your hand do it, a grenade too — and the works stops for good: nothing guards it any more, and the alarm of its belt builds slower. All the works of a belt together take ${Math.round(WORKS.share * 100)}% off, each an equal share, and that adds to what the Director's fall gives. A stopped works also thins the belt out: fewer machines roam it and new ones come more rarely — see “Alarm, patrols and beacons”.` },
      { note: `One visit will not do it. What you destroyed stays destroyed while you keep coming back — but stay away from a running works for ${Math.round(WORKS.forget / 60)} minutes and it is whole again, guards and cores. Put a respawn beacon and an air dome near the gate; bring rounds by the hundred, grenades and bandages.` },
      { text: `A stopped works can be taken back — rarely, and only while another works of the same belt still runs: stop them all and no one is left to come. You are warned ${Math.round(WORKS.warn / 60)} minutes ahead: a line on the screen, a blinking yellow mark on the map and a countdown under it. Be within ${WORKS.near} m of its walls and, ${Math.round(WORKS.delay / 60)} minutes after you arrive, the raid comes to you. Do not come, and the works runs again: guards and cores back, your turrets there destroyed, the alarm of the belt back up.` },
      { text: `A raid is ${WORKS.waves} waves, ${WORKS.gap} seconds apart; on the ${BELTS[2]} each is ${WORKS.raid.n + WORKS.raid.grow}–${WORKS.raid.n + WORKS.raid.grow + WORKS.waves - 1} machines, further out more and heavier. Three or four of every wave are ${MOBS[WORKS.raid.biter].name.toLowerCase()}s: faster than you, they close in and bite — shoot them first. The rest stand off and fire. Beat the last wave and the works stays stopped.` },
      { note: `Leave the walls for more than ${WORKS.away} seconds during a raid and the works is lost. So is it if you are killed and wake far away — a respawn beacon within ${WORKS.near} m of the walls keeps you in the fight. Turrets around the gate fire at the raid: they are your stake — they help you hold, and they are gone if you lose.` },
    ],
  },
  {
    id: 'bunkers', title: 'Bunkers and blueprints', when: has('ore_iron', 'ingot_iron', 'ore_zinc', 'round_fmj'),
    lines: [
      { text: `The ${BELTS[1]} hide ${BUNKER.sites.find((q) => q.belt === 1).per} bunkers, spread around the whole belt, and the ${BELTS[0]} has ${BUNKER.sites.find((q) => q.belt === 0).per} more, far from the landing. From above a bunker is a concrete hut under a mast with a light on top — look for the light; on the wrist map a bunker you have not emptied is a blue square once it is in range.` },
      { text: 'Inside the hut a ladder goes down into a hall, and from the far corner of the hall another one into the vault. Supply caches stand in both: press one to take what it holds — metal, powder, rounds; the caches in the vault also hold rare things.' },
      { text: `Every bunker is guarded by ${BUNKER.guards.length} androids — machines the size and shape of a man, with a rifle: ${BUNKER.guards.filter((q) => q[1] === 0).length} in the hall and ${BUNKER.guards.filter((q) => q[1] === 1).length} by the terminal. They stand at their posts and do not come up the ladder, but they shoot the moment they see you on it. Their armor is class 1: lead rounds barely scratch the body, so aim for the head or, from behind, the pack on the back — or bring jacketed rounds. The guards of the ${BELTS[0]} bunkers wear no armor at all — any round works on them — but they are bigger, take about twice as much and hit almost twice as hard. A guard you kill does not come back, and it drops jacketed rounds and often steel; its rifle, head and pack, shot off, can leave a barrel blank, a lens and a power cell.` },
      { text: `In the vault stands a blueprint terminal. Press it: it gives the next blueprint you do not have yet, one per bunker, always in the same order, whichever bunker you open — so no blueprint hides in one place only, and every bunker is worth the trip. There are ${PLANS.length}:` },
      { plans: true },
      { note: 'A blueprint is not a thing: it cannot be lost or dropped. New recipes show up in the Craft tab and in the constructor with a PLAN mark, next to the old ones — the old ones still work.' },
    ],
  },
  {
    id: 'factory', title: 'The first line', when: has('ingot_iron', 'gear_iron', 'belt', 'boiler'),
    lines: [
      { text: 'Machines do the bench work for you. They are built the way stations and chests are: open the BUILD tab of the menu, FACTORY page, pick a machine — it lights up when the bag holds what it is made of — and its project is in your hand. A hologram shows where it will stand and which way it will put out; the button builds it, again and again while the parts last. Picking anything on the belt puts the project away. The DISMANTLE tool on the same tab turns what you point at red and takes it apart at a press: everything it was built from, and everything inside it, comes back. A machine takes what it needs out of any chest standing against it and puts what it makes into whatever stands in front of it — a chest, a conveyor or the next machine. It faces the way you were looking when you placed it.' },
      { make: 'gear_iron' },
      { make: 'boiler' },
      { text: `Drills, furnaces, constructors and recyclers need power. A boiler powers up to ${FCFG.boilerPower} machines within ${FCFG.boilerRange} blocks, and burns fuel only while something runs; keep a chest of coal against it. A pylon carries power further: it links to a boiler or another pylon within ${FCFG.pylonLink} blocks — a wire appears — and feeds machines within ${FCFG.boilerRange} blocks of itself. Boilers on one network add up, so the boiler house can stand in one place and the line of pylons lead to the drills.` },
      { make: 'pylon' },
      { make: 'drill' },
      { make: 'bit_iron' },
      { text: `A drill stands on the ground above a vein and takes ${FCFG.drillYield} ore out of every ore block under it — a pickaxe takes one. It works an area of ${FCFG.drillSide * 2 + 1} × ${FCFG.drillSide * 2 + 1} blocks around itself (${FCFG.drillSide} to each side), down to ${FCFG.drillDepth} blocks below it, taking ore blocks one by one from the top — so it need not stand exactly on the vein, and a drill in a gallery reaches deeper than one on the surface. Drilled-out ore turns into plain rock: no pit is left. It wears out drill bits. With the project in your hand, the line on screen says what lies below the spot you point at and how much — walk around and pick a rich one. A drill takes one ore: if there is only one below, it starts by itself; if there are several, open its menu and click the one to drill. When that ore runs out the drill stops — choose another or move it. Its menu shows how much is left below. A worn-out bit stays inside the drill until you take it out in its menu — or, if you switch that in the menu (A WORN-OUT BIT: GOES OUT), leaves with the ore: then a splitter with drill bits on the list of one output sends them aside, into a chest or a recycler, and without one a bit stops at the furnace and blocks the line. A usual spot holds a few hundred ore — hours of a line's work — and the drill keeps working while you are away.` },
      { text: 'Ore gets to the factory in one of three ways. Lay a conveyor from the drill to the factory: the drill puts ore straight onto a belt in front of it, and the belt ends at a chest or a machine. Or stand a chest in front of the drill and carry the ore home yourself. Or build a furnace right at the drill and carry ingots; with the crushing blueprint a constructor set to CRUSH before the furnace doubles them.' },
      { make: 'smelter' },
      { make: 'maker' },
      { text: 'One machine does all the bench work — the constructor. Open it and choose what it makes: CRUSH (ore into crushed ore: twice the ingots — it needs the blueprint “Ore crushing” from a bunker), PRESS (sheets, cases, bullets, gears), POWDER, AMMO (primers and rounds), PARTS (gun parts, magazines, drill bits), LOAD MAGS (empty magazines and rounds in, loaded magazines out), TOOLS, ARMOR, SUPPLIES or BLOCKS. Everything you can craft by hand or at a bench, a constructor can make too — only smelting is left to the furnace — and it shows the recipes you already know. It makes the one recipe you pick and waits until you pick one; ✕ stops it. A line is several constructors, each with its own job.' },
      { text: 'The simplest factory is one chest with machines around it (underground, where there is no wood, a stone chest does the same: 12 stone, Build tab), all facing the chest: each takes its inputs from it and puts its product back. A machine stops when the chest ahead already holds enough of its product — set how much in its menu.' },
      { note: `A chest has ${CHEST_CELLS} cells. A cell holds one stack — ${STACK} of most things, ${stackOf('round_lead')} rounds or cartridge parts, ${stackOf('torch')} torches — or one graded thing such as a tool or a gun part; the page of a thing in the bag says how many go in a cell. A full chest stops the belt that feeds it. Your own bag has no such limit.` },
      { note: 'A sectioned chest (Build tab) holds four kinds of things, two cells of each: a full section takes no more of its kind — the belt that brings it waits — while the other sections stay open for theirs. Stand it against a machine that needs several inputs and no input can crowd out the rest. A section belongs to the kind lying in it and is free again when empty; KEEP FOR THIS KIND in its menu holds it for that kind even then. To take one kind out of any chest, give the loader a list: its menu shows what lies in the chest behind it — click what it should carry.' },
      { note: 'A chest can be closed to conveyors and machines past a cell of your choice: open it, press LIMIT CELLS FOR CONVEYORS and click the last cell they may fill — the cells after it go dark. A limit of 5 on a chest fed by a drill means five stacks of ore and no more. Your own hands put things in past the limit as before.' },
      { make: 'belt' },
      { make: 'loader' },
      { make: 'splitter' },
      { make: 'lift' },
      { text: 'How things pass along a line. A conveyor hands its cargo to whatever stands in the block it points at: the next conveyor, a splitter, a vertical conveyor, a chest or a machine. If nothing stands there, the cargo stops at the end of the belt. The yellow marks on a belt show which way it carries; R (in the headset: A) turns a project before you build, TURN in the menu turns what already stands. A single conveyor put at a machine\'s output lies along that output, and one pointed at a chest or a machine turns into it — the hologram shows it; the turn button overrides that in the spot you point at.' },
      { text: 'Belts join just by pointing. A belt takes cargo from behind and from both sides, so to merge two lines lead one into the side of the other. Two belts that face each other pass nothing. A step up or down needs nothing special: the next belt simply stands one block higher or lower. A belt holds four things; when the far end is full the whole line waits.' },
      { text: 'A belt never takes anything by itself. A machine puts its product onto whatever stands in front of it — the project in your hand shows that side with an arrow. A chest gives nothing to a belt: put a loader between them — chest behind the loader, belt in front. A loader takes out of a chest or a machine, not off a belt.' },
      { text: 'A machine takes from a belt that points into it, from the back or the sides — not from the side it puts out to, or it will have nowhere to put its product. A fourth way in is from above: a conveyor that ends on the roof of a machine or a chest drops its load into it. A round needs four things and a constructor has three free sides — so lead the fourth line to the constructor all the same: when every side is taken, the conveyor climbs a pipe and comes in over the roof by itself. A single vertical pipe stood on the roof does the same for a belt that reaches it. It takes only what its chosen recipe needs: anything else stops in front of it and blocks the belt behind. So bring a machine only what it uses — sort mixed cargo with a splitter first — or end the belt at a chest that touches the machine: machines take what they need out of chests next to them, and a chest takes everything.' },
      { note: 'When a line stands still, walk along it and look for the first full belt: the thing right after it is what does not take the cargo. A blinking red lamp on a machine means it cannot work — its menu says why.' },
      { note: 'A vertical conveyor is a thick pipe with no front or back: stack them into a column, lead a belt into one end, and things leave at the other end — onto a belt that leads away, or into a chest or a machine next to it. It works up and down alike.' },
      { note: 'To lay a line in one move, take the conveyor from the Build tab, press where it starts — on a machine or a belt it starts where that one puts out — hold, point where it should end and release: the hologram shows the whole path, with vertical conveyors where the ground drops or rises by more than a block, and turns red if there is no way or not enough parts.' },
      { note: 'To see the whole factory, send up the drone — the top view: V on a screen, a press on the right stick in the headset, or the button on the Build tab. You stay where you stand and look through the drone from above; every build tool reaches wherever you point. On a screen W A S D fly and the wheel sets the height; in the headset the left stick flies and the right stick, forward and back, goes lower and higher. It does not go up while machines are after you, and a hit brings you back. The drone flies through air only: under a ceiling — in a cave, a gallery, under a roof — it stays below it, and rock and walls stop it, so there is no looking through the ground. Leaves and trunks it passes; the crown cut on the Layouts tab hides them when they are in the way.' },
      { note: 'To copy a piece of factory, take SELECT AREA on the Layouts tab and press once on the ground the factory stands on — that sets the level — and drag a frame over it: the trigger (left button) adds machines, conveyors and chests to the selection, the grip (right button) takes them out — several frames add up. A frame takes everything from the level up to 12 blocks above it, so upper floors come along, together with the blocks their machines stand on; Y (on a screen: Q) clears the selection and its level. A (on a screen: R) saves the selection as a layout and puts it in your hand: point, turn it with A (R) and press — the whole piece is built from the parts in your bag, with the same recipes and settings. Saved layouts live on the Layouts tab: pick an icon for each, put it on the quick wheel or delete it.' },
      { note: 'A layout can be drawn and changed on a squared sheet: EDIT on the Layouts tab opens the chosen one, DRAW A NEW LAYOUT an empty sheet. Pick a piece on the right and click cells: a click on an empty cell puts it there, a click on a piece selects it and shows its settings — what a constructor or a furnace makes, how much to keep, the lists of a loader or a splitter — and one more click (or A, on a screen R) turns it. Hold the trigger and sweep to lay conveyors: they follow the hand round corners. The yellow corner of a cell shows where the piece puts out. LEVEL steps between floors: the floor below shows through faintly, and the bottom row of the palette holds blocks to stand upper machines on. Drawing costs nothing — parts are spent when the layout is built.' },
      { note: 'The sheet can be tried before anything is built. Put an input mark (the green tile of the palette) where a material comes in, choose the material and turn the arrow the way it moves, then press RUN: the sheet works as a factory would — cargo rides the conveyors, a lamp on every machine shows whether it works, waits or stands, chests fill. Click any piece to look inside it; the list on the right names the machines that stand idle and why. Any change of the sheet stops the run; RUN starts it again. Marks cost no parts: the hologram of the finished layout shows each as a large icon with an arrow — what to bring there — and when the layout is built the mark stays on the ground as that icon and arrow. It takes no room: any piece of the factory can stand on it, and the icon then floats above the piece. A pickaxe or the dismantler removes a mark — the piece standing on it first, then the mark.' },
      { note: 'With the pointer, hold the trigger and drag over the sheet to frame several pieces at once: MOVE carries them to another place, COPY and PASTE put down copies with all their settings, REMOVE clears them; a carried piece turns whole with A (R). To slide the sheet under the hand, hold the grip and push the stick of the same hand — on a screen, the arrows or W A S D.' },
      { note: 'A splitter deals what comes in from behind to its front, left and right in turn. It can go straight into a line: with its project in hand point at a conveyor — the amber frame marks the piece it will replace, it takes the direction of the line, and the parts of the conveyor come back. A conveyor replaces a splitter the same way.' },
      { note: 'With the Sorting splitter blueprint (see Bunkers) a splitter also sorts: open it, pick an output (ahead, left or right) and click a thing in the bag — that thing will go only there, and everything not on any list is dealt among the outputs without a list. Coal ahead and nothing on the sides: coal always goes ahead, the rest left and right.' },
      { note: 'Pickers come for whatever rides an open belt: shoot them or wall the line in.' },
      { make: 'recycler' },
      { note: `Deep in the rock, around ${LODE.y[0]}–${LODE.y[1]} m, lie rich lodes: dozens of ore blocks in one lump, more of them the further the belt. A deep drill (steel) reaches ${FCFG.drills.deepdrill.depth} blocks down and ${FCFG.drills.deepdrill.side} to each side, so it gets to them from the surface; an ordinary drill reaches them only from a gallery dug down there. Its project shows what is below, like the drill.` },
      { note: `Rarer and far richer are the mother lodes: 300–400 ore blocks in one lump about ${MOTHER.wide * 2 + 1} blocks across, all of it below 30 m, down in the deep rock and the abyss rock. There is one for every ${Math.round(1 / MOTHER.per[0])} chunks or so in the ${BELTS[0]} (a chunk is ${CS} × ${CS} blocks), more in the far belts, and it can be any ore of its belt. From the surface even a deep drill only scrapes the top of one, if that: the rig has to stand underground. Dig a gallery down to 50 m or lower, walk it with the deep drill project in hand and watch what it shows below: an ordinary spot shows a few hundred of an ore, a thousand or two at best — a mother lode twenty thousand and more of one. A lode that size takes several drills side by side.` },
      { note: `Wood and plant fiber do not grow back in the wild. A greenhouse — built from a blueprint, see Bunkers — grows a log every ${FCFG.farmTime} seconds from nothing but power, anywhere, also underground. A log is charcoal for powder, planks, or 3 plant fiber (by hand or in a constructor, SUPPLIES) — and fiber is string and cloth.` },
      { note: 'A parts machine rolls grades like a bench, with odds set by its own grade. Feed its output through a recycler set to melt Common: the rest comes through as it is, the metal goes back in.' },
      { note: 'Anything of your own — a machine, a conveyor, a station, a chest — comes off with whatever is in your hand, even a bare fist: about six solid blows (three for a conveyor), so a stray swing does not take it. A pickaxe does not make it faster.' },
    ],
  },
];

// Страницы, открытые игроку с таким набором известных предметов.
export const guidePages = (known) => GUIDE.filter((g) => g.when(known));
