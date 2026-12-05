import * as THREE from 'three';
import { CFG } from './config.js';
import { Npc, npcSamples, NPC_FLOATS } from './npc.js';
import { World } from './world.js';
import { deal, cardById, RARITIES } from './cards.js';
import { arrowGeo, arrowMat, ARROW_LEN } from './bow.js';
import { heartGeo, clamp, lerp } from '../../engine/js/util.js';
import { glow } from '../../engine/js/scenery.js';
import { segSphere, segCylinderY } from '../../engine/js/hit.js';

const rand = (a, b) => a + Math.random() * (b - a);
const heartGeometry = heartGeo();
const heartMat = new THREE.MeshStandardMaterial({ color: 0xff3b5c, emissive: 0xff2050, emissiveIntensity: 0.55, roughness: 0.35 });

// --- то, что выпадает из убитых (CFG.drops): пучок особых стрел; шевроны — ускорение (два) и рывок (три);
//     молния; а то, что даётся насовсем, — золотое или в золотом кольце: сердце (+1 сердечко),
//     меч (сила), шевроны (скорость)
const shiny = (color, emissive, k = 0.7) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: k, roughness: 0.35 });
const goldHeartMat = shiny(0xffd23d, 0xff9a00, 0.6);
const dropMats = {
  speed: shiny(0xfff04d, 0xffc400),
  rush: shiny(0xff8a2a, 0xff4a00, 0.8),
  bolt: shiny(0xd6eeff, 0x4aa8ff, 0.9),
  might: shiny(0xff5a4a, 0xd01010),
  swift: shiny(0x6dff9a, 0x10c050),
};
const extrude = (shapes) => {
  const g = new THREE.ExtrudeGeometry(shapes, { depth: 0.07, bevelEnabled: false });
  g.center();
  return g;
};
// n шевронов «^» один над другим
const chevronGeo = (n) => extrude(Array.from({ length: n }, (_, k) => {
  const y = k * 0.17, s = new THREE.Shape();
  s.moveTo(0, y + 0.13);
  s.lineTo(0.2, y - 0.05);
  s.lineTo(0.2, y - 0.16);
  s.lineTo(0, y + 0.02);
  s.lineTo(-0.2, y - 0.16);
  s.lineTo(-0.2, y - 0.05);
  s.closePath();
  return s;
}));
const swordGeo = (() => {
  const s = new THREE.Shape();
  const half = [[0, 0.38], [0.05, 0.29], [0.05, -0.1], [0.17, -0.1], [0.17, -0.15], [0.03, -0.15], [0.03, -0.3], [0.065, -0.3], [0.065, -0.37]];
  s.moveTo(half[0][0], half[0][1]);
  for (let i = 1; i < half.length; i++) s.lineTo(half[i][0], half[i][1]);
  for (let i = half.length - 1; i > 0; i--) s.lineTo(-half[i][0], half[i][1]);
  s.closePath();
  return extrude(s);
})();
const ringGeo = new THREE.TorusGeometry(0.43, 0.022, 8, 36);
const boltGeo = (() => {
  const s = new THREE.Shape();
  s.moveTo(0.04, 0.32);
  s.lineTo(-0.16, -0.04);
  s.lineTo(-0.03, -0.04);
  s.lineTo(-0.1, -0.32);
  s.lineTo(0.16, 0.06);
  s.lineTo(0.03, 0.06);
  s.lineTo(0.12, 0.32);
  s.closePath();
  return extrude(s);
})();
const dropGeos = { speed: chevronGeo(2), rush: chevronGeo(3), bolt: boltGeo, might: swordGeo, swift: chevronGeo(2) };
const DROP_COLOR = {
  power: 0xffb02e, explosive: 0xff5a2a, pierce: 0x4de3ff, blind: 0xa070ff, ice: 0xcfefff,
  speed: 0xfff04d, rush: 0xff8a2a, bolt: 0x8fd0ff,
  health: 0xffd23d, might: 0xff5a4a, swift: 0x6dff9a,
};
// След особой стрелы на цели: надпись над ней и номер, под которым он ходит по сети
const EFFECTS = { blind: ['BLIND', '#b48cff', 1], ice: ['FROZEN', '#d6f1ff', 2] };
const effectOf = (type) => (EFFECTS[type] ? type : '');
const effectRow = (e) => {
  const f = typeof e === 'number' ? Object.values(EFFECTS).find((x) => x[2] === e) : EFFECTS[e];
  return f ? [[f[0], f[1], 0.8]] : [];
};
// то, чего уже набрано под завязку, больше не выпадает: id → проверка
const DROP_CAPS = {
  health: (g) => g.maxLives >= CFG.livesCap,
  might: (g) => g.might >= CFG.mightCap,
  swift: (g) => g.swift >= CFG.swiftCap,
};
const DROP_TOTAL = CFG.drops.reduce((s, d) => s + d.chance, 0);

function dropModel(id) {
  if (id === 'health') {
    const m = new THREE.Mesh(heartGeometry, goldHeartMat);
    m.scale.setScalar(0.72);
    return m;
  }
  if (dropGeos[id]) {
    const m = new THREE.Mesh(dropGeos[id], dropMats[id]);
    if (id !== 'might' && id !== 'swift') return m;
    const g = new THREE.Group(); // постоянное усиление — в золотом кольце
    g.add(m, new THREE.Mesh(ringGeo, goldHeartMat));
    return g;
  }
  // пучок стрел остриём вверх — столько, сколько в пачке
  const g = new THREE.Group();
  const n = CFG.arrowTypes[id].count;
  for (let k = 0; k < n; k++) {
    const pivot = new THREE.Group();
    const off = k - (n - 1) / 2;
    pivot.rotation.z = -off * 0.24;
    pivot.position.x = off * 0.07;
    const m = new THREE.Mesh(arrowGeo(id), arrowMat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = ARROW_LEN / 2;
    pivot.add(m);
    g.add(pivot);
  }
  g.scale.setScalar(1.35);
  return g;
}

// Образцы того, что появляется на карте не сразу, — для app.warmup().
export const warmupSamples = () => [
  new THREE.Mesh(heartGeometry, heartMat), new THREE.Mesh(heartGeometry, goldHeartMat), new THREE.Mesh(boltGeo, dropMats.bolt),
  ...npcSamples(),
];

// Разряд молнии: ломаная из светящихся брусков от неба до цели и вспышка в точке удара; гаснет за долю секунды.
class Lightning {
  constructor(scene) {
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5); // lookAt направляет +Z на следующую точку
    this.mat = new THREE.MeshBasicMaterial({
      color: 0xd8f0ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
    });
    this.group = new THREE.Group();
    this.segs = [];
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(geo, this.mat);
      m.frustumCulled = false;
      this.group.add(m);
      this.segs.push(m);
    }
    this.flare = glow(0x9fd0ff, 5, 0, 0, 0, 0);
    this.group.add(this.flare);
    this.group.visible = false;
    scene.add(this.group);
    this.t = 0;
    this._p = new THREE.Vector3();
  }

  strike(x, y, z) {
    const n = this.segs.length, p = this._p;
    const tx = x + rand(-5, 5), tz = z + rand(-5, 5), H = 28;
    let px = tx, py = y + H, pz = tz;
    for (let i = 0; i < n; i++) {
      const k = (i + 1) / n, jit = i === n - 1 ? 0 : 1.3;
      p.set(lerp(tx, x, k) + rand(-jit, jit), y + H * (1 - k), lerp(tz, z, k) + rand(-jit, jit));
      const m = this.segs[i];
      m.position.set(px, py, pz);
      m.lookAt(p);
      m.scale.set(0.14, 0.14, Math.hypot(p.x - px, p.y - py, p.z - pz));
      px = p.x; py = p.y; pz = p.z;
    }
    this.flare.position.set(x, y, z);
    this.t = 0.45;
    this.group.visible = true;
    this.update(0);
  }

  hide() {
    this.t = 0;
    this.group.visible = false;
  }

  update(dt) {
    if (this.t <= 0) return;
    this.t -= dt;
    if (this.t <= 0) { this.group.visible = false; return; }
    const k = this.t / 0.45;
    this.mat.opacity = k * (0.55 + Math.random() * 0.45); // мерцает
    this.flare.material.opacity = k * 0.9;
  }
}

// Веса типов врагов в раунде round (CFG.squadMix): [{ kind, w }].
export function squadWeights(round) {
  return CFG.squadMix.map((m) => ({
    kind: m.kind,
    w: round < m.from ? 0 : lerp(m.w[0], m.w[1], clamp((round - m.from) / CFG.squadRampRounds, 0, 1)),
  }));
}

// Кто выходит на карту в раунде round (с 1) при лимите max врагов. Возвращает список типов.
//   1. число растёт на одного за раунд, пока не упрётся в лимит карты (extra — прибавка за игроков
//      кооператива сверх первого);
//   2. тип каждого — жребий с весами squadWeights: с каждым раундом шансы смещаются от простых
//      лучников к крепким, гранатомётчикам и летунам;
//   3. в раунде bossFromRound и потом в каждом bossEvery-м после него один из врагов — босс
//      (кто именно — по очереди из CFG.bosses).
export function squad(round, max, random = Math.random, extra = 0) {
  const n = Math.min(max, CFG.npcBase + (round - 1) * CFG.npcPerRound + extra);
  const mix = squadWeights(round);
  const total = mix.reduce((s, m) => s + m.w, 0);
  const kinds = [];
  for (let i = 0; i < n; i++) {
    let r = random() * total, pick = mix[0];
    for (const m of mix) {
      if (r < m.w) { pick = m; break; }
      r -= m.w;
    }
    // редких врагов (снайперы, шаманы) в раунде не больше, чем положено
    const cap = CFG.squadMix.find((m) => m.kind === pick.kind).max;
    kinds.push(cap && kinds.filter((k) => k === pick.kind).length >= cap ? mix[0].kind : pick.kind);
  }
  const since = round - CFG.bossFromRound;
  if (since >= 0 && since % CFG.bossEvery === 0) kinds[0] = CFG.bosses[(since / CFG.bossEvery) % CFG.bosses.length];
  return kinds;
}

// Множитель очков за выстрел с расстояния d метров (CFG.scoreByDist).
export function distScore(d) {
  const T = CFG.scoreByDist;
  for (let i = 0; i < T.length; i++) {
    if (d > T[i][0]) continue;
    return i === 0 ? T[0][1] : lerp(T[i - 1][1], T[i][1], (d - T[i - 1][0]) / (T[i][0] - T[i - 1][0]));
  }
  return T[T.length - 1][1];
}

// Числа для сети: миллиметров и тысячных хватает, а сообщения втрое короче.
export const r3 = (v) => Math.round(v * 1000) / 1000;
export const xyz = (v) => [r3(v.x), r3(v.y), r3(v.z)];

// Правила «Лучников»: раунды и их модификаторы, враги, сердечки-аптечки, попадания стрел, ножей и взрывов,
// мины летунов, взрывные бочки, прочность стен, добыча из убитых (особые стрелы, ускорения, молния,
// постоянные усиления), выбор стрелы, очки, карты усилений и активные навыки.
// mode: idle — ничего нет; demo — враги бродят по карте без игрока (заставка);
//       play — идёт раунд; cleared — карта зачищена, добыча летит к игрокам; pick — игроки выбирают
//       карту усиления (в дуэли этого нет); over — игра кончена.
//
// Три вида игры (rule):
//   solo — один против врагов. Сети нет вовсе (net === null), всё считается здесь же.
//   coop — несколько игроков против врагов на одной карте. Друг другу урона не наносят: попадание
//          в своего только изображается (вспышка, звук, толчок в руке), сердечко не снимается.
//   duel — один на один, без врагов; вещи, которые обычно выпадают из убитых, появляются на карте сами.
//
// В сетевой игре один из игроков — хост: у него живут враги, он раздаёт добычу и объявляет всё, что
// меняет карту (взрывы, урон стенам), — так у всех это случается в одном порядке. Остальные (гости)
// видят врагов-кукол и сообщают хосту о своих попаданиях. А попали ли в игрока, решает сам этот игрок:
// он видит стрелу там, где она для него летит. Сообщения хоста и гостей разбирает netgame.js.
export class Game {
  constructor({ scene, world, arrows, grenades, mines, barrels, fx, sfx, hud, hooks = {} }) {
    this.scene = scene;
    this.world = world;
    this.arrows = arrows;
    this.grenades = grenades;
    this.mines = mines;
    this.barrels = barrels;
    this.fx = fx;
    this.sfx = sfx;
    this.hud = hud;
    // placePlayer(x, z, yaw), onOver(stats), haptic(strength, ms), onRound() — начался раунд,
    // settings(sizeId, diffId) — хост прислал размер карты и сложность,
    // onCards() — изменилось то, что показывает выбор карты (offer, waitingPick)
    this.hooks = hooks;

    this.mode = 'idle';
    this.maxNpc = 6;      // лимит врагов — от размера карты
    // уровень сложности: множители скорости, реакции и перезарядки врагов (CFG.difficulties)
    this.diff = CFG.difficulties.find((d) => d.id === CFG.difficultyDefault);
    this.npcs = [];
    this.hearts = [];
    this.level = 0;
    this.score = 0;            // в кооперативе — общий счёт команды
    this.kills = 0;
    this.lives = CFG.lives;
    this.maxLives = CFG.lives; // растёт от золотых сердец
    this.quiver = [];          // особые стрелы: [{ type, n }] в порядке, в котором их подбирали
    this.sel = 'normal';       // какая стрела на тетиве: 'normal' или вид одной из пачек
    this.pref = null;          // что игрок выбрал сам (к этому лук вернётся, когда кончится подобранная пачка)
    this.mod = null;           // модификатор этого раунда (id из CFG.mods) или null
    this.forceMod = null;      // отладка (?mod=fog): каждый раунд — с этим модификатором
    this.barrelN = 2;          // сколько взрывных бочек на карте — от её размера
    this.blindT = 0;           // дуэль: сколько секунд я ещё ослеплён…
    this.slowT = 0;            // …и заморожен
    this._lit = false;         // ночной раунд: стою в свете факела
    this.speedT = 0;           // сколько секунд ещё действует ускорение
    this.rushT = 0;            // …и рывок
    this.might = 0;            // сколько бонусов силы собрано (до конца игры)
    this.swift = 0;            // …и бонусов скорости
    this.boltsHeld = 0;        // молнии, подобранные, когда бить было некого: ударят в начале раунда
    // --- карты усилений (cards.js) и активный навык
    this.perks = {};           // что набрано из карт: { speed, arrow, stealth, …, silent, pierce, … } (см. cards.js)
    this.cards = [];           // взятые карты (id), по порядку
    this.had = new Set();      // уникальные карты и навыки, которые у игрока есть или были: больше не предлагаются
    this.offer = null;         // карты, из которых я сейчас выбираю, или null
    this.picked = false;       // выбор в этом раунде сделан
    this.pickT = 0;            // сколько секунд осталось на выбор (Infinity — не торопят)
    this.bossRound = false;    // в этом раунде был босс: карты после него — получше
    this.rerolls = 0;          // сколько раз ещё можно перебросить предложенный набор (на всю игру)
    this.skill = null;         // активный навык (ключ CFG.skills) или null
    this.skillLv = 1;          // его уровень: растёт, когда берут карту того же навыка (CFG.skills[id].up)
    this.skillCd = 0;          // до перезарядки навыка, с
    this.skillUsed = false;    // навык «раз за раунд» в этом раунде уже потрачен
    this.sprintT = 0;          // сколько секунд ещё действует «Sprint»…
    this.shieldT = 0;          // …щит…
    this.revealT = 0;          // …и «Eagle Eye»
    this.slowmoT = 0;          // замедление времени: оно одно на всех игроков
    this.volley = false;       // следующий выстрел — веером
    this.jumpY = 0;            // прыжок: высота над землёй и скорость
    this.jumpV = 0;
    this.armorLeft = 0;        // сколько попаданий в этом раунде ещё поглотит «Padded Vest»
    this.myKills = 0;          // мои убийства — счёт для «Trophy Hunter»
    this._revealed = false;
    // щит: голубая сфера вокруг головы — изнутри всё видно сквозь неё
    this.bubble = new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 12), new THREE.MeshBasicMaterial({
      color: 0x5ab4ff, transparent: true, opacity: 0, side: THREE.BackSide, blending: THREE.AdditiveBlending,
      depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    }));
    this.bubble.renderOrder = 940;
    this.bubble.visible = false;
    scene.add(this.bubble);
    this.pickups = [];         // добыча, лежащая на карте
    this.bolt = new Lightning(scene);
    this.graceT = 0;
    this.timer = 0;
    this.heartMax = 1;
    this.time = 0;
    this.spawned = 0;

    // --- сетевая игра. В одиночной net === null, и всё, что ниже, не работает.
    this.net = null;           // сеанс (multi.js): { id, hostId, isHost, send(type, data, to) }
    this.rule = 'solo';        // solo | coop | duel
    this.me = null;            // я: { head, vel, yaw, alive, present } — приходит в update
    // остальные игроки: { isPlayer, id, head, vel, yaw, alive, down, present, lives, stealth, picked } — их ведёт сеанс
    this.others = [];
    this.slot = 0;             // мой номер среди игроков и сколько нас — чтобы встать в ряд, а не в одну точку
    this.team = 1;
    // во сколько раз у врагов больше здоровья: в кооперативе — по числу игроков (CFG.coopHpPerPlayer).
    // Считает хост в начале раунда и сообщает гостям ('round'); до конца раунда не меняется.
    this.hpMul = 1;
    this.down = false;         // я выбыл; в кооперативе — до следующего раунда
    this.spawnAt = null;       // моё место в этом раунде: туда встаёт тот, кто вошёл в игру посреди него
    this.uid = 0;              // номера добычи, сердечек, мин и гранат — их раздаёт хост
    this.maxDrops = 1;         // дуэль: сколько вещей может лежать на карте разом (от размера карты)
    this.dropT = 0;            // дуэль: до следующей вещи
    this.wins = 0;             // дуэль: счёт серии
    this.losses = 0;

    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
    this._v4 = new THREE.Vector3();
    this._v5 = new THREE.Vector3();
    this._inHead = false;      // последний отрезок, проверенный _bodySegment, упёрся в голову
    this._snap = new Float32Array(2 + 48 * NPC_FLOATS);
    // player — в кого целит враг, которого сейчас обсчитывают (в одиночной игре — всегда я)
    this._ctx = { player: null, players: [], hearts: this.hearts, ramp: 0 };

    arrows.hitTest = (a, b, owner) => this._hitTest(a, b, owner);
    arrows.onHit = (hit, arrow, point) => this._onHit(hit, arrow, point);
    arrows.onLand = (arrow, point, wall) => this._onLand(arrow, point, wall);
    arrows.onSpawn = (arrow) => this._arrowOut(arrow);
    // чужая взрывная стрела просто гаснет: о взрыве объявит тот, кто её выпустил
    arrows.onBlast = (arrow, point) => { if (arrow.owner === 'player') this._boom(point, 'player', CFG.explosiveRadius); };
    // граната врага взрывается, врезавшись в игрока, граната игрока — во врага
    grenades.hitPlayer = (a, b, g) => (g.owner === 'player' || g.owner?.isPlayer ? this._npcSegment(a, b) : this._anySegment(a, b));
    grenades.onSpawn = (g) => this._grenadeOut(g);
    grenades.onBurst = (g, point) => {
      // свою гранату взрываю я сам (в сетевой игре — прошу хоста); чужая просто гаснет и ждёт его слова
      const S = this._sk('grenade');
      if (g.owner === 'player') this._boom(point, 'player', S.radius, null, S.damage + this.mightBonus);
      else if (!g.owner?.isPlayer && this.host) this._boom(point, g.owner, CFG.grenadeRadius, { g: g.uid });
    };
    grenades.onExplode = (point, owner, radius, dmg) => this._blast(point, owner, radius, dmg);
    mines.onFuse = (mine) => { if (this.host) this._detonate(mine); };
    barrels.onFuse = (wall) => { if (this.host) this._popBarrel(wall); };
  }

  get playing() { return this.mode === 'play' || this.mode === 'cleared' || this.mode === 'pick'; }
  get alive() { return this.npcs.reduce((n, c) => n + (c.alive ? 1 : 0), 0); }
  // Правила считаю я: игра одиночная или я хост.
  get host() { return !this.net || this.net.isHost; }
  // Могу ли стрелять: выбывший в сетевой игре ждёт без лука.
  get canShoot() { return !(this.down && this.playing); }

  // Размер карты: { cells, max, drops, barrels }. Карту после этого нужно построить заново (start / demo / practice).
  setSize(spec) {
    this._reset();
    this.mode = 'idle';
    this.limits(spec);
    this.world.setSize(spec.cells);
  }

  // Что зависит от размера карты: сколько на ней врагов, вещей (в дуэли) и бочек.
  limits(spec) {
    this.maxNpc = spec.max;
    this.maxDrops = spec.drops || 1;
    this.barrelN = spec.barrels ?? 2;
  }

  // Зерно новой карты — такое, чтобы её оформление (оно берётся из зерна) не повторило нынешнее.
  freshSeed() {
    let seed = 0;
    for (let i = 0; i < 24; i++) {
      seed = (Math.random() * 1e9) | 0;
      if (World.themeOf(seed) !== this.world.themeId) break;
    }
    return seed;
  }

  // Карта по зерну seed, бочки на ней и модификатор раунда mod (в комнате и на заставке его нет).
  _map(seed, mod = null) {
    this.mod = mod;
    this.world.generate(seed, {
      twoSided: this.rule === 'duel', barrels: this.barrelN, mod,
      hp: mod === 'fragile' ? CFG.fragileHp : CFG.wallHp,
    });
    this.barrels.reset(this.world.barrels);
  }

  // Не видно ли мне то, что находится в точке (x, z): туман, ночная темнота, моя слепота.
  unseen(x, z) {
    const h = this.me?.head;
    if (!h) return false;
    const lim = Math.min(this.world.sightAt(x, z), this.blindT > 0 ? CFG.blindPlayerView : Infinity);
    return Math.hypot(x - h.x, z - h.z) > lim;
  }

  // ------------------------------------------------------------ сеть

  // Хост объявляет всем.
  _cast(type, data) {
    if (this.net?.isHost) this.net.send(type, data);
  }

  // Гость сообщает хосту.
  _ask(type, data = null) {
    if (this.net && !this.net.isHost) this.net.send(type, data, this.net.hostId);
  }

  npc(id) { return this.npcs.find((n) => n.id === id); }
  other(id) { return this.others.find((o) => o.id === id); }

  // Игрок ушёл из комнаты (вызывает сеанс).
  dropPlayer(o) {
    const i = this.others.indexOf(o);
    if (i >= 0) this.others.splice(i, 1);
    o.alive = false;
    for (const n of this.npcs) if (n.target === o) n.target = null;
    if (this.net?.isHost) {
      this._checkOver();
      this._checkPicked();
    }
  }

  // Хост: позы врагов для гостей — [2, сколько, потом по NPC_FLOATS чисел на каждого живого]. null — слать нечего.
  snapshot() {
    const f = this._snap;
    let n = 0;
    for (const c of this.npcs) {
      if (!c.alive || n >= 48) continue;
      c.pack(f, 2 + n * NPC_FLOATS);
      n++;
    }
    if (!n) return null;
    f[0] = 2;
    f[1] = n;
    return f.subarray(0, 2 + n * NPC_FLOATS);
  }

  // Гость: снимок с хоста — раздать куклам.
  applySnapshot(f) {
    for (let i = 0, o = 2; i < f[1]; i++, o += NPC_FLOATS) this.npc(f[o])?.sync(f, o);
  }

  // ------------------------------------------------------------ раунды

  // round — с какого раунда начать (обычно с первого; другое — для отладки: ?round=N).
  start(round = 1) {
    this.level = Math.max(0, round - 1);
    this._fresh();
    this._round(true);
  }

  // Новая игра: всё набранное сбрасывается.
  _fresh() {
    this.score = 0;
    this.kills = 0;
    this.lives = this.maxLives = this.rule === 'duel' ? CFG.duelLives : CFG.lives;
    this.quiver.length = 0;
    this.sel = 'normal';
    this.pref = null;
    this.speedT = this.rushT = 0;
    this.might = this.swift = this.boltsHeld = 0;
    this.down = false;
    this.perks = {};
    this.cards.length = 0;
    this.had.clear();
    this.rerolls = CFG.cardRerolls;
    this.skill = null;
    this.skillLv = 1;
    this.volley = false;
    this.myKills = 0;
    for (const o of this.others) o.stealth = 0;
  }

  // Заставка: карта и враги без игрока.
  demo() {
    this._reset();
    this._map(this.freshSeed());
    this.hpMul = 1;
    this._spawnNpcs(['archer', 'archer', 'tough', 'grenadier', 'archer', 'tough'].slice(0, Math.min(this.maxNpc, 6)), null);
    this.mode = 'demo';
  }

  // Пустая карта: можно походить и пострелять до начала игры (меню в шлеме, комната в сетевой игре).
  // seed — зерно карты: в сетевой игре его задаёт хост, и у всех она одна.
  practice(seed = this.freshSeed()) {
    this._reset();
    this._map(seed);
    this.mode = 'idle';
    this.spawnAt = this._spot(this.world.spawn, this.slot, this.team);
    this.hooks.placePlayer?.(this.spawnAt.x, this.spawnAt.z, this.spawnAt.yaw);
  }

  stop() {
    this._reset();
    this.mode = 'idle';
  }

  _reset() {
    for (const n of this.npcs) {
      this.arrows.detach(n.body);
      n.dispose();
    }
    this.npcs.length = 0;
    for (const h of this.hearts) this.scene.remove(h.group);
    this.hearts.length = 0;
    for (const p of this.pickups) this._removePickup(p);
    this.pickups.length = 0;
    this.arrows.clear();
    this.grenades.clear();
    this.mines.clear();
    this.barrels.clear();
    this.blindT = this.slowT = 0;
    this.sprintT = this.shieldT = this.revealT = this.slowmoT = 0;
    this.jumpY = this.jumpV = 0;
    this._revealed = false;
    this.bubble.visible = false;
    this.arrows.slow = this.grenades.slow = 1;
    this.offer = null;
    this.picked = false;
    this.hooks.onCards?.();
    this.world.blind = 0;
    this.bolt.hide();
    this.fx.clearPopups();
    this.spawned = 0;
  }

  // Место игрока № i из n: в ряд поперёк взгляда у точки s (один игрок — сама точка).
  _spot(s, i = 0, n = 1) {
    const off = (i - (n - 1) / 2) * 1.3;
    return { x: s.x + Math.cos(s.yaw) * off, z: s.z - Math.sin(s.yaw) * off, yaw: s.yaw };
  }

  // Новый раунд: его строит тот, кто считает правила (в сетевой игре — хост, гостям уходит 'round').
  // fresh — это первый раунд новой игры.
  _round(fresh = false) {
    const duel = this.rule === 'duel';
    const seed = this.freshSeed();
    // примерно каждый третий раунд выпадает особенным (CFG.modChance)
    const mod = this.forceMod || (Math.random() < CFG.modChance ? CFG.mods[(Math.random() * CFG.mods.length) | 0].id : null);
    this._reset();
    this._map(seed, mod);
    // кто где появляется: в дуэли — на противоположных краях (каждую игру меняясь местами), иначе все рядом
    const ids = this.net ? [this.net.id, ...this.others.map((o) => o.id)] : [''];
    const swap = duel && (this.wins + this.losses) % 2 === 1;
    this.hpMul = this.rule === 'coop' ? 1 + (ids.length - 1) * CFG.coopHpPerPlayer : 1;
    const spawns = {};
    ids.forEach((id, i) => {
      const s = duel ? (i === (swap ? 1 : 0) ? this.world.spawn : this.world.spawn2) : this._spot(this.world.spawn, i, ids.length);
      spawns[id] = [r3(s.x), r3(s.z), r3(s.yaw)];
    });
    this._cast('round', {
      level: this.level, seed, mod, rule: this.rule, fresh, spawns, score: this.score,
      size: this.world.size, diff: this.diff.id, hp: this.hpMul,
    });
    const s = this._begin(spawns[ids[0]]);

    const kinds = duel ? [] : squad(this.level + 1, this.maxNpc, Math.random, (ids.length - 1) * CFG.coopExtraNpc);
    this.bossRound = kinds.some((k) => CFG.mobs[k].summon);
    this._spawnNpcs(kinds, s);
    this._castNpcs(this.npcs, true);
    this.heartMax = Math.round(rand(CFG.heartMaxOnMap[0], CFG.heartMaxOnMap[1]));
    this.dropT = CFG.duelDropFirst;
    this._intro();
  }

  // Начало раунда для меня: встать на место s = [x, z, yaw], сбросить то, что живёт один раунд.
  _begin(spot) {
    const s = this.spawnAt = { x: spot[0], z: spot[1], yaw: spot[2] };
    this.hooks.placePlayer?.(s.x, s.z, s.yaw);
    this.down = false;
    for (const o of this.others) o.down = false;
    if (this.lives <= 0) this.lives = 1;   // выбывший в кооперативе возвращается с одним сердечком
    if (this.perks.regen && this.lives < this.maxLives) this.lives++;
    this.armorLeft = this.perks.armor ? 1 : 0;
    this.skillCd = 0;
    this.skillUsed = false;
    this.graceT = 1.5;
    this.mode = 'play';
    this.time = 0;
    this.fx.flash(0x000000, 1);
    this.fx.popup(this.rule === 'duel' ? 'DUEL!' : `ROUND ${this.level + 1}`, this._ahead(5, 2.3), '#ffe14d', 1.5);
    // особенный раунд: что в нём не так — под номером раунда (надписи помельче всплывают медленнее
    // и крупную не догоняют)
    const M = this.modSpec;
    if (M) {
      this.fx.popup(M.name, this._ahead(5, 2.0), M.color, 1.1);
      this.fx.popup(M.note, this._ahead(5, 1.78), '#ffffff', 0.72);
    }
    this._lit = false;
    this.sfx.round();
    this.hooks.onRound?.();
    this._hud();
    return s;
  }

  // Кто особенный вышел на карту — надписи под номером раунда.
  _intro() {
    const boss = this.npcs.find((n) => n.spec.summon);
    const y = this.mod ? 1.15 : 1.5;   // под надписью о модификаторе раунда, если она есть
    if (boss) this.fx.popup(boss.spec.intro, this._ahead(5, y), '#ff5a6e', 1.3);
    const champ = this.npcs.some((n) => n.champ);
    if (champ) this.fx.popup('CHAMPION!', this._ahead(5, boss ? y - 0.6 : y), '#ffcf3a', 1.2);
    // снайпер и шаман: о них стоит знать заранее — одного ищут по лучу, другого бьют первым
    const rare = ['sniper', 'shaman'].filter((k) => this.npcs.some((n) => n.kind === k)).map((k) => CFG.mobs[k].name.toUpperCase());
    if (rare.length) this.fx.popup(rare.join(' · '), this._ahead(5, y - (boss ? 0.6 : 0) - (champ ? 0.55 : 0)), '#7dffc0', 0.95);
    this._hud();
  }

  // Хост: шаман лечит самого раненого из живых соседей в своём радиусе. true — было кого.
  support(shaman) {
    if (this.mode !== 'play') return false;
    const S = shaman.spec.support;
    let best = null, low = 1;
    for (const n of this.npcs) {
      if (n === shaman || !n.alive || n.hp >= n.maxHp || Math.hypot(n.x - shaman.x, n.z - shaman.z) > S.radius) continue;
      const k = n.hp / n.maxHp;
      if (k < low) { low = k; best = n; }
    }
    if (!best) return false;
    best.heal(S.heal);
    this._cast('sheal', { s: shaman.id, n: best.id, hp: best.hp });
    this._healFx(shaman, best);
    return true;
  }

  // Шаман лечит: рука вверх, зелёная дорожка от него к раненому, над тем — сердечко.
  _healFx(shaman, n) {
    const GREEN = 0x4dff9a;
    if (shaman) {
      shaman.castT = 0.6;
      const a = this._v.set(shaman.x, shaman.y + 1.5 * shaman.scale, shaman.z);
      const b = this._v3.set(n.x, n.y + 1.2 * n.scale, n.z);
      for (let i = 0; i <= 6; i++) this.fx.burst(this._v4.lerpVectors(a, b, i / 6), GREEN, 3, 0.9, 0.55);
      this.sfx.chant(this.arrows.volumeAt(a));
    }
    this.fx.burst(this._v3.set(n.x, n.y + 1.2 * n.scale, n.z), GREEN, 14, 2.4, 0.8);
    if (!this.unseen(n.x, n.z)) this.fx.popup('+♥', this._v.set(n.x, n.y + n.topY + 0.1, n.z), '#7dffc0', 1.1);
  }

  // Точка в d метрах перед местом появления, на высоте y.
  _ahead(d, y) {
    const s = this.spawnAt;
    return this._v.set(s.x - Math.sin(s.yaw) * d, y, s.z - Math.cos(s.yaw) * d);
  }

  // Враги появляются подальше от игрока и там, откуда его не видно.
  _spawnNpcs(kinds, spawn) {
    const eye = new THREE.Vector3(), from = new THREE.Vector3();
    if (spawn) eye.set(spawn.x, 1.6, spawn.z);
    const far = Math.min(15, this.world.size * 0.4);
    for (const kind of kinds) {
      const apart = (x, z) => this.npcs.every((n) => Math.hypot(n.x - x, n.z - z) > 3);
      let p = null;
      if (spawn) {
        p = this.world.randomFree((x, z) => Math.hypot(x - spawn.x, z - spawn.z) > far && apart(x, z)
          && !this.world.los(from.set(x, CFG.npcHeadY, z), eye))
          || this.world.randomFree((x, z) => Math.hypot(x - spawn.x, z - spawn.z) > far * 0.8 && apart(x, z));
      }
      p = p || this.world.randomFree(apart) || this.world.randomFree();
      this._addNpc(kind, p.x, p.z, Math.random() < CFG.championChance);
    }
  }

  // champ — чемпион (CFG.champion); боссу этот флаг не достаётся.
  // id и yaw задаются, когда врага создаёт гость по слову хоста.
  _addNpc(kind, x, z, champ = false, id = this.spawned++, yaw = Math.random() * Math.PI * 2) {
    const npc = new Npc(this, kind, id, x, z, yaw, champ);
    this.scene.add(npc.root);
    this.npcs.push(npc);
    return npc;
  }

  // Хост: рассказать гостям о новых врагах. intro — это состав раунда (а не подмога босса).
  _castNpcs(list, intro = false) {
    if (!this.net?.isHost) return;
    this._cast('npcs', { intro, list: list.map((n) => [n.id, n.kind, n.champ ? 1 : 0, r3(n.x), r3(n.z), r3(n.yaw)]) });
  }

  // Босс зовёт подмогу (кого и сколько — его spec.summon): если подручных меньше below, добирает
  // до этого числа (в пределах лимита карты). Возвращает true, если кто-то появился.
  summon(boss) {
    if (this.mode !== 'play') return false;
    const { kinds, below } = boss.spec.summon;
    const others = this.npcs.filter((n) => n.alive && n !== boss).length;
    const want = Math.min(below, this.maxNpc - 1) - others;
    if (others >= below || want <= 0) return false;
    const head = (boss.target || this.me)?.head;
    const added = [];
    for (let i = 0; i < want; i++) {
      const near = (x, z) => {
        const d = Math.hypot(x - boss.x, z - boss.z);
        return d > 2 && d < 8 && this.npcs.every((n) => Math.hypot(n.x - x, n.z - z) > 1.5)
          && (!head || Math.hypot(x - head.x, z - head.z) > 5);
      };
      const p = this.world.randomFree(near, 400) || this.world.randomFree((x, z) => Math.hypot(x - boss.x, z - boss.z) < 12);
      if (!p) continue;
      const n = this._addNpc(kinds[(Math.random() * kinds.length) | 0], p.x, p.z, Math.random() < CFG.championChance);
      added.push(n);
      // подмога сразу знает, где игрок
      if (head) n.alertTo(head.x, head.z);
    }
    this._castNpcs(added);
    this._backup(boss, added);
    return true;
  }

  // Подмога появилась: вспышки, надпись над боссом, звук.
  _backup(boss, added) {
    for (const n of added) this.fx.burst(this._v.set(n.x, 1, n.z), 0xb070ff, 26, 4, 1.1);
    if (boss) {
      this.fx.popup('BACKUP!', this._v.set(boss.x, boss.topY + 0.5, boss.z), '#c9a0ff', 1.3);
      this.sfx.summon(this.arrows.volumeAt(this._v.set(boss.x, 1.5, boss.z)));
    }
    this._hud();
  }

  // Модификатор этого раунда: запись из CFG.mods или null.
  get modSpec() {
    return (this.mod && CFG.mods.find((m) => m.id === this.mod)) || null;
  }

  _hud() {
    const M = this.modSpec;
    const d = {
      lives: this.lives, maxLives: this.maxLives, level: this.level + 1, enemies: this.alive, score: this.score,
      quiver: this.quiver.map((q) => ({ type: q.type, n: q.n })), sel: this.sel,
      boost: Math.ceil(this.speedT), rush: Math.ceil(this.rushT),
      slow: Math.ceil(this.slowT), blind: Math.ceil(this.blindT),
      might: this.mightBonus, swift: Math.round((this.swift * CFG.swiftStep + this.perk('speed')) * 100),
      room: this.net?.code ?? null,
      arrow: Math.round(this.perk('arrow') * 100), stealth: this.perk('stealth'), armor: this.armorLeft,
      shield: Math.ceil(this.shieldT), slowmo: Math.ceil(this.slowmoT), skill: this._skillHud(),
      // ночью — ещё и стою ли я на свету (тогда меня видно издалека)
      mod: M ? { name: M.id === 'night' && this._lit ? 'NIGHT · IN THE LIGHT' : M.name, color: M.color } : null,
      info: null, big: null,
    };
    if (this.rule === 'duel') {
      // вместо раунда и очков — счёт серии и сердечки противника
      const o = this.others[0];
      d.info = `Duel ${this.wins} : ${this.losses} · opponent`;
      d.big = o ? '♥'.repeat(Math.max(0, Math.round(o.lives))) || '—' : '—';
    }
    this.hud?.set(d);
  }

  // ------------------------------------------------------- особые стрелы и ускорение

  // Какой стрелой лук выстрелит сейчас: 'normal' или ключ CFG.arrowTypes.
  get arrowType() {
    return this.playing ? this.sel : 'normal';
  }

  // Выстрел: списывает одну особую стрелу (если на тетиве такая) и возвращает её вид.
  // Пачка кончилась — лук берёт то, что игрок выбирал сам, а если он не выбирал — последнюю подобранную.
  useArrow() {
    const type = this.arrowType;
    const pack = this.quiver.find((q) => q.type === type);
    if (!pack) return 'normal';
    if (--pack.n <= 0) {
      this.quiver.splice(this.quiver.indexOf(pack), 1);
      if (this.pref === type) this.pref = null;
      this.sel = this.pref ?? (this.quiver.length ? this.quiver[this.quiver.length - 1].type : 'normal');
    }
    this._hud();
    return type;
  }

  // Подобранная пачка сразу ложится на тетиву.
  _addArrows(type, n) {
    const i = this.quiver.findIndex((q) => q.type === type);
    const pack = i >= 0 ? this.quiver.splice(i, 1)[0] : { type, n: 0 };
    pack.n += n;
    this.quiver.push(pack);
    this.sel = type;
  }

  // Сменить стрелу на тетиве: по кругу — обычные, потом пачки в том порядке, в каком их подбирали
  // (dir = -1 — в обратную сторону). Выбор запоминается: так особые стрелы можно приберечь.
  // false — выбирать не из чего.
  cycleArrow(dir = 1) {
    if (!this.playing || !this.quiver.length) return false;
    const list = ['normal', ...this.quiver.map((q) => q.type)];
    const i = Math.max(0, list.indexOf(this.sel));
    this.sel = this.pref = list[(i + dir + list.length) % list.length];
    const pack = this.quiver.find((q) => q.type === this.sel);
    const spec = pack ? CFG.arrowTypes[this.sel] : CFG.normalArrow;
    this.sfx.click();
    if (this.me) {
      const at = this._front(this._v.copy(this.me.head));
      at.y -= 0.28;
      this.fx.popup(pack ? `${spec.name} ×${pack.n}` : spec.name, at, spec.color, 0.7);
    }
    this._hud();
    return true;
  }

  // Множитель скорости ходьбы игрока: постоянная прибавка (находки, карты, «Sprint») × рывок или ускорение
  // (что сильнее, вместе не складываются);
  // замороженный ледяной стрелой (дуэль) еле ходит.
  get speedMul() {
    if (!this.playing) return 1;
    const base = 1 + this.swift * CFG.swiftStep + this.perk('speed') + (this.sprintT > 0 ? this._sk('sprint').boost : 0);
    return base * (this.rushT > 0 ? CFG.rushBoost : this.speedT > 0 ? CFG.speedBoost : 1) * (this.slowT > 0 ? CFG.iceSlow : 1);
  }

  // Прибавка к урону стрел игрока от бонусов силы (и карты «Glass Cannon»).
  get mightBonus() {
    return this.might * CFG.mightStep + (this.perks.glass ? CFG.pacts.glass.damage : 0);
  }

  // Стрела выпущена. Свою — запомнить, сколько она снимет (нужно в дуэли), и показать остальным;
  // хост показывает гостям и стрелы врагов.
  // Своя стрела здесь же получает то, что дают карты: скорость, «Ghost Arrows» (обычная стрела проходит
  // сквозь стены) и «Volley» (вместе с ней веером уходят ещё несколько таких же).
  _arrowOut(a) {
    const mine = a.owner === 'player';
    if (mine) {
      if (!this._fan) a.vel.multiplyScalar(1 + this.perk('arrow'));   // стрелы веера копируют уже ускоренную
      a.pierce = !!this.perks.pierce && a.type === 'normal';
      a.dmg = 1 + (a.type === 'power' ? CFG.powerBonus : 0) + this.mightBonus;
    }
    if (this.net) {
      if (mine) this.net.send('shot', { p: xyz(a.pos), v: xyz(a.vel), t: a.type, d: a.dmg, ...(a.pierce && { x: 1 }) });
      else if (this.net.isHost && !a.owner?.isPlayer) this.net.send('nshot', { n: a.owner?.id ?? -1, p: xyz(a.pos), v: xyz(a.vel) });
    }
    if (mine && this.volley && !this._fan && this.mode === 'play') {
      const S = this._sk('volley'), UP = this._v5.set(0, 1, 0);
      this.volley = false;
      this._fan = true;
      for (let k = 1; k < S.arrows; k++) {
        const side = (k % 2 ? 1 : -1) * Math.ceil(k / 2);   // +1, −1, +2, −2…
        this.arrows.spawn(a.from, this._v4.copy(a.vel).applyAxisAngle(UP, (side * S.spread * Math.PI) / 180), 'player', a.type);
      }
      this._fan = false;
      this._hud();
    }
  }

  // Граната брошена: хост рассказывает гостям о гранатах врагов, каждый игрок — о своей.
  _grenadeOut(g) {
    if (!this.net) return;
    if (g.owner === 'player') {
      this.net.send('pgren', { p: xyz(g.pos), v: xyz(g.vel) });   // моя граната (навык): остальным — показать
      return;
    }
    if (g.owner?.isPlayer || !this.net.isHost) return;
    g.uid = ++this.uid;
    this.net.send('gren', { u: g.uid, n: g.owner?.id ?? -1, p: xyz(g.pos), v: xyz(g.vel) });
  }

  // --------------------------------------------------------------- мины

  // Летун npc сбрасывает мину под себя. Не над стеной, не рядом с другой миной и не на игрока.
  // Возвращает true, если мина сброшена.
  dropMine(npc) {
    if (this.mode !== 'play') return false;
    if (this.world.blockedAt(npc.x, npc.z) || this.world.topNear(npc.x, npc.z, 0.45) > 0) return false;
    for (const p of this._ctx.players) {
      if (p.alive && Math.hypot(npc.x - p.head.x, npc.z - p.head.z) < CFG.mineKeepOff) return false;
    }
    if (this.mines.near(npc.x, npc.z, CFG.mineGap)) return false;
    const m = this.mines.drop(npc.x, npc.y + 0.25, npc.z);
    if (!m) return false;
    npc.minesLeft--;
    m.uid = ++this.uid;
    this._cast('mine+', { u: m.uid, p: [r3(m.x), r3(m.y), r3(m.z)] });
    this.sfx.mineDrop(this.arrows.volumeAt(this._v.set(npc.x, npc.y, npc.z)));
    return true;
  }

  // Мина взрывается: на неё наступили, в неё попала стрела или её задело другим взрывом.
  _detonate(mine) {
    if (!mine.live) return;
    this.mines.remove(mine);
    this._boom(this._v5.set(mine.x, mine.y + 0.1, mine.z), 'mine', CFG.mineRadius, { m: mine.uid });
  }

  // Моя стрела попала в мину: в сетевой игре взрывает её хост.
  _hitMine(mine) {
    if (this.host) this._detonate(mine);
    else this._ask('mhit', { u: mine.uid });
  }

  // -------------------------------------------------------------- бочки

  // Бочка взрывается: в неё попала стрела или её задело другим взрывом (решает хост).
  _popBarrel(wall) {
    const b = this.barrels.byWall(wall);
    if (!b) return;
    const at = this._v5.set(b.mesh.position.x, 0.5, b.mesh.position.z);
    this._dropBarrel(b);
    this._boom(at, 'barrel', CFG.barrelRadius, { b: wall.id });
  }

  // Бочки больше нет: ни на вид, ни как препятствия; стрелы, торчавшие в ней, пропадают.
  _dropBarrel(b) {
    this.barrels.remove(b);
    this.world.removeWall(b.wall);
    this.arrows.pruneWalls();
  }

  // Стрела (моя или врага) попала в бочку: в сетевой игре взрывает её хост.
  _hitBarrel(wall) {
    if (this.host) this._popBarrel(wall);
    else this._ask('bhit', { w: wall.id });
  }

  // ------------------------------------------------------------- взрывы

  // Взрыв в точке point. owner — чей: враг (граната), 'mine', 'barrel', 'player' (моя взрывная стрела) или
  // другой игрок. В одиночной игре он происходит сразу. В сетевой все взрывы объявляет хост — тогда стены
  // у всех рушатся в одном порядке; гость о взрыве своей стрелы хоста просит.
  // ref — что взорвалось: { g: граната } | { m: мина } | { b: бочка }.
  // dmg — урон врагам, если взрыв — дело рук игрока (не задан — как у взрывной стрелы).
  _boom(point, owner, radius, ref = null, dmg = null) {
    if (!this.net) {
      this.grenades.blast(point, owner, radius, dmg);
      return;
    }
    if (!this.net.isHost) {
      this._ask('breq', { p: xyz(point), r: radius, d: dmg ?? CFG.explosiveDamage + this.mightBonus });
      return;
    }
    const o = owner === 'player' ? this.net.id : owner === 'mine' || owner === 'barrel' ? owner
      : owner?.isPlayer ? owner.id : owner?.id ?? -1;
    this.net.send('boom', { p: xyz(point), r: radius, o, ...ref });
    this.grenades.blast(point, owner, radius, dmg);
  }

  // ------------------------------------------------------------- добыча

  // Из убитого с небольшой вероятностью что-то выпадает (CFG.drops). У чемпиона шанс выше и добыча
  // разыгрывается несколько раз — вещи ложатся вокруг него. Если шансы с множителем в сумме больше
  // единицы, что-то выпадает наверняка, а доли вещей между собой остаются прежними.
  _drop(n) {
    if (this.mode !== 'play') return;
    const C = n.champ ? CFG.champion : null;
    const mul = (n.spec.drop || 1) * (C ? C.drop : 1) * (this.mod === 'loot' ? CFG.lootMul : 1);
    const rolls = C ? C.items[0] + Math.floor(Math.random() * (C.items[1] - C.items[0] + 1)) : 1;
    const a0 = Math.random() * Math.PI * 2;
    for (let k = 0, placed = 0; k < rolls; k++) {
      let r = Math.random() * Math.max(1 / mul, DROP_TOTAL);
      for (const d of CFG.drops) {
        if (r < d.chance) {
          // в сетевой игре у каждого свои пределы, и хост чужих не знает — выпадает всё
          if (this.net || !DROP_CAPS[d.id]?.(this)) {
            const a = a0 + placed * 2.2, off = rolls > 1 ? 0.8 : 0;
            this.spawnPickup(d.id, n.x + Math.cos(a) * off, n.z + Math.sin(a) * off);
            placed++;
          }
          break;
        }
        r -= d.chance;
      }
    }
  }

  // uid задан, когда вещь кладёт гость по слову хоста (место тогда уже точное).
  spawnPickup(id, x, z, uid = 0) {
    const at = uid ? { x, z } : this.world.nearestFree(x, z); // летун мог умереть над стеной
    const group = new THREE.Group();
    const model = dropModel(id);
    group.add(model);
    group.add(glow(DROP_COLOR[id], 1.5, 0, 0, 0, 0.55));
    group.position.set(at.x, 0.9, at.z);
    this.scene.add(group);
    const p = { id, uid: uid || ++this.uid, x: at.x, z: at.z, group, model, age: 0, lift: 0, taken: false, askT: 0 };
    this.pickups.push(p);
    this.fx.burst(group.position, DROP_COLOR[id], 14, 3, 0.8);
    this.sfx.drop(this.arrows.volumeAt(group.position));
    if (!uid) this._cast('pk+', { u: p.uid, id, x: r3(at.x), z: r3(at.z) });
    return p;
  }

  _removePickup(p) {
    p.taken = true;
    this.scene.remove(p.group);
    p.group.traverse((o) => { if (o.isSprite) o.material.dispose(); });
  }

  // Дошёл до вещи. В сетевой игре она достаётся тому, кого хост услышал первым.
  _take(p) {
    if (this.host) {
      this._cast('pk-', { u: p.uid, by: this.net?.id });
      this._collect(p);
    } else if (p.askT <= this.time) {
      p.askT = this.time + 0.5;
      this._ask('take', { u: p.uid });
    }
  }

  // Вещь подобрана. mine — мной (тогда она действует); quiet — никем: просто пропала.
  _collect(p, mine = true, quiet = false) {
    if (p.taken) return;
    this._removePickup(p);
    this.pickups.splice(this.pickups.indexOf(p), 1);
    this.fx.burst(p.group.position, DROP_COLOR[p.id], quiet ? 8 : 18, 3);
    if (!mine) {
      if (!quiet) this.sfx.pickup(this.arrows.volumeAt(p.group.position) * 0.7);
      return;
    }
    let text, color;
    const arrow = CFG.arrowTypes[p.id];
    if (arrow) {
      const n = arrow.count + this.perk('quiver');
      this._addArrows(p.id, n);
      text = `+${n} ${arrow.name}`;
      color = arrow.color;
    } else if (p.id === 'speed') {
      this.speedT = CFG.speedTime;
      text = 'SPEED UP!';
      color = '#fff04d';
    } else if (p.id === 'rush') {
      this.rushT = CFG.rushTime;
      text = 'RUSH!';
      color = '#ff8a2a';
    } else if (p.id === 'bolt') {
      // бить некого (карта уже зачищена) — молния подождёт следующего раунда
      if (this._lightning()) text = 'LIGHTNING!';
      else {
        this.boltsHeld++;
        text = 'LIGHTNING READY';
      }
      color = '#9fd8ff';
    } else if (p.id === 'might') {
      this.might = Math.min(CFG.mightCap, this.might + 1);
      text = `STRENGTH +${CFG.mightStep}`;
      color = '#ff5a4a';
    } else if (p.id === 'swift') {
      this.swift = Math.min(CFG.swiftCap, this.swift + 1);
      text = `SPEED +${Math.round(CFG.swiftStep * 100)}%`;
      color = '#6dff9a';
    } else {
      this.maxLives = Math.min(CFG.livesCap, this.maxLives + 1);
      this.lives = Math.min(this.maxLives, this.lives + 1);
      text = '+1 MAX ♥';
      color = '#ffd23d';
    }
    this.fx.popup(text, this._front(this._v.copy(p.group.position).setY(1.4)), color, 1.2);
    this.fx.flash(DROP_COLOR[p.id], 0.22);
    this.sfx.powerup();
    this.hooks.haptic?.(0.6, 140);
    this._hud();
  }

  // Место для надписи перед глазами игрока (а не под ногами); если игрока нет — точка at как есть.
  _front(at) {
    const pl = this.me;
    if (pl && pl.yaw !== undefined) at.set(pl.head.x - Math.sin(pl.yaw) * 1.6, pl.head.y - 0.15, pl.head.z - Math.cos(pl.yaw) * 1.6);
    return at;
  }

  // Молния. Против врагов — бьёт в случайного живого и снимает boltDamage сердечек; в дуэли — в противника.
  // false — бить некого. by — гость, подобравший молнию (на хосте): очки и вспышка — его.
  // target — в кого именно (навык «Thunder»); не задан — в случайного.
  _lightning(by = null, target = null) {
    if (this.mode !== 'play') return false;
    if (this.rule === 'duel') {
      const o = this.others.find((x) => x.alive);
      if (!o) return false;
      this._strike(o.head.x, 0, o.head.z, true);
      this.net.send('dzap', { to: o.id });
      return true;
    }
    const alive = this.npcs.filter((n) => n.alive);
    if (!alive.length) return false;
    if (!this.host) {
      this._ask('bolt', target ? { n: target.id } : null);
      return true;
    }
    const n = target?.alive ? target : alive[(Math.random() * alive.length) | 0];
    this._cast('zap', { p: [r3(n.x), r3(n.y), r3(n.z)], s: r3(n.scale), by });
    this._strike(n.x, n.y, n.z, !by, n.scale);
    // откуда прилетело, ему не понять — озирается на месте
    const killed = n.damage(CFG.boltDamage, n.x, n.z);
    const pts = killed ? this._killPts(n) : 0;
    this._hitDone(n, { d: CFG.boltDamage, pts, c: 2, by: by ?? this.net?.id ?? null }, killed);
    return true;
  }

  // Разряд в точку (x, y, z) — y у земли; flash — вспышка в глазах (у того, чья молния, и у того, в кого она).
  _strike(x, y, z, flash, scale = 1) {
    const at = this._v3.set(x, y + scale, z);
    this.bolt.strike(x, y, z);
    this.fx.burst(at, 0xbfe4ff, 30, 7, 1.1);
    if (flash) this.fx.flash(0xcfe8ff, 0.3);
    this.sfx.thunder(Math.min(1, this.arrows.volumeAt(at) * 2.2));
  }

  // Дуэль: вещи появляются сами. Не чаще раза в duelDropEvery секунд и пока на карте их меньше maxDrops
  // (одна, на огромной карте — две); что именно — тот же жребий, что и для добычи из врагов, плюс
  // обычное сердечко. Место случайное, но не под ногами у игроков.
  _duelDrops(dt) {
    // вещь, которую никто не взял, со временем пропадает — иначе займёт место насовсем
    const oldP = this.pickups.find((p) => p.age > CFG.duelDropLife);
    if (oldP) {
      this._cast('pk-', { u: oldP.uid, by: null });
      this._collect(oldP, false, true);
    }
    const oldH = this.hearts.find((h) => h.age > CFG.duelDropLife);
    if (oldH) {
      this._cast('ht-', { u: oldH.uid });
      this._removeHeart(oldH);
    }
    this.dropT -= dt;
    if (this.dropT > 0) return;
    // «двойная добыча»: вещи появляются вдвое чаще, и лежать их может вдвое больше
    const loot = this.mod === 'loot' ? CFG.lootMul : 1;
    this.dropT = rand(CFG.duelDropEvery[0], CFG.duelDropEvery[1]) / loot;
    if (this.pickups.length + this.hearts.length >= this.maxDrops * loot) return;
    const players = this._ctx.players;
    const free = (d) => (x, z) => players.every((p) => !p.alive || Math.hypot(x - p.head.x, z - p.head.z) > d)
      && this.pickups.every((p) => Math.hypot(p.x - x, p.z - z) > 8)
      && this.hearts.every((h) => Math.hypot(h.x - x, h.z - z) > 8);
    const at = this.world.randomFree(free(7)) || this.world.randomFree(free(3));
    if (!at) return;
    let r = Math.random() * (DROP_TOTAL + CFG.duelHeartWeight);
    for (const d of CFG.drops) {
      if (r < d.chance) {
        this.spawnPickup(d.id, at.x, at.z);
        return;
      }
      r -= d.chance;
    }
    this._spawnHeart(at);
  }

  // ----------------------------------------------------------- сердечки

  // Сердечко появляется после убийства врага (см. _afterKill) — подальше от игроков, врагов и других сердечек.
  // at и uid заданы, когда место уже выбрано (дуэль; гость — по слову хоста).
  _spawnHeart(at = null, uid = 0) {
    let p = at;
    if (!p) {
      const players = this._ctx.players.filter((q) => q.alive);
      if (!players.length) return null;
      p = this.world.randomFree((x, z) => players.every((q) => Math.hypot(x - q.head.x, z - q.head.z) > 6)
        && this.npcs.every((n) => Math.hypot(n.x - x, n.z - z) > 3)
        && this.hearts.every((h) => Math.hypot(h.x - x, h.z - z) > 8));
      if (!p) return null;
    }
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(heartGeometry, heartMat);
    mesh.scale.setScalar(0.55);
    group.add(mesh);
    group.add(glow(0xff5a7a, 1.3, 0, 0, 0, 0.5));
    group.position.set(p.x, 0.95, p.z);
    this.scene.add(group);
    const h = { uid: uid || ++this.uid, x: p.x, z: p.z, group, mesh, age: 0, taken: false, askT: 0 };
    this.hearts.push(h);
    if (this.mode === 'play') this.sfx.heartSpawn(this.arrows.volumeAt(group.position));
    if (!uid) this._cast('ht+', { u: h.uid, x: r3(p.x), z: r3(p.z) });
    return h;
  }

  _removeHeart(h) {
    if (h.taken) return false;
    h.taken = true;
    this.scene.remove(h.group);
    this.hearts.splice(this.hearts.indexOf(h), 1);
    this.fx.burst(h.group.position, 0xff5a7a, 16, 3);
    return true;
  }

  // who — кто взял: враг, другой игрок или null (я).
  takeHeart(h, who) {
    if (!this._removeHeart(h)) return;
    if (this.net?.isHost) {
      this.net.send('ht-', who ? (who.isPlayer ? { u: h.uid, by: who.id } : { u: h.uid, n: who.id }) : { u: h.uid, by: this.net.id });
    }
    if (who?.isPlayer) {
      this.sfx.pickup(this.arrows.volumeAt(h.group.position) * 0.7);
    } else if (who) {
      who.heal();
      this.fx.popup('+♥', this._v.set(who.x, who.y + who.topY + 0.1, who.z), '#ff7aa8', 1.1);
      this.sfx.pickup(this.arrows.volumeAt(h.group.position) * 0.7);
    } else {
      this.lives = Math.min(this.maxLives, this.lives + 1);
      this.fx.flash(0xff6a9a, 0.35);
      this.sfx.pickup(1);
      this.hooks.haptic?.(0.5, 120);
      this._hud();
    }
  }

  // Дошёл до сердечка (и оно мне нужно).
  _grabHeart(h) {
    if (this.host) {
      this.takeHeart(h, null);
    } else if (h.askT <= this.time) {
      h.askT = this.time + 0.5;
      this._ask('take', { h: h.uid });
    }
  }

  // ------------------------------------------------------- карты усилений

  // Сколько набрано из карт по строке name (0 — ничего).
  perk(name) { return this.perks[name] || 0; }

  // Выбор сделан, жду остальных игроков (сетевая игра).
  get waitingPick() { return !!this.net && this.mode === 'pick' && this.picked; }

  // Можно ли предложить карту: уникальные — только те, которых у игрока не было; навыки — те, которых
  // не было, и тот, что есть сейчас (его карта поднимает уровень, пока есть куда); то, что складывается, —
  // пока не упёрлось в предел.
  _cardOk(c) {
    if (c.skill && c.id === this.skill) return this.skillLv <= (CFG.skills[c.id].up?.length || 0);
    if (c.skill || c.unique) {
      if (this.had.has(c.id)) return false;
      if (c.id === 'glass') return this.maxLives - CFG.pacts.glass.hearts >= 2;
      if (c.id === 'giant') return this.maxLives < CFG.livesCap;
      return true;
    }
    if (c.id === 'dice') return !this.perks.gambler;
    if (c.perk) return this.perk(c.perk) + c.add <= CFG.perkCaps[c.perk] + 1e-9;
    if (c.id === 'bandage') return this.lives < this.maxLives;
    if (c.id === 'health') return this.maxLives < CFG.livesCap;
    if (c.id === 'might') return this.might < CFG.mightCap;
    return true;
  }

  // Числа навыка id на уровне lv: исходные, а поверх — запись этого уровня из up.
  _skillAt(id, lv) {
    const S = CFG.skills[id];
    return lv > 1 && S.up?.[lv - 2] ? { ...S, ...S.up[lv - 2] } : S;
  }

  // Числа навыка id: если он сейчас у игрока — на его уровне, иначе исходные.
  _sk(id) {
    return this._skillAt(id, id === this.skill ? this.skillLv : 1);
  }

  // Как навык зовётся на табличке: с уровнем, если он выше первого.
  _skillName() {
    return `${CFG.skills[this.skill].name}${this.skillLv > 1 ? ` ${'I'.repeat(this.skillLv)}` : ''}`;
  }

  // Карта — как её показать: { name, desc, rarity, tag, cost, note }. tag — ярлык над названием:
  // навык, улучшение навыка или карта с ценой; cost — расплата (красной строкой).
  cardView(c) {
    const up = c.skill && c.id === this.skill;
    return {
      name: c.name, rarity: c.rarity, cost: c.cost || '', note: this.cardNote(c),
      desc: typeof c.desc === 'function' ? c.desc(this._skillAt(c.id, up ? this.skillLv + 1 : 1)) : c.desc,
      tag: up ? 'SKILL UPGRADE' : c.skill ? 'ACTIVE SKILL' : c.pact ? 'PACT' : '',
    };
  }

  // Всё, что набрано из карт, — коротко: [{ text, color }]. Навык, потом то, что складывается
  // (скорость, стрелы, заметность, сила), потом остальные карты по названиям (расходники не в счёт).
  build() {
    const out = [], white = '#e8ecf2';
    if (this.skill) out.push({ text: `◆ ${this._skillName()}`, color: '#9fe8ff' });
    const speed = Math.round(this.perk('speed') * 100), arrow = Math.round(this.perk('arrow') * 100), st = this.perk('stealth');
    if (speed) out.push({ text: `Speed ${speed > 0 ? '+' : '−'}${Math.abs(speed)}%`, color: white });
    if (arrow) out.push({ text: `Arrow +${arrow}%`, color: white });
    if (st) out.push({ text: `Visibility ${st > 0 ? '−' : '+'}${Math.abs(st)}`, color: white });
    const count = new Map();
    for (const id of this.cards) {
      const c = cardById(id);
      if (!c || c.skill || c.arrows || c.id === 'bandage' || c.id === 'dice' || ['speed', 'arrow', 'stealth'].includes(c.perk)) continue;
      count.set(c, (count.get(c) || 0) + 1);
    }
    for (const [c, n] of count) out.push({ text: n > 1 ? `${c.name} ×${n}` : c.name, color: CFG.rarities[c.rarity].color });
    return out;
  }

  // Строка внизу карты: что у игрока уже есть по этой части.
  cardNote(c) {
    if (c.skill && c.id === this.skill) return `Level ${this.skillLv} → ${this.skillLv + 1}`;
    if (c.skill) return this.skill ? `Replaces ${this._skillName()}` : '';
    if (c.unique) return 'One of a kind';
    const v = c.perk ? this.perk(c.perk) : 0;
    if (!v) return '';
    if (c.perk === 'speed' || c.perk === 'arrow') return `You have +${Math.round(v * 100)}%`;
    return c.perk === 'stealth' ? `Visibility now ${v > 0 ? '−' : '+'}${Math.abs(v)}` : `You have ×${v}`;
  }

  // Сколько карт предлагается на выбор («Wide Hand» добавляет).
  get cardCount() {
    return CFG.cardChoices + (this.perks.gambler ? CFG.pacts.gambler.choices : 0);
  }

  // Что даёт отказ от карты: сердечко ('heart'), а если здоровье полное — очки (число).
  get skipReward() {
    return this.lives < this.maxLives ? 'heart' : this._pts(CFG.cardSkipScore * (this.level + 1));
  }

  // Перебросить предложенный набор: новые карты вместо этих (тех же по возможности не будет). true — переброшен.
  reroll() {
    if (this.mode !== 'pick' || !this.offer || this.rerolls <= 0) return false;
    const old = new Set(this.offer), ok = (c) => this._cardOk(c);
    const min = this._offerBoss ? CFG.cardBossMin : RARITIES[0];
    let cards = deal(this.cardCount, (c) => ok(c) && !old.has(c), this.perk('luck'), min);
    if (cards.length < this.offer.length) cards = deal(this.cardCount, ok, this.perk('luck'), min);
    if (!cards.length) return false;
    this.rerolls--;
    this.offer = cards;
    this.sfx.cards();
    this.hooks.onCards?.();
    return true;
  }

  // Отказаться от карты: вместо неё — сердечко или очки (см. skipReward). true — отказ принят.
  skipCard() {
    if (this.mode !== 'pick' || !this.offer) return false;
    const reward = this.skipReward;
    this.offer = null;
    let text = '+♥';
    if (reward === 'heart') {
      this._mend();
    } else {
      // очки общие, их считает хост: гость сообщит ему вместе с «выбрал»
      if (this.host) this.score += reward;
      text = `+${reward}`;
    }
    if (this.me) this.fx.popup(text, this._front(this._v.copy(this.me.head)), reward === 'heart' ? '#ff7aa8' : '#ffffff', 1.15);
    this.sfx.pickup(1);
    this._hud();
    this._picked(reward === 'heart' ? 0 : reward);
    return true;
  }

  // Хост (или одиночная игра): карта зачищена, добыча роздана — все выбирают карту.
  _deal() {
    for (const o of this.others) o.picked = false;
    this._cast('cards', { b: this.bossRound ? 1 : 0 });
    this._offer(this.bossRound);
  }

  // Мой набор карт на выбор. boss — в раунде был босс: карты получше (CFG.cardBossMin).
  // Того, кто смотрит заставку, выбирать не зовут.
  _offer(boss = false) {
    this.mode = 'pick';
    this.picked = false;
    this.pickT = this.net ? CFG.cardTime : Infinity;
    this._offerBoss = boss;
    const here = this.me?.present !== false;
    const cards = here ? deal(this.cardCount, (c) => this._cardOk(c), this.perk('luck'), boss ? CFG.cardBossMin : RARITIES[0]) : [];
    if (!cards.length) {
      this._picked();
      return;
    }
    this.offer = cards;
    this.sfx.cards();
    this.hooks.onCards?.();
  }

  // Игрок выбрал карту № i из предложенных. true — взята.
  pick(i) {
    const card = this.mode === 'pick' && this.offer?.[i];
    if (!card) return false;
    this.offer = null;
    this._applyCard(card);
    this._picked();
    return true;
  }

  // pts — очки за отказ от карты (гость просит хоста их начислить).
  _picked(pts = 0) {
    this.picked = true;
    // хосту заодно — моя заметность: врагов считает он
    if (this.host) this._checkPicked();
    else this._ask('picked', { st: this.perk('stealth'), ...(pts && { pts }) });
    this.hooks.onCards?.();
  }

  // Хост: все, кто на карте, выбрали — после короткой паузы следующий раунд.
  _checkPicked() {
    if (this.mode !== 'pick' || !this.host) return;
    if (this.picked && this.others.every((o) => !o.present || o.picked)) this.pickT = Math.min(this.pickT, CFG.cardAfter);
  }

  // Хост: следующий раунд. Кто не успел выбрать, получает карту сам.
  _next() {
    this._autoPick();
    this.level++;
    this._round();
  }

  // Время на выбор вышло: берётся самая редкая из предложенных карт.
  _autoPick() {
    if (!this.offer) return;
    const card = this.offer.reduce((a, b) => (RARITIES.indexOf(b.rarity) > RARITIES.indexOf(a.rarity) ? b : a));
    this.offer = null;
    this._applyCard(card);
    if (!this.host) this._ask('picked', { st: this.perk('stealth') });
  }

  // Карта взята: что она даёт (виды карт — в cards.js).
  _applyCard(c) {
    const P = this.perks;
    this.cards.push(c.id);
    if (c.skill && c.id === this.skill) {
      // карта навыка, который уже есть, поднимает его на уровень; перезарядка заодно сбрасывается
      this.skillLv++;
      this.skillCd = 0;
    } else if (c.skill) {
      // навык у игрока один: новый заменяет прежний
      this.had.add(c.id);
      this.skill = c.id;
      this.skillLv = 1;
      this.skillCd = 0;
      this.skillUsed = false;
      this.sprintT = this.shieldT = this.revealT = 0;
      this.volley = false;
    } else if (c.unique) {
      this.had.add(c.id);
      P[c.id] = 1;
      // карты с ценой: и то, что дают, и то, чем за это платят
      const T = CFG.pacts[c.id];
      if (c.id === 'glass') {
        this.maxLives = Math.max(1, this.maxLives - T.hearts);
        this.lives = Math.min(this.lives, this.maxLives);
      } else if (c.id === 'giant') {
        const add = Math.min(T.hearts, CFG.livesCap - this.maxLives);
        this.maxLives += add;
        this.lives += add;
        P.speed = this.perk('speed') - T.speed;
      } else if (c.id === 'warcry') {
        P.arrow = this.perk('arrow') + T.arrow;
        P.stealth = this.perk('stealth') - T.stealth;
      } else if (c.id === 'heavy') {
        P.quiver = this.perk('quiver') + T.quiver;
        P.speed = this.perk('speed') - T.speed;
      } else if (c.id === 'gambler') {
        this.rerolls = 0;
      }
    } else if (c.id === 'dice') {
      this.rerolls++;
    } else if (c.perk) {
      P[c.perk] = Math.min(CFG.perkCaps[c.perk], this.perk(c.perk) + c.add);
    } else if (c.arrows) {
      this._addArrows(c.arrows[0], c.arrows[1] + this.perk('quiver'));
    } else if (c.id === 'bandage') {
      this._mend();
    } else if (c.id === 'health') {
      this.maxLives = Math.min(CFG.livesCap, this.maxLives + 1);
      this.lives = Math.min(this.maxLives, this.lives + 1);
    } else if (c.id === 'might') {
      this.might = Math.min(CFG.mightCap, this.might + 1);
    }
    const color = CFG.rarities[c.rarity].color;
    if (this.me) this.fx.popup(c.name.toUpperCase(), this._front(this._v.copy(this.me.head)), color, 1.15);
    this.fx.flash(color, 0.25);
    this.sfx.powerup();
    this.hooks.haptic?.(0.6, 140);
    this._hud();
  }

  // Сердечко между раундами (бинт, отказ от карты). Выбывший в кооперативе и так вернётся с одним —
  // ему оно достаётся сверх того.
  _mend() {
    this.lives = Math.min(this.maxLives, Math.max(this.lives, this.down ? 1 : 0) + 1);
  }

  // Моё убийство: «Trophy Hunter» за каждое vampireKills-е возвращает сердечко.
  _myKill() {
    this.myKills++;
    if (!this.perks.vampire || this.myKills % CFG.vampireKills || this.lives <= 0 || this.lives >= this.maxLives) return;
    this.lives++;
    if (this.me) this.fx.popup('+♥', this._front(this._v.copy(this.me.head)), '#ff7aa8', 1.1);
    this.sfx.pickup(0.8);
    this._hud();
  }

  // ------------------------------------------------------- активный навык

  // Числа моего навыка на его нынешнем уровне (или null).
  get skillSpec() { return this.skill ? this._sk(this.skill) : null; }

  // Навык можно применить прямо сейчас.
  get skillReady() {
    const S = this.skillSpec;
    return !!S && this.mode === 'play' && !!this.me?.alive && (S.once ? !this.skillUsed : this.skillCd <= 0);
  }

  // Что показать о навыке на табличке: { name, state, ready, on } или null.
  _skillHud() {
    const S = this.skillSpec;
    if (!S) return null;
    const left = { sprint: this.sprintT, shield: this.shieldT, reveal: this.revealT }[this.skill] || 0;
    const name = this._skillName();
    let state = 'READY';
    if (left > 0) state = `${Math.ceil(left)}s`;
    else if (this.skill === 'volley' && this.volley) state = 'ARMED';
    else if (S.once) state = this.skillUsed ? 'USED' : 'READY';
    else if (this.skillCd > 0) state = `${Math.ceil(this.skillCd)}s`;
    const on = left > 0 || state === 'ARMED';
    return { name, state, ready: state === 'READY', on };
  }

  // Применить навык. dir — куда смотрит игрок (единичный вектор); target — враг, в которого пришёлся
  // удар рукой в шлеме (на экране бьют того, кто перед глазами). true — сработал.
  useSkill(dir, target = null) {
    if (!this.skillReady) return false;
    const id = this.skill, S = this.skillSpec, h = this.me.head;
    let say = true;
    switch (id) {
      case 'sprint': this.sprintT = S.time; break;
      case 'shield': this.shieldT = S.time; break;
      case 'reveal': this.revealT = S.time; break;
      case 'volley': this.volley = true; break;
      case 'jump':
        if (this.jumpY > 0) return false;
        this.jumpV = S.speed;
        this.jumpY = 1e-3;
        say = false;
        break;
      case 'punch': {
        const n = target?.alive ? target : this._punchTarget(dir);
        if (!n) return false;
        this._punch(n);
        say = false;
        break;
      }
      case 'blink':
        if (!this._blink()) return false;
        say = false;   // игрок уже в другом месте: надпись осталась бы на старом
        break;
      case 'slowmo': this._slowmo(S.time); break;
      case 'grenade': {
        const at = this._v.set(h.x + dir.x * 0.45, h.y - 0.12 + dir.y * 0.45, h.z + dir.z * 0.45);
        const vel = this._v2.copy(dir).multiplyScalar(S.speed);
        vel.y += S.lift;
        this.grenades.spawn(at, vel, 'player');
        this.sfx.toss(1);
        break;
      }
      case 'bolt':
        if (!this._lightning(null, this._aimed(dir, S.aim))) return false;
        break;
      case 'nova': this._nova(h.x, h.z, S.radius, true); break;
      default: return false;
    }
    if (S.once) this.skillUsed = true;
    else this.skillCd = S.cooldown;
    if (say) this.fx.popup(this._skillName(), this._front(this._v.copy(h)), '#9fe8ff', 0.95);
    if (id !== 'punch' && id !== 'bolt' && id !== 'grenade') this.sfx.skill();
    this._hud();
    return true;
  }

  // Таймеры навыка и того, что он включил; прыжок; сфера щита; сердечки врагов сквозь стены.
  _skills(dt, player) {
    const sum = () => Math.ceil(this.skillCd) + Math.ceil(this.sprintT) + Math.ceil(this.shieldT) + Math.ceil(this.revealT) + Math.ceil(this.slowmoT);
    const before = sum();
    if (this.mode === 'play') this.skillCd = Math.max(0, this.skillCd - dt);
    this.sprintT = Math.max(0, this.sprintT - dt);
    this.shieldT = Math.max(0, this.shieldT - dt);
    this.revealT = Math.max(0, this.revealT - dt);
    this.slowmoT = Math.max(0, this.slowmoT - dt);
    if (sum() !== before) this._hud();

    if (this.jumpY > 0) {
      this.jumpV -= CFG.gravity * dt;
      this.jumpY = Math.max(0, this.jumpY + this.jumpV * dt);
    }

    const b = this.bubble;
    b.visible = this.shieldT > 0;
    if (b.visible) {
      b.position.copy(player.head);
      b.material.opacity = Math.min(1, this.shieldT / 0.4) * (0.2 + Math.sin(this.time * 9) * 0.05);   // под конец гаснет
    }

    // «Eagle Eye»: сердечки врагов видны сквозь стены, и чем враг дальше, тем они крупнее
    const reveal = this.revealT > 0;
    if (reveal || this._revealed) {
      for (const n of this.npcs) {
        if (n.alive) n.reveal(reveal ? clamp(Math.hypot(n.x - player.head.x, n.z - player.head.z) / 7, 1, 6) : 0);
      }
      this._revealed = reveal;
    }
  }

  // Враг, на которого игрок смотрит: ближайший к направлению dir в пределах maxDeg градусов, или null.
  _aimed(dir, maxDeg) {
    const h = this.me.head;
    let best = null, bc = Math.cos((maxDeg * Math.PI) / 180);
    for (const n of this.npcs) {
      if (!n.alive) continue;
      const c = this._v.set(n.x - h.x, n.y + n.scale - h.y, n.z - h.z).normalize().dot(dir);
      if (c > bc) { bc = c; best = n; }
    }
    return best;
  }

  // Кого достанет удар рукой: ближайший враг перед игроком (в секторе arc) не дальше reach и не за стеной.
  _punchTarget(dir) {
    const S = this._sk('punch'), h = this.me.head;
    const len = Math.hypot(dir.x, dir.z) || 1, cos = Math.cos((S.arc * Math.PI) / 360);
    let best = null, bd = Infinity;
    for (const n of this.npcs) {
      if (!n.alive) continue;
      const dx = n.x - h.x, dz = n.z - h.z, d = Math.hypot(dx, dz);
      if (d >= bd || d > S.reach + n.bodyR) continue;
      if (d > 0.3 && (dx * dir.x + dz * dir.z) / (d * len) < cos) continue;
      if (!this.world.los(h, this._v.set(n.x, n.y + n.scale, n.z)) && !this.world.los(h, this._v.set(n.x, n.y + n.headY, n.z))) continue;
      best = n;
      bd = d;
    }
    return best;
  }

  // Удар рукой по врагу n: урон и отбрасывание от игрока (считает хост).
  _punch(n) {
    const S = this._sk('punch'), h = this.me.head;
    const dx = n.x - h.x, dz = n.z - h.z, d = Math.hypot(dx, dz) || 1;
    const k = [r3((dx / d) * S.push), r3((dz / d) * S.push)], dmg = S.damage + this.mightBonus;
    this.fx.burst(this._v3.set(n.x, n.y + n.scale * 1.1, n.z), 0xffe9c0, 16, 4.5, 0.9);
    this.sfx.punch();
    this.hooks.haptic?.(1, 120);
    if (this.host) this._npcHit(n, dmg, false, h, this.net?.id ?? null, '', { k });
    else this._ask('hit', { n: n.id, d: dmg, h: 0, x: r3(h.x), z: r3(h.z), e: '', k });
  }

  // Телепорт в случайное место: подальше от врагов и по возможности туда, где они меня не видят.
  _blink() {
    const S = CFG.skills.blink, h = this.me.head, w = this.world;
    const foes = this.npcs.filter((n) => n.alive);
    const eye = this._v, at = this._v2;
    const ok = (keep, hidden) => (x, z) => Math.hypot(x - h.x, z - h.z) > 6
      && foes.every((n) => Math.hypot(n.x - x, n.z - z) > keep
        && !(hidden && w.los(eye.set(n.x, n.y + n.headY, n.z), at.set(x, 1.5, z))));
    const p = w.randomFree(ok(S.keepOff, true), 300) || w.randomFree(ok(S.keepOff, false)) || w.randomFree(ok(3, false));
    if (!p) return false;
    this.fx.burst(this._v3.set(h.x, 1, h.z), 0xb48cff, 26, 4, 1);
    this.hooks.placePlayer?.(p.x, p.z, this.me.yaw);
    this.fx.burst(this._v3.set(p.x, 1, p.z), 0xb48cff, 26, 4, 1);
    this.fx.flash(0xb48cff, 0.5);
    return true;
  }

  // Замедление времени на t секунд — одно на всех: включает его хост (гость просит), действует у каждого.
  _slowmo(t) {
    if (!this.host) {
      this._ask('skill', { id: 'slowmo', t });
      return;
    }
    this._cast('slow', { t });
    this._slow(t);
  }

  _slow(t) {
    this.slowmoT = t;
    this.fx.flash(0x5ab4ff, 0.3);
    this._hud();
  }

  // Ледяная волна радиуса R вокруг точки (x, z): все враги рядом заморожены (считает хост). show — она моя: показать.
  _nova(x, z, R, show = false) {
    if (show) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        this.fx.burst(this._v3.set(x + Math.cos(a) * R * 0.45, 0.8, z + Math.sin(a) * R * 0.45), 0xcfefff, 7, 5, 0.9);
      }
      this.fx.flash(0x9fd8ff, 0.4);
    }
    if (!this.host) {
      this._ask('skill', { id: 'nova', x: r3(x), z: r3(z), r: R });
      return;
    }
    for (const n of this.npcs) {
      if (n.alive && Math.hypot(n.x - x, n.z - z) < R + n.bodyR) n.afflict('ice');
    }
  }

  // ------------------------------------------------------------- попадания

  // Доля отрезка a→b до тела игрока с головой в точке h (голова + туловище под ней) или Infinity.
  // Заодно запоминает в _inHead, во что отрезок упёрся раньше: в голову или в туловище.
  _bodySegment(h, a, b) {
    const th = segSphere(a, b, h.x, h.y, h.z, 0.14);
    const tb = segCylinderY(a, b, h.x, h.z, 0.2, Math.max(0.3, h.y - 0.12), 0.2);
    this._inHead = th <= tb;
    return Math.min(th, tb);
  }

  // То же — до меня.
  _playerSegment(a, b) {
    const p = this.me;
    if (this.mode !== 'play' || !p?.alive) return Infinity;
    return this._bodySegment(p.head, a, b);
  }

  // Доля отрезка a→b до ближайшего живого врага или Infinity (граната игрока взрывается, врезавшись в него).
  _npcSegment(a, b) {
    let t = Infinity;
    for (const n of this.npcs) {
      if (!n.alive) continue;
      t = Math.min(t, segSphere(a, b, n.x, n.y + n.headY, n.z, n.headR), segCylinderY(a, b, n.x, n.z, n.y + 0.05, n.y + n.bodyTop, n.bodyR));
    }
    return t;
  }

  // …и до любого из игроков (граната взрывается, врезавшись в кого угодно).
  _anySegment(a, b) {
    let t = this._playerSegment(a, b);
    for (const o of this.others) if (o.alive) t = Math.min(t, this._bodySegment(o.head, a, b));
    return t;
  }

  // Во что попал отрезок полёта стрелы. owner — чья стрела: 'player' (моя), другого игрока или врага.
  // Стрела останавливается обо всё, во что могла попасть, но засчитывает попадание только тот, кому
  // положено: по врагу и мине — тот, кто стрелял; по игроку — сам этот игрок (см. _onHit).
  _hitTest(a, b, owner) {
    let best = Infinity, target = null, head = false;
    const mine = owner === 'player', human = mine || !!owner?.isPlayer;
    if (human) {
      for (const n of this.npcs) {
        if (!n.alive) continue;
        const th = segSphere(a, b, n.x, n.y + n.headY, n.z, n.headR);
        const tb = segCylinderY(a, b, n.x, n.z, n.y + 0.05, n.y + n.bodyTop, n.bodyR);
        const t = Math.min(th, tb);
        if (t < best) { best = t; target = n; head = th <= tb; }
      }
      // мину можно подорвать стрелой
      const m = mine && this.mines.segment(a, b);
      if (m && m.t < best) { best = m.t; target = m.mine; head = false; }
    }
    for (const o of this.others) {
      if (o === owner || !o.alive) continue;
      const t = this._bodySegment(o.head, a, b);
      if (t < best) { best = t; target = o; head = false; }
    }
    if (!mine && this.graceT <= 0) {
      const t = this._playerSegment(a, b);
      if (t < best) { best = t; target = 'player'; head = this._inHead; }
    }
    return best <= 1 ? { t: best, target, head } : null;
  }

  _onHit(hit, arrow, point) {
    const mine = arrow.owner === 'player';
    if (hit.target === 'player') {
      // в меня: стрела врага или другого игрока
      if (arrow.owner?.isPlayer) this._shotBy(arrow.owner, arrow.dmg, hit.head, arrow.type);
      else this._playerHit(arrow.owner?.spec?.snipe?.damage ?? 1);   // стрела снайпера бьёт сильнее
      return null;
    }
    if (hit.target.isPlayer) {
      // в другого игрока: стрела гаснет; попала ли она, решит он сам (и сообщит: 'phit')
      this.fx.burst(point, 0xb01818, 8, 2.6, 0.6);
      if (mine && arrow.type === 'explosive') this._boom(this._v3.copy(point), 'player', CFG.explosiveRadius);
      return null;
    }
    if (hit.target.isMine) {
      this._hitMine(hit.target);
      if (arrow.type === 'explosive') this._boom(this._v3.copy(point), 'player', CFG.explosiveRadius);
      return null;
    }
    const n = hit.target;
    this.fx.burst(point, 0xb01818, hit.head ? 20 : 10, 3.2, 0.7);
    // чужая стрела во враге просто торчит: урон считает тот, кто стрелял
    if (!mine) return arrow.type === 'explosive' ? null : n.body;

    // раунд «только в голову»: стрела в тело урона не наносит (но ослепляющая и ледяная своё дело делают).
    // То же бывает с картой «Marksman's Vow»: в голову она прибавляет, в тело — отнимает, хоть до нуля.
    const vow = this.perks.vow ? CFG.pacts.vow : null;
    const effect = effectOf(arrow.type);
    let dmg = 0;
    if (hit.head) dmg = CFG.headDamage + this.perk('head') + (vow ? vow.head : 0) + this.mightBonus;
    else if (this.mod !== 'headshots') dmg = Math.max(0, CFG.bodyDamage - (vow ? vow.body : 0) + this.mightBonus);
    if (arrow.type === 'power' && dmg > 0) dmg += CFG.powerBonus;
    const none = dmg <= 0;
    this.hooks.haptic?.(hit.head ? 0.9 : 0.5, hit.head ? 140 : 70);
    if (none) {
      this.sfx.thunk(0.9);
      this._stack(this._v.set(n.x, n.y + n.topY, n.z), [['HEAD ONLY', '#aab4c0', 0.9], ...effectRow(effect)]);
    } else if (hit.head) this.sfx.headshot();
    else this.sfx.hit();
    const quiet = this.perks.silent ? { q: 1 } : null;   // «Silent Arrows»
    if (this.host) this._npcHit(n, dmg, hit.head, arrow.from, this.net?.id ?? null, effect, quiet);
    else this._ask('hit', { n: n.id, d: dmg, h: hit.head ? 1 : 0, x: r3(arrow.from.x), z: r3(arrow.from.z), e: effect, ...quiet });
    if (arrow.type === 'explosive') {
      // взрывная стрела в теле не остаётся
      this._boom(this._v3.copy(point), 'player', CFG.explosiveRadius);
      return null;
    }
    return n.body;
  }

  // Стрела игрока попала во врага n (считает хост; в одиночной игре — сразу): урон, очки, надписи.
  // Очки зависят от того, с какого расстояния стреляли (from) и успел ли враг заметить игрока.
  // by — чья стрела (в сетевой игре); effect — что она делает с целью сверх урона: 'blind' | 'ice' | ''.
  // dmg === 0 — стрела урона не нанесла (раунд «только в голову»): враг лишь идёт проверять, откуда стреляли.
  // extra: { q: 1 } — стрела бесшумная: откуда она, врагу не понять — озирается на месте;
  //        { k: [x, z] } — удар рукой: враг отлетает на этот вектор.
  _npcHit(n, dmg, head, from, by = null, effect = '', extra = null) {
    const src = extra?.q ? n : from;
    if (dmg <= 0) {
      n.afflict(effect);
      n.alertTo(src.x, src.z);
      return;
    }
    const far = this._farMul(n, from);
    const stealth = n.unaware;
    const killed = n.damage(dmg, src.x, src.z);
    if (!killed) n.afflict(effect);
    if (!killed && extra?.k) n.knock(extra.k[0], extra.k[1], CFG.skills.punch.stun);
    let pts = head ? this._gain(CFG.scoreHeadshot * far) : 0;
    if (killed) pts += this._killPts(n, far, stealth);
    this._hitDone(n, {
      d: dmg, h: head ? 1 : 0, pts, far: far >= CFG.scoreLongShot ? 1 : 0, st: killed && stealth ? 1 : 0, c: 0, by,
      e: !killed && EFFECTS[effect] ? EFFECTS[effect][2] : 0,
    }, killed);
  }

  // Итог попадания по врагу n: рассказать гостям, показать надписи и — если он убит — всё, что из этого следует.
  // res: d — урон, h — в голову, pts — очки, far — дальний выстрел, st — исподтишка,
  //      c — чем: 0 стрела, 1 взрыв, 2 молния; by — кто; e — след особой стрелы (номер из EFFECTS).
  _hitDone(n, res, killed) {
    res.n = n.id;
    res.hp = n.hp;
    res.sc = this.score;
    this._cast('nhit', res);
    this._hitRows(n, res);
    if (killed && (this.net ? res.by === this.net.id : true)) this._myKill();
    if (killed) this._afterKill(n);
    this._hud();
  }

  // Надписи над врагом после попадания (res — как в _hitDone).
  _hitRows(n, r) {
    const killed = r.hp <= 0;
    const color = r.c === 1 ? '#ffb060' : r.c === 2 ? '#9fd8ff' : '#ffffff';
    const rows = [r.h ? ['HEADSHOT!', '#ffe14d', 1.2] : [killed ? 'KILL' : `−${r.d}`, color, r.c === 2 ? 1.1 : 1]];
    if (r.pts) rows.push([`+${r.pts}`, '#ffffff', 0.85]);
    if (r.pts && r.far) rows.push(['LONG SHOT', '#7de0ff', 0.75]);
    if (killed && r.st) rows.push(['STEALTH', '#b9a0ff', 0.75]);
    if (r.e) rows.push(...effectRow(r.e));
    this._stack(this._v.set(n.x, n.y + n.topY, n.z), rows);
  }

  // Начисляет очки с множителем уровня сложности (округляя до 5). Возвращает, сколько начислено.
  _gain(points) {
    const pts = this._pts(points);
    this.score += pts;
    return pts;
  }

  // Сколько очков выйдет из points с множителем уровня сложности.
  _pts(points) {
    return Math.max(5, Math.round((points * this.diff.score) / 5) * 5);
  }

  // Множитель очков за дальность выстрела из точки from по врагу n. Босс — слишком крупная мишень: ему всегда 1.
  _farMul(n, from) {
    return n.spec.summon ? 1 : distScore(Math.hypot(n.x - from.x, n.z - from.z));
  }

  // Надписи столбиком над точкой pos, первая — сверху: rows = [[текст, цвет, размер], …].
  // Шаг между строками — как высота надписи в Fx.popup: растёт с расстоянием до глаз.
  _stack(pos, rows) {
    const head = this.me?.head;
    const step = clamp((head ? head.distanceTo(pos) : 10) * 0.065, 0.22, 2.4) * 0.8;
    const at = this._v4;
    rows.forEach(([text, color, size = 1], i) => this.fx.popup(text, at.copy(pos).setY(pos.y - i * step), color, size));
  }

  // Очки за убитого. far — множитель за дальность выстрела, stealth — враг не успел заметить игрока.
  _killPts(n, far = 1, stealth = false) {
    this.kills++;
    return this._gain(n.score * far * (stealth ? CFG.scoreStealth : 1));
  }

  // Враг убит: добыча, может быть сердечко и, если он был последним, конец раунда.
  _afterKill(n) {
    this._drop(n);
    if (this.mode !== 'play') return;
    if (this.alive === 0) {
      this.mode = 'cleared';
      this.timer = CFG.roundPause;
      this._gain(CFG.scoreRound * (this.level + 1));
      this._cast('clear', { sc: this.score, x: r3(n.x), z: r3(n.z) });
      this._cleared(n.x, n.z);
    } else if (this.hearts.length < this.heartMax && Math.random() < CFG.heartOnKill) {
      this._spawnHeart();
    }
  }

  // Карта зачищена; (x, z) — где упал последний враг.
  _cleared(x, z) {
    this.sfx.win();
    const p = this.me?.head;
    if (p) this.fx.popup('AREA CLEAR', this._v.set((p.x + x) / 2, 2.6, (p.z + z) / 2), '#9dffb8', 1.6);
  }

  // Стрела воткнулась в стену или землю. Стену она крошит: когда прочность кончится, кусок рассыплется.
  // А если стрела игрока воткнулась рядом с врагом — он идёт проверять, откуда стреляли.
  _onLand(arrow, point, wall) {
    const mine = arrow.owner === 'player', human = mine || !!arrow.owner?.isPlayer;
    if (wall?.barrel) {
      // любая стрела взрывает бочку; о чужой стреле в сетевой игре скажет тот, кто её выпустил
      if (mine || (!human && this.host)) this._hitBarrel(wall);
      return;
    }
    let dmg = 0;
    if (wall && !wall.border && (human || CFG.npcBreakWalls)) {
      dmg = 1 + (arrow.type === 'power' ? CFG.powerBonus : 0) + (mine ? this.mightBonus : 0);
    }
    if (!this.net) {
      if (dmg) this._chip(wall, dmg, point, true);
      if (mine && !this.perks.silent) this._heard(point, arrow.from);
      return;
    }
    // сетевая игра: стену крошит хост, у всех разом; о своей стреле гость ему сообщает, о чужой молчит
    if (dmg) this.fx.burst(point, 0x7d776b, 7, 2.4, 0.8);
    if (this.net.isHost) {
      if (dmg && (mine || !human)) this._wallOp(wall.id, dmg, point);
      if (mine && !this.perks.silent) this._heard(point, arrow.from);
    } else if (mine && (dmg || (this.rule === 'coop' && !this.perks.silent))) {
      this._ask('land', {
        w: dmg ? wall.id : 0, d: dmg, p: xyz(point), f: [r3(arrow.from.x), r3(arrow.from.z)], ...(this.perks.silent && { q: 1 }),
      });
    }
  }

  // Кусок стены получает урон. dust — пыль в месте попадания, если кусок устоял.
  _chip(wall, dmg, point, dust = false) {
    const gone = this.world.damageWall(wall, dmg);
    if (gone) this._rubble(gone, point);
    else if (dust) this.fx.burst(point, 0x7d776b, 7, 2.4, 0.8);
  }

  // Хост: урон стене с номером id — объявить всем и применить у себя.
  _wallOp(id, dmg, point) {
    const w = this.world.byId(id);
    if (!w || w.barrel) return;
    this._cast('wall', { w: id, d: dmg, p: xyz(point) });
    this._chip(w, dmg, point);
  }

  // Стрела игрока воткнулась в точке point: враги рядом идут проверять, откуда (from) стреляли.
  _heard(point, from) {
    for (const n of this.npcs) {
      if (n.alive && n.state === 'patrol' && Math.hypot(n.x - point.x, n.z - point.z) < CFG.npcHearRadius) {
        n.alertTo(from.x + rand(-2, 2), from.z + rand(-2, 2));
      }
    }
  }

  // Куски стены рассыпались: пыль, грохот, и стрелы, торчавшие в них, пропадают.
  _rubble(gone, point) {
    for (const g of gone) this.fx.burst(this._v.set(g.x, Math.min(g.h, 1.6) * 0.6, g.z), 0xb9b3a6, 14, 5.5, 1.7);
    this.sfx.crumble(Math.min(1, this.arrows.volumeAt(point) * 1.6));
    this.arrows.pruneWalls();
  }

  // Взрыв гранаты (owner — враг), взрывной стрелы (owner — 'player' или другой игрок), мины ('mine')
  // или бочки ('barrel'). Граната задевает игроков, стрела — врагов (а в дуэли — противника), мина и
  // бочка — всех; стена между взрывом и целью спасает. После этого взрыв сносит куски укрытий рядом
  // и поджигает соседние мины и бочки. Урон врагам считает хост, свой — каждый игрок сам.
  // power — урон врагам от взрыва игрока (граната-навык); не задан — как у взрывной стрелы.
  _blast(point, owner, radius = CFG.grenadeRadius, power = null) {
    const byMine = owner === 'mine' || owner === 'barrel';   // взорвалось само: ничьё
    const mine = owner === 'player', human = mine || !!owner?.isPlayer;
    const p = this.me;
    const from = this._v2.copy(point).setY(point.y + 0.25);
    if ((human || byMine) && this.host) {
      const dmg = owner === 'barrel' ? CFG.barrelDamage : byMine ? CFG.mineDamage
        : power ?? CFG.explosiveDamage + (mine ? this.mightBonus : 0);
      const src = (mine ? p?.head : human ? owner.head : null) || point;
      const by = mine ? this.net?.id ?? null : human ? owner.id : null;
      let hurt = false;
      for (const n of this.npcs) {
        if (!n.alive) continue;
        const chest = this._v.set(n.x, n.y + n.scale, n.z);
        if (chest.distanceTo(point) > radius + n.bodyR) continue;
        if (!this.world.los(from, chest) && !this.world.los(from, this._v4.set(n.x, n.y + n.headY, n.z))) continue;
        // за взрыв стрелы дальность считается от стрелявшего; мина — просто удача
        const far = byMine ? 1 : this._farMul(n, src);
        const stealth = n.unaware;
        const killed = n.damage(dmg, src.x, src.z);
        const pts = killed ? this._killPts(n, far, stealth) : 0;
        this._hitDone(n, { d: dmg, pts, far: far >= CFG.scoreLongShot ? 1 : 0, st: killed && stealth ? 1 : 0, c: 1, by }, killed);
        hurt = true;
      }
      if (hurt && (mine || byMine || !this.net)) this.sfx.hit();
    }
    if ((!mine || CFG.explosiveSelf) && this.mode === 'play' && p?.alive && this.graceT <= 0) {
      const h = p.head;
      const chest = this._v.set(h.x, Math.max(0.4, h.y - 0.45), h.z);
      if ((chest.distanceTo(point) <= radius || h.distanceTo(point) <= radius)
        && (this.world.los(from, chest) || this.world.los(from, h))) {
        if (owner?.isPlayer) this._shotBy(owner, 1, false, 'normal', true);
        else this._playerHit();
      }
    }

    const gone = this.world.blast(point.x, point.y, point.z, radius * CFG.blastWallShare);
    if (gone.length) this._rubble(gone, point);
    if (this.host) {
      this.mines.ignite(point, radius * 0.9);
      this.barrels.ignite(point, radius * 0.9);
    }
  }

  // Удар ножом: враг npc достал того, за кем гнался.
  stab(npc) {
    if (this.mode !== 'play') return;
    if (npc.target?.isPlayer) {
      this.net.send('stab', null, npc.target.id);   // достал ли — решит сам игрок
      return;
    }
    if (this.graceT > 0) return;
    this._playerHit();
  }

  // В меня попал другой игрок — стрелой или взрывом своей стрелы. В дуэли это стоит dmg сердечек,
  // а стрела в голову (head) — duelHeadDamage вместо одного.
  // В кооперативе урона между своими нет: попадание только изображается — вспышка, звук, толчок в руке.
  // type — вид стрелы: ослепляющая и ледяная в дуэли действуют и на игрока; blast — это взрыв, а не сама стрела.
  // В раунде «только в голову» стрела в тело сердечек не снимает (взрыв — снимает).
  _shotBy(owner, dmg = 1, head = false, type = 'normal', blast = false) {
    const duel = this.rule === 'duel';
    const effect = duel ? effectOf(type) : '';
    if (duel) {
      if (effect) this._afflictMe(effect);
      if (this.mod === 'headshots' && !head && !blast) {
        dmg = 0;
        this.fx.flash(0xffffff, 0.2);
        this.sfx.thunk(0.9);
        this.graceT = Math.max(this.graceT, 0.25);
      } else {
        if (head) {
          dmg += CFG.duelHeadDamage - 1;
          this.fx.popup('HEADSHOT', this._front(this._v.copy(this.me.head)), '#ff5a6e', 1.2);
        }
        this._playerHit(dmg);
      }
    } else {
      this.fx.flash(0xffa040, 0.4);
      this.sfx.hurt();
      this.hooks.haptic?.(0.7, 180);
      this.fx.popup('FRIENDLY FIRE', this._front(this._v.copy(this.me.head)), '#ffc37a', 1);
      this.graceT = Math.max(this.graceT, 0.25);   // одна стрела — одно попадание, даже если с ней пришёл взрыв
    }
    this.net.send('phit', { by: owner.id, d: duel ? dmg : 0, h: duel && head ? 1 : 0, duel: duel ? 1 : 0, e: effect });
  }

  // Дуэль: в меня попала ослепляющая или ледяная стрела противника.
  _afflictMe(effect) {
    const at = this._front(this._v.copy(this.me.head));
    at.y += 0.2;
    if (effect === 'blind') {
      this.blindT = CFG.blindTime;
      this.fx.popup('BLINDED!', at, '#b48cff', 1.1);
    } else {
      this.slowT = CFG.iceTime;
      this.fx.flash(0x9fd8ff, 0.45);
      this.fx.popup('FROZEN!', at, '#d6f1ff', 1.1);
    }
    this._hud();
  }

  _playerHit(dmg = 1) {
    // щит (навык) держит всё, пока действует; «Padded Vest» поглощает первое попадание в раунде
    const vest = this.shieldT <= 0 && this.armorLeft > 0;
    if (this.shieldT > 0 || vest) {
      if (vest) {
        this.armorLeft--;
        this.fx.popup('BLOCKED', this._front(this._v.copy(this.me.head)), '#5ab4ff', 1.1);
      }
      this.graceT = Math.max(this.graceT, vest ? CFG.hitGrace : 0.15);
      this.fx.flash(0x5ab4ff, 0.3);
      this.sfx.block();
      this.hooks.haptic?.(0.5, 90);
      this._hud();
      return;
    }
    this.lives = Math.max(0, this.lives - dmg);
    this.graceT = CFG.hitGrace + this.perk('grace') * CFG.graceStep;
    this.fx.flash(0xff1a1a, 0.65);
    this.sfx.hurt();
    this.hooks.haptic?.(1, 300);
    if (this.lives <= 0 && this.perks.revive) {
      // «Second Chance»: один раз за игру смертельное попадание оставляет одно сердечко
      this.perks.revive = 0;
      this.lives = 1;
      this.graceT = CFG.reviveGrace;
      this.fx.popup('SECOND CHANCE', this._front(this._v.copy(this.me.head)), '#ffd23d', 1.3);
      this.sfx.powerup();
    }
    this._hud();
    if (this.lives > 0) return;
    if (!this.net) {
      this.mode = 'over';
      this.sfx.gameOver();
      for (const n of this.npcs) if (n.alive) n._toPatrol();
      this.hooks.onOver?.({ score: this.score, kills: this.kills, level: this.level + 1 });
      return;
    }
    // сетевая игра: я выбыл, а чем это кончится для всех, решает хост
    this.down = true;
    if (this.rule === 'coop') this.fx.popup('DOWN', this._front(this._v.copy(this.me.head)), '#ff5a6e', 1.4);
    if (this.net.isHost) this._checkOver();
    else this._ask('down');
  }

  // Хост: кто-то выбыл или ушёл — не кончена ли игра. Дуэль кончается, как только выбыл один из двоих;
  // кооператив — когда выбыли все, кто на карте.
  _checkOver() {
    if (this.mode !== 'play') return;
    if (this.rule === 'duel') {
      const o = this.others[0];
      if (this.down) this._over(o ? o.id : null);
      else if (!o || o.down) this._over(this.net.id);
    } else if (this.rule === 'coop') {
      const meIn = this.me?.present !== false;
      const others = this.others.filter((o) => o.present);
      if ((meIn || others.length) && (!meIn || this.down) && others.every((o) => o.down)) this._over(null);
    }
  }

  // Хост: игра кончена. win — кто победил (дуэль).
  _over(win) {
    for (const n of this.npcs) if (n.alive) n._toPatrol();
    const stats = { score: this.score, kills: this.kills, level: this.level + 1, rule: this.rule, win };
    this._cast('over', stats);
    this._ended(stats);
  }

  // Сетевая игра кончена — у всех.
  _ended(stats) {
    this.mode = 'over';
    const duel = stats.rule === 'duel';
    const won = duel && stats.win === this.net.id;
    if (duel) {
      if (won) this.wins++;
      else this.losses++;
    }
    if (won) this.sfx.win();
    else this.sfx.gameOver();
    this._hud();
    this.hooks.onOver?.({ ...stats, won });
  }

  // ----------------------------------------------------------------- кадр

  // Хост: в кого целит враг n. Раз в треть секунды он выбирает заново: ближайшего из тех, кого видит
  // (тот, в кого он уже целит, «ближе» — чтобы не метался); никого не видит — остаётся при своём.
  _target(n, dt) {
    n.retargetT -= dt;
    let t = n.target;
    if (t && t.alive && n.retargetT > 0) return t;
    n.retargetT = 0.3 + Math.random() * 0.15;
    const fov = n._fov();
    let seen = null, near = null, sd = Infinity, nd = Infinity;
    for (const p of this._ctx.players) {
      if (!p.alive) continue;
      const d = Math.hypot(p.head.x - n.x, p.head.z - n.z);
      if (d < nd) { nd = d; near = p; }
      const s = p === t ? d * 0.6 : d;
      if (s < sd && n.alive && n.canSee(p.head, fov)) { sd = s; seen = p; }
    }
    t = seen || (t && t.alive ? t : near) || this.me;
    n.target = t;
    return t;
  }

  // Ближайший к точке игрок из тех, кто в игре и не выбыл (к нему летит добыча с зачищенной карты).
  _nearest(x, z, me) {
    let best = !this.down && me.present !== false ? me : null;
    let bd = best ? Math.hypot(me.head.x - x, me.head.z - z) : Infinity;
    for (const o of this.others) {
      if (!o.present || o.down) continue;
      const d = Math.hypot(o.head.x - x, o.head.z - z);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  // player: { head: Vector3 (мир), vel: Vector3, yaw: курс взгляда, alive: bool, present: в игре ли (не на заставке) }
  update(dt, player) {
    this.me = player;
    if (this.mode === 'idle') {
      player.alive = false;
      return;
    }
    this.time += dt;
    const inPlay = this.mode === 'play', host = this.host;
    const ctx = this._ctx;
    ctx.player = player;
    ctx.ramp = clamp(this.level / CFG.npcRampRounds, 0, 1);
    const active = !this.down && player.present !== false;   // я на карте и не выбыл
    player.alive = inPlay && active;
    player.stealth = this.perk('stealth');   // по ней враги решают, заметили ли меня (у остальных игроков — своя)
    const players = ctx.players;
    players.length = 0;
    players.push(player, ...this.others);
    if (this.graceT > 0) this.graceT -= dt;
    this._skills(dt, player);

    // замедление времени: враги, их стрелы и гранаты живут медленнее, игроки — как обычно
    const slow = this.slowmoT > 0 ? CFG.skills.slowmo.scale : 1;
    this.arrows.slow = this.grenades.slow = slow;
    // рядом с живым шаманом все его соседи быстрее (гостям об этом скажет снимок)
    for (const s of this.npcs) {
      const S = s.spec.support;
      if (!host || !S || !s.alive) continue;
      for (const n of this.npcs) {
        if (n !== s && n.alive && Math.hypot(n.x - s.x, n.z - s.z) <= S.radius) n.haste(S.haste);
      }
    }
    for (let i = this.npcs.length - 1; i >= 0; i--) {
      const n = this.npcs[i];
      if (host) {
        if (this.net) ctx.player = this._target(n, dt);
        n.update(dt * slow, ctx);
      } else {
        n.follow(dt);
      }
      if (!n.alive && n.deadT > 7) {
        this.arrows.detach(n.body);
        n.dispose();
        this.npcs.splice(this.npcs.indexOf(n), 1);
      }
    }
    ctx.player = player;
    // враги не проходят друг сквозь друга
    for (let i = 0; host && i < this.npcs.length; i++) {
      const a = this.npcs[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.npcs.length; j++) {
        const b = this.npcs[j];
        if (!b.alive) continue;
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
        const min = a.radius + b.radius + 0.1;
        if (d < min && d > 1e-4) {
          const k = (min - d) / 2 / d;
          a.x -= dx * k; a.z -= dz * k;
          b.x += dx * k; b.z += dz * k;
        }
      }
    }

    for (const h of this.hearts) {
      h.age += dt;
      h.mesh.rotation.y += dt * 2;
      h.group.position.y = 0.95 + Math.sin(h.age * 2.4) * 0.08;
      h.group.scale.setScalar(Math.min(1, h.age / 0.4));
    }

    // мины: падают, взводятся; кто-то наступил на взведённую — взрыв
    const head = player.head;
    this.barrels.update(dt);
    this.mines.update(dt);
    if (inPlay && host) {
      const stepped = this.mines.live.find((m) => this.mines.armed(m)
        && players.some((p) => p.alive && Math.hypot(m.x - p.head.x, m.z - p.head.z) < CFG.mineTrigger));
      if (stepped) this._detonate(stepped);
    }

    // добыча: лежит там, где убит враг; когда карта зачищена, сама летит к ближайшему игроку
    for (const p of this.pickups) {
      p.age += dt;
      if (this.mode === 'cleared') {
        const to = this._nearest(p.x, p.z, player);
        const dx = to ? to.head.x - p.x : 0, dz = to ? to.head.z - p.z : 0, d = Math.hypot(dx, dz);
        if (d > 1e-3) {
          const step = Math.min(d, Math.max(9, d * 4) * dt);
          p.x += (dx / d) * step;
          p.z += (dz / d) * step;
        }
        p.lift = Math.min(1, p.lift + dt * 2.5);
      }
      p.model.rotation.y += dt * 1.8;
      p.group.position.set(p.x, 0.9 + Math.sin(p.age * 2.4) * 0.08 + p.lift * 0.4, p.z);
      p.group.scale.setScalar(Math.min(1, p.age / 0.3));
    }
    const reach = CFG.pickupRadius * (1 + this.perk('magnet') * CFG.magnetStep);
    if (this.playing) {
      if (active) {
        const p = this.pickups.find((q) => Math.hypot(q.x - head.x, q.z - head.z) < reach);
        if (p) this._take(p);
      }
      if (this.speedT > 0 || this.rushT > 0) {
        const before = Math.ceil(this.speedT) + Math.ceil(this.rushT);
        this.speedT = Math.max(0, this.speedT - dt);
        this.rushT = Math.max(0, this.rushT - dt);
        if (Math.ceil(this.speedT) + Math.ceil(this.rushT) !== before) this._hud();
      }
    }
    // ослепление и заморозка от стрел противника (дуэль): слепота под конец сходит плавно
    if (this.blindT > 0 || this.slowT > 0) {
      const before = Math.ceil(this.blindT) + Math.ceil(this.slowT);
      this.blindT = Math.max(0, this.blindT - dt);
      this.slowT = Math.max(0, this.slowT - dt);
      if (Math.ceil(this.blindT) + Math.ceil(this.slowT) !== before) this._hud();
    }
    this.world.blind = clamp(this.blindT / 0.7, 0, 1);
    // ночью табличка подсказывает, что я стою на свету
    if (this.mod === 'night' && this.playing) {
      const lit = this.world.lit(head.x, head.z);
      if (lit !== this._lit) {
        this._lit = lit;
        this._hud();
      }
    }
    this.bolt.update(dt);

    if (inPlay) {
      // отложенная молния бьёт, как только раунд начался
      if (this.boltsHeld > 0 && this.graceT <= 0 && active && this._lightning()) this.boltsHeld--;
      if (active && this.lives < this.maxLives) {
        const h = this.hearts.find((q) => Math.hypot(q.x - head.x, q.z - head.z) < reach);
        if (h) this._grabHeart(h);
      }
      if (host && this.rule === 'duel') this._duelDrops(dt);
    } else if (this.mode === 'cleared' && host) {
      this.timer -= dt;
      if (this.timer <= 0) {
        // что не успело долететь — достаётся тому, к кому летело
        while (this.pickups.length) {
          const p = this.pickups[0];
          const to = this._nearest(p.x, p.z, player);
          if (!to || to === player) {
            this._cast('pk-', { u: p.uid, by: to ? this.net?.id : null });
            this._collect(p, !!to || !this.net, !to && !!this.net);
          } else {
            this._cast('pk-', { u: p.uid, by: to.id });
            this._collect(p, false);
          }
        }
        // дальше — выбор карты усиления; следующий раунд начнётся, когда выберут все
        this._deal();
      }
    } else if (this.mode === 'pick') {
      this.pickT -= dt;
      if (host && this.pickT <= 0) this._next();
    }
  }
}
