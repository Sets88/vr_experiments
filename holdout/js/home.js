import { WX } from './weather.js';
import * as THREE from 'three';
import { compile } from '../../engine/js/batch.js';
import { BUILD, MEND, SH, isFree, PLATES, hpMax, clsOf, needCls, openings, verdict, status as shelterStatus, structDamage, lacking } from './shelter.js';
import { unitSpawns } from './robots.js';
import { isBomb, stickAt, wireAt } from './sapper.js';
import { isTurret } from './turret.js';
import { Bag } from './player.js';
import { ITEMS } from './items.js';
import { BEDS } from './craft.js';
import { NOISE } from './stealth.js';
import { floorY } from './consts.js';
import { toLocal, toWorldX, toWorldZ } from './citygen.js';

// Убежище в игре: помещение, которое игрок объявил своим, и всё, что он в нём построил.
//
// Постройка идёт по местам. Щит встаёт в проём окна (или на балконную дверь), засов — на входную дверь, станки
// и ящики — на пол по сетке, сборщик воды — на балкон. Проект выбирают на планшете (BUILD), наводят на место и
// ставят: материалы уходят сразу, а готовой постройка становится после ударов молотком — их слышно.
//
// Убежищ может быть несколько (стадия 6: передовые убежища в дальних районах). Все они — в save.homes, но в игре
// «живо» одно — то, где игрок сейчас (или куда пришёл последним): у него построены преграды, оно рисуется и
// считает шаги. Вошёл в другое своё помещение — живым становится оно (use). У остальных хранится только список
// закрытых окон (shut), чтобы в их комнатах оставалось темно.
//
// Запись убежища: { key — помещение, list — постройки, slept — сколько ночей проспал, shut }. Постройка:
// { k — вид, o — проём (щит), f — номер найденной кровати (застелена, а не построена), x, y, z, q — место на
// полу, n — сделано ударов, hp — прочность (щит, засов), cells — что лежит (ящик), w, wt — вода и когда капнуло
// (сборщик), off — погашена (лампа) }. Всё остальное о постройке (коробка, преграда) выводится заново.

const WOOD = [0.65, 0.49, 0.29], WOOD_D = [0.49, 0.35, 0.2], IRON = [0.36, 0.38, 0.42], SHEET = [0.46, 0.49, 0.53];
const C = { wood: 0xa67c49, woodD: 0x7d5a33, cloth: 0x7f93a8, white: 0xd9d2c0, iron: 0x5a5f68, dark: 0x2a2d33, brick: 0x8a4a3a, blue: 0x3f6fa8, glass: 0xd9c98a, steel: 0x9aa1a9, brass: 0xc9a23a };
// Модели того, что стоит на полу: начало — середина основания, лицо — к +z.
const MODELS = {
  bed: compile([[0, 0.14, 0, 0.9, 0.08, 1.9, C.woodD], [-0.41, 0.07, -0.9, 0.08, 0.14, 0.08, C.woodD], [0.41, 0.07, -0.9, 0.08, 0.14, 0.08, C.woodD], [-0.41, 0.07, 0.9, 0.08, 0.14, 0.08, C.woodD], [0.41, 0.07, 0.9, 0.08, 0.14, 0.08, C.woodD],
    [0, 0.24, 0, 0.84, 0.12, 1.84, C.cloth], [0, 0.33, -0.7, 0.5, 0.08, 0.3, C.white], [0, 0.31, 0.3, 0.86, 0.03, 1.1, 0x5f7a5c]]),
  crate: compile([[0, 0.03, 0, 0.8, 0.06, 0.5, C.woodD], [0, 0.26, -0.235, 0.8, 0.4, 0.03, C.wood], [0, 0.26, 0.235, 0.8, 0.4, 0.03, C.wood], [-0.385, 0.26, 0, 0.03, 0.4, 0.44, C.wood], [0.385, 0.26, 0, 0.03, 0.4, 0.44, C.wood],
    [0, 0.48, 0, 0.82, 0.04, 0.52, C.woodD], [0, 0.3, 0.255, 0.5, 0.05, 0.012, C.iron]]),
  bench: compile([[-0.64, 0.42, -0.24, 0.07, 0.84, 0.07, C.woodD], [0.64, 0.42, -0.24, 0.07, 0.84, 0.07, C.woodD], [-0.64, 0.42, 0.24, 0.07, 0.84, 0.07, C.woodD], [0.64, 0.42, 0.24, 0.07, 0.84, 0.07, C.woodD],
    [0, 0.2, 0, 1.3, 0.03, 0.5, C.woodD], [0, 0.87, 0, 1.4, 0.06, 0.6, C.wood], [0, 1.12, -0.28, 1.4, 0.44, 0.03, C.woodD], [0.5, 0.95, 0.18, 0.14, 0.1, 0.12, C.iron], [0.5, 1.0, 0.25, 0.03, 0.03, 0.16, C.steel],
    [-0.35, 1.1, -0.26, 0.04, 0.26, 0.03, C.steel], [-0.2, 1.14, -0.26, 0.1, 0.05, 0.03, C.iron]]),
  stove: compile([[0, 0.05, 0, 0.6, 0.1, 0.6, C.brick], [0, 0.4, 0, 0.54, 0.6, 0.54, C.iron], [0, 0.72, 0, 0.6, 0.04, 0.6, C.dark], [0, 0.34, 0.275, 0.26, 0.22, 0.02, C.dark],
    [0.17, 1.15, -0.17, 0.11, 0.84, 0.11, C.dark], [-0.12, 0.76, 0.08, 0.2, 0.05, 0.2, C.steel]]),
  lamp: compile([[0, 0.02, 0, 0.16, 0.04, 0.16, C.iron, 'y'], [0, 0.14, 0, 0.11, 0.2, 0.11, C.glass, 'y'], [0, 0.26, 0, 0.13, 0.03, 0.13, C.iron, 'y'], [0, 0.3, 0, 0.02, 0.06, 0.1, C.iron]]),
  collector: compile([[0, 0.28, 0, 0.44, 0.56, 0.44, C.blue, 'y'], [0, 0.58, 0, 0.5, 0.04, 0.5, 0x345c8c, 'y'], [-0.26, 0.42, -0.26, 0.04, 0.84, 0.04, C.wood], [0.26, 0.42, -0.26, 0.04, 0.84, 0.04, C.wood],
    [-0.26, 0.42, 0.26, 0.04, 0.84, 0.04, C.wood], [0.26, 0.42, 0.26, 0.04, 0.84, 0.04, C.wood], [0, 0.78, 0, 0.6, 0.02, 0.6, C.cloth]]),
};
// радио: корпус, шкала, ручки, антенна; лицо — к +z
MODELS.radio = compile([[0, 0.02, 0, 0.5, 0.04, 0.3, C.woodD], [0, 0.18, 0, 0.46, 0.28, 0.26, C.dark], [-0.08, 0.22, 0.131, 0.22, 0.09, 0.004, C.glass], [0.15, 0.22, 0.135, 0.05, 0.05, 0.02, C.steel, 'z'],
  [0.15, 0.12, 0.135, 0.04, 0.04, 0.02, C.steel, 'z'], [-0.08, 0.1, 0.131, 0.22, 0.06, 0.004, 0x3a3d42], [0.18, 0.55, -0.08, 0.012, 0.46, 0.012, C.steel, 'y'], [-0.2, 0.33, -0.1, 0.03, 0.02, 0.03, C.iron]]);
MODELS.anvil = compile([[0, 0.24, 0, 0.42, 0.48, 0.36, C.woodD, 'y'], [0, 0.52, 0, 0.3, 0.08, 0.24, C.dark], [0, 0.61, 0, 0.2, 0.1, 0.16, C.dark], [0, 0.72, 0, 0.56, 0.12, 0.2, C.iron], [0.34, 0.73, 0, 0.14, 0.07, 0.12, C.iron],
  [-0.2, 0.8, 0.02, 0.24, 0.03, 0.035, C.wood], [-0.08, 0.8, 0.02, 0.05, 0.05, 0.1, C.steel]]);
MODELS.press = compile([[0, 0.38, 0, 0.56, 0.76, 0.46, C.woodD], [0, 0.78, 0, 0.6, 0.04, 0.5, C.wood], [0, 0.83, 0, 0.2, 0.06, 0.18, C.iron], [-0.07, 0.98, -0.04, 0.025, 0.3, 0.025, C.steel, 'y'], [0.07, 0.98, -0.04, 0.025, 0.3, 0.025, C.steel, 'y'],
  [0, 1.03, -0.04, 0.2, 0.05, 0.1, C.iron], [0, 0.93, -0.04, 0.04, 0.12, 0.04, C.steel, 'y'], [0.16, 1.06, 0.06, 0.03, 0.03, 0.3, C.dark], [0.16, 1.06, 0.2, 0.05, 0.05, 0.05, 0xb8372f, 'o'], [-0.18, 0.84, 0.12, 0.1, 0.07, 0.1, C.brass]]);
// разборочный станок: стол, воронка, два валка с зубьями, рукоять с красной ручкой, ящик под обломки
MODELS.breaker = compile([[-0.34, 0.33, -0.18, 0.07, 0.66, 0.07, C.woodD], [0.34, 0.33, -0.18, 0.07, 0.66, 0.07, C.woodD], [-0.34, 0.33, 0.18, 0.07, 0.66, 0.07, C.woodD], [0.34, 0.33, 0.18, 0.07, 0.66, 0.07, C.woodD],
  [0, 0.69, 0, 0.8, 0.06, 0.5, C.wood], [0, 0.2, 0, 0.56, 0.22, 0.36, C.dark], [-0.27, 0.84, 0, 0.05, 0.24, 0.34, C.iron], [0.27, 0.84, 0, 0.05, 0.24, 0.34, C.iron], [0, 0.86, -0.075, 0.5, 0.13, 0.13, C.steel, 'x'], [0, 0.86, 0.075, 0.5, 0.13, 0.13, C.steel, 'x'],
  [-0.12, 0.86, 0, 0.03, 0.17, 0.3, C.dark], [0.04, 0.86, 0, 0.03, 0.17, 0.3, C.dark], [0.18, 0.86, 0, 0.03, 0.17, 0.3, C.dark], [0, 1.02, -0.18, 0.54, 0.16, 0.03, C.iron], [0, 1.02, 0.18, 0.54, 0.16, 0.03, C.iron],
  [0.33, 0.86, 0.075, 0.08, 0.04, 0.04, C.steel, 'x'], [0.37, 0.95, 0.075, 0.025, 0.22, 0.035, C.dark], [0.37, 1.05, 0.075, 0.05, 0.05, 0.05, 0xb8372f, 'o']]);
const IDENT = new THREE.Matrix4().elements;
const _uv = { u: 0, v: 0 }, _m = new THREE.Matrix4(), _v = new THREE.Vector3();

// Луч (o, d) и коробка [x0, x1, y0, y1, z0, z1]: расстояние до входа или −1.
function rayBox(o, d, b) {
  let t0 = 0, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    const oo = i === 0 ? o.x : i === 1 ? o.y : o.z, dd = i === 0 ? d.x : i === 1 ? d.y : d.z, lo = b[i * 2], hi = b[i * 2 + 1];
    if (Math.abs(dd) < 1e-9) { if (oo < lo || oo > hi) return -1; continue; }
    let a = (lo - oo) / dd, c = (hi - oo) / dd;
    if (a > c) { const t = a; a = c; c = t; }
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    if (t0 > t1) return -1;
  }
  return t0;
}
const inBox = (p, b, pad) => p.x > b[0] - pad && p.x < b[1] + pad && p.y > b[2] - pad && p.y < b[3] + pad && p.z > b[4] - pad && p.z < b[5] + pad;
export { rayBox, inBox };

export class Home {
  constructor(game) {
    this.g = game; this.city = game.city;
    const sv = game.save;
    if (sv.home && !sv.homes) { sv.homes = [sv.home]; sv.homeKey = sv.home.key; }      // сохранение до стадии 6
    delete sv.home;
    this.list = sv.homes = sv.homes || [];
    this.s = this.list.find((h) => h.key === sv.homeKey) || this.list[this.list.length - 1] || null;
    this.centers = new Map();       // помещение → середина в мире (для «какое убежище ближе»)
    this.rt = new Map();            // постройка → { box, m, solid, bag, x, y, z, bar }
    this.project = null;            // вид того, что сейчас ставят
    this.ghost = null;              // куда встанет: { ok, why, box, ... }
    this.inside = false;            // игрок в убежище
    this.st = null;                 // шаги и safe (обновляется дважды в секунду)
    this.plan = null; this.unit = null; this.ops = []; this.fy = 0;
    this.plain = { hp: 8 };         // дверь без засова: её выбивают с одного удара
    this.plainBar = null;
    for (const h of this.list) if (h !== this.s && h.shut) this.city.shut.set(h.key, h.shut);
    if (this.s) this.bind();
  }

  get key() { return this.s ? this.s.key : null; }
  owns(key) { return this.list.some((h) => h.key === key); }
  // Район живого убежища и какой класс обшивки ему нужен.
  get zone() { return this.plan ? this.plan.b.zone || 0 : 0; }
  get need() { return needCls(this.zone); }
  get safe() { return !!(this.st && this.st.safe); }
  done(st) { return st.n >= BUILD[st.k].hits; }
  whole(st) { return this.done(st) && (BUILD[st.k].hp ? st.hp > 0 : true); }
  // Готовый щит или засов под лучом, на который ляжет обшивка ступени lvl (на нём уже lvl − 1 слоёв).
  plateAt(o, d, lvl = 1) {
    let best = null, bc = 0.7;
    for (const st of this.s.list) {
      if ((st.k !== 'shield' && st.k !== 'door') || (st.m || 0) !== lvl - 1 || !this.whole(st)) continue;
      const r = this.rt.get(st), x = r.x - o.x, y = r.y - o.y, z = r.z - o.z, l = Math.hypot(x, y, z);
      if (l > SH.reach + 0.6 || l < 1e-3) continue;
      const c = (x * d.x + y * d.y + z * d.z) / l;
      if (c > bc) { bc = c; best = st; }
    }
    return best;
  }
  op(id) { return this.ops.find((o) => o.id === id); }
  has(kind) { return !!this.s && this.s.list.some((st) => st.k === kind && this.whole(st)); }
  count(kind) { return this.s ? this.s.list.filter((st) => st.k === kind).length : 0; }

  // ------------------------------------------------------------------ своё помещение

  // Что игра знает о помещении, где стоит игрок: { plan, unit, v — годится ли, open — окон, cost } или null.
  here() {
    const b = this.g.body, w = this.city.where(b.x, b.y + 0.5, b.z);
    if (!w || !w.unit) return null;
    return { plan: w.plan, unit: w.unit, v: verdict(w.unit), open: w.unit.wins.filter((x) => x.kind !== 'sdoor').length };
  }

  claim() {
    const h = this.here(), g = this.g;
    if (!h || !h.v.ok || this.owns(h.unit.key)) return false;
    if (this.list.length >= SH.homes) { g.hud.toast(`You hold ${SH.homes} places already — abandon one first (HOME, while you stand in it)`, 5); return false; }
    const rec = { key: h.unit.key, list: [], slept: this.list.length ? 0 : g.save.slept || 0 };
    this.list.push(rec);
    this.use(rec);
    g.dirty = true;
    g.sfx.done();
    const need = this.need;
    g.hud.toast(`This place is yours. ${this.ops.length} window${this.ops.length === 1 ? '' : 's'} to close, a door to bar, a bed to make${need ? ` — and out here every shield and the door need ${need > 1 ? 'reinforced' : 'steel'} plating` : ''}.`, 7);
    return true;
  }

  // Сделать живым убежище rec: прежнее разбирается (остаются записи), у нового строятся преграды.
  use(rec) {
    if (rec === this.s && this.plan) return;
    this.unbind();
    this.s = rec; this.g.save.homeKey = rec.key;
    this.bind();
  }

  // Убрать живое убежище из мира, не трогая его записи.
  unbind() {
    if (!this.s) return;
    for (const r of this.rt.values()) if (r.solid) r.solid.on = false;
    this.city.solids.remove('home');
    this.city.solids.ver++;
    this.rt.clear();
    this.plan = this.unit = null; this.ops = []; this.st = null; this.project = null; this.ghost = null; this.ownDoor = null; this.inside = false;
    this.city.glowOn = 0;
  }

  // Середина помещения убежища в мире.
  center(key) {
    let c = this.centers.get(key);
    if (c) return c;
    const plan = this.city.town.plan(key.split('/')[0]), u = plan ? plan.byKey.get(key) : null;
    if (!u) return null;
    const b = plan.b, cu = (u.u0 + u.u1) / 2, cv = (u.v0 + u.v1) / 2;
    c = { x: toWorldX(b, cu, cv), y: floorY(u.f), z: toWorldZ(b, cu, cv), zone: b.zone || 0, num: u.num, f: u.f };
    this.centers.set(key, c);
    return c;
  }

  // Какое убежище сделать живым: то, в котором стоит игрок, а снаружи — ближайшее, если оно ближе 45 м и ближе
  // живого.
  choose() {
    if (this.list.length < 2 || this.inside) return;
    const b = this.g.body, w = this.city.where(b.x, b.y + 0.5, b.z);
    let rec = w && w.unit ? this.list.find((h) => h.key === w.unit.key) : null;
    if (!rec) {
      let bd = 45;
      const cur = this.s ? this.center(this.s.key) : null, dc = cur ? Math.hypot(cur.x - b.x, cur.z - b.z) : Infinity;
      for (const h of this.list) { const c = this.center(h.key); if (!c) continue; const d = Math.hypot(c.x - b.x, c.z - b.z); if (d < bd && d < dc - 5) { bd = d; rec = h; } }
    }
    if (rec && rec !== this.s) this.use(rec);
  }

  // Бросить живое убежище: постройки пропадают, содержимое ящиков остаётся на полу. Живым становится последнее
  // из оставшихся.
  abandon() {
    const g = this.g, s = this.s;
    if (!s) return;
    for (const st of s.list) {
      const r = this.rt.get(st);
      if (r && r.bag) for (const c of r.bag.cells) if (c) this.city.drop(c.id, c.n, r.x + (Math.random() - 0.5) * 0.4, this.fy, r.z + (Math.random() - 0.5) * 0.4);
    }
    this.unbind();
    this.city.shut.delete(s.key);
    this.city.rebuild(s.key);
    g.save.slept = Math.max(g.save.slept || 0, s.slept || 0);
    this.list.splice(this.list.indexOf(s), 1);
    if (g.save.wakeKey === s.key) g.save.wakeKey = '';
    this.s = null; g.save.homeKey = '';
    const next = this.list[this.list.length - 1];
    if (next) this.use(next);
    g.dirty = true;
  }

  bind() {
    const s = this.s, id = s.key.split('/')[0];
    this.plan = this.city.town.plan(id); this.unit = this.plan ? this.plan.byKey.get(s.key) : null;
    if (!this.unit) { this.list.splice(this.list.indexOf(s), 1); this.s = null; this.plan = null; return; }
    this.fy = floorY(this.unit.f);
    this.ops = openings(this.plan, this.unit);
    s.list = s.list.filter((st) => BUILD[st.k] && (st.k !== 'shield' || this.op(st.o)));
    for (const st of s.list) this.setup(st);
    this.city.shut.set(s.key, this.shutList());
    // без выбора ближайшего: при переходе (game.travel) игрок ещё стоит в прежнем убежище, и choose вернул бы его
    this.binding = true; this.update(true); this.binding = false;
  }

  // Входная дверь: середина, куда смотрит наружу, её подвижная часть (пока каркас дома построен).
  door() {
    const e = this.unit.entry, b = this.plan.b;
    if (!e || e.kind !== 'entry') return null;
    const u = e.ax === 'u' ? e.p : e.c, v = e.ax === 'u' ? e.c : e.p, ou = e.ax === 'u' ? 0 : -e.sw, ov = e.ax === 'u' ? -e.sw : 0;
    const x = toWorldX(b, u, v), z = toWorldZ(b, u, v), ox = toWorldX(b, u + ou, v + ov) - x, oz = toWorldZ(b, u + ou, v + ov) - z;
    const ch = this.city.chunks.get(`frame:${b.id}`), P = ch ? ch.parts.find((p) => p.id === `e${this.unit.i}`) : null;
    return { x, y: this.fy, z, ox, oz, w: e.w, h: e.h, P };
  }

  // Подвижная часть балконной двери (пока помещение построено).
  bdoor(o) {
    const ch = this.city.chunks.get(this.s.key);
    return ch ? ch.parts.find((p) => p.id === `b${o.gi}`) : null;
  }

  // Коробка, середина и преграда постройки.
  setup(st) {
    const d = BUILD[st.k], r = { box: null, x: 0, y: 0, z: 0, solid: null, bag: null, m: null, bar: null };
    this.rt.set(st, r);
    if (st.k === 'shield') {
      const o = this.op(st.o);
      r.box = o.box.slice(); r.x = o.x; r.y = o.y; r.z = o.z; r.o = o;
    } else if (st.k === 'door') {
      const e = this.door();
      r.x = e.x; r.y = e.y + 1.05; r.z = e.z;
      r.box = [e.x - 0.5, e.x + 0.5, e.y, e.y + e.h, e.z - 0.5, e.z + 0.5];
    } else if (st.f !== undefined) {
      const f = this.city.furniture(this.s.key).find((x) => x.idx === st.f);
      r.box = f ? f.box.slice() : [st.x - 0.5, st.x + 0.5, st.y, st.y + 0.5, st.z - 1, st.z + 1];
      r.x = st.x; r.y = st.y + 0.3; r.z = st.z;
    } else {
      const [sx, sy, sz] = d.size, odd = st.q & 1, hx = (odd ? sz : sx) / 2, hz = (odd ? sx : sz) / 2;
      r.box = [st.x - hx, st.x + hx, st.y, st.y + sy, st.z - hz, st.z + hz];
      r.x = st.x; r.y = st.y + sy / 2; r.z = st.z;
      r.m = new THREE.Matrix4().makeRotationY(-st.q * Math.PI / 2);
      r.m.elements[12] = st.x; r.m.elements[13] = st.y; r.m.elements[14] = st.z;
      if (st.k !== 'lamp') r.solid = this.city.solids.add({ x0: r.box[0], x1: r.box[1], y0: r.box[2], y1: r.box[3], z0: r.box[4], z1: r.box[5], own: 'home' });
    }
    if (st.k === 'shield' && r.o.kind !== 'bdoor') r.solid = this.city.solids.add({ x0: r.box[0], x1: r.box[1], y0: r.box[2], y1: r.box[3], z0: r.box[4], z1: r.box[5], own: 'home', nogrip: true, on: st.hp > 0 });
    if (st.k === 'crate') {
      r.bag = new Bag(SH.crate).load({ cells: st.cells || [] });
      r.bag.onChange = () => { st.cells = r.bag.toJSON().cells; this.g.dirty = true; this.g.ui.dirty = true; };
    }
    this.city.solids.ver++;
    return r;
  }

  // Окна, от которых в помещении больше нет света: закрытые целым щитом.
  shutList() { return this.s.list.filter((st) => st.k === 'shield' && this.whole(st)).map((st) => this.op(st.o).gi); }

  // Щит достроен, сломан или починен: преграда, свет в помещении, стекло балконной двери.
  refresh(st) {
    const r = this.rt.get(st);
    if (r && r.solid && st.k === 'shield') { r.solid.on = st.hp > 0; this.city.solids.ver++; }
    const list = this.shutList(), was = this.city.shut.get(this.s.key) || [];
    this.s.shut = list;
    if (list.length !== was.length || list.some((x, i) => x !== was[i])) { this.city.shut.set(this.s.key, list); this.city.rebuild(this.s.key); }
    this.glassStep();
    this.update(true);
  }

  // Балконная дверь со щитом непрозрачна для машин.
  glassStep() {
    if (!this.s) return;
    for (const o of this.ops) {
      if (o.kind !== 'bdoor') continue;
      const P = this.bdoor(o);
      if (P && P.block) P.block.glass = !this.s.list.some((st) => st.k === 'shield' && st.o === o.id && this.whole(st));
    }
  }

  // ------------------------------------------------------------------ состояние

  // Машины, которые ещё в убежище: свои (по зерну, не убитые) и забравшиеся.
  threats() {
    const g = this.g, ids = new Set(), b = this.plan.b, u = this.unit;
    for (const sp of unitSpawns(g.seed, this.plan, u)) if (!g.robots.dead.has(sp.id)) ids.add(sp.id);
    for (const r of g.robots.list) {
      if (r.dead || Math.abs(r.y - this.fy) > 2) continue;
      toLocal(b, r.x, r.z, _uv);
      if (_uv.u > u.u0 && _uv.u < u.u1 && _uv.v > u.v0 && _uv.v < u.v1) ids.add(r.id);
    }
    return ids.size;
  }

  update(force = false) {
    const g = this.g;
    if (!this.s) { this.inside = false; this.st = null; this.nums = null; return; }
    let b = g.body, w = this.city.where(b.x, b.y + 0.5, b.z);
    this.inside = !!(w && w.unit && w.unit.key === this.s.key);
    if (!this.inside && this.list.length > 1 && !this.binding) { this.choose(); if (!this.s) return; }
    w = this.city.where(b.x, b.y + 0.5, b.z);
    this.inside = !!(w && w.unit && w.unit.key === this.s.key);
    const was = this.safe, need = this.need, sts = this.s.list;
    this.nums = {
      threats: this.threats(), open: this.ops.length,
      shields: this.ops.filter((o) => sts.some((st) => st.k === 'shield' && st.o === o.id && this.whole(st))).length,
      door: this.has('door'), bed: this.has('bed'), need,
      armoured: need ? this.ops.filter((o) => sts.some((st) => st.k === 'shield' && st.o === o.id && this.whole(st) && clsOf(st) >= need)).length + (sts.some((st) => st.k === 'door' && this.whole(st) && clsOf(st) >= need) ? 1 : 0) : 0,
    };
    this.st = shelterStatus(this.nums);
    if (this.safe && !was && !force) { g.sfx.done(); g.hud.toast('SAFE. Machines do not see in. Shut the door and sleep when it gets dark.', 7); }
    // сборщик воды
    for (const st of this.s.list) {
      if (st.k !== 'collector' || !this.done(st)) continue;
      st.w = st.w || 0; st.wt = st.wt ?? g.needs.t;
      st.wt -= g.weather.rained(st.wr ?? g.needs.t, g.needs.t) * (WX.water - 1); st.wr = g.needs.t;      // под дождём — быстрее
      while (g.needs.t - st.wt >= SH.collect[0]) { st.wt += SH.collect[0]; if (st.w < SH.collect[1]) { st.w++; g.dirty = true; } }
    }
    // лампа: ближайшая горящая
    let lamp = null, bd = 20;
    for (const st of this.s.list) {
      if (st.k !== 'lamp' || !this.done(st) || st.off) continue;
      const d = Math.hypot(st.x - b.x, st.y - b.y, st.z - b.z);
      if (d < bd) { bd = d; lamp = st; }
    }
    this.city.glowOn = lamp ? 1 : 0;
    if (lamp) this.city.glowPos.set(lamp.x, lamp.y + 0.2, lamp.z);
    this.glassStep();
    // дверь без засова закрыли снова — она опять держит один удар
    const e = this.door();
    if (e && e.P && Math.abs(e.P.t) < 0.05) this.plain.hp = Math.max(this.plain.hp, 8);
  }

  // Что мешает лечь спать: строка или ''.
  cantSleep() {
    const g = this.g;
    if (!this.s) return 'You have no shelter';
    if (!this.inside) return 'Sleep in your shelter';
    if (!this.safe) return `Not safe yet: ${this.st.steps.find((x) => !x.done).text.toLowerCase()}`;
    const e = this.door();
    if (e && e.P && Math.abs(e.P.t) > 0.05) return 'Shut the door first';
    for (const o of this.ops) { if (o.kind !== 'bdoor') continue; const P = this.bdoor(o); if (P && Math.abs(P.t) > 0.05) return 'Shut the balcony door first'; }
    if (g.status.eye) return 'Not while machines are looking for you';
    if (!g.needs.canSleep()) return 'You are not tired, and it is not evening yet';
    return '';
  }

  // Где встать, проснувшись: у кровати.
  wake() {
    const s = this.city.solids, bed = this.s.list.find((st) => st.k === 'bed' && this.done(st));
    if (bed) {
      const r = this.rt.get(bed), b = r.box, cx = (b[0] + b[1]) / 2, cz = (b[4] + b[5]) / 2;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = cx + dx * ((b[1] - b[0]) / 2 + 0.4), z = cz + dz * ((b[5] - b[4]) / 2 + 0.4), w = this.city.where(x, this.fy + 0.5, z);
        // преграды дома могут быть ещё не построены — тогда хватит того, что точка в своём помещении
        if (this.inUnit(x, z) && (!w || s.fits(x, this.fy + 0.02, z, 0.24, 1.7))) return { x, y: this.fy, z };
      }
    }
    const h = this.unit.rooms.find((x) => x.t === 'hall') || this.unit.rooms[0], b = this.plan.b, u = (h.i.u0 + h.i.u1) / 2, v = (h.i.v0 + h.i.v1) / 2;
    return { x: toWorldX(b, u, v), y: this.fy, z: toWorldZ(b, u, v) };
  }

  inUnit(x, z, pad = 0.15) {
    const u = this.unit;
    toLocal(this.plan.b, x, z, _uv);
    return _uv.u > u.u0 + pad && _uv.u < u.u1 - pad && _uv.v > u.v0 + pad && _uv.v < u.v1 - pad;
  }

  // ------------------------------------------------------------------ запасы

  bags() { const out = []; if (this.s && this.inside) for (const st of this.s.list) { const r = this.rt.get(st); if (r && r.bag && this.done(st)) out.push(r.bag); } return out; }

  // Сколько есть: в сумке и — пока игрок в убежище — в ящиках.
  have(id) { let n = this.g.bag.count(id); for (const b of this.bags()) n += b.count(id); return n; }

  spend(cost) {
    for (const [id, n] of Object.entries(cost)) {
      let left = n - this.g.bag.take(id, n);
      for (const b of this.bags()) { if (left <= 0) break; left -= b.take(id, left); }
    }
  }

  // Отдать игроку: что не влезло в сумку, ложится на пол.
  give(items, x, y, z) {
    const g = this.g, got = [];
    for (const [id, n] of Object.entries(items)) {
      const k = g.bag.add(id, n);
      if (k < n) this.city.drop(id, n - k, x + (Math.random() - 0.5) * 0.5, y, z + (Math.random() - 0.5) * 0.5);
      got.push(`${n} ${ITEMS[id].name}`);
    }
    return got.join(', ');
  }

  // Станок рядом: готовая постройка вида kind не дальше SH.bench.
  station(kind) {
    if (!this.s) return null;
    const b = this.g.body;
    for (const st of this.s.list) if (st.k === kind && this.done(st) && Math.hypot(st.x - b.x, st.z - b.z) < SH.bench && Math.abs(st.y - b.y) < 1.5) return st;
    return null;
  }

  crateBag(st) { const r = this.rt.get(st); return r ? r.bag : null; }

  // ------------------------------------------------------------------ проект

  start(kind) {
    const g = this.g;
    if (!this.s && !isFree(kind)) { g.hud.toast('Claim a place first: HOME in the menu'); return false; }
    if (BUILD[kind].need && !(g.people && g.people.folk.has(BUILD[kind].need))) { g.hud.toast('You do not know how to build it yet'); return false; }
    if (BUILD[kind].bp && !g.bag.keys.has(`bp:${BUILD[kind].bp}`)) { g.hud.toast('You need the blueprint first'); return false; }
    g.arms.select(-1);              // руки свободны: правая наводит проект
    this.project = kind; this.ghost = null; g.det = false;
    g.save.lastBuild = kind;
    g.hud.toast(`${BUILD[kind].name}: aim at the place and ${g.app.state.mode === 'vr' ? 'pull the trigger' : 'click'}. ${g.app.state.mode === 'vr' ? 'X' : 'X key'} — cancel.`, 5);
    return true;
  }

  cancel() { this.project = null; this.ghost = null; }

  // Куда встанет проект под лучом (o, d). Заполняет ghost.
  aim(o, d) {
    const k = this.project, def = BUILD[k], g = this.g, s = this.s;
    const gh = this.ghost = { ok: false, why: '', box: null, kind: k };
    if (def.where === 'stick') {
      // заряд: на стену, дверь, машину — куда смотрит луч
      const p = stickAt(this.city.solids, o, d, 2.6), wall = p ? Math.hypot(p.x - o.x, p.y - o.y, p.z - o.z) : 2.6, hit = g.robots.hitRay(o.x, o.y, o.z, d.x, d.y, d.z, wall);
      if (!p && !hit) { gh.why = 'Reach for a wall, a door or a machine'; return; }
      if (hit) { gh.ride = hit.r; gh.at = { x: o.x + d.x * hit.t, y: o.y + d.y * hit.t, z: o.z + d.z * hit.t, nx: -d.x, ny: 0, nz: -d.z }; } else gh.at = p;
      const { x, y, z } = gh.at;
      gh.box = [x - 0.14, x + 0.14, y - 0.14, y + 0.14, z - 0.14, z + 0.14];
      gh.why = g.sapper.full(k); gh.ok = !gh.why;
      return;
    }
    if (def.where === 'ground' || def.where === 'wire') {
      // ловушка: на любой пол и землю в трёх шагах — в убежище, в чужой квартире, на улице
      const sol = this.city.solids, t = sol.ray(o.x, o.y, o.z, d.x, d.y, d.z, 3.4), traps = g.save.traps || [];
      if (t >= 3.4 || d.y > -0.05) { gh.why = 'Aim at the floor or the ground within three steps'; return; }
      const x = o.x + d.x * t, z = o.z + d.z * t, hy = o.y + d.y * t, y = sol.ground(x, hy + 0.2, z, 0.05), [sx, sy, sz] = def.size;
      gh.x = +x.toFixed(2); gh.y = +y.toFixed(2); gh.z = +z.toFixed(2); gh.q = 0;
      gh.box = [x - sx / 2, x + sx / 2, y, y + sy, z - sz / 2, z + sz / 2];
      if (Math.abs(y - hy) > 0.12) { gh.why = 'It needs a flat place'; return; }
      if (traps.some((p) => Math.hypot(p.x - x, p.z - z) < 0.8 && Math.abs(p.y - y) < 1)) { gh.why = 'A trap already lies here'; return; }
      if (isTurret(k)) {
        gh.yaw = Math.atan2(-d.x, -d.z); gh.home = !!(this.s && this.inside && this.inUnit(x, z, 0) && Math.abs(y - this.fy) < 1);
        const b = g.body;
        if (g.save.turrets.some((p) => Math.hypot(p.x - x, p.z - z) < 1 && Math.abs(p.y - y) < 1)) { gh.why = 'A turret already stands here'; return; }
        if (Math.hypot(b.x - x, b.z - z) < 0.6) { gh.why = 'Step back'; return; }
        if ((gh.why = g.turrets.full(gh.home))) return;
        for (const bx of sol.near(x - 0.25, x + 0.25, z - 0.25, z + 0.25)) if (bx.x1 > x - 0.25 && bx.x0 < x + 0.25 && bx.z1 > z - 0.25 && bx.z0 < z + 0.25 && bx.y1 > y + 0.1 && bx.y0 < y + 1) { gh.why = 'No room here'; return; }
        gh.ok = true;
        return;
      }
      if ((gh.why = g.sapper.full(k))) return;
      if (def.where === 'wire') {
        const w = wireAt(sol, x, y, z);
        if (!w) { gh.why = 'It needs two walls no more than four metres apart'; return; }
        gh.at = { x: w.ax === 'x' ? (w.a + w.b) / 2 : x, y, z: w.ax === 'z' ? (w.a + w.b) / 2 : z, ...w };
        gh.box = w.ax === 'x' ? [w.a, w.b, y + 0.18, y + 0.24, z - 0.03, z + 0.03] : [x - 0.03, x + 0.03, y + 0.18, y + 0.24, w.a, w.b];
      }
      gh.ok = true;
      return;
    }
    if (!this.inside && def.where !== 'balcony') { gh.why = 'Build inside your shelter'; return; }
    if (def.where === 'plate') {
      const lvl = def.lvl || 1, st = this.plateAt(o, d, lvl);
      if (!st) { gh.why = s.list.some((x) => (x.k === 'shield' || x.k === 'door') && (x.m || 0) === lvl - 1) ? 'Look at a finished window shield or the door bar' : lvl > 1 ? `Nothing to plate: it goes over ${PLATES[lvl - 1].k === 'plate' ? 'steel' : 'reinforced'} plating` : 'Nothing to plate: build a window shield or a door bar first'; return; }
      const r = this.rt.get(st);
      gh.plate = st; gh.box = r.box || [r.x - 0.5, r.x + 0.5, r.y - 1, r.y + 1, r.z - 0.5, r.z + 0.5]; gh.ok = true;
      return;
    }
    if (def.where === 'opening') {
      let best = null, bc = 0.75;
      for (const op of this.ops) {
        if (s.list.some((st) => st.k === 'shield' && st.o === op.id)) continue;
        const x = op.x - o.x, y = op.y - o.y, z = op.z - o.z, l = Math.hypot(x, y, z);
        if (l > SH.reach) continue;
        const c = (x * d.x + y * d.y + z * d.z) / l;
        if (c > bc) { bc = c; best = op; }
      }
      if (!best) { gh.why = this.ops.every((op) => s.list.some((st) => st.k === 'shield' && st.o === op.id)) ? 'Every window already has a shield' : 'Step closer to a window and look at it'; return; }
      gh.op = best; gh.box = best.box; gh.ok = true;
      return;
    }
    if (def.where === 'door') {
      const e = this.door();
      if (!e) { gh.why = 'There is no door here'; return; }
      if (this.count('door')) { gh.why = 'The door is already barred'; return; }
      gh.box = [e.x - 0.5, e.x + 0.5, e.y, e.y + e.h, e.z - 0.5, e.z + 0.5];
      const x = e.x - o.x, z = e.z - o.z, l = Math.hypot(x, z) || 1;
      if (l > SH.reach || (x * d.x + z * d.z) / l < 0.6) { gh.why = 'Step closer to the entrance door and look at it'; return; }
      gh.ok = true;
      return;
    }
    // кровать: если под прицелом стоит своя — её достаточно застелить
    if (k === 'bed') {
      if (this.count('bed')) { gh.why = 'You already have a bed'; return; }
      let best = null, bt = 3.2;
      for (const f of this.city.furniture(s.key)) { if (!BEDS.includes(f.id)) continue; const t = rayBox(o, d, f.box); if (t >= 0 && t < bt) { bt = t; best = f; } }
      if (best) { gh.mend = best; gh.box = best.box; gh.ok = true; return; }
    }
    const fy = this.fy, tt = d.y < -0.08 ? Math.min(3.2, (fy - o.y) / d.y) : 2.2;
    const G = SH.grid, x = Math.round((o.x + d.x * tt) / G) * G, z = Math.round((o.z + d.z * tt) / G) * G;
    const q = ((Math.round(g.yaw() / (Math.PI / 2)) % 4) + 6) % 4, [sx, sy, sz] = def.size, odd = q & 1, hx = (odd ? sz : sx) / 2, hz = (odd ? sx : sz) / 2;
    gh.x = x; gh.y = fy; gh.z = z; gh.q = q;
    gh.box = [x - hx, x + hx, fy, fy + sy, z - hz, z + hz];
    if (def.where === 'balcony') {
      const bc = this.unit.balcony;
      if (!bc) { gh.why = 'This place has no balcony'; return; }
      toLocal(this.plan.b, x, z, _uv);
      if (_uv.u < bc.u0 + 0.3 || _uv.u > bc.u1 - 0.3 || _uv.v < bc.v0 + 0.3 || _uv.v > bc.v1 - 0.3) { gh.why = 'It goes on the balcony, under the open sky'; return; }
    } else if (!this.inUnit(x, z, Math.max(hx, hz) * 0.6)) { gh.why = 'It has to stand inside your shelter'; return; }
    const b = g.body;
    if (Math.abs(b.x - x) < hx + 0.3 && Math.abs(b.z - z) < hz + 0.3) { gh.why = 'Step back'; return; }
    for (const bx of this.city.solids.near(x - hx, x + hx, z - hz, z + hz)) {
      if (bx.x1 > x - hx + 0.02 && bx.x0 < x + hx - 0.02 && bx.z1 > z - hz + 0.02 && bx.z0 < z + hz - 0.02 && bx.y1 > fy + 0.06 && bx.y0 < fy + sy - 0.02) { gh.why = 'No room here'; return; }
    }
    gh.ok = true;
  }

  // Поставить проект туда, куда он наведён. true — поставлен.
  confirm() {
    const g = this.g, gh = this.ghost, k = this.project;
    if (!gh || !k) return false;
    if (!gh.ok) { g.sfx.full(); g.hud.toast(gh.why || 'Not here'); return false; }
    const cost = gh.mend ? MEND : BUILD[k].cost, lack = lacking(cost, (id) => this.have(id));
    if (lack.length) { g.sfx.full(); g.hud.toast(`Not enough: ${lack.map(([id, n]) => `${n} ${ITEMS[id].name}`).join(', ')}`, 4); return false; }
    this.spend(cost);
    if (isTurret(k)) {
      const t = g.turrets.add(k, gh, gh.yaw, gh.home), got = g.turrets.load(t, g.bag);
      this.project = null; this.ghost = null;
      g.sfx.place(); g.sfx.clank(); g.dirty = true; g.ui.dirty = true;
      g.hud.toast(got ? `Turret set, ${got.n} ${ITEMS[got.id].name.toLowerCase()} in it. It wakes in three seconds.` : k === 'arc' ? 'Turret set — but it has no battery. A workbench makes them.' : 'Turret set — but it is empty. It takes 9 mm and rifle rounds.', 5);
      return true;
    }
    if (isBomb(k)) {
      g.sapper.add(k, gh.at || gh, gh.ride || null);
      this.project = null; this.ghost = null;
      g.sfx.place(); g.dirty = true; g.ui.dirty = true;
      const vr = g.app.state.mode === 'vr';
      g.hud.toast({
        charge: `Charge set. Get clear, then take the detonator${vr ? ' from the wheel' : ' — T'}.`, mine: 'Mine armed. Step away from it.',
        wire: 'Tripwire set. It does not care who is near when it goes.', emp: 'EMP plate set. Five seconds of silence for whoever steps on it.', decoy: 'Decoy set — six seconds to get out of sight.',
      }[k], 4);
      return true;
    }
    if (BUILD[k].where === 'ground') {
      (g.save.traps || (g.save.traps = [])).push({ x: gh.x, y: gh.y, z: gh.z, n: SH[k].uses, k });
      this.project = null; this.ghost = null;
      g.sfx.place(); g.dirty = true; g.ui.dirty = true;
      g.hud.toast(k === 'shock' ? 'Shock trap set. Lead a machine past it — it does not have to step on it.' : 'Spike trap set. Lead a machine over it.', 4);
      return true;
    }
    if (gh.plate) {
      const st = gh.plate, lvl = BUILD[k].lvl || 1;
      st.m = lvl; st.hp = hpMax(st);
      this.project = null; this.ghost = null;
      g.sfx.place(); g.sfx.clank(); g.dirty = true; g.ui.dirty = true;
      this.refresh(st); this.update(true);
      g.hud.toast(`${BUILD[st.k].name}: ${BUILD[k].name.toLowerCase()}, class ${PLATES[lvl].cls}, ${Math.round(st.hp)} strength`, 4);
      return true;
    }
    const st = { k, n: 0 };
    if (gh.op) st.o = gh.op.id;
    else if (gh.mend) { st.f = gh.mend.idx; st.x = +gh.mend.x.toFixed(2); st.y = gh.mend.y; st.z = +gh.mend.z.toFixed(2); st.q = 0; st.n = BUILD[k].hits; }
    else if (k !== 'door') { st.x = gh.x; st.y = gh.y; st.z = gh.z; st.q = gh.q; }
    if (BUILD[k].hp) st.hp = BUILD[k].hp;
    this.s.list.push(st);
    this.setup(st);
    this.project = null; this.ghost = null;
    g.sfx.place();
    g.dirty = true;
    if (this.done(st)) this.finish(st);
    else if (g.bag.count('hammer')) { g.arms.selectTool('hammer'); g.hud.toast(`Now hammer it in: ${BUILD[k].hits} blow${BUILD[k].hits > 1 ? 's' : ''}`, 4); }
    else g.hud.toast('It stands, but it is not nailed. You need a hammer.', 5);
    this.update(true);
    return true;
  }

  finish(st) {
    const g = this.g;
    g.sfx.done();
    if (st.k === 'shield') { this.refresh(st); g.hud.toast(`Window closed: ${this.st.steps[1].text.slice(16)}`, 3); }
    else { this.update(true); g.hud.toast(`${st.f !== undefined ? 'The bed is made' : `${BUILD[st.k].name} is ready`}`, 3); }
    if (st.k === 'collector') { st.w = 0; st.wt = g.needs.t; }
    g.dirty = true;
  }

  // ------------------------------------------------------------------ молоток и лом

  // Постройка под лучом (o, d) не дальше max или у точки tip (в шлеме): ближайшая из подходящих.
  pick(o, d, tip, ok, max = 2.4) {
    if (!this.s) return null;
    // сквозь стену постройку не достать: луч идёт до первой преграды (сама постройка стоит в проёме — запас)
    if (!tip && o) max = Math.min(max, this.g.city.solids.ray(o.x, o.y, o.z, d.x, d.y, d.z, max) + 0.4);
    let best = null, bt = max;
    for (const st of this.s.list) {
      if (ok && !ok(st)) continue;
      const r = this.rt.get(st);
      if (tip) { if (inBox(tip, r.box, 0.22)) return st; continue; }
      const t = rayBox(o, d, r.box);
      if (t >= 0 && t < bt) { bt = t; best = st; }
    }
    return best;
  }

  // Удар инструментом. true — удар пришёлся по постройке.
  blow(tool, o, d, tip, sp = Infinity) {
    const g = this.g;
    if (!this.s) return false;
    if (tool === 'hammer') {
      const st = this.pick(o, d, tip, (x) => !this.done(x) || (BUILD[x.k].hp && x.hp < hpMax(x)));
      if (!st) return false;
      const r = this.rt.get(st);
      if (!this.done(st)) {
        st.n++;
        this.strike(r, 0xffd27a);
        if (this.done(st)) this.finish(st);
      } else {
        // починка: гвоздь на удар; сломанное начисто просит ещё и доску
        const cost = st.hp <= 0 ? { nails: 1, wood: 1 } : { nails: 1 }, lack = lacking(cost, (id) => this.have(id));
        if (lack.length) { g.hud.toast(`To mend it you need ${lack.map(([id, n]) => `${n} ${ITEMS[id].name}`).join(', ')}`, 3); return true; }
        this.spend(cost);
        st.hp = Math.min(hpMax(st), st.hp + SH.repair);
        this.strike(r, 0xffd27a);
        if (st.hp >= hpMax(st)) g.hud.toast(`${BUILD[st.k].name} mended`);
        this.refresh(st);
      }
      g.dirty = true;
      return true;
    }
    if (tool === 'crowbar') {
      const st = this.pick(o, d, tip, null);
      if (!st) return false;
      const r = this.rt.get(st);
      // в шлеме лом разбирает своё только настоящим замахом: задел — стук, и только (sp — скорость конца, м/с)
      if (tip && sp < SH.prySp) { g.sfx.thud?.(0.3); return true; }
      if (r.bag && r.bag.used()) { g.hud.toast('Empty the crate first'); return true; }
      // удары засчитываются подряд: пауза дольше SH.pryGap — счёт сначала
      if (!(Math.abs(g.time - (st.pryT ?? -1e9)) <= SH.pryGap)) st.pry = 0;      // (после загрузки время игры снова с нуля)
      st.pry = (st.pry || 0) + 1; st.pryT = g.time;
      this.strike(r, 0xc9a070);
      if (st.pry >= SH.pry) this.remove(st, true);
      else g.hud.toast(`Taking the ${BUILD[st.k].name.toLowerCase()} apart: ${st.pry} / ${SH.pry}`, 1.5);
      return true;
    }
    return false;
  }

  strike(r, color) {
    const g = this.g;
    g.sfx.hammer();
    _v.set(r.x, r.y, r.z);
    g.fx.burst(_v, color, 5, 1.6, 0.3);
    g.noise(r.x, r.y, r.z, NOISE.impact, 'impact');
  }

  // Убрать постройку; back — вернуть материалы (сломанная отдаёт половину).
  remove(st, back) {
    const g = this.g, r = this.rt.get(st), i = this.s.list.indexOf(st);
    if (i < 0) return;
    this.s.list.splice(i, 1);
    if (r.solid) { r.solid.on = false; this.city.solids.ver++; }
    this.rt.delete(st);
    if (back) {
      const cost = st.f !== undefined ? MEND : BUILD[st.k].cost, k = BUILD[st.k].hp && st.hp <= 0 ? 0.5 : 1, items = {};
      for (const [id, n] of Object.entries(cost)) { const m = Math.floor(n * k); if (m) items[id] = m; }
      for (let l = 1; l <= (st.m || 0); l++) for (const [id, n] of Object.entries(BUILD[PLATES[l].k].cost)) { const m = Math.floor(n * k); if (m) items[id] = (items[id] || 0) + m; }
      g.hud.toast(`Taken apart: ${this.give(items, r.x, this.fy, r.z)}`, 4);
    }
    if (st.k === 'shield') { this.city.shut.set(this.s.key, this.shutList()); this.city.rebuild(this.s.key); }
    this.glassStep();
    this.update(true);
    g.dirty = true;
  }

  // ------------------------------------------------------------------ машины ломятся

  // Преграда, в которую упирается машина r, гонящаяся за игроком: { x, y, z, near, hit } или null.
  barrier(r) {
    const s = this.s;
    if (!s || !this.inside || r.state !== 'alert') return null;
    if (r.d.fly) {
      let best = null, bd = 14;
      for (const st of s.list) {
        if (st.k !== 'shield' || !this.whole(st)) continue;
        const q = this.rt.get(st), d = Math.hypot(q.x - r.x, q.y - r.y, q.z - r.z);
        if (d < bd) { bd = d; best = st; }
      }
      return best ? this.bar(best, 0.55, 1.0) : null;
    }
    if (Math.abs(r.y - this.fy) > 1.2) return null;
    toLocal(this.plan.b, r.x, r.z, _uv);
    const u = this.unit;
    if (_uv.u > u.u0 && _uv.u < u.u1 && _uv.v > u.v0 && _uv.v < u.v1) return null;      // уже внутри
    const e = this.door();
    if (!e || !e.P || Math.abs(e.P.t) > 0.4) return null;                                // двери нет или она открыта
    const st = s.list.find((x) => x.k === 'door' && this.whole(x));
    if (st) return this.bar(st, 0, 1.1, e);
    if (!this.plainBar) this.plainBar = { x: 0, y: 0, z: 0, near: 1.1, hit: (dmg) => { if ((this.plain.hp -= dmg) <= 0) this.breakDoor(); else this.g.sfx.thud(0.8); } };
    const pb = this.plainBar;
    pb.x = e.x + e.ox * 0.6; pb.y = this.fy; pb.z = e.z + e.oz * 0.6;
    return pb;
  }

  // Двери для машин (robots.js: doors): дверь убежища в списке подменяется своей — удар по ней приходится в засов
  // (или в голое полотно), а не в дверь города: её прочность — прочность постройки.
  doorsFor(list) {
    const s = this.s, e = s ? this.door() : null, P = e && e.P;
    if (!P) return list;
    const i = list.findIndex((D) => D.P === P);
    if (i < 0) return list;
    if (!this.ownDoor || this.ownDoor.P !== P) {
      this.ownDoor = {
        ...list[i], breakable: true, shut: () => Math.abs(P.t) < 0.4,
        hit: (dmg, cls) => {
          const st = this.s && this.s.list.find((x) => x.k === 'door' && this.whole(x));
          if (st) this.damage(st, dmg, cls);
          else if ((this.plain.hp -= dmg) <= 0) this.breakDoor(); else this.g.sfx.thud(0.8);
          return Math.abs(P.goal ?? P.t) > 0.4;
        },
      };
    }
    list[i] = this.ownDoor;
    return list;
  }

  bar(st, off, near, e = null) {
    const r = this.rt.get(st);
    if (!r.bar) r.bar = { x: 0, y: 0, z: 0, near, hit: (dmg, cls) => this.damage(st, dmg, cls) };
    if (e) { r.bar.x = e.x + e.ox * 0.6; r.bar.y = this.fy; r.bar.z = e.z + e.oz * 0.6; }
    else { r.bar.x = r.x + r.o.nx * off; r.bar.y = r.y; r.bar.z = r.z + r.o.nz * off; }
    return r.bar;
  }

  damage(st, dmg, cls) {
    const g = this.g, r = this.rt.get(st);
    if (st.hp <= 0) return;
    st.hp = Math.max(0, st.hp - structDamage(dmg, cls, clsOf(st)));
    g.sfx.thud(1);
    _v.set(r.x, r.y, r.z);
    g.fx.burst(_v, 0xc9a070, 6, 2, 0.35);
    g.debris.chips(r.x, r.y, r.z, st.hp > 0 ? 2 : 9, 0xa67c49, st.hp > 0 ? 0.16 : 0.5, st.hp > 0 ? 2 : 3.2, g.light(r.x, r.y, r.z));      // щепки; сломан — доски
    g.dirty = true;
    if (st.hp > 0) { if (g.time > (this.nagT || 0)) { this.nagT = g.time + 6; g.hud.toast(st.k === 'door' ? 'Something is breaking down the door' : 'Something is tearing at a window shield', 4); } return; }
    if (st.k === 'door') this.breakDoor(); else { g.sfx.smash(); g.hud.toast('A window shield is broken', 5); }
    this.refresh(st);
  }

  breakDoor() {
    const g = this.g, e = this.door();
    this.plain.hp = 0;
    if (e && e.P) e.P.goal = e.P.max;
    g.sfx.smash();
    g.hud.toast('The door is broken down', 5);
    this.update(true);
  }

  // ------------------------------------------------------------------ отрисовка

  draw(lit, glow, light, time, show) {
    const s = this.s;
    if (!s) return;
    const g = this.g, b = g.body;
    for (const st of s.list) {
      const r = this.rt.get(st);
      if (Math.hypot(r.x - b.x, r.z - b.z) > 70) continue;
      const d = BUILD[st.k], f = Math.min(1, st.n / d.hits), k = light(r.x, r.y, r.z);
      if (st.k === 'shield') this.drawShield(lit, st, r, f, k);
      else if (st.k === 'door') this.drawBar(lit, st, f, k);
      else if (st.f === undefined) {
        const m = MODELS[st.k], n = Math.max(1, Math.ceil(m.length / 9 * (0.35 + 0.65 * f)));
        lit.boxes(r.m.elements, n * 9 >= m.length ? m : m.subarray(0, n * 9), k);
        if (st.k === 'lamp' && this.done(st) && !st.off) glow.put(r.m.elements, 0, 0.14, 0, 0.07, 0.12, 0.07, 1, 0.82, 0.45, 1.3);
        if (st.k === 'radio' && this.done(st)) glow.put(r.m.elements, -0.08, 0.22, 0.134, 0.2, 0.07, 0.002, 1, 0.62, 0.25, 0.9 + 0.1 * Math.sin(time * 4));
        if (st.k === 'stove' && this.done(st)) glow.put(r.m.elements, 0, 0.34, 0.29, 0.2, 0.14, 0.01, 1, 0.45, 0.15, 0.6 + 0.2 * Math.sin(time * 7));
        if (st.k === 'collector' && st.w) lit.put(r.m.elements, 0, 0.5, 0, 0.36, 0.1 * st.w, 0.36, 0.45, 0.55, 0.5, k);
      } else lit.put(IDENT, r.x, r.box[3] + 0.02, r.z, r.box[1] - r.box[0] - 0.1, 0.04, r.box[5] - r.box[4] - 0.1, 0.37, 0.48, 0.36, k);      // застеленная кровать: одеяло
      // недоделанное просит молотка: метка над постройкой
      if (!this.done(st) && this.inside) glow.put(IDENT, r.x, r.box[3] + 0.18 + Math.sin(time * 3) * 0.03, r.z, 0.05, 0.05, 0.05, 1, 0.75, 0.25, 1.2);
    }
    if (!this.inside) return;
    // незакрытые окна: рамка, пока убежище не готово или выбран щит
    if (show || this.project === 'shield') {
      for (const o of this.ops) {
        if (s.list.some((st) => st.k === 'shield' && st.o === o.id && this.whole(st))) continue;
        this.frame(glow, o.box, 1, 0.62, 0.2, 0.9);
      }
    }
    const gh = this.ghost;
    if (this.project && gh && gh.box && !isFree(this.project)) {
      const ok = gh.ok, c = ok ? [0.4, 1, 0.5] : [1, 0.3, 0.25];
      this.frame(glow, gh.box, c[0], c[1], c[2], 1.1);
      if (ok && gh.x !== undefined && MODELS[gh.kind]) {
        _m.makeRotationY(-gh.q * Math.PI / 2); _m.elements[12] = gh.x; _m.elements[13] = gh.y; _m.elements[14] = gh.z;
        lit.boxes(_m.elements, MODELS[gh.kind], 0.9);
        glow.put(_m.elements, 0, 0.02, BUILD[gh.kind].size[2] / 2 + 0.1, 0.12, 0.02, 0.12, 0.4, 1, 0.5, 1);      // где у постройки лицо
      }
    }
  }

  // Рамка коробки светящимися рейками.
  frame(glow, b, r, g, bl, k) {
    const T = 0.025, x = (b[0] + b[1]) / 2, y = (b[2] + b[3]) / 2, z = (b[4] + b[5]) / 2, sx = b[1] - b[0], sy = b[3] - b[2], sz = b[5] - b[4];
    for (const yy of [b[2], b[3]]) {
      glow.put(IDENT, x, yy, b[4], sx, T, T, r, g, bl, k); glow.put(IDENT, x, yy, b[5], sx, T, T, r, g, bl, k);
      glow.put(IDENT, b[0], yy, z, T, T, sz, r, g, bl, k); glow.put(IDENT, b[1], yy, z, T, T, sz, r, g, bl, k);
    }
    for (const xx of [b[0], b[1]]) for (const zz of [b[4], b[5]]) glow.put(IDENT, xx, y, zz, T, sy, T, r, g, bl, k);
  }

  drawShield(lit, st, r, f, k) {
    const o = r.o, N = 5, broken = this.done(st) && st.hp <= 0, n = broken ? 2 : 1 + Math.floor((N - 1) * f), hurt = this.done(st) && st.hp < hpMax(st) * 0.5;
    const ph = o.h / N, P = o.kind === 'bdoor' ? this.bdoor(o) : null;
    for (let i = 0; i < n; i++) {
      const c = i % 2 ? WOOD : WOOD_D, skew = (((i * 7 + o.gi * 3) % 5) - 2) * 0.012 + (broken || (hurt && i === 2) ? 0.09 * (i ? 1 : -1) : 0);
      if (o.kind === 'bdoor') {
        // на балконной двери доски едут вместе с полотном
        if (P) lit.put(P.m.elements, o.w / 2, 0.1 + ph * (i + 0.5) * 0.93, -0.035, o.w - 0.08, ph - 0.04, 0.025, c[0], c[1], c[2], k);
        continue;
      }
      const y = o.box[2] + ph * (i + 0.5) + skew, along = o.w - 0.03;
      if (o.nx) lit.put(IDENT, r.x, y, r.z, 0.05, ph - 0.035, along, c[0], c[1], c[2], k);
      else lit.put(IDENT, r.x, y, r.z, along, ph - 0.035, 0.05, c[0], c[1], c[2], k);
    }
    // стальной лист со стороны комнаты и заклёпки по углам
    if (st.m && !broken && o.kind !== 'bdoor') {
      const yc = (o.box[2] + o.box[3]) / 2, hh = o.h - 0.1, ww = o.w - 0.12, off = -0.04;
      if (o.nx) lit.put(IDENT, r.x + o.nx * off, yc, r.z, 0.014, hh, ww, SHEET[0], SHEET[1], SHEET[2], k);
      else lit.put(IDENT, r.x, yc, r.z + o.nz * off, ww, hh, 0.014, SHEET[0], SHEET[1], SHEET[2], k);
      for (const sy of [-1, 1]) for (const sx of [-1, 1]) {
        if (o.nx) lit.put(IDENT, r.x + o.nx * (off - 0.01), yc + sy * (hh / 2 - 0.06), r.z + sx * (ww / 2 - 0.06), 0.012, 0.03, 0.03, IRON[0], IRON[1], IRON[2], k);
        else lit.put(IDENT, r.x + sx * (ww / 2 - 0.06), yc + sy * (hh / 2 - 0.06), r.z + o.nz * (off - 0.01), 0.03, 0.03, 0.012, IRON[0], IRON[1], IRON[2], k);
      }
    } else if (st.m && P && !broken) lit.put(P.m.elements, o.w / 2, 0.1 + o.h * 0.465, -0.052, o.w - 0.14, o.h * 0.86, 0.012, SHEET[0], SHEET[1], SHEET[2], k);
  }

  // Засов: две перекладины на полотне двери (с обеих сторон) и скобы.
  drawBar(lit, st, f, k) {
    const e = this.door();
    if (!e || !e.P) return;
    const m = e.P.m.elements, w = e.w - 0.03, broken = this.done(st) && st.hp <= 0, n = broken ? 1 : f >= 1 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const y = i ? 1.45 : 0.75;
      for (const z of [-0.045, 0.045]) lit.put(m, w / 2 + 0.015, y + (broken ? 0.2 : 0), z, w + 0.02, 0.11, 0.035, WOOD_D[0], WOOD_D[1], WOOD_D[2], k);
      if (f >= 1 && !broken) for (const x of [0.1, w - 0.08]) lit.put(m, x, y, 0.07, 0.05, 0.15, 0.02, IRON[0], IRON[1], IRON[2], k);
    }
    if (st.m && !broken) for (const z of [-0.03, 0.03]) lit.put(m, w / 2 + 0.015, 1.1, z, w - 0.06, 1.7, 0.012, SHEET[0], SHEET[1], SHEET[2], k);
  }
}
