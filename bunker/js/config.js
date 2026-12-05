// Все числа игры в одном месте. Модуль не зависит от three.js: его читает и генератор этажей,
// который проверяется отдельно, без браузера.

export const CFG = {
  cell: 2,               // сторона клетки карты, м: стены — целые клетки, коридор — одна клетка в ширину
  wallH: 3,              // высота потолка, м
  doorH: 2.3,            // высота дверного проёма, м
  playerRadius: 0.3,
  moveSpeedVr: 3.6,      // ходьба стиком, м/с
  moveSpeedDesk: 5.2,    // ходьба на экране, м/с
  mouseSens: [0.2, 3],
  maxHp: 100,
  maxArmor: 100,
  armorAbsorb: 0.6,      // какую долю урона берёт на себя броня, пока она есть
  pickupRadius: 0.75,    // на таком расстоянии от ног (или от руки) вещь подбирается, м
  doorRange: 2.3,        // дверь открывается, когда игрок ближе этого к её середине, м
  doorSpeed: 2.6,        // 1/с: дверь уходит вверх за ~0.4 с
  doorHold: 2.2,         // сколько дверь стоит открытой, когда рядом никого нет, с
  noiseCells: 9,         // выстрел слышно на столько клеток пути
  headshot: 2,           // множитель урона в голову
  knifeBackstab: 4,      // множитель удара ножом по врагу, который игрока ещё не заметил
  corpseMax: 40,         // тел на полу; старые исчезают
  fogNear: 10,
  fogFar: 52,
  laser: true,           // точка лазерного целеуказателя в шлеме
  hand: 'right',         // в какой руке оружие
  // перезарядка руками (шлем), все размеры в метрах
  grabRadius: 0.13,      // на таком расстоянии от магазина / затвора свободная рука их берёт
  insertRadius: 0.075,   // магазин в руке ближе этого к приёмнику — встаёт на место
  insertArm: 0.13,       // вынутый магазин надо отвести дальше этого, прежде чем он вставится обратно
  rackHold: 0.3,         // рука ушла от затвора дальше этого — затвор отпущен
  // двуручное оружие в одной руке: во сколько раз больше разброс, на сколько радиан выстрел задирает ствол
  // (умножается на kick оружия), как быстро ствол возвращается (1/с); twoHand — доля той же отдачи при хвате двумя руками
  // jerk — рывок ствола в момент выстрела (рад на единицу отдачи), wobble — как тяжёлый ствол гуляет в одной руке (рад)
  // flip — на сколько радиан выстрел закидывает ствол вверх в одной руке (на единицу отдачи), flipMax — предел,
  // flipSway — увод вбок, flipRecover — как медленно ствол опускается обратно, пока его не взяли второй рукой
  oneHand: {
    spread: 2.6, climb: 0.09, sway: 0.08, recover: 3.5, twoHand: 0.1, jerk: 0.04, wobble: 0.02,
    flip: 0.34, flipMax: 1.2, flipSway: 0.16, flipRecover: 0.9,
  },
  foreRadius: 0.15,      // на таком расстоянии от цевья свободная рука берётся за него
  foreHold: 0.3,         // рука ушла от цевья дальше этого — хват потерян
  // перезарядка на экране, секунды от нажатия R
  deskReload: { out: 0.25, in: 0.95, rack: 1.35, end: 1.6 },
};

// ------------------------------------------------------------------ оружие игрока
//
// mag — патронов в магазине; mags — с сколькими магазинами оружие обычно лежит на этаже ([от, до]);
// keep — остаётся у игрока навсегда (пистолет и нож), остальное выбрасывается, когда отстреляно.
// kind: ray — пуля долетает мгновенно; bolt — летящий заряд; nade — граната по дуге; rail — луч сквозь всех.
// two — двуручное: с одной руки его при стрельбе сильно задирает и водит (см. oneHand ниже), а взятое второй
// рукой за цевьё (fore — точка хвата) оно целится по линии двух рук и бьёт кучно.
// Модель (model) — набор коробок: [x, y, z, sx, sy, sz, цвет]. Ствол смотрит вдоль -Z, рукоять — в начале
// координат. magAt — где сидит магазин (его верхний торец), magSize — его размеры, magDir — куда он вынимается;
// rackAt — рукоятка взвода (затвор), rackBox — её размеры, rackTravel — на сколько её надо оттянуть (вдоль +Z).

const STEEL = 0x2b2f38, DARK = 0x17191e, GRIP = 0x1c1a18, WOOD = 0x6b4526, OLIVE = 0x3d4a2e;

export const WEAPONS = {
  knife: {
    name: 'Knife', slot: 1, keep: true, melee: true, dmg: 34, reach: 1.7, rate: 0.42,
    model: [
      [0, -0.02, 0.02, 0.03, 0.035, 0.12, GRIP],
      [0, -0.02, -0.045, 0.07, 0.02, 0.016, STEEL],
      [0, -0.02, -0.15, 0.008, 0.036, 0.2, 0xcfd6de],
      [0, -0.012, -0.27, 0.007, 0.02, 0.05, 0xcfd6de],
    ],
    blade: [-0.05, -0.3],   // отрезок лезвия вдоль -Z: им нож режет в шлеме
  },
  pistol: {
    name: 'Pistol', slot: 2, keep: true, kind: 'ray', mag: 8, dmg: 20, rate: 0.16, auto: false, spread: 0.008,
    kick: 1, noise: 1, pickup: 8,
    model: [
      [0, 0.016, -0.085, 0.034, 0.03, 0.2, STEEL],          // рамка
      [0, -0.062, 0.012, 0.032, 0.125, 0.052, GRIP, 0.28],  // рукоять (последнее число — наклон вокруг X)
      [0, -0.022, -0.05, 0.01, 0.04, 0.06, DARK],           // скоба
    ],
    slide: [[0, 0.048, -0.08, 0.036, 0.036, 0.21, 0x3a3f4a], [0, 0.07, -0.172, 0.006, 0.01, 0.012, 0xe8eaf0], [0, 0.07, 0.016, 0.02, 0.01, 0.008, DARK]],
    muzzle: [0, 0.046, -0.19],
    magAt: [0, -0.012, 0.0], magSize: [0.024, 0.13, 0.04], magTilt: 0.28, magColor: 0x23262d,
    rackAt: [0, 0.05, 0.0], rackBox: [0.042, 0.042, 0.09], rackTravel: 0.05,
  },
  rifle: {
    name: 'Rifle', two: true, fore: [0, 0.0, -0.36], slot: 3, kind: 'ray', mag: 30, mags: [2, 3], dmg: 16, rate: 0.095, auto: true, spread: 0.016,
    kick: 0.7, noise: 1.2,
    model: [
      [0, 0.03, -0.12, 0.044, 0.07, 0.36, STEEL],           // ствольная коробка
      [0, 0.036, -0.44, 0.022, 0.022, 0.3, DARK],           // ствол
      [0, 0.02, -0.36, 0.05, 0.05, 0.2, WOOD],              // цевьё
      [0, 0.0, 0.2, 0.04, 0.09, 0.26, WOOD],                // приклад
      [0, -0.062, 0.012, 0.032, 0.115, 0.05, GRIP, 0.3],
      [0, 0.078, -0.2, 0.012, 0.03, 0.03, DARK],            // целик
      [0, 0.064, -0.57, 0.008, 0.04, 0.012, DARK],          // мушка
    ],
    slide: [[0.034, 0.045, -0.1, 0.03, 0.018, 0.03, 0x8d939e]],
    muzzle: [0, 0.036, -0.6],
    magAt: [0, -0.008, -0.16], magSize: [0.028, 0.2, 0.062], magTilt: -0.22, magColor: 0x2a2d33,
    rackAt: [0.04, 0.045, -0.1], rackBox: [0.05, 0.03, 0.05], rackTravel: 0.07,
  },
  shotgun: {
    name: 'Shotgun', two: true, fore: [0, 0.0, -0.36], slot: 4, kind: 'ray', mag: 6, mags: [2, 3], dmg: 9, pellets: 9, rate: 0.6, auto: false, spread: 0.07,
    kick: 1.8, noise: 1.5,
    model: [
      [0, 0.03, -0.1, 0.05, 0.075, 0.3, DARK],
      [0, 0.045, -0.46, 0.03, 0.03, 0.44, STEEL],
      [0, 0.004, -0.4, 0.034, 0.034, 0.3, STEEL],
      [0, 0.0, 0.2, 0.042, 0.1, 0.26, WOOD],
      [0, -0.062, 0.012, 0.034, 0.115, 0.05, WOOD, 0.3],
    ],
    slide: [[0, 0.0, -0.36, 0.056, 0.056, 0.14, WOOD]],   // цевьё-помпа
    muzzle: [0, 0.045, -0.69],
    magAt: [0, -0.01, -0.14], magSize: [0.036, 0.13, 0.07], magTilt: 0, magColor: 0x30332f,
    rackAt: [0, 0.0, -0.36], rackBox: [0.06, 0.06, 0.14], rackTravel: 0.08,
  },
  mg: {
    name: 'Machine gun', two: true, fore: [0, 0.0, -0.44], slot: 5, kind: 'ray', mag: 80, mags: [1, 2], dmg: 15, rate: 0.068, auto: true, spread: 0.034,
    kick: 0.9, noise: 1.5,
    model: [
      [0, 0.036, -0.16, 0.06, 0.09, 0.46, OLIVE],
      [0, 0.04, -0.6, 0.03, 0.03, 0.46, DARK],
      [0, 0.04, -0.5, 0.05, 0.05, 0.2, STEEL],              // кожух ствола
      [0, 0.004, 0.2, 0.044, 0.09, 0.22, OLIVE],
      [0, -0.062, 0.012, 0.034, 0.115, 0.05, GRIP, 0.3],
      [0, 0.1, -0.12, 0.016, 0.03, 0.2, DARK],              // ручка для переноски
      [0, -0.06, -0.52, 0.012, 0.15, 0.012, DARK],          // сошка
    ],
    slide: [[0.044, 0.05, -0.06, 0.03, 0.022, 0.04, 0x8d939e]],
    muzzle: [0, 0.04, -0.84],
    magAt: [0, -0.01, -0.2], magSize: [0.1, 0.11, 0.13], magTilt: 0, magColor: 0x39452b,
    rackAt: [0.05, 0.05, -0.06], rackBox: [0.05, 0.035, 0.06], rackTravel: 0.08,
  },
  launcher: {
    name: 'Grenade launcher', two: true, fore: [0, 0.0, -0.3], slot: 6, kind: 'nade', mag: 4, mags: [1, 2], dmg: 130, radius: 4.2, rate: 0.7, auto: false,
    spread: 0.01, speed: 26, kick: 2, noise: 1.2,
    model: [
      [0, 0.03, -0.08, 0.06, 0.08, 0.26, OLIVE],
      [0, 0.04, -0.34, 0.07, 0.07, 0.3, STEEL],             // толстый ствол
      [0, 0.0, 0.18, 0.042, 0.09, 0.2, OLIVE],
      [0, -0.062, 0.012, 0.034, 0.115, 0.05, GRIP, 0.3],
      [0, 0.09, -0.2, 0.01, 0.04, 0.02, DARK],
    ],
    slide: [[0, 0.082, -0.04, 0.03, 0.02, 0.06, 0x8d939e]],
    muzzle: [0, 0.04, -0.5],
    magAt: [0, -0.012, -0.1], magSize: [0.11, 0.1, 0.11], magTilt: 0, magColor: 0x4a5a34,
    rackAt: [0, 0.085, -0.04], rackBox: [0.05, 0.035, 0.07], rackTravel: 0.06,
  },
  plasma: {
    name: 'Plasma rifle', two: true, fore: [0, -0.01, -0.32], slot: 7, kind: 'bolt', mag: 40, mags: [1, 2], dmg: 30, rate: 0.11, auto: true, spread: 0.012,
    speed: 46, kick: 0.5, noise: 1, glow: 0x35e0ff,
    model: [
      [0, 0.03, -0.12, 0.056, 0.08, 0.4, 0x3b4252],
      [0, 0.03, -0.42, 0.04, 0.04, 0.22, 0x1d2230],
      [0, 0.07, -0.2, 0.062, 0.012, 0.3, 0x1b6e86],         // светящаяся накладка
      [0, 0.0, 0.2, 0.04, 0.08, 0.22, 0x2a2f3c],
      [0, -0.062, 0.012, 0.032, 0.115, 0.05, GRIP, 0.3],
    ],
    slide: [[0.04, 0.03, -0.02, 0.026, 0.03, 0.05, 0x35e0ff]],
    muzzle: [0, 0.03, -0.54],
    magAt: [0, -0.012, -0.18], magSize: [0.05, 0.1, 0.1], magTilt: 0, magColor: 0x1b6e86,
    rackAt: [0.045, 0.03, -0.02], rackBox: [0.05, 0.04, 0.06], rackTravel: 0.06,
  },
  rail: {
    name: 'Railgun', two: true, fore: [0, 0.0, -0.36], slot: 8, kind: 'rail', mag: 4, mags: [1, 2], dmg: 170, rate: 1.1, auto: false, spread: 0,
    kick: 2.4, noise: 1.5, glow: 0xb48cff,
    model: [
      [0, 0.03, -0.12, 0.05, 0.08, 0.38, 0x2c2a3a],
      [0.02, 0.04, -0.52, 0.012, 0.03, 0.5, 0x8d7ad0],      // две направляющие
      [-0.02, 0.04, -0.52, 0.012, 0.03, 0.5, 0x8d7ad0],
      [0, 0.0, 0.2, 0.04, 0.085, 0.22, 0x2c2a3a],
      [0, -0.062, 0.012, 0.032, 0.115, 0.05, GRIP, 0.3],
      [0, 0.09, -0.1, 0.03, 0.04, 0.14, DARK],              // прицел
    ],
    slide: [[0, 0.03, 0.06, 0.07, 0.03, 0.04, 0xb48cff]],
    muzzle: [0, 0.04, -0.78],
    magAt: [0, -0.012, -0.16], magSize: [0.04, 0.12, 0.08], magTilt: 0, magColor: 0x5a4a8a,
    rackAt: [0, 0.03, 0.06], rackBox: [0.08, 0.04, 0.05], rackTravel: 0.06,
  },
};
export const WEAPON_ORDER = Object.keys(WEAPONS);

// ------------------------------------------------------------------ враги
//
// from — с какого этажа встречается; w — вес при жребии (растёт с этажом на wUp за этаж);
// hp, speed (м/с), react (с: от «увидел» до «начал стрелять»), sight (м).
// range — на каком расстоянии держится от игрока [от, до]; gun — чем стреляет:
//   dmg, speed (м/с, пули летят заметно медленнее настоящих: от них уходят), burst [от, до] выстрелов в очереди,
//   gap — пауза между выстрелами очереди, rest — между очередями, spread — разброс, рад.
// drop — что выпадает: [вещь, вероятность].
// look — как выглядит (см. models.js).

export const MOBS = {
  grunt: {
    name: 'Guard', from: 1, w: 10, wUp: -0.5, hp: 30, speed: 2.4, react: 0.7, sight: 22, range: [4, 12],
    gun: { dmg: 8, speed: 17, burst: [1, 2], gap: 0.4, rest: 1.3, spread: 0.07 },
    drop: [['ammo', 0.45], ['health5', 0.12]],
    look: { uniform: 0x5c6a4a, pants: 0x3a3f33, head: 'cap', headColor: 0x4a563a, weapon: 'pistol' },
  },
  rifleman: {
    name: 'Rifleman', from: 1, w: 5, wUp: 0.6, hp: 45, speed: 2.7, react: 0.6, sight: 26, range: [6, 16],
    gun: { dmg: 6, speed: 21, burst: [3, 5], gap: 0.13, rest: 1.6, spread: 0.075 },
    drop: [['w:rifle', 0.3], ['ammo', 0.25], ['health5', 0.1]],
    look: { uniform: 0x4a5a6e, pants: 0x2f3742, head: 'helmet', headColor: 0x3d4a5a, weapon: 'rifle' },
  },
  dog: {
    name: 'Dog', from: 1, w: 4, wUp: 0.2, hp: 22, speed: 6.2, react: 0.25, sight: 20, range: [0, 0], melee: { dmg: 9, reach: 1.25, rate: 0.75, wind: 0.22 },
    drop: [],
    look: { kind: 'dog', fur: 0x4a3524, dark: 0x241a12 },
  },
  brute: {
    name: 'Brute', from: 2, w: 3, wUp: 0.3, hp: 80, speed: 4.2, react: 0.45, sight: 20, range: [0, 0], melee: { dmg: 16, reach: 1.5, rate: 0.95, wind: 0.34 },
    drop: [['health10', 0.3], ['armor5', 0.25]],
    look: { uniform: 0x7a3a2e, pants: 0x2e2a28, head: 'bald', scale: 1.14, bulk: 1.3, weapon: 'baton' },
  },
  grenadier: {
    name: 'Grenadier', from: 2, w: 3, wUp: 0.4, hp: 45, speed: 2.5, react: 0.7, sight: 24, range: [7, 15],
    gun: { dmg: 8, speed: 17, burst: [1, 2], gap: 0.4, rest: 1.2, spread: 0.07 },
    nade: { dmg: 34, radius: 3.4, fuse: 2.1, every: 4.2, min: 4.5, max: 17 },
    drop: [['ammo', 0.4], ['w:launcher', 0.12]],
    look: { uniform: 0x5a5236, pants: 0x38341f, head: 'helmet', headColor: 0x6a6238, weapon: 'pistol', pack: 0x4a4426 },
  },
  shotgunner: {
    name: 'Shotgunner', from: 2, w: 3, wUp: 0.3, hp: 55, speed: 3.1, react: 0.55, sight: 20, range: [3, 8],
    gun: { dmg: 5, speed: 19, burst: [1, 1], pellets: 5, gap: 0.2, rest: 1.7, spread: 0.13 },
    drop: [['w:shotgun', 0.32], ['health5', 0.15]],
    look: { uniform: 0x3e3e46, pants: 0x25252b, head: 'hood', headColor: 0x2a2a30, weapon: 'shotgun' },
  },
  sniper: {
    name: 'Sniper', from: 3, w: 2, wUp: 0.25, hp: 32, speed: 2.1, react: 0.5, sight: 60, range: [12, 60],
    snipe: { dmg: 34, aim: 1.7, lock: 0.5, rest: 2.4 },
    drop: [['ammo', 0.4], ['w:rail', 0.1]],
    look: { uniform: 0x2f3a2a, pants: 0x232b20, head: 'hood', headColor: 0x27301f, weapon: 'sniper', lens: 0xff3030 },
  },
  gunner: {
    name: 'Machine gunner', from: 3, w: 2, wUp: 0.35, hp: 120, speed: 1.9, react: 0.9, sight: 26, range: [6, 16],
    gun: { dmg: 5, speed: 23, burst: [14, 22], gap: 0.075, rest: 2.4, spread: 0.1, wind: 0.6, plant: true },
    drop: [['w:mg', 0.4], ['armor25', 0.2], ['health10', 0.2]],
    look: { uniform: 0x4d4d3a, pants: 0x2c2c22, head: 'helmet', headColor: 0x33332a, scale: 1.1, bulk: 1.35, weapon: 'mg', pack: 0x3a3a2a },
  },
  trooper: {
    name: 'Plasma trooper', from: 5, w: 1.5, wUp: 0.4, hp: 90, speed: 3.0, react: 0.5, sight: 28, range: [6, 16],
    gun: { dmg: 11, speed: 24, burst: [3, 4], gap: 0.2, rest: 1.5, spread: 0.05, plasma: true },
    drop: [['w:plasma', 0.35], ['armor25', 0.2]],
    look: { uniform: 0x2b3350, pants: 0x1d2236, head: 'visor', headColor: 0x1c2032, weapon: 'plasma', lens: 0x35e0ff, scale: 1.05 },
  },
  rocketeer: {
    name: 'Rocketeer', from: 6, w: 1, wUp: 0.3, hp: 80, speed: 2.2, react: 0.8, sight: 30, range: [9, 20],
    gun: { dmg: 30, speed: 13, burst: [1, 1], gap: 0.5, rest: 3.0, spread: 0.03, rocket: true, radius: 3 },
    drop: [['w:launcher', 0.35], ['health10', 0.25]],
    look: { uniform: 0x5a2f2f, pants: 0x2e1f1f, head: 'helmet', headColor: 0x402222, weapon: 'launcher', pack: 0x3a2020, scale: 1.06, bulk: 1.15 },
  },
};

// ------------------------------------------------------------------ вещи

export const ITEMS = {
  health5: { name: '+5 health', heal: 5, size: 0.14, color: 0x4fd06a },
  health10: { name: '+10 health', heal: 10, size: 0.2, color: 0x4fd06a },
  health50: { name: '+50 health', heal: 50, size: 0.3, color: 0xf0f0f0 },
  health100: { name: 'Full health', heal: 100, size: 0.4, color: 0xf0f0f0 },
  armor5: { name: '+5 armor', armor: 5, color: 0x6aa0ff },
  armor25: { name: '+25 armor', armor: 25, color: 0x4a7ae0 },
  armor50: { name: '+50 armor', armor: 50, color: 0x3a5fc0 },
  armor100: { name: 'Full armor', armor: 100, color: 0xd0a030 },
  ammo: { name: 'Pistol rounds', ammo: 8, color: 0xc9a23a },
  ammobox: { name: 'Box of pistol rounds', ammo: 24, color: 0xc9a23a },
};
export const KEY_COLORS = { red: 0xff3b3b, blue: 0x3b8bff, yellow: 0xffd23b };
export const KEY_ORDER = ['red', 'blue', 'yellow'];

// ------------------------------------------------------------------ сложность и рост этажей

export const DIFFS = [
  { id: 'easy', name: 'Easy', desc: 'Fewer enemies, half damage', mobs: 0.7, dmg: 0.5, react: 1.4, loot: 1.3 },
  { id: 'normal', name: 'Normal', desc: 'The way it is meant to be', mobs: 1, dmg: 1, react: 1, loot: 1 },
  { id: 'hard', name: 'Hard', desc: 'More enemies, quicker on the trigger', mobs: 1.3, dmg: 1.35, react: 0.75, loot: 0.9 },
  { id: 'brutal', name: 'Brutal', desc: 'Crowds, double damage, little loot', mobs: 1.6, dmg: 2, react: 0.55, loot: 0.75 },
];
export const DIFF_DEFAULT = 'normal';

// Как этаж n отличается от первого: враги крепче, быстрее, раньше стреляют и точнее целятся; карта больше.
export function floorScale(n) {
  const k = n - 1;
  return {
    hp: 1 + 0.07 * k,
    speed: Math.min(1.5, 1 + 0.035 * k),
    react: Math.max(0.45, 1 - 0.05 * k),
    aim: Math.max(0.5, 1 - 0.045 * k),        // множитель разброса
    shot: Math.min(1.5, 1 + 0.03 * k),        // скорость пуль
    dmg: 1 + 0.04 * k,
    density: Math.min(2, 1 + 0.09 * k),       // врагов на клетку
    rooms: Math.min(26, 10 + Math.floor(k * 1.5)),
    size: Math.min(46, 30 + k * 2),           // сторона карты в клетках
    keys: n < 2 ? 1 : n < 4 ? 2 : 3,
  };
}
