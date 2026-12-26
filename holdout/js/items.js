// Предметы: материалы, еда и вода, перевязка, инструменты, оружие и припасы к нему. Чистый модуль — проверяется в node.
//
// Запись: name — как вещь называется в игре; group — раздел фильтра сумки (mat | food | aid | tool);
// stack — сколько штук входит в одну клетку сумки (пачки малы: сумка наполняется быстро, брать приходится с разбором); about — строка в меню; model — вещь в мире: коробки
// [x, y, z, sx, sy, sz, цвет], начало координат — середина основания (вещь стоит на полке этой точкой). Восьмым может
// стоять форма: 'x', 'y', 'z' — цилиндр вдоль этой оси в тех же габаритах, 'o' — шар.

const C = {
  iron: 0x6e737a, rust: 0x8a5a3c, alu: 0xc4c9cf, copper: 0xc7773a, wood: 0xa67c49, woodD: 0x7d5a33,
  rubber: 0x26282c, white: 0xe9e6dd, cloth: 0x7f93a8, leather: 0x6b4630, glass: 0xa9d4dc, paper: 0xe6dfc8,
  red: 0xb8372f, green: 0x4f8a4a, blue: 0x3f6fa8, yellow: 0xd9b23c, black: 0x1c1d20, steel: 0x9aa1a9, orange: 0xd9772e,
};

import { GUNS, MELEE, XBOW, whole, laid } from './arsenal.js';

const def = (name, group, stack, about, model) => ({ name, group, stack, about, model });

export const ITEMS = {
  // --- материалы
  iron: def('Scrap iron', 'mat', 5, 'Bent brackets, hinges, pipe ends. The metal of most things you will make.', [
    [0, 0.012, 0, 0.11, 0.024, 0.045, C.iron], [0.02, 0.036, 0.005, 0.05, 0.024, 0.06, C.rust], [-0.03, 0.03, -0.01, 0.03, 0.03, 0.03, C.steel]]),
  aluminum: def('Aluminum', 'mat', 5, 'Cans, window fittings, pan lids. Light metal.', [
    [0, 0.008, 0, 0.1, 0.016, 0.07, C.alu], [0.01, 0.022, 0, 0.07, 0.012, 0.05, 0xb0b6bd]]),
  wire: def('Copper wire', 'mat', 5, 'Pulled out of cords and appliances.', [
    [0, 0.012, 0, 0.07, 0.024, 0.07, C.copper, 'y'], [0, 0.012, 0, 0.035, 0.028, 0.035, C.black, 'y']]),
  wood: def('Wood', 'mat', 5, 'Boards and slats. Shutters, doors and furniture are made of it.', [
    [0, 0.012, 0, 0.2, 0.024, 0.05, C.wood], [0.01, 0.036, 0.004, 0.18, 0.024, 0.05, C.woodD]]),
  nails: def('Nails', 'mat', 10, 'A box of nails. Boards on a window are no use without them.', [
    [0, 0.02, 0, 0.07, 0.04, 0.05, C.paper], [0, 0.042, 0, 0.05, 0.004, 0.006, C.steel], [0.004, 0.044, 0.012, 0.045, 0.004, 0.006, C.steel]]),
  screws: def('Screws', 'mat', 10, 'A jar of screws and bolts.', [
    [0, 0.025, 0, 0.045, 0.05, 0.045, C.glass, 'y'], [0, 0.012, 0, 0.038, 0.022, 0.038, C.steel, 'y'], [0, 0.054, 0, 0.048, 0.008, 0.048, C.red, 'y']]),
  rubber: def('Rubber', 'mat', 5, 'Hoses, gaskets, pieces of tire.', [
    [0, 0.015, 0, 0.11, 0.03, 0.11, C.rubber, 'y'], [0, 0.02, 0, 0.05, 0.032, 0.05, 0x3a3d42, 'y']]),
  glue: def('Glue', 'mat', 5, 'A tube that has not dried out yet.', [
    [0, 0.014, 0, 0.035, 0.028, 0.1, C.yellow, 'z'], [0, 0.014, 0.058, 0.014, 0.014, 0.018, C.red, 'z']]),
  plastic: def('Plastic', 'mat', 5, 'Casings, lids, containers.', [
    [0, 0.02, 0, 0.1, 0.04, 0.075, C.blue], [0, 0.044, 0, 0.105, 0.008, 0.08, C.white]]),
  cloth: def('Cloth', 'mat', 5, 'Shirts, sheets, curtains. Bandages and straps come from it.', [
    [0, 0.014, 0, 0.14, 0.028, 0.1, C.cloth], [0, 0.036, 0, 0.13, 0.016, 0.09, 0x93a6b9]]),
  leather: def('Leather', 'mat', 5, 'Belts, bags, old jackets.', [
    [0, 0.012, 0, 0.13, 0.024, 0.08, C.leather], [0.05, 0.026, 0, 0.02, 0.006, 0.03, C.yellow]]),
  glass: def('Glass', 'mat', 5, 'Jars and bottles that survived.', [
    [-0.022, 0.035, 0, 0.04, 0.07, 0.04, C.glass, 'y'], [0.024, 0.045, 0, 0.034, 0.09, 0.034, 0x8fc0a0, 'y'], [0.024, 0.097, 0, 0.016, 0.016, 0.016, 0x8fc0a0, 'y']]),
  tape: def('Duct tape', 'mat', 5, 'Holds together what glue cannot.', [
    [0, 0.02, 0, 0.075, 0.04, 0.075, 0x8f9499, 'y'], [0, 0.021, 0, 0.04, 0.042, 0.04, C.paper, 'y']]),
  electronics: def('Electronics', 'mat', 5, 'Boards, switches, connectors.', [
    [0, 0.006, 0, 0.1, 0.012, 0.075, C.green], [-0.02, 0.018, 0.01, 0.03, 0.014, 0.03, C.black], [0.025, 0.016, -0.012, 0.02, 0.01, 0.035, C.steel]]),
  paper: def('Paper', 'mat', 5, 'Newspapers and notebooks. Burns well.', [
    [0, 0.01, 0, 0.11, 0.02, 0.15, C.paper], [0.004, 0.024, 0.002, 0.105, 0.008, 0.145, 0xd6cfb6]]),
  spring: def('Springs', 'mat', 5, 'From mattresses, pens and locks.', [
    [0, 0.02, 0, 0.03, 0.04, 0.03, C.steel, 'y'], [0.035, 0.015, 0.01, 0.025, 0.03, 0.025, 0x858b93, 'y']]),
  brick: def('Brick', 'mat', 3, 'A piece of rubble. Thrown, it makes noise where it lands — and machines go to look.', [
    [0, 0.03, 0, 0.11, 0.06, 0.2, 0x9a5a44], [0.01, 0.062, 0.02, 0.07, 0.01, 0.1, 0x8a4c3a]]),
  // --- еда и вода
  can: def('Canned food', 'food', 2, 'Still good. Eaten cold if it comes to that.', [
    [0, 0.045, 0, 0.07, 0.09, 0.07, C.steel, 'y'], [0, 0.045, 0, 0.072, 0.055, 0.072, C.red, 'y']]),
  crackers: def('Crackers', 'food', 2, 'A sealed pack. Dry, but food.', [
    [0, 0.03, 0, 0.12, 0.06, 0.05, C.orange], [0, 0.03, 0, 0.122, 0.022, 0.052, C.paper]]),
  water: def('Bottled water', 'food', 2, 'Clean. The only water you can drink as it is.', [
    [0, 0.085, 0, 0.065, 0.17, 0.065, 0x9ec9e6, 'y'], [0, 0.085, 0, 0.067, 0.05, 0.067, C.blue, 'y'], [0, 0.185, 0, 0.03, 0.03, 0.03, C.blue, 'y']]),
  soda: def('Soda', 'food', 2, 'Flat and warm. Sugar and water all the same.', [
    [0, 0.06, 0, 0.055, 0.12, 0.055, C.green, 'y'], [0, 0.122, 0, 0.045, 0.006, 0.045, C.alu, 'y']]),
  // --- помощь
  bandage: def('Bandage', 'aid', 3, 'Stops bleeding and gives back some health.', [
    [0, 0.022, 0, 0.045, 0.044, 0.045, C.white, 'y'], [0, 0.022, 0, 0.047, 0.012, 0.047, C.red, 'y']]),
  pills: def('Painkillers', 'aid', 3, 'A blister of tablets with a date long past.', [
    [0, 0.03, 0, 0.04, 0.06, 0.04, C.white, 'y'], [0, 0.066, 0, 0.042, 0.014, 0.042, C.orange, 'y']]),
  // --- инструменты
  hammer: def('Hammer', 'tool', 1, 'Drives nails, mends what machines broke — and breaks furniture into boards, slowly, bending the nails.', [
    [0, 0.014, 0, 0.028, 0.028, 0.26, C.wood, 'z'], [0, 0.018, -0.12, 0.1, 0.036, 0.04, C.iron]]),
  knife: def('Kitchen knife', 'weapon', 1, 'Quiet. From behind, on a machine that has not noticed you, it does three times the harm.', [
    [0, 0.01, 0.07, 0.026, 0.02, 0.1, C.black], [0, 0.008, -0.05, 0.03, 0.004, 0.15, C.steel]]),
  screwdriver: def('Screwdriver', 'tool', 1, 'Takes appliances apart without breaking what is inside.', [
    [0, 0.014, 0.06, 0.028, 0.028, 0.09, C.red, 'z'], [0, 0.014, -0.04, 0.008, 0.008, 0.12, C.steel, 'z']]),
  flashlight: def('Flashlight', 'tool', 1, 'Light for rooms with no windows. Held in the off hand.', [
    // корпус с рифлёными кольцами, кнопка, расширение к голове, стекло с отражателем
    [0, 0.02, 0.025, 0.034, 0.034, 0.11, 0x2b2e33, 'z'], [0, 0.02, 0.0, 0.036, 0.036, 0.008, 0x45494f, 'z'], [0, 0.02, 0.04, 0.036, 0.036, 0.008, 0x45494f, 'z'],
    [0, 0.02, 0.083, 0.03, 0.03, 0.006, 0x45494f, 'z'], [0, 0.038, -0.012, 0.012, 0.006, 0.016, 0xb5442c],
    [0, 0.02, -0.042, 0.042, 0.042, 0.024, 0x3a3d42, 'z'], [0, 0.02, -0.062, 0.05, 0.05, 0.018, 0x50555c, 'z'],
    [0, 0.02, -0.0718, 0.042, 0.042, 0.002, 0xd6d8c8, 'z'], [0, 0.02, -0.073, 0.014, 0.014, 0.002, C.yellow, 'z']]),
  crowbar: def('Crowbar', 'tool', 1, 'Takes furniture apart twice as fast as a hammer and saves the nails. Takes your own shields and crates apart too, giving everything back. Loud.', [
    [0, 0.012, 0, 0.022, 0.022, 0.6, 0x3a3f4a, 'z'], [0.012, 0.012, -0.3, 0.045, 0.02, 0.04, 0x3a3f4a], [0, 0.03, 0.3, 0.022, 0.05, 0.022, 0xb8372f, 'y']]),
  dwater: def('Dirty water', 'food', 2, 'From a rain collector or a tub. Drinking it as it is costs health — boil it on a stove.', [
    [0, 0.07, 0, 0.06, 0.14, 0.06, 0x8f9a78, 'y'], [0, 0.15, 0, 0.03, 0.03, 0.03, 0x6b6f76, 'y']]),
  grain: def('Dry pasta', 'food', 2, 'No use raw. A stove and a bottle of water turn it into a hot meal.', [
    [0, 0.05, 0, 0.09, 0.1, 0.045, C.yellow], [0, 0.05, 0.024, 0.05, 0.04, 0.002, C.white]]),
  meal: def('Hot meal', 'food', 2, 'Cooked on a stove. Feeds for most of a day.', [
    [0, 0.02, 0, 0.12, 0.04, 0.12, C.alu, 'y'], [0, 0.042, 0, 0.1, 0.012, 0.1, C.orange, 'y']]),
  // --- оружие: в сумку не кладётся, занимает своё место (два самодельных, три огнестрельных)
  bat: def('Bat', 'weapon', 1, 'Hits hard and knocks a machine back. Every blow is heard nearby.', [
    [0, 0.02, 0.26, 0.036, 0.036, 0.26, 0x6b4630, 'z'], [0, 0.025, -0.02, 0.05, 0.05, 0.3, C.wood, 'z'], [0, 0.03, -0.3, 0.064, 0.064, 0.28, C.wood, 'z']]),
  bow: def('Bow', 'weapon', 1, 'Silent at a distance. Arrows drop — aim higher the farther the target. Arrows that miss can be picked up.', [
    [0, 0.012, 0, 0.03, 0.024, 0.2, 0x4a3220], [0.012, 0.012, 0.25, 0.024, 0.02, 0.32, C.woodD], [0.012, 0.012, -0.25, 0.024, 0.02, 0.32, C.woodD], [0.05, 0.012, 0, 0.004, 0.004, 0.8, C.paper]]),
  club: def('Nail club', 'weapon', 1, 'A board with nails through the end. Made by hand, anywhere, in a minute. Hits almost like a bat and falls apart sooner.', [
    [0, 0.02, 0.05, 0.04, 0.03, 0.62, C.wood], [0, 0.045, -0.2, 0.008, 0.03, 0.008, C.steel], [0.01, 0.045, -0.14, 0.008, 0.03, 0.008, C.steel], [-0.01, 0.045, -0.08, 0.008, 0.03, 0.008, C.steel]]),
  pistol: def('Pistol', 'weapon', 1, 'Eight rounds. Kills fast and is heard three blocks away — every machine around comes to look.', [
    [0, 0.014, -0.03, 0.03, 0.028, 0.19, 0x2b2f38], [0, 0.014, 0.06, 0.03, 0.028, 0.05, 0x1c1a18], [0.045, 0.014, 0.05, 0.1, 0.026, 0.04, 0x1c1a18]]),
  // --- припасы к оружию
  ammo9: def('9 mm rounds', 'tool', 12, 'Lead bullets for a pistol. There are almost none left in the city.', [
    [0, 0.018, 0, 0.07, 0.036, 0.045, 0x3f5a3a], [0, 0.04, 0, 0.012, 0.012, 0.012, 0xc9a23a, 'y'], [0.02, 0.04, 0.008, 0.012, 0.012, 0.012, 0xc9a23a, 'y'], [-0.02, 0.04, -0.006, 0.012, 0.012, 0.012, 0xc9a23a, 'y']]),
  arrow: def('Arrows', 'tool', 6, 'For a bow. Most can be pulled out and used again.', [
    [0, 0.006, 0, 0.012, 0.012, 0.62, C.wood, 'z'], [0, 0.006, -0.32, 0.02, 0.012, 0.05, C.steel], [0, 0.006, 0.28, 0.04, 0.004, 0.08, C.red]]),
  // надеваемое (wear.js): голова, тело, спина — одной клеткой, со своим грейдом и износом
  headlamp: def('Headlamp', 'wear', 1, 'A flashlight strapped to the forehead: light where you look, both hands free.', [
    [0, 0.01, 0, 0.16, 0.02, 0.16, C.rubber, 'y'], [0, 0.02, -0.075, 0.05, 0.04, 0.04, C.black], [0, 0.02, -0.096, 0.036, 0.03, 0.004, C.yellow, 'z']]),
  nvg: def('Night vision goggles', 'wear', 1, 'Two tubes on a head strap. The dark turns green and readable, and nothing glows for a machine to see.', [
    [0, 0.012, 0, 0.16, 0.024, 0.16, C.rubber, 'y'], [-0.03, 0.04, -0.08, 0.034, 0.034, 0.07, 0x2b3a2c, 'z'], [0.03, 0.04, -0.08, 0.034, 0.034, 0.07, 0x2b3a2c, 'z'],
    [-0.03, 0.04, -0.117, 0.026, 0.026, 0.004, 0x4fd860, 'z'], [0.03, 0.04, -0.117, 0.026, 0.026, 0.004, 0x4fd860, 'z']]),
  vest_soft: def('Padded vest', 'wear', 1, 'Layers of cloth and leather sewn together. Takes the edge off claws and stray rounds.', [
    [0, 0.12, 0, 0.36, 0.24, 0.05, 0x5d6b5a], [-0.12, 0.27, 0, 0.08, 0.06, 0.05, 0x5d6b5a], [0.12, 0.27, 0, 0.08, 0.06, 0.05, 0x5d6b5a], [0, 0.12, -0.027, 0.3, 0.02, 0.004, C.leather]]),
  vest_plate: def('Plate carrier', 'wear', 1, 'Steel sheet in cloth pockets, front and back. Heavier, and it stops much more.', [
    [0, 0.12, 0, 0.36, 0.26, 0.06, 0x3c4232], [-0.12, 0.28, 0, 0.08, 0.06, 0.06, 0x3c4232], [0.12, 0.28, 0, 0.08, 0.06, 0.06, 0x3c4232], [0, 0.13, -0.033, 0.26, 0.18, 0.008, C.iron], [0, 0.04, -0.035, 0.3, 0.04, 0.01, 0x2a2e24]]),
  vest_heavy: def('Heavy plates', 'wear', 1, 'Tungsten-faced plates over a padded vest. It takes most of a blow and slows you down.', [
    [0, 0.12, 0, 0.38, 0.28, 0.07, 0x2a2e33], [-0.13, 0.29, 0, 0.09, 0.06, 0.07, 0x2a2e33], [0.13, 0.29, 0, 0.09, 0.06, 0.07, 0x2a2e33], [0, 0.14, -0.04, 0.3, 0.22, 0.012, 0x3a3f46], [0, 0.03, -0.04, 0.34, 0.05, 0.012, 0x3a3f46]]),
  pack_sack: def('Sack', 'wear', 1, 'A bag with a rope for straps. Eight more cells on your back.', [
    [0, 0.12, 0, 0.22, 0.24, 0.14, 0xa08c62, 'o'], [0, 0.25, 0, 0.06, 0.04, 0.06, 0x7d6a48]]),
  pack: def('Backpack', 'wear', 1, 'Cloth and leather, sewn by hand. Sixteen more cells on your back.', [
    [0, 0.15, 0, 0.26, 0.3, 0.14, 0x6a5a40], [0, 0.1, -0.08, 0.2, 0.12, 0.04, 0x5a4a34], [0, 0.31, 0, 0.2, 0.03, 0.12, C.leather]]),
  pack_hike: def('Hiking pack', 'wear', 1, 'A proper pack with a hip belt and side pockets. Twenty-four more cells.', [
    [0, 0.19, 0, 0.28, 0.38, 0.16, 0x3f6fa8], [0, 0.12, -0.09, 0.22, 0.14, 0.04, 0x2f5a8a], [-0.16, 0.16, 0, 0.05, 0.16, 0.12, 0x2f5a8a], [0.16, 0.16, 0, 0.05, 0.16, 0.12, 0x2f5a8a], [0, 0.4, 0, 0.24, 0.04, 0.14, C.black]]),
  pack_frame: def('Frame pack', 'wear', 1, 'A welded frame with a big pack lashed on. Thirty-two more cells — nothing in the city carries more.', [
    [0, 0.21, 0, 0.3, 0.42, 0.18, 0x6b6a3a], [-0.15, 0.22, 0.1, 0.02, 0.5, 0.02, C.steel], [0.15, 0.22, 0.1, 0.02, 0.5, 0.02, C.steel], [0, 0.46, 0.1, 0.32, 0.02, 0.02, C.steel], [0, 0.12, -0.1, 0.24, 0.14, 0.04, 0x55542e]]),
  // стрелы под классы брони — по той же лестнице, что патроны: наконечник и оперение своего цвета
  arrow_steel: def('Steel-tipped arrows', 'tool', 6, 'A forged steel head. Goes through class 1 plating — wardens, hunters, the station guards.', [
    [0, 0.006, 0, 0.012, 0.012, 0.62, C.wood, 'z'], [0, 0.006, -0.32, 0.022, 0.014, 0.06, 0xd4d9df], [0, 0.006, 0.28, 0.04, 0.004, 0.08, 0xe9e6dd]]),
  arrow_cored: def('Cored arrows', 'tool', 6, 'A hardened core in a sheet-metal head. Goes through class 2 — the Glass mile.', [
    [0, 0.006, 0, 0.012, 0.012, 0.62, C.wood, 'z'], [0, 0.006, -0.32, 0.022, 0.014, 0.06, 0x5c6670], [0, 0.006, 0.28, 0.04, 0.004, 0.08, 0x3f9fd8]]),
  arrow_tung: def('Tungsten arrows', 'tool', 6, 'A tungsten head, heavy in the hand. Goes through class 3 — hulks and the Foundry machines.', [
    [0, 0.006, 0, 0.012, 0.012, 0.62, C.wood, 'z'], [0, 0.006, -0.32, 0.024, 0.016, 0.06, 0x3a3f46], [0, 0.006, 0.28, 0.04, 0.004, 0.08, 0xe07a20]]),
  arrow_pen: def('Penetrator arrows', 'tool', 6, 'Machine steel over a tungsten needle. Goes through class 4 — the Hub.', [
    [0, 0.006, 0, 0.012, 0.012, 0.62, C.wood, 'z'], [0, 0.006, -0.32, 0.022, 0.014, 0.07, 0x2b2a33], [0, 0.006, 0.28, 0.04, 0.004, 0.08, 0x9a6aff]]),
  firebomb: def('Firebomb', 'tool', 2, 'A bottle of solvent with a rag in the neck. Thrown, it bursts and burns everything within three steps — machines, and you if you stand too close.', [
    [0, 0.06, 0, 0.06, 0.12, 0.06, 0x7a5a2a, 'y'], [0, 0.14, 0, 0.026, 0.05, 0.026, 0x7a5a2a, 'y'], [0, 0.185, 0, 0.03, 0.05, 0.03, C.white]]),
  // --- стадия 4: припасы патронного станка и наковальни
  lead: def('Lead', 'mat', 5, 'Wheel weights, pipe seals, battery plates. Bullets are cast from it.', [
    [0, 0.012, 0, 0.09, 0.024, 0.05, 0x5d6168], [0.01, 0.03, 0.004, 0.05, 0.014, 0.035, 0x70747c]]),
  casing: def('Spent casings', 'mat', 12, 'Brass that has been fired once. A press fills it again.', [
    [-0.02, 0.012, 0, 0.012, 0.024, 0.012, 0xc9a23a, 'y'], [0.0, 0.012, 0.01, 0.012, 0.024, 0.012, 0xc9a23a, 'y'], [0.02, 0.006, -0.008, 0.024, 0.012, 0.012, 0xb8912e, 'x']]),
  powder: def('Gunpowder', 'mat', 5, 'From fireworks, nail-gun charges and old shells — or mixed by a recipe.', [
    [0, 0.035, 0, 0.055, 0.07, 0.055, 0x2b2d31, 'y'], [0, 0.074, 0, 0.03, 0.012, 0.03, C.red, 'y']]),
  primer: def('Primers', 'mat', 10, 'A tray of percussion caps. Without one a round is a paperweight.', [
    [0, 0.008, 0, 0.07, 0.016, 0.05, 0x3f5a3a], [0, 0.018, 0, 0.06, 0.004, 0.04, 0xc9a23a]]),
  chem: def('Chemicals', 'mat', 5, 'Drain cleaner, fertilizer, matches. Powder and primers start here.', [
    [0, 0.05, 0, 0.06, 0.1, 0.06, 0xd9d2c0, 'y'], [0, 0.05, 0, 0.062, 0.04, 0.062, C.orange, 'y'], [0, 0.108, 0, 0.03, 0.016, 0.03, C.blue, 'y']]),
  sheet: def('Sheet metal', 'mat', 3, 'Hammered flat on an anvil. Shields and doors of it hold what boards do not.', [
    [0, 0.004, 0, 0.2, 0.008, 0.15, 0x8d949c], [0.01, 0.012, 0.005, 0.19, 0.008, 0.14, 0x7a8088]]),
  gunparts: def('Gun parts', 'mat', 5, 'Springs, pins and sears out of a firearm taken apart. The only thing that repairs another.', [
    [0, 0.008, 0, 0.07, 0.016, 0.03, 0x3a3f4a], [0.02, 0.02, 0.012, 0.03, 0.01, 0.03, C.steel], [-0.025, 0.018, -0.008, 0.016, 0.02, 0.016, C.steel, 'y']]),
  chute: def('Canopy', 'tool', 1, 'A wing of cloth and cord. Jump from high up, then press jump again: it opens and carries you where you look. It folds back into the bag.', [
    [0, 0.07, 0, 0.3, 0.14, 0.24, C.orange], [0, 0.145, 0, 0.24, 0.02, 0.18, C.cloth], [-0.09, 0.07, 0, 0.03, 0.15, 0.25, C.leather], [0.09, 0.07, 0, 0.03, 0.15, 0.25, C.leather]]),
  picks: def('Lockpicks', 'tool', 5, 'Bent out of springs. Opens a lock without a sound — turn the wrist until it gives, then press. A wrong press can snap one.', [
    [0, 0.004, 0, 0.006, 0.006, 0.12, C.steel], [0.012, 0.004, 0.005, 0.006, 0.006, 0.11, C.steel], [-0.012, 0.004, 0.02, 0.01, 0.006, 0.05, C.black]]),
  ammo9j: def('9 mm jacketed', 'tool', 12, 'Copper-jacketed rounds: they go through the armor of the Old market machines. Class 1.', [
    [0, 0.018, 0, 0.07, 0.036, 0.045, 0x7a3f2a], [0, 0.04, 0, 0.012, 0.012, 0.012, 0xc7773a, 'y'], [0.02, 0.04, 0.008, 0.012, 0.012, 0.012, 0xc7773a, 'y'], [-0.02, 0.04, -0.006, 0.012, 0.012, 0.012, 0xc7773a, 'y']]),
  shell: def('Buckshot shells', 'tool', 8, 'Eight pellets a shot. Tears up anything unarmored at ten steps and nothing at fifty.', [
    [-0.02, 0.03, 0, 0.022, 0.06, 0.022, C.red, 'y'], [0.012, 0.03, 0.006, 0.022, 0.06, 0.022, C.red, 'y'], [-0.02, 0.006, 0, 0.024, 0.012, 0.024, 0xc9a23a, 'y'], [0.012, 0.006, 0.006, 0.024, 0.012, 0.024, 0xc9a23a, 'y']]),
  slug: def('Slug shells', 'tool', 8, 'One heavy piece of lead in a steel cup instead of pellets. Class 1.', [
    [-0.02, 0.03, 0, 0.022, 0.06, 0.022, 0x3f6fa8, 'y'], [0.012, 0.03, 0.006, 0.022, 0.06, 0.022, 0x3f6fa8, 'y'], [-0.02, 0.006, 0, 0.024, 0.012, 0.024, 0xc9a23a, 'y'], [0.012, 0.006, 0.006, 0.024, 0.012, 0.024, 0xc9a23a, 'y']]),
  ammo76: def('Rifle rounds', 'tool', 10, 'Lead-tipped rounds for a carbine or a rifle.', [
    [0, 0.018, 0, 0.09, 0.036, 0.05, 0x4a4f3a], [0, 0.042, 0, 0.01, 0.016, 0.01, 0xc9a23a, 'y'], [0.025, 0.042, 0.008, 0.01, 0.016, 0.01, 0xc9a23a, 'y'], [-0.025, 0.042, -0.006, 0.01, 0.016, 0.01, 0xc9a23a, 'y']]),
  ammo76j: def('Rifle jacketed', 'tool', 10, 'Jacketed rifle rounds. Class 1.', [
    [0, 0.018, 0, 0.09, 0.036, 0.05, 0x7a3f2a], [0, 0.042, 0, 0.01, 0.016, 0.01, 0xc7773a, 'y'], [0.025, 0.042, 0.008, 0.01, 0.016, 0.01, 0xc7773a, 'y'], [-0.025, 0.042, -0.006, 0.01, 0.016, 0.01, 0xc7773a, 'y']]),
  att_sil: def('Suppressor', 'tool', 1, 'Screws onto a muzzle. The shot is heard from a third as far.', [
    [0, 0.018, 0, 0.036, 0.036, 0.16, 0x23262d, 'z']]),
  att_scope: def('Scope', 'tool', 1, 'Halves the scatter of whatever it sits on.', [
    [0, 0.03, 0, 0.034, 0.034, 0.15, 0x23262d, 'z'], [0, 0.008, 0, 0.02, 0.016, 0.06, 0x3a3f4a]]),
  att_laser: def('Laser sight', 'tool', 1, 'A red dot where the shot will land, from any hold.', [
    [0, 0.014, 0, 0.028, 0.028, 0.07, 0x23262d], [0, 0.014, -0.037, 0.012, 0.012, 0.004, C.red, 'z']]),
  att_mag: def('Extended magazine', 'tool', 1, 'Half as many rounds again before the next reload.', [
    [0, 0.012, 0, 0.03, 0.024, 0.16, 0x464c58]]),
  att_owl: def('Owl sight', 'tool', 1, 'The Lamplighter’s eye. A third of the scatter, and it fits any gun.', [
    [0, 0.03, 0, 0.04, 0.04, 0.13, 0x1f2430, 'z'], [0, 0.03, -0.068, 0.034, 0.034, 0.006, 0xffd24a, 'z'], [0, 0.03, 0.068, 0.03, 0.03, 0.004, 0xffd24a, 'z'], [0, 0.007, 0, 0.022, 0.014, 0.07, 0x3a4254]]),
  att_hush: def('Lodger’s baffle', 'tool', 1, 'It moved without a sound; now your gun does. Heard from an eighth as far, fits any gun.', [
    [0, 0.024, 0, 0.048, 0.048, 0.15, 0x4a3b2c, 'z'], [0, 0.024, -0.076, 0.016, 0.016, 0.003, 0x08090b, 'z'], ...[-0.05, 0, 0.05].map((z) => [0, 0.024, z, 0.05, 0.05, 0.008, 0x9ac04a, 'z'])]),
  att_coil: def('Echo coil', 'tool', 1, 'The coil behind its voice. A quarter more damage from any gun.', [
    [0, 0.02, 0, 0.026, 0.026, 0.12, 0xd8d2c4, 'z'], ...[-0.045, -0.02, 0.005, 0.03].map((z) => [0, 0.02, z, 0.038, 0.038, 0.01, 0xb0492f, 'z'])]),
  att_drum: def('Rust drum', 'tool', 1, 'Ticks used to live in it. Twice the rounds; it does not fit a revolver.', [
    [0, 0.022, 0, 0.11, 0.044, 0.11, 0x8a4a2a, 'y'], [0, 0.046, 0, 0.05, 0.006, 0.05, 0x3a3f44, 'y'], [0, 0.03, -0.07, 0.03, 0.03, 0.05, 0x4a2a1a]]),
  att_zero: def('Zero bolt', 'tool', 1, 'Hub-made, white as bone. Rounds go one class deeper, and the gun wears half as fast.', [
    [0, 0.014, 0, 0.026, 0.026, 0.13, 0xe8e8ee, 'z'], [0.02, 0.02, 0.04, 0.03, 0.012, 0.012, 0xa8a8b4], [0, 0.014, -0.067, 0.014, 0.014, 0.006, 0xff4adf, 'z']]),
  // --- стадия 4: самодельное второй ступени и огнестрел (только находки)
  machete: def('Machete', 'weapon', 1, 'A long blade off the anvil. Cuts deeper than a bat hits, and lasts.', [
    [0, 0.012, 0.2, 0.03, 0.024, 0.14, C.black], [0, 0.006, -0.1, 0.05, 0.006, 0.46, C.steel]]),
  spear: def('Spear', 'weapon', 1, 'A blade on a long shaft. Reaches a machine before it reaches you.', [
    [0, 0.014, 0.1, 0.028, 0.028, 1.3, C.wood, 'z'], [0, 0.012, -0.66, 0.04, 0.012, 0.22, C.steel]]),
  blade: def('Steel blade', 'weapon', 1, 'Forged, hardened and ground. Goes through plating that stops a kitchen knife. Class 1.', [
    [0, 0.012, 0.11, 0.03, 0.024, 0.12, 0x6b4630], [0, 0.008, -0.08, 0.034, 0.006, 0.28, 0xc9ced6], [0, 0.012, 0.04, 0.07, 0.014, 0.016, C.yellow]]),
  // холодное, что берёт броню 2-го и 3-го класса: кувалда (Стеклянная миля) и вольфрамовый тесак (Литейный ряд)
  sledge: def('Sledgehammer', 'weapon', 1, 'A breaker\'s hammer: a hardened steel head on a long handle. Slow and loud, but it caves in class 2 plating that turns a blade. Class 2.', [
    [0, 0.016, 0.12, 0.03, 0.03, 0.66, C.wood, 'z'], [0, 0.03, -0.24, 0.1, 0.07, 0.2, 0x4a4e55], [0, 0.03, -0.24, 0.104, 0.074, 0.03, 0x9aa1a9]]),
  cleaver: def('Tungsten cleaver', 'weapon', 1, 'A heavy chopping blade with a tungsten edge welded on. Bites through class 3 armour — the plate of hulks and the Foundry machines. Class 3.', [
    [0, 0.012, 0.13, 0.03, 0.024, 0.13, 0x2b2420], [0, 0.008, -0.09, 0.09, 0.007, 0.3, 0x6a7078], [-0.046, 0.008, -0.09, 0.006, 0.008, 0.3, 0xd4d9df]]),
  xbow: def('Crossbow', 'weapon', 1, 'Shoots arrows flat, hard and without a sound. Slow to span.', [
    [0, 0.02, 0.08, 0.04, 0.04, 0.6, 0x4a3220], [0, 0.03, -0.2, 0.62, 0.02, 0.03, C.woodD], [0, 0.045, 0.0, 0.004, 0.004, 0.4, C.paper]]),
  revolver: def('Revolver', 'weapon', 1, 'Six rounds, heavy ones. Never jams.', [
    [0, 0.016, -0.04, 0.028, 0.03, 0.2, 0x55595f], [0, 0.016, 0.02, 0.044, 0.044, 0.05, 0x44484e, 'z'], [0.04, 0.014, 0.08, 0.09, 0.026, 0.04, 0x6b4630]]),
  shotgun: def('Shotgun', 'weapon', 1, 'A pump gun. Five shells in the tube.', [
    [0, 0.02, -0.12, 0.032, 0.034, 0.62, 0x2b2f38], [0, 0.012, -0.2, 0.04, 0.03, 0.2, 0x6b4630], [0.02, 0.018, 0.3, 0.06, 0.03, 0.26, 0x6b4630]]),
  smg: def('Submachine gun', 'weapon', 1, 'Fires as long as the trigger is held. Empties a magazine in two seconds.', [
    [0, 0.02, -0.04, 0.036, 0.04, 0.36, 0x2b2f38], [0.06, 0.016, 0.0, 0.14, 0.026, 0.034, 0x464c58], [0.04, 0.014, 0.12, 0.09, 0.026, 0.04, 0x1c1a18]]),
  carbine: def('Carbine', 'weapon', 1, 'Ten rifle rounds, one for each pull of the trigger. Accurate across a street.', [
    [0, 0.02, -0.1, 0.034, 0.036, 0.7, 0x3a3f4a], [0.05, 0.016, 0.02, 0.1, 0.026, 0.04, 0x464c58], [0.02, 0.018, 0.32, 0.06, 0.03, 0.24, 0x4a3220]]),
  rifle: def('Rifle', 'weapon', 1, 'A bolt gun. Five rounds; each one stops a sentry — if it gets through the plating.', [
    [0, 0.02, -0.16, 0.03, 0.032, 0.9, 0x2b2f38], [0, 0.014, 0.0, 0.05, 0.03, 0.5, 0x6b4630], [0.02, 0.018, 0.36, 0.06, 0.03, 0.26, 0x6b4630], [0, 0.046, 0.05, 0.026, 0.026, 0.2, 0x23262d, 'z']]),
  // --- стадия 8: гранатомёт, гранаты, батарея дуговой турели (модели гранат — ниже, NADE_BOXES)
  launcher: def('Grenade launcher', 'weapon', 1, 'A single-shot 40 mm gun that breaks open like an old shotgun. Slow, short of rounds and very loud — and nothing else reaches a crowd round a corner. A grenade arms itself after five metres.', null),
  gren: def('Frag grenade', 'tool', 4, 'A 40 mm round for the launcher. Tears up everything within four metres, you included. Class 1.', null),
  grenheat: def('HEAT grenade', 'tool', 4, 'A shaped charge for the launcher: what it hits, it burns through. Little of it goes sideways. Class 3.', null),
  grenemp: def('EMP grenade', 'tool', 4, 'A 40 mm coil for the launcher. No harm — every machine within three and a half metres stands dead for four seconds.', null),
  battery: def('Battery pack', 'mat', 4, 'Cells and a coil wound together at a workbench. An arc turret lives on them: six discharges each.', [
    [0, 0.04, 0, 0.12, 0.08, 0.07, 0x2c2f33], [0, 0.05, 0.0355, 0.08, 0.03, 0.001, 0xe0b840], [-0.035, 0.086, 0, 0.018, 0.012, 0.018, 0xc9a23a, 'y'], [0.035, 0.086, 0, 0.018, 0.012, 0.018, 0x9aa1a9, 'y']]),
  // --- стадия 6: дальние районы
  fuel: def('Fuel', 'mat', 5, 'Diesel from a depot drum. Burns hot and long: firebombs, and a stove runs on it instead of wood.', [
    [0, 0.06, 0, 0.09, 0.12, 0.05, 0xa83a2a], [0.03, 0.13, 0, 0.02, 0.02, 0.02, 0x2b2d31, 'y']]),
  tungsten: def('Tungsten', 'mat', 5, 'A heavy grey bar from the foundry stores. Cores of class 3 rounds and armour plate are made of it.', [
    [0, 0.012, 0, 0.1, 0.024, 0.03, 0x7d8288], [0.005, 0.03, 0.002, 0.09, 0.012, 0.026, 0x9aa0a6]]),
  ammo9c: def('9 mm cored', 'tool', 12, 'A hardened steel core under the jacket: through the plating of the Glass mile machines. Class 2.', [
    [0, 0.018, 0, 0.07, 0.036, 0.045, 0x2f4f6a], [0, 0.04, 0, 0.012, 0.012, 0.012, 0x9aa1a9, 'y'], [0.02, 0.04, 0.008, 0.012, 0.012, 0.012, 0x9aa1a9, 'y'], [-0.02, 0.04, -0.006, 0.012, 0.012, 0.012, 0x9aa1a9, 'y']]),
  ammo76c: def('Rifle cored', 'tool', 10, 'Steel-cored rifle rounds. Class 2.', [
    [0, 0.018, 0, 0.09, 0.036, 0.05, 0x2f4f6a], [0, 0.042, 0, 0.01, 0.016, 0.01, 0x9aa1a9, 'y'], [0.025, 0.042, 0.008, 0.01, 0.016, 0.01, 0x9aa1a9, 'y'], [-0.025, 0.042, -0.006, 0.01, 0.016, 0.01, 0x9aa1a9, 'y']]),
  ammo76t: def('Rifle tungsten', 'tool', 10, 'A tungsten core in a rifle case — the only thing that goes through the armour of Foundry row. There is no 9 mm of it: the case is too short. Class 3.', [
    [0, 0.018, 0, 0.09, 0.036, 0.05, 0x1c1d20], [0, 0.042, 0, 0.01, 0.016, 0.01, 0x7d8288, 'y'], [0.025, 0.042, 0.008, 0.01, 0.016, 0.01, 0x7d8288, 'y'], [-0.025, 0.042, -0.006, 0.01, 0.016, 0.01, 0x7d8288, 'y']]),
  // стадия 7: центр
  hubsteel: def('Machine steel', 'mat', 5, 'A dark, dense ingot the machines cast for themselves in the Hub. Penetrator cores are made of it.', [
    [0, 0.012, 0, 0.1, 0.024, 0.034, 0x2b2a33], [0, 0.0245, 0, 0.09, 0.002, 0.028, 0x9a6aff]]),
  ammo76p: def('Rifle penetrator', 'tool', 10, 'Machine steel over a tungsten needle: the only round that goes through the armour of the Hub machines. Rifle only. Class 4.', [
    [0, 0.018, 0, 0.09, 0.036, 0.05, 0x2b2a33], [0, 0.042, 0, 0.01, 0.016, 0.01, 0x9a6aff, 'y']]),
  mask: def('Respirator', 'tool', 1, 'A rubber mask with a filter socket. Worn while it is in the bag: in the smog of Foundry row it breathes through a filter cartridge.', [
    [0, 0.04, 0, 0.12, 0.08, 0.08, 0x2b2d31], [0, 0.03, 0.05, 0.06, 0.06, 0.04, 0x5a5f68, 'z'], [0, 0.07, -0.02, 0.1, 0.01, 0.06, 0x3a3f4a]]),
  filter: def('Filter cartridge', 'tool', 4, 'Charcoal and cloth in a plastic can. Two hours of smog through a respirator.', [
    [0, 0.03, 0, 0.06, 0.06, 0.06, 0x5a5f68, 'y'], [0, 0.062, 0, 0.05, 0.006, 0.05, 0xd9b23c, 'y']]),
  medkit: def('First aid kit', 'aid', 1, 'Gives back most of your health. Takes a few seconds — not in the middle of a fight.', [
    [0, 0.035, 0, 0.16, 0.07, 0.11, C.white], [0, 0.071, 0, 0.07, 0.002, 0.022, C.red], [0, 0.071, 0, 0.022, 0.002, 0.07, C.red]]),
};

for (const id of Object.keys(ITEMS)) ITEMS[id].id = id;

// Оружие. slot — какое место занимает: 'hand' — самодельное (их два), 'fire' — огнестрельное (их три).
// dmg — урон, pen — класс пробития, reach — как далеко от глаз достаёт удар с экрана (до ползуна у ног — 1.8 м), len — длина клинка от кулака,
// swing — секунд на удар, noise — на сколько метров слышен удар или выстрел, dur — сколько ударов или
// выстрелов держит (самодельное изнашивается; чинят на верстаке).
export const WEAPONS = {
  knife: { slot: 'hand', kind: 'melee', dur: 90, dmg: 12, pen: 0, reach: 1.9, len: 0.3, swing: 0.5, noise: 0, knock: 0 },
  bat: { slot: 'hand', kind: 'melee', dur: 70, dmg: 26, pen: 0, reach: 2.3, len: 0.74, swing: 0.8, noise: 7, knock: 1 },
  club: { slot: 'hand', kind: 'melee', dur: 40, dmg: 20, pen: 0, reach: 2.2, len: 0.6, swing: 0.7, noise: 7, knock: 1 },
  machete: { slot: 'hand', kind: 'melee', dur: 140, dmg: 30, pen: 0, reach: 2.2, len: 0.6, swing: 0.6, noise: 4, knock: 0 },
  spear: { slot: 'hand', kind: 'melee', dur: 90, dmg: 24, pen: 0, reach: 3.0, len: 1.3, swing: 0.7, noise: 3, knock: 1 },
  blade: { slot: 'hand', kind: 'melee', dur: 160, dmg: 18, pen: 1, reach: 2.0, len: 0.4, swing: 0.45, noise: 0, knock: 0 },
  sledge: { slot: 'hand', kind: 'melee', dur: 110, dmg: 40, pen: 2, reach: 2.4, len: 0.86, swing: 1.0, noise: 9, knock: 1 },
  cleaver: { slot: 'hand', kind: 'melee', dur: 150, dmg: 34, pen: 3, reach: 2.1, len: 0.56, swing: 0.6, noise: 3, knock: 0 },
  bow: { slot: 'hand', kind: 'bow', dur: 80, dmg: 30, pen: 0, speed: 46, draw: 0.8, ammo: 'arrow', noise: 0 },
  xbow: { slot: 'hand', kind: 'xbow', dur: 120, dmg: 48, pen: 0, speed: 70, span: 2.2, ammo: 'arrow', noise: 0 },
  pistol: { slot: 'fire', kind: 'gun', dur: 380, dmg: 26, mag: 8, cal: '9', ammo: 'ammo9', cd: 0.2, spread: 0.012, noise: 48, reload: 1.7 },
  revolver: { slot: 'fire', kind: 'gun', dur: 520, dmg: 40, mag: 6, cal: '9', ammo: 'ammo9', cd: 0.45, spread: 0.01, noise: 55, reload: 2.4, wheel: true },
  shotgun: { slot: 'fire', kind: 'gun', dur: 300, dmg: 9, pellets: 8, mag: 5, cal: '12', ammo: 'shell', cd: 0.9, spread: 0.045, noise: 65, reload: 2.6, long: true, pump: true },
  smg: { slot: 'fire', kind: 'gun', dur: 700, dmg: 20, mag: 24, cal: '9', ammo: 'ammo9', cd: 0.085, auto: true, spread: 0.03, noise: 50, reload: 1.9 },
  carbine: { slot: 'fire', kind: 'gun', dur: 420, dmg: 44, mag: 10, cal: '76', ammo: 'ammo76', cd: 0.28, spread: 0.006, noise: 60, reload: 2.0, long: true },
  rifle: { slot: 'fire', kind: 'gun', dur: 260, dmg: 90, mag: 5, cal: '76', ammo: 'ammo76', cd: 1.1, spread: 0.002, noise: 70, reload: 2.6, long: true, bolt: true },
  // lob — граната летит по дуге с такой скоростью; arm — взводится через столько метров; ломается пополам: патрон один
  launcher: { slot: 'fire', kind: 'gun', dur: 90, dmg: 90, mag: 1, cal: '40', ammo: 'gren', cd: 0.6, spread: 0.008, noise: 45, reload: 2.4, long: true, wheel: true, lob: 40, arm: 5 },
};
// Патроны. cal — калибр; pen — класс пробития; k — множитель урона; foul — нагар за выстрел; one — у дроби: вместо
// дробин летит одна пуля во столько раз тяжелее.
export const AMMO = {
  ammo9: { cal: '9', pen: 0, k: 1, foul: 0.012 }, ammo9j: { cal: '9', pen: 1, k: 1.1, foul: 0.008 },
  shell: { cal: '12', pen: 0, k: 1, foul: 0.016 }, slug: { cal: '12', pen: 1, k: 1, one: 6, foul: 0.016 },
  ammo76: { cal: '76', pen: 0, k: 1, foul: 0.012 }, ammo76j: { cal: '76', pen: 1, k: 1.1, foul: 0.008 },
  ammo9c: { cal: '9', pen: 2, k: 1.05, foul: 0.01 }, ammo76c: { cal: '76', pen: 2, k: 1.15, foul: 0.01 }, ammo76t: { cal: '76', pen: 3, k: 1.25, foul: 0.014 },
  ammo76p: { cal: '76', pen: 4, k: 1.3, foul: 0.016 },
  // гранаты: blast — взрыв (sapper.js), direct — урон тому, в кого попала, emp — сколько стоят машины вокруг
  gren: { cal: '40', pen: 1, k: 1, foul: 0.02, blast: { r: 4, dmg: 90, pen: 1, self: 55, noise: 55 } },
  grenheat: { cal: '40', pen: 3, k: 1, foul: 0.02, direct: 200, blast: { r: 1.8, dmg: 50, pen: 3, self: 45, noise: 55 } },
  grenemp: { cal: '40', pen: 0, k: 1, foul: 0.02, emp: { r: 3.5, stun: 4, boss: 1.5, cd: 0, noise: 12 } },
};
// Стрелы: pen — класс пробития, k — множитель урона, tip и fl — цвет наконечника и оперения (модель на тетиве и
// в полёте). Лук и арбалет стреляют любыми; какими — выбирается в GEAR (или R на экране).
export const ARROWS = {
  arrow: { pen: 0, k: 1, tip: 0x9aa1a9, fl: 0xb8372f },
  arrow_steel: { pen: 1, k: 1.05, tip: 0xd4d9df, fl: 0xe9e6dd },
  arrow_cored: { pen: 2, k: 1.1, tip: 0x5c6670, fl: 0x3f9fd8 },
  arrow_tung: { pen: 3, k: 1.15, tip: 0x3a3f46, fl: 0xe07a20 },
  arrow_pen: { pen: 4, k: 1.2, tip: 0x2b2a33, fl: 0x9a6aff },
};
export const ARROW_IDS = Object.keys(ARROWS);
export const ammoFor = (cal) => Object.keys(AMMO).filter((id) => AMMO[id].cal === cal);
export const SLOTS = ['hand', 'hand', 'fire', 'fire', 'fire'];
// Что можно бросить: dmg — урон машине, в которую попал; noise — на сколько метров слышно падение; breaks — бьётся;
// blast — [радиус, урон в середине]: вспыхивает там, где разбилась.
export const THROWN = { brick: { dmg: 6, noise: 14 }, can: { dmg: 3, noise: 12 }, glass: { dmg: 4, noise: 16, breaks: true }, soda: { dmg: 3, noise: 12 }, firebomb: { dmg: 8, noise: 20, breaks: true, blast: [2.8, 34] } };
// Чем лечатся: сколько здоровья и за сколько секунд.
export const HEAL = { medkit: [60, 3], bandage: [25, 2], pills: [10, 1] };
export const MAX_HP = 100;
// Инструменты в руке: сколько ударов держат (чинят на верстаке).
export const TOOLS = { hammer: { dur: 160 }, crowbar: { dur: 120 } };

// Ключ от квартиры — не вещь сумки: клетку не занимает, лежит в связке (Bag.keys). В мире выглядит так.
// Там же, в связке, чертежи ('bp:<рецепт>') и записки с кодами сейфов ('code:<замок>'): взял — записано, вещь исчезла.
export const KEY_MODEL = [[0, 0.004, 0.02, 0.022, 0.006, 0.022, 0xc9a23a], [0, 0.004, -0.012, 0.007, 0.005, 0.045, 0xc9a23a], [0.007, 0.004, -0.028, 0.008, 0.005, 0.008, 0xc9a23a]];
export const BP_MODEL = [[0, 0.006, 0, 0.16, 0.012, 0.22, 0x2f5f9a], [0, 0.013, 0, 0.13, 0.002, 0.19, 0xdfe8f2], [-0.03, 0.0145, -0.03, 0.05, 0.001, 0.07, 0x2f5f9a], [0.035, 0.0145, 0.04, 0.04, 0.001, 0.05, 0x2f5f9a]];
export const NOTE_MODEL = [[0, 0.003, 0, 0.09, 0.006, 0.12, 0xe9e2a8], [0, 0.0065, -0.02, 0.06, 0.001, 0.008, 0x2b2d31], [0, 0.0065, 0.01, 0.05, 0.001, 0.008, 0x2b2d31]];
export const isKey = (id) => id.startsWith('key:');
export const isPlan = (id) => id.startsWith('bp:');
export const isCode = (id) => id.startsWith('code:');
export const isLetter = (id) => id.startsWith('note:');      // записка жильца: 'note:<помещение>' (stories.js)
export const isQuest = (id) => id.startsWith('q:');
// Вещи заданий выживших ('q:<вещь>'): лежат в связке, отдаются тому, кто просил (npc.js).
export const QITEMS = {
  insulin: { name: 'Medicine box', about: 'A cold box of insulin pens with a pharmacy label. Vera asked for it.', model: [[0, 0.04, 0, 0.16, 0.08, 0.1, 0xe9e6dd], [0, 0.081, 0, 0.162, 0.004, 0.06, 0x3f8a5a], [0, 0.05, 0.051, 0.05, 0.03, 0.002, 0xb8372f]] },
  notebook: { name: 'Constable\'s notebook', about: 'A soaked notebook with a badge number on the cover. Tomas\'s brother wrote in it.', model: [[0, 0.008, 0, 0.1, 0.016, 0.14, 0x2b3a5a], [0.002, 0.0165, 0, 0.09, 0.002, 0.13, 0xdfe8f2]] },
  drive: { name: 'Relay drive', about: 'A server drive marked RELAY-B. Marek can read the machines\' orders off it.', model: [[0, 0.01, 0, 0.1, 0.02, 0.14, 0x23262d], [0, 0.021, 0.03, 0.06, 0.002, 0.03, 0x2fa89a]] },
  mould: { name: 'Core mould', about: 'A graphite mould for tungsten cores, out of the foundry store. Hollis asked for it.', model: [[0, 0.025, 0, 0.12, 0.05, 0.08, 0x2b2d31], [0, 0.051, 0, 0.1, 0.002, 0.06, 0x5a5f68]] },
  keycard: { name: 'Relay keycard', about: 'A service card of the relay company: GLASS MILE TOWER — LIFT B. Ines wants it.', model: [[0, 0.002, 0, 0.054, 0.004, 0.086, 0x2f5f9a], [0, 0.0045, 0.02, 0.04, 0.001, 0.02, 0xc9a23a]] },
};
export const isNote = (id) => isKey(id) || isPlan(id) || isCode(id) || isQuest(id) || isLetter(id);      // всё, что лежит в связке, а не в клетке
export const keyOf = (unitKey) => `key:${unitKey}`;

export const GROUPS = [['all', 'ALL'], ['mat', 'MATERIALS'], ['food', 'FOOD'], ['aid', 'AID'], ['tool', 'TOOLS'], ['wear', 'WEAR']];      // оружие в сумке не лежит

export function itemName(id, num = null) {
  if (isKey(id)) return num ? `Key to apartment ${num}` : 'Key';
  if (isPlan(id)) return 'Blueprint';
  if (isCode(id)) return 'Note with a code';
  if (isLetter(id)) return 'Letter';
  if (isQuest(id)) return QITEMS[id.slice(2)]?.name || 'Parcel';
  return ITEMS[id]?.name || id;
}
// Пачки патронов: картонная коробка с цветной полосой (по ней видно сорт), откинутая крышка, ряды патронов —
// гильза и пуля своего цвета: свинец, медь, сталь, вольфрам. У винтовочных — длинные, у 9 мм — короткие.
function ammoBox(box, tip, rifle) {
  const w = rifle ? 0.09 : 0.07, d = 0.05, h = 0.03, n = rifle ? 4 : 3, m = rifle ? 2 : 2, cl = rifle ? 0.03 : 0.014, bl = rifle ? 0.016 : 0.008, r = rifle ? 0.009 : 0.0095;
  const out = [[0, h / 2, 0, w, h, d, 0x8a7a5c], [0, h * 0.55, d / 2 + 0.0008, w * 0.98, h * 0.45, 0.0016, box], [0, h * 0.55, -d / 2 - 0.0008, w * 0.98, h * 0.45, 0.0016, box],
    [0, h + 0.012, -d / 2 - 0.004, w, 0.026, 0.002, 0x9a8a6a, { r: -0.35 }]];
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const x = (i - (n - 1) / 2) * (w / n), z = (j - (m - 1) / 2) * 0.018;
    out.push([x, h + cl / 2 - 0.012, z, r, cl, r, 0xc9a23a, 'y'], [x, h + cl - 0.012 + bl / 2, z, r * 0.8, bl, r * 0.8, tip, 'y'], [x, h + cl - 0.012 + bl, z, r * 0.45, 0.003, r * 0.45, tip, 'o']);
  }
  return out;
}
for (const [id, box, tip, rifle] of [['ammo9', 0x3f6a3a, 0x7d8288, 0], ['ammo9j', 0xb06a30, 0xc7773a, 0], ['ammo9c', 0x2f5f8a, 0x9aa1a9, 0],
  ['ammo76', 0x5a6a2a, 0x7d8288, 1], ['ammo76j', 0xb06a30, 0xc7773a, 1], ['ammo76c', 0x2f5f8a, 0x9aa1a9, 1], ['ammo76t', 0x1c1d20, 0x3a3d42, 1], ['ammo76p', 0x2b2a33, 0x9a6aff, 1]]) ITEMS[id].model = ammoBox(box, tip, rifle);
// Гранаты 40 мм: гильза и головка своего цвета, стоят (ось — Y); [цвет головки, цвет пояска].
export const NADE = { gren: [0x5a6a2a, 0xc9a23a], grenheat: [0x24282e, 0xd0481f], grenemp: [0x3f6fa8, 0x9ad8ff] };
export const nadeBoxes = (id, x = 0, z = 0) => [[x, 0.024, z, 0.042, 0.048, 0.042, 0x9aa1a9, 'y'], [x, 0.05, z, 0.043, 0.008, 0.043, NADE[id][1], 'y'], [x, 0.069, z, 0.04, 0.032, 0.04, NADE[id][0], 'y'], [x, 0.09, z, 0.026, 0.014, 0.026, NADE[id][0], 'y']];
for (const id of Object.keys(NADE)) ITEMS[id].model = nadeBoxes(id, -0.025).concat(nadeBoxes(id, 0.025, 0.012));
// обвес: глушитель — труба с торцами и резьбой; прицел — труба с объективом, окуляром и барабанчиками;
// лазер — коробочка с красной линзой и хомутом; магазин — длинный, с пяткой
ITEMS.att_sil.model = [[0, 0.019, 0, 0.038, 0.038, 0.15, 0x23262d, 'z'], [0, 0.019, -0.077, 0.032, 0.032, 0.004, 0x3a3f4a, 'z'], [0, 0.019, -0.0795, 0.012, 0.012, 0.002, 0x08090b, 'z'],
  [0, 0.019, 0.082, 0.018, 0.018, 0.016, 0x8d939e, 'z'], ...[-0.05, -0.02, 0.01, 0.04].map((z) => [0, 0.019, z, 0.0395, 0.0395, 0.004, 0x30343b, 'z'])];
ITEMS.att_scope.model = [[0, 0.04, 0, 0.03, 0.03, 0.17, 0x1c1d20, 'z'], [0, 0.04, -0.075, 0.042, 0.042, 0.04, 0x1c1d20, 'z'], [0, 0.04, -0.096, 0.036, 0.036, 0.002, 0x2f6a8a, 'z'],
  [0, 0.04, 0.08, 0.036, 0.036, 0.03, 0x1c1d20, 'z'], [0, 0.04, 0.096, 0.03, 0.03, 0.002, 0x2f6a8a, 'z'], [0, 0.062, 0, 0.016, 0.014, 0.016, 0x2b2f38, 'y'], [0.02, 0.04, 0, 0.014, 0.016, 0.016, 0x2b2f38, 'x'],
  ...[-0.04, 0.04].map((z) => [0, 0.014, z, 0.024, 0.026, 0.014, 0x3a3f4a]), [0, 0.004, 0, 0.03, 0.008, 0.12, 0x30343b]];
ITEMS.att_laser.model = [[0, 0.016, 0, 0.028, 0.026, 0.07, 0x23262d], [0, 0.02, -0.036, 0.012, 0.012, 0.004, 0xe02a20, 'z'], [0, 0.034, 0, 0.032, 0.006, 0.05, 0x30343b],
  [0.015, 0.016, 0.02, 0.003, 0.008, 0.008, 0x8d939e], [0, 0.004, 0.0, 0.022, 0.008, 0.074, 0x1c1d20]];
ITEMS.att_mag.model = [[0, 0.015, 0, 0.034, 0.024, 0.2, 0x464c58], [0, 0.015, 0.104, 0.04, 0.03, 0.012, 0x1c1d20], [0, 0.028, -0.09, 0.012, 0.004, 0.02, 0xc9a23a, 'z'],
  [0.0172, 0.015, 0.02, 0.001, 0.008, 0.12, 0x2b2f38]];
// свинец — мягкий тусклый слиток с клеймом; вольфрам — три тяжёлых тёмных бруска
ITEMS.lead.model = [[0, 0.013, 0, 0.1, 0.026, 0.05, 0x5d6168], [0, 0.0265, 0, 0.088, 0.002, 0.04, 0x6b6f76], [0.02, 0.028, 0.006, 0.02, 0.0015, 0.012, 0x45484e]];
ITEMS.tungsten.model = [[0, 0.01, -0.016, 0.1, 0.02, 0.026, 0x6d7278], [0, 0.01, 0.016, 0.1, 0.02, 0.026, 0x6d7278], [0.004, 0.03, 0, 0.1, 0.02, 0.026, 0x80858b], [0.04, 0.041, 0, 0.012, 0.002, 0.016, 0xc9a23a]];

// Оружие и инструменты в мире и на значке — та же модель, что в руке (arsenal.js), положенная на бок.
for (const id of Object.keys(GUNS)) ITEMS[id].model = laid(whole(id));
for (const id of Object.keys(MELEE)) ITEMS[id].model = laid(MELEE[id].boxes);
ITEMS.xbow.model = laid(XBOW.body);

export const modelOf = (id) => (isKey(id) ? KEY_MODEL : isPlan(id) ? BP_MODEL : isCode(id) || isLetter(id) ? NOTE_MODEL : isQuest(id) ? QITEMS[id.slice(2)].model : ITEMS[id].model);
