import * as THREE from 'three';
import { CFG } from './config.js';
import { createBow, arrowMat } from './bow.js';
import { lerp, clamp, part, merge } from '../../engine/js/util.js';
import { heart as heartPath, rr, FONT } from '../../engine/js/ui3d.js';
import { glow } from '../../engine/js/scenery.js';

// Враги. Тип (CFG.mobs) задаёт здоровье, рост, скорость реакции и оружие:
//   archer — обычный лучник; tough — крепкий в шлеме; grenadier — подходит ближе и кидает гранаты;
//   flyer — летун с крыльями: висит над землёй, перелетает невысокие стены и по пути сбрасывает мины;
//   boss — огромный, с луком и гранатами, призывает подмогу;
//   queen — королева гарпий, второй босс: летает и очень быстрая, в короне, с багровыми крыльями, зовёт гарпий;
//   sniper — снайпер: видит и бьёт издалека, но целится долго, и всё это время от его глаза к цели тянется
//            красный луч; перед самым выстрелом луч замирает и разгорается — по нему и летит стрела;
//   shaman — шаман в остроконечной шляпе: лечит раненых соседей, а все, кто рядом с ним, ходят и стреляют
//            быстрее (и зеленеют) — его выгодно убивать первым.
// Любой из них, кроме боссов, может выйти чемпионом (champ): вдвое больше здоровья, всё делает
// быстрее и точнее (CFG.champion), носит золотую корону и светится.
// Модель смотрит вдоль своего +Z: курс yaw = atan2(dx, dz).
// Состояния: patrol → (заметил) → combat ⇄ chase → search → patrol; heal — бежит к сердечку; dead.
// В бою (combat) есть свои шаги sub: aim — целится, recover — пауза после выстрела, move — меняет
// позицию, melee — игрок подошёл вплотную: лук убран, бежит с ножом.
// Особые стрелы игрока оставляют на враге след (afflict): ослеплённый blindT секунд видит только то, что
// совсем рядом (на голове — тёмный клуб), замороженный slowT секунд еле ходит (и синеет).
// В сетевой игре думают враги только у хоста; у гостей это куклы — см. «сетевая игра» в конце класса.

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
// порядок состояний и шагов боя — так они кодируются в снимке для гостей (pack / sync)
const STATES = ['patrol', 'combat', 'chase', 'search', 'heal', 'dead'];
const SUBS = ['aim', 'recover', 'move', 'melee'];
export const NPC_FLOATS = 10;   // чисел на одного врага в снимке
const KNOCK_DAMP = 6;           // как быстро гаснет скорость отброшенного ударом, 1/с
const BEAM_MAX = 90;            // дальше луч прицела снайпера не рисуется, м
const BEAM_FROM = 0.16;         // луч начинается на столько впереди центра головы, м
const COLORS = [0xb8432f, 0x2f6fb8, 0x8a3fb0, 0xc98a1e, 0x2f9a7a, 0xb03f78];
const SKIN = 0xe2b48c, PANTS = 0x3a3530, LEATHER = 0x5a3d25, EYE = 0x15120f;

const geo = {
  leg: new THREE.BoxGeometry(0.14, 0.8, 0.16).translate(0, -0.4, 0),
  torso: new THREE.BoxGeometry(0.44, 0.58, 0.25),
  belt: new THREE.BoxGeometry(0.46, 0.07, 0.27),
  head: new THREE.SphereGeometry(0.14, 14, 10),
  hood: new THREE.SphereGeometry(0.158, 14, 8, 0, TAU, 0, 1.85),
  helmet: new THREE.SphereGeometry(0.168, 14, 8, 0, TAU, 0, 1.7),
  nose: new THREE.BoxGeometry(0.03, 0.11, 0.025),
  horn: new THREE.ConeGeometry(0.035, 0.16, 6),
  pauldron: new THREE.BoxGeometry(0.2, 0.09, 0.3),
  eye: new THREE.BoxGeometry(0.034, 0.034, 0.02),
  arm: new THREE.BoxGeometry(0.11, 1, 0.11).translate(0, -0.5, 0), // единичной длины, вниз от плеча
  hand: new THREE.BoxGeometry(0.1, 0.1, 0.1),
  crownBand: new THREE.CylinderGeometry(0.125, 0.115, 0.05, 10, 1, true),
  crownSpike: new THREE.ConeGeometry(0.03, 0.09, 4),
  spikePad: new THREE.BoxGeometry(0.21, 0.08, 0.3),
  spike: new THREE.ConeGeometry(0.04, 0.2, 5),
  quiver: new THREE.CylinderGeometry(0.05, 0.045, 0.5, 8),
  bag: new THREE.BoxGeometry(0.2, 0.2, 0.12),
  grenade: new THREE.IcosahedronGeometry(0.075, 1),
  shadow: new THREE.CircleGeometry(0.38, 20).rotateX(-Math.PI / 2),
};
// Нож в кулаке: рукоять в начале координат, клинок продолжает руку (вдоль -Y).
geo.knife = (() => {
  const parts = [
    part(new THREE.BoxGeometry(0.032, 0.11, 0.038), { color: 0x2a1c12 }),
    part(new THREE.BoxGeometry(0.1, 0.016, 0.045), { y: -0.06, color: 0x6b7078 }),
    part(new THREE.BoxGeometry(0.012, 0.22, 0.046), { y: -0.178, color: 0xd5dbe2 }),
    part(new THREE.ConeGeometry(0.023, 0.08, 4), { rx: Math.PI, y: -0.328, sx: 0.27, color: 0xd5dbe2 }),
  ];
  const g = merge(parts);
  for (const p of parts) p.dispose();
  return g;
})();
// Перепончатое крыло в плоскости XY, корень в начале координат; левое уходит в +X, правое — зеркально.
const wingGeo = (side) => {
  const s = new THREE.Shape();
  s.moveTo(0, 0.06);
  s.lineTo(0.5 * side, 0.34);
  s.lineTo(0.92 * side, 0.2);
  s.lineTo(0.7 * side, 0.02);
  s.lineTo(0.56 * side, -0.2);
  s.lineTo(0.4 * side, -0.04);
  s.lineTo(0.26 * side, -0.3);
  s.lineTo(0.14 * side, -0.08);
  s.lineTo(0, -0.26);
  s.closePath();
  return new THREE.ShapeGeometry(s);
};
geo.wingL = wingGeo(1);
geo.wingR = wingGeo(-1);
geo.hood2 = new THREE.IcosahedronGeometry(0.23, 1);   // тёмный клуб на голове ослеплённого
geo.hat = new THREE.ConeGeometry(0.15, 0.46, 8);      // шляпа шамана: колпак и поля
geo.brim = new THREE.CylinderGeometry(0.26, 0.26, 0.03, 12);
geo.lens = new THREE.BoxGeometry(0.07, 0.06, 0.06);   // окуляр снайпера — на глазу
geo.beam = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5);   // луч прицела: единичный, вдоль +Z от начала координат
const beamMat = (opacity) => new THREE.MeshBasicMaterial({
  color: 0xff2a2a, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
});
const shared = {
  beam: beamMat(0.45),      // целится
  beamHot: beamMat(0.95),   // прицел взят: сейчас выстрелит
  blind: new THREE.MeshBasicMaterial({ color: 0x140a26, transparent: true, opacity: 0.85 }),
  skin: new THREE.MeshLambertMaterial({ color: SKIN }),
  pants: new THREE.MeshLambertMaterial({ color: PANTS }),
  grenade: new THREE.MeshLambertMaterial({ color: 0x2f3a22, flatShading: true }),
  shadow: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }),
  wing: new THREE.MeshLambertMaterial({ color: 0x2a1f3d, side: THREE.DoubleSide }),
};
// крылья своего цвета (spec.wingColor) — материал один на всех таких
const wingMats = new Map();
function wingMat(color) {
  if (color === undefined) return shared.wing;
  let m = wingMats.get(color);
  if (!m) wingMats.set(color, m = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
  return m;
}

// Образцы для app.warmup(): то, чего нет на первой карте (крылья летуна).
export const npcSamples = () => [new THREE.Mesh(geo.wingL, shared.wing), new THREE.Mesh(geo.beam, shared.beam)];

const ARM_LEN = 0.6;
const SHOULDER_Y = 1.33, SHOULDER_X = 0.27;
const DOWN = new THREE.Vector3(0, -1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
// Лук в кисти: «вперёд» лука (-Z) — вдоль руки (её -Y), плечи лука — вдоль +Z руки.
const BOW_IN_HAND = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)),
);

// Неподвижные части модели склеены в одну геометрию с цветами вершин: туловище с головой — один
// draw call вместо десятка, рука с кистью — один вместо двух. Геометрия зависит только от типа
// врага и его цвета, так что вариантов немного — они кешируются и не освобождаются.
const bodyGeos = new Map(), armGeos = new Map();

function bodyGeo(kind, color, champ = false) {
  const key = `${kind}:${color}:${champ}`;
  let g = bodyGeos.get(key);
  if (g) return g;
  const spec = CFG.mobs[kind], HY = CFG.npcHeadY;
  const parts = [
    part(geo.torso, { y: 1.1, color }),
    part(geo.belt, { y: 0.86, color: LEATHER }),
    part(geo.head, { y: HY, color: SKIN }),
    part(geo.eye, { x: 0.05, y: HY + 0.015, z: 0.13, color: EYE }),
    part(geo.eye, { x: -0.05, y: HY + 0.015, z: 0.13, color: EYE }),
  ];
  if (spec.helmet) {
    // шлем с наносником; у босса ещё рога и наплечники
    const metal = spec.helmet;
    parts.push(
      part(geo.helmet, { y: HY + 0.005, rx: -0.18, color: metal }),
      part(geo.nose, { y: HY + 0.03, z: 0.15, color: metal }),
    );
    if (kind === 'boss') {
      parts.push(
        part(geo.horn, { x: 0.16, y: HY + 0.14, rz: -0.7, color: metal }),
        part(geo.horn, { x: -0.16, y: HY + 0.14, rz: 0.7, color: metal }),
        part(geo.pauldron, { x: SHOULDER_X, y: SHOULDER_Y + 0.07, color: metal }),
        part(geo.pauldron, { x: -SHOULDER_X, y: SHOULDER_Y + 0.07, color: metal }),
      );
    }
  } else if (spec.hat) {
    // остроконечная шляпа с полями (шаман) — её видно издалека и поверх невысоких стен
    parts.push(part(geo.brim, { y: HY + 0.105, color: spec.hat }), part(geo.hat, { y: HY + 0.34, color: spec.hat }));
  } else {
    const hood = kind === 'grenadier' ? 0x2b2f26 : spec.fly ? 0x1d1630 : new THREE.Color(color).multiplyScalar(0.7);
    parts.push(part(geo.hood, { y: HY, rx: -0.6, color: hood }));
  }
  if (spec.lens) parts.push(part(geo.lens, { x: -0.05, y: HY + 0.015, z: 0.125, color: spec.lens }));
  if (champ || spec.crown) {
    // корона чемпиона (и королевы гарпий) — поверх капюшона или шлема
    const GOLD = 0xffcf3a, cy = HY + (spec.helmet ? 0.17 : 0.155);
    parts.push(part(geo.crownBand, { y: cy, color: GOLD }));
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU;
      parts.push(part(geo.crownSpike, { x: Math.sin(a) * 0.115, y: cy + 0.065, z: Math.cos(a) * 0.115, color: GOLD }));
    }
  }
  if (champ) {
    // у чемпиона ещё шипастые наплечники: тёмное железо, три светлых шипа веером наружу — видно издалека и со спины
    const IRON = 0x34373e, STEEL = 0xd9dee4, py = SHOULDER_Y + 0.07;
    for (const side of [1, -1]) {
      parts.push(part(geo.spikePad, { x: side * (SHOULDER_X + 0.01), y: py, color: IRON }));
      parts.push(part(geo.spike, { x: side * (SHOULDER_X + 0.07), y: py + 0.13, rz: -side * 0.6, color: STEEL }));
      parts.push(part(geo.spike, { x: side * (SHOULDER_X + 0.03), y: py + 0.11, z: 0.1, rz: -side * 0.35, rx: 0.4, s: 0.8, color: STEEL }));
      parts.push(part(geo.spike, { x: side * (SHOULDER_X + 0.03), y: py + 0.11, z: -0.1, rz: -side * 0.35, rx: -0.4, s: 0.8, color: STEEL }));
    }
  }
  if (spec.bow) parts.push(part(geo.quiver, { x: -0.08, y: 1.16, z: -0.17, rz: 0.35, color: LEATHER }));
  if (spec.grenade) parts.push(part(geo.bag, { x: spec.bow ? 0.14 : 0, y: 0.98, z: -0.19, color: LEATHER })); // сумка с гранатами
  g = merge(parts);
  for (const p of parts) p.dispose();
  bodyGeos.set(key, g);
  return g;
}

// Опущенная рука длиной ARM_LEN с кистью, начало координат — в плече.
function armGeo(color) {
  let g = armGeos.get(color);
  if (g) return g;
  const parts = [part(geo.arm, { sy: ARM_LEN, color }), part(geo.hand, { y: -ARM_LEN, color: SKIN })];
  g = merge(parts);
  for (const p of parts) p.dispose();
  armGeos.set(color, g);
  return g;
}

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const _eye = new THREE.Vector3(), _pt = new THREE.Vector3();

const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;
const rand = (a, b) => a + Math.random() * (b - a);

export function angleDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return d;
}

// Угол возвышения для выстрела со скоростью v в точку на расстоянии d по горизонтали и h по высоте.
// Берётся настильная траектория; если не добивает — 45°.
export function ballisticPitch(v, d, h, g = CFG.gravity) {
  const v2 = v * v;
  const root = v2 * v2 - g * (g * d * d + 2 * h * v2);
  if (root < 0 || d < 1e-4) return d < 1e-4 ? Math.sign(h) * 1.2 : Math.PI / 4;
  return Math.atan((v2 - Math.sqrt(root)) / (g * d));
}

export class Npc {
  constructor(game, kind, index, x, z, yaw, champ = false) {
    this.game = game;
    this.world = game.world;
    this.kind = kind;
    this.id = index;         // номер врага — под ним его знают все игроки в сетевой игре
    const spec = this.spec = CFG.mobs[kind];
    this.champ = champ && !spec.summon; // босс чемпионом не бывает
    const C = this.champ ? CFG.champion : null;
    const s = this.scale = spec.scale * (C ? C.scale : 1);
    this.score = spec.score * (C ? C.score : 1);
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    // летун: y — высота ног над землёй; level и minTop — какие стены ему помеха (см. World)
    this.fly = !!spec.fly;
    this.y = this.fly ? CFG.flyAlt : 0;
    this.vy = 0;
    this.floorY = 0;         // куда падает убитый летун
    this.level = this.fly ? 2 : 1;
    this.minTop = this.fly ? CFG.flyOver : 0;
    // в кооперативе здоровья больше — кратно числу игроков (game.hpMul)
    this.maxHp = Math.max(1, Math.round(spec.hp * (C ? C.hp : 1) * game.hpMul));
    this.hp = this.maxHp;

    // размеры для попаданий и зрения — по росту
    this.headY = CFG.npcHeadY * s;
    this.headR = CFG.npcHeadRadius * s;
    this.bodyR = CFG.npcBodyRadius * s;
    this.bodyTop = CFG.npcBodyTop * s;
    this.topY = 2.3 * s;                               // где всплывают надписи
    this.radius = Math.min(0.42, CFG.npcRadius * s);   // «толщина» при ходьбе

    this.view = spec.view ?? CFG.npcViewDist;   // с какого расстояния видит игрока
    if (spec.color !== undefined) this.color = spec.color;
    else if (kind === 'grenadier') this.color = 0x5d7a2e;
    else if (kind === 'boss') this.color = 0x4a1220;
    else if (kind === 'flyer') this.color = 0x5a3f8f;
    else if (kind === 'queen') this.color = 0x6a0f2a;
    else this.color = COLORS[index % COLORS.length];

    this.state = 'patrol';
    this.sub = 'aim';
    this.weapon = spec.bow ? 'bow' : 'grenade';
    this.path = null;
    this.pathI = 0;
    this.waitT = Math.random() * 1.5;
    this.scanDir = 1;
    this.aware = 0;          // 0..1 — насколько уже «разглядел» игрока
    this.sees = false;
    this.percT = Math.random() * 0.1;
    this.last = { x, z };    // где в последний раз видел игрока
    this.lastV = { x: 0, z: 0 };   // …и куда тот шёл (его скорость в тот момент)
    this.spots = 0;          // поиск: сколько мест ещё проверит
    this.guess = false;      // поиск: первым делом проверить, куда игрок уходил
    this.lostT = 0;
    this.heart = null;       // сердечко, к которому бежит
    this.seenHeart = null;
    this.draw = 0;           // 0..1 — натяг лука или замах гранатой
    this.drawTime = 1.2;
    this.holdT = 0;
    this.timer = 0;
    this.stunT = 0;
    this.kx = this.kz = 0;   // скорость, с которой отлетает от удара рукой
    this.stuckT = 0;
    this.repathT = 0;
    this.deadT = 0;
    this.throwT = 0;         // доводка руки после броска
    this.stabT = 0;          // удар ножом: замах (stabWind), затем пауза (stabCd)
    this.stabCd = CFG.knifeCooldown;
    this.stabWind = 0.3;
    this.knifeT = 0;         // пока > 0, за нож не берётся (до игрока не добраться)
    this.minesLeft = spec.mines || 0;
    this.mineT = rand(CFG.mineEvery[0], CFG.mineEvery[1]) * 0.6; // до следующей мины
    this.summonT = spec.summon ? spec.summon.every : 0;
    this.supT = spec.support ? spec.support.every * rand(0.4, 1) : 0;   // шаман: до следующего лечения
    this.castT = 0;          // шаман: рука поднята — только что лечил
    this.hasteT = 0;         // рядом шаман: пока > 0, ходит и стреляет в hasteK раз быстрее
    this.hasteK = 1;
    this.aimDist = 0;        // снайпер: на каком расстоянии была цель, когда прицел замер
    this.moving = 0;         // 0..1 — для анимации шага
    this.speed = 0;
    this.phase = Math.random() * TAU;
    this.aimK = 0;           // 0..1 — лук поднят
    this.aimPitch = 0;
    this.flashT = 0;
    this.blindT = 0;         // ослеплён: сколько секунд ещё почти ничего не видит
    this.slowT = 0;          // заморожен: сколько секунд ещё еле ходит
    this.hood = null;        // клуб на голове ослеплённого (создаётся, когда понадобится)
    // сетевая игра. На хосте: target — в кого из игроков сейчас целит (выбирает игра).
    this.target = null;
    this.retargetT = 0;
    // У гостей: куда кукла идёт (последний снимок с хоста)
    this.tx = x;
    this.ty = this.y;
    this.tz = z;
    this.tyaw = yaw;
    this.tdraw = 0;
    this.walks = false;

    this._build();
    this._place();
  }

  get alive() { return this.state !== 'dead'; }

  // Ещё не заметил игрока: не в бою и ни разу не разглядел его с тех пор, как успокоился.
  // (Услышать выстрел или получить стрелу — ещё не значит заметить.)
  get unaware() { return this.alive && this.state !== 'combat' && this.aware < 1; }

  // Множитель времени реакции: тип врага × уровень сложности (его можно сменить и посреди игры).
  get react() { return this.spec.react * this._k('react'); }

  // Множитель характеристики name (speed, react, reload, spread, lead, memory): уровень сложности × чемпион.
  // Скорость ещё зависит от типа (spec.speed); замороженный ходит медленнее. Рядом с шаманом всё быстрее:
  // и ходьба, и реакция с перезарядкой.
  _k(name) {
    const k = this.game.diff[name] * (this.champ ? CFG.champion[name] : 1);
    const haste = this.hasteT > 0 ? this.hasteK : 1;
    if (name === 'react' || name === 'reload') return k / haste;
    if (name !== 'speed') return k;
    return k * haste * (this.spec.speed ?? 1) * (this.slowT > 0 ? CFG.iceSlow : 1);
  }

  // Рядом шаман (игра повторяет это каждый кадр, пока он рядом и жив): в k раз быстрее.
  haste(k) {
    const was = this.hasteT > 0;
    this.hasteT = 0.3;
    this.hasteK = k;
    if (!was) this._tint();
  }

  // ------------------------------------------------------------- модель

  _build() {
    const spec = this.spec;
    const root = this.root = new THREE.Group();
    root.scale.setScalar(this.scale);
    const body = this.body = new THREE.Group();
    root.add(body);

    // свои материалы — чтобы враг вспыхивал красным при попадании:
    // bodyMat — склеенные части (цвета в вершинах), mat — правая рука
    this.mat = new THREE.MeshLambertMaterial({ color: this.color });
    this.bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.mats = [this.mat, this.bodyMat];
    const add = (parent, g, m, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    this.legL = new THREE.Group(); this.legL.position.set(0.1, 0.8, 0);
    this.legR = new THREE.Group(); this.legR.position.set(-0.1, 0.8, 0);
    add(this.legL, geo.leg, shared.pants);
    add(this.legR, geo.leg, shared.pants);
    body.add(this.legL, this.legR);

    // туловище, пояс, голова, капюшон или шлем, колчан, сумка — одним куском
    add(body, bodyGeo(this.kind, this.color, this.champ), this.bodyMat);
    this.aura = null;
    if (this.champ || spec.aura) {
      this.aura = glow(spec.aura ?? 0xffc83d, 1.6, 0, 1.15, 0, 0.4);
      body.add(this.aura);
    }

    // левая рука (+X, если смотреть вдоль +Z) держит лук
    this.armL = new THREE.Group();
    this.armL.position.set(SHOULDER_X, SHOULDER_Y, 0);
    add(this.armL, armGeo(this.color), this.bodyMat);
    this.bow = null;
    if (spec.bow) {
      this.bow = createBow({ arrow: 'npc' });
      this.bow.object.position.set(0, -ARM_LEN, 0);
      this.bow.object.quaternion.copy(BOW_IN_HAND);
      this.armL.add(this.bow.object);
    }
    body.add(this.armL);

    // правая рука тянет тетиву (рисуется от плеча до точки на тетиве) или кидает гранату
    this.armR = new THREE.Group();
    this.armR.position.set(-SHOULDER_X, SHOULDER_Y, 0);
    this.armRMesh = add(this.armR, geo.arm, this.mat);
    this.armRMesh.scale.y = ARM_LEN;
    this.handR = add(this.armR, geo.hand, shared.skin, 0, -ARM_LEN, 0);
    this.grenade = null;
    if (spec.grenade) {
      this.grenade = add(this.handR, geo.grenade, shared.grenade, 0, -0.09, 0);
      this.grenade.visible = false;
    }
    this.knife = null;
    if (spec.knife) {
      this.knife = add(this.handR, geo.knife, arrowMat);
      this.knife.rotation.x = -0.55;   // клинок смотрит вперёд, а не в землю
      this.knife.visible = false;
    }
    body.add(this.armR);

    this.wingL = this.wingR = null;
    if (spec.fly) {
      this.wingL = new THREE.Group(); this.wingL.position.set(0.07, 1.32, -0.15);
      this.wingR = new THREE.Group(); this.wingR.position.set(-0.07, 1.32, -0.15);
      const m = wingMat(spec.wingColor);
      add(this.wingL, geo.wingL, m);
      add(this.wingR, geo.wingR, m);
      if (spec.wings) { this.wingL.scale.setScalar(spec.wings); this.wingR.scale.setScalar(spec.wings); }
      body.add(this.wingL, this.wingR);
    }

    // луч прицела снайпера: от глаза вперёд (наклон и длину задаёт _aimBeam); на концах — блик у глаза,
    // по которому снайпера видно издалека, и точка там, куда луч упирается
    this.beam = this.dot = this.flare = null;
    if (spec.snipe) {
      this.beam = add(root, geo.beam, shared.beam, 0, CFG.npcHeadY, BEAM_FROM);
      this.beam.renderOrder = 30;
      this.dot = glow(0xff3030, 0.3, 0, 0, 0, 0.9);
      this.flare = glow(0xff4a3a, 0.5, 0, CFG.npcHeadY, BEAM_FROM, 0.95);
      root.add(this.dot, this.flare);
      this.beam.visible = this.dot.visible = this.flare.visible = false;
    }

    this.shadow = add(root, geo.shadow, shared.shadow, 0, 0.02, 0);

    // здоровье над головой: сердечки, а если их слишком много — полоска с числом
    this.hpBar = this.maxHp > 6;
    const canvas = document.createElement('canvas');
    canvas.width = this.hpBar ? 256 : 64 * this.maxHp;
    canvas.height = 64;
    this.hpCanvas = canvas;
    this.hpCtx = canvas.getContext('2d');
    this.hpTex = new THREE.CanvasTexture(canvas);
    this.hpTex.colorSpace = THREE.SRGBColorSpace;
    this.hpSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.hpTex, transparent: true, depthWrite: false, toneMapped: false, fog: false }));
    this.hpSprite.position.y = 2.02;
    this.hpSprite.scale.set((canvas.width / 64) * 0.2, 0.2, 1);
    root.add(this.hpSprite);
    this._drawHp();
  }

  _drawHp() {
    const c = this.hpCtx, W = this.hpCanvas.width;
    c.clearRect(0, 0, W, 64);
    if (this.hpBar) {
      rr(c, 62, 16, W - 68, 32, 12);
      c.fillStyle = 'rgba(10,10,14,0.7)';
      c.fill();
      const w = (W - 76) * (this.hp / this.maxHp);
      if (w > 0) {
        rr(c, 66, 20, Math.max(8, w), 24, 8);
        c.fillStyle = '#ff3b5c';
        c.fill();
      }
      heartPath(c, 32, 31, 20);
      c.fillStyle = '#ff3b5c';
      c.fill();
      c.lineWidth = this.champ ? 6 : 4;
      c.strokeStyle = this.champ ? '#ffcf3a' : 'rgba(0,0,0,0.75)';
      c.stroke();
      c.font = `800 26px ${FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#ffffff';
      c.fillText(String(this.hp), 62 + (W - 68) / 2, 33);
    } else {
      for (let i = 0; i < this.maxHp; i++) {
        heartPath(c, 32 + i * 64, 30, 19);
        c.fillStyle = i < this.hp ? '#ff3b5c' : 'rgba(20,20,26,0.55)';
        c.fill();
        c.lineWidth = this.champ ? 6 : 4;
        c.strokeStyle = this.champ ? '#ffcf3a' : 'rgba(0,0,0,0.75)'; // у чемпиона сердечки в золотой обводке
        c.stroke();
      }
    }
    this.hpTex.needsUpdate = true;
  }

  _place() {
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = this.yaw;
    if (this.fly) this.shadow.position.y = 0.02 - this.y / this.scale; // тень остаётся на земле
  }

  dispose() {
    this.root.removeFromParent();
    for (const m of this.mats) m.dispose();
    this.hpTex.dispose();
    this.hpSprite.material.dispose();
    this.aura?.material.dispose();
    this.dot?.material.dispose();
    this.flare?.material.dispose();
  }

  // ----------------------------------------------------------- восприятие

  // Видит ли точку p (поля x, y, z): сектор обзора, дальность и прямая видимость поверх стен.
  // Дальность режут туман и ночная темнота (то, что стоит в свете факела, видно издалека), а ослеплённый
  // видит только то, что совсем рядом.
  // range — дальность обзора: малозаметного игрока (карты «Visibility») видно только с более близкого расстояния.
  canSee(p, fovDeg, range = this.view) {
    const dx = p.x - this.x, dz = p.z - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range || (this.blindT > 0 && dist > CFG.blindView)) return false;
    if (dist > this.world.sightAt(p.x, p.z)) return false;
    if (dist > 1.2 && fovDeg < 360) {
      const dot = (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / dist;
      if (dot < Math.cos(fovDeg * 0.5 * DEG)) return false;
    }
    _eye.set(this.x, this.y + this.headY, this.z);
    return this.world.los(_eye, p);
  }

  _fov() {
    if (this.state === 'combat') return 360;       // уже ведёт бой — следит не отрываясь
    if (this.state === 'patrol') return CFG.npcFov;
    return CFG.npcFovAlert;
  }

  _perceive(ctx) {
    const fov = this._fov();
    const pl = ctx.player;
    this.sees = false;
    if (pl.alive) {
      // малозаметного издалека не разглядеть — пока бой не начался: того, в кого уже стреляет, из виду не теряет
      const range = this.state === 'combat' ? this.view
        : this.view * Math.max(0.3, 1 - (pl.stealth || 0) * CFG.stealthView);
      // достаточно увидеть голову или грудь
      this.sees = this.canSee(pl.head, fov, range)
        || this.canSee(_pt.copy(pl.head).setY(Math.max(0.3, pl.head.y - 0.45)), fov, range);
    }
    this.seenHeart = null;
    if (this.hp < this.maxHp) {
      let best = Infinity;
      for (const h of ctx.hearts) {
        const d = Math.hypot(h.x - this.x, h.z - this.z);
        if (d < best && d < 26 && this.canSee(_pt.set(h.x, 0.9, h.z), Math.max(fov, CFG.npcFovAlert))) {
          best = d;
          this.seenHeart = h;
        }
      }
    }
  }

  // --------------------------------------------------------------- события

  // Реплика над головой — если игроку этого врага вообще видно (а не в тумане и не в темноте).
  _say(text, color) {
    if (this.game.unseen(this.x, this.z)) return;
    this.game.fx.popup(text, _v.set(this.x, this.y + this.topY + 0.15, this.z), color, 1.1);
  }

  _vol() {
    return this.game.arrows.volumeAt(_v.set(this.x, this.y + 1.5, this.z));
  }

  _toCombat(ctx, silent = false) {
    if (this.state !== 'combat' && !silent) {
      this._say('!', '#ffd23d');
      this.game.sfx.alert(this._vol());
    }
    this.state = 'combat';
    this.aware = 1;
    this.lostT = 0;
    this.path = null;
    this._startAim(ctx);
  }

  // Новый заход на выстрел или бросок. Тот, у кого есть и лук, и гранаты, вблизи выбирает случайно.
  _startAim(ctx) {
    this.sub = 'aim';
    this.draw = 0;
    this.stabT = 0;
    const spec = this.spec;
    const dist = Math.hypot(this.last.x - this.x, this.last.z - this.z);
    if (!spec.bow) this.weapon = 'grenade';
    else if (spec.grenade && dist <= CFG.grenadeRange && Math.random() < CFG.grenadeBossChance) this.weapon = 'grenade';
    else this.weapon = 'bow';
    if (this.weapon === 'grenade') {
      this.drawTime = CFG.grenadeWind * this.react * rand(0.9, 1.15);
      this.holdT = 0;
    } else if (spec.snipe) {
      this.drawTime = spec.snipe.wind * this.react * rand(0.9, 1.1);
      this.holdT = 0;
    } else {
      this.drawTime = lerp(CFG.npcDrawTime[0], CFG.npcDrawTime[1], ctx.ramp) * this.react * rand(0.9, 1.15);
      this.holdT = rand(0.08, 0.4) * this.react;
    }
  }

  _toChase() {
    this.state = 'chase';
    this.sub = 'aim';
    this.path = null;
    this.repathT = 0;
    this.draw = 0;
    this.stabT = 0;
  }

  // Игрока нет там, где его видели в последний раз (или туда не дойти): осмотреться и поискать рядом.
  _toSearch() {
    this.state = 'search';
    this.sub = 'aim';
    this.path = null;
    this.draw = 0;
    this.timer = CFG.npcSearchTime;
    this.scanDir = Math.random() < 0.5 ? -1 : 1;
    this.spots = Math.max(1, Math.round(CFG.npcSearchSpots * this._k('memory')));
    this.guess = true;
  }

  _toPatrol() {
    this.state = 'patrol';
    this.sub = 'aim';
    this.path = null;
    this.aware = 0;
    this.draw = 0;
    this.stabT = 0;
    this.waitT = rand(0.3, 1.2);
  }

  // Услышал, откуда стреляли (или в него попали) — идёт проверять.
  alertTo(x, z) {
    if (!this.alive || this.state === 'combat') return;
    this.last.x = x;
    this.last.z = z;
    this.lastV.x = this.lastV.z = 0;
    if (this.state !== 'chase') this._say('?', '#ffffff');
    this.aware = Math.max(this.aware, 0.6);
    this._toChase();
  }

  // Попадание стрелы. Возвращает true, если враг убит.
  damage(n, fromX, fromZ) {
    if (!this.alive) return false;
    this.hp = Math.max(0, this.hp - n);
    this._drawHp();
    this._flash();
    if (this.hp <= 0) {
      this._die();
      return true;
    }
    this.stunT = this.spec.stun ?? 0.35;
    if (this.state === 'combat') {
      // босса с прицела не сбить, остальные начинают заново; того, кто с ножом, попадание сбивает с удара
      if (this.sub === 'melee') this.stabT = 0;
      else if (!this.spec.stun) { this.draw = 0; this.sub = 'aim'; }
    } else if (this.state !== 'heal') {
      this.draw = 0;
      this.alertTo(fromX, fromZ);
    }
    return false;
  }

  _flash() {
    this.flashT = 0.18;
    this._tint();
  }

  // Как враг сейчас выглядит: вспыхнул красным от попадания, синеет замороженный, клуб на голове ослеплённого.
  _tint() {
    const hex = this.flashT > 0 ? 0xff2020 : !this.alive ? 0 : this.slowT > 0 ? 0x2a6fc0 : this.hasteT > 0 ? 0x0c6a34 : 0;
    for (const m of this.mats) m.emissive.setHex(hex);
    const blind = this.blindT > 0 && this.alive;
    if (blind && !this.hood) {
      this.hood = new THREE.Mesh(geo.hood2, shared.blind);
      this.hood.position.y = CFG.npcHeadY;
      this.body.add(this.hood);
    }
    if (this.hood) this.hood.visible = blind;
  }

  // Особая стрела игрока: 'blind' — ослепить, 'ice' — заморозить. На босса действует короче.
  afflict(kind) {
    if (!this.alive) return;
    const k = this.spec.summon ? CFG.bossResist : 1;
    if (kind === 'blind') {
      this.blindT = CFG.blindTime * k;
      this.sees = false;
    } else if (kind === 'ice') {
      this.slowT = CFG.iceTime * k;
    }
    this._tint();
  }

  _die() {
    this.state = 'dead';
    this.deadT = 0;
    this.draw = 0;
    if (this.bow) this.bow.arrow.visible = false;
    if (this.grenade) this.grenade.visible = false;
    if (this.knife) this.knife.visible = false;
    if (this.aura) this.aura.visible = false;
    this.hpSprite.visible = false;
    this.blindT = this.slowT = this.hasteT = 0;
    if (this.beam) this.beam.visible = this.dot.visible = this.flare.visible = false;
    this._tint();
    // летун падает туда, что под ним: на землю или на стену
    this.vy = 0;
    this.floorY = this.fly ? this.world.topNear(this.x, this.z, 0.15, CFG.flyOver) : 0;
  }

  // n — в базовых сердечках: с ростом здоровья в кооперативе (game.hpMul) лечение растёт так же
  heal(n = 1) {
    this.hp = Math.min(this.maxHp, this.hp + Math.max(1, Math.round(n * this.game.hpMul)));
    this._drawHp();
  }

  // Удар рукой: отлетает на вектор (dx, dz) метров и на stun секунд оглушён. Крупного отбросить труднее,
  // а босса почти не оглушить.
  knock(dx, dz, stun) {
    if (!this.alive) return;
    const k = KNOCK_DAMP / (this.scale * this.scale);
    this.kx = dx * k;
    this.kz = dz * k;
    this.stunT = Math.max(this.stunT, stun * (this.spec.stun ? 0.3 : 1));
    this.stabT = 0;
    this.draw = 0;
    this.path = null;
  }

  // Сердечки над головой — сквозь стены (навык «Eagle Eye»): k — во сколько раз крупнее обычного
  // (вдали иначе не разглядеть), 0 — как обычно.
  reveal(k) {
    const s = this.hpSprite, h = 0.2 * (k || 1);
    s.material.depthTest = !k;
    s.renderOrder = k ? 40 : 0;
    s.scale.set((this.hpCanvas.width / 64) * h, h, 1);
  }

  // ---------------------------------------------------------------- движение

  _turnTo(yaw, rate, dt) {
    const d = angleDiff(yaw, this.yaw);
    const step = (rate / this.react) * dt;
    this.yaw += Math.abs(d) <= step ? d : Math.sign(d) * step;
    return Math.abs(d);
  }

  _setPath(x, z) {
    this.path = this.world.findPath(this.x, this.z, x, z, this.level);
    this.pathI = 0;
    this.stuckT = 0;
    return !!this.path;
  }

  // Длина только что построенного пути, м.
  _pathLen() {
    let len = 0, px = this.x, pz = this.z;
    for (const wp of this.path) {
      len += Math.hypot(wp.x - px, wp.z - pz);
      px = wp.x; pz = wp.z;
    }
    return len;
  }

  // Шаг вдоль пути. true — дошёл до конца (или путь пропал).
  _follow(dt, speed) {
    if (!this.path) return true;
    speed *= this._k('speed');
    let wp = this.path[this.pathI];
    let dx = wp.x - this.x, dz = wp.z - this.z, d = Math.hypot(dx, dz);
    while (d < 0.18) {
      if (++this.pathI >= this.path.length) { this.path = null; return true; }
      wp = this.path[this.pathI];
      dx = wp.x - this.x; dz = wp.z - this.z; d = Math.hypot(dx, dz);
    }
    const off = this._turnTo(Math.atan2(dx, dz), 7, dt);
    const k = off > 1.2 ? 0.25 : 1;                   // сначала развернуться, потом бежать
    const step = Math.min(d, speed * k * dt);
    const ox = this.x, oz = this.z;
    this.x += (dx / d) * step;
    this.z += (dz / d) * step;
    this.world.resolve(this, this.radius, this.minTop);
    const moved = Math.hypot(this.x - ox, this.z - oz);
    this.speed = moved / Math.max(dt, 1e-4);
    this.moving = 1;
    // упёрся — путь строим заново
    this.stuckT = moved < step * 0.3 ? this.stuckT + dt : 0;
    if (this.stuckT > 0.8) { this.path = null; return true; }
    return false;
  }

  // ------------------------------------------------------------------ кадр

  // Общее для врага и его куклы: вспышка от попадания, таймеры, падение убитого.
  // true — враг убит, на этом кадр для него закончен.
  _tick(dt) {
    if (this.flashT > 0 && (this.flashT -= dt) <= 0) this._tint();
    if (this.blindT > 0 && (this.blindT -= dt) <= 0) this._tint();
    if (this.slowT > 0 && (this.slowT -= dt) <= 0) this._tint();
    if (this.hasteT > 0 && (this.hasteT -= dt) <= 0) this._tint();
    if (this.throwT > 0) this.throwT -= dt;
    if (this.castT > 0) this.castT -= dt;
    if (this.knifeT > 0) this.knifeT -= dt;
    if (this.state !== 'dead') return false;
    this.deadT += dt;
    if (this.y > this.floorY) {
      this.vy -= CFG.gravity * dt;
      this.y = Math.max(this.floorY, this.y + this.vy * dt);
    }
    this._animate(dt);
    return true;
  }

  update(dt, ctx) {
    this.moving = 0;
    if (this._tick(dt)) return;
    if (this.fly) {
      // над невысокой стеной поднимается, за ней снова снижается
      const top = this.world.topNear(this.x, this.z, 1.15, CFG.flyOver);
      const want = Math.max(CFG.flyAlt, top + CFG.flyClear);
      this.y += clamp(want - this.y, -CFG.flyFall * dt, CFG.flyRise * dt);
    }
    if (this.minesLeft > 0) {
      // мины сбрасывает где придётся; если место не годится — попробует чуть позже
      this.mineT -= dt;
      if (this.mineT <= 0) this.mineT = this.game.dropMine(this) ? rand(CFG.mineEvery[0], CFG.mineEvery[1]) : 0.7;
    }

    this.percT -= dt;
    if (this.percT <= 0) {
      this.percT = 0.09;
      this._perceive(ctx);
    }
    const pl = ctx.player;
    const dist = Math.hypot(pl.head.x - this.x, pl.head.z - this.z);

    // замечает не мгновенно: чем дальше игрок, тем дольше нужно на него смотреть
    if (this.sees) {
      this.last.x = pl.head.x;
      this.last.z = pl.head.z;
      this.lastV.x = pl.vel.x;
      this.lastV.z = pl.vel.z;
      // в малозаметного (карты «Visibility») всматривается дольше
      const notice = lerp(CFG.npcNoticeNear, CFG.npcNoticeFar, clamp(dist / CFG.npcViewDist, 0, 1)) * this.react
        * (1 + (pl.stealth || 0) * CFG.stealthNotice);
      this.aware = Math.min(1, this.aware + dt / notice);
    } else if (this.state === 'patrol') {
      this.aware = Math.max(0, this.aware - (dt * 0.4) / this._k('memory'));
    }

    // босс время от времени зовёт подмогу, если подручных осталось мало
    if (this.spec.summon && pl.alive) {
      this.summonT -= dt;
      if (this.summonT <= 0 && this.game.summon(this)) this.summonT = this.spec.summon.every;
    }
    // шаман время от времени лечит самого раненого из соседей (некого — скоро проверит снова)
    if (this.spec.support) {
      this.supT -= dt;
      if (this.supT <= 0) this.supT = this.game.support(this) ? this.spec.support.every : 0.5;
    }

    // отлетает от удара рукой: скорость быстро гаснет, стены останавливают
    if (this.kx || this.kz) {
      this.x += this.kx * dt;
      this.z += this.kz * dt;
      this.world.resolve(this, this.radius, this.minTop);
      const damp = Math.max(0, 1 - dt * KNOCK_DAMP);
      this.kx *= damp;
      this.kz *= damp;
      if (Math.hypot(this.kx, this.kz) < 0.3) this.kx = this.kz = 0;
    }

    if (this.stunT > 0) {
      this.stunT -= dt;
      this._animate(dt);
      return;
    }

    // раненый бежит к сердечку, если видит его (но не посреди выстрела и не с ножом в руке)
    if (this.seenHeart && this.state !== 'heal'
      && (this.state !== 'combat' || (this.sub !== 'melee' && (this.sub !== 'aim' || this.draw < 0.5)))) {
      this.heart = this.seenHeart;
      this.state = 'heal';
      this.path = null;
      this.draw = 0;
    }

    switch (this.state) {
      case 'patrol': this._patrol(dt, ctx); break;
      case 'combat': this._combat(dt, ctx, dist); break;
      case 'chase': this._chase(dt, ctx); break;
      case 'search': this._search(dt, ctx); break;
      case 'heal': this._heal(dt); break;
    }
    this._animate(dt);
  }

  _patrol(dt, ctx) {
    if (this.sees && this.aware >= 1) { this._toCombat(ctx); return; }
    if (this.sees) {
      // что-то заметил — остановился и всматривается
      this._turnTo(Math.atan2(this.last.x - this.x, this.last.z - this.z), 2.5, dt);
      return;
    }
    if (this.waitT > 0) {
      this.waitT -= dt;
      this.yaw += this.scanDir * dt * 0.9;   // стоит и осматривается
      return;
    }
    if (!this.path) {
      const p = this.world.randomFree((x, z) => {
        const d = Math.hypot(x - this.x, z - this.z);
        return d > 7 && d < 30;
      }, 30);
      if (!p || !this._setPath(p.x, p.z)) { this.waitT = 0.5; return; }
    }
    if (this._follow(dt, CFG.npcWalk)) {
      this.waitT = rand(0.8, 3);
      this.scanDir = Math.random() < 0.5 ? -1 : 1;
    }
  }

  // С какого расстояния этот враг предпочитает воевать: дальше — сначала подойдёт.
  _reach() {
    if (this.spec.snipe) return this.spec.snipe.reach;
    return this.spec.bow ? CFG.npcFarDist : CFG.grenadeRange * 0.85;
  }

  // Сколько секунд без игрока в поле зрения ещё остаётся в бою. С гранатой в руке — дольше:
  // закидывает место, где видел игрока в последний раз, чтобы снести его укрытие.
  _patience() {
    return this.weapon === 'grenade' ? Math.max(CFG.npcLostTime, CFG.grenadeSiegeTime) : CFG.npcLostTime;
  }

  _combat(dt, ctx, dist) {
    this.lostT = this.sees ? 0 : this.lostT + dt;
    if (!ctx.player.alive) { this._toPatrol(); return; }
    const toLast = Math.atan2(this.last.x - this.x, this.last.z - this.z);
    const patience = this._patience();
    // пока игрока не видно, расстояния меряются до места, где он был
    const range = this.sees ? dist : Math.hypot(this.last.x - this.x, this.last.z - this.z);

    // игрок подошёл вплотную — не до стрельбы: лук убран, в руке нож
    if (this.sub !== 'melee' && this.spec.knife && this.sees && dist < CFG.knifeRange && this.knifeT <= 0) this._toMelee(ctx, dist);
    if (this.sub === 'melee') { this._melee(dt, ctx, dist); return; }

    if (this.sub === 'aim' && this.spec.snipe) { this._snipe(dt, ctx, dist, toLast, patience); return; }
    if (this.sub === 'aim') {
      const pl = ctx.player;
      const off = this._turnTo(toLast, 5, dt);
      if (this.lostT > patience) { this._toChase(); return; }

      if (this.weapon === 'grenade') {
        // гранату так далеко не докинуть — сначала подойти
        if (range > CFG.grenadeRange) {
          this.draw = 0;
          if (this._setPath(this.last.x, this.last.z)) { this.sub = 'move'; this.timer = 1.4; }
          return;
        }
        // замах идёт, даже если игрок скрылся: граната перелетит через стену или разнесёт её
        if (off < 0.3) {
          if (this.draw === 0) this.game.sfx.fuse(this._vol());
          this.draw = Math.min(1, this.draw + dt / this.drawTime);
          if (this.draw >= 1) this._throw(ctx);
        }
        return;
      }

      this.aimPitch = ballisticPitch(CFG.npcArrowSpeed, dist, pl.head.y - 0.3 - this.y - 1.4 * this.scale);
      if (this.sees && off < 0.15) {
        if (this.draw === 0) this.game.sfx.creak(this._vol() * 0.6);
        this.draw = Math.min(1, this.draw + dt / this.drawTime);
        if (this.draw >= 1) {
          this.holdT -= dt;
          if (this.holdT <= 0) this._shoot(ctx);
        }
      } else if (!this.sees) {
        this.draw = Math.max(0, this.draw - dt * 0.4);
      }
      return;
    }

    if (this.sub === 'recover') {
      this._turnTo(toLast, 5, dt);
      this.timer -= dt;
      if (this.timer > 0) return;
      if (this.lostT > patience) { this._toChase(); return; }
      if (range > this._reach() && this._setPath(this.last.x, this.last.z)) {
        this.sub = 'move';
        this.timer = 2.2;
      } else if (Math.random() < CFG.npcStrafeChance && this._strafe()) {
        this.sub = 'move';
        this.timer = 1.8;
      } else {
        this._startAim(ctx);
      }
      return;
    }

    // 'move' — сменить позицию или подойти ближе
    this.timer -= dt;
    if (this._follow(dt, CFG.npcRun) || this.timer <= 0 || (dist < this._reach() * 0.7 && this.sees && this.timer < 1.2)) {
      this.path = null;
      if (this.lostT > patience + 0.6) this._toChase();
      else this._startAim(ctx);
    }
  }

  // За нож берётся, только если до игрока есть короткая дорога (он не за длинной стеной).
  _toMelee(ctx, dist) {
    const h = ctx.player.head;
    const len = this._setPath(h.x, h.z) ? this._pathLen() : Infinity;
    if (len > Math.max(6, dist * 2.5)) {
      this.path = null;
      this.knifeT = 1.5;
      return;
    }
    this.sub = 'melee';
    this.draw = 0;
    this.stabT = 0;
    this.repathT = 0.25;
    this.game.sfx.unsheathe(this._vol());
  }

  // Бежит на игрока с ножом; добежав, бьёт: замах (knifeWind), удар, пауза (knifeCooldown).
  _melee(dt, ctx, dist) {
    const h = ctx.player.head;
    const reach = CFG.knifeReach * this.scale;
    if (this.stabT > 0) {
      this._turnTo(Math.atan2(h.x - this.x, h.z - this.z), 8, dt);
      const before = this.stabT;
      this.stabT -= dt;
      if (before > this.stabCd && this.stabT <= this.stabCd) {
        // момент удара: достал, если игрок не отскочил и между ними нет стены
        this.game.sfx.slash(this._vol());
        _eye.set(this.x, this.y + 1.25 * this.scale, this.z);
        if (dist < reach + 0.35 && this.world.los(_eye, h)) this.game.stab(this);
      }
      return;
    }
    if (dist > CFG.knifeLeave || this.lostT > CFG.npcLostTime) {
      // далеко отбежал или скрылся — снова за лук
      this.path = null;
      if (this.lostT > CFG.npcLostTime) this._toChase();
      else this._startAim(ctx);
      return;
    }
    if (dist <= reach && this.sees) {
      this.path = null;
      this.stabWind = CFG.knifeWind * this.react;
      this.stabCd = Math.max(0.35, CFG.knifeCooldown * this._k('reload')); // короче выпад не успеет доиграть
      this.stabT = this.stabWind + this.stabCd;
      return;
    }
    this.repathT -= dt;
    if (!this.path || this.repathT <= 0) {
      this.repathT = 0.25;
      if (this.world.walkable(this.x, this.z, h.x, h.z)) {
        this.path = [{ x: h.x, z: h.z }];
        this.pathI = 0;
        this.stuckT = 0;
      } else if (!this._setPath(h.x, h.z)) {
        this.knifeT = 1.5;
        this._startAim(ctx);
        return;
      }
    }
    this._follow(dt, CFG.knifeRun);
  }

  // Шаг в сторону: точка в 2–4 м поперёк направления на игрока, до которой можно дойти по прямой.
  _strafe() {
    const dx = this.last.x - this.x, dz = this.last.z - this.z, d = Math.hypot(dx, dz) || 1;
    const side = Math.random() < 0.5 ? -1 : 1;
    for (const s of [side, -side]) {
      const len = rand(2, 4);
      const x = this.x + (-dz / d) * s * len, z = this.z + (dx / d) * s * len;
      if (!this.world.blockedAt(x, z, this.level) && this.world.walkable(this.x, this.z, x, z, this.level)) {
        this.path = [{ x, z }];
        this.pathI = 0;
        this.stuckT = 0;
        return true;
      }
    }
    return false;
  }

  // Упреждение по движущемуся игроку: 0 — целит туда, где он сейчас, 1 — туда, где окажется.
  // Растёт по раундам и от уровня сложности; каждый выстрел — случайная доля от этого.
  _lead(ctx) {
    return Math.min(1, lerp(CFG.npcLead[0], CFG.npcLead[1], ctx.ramp) * this._k('lead')) * Math.random();
  }

  _shoot(ctx) {
    const pl = ctx.player, s = this.scale;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // точка выстрела — примерно там, где лук: перед левым плечом
    const start = _v.set(this.x + (sin * 0.7 + cos * SHOULDER_X) * s, this.y + 1.4 * s, this.z + (cos * 0.7 - sin * SHOULDER_X) * s);
    const v = CFG.npcArrowSpeed;
    const flight = Math.hypot(pl.head.x - start.x, pl.head.z - start.z) / (v * 0.95);
    const lead = this._lead(ctx);
    const tx = pl.head.x + pl.vel.x * flight * lead, tz = pl.head.z + pl.vel.z * flight * lead;
    const ty = Math.max(0.5, pl.head.y - 0.3);
    const dx = tx - start.x, dz = tz - start.z, d = Math.hypot(dx, dz);
    const spread = lerp(CFG.npcSpread[0], CFG.npcSpread[1], ctx.ramp) * this._k('spread');
    const pitch = ballisticPitch(v, d, ty - start.y) + gauss() * spread * 0.6;
    const yaw = Math.atan2(dx, dz) + gauss() * spread;
    const vel = _v2.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(v);

    this.draw = 0;
    this.sub = 'recover';
    this.timer = rand(CFG.npcCooldown[0], CFG.npcCooldown[1]) * this._k('reload');
    // прямо перед луком стена — не стреляем в неё, а меняем позицию
    _pt.copy(vel).multiplyScalar(Math.min(d, 2.5) / v).add(start);
    if (!this.world.los(start, _pt)) {
      this.timer = 0.15;
      return;
    }
    this.game.arrows.spawn(start, vel, this);
    this.game.sfx.twang(this.game.arrows.volumeAt(start) * 0.8);
  }

  // Снайпер целится. Пока лук натягивается (snipe.wind секунд), он поворачивается за целью — и луч прицела
  // вместе с ним; потерял её из виду — отпускает тетиву. Натянул — замирает на snipe.lock секунд (луч
  // разгорается), и затем стреляет точно по лучу: кто за это время ушёл с линии, в того не попадёт.
  _snipe(dt, ctx, dist, toLast, patience) {
    const S = this.spec.snipe, h = ctx.player.head;
    if (this.draw >= 1) {
      this.holdT -= dt;
      if (this.holdT <= 0) this._snipeShot();
      return;
    }
    const off = this._turnTo(this.sees ? Math.atan2(h.x - this.x, h.z - this.z) : toLast, 5, dt);
    if (this.lostT > patience) { this._toChase(); return; }
    if (!this.sees) {
      this.draw = Math.max(0, this.draw - dt * 0.8);
      return;
    }
    this.aimPitch = Math.atan2(Math.max(0.5, h.y - 0.3) - this.y - this.headY, Math.max(dist, 0.5));
    if (off > 0.1) return;
    if (this.draw === 0) this.game.sfx.charge(this._vol());
    this.draw = Math.min(1, this.draw + dt / this.drawTime);
    if (this.draw >= 1) {
      this.holdT = S.lock * this.react;
      this.aimDist = dist;
      this.game.sfx.lock(Math.max(0.3, this._vol()));
    }
  }

  // Выстрел снайпера: быстрая стрела по лучу прицела (с поправкой на то, что в полёте она чуть просядет).
  _snipeShot() {
    const S = this.spec.snipe, s = this.scale, p = this.aimPitch;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const start = _v.set(this.x, this.y + this.headY, this.z);
    start.x += sin * Math.cos(p) * 0.7 * s;
    start.y += Math.sin(p) * 0.7 * s;
    start.z += cos * Math.cos(p) * 0.7 * s;
    const d = Math.max(1, this.aimDist - 0.7 * s);
    const pitch = ballisticPitch(S.speed, d, Math.tan(p) * d);
    const vel = _v2.set(sin * Math.cos(pitch), Math.sin(pitch), cos * Math.cos(pitch)).multiplyScalar(S.speed);
    this.draw = 0;
    this.sub = 'recover';
    this.timer = rand(CFG.npcCooldown[0], CFG.npcCooldown[1]) * this._k('reload');
    this.game.arrows.spawn(start, vel, this);
    this.game.sfx.snipe(Math.max(0.25, this.game.arrows.volumeAt(start)));
  }

  // Луч прицела снайпера (и у врага, и у его куклы): виден, пока тот целится, — от глаза вдоль взгляда
  // до первой стены или земли, а если на пути игрок — до его груди (сквозь игрока луч не идёт: иначе
  // тот, в кого целятся, видел бы у себя под носом одну красную полосу).
  // Тонкий, пока лук натягивается; прицел взят — яркий и толстый.
  _aimBeam() {
    const on = this.state === 'combat' && this.sub === 'aim' && this.weapon === 'bow' && this.draw > 0.03 && this.stunT <= 0;
    this.beam.visible = this.dot.visible = this.flare.visible = on;
    if (!on) return;
    const s = this.scale, p = this.aimPitch, cp = Math.cos(p), sp = Math.sin(p);
    const dir = _v2.set(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp);
    const from = _eye.set(this.x, this.y + this.headY, this.z).addScaledVector(dir, BEAM_FROM * s);
    const t = this.world.segmentHit(from, _pt.copy(from).addScaledVector(dir, BEAM_MAX));
    let len = BEAM_MAX * Math.min(1, t);
    if (sp < -1e-4) len = Math.min(len, from.y / -sp);
    const g = this.game;
    let onPlayer = false;
    for (const pl of [g.me, ...g.others]) {
      if (!pl || pl.alive === false || pl.present === false) continue;
      const hx = pl.head.x - from.x, hz = pl.head.z - from.z;
      const c2 = Math.max(cp * cp, 1e-3);
      const along = (hx * dir.x + hz * dir.z) / c2;                          // расстояние вдоль луча до игрока
      const side = Math.abs(hx * dir.z - hz * dir.x) / Math.max(cp, 1e-3);   // …и насколько луч проходит мимо него
      if (along > 0.5 && along - 0.3 < len && side < 0.45 && Math.abs(from.y + sp * along - pl.head.y + 0.4) < 0.9) {
        len = along - 0.3;
        onPlayer = true;
      }
    }
    const hot = this.draw >= 0.999, w = (hot ? 0.06 : 0.025) / s;
    this.beam.material = hot ? shared.beamHot : shared.beam;
    this.beam.rotation.x = -p;
    this.beam.scale.set(w, w, len / s);
    this.dot.position.set(0, CFG.npcHeadY + (sp * len) / s, BEAM_FROM + (cp * len) / s);
    this.dot.scale.setScalar((onPlayer ? 0.14 : hot ? 0.55 : 0.3) / s);   // на груди игрока — маленькая точка, а не зарево
    // блик у глаза разгорается вместе с натягом, а когда прицел взят — вспыхивает
    this.flare.scale.setScalar((hot ? 1.3 : 0.35 + this.draw * 0.45) / s);
  }

  // Бросок гранаты по крутой дуге в ноги игроку (с упреждением и разбросом).
  _throw(ctx) {
    const pl = ctx.player, s = this.scale;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // рука над правым плечом
    const start = _v.set(this.x + (sin * 0.25 - cos * SHOULDER_X) * s, this.y + (SHOULDER_Y + 0.5) * s, this.z + (cos * 0.25 + sin * SHOULDER_X) * s);
    const g = CFG.gravity, pitch = CFG.grenadePitch * DEG;
    const cosP = Math.cos(pitch), tanP = Math.tan(pitch);
    const h = 0.1 - start.y;
    // скорость, при которой дуга под заданным углом приходит в точку на расстоянии d
    const speedFor = (d) => Math.sqrt((g * d * d) / (2 * cosP * cosP * (d * tanP - h)));

    let tx = this.last.x, tz = this.last.z;
    let d = Math.max(1.5, Math.hypot(tx - start.x, tz - start.z));
    const flight = d / (speedFor(d) * cosP);
    const lead = this.sees ? this._lead(ctx) : 0;
    const scatter = CFG.grenadeSpread * this._k('spread');
    tx += pl.vel.x * flight * lead + gauss() * scatter;
    tz += pl.vel.z * flight * lead + gauss() * scatter;
    const dx = tx - start.x, dz = tz - start.z;
    d = clamp(Math.hypot(dx, dz), 1.5, CFG.grenadeRange * 1.25);
    const v = speedFor(d), yaw = Math.atan2(dx, dz);
    const vel = _v2.set(Math.sin(yaw) * cosP, Math.sin(pitch), Math.cos(yaw) * cosP).multiplyScalar(v);

    this.draw = 0;
    this.throwT = 0.3;
    this.sub = 'recover';
    this.timer = rand(CFG.grenadeCooldown[0], CFG.grenadeCooldown[1]) * this.spec.react * this._k('reload');
    // вплотную к высокой стене граната взорвётся у самого бросающего — лучше сменить позицию
    _pt.copy(vel).multiplyScalar(1.4 / v).add(start);
    if (!this.world.los(start, _pt)) {
      this.timer = 0.15;
      return;
    }
    this.game.grenades.spawn(start, vel, this);
    this.game.sfx.toss(this.game.arrows.volumeAt(start));
  }

  // Бежит туда, где в последний раз видел игрока (или откуда прилетела стрела).
  _chase(dt, ctx) {
    if (this.sees) { this._toCombat(ctx, this.aware >= 1); return; }
    this.repathT -= dt;
    if (!this.path) {
      // repathT > 0 — путь только что строили, и он оборвался: дороги туда нет
      if (Math.hypot(this.last.x - this.x, this.last.z - this.z) < 1.2 || this.repathT > 0 || !this._setPath(this.last.x, this.last.z)) {
        this._toSearch();
        return;
      }
      this.repathT = 0.6;
    }
    if (this._follow(dt, CFG.npcRun) && Math.hypot(this.last.x - this.x, this.last.z - this.z) < 1.5) this._toSearch();
  }

  // Ищет игрока вокруг места, где его потерял: осмотрелся — перебежал к следующему месту — снова осмотрелся.
  // Проверив всё, что собирался, машет рукой и возвращается к патрулю.
  _search(dt, ctx) {
    if (this.sees) { this._toCombat(ctx, this.aware >= 1); return; }
    if (this.path) {
      if (this._follow(dt, CFG.npcRun)) {
        this.timer = CFG.npcSearchTime;
        this.scanDir = Math.random() < 0.5 ? -1 : 1;
      }
      return;
    }
    this.yaw += this.scanDir * dt * 2.3;
    this.timer -= dt;
    if (this.timer > 0) return;
    if (this.spots > 0) {
      this.spots--;
      if (this._nextSpot()) return;
    }
    if (this.aware >= 1) this._say('?', '#ffffff');
    this._toPatrol();
  }

  // Куда заглянуть дальше. Первым делом — туда, куда игрок шёл, когда пропал из виду; потом — в места
  // неподалёку от того, где его видели, которых отсюда не видно (за стенами). false — идти некуда.
  // Где игрок на самом деле, враг не знает: выбор только по карте.
  _nextSpot() {
    const L = this.last, w = this.world;
    let p = null;
    if (this.guess) {
      this.guess = false;
      const v = Math.hypot(this.lastV.x, this.lastV.z);
      if (v > 0.5) {
        const d = rand(3, 6);
        p = w.nearestFree(L.x + (this.lastV.x / v) * d, L.z + (this.lastV.z / v) * d);
      }
    }
    for (let i = 0; i < 3; i++) {
      if (!p) {
        _eye.set(this.x, this.y + this.headY, this.z);
        p = w.randomFree((x, z) => {
          const d = Math.hypot(x - L.x, z - L.z);
          return d > 2 && d < CFG.npcSearchRadius && Math.hypot(x - this.x, z - this.z) > 2.5 && !w.los(_eye, _pt.set(x, 1.2, z));
        }, 40);
      }
      if (p && Math.hypot(p.x - this.x, p.z - this.z) > 1.5 && this._setPath(p.x, p.z) && this._pathLen() <= CFG.npcSearchPath) return true;
      p = null;
    }
    this.path = null;
    return false;
  }

  _heal(dt) {
    const h = this.heart;
    if (!h || h.taken || this.hp >= this.maxHp) {
      this.heart = null;
      this.path = null;
      if (this.aware >= 1) { this.state = 'chase'; } else this._toPatrol();
      return;
    }
    if (Math.hypot(h.x - this.x, h.z - this.z) < 0.7 * this.scale) {
      this.game.takeHeart(h, this);
      return;
    }
    if (!this.path && !this._setPath(h.x, h.z)) { this.heart = null; return; }
    this._follow(dt, CFG.npcRun);
  }

  // --------------------------------------------------------------- анимация

  _animate(dt) {
    this._place();
    const body = this.body;

    if (this.state === 'dead') {
      // падает на спину, потом уходит в землю
      const fall = Math.min(1, this.deadT / 0.45);
      body.rotation.x = -fall * fall * (Math.PI / 2);
      body.position.y = 0.12 * fall - Math.max(0, this.deadT - 4.5) * 0.25;
      return;
    }
    if (this.beam) this._aimBeam();

    if (this.aura) this.aura.material.opacity = 0.36 + Math.sin(this.game.time * 3 + this.x) * 0.12;
    const walking = this.moving > 0;
    let swing = 0;
    if (this.fly) {
      // машет крыльями, ноги висят; в полёте корпус наклонён вперёд
      this.phase += dt * (walking ? 15 : 11);
      const flap = Math.sin(this.phase);
      this.wingL.rotation.set(0, -0.35, 0.2 + flap * 0.6);
      this.wingR.rotation.set(0, 0.35, -0.2 - flap * 0.6);
      const hang = walking ? 0.45 : 0.12;
      this.legL.rotation.x += (hang + flap * 0.05 - this.legL.rotation.x) * Math.min(1, dt * 8);
      this.legR.rotation.x += (hang * 0.7 - flap * 0.05 - this.legR.rotation.x) * Math.min(1, dt * 8);
      body.position.y = -flap * 0.05;
      const lean = this.stunT > 0 ? -0.18 : walking ? 0.22 : 0;
      body.rotation.x += (lean - body.rotation.x) * Math.min(1, dt * 8);
    } else {
      if (walking) this.phase += dt * (3 + this.speed * 3.2);
      swing = walking ? Math.sin(this.phase) * 0.65 : 0;
      this.legL.rotation.x += (swing - this.legL.rotation.x) * Math.min(1, dt * 14);
      this.legR.rotation.x += (-swing - this.legR.rotation.x) * Math.min(1, dt * 14);
      body.position.y = walking ? Math.abs(Math.cos(this.phase)) * 0.035 : 0;
      body.rotation.x = this.stunT > 0 ? -0.18 : 0;
    }

    const aiming = this.state === 'combat' && this.sub === 'aim';
    const bowUp = aiming && this.weapon === 'bow';
    this.aimK += ((bowUp ? 1 : 0) - this.aimK) * Math.min(1, dt * 9);
    const carry = -0.35 - swing * 0.3;
    this.armL.rotation.x = lerp(carry, -Math.PI / 2 - this.aimPitch, this.aimK);
    if (this.bow) {
      this.bow.setDraw(bowUp ? this.draw * 0.45 : 0);
      this.bow.arrow.visible = bowUp;
    }

    const winding = aiming && this.weapon === 'grenade';
    if (this.grenade) this.grenade.visible = winding;
    const melee = this.state === 'combat' && this.sub === 'melee';
    if (this.knife) this.knife.visible = melee;
    let armLen = ARM_LEN;
    if (this.bow && this.aimK > 0.4) {
      // кисть правой руки — на тетиве
      body.updateWorldMatrix(true, true);
      const nock = body.worldToLocal(this.bow.nock.getWorldPosition(_v)).sub(this.armR.position);
      armLen = nock.length();
      this.armR.quaternion.setFromUnitVectors(DOWN, nock.divideScalar(armLen));
    } else if (melee) {
      // нож перед собой; удар — локоть назад (рука короче), затем выпад на всю длину и обратно
      let a = -1.05 + swing * 0.12, len = 0.82;
      if (this.stabT > this.stabCd) {
        const k = 1 - (this.stabT - this.stabCd) / this.stabWind;
        a = lerp(a, -0.5, k);
        len = lerp(len, 0.5, k);
      } else if (this.stabT > 0) {
        const t = this.stabCd - this.stabT;                             // сколько прошло с удара
        const k = t < 0.1 ? t / 0.1 : 1 - clamp((t - 0.22) / 0.3, 0, 1);
        a = lerp(t < 0.1 ? -0.5 : -1.05, -1.5, k);
        len = lerp(t < 0.1 ? 0.5 : 0.82, 1.3, k);
      }
      this.armR.quaternion.setFromAxisAngle(X_AXIS, a);
      armLen = ARM_LEN * len;
    } else if (this.castT > 0) {
      // шаман лечит: рука вскинута вверх
      this.armR.quaternion.setFromAxisAngle(X_AXIS, -2.9);
    } else if (winding || this.throwT > 0) {
      // замах: рука с гранатой уходит вверх и назад, после броска — резко вперёд
      const a = this.throwT > 0 ? lerp(-1.1, -3.3, this.throwT / 0.3) : lerp(-0.4, -3.3, Math.min(1, this.draw * 1.6));
      this.armR.quaternion.setFromAxisAngle(X_AXIS, a);
    } else {
      this.armR.quaternion.setFromAxisAngle(X_AXIS, swing * 0.5);
    }
    this.armRMesh.scale.y = armLen;
    this.handR.position.y = -armLen;
  }

  // ------------------------------------------------------------ сетевая игра
  //
  // Думает за врагов один игрок — хост. Остальным он несколько раз в секунду шлёт снимок: где враг и что
  // делает (pack). У гостей враг — кукла: ничего не решает, а плавно идёт за снимками (sync, follow)
  // и играет ту же анимацию. Выстрелы, броски, раны и смерть приходят отдельными событиями.

  // Хост: поза и состояние — NPC_FLOATS чисел в out, начиная с o.
  pack(out, o) {
    out[o] = this.id;
    out[o + 1] = this.x;
    out[o + 2] = this.y;
    out[o + 3] = this.z;
    out[o + 4] = this.yaw;
    out[o + 5] = STATES.indexOf(this.state) | (SUBS.indexOf(this.sub) << 3) | (this.weapon === 'grenade' ? 32 : 0)
      | (this.moving > 0 ? 64 : 0) | (this.stunT > 0 ? 128 : 0) | (this.blindT > 0 ? 256 : 0) | (this.slowT > 0 ? 512 : 0)
      | (this.hasteT > 0 ? 1024 : 0);
    out[o + 6] = this.draw;
    out[o + 7] = this.aimPitch;
    out[o + 8] = this.speed;
    out[o + 9] = this.stabT;
  }

  // Гость: снимок с хоста — те же числа из f, начиная с o.
  sync(f, o) {
    if (!this.alive) return;
    const bits = f[o + 5];
    const state = STATES[bits & 7], sub = SUBS[(bits >> 3) & 3], weapon = bits & 32 ? 'grenade' : 'bow';
    if (state === 'dead') return;   // о смерти сообщает отдельное событие (setHp)
    this.tx = f[o + 1];
    this.ty = f[o + 2];
    this.tz = f[o + 3];
    this.tyaw = f[o + 4];
    const draw = f[o + 6];
    // реплики и звуки, которые на хосте даёт сам ИИ
    if (state === 'combat' && (this.state === 'patrol' || this.state === 'heal')) {
      this._say('!', '#ffd23d');
      this.game.sfx.alert(this._vol());
    } else if (state === 'chase' && this.state === 'patrol') {
      this._say('?', '#ffffff');
    }
    if (state === 'combat' && sub === 'melee' && this.sub !== 'melee') this.game.sfx.unsheathe(this._vol());
    if (state === 'combat' && sub === 'aim' && draw > 0 && this.tdraw === 0) {
      if (weapon === 'grenade') this.game.sfx.fuse(this._vol());
      else if (this.spec.snipe) this.game.sfx.charge(this._vol());
      else this.game.sfx.creak(this._vol() * 0.6);
    }
    // снайпер взял прицел
    if (this.spec.snipe && state === 'combat' && sub === 'aim' && draw >= 0.999 && this.tdraw < 0.999) this.game.sfx.lock(Math.max(0.3, this._vol()));
    this.state = state;
    this.sub = sub;
    this.weapon = weapon;
    this.tdraw = draw;
    this.aimPitch = f[o + 7];
    this.speed = f[o + 8];
    this.walks = !!(bits & 64);
    if (bits & 128) this.stunT = Math.max(this.stunT, 0.12);
    // ослеплён и заморожен — пока так говорит хост (свои таймеры кукла не ведёт: запас с избытком)
    const blind = !!(bits & 256), slow = !!(bits & 512), haste = !!(bits & 1024);
    if (blind !== this.blindT > 0 || slow !== this.slowT > 0 || haste !== this.hasteT > 0) {
      this.blindT = blind ? 60 : 0;
      this.slowT = slow ? 60 : 0;
      this.hasteT = haste ? 60 : 0;
      this._tint();
    }
    const stab = f[o + 9];
    if (stab > 0 && this.stabT <= 0) {
      // длительности замаха и паузы — те же, что считает хост (_melee)
      this.stabWind = CFG.knifeWind * this.react;
      this.stabCd = Math.max(0.35, CFG.knifeCooldown * this._k('reload'));
    }
    // между снимками удар отсчитывает сама кукла; снимок поправляет её, только если она заметно разошлась с хостом
    if (stab <= 0 || this.stabT <= 0 || Math.abs(stab - this.stabT) > 0.2) this.stabT = stab;
  }

  // Гость: хост сообщил, сколько здоровья осталось (0 — убит).
  setHp(hp) {
    if (!this.alive) return;
    const hurt = hp < this.hp;
    this.hp = hp;
    this._drawHp();
    if (hurt) this._flash();
    if (hp <= 0) this._die();
    else if (hurt) this.stunT = this.spec.stun ?? 0.35;
  }

  // Гость: кадр куклы — плавно к последнему снимку.
  follow(dt) {
    if (this._tick(dt)) return;
    if (this.stunT > 0) this.stunT -= dt;
    const dx = this.tx - this.x, dz = this.tz - this.z;
    const k = dx * dx + dz * dz > 25 ? 1 : Math.min(1, dt * 12);   // унесло далеко — сразу на место
    this.x += dx * k;
    this.y += (this.ty - this.y) * k;
    this.z += dz * k;
    this.yaw += angleDiff(this.tyaw, this.yaw) * k;
    this.draw += (this.tdraw - this.draw) * Math.min(1, dt * 16);
    if (this.stabT > 0) {
      const before = this.stabT;
      this.stabT -= dt;
      if (before > this.stabCd && this.stabT <= this.stabCd) this.game.sfx.slash(this._vol());
    }
    this.moving = this.walks ? 1 : 0;
    this._animate(dt);
  }
}
