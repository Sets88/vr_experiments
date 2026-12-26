import * as THREE from 'three';
import { compile } from '../../engine/js/batch.js';
import { joint } from '../../engine/js/joint.js';
import { ITEMS, WEAPONS, SLOTS, THROWN, HEAL, MAX_HP, TOOLS, AMMO, ARROWS, ARROW_IDS, ammoFor, modelOf, nadeBoxes, NADE } from './items.js';
import { gunStats, cond as gunCond, magCap, plainGun, hasLaser, gunName, GRADES, rollGrade } from './guns.js';
import { FOOD } from './needs.js';
import { BUILD } from './shelter.js';
import { NOISE } from './stealth.js';
import { POSE } from '../../engine/js/hands.js';
import { overShoulder as behind } from './pull.js';
import { holdMatrix, holdFist } from './carry.js';
import { GUNS, MELEE, XBOW } from './arsenal.js';
import { rollFx, fxMod, hitFx, fxClass } from './affix.js';

// Оружие игрока: пять мест (два самодельных — нож, бита, лук; три огнестрельных), удар, выстрел, лук, бросок,
// перевязка. В сумке оружие не лежит.
//
// В шлеме оружие в правой руке (лук — в левой). Клинком и битой бьют рукой: урон — от скорости конца. Пистолет
// стреляет курком; перезарядка руками: хват рукой с пистолетом сбрасывает магазин, левая рука берёт новый из-за
// плеча и подносит к рукояти, потом берёт затвор и оттягивает его. Лук: правая рука берёт тетиву хватом,
// оттягивает и отпускает. Вещь для броска — в правой руке: курок бросает её со скоростью руки.
// На экране: левая кнопка — удар, выстрел, натянуть лук (держать и отпустить), замах броска; R — перезарядка.
//
// Модели (arsenal.js): клинок и бита — рукоять вдоль +Y от кулака; в шлеме кисть наклонена, как инструменты
// Frontier, а рукоять лежит в кулаке наискось — конец уходит вперёд, по линии руки, а не под прямым углом к ней.
// Огнестрел — ствол в −Z: затвор ходит при выстреле и стоит открытым на пустом магазине, спуск и курок
// двигаются за пальцем, барабан поворачивается, гильзы вылетают из окна. Лук — плечи вдоль Y, стрела летит в −Z,
// тетива со стороны +Z.

const C = { steel: 0x9aa1a9, dark: 0x1c1d20, wood: 0xa67c49, woodD: 0x6b4630, gun: 0x2b2f38, slide: 0x3a3f4a, grip: 0x1c1a18, brass: 0xc9a23a, string: 0xe6dfc8, red: 0xb8372f };
const M = {
  bow: compile([[0, 0, 0, 0.032, 0.2, 0.042, 0x4a3220], ...[1, -1].flatMap((q) => [[0, q * 0.17, -0.008, 0.024, 0.16, 0.024, C.wood], [0, q * 0.31, 0.012, 0.021, 0.15, 0.022, C.wood], [0, q * 0.44, 0.05, 0.018, 0.15, 0.02, C.wood]])]),
  arrow: compile([[0, 0, -0.3, 0.012, 0.012, 0.64, C.wood, 'z'], [0, 0, -0.63, 0.02, 0.012, 0.05, C.steel], [0, 0, 0, 0.04, 0.004, 0.08, C.red], [0, 0, 0, 0.004, 0.04, 0.08, C.red]]),
};
// стрелы каждого класса — свой цвет наконечника и оперения (M.arrow — обычная)
const arrowM = (a) => compile([[0, 0, -0.3, 0.012, 0.012, 0.64, C.wood, 'z'], [0, 0, -0.63, 0.02, 0.012, 0.05, a.tip], [0, 0, 0, 0.04, 0.004, 0.08, a.fl], [0, 0, 0, 0.004, 0.04, 0.08, a.fl]]);
const AM = Object.fromEntries(ARROW_IDS.map((id) => [id, id === 'arrow' ? M.arrow : arrowM(ARROWS[id])]));
for (const [id, m] of Object.entries(MELEE)) M[id] = compile(m.boxes);
M.xbow = compile(XBOW.body);
// Насколько тяжела ударная часть (кг-эквивалент): толчок машины — скорость конца × это.
const MASS = { knife: 0.25, blade: 0.4, machete: 0.6, spear: 0.7, club: 0.9, bat: 1.1, hammer: 0.8, crowbar: 1.2, sledge: 1.8, cleaver: 0.7 };
const TIP = Object.fromEntries(Object.entries(MELEE).map(([id, m]) => [id, m.tip]));
// Огнестрел: модели в осях пистолета (ствол в −Z, рукоять в кулаке), см. arsenal.js.
const GUNM = {};
for (const [id, g] of Object.entries(GUNS)) {
  const part = (p) => (p ? { at: p.at, C: compile(p.boxes), swing: p.swing || 0, cock: p.cock || 0 } : null);
  GUNM[id] = { ...g, body: compile(g.body), slide: compile(g.slide), mag: g.mag ? compile(g.mag) : null, cyl: g.cyl ? compile(g.cyl) : null, trigger: part(g.trigger), hammer: part(g.hammer), magTilt: g.magTilt || 0 };
}
const CASE = compile([[0, 0, 0, 0.009, 0.009, 0.02, 0xc9a23a, 'z']]), SHELL = compile([[0, 0, 0, 0.019, 0.019, 0.06, 0xb8372f, 'z'], [0, 0, 0.024, 0.02, 0.02, 0.014, 0xc9a23a, 'z']]);
// граната в руке и в полёте (ось Y — вперёд, к головке) и стреляная гильза
const NADEM = Object.fromEntries(Object.keys(NADE).map((id) => [id, compile(nadeBoxes(id))])), NCASE = compile([[0, 0, 0, 0.042, 0.042, 0.048, 0x9aa1a9, 'z']]);
const hasSil = (q) => q.a.includes('att_sil') || q.a.includes('att_hush'), hasScope = (q) => q.a.includes('att_scope') || q.a.includes('att_owl');
const ATTM = { att_sil: [0.034, 0.034, 0.15], att_scope: [0.03, 0.03, 0.15] };
const BRACE = 0.17;
const SUPPORT = 0.15;
// Отдача в шлеме: [подброс ствола, рад; ход назад, м] в самый миг выстрела, дальше гаснет за четверть секунды.
const REC = { pistol: [0.3, 0.03], revolver: [0.42, 0.035], smg: [0.12, 0.018], carbine: [0.1, 0.025], rifle: [0.16, 0.04], shotgun: [0.24, 0.05], launcher: [0.34, 0.06] };      // с такого расстояния от кулака вторая рука берётся под пистолет      // с такого расстояния вторая рука берётся за цевьё
// Инструмент в руке: им работают (молоток — по постройкам, лом — по мебели), а в крайности и бьют.
const TOOLW = {
  hammer: { kind: 'melee', tool: 'hammer', dmg: 9, reach: 1.9, swing: 0.45, noise: 7 },
  crowbar: { kind: 'melee', tool: 'crowbar', dmg: 16, reach: 2.2, swing: 0.7, noise: 7, knock: true },
};
const BOW = { tip: 0.5, rest: 0.1, pull: 0.55, grab: 0.17 };
// стрела в пальцах, взятая из-за плеча: вдоль указательного, хвостом к ладони
const ARROW_IN_HAND = new THREE.Matrix4().makeTranslation(0, 0.01, 0.12);
// Кисть с холодным и инструментом наклонена к контроллеру на TILT, рукоять в кулаке — ещё на DIAG наискось:
// вместе конец смотрит вперёд по руке (90° к рукояти контроллера), а кулак обхватывает рукоять почти поперёк,
// как в жизни. Только DIAG (40°) выглядело неестественно — рукоять шла через кулак по диагонали.
const TILT = new THREE.Matrix4().makeRotationX(-65 * Math.PI / 180), TILT_BOW = new THREE.Matrix4().makeRotationX(-50 * Math.PI / 180);
const G = 9.8;
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m4 = new THREE.Matrix4(), _s = new THREE.Vector3(1, 1, 1);
const _md = new THREE.Matrix4();      // матрица оружия на экране: _m дальше идёт под магазин и курок — её затёрло бы
const _m3 = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _c = new THREE.Vector3(), _e = new Float64Array(16), _e2 = new Float64Array(16);
const IDENT = new THREE.Matrix4().elements;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Зона за плечом (pull.js): отсюда свободная рука берёт магазин.
const overShoulder = (pos, head, yaw) => behind(pos.x, pos.y, pos.z, head.x, head.y, head.z, yaw);

// Где на оружии лежит ладонь: [высота по рукояти, вперёд-назад]. Кисть рисуется по оружию, а не по контроллеру:
// рукоять проходит через кулак (ось кулака — Y кисти, у ладони — в трёх сантиметрах от середины кисти), поэтому
// оружие выглядит взятым, а не приклеенным. Положение кисти в мире остаётся настоящим — сдвигается оружие.
const GRIP = { bow: [0, 0], xbow: XBOW.grip };
for (const [id, m] of Object.entries(MELEE)) GRIP[id] = [m.grip, 0];
for (const [id, g] of Object.entries(GUNS)) GRIP[id] = g.grip;
// Рукоять холодного в кулаке — чуть наискось: конец наклонён вперёд, к пальцам (−Z кисти).
const DIAG = new THREE.Matrix4().makeRotationX(-25 * Math.PI / 180);
const PALM = 0.03, KNUCK = 0.018;
const POSE_GUN = { f: [0.45, 1, 1, 1], t: 0.75 }, POSE_FIRE = { f: [0.8, 1, 1, 1], t: 0.75 };

export class Arms {
  constructor(game, data) {
    this.g = game;
    this.slots = [null, null, null, null, null];
    this.st = [null, null, null, null, null];       // у пистолета: { mag — патронов в магазине (−1 — магазина нет), ch — патрон в патроннике }
    this.sel = -1;                                    // −1 — пустые руки, 0…4 — место, 5 — вещь для броска
    this.throwId = null;
    this.toolId = null;                               // 7 — инструмент в руке (молоток, лом)
    this.wear = [0, 0, 0, 0, 0];                      // сколько ударов или выстрелов сделано самодельным
    this.q = [0, 0, 0, 0, 0];                         // грейд самодельного (guns.GRADES): урон × stat, ресурс × dur
    this.fx = [[], [], [], [], []];                   // свойства эпического и легендарного самодельного (affix.js); у огнестрела — st.fx
    this.arrowId = 'arrow';                           // какими стрелами стреляют лук и арбалет (колчан общий)
    this.usedT = -99;                                 // когда в последний раз били или стреляли: «самопочинка» ждёт тишины
    this.lastWear = null;
    this.swing = 0; this.swung = true; this.draw = 0; this.drawing = false; this.charge = 0; this.charging = false;
    this.cd = 0; this.kick = 0; this.rec = 0; this.flash = 0; this.reloadT = 0; this.reloadDid = 0; this.hitCd = 0;
    this.fly = [];
    this.nocked = null; this.arrowM = new THREE.Matrix4(); this.aim = null;      // лук: стрела в руке ('hand'), её матрица; дуга прицела
    this.heal = null;
    this.M = new THREE.Matrix4(); this.shown = false;
    // кисть, которая держит оружие: её матрица, какая это рука (1 — правая, 0 — левая) и поза пальцев
    this.handM = new THREE.Matrix4(); this.handI = 1; this.handPose = POSE.fist; this.wallCd = 0;
    this.tip = new THREE.Vector3(); this.tipOk = false; this.tipV = new THREE.Vector3(); this.hitOn = null;
    this.blade = [0, 1, 2, 3].map(() => new THREE.Vector3()); this.bladeWas = [0, 1, 2, 3].map(() => new THREE.Vector3());
    this.vrMag = 0; this.vrAm = null; this.rack = null; this.brace = false; this.cup = false; this.support = false; this.offM = new THREE.Matrix4(); this.span = 0; this.lastGun = null; this.vel = new THREE.Vector3(); this.pp = new THREE.Vector3(); this.ppOk = false;
    this.nagT = 0;
    // что видно, но ни на что не влияет: гильзы и сброшенные магазины (летят и лежат), поворот барабана, спуск
    this.bits = []; this.cylA = 0; this.cylGoal = 0; this.trigK = 0; this.RM = new THREE.Matrix4(); this.hint = '';
    if (data) this.load(data);
  }

  toJSON() { return { slots: this.slots, st: this.st, sel: this.sel, throwId: this.throwId, wear: this.wear, q: this.q, fx: this.fx, toolId: this.toolId, arrowId: this.arrowId }; }

  load(d) {
    if (ARROWS[d.arrowId]) this.arrowId = d.arrowId;
    (d.slots || []).forEach((id, i) => {
      if (!(i < 5 && id && WEAPONS[id] && WEAPONS[id].slot === SLOTS[i])) return;
      this.slots[i] = id;
      const old = d.st && d.st[i];
      // сохранение прошлых стадий: у пистолета было только { mag, ch }
      this.st[i] = WEAPONS[id].kind === 'gun' ? { ...plainGun(id), ...(old || {}), id } : old ? { ...old } : this.fresh(id);
    });
    this.sel = d.sel >= 0 && d.sel < 5 && this.slots[d.sel] ? d.sel : -1;
    this.throwId = d.throwId || null;
    (d.wear || []).forEach((n, i) => { if (i < 5 && this.slots[i]) this.wear[i] = +n || 0; });
    (d.q || []).forEach((g, i) => { if (i < 5 && this.slots[i] && WEAPONS[this.slots[i]].kind !== 'gun') this.q[i] = Math.max(0, Math.min(GRADES.length - 1, g | 0)); });
    // свойства: в сохранении до них их нет — эпическое и легендарное получают свои сейчас, один раз
    for (let i = 0; i < 5; i++) {
      const id = this.slots[i];
      if (!id) continue;
      const w = WEAPONS[id];
      if (w.kind === 'gun') { if (!Array.isArray(this.st[i].fx)) this.st[i].fx = rollFx('gun', this.st[i].g); }
      else this.fx[i] = Array.isArray(d.fx && d.fx[i]) ? d.fx[i].slice() : rollFx(fxClass(w), this.q[i]);
    }
    this.toolId = TOOLW[d.toolId] ? d.toolId : null;
    if (d.sel === 7 && this.toolId && this.g.bag.count(this.toolId)) this.sel = 7;
  }

  // Состояние нового оружия: у огнестрела — экземпляр (guns.js), у арбалета — взведён ли.
  fresh(id) { const k = WEAPONS[id].kind; return k === 'gun' ? plainGun(id, 2 + Math.floor(Math.random() * 5)) : k === 'xbow' ? { ch: true } : null; }

  // Взять оружие: встаёт на свободное место своего вида. Возвращает номер места или −1 (мест нет).
  // st — экземпляр: у огнестрела — guns.js (найденный — со своим грейдом и износом), у самодельного — { q, wear }
  // (выложенное из ящика или поднятое с пола — таким, каким его оставили). worn — сколько уже изношено
  // самодельное (сделанное на верстаке — 0; найденное приходит подержанным); q — его грейд (не задан — бросок).
  give(id, st = null, worn = null, q = null) {
    const w = WEAPONS[id];
    let fx = null;
    if (w.kind !== 'gun' && st && st.q !== undefined) { q = st.q; worn = st.wear; fx = Array.isArray(st.fx) ? st.fx.slice() : null; st = st.ch !== undefined ? { ch: st.ch } : null; }
    if (w.kind === 'gun' && st && !Array.isArray(st.fx)) st.fx = rollFx('gun', st.g || 0);      // находка до свойств
    for (let i = 0; i < 5; i++) {
      if (SLOTS[i] !== w.slot || this.slots[i]) continue;
      this.slots[i] = id; this.st[i] = st || this.fresh(id);
      // износ и грейд — у самой вещи (экземпляр st), а не у вида: найденная без него — подержанная, со своим броском
      this.wear[i] = w.kind === 'gun' ? 0 : worn ?? (w.dur ? Math.floor(w.dur * (0.15 + Math.random() * 0.4)) : 0);
      this.q[i] = w.kind === 'gun' ? 0 : q ?? rollGrade(Math.random);
      this.fx[i] = w.kind === 'gun' ? [] : fx ?? rollFx(fxClass(w), this.q[i]);
      if (this.sel < 0) this.select(i);
      this.g.dirty = true;
      return i;
    }
    return -1;
  }
  hasRoom(id) { const w = WEAPONS[id]; return this.slots.some((x, i) => SLOTS[i] === w.slot && !x); }

  // Снять оружие с места: возвращает его имя; огнестрел разряжается в сумку. Экземпляр остаётся в lastGun —
  // его кладут в мир вместе с вещью.
  drop(i) {
    const id = this.slots[i];
    if (!id) return null;
    const st = this.st[i], gun = WEAPONS[id].kind === 'gun';
    // самодельное уходит экземпляром { q, wear }: на полу и в ящике оно помнит грейд и износ
    if (gun) { this.unload(st); this.lastGun = st; } else this.lastGun = { q: this.q[i], wear: this.wear[i], fx: this.fx[i].slice(), ...(st && st.ch !== undefined ? { ch: st.ch } : {}) };
    this.slots[i] = null; this.st[i] = null; this.wear[i] = 0; this.q[i] = 0; this.fx[i] = [];
    if (this.sel === i) this.select(-1);
    this.g.dirty = true;
    return id;
  }

  // Разрядить ствол в сумку (магазин остаётся на месте пустым).
  unload(q) { const n = Math.max(0, q.mag) + (q.ch ? 1 : 0); if (n) this.g.bag.add(q.am, n); if (q.mag > 0) q.mag = 0; q.ch = false; }
  // Каким патроном заряжать: своим, если он есть, иначе любым своего калибра из сумки.
  pickAmmo(q) { const bag = this.g.bag; if (bag.count(q.am) > 0) return q.am; return ammoFor(WEAPONS[q.id].cal).find((id) => bag.count(id) > 0) || q.am; }
  // Сменить вид патрона: старые — в сумку.
  setAmmo(q, am) { if (am === q.am || !AMMO[am] || AMMO[am].cal !== WEAPONS[q.id].cal) return; this.unload(q); q.am = am; this.g.dirty = true; }
  // Сколько патронов входит при зарядке: у револьвера барабан считается вместе с «патронником».
  room(q) { return magCap(q) - (WEAPONS[q.id].wheel && q.ch ? 1 : 0); }

  select(i) {
    if (i >= 0 && i < 5 && !this.slots[i]) i = -1;
    if (i === 7 && !(this.toolId && this.g.bag.count(this.toolId))) i = -1;
    if (i !== -1 || this.sel !== -1) { this.g.home?.cancel(); this.g.det = false; }
    if (i === 5) {
      // следующая вещь для броска из тех, что есть в сумке
      const have = Object.keys(THROWN).filter((id) => this.g.bag.count(id) > 0);
      if (!have.length) { this.g.hud.toast('Nothing to throw. A brick from rubble or a bottle will do.'); return; }
      this.throwId = this.sel === 5 ? have[(have.indexOf(this.throwId) + 1) % have.length] : have.includes(this.throwId) ? this.throwId : have[0];
    }
    if (this.sel !== i) this.g.sfx.equip?.();
    this.sel = i;
    this.aim = null; this.openK = 0;
    this.swing = 0; this.swung = true; this.draw = 0; this.drawing = false; this.charge = 0; this.charging = false; this.reloadT = 0; this.rack = null; this.tipOk = false;
    if (this.vrMag) { this.g.bag.add(this.vrAm || 'ammo9', this.vrMag); this.vrMag = 0; }
    this.brace = false; this.span = 0; this.nocked = null;
    this.g.dirty = true;
  }

  // Взять в руку инструмент из сумки.
  selectTool(id) {
    if (!this.g.bag.count(id)) { this.g.hud.toast(`No ${ITEMS[id].name.toLowerCase()} in the bag`); return false; }
    if (this.sel === 7 && this.toolId === id) return true;
    this.toolId = id;
    this.sel = -2; this.select(7);
    return true;
  }

  id() { return this.sel === 7 ? this.toolId : this.sel === 5 ? this.throwId : this.sel >= 0 ? this.slots[this.sel] : null; }
  cur() { if (this.sel === 7) return TOOLW[this.toolId] || null; const id = this.sel >= 0 && this.sel < 5 ? this.slots[this.sel] : null; return id ? WEAPONS[id] : null; }

  // Состояние того, что в месте i (или инструмента в руке): 1 — новое, 0 — сломано.
  cond(i = this.sel) {
    if (i === 7) return this.toolId ? 1 - (this.g.save.wear[this.toolId] || 0) / TOOLS[this.toolId].dur : 1;
    const id = this.slots[i], w = id && WEAPONS[id];
    if (w && w.kind === 'gun') return gunCond(this.st[i]);
    return w && w.dur ? Math.max(0, 1 - this.wear[i] / this.durOf(i)) : 1;
  }
  // Ресурс самодельного в месте i: ударов или выстрелов до поломки — с грейдом и навыком «Мастер».
  durOf(i) { const w = WEAPONS[this.slots[i]]; return w.dur * this.g.mods.dur * GRADES[this.q[i] || 0].dur; }
  // Множитель урона самодельного в месте i от грейда.
  statOf(i = this.sel) { const id = this.slots[i]; return id && WEAPONS[id].kind !== 'gun' ? GRADES[this.q[i] || 0].stat * fxMod(this.fx[i], 'dmg') : 1; }
  // Свойства вещи в месте i (affix.js): у огнестрела — у экземпляра, у самодельного — у места.
  fxOf(i = this.sel) { const id = i >= 0 && i < 5 ? this.slots[i] : null; if (!id) return []; return WEAPONS[id].kind === 'gun' ? this.st[i].fx || [] : this.fx[i] || []; }
  fxAt(key, i = this.sel) { return fxMod(this.fxOf(i), key); }
  broken() { return this.sel >= 0 && this.sel < 5 && this.cond() <= 0; }
  nagBroken() { const g = this.g, gun = this.cur().kind === 'gun'; if (g.time > this.nagT) { this.nagT = g.time + 3; g.hud.toast(`${ITEMS[this.id()].name} is worn out — ${gun ? 'it needs gun parts (GEAR, at a workbench)' : 'repair it at a workbench'}`, 4); } }

  // Удар или выстрел сделан: вещь изнашивается.
  use() {
    const g = this.g;
    if (this.sel === 7) { g.toolWear(this.toolId); return; }
    const id = this.slots[this.sel], w = id && WEAPONS[id];
    this.usedT = g.time;
    if (!w || !w.dur || w.kind === 'gun') return;
    // холодное изнашивается медленнее с навыком «Боец» (mwear) и со свойством «Прочное» (wear)
    if ((this.wear[this.sel] += (w.kind === 'melee' ? g.mods.mwear : 1) * this.fxAt('wear')) >= this.durOf(this.sel)) { g.sfx.smash(); g.hud.toast(`${ITEMS[id].name} is worn out — repair it at a workbench`, 5); }
    g.dirty = true;
  }

  // Строка табло: что в руке и сколько к нему припаса.
  info() {
    const g = this.g, w = this.cur(), id = this.id();
    if (this.heal) return `${ITEMS[this.heal.id].name}… ${Math.ceil(this.heal.t)}`;
    if (this.sel === 5) { const n = g.bag.count(id); return n ? `${ITEMS[id].name} ×${n}` : ''; }
    if (!w) return '';
    if (w.lob) { const st = this.st[this.sel]; return `${ITEMS[id].name} ${st.ch ? 1 : 0} / ${g.bag.count(st.am)} · ${ITEMS[st.am].name.replace(' grenade', '')}`; }
    if (w.kind === 'gun') { const st = this.st[this.sel]; return `${ITEMS[id].name} ${st.mag < 0 ? '—' : st.mag}${st.ch ? '+1' : ''} / ${g.bag.count(st.am)}${gunStats(st).pen ? ` · class ${gunStats(st).pen}` : ''}${st.f > 0.7 ? ' · FOULED' : ''}`; }
    const pc = `${Math.ceil(this.cond() * 100)}%`;
    if (w.kind === 'bow' || w.kind === 'xbow') return `${ITEMS[id].name} ${pc}${w.kind === 'xbow' && !this.st[this.sel].ch ? ' · not loaded' : ''} · ${ITEMS[this.arrowAm()].name.toLowerCase()} ${this.arrowsLeft()}`;
    return `${ITEMS[id].name} ${pc}`;
  }

  // ------------------------------------------------------------------ общее

  // Выстрел: o, d — откуда и куда (ствол), from — откуда рисовать след. Дробь — несколько лучей. Ствол
  // изнашивается и покрывается нагаром; грязный или изношенный может не дослать следующий патрон.
  shoot(o, d, from) {
    if (this.cur().lob) { this.launch(o, d); return false; }
    const g = this.g, w = this.cur(), st = this.st[this.sel], S = gunStats(st), md = g.mods;
    const spread = S.spread * md.spread * g.weak.spread * (this.brace ? 0.5 : this.cup ? 0.7 : w.long && g.app.state.mode === 'vr' ? 1.25 : 1);
    st.ch = false;
    // помпа и продольный затвор в шлеме взводятся рукой; остальное досылает само — если не заклинит
    const manual = (w.pump || w.bolt) && g.app.state.mode === 'vr';
    if (st.mag > 0 && !manual) {
      if (Math.random() < S.jam) { if (g.time > this.nagT) { this.nagT = g.time + 3; g.hud.toast(g.app.state.mode === 'vr' ? 'Jammed — rack it' : 'Jammed — R clears it', 3); } g.sfx.dry(); }
      else { if (!(Math.random() < fxMod(st.fx, 'free'))) st.mag--; st.ch = true; }      // «Бездонный»: патрон не ушёл
    }
    let any = false;
    const fx = hitFx(st.fx);
    for (let i = 0; i < S.pellets; i++) {
      _v.set(d.x + (Math.random() - 0.5) * 2 * spread, d.y + (Math.random() - 0.5) * 2 * spread, d.z + (Math.random() - 0.5) * 2 * spread).normalize();
      const wall = g.city.solids.ray(o.x, o.y, o.z, _v.x, _v.y, _v.z, 150, true), hit = g.robots.hitRay(o.x, o.y, o.z, _v.x, _v.y, _v.z, wall);
      const t = hit ? hit.t : wall;
      g.glassShot(o, _v, t);                      // стекло на пути пули вылетает
      _a.copy(o).addScaledVector(_v, t);
      if (i < 4) g.fx.tracer(from, _a);
      if (hit) {
        any = true;
        const was = hit.r.dead, r = hit.r;
        // pen уже с «Пробивающим» (gunStats): fx несёт остальное, без второго класса
        g.robots.damage(r, S.dmg * md.gun, { pen: S.pen, mod: hit.mod, x: o.x, z: o.z, px: _a.x, py: _a.y, pz: _a.z, shot: true, fx: fx && { ...fx, pen: 0 } });
        if (!was && r.dead) this.killFx(st.fx, r, st.am);
      } else if (wall < 150 && i < 3) g.fx.burst(_a, 0x9a9a94, 5, 2, 0.5);
    }
    st.w += md.gwear; st.f = Math.min(1, st.f + S.foul * md.gwear);
    if (w.cal !== '12' && Math.random() < 0.6) g.bag.add('casing', 1);      // гильзу — в карман
    g.noise(o.x, o.y, o.z, S.noise * md.noise, 'shot');
    g.sfx.shot(w.cal === '12' ? 0.7 : w.cal === '76' ? 0.85 : hasSil(st) ? 1.5 : 1);
    this.kick = 1; this.rec = 1; this.cd = S.cd; this.trigK = 1; this.flash = 0.05;
    const GM = GUNM[st.id];
    if (GM.cyl) this.cylGoal += Math.PI / 3;                     // барабан встаёт следующим гнездом
    else if (!manual) this.eject(st.id);                          // самозарядное выбрасывает гильзу сразу
    else this.spent = true;                                       // помпа и затвор — когда их передёрнут
    if (gunCond(st) <= 0) { g.sfx.smash(); g.hud.toast(`${ITEMS[st.id].name} is worn out — it needs gun parts`, 5); }
    g.dirty = true;
    if (any) this.confirm(S.pellets > 1 ? 0.9 : 1);
    return any;
  }

  // Выстрел из гранатомёта: граната летит по дуге (step), рвётся там, куда попала (game.grenade).
  launch(o, d) {
    const g = this.g, w = this.cur(), st = this.st[this.sel], S = gunStats(st), md = g.mods, sp = S.spread * md.spread * g.weak.spread * (this.brace ? 0.5 : 1);
    st.ch = false; st.mag = 0; this.spent = true;
    _v.set(d.x + (Math.random() - 0.5) * 2 * sp, d.y + (Math.random() - 0.5) * 2 * sp, d.z + (Math.random() - 0.5) * 2 * sp).normalize();
    this.loose(st.am, 'nade', o, _v, w.lob, 0);
    const q = this.fly[this.fly.length - 1]; q.far = 0; q.arm = w.arm; q.k = S.dmg / w.dmg * md.gun;
    st.w += md.gwear; st.f = Math.min(1, st.f + S.foul * md.gwear);
    g.noise(o.x, o.y, o.z, S.noise * md.noise, 'shot');
    g.sfx.shot(0.55); g.sfx.whoosh();
    this.kick = 1; this.rec = 1; this.cd = S.cd; this.trigK = 1; this.flash = 0.05; this.usedT = g.time;
    if (gunCond(st) <= 0) { g.sfx.smash(); g.hud.toast(`${ITEMS[st.id].name} is worn out — it needs gun parts`, 5); }
    g.dirty = true;
  }

  // Следующая граната из тех, что есть в сумке: true — сменилась (заряженная ушла в сумку).
  nextNade(st) {
    const g = this.g, list = ammoFor(WEAPONS[st.id].cal), k = list.indexOf(st.am);
    for (let j = 1; j < list.length; j++) { const am = list[(k + j) % list.length]; if (g.bag.count(am)) { this.setAmmo(st, am); g.hud.toast(`${ITEMS[am].name} next`, 2.5); return true; } }
    return false;
  }

  // Переломить или закрыть (шлем, хват руки с оружием): гильза вылетает, заряженная граната — в сумку, и на её
  // место просится следующая.
  breakOpen(st) {
    const g = this.g;
    if (st.mag < 0) { st.mag = 0; g.sfx.magIn(); return; }
    if (this.spent) { this.eject(st.id); this.spent = false; }
    if (st.ch) { if (!this.nextNade(st)) this.unload(st); }
    st.ch = false; st.mag = -1; g.sfx.magOut(); g.dirty = true;
  }

  // Взвести: что в патроннике — вылетает в сумку, следующий патрон досылается. true — патрон дослан.
  cycle(st) {
    if (st.ch) this.g.bag.add(st.am, 1);
    if (st.ch || this.spent) this.eject(st.id, st.ch);
    st.ch = false; this.spent = false;
    if (st.mag > 0) { st.mag--; st.ch = true; }
    this.g.sfx.rack();
    return st.ch;
  }

  // Перезарядка в шлеме — по шагам; каждый новый шаг подсказывается строкой, а на оружии светится, куда тянуться
  // (render): что сбросить, куда вставить.
  reloadHint(st, GM, w) {
    const g = this.g, fed = !GM.mag, room = st.mag < this.room(st);
    let h = '';
    if (this.vrMag) h = 'insert';
    else if (w.lob) h = st.ch ? '' : st.mag < 0 ? 'shoulder' : 'drop';
    else if (!fed && st.mag === 0 && !st.ch) h = 'drop';
    else if (!fed && st.mag < 0) h = 'shoulder';
    else if (fed && !st.ch && st.mag <= 0 && room) h = 'load';
    else if (!st.ch && st.mag > 0 && GM.bolt) h = 'rack';
    if (h && h !== this.lastHint && (h !== 'shoulder' || g.bag.count(this.pickAmmo(st)))) {
      const TEXT = {
        drop: 'Empty. Squeeze the grip on the gun hand — the magazine drops out',
        shoulder: 'Reach behind your shoulder with the free hand and squeeze the grip — a fresh magazine',
        insert: GM.mag ? 'Bring the magazine up into the bottom of the grip' : 'Bring the rounds to the gun',
        load: 'Empty. Take rounds from behind your shoulder with the free hand and bring them to the gun',
        rack: w.pump ? 'Grab the fore-end with the free hand and pump it' : w.bolt ? 'Grab the bolt handle and pull it back' : 'Grab the slide with the free hand and pull it back',
      };
      const LOB = { drop: 'Empty. Squeeze the grip on the gun hand — the barrel breaks open', shoulder: 'Reach behind your shoulder with the free hand and squeeze the grip — a grenade', insert: 'Drop the grenade into the open breech' };
      g.hud.toast((w.lob ? LOB : TEXT)[h], 4);
    }
    this.lastHint = h; this.hint = h;
  }

  // Гильза (live — целый патрон) вылетает из окна выброса вправо и вверх.
  eject(id, live = false) {
    const GM = GUNM[id];
    if (!GM || !GM.eject) return;
    const e = this.RM.elements, p = GM.eject, b = new Float64Array(16);
    _a.set(p[0], p[1], p[2]).applyMatrix4(this.RM);
    b.set(e); b[12] = _a.x; b[13] = _a.y; b[14] = _a.z;
    const r = 1.6 + Math.random() * 0.8, u = 1.4 + Math.random() * 0.6, f = (Math.random() - 0.2) * 0.6;
    this.bits.push({ C: id === 'launcher' ? NCASE : id === 'shotgun' ? SHELL : live ? compile([[0, 0, 0, 0.009, 0.009, 0.026, 0xc9a23a, 'z']]) : CASE, e: b, vx: e[0] * r + e[4] * u + e[8] * f, vy: e[1] * r + e[5] * u + e[9] * f, vz: e[2] * r + e[6] * u + e[10] * f, spin: 14 + Math.random() * 10, t: 2.5, rest: false });
  }

  // Сброшенный магазин выпадает из рукояти вниз.
  dropMag(id) {
    const GM = GUNM[id];
    if (!GM || !GM.mag) return;
    const b = new Float64Array(16);
    _m2.copy(this.RM).multiply(_m.makeTranslation(GM.magAt[0], GM.magAt[1], GM.magAt[2])).multiply(_m3.makeRotationX(GM.magTilt));
    b.set(_m2.elements);
    this.bits.push({ C: GM.mag, e: b, vx: -b[4] * 1.2, vy: -b[5] * 1.2, vz: -b[6] * 1.2, spin: 0, t: 4, rest: false, keep: 2 });
  }

  // Гильзы и магазины падают, отскакивают от пола и через несколько секунд пропадают.
  bitsStep(dt) {
    const s = this.g.city.solids;
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const q = this.bits[i], e = q.e;
      if ((q.t -= dt) <= 0) { this.bits.splice(i, 1); continue; }
      if (q.rest) continue;
      q.vy -= G * dt;
      e[12] += q.vx * dt; e[13] += q.vy * dt; e[14] += q.vz * dt;
      if (q.spin) { _m.fromArray(e); _m2.makeRotationY(q.spin * dt); _m.multiply(_m2); _m.toArray(e); }
      const gy = s.ground(e[12], e[13] - 0.46, e[14], 0.03);      // опора не выше самой вещи (ground берёт до шага выше)
      if (gy > -50 && e[13] < gy + 0.006) {
        e[13] = gy + 0.006;
        if (Math.abs(q.vy) < 0.8) { q.rest = true; q.t = Math.min(q.t, q.keep || 1.5); } else { q.vy *= -0.3; q.vx *= 0.5; q.vz *= 0.5; q.spin *= 0.5; }
      }
    }
  }

  // Стрелы в колчане: выбранного вида, а кончились — самые простые из тех, что есть (дорогие не тратятся сами).
  arrowAm() {
    const bag = this.g.bag;
    if (bag.count(this.arrowId)) return this.arrowId;
    return ARROW_IDS.find((id) => bag.count(id)) || this.arrowId;
  }
  arrowsLeft() { return this.g.bag.count(this.arrowAm()); }
  allArrows() { return ARROW_IDS.reduce((n, id) => n + this.g.bag.count(id), 0); }
  // R на экране или кнопка в GEAR: следующий вид стрел, какие есть в рюкзаке
  nextArrow() {
    const g = this.g, k = ARROW_IDS.indexOf(this.arrowId);
    for (let j = 1; j <= ARROW_IDS.length; j++) {
      const id = ARROW_IDS[(k + j) % ARROW_IDS.length];
      if (id !== this.arrowId && g.bag.count(id)) { this.arrowId = id; g.hud.toast(`${ITEMS[id].name} · class ${ARROWS[id].pen} · ${g.bag.count(id)}`, 2.5); g.sfx.pick(); if (g.ui) g.ui.dirty = true; return true; }
    }
    g.hud.toast(g.bag.count(this.arrowId) ? `Only ${ITEMS[this.arrowId].name.toLowerCase()} in the bag` : 'No other arrows in the bag', 2.5);
    return false;
  }

  loose(id, kind, o, d, speed, dmg, fx = null, pen = 0) {
    const q = { id, kind, x: o.x, y: o.y, z: o.z, vx: d.x * speed, vy: d.y * speed, vz: d.z * speed, dmg, pen, t: 8, sx: o.x, sz: o.z, fx: null, keep: 0 };
    // стрела несёт свойства лука, с которого ушла: что в попадании (hitFx) и вернётся ли в колчан
    if (fx && fx.length) { q.fx = hitFx(fx); q.keep = fxMod(fx, 'keep'); }
    this.fly.push(q);
  }

  // Стрела (и вторая — «Двойная тетива»): flat — быстрее, heavy draw — сильнее (statOf).
  arrows(o, d, speed, dmg, am) {
    const fx = this.fxOf(), sp = speed * fxMod(fx, 'fly'), A = ARROWS[am];
    dmg *= A.k;
    this.loose(am, 'arrow', o, d, sp, dmg, fx, A.pen);
    if (Math.random() < fxMod(fx, 'double')) {
      _v.set(d.x + (Math.random() - 0.5) * 0.03, d.y + 0.012, d.z + (Math.random() - 0.5) * 0.03).normalize();
      this.loose(am, 'arrow', o, _v, sp, dmg, fx, A.pen);
    }
  }

  fireArrow(o, d, power) {
    const g = this.g, w = this.cur();
    const am = this.arrowAm();
    if (!g.bag.take(am, 1)) return;
    this.arrows(o, d, w.speed * (0.3 + 0.7 * power), w.dmg * (0.25 + 0.75 * power) * g.weak.power * this.statOf(), am);
    this.use();
    g.sfx.twang(power);
  }

  // Машина r уничтожена оружием со свойствами fx: «Адреналин» — здоровье, «Подбирающий» — патроны am,
  // «Разборщик» — железо из корпуса.
  killFx(fx, r, am = null) {
    const g = this.g, heal = fxMod(fx, 'killHeal'), back = fxMod(fx, 'killAmmo'), iron = fxMod(fx, 'salvage');
    if (heal) { g.hp = Math.min(MAX_HP, g.hp + heal); g.hud.toast(`Adrenaline: +${heal} health`, 1.6); }
    if (back && am) g.bag.add(am, back);
    if (iron) g.robots.env.drop('iron', iron, r.x + 0.3, r.y, r.z);
  }

  // Взвести арбалет на экране: R или нажатие с пустым — span секунд.
  startSpan() {
    const g = this.g;
    if (this.span > 0) return;
    if (!this.arrowsLeft()) { g.sfx.dry(); g.hud.toast('No arrows'); return; }
    this.span = this.cur().span * this.fxAt('draw'); g.sfx.creak('wood', 0.4);
  }

  // Зарядить арбалет в шлеме — как лук: левая рука берёт стрелу из-за плеча, кладёт на тетиву и тянет назад вдоль
  // ложа, не разжимая хвата, до щелчка. Отпустил раньше — тетива ушла вперёд, стрела вернулась в колчан.
  loadBolt(off, main, head, yaw, used, st) {
    const g = this.g;
    if (!this.drawing && !this.nocked && off.sqDown && off.free && overShoulder(off.pos, head, yaw)) {
      if (this.arrowsLeft()) { this.nocked = 'hand'; g.app.pulse(off.ctrl, 0.5, 30); g.sfx.pick(); } else g.hud.toast('No arrows in the quiver');
      used.off = true;
    }
    _b.set(0, XBOW.rail, XBOW.rest).applyMatrix4(this.M);
    const z = _v.copy(off.pos).applyMatrix4(_m.copy(this.M).invert()).z;      // рука вдоль ложа
    if (this.nocked === 'hand') {
      used.off = true;
      if (!off.sq) this.nocked = null;
      else if (off.pos.distanceTo(_b) < BOW.grab) { this.nocked = null; this.drawing = true; this.draw = 0; this.boltZ = z; g.app.pulse(off.ctrl, 0.6, 35); g.app.pulse(main.ctrl, 0.4, 25); g.sfx.creak('wood', 0.4); }
      else { off.label = 'Bring the arrow to the string'; this.arrowM.copy(off.grip.matrixWorld).multiply(ARROW_IN_HAND); }
    }
    if (this.drawing) {
      used.off = true;
      const was = this.draw;
      this.draw = clamp((z - this.boltZ) / (XBOW.pull * this.fxAt('draw')), 0, 1);
      if (Math.floor(this.draw * 6) !== Math.floor(was * 6)) g.app.pulse(off.ctrl, 0.25 + 0.5 * this.draw, 14);
      if (this.draw >= 1) { st.ch = true; this.drawing = false; this.draw = 0; g.sfx.magIn(); g.app.pulse(off.ctrl, 1, 60); g.app.pulse(main.ctrl, 0.6, 40); g.dirty = true; }
      else if (!off.sq) { this.drawing = false; this.draw = 0; g.sfx.creak('wood', 0.3); }
      else off.label = 'Pull the string back until it clicks';
    }
  }

  // Арбалет: болт летит ровно и сильно; потом его надо зарядить заново (loadBolt, startSpan).
  fireBolt(o, d) {
    const g = this.g, w = this.cur(), st = this.st[this.sel];
    if (!st.ch) return false;
    const am = this.arrowAm();
    if (!g.bag.take(am, 1)) { g.hud.toast('No arrows'); return false; }
    this.arrows(o, d, w.speed, w.dmg * this.statOf(), am);
    st.ch = false;
    if (g.app.state.mode === 'vr' && !g.save.toldXbow) { g.save.toldXbow = 1; g.hud.toast('Load it like the bow: left hand behind your shoulder, grip an arrow, put it on the string and pull back until it clicks.', 9); }
    this.use(); g.sfx.twang(1); this.kick = 0.6;
    return true;
  }

  throwIt(o, d, speed) {
    const g = this.g, id = this.throwId;
    if (!id || !g.bag.take(id, 1)) return;
    this.loose(id, 'thrown', o, d, speed, THROWN[id].dmg * g.weak.power);
    g.sfx.whoosh();
    if (!g.bag.count(id)) { const have = Object.keys(THROWN).filter((k) => g.bag.count(k) > 0); if (have.length) this.throwId = have[0]; else this.select(-1); }
  }

  // Удар с экрана: достаётся машине, что ближе всего к направлению взгляда — в пределах досягаемости и широкого
  // конуса (ползун у ног, дрон над головой: точно в них целить некогда), если между ней и глазом нет стены.
  strike(o, d) {
    const g = this.g, w = this.cur(), s = g.city.solids, wall = s.ray(o.x, o.y, o.z, d.x, d.y, d.z, w.reach);
    let best = null, bc = 0.5;
    if (w.tool && g.toolBlow(w.tool, o, d, null)) return;
    for (const r of g.robots.list) {
      if (r.dead) continue;
      const x = r.x - o.x, y = r.y + r.d.h * r.d.scale * 0.5 - o.y, z = r.z - o.z, l = Math.hypot(x, y, z);
      if (l > w.reach + r.d.r * r.d.scale || l < 1e-3) continue;
      const c = (x * d.x + y * d.y + z * d.z) / l;
      if (c > bc && s.ray(o.x, o.y, o.z, x / l, y / l, z / l, l) >= l - 0.05) { bc = c; best = r; }
    }
    if (best) this.landed(best, w, 1, null);
    else if (g.glassBlow(o, d, w.reach + 0.2, null)) this.use();
    else if (wall < w.reach) { g.sfx.thud(0.5); if (w.noise) g.noise(o.x, o.y, o.z, w.noise * 0.6, 'hit'); }
  }

  // Удар достал машину r. at — куда пришёлся (там брызжет масло), v — скорость конца оружия: машину толкает в
  // ту сторону, тем слабее, чем она тяжелее (robots.knock). На экране удар идёт от игрока.
  landed(r, w, k, mod, at = null, v = null) {
    const g = this.g, b = g.body;
    let vx = v ? v.x : r.x - b.x, vz = v ? v.z : r.z - b.z;
    const l = Math.hypot(vx, vz) || 1; vx /= l; vz /= l;
    const sp = v ? Math.min(12, Math.hypot(v.x, v.y, v.z)) : 5;
    if (at) { _a.copy(at); } else _a.set(r.x - vx * r.d.r * r.d.scale, r.y + r.d.h * r.d.scale * 0.55, r.z - vz * r.d.r * r.d.scale);
    if (!mod && at) mod = g.robots.modAt(r, at.x, at.y, at.z);      // клинком — по батарее, оптике, стволу
    // голодный бьёт слабее; грейд и «Боец» — сильнее; масло и искры — из события hit (game.event), в точке удара
    const fx = this.fxOf(), was = r.dead;
    g.robots.damage(r, w.dmg * k * g.weak.power * this.statOf() * (w.kind === 'melee' ? g.mods.melee : 1) * (this.cond() < 0.25 ? 0.7 : 1), { pen: w.pen, mod, melee: true, x: b.x, z: b.z, px: _a.x, py: _a.y, pz: _a.z, sx: vx, sz: vz, k, fx: hitFx(fx) });
    // «Вампир»: удар по машине возвращает здоровье
    const leech = fxMod(fx, 'leech');
    if (leech && !was) g.hp = Math.min(MAX_HP, g.hp + leech);
    if (!was && r.dead) this.killFx(fx, r);
    this.use(); g.needs.blow();
    g.sfx.clang(clamp(k, 0.6, 1.2));
    if (w.noise) g.noise(r.x, r.y, r.z, w.noise, 'hit');
    if (!r.dead) {
      g.robots.knock(r, vx, vz, sp * (MASS[this.id()] || 0.6) * (w.knock ? 1.6 : 1) * k * g.mods.mknock * fxMod(fx, 'knock'));
      if (w.knock && !r.d.fixed) r.stun = Math.max(r.stun, 0.35 * g.mods.mknock);
    }
  }

  // Попадание засчитано: звон «дошло» (не зависит от расстояния), толчок в руку с оружием, на экране — прицел.
  confirm(k = 1) {
    const g = this.g;
    g.sfx.hitmark(k);
    if (g.app.state.mode === 'vr') { const c = g.app.hand('right'); if (c) setTimeout(() => g.app.pulse(c, 0.9, 40), 70); }
    else { const el = document.getElementById('crosshair'); if (el) { el.classList.add('hit'); clearTimeout(this.chT); this.chT = setTimeout(() => el.classList.remove('hit'), 220); } }
  }

  // Ближайшая машина на пути точек клинка из was в pts (шаг — 5 см): { r, p — точка касания }.
  sweep(pts, was) {
    const R = this.g.robots;
    for (let i = 0; i < pts.length; i++) {
      const a = was[i], c = pts[i], n = Math.max(1, Math.ceil(a.distanceTo(c) / 0.05));
      for (let j = 1; j <= n; j++) {
        _v.lerpVectors(a, c, j / n);
        const r = R.hitSphere(_v.x, _v.y, _v.z, i ? 0.08 : 0.1);
        if (r) return { r, p: _v.clone() };
      }
    }
    return null;
  }

  // Касается ли клинок машины r (с запасом pad).
  bladeIn(r, pts, pad) { for (const p of pts) if (this.g.robots.hitSphere(p.x, p.y, p.z, pad) === r) return true; return false; }

  // Перевязаться: аптечка, если здоровья мало, иначе бинт. true — начал.
  useHeal(want = null) {
    const g = this.g;
    if (this.heal) return false;
    if (g.hp >= MAX_HP) { g.hud.toast('You are not hurt'); return false; }
    const miss = MAX_HP - g.hp, has = (id) => g.bag.count(id) > 0;
    const id = want && has(want) ? want : has('medkit') && (miss > 40 || !has('bandage')) ? 'medkit' : has('bandage') ? 'bandage' : has('pills') ? 'pills' : has('medkit') ? 'medkit' : null;
    if (!id) { g.hud.toast('Nothing to treat a wound with'); return false; }
    this.heal = { id, t: HEAL[id][1] };
    g.sfx.rip();
    return true;
  }

  // ------------------------------------------------------------------ экран

  // o, d — луч взгляда; inp: { down, held, up — левая кнопка; reload }. true — кнопку забрало оружие.
  desk(dt, o, d, inp) {
    const g = this.g, w = this.cur();
    if (this.heal) return true;
    if (this.sel === 5) {
      if (inp.down) { this.charging = true; this.charge = 0; }
      if (this.charging && inp.held) this.charge = Math.min(1, this.charge + dt / 0.8);
      if (this.charging && !inp.held) { this.charging = false; _v.copy(d); _v.y += 0.12; _v.normalize(); _a.copy(o).addScaledVector(d, 0.3); this.throwIt(_a, _v, 6 + 11 * this.charge); this.charge = 0; }
      return true;
    }
    if (!w) return false;
    if (w.kind === 'melee') { if (inp.down && this.swing <= 0) { if (this.broken()) this.nagBroken(); else { this.swing = w.swing * (1 - this.fxAt('flurry')); this.swung = false; g.sfx.whoosh(); } } return true; }
    if (w.kind === 'gun') {
      const st = this.st[this.sel];
      if (inp.reload && this.reloadT <= 0) {
        const am = this.pickAmmo(st);
        if (w.lob && st.ch) { if (this.nextNade(st)) { this.reloadT = w.reload; this.reloadDid = 0; g.sfx.magOut(); } else g.hud.toast('Loaded, and no other grenades', 2.5); }
        else if (!st.ch && st.mag > 0) this.cycle(st);      // заклинило или не взведено — передёрнуть
        else if (st.mag >= this.room(st) && st.ch) g.hud.toast('The magazine is full');
        else if (!g.bag.count(am) && st.mag <= 0) g.hud.toast('No rounds');
        else { this.setAmmo(st, am); this.reloadT = w.reload; this.reloadDid = 0; g.sfx.magOut(); }
      }
      if (w.lob && this.reloadT > 0 && this.spent) { this.spent = false; this.eject(st.id); }
      this.aim = w.lob && g.mouse.ads && st.ch ? { o: _a.copy(o).addScaledVector(d, 0.6).clone(), d: d.clone(), draw: 1, sp: w.lob } : null;
      if ((w.auto ? inp.held : inp.down) && this.reloadT <= 0 && this.cd <= 0) {
        if (this.broken()) this.nagBroken();
        else if (st.ch) { _a.copy(o).addScaledVector(d, 0.5); _a.y -= 0.12; this.shoot(o, d, _a); }
        else if (inp.down) { g.sfx.dry(); if (g.time > this.nagT) { this.nagT = g.time + 3; g.hud.toast(st.mag > 0 ? 'R — rack it' : g.bag.count(this.pickAmmo(st)) ? 'Empty — R to reload' : 'Empty, and no rounds'); } }
      }
      return true;
    }
    if (inp.reload && (w.kind === 'bow' || (w.kind === 'xbow' && this.st[this.sel].ch))) this.nextArrow();
    if (w.kind === 'xbow') {
      const st = this.st[this.sel];
      if (!st.ch && inp.reload) this.startSpan();
      if (inp.down && this.cd <= 0) { if (this.broken()) this.nagBroken(); else if (st.ch) { _a.copy(o).addScaledVector(d, 0.4); this.fireBolt(_a, d); } else this.startSpan(); }
      // правая кнопка — дуга прицела, как в шлеме
      this.aim = g.mouse.ads && st.ch && this.arrowsLeft() ? { o: _a.copy(o).addScaledVector(d, 0.4).clone(), d: d.clone(), draw: 1, sp: w.speed * fxMod(this.fxOf(), 'fly') } : null;
      return true;
    }
    if (w.kind === 'bow') {
      if (inp.down) { if (this.broken()) this.nagBroken(); else if (this.arrowsLeft()) { this.drawing = true; this.draw = 0; g.sfx.creak('wood', 0.4); } else g.hud.toast('No arrows'); }
      if (this.drawing && inp.held) this.draw = Math.min(1, this.draw + dt / (w.draw * this.fxAt('draw')));
      if (this.drawing && !inp.held) { this.drawing = false; if (this.draw > 0.2) { _a.copy(o).addScaledVector(d, 0.4); this.fireArrow(_a, d, this.draw); } this.draw = 0; }
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ шлем

  // main, off — руки: { ctrl, grip, pos, trig, trigDown, sq, sqDown, free — рука ничем не занята }. Возвращает
  // { main, off } — заняло ли оружие хват этой руки в этом кадре.
  vr(dt, main, off, head, yaw) {
    const g = this.g, w = this.cur(), used = { main: false, off: false };
    this.shown = false; this.hint = ''; this.support = false;
    if (!main || !main.free) { this.tipOk = false; this.ppOk = false; return used; }
    // скорость руки — для броска
    if (this.ppOk && dt > 0) { _v.copy(main.pos).sub(this.pp).divideScalar(dt); this.vel.lerp(_v, 0.35); } else this.vel.set(0, 0, 0);
    this.pp.copy(main.pos); this.ppOk = true;
    if (this.heal) return used;
    this.handI = 1;
    if (this.wallCd > 0) this.wallCd -= dt;
    if (this.sel === 5) {
      this.handM.copy(main.grip.matrixWorld); { const e = this.handM.elements; e[12] += main.push.x; e[13] += main.push.y; e[14] += main.push.z; }
      this.M.copy(this.handM).multiply(holdMatrix(this.throwId, -1)); this.handPose = holdFist(this.throwId) ? POSE.fist : POSE.cup; this.shown = true;
      if (main.trigDown) {
        _v.set(0, 0, -1).applyQuaternion(main.ctrl.getWorldQuaternion(_q));
        const sp = this.vel.length();
        if (sp > 1.2) { _b.copy(this.vel).multiplyScalar(1.6 / sp).addScaledVector(_v, 0.25).normalize(); this.throwIt(main.pos, _b, Math.min(18, sp * 1.6)); }
        else { _v.y += 0.25; _v.normalize(); this.throwIt(main.pos, _v, 7); }
        g.app.pulse(main.ctrl, 0.5, 30);
      }
      return used;
    }
    if (!w) return used;
    const id = this.id();
    if (w.kind === 'melee') {
      this.hold(main.grip.matrixWorld, true, id, -1, main.push); this.handPose = POSE.fist; this.shown = true;
      _c.copy(main.pos).add(main.push);
      _a.set(0, TIP[id], 0).applyMatrix4(this.M);
      if (this.hitCd > 0) this.hitCd -= dt;
      // скорость конца — по настоящему движению руки; сам конец в стену не входит
      // (без отодвигания кисти от стены — main.push: иначе прижатое к окну оружие «летело бы» и било стекло)
      _v.copy(_a).sub(main.push);
      const sp = this.tipOk && dt > 0 ? _v.distanceTo(this.tip) / dt : 0;
      if (this.tipOk && dt > 0) this.tipV.copy(_v).sub(this.tip).divideScalar(dt);
      this.tip.copy(_v);
      // клинок — четыре точки от конца к рукояти; где каждая была в прошлом кадре — для прохода сквозь машину
      const pts = this.blade, was = this.bladeWas, L = TIP[id];
      for (let i = 0; i < 4; i++) { was[i].copy(pts[i]); pts[i].set(0, L * (1 - i * 0.22), 0).applyMatrix4(this.M); }
      // следующий удар по той же машине засчитается, когда мах кончился (конец почти встал) или клинок вышел из неё
      if (this.hitOn && (sp < 1.0 || !this.bladeIn(this.hitOn, pts, 0.16))) this.hitOn = null;
      const stuck = this.clip(_c, _a) + main.push.length();
      if (this.tipOk && dt > 0) {
        if (sp > 1.7 && this.hitCd <= 0 && this.broken()) this.nagBroken();
        else if (sp > 1.7 && this.hitCd <= 0 && w.tool && g.toolBlow(w.tool, null, null, _a, sp)) { this.hitCd = w.swing; g.app.pulse(main.ctrl, 0.9, 60); }
        else if (sp > 1.7 && this.hitCd <= 0 && this.vel.length() > 1.6 && g.glassBlow(null, null, 0, _a, this.tipV)) { this.hitCd = w.swing; this.use(); g.app.pulse(main.ctrl, 1, 80); }
        else if (sp > 1.7 && this.hitCd <= 0) {
          // мах за кадр уходит на 10–20 см: проверяется весь путь каждой точки клинка, а не только где она сейчас
          const hit = this.sweep(pts, was);
          const r = hit && hit.r !== this.hitOn ? hit.r : null;
          if (r) {
            this.landed(r, w, clamp(sp / 3.5, 0.5, 1.3), null, hit.p, this.tipV);
            this.hitCd = 0.22 * (1 - this.fxAt('flurry')); this.hitOn = r; g.app.pulse(main.ctrl, 1, 90);
          }
          else if (stuck > 0.01 && sp > 2.4 && this.wallCd <= 0) {
            // со всего маху в стену: стук, отдача в руку, пыль
            this.wallCd = 0.3; g.sfx.thud(clamp(sp / 5, 0.4, 1)); g.app.pulse(main.ctrl, 0.7, 45); g.fx.burst(_a, 0xb0aca0, 4, 1.5, 0.3);
            if (w.noise) g.noise(_a.x, _a.y, _a.z, w.noise * 0.6, 'hit');
          }
        }
      }
      this.tipOk = true;
      return used;
    }
    if (w.kind === 'xbow') {
      _m2.compose(main.pos, main.ctrl.getWorldQuaternion(_q), _s);
      this.hold(_m2, false, id, -1, main.push); this.handPose = main.trig ? POSE_FIRE : POSE_GUN; this.shown = true;
      _a.set(0, 0.04, -0.42).applyMatrix4(this.M);
      this.clip(_c.copy(main.pos).add(main.push), _a);
      const st = this.st[this.sel], tip = _a.clone(), dir = new THREE.Vector3(0, 0, -1).applyQuaternion(_q);
      if (main.trigDown && !this.drawing) {
        if (this.broken()) this.nagBroken();
        else if (st.ch) { if (this.fireBolt(tip, dir)) g.app.pulse(main.ctrl, 0.8, 50); }
        else { g.sfx.dry(); g.app.pulse(main.ctrl, 0.2, 15); if (g.time > this.nagT) { this.nagT = g.time + 4; g.hud.toast(this.arrowsLeft() ? 'Not loaded: grip an arrow behind your left shoulder, put it on the string, pull back' : 'No arrows', 4); } }
      }
      if (!st.ch && off) this.loadBolt(off, main, head, yaw, used, st); else { this.nocked = null; this.drawing = false; this.draw = 0; }
      // заряжен — видно, куда полетит: дуга точками, как у лука
      this.aim = st.ch && this.arrowsLeft() ? { o: tip, d: dir, draw: 1, sp: w.speed * fxMod(this.fxOf(), 'fly') } : null;
      return used;
    }
    if (w.kind === 'gun') {
      const st = this.st[this.sel], GM = GUNM[id];
      _m2.compose(main.pos, main.ctrl.getWorldQuaternion(_q), _s);
      this.hold(_m2, false, id, -1, main.push);
      // длинный ствол: вторая рука на цевье — ствол смотрит по линии двух рук, разброс вдвое меньше
      if (GM.fore && off) {
        _b.set(GM.fore[0], GM.fore[1], GM.fore[2]).applyMatrix4(this.M);
        if (off.sqDown && off.free && !this.vrMag && off.pos.distanceTo(_b) < BRACE) { this.brace = true; g.app.pulse(off.ctrl, 0.3, 20); }
        if (this.brace && (!off.sq || off.pos.distanceTo(main.pos) > 0.8)) this.brace = false;
        if (this.brace && (!this.rack || w.pump)) {
          used.off = true;
          _a.setFromMatrixPosition(this.M);
          _z.copy(_a).sub(off.pos); _z.y += GM.fore[1];
          if (_z.lengthSq() > 0.01) {
            _z.normalize(); _y.setFromMatrixColumn(this.M, 1); _x.crossVectors(_y, _z);
            if (_x.lengthSq() > 1e-4) { _x.normalize(); _y.crossVectors(_z, _x); this.M.makeBasis(_x, _y, _z).setPosition(_a); _q.setFromRotationMatrix(this.M); }
          }
        }
      } else this.brace = false;
      // короткий ствол: вторая рука снизу обхватывает кулак с рукоятью — хват двумя руками, разброс меньше
      if (!GM.fore && off) {
        _b.setFromMatrixPosition(this.handM);
        if (off.sqDown && off.free && !this.vrMag && !this.rack && off.pos.distanceTo(_b) < SUPPORT) { this.cup = true; g.app.pulse(off.ctrl, 0.3, 20); }
        if (this.cup && (!off.sq || off.pos.distanceTo(_b) > 0.3 || this.vrMag || this.rack)) this.cup = false;
      } else this.cup = false;
      this.support = this.brace || this.cup;
      if (this.support) {
        used.off = true;
        if (this.brace) {
          // ладонь вверх под цевьём, пальцы вдоль ствола, большой — слева
          this.offM.copy(this.M).multiply(_m.makeTranslation(GM.fore[0], GM.fore[1] - 0.032, GM.fore[2] + 0.04)).multiply(_m3.makeRotationZ(Math.PI / 2)).multiply(_m.makeTranslation(-PALM, 0, 0));
        } else {
          // левая ладонь прижата к пальцам правой слева и снизу, большой палец — вдоль рамки вперёд
          this.offM.copy(this.handM).multiply(_m.makeTranslation(-0.05, -0.018, -0.012)).multiply(_m3.makeRotationZ(0.35));
        }
      }
      // отдача: ствол подбрасывает вокруг рукояти и толкает назад, кисть (и вторая рука) идут вместе с ним.
      // Двумя руками подброс меньше; следующий выстрел очереди уходит чуть выше, если не держать
      if (this.rec > 0) {
        const f = this.rec * this.rec, gp = GRIP[id], kick = REC[id] || REC.pistol, a = kick[0] * f * (this.support ? 0.55 : 1);
        _m.makeTranslation(0, gp[0], gp[1]).multiply(_m3.makeRotationX(a)).multiply(_m4.makeTranslation(0, -gp[0], -gp[1] + kick[1] * f));
        _m.premultiply(this.M).multiply(_m3.copy(this.M).invert());      // тот же сдвиг — в мире
        this.M.premultiply(_m); this.handM.premultiply(_m); if (this.support) this.offM.premultiply(_m);
      }
      this.handPose = main.trig ? POSE_FIRE : POSE_GUN; this.shown = true;
      // двумя руками видно, куда ляжет граната: та же дуга, что у лука
      this.aim = null;
      if (w.lob && st.ch && this.brace) { _a.set(GM.muzzle[0], GM.muzzle[1], GM.muzzle[2]).applyMatrix4(this.M); this.aim = { o: _a.clone(), d: new THREE.Vector3(0, 0, -1).applyQuaternion(_q), draw: 1, sp: w.lob }; }
      _a.set(GM.muzzle[0], GM.muzzle[1], GM.muzzle[2]).applyMatrix4(this.M);
      this.clip(_c.copy(main.pos).add(main.push), _a);
      if ((w.auto ? main.trig : main.trigDown) && this.cd <= 0) {
        if (this.broken()) this.nagBroken();
        else if (st.ch) {
          _a.set(GM.muzzle[0], GM.muzzle[1], GM.muzzle[2] + 0.05).applyMatrix4(this.M); _v.set(0, 0, -1).applyQuaternion(_q);
          this.shoot(_a, _v, _a.clone()); g.app.pulse(main.ctrl, 1, w.auto ? 40 : 70); if (this.support && off) g.app.pulse(off.ctrl, 0.5, 40);
        } else if (main.trigDown) { g.sfx.dry(); g.app.pulse(main.ctrl, 0.2, 15); if (g.time > this.nagT) { this.nagT = g.time + 4; g.hud.toast(w.lob ? (st.mag < 0 ? 'Open — a grenade is behind your shoulder' : 'Empty — the grip breaks it open') : st.mag > 0 ? (w.pump ? 'Pump it' : w.bolt ? 'Work the bolt' : 'Rack the slide') : w.wheel || !GM.mag ? 'Empty — rounds are behind your shoulder' : st.mag < 0 ? 'No magazine — take one from behind your shoulder' : 'Empty — grip drops the magazine'); } }
      }
      this.trigK = main.trig ? 1 : 0;
      // хват руки с оружием — сбросить магазин: он падает из рукояти (патроны в нём — обратно в сумку)
      if (main.sqDown && !main.hold && st.mag >= 0 && GM.mag) {
        if (st.mag) g.bag.add(st.am, st.mag);
        st.mag = -1; g.sfx.magOut(); g.app.pulse(main.ctrl, 0.4, 25); used.main = true;
        this.dropMag(id);
      }
      if (w.lob && main.sqDown && !main.hold && !this.vrMag) { this.breakOpen(st); g.app.pulse(main.ctrl, 0.5, 30); used.main = true; }
      if (off) {
        _a.set(GM.well[0], GM.well[1], GM.well[2]).applyMatrix4(this.M);       // приёмник магазина
        if (GM.bolt) _b.set(GM.bolt[0], GM.bolt[1], GM.bolt[2]).applyMatrix4(this.M); else _b.set(0, 99, 0);       // затвор
        const fed = !GM.mag;      // патроны вкладывают по одному (барабан, трубка): магазин не снимают
        if (off.sqDown && off.free) {
          if ((fed && !w.lob ? st.mag < this.room(st) : st.mag < 0) && !this.vrMag && overShoulder(off.pos, head, yaw)) {
            const am = this.pickAmmo(st);
            if (am !== st.am && fed) this.setAmmo(st, am); else if (am !== st.am) { if (st.ch) { g.bag.add(st.am, 1); st.ch = false; } st.am = am; }
            this.vrAm = st.am;
            this.vrMag = g.bag.take(st.am, fed ? this.room(st) - Math.max(0, st.mag) : magCap(st));
            if (this.vrMag) { g.sfx.grab(); g.app.pulse(off.ctrl, 0.6, 40); } else g.hud.toast('No rounds');
          } else if (!this.vrMag && GM.bolt && off.pos.distanceTo(_b) < 0.13) { _z.set(0, 0, 1).applyQuaternion(_q); this.rack = { p: off.pos.clone(), s0: _v.copy(off.pos).sub(main.pos).dot(_z), done: false, back: false }; g.app.pulse(off.ctrl, 0.4, 25); }
        }
        if (this.vrMag) {
          used.off = true;
          if (!off.sq) { g.bag.add(st.am, this.vrMag); this.vrMag = 0; }      // отпустил — магазин вернулся в сумку
          else if (off.pos.distanceTo(_a) < 0.1) {
            if (fed) { st.mag = Math.max(0, st.mag) + this.vrMag; if (w.wheel && !st.ch && st.mag > 0) { st.mag--; st.ch = true; } } else st.mag = this.vrMag;
            this.vrMag = 0; g.sfx.magIn(); g.app.pulse(off.ctrl, 0.7, 40); g.app.pulse(main.ctrl, 0.4, 30);
            // затвор стоял на задержке (магазин кончился) — новый магазин его отпускает, патрон дослан
            if (GM.locks && !st.ch && st.mag > 0) { st.mag--; st.ch = true; g.sfx.rack(); g.app.pulse(main.ctrl, 0.7, 30); }
          }
        }
        if (this.rack) {
          used.off = true;
          _z.set(0, 0, 1).applyQuaternion(_q);
          // ход — вдоль ствола, от того места, где рука взялась (ствол может поворачиваться за рукой)
          const pull = _v.copy(off.pos).sub(main.pos).dot(_z) - this.rack.s0, need = w.pump ? 0.07 : 0.035;
          this.rackPull = clamp(pull, 0, need + 0.01);
          if (w.pump) {
            // помпа: назад — дослан, вперёд — готова к следующему ходу; хват можно не отпускать
            if (!this.rack.back && pull > need) { this.rack.back = true; this.cycle(st); g.app.pulse(off.ctrl, 0.8, 30); }
            else if (this.rack.back && pull < 0.025) { this.rack.back = false; g.app.pulse(off.ctrl, 0.3, 15); }
          } else if (pull > need && !this.rack.done) { this.rack.done = true; g.app.pulse(off.ctrl, 0.8, 30); }
          if (!off.sq || off.pos.distanceTo(_b) > 0.35) {
            if (this.rack.done && !w.pump) this.cycle(st);
            this.rack = null; this.rackPull = 0;
          }
        }
      }
      this.reloadHint(st, GM, w);
      return used;
    }
    if (w.kind !== 'bow' || !off) { this.nocked = null; this.aim = null; }
    if (w.kind !== 'gun') this.support = this.cup = false;
    if (w.kind === 'bow' && off) {
      // лук — в левой руке; правая берёт тетиву, тянет и отпускает
      this.hold(off.grip.matrixWorld, 'bow', 'bow', 1, off.push); this.handI = 0; this.handPose = POSE.wrap; this.shown = true;
      _a.setFromMatrixPosition(this.M);
      _b.set(0, 0, BOW.rest).applyMatrix4(this.M);
      // как во Frontier: стрела берётся из-за плеча (колчан за спиной) хватом правой, подносится к тетиве —
      // ложится на неё, и её тянут назад, не разжимая хвата; отпустили — выстрел по линии двух рук
      if (!this.drawing && !this.nocked) {
        if (main.sqDown && behind(main.pos.x, main.pos.y, main.pos.z, head.x, head.y, head.z, yaw)) {
          if (this.arrowsLeft()) { this.nocked = 'hand'; g.app.pulse(main.ctrl, 0.5, 30); g.sfx.pick(); } else g.hud.toast('No arrows in the quiver');
        }      // у тетивы без стрелы хват ничего не делает: стрела — только из-за спины
        // подсказка — только когда рука тянется к плечу: рука с подписью не притягивает вещи (carry.update, near)
        else if (main.pos.distanceTo(head) < 0.4) main.label = this.arrowsLeft() ? `Bow — grip here to take an arrow (${ITEMS[this.arrowAm()].name.toLowerCase()})` : 'Bow — no arrows';
      }
      if (this.nocked === 'hand') {
        used.main = true;
        if (!main.sq) { this.nocked = null; }      // разжал — стрела вернулась в колчан
        else if (main.pos.distanceTo(_b) < BOW.grab) { this.nocked = null; this.drawing = true; g.app.pulse(main.ctrl, 0.6, 35); g.app.pulse(off.ctrl, 0.4, 25); g.sfx.creak('wood', 0.4); }
        else { main.label = 'Bring the arrow to the string'; this.arrowM.copy(main.grip.matrixWorld).multiply(ARROW_IN_HAND); }
      }
      if (this.drawing) {
        used.main = true;
        const pull = clamp(main.pos.distanceTo(_a) - BOW.rest, 0, BOW.pull), was = this.draw;
        this.draw = Math.min(1, pull / (BOW.pull * this.fxAt('draw')));      // «Быстрое натяжение» — полная сила раньше
        this.pullM = pull;
        if (Math.floor(pull / 0.06) !== Math.floor(was * BOW.pull / 0.06)) g.app.pulse(main.ctrl, 0.25 + 0.5 * this.draw, 14);
        // нос лука — на линии двух рук
        _z.copy(main.pos).sub(_a);
        if (_z.length() > 0.04) {
          _z.normalize(); _y.setFromMatrixColumn(this.M, 1); _x.crossVectors(_y, _z);
          if (_x.lengthSq() > 1e-4) { _x.normalize(); _y.crossVectors(_z, _x); this.M.makeBasis(_x, _y, _z).setPosition(_a); this.handM.copy(this.M).multiply(_m.makeTranslation(-PALM, GRIP.bow[0], GRIP.bow[1] + KNUCK)); }
        }
        if (!main.sq) {
          this.drawing = false;
          // разжатые пальцы дёргают руку вперёд: в кадре отпускания натяжение и направление уже не те, что
          // показывала дуга. Стрела уходит так, как стояла в прошлом кадре (this.aim) — куда показывала дуга.
          const A = this.aim, pw = A ? A.draw : this.draw;
          if (pw > 0.2) { if (A) this.fireArrow(A.o, A.d, pw); else { _v.copy(_a).sub(main.pos).normalize(); this.fireArrow(_a, _v, pw); } g.app.pulse(off.ctrl, 0.5 + 0.4 * pw, 50); }
          this.draw = 0;
        } else {
          // куда полетит: дуга точками, как во Frontier (та же скорость и тяжесть, что у настоящей стрелы, и
          // свойство лука «Настильный» — fly)
          _v.copy(_a).sub(main.pos).normalize();
          this.aim = { o: _a.clone(), d: _v.clone(), draw: this.draw, sp: w.speed * (0.3 + 0.7 * this.draw) * fxMod(this.fxOf(), 'fly') };
          main.label = this.draw > 0.2 ? 'Let go to shoot' : 'Pull back';
        }
      }
      if (!this.drawing) this.aim = null;
    }
    return used;
  }

  // Оружие id в кисти: base — матрица кисти (рукоять контроллера), tilt — наклонить, как инструменты Frontier;
  // ps — какая рука (+1 левая, −1 правая). Заполняет handM (кисть) и M (оружие, рукоятью в кулаке).
  hold(base, tilt, id, ps, push = null) {
    const gp = GRIP[id];
    this.handM.copy(base);
    if (push) { const e = this.handM.elements; e[12] += push.x; e[13] += push.y; e[14] += push.z; }
    if (tilt) this.handM.multiply(tilt === 'bow' ? TILT_BOW : TILT);
    // рукоять проходит через кулак; у холодного — наискось (DIAG): поворот вокруг середины кулака
    this.M.copy(this.handM).multiply(_m.makeTranslation(ps * PALM, 0, -KNUCK));
    if (tilt === true) this.M.multiply(DIAG);
    this.M.multiply(_m.makeTranslation(0, -gp[0], -gp[1]));
  }

  // Оружие не входит в стену: если между рукой и концом (tip, в мире) есть преграда, оружие вместе с кистью
  // отодвигается назад вдоль себя, и конец остаётся на её поверхности. Возвращает, на сколько отодвинуто.
  clip(from, tip) {
    _b.copy(tip).sub(from);
    const len = _b.length();
    if (len < 1e-4) return 0;
    _b.divideScalar(len);
    const t = this.g.city.solids.ray(from.x, from.y, from.z, _b.x, _b.y, _b.z, len);
    if (t >= len) return 0;
    const back = len - t;
    for (const m of [this.M, this.handM]) { const e = m.elements; e[12] -= _b.x * back; e[13] -= _b.y * back; e[14] -= _b.z * back; }
    tip.addScaledVector(_b, -back);
    return back;
  }

  // ------------------------------------------------------------------ шаг

  step(dt, o, d) {
    const g = this.g, s = g.city.solids, w = this.cur();
    if (this.cd > 0) this.cd -= dt;
    // «Самопочинка»: 10 секунд без ударов и выстрелов — вещь понемногу чинится сама (полностью — минуты за четыре)
    if (g.time - this.usedT > 10) for (let i = 0; i < 5; i++) if (this.wear[i] > 0 && fxMod(this.fx[i], 'mend')) this.wear[i] = Math.max(0, this.wear[i] - this.durOf(i) * dt / 240);
    this.bitsStep(dt);
    if (this.cylA < this.cylGoal) this.cylA = Math.min(this.cylGoal, this.cylA + dt * 14);
    if (g.app.state.mode !== 'vr' && this.trigK > 0) this.trigK = Math.max(0, this.trigK - dt * 8);
    if (this.kick > 0) this.kick = Math.max(0, this.kick - dt * 7);
    if (this.rec > 0) this.rec = Math.max(0, this.rec - dt * 4);
    if (this.flash > 0) this.flash -= dt;
    if (this.swing > 0) {
      this.swing -= dt;
      if (!this.swung && w && w.kind === 'melee' && this.swing < w.swing * (1 - this.fxAt('flurry')) * 0.55) { this.swung = true; this.strike(o, d); }
    }
    if (this.reloadT > 0 && w && w.kind === 'gun') {
      const st = this.st[this.sel], f = 1 - (this.reloadT -= dt) / w.reload;
      if (f > 0.5 && this.reloadDid < 1) { this.reloadDid = 1; const keep = Math.max(0, st.mag); st.mag = keep + g.bag.take(st.am, this.room(st) - keep); g.sfx.magIn(); }
      if (f > 0.85 && this.reloadDid < 2) { this.reloadDid = 2; if (!st.ch && st.mag > 0) { st.mag--; st.ch = true; g.sfx.rack(); } }
      if (this.reloadT <= 0) g.dirty = true;
    }
    // помпа и продольный затвор на экране взводятся сами, пока идёт пауза между выстрелами
    if (w && w.kind === 'gun' && (w.pump || w.bolt) && g.app.state.mode !== 'vr' && this.reloadT <= 0) { const st = this.st[this.sel]; if (!st.ch && st.mag > 0 && this.cd <= 0.25 && this.cd > 0) { st.mag--; st.ch = true; g.sfx.rack(); } }
    if (this.span > 0 && w && w.kind === 'xbow') { this.span -= dt; if (this.span <= 0) { this.st[this.sel].ch = true; g.sfx.creak('wood', 0.5); } }
    if (this.heal) {
      this.heal.t -= dt;
      if (this.heal.t <= 0) {
        const id = this.heal.id;
        this.heal = null;
        if (g.bag.take(id, 1)) { g.hp = Math.min(MAX_HP, g.hp + HEAL[id][0]); g.hud.toast(`+${HEAL[id][0]} health`); g.sfx.pick(); g.dirty = true; }
      }
    }
    // стрелы и брошенные вещи
    for (let i = this.fly.length - 1; i >= 0; i--) {
      const q = this.fly[i];
      // средняя за кадр вертикальная скорость: путь точно по параболе — по той же, что дуга прицела
      const vy = q.vy - 0.5 * G * dt;
      q.vy -= G * dt;
      const sp = Math.hypot(q.vx, vy, q.vz), st = sp * dt, dx = q.vx / sp, dy = vy / sp, dz = q.vz / sp;
      const wall = s.ray(q.x, q.y, q.z, dx, dy, dz, st, q.kind !== 'thrown'), hit = g.robots.hitRay(q.x, q.y, q.z, dx, dy, dz, Math.min(st, wall));
      if (q.kind === 'nade') {
        q.far += st;
        _a.set(q.x, q.y, q.z); g.glassShot(_a, _v.set(dx, dy, dz), Math.min(st, wall));      // стекло на пути вылетает, граната летит дальше
        if (g.time > (q.puff || 0)) { q.puff = g.time + 0.03; _a.set(q.x, q.y, q.z); g.fx.burst(_a, 0x9a9a94, 1, 0.3, 0.7); }
      }
      if (hit || wall < st || (q.t -= dt) <= 0) {
        const t = hit ? hit.t : Math.min(wall, st), x = q.x + dx * t, y = q.y + dy * t, z = q.z + dz * t;
        _a.set(x, y, z);
        if (q.kind === 'nade') { this.fly.splice(i, 1); g.grenade(q, x - dx * 0.12, y - dy * 0.12, z - dz * 0.12, hit); continue; }
        if (hit) {
          g.robots.damage(hit.r, q.dmg, { pen: q.pen || 0, mod: hit.mod, arrow: q.kind === 'arrow', x: q.sx, z: q.sz, px: x, py: y, pz: z, fx: q.fx }); this.confirm(0.8);
          g.sfx.thud(0.8);
        }
        const bx = x - dx * 0.15, bz = z - dz * 0.15, gy = s.ground(bx, y + 0.1, bz, 0.1);
        if (q.kind === 'arrow' && q.keep && Math.random() < q.keep) { g.bag.add(q.id, 1); g.hud.toast('The arrow came back to the quiver', 1.2); }      // «Возвратная»
        else if (q.kind === 'arrow') { if (Math.random() < (hit ? 0.5 : 0.75)) g.city.drop(q.id, 1, bx, gy, bz); else g.fx.burst(_a, 0xa67c49, 4, 1.5, 0.4); if (!hit) g.sfx.thud(0.3); }
        else {
          const T = THROWN[q.id];
          g.noise(x, y, z, T.noise, 'impact');
          if (T.breaks) { g.fx.burst(_a, 0xa9d4dc, 12, 3, 0.5); g.sfx.smash(); if (T.blast) g.blast(_a.x, _a.y, _a.z, T.blast[0], T.blast[1]); } else { g.city.drop(q.id, 1, bx, gy, bz); g.sfx.clank(); }
        }
        this.fly.splice(i, 1);
        continue;
      }
      q.x += q.vx * dt; q.y += vy * dt; q.z += q.vz * dt;
    }
  }

  // ------------------------------------------------------------------ отрисовка

  // cam — камера (на экране оружие рисуется перед ней). light(x, y, z) — освещённость.
  render(lit, glow, vr, cam, light) {
    const g = this.g, w = this.cur(), id = this.id();
    for (const q of this.fly) {
      const sp = Math.hypot(q.vx, q.vy, q.vz) || 1, k = light(q.x, q.y, q.z);
      if (q.kind === 'arrow') {
        // стрела смотрит вдоль скорости (наконечник — −Z модели), летящая точка — у наконечника: где стрела, там и попадание
        _z.set(-q.vx / sp, -q.vy / sp, -q.vz / sp);
        _x.crossVectors(_y.set(0, 1, 0), _z); if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0); _x.normalize(); _y.crossVectors(_z, _x);
        _m.makeBasis(_x, _y, _z).setPosition(q.x + _z.x * 0.6, q.y + _z.y * 0.6, q.z + _z.z * 0.6);
        lit.boxes(_m.elements, AM[q.id] || M.arrow, k);
        continue;
      }
      if (q.kind === 'nade') {
        _y.set(q.vx / sp, q.vy / sp, q.vz / sp); _x.set(-_y.z, 0, _y.x); if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0); _x.normalize(); _z.crossVectors(_x, _y);
        _m.makeBasis(_x, _y, _z).setPosition(q.x, q.y, q.z);
        lit.boxes(_m.elements, NADEM[q.id], k);
        continue;
      }
      const yaw = Math.atan2(-q.vx, -q.vz), c = Math.cos(yaw), n = Math.sin(yaw);
      _e[0] = c; _e[1] = 0; _e[2] = -n; _e[3] = 0; _e[4] = 0; _e[5] = 1; _e[6] = 0; _e[7] = 0; _e[8] = n; _e[9] = 0; _e[10] = c; _e[11] = 0; _e[12] = q.x; _e[13] = q.y; _e[14] = q.z; _e[15] = 1;
      joint(_e2, _e, 0, 0, 0, Math.asin(clamp(q.vy / sp, -1, 1)), 0, g.time * 9);
      lit.boxes(_e2, held(q.id), k);
    }
    for (const q of this.bits) lit.boxes(q.e, q.C, light(q.e[12], q.e[13], q.e[14]));
    if (!id || this.heal) return;
    let m = this.M;
    if (!vr) {
      // перед камерой, справа внизу
      const kind = this.sel === 5 ? 'throw' : w.kind;
      _m.copy(cam.matrixWorld);
      if (kind === 'melee') {
        const f = this.swing > 0 ? 1 - this.swing / w.swing : 0, sw = Math.sin(f * Math.PI);
        _m.multiply(_m2.makeTranslation(0.24 - sw * 0.2, -0.3 + sw * 0.05, -0.42 - sw * 0.16)).multiply(_m2.makeRotationX(-0.5 - sw * 1.3)).multiply(_m2.makeRotationZ(-0.25 + sw * 0.5));
      } else if (kind === 'gun' || kind === 'xbow') {
        const rl = this.reloadT > 0 ? Math.sin((1 - this.reloadT / w.reload) * Math.PI) : this.span > 0 ? 0.5 : 0, fw = kind === 'gun' ? GUNM[id].desk : 0.1;
        // правая кнопка: к глазу — целик в 14 см перед глазом, линия прицела — по центру кадра (пуля летит по
        // взгляду, ствол ему параллелен); с прицелом на ствольной коробке — его точки
        const SG = kind === 'gun' ? GUNM[id].sight : XBOW.sight, sc = kind === 'gun' && SG && hasScope(this.st[this.sel]);
        // (гранатомёт остаётся у бедра: у глаза ствол закрыл бы дугу)
        this.adsK = Math.max(0, Math.min(1, (this.adsK || 0) + (g.mouse.ads && SG && !rl && !w.lob ? 0.12 : -0.12)));
        const ak = this.adsK * this.adsK * (3 - 2 * this.adsK);
        // у глаза метка экрана закрыла бы мушку
        const ads = ak > 0.5;
        if (ads !== this.adsOn) { this.adsOn = ads; const el = typeof document !== 'undefined' && document.getElementById('crosshair'); if (el) el.style.opacity = ads ? '0' : ''; }
        if (ak > 0) {
          const sy = sc ? GUNM[id].muzzle[1] + 0.062 : SG.y, sr = sc ? -0.028 : SG.r;
          _v.set(0.17, -0.15, -0.4 - fw).lerp(_a.set(0, -sy, -0.14 - sr), ak);
          _m.multiply(_m2.makeTranslation(_v.x, _v.y, _v.z + this.kick * 0.03)).multiply(_m2.makeRotationX(this.kick * (w.long ? 0.1 : 0.22)));
        } else _m.multiply(_m2.makeTranslation(0.17, -0.15 - rl * 0.12, -0.4 - fw + this.kick * 0.03)).multiply(_m2.makeRotationX(this.kick * (w.long ? 0.1 : 0.22) - rl * 0.7));
      } else if (kind === 'bow') _m.multiply(_m2.makeTranslation(0.1, -0.1, -0.5)).multiply(_m2.makeRotationZ(-0.25));
      else _m.multiply(_m2.makeTranslation(0.24, -0.2 + this.charge * 0.1, -0.4 + this.charge * 0.12));
      m = _md.copy(_m);
    } else if (!this.shown) return;
    const e = m.elements;
    this.RM.copy(m);
    _a.setFromMatrixPosition(m);
    const k = light(_a.x, _a.y, _a.z);
    if (this.sel === 5) { lit.boxes(e, vr ? modelC(id) : held(id), k); return; }
    if (w.kind === 'melee') { lit.boxes(e, M[id], k); return; }
    if (this.aim && w.lob) this.arc(glow);
    if (w.kind === 'gun') {
      const st = this.st[this.sel], GM = GUNM[id], open = GM.locks && !st.ch && st.mag <= 0;
      // затвор: отдача гонит его назад на весь ход, пустой магазин держит открытым, рука тянет при взводе
      const back = Math.max(Math.min(1, this.kick * 1.6) * GM.travel * (w.pump || w.bolt ? 0.15 : 0.85), this.rackPull || 0, open ? GM.travel * 0.8 : 0);
      lit.boxes(e, GM.body, k);
      _e.set(e); _e[12] += e[8] * back; _e[13] += e[9] * back; _e[14] += e[10] * back;
      if (GM.hinge) {
        // ствол переломлен: в шлеме — пока открыт, на экране — пока идёт перезарядка
        const want = vr ? (st.mag < 0 ? 1 : 0) : this.reloadT > 0 && this.reloadT < w.reload * 0.85 && this.reloadT > w.reload * 0.15 ? 1 : 0;
        this.openK = clamp((this.openK || 0) + (want ? 0.12 : -0.16), 0, 1);
        const [hy, hz] = GM.hinge;
        _m2.fromArray(e).multiply(_m.makeTranslation(0, hy, hz)).multiply(_m3.makeRotationX(-GM.open * this.openK)).multiply(_m4.makeTranslation(0, -hy, -hz));
        _e.set(_m2.elements);
      }
      lit.boxes(_e, GM.slide, k);
      if (GM.mag && st.mag >= 0 && !(this.reloadT > 0 && this.reloadDid < 1 && this.reloadT < w.reload * 0.8)) {
        _m2.fromArray(e).multiply(_m.makeTranslation(GM.magAt[0], GM.magAt[1], GM.magAt[2])).multiply(_m3.makeRotationX(GM.magTilt));
        lit.boxes(_m2.elements, GM.mag, k);
      }
      if (GM.cyl) { _m2.fromArray(e).multiply(_m.makeTranslation(GM.cylAt[0], GM.cylAt[1], GM.cylAt[2])).multiply(_m3.makeRotationZ(this.cylA)); lit.boxes(_m2.elements, GM.cyl, k); }
      // спуск — за пальцем; курок револьвера взводится тем же нажатием и падает
      const tk = vr ? this.trigK : Math.min(1, this.trigK * 1.5);
      for (const [P, a] of [[GM.trigger, GM.trigger && GM.trigger.swing * tk], [GM.hammer, GM.hammer && GM.hammer.cock * (vr ? tk : this.kick > 0.6 ? 0 : tk)]]) {
        if (!P) continue;
        _m2.fromArray(e).multiply(_m.makeTranslation(P.at[0], P.at[1], P.at[2])).multiply(_m3.makeRotationX(a));
        lit.boxes(_m2.elements, P.C, k);
      }
      if (!st.ch && GM.bolt && (st.mag > 0 || !open)) glow.put(_e, GM.bolt[0], GM.bolt[1] + 0.012, GM.bolt[2], 0.012, 0.006, 0.02, 1, 0.2, 0.15, 1.4);      // просит взвода
      if (vr && this.hint === 'drop' && GM.mag) { _m2.fromArray(e).multiply(_m.makeTranslation(GM.magAt[0], GM.magAt[1], GM.magAt[2])).multiply(_m3.makeRotationX(GM.magTilt)); glow.put(_m2.elements, 0, -0.105, 0, 0.034, 0.006, 0.05, 1, 0.75, 0.2, 1.2 + 0.6 * Math.sin(g.time * 8)); }
      if (vr && this.hint === 'insert') glow.put(e, GM.well[0], GM.well[1], GM.well[2], 0.03, 0.03, 0.03, 0.3, 1, 0.4, 0.8 + 0.5 * Math.sin(g.time * 8));
      // обвес: глушитель на срезе, прицел сверху, лазер под стволом и его точка на цели
      const mz = GM.muzzle;
      if (this.flash > 0 && !hasSil(st)) {
        // вспышка у среза: два креста огня на 50 мс
        const f = this.flash / 0.05, L = w.long ? 0.16 : 0.1;
        glow.put(e, mz[0], mz[1], mz[2] - L / 2, 0.05 * f, 0.05 * f, L, 1, 0.75, 0.3, 2.4 * f);
        glow.put(e, mz[0], mz[1], mz[2] - 0.02, 0.11 * f, 0.02, 0.02, 1, 0.6, 0.2, 2 * f); glow.put(e, mz[0], mz[1], mz[2] - 0.02, 0.02, 0.11 * f, 0.02, 1, 0.6, 0.2, 2 * f);
      }
      if (hasSil(st)) lit.put(e, mz[0], mz[1], mz[2] - 0.07, ATTM.att_sil[0], ATTM.att_sil[1], ATTM.att_sil[2], 0.14, 0.15, 0.18, k);
      if (hasScope(st)) lit.put(e, 0, mz[1] + 0.045, -0.1, ATTM.att_scope[0], ATTM.att_scope[1], ATTM.att_scope[2], 0.14, 0.15, 0.18, k);
      // прицельные точки: зелёная на мушке, красные на целике; со съёмным прицелом — на его трубе (открытые им закрыты)
      const SG = GM.sight;
      if (SG) {
        const sc = hasScope(st), M0 = SG.slide && !sc ? _e : e;
        const y = sc ? mz[1] + 0.062 : SG.y, f = sc ? -0.172 : SG.f, r = sc ? -0.028 : SG.r, gap = sc ? 0.006 : SG.gap, d = 0.0026;
        const df = Math.min(0.0075, d * (1 + (r - f) * 3));      // мушка дальше от глаза — точка крупнее, чтобы читалась так же
        glow.put(M0, 0, y, f, df, df, 0.001, 0.25, 1, 0.35, 2.2);
        glow.put(M0, -gap, y, r, d, d, 0.001, 1, 0.18, 0.12, 1.6); glow.put(M0, gap, y, r, d, d, 0.001, 1, 0.18, 0.12, 1.6);
      }
      if ((st.a.includes('att_mag') || st.a.includes('att_drum')) && GM.mag) lit.put(e, GM.well[0], GM.well[1] - 0.07, GM.well[2], 0.022, 0.07, 0.034, 0.27, 0.3, 0.34, k);
      if (hasLaser(st)) {
        lit.put(e, 0, mz[1] - 0.03, mz[2] + 0.1, 0.02, 0.02, 0.05, 0.14, 0.15, 0.18, k);
        _a.set(mz[0], mz[1], mz[2]).applyMatrix4(m); _v.set(-e[8], -e[9], -e[10]).normalize();
        const t = Math.min(g.city.solids.ray(_a.x, _a.y, _a.z, _v.x, _v.y, _v.z, 60, true), 60), hit = g.robots.hitRay(_a.x, _a.y, _a.z, _v.x, _v.y, _v.z, t), tt = (hit ? hit.t : t) - 0.02;
        if (tt < 59) { const sz = 0.012 + tt * 0.0025; glow.put(IDENT, _a.x + _v.x * tt, _a.y + _v.y * tt, _a.z + _v.z * tt, sz, sz, sz, 1, 0.1, 0.08, 2.2); }
      }
      return;
    }
    if (w.kind === 'xbow') {
      lit.boxes(e, M.xbow, k);
      const ch = this.st[this.sel].ch, going = vr ? this.drawing : this.span > 0;      // тетива: взведена — у замка, спущена — у плеч, между ними — за рукой
      const zs = ch ? XBOW.cock : XBOW.rest + (XBOW.cock - XBOW.rest) * (going ? (vr ? this.draw : 1 - this.span / (w.span * this.fxAt('draw'))) : 0);
      const [tx, ty, tz] = XBOW.tips;
      for (const sg of [-1, 1]) { const len = Math.hypot(tx, zs - tz), ang = Math.atan2(zs - tz, tx); joint(_e2, e, sg * tx, ty, tz, 0, sg * ang, 0); lit.put(_e2, -sg * len / 2, 0, 0, len, 0.004, 0.004, 0.9, 0.87, 0.78, k); }
      lit.put(e, 0, ty, zs, 0.05, 0.007, 0.007, 0.16, 0.15, 0.14, k);      // обмотка середины тетивы
      if ((ch || going) && this.arrowsLeft()) { joint(_e2, e, 0, XBOW.rail, zs - 0.02, 0, 0, 0); lit.boxes(_e2, AM[this.arrowAm()], k); }
      if (vr && this.nocked === 'hand') {
        lit.boxes(this.arrowM.elements, AM[this.arrowAm()], light(this.arrowM.elements[12], this.arrowM.elements[13], this.arrowM.elements[14]));
        glow.put(e, 0, XBOW.rail, XBOW.rest, 0.03, 0.03, 0.03, 0.3, 1, 0.4, 0.8 + 0.5 * Math.sin(g.time * 8));      // сюда нести стрелу
      }
      const SG = XBOW.sight;
      glow.put(e, 0, SG.y, SG.f, 0.0055, 0.0055, 0.001, 0.25, 1, 0.35, 2.2);
      for (const sg of [-1, 1]) glow.put(e, sg * SG.gap, SG.y, SG.r, 0.0026, 0.0026, 0.001, 1, 0.18, 0.12, 1.6);
      if (this.aim) this.arc(glow);
      return;
    }
    // лук: плечи, тетива через точку хвата, стрела на тетиве
    lit.boxes(e, M.bow, k);
    // тетива — от концов плеч к точке хвата: в шлеме ровно там, где рука, на экране — на 0,6 пути
    const pull = vr && this.drawing ? BOW.rest + (this.pullM ?? this.draw * BOW.pull) : BOW.rest * 0.6 + this.draw * BOW.pull * 0.6, ty = BOW.tip, tz = 0.06;
    for (const sgn of [1, -1]) {
      const len = Math.hypot(ty, pull - tz), ang = Math.atan2(pull - tz, ty);
      joint(_e2, e, 0, sgn * ty, tz, -sgn * ang, 0, 0);      // поворот вокруг X: +ang увёл бы середину вперёд, от лучника
      lit.put(_e2, 0, -sgn * len / 2, 0, 0.004, len, 0.004, 0.9, 0.87, 0.78, k);
    }
    if (this.drawing) { joint(_e2, e, 0, 0, pull, 0, 0, 0); lit.boxes(_e2, AM[this.arrowAm()], k); }
    if (vr && this.nocked === 'hand') lit.boxes(this.arrowM.elements, AM[this.arrowAm()], light(this.arrowM.elements[12], this.arrowM.elements[13], this.arrowM.elements[14]));
    if (vr && this.aim && this.draw > 0.12) this.arc(glow);
  }

  // Дуга прицела: точки через 0,07 с полёта, до первой стены — до 2,5 с полёта (у лука это за сотню метров);
  // дальние точки крупнее, чтобы их было видно. У гранаты они растут быстрее, а место падения отмечено крестом.
  arc(glow) {
    const { o, d, sp } = this.aim, S = this.g.city.solids, N = 36, lob = !!this.cur().lob, flat = this.cur().kind === 'xbow', dt = flat ? 0.035 : 0.07;      // стрела арбалета быстрее: точки чаще, чтобы дуга была видна и в комнате
    let px = o.x, py = o.y, pz = o.z;
    for (let i = 1; i <= N; i++) {
      const t = i * dt, x = o.x + d.x * sp * t, y = o.y + d.y * sp * t - 0.5 * G * t * t, z = o.z + d.z * sp * t;
      const dx = x - px, dy = y - py, dz = z - pz, l = Math.hypot(dx, dy, dz) || 1, w = S.ray(px, py, pz, dx / l, dy / l, dz / l, l, true), far = i * dt * sp;
      if (w < l) {
        if (lob) {
          const L = 0.3 + far * 0.02, T = 0.03 + far * 0.004, near = far - l + w < this.cur().arm, hx = px + dx / l * w, hy = py + dy / l * w + 0.04, hz = pz + dz / l * w;
          // ближе, чем граната взводится, — красный
          for (const [a, b, c] of [[L, T, T], [T, T, L], [T, L, T]]) glow.put(IDENT, hx, hy, hz, a, b, c, 1, near ? 0.15 : 0.75, 0.15, 1.8);
        }
        if (flat) { const r = 0.02 + far * 0.005; glow.put(IDENT, px + dx / l * (w - r), py + dy / l * (w - r), pz + dz / l * (w - r), r, r, r, 1, 0.03, 0.02, 1); }      // куда воткнётся
        break;
      }
      if (i >= (flat ? 1 : 2)) { const f = 1 - i / (N + 2), r = lob ? 0.03 + far * 0.005 : 0.035 * (1 + i / 12); glow.put(IDENT, x, y, z, r, r, r, 1, 0.85 * f + 0.1, 0.4 * f, 0.9 * f + 0.2); }
      px = x; py = y; pz = z;
    }
  }
}

const mc = new Map();
const modelC = (id) => { let m = mc.get(id); if (!m) mc.set(id, m = compile(modelOf(id))); return m; };
// Магазин в свободной руке (перезарядка в шлеме): hand — матрица кисти левой руки.
export function drawMag(lit, hand, k, id = 'pistol', am = null) {
  const GM = GUNM[id] || GUNM.pistol;
  // магазин зажат в кулаке серединой, верхним торцом вперёд-вверх
  if (NADEM[am] && id === 'launcher') { _m2.copy(hand).multiply(_m.makeTranslation(PALM, -0.03, -KNUCK)); lit.boxes(_m2.elements, NADEM[am], k); return; }
  if (GM.mag) { _m2.copy(hand).multiply(_m.makeTranslation(PALM, 0.05, -KNUCK)); lit.boxes(_m2.elements, GM.mag, k); }
  else { _m2.copy(hand).multiply(_m.makeTranslation(PALM, 0, -KNUCK)); for (let i = 0; i < 3; i++) lit.put(_m2.elements, (i - 1) * 0.018, 0.02, -0.01, 0.014, 0.05, 0.014, 0.78, 0.6, 0.2, k); }
}
const heldCache = new Map();
// Вещь в руке: её модель «как лежит», поднятая в кулак.
function held(id) {
  let m = heldCache.get(id);
  if (!m) heldCache.set(id, m = compile(modelOf(id).map((b) => [b[0], b[1] - 0.02, b[2] - 0.04, b[3], b[4], b[5], b[6]])));
  return m;
}

// Строки колеса быстрого выбора: [номер выбора, подпись]. Только то, что есть: оружие на местах, вещь для
// броска, перевязка, инструменты, еда и вода, последний проект постройки.
// Строки колеса быстрого выбора: [номер выбора, подпись, значок (id вещи), подробности]. Только то, что есть:
// оружие на местах, вещь для броска, перевязка, инструменты, еда и вода, последний проект постройки.
export { NOISE };
