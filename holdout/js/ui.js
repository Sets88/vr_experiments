import * as THREE from 'three';
import { panel, rr, FONT } from '../../engine/js/ui3d.js';
import { MapView } from './mapview.js';
import { iconOf } from './icons.js';
import { pours } from './player.js';
import { ITEMS, GROUPS, WEAPONS, SLOTS, THROWN, HEAL, MAX_HP, AMMO, ARROWS, TOOLS, modelOf } from './items.js';
import { GRADES, ATTACH, TUNE, fits, gunCard, gunStats, cond as gunCond, plainGun } from './guns.js';
import { PERKS, BRANCHES, tierOf } from './perks.js';
import { bpWhere } from './places.js';
import { footprint, toWorldX, toWorldZ, quarterOf, DISTRICT, BOUNDS, ZONES, AVENUE_Z, AVENUES, USES } from './citygen.js';
import { bossSpot, ROBOTS, penMul, RCFG } from './robots.js';
import { nodeCores, epilogue } from './node.js';
import { LOT, WALK, QUARTER } from './consts.js';
import { PLACES } from './citygen.js';
import { PLACE } from './special.js';
import { roofRoute } from './roofs.js';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
import { BUILD, isFree, MEND, SH, WHY, safeCost, verdict } from './shelter.js';
import { fxMod, fxRows, fxNames } from './affix.js';
import { QUICK, QUICK_NAV, ENTRIES, ENTRY_NAME, isNav, entryInfo } from './quick.js';
import { isTurret } from './turret.js';
import { WEAR, WEAR_SLOTS, SLOT_NAME, isWear, packCells, wearRows, wearCond } from './wear.js';
import { RECIPES, AT, whereFrom, canMake, known, recipeName, bpHint, BLUEPRINTS, UPS } from './craft.js';
import { FOOD, clockText } from './needs.js';
import { QUESTS } from './quests.js';
import { questLog, questOf, GROUP } from './journal.js';
import { FOLK, WHO, JOBS, TRADE, STORY, RADIO } from './npc.js';
import { convoyRoute } from './convoy.js';
import { lot, fullLot } from './breaker.js';

// Меню-планшет: сумка (и ящик убежища, когда он открыт), снаряжение (пять мест под оружие), карта — район целиком
// или квартал, где стоит игрок, — убежище (что сделано, шкалы, задание), постройка, рецепты и справка. Полотно в мире; указывают на него лучом (в шлеме — контроллер, на экране —
// взгляд), нажимают курком или кнопкой действия. В шлеме планшет держится над второй рукой.

const W = 1000, H = 700, PW = 0.62, PH = 0.434;
const COLS = 5, CELL = 104, GX = 28, GY = 168;
const MCX = 28 + 280, MCY = 108 + 280;      // середина окна карты (560 × 560 с левым верхним углом 28, 108)
const onMap = (x, y) => x >= 28 && x <= 588 && y >= 108 && y <= 668;
// Сетка сумки: четыре ряда по пять клеток видно; с рюкзаком рядов больше — прокрутка, как у списков (клетки чуть
// уже, справа полоса). rows — сколько рядов всего, vis — сколько видно.
// crate — рядом открыт ящик: клетки уже, между сумкой и ящиком встают кнопки «сложить» (drawPour).
export function bagGrid(n, crate = false) {
  const rows = Math.ceil(n / COLS), vis = 4;
  if (crate) return { cell: 88, gap: 8, rows, vis };
  return rows > vis ? { cell: 96, gap: 8, rows, vis } : { cell: CELL, gap: 8, rows, vis };
}
// Состояние вещи в клетке (0…1) или null — у неё нет износа. Инструмент изнашивается один на вид (save.wear):
// тот, что в работе; запасные — новые. Надеваемое — своим износом.
// worn — этот ли экземпляр в работе (первый такой в сумке; если в сумке нет — первый в ящике); прочие — новые.
// Оружие в клетке — со своим состоянием (c.g): огнестрел — состоянием ствола (gunCond), самодельное — износом
// против ресурса с грейдом и навыком (как Arms.durOf). Найденное без состояния — новое.
function weaponCond(c, g) {
  const w = WEAPONS[c.id];
  if (w.kind === 'gun') return gunCond(c.g && c.g.id ? c.g : { ...plainGun(c.id), ...(c.g || {}) });
  const dur = w.dur * g.mods.dur * GRADES[(c.g && c.g.q) || 0].dur;
  return w.dur ? Math.max(0, 1 - ((c.g && c.g.wear) || 0) / dur) : 1;
}
export function cellCond(c, g, worn = true) {
  const save = g.save;
  if (WEAPONS[c.id]) return weaponCond(c, g);
  if (TOOLS[c.id]) return worn ? Math.max(0, 1 - ((save.wear && save.wear[c.id]) || 0) / TOOLS[c.id].dur) : 1;
  if (isWear(c.id) && WEAR[c.id].dur) return wearCond({ id: c.id, q: (c.g && c.g.q) || 0, wear: (c.g && c.g.wear) || 0 });
  return null;
}
// Полоска состояния внизу клетки: x, y — левый край, w — ширина.
function condBar(ctx, k, x, y, w) {
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; rr(ctx, x, y, w, 5, 2.5); ctx.fill();
  ctx.fillStyle = k > 0.5 ? '#7fd06a' : k > 0.25 ? '#e8b454' : '#e0574a'; rr(ctx, x, y, Math.max(3, w * k), 5, 2.5); ctx.fill();
}
const gradeOf = (c) => (c && c.g && (WEAPONS[c.id] || isWear(c.id)) ? c.g.g ?? c.g.q ?? 0 : -1);      // рамка цветом грейда
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _inv = new THREE.Matrix4();
const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;

const TABS = [['bag', 'BAG'], ['gear', 'GEAR'], ['map', 'MAP'], ['home', 'HOME'], ['quest', 'QUEST'], ['build', 'BUILD'], ['craft', 'CRAFT'], ['skills', 'SKILLS'], ['quick', 'WHEEL'], ['guide', 'GUIDE']];
// Страницы рецептов: по станку; починка — отдельно, чтобы списки помещались.
// Значки вкладок (как во Frontier): вектором в квадрате s с левым верхним углом x, y. on — вкладка выбрана
// (светлая): рисунок темнее. Читаются и на тёмной кнопке, и на светлой.
function tabIcon(ctx, id, x, y, s, on) {
  const X = (u) => x + u * s, Y = (v) => y + v * s, C = on ? '#1a1408' : '#e8e2d4', A = on ? '#7a4f10' : '#e8b454', D = on ? 'rgba(26,20,8,0.55)' : 'rgba(232,226,212,0.45)';
  const poly = (pts, fill) => { ctx.beginPath(); pts.forEach(([u, v], i) => (i ? ctx.lineTo(X(u), Y(v)) : ctx.moveTo(X(u), Y(v)))); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); };
  const line = (u0, v0, u1, v1, w, col) => { ctx.beginPath(); ctx.moveTo(X(u0), Y(v0)); ctx.lineTo(X(u1), Y(v1)); ctx.lineWidth = w * s; ctx.strokeStyle = col; ctx.lineCap = 'round'; ctx.stroke(); };
  const circle = (u, v, r, fill) => { ctx.beginPath(); ctx.arc(X(u), Y(v), r * s, 0, 6.2832); ctx.fillStyle = fill; ctx.fill(); };
  ctx.save();
  switch (id) {
    case 'bag':      // рюкзак
      ctx.beginPath(); ctx.arc(X(0.5), Y(0.24), s * 0.12, Math.PI, 0); ctx.lineWidth = s * 0.06; ctx.strokeStyle = C; ctx.stroke();
      poly([[0.24, 0.26], [0.76, 0.26], [0.86, 0.52], [0.84, 0.9], [0.16, 0.9], [0.14, 0.52]], C);
      poly([[0.32, 0.6], [0.68, 0.6], [0.68, 0.8], [0.32, 0.8]], D); poly([[0.45, 0.42], [0.55, 0.42], [0.55, 0.54], [0.45, 0.54]], A); break;
    case 'gear':     // пистолет
      poly([[0.1, 0.3], [0.9, 0.3], [0.9, 0.48], [0.52, 0.48], [0.46, 0.86], [0.26, 0.86], [0.3, 0.48], [0.1, 0.48]], C);
      line(0.4, 0.5, 0.48, 0.62, 0.05, A); poly([[0.86, 0.24], [0.9, 0.24], [0.9, 0.3], [0.86, 0.3]], C); break;
    case 'map':      // сложенная карта с меткой
      poly([[0.08, 0.2], [0.36, 0.12], [0.64, 0.2], [0.92, 0.12], [0.92, 0.8], [0.64, 0.88], [0.36, 0.8], [0.08, 0.88]], C);
      line(0.36, 0.14, 0.36, 0.8, 0.03, D); line(0.64, 0.2, 0.64, 0.86, 0.03, D);
      circle(0.5, 0.42, 0.11, A); poly([[0.42, 0.48], [0.58, 0.48], [0.5, 0.64]], A); circle(0.5, 0.42, 0.045, C); break;
    case 'home':     // дом
      poly([[0.5, 0.1], [0.92, 0.48], [0.8, 0.48], [0.8, 0.88], [0.2, 0.88], [0.2, 0.48], [0.08, 0.48]], C);
      poly([[0.42, 0.6], [0.58, 0.6], [0.58, 0.88], [0.42, 0.88]], A); break;
    case 'quest':    // лист с делами: сделанное отмечено
      poly([[0.16, 0.08], [0.84, 0.08], [0.84, 0.92], [0.16, 0.92]], C);
      for (const y of [0.28, 0.5, 0.72]) line(0.48, y, 0.74, y, 0.07, D);
      line(0.25, 0.28, 0.31, 0.35, 0.06, A); line(0.31, 0.35, 0.4, 0.2, 0.06, A); line(0.25, 0.5, 0.31, 0.57, 0.06, A); line(0.31, 0.57, 0.4, 0.42, 0.06, A); circle(0.32, 0.72, 0.05, D); break;
    case 'build':    // молоток над доской
      poly([[0.08, 0.72], [0.92, 0.72], [0.92, 0.88], [0.08, 0.88]], A);
      line(0.22, 0.66, 0.58, 0.3, 0.1, C); poly([[0.86, 0.3], [0.72, 0.5], [0.44, 0.24], [0.58, 0.06]], C); break;
    case 'craft':    // гаечный ключ и отвёртка крест-накрест
      line(0.2, 0.84, 0.62, 0.38, 0.11, C);
      ctx.beginPath(); ctx.arc(X(0.7), Y(0.3), s * 0.15, 0.1, 5.1); ctx.lineWidth = s * 0.11; ctx.strokeStyle = C; ctx.lineCap = 'butt'; ctx.stroke();
      line(0.8, 0.84, 0.46, 0.5, 0.05, D); line(0.86, 0.9, 0.74, 0.78, 0.12, A); break;
    case 'skills': { // звезда
      const pts = [];
      for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 0.18 : 0.42; pts.push([0.5 + Math.cos(a) * r, 0.53 + Math.sin(a) * r]); }
      poly(pts, C); circle(0.5, 0.53, 0.08, A); break;
    }
    case 'quick': {  // кольцо из восьми плиток
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; ctx.beginPath(); ctx.arc(X(0.5 + Math.sin(a) * 0.33), Y(0.5 - Math.cos(a) * 0.33), s * 0.09, 0, 6.2832); ctx.fillStyle = k === 2 ? A : C; ctx.fill(); }
      circle(0.5, 0.5, 0.12, D); break;
    }
    case 'guide':    // знак вопроса
      circle(0.5, 0.5, 0.4, C);
      ctx.font = `800 ${Math.round(s * 0.6)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = on ? '#e8b454' : '#1a1408'; ctx.fillText('?', X(0.5), Y(0.54)); break;
  }
  ctx.restore();
}
const TAB_W = 66, TAB_ON = 186;      // вкладка-значок и выбранная (значок и имя)
// Пустые руки: раскрытая ладонь с серединой x, y; T — половина плитки.
function palm(ctx, x, y, T, col) {
  const r = Math.max(3, T * 0.18);
  ctx.fillStyle = col;
  rr(ctx, x - T * 0.36, y - T * 0.1, T * 0.72, T * 0.62, r); ctx.fill();
  for (let f = 0; f < 4; f++) { rr(ctx, x - T * 0.36 + f * T * 0.19, y - T * 0.62, T * 0.15, T * 0.6, r * 0.6); ctx.fill(); }
  rr(ctx, x + T * 0.3, y - T * 0.05, T * 0.36, T * 0.15, r * 0.6); ctx.fill();
}

const CRAFT_TABS = [['hand', 'HAND'], ['bench', 'BENCH'], ['stove', 'STOVE'], ['anvil', 'ANVIL'], ['press', 'PRESS'], ['repair', 'REPAIR'], ['breaker', 'BREAK']];
const ATT_SHORT = { att_sil: 'SILENCER', att_scope: 'SCOPE', att_laser: 'LASER', att_mag: 'EXT MAG', att_owl: 'OWL', att_hush: 'BAFFLE', att_coil: 'COIL', att_drum: 'DRUM', att_zero: 'ZERO' };
const GUIDE = [
  ['Start here', ['You are alone in a district held by machines. Find a place, board it up, live through the night. The yellow line at the top of your view says what to do next; a yellow diamond and a beam of light in the world mark where.',
    'Headset: bring your left hand to your face and turn its back to you, like a watch — a map appears over the wrist, and the arrow on its rim points to the goal. X opens this menu in front of you: point either hand at it, pull the trigger. Walk away and it closes.',
    'Things: point an empty hand at a thing — it lights up and a dotted line runs to it. Squeeze the grip and pull your hand back — it flies into your hand. To keep it, let go of it behind your shoulder. Drawers and doors open only where the handle is yellow, and most of what holds something already stands open.',
    'What you hold goes into the bag when you let go of it behind your shoulder. Let go elsewhere and it drops; on a swing it flies. Food and water can be brought to your mouth.',
    'Screen: WASD and mouse, F or click to use and take, E for this menu. The map is in the corner.']],
  ['Shelter', ['Any apartment can become yours: stand in it and claim it on the HOME page. Shops and burnt-out flats will not do; the fewer windows, the less work.',
    'Four steps make it SAFE: no machine left inside, a shield in every window and on the balcony door, a bar on the entrance door, a bed.',
    'Through a bare window a machine in the street sees you — and a sentry shoots. Through a shield it sees nothing, not even a lamp.',
    'In a SAFE place with the doors shut you can sleep. If you go down, you wake up at home; your bag stays where you fell.',
    'You can hold as many places as you like. Standing in one, tap another on the MAP and confirm: you are there at once, but the road takes game time, and hunger and thirst go as on foot.']],
  ['Building', ['BUILD lists what can be made. Choose, aim at the place — a window, the door, the floor — and set it. The materials go at once.',
    'Then take the hammer and drive it home. Every blow is heard for fourteen metres, through walls too: board up while the street is empty.',
    'Furniture is boards: a wardrobe is six. A hammer breaks it up, slowly, and the nails bend; a crowbar is twice as fast and saves them. Nails also lie in hallway cabinets, kitchen drawers, garages.',
    'A crowbar also takes your own work apart and gives the materials back: three real swings in a row — a brush of the bar does nothing.']],
  ['Needs', ['Food and water run down slowly: a can and a bottle a day keep you going, and full scales last two days. Hunger never costs health — it costs strength.',
    'With food or water at zero you cannot run, your aim wanders and your blows, throws and bow are weaker. Both at zero — worse.',
    'Energy goes with hours awake, faster on the run and with every blow. Tired, you walk slower. Only sleep brings it back.',
    'Dirty water from a rain collector or a bathtub costs health unless you boil it on a stove. Dry pasta needs a stove and a bottle of water.']],
  ['Night', ['Dark at nine, light at five. At night you see almost nothing; a flashlight is seen from across the street.',
    'Machines see worse in the dark, but they are on edge: what would be a glance by day is an alarm by night.',
    'A boarded-up room is dark by day as well. A lamp fixes that, and nobody outside sees it.',
    'You can sleep from seven in the evening — or earlier, if you are worn out. Sleep ends at seven in the morning.']],
  ['Weather', ['Rain drowns noise: steps, blows and shots are heard about a third less far, and machines see a little worse. A rain collector fills four times faster.',
    'Fog halves what everybody sees — the machines and you. A good hour to cross an avenue or a plaza.',
    'In a storm, watch for the flash: thunder follows in a second or two and rolls for three. While the clock line says THUNDER, a shot or a blast is heard three times nearer.',
    'A radio set at home gives the forecast for the day; QUEST, PEOPLE shows it.']],
  ['Gleaners', ['From the second day a gleaner walks the yards near you: a crawler with a load on its back and blue eyes. It does not fight. It goes from entrance to entrance and carries what it finds to a hiding place.',
    'Bring it down and you get what is on its back. Follow it unseen — it stops, looks round, listens — and the whole hoard is yours; the longer it has worked, the more there is.',
    'If it sees you, or hears a shot, it runs, and the hoard goes with it. Beyond the first avenue something guards the hoard. The next morning another one starts its round.',
    'With a radio set, the MAP shows the block where it works. Once you have seen it, the mark is where you saw it last.']],
  ['Hunts', ['In every district one machine has a name and habits of its own. QUEST shows the hunt, and the MAP a circle to search. Scratches, a torn door, a gutted machine: three traces, and each makes the circle smaller. After the third you know where it lives.',
    'Each hunts in its own way: one walks only at night, one waits in the dark, one calls for help, one carries a brood, one runs when hurt. They are tough. Lay mines and turrets at the lair before you wake it.',
    'Each leaves one gun attachment that exists nowhere else. GEAR, a gun: put it on there. A second one for the same place replaces the first.']],
  ['The Spire', ['A tower in Glass mile with a red light on its mast. Stairs change sides, so you cross every floor. Where they are gone: a balcony ladder on floor 4, a ledge along the north windows on floor 7, the lift shaft on floor 9, a balcony ladder on floor 13.',
    'Floors 5 and 10 open only from above. The viewer on the roof puts patrols, the gleaner and the convoy on your map for a day, and metro entrances and smoke for good.',
    'Canopy: jump from high up, press jump again in the air. It flies where you look; push the stick to go faster, pull it to slow down. One lies on the roof, or make it at a workbench.']],
  ['Metro', ['Stairs with a red M sign lead down to one line under the whole city, a station for each district. The listeners down there hardly see, but hear nearly twice as well as anything above. They do notice a lamp. Crouch and go slowly.',
    'Each platform has a breaker at one end, under a red light. Throw it — it is loud — and the lights come back and the service room opens.',
    'The railcar runs between neighbouring stations that both have power: stand on it and pull the lever at the end you want to go to. Everything in the tunnel hears it, and it runs over what stands in the way.']],
  ['Special blocks', ['Five blocks of the city are built differently; they carry a letter on the MAP — tap it. City park: green cover, hardly a wall. Covered bazaar: rows under one roof, tins and glass underfoot. Car park: three dark decks, a ladder on the west side. Container yard: ladders and planks over the stacks. Assembly line: moving belts and moving cover.',
    'Rooftops: in many blocks planks join two or three flat roofs. A rusty ladder on a wall leads up; at the other end a rope hangs down. Walk into a ladder to climb, away from it to go down; in a headset you can also climb it hand over hand. There are crates on top. Patrols do not look up — drones do.',
    'Some flats tell how it ended for the people in them. Take the letter: QUEST keeps it. Some letters lead to another flat in the same house, where the rest is hidden; the map marks it.']],
  ['Crows, dog, street', ['Crows sit in yards and on roofs and take off when anyone walks close. If you startled them, machines come to look. If you did not, something else is walking there. Crouched, you get much closer.',
    'From the second day a stray dog keeps near you. It lets nobody standing come close. Drop food — a can, crackers, pasta — and step back. Feed it on two different days and it follows you outdoors: it growls and turns to a machine you have not seen yet. In a fight it runs and comes back later. Without food for four days it leaves.',
    'Every few hours something happens in the next block; an ! on the map shows where. Two machines repair a third: stop them, or there will be three. Someone is stuck on a garage roof: clear the machines below and come closer. A small drone comes down: take its load before the patrol does. An alarm rings: every machine goes there — and leaves where it was. You can always walk past.']],
  ['Tools and wear', ['The hammer builds, mends and breaks furniture up. The crowbar dismantles cleanly. Both sit in the bag; the wheel or keys 6 and 7 put them in your hand.',
    'The crossbow loads by hand, like the bow: left hand behind your shoulder, grip an arrow, put it on the string and pull back until it clicks. Loaded, it stays loaded; dots show where the arrow will go. On the screen: R or a click loads, the right button aims.',
    'Knives, bats and bows wear with every blow and shot. Below a quarter they hit weaker; worn out, they are useless until repaired at a workbench.',
    'Tools wear too. A worn-out tool breaks for good, so mend it at the bench before that — or carry a spare.',
    'What you find is already used. What you make at the bench is new.',
    'A breaker (BUILD, in a shelter) takes weapons, armour, tools, rounds and grenades apart: about half of the materials comes back, less from worn things. What you do not need at all, DESTROY in the bag — it takes two presses and cannot be undone. With a crate open, DESTROY… does the same for whole stacks.',
    'Epic and legendary weapons — found or made — carry a property, legendary ones two: piercing (one class of armour more), keen, leeching, surgical, shorting, returning arrows and more. GEAR lists them; they stay with the weapon in a crate or the bag.']],
  ['Machines', ['Crawlers live in yards and flats. Any machine that followed you to your floor will batter your door: a barred door holds for a dozen blows, a bare one for none.',
    'Drones go for the windows: a shield holds a dozen pecks. What breaks can be mended with a hammer — a nail a blow.',
    'A machine that saw you go in comes in after you: up the stairs and through shut doors. A flat door holds a few blows, the entrance door twice that — it buys seconds, not safety.',
    'A window is a way out. A blow or a shot breaks the glass — loudly; then jump at the sill (Space, A in a headset) and you are through. A drop from the second floor is a bruise, from the third a third of your health, from the fifth most of it — look for a balcony or a canopy below.',
    'Lose it and keep still: it looks into the two nearest rooms and leaves. Walk, and it follows the sound of your steps. Sentries shoot through glass. The eye at the top of your view opens while something is looking.',
    'A blade on a machine that has not noticed you cuts three times as deep.',
    'Melee against armour: a steel blade goes through class 1, a sledgehammer (blueprint in the Glass mile) through class 2, a tungsten cleaver (Foundry row) through class 3. Arrows too: plain ones are class 0; steel-tipped (anvil) class 1; cored, tungsten and penetrator arrows go with the blueprints of the rounds of that class. GEAR or R chooses which the bow shoots. Strike the power cell on the back — a machine that loses it stands still for three seconds.']],
  ['Fighting back', ['A cargo drone comes down a block away once you can fight or build: a blue beam, a ◆ on the map. Its boards, nails and supplies are guarded. Take them and another falls the next morning — further out, better guarded.',
    'Spike trap, on the BUILD page: boards and nails laid on any floor or ground — no shelter, no hammer. A machine that steps on it is hurt and stalls for three seconds. It holds three machines.',
    'Explosives, on the BUILD page too. A tripwire goes between two walls; a mine lies on the ground; a remote charge sticks to anything, a machine included. Take the detonator from the wheel (T on a screen) and pull the trigger: every charge goes at once. Blasts set each other off, blow doors, locks and safes — and hurt you.',
    'A decoy chirps for forty seconds and calls machines within 24 metres. An EMP plate stops a whole group for five seconds, whatever its armour. Decoy, plate, charge — in that order — is an ambush.',
    'Turrets, by blueprint: a machine-gun one takes 9 mm and rifle rounds and is as good as they are — it holds fire at armour two classes over; an arc one strikes three machines within five metres, whatever they wear, and runs on battery packs. F or a grip loads it, and again swaps the rounds. A hammer mends it for iron, a crowbar takes it down. Machines come for the noise — stand somewhere else.',
    'By hand, on the CRAFT page: a nail club from two boards and four nails; a firebomb from glass, cloth and glue. Thrown, it burns everything within three metres — you too.',
    'Wrecked machines leave scrap, nails and rounds. Opening drawers and doors is silent; running, blows, breaking glass and shots are not.',
    'The green line under the task counts the things left in the place you stand in.']],
  ['Old market', ['North of the avenue with the barriers lies the Old market. Its machines are class 1 — armoured: lead rounds, arrows and a kitchen knife do a fifth of their damage. Jacketed rounds, a slug, a steel blade go through.',
    'Buildings there have signs: a police station, gun shops, hardware stores, pharmacies, warehouses, hotels, diners. The MAP shows them; tap one and it becomes your goal — the beam and the wrist arrow lead to its door.',
    'What is worth the trip lies behind a steel door or in a safe. The key hangs in the other room of the same building; the code of a safe is on a note there. Blueprints — in the safe or on the office desk.',
    'A blueprint opens recipes for good. CRAFT shows the ones you lack with a question mark and tells which kind of building to search.',
    'Wardens patrol the streets and shoot; hunters are fast; android guards stand inside the station and the gun shops.',
    'A warden does not batter a door — it sets a charge. It beeps for two seconds: get three metres away or behind a wall, or the blast will hurt and daze you. A wooden door bar goes in one blast; steel plating (BUILD) holds three.']],
  ['The Hub', ['Beyond the fourth avenue lies the Hub — the city centre, rebuilt by machines. Class 4: sentinels shoot in bursts and blow doors; lancers run in pairs. Only rifle penetrators go through; tungsten does a fifth.',
    'Penetrators come off the press by a blueprint — Hollis has the pattern, and relay depots keep one in a sealed store. They need machine steel: assembly halls, or off the sentinels. A shelter here needs armour plating.',
    'The Node stands in the middle: eight floors of flats with a guard on every other one, and five cores on five floors. While the Hub director stands on the plaza in front, a shield holds over the cores. Take the director first.',
    'Each broken core makes the Hub call for help — three waves from the streets, the next when the last is down or in under a minute. Leave and the assault ends; broken cores stay broken. The last core ends the story.']],
  ['Guns', ['Firearms are only found. Each has a grade — common, good, excellent, epic, legendary — and the better ones a property or two. The same shelf always holds the same gun.',
    'Every shot wears the gun and fouls it. A fouled gun jams: rack it and go on. Cloth cleans it (GEAR). Worn out, it needs gun parts at a workbench — parts come from stripping guns you do not need.',
    'Rounds: lead is class 0, jacketed is class 1. A shotgun takes buckshot or a slug. GEAR switches what a gun loads. Casings fall into your pocket; an ammo press turns casings, lead, powder and primers into rounds.',
    'A grenade launcher lies in the armory of the police station, another in the store of a foundry. One round at a time: frag for a crowd (class 1), HEAT for one thick hide (class 3), EMP to stop a group. A grenade arms after five metres; nearer it only knocks. Hold it with both hands (right button on a screen) and you see where it lands. R, or breaking it open while loaded, takes the next kind.',
    'At an anvil, by blueprint: suppressor, scope, laser, extended magazine — fitted and removed in GEAR — and three steps of tuning.',
    'Headset: long guns steady with the other hand on the fore-end. A shotgun is pumped, a rifle bolt is worked by hand; shells and loose rounds go in one handful from behind the shoulder.']],
  ['Locks', ['A locked door opens three ways. The key — quiet. Lockpicks, made at a workbench — quiet: in the headset hold the grip on the lock and roll your wrist slowly. The dial over the lock shows where you have been: blue is cold, orange is close, green is the pin — pull the trigger there. A miss bends the pick; the bar under the pins shows how much it has left. On the screen press F when the mark stands on green.',
    'A miss may snap the pick. Better locks have more pins and a narrower touch.',
    'A crowbar — loud: every blow is heard for twenty metres, and the best locks do not give at all.',
    'A safe opens only with its code.']],
  ['Quests', ['The QUEST tab holds everything there is to do: the story, jobs from people, requests on the radio, letters that lead somewhere, and what is happening in the street right now.',
    'Pick one on the left: the steps, who asked and how far it is are on the right. MAKE IT MY GOAL turns the beam, the wrist arrow and the line on the display to it; STOP FOLLOWING lets the game choose again. A building tapped on the MAP can be a goal too — the last choice counts.',
    'Green means done: go back for the reward. PEOPLE shows whom you know and who has work, JOURNAL keeps letters and stories.']],
  ['People', ['A few people are still alive. Their signs: smoke over a roof, a white ring painted by an entrance, a warm light between the boards at night. Walk in and they speak first.',
    'They talk in cards: pick an answer. They ask for work — bring things, find one thing in a certain building, clear a yard, blow something up — one job at a time. QUEST lists the jobs with everything else there is to do.',
    'Work is paid once: a good gun, a blueprint, a mark on the map, or a name — who else is out there. Each also trades a little every day.',
    'A radio set at home (somebody has to teach you to build it) brings requests from people you never meet, and warns of convoys.',
    'Some days after two a convoy crosses the city along one of the avenues: machines of that district around a slow, unarmed hauler. Shoot a track and the hauler stands for good; blow the cargo and it takes the escort with it, but only a third is left. Stop it and the escort circles and searches, while the leader — the antenna, in front — calls backup. Mines, charges and an EMP plate do what a rifle cannot.',
    'From the Old market on, each district has a comm node — a mast with a red light — and a machine depot under a steel roof. Only explosives break them. No comm node: for two days nobody in the district answers a call for backup. No depot (three charging posts): the next convoy goes out at half strength. The district answers with more patrols for a day, and later repairs both. Stand next to a working comm node to learn the day and the avenue of the next convoy.',
    'Screen: look at a person and press F. Headset: reach out and grip their shoulder.']],
  ['Controls', ['Headset: left stick walks — press it in to run — right stick turns, A jumps. X — menu (grip on it and move the hand to carry it: aside, up, down, push or pull for farther or nearer), an empty hand at your forehead and the trigger — flashlight, headlamp or night vision, hold B — wheel: tilt the hand to an icon (walking is fine), let go of B; rest on the arrow to reach the second ring. A short B swaps between the last two things you took. WHEEL in the menu sets what lies where. The bow: an arrow from behind the shoulder, to the string, pull, let go. Trigger — shoot, throw, set a project in place, press in the menu. Grip — handles, things, edges, and things you built.',
    'Reloading in the headset: grip on the gun hand drops the magazine; the free hand takes a new one from behind the shoulder and brings it to the bottom of the grip — the slide closes by itself. After a jam, grab the slide and pull it. A line at the top says the next step. Anything you hold is put away behind the shoulder. Held things and weapons do not pass through walls.',
    'Screen: Shift — run, Alt — walk quietly, C — crouch. E — menu, Q — flashlight, 1–5 — weapons, 6 — hammer, 7 — crowbar, G — throwable, X — empty hands or cancel a project, B — the last project again, N — eat or drink, H — treat wounds, F or click — use.',
    'To use a bed, a crate, a bench, a stove or a collector, look at it and press F — or reach out and grip it.']],
];

export class Menu {
  constructor(scene, game) {
    this.game = game;
    this.p = panel(PW, PH, W, H, { mips: false });
    this.p.mesh.visible = false;
    this.p.mesh.material.side = THREE.DoubleSide;
    scene.add(this.p.mesh);
    this.open = false;
    this.tab = 'bag'; this.filter = 'all'; this.sel = -1; this.gsel = -1; this.wsel = null; this.block = false;
    this.bsel = 'shield'; this.rsel = 0; this.page = 1; this.crate = null; this.sure = false;
    this.armed = null; this.killing = false; this.xsel = null;      // подтверждение (twice), ящик в режиме уничтожения, вещь на разборочном станке
    this.scroll = {};      // сдвиг длинных списков: ключ списка → первая видимая строка (scrolled, scrollBy)
    this.station = 'hand'; this.msel = ''; this.gsure = false; this.qsel = 0; this.qview = 0; this.qtab = 'on'; this.jsel = '';      // WHEEL: выбранное место и кольцо
    this.zones = []; this.wheels = []; this.pans = []; this.drag = null; this.px = this.py = null; this.hover = null; this.dirty = true;
    this.mz = 1; this.mc = null; this.tsure = '';      // карта: во сколько раз приближена и её середина в мире; переход в убежище — подтвердить
    this.hit = null; this.spot = new THREE.Vector3();
    // точка луча на полотне
    this.dot = new THREE.Mesh(new THREE.CircleGeometry(0.006, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, fog: false, toneMapped: false }));
    this.dot.renderOrder = 950;
    this.dot.visible = false;
    this.p.mesh.add(this.dot);
    this.map = new MapView(this.p.mesh, { w: W, h: H, u: PW / W, cx: MCX, cy: MCY });
    this.drawKeys();
  }

  show(on) { this.open = on; this.map.show(false); this.p.mesh.visible = on; this.dirty = true; if (!on) { this.dot.visible = false; this.crate = null; this.sure = false; if (this.tab === 'talk') { this.tab = 'quest'; this.talk = null; } } }

  // Поставить меню: pos — где, eye — куда оно смотрит, k — во сколько раз крупнее (в шлеме оно висит дальше).
  // top — рисовать поверх всего (стена или мебель всё же ближе, чем меню может встать).
  place(pos, eye, k = 1, top = false) {
    const m = this.p.mesh;
    m.position.copy(pos); m.scale.setScalar(k); m.lookAt(eye); m.updateMatrixWorld();
    m.material.depthTest = !top; m.renderOrder = top ? 900 : 0;
    this.map.order(m.renderOrder, !top);
  }
  get size() { return [PW, PH]; }

  // Длинный список key из n строк, видно vis: первая видимая строка. Если не влезает — справа стрелки ▲ ▼
  // (x, y0 — верх списка, h — его высота) и полоса; крутят и колесом мыши, и правым стиком (scrollBy).
  // left — левый край списка: колесо крутит тот список, над которым указка (без left — последний длинный).
  scrolled(ctx, key, n, vis, x, y0, h, left = null) {
    const max = Math.max(0, n - vis);
    let s = Math.max(0, Math.min(max, this.scroll[key] || 0));
    this.scroll[key] = s;
    if (max) {
      this.listKey = key; this.listMax = max;
      if (left !== null) this.wheelAt(left, y0, x + 36 - left, h, (k) => { this.scroll[key] = Math.max(0, Math.min(max, (this.scroll[key] || 0) + k)); });
    } else if (left !== null) this.wheelAt(left, y0, x + 36 - left, h, () => {});      // короткий: колесо над ним не крутит соседний
    if (!max) return 0;
    this.button(x, y0, 36, 44, '▲', false, s > 0 ? () => { this.scroll[key] = Math.max(0, s - 3); } : null, `up-${key}`, 18);
    this.button(x, y0 + h - 44, 36, 44, '▼', false, s < max ? () => { this.scroll[key] = Math.min(max, s + 3); } : null, `dn-${key}`, 18);
    const th = h - 100, bh = Math.max(24, th * vis / n), by = y0 + 50 + (th - bh) * (s / max);
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; rr(ctx, x + 14, y0 + 50, 8, th, 4); ctx.fill();
    ctx.fillStyle = 'rgba(232,180,84,0.7)'; rr(ctx, x + 14, by, 8, bh, 4); ctx.fill();
    return s;
  }
  // Место, которое крутят колесом (и правым стиком), пока указка над ним: fn(k), k > 0 — вниз.
  // quiet — полотно от этого не меняется (карту двигает MapView).
  wheelAt(x, y, w, h, fn, quiet = false) { this.wheels.push({ x, y, w, h, fn, quiet }); }
  // Колесо или стик: то, что под указкой, а если под ней ничего — последний длинный список страницы.
  scrollBy(k) {
    const px = this.px, py = this.py, a = px === null ? null : this.wheels.find((q) => px >= q.x && px <= q.x + q.w && py >= q.y && py <= q.y + q.h);
    if (a) { a.fn(k); if (a.quiet) return; }
    else if (this.listKey) this.scroll[this.listKey] = Math.max(0, Math.min(this.listMax, (this.scroll[this.listKey] || 0) + k));
    else return;
    this.dirty = true;
  }

  // Луч указки (o, d в мире). press — нажали в этом кадре. Возвращает true, если луч на полотне.
  // held — курок (кнопка) держат: по месту, которое тащат (pans — карта), ведёт луч.
  point(o, d, press, held = false) {
    const m = this.p.mesh;
    _inv.copy(m.matrixWorld).invert();
    _o.copy(o).applyMatrix4(_inv); _d.copy(d).transformDirection(_inv);
    let z = null;
    this.hit = null; this.px = this.py = null;
    if (Math.abs(_d.z) > 1e-5) {
      const t = -_o.z / _d.z, x = _o.x + _d.x * t, y = _o.y + _d.y * t;
      if (t > 0 && t < 3 && Math.abs(x) <= PW / 2 && Math.abs(y) <= PH / 2) {
        this.dot.position.set(x, y, 0.002); this.dot.visible = true;
        this.hit = this.spot.set(x, y, 0).applyMatrix4(m.matrixWorld);      // куда упёрся луч — до этой точки рисуется указка
        const px = (x / PW + 0.5) * W, py = (0.5 - y / PH) * H;
        this.px = px; this.py = py;
        z = this.zones.find((q) => px >= q.x && px <= q.x + q.w && py >= q.y && py <= q.y + q.h) || (this.map.g.visible && this.map.hit(px, py)) || { id: '' };
        if (z.quiet && this.map.g.visible) this.map.hit(null);
      }
    }
    if (!z) this.dot.visible = false;
    if (!z && this.map.g.visible) this.map.hit(null);
    const id = z ? (z.quiet || this.map.spots.includes(z) ? '' : z.id) : null;      // над картой полотно не перерисовывается
    if (id !== this.hover) { this.hover = id; this.dirty = true; }
    if (press && z && z.fn) { z.fn(); if (!z.quiet) this.dirty = true; this.game.sfx.click(); }
    // перетаскивание: нажали над картой мимо меток — пока держат, карта едет за лучом
    else if (press && this.px !== null) {
      const a = this.pans.find((q) => this.px >= q.x && this.px <= q.x + q.w && this.py >= q.y && this.py <= q.y + q.h);
      this.drag = a ? { x: this.px, y: this.py, key: a.key } : null;
    }
    if (this.drag && (!held || this.px === null)) this.drag = null;
    else if (this.drag && !press) {
      const a = this.pans.find((q) => q.key === this.drag.key), dx = this.px - this.drag.x, dy = this.py - this.drag.y;
      if (a && (dx || dy)) { a.fn(dx, dy); if (!a.quiet) this.dirty = true; }
      this.drag.x = this.px; this.drag.y = this.py;
    }
    return !!z;
  }

  update() {
    if (!this.open) return;
    if (!this.dirty) { if (this.map.g.visible && this.map.settled(!!this.drag)) this.drawMarks(); return; }
    this.dirty = false;
    this.map.show(this.tab === 'map' && !this.block);
    const { ctx, tex } = this.p;
    this.zones.length = 0; this.wheels.length = 0; this.pans.length = 0; this.listKey = null;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(14,18,24,0.94)'; rr(ctx, 0, 0, W, H, 26); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 2; rr(ctx, 1, 1, W - 2, H - 2, 26); ctx.stroke();
    ctx.textBaseline = 'middle';
    // вкладки — значки; имя только на выбранной, у остальных — подсказкой под лучом (tip, рисуется поверх всего)
    let nx = 28, tip = null;
    for (const [id, label] of TABS) {
      const on = this.tab === id || (id === 'quest' && this.tab === 'talk'), w = on ? TAB_ON : TAB_W, hot = this.hover === `tab-${id}`;
      ctx.fillStyle = on ? 'rgba(232,180,84,0.95)' : hot ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.09)';
      rr(ctx, nx, 24, w, 56, 12); ctx.fill();
      tabIcon(ctx, id, nx + (on ? 10 : (w - 42) / 2), 31, 42, on);
      if (on) { ctx.fillStyle = '#1a1408'; ctx.font = `800 19px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(label, nx + 60, 53, w - 70); }
      else if (hot) tip = { text: label, x: nx + w / 2, y: 78 };
      this.zones.push({ x: nx, y: 24, w, h: 56, id: `tab-${id}`, fn: () => { this.tab = id; this.sure = false; this.gsure = false; this.armed = null; this.killing = false; if (id !== 'talk') this.talk = null; } });
      nx += w + 8;
    }
    this.tip = tip;
    this.button(W - 28 - 56, 24, 56, 56, '×', false, () => this.game.toggleMenu(), 'close');
    const t = this.tab;
    if (t === 'bag') this.drawBag(ctx); else if (t === 'gear') this.drawGear(ctx); else if (t === 'home') this.drawHome(ctx); else if (t === 'build') this.drawBuild(ctx);
    else if (t === 'quest') this.drawQuest(ctx); else if (t === 'talk') this.drawTalk(ctx);
    else if (t === 'craft') this.drawCraft(ctx); else if (t === 'guide') this.drawGuide(ctx); else if (t === 'quick') this.drawQuick(ctx); else if (t === 'skills') this.drawSkills(ctx); else if (this.block) this.drawBlock(ctx); else this.drawDistrict(ctx);
    if (this.tip) {
      // подсказка под лучом: имя вкладки, плитки WHEEL; sub — вторая строка помельче
      const { text, sub, x: cx, y: ty0 } = this.tip;
      ctx.font = `700 18px ${FONT}`; let tw = ctx.measureText(text).width;
      if (sub) { ctx.font = `500 15px ${FONT}`; tw = Math.max(tw, Math.min(420, ctx.measureText(sub).width)); }
      tw += 24;
      const th = sub ? 52 : 30, tx = Math.max(12, Math.min(W - tw - 12, cx - tw / 2)), ty = ty0 + th > H - 8 ? ty0 - th - 8 : ty0;
      ctx.fillStyle = 'rgba(232,180,84,0.97)'; rr(ctx, tx, ty, tw, th, 8); ctx.fill();
      ctx.fillStyle = '#1a1408'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 18px ${FONT}`; ctx.fillText(text, tx + tw / 2, ty + 16, tw - 16);
      if (sub) { ctx.font = `500 15px ${FONT}`; ctx.fillText(sub, tx + tw / 2, ty + 38, tw - 16); }
    }
    tex.needsUpdate = true;
  }

  // Необратимое — со второго нажатия: первое взводит (key — что именно), второе в течение 4 с делает fn.
  twice(key, fn) {
    const t = performance.now();
    if (this.armed && this.armed.key === key && t - this.armed.t < 4000) { this.armed = null; fn(); } else this.armed = { key, t };
  }
  isArmed(key) { return !!this.armed && this.armed.key === key && performance.now() - this.armed.t < 4000; }
  // Кнопка «насовсем»: красноватая, взведённая — красная.
  doom(x, y, w, h, label, sure, key, fn, id, size) {
    const { ctx } = this.p, on = this.isArmed(key), hot = this.hover === id;
    ctx.fillStyle = on ? 'rgba(200,60,45,0.95)' : hot ? 'rgba(200,60,45,0.5)' : 'rgba(200,60,45,0.25)';
    rr(ctx, x, y, w, h, 12); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = `700 ${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(on ? sure : label, x + w / 2, y + h / 2 + 1, w - 12);
    ctx.textAlign = 'left';
    this.zones.push({ x, y, w, h, id, fn: () => this.twice(key, fn) });
  }

  button(x, y, w, h, label, active, fn, id, size = 26) {
    const { ctx } = this.p, hot = this.hover === id;
    ctx.fillStyle = active ? 'rgba(232,180,84,0.9)' : hot ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.09)';
    rr(ctx, x, y, w, h, 12); ctx.fill();
    ctx.fillStyle = active ? '#1a1408' : '#ffffff'; ctx.font = `700 ${size}px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillText(label, x + w / 2, y + h / 2 + 1, w - 12);
    if (fn) this.zones.push({ x, y, w, h, id, fn });
  }

  // Значок вещи: её объёмная модель (icons.js), вписанная в квадрат size.
  icon(ctx, id, cx, cy, size) {
    const s = size * 1.15;
    ctx.drawImage(iconOf(id), cx - s / 2, cy - s / 2, s, s);
  }

  drawBag(ctx) {
    const bag = this.game.bag;
    if (!this.crate) this.killing = false;
    let x = 28;
    for (const [g, label] of GROUPS) {
      const w = g === 'mat' ? 130 : 80;
      this.button(x, 98, w, 44, label, this.filter === g, () => { this.filter = g; this.sel = -1; }, `f-${g}`, 18);
      x += w + 8;
    }
    const cells = bag.cells, { cell: CS, gap, rows, vis } = bagGrid(bag.size, !!this.crate), k = CS / CELL, cols = COLS;
    const sr = this.scrolled(ctx, 'bag', rows, vis, GX + cols * (CS + gap), GY, vis * (CS + gap) - gap, GX);      // первый видимый ряд
    for (let i = sr * cols; i < Math.min(bag.size, (sr + vis) * cols); i++) {
      const cx = GX + (i % cols) * (CS + gap), cy = GY + (Math.floor(i / cols) - sr) * (CS + gap), c = cells[i], id = `c${i}`;
      const dim = c && this.filter !== 'all' && ITEMS[c.id].group !== this.filter;
      ctx.fillStyle = this.sel === i ? 'rgba(232,180,84,0.35)' : this.hover === id ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.07)';
      rr(ctx, cx, cy, CS, CS, 10 * k); ctx.fill();
      if (!c) continue;
      if (this.killing) this.doomed(ctx, `c${i}${c.id}`, cx, cy, CS);
      ctx.globalAlpha = dim ? 0.25 : 1;
      if (gradeOf(c) >= 0) { ctx.strokeStyle = GRADES[gradeOf(c)].color; ctx.lineWidth = 2; rr(ctx, cx + 1, cy + 1, CS - 2, CS - 2, 10 * k); ctx.stroke(); }
      this.icon(ctx, c.id, cx + CS / 2, cy + CS / 2 - 10 * k, 58 * k);
      ctx.fillStyle = '#ffffff'; ctx.font = `600 15px ${FONT}`; ctx.textAlign = 'center';
      ctx.fillText(ITEMS[c.id].name, cx + CS / 2, cy + CS - 14 * k, CS - 8);
      if (c.n > 1) { ctx.font = `700 20px ${FONT}`; ctx.textAlign = 'right'; ctx.fillText(String(c.n), cx + CS - 8, cy + 16); }
      { const k = cellCond(c, this.game, cells.findIndex((x) => x && x.id === c.id) === i); if (k !== null) condBar(ctx, k, cx + 8, cy + CS - 7, CS - 16); }
      ctx.globalAlpha = 1;
      this.zones.push({ x: cx, y: cy, w: CS, h: CS, id, fn: () => { if (this.crate && this.killing) this.kill(bag, i, 'c'); else if (this.crate) this.move(bag, i, this.game.home.crateBag(this.crate)); else this.sel = this.sel === i ? -1 : i; } });
    }
    // справа — открытый ящик или выбранная вещь
    const rx = 616, c = this.sel >= 0 ? cells[this.sel] : null;
    ctx.textAlign = 'left';
    if (this.crate) this.drawCrate(ctx, rx);
    else if (c && WEAPONS[c.id]) this.drawBagWeapon(ctx, rx, c);
    else if (c && isWear(c.id)) this.drawWear(ctx, rx, { id: c.id, q: (c.g && c.g.q) || 0, wear: (c.g && c.g.wear) || 0 }, 'bag');
    else if (c) {
      const it = ITEMS[c.id];
      ctx.fillStyle = 'rgba(255,255,255,0.06)'; rr(ctx, rx, GY, 356, 150, 12); ctx.fill();
      this.icon(ctx, c.id, rx + 178, GY + 75, 120);
      ctx.fillStyle = '#ffffff'; ctx.font = `700 28px ${FONT}`; ctx.fillText(`${it.name}${c.n > 1 ? ` ×${c.n}` : ''}`, rx, GY + 186, 356);
      ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `400 19px ${FONT}`;
      let ty = this.wrap(ctx, it.about, rx, GY + 222, 356, 25);
      { // состояние — в рамке с картинкой: шкала и проценты (у инструмента — тот, что в работе; запасные новые)
        const first = cells.findIndex((x) => x && x.id === c.id) === this.sel, k = cellCond(c, this.game, first);
        if (k !== null) {
          ctx.textAlign = 'left'; ctx.fillStyle = k > 0.5 ? '#8fd08a' : k > 0.25 ? '#e8b454' : '#e8876a'; ctx.font = `700 17px ${FONT}`;
          ctx.fillText(`Condition ${Math.ceil(k * 100)}%${TOOLS[c.id] ? (first ? ' · the one in use' : ' · a spare') : ''}`, rx + 14, GY + 22, 330);
          condBar(ctx, k, rx + 14, GY + 134, 328);
        }
      }
      ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = `400 16px ${FONT}`;
      for (const line of whereFrom(c.id)) { if (ty > GY + 290) break; ty = this.wrap(ctx, line, rx, ty + 4, 356, 20); }
      if (FOOD[c.id]) this.button(rx, GY + 384, 356, 54, FOOD[c.id].food > 0 ? 'EAT' : 'DRINK', false, () => this.game.eat(c.id), 'use', 22);
      else if (c.id === 'hammer' || c.id === 'crowbar') this.button(rx, GY + 384, 356, 54, 'TAKE IN HAND', false, () => { if (this.game.arms.selectTool(c.id)) this.game.toggleMenu(); }, 'use', 22);
      else if (HEAL[c.id]) this.button(rx, GY + 384, 356, 54, 'USE', false, () => { if (this.game.arms.useHeal(c.id)) this.game.toggleMenu(); }, 'use', 22);
      else if (THROWN[c.id]) this.button(rx, GY + 384, 356, 54, 'TAKE IN HAND TO THROW', false, () => { this.game.arms.throwId = c.id; this.game.arms.select(5); this.game.toggleMenu(); }, 'use', 22);
      this.button(rx, GY + 318, 170, 54, 'DROP 1', false, () => this.game.dropCell(this.sel, 1), 'drop1', 22);
      this.button(rx + 186, GY + 318, 170, 54, 'DROP ALL', false, () => this.game.dropCell(this.sel, c.n), 'dropall', 22);
      // насовсем: одну или всю стопку
      const kill = (n) => { this.game.destroyCell(bag, this.sel, n); if (!bag.cells[this.sel]) this.sel = -1; };
      if (c.n > 1) this.doom(rx, GY + 450, 170, 46, 'DESTROY 1', 'REALLY?', `one${this.sel}${c.id}`, () => kill(1), 'kill1', 19);
      this.doom(c.n > 1 ? rx + 186 : rx, GY + 450, c.n > 1 ? 170 : 356, 46, c.n > 1 ? `DESTROY ALL ${c.n}` : 'DESTROY', 'REALLY?', `all${this.sel}${c.id}`, () => kill(Infinity), 'killall', 19);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = `400 20px ${FONT}`;
      this.wrap(ctx, 'Point at a thing in the bag to see what it is for. What you drop stays on the floor where you stood; what you destroy is gone. A breaker (BUILD) gives back a part of what a thing was made of.', rx, GY + 24, 356, 27);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = `600 22px ${FONT}`; ctx.textAlign = 'left';
    ctx.fillText(`Cells ${bag.used()} / ${bag.size}`, GX, H - 36);
  }

  // Оружие в рюкзаке: имя цветом грейда, всё, что о нём известно (урон, класс, износ, свойства), и действия.
  drawBagWeapon(ctx, rx, c) {
    const g = this.game, a = g.arms, id = c.id, w = WEAPONS[id], gun = w.kind === 'gun';
    const q = gun ? (c.g && c.g.id ? c.g : { ...plainGun(id), ...(c.g || {}) }) : null;
    const gr = GRADES[gun ? q.g || 0 : (c.g && c.g.q) || 0], fx = (gun ? q.fx : c.g && c.g.fx) || [];
    ctx.fillStyle = 'rgba(255,255,255,0.06)'; rr(ctx, rx, GY, 356, 84, 12); ctx.fill();
    ctx.strokeStyle = gr.color; ctx.lineWidth = 2; rr(ctx, rx + 1, GY + 1, 354, 82, 12); ctx.stroke();
    this.icon(ctx, id, rx + 50, GY + 42, 70);
    ctx.textAlign = 'left'; ctx.fillStyle = gr.color; ctx.font = `700 23px ${FONT}`; ctx.fillText(gr.name, rx + 104, GY + 26, 244);
    ctx.fillStyle = '#ffffff'; ctx.font = `700 25px ${FONT}`; ctx.fillText(ITEMS[id].name, rx + 104, GY + 56, 244);
    let rows, cnd;
    if (gun) {
      const S = gunStats(q), card = gunCard(q);
      cnd = weaponCond(c, g);
      rows = [card.rows[0], `Heard at ${Math.round(S.noise)} m · ${S.pen ? `pierces class ${S.pen}` : 'class 0'}${q.t ? ` · tuned ${q.t}/${TUNE.max}` : ''}`, ...card.rows.slice(2).filter((r) => !fxRows(fx).includes(r))];
      if (q.a && q.a.length) rows.push(`Fitted: ${q.a.map((x) => ITEMS[x].name.toLowerCase()).join(', ')}`);
    } else {
      const qq = (c.g && c.g.q) || 0, dur = w.dur * g.mods.dur * GRADES[qq].dur;
      cnd = weaponCond(c, g);
      rows = weaponStats(id, { q: qq, dur, mods: g.mods, fx, arrow: w.kind === 'bow' || w.kind === 'xbow' ? a.arrowAm() : null });
    }
    this.bar(ctx, rx, GY + 100, 356, 'Condition', cnd * 100, '#8fd08a');
    ctx.fillStyle = 'rgba(255,255,255,0.78)'; ctx.font = `400 15px ${FONT}`;
    let y = GY + 132;
    for (const r of rows) { if (y > GY + 360) break; y = this.wrap(ctx, r, rx, y, 356, 19) + 2; }
    // свойства эпического и легендарного — цветом грейда
    ctx.fillStyle = gr.color; ctx.font = `600 15px ${FONT}`;
    for (const r of fxRows(fx)) { if (y > GY + 360) break; y = this.wrap(ctx, r, rx, y, 356, 19) + 2; }
    // внизу: DROP слева, справа — на место или обмен (столбиком, до трёх)
    this.button(rx, GY + 380, 104, 50, 'DROP', false, () => g.dropCell(this.sel, 1), 'drop1', 19);
    this.doom(rx, GY + 438, 104, 50, 'DESTROY', 'REALLY?', `all${this.sel}${id}`, () => { g.destroyCell(g.bag, this.sel); this.sel = -1; }, 'killall', 17);
    if (a.hasRoom(id)) this.button(rx + 112, GY + 380, 244, 50, 'TO A WEAPON PLACE', false, () => g.unbagWeapon(this.sel) && (this.sel = -1), 'use', 18);
    else {
      // места этого вида заняты — обмен: выбранное на место, то, что там, — в рюкзак
      const own = [0, 1, 2, 3, 4].filter((k) => a.slots[k] && SLOTS[k] === w.slot);
      own.forEach((k, j) => {
        const nm = `${WEAPONS[a.slots[k]].kind === 'gun' ? '' : `${GRADES[a.q[k]].name} `}${ITEMS[a.slots[k]].name}`;
        this.button(rx + 112, GY + 380 + j * 38, 244, 34, `SWAP WITH ${k + 1} · ${nm}`, false, () => g.unbagWeapon(this.sel, k) && (this.sel = -1), `swap-${k}`, 14);
      });
    }
  }

  // Надеваемое: в сумке (from 'bag' — надеть) или надетое ('worn' — снять). it — { id, q, wear } или null (место пусто).
  drawWear(ctx, rx, it, from, sl = null) {
    const g = this.game;
    ctx.textAlign = 'left';
    if (!it) {
      ctx.fillStyle = '#ffffff'; ctx.font = `700 28px ${FONT}`; ctx.fillText(`${SLOT_NAME[sl]} — empty`, rx, 128, 356);
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = `400 19px ${FONT}`;
      const what = { head: 'A headlamp lights where you look and leaves both hands free; night vision goggles, made later from Hub steel, show the dark in green without any light for machines to see.', body: 'A vest takes part of every shot, blow and blast, and wears out doing it: padded, then a plate carrier, then heavy plates. Repaired at the bench or the anvil.', back: 'A backpack gives more cells: a sack sewn by hand, then a backpack, a hiking pack and a welded frame pack. The better the grade, the more it holds.' }[sl];
      this.wrap(ctx, `${what} Made in CRAFT; what is made goes on at once if this place is free.`, rx, 168, 356, 25);
      return;
    }
    const gr = GRADES[it.q], W = WEAR[it.id];
    ctx.fillStyle = 'rgba(255,255,255,0.06)'; rr(ctx, rx, 96, 356, 120, 12); ctx.fill();
    this.icon(ctx, it.id, rx + 178, 156, 100);
    ctx.fillStyle = gr.color; ctx.font = `700 26px ${FONT}`; ctx.fillText(`${it.q ? `${gr.name} ` : ''}${ITEMS[it.id].name}`, rx, 242, 356);
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = `500 16px ${FONT}`; ctx.fillText(`${gr.name} · ${SLOT_NAME[W.slot].toLowerCase()}${from === 'worn' ? ' · worn' : ''}`, rx, 268, 356);
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `400 17px ${FONT}`;
    let y = this.wrap(ctx, ITEMS[it.id].about, rx, 296, 356, 22) + 4;
    if (W.dur) { this.bar(ctx, rx, y, 356, 'Condition', wearCond(it) * 100, '#8fd08a'); y += 34; }
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = `400 16px ${FONT}`;
    for (const r of wearRows(it)) y = this.wrap(ctx, r, rx, y, 356, 20) + 3;
    const by = Math.max(y + 8, 560), half = 174;
    if (from === 'bag') {
      const old = g.worn[W.slot];
      this.button(rx, by, half, 50, old ? 'SWAP' : 'PUT ON', false, () => { if (g.wearCell(this.sel)) this.sel = -1; }, 'wear-on', 19);
      this.button(rx + half + 8, by, half, 50, 'DROP', false, () => g.dropCell(this.sel, 1), 'drop1', 19);
      this.doom(rx, by + 58, 356, 44, 'DESTROY', 'REALLY DESTROY IT?', `all${this.sel}${it.id}`, () => { g.destroyCell(g.bag, this.sel); this.sel = -1; }, 'killall', 18);
    } else {
      this.button(rx, by, this.crate ? half : 356, 50, 'TAKE OFF', false, () => g.takeOff(sl), 'wear-off', 19);
      if (this.crate) this.button(rx + half + 8, by, half, 50, 'TO THE CRATE', false, () => g.takeOff(sl, this.crate), 'wear-crate', 17);
    }
  }

  wrap(ctx, text, x, y, w, lh) {
    let line = '';
    for (const word of text.split(' ')) {
      const t = line ? `${line} ${word}` : word;
      if (ctx.measureText(t).width > w && line) { ctx.fillText(line, x, y); y += lh; line = word; } else line = t;
    }
    if (line) { ctx.fillText(line, x, y); y += lh; }
    return y;      // где начинать следующую строку
  }

  // Переложить стопку из клетки i одной сумки в другую (сколько влезет).
  move(from, i, to) {
    const c = from.cells[i];
    if (!c || !to) return;
    if (isWear(c.id)) {
      // надеваемое — клеткой, со своим грейдом и износом
      if (to.putWeapon(c.id, c.g || { q: 0, wear: 0 }) < 0) { this.game.sfx.full(); this.game.hud.toast('No room there'); return; }
      from.takeAt(i, 1); this.sel = -1;
      return;
    }
    if (WEAPONS[c.id]) {
      // оружие — с его состоянием: из сумки в ящик — клеткой; из ящика — на своё место под оружие, а если места
      // заняты — клеткой в сумку
      const g = this.game;
      if (to !== g.bag) { if (to.putWeapon(c.id, c.g) < 0) { g.sfx.full(); g.hud.toast('No room there'); return; } from.takeAt(i, 1); this.sel = -1; return; }
      const slot = g.arms.give(c.id, c.g || null);
      if (slot >= 0) { from.takeAt(i, 1); g.sfx.equip?.(); g.hud.toast(`${ITEMS[c.id].name} — slot ${slot + 1}`, 2); return; }
      if (g.bag.putWeapon(c.id, c.g) >= 0) { from.takeAt(i, 1); g.hud.toast(`${ITEMS[c.id].name} — in the bag`, 2); return; }
      g.sfx.full(); g.hud.toast('No free weapon place and no room in the bag', 4);
      return;
    }
    const k = to.add(c.id, c.n);
    if (!k) { this.game.sfx.full(); this.game.hud.toast('No room there'); return; }
    from.takeAt(i, k);
    this.sel = -1;
  }

  // Между сумкой и ящиком — две кнопки-значка: сложить в ящик все материалы; сложить то, что в нём уже есть.
  drawPour(ctx, cb) {
    const g = this.game, bag = g.bag, x = 550, w = 58, have = new Set(cb.cells.filter(Boolean).map((c) => c.id));
    const list = [
      ['pour-mat', 'Stow all materials', 'everything from the MATERIALS filter goes into the crate', (id) => ITEMS[id].group === 'mat'],
      ['pour-same', 'Stow what is already there', 'only things the crate already holds; weapons and clothes stay', (id) => have.has(id)],
    ];
    list.forEach(([id, text, sub, want], i) => {
      const y = GY + 96 + i * 92, any = bag.cells.some((c) => c && pours(c.id) && want(c.id)), hot = this.hover === id;
      ctx.globalAlpha = any ? 1 : 0.35;
      ctx.fillStyle = hot ? 'rgba(232,180,84,0.5)' : 'rgba(232,180,84,0.2)'; rr(ctx, x, y, w, 78, 12); ctx.fill();
      ctx.strokeStyle = 'rgba(232,180,84,0.7)'; ctx.lineWidth = 2; rr(ctx, x + 1, y + 1, w - 2, 76, 11); ctx.stroke();
      const cx = x + w / 2;
      if (!i) { this.icon(ctx, 'wood', cx - 10, y + 24, 30); this.icon(ctx, 'iron', cx + 10, y + 30, 30); }
      else {
        // две одинаковые клетки и знак равенства
        ctx.fillStyle = '#ffffff';
        for (const u of [-1, 1]) { rr(ctx, cx + u * 16 - 8, y + 18, 16, 16, 4); ctx.fill(); }
        ctx.fillRect(cx - 5, y + 22, 10, 3); ctx.fillRect(cx - 5, y + 28, 10, 3);
      }
      // стрелка в сторону ящика
      ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(cx - 15, y + 59); ctx.lineTo(cx + 15, y + 59); ctx.moveTo(cx + 7, y + 51); ctx.lineTo(cx + 15, y + 59); ctx.lineTo(cx + 7, y + 67); ctx.stroke();
      ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; ctx.globalAlpha = 1;
      if (hot) this.tip = { text, sub, x: cx, y: y + 84 };
      this.zones.push({ x, y, w, h: 78, id, fn: () => {
        const { moved, left } = bag.pour(cb, want);
        if (moved) g.sfx.stow(); else g.sfx.full();
        g.hud.toast(moved ? `${moved} thing${moved === 1 ? '' : 's'} into the crate${left ? ` — no room for ${left}` : ''}` : left ? 'The crate is full' : i ? 'Nothing in the bag that the crate already holds' : 'No materials in the bag', 3);
        this.sel = -1;
      } });
    });
  }

  // Режим уничтожения при открытом ящике: стопка пропадает со второго нажатия; взведённая — красная.
  kill(bag, i, side) { const c = bag.cells[i]; if (c) this.twice(side + i + c.id, () => this.game.destroyCell(bag, i)); }
  doomed(ctx, key, x, y, s) { ctx.fillStyle = this.isArmed(key) ? 'rgba(200,60,45,0.85)' : 'rgba(200,60,45,0.18)'; rr(ctx, x, y, s, s, 8); ctx.fill(); }

  // Ящик убежища: сорок клеток, видно четыре ряда — дальше прокрутка; нажатие перекладывает стопку в сумку, нажатие
  // в сумке — в ящик.
  drawCrate(ctx, rx) {
    const cb = this.game.home.crateBag(this.crate), S = 62;
    if (!cb) { this.crate = null; return; }
    ctx.fillStyle = '#ffffff'; ctx.font = `700 26px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText(`Supply crate ${cb.used()} / ${cb.size}`, rx, GY - 26);
    const rows = Math.ceil(cb.size / 5), vis = 4, sr = this.scrolled(ctx, 'crate', rows, vis, rx + 5 * (S + 6), GY, vis * (S + 6) - 6, rx);
    for (let i = sr * 5; i < Math.min(cb.size, (sr + vis) * 5); i++) {
      const x = rx + (i % 5) * (S + 6), y = GY + (Math.floor(i / 5) - sr) * (S + 6), c = cb.cells[i], id = `k${i}`;
      ctx.fillStyle = this.hover === id ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.07)';
      rr(ctx, x, y, S, S, 8); ctx.fill();
      if (!c) continue;
      if (this.killing) this.doomed(ctx, `k${i}${c.id}`, x, y, S);
      if (gradeOf(c) >= 0) { ctx.strokeStyle = GRADES[gradeOf(c)].color; ctx.lineWidth = 2; rr(ctx, x + 1, y + 1, S - 2, S - 2, 8); ctx.stroke(); }
      this.icon(ctx, c.id, x + S / 2, y + S / 2, 40);
      if (c.n > 1) { ctx.fillStyle = '#ffffff'; ctx.font = `700 17px ${FONT}`; ctx.textAlign = 'right'; ctx.fillText(String(c.n), x + S - 5, y + 13); }
      { const k = cellCond(c, this.game, !this.game.bag.count(c.id) && cb.cells.findIndex((x) => x && x.id === c.id) === i); if (k !== null) condBar(ctx, k, x + 6, y + S - 8, S - 12); }
      this.zones.push({ x, y, w: S, h: S, id, fn: () => (this.killing ? this.kill(cb, i, 'k') : this.move(cb, i, this.game.bag)) });
    }
    const hc = this.hover && this.hover[0] === 'k' ? cb.cells[+this.hover.slice(1)] : this.hover && this.hover[0] === 'c' ? this.game.bag.cells[+this.hover.slice(1)] : null;
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff'; ctx.font = `600 22px ${FONT}`;
    if (hc) ctx.fillText(`${gradeOf(hc) > 0 || (WEAPONS[hc.id] && hc.g) ? `${GRADES[Math.max(0, gradeOf(hc))].name} ` : ''}${ITEMS[hc.id].name}${hc.n > 1 ? ` ×${hc.n}` : ''}${hc.g && hc.g.fx && hc.g.fx.length ? ` · ${fxNames(hc.g.fx).join(', ')}` : ''}`, rx, GY + 312, 356);
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = `400 18px ${FONT}`;
    this.wrap(ctx, this.killing ? 'Press a stack twice, here or in the bag, and it is gone for good. Nothing is left on the floor.' : 'Press a stack to move it across. Weapons go in from GEAR while the crate is open; pressed here, they return to their place. What lies in the crates counts for building and the benches.', rx, GY + 340, 356, 22);
    this.drawPour(ctx, cb);
    this.button(rx, GY + 438, 170, 50, this.killing ? 'DONE' : 'DESTROY…', this.killing, () => { this.killing = !this.killing; this.armed = null; }, 'crate-kill', 20);
    this.button(rx + 186, GY + 438, 170, 50, 'CLOSE', false, () => { this.crate = null; }, 'crate-x', 20);
  }

  // Снаряжение: пять мест под оружие. Два — под самодельное (нож, бита, лук), три — под огнестрельное.
  drawGear(ctx) {
    const g = this.game, arms = g.arms, bag = g.bag;
    for (let i = 0; i < 5; i++) {
      const id = arms.slots[i], y = 104 + i * 80, hid = `g${i}`, on = this.gsel === i;
      ctx.fillStyle = on ? 'rgba(232,180,84,0.35)' : this.hover === hid ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.07)';
      rr(ctx, 28, y, 560, 72, 12); ctx.fill();
      ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = `700 30px ${FONT}`; ctx.fillText(String(i + 1), 46, y + 37);
      if (id) {
        const w = WEAPONS[id], st = arms.st[i], gun = w.kind === 'gun';
        this.icon(ctx, id, 122, y + 36, 58);
        ctx.fillStyle = GRADES[gun ? st.g : arms.q[i]].color; ctx.font = `700 25px ${FONT}`; ctx.fillText(gun ? gunCard(st).title : `${arms.q[i] ? `${GRADES[arms.q[i]].name} ` : ''}${ITEMS[id].name}${arms.q[i] ? '' : ''}`, 176, y + 24, 300);
        ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `400 19px ${FONT}`;
        ctx.fillText(gun && w.lob ? `${st.ch ? 'loaded' : 'empty'} · ${bag.count(st.am)} ${ITEMS[st.am].name.toLowerCase()} · ${Math.ceil(gunCond(st) * 100)}%` : gun ? `${st.mag < 0 ? 'no magazine' : `${st.mag} loaded`}${st.ch ? ' + 1' : ''} · ${bag.count(st.am)} ${ITEMS[st.am].name.toLowerCase()} · ${Math.ceil(gunCond(st) * 100)}%${st.f > 0.5 ? ' · fouled' : ''}` : w.kind === 'bow' || w.kind === 'xbow' ? `${arms.arrowsLeft()} ${ITEMS[arms.arrowAm()].name.toLowerCase()} · class ${ARROWS[arms.arrowAm()].pen + arms.fxAt('pen', i)} · condition ${Math.ceil(arms.cond(i) * 100)}%` : `${w.noise ? 'loud blows' : 'silent'}${w.pen + arms.fxAt('pen', i) ? ` · class ${w.pen + arms.fxAt('pen', i)}` : ''} · condition ${Math.ceil(arms.cond(i) * 100)}%`, 176, y + 52, 400);
        if (arms.sel === i) { ctx.textAlign = 'right'; ctx.fillStyle = '#e8b454'; ctx.font = `700 18px ${FONT}`; ctx.fillText('IN HAND', 572, y + 20); }
        condBar(ctx, arms.cond(i), 96, y + 64, 476);
      } else { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.font = `400 22px ${FONT}`; ctx.fillText(SLOTS[i] === 'hand' ? 'empty — handmade weapon' : 'empty — firearm', 96, y + 37); }
      this.zones.push({ x: 28, y, w: 560, h: 72, id: hid, fn: () => { this.gsel = on ? -1 : i; this.wsel = null; this.gsure = false; } });
    }
    // надетое: голова, тело, спина — под оружием
    WEAR_SLOTS.forEach((sl, j) => {
      const it = g.worn[sl], x = 28 + j * 189, y = 508, hid = `w-${sl}`, on = this.wsel === sl;
      ctx.fillStyle = on ? 'rgba(232,180,84,0.35)' : this.hover === hid ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.07)';
      rr(ctx, x, y, 182, 64, 12); ctx.fill();
      ctx.textAlign = 'left';
      if (it) {
        this.icon(ctx, it.id, x + 32, y + 32, 46);
        ctx.fillStyle = GRADES[it.q].color; ctx.font = `700 17px ${FONT}`; ctx.fillText(ITEMS[it.id].name, x + 62, y + 22, 114);
        ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.font = `400 15px ${FONT}`;
        ctx.fillText(WEAR[it.id].cells ? `+${packCells(it)} cells` : WEAR[it.id].dur ? `${Math.ceil(wearCond(it) * 100)}%` : it.id === 'nvg' ? (g.nv ? 'on' : 'off') : g.lamp ? 'on' : 'off', x + 62, y + 46, 114);
      } else { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.font = `400 18px ${FONT}`; ctx.fillText(`${SLOT_NAME[sl]} — empty`, x + 14, y + 32, 160); }
      this.zones.push({ x, y, w: 182, h: 64, id: hid, fn: () => { this.wsel = on ? null : sl; this.gsel = -1; this.gsure = false; } });
    });
    // здоровье и перевязка — под местами
    const heal = Object.keys(HEAL).map((k) => `${ITEMS[k].name} ${bag.count(k)}`).join(' · ');
    ctx.fillStyle = '#ffffff'; ctx.font = `600 21px ${FONT}`; ctx.textAlign = 'left';
    ctx.fillText(`Health ${Math.ceil(g.hp)} / ${MAX_HP}`, 28, 598);
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `400 17px ${FONT}`; ctx.fillText(heal, 28, 624, 330);
    this.button(372, 584, 216, 46, 'TREAT WOUNDS', false, () => { if (arms.useHeal()) this.game.toggleMenu(); }, 'heal', 20);
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `500 18px ${FONT}`; ctx.textAlign = 'left';
    ctx.fillText('Keys 1–5, or hold B for the wheel — take a weapon in hand', 28, H - 30, 560);
    const rx = 616, id = this.gsel >= 0 ? arms.slots[this.gsel] : null;
    if (this.wsel) { this.drawWear(ctx, rx, g.worn[this.wsel], 'worn', this.wsel); return; }
    if (!id) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = `400 20px ${FONT}`;
      this.wrap(ctx, `Two places for what you can make yourself, three for firearms — those are only found. A spare weapon goes into the bag (one cell) or a crate. Choose a firearm to clean, repair, strip or fit it.${this.crate ? ' A crate is open: choose a weapon to put it away there.' : ' Spare weapons keep in the crates of a shelter.'}`, rx, 128, 356, 27);
      return;
    }
    const i = this.gsel, w = WEAPONS[id], half = 174;
    if (w.kind !== 'gun') {
      ctx.fillStyle = '#ffffff'; ctx.font = `700 28px ${FONT}`; ctx.fillText(ITEMS[id].name, rx, 128, 356);
      ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `400 19px ${FONT}`;
      const y = this.wrap(ctx, ITEMS[id].about, rx, 166, 356, 25);
      this.bar(ctx, rx, y + 10, 356, 'Condition', arms.cond(i) * 100, '#8fd08a');
      // характеристики: урон, пробитие, ресурс — ради чего делать одно, а не другое
      ctx.fillStyle = GRADES[arms.q[i]].color; ctx.font = `600 18px ${FONT}`; ctx.fillText(`${GRADES[arms.q[i]].name}${arms.q[i] ? ` — damage ×${GRADES[arms.q[i]].stat}, lasts ×${GRADES[arms.q[i]].dur}` : ''}`, rx, y + 52, 356);
      ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = `400 17px ${FONT}`;
      let sy = y + 78;
      ctx.font = `400 16px ${FONT}`;
      const bowL = w.kind === 'bow' || w.kind === 'xbow', am = bowL ? arms.arrowAm() : null;
      for (const row of weaponStats(id, { q: arms.q[i], dur: arms.durOf(i), mods: g.mods, fx: arms.fxOf(i), arrow: am })) sy = this.wrap(ctx, row, rx, sy, 356, 20) + 3;
      // свойства эпического и легендарного — цветом грейда
      if (arms.fxOf(i).length) { ctx.fillStyle = GRADES[arms.q[i]].color; ctx.font = `600 16px ${FONT}`; for (const row of fxRows(arms.fxOf(i))) sy = this.wrap(ctx, row, rx, sy + 2, 356, 20) + 3; }
      let by = Math.max(sy + 10, 470);
      // лук и арбалет: какими стрелами стрелять — по кругу из тех, что есть
      if (bowL) { by = Math.max(sy + 10, 414); this.button(rx, by, 356, 46, `ARROWS: ${ITEMS[am].name.toUpperCase()} (${bag.count(am)}) · CLASS ${ARROWS[am].pen}  ↻`, false, () => arms.nextArrow(), 'garrow', 16); by += 54; }
      this.button(rx, by, half, 50, arms.sel === i ? 'PUT AWAY' : 'TAKE IN HAND', false, () => arms.select(arms.sel === i ? -1 : i), 'equip', 19);
      this.button(rx + half + 8, by, half, 50, 'DROP', false, () => { this.game.dropWeapon(i); this.gsel = -1; }, 'gdrop', 19);
      if (this.crate) this.button(rx, by + 60, 356, 50, 'PUT IN THE CRATE', false, () => { if (g.storeWeapon(i, this.crate)) this.gsel = -1; }, 'gstore', 19);
      else this.button(rx, by + 60, 356, 50, 'PUT IN THE BAG', false, () => { if (g.bagWeapon(i)) this.gsel = -1; }, 'gbag', 19);
      return;
    }
    // огнестрел: карточка, шкалы, действия
    const q = arms.st[i], card = gunCard(q), can = g.gunCan(i), S = gunStats(q);
    ctx.fillStyle = card.color; ctx.font = `700 26px ${FONT}`; ctx.fillText(card.title, rx, 122, 356);
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = `400 17px ${FONT}`;
    let y = 152;
    for (const row of [card.rows[0], ...card.rows.slice(2), `Heard at ${Math.round(S.noise)} m${S.pen ? ` · pierces class ${S.pen}` : ' · class 0'}${q.t ? ` · tuned ${q.t}/${TUNE.max}` : ''}`]) { ctx.fillText(row, rx, y, 356); y += 23; }
    this.bar(ctx, rx, y + 2, 356, 'Condition', gunCond(q) * 100, '#8fd08a');
    this.bar(ctx, rx, y + 28, 356, 'Fouling', q.f < 0.5 ? q.f * 100 : 19.9, '#b9a06a');      // выше половины — красным: клинит
    if (q.f >= 0.5) { ctx.fillStyle = '#e8876a'; ctx.font = `500 15px ${FONT}`; ctx.textAlign = 'right'; ctx.fillText(`${Math.round(q.f * 100)}% — jams`, rx + 356, y + 37); ctx.textAlign = 'left'; }
    const act = (x, yy, ww, label, why, fn, hid) => {
      this.button(x, yy, ww, 44, label, false, () => { if (why) { g.sfx.full(); g.hud.toast(why, 3); } else fn(); }, hid, 17);
      if (why) { ctx.fillStyle = 'rgba(14,18,24,0.55)'; rr(ctx, x, yy, ww, 44, 12); ctx.fill(); }
    };
    const cost = (c) => Object.entries(c).map(([k, n]) => `${n} ${ITEMS[k].name.toLowerCase()}`).join(', ');
    y = 300;
    act(rx, y, half, arms.sel === i ? 'PUT AWAY' : 'TAKE IN HAND', '', () => arms.select(arms.sel === i ? -1 : i), 'equip');
    act(rx + half + 8, y, half, 'DROP', '', () => { g.dropWeapon(i); this.gsel = -1; }, 'gdrop');
    act(rx, y + 52, 356, `LOADS: ${ITEMS[q.am].name.toUpperCase()}${S.pen ? ` · CLASS ${S.pen}` : ''}  ↻`, '', () => g.gunAmmo(i), 'gammo');
    act(rx, y + 104, half, 'CLEAN · 1 cloth', can.clean, () => g.gunClean(i), 'gclean');
    act(rx + half + 8, y + 104, half, `REPAIR · ${cost(can.rc)}`, can.repair, () => g.gunRepair(i), 'grepair');
    act(rx, y + 156, half, can.tc ? `TUNE ${q.t + 1}/${TUNE.max}` : 'TUNED', can.tune, () => g.gunTune(i), 'gtune');
    act(rx + half + 8, y + 156, half, this.gsure ? 'REALLY STRIP?' : 'STRIP FOR PARTS', can.strip, () => { if (this.gsure) { g.gunStrip(i); this.gsel = -1; this.gsure = false; } else this.gsure = true; }, 'gstrip');
    if (can.tc && !can.tune.startsWith('At')) { ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = `400 15px ${FONT}`; ctx.fillText(`Tuning: ${cost(can.tc)} — +${Math.round(TUNE.dmg * 100)}% damage, tighter`, rx, y + 214, 356); }
    // обвес: четыре места; горит — стоит, тускло — нет в сумке или не подходит
    // насадки именных машин — третьим столбцом и ниже, только когда они есть
    const uniq = Object.keys(ATTACH).filter((a) => ATTACH[a].only && (q.a.includes(a) || bag.count(a))), all = [...Object.keys(ATTACH).filter((a) => !ATTACH[a].only), ...uniq], cols = uniq.length ? 3 : 2, cw = (356 - 8 * (cols - 1)) / cols, ch = uniq.length ? 32 : 44;
    all.forEach((att, k) => {
      const onIt = q.a.includes(att), have = bag.count(att), x = rx + (k % cols) * (cw + 8), yy = y + 230 + Math.floor(k / cols) * (ch + (cols > 2 ? 4 : 8));
      const why = onIt ? '' : !fits(att, id) ? `Does not fit a ${ITEMS[id].name.toLowerCase()}` : !have ? `No ${ITEMS[att].name.toLowerCase()} in the bag — made at an anvil by blueprint` : '';
      this.button(x, yy, cw, ch, `${ATT_SHORT[att]}${onIt ? ' ✓' : have ? ` (${have})` : ''}`, onIt, () => { if (why) { g.sfx.full(); g.hud.toast(why, 3); } else g.gunAttach(i, att); }, `gatt${k}`, cols > 2 ? 15 : 17);
      if (why) { ctx.fillStyle = 'rgba(14,18,24,0.55)'; rr(ctx, x, yy, cw, ch, 12); ctx.fill(); }
    });
    if (this.crate) this.button(rx, y + 342, 356, 44, 'PUT IN THE CRATE', false, () => { if (g.storeWeapon(i, this.crate)) this.gsel = -1; }, 'gstore', 17);
    else this.button(rx, y + 342, 356, 44, 'PUT IN THE BAG', false, () => { if (g.bagWeapon(i)) this.gsel = -1; }, 'gbag', 17);
  }

  // Что известно о домах: имя дома → [квартир осмотрено, из них не пустых].
  seenBy() {
    const out = new Map();
    for (const [k, v] of Object.entries(this.game.city.save.seen)) {
      const id = k.split('/')[0];
      let e = out.get(id);
      if (!e) out.set(id, e = [0, 0]);
      e[0]++; if (v.left) e[1]++;
    }
    return out;
  }

  marks(ctx, X, Y) {
    const g = this.game, st = g.city.q.start, cr = g.save.crate;
    // старт
    ctx.fillStyle = '#7fc8ff'; ctx.beginPath(); ctx.arc(X(st.x), Y(st.z), 6, 0, 6.283); ctx.fill();
    // сумка на месте гибели
    if (cr) { ctx.strokeStyle = '#ff5a4a'; ctx.lineWidth = 4; const x = X(cr.x), y = Y(cr.z); ctx.beginPath(); ctx.moveTo(x - 8, y - 8); ctx.lineTo(x + 8, y + 8); ctx.moveTo(x + 8, y - 8); ctx.lineTo(x - 8, y + 8); ctx.stroke(); }
    // выжившие (кого встретил, о ком рассказали, кого слышно по радио), их дела, чужие тайники, пути патрулей
    const P = g.people, f = P.folk, radio = P.seesAll();
    if (f.has('routes') || g.lookout.on()) {
      ctx.strokeStyle = 'rgba(255,90,74,0.55)'; ctx.lineWidth = 2; ctx.setLineDash([5, 5]);
      for (const sq of g.robots.squads) { if (sq.temp || sq.glean || !sq.route || sq.kind === 'drone') continue; ctx.beginPath(); sq.route.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Y(z)) : ctx.moveTo(X(x), Y(z)))); ctx.closePath(); ctx.stroke(); }
      ctx.setLineDash([]);
    }
    // конвой: путь по проспекту со стрелкой, время; по радио — и где он сейчас
    const cv = P.convoyKnown();
    if (cv) {
      const [a, e] = convoyRoute(g.seed, cv.day, cv.zone), y = Y(a[1]), dir = Math.sign(e[0] - a[0]), col = '#ff5a4a';
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(X(a[0]), y); ctx.lineTo(X(e[0]) - dir * 10, y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(X(e[0]), y); ctx.lineTo(X(e[0]) - dir * 13, y - 8); ctx.lineTo(X(e[0]) - dir * 13, y + 8); ctx.closePath(); ctx.fill();
      ctx.font = `700 14px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText(cv.on ? 'CONVOY' : cv.later ? `CONVOY · DAY ${cv.day}` : `CONVOY ${RADIO.convoyHour}:00`, X(BOUNDS[1]) + 12, y);
      const r = cv.live && cv.live.members[0];
      if (r) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(X(r.x), Y(r.z), 7, 0, 6.283); ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.stroke(); }
    }
    // сборщик: по радио — в каком квартале ходит; видел сам — где в последний раз
    const gs = g.save.gleaner, gp = gs && gs.st === 'on' && (radio || gs.seen) ? g.gleaners.now() : null;
    if (gp) {
      const x = X(gs.seen ? gs.seen[0] : gp.qx * QUARTER), y = Y(gs.seen ? gs.seen[1] : gp.qz * QUARTER);
      ctx.fillStyle = '#101418'; ctx.strokeStyle = '#7fe0ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 11, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#7fe0ff'; ctx.font = `700 15px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('?', x, y + 1);
    }
    // метро: виденные входы и ветка, по которой уже ходили
    const mt = g.save.metro, MP = g.metro.P;
    if (mt.seen.length > 1) { const zs = mt.seen.map((i) => MP.stations[i].z); ctx.strokeStyle = '#b9a0ff'; ctx.lineWidth = 3; ctx.setLineDash([10, 6]); ctx.beginPath(); ctx.moveTo(X(MP.x), Y(Math.min(...zs))); ctx.lineTo(X(MP.x), Y(Math.max(...zs))); ctx.stroke(); ctx.setLineDash([]); }
    for (const S of MP.stations) if (mt.seen.includes(S.i) || (mt.near || []).includes(S.i)) for (const e of S.entries) {
      const x = X(e.top.x), y = Y(e.top.z), on = mt.on.includes(S.i);
      ctx.fillStyle = on ? '#b9a0ff' : '#101418'; ctx.strokeStyle = '#b9a0ff'; ctx.lineWidth = 2.5; rr(ctx, x - 9, y - 9, 18, 18, 4); ctx.fill(); rr(ctx, x - 9, y - 9, 18, 18, 4); ctx.stroke();
      ctx.fillStyle = on ? '#101418' : '#b9a0ff'; ctx.font = `700 13px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('M', x, y + 1);
    }
    // охота: круг поиска, потом логово
    for (const z of Object.keys(g.save.hunt)) {
      if (g.save.hunt[z].st !== 'on') continue;
      const a = g.hunt.at(+z), x = X(a.x), y = Y(a.z);
      ctx.strokeStyle = '#ff8a7a'; ctx.lineWidth = 3;
      if (a.ring) { const r = Math.abs(X(a.x + a.r) - x); ctx.setLineDash([8, 6]); ctx.fillStyle = 'rgba(255,138,122,0.08)'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill(); ctx.stroke(); ctx.setLineDash([]); }
      else { ctx.fillStyle = '#101418'; ctx.beginPath(); ctx.arc(x, y, 12, 0, 6.283); ctx.fill(); ctx.stroke(); for (const s of [-4, 0, 4]) { ctx.beginPath(); ctx.moveTo(x + s + 2, y - 6); ctx.lineTo(x + s - 2, y + 6); ctx.stroke(); } }
    }
    // случай на улице: оранжевый «!»; квартира, о которой сказано в записке, — жёлтая рамка на доме
    const ev = g.events.cur;
    if (ev && ev.st === 'on') { const x = X(ev.x), y = Y(ev.z); ctx.fillStyle = '#101418'; ctx.strokeStyle = '#ffb04a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 11, 0, 6.283); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#ffb04a'; ctx.font = `700 16px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('!', x, y + 1); }
    for (const id of f.s.log) {
      if (!id.startsWith('note:')) continue;
      const L = g.letter(id), t = L && L.to;
      if (!t || g.city.save.seen[t.unit.key]) continue;
      const q = footprint(t.plan.b), x = X((q[0] + q[1]) / 2), y = Y((q[2] + q[3]) / 2);
      ctx.fillStyle = '#e9e2a8'; ctx.strokeStyle = '#101418'; ctx.lineWidth = 2; ctx.fillRect(x - 9, y - 6, 18, 12); ctx.strokeRect(x - 9, y - 6, 18, 12); ctx.beginPath(); ctx.moveTo(x - 9, y - 6); ctx.lineTo(x, y + 1); ctx.lineTo(x + 9, y - 6); ctx.stroke();
    }
    // узлы связи (антенна) и склады машин (навес): взорванные — серые, с часами до починки
    for (const S of g.sites.sab.sites) {
      if (!g.sites.known(S)) continue;
      const x = X(S.x), y = Y(S.z), down = g.sites.sab.down(S.id), h = g.sites.left(S);
      ctx.fillStyle = down ? '#59606a' : '#ff9a5a'; rr(ctx, x - 12, y - 12, 24, 24, 5); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; rr(ctx, x - 12, y - 12, 24, 24, 5); ctx.stroke();
      ctx.strokeStyle = '#101418'; ctx.lineWidth = 2.4;
      ctx.beginPath();
      if (S.kind === 'comm') { ctx.moveTo(x - 5, y + 7); ctx.lineTo(x, y - 3); ctx.lineTo(x + 5, y + 7); ctx.moveTo(x + 5, y - 7); ctx.arc(x, y - 4, 6, -0.6, 0.6); ctx.moveTo(x - 5, y - 1); ctx.arc(x, y - 4, 6, Math.PI - 0.6, Math.PI + 0.6); }
      else { ctx.moveTo(x - 7, y - 5); ctx.lineTo(x + 7, y - 5); for (const u of [-5, 0, 5]) { ctx.moveTo(x + u, y - 5); ctx.lineTo(x + u, y + 6); } }
      ctx.stroke();
      if (down) { ctx.beginPath(); ctx.moveTo(x - 9, y + 9); ctx.lineTo(x + 9, y - 9); ctx.stroke(); if (h) { ctx.fillStyle = '#ffffff'; ctx.font = `700 13px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText(`${h} h`, x + 15, y + 1); } }
    }
    for (const st of f.s.stash) if (!st.done) { ctx.fillStyle = '#7fe0a0'; ctx.save(); ctx.translate(X(st.x), Y(st.z)); ctx.rotate(Math.PI / 4); ctx.fillRect(-6, -6, 12, 12); ctx.restore(); }
    for (const who of WHO) {
      if (!f.shown(who, radio)) continue;
      const a = P.where(who);
      if (!a) continue;
      const x = X(a.ex), y = Y(a.ez);
      ctx.fillStyle = '#101418'; ctx.beginPath(); ctx.arc(x, y, 11, 0, 6.283); ctx.fill();
      ctx.strokeStyle = f.met(who) ? '#f2d08a' : 'rgba(242,208,138,0.55)'; ctx.lineWidth = 3; ctx.setLineDash(f.met(who) ? [] : [3, 3]); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#f2d08a'; ctx.font = `700 14px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(FOLK[who].name[0], x, y + 1);
    }
    const tg = g.qTarget;
    if (tg && tg.x !== undefined) { const x = X(tg.x), y = Y(tg.z); ctx.fillStyle = '#ffd24a'; ctx.strokeStyle = '#101418'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y - 9); ctx.lineTo(x + 7, y); ctx.lineTo(x, y + 9); ctx.lineTo(x - 7, y); ctx.closePath(); ctx.fill(); ctx.stroke(); }
    // убежище
    const hm = g.home;
    for (const h of hm.list) {
      const c = h === hm.s && hm.plan ? hm.wake() : hm.center(h.key); if (!c) continue;
      const x = X(c.x), y = Y(c.z), hid = `sh-${h.key}`, sel = this.msel === `sh:${h.key}`;
      ctx.fillStyle = h.key === g.save.wakeKey || hm.list.length === 1 ? '#7fe08a' : '#4fae5a'; ctx.strokeStyle = sel || this.hover === hid ? '#ffffff' : '#101418'; ctx.lineWidth = sel || this.hover === hid ? 3 : 2;
      ctx.beginPath(); ctx.moveTo(x, y - 10); ctx.lineTo(x + 9, y - 1); ctx.lineTo(x + 9, y + 8); ctx.lineTo(x - 9, y + 8); ctx.lineTo(x - 9, y - 1); ctx.closePath(); ctx.fill(); ctx.stroke();
      // нажатие — карточка убежища с переходом (drawShelterCard)
      const tap = () => { this.msel = this.msel === `sh:${h.key}` ? '' : `sh:${h.key}`; this.tsure = ''; this.block = false; };
      if (!this.block) this.map.spot(c.x, c.z, 15, hid, tap);
      else if (onMap(x, y)) this.zones.push({ x: x - 14, y: y - 14, w: 28, h: 28, id: hid, fn: tap });
    }
    // игрок
    const b = g.body, yaw = g.yaw();
    ctx.save(); ctx.translate(X(b.x), Y(b.z)); ctx.rotate(-yaw);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#101418'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  legend(ctx, title, rows, note) {
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff'; ctx.font = `700 24px ${FONT}`;
    ctx.fillText(title, 616, 178);
    ctx.font = `400 19px ${FONT}`;
    let y = 216;
    for (const [col, text, kind] of rows) {
      if (kind === 'ring') { ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.strokeRect(618, y - 9, 18, 18); }
      else if (kind === 'dot') { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(627, y, 7, 0, 6.283); ctx.fill(); }
      else { ctx.fillStyle = col; ctx.fillRect(616, y - 10, 22, 20); ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 1; ctx.strokeRect(616, y - 10, 22, 20); }
      ctx.fillStyle = 'rgba(255,255,255,0.72)'; ctx.fillText(text, 650, y);
      y += rows.length > 13 ? 24.5 : rows.length > 12 ? 28.5 : 31;
    }
    this.wrap(ctx, note, 616, y + 14, 356, 26);
    let seen = 0, clean = 0;
    for (const v of Object.values(this.game.city.save.seen)) { seen++; if (!v.left) clean++; }
    ctx.fillStyle = '#ffffff'; ctx.font = `600 22px ${FONT}`;
    ctx.fillText(`Apartments visited ${seen} · clean ${clean}`, 616, H - 36);
  }

  // Карта города: все районы. Цвет дома — что о нём известно; рамка — дом с тайником. Здания с назначением: цвет
  // вывески и буква; нажатие выбирает здание, кнопка справа делает его целью. Сама карта — MapView (mapview.js): дома —
  // сетка в видеокарте, значки — свой холст (drawMarks); на полотне меню — только то, что вокруг.
  // Размеры: S0 — точек на метр, когда виден весь город; c0 — его середина; ox — левый край города в окне.
  mapSize() {
    const S0 = Math.min(560 / (BOUNDS[1] - BOUNDS[0]), 560 / (BOUNDS[3] - BOUNDS[2])), ox = 28 + (560 - (BOUNDS[1] - BOUNDS[0]) * S0) / 2;
    return { S0, ox, c0x: BOUNDS[0] + (MCX - ox) / S0, c0z: BOUNDS[2] + 280 / S0 };
  }
  // Поставить карту: mz — во сколько раз приближена, mc — середина окна (мир); окно не уходит за город.
  mapLook() {
    const { S0, c0x, c0z } = this.mapSize(), hx = (280 / S0) * (1 - 1 / this.mz), c = this.mc || (this.mc = { x: c0x, z: c0z });
    c.x = Math.max(c0x - hx, Math.min(c0x + hx, c.x)); c.z = Math.max(c0z - hx, Math.min(c0z + hx, c.z));
    this.map.look(c, S0 * this.mz);
  }
  // Приблизить (k < 0) или отдалить к точке холста (px, py): то, что под ней, остаётся на месте.
  mapZoom(k, px = MCX, py = MCY) {
    const { S0 } = this.mapSize(), c = this.mc, was = this.mz, a = S0 * was, wx = c.x + (px - MCX) / a, wz = c.z + (py - MCY) / a;
    this.mz = Math.max(1, Math.min(8, was * 1.25 ** -k));
    if (this.mz === was) return;
    const b = S0 * this.mz;
    c.x = wx - (px - MCX) / b; c.z = wz - (py - MCY) / b;
    this.mapLook(); this.map.moved();
  }
  mapPan(dx, dy) {
    const S = this.mapSize().S0 * this.mz;
    if (this.mz <= 1) return;
    this.mc.x -= dx / S; this.mc.z -= dy / S;
    this.mapLook(); this.map.moved();
  }
  // Кнопки + и − поверх карты: рисуются один раз.
  drawKeys() {
    const { ctx, tex } = this.map.keys;
    ctx.scale(2, 2); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 28px ${FONT}`;
    ['+', '−'].forEach((t, i) => { ctx.fillStyle = 'rgba(52,58,66,0.96)'; rr(ctx, 0, i * 50, 44, 44, 12); ctx.fill(); ctx.fillStyle = '#ffffff'; ctx.fillText(t, 22, i * 50 + 23); });
    tex.needsUpdate = true;
  }

  // Значки, подписи и линии карты — на холст MapView, для нынешнего приближения.
  drawMarks() {
    const g = this.game, { ox } = this.mapSize(), S = this.map.S, mc = this.map.c, X = (x) => MCX + (x - mc.x) * S, Y = (z) => MCY + (z - mc.z) * S, goal = g.goal;
    this.map.layer((ctx) => {
    if (!g.save.cache) for (const b of g.city.town.quarter(goal.qx, goal.qz).buildings) if (b.n === goal.n) {
      const f = footprint(b);
      ctx.strokeStyle = '#ffd24a'; ctx.lineWidth = 3; ctx.strokeRect(X(f[0]) - 4, Y(f[2]) - 4, (f[1] - f[0]) * S + 8, (f[3] - f[2]) * S + 8);
    }
    // проспекты с заграждениями — цветом района за ними; слева — название района и класс машин
    AVENUES.forEach((AZ, i) => { ctx.strokeStyle = ZONES[i + 1].color; ctx.lineWidth = 3; ctx.setLineDash([9, 6]); ctx.beginPath(); ctx.moveTo(X(BOUNDS[0]), Y(AZ)); ctx.lineTo(X(BOUNDS[1]), Y(AZ)); ctx.stroke(); ctx.setLineDash([]); });
    ctx.textAlign = 'left';
    ZONES.forEach((Z, i) => {
      const y = i ? Y((Z.z0 - 0.5) * QUARTER) + 18 : Y(AVENUES[0]) + 18;
      ctx.fillStyle = Z.color; ctx.font = `700 15px ${FONT}`; ctx.fillText(Z.name.toUpperCase(), 36, y, Math.max(80, ox - 40));
      ctx.font = `500 14px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fillText(`class ${Z.cls}${i >= 2 ? ` · ${g.save.far >= i ? 'been there' : 'unseen'}` : ''}`, 36, y + 18, Math.max(80, ox - 40));
    });
    // директора районов: красный ромб, пока жив (виден, когда игрок дошёл до района)
    for (const zone of [2, 3, 4]) {
      if ((g.save.far || 0) < zone) continue;
      const B = bossSpot(g.seed, zone), dead = g.save.bosses && g.save.bosses[`director${zone}`];
      if (!B) continue;
      const x = X(B.x), y = Y(B.z);
      ctx.fillStyle = dead ? '#555a60' : '#e0574a'; ctx.strokeStyle = '#101418'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, y - 10); ctx.lineTo(x + 10, y); ctx.lineTo(x, y + 10); ctx.lineTo(x - 10, y); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // ядра Узла: когда щит снят, — фиолетовые точки с номером этажа (разбитые — серые)
    if ((g.save.far || 0) >= 4 && !g.node.shielded()) for (const c of nodeCores(g.seed)) {
      const x = X(c.x), y = Y(c.z) + (c.f % 3 - 1) * 9, dead = g.robots.dead.has(c.id);
      ctx.fillStyle = dead ? '#555a60' : '#d070ff'; ctx.beginPath(); ctx.arc(x, y, 6, 0, 6.283); ctx.fill();
    }
    // особые кварталы: буква в квадрате, нажатие — что это за место
    for (const [k, kind] of Object.entries(PLACES.list)) {
      const [qx, qz] = k.split('_').map(Number), P = PLACE[kind], x = X(qx * QUARTER), y = Y(qz * QUARTER + 9), id = `pl:${k}`, sel = this.msel === id;
      ctx.fillStyle = '#101418'; rr(ctx, x - 11, y - 11, 22, 22, 5); ctx.fill(); ctx.strokeStyle = sel ? '#ffffff' : P.color; ctx.lineWidth = sel ? 4 : 2; rr(ctx, x - 11, y - 11, 22, 22, 5); ctx.stroke();
      ctx.fillStyle = P.color; ctx.font = `700 14px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(P.mark, x, y + 1);
      this.map.spot(qx * QUARTER, qz * QUARTER + 9, 15, `m${id}`, () => { this.msel = this.msel === id ? '' : id; this.tsure = ''; });
    }
    // здания с назначением: буква и зона нажатия
    for (const p of g.places) {
      const f = footprint(p.b), cx = X((f[0] + f[1]) / 2), cy = Y((f[2] + f[3]) / 2), sel = this.msel === p.id, isGoal = g.save.goal === p.id, hid = `mp-${p.id}`;
      ctx.fillStyle = '#101418'; ctx.beginPath(); ctx.arc(cx, cy, 11, 0, 6.283); ctx.fill();
      ctx.strokeStyle = isGoal ? '#ffd24a' : sel ? '#ffffff' : hex(USES[p.use].sign); ctx.lineWidth = isGoal || sel ? 4 : 2; ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.font = `700 14px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(USES[p.use].mark, cx, cy + 1);
      this.map.spot((f[0] + f[1]) / 2, (f[2] + f[3]) / 2, 15, hid, () => { this.msel = this.msel === p.id ? '' : p.id; this.tsure = ''; });
    }
    // своя цель: жёлтая булавка над зданием — её видно на любом приближении
    const gpl = g.save.goal && g.places.find((x) => x.id === g.save.goal);
    if (gpl) {
      const f = footprint(gpl.b), cx = X((f[0] + f[1]) / 2), cy = Y((f[2] + f[3]) / 2) - 14;
      ctx.strokeStyle = 'rgba(255,210,74,0.55)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy + 14, 19, 0, 6.283); ctx.stroke();
      ctx.fillStyle = '#ffd24a'; ctx.strokeStyle = '#101418'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy - 12, 10, Math.PI * 0.85, Math.PI * 0.15); ctx.lineTo(cx, cy + 2); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#101418'; ctx.beginPath(); ctx.arc(cx, cy - 12, 3.5, 0, 6.283); ctx.fill();
    }
    this.marks(ctx, X, Y);
    });
  }

  drawDistrict(ctx) {
    const g = this.game, town = g.city.town, seen = this.seenBy();
    ctx.fillStyle = '#2b2d30'; rr(ctx, 28, 108, 560, 560, 14); ctx.fill();
    let sig = '';
    for (const [id, e] of seen) sig += `${id}:${e[1] ? 1 : 0},`;
    this.map.rects(sig, () => {
      const out = [];
      for (let qx = DISTRICT.x0; qx <= DISTRICT.x1; qx++) for (let qz = DISTRICT.z0; qz <= DISTRICT.z1; qz++) {
        const q = town.quarter(qx, qz);
        out.push([q.cx - LOT, q.cx + LOT, q.cz - LOT, q.cz + LOT, parseInt(ZONES[q.zone].map.slice(1), 16)]);
        if (q.special) for (const b of q.special.blocks) out.push([b[0], b[1], b[2], b[3], q.special.kind === 'park' ? 0x4f7f86 : 0x4f5862]);
        for (const b of q.buildings) { const f = footprint(b), e = seen.get(b.id); out.push([f[0], f[1], f[2], f[3], b.use ? USES[b.use].sign : !e ? 0x6b6f76 : e[1] ? 0xd9a441 : 0x5f9a52]); }
      }
      return out;
    });
    this.mapLook();
    this.drawMarks();
    // колесо мыши и правый стик над картой — приближают к указке и отдаляют; курком (кнопкой) приближенную тащат
    this.wheelAt(28, 108, 560, 560, (k) => this.mapZoom(k, this.px, this.py), true);
    this.pans.push({ key: 'map', x: 28, y: 108, w: 560, h: 560, quiet: true, fn: (dx, dy) => this.mapPan(dx, dy) });
    // приближение кнопками — для тех, у кого нет колеса (сами кнопки — drawKeys)
    this.zones.push({ x: 536, y: 118, w: 44, h: 44, id: 'mz-in', quiet: true, fn: () => this.mapZoom(-2) }, { x: 536, y: 168, w: 44, h: 44, id: 'mz-out', quiet: true, fn: () => this.mapZoom(2) });
    this.button(616, 98, 170, 44, 'CITY', true, null, 'm-d', 19);
    this.button(796, 98, 170, 44, 'THIS BLOCK', false, () => { this.block = true; }, 'm-b', 19);
    const hs = this.msel.startsWith('sh:') ? g.home.list.find((h) => h.key === this.msel.slice(3)) : null;
    if (hs) { this.drawShelterCard(ctx, hs); return; }
    const pk = this.msel.startsWith('pl:') ? this.msel.slice(3) : '', PL = pk && PLACE[PLACES.list[pk]];
    if (PL) {
      const [qx, qz] = pk.split('_').map(Number);
      ctx.textAlign = 'left'; ctx.fillStyle = PL.color; ctx.fillRect(616, 166, 10, 30);
      ctx.fillStyle = '#ffffff'; ctx.font = `700 26px ${FONT}`; ctx.fillText(PL.name, 636, 182, 330);
      ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = `400 19px ${FONT}`;
      const y = this.wrap(ctx, `${cap(PL.about)}.`, 616, 222, 356, 25);
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; this.wrap(ctx, `${Math.round(Math.hypot(qx * QUARTER - g.body.x, qz * QUARTER - g.body.z))} m from here. ${ZONES[PL.zone].name}: class ${ZONES[PL.zone].cls} machines.`, 616, y + 6, 356, 25);
      this.button(616, 604, 356, 50, 'BACK TO THE CITY', false, () => { this.msel = ''; }, 'pl-x', 19);
      return;
    }
    const p = g.places.find((x) => x.id === this.msel);
    if (p) {
      // выбранное здание: что в нём и какие чертежи; кнопка цели
      const U = USES[p.use], bps = Object.keys(BLUEPRINTS).filter((bp) => bpWhere(g.seed, bp).some((x) => x.id === p.id)), b = g.body, f = footprint(p.b);
      ctx.textAlign = 'left'; ctx.fillStyle = hex(U.sign); ctx.fillRect(616, 166, 10, 30);
      ctx.fillStyle = '#ffffff'; ctx.font = `700 26px ${FONT}`; ctx.fillText(U.name, 636, 182, 330);
      ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = `400 19px ${FONT}`;
      let y = this.wrap(ctx, `Inside: ${U.about}.`, 616, 222, 356, 25);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      y = this.wrap(ctx, `${Math.round(Math.hypot((f[0] + f[1]) / 2 - b.x, (f[2] + f[3]) / 2 - b.z))} m from here. ${ZONES[p.zone || 1].name}: class ${ZONES[p.zone || 1].cls} machines.`, 616, y + 6, 356, 25);
      if (p.use === 'node') {
        const { broken, all } = g.node.count();
        ctx.fillStyle = '#d070ff';
        y = this.wrap(ctx, g.save.node && g.save.node.ended ? 'Silent. Every core is broken.' : `${broken} of ${all} cores broken — on floors ${nodeCores(g.seed).map((c) => c.f + 1).join(', ')}. ${g.node.shielded() ? 'A shield holds over them while the Hub director stands in front of the tower.' : 'The shield is down. Each broken core brings machines from the streets.'}`, 616, y + 6, 356, 25);
      }
      if (bps.length) {
        ctx.fillStyle = '#7fd4ff'; y = this.wrap(ctx, `Blueprints here: ${bps.map((bp) => `${BLUEPRINTS[bp].name}${g.bag.keys.has(`bp:${bp}`) ? ' ✓' : ''}`).join(', ')}.`, 616, y + 6, 356, 25);
      }
      this.button(616, 520, 356, 56, g.save.goal === p.id ? 'CLEAR THE GOAL' : 'SET AS MY GOAL', g.save.goal === p.id, () => g.setGoal(g.save.goal === p.id ? '' : p.id), 'm-goal', 22);
      ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = `400 17px ${FONT}`; ctx.textAlign = 'left'; this.wrap(ctx, 'The beam and the arrow on your wrist will lead to its door.', 616, 604, 356, 22);
      return;
    }
    this.legend(ctx, 'The city', [['#6b6f76', 'house — not visited'], ['#d9a441', 'something left inside'], ['#5f9a52', 'searched clean'], ['#ffd24a', 'cache — a weapon is there', 'ring'], ['#7fc8ff', 'where you started', 'dot'], ['#7fe08a', 'your shelter', 'dot'], ['#ff5a4a', 'your bag, if you went down', 'dot'], ['#ff9a5a', 'avenue — a harder district begins', 'ring'], ['#e0574a', 'a district director', 'dot'], ['#ff9a5a', 'comm node, machine depot'], ['#f2d08a', 'a survivor', 'dot'], ['#7fe0ff', 'a gleaner: heard of or last seen', 'dot'], ['#b9a0ff', 'metro entrance; solid — it has power'], ['#ff8a7a', 'hunt: where to look for traces', 'ring'], ['#ffd24a', 'where the task leads', 'dot']],
      'Wheel or stick zooms, trigger held drags. Tap a mark: a goal; a shelter: travel.');
  }

  // Своё убежище h, выбранное на карте: что это за место и переход туда (из другого убежища, с подтверждением).
  drawShelterCard(ctx, h) {
    const g = this.game, hm = g.home, c = hm.center(h.key), n = hm.list.indexOf(h) + 1, b = g.body, live = h === hm.s;
    const Z = ZONES[c ? c.zone : 0], wake = g.save.wakeKey === h.key || hm.list.length === 1;
    ctx.textAlign = 'left'; ctx.fillStyle = '#7fe08a'; ctx.fillRect(616, 166, 10, 30);
    ctx.fillStyle = '#ffffff'; ctx.font = `700 26px ${FONT}`; ctx.fillText(`Shelter ${n} of ${hm.list.length}`, 636, 182, 330);
    ctx.font = `400 19px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,0.75)';
    let y = this.wrap(ctx, c ? `Apartment ${c.num}, floor ${c.f + 1} · ${Math.round(Math.hypot(c.x - b.x, c.z - b.z))} m from here.` : 'The way there is not known.', 616, 222, 356, 25);
    ctx.fillStyle = Z.color; y = this.wrap(ctx, `${Z.name}: class ${Z.cls} machines.`, 616, y + 4, 356, 25);
    const built = h.list.filter((st) => hm.done(st)).length, crates = h.list.filter((st) => st.k === 'crate').length;
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    y = this.wrap(ctx, `${built ? `${built} thing${built === 1 ? '' : 's'} built${crates ? `, ${crates} crate${crates === 1 ? '' : 's'}` : ''}` : 'Nothing built yet'}.${live && hm.st ? ` ${hm.st.safe ? 'SAFE.' : 'Not safe yet.'}` : ''}${wake ? ' You wake up here.' : ''}`, 616, y + 4, 356, 25);
    if (live && hm.inside) {
      ctx.fillStyle = '#8fd08a'; this.wrap(ctx, 'You are here.', 616, y + 10, 356, 25);
      this.button(616, 604, 356, 50, 'BACK TO THE CITY', false, () => { this.msel = ''; }, 'sh-x', 19);
      return;
    }
    const why = g.travelWhy(h), hrs = g.travelHours(h), road = hrs < 1 ? `${Math.round(hrs * 60)} min` : `${hrs.toFixed(1)} h`;
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    y = this.wrap(ctx, `Travel from a shelter you stand in: the road takes ${road} of game time, and hunger and thirst go as on foot. What you hold stays behind.`, 616, y + 10, 356, 24);
    if (why) {
      ctx.fillStyle = '#e8876a'; this.wrap(ctx, why, 616, y + 8, 356, 24);
      this.button(616, 540, 356, 56, 'TRAVEL THERE', false, () => { g.sfx.full(); g.hud.toast(why, 3); }, 'sh-go', 21);
      ctx.fillStyle = 'rgba(14,18,24,0.55)'; rr(ctx, 616, 540, 356, 56, 12); ctx.fill();
    } else if (this.tsure === h.key) {
      this.button(616, 540, 356, 56, `GO — ${road} ON THE ROAD`, true, () => { this.tsure = ''; if (g.travel(h)) this.msel = ''; }, 'sh-ok', 21);
      this.button(616, 604, 356, 50, 'CANCEL', false, () => { this.tsure = ''; }, 'sh-no', 19);
      return;
    } else this.button(616, 540, 356, 56, 'TRAVEL THERE', false, () => { this.tsure = h.key; }, 'sh-go', 21);
    this.button(616, 604, 356, 50, 'BACK TO THE CITY', false, () => { this.msel = ''; this.tsure = ''; }, 'sh-x', 19);
  }

  // Карта квартала: дома с клетками квартир по этажам. Серое — не был, жёлтое — что-то осталось, зелёное — пусто,
  // красная рамка — заперто, чёрное — выгорело (два последних видны, только когда игрок там побывал). По клеткам
  // расписаны только дома, к которым игрок подошёл: остальные — серым пятном.
  drawBlock(ctx) {
    const g = this.game, city = g.city, E = LOT + WALK + 6, S = 560 / (2 * E), ox = 28 + 280, oy = 108 + 280;
    const q = city.town.quarter(Math.max(DISTRICT.x0, Math.min(DISTRICT.x1, quarterOf(g.body.x))), Math.max(DISTRICT.z0, Math.min(DISTRICT.z1, quarterOf(g.body.z))));
    const X = (x) => ox + (x - q.cx) * S, Y = (z) => oy + (z - q.cz) * S;
    ctx.fillStyle = '#2b2d30'; rr(ctx, 28, 108, 560, 560, 14); ctx.fill();
    ctx.fillStyle = '#3d4a36'; ctx.fillRect(X(q.cx - LOT), Y(q.cz - LOT), 2 * LOT * S, 2 * LOT * S);
    ctx.save(); ctx.beginPath(); ctx.rect(28, 108, 560, 560); ctx.clip();
    if (q.special) for (const b of q.special.blocks) { ctx.fillStyle = q.special.kind === 'park' ? '#4f7f86' : '#4f5862'; ctx.fillRect(X(b[0]), Y(b[2]), (b[1] - b[0]) * S, (b[3] - b[2]) * S); }
    for (const b of q.buildings) {
      const f = footprint(b), plan = city.plans.get(b.id);
      ctx.fillStyle = '#6b6f76'; ctx.fillRect(X(f[0]), Y(f[2]), (f[1] - f[0]) * S, (f[3] - f[2]) * S);
      if (!plan) continue;
      const cd = b.D / b.floors;
      for (const u of plan.units) {
        const seen = city.save.seen[u.key];
        // клетка в осях дома: вдоль — место квартиры, поперёк — этаж (первый — у двора)
        const u0 = u.u0 + 0.25, u1 = u.u1 - 0.25, v0 = b.D - (u.f + 1) * cd + 0.12, v1 = b.D - u.f * cd - 0.12;
        const xa = X(toWorldX(b, u0, v0)), xb = X(toWorldX(b, u1, v1)), za = Y(toWorldZ(b, u0, v0)), zb = Y(toWorldZ(b, u1, v1));
        ctx.fillStyle = !seen ? '#4a4d52' : u.state === 'burnt' ? '#17130f' : seen.left ? '#d9a441' : '#5f9a52';
        ctx.fillRect(Math.min(xa, xb), Math.min(za, zb), Math.abs(xb - xa), Math.abs(zb - za));
        if (u.state === 'locked' && !city.unlocked.has(`key:${u.key}`) && g.tried.has(u.key)) { ctx.strokeStyle = '#e0574a'; ctx.lineWidth = 2; ctx.strokeRect(Math.min(xa, xb), Math.min(za, zb), Math.abs(xb - xa), Math.abs(zb - za)); }
        // годится под убежище и окон немного — тонкая зелёная рамка; своё убежище — толстая
        if (g.home.owns(u.key)) { ctx.strokeStyle = '#7fe08a'; ctx.lineWidth = 4; ctx.strokeRect(Math.min(xa, xb) - 1, Math.min(za, zb) - 1, Math.abs(xb - xa) + 2, Math.abs(zb - za) + 2); }
        else if (u.f > 0 && verdict(u).ok && u.wins.length <= 5 && !(u.state === 'locked' && !city.unlocked.has(`key:${u.key}`))) { ctx.strokeStyle = 'rgba(127,224,138,0.75)'; ctx.lineWidth = 1.5; ctx.strokeRect(Math.min(xa, xb) + 1, Math.min(za, zb) + 1, Math.abs(xb - xa) - 2, Math.abs(zb - za) - 2); }
        if (plan.cache === u.key && !g.save.cache) { ctx.strokeStyle = '#ffd24a'; ctx.lineWidth = 3; ctx.strokeRect(Math.min(xa, xb) - 2, Math.min(za, zb) - 2, Math.abs(xb - xa) + 4, Math.abs(zb - za) + 4); }
      }
    }
    // дорога по крышам: доски — коричневые, лестница и верёвка — точки
    const RR = roofRoute(g.seed, q);
    for (const p of RR ? RR.planks : []) { ctx.fillStyle = '#d9a25a'; ctx.fillRect(X(p.x0) - 1, Y(p.z0) - 1, (p.x1 - p.x0) * S + 2, (p.z1 - p.z0) * S + 2); }
    for (const l of [...(RR ? RR.ladders : []), ...(q.special ? q.special.ladders : [])]) { ctx.fillStyle = l.rope ? '#e9d6a0' : '#ff9a5a'; ctx.strokeStyle = '#101418'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X(l.x), Y(l.z), 6, 0, 6.283); ctx.fill(); ctx.stroke(); }
    this.marks(ctx, X, Y);
    ctx.restore();
    this.button(616, 98, 170, 44, 'DISTRICT', false, () => { this.block = false; }, 'm-d', 19);
    this.button(796, 98, 170, 44, 'THIS BLOCK', true, null, 'm-b', 19);
    this.legend(ctx, `Block ${q.qx} · ${-q.qz}`, [['#4a4d52', 'not visited'], ['#d9a441', 'something left'], ['#5f9a52', 'searched clean'], ['#17130f', 'burnt out'], ['#e0574a', 'locked — find the key', 'ring'], ['#7fe08a', 'few windows — easy to hold', 'ring']],
      'Each house is drawn as its floors: the row nearest the yard is the ground floor. A cell is one apartment. Houses you have not come close to are plain grey.');
  }

  bar(ctx, x, y, w, label, v, col) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = `600 19px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText(label, x, y + 9);
    ctx.fillStyle = 'rgba(255,255,255,0.1)'; rr(ctx, x + 92, y, w - 92, 18, 7); ctx.fill();
    const k = Math.max(0, Math.min(1, v / 100));
    if (k > 0) { ctx.fillStyle = k < 0.2 ? '#e0574a' : col; rr(ctx, x + 92, y, Math.max(8, (w - 92) * k), 18, 7); ctx.fill(); }
  }

  costLine(ctx, cost, x, y, w, have, size = 18) {
    let cx = x;
    ctx.font = `500 ${size}px ${FONT}`; ctx.textAlign = 'left';
    for (const [id, n] of Object.entries(cost)) {
      const t = `${ITEMS[id].name} ${Math.min(have(id), 99)}/${n}`, tw = ctx.measureText(t).width;
      if (cx + tw > x + w) break;
      ctx.fillStyle = have(id) >= n ? '#8fd08a' : '#e8876a'; ctx.fillText(t, cx, y);
      cx += tw + 16;
    }
  }

  // Убежище: что сделано, шкалы, задание.
  drawHome(ctx) {
    const g = this.game, hm = g.home, nd = g.needs, have = (id) => hm.have(id);
    ctx.textAlign = 'left';
    let y = 124;
    const hereNew = hm.s && !hm.inside ? hm.here() : null;
    if (hm.s && !(hereNew && !hm.owns(hereNew.unit.key))) {
      const st = hm.st, u = hm.unit, Z = ZONES[hm.zone];
      ctx.fillStyle = '#ffffff'; ctx.font = `700 26px ${FONT}`; ctx.fillText(`${hm.list.length > 1 ? `Shelter ${hm.list.indexOf(hm.s) + 1} of ${hm.list.length}` : 'Your shelter'} — apartment ${u.num}, floor ${u.f + 1}`, 28, y, 430);
      if (hm.zone) { ctx.fillStyle = Z.color; ctx.font = `600 17px ${FONT}`; ctx.fillText(`${Z.name}${hm.need ? ` · shields of class ${hm.need} needed` : ''}`, 28, y + 26, 430); ctx.font = `700 26px ${FONT}`; }
      ctx.textAlign = 'right'; ctx.fillStyle = st.safe ? '#7fe08a' : '#e8b454'; ctx.fillText(st.safe ? 'SAFE' : 'NOT SAFE', 588, y);
      ctx.textAlign = 'left'; y += hm.zone ? 62 : 48;
      for (const s of st.steps) {
        ctx.fillStyle = s.done ? '#7fe08a' : '#e8876a'; ctx.font = `700 24px ${FONT}`; ctx.fillText(s.done ? '✓' : '○', 34, y);
        ctx.fillStyle = s.done ? 'rgba(255,255,255,0.7)' : '#ffffff'; ctx.font = `500 23px ${FONT}`; ctx.fillText(s.text, 70, y);
        y += st.steps.length > 4 ? 33 : 38;
      }
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = `400 19px ${FONT}`;
      y = this.wrap(ctx, hm.inside ? (st.safe ? 'Machines do not see through the shields. Shut the door, and the bed gives you the night: health, strength, a saved game. If you go down, you wake up here.' : 'Open windows glow amber while you are inside. BUILD has what goes into them.') : hm.list.length > 1 ? 'You are away from it. The green marks on the map are your shelters; the bright one is where you slept last — you wake up there.' : 'You are away from it. The green mark on the map is home.', 28, y + 6, 560, 26);
    } else {
      const h = hm.here();
      ctx.fillStyle = '#ffffff'; ctx.font = `700 28px ${FONT}`; ctx.fillText(hm.s ? 'A forward shelter?' : 'No shelter yet', 28, y); y += 44;
      ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `400 20px ${FONT}`;
      if (!h) y = this.wrap(ctx, 'Any apartment can be made safe: clear it, board up every window, bar the door, make a bed. Stand inside one and open this page — it will tell you what the place needs.', 28, y, 560, 27);
      else {
        ctx.fillStyle = '#ffffff'; ctx.font = `600 23px ${FONT}`; ctx.fillText(`Here: apartment ${h.unit.num}, floor ${h.unit.f + 1} — ${h.open} window${h.open === 1 ? '' : 's'}, ${h.unit.balcony ? 'a balcony' : 'no balcony'}`, 28, y, 560); y += 40;
        if (!h.v.ok) { ctx.fillStyle = '#e8876a'; ctx.font = `500 22px ${FONT}`; y = this.wrap(ctx, `Not a place to hold. ${WHY[h.v.why]}`, 28, y, 560, 28); }
        else {
          const zone = h.plan.b.zone || 0, beds = g.city.furniture(h.unit.key).some((f) => f.id === 'bed' || f.id === 'bed2' || f.id === 'sofa'), cost = safeCost(h.open, beds, zone);
          ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `400 20px ${FONT}`;
          y = this.wrap(ctx, `It can be held. ${zone >= 2 ? `${ZONES[zone].name}: every shield and the door need ${['steel', 'reinforced', 'armour'][zone - 2]} plating. ` : ''}${h.unit.f === 0 ? 'Ground floor: crawlers from the yard are close. ' : ''}${h.open > 5 ? 'Many windows — a lot of boards. ' : ''}To make it safe (you have / needed):`, 28, y, 560, 27);
          this.costLine(ctx, cost, 28, y + 6, 560, (id) => g.bag.count(id)); y += 44;
          this.button(28, y, 330, 58, 'CLAIM THIS PLACE', false, () => { hm.claim(); }, 'claim', 23);
          y += 76;
        }
      }
    }
    // задание
    const q = g.quest;
    ctx.fillStyle = 'rgba(255,255,255,0.06)'; rr(ctx, 28, 500, 560, 172, 12); ctx.fill();
    ctx.fillStyle = '#e8b454'; ctx.font = `700 18px ${FONT}`; ctx.textAlign = 'left';
    ctx.fillText(q ? `WHAT NEXT · ${QUESTS.indexOf(q) + 1} / ${QUESTS.length}` : 'WHAT NEXT', 44, 524);
    ctx.fillStyle = '#ffffff'; ctx.font = `700 25px ${FONT}`; ctx.fillText(q ? q.text : 'You have a home that holds.', 44, 558, 528);
    ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.font = `400 19px ${FONT}`;
    this.wrap(ctx, q ? q.hint : 'Keep it stocked. The city north of here is worse, and it is where the good things are.', 44, 592, 528, 25);
    // справа — время и шкалы
    const rx = 616;
    ctx.fillStyle = '#ffffff'; ctx.font = `700 28px ${FONT}`; ctx.fillText(`Day ${nd.day} · ${clockText(nd.t)}`, rx, 124);
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = `400 19px ${FONT}`; ctx.fillText(g.city.day > 0.5 ? 'Dark at nine.' : 'Night. Light at five.', rx, 156);
    this.bar(ctx, rx, 188, 356, 'Health', g.hp, '#6fbf5f');
    this.bar(ctx, rx, 222, 356, 'Food', nd.food, '#d9a441');
    this.bar(ctx, rx, 256, 356, 'Water', nd.water, '#5aa0d8');
    this.bar(ctx, rx, 290, 356, 'Energy', nd.energy, '#b58ad8');
    const best = nd.best((id) => g.bag.count(id));
    this.button(rx, 330, 356, 52, best ? `${FOOD[best].food > 0 ? 'EAT' : 'DRINK'}: ${ITEMS[best].name.toUpperCase()}` : 'NOTHING TO EAT OR DRINK', false, best ? () => g.eat(best) : null, 'eat', 20);
    if (hm.s) {
      const why = hm.cantSleep();
      this.button(rx, 394, 356, 52, 'SLEEP UNTIL MORNING', false, () => { if (g.sleep()) g.toggleMenu(); }, 'sleep', 20);
      ctx.fillStyle = why ? '#e8876a' : '#8fd08a'; ctx.font = `400 18px ${FONT}`; ctx.textAlign = 'left';
      this.wrap(ctx, why || 'The place is shut and quiet.', rx, 470, 356, 23);
      // переход в другие свои убежища — на карте: нажать на убежище
      if (hm.list.length > 1) this.button(rx, 536, 356, 50, `TRAVEL: ${hm.list.length - 1} OTHER SHELTER${hm.list.length > 2 ? 'S' : ''} ON THE MAP`, false, () => { this.tab = 'map'; this.block = false; this.msel = ''; }, 'go-map', 16);
      this.button(rx, 620, 356, 46, this.sure ? 'REALLY LEAVE IT? ALL BUILT IS LOST' : 'ABANDON THIS SHELTER', false, () => { if (this.sure) { hm.abandon(); this.sure = false; } else this.sure = true; }, 'abandon', 17);
    }
  }

  // Вкладка QUEST: все задания (journal.js) — идущие и сделанные, люди с радио и журнал.
  drawQuest(ctx) {
    const g = this.game, L = questLog(g), T = [['on', `ACTIVE ${L.on.length}`], ['done', `DONE ${L.done.length}`], ['people', 'PEOPLE'], ['log', 'JOURNAL']];
    T.forEach(([id, label], i) => this.button(28 + i * 238, 96, 230, 42, label, this.qtab === id, () => { this.qtab = id; this.jsel = ''; }, `qt-${id}`, 18));
    ctx.textAlign = 'left';
    if (this.qtab === 'people') { this.drawPeople(ctx); return; }
    if (this.qtab === 'log') { this.drawLog(ctx); return; }
    const now = this.questNow(), all = L[this.qtab], list = [...all.filter((q) => q.id === now), ...all.filter((q) => q.id !== now)], VIS = 7, RH = 74, y0 = 152;
    if (!list.length) { ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `400 19px ${FONT}`; this.wrap(ctx, this.qtab === 'done' ? 'Nothing finished yet.' : 'Nothing to do right now. Walk around: people, letters and trouble turn up by themselves.', 28, 176, 540, 26); return; }
    const sel = list.find((q) => q.id === this.jsel) || list.find((q) => q.id === now) || list[0];
    const s0 = this.scrolled(ctx, `quest-${this.qtab}`, list.length, VIS, 556, y0, VIS * RH - 8, 28), w = list.length > VIS ? 520 : 564;
    list.slice(s0, s0 + VIS).forEach((q, k) => {
      const y = y0 + k * RH, on = q.id === sel.id, id = `qs-${q.id}`, done = q.state === 'done', d = q.at ? Math.round(Math.hypot(q.at.x - g.body.x, q.at.z - g.body.z)) : 0;
      ctx.fillStyle = on ? 'rgba(232,180,84,0.24)' : this.hover === id ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)'; rr(ctx, 28, y, w, RH - 8, 10); ctx.fill();
      ctx.fillStyle = done ? '#5a6068' : q.color; rr(ctx, 28, y, 6, RH - 8, 3); ctx.fill();
      ctx.textAlign = 'right'; ctx.font = `600 15px ${FONT}`; ctx.fillStyle = q.id === now ? '#ffd24a' : 'rgba(255,255,255,0.55)';
      ctx.fillText(done ? '✓' : q.id === now ? `NOW${d ? ` · ${d} m` : ''}` : d ? `${d} m` : '', 28 + w - 14, y + 21);
      ctx.textAlign = 'left'; ctx.fillStyle = done ? 'rgba(255,255,255,0.55)' : '#ffffff'; ctx.font = `700 20px ${FONT}`; ctx.fillText(q.title, 46, y + 21, w - 150);
      ctx.font = `400 16px ${FONT}`; ctx.fillStyle = q.state === 'ready' ? '#8fd08a' : 'rgba(255,255,255,0.6)'; ctx.fillText(`${q.group === 'people' && q.from ? q.from : GROUP[q.group]} · ${q.line}`, 46, y + 47, w - 32);
      this.zones.push({ x: 28, y, w, h: RH - 8, id, fn: () => { this.jsel = q.id; } });
    });
    this.questCard(ctx, sel, now);
  }
  // Что ведёт игрока сейчас — id задания или ''.
  questNow() {
    const g = this.game, s = g.save;
    return s.goal ? 'goal' : s.track || (g.quest ? 'start' : g.people.leadId() || (!s.cache ? 'cache' : !g.people.folk.met('vera') ? 'find:vera' : !s.market ? 'market' : ''));
  }
  // Карточка задания справа: кто просит, что делать по шагам, где это.
  questCard(ctx, q, now) {
    const g = this.game, x = 616, w = 356, b = g.body, bottom = q.state === 'done' ? 660 : q.at || q.report || q.who ? 520 : 600;
    ctx.fillStyle = 'rgba(255,255,255,0.06)'; rr(ctx, x - 14, 152, w + 28, 520, 12); ctx.fill();
    ctx.textAlign = 'left'; ctx.fillStyle = q.color; ctx.font = `700 15px ${FONT}`; ctx.fillText((q.from || GROUP[q.group]).toUpperCase(), x, 176, w);
    ctx.fillStyle = '#ffffff'; ctx.font = `700 24px ${FONT}`; let y = this.wrap(ctx, q.title, x, 206, w, 28) + 4;
    for (const st of q.steps) {
      if (y > bottom) break;
      ctx.font = `600 17px ${FONT}`; ctx.fillStyle = st.done ? '#8fd08a' : '#e8b454'; ctx.fillText(st.done ? '✓' : '○', x, y);
      ctx.fillStyle = st.done ? 'rgba(255,255,255,0.45)' : '#ffffff'; y = this.wrap(ctx, st.t, x + 24, y, w - 24, 22) + 2;
    }
    y += 8;
    const para = (text, color) => { ctx.font = `400 17px ${FONT}`; ctx.fillStyle = color; for (const t of this.lines(ctx, text, w)) { if (y > bottom) return; ctx.fillText(t, x, y); y += 22; } y += 6; };
    para(q.text, 'rgba(255,255,255,0.75)');
    if (q.note) para(q.note, 'rgba(255,255,255,0.55)');
    if (q.state === 'done') return;
    if (q.at) { ctx.fillStyle = '#ffd24a'; ctx.font = `600 16px ${FONT}`; ctx.fillText(`${q.at.label} · ${Math.round(Math.hypot(q.at.x - b.x, q.at.z - b.z))} m`, x, 546, w); }
    // рядом с тем, кто просил, — поговорить; у радио — доложить
    const near = q.who && g.people.near(3.5) === q.who, act = near ? ['TALK', () => g.people.talk(q.who)] : q.report && g.home.station('radio') ? ['REPORT', () => g.people.report()] : null;
    if (act) this.button(x, 564, w, 46, act[0], true, act[1], 'q-act', 20);
    else if (q.at) this.button(x, 564, w, 46, 'SHOW ON THE MAP', false, () => this.showAt(q.at), 'q-map', 18);
    const on = q.id === now, auto = on && !g.save.track && !g.save.goal;
    this.button(x, 618, w, 46, auto ? 'THIS IS YOUR GOAL NOW' : on ? 'STOP FOLLOWING' : 'MAKE IT MY GOAL', on, auto ? null : () => g.trackQuest(on ? '' : q.id), 'q-track', 18);
  }
  // Карта города с местом at посередине.
  showAt(at) { this.tab = 'map'; this.block = false; this.msel = ''; this.mz = Math.max(this.mz, 3); this.mc = { x: at.x, z: at.z }; this.mapLook(); this.map.moved(); }

  // Журнал: письма и то, что рассказали люди; после Узла сверху — что стало с каждым (node.js epilogue).
  drawLog(ctx) {
    const g = this.game, f = g.people.folk, rows = [], add = (text, font, color, gap) => { ctx.font = font; this.lines(ctx, text, 880).forEach((t, k) => rows.push([t, font, color, k ? 0 : gap])); };
    const F = `400 19px ${FONT}`, B = `700 18px ${FONT}`;
    if (g.save.node && g.save.node.ended) { add(STORY.end, F, '#d070ff', 0); for (const line of epilogue(f)) add(line, F, 'rgba(255,255,255,0.8)', 6); }
    for (const e of f.s.log.slice().reverse()) {
      const L = e.startsWith('note:') ? g.letter(e) : null, text = L ? L.text : STORY[e];
      if (!text || (e === 'end' && rows.length)) continue;
      if (L) add(`Letter — ${L.name}, apartment ${L.num}`, B, '#e9e2a8', 14);
      add(text, F, 'rgba(255,255,255,0.8)', L ? 0 : 14);
    }
    if (!rows.length) add('What people tell you and the letters you find are written here.', F, 'rgba(255,255,255,0.6)', 0);
    const LH = 25, top = 168, bottom = 664;
    let n = 0, h = 0;
    for (let k = rows.length - 1; k >= 0 && h + LH + rows[k][3] <= bottom - top; k--) { h += LH + rows[k][3]; n++; }
    const s0 = this.scrolled(ctx, 'quest-log', rows.length, n, 936, 152, 520, 28);
    ctx.textAlign = 'left';
    for (let k = s0, y = top; k < rows.length; k++) { const [t, font, color, gap] = rows[k]; if (k > s0) y += gap; if (y > bottom) break; ctx.font = font; ctx.fillStyle = color; ctx.fillText(t, 28, y); y += LH; }
  }

  // Люди: кого знаешь, есть ли у них дело; справа — радио.
  drawPeople(ctx) {
    const g = this.game, P = g.people, f = P.folk, b = g.body, radio = P.radioOn(), near = P.near(3.5), shown = WHO.filter((w) => f.shown(w, radio));
    let y = 152;
    if (!shown.length) { ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `400 19px ${FONT}`; this.wrap(ctx, 'Nobody yet. Survivors give themselves away: smoke over a roof by day, a sign painted by a door, a lit window at night. A radio set hears them from across the district.', 28, y + 24, 550, 26); }
    for (const who of shown) {
      const F = FOLK[who], a = P.where(who), met = f.met(who), act = f.active(who), d = a ? Math.round(Math.hypot(a.ex - b.x, a.ez - b.z)) : 0, ready = act && f.ready(act, P.ctx());
      ctx.textAlign = 'left';      // (кнопка прошлой строки ставит выравнивание по середине)
      ctx.fillStyle = 'rgba(255,255,255,0.06)'; rr(ctx, 28, y, 560, 86, 10); ctx.fill();
      ctx.fillStyle = '#f2d08a'; ctx.font = `700 22px ${FONT}`; ctx.fillText(met ? F.name : `${F.name}?`, 42, y + 22);
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `400 16px ${FONT}`; ctx.fillText(met ? F.about : `Not met · look for ${F.signText}`, 42, y + 46, 530);
      ctx.fillStyle = ready ? '#8fd08a' : act ? '#e8b454' : 'rgba(255,255,255,0.45)'; ctx.fillText(act ? `${JOBS[act].title}${ready ? ' — done, go back' : ''}` : !met ? '' : f.offer(who) ? 'Has work for you' : 'No work right now', 42, y + 68, 380);
      ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillText(`${met && a ? `apartment ${a.num}, floor ${a.f + 1} · ` : ''}${d} m`, 574, y + 22); ctx.textAlign = 'left';
      if (near === who) this.button(438, y + 46, 136, 34, 'TALK', true, () => P.talk(who), `talk-${who}`, 18);
      y += 94;
    }
    const rx = 616;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.06)'; rr(ctx, rx, 152, 356, 330, 12); ctx.fill();
    ctx.fillStyle = '#7fd4ff'; ctx.font = `700 18px ${FONT}`; ctx.fillText('RADIO', rx + 14, 178);
    if (radio) { ctx.textAlign = 'right'; ctx.fillStyle = '#9fc4e0'; ctx.font = `500 15px ${FONT}`; ctx.fillText(`Today: ${g.forecast()}`, rx + 342, 178, 250); ctx.textAlign = 'left'; }
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `400 17px ${FONT}`;
    const R = f.s.radio, q = R.job ? questOf(g, 'radio') : null, at = g.home.station('radio');
    if (!f.has('radio')) this.wrap(ctx, 'You have no radio set. Somebody who still listens to one could teach you to build it.', rx + 14, 210, 328, 23);
    else if (!radio) this.wrap(ctx, 'You know how to build a radio set: BUILD, at home. Two electronics, three wire, plastic and tape.', rx + 14, 210, 328, 23);
    else if (!q) this.wrap(ctx, `Static. Requests come in the morning${R.n ? ` — ${R.n} answered` : ''}. Survivors you have not met are marked on the map: you can hear them.`, rx + 14, 210, 328, 23);
    else {
      const ry = this.wrap(ctx, q.text, rx + 14, 210, 328, 23);
      ctx.fillStyle = q.report ? '#8fd08a' : '#e8b454'; this.wrap(ctx, `${q.line}.`, rx + 14, ry + 6, 328, 23);
      if (q.report) this.button(rx + 14, 422, 328, 46, at ? 'REPORT' : 'REPORT — AT THE RADIO', !!at, at ? () => P.report() : null, 'report', 18);
    }
  }

  // Разговор: реплика выжившего слева, ответы-кнопки справа; обмен — список предложений.
  drawTalk(ctx) {
    const g = this.game, P = g.people, t = this.talk;
    if (!t) { this.tab = 'quest'; this.drawQuest(ctx); return; }
    const F = FOLK[t.who];
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.06)'; rr(ctx, 28, 98, 560, 574, 12); ctx.fill();
    ctx.fillStyle = '#f2d08a'; ctx.font = `700 30px ${FONT}`; ctx.fillText(F.name, 48, 136);
    if (t.node === 'trade') {
      const f = P.folk, day = g.needs.day;
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `400 18px ${FONT}`; ctx.fillText('What I can spare today, and what I need for it.', 48, 170, 520);
      (TRADE[t.who] || []).forEach((o, i) => {
        const y = 196 + i * 86, left = f.left(o, day), can = left > 0 && Object.entries(o.give).every(([k, n]) => g.bag.count(k) >= n);
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(255,255,255,0.05)'; rr(ctx, 44, y, 528, 76, 10); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.font = `600 19px ${FONT}`; ctx.fillText(`${Object.entries(o.get).map(([k, n]) => `${n} ${ITEMS[k].name}`).join(' + ')}`, 58, y + 24, 330);
        ctx.font = `400 16px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.fillText(`for ${Object.entries(o.give).map(([k, n]) => `${n} ${ITEMS[k].name}`).join(' + ')} · ${left} left today`, 58, y + 52, 330);
        this.button(410, y + 16, 150, 44, 'TRADE', false, can ? () => P.trade(o.id) : null, `tr-${o.id}`, 18);
      });
      this.button(616, 520, 356, 58, 'BACK', false, () => { t.node = 'hub'; }, 'tr-back', 20);
      this.button(616, 590, 356, 58, 'GOODBYE', false, () => P.act({ bye: true }), 'tr-bye', 20);
      return;
    }
    const v = P.view();
    ctx.fillStyle = '#ffffff'; ctx.font = `400 23px ${FONT}`;
    this.wrap(ctx, v.say, 48, 182, 520, 32);
    v.ans.forEach((a, i) => this.button(616, 98 + i * 96, 356, 84, '', false, () => P.act(a.act), `ans-${i}`));
    // подпись кнопок в две строки: ответы бывают длинными
    v.ans.forEach((a, i) => {
      const y = 98 + i * 96, hot = this.hover === `ans-${i}`;
      ctx.fillStyle = hot ? '#ffffff' : 'rgba(255,255,255,0.88)'; ctx.font = `600 19px ${FONT}`; ctx.textAlign = 'left';
      const lines = []; let line = '';
      for (const w of a.text.split(' ')) { const tt = line ? `${line} ${w}` : w; if (ctx.measureText(tt).width > 324 && line) { lines.push(line); line = w; } else line = tt; }
      if (line) lines.push(line);
      lines.slice(0, 3).forEach((l, k) => ctx.fillText(l, 632, y + 42 + (k - (Math.min(3, lines.length) - 1) / 2) * 24));
    });
  }

  // Постройка: что можно поставить и сколько это стоит.
  drawBuild(ctx) {
    // обшивка дальних районов — в списке, как только игрок дошёл до района, где она нужна
    const g = this.game, hm = g.home, have = (id) => hm.have(id), far = g.save.far || 0;
    const kinds = Object.keys(BUILD).filter((k) => (!BUILD[k].need || g.people.folk.has(BUILD[k].need)) && (k !== 'plate2' || far >= 2) && (k !== 'plate3' || far >= 3));
    const step = 48, vis = Math.floor(588 / step), sc = this.scrolled(ctx, 'build', kinds.length, vis, 552, 96, vis * step - 4), LW = kinds.length > vis ? 516 : 560;
    kinds.forEach((k, j) => {
      const i = j - sc;
      if (i < 0 || i >= vis) return;
      const d = BUILD[k], y = 96 + i * step, id = `b-${k}`, on = this.bsel === k;
      ctx.fillStyle = on ? 'rgba(232,180,84,0.35)' : this.hover === id ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.07)';
      rr(ctx, 28, y, LW, step - 4, 10); ctx.fill();
      const lock = d.bp && !g.bag.keys.has(`bp:${d.bp}`);      // по чертежу, которого нет: «?», как в CRAFT
      ctx.textAlign = 'left'; ctx.fillStyle = lock ? '#7fd4ff' : '#ffffff'; ctx.font = `700 ${step < 44 ? 17 : 19}px ${FONT}`; ctx.fillText(`${lock ? '? ' : ''}${d.name}`, 42, y + (step < 44 ? 11 : 14));
      const n = isTurret(k) ? g.save.turrets.filter((t) => t.k === k).length : isFree(k) ? (g.save.traps || []).filter((t) => (t.k || 'trap') === k).length : d.where === 'plate' ? (hm.s ? hm.s.list.filter((st) => (st.m || 0) >= (d.lvl || 1)).length : 0) : hm.count(k);
      ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = `500 16px ${FONT}`;
      ctx.fillText(k === 'shield' && hm.s ? `${n} / ${hm.ops.length} windows` : n ? (isFree(k) ? `set ${n}` : d.where === 'plate' ? `plated ${n}` : `built ${n}`) : '', LW + 14, y + 14);
      this.costLine(ctx, d.cost, 42, y + step - 15, LW - 30, have, step < 44 ? 14 : 16);
      this.zones.push({ x: 28, y, w: LW, h: step - 4, id, fn: () => { this.bsel = k; } });
    });
    const rx = 616, d = BUILD[this.bsel];
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff'; ctx.font = `700 28px ${FONT}`; ctx.fillText(d.name, rx, 124, 356);
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `400 19px ${FONT}`;
    let y = this.wrap(ctx, d.about, rx, 162, 356, 25);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    y = this.wrap(ctx, `${{ opening: 'Goes into a window.', door: 'Goes on the entrance door.', floor: 'Stands on the floor.', balcony: 'Stands on the balcony.', ground: isTurret(this.bsel) ? 'Stands anywhere.' : 'Lies anywhere.', stick: 'Sticks to anything within reach.', wire: 'Goes between two walls.', plate: 'Goes over a finished shield or bar.' }[d.where]} ${d.hits > 1 ? `${d.hits} blows of a hammer finish it — they are heard from the street.` : d.hits ? 'One blow of a hammer finishes it.' : 'Ready as soon as it is laid.'}`, rx, y + 8, 356, 25);
    if (d.bp && !g.bag.keys.has(`bp:${d.bp}`)) { ctx.fillStyle = '#7fd4ff'; this.wrap(ctx, `Blueprint needed. ${bpHint(d.bp)}`, rx, y + 12, 356, 25); }
    else if (isFree(this.bsel)) this.button(rx, 480, 356, 58, 'PLACE IT', false, () => { if (hm.start(this.bsel)) g.closeMenu(); }, 'place', 23);
    else if (!hm.s) { ctx.fillStyle = '#e8876a'; this.wrap(ctx, 'You have no shelter yet. HOME tells you whether the place you stand in will do.', rx, y + 12, 356, 25); }
    else {
      this.button(rx, 480, 356, 58, 'PLACE IT', false, () => { if (hm.start(this.bsel)) g.closeMenu(); }, 'place', 23);
      ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = `400 18px ${FONT}`;
      this.wrap(ctx, `Materials come from the bag and from the crates here. A crowbar takes your own work apart and gives everything back.${g.bag.count('hammer') ? '' : ' You have no hammer.'}`, rx, 566, 356, 23);
    }
  }

  // Рецепты: что из чего и где делают — по страницам станков. Сделать можно то, для чего рядом есть станок.
  // Рецепт по чертежу, которого нет, — строка с «?»: карточка говорит, в каких зданиях его искать.
  drawCraft(ctx) {
    const g = this.game, hm = g.home, have = (id) => hm.have(id), has = (id) => g.bag.keys.has(id);
    const near = { hand: true }; for (const k of ['bench', 'stove', 'anvil', 'press', 'breaker']) near[k] = !!hm.station(k);
    const pageOf = (r) => (r.repair ? 'repair' : r.at);
    CRAFT_TABS.forEach(([id, label], i) => {
      const n = RECIPES.filter((r) => pageOf(r) === id && !known(r, has)).length;
      this.button(28 + i * 80, 96, 76, 40, `${label}${n ? ' ?' : ''}`, this.station === id, () => { this.station = id; this.armed = null; if (id !== 'breaker') this.rsel = RECIPES.findIndex((r) => pageOf(r) === id); }, `cs-${id}`, 16);
      if (id !== 'hand' && id !== 'repair' && near[id]) { ctx.fillStyle = '#8fd08a'; ctx.beginPath(); ctx.arc(28 + i * 80 + 68, 104, 4, 0, 6.283); ctx.fill(); }
    });
    if (this.station === 'breaker') { this.drawBreaker(ctx, near.breaker); return; }
    if (pageOf(RECIPES[this.rsel]) !== this.station) this.rsel = Math.max(0, RECIPES.findIndex((r) => pageOf(r) === this.station));
    let row = 0;
    const list = RECIPES.filter((r) => pageOf(r) === this.station), vis = 13, sc = this.scrolled(ctx, `craft-${this.station}`, list.length, vis, 552, 146, vis * 40 - 4), LW = list.length > vis ? 516 : 560;
    RECIPES.forEach((r, i) => {
      if (pageOf(r) !== this.station) return;
      const rw = row++ - sc;
      if (rw < 0 || rw >= vis) return;
      const y = 146 + rw * 40, id = `r-${i}`, on = this.rsel === i, kn = known(r, has), can = kn && near[r.at] && canMake(r, have) && !g.canCraft(r);
      ctx.fillStyle = on ? 'rgba(232,180,84,0.35)' : this.hover === id ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)';
      rr(ctx, 28, y, LW, 36, 8); ctx.fill();
      ctx.textAlign = 'left'; ctx.fillStyle = !kn ? '#7fd4ff' : can ? '#ffffff' : 'rgba(255,255,255,0.45)'; ctx.font = `600 20px ${FONT}`;
      ctx.fillText(`${kn ? '' : '?  '}${recipeName(r)}`, 42, y + 19, 330);
      ctx.textAlign = 'right'; ctx.fillStyle = !kn ? 'rgba(127,212,255,0.8)' : near[r.at] ? 'rgba(143,208,138,0.9)' : 'rgba(255,255,255,0.4)'; ctx.font = `500 17px ${FONT}`;
      ctx.fillText(kn ? AT[r.at] : 'blueprint needed', LW + 14, y + 19);
      this.zones.push({ x: 28, y, w: LW, h: 36, id, fn: () => { this.rsel = i; } });
    });
    const rx = 616, r = RECIPES[this.rsel], item = r.up ? null : ITEMS[r.out || r.repair], kn = known(r, has);
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff'; ctx.font = `700 28px ${FONT}`;
    ctx.fillText(recipeName(r), rx, 124, 356);
    if (item) this.icon(ctx, r.out || r.repair, rx + 300, 196, 90);
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `500 20px ${FONT}`; ctx.fillText(r.at === 'hand' ? 'Made by hand, anywhere' : `Needs ${/^[aeiou]/.test(AT[r.at]) ? 'an' : 'a'} ${AT[r.at]} within reach`, rx, 160, 260);
    let y = 204;
    if (!kn) {
      // чертежа нет: где его искать и кнопка «отметить на карте» — ближайшее из таких зданий
      ctx.fillStyle = '#7fd4ff'; ctx.font = `500 20px ${FONT}`;
      y = this.wrap(ctx, `You do not know how yet. ${bpHint(r.bp)}`, rx, y, 250, 26);
      const b = g.body, list = bpWhere(g.seed, r.bp).map((p) => { const f = footprint(p.b); return [p, Math.hypot((f[0] + f[1]) / 2 - b.x, (f[2] + f[3]) / 2 - b.z)]; }).sort((a, c) => a[1] - c[1]);
      ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `400 18px ${FONT}`;
      for (const [p, d] of list) { ctx.fillText(`${USES[p.use].name} — ${Math.round(d)} m${g.save.goal === p.id ? ' · your goal' : ''}`, rx, y + 8, 356); y += 26; }
      if (list.length) this.button(rx, 500, 356, 58, 'MARK THE NEAREST ON THE MAP', false, () => { g.setGoal(list[0][0].id); this.msel = list[0][0].id; this.tab = 'map'; this.block = false; }, 'bpgoal', 20);
      return;
    }
    for (const [id, n] of Object.entries(r.cost)) {
      ctx.fillStyle = have(id) >= n ? '#8fd08a' : '#e8876a'; ctx.font = `500 21px ${FONT}`;
      ctx.fillText(`${ITEMS[id].name}  ${have(id)} / ${n}`, rx, y, 250); y += 30;
    }
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `400 18px ${FONT}`;
    if (!r.repair && !r.up && WEAPONS[r.out]) {
      // оружие: вместо описания — характеристики и шансы грейда
      ctx.fillStyle = 'rgba(255,255,255,0.78)'; ctx.font = `400 16px ${FONT}`; y += 8;
      for (const row of weaponStats(r.out, { dur: WEAPONS[r.out].dur * g.mods.dur, mods: g.mods })) y = this.wrap(ctx, row, rx, y, 356, 19) + 2;
      ctx.fillStyle = '#e8b454'; y = this.wrap(ctx, `Comes out ${gradeOddsText(g.craftU(r))}`, rx, y + 2, 356, 19);
    } else y = this.wrap(ctx, r.repair ? 'Brings it back to new. Worn things hit weaker; worn out, they do nothing.' : r.up ? UPS[r.up].about : item.about, rx, y + 14, 356, 24);
    const lack = Object.entries(r.cost).find(([id, n]) => have(id) < n);
    if (lack && y < 420 && !WEAPONS[r.out]) { ctx.fillStyle = 'rgba(255,255,255,0.45)'; y = this.wrap(ctx, `${ITEMS[lack[0]].name}: ${[].concat(whereFrom(lack[0])).join(' ')}`, rx, y + 6, 356, 22); }
    const why = !near[r.at] ? `No ${AT[r.at]} here` : g.canCraft(r) || (!canMake(r, have) ? 'Not enough materials' : '');
    this.button(rx, 500, 356, 58, r.repair ? 'REPAIR' : 'MAKE', false, () => g.craft(r), 'make', 23);
    ctx.textAlign = 'left';
    if (why) { ctx.fillStyle = '#e8876a'; ctx.font = `400 19px ${FONT}`; ctx.fillText(why, rx, 584, 356); }
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = `400 17px ${FONT}`;
    this.wrap(ctx, 'Firearms are not made — only found. A station takes from the bag and from the crates of the shelter. The green dot marks a station within reach.', rx, 618, 356, 22);
  }

  // Разборочный станок: слева — что он возьмёт из сумки и ящиков, справа — что из этого выйдет.
  drawBreaker(ctx, near) {
    const g = this.game, list = g.breakList(), vis = 13, rx = 616;
    const sc = this.scrolled(ctx, 'craft-breaker', list.length, vis, 552, 146, vis * 40 - 4, 28), LW = list.length > vis ? 516 : 560;
    const nameOf = (e) => { const q = gradeOf(e.c); return `${q > 0 ? `${GRADES[q].name} ` : ''}${ITEMS[e.id].name}`; };
    let cur = list.find((e) => e.key === this.xsel) || null;
    list.slice(sc, sc + vis).forEach((e, k) => {
      const y = 146 + k * 40, id = `x-${sc + k}`, q = gradeOf(e.c);
      ctx.fillStyle = cur === e ? 'rgba(232,180,84,0.35)' : this.hover === id ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)';
      rr(ctx, 28, y, LW, 36, 8); ctx.fill();
      this.icon(ctx, e.id, 50, y + 18, 28);
      ctx.textAlign = 'left'; ctx.fillStyle = q > 0 ? GRADES[q].color : '#ffffff'; ctx.font = `600 20px ${FONT}`; ctx.fillText(`${nameOf(e)}${e.n > 1 ? `  ×${e.n}` : ''}`, 76, y + 19, LW - 230);
      ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = `500 16px ${FONT}`;
      ctx.fillText(e.heap ? '' : `${e.shown === null ? '' : `${Math.ceil(e.cond * 100)}% · `}${e.bag === g.bag ? 'bag' : 'crate'}`, LW + 14, y + 19);
      this.zones.push({ x: 28, y, w: LW, h: 36, id, fn: () => { this.xsel = e.key; this.armed = null; } });
    });
    ctx.textAlign = 'left';
    if (!cur) {
      ctx.fillStyle = '#ffffff'; ctx.font = `700 28px ${FONT}`; ctx.fillText('Breaker', rx, 124, 356);
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `400 19px ${FONT}`;
      let y = this.wrap(ctx, 'Takes a thing apart into what it was made of. About half comes back; the better its condition, the more. A firearm gives parts, iron, a spring, and whatever was fitted or loaded.', rx, 162, 356, 25);
      y = this.wrap(ctx, list.length ? 'Choose a thing on the left. Weapons in your slots are safe: put one in the bag (GEAR) to see it here.' : 'Nothing to take apart in the bag or the crates here. Weapons in your slots are safe: put one in the bag (GEAR) to see it here.', rx, y + 12, 356, 25);
      if (!near) { ctx.fillStyle = '#e8876a'; this.wrap(ctx, 'No breaker within reach. BUILD → Breaker, in a shelter.', rx, y + 12, 356, 25); }
      return;
    }
    const q = gradeOf(cur.c), min = lot(cur.id), show = (n, y) => {
      const out = Object.entries(g.breakGives(cur, n));
      if (!out.length) { ctx.fillStyle = '#e8876a'; ctx.font = `400 19px ${FONT}`; return this.wrap(ctx, cur.heap ? `Too few: it takes ${min} to get anything.` : 'Too worn: nothing would be left.', rx, y, 356, 24); }
      for (const [id, k] of out) { this.icon(ctx, id, rx + 16, y, 28); ctx.fillStyle = '#8fd08a'; ctx.font = `500 20px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText(`${k}  ${ITEMS[id].name}`, rx + 40, y, 310); y += 30; }
      return y;
    };
    ctx.fillStyle = q > 0 ? GRADES[q].color : '#ffffff'; ctx.font = `700 28px ${FONT}`; ctx.fillText(nameOf(cur), rx, 124, 356);
    this.icon(ctx, cur.id, rx + 310, 176, 76);
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `500 18px ${FONT}`; ctx.fillText(cur.heap ? `${cur.n} in the bag and the crates` : cur.shown === null ? 'One piece' : `Condition ${Math.ceil(cur.cond * 100)}%`, rx, 158, 270);
    const few = cur.heap && fullLot(cur.id) < cur.n ? fullLot(cur.id) : 0;
    let y = 200;
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = `600 18px ${FONT}`; ctx.fillText(cur.heap ? `All ${cur.n} give` : 'It gives', rx, y); y = show(cur.n, y + 30);
    if (few && y < 380) { ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = `600 18px ${FONT}`; ctx.fillText(`${few} give`, rx, y + 6); y = show(few, y + 34); }
    const go = (n) => { if (g.breakDown(cur, n) && (!cur.heap || !g.home.have(cur.id))) this.xsel = null; };
    if (cur.n >= min && Object.keys(g.breakGives(cur, cur.n)).length) {
      if (few) this.button(rx, 500, 174, 58, `BREAK ${few}`, false, () => go(few), 'break1', 21);
      this.doom(few ? rx + 182 : rx, 500, few ? 174 : 356, 58, cur.heap ? `BREAK ALL ${cur.n}` : 'BREAK IT DOWN', 'REALLY?', `brk${cur.key}`, () => go(cur.n), 'breakall', 21);
    }
    ctx.textAlign = 'left';
    if (!near) { ctx.fillStyle = '#e8876a'; ctx.font = `400 19px ${FONT}`; ctx.fillText('No breaker within reach', rx, 584, 356); }
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = `400 17px ${FONT}`;
    this.wrap(ctx, cur.heap ? 'Small things are counted by the lot: what does not make a whole piece is lost, so break many at once.' : 'What comes out goes into the bag, then the crates, then to the floor.', rx, 618, 356, 22);
  }

  // Навыки: четыре ветки растут от дела. Счётчик, до следующей ступени, что дают ступени.
  drawSkills(ctx) {
    const g = this.game, p = g.save.perks;
    BRANCHES.forEach((br, i) => {
      // столбцы во всю ширину: четыре ветки по 230 точек
      const CW = (W - 56 - (BRANCHES.length - 1) * 12) / BRANCHES.length, IW = CW - 36;
      const P = PERKS[br], x = 28 + i * (CW + 12), n = p[br] || 0, t = tierOf(br, n), next = P.steps[t];
      ctx.fillStyle = 'rgba(255,255,255,0.06)'; rr(ctx, x, 100, CW, 516, 14); ctx.fill();
      ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff'; ctx.font = `700 26px ${FONT}`; ctx.fillText(P.name, x + 18, 132, IW);
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `400 16px ${FONT}`;
      const y0 = this.wrap(ctx, `Grows with: ${P.by}.`, x + 18, 164, IW, 20);
      ctx.fillStyle = 'rgba(255,255,255,0.1)'; rr(ctx, x + 18, y0 + 4, IW, 16, 7); ctx.fill();
      const k = next ? Math.min(1, n / next) : 1;
      if (k > 0) { ctx.fillStyle = '#e8b454'; rr(ctx, x + 18, y0 + 4, Math.max(8, IW * k), 16, 7); ctx.fill(); }
      ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = `600 16px ${FONT}`; ctx.fillText(next ? `${n} / ${next}` : `${n} — all open`, x + 18, y0 + 38, IW);
      P.tiers.forEach(([name, text], j) => {
        const y = y0 + 58 + j * 112, open = j < t;
        ctx.fillStyle = open ? 'rgba(232,180,84,0.22)' : 'rgba(255,255,255,0.05)'; rr(ctx, x + 10, y, CW - 20, 104, 10); ctx.fill();
        ctx.fillStyle = open ? '#ffd24a' : 'rgba(255,255,255,0.55)'; ctx.font = `700 18px ${FONT}`; ctx.fillText(`${open ? '✓ ' : ''}${name}`, x + 20, y + 22, IW - 46);
        ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = `500 15px ${FONT}`; ctx.fillText(open ? '' : `at ${P.steps[j]}`, x + CW - 20, y + 22); ctx.textAlign = 'left';
        ctx.fillStyle = open ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.5)'; ctx.font = `400 16px ${FONT}`;
        this.wrap(ctx, text, x + 20, y + 48, IW + 4, 19);
      });
    });
    ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = `400 18px ${FONT}`;
    ctx.fillText('Nothing to spend: a step opens by itself and stays.', 28, 650);
  }

  // Справка: короткие страницы о том, как здесь выживают.
  // Настройка колец быстрого доступа (quick.js): слева — кольцо (два, переключаются), справа — что положить в
  // выбранное место. Одно действие — в одном месте: положенное туда, где оно уже было, меняется местами.
  drawQuick(ctx) {
    const g = this.game, q = g.save.quick, items = g.quickItems(), page = this.qview, base = page * QUICK.ring;
    this.button(28, 96, 150, 44, 'RING 1', page === 0, () => { this.qview = 0; this.qsel = this.qsel % QUICK.ring; }, 'qr0', 19);
    this.button(186, 96, 150, 44, 'RING 2', page === 1, () => { this.qview = 1; this.qsel = QUICK.ring + (this.qsel % QUICK.ring); }, 'qr1', 19);
    if (Math.floor(this.qsel / QUICK.ring) !== page || isNav(this.qsel)) this.qsel = base + (isNav(base) ? 1 : 0);
    const CX = 268, CY = 404, R = 178, T = 96, where = (at) => `ring ${Math.floor(at / QUICK.ring) + 1}, place ${(at % QUICK.ring) + 1}`;
    ctx.beginPath(); ctx.arc(CX, CY, R + 66, 0, 6.2832); ctx.fillStyle = 'rgba(255,255,255,0.04)'; ctx.fill();
    for (let k = 0; k < QUICK.ring; k++) {
      const i = base + k, a = k * Math.PI * 2 / QUICK.ring, x = CX + Math.sin(a) * R - T / 2, y = CY - Math.cos(a) * R - T / 2, it = items[i], id = `qs-${i}`, hot = this.hover === id;
      if (isNav(i)) {
        ctx.fillStyle = hot ? 'rgba(60,100,140,0.95)' : 'rgba(40,70,100,0.9)'; rr(ctx, x, y, T, T, 14); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.font = `800 40px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(page ? '◀' : '▶', x + T / 2, y + T / 2);
        if (hot) this.tip = { text: page ? 'To ring 1' : 'To ring 2', sub: 'in the headset: rest on the arrow for a second', x: x + T / 2, y: y + T + 6 };
        this.zones.push({ x, y, w: T, h: T, id, fn: () => { this.qview = 1 - page; } });
        continue;
      }
      const on = this.qsel === i;
      ctx.fillStyle = on ? 'rgba(232,180,84,0.4)' : hot ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.08)'; rr(ctx, x, y, T, T, 14); ctx.fill();
      if (on) { ctx.strokeStyle = '#e8b454'; ctx.lineWidth = 3; rr(ctx, x, y, T, T, 14); ctx.stroke(); }
      if (it) {
        ctx.globalAlpha = it.ok ? 1 : 0.4;
        this.entryIcon(ctx, q[i], it, x + T / 2, y + T / 2, 64);
        ctx.globalAlpha = 1;
      } else { ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]); rr(ctx, x + 14, y + 14, T - 28, T - 28, 10); ctx.stroke(); ctx.setLineDash([]); }
      if (hot) this.tip = it ? { text: it.label, sub: `${it.sub || ''}${it.ok ? '' : ' — cannot be used now'}`, x: x + T / 2, y: y + T + 6 } : { text: 'Empty', sub: 'choose what goes here on the right', x: x + T / 2, y: y + T + 6 };
      this.zones.push({ x, y, w: T, h: T, id, fn: () => { this.qsel = i; } });
    }
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = `600 18px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillText(`Ring ${page + 1}${(g.save.qpage || 0) === page ? ' · opens first' : ''}`, CX, CY);
    // справа: что положить в выбранное место — плитки со значками, имя — подсказкой под лучом
    const rx = 572, k = this.qsel % QUICK.ring, cur = q[this.qsel], ET = 72, EG = 10;
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff'; ctx.font = `700 24px ${FONT}`;
    ctx.fillText(`Ring ${page + 1}, place ${k + 1}: ${cur ? ENTRY_NAME[cur] : 'empty'}`, rx, 118, 400);
    ENTRIES.forEach(([e, name], j) => {
      const x = rx + (j % 5) * (ET + EG), y = 146 + Math.floor(j / 5) * (ET + EG), at = q.indexOf(e), id = `qe-${e}`, hot = this.hover === id, sel = cur === e;
      const info = entryInfo(e, g.arms, g.bag, g);
      ctx.fillStyle = sel ? 'rgba(232,180,84,0.9)' : hot ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.09)'; rr(ctx, x, y, ET, ET, 12); ctx.fill();
      ctx.globalAlpha = info && !info.ok && !sel ? 0.55 : 1;
      this.entryIcon(ctx, e, info, x + ET / 2, y + ET / 2, 48, sel);
      ctx.globalAlpha = 1;
      // уже лежит в другом месте — точка в углу
      if (at >= 0 && at !== this.qsel) { ctx.fillStyle = '#7fd4ff'; ctx.beginPath(); ctx.arc(x + ET - 10, y + 10, 5, 0, 6.2832); ctx.fill(); }
      if (hot) this.tip = { text: name, sub: `${sel ? 'in this place' : at >= 0 ? `now in ${where(at)} — swaps` : 'not on the wheel'}${info && info.sub ? ` · ${info.sub}` : ''}`, x: x + ET / 2, y: y + ET + 6 };
      this.zones.push({ x, y, w: ET, h: ET, id, fn: () => {
        // уже лежит в другом месте — меняются местами
        if (at >= 0 && at !== this.qsel) q[at] = cur || null;
        q[this.qsel] = e; g.dirty = true;
      } });
    });
    const ry = 146 + Math.ceil(ENTRIES.length / 5) * (ET + EG) + 4;
    this.button(rx, ry, 400, 44, 'CLEAR THIS PLACE', false, () => { q[this.qsel] = null; g.dirty = true; }, 'qclear', 16);
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `400 16px ${FONT}`; ctx.textAlign = 'left';
    let y = this.wrap(ctx, 'Point at an icon to see what it is. A blue dot — it already lies in another place; choosing it here swaps the two.', rx, ry + 66, 400, 21);
    y = this.wrap(ctx, 'Headset: hold B — the wheel opens on the ring you last used; tilt the hand to a place and let go. Rest on the arrow for a second to switch rings. A short press of B swaps between the last two things you took.', rx, y + 6, 400, 21);
    ctx.fillStyle = 'rgba(255,255,255,0.4)'; this.wrap(ctx, 'Grey icons cannot be used right now: an empty weapon place, no hammer in the bag.', rx, y + 4, 400, 21);
  }

  // Значок действия колеса e (quick.js) в квадрате size с серединой cx, cy. info — entryInfo (что сейчас там:
  // оружие места, чем лечиться, что бросить); dark — на светлой плитке.
  entryIcon(ctx, e, info, cx, cy, size, dark = false) {
    if (e === 'hands') { palm(ctx, cx, cy + size * 0.06, size * 0.5, dark ? '#1a1408' : '#d9a877'); return; }
    if (e === 'build') { tabIcon(ctx, 'build', cx - size * 0.42, cy - size * 0.42, size * 0.84, dark); return; }
    if (e === 'det') {      // пульт: корпус, антенна, красная кнопка
      const s = size, C = dark ? '#1a1408' : '#c9ced4';
      ctx.fillStyle = C; rr(ctx, cx - s * 0.2, cy - s * 0.2, s * 0.4, s * 0.62, s * 0.07); ctx.fill();
      ctx.fillRect(cx + s * 0.09, cy - s * 0.46, s * 0.05, s * 0.28);
      ctx.fillStyle = '#e04a34'; ctx.beginPath(); ctx.arc(cx, cy + 0.02 * s, s * 0.12, 0, 6.2832); ctx.fill(); return;
    }
    if (e && e.startsWith('slot')) {
      const id = this.game.arms.slots[+e[4]];
      if (id) this.icon(ctx, id, cx, cy, size * 0.95);
      else { ctx.strokeStyle = dark ? 'rgba(26,20,8,0.5)' : 'rgba(255,255,255,0.3)'; ctx.lineWidth = 2; ctx.setLineDash([5, 5]); rr(ctx, cx - size * 0.4, cy - size * 0.4, size * 0.8, size * 0.8, 8); ctx.stroke(); ctx.setLineDash([]); }
      // номер оружейного места — в углу
      const t = String(+e[4] + 1), bx = cx - size * 0.62, by = cy - size * 0.62;
      ctx.fillStyle = dark ? '#1a1408' : 'rgba(10,14,20,0.85)'; ctx.beginPath(); ctx.arc(bx + 10, by + 10, 11, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#e8b454'; ctx.font = `800 15px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, bx + 10, by + 11);
      return;
    }
    if (info && info.icon && info.icon !== 'hands') this.icon(ctx, info.icon, cx, cy, size);
  }

  // Справка: слева — разделы (первый — RESOURCES: всё, что побывало в сумке, и где это брать), справа — текст.
  // Обе части прокручиваются: стрелки ▲ ▼; колесо мыши и правый стик крутят текст.
  drawGuide(ctx) {
    const titles = ['Resources', ...GUIDE.map(([t]) => t)], RH = 45, VIS = 12;
    const s0 = this.scrolled(ctx, 'guide-list', titles.length, VIS, 282, 96, VIS * RH - 5, 28);
    titles.slice(s0, s0 + VIS).forEach((title, k) => {
      const i = s0 + k;
      this.button(28, 96 + k * RH, 250, 40, title, this.page === i, () => { this.page = i; this.scroll['guide-text'] = 0; }, `p-${i}`, 19);
    });
    if (this.page >= titles.length) this.page = 0;
    ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = `400 17px ${FONT}`; ctx.fillText('× closes the menu — X on the controller, E on the keyboard', 330, H - 30);
    ctx.fillStyle = '#ffffff'; ctx.font = `700 30px ${FONT}`; ctx.fillText(titles[this.page], 330, 126);
    // строки страницы: [текст, шрифт, цвет, отступ сверху]
    const TW = 600, rows = [];
    const add = (text, font, color, gap = 0) => { ctx.font = font; this.lines(ctx, text, TW).forEach((t, k) => rows.push([t, font, color, k ? 0 : gap])); };
    if (this.page === 0) {
      // что нужно для открытых рецептов и построек (даже если ещё не попадалось) и что уже бывало в сумке
      const g = this.game, bag = g.bag, ORDER = { mat: 0, tool: 1, aid: 2, food: 3 }, uses = new Map();
      const use = (id, what) => { if (!ITEMS[id] || ORDER[ITEMS[id].group] === undefined) return; if (!uses.has(id)) uses.set(id, []); if (!uses.get(id).includes(what)) uses.get(id).push(what); };
      for (const r of RECIPES) if (known(r, (k) => bag.keys.has(k)) && r.cost) for (const id of Object.keys(r.cost)) use(id, r.repair ? `repairing ${ITEMS[r.repair].name.toLowerCase()}` : recipeName(r).replace(/ ×\d+$/, '').toLowerCase());
      for (const [k, b] of Object.entries(BUILD)) if (b.cost && (!b.need || g.people.folk.has(b.need)) && (k !== 'plate2' || (g.save.far || 0) >= 2) && (k !== 'plate3' || (g.save.far || 0) >= 3)) for (const id of Object.keys(b.cost)) use(id, b.name.toLowerCase());
      for (const id of bag.seen) if (ITEMS[id] && ORDER[ITEMS[id].group] !== undefined && !uses.has(id)) uses.set(id, []);
      const ids = [...uses.keys()].sort((a, b) => ORDER[ITEMS[a].group] - ORDER[ITEMS[b].group] || ITEMS[a].name.localeCompare(ITEMS[b].name));
      add('What your known recipes and builds need, and whatever has been in the bag — with where to get it.', `400 17px ${FONT}`, 'rgba(255,255,255,0.55)');
      for (const id of ids) {
        const n = bag.count(id), seen = bag.seen.has(id);
        add(`${ITEMS[id].name}${n ? ` — ${n} in the bag` : seen ? '' : ' — not found yet'}`, `700 20px ${FONT}`, seen || n ? '#e8b454' : '#7fd4ff', 10);
        const where = whereFrom(id), u = uses.get(id);
        add(where.length ? where.join(' ') : ITEMS[id].about, `400 17px ${FONT}`, 'rgba(255,255,255,0.75)');
        if (u.length) add(`Goes into: ${u.slice(0, 6).join(', ')}${u.length > 6 ? ` and ${u.length - 6} more` : ''}.`, `400 16px ${FONT}`, 'rgba(255,255,255,0.5)');
      }
    } else for (const para of GUIDE[this.page - 1][1]) add(para, `400 20px ${FONT}`, 'rgba(255,255,255,0.8)', 9);
    // сколько строк влезает: от 152 до H − 60
    const LH = 25, top = 166, bottom = H - 60;
    let n = 0, h = 0;
    for (let k = rows.length - 1; k >= 0 && h + LH + rows[k][3] <= bottom - top; k--) { h += LH + rows[k][3]; n++; }
    const t0 = this.scrolled(ctx, 'guide-text', rows.length, n, W - 64, top - 14, bottom - top + 14);
    let y = top;
    for (let k = t0; k < rows.length; k++) {
      const [t, font, color, gap] = rows[k];
      y += k > t0 ? gap : 0;
      if (y > bottom) break;
      ctx.font = font; ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.fillText(t, 330, y, TW);
      y += LH;
    }
  }
  // Текст, разбитый на строки ширины w текущим шрифтом.
  lines(ctx, text, w) {
    const out = [];
    let cur = '';
    for (const word of text.split(' ')) {
      const t = cur ? `${cur} ${word}` : word;
      if (ctx.measureText(t).width > w && cur) { out.push(cur); cur = word; } else cur = t;
    }
    if (cur) out.push(cur);
    return out;
  }
}

// Колесо быстрого выбора (шлем): пока держат B, перед правой рукой висит круг; рука уходит от середины в
// сторону нужной строки, отпустил кнопку — выбрал. Середина — «ничего не менять».
const WS = 640, _wv = new THREE.Vector3(), _wx = new THREE.Vector3(), _wy = new THREE.Vector3();
// Колесо быстрого выбора (шлем, держать B), как во Frontier: перед правой рукой встаёт круг значков. Выбирают
// наклоном контроллера — положение руки не важно, поэтому можно идти: колесо едет за рукой, но не
// поворачивается с ней. В середине — что под меткой: имя и подробности (патроны, износ, сколько в сумке).
// Отпустили B — выбранное в руке; рука вернулась к середине — ничего не выбрано.
export const WHEEL = { size: 0.32, dist: 0.36, full: 0.32, dead: 0.34, low: 0.36 };
const WR = 226;
// Строки характеристик самодельного оружия id (холодное, лук, арбалет): урон, пробитие брони, скорость, шум,
// ресурс. o: { q — грейд, dur — ресурс в ударах (с навыками), mods — множители навыков }. Ради этих строк и
// выбирают, что делать: нож тихий и быстрый, бита толкает, клинок пробивает класс 1.
const CLASS_NAMES = [0, 1, 2, 3, 4, 5].map((c) => Object.values(ROBOTS).filter((d) => d.armor === c && !d.boss && !d.node && !d.hauler && d.hp > 15 && !d.named && !d.ear).map((d) => d.name.toLowerCase()).slice(0, 3).join(', '));
export function weaponStats(id, o = {}) {
  const w = WEAPONS[id], G = GRADES[o.q || 0], m = o.mods || {}, rows = [], fx = o.fx || [];
  const dmg = Math.round(w.dmg * G.stat * fxMod(fx, 'dmg') * (w.kind === 'melee' ? m.melee || 1 : 1) * (o.arrow ? ARROWS[o.arrow].k : 1));
  // у лука и арбалета класс — от стрел (o.arrow), сам лук ничего не пробивает
  const pen = (o.arrow ? ARROWS[o.arrow].pen : w.pen || 0) + fxMod(fx, 'pen'), cut = Math.round(penMul(pen, pen + 1) * 100);
  if (w.kind === 'melee') rows.push(`Damage ${dmg} a blow · ${(1 / w.swing).toFixed(1)} blows a second · ${w.len} m long`);
  else if (w.kind === 'bow') rows.push(`Arrow ${dmg} damage at full draw · flies ${w.speed} m/s`);
  else rows.push(`Bolt ${dmg} damage · flies ${w.speed} m/s · ${w.span} s to span again`);
  rows.push(CLASS_NAMES[pen + 1] ? `Armor: full harm up to class ${pen} (${CLASS_NAMES[pen]}); only ${cut}% on class ${pen + 1} (${CLASS_NAMES[pen + 1]})` : `Armor: full harm up to class ${pen} — nothing in the city is heavier`);
  rows.push(w.kind === 'melee' ? `${w.noise ? `Heard ${w.noise} m around` : 'Silent'}${w.knock ? ' · knocks machines back and stuns' : ''} · ×${RCFG.stealthMelee} on a machine that has not noticed you` : `Silent · ×${RCFG.stealthShot} into a machine that has not noticed you`);
  if (o.dur) rows.push(`Lasts ${Math.round(o.dur)} ${w.kind === 'melee' ? 'blows' : 'shots'} between repairs`);
  return rows;
}
// Шансы грейда у сделанного: u — сдвиг (навык, станок). Строка «Common 70% · Good 25% · …».
export function gradeOddsText(u = 0) {
  // как в guns.rollGrade: ступень вверх с вероятностью u, и ещё одна — с u / 2
  const up = (p, k) => p.map((x, i) => x * (i === p.length - 1 ? 1 : 1 - k) + (i ? p[i - 1] * k : 0));
  const out = up(up(GRADES.map((g) => g.chance / 100), u), u / 2);
  return out.map((p, i) => `${GRADES[i].name} ${p * 100 >= 1 ? Math.round(p * 100) : (p * 100).toFixed(1)}%`).join(' · ');
}

export class Wheel {
  constructor(scene) {
    this.p = panel(WHEEL.size, WHEEL.size, WS, WS, { onTop: true, mips: false });
    this.p.mesh.visible = false;
    this.p.mesh.frustumCulled = false;
    scene.add(this.p.mesh);
    this.dot = new THREE.Mesh(new THREE.CircleGeometry(0.008, 20), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.dot.renderOrder = 902;
    this.p.mesh.add(this.dot);
    this.open = false; this.items = []; this.sel = null; this.page = 0; this.dwell = 0; this.block = -1;
    this.off = new THREE.Vector3(); this.d0 = new THREE.Vector3(); this.right = new THREE.Vector3(); this.up = new THREE.Vector3();
  }

  // pos — где рука, dir — куда смотрит контроллер, head — где голова. items — 16 мест обоих колец
  // ({ label, icon, sub, ok } | null; стрелки — { nav: true }), page — какое кольцо открыть.
  show(pos, dir, head, items, page = 0) {
    const m = this.p.mesh;
    this.items = items; this.page = page; this.sel = null; this.open = true; this.dwell = 0; this.block = -1;
    m.position.copy(pos).addScaledVector(dir, WHEEL.dist);
    // рука обычно опущена: колесо поднимается так, чтобы его было видно, не опуская головы
    const flat = Math.hypot(m.position.x - head.x, m.position.z - head.z);
    m.position.y = Math.max(m.position.y, head.y - Math.max(0.25, flat) * WHEEL.low);
    this.off.copy(m.position).sub(pos);
    m.lookAt(head); m.updateMatrixWorld();
    _wv.copy(m.position).sub(head).normalize();
    this.right.crossVectors(_wv, _wy.set(0, 1, 0));
    if (this.right.lengthSq() < 1e-4) this.right.set(1, 0, 0); else this.right.normalize();
    this.up.crossVectors(this.right, _wv).normalize();
    this.d0.copy(dir);
    this.dot.position.set(0, 0, 0.002);
    m.visible = true;
    this.draw();
  }

  // Рука сдвинулась или повернулась: колесо едет за ней, метка — по наклону. Метка на стрелке QUICK.dwell секунд —
  // кольцо сменилось (место под меткой не выбирается, пока она с него не уйдёт). Возвращает 'sel' — выбор
  // сменился, 'page' — сменилось кольцо, иначе null.
  point(pos, dir, dt = 0) {
    const m = this.p.mesh, n = QUICK.ring;
    m.position.copy(pos).add(this.off); m.updateMatrixWorld();
    _wv.copy(dir).sub(this.d0);
    let x = _wv.dot(this.right) / WHEEL.full, y = _wv.dot(this.up) / WHEEL.full;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    const R = (WHEEL.size / 2) * (WR / (WS / 2));
    this.dot.position.set(x * R, y * R, 0.002);
    let sel = null;
    if (Math.hypot(x, y) > WHEEL.dead) { const step = 2 * Math.PI / n; sel = ((Math.round(Math.atan2(x, y) / step) % n) + n) % n; }
    if (this.block >= 0) { if (sel === this.block) sel = null; else this.block = -1; }
    let out = null;
    if (sel !== null && sel === QUICK_NAV[this.page]) {
      this.dwell += dt;
      if (this.dwell >= QUICK.dwell) { this.page = 1 - this.page; this.block = sel; sel = null; this.dwell = 0; out = 'page'; }
      this.sel = sel; this.draw();
      return out;
    }
    this.dwell = 0;
    if (sel !== this.sel) { this.sel = sel; this.draw(); return 'sel'; }
    return null;
  }

  // Закрыть; возвращает номер места (0…15) с тем, что можно сделать, или null.
  hide() {
    const was = this.open, sel = this.sel;
    this.open = false; this.p.mesh.visible = false; this.sel = null;
    if (!was || sel === null || sel === QUICK_NAV[this.page]) return null;
    const i = this.page * QUICK.ring + sel, it = this.items[i];
    return it && it.ok ? i : null;
  }

  draw() {
    const { ctx, tex } = this.p, n = QUICK.ring, c = WS / 2, step = 2 * Math.PI / n, T = 56, base = this.page * n, nav = QUICK_NAV[this.page];
    ctx.clearRect(0, 0, WS, WS);
    ctx.beginPath(); ctx.arc(c, c, c - 6, 0, 6.283);
    ctx.fillStyle = 'rgba(10,14,20,0.86)'; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = this.page ? 'rgba(120,200,255,0.55)' : 'rgba(232,180,84,0.5)'; ctx.stroke();
    if (this.sel !== null) {
      const a = this.sel * step - Math.PI / 2;
      ctx.beginPath(); ctx.moveTo(c, c); ctx.arc(c, c, c - 10, a - step / 2, a + step / 2); ctx.closePath();
      ctx.fillStyle = 'rgba(232,180,84,0.22)'; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(c, c, WR * WHEEL.dead + 46, 0, 6.283);
    ctx.fillStyle = 'rgba(10,14,20,0.94)'; ctx.fill();
    for (let i = 0; i < n; i++) {
      const x = c + Math.sin(i * step) * WR, y = c - Math.cos(i * step) * WR, on = this.sel === i, it = this.items[base + i];
      if (i === nav) {
        // стрелка на другое кольцо; пока метка на ней — заливается по кругу
        rr(ctx, x - T, y - T, T * 2, T * 2, 18); ctx.fillStyle = 'rgba(40,70,100,0.95)'; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(120,200,255,0.7)'; ctx.stroke();
        if (this.dwell > 0) { ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, T * 0.9, -Math.PI / 2, -Math.PI / 2 + 6.283 * this.dwell / QUICK.dwell); ctx.closePath(); ctx.fillStyle = 'rgba(120,200,255,0.45)'; ctx.fill(); }
        ctx.fillStyle = '#ffffff'; ctx.font = `800 44px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(this.page ? '◀' : '▶', x, y - 8);
        ctx.font = `700 17px ${FONT}`; ctx.fillText(this.page ? 'RING 1' : 'RING 2', x, y + 30);
        continue;
      }
      rr(ctx, x - T, y - T, T * 2, T * 2, 18);
      ctx.fillStyle = on && it && it.ok ? 'rgba(232,180,84,0.95)' : 'rgba(30,36,46,0.95)'; ctx.fill();
      ctx.lineWidth = on ? 5 : 2; ctx.strokeStyle = on ? '#ffe2a0' : 'rgba(255,255,255,0.18)'; ctx.stroke();
      if (!it) continue;
      ctx.globalAlpha = it.ok ? 1 : 0.3;
      if (it.icon === 'hands') palm(ctx, x, y, T, on ? '#1a1408' : '#d9a877');
      else if (it.icon) ctx.drawImage(iconOf(it.icon), x - T * 0.92, y - T * 0.92, T * 1.84, T * 1.84);
      else { ctx.fillStyle = on ? '#1a1408' : '#ffffff'; ctx.font = `700 20px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(it.label, x, y, T * 2 - 8); }
      if (it.sub && /^\d/.test(it.sub)) {
        // число в углу плитки — сколько патронов или штук
        const t = it.sub.split(' ')[0];
        ctx.font = `800 24px ${FONT}`; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(t, x + T - 8, y + T - 8);
        ctx.fillStyle = '#ffffff'; ctx.fillText(t, x + T - 8, y + T - 8);
      }
      ctx.globalAlpha = 1;
    }
    // середина: что под меткой — имя и подробности
    const it = this.sel !== null && this.sel !== nav ? this.items[base + this.sel] : null;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const top = it ? it.label : this.sel === nav ? (this.page ? 'Ring 1' : 'Ring 2') : `Ring ${this.page + 1}`, bot = it ? it.sub || '' : this.sel === nav ? 'hold to switch' : this.sel !== null ? 'empty — set it on WHEEL' : 'release B to close';
    ctx.font = `800 ${top.length > 13 ? 24 : 30}px ${FONT}`; ctx.fillStyle = '#ffffff';
    ctx.fillText(top, c, c - (bot ? 18 : 0), 200);
    if (bot) {
      ctx.font = `600 19px ${FONT}`; ctx.fillStyle = 'rgba(232,210,170,0.95)';
      const words = bot.split(' · ');
      words.slice(0, 3).forEach((wd, j) => ctx.fillText(wd, c, c + 14 + j * 22, 200));
    }
    tex.needsUpdate = true;
  }
}
