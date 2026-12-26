import { BoxBatch } from '../../engine/js/batch.js';
import { clamp, lerp } from '../../engine/js/util.js';
import { B, BLOCKS, BOXES, SOLID, CROWN, DIRS, UNLOADED, H, machineBlock } from './blocks.js';
import { ITEMS } from './items.js';
import { MODELS } from './mesher.js';
import { MACHINES } from './factory.js';
import { GRADES, makeInst, rollGrade } from './quality.js';
import { LAYOUT, MARK_MAX, hasDir, isBlock, isMark, layoutId, layoutKey, layoutCount, makeLayout, turnCells, layoutNeed, partsOf } from './layout.js';
import { IconBatch } from './cargo.js';

// Вид сверху на завод и работа с макетами (layout.js).
//
// Вид сверху — это взгляд с дрона: тело игрока остаётся стоять, где стояло, а дрон взлетает от него и смотрит
// вниз. Всё, что умеет стройка (проект машины, прокладка ленты, разборщик), работает и здесь — но луч достаёт до
// любого места, на которое показывают. На экране дрон висит над точкой (x, y, z) на расстоянии до h под углом
// pitch, и показывают курсором, который двигает мышь (cx, cy — в долях экрана); в шлеме дрон — это голова
// игрока на высоте h над землёй. Кто и как двигает камеру — в main.js; здесь — состояние вида и то, что в нём
// делают.
//
// Дрон летает только по воздуху: в породу и в постройки он не входит (сквозь листву и между стволами —
// пролетает). Под потолком — в пещере, в штольне, под крышей — он держится ниже потолка, у стены
// останавливается; посмотреть сквозь породу им нельзя. Срез (cutY) прячет только кроны и стволы деревьев.
//
// Два инструмента берутся в руку, как проект со вкладки BUILD (Game.build):
//   'select'    — рамка выделения. Тянут её по земле: главная кнопка добавляет машины, ленты и сундуки под
//                 рамкой к выделению, вторая — убирает из него. Выделение сохраняют макетом.
//                 Первое нажатие задаёт уровень выделения (base): рамки берут то, что стоит на этом уровне и на
//                 LAYOUT.tall слоёв выше, — сверху луч упирается в крышу верхнего этажа, и без уровня рамка
//                 не знала бы, где у завода низ. Уровень держится, пока выделение не снимут целиком.
//                 В макет идут и блоки-опоры: блок под выделенной машиной, если он не ниже уровня, — пол
//                 верхних этажей. Земля под первым этажом лежит ниже уровня и в макет не попадает.
//   'layout:N'  — макет N: голограмма всего макета там, куда показывают; кнопка строит его целиком из деталей
//                 в сумке, кнопка поворота поворачивает.
// Оба работают и в обычном виде — на длину луча прокладки.

export const TOP = {
  reach: 96,              // как далеко достаёт луч в виде сверху, м
  far: 20,                // луч рамки и макета в обычном виде, м (как у прокладки ленты)
  h: 12, vrH: 8,          // с чего вид начинается: на экране — расстояние до камеры, в шлеме — высота площадки над землёй
  hMin: 5, hMax: 42,
  pitch: -1.02,           // наклон камеры на экране, рад (−π/2 — отвесно вниз)
  pitchMin: -1.55, pitchMax: -0.55,
  pan: 1.05,              // скорость облёта: столько высот в секунду
  zoom: 1.12,             // шаг колеса мыши
  zoomVr: 6,              // м/с стиком
  fly: 0.7,               // с — за столько дрон взлетает от игрока (и возвращается на экране)
  body: 0.28,             // полуразмер дрона: ближе этого к породе он не подлетает, м
  under: 0.45,            // настолько ниже потолка он держится, м
  low: 1.5,               // ниже этого над полом в шлеме высота не опускается, м
  boomMin: 0.9,           // ближе этого к точке, на которую смотрит, дрон на экране не подходит, м
  boomWant: 4,            // если отойти дальше этого мешает стена позади, дрон поднимается круче, м
  follow: 3,              // как быстро вид на экране идёт за рельефом, 1/с
  cutMin: 2, cutMax: 48, cutFrom: 10,
  models: 36,             // макет не крупнее этого рисуется моделями машин, крупнее — коробками
  boxes: 3200,
};

const REPLACE = (id) => id === B.AIR || id === B.WATER || BLOCKS[id]?.shape === 'cross';
const NO_OUT = new Set(['boiler', 'generator', 'turret']);
// Что за деталь завода этот блок: вид машины, предмет сундука или null.
const pieceOf = (id) => { const q = BLOCKS[id]; return q ? (q.machine || (q.chest ? q.drop?.[0] : null) || null) : null; };
const PIECE = new Uint8Array(256);
BLOCKS.forEach((q, id) => { if (q && (q.machine || q.chest)) PIECE[id] = 1; });
const key = (x, y, z) => `${x},${y},${z}`;
// Предмет, которым ставится блок-опора id (трава — землёй), или null: не куб, руда, машина.
function supportItem(id) {
  const q = BLOCKS[id];
  if (!q || !SOLID[id] || PIECE[id] || (q.shape !== 'cube' && q.shape !== 'glass')) return null;
  const it = q.drop?.[0];
  return isBlock(it) ? it : null;
}
const colorOf = (id) => { const c = BLOCKS[id].color; return Array.isArray(c) ? c[1] : c; };

const _e = new Float64Array(16);
function pose(x, y, z) {
  _e.fill(0);
  _e[0] = _e[5] = _e[10] = _e[15] = 1;
  _e[12] = x; _e[13] = y; _e[14] = z;
  return _e;
}
const _cell = { x: 0, y: 0, z: 0 }, _keep = { x: 0, z: 0 };
const _ray = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };
// цвет голограммы детали: 0 — место занято, 1 — встанет, 2 — такая уже стоит
const TINT = [[1, 0.15, 0.1], [0.25, 0.85, 1], [0.55, 0.6, 0.66]];

export class TopView {
  constructor(game, scene) {
    this.game = game;
    // рамка, выделение и голограмма макета — своя пачка коробок: их бывает сотни
    this.b = new BoxBatch(scene, TOP.boxes, { glow: true });
    Object.assign(this.b.mesh.material, { transparent: true, opacity: 0.5 });
    this.b.mesh.renderOrder = 6;
    this.marks = new IconBatch(scene, MARK_MAX, 1.1);      // метки входа макета в руке: крупные значки предметов
    this.marks.mesh.renderOrder = 7;
    this.sel = new Map();         // выделение: «x,y,z» → [x, y, z]
    this.eye = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };      // где дрон сейчас (на экране — камера)
    this.reset();
  }

  reset() {
    const was = this.on;
    this.on = false;              // вид сверху включён
    this.k = 0;                   // 0 — камера у глаз, 1 — наверху (на экране она летит туда плавно)
    this.x = 0; this.y = 0; this.z = 0;      // точка на земле, над которой вид
    this.h = TOP.h;
    this.yaw = 0; this.pitch = TOP.pitch;
    this.cx = 0; this.cy = 0;     // курсор на экране, −1..1
    this.cutRel = null;           // срез крон: на сколько блоков выше ног (null — среза нет)
    this.cutY = Infinity;
    this.he = TOP.h;              // на экране: расстояние от точки вида до дрона сейчас (не дальше h — ближе, если мешает порода)
    this.ep = TOP.pitch;          // на экране: наклон, с которым дрон смотрит сейчас (круче pitch, если позади стена)
    this.dy = 0;                  // на экране: на сколько дрон ещё ниже своего места (догоняет точку вида, взлетевшую на уступ)
    this.lift = 0;                // в шлеме: 0 — голова у тела, 1 — на высоте h (взлёт)
    this.rayLen = TOP.reach;      // длина луча главной руки: до того, на что он показывает (для указки в шлеме)
    this.sel.clear();
    this.base = null;             // уровень выделения: высота клетки, с которой начали первую рамку (null — не задан)
    this.drag = null;             // рамка, которую сейчас тянут: { x0, z0, x1, z1, sub, key, found, top, first }
    this.rot = 0;                 // на сколько четвертей повёрнут макет в руке
    this.shown = null;            // как макет в руке ложится туда, куда показывают (см. fit)
    this._turn = null;
    if (was) this.game.hooks.top?.(false);
  }

  // Камера не у глаз: вид включён или она ещё летит обратно.
  get away() { return this.on || this.k > 0; }

  clear() { this.b.begin(); this.b.end(); this.marks.begin(); this.marks.end(); }

  // ------------------------------------------------------------------ вход и выход

  toggle(ctl) { return this.on ? (this.leave(), false) : this.enter(ctl); }

  enter(ctl) {
    const g = this.game, b = g.body;
    if (this.on || g.state !== 'play') return false;
    // тело остаётся на земле без присмотра: в бою наверх не уходят
    if (g.mobs.list.some((m) => m.aggro)) { g.hud.msg('No top view while machines are after you', '#ff9a7a', 3); g.sfx.deny(); return false; }
    this.on = true;
    this.x = b.x; this.y = b.y; this.z = b.z;
    // над игроком потолок: дрон поднимется только до него
    const cap = this.headroom(), low = cap < (ctl.vr ? TOP.vrH : TOP.hMin);
    this.h = ctl.vr ? clamp(Math.min(TOP.vrH, cap), TOP.low, TOP.hMax) : TOP.h;
    this.yaw = ctl.yaw || 0; this.pitch = TOP.pitch;
    this.cx = this.cy = 0;
    this.drag = null; this.shown = null;
    this.cutRel = null;
    this.he = TOP.boomMin; this.dy = 0; this.lift = 0;
    this.place(0);
    g.lay = null;
    g.guns.hold(null);
    g.hooks.top?.(true);
    g.sfx.drone();
    g.sayHold = performance.now() + 6000;
    const how = ctl.vr ? 'the left stick flies it, the right stick up and down sets the height. Point and build anywhere; the other trigger opens a machine. Press the right stick to call it back'
      : 'W A S D fly it, the wheel sets the height, the arrows turn the view. Build anywhere you point; F opens a machine. V calls it back';
    g.hud.msg(low ? `Drone up, but the ceiling keeps it low: it flies through air only. Otherwise as usual — ${how}` : `Drone up: ${how}`, '#8fe8ff', 8);
    return true;
  }

  leave(why = '') {
    const g = this.game;
    if (!this.on) return;
    this.on = false;
    this.drag = null; this.shown = null;
    g.lay = null;
    g.world?.setCut(Infinity);
    g.hooks.top?.(false);
    if (why) g.hud.msg(why, '#ff9a7a', 4);
  }

  // ------------------------------------------------------------------ дрон: где ему можно быть

  // Может ли дрон быть в точке: воздух, вода, трава, листва и стволы — да; порода, постройки и то, что ещё не
  // прогружено, — нет.
  free(x, y, z) {
    const id = this.game.world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z));
    return id !== UNLOADED && (!SOLID[id] || !!CROWN[id]);
  }

  // То же с запасом на размер дрона: камера не должна заглядывать в породу краем кадра.
  room(x, y, z) {
    const r = TOP.body;
    return this.free(x, y, z) && this.free(x - r, y, z) && this.free(x + r, y, z) && this.free(x, y, z - r) && this.free(x, y, z + r) && this.free(x, y + r, z) && this.free(x, y - r, z);
  }

  // Сколько над ногами игрока свободного места по высоте: до потолка (минус запас) или бесконечность.
  headroom() {
    const b = this.game.body;
    for (let y = Math.floor(b.y + 1); y < H; y++) if (!this.free(b.x, y, b.z)) return Math.max(TOP.low, y - TOP.under - b.y);
    return Infinity;
  }

  // Пол под точкой вида (x, z), если искать от высоты y: куда встанет точка, на которую смотрит дрон на экране.
  // Вниз — до первой опоры. Вверх, на уступ, — только если его верх не выше самого дрона (eyeY) и над прежним
  // местом до этой высоты свободно: через стену до потолка и сквозь породу точка не переходит. null — некуда.
  // Точка держится от стен на размер дрона (spot): иначе вплотную к стене ему негде висеть.
  floorAt(x, z, y, eyeY) {
    let yi = Math.floor(y + 0.01);
    if (this.spot(x, yi, z)) {
      for (let n = 0; n < 96 && yi > 1 && this.spot(x, yi - 1, z); n++) yi--;
      return yi;
    }
    for (; yi < H; yi++) {
      if (yi > eyeY || !this.free(this.x, yi, this.z)) return null;
      if (this.spot(x, yi, z)) return yi;
    }
    return null;
  }

  // Свободна ли клетка для точки вида: сама и на размер дрона в стороны.
  spot(x, y, z) {
    const r = TOP.body;
    return this.free(x, y, z) && this.free(x - r, y, z) && this.free(x + r, y, z) && this.free(x, y, z - r) && this.free(x, y, z + r);
  }

  // Как далеко от точки вида дрон может отойти назад и вверх при наклоне pitch: до h или до первой преграды;
  // 0 — преграда вплотную.
  reach(pitch) {
    const cp = Math.cos(pitch), ux = Math.sin(this.yaw) * cp, uy = -Math.sin(pitch), uz = Math.cos(this.yaw) * cp;
    for (let t = TOP.boomMin; t <= this.h; t += 0.25) {
      if (this.room(this.x + ux * t, this.y + uy * t, this.z + uz * t)) continue;
      return t === TOP.boomMin ? 0 : Math.max(TOP.boomMin, t - 0.4);
    }
    return this.h;
  }

  // Поставить дрон на экране: от точки вида назад и вверх по лучу взгляда, не дальше h и не дальше первой
  // преграды. Если позади стена и отойти некуда, он поднимается круче — вплоть до отвесного взгляда (ep — наклон,
  // с которым он смотрит сейчас). Ближе он подлетает сразу, дальше отходит плавно. Его место — this.eye.
  place(dt) {
    const want = Math.min(this.h, TOP.boomWant);
    let bp = this.pitch, best = this.reach(bp);
    for (let n = 1; n <= 5 && best < want; n++) {
      const p = lerp(this.pitch, TOP.pitchMin, n / 5), r = this.reach(p);
      if (r > best) { best = r; bp = p; }
    }
    // наклон меняется плавно, пока и на промежуточном есть место
    let ep = dt ? this.ep + (bp - this.ep) * Math.min(1, dt * 8) : bp, far = this.reach(ep);
    if (!far) { ep = bp; far = best; }
    this.ep = ep;
    if (!far) {
      // зажат со всех сторон (ниша в один блок): дрон висит прямо над точкой вида, в её же клетке, подальше от стенок
      const r = TOP.body, fx = Math.floor(this.x), fz = Math.floor(this.z);
      let ey = this.y + TOP.boomMin;
      if (!this.free(this.x, ey, this.z)) ey = Math.floor(ey) - 0.08;
      this.he = TOP.boomMin; this.dy = 0;
      this.eye.set(clamp(this.x, fx + r, fx + 1 - r), ey, clamp(this.z, fz + r, fz + 1 - r));
      return;
    }
    this.he = far < this.he || !dt ? far : Math.min(far, this.he + Math.max(10, this.h * 3) * dt);
    const cp = Math.cos(ep), ux = Math.sin(this.yaw) * cp, uy = -Math.sin(ep), uz = Math.cos(this.yaw) * cp;
    // точка вида взлетела на уступ — дрон догоняет её плавно, если по дороге не порода
    this.dy *= Math.exp(-dt * 6);
    if (this.dy > -0.02 || !this.room(this.x + ux * this.he, this.y + uy * this.he + this.dy, this.z + uz * this.he)) this.dy = 0;
    this.eye.set(this.x + ux * this.he, this.y + uy * this.he + this.dy, this.z + uz * this.he);
  }

  // Дрон в шлеме — голова игрока: куда ему разрешено перелететь из (x, z) на высоте h. Ставит this.x, this.z и
  // this.h ближайшими к желаемым, где он не в породе; вдоль стены скользит.
  fly(x, z, h) {
    // дрон уже вплотную к стене (взлетел у неё): тогда запас на его размер не требуется, но в породу — всё равно нельзя
    const y = this.y, ok = this.room(this.x, y + this.h, this.z) ? (a, b, c) => this.room(a, b, c) : (a, b, c) => this.free(a, b, c);
    let hit = false;
    if (h !== this.h) { if (ok(this.x, y + h, this.z)) this.h = h; else hit = true; }
    const Y = y + this.h;
    if (ok(x, Y, z)) { this.x = x; this.z = z; }
    else if (ok(x, Y, this.z)) { this.x = x; hit = true; }
    else if (ok(this.x, Y, z)) { this.z = z; hit = true; }
    else hit = true;
    if (hit) this.bump();
    return this;
  }

  // Дрон упёрся: один раз за игру — почему.
  bump() { this.game.tell('dronewall', 'The drone flies through air only: rock and walls stop it. Raise it over them or go around', 5); }

  // Срез крон ниже (−1), выше (1) или убрать (0). Без среза «ниже» начинает с TOP.cutFrom над ногами.
  cutStep(dir) {
    const g = this.game;
    if (!this.on) return false;
    if (!dir) this.cutRel = null;
    else if (this.cutRel === null) { if (dir < 0) this.cutRel = TOP.cutFrom; else return false; }
    else { const n = this.cutRel + dir; this.cutRel = n > TOP.cutMax ? null : Math.max(TOP.cutMin, n); }
    g.sayHold = 0;
    g.hud.msg(this.cutRel === null ? 'Crown cut is off: the trees are shown whole' : `Crown cut: leaves and trunks higher than ${this.cutRel} m above your feet are hidden`, '#8fe8ff', 3);
    return true;
  }

  // ------------------------------------------------------------------ каждый кадр

  // Как далеко от тела можно увести вид: мир построен только вокруг него.
  range() { return Math.max(24, (this.game.radius - 1) * 16 - 12); }

  // Точка (x, z), притянутая к телу не дальше range.
  keep(x, z) {
    const b = this.game.body, dx = x - b.x, dz = z - b.z, d = Math.hypot(dx, dz), R = this.range();
    if (d > R) { x = b.x + (dx / d) * R; z = b.z + (dz / d) * R; }
    _keep.x = x; _keep.z = z;
    return _keep;
  }

  // Облёт на экране: f — вперёд, r — вправо (−1..1), относительно того, куда повёрнут вид. Точка вида идёт по
  // полу и уступам; в стену выше дрона не входит — тогда пробует скользить вдоль неё.
  pan(dt, f, r, mul = 1) {
    const v = TOP.pan * Math.max(this.he, TOP.hMin * 0.5) * mul * dt, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const p = this.keep(this.x + (-sin * f + cos * r) * v, this.z + (-cos * f - sin * r) * v), nx = p.x, nz = p.z;
    if (this.step(nx, nz) || this.step(nx, this.z) || this.step(this.x, nz)) return;
    this.bump();
  }

  // Перевести точку вида в (x, z), если там есть пол, до которого дрону не через породу. На уступ она встаёт
  // сразу (дрон догоняет плавно — dy), вниз опускается плавно (frame).
  step(x, z) {
    if (x === this.x && z === this.z) return false;
    const f = this.floorAt(x, z, this.y, this.eye.y);
    if (f === null) return false;
    if (f > this.y) { this.dy -= f - this.y; this.y = f; }
    this.x = x; this.z = z;
    return true;
  }

  zoom(k) { this.h = clamp(this.h * k, TOP.hMin, TOP.hMax); }

  frame(dt, ctl) {
    const g = this.game;
    if (this.on && g.state !== 'play') this.leave();
    // враг заметил тело — вниз сразу, а не после первого удара
    if (this.on && g.mobs.list.some((m) => m.aggro)) this.leave('Machines are after you — back on the ground');
    this.k = ctl.vr ? (this.on ? 1 : 0) : clamp(this.k + (this.on ? dt : -dt) / TOP.fly, 0, 1);
    // в шлеме дрон взлетает от головы игрока за то же время
    this.lift = this.on ? Math.min(1, this.lift + dt / TOP.fly) : 0;
    if (!this.on) return;
    const cut = this.cutRel !== null;
    this.cutY = cut ? Math.floor(g.body.y) + this.cutRel : Infinity;
    g.world.setCut(this.cutY, 1);
    if (ctl.vr) return;      // в шлеме дрон — голова: его ведёт main.js через fly()
    // на экране точка вида идёт по полу: с уступа опускается плавно (на уступ встаёт сразу — step)
    const f = this.floorAt(this.x, this.z, this.y, this.eye.y);
    if (f !== null && f < this.y) this.y = Math.max(f, this.y + (f - this.y) * Math.min(1, dt * TOP.follow) - dt);
    this.place(dt);
  }

  // Высота головы над землёй в шлеме сейчас: взлёт от роста игрока (eye) до h.
  alt(eye) { const k = this.lift * this.lift * (3 - 2 * this.lift); return eye + (this.h - eye) * k; }

  // Туман после неба: с высоты завод не должен тонуть в дымке (особенно под землёй, где туман близкий).
  fog(fog) {
    if (!this.away) return;
    fog.near = Math.max(fog.near, lerp(fog.near, this.h * 1.3 + 12, this.k));
    fog.far = Math.max(fog.far, lerp(fog.far, this.h * 2.6 + 60, this.k));
  }

  // ------------------------------------------------------------------ луч

  // Луч руки hand длиной max: что под ним, пишется в out (как World.raycast). Кроны и стволы, спрятанные
  // срезом, луч не останавливают: он идёт сквозь них дальше. out.t — расстояние от руки.
  cast(hand, max, out) {
    const w = this.game.world, p = hand.pos, d = hand.dir;
    let skip = 0;
    for (let n = 0; n < 48; n++) {
      w.raycast(p.x + d.x * skip, p.y + d.y * skip, p.z + d.z * skip, d.x, d.y, d.z, max - skip, 'target', out);
      if (!out.hit || !this.on || !CROWN[out.id] || out.y < this.cutY) break;
      // дальше — от того места, где луч выходит из спрятанного блока
      let exit = Infinity;
      if (d.x) exit = Math.min(exit, (out.x + (d.x > 0 ? 1 : 0) - p.x) / d.x);
      if (d.y) exit = Math.min(exit, (out.y + (d.y > 0 ? 1 : 0) - p.y) / d.y);
      if (d.z) exit = Math.min(exit, (out.z + (d.z > 0 ? 1 : 0) - p.z) / d.z);
      skip = Math.max(skip + 0.02, exit + 1e-3);
      if (!(skip < max)) { out.hit = false; out.t = 0; break; }
    }
    // луч начался внутри блока (сразу за спрятанной кроной): вошёл он в него сверху
    if (out.hit && skip && !out.nx && !out.ny && !out.nz) out.ny = 1;
    out.t += skip;
    return out;
  }

  // Клетка, на которую показывает луч t: сама деталь завода, если луч попал в неё; иначе — клетка у грани.
  cellOf(t) {
    const own = REPLACE(t.id) || PIECE[t.id];
    _cell.x = t.x + (own ? 0 : t.nx); _cell.y = t.y + (own ? 0 : t.ny); _cell.z = t.z + (own ? 0 : t.nz);
    return _cell;
  }

  // Вид сверху с пустыми руками: кнопка открывает машину или сундук, на которые показывают.
  idleHands(ctl) {
    const g = this.game, m = ctl.main, t = g.target;
    const down = ctl.vr ? m.useDown : m.useDown || m.altDown;
    if ((down || ctl.interact) && t.hit) g.openAt(t);
    if (ctl.vr && ctl.off.useDown && this.cast(ctl.off, TOP.reach, _ray).hit) g.openAt(_ray);
  }

  // Рамка выделения или макет в руке (Game.buildHands). t — на что показывает главная рука.
  toolHands(ctl, t) {
    if (this.game.build === 'select') this.selectHands(ctl, t); else this.layoutHands(ctl, t);
  }

  // ------------------------------------------------------------------ выделение

  // Детали завода в рамке d — от уровня выделения и на LAYOUT.tall слоёв вверх: [[x, y, z]…]. d.top — верх найденного.
  scan(d) {
    const w = this.game.world, out = [];
    const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), z0 = Math.min(d.z0, d.z1), z1 = Math.max(d.z0, d.z1);
    const y0 = Math.max(1, this.base), y1 = Math.min(H - 2, this.base + LAYOUT.tall - 1);
    d.top = this.base;
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (PIECE[w.getBlock(x, y, z)]) { out.push([x, y, z]); d.top = y; }
    return out;
  }

  selectHands(ctl, t) {
    const g = this.game, m = ctl.main, S = LAYOUT.side - 1;
    // рамка начинается с самого нажатия: нажатие, которым инструмент выбрали в меню, сюда не доходит
    if (!this.drag && (m.useDown || m.altDown) && t.hit) {
      // первое нажатие задаёт уровень: всё, что выделят дальше, берётся от него вверх
      const c = this.cellOf(t), first = this.base === null;
      if (first) this.base = c.y;
      this.drag = { x0: c.x, z0: c.z, x1: c.x, z1: c.z, sub: !m.useDown, key: '', found: [], top: this.base, first };
    }
    const d = this.drag;
    if (d) {
      if (t.hit) {
        const c = this.cellOf(t);
        d.x1 = clamp(c.x, d.x0 - S, d.x0 + S); d.z1 = clamp(c.z, d.z0 - S, d.z0 + S);
      }
      const k = `${d.x1},${d.z1}`;
      if (k !== d.key) { d.key = k; d.found = this.scan(d); }
      if (d.sub ? m.alt : m.use) {
        g.hud.msg(`${d.found.length} in the frame — release to ${d.sub ? 'take them out of' : 'add them to'} the selection`, d.sub ? '#ff9a7a' : '#7dffb0', 0.4);
      } else {
        this.drag = null;
        let full = false;
        for (const c of d.found) {
          const q = key(c[0], c[1], c[2]);
          if (d.sub) this.sel.delete(q); else if (this.sel.size < LAYOUT.max) this.sel.set(q, c); else full = true;
        }
        g.sfx.click();
        g.hooks.pulse('main', 0.3, 25);
        g.sayHold = 0;
        if (full) g.hud.msg(`A layout holds ${LAYOUT.max} pieces at most: the rest is left out`, '#ffd24a', 4);
        else if (this.sel.size) {
          const nb = layoutCount(this.selCells())[1];
          g.hud.msg(`Selected: ${this.sel.size}${nb ? ` + ${nb} block${nb === 1 ? '' : 's'} under them` : ''} — ${ctl.vr ? 'A' : 'R'} saves them as a layout, ${ctl.vr ? 'Y' : 'Q'} clears`, '#7dffb0', 5);
        }
        else if (d.first) g.hud.msg(`Level set here: frames now take what stands from this level up to ${LAYOUT.tall} m above it. ${ctl.vr ? 'Y' : 'Q'} clears it to set another`, '#7dffb0', 6);
        else g.hud.msg(d.sub ? 'Nothing is selected now' : `No machines, conveyors or chests under the frame at the selection level. ${ctl.vr ? 'Y' : 'Q'} clears the level`, '#ffd24a', 4);
        if (g.ui.visible) g.ui.draw();
      }
    }
    if (ctl.rotate && !this.drag) this.saveSel();
  }

  // Блок-опора под деталью в клетке (x, y, z): предмет, которым он ставится, или null. Опора — не ниже уровня.
  supportOf(x, y, z) { return this.base !== null && y - 1 >= this.base ? supportItem(this.game.world.getBlock(x, y - 1, z)) : null; }

  // Выделенное, что ещё стоит на месте: [[x, y, z, вид, направление, настройки]…] — детали завода, а за ними их
  // блоки-опоры. Чего уже нет — уходит из выделения.
  selCells() {
    const g = this.game, w = g.world, f = g.factory, out = [], blocks = new Map();
    for (const [k, c] of this.sel) {
      const id = w.getBlock(c[0], c[1], c[2]), kind = pieceOf(id);
      if (!kind) { this.sel.delete(k); continue; }
      const info = BLOCKS[id];
      if (info.machine) {
        const e = f.get(c[0], c[1], c[2]);
        out.push([c[0], c[1], c[2], kind, e ? e.d : info.mdir || 0, e ? f.cfgOf(e) : null]);
      } else {
        // сундук: переносится только предел ячеек для автоматики
        const s = g.stations.map.get(k);
        const cfg = s?.kind !== 'chest' ? null : s.sec ? (s.pins?.some(Boolean) ? { pins: [...s.pins] } : null) : s.lim > 0 ? { lim: s.lim } : null;
        out.push([c[0], c[1], c[2], kind, 0, cfg]);
      }
      const sup = this.supportOf(c[0], c[1], c[2]);
      if (sup) blocks.set(key(c[0], c[1] - 1, c[2]), [c[0], c[1] - 1, c[2], sup, 0, null]);
    }
    for (const b of blocks.values()) out.push(b);
    return out;
  }

  // Снять выделение целиком — вместе с уровнем: следующее нажатие задаст его заново.
  // sayIt — сказать об этом (кнопка), а не молча (после сохранения).
  clearSel(sayIt = false) {
    const had = this.sel.size > 0 || this.base !== null;
    this.sel.clear();
    this.base = null;
    this.drag = null;
    if (sayIt) { this.game.sayHold = 0; this.game.hud.msg(had ? 'Selection cleared: the next press sets its level' : 'Nothing is selected', '#cfe2ff', 3); this.game.sfx.click(); }
  }

  // Сохранить выделение макетом: он попадает в список (вкладка LAYOUTS) и сразу в руку — ставить копию.
  saveSel() {
    const g = this.game, p = g.player, cells = this.selCells();
    g.sayHold = 0;
    if (!cells.length) { g.hud.msg('Nothing is selected: drag a frame over machines, conveyors or chests first', '#ffd24a', 4); g.sfx.deny(); return null; }
    if (p.layouts.length >= LAYOUT.slots) { g.hud.msg(`All ${LAYOUT.slots} layouts are taken: delete one on the LAYOUTS tab of the menu`, '#ff9a7a', 5); g.sfx.deny(); return null; }
    const lay = p.addLayout(makeLayout(cells)), [n, nb] = layoutCount(cells);
    this.clearSel();
    g.setBuild(layoutKey(lay.id));
    g.sayHold = performance.now() + 5000;
    g.hud.msg(`Layout ${lay.id} saved: ${n} piece${n === 1 ? '' : 's'}${nb ? ` and ${nb} block${nb === 1 ? '' : 's'} under them` : ''}. It is in your hand — point and press to build a copy`, '#9ff0c0', 6);
    g.sfx.craft();
    g.hooks.pulse('main', 0.5, 40);
    g.save();
    return lay;
  }

  // Разобрать всё выделенное: детали и содержимое возвращаются в сумку, как у разборщика.
  dismantleSel() {
    const g = this.game, w = g.world;
    let n = 0;
    for (const c of [...this.sel.values()]) {
      const id = w.getBlock(c[0], c[1], c[2]);
      if (!PIECE[id]) continue;
      g.breakBlock(c[0], c[1], c[2], id, BLOCKS[id]);
      n++;
    }
    this.clearSel();
    if (n) { g.sfx.broke('stone'); g.save(); }
    return n;
  }

  // ------------------------------------------------------------------ макет в руке

  // Как макет lay ляжет, если показать на клетку под лучом t: середина макета — над этой клеткой, нижний слой —
  // на её высоте. Возвращает { cells: [[x, y, z, вид, направление, настройки, 0 занято | 1 встанет | 2 уже стоит]],
  // todo — сколько встанет, same, bad, need — { предмет: сколько }, lack — [предмет, есть, нужно] или null,
  // lock — чертёж, которого не хватает, или null }.
  fit(lay, t) {
    const g = this.game, w = g.world, p = g.player, c = this.cellOf(t), now = performance.now();
    const k = `${lay.id}|${this.rot}|${c.x},${c.y},${c.z}`;
    if (this._fit && this._fit.key === k && now - this._fit.at < 250) return this._fit;
    if (!this._turn || this._turn.lay !== lay || this._turn.rot !== this.rot) this._turn = { lay, rot: this.rot, ...turnCells(lay, this.rot) };
    const T = this._turn, ox = c.x - ((T.w - 1) >> 1), oy = c.y, oz = c.z - ((T.d - 1) >> 1);
    const cells = [], todo = [];
    let bad = 0, same = 0, lock = null;
    for (const q of T.cells) {
      const x = ox + q[0], y = oy + q[1], z = oz + q[2], kind = q[3], id = w.getBlock(x, y, z);
      // метка входа: её не строят и она ничему не мешает (состояние 3) — на её месте покажут значок и стрелку
      if (isMark(kind)) { cells.push([x, y, z, kind, q[4], q[5], 3]); continue; }
      let st = 0;
      // блок-опора: любая порода на его месте уже держит — ставить нечего
      if (isBlock(kind) ? id !== UNLOADED && SOLID[id] && !PIECE[id] : pieceOf(id) === kind && (!hasDir(kind) || BLOCKS[id].mdir === q[4])) { st = 2; same++; }
      else if (id !== UNLOADED && y >= 1 && y <= H - 2 && REPLACE(id) && !g.occupied(x, y, z, 1)) st = 1; else bad++;
      const cell = [x, y, z, kind, q[4], q[5], st];
      cells.push(cell);
      if (st === 1) { todo.push(cell); if (!lock && MACHINES[kind]) lock = g.planLock(kind); }
    }
    const need = layoutNeed(todo), id = Object.keys(need).find((i) => p.count(i) < need[i]);
    return (this._fit = { key: k, at: now, cells, todo: todo.length, same, bad, need, lack: id ? [id, p.count(id), need[id]] : null, lock });
  }

  // Строка о том, что мешает построить макет (или '' — ничего).
  blocker(f) {
    if (f.bad) return `${f.bad} place${f.bad === 1 ? ' is' : 's are'} taken — move the layout or turn it`;
    if (!f.todo) return 'This layout already stands here';
    if (f.lock) return f.lock.research ? `Needs the research "${f.lock.name}"` : `Needs the blueprint "${f.lock.name}"`;
    if (f.lack) return `Not enough ${ITEMS[f.lack[0]].name.toLowerCase()}: ${f.lack[1]} of ${f.lack[2]}`;
    return '';
  }

  layoutHands(ctl, t) {
    const g = this.game, m = ctl.main, id = layoutId(g.build), lay = g.player.layoutOf(id);
    if (!lay) { g.setBuild(null); return; }
    if (ctl.rotate) { this.rot = (this.rot + 1) & 3; g.sfx.click(); }
    const f = this.shown = t.hit ? this.fit(lay, t) : null;
    if (!f) return;
    const no = this.blocker(f);
    if ((ctl.vr ? m.useDown : m.useDown || m.altDown) && g.useCd <= 0) {
      g.useCd = 0.3;
      g.sayHold = performance.now() + 2500;
      if (no) { g.hud.msg(no, '#ff9a7a', 3); g.sfx.deny(); return; }
      this.build(lay, f);
      return;
    }
    if (performance.now() < (g.sayHold || 0)) return;
    if (no) g.hud.msg(no, '#ff9a7a', 0.4);
    else g.hud.msg(`Layout ${lay.id}: ${f.todo} to build${f.same ? `, ${f.same} already here` : ''} — press`, '#8fe8ff', 0.4);
  }

  // Построить макет по раскладке f: детали тратятся, машины встают настроенными, как в макете.
  build(lay, f) {
    const g = this.game, p = g.player, fac = g.factory, list = [];
    let best = 0;
    let pins = 0;
    for (const [x, y, z, kind, d, cfg, st] of f.cells) {
      // метка входа остаётся в мире значком: какое сырьё сюда подвести (pins.js)
      if (st === 3) { if (g.pins.add(x, y, z, cfg?.item, d)) pins++; continue; }
      if (st !== 1) continue;
      for (const [id, n] of partsOf(kind)) p.remove(id, n);
      if (MACHINES[kind]) {
        // грейд — как у машины, поставленной по одной: из запаса разобранных, иначе новый бросок
        const it = ITEMS[kind], q = it.inst ? fac.takeSpare(kind) || makeInst(0, it, rollGrade(0)) : null;
        fac.setCfg(fac.add(kind, x, y, z, d, q), cfg);
        list.push(x, y, z, machineBlock(kind, d));
        if (q && q.g > best) best = q.g;
      } else {
        list.push(x, y, z, ITEMS[kind].place);
        const sec = BLOCKS[ITEMS[kind].place].sec;
        if (sec) {
          const c = g.stations.chest(x, y, z, true), pins = Array.isArray(cfg?.pins) ? cfg.pins.slice(0, 4).map((id) => (ITEMS[id] ? id : null)) : null;
          if (pins?.some(Boolean)) c.pins = pins;
        } else if (cfg?.lim > 0) g.stations.chest(x, y, z, false).lim = cfg.lim | 0;
      }
    }
    g.world.setBlocks(list);
    this._fit = null;
    g.sfx.place();
    g.hooks.pulse('main', 0.5, 50);
    g.hud.msg(`Layout ${lay.id} built: ${f.todo} piece${f.todo === 1 ? '' : 's'}${best ? ` — the best machine is ${GRADES[best].name.toLowerCase()}` : ''}`, best ? GRADES[best].color : '#9ff0c0', 3);
    if (pins) g.tell('pins', `The input marks of the layout stay where they are: each shows what to bring there and which way it moves. A mark takes no room — build anything on it. A pickaxe or the dismantler removes one, after the piece that stands on it`, 9, '#7dffb0');
    g.save();
    return f.todo;
  }

  // ------------------------------------------------------------------ рисование

  // Коробка вокруг детали завода в клетке (x, y, z).
  mark(x, y, z, r, gr, bl, k) {
    const hy = BOXES[this.game.world.getBlock(x, y, z)]?.[4] || 1;
    this.b.put(pose(x, y, z), 0.5, hy / 2, 0.5, 1.07, hy + 0.07, 1.07, r, gr, bl, k);
  }

  draw(now, ctl) {
    const b = this.b, g = this.game;
    b.begin();
    this.marks.begin();
    this.drawInner(b, g, now, ctl);
    b.end();
    this.marks.end();
  }

  drawInner(b, g, now, ctl) {
    if (g.state !== 'play') return;
    if (this.away) {
      // тело осталось на земле: фигурка и столбик света над ней — видно, где ты стоишь
      const q = g.body, e = pose(q.x, q.y, q.z);
      g.lit.box(e, 0, 0.42, 0, 0.36, 0.84, 0.22, 0x2a4a6a, 1); g.lit.box(e, 0, 1.14, 0, 0.5, 0.6, 0.26, 0x35a0d8, 1); g.lit.box(e, 0, 1.62, 0, 0.28, 0.3, 0.28, 0xe8c39a, 1);
      g.glow.put(e, 0, 5.4, 0, 0.05, 7, 0.05, 0.25, 0.85, 1, 0.55);
    }
    if (g.ui.visible) return;
    const pulse = 0.85 + Math.sin(now * 6) * 0.15, t = g.target;
    if (g.build === 'select') {
      const d = this.drag, w = g.world, inFrame = d ? new Set(d.found.map((c) => key(c[0], c[1], c[2]))) : null;
      for (const [k, c] of this.sel) {
        if (!PIECE[w.getBlock(c[0], c[1], c[2])]) { this.sel.delete(k); continue; }
        // то, что рамка сейчас уберёт, — красным
        if (d?.sub && inFrame.has(k)) this.mark(c[0], c[1], c[2], 1, 0.2, 0.15, pulse); else this.mark(c[0], c[1], c[2], 0.2, 1, 0.5, 0.8);
        // блок под машиной, который уйдёт в макет вместе с ней
        if (this.supportOf(c[0], c[1], c[2])) b.put(pose(c[0], c[1] - 1, c[2]), 0.5, 0.5, 0.5, 1.05, 1.05, 1.05, 1, 0.75, 0.2, 0.45);
      }
      if (d) {
        if (!d.sub) for (const c of d.found) if (!this.sel.has(key(c[0], c[1], c[2]))) this.mark(c[0], c[1], c[2], 0.55, 1, 0.75, pulse);
        // сама рамка: четыре бруса над землёй
        // сама рамка: брусья на уровне выделения и над верхом того, что в неё попало, и стойки между ними
        const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1) + 1, z0 = Math.min(d.z0, d.z1), z1 = Math.max(d.z0, d.z1) + 1;
        const lo = this.base + 0.08, hi = d.top + 1.2;
        const r = d.sub ? 1 : 0.3, gr = d.sub ? 0.3 : 1, bl = d.sub ? 0.25 : 0.6, T = 0.1, e = pose(0, 0, 0);
        for (const y of [lo, hi]) {
          b.put(e, (x0 + x1) / 2, y, z0, x1 - x0 + T, T, T, r, gr, bl, 1.2); b.put(e, (x0 + x1) / 2, y, z1, x1 - x0 + T, T, T, r, gr, bl, 1.2);
          b.put(e, x0, y, (z0 + z1) / 2, T, T, z1 - z0 + T, r, gr, bl, 1.2); b.put(e, x1, y, (z0 + z1) / 2, T, T, z1 - z0 + T, r, gr, bl, 1.2);
        }
        for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) b.put(e, px, (lo + hi) / 2, pz, T, hi - lo, T, r, gr, bl, 0.9);
      } else if (t.hit) {
        // клетка, с которой рамка начнётся; уровень уже задан — метка лежит на нём, а не там, куда упёрся луч
        const c = this.cellOf(t), y = this.base ?? c.y;
        b.put(pose(c.x, y, c.z), 0.5, 0.06, 0.5, 1, 0.12, 1, 0.3, 1, 0.6, pulse);
        if (y !== c.y) b.put(pose(c.x, 0, c.z), 0.5, (y + c.y + 0.12) / 2, 0.5, 0.06, Math.abs(c.y - y), 0.06, 0.3, 1, 0.6, 0.7);
      }
    } else if (layoutId(g.build) && this.shown) {
      const f = this.shown, simple = f.cells.length > TOP.models;
      for (const [x, y, z, kind, d, cfg, st] of f.cells) {
        if (st === 3) {
          // метка входа: крупный значок предмета над клеткой и стрелка — куда он поедет
          const [dx, dz] = DIRS[d], e = pose(x, y, z), id = ITEMS[cfg?.item] ? cfg.item : null, sw = Math.abs(dz), sl = Math.abs(dx);
          if (id) this.marks.add(id, x + 0.5, y + 1.55 + Math.sin(now * 2.2 + x + z) * 0.06, z + 0.5, 1);
          b.put(e, 0.5, 0.04, 0.5, 0.94, 0.06, 0.94, 0.3, 1, 0.6, 0.5);
          b.put(e, 0.5 + dx * 0.5, 0.95, 0.5 + dz * 0.5, sl * 0.6 + 0.16, 0.08, sw * 0.6 + 0.16, 0.35, 1, 0.6, 1.3);
          for (let i = 0; i < 3; i++) b.put(e, 0.5 + dx * (0.86 + i * 0.12), 0.95, 0.5 + dz * (0.86 + i * 0.12), sl * 0.12 + sw * (0.5 - i * 0.16), 0.08, sw * 0.12 + sl * (0.5 - i * 0.16), 0.35, 1, 0.6, 1.3);
          continue;
        }
        if (st === 2 && isBlock(kind)) continue;      // опора, на месте которой и так порода
        const e = pose(x, y, z), bid = MACHINES[kind] ? machineBlock(kind, d) : ITEMS[kind].place, tint = TINT[st];
        const mix = st === 1 ? 0.65 : 0.82, k = st === 2 ? 0.5 : pulse, model = simple ? null : MODELS[bid];
        let top = BOXES[bid]?.[4] || 1;
        if (model) {
          top = 0;
          for (const q of model) {
            const c = q[6];
            b.put(e, (q[0] + q[3]) / 2, (q[1] + q[4]) / 2, (q[2] + q[5]) / 2, q[3] - q[0], q[4] - q[1], q[5] - q[2],
              lerp(((c >> 16) & 255) / 255, tint[0], mix), lerp(((c >> 8) & 255) / 255, tint[1], mix), lerp((c & 255) / 255, tint[2], mix), k);
            if (q[4] > top) top = q[4];
          }
        } else {
          const c = colorOf(bid);
          b.put(e, 0.5, top / 2, 0.5, 0.92, top, 0.92, lerp(((c >> 16) & 255) / 255, tint[0], mix), lerp(((c >> 8) & 255) / 255, tint[1], mix), lerp((c & 255) / 255, tint[2], mix), k);
        }
        // стрелка: куда деталь выдаёт
        if (st === 1 && hasDir(kind) && !NO_OUT.has(kind)) {
          const [dx, dz] = DIRS[d];
          b.put(e, 0.5 + dx * 0.26, top + 0.07, 0.5 + dz * 0.26, Math.abs(dx) * 0.36 + 0.14, 0.05, Math.abs(dz) * 0.36 + 0.14, 1, 0.85, 0.2, 1.2);
        }
      }
    }
  }
}
