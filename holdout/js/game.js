import * as THREE from 'three';
import { BoxBatch, compile } from '../../engine/js/batch.js';
import { Hand, POSE } from '../../engine/js/hands.js';
import { stick } from '../../engine/js/input.js';
import { sky } from '../../engine/js/scenery.js';
import { City } from './city.js';
import { CityMat } from './mats.js';
import { Body, PH, fallDamage } from './phys.js';
import { Bag, BAG_CELLS } from './player.js';
import { ITEMS, WEAPONS, THROWN, MAX_HP, TOOLS, AMMO, ammoFor, isKey, isPlan, isCode, isLetter, isNote, itemName, modelOf } from './items.js';
import { Home, rayBox, inBox } from './home.js';
import { Needs, NEEDS, FOOD, daylight, clockText } from './needs.js';
import { BUILD, hpMax, isFree } from './shelter.js';
import { fxNames } from './affix.js';
import { breakdown, breakable, isHeap, lot, listOf } from './breaker.js';
import { DISMANTLE, PRY, pryGive, canMake, AT, UPS, BLUEPRINTS, RECIPES, known, recipeName } from './craft.js';
import { rollGun, plainGun, gunCard, gunName, gunStats, cond as gunCond, maxShots, magCap, stripGun, repairCost, DISTRICT_U, GRADES, ATTACH, fits, clash, TUNE, CLEAN, rollGrade } from './guns.js';
import { LOCKS, PICK, pinAngle, SAFES, codeDigits } from './places.js';
import { PERKS, perkMods, tierOf } from './perks.js';
import { hash, hashStr } from './rnd.js';
import { currentQuest } from './quests.js';
import { questOf } from './journal.js';
import { Drive } from './grab.js';
import { Menu, Wheel, cellCond } from './ui.js';
import { GRAB } from './consts.js';
import { Metro, metroSpawns, UNDER, CAR } from './metro.js';
import { Hunt } from './hunt.js';
import { groundBase, BOUNDS, cacheHouse, ZONES, zoneAt, AVENUE_Z, USES, specials } from './citygen.js';
import { NodeRun } from './node.js';
import { Fx } from '../../engine/js/fx.js';
import { Nav } from './nav.js';
import { Robots, RCFG } from './robots.js';
import { drawRobots, shed, modOff, wreck } from './robodraw.js';
import { Arms, drawMag } from './weapons.js';
import { QUICK, isNav, entryInfo, remember, loadQuick } from './quick.js';
import { WEAR, isWear, packCells, vestAbsorb, loadWorn } from './wear.js';
import { Carry, holdFist } from './carry.js';
import { Debris } from './debris.js';
import { Wrist } from './wrist.js';
import { verdict } from './shelter.js';
import { floorY, BEVEL_DYN, BEVEL_SEG, WALL_EXT } from './consts.js';
import { toWorldX, toWorldZ, quarterOf, DISTRICT } from './citygen.js';
import { NOISE } from './stealth.js';
import { SH } from './shelter.js';
import { Sapper, SAPPER, isBomb } from './sapper.js';
import { Turrets, TURRETS, TURRET, isTurret, loadOf } from './turret.js';
import { cargoBlast } from './convoy.js';
import { Weather, forecastText } from './weather.js';
import { Rain } from './rain.js';
import { Gleaners, DEN } from './gleaner.js';
import { initPlaces } from './pick.js';
import { PLACE, AREA } from './special.js';
import { Lookout } from './lookout.js';
import { T as SPIRE, TY, TOP } from './tower.js';
import { placeOf as placeKind, QUARTER } from './citygen.js';
import { TALES } from './stories.js';
import { Critters, CRITTER } from './critters.js';
import { Events } from './events.js';
import { manModel } from './people.js';
import { DROP, dropSite, dropLoot, dropGuards, dropSpot, guardSpot, WRECK } from './drops.js';
import { People, FOLK } from './people.js';
import { Sites } from './sites.js';
import { QITEMS, isQuest } from './items.js';

// Игра: тело игрока в городе, руки, сумка, оружие, машины вокруг. Дома можно обыскать руками, за любой край —
// взяться и подтянуться; улицы держат машины: их обходят тихо, а если увидели — дерутся или бегут. Любую
// квартиру можно сделать убежищем (home.js): заколотить окна, поставить засов и кровать — и пережить ночь.
// Идёт время: сутки — 20 минут; еда, вода и энергия убывают (needs.js).
//
// Управление.
//   Шлем: левый стик — идти, правый — поворот рывком, A — прыжок, X — планшет (сумка, снаряжение, карта),
//     курок у лба — фонарь или ПНВ (кнопки у него нет: включался случайно), B (держать) — колесо: что взять в руку, поесть, повторить постройку. Присесть — присесть самому.
//     Курок с выбранным проектом — поставить постройку; X — отменить проект.
//     Хват (боковая кнопка): у ручки — взяться и тянуть, у вещи — взять, у края выше пояса — повиснуть и
//     подтянуться; отпустил у самого верха — тело перелезает само. Оружие — в правой руке (лук — в левой), курок —
//     выстрел или бросок; как перезаряжать и стрелять из лука — в weapons.js.
//   Экран: WASD, мышь, пробел — прыжок, C — присесть, Shift — бежать, Alt — идти тихо, F — действие, левая кнопка — оружие в руке
//     (с пустыми руками — действие), 1–5 — оружие, G — вещь для броска, X — убрать из рук, R — перезарядка,
//     H — перевязаться, E / Tab — планшет, Q — фонарь, 6 — молоток, 7 — лом, B — повторить постройку, N — поесть
//     или попить. Прыжок в стену с W — схватиться за край.

const WALK = 3.4, SNEAK = 1.5, CROUCH = 1.3, RUN = 5.6;      // бег: Shift на экране, нажатый левый стик в шлеме
const MENU_D = 1.05, MENU_K = 1.75;      // меню в шлеме: в стольких метрах перед лицом и во столько раз крупнее экранного
const LEAN = 0.7;      // на сколько голова в шлеме может уйти от тела, которое упёрлось в мебель
// Смог промзоны: фильтра хватает на столько часов игры; без него — столько здоровья в секунду.
export const SMOG = { filter: 2, hp: 0.9 };
const SKY = { top: [0x6f8ea8, 0x05070c], horizon: [0xaab7bd, 0x0c1018], bottom: [0x8a8f8c, 0x06080b], fog: [0xaab7bd, 0x0a0d13] };
const _fw = new THREE.Vector3();
const _c1 = new THREE.Color(), _c2 = new THREE.Color();
const NAMES = { bed2: 'Double bed', ktable: 'Kitchen table', bookshelf: 'Bookshelf', wallshelf: 'Wall shelf', coatrack: 'Coat rack', shopshelf: 'Shop shelf', nightstand: 'Nightstand', kbase: 'Cupboard', ksink: 'Sink cupboard', kwall: 'Wall cupboard', medcab: 'Medicine cabinet', hallcab: 'Cabinet', tvstand: 'TV stand', toolcab: 'Tool cabinet', shoerack: 'Shoe rack', mat: 'Doormat', bin: 'Dumpster', car: 'Car', register: 'Cash register', gunrack: 'Gun rack', locker: 'Locker', safe: 'Safe', storeroom: 'Storeroom door', keyrack: 'Key rack', toolcab2: 'Cabinet' };
const RECIPES_BY_BP = (bp) => RECIPES.filter((r) => r.bp === bp).map((r) => recipeName(r)).join(', ');
const _p2 = new THREE.Vector3(), _o = new THREE.Vector3(), _f = new THREE.Vector3(), _fh = new THREE.Vector3(), _mp = [0, 0, 0];
const _h = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
// Свободная кисть относительно рукояти контроллера: на 45° вперёд — пальцы обхватывают рукоять сверху-спереди.
// Кисть с холодным наклонена своим TILT (weapons.js), с пистолетом — по лучу контроллера.
const HAND_FIX = new THREE.Matrix4().makeRotationX(-45 * Math.PI / 180);
const TRAVEL = 2.6 / 768 * 1.15;      // часов на метр по прямой между убежищами: как пешком (far.mjs: 768 м — 2,6 ч), с обходами
const LATCH = 0.12;      // рад: на столько надо сдвинуть закрытую дверь, чтобы она сошла с защёлки
const OIL = 0x5a3812, OIL_HI = 0xd0a048;      // масло: капли (тёмный янтарь — видно и на тёмном) и блики на них
// модуль выбит: что всплывает над машиной
const MOD_NAME = { cell: 'CELL', optics: 'OPTICS', gun: 'GUN', launcher: 'LAUNCHER', chassis: 'TRACK', cargo: 'CARGO' };
const MOD_DOWN = { cell: 'CELL DOWN', optics: 'BLIND', gun: 'DISARMED', launcher: 'DISARMED', chassis: 'STALLED', cargo: 'CARGO BLOWN' };
const GLASS_HIT = 2.6;      // м/с поперёк стекла — с такой скорости удар оружием выбивает окно (шлем)
const _hq = new THREE.Quaternion(), _hq2 = new THREE.Quaternion(), _hr = new THREE.Quaternion(), _hp = new THREE.Vector3();
const LAMP = compile(modelOf('flashlight'));
const WRECKC = compile(WRECK), DENC = compile(DEN), CRITC = Object.fromEntries(Object.entries(CRITTER).map(([k, v]) => [k, compile(v)]));
// случаи на улице (events.js): человек на крыше, малый дрон, звонок сигнализации
// Следы именной машины (hunt.js): гильзы и царапины; сорванная дверь; растерзанная машина.
const SCR = (x, z, l) => [x, 0.012, z, 0.05, 0.012, l, 0x1c1a18];
const HUNTC = [
  compile([...[-0.3, -0.1, 0.1, 0.3].map((x) => SCR(x, x * 0.4, 1.7)), ...[-0.3, -0.1, 0.1, 0.3].map((x) => SCR(x + 0.9, 1.9 + x * 0.4, 1.4)), ...Array.from({ length: 11 }, (_, i) => [Math.sin(i * 2.3) * 0.8, 0.012, Math.cos(i * 1.7) * 0.9, 0.012, 0.012, 0.05, 0xc9a23a])]),
  compile([[0, 0.06, 0, 0.85, 0.06, 2.05, 0x6f4d2b], [0.3, 0.1, 0.2, 0.03, 0.03, 0.12, 0xb9bcc0], ...[-0.2, 0, 0.2].map((x) => [x, 0.093, 0.1 + x, 0.04, 0.012, 1.1, 0x1c140c]), ...[-0.3, -0.1, 0.1, 0.3].map((x) => SCR(x + 1, 0.4 + x * 0.3, 1.8)), [-0.7, 0.05, 0.9, 0.3, 0.05, 0.12, 0x8a6238]]),
  compile([[0, 0.17, 0, 0.55, 0.3, 0.8, 0x6a4430], [0.5, 0.08, 0.5, 0.12, 0.12, 0.55, 0x4a5058], [-0.6, 0.06, -0.3, 0.5, 0.1, 0.12, 0x4a5058], [0.1, 0.1, -0.8, 0.26, 0.2, 0.24, 0x5c6670], [0.1, 0.12, -0.93, 0.08, 0.05, 0.02, 0x2a1210], [0, 0.01, 0.1, 1.5, 0.01, 1.3, 0x14110e], ...[-0.2, 0, 0.2].map((x) => SCR(x - 0.9, 0.9 + x * 0.3, 1.5))]),
];
// Дрезина и рычаг рубильника (metro.js); середина — на верху площадки.
const YEL = 0xc9a23a, RAILC = compile([[0, -0.06, 0, 2.9, 0.12, 3.3, 0x5a4636], [0, -0.17, 0, 2.3, 0.12, 3.2, 0x2f3236], ...[-1, 1].flatMap((s) => [[s * 1.42, 0.45, 0, 0.05, 0.05, 2.2, YEL], [s * 1.42, 0.22, -1, 0.05, 0.44, 0.05, YEL], [s * 1.42, 0.22, 1, 0.05, 0.44, 0.05, YEL],
  [0, 0.42, s * 1.4, 0.24, 0.84, 0.2, 0x3a4a5a], [0, -0.1, s * 1.68, 2.2, 0.14, 0.06, YEL], ...[-1, 1].map((x) => [x * 0.72, -0.28, s * 1, 0.1, 0.3, 0.3, 0x1c1d20])]), [0, 0.18, 0, 0.7, 0.36, 0.9, 0x3a4a5a]]);
const LEVC = compile([[0, 0, 0, 0.03, 0.03, 0.22, 0x8d939e], [0, 0, -0.12, 0.07, 0.07, 0.07, GRAB]]);
// Прибор на крыше высотки и купол парашюта: пять полотнищ дугой и стропы к плечам.
const VIEWC = compile([[0, 0, 0, 0.34, 0.2, 0.4, 0x6b7a86], [-0.08, 0, -0.24, 0.1, 0.1, 0.1, 0x1c1d20], [0.08, 0, -0.24, 0.1, 0.1, 0.1, 0x1c1d20], [-0.2, 0, 0.1, 0.06, 0.06, 0.16, GRAB], [0.2, 0, 0.1, 0.06, 0.06, 0.16, GRAB]]);
const CANOPY = compile([[0, 0.5, 0, 1.3, 0.1, 1.7, 0xd9772e], [-1.25, 0.36, 0, 1.25, 0.1, 1.6, 0xe9e6dd], [1.25, 0.36, 0, 1.25, 0.1, 1.6, 0xe9e6dd], [-2.35, 0.08, 0, 1.0, 0.1, 1.4, 0xd9772e], [2.35, 0.08, 0, 1.0, 0.1, 1.4, 0xd9772e],
  ...[-1, 1].flatMap((s) => [0, 1, 2, 3, 4, 5].map((i) => [s * (0.3 + i * 0.36), -2.7 + i * 0.5, 0, 0.03, 0.52, 0.03, 0x2b2d31]))]);
const CAPC = compile([[0, 0, 0, 16, 5.4, 0.2, 0x000000]]);      // заслонка у ещё не построенного конца тоннеля
const NOBUSH = [];
const EVC = { man: manModel({ skin: 0xc99a78, hair: 0x3a2a1e, coat: 0xb0492f, trousers: 0x3f4550, scarf: 0xd9c98a }), wreck: WRECKC, bell: compile([[0, 0, 0, 0.3, 0.22, 0.14, 0xc0392b], [0, 0, 0.08, 0.2, 0.12, 0.02, 0xe9e6dd], [0, 0.13, 0, 0.08, 0.05, 0.08, 0x3a3d42]]) };
// чему учит каждый особый квартал, когда в него входят впервые
const PLACE_TIP = {
  park: ['Bushes everywhere: go from one to the next, crouched', 'Hardly a wall between you and a shot'],
  bazaar: ['Tins and glass between the rows crunch underfoot', 'Every second row has a gap — in another place each time'],
  parking: ['Dark decks: machines see you late, and you them', 'Ramps on the east side, a ladder on the west. Try the boots'],
  cargo: ['Ladders lead up to a road of planks over the containers', 'Down between the stacks something hears you round the corner'],
  tower: ['Stairs change sides: every floor has to be crossed', 'Where they are gone, look outside: balconies, a ledge — or the lift shaft'],
  line: ['What rides the belts is cover — and it moves', 'Stand on a belt, and it carries you too'],
};
// Ловушка: доска с гвоздями остриём вверх.
const TRAPC = compile([[0, 0.012, 0, 0.7, 0.024, 0.7, 0x7d5a33], [-0.2, 0.03, 0, 0.1, 0.012, 0.7, 0xa67c49], [0.2, 0.03, 0, 0.1, 0.012, 0.7, 0xa67c49],
  ...[-0.25, 0, 0.25].flatMap((x) => [-0.25, 0, 0.25].map((z) => [x + (z ? 0.04 : -0.04), 0.055, z, 0.014, 0.07, 0.014, 0xb8bec6]))]);
// Электрическая: стальная плита, катушка и два контакта; синий огонёк — заряд есть.
const SHOCKC = compile([[0, 0.012, 0, 0.6, 0.024, 0.6, 0x4a4f56], [0, 0.03, 0, 0.5, 0.012, 0.5, 0x6e737a], [0, 0.06, 0, 0.14, 0.05, 0.14, 0xc7773a, 'y'],
  [-0.22, 0.05, -0.22, 0.03, 0.04, 0.03, 0x9aa1a9], [0.22, 0.05, 0.22, 0.03, 0.04, 0.03, 0x9aa1a9], [0, 0.09, 0, 0.03, 0.012, 0.03, 0x7fd4ff]]);
// Подрывное (sapper.js). Заряд лежит плашмя: +y — от стены; пульт — в кулаке.
const BOMBC = {
  charge: compile([[0, 0.035, 0, 0.24, 0.07, 0.16, 0xb8a878], [0, 0.04, -0.045, 0.25, 0.074, 0.03, 0x2c2f33], [0, 0.04, 0.045, 0.25, 0.074, 0.03, 0x2c2f33], [0, 0.085, 0, 0.09, 0.03, 0.06, 0x3a4a3a], [0.03, 0.13, 0.02, 0.006, 0.09, 0.006, 0x9aa1a9]]),
  mine: compile([[0, 0.03, 0, 0.36, 0.06, 0.36, 0x4d5340, 'y'], [0, 0.07, 0, 0.2, 0.03, 0.2, 0x6b7257, 'y'], [0, 0.09, 0, 0.05, 0.02, 0.05, 0xb04a30]]),
  wire: compile([[0, 0.15, 0, 0.1, 0.16, 0.1, 0x9a4034, 'y'], [0, 0.24, 0, 0.07, 0.02, 0.07, 0x9aa1a9, 'y'], [0, 0.03, 0, 0.06, 0.08, 0.06, 0x7d5a33]]),
  emp: compile([[0, 0.012, 0, 0.6, 0.024, 0.6, 0x3a3f48], [0, 0.045, 0, 0.4, 0.05, 0.4, 0xc7773a, 'y'], [0, 0.05, 0, 0.26, 0.06, 0.26, 0x24282e, 'y'], [0, 0.09, 0, 0.08, 0.02, 0.08, 0x9ad8ff, 'y']]),
  decoy: compile([[0, 0.07, 0, 0.16, 0.14, 0.11, 0xc8b040], [0, 0.08, -0.058, 0.09, 0.07, 0.01, 0x24282e], [0.05, 0.19, 0, 0.008, 0.12, 0.008, 0x9aa1a9]]),
};
// Турели (turret.js): подножие и то, что поворачивается (ось — на высоте ствола, смотрит в −Z).
const TURRETC = {
  turret: { base: compile([[0, 0.72, 0, 0.09, 0.2, 0.09, 0x3a3f48, 'y'], [0, 0.6, 0, 0.16, 0.05, 0.16, 0x2c2f33, 'y'],
    ...[0, 1, 2].flatMap((i) => { const a = i * 2.094, s = Math.sin(a), c = Math.cos(a); return [[s * 0.1, 0.44, c * 0.1, 0.04, 0.3, 0.04, 0x4a4f56], [s * 0.19, 0.18, c * 0.19, 0.036, 0.34, 0.036, 0x4a4f56], [s * 0.24, 0.015, c * 0.24, 0.12, 0.03, 0.12, 0x2c2f33]]; })]),
  head: compile([[0, 0, 0.04, 0.17, 0.15, 0.3, 0x5a6148], [0, 0.085, 0.04, 0.12, 0.03, 0.22, 0x474d39], [0, 0.0, -0.13, 0.08, 0.08, 0.06, 0x2c2f33], [0, 0.01, -0.31, 0.03, 0.03, 0.34, 0x2b2f38, 'z'], [0, 0.01, -0.47, 0.044, 0.044, 0.05, 0x1c1d20, 'z'],
    [-0.14, -0.03, 0.05, 0.11, 0.15, 0.17, 0x6b4a2a], [-0.14, 0.05, 0.05, 0.115, 0.012, 0.175, 0x2c2f33], [0.07, 0.12, -0.06, 0.05, 0.05, 0.07, 0x24282e]]) },
  arc: { base: compile([[0, 0.02, 0, 0.5, 0.04, 0.5, 0x3a3f48], [0, 0.14, 0, 0.3, 0.2, 0.24, 0x2c2f33], [0, 0.16, 0.122, 0.16, 0.08, 0.006, 0xe0b840], [0, 0.55, 0, 0.07, 0.66, 0.07, 0x9aa1a9, 'y'],
    ...[0, 1, 2, 3, 4, 5].map((i) => [0, 0.42 + i * 0.075, 0, 0.17 - i * 0.008, 0.035, 0.17 - i * 0.008, 0xc7773a, 'y'])]),
  head: compile([[0, -0.1, 0, 0.12, 0.03, 0.12, 0x24282e, 'y'], [0, 0, 0, 0.17, 0.17, 0.17, 0x9aa1a9, 'o']]) },
};
const DETC = compile([[0, 0, 0, 0.045, 0.13, 0.035, 0x2c2f33], [0, 0.078, 0, 0.036, 0.03, 0.03, 0xc03a28], [0.016, 0.12, 0.008, 0.006, 0.08, 0.006, 0x9aa1a9]]);
const _up = new THREE.Vector3(0, 1, 0);
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const _m3 = new THREE.Matrix4(), _m4 = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1);
const DOWN = new THREE.Matrix4().makeRotationX(-Math.PI / 2), UP = new THREE.Matrix4().makeRotationX(Math.PI / 2);
const IDENT = new THREE.Matrix4().elements, _at = new THREE.Matrix4(), IDENT_AT = (x, y, z) => _at.makeTranslation(x, y, z).elements;
// Угол a относительно взгляда yaw, −π…π (влево — плюс).
const rel = (a, yaw) => { let d = (a - yaw) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI; return d; };
const pressed = (c, i) => !!c?.userData.source?.gamepad?.buttons?.[i]?.pressed;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Текст — строками не длиннее n знаков.
function wrapRows(text, n) { const out = ['']; for (const w of text.split(' ')) { if (out[out.length - 1].length + w.length + 1 > n) out.push(w); else out[out.length - 1] += (out[out.length - 1] ? ' ' : '') + w; } return out; }

const PICK_N = 31;      // делений на шкале отмычки

export class Game {
  constructor(app, { seed, save, sfx, hud, keys, look }) {
    this.app = app; initPlaces(seed, save);      // особые кварталы — до всего, что смотрит на город
    this.seed = seed; this.sfx = sfx; this.hud = hud; this.keys = keys; this.look = look;
    this.save = save;
    save.quick = loadQuick(save.quick); save.qpage = save.qpage ? 1 : 0;      // кольца быстрого доступа (quick.js)
    if (!Array.isArray(save.qhist) || save.qhist.length !== 2) save.qhist = [null, null];
    this.bHeld = 0;
    save.city = save.city || {};
    const scene = app.scene;
    scene.fog = new THREE.Fog(0xaab7bd, 70, 330);
    scene.background = new THREE.Color(0xaab7bd);
    this.sky = sky({ top: 0x6f8ea8, horizon: 0xaab7bd, bottom: 0x8a8f8c, last: true });
    scene.add(this.sky);
    // свет подвижного постоянный и считается по вершинам (batch.js) — источников света в сцене нет
    const light = { amb: 0.62, sun: 0.5, dir: [0.42, 0.8, 0.43] };
    this.mat = new CityMat(scene);
    // подвижное (двери, дверцы, ящики) — с тем же рисунком, что стены и мебель: слои текстур города
    this.lit = new BoxBatch(scene, 14000, { round: 1500, bevel: BEVEL_DYN, seg: BEVEL_SEG, smooth: 1.34, tex: { uniform: this.mat.uniforms.uTex, scale: 0.5 }, light });
    this.litFar = new BoxBatch(scene, 5000, { light });      // машины вдали — коробки без фасок (robodraw): вдевятеро меньше треугольников
    this.glow = new BoxBatch(scene, 700, { glow: true });
    // шкала отмычки (drawPick) — поверх всего: дверь часто в нише, и стена закрывала бы половину
    this.dial = new BoxBatch(scene, 80, { glow: true });
    { const m = this.dial.mesh; m.renderOrder = 940; m.material.depthTest = false; m.material.transparent = true; }
    this.fx = new Fx(scene, app.camera);
    this.city = new City(scene, seed, this.mat, save.city);
    // руки, оружие, двери, враги — первыми: они ближе всего и закрывают стены за собой
    for (const q of [this.lit.mesh, this.lit.cyl.mesh, this.lit.ball.mesh, this.litFar.mesh]) q.renderOrder = -6;
    this.city.onStop = (P) => { sfx.stop(P.snd); if (P.latch) { P.latch = false; if (Math.abs(P.t) < 1e-3) sfx.unbolt(); } };      // (ящики и двери машин не зовут: обыск — не шум)
    // машина ломится в дверь: стук слышно через этаж, от двери летят щепки; игроку говорится, что дверь рядом сдаёт
    this.city.onDoorHit = (P, D, broke) => {
      const b = this.body, far = Math.hypot(D.x - b.x, D.z - b.z, (D.y - b.y) * 2), vol = Math.max(0, 1 - far / 34), metal = P.snd === 'metal';
      if (vol > 0) { if (broke) sfx.smash(); else if (metal) sfx.clang(0.9 * vol); sfx.thud(0.5 + vol); }
      this.debris.chips(D.x, D.y + 1.1, D.z, broke ? 9 : 2, metal ? 0x6a7378 : 0xa67c49, broke ? 0.5 : 0.16, broke ? 3.2 : 2, this.light(D.x, D.y + 1, D.z));
      if (far > 16) return;
      if (broke) this.hud.toast(`The ${P.name === 'entrance' ? 'entrance door' : 'door'} is broken down — they are coming in`, 4);
      else if (this.time > (this.doorNagT || 0)) { this.doorNagT = this.time + 7; this.hud.toast('A machine is breaking down a door close by', 3.5); }
    };
    this.city.onAdd = (ch) => this.chunkIn(ch);
    this.city.onRemove = (key) => this.chunkOut(key);
    // магазины и учреждения пополняются (city.restock): день — по часам игры; охрана помещения снова жива
    this.city.today = () => this.needs ? this.needs.day : 1;
    this.city.onRestock = (key) => {
      const R = this.robots, tail = `:${key}`;
      if (!R) return;
      R.save.dead = R.save.dead.filter((id) => !id.endsWith(tail));
      for (const id of [...R.dead]) if (id.endsWith(tail)) R.dead.delete(id);
    };
    this.body = new Body(this.city.solids);
    save.ups = save.ups || {};
    save.perks = save.perks || {};
    this.mods = perkMods(save.perks);
    // надетое: голова, тело, спина; сшитый рюкзак старого сохранения — надет (и больше не «улучшение»)
    save.worn = this.worn = loadWorn(save.worn, save.ups); delete save.ups.pack;
    this.nv = !!save.nv && !!this.worn.head && !!WEAR[this.worn.head.id].nv;
    this.bag = new Bag(BAG_CELLS + packCells(this.worn.back)).load(save.bag);
    this.bag.onChange = () => { this.dirty = true; this.ui.dirty = true; };
    this.ui = new Menu(scene, this);
    this.tried = new Set(save.tried || []);         // запертые двери, которые игрок дёргал
    this.hands = [new Hand(), new Hand()];
    // push — на сколько кисть (и то, что в ней) отодвинута от настоящей руки, чтобы не входить в стену
    this.hv = [0, 1].map(() => ({ sq: false, hold: null, pos: new THREE.Vector3(), pl: new THREE.Vector3(), near: null, trig: false, label: '', push: new THREE.Vector3(), vis: new THREE.Matrix4() }));
    this.btn = {};
    this.lead = 0;
    this.vx = 0; this.vz = 0; this.eye = 1.62; this.stepT = 0;
    this.jumpQ = false; this.turned = false; this.target = null; this.lamp = !!save.lamp;
    this.dirty = false; this.saveT = 0; this.ready = false; this.time = 0;
    this.lean = false; this.carryX = 0; this.carryZ = 0;
    // здоровье, оружие, машины
    this.hp = save.hp > 0 ? Math.min(MAX_HP, save.hp) : MAX_HP;
    this.deadT = 0; this.speed = 0; this.slowT = 0; this.running = false; this.runVR = false; this.weakT = 0;
    this.mouse = { down: false, held: false, reload: false, ads: false };
    this.player = { x: 0, y: 0, z: 0, eye: 1.62, speed: 0, lamp: false, dead: false };
    this.status = { eye: 0, level: 0, dir: 0, who: null, hidden: false, alarm: 0 };
    save.robots = save.robots || {};
    const solids = this.city.solids;
    this.robots = new Robots({
      solids, nav: new Nav(solids), base: solids.base, player: this.player,
      lightAt: (x, y, z) => this.city.seenLight(x, y, z), bushes: () => (this.body.y < UNDER ? NOBUSH : this.city.bushes),
      night: () => this.city.day < 0.5, barrier: (r) => this.home.barrier(r),
      doors: (x, y, z, rad) => this.home.doorsFor(this.city.doorsNear(x, y, z, rad)),
      hurt: (dmg, x, y, z, kind) => this.hurt(dmg, x, y, z, kind),
      drop: (id, n, x, y, z) => this.city.drop(id, n, x, y, z),
      event: (kind, r, data) => this.event(kind, r, data),
      shielded: () => this.node.shielded(),
      cut: (zone) => !!this.sites && this.sites.sab.cut(zone),
      hush: (r) => this.weather.hush(r), sightK: () => this.weather.sight(),
    }, seed, save.robots);
    this.weather = new Weather(seed); this.rain = new Rain(scene, seed); this.boomN = -1; this.wxKind = null;
    this.gleaners = new Gleaners(this);
    save.track = save.track || ''; this.qTitle = ''; this.qLine = ''; this.qState = {};
    this.metro = new Metro(this); this.city.metroOn = this.metro.s.on; this.hunt = new Hunt(this); this.lookout = new Lookout(this);
    this.critters = new Critters(this); this.lad = null; this.tinN = 0; this.tinT = 0; this.placeIn = '';
    this.arms = new Arms(this, save.arms);
    this.carry = new Carry(this);
    this.det = false;      // пульт в руке
    save.traps = save.traps || [];
    this.sapper = new Sapper({
      robots: this.robots, solids, base: solids.base, player: this.player,
      hurt: (dmg, x, y, z, kind) => this.hurt(dmg, x, y, z, kind),
      event: (kind, t, data) => this.bombEvent(kind, t, data),
      breach: (x, y, z, r, B) => this.breach(x, y, z, r, B),
    }, save.traps);
    save.turrets = save.turrets || [];
    this.turrets = new Turrets({ robots: this.robots, solids, player: this.player, event: (kind, t, data) => this.turretEvent(kind, t, data) }, save.turrets);
    // пульт — на свободное место кольца; у старых сохранений — один раз
    if (!save.qdet) { save.qdet = 1; if (!save.quick.includes('det') && !save.quick[15]) save.quick[15] = 'det'; }
    this.debris = new Debris(this);
    this.wheel = new Wheel(scene, this);
    this.leaks = [];      // пробоины, из которых ещё подтекает масло (oil)
    this.goal = cacheHouse(seed);
    this.light = (x, y, z) => this.city.lampK(_p2.set(x, y, z), Math.max(0.16, this.city.lightAt(x, y, z)));
    const st = this.city.q.start, p = save.pos;
    this.body.place(p ? p.x : st.x, p ? p.y : groundBase(st.x, st.z), p ? p.z : st.z);
    this.look.yaw = p ? p.yaw : st.yaw;
    // время, шкалы, убежище
    save.wear = save.wear || {};
    this.needs = new Needs(save.needs);
    this.weak = this.needs.weak();      // слабость от пустых шкал (needs.js): бег, разброс, сила
    this.home = new Home(this);
    this.people = new People(this);
    this.sites = new Sites(this);      // узлы связи и склады машин
    this.node = new NodeRun(this);
    this.events = new Events(this);
    this.city.onParts = () => this.home.glassStep();
    this.quest = null; this.questId = save.quest || '';
    this.warn = { food: false, water: false, energy: false }; this.wasNight = null; this.pry = null;
    this.pick = null; this.pickMem = null; this.pryL = null; this.zone = -1; this.places = specials(seed);
    this.wrist = new Wrist(scene, hud, this);
    this.qTarget = null; this.cachePos = null; this.beam = null; this.here = ''; this.hereKey = ''; this.hereN = 0;
    this.dayStep();
  }

  async init() {
    this.mat.load(4, this.app.renderer);
    await this.city.init(this.body.x, this.body.y, this.body.z);
    // вещь, что была в руке или в полёте, когда игру закрыли, лежит у ног
    for (const it of this.save.inHand || []) if (ITEMS[it.id] || isNote(it.id)) this.city.drop(it.id, it.n, this.body.x, this.body.y, this.body.z, false, it.g || null);
    this.save.inHand = [];
    this.ready = true;
    this.hud.bag(this.bag.used(), this.bag.size);
    // где тайник: дом, подъезд, квартира и этаж — для карты, столба света и строки задания
    {
      const c = this.goal, hb = this.city.town.quarter(c.qx, c.qz).buildings[c.n], plan = hb ? this.city.town.plan(hb.id) : null, u = plan && plan.cache ? plan.byKey.get(plan.cache) : null;
      if (u) {
        const h = u.rooms.find((r) => r.t === 'hall') || u.rooms[0], cu = (h.i.u0 + h.i.u1) / 2, cv = (h.i.v0 + h.i.v1) / 2, sec = plan.secs.find((x) => x.units.includes(u)) || plan.secs[0];
        this.cachePos = { id: hb.id, x: toWorldX(hb, cu, cv), y: floorY(u.f), z: toWorldZ(hb, cu, cv), num: u.num, f: u.f, ex: toWorldX(hb, sec.uc, hb.D + 1.2), ez: toWorldZ(hb, sec.uc, hb.D + 1.2), many: plan.secs.length > 1 };
      } else if (hb) this.cachePos = { id: hb.id, x: toWorldX(hb, hb.L / 2, hb.D / 2), y: floorY(0), z: toWorldZ(hb, hb.L / 2, hb.D / 2), num: 0, f: 0 };
    }
    this.slow();
    if (!this.save.told) {
      // первый запуск: что делать и чем — страница GUIDE открыта перед игроком
      this.save.told = 1;
      this.ui.tab = 'guide'; this.ui.page = 0;
      // в стартовом дворе нет гаража с подарком (молоток тогда в багажнике) — бита сразу при игроке
      if (!this.city.q.garages.some((x) => x.gift)) this.arms.give('bat', null, 0);
      this.firstMenu = true;
    }
  }

  // ------------------------------------------------------------------ машины, шум, урон

  // Двор или помещение построено — там появляются его машины; убрано — уходят вместе с ним.
  chunkIn(ch) {
    if (ch.key.startsWith('site:')) { const a = ch.key.slice(5).split('_').map(Number); this.robots.quarterIn(this.city.town.quarter(a[0], a[1])); this.dropGuards(); this.people.guards(); this.sites.guards(); }
    else if (ch.key.startsWith('metro:')) this.metroIn(ch.key);
    else if (ch.unit) { const plan = this.city.plans.get(ch.key.split('/')[0]), u = plan ? plan.byKey.get(ch.key) : null; if (u) this.robots.unitIn(plan, u); }
  }

  chunkOut(key) {
    if (key.startsWith('site:')) this.robots.groupOut(`q${key.slice(5)}`);
    else if (key.includes('/') || key.startsWith('metro:')) this.robots.groupOut(key);
  }
  // Кусок метро построен: его слухачи.
  metroIn(key) {
    const R = this.robots;
    for (const sp of metroSpawns(this.seed, key)) {
      if (R.dead.has(sp.id) || R.list.some((r) => r.id === sp.id)) continue;
      const r = R.make(sp.kind, sp.id, sp.x, sp.y, sp.z, sp.yaw); r.wander = sp.wander; r.group = key; R.list.push(r);
    }
  }
  // Дым: им уходит от боя Zero.
  smoke(x, y, z) { _p.set(x, y, z); this.fx.burst(_p, 0xb8b8c4, 34, 3.4, 1.6); this.fx.burst(_p, 0x6a6a74, 26, 2.2, 2.2); }

  // Шум, который слышат машины: r — на сколько метров.
  noise(x, y, z, r, kind) { this.robots.noise(x, y, z, r, kind); if (y > UNDER) this.critters.heard(x, y, z, r); }

  hurt(dmg, x, y, z, kind = '') {
    if (this.deadT > 0) return;
    // жилет берёт долю: от выстрелов, ударов, взрывов — не от падения; взятое его изнашивает
    const v = this.worn.body, a = kind === 'fall' ? 0 : vestAbsorb(v);
    if (a > 0) {
      const took = dmg * a, was = vestAbsorb(v);
      v.wear += took; dmg -= took;
      if (was && !vestAbsorb(v)) { this.hud.toast(`${ITEMS[v.id].name} is worn through — repair it (CRAFT → REPAIR)`, 5); this.sfx.crack(); }
      this.ui.dirty = true;
    }
    this.hp -= dmg;
    if (kind === 'blast') { this.dazeT = 1.2 + dmg * 0.06; this.fx.flash(0xffffff, 0.85); }      // взрыв у двери оглушает: ноги ватные
    this.arms.heal = null;                 // перевязку прервали
    this.fx.flash(0xff1a1a, 0.45);
    this.sfx.hurt();
    const yaw = this.yaw(), b = this.body;
    this.hud.hurt(rel(Math.atan2(-(x - b.x), -(z - b.z)), yaw));
    for (const c of this.app.controllers) this.app.pulse(c, 0.8, 90);
    this.dirty = true;
    if (this.hp <= 0) this.die();
  }

  // Рычаги метро и прибор на крыше высотки: берутся одинаково.
  leverAt(o, d, tip) { return this.metro.pick(o, d, tip) || this.lookout.pick(o, d, tip); }
  leverLabel(L) { return L.k === 'viewer' ? this.lookout.label() : this.metro.label(L); }
  useLever(L) { if (L.k === 'viewer') this.lookout.use(); else this.metro.use(L); }

  // Высотка: силуэт за пределом дымки — чуть темнее неба, без тумана, — огонь на мачте, прибор и купол парашюта.
  drawSpire(lit, glow) {
    const O = this.lookout, a = O.at, b = this.body;
    if (O.chute) {
      const y = b.y + 4.4, k = this.light(b.x, y, b.z);
      _m.makeRotationY(O.yaw); _m.setPosition(b.x, y, b.z); lit.boxes(_m.elements, CANOPY, k);
    }
    if (!a) return;
    if (!this.spire) {
      const mat = this.spireM = new THREE.MeshBasicMaterial({ fog: false }), w = SPIRE.x1 - SPIRE.x0 - 1, h = TY(SPIRE.n) - 1, G = this.spire = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), mat), mast = new THREE.Mesh(new THREE.BoxGeometry(1.4, TOP - h, 1.4), mat), eye = this.spireEye = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshBasicMaterial({ color: 0xff3a2a, fog: false }));
      body.position.y = h / 2; mast.position.y = (h + TOP) / 2; eye.position.y = TOP + 0.6; G.add(body, mast, eye); G.position.set(a.x, 0, a.z + 10); this.app.scene.add(G);
    }
    const d = Math.hypot(b.x - a.x, b.z - a.z), fog = this.app.scene.fog, clear = Math.min(1, fog.far / 200), on = !this.city.deep && clear > 0.3;
    this.spire.visible = on;
    this.spire.children[0].visible = this.spire.children[1].visible = d > 140;
    this.spireM.color.copy(fog.color).multiplyScalar(1 - 0.3 * clear);
    this.spireEye.visible = this.time % 2 < 1.1; this.spireEye.scale.setScalar(Math.max(1, d / 110));
    if (d < 60 && b.y > TY(SPIRE.n) - 6) {
      const L = O.L; _m.makeRotationY(0); _m.setPosition(L.x, L.y, L.z); lit.boxes(_m.elements, VIEWC, this.light(L.x, L.y, L.z));
    }
  }

  // Дрезина и рычаги: видны только под землёй. Ручка рычага ярче света вокруг.
  drawMetro(lit, glow) {
    const M = this.metro;
    if (!this.city.metro.size || this.body.y > 0) return;
    if (this.city.ends) for (const [i, z] of this.city.ends.entries()) lit.boxes(_m.makeTranslation(M.P.x, -4.7, z + (i ? 0.2 : -0.2)).elements, CAPC, 1);
    if (Math.abs(M.z - this.body.z) < 70) {
      const x = M.P.x + CAR.x, k = this.light(x, CAR.top + 0.4, M.z);
      lit.boxes(_m.makeTranslation(x, CAR.top, M.z).elements, RAILC, k);
      for (const s of [-1, 1]) glow.put(_m.elements, 0, 0.7, s * 1.52, 0.16, 0.08, 0.03, 1, 0.9, 0.6, M.v && Math.sign(M.v) === s ? 2 : 0.35);
    }
    for (const L of M.levers()) {
      const up = L.k === 'breaker' ? (M.on(L.S.i) ? 0.9 : -0.9) : M.v ? -0.7 * L.d * Math.sign(M.v) : 0;
      if (L.k === 'breaker') _m.makeRotationY(-L.S.sw.s * Math.PI / 2).multiply(_m3.makeRotationX(up)); else _m.makeRotationX(Math.PI / 2 + up);
      _m.setPosition(L.x, L.y, L.z); lit.boxes(_m.elements, LEVC, Math.max(0.5, this.light(L.x, L.y, L.z)));
    }
  }

  // Погиб: сумка остаётся на месте гибели (её видно на карте), игрок приходит в себя в убежище, у кровати, а
  // пока её нет — у стартовой машины.
  // Оружие на своих местах и ключи остаются при нём.
  die() {
    const b = this.body, bag = this.bag, s = this.city.solids;
    this.lookout.close(); this.hp = 0; this.det = false; this.deadT = 3.2; this.player.dead = true;
    this.sfx.dead();
    this.fx.flash(0x200000, 1);
    let k = 0;
    for (let i = 0; i < bag.size; i++) {      // (прежняя сумка, если была, остаётся лежать и отмеченной вместе с новой — метка показывает последнюю)
      const c = bag.takeAt(i);
      if (!c) continue;
      const a = k * 2.4, r = 0.25 + 0.05 * k, x = b.x + Math.cos(a) * r, z = b.z + Math.sin(a) * r;
      this.city.drop(c.id, c.n, x, s.ground(x, b.y + 0.3, z, 0.1), z, true, c.g);      // оружие из сумки — со своим состоянием
      k++;
    }
    if (k) this.save.crate = { x: +b.x.toFixed(1), y: +b.y.toFixed(1), z: +b.z.toFixed(1) };
    this.arms.select(this.arms.sel === 5 ? -1 : this.arms.sel);
    this.carry.dropAll();
    for (const h of this.hv) h.hold = null;
    this.ui.show(false);
    this.hud.toast(k ? 'You went down. Your bag lies where you fell — it is marked on the map.' : 'You went down.', 7);
    this.dirty = true;
  }

  respawn() {
    const st = this.city.q.start, b = this.body, hm = this.home;
    // просыпается там, где спал последним (из нескольких убежищ)
    const last = hm.list.find((h) => h.key === this.save.wakeKey);
    if (last && last !== hm.s) hm.use(last);
    const home = hm.s && hm.has('bed') ? hm.wake() : null;
    b.hang.on = false;
    if (home) {
      // в убежище, у кровати; дом вокруг может быть ещё не построен — ждём его
      b.place(home.x, home.y, home.z);
      this.ready = false;
      this.city.settle(home.x, home.y, home.z).then(() => { b.place(home.x, home.y, home.z); this.ready = true; });
      this.needs.energy = Math.max(this.needs.energy, 40);
      this.hud.toast('You come round at home.', 5);
    } else b.place(st.x, groundBase(st.x, st.z), st.z);
    this.look.yaw = st.yaw; this.look.pitch = 0;
    if (this.app.state.mode === 'vr') { this.app.placeHead(b.x, b.z, st.yaw); this.app.rig.position.y = b.y; }
    this.hp = MAX_HP; this.player.dead = false; this.vx = this.vz = 0;
    // после смерти еда и вода — не меньше половины (что было выше — остаётся)
    this.needs.food = Math.max(this.needs.food, 50); this.needs.water = Math.max(this.needs.water, 50);
    this.robots.calm();
    this.fx.flash(0x000000, 1);
    this.city.t = 0;
    this.dirty = true;
  }

  // Что случилось у машин: звук (тише с расстоянием), искры, подсказки.
  event(kind, r, data) {
    const b = this.body, sfx = this.sfx, vol = r ? Math.max(0, 1 - Math.hypot(r.x - b.x, r.z - b.z) / 60) : 1;
    if (r) _f.set(r.x, r.y + r.d.h * r.d.scale * 0.6, r.z);
    switch (kind) {
      case 'alert': sfx.spotted(Math.max(0.3, vol)); break;
      case 'suspect': sfx.wary(vol); break;
      case 'call': sfx.calling(Math.max(0.4, vol)); if (!this.save.toldCall) { this.save.toldCall = 1; this.hud.toast('The patrol leader — the one with the antenna — is calling backup. Bring it down first.', 6); } break;
      // заряд на двери: слышно через дверь и этаж; у двери игроку говорят отойти
      case 'charge': case 'beep': {
        const far = Math.hypot(data.x - b.x, data.z - b.z, (data.y - b.y - 1) * 2), v = Math.max(0, 1 - far / 30);
        if (v > 0) sfx.beep(0.35 + v * 0.65);
        if (kind === 'charge') { sfx.clank(); if (far < 9) this.hud.toast('A charge on the door — get away from it', 2.6); }
        _p.set(data.x, data.y, data.z); this.fx.burst(_p, 0xff3020, 3, 0.6, 0.25);
        break;
      }
      case 'blast': {
        const far = Math.hypot(data.x - b.x, data.z - b.z, (data.y - b.y - 1) * 2), v = Math.max(0, 1 - far / 70);
        _p.set(data.x, data.y, data.z);
        this.fx.burst(_p, 0xff7a20, 34, 6, 0.9); this.fx.burst(_p, 0xffe090, 20, 3.5, 0.6); this.fx.burst(_p, 0x3a3a3a, 14, 1.8, 1.4);
        if (v > 0) sfx.boom(0.25 + v * 0.75);
        if (far < 12) { this.fx.flash(0xff9a40, 0.3 * (1 - far / 12)); for (const c of this.app.controllers) this.app.pulse(c, 0.6, 120); }
        this.debris.chips(data.x, data.y, data.z, 10, 0x55595c, 0.4, 4.5, this.light(data.x, data.y, data.z));
        break;
      }
      // тяжёлая машина бросила гранату: пищит там, где игрок стоял; первый раз — подсказка
      case 'lob': sfx.clank(); sfx.charge(Math.max(0.4, vol)); if (!this.save.toldLob) { this.save.toldLob = 1; this.hud.toast('A grenade at your feet — it beeps faster before it goes. Get behind a wall. Shoot the launcher off its back.', 6); } break;
      // груз тягача взорвался вместе с ним
      case 'glean': this.gleaners.event(data, r); break;
      case 'cargo': this.sapper.blast(r.x, r.y + 1, r.z, cargoBlast(r.d.hauler)); break;
      case 'exposed': sfx.done(); this.hud.toast(`${r.d.name}: every node is down — the armour is open, finish it`, 5); break;
      case 'backup': sfx.siren(); this.hud.toast('Backup is coming to this street', 4); break;
      case 'cut': sfx.dry(); this.hud.toast('It calls — and nobody answers. The comm node of this district is down.', 5); break;
      case 'camcall': sfx.siren(); this.hud.toast('A camera saw you — guards are running here. While it sees you, it leads them: break it or get out of its view.', 6); break;
      case 'aim': sfx.charge(vol); break;
      case 'shot': sfx.laser(vol); break;
      case 'spark': _f.set(data.x, data.y, data.z); this.fx.burst(_f, 0xff7050, 5, 2, 0.4); break;
      case 'mod': sfx.clank(); this.fx.burst(_f, 0x66ccff, 14, 4, 0.6); modOff(this.debris, r, data.mod, this.light(r.x, r.y + 0.5, r.z)); break;
      case 'hit': {
        if (data.stealth) this.hud.toast('Caught unaware — the blow went deep', 1.6);
        // где пришлось: точка попадания (пуля, стрела, клинок) или середина корпуса со стороны игрока
        const S = r.d.scale;
        if (data.px !== undefined) _p.set(data.px, data.py, data.pz);
        else { _p.copy(_f); _p.x -= data.x * S * 0.25; _p.z -= data.z * S * 0.25; }
        // брызги — к стрелку; от клинка — по ходу удара
        const sx = data.melee && data.sx !== undefined ? data.sx : -data.x, sz = data.melee && data.sz !== undefined ? data.sz : -data.z;
        const pass = data.pass ?? 1, m = data.mod, kind = m && m.def.kind;
        _o.copy(_p); _o.y += r.d.h * S * 0.3 + 0.2; _o.x += (Math.random() - 0.5) * 0.3; _o.z += (Math.random() - 0.5) * 0.3;
        if (data.shut) {
          // щит директора (узлы целы) или ядро под щитом: голубая рябь, звон, «SHIELD»
          this.fx.burst(_p, 0x9ad8ff, 12, 2.6, 0.45); sfx.ping(0.8 * Math.max(0.4, vol));
          this.fx.popup('SHIELD', _o, '#9ad8ff', 0.8);
        } else if (pass <= 0.05) {
          // броня не пробита: белые искры отлетают, рикошет, «ARMOR» серым; масла нет — дыры нет
          this.fx.spray(_p, sx, 0.6, sz, 0xffffff, 10, 5.5, 0.45, 0.8); this.fx.burst(_p, 0xffe0a0, 5, 2, 0.35);
          sfx.ping(Math.max(0.35, vol));
          this.fx.popup(data.dmg >= 0.5 ? `ARMOR ${Math.round(data.dmg)}` : 'ARMOR', _o, '#9aa3ad', 0.85);
          if (!this.save.toldArmor) { this.save.toldArmor = 1; this.hud.toast(`${r.d.name}: class ${r.d.armor} armour — this does not go through. Rounds with better penetration (GEAR shows the class), or another weak spot.`, 7); }
        } else {
          // пробил: искры, масло из пробоины — тем сильнее, чем больше дошло
          const k = Math.min(1.5, (data.melee ? data.k ?? 1 : 0.6 + data.dmg / 25) * (0.55 + 0.45 * pass));
          this.fx.burst(_p, 0xffc050, Math.min(16, 4 + Math.round(data.dmg / 3)), 3.2, 0.45);
          this.oil(r, _p, sx, sz, k);
          // по модулю — своё: батарея трещит голубым, оптика сыплет стеклом, ствол — оранжевыми искрами
          if (kind === 'cell') { this.fx.burst(_p, 0x66ccff, 12, 4.5, 0.55); this.fx.burst(_p, 0xffffff, 5, 6, 0.3); sfx.zap(Math.max(0.4, vol)); }
          else if (kind === 'optics') { this.fx.spray(_p, sx, 0.3, sz, 0xdff4ff, 10, 3.2, 0.45, 0.7); sfx.clink(); }
          else if (kind) this.fx.burst(_p, 0xff9030, 8, 3.5, 0.45);
        }
        if (!data.shut) {
          // число: белое — корпус, голубое — модуль (и сколько в нём осталось), золотое — исподтишка, серое — броня пропустила мало
          if (m && pass > 0.05) {
            // модуль: «CELL 40%» (сколько в нём осталось) или «CELL DOWN»; под ним — урон корпусу
            this.fx.popup(data.broke ? MOD_DOWN[kind] || 'DOWN' : `${MOD_NAME[kind] || 'PART'} ${Math.round(data.modF * 100)}%`, _o, '#7fd4ff', data.broke ? 1.25 : 1);
            if (data.dmg >= 0.5) { _o.y -= 0.32 * r.d.scale; this.fx.popup(String(Math.round(data.dmg)), _o, data.stealth ? '#ffd24a' : '#ffffff', 0.75); }
          } else if (pass > 0.05) this.fx.popup(String(Math.max(1, Math.round(data.dmg))), _o, data.stealth ? '#ffd24a' : pass < 0.5 ? '#c9ced4' : '#ffffff', data.stealth ? 1.35 : 1);
        }
        // «Замыкание» сработало: голубая вспышка, треск, машина стоит секунду
        if (data.zap) { this.fx.burst(_p, 0x8fd8ff, 16, 5, 0.5); sfx.zap(Math.max(0.5, vol)); _o.y += 0.3 * r.d.scale; this.fx.popup('SHORTED', _o, '#8fd8ff', 0.9); }
        if (!data.melee) sfx.clang(0.55 * Math.max(0.3, vol));
        break;
      }
      case 'shed': sfx.clank(); shed(this.debris, r, data.from, data.to, this.light(r.x, r.y + 0.5, r.z)); this.fx.burst(_f, 0xffa040, 8, 3, 0.5); break;
      case 'kill': if (r.d.boss) { const B = this.save.bosses = this.save.bosses || {}; B[r.kind] = 1; this.dirty = true; this.hud.toast(`${r.d.name} is down. Its yard is open: what it guarded is yours.`, 7); }
        if (r.d.gleaner) this.gleaners.event('kill', r); this.hunt.killed(r);
        this.people.killed(r); this.sites.sab.killed(r); this.node.killed(r); if (r.indoor && r.group) this.city.touch(r.group); sfx.wreck(Math.max(0.3, vol)); this.fx.burst(_f, 0xffa040, 18, 4, 0.7); if (data.by === 'shot') this.perk('shooter'); if (data.by === 'melee') this.perk('brawler'); if (data.clean && data.by) this.perk('shadow'); break;
      case 'wreck': wreck(this.debris, r, this.light(r.x, r.y + 0.5, r.z)); this.fx.burst(_f, 0xffd070, 26, 5.5, 0.8); this.fx.burst(_f, 0x555a60, 10, 2, 1.1); sfx.clank(); break;
      default:
    }
  }

  yaw() { return this.app.state.mode === 'vr' ? this.app.headYaw() : this.look.yaw; }

  // ------------------------------------------------------------------ сброшенный груз, ловушки, огонь

  // Груз (drops.js): падает, когда у игрока есть чем драться или строить; следующий — наутро после взятого.
  dropStep() {
    const s = this.save, b = this.body, d = s.drop, nd = this.needs;
    if (this.deadT > 0) return;
    if (d && !d.done) {
      if (Math.hypot(d.x - b.x, d.z - b.z) < DROP.reach && Math.abs(d.y - b.y) < 3) {
        d.done = true; d.day = nd.day; this.dirty = true;
        this.sfx.done(); this.hud.toast('The load is yours — take what you can carry. Another drone will come down tomorrow.', 6);
      }
      return;
    }
    if (d ? nd.day <= d.day || nd.hour < 6 : !(this.bag.count('hammer') || this.arms.slots.some(Boolean))) return;
    const site = dropSite(this.seed, d ? d.n + 1 : 1, { qx: quarterOf(b.x), qz: quarterOf(b.z) });
    if (!site) return;
    const loot = dropLoot(site.n);
    loot.forEach(([id, k], i) => { const p = dropSpot(site, i, loot.length); this.city.drop(id, k, p.x, groundBase(p.x, p.z), p.z); });
    s.drop = { ...site, done: false, day: nd.day };
    this.dropGuards();
    const dx = site.x - b.x, dz = site.z - b.z;
    this.sfx.crash();
    this.hud.toast(`A cargo drone came down ${Math.round(Math.hypot(dx, dz) / 10) * 10} m to the ${COMPASS[Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) & 7]}. Its load — boards, nails, supplies — is guarded. Marked on the map.`, 9);
    this.dirty = true;
  }

  // Охрана груза встаёт, когда построен её двор; убитые не возвращаются.
  dropGuards() {
    const d = this.save.drop, R = this.robots;
    if (!d) return;
    const e = this.city.sites.get(`${d.qx}_${d.qz}`);
    if (!e || e.st !== 'ready') return;
    const kinds = dropGuards(d.n);
    kinds.forEach((kind, i) => {
      const id = `drop${d.n}.${i}`;
      if (R.dead.has(id) || R.list.some((r) => r.id === id)) return;
      const p = guardSpot(d, i, kinds.length), r = R.make(kind, id, p.x, groundBase(p.x, p.z), p.z, p.yaw);
      r.wander = 4; r.group = `q${d.qx}_${d.qz}`;
      R.list.push(r);
    });
  }

  // Ловушки: машина, что наступила (электрическая — и прошла рядом), ранена и стоит; после нескольких машин
  // ловушка разваливается (электрическая — разряжается).
  trapStep() {
    // (подрывное — sapper.js)
    const traps = this.save.traps;
    if (!traps || !traps.length) return;
    for (let i = traps.length - 1; i >= 0; i--) {
      const t = traps[i], shock = t.k === 'shock', T = shock ? SH.shock : SH.trap;
      if (isBomb(t.k)) continue;
      if (shock && (t.cdT || 0) > this.time) continue;
      for (const r of this.robots.list) {
        if (r.dead || r.d.fly || r.d.fixed || (r.trapT || 0) > this.time || Math.abs(r.y - t.y) > (shock ? 1.2 : 0.7) || Math.hypot(r.x - t.x, r.z - t.z) > T.r + r.d.r * r.d.scale * 0.5) continue;
        r.trapT = this.time + T.stun + 1;
        _p2.set(t.x, t.y + 0.1, t.z);
        if (shock) {
          // разряд: броня не спасает, машину замыкает (как «Замыкающее» свойство), видна дуга от плиты к машине
          t.cdT = this.time + T.cd;
          this.robots.damage(r, T.dmg, { pen: T.pen, x: t.x, z: t.z });
          if (!r.dead) r.stun = Math.max(r.stun, T.stun);
          _f.set(r.x, r.y + r.d.h * r.d.scale * 0.5, r.z);
          this.fx.tracer(_p2, _f); this.fx.burst(_f, 0x6fc8ff, 16, 3, 0.6); this.fx.burst(_p2, 0xbfe8ff, 8, 2, 0.4);
          this.sfx.zap(1); _f.y += 0.4; this.fx.popup('SHORTED', _f, '#7fd4ff', 1);
        } else { this.robots.damage(r, T.dmg, { pen: 0, x: t.x, z: t.z }); if (!r.dead) r.stun = Math.max(r.stun, T.stun); this.fx.burst(_p2, 0xffc050, 10, 3, 0.5); this.sfx.clank(); this.sfx.crack(); }
        this.noise(t.x, t.y, t.z, NOISE.hit, 'hit');
        if (--t.n <= 0) { traps.splice(i, 1); this.debris.chips(t.x, t.y + 0.05, t.z, 8, shock ? 0x6e737a : 0xa67c49, 0.2, 2.4, this.light(t.x, t.y, t.z)); this.hud.toast(shock ? 'A shock trap ran flat' : 'A spike trap fell apart', 3); }
        this.dirty = true; this.ui.dirty = true;
        break;
      }
    }
  }

  // Пульт в руке: курок — подорвать все заряды.
  setOff() {
    const n = this.sapper.detonate();
    this.det = false; this.sfx.click();
    this.app.pulse(this.app.hand('right'), 1, 60);
    if (!n) { this.sfx.full(); this.hud.toast('No charge answers: too far, or none set', 3); }
  }

  bombEvent(kind, t, data) {
    this.dirty = true; this.ui.dirty = true;
    const b = this.body, x = data && data.x !== undefined ? data.x : t.x, y = data && data.y !== undefined ? data.y : t.y, z = data && data.z !== undefined ? data.z : t.z;
    const far = Math.hypot(x - b.x, z - b.z);
    if (kind === 'boom') { this.event('blast', null, { x, y, z }); this.turrets.blast(x, y, z, data.r || 3, 120); if (data.dmg) this.sites.blast(x, y, z, data.r, data.dmg); }
    else if (kind === 'emp') {
      this.turrets.emp(x, y, z, 4, 5);
      _p2.set(x, y + 0.2, z);
      this.fx.burst(_p2, 0x9ad8ff, 40, 7, 0.6); this.fx.burst(_p2, 0xffffff, 12, 4, 0.3); this.sfx.zap(Math.max(0.2, 1 - far / 40));
      for (const r of data.hit) { _f.set(r.x, r.y + r.d.h * r.d.scale * 0.6, r.z); this.fx.tracer(_p2, _f); this.fx.burst(_f, 0x6fc8ff, 10, 3, 0.5); _f.y += 0.5; this.fx.popup('SHORTED', _f, '#7fd4ff', 1); }
    } else if (kind === 'ping') { this.sfx.beep(Math.max(0, 1 - far / 30)); t.lit = this.time + 0.15; }
  }

  // Граната гранатомёта долетела: q — из weapons.fly. Не прошла и q.arm метров — не взвелась и падает на землю.
  grenade(q, x, y, z, hit) {
    if (q.far < q.arm) {
      if (hit) this.robots.damage(hit.r, 12, { pen: 0, mod: hit.mod, x: q.sx, z: q.sz });
      this.sfx.clank(); this.city.drop(q.id, 1, x, this.city.solids.ground(x, y + 0.1, z, 0.1), z);
      this.hud.toast('Too close: the grenade did not arm', 3);
      return;
    }
    this.sapper.grenade(q.id, x, y, z, hit, q.k, { x: q.sx, z: q.sz });
    if (hit) this.arms.confirm(1);
  }

  turretEvent(kind, t, data) {
    const b = this.body, T = TURRETS[t.k], far = Math.hypot(t.x - b.x, t.z - b.z), vol = Math.max(0, 1 - far / 60), name = BUILD[t.k].name;
    this.dirty = true;
    if (kind === 'fire') {
      const q = this.turrets.live(t), c = Math.cos(q.pitch);
      _p2.set(t.x - Math.sin(q.yaw) * c * 0.5, t.y + T.eye + Math.sin(q.pitch) * 0.5, t.z - Math.cos(q.yaw) * c * 0.5); _f.set(data.x, data.y, data.z);
      this.fx.tracer(_p2, _f); this.fx.burst(_p2, 0xffd070, 2, 1.5, 0.1);
      if (!data.hit) this.fx.burst(_f, 0x9a9a94, 3, 2, 0.4);
      if (vol > 0.1) this.sfx.shot(1.25);
    } else if (kind === 'arc') {
      _p2.set(t.x, t.y + T.eye, t.z); this.sfx.zap(Math.max(0.15, vol)); this.fx.burst(_p2, 0xbfe8ff, 10, 2.5, 0.4);
      for (const r of data.hit) { _f.set(r.x, r.y + r.d.h * r.d.scale * 0.55, r.z); this.fx.tracer(_p2, _f); this.fx.burst(_f, 0x6fc8ff, 10, 3, 0.5); }
    } else if (kind === 'hurt' || kind === 'miss') {
      _p2.set(t.x, t.y + T.eye * 0.8, t.z);
      if (data.r && data.kind !== 'blow') { _f.set(data.r.x, data.r.y + data.r.d.h * data.r.d.scale * 0.7, data.r.z); this.fx.tracer(_f, _p2); }
      if (kind === 'hurt') { this.fx.burst(_p2, 0xffc050, data.kind === 'lob' ? 24 : 7, 3, 0.4); if (vol > 0.1) { if (data.kind === 'lob') this.sfx.boom(vol); else this.sfx.clang(0.6 * vol); } }
    } else if (kind === 'empty') { this.hud.toast(`${name}: ${t.k === 'arc' ? 'the battery is flat' : 'out of rounds'}`, 4); this.sfx.dry(); }
    else if (kind === 'dead') {
      _p2.set(t.x, t.y + 0.5, t.z); this.fx.burst(_p2, 0xff8a30, 26, 4, 0.8); this.sfx.wreck(Math.max(0.2, vol));
      this.debris.chips(t.x, t.y + 0.5, t.z, 10, 0x4a4f56, 0.25, 3, this.light(t.x, t.y + 0.5, t.z));
      for (const [id, n] of [['iron', 3], ['gunparts', t.k === 'turret' ? 1 : 0], ['wire', t.k === 'arc' ? 2 : 0], ...Object.entries(data.left)]) if (n) this.city.drop(id, n, t.x + (Math.random() - 0.5) * 0.6, t.y, t.z + (Math.random() - 0.5) * 0.6);
      this.hud.toast(`${name} destroyed`, 5); this.ui.dirty = true;
    }
  }

  labelT(t) {
    const T = TURRETS[t.k], arc = t.k === 'arc', hp = Math.ceil(t.hp / T.hp * 100);
    const what = t.n ? `${t.n} / ${loadOf(t)} ${arc ? 'discharges' : ITEMS[t.am].name.toLowerCase()}` : arc ? 'no battery' : 'no rounds';
    return `${BUILD[t.k].name} — ${what}${hp < 100 ? ` · ${hp}%, a hammer mends it` : ''}`;
  }
  useTurret(t) {
    const got = this.turrets.load(t, this.bag), arc = t.k === 'arc';
    if (got && got.n) { this.sfx.magIn(); this.dirty = true; this.ui.dirty = true; this.hud.toast(`Loaded: ${got.n} ${ITEMS[got.id].name.toLowerCase()}`, 2.5); }
    else { this.sfx.full(); this.hud.toast(arc ? (t.n + TURRETS.arc.per > TURRETS.arc.load ? 'It is charged' : 'No battery packs. A workbench makes them.') : t.n >= loadOf(t) ? 'It is full' : 'No 9 mm or rifle rounds in the bag', 3); }
  }
  // Молоток чинит турель, лом снимает: материалы, патроны и батареи возвращаются.
  turretBlow(tool, o, d, tip, sp = Infinity) {
    const t = this.turrets.pick(o, d, tip);
    if (!t) return false;
    _p2.set(t.x, t.y + 0.8, t.z);
    if (tool === 'hammer') {
      if (t.hp >= TURRETS[t.k].hp) return false;
      if (!this.bag.take('iron', 1)) { this.hud.toast('To mend it you need 1 Iron', 3); return true; }
      this.turrets.mend(t); this.sfx.hammer(); this.fx.burst(_p2, 0xffd27a, 5, 1.6, 0.3);
    } else {
      if (tip && sp < SH.prySp) { this.sfx.thud(0.3); return true; }
      this.sfx.hammer(); this.fx.burst(_p2, 0xc9a070, 5, 1.6, 0.3);
      if (this.turrets.pry(t)) {
        const k = t.hp / TURRETS[t.k].hp, items = this.turrets.inside(t);
        for (const [id, n] of Object.entries(BUILD[t.k].cost)) { const m = Math.floor(n * (k >= 1 ? 1 : 0.4 + 0.6 * k)); if (m) items[id] = (items[id] || 0) + m; }
        this.hud.toast(`Taken apart: ${this.home.give(items, t.x, t.y, t.z)}`, 4);
      } else this.hud.toast(`Taking the ${BUILD[t.k].name.toLowerCase()} apart: ${this.turrets.live(t).pry} / ${TURRET.pry}`, 1.5);
    }
    this.dirty = true; this.ui.dirty = true;
    return true;
  }
  drawTurrets(lit, glow) {
    for (const t of this.save.turrets) if (Math.hypot(t.x - _h.x, t.z - _h.z) < 60) this.drawTurret(lit, glow, t, this.turrets.live(t), this.light(t.x, t.y + 0.6, t.z));
    const gh = this.home.ghost;
    if (this.home.project && gh && gh.ok && isTurret(gh.kind)) this.drawTurret(lit, glow, { k: gh.kind, x: gh.x, y: gh.y, z: gh.z, n: 0 }, { yaw: gh.yaw, pitch: 0, kick: 0, wake: 0, off: 1 }, 0.9);
  }
  drawTurret(lit, glow, t, q, l) {
    const C = TURRETC[t.k], T = TURRETS[t.k];
    _m.makeRotationY(q.yaw).setPosition(t.x, t.y, t.z);
    lit.boxes(IDENT_AT(t.x, t.y, t.z), C.base, l);
    _m.multiply(_m3.makeTranslation(0, T.eye, 0)).multiply(_m4.makeRotationX(q.pitch));
    if (q.kick > 0 && t.k === 'turret') _m.multiply(_m3.makeTranslation(0, 0, q.kick * 0.03));
    lit.boxes(_m.elements, C.head, l);
    const on = t.n > 0 && !(q.off > 0) && !(q.wake > 0);
    if (t.k === 'arc') { if (on) glow.put(_m.elements, 0, 0, 0, 0.1 + q.kick * 0.2, 0.1 + q.kick * 0.2, 0.1 + q.kick * 0.2, 0.5, 0.85, 1, 0.9 + q.kick * 2); return; }
    if (q.kick > 0.6) glow.put(_m.elements, 0, 0.01, -0.56, 0.05, 0.05, 0.14, 1, 0.75, 0.3, 2.2);
    // глаз: зелёный — готова, красный — пуста
    if (on) glow.put(_m.elements, 0.07, 0.12, -0.097, 0.024, 0.024, 0.004, 0.3, 1, 0.4, 1.4); else if (!t.n && !(q.off > 0) && (this.time * 1.5) % 1 < 0.5) glow.put(_m.elements, 0.07, 0.12, -0.097, 0.024, 0.024, 0.004, 1, 0.2, 0.12, 1.4);
  }

  // Взрыв рядом с дверями, замками и стёклами: двери вылетают, замки (и сейфы) открыты, стёкла биты.
  breach(x, y, z, r, B) {
    const c = this.city;
    for (const ch of c.chunks.values()) {
      for (const P of ch.parts || []) {
        if (!P.lock || !c.locked(P) || !P.hw || Math.hypot(P.hw.x - x, P.hw.y - y, P.hw.z - z) > r) continue;
        c.unlock(P); P.goal = P.max;
        if (P.lvl === 9) this.spoilSafe(ch, P);
      }
      for (const W of ch.panes || []) {
        const b = W.box, d = Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1), Math.max(b.z0 - z, 0, z - b.z1));
        if (!W.broken && d < B.r * 0.8) this.breakGlass(W);
      }
    }
    for (const D of this.home.doorsFor(c.doorsNear(x, y, z, r + 0.6))) if (D.shut() && Math.hypot(D.x - x, D.z - z) < r) D.hit(RCFG.breach.door, B.pen);
  }

  // Сейф вскрыт взрывом: часть вещей пропала (чертежи, ключи и записки — никогда).
  spoilSafe(ch, P) {
    const i = ch.parts.indexOf(P), in_ = ch.spots.filter((S) => (S.need && S.need.includes(i)) || S.part === i).filter((S) => !isNote(S.item) && !isQuest(S.item) && !WEAPONS[S.item]);
    const lost = in_.slice(0, Math.floor(in_.length * SAPPER.safeLoss));
    for (const S of lost) this.city.take(S);
    this.hud.toast(lost.length ? 'The safe is open — and part of what it held is ash' : 'The safe is open', 5);
  }

  drawBombs(lit, glow) {
    for (const t of this.save.traps) if (isBomb(t.k) && Math.hypot(t.x - _h.x, t.z - _h.z) < 40) this.drawBomb(lit, glow, t.k, t, this.light(t.x, t.y + 0.1, t.z));
    const gh = this.home.ghost;
    if (this.home.project && gh && gh.ok && isBomb(gh.kind)) this.drawBomb(lit, glow, gh.kind, gh.at || gh, 0.9);
  }
  drawBomb(lit, glow, k, t, l) {
    const blink = (this.time * 1.4) % 1 < 0.15;
    if (k === 'charge') { _q.setFromUnitVectors(_up, _p2.set(t.nx, t.ny, t.nz).normalize()); _m.compose(_o.set(t.x, t.y, t.z), _q, _one); lit.boxes(_m.elements, BOMBC.charge, l); if (blink) glow.put(_m.elements, -0.03, 0.105, 0, 0.014, 0.014, 0.014, 1, 0.2, 0.12, 1.4); return; }
    if (k === 'wire') {
      const X = t.ax === 'x', len = t.b - t.a;
      for (const e of [t.a + 0.06, t.b - 0.06]) { _m.makeTranslation(X ? e : t.x, t.y, X ? t.z : e); lit.boxes(_m.elements, BOMBC.wire, l); }
      lit.put(IDENT, t.x, t.y + 0.21, t.z, X ? len : 0.008, 0.008, X ? 0.008 : len, 0.6, 0.6, 0.62, l);
      return;
    }
    _m.makeTranslation(t.x, t.y, t.z); lit.boxes(_m.elements, BOMBC[k], l);
    if (k === 'decoy' && t.lit > this.time) glow.put(_m.elements, 0.05, 0.255, 0, 0.03, 0.03, 0.03, 1, 0.85, 0.2, 1.5);
    if (k === 'emp' && !((t.cdT || 0) > this.sapper.time)) glow.put(_m.elements, 0, 0.102, 0, 0.05, 0.01, 0.05, 0.5, 0.85, 1, 1);
  }

  // Вспышка: всё в радиусе r горит — чем ближе к середине, тем сильнее. Достаётся и игроку.
  blast(x, y, z, r, dmg) {
    const b = this.body, s = this.city.solids;
    _p2.set(x, y + 0.2, z);
    this.fx.burst(_p2, 0xff7a20, 30, 5, 0.9); this.fx.burst(_p2, 0xffd060, 18, 3, 0.6); this.fx.burst(_p2, 0x3a3a3a, 10, 1.5, 1.3);
    this.fx.flash(0xff6a10, 0.25);
    this.sfx.wreck(1);
    for (const m of this.robots.list.slice()) {
      if (m.dead) continue;
      const my = m.y + m.d.h * m.d.scale * 0.5, dx = m.x - x, dy = my - y - 0.2, dz = m.z - z, d = Math.hypot(dx, dy, dz);
      if (d > r + m.d.r) continue;
      if (d > 0.3 && s.ray(x, y + 0.2, z, dx / d, dy / d, dz / d, d) < d - 0.4) continue;      // за стеной не достаёт
      this.robots.damage(m, dmg * (1 - 0.6 * Math.min(1, d / r)), { pen: 0, x, z });
    }
    const pd = Math.hypot(b.x - x, b.y + 1 - y, b.z - z);
    if (pd < r * 0.75) this.hurt(14 * (1 - pd / r), x, y, z);
    this.noise(x, y, z, 30, 'impact');
  }

  // Номер квартиры по ключу.
  aptOf(key) {
    const uk = key.slice(4), plan = this.city.town.plan(uk.split('/')[0]), u = plan ? plan.byKey.get(uk) : null;
    return u ? u.num : 0;
  }

  // ------------------------------------------------------------------ кадр

  frame(dt) {
    if (!this.ready) return;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    const vr = this.app.state.mode === 'vr', b = this.body, p = this.player, px = b.x, pz = b.z;
    if (this.firstMenu && this.time > 0.4) { this.firstMenu = false; if (!this.ui.open) this.toggleMenu(); }
    if (this.deadT > 0) { this.lean = false; if ((this.deadT -= dt) <= 0) this.respawn(); this.mouse.down = this.mouse.reload = false; }
    else if (vr) this.inputVR(dt); else this.inputDesk(dt);
    // время идёт; пустые шкалы еды и воды здоровья не трогают — отнимают силы (weak)
    if (this.deadT <= 0) this.needs.step(dt / NEEDS.hour, { run: this.running ? 1 : 0 });
    this.weak = this.needs.weak();
    this.smog = (this.smog || 0) + ((this.smogWant || 0) - (this.smog || 0)) * Math.min(1, dt * 0.4);
    this.dayStep();
    b.x = Math.max(BOUNDS[0], Math.min(BOUNDS[1], b.x)); b.z = Math.max(BOUNDS[2], Math.min(BOUNDS[3], b.z));
    this.city.update(dt, b.x, b.y, b.z);
    this.metro.step(dt); this.hunt.step(dt);
    this.place(vr);
    // что видят и слышат машины
    this.speed += (Math.hypot(b.x - px, b.z - pz) / Math.max(dt, 1e-3) - this.speed) * Math.min(1, dt * 8);
    p.x = b.x; p.y = b.y; p.z = b.z; p.speed = this.speed; p.lamp = this.lamp;
    p.eye = vr ? Math.max(0.5, Math.min(2, this.app.camera.position.y)) : this.eye;
    this.robots.update(dt);
    if (!this.city.deep) { this.critters.step(dt); this.events.step(dt, this.fx, _p2); }
    const cam = this.app.camera;
    cam.getWorldPosition(_o);
    this.rain.step(b.y < -2 ? 0 : this.weather.k.rain, _o, this.time, this.city.dayK());
    if (this.weather.th.boom !== this.boomN) { this.boomN = this.weather.th.boom; if (this.boomN >= 0) this.sfx.thunder(this.outside ? 1 : 0); }
    _f.set(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(_q));
    this.arms.step(dt, _o, _f);
    if (!vr && (this.carry.h[0].item || this.carry.h[1].item)) this.carry.dropAll();
    this.carry.step(dt);
    this.leakStep(dt);
    this.modStep(dt);
    this.trapStep();
    this.sapper.step(dt);
    this.turrets.step(dt);
    this.debris.step(dt);
    this.lampStep(vr);
    if (!vr) this.aim();
    this.pickStep(dt, vr);
    this.menuStep(vr);
    this.draw(vr);
    this.fx.update(dt);
    const st = this.robots.status(this.status);
    this.hud.stealth(st, st.who ? rel(st.dir, this.yaw()) : 0);
    this.hud.vitals(this.hp, this.arms.info());
    this.hud.bag(this.bag.used(), this.bag.size);
    const nd = this.needs, hm = this.home;
    this.hud.needs(nd.food, nd.water, nd.energy, clockText(nd.t), this.city.day < 0.5, this.questLine(), hm.inside ? (hm.safe ? 'SAFE' : 'HOME') : '');
    { const w = this.weather, k = w.k, on = w.th.loud ? 'THUNDER' : k.storm > 0.5 ? 'STORM' : k.fog > 0.5 ? 'FOG' : k.rain > 0.3 ? 'RAIN' : ''; this.hud.weather(on, w.th.loud ? '#ffd24a' : '#9fc4e0'); }
    this.hud.update(dt, !this.ui.open);
    { const L = vr ? this.app.hand('left') : null, h0 = this.hv[0]; this.wrist.update(dt, vr, L ? h0.pos : null, this.ui.open || this.wheel.open || (h0.hold && !h0.hold.item) || this.arms.drawing, L && h0.grip ? h0.grip.getWorldQuaternion(_q) : null); }
    this.ui.update();
    if ((this.slowT -= dt) <= 0) { this.slowT = 0.5; this.slow(); }
    if (this.dazeT > 0) this.dazeT -= dt;
    this.saveT += dt;
    if (this.saveT > 2.5) { this.saveT = 0; this.store(); }
  }

  // ------------------------------------------------------------------ экран

  inputDesk(dt) {
    const k = this.keys, b = this.body, yaw = this.look.yaw, menu = this.ui.open;
    let f = menu ? 0 : (k.any('KeyW', 'ArrowUp') ? 1 : 0) - (k.any('KeyS', 'ArrowDown') ? 1 : 0);
    let s = menu ? 0 : (k.any('KeyD', 'ArrowRight') ? 1 : 0) - (k.any('KeyA', 'ArrowLeft') ? 1 : 0);
    const crouch = k.has('KeyC'), slow = k.any('AltLeft', 'AltRight'), jump = this.jumpQ && !menu;
    const run = this.canRun(k.any('ShiftLeft', 'ShiftRight') && f > 0 && !crouch && !slow);
    this.jumpQ = false;
    // левая кнопка: оружие в руке, а с пустыми руками (или над планшетом) — действие
    const m = this.mouse;
    if (menu) { if (m.down) this.uiClick = true; }
    else {
      const cam = this.app.camera;
      cam.getWorldPosition(_o);
      _f.set(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(_q));
      if (this.home.project) { this.home.aim(_o, _f); if (m.down) this.home.confirm(); }
      else if (this.det) { if (m.down) this.setOff(); }
      else if (!this.arms.desk(dt, _o, _f, m) && m.down) this.interact();
    }
    m.down = m.reload = false;
    if (b.hangStep(dt, f, s, crouch, jump)) { this.vx = this.vz = 0; return; }
    const sp = (crouch ? CROUCH : slow ? SNEAK : run ? RUN : WALK) * this.needs.speed() * this.wearSlow() * (this.dazeT > 0 ? 0.4 : 1), l = Math.hypot(f, s) || 1, sn = Math.sin(yaw), cs = Math.cos(yaw);
    const wx = (-sn * f + cs * s) / l * sp, wz = (-cs * f - sn * s) / l * sp, a = Math.min(1, dt * (b.onGround ? 14 : 4));
    this.vx += (wx - this.vx) * a; this.vz += (wz - this.vz) * a;
    this.walk(dt, this.vx * dt, this.vz * dt, jump, null, crouch ? 1.1 : 1.75, slow || crouch ? 0.4 : run ? 1.6 : 1);
    if (!b.onGround && !this.lad && !this.lookout.chute && f > 0 && b.catch(-sn, -cs)) this.sfx.grab();
  }

  // Бег, если хочется (want) и есть силы: пустая шкала еды или воды не даёт бежать — об этом говорит табло.
  canRun(want) {
    const nd = this.needs, ok = want && this.weak.run;
    if (want && !this.weak.run && this.time > this.weakT) {
      this.weakT = this.time + 8;
      this.hud.toast(`${nd.food <= 0 && nd.water <= 0 ? 'Hungry and thirsty' : nd.food <= 0 ? 'Too hungry' : 'Too thirsty'} to run — and your aim wanders. Eat or drink.`, 4);
    }
    this.running = !!ok;
    return this.running;
  }

  walk(dt, dx, dz, jump, pull, h, loud) {
    const b = this.body, px = b.x, pz = b.z;
    if (this.vault) { this.vaultStep(dt); return; }
    const O = this.lookout;
    if (jump && !pull && !O.chute && O.open()) jump = false;
    if (O.chute && (pull || this.city.deep)) O.close();
    if (jump && !pull && this.tryVault()) return;
    if (O.chute) { [dx, dz] = O.glide(dt, dx, dz); this.vx = this.vz = 0; }
    else if (this.ladderStep(dt, dx, dz, jump, pull)) return;
    { const v = this.city.beltAt(b.x, b.y, b.z); if (v) dx += v * dt; dz += this.metro.drag(dt); }      // стоит на ленте или на грузе — едет с ними
    b.step(dt, dx, dz, jump, pull, h);
    if (O.chute && b.onGround) { O.close(); this.sfx.creak('cloth', 0.6); }
    // банки и стекло под ногами: крадучись хрустят тише
    if (b.onGround && this.time > this.tinT && Math.hypot(b.x - px, b.z - pz) > 0.004) {
      const t = this.city.clutterAt(b.x, b.z);
      if (t && t !== this.tinN) { this.tinT = this.time + 0.5; this.sfx.tin(loud >= 1 ? 1 : 0.4); this.noise(b.x, b.y, b.z, loud >= 1 ? 19 : 6, 'step'); }
      this.tinN = t;
    }
    if (b.fell > 5) {
      this.sfx.land(b.fell / 5); this.noise(b.x, b.y, b.z, NOISE.land, 'land');
      const hurt = fallDamage(b.fell);
      if (hurt > 0) { this.hurt(hurt, b.x, b.y - 1, b.z, 'fall'); if (!this.save.toldFall) { this.save.toldFall = 1; this.hud.toast('A long drop hurts: one floor is a bruise, three can kill', 5); } }
    }
    if (b.onGround) {
      this.stepT += Math.hypot(b.x - px, b.z - pz);
      // шаг: быстрым шагом слышно далеко, крадучись и на корточках — только вплотную
      if (this.stepT > 1.9) { this.stepT = 0; this.sfx.step(loud); this.noise(b.x, b.y, b.z, (loud >= 1 ? NOISE.run : NOISE.sneak) * this.mods.step, 'step'); }
    }
  }

  // Лестница и верёвка (city.ladderAt): идти в стену — лезть вверх, от стены — вниз, стоять — держаться, прыжок —
  // отпустить. Шагнул с края крыши над лестницей — тело берётся за неё само. В шлеме можно и руками: перекладина —
  // такой же край, как любой другой. true — шаг сделан.
  ladderStep(dt, dx, dz, jump, pull) {
    const b = this.body, l = pull || b.hangBy ? null : this.city.ladderAt(b.x, b.y, b.z);
    if (!l || jump) { this.lad = null; return false; }
    const go = -(dx * l.nx + dz * l.nz) / Math.max(dt, 1e-3), side = Math.abs(dx * l.nz) + Math.abs(dz * l.nx), into = go > 0.4 && go > side / Math.max(dt, 1e-3);
    if (this.lad !== l) {
      if (!(into && b.y < l.top - 0.5) && !(!b.onGround && b.vy < -0.5 && b.y > l.y0 + 1)) return false;
      this.lad = l; this.sfx.grab();
    }
    const out = l.rope ? 0.58 : 0.43, y0 = b.y, v = into ? (l.rope ? 1.3 : 1.8) : go < -0.4 ? -2.6 : 0;
    b.slide((l.x + l.nx * out - b.x) * Math.min(1, dt * 10), (l.z + l.nz * out - b.z) * Math.min(1, dt * 10));
    b.y += v * dt; b.vy = 0; b.onGround = false; b.fell = 0;
    const g = this.city.solids.ground(b.x, b.y, b.z, b.r);
    if (b.y <= g) { b.y = g; b.onGround = true; this.lad = null; return true; }
    if (v > 0 && b.y >= l.top) {
      // край: перешагнуть на него
      const x = l.x - l.nx * 0.2, z = l.z - l.nz * 0.2;
      if (this.city.solids.fits(x, l.top + 0.03, z, b.r, 1.2)) { b.x = x; b.z = z; b.y = l.top + 0.03; b.vy = 0; this.lad = null; this.sfx.step(0.6); } else b.y = l.top;
    }
    this.vx = this.vz = 0;
    if ((this.stepT += Math.abs(b.y - y0)) > 0.7) { this.stepT = 0; this.sfx.step(0.5); this.noise(b.x, b.y, b.z, NOISE.sneak * this.mods.step, 'step'); }
    return true;
  }

  // Вошёл в особый квартал: в первый раз — карточка, чем он отличается, потом — имя.
  placeStep() {
    const b = this.body, qx = quarterOf(b.x), qz = quarterOf(b.z), k = placeKind(qx, qz), x = b.x - qx * QUARTER, z = b.z - qz * QUARTER;
    const at = k && x > AREA[0] - 3 && x < AREA[1] + 3 && z > AREA[2] - 1 && z < AREA[3] + 3 ? k : '';
    if (at === this.placeIn) return;
    this.placeIn = at;
    if (!at || this.deadT > 0) return;
    const told = this.save.toldPlace = this.save.toldPlace || {}, P = PLACE[at];
    if (told[at]) { this.hud.toast(P.name, 2); return; }
    told[at] = 1; this.dirty = true;
    this.hud.card({ title: P.name, color: P.color, rows: PLACE_TIP[at] }, 8);
  }

  // Записка жильца 'note:<помещение>': история и куда она ведёт — { name, text, to: { plan, unit } | null }.
  letter(id) {
    const key = id.slice(5), bid = key.split('/')[0], plan = this.city.town.plan(bid), u = plan && plan.byKey.get(key);
    if (!u || !u.tale) return null;
    const to = u.tale.to ? plan.byKey.get(u.tale.to) : null;
    return { name: TALES[u.tale.kind].name, text: u.tale.note, num: u.num, to: to ? { plan, unit: to } : null };
  }

  // ------------------------------------------------------------------ окна

  // Подсказка у окна (экран): у выбитого — как вылезти, у целого с оружием в руке — что его можно выбить.
  windowHint() {
    if (this.vault) return '';
    if (this.windowAhead()) return 'Space or F — climb out through the window';
    const b = this.body, yaw = this.yaw(), w = this.arms.cur && this.arms.cur();
    return w && this.city.paneAt(b.x - Math.sin(yaw) * 0.6, b.y + 1.5, b.z - Math.cos(yaw) * 0.6, 0.6, false) ? 'Window — a blow or a shot breaks the glass' : '';
  }

  // Выбить стекло: звон слышен далеко, осколки летят наружу.
  breakGlass(W) {
    const b = W.box, x = (b.x0 + b.x1) / 2, y = (b.y0 + b.y1) / 2, z = (b.z0 + b.z1) / 2;
    this.city.breakPane(W);
    this.sfx.smash(); this.sfx.smash();
    _p2.set(x, y, z);
    this.fx.burst(_p2, 0xcfe6ee, 22, 3.5, 0.4);
    this.debris.chips(x, y, z, 12, 0xbfd8e0, 0.22, 3, this.light(x, y, z));
    this.noise(x, y, z, NOISE.glass, 'impact');
    if (!this.save.toldGlass) { this.save.toldGlass = 1; this.hud.toast(`The glass is out. ${this.app.state.mode === 'vr' ? 'A' : 'Space'} at the sill — climb through. Mind the drop.`, 6); }
    return true;
  }

  // Удар по окну: tip — конец оружия (шлем) или луч взгляда o, d на длину reach (экран). В шлеме стекло бьётся
  // только ударом: v — скорость конца, и её часть поперёк стекла должна быть не меньше GLASS_HIT. Оружие,
  // просто поднесённое к окну или прижатое к нему, стекло не трогает.
  glassBlow(o, d, reach, tip, v = null) {
    const c = this.city;
    const W = tip ? c.paneAt(tip.x, tip.y, tip.z, 0.08, false) : (() => { const h = c.paneRay(o.x, o.y, o.z, d.x, d.y, d.z, reach); return h && c.solids.ray(o.x, o.y, o.z, d.x, d.y, d.z, h.t) >= h.t - 0.08 ? h.W : null; })();
    if (!W) return false;
    if (tip) {
      if (!v) return false;
      const b = W.box, thinX = b.x1 - b.x0 < b.z1 - b.z0;      // стекло тонкое по x или по z: поперёк — эта ось
      if (Math.abs(thinX ? v.x : v.z) < GLASS_HIT) return false;
    }
    return this.breakGlass(W);
  }

  // Пуля: бьёт первое стекло на пути до места попадания.
  glassShot(o, d, len) {
    const h = this.city.paneRay(o.x, o.y, o.z, d.x, d.y, d.z, len);
    if (h) this.breakGlass(h.W);
  }

  // Выбитое окно перед игроком, через которое можно перелезть: { W, nx, nz — наружу от игрока, cx, cz — где встать
  // на подоконник } или null. Игрок стоит у окна лицом к нему, подоконник не выше 1,4 м над ногами.
  windowAhead() {
    const b = this.body, yaw = this.yaw(), fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const W = this.city.paneAt(b.x + fx * 0.5, b.y + 1.5, b.z + fz * 0.5, 0.75, true) || this.city.paneAt(b.x + fx * 0.5, b.y + 0.4, b.z + fz * 0.5, 0.75, true);
    if (!W) return null;
    const q = W.box, X = q.x1 - q.x0 < q.z1 - q.z0, mx = (q.x0 + q.x1) / 2, mz = (q.z0 + q.z1) / 2;
    const side = X ? Math.sign(mx - b.x) || 1 : Math.sign(mz - b.z) || 1, nx = X ? side : 0, nz = X ? 0 : side;
    const a = this.sillFor(W);
    if (fx * a.nx + fz * a.nz < 0.3 || q.y0 - b.y > 1.4 || q.y0 - b.y < -0.4) return null;
    return a;
  }
  // Окно W для игрока, где бы он ни смотрел: наружу — от тела, где встать на подоконник.
  sillFor(W) {
    const b = this.body, q = W.box, X = q.x1 - q.x0 < q.z1 - q.z0, mx = (q.x0 + q.x1) / 2, mz = (q.z0 + q.z1) / 2;
    const side = X ? Math.sign(mx - b.x) || 1 : Math.sign(mz - b.z) || 1, nx = X ? side : 0, nz = X ? 0 : side;
    const m = b.r + 0.08, cl = (v, lo, hi) => (hi - lo < 2 * m ? (lo + hi) / 2 : Math.max(lo + m, Math.min(hi - m, v)));
    return { W, nx, nz, cx: X ? mx : cl(b.x, q.x0, q.x1), cz: X ? cl(b.z, q.z0, q.z1) : mz };
  }
  // Рука у подоконника выбитого окна (шлем): окно или null. Подоконник — не выше 1,4 м над ногами.
  sillAt(p, tol = 0.2) {
    const W = this.city.paneAt(p.x, p.y + 0.15, p.z, 0.3, true);
    if (!W || Math.abs(p.y - W.box.y0) > tol || W.box.y0 - this.body.y > 1.4) return null;
    return W;
  }
  // Рука у лба: над глазами и чуть впереди.
  atForehead(p) {
    const cam = this.app.camera;
    cam.getWorldPosition(_fh).add(_d.set(0, 0.09, -0.06).applyQuaternion(cam.getWorldQuaternion(_q)));
    return p.distanceTo(_fh) < 0.15;
  }

  // Перелезть через выбитое окно: на подоконник и за стену — дальше тело падает само.
  tryVault(a = this.windowAhead()) {
    if (!a) return false;
    const b = this.body, s = this.city.solids, q = a.W.box, out = WALL_EXT + b.r + 0.3;
    const x1 = a.cx + a.nx * out, z1 = a.cz + a.nz * out;
    if (!s.fits(a.cx, q.y0 + 0.02, a.cz, b.r * 0.8, 1.0) || !s.fits(x1, q.y0 + 0.02, z1, b.r, 1.1)) { this.hud.toast('Something blocks the window'); return false; }
    this.vault = { t: 0, x0: b.x, y0: b.y, z0: b.z, xm: a.cx - a.nx * 0.1, zm: a.cz - a.nz * 0.1, ym: q.y0 + 0.02, x1, z1 };
    b.hang.on = false; b.hang.go = null;
    this.sfx.step(0.6);
    return true;
  }

  vaultStep(dt) {
    const v = this.vault, b = this.body, T = 0.55;
    v.t += dt;
    const k = Math.min(1, v.t / T), up = Math.min(1, k / 0.45), fw = Math.max(0, (k - 0.45) / 0.55), e = (t) => t * t * (3 - 2 * t);
    const x = k < 0.45 ? v.x0 + (v.xm - v.x0) * e(up) : v.xm + (v.x1 - v.xm) * e(fw), z = k < 0.45 ? v.z0 + (v.zm - v.z0) * e(up) : v.zm + (v.z1 - v.zm) * e(fw);
    b.place(x, v.y0 + (v.ym - v.y0) * e(up), z);
    this.vx = this.vz = 0;
    if (k >= 1) { this.vault = null; this.noise(b.x, b.y, b.z, NOISE.sneak, 'step'); }
  }

  // ------------------------------------------------------------------ шлем

  inputVR(dt) {
    const app = this.app, b = this.body, L = app.hand('left'), R = app.hand('right');
    const edge = (name, on) => { const was = this.btn[name]; this.btn[name] = on; return on && !was; };
    let st = stick(R);
    const rx = st.x;
    // с открытым меню правый стик вверх-вниз крутит длинный список (рецепты, постройки)
    if (this.ui.open && Math.abs(st.y) > 0.6) { if ((this.scrollT -= dt) <= 0) { this.ui.scrollBy(Math.sign(st.y)); this.scrollT = 0.16; } } else this.scrollT = 0;
    if (Math.abs(rx) > 0.6 && !this.turned) { app.turn(-Math.sign(rx) * Math.PI / 6); this.turned = true; } else if (Math.abs(rx) < 0.3) this.turned = false;
    st = stick(L);
    // (с открытым меню можно ходить: оно висит в мире, где его открыли)
    const f = -st.y, s = st.x, yaw = app.headYaw(), sn = Math.sin(yaw), cs = Math.cos(yaw);
    // бег: нажать левый стик — и бежать, пока стик отклонён вперёд
    if (edge('ls', pressed(L, 3))) this.runVR = true;
    if (f < 0.3) this.runVR = false;
    const run = this.canRun(this.runVR && f > 0.6);
    const wk = (run ? RUN : WALK * 0.9) * this.needs.speed() * this.wearSlow() * (this.dazeT > 0 ? 0.4 : 1), wx = (-sn * f + cs * s) * wk, wz = (-cs * f - sn * s) * wk;
    const jump = edge('a', pressed(R, 4));
    if (edge('x', pressed(L, 4))) this.toggleMenu();
    this.pull = null;
    this.hv[0].label = this.hv[1].label = '';
    this.poll(0, L); this.poll(1, R);
    // кольца быстрого доступа (quick.js): держат B — кольцо, правая рука выбирает наклоном; коротко — второй из
    // двух последних выборов
    const bDown = pressed(R, 5) && !this.ui.open && !!R;
    if (bDown) this.bHeld += dt;
    if (bDown || this.wheel.open) _d.set(0, 0, -1).applyQuaternion(R.getWorldQuaternion(_q));      // куда смотрит контроллер: колесо выбирают его наклоном
    if (bDown && !this.wheel.open && this.bHeld >= QUICK.hold) { this.wheel.show(this.hv[1].pos, _d, app.headPos(_h), this.quickItems(), this.save.qpage || 0); app.pulse(R, 0.4, 25); }
    else if (!bDown && this.wheel.open) { const page = this.wheel.page, pick = this.wheel.hide(); this.save.qpage = page; if (pick !== null) this.quickDo(this.save.quick[pick]); this.bHeld = 0; }
    else if (!bDown && this.bHeld > 0) { this.bHeld = 0; this.quickTap(); }
    if (this.wheel.open) {
      const ch = this.wheel.point(this.hv[1].pos, _d, dt);
      if (ch === 'page') { this.save.qpage = this.wheel.page; app.pulse(R, 0.7, 45); this.sfx.click(); }
      else if (ch === 'sel' && this.wheel.sel !== null) { app.pulse(R, 0.3, 12); this.sfx.click(); }
    }
    let used = null;
    const proj = this.home.project && R && !this.ui.open && !this.wheel.open;
    if (proj) {
      // проект постройки: правая рука наводит, курок ставит
      R.getWorldPosition(_p); _d.set(0, 0, -1).applyQuaternion(R.getWorldQuaternion(_q));
      this.home.aim(_p, _d);
      if (this.hv[1].trigDown) this.home.confirm();
      this.arms.shown = false;
    } else if (this.det && R && !this.ui.open && !this.wheel.open) {
      if (this.hv[1].trigDown) this.setOff();
      this.arms.shown = false;
    } else if (!this.ui.open && !this.wheel.open) {
      const h0 = this.hv[0], h1 = this.hv[1];
      used = this.arms.vr(dt, R ? h1 : null, L ? h0 : null, app.headPos(_h), yaw);
    } else this.arms.shown = false;
    this.handVR(0, L, dt, used && used.off); this.handVR(1, R, dt, used && used.main);
    // меню: указывает любая рука, курок нажимает; ближняя к полотну — та, чей луч в него попал
    this.beam = null;
    if (this.ui.open) {
      // хват на полотне — меню берут лучом и переносят: куда луч — туда оно (влево, вправо, вверх, вниз);
      // рука вперёд или к себе — дальше или ближе (втрое быстрее руки). Повёрнуто к глазам.
      const G = this.mgrab, m = this.ui.p.mesh;
      if (G) {
        const c = G.i ? R : L, h = this.hv[G.i];
        if (!c || !h.sq) this.mgrab = null;
        else {
          c.getWorldPosition(_p); _d.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(_q));
          const t = Math.max(0.3, Math.min(2, G.t + (_p.x - G.p.x) * G.d.x * 3 + (_p.y - G.p.y) * G.d.y * 3 + (_p.z - G.p.z) * G.d.z * 3));
          _f.copy(_p).addScaledVector(_d, t).add(G.off);
          app.headPos(_h);
          this.ui.place(_f, _h, m.scale.x, _f.distanceTo(_h) < 0.35);
        }
      }
      for (const i of [1, 0]) {
        const c = i ? R : L, h = this.hv[i];
        if (!c || this.mgrab || !h.sqDown) continue;
        c.getWorldPosition(_p); _d.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(_q));
        if (this.ui.point(_p, _d, false, false)) {
          const hit = this.ui.hit, t = hit.distanceTo(_p);
          this.mgrab = { i, t, p: _p.clone(), d: _d.clone(), off: m.position.clone().sub(hit) };
          app.pulse(c, 0.5, 30); this.sfx.click();
          break;
        }
      }
      for (const i of [1, 0]) {
        const c = i ? R : L, h = this.hv[i];
        if (!c) continue;
        c.getWorldPosition(_p); _d.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(_q));
        if (this.ui.point(_p, _d, h.trigDown, h.trig)) { this.beam = { i, x: this.ui.hit.x, y: this.ui.hit.y, z: this.ui.hit.z }; if (h.trigDown) app.pulse(c, 0.4, 20); break; }
      }
    } else this.mgrab = null;
    const gh = this.home.ghost;
    this.hud.hint(proj && gh ? (gh.ok ? `${BUILD[gh.kind].name} — trigger to place` : gh.why) : this.det ? 'Detonator — trigger to set off every charge' : this.hv[1].label || this.hv[0].label);
    // тело идёт за головой: шаг по комнате — это шаг в мире, а стена не пускает и голову
    app.headPos(_h);
    let ex = _h.x - b.x, ez = _h.z - b.z;
    const el = Math.hypot(ex, ez);
    if (el > 0.5) { ex *= 0.5 / el; ez *= 0.5 / el; }
    const h = Math.max(0.6, Math.min(2.0, app.camera.position.y + 0.12));
    this.lean = false;
    if (b.hangStep(dt, 0, 0, false, false)) return;
    const loud = run ? 1.6 : Math.hypot(f, s) > 0.6 ? 1 : 0.4;
    if (this.pull) { this.walk(dt, wx * dt + ex, wz * dt + ez, jump, this.pull, h, loud); return; }
    // Тело сначала тянется к голове — насколько пускает мебель, потом идёт от стика. Если мебель тело не
    // пустила, голова остаётся там, куда её наклонил игрок (place): к ящику и дверце можно нагнуться.
    if (el > 1.2) { this.walk(dt, wx * dt, wz * dt, jump, null, h, loud); return; }      // тело перенесли (сон, гибель) — голова встаёт на него
    const x0 = b.x, z0 = b.z;
    for (let i = 0; i < 3; i++) b.slide(ex / 3, ez / 3);
    if (b.onGround) this.stepT += Math.hypot(b.x - x0, b.z - z0);
    const x1 = b.x, z1 = b.z;
    this.walk(dt, wx * dt, wz * dt, jump, null, h, loud);
    this.carryX = b.x - x1; this.carryZ = b.z - z1; this.lean = true;
  }

  // Что рука делает в этом кадре: где она, что нажато. Заполняет поля, которые читает и оружие (weapons.js).
  poll(i, ctrl) {
    const h = this.hv[i], app = this.app;
    h.ctrl = ctrl;
    if (!ctrl) { h.sqDown = h.trigDown = false; return; }
    const grip = h.grip = app.grips[app.controllers.indexOf(ctrl)];
    grip.getWorldPosition(h.pos);
    h.dx = grip.position.x - h.pl.x; h.dy = grip.position.y - h.pl.y; h.dz = grip.position.z - h.pl.z;
    h.pl.copy(grip.position);
    const sq = pressed(ctrl, 1), trig = pressed(ctrl, 0);
    h.sqDown = sq && !h.sq; h.sq = sq;
    h.trigDown = trig && !h.trig; h.trig = trig;
    h.free = !h.hold;
    // кисть с ношей не входит в стену: от плеча к руке идёт луч, и что за преградой — остаётся перед ней
    app.camera.getWorldPosition(_o); _o.y -= 0.16;
    _d.copy(h.pos).sub(_o);
    const len = _d.length();
    _p.set(0, 0, 0);
    if (len > 0.05) {
      _d.divideScalar(len);
      const t = this.city.solids.ray(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, len + 0.05);
      // t = 0 — само плечо в бетоне (пригнулся под лестничный марш): тогда толкать руку некуда
      if (t > 1e-4 && t < len + 0.05) _p.copy(_d).multiplyScalar(-(len + 0.05 - t));
    }
    h.push.lerp(_p, 0.6);
    // под рукой нечего взять, нет своей постройки и не за что схватиться — хват достаётся оружию
    h.nothing = h.sqDown && !h.hold && !this.carry.h[i].target && !this.city.near(h.pos) && !this.home.pick(null, null, h.pos) && !this.turrets.pick(null, null, h.pos) && !this.leverAt(null, null, h.pos) && !this.city.solids.ledge(h.pos.x, h.pos.y, h.pos.z, this.body.y + PH.ledgeMin);
  }

  // Масло из пробоины машины r в точке p: струя в сторону (dx, dz) — тёмные капли с бликами, — и ещё секунду
  // с лишним из дыры подтекает (this.leaks, шаг — в leakStep). k — сила попадания.
  oil(r, p, dx, dz, k = 1) {
    const n = Math.round(14 + k * 16);
    this.fx.spray(p, dx, 0.35, dz, OIL, n, 3.4 + k, 0.8, 0.55);
    this.fx.spray(p, dx, 0.6, dz, OIL_HI, Math.round(n / 2), 2.8 + k, 0.6, 0.7);
    this.leaks.push({ r, ox: p.x - r.x, oy: p.y - r.y, oz: p.z - r.z, dx, dz, t: 1.2 + k * 0.6, e: 0 });
    if (this.leaks.length > 12) this.leaks.shift();
  }

  // Подбитые модули видно издалека: батарея сыплет голубыми искрами и потрескивает, оптика искрит белым,
  // ствол дымит — тем чаще, чем меньше в модуле осталось; выбитый модуль дымит пеньком. Только у машин ближе 35 м.
  modStep(dt) {
    const b = this.body;
    for (const r of this.robots.list) {
      if (r.dead || r.d.core) continue;
      const dx = r.x - b.x, dz = r.z - b.z, d2 = dx * dx + dz * dz;
      if (d2 > 35 * 35) continue;
      for (const m of r.mods) {
        const f = m.broken ? 0 : m.hp / m.def.hp, hurt = 1 - f;
        if (hurt < 0.02) continue;
        // в среднем раз в секунду при половине, трижды — у самого края; пенёк — раз в полторы секунды
        const rate = m.broken ? 0.7 : 0.4 + hurt * 3;
        if (Math.random() > rate * dt) continue;
        this.robots.modPos(r, m, _mp); _p2.set(_mp[0], _mp[1], _mp[2]);
        const kind = m.def.kind;
        if (m.broken) { this.fx.spray(_p2, 0, 1, 0, 0x4a4d52, 3, 1.1, 0.9, 0.35); continue; }
        if (kind === 'cell') {
          this.fx.burst(_p2, Math.random() < 0.4 ? 0xffffff : 0x66ccff, 3 + Math.round(hurt * 5), 2.4 + hurt * 2, 0.35);
          if (hurt > 0.4 && d2 < 14 * 14) this.sfx.zap(0.25 + 0.35 * hurt * (1 - Math.sqrt(d2) / 14));
        } else if (kind === 'optics') this.fx.burst(_p2, 0xeaf6ff, 2 + Math.round(hurt * 3), 2, 0.3);
        else this.fx.spray(_p2, 0, 1, 0, hurt > 0.5 ? 0x3a3c40 : 0x6a6d72, 2 + Math.round(hurt * 2), 1, 0.8, 0.3);
      }
    }
  }

  leakStep(dt) {
    for (let i = this.leaks.length - 1; i >= 0; i--) {
      const L = this.leaks[i];
      if ((L.t -= dt) <= 0 || L.r.dead) { this.leaks.splice(i, 1); continue; }
      if ((L.e -= dt) > 0) continue;
      L.e = 0.05;
      _p2.set(L.r.x + L.ox, L.r.y + L.oy, L.r.z + L.oz);
      this.fx.spray(_p2, L.dx * 0.5, -0.3, L.dz * 0.5, Math.random() < 0.3 ? OIL_HI : OIL, 3, 1.6, 0.75, 0.35);
    }
  }

  // Кисть на ручке ящика или двери: кулак обхватывает ручку (а не висит рядом). Первые 0,12 с кисть
  // доезжает от контроллера к ручке. Ящик и откидная крышка — ладонью вниз, дверь — ладонью вбок.
  handleHand(h, H, ps, V) {
    const P = H.P, m = P.m;
    if (H.t0 === undefined) H.t0 = this.time;
    _hq.setFromRotationMatrix(m);
    // ящик: ладонь (±X кисти) — вниз, −Y части; дверь — как есть, большой палец вверх. Пальцы (−Z кисти) — к лицу части
    if (!(P.kind === 'hinge' && Math.abs(P.axis[1]) > 0.5)) _hq.multiply(_hr.setFromAxisAngle(_d.set(0, 0, 1), -ps * Math.PI / 2));
    // середина кулака (там, где через него проходит рукоять оружия) — на ручке
    _p.set(-ps * 0.03, 0, 0.018).applyQuaternion(_hq).add(P.hw);
    const k = Math.min(1, (this.time - H.t0) / 0.12);
    if (k < 1) {
      V.decompose(_hp, _hq2, _one);
      _p.lerp(_hp.set(V.elements[12], V.elements[13], V.elements[14]), 1 - k); _hq2.slerp(_hq, k); _hq.copy(_hq2);
    }
    V.compose(_p, _hq, _one.set(1, 1, 1));
  }

  // Кольца быстрого доступа: что на местах обоих колец (для Wheel и вкладки WHEEL).
  quickItems() { return this.save.quick.map((e, i) => (isNav(i) ? { nav: true } : e ? entryInfo(e, this.arms, this.bag, this) : null)); }
  // Сделать то, что лежит в месте кольца: e — действие (quick.js ENTRIES). Удалось — запоминается в истории.
  quickDo(e) {
    if (!e) return false;
    const info = entryInfo(e, this.arms, this.bag, this);
    if (!info || !info.ok) { this.hud.toast(`${info ? info.label : 'Nothing'}: ${info ? info.sub : 'empty'}`, 2); return false; }
    if (e === 'hands') { this.det = false; this.arms.select(-1); }
    else if (e === 'det') { this.arms.select(-1); this.det = true; }
    else if (e.startsWith('slot')) this.arms.select(+e[4]);
    else if (e === 'throw') { this.arms.throwId = info.id; this.arms.select(5); }
    else if (e === 'heal') this.arms.useHeal();
    else if (e === 'hammer' || e === 'crowbar') this.arms.selectTool(e);
    else if (e === 'eat') this.eat();
    else if (e === 'build') this.home.start(this.save.lastBuild);
    else if (e === 'lamp') { this.toggleLamp(); return true; }      // фонарь в историю не идёт: короткое B — про руки
    this.save.qhist = remember(this.save.qhist, e);
    return true;
  }
  // Короткое B: второй из двух последних выборов — и он становится первым.
  quickTap() {
    const h = this.save.qhist, e = h[1];
    if (!e) { this.hud.toast('Hold B for the wheel. A short press swaps between the last two things you took.', 4); return; }
    if (!this.quickDo(e)) return;
    this.app.pulse(this.app.hand('right'), 0.3, 20);
  }

  // busy — хват этой руки в этом кадре заняло оружие.
  handVR(i, ctrl, dt, busy = false) {
    const h = this.hv[i], app = this.app, city = this.city, b = this.body;
    if (!ctrl) { if (h.hold) this.release(i); h.sq = false; return; }
    const dx = h.dx, dy = h.dy, dz = h.dz, sq = h.sq, down = h.sqDown && !busy, tdown = h.trigDown;
    const arms = this.arms, wc = arms.cur(), bow = arms.shown && wc && wc.kind === 'bow';
    const armed = arms.shown && (bow ? i === 0 || arms.drawing : i === 1);
    if (this.wheel.open || this.ui.open) { if (h.hold && !h.hold.item) this.release(i); this.carry.clear(i); return; }      // руки заняты колесом или указкой (inputVR)
    if (h.sqDown) this.carry.h[i].sqT = this.time;
    if (tdown && !armed && !h.hold && this.atForehead(h.pos)) { this.toggleLamp(); app.pulse(ctrl, 0.35, 20); return; }      // курок у лба — фонарь или ПНВ
    if (h.hold && h.hold.item) { h.label = this.carry.update(i, h, ctrl, dt, true, false, app.headPos(_h), app.headYaw()); return; }
    if (down && !armed && this.carry.tryCatch(i, h, ctrl, dt)) return;
    if (down && !armed && this.people.handAt(h.pos)) { this.people.talk(this.people.handAt(h.pos)); app.pulse(ctrl, 0.3, 30); return; }
    if (down) {
      const n = city.near(h.pos);
      if (n && n.P) { if (this.tryPart(n.P, ctrl, i)) { n.P.goal = null; h.hold = { P: n.P, drive: new Drive(n.P, h.pos), moved: 0, lim: false, latched: !!n.P.both && Math.abs(n.P.t) < 0.02 }; app.pulse(ctrl, 0.4, 25); } }
      else if (n && n.S) { if (armed) this.carry.send(n.S, i, -1, 0, ctrl); else this.carry.take(i, n.S, ctrl); return; }
      else if (this.home.pick(null, null, h.pos, (st) => this.labelH(st))) { this.useStruct(this.home.pick(null, null, h.pos, (st) => this.labelH(st))); app.pulse(ctrl, 0.4, 25); }
      else if (!armed && this.leverAt(null, null, h.pos)) { this.useLever(this.leverAt(null, null, h.pos)); app.pulse(ctrl, 0.5, 40); }
      else if (!armed && this.turrets.pick(null, null, h.pos)) { this.useTurret(this.turrets.pick(null, null, h.pos)); app.pulse(ctrl, 0.4, 25); }
      else {
        // вещь под лучом важнее края рядом с рукой (её заберёт carry.update ниже) — пока игрок стоит на земле;
        // в прыжке и на весу рука хватается за край
        const other = this.hv[1 - i].hold, hang = other && other.box;
        const box = this.carry.h[i].target && b.onGround && !hang ? null : city.solids.ledge(h.pos.x, h.pos.y, h.pos.z, hang ? -Infinity : b.y + PH.ledgeMin, b.onGround ? PH.reach : PH.airReach);
        if (box) { h.hold = { box }; this.lead = i; app.pulse(ctrl, 0.5, 30); this.sfx.grab(); }
        else { const W = this.sillAt(h.pos); if (W) { h.hold = { sill: W, pulled: 0 }; app.pulse(ctrl, 0.5, 30); this.sfx.grab(); } }
      }
    } else if (sq && !busy && !armed && !h.hold && !this.carry.h[i].item && (!b.onGround || (this.hv[1 - i].hold && this.hv[1 - i].hold.box))) {
      // хват зажат заранее: в прыжке, в полёте и вися на другой руке рука берётся за край, как только до него
      // достала (в прыжке рука проходит мимо края за кадр-другой — нажать вовремя почти невозможно)
      const other = this.hv[1 - i].hold, hang = other && other.box;
      const box = city.solids.ledge(h.pos.x, h.pos.y, h.pos.z, hang ? -Infinity : b.y + PH.ledgeMin, PH.airReach);
      if (box) { h.hold = { box }; this.lead = i; app.pulse(ctrl, 0.5, 30); this.sfx.grab(); }
    }
    if (this.pick && this.pick.i === i) return;      // рука держит отмычку в замке (pickStep)
    const hold = h.hold;
    if (hold && hold.P) {
      const P = hold.P;
      if (!sq || h.pos.distanceTo(P.hw) > 0.55 || city.chunks.get(P.ch.key) !== P.ch) { this.release(i); return; }
      const before = P.t;
      let want = hold.drive.move(h.pos);
      // защёлка: закрытая дверь не шевелится от руки, пока её не потянули или толкнули на LATCH — тогда щелчок
      if (hold.latched) {
        if (Math.abs(want) < LATCH) want = 0;
        else { hold.latched = false; this.sfx.unbolt(); app.pulse(ctrl, 0.6, 30); }
      }
      city.setPart(P, want);
      const moved = Math.abs(P.t - before), unit = P.kind === 'hinge' ? 0.1 : 0.035, sp = moved / unit / Math.max(dt, 1e-3) / 8;
      hold.moved += moved;
      if (hold.moved > unit) {
        hold.moved = 0; this.sfx.creak(P.snd, sp); app.pulse(ctrl, 0.12 + Math.min(0.3, sp * 0.3), 12);
      }
      const lim = Math.abs(want - P.t) > 1e-4;
      if (lim && !hold.lim && moved > 1e-4) { this.sfx.stop(P.snd); app.pulse(ctrl, 0.8, 40); }
      hold.lim = lim;
    } else if (hold && hold.sill) {
      // подоконник выбитого окна: потянуть руку вниз или к себе — и тело перелезает (как Space на экране)
      if (!sq || !this.sillAt(h.pos, 0.35)) { this.release(i); return; }
      const ry = app.rig.rotation.y, c = Math.cos(ry), sn = Math.sin(ry), wx = dx * c + dz * sn, wz = -dx * sn + dz * c;
      const a = this.sillFor(hold.sill);
      hold.pulled += Math.max(0, -dy) + Math.max(0, -(wx * a.nx + wz * a.nz));
      if (hold.pulled > 0.12) { this.release(i); if (this.tryVault(a)) app.pulse(ctrl, 0.7, 50); }
    } else if (hold && hold.box) {
      if (!sq || !hold.box.on) { this.release(i); return; }
      if (!this.hv[this.lead].hold || !this.hv[this.lead].hold.box) this.lead = i;
      if (this.lead === i) {
        // тело идёт против движения руки: рука в осях площадки, поворот площадки переводит её в мир
        const ry = app.rig.rotation.y, c = Math.cos(ry), s = Math.sin(ry);
        this.pull = { x: -(dx * c + dz * s), y: -dy, z: -(-dx * s + dz * c) };
      } else if (!this.pull) this.pull = { x: 0, y: 0, z: 0 };
    } else if (!sq && !busy) {
      // подсказка: что под рукой
      const n = city.near(h.pos), id = n ? (n.P || n.S) : null;
      if (id !== h.near) { h.near = id; if (id) app.pulse(ctrl, 0.15, 10); }
      const hs = n ? null : this.home.pick(null, null, h.pos, (st) => this.labelH(st));
      const tu = n || hs ? null : this.turrets.pick(null, null, h.pos);
      const lv = n || hs || tu ? null : this.leverAt(null, null, h.pos);
      const pw = !n && !hs && !tu && !lv ? this.people.handAt(h.pos) : '';
      h.label = n ? (n.P ? this.labelP(n.P) : this.labelS(n.S)) : hs ? this.labelH(hs) : tu ? this.labelT(tu) : lv ? this.leverLabel(lv) : pw ? `${this.people.folk.met(pw) ? FOLK[pw].name : 'Someone'} — grip to talk` : this.sillAt(h.pos) ? 'The sill — grip and pull to climb out' : this.atForehead(h.pos) && (this.worn.head || this.bag.has('flashlight')) ? `Trigger — ${this.worn.head && WEAR[this.worn.head.id].nv ? 'night vision' : 'light'} on or off` : '';
    }
    // рука показывает на вещь издали: хват — и вещь летит в руку или в сумку (carry.js); рука с оружием — только в сумку
    if (!h.hold) {
      const lab = this.carry.update(i, h, ctrl, dt, !busy && !arms.drawing && !(i === 0 && (arms.vrMag || arms.rack)), !!h.label, app.headPos(_h), app.headYaw(), armed);
      if (lab) h.label = lab;
    } else if (!h.hold.item) this.carry.clear(i);
  }

  release(i) {
    const h = this.hv[i], hold = h.hold, b = this.body;
    // дверь отпустили почти закрытой — сама доходит и встаёт на защёлку
    if (hold && hold.P && hold.P.both && Math.abs(hold.P.t) > 1e-3 && Math.abs(hold.P.t) < LATCH * 1.8) { hold.P.goal = 0; hold.P.latch = true; }
    if (hold && hold.item) { this.carry.letGo(i, h, null, null); return; }      // рука пропала — вещь падает
    h.hold = null;
    if (!hold || !hold.box) return;
    const other = this.hv[1 - i].hold;
    if (other && other.box) return;
    // отпустил у самого верха — тело перелезает через край само
    const box = hold.box, top = box.y1;
    if (b.y > top - 1.15 && b.y < top - 0.02) {
      const cx = Math.max(box.x0, Math.min(box.x1, b.x)), cz = Math.max(box.z0, Math.min(box.z1, b.z));
      let nx = cx - b.x, nz = cz - b.z, l = Math.hypot(nx, nz);
      if (l < 1e-3) { const yaw = this.app.headYaw(); nx = -Math.sin(yaw); nz = -Math.cos(yaw); l = 1; }
      nx /= l; nz /= l;
      const tx = b.x + nx * (l + b.r + 0.12), tz = b.z + nz * (l + b.r + 0.12);
      if (this.city.solids.fits(tx, top, tz, b.r, 1.0)) {
        const H = b.hang;
        H.on = true; H.box = box; H.nx = nx; H.nz = nz; H.top = top;
        H.go = { t: 0, dur: 0.3 + (top - b.y) * 0.25, x0: b.x, y0: b.y, z0: b.z, x1: tx, y1: top, z1: tz, stand: true };
      }
    }
  }

  // ------------------------------------------------------------------ ручки и вещи

  labelP(P) {
    const locked = this.city.locked(P);
    if (P.name === 'service room') return locked ? 'Service room — locked, no power' : 'Service room';
    if (locked && this.pick && this.pick.P === P) return this.pickLine();
    if (P.name === 'apartment') return `Apartment ${P.num}${locked ? ' — locked' : ''}`;
    if (locked) return `${NAMES[P.name] || cap(P.name)} — ${P.lvl === 9 ? 'needs its code' : `locked${LOCKS[P.lvl] ? ` · lock ${'I'.repeat(P.lvl)}` : ''}`}`;
    return NAMES[P.name] || cap(P.name);
  }

  labelS(S) { return this.labelOf(S.item, S.n, this.gunOf(S)); }
  // Подпись вещи. q — её запись; она бывает и у лука, биты, одежды ({ q, wear }), но имя с состоянием — только у огнестрела.
  labelOf(id, n, q) { return `${isNote(id) ? this.noteName(id) : q && WEAPONS[id] && WEAPONS[id].kind === 'gun' ? this.gunLabel(q) : itemName(id)}${n > 1 ? ` ×${n}` : ''}`; }

  // Чьё помещение: имя здания с назначением ('Police station') или ''.
  placeOf(unitKey) { const plan = this.city.town.plan(unitKey.split('/')[0]); return plan && plan.b.use ? USES[plan.b.use].name : ''; }
  // Ключ, записка с кодом, чертёж — как назвать.
  noteName(id) {
    if (isQuest(id)) return QITEMS[id.slice(2)] ? QITEMS[id.slice(2)].name : 'Parcel';
    if (isLetter(id)) return 'A letter';
    if (isPlan(id)) return `Blueprint: ${BLUEPRINTS[id.slice(3)] ? BLUEPRINTS[id.slice(3)].name : '?'}`;
    if (isCode(id)) return `Note: safe code ${codeDigits(id)} — ${this.placeOf(id.slice(5).split('#')[0]) || 'office'}`;
    if (id.endsWith('#store')) return `Key — storeroom, ${this.placeOf(id.slice(4).split('#')[0]) || 'shop'}`;
    return 'Key';
  }
  gotNote(id) {
    if (isQuest(id)) { const q = QITEMS[id.slice(2)]; this.sfx.done(); this.hud.toast(`${q.name}. ${q.about}`, 6); this.ui.dirty = true; return; }
    if (isLetter(id)) {
      const L = this.letter(id);
      if (!L) return;
      if (!this.people.s.log.includes(id)) this.people.s.log.push(id);
      this.hud.card({ title: L.name, color: '#e9e2a8', rows: wrapRows(L.text, 58), foot: L.to ? 'Marked on the map · QUEST keeps the letter' : 'QUEST keeps the letter' }, 11);
      this.dirty = true; this.ui.dirty = true; return;
    }
    if (isPlan(id)) { const bp = id.slice(3), list = RECIPES_BY_BP(bp); this.sfx.done(); this.hud.toast(`Blueprint: ${BLUEPRINTS[bp].name}. Now you can make: ${list} (CRAFT).`, 7); }
    else if (isCode(id)) this.hud.toast(`A note with a code: ${codeDigits(id)}. The safe is in this building.`, 6);
    else if (id.endsWith('#store')) this.hud.toast(`${this.noteName(id)}. The steel door in this building.`, 5);
    else this.hud.toast('A key', 1.5);      // номер квартиры не нужен: подходящая дверь откроется сама
    this.ui.dirty = true;
  }

  // Ствол в этом месте мира: у лежащего после игрока — свой экземпляр; у найденного — бросок по зерну, месту и
  // номеру (перезагрузка его не меняет). Чем дальше район и крепче замок, тем выше шанс грейда.
  gunOf(S) {
    const w = WEAPONS[S.item];
    if (!w) return isWear(S.item) ? S.gun || null : null;      // у одежды, брони и рюкзаков — { q, wear }
    if (S.gun) return S.gun;      // у самодельного — { q, wear }, если его уже кто-то держал (выброшено, выложено)
    if (w.kind !== 'gun') return null;
    if (S.rolled) return S.rolled;
    const key = S.ch.key, plan = S.ch.unit ? this.city.town.plan(key.split('/')[0]) : null, unit = plan ? plan.byKey.get(key) : null;
    let u = (plan ? plan.b.zone || 0 : 0) * DISTRICT_U;
    if (unit && unit.use && S.tag === 'safe' && SAFES[unit.use]) u += SAFES[unit.use].u; else if (unit && unit.use) u += 0.08;
    const q = rollGun(S.item, hash(this.seed, hashStr(`${key}|${S.id}`)), 0, u);
    if (S.tag === 'cache') { q.w = Math.min(q.w, Math.round(maxShots(q) * 0.35)); q.f = Math.min(q.f, 0.25); }      // первый пистолет — в приличном виде
    return (S.rolled = q);
  }
  gunLabel(q) { return `${gunName(q)} · ${Math.round(gunCond(q) * 100)}%`; }
  // Оружие встало на место: у огнестрела — карточка находки на всё табло.
  gotWeapon(id, slot, q = null) {
    const st = this.arms.st[slot];
    this.sfx.pick();
    if (WEAPONS[id].kind === 'gun' && st) {
      const card = gunCard(st);
      this.hud.card({ ...card, foot: `slot ${slot + 1} · GEAR in the menu: clean, repair, fit` }, st.g >= 2 ? 9 : 6);
      if (st.g >= 2) this.sfx.done();
      if (!this.save.toldGun) { this.save.toldGun = 1; this.hud.toast('Firearms are only found, never made. Each has a grade, wears with every shot and fouls: clean it with cloth, repair it with parts stripped from other guns.', 10); }
    } else this.hud.toast(`${ITEMS[id].name} — slot ${slot + 1}`, 3);
    this.ui.dirty = true; this.dirty = true;
  }

  // Счётчик ветки навыков; новая ступень — сообщение.
  perk(branch, n = 1) {
    const p = this.save.perks, was = tierOf(branch, p[branch] || 0);
    p[branch] = (p[branch] || 0) + n;
    const now = tierOf(branch, p[branch]);
    if (now > was) { const t = PERKS[branch].tiers[now - 1]; this.mods = perkMods(p); this.sfx.done(); this.hud.toast(`${PERKS[branch].name}: ${t[0]} — ${t[1].toLowerCase()}`, 7); this.ui.dirty = true; }
    this.dirty = true;
  }

  // Можно ли двигать часть. Запертая дверь отпирается, если ключ в связке (сейф — если есть записка с кодом);
  // иначе — стук замка и подсказка. С отмычками в сумке рука на замке начинает его вскрывать (i — какая рука).
  tryPart(P, ctrl = null, i = -1) {
    if (!this.city.locked(P)) return true;
    if (P.lvl === 8) { this.sfx.locked(); this.hud.toast('An electric lock without power. The breaker is on the platform across the tracks, at the far end.', 5); return false; }
    const safe = P.lvl === 9, store = !safe && P.lock.endsWith('#store');
    if (this.bag.keys.has(P.lock)) {
      this.city.unlock(P);
      this.sfx.unbolt();
      this.hud.toast(safe ? `Code ${codeDigits(P.lock)} — the safe opens` : store ? 'Storeroom unlocked' : `Unlocked apartment ${P.num}`);
      return true;
    }
    if (this.pick && this.pick.P === P) { if (i < 0) this.pickSet(); return false; }
    this.sfx.locked();
    if (ctrl) this.app.pulse(ctrl, 0.7, 60);
    const L = LOCKS[safe ? 0 : P.lvl || 1], crow = this.bag.count('crowbar') > 0;
    if (L && this.bag.count('picks') > 0) { this.pickStart(P, i, ctrl); return false; }
    this.hud.toast(safe ? 'A safe. Its code is on a note somewhere in this building — on a desk, in a drawer.'
      : store ? `Locked. The key hangs in the other room of this building${L.pry && crow ? '; a crowbar would take it, loudly' : L.pry ? '; a crowbar or lockpicks would do too' : '. Lockpicks would do too; a crowbar will not'}.`
        : `Locked. The key is in this entrance: under a mat, in a mailbox or at a neighbour’s${crow ? ' — or use the crowbar, loudly' : ''}.`, 5);
    const uk = P.lock.slice(4);
    if (!safe && !store && !this.tried.has(uk)) { this.tried.add(uk); this.dirty = true; }
    return false;
  }

  // ------------------------------------------------------------------ отмычка и лом

  // Отмычка. У замка несколько штифтов; у каждого своё место (pinAngle). В шлеме рука на замке медленно
  // поворачивается в запястье: чем ближе к штифту, тем чаще и сильнее отдаёт в ладонь; курок ставит штифт.
  // На экране метка ходит сама: F — когда она на штифте. Над замком висит шкала (drawPick): где рука уже побывала,
  // там видно, холодно или горячо; под ней — штифты и сама отмычка. Каждый промах гнёт её (this.pickBend, 0…1),
  // согнутая до конца — ломается. Шума нет.
  pickStart(P, i, ctrl) {
    const lvl = P.lvl || 1, mem = this.pickMem && this.pickMem.id === P.lock ? this.pickMem.k : 0;
    this.pick = { P, i, k: mem, lvl, a: 0, t: 0, base: null, tick: 0, in: false, near: 0, heat: new Uint8Array(PICK_N), was: 0 };
    this.sfx.key();
    if (!this.save.toldPick) { this.save.toldPick = 1; this.hud.toast(i >= 0 ? 'Lockpick: hold the grip on the lock and roll your wrist slowly, left and right. The dial turns from blue to green over the pin — pull the trigger on green. A miss bends the pick.' : 'Lockpick: press F when the mark stands on the pin.', 9); }
  }
  pickEnd() { if (this.pick) this.pickMem = { id: this.pick.P.lock, k: this.pick.k }; this.pick = null; }
  pickWin() { const p = this.pick; return LOCKS[p.lvl].win * this.mods.win / 2; }
  pickLine() {
    const p = this.pick, L = LOCKS[p.lvl], n = 25, pos = (a) => Math.round((a / PICK.sweep + 1) / 2 * (n - 1));
    if (p.i >= 0) return `Pin ${p.k + 1} of ${L.pins} — ${p.in ? 'HERE: pull the trigger' : p.near > 0.5 ? 'hot, a little further' : p.near > 0 ? 'warmer' : 'cold: roll your wrist'} · picks ${this.bag.count('picks')}`;
    const bar = Array.from({ length: n }, (_, j) => (j === pos(p.a) ? '▮' : j === pos(pinAngle(p.P.lock, p.k)) ? '◇' : '·')).join('');
    return `Pin ${p.k + 1}/${L.pins}  ${bar}  F`;
  }
  // Поставить штифт: попал — следующий, последний — замок открыт.
  pickSet() {
    const p = this.pick, L = LOCKS[p.lvl], ctrl = p.i >= 0 ? this.hv[p.i].ctrl : null;
    if (Math.abs(p.a - pinAngle(p.P.lock, p.k)) <= this.pickWin()) {
      p.k++; p.heat.fill(0); p.in = false; p.near = 0; this.sfx.click(); if (ctrl) this.app.pulse(ctrl, 1, 60);
      if (p.k >= L.pins) {
        this.city.unlock(p.P); this.sfx.unbolt(); this.pick = null; this.pickMem = null;
        this.hud.toast('The lock gives — and nobody heard', 4); this.perk('shadow'); this.dirty = true;
      }
      return;
    }
    this.sfx.locked(); if (ctrl) this.app.pulse(ctrl, 0.5, 90);
    this.pickBend = (this.pickBend || 0) + PICK.bend * this.mods.snap;
    if (this.pickBend > 0.999) {
      this.pickBend = 0;
      this.bag.take('picks', 1); if (p.k) { p.k--; p.heat.fill(0); }
      const left = this.bag.count('picks');
      this.sfx.crack(); if (ctrl) this.app.pulse(ctrl, 1, 150);
      this.hud.toast(left ? `The pick snapped${p.k ? ' and a pin slipped back' : ''} — ${left} left` : 'The last pick snapped. A workbench makes more.', 4);
      if (!left) this.pickEnd();
    } else this.hud.toast(`Missed the pin — the pick bends (${Math.ceil((1 - this.pickBend) / (PICK.bend * this.mods.snap) - 0.001)} more and it snaps)`, 2.5);
  }
  pickStep(dt, vr) {
    const p = this.pick;
    if (!p) return;
    const P = p.P, b = this.body;
    if (!this.city.locked(P) || this.city.chunks.get(P.ch.key) !== P.ch || this.ui.open) { this.pickEnd(); return; }
    if (p.i >= 0) {
      const h = this.hv[p.i];
      if (!vr || !h.ctrl || !h.sq || h.pos.distanceTo(P.hw) > 0.4) { this.pickEnd(); return; }
      // поворот кисти: на сколько градусов ось «вправо» контроллера повернулась вокруг руки с начала, + — против часовой.
      // Считается от того, как рука взялась: иначе у повёрнутой с самого начала кисти до части штифтов было не достать
      h.ctrl.getWorldQuaternion(_q); _p2.set(1, 0, 0).applyQuaternion(_q);
      if (p.base === null) p.base = { r: _p2.clone(), u: new THREE.Vector3(0, 1, 0).applyQuaternion(_q) };
      p.a = Math.max(-PICK.sweep, Math.min(PICK.sweep, Math.atan2(_p2.dot(p.base.u), _p2.dot(p.base.r)) * 180 / Math.PI * 1.25));
      const d = Math.abs(p.a - pinAngle(P.lock, p.k)), win = this.pickWin(), near = p.near = Math.max(0, 1 - d / (win * 5));
      { const cell = (a) => Math.max(0, Math.min(PICK_N - 1, Math.floor((a / PICK.sweep + 1) / 2 * PICK_N))), a = cell(p.was), b = cell(p.a); for (let j = Math.min(a, b); j <= Math.max(a, b); j++) p.heat[j] = 1; p.was = p.a; }
      // отдача: над штифтом — ровная и сильная, рядом — редкие щелчки, тем чаще, чем ближе
      if (d <= win) { this.app.pulse(h.ctrl, 0.75, 30); if (!p.in) { p.in = true; this.sfx.creak('metal', 0.3); } }
      else { p.in = false; if (near > 0 && (p.tick -= dt) <= 0) { p.tick = 0.34 - 0.28 * near; this.app.pulse(h.ctrl, 0.12 + 0.3 * near, 12); } }
      h.label = this.pickLine();
      if (h.trigDown) this.pickSet();
    } else {
      if (vr || Math.hypot(P.hw.x - b.x, P.hw.z - b.z) > 2.4 || !this.target || this.target.P !== P) { this.pickEnd(); return; }
      p.t += dt;
      p.a = Math.sin(p.t * (1.1 + 0.25 * p.lvl)) * PICK.sweep;
    }
  }

  // Шкала отмычки над замком — из светящихся коробок, без холста: перерисовывать нечего. Сверху — дуга поворота кисти:
  // серое — там ещё не были, синее — холодно, жёлтое — горячо, зелёное — штифт. Ниже — штифты (вставшие подняты и
  // зелёные), под ними — отмычка: чем короче и краснее, тем ближе поломка; точки — сколько их ещё.
  drawPick() {
    const p = this.pick, glow = this.dial;
    if (!p && !glow.n) return;
    glow.begin();
    if (!p) { glow.end(); return; }
    const hw = p.P.hw, L = LOCKS[p.lvl], win = this.pickWin(), pin = pinAngle(p.P.lock, p.k);
    this.app.camera.getWorldPosition(_o);
    _d.copy(_o).sub(hw);
    const dist = _d.length() || 1, s = Math.max(0.07, Math.min(0.24, dist * 0.15));
    _d.divideScalar(dist);
    _p2.copy(hw).addScaledVector(_d, Math.min(0.2, dist * 0.3)); _p2.y += s * 1.9;
    _m.lookAt(_o, _p2, _one.set(0, 1, 0)).setPosition(_p2); _one.set(1, 1, 1);
    const e = _m.elements, q = (x, y, w, h, r, g, b, z = 0) => glow.put(e, x * s, y * s, z * s, w * s, h * s, 0.02 * s, r, g, b);
    q(0, 0.1, 2.7, 2.5, 0.012, 0.016, 0.022, -0.06);
    for (let j = 0; j < PICK_N; j++) {
      const a = ((j + 0.5) / PICK_N * 2 - 1) * PICK.sweep, t = a * Math.PI / 180, d = Math.abs(a - pin), seen = p.i < 0 || p.heat[j], half = PICK.sweep / PICK_N;
      const hot = Math.max(0, 1 - d / (win * 5)), on = d <= Math.max(win, half);
      const [r, g, b] = !seen ? [0.09, 0.1, 0.12] : on ? [0.1, 0.9, 0.25] : hot > 0 ? [0.25 + 0.75 * hot, 0.25 + 0.3 * hot, 0.35 * (1 - hot)] : [0.05, 0.14, 0.4];
      const k = on && seen ? 0.17 : 0.11;
      q(-Math.sin(t) * 1.05, Math.cos(t) * 1.05 - 0.05, k, k, r, g, b);
    }
    // стрелка: где рука сейчас
    const t = p.a * Math.PI / 180, nr = p.in ? [0.2, 1, 0.35] : [1, 1, 1];
    for (let j = 1; j <= 7; j++) q(-Math.sin(t) * j * 0.125, Math.cos(t) * j * 0.125 - 0.05, 0.05, 0.05, nr[0], nr[1], nr[2], 0.03);
    // штифты
    for (let j = 0; j < L.pins; j++) {
      const x = (j - (L.pins - 1) / 2) * 0.32, set = j < p.k, cur = j === p.k, bl = 0.6 + 0.4 * Math.sin(this.time * 7);
      q(x, -0.5, 0.2, 0.42, 0.05, 0.06, 0.07, -0.02);
      q(x, set ? -0.4 : -0.6, 0.13, 0.2, set ? 0.1 : cur ? bl : 0.22, set ? 0.8 : cur ? 0.7 * bl : 0.24, set ? 0.22 : cur ? 0.15 : 0.27);
    }
    // отмычка и запас
    const left = Math.max(0.04, 1 - (this.pickBend || 0));
    q(0, -0.88, 1.7, 0.09, 0.05, 0.06, 0.07, -0.02);
    q(-0.85 + 0.85 * left, -0.88, 1.7 * left, 0.06, left > 0.7 ? 0.6 : 1, left > 0.7 ? 0.65 : left > 0.35 ? 0.5 : 0.12, left > 0.7 ? 0.7 : 0.08);
    const n = Math.min(12, this.bag.count('picks'));
    for (let j = 0; j < n; j++) q((j - (n - 1) / 2) * 0.13, -1.04, 0.07, 0.07, 0.6, 0.65, 0.7);
    glow.end();
  }

  // Лом на запертой двери: шумно, но ключа не надо. Замок третьего уровня и сейф лом не берёт.
  pryLock(tool, o, d, tip) {
    let P = null;
    if (tip) { for (const ch of this.city.chunks.values()) for (const q of ch.parts) if (q.lock && this.city.locked(q) && q.hw && q.hw.distanceTo(tip) < 0.5) P = q; }
    else if (this.target && this.target.P && this.city.locked(this.target.P)) P = this.target.P;
    if (!P) return false;
    if (P.lvl === 8) { this.sfx.clang(0.8); this.hud.toast('An electric lock: give the station power, and it opens', 3); return true; }
    const safe = P.lvl === 9, L = LOCKS[safe ? 0 : P.lvl || 1];
    if (tool !== 'crowbar') { this.hud.toast('A hammer will not open it — a crowbar might', 3); this.sfx.thud(0.6); return true; }
    if (safe || !L || !L.pry) { this.sfx.clang(0.8); this.noise(P.hw.x, P.hw.y, P.hw.z, PICK.pryNoise, 'impact'); this.hud.toast(safe ? 'The safe does not care about a crowbar — it needs its code' : 'This lock is too good for a crowbar: the key or lockpicks', 4); return true; }
    if (!this.pryL || this.pryL.id !== P.lock) this.pryL = { id: P.lock, n: 0 };
    this.pryL.n++;
    this.sfx.crack(); this.fx.burst(P.hw, 0xc9a070, 8, 2.5, 0.4);
    this.noise(P.hw.x, P.hw.y, P.hw.z, PICK.pryNoise, 'impact');
    this.needs.blow(); this.toolWear(tool);
    if (this.pryL.n >= L.pry) { this.city.unlock(P); this.pryL = null; this.sfx.unbolt(); this.hud.toast('The door gives. The whole street heard it.', 4); this.dirty = true; }
    else this.hud.toast(`Prying: ${this.pryL.n} / ${L.pry}`, 1.5);
    return true;
  }

  takeSpot(S, ctrl = null) {
    const id = S.item;
    if (WEAPONS[id]) {
      // оружие — не в сумку, а на своё место
      const q = this.gunOf(S), slot = this.arms.give(id, q);
      if (slot < 0) {
        // места под оружие заняты — в рюкзак, одной клеткой, со своим состоянием
        if (this.bag.putWeapon(id, q) < 0) { this.sfx.full(); this.hud.toast('No free weapon place and no room in the bag', 4); return; }
        this.sfx.pick(); this.hud.toast(`${ITEMS[id].name} — in the bag (weapon places are full)`, 3);
      } else this.gotWeapon(id, slot, q);
      this.city.take(S);
      if (ctrl) this.app.pulse(ctrl, 0.5, 30);
      return;
    }
    if (isWear(id)) {
      // надеваемое — клеткой со своим грейдом и износом
      if (this.bag.putWeapon(id, S.gun || { q: 0, wear: 0 }) < 0) { this.sfx.full(); this.hud.toast('The bag is full'); return; }
      this.bag.seen.add(id); this.sfx.pick(); this.hud.toast(`${S.gun && S.gun.q ? `${GRADES[S.gun.q].name} ` : ''}${ITEMS[id].name} — in the bag (GEAR: put it on)`, 3);
      this.city.take(S); if (ctrl) this.app.pulse(ctrl, 0.35, 20); this.dirty = true;
      return;
    }
    const got = this.bag.add(id, S.n);
    if (!got) { this.sfx.full(); this.hud.toast(isNote(id) ? 'You already have this' : 'The bag is full'); return; }
    if (isNote(id)) { this.sfx.key(); this.gotNote(id); }
    else { this.sfx.pick(); this.hud.toast(`+${got} ${ITEMS[id].name}${got < S.n ? ' — the rest does not fit' : ''}`); }
    if (got < S.n) this.city.leave(S, S.n - got); else this.city.take(S);
    if (ctrl) this.app.pulse(ctrl, 0.35, 20);
    this.dirty = true;
  }

  // Действие на экране: то, что под прицелом. Дверь или ящик едет сам.
  interact() {
    if (!this.ready) return;
    if (this.ui.open) { this.uiClick = true; return; }
    const t = this.target;
    if (!t) { this.tryVault(); return; }      // у выбитого окна F — то же, что Space: перелезть
    if (t.N) { this.people.talk(t.N); return; }
    if (t.H) { this.useStruct(t.H); return; }
    if (t.T) { this.useTurret(t.T); return; }
    if (t.M) { this.useLever(t.M); return; }
    if (t.S) { this.takeSpot(t.S); return; }
    const P = t.P;
    if (!this.tryPart(P)) return;
    P.goal = Math.abs(P.t) > Math.abs(P.max) * 0.5 ? 0 : P.max;
    for (let i = 0; i < 3; i++) setTimeout(() => this.sfx.creak(P.snd, 0.8), i * 90);
  }

  aim() {
    const cam = this.app.camera;
    cam.getWorldPosition(_p);
    _d.set(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(_q));
    if (this.ui.open) { this.ui.point(_p, _d, !!this.uiClick, this.mouse.held || this.keys.has('KeyF')); this.uiClick = false; this.target = null; return; }
    const hm = this.home;
    if (hm.project) { const gh = hm.ghost; this.target = null; this.hud.hint(gh ? (gh.ok ? `${BUILD[gh.kind].name} — click to place · X to cancel` : gh.why) : ''); return; }
    if (this.det) { this.target = null; this.hud.hint('Detonator — click to set off every charge · X to put it away'); return; }
    let t = this.target = this.city.pick(_p, _d);
    if (!t) { const st = hm.pick(_p, _d, null, (x) => this.labelH(x)); if (st) t = this.target = { H: st }; }
    if (!t) { const M = this.leverAt(_p, _d); if (M) { this.target = { M }; this.hud.hint(`${this.leverLabel(M)} · F`); return; } }
    if (!t) { const tu = this.turrets.pick(_p, _d); if (tu) { this.target = { T: tu }; this.hud.hint(`${this.labelT(tu)} · F to load`); return; } }
    if (!t) { const who = this.people.aimAt(_p, _d); if (who) { this.target = { N: who }; this.hud.hint(`${this.people.folk.met(who) ? FOLK[who].name : 'Someone'} — F to talk`); return; } }
    if (!t && this.arms.sel === 7) { const f = this.furnAt(_p, _d, null); if (f && DISMANTLE[f.id]) { this.hud.hint(`${NAMES[f.id] || cap(f.id)} — take apart: ${this.pry && this.pry.idx === f.idx ? this.pry.n : 0} / ${DISMANTLE[f.id].blows * PRY[this.arms.toolId].blows} blows`); return; } }
    const b = this.body;
    this.hud.hint(t ? (t.H ? this.labelH(t.H) : t.P ? this.labelP(t.P) : this.labelS(t.S)) : b.hang.on && !b.hang.go ? 'W — climb over · A / D — along the edge · C — let go' : this.windowHint());
  }

  // ------------------------------------------------------------------ планшет, фонарь, сумка

  // Закрыть меню, не трогая начатый проект постройки (toggleMenu его отменяет: X с проектом в руках — отмена).
  closeMenu() { if (this.ui.open) { this.ui.show(false); this.sfx.click(); } }

  toggleMenu() {
    if (this.home.project) { this.home.cancel(); this.hud.toast('Cancelled'); return; }
    const on = !this.ui.open;
    this.ui.show(on);
    this.sfx.click();
    if (!on) return;
    const cam = this.app.camera;
    cam.getWorldPosition(_h);
    // в шлеме меню встаёт перед игроком и остаётся в мире: к нему тянутся лучи обеих рук, от него можно отойти;
    // на экране — туда, куда игрок смотрит (сильно вниз и вверх — не дальше половины пути)
    const vr = this.app.state.mode === 'vr';
    const s = vr ? this.menuSpot(_h, this.app.headYaw(), 0, -0.12, MENU_D, MENU_K) : this.menuSpot(_h, this.look.yaw, Math.max(-0.6, Math.min(0.6, this.look.pitch)), 0, 0.62, 1);
    this.ui.place(_p.set(s.x, s.y, s.z), _h, s.k, s.top);
  }

  // Где встать меню, чтобы его не резали стены и мебель. Пробуются направления вокруг взгляда (прямо — лучше
  // всего); для каждого — лучи от глаз к девяти точкам полотна: насколько оно может подойти, прежде чем упрётся.
  // Меню ставится в лучшую сторону и не дальше преграды; ближе — во столько же раз мельче, чтобы на глаз было
  // того же размера. Если и так ближе 0,35 м — рисуется поверх всего.
  menuSpot(eye, yaw, pitch, drop, D, K) {
    const sol = this.city.solids, [pw, ph] = this.ui.size, hw = pw * K / 2 * 0.96, hh = ph * K / 2 * 0.96, MIN = 0.35;
    let best = null;
    for (const da of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
      const a = yaw + da, cp = Math.cos(pitch), fx = -Math.sin(a) * cp, fy = Math.sin(pitch), fz = -Math.cos(a) * cp, rx = Math.cos(a), rz = -Math.sin(a);
      // вверх полотна — перпендикулярно взгляду
      const ux = -Math.sin(a) * -fy, uy = cp, uz = -Math.cos(a) * -fy;
      let f = 1;
      for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) {
        const px = fx * D + rx * hw * u + ux * hh * v, py = fy * D + drop + uy * hh * v, pz = fz * D + rz * hw * u + uz * hh * v, L = Math.hypot(px, py, pz);
        const t = sol.ray(eye.x, eye.y, eye.z, px / L, py / L, pz / L, L + 0.1);
        f = Math.min(f, (t - 0.06) / L);
      }
      const score = Math.min(f, 1) - Math.abs(da) * 0.12;
      if (!best || score > best.score) best = { score, f, a, fx, fy, fz };
      if (f >= 1 && da === 0) break;
    }
    const d = Math.max(MIN, Math.min(1, best.f) * D), k = K * d / D;
    return { x: eye.x + best.fx * d, y: eye.y + best.fy * d + drop * d / D, z: eye.z + best.fz * d, k, top: best.f * D < MIN };
  }

  // Меню в шлеме закрывается само, когда игрок от него ушёл.
  menuStep(vr) {
    if (!this.ui.open || !vr) return;
    this.app.headPos(_h);
    if (this.ui.p.mesh.position.distanceTo(_h) > 3) { this.ui.show(false); this.beam = null; }
  }

  // Свет: с ПНВ на голове — включить или выключить ПНВ; иначе фонарь (налобный — от головы, руки свободны).
  toggleLamp() {
    const H = this.worn.head && WEAR[this.worn.head.id];
    if (H && H.nv) { this.nv = !this.nv; this.lamp = false; this.sfx.lamp(); this.hud.toast(this.nv ? 'Night vision on' : 'Night vision off', 1.5); this.dirty = true; return; }
    if (!this.bag.has('flashlight') && !this.headLamp()) { this.hud.toast('No flashlight. Cars and hallway cabinets are worth a look.'); this.lamp = false; return; }
    this.lamp = !this.lamp;
    this.sfx.lamp();
    this.dirty = true;
  }
  // ПНВ: зелёная пелена у глаз — красит и то, что рисуется не городским материалом (машины, вещи, руки).
  nvGlass(on) {
    if (!on && !this.nvMesh) return;
    if (!this.nvMesh) {
      this.nvMesh = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 10), new THREE.MeshBasicMaterial({ color: 0x06240a, blending: THREE.AdditiveBlending, transparent: true, side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
      this.nvMesh.renderOrder = 998; this.nvMesh.frustumCulled = false;
      this.app.camera.add(this.nvMesh);
    }
    this.nvMesh.visible = on;
  }
  headLamp() { return !!(this.worn.head && WEAR[this.worn.head.id].light); }
  wearSlow() { const v = this.worn.body; return v && WEAR[v.id].slow ? WEAR[v.id].slow : 1; }

  lampStep(vr) {
    const city = this.city, app = this.app;
    const head = this.headLamp();
    if (this.lamp && !this.bag.has('flashlight') && !head) this.lamp = false;
    if (this.nv && !(this.worn.head && WEAR[this.worn.head.id].nv)) this.nv = false;
    city.lampOn = this.lamp; city.nvOn = this.nv;
    this.mat.nv(this.nv ? 1 : 0); this.nvGlass(this.nv);
    if (this.lamp && head) {
      // налобный: чуть выше глаз, туда, куда смотришь
      const cam = app.camera;
      cam.getWorldQuaternion(_q);
      cam.getWorldPosition(city.lampPos).add(_d.set(0, 0.08, -0.05).applyQuaternion(_q));
      city.lampDir.set(0, -0.06, -1).normalize().applyQuaternion(_q);
    } else if (this.lamp) {
      const L = vr ? app.hand('left') : null;
      if (L) { L.getWorldPosition(city.lampPos); city.lampDir.set(0, 0, -1).applyQuaternion(L.getWorldQuaternion(_q)); }
      else {
        const cam = app.camera;
        cam.getWorldQuaternion(_q);
        cam.getWorldPosition(city.lampPos).add(_d.set(0.22, -0.2, 0).applyQuaternion(_q));
        city.lampDir.set(0, 0, -1).applyQuaternion(_q);
      }
    }
    this.mat.lamp(this.lamp ? 1 : 0, city.lampPos, city.lampDir);
  }

  // Выбросить n штук из клетки: вещь ложится на пол перед игроком и остаётся там.
  dropCell(i, n) {
    const got = this.bag.takeAt(i, n);
    if (!got) return;
    const b = this.body, yaw = this.yaw(), s = this.city.solids;
    let x = b.x - Math.sin(yaw) * 0.45 + (Math.random() - 0.5) * 0.2, z = b.z - Math.cos(yaw) * 0.45 + (Math.random() - 0.5) * 0.2;
    if (s.solidAt(x, b.y + 0.3, z)) { x = b.x; z = b.z; }
    this.city.drop(got.id, got.n, x, s.ground(x, b.y, z, 0.1), z, false, got.g);      // оружие — со своим состоянием
    this.sfx.drop();
    this.hud.toast(`Dropped ${got.n} ${ITEMS[got.id].name}`);
    if (!this.bag.cells[i]) this.ui.sel = -1;
  }

  // Уничтожить n штук из клетки i сумки или ящика bag — насовсем: на полу ничего не остаётся.
  destroyCell(bag, i, n = Infinity) {
    const c = bag.cells[i];
    if (!c) return false;
    this.wornGone(bag, i, n);
    const got = bag.takeAt(i, n);
    this.sfx.crack();
    this.hud.toast(`Destroyed: ${got.n > 1 ? `${got.n} ` : ''}${ITEMS[got.id].name}`, 2.5);
    this.handsCheck();
    this.dirty = this.ui.dirty = true;
    return true;
  }
  // Клетка i с инструментом сейчас опустеет: износ в save.wear — у того, что в работе (первый в сумке, а если в
  // сумке нет — первый в ящиках). Уходит он — запасной новый.
  inUse(bag, i) {
    const id = bag.cells[i].id, first = [this.bag, ...this.home.bags()].find((b) => b.count(id) > 0);
    return bag === first && bag.cells.findIndex((x) => x && x.id === id) === i;
  }
  wornGone(bag, i, n) { const c = bag.cells[i]; if (TOOLS[c.id] && n >= c.n && this.inUse(bag, i)) this.save.wear[c.id] = 0; }
  // В руке было то, чего больше нет, — рука пуста.
  handsCheck() { const a = this.arms, id = a.sel === 7 ? a.toolId : a.sel === 5 ? a.throwId : null; if (id && !this.bag.count(id)) a.select(-1); }

  // Что возьмёт разборочный станок — из сумки и ящиков убежища: штучное — строкой на вид, вещи — каждая своей.
  breakList() {
    const out = [], heaps = new Map();
    for (const bag of [this.bag, ...this.home.bags()]) bag.cells.forEach((c, i) => {
      if (!c || !breakable(c.id)) return;
      if (isHeap(c.id)) { const h = heaps.get(c.id); if (h) h.n += c.n; else { const e = { key: c.id, id: c.id, n: c.n, heap: true }; heaps.set(c.id, e); out.push(e); } return; }
      const k = cellCond(c, this, this.inUse(bag, i));
      out.push({ key: `${bag === this.bag ? 'b' : `k${this.home.bags().indexOf(bag)}`}.${i}.${c.id}`, id: c.id, n: c.n, bag, i, c, cond: k === null ? 1 : k, shown: k });
    });
    return out;
  }
  // Что выйдет из n штук записи e списка.
  breakGives(e, n = 1) { return breakdown(e.id, { n, cond: e.cond, g: e.c && e.c.g, parts: this.mods.parts }); }
  breakDown(e, n = 1) {
    const why = !this.home.station('breaker') ? 'You need a breaker within reach' : e.heap && n < lot(e.id) ? `Too few: it takes ${lot(e.id)}` : '';
    if (why) { this.sfx.full(); this.hud.toast(why, 3); return false; }
    if (e.heap ? this.home.have(e.id) < n : e.bag.cells[e.i] !== e.c) return false;      // уже не там
    const out = this.breakGives(e, n), b = this.body;
    if (e.heap) this.home.spend({ [e.id]: n }); else { this.wornGone(e.bag, e.i, 1); e.bag.takeAt(e.i, 1); }
    // в сумку, что не влезло — в ящики, остальное — под ноги
    let floor = 0;
    for (const [id, k] of Object.entries(out)) {
      let left = k;
      for (const bag of [this.bag, ...this.home.bags()]) { if (left <= 0) break; left -= bag.add(id, left); }
      if (left > 0) { floor += left; this.city.drop(id, left, b.x + (Math.random() - 0.5) * 0.5, b.y, b.z + (Math.random() - 0.5) * 0.5); }
    }
    this.sfx.crack(); this.sfx.clank();
    this.hud.toast(`${ITEMS[e.id].name}${n > 1 ? ` ×${n}` : ''} taken apart: ${listOf(out) || 'nothing worth keeping'}${floor ? ' — part of it at your feet, there is no room' : ''}`, 4);
    this.handsCheck();
    this.dirty = this.ui.dirty = true;
    return true;
  }

  // Снять оружие с места i и положить на пол перед собой.
  // Переход в другое своё убежище h (из убежища, где стоишь): мгновенно, но дорога берёт игровое время —
  // TRAVEL часов на метр по прямой (как пешком с обходами), голод и жажда идут, как в пути. Ночью и под
  // взглядом машин — нельзя.
  travelWhy(h) {
    const hm = this.home;
    if (!hm.inside) return 'Only from inside one of your shelters';
    if (h === hm.s) return 'You are here';
    if (this.status.eye) return 'Not while machines are looking for you';
    if (this.carry.held(0) || this.carry.held(1)) return 'Put down what you hold first';
    const c = hm.center(h.key);
    if (!c) return 'The way there is not known';
    const hours = this.travelHours(h);
    if (this.needs.food < hours * NEEDS.food || this.needs.water < hours * NEEDS.water) return 'Too hungry or thirsty for the road — eat and drink first';
    return '';
  }
  travelHours(h) { const c = this.home.center(h.key), b = this.body; return c ? Math.max(0.25, Math.hypot(c.x - b.x, c.z - b.z) * TRAVEL) : 0; }
  travel(h) {
    const why = this.travelWhy(h), hm = this.home, b = this.body;
    if (why) { this.sfx.full(); this.hud.toast(why, 4); return false; }
    const hours = this.travelHours(h), n = hm.list.indexOf(h) + 1;
    this.needs.step(hours, {});
    this.carry.dropAll();
    for (const hd of this.hv) hd.hold = null;
    hm.use(h);
    const p = hm.wake();
    b.place(p.x, p.y, p.z); b.hang.on = false; this.vx = this.vz = 0;
    this.ready = false;
    this.city.settle(p.x, p.y, p.z).then(() => { b.place(p.x, p.y, p.z); this.ready = true; });
    if (this.app.state.mode === 'vr') { this.app.placeHead(b.x, b.z, this.yaw()); this.app.rig.position.y = b.y; }
    this.robots.calm();
    this.fx.flash(0x000000, 1);
    this.city.t = 0;
    this.ui.show(false);
    this.hud.toast(`Shelter ${n}: ${hours < 1 ? `${Math.round(hours * 60)} minutes` : `${hours.toFixed(1)} hours`} on the road. ${clockText(this.needs.t)}.`, 6);
    this.dirty = true;
    this.store(true);
    return true;
  }

  // Сдвиг грейда у сделанного по рецепту r (guns.rollGrade): ступени «Мастера» — по 0,06, наковальня — 0,08.
  craftU(r) { return 0.06 * tierOf('maker', this.save.perks.maker || 0) + (r.at === 'anvil' ? 0.08 : 0); }

  // Оружие из места i — в рюкзак (одна клетка, со всем состоянием).
  bagWeapon(i) {
    const id = this.arms.slots[i];
    if (!id) return false;
    if (this.bag.cells.indexOf(null) < 0) { this.sfx.full(); this.hud.toast('The bag is full'); return false; }
    this.arms.drop(i);
    this.bag.putWeapon(id, this.arms.lastGun);
    this.arms.lastGun = null;
    this.sfx.stow(); this.hud.toast(`${ITEMS[id].name} — in the bag`, 2);
    this.dirty = this.ui.dirty = true;
    return true;
  }
  // Оружие из клетки i рюкзака — на свободное место своего вида; swap — номер занятого места того же вида:
  // то, что в нём, уходит в рюкзак на эту же клетку (обмен).
  unbagWeapon(i, swap = -1) {
    const c = this.bag.cells[i];
    if (!c || !WEAPONS[c.id]) return false;
    const a = this.arms;
    if (swap >= 0 && a.slots[swap] && WEAPONS[a.slots[swap]].slot === WEAPONS[c.id].slot) {
      const old = a.slots[swap], hand = a.sel === swap;
      this.bag.takeAt(i, 1);
      a.drop(swap); this.bag.putWeapon(old, a.lastGun); a.lastGun = null;
      const slot = a.give(c.id, c.g || null);
      if (hand && slot >= 0) a.select(slot);
      this.sfx.equip?.(); this.hud.toast(`${ITEMS[c.id].name} — slot ${slot + 1}; ${ITEMS[old].name} — in the bag`, 3);
      this.dirty = this.ui.dirty = true;
      return true;
    }
    const slot = this.arms.give(c.id, c.g || null);
    if (slot < 0) { this.sfx.full(); this.hud.toast(`No free place for a ${WEAPONS[c.id].slot === 'hand' ? 'handmade weapon' : 'firearm'} — put one in the bag first (GEAR)`, 4); return false; }
    this.bag.takeAt(i, 1); this.sfx.equip?.(); this.hud.toast(`${ITEMS[c.id].name} — slot ${slot + 1}`, 2);
    this.dirty = this.ui.dirty = true;
    return true;
  }

  // Убрать оружие из места i в ящик убежища st — со всем его состоянием (патроны — в сумку).
  storeWeapon(i, st) {
    const cb = this.home.crateBag(st), id = this.arms.slots[i];
    if (!cb || !id) return false;
    if (cb.cells.indexOf(null) < 0) { this.sfx.full(); this.hud.toast('The crate is full'); return false; }
    this.arms.drop(i);
    cb.putWeapon(id, this.arms.lastGun);
    this.arms.lastGun = null;
    this.sfx.stow(); this.hud.toast(`${ITEMS[id].name} — in the crate`, 2);
    this.dirty = this.ui.dirty = true;
    return true;
  }

  dropWeapon(i) {
    const id = this.arms.drop(i);
    if (!id) return;
    const b = this.body, yaw = this.yaw(), s = this.city.solids;
    let x = b.x - Math.sin(yaw) * 0.45, z = b.z - Math.cos(yaw) * 0.45;
    if (s.solidAt(x, b.y + 0.3, z)) { x = b.x; z = b.z; }
    this.city.drop(id, 1, x, s.ground(x, b.y, z, 0.1), z, false, this.arms.lastGun);
    this.arms.lastGun = null;
    this.sfx.drop();
    this.hud.toast(`Dropped ${ITEMS[id].name}`);
  }

  // ------------------------------------------------------------------ камера и отрисовка

  place(vr) {
    const app = this.app, b = this.body, rig = app.rig;
    if (vr) {
      app.headPos(_h);
      if (this.lean) {
        // площадка едет вместе с телом от стика; голова может уйти от тела не дальше LEAN и не сквозь то,
        // что стоит на высоте головы (стена, шкаф в рост) — над столом и тумбой наклониться можно
        rig.position.x += this.carryX; rig.position.z += this.carryZ;
        const ex = _h.x + this.carryX - b.x, ez = _h.z + this.carryZ - b.z, L = Math.hypot(ex, ez);
        if (L > 1e-3) {
          const t = this.city.solids.ray(b.x, b.y + Math.max(0.5, Math.min(2, app.camera.position.y)), b.z, ex / L, 0, ez / L, L + 0.14);
          const allow = Math.max(0, Math.min(LEAN, t - 0.14));
          if (L > allow) { const k = (L - allow) / L; rig.position.x -= ex * k; rig.position.z -= ez * k; }
        }
      } else { rig.position.x += b.x - _h.x; rig.position.z += b.z - _h.z; }
      rig.position.y = b.y;
    } else {
      const hang = b.hang.on, want = hang ? 1.62 : this.keys.has('KeyC') ? 0.98 : 1.62;
      this.eye += (want - this.eye) * 0.25;
      rig.position.set(b.x, b.y, b.z);
      rig.rotation.set(0, this.look.yaw, 0);
      app.camera.position.set(0, this.eye, 0);
      app.camera.rotation.set(this.look.pitch, 0, 0);
    }
    rig.updateMatrixWorld(true);
  }

  draw(vr) {
    const app = this.app, lit = this.lit, city = this.city;
    app.camera.getWorldPosition(_h); app.camera.getWorldDirection(_fw);
    const glow = this.glow, arms = this.arms, w = arms.cur();
    lit.begin(); glow.begin(); this.litFar.begin();
    city.draw(lit, _h.x, _h.y, _h.z, _fw);
    drawRobots(this.robots, lit, glow, this.time, _h, this.light, this.litFar, _fw, city.deep ? -1 : city.metro.size ? 0 : 1);
    this.drawMetro(lit, glow); this.drawSpire(lit, glow);
    this.home.draw(lit, glow, this.light, this.time, this.home.inside && !this.home.safe);
    if (this.deadT <= 0) arms.render(lit, glow, vr, app.camera, this.light);
    this.debris.draw(lit, this.light);
    this.people.draw(lit, glow, this.light, this.time, _h);
    this.sites.draw(lit, this.litFar, glow, this.light, this.time, _h);
    const cr = this.save.crate;
    if (cr) glow.put(IDENT, cr.x, cr.y + 2.6 + Math.sin(this.time * 2) * 0.15, cr.z, 0.12, 0.5, 0.12, 1, 0.3, 0.25, 1.2);      // метка над сумкой
    // цель задания: ромб над местом и столб света над крышами — видно, куда идти
    const tg = this.qTarget;
    if (tg) {
      const d = Math.hypot(tg.x - _h.x, tg.z - _h.z), bob = Math.sin(this.time * 2.4) * 0.12;
      if (d > 2.5) { _m.makeRotationY(this.time * 1.5).multiply(_m3.makeRotationZ(Math.PI / 4)); _m.setPosition(tg.x, tg.y + 2.45 + bob, tg.z); glow.put(_m.elements, 0, 0, 0, 0.2, 0.2, 0.05, 1, 0.82, 0.3, 1.3); }
      if (d > 9) glow.put(IDENT, tg.x, tg.y + 20, tg.z, 0.16, 30, 0.16, 1, 0.82, 0.3, 0.5 + 0.15 * Math.sin(this.time * 3));
    }
    // груз: обломки дрона и, пока не взят, голубой столб света над ними
    const dr = this.save.drop;
    if (dr) {
      const d = Math.hypot(dr.x - _h.x, dr.z - _h.z);
      if (d < 90) { _m.makeRotationY(dr.n * 1.3); _m.setPosition(dr.x, dr.y, dr.z); lit.boxes(_m.elements, WRECKC, this.light(dr.x, dr.y + 0.3, dr.z)); }
      if (!dr.done) {
        if (d > 4) { _m.makeRotationY(this.time * 1.5).multiply(_m3.makeRotationZ(Math.PI / 4)); _m.setPosition(dr.x, dr.y + 2.6 + Math.sin(this.time * 2.4) * 0.12, dr.z); glow.put(_m.elements, 0, 0, 0, 0.22, 0.22, 0.05, 0.45, 0.82, 1, 1.3); }
        if (d > 12) glow.put(IDENT, dr.x, dr.y + 21, dr.z, 0.16, 30, 0.16, 0.45, 0.82, 1, 0.5 + 0.15 * Math.sin(this.time * 3));
      }
    }
    this.gleaners.draw(lit, DENC, _h, _m, this.light);
    if (!city.deep) { this.critters.draw(lit, CRITC, _h, _m, _m3, this.light); this.events.draw(lit, glow, EVC, _h, _m, this.light, this.time); this.hunt.draw(lit, HUNTC, _h, _m, this.light); }
    // ловушки и ловушка, которую сейчас кладут
    this.drawBombs(lit, glow);
    this.drawTurrets(lit, glow);
    for (const t of this.save.traps || []) { if (isBomb(t.k) || Math.hypot(t.x - _h.x, t.z - _h.z) > 40) continue; _m.makeTranslation(t.x, t.y, t.z); lit.boxes(_m.elements, t.k === 'shock' ? SHOCKC : TRAPC, this.light(t.x, t.y + 0.1, t.z)); }
    { const hm = this.home, gh = hm.ghost; if (hm.project && gh && gh.box && isFree(hm.project)) { hm.frame(glow, gh.box, gh.ok ? 0.4 : 1, gh.ok ? 1 : 0.3, gh.ok ? 0.5 : 0.25, 1.1); if (gh.ok && !isBomb(hm.project) && !isTurret(hm.project)) { _m.makeTranslation(gh.x, gh.y, gh.z); lit.boxes(_m.elements, hm.project === 'shock' ? SHOCKC : TRAPC, 0.9); } } }
    if (vr) {
      for (let i = 0; i < 2; i++) {
        const ctrl = app.hand(i ? 'right' : 'left');
        if (!ctrl) continue;
        const grip = app.grips[app.controllers.indexOf(ctrl)], h = this.hv[i];
        const k = city.lampK(h.pos, Math.max(0.2, city.lightAt(h.pos.x, h.pos.y, h.pos.z)));
        const bow = w && w.kind === 'bow' && arms.shown, xload = w && w.kind === 'xbow' && arms.shown && i === 0 && (arms.drawing || arms.nocked), ps = i ? -1 : 1, item = this.carry.held(i);
        const armed = arms.shown && !h.hold && i === arms.handI;
        const lamp = i === 0 && this.lamp && !this.headLamp() && !bow && !item && !(h.hold && h.hold.box) && !arms.vrMag && !xload;
        // кисть рисуется там, где лежит то, что она держит: по оружию, по вещи, по фонарю — а не по контроллеру
        const V = h.vis.copy(grip.matrixWorld).multiply(HAND_FIX);      // кисть наклонена вперёд к контроллеру, как держат его в жизни
        let pose = h.hold ? POSE.fist : h.sq ? POSE.wrap : POSE.relax;
        if (h.hold && h.hold.P && !armed) { this.handleHand(h, h.hold, ps, V); pose = POSE.wrap; }
        if (armed) { V.copy(arms.handM); pose = arms.handPose; }
        else if (i === 0 && arms.shown && arms.support && !h.hold) { V.copy(arms.offM); pose = POSE.wrap; }      // вторая рука на оружии
        else if (xload || (bow && i === 1 && (arms.drawing || arms.nocked))) pose = POSE.pinch;
        else if (item) pose = holdFist(item.id) ? POSE.fist : POSE.cup;
        else if (lamp) {
          // фонарь зажат в кулаке, большой палец — к стеклу; светит туда, куда смотрит контроллер
          V.compose(h.pos, ctrl.getWorldQuaternion(_q), _one).multiply(DOWN); pose = POSE.fist;
          _m.copy(V).multiply(_m3.makeTranslation(ps * 0.03, 0, -0.018)).multiply(UP).multiply(_m4.makeTranslation(0, -0.02, -0.02));
          _m.elements[12] += h.push.x; _m.elements[13] += h.push.y; _m.elements[14] += h.push.z;
          lit.boxes(_m.elements, LAMP, Math.max(k, 0.5));
        } else if (arms.vrMag && i === 0) pose = POSE.fist;
        else if (this.det && i === 1 && !h.hold) { pose = POSE.fist; _m.copy(V).multiply(_m3.makeTranslation(ps * 0.03, 0, -0.018)).multiply(UP); lit.boxes(_m.elements, DETC, Math.max(k, 0.4)); }
        if (!armed && (item || lamp || (arms.vrMag && i === 0))) { const e = V.elements; e[12] += h.push.x; e[13] += h.push.y; e[14] += h.push.z; }
        this.hands[i].draw(lit, V, ps, pose, k);
        if (arms.vrMag && i === 0 && !armed) drawMag(lit, V, k, arms.id(), arms.vrAm);
      }
      this.carry.draw(lit, glow, this.light, [app.hand('left') ? this.hv[0].vis : null, app.hand('right') ? this.hv[1].vis : null], this.time);
      // указка: луч от руки до точки на меню
      if (this.ui.open && this.beam) {
        const h = this.hv[this.beam.i], bx = this.beam.x - h.pos.x, by = this.beam.y - h.pos.y, bz = this.beam.z - h.pos.z, len = Math.hypot(bx, by, bz);
        if (len > 0.05) {
          _d.set(bx / len, by / len, bz / len);
          _m.lookAt(h.pos, _p.set(this.beam.x, this.beam.y, this.beam.z), _one.set(0, 1, 0)); _one.set(1, 1, 1);
          _m.setPosition((h.pos.x + this.beam.x) / 2, (h.pos.y + this.beam.y) / 2, (h.pos.z + this.beam.z) / 2);
          glow.put(_m.elements, 0, 0, 0, 0.004, 0.004, len, 1, 0.82, 0.45, 0.9);
        }
      }
    }
    this.drawPick();
    lit.end(); glow.end(); this.litFar.end();
  }

  // ------------------------------------------------------------------ сохранение

  store(force = false) {
    const b = this.body;
    if (!this.ready) return;
    if (!force && !this.dirty && !this.city.dirty && this.lastPos && Math.hypot(b.x - this.lastPos.x, b.z - this.lastPos.z, b.y - this.lastPos.y) < 0.5) return;
    this.dirty = this.city.dirty = false;
    const s = this.save;
    s.v = 3; s.seed = this.seed; s.bag = this.bag.toJSON(); s.lamp = this.lamp; s.nv = this.nv; s.worn = this.worn; s.tried = [...this.tried];
    s.inHand = [...this.carry.h.filter((q) => q.item).map((q) => q.item), ...this.carry.fly.map((f) => ({ id: f.id, n: f.n, g: f.g }))];
    s.hp = Math.ceil(this.hp); s.arms = this.arms.toJSON(); s.needs = this.needs.toJSON(); s.homes = this.home.list; s.homeKey = this.home.key || ''; s.quest = this.questId;
    // в воздухе и на краю не сохраняемся: игра начнётся с последнего места, где игрок стоял
    if (b.onGround && !b.hang.on && this.deadT <= 0 && this.status.eye < 2) s.pos = this.lastPos = { x: +b.x.toFixed(2), y: +b.y.toFixed(2), z: +b.z.toFixed(2), yaw: +this.yaw().toFixed(2) };
    this.onSave?.(s);
  }

  // Редкие проверки: метка сумки исчезает, когда её разобрали; убитые машины — в сохранение.
  slow() {
    const cr = this.save.crate, b = this.body;
    if (cr && !this.city.loose.spots.some((S) => S.crate)) { this.save.crate = null; this.dirty = true; this.hud.toast('Bag recovered'); }
    if (this.robots.kills !== this.killsSaved) { this.killsSaved = this.robots.kills; this.dirty = true; }
    // ветер: на улице слышен в полную силу, в доме — глухо
    { const w = this.city.where(b.x, b.y + 1, b.z); const in_ = !!w || b.y < UNDER; this.outside = !in_; this.sfx.air(in_ ? 0 : 1); this.sfx.rain(b.y < -4 ? 0 : this.weather.k.rain, in_ ? 0 : 1); }
    this.weatherStep();
    this.gleaners.slow();
    this.metro.slow(); this.hunt.slow(); this.lookout.slow();
    if (b.y > UNDER) { this.critters.slow(); this.events.slow(); this.placeStep(); }
    // дошёл до отмеченного дома и взял тайник
    if (!this.save.cache && this.arms.slots.includes('pistol')) { this.save.cache = 1; this.dirty = true; this.hud.toast('You have a pistol. Every shot is heard three blocks away — keep it for when there is no other way.', 8); }
    // убежище и задание
    const hm = this.home, nd = this.needs, n = hm.nums;
    hm.update();
    const q = this.quest = currentQuest(this.qState = {
      visited: Object.keys(this.save.city.seen).length, hammer: this.bag.count('hammer') > 0, home: !!hm.s, threats: n ? n.threats : 0, open: n ? n.open : 0,
      shields: n ? n.shields : 0, door: !!n && n.door, bed: !!n && n.bed, slept: hm.s ? hm.s.slept : (this.save.slept || 0), bench: hm.has('bench'),
    });
    const qid = q ? q.id : 'done';
    if (qid !== this.questId) {
      if (this.questId) { this.sfx.done(); this.hud.toast(q ? `Done. Next: ${q.text.toLowerCase()}` : `You have a home that holds. A cache with a pistol is marked on the map${this.cachePos && this.cachePos.num ? `: apartment ${this.cachePos.num}, floor ${this.cachePos.f + 1}` : ''}.`, 7); }
      this.questId = qid; this.dirty = true; this.hintT = 0;
    }
    // подсказка к заданию: при смене задания и потом изредка, пока оно не сделано
    if (q && this.deadT <= 0 && !this.ui.open && (this.hintT -= 0.5) <= 0) { this.hintT = 150; this.hud.toast(q.hint, 11); }
    this.zoneStep();
    this.smogStep(0.5);
    this.node.step(0.5);
    this.qTarget = this.questTarget();
    this.hereStep();
    this.dropStep();
    this.people.slow();
    this.sites.slow();
    // шкалы: предупреждение, когда мало
    for (const [k, text] of [['food', 'You are hungry: with nothing left you cannot run'], ['water', 'You are thirsty: with nothing left you cannot run'], ['energy', 'You are worn out — sleep']]) {
      if (nd[k] < 20 && !this.warn[k]) { this.warn[k] = true; this.hud.toast(`${text}${k !== 'energy' && nd.best((id) => this.bag.count(id)) ? ' — N or the wheel' : ''}`, 4); } else if (nd[k] > 30) this.warn[k] = false;
    }
    const night = this.city.day < 0.5;
    if (this.wasNight !== null && night !== this.wasNight) this.hud.toast(night ? (hm.s ? 'Night. Time to be home.' : 'Night. You have nowhere safe to sleep.') : 'Morning.', 5);
    this.wasNight = night;
    if (Math.abs(nd.t - (this.savedT || 0)) > 0.2) { this.savedT = nd.t; this.dirty = true; }
  }

  // Погода сменилась — строка на табло, в первый раз с тем, что это даёт; с радио утром — прогноз на день.
  weatherStep() {
    const k = this.weather.k.kind, s = this.save, nd = this.needs, told = s.toldWx = s.toldWx || {};
    if (this.wxKind !== null && k !== this.wxKind && this.deadT <= 0) {
      const text = {
        rain: ['Rain: it drowns your steps and fills a rain collector four times faster.', 'Rain'], fog: ['Fog. Machines see half as far — and so do you.', 'Fog is coming down'],
        storm: ['', 'A storm is breaking'], clear: ['The weather clears. They see and hear you as usual.', 'The weather clears'],
      }[k];
      if (k === 'storm' && !told[k]) this.hud.card({ title: 'Storm', color: '#9fc4e0', rows: ['A flash — then thunder rolls for three seconds', 'Shoot under it: heard three times nearer', 'The line by the clock says THUNDER'] }, 9);
      else this.hud.toast(text[told[k] ? 1 : 0], told[k] ? 3 : 7); told[k] = 1; this.dirty = true;
    }
    this.wxKind = k;
    if (nd.hour >= 7 && nd.hour < 12 && s.wxDay !== nd.day && this.people.radioOn()) { s.wxDay = nd.day; this.dirty = true; this.hud.toast(`Radio, the weather today: ${this.forecast()}`, 7); }
    // сборщик рядом копается — слышно
    const q = this.gleaners.squad(), r = q && q.members[0];
    if (r && !r.dead && r.state === 'idle' && (this.gleanT = (this.gleanT || 0) - 0.5) <= 0) { this.gleanT = q.glean.wait > 0 ? 1.5 : 5; const v = 1 - Math.hypot(r.x - this.body.x, r.z - this.body.z) / 38; if (v > 0) this.sfx.rummage(v); }
  }
  forecast() { return forecastText(this.weather.forecast(this.needs.t)); }

  // В каком районе игрок: переход через проспект объявляется; первый раз — с предупреждением про броню.
  zoneStep() {
    const z = zoneAt(this.body.z);
    if (z === this.zone) return;
    const was = this.zone;
    this.zone = z;
    if (was < 0) return;
    const Z = ZONES[z];
    const rows = [
      ['Danger: class 0', 'Home ground'],
      ['Danger: class 1 machines — armoured', 'Lead rounds and a kitchen knife do a fifth of their damage here'],
      ['Danger: class 2 — enforcers, marksmen on the roofs', 'Jacketed rounds do a fifth here, lead a twenty-fifth: cored rounds'],
      ['Danger: class 3 — hulks with launchers, tick swarms', 'Smog: breathe through a respirator · only tungsten cores go through'],
      ['Danger: class 4 — sentinels, lancers, eyes on every wall', 'Only rifle penetrators go through · the Node stands in the middle'],
    ][z];
    if (z === 4 && this.save.node && this.save.node.ended) rows.splice(0, 2, 'The machines stand where the last order left them', 'They still see you — but nobody calls them any more');
    this.hud.card({ title: Z.name, color: Z.color, rows, foot: z ? `Signs over the doors tell what is inside · MAP sets a goal${z >= 2 ? ' · hold a forward shelter' : ''}` : '' }, z ? 7 : 3.5);
    this.sfx.done();
    if (z && !this.save.market) { this.save.market = 1; this.dirty = true; }
    if (z > (this.save.far || 0)) { this.save.far = z; this.dirty = true; this.ui.dirty = true; }
  }

  // Смог промзоны (район 3): снаружи и в незакрытых помещениях дышать им — терять здоровье. Респиратор в сумке
  // дышит через фильтр: один картридж — SMOG.filter часов игры. Дома за щитами смога нет. this.smog — насколько
  // туман бурый (0…1), его плавно меняет dayStep.
  smogStep(dt) {
    const b = this.body, hm = this.home, inZone = zoneAt(b.z) === 3 && b.y > UNDER;      // в метро смог не опускается
    const w = inZone ? this.city.where(b.x, b.y + 1, b.z) : null, sheltered = hm.inside && hm.safe;
    this.smogWant = inZone ? (w ? 0.5 : 1) : 0;
    if (!inZone || sheltered || this.deadT > 0) { this.smogBad = false; return; }
    const s = this.save, hours = dt / NEEDS.hour;
    if (this.bag.count('mask') > 0) {
      if ((s.filterT || 0) <= 0 && this.bag.count('filter') > 0) {
        this.bag.take('filter', 1); s.filterT = SMOG.filter; this.dirty = true; this.ui.dirty = true;
        this.hud.toast(`A fresh filter in the respirator — ${this.bag.count('filter')} left`, 3);
      }
      if ((s.filterT || 0) > 0) { s.filterT -= hours; if (s.filterT <= 0.25 && !this.smogLow) { this.smogLow = true; this.hud.toast(this.bag.count('filter') ? 'The filter is nearly spent — the next one goes in by itself' : 'The filter is nearly spent and there is no other. Get out of the smog.', 5); } else if (s.filterT > 0.25) this.smogLow = false; this.smogBad = false; return; }
    }
    // дышит смогом
    this.hp -= SMOG.hp * dt * (w ? 0.5 : 1);
    if (!this.smogBad) { this.smogBad = true; this.sfx.hurt(); this.hud.toast(this.bag.count('mask') ? 'No filter in the respirator — the smog burns your lungs' : 'The smog burns your lungs. A respirator and filters: BENCH, or the fuel depots.', 5); }
    if (this.hp <= 0) this.die();
  }

  // Цель, которую игрок выбрал сам на карте: здание района 1 (id) или '' — снять.
  setGoal(id) {
    this.save.goal = id || ''; if (id) this.save.track = '';
    const p = this.places.find((x) => x.id === id);
    this.hud.toast(p ? `Goal: ${USES[p.use].name} — ${USES[p.use].about}` : 'Goal cleared', 4);
    this.sfx.click(); this.dirty = true; this.ui.dirty = true; this.qTarget = this.questTarget();
  }
  // Вести к заданию id (journal.js); '' — игра снова выбирает сама. Последний выбор главный: метка с карты снимается.
  trackQuest(id) {
    const s = this.save, f = this.people.folk, q = id ? questOf(this, id) : null;
    s.track = q && id !== 'start' && id !== 'goal' ? id : '';
    if (id !== 'goal') s.goal = '';
    if (id.startsWith('job:')) f.s.track = id.slice(4);
    this.qTarget = this.questTarget(); this.dirty = true; this.ui.dirty = true;
    this.hud.toast(q ? `Now: ${q.title}` : 'Back to what comes next', 3);
  }
  // Что сейчас делать, одной строкой: выбранное игроком, шаг начальной цепочки или то, куда ведёт игра.
  goalText() { const q = this.quest, t = this.qTarget; return this.qTitle || (q ? q.text : t ? t.goal || 'Find the cache' : ''); }
  // Вход здания с назначением: точка на улице перед дверью его первого зала (двери магазинов смотрят на улицу).
  placeDoor(p) {
    const plan = this.city.town.plan(p.id), b = p.b;
    const u = plan ? plan.units.find((x) => x.use) : null, e = u && u.entry && u.entry.kind === 'sdoor' ? u.entry : null;
    const cu = e ? (e.ax === 'u' ? e.p : e.c - 1.4) : b.L / 2, cv = e ? (e.ax === 'u' ? e.c - 1.4 : e.p) : -1.4;
    return { x: toWorldX(b, cu, cv), y: floorY(0), z: toWorldZ(b, cu, cv), u };
  }

  // Строки табло: что делать и сколько до места; что осталось в помещении, где стоит игрок.
  questLine() {
    const q = this.quest, t = this.qTarget, b = this.body;
    const d = t ? Math.round(Math.hypot(t.x - b.x, t.z - b.z)) : 0;
    const main = !q && !t && !this.qTitle ? (this.save.cache ? '▸ Hold out' : '') : `▸ ${this.goalText()}${!t && this.qLine ? `\n${this.qLine}` : ''}${t ? `\n${t.label}${d > 6 ? ` — ${d} m` : ''}${Math.abs(t.y - b.y) > 2 ? (t.y > b.y ? ', up' : ', down') : ''}` : ''}`;
    const dr = this.save.drop, drop = dr && !dr.done ? `◆ Supply drop — ${Math.round(Math.hypot(dr.x - b.x, dr.z - b.z))} m, guarded` : '';
    // дело выжившего без места (принести) — строкой; пока идёт начальная цепочка — тоже строкой
    const pt = this.save.track.startsWith('job:') ? null : this.people.target(), job = pt && (pt.line || (q && pt.goal)) ? `◇ ${pt.line || pt.goal}` : '';
    // смог: сколько осталось фильтра (минуты игры)
    const sm = this.node.line() || (zoneAt(b.z) === 3 && b.y > UNDER && !(this.home.inside && this.home.safe) ? (this.bag.count('mask') ? ((this.save.filterT || 0) > 0 ? `◆ Smog — filter ${Math.ceil(this.save.filterT * 6) * 10} min, ${this.bag.count('filter')} spare` : '◆ Smog — no filter!') : '◆ Smog — no respirator!') : '');
    return [main || (drop || job || sm ? '▸ Hold out' : ''), job, drop, sm, this.here].filter(Boolean).join('\n');
  }

  // Сколько вещей осталось в помещении, где стоит игрок: искать последнюю вслепую не приходится. Считаются и те,
  // что лежат за закрытой дверцей. Последнюю забрали — помещение «чисто».
  hereStep() {
    const b = this.body, w = this.city.where(b.x, b.y + 0.5, b.z), u = w && w.unit, ch = u ? this.city.chunks.get(u.key) : null;
    if (!ch || (this.home.s && this.home.key === u.key)) { this.here = ''; this.hereKey = ''; return; }
    const n = ch.spots.length, name = u.kind === 'shop' ? 'Shop' : `Apartment ${u.num}`;
    this.here = n ? `· ${name}: ${n} thing${n > 1 ? 's' : ''} left` : `· ${name}: nothing left`;
    if (this.hereKey === u.key && this.hereN > 0 && n === 0) { this.hud.toast(`${name} is searched clean`, 3); this.sfx.done(); }
    this.hereKey = u.key; this.hereN = n;
  }

  // Куда ведёт задание: { x, y, z, label } или null. Сюда показывает карта на руке и здесь стоит столб света.
  questTarget() {
    const q = this.quest, b = this.body, town = this.city.town, hm = this.home;
    this.qTitle = this.qLine = '';
    // своя цель — здание, выбранное на карте: первее всего (иначе «домой» по заданию её заслоняло). Дошёл — снята.
    const gp = this.save.goal ? this.places.find((x) => x.id === this.save.goal) : null;
    if (gp) {
      const d = this.placeDoor(gp);
      if (Math.hypot(d.x - b.x, d.z - b.z) < 9) { const w = this.city.where(b.x, b.y + 1, b.z); if (w && w.plan.b.id === gp.id) { this.save.goal = ''; this.dirty = true; this.sfx.done(); this.hud.toast(`${USES[gp.use].name}: you are in. ${USES[gp.use].about}.`, 6); return this.questTarget(); } }
      this.qTitle = USES[gp.use].name;
      return { x: d.x, y: d.y, z: d.z, label: 'Entrance', goal: this.qTitle };
    }
    // задание, выбранное на вкладке QUEST; сделано или пропало — игра снова ведёт сама
    if (this.save.track) {
      const e = questOf(this, this.save.track);
      if (e && e.state !== 'done') {
        this.qTitle = e.title; this.qLine = e.line;
        return e.at ? { ...e.at, goal: e.title } : null;
      }
      this.save.track = ''; this.dirty = true;
    }
    const id = q ? q.id : 'done';
    if (hm.s && id !== 'search' && id !== 'hammer' && id !== 'done') {
      if (hm.inside) return null;
      const w = hm.wake(); return { x: w.x, y: w.y, z: w.z, label: 'Home' };
    }
    const qx = Math.max(DISTRICT.x0, Math.min(DISTRICT.x1, quarterOf(b.x))), qz = Math.max(DISTRICT.z0, Math.min(DISTRICT.z1, quarterOf(b.z)));
    if (id === 'hammer') {
      // молоток точно лежит в открытом гараже стартового двора (или в багажнике машины у старта)
      const Q = town.quarter(0, 0), ga = Q.garages.find((x) => x.gift), car = Q.props[0];
      return ga ? { x: (ga.x0 + ga.x1) / 2, y: b.y, z: ga.z0 + 2, label: 'Open garage' } : car ? { x: car.x, y: b.y, z: car.z, label: 'Car trunk' } : null;
    }
    if (id === 'search' || id === 'home') {
      // ближайший подъезд — или ближайшая квартира, что годится под убежище: мало окон, выше первого этажа
      let best = null, bs = Infinity;
      for (const hb of town.quarter(qx, qz).buildings) {
        const plan = town.plan(hb.id);
        if (!plan) continue;
        for (const sec of plan.secs) {
          const ex = toWorldX(hb, sec.uc, hb.D + 1.2), ez = toWorldZ(hb, sec.uc, hb.D + 1.2), d = Math.hypot(ex - b.x, ez - b.z);
          if (id === 'search') { if (d < bs) { bs = d; best = { x: ex, y: floorY(0), z: ez, label: 'Entrance' }; } continue; }
          for (const u of sec.units) {
            if (!verdict(u).ok || (u.state === 'locked' && !this.city.unlocked.has(`key:${u.key}`))) continue;
            const sc = d + u.wins.length * 9 + (u.f === 0 ? 30 : 0) + u.f * 2;
            if (sc >= bs) continue;
            const h = u.rooms.find((r) => r.t === 'hall') || u.rooms[0], cu = (h.i.u0 + h.i.u1) / 2, cv = (h.i.v0 + h.i.v1) / 2;
            bs = sc; best = { x: toWorldX(hb, cu, cv), y: floorY(u.f), z: toWorldZ(hb, cu, cv), label: `Apartment ${u.num}, floor ${u.f + 1}` };
          }
        }
      }
      return best;
    }
    // дело выжившего (people.js): его место, а сделано — к нему самому
    const pt = this.people.target();
    if (pt && pt.x !== undefined) return pt;
    // тайник: с улицы — подъезд, в котором он лежит, в доме — сама квартира, на её этаже
    const c = this.cachePos;
    if (!this.save.cache && c) {
      const what = c.num ? `Cache: apartment ${c.num}, floor ${c.f + 1}` : 'Cache house', w = this.city.where(b.x, b.y + 1, b.z);
      if (c.ex !== undefined && !(w && w.plan.b.id === c.id)) return { x: c.ex, y: floorY(0), z: c.ez, label: `${what} — ${c.many ? 'this entrance' : 'entrance'}` };
      return { x: c.x, y: c.y, z: c.z, label: what };
    }
    // пока своей цели нет — сам район за проспектом
    const lead = this.people.firstLead();
    if (lead) return lead;
    if (this.save.cache && !this.save.market) return { x: Math.round(b.x / 24) * 24, y: 0, z: AVENUE_Z, label: 'Across the avenue, north', goal: 'Reach the Old market' };
    return null;
  }

  // ------------------------------------------------------------------ время суток, еда, сон

  // Небо, туман и свет города по часу суток.
  dayStep() {
    const city = this.city, d = city.day = daylight(this.needs.hour), fog = this.app.scene.fog, u = this.sky.material.uniforms, m = (a) => _c1.setHex(a[1]).lerp(_c2.setHex(a[0]), d);
    fog.color.copy(m(SKY.fog)); this.app.scene.background.copy(fog.color);
    fog.near = 8 + 62 * d; fog.far = 80 + 250 * d;
    // погода: тучи гасят свет и серят небо, туман и ливень подводят дымку ближе; молния на миг светлит небо
    const wx = this.weather, k = wx.k;
    wx.step(this.needs.t, NEEDS.hour);
    const grey = Math.max(k.fog, k.rain * 0.8), fl = wx.th.flash * 0.35;
    city.dim = 0.32 * k.rain + 0.12 * k.fog;
    if (grey > 0.01) { fog.color.lerp(_c1.setHex(0x0b0e13).lerp(_c2.setHex(k.fog > k.rain ? 0xaeb6ba : 0x7f8a91), d), grey); fog.near *= 1 - 0.97 * k.fog; fog.far = Math.max(Math.min(fog.far, 40), fog.far * (1 - 0.83 * k.fog) * (1 - 0.35 * k.rain)); this.app.scene.background.copy(fog.color); }
    // смог промзоны: бурый и ближе
    const sm = this.smog || 0;
    if (sm > 0.01) { fog.color.lerp(_c1.setHex(d > 0.3 ? 0x7a6a4a : 0x241e14), sm * 0.8); this.app.scene.background.copy(fog.color); fog.near *= 1 - 0.75 * sm; fog.far *= 1 - 0.7 * sm; }
    u.top.value.copy(m(SKY.top)); u.horizon.value.copy(m(SKY.horizon)); u.bottom.value.copy(m(SKY.bottom));
    if (grey > 0.01 || fl > 0) for (const c of [u.top, u.horizon, u.bottom]) { c.value.lerp(fog.color, grey * (c === u.top ? 0.85 : 1)); if (fl > 0) c.value.lerp(_c1.setHex(0xc8d4e4), fl); }
    // под землёй: чёрная дымка, неба нет
    const sk = city.sunk; this.sky.visible = !city.deep;
    if (sk > 0) { fog.color.lerp(_c1.setHex(0x050506), sk); this.app.scene.background.copy(fog.color); fog.near += (10 - fog.near) * sk; fog.far += (75 - fog.far) * sk; }
    const mu = this.mat.uniforms;
    mu.uFogNear.value = fog.near; mu.uFogFar.value = fog.far;
    this.mat.day(city.dayK(), u.horizon.value);
    this.mat.glow(city.glowOn, city.glowPos);
  }

  // Съесть или выпить: id — что именно, иначе то, что сейчас нужнее.
  eat(id = null) {
    const nd = this.needs, bag = this.bag;
    id = id || nd.best((x) => bag.count(x));
    if (!id) { this.hud.toast(Object.keys(FOOD).some((x) => bag.count(x)) ? 'You are neither hungry nor thirsty' : 'Nothing to eat or drink'); return false; }
    const e = FOOD[id];
    if ((e.food > 0 && nd.food > 96) || (!(e.food > 0) && nd.water > 96)) { this.hud.toast(e.food > 0 ? 'You are full' : 'You are not thirsty'); return false; }
    if (!bag.take(id, 1)) return false;
    return this.consume(id, true);
  }

  // Съесть или выпить вещь, которая уже не в сумке (из руки). true — съедено.
  consume(id, sure = false) {
    const nd = this.needs, e = FOOD[id];
    if (!sure && ((e.food > 0 && nd.food > 96) || (!(e.food > 0) && nd.water > 96))) { this.hud.toast(e.food > 0 ? 'You are full' : 'You are not thirsty'); return false; }
    nd.eat(id);
    if (e.hp) { this.hp = Math.max(1, Math.min(MAX_HP, this.hp + e.hp)); this.hud.toast(`${ITEMS[id].name}: ${e.hp} health. Boil it on a stove next time.`, 4); }
    else this.hud.toast(`${ITEMS[id].name} — food ${Math.round(nd.food)}, water ${Math.round(nd.water)}`);
    if (e.food > 0) this.sfx.eat(); else this.sfx.drink();
    this.dirty = true; this.ui.dirty = true;
    return true;
  }

  // Лечь спать до утра. true — проспал.
  sleep() {
    const hm = this.home, why = hm.cantSleep();
    if (why) { this.sfx.full(); this.hud.toast(why, 4); return false; }
    const r = this.needs.sleep();
    this.hp = Math.min(MAX_HP, this.hp + r.hp);
    hm.s.slept++; this.save.wakeKey = hm.s.key;
    this.robots.calm(); this.robots.alarm = 0; this.robots.save.alarm = 0;
    this.fx.flash(0x000000, 1);
    this.sfx.sleep();
    this.dayStep();
    hm.update(true);
    this.hud.toast(`Day ${this.needs.day}, ${clockText(this.needs.t)}. You slept ${Math.round(r.hours)} hours.`, 6);
    this.wasNight = this.city.day < 0.5;
    this.store(true);
    return true;
  }

  // ------------------------------------------------------------------ постройки, инструменты, рецепты

  // Подпись постройки под рукой или прицелом ('' — с ней нечего делать).
  labelH(st) {
    const hm = this.home, d = BUILD[st.k];
    if (!hm.done(st)) return `${d.name} — ${st.n} / ${d.hits} blows of a hammer`;
    if (d.hp && st.hp < hpMax(st)) return `${d.name} — ${st.hp <= 0 ? 'broken' : `damaged ${Math.ceil(st.hp)} / ${hpMax(st)}`}: mend with a hammer`;
    switch (st.k) {
      case 'bed': return 'Bed — sleep';
      case 'crate': return `Supply crate ${hm.crateBag(st).used()} / ${hm.crateBag(st).size}`;
      case 'bench': return 'Workbench';
      case 'stove': return 'Stove';
      case 'anvil': return 'Anvil';
      case 'press': return 'Ammo press';
      case 'breaker': return 'Breaker — take things apart';
      case 'radio': return `Radio set${this.people.folk.radioReady(this.people.ctx()) ? ' — report' : ''}`;
      case 'shield': case 'door': return st.m ? `${d.name} — steel, class 1` : '';
      case 'collector': return `Rain collector — ${st.w || 0} bottle${st.w === 1 ? '' : 's'} of dirty water`;
      case 'lamp': return st.off ? 'Lamp — light it' : 'Lamp — put it out';
      default: return '';
    }
  }

  // Действие с постройкой.
  useStruct(st) {
    const hm = this.home;
    if (!hm.done(st) || (BUILD[st.k].hp && st.hp < hpMax(st))) { this.hud.toast(this.bag.count('hammer') ? 'Take the hammer: 6, or the wheel' : 'It needs a hammer'); return; }
    const open = (tab) => { this.ui.tab = tab; if (!this.ui.open) this.toggleMenu(); this.ui.dirty = true; };
    switch (st.k) {
      case 'bed': this.sleep(); break;
      case 'radio': this.sfx.click(); this.ui.talk = null; this.ui.qtab = 'people'; open('quest'); break;
      case 'crate': this.ui.crate = st; this.ui.sel = -1; open('bag'); this.ui.crate = st; break;
      case 'bench': case 'stove': case 'anvil': case 'press': case 'breaker': this.ui.station = st.k; this.ui.cpage = 0; open('craft'); break;
      case 'collector': {
        if (!st.w) { this.hud.toast('The collector is empty. A bottle every six hours.'); break; }
        const k = this.bag.add('dwater', st.w);
        if (!k) { this.sfx.full(); this.hud.toast('The bag is full'); break; }
        st.w -= k; this.sfx.pick(); this.hud.toast(`+${k} Dirty water — boil it on a stove`);
        this.dirty = true;
        break;
      }
      case 'lamp': st.off = st.off ? 0 : 1; this.sfx.lamp(); hm.update(true); this.dirty = true; break;
      default:
    }
  }

  // Инструмент изнашивается; изношенный ломается совсем.
  toolWear(id) {
    const w = this.save.wear;
    w[id] = (w[id] || 0) + 1;
    this.dirty = true;
    if (w[id] < TOOLS[id].dur) return;
    w[id] = 0;
    this.bag.take(id, 1);
    this.sfx.smash();
    this.hud.toast(`The ${ITEMS[id].name.toLowerCase()} broke${this.bag.count(id) ? ' — you take the spare' : ''}`, 5);
    if (!this.bag.count(id)) this.arms.select(-1);
  }

  // Удар инструментом: o, d — луч взгляда (экран) или tip — конец инструмента (шлем). true — попал по делу.
  toolBlow(tool, o, d, tip, sp) {
    if (this.home.blow(tool, o, d, tip, sp)) { this.needs.blow(); this.toolWear(tool); return true; }
    if (this.turretBlow(tool, o, d, tip, sp)) { this.needs.blow(); this.toolWear(tool); return true; }
    if (this.pryLock(tool, o, d, tip)) return true;
    return this.pryFurn(tool, o, d, tip);
  }

  // Мебель под лучом или у конца лома — в помещении, где стоит игрок.
  furnAt(o, d, tip) {
    const b = this.body, w = this.city.where(b.x, b.y + 0.5, b.z);
    if (!w || !w.unit || this.city.units.get(w.unit.key) !== 'ready') return null;
    // сквозь перегородку мебель не достать: луч идёт до первой преграды (ею будет и сама мебель)
    let best = null, bt = tip ? 2.3 : Math.min(2.3, this.city.solids.ray(o.x, o.y, o.z, d.x, d.y, d.z, 2.3) + 0.25);
    for (const f of this.city.furniture(w.unit.key)) {
      if (tip) { if (inBox(tip, f.box, 0.12)) { best = f; break; } continue; }
      const t = rayBox(o, d, f.box);
      if (t >= 0 && t < bt) { bt = t; best = f; }
    }
    if (best) best.key = w.unit.key;
    return best;
  }

  // Мебель на материалы: несколько ударов — и она разобрана; что в ней лежало, остаётся на полу. Ломом — быстро
  // и с гвоздями; молотком — вдвое дольше, и гвозди с шурупами гнутся (PRY в craft.js).
  pryFurn(tool, o, d, tip) {
    const f = this.furnAt(o, d, tip), city = this.city, hm = this.home;
    if (!f) return false;
    const dis = DISMANTLE[f.id], name = NAMES[f.id] || cap(f.id);
    if (!dis) { if (tool === 'crowbar') this.hud.toast(`Nothing useful in that ${name.toLowerCase()}`); return false; }
    const blows = dis.blows * PRY[tool].blows, give = pryGive(f.id, tool);
    if (hm.s && hm.key === f.key && hm.s.list.some((st) => st.f === f.idx)) { this.hud.toast('That is your bed'); return true; }
    if (!this.pry || this.pry.key !== f.key || this.pry.idx !== f.idx) this.pry = { key: f.key, idx: f.idx, n: 0 };
    this.pry.n++;
    this.sfx.crack();
    _p2.set(f.x, (f.box[2] + f.box[3]) / 2, f.z);
    this.fx.burst(_p2, 0xc9a070, 7, 2, 0.35);
    const wooden = !!dis.give.wood, lk = this.light(f.x, _p2.y, f.z);
    this.debris.chips(_p2.x, _p2.y, _p2.z, 2, wooden ? 0xa67c49 : 0x8d949c, 0.16, 2.2, lk);      // щепки от каждого удара
    this.noise(f.x, f.y, f.z, NOISE.impact, 'impact');
    this.needs.blow(); this.toolWear(tool);
    if (this.pry.n < blows) return true;
    this.pry = null;
    const ch = city.chunks.get(f.key), pre = `${f.idx}.`;
    if (ch) for (const S of ch.spots.filter((x) => String(x.id).startsWith(pre))) { const item = S.item, n = S.n; city.take(S); city.drop(item, n, f.x + (Math.random() - 0.5) * 0.6, f.y, f.z + (Math.random() - 0.5) * 0.6); }
    (city.save.gone[f.key] || (city.save.gone[f.key] = [])).push(f.idx);
    // вещь разваливается: доски или железо летят в стороны
    this.debris.chips(_p2.x, _p2.y, _p2.z, 12, wooden ? 0xa67c49 : 0x8d949c, Math.min(0.7, Math.max(0.3, (f.box[3] - f.box[2]) * 0.5)), 3, lk);
    this.sfx.clank?.();
    this.hud.toast(`${name} taken apart: ${hm.give(give, f.x, f.y, f.z)}${tool === 'hammer' && Object.keys(give).length < Object.keys(dis.give).length ? ' — a crowbar would have saved the nails' : ''}`, 5);
    city.rebuild(f.key);
    this.dirty = true;
    return true;
  }

  // ------------------------------------------------------------------ надетое (wear.js)

  // Самый изношенный экземпляр вида id — надетый или в сумке: { wear } (тот же объект, чинится на месте) или null.
  wornOut(id) {
    let best = null;
    const w = this.worn[WEAR[id].slot];
    if (w && w.id === id && w.wear > 0) best = w;
    for (const c of this.bag.cells) if (c && c.id === id && c.g && c.g.wear > (best ? best.wear : 0)) best = c.g;
    return best;
  }
  // Надеть: место должно быть свободно. Рюкзак сразу добавляет клеток.
  putOn(it) {
    const sl = WEAR[it.id].slot;
    this.worn[sl] = it;
    if (sl === 'back') this.bag.resize(BAG_CELLS + packCells(it));
    if (sl === 'head' && this.lamp && !this.bag.has('flashlight') && !this.headLamp()) this.lamp = false;
    this.sfx.equip(); this.dirty = true; this.ui.dirty = true;
  }
  // Надеть вещь из клетки i сумки; то, что было на этом месте, — в сумку. false — не вышло (причина — сообщением).
  wearCell(i) {
    const c = this.bag.cells[i];
    if (!c || !isWear(c.id)) return false;
    const it = { id: c.id, q: (c.g && c.g.q) || 0, wear: (c.g && c.g.wear) || 0 }, sl = WEAR[c.id].slot, old = this.worn[sl];
    if (sl === 'back') {
      // в новый рюкзак должно войти всё, что в сумке (кроме него самого), и старый рюкзак
      const n = this.bag.used() - 1 + (old ? 1 : 0), size = BAG_CELLS + packCells(it);
      if (n > size) { this.sfx.full(); this.hud.toast(`It holds ${size} cells, and you carry ${n} — lighten the bag first`, 4); return false; }
    }
    this.bag.takeAt(i, 1);
    this.worn[sl] = null;
    this.putOn(it);
    if (old) this.bag.putWeapon(old.id, { q: old.q, wear: old.wear });
    this.hud.toast(`${ITEMS[it.id].name} — on you${old ? `; ${ITEMS[old.id].name.toLowerCase()} — in the bag` : ''}`, 3);
    return true;
  }
  // Снять с места sl в сумку (а если в ящик — crate). false — некуда.
  takeOff(sl, crate = null) {
    const it = this.worn[sl];
    if (!it) return false;
    const size = sl === 'back' ? BAG_CELLS : this.bag.size, to = crate ? this.home.crateBag(crate) : this.bag;
    if (sl === 'back' && this.bag.used() + (to === this.bag ? 1 : 0) > size) { this.sfx.full(); this.hud.toast(`Without it the bag holds ${size} cells — you carry ${this.bag.used()}`, 4); return false; }
    if (to === this.bag && sl !== 'back' && this.bag.used() >= size) { this.sfx.full(); this.hud.toast('The bag is full'); return false; }
    this.worn[sl] = null;
    if (sl === 'back') this.bag.resize(size);
    if (!to || to.putWeapon(it.id, { q: it.q, wear: it.wear }) < 0) { this.worn[sl] = it; if (sl === 'back') this.bag.resize(BAG_CELLS + packCells(it)); this.sfx.full(); this.hud.toast('No room there'); return false; }
    if (sl === 'head') { if (this.nv) this.nv = false; if (this.lamp && !this.bag.has('flashlight')) this.lamp = false; }
    this.sfx.equip(); this.dirty = true; this.ui.dirty = true;
    return true;
  }

  // Почему рецепт сейчас не сделать (кроме станка и материалов): строка или ''.
  canCraft(r) {
    const arms = this.arms;
    if (!known(r, (id) => this.bag.keys.has(id))) return 'You need the blueprint first';
    if (r.up) return this.save.ups[r.up] ? 'Already made' : '';
    if (r.repair) {
      if (isWear(r.repair)) return this.wornOut(r.repair) ? '' : 'Nothing of that kind is worn';
      if (WEAPONS[r.repair]) return arms.slots.some((id, i) => id === r.repair && arms.wear[i] > 0) ? '' : 'Nothing of that kind is worn';
      return this.bag.count(r.repair) && this.save.wear[r.repair] > 0 ? '' : 'Nothing of that kind is worn';
    }
    if (WEAPONS[r.out]) { const sl = WEAPONS[r.out].slot; return arms.slots.some((id, i) => !id && (i < 2 ? 'hand' : 'fire') === sl) ? '' : 'No free place for it — drop a weapon (GEAR)'; }
    return '';
  }

  craft(r) {
    const hm = this.home, arms = this.arms, b = this.body, have = (id) => hm.have(id);
    const why = r.at !== 'hand' && !hm.station(r.at) ? `You need ${/^[aeiou]/.test(AT[r.at]) ? 'an' : 'a'} ${AT[r.at]} within reach` : this.canCraft(r) || (!canMake(r, have) ? 'Not enough materials' : '');
    if (why) { this.sfx.full(); this.hud.toast(why, 3); return false; }
    hm.spend(r.cost);
    if (r.up) {
      // рюкзак: клеток в сумке больше, навсегда
      this.save.ups[r.up] = 1;
      for (let i = 0; i < UPS[r.up].cells; i++) this.bag.cells.push(null);
      this.hud.toast(`${UPS[r.up].name}: ${UPS[r.up].cells} more cells`, 5); this.sfx.done();
    } else if (r.repair) {
      if (isWear(r.repair)) this.wornOut(r.repair).wear = 0;
      else if (WEAPONS[r.repair]) { let bi = -1; arms.slots.forEach((id, i) => { if (id === r.repair && (bi < 0 || arms.wear[i] > arms.wear[bi])) bi = i; }); arms.wear[bi] = 0; }
      else this.save.wear[r.repair] = 0;
      this.hud.toast(`${ITEMS[r.repair].name} repaired`);
    } else if (isWear(r.out)) {
      // надеваемое: с грейдом; на свободное место — сразу надето, иначе в сумку (или под ноги)
      const q = rollGrade(Math.random, this.craftU(r)), it = { id: r.out, q, wear: 0 }, sl = WEAR[r.out].slot, nm = `${GRADES[q].name} ${ITEMS[r.out].name.toLowerCase()}`;
      if (!this.worn[sl]) { this.putOn(it); this.hud.toast(`${nm} — on you`, 4); }
      else if (this.bag.putWeapon(r.out, { q, wear: 0 }) >= 0) this.hud.toast(`${nm} — in the bag (GEAR: put it on)`, 4);
      else { this.city.drop(r.out, 1, b.x, b.y, b.z, false, { q, wear: 0 }); this.hud.toast(`${nm} — at your feet: the bag is full`, 4); }
      if (q >= 2) this.sfx.done();
    } else if (WEAPONS[r.out]) { const q = rollGrade(Math.random, this.craftU(r)), slot = arms.give(r.out, null, 0, q), fx = slot >= 0 ? fxNames(arms.fx[slot]) : []; this.hud.toast(`${GRADES[q].name} ${ITEMS[r.out].name.toLowerCase()}${fx.length ? ` — ${fx.join(', ')}` : ''} — slot ${slot + 1}`, fx.length ? 6 : 4); if (q >= 2) this.sfx.done(); }
    else {
      const n = r.at === 'press' ? Math.round(r.n * this.mods.press) : r.n;
      this.hud.toast(`Made: ${hm.give({ [r.out]: n }, b.x, b.y, b.z)}`, 3);
    }
    if (r.at === 'bench' || r.at === 'anvil') this.sfx.hammer(); else if (r.at === 'press') { this.sfx.clank(); this.sfx.rack(); } else if (r.at === 'stove') this.sfx.drink(); else this.sfx.rip();
    if (r.at !== 'hand' && r.at !== 'stove') this.perk('maker');
    this.dirty = true; this.ui.dirty = true;
    return true;
  }

  // ------------------------------------------------------------------ огнестрел: чистка, починка, обвес

  // Что можно сделать со стволом в месте i: { clean, repair, strip, tune, ammo, att } — '' можно, иначе почему нет.
  gunCan(i) {
    const q = this.arms.st[i], hm = this.home, have = (id) => hm.have(id), bench = !!hm.station('bench'), anvil = !!hm.station('anvil');
    const need = (cost) => { const l = Object.entries(cost).filter(([id, n]) => have(id) < n); return l.length ? `Needs ${l.map(([id, n]) => `${n} ${ITEMS[id].name.toLowerCase()}`).join(', ')}` : ''; };
    const rc = this.repairCost(q);
    return {
      clean: q.f < 0.05 ? 'It is clean' : need(CLEAN),
      repair: q.w <= maxShots(q) * 0.05 ? 'It is in good shape' : !bench ? 'At a workbench' : need(rc),
      strip: !bench ? 'At a workbench' : '',
      tune: q.t >= TUNE.max ? 'Tuned as far as it goes' : !anvil ? 'At an anvil' : need(TUNE.cost[q.t]),
      rc, tc: q.t < TUNE.max ? TUNE.cost[q.t] : null,
    };
  }
  repairCost(q) { const c = repairCost(q); return { gunparts: Math.max(1, c.gunparts - this.mods.parts) }; }
  gunClean(i) { const q = this.arms.st[i]; this.home.spend(CLEAN); q.f = 0; this.sfx.rip(); this.hud.toast(`${ITEMS[q.id].name} cleaned`, 2.5); this.dirty = this.ui.dirty = true; }
  gunRepair(i) { const q = this.arms.st[i]; this.home.spend(this.repairCost(q)); q.w = 0; q.f = Math.min(q.f, 0.3); this.sfx.hammer(); this.hud.toast(`${ITEMS[q.id].name} repaired: as good as it gets`, 3); this.perk('maker'); this.dirty = this.ui.dirty = true; }
  gunTune(i) { const q = this.arms.st[i]; this.home.spend(TUNE.cost[q.t]); q.t++; this.sfx.hammer(); this.hud.toast(`${ITEMS[q.id].name} tuned: step ${q.t} of ${TUNE.max}`, 3); this.perk('maker'); this.dirty = this.ui.dirty = true; }
  // Разобрать на части: ствол пропадает, обвес и патроны — в сумку.
  gunStrip(i) {
    const arms = this.arms, q = arms.st[i], b = this.body, out = stripGun(q), items = { gunparts: out.gunparts + this.mods.parts };
    for (const a of out.give) items[a] = (items[a] || 0) + 1;
    arms.drop(i); arms.lastGun = null; arms.lastWear = null;
    this.sfx.hammer(); this.hud.toast(`Stripped: ${this.home.give(items, b.x, b.y, b.z)}`, 4);
    this.dirty = this.ui.dirty = true;
  }
  // Поставить или снять обвес (att — вид предмета).
  gunAttach(i, att) {
    const q = this.arms.st[i], b = this.body;
    if (q.a.includes(att)) { q.a = q.a.filter((x) => x !== att); this.home.give({ [att]: 1 }, b.x, b.y, b.z); if (q.mag > magCap(q)) { this.bag.add(q.am, q.mag - magCap(q)); q.mag = magCap(q); } this.sfx.magOut(); }
    else { if (!fits(att, q.id)) { this.hud.toast(`${ITEMS[att].name} does not fit a ${ITEMS[q.id].name.toLowerCase()}`, 3); return; } if (!this.bag.take(att, 1)) return; const was = clash(q, att); if (was) this.gunAttach(i, was); q.a.push(att); this.sfx.magIn(); }
    this.dirty = this.ui.dirty = true;
  }
  // Следующий вид патрона этого калибра из тех, что есть.
  gunAmmo(i) {
    const q = this.arms.st[i], list = ammoFor(WEAPONS[q.id].cal), k = list.indexOf(q.am);
    for (let j = 1; j <= list.length; j++) { const am = list[(k + j) % list.length]; if (am !== q.am && this.bag.count(am) > 0) { this.arms.setAmmo(q, am); this.hud.toast(`Loading ${ITEMS[am].name.toLowerCase()} — reload`, 3); this.sfx.magOut(); this.ui.dirty = true; return; } }
    this.hud.toast('No other rounds of this calibre in the bag', 3);
  }

  enterVR() {
    // голова встаёт туда, где стоит тело
    this.app.placeHead(this.body.x, this.body.z, this.look.yaw);
    this.app.rig.position.y = this.body.y;
    this.hud.mode('vr');
  }

  leaveVR() { this.hud.mode('desktop'); this.carry.dropAll(); for (const h of this.hv) { h.hold = null; h.sq = false; } this.wheel.hide(); }
}
