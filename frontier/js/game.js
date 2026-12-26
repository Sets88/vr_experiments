import * as THREE from 'three';
import { BoxBatch } from '../../engine/js/batch.js';
import { clamp, lerp } from '../../engine/js/util.js';
import { distToSegSq } from '../../engine/js/hit.js';
import { B, BLOCKS, SOLID, BOXES, LADDER, TIERS, SEA, DEEP_Y, ABYSS_Y, UNLOADED, DIRS, DIR_TURNS, BELTS, BELT_R, dirOf, doorId, turnBox, rockAt, machineBlock, ckey, ORES, RELAY, BOSS, BUNKER, TREE, MINE, ENV, MARSH, WORKS, TOWER } from './blocks.js';
import { ITEMS, BUILD, PLANS, PLAN, BUILD_PLAN, AMMO, RECIPES, STATIONS, dropOf, KIT_BELT } from './items.js';
import { MODELS } from './mesher.js';
import { guidePages, an } from './guide.js';
import { QUESTS, questFacts, questNow, questStep } from './quests.js';
import { noteDrops } from './book.js';
import { laySearch, LAY } from './lay.js';
import { createGen } from './worldgen.js';
import { World } from './world.js';
import { TexSet, texBoxes } from './tex.js';
import { Sky } from './sky.js';
import { Player, Stations, MAX_HP, quickId } from './player.js';
import { Guns, overShoulder } from './guns.js';
import { Bow } from './bow.js';
import { Wrist, BELT_COLORS } from './wrist.js';
import { Quick } from './quick.js';
import { IconBatch } from './cargo.js';
import { DISMANTLE, SELECT, layoutItem } from './hud.js';
import { TopView, TOP } from './topview.js';
import { layoutId, layoutTimes } from './layout.js';
import { Factory, FCFG, MACHINES, STEP, takesTop } from './factory.js';
import { GRADES, makeInst, rollGrade, wear, broken, mod, gstat, gunWhole, gunLacks, ATT_DROP, rollAttach, ATTACH, attMod, attWear } from './quality.js';
import { makeBody, moveBody, hits } from './physics.js';
import { Mobs, MOBS, CFG_SPAWN, PATROL, CLOUD, levelIn, armorIn } from './mobs.js';
import { RESEARCH, nodeOfBuild, nodeSeen, researchFromOld } from './research.js';
import { nodeIcon } from './resui.js';
import { XP, LEVEL_MAX, xpFor, addXp, points, perk, ALARM, alarmStep, alarmShot } from './perks.js';

// Что падает с выбитого модуля машины: [предмет, сколько, вероятность у обычной машины].
const TROPHY = { optics: ['lens', 1, 0.35], cell: ['powercell', 1, 0.35], gun: ['gun_blank', 1, 0.3], plate: ['plate_steel', 2, 1],
  quake: ['gear_iron', 2, 0.6], bay: ['powercell', 1, 0.5], uplink: ['lens', 1, 0.5], emitter: ['powercell', 1, 0.7], tank: ['sulfur', 4, 1] };
noteDrops(MOBS, TROPHY);                 // раздел RECIPES пишет, с каких машин и модулей что падает
import { heldModel, HAND_PROBES } from './models.js';
import { Hand, POSE, gripAt } from './hands.js';
import { Works } from './works.js';
import { Events } from './events.js';
import { Pins } from './pins.js';

// Правила игры: тело игрока в мире, копание и стройка, бой, станки, смерть и возрождение, сохранение.
// Ввод сюда приходит уже разобранным (см. ctl в main.js): где голова, где руки и что нажато — правилам
// всё равно, шлем это или мышь с клавиатурой.

export const CFG = {
  reach: 4.6,            // на сколько метров дотягивается луч руки
  walk: 4.3,             // скорость ходьбы, м/с
  swim: 2.6,
  jump: 7.6,             // прыжок (на экране): чуть выше одного блока
  radius: 0.3,           // «толщина» игрока
  strikeSpeed: 1.7,      // с какой скорости взмах инструментом в шлеме считается ударом по блоку, м/с
  strikeWork: 0.45,      // один такой удар — как столько секунд копания зажатым курком
  strikeCd: 0.2,
  // Сила удара — от скорости рабочего конца: strikeFull м/с — удар в полную силу (×1), слабый тычок даёт
  // не меньше strikePow[0], удар со всего замаха — не больше strikePow[1]. От силы зависит, сколько блока
  // снимает удар, сколько летит осколков, как громко звучит и как сильно отдаёт в руку.
  strikeFull: 4.3,
  strikePow: [0.35, 2],
  ladderUp: 2.8,         // на экране по лестнице вверх, м/с (идти в стену или держать прыжок)
  ladderDown: 2,         // и вниз, если ничего не делать; в шлеме — если не держаться руками
  grabReach: 0.28,       // как близко рука должна быть к перекладине или к краю блока, чтобы схватиться, м
  ledgeMin: 1.2,         // за край ниже этого над ногами не хватаются: туда тело поднимается само
  // Уступы на экране (в шлеме за край хватаются руками — см. grip). В прыжке, идя в стену, игрок хватается за
  // край блока, если тот над ногами в пределах ledgeReach; висит — ноги на ledgeDrop ниже края.
  ledgeReach: [1.25, 2.1],
  ledgeDrop: 1.45,
  ledgeSide: 1.7,        // вдоль края, м/с
  ledgeUp: 0.34,         // сколько секунд занимает перелезть через край
  ledgeStep: 0.18,       // и перехватиться на соседний край блоком выше или ниже
  ledgeDown: 0.36,       // и спуститься с края, повиснув на нём
  ledgeCool: 0.4,        // после того как отпустил край, столько секунд за него не схватиться
  ledgeFall: 11,         // падая быстрее этого (м/с), за край уже не схватиться
  handSkin: 0.035,       // на сколько нарисованная рука и предмет не доходят до блока, м
  handFree: 2,           // нарисованная рука отстала от настоящей дальше этого — больше не удерживается, м
  strikeAhead: 0.3,      // на сколько метров дальше конца инструмента «достаёт» взмах
  slashSpeed: 2.2,       // с какой скорости взмах оружием ранит, м/с
  slashFull: 5,          // скорость взмаха, дающая полный урон предмета; быстрее — урон тот же
  slashGap: 0.25,        // пауза между попаданиями по разным врагам: одним взмахом всю стаю не выкосить
  deskSwing: 0.5,       // пауза между ударами на экране, с
  meleeReach: 2.7,       // дальность удара на экране
  regenDelay: 8,         // через сколько секунд без урона здоровье начинает восстанавливаться
  regen: 1.2,            // единиц в секунду
  fallFree: 4.5,         // с такой высоты падение ещё безопасно, блоков
  fallDmg: 7,            // урон за каждый блок сверх неё
  saveEvery: 15,
};

// Инструмент описан рукоятью вверх; в руке он наклонён вперёд: в шлеме — относительно луча контроллера,
// на экране — относительно взгляда.
const TOOL_TILT = new THREE.Matrix4().makeRotationX(-50 * Math.PI / 180);
const DESK_TILT = new THREE.Matrix4().makeRotationX(-0.5);
const soundOf = (b) => (b.tool === 'axe' ? 'wood' : b.shape === 'cross' || b.tint === 'leaves' || b.tint === 'needles' ? 'leaf' : b.tool === 'pick' && b.need >= 0 ? 'stone' : 'soft');
const TREE_HINT = (vr) => (vr ? 'Hold the grip button and hit a tree trunk to get logs' : 'Hit a tree trunk to get logs');
const ctlHint = (vr) => `The arrow shows where a machine puts out: ${vr ? 'A turns it, a short press of B puts the project away' : 'R turns it'}. Open a machine with ${vr ? 'the trigger of the other hand' : 'F'} — its menu can turn it too`;
const WORN = (it) => `${it.name} is worn out — repair it at an anvil or a gun bench`;
// где в своей клетке сама лестница: у стены, для каждого из четырёх положений
const LADDER_BOX = DIR_TURNS.map((n) => turnBox([0.84, 0, 0.1, 1, 1, 0.9], n));
const GRAB_AT = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];
const REPLACE = (id) => id === B.AIR || id === B.WATER || BLOCKS[id]?.shape === 'cross';
const BELT_TOP = BLOCKS[machineBlock('belt', 0)].box[0][4];      // высота ленты

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _c = new THREE.Color();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _q = new THREE.Quaternion();
const _grip = { x: 0, y: 0, z: 0 };
const _lp = { x: 0, y: 0, z: 0 };      // где висит тело на уступе (Game.ledgePose)
const NO_PROBES = [];
const NO_OUT = new Set(['boiler', 'generator', 'turret']);      // машины, которые ничего не выдают в клетку перед собой
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const _hit = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };
const UP = new THREE.Vector3(0, 1, 0);
const TURN_CW = [2, 3, 1, 0];      // направление после четверти оборота по часовой стрелке (см. DIRS)
const _spot = { x: 0, y: 0, z: 0, free: false, ok: false };
const _ray = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };
// Куда пришёлся удар по блоку: точка, откуда летят осколки, сторона, куда они летят, и сила удара (см. CFG.strikePow).
const _blow = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, k: 1 };
// тот же цвет темнее или светлее: осколки одного блока не одного тона
const shade = (c, k) => (Math.min(255, Math.round(((c >> 16) & 255) * k)) << 16) | (Math.min(255, Math.round(((c >> 8) & 255) * k)) << 8) | Math.min(255, Math.round((c & 255) * k));
const _open = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };     // луч вдоль инструмента или ствола: что откроет курок
// Что лежит в тайниках бункеров: [предмет, от, до]. Тайник даёт две обычные вещи; в хранилище — ещё одну редкую.
const CACHE_LOOT = [['ingot_iron', 6, 12], ['gear_iron', 6, 10], ['sheet_copper', 6, 10], ['ingot_lead', 8, 14], ['coal', 16, 30], ['niter', 10, 20],
  ['powder', 12, 24], ['round_lead', 24, 48], ['bandage', 2, 4], ['scrap', 6, 12], ['ingot_zinc', 4, 8], ['glass', 4, 8]];
const CACHE_RARE = [['filter', 2, 3], ['ingot_steel', 4, 8], ['round_fmj', 24, 40], ['plate_steel', 2, 4], ['lens', 1, 2], ['powercell', 1, 1], ['gun_blank', 1, 1]];
const SWAPS = { splitter: 'belt', belt: 'splitter' };      // проект в руке → что он заменяет собой на месте
const _lay = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };      // луч прокладки конвейера: он длиннее руки
const _e = new Float64Array(16);
const _face = new THREE.Vector3();
const _stabA = new THREE.Vector3(), _stabB = new THREE.Vector3(), _stabD = new THREE.Vector3();
const BLADE_IT = { kind: 'weapon' };      // штык достаёт на экране так же далеко, как клинок (mobInAim)

function pose(x, y, z, s = 1) {
  _e.fill(0);
  _e[0] = _e[5] = _e[10] = s; _e[15] = 1;
  _e[12] = x; _e[13] = y; _e[14] = z;
  return _e;
}

// Блок станка по его виду (верстак, печь…) — чтобы поставить его заново по сохранению (Game.repair).
const STATION_BLOCK = {};
BLOCKS.forEach((q, i) => { if (q?.station && !(q.station in STATION_BLOCK)) STATION_BLOCK[q.station] = i; });

const _domes = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], _dlist = [];
export class Game {
  constructor({ scene, camera, fx, sfx, hud, ui, store, hooks }) {
    this.scene = scene; this.camera = camera; this.fx = fx; this.sfx = sfx; this.hud = hud; this.ui = ui;
    this.store = store;
    this.hooks = hooks;               // { pulse(hand, strength, ms), teleport(x, y, z), menu(open) }
    this.player = new Player();
    this.stations = new Stations();
    this.body = makeBody(CFG.radius, 1.8);
    this.head = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.player.body = this.body; this.player.head = this.head; this.player.vel = this.vel;
    this.spawn = { x: 0, y: 80, z: 0 };
    this.state = 'loading';           // loading — мир вокруг ещё строится; play; dead
    this.dead = false;
    this.deadT = 0;
    this.radius = 5;
    this.world = null; this.sky = null; this.gen = null;
    this.lit = new BoxBatch(scene, 4000);
    // фото-материалы на блоках и коробках: настройка игрока (кнопка в меню), по умолчанию включены
    this.tex = new TexSet();
    this.texLit = texBoxes(this.lit.mesh.material, this.tex);
    this.textures = true;
    try { this.textures = localStorage.getItem('frontier:textures') !== '0'; } catch { /* нет хранилища — как есть */ }
    this.setTextures(this.textures, false);
    // рёбра кубов — тоже настройка игрока: 0 — нет, 1 — скос и тень внутренних углов, 2 — ещё и мягкий стык
    // пород. По умолчанию 1: полный уровень в шлеме ещё не замерен
    this.edges = 1;
    try { const v = localStorage.getItem('frontier:edges'); if (v !== null) this.edges = Math.max(0, Math.min(2, +v || 0)); } catch { /* нет хранилища — как есть */ }
    this.glow = new BoxBatch(scene, 500, { glow: true });
    // голограмма стройки: полупрозрачная машина там, где она встанет, и красная подсветка того, что разберут
    this.holo = new BoxBatch(scene, 128, { glow: true });
    this.icons = new IconBatch(scene);       // значки груза на лентах рядом с игроком
    // воздушные купола (машина dome): прозрачные сферы вокруг трёх ближайших
    this.domes = []; this._dt = -1; this.inDome = false; this.domeK = 0;
    // Стенка купола. Снаружи пузырь читается по краю: стенка ярче там, где взгляд скользит вдоль неё. Изнутри
    // взгляд упирается в стенку почти прямо, и края нет — поэтому на ней сетка из меридианов и параллелей: издалека
    // она видна поясом над землёй, а вблизи (подошёл к границе) проступает вся. Где купол кончается на земле,
    // показывает ещё и линия в шейдере мира (World.setDomes).
    const domeGeo = new THREE.SphereGeometry(1, 64, 32), domeMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { k: { value: 1 } },
      vertexShader: /* glsl */`varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vD;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position; vD = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: /* glsl */`uniform float k; varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vD;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float a = 0.035 + 0.42 * f * f * f;
  // пояс над землёй (по высоте на сфере) и близость к глазам
  float band = 1.0 - smoothstep(0.1, 0.46, abs(vP.y - 0.1)), near = 1.0 - smoothstep(3.0, 14.0, vD);
  float show = 0.2 * band + 0.42 * near;
  if (show > 0.004) {
    // сетка 48 × 24 клетки; линия не тоньше ~1.3 пикселя, вблизи — около 8 см
    vec2 g = vec2(atan(vP.z, vP.x), asin(clamp(vP.y, -1.0, 1.0))) * 7.639437;
    vec2 w = max(vec2(0.012), fwidth(g) * 1.3), d = abs(fract(g + 0.5) - 0.5);
    float mer = (1.0 - smoothstep(w.x * 0.6, w.x, d.x)) * (1.0 - smoothstep(0.85, 0.97, abs(vP.y)));
    a += max(mer, 1.0 - smoothstep(w.y * 0.6, w.y, d.y)) * show;
  }
  gl_FragColor = vec4(0.56, 0.91, 1.0, a * k);
}`,
    });
    this.domeMesh = [0, 1, 2].map(() => { const m = new THREE.Mesh(domeGeo, domeMat); m.visible = false; m.frustumCulled = false; m.renderOrder = 5; scene.add(m); return m; });
    Object.assign(this.holo.mesh.material, { transparent: true, opacity: 0.55 });
    this.holo.mesh.renderOrder = 5;
    this.build = null;        // что «в руке» со вкладки BUILD: вид машины, 'dismantle' или null
    // облака дыма и газа: клубы — полупрозрачные коробки, а когда голова внутри — ещё и пелена перед глазами
    this.haze = new BoxBatch(scene, 96, { glow: true });
    Object.assign(this.haze.mesh.material, { transparent: true, opacity: 0.5, depthWrite: false });
    this.haze.mesh.renderOrder = 4;
    this.veil = new THREE.Mesh(new THREE.SphereGeometry(0.33, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xb8bcc0, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.veil.renderOrder = 998; this.veil.frustumCulled = false; this.veil.visible = false;
    camera.add(this.veil);
    this.clouds = [];         // { kind, x, y, z, r, life, age, seed }
    this.buildDir = -1;       // куда проект смотрит выходом: -1 — туда же, куда игрок; 0..3 — повёрнут кнопкой
    this.turnAt = '';         // клетка, в которой ленту повернули кнопкой: там её ход не подбирается сам
    this.openT = null;        // что откроет курок главной руки в шлеме (луч руки или инструмента) — см. aim
    this.hush = false;        // курок с оружием в руке только что открыл сундук: до отпускания выстрела нет
    this.lay = null;          // конвейер, который сейчас прокладывают (кнопка зажата): начало, путь, хватает ли деталей
    scene.add(new THREE.AmbientLight(0xffffff, Math.PI * 0.62));
    const sun = new THREE.DirectionalLight(0xffffff, Math.PI * 0.5);
    sun.position.set(0.4, 1, 0.3);
    scene.add(sun);
    this.mobs = new Mobs(this, this.lit, this.glow);
    this.guns = new Guns(this);
    this.bow = new Bow(this);
    this.factory = new Factory(this.host());
    this.wrist = new Wrist(scene, camera, hud.root);
    this.quick = new Quick(this, scene, camera);
    this.top = new TopView(this, scene);      // вид сверху на завод, рамка выделения и макеты (topview.js)
    this.pins = new Pins(this, scene);        // метки входа, оставшиеся от построенных макетов (pins.js)
    this.eye = new THREE.Vector3();           // откуда на самом деле смотрит камера (в виде сверху — не из головы)
    this.qback = -1;                  // ячейка пояса, что была выбрана до взятого из быстрого меню
    this.lampZone = [false, false];           // рука у головы — там включают налобный фонарь
    this.mask = { main: false, off: false };      // рука, чьё нажатие ушло на оружие за спиной: до отпускания молчит
    this.slingZone = { main: false, off: false };
    this.slingKey = undefined;        // о каком главном оружии уже сказано
    this.cards = [];                  // карточки, которые ждут показа (см. card)
    this.told = new Set();            // подсказки, уже сказанные в этот заход
    this.humT = 0;
    this.beltNow = -1;                // пояс, в котором игрок был кадр назад
    this.posts = new Map();           // столбы света на границе пояса: номер столба → высота земли под ним
    this.postsAt = 0;
    this.auditT = 0;

    // рамка вокруг блока под прицелом и «трещины» — тёмная коробка, которая проступает по мере копания
    this.frame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004)),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, fog: false, toneMapped: false }),
    );
    this.crack = new THREE.Mesh(new THREE.BoxGeometry(1.01, 1.01, 1.01),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.frame.visible = this.crack.visible = false;
    scene.add(this.frame, this.crack);

    this.target = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };
    this.dig = { x: 0, y: -1, z: 0, t: 0, hitT: 0, idle: 0 };
    this.denyT = 0;
    this.useCd = 0;
    this.swing = 0;                   // фаза взмаха на экране, 1 → 0
    this.strikeCd = 0;
    this.crackKick = 0;               // трещины вспыхивают от удара, 1 → 0
    this.workRes = '';                // чем кончился последний удар по блоку: 'deny', 'hit', 'break'
    this.slashCd = 0;
    this.stabPrev = new THREE.Vector3(); this.stabAt = 0;      // штык: где было остриё кадром раньше и когда
    this.gripHintT = 0;
    // лазание: за что держится каждая рука (главная, вторая) и на сколько тело подтянули за кадр
    this.grab = [{ on: false, x: 0, y: 0, z: 0, ladder: false }, { on: false, x: 0, y: 0, z: 0, ladder: false }];
    this.grabLead = 0;
    this.pull = new THREE.Vector3();
    // уступ, на котором игрок висит на экране: d — в какой стороне стена (DIRS), (cx, cz) — её блок, top — высота
    // края; go — переход (схватился, перехватился, перелезает, спускается): тело едет из одной точки в другую
    this.ledge = { on: false, d: 0, cx: 0, cz: 0, top: 0, t: 0, cool: 0, go: null, crouchWas: false, jumpWas: false };
    // где нарисована каждая кисть, когда настоящая ушла в блок (см. pushOut)
    this.shown = [{ x: 0, y: 0, z: 0, ok: false }, { x: 0, y: 0, z: 0, ok: false }];
    this.tip = [new THREE.Vector3(), new THREE.Vector3()];
    this.tipOk = [false, false];
    this.hurtCd = 0;
    this.sinceHurt = 99;
    this.standT = 0;                  // через сколько секунд «последний рубеж» брони сработает снова
    this.wornT = 0;
    this.armorTold = -1;
    this.modTold = new Set();
    this.near = new Map();
    this.nearT = 0;
    this.saveT = CFG.saveEvery;
    this.saved = null; this.storeOther = null; this.storeScanAt = 0; this.storeOwn = 0; this.saveWarnAt = 0; this.saveFullTold = false;      // место под сохранение меряется заново
    this.keepAsk();
    this.quest = null; this.questInfo = null; this.questAge = 0; this.questNag = 0; this.questSaid = '';
    this.stepT = 0;
    this.wasNight = false;
    this.under = 0;
    this.water = false;
    this.id = '';
    this.seed = 0;
  }

  // ------------------------------------------------------------------ мир и сохранение

  // save — разобранное сохранение или null (новый мир); wipe — id миров, правки которых надо стереть;
  // id — под каким именем лежат правки блоков и сохранение этого мира.
  start(save, seed, wipe = null, id = null) {
    this.drop(true);
    this.seed = save ? save.seed : seed;
    this.id = id || save?.id || `w${seed}`;
    this.gen = createGen(this.seed);
    this.world = new World(this.scene, { seed: this.seed, id: this.id, wipe, radius: this.radius, tex: this.tex });
    this.world.setTextures(this.textures);
    this.world.setEdges(this.edges);
    this.sky = new Sky(this.scene, this.world);
    this.mobs.clear();
    this.wrist.clear();
    this.build = null;
    this.top.reset();
    this.beltNow = -1;
    this.relays = new Set(save?.relays || []);      // сломанные ретрансляторы: «пояс:номер»
    this.bosses = new Set(save?.bosses || []);      // пояса, чей директор побеждён
    this.bunkers = new Set(save?.bunkers || []);    // бункеры, с терминала которых чертёж уже снят: «пояс:номер»
    this.guardsDown = new Set(save?.guards || []);  // убитые охранники бункеров: «пояс:номер:пост» — они не возвращаются
    this.towers = new Set(save?.towers || []);      // радиовышки, чья станция сломана: «пояс:номер»
    this.towerK = []; this.towerSum();
    this.quest = null; this.questInfo = null; this.questAge = 0; this.questNag = 0; this.questSaid = '';
    this.ledge.on = false; this.ledge.go = null;
    this.guardT = 0;
    this.works = new Works(this, save?.works);      // заводы машин: остановленные, штурм, угроза и рейд (works.js)
    this.pins.load(save?.pins);
    this.events = new Events(this, save?.events);   // редкие события: падение аппарата, грузовой ящик, метеорит, одиночка, буря (events.js)
    this.saplings = new Map(save?.saplings || []);  // саженцы: «x,y,z» → сколько секунд осталось расти
    this.beacon = save?.beacon || null;             // включённый маяк возрождения: { x, y, z — блок, sx, sy, sz — где встать }
    this.heat = (save?.heat || []).map((v) => +v || 0);   // тревога поясов, 0..100 (perks.js ALARM)
    this.squadT = 20; this.paceK = 1; this.quiet = 0;
    if (save?.heavyT > 0) this.mobs.heavyT = save.heavyT;      // часы тяжёлых машин идут дальше, а не заново с каждой загрузкой
    this.mines = []; this.mineT = 0; this.beepT = 0; this.boomQ = []; this.mineHit = null;      // мины рядом с игроком: [x, y, z, …]
    this.clouds.length = 0; this.smokeK = 0; this.gasK = 0; this.gasT = 0; this.empT = 0; this.kickX = 0; this.kickZ = 0;
    this.nades = [];          // брошенные гранаты: { x, y, z, vx, vy, vz, t — до взрыва, it }
    this.turrets = []; this._tt = -1;
    this.rustK = 1; this.marshK = 0; this.airT = 0; this.acidK = 0; this.acidT = 0; this.cartWarn = 0; this.coldWarn = 0; this.coldT = 0; this.frostK = 1; this.frostDud = 1; this.coldK = 0; this.throwCd = 0; this.armed = false;
    this.handV = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, ok: false };
    this.treeT = 0;
    this.alarmT = 0;
    this.bossT = 0;
    this.posts.clear();
    this.guns.hold(null);
    this.bow.clear();
    this.lampZone = [false, false];
    this.player.load(save?.player);
    this.stations.load(save?.stations);
    this.factory.load(save?.factory);      // пока игрока не было в игре, завод стоял
    // станки и машины, лежавшие в сумке старого сохранения, разобраны на детали (Player.load): их грейд — в запас
    for (const q of this.player.oldSpare || []) this.factory.keepSpare(q.kind, q);
    this.player.oldSpare = [];
    // дробление стало чертежом: у кого конструктор уже дробит руду (рецепт выбран — без чертежа его не выбрать),
    // тот его знает
    for (const e of this.factory.ents.values()) if (e.kind === 'maker' && e.grp === 'crush' && e.rec >= 0) { this.player.plans.add('crush'); break; }
    // сохранение до исследований: к тому, что игрок держал в руках (Player.load), — узлы стоящих у него машин
    if (save?.player && !Array.isArray(save.player.research)) {
      const built = new Set([...this.factory.ents.values()].map((e) => (e.kind === 'chest' ? '' : e.kind)).filter(Boolean));
      for (const id of researchFromOld(this.player.known, built, this.player.layouts.length > 0)) this.player.research.add(id);
    }
    this.resVis = new Set(RESEARCH.filter((n) => nodeSeen(n, this.player)).map((n) => n.id));
    this.resSeen = this.resVis.size;
    this.repairPlan();
    if (save) {
      this.sky.time = save.time || 0;
      this.spawn = save.spawn;
      this.at = save.pos;
    } else {
      this.at = null;
      this.world.onReady = (s) => { this.spawn = { x: s.x + 0.5, y: s.y, z: s.z + 0.5 }; this.at = null; this.world.setCenter(s.x, s.z); };
    }
    this.state = 'loading';
    this.dead = false;
    this.fresh = !save;
    this.player.hp = save?.player?.hp ?? MAX_HP;
    if (this.at) this.world.setCenter(this.at[0], this.at[2]);
    this.hud.vKey = this.hud.bKey = '';
    this.ui.fresh = this.ui.chapter = '';
  }

  // Бросить мир: flush — дописав правки блоков, иначе как есть (мир удаляют).
  drop(flush) {
    this.world?.dispose(flush);
    this.world = null;
    if (this.sky) this.scene.remove(this.sky.group);
    this.sky = null;
  }

  save() {
    if (!this.world || this.state === 'loading') return;
    const b = this.body;
    const st = this.store, key = 'save:' + this.id, json = JSON.stringify({
      v: 1, seed: this.seed, id: this.id, time: this.sky.time, spawn: this.spawn,
      pos: this.dead ? this.home() : [b.x, b.y, b.z],
      player: this.player.save(), stations: this.stations.save(), factory: this.factory.save(), relays: [...this.relays], bosses: [...this.bosses], bunkers: [...this.bunkers], events: this.events.save(), pins: this.pins.save(), heavyT: Number.isFinite(this.mobs.heavyT) ? Math.round(this.mobs.heavyT) : 0, guards: [...this.guardsDown], towers: [...this.towers], works: this.works.save(), saplings: [...this.saplings], heat: Array.from(this.heat, (v) => Math.round(v || 0)), beacon: this.beacon,
    });
    // Сколько места занято. Предел у localStorage общий на весь сайт, поэтому чужое (другие миры и игры) меряется
    // раз в минуту — читать всё хранилище на каждое сохранение дорого, — а своё известно по длине записи.
    const now = performance.now();
    if (this.storeOther == null || now >= this.storeScanAt) {
      this.storeOther = st.used?.(key) ?? 0; this.storeScanAt = now + 60000;
      // место на устройстве под всё, что хранит сайт (правки мира — там): браузер отвечает не сразу
      globalThis.navigator?.storage?.estimate?.().then((e) => { if (e && e.quota > 0) this.disk = { usage: e.usage || 0, quota: e.quota }; }).catch(() => {});
    }
    const ok = st.set(key, json) !== false;
    if (ok) this.storeOwn = json.length;
    else {
      // не записалось: в хранилище осталась прежняя запись; заодно сверяется, сколько занято на самом деле
      this.storeOwn = st.get(key, '').length;
      this.storeOther = st.used?.(key) ?? 0;
    }
    this.saved = { ok, size: json.length, used: this.storeOther + this.storeOwn, limit: st.limit || 0 };
    this.saveWarn(this.saved);
    this.world.save();
  }

  // Место под сохранение: { ok — последняя запись прошла, size — знаков в сохранении этого мира, used — занято на
  // сайте всего, limit — предел (0 — неизвестен) }. До первого сохранения — по тому, что уже лежит в хранилище.
  storage() {
    if (!this.saved && this.id) {
      const st = this.store, own = st.get('save:' + this.id, '').length;
      this.saved = { ok: true, size: own, used: st.used?.() ?? own, limit: st.limit || 0 };
    }
    // Изменённые блоки мира лежат отдельно — в IndexedDB, по 8 байт на блок; в предел localStorage они не входят,
    // их предел — место на устройстве (disk: { usage, quota } от браузера, если он его сообщает).
    const s = this.saved;
    if (s) { s.blocks = this.world?.stored?.blocks || 0; s.edits = s.blocks * 8; s.disk = this.disk || null; s.kept = this.kept; }
    return s;
  }

  // Блоки мира лежат отдельно от сохранения (IndexedDB) и могут пропасть: все — если браузер стёр базу, последние —
  // если вкладку закрыли раньше, чем они записались. Тогда машина или сундук в сохранении есть, а блока в мире нет.
  // План сверки: чанк → [x, y, z…] клеток, где по сохранению стоят машины, станки, сундуки, ящик погибшего и маяк.
  // Чанк сверяется один раз за заход, когда приходит (repair); поставленное в этом заходе ставится с блоком и так.
  repairPlan() {
    const plan = this.repairs = new Map();
    this.repairQ = []; this.repairTold = false;
    const add = (x, y, z) => { const k = ckey(x >> 4, z >> 4), a = plan.get(k); if (a) a.push(x, y, z); else plan.set(k, [x, y, z]); };
    for (const e of this.factory.ents.values()) add(e.x, e.y, e.z);
    for (const s of this.stations.map.values()) add(s.x, s.y, s.z);
    if (this.beacon) add(this.beacon.x, this.beacon.y, this.beacon.z);
    this.world.onChunk = (k) => { if (plan.has(k)) this.repairQ.push(k); };
  }

  // Какой блок по сохранению должен стоять в клетке и стоит ли там уже такой: id блока, который надо поставить,
  // или -1. Машина того же вида, повёрнутая иначе, и сундук другого вида не трогаются: блок там есть.
  repairBlock(x, y, z, b) {
    const info = BLOCKS[b], e = this.factory.get(x, y, z);
    if (e) return info?.machine === e.kind ? -1 : machineBlock(e.kind, e.d) ?? -1;
    const s = this.stations.map.get(Stations.key(x, y, z)), bc = this.beacon;
    if (!s) return bc && bc.x === x && bc.y === y && bc.z === z && b !== B.BEACON ? B.BEACON : -1;
    if (s.kind === 'chest') return info?.chest ? -1 : s.sec ? B.CHEST_SEC : s.as === 'chest_stone' ? B.CHEST_STONE : B.CHEST;
    if (s.kind === 'crate') return b === B.CRATE ? -1 : B.CRATE;
    return info?.station === s.kind ? -1 : STATION_BLOCK[s.kind] ?? -1;
  }

  // Сверить пришедшие чанки с сохранением и поставить пропавшие блоки заново (см. repairPlan).
  repair() {
    const w = this.world, list = [];
    for (const k of this.repairQ) {
      const a = this.repairs.get(k);
      if (!a) continue;
      this.repairs.delete(k);
      for (let i = 0; i < a.length; i += 3) {
        const b = w.getBlock(a[i], a[i + 1], a[i + 2]), id = b === UNLOADED ? -1 : this.repairBlock(a[i], a[i + 1], a[i + 2], b);
        if (id >= 0) list.push(a[i], a[i + 1], a[i + 2], id);
      }
    }
    this.repairQ.length = 0;
    if (!list.length) return;
    // пропало всё (в базе блоков пусто) — сказать один раз; мелкое расхождение чинится молча
    const all = !this.repairTold && w.stored && !w.stored.blocks;
    w.setBlocks(list);
    if (all) {
      this.repairTold = true;
      this.hud.msg('The browser has erased the blocks of this world. Machines, benches and chests are put back from the save as you come near; walls and tunnels are gone', '#ffd24a', 14);
      this.sfx.deny();
    }
  }

  // Попросить браузер не удалять данные сайта, когда на устройстве кончается место: изменённые блоки мира лежат
  // в IndexedDB, а её браузер вправе стереть целиком. Chromium решает сам и молча (по тому, как часто сайтом
  // пользуются, в закладках ли он, установлен ли), поэтому просим при каждом входе в мир. this.kept: true — обещал
  // беречь, false — отказал, undefined — не умеет или ещё не ответил.
  keepAsk() {
    const st = globalThis.navigator?.storage;
    if (!st?.persist || !st.persisted) return;
    st.persisted().then((k) => k || st.persist()).then((k) => { this.kept = !!k; }).catch(() => {});
  }

  // Сказать игроку, что сохранение не записалось (не чаще раза в минуту) или что место кончается (один раз).
  saveWarn(s) {
    const now = performance.now() / 1000, mb = (n) => (n / 1048576).toFixed(n < 104858 ? 2 : 1);
    if (!s.ok) {
      if (now < (this.saveWarnAt || 0)) return;
      this.saveWarnAt = now + 60;
      this.hud.msg(s.limit ? `NOT SAVED: the browser storage is full — this world needs ${mb(s.size)} MB, ${mb(Math.max(0, s.limit - s.used))} MB free of ${mb(s.limit)}. Delete an old world or dismantle part of the factory` : 'NOT SAVED: the browser storage is closed', '#ff6a5a', 12);
      this.sfx.deny();
    } else if (s.limit && s.used >= s.limit * 0.8 && !this.saveFullTold) {
      this.saveFullTold = true;
      this.hud.msg(`The browser storage is ${Math.round((s.used / s.limit) * 100)}% full: ${mb(s.limit - s.used)} MB left for saves — see the corner of the menu`, '#ffd24a', 9);
    }
  }

  // Что завод знает о мире (см. factory.js): сундуки рядом с машинами и руда под бурами.
  host() {
    return {
      chest: (x, y, z) => {
        const s = this.stations.map.get(`${x},${y},${z}`);
        if (s) return s.kind === 'chest' ? s : null;
        const id = this.world ? this.world.getBlock(x, y, z) : 0, info = BLOCKS[id];
        return info?.chest ? this.stations.chest(x, y, z, info.sec, id === B.CHEST_STONE) : null;
      },
      findOre: (x, y, z, side, depth) => this.oreUnder(x, y, z, side, depth),
      dig: (x, y, z) => !!this.world && this.world.setBlock(x, y, z, rockAt(y)),
    };
  }

  // Руда под буром: колонки вокруг него на S в стороны и D вниз (у каждого вида бура свои), сверху вниз:
  // [[x, y, z, предмет]…]. undefined — мир там не загружен.
  oreUnder(x, y, z, S = FCFG.drillSide, D = FCFG.drillDepth) {
    const w = this.world, list = [];
    if (!w) return undefined;
    for (let dy = 1; dy <= D && y - dy >= 1; dy++) {
      for (let dz = -S; dz <= S; dz++) {
        for (let dx = -S; dx <= S; dx++) {
          const id = w.getBlock(x + dx, y - dy, z + dz);
          if (id === UNLOADED) return undefined;
          const info = BLOCKS[id];
          if (!info || info.ore < 0 || !info.drop) continue;
          if (this.sealed(id, x + dx, z + dz)) list.sealed = true;      // запечатанную руду бур не берёт
          else list.push([x + dx, y - dy, z + dz, info.drop[0]]);
        }
      }
    }
    return list;
  }

  // ------------------------------------------------------------------ ретрансляторы и запечатанная руда

  // Сколько ретрансляторов пояса уже сломано.
  relaysDown(belt) {
    let n = 0;
    for (let i = 0; i < RELAY.per; i++) if (this.relays.has(`${belt}:${i}`)) n++;
    return n;
  }

  // Сломаны ли все ретрансляторы: тогда запечатанная ими руда открыта во всех поясах.
  relaysOpen() { return this.relaysDown(RELAY.belt) >= RELAY.per; }

  // Чем запечатана эта руда — что надо сделать, чтобы её взять ('' — она свободна). В Котловине свободна любая.
  sealed(id, x, z) {
    const ore = BLOCKS[id]?.ore, o = ore >= 0 ? ORES[ore] : null;
    if (!o || (!o.seal && !o.boss) || this.gen.beltAt(x, z) < 1) return '';
    if (o.seal && !this.relaysOpen()) return `break the ${RELAY.per} relays of the ${BELTS[RELAY.belt]} (${this.relaysDown(RELAY.belt)} down)`;
    if (o.boss && !this.bosses.has(o.boss)) return `defeat the Director of the ${BELTS[o.boss]}`;
    return '';
  }

  // Ближайший стоящий ретранслятор среди поясов не дальше maxBelt: { s, d } или null.
  nearRelay(x, z, maxBelt = 99) {
    let best = null, bd = Infinity;
    for (const s of this.gen.relays()) {
      if (s.belt > maxBelt || this.relays.has(`${s.belt}:${s.i}`)) continue;
      const d = Math.hypot(s.x + 0.5 - x, s.z + 0.5 - z);
      if (d < bd) { bd = d; best = s; }
    }
    return best && { s: best, d: bd };
  }

  // Ядро ретранслятора сломано.
  relayDown(x, z) {
    const s = this.gen.relays().find((q) => Math.abs(q.x - x) <= 2 && Math.abs(q.z - z) <= 2);
    if (!s || this.relays.has(`${s.belt}:${s.i}`)) return;
    this.relays.add(`${s.belt}:${s.i}`);
    this.gainXp(XP.relay);
    const n = this.relaysDown(s.belt);
    this.sfx.crate();
    if (n < RELAY.per) this.hud.msg(`Relay down: ${n} of ${RELAY.per} in the ${BELTS[s.belt]}`, '#ffd24a', 6);
    else this.hud.msg(`All relays down: ${this.sealNames()} can be mined and drilled in every belt`, '#9ff0c0', 9);      // буры заметят это сами (factory.js)
    this.save();
  }

  sealNames() { const a = ORES.filter((o) => o.seal).map((o) => o.name.toLowerCase()); return a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0] || ''; }

  // Ретранслятор зовёт охрану, пока игрок рядом с ним на поверхности.
  relayAlarm(dt) {
    this.alarmT -= dt;
    if (this.alarmT > 0 || this.dead || !this.mobs.enabled) return;
    this.alarmT = 1;
    const b = this.body, r = this.nearRelay(b.x, b.z);
    if (!r || r.d > RELAY.alarm || b.y < r.s.y - 6) return;
    const n = this.mobs.guard(r.s.x + 0.5, r.s.y, r.s.z + 0.5, r.s.belt, Math.min(4, 1 + r.s.belt));
    if (n) { this.alarmT = RELAY.again; this.hud.msg('Relay alarm: guards are coming', '#ff8a7a', 4); this.sfx.mobAlert(0); }
  }

  // ---------------------------------------------------------------- радиовышки

  // Доля сломанных станций по поясам (towerK[пояс], 0..1). В Котловине вышек нет: она живёт по Ржавым пустошам.
  towerSum() {
    const all = [], down = [];
    for (const s of this.gen.towers()) { all[s.belt] = (all[s.belt] || 0) + 1; if (this.towers.has(s.key)) down[s.belt] = (down[s.belt] || 0) + 1; }
    this.towerAll = all;
    for (let b = 0; b < BELTS.length; b++) this.towerK[b] = all[b] ? (down[b] || 0) / all[b] : 0;
    this.towerK[0] = this.towerK[1] || 0;
  }

  // Сколько станций пояса сломано.
  towersDown(belt) { return Math.round((this.towerK[belt] || 0) * (this.towerAll[belt] || 0)); }

  // Во сколько раз меньше машин в поясе из-за сломанных радиостанций (см. Mobs.update).
  towerCalm(belt) { return 1 - TOWER.calm * (this.towerK[belt] || 0); }

  // Вышка с целой станцией, в чьей запретной для стройки зоне лежит клетка (x, z); null — такой нет.
  towerAt(x, z, r = TOWER.clear) {
    for (const s of this.gen.towers()) if (Math.abs(s.x - x) <= r && Math.abs(s.z - z) <= r && !this.towers.has(s.key)) return s;
    return null;
  }

  // Ближайшая вышка с целой станцией среди поясов не дальше maxBelt: { s, d } или null.
  nearTower(x, z, maxBelt = 99) {
    let best = null, bd = Infinity;
    for (const s of this.gen.towers()) {
      if (s.belt > maxBelt || this.towers.has(s.key)) continue;
      const d = Math.hypot(s.x + 0.5 - x, s.z + 0.5 - z);
      if (d < bd) { bd = d; best = s; }
    }
    return best && { s: best, d: bd };
  }

  // Ядро радиостанции сломано: антенна падает, тревога пояса спадает, и дальше пояс слышит хуже.
  towerDown(x, z) {
    const s = this.gen.towers().find((q) => q.x === x && q.z === z);
    if (!s || this.towers.has(s.key)) return;
    this.towers.add(s.key);
    this.towerSum();
    this.gainXp(XP.tower);
    const list = [], top = s.top;
    for (let y = top + 2; y <= top + 2 + TOWER.mast; y++) list.push(s.x, y, s.z, B.AIR);
    list.push(s.x + 1, top + 3, s.z, B.AIR, s.x - 1, top + 3, s.z, B.AIR);
    this.world.setBlocks(list);
    for (let i = 0; i <= TOWER.mast; i++) { _v.set(s.x + 0.5, top + 2.5 + i, s.z + 0.5); this.fx.burst(_v, i === TOWER.mast ? 0xff5a3a : 0x8a94a0, 10, 4, 1.1); }
    this.cool(s.belt, TOWER.drop);
    const n = this.towersDown(s.belt), all = this.towerAll[s.belt];
    this.sfx.crate();
    this.fx.flash(0xffffff, 0.35);
    this.hud.msg(n < all ? `Radio station down: ${n} of ${all} in the ${BELTS[s.belt]}. The belt hears you worse and sends fewer machines` : `All radio stations of the ${BELTS[s.belt]} are down: its alarm builds ${Math.round(TOWER.quiet * 100)}% slower and ${Math.round(TOWER.calm * 100)}% fewer machines roam it`, '#9ff0c0', 9);
    this.save();
  }

  // Вышка рядом: один раз за заход — что это и как на неё лезть.
  towerHint(dt) {
    if ((this.towerT = (this.towerT || 0) - dt) > 0 || this.told.has('tower')) return;
    this.towerT = 1;
    const b = this.body, r = this.nearTower(b.x, b.z);
    if (!r || r.d > 16 || this.state !== 'play') return;
    this.tell('tower', this.ctl?.vr
      ? 'A radio tower. Its yellow ledges are for your hands: squeeze the grip at a ledge and pull yourself along and up, hand over hand, from balcony to balcony. The station is on top — break its core'
      : 'A radio tower. Stand before a yellow ledge, jump and hold forward to catch it. Hanging: left and right move along — at the end you take the ledge a step up; forward climbs over where there is room. The station is on top', 12, '#ffd24a');
  }

  setRadius(r) {
    this.radius = r;
    this.world?.setRadius(r);
  }

  // Ставит игрока в колонку (x, z): на землю, не на дерево и не в воду, если рядом есть суша.
  _land(x, y, z) {
    const w = this.world, b = this.body;
    let bx = Math.floor(x), bz = Math.floor(z), by = -1;
    if (y !== null && !hits(w, x, y, z, b.r, b.h) && w.getBlock(bx, Math.floor(y), bz) !== UNLOADED) by = y;
    else {
      // рядом ищется колонка с травой, песком или камнем сверху
      let best = Infinity;
      for (let dz = -6; dz <= 6; dz++) {
        for (let dx = -6; dx <= 6; dx++) {
          const top = w.topSolid(Math.floor(x) + dx, Math.floor(z) + dz);
          if (top < 0) continue;
          const id = w.getBlock(Math.floor(x) + dx, top, Math.floor(z) + dz), info = BLOCKS[id];
          const bad = (info.tool === 'axe' ? 50 : 0) + (w.getBlock(Math.floor(x) + dx, top + 1, Math.floor(z) + dz) === B.WATER ? 30 : 0);
          const score = dx * dx + dz * dz + bad + Math.abs(top - (y ?? top)) * 0.5;
          if (score < best) { best = score; bx = Math.floor(x) + dx; bz = Math.floor(z) + dz; by = top + 1; }
        }
      }
      x = bx + 0.5; z = bz + 0.5;
    }
    b.x = x; b.y = by < 0 ? SEA + 40 : by; b.z = z;
    b.vx = b.vy = b.vz = 0; b.peak = b.y;
    this.ledge.on = false; this.ledge.go = null;
    this.hooks.teleport(b.x, b.y, b.z);
  }

  // ------------------------------------------------------------------ движение

  // Шаг тела: wish — желаемая скорость по земле, ex / ez — сдвиг головы по комнате (шлем), height — рост.
  move(dt, wishX, wishZ, jump, ex = 0, ez = 0, height = 1.8) {
    const b = this.body, w = this.world;
    if (this.state !== 'play') return;
    if (this.ledgeStep(dt, wishX, wishZ, jump, height < 1.2)) return;
    if (height !== b.h && (height < b.h || !hits(w, b.x, b.y, b.z, b.r, height))) b.h = height;
    const k = (b.inWater ? CFG.swim / CFG.walk : 1) * this.paceK;      // перк разведчика ускоряет
    const acc = Math.min(1, dt * (b.onGround || b.inWater ? 14 : 4));
    this.wx = (this.wx || 0) + (wishX * k - (this.wx || 0)) * acc;
    this.wz = (this.wz || 0) + (wishZ * k - (this.wz || 0)) * acc;
    const el = Math.hypot(ex, ez), ek = el > 0.5 ? 0.5 / el : 1;
    // отброс (удар тяжёлой машины в землю) гаснет за полсекунды
    const kd = Math.max(0, 1 - dt * 3.2);
    this.kickX *= kd; this.kickZ *= kd;
    b.vx = this.wx + this.kickX + (ex * ek) / dt; b.vz = this.wz + this.kickZ + (ez * ek) / dt;
    const grab = this.grab[0].on || this.grab[1].on, wasHang = b.hang;
    const ladder = !grab && (LADDER[w.getBlock(Math.floor(b.x), Math.floor(b.y + 0.1), Math.floor(b.z))] >= 0
      || LADDER[w.getBlock(Math.floor(b.x), Math.floor(b.y + 0.9), Math.floor(b.z))] >= 0);
    b.hang = b.fly = grab || ladder;
    if (grab) {
      // тело висит на руке: не падает и идёт туда, куда его тянут
      const g = this.pull, gl = g.length();
      if (gl > 0.25) g.multiplyScalar(0.25 / gl);
      b.vx += g.x / dt; b.vz += g.z / dt; b.vy = g.y / dt;
    } else if (ladder) {
      // в клетке лестницы тело не падает. На экране вверх — идти в стену или держать прыжок, присев — висеть
      // на месте; в шлеме лезут только руками, а без рук тело медленно съезжает
      const vr = !!this.ctl?.vr;
      const up = !vr && (jump || (b.blocked && Math.hypot(wishX, wishZ) > 0.5));
      b.vy = up ? CFG.ladderUp : !vr && height < 1.2 ? 0 : -CFG.ladderDown;
    } else {
      if (wasHang) b.vy = clamp(b.vy, -2, 3.5);       // отпустили: рывок рукой не подбрасывает выше небольшого прыжка
      if (jump && (b.onGround || b.inWater)) { b.vy = b.inWater ? 3 : CFG.jump; b.onGround = false; }
    }
    this.pull.set(0, 0, 0);
    const px = b.x, py = b.y, pz = b.z, wasWater = b.inWater;
    moveBody(w, b, dt);
    b.fly = false;
    this.vel.set((b.x - px) / dt, (b.y - py) / dt, (b.z - pz) / dt);
    if (b.inWater && !wasWater && this.vel.y < -3) this.sfx.splash();
    if (b.fell > CFG.fallFree && !b.inWater) {
      this.sfx.thud();
      this.hurt((b.fell - CFG.fallFree) * CFG.fallDmg, b.x, b.y - 1, b.z, { fall: true });
    }
    // шаги
    const sp = Math.hypot(b.x - px, b.z - pz);
    if (b.onGround || b.inWater) {
      this.stepT += sp;
      if (this.stepT > 2.1) {
        this.stepT = 0;
        const under = BLOCKS[w.getBlock(Math.floor(b.x), Math.floor(b.y - 0.5), Math.floor(b.z))] || BLOCKS[0];
        this.sfx.step(b.inWater ? 'water' : under.tool === 'pick' && under.need >= 0 ? 'stone' : 'soft');
      }
    }
  }

  // Лазание в шлеме. Рука, сжатая у перекладины лестницы или у верхнего края блока, держит тело: пока хват
  // зажат, тело движется против движения руки — так подтягиваются по лестнице и влезают на уступ в два блока.
  // i — 0 главная рука, 1 вторая; pos — где рука в мире; (dx, dy, dz) — на сколько она сдвинулась за кадр
  // относительно площадки, в мировых осях. Зовётся каждый кадр перед move.
  grip(i, held, down = false, pos = null, dx = 0, dy = 0, dz = 0) {
    const g = this.grab[i], w = this.world;
    if (!held || this.state !== 'play' || this.ui.visible) { g.on = false; return; }
    if (!g.on) {
      if (!down || !this.holdAt(pos, g)) return;
      g.on = true;
      this.grabLead = i;
      this.hooks.pulse(i ? 'off' : 'main', 0.5, 30);
      this.sfx.step('soft');
    } else {
      // то, за что держались, выкопали
      const id = w.getBlock(g.x, g.y, g.z);
      if (g.ladder ? LADDER[id] < 0 : !SOLID[id]) { g.on = false; return; }
    }
    if (!this.grab[this.grabLead].on) this.grabLead = i;
    if (this.grabLead === i) this.pull.set(-dx, -dy, -dz);      // тянет рука, схватившаяся последней
  }

  // Есть ли у точки p, за что схватиться; если есть — блок записывается в g.
  holdAt(p, g) {
    const w = this.world, b = this.body, R = CFG.grabReach;
    // перекладина: рука у самой лестницы, а не где-нибудь в её клетке — иначе, стоя у лестницы, нельзя было бы
    // ни копать, ни сломать её саму
    for (const [ox, oy, oz] of GRAB_AT) {
      const x = Math.floor(p.x + ox * R), y = Math.floor(p.y + oy * R), z = Math.floor(p.z + oz * R), d = LADDER[w.getBlock(x, y, z)];
      if (d < 0) continue;
      const q = LADDER_BOX[d];
      const ex = Math.max(x + q[0] - p.x, 0, p.x - x - q[3]), ey = Math.max(y - p.y, 0, p.y - y - 1), ez = Math.max(z + q[2] - p.z, 0, p.z - z - q[5]);
      if (ex * ex + ey * ey + ez * ez <= R * R) { g.x = x; g.y = y; g.z = z; g.ladder = true; return true; }
    }
    // край: верх целого блока, над которым пусто. Низкие уступы не в счёт — на них тело встаёт само, и хват
    // у земли остаётся для копания; но если вторая рука уже держит, годится любой
    const top = Math.round(p.y), y = top - 1;
    if (Math.abs(p.y - top) > R + 0.06 || (top < b.y + CFG.ledgeMin && !this.grab[0].on && !this.grab[1].on)) return false;
    for (const [ox, , oz] of GRAB_AT) {
      const x = Math.floor(p.x + ox * R), z = Math.floor(p.z + oz * R), id = w.getBlock(x, y, z);
      if (SOLID[id] && !BOXES[id] && id !== UNLOADED && !SOLID[w.getBlock(x, y + 1, z)]) { g.x = x; g.y = y; g.z = z; g.ladder = false; return true; }
    }
    return false;
  }

  // ------------------------------------------------------------------ уступы на экране
  //
  // То же лазание, что в шлеме руками (grip), — клавишами. В прыжке, идя прямо в стену, игрок хватается за край
  // блока над собой и повисает. Вися: вперёд — перелезть через край, если над ним есть место; влево и вправо —
  // вдоль края, а где он кончился — на соседний край блоком выше или ниже; присесть — отпустить; назад и прыжок —
  // оттолкнуться. Стоя на краю спиной к обрыву, «присесть» спускает с края и оставляет висеть на нём.

  // Край блока (cx, cz) на высоте top, за который можно схватиться: целый блок, над которым пусто.
  ledgeAt(cx, cz, top) {
    const w = this.world, id = w.getBlock(cx, top - 1, cz);
    return SOLID[id] === 1 && !BOXES[id] && id !== UNLOADED && !SOLID[w.getBlock(cx, top, cz)];
  }

  // Где тело, висящее на краю блока (cx, cz): стена от него в стороне d, lat — где оно вдоль стены.
  ledgePose(cx, cz, d, top, lat) {
    const r = this.body.r + 0.02, n = DIRS[d];
    if (n[0]) { _lp.x = n[0] > 0 ? cx - r : cx + 1 + r; _lp.z = lat; } else { _lp.z = n[1] > 0 ? cz - r : cz + 1 + r; _lp.x = lat; }
    _lp.y = top - CFG.ledgeDrop;
    return _lp;
  }

  // Переход тела в точку (x, y, z) за dur секунд. order: 0 — по прямой; 1 — сначала вверх, потом вбок (перелезть);
  // 2 — сначала вбок, потом вниз (спуститься с края). stand — после перехода игрок стоит, а не висит.
  ledgeGo(x, y, z, dur, order = 0, stand = false) {
    const b = this.body;
    this.ledge.go = { t: 0, dur, order, stand, x0: b.x, y0: b.y, z0: b.z, x1: x, y1: y, z1: z };
  }

  // Повиснуть на краю блока (cx, cz): false — телу там нет места.
  ledgeGrab(d, cx, cz, top, lat, dur, order = 0) {
    const L = this.ledge, b = this.body, w = this.world, q = this.ledgePose(cx, cz, d, top, lat);
    if (hits(w, q.x, q.y, q.z, b.r, 1.8)) return false;
    if (order === 2 && hits(w, q.x, top, q.z, b.r, 1.8)) return false;      // спуск: сначала тело выходит за край на прежней высоте
    L.on = true; L.d = d; L.cx = cx; L.cz = cz; L.top = top; L.t = 0;
    b.h = 1.8;
    this.ledgeGo(q.x, q.y, q.z, dur, order);
    this.hooks.pulse('main', 0.4, 30);
    this.sfx.step('soft');
    this.tell('ledge', 'You hang on a ledge. Left and right move along it — where it ends you take the next one, a step up or down. Forward climbs over, if there is room above. Crouch lets go; back with jump pushes off', 10);
    return true;
  }

  // Спуститься с края, на котором стоишь спиной к обрыву, и повиснуть на нём.
  ledgeDown() {
    const b = this.body, yaw = this.ctl?.yaw || 0, d = dirOf(-Math.sin(yaw), -Math.cos(yaw)), n = DIRS[d], top = Math.round(b.y);
    if (Math.abs(b.y - top) > 0.05) return false;
    const ex = Math.floor(b.x), ez = Math.floor(b.z), lat = n[0] ? b.z : b.x;
    // край — блок под ногами, если до его задней грани не больше 0.8 м; а когда тело уже свесилось за край
    // (середина — над пустотой, стоит на кромке) — блок перед ним
    const back = n[0] ? (n[0] > 0 ? b.x - ex : ex + 1 - b.x) : (n[1] > 0 ? b.z - ez : ez + 1 - b.z);
    for (let i = 0; i < 2; i++) {
      if (!i && back > 0.8) continue;
      const cx = ex + n[0] * i, cz = ez + n[1] * i;
      if (this.ledgeAt(cx, cz, top) && this.ledgeGrab(d, cx, cz, top, lat, CFG.ledgeDown, 2)) return true;
    }
    return false;
  }

  // Отпустить край: hop — оттолкнувшись назад.
  ledgeDrop(hop = false) {
    const L = this.ledge, b = this.body, n = DIRS[L.d];
    L.on = false; L.go = null; L.cool = CFG.ledgeCool;
    if (hop) { this.kickX = -n[0] * 3.4; this.kickZ = -n[1] * 3.4; b.vy = 3.5; this.sfx.step('soft'); }
  }

  // Шаг лазания на экране; зовётся из move. true — тело висит или в переходе, обычного шага в этом кадре нет.
  ledgeStep(dt, wx, wz, jump, crouch) {
    const L = this.ledge, b = this.body, w = this.world, menu = this.ui.visible;
    const crouchDown = crouch && !L.crouchWas && !menu, jumpDown = jump && !L.jumpWas;
    L.crouchWas = crouch; L.jumpWas = jump;
    if (L.cool > 0) L.cool -= dt;
    if (this.ctl?.vr || this.top.on || this.dead) { L.on = false; L.go = null; return false; }
    if (!L.on && !L.go) {
      const len = Math.hypot(wx, wz);
      if (crouchDown && b.onGround) this.ledgeDown();
      else if (!b.onGround && !b.inWater && !b.hang && L.cool <= 0 && len > CFG.walk * 0.4 && b.vy > -CFG.ledgeFall) {
        // в воздухе и идёт прямо в стену: край над собой в пределах рук
        const d = dirOf(wx, wz), n = DIRS[d];
        if ((wx * n[0] + wz * n[1]) / len > 0.75) {
          const cx = Math.floor(b.x + n[0] * (b.r + 0.3)), cz = Math.floor(b.z + n[1] * (b.r + 0.3));
          for (let top = Math.floor(b.y + CFG.ledgeReach[1]); top >= b.y + CFG.ledgeReach[0]; top--) {
            if (this.ledgeAt(cx, cz, top) && this.ledgeGrab(d, cx, cz, top, n[0] ? b.z : b.x, 0.1)) break;
          }
        }
      }
      if (!L.on) return false;
    }
    const px = b.x, py = b.y, pz = b.z, n = DIRS[L.d];
    b.hang = true; b.onGround = false; b.blocked = false; b.fell = 0; b.vx = b.vy = b.vz = 0;
    this.wx = this.wz = 0;
    if (L.go) {
      // переход: тело едет само, клавиши ждут
      const g = L.go;
      g.t = Math.min(1, g.t + dt / g.dur);
      const e = g.t * g.t * (3 - 2 * g.t), SPLIT = 0.55;
      const kv = g.order === 1 ? Math.min(1, e / SPLIT) : g.order === 2 ? Math.max(0, (e - (1 - SPLIT)) / SPLIT) : e;
      const kh = g.order === 1 ? Math.max(0, (e - SPLIT) / (1 - SPLIT)) : g.order === 2 ? Math.min(1, e / (1 - SPLIT)) : e;
      b.x = g.x0 + (g.x1 - g.x0) * kh; b.z = g.z0 + (g.z1 - g.z0) * kh; b.y = g.y0 + (g.y1 - g.y0) * kv;
      if (g.t >= 1) { L.go = null; if (g.stand) { L.on = false; L.cool = 0.15; b.onGround = true; } }
    } else {
      L.t += dt;
      const f = (wx * n[0] + wz * n[1]) / CFG.walk, side = (n[0] ? wz : wx) / CFG.walk;
      if (!this.ledgeAt(L.cx, L.cz, L.top) || Math.hypot(this.kickX, this.kickZ) > 2) this.ledgeDrop();       // край выкопали или игрока снесло ударом
      else if (crouchDown) this.ledgeDrop();
      else if (jumpDown && f < -0.3) this.ledgeDrop(true);
      else if (f > 0.5 && L.t > 0.25) {
        // перелезть: над краем и над собой должно быть место в рост
        const c = n[0] ? L.cz : L.cx, lat = clamp(n[0] ? b.z : b.x, c + b.r + 0.02, c + 1 - b.r - 0.02);
        const tx = n[0] ? L.cx + 0.5 : lat, tz = n[0] ? lat : L.cz + 0.5;
        if (!hits(w, tx, L.top, tz, b.r, 1.8) && !hits(w, b.x, L.top, b.z, b.r, 1.8)) { this.ledgeGo(tx, L.top, tz, CFG.ledgeUp, 1, true); this.sfx.step('soft'); }
      } else if (Math.abs(side) > 0.3 && Math.abs(side) >= Math.abs(f)) {
        // вдоль края; за границей блока — тот же край, либо блоком выше, либо блоком ниже
        const lat = n[0] ? b.z : b.x, nl = lat + Math.sign(side) * CFG.ledgeSide * dt, c1 = Math.floor(nl);
        let cx = L.cx, cz = L.cz, top = L.top, ok = true;
        if (c1 !== Math.floor(lat)) {
          if (n[0]) cz = c1; else cx = c1;
          if (!this.ledgeAt(cx, cz, top)) { if (this.ledgeAt(cx, cz, top + 1)) top++; else if (this.ledgeAt(cx, cz, top - 1)) top--; else ok = false; }
        }
        if (ok) {
          const q = this.ledgePose(cx, cz, L.d, top, nl);
          if (!hits(w, q.x, q.y, q.z, b.r, 1.8)) {
            L.cx = cx; L.cz = cz;
            if (top !== L.top) { L.top = top; this.ledgeGo(q.x, q.y, q.z, CFG.ledgeStep); this.hooks.pulse('main', 0.3, 20); this.sfx.step('soft'); } else { b.x = q.x; b.z = q.z; }
          }
        }
      }
      if (!L.on) { b.hang = false; return false; }
    }
    b.peak = b.y;
    this.vel.set((b.x - px) / dt, (b.y - py) / dt, (b.z - pz) / dt);
    return true;
  }

  // Заставка и пауза входа: мир достраивается и рисуется, но игра стоит. head — откуда смотрит камера.
  view(dt, head) {
    const w = this.world;
    if (!w) return;
    w.update(dt, head, true);
    w.setHeldLight(0, 0, 0, 0);
    w.setLamp(0, 0, 0, 0, 0, -1, 0, 1);
    this.sky.update(0, head, 0, false, this.radius * 16 - 10);
    this.frame.visible = this.crack.visible = false;
    this.lit.begin(); this.glow.begin(); this.holo.begin(); this.lit.end(); this.glow.end(); this.holo.end(); this.icons.begin(); this.icons.end(); this.pins.clear(); this.haze.begin(); this.haze.end(); this.veil.visible = false; this.top.clear(); for (const m of this.domeMesh) m.visible = false;
  }

  // Откуда показывать мир на заставке: над местом, где игрок стоит или появится.
  viewPoint(out) {
    const w = this.world, b = this.body;
    let x = this.spawn.x, y = this.spawn.y, z = this.spawn.z;
    if (this.state !== 'loading') { x = b.x; y = b.y; z = b.z; } else if (this.at) { x = this.at[0]; z = this.at[2]; y = this.at[1] ?? y; }
    const top = w ? w.topSolid(Math.floor(x), Math.floor(z)) : -1;
    return out.set(x, (top > 0 ? top : y) + 9, z);
  }

  // ------------------------------------------------------------------ главный шаг

  update(dt, now, ctl) {
    const w = this.world, sky = this.sky, p = this.player, b = this.body;
    if (!w) return;
    this.ctlNow = now;
    this.ctl = ctl;
    // в виде сверху камера далеко от тела: для правил игры (враги, среда, свет) голова остаётся над телом, а мир
    // достраивается и рисуется вокруг того места, на которое смотрят
    this.top.frame(dt, ctl);
    this.eye.copy(ctl.head);
    if (this.top.away) this.head.set(b.x, b.y + b.h - 0.18, b.z); else this.head.copy(ctl.head);
    w.update(dt, this.top.on ? this.top : this.head, this.state === 'loading');

    if (this.state === 'loading') {
      const at = this.at || (w.ready ? [this.spawn.x, null, this.spawn.z] : null);
      if (at && w.loadedAround(at[0], at[2], 1)) {
        this._land(at[0], at[1], at[2]);
        this.state = 'play';
        this.dead = false;
        if (this.fresh) {
          this.fresh = false;
          this.hud.msg(TREE_HINT(ctl.vr), '#ffe14d', 6);
          this.save();
        }
      }
      sky.update(0, this.head, 0, false, this.radius * 16 - 10);
      this.lit.begin(); this.glow.begin(); this.holo.begin(); this.lit.end(); this.glow.end(); this.holo.end(); this.icons.begin(); this.icons.end(); this.pins.clear(); this.haze.begin(); this.haze.end(); this.veil.visible = false; this.top.clear(); for (const m of this.domeMesh) m.visible = false;
      this.wrist.hide();
      return;
    }

    w.setCenter(b.x, b.z);
    // где голова: под землёй ли и в воде ли
    const hx = Math.floor(this.head.x), hy = Math.floor(this.head.y), hz = Math.floor(this.head.z);
    const hl = w.getLight(hx, hy, hz);
    this.under = clamp(1 - (hl >> 4) / 7, 0, 1);
    this.water = w.getBlock(hx, Math.floor(this.head.y + 0.1), hz) === B.WATER;
    // дымка топей: чем глубже в пояс, тем желтее небо и ближе туман
    this.marshK += (this.gen.marsh(b.x, b.z) - this.marshK) * Math.min(1, dt * 1.5);
    sky.haze = this.marshK * (1 - 0.7 * this.domeK);      // под куполом дымка топей редеет
    // морозная мгла плато: небо и туман белеют
    this.coldK += (this.gen.frost(b.x, b.z) - this.coldK) * Math.min(1, dt * 1.5);
    sky.frost = this.coldK;
    sky.update(dt, this.eye, this.under, this.water, this.radius * 16 - 10);
    this.top.fog(sky.fog);
    if (this.smokeK > 0.01) {
      // в дыму видно на несколько шагов
      const fog = sky.fog, k = this.smokeK;
      fog.color.lerp(_c.set(CLOUD.smoke.color).multiplyScalar(0.3 + sky.lum * 0.6), k);
      fog.near = lerp(fog.near, 0.3, k); fog.far = lerp(fog.far, 8, k);
    }
    if (sky.night !== this.wasNight) {
      this.wasNight = sky.night;
      if (sky.night) { this.sfx.dusk(); this.hud.msg('Night falls', '#9db4ff', 3); } else { this.sfx.dawn(); this.hud.msg('Dawn', '#ffe14d', 3); }
    }

    this.quick.update(dt, ctl);
    this.slingTick(ctl);
    this.lampTick(ctl);
    this.cardTick(ctl);
    if (this.state === 'dead') {
      this.deadT -= dt;
      if (this.deadT <= 0) this.respawn();
    } else {
      this.timers(dt);
      this.aim(ctl);
      this.hands(dt, ctl);
      // любой выбор на поясе убирает проект из руки
      if (ctl.next) { p.cycle(1); this.setBuild(null); this.sfx.swap(); }
      if (ctl.prev) { p.cycle(-1); this.setBuild(null); this.sfx.swap(); }
      if (ctl.belt >= 0) { p.select(ctl.belt); this.setBuild(null); this.sfx.swap(); }
      if (ctl.offCycle && this.build === 'select') this.top.clearSel(true);      // с рамкой в руке эта кнопка снимает выделение
      else if (ctl.offCycle && this.bow.bow) {
        // с луком в руке эта кнопка листает стрелы
        const id = this.bow.nocked || this.bow.fh.state !== 'none' ? null : p.cycleArrow(this.bow.bow);
        if (id) { this.sfx.equip(); this.hud.msg(`Arrows: ${ITEMS[id].name} × ${p.count(id)}`, '#cfe2ff', 1.8); } else this.sfx.deny();
      } else if (ctl.offCycle) { const id = p.cycleOff(); this.sfx.equip(); this.hud.msg(id ? `Off hand: ${ITEMS[id].name}` : 'Off hand: empty', '#cfe2ff', 1.6); }
      if (ctl.rotate && this.ui.visible) this.ui.turnKey();      // на листе макета та же кнопка поворачивает деталь
      if (ctl.menu) this.toggleMenu();
      if (ctl.top) {
        // вид сверху приходит вместе со вкладкой BUILD (исследование)
        if (!p.feat('build') && !this.top.on) this.hud.msg('The top view comes with the research "Factory building" — RESEARCH tab of the menu', '#ffd24a', 4);
        else { if (this.ui.visible) this.toggleMenu(); this.top.toggle(ctl); }
      }
    }

    this.mobs.update(dt);
    this.relayAlarm(dt);
    this.towerHint(dt);
    this.bossTick(dt);
    this.bunkerTick(dt);
    this.works.tick(dt);
    this.events.tick(dt);
    this.treeTick(dt);
    const done = this.stations.update(dt);
    if (done) for (const s of done) if (Math.hypot(s.x - b.x, s.z - b.z) < 24) this.sfx.smelted();
    if (this.repairQ.length) this.repair();
    this.factory.update(dt);
    this.nearT -= dt;
    if (this.nearT <= 0) { this.nearT = 0.5; this.scanNear(); this.guideCheck(); this.researchCheck(); this.questCheck(); this.ui.live(); this.growth(); }
    this.heatTick(dt);
    this.cloudTick(dt);
    this.envTick(dt);
    this.nadeTick(dt);
    this.bow.step(dt);
    this.guns.step(dt);
    this.turretTick(dt);
    this.mineTick(dt);
    this.ui.frame(dt);

    this.draw(now, ctl);
    this.wrist.update(dt, this, ctl);
    this.hudUpdate(dt);
    this.saveT -= dt;
    if (this.saveT <= 0) { this.saveT = CFG.saveEvery; this.save(); }
  }

  timers(dt) {
    const p = this.player;
    if (this.useCd > 0) this.useCd -= dt;
    if (this.strikeCd > 0) this.strikeCd -= dt;
    if (this.slashCd > 0) this.slashCd -= dt;
    if (this.gripHintT > 0) this.gripHintT -= dt;
    if (this.hurtCd > 0) this.hurtCd -= dt;
    if (this.denyT > 0) this.denyT -= dt;
    if (this.crackKick > 0) this.crackKick = Math.max(0, this.crackKick - dt / 0.16);
    if (this.swing > 0) this.swing = Math.max(0, this.swing - dt / 0.28);
    if (this.wornT > 0) this.wornT -= dt;
    if (this.throwCd > 0) this.throwCd -= dt;
    this.sinceHurt += dt;
    if (this.standT > 0) this.standT -= dt;
    const maxHp = p.maxHp();
    if (p.hp > maxHp) p.hp = maxHp;      // сняли «живучую» броню
    if (this.sinceHurt > CFG.regenDelay * p.worn('regen')) {
      if (p.hp < maxHp) p.hp = Math.min(maxHp, p.hp + CFG.regen * (1 + perk(p, 'heal')) * (this.domeHeal || 1) * dt);
      p.mend(dt);
    }
    // вещь, которую чинили слишком много раз, рассыпается, как только износилась
    const lost = p.crumble();
    if (lost) { this.hud.msg(`${lost.join(', ')} fell apart — repaired too many times`, '#ff7a6a', 6); this.sfx.clink(); this.hooks.pulse('main', 0.7, 80); this.save(); }
  }

  // Блок под прицелом главной руки.
  aim(ctl) {
    const t = this.target, m = ctl.main, far = this.top.on;
    this.top.cast(m, this.reachNow(), t);
    this.top.rayLen = t.hit ? t.t : TOP.reach;
    // метка входа под лучом (ближе блока, в который он упёрся): её снимет кирка или разборщик
    const tool = this.build ? this.build === 'dismantle' : !ctl.vr && this.player.held()?.tool === 'pick';
    this.pins.aim = tool && !this.ui.visible && m.on !== false ? this.pins.pick(m.pos.x, m.pos.y, m.pos.z, m.dir.x, m.dir.y, m.dir.z, t.hit ? t.t : Math.min(this.reachNow(), far ? TOP.reach : CFG.reach)) : null;
    // в шлеме луч руки — это «куда поставить» и «что открыть»: копают не лучом, и рамка без дела не видна
    const kind = this.build || far ? null : this.player.held()?.kind;
    // со стройкой в руке рамку заменяет голограмма; в виде сверху рамка — только на том, что оттуда открывается
    const useful = this.build ? false : far ? this.remote(t.id) : !ctl.vr || kind === 'block' || kind === 'light' || kind === 'station' || t.id === B.CRATE || t.id === B.CACHE || t.id === B.TERMINAL || t.id === B.BEACON || !!BLOCKS[t.id]?.station || !!BLOCKS[t.id]?.door || !!BLOCKS[t.id]?.chest;
    // что откроет курок главной руки в шлеме: то, на что показывает рука, а с инструментом, ножом или оружием —
    // ещё и то, на что показывает он сам (кирка в руке наклонена, ствол смотрит не туда же, куда луч руки)
    let o = null;
    if (ctl.vr && !this.build && m.on) {
      if (t.hit && this.opens(t.id) && (!far || this.remote(t.id))) o = t;
      else if (kind === 'tool' || kind === 'weapon' || (kind === 'gun' && this.guns.gun)) {
        const r = _open;
        if (kind === 'gun') { _v.fromArray(this.guns.shape.muzzle).applyMatrix4(this.guns.G); _v2.set(0, 0, -1).transformDirection(this.guns.G); }
        else { _v.copy(m.pos); _v2.copy(this.mainTip(ctl, this.player.held())).sub(m.pos).normalize(); }
        if (this.world.raycast(_v.x, _v.y, _v.z, _v2.x, _v2.y, _v2.z, CFG.reach, 'target', r).hit && this.opens(r.id)) o = r;
      }
    }
    this.openT = o;
    const show = !this.ui.visible && (o ? true : t.hit && useful), ft = o || t;
    this.frame.visible = show;
    if (show) this.frame.position.set(ft.x + 0.5, ft.y + 0.5, ft.z + 0.5);
    const d = this.dig, on = d.y >= 0 && d.t > 0;
    this.crack.visible = on;
    if (on) {
      const info = BLOCKS[this.world.getBlock(d.x, d.y, d.z)];
      this.crack.position.set(d.x + 0.5, d.y + 0.5, d.z + 0.5);
      this.crack.material.opacity = Math.min(0.85, clamp(d.t / (info.hard || 1), 0, 1) * 0.6 + this.crackKick * 0.25);
    }
  }

  // Как далеко достаёт луч главной руки: в виде сверху — до любого места в виду; с рамкой выделения или макетом
  // в руке — как при прокладке ленты; иначе — на длину руки.
  reachNow() { return this.top.on ? TOP.reach : this.build === 'select' || layoutId(this.build) ? TOP.far : CFG.reach; }

  // Что открывают и издали, из вида сверху: машины и сундуки. Тайник, ящик с вещами и дверь оттуда не трогают.
  remote(id) { const q = BLOCKS[id]; return !!q && (!!q.machine || !!q.chest); }
  openAt(t) { return this.top.on && !this.remote(t.id) ? false : this.interact(t); }

  // Куда «смотрит» тот, кто строит: по этому встаёт выход машины. В виде сверху луч идёт почти отвесно, и
  // выход встаёт от игрока — туда, куда повёрнут вид.
  faceDir(ctl) { return this.top.on ? _face.set(-Math.sin(ctl.yaw || 0), 0, -Math.cos(ctl.yaw || 0)) : ctl.main.dir; }

  // Открывается ли блок курком: станок, сундук, машина, ящик с вещами, дверь.
  opens(id) {
    const info = BLOCKS[id];
    return id === B.CRATE || id === B.CACHE || id === B.TERMINAL || id === B.BEACON || !!(info && (info.station || info.chest || info.machine || info.door));
  }

  // ------------------------------------------------------------------ руки

  hands(dt, ctl) {
    const p = this.player, main = ctl.main, off = ctl.off, t = this.target;
    if (this.top.on) {
      // вид сверху: вещи с пояса остались у тела — в «руке» только проект, разборщик, рамка выделения или макет
      const lamp = p.equip.off ? ITEMS[p.equip.off] : null, b = this.body;
      this.lacking = null; this.lackKey = null; this.dull = false;
      if (lamp?.kind === 'light') this.world.setHeldLight(b.x, b.y + 1.2, b.z, lamp.light); else this.world.setHeldLight(0, 0, 0, 0);
      this.guns.hold(null);
      this.bow.hold(null);
      if (this.ui.visible) return;
      if (this.build) this.buildHands(ctl); else this.top.idleHands(ctl);
      return;
    }
    // проект или разборщик со вкладки BUILD занимают главную руку вместо предмета с пояса
    const inst = this.build ? null : p.heldInst();
    let it = this.build ? null : p.held();
    // оружие, в котором не все детали, не стреляет: в руке оно — как пустая рука
    // Об этом говорит табло оружия (lacking) и сообщение — сразу, как только его выбрали на поясе, и на каждый курок.
    this.lacking = null;
    if (it?.kind === 'gun' && !gunWhole(inst)) {
      const lacks = gunLacks(inst).join(', ');
      this.lacking = { name: it.name, grade: inst.g, ready: 0, mags: 0, rounds: 0, hint: `NOT ASSEMBLED: NEEDS ${lacks.toUpperCase()}`, foul: 0, ammo: null };
      if (!this.ui.visible && (main.useDown || main.altDown || this.lackKey !== inst.u)) this.hud.msg(`${it.name} is not assembled: needs a ${lacks} — Bag tab`, '#ff9a7a', 5);
      this.lackKey = inst.u;
      it = null;
    } else this.lackKey = null;
    const kind = it?.kind;
    const menu = this.ui.visible;
    // сломанный инструмент — как пустая рука: работать им нельзя, пока не починят
    this.dull = !!inst && kind !== 'gun' && kind !== 'station' && kind !== 'machine' && broken(inst);
    if (this.dull) it = null;

    // вторая рука: свет в ней светит, курок ставит факел
    const offIt = p.equip.off ? ITEMS[p.equip.off] : null;
    let light = null, lightItem = null;
    const archer = kind === 'bow' && !this.dull;      // целый лук в руке: вторая рука занята стрелами
    if (offIt?.kind === 'light' && kind !== 'gun' && !archer) { lightItem = offIt; light = this.offTip(ctl, offIt); }
    if (kind === 'light') { if (!lightItem || it.light > lightItem.light) lightItem = it; light = this.mainTip(ctl, it); }
    if (light) this.world.setHeldLight(light.x, light.y, light.z, lightItem.light);
    else if (it && inst && mod(inst, 'glow') > 0) { const tp = this.mainTip(ctl, it); this.world.setHeldLight(tp.x, tp.y, tp.z, mod(inst, 'glow')); }      // «светящийся» инструмент
    else this.world.setHeldLight(0, 0, 0, 0);

    // лук отпускается здесь же, до ветки оружия: иначе при смене лука сразу на оружие он числился бы в руке, и
    // рука, что держала лук (bowHolder), за плечом доставала бы его вместо магазина
    this.bow.hold(archer ? inst : null);
    // оружие: всё, что делают руки, решает оно само (см. guns.js)
    this.guns.hold(kind === 'gun' ? inst : null);
    if (kind === 'gun') {
      // курок по сундуку, станку или машине открывает их, а не стреляет — но не в бою: когда рядом враг, который
      // заметил игрока, оружие только стреляет. Пока курок не отпущен, выстрела после этого нет
      if (!main.use) this.hush = false;
      if (!menu && ctl.vr && main.useDown && this.openT && !this.mobs.list.some((q) => q.aggro) && this.interact(this.openT)) this.hush = true;
      this.guns.update(dt, ctl, !menu && !this.hush && !this.ui.visible, ctl.reload);
      // штык: в шлеме — выпад, на экране — правая кнопка по машине вплотную (иначе она открывает то, на что смотрят)
      const stabbed = !menu && this.bayonet(dt, ctl);
      if (!menu && !ctl.vr && main.altDown && t.hit && !stabbed) this.interact(t);
      if (!menu && ctl.vr && off.useDown && this.guns.fh.state === 'none') {
        // свободная рука открывает дверь, сундук и станок, на которые показывает
        this.world.raycast(off.pos.x, off.pos.y, off.pos.z, off.dir.x, off.dir.y, off.dir.z, CFG.reach, 'target', _ray);
        if (_ray.hit) this.interact(_ray);
      }
      if (ctl.interact && t.hit) this.interact(t);
      return;
    }
    // лук: стрелы, тетива и выстрел — в bow.js. Курок руки с луком открывает то, на что она показывает;
    // курок руки со стрелами — тоже, пока она не за плечом и не у тетивы
    if (archer) {
      const B2 = this.bow;
      if (!menu && !ctl.vr && main.altDown && t.hit && !(B2.drawT > 0)) this.interact(t);
      const was = B2.fh.state;
      B2.update(dt, ctl, !menu);
      if (!menu && ctl.vr) {
        const holder = this.bowHolder();
        for (const h of ['main', 'off']) {
          const c = ctl[h];
          if (!c.on || !c.useDown || (h !== holder && (was !== 'none' || B2.fh.state !== 'none' || B2.fh.zone))) continue;
          if (h === 'main' && this.openT) { this.interact(this.openT); continue; }
          this.world.raycast(c.pos.x, c.pos.y, c.pos.z, c.dir.x, c.dir.y, c.dir.z, CFG.reach, 'target', _ray);
          if (_ray.hit) this.interact(_ray);
        }
      }
      if (ctl.interact && t.hit) this.interact(t);
      return;
    }
    if (menu) return;
    if (this.build) { this.buildHands(ctl); return; }

    const placing = kind === 'block' || kind === 'light' || kind === 'station' || kind === 'machine';
    // блоки и лента ставятся очередью, пока кнопка зажата; станок, машина и факел — по одному на нажатие
    const row = (kind === 'block' && it.orient !== 'door') || it?.id === 'belt';
    // с машиной в руке кнопка строит и вплотную к другой машине или сундуку, а не открывает их:
    // иначе линию не собрать. Открыть можно любым другим предметом или свободной рукой
    const through = kind === 'machine' && t.hit && !!(BLOCKS[t.id]?.machine || BLOCKS[t.id]?.chest);
    if (ctl.vr) {
      // в шлеме курок только ставит и открывает: станок или ящик под лучом, иначе — предмет из руки.
      // Копают другой кнопкой (хват) и ударом по блоку — см. strikes: выкопанный блок, попавший в руку,
      // не встанет обратно оттого, что кнопку не успели отпустить
      const ot = this.openT || t;
      if (main.useDown && ot.hit && !through && this.interact(ot)) { /* открыто */ }
      else if (kind === 'food') { if (main.useDown) this.eat(it.id); }
      else if (kind === 'throw') this.throwHand(it, main, dt);
      else if (placing && main.use) {
        if ((row ? this.useCd <= 0 : main.useDown) && this.place(it, t, main.dir, inst)) this.useCd = 0.24;
      }
    } else if (main.altDown && t.hit && !through && this.interact(t)) { /* на экране открывает правая кнопка */ } else if (kind === 'food') {
      if (main.useDown || main.altDown) this.eat(it.id);
    } else if (kind === 'throw') {
      // на экране граната летит туда, куда смотрят
      if (main.useDown && this.throwCd <= 0) this.toss(it, main.pos, main.dir.x * 15, main.dir.y * 15 + 3, main.dir.z * 15);
    } else if (placing && main.alt) {
      // ставит тоже правая, а левая копает
      if ((row ? this.useCd <= 0 : main.altDown) && this.place(it, t, main.dir, inst)) this.useCd = 0.24;
    } else if (main.use) {
      // сначала враг под прицелом, потом блок
      if (this.useCd <= 0) {
        const mob = this.mobInAim(main, it);
        if (mob) { this.strikeMob(mob, it, 1, main.dir.x, main.dir.z, main.pos, main.dir); this.useCd = CFG.deskSwing * (0.5 + 0.5 * mod(inst, 'flurry')); this.swing = 1; this.sfx.swing(); }
        else if (!t.hit && main.useDown) { this.useCd = CFG.deskSwing; this.swing = 1; this.sfx.swing(); }
      }
      if (this.pins.aim) {
        // кирка снимает метку входа одним ударом; блок за ней этим ударом не копается
        if (main.useDown && this.pins.take(this.pins.aim)) { this.useCd = 0.35; this.swing = 1; this.sfx.swing(); }
      } else if (t.hit && this.useCd <= 0) {
        // осколки летят от грани, в которую упёрся луч, навстречу игроку
        _blow.x = main.pos.x + main.dir.x * t.t; _blow.y = main.pos.y + main.dir.y * t.t; _blow.z = main.pos.z + main.dir.z * t.t;
        _blow.dx = t.nx - main.dir.x * 0.4; _blow.dy = t.ny - main.dir.y * 0.4; _blow.dz = t.nz - main.dir.z * 0.4; _blow.k = 1;
        this.work(t.x, t.y, t.z, dt, false, _blow);
        if (this.swing <= 0) this.swing = 1;
      }
    }
    if (ctl.interact && t.hit) this.interact(t);
    if (ctl.vr && off.useDown && offIt?.kind === 'light') {
      // факел из второй руки ставится туда, куда она показывает
      this.world.raycast(off.pos.x, off.pos.y, off.pos.z, off.dir.x, off.dir.y, off.dir.z, CFG.reach, 'target', _ray);
      this.place(offIt, _ray, off.dir);
    } else if (ctl.vr && off.useDown) {
      // свободная рука открывает то, на что показывает: машину, сундук, станок, дверь
      this.world.raycast(off.pos.x, off.pos.y, off.pos.z, off.dir.x, off.dir.y, off.dir.z, CFG.reach, 'target', _ray);
      if (_ray.hit) this.interact(_ray);
    }

    // взмахи в шлеме: рабочая точка инструмента — по блокам и врагам
    if (ctl.vr) this.strikes(dt, ctl, it);
    // брошенный блок «зарастает» — но не между ударами: только когда по нему давно не били
    const d = this.dig;
    d.idle += dt;
    if (d.idle > 1.2 && d.t > 0) d.t = Math.max(0, d.t - dt * 0.6);
  }

  // Мировая точка «рабочего конца» предмета в главной / второй руке.
  mainTip(ctl, it) { return this.tipOf(ctl.main, it, ctl.vr); }
  offTip(ctl, it) { return this.tipOf(ctl.off, it, ctl.vr); }
  tipOf(hand, it, vr) {
    const model = heldModel(it);
    _m.copy(hand.m);
    _m.multiply(vr ? TOOL_TILT : DESK_TILT);
    return _v3.set(model.tip[0], model.tip[1], model.tip[2]).applyMatrix4(_m).clone();
  }

  strikes(dt, ctl, it) {
    const main = ctl.main, w = this.world;
    if (!main.on) { this.tipOk[0] = false; return; }
    const model = it ? heldModel(it) : null;
    _m.copy(main.m);
    if (it) _m.multiply(TOOL_TILT);
    const tip = this.tip[1].set(model ? model.tip[0] : 0, model ? model.tip[1] : 0, model ? model.tip[2] : -0.08).applyMatrix4(_m);
    const prev = this.tip[0];
    if (!this.tipOk[0] || ctl.teleported || this.grab[0].on) { prev.copy(tip); this.tipOk[0] = true; return; }
    // скорость конца инструмента относительно тела: ходьба стиком ударом не считается
    const vx = (tip.x - prev.x) / dt - this.vel.x, vy = (tip.y - prev.y) / dt - this.vel.y, vz = (tip.z - prev.z) / dt - this.vel.z;
    const speed = Math.hypot(vx, vy, vz);
    const kind = it?.kind;
    if (kind !== 'food' && speed > CFG.slashSpeed) {
      // лезвие — отрезок от кулака до конца
      for (const m of this.mobs.list) {
        const b = m.body;
        _v2.set(b.x, b.y + b.h * 0.5, b.z);
        const r = Math.max(b.r, b.h * 0.5) + 0.2;
        if (this.slashCd > 0 || distToSegSq(_v2, main.pos, tip) > r * r) continue;
        if (this.strikeMob(m, it, clamp(speed / CFG.slashFull, 0.4, 1), vx, vz, main.pos, _v2.copy(tip).sub(main.pos))) { this.slashCd = CFG.slashGap * mod(it ? this.player.heldInst() : null, 'flurry'); this.hooks.pulse('main', 0.8, 60); }
      }
    }
    if (this.strikeCd <= 0 && speed > CFG.strikeSpeed) {
      // копают, зажав хват и ударив по блоку рукой или инструментом. Удар приходится в блок, в который летит
      // рабочий конец: луч вдоль взмаха на путь за кадр и ещё немного вперёд — быстрый взмах не проскочит
      // блок между кадрами, а до земли под ногами не нужно дотягиваться ниже пола
      const mx = tip.x - prev.x, my = tip.y - prev.y, mz = tip.z - prev.z, ml = Math.hypot(mx, my, mz);
      const hit = ml > 1e-4 && w.raycast(prev.x, prev.y, prev.z, mx / ml, my / ml, mz / ml, ml + CFG.strikeAhead, 'target', _ray).hit;
      // метка входа: удар киркой с зажатым хватом снимает её раньше, чем достанет до блока под ней
      const pin = ml > 1e-4 && main.alt && it?.tool === 'pick' ? this.pins.pick(prev.x, prev.y, prev.z, mx / ml, my / ml, mz / ml, hit ? _ray.t : ml + CFG.strikeAhead) : null;
      if (pin && this.pins.take(pin)) {
        this.strikeCd = CFG.strikeCd * 2;
        this.hooks.pulse('main', 0.6, 40);
      } else if (hit) {
        if (main.alt) {
          this.strikeCd = CFG.strikeCd;
          // сила удара — от скорости замаха; осколки летят от места удара: от грани и назад по взмаху
          const k = clamp(speed / CFG.strikeFull, CFG.strikePow[0], CFG.strikePow[1]);
          _blow.x = prev.x + (mx / ml) * _ray.t; _blow.y = prev.y + (my / ml) * _ray.t; _blow.z = prev.z + (mz / ml) * _ray.t;
          _blow.dx = _ray.nx - (mx / ml) * 0.5; _blow.dy = _ray.ny - (my / ml) * 0.5; _blow.dz = _ray.nz - (mz / ml) * 0.5; _blow.k = k;
          this.work(_ray.x, _ray.y, _ray.z, CFG.strikeWork * k, true, _blow);
          // отдача в руку: блок поддался — долгий сильный толчок; не берётся — короткий жёсткий; иначе по силе удара
          if (this.workRes === 'break') this.hooks.pulse('main', 1, 90);
          else if (this.workRes === 'deny') this.hooks.pulse('main', 0.9, 25);
          else this.hooks.pulse('main', clamp(0.2 + 0.4 * k, 0.3, 1), 22 + 28 * k);
        } else if (this.gripHintT <= 0 && !this.mobs.list.some((m) => m.aggro)) {
          // бьют по блоку, не зажав хват: подсказка, изредка и не посреди драки
          this.gripHintT = 8;
          this.hud.msg('Hold the grip button and hit the block to dig', '#ffe14d', 3.5);
        }
      }
    }
    prev.copy(tip);
  }

  // Враг, по которому придётся удар на экране: ближайший вдоль взгляда.
  mobInAim(hand, it) {
    let best = null, bd = CFG.meleeReach + (it?.kind === 'weapon' ? 0.3 : 0);
    const wall = this.target.hit ? this.target.t : Infinity;
    for (const m of this.mobs.list) {
      const b = m.body, cx = b.x - hand.pos.x, cy = b.y + b.h * 0.5 - hand.pos.y, cz = b.z - hand.pos.z;
      const along = cx * hand.dir.x + cy * hand.dir.y + cz * hand.dir.z;
      if (along < 0 || along > bd || along > wall + 0.6) continue;
      const off2 = cx * cx + cy * cy + cz * cz - along * along, r = Math.max(b.r, b.h * 0.5) + 0.35;
      if (off2 < r * r) { best = m; bd = along; }
    }
    return best;
  }

  // Штык (обвес оружия, quality.js ATTACH.bayonet). В шлеме — выпад: остриё идёт вперёд вдоль ствола быстрее
  // CFG.slashSpeed и упирается в машину; сила — по скорости, как у клинка. На экране — правая кнопка по машине
  // на расстоянии удара. true — удар нанесён.
  bayonet(dt, ctl) {
    const gs = this.guns, from = _stabA, tip = _stabB, prev = this.stabPrev, now = performance.now();
    if (!gs.blade(from, tip)) { this.stabAt = 0; return false; }
    const main = ctl.main;
    if (!ctl.vr) {
      if (!main.altDown || this.useCd > 0) return false;
      const m = this.mobInAim(main, BLADE_IT);
      if (!m) return false;
      this.useCd = CFG.deskSwing;
      this.sfx.swing();
      return this.stab(m, 1, main.dir.x, main.dir.z, main.pos, main.dir);
    }
    // первый кадр со штыком (или после перерыва): скорости ещё нет
    const fresh = now - this.stabAt > 120 || ctl.teleported || dt <= 0;
    this.stabAt = now;
    const vx = (tip.x - prev.x) / dt - this.vel.x, vy = (tip.y - prev.y) / dt - this.vel.y, vz = (tip.z - prev.z) / dt - this.vel.z;
    prev.copy(tip);
    if (fresh || this.slashCd > 0) return false;
    const speed = Math.hypot(vx, vy, vz);
    if (speed < CFG.slashSpeed) return false;
    // выпад, а не взмах: остриё должно идти вперёд, вдоль ствола
    const dir = _stabD.copy(tip).sub(from).normalize();
    if (vx * dir.x + vy * dir.y + vz * dir.z < speed * 0.4) return false;
    for (const m of this.mobs.list) {
      const b = m.body, r = Math.max(b.r, b.h * 0.5) + 0.2;
      if (m.dead || distToSegSq(_v2.set(b.x, b.y + b.h * 0.5, b.z), from, tip) > r * r) continue;
      if (this.stab(m, clamp(speed / CFG.slashFull, 0.4, 1), vx, vz, from, dir)) { this.slashCd = CFG.slashGap; this.hooks.pulse('main', 0.9, 70); return true; }
    }
    return false;
  }

  // Удар штыком по машине m: k — сила 0.4…1, from и along — откуда и куда смотрит клинок (в какой модуль упёрся).
  // Бьёт как клинок, с теми же перками листа BOW & BLADE; изнашивает сам штык, а не оружие.
  stab(m, k, dx, dz, from, along) {
    const g = this.guns.gun, pl = this.player;
    let dmg = attMod(g, 'stab') * k * (1 + perk(pl, 'edge'));
    const o = { pen: ATTACH.bayonet.pen, shove: 9 * k };
    const hit = this.mobs.hitRay(from.x, from.y, from.z, along.x, along.y, along.z, CFG.meleeReach + 0.6);
    if (hit && hit.m === m) { o.mod = hit.mod; o.weak = hit.weak; }
    if (!m.aggro) dmg *= 1 + perk(pl, 'stalk');
    if ((o.mod && !o.mod.broken) || o.weak) dmg *= 1 + perk(pl, 'gut');
    if (!this.mobs.damage(m, dmg, dx, dz, 4, o)) return false;
    if (m.dead) this.heal(perk(pl, 'vamp'));
    else { if (Math.random() < perk(pl, 'shock')) this.mobs.short(m, 1); if (perk(pl, 'tag') > 0) m.markT = 5; }
    if (Math.random() >= perk(pl, 'spare') && attWear(g, 'stab')) this.hud.msg('The bayonet is worn out — it cannot be repaired', '#ff9a7a', 5);
    pl.changed = true;
    return true;
  }

  // Удар по машине тем, что в руке: урон, пробитие и износ — по самой вещи.
  // Клинок (нож, мачете) бьёт в модуль, если лезвие — луч из from вдоль along — в него упирается: как пуля,
  // только вплотную и без шума.
  strikeMob(m, it, k, dx, dz, from = null, along = null) {
    const q = it ? this.player.heldInst() : null, blade = it?.kind === 'weapon', push = mod(q, 'knock');
    const pl = this.player;
    let dmg = (it?.dmg || 2) * (q ? gstat(q) * mod(q, 'dmg') : 1) * k * (1 + perk(pl, 'edge'));
    const o = { pen: it?.pen || 0, shove: (blade ? 9 : it ? 8 : 5) * k * push, quick: mod(q, 'flurry') < 1 };
    if (from && blade) {
      const l = Math.hypot(along.x, along.y, along.z) || 1;
      const hit = this.mobs.hitRay(from.x, from.y, from.z, along.x / l, along.y / l, along.z / l, CFG.meleeReach + 0.6);
      if (hit && hit.m === m) { o.mod = hit.mod; o.weak = hit.weak; }
    }
    // свойства клинка: из засады, добивание, по модулям
    if (!m.aggro) dmg *= mod(q, 'ambush') * (blade ? 1 + perk(pl, 'stalk') : 1);
    if (m.hp < m.max / 3) dmg *= mod(q, 'finish');
    if ((o.mod && !o.mod.broken) || o.weak) dmg *= mod(q, 'modDmg') * (1 + perk(pl, 'gut'));
    const ok = this.mobs.damage(m, dmg, dx, dz, (blade ? 4 : 2.5) * push, o);
    if (ok && q) {
      this.heal(mod(q, 'leech'));
      if (mod(q, 'short') > 0) this.mobs.short(m, 1);
      if (m.dead && mod(q, 'salvage') > 0) this.give('scrap', mod(q, 'salvage'));
    }
    // перки листа BOW & BLADE: здоровье за добитую ударом, замыкание и метка — от клинка
    if (ok) {
      if (m.dead) this.heal(perk(pl, 'vamp'));
      else if (blade) { if (Math.random() < perk(pl, 'shock')) this.mobs.short(m, 1); if (perk(pl, 'tag') > 0) m.markT = 5; }
    }
    if (ok && q && Math.random() >= perk(this.player, 'spare') && wear(q, (blade ? 1 : 2) * this.rustK)) this.hud.msg(WORN(it), '#ff9a7a', 4);
    if (ok) this.player.changed = true;
    return ok;
  }

  // Работа по блоку: amount секунд (или удар). true — блок сломан.
  // hit — куда пришёлся удар и с какой силой (_blow); без него осколки летят из середины блока.
  work(x, y, z, amount, strike, hit = null) {
    const w = this.world, id = w.getBlock(x, y, z), info = BLOCKS[id], d = this.dig;
    this.workRes = 'deny';
    if (!info || id === B.AIR || id === B.WATER) return false;
    const q = this.dull ? null : this.player.heldInst(), it = q ? ITEMS[q.id] : null;
    const match = !!it?.tool && it.tool === info.tool, tier = match ? it.tier : -1;
    const seal = this.sealed(id, x, z);
    // hits — блок снимают чем угодно (ядра, станки, сундуки, элементы завода): инструмент не нужен и не ускоряет
    const any = info.hits > 0;
    if (seal || !Number.isFinite(info.hard) || (!any && info.need >= 0 && tier < info.need)) {
      if (this.denyT <= 0) {
        this.denyT = 0.8;
        this.sfx.clink();
        // инструмент отскочил: искры от места удара
        if (hit) { _v.set(hit.x, hit.y, hit.z); this.fx.spray(_v, hit.dx, hit.dy, hit.dz, 0xffe9a0, 5, 4, 0.4, 0.7); }
        else { _v.set(x + 0.5, y + 0.5, z + 0.5); this.fx.burst(_v, 0xffe9a0, 3, 2, 0.5); }
        if (id === B.CRATE) this.hud.msg('Open the crate to take your things back', '#ffe14d');
        else if (id === B.CACHE || id === B.TERMINAL) this.hud.msg(`${info.label}: it does not break — open it (trigger, or the right button on a screen)`, '#ffe14d');
        else if (seal) this.hud.msg(`${info.label} is sealed: ${seal}`, '#ff9a7a', 6);
        else if (id === B.RELAY_PLATE) this.hud.msg('Relay plating cannot be cut: climb the mast, break the core', '#ff9a7a', 5);
        else if (id === B.TOWER_PLATE || id === B.TOWER_LEDGE || id === B.TOWER_LAMP) this.hud.msg('Tower plating cannot be cut: climb the yellow ledges and break the station on top', '#ff9a7a', 5);
        else if (this.dull) this.hud.msg(WORN(this.player.held()), '#ff9a7a', 4);
        else if (Number.isFinite(info.hard)) {
          const what = info.tool === 'pick' ? 'pickaxe' : 'axe';
          this.hud.msg(info.need === 0 ? `${info.label}: needs ${an(what)}` : `${info.label}: needs ${an(`${TIERS[info.need].name.toLowerCase()} ${what}`)} or better`, '#ff9a7a');
        }
      }
      return false;
    }
    if (d.x !== x || d.y !== y || d.z !== z) { d.x = x; d.y = y; d.z = z; d.t = 0; d.hitT = 0; }
    d.idle = 0;
    // у таких блоков работа считается ударами: info.hits ударов в полную силу, чем бы ни били
    const speed = any ? (info.hard * 1.001) / (info.hits * CFG.strikeWork) : (match ? it.speed * gstat(q) * mod(q, 'speed') : 1) * (1 + perk(this.player, 'hands'));
    d.t += amount * speed;
    d.hitT -= strike ? 1 : amount;
    const kind = soundOf(info), k = hit ? hit.k : 1;
    this.workRes = 'hit';
    if (d.t >= info.hard) {
      this.workRes = 'break';
      this.chips(x, y, z, id, kind, hit, k, true);
      this.breakBlock(x, y, z, id, info, match ? q : null);
      // инструмент изнашивается на каждом блоке, который им взят
      if (match) { this.player.changed = true; if (Math.random() >= perk(this.player, 'spare') && wear(q, this.rustK)) { this.hud.msg(WORN(it), '#ff9a7a', 4); this.sfx.clink(); } }
      this.sfx.broke(kind);
      d.y = -1; d.t = 0;
      if (match) this.toolExtra(x, y, z, id, q, it);
      return true;
    }
    if (d.hitT <= 0) {
      d.hitT = 0.24;
      this.sfx.dig(kind, k);
      this.crackKick = Math.min(1, 0.5 + 0.5 * k);
      this.chips(x, y, z, id, kind, hit, k, false);
    }
    return false;
  }

  // Осколки из-под инструмента: летят от места удара, от грани и назад по взмаху, тем гуще и быстрее, чем
  // сильнее удар (k). Камень под сильным ударом искрит, земля и песок пылят. last — блок этим ударом выбит:
  // к обломкам самого блока (см. breakBlock) добавляется сноп из грани и пыль.
  chips(x, y, z, id, kind, hit, k, last) {
    const fx = this.fx, c = this.blockColor(id);
    if (!hit) {
      _v.set(x + 0.5, y + 0.5, z + 0.5);
      fx.burst(_v, c, last ? 6 : 4, 2.2, 0.6);
      return;
    }
    // чуть от грани наружу: осколок не должен родиться внутри блока
    const l = Math.hypot(hit.dx, hit.dy, hit.dz) || 1;
    _v.set(hit.x + (hit.dx / l) * 0.05, hit.y + (hit.dy / l) * 0.05, hit.z + (hit.dz / l) * 0.05);
    const n = Math.round((last ? 5 : 3) + 4 * k), sp = 2 + 1.5 * k, size = 0.5 + 0.12 * k;
    fx.spray(_v, hit.dx, hit.dy, hit.dz, c, n - (n >> 1), sp, size, 0.65);
    fx.spray(_v, hit.dx, hit.dy, hit.dz, shade(c, kind === 'wood' ? 1.3 : 0.72), n >> 1, sp * 0.8, size * 0.8, 0.8);
    if (kind === 'stone' && k > 1.05) fx.spray(_v, hit.dx, hit.dy, hit.dz, 0xffe9a0, Math.round(2 * k), 5.5, 0.3, 0.5);
    if (kind === 'soft' || last) fx.spray(_v, hit.dx, hit.dy + 0.4, hit.dz, shade(c, 1.25), last ? 5 : 2, 0.9, 0.85, 1);
  }

  // Свойства инструмента после взятого блока: «тоннельная» кирка берёт и блок над ним, «лесоруб» валит ствол.
  toolExtra(x, y, z, id, q, it) {
    const w = this.world;
    if (mod(q, 'tunnel') > 0) {
      const up = w.getBlock(x, y + 1, z), ui = BLOCKS[up];
      if (ui && up !== B.AIR && up !== B.WATER && up !== UNLOADED && ui.tool === 'pick' && ui.solid !== false && Number.isFinite(ui.hard) && ui.need <= it.tier && !ui.hits
        && !ui.machine && !ui.station && !ui.chest && !ui.door && up !== B.MINE && !this.sealed(up, x, z)) this.breakBlock(x, y + 1, z, up, ui, q);
    }
    if (mod(q, 'timber') > 0 && BLOCKS[id].drop?.[0] === 'log') {
      for (let i = 1; i <= 12; i++) {
        const up = w.getBlock(x, y + i, z), ui = BLOCKS[up];
        if (!ui || ui.drop?.[0] !== 'log' || ui.tool !== 'axe') break;
        this.breakBlock(x, y + i, z, up, ui, q);
      }
    }
  }

  blockColor(id) {
    const c = BLOCKS[id].color;
    return Array.isArray(c) ? c[1] : c;
  }

  breakBlock(x, y, z, id, info, tool = null) {
    const w = this.world, p = this.player;
    if (id === B.BEACON && this.beacon && this.beacon.x === x && this.beacon.y === y && this.beacon.z === z) {
      this.beacon = null;       // сообщение — ниже, после строки о подобранном маяке
    }
    // вода затекает в выкопанное рядом с ней
    let fill = B.AIR;
    if (y < SEA) {
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) if (w.getBlock(x + dx, y + dy, z + dz) === B.WATER) fill = B.WATER;
    }
    w.setBlock(x, y, z, fill);
    _v.set(x + 0.5, y + 0.5, z + 0.5);
    this.fx.burst(_v, this.blockColor(id), 12, 3.2, 0.9);
    if (info.machine) this.unbuild(x, y, z, info.machine);
    else if (info.station) this.unstation(x, y, z, info.station);
    else {
      const drop = dropOf(id, Math.random());
      if (drop && BUILD[drop[0]]) {
        // то, что ставят из деталей на вкладке BUILD (сундуки, маяк), возвращает детали, а не предмет
        for (const [i, n] of BUILD[drop[0]]) { p.add(i, n); this.hud.gain(i, n); }
        this.sfx.pickup();
        if (id === B.BEACON && !this.beacon) this.hud.msg('Beacon off: after a death you wake at the landing again', '#ffd24a', 5);
      } else if (drop) {
        // «жильная» кирка иногда приносит с рудного блока вдвое
        // перки собирателя: руда вдвое с шансом, ещё один кусок всегда (мастерство), второе бревно с шансом
        const extra = info.ore >= 0 ? (Math.random() < (tool ? mod(tool, 'ore') : 0) + perk(p, 'lode') ? drop[1] : 0) + perk(p, 'mother')
          : drop[0] === 'log' && Math.random() < perk(p, 'timber') ? 1 : 0;
        // «плавильная» кирка отдаёт руду сразу слитком
        const ingot = info.ore >= 0 && tool && mod(tool, 'smelt') > 0 ? 'ingot_' + drop[0].slice(4) : '';
        this.give(ITEMS[ingot] && drop[0].startsWith('ore_') ? ingot : drop[0], drop[1] + extra);
        if (id === B.MINE) {
          // мину сняли руками: её начинка достаётся игроку
          for (const [it, n] of MINE.loot) this.give(it, n);
          this.gainXp(XP.mine);
          this.hud.msg('Mine disarmed', '#9ff0c0', 2.5);
        }
      }
      // с листвы иногда падает саженец
      if ((id === B.LEAVES || id === B.NEEDLES) && Math.random() < TREE.seed) this.give('sapling', 1);
    }
    if (info.chest) {
      // сундук сломали — всё, что в нём лежало, возвращается в сумку
      const c = this.stations.remove(x, y, z);
      if (c?.items?.length || c?.gear?.length) {
        for (const [i, n] of c.items) p.add(i, n);
        for (const q of c.gear || []) p.give(q);
        this.hud.msg('Everything from the chest is back in your bag', '#ffe14d', 3);
      }
    }
    if (info.door) {
      // у двери две половины: вторая уходит вместе с первой
      const oy = y + (info.door.top ? -1 : 1);
      if (BLOCKS[w.getBlock(x, oy, z)]?.door) w.setBlock(x, oy, z, B.AIR);
    }
    p.stats.mined++;
    // то, что стояло на блоке (трава, факел), падает вместе с ним
    const up = w.getBlock(x, y + 1, z), ui = BLOCKS[up];
    if (up === B.MINE) this.detonate(x, y + 1, z);       // выбили пол из-под мины — она срабатывает
    else if (ui && !ui.solid && !ui.hang && up !== B.AIR && up !== B.WATER && up !== UNLOADED) {
      w.setBlock(x, y + 1, z, B.AIR);
      const d2 = dropOf(up, Math.random());
      if (d2) this.give(d2[0], d2[1]);
    }
    if (id === B.RELAY_CORE) this.relayDown(x, z);      // последним: его сообщение важнее, чем «+10 лома»
    if (id === B.RADIO_CORE) this.towerDown(x, z);
  }

  // Машину разобрали (разборщиком или киркой): в сумку возвращается то, из чего она построена, и всё, что в ней
  // лежало. Грейд откладывается в запас завода — его получит следующая машина этого вида.
  unbuild(x, y, z, kind) {
    const p = this.player, r = this.factory.remove(x, y, z), it = ITEMS[kind];
    if (it.inst) this.factory.keepSpare(kind, r?.e || {});
    for (const [id, n] of BUILD[kind]) { p.add(id, n); this.hud.gain(id, n); }
    if (r) {
      for (const [id, n] of r.stacks) { p.add(id, n); this.hud.gain(id, n); }
      for (const q of r.gear) p.give(q);
    }
    this.sfx.pickup();
    if (this.ui.machine && this.ui.machine === r?.e) this.toggleMenu();
  }

  // Станок разобрали (разборщиком или ударами) — по тем же правилам, что машину: в сумку возвращается то, из
  // чего он построен, и всё, что в нём плавилось; грейд и свойства откладываются в запас — их получит следующий
  // станок этого вида.
  unstation(x, y, z, kind) {
    const p = this.player, s = this.stations.remove(x, y, z);
    this.stations.refund(s, p);
    this.factory.keepSpare(kind, s || {});
    for (const [id, n] of BUILD[kind]) { p.add(id, n); this.hud.gain(id, n); }
    this.sfx.pickup();
  }

  // ---- стройка: проект станка, сундука, машины или разборщик в главной руке (их дают на вкладке BUILD)

  // Повернуть уже стоящую машину (кнопка в её меню).
  turn(e) {
    this.world.setBlock(e.x, e.y, e.z, machineBlock(e.kind, this.factory.turn(e)));
    this.save();
  }

  // Сколько машин вида kind можно построить из того, что лежит в сумке.
  canBuild(kind) {
    if (this.planLock(kind)) return 0;
    let n = Infinity;
    for (const [id, c] of BUILD[kind]) n = Math.min(n, Math.floor(this.player.count(id) / c));
    return n;
  }

  // На сколько ещё хватит деталей тому, что в руке: проекту — на столько машин, макету — на столько раз.
  buildLeft() {
    const b = this.build, lay = layoutId(b);
    if (!b || b === 'dismantle' || b === 'select') return 0;
    if (!lay) return this.canBuild(b);
    // макет пересчитывается не каждый кадр: в нём сотни деталей
    const c = (this._bl ||= { b: '', t: 0, n: 0 }), now = performance.now();
    if (c.b !== b || now - c.t > 300) { const l = this.player.layoutOf(lay); c.b = b; c.t = now; c.n = l ? layoutTimes(l, (id) => this.player.count(id)) : 0; }
    return c.n;
  }

  // Чертёж, без которого машину не построить (или null — строить можно).
  // (и исследование: у него пометка research — его открывают в меню, а не ищут в бункере)
  planLock(kind) {
    const id = BUILD_PLAN[kind];
    if (id && !this.player.plans.has(id)) return PLAN[id];
    const n = nodeOfBuild(kind);
    return n && !this.player.research.has(n.id) ? { name: n.name, research: true } : null;
  }
  lockText(lock) { return lock.research ? `needs the research "${lock.name}" — RESEARCH tab of the menu` : `needs the blueprint "${lock.name}"`; }
  lockTag(lock) { return !lock ? '' : lock.research ? 'LOCK' : 'PLAN'; }

  // Узел исследований открыт (цену уже взяли из сумки): опыт и звук.
  researched(n) {
    this.gainXp(XP.research);
    this.resSeen = this.resCount();
  }
  // Сколько узлов исследований игрок видит: выросло — появились новые (пояс, трофей), о них говорят (researchCheck).
  resCount() { let c = 0; for (const n of RESEARCH) if (nodeSeen(n, this.player)) c++; return c; }
  // Появились новые узлы исследований (игрок дошёл до пояса или подержал трофей): карточка и строка.
  researchCheck() {
    const c = this.resCount();
    if (c <= this.resSeen || this.state !== 'play') { if (c < this.resSeen) this.resSeen = c; return; }
    const fresh = RESEARCH.filter((n) => nodeSeen(n, this.player) && !this.resVis.has(n.id));
    for (const n of fresh) this.resVis.add(n.id);
    this.resSeen = c;
    if (!fresh.length) return;
    const names = fresh.map((n) => n.name);
    this.card({ kicker: 'RESEARCH', title: fresh.length === 1 ? `New research: ${names[0]}` : `New research: ${fresh.length} topics`, rows: [fresh.slice(0, 5).map((n) => ({ it: { ...nodeIcon(n), name: n.name } }))],
      text: fresh.length === 1 ? fresh[0].text : `${names.join(', ')}.`, foot: 'They are in the menu now: RESEARCH tab', color: '#7dffb0', time: 8 }, `New research to see: ${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''} — RESEARCH tab`, '#7dffb0');
    this.ui.rbranch = fresh[0].branch;
    this.ui.rsel = fresh[0].id;
    if (this.ui.visible) this.ui.draw();
  }

  // ------------------------------------------------------------------ бункеры: тайники и чертежи

  // Бункер, в котором лежит клетка (x, z), или undefined.
  bunkerAt(x, z) { return this.gen.bunkers().find((s) => Math.abs(x - s.x) <= 5 && z - s.z >= -3 && z - s.z <= 10); }

  // Тайник: что в нём, решает его место в мире — открыть заново, перезайдя в игру, нельзя: блок исчезает.
  // В хранилище (нижний этаж) тайники богаче: к обычным вещам добавляется редкая.
  openCache(t) {
    const s = this.bunkerAt(t.x, t.z), deep = !!s && t.y < s.y - (BUNKER.depth[0] + BUNKER.depth[1]) / 2;
    let h = (Math.imul(t.x, 73856093) ^ Math.imul(t.y, 19349663) ^ Math.imul(t.z, 83492791) ^ Math.imul(this.gen.seed | 0, 2654435761)) >>> 0;
    const rnd = () => { h = (h + 0x6d2b79f5) >>> 0; let r = Math.imul(h ^ (h >>> 15), 1 | h); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
    const roll = (table) => { const [id, a, b] = table[Math.floor(rnd() * table.length)]; return [id, a + Math.floor(rnd() * (b - a + 1))]; };
    // тайник редкого события: обломки аппарата, грузовой ящик, одиночка (events.js)
    const ev = this.events.take(t.x, t.y, t.z, rnd);
    if (ev) {
      const sum = {}, rows = [];
      for (const [id, n] of ev.got) sum[id] = (sum[id] || 0) + n;
      for (const [id, n] of Object.entries(sum)) { this.player.add(id, n); rows.push({ it: ITEMS[id], n }); }
      const names = [];
      for (const q of ev.insts) {
        const got = this.player.give(q);
        if (!got.parts) this.player.fit(got);
        rows.push({ it: ITEMS[q.id], n: 1 });
        names.push(`${GRADES[q.g].name} ${ITEMS[q.id].name}`);
      }
      this.world.setBlock(t.x, t.y, t.z, B.AIR);
      this.sfx.crate();
      if (ev.insts.length) this.sfx.grade(Math.max(...ev.insts.map((q) => q.g)));
      this.card({ kicker: ev.kicker, title: names.length ? names.join(' + ') : 'Supplies taken', rows: [rows], color: names.length ? GRADES[Math.max(...ev.insts.map((q) => q.g))].color : '#bfffd0', time: names.length ? 7 : 4,
        text: names.length ? 'Salvaged: it cannot be repaired — it serves until it wears out.' : '' },
      [...names, ...Object.entries(sum).map(([id, n]) => `+${n} ${ITEMS[id].name}`)].join(' · '), '#bfffd0');
      this.gainXp(XP.cache);
      _v.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
      this.fx.burst(_v, 0xffd24a, 16, 3, 1);
      this.save();
      return true;
    }
    // тайник завода машин: патроны пояса и деталь оружия хорошего грейда
    const ws = this.works.at(t.x, t.z), wl = ws ? this.works.loot(ws, rnd) : null;
    const got = wl ? wl.got : [roll(CACHE_LOOT), roll(CACHE_LOOT)];
    if (deep) got.push(roll(CACHE_RARE));
    const sum = {};
    for (const [id, n] of got) sum[id] = (sum[id] || 0) + n;
    for (const [id, n] of Object.entries(sum)) this.player.add(id, n);
    if (wl?.part) { this.player.addInst(wl.part.id, wl.part.grade); sum[wl.part.id] = 1; }
    this.world.setBlock(t.x, t.y, t.z, B.AIR);
    this.sfx.crate();
    this.card({ kicker: ws ? 'WORKS CACHE' : deep ? 'VAULT CACHE' : 'CACHE', title: 'Supplies taken', rows: [Object.entries(sum).map(([id, n]) => ({ it: ITEMS[id], n }))], color: '#bfffd0', time: 4, text: '' },
    Object.entries(sum).map(([id, n]) => `+${n} ${ITEMS[id].name}`).join(' · '), '#bfffd0');
    this.gainXp(XP.cache);
    _v.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
    this.fx.burst(_v, 0x8fe8ff, 16, 3, 1);
    this.save();
    return true;
  }

  // Терминал: отдаёт первый чертёж из списка PLANS, которого у игрока ещё нет. С одного терминала — один чертёж.
  openTerminal(t) {
    const s = this.bunkerAt(t.x, t.z), key = s ? `${s.belt}:${s.i}` : `${t.x},${t.y},${t.z}`;
    const next = PLANS.find((p) => !this.player.plans.has(p.id));
    this.sayHold = performance.now() + 7000;
    if (this.bunkers.has(key)) { this.hud.msg('This terminal is empty: its blueprint is already copied', '#ffd24a', 4); return true; }
    if (!next) { this.hud.msg('Nothing new here: you have every blueprint', '#ffd24a', 4); return true; }
    this.bunkers.add(key);
    this.player.plans.add(next.id);
    this.player.changed = true;
    this.sfx.crate();
    this.card(this.planCard(next), `Blueprint ${this.player.plans.size} of ${PLANS.length}: ${next.name} — ${next.text}`, '#8fe8ff');
    this.gainXp(XP.terminal);
    _v.set(t.x + 0.5, t.y + 0.8, t.z + 0.5);
    this.fx.burst(_v, 0x35c8f5, 26, 4, 1.2);
    this.save();
    return true;
  }

  // ------------------------------------------------------------------ быстрое меню (колесо — в quick.js)

  // Что лежит в месте быстрого меню: { id — сама запись, it — предмет для значка, name, n — сколько есть (у проекта —
  // на сколько машин хватит деталей), build — вид проекта или '', lock — нужен чертёж }.
  quickInfo(e) {
    if (e.startsWith('build:')) {
      const kind = e.slice(6), lay = layoutId(kind);
      // tool — инструмент (разборщик, рамка выделения): деталей не тратит; layout — макет: n — на сколько раз хватит
      if (kind === 'dismantle' || kind === 'select') { const it = kind === 'select' ? SELECT : DISMANTLE; return { id: e, it, name: it.name, n: 1, build: kind, lock: false, tool: true }; }
      if (lay) { const l = this.player.layoutOf(lay); return { id: e, it: layoutItem(l, lay), name: `Layout ${lay}`, n: l ? layoutTimes(l, (id) => this.player.count(id)) : 0, build: kind, lock: false, layout: true }; }
      const lock = this.planLock(kind);
      return { id: e, it: ITEMS[kind], name: ITEMS[kind].name, n: lock ? 0 : this.canBuild(kind), build: kind, lock: lock ? (lock.research ? 'research' : 'plan') : false };
    }
    // вещь с грейдом — одна, именно она (q); стопка — сколько есть
    const id = quickId(e), it = ITEMS[id], key = this.player.quickKey(e), q = key && key[0] === '#' ? this.player.byKey(key) : null;
    return { id: e, it, name: it.name, n: it.inst ? (key ? 1 : 0) : this.player.count(id), build: '', lock: false, q, key };
  }

  // В руке ли сейчас то, что лежит в месте i быстрого меню.
  quickHeld(i) {
    const e = this.player.quick[i];
    if (!e) return false;
    if (e.startsWith('build:')) return this.build === e.slice(6);
    return !this.build && this.player.handKey() === this.player.quickKey(e);
  }

  // Взять в руку то, что лежит в месте i. Вещь, которая есть на поясе, выбирается на поясе; остальное берётся мимо него.
  takeQuick(i) {
    const p = this.player, e = p.quick[i];
    if (!e) return false;
    const o = this.quickInfo(e), back = p.over || this.build ? this.qback : p.sel;
    if (o.build) {
      // макет берут в руку и без деталей: голограмма скажет, чего не хватает
      if (!o.lock && !o.n && !o.layout) {
        const lack = BUILD[o.build].find(([id, n]) => p.count(id) < n);
        this.hud.msg(`${o.name}: not enough ${ITEMS[lack[0]].name.toLowerCase()} — ${p.count(lack[0])} of ${lack[1]}`, '#ff9a7a', 4);
        this.sfx.deny();
        return false;
      }
      this.setBuild(o.build);
      if (this.build !== o.build) { this.sfx.deny(); return false; }      // нужен чертёж: setBuild сказал об этом сам
      p.over = null;
    } else {
      const key = o.key;
      if (!key) { this.hud.msg(`No ${o.name.toLowerCase()} in the bag`, '#ff9a7a', 3); this.sfx.deny(); return false; }
      this.setBuild(null);
      const slot = p.hotbar.indexOf(key);
      if (slot >= 0) p.select(slot); else p.over = key;
      this.hud.msg(o.name, '#cfe2ff', 1.4);
    }
    this.qback = back;
    p.qlast = i;           // «последнее выбранное» — только то, что удалось взять
    p.changed = true;
    this.sfx.swap();
    return true;
  }

  // Короткое нажатие: взять то, что выбирали в быстром меню последним; оно уже в руке — убрать и вернуться к поясу.
  tapQuick() {
    const p = this.player;
    let i = p.qlast >= 0 && p.quick[p.qlast] ? p.qlast : p.quick.findIndex(Boolean);
    if (i >= 0 && !this.quickHeld(i) && this.takeQuick(i)) return;
    if (this.build || p.over) {
      // убрать то, что в руке мимо пояса
      this.setBuild(null);
      p.select(this.qback >= 0 ? this.qback : p.sel);
      this.sfx.swap();
    } else if (i < 0) this.hud.msg(`The quick menu is empty: open the menu, QUICK tab. Then hold ${this.ctl?.vr ? 'B' : 'G'} to choose`, '#ffd24a', 5);
    else if (this.quickHeld(i) && this.qback >= 0 && this.qback !== p.sel) { p.select(this.qback); this.sfx.swap(); }
  }

  // Взять в руку проект машины, разборщик ('dismantle') или убрать (null).
  // Главное оружие висит за спиной (своё место в сумке, как у брони). Рука за плечом и сжать — оно в главной руке;
  // главная рука с ним за плечом и хват — оно убрано, в руке снова то, что было. Вторая рука за плечом, пока в руке
  // оружие, берёт к нему магазин (guns.js) — а пока оружия в руке нет, достаёт его. На экране — клавиша X.
  slingTick(ctl) {
    const p = this.player, mk = this.mask;
    for (const h of ['main', 'off']) {
      if (!mk[h]) continue;
      const c = ctl[h];
      if (!c.use && !c.alt) mk[h] = false; else c.use = c.alt = c.useDown = c.altDown = false;
    }
    const press = ctl.sling;
    ctl.sling = false;
    if (this.state !== 'play' || this.ui.visible || this.quick.open || this.top.on) return;
    const key = p.mainKey();
    if (this.slingKey !== key) {
      // первое оружие встало за спину само (player.give): сказать, как его достают
      if (key && this.slingKey !== undefined) this.hud.msg(`${p.itemOf(key).name} hangs on your back: ${ctl.vr ? 'reach over your shoulder and squeeze to draw it; the grip there puts it back' : 'X draws it and puts it back'}`, '#7dffa0', 7);
      this.slingKey = key;
    }
    const inHand = !!key && !this.build && p.handKey() === key;
    const hk = this.build ? null : p.held()?.kind, gun = hk === 'gun' || (hk === 'bow' && !!this.bow.bow);      // вторая рука за плечом берёт магазин или стрелу
    let by = press ? 'key' : null;
    if (ctl.vr) {
      const yaw = ctl.yaw || 0, z = this.slingZone, holder = this.bowHolder();
      for (const h of ['main', 'off']) {
        // рука, что схватилась за уступ или лестницу, занята лазанием
        const c = ctl[h], on = c.on && !this.grab[h === 'main' ? 0 : 1].on && overShoulder(c.pos, ctl.head, yaw);
        // оружие в руке: главная рука убирает его только хватом (курок там стреляет), вторая — занята магазином
        // (лук может быть во второй руке — тогда роли рук меняются: bowHolder)
        const can = h === holder ? (inHand ? c.altDown : c.useDown || c.altDown) : !gun && !inHand && (c.useDown || c.altDown);
        if (on !== z[h]) { z[h] = on; if (on && key && (h === holder || !gun)) this.hooks.pulse(h, 0.25, 20); }
        if (on && can && !by) by = h;
      }
    }
    if (!by) return;
    if (by !== 'key') { const c = ctl[by]; mk[by] = true; c.use = c.alt = c.useDown = c.altDown = false; }
    if (!key) {
      this.hud.msg('Nothing on your back: menu, Bag tab — pick a weapon, ON THE BACK', '#ff9a7a', 5);
      this.sfx.deny();
      return;
    }
    if (inHand) {
      // убрать: в руке снова ячейка пояса; если на поясе выбрано оно само — пустая ячейка или соседняя
      p.over = null;
      if (p.hotbar[p.sel] === key) {
        let to = p.hotbar.findIndex((k) => !k);
        if (to < 0) to = (p.sel + 1) % p.hotbar.length;
        p.select(to);
      }
    } else {
      this.setBuild(null);
      if (p.hotbar[p.sel] !== key) p.over = key;
    }
    p.changed = true;
    this.sfx.equip();
    this.hooks.pulse('main', 0.6, 40);
  }

  // Налобный фонарь. В шлеме: рука у лба или виска и курок — включить и выключить (контроллер тикает, когда рука
  // на месте); рука с оружием и рука, занятая магазином или стрелой, не в счёт. На экране — клавиша L.
  // Свет — конус от головы вдоль взгляда (world.setLamp): грейд и свойства фонаря делают его длиннее и шире.
  lampTick(ctl) {
    const p = this.player, w = this.world, q = p.lamp(), play = this.state === 'play';
    const press = ctl.lamp;
    ctl.lamp = false;
    if (!q) { if (p.lampOn) p.lampOn = false; w.setLamp(0, 0, 0, 0, 0, -1, 0, 1); w.setNv(0, 0, 0, 0); return; }
    if (play && !this.ui.visible && !this.quick.open) {
      let hit = press;
      if (ctl.vr && !this.top.on) {
        const yaw = ctl.yaw || 0, sin = Math.sin(yaw), cos = Math.cos(yaw), hk = this.build ? null : p.held()?.kind, holder = this.bowHolder();
        for (let i = 0; i < 2; i++) {
          const c = i ? ctl.off : ctl.main, rx = c.pos.x - ctl.head.x, ry = c.pos.y - ctl.head.y, rz = c.pos.z - ctl.head.z;
          // у лба и висков: не дальше 0.2 м от головы и не за ней (там — оружие и стрелы)
          const busy = (i ? 'off' : 'main') === holder ? hk === 'gun' || hk === 'bow' : this.guns.fh.state !== 'none' || this.bow.fh.state !== 'none';
          const on = c.on && !busy && !this.grab[i].on && Math.hypot(rx, ry - 0.04, rz) < 0.2 && rx * sin + rz * cos <= 0.02;
          if (on !== this.lampZone[i]) { this.lampZone[i] = on; if (on) this.hooks.pulse(i ? 'off' : 'main', 0.3, 20); }
          if (on && c.useDown && !hit) { hit = true; this.mask[i ? 'off' : 'main'] = true; c.use = c.useDown = c.alt = c.altDown = false; this.hooks.pulse(i ? 'off' : 'main', 0.7, 40); }
        }
      }
      if (hit) this.lampSwitch();
    }
    if (!p.lampOn) { w.setLamp(0, 0, 0, 0, 0, -1, 0, 1); w.setNv(0, 0, 0, 0); return; }
    const it = ITEMS[q.id], h = this.head;
    // очки ночного видения: луча нет — всё вокруг видно в темноте, в зелёном (world.setNv)
    if (it.nv) { w.setLamp(0, 0, 0, 0, 0, -1, 0, 1); w.setNv(h.x, h.y, h.z, it.nv * gstat(q) * mod(q, 'reach')); return; }
    w.setNv(0, 0, 0, 0);
    if (this.top.away) _v.set(-Math.sin(ctl.yaw || 0), -0.25, -Math.cos(ctl.yaw || 0)).normalize(); else _v.set(0, 0, -1).transformDirection(this.camera.matrixWorld);
    // «широкий луч» раздвигает конус: угол края × cone
    const half = Math.min(1.45, Math.acos(it.cone) * mod(q, 'cone'));
    w.setLamp(h.x, h.y + 0.08, h.z, _v.x, _v.y, _v.z, it.light * gstat(q) * mod(q, 'reach'), Math.cos(half), 2.5 + mod(q, 'flood'));
  }

  // Какая рука держит лук: 'main' или 'off' (игрок выбирает в сумке, выбор хранится). На экране — всегда главная.
  bowHolder() { return this.ctl?.vr && this.player.bowSwap && this.bow.bow ? 'off' : 'main'; }
  // Та же рука по-человечески: 'left' / 'right' (главная рука — из профиля).
  bowSide() { const main = this.hooks.hand?.() === 'left' ? 'left' : 'right'; return this.player.bowSwap ? (main === 'left' ? 'right' : 'left') : main; }
  // Кнопка BOW HAND в сумке: лук — в другую руку.
  bowHand() {
    this.bow.swapHands();
    this.hud.msg(`The bow is held in the ${this.bowSide()} hand now; arrows are drawn with the other`, '#7dffa0', 3);
    return true;
  }

  // Включить или выключить надетый фонарь. false — фонаря нет.
  lampSwitch() {
    const p = this.player;
    if (!p.lamp()) { this.hud.msg('No headlamp on: menu, Bag tab — pick one, PUT ON', '#ff9a7a', 4); this.sfx.deny(); return false; }
    p.lampOn = !p.lampOn;
    p.changed = true;
    this.sfx.clink();
    const nv = ITEMS[p.lamp().id].nv;
    this.hud.msg(nv ? (p.lampOn ? 'Night vision on' : 'Night vision off') : p.lampOn ? 'Headlamp on' : 'Headlamp off', nv ? '#7dffa0' : '#ffe08a', 1.4);
    return true;
  }

  setBuild(v) {
    if (this.build === v) return;
    const lay = layoutId(v), vr = !!this.ctl?.vr;
    if (lay && !this.player.layoutOf(lay)) return;
    const lock = v && v !== 'dismantle' && v !== 'select' && !lay ? this.planLock(v) : null;
    if (lock) { this.hud.msg(lock.research ? `${ITEMS[v].name} ${this.lockText(lock)}` : `${ITEMS[v].name} needs a blueprint: look for bunkers ${BUNKER.where}`, '#ffd24a', 4); return; }
    this.build = v;
    this.buildDir = -1;
    this.turnAt = '';
    this.lay = null;
    this.useCd = Math.max(this.useCd, 0.25);      // нажатие, которым выбрали, ничего не строит
    this.top.rot = 0; this.top.drag = null; this.top.shown = null;
    if (v === 'dismantle') this.hud.msg('Dismantle: point at a machine, a station or a chest and press', '#ff9a7a', 4);
    else if (v === 'select') {
      this.sayHold = performance.now() + 5000;
      this.hud.msg(vr ? 'Select area: the first press sets the level — point at the ground the factory stands on. Drag with the trigger to add machines from that level up, with the grip to take them out. A saves the selection as a layout, Y clears it and its level'
        : 'Select area: the first press sets the level — point at the ground the factory stands on. Drag with the left button to add machines from that level up, with the right one to take them out. R saves the selection as a layout, Q clears it and its level', '#7dffb0', 9);
    } else if (lay) this.hud.msg(`Layout ${lay}: point where it goes and press — ${vr ? 'A' : 'R'} turns it`, '#8fe8ff', 3);
    else if (v === 'belt') this.hud.msg('Conveyor: press where the line starts, hold, point where it ends, release', '#8fe8ff', 6);
    else if (v) this.hud.msg(`${ITEMS[v].name}: ${BUILD[v].map(([i, n]) => `${n} ${ITEMS[i].name.toLowerCase()}`).join(' + ')}`, '#8fe8ff', FCFG.drills[v] ? 1.8 : 4);
    if (FCFG.drills[v]) this.sayHold = performance.now() + 1800;       // столько строка о составе не уступает строке о руде
  }

  // Строка о том, что лежит под проектом бура в клетке s: «Below: Copper ore 1200 · Coal 600». Под бур смотрят
  // не каждый кадр: заново — когда проект переехал в другую клетку или прошла секунда.
  surveyLine(kind, s, now) {
    const c = (this._sv ||= { k: '', t: 0, text: '', color: '' }), k = `${kind},${s.x},${s.y},${s.z}`;
    if (c.k === k && now - c.t < 1) return c;
    c.k = k; c.t = now;
    const v = this.factory.survey(kind, s.x, s.y, s.z);
    const ids = v ? Object.keys(v.ores).sort((a, b) => v.ores[b] - v.ores[a]) : [];
    if (!v) { c.text = ''; return c; }
    c.color = ids.length ? '#9ff0c0' : '#ff9a7a';
    c.text = ids.length ? `Below: ${ids.map((id) => `${ITEMS[id].name} ${v.ores[id]}`).join(' · ')}${v.sealed ? ' · more is sealed' : ''}`
      : v.sealed ? 'Only sealed ore below: break the relays of this belt first' : 'No ore below this spot';
    return c;
  }

  // Что можно разобрать разборщиком: всё, что строят на вкладке BUILD, — машины завода, станки, сундуки и маяк.
  canDismantle(id) {
    const info = BLOCKS[id];
    return !!info && (!!info.machine || !!info.chest || !!info.station || id === B.BEACON);
  }

  // Куда встанет проект: клетка в _spot и можно ли туда строить (место свободно, деталей хватает).
  buildSpot(t) {
    const s = _spot;
    if (!t.hit) return null;
    s.x = t.x; s.y = t.y; s.z = t.z;
    s.swap = this.swapTarget(t);
    if (s.swap) { s.free = true; s.ok = !this.swapLack(s.swap, this.build); return s; }
    if (!REPLACE(t.id)) { s.x += t.nx; s.y += t.ny; s.z += t.nz; }
    s.free = REPLACE(this.world.getBlock(s.x, s.y, s.z)) && s.y >= 1 && s.y <= 126 && !this.occupied(s.x, s.y, s.z, 1);
    s.ok = s.free && this.canBuild(this.build) > 0;
    return s;
  }

  // ---- замена на месте: с проектом разветвителя лента под лучом заменяется им, с проектом ленты — разветвитель
  // лентой. Детали снятого возвращаются, груз остаётся на линии.

  // Что под лучом заменит проект в руке (или null).
  swapTarget(t) {
    const b = this.build, k = t.hit ? BLOCKS[t.id]?.machine : null;
    if (!k || !SWAPS[b] || SWAPS[b] !== k) return null;
    const e = this.factory.get(t.x, t.y, t.z);
    return e && e.kind === k ? e : null;
  }

  // Куда встанет новое на месте e — по соседям линии. Разветвитель: по ходу соседа, который сюда выдаёт (лучше —
  // того, что идёт прямо), чтобы вход был сзади. Лента: к соседу, который берёт и ведёт прочь (лучше — прямо, как
  // стоял разветвитель; лучше лента, чем машина). Соседей нет — как стояло прежнее.
  swapDir(e, kind) {
    const f = this.factory;
    let d = -1, rank = 0;
    for (let k = 0; k < 4; k++) {
      if (kind === 'splitter') {
        const n = f.get(e.x - DIRS[k][0], e.y, e.z - DIRS[k][1]);
        if (n && n.kind !== 'lift' && f.feeds(n, e) && (d < 0 || k === e.d)) d = k;
      } else {
        const n = f.at(e.x + DIRS[k][0], e.y, e.z + DIRS[k][1]);
        if (!n || n.kind === 'pylon' || n.kind === 'loader' || f.feeds(n, e)) continue;
        const r = (k === e.d ? 4 : 0) + (n.kind === 'belt' ? 2 : 1);
        if (r > rank) { rank = r; d = k; }
      }
    }
    return d < 0 ? e.d : d;
  }

  // Каких деталей не хватит на замену: детали снятого возвращаются и идут в счёт.
  swapLack(e, kind) {
    const back = Object.fromEntries(BUILD[e.kind]);
    return BUILD[kind].find(([id, n]) => this.player.count(id) + (back[id] || 0) < n) || null;
  }

  swap(e, kind) {
    if (this.swapLack(e, kind)) return false;
    const p = this.player, old = e.kind, d = this.swapDir(e, kind), cargo = e.items || [];
    this.factory.remove(e.x, e.y, e.z);
    for (const [id, n] of BUILD[old]) { p.add(id, n); this.hud.gain(id, n); }
    for (const [id, n] of BUILD[kind]) p.remove(id, n);
    this.world.setBlock(e.x, e.y, e.z, machineBlock(kind, d));
    // что ехало по линии, едет дальше
    this.factory.add(kind, e.x, e.y, e.z, d, null).items = cargo.map((c, i) => ({ id: c.id, q: c.q, p: kind === 'belt' ? Math.max(0, 0.75 - i * FCFG.beltGap) : 0 }));
    this.hud.msg(`${ITEMS[kind].name} in place of the ${ITEMS[old].name.toLowerCase()}: ${BUILD[old].map(([id, n]) => `${n} ${ITEMS[id].name.toLowerCase()}`).join(' + ')} back`, '#9ff0c0', 3.5);
    this.sfx.place();
    this.hooks.pulse('main', 0.3, 25);
    this.save();
    return true;
  }

  // Янтарная рамка вокруг того, что будет заменено, и подсказка.
  drawSwap(h, e, pulse) {
    const q = pose(e.x, e.y, e.z), a = pulse * 1.1, hy = (BOXES[this.world.getBlock(e.x, e.y, e.z)]?.[4] || 1) + 0.08;
    h.put(q, 0.5, hy / 2, -0.03, 1.12, hy, 0.06, 1, 0.62, 0.1, a); h.put(q, 0.5, hy / 2, 1.03, 1.12, hy, 0.06, 1, 0.62, 0.1, a);
    h.put(q, -0.03, hy / 2, 0.5, 0.06, hy, 1, 1, 0.62, 0.1, a); h.put(q, 1.03, hy / 2, 0.5, 0.06, hy, 1, 1, 0.62, 0.1, a);
    this.tell('swap', 'This replaces the piece you point at — its parts come back', 6);
  }

  buildHands(ctl) {
    const main = ctl.main, off = ctl.off, t = this.target, b = this.build, face = this.faceDir(ctl);
    if (b === 'select' || layoutId(b)) {
      // рамка выделения и макет — в topview.js; открыть машину можно и с ними в руке
      this.top.toolHands(ctl, t);
      if (ctl.interact && t.hit) this.openAt(t);
      if (ctl.vr && off.useDown && this.top.cast(off, this.reachNow(), _ray).hit) this.openAt(_ray);
      return;
    }
    if (ctl.rotate && b !== 'dismantle' && ITEMS[b]?.machine) {      // сундук с разделами вращать незачем
      // поворот выхода на четверть оборота по часовой стрелке; после него проект уже не следит за взглядом
      let from = this.buildDir >= 0 ? this.buildDir : dirOf(face.x, face.z);
      if (b === 'belt') {
        // лента у выхода машины или у сундука встаёт сама; кнопка поворачивает её от того, что показано, и в этой
        // клетке дальше решает игрок
        const s = this.lay || this.layStart(_lay);
        if (s) {
          const k = `${s.x},${s.y},${s.z}`, a = this.turnAt === k ? -1 : this.layAuto(s, _lay);
          if (a >= 0) from = a;
          this.turnAt = k;
        }
      }
      this.buildDir = TURN_CW[from];
      this.sfx.click();
      this.tell('rotate', b === 'belt' ? 'Turned: a conveyor next to a machine or a chest turns by itself, and this button overrides it here' : 'The output now stays where you turned it. Pick the project again to make it follow your look', 5);
    }
    // на экране годится любая кнопка мыши, в шлеме — курок главной руки
    const use = ctl.vr ? main.use : main.use || main.alt, down = ctl.vr ? main.useDown : main.useDown || main.altDown;
    if (b === 'dismantle') {
      // по одному на нажатие; ленту можно снимать, не отпуская кнопку
      const belt = t.hit && (BLOCKS[t.id]?.machine === 'belt' || BLOCKS[t.id]?.machine === 'lift');
      if (t.hit && this.useCd <= 0 && (down || (belt && use)) && this.canDismantle(t.id)) {
        const info = BLOCKS[t.id];
        this.breakBlock(t.x, t.y, t.z, t.id, info);
        this.sfx.broke(soundOf(info));
        this.hooks.pulse('main', 0.4, 40);
        this.useCd = 0.2;
        this.save();
      } else if (down && this.useCd <= 0 && this.pins.aim && this.pins.take(this.pins.aim)) {
        // метка входа: когда в её клетке уже ничего не стоит
        this.hooks.pulse('main', 0.4, 40);
        this.useCd = 0.2;
      }
    } else if (b === 'belt') this.layHands(ctl, use, down);
    else if (use && this.useCd <= 0 && (down || b === 'lift')) {
      // труба ставится очередью, пока кнопка зажата; остальное — по одному на нажатие
      if (this.place(ITEMS[b], t, face, null, true)) this.useCd = 0.24;
      else if (down) {
        const sw = this.swapTarget(t), lack = (sw && this.swapLack(sw, b)) || BUILD[b].find(([id, n]) => this.player.count(id) < n);
        if (lack) this.hud.msg(`Not enough ${ITEMS[lack[0]].name.toLowerCase()}: ${this.player.count(lack[0])} of ${lack[1]}`, '#ff9a7a', 2.5);
        this.sfx.deny();
        this.useCd = 0.2;
      }
    }
    // открыть машину или сундук со стройкой в руке: клавиша F или курок другой руки
    if (ctl.interact && t.hit) this.openAt(t);
    if (ctl.vr && off.useDown && this.top.cast(off, this.reachNow(), _ray).hit) this.openAt(_ray);
  }

  // ---- прокладка конвейера одним движением: нажал в одной клетке, довёл луч до другой, отпустил

  // Ответы мира для поиска пути (см. lay.js).
  layWorld() {
    const w = this.world, f = this.factory;
    return (this._lw ||= {
      // лента низкая: тот, кто стоит в клетке ногами, ей не мешает (окажется на ней) — мешает только трубе
      free: (x, y, z) => { const id = w.getBlock(x, y, z); return id !== UNLOADED && y >= 1 && y <= 126 && REPLACE(id) && !this.beltBlocked(x, y, z); },
      tall: (x, y, z) => !this.occupied(x, y, z, 1),
      solid: (x, y, z) => SOLID[w.getBlock(x, y, z)] === 1,
      ent: (x, y, z) => { const e = f.get(x, y, z); return e ? (e.kind === 'lift' ? 'lift' : 'other') : BLOCKS[w.getBlock(x, y, z)]?.chest ? 'other' : null; },
    });
  }

  // Мешает ли чьё-то тело ленте в клетке. Лента высотой в четверть блока: кто стоит в этой клетке ногами,
  // просто окажется на ней (layBuild его поднимет), если над головой есть место. Мешает тело, которое клетка
  // режет выше ног, — и тот, кому некуда подняться.
  beltBlocked(x, y, z) {
    const w = this.world, top = y + BELT_TOP;
    const bad = (q) => x + 1 > q.x - q.r && x < q.x + q.r && z + 1 > q.z - q.r && z < q.z + q.r && y + 1 > q.y && y < q.y + q.h
      && (q.y < y - 0.01 || (q.y < top && hits(w, q.x, top, q.z, q.r, q.h)));
    if (bad(this.body)) return true;
    for (const m of this.mobs.list) if (bad(m.body)) return true;
    return false;
  }

  // Клетка, на которую показывает луч (он попал не в машину): у грани блока. Если у боковой грани лента повисла
  // бы в воздухе: грань верхнего блока уступа — значит, на этот уступ (так конвейер заводят наверх, стоя внизу),
  // а ниже по стене — к её подножию.
  layCell(t) {
    let x = t.x, y = t.y, z = t.z;
    if (REPLACE(t.id)) return { x, y, z };
    const W = this.layWorld(), side = !t.ny && W.free(x + t.nx, y - 1, z + t.nz);
    if (side && W.free(x, y + 1, z)) return { x, y: y + 1, z };
    x += t.nx; y += t.ny; z += t.nz;
    if (side) for (let k = 0; k < 24 && W.free(x, y - 1, z); k++) y--;
    return { x, y, z };
  }

  // Откуда пойдёт лента. Луч попал в машину или в ленту — из клетки, куда та выдаёт, и по её ходу (у буровой
  // известно, с какой стороны выход: туда лента и ляжет). Иначе — клетка у грани под лучом; если в неё выдаёт
  // соседняя машина, лента тоже ляжет по её ходу. { x, y, z, d0 — ход или −1, src — машина-источник }.
  layStart(t) {
    if (!t.hit) return null;
    const f = this.factory, W = this.layWorld(), gives = (e) => e && e.kind !== 'lift' && e.kind !== 'pylon' && !NO_OUT.has(e.kind);
    const e = BLOCKS[t.id]?.machine ? f.get(t.x, t.y, t.z) : null;
    if (gives(e)) {
      // у разветвителя три выхода: берётся тот, в чью грань ткнули, иначе передний
      let d = e.d;
      if (e.kind === 'splitter' && (t.nx || t.nz)) { const k = dirOf(t.nx, t.nz); if (k !== (e.d ^ 1)) d = k; }
      const x = e.x + DIRS[d][0], z = e.z + DIRS[d][1];
      if (W.free(x, e.y, z)) return { x, y: e.y, z, d0: d, src: e };
    }
    const { x, y, z } = this.layCell(t);
    let d0 = -1;
    for (let k = 0; k < 4 && d0 < 0; k++) { const n = f.get(x - DIRS[k][0], y, z - DIRS[k][1]); if (gives(n) && n.d === k) d0 = k; }
    return { x, y, z, d0, src: null };
  }

  // Куда сама встанет одиночная лента в клетке s, если нажать и отпустить, не уводя луч: в то, на что показывают
  // (сундук, машина или лента рядом с клеткой), иначе по ходу машины, которая в эту клетку выдаёт; −1 — никуда,
  // тогда по взгляду. То же считает поиск пути (lay.js) для пути из одной клетки.
  layAuto(s, t) {
    const into = t.hit ? this.layGoal(t, s).into : null;
    if (into && into.y === s.y && Math.abs(into.x - s.x) + Math.abs(into.z - s.z) === 1 && !into.out.some(([x, z]) => x === s.x && z === s.z)) return dirOf(into.x - s.x, into.z - s.z);
    return s.d0;
  }

  // Ход одиночной ленты в клетке s: подобранный сам, а если игрок повернул её здесь кнопкой — его.
  layFace(s, t, dir) {
    const a = this.turnAt === `${s.x},${s.y},${s.z}` ? -1 : this.layAuto(s, t);
    return a >= 0 ? a : this.buildDir >= 0 ? this.buildDir : dirOf(dir.x, dir.z);
  }

  // Куда довести ленту: машина, сундук или другая лента под лучом — подвести к ней вплотную (но не туда, куда
  // она сама выдаёт); иначе — клетка у грани под лучом.
  layGoal(t, L) {
    const info = BLOCKS[t.id], e = info?.machine ? this.factory.get(t.x, t.y, t.z) : null;
    // луч всё ещё на машине, от которой ведут: пока одна лента у её выхода
    if (e && e === L.src) return { x: L.x, y: L.y, z: L.z, key: `c${L.x},${L.y},${L.z}` };
    if (e && e.kind !== 'pylon' && e.kind !== 'loader') {
      const out = [];
      if (e.kind !== 'lift' && !NO_OUT.has(e.kind)) {
        const [dx, dz] = DIRS[e.d];
        out.push([e.x + dx, e.z + dz]);
        if (e.kind === 'splitter') out.push([e.x + dz, e.z - dx], [e.x - dz, e.z + dx]);
      }
      return { into: { x: e.x, y: e.y, z: e.z, out, top: takesTop(e), belt: e.kind === 'lift' }, key: `i${e.x},${e.y},${e.z}` };
    }
    if (info?.chest) return { into: { x: t.x, y: t.y, z: t.z, out: [], top: true }, key: `i${t.x},${t.y},${t.z}` };
    const { x, y, z } = this.layCell(t);
    return { x, y, z, key: `c${x},${y},${z}` };
  }

  // Лента в руке: нажатие начинает путь, пока кнопка зажата — путь идёт до клетки под лучом (пересчитывается,
  // когда луч перешёл на другую клетку), отпускание строит его целиком. Одно нажатие на месте — одна лента.
  layHands(ctl, use, down) {
    const m = ctl.main, t = _lay, p = this.player, face = this.faceDir(ctl);
    this.top.cast(m, this.top.on ? TOP.reach : LAY.reach, t);
    let L = this.lay;
    if (!L) {
      if (!down || this.useCd > 0) return;
      const s = this.layStart(t);
      if (!s) return;
      L = this.lay = { ...s, key: '', job: null, path: null, ok: false, lack: null, fresh: false, ms: 0, sw: this.swapTarget(this.target), swNow: false };
    }
    if (t.hit) {
      const look = this.buildDir >= 0 ? this.buildDir : dirOf(face.x, face.z), g = this.layGoal(t, L);
      const force = this.turnAt === `${L.x},${L.y},${L.z}` ? this.buildDir : -1, key = `${g.key}|${look}|${force}`;
      // луч перешёл на другую клетку — новый поиск; прежний путь виден, пока новый не найден
      if (key !== L.key) {
        L.key = key;
        const W = this.layWorld();
        L.job = g.into || W.free(g.x, g.y, g.z) ? laySearch(W, L, L.d0, g, look, force) : { done: true, path: null, why: 'goal', run: () => true };
        L.ms = 0;
      }
    }
    // поиск идёт по кусочку за кадр; при отпускании досчитывается сразу
    if (L.job) {
      const t0 = performance.now();
      let done = L.job.run(use ? LAY.slice : Infinity);
      while (!done && performance.now() - t0 < LAY.ms) done = L.job.run(LAY.slice);
      L.ms = Math.max(L.ms, performance.now() - t0);
      if (done) {
        L.path = L.job.path;
        L.why = L.job.why;
        L.job = null;
        // хватит ли деталей на весь путь
        const need = {};
        if (L.path) for (const c of L.path.cells) for (const [id, n] of BUILD[c.kind]) need[id] = (need[id] || 0) + n;
        L.lack = Object.entries(need).find(([id, n]) => p.count(id) < n) || null;
        L.ok = !!L.path && !L.lack;
        L.fresh = true;
      }
    }
    // нажали на разветвитель и не увели с него луч — он будет заменён лентой; увели — линия от его выхода
    L.swNow = !!L.sw && this.swapTarget(this.target) === L.sw;
    if (!use) {
      this.lay = null;
      if (L.swNow) { this.useCd = 0.2; if (!this.swap(L.sw, 'belt')) this.sfx.deny(); } else this.layBuild(L);
      return;
    }
    if (L.swNow) return;
    // что выйдет — строкой на табло: сколько лент и труб, а если не хватает деталей — чего
    if (!L.fresh) return;           // первый поиск ещё идёт
    if (!L.path) this.hud.msg(this.layNo(L), '#ff9a7a', 0.4);
    else if (L.lack) this.hud.msg(`Not enough ${ITEMS[L.lack[0]].name.toLowerCase()}: ${p.count(L.lack[0])} of ${L.lack[1]}`, '#ff9a7a', 0.4);
    else if (L.path.cells.length > 1) this.hud.msg(`${L.path.belts} conveyor${L.path.belts === 1 ? '' : 's'}${L.path.lifts ? ` + ${L.path.lifts} vertical` : ''} — release to build`, '#8fe8ff', 0.4);
  }

  // Почему линию не проложить — строкой для табло.
  layNo(L) {
    if (L.path) return 'Something stands in the way of the line now';      // путь был, но к отпусканию клетку заняли
    if (L.why === 'start') return 'No room for a conveyor where the line starts';
    if (L.why === 'goal') return 'No room for a conveyor there';
    if (L.why === 'long') return `Too long for one line: ${LAY.max} conveyors at most — lead it in two parts`;
    return 'No way to lead a conveyor there';
  }

  // Построить проложенный путь: все ленты и трубы разом.
  layBuild(L) {
    const p = this.player, W = this.layWorld(), cells = L.path?.cells;
    this.useCd = 0.2;
    if (!cells || !L.ok || cells.some((c) => !W.free(c.x, c.y, c.z) || (c.kind === 'lift' && !W.tall(c.x, c.y, c.z)))) {
      if (L.lack) this.hud.msg(`Not enough ${ITEMS[L.lack[0]].name.toLowerCase()}: ${p.count(L.lack[0])} of ${L.lack[1]}`, '#ff9a7a', 2.5);
      else this.hud.msg(this.layNo(L), '#ff9a7a', 2);
      this.sfx.deny();
      return false;
    }
    const list = [];
    for (const c of cells) {
      list.push(c.x, c.y, c.z, machineBlock(c.kind, c.d));
      this.factory.add(c.kind, c.x, c.y, c.z, c.d, null);
      for (const [id, n] of BUILD[c.kind]) p.remove(id, n);
    }
    this.world.setBlocks(list);
    // лента легла под ноги — игрок и машины, стоявшие в её клетках, теперь стоят на ней
    for (const c of cells) {
      if (c.kind !== 'belt') continue;
      const top = c.y + BELT_TOP;
      for (const q of [this.body, ...this.mobs.list.map((m) => m.body)]) {
        if (c.x + 1 > q.x - q.r && c.x < q.x + q.r && c.z + 1 > q.z - q.r && c.z < q.z + q.r && q.y >= c.y - 0.01 && q.y < top) { q.y = top; q.vy = 0; }
      }
    }
    this.sfx.place();
    this.hooks.pulse('main', 0.3, 25);
    if (cells.length > 1) this.hud.msg(`Built: ${L.path.belts} conveyor${L.path.belts === 1 ? '' : 's'}${L.path.lifts ? ` + ${L.path.lifts} vertical` : ''}`, '#9ff0c0', 2.5);
    this.tell('machine', ctlHint(this.ctl?.vr), 7);
    this.save();
    return true;
  }

  // Голограмма пути: ленты со стрелкой хода и столбы труб; красная — пути нет или не хватает деталей.
  drawLay(h, L, pulse) {
    const ok = L.ok, r = ok ? 0.25 : 1, g = ok ? 0.85 : 0.15, b = ok ? 1 : 0.1;
    if (!L.path) { h.put(pose(L.x, L.y, L.z), 0.5, 0.12, 0.5, 0.9, 0.2, 0.9, r, g, b, pulse); return; }
    for (const c of L.path.cells) {
      const e = pose(c.x, c.y, c.z);
      if (c.kind === 'lift') { h.put(e, 0.5, 0.5, 0.5, 0.72, 1, 0.72, r, g, b, pulse); continue; }
      const [dx, dz] = DIRS[c.d];
      h.put(e, 0.5, 0.12, 0.5, 0.9, 0.2, 0.9, r, g, b, pulse);
      h.put(e, 0.5 + dx * 0.24, 0.27, 0.5 + dz * 0.24, Math.abs(dx) * 0.3 + 0.14, 0.05, Math.abs(dz) * 0.3 + 0.14, 1, 0.85, 0.2, 1.2);
    }
  }

  // Голограмма: машина там, где она встанет (голубая — можно, красная — нельзя), со стрелкой выхода; у разборщика —
  // красная подсветка того, что он разберёт.
  drawBuild(now, ctl) {
    const h = this.holo, b = this.build, t = this.target;
    h.begin();
    const pulse = 0.85 + Math.sin(now * 6) * 0.15;
    if (b === 'belt' && this.state === 'play' && !this.ui.visible) {
      // лента: пока кнопка зажата — весь путь; иначе одна лента там, откуда он начнётся
      const L = this.lay, sw = L ? (L.swNow ? L.sw : null) : this.swapTarget(t), s = L || sw ? null : this.layStart(_lay);
      if (sw) {
        // разветвитель под лучом заменится лентой: рамка вокруг него и лента с её будущим ходом
        this.drawSwap(h, sw, pulse);
        this.drawLay(h, { ok: true, path: { cells: [{ x: sw.x, y: sw.y, z: sw.z, kind: 'belt', d: this.swapDir(sw, 'belt') }] } }, pulse);
      } else if (L) this.drawLay(h, L, pulse);
      else if (s) {
        const ok = this.layWorld().free(s.x, s.y, s.z) && this.canBuild('belt') > 0;
        this.drawLay(h, { ok, path: { cells: [{ ...s, kind: 'belt', d: this.layFace(s, _lay, this.faceDir(ctl)) }] } }, pulse);
      }
    } else if (b && b !== 'select' && !layoutId(b) && this.state === 'play' && !this.ui.visible && t.hit) {
      if (b === 'dismantle') {
        if (this.canDismantle(t.id)) {
          const e = pose(t.x, t.y, t.z), model = MODELS[t.id];
          if (model) for (const m of model) h.put(e, (m[0] + m[3]) / 2, (m[1] + m[4]) / 2, (m[2] + m[5]) / 2, m[3] - m[0] + 0.05, m[4] - m[1] + 0.05, m[5] - m[2] + 0.05, 1, 0.12, 0.08, pulse);
          else h.put(e, 0.5, 0.5, 0.5, 1.05, 1.05, 1.05, 1, 0.12, 0.08, pulse);
        }
      } else {
        const s = this.buildSpot(t), it = ITEMS[b];
        if (s) {
          const fd = this.faceDir(ctl), face = s.swap ? this.swapDir(s.swap, b) : this.buildDir >= 0 ? this.buildDir : dirOf(fd.x, fd.z), model = MODELS[it.place + (it.orient === 'machine' ? face : 0)], e = pose(s.x, s.y, s.z);
          if (s.swap) this.drawSwap(h, s.swap, pulse);
          const tr = s.ok ? 0.25 : 1, tg = s.ok ? 0.85 : 0.15, tb = s.ok ? 1 : 0.1;
          let top = 0;
          for (const m of model) {
            const c = m[6];
            h.put(e, (m[0] + m[3]) / 2, (m[1] + m[4]) / 2, (m[2] + m[5]) / 2, m[3] - m[0], m[4] - m[1], m[5] - m[2],
              lerp(((c >> 16) & 255) / 255, tr, 0.65), lerp(((c >> 8) & 255) / 255, tg, 0.65), lerp((c & 255) / 255, tb, 0.65), pulse);
            if (m[4] > top) top = m[4];
          }
          // стрелка: куда машина выдаёт (у разветвителя — три)
          const arrow = (dx, dz) => {
            h.put(e, 0.5 + dx * 0.62, top + 0.12, 0.5 + dz * 0.62, Math.abs(dx) * 0.46 + 0.07, 0.04, Math.abs(dz) * 0.46 + 0.07, 1, 0.85, 0.2, 1.2);
            h.put(e, 0.5 + dx * 0.9, top + 0.12, 0.5 + dz * 0.9, 0.2, 0.05, 0.2, 1, 0.85, 0.2, 1.2);
          };
          const [dx, dz] = DIRS[face];
          if (it.machine && b !== 'pylon' && b !== 'lift' && b !== 'dome') arrow(dx, dz);
          if (b === 'splitter') { arrow(dz, -dx); arrow(-dz, dx); }
          // проект бура говорит, что под ним лежит, ещё до постройки. Эта строка главнее прочих: уступает только
          // составу проекта сразу после выбора и разовой подсказке (tell), пока те на экране
          if (FCFG.drills[b] && !(performance.now() < this.sayHold)) {
            const sv = this.surveyLine(b, s, now);
            if (sv.text) this.hud.msg(sv.text, sv.color, 0.7);
          }
          // огонёк над голограммой: дотянется ли сюда питание (для опоры — свяжется ли она с сетью)
          if (MACHINES[b]?.power || b === 'pylon') {
            const pw = this.factory.powerAt(s.x, s.y, s.z, b === 'pylon');
            h.put(e, 0.5, top + 0.4, 0.5, 0.16, 0.16, 0.16, pw === 2 ? 0.3 : 1, pw === 2 ? 1 : pw ? 0.75 : 0.15, pw === 2 ? 0.45 : 0.1, 1.3);
            if (!pw) this.tell(b === 'pylon' ? 'nolink' : 'nopower', b === 'pylon' ? `Red light: no boiler or pylon within ${FCFG.pylonLink} blocks to link to` : `Red light: no power here — it reaches ${FCFG.boilerRange} blocks from a boiler or a linked pylon`, 6);
          }
        }
      }
    }
    h.end();
  }


  // ------------------------------------------------------------------ рост персонажа, вес, тревога (perks.js)

  // Раз в полсекунды: опыт за впервые взятые в руки вещи, перки скорости и скрытности, чутьё на жилы.
  growth() {
    const p = this.player;
    if (!p.grown) {
      // старое сохранение: опыт за всё, что уже открыто и сделано, начисляется один раз и без сообщений
      p.grown = true;
      p.belts = Math.max(p.belts, this.gen.beltAt(this.body.x, this.body.z), this.relays.size || this.bunkers.size ? 1 : 0);
      addXp(p, p.known.size * XP.item + this.bunkers.size * XP.terminal + this.relays.size * XP.relay + this.bosses.size * XP.director + p.belts * XP.belt);
      p.xpKnown = p.known.size;
      if (p.level > 1) this.hud.msg(`Level ${p.level} for what you have already done: ${points(p)} perk points wait in the menu (BAG → SKILLS)`, '#c9a8ff', 8);
    }
    if (p.known.size > p.xpKnown) { const n = p.known.size - p.xpKnown; p.xpKnown = p.known.size; this.gainXp(n * XP.item); }
    this.paceK = 1 + perk(p, 'path') + p.worn('pace');
    this.factory.turretK = 1 + perk(p, 'feed');
    this.quiet = Math.min(0.7, (p.perks.quiet || 0) * 0.08 + p.worn('hush'));
    // «самозарядные» магазины добирают по патрону раз в секунду
    if ((this.loadTick = !this.loadTick)) p.selfLoad();
    // чутьё на жилы (перк разведчика): с киркой в руке — что лежит под блоком, на который она смотрит
    const depth = perk(p, 'sense'), t = this.target, it = p.held();
    if (depth && t?.hit && !this.build && !this.ui.visible && it?.tool === 'pick' && this.state === 'play' && (this.hud.sayT <= 0 || this.hud.sayKey.startsWith('Vein sense'))) {
      const list = this.oreUnder(t.x, t.y + 1, t.z, 1, depth), sum = {};
      for (const o of list || []) sum[o[3]] = (sum[o[3]] || 0) + 1;
      const ids = Object.keys(sum).sort((a, c) => sum[c] - sum[a]);
      if (ids.length) this.hud.msg(`Vein sense: ${ids.map((id) => `${ITEMS[id].name} ×${sum[id]}`).join(' · ')}${list.sealed ? ' · more is sealed' : ''}`, '#9ff0c0', 0.9);
    }
  }

  gainXp(n) {
    const p = this.player, up = addXp(p, n);
    p.changed = true;
    if (!up) return;
    this.sfx.crate();
    const last = p.level >= LEVEL_MAX, pts = points(p);
    // несколько уровней подряд — одна карточка, о последнем
    this.cards = this.cards.filter((c) => c.kicker !== 'LEVEL UP');
    this.card({ kicker: 'LEVEL UP', title: `Level ${p.level}`, badge: p.level, color: '#c9a8ff', time: 5,
      text: last ? 'The last level. Every perk point is yours — spend what is left.' : `A perk point${pts > 1 ? ` — ${pts} to spend now` : ''}. Open the menu: BAG tab, then SKILLS.`,
      foot: 'trigger or any button closes this' },
    last ? `Level ${p.level} — the last one` : `Level ${p.level}: a perk point — spend it in the menu (BAG → SKILLS)`, '#c9a8ff');
  }

  // Карточка на всё поле зрения (hud.card). В бою она закрыла бы врага: тогда сейчас — только строка line, а
  // карточка ждёт, пока станет тихо. Карточки идут по одной.
  card(o, line = '', color = '#ffffff') {
    this.cards.push(o);
    if (line && this.mobs.list.some((q) => q.aggro)) this.hud.msg(line, color, 6);
  }

  cardTick(ctl) {
    const hud = this.hud, calm = this.state === 'play' && !this.ui.visible && !this.mobs.list.some((q) => q.aggro);
    if (hud.cardT > 0) {
      // курок любой руки закрывает карточку — и до отпускания больше ничего не делает; враг рядом — тоже
      const by = hud.cardAge > 0.5 && hud.cardT > 0.2 ? ['main', 'off'].find((h) => ctl[h].useDown || ctl[h].altDown) : null;
      if (by) { const c = ctl[by]; this.mask[by] = true; c.use = c.alt = c.useDown = c.altDown = false; }
      if (by || !calm) hud.cardOff();
      return;
    }
    if (!this.cards.length || !calm) return;
    hud.card(this.cards.shift());
    this.sayHold = 0;
  }

  // Что показать на карточке чертежа: чем он становится в игре. Машина — её значок; рецепт — из чего и что
  // выходит (не больше двух рядов); умение машины — сама машина.
  planCard(plan) {
    const rows = [], kinds = Object.keys(BUILD_PLAN).filter((k) => BUILD_PLAN[k] === plan.id);
    let foot = '';
    if (kinds.length) { rows.push(kinds.map((k) => ({ it: ITEMS[k] }))); foot = 'It is in the menu now: BUILD tab'; }
    for (const r of RECIPES.filter((q) => q.plan === plan.id).slice(0, 2)) {
      rows.push([...r.ins.map(([id, n]) => ({ it: ITEMS[id], n })), 'to', { it: ITEMS[r.out], n: r.n }]);
      foot = r.at ? `The new recipe works at the ${STATIONS[r.at]?.name?.toLowerCase() || 'bench'} and in a constructor` : 'The new recipe is in the menu: CRAFT tab, by hand';
    }
    if (plan.id === 'sort') { rows.push([{ it: ITEMS.splitter }]); foot = 'Open any splitter: each output can be given a list'; }
    if (plan.id === 'crush') { rows.push([{ it: ITEMS.ore_iron, n: 1 }, 'to', { it: ITEMS.crushed_iron, n: 2 }]); foot = 'Open a constructor: CRUSH makes it now, for copper, lead, iron and zinc'; }
    return { kicker: `BLUEPRINT · ${this.player.plans.size} of ${PLANS.length}`, title: plan.name, rows, text: plan.text, foot, color: '#8fe8ff', time: 8 };
  }

  // Ступень тревоги пояса (по умолчанию — того, где стоит игрок): 0 — тихо.
  heatStep(belt = this.gen.beltAt(this.body.x, this.body.z)) { return alarmStep(this.heat[belt] || 0); }

  // Выстрел: тревога пояса, где стоит игрок, растёт. У самой высадки тихо всегда; под землёй слышно хуже.
  shotNoise(noise) {
    const b = this.body, belt = this.gen.beltAt(b.x, b.z);
    if (this.gen.centerDist(b.x, b.z) < CFG_SPAWN.safe || this.duel()) return;      // бой с директором пояс не поднимает
    const was = this.heatStep(belt);
    const k = noise * (1 - perk(this.player, 'quiet')) * this.quietK(belt) * (this.under > 0.6 ? 0.35 : 1);
    this.heat[belt] = alarmShot(this.heat[belt] || 0, k);
    const now = this.heatStep(belt);
    if (now > was) {
      this.hud.msg(`${BELTS[belt]}: ${ALARM.names[now]} — ${now >= ALARM.squadAt ? 'squads are sent to your shots' : 'more machines come to the noise'}. It fades by itself, and every machine you destroy takes some of it off`, now >= 2 ? '#ff8a7a' : '#ffb060', 6);
      this.sfx.mobAlert(0);
      this.squadT = Math.min(this.squadT, 12);
    }
  }

  // Что сделано в поясе, 0..1: его заводы машин и его директор — поровну (где есть только одно из двух, оно и
  // есть всё), каждый остановленный завод — своя доля. 1 — пояс зачищен до конца. В Котловине ни заводов, ни
  // директора нет: она живёт по Ржавым пустошам — зачистил их, и у высадки тоже спокойно.
  beltDone(belt) {
    const per = WORKS.per[belt] || 0, boss = BOSS.belts.includes(belt), parts = (per ? 1 : 0) + (boss ? 1 : 0);
    if (!parts) return belt === 0 ? this.beltDone(1) : 0;
    return ((per ? Math.min(1, this.works.count(belt) / per) : 0) + (boss && this.bosses.has(belt) ? 1 : 0)) / parts;
  }

  // Во сколько раз меньше обычных машин в поясе, зачищенном наполовину и больше (в зачищенном до конца —
  // свой, редкий порядок: CFG_SPAWN.rest, см. Mobs.update).
  spawnK(belt) { return (1 - CFG_SPAWN.calm * this.beltDone(belt)) * this.towerCalm(belt); }

  // Во сколько раз слабее набирается тревога пояса: победа над директором, остановленные заводы машин и сломанные
  // радиостанции складываются.
  quietK(belt) { return (this.bosses.has(belt) ? ALARM.boss : 1) * this.works.quiet(belt) * (1 - TOWER.quiet * (this.towerK[belt] || 0)) * this.events.alarmK; }      // в магнитную бурю тревога не растёт

  // Директор не спит: он дерётся один — пояс не шлёт ни отрядов, ни новых машин и выстрелов не слышит (BOSS.escort).
  duel() { return this.mobs.list.some((m) => m.d.boss && !m.dead); }

  // Ведущий патруля вызвал подмогу: тревога пояса растёт, к игроку идут машины.
  patrolCall(m) {
    if (this.duel()) return;      // при директоре подмогу не шлют
    const b = this.body, belt = this.gen.beltAt(m.body.x, m.body.z);
    this.heat[belt] = Math.min(100, (this.heat[belt] || 0) + PATROL.heat * this.quietK(belt));
    const n = this.mobs.guard(b.x, b.y, b.z, belt, PATROL.backup, 34, 50);
    this.hud.msg(`The patrol has called for backup${n ? `: ${n} more machines are coming` : ''}`, '#ff8a7a', 5);
    this.sfx.mobAlert(0);
  }

  // ---------------------------------------------------------------- тяжёлые машины

  heavyHint(m) { this.tell('heavy', `A heavy machine — ${an(m.d.name)}. What it does hangs on one part: shoot that part off and it cannot do it again. It turns slowly: the power cell is on its back`, 9, '#d9a0ff'); }

  abilHint(kind) {
    const text = { quake: 'It slams the ground: jump as it lands, or get out of the ring — and shoot off the pile driver', summon: 'It launches drones from the bay on its back: shoot the bay off',
      smoke: 'Smoke: you cannot aim in it, and most machines fire blind into it. Walk out of the cloud — or shoot off the launcher', gas: 'Gas burns past any armor: get out of the green cloud. The tanks on its back feed the launcher — burst them',
      emp: 'An EMP pulse: the map and everything a boiler powers are down for a few seconds. Shoot the emitter mast off', call: 'It calls for backup through the antenna on its back: shoot it off before it finishes' }[kind];
    if (text) this.tell('abil:' + kind, text, 8, '#d9a0ff');
  }

  // Отбросить игрока от точки (x, z): power — скорость в сторону, up — вверх.
  knock(x, z, power, up) {
    const b = this.body, dx = b.x - x, dz = b.z - z, l = Math.hypot(dx, dz) || 1;
    this.kickX = (dx / l) * power; this.kickZ = (dz / l) * power;
    b.vy = Math.max(b.vy, up); b.onGround = false;
  }

  // Удар тяжёлой машины в землю: кто стоит на земле в радиусе — получает и летит; кто в воздухе — нет.
  quake(m, a, dist) {
    const b = this.body, mb = m.body, d2 = Math.hypot(b.x - mb.x, b.z - mb.z), r = a.r * m.scale;
    this.abilHint('quake');
    if (d2 < r * 3) { this.hooks.pulse('main', 0.8, 140); this.hooks.pulse('off', 0.8, 140); }
    if (this.dead || d2 > r || Math.abs(b.y - mb.y) > 3 || !(b.onGround || b.inWater)) return;
    const k = Math.max(0.3, 1 - d2 / r);
    this.hurt(a.dmg * 1.17 ** m.level * k, mb.x, mb.y, mb.z, { mob: m });
    this.knock(mb.x, mb.z, a.knock * (0.5 + 0.5 * k), a.up * (0.6 + 0.4 * k));
  }

  // ---------------------------------------------------------------- мины

  // Мина в клетке (x, y, z) взрывается.
  detonate(x, y, z) {
    const w = this.world;
    if (w.getBlock(x, y, z) !== B.MINE) return;
    w.setBlock(x, y, z, B.AIR);
    this.mines = [];
    this.mineT = 0;
    this.explode(x + 0.5, y + 0.3, z + 0.5, { boom: MINE.boom, blast: MINE.blast, dmg: MINE.dmg, from: null });
  }

  // Пересекает ли луч мину раньше, чем пролетит max: расстояние до неё или -1. Плита низкая, поэтому
  // попаданием считается и чуть выше, и чуть шире неё.
  mineRay(ox, oy, oz, dx, dy, dz, max) {
    const L = this.mines;
    let best = -1;
    this.mineHit = null;
    for (let i = 0; i < L.length; i += 3) {
      const x0 = L[i] + 0.18, x1 = L[i] + 0.82, y0 = L[i + 1] - 0.02, y1 = L[i + 1] + 0.3, z0 = L[i + 2] + 0.18, z1 = L[i + 2] + 0.82;
      let t0 = 0, t1 = best >= 0 ? best : max, ok = true;
      for (const [o, d, lo, hi] of [[ox, dx, x0, x1], [oy, dy, y0, y1], [oz, dz, z0, z1]]) {
        if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { ok = false; break; } continue; }
        let a = (lo - o) / d, c = (hi - o) / d;
        if (a > c) [a, c] = [c, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, c);
        if (t0 > t1) { ok = false; break; }
      }
      if (ok) { best = t0; this.mineHit = [L[i], L[i + 1], L[i + 2]]; }
    }
    return best;
  }

  // Пуля попала в мину, найденную mineRay.
  mineShot() {
    const m = this.mineHit;
    if (m) this.detonate(m[0], m[1], m[2]);
  }

  // Мины вокруг игрока: кто наступил — взрыв; вблизи мина пищит.
  mineTick(dt) {
    const b = this.body, w = this.world;
    for (let i = this.boomQ.length - 1; i >= 0; i--) {
      const q = this.boomQ[i];
      if ((q.t -= dt) <= 0) { this.boomQ.splice(i, 1); this.detonate(q.x, q.y, q.z); }
    }
    if ((this.mineT -= dt) <= 0) {
      // раз в четверть секунды — какие мины рядом (мин нет ни в Котловане, ни на поверхности)
      this.mineT = 0.25;
      const L = this.mines = [];
      if (this.gen.centerDist(b.x, b.z) > BELT_R[1] - 30 && this.state === 'play') {
        const cx = Math.floor(b.x), cy = Math.floor(b.y), cz = Math.floor(b.z), R = 12;
        for (let y = cy - 5; y <= cy + 5; y++) for (let z = cz - R; z <= cz + R; z++) for (let x = cx - R; x <= cx + R; x++) if (w.getBlock(x, y, z) === B.MINE) L.push(x, y, z);
      }
    }
    if (this.state !== 'play' || this.dead) return;
    let near = Infinity;
    for (let i = 0, L = this.mines; i < L.length; i += 3) {
      const dx = L[i] + 0.5 - b.x, dz = L[i + 2] + 0.5 - b.z, dy = b.y - L[i + 1], d2 = Math.hypot(dx, dz);
      if (d2 < MINE.step && dy > -0.3 && dy < 0.45) { this.tell('mineBoom', 'A mine. From the Rust flats on, cave floors are mined: watch for a red blink and listen for the beep. Shoot a mine from a distance, or dig it out by hand without stepping on it', 9, '#ff9a7a'); this.detonate(L[i], L[i + 1], L[i + 2]); return; }
      near = Math.min(near, Math.hypot(d2, dy));
    }
    // писк: чем ближе, тем чаще
    if (near < MINE.beep) {
      this.tell('mine', 'A beep and a red blink on the floor: a mine. Do not step on it — shoot it from a distance, or dig it out by hand for its powder and primers', 8, '#ffd24a');
      if ((this.beepT -= dt) <= 0) { this.beepT = 0.18 + near * 0.22; this.sfx.mineBeep(near); }
    } else this.beepT = 0;
  }

  // Огонёк мины: короткая красная вспышка раз в пару секунд, видна только вблизи.
  drawMines(now) {
    const b = this.body, glow = this.glow;
    for (let i = 0, L = this.mines; i < L.length; i += 3) {
      const d = Math.hypot(L[i] + 0.5 - b.x, L[i + 1] - b.y, L[i + 2] + 0.5 - b.z);
      if (d > MINE.see || (now * 0.42 + L[i] * 0.37 + L[i + 2] * 0.61) % 1 > 0.07) continue;
      glow.put(Mobs.pose(L[i] + 0.5, L[i + 1] + 0.12, L[i + 2] + 0.5, 0, 1), 0, 0, 0, 0.05, 0.03, 0.05, 1, 0.15, 0.1, 1.6);
    }
  }

  // Облако дыма или газа с центром в (x, y, z).
  cloud(kind, x, y, z) {
    const c = CLOUD[kind];
    // лужа ложится на землю под местом, куда попал снаряд
    if (c.ground) y = this.world.raycast(x, y + 0.3, z, 0, -1, 0, 8, 'solid', _ray).hit ? y + 0.3 - _ray.t : y - 0.4;
    if (this.clouds.length >= 12) this.clouds.shift();
    this.clouds.push({ kind, x, y, z, r: c.r, life: c.life, age: 0, seed: Math.random() * 100 });
    _v.set(x, y, z);
    this.fx.burst(_v, c.color, 12, 4, 1.4);
    this.sfx.hiss(Math.hypot(x - this.body.x, z - this.body.z));
  }

  // Облака растут, висят и тают; пока голова в дыму — ничего не видно, пока в газе — уходит здоровье.
  cloudTick(dt) {
    const h = this.head, p = this.player, b = this.body;
    let smoke = 0, gas = 0, acid = 0;
    for (let i = this.clouds.length - 1; i >= 0; i--) {
      const c = this.clouds[i];
      c.age += dt;
      if (c.age >= c.life) { this.clouds.splice(i, 1); continue; }
      c.k = Math.min(1, c.age / 1.5) * Math.min(1, (c.life - c.age) / 3);       // 0..1: насколько облако сейчас велико
      // лужа кислоты достаёт того, кто в ней стоит; дым и газ — того, чья голова внутри облака
      if (c.kind === 'acid') { if (Math.hypot(b.x - c.x, b.z - c.z) < c.r * c.k && b.y - c.y > -1 && b.y - c.y < 0.9) acid = 1; continue; }
      const d = Math.hypot(h.x - c.x, (h.y - c.y) * 1.5, h.z - c.z), f = clamp((1 - d / (c.r * c.k + 0.01)) * 3, 0, 1);
      if (c.kind === 'smoke') smoke = Math.max(smoke, f); else gas = Math.max(gas, f);
    }
    this.acidK = acid;
    const acc = Math.min(1, dt * 5);
    this.smokeK += (smoke - this.smokeK) * acc;
    this.gasK += (gas - this.gasK) * acc;
    if (smoke > 0.3) this.abilHint('smoke');
    // газ и кислота жгут в envTick: от газа спасает фильтр
    if (gas > 0 && this.state === 'play') this.abilHint('gas');
    const v = Math.max(this.smokeK * 0.62, this.gasK * 0.32);
    this.veil.visible = v > 0.01;
    if (this.veil.visible) { this.veil.material.opacity = v; this.veil.material.color.set(this.gasK * 0.32 > this.smokeK * 0.62 ? CLOUD.gas.color : CLOUD.smoke.color).multiplyScalar(0.35 + this.sky.lum * 0.65); }
    // импульс: карта и машины молчат, пока не выйдет время
    if (this.empT > 0 && (this.empT -= dt) <= 0) { this.empT = 0; this.hud.msg('Systems are back online', '#9ff0c0', 3); }
  }

  // Клубы облаков.
  drawClouds(now) {
    const haze = this.haze, lum = 0.35 + this.sky.lum * 0.65;
    for (const c of this.clouds) {
      const col = CLOUD[c.kind].color, r = ((col >> 16) & 255) / 255, g = ((col >> 8) & 255) / 255, b = (col & 255) / 255, n = c.kind === 'smoke' ? 7 : 6;
      if (c.kind === 'acid') {
        // лужа: плоские пятна на земле
        for (let i = 0; i < 5; i++) {
          const a = c.seed + i * 1.9, rr = i ? c.r * 0.45 * c.k : 0, s = c.r * c.k * (i ? 0.9 : 1.5);
          haze.put(Mobs.pose(c.x + Math.cos(a) * rr, c.y + 0.03 + i * 0.012, c.z + Math.sin(a) * rr, a, 1), 0, 0, 0, s, 0.05, s, r, g, b, lum * (0.9 + 0.2 * Math.sin(now * 3 + i + c.seed)));
        }
        continue;
      }
      for (let i = 0; i < n; i++) {
        const a = c.seed + i * 2.4 + now * 0.07 * (i % 2 ? 1 : -1), rr = i ? c.r * 0.46 * c.k : 0, s = c.r * c.k * (i ? 0.72 + 0.2 * Math.sin(c.seed * 7 + i * 1.7) : 1.0);
        const e = Mobs.pose(c.x + Math.cos(a) * rr, c.y + c.r * c.k * (0.12 + 0.1 * Math.sin(now * 0.5 + i + c.seed)), c.z + Math.sin(a) * rr, a * 0.5, 1);
        haze.put(e, 0, 0, 0, s, s * 0.62, s, r, g, b, lum * (0.86 + 0.14 * Math.sin(i * 2.1 + c.seed)));
      }
    }
  }

  // Импульс: у игрока в радиусе гаснет карта, у завода — всё, что питается от котла.
  emp(m, a, dist) {
    const mb = m.body, r = a.r * m.scale;
    this.factory.jam(mb.x, mb.y, mb.z, r, a.time);
    this.sfx.zap(true);
    if (dist > r || this.dead) return;
    this.empT = Math.max(this.empT, a.time);
    this.sfx.emp();
    this.fx.flash(0x9fc8ff, 0.55);
    this.hooks.pulse('main', 1, 200); this.hooks.pulse('off', 1, 200);
    this.hud.msg(`EMP: the map and powered machines are down for ${a.time} s`, '#9fc8ff', 5);
    this.abilHint('emp');
  }

  // Колосс вызвал подмогу: машины пояса идут к игроку, тревога растёт.
  heavyCall(m, a) {
    if (this.duel()) return;      // при директоре подмогу не шлют
    const b = this.body, belt = this.gen.beltAt(m.body.x, m.body.z);
    const n = this.mobs.guard(b.x, b.y, b.z, belt, a.n, 30, 46);
    this.heat[belt] = Math.min(100, (this.heat[belt] || 0) + a.heat * this.quietK(belt));
    if (n) this.hud.msg(`${m.d.name} has called for backup: ${n} more machine${n > 1 ? 's are' : ' is'} coming`, '#ff8a7a', 5);
    this.sfx.mobAlert(0);
    this.abilHint('call');
  }

  patrolHint() { this.tell('patrol', 'A patrol. The machine with the antenna calls for backup a few seconds after they see you: take it down or shoot out its optics first — or stay out of sight', 9); }

  minerHint() { this.tell('miner', 'A mining rig fights back once you touch it, and wakes the machines around. Left alone, it never minds you; its hopper is full of ore', 8); }

  // Снять n с тревоги пояса; когда она сошла на нет — сказать об этом.
  cool(belt, n) {
    const v = this.heat[belt] || 0, was = alarmStep(v);
    if (!(v > 0)) return;
    this.heat[belt] = Math.max(0, v - n);
    if (was && !alarmStep(this.heat[belt]) && this.state === 'play' && belt === this.gen.beltAt(this.body.x, this.body.z)) this.hud.msg(`${BELTS[belt]}: the alarm has died down`, '#9ff0c0', 4);
  }

  // Тревога спадает сама; пока она высока, к игроку на поверхности приходят отряды.
  heatTick(dt) {
    const b = this.body, here = this.gen.beltAt(b.x, b.z);
    // пояс уже прислал тяжёлую машину и, пока она дерётся с игроком, успокаивается быстрее
    let near = 1;
    if (this.heat[here] > 0) for (const m of this.mobs.list) if (m.d.heavy && m.aggro && !m.dead && Math.hypot(m.body.x - b.x, m.body.z - b.z) < ALARM.nearR) { near = ALARM.near; break; }
    for (let i = 0; i < this.heat.length; i++) if (this.heat[i] > 0) this.cool(i, ALARM.fall * (1 + perk(this.player, 'calm')) * (i === here ? near : 1) * dt);
    const step = this.heatStep(here);
    if (step < ALARM.squadAt || this.dead || !this.mobs.enabled || this.state !== 'play') return;
    if ((this.squadT -= dt) > 0) return;
    // под землёй отряд игрока не находит; пока рядом директор, отрядов нет — он дерётся один
    if (this.under > 0.6 || this.duel()) { this.squadT = 5; return; }
    const n = this.mobs.guard(b.x, b.y, b.z, here, Math.max(1, ALARM.squad[step] - perk(this.player, 'thin')), 34, 50);       // отряд выходит издалека, а не из воздуха рядом
    this.squadT = n ? ALARM.squadEvery[step] * (1 + perk(this.player, 'shade')) : 5;
    if (n) { this.hud.msg(`A squad of ${n} is coming for you`, '#ff8a7a', 4); this.sfx.mobAlert(0); }
  }

  // ------------------------------------------------------------------ среда пояса: воздух, ржавчина, кислота

  // Картридж защиты вида kind (toxic — фильтр, rust — смазка) работает ещё dt секунд. Кончился — из сумки сам
  // встаёт следующий. false — защиты нет.
  useCart(kind, dt) {
    const p = this.player, c = p.carts, id = ENV[kind].item, it = ITEMS[id];
    if (!(c[kind] > 0)) {
      if (!p.count(id)) return false;
      p.remove(id, 1);
      c[kind] = it.time;
      if (kind === 'toxic') this.cartWarn = 0;
      if (kind === 'cold') this.coldWarn = 0;
      this.sfx.filter();
      const left = p.count(id), t = mmss(it.time);
      this.hud.msg(`${{ toxic: `A fresh air filter is in: ${t} of air`, rust: `Protective grease is on: ${t} without rust`, cold: `A fresh heat pack is lit: ${t} of warmth`, frost: `Winter grease is on: ${t} of guns that do not freeze` }[kind]}, ${left} more in the bag`, '#9ff0c0', 4);
    }
    c[kind] = Math.max(0, c[kind] - dt * p.worn('cart') / (1 + perk(p, 'filter')));      // «герметичная» броня бережёт фильтр и смазку
    // последний фильтр на исходе — сказать заранее
    if (kind === 'toxic' && c.toxic < 45 && !p.count(id) && this.cartWarn < 1) { this.cartWarn = 1; this.hud.msg('The last air filter is running out: under a minute of air left', '#ffb060', 5); this.sfx.mineBeep(0); }
    if (kind === 'cold' && c.cold < 45 && !p.count(id) && this.coldWarn < 1) { this.coldWarn = 1; this.hud.msg('The last heat pack is burning out: under a minute of warmth left', '#ffb060', 5); this.sfx.mineBeep(0); }
    return true;
  }

  // Что среда пояса делает с игроком каждый кадр.
  // Купола завода (список обновляется, когда завод меняется) и купол, под которым стоит точка (или null):
  // сфера ENV.dome.r метров вокруг машины, у грейда выше — шире.
  domeList() {
    const f = this.factory;
    if (this._dt !== f.topo) { this._dt = f.topo; this.domes = [...f.ents.values()].filter((e) => e.kind === 'dome'); }
    return this.domes;
  }
  domeAt(x, y, z) {
    for (const e of this.domeList()) {
      const r = ENV.dome.r * gstat(e) * mod(e, 'reach'), dx = e.x + 0.5 - x, dy = e.y + 0.5 - y, dz = e.z + 0.5 - z;
      if (dx * dx + dy * dy + dz * dz <= r * r) return e;
    }
    return null;
  }
  // Сферы трёх ближайших куполов; стенка чуть мерцает. Те же три отдаются миру — под линию границы на земле.
  drawDomes(now) {
    const list = this.domeList(), ms = this.domeMesh, h = this.top.on ? this.top : this.head;
    let n = 0;
    if (list.length && this.state !== 'loading') {
      const near = list.length <= ms.length ? list : [...list].sort((a, c) => (a.x - h.x) ** 2 + (a.z - h.z) ** 2 - (c.x - h.x) ** 2 - (c.z - h.z) ** 2);
      for (const e of near) {
        if (n >= ms.length) break;
        const r = ENV.dome.r * gstat(e) * mod(e, 'reach');
        if (Math.abs(e.x - h.x) > r + 90 || Math.abs(e.z - h.z) > r + 90) continue;
        const m = ms[n], q = _domes[n++];
        m.position.set(e.x + 0.5, e.y + 0.5, e.z + 0.5);
        m.scale.setScalar(r);
        m.visible = true;
        q[0] = e.x + 0.5; q[1] = e.y + 0.5; q[2] = e.z + 0.5; q[3] = r;
      }
      ms[0].material.uniforms.k.value = 1 + 0.12 * Math.sin(now * 1.7);
    }
    // линия границы на земле — в шейдере мира: тем же трём ближайшим
    _dlist.length = n;
    for (let i = 0; i < n; i++) _dlist[i] = _domes[i];
    this.world?.setDomes(list.length > 0, _dlist);
    for (; n < ms.length; n++) ms[n].visible = false;
  }

  envTick(dt) {
    const p = this.player, b = this.body, play = this.state === 'play';
    // под воздушным куполом среда пояса не действует: ни воздух, ни ржавчина, ни кислотная вода
    const dome = this.domeAt(b.x, b.y + 0.9, b.z);
    this.inDome = !!dome;
    this.domeHeal = dome ? mod(dome, 'heal') : 1;      // «целебный» купол: здоровье под ним восстанавливается вдвое быстрее
    this.domeK += ((dome ? 1 : 0) - this.domeK) * Math.min(1, dt * 2);
    const belt = this.gen.beltAt(b.x, b.z), toxic = !dome && ENV.toxic.belts.includes(belt), gas = this.gasK > 0.02 ? this.gasK : 0;
    this.rustK = 1; this.frostK = 1; this.frostDud = 1;
    if (!play) return;
    if (dome && ENV.toxic.belts.includes(belt)) this.tell('dome', 'Under the air dome: the air is clean here — no filter is spent, nothing rusts and the water does not burn. Step out of the bubble and the marshes are back', 7, '#8fe8ff');
    // воздух: в топях и в облаке газа дышат через фильтр; в газе он тратится быстрее
    if (toxic || gas > 0) {
      if (!this.useCart('toxic', dt * Math.max(toxic ? 1 : 0, gas * ENV.toxic.gas))) {
        p.hp -= ((toxic ? ENV.toxic.dps : 0) + gas * CLOUD.gas.dps) * (1 - perk(p, 'hazmat')) * dt;
        this.sinceHurt = 0;
        if ((this.gasT -= dt) <= 0) { this.gasT = 0.8; this.fx.flash(0x70d030, 0.3); this.sfx.cough(); this.hooks.pulse('main', 0.4, 60); }
        if (toxic) this.tell('nofilter', `No air filter: the air of the ${BELTS[belt]} takes ${ENV.toxic.dps} health a second. Get out — and come back with filters: they fit by themselves from the bag`, 8, '#ff8a7a');
        if (p.hp <= 0) { this.die(); return; }
      }
    }
    // ржавчина: без смазки всё, чем работают и что носят, изнашивается быстрее
    if (!dome && ENV.rust.belts.includes(belt) && !this.useCart('rust', dt)) {
      this.rustK = 1 + (ENV.rust.wear - 1) * (1 - perk(p, 'oiled'));
      this.tell('rust', `Everything rusts here: tools, guns and armor wear ${ENV.rust.wear} times faster. Protective grease stops it — lubricant and biomass at a workbench; it goes on by itself from the bag`, 8, '#ffb060');
    }
    // кислота: вода топей и лужи плевунов жгут и разъедают броню
    const wet = !dome && ENV.acid.belts.includes(belt) && this.world.getBlock(Math.floor(b.x), Math.floor(b.y + 0.2), Math.floor(b.z)) === B.WATER;
    if (wet || this.acidK > 0) {
      const A = wet ? ENV.acid : CLOUD.acid;
      p.hp -= A.dps * (1 - perk(p, 'hazmat')) * dt;
      const gone = perk(p, 'seams') > 0 ? '' : p.armorHit(A.wear * 2 * dt);      // armorHit снимает половину переданного с каждой вещи
      if (gone) { this.hud.msg(`${gone} is eaten through by acid — repair it at an anvil`, '#ff9a7a', 4); this.sfx.clink(); }
      this.sinceHurt = 0;
      if ((this.acidT -= dt) <= 0) { this.acidT = 0.7; this.fx.flash(0xb0d820, 0.28); this.sfx.hiss(0); this.hooks.pulse('main', 0.4, 50); }
      this.tell(wet ? 'acidwater' : 'acid', wet ? 'The water of the marshes is acid: it burns and eats armor while you stand in it. Go round, or bridge it with blocks' : 'An acid pool: it burns and eats your armor while you stand in it — step out', 7, '#d8f060');
      if (p.hp <= 0) { this.die(); return; }
    }
    // холод плато: без грелки здоровье уходит мимо брони; оружие без зимней смазки клинит и даёт осечки.
    // Под воздушным куполом тепло — он закрывает от среды любого пояса.
    if (ENV.cold.belts.includes(belt)) {
      if (dome) this.tell('domecold', 'Under the air dome it is warm: no heat pack is spent and guns do not freeze. Step out of the bubble and the cold is back', 7, '#8ff0c0');
      else {
        if (!this.useCart('cold', dt)) {
          p.hp -= ENV.cold.dps * (1 - perk(p, 'hazmat')) * dt;
          this.sinceHurt = 0;
          if ((this.coldT -= dt) <= 0) { this.coldT = 0.9; this.fx.flash(0xa8dcff, 0.3); this.sfx.shiver(); this.hooks.pulse('main', 0.3, 80); this.hooks.pulse('off', 0.3, 80); }
          this.tell('noheat', `No heat pack: the cold of the ${BELTS[belt]} takes ${ENV.cold.dps} health a second. Get out — and come back with heat packs: they light by themselves from the bag`, 8, '#ff8a7a');
          if (p.hp <= 0) { this.die(); return; }
        }
        if (!this.useCart('frost', dt)) {
          this.frostK = ENV.frost.jam; this.frostDud = ENV.frost.dud;
          this.tell('frost', `Guns freeze here: they jam ${ENV.frost.jam} times as often and misfire ${ENV.frost.dud} times as often. Winter grease stops it — lubricant and lithium salt of the plateau at a workbench; it goes on by itself from the bag`, 8, '#ffb060');
        }
      }
    }
  }

  // На входе в пояс — что в нём за среда и готов ли к ней игрок: хвост к сообщению о поясе.
  envNote(belt) {
    if (ENV.cold.belts.includes(belt)) {
      const p = this.player, n = p.count(ENV.cold.item) + (p.carts.cold > 0 ? 1 : 0);
      return n ? ` · bitter cold: ${n} heat pack${n > 1 ? 's' : ''}, ${mmss(ITEMS[ENV.cold.item].time)} each · guns freeze without winter grease`
        : (p.research.has('heat') ? ' · BITTER COLD AND NO HEAT PACK — turn back' : ' · BITTER COLD AND NO HEAT PACK — turn back: heat packs are on the RESEARCH tab now');
    }
    if (!ENV.toxic.belts.includes(belt)) return '';
    const p = this.player, n = p.count(ENV.toxic.item) + (p.carts.toxic > 0 ? 1 : 0);
    return n ? ` · toxic air: ${n} filter${n > 1 ? 's' : ''}, ${mmss(ITEMS[ENV.toxic.item].time)} each · water is acid` : (p.research.has('filter') ? ' · TOXIC AIR AND NO FILTER — turn back' : ' · TOXIC AIR AND NO FILTER — turn back: filters are on the RESEARCH tab now');
  }

  // Среда для табло: air — строка о фильтре (пусто, где воздух чист), bad — фильтра нет, rust — всё ржавеет.
  envLine(belt) {
    const c = this.player.carts, gas = this.gasK > 0.02, zone = ENV.toxic.belts.includes(belt), toxic = gas || (zone && !this.inDome);
    const czone = ENV.cold.belts.includes(belt), cold = czone && !this.inDome;
    // газ важнее холода: в облаке на плато табло показывает фильтр
    if (cold && !toxic) return { air: c.cold > 0 ? `HEAT ${mmss(c.cold)}` : 'NO HEAT', bad: !(c.cold > 0), rust: this.rustK > 1, frost: this.frostK > 1 };
    return { air: !toxic ? (zone ? 'DOME · CLEAN AIR' : czone ? 'DOME · WARM' : '') : c.toxic > 0 ? `FILTER ${mmss(c.toxic)}` : 'NO FILTER', bad: toxic && !(c.toxic > 0), rust: this.rustK > 1, frost: this.frostK > 1 };
  }

  // ------------------------------------------------------------------ гранаты

  // В шлеме гранату бросают рукой: зажал курок, размахнулся, отпустил — летит со скоростью руки. Просто нажал
  // и отпустил — летит недалеко туда, куда показывает рука.
  throwHand(it, main, dt) {
    const v = this.handV;
    if (v.ok && dt > 0) {
      // скорость руки, сглаженная за несколько кадров (в мире: тело игрока тоже движется)
      const k = Math.min(1, dt * 18);
      v.x += ((main.pos.x - v.px) / dt - v.x) * k; v.y += ((main.pos.y - v.py) / dt - v.y) * k; v.z += ((main.pos.z - v.pz) / dt - v.z) * k;
    } else { v.x = v.y = v.z = 0; }
    v.px = main.pos.x; v.py = main.pos.y; v.pz = main.pos.z; v.ok = true;
    if (main.use) { this.armed = true; return; }
    if (!this.armed) return;
    this.armed = false;
    if (this.throwCd > 0) return;
    const sp = Math.hypot(v.x, v.y, v.z);
    // слабый замах всё равно бросает не ближе, чем без замаха
    if (sp > 1.5) { const k = Math.max(8, Math.min(20, sp * 1.9)) / sp; this.toss(it, main.pos, v.x * k, v.y * k, v.z * k); }
    else this.toss(it, main.pos, main.dir.x * 9, main.dir.y * 9 + 2.5, main.dir.z * 9);
  }

  toss(it, pos, vx, vy, vz) {
    const p = this.player;
    if (!p.count(it.id)) return false;
    p.remove(it.id, 1);
    this.nades.push({ x: pos.x, y: pos.y, z: pos.z, vx, vy, vz, t: it.fuse, it });
    this.throwCd = 0.6;
    this.swing = 1;
    this.sfx.toss();
    this.hooks.pulse('main', 0.5, 40);
    p.changed = true;
    return true;
  }

  // Граната летит, отскакивает от стен и земли и взрывается по запалу — или сразу, попав в машину.
  nadeTick(dt) {
    const w = this.world;
    for (let i = this.nades.length - 1; i >= 0; i--) {
      const n = this.nades[i];
      n.t -= dt;
      n.vy -= 18 * dt;
      let sp = Math.hypot(n.vx, n.vy, n.vz), hitMob = false;
      if (sp > 0.05) {
        const len = sp * dt, dx = n.vx / sp, dy = n.vy / sp, dz = n.vz / sp;
        const wall = w.raycast(n.x, n.y, n.z, dx, dy, dz, len + 0.06, 'solid', _ray).hit;
        const mob = sp > 3 ? this.mobs.hitRay(n.x, n.y, n.z, dx, dy, dz, wall ? _ray.t : len) : null;
        if (mob) { n.x += dx * mob.t; n.y += dy * mob.t; n.z += dz * mob.t; hitMob = true; }
        else if (wall) {
          // отскок от грани: поперёк неё скорость меняет знак и гаснет, вдоль — трётся
          const t = Math.max(0, _ray.t - 0.06);
          n.x += dx * t; n.y += dy * t; n.z += dz * t;
          const dot = n.vx * _ray.nx + n.vy * _ray.ny + n.vz * _ray.nz;
          n.vx = (n.vx - 1.4 * dot * _ray.nx) * 0.6; n.vy = (n.vy - 1.4 * dot * _ray.ny) * 0.6; n.vz = (n.vz - 1.4 * dot * _ray.nz) * 0.6;
          if (sp > 2.5) this.sfx.clink();
          if (Math.hypot(n.vx, n.vy, n.vz) < 0.8) n.vx = n.vy = n.vz = 0;
        } else { n.x += n.vx * dt; n.y += n.vy * dt; n.z += n.vz * dt; }
      }
      if (n.t > 0 && !hitMob && w.getBlock(Math.floor(n.x), Math.floor(n.y), Math.floor(n.z)) !== UNLOADED) continue;
      this.nades.splice(i, 1);
      const it = n.it;
      this.explode(n.x, n.y + 0.1, n.z, { boom: it.boom, blast: it.blast, dmg: it.dmg, pen: it.pen, mobs: true, from: null });
      this.mobs.alert(n.x, n.y, n.z, 60);
      this.shotNoise(1.5);
    }
  }

  drawNades(now) {
    for (const n of this.nades) {
      const k = this.world.brightness(n.x, n.y, n.z, this.sky.lum), e = pose(n.x, n.y, n.z);
      this.lit.box(e, 0, 0, 0, 0.09, 0.11, 0.09, n.it.color, k);
      if (Math.sin(now * (n.t < 0.8 ? 40 : 14)) > 0) this.glow.put(e, 0, 0.08, 0, 0.04, 0.04, 0.04, 1, 0.2, 0.1, 1);
    }
  }

  // ------------------------------------------------------------------ турели

  // Турели бьют по машинам, которые видят: ближайшая в радиусе, по выстрелу раз в FCFG.turret.every. Патрон берётся
  // лучший из заряженных. Мирных добытчиков не трогают; сборщиков — бьют.
  turretTick(dt) {
    const f = this.factory, T = FCFG.turret, w = this.world;
    if (this._tt !== f.topo) { this._tt = f.topo; this.turrets = [...f.ents.values()].filter((e) => e.kind === 'turret'); }
    if (!this.turrets.length || !this.mobs.list.length || this.state === 'loading') return;
    for (const e of this.turrets) {
      const ox = e.x + 0.5, oy = e.y + 0.95, oz = e.z + 0.5;
      if (Math.abs(ox - this.body.x) > 80 || Math.abs(oz - this.body.z) > 80) continue;
      const reach = T.range * mod(e, 'reach') * (1 + perk(this.player, 'spotter'));
      let best = null, bd = reach * reach;
      for (const m of this.mobs.list) {
        if (m.dead || (m.d.passive && !m.angry)) continue;
        const mb = m.body, d = (mb.x - ox) ** 2 + (mb.y + mb.h * 0.5 - oy) ** 2 + (mb.z - oz) ** 2;
        if (d < bd && w.sees(ox, oy, oz, mb.x, mb.y + mb.h * 0.6, mb.z)) { bd = d; best = m; }
      }
      if (!best) continue;
      const mb = best.body, tx = mb.x - ox, ty = mb.y + mb.h * 0.55 - oy, tz = mb.z - oz, tl = Math.hypot(tx, ty, tz) || 1;
      // голова доворачивается к цели; стреляет, когда навелась
      const want = Math.atan2(-tx, -tz);
      let dy = want - (e.yaw || 0);
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      e.yaw = (e.yaw || 0) + Math.max(-dt * 5, Math.min(dt * 5, dy));
      if (Math.abs(dy) > 0.25 || e.t > 0 || f.jammed(e)) continue;
      const a = f.turretRound(e);
      if (!a) continue;
      const am = AMMO[a], s = T.spread * (1 - perk(this.player, 'zero'));
      let dx = tx / tl + (Math.random() * 2 - 1) * s, dyv = ty / tl + (Math.random() * 2 - 1) * s, dz = tz / tl + (Math.random() * 2 - 1) * s;
      const l = Math.hypot(dx, dyv, dz); dx /= l; dyv /= l; dz /= l;
      // пуля начинает путь за пределами собственного блока турели: он твёрдый и иначе остановил бы её сразу
      const s0 = Math.min(1.5, 0.52 / Math.max(Math.abs(dx), Math.abs(dz), 1e-3), dyv > 0.01 ? 0.08 / dyv : 9);
      const sx = ox + dx * s0, sy = oy + dyv * s0, sz = oz + dz * s0;
      let t = reach + 4;
      if (w.raycast(sx, sy, sz, dx, dyv, dz, t, 'solid', _ray).hit) t = _ray.t;
      const hit = this.mobs.hitRay(sx, sy, sz, dx, dyv, dz, t);
      if (hit) { t = hit.t; this.mobs.damage(hit.m, am.dmg * T.dmg * gstat(e) * mod(e, 'shot') * (1 + perk(this.player, 'crew')), dx, dz, 1.5, { pen: am.pen, weak: hit.weak, mod: hit.mod, fast: true }); }
      _v.set(ox - Math.sin(e.yaw) * 0.7, oy, oz - Math.cos(e.yaw) * 0.7);
      _v2.set(sx + dx * t, sy + dyv * t, sz + dz * t);
      this.fx.tracer(_v, _v2);
      e._kick = (this.ctlNow || 0) + 0.12;
      this.sfx.turret(Math.hypot(ox - this.body.x, oz - this.body.z));
    }
  }

  give(id, n) {
    this.player.add(id, n);
    this.hud.gain(id, n);
    this.sfx.pickup();
  }

  // Здоровье прибавилось (еда, свойства вещей): не выше предела.
  heal(n) {
    const p = this.player;
    if (this.state !== 'play' || !(n > 0)) return;
    p.hp = Math.min(p.maxHp(), p.hp + n);
  }

  // Ударная волна от игрока (свойство магазина): урон dmg всем машинам ближе r, мимо брони, с отбросом.
  shockWave(dmg, r) {
    const b = this.body;
    _v.set(b.x, b.y + 1, b.z);
    this.fx.burst(_v, 0x9fe8ff, 28, 9, 0.5);
    this.sfx.zap(true);
    this.hooks.pulse('main', 1, 80);
    for (const m of [...this.mobs.list]) {
      const q = m.body, d = Math.hypot(q.x - b.x, q.y - b.y, q.z - b.z);
      if (!m.dead && d < r) this.mobs.damage(m, dmg, q.x - b.x, q.z - b.z, 7, { pen: 99, fast: true });
    }
  }

  // Занято ли место телом игрока или врага: клетка (x, y, z) и ещё tall - 1 над ней.
  occupied(x, y, z, tall = 1) {
    const b = this.body;
    if (x + 1 > b.x - b.r && x < b.x + b.r && z + 1 > b.z - b.r && z < b.z + b.r && y + tall > b.y && y < b.y + b.h) return true;
    for (const m of this.mobs.list) {
      const q = m.body;
      if (x + 1 > q.x - q.r && x < q.x + q.r && z + 1 > q.z - q.r && z < q.z + q.r && y + tall > q.y && y < q.y + q.h) return true;
    }
    return false;
  }

  // Ставит блок предмета it к грани, на которую смотрит луч t. dir — куда смотрит тот, кто ставит: по нему
  // поворачиваются ступеньки (поднимаются от игрока) и дверь (поперёк взгляда).
  // inst — сама вещь, если ставят станок: его грейд остаётся за этим местом.
  // project — машина ставится не из сумки, а прямо из деталей (вкладка BUILD).
  place(it, t, dir = null, inst = null, project = false) {
    const sw = project ? this.swapTarget(t) : null;
    if (sw) return this.swap(sw, it.id);
    if (!t.hit || !(project ? this.canBuild(it.id) : this.player.count(it.id))) return false;
    const w = this.world;
    let x = t.x, y = t.y, z = t.z;
    const onto = !REPLACE(t.id);
    if (onto) { x += t.nx; y += t.ny; z += t.nz; }
    const cur = w.getBlock(x, y, z);
    if (!REPLACE(cur) || y < 1 || y > 126) return false;
    // у вышки с целой станцией не строят: к ней пристроили бы лестницу
    if (this.towerAt(x, z)) { if (this.denyT <= 0) { this.denyT = 0.8; this.sfx.deny(); this.hud.msg('Nothing can be built this close to a radio tower while its station works: climb it', '#ff9a7a', 4); } return false; }
    const face = project && this.buildDir >= 0 ? this.buildDir : dir ? dirOf(dir.x, dir.z) : 0;
    let id = it.place, tall = 1;
    if (it.orient === 'stairs' || it.orient === 'machine') id += face;      // машина выдаёт туда, куда смотрит тот, кто её ставит
    else if (it.orient === 'ladder') {
      // к стене, в которую ткнули; с пола — к той, что перед игроком, или к любой рядом
      const solid = (k) => SOLID[w.getBlock(x + DIRS[k][0], y, z + DIRS[k][1])] === 1;
      let d = onto && (t.nx || t.nz) ? dirOf(-t.nx, -t.nz) : solid(face) ? face : [0, 1, 2, 3].find(solid);
      if (d === undefined) d = face;
      id += d;
    } else if (it.orient === 'door') {
      if (y > 125 || !REPLACE(w.getBlock(x, y + 1, z))) return false;
      id = doorId(face < 2 ? 0 : 1, false, false);
      tall = 2;
    }
    const blk = BLOCKS[id];
    if (id === B.SAPLING) {
      const soil = w.getBlock(x, y - 1, z);
      if (soil !== B.DIRT && soil !== B.GRASS) { this.hud.msg('A sapling needs soil: plant it on dirt or grass', '#ffd24a', 2.5); return false; }
    }
    if (blk.solid) {
      if (this.occupied(x, y, z, tall)) return false;       // не в себя и не во врага
    } else if (!blk.hang && !SOLID[w.getBlock(x, y - 1, z)] && !SOLID[w.getBlock(x + 1, y, z)] && !SOLID[w.getBlock(x - 1, y, z)]
      && !SOLID[w.getBlock(x, y, z + 1)] && !SOLID[w.getBlock(x, y, z - 1)]) return false;      // факелу нужна опора
    w.setBlock(x, y, z, id);
    if (tall === 2) w.setBlock(x, y + 1, z, id + 1);
    if (project) this.player.known.add(it.id);       // построенное знакомо: по нему идут подсказки и книга рецептов
    if (project && it.kind === 'station') {
      // станок из деталей: грейд — тот, что остался от разобранного станка этого вида, иначе новый бросок
      for (const [i, n] of BUILD[it.id]) this.player.remove(i, n);
      const q = this.factory.takeSpare(it.id) || makeInst(0, it, rollGrade(0));
      this.stations.put(x, y, z, it.id, q);
      if (q.g) this.hud.msg(`${GRADES[q.g].name} ${it.name.toLowerCase()}`, GRADES[q.g].color, 2.5);
    } else if (it.kind === 'station') {
      // станок-предмет из старого сохранения (лежал в сундуке): ставится с пояса, как раньше
      const q = inst || this.player.gear.find((o) => o.id === it.id);
      this.stations.put(x, y, z, it.id, q);
      this.player.take(q);
    } else if (project && !it.machine) {
      // проект не машины и не станка (сундук, маяк): просто блок из деталей
      for (const [i, n] of BUILD[it.id]) this.player.remove(i, n);
      if (BLOCKS[id].chest) this.stations.chest(x, y, z, BLOCKS[id].sec, id === B.CHEST_STONE);
    } else if (project) {
      for (const [i, n] of BUILD[it.id]) this.player.remove(i, n);
      // грейд: тот, что остался от разобранной машины этого вида, иначе — новый бросок
      const q = it.inst ? this.factory.takeSpare(it.id) || makeInst(0, it, rollGrade(0)) : null;
      this.factory.add(it.machine, x, y, z, face, q);
      if (q?.g) this.hud.msg(`${GRADES[q.g].name} ${it.name.toLowerCase()}`, GRADES[q.g].color, 2.5);
      this.tell('machine', ctlHint(this.ctl?.vr), 7);
    } else if (it.kind === 'machine') {
      const q = it.inst ? inst || this.player.gear.find((o) => o.id === it.id) : null;
      this.factory.add(it.machine, x, y, z, face, q);
      if (q) this.player.take(q); else this.player.remove(it.id, 1);
      this.tell('machine', ctlHint(this.ctl?.vr), 7);
    } else this.player.remove(it.id, 1);
    if (id === B.BEACON) this.setBeacon(x, y, z);
    if (id === B.SAPLING) {
      this.saplings.set(`${x},${y},${z}`, TREE.grow[0] + Math.random() * (TREE.grow[1] - TREE.grow[0]));
      if ((w.getLight(x, y, z) >> 4) < TREE.sky) this.hud.msg('Planted, but a sapling grows only under the open sky', '#ffd24a', 4);
      else this.tell('sapling', `Planted: in ${Math.round(TREE.grow[0] / 60)}–${Math.round(TREE.grow[1] / 60)} minutes it grows into a tree, if nothing stands above it. Leaves drop new saplings now and then`, 7);
      this.save();
    }
    this.sfx.place();
    this.hooks.pulse('main', 0.3, 25);
    return true;
  }

  eat(id) {
    const p = this.player, it = ITEMS[id];
    if (!it?.heal || p.hp >= p.maxHp() || !p.count(id) || this.useCd > 0) return false;
    p.remove(id, 1);
    const heal = Math.round(it.heal * (1 + perk(p, 'feast')));
    p.hp = Math.min(p.maxHp(), p.hp + heal);
    this.useCd = 0.5;
    this.sfx.eat();
    this.hud.msg(`+${heal} health`, '#9ff0c0', 1.5);
    return true;
  }

  // Куда игрок возвращается после смерти: к включённому маяку, а без него — к месту высадки.
  home() { const k = this.beacon; return k ? [k.sx, k.sy, k.sz] : [this.spawn.x, this.spawn.y, this.spawn.z]; }

  // Включить маяк в клетке (x, y, z): запомнить свободное место рядом с ним — ближайшее к игроку.
  setBeacon(x, y, z) {
    const w = this.world, b = this.body, same = this.beacon && this.beacon.x === x && this.beacon.y === y && this.beacon.z === z;
    let best = null, bd = Infinity;
    for (const [dx, dz] of DIRS) {
      const cx = x + dx, cz = z + dz;
      if (!SOLID[w.getBlock(cx, y - 1, cz)] || SOLID[w.getBlock(cx, y, cz)] || SOLID[w.getBlock(cx, y + 1, cz)]) continue;
      const d = Math.hypot(cx + 0.5 - b.x, cz + 0.5 - b.z);
      if (d < bd) { bd = d; best = [cx + 0.5, y, cz + 0.5]; }
    }
    best ||= [b.x, b.y, b.z];
    this.beacon = { x, y, z, sx: best[0], sy: best[1], sz: best[2] };
    this.hud.msg(same ? 'This beacon is already on: you wake here after a death' : 'Beacon on: after a death you wake here, not at the landing', '#8fe8ff', 5);
    this.save();
  }

  // Станок — открыть меню рядом с ним; сундук — открыть его; ящик — забрать вещи.
  interact(t) {
    const info = BLOCKS[t.id];
    if (t.id === B.CACHE) return this.openCache(t);
    if (t.id === B.TERMINAL) return this.openTerminal(t);
    if (t.id === B.BEACON) { this.setBeacon(t.x, t.y, t.z); this.sfx.crate(); return; }
    if (t.id === B.CRATE) {
      const c = this.stations.remove(t.x, t.y, t.z);
      if (c) this.player.takeAll(c);
      this.world.setBlock(t.x, t.y, t.z, B.AIR);
      this.sfx.crate();
      this.hud.msg('Your things are back', '#ffe14d', 3);
      _v.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
      this.fx.burst(_v, 0xffd24a, 20, 4, 1);
      return true;
    }
    if (info?.station) {
      if (!this.ui.visible) this.toggleMenu();
      return true;
    }
    if (info?.machine) {
      // блок машины без записи о ней (сохранение мира и игры разошлись) — завести запись заново
      const e = this.factory.get(t.x, t.y, t.z) || this.factory.add(info.machine, t.x, t.y, t.z, info.mdir);
      if (e && !this.ui.visible) {
        this.scanNear();
        this.ui.open(this.near, null, e);
        this.hooks.menu(true);
        this.sfx.click();
      }
      return !!e;
    }
    if (info?.chest) {
      if (!this.ui.visible) {
        this.scanNear();
        this.ui.open(this.near, this.stations.chest(t.x, t.y, t.z, info.sec, info === BLOCKS[B.CHEST_STONE]));
        this.hooks.menu(true);
        this.sfx.creak();
      }
      return true;
    }
    if (info?.door) {
      // дверь открывается и закрывается целиком; закрыть её на стоящего в проёме нельзя
      const d = info.door, y = t.y - (d.top ? 1 : 0);
      if (d.open && this.occupied(t.x, y, t.z, 2)) { this.sfx.deny(); return true; }
      this.world.setBlock(t.x, y, t.z, doorId(d.ax, !d.open, false));
      this.world.setBlock(t.x, y + 1, t.z, doorId(d.ax, !d.open, true));
      this.sfx.creak();
      this.hooks.pulse('main', 0.3, 25);
      return true;
    }
    return false;
  }

  toggleMenu() {
    this.lay = null;
    if (this.ui.visible) {
      const chest = this.ui.chest || this.ui.machine;
      this.ui.close();
      this.hooks.menu(false);
      if (chest) this.save();       // переложенное в сундук или машину записывается сразу
      return;
    }
    // что бы ни сломалось при открытии, меню должно встать перед игроком, а ошибка — быть видна: иначе игра
    // считает меню открытым, а на экране его нет
    try { this.scanNear(); this.ui.open(this.near); } catch (e) {
      this.ui.group.visible = true;
      globalThis.frontierError?.(e, 'menu');
      this.hud.msg(`Menu error: ${String(e?.message || e).slice(0, 90)}`, '#ff9a7a', 12);
    }
    this.hooks.menu(true);
  }

  // Станки в нескольких шагах от игрока: вид → состояние ближайшего. Заодно забирает из них готовое.
  // Справочник: игрок дошёл до новой страницы — сказать об этом и пометить вкладку.
  guideCheck() {
    const p = this.player;
    let last = null;
    const first = p.guide.size === 0;
    for (const g of guidePages(p.known)) if (!p.guide.has(g.id)) { p.guide.add(g.id); last = g; }
    if (!last) return;
    // в самом начале (и в мире, сохранённом до появления справочника) — только точка на вкладке, без слов
    this.ui.fresh = first && p.guide.size <= 2 ? 'start' : last.id;
    if (this.ui.visible) this.ui.draw();
    if (first) return;
    this.hud.msg(`New in the guide: ${last.title} — open the menu`, '#9fd8ff', 5);
    this.sfx.craft();
  }

  // ---------------------------------------------------------------- начальные задания (quests.js)

  // Закрыть выполненные задания, сказать о следующем, обновить плашку. Зовётся дважды в секунду.
  questCheck() {
    const p = this.player, f = questFacts(this), silent = p.questSilent;
    const was = this.quest, got = questStep(p.quests, f), q = this.quest = questNow(p.quests);
    p.questSilent = false;
    this.questAge += 0.5; this.questNag += 0.5;
    if (q !== was) { this.questAge = 0; this.questNag = 0; }
    if (got.length && !silent) {
      this.gainXp(XP.task * got.length);
      this.sfx.crate();
      const last = got[got.length - 1];
      if (q) this.hud.msg(`Task done: ${last.title}. Next: ${q.title}`, '#7dffb0', 7);
      else this.card({ kicker: 'TRAINING COMPLETE', title: 'The belt is yours', color: '#7dffb0', time: 9,
        text: `Every task is done: you know how to research, build, mine, fight, climb and run a factory. Further belts have the same things — relays, bunkers, radio towers, machine works and a Director each — only harder. From here you choose the way yourself` },
        'Training complete: every task is done', '#7dffb0');
    }
    if (got.length) this.save();
    // в шлеме задание видно только на запястье: о нём говорится словами перед глазами — в начале и изредка потом
    if (got.length && !silent && q) this.questSaid = q.id;      // о нём только что сказано: «Next: …»
    if (q && this.ctl?.vr && this.state === 'play' && this.questNag >= (this.questSaid === q.id ? 150 : 4) && !this.mobs.list.some((m) => m.aggro)) {
      this.questNag = 0; this.questSaid = q.id;
      this.hud.msg(`Task: ${q.title} — raise your off hand and look at the map for the details`, '#7dffb0', 6);
    }
    this.questInfo = q ? { n: QUESTS.indexOf(q) + 1, of: QUESTS.length, title: q.title, text: q.text(f), prog: q.prog ? q.prog(f) : null } : null;
    // на экране текст задания виден первые 45 секунд и пока игрок стоит в меню справочника; потом — только заголовок
    this.hud.task(this.ui.visible || this.top.on ? null : this.questInfo, this.questAge < 45);
  }

  // На что показывает карта для текущего задания: { x, z } или null.
  questTarget() {
    const q = this.quest, b = this.body;
    if (!q || !q.mark) return null;
    let best = null, bd = Infinity;
    const take = (x, z) => { const d = Math.hypot(x - b.x, z - b.z); if (d < bd) { bd = d; best = { x, z }; } };
    if (q.mark === 'tower') { const r = this.nearTower(b.x, b.z, 1); if (r) take(r.s.x + 0.5, r.s.z + 0.5); }
    else if (q.mark === 'bunker') { for (const s of this.gen.bunkers()) if (s.belt <= 1 && !this.bunkers.has(`${s.belt}:${s.i}`)) take(s.x + 0.5, s.z + 0.5); }
    else if (q.mark === 'works') { for (const s of this.gen.works()) if (s.belt <= 1 && !this.works.stopped.has(s.key)) take(s.x0 + s.w / 2, s.z0 + s.d / 2); }
    else if (q.mark === 'boss') { for (const s of this.gen.bosses()) if (s.belt === 1 && !this.bosses.has(1)) take(s.x + 0.5, s.z + 0.5); }
    return best;
  }

  // Страница заданий для справочника: текущее, что уже сделано и сколько осталось.
  questPage() {
    const p = this.player, q = questNow(p.quests), f = questFacts(this), lines = [];
    const done = QUESTS.filter((t) => p.quests.has(t.id));
    if (q) {
      const pr = q.prog ? q.prog(f) : null;
      lines.push({ task: `${QUESTS.indexOf(q) + 1} / ${QUESTS.length} · ${q.title}${pr ? ` (${Math.min(pr[0], pr[1])} of ${pr[1]})` : ''}` });
      lines.push({ text: q.text(f) });
      const left = QUESTS.length - done.length - 1;
      lines.push({ note: left > 0 ? `${left} more ${left === 1 ? 'task follows' : 'tasks follow'}: the chain ends with the Director of the ${BELTS[1]}. The task is also shown ${this.ctl?.vr ? 'above the map on your off hand' : 'in the corner of the screen'}, and the map points at its place when it has one.` : 'This is the last task.' });
    } else lines.push({ task: 'Training complete' }, { text: 'Every task is done. Further belts have the same things — relays, bunkers, radio towers, machine works and a Director each — only harder.' });
    if (done.length) lines.push({ note: `Done: ${done.map((t) => t.title).join(' · ')}` });
    return { id: 'tasks', title: 'Tasks', lines };
  }

  scanNear() {
    const w = this.world, b = this.body, near = new Map(), best = new Map(), all = new Map();
    const x0 = Math.floor(b.x), y0 = Math.floor(b.y), z0 = Math.floor(b.z);
    for (let dy = -3; dy <= 4; dy++) {
      for (let dz = -5; dz <= 5; dz++) {
        for (let dx = -5; dx <= 5; dx++) {
          const id = w.getBlock(x0 + dx, y0 + dy, z0 + dz);
          if (id === UNLOADED || id < B.WORKBENCH) continue;
          const kind = BLOCKS[id]?.station;
          if (!kind) continue;
          const d = dx * dx + dy * dy + dz * dz, st = this.stations.get(x0 + dx, y0 + dy, z0 + dz, kind);
          (all.get(kind) || all.set(kind, []).get(kind)).push([d, st]);
          if (d >= (best.get(kind) ?? Infinity)) continue;
          best.set(kind, d);
          near.set(kind, st);
        }
      }
    }
    // все станки в досягаемости, от ближнего: плавку делят между собой все печи рядом, и готовое забирается из всех
    for (const [kind, list] of all) all.set(kind, list.sort((a, b) => a[0] - b[0]).map((q) => q[1]));
    near.all = all;
    for (const list of all.values()) for (const s of list) {
      if (!s.out.length) continue;
      for (const [id, n] of this.stations.collect(s, this.player)) this.hud.gain(id, n);
      this.sfx.pickup();
    }
    this.near = near;
    if (this.ui.visible) { this.ui.setNear(near); if (this.player.changed) this.ui.draw(); }
  }

  // ------------------------------------------------------------------ урон и смерть

  // Урон игроку из точки (sx, sy, sz). Броня снимает свою долю, пока её пластины целы, и изнашивается.
  hurt(dmg, sx, sy, sz, o = {}) {
    const p = this.player;
    if (this.state !== 'play' || this.hurtCd > 0) return;
    this.top.leave('You are hit — back on the ground');
    if (!o.fall) {
      // свойства брони: «отражающая» иногда гасит удар целиком, «реактивная» бьёт в ответ того, кто ударил вплотную
      if (Math.random() < p.worn('dodge') + perk(p, 'reflex')) { this.hurtCd = 0.3; this.sfx.clink(); this.hud.msg('Deflected', '#9fd8ff', 1.2); this.hooks.pulse('main', 0.4, 40); return; }
      const thorns = p.worn('thorns');
      if (thorns > 0 && o.mob && !o.shot && !o.mob.dead) this.mobs.damage(o.mob, thorns, o.mob.body.x - this.body.x, o.mob.body.z - this.body.z, 3, { pen: 99, fast: true });
      const raw = dmg;
      dmg *= p.damageMul();
      const gone = p.armorHit((raw - dmg) * this.rustK * (1 - perk(p, 'fit')));
      dmg *= 1 - perk(p, 'plate');
      if (gone) { this.hud.msg(`${gone} is shot through — repair it at an anvil`, '#ff9a7a', 4); this.sfx.clink(); }
    } else dmg *= p.worn('fall') * (1 - perk(p, 'roll'));
    // «последний рубеж»: раз в пять минут смертельный удар оставляет одно здоровье
    if (dmg >= p.hp && (p.worn('stand') > 0 || perk(p, 'stand') > 0) && !(this.standT > 0)) {
      dmg = p.hp - 1; this.standT = 300;
      this.hud.msg(p.worn('stand') > 0 ? 'Last stand: your armor took the killing blow' : 'Second chance: the killing blow left you standing', '#ffd24a', 4);
    }
    p.hp -= dmg;
    this.hurtCd = 0.3;
    this.sinceHurt = 0;
    this.fx.flash(0xff1a1a, clamp(0.25 + dmg / 40, 0.3, 0.75));
    this.sfx.hurt();
    this.hooks.pulse('main', 0.9, 90);
    this.hooks.pulse('off', 0.9, 90);
    if (p.hp <= 0) this.die();
  }

  // Броня машины удержала удар: один раз на каждый класс брони сказать, что с этим делать.
  armorHint(m) {
    if (m.armor <= this.armorTold) return;
    this.armorTold = m.armor;
    this.hud.msg(`Armor class ${m.armor}: it needs rounds that pierce it — or aim for the optics and the glowing power cell`, '#ffd24a', 5);
  }

  // Подсказка, которую говорят один раз за заход.
  tell(id, text, sec = 5, color = '#9fd8ff') {
    if (this.told.has(id)) return;
    this.told.add(id);
    this.sayHold = performance.now() + sec * 1000;
    this.hud.msg(text, color, sec);
  }

  // ------------------------------------------------------------------ директор пояса, взрывы, трофеи

  // Саженцы растут по часам игры (и пока игрок далеко — тоже), а деревом становятся, когда их место подгружено.
  // Расти некуда (что-то стоит над саженцем, нет неба, под ним уже не земля) — пробует снова через TREE.retry.
  treeTick(dt) {
    if ((this.treeT -= dt) > 0) return;
    this.treeT = 1;
    const w = this.world;
    for (const [key, t] of this.saplings) {
      if (t > 1) { this.saplings.set(key, t - 1); continue; }
      const [x, y, z] = key.split(',').map(Number), id = w.getBlock(x, y, z);
      if (id === UNLOADED) { this.saplings.set(key, 0); continue; }
      if (id !== B.SAPLING) { this.saplings.delete(key); continue; }       // выкопали или заменили
      if (this.growTree(x, y, z)) { this.saplings.delete(key); this.save(); } else this.saplings.set(key, TREE.retry);
    }
  }

  // Дерево на месте саженца: ствол в 4–6 брёвен и крона, как у дуба из мира. Листва встаёт только в пустые
  // клетки и не в игрока. Возвращает false, если вырасти нельзя.
  growTree(x, y, z) {
    const w = this.world, soil = w.getBlock(x, y - 1, z), hgt = 4 + Math.floor(Math.random() * 3);
    const empty = (id) => id === B.AIR || id === B.TALLGRASS || id === B.FLOWER;
    if ((soil !== B.DIRT && soil !== B.GRASS) || (w.getLight(x, y, z) >> 4) < TREE.sky || this.occupied(x, y, z, hgt + 1)) return false;
    for (let i = 1; i <= hgt; i++) { const id = w.getBlock(x, y + i, z); if (!empty(id) && id !== B.LEAVES && id !== B.NEEDLES) return false; }
    const list = [];
    for (let i = 0; i < hgt; i++) list.push(x, y + i, z, B.LOG);
    const leaf = (lx, ly, lz) => { if (empty(w.getBlock(lx, ly, lz)) && !this.occupied(lx, ly, lz, 1)) list.push(lx, ly, lz, B.LEAVES); };
    for (let dy = 0; dy < 3; dy++) {
      const r = dy === 2 ? 1 : 2, ly = y + hgt - 2 + dy;
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if ((!dx && !dz && ly < y + hgt) || (Math.abs(dx) === r && Math.abs(dz) === r && Math.random() < 0.7)) continue;
        leaf(x + dx, ly, z + dz);
      }
    }
    leaf(x, y + hgt + 1, z);
    w.setBlocks(list);
    if (Math.hypot(x + 0.5 - this.body.x, z + 0.5 - this.body.z) < 24) { this.hud.msg('A sapling has grown into a tree', '#9ff0c0', 3); this.sfx.place(); }
    return true;
  }

  // Охрана бункера: пока игрок ближе BUNKER.wake по земле, на каждом посту, чей охранник не убит, стоит андроид.
  // Ушедшие вместе с миром (игрок далеко) встают снова, убитые — нет.
  bunkerTick(dt) {
    if ((this.guardT -= dt) > 0 || this.dead || !this.mobs.enabled) return;
    this.guardT = 1;
    const b = this.body, w = this.world, d = MOBS.android;
    for (const s of this.gen.bunkers()) {
      const far = Math.hypot(s.x + 0.5 - b.x, s.z + 3.5 - b.z);
      if (far > BUNKER.wake) continue;
      let alive = 0;
      BUNKER.guards.forEach(([dx, lvl, dz, yaw], i) => {
        const key = `${s.belt}:${s.i}:${i}`;
        if (this.guardsDown.has(key)) return;
        if (this.mobs.list.some((m) => m.post === key)) { alive++; return; }
        const x = s.x + dx, y = s.y - BUNKER.depth[lvl], z = s.z + dz;
        // пост ещё не подгружен, занят или уже не под крышей (бункер разобрали) — не ставим
        if (w.getBlock(x, y - 1, z) === UNLOADED || !SOLID[w.getBlock(x, y - 1, z)] || hits(w, x + 0.5, y, z + 0.5, d.r, d.h) || (w.getLight(x, y, z) >> 4) > 0) return;
        const m = this.mobs.spawn('android', x + 0.5, y, z + 0.5, s.level, armorIn(d, s.belt));
        m.post = key; m.hy = y; m.pyaw = m.yaw = yaw;
        alive++;
      });
      if (alive && far < 12) this.tell('guards' + s.belt, s.level ? 'This bunker is guarded by heavy androids: no armor, but they take a lot and hit hard. Shoot the head or the pack on the back' : 'This bunker is guarded: androids with rifles stand below. Shoot the head or the pack on the back', 7);
    }
  }

  // Директор просыпается на своём дворе, когда игрок подходит; ушёл далеко — засыпает (mobs.js) и чинится.
  bossTick(dt) {
    if ((this.bossT -= dt) > 0 || this.dead || !this.mobs.enabled) return;
    this.bossT = 1;
    const b = this.body;
    for (const s of this.gen.bosses()) {
      if (this.bosses.has(s.belt) || Math.hypot(s.x + 0.5 - b.x, s.z + 0.5 - b.z) > BOSS.wake) continue;
      if (this.mobs.list.some((m) => m.d.boss && m.bossBelt === s.belt) || this.world.getBlock(s.x, s.y - 1, s.z) === UNLOADED) continue;
      const d = MOBS.director, m = this.mobs.spawn('director', s.x + 0.5, s.y, s.z + 0.5, BOSS.level[s.belt] ?? levelIn(s.belt), BOSS.hull[s.belt] ?? armorIn(d, s.belt));
      m.bossBelt = s.belt;
      m.yaw = Math.atan2(-(b.x - m.body.x), -(b.z - m.body.z));
      this.hud.msg(`The Director of the ${BELTS[s.belt]} wakes. It fights alone: no new machines come. Its hull holds — shoot off the plates and guns`, '#c77dff', 9);
      this.sfx.dusk();
    }
  }

  bossDown(m) {
    this.bosses.add(m.bossBelt);
    this.gainXp(XP.director);
    this.heat[m.bossBelt] = 0;
    const freed = ORES.filter((o) => o.boss === m.bossBelt).map((o) => (o.label || `${o.name} ore`).toLowerCase());
    this.hud.msg(`The Director of the ${BELTS[m.bossBelt]} is down: this belt will never raise such an alarm again${freed.length ? ` — and its ${freed.join(', ')} can be mined now` : ''}`, '#9ff0c0', 9);
    this.sfx.crate();
    this.fx.flash(0xffffff, 0.5);
    this.save();
  }

  // Трофей с выбитого модуля: то, чего на заводе не сделать. С директора — всегда, с остальных — как повезёт.
  trophy(m, mod) {
    const t = TROPHY[mod.def.kind];
    if (t && (m.d.boss || Math.random() < t[2] * (1 + perk(this.player, 'trophy')))) this.give(t[0], t[1]);
  }

  // Можно ли взрывом или тушей директора снести этот блок: всё, кроме машин, станков, сундуков, дверей, руды
  // и того, что не берёт кирка.
  blastable(id) {
    const info = BLOCKS[id];
    return !!info && id !== B.AIR && id !== B.WATER && id !== UNLOADED && Number.isFinite(info.hard) && !info.proof && !info.machine && !info.station && !info.chest && !info.door && info.ore < 0 && id !== B.RELAY_CORE && id !== B.RADIO_CORE;
  }

  // Рёбра кубов: 0 — нет, 1 — скос и тень внутренних углов, 2 — ещё и мягкий стык пород (чего нет в уровне, то
  // не стоит ничего — шейдеры собираются без этого).
  setEdges(level, keep = true) {
    this.edges = Math.max(0, Math.min(2, +level || 0));
    this.world?.setEdges(this.edges);
    if (keep) { try { localStorage.setItem('frontier:edges', String(this.edges)); } catch { /* не сохранится — не беда */ } }
  }

  // Фото-материалы: включить или выключить (выключенные не стоят ничего — шейдеры собираются без выборки).
  setTextures(on, keep = true) {
    this.textures = !!on;
    if (on) this.tex.load();
    this.world?.setTextures(on);
    this.texLit(on);
    if (keep) { try { localStorage.setItem('frontier:textures', on ? '1' : '0'); } catch { /* не сохранится — не беда */ } }
  }

  // Взрыв в точке: o.boom — радиус, в котором выносит блоки, o.blast — радиус урона, o.dmg — урон в середине.
  explode(x, y, z, o) {
    const w = this.world, r = o.boom, list = [];
    for (let by = Math.floor(y - r); by <= Math.floor(y + r); by++) {
      for (let bz = Math.floor(z - r); bz <= Math.floor(z + r); bz++) {
        for (let bx = Math.floor(x - r); bx <= Math.floor(x + r); bx++) {
          if ((bx + 0.5 - x) ** 2 + (by + 0.5 - y) ** 2 + (bz + 0.5 - z) ** 2 > r * r) continue;
          const id = w.getBlock(bx, by, bz);
          if (!this.blastable(id)) continue;
          if (id === B.MINE) { this.boomQ.push({ x: bx, y: by, z: bz, t: 0.18 }); continue; }      // мина в радиусе взрыва рванёт следом
          list.push(bx, by, bz, B.AIR);
          // то, что на нём росло или стояло, пропадает вместе с ним
          const up = w.getBlock(bx, by + 1, bz), ui = BLOCKS[up];
          if (up === B.MINE) this.boomQ.push({ x: bx, y: by + 1, z: bz, t: 0.18 });
          else if (ui && !ui.solid && up !== B.AIR && up !== B.WATER && up !== UNLOADED && this.blastable(up)) list.push(bx, by + 1, bz, B.AIR);
        }
      }
    }
    if (list.length) w.setBlocks(list);
    _v.set(x, y, z);
    this.fx.burst(_v, 0xffb040, 22, 8, 1.6);
    this.fx.burst(_v, 0x4a4038, 18, 5, 1.8);
    // граната игрока бьёт и по машинам: в середине — полный урон, к краю слабее
    // перки сапёра: по машинам сильнее и дальше, мастерство — мимо любой брони; свой взрыв самому слабее
    const pl = this.player;
    if (o.mobs) {
      const reach = o.blast * (1 + perk(pl, 'wide')), dmg = o.dmg * (1 + perk(pl, 'blast')), pen = perk(pl, 'shaped') > 0 ? 99 : o.pen || 0;
      for (const m of [...this.mobs.list]) {
        const mb = m.body, d = Math.max(0, Math.hypot(mb.x - x, mb.y + mb.h * 0.5 - y, mb.z - z) - mb.r);
        if (d < reach && !m.dead) this.mobs.damage(m, dmg * Math.max(0.25, 1 - d / reach), mb.x - x, mb.z - z, 6, { pen });
      }
    }
    const b = this.body, dist = Math.hypot(b.x - x, b.y + 0.9 - y, b.z - z);
    this.sfx.boom(dist);
    if (dist < o.blast) this.hurt(o.dmg * Math.max(0.25, 1 - dist / o.blast) * (o.mobs ? 1 - perk(pl, 'shell') : 1), x, y, z, { shot: true, mob: o.from });
    else if (dist < o.blast * 3) { this.hooks.pulse('main', 0.5, 60); this.hooks.pulse('off', 0.5, 60); }
  }

  // Директор упёрся: сносит всё, что мешает его туше, — от колена и выше (на блок под ногами он шагнёт сам).
  crush(x, y, z, r, h) {
    const w = this.world, list = [];
    for (let by = Math.floor(y + 0.05) + 1; by <= Math.floor(y + h); by++) {
      for (let bz = Math.floor(z - r); bz <= Math.floor(z + r); bz++) {
        for (let bx = Math.floor(x - r); bx <= Math.floor(x + r); bx++) if (this.blastable(w.getBlock(bx, by, bz))) list.push(bx, by, bz, B.AIR);
      }
    }
    if (!list.length) return;
    w.setBlocks(list);
    _v.set(x, y + 1.5, z);
    this.fx.burst(_v, 0x6a5a48, 14, 4, 1.4);
    this.sfx.thud();
  }

  // Сборщик стащил что-то с ленты.
  stolen(m, it) {
    _v.set(m.body.x, m.body.y + 0.5, m.body.z);
    this.fx.burst(_v, ITEMS[it.id].color, 4, 2, 0.4);
    this.tell('thief', 'A Picker is stealing from your conveyor — kill it to get the goods back, or wall the line in', 7, '#ffd24a');
  }

  // Выбит модуль: первый раз про каждый вид — что это дало.
  modHint(m, mod) {
    const kind = mod.def.kind;
    if (this.modTold.has(kind)) return;
    this.modTold.add(kind);
    const text = { gun: 'Gun shot off — that barrel will not fire again', optics: 'Optics out — it sees only up close and shoots wide',
      cell: 'Power cell blown — the machine is shorted out: finish it', servo: 'Leg drive wrecked — it can barely walk',
      plate: 'Armor plate off — the hull behind it is open: shoot there' }[kind];
    if (text) this.hud.msg(text, '#7fe6ff', 4.5);
  }

  die() {
    const p = this.player, b = this.body, w = this.world;
    if (this.state !== 'play') return;
    p.hp = 0;
    this.state = 'dead';
    this.dead = true;
    this.deadT = 2.6;
    this.top.leave();
    this.guns.hold(null);
    p.stats.deaths++;
    this.sfx.dead();
    this.fx.flash(0x8a0000, 0.85);
    if (this.ui.visible) { this.ui.close(); this.hooks.menu(false); }
    this.frame.visible = this.crack.visible = false;
    this.hud.dig(0);
    if (p.inv.size || p.gear.length) {
      // ящик — в ближайшей свободной клетке у места гибели
      const x = Math.floor(b.x), z = Math.floor(b.z);
      let y = Math.max(1, Math.floor(b.y + 0.2));
      for (let i = 0; i < 8 && !REPLACE(w.getBlock(x, y, z)); i++) y++;
      w.setBlock(x, y, z, B.CRATE);
      this.stations.addCrate(x, y, z, p.dropAll());
      this.crateAt = { x, y, z };
    }
    this.save();
  }

  respawn() {
    const p = this.player;
    p.hp = p.maxHp();
    this.build = null;
    this.mobs.clear();
    const h = this.home(), bk = !!this.beacon;
    this.at = [h[0], bk ? h[1] : null, h[2]];
    this.world.setCenter(h[0], h[2]);
    this.state = 'loading';
    this.beltNow = -1;
    this.sinceHurt = 99;
    this.wx = this.wz = 0;
    this.hooks.teleport(h[0], h[1], h[2]);
    const c = this.crateAt, where = bk ? 'You wake at your beacon' : 'You died';
    this.hud.msg(c ? `${where}. Your things wait in a crate ${Math.round(Math.hypot(c.x - h[0], c.z - h[2]))} m away` : where, '#ff9a7a', 7);
    this.crateAt = null;
  }

  killed(m) {
    const p = this.player;
    p.stats.kills++;
    if (m.d.boss) this.bossDown(m);
    if (m.rogue) this.events.down(m);
    else if (m.works) this.works.down(m);
    else if (m.post) { this.guardsDown.add(m.post); this.save(); }
    if (m.d.heavy) { this.gainXp(XP.heavy[m.d.heavy]); this.hud.msg(`${m.d.name} destroyed`, '#9ff0c0', 4); }
    for (const [drop, n, chance] of m.d.drops) {
      if (Math.random() >= chance * (1 + perk(p, 'loot'))) continue;
      // узел оружия дальнего пояса ближе своего пояса не достаётся: машина оставляет узел того пояса, где уничтожена
      const far = ITEMS[drop].kit ? KIT_BELT.indexOf(drop) : -1, here = far >= 0 ? Math.max(0, this.gen.beltAt(m.body.x, m.body.z)) : 0;
      const id = far > here ? KIT_BELT[here] : drop;
      this.give(id, n);
      // узел оружия — редкая находка: в первый раз сказать, зачем он
      if (ITEMS[id].kit) { this.hud.msg(`${ITEMS[id].name} — a gun piece no bench can make`, '#ffd24a', 4); this.tell('kit', `${ITEMS[id].name}: the frame and the slide of a gun each need a piece like this, and only destroyed machines leave them — rarely. Better guns need pieces of machines that live further out`, 9, '#ffd24a'); }
    }
    // обвес оружия: очень редкая находка с тяжёлой машины; директор оставляет его всегда (quality.js, ATT_DROP)
    const attP = m.d.boss ? ATT_DROP.boss : m.d.heavy ? ATT_DROP.heavy[m.d.heavy] * (1 + perk(p, 'loot')) : 0;
    if (attP > 0 && Math.random() < attP) {
      const id = rollAttach();
      this.give(id, 1);
      this.hud.msg(`${ITEMS[id].name} — a gun add-on, a rare find`, '#ffd24a', 5);
      this.tell('att', `${ITEMS[id].name}: an add-on for a gun. A gun takes one — put it on in the menu: BENCH tab, pick the gun, the Add-on row. No bench makes them: only heavy machines leave one, and very rarely`, 10, '#ffd24a');
    }
    if (perk(p, 'strip') > 0 && !m.d.swarm) this.give('scrap', 1);
    // сборщик отдаёт всё, что успел стащить
    for (const it of m.bag || []) { if (it.q) p.give(it.q); else this.give(it.id, 1); }
    // уничтоженная машина, которая охотилась на игрока, снимает часть тревоги пояса; мирный добытчик и сборщик — нет
    // за тяжёлую — больше: на неё и выстрелов уходит во много раз больше
    // за мошку роя — меньше: их много, и каждая падает с одного выстрела
    if (!m.d.passive && !m.d.thief && !m.d.boss) this.cool(this.gen.beltAt(m.body.x, m.body.z), ALARM.kill * (1 + perk(p, 'bounty')) * (m.d.heavy ? ALARM.heavy[m.d.heavy] : m.d.swarm ? ALARM.swarm : 1));
  }

  // ------------------------------------------------------------------ отрисовка подвижного

  draw(now, ctl) {
    const lit = this.lit, glow = this.glow, p = this.player, w = this.world;
    this.ctl = ctl;
    lit.begin(); glow.begin(); this.haze.begin(); this.icons.begin();
    this.mobs.draw(now);
    this.drawClouds(now);
    this.drawMines(now);
    this.drawNades(now);
    this.events.draw(lit, glow, now);
    this.pins.draw(now);
    this.bow.drawArrows(lit, (x, y, z) => w.brightness(x, y, z, this.sky.lum));
    this.guns.drawFlying(lit, (x, y, z) => w.brightness(x, y, z, this.sky.lum));
    const k = w.brightness(this.head.x, this.head.y - 0.3, this.head.z, this.sky.lum);
    if (this.state === 'play' && this.top.away) {
      // вид сверху: вещь осталась у тела; в шлеме видны пустые кисти — ими показывают
      if (ctl.vr) for (const hand of [ctl.main, ctl.off]) if (hand.on) this.fist(hand.m, hand === ctl.main, hand.use || hand.alt ? POSE.fist : POSE.relax, 1);
    } else if (this.state === 'play') {
      const held = this.build ? null : p.held(), offIt = p.equip.off ? ITEMS[p.equip.off] : null;
      const it = held?.kind === 'gun' && !this.guns.gun ? null : held;        // несобранное оружие в руке не рисуется
      if (it?.kind === 'gun' && this.guns.gun) {
        this.guns.draw(lit, glow, k, !this.ui.visible);
        if (this.guns.fh.state === 'none') this.drawHand(ctl.off, null, k, ctl, false);      // взявшуюся руку рисует само оружие
      } else if (it?.kind === 'bow' && this.bow.bow) {
        this.bow.draw(lit, glow, k, !this.ui.visible);
        const arrowMain = this.bowHolder() === 'off';      // лук во второй руке — стрелы берёт главная
        this.drawHand(arrowMain ? ctl.main : ctl.off, null, k, ctl, arrowMain);
      } else {
        this.drawHand(ctl.main, it, k, ctl, true);
        this.drawHand(ctl.off, offIt, k, ctl, false);
      }
    }
    this.drawFactory(now);
    this.drawDomes(now);
    this.drawBorder(now);
    this.drawBuild(now, ctl);
    this.top.draw(now, ctl);
    // ящики с вещами: столб света над каждым и «огонёк» у пояса, показывающий, куда идти
    for (const c of this.stations.crates()) {
      const e = pose(c.x + 0.5, c.y + 1, c.z + 0.5);
      glow.put(e, 0, 14, 0, 0.1, 28, 0.1, 1, 0.82, 0.3, 0.9 + Math.sin(now * 4) * 0.2);
      const dx = c.x + 0.5 - this.head.x, dz = c.z + 0.5 - this.head.z, d = Math.hypot(dx, dz);
      if (d > 12 && this.state === 'play') {
        const e2 = pose(this.head.x + (dx / d) * 1.1, this.head.y - 0.55, this.head.z + (dz / d) * 1.1);
        glow.put(e2, 0, 0, 0, 0.035, 0.035, 0.035, 1, 0.82, 0.3, 1.2);
      }
    }
    lit.end(); glow.end(); this.haze.end(); this.icons.end();
  }

  // Граница пояса рядом с игроком: ряд тонких столбов света цвета того пояса, что начинается за ней.
  // Пояса — круги вокруг места высадки, столбы стоят на круге через каждые ~10 м.
  drawBorder(now) {
    const w = this.world, h = this.head, sx = this.spawn.x, sz = this.spawn.z;
    const dx = h.x - sx, dz = h.z - sz, d = Math.hypot(dx, dz);
    let i = 1;
    while (i < BELT_R.length && Math.abs(d - BELT_R[i]) > 70) i++;
    if (i >= BELT_R.length) return;
    const R = BELT_R[i], n = Math.round((6.2832 * R) / 10), step = 6.2832 / n, k0 = Math.round(Math.atan2(dz, dx) / step);
    if (this.postsAt !== i || this.posts.size > 400) { this.posts.clear(); this.postsAt = i; }
    const c = BELT_COLORS[i], r = ((c >> 16) & 255) / 255, g = ((c >> 8) & 255) / 255, b = (c & 255) / 255;
    for (let k = k0 - 7; k <= k0 + 7; k++) {
      const a = k * step, x = sx + Math.cos(a) * R, z = sz + Math.sin(a) * R;
      let y = this.posts.get(k);
      if (y === undefined) {
        // земля под столбом: кроны и стволы не в счёт
        const bx = Math.floor(x), bz = Math.floor(z);
        y = w.topSolid(bx, bz);
        while (y > 1) { const q = BLOCKS[w.getBlock(bx, y, bz)]; if (q && (q.tint === 'leaves' || q.tint === 'needles' || q.tool === 'axe')) y--; else break; }
        if (y < 0) continue;              // мир там ещё не загружен
        y = w.getBlock(bx, y + 1, bz) === B.WATER ? SEA - 1 : y;
        this.posts.set(k, y);
      }
      const e = pose(x, y + 1, z), pulse = 0.5 + 0.12 * Math.sin(now * 2 + k);
      this.glow.put(e, 0, 4, 0, 0.07, 8, 0.07, r, g, b, pulse);
      this.glow.put(e, 0, 0.12, 0, 0.3, 0.24, 0.3, r, g, b, 0.9);
    }
  }

  // Завод рядом с игроком: груз на лентах, лампа состояния и ход поршня на работающих машинах.
  // Груз рисуется в два захода — сначала ближний, потом дальний: если коробок не хватит, пропадёт дальний.
  drawFactory(now) {
    // в виде сверху завод рисуется вокруг места, на которое смотрят, и тем шире, чем выше камера
    const f = this.factory, lit = this.lit, glow = this.glow, w = this.world, h = this.top.on ? this.top : this.head;
    if (!f.ents.size) return;
    const show = FCFG.show + (this.top.on ? this.top.h : 0), R2 = show * show, N2 = 100, I2 = FCFG.icons * FCFG.icons, lum = this.sky.lum, a = f.acc / STEP, icons = this.icons;
    let hum = Infinity, far = false;
    // раз в пару секунд — сверка с миром: запись о машине, блока которой уже нет, убирается. Сначала — обратная
    // сверка только что пришедших чанков (repair): там блок пропал, а не машина, и его надо вернуть
    const audit = now >= this.auditT;
    if (audit) {
      this.auditT = now + 2;
      if (this.repairQ.length) this.repair();
      for (const e of [...f.ents.values()]) {
        if (Math.abs(e.x - h.x) > 40 || Math.abs(e.z - h.z) > 40) continue;
        const id = w.getBlock(e.x, e.y, e.z);
        if (id !== UNLOADED && BLOCKS[id]?.machine !== e.kind) f.remove(e.x, e.y, e.z);
      }
    }
    for (let pass = 0; pass < 2; pass++) {
      for (const e of f.ents.values()) {
        const dx = e.x + 0.5 - h.x, dz = e.z + 0.5 - h.z, dy = e.y - h.y, d2 = dx * dx + dz * dz + dy * dy;
        if (d2 > R2) continue;
        if (e.kind === 'lift') {
          if (pass || !e.items.length || lit.n > lit.max - 8) continue;
          const k = w.brightness(e.x + 0.5, e.y + 0.6, e.z + 0.5, lum);
          for (const it of e.items) {
            // груз едет вверх, вниз или (в трубе из одной клетки) стоит посередине
            const q = (it._o ?? it.p) + (it.p - (it._o ?? it.p)) * a, v = it.v ?? 1, cy = e.y + (v > 0 ? q : v < 0 ? 1 - q : 0.5);
            lit.box(pose(e.x + 0.5, cy, e.z + 0.5), 0, 0, 0, 0.26, 0.16, 0.26, ITEMS[it.id].color, k);
            if (d2 < I2) icons.add(it.id, e.x + 0.5, cy + 0.02, e.z + 0.5, Math.max(k, 0.5));
          }
          continue;
        }
        if (e.kind === 'pylon') {
          // огонёк на макушке: зелёный — сеть работает, жёлтый — ждёт, красный мигает — котла в сети нет
          if (!pass) glow.put(pose(e.x + 0.5, e.y + 1.82, e.z + 0.5), 0, 0, 0, 0.1, 0.1, 0.1, e.st === 'work' ? 0.3 : 1, e.st === 'work' ? 1 : e.st === 'wait' ? 0.72 : 0.18, e.st === 'work' ? 0.45 : 0.15, e.st === 'work' || e.st === 'wait' ? 1 : 0.55 + 0.45 * Math.sin(now * 6));
          continue;
        }
        if (e.kind === 'dome') continue;      // у купола свой свет — излучатель в модели и сфера (drawDomes)
        if (e.kind === 'belt') {
          if (!e.items.length) continue;
          if (d2 > N2 !== (pass === 1)) { far = true; continue; }
          if (lit.n > lit.max - 8) continue;
          if (e._rt !== f.topo) { e._rt = f.topo; const t = f.front(e); e._rise = t && t.kind === 'belt' && t.y > e.y ? 1 : 0; }
          const k = w.brightness(e.x + 0.5, e.y + 0.6, e.z + 0.5, lum), ax = DIRS[e.d][0], az = DIRS[e.d][1];
          for (const it of e.items) {
            // между шагами симуляции груз едет плавно
            const p = (it._o ?? it.p) + (it.p - (it._o ?? it.p)) * a - 0.5, cx = e.x + 0.5 + ax * p, cy = e.y + 0.27 + e._rise * (p + 0.5), cz = e.z + 0.5 + az * p;
            // рядом — значок вещи на низкой подставке её цвета; вдали — одна коробочка
            if (d2 < I2) { lit.box(pose(cx, cy, cz), 0, -0.045, 0, 0.16, 0.04, 0.16, ITEMS[it.id].color, k); icons.add(it.id, cx, cy + 0.14, cz, Math.max(k, 0.5)); }
            else lit.box(pose(cx, cy, cz), 0, 0, 0, 0.2, 0.13, 0.2, ITEMS[it.id].color, k);
          }
          continue;
        }
        if (e.kind === 'splitter' && !pass && e.filt && lit.n < lit.max - 8) {
          // у выхода со списком — метка цвета первой вещи из него: настройку видно, не открывая меню
          const k = w.brightness(e.x + 0.5, e.y + 0.6, e.z + 0.5, lum);
          for (let s = 0; s < 3; s++) {
            const id = e.filt[s][0];
            if (!id || !ITEMS[id]) continue;
            const [cx, cz] = f.sideCell(e, s);
            lit.box(pose(e.x + 0.5 + (cx - e.x) * 0.36, e.y + 0.47, e.z + 0.5 + (cz - e.z) * 0.36), 0, 0, 0, 0.2, 0.1, 0.2, ITEMS[id].color, k);
          }
        }
        if (e.kind === 'turret' && !pass && lit.n < lit.max - 8) {
          // голова турели поворачивается к цели; ствол дёргается назад при выстреле
          const k = w.brightness(e.x + 0.5, e.y + 1.2, e.z + 0.5, lum), kick = Math.max(0, (e._kick || 0) - now) * 0.5;
          const m0 = Mobs.pose(e.x + 0.5, e.y + 0.74, e.z + 0.5, e.yaw || 0, 1);
          lit.box(m0, 0, 0.16, 0.04, 0.46, 0.28, 0.5, 0x4a5560, k);
          lit.box(m0, 0, 0.18, -0.46 + kick, 0.1, 0.1, 0.52, 0x23272d, k);
          lit.box(m0, 0, 0.32, 0.1, 0.3, 0.06, 0.3, 0x3c444c, k);
        }
        if (pass || e.kind === 'loader' || e.kind === 'splitter') continue;
        const work = e.st === 'work', idle = e.st === 'wait' || e.st === 'stock' || e.st === 'full';
        const blink = work || idle ? 1 : 0.55 + 0.45 * Math.sin(now * 6);
        const e0 = pose(e.x + 0.5, e.y + 1, e.z + 0.5);
        glow.put(e0, 0.34, 0.03, 0.34, 0.12, 0.06, 0.12, work ? 0.3 : 1, work ? 1 : idle ? 0.72 : 0.18, work ? 0.45 : 0.15, blink);
        if (work) {
          if (!NO_OUT.has(e.kind)) lit.box(e0, 0, 0.04 + Math.abs(Math.sin(now * 7 + e.x + e.z)) * 0.1, 0, 0.3, 0.08, 0.3, 0x2c2f36, w.brightness(e.x + 0.5, e.y + 1.2, e.z + 0.5, lum));
          if (d2 < hum) hum = d2;
        }
      }
      if (!far) break;
    }
    // провода между опорами и котлами: тонкая коробка от макушки до макушки
    f.nets();
    for (const [p, q] of f.wires) {
      const ax = p.x + 0.5, ay = p.y + (p.kind === 'pylon' ? 1.6 : 1.15), az = p.z + 0.5, bx = q.x + 0.5, by = q.y + (q.kind === 'pylon' ? 1.6 : 1.15), bz = q.z + 0.5;
      const mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2;
      if ((mx - h.x) ** 2 + (mz - h.z) ** 2 > 90 * 90 || lit.n > lit.max - 4) continue;
      _m.lookAt(_v.set(ax, ay, az), _v2.set(bx, by, bz), UP).setPosition(mx, my, mz);
      lit.box(_m.elements, 0, 0, 0, 0.05, 0.05, Math.hypot(bx - ax, by - ay, bz - az), 0x2a2420, Math.max(0.35, w.brightness(mx, my, mz, lum)));
    }
    // работающий завод слышно вблизи
    if (hum < 144 && now >= this.humT) { this.humT = now + 0.55 + Math.random() * 0.15; this.sfx.machine(Math.sqrt(hum)); }
  }

  // Кисть главной (isMain) или второй руки в матрице m. Какая из них левая — из профиля игрока.
  fist(m, isMain, pose, k, arm) {
    const left = (this.hooks.hand?.() === 'left') === isMain, ps = left ? 1 : -1;
    (this.fists ||= [new Hand(), new Hand()])[isMain ? 0 : 1].draw(this.lit, m, ps, pose, k, arm);
    return ps;
  }

  drawHand(hand, it, k, ctl, isMain) {
    const lit = this.lit, glow = this.glow;
    if (!hand.on || ctl.teleported) this.shown[isMain ? 0 : 1].ok = false;
    if (!hand.on) return;
    _m.copy(hand.m);
    if (!it) {
      // пустая рука: расслаблена; сжимается в кулак, когда игрок жмёт курок или хват (бьёт, берёт, тянет тетиву)
      const bowBusy = this.bow.bow && this.bow.fh.state !== 'none' && (this.bowHolder() === 'off') === isMain;
      if (ctl.vr) {
        this.pushOut(_m, HAND_PROBES, isMain ? 0 : 1);
        this.fist(_m.multiply(_m2.makeTranslation(0, 0, 0.02)), isMain, bowBusy ? POSE.pinch : hand.use || hand.alt ? POSE.fist : POSE.relax, k);
      } else if (isMain && this.swing > 0) {
        _m.multiply(_m2.makeTranslation(0, 0, 0.02 - Math.sin(this.swing * Math.PI) * 0.25));
        this.fist(_m, true, POSE.fist, k, 0.34);
      }
      return;
    }
    const model = heldModel(it);
    if (ctl.vr) { _m.multiply(TOOL_TILT); this.pushOut(_m, model.probes, isMain ? 0 : 1); } else {
      _m.multiply(DESK_TILT);
      if (isMain && this.swing > 0) {
        const s = Math.sin(this.swing * Math.PI);
        _m.multiply(_m2.makeRotationX(-s * 0.9)).multiply(_m2.makeTranslation(0, 0, -s * 0.1));
      }
    }
    lit.boxes(_m.elements, model.lit, k);
    if (model.glow) glow.boxes(_m.elements, model.glow, 1 + Math.sin(performance.now() * 0.02) * 0.06);
    // кисть на предмете: рукоять инструмента зажата в кулаке (она идёт вверх от начала координат), остальное
    // лежит в полусогнутой руке
    const grip = model.grip, ps = this.hooks.hand?.() === 'left' === isMain ? 1 : -1;
    if (grip) gripAt(_m2, _m, ps, grip); else _m2.copy(_m).multiply(_m3.makeTranslation(-ps * 0.05, 0.03, 0.03));
    this.fist(_m2, isMain, grip ? POSE.fist : POSE.cup, k, ctl.vr ? 0.07 : 0.34);
  }

  // Рука и предмет в ней не уходят в блоки. m — где они на самом деле (меняется на то, где их рисовать),
  // probes — точки предмета в осях модели, i — 0 главная рука, 1 вторая. Меняется только картинка: удары и
  // хват считаются по настоящей руке.
  //
  // Кисть. Пока от плеча до неё по прямой свободно, она рисуется где есть. Упёрлась — дальше нарисованная кисть
  // помнит своё место и каждый кадр идёт к настоящей, не входя в блоки: скользит по стене, а сквозь неё не
  // проходит, пока настоящая не дальше CFG.handFree от неё (и в пустоту за тонкой стеной тоже).
  // Предмет. От нарисованной кисти к каждой его точке — луч; если точка за гранью блока, всё сдвигается
  // наружу поперёк этой грани на глубину захода. Сдвиг тоже не заводит кисть в блок.
  pushOut(m, probes, i) {
    const e = m.elements, w = this.world, h = this.head, s = this.shown[i], K = CFG.handSkin;
    const rx = e[12], ry = e[13], rz = e[14];
    const ax = h.x, ay = h.y - 0.22, az = h.z, dx = rx - ax, dy = ry - ay, dz = rz - az, len = Math.hypot(dx, dy, dz);
    const far = len + K;
    const blocked = len > 1e-3 && w.raycast(ax, ay, az, dx / len, dy / len, dz / len, far, 'solid', _hit).hit && _hit.t < far
      && (_hit.nx !== 0 || _hit.ny !== 0 || _hit.nz !== 0);
    if (!blocked) { s.x = rx; s.y = ry; s.z = rz; s.ok = true; } else {
      if (!s.ok) {
        // нарисованной кисти ещё нет — она встаёт перед гранью, в которую упёрлись
        const t = Math.max(0, _hit.t - 0.01);
        s.x = ax + (dx / len) * t; s.y = ay + (dy / len) * t; s.z = az + (dz / len) * t;
        s.ok = true;
      }
      this.slide(s, rx - s.x, ry - s.y, rz - s.z);
      // предохранитель: отстала от настоящей дальше CFG.handFree (застряла за углом, игрока унесло) — рисуется
      // где есть, а в следующем кадре встаёт к грани заново
      if (Math.hypot(rx - s.x, ry - s.y, rz - s.z) > CFG.handFree) { s.x = rx; s.y = ry; s.z = rz; s.ok = false; probes = NO_PROBES; }
    }
    let ox = 0, oy = 0, oz = 0;
    for (const q of probes) {
      const px = s.x + ox, py = s.y + oy, pz = s.z + oz;
      const qx = e[0] * q[0] + e[4] * q[1] + e[8] * q[2], qy = e[1] * q[0] + e[5] * q[1] + e[9] * q[2], qz = e[2] * q[0] + e[6] * q[1] + e[10] * q[2];
      const ql = Math.hypot(qx, qy, qz);
      if (ql < 1e-3) continue;
      const qf = ql + K;
      if (!w.raycast(px, py, pz, qx / ql, qy / ql, qz / ql, qf, 'solid', _hit).hit || _hit.t >= qf) continue;
      if (!_hit.nx && !_hit.ny && !_hit.nz) continue;
      // на сколько точка (с запасом) зашла за грань, по нормали грани
      const pen = -(qf - _hit.t) * (qx * _hit.nx + qy * _hit.ny + qz * _hit.nz) / ql;
      ox += _hit.nx * pen; oy += _hit.ny * pen; oz += _hit.nz * pen;
    }
    _grip.x = s.x; _grip.y = s.y; _grip.z = s.z;
    if (ox || oy || oz) this.slide(_grip, ox, oy, oz);
    e[12] = _grip.x; e[13] = _grip.y; e[14] = _grip.z;
  }

  // Точка p идёт на (dx, dy, dz), не входя в блоки: по каждой оси отдельно, поэтому вдоль стены она скользит.
  // До блока не доходит на CFG.handSkin.
  slide(p, dx, dy, dz) {
    const w = this.world, K = CFG.handSkin;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.45));
    dx /= n; dy /= n; dz /= n;
    for (let k = 0; k < n; k++) {
      if (dx) {
        let v = p.x + dx;
        if (SOLID[w.getBlock(Math.floor(v + (dx > 0 ? K : -K)), Math.floor(p.y), Math.floor(p.z))]) v = dx > 0 ? Math.floor(v + K) - K - 1e-3 : Math.floor(v - K) + 1 + K + 1e-3;
        p.x = v;
      }
      if (dy) {
        let v = p.y + dy;
        if (SOLID[w.getBlock(Math.floor(p.x), Math.floor(v + (dy > 0 ? K : -K)), Math.floor(p.z))]) v = dy > 0 ? Math.floor(v + K) - K - 1e-3 : Math.floor(v - K) + 1 + K + 1e-3;
        p.y = v;
      }
      if (dz) {
        let v = p.z + dz;
        if (SOLID[w.getBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(v + (dz > 0 ? K : -K)))]) v = dz > 0 ? Math.floor(v + K) - K - 1e-3 : Math.floor(v - K) + 1 + K + 1e-3;
        p.z = v;
      }
    }
  }

  hudUpdate(dt) {
    const p = this.player, b = this.body, hud = this.hud;
    hud.update(dt);
    const y = b.y, belt = this.gen.beltAt(b.x, b.z);
    if (belt !== this.beltNow) {
      // перешли границу пояса: наружу — предупреждение, обратно — просто название
      if (this.beltNow >= 0 && this.state === 'play') {
        if (belt > this.beltNow) {
          const open = this.relaysOpen();
          const env = this.envNote(belt);
          hud.msg((open ? `${BELTS[belt]}: ${env ? '' : 'machines here wear '}armor up to class ${belt}` : `${BELTS[belt]}: armor up to class ${belt} · ${RELAY.per - this.relaysDown(RELAY.belt)} relays seal ${this.sealNames()}`) + env, /NO (FILTER|HEAT)/.test(env) ? '#ff8a7a' : '#ffb060', open && !env ? 6 : 9);
          this.sfx.dusk();
        }
        else hud.msg(`Back in the ${BELTS[belt]}`, '#9ff0c0', 4);
      }
      this.beltNow = belt;
      if (belt > p.belts && this.state === 'play') { p.belts = belt; this.gainXp(XP.belt); }
    }
    const place = this.under > 0.6 ? (y < ABYSS_Y ? 'Abyss' : y < DEEP_Y ? 'Deep caves' : 'Caves') : BELTS[belt];
    hud.vitals({
      hp: p.hp, max: p.maxHp(), armor: Math.round((1 - p.damageMul()) * 100), clock: this.sky.clock(), night: this.sky.night,
      place: `${this.empT > 0 ? `EMP ${Math.ceil(this.empT)} s · ` : ''}${place} · ${Math.floor(y)} m`, env: this.envLine(belt), belt, alarm: alarmStep(this.heat[belt] || 0),
    });
    hud.hotbar(p, this.build, this.buildLeft(), this.build === 'select' ? SELECT : layoutId(this.build) ? layoutItem(p.layoutOf(layoutId(this.build)), layoutId(this.build)) : null);
    hud.gun(this.state === 'play' ? this.guns.info() || this.bow.info() || this.lacking : null);
    const d = this.dig;
    if (d.y >= 0 && d.t > 0 && this.state === 'play') hud.dig(d.t / (BLOCKS[this.world.getBlock(d.x, d.y, d.z)].hard || 1));
    else hud.dig(0);
    if (this.ui.visible && p.changed) this.ui.draw();
  }
}
