import * as THREE from 'three';
import { Solids } from './phys.js';
import { Town } from './citymesh.js';
import { build } from './worker.js';
import { PLACES, toLocal, toWorldX, toWorldZ, footprint, inDistrict, quarterOf, QUARTER } from './citygen.js';
import { unitAt, furnishUnit } from './bldgen.js';
import { makeFurn } from './furn.js';
import { rng } from './rnd.js';
import { floorY, FLOOR_H, ROOM_H, BASE_Y, BALCONY_D, GRAB, GRAB_GLOW } from './consts.js';
import { compile } from '../../engine/js/batch.js';
import { moverN, moverX } from './special.js';
import { behind } from '../../engine/js/util.js';
import { modelOf, isNote } from './items.js';
import { metroPlan, metroBase, metroLight, nearEntry, UNDER, TW, SL } from './metro.js';

// Магазины и учреждения (у помещения есть назначение или это лавка) пополняются: через столько игровых дней
// после того, как там впервые что-то взяли или убили охрану, вещи и охрана — снова на месте (чертежи, ключи и
// записки — нет: они взяты навсегда). Квартиры не пополняются.
export const RESTOCK_DAYS = 10;         // игровые сутки — час: десять часов игры без сна
import { DOOR, doorHp, doorBreakable, doorFace } from './robots.js';

// Город вокруг игрока: что построено, столкновения, подвижные части (двери, ящики) и лежащие вещи.
//
// Район строится вокруг игрока в четыре слоя. Дальний план (far) — один на весь район и навсегда: асфальт,
// газоны и дома-силуэты. Двор квартала (site) — машины, деревья, кусты, гаражи — пока игрок ближе SITE метров к
// кварталу. Каркас дома (frame) — фасад с проёмами, лестницы, балконы — ближе FRAME метров к дому; силуэт дома
// на это время прячется. Помещения (unit) — по мере подхода: квартира строится, когда игрок ближе LOAD метров
// (по высоте расстояние считается с запасом — соседний этаж «дальше»), и убирается за UNLOAD. С улицы в
// квартиру не заглянуть (стёкла снаружи непрозрачны), поэтому подмены не видно.
//
// Сохраняется только то, что игрок изменил: положение частей, отличное от исходного, взятые вещи, отпертые
// двери, брошенные на пол вещи, разобранная мебель. Остальное каждый раз выводится из зерна.
//
// Время суток — одно число day (1 — день, 0 — ночь): им умножается свет в шейдере города, в отрисовке вещей и в
// том, насколько игрок освещён для машин (lightAt).

const LOAD = 7, UNLOAD = 11, SITE = [56, 72], FRAME = [36, 48];
const rectDist = (x, z, x0, x1, z0, z1) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
const _l = new THREE.Matrix4(), _ax = new THREE.Vector3(), _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _uv = { u: 0, v: 0 };
// Груз на лентах сборочной линии: ящик и корпус будущей машины.
const CARGO = [
  compile([[0, 0.68, 0, 1.5, 1.35, 1.3, 0x4a4d57], [0, 0.68, 0.655, 1.3, 0.12, 0.02, 0xc77dff], [0, 0.68, -0.655, 1.3, 0.12, 0.02, 0xc77dff], [0, 1.36, 0, 1.2, 0.03, 1, 0x2b2d31]]),
  compile([[0, 0.12, 0, 1.4, 0.2, 1.2, 0x2b2d31], [0, 0.7, 0, 1.1, 0.95, 0.9, 0x5a5563], [-0.45, 0.5, 0.52, 0.2, 0.7, 0.2, 0x45434e], [0.45, 0.5, 0.52, 0.2, 0.7, 0.2, 0x45434e], [-0.45, 0.5, -0.52, 0.2, 0.7, 0.2, 0x45434e], [0.45, 0.5, -0.52, 0.2, 0.7, 0.2, 0x45434e], [0, 1.25, 0, 0.5, 0.2, 0.5, 0x3a3842]]),
];
const models = new Map();
// Первые n коробок списка compile() — с формами, текстурами и наклонами (subarray их теряет).
const cut = (C, n) => { const o = C.subarray(0, n * 9); for (const k of ['shape', 'tex', 'rot', 'rax']) o[k] = C[k] ? C[k].subarray(0, n) : null; return o; };
const modelC = (id) => { let m = models.get(id); if (!m) models.set(id, m = compile(modelOf(id))); return m; };

export class City {
  constructor(scene, seed, mat, save) {
    this.scene = scene; this.seed = seed; this.mat = mat;
    this.save = save;
    for (const k of ['parts', 'taken', 'seen', 'gone', 'touched', 'kept']) save[k] = save[k] || {};      // touched — день, когда магазин начали обирать; kept — взятые записки и чертежи
    this.today = () => 1;            // день игры (game ставит свой)
    this.onRestock = null;           // (key) — помещение пополнилось: охране снова жить (game)
    save.unlocked = save.unlocked || []; save.loose = save.loose || []; save.panes = save.panes || {};      // panes — выбитые окна: { кусок: [номера] }
    this.town = new Town(seed);
    this.q = this.town.quarter(0, 0);      // стартовый квартал
    this.plans = new Map();          // имя дома → план: только дома, чей каркас построен
    this.frames = new Map();         // имя дома → { b, st: 'loading' | 'ready' }
    this.sites = new Map();          // 'qx_qz' → { q, st }
    this.shells = new Map();         // имя дома → { v, box — преграда, hidden }
    this.solids = new Solids();
    this.solids.base = metroBase(seed);
    this.metro = new Map(); this.metroOn = []; this.deep = false; this.sunk = 0;      // куски метро; станции с током; улица не видна; насколько глубоко (0…1)
    this.chunks = new Map();
    this.units = new Map();          // ключ помещения → 'loading' | 'ready'
    this.unlocked = new Set(save.unlocked);
    this.dirty = false;
    this.lampOn = false; this.lampPos = new THREE.Vector3(); this.lampDir = new THREE.Vector3(0, 0, -1);
    this.t = 0;
    this.day = 1;                    // 1 — день, 0 — ночь
    this.glowOn = 0; this.glowPos = new THREE.Vector3();      // лампа убежища
    this.shut = new Map();           // ключ помещения → номера окон, закрытых щитами (света от них нет)
    this.furn = new Map();           // ключ помещения → мебель: [{ idx, id, box }]
    this.onUnit = null;              // (ключ) — помещение построено
    this.onAdd = null;               // (кусок) — построен
    this.onRemove = null;            // (ключ, кусок) — убран
    this.onParts = null;             // (кусок) — построен или перестроен: его части можно искать заново
    this.yards = new Set(); this.clock = 0;      // построенные дворы с лестницами, лентами и прочим; часы лент
    this.bushes = [];                // кусты построенных дворов: массивы [x, z, полуширина, высота]
    // вещи, брошенные игроком: отдельный «кусок» без сетки
    this.loose = { key: 'loose', mesh: null, parts: [], spots: [], light: null, glass: new Map(), unit: null };
    this.chunks.set('loose', this.loose);
    save.loose.forEach((d) => this.loose.spots.push(this.makeSpot({ id: d.k, item: d.id, n: d.n, x: d.x, y: d.y, z: d.z, q: d.q || 0, part: -1, need: null, tag: 'loose', crate: !!d.c, gun: d.g || null }, this.loose)));
    this.looseN = save.loose.reduce((a, d) => Math.max(a, d.k + 1), 0);

    this.jobs = new Map(); this.jobId = 0; this.worker = null; this.pending = new Set(); this.far = null;
    try {
      this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => {
        const j = this.jobs.get(e.data.id);
        if (!j) return;
        this.jobs.delete(e.data.id);
        if (e.data.error) j.fail(new Error(e.data.error)); else j.done(e.data.chunk);
      };
      // воркер не поднялся (старый браузер, запрет модулей) — строим на главном потоке
      this.worker.onerror = () => { this.worker = null; for (const j of this.jobs.values()) this.sync(j); this.jobs.clear(); };
    } catch { this.worker = null; }
  }

  sync(j) { try { j.done(build(j.m)); } catch (e) { j.fail(e); } }

  request(m) {
    m.seed = this.seed;
    if (this.placesVer !== PLACES.ver) { this.placesVer = PLACES.ver; m.places = { ver: PLACES.ver, list: PLACES.list, plain: [...PLACES.plain] }; }      // особые кварталы: воркеру — с первым запросом
    return new Promise((done, fail) => {
      const j = { m, done, fail };
      if (!this.worker) { this.sync(j); return; }
      m.id = ++this.jobId;
      this.jobs.set(m.id, j);
      this.worker.postMessage(m);
    });
  }

  // Дальний план и всё, что должно стоять вокруг точки (x, y, z) до первого кадра.
  async init(x, y, z) {
    const far = await this.request({ kind: 'far' });
    const ch = this.add(far);
    for (const sh of far.shells) {
      const b = sh.box;
      this.shells.set(sh.id, { v: sh.v, n: sh.n, hidden: null, box: this.solids.add({ x0: b[0], x1: b[1], y0: b[2], y1: b[3], z0: b[4], z1: b[5], own: 'far' }) });
    }
    this.far = ch;
    await this.settle(x, y, z);
  }

  // Дождаться, пока вокруг точки построится всё, что должно (после переноса игрока).
  async settle(x, y, z) {
    for (let i = 0; i < 6; i++) {
      this.stream(x, y, z);
      if (!this.pending.size) break;
      await Promise.all([...this.pending]);
    }
  }

  // Запрос куска, за которым следит settle.
  load(m, ok, fail) {
    const p = this.request(m).then(ok, (e) => { fail(); console.error(e); }).finally(() => this.pending.delete(p));
    this.pending.add(p);
  }

  // Силуэт дома виден, пока его каркас не построен; он же — преграда.
  shell(id, show) {
    const sh = this.shells.get(id);
    if (!sh || !this.far || !sh.hidden === show) return;
    const attr = this.far.mesh.geometry.attributes.position, a = attr.array, o = sh.v * 3, n = (sh.n || 20) * 3;
    if (!show) { sh.hidden = a.slice(o, o + n); for (let i = 3; i < n; i++) a[o + i] = a[o + (i % 3)]; }
    else { a.set(sh.hidden, o); sh.hidden = null; }
    sh.box.on = show;
    this.solids.ver++;
    attr.addUpdateRange(o, n);
    attr.needsUpdate = true;
  }

  // ------------------------------------------------------------------ куски

  add(c, swap = false) {
    const mesh = this.mat.mesh(c.geo);
    mesh.renderOrder = c.key === 'far' ? 1 : 0;      // дальше очередь ставит order()
    this.scene.add(mesh);
    this.solids.addMany(c.key, c.solids);
    for (const r of c.ramps) this.solids.add({ x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1, z0: r.z0, z1: r.z1, ramp: { ax: r.ax, ya: r.ya, yb: r.yb, th: r.th }, own: c.key });
    this.solids.ver++;
    const ch = { key: c.key, mesh, parts: [], spots: [], light: c.light || null, glass: new Map(), unit: c.unit || null, bushes: c.bushes || null, ladders: c.ladders || null, dark: c.dark || null, clutter: c.clutter || null, movers: c.movers || null, building: c.building || null };
    c.parts.forEach((d, i) => {
      const boxesC = compile(d.boxes);
      // жёлтая ручка ярче своего освещения: её видно и в тёмной комнате
      for (let j = 0; j < d.boxes.length; j++) if (d.boxes[j][6] === GRAB) for (let q = 6; q < 9; q++) boxesC[j * 9 + q] *= GRAB_GLOW;
      ch.parts.push({ ...d, i, ch, t: 0, goal: null, held: false, m: new THREE.Matrix4(), boxesC, hw: new THREE.Vector3(), block: null, hidden: null, vel: 0 });
    });
    for (const bl of c.blocks) { const P = ch.parts[bl.part]; P.block = this.solids.add({ x0: bl.box[0], x1: bl.box[1], y0: bl.box[2], y1: bl.box[3], z0: bl.box[4], z1: bl.box[5], own: c.key, nogrip: true, glass: P.glass >= 0 }); }
    // стёкла окон: тело в них упирается, взгляд и пуля проходят
    ch.panes = (c.panes || []).map((p, i) => ({ i, ch, v: c.paneV ? c.paneV[i] : -1, broken: false, box: this.solids.add({ x0: p[0], x1: p[1], y0: p[2], y1: p[3], z0: p[4], z1: p[5], own: c.key, nogrip: true, glass: true }) }));
    for (const i of this.save.panes[c.key] || []) if (ch.panes[i]) this.breakPane(ch.panes[i], true);
    for (const g of c.glass) ch.glass.set(g.gi, g.v);
    this.chunks.set(c.key, ch);
    const saved = this.save.parts[c.key] || {};
    for (const P of ch.parts) this.setPart(P, saved[P.id] ?? P.init, true);
    const taken = new Set(this.save.taken[c.key] || []);
    for (const d of c.spots) if (!taken.has(d.id)) ch.spots.push(this.makeSpot(d, ch));
    if (ch.unit) {
      this.units.set(c.key, 'ready');
      const s = this.save.seen[c.key] || (this.save.seen[c.key] = { total: c.spots.length });
      s.left = ch.spots.length;
      this.onUnit?.(c.key);
    }
    if (ch.bushes) this.bushes = [...this.bushes, ch.bushes];
    if (ch.ladders) this.special(ch, true);
    if (!swap) this.onAdd?.(ch);
    this.onParts?.(ch);
    return ch;
  }

  remove(key, swap = false) {
    const ch = this.chunks.get(key);
    if (!ch) return;
    for (const P of ch.parts) if (P.hidden) this.setGlass(P, false);
    this.scene.remove(ch.mesh);
    ch.mesh.geometry.dispose();
    this.solids.remove(key);
    this.solids.ver++;
    this.chunks.delete(key);
    this.units.delete(key);
    if (ch.bushes) this.bushes = this.bushes.filter((a) => a !== ch.bushes);
    if (ch.ladders) this.special(ch, false);
    if (!swap) this.onRemove?.(key, ch);
  }

  // Двор особого квартала появился или убран: силуэт издалека, лестницы, полумрак и ленты с грузом.
  special(ch, on) {
    const k = ch.key.slice(5), q = this.sites.get(k);
    for (let i = 0; this.shells.has(`place:${k}:${i}`); i++) this.shell(`place:${k}:${i}`, !on);
    if (on) { this.yards.add(ch); ch.belts = (ch.movers || []).map((m) => ({ m, list: Array.from({ length: moverN(m) }, () => this.solids.add({ x0: m.x0 - 1, x1: m.x1 + 1, y0: m.y + 0.05, y1: m.y + 0.05 + m.h, z0: m.z - m.d / 2, z1: m.z + m.d / 2, own: `belt:${k}` })) })); this.belts(); }
    else { this.yards.delete(ch); for (const B of ch.belts || []) for (const b of B.list) { b.x0 = B.m.x0 - 1; b.x1 = B.m.x1 + 1; } this.solids.remove(`belt:${k}`); }
    return q;
  }
  // Груз на лентах: коробки едут (клетки мира у них — на всю ленту, поэтому переставлять их не нужно). На концах
  // ленты груз уходит в ворота.
  belts() {
    for (const ch of this.yards) for (const { m, list } of ch.belts) list.forEach((b, i) => { const x = moverX(m, i, this.clock); b.x0 = x - m.w / 2; b.x1 = x + m.w / 2; });
  }
  // Лента под ногами: с какой скоростью едет то, что стоит в точке. 0 — не едет.
  beltAt(x, y, z) {
    for (const ch of this.yards) for (const { m, list } of ch.belts) {
      if (Math.abs(z - m.z) > 1 || x < m.x0 || x > m.x1) continue;
      if (Math.abs(y - m.y) < 0.12 || list.some((b) => x > b.x0 && x < b.x1 && Math.abs(y - b.y1) < 0.12)) return m.v;
    }
    return 0;
  }
  // Лестница, у которой стоит или висит тело: не дальше шага от неё; null — нет.
  ladderAt(x, y, z) {
    for (const ch of this.yards) for (const l of ch.ladders) {
      const dx = x - l.x, dz = z - l.z, out = dx * l.nx + dz * l.nz, side = Math.abs(dx * l.nz) + Math.abs(dz * l.nx);
      if (side < 0.42 && out > 0 && out < 0.75 && y > l.y0 - 0.3 && y < l.top + 0.1) return l;
    }
    return null;
  }
  // Хрустит ли под ногами: место хлама ближе полушага.
  clutterAt(x, z) {
    for (const ch of this.yards) { const a = ch.clutter; for (let i = 0; i < a.length; i += 2) if (Math.abs(a[i] - x) < 0.45 && Math.abs(a[i + 1] - z) < 0.45) return a[i] * 131 + a[i + 1]; }
    return 0;
  }

  // Убрать каркас дома со всеми его построенными помещениями.
  dropFrame(id) {
    const plan = this.plans.get(id);
    if (plan) for (const un of plan.units) if (this.units.has(un.key)) { if (this.units.get(un.key) === 'ready') this.remove(un.key); else this.units.delete(un.key); }
    this.remove(`frame:${id}`);
    this.plans.delete(id); this.frames.delete(id);
    this.town.forget(id);
    this.worker?.postMessage({ kind: 'forget', building: id });
    this.shell(id, true);
  }

  // С чем строится помещение: заколоченные окна и разобранная мебель.
  unitOpts(key) { this.restock(key); return { shut: this.shut.get(key) || [], gone: this.save.gone[key] || [] }; }

  // Магазин или учреждение: помещение с назначением (участок, оружейный, банк…) или лавка.
  isStore(key) {
    const plan = this.town.plan(key.split('/')[0]), u = plan && plan.byKey && plan.byKey.get(key);
    return !!(u && (u.use || u.kind === 'shop'));
  }
  // Магазин тронули: с этого дня идёт счёт до пополнения.
  touch(key) { if (!this.save.touched[key] && this.isStore(key)) { this.save.touched[key] = this.today(); this.dirty = true; } }
  // Пора ли пополнить помещение key — и пополнить (до того, как оно строится): взятое возвращается, кроме
  // записок; охрана — через onRestock. true — пополнено.
  restock(key) {
    const t = this.save.touched[key];
    // сохранение до пополнения: магазин обобран, а дня нет — счёт пошёл с сегодняшнего
    if (!t && this.save.taken[key] && this.save.taken[key].length && this.isStore(key)) { this.save.touched[key] = this.today(); return false; }
    if (!t || this.today() - t < RESTOCK_DAYS) return false;
    const keep = this.save.kept[key];
    if (keep && keep.length) this.save.taken[key] = keep.slice(); else delete this.save.taken[key];
    if (this.save.seen[key]) delete this.save.seen[key].left;
    delete this.save.touched[key];
    this.onRestock?.(key);
    this.dirty = true;
    return true;
  }

  // Перестроить помещение на месте (заколотили окно, разобрали шкаф): новый кусок встаёт вместо старого разом.
  rebuild(key) {
    if (this.units.get(key) !== 'ready') return;
    this.furn.delete(key);
    const id = key.split('/')[0];
    this.load({ kind: 'unit', building: id, unit: key, opts: this.unitOpts(key) }, (c) => {
      if (this.units.get(key) !== 'ready') return;
      this.remove(key, true);
      this.add(c, true);
    }, () => {});
  }

  // Мебель помещения в мире: [{ idx — номер в куске (части и места — `idx.n`), id, box: [x0, x1, y0, y1, z0, z1] }].
  furniture(key) {
    let list = this.furn.get(key);
    if (list) return list;
    const plan = this.town.plan(key.split('/')[0]), unit = plan ? plan.byKey.get(key) : null;
    list = [];
    if (unit) {
      const b = plan.b, fy = floorY(unit.f), gone = new Set(this.save.gone[key] || []);
      furnishUnit(plan, unit).forEach((it, idx) => {
        if (gone.has(idx)) return;
        const f = makeFurn(it.id, rng(it.seed), it.o || {}), q = (it.rot + b.r) & 1, hx = (q ? f.d : f.w) / 2, hz = (q ? f.w : f.d) / 2;
        const x = toWorldX(b, it.u, it.v), z = toWorldZ(b, it.u, it.v), y = fy + (it.y || 0);
        list.push({ idx, id: it.id, x, y, z, box: [x - hx, x + hx, y, y + f.h, z - hz, z + hz] });
      });
    }
    this.furn.set(key, list);
    return list;
  }

  makeSpot(d, ch) {
    const S = { ...d, ch, model: modelC(d.item), m: null, k: -1 };
    if (d.part < 0) {
      S.m = new THREE.Matrix4().makeRotationY(-d.q * Math.PI / 2 + ((d.x * 7.3 + d.z * 3.1) % 1) * 0.9 - 0.45);
      S.m.elements[12] = d.x; S.m.elements[13] = d.y; S.m.elements[14] = d.z;
    }
    return S;
  }

  // ------------------------------------------------------------------ подвижные части

  // Поставить часть в положение t (метры хода или угол). quiet — не записывать в сохранение (исходная расстановка).
  // Дверь в стене (P.both) ходит в обе стороны, на ±|max|.
  setPart(P, t, quiet = false) {
    const lo = P.both ? -Math.abs(P.max) : Math.min(0, P.max), hi = P.both ? Math.abs(P.max) : Math.max(0, P.max);
    t = t < lo ? lo : t > hi ? hi : t;
    P.t = t;
    const m = P.m;
    m.makeRotationY(-P.q * Math.PI / 2);
    if (P.kind === 'slide') _l.makeTranslation(P.axis[0] * t, P.axis[1] * t, P.axis[2] * t);
    else _l.makeRotationAxis(_ax.set(P.axis[0], P.axis[1], P.axis[2]), t);
    m.multiply(_l);
    m.elements[12] += P.x; m.elements[13] += P.y; m.elements[14] += P.z;
    P.hw.set(P.handle[0], P.handle[1], P.handle[2]).applyMatrix4(m);
    if (P.block) { const on = Math.abs(t) < 0.45; if (on !== P.block.on) { P.block.on = on; this.solids.ver++; } }
    if (P.glass >= 0) this.setGlass(P, Math.abs(t) > 0.04);
    if (!quiet) {
      const s = this.save.parts[P.ch.key] || (this.save.parts[P.ch.key] = {});
      if (Math.abs(t - P.init) < 1e-3) delete s[P.id]; else s[P.id] = Math.round(t * 1000) / 1000;
      this.dirty = true;
    }
  }

  // Стекло балконной двери живёт в сетке каркаса дома: пока дверь открыта, его четыре вершины сводятся в точку.
  setGlass(P, hide) {
    if (!!P.hidden === hide) return;
    const frame = this.chunks.get(`frame:${P.ch.key.split('/')[0]}`), v = frame ? frame.glass.get(P.glass) : undefined;
    if (v === undefined) return;
    const attr = frame.mesh.geometry.attributes.position, a = attr.array, o = v * 3;      // восемь вершин: стекло снаружи и изнутри
    if (hide) { P.hidden = a.slice(o, o + 24); for (let i = 3; i < 24; i++) a[o + i] = a[o + (i % 3)]; }
    else { a.set(P.hidden, o); P.hidden = null; }
    attr.addUpdateRange(o, 24);
    attr.needsUpdate = true;
  }

  // ------------------------------------------------------------------ окна

  // Выбить стекло: преграда снимается, стекло в сетке дома сводится в точку. quiet — при загрузке сохранённого.
  breakPane(W, quiet = false) {
    if (W.broken) return;
    W.broken = true; W.box.on = false; this.solids.ver++;
    const mesh = W.ch.mesh;
    if (W.v >= 0 && mesh) {
      const attr = mesh.geometry.attributes.position, a = attr.array, o = W.v * 3;
      for (let i = 3; i < 24; i++) a[o + i] = a[o + (i % 3)];      // обе грани стекла
      attr.addUpdateRange(o, 24); attr.needsUpdate = true;
    }
    if (quiet) return;
    const l = this.save.panes[W.ch.key] || (this.save.panes[W.ch.key] = []);
    if (!l.includes(W.i)) l.push(W.i);
    this.dirty = true;
  }

  // Окно у точки (конец оружия, тело): pad — запас вокруг стекла. broken: true — выбитые, false — целые, null — любые.
  paneAt(x, y, z, pad, broken = null) {
    for (const ch of this.chunks.values()) {
      if (!ch.panes) continue;
      for (const W of ch.panes) {
        const b = W.box;
        if (broken !== null && W.broken !== broken) continue;
        if (x > b.x0 - pad && x < b.x1 + pad && y > b.y0 - pad && y < b.y1 + pad && z > b.z0 - pad && z < b.z1 + pad) return W;
      }
    }
    return null;
  }

  // Первое целое стекло на луче не дальше len: { W, t } или null.
  paneRay(ox, oy, oz, dx, dy, dz, len) {
    let best = null, bt = len;
    for (const ch of this.chunks.values()) {
      if (!ch.panes) continue;
      for (const W of ch.panes) {
        if (W.broken) continue;
        const b = W.box;
        let t0 = 0, t1 = bt;
        const ax = (o, d, lo, hi) => { if (Math.abs(d) < 1e-9) return o >= lo && o <= hi; let a = (lo - o) / d, c = (hi - o) / d; if (a > c) { const q = a; a = c; c = q; } if (a > t0) t0 = a; if (c < t1) t1 = c; return t0 <= t1; };
        if (ax(ox, dx, b.x0, b.x1) && ax(oy, dy, b.y0, b.y1) && ax(oz, dz, b.z0, b.z1) && t0 < bt) { bt = t0; best = W; }
      }
    }
    return best ? { W: best, t: bt } : null;
  }

  isOpen(P) { return Math.abs(P.t) > 0.12 * Math.abs(P.max); }

  // Заперта ли дверь для игрока. Отпертая остаётся отпертой.
  // Двери рядом с точкой на её высоте — для машин (см. robots.js: doors). Об ударе сообщает onDoorHit(P, D, broke) —
  // звук и щепки. Дверь убежища в этом списке подменяет home.js: у неё свой засов.
  doorsNear(x, y, z, rad) {
    const out = [];
    for (const ch of this.chunks.values()) {
      for (const P of ch.parts) {
        const b = P.block;
        if (!b || !P.door || b.y0 > y + 1.2 || b.y1 < y + 0.6) continue;
        if (Math.abs((b.x0 + b.x1) / 2 - x) > rad || Math.abs((b.z0 + b.z1) / 2 - z) > rad) continue;
        if (!P.dr) {
          const f = doorFace([b.x0, b.x1, b.y0, b.y1, b.z0, b.z1]);
          P.hp = doorHp(P);
          P.dr = { ...f, id: `${ch.key}:${P.id}`, P, breakable: doorBreakable(P), out: !!P.out, shut: () => Math.abs(P.t) < 0.45 && Math.abs(P.goal ?? 0) < 0.45, hit: null };
          P.dr.hit = (dmg) => {
            if (P.hp <= 0) P.hp = DOOR.again;          // выбитую прикрыли снова
            P.hp -= dmg;
            const broke = P.hp <= 0;
            if (broke) { if (this.locked(P)) this.unlock(P); P.goal = P.max; P.held = false; }
            this.onDoorHit?.(P, P.dr, broke);
            return broke;
          };
        }
        out.push(P.dr);
      }
    }
    return out;
  }

  locked(P) { return !!P.lock && !this.unlocked.has(P.lock); }
  unlock(P) { this.unlocked.add(P.lock); this.save.unlocked = [...this.unlocked]; this.dirty = true; }

  // ------------------------------------------------------------------ вещи

  visible(S) {
    if (S.part >= 0 && Math.abs(S.ch.parts[S.part].t) < 0.03) return false;
    if (S.need) { const p = S.ch.parts; let ok = false; for (let i = 0; i < S.need.length; i++) if (this.isOpen(p[S.need[i]])) { ok = true; break; } if (!ok) return false; }
    return true;
  }

  spotMatrix(S) {
    if (S.m) return S.m;
    _m.makeTranslation(S.lx, S.ly, S.lz);
    return _m.premultiply(S.ch.parts[S.part].m);
  }

  spotPos(S, out) { const e = this.spotMatrix(S).elements; return out.set(e[12], e[13], e[14]); }

  take(S) {
    const ch = S.ch, i = ch.spots.indexOf(S);
    if (i < 0) return;
    ch.spots.splice(i, 1);
    if (ch === this.loose) this.save.loose = this.save.loose.filter((d) => d.k !== S.id);
    else {
      (this.save.taken[ch.key] || (this.save.taken[ch.key] = [])).push(S.id);
      if (ch.unit) { if (isNote(S.item)) (this.save.kept[ch.key] || (this.save.kept[ch.key] = [])).push(S.id); this.touch(ch.key); }
      if (ch.unit && this.save.seen[ch.key]) this.save.seen[ch.key].left = ch.spots.length;
    }
    this.dirty = true;
  }

  // Часть взятого не влезла в сумку: в месте остаётся n штук.
  leave(S, n) { S.n = n; }

  // crate — вещь из сумки, оставшейся на месте гибели (пока такие лежат, место отмечено на карте).
  // gun — экземпляр огнестрела (грейд, износ, обвес): лежит вместе с вещью.
  drop(id, n, x, y, z, crate = false, gun = null) {
    const d = { k: this.looseN++, id, n, x, y: y + 0.004, z, q: 0 };
    if (crate) d.c = 1;
    if (gun) d.g = gun;
    this.save.loose.push(d);
    this.loose.spots.push(this.makeSpot({ id: d.k, item: id, n, x, y: d.y, z, q: 0, part: -1, need: null, tag: 'loose', crate, gun }, this.loose));
    this.dirty = true;
  }

  // ------------------------------------------------------------------ шаг

  update(dt, px, py, pz) {
    this.clock += dt; this.belts();
    this.t -= dt;
    if (this.t <= 0) { this.t = 0.2; this.stream(px, py, pz); this.mat.near(px, py, pz); this.levels(px, py, pz); }
    else if (py < 0) this.sunk = Math.max(0, Math.min(1, (-1.6 - py) / 3));
    if (this.t === 0.2) this.order(px, py + 1.4, pz);
    for (const ch of this.chunks.values()) {
      for (const P of ch.parts) {
        if (P.goal === null) continue;
        const sp = (P.kind === 'hinge' ? 2.6 : 0.9) * dt, d = P.goal - P.t;
        if (Math.abs(d) <= sp) { this.setPart(P, P.goal); P.goal = null; this.onStop?.(P); } else this.setPart(P, P.t + Math.sign(d) * sp);
      }
    }
  }

  // Порядок отрисовки: в доме первым идёт помещение игрока, за ним соседние, каркас этого дома и только потом улица —
  // закрытое стенами видеокарта отбрасывает не раскрашивая. Сама three ставит куски по расстоянию до их середины, и
  // двор, посреди которого стоит дом, рисовался раньше комнаты. Дальний план — всегда последний.
  order(x, y, z) {
    _v.set(x, y, z);
    const w = this.where(x, y, z), id = w ? w.plan.b.id : null;
    for (const ch of this.chunks.values()) {
      if (!ch.mesh) continue;
      const own = id !== null && (ch.unit ? ch.key.startsWith(`${id}/`) : ch.key === `frame:${id}`);
      ch.mesh.renderOrder = ch === this.far ? 1 : !own ? 0 : !ch.unit ? -1 : ch.mesh.geometry.boundingBox.containsPoint(_v) ? -3 : -2;
    }
  }

  // Метро: куски строятся, когда игрок под землёй или у входа. Глубоко под землёй улица ни не строится, ни не рисуется.
  streamMetro(px, py, pz) {
    const P = metroPlan(this.seed), under = py < UNDER, e = nearEntry(P, px, pz), d = e ? e.d : 1e9, near = under || d < 46;
    for (const p of P.pieces) {
      const dist = rectDist(px, pz, P.x - 8, P.x + 8, p.z0, p.z1), st = this.metro.get(p.key);
      if (!st && near && dist < (under ? 62 : 34)) {
        this.metro.set(p.key, 'loading');
        this.load({ kind: 'metro', key: p.key, opts: { on: [...this.metroOn] } }, (c) => { if (this.metro.get(p.key) === 'loading') { this.metro.set(p.key, 'ready'); this.add(c); } }, () => this.metro.delete(p.key));
      } else if (st === 'ready' && (!near || dist > 84)) { this.remove(p.key); this.metro.delete(p.key); }
    }
    return under && d > 34;
  }
  // Кусок метро с новым светом (на станции дали ток).
  rebuildMetro(key) {
    if (this.metro.get(key) !== 'ready') return;
    this.load({ kind: 'metro', key, opts: { on: [...this.metroOn] } }, (c) => { if (this.metro.get(key) === 'ready') { this.remove(key, true); this.add(c, true); } }, () => {});
  }
  // Что видно: под землёй вдали от лестницы — только метро, на улице вдали от входа — только улица.
  levels(px, py, pz) {
    this.sunk = Math.max(0, Math.min(1, (-1.6 - py) / 3));
    const P = metroPlan(this.seed), e = nearEntry(P, px, pz), tun = Math.abs(px - P.x) < TW + 1.6 && !P.stations.some((S) => Math.abs(S.z - pz) < SL), deep = py < -3.6 && (!e || e.d > 17 || tun);      // из тоннеля лестниц не видно
    // докуда тоннель построен в обе стороны от игрока: дальше — заслонка (game.drawMetro)
    this.ends = null;
    if (py < UNDER) { const near = P.pieces.filter((p) => this.metro.get(p.key) === 'ready').sort((a, b) => a.z0 - b.z0), i = near.findIndex((p) => pz >= p.z0 - 0.5 && pz <= p.z1 + 0.5); if (i >= 0) { let a = i, b = i; while (a > 0 && near[a - 1].z1 > near[a].z0 - 0.1) a--; while (b < near.length - 1 && near[b + 1].z0 < near[b].z1 + 0.1) b++; this.ends = [near[a].z0, near[b].z1]; } }
    this.deep = deep;
    for (const ch of this.chunks.values()) if (ch.mesh) { const m = ch.key.startsWith('metro:'); ch.mesh.visible = m ? py < UNDER || !e || e.d < 46 : !deep; }
  }

  stream(px, py, pz) {
    if (this.streamMetro(px, py, pz)) return;
    // дворы и каркасы: кварталы вокруг игрока
    const qx0 = quarterOf(px), qz0 = quarterOf(pz), H = QUARTER / 2;
    for (let qx = qx0 - 1; qx <= qx0 + 1; qx++) for (let qz = qz0 - 1; qz <= qz0 + 1; qz++) {
      if (!inDistrict(qx, qz)) continue;
      const q = this.town.quarter(qx, qz), sk = `${qx}_${qz}`;
      if (!this.sites.has(sk) && rectDist(px, pz, q.cx - H, q.cx + H, q.cz - H, q.cz + H) < SITE[0]) {
        const e = { q, st: 'loading' };
        this.sites.set(sk, e);
        this.load({ kind: 'site', qx, qz }, (c) => { if (this.sites.get(sk) === e) { e.st = 'ready'; this.add(c); } }, () => this.sites.delete(sk));
      }
      for (const b of q.buildings) {
        if (this.frames.has(b.id)) continue;
        const f = footprint(b);
        if (rectDist(px, pz, f[0], f[1], f[2], f[3]) > FRAME[0]) continue;
        const e = { b, f, st: 'loading' };
        this.frames.set(b.id, e);
        this.load({ kind: 'frame', building: b.id }, (c) => {
          if (this.frames.get(b.id) !== e) return;
          e.st = 'ready';
          this.plans.set(b.id, this.town.plan(b.id));
          this.add(c);
          this.shell(b.id, false);
        }, () => this.frames.delete(b.id));
      }
    }
    for (const [sk, e] of this.sites) {
      const q = e.q;
      if (e.st === 'ready' && rectDist(px, pz, q.cx - H, q.cx + H, q.cz - H, q.cz + H) > SITE[1]) { this.remove(`site:${sk}`); this.sites.delete(sk); }
    }
    for (const [id, e] of this.frames) if (e.st === 'ready' && rectDist(px, pz, e.f[0], e.f[1], e.f[2], e.f[3]) > FRAME[1]) this.dropFrame(id);
    // помещения
    for (const plan of this.plans.values()) {
      const b = plan.b;
      toLocal(b, px, pz, _uv);
      const u = _uv.u, v = _uv.v, far = u < -12 || u > b.L + 12 || v < -12 || v > b.D + 12;
      for (const un of plan.units) {
        const st = this.units.get(un.key);
        if (far) { if (st === 'ready') this.remove(un.key); continue; }
        const fy = floorY(un.f), v1 = un.balcony ? un.v1 + BALCONY_D : un.v1;
        // по высоте: строится только то, с чем тело на одном уровне (на лестнице — оба этажа), а убирается с запасом
        const du = Math.max(un.u0 - u, 0, u - un.u1), dv = Math.max(un.v0 - v, 0, v - v1), gap = Math.max(fy - py - 1.7, 0, py - fy - ROOM_H);
        const d = Math.hypot(du, dv, gap * 4);
        if (d < LOAD && gap < 0.05 && !st) {
          this.units.set(un.key, 'loading');
          this.load({ kind: 'unit', building: b.id, unit: un.key, opts: this.unitOpts(un.key) }, (c) => { if (this.units.get(un.key) === 'loading') this.add(c); }, () => this.units.delete(un.key));
        } else if (d > UNLOAD && st === 'ready') this.remove(un.key);
      }
    }
  }

  // Куст, в котором стоит точка: [x, z, полуширина, высота] или null.
  bushAt(x, z, out) {
    for (const e of this.sites.values()) {
      if (e.st !== 'ready') continue;
      const ch = this.chunks.get(`site:${e.q.qx}_${e.q.qz}`), a = ch && ch.bushes;
      if (!a) continue;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(x - a[i]) < a[i + 2] && Math.abs(z - a[i + 1]) < a[i + 2]) { out[0] = a[i]; out[1] = a[i + 1]; out[2] = a[i + 2]; out[3] = a[i + 3]; return out; }
    }
    return null;
  }

  // Дом и помещение, где находится точка: { plan, unit, f } или null (улица, балкон — тоже улица).
  where(x, y, z) {
    for (const plan of this.plans.values()) {
      const b = plan.b;
      toLocal(b, x, z, _uv);
      if (_uv.u < 0 || _uv.u > b.L || _uv.v < 0 || _uv.v > b.D || y < BASE_Y - 0.3 || y > floorY(b.floors)) continue;
      const f = Math.max(0, Math.min(b.floors - 1, Math.floor((y - BASE_Y + 0.3) / FLOOR_H)));
      return { plan, f, unit: unitAt(plan, _uv.u, _uv.v, f), u: _uv.u, v: _uv.v };
    }
    return null;
  }

  // Множитель света от времени суток: ночью остаётся немного (луна, небо).
  // dim — насколько свет приглушён тучами (weather.js).
  // Под землёй времени суток нет: там запечён свой свет.
  dayK() { const k = 0.07 + 0.93 * this.day * (1 - (this.dim || 0)); return k + (1 - k) * this.sunk; }

  // Добавка лампы убежища в точке.
  glowAt(x, y, z) {
    if (!this.glowOn) return 0;
    const d = Math.hypot(x - this.glowPos.x, y - this.glowPos.y, z - this.glowPos.z);
    return d < 6 ? this.glowOn * 0.8 * (1 - d / 6) / (1 + d * d * 0.12) : 0;
  }

  // Освещённость в точке мира, 0…1, с учётом времени суток и лампы убежища.
  lightAt(x, y, z) { return this.rawLight(x, y, z) * this.dayK() + this.glowAt(x, y, z); }

  // Насколько игрок освещён для машин: то же, но на улице ночью они видят лучше, чем человек.
  seenLight(x, y, z) { const raw = this.rawLight(x, y, z); return (raw >= 1 ? Math.max(this.dayK(), 0.5) : raw * this.dayK()) + this.glowAt(x, y, z); }

  // Дневная освещённость: на улице 1, в построенном помещении — по его решётке, в подъезде сумрак.
  rawLight(x, y, z) {
    if (y < UNDER) return metroLight(metroPlan(this.seed), this.metroOn, x, y, z);
    const w = this.where(x, y, z);
    if (!w) { for (const s of this.yards) for (const d of s.dark) if (x > d[0] && x < d[1] && z > d[4] && z < d[5] && y > d[2] && y < d[3]) return d[6]; return 1; }
    const ch = w.unit ? this.chunks.get(w.unit.key) : null, g = ch ? ch.light : null;
    if (!g) return 0.3;
    const i = Math.floor((w.u - g.u0) / g.cell), j = Math.floor((w.v - g.v0) / g.cell);
    if (i < 0 || j < 0 || i >= g.w || j >= g.h) return 0.3;
    const L = g.L[i + j * g.w];
    return L ? L / 255 : 0.15;
  }

  // Добавка фонаря к освещённости k в точке p.
  lampK(p, k) {
    if (this.nvOn) k = Math.max(k, 0.42);      // ПНВ: темнота читается
    if (!this.lampOn) return k;
    const dx = p.x - this.lampPos.x, dy = p.y - this.lampPos.y, dz = p.z - this.lampPos.z, d = Math.hypot(dx, dy, dz) || 1e-6;
    const c = (dx * this.lampDir.x + dy * this.lampDir.y + dz * this.lampDir.z) / d;
    if (c < 0.84) return k;
    return Math.min(1.25, k + Math.min(1, (c - 0.84) / 0.13) * 1.1 / (1 + d * d * 0.1));
  }

  // ------------------------------------------------------------------ отрисовка частей и вещей

  // fw — куда смотрит голова: то, что за спиной, в пачку не пишется (null — писать всё).
  draw(batch, cx, cy, cz, fw = null) {
    const dk = this.dayK();
    for (const s of this.yards) for (const { m, list } of s.belts) for (let i = 0; i < list.length; i++) {
      const b = list[i], x = (b.x0 + b.x1) / 2;
      if (Math.hypot(x - cx, m.z - cz) > 70 || (fw && behind(fw, x - cx, m.y - cy, m.z - cz))) continue;
      const k = this.lampK(_v.set(x, m.y + 0.6, m.z), 0.5 * dk);
      batch.boxes(_m.makeTranslation(x, b.y0, m.z).elements, CARGO[(i + m.n) % 2], k);
    }
    for (const ch of this.chunks.values()) {
      const unit = !!ch.unit;
      for (const P of ch.parts) {
        if (!unit) { const dx = P.x - cx, dz = P.z - cz; if (dx * dx + dz * dz > P.far * P.far || (!P.out && Math.abs(P.y - cy + 1) > 4.5)) continue; }
        if (fw && behind(fw, P.x - cx, P.y - cy, P.z - cz)) continue;
        const n = Math.abs(P.t) < 1e-3 ? Math.min(P.closed, P.boxes.length) : P.boxes.length;
        batch.boxes(P.m.elements, n === P.boxes.length ? P.boxesC : P.shutC || (P.shutC = cut(P.boxesC, n)), this.lampK(P.hw, P.k * dk + this.glowAt(P.hw.x, P.hw.y, P.hw.z)));
      }
      for (const S of ch.spots) {
        if (!this.visible(S)) continue;
        const e = this.spotMatrix(S).elements, dx = e[12] - cx, dy = e[13] - cy, dz = e[14] - cz;
        if (dx * dx + dz * dz > 400 || Math.abs(dy) > 6 || (fw && behind(fw, dx, dy, dz))) continue;
        if (S.part >= 0) S.k = ch.parts[S.part].k; else if (S.k < 0) S.k = Math.max(0.12, this.rawLight(e[12], e[13] + 0.05, e[14]));
        batch.boxes(e, S.model, this.lampK(_v.set(e[12], e[13], e[14]), S.k * dk + this.glowAt(e[12], e[13], e[14])));
      }
    }
  }

  // ------------------------------------------------------------------ поиск под рукой и под прицелом

  // Ближайшая к точке ручка (не дальше своего радиуса) и ближайшая вещь: { P, S } — что ближе.
  near(p, rItem = 0.16) {
    let P = null, S = null, bd = Infinity;
    for (const ch of this.chunks.values()) {
      for (const q of ch.parts) {
        const d = q.hw.distanceTo(p), R = q.door ? 0.2 : 0.12;
        if (d < R && d < bd) { bd = d; P = q; S = null; }
      }
      for (const s of ch.spots) {
        if (!this.visible(s)) continue;
        const d = this.spotPos(s, _v).distanceTo(p);
        if (d < rItem && d < bd) { bd = d; S = s; P = null; }
      }
    }
    return P || S ? { P, S } : null;
  }

  // Что под лучом (o, единичный d) не дальше max: ручка или вещь, не закрытая стеной. { P, S, t } или null.
  pick(o, d, max = 2.1) {      // стоя, до вещи на полу перед собой — около двух метров от глаз
    let best = null, bs = Infinity;
    const test = (p, R, P, S) => {
      const x = p.x - o.x, y = p.y - o.y, z = p.z - o.z, t = x * d.x + y * d.y + z * d.z;
      if (t < 0.05 || t > max) return;
      const pp = Math.sqrt(Math.max(0, x * x + y * y + z * z - t * t));
      if (pp > R) return;
      const score = t + pp * 4;
      if (score < bs) { bs = score; best = { P, S, t }; }
    };
    for (const ch of this.chunks.values()) {
      for (const q of ch.parts) test(q.hw, q.door ? 0.16 : 0.09, q, null);
      for (const s of ch.spots) if (this.visible(s)) test(this.spotPos(s, _v), 0.08, null, s);
    }
    if (!best) return null;
    // стена между глазом и целью? Вещь внутри шкафа лежит в его коробке — ей запас больше.
    const hit = this.solids.ray(o.x, o.y, o.z, d.x, d.y, d.z, best.t, true);
    return hit < best.t - (best.S ? 0.7 : 0.3) ? null : best;
  }
}
