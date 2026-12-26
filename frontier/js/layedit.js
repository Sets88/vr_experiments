import { rr, FONT } from '../../engine/js/ui3d.js';
import { BLOCKS, SOLID, DIRS, BUNKER, dirOf } from './blocks.js';
import { ITEMS, BUILD, PLAN, CHEST_SEC } from './items.js';
import { MACHINES, FCFG, Factory, STEP } from './factory.js';
import { GRADES } from './quality.js';
import { drawIcon } from './icons.js';
import { openItems } from './book.js';
import { CHEST_SLOTS } from './player.js';
import { LAYOUT, CHESTS, INPUT, MARK, MARK_RATES, MARK_MAX, isMark, isPiece, kindItem, isBlock, hasDir, layoutCount, layoutKey, makeLayout, autoIcon } from './layout.js';

// Лист макета: редактор на вкладке LAYOUTS (ui.js). Макет рисуют на поле в клетку — без мира и без деталей в
// сумке: детали тратятся, только когда макет строят. Слева поле, вид сверху: +x вправо, +z вниз; каждая клетка —
// значок детали, жёлтый треугольник — куда она выдаёт, значок в углу — что она делает. Показан один уровень;
// то, что лежит ниже, просвечивает. Справа — палитра, уровень, масштаб и настройки выбранной детали: рецепт,
// направление, сколько держать, списки загрузчика и разветвителя, предел сундука.
//
// Кроме деталей на лист ставят метки входа (layout.js, INPUT): «сюда приходит такой-то предмет». Кнопка RUN
// запускает симуляцию листа — тот же Factory, что считает завод в мире, но на клетках листа: метки подают свой
// предмет, сундуки копят, у каждой детали видно, чем она занята. Любая правка симуляцию останавливает.
// Указкой протяжкой выделяют сразу несколько деталей: их удаляют, копируют, переносят и вставляют куском.
// Поле двигают рукой и стиком: в шлеме — зажав хват, лист тащат лучом, как карту (grab / drag), или ведут
// любой стик (pan); на экране — правая кнопка мыши тащит, стрелки и WASD ведут (main.js).
//
// Клетки редактора — в координатах листа (0..F−1), а не макета: макет при каждой правке собирается заново
// (makeLayout прижимает его к углу), лист же под рукой не ездит. Правка сразу попадает в макет игрока; на диск
// он пишется, когда лист закрывают (flush).

const F = LAYOUT.side;                    // сторона листа, клеток
const VIEWS = [12, 16, 24];               // сколько клеток в ширину видно: три масштаба
const FX = 24, FY = 104, FS = 744;        // поле на холсте меню
const RX = 790, RW = 786, GAP = 8;        // правая колонка
const TURN_CW = [2, 3, 1, 0], TURN_CCW = [3, 2, 0, 1];
const ARROW = ['→', '←', '↓', '↑'];       // направления 0..3 на листе
const SIDES = ['AHEAD', 'LEFT', 'RIGHT'];
const HEAD = 'rgba(160,190,215,0.85)', SOFT = 'rgba(170,200,225,0.85)';
const MENU_END = 850;                     // ниже — ряд пояса меню

// Указка и ластик — не предметы: инструменты листа.
export const POINT = { id: 'point', name: 'Pointer', icon: 'point', color: 0x8fe8ff, about: 'Click a piece on the sheet to see and change its settings. Click it again to turn it. Puts nothing down.' };
export const ERASE = { id: 'erase', name: 'Eraser', icon: 'erase', color: 0xff8a7a, about: 'Click a piece on the sheet to remove it. Hold and sweep to clear many.' };
const PIECES = [...new Set([...Object.keys(BUILD), ...CHESTS])].filter(isPiece);
const SPEEDS = [1, 4, 16];                 // во сколько раз симуляция листа быстрее жизни
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
// Блоки-опоры, которые можно положить на лист: целые кубы (то же, что рамка берёт с места, — topview.js).
export const SUPPORTS = Object.keys(ITEMS).filter((k) => isBlock(k) && SOLID[ITEMS[k].place] && (BLOCKS[ITEMS[k].place].shape === 'cube' || BLOCKS[ITEMS[k].place].shape === 'glass'));

const key = (x, y, z) => `${x},${y},${z}`;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const clone = (o) => (o ? JSON.parse(JSON.stringify(o)) : null);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// Настройки детали в том виде, в каком их пишет Factory.cfgOf: всё, что стоит по умолчанию, выброшено.
export function tidyCfg(c) {
  if (!c) return null;
  if (!(c.rec >= 0)) delete c.rec;
  if (!c.grp) delete c.grp;
  if (c.keep === undefined || c.keep === FCFG.keep[0]) delete c.keep;
  if (c.filt && !c.filt.some((a) => a.length)) delete c.filt;
  if (c.gmin && !c.gmin.some(Boolean)) delete c.gmin;
  if (!c.only?.length) delete c.only;
  if (!c.maxG) delete c.maxG;
  if (c.keepBit !== false) delete c.keepBit;
  if (!(c.lim > 0)) delete c.lim;
  if (!c.pins?.some(Boolean)) delete c.pins;
  return Object.keys(c).length ? c : null;
}

// Пометка на плитке рецепта, когда одно и то же делают из разного сырья (у печи — из руды и из дроблёной).
export function recTag(list, r) {
  if (!list.some((o) => o !== r && o.out === r.out)) return '';
  const src = r.ins[0]?.[0] || '';
  if (src.startsWith('crushed_')) return 'CRUSH';
  if (src.startsWith('ore_')) return 'ORE';
  // первое сырьё, которого нет у двойника; сырьё то же (другой выход) — помета чертежа
  const odd = r.ins.find(([id]) => list.some((o) => o !== r && o.out === r.out && !o.ins.some(([q]) => q === id)))?.[0];
  return odd ? ITEMS[odd].name.split(' ')[0].slice(0, 6).toUpperCase() : r.src?.plan ? 'PLAN' : '';
}

// Что деталь делает по своим настройкам: предмет для значка в углу клетки или null.
export function recipeOut(kind, cfg) {
  const r = cfg?.rec >= 0 ? MACHINES[kind]?.make?.[cfg.rec] : null;
  return r && ITEMS[r.out] ? r.out : null;
}

export class LayoutEditor {
  constructor(ui) {
    this.ui = ui;
    this.on = false;
    this.id = 0;                  // макет на листе (0 — новый: в список он попадёт с первой деталью)
    this.cells = new Map();       // 'x,y,z' → [x, y, z, вид, направление, настройки] в координатах листа
    this.level = 0;               // уровень, который рисуют (0 — нижний)
    this.n = VIEWS[0];            // клеток в ширину видно
    this.vx = 0; this.vz = 0;     // левый верхний угол того, что видно
    this.tool = 'point';          // 'point', 'erase' или вид детали
    this.dir = 0;                 // куда смотрит следующая деталь
    this.sel = '';                // выбранная клетка (ключ) — её настройки справа
    this.pick = null;             // открыт выбор предмета для списка: { what: 'only' | 'filt', side }
    this.pickPage = 0;
    this.last = null;             // клетка, по которой щёлкнули или провели последней: [x, z]
    this.dirty = false;           // макет менялся и ещё не записан на диск
    this.sprites = new Map();     // значки, нарисованные заранее: 'предмет|размер' → canvas
    this.multi = new Set();       // выделено указкой сразу несколько: ключи клеток
    this.allLv = false;           // рамка указки берёт все уровни, а не только тот, что на виду
    this.anchor = null;           // клетка, с которой началась протяжка указкой: [x, z]
    this.rect = null;             // рамка, пока её тянут: [x0, z0, x1, z1]
    this.undo = null;             // деталь, которую повернуло нажатие, начавшее протяжку: поворот берётся назад
    this.clip = null;             // скопированный кусок: { cells — от своего угла, w, d, h }
    this.carry = null;            // кусок в руке (MOVE, PASTE): { cells, w, d, h, move, from — откуда взят }
    this.hov = null;              // клетка под указателем: [x, z]
    this.gh = null;               // картинка куска в руке: { cells, n — для чего нарисована }
    this.gctx = null;             // drawCell рисует сюда, а не на холст меню (пока готовится картинка куска)
    this.markItem = '';           // предмет следующей метки входа
    this.sim = null;              // идущая симуляция листа (startSim)
    this.px = 0; this.pz = 0; this.pt = 0;      // сдвиг поля стиком: накопленные доли клетки и время с прошлого шага
  }

  // Открыть лист: с макетом lay или пустой. false — нельзя (причина — в ui.note).
  open(lay = null) {
    const ui = this.ui;
    if (!lay && ui.player.layouts.length >= LAYOUT.slots) { ui.note = `All ${LAYOUT.slots} layouts are taken: delete one first`; return false; }
    if (lay && (lay.w > F || lay.d > F || lay.h > LAYOUT.tall)) { ui.note = 'This layout is too big for the sheet'; return false; }
    const w = lay ? lay.w : 0, d = lay ? lay.d : 0, ox = (F - w) >> 1, oz = (F - d) >> 1;
    this.on = true;
    this.id = lay ? lay.id : 0;
    this.cells.clear();
    if (lay) for (const c of lay.cells) this.cells.set(key(c[0] + ox, c[1], c[2] + oz), [c[0] + ox, c[1], c[2] + oz, c[3], c[4], clone(c[5])]);
    this.n = VIEWS.find((n) => n >= Math.max(w, d) + 2) || VIEWS[VIEWS.length - 1];
    this.center(ox + w / 2, oz + d / 2);
    this.level = 0;
    this.tool = lay ? 'point' : 'belt';
    this.dir = 0;
    this.sel = '';
    this.pick = null;
    this.last = null;
    this.multi.clear(); this.anchor = this.rect = this.undo = this.carry = this.hov = null;
    this.sim = null;
    return true;
  }

  center(cx, cz) {
    this.vx = clamp(Math.round(cx - this.n / 2), 0, F - this.n);
    this.vz = clamp(Math.round(cz - this.n / 2), 0, F - this.n);
  }

  // Лист → макет игрока. Опустевший макет из списка уходит; первый кусок нового — заводит его.
  commit() {
    const ui = this.ui, p = ui.player, g = ui.game, cells = [...this.cells.values()];
    this.sim = null;        // любая правка останавливает симуляцию: она считала другой лист
    let lay = this.id ? p.layoutOf(this.id) : null;
    if (!cells.length) {
      if (lay) { p.dropLayout(lay.id); if (g.build === layoutKey(lay.id)) g.setBuild(null); }
      this.id = 0;
    } else {
      const made = makeLayout(cells.map((c) => [c[0], c[1], c[2], c[3], c[4], clone(c[5])]));
      if (lay) {
        // значок, который игрок выбрал сам, остаётся; тот, что подобрался сам, — подбирается заново
        const auto = lay.icon === autoIcon(lay);
        lay.w = made.w; lay.h = made.h; lay.d = made.d; lay.cells = made.cells;
        if (auto) lay.icon = made.icon;
      } else {
        lay = p.addLayout(made);
        if (!lay) return false;
        this.id = lay.id;
        ui.laySel = lay.id;
      }
    }
    // макет в руке показывается по готовой раскладке: она устарела
    g.top._fit = g.top._turn = null;
    this.dirty = true;
    return true;
  }

  // Записать правки на диск (лист закрыли или закрыли меню).
  flush() {
    this.dropCarry();
    if (!this.dirty) return;
    this.dirty = false;
    this.ui.game.save();
  }

  // ------------------------------------------------------------------ действия

  // Щелчок по зоне листа ('ed:…'): arg — 'действие:что'. drag — это не щелчок, а протяжка с зажатой кнопкой.
  click(arg, drag = false) {
    const i = arg.indexOf(':'), act = i < 0 ? arg : arg.slice(0, i), v = i < 0 ? '' : arg.slice(i + 1), ui = this.ui;
    ui.note = '';
    const c = this.cells.get(this.sel) || null;
    switch (act) {
      case 'back':
        if (this.pick) this.pick = null; else { this.on = false; this.sim = null; this.flush(); }
        return true;
      case 'cell': { const [x, z] = v.split(',').map(Number); return this.cell(x, z, drag); }
      case 'tool': {
        const lock = MACHINES[v] ? ui.game.planLock(v) : null;
        if (lock) { ui.note = `${ITEMS[v].name} ${ui.game.lockText(lock)}`; return false; }
        this.dropCarry();
        this.sim = null;
        this.tool = v; this.sel = ''; this.last = null; this.multi.clear(); this.rect = null;
        // метке входа сначала выбирают предмет
        if (v === INPUT && !ITEMS[this.markItem]) { this.pick = { what: 'mark' }; this.pickPage = 0; }
        return true;
      }
      // ---- симуляция листа
      case 'sim': return this.sim ? (this.sim = null, true) : this.startSim();
      case 'simsel': {
        if (!this.sim || !this.cells.has(v)) return false;
        this.sel = v; this.level = this.cells.get(v)[1];
        return true;
      }
      case 'speed': if (!this.sim || !SPEEDS.includes(Number(v))) return false; this.sim.speed = Number(v); return true;
      // ---- несколько деталей сразу: выделенное рамкой (или одна выбранная)
      case 'alllv': this.allLv = !this.allLv; return true;
      case 'mdel': {
        const ks = this.group();
        if (!ks.length) return false;
        for (const k of ks) this.cells.delete(k);
        this.multi.clear(); this.sel = '';
        return this.commit();
      }
      case 'mcopy': {
        const ks = this.group();
        if (!ks.length) return false;
        this.clip = this.cut(ks);
        ui.note = `Copied ${plural(ks.length, 'piece')}: PASTE puts the copy where you point`;
        return true;
      }
      case 'mmove': {
        const ks = this.group();
        if (!ks.length) return false;
        // кусок снимается с листа в руку; пока его не поставили, макет не меняется (CANCEL вернёт на место)
        this.carry = { ...this.cut(ks), move: true, from: ks.map((k) => this.cells.get(k)) };
        for (const k of ks) this.cells.delete(k);
        this.multi.clear(); this.sel = ''; this.sim = null; this.rect = null;
        return true;
      }
      case 'paste':
        if (!this.clip) return false;
        this.dropCarry();
        this.carry = { ...clone(this.clip), move: false };
        this.multi.clear(); this.sel = ''; this.sim = null; this.rect = null;
        return true;
      case 'cancel': if (!this.carry) return false; this.dropCarry(); return true;
      // ---- метка входа: предмет выбирают и до того, как метка поставлена
      case 'pick':
        if (v !== 'mark') break;
        this.pick = { what: 'mark' }; this.pickPage = 0;
        return true;
      case 'add':
        if (this.pick?.what !== 'mark') break;
        this.pick = null;
        if (!ITEMS[v] || ITEMS[v].inst) return false;
        this.markItem = v;
        if (c && isMark(c[3])) { c[5] = { ...(c[5] || {}), item: v }; return this.commit(); }
        return true;
      case 'rate':
        if (!c || !isMark(c[3]) || !MARK_RATES.includes(Number(v))) return false;
        c[5] = { ...(c[5] || {}), rate: Number(v) };
        return this.commit();
      case 'level': this.level = clamp(this.level + Number(v), 0, LAYOUT.tall - 1); this.sel = ''; this.last = null; this.anchor = this.rect = null; return true;
      case 'zoom': {
        const cx = this.vx + this.n / 2, cz = this.vz + this.n / 2;
        this.n = VIEWS[clamp(VIEWS.indexOf(this.n) - Number(v), 0, VIEWS.length - 1)];
        this.center(cx, cz);
        return true;
      }
      case 'pan': {
        const s = this.n >> 1, [dx, dz] = { l: [-s, 0], r: [s, 0], u: [0, -s], d: [0, s] }[v] || [0, 0];
        this.vx = clamp(this.vx + dx, 0, F - this.n); this.vz = clamp(this.vz + dz, 0, F - this.n);
        return true;
      }
      case 'turn':
        // кусок в руке поворачивается целиком
        if (this.carry) { this.turnCarry(); return true; }
        // выбранную деталь — на четверть оборота; ничего не выбрано — поворачивается то, что поставят следующим
        if (c && hasDir(c[3])) { c[4] = TURN_CW[c[4]]; this.dir = c[4]; return this.commit(); }
        this.dir = TURN_CW[this.dir];
        return true;
      case 'del':
        if (!c) return false;
        this.cells.delete(this.sel); this.multi.delete(this.sel); this.sel = '';
        return this.commit();
      case 'page': this.pickPage += Number(v); return true;
    }
    if (!c || isMark(c[3])) return false;
    const kind = c[3], cfg = c[5] || {}, make = MACHINES[kind]?.make;
    const set = (patch) => { c[5] = tidyCfg({ ...cfg, ...patch }); return this.commit(); };
    switch (act) {
      case 'grp': {
        if (kind !== 'maker' || !MACHINES.maker.groups.some((q) => q.id === v)) return false;
        if (cfg.grp === v) return true;
        // рецепт в группе один (не считая тех, что по чертежам) — он и выбран (как Factory.setGroup)
        const one = make.filter((r) => r.grp === v && !r.src?.plan);
        return set({ grp: v, rec: one.length === 1 ? make.indexOf(one[0]) : -1 });
      }
      case 'rec': {
        const n = Number(v);
        if (n >= 0 && (!make?.[n] || (kind === 'maker' && make[n].grp !== cfg.grp))) return false;
        return set({ rec: n });
      }
      case 'keep': return FCFG.keep.includes(Number(v)) ? set({ keep: Number(v) }) : false;
      case 'bit': return FCFG.drills[kind] ? set({ keepBit: v === '1' }) : false;
      case 'grade': return kind === 'recycler' ? set({ maxG: clamp(Number(v) | 0, 0, 3) }) : false;
      case 'lim': {
        // предел ячеек сундука для автоматики: 0 — без предела
        if (!CHESTS.includes(kind) || kind === 'chest_sec') return false;
        const n = v === 'off' ? 0 : clamp((cfg.lim > 0 ? cfg.lim : CHEST_SLOTS) + Number(v), 1, CHEST_SLOTS);
        return set({ lim: n >= CHEST_SLOTS ? 0 : n });
      }
      case 'gmin': {
        // метка грейда у выхода разветвителя: по кругу — без метки, от хорошего, от отличного, от эпического
        if (kind !== 'splitter' || !ui.player.plans.has('sort')) return false;
        const s = Number(v), G = cfg.gmin ? [...cfg.gmin] : [0, 0, 0];
        G[s] = ((G[s] || 0) + 1) % 4;
        return set({ gmin: G });
      }
      case 'pick': {
        // выбрать предмет в список загрузчика ('only'), выхода разветвителя ('filt:выход') или в раздел сундука ('pin:раздел')
        const [what, side] = v.split(':');
        if (what === 'pin') {
          if (kind !== 'chest_sec') return false;
          this.pick = { what, side: clamp(Number(side) || 0, 0, CHEST_SEC.secs - 1) }; this.pickPage = 0;
          return true;
        }
        if (what === 'filt' ? kind !== 'splitter' || !ui.player.plans.has('sort') : kind !== 'loader') return false;
        const a = what === 'filt' ? cfg.filt?.[Number(side)] || [] : cfg.only || [];
        if (a.length >= (what === 'filt' ? FCFG.sideList : FCFG.onlyList)) { ui.note = `This list takes ${what === 'filt' ? FCFG.sideList : FCFG.onlyList} kinds at most`; return false; }
        this.pick = { what, side: Number(side) || 0 }; this.pickPage = 0;
        return true;
      }
      case 'add': {
        const q = this.pick;
        if (!q || !ITEMS[v]) return false;
        this.pick = null;
        if (q.what === 'pin') {
          // вид закреплён за одним разделом: из прежнего он уходит
          const pins = Array.from({ length: CHEST_SEC.secs }, (_, s) => (cfg.pins?.[s] && cfg.pins[s] !== v ? cfg.pins[s] : null));
          pins[q.side] = v;
          return set({ pins });
        }
        if (q.what === 'only') return (cfg.only || []).includes(v) ? true : set({ only: [...(cfg.only || []), v].slice(0, FCFG.onlyList) });
        const Fl = cfg.filt ? cfg.filt.map((a) => [...a]) : [[], [], []];
        if (!Fl[q.side].includes(v)) Fl[q.side] = [...Fl[q.side], v].slice(0, FCFG.sideList);
        return set({ filt: Fl });
      }
      case 'rm': {
        // убрать предмет из списка: 'only:предмет' или 'filt:выход:предмет'
        const [what, a, b] = v.split(':');
        if (what === 'pin') return cfg.pins ? set({ pins: cfg.pins.map((id, s) => (s === Number(a) ? null : id)) }) : false;
        if (what === 'only') return set({ only: (cfg.only || []).filter((id) => id !== a) });
        if (!cfg.filt) return false;
        return set({ filt: cfg.filt.map((l, s) => (s === Number(a) ? l.filter((id) => id !== b) : [...l])) });
      }
    }
    return false;
  }

  // Клетка (x, z) листа на текущем уровне: что с ней делает инструмент.
  cell(x, z, drag) {
    const ui = this.ui, L = this.level, k = key(x, L, z), c = this.cells.get(k), prev = this.last;
    // пока идёт симуляция, по листу только смотрят: любой инструмент работает как указка
    const t = this.sim ? 'point' : this.tool;
    this.last = [x, z];
    // кусок в руке (MOVE, PASTE): щелчок ставит его сюда
    if (this.carry) return drag ? false : this.putCarry(x, z);
    if (t === 'erase') {
      if (!c) return false;
      this.cells.delete(k);
      this.multi.delete(k);
      if (this.sel === k) this.sel = '';
      return this.commit();
    }
    if (t === 'point') {
      if (drag) {
        // протяжка указкой — рамка: всё, что в ней, выделено (на этом уровне или на всех)
        if (!this.anchor || this.sim) return false;
        // нажатие, начавшее протяжку, повернуло выбранную деталь — поворот берётся назад
        if (this.undo) { this.undo[4] = TURN_CCW[this.undo[4]]; this.undo = null; this.commit(); }
        const [ax, az] = this.anchor, r = this.rect = [Math.min(ax, x), Math.min(az, z), Math.max(ax, x), Math.max(az, z)];
        this.multi.clear(); this.sel = '';
        for (const q of this.cells.values()) if ((this.allLv || q[1] === L) && q[0] >= r[0] && q[0] <= r[2] && q[2] >= r[1] && q[2] <= r[3]) this.multi.add(key(q[0], q[1], q[2]));
        return true;
      }
      this.anchor = [x, z]; this.rect = null; this.undo = null;
      this.multi.clear();
      if (c) {
        // первый щелчок выбирает деталь, второй — поворачивает её
        if (this.sel === k && hasDir(c[3]) && !this.sim) { c[4] = TURN_CW[c[4]]; this.dir = c[4]; this.undo = c; return this.commit(); }
        this.sel = k;
        if (hasDir(c[3])) this.dir = c[4];
        return true;
      }
      this.sel = '';
      // под указкой пусто, но ниже что-то есть: подсказать, где оно
      let low = null;
      for (let y = L - 1; y >= 0 && !low; y--) low = this.cells.get(key(x, y, z));
      if (low) ui.note = `${kindItem(low[3]).name}: it is on level ${low[1] + 1} — step down to change it`;
      return !low;
    }
    this.multi.clear();
    if (drag) {
      // протяжкой кладут только ленты и блоки; лента сама смотрит туда, куда ведут
      if (t !== 'belt' && !isBlock(t)) return false;
      if (c && c[3] !== t) return false;
      if (t === 'belt' && prev && Math.abs(prev[0] - x) + Math.abs(prev[1] - z) === 1) {
        this.dir = dirOf(x - prev[0], z - prev[1]);
        const q = this.cells.get(key(prev[0], L, prev[1]));
        if (q && q[3] === 'belt') q[4] = this.dir;
      }
      if (c) { if (t !== 'belt') return false; c[4] = this.dir; this.sel = k; return this.commit(); }
    } else if (c) {
      // занятую клетку инструмент не перезаписывает: первый щелчок выбирает деталь, второй — поворачивает её
      if (this.sel === k && hasDir(c[3])) { c[4] = TURN_CW[c[4]]; this.dir = c[4]; return this.commit(); }
      this.sel = k;
      if (hasDir(c[3])) this.dir = c[4];
      return true;
    }
    const [n, nb, nm] = layoutCount([...this.cells.values()]);
    if (isMark(t)) {
      if (!ITEMS[this.markItem]) { this.pick = { what: 'mark' }; this.pickPage = 0; return true; }
      if (nm >= MARK_MAX) { ui.note = `A sheet holds ${MARK_MAX} input marks at most`; return false; }
    } else if (isBlock(t) ? nb >= LAYOUT.max : n >= LAYOUT.max) { ui.note = `A layout holds ${LAYOUT.max} ${isBlock(t) ? 'blocks' : 'pieces'} at most`; return false; }
    if (!this.id && ui.player.layouts.length >= LAYOUT.slots) { ui.note = `All ${LAYOUT.slots} layouts are taken: delete one first`; return false; }
    this.cells.set(k, [x, L, z, t, hasDir(t) ? this.dir : 0, isMark(t) ? { item: this.markItem, rate: 1 } : null]);
    this.sel = k;
    return this.commit();
  }

  // ------------------------------------------------------------------ несколько деталей: кусок в руке

  // С чем работают REMOVE, COPY и MOVE: выделенное рамкой, а если рамки не было — одна выбранная деталь.
  group() { return this.multi.size ? [...this.multi].filter((k) => this.cells.has(k)) : this.cells.has(this.sel) ? [this.sel] : []; }

  // Копия клеток ks, отсчитанная от их общего угла: { cells, w, d, h }.
  cut(ks) {
    const cs = ks.map((k) => this.cells.get(k));
    const x0 = Math.min(...cs.map((c) => c[0])), y0 = Math.min(...cs.map((c) => c[1])), z0 = Math.min(...cs.map((c) => c[2]));
    return { cells: cs.map((c) => [c[0] - x0, c[1] - y0, c[2] - z0, c[3], c[4], clone(c[5])]),
      w: Math.max(...cs.map((c) => c[0])) - x0 + 1, h: Math.max(...cs.map((c) => c[1])) - y0 + 1, d: Math.max(...cs.map((c) => c[2])) - z0 + 1 };
  }

  // Кусок в руке — на четверть оборота по часовой стрелке (как turnCells в layout.js).
  turnCarry() {
    const q = this.carry, D = q.d;
    q.cells = q.cells.map((c) => [D - 1 - c[2], c[1], c[0], c[3], hasDir(c[3]) ? TURN_CW[c[4]] : c[4], c[5]]);
    q.d = q.w; q.w = D;
  }

  // Куда ляжет кусок, если показать на клетку (x, z): середина куска — на ней, его низ — на уровне, что на виду.
  carryAt(x, z) {
    const q = this.carry, ox = x - ((q.w - 1) >> 1), oz = z - ((q.d - 1) >> 1), L = this.level;
    return q.cells.map((c) => [c[0] + ox, c[1] + L, c[2] + oz, c[3], c[4], c[5]]);
  }

  // Что мешает поставить кусок в клетку (x, z): '' — ничего.
  dropLock(x, z) {
    const at = this.carryAt(x, z);
    if (at.some((c) => c[0] < 0 || c[2] < 0 || c[0] >= F || c[2] >= F)) return 'It does not fit on the sheet here';
    if (at.some((c) => c[1] >= LAYOUT.tall)) return `It is too tall for this level: a layout has ${LAYOUT.tall} levels`;
    if (at.some((c) => this.cells.has(key(c[0], c[1], c[2])))) return 'Something stands in the way here';
    const [n, nb, nm] = layoutCount([...this.cells.values()]), [an, ab, am] = layoutCount(at);
    if (n + an > LAYOUT.max || nb + ab > LAYOUT.max) return `A layout holds ${LAYOUT.max} pieces at most`;
    if (nm + am > MARK_MAX) return `A sheet holds ${MARK_MAX} input marks at most`;
    return '';
  }

  // Поставить кусок из руки. Перенос на этом кончается; копию можно ставить ещё и ещё (DONE — хватит).
  putCarry(x, z) {
    const ui = this.ui, q = this.carry, no = this.dropLock(x, z);
    if (no) { ui.note = no; return false; }
    if (!this.id && ui.player.layouts.length >= LAYOUT.slots) { ui.note = `All ${LAYOUT.slots} layouts are taken: delete one first`; return false; }
    const at = this.carryAt(x, z);
    for (const c of at) this.cells.set(key(c[0], c[1], c[2]), [c[0], c[1], c[2], c[3], c[4], clone(c[5])]);
    if (q.move) { this.carry = null; this.multi = new Set(at.map((c) => key(c[0], c[1], c[2]))); if (this.multi.size === 1) { this.sel = [...this.multi][0]; this.multi.clear(); } }
    return this.commit();
  }

  // Бросить кусок, не ставя: перенесённое возвращается туда, откуда взято.
  dropCarry() {
    const q = this.carry;
    if (!q) return;
    this.carry = null;
    if (q.move) for (const c of q.from) this.cells.set(key(c[0], c[1], c[2]), c);
  }

  // Указатель перешёл на другую клетку поля ('x,z' или '' — ушёл с поля): кусок в руке переезжает за ним.
  // Меню при этом не перерисовывается — кусок лежит поверх поля своей плоскостью (ghost).
  hoverCell(arg) {
    const h = arg ? arg.split(',').map(Number) : null, o = this.hov;
    if (h ? o && o[0] === h[0] && o[1] === h[1] : !o) return;
    this.hov = h;
    if (this.carry) this.ghost();
  }

  // Кусок в руке — там, куда показывают: зелёный — щелчок поставит его сюда, красный — не встанет. Картинка
  // куска рисуется один раз (и заново — когда его повернули или сменили масштаб), дальше её только двигают.
  ghost() {
    const ui = this.ui, q = this.carry, h = this.hov;
    if (!q || !h || this.pick) { ui.ghost.visible = false; return; }
    const n = this.n, cs = FS / n;
    if (!this.gh || this.gh.cells !== q.cells || this.gh.n !== n) {
      // большой кусок рисуется мельче: холст не шире 1024 точек
      const gs = Math.max(8, Math.min(cs, Math.floor(1024 / Math.max(q.w, q.d))));
      const pair = [0, 1].map((ok) => {
        const cv = document.createElement('canvas');
        cv.width = Math.ceil(q.w * gs); cv.height = Math.ceil(q.d * gs);
        const ctx = this.gctx = cv.getContext('2d');
        for (const c of q.cells) {
          const px = c[0] * gs, py = c[2] * gs;
          // низ куска — на уровне, что на виду; то, что выше, — рамкой
          if (c[1] === 0) this.drawCell(c, px, py, gs, 0.9, ok ? 'rgba(30,110,84,0.9)' : 'rgba(150,40,34,0.9)');
          else { rr(ctx, px + 3, py + 3, gs - 6, gs - 6, gs * 0.14); ctx.lineWidth = 2; ctx.strokeStyle = ok ? 'rgba(125,255,176,0.6)' : 'rgba(255,120,110,0.7)'; ctx.stroke(); }
        }
        this.gctx = null;
        return cv;
      });
      ui.ghostSet(pair[0], pair[1]);
      this.gh = { cells: q.cells, n };
    }
    // где кусок на поле (в клетках вида) и какая его часть видна
    const ox = h[0] - ((q.w - 1) >> 1) - this.vx, oz = h[1] - ((q.d - 1) >> 1) - this.vz;
    const x0 = Math.max(0, ox), z0 = Math.max(0, oz), x1 = Math.min(n, ox + q.w), z1 = Math.min(n, oz + q.d);
    if (x1 <= x0 || z1 <= z0) { ui.ghost.visible = false; return; }
    ui.ghostPlace(!this.dropLock(h[0], h[1]), FX + x0 * cs, FY + z0 * cs, (x1 - x0) * cs, (z1 - z0) * cs, (x0 - ox) / q.w, (z0 - oz) / q.d, (x1 - ox) / q.w, (z1 - oz) / q.d);
  }

  // ------------------------------------------------------------------ сдвиг поля стиком

  // dx, dz — отклонение стика (−1..1), dt — секунд. Поле едет плавно по счёту, а перерисовывается шагами:
  // не чаще восьми раз в секунду и сразу на столько клеток, сколько набежало. true — вид сдвинулся.
  pan(dx, dz, dt) {
    if (!dx && !dz) { this.px = this.pz = 0; this.pt = 1; return false; }
    const v = this.n * 0.9;
    this.px += dx * v * dt; this.pz += dz * v * dt; this.pt += dt;
    if (this.pt < 0.12) return false;
    const sx = Math.trunc(this.px), sz = Math.trunc(this.pz);
    if (!sx && !sz) return false;
    this.pt = 0; this.px -= sx; this.pz -= sz;
    const vx = clamp(this.vx + sx, 0, F - this.n), vz = clamp(this.vz + sz, 0, F - this.n);
    if (vx === this.vx && vz === this.vz) { this.px = this.pz = 0; return false; }
    this.vx = vx; this.vz = vz;
    return true;
  }

  // ------------------------------------------------------------------ сдвиг поля рукой

  // Лист берут хватом и тащат, как карту: клетка, что была под лучом в момент хвата, остаётся под ним.
  // (px, py) — точка холста меню. grab: true — луч попал в поле, лист взят.
  grab(px, py) {
    if (px < FX || px > FX + FS || py < FY || py > FY + FS) { this.held = null; return false; }
    const cs = FS / this.n;
    this.held = [this.vx + (px - FX) / cs, this.vz + (py - FY) / cs];
    return true;
  }
  // Луч ушёл в (px, py): true — вид сдвинулся (поле надо перерисовать).
  drag(px, py) {
    if (!this.held) return false;
    const cs = FS / this.n;
    const vx = clamp(Math.round(this.held[0] - (px - FX) / cs), 0, F - this.n), vz = clamp(Math.round(this.held[1] - (py - FY) / cs), 0, F - this.n);
    if (vx === this.vx && vz === this.vz) return false;
    this.vx = vx; this.vz = vz;
    return true;
  }
  drop() { this.held = null; }

  // ------------------------------------------------------------------ симуляция листа

  // Завод из клеток листа: машины с их настройками, сундуки, метки входа. Мира под ним нет: буры не бурят
  // (руда зависит от места), турелям не в кого стрелять. Котлам и генераторам топливо не нужно; если на листе
  // нет ни одного источника, питание есть у всех — лист считают частью завода, где оно уже есть.
  startSim() {
    const ui = this.ui, cells = [...this.cells.values()];
    this.dropCarry();
    if (!cells.some((c) => MACHINES[c[3]])) { ui.note = 'Nothing to run yet: put machines or conveyors on the sheet'; return false; }
    const chests = new Map(), marks = [], src = [];
    const f = new Factory({ chest: (x, y, z) => chests.get(key(x, y, z)) || null, findOre: () => [], dig: () => true });
    for (const [x, y, z, kind, d, cfg] of cells) {
      if (isMark(kind)) { if (ITEMS[cfg?.item]) marks.push({ kind: INPUT, x, y, z, d, id: cfg.item, every: 1 / (MARK_RATES.includes(cfg.rate) ? cfg.rate : 1), t: 0, n: 0, due: 0, wait: 0 }); }
      else if (MACHINES[kind]) { const e = f.add(kind, x, y, z, d, null); f.setCfg(e, cfg); e._n = e._w = 0; if (FCFG.sources[kind]) src.push(e); }
      else if (CHESTS.includes(kind)) {
        const c = { kind: 'chest', x, y, z, items: [], gear: [] };
        if (kind === 'chest_sec') { c.sec = true; if (cfg?.pins?.some(Boolean)) c.pins = cfg.pins.slice(0, CHEST_SEC.secs).map((id) => (ITEMS[id] ? id : null)); }
        else if (cfg?.lim > 0) c.lim = cfg.lim | 0;
        chests.set(key(x, y, z), c);
      }
    }
    if (!src.length) f.power = () => true;
    this.sim = { f, chests, marks, src, t: 0, acc: 0, speed: SPEEDS[1], redraw: 0 };
    this.multi.clear(); this.rect = null;
    ui.note = marks.length ? '' : 'No input marks on the sheet: nothing comes in, only what machines make from nothing moves';
    return true;
  }

  simStep() {
    const s = this.sim, f = s.f;
    s.t += STEP;
    // метки входа: по штуке раз в свой срок, если следующая клетка берёт
    for (const m of s.marks) {
      m.t += STEP;
      if (m.t < m.every) continue;
      const [dx, dz] = DIRS[m.d], t = f.at(m.x + dx, m.y, m.z + dz);
      m.due++;
      if (t && f.accepts(t, m.id, null, m)) { f.insert(t, m.id, null, m); m.t -= m.every; m.n++; } else { m.t = m.every; m.wait++; }
    }
    // топливо источникам не считается
    for (const e of s.src) { const id = e.kind === 'generator' ? FCFG.sources.generator.only : 'coal'; if (!(e.in[id] > 4)) e.in[id] = 16; }
    f.step();
    for (const e of f.ents.values()) if (e._n !== undefined) { e._n++; if (e.st === 'work') e._w++; }
  }

  // Кадр (его зовёт меню, пока лист открыт): симуляция идёт в speed раз быстрее жизни. true — пора перерисовать.
  tick(dt) {
    const s = this.sim;
    if (!s) return false;
    s.acc += dt * s.speed;
    let k = 0;
    for (; s.acc >= STEP && k < 16; k++) { s.acc -= STEP; this.simStep(); }
    if (s.acc > STEP) s.acc = 0;
    if ((s.redraw -= dt) > 0) return false;
    s.redraw = 0.4;
    return true;
  }

  // Строка о том, чем деталь занята в симуляции.
  simStatus(e) {
    if (FCFG.drills[e.kind]) return 'Not simulated: what a drill gives depends on the ground. Put an input mark for its ore';
    if (e.kind === 'turret') return 'Not simulated: it has nothing to shoot at';
    if (FCFG.sources[e.kind]) return `Powers ${e.last || 0} machines — fuel is not counted here`;
    if (e.st === 'nopower') return `No power: no boiler, generator or linked pylon of this sheet within ${FCFG.boilerRange} blocks`;
    return this.sim.f.status(e);
  }

  // ------------------------------------------------------------------ рисование

  // Значок предмета размером px, нарисованный один раз: поле на сотни клеток перерисовывается при каждой правке.
  sprite(id, px) {
    const k = `${id}|${px}`;
    let s = this.sprites.get(k);
    if (!s) {
      s = document.createElement('canvas');
      s.width = s.height = px;
      if (kindItem(id)) drawIcon(s.getContext('2d'), kindItem(id), 0, 0, px);
      this.sprites.set(k, s);
    }
    return s;
  }

  draw() {
    const ui = this.ui;
    if (this.id && !ui.player.layoutOf(this.id)) this.id = 0;
    if (this.sel && !this.cells.has(this.sel)) this.sel = '';
    for (const k of this.multi) if (!this.cells.has(k)) this.multi.delete(k);
    if (this.pick && (this.pick.what === 'mark' || this.cells.has(this.sel))) { this.drawPick(); return; }
    this.pick = null;
    this.drawField();
    if (this.sim) this.drawSim(); else this.drawSide();
  }

  drawField() {
    const ui = this.ui, { ctx } = ui.p, n = this.n, cs = FS / n, L = this.level;
    rr(ctx, FX - 5, FY - 5, FS + 10, FS + 10, 10);
    ctx.fillStyle = 'rgba(5,12,24,0.96)';
    ctx.fill();
    // клетки: каждая четвёртая линия листа ярче — по ним считают расстояния
    for (const bold of [false, true]) {
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        if (((this.vx + i) % 4 === 0) === bold) { const x = Math.round(FX + i * cs) + 0.5; ctx.moveTo(x, FY); ctx.lineTo(x, FY + FS); }
        if (((this.vz + i) % 4 === 0) === bold) { const y = Math.round(FY + i * cs) + 0.5; ctx.moveTo(FX, y); ctx.lineTo(FX + FS, y); }
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = bold ? 'rgba(120,200,255,0.34)' : 'rgba(120,200,255,0.13)';
      ctx.stroke();
    }
    // что стоит в каждой видимой клетке: на этом уровне, ближайшее ниже и есть ли что-то выше
    const cols = new Map(), more = [false, false, false, false];
    for (const c of this.cells.values()) {
      const x = c[0] - this.vx, z = c[2] - this.vz;
      if (x < 0 || z < 0 || x >= n || z >= n) { if (x < 0) more[0] = true; else if (x >= n) more[1] = true; if (z < 0) more[2] = true; else if (z >= n) more[3] = true; continue; }
      const k = x + z * n;
      let o = cols.get(k);
      if (!o) cols.set(k, (o = { cur: null, low: null, up: false }));
      if (c[1] === L) o.cur = c; else if (c[1] > L) o.up = true; else if (!o.low || c[1] > o.low[1]) o.low = c;
    }
    for (const [k, o] of cols) {
      const x = k % n, px = FX + x * cs, py = FY + ((k - x) / n) * cs;
      if (o.cur) this.drawCell(o.cur, px, py, cs, 1); else if (o.low) this.drawCell(o.low, px, py, cs, 0.3);
      if (o.up) {
        // выше этой клетки что-то стоит: уголок
        ctx.beginPath(); ctx.moveTo(px + 2, py + 2); ctx.lineTo(px + cs * 0.34, py + 2); ctx.lineTo(px + 2, py + cs * 0.34); ctx.closePath();
        ctx.fillStyle = 'rgba(143,232,255,0.9)'; ctx.fill();
      }
    }
    const inView = (x, z) => x >= this.vx && z >= this.vz && x < this.vx + n && z < this.vz + n;
    if (this.sim) this.drawSimField(cs, L, inView);
    const s = this.cells.get(this.sel);
    if (s && s[1] === L && inView(s[0], s[2])) {
      rr(ctx, FX + (s[0] - this.vx) * cs + 1.5, FY + (s[2] - this.vz) * cs + 1.5, cs - 3, cs - 3, cs * 0.14);
      ctx.lineWidth = 3; ctx.strokeStyle = '#7dffb0'; ctx.stroke();
    }
    // выделенное рамкой — и сама рамка
    for (const k of this.multi) {
      const c = this.cells.get(k);
      if (!c || c[1] !== L || !inView(c[0], c[2])) continue;
      rr(ctx, FX + (c[0] - this.vx) * cs + 1.5, FY + (c[2] - this.vz) * cs + 1.5, cs - 3, cs - 3, cs * 0.14);
      ctx.fillStyle = 'rgba(125,255,176,0.2)'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = '#7dffb0'; ctx.stroke();
    }
    if (this.rect) {
      const r = this.rect, x0 = clamp(r[0] - this.vx, 0, n), z0 = clamp(r[1] - this.vz, 0, n), x1 = clamp(r[2] + 1 - this.vx, 0, n), z1 = clamp(r[3] + 1 - this.vz, 0, n);
      if (x1 > x0 && z1 > z0) {
        ctx.setLineDash([10, 7]);
        ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(125,255,176,0.9)';
        ctx.strokeRect(FX + x0 * cs + 1, FY + z0 * cs + 1, (x1 - x0) * cs - 2, (z1 - z0) * cs - 2);
        ctx.setLineDash([]);
      }
    }
    // кусок в руке: там, куда показывают (отдельной плоскостью поверх поля — см. ghost)
    this.ghost();
    // за краем видимого есть ещё детали: стрелки у краёв поля
    const mid = FS / 2, a = 13;
    ctx.fillStyle = '#ffd24a';
    [[FX + 2, FY + mid, 1, 0], [FX + FS - 2, FY + mid, -1, 0], [FX + mid, FY + 2, 0, 1], [FX + mid, FY + FS - 2, 0, -1]].forEach(([x, y, ix, iy], i) => {
      if (!more[i]) return;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + ix * a - iy * a, y + iy * a + ix * a); ctx.lineTo(x + ix * a + iy * a, y + iy * a - ix * a); ctx.closePath(); ctx.fill();
    });
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) ui.zone(FX + x * cs, FY + z * cs, cs, cs, `ed:cell:${x + this.vx},${z + this.vz}`);
  }

  // Клетка поля: значок детали, в углу — что она делает, у края — куда выдаёт. alpha < 1 — деталь с нижнего уровня;
  // tint — цвет подложки (кусок в руке). Метка входа — значок её предмета в пунктирной рамке.
  drawCell(c, px, py, cs, alpha, tint = null) {
    const ctx = this.gctx || this.ui.p.ctx, kind = c[3], mark = isMark(kind);
    if (alpha === 1 || tint) {
      rr(ctx, px + 1.5, py + 1.5, cs - 3, cs - 3, cs * 0.14);
      ctx.fillStyle = tint || (mark ? 'rgba(16,58,44,0.96)' : isBlock(kind) ? 'rgba(74,66,48,0.92)' : 'rgba(24,44,76,0.96)');
      ctx.fill();
    }
    ctx.globalAlpha = alpha;
    if (mark) {
      rr(ctx, px + 3, py + 3, cs - 6, cs - 6, cs * 0.14);
      ctx.setLineDash([cs * 0.14, cs * 0.1]); ctx.lineWidth = Math.max(1.5, cs * 0.04); ctx.strokeStyle = '#7dffb0'; ctx.stroke(); ctx.setLineDash([]);
    }
    const is = Math.round(cs * (mark ? 0.62 : 0.84)), what = mark ? (ITEMS[c[5]?.item] ? c[5].item : INPUT) : kind;
    ctx.drawImage(this.sprite(what, is), Math.round(px + (cs - is) / 2), Math.round(py + (cs - is) / 2));
    const out = recipeOut(kind, c[5]);
    if (out) {
      const bs = Math.round(cs * 0.48), bx = px + cs - bs - 1, by = py + cs - bs - 1;
      rr(ctx, bx, by, bs, bs, bs * 0.25);
      ctx.fillStyle = 'rgba(4,10,20,0.9)'; ctx.fill();
      ctx.drawImage(this.sprite(out, bs), Math.round(bx), Math.round(by));
    }
    if (hasDir(kind)) {
      const [dx, dz] = DIRS[c[4]], a = cs * (mark ? 0.22 : 0.16), cx = px + cs / 2 + dx * (cs / 2 - a - 1), cy = py + cs / 2 + dz * (cs / 2 - a - 1);
      ctx.beginPath();
      ctx.moveTo(cx + dx * a, cy + dz * a);
      ctx.lineTo(cx - dx * a * 0.5 - dz * a, cy - dz * a * 0.5 + dx * a);
      ctx.lineTo(cx - dx * a * 0.5 + dz * a, cy - dz * a * 0.5 - dx * a);
      ctx.closePath();
      ctx.fillStyle = mark ? '#7dffb0' : '#ffd24a'; ctx.fill();
      ctx.lineWidth = Math.max(1, cs * 0.03); ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Симуляция на поле: груз на лентах, лампа у каждой машины (зелёная — работает, жёлтая — ждёт или полна,
  // красная — стоит), сколько она сделала, сколько лежит в сундуке и сколько подала метка.
  drawSimField(cs, L, inView) {
    const { ctx } = this.ui.p, s = this.sim, fs = Math.max(11, Math.round(cs * 0.27));
    const num = (str, px, py, color) => {
      ctx.font = `800 ${fs}px ${FONT}`; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.9)'; ctx.strokeText(str, px + cs - 3, py + 2);
      ctx.fillStyle = color; ctx.fillText(str, px + cs - 3, py + 2);
    };
    for (const e of s.f.ents.values()) {
      if (e.y !== L || !inView(e.x, e.z)) continue;
      const px = FX + (e.x - this.vx) * cs, py = FY + (e.z - this.vz) * cs;
      if (e.items?.length) {
        const is = Math.round(cs * 0.44), [dx, dz] = e.kind === 'belt' ? DIRS[e.d] : [0, 0];
        e.items.forEach((it, i) => {
          const q = e.kind === 'belt' ? it.p - 0.5 : 0, o = e.kind === 'belt' ? 0 : (i - (e.items.length - 1) / 2) * cs * 0.2;
          ctx.drawImage(this.sprite(it.id, is), Math.round(px + cs / 2 + dx * q * cs + o - is / 2), Math.round(py + cs / 2 + dz * q * cs - is / 2));
        });
      }
      if (e._n === undefined || e.kind === 'belt' || e.kind === 'lift' || e.kind === 'loader' || e.kind === 'splitter') continue;
      const st = e.st, r = Math.max(4, cs * 0.12);
      ctx.beginPath(); ctx.arc(px + r + 3, py + r + 3, r, 0, 6.2832);
      ctx.fillStyle = st === 'work' ? '#19c97a' : st === 'wait' || st === 'full' || st === 'stock' ? '#ffd24a' : '#ff5a4a';
      ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.stroke();
      if (e.made) num(String(e.made), px, py, '#9ff0c0');
    }
    for (const c of s.chests.values()) {
      if (c.y !== L || !inView(c.x, c.z)) continue;
      const n = c.items.reduce((a, o) => a + o[1], 0) + c.gear.length;
      if (n) num(String(n), FX + (c.x - this.vx) * cs, FY + (c.z - this.vz) * cs, '#ffffff');
    }
    for (const m of s.marks) if (m.y === L && inView(m.x, m.z)) num(String(m.n), FX + (m.x - this.vx) * cs, FY + (m.z - this.vz) * cs, m.due && m.wait / m.due > 0.5 ? '#ffd24a' : '#9ff0c0');
  }

  // Правая колонка: палитра, уровень, масштаб, сдвиг и то, что выбрано.
  drawSide() {
    const ui = this.ui, g = ui.game, L = this.level;
    const [np, nb] = layoutCount([...this.cells.values()]);
    ui.button(RX, 104, 136, 50, 'ed:back', '◀ BACK', { size: 22 });
    ui.text(this.id ? `LAYOUT ${this.id} — SHEET` : 'NEW LAYOUT — SHEET', RX + 152, 128, 26, '#ffffff', 'left', 460, 800);
    ui.text(np + nb ? `${plural(np, 'piece')}${nb ? ` + ${plural(nb, 'block')}` : ''} · drawing is free: parts are spent when it is built` : 'Empty: it joins your layouts with the first piece', RX + 152, 152, 19, np + nb ? '#9ff0c0' : SOFT, 'left', 460, 600);
    // симуляция листа: как он заработает, если его построить
    ui.button(RX + RW - 160, 104, 160, 50, 'ed:sim', '▶ RUN', { go: np > 0, off: !np, size: 24 });

    const S = 57, P = S + GAP, py = 192;
    ui.text('TOOLS AND PIECES — pick one, then click cells of the sheet', RX, py - 10, 20, HEAD, 'left', RW, 800);
    [POINT, ERASE, MARK, ...PIECES.map((k) => ITEMS[k])].forEach((it, i) => {
      const x = RX + (i % 12) * P, y = py + Math.floor(i / 12) * P, lock = MACHINES[it.id] ? g.planLock(it.id) : null;
      ui.tile(x, y, S, it, { sel: this.tool === it.id, dim: !!lock, tag: g.lockTag(lock) });
      ui.zone(x, y, S, S, `ed:tool:${it.id}`);
    });
    SUPPORTS.slice(0, 12).forEach((id, i) => {
      const x = RX + i * P, y = py + 2 * P;
      ui.tile(x, y, S, ITEMS[id], { sel: this.tool === id });
      ui.zone(x, y, S, S, `ed:tool:${id}`);
    });

    const vy = py + 3 * P + 6, B = 50;
    this.drawView(vy);
    const y = vy + B + 14, c = this.cells.get(this.sel);
    if (this.carry) this.drawCarry(y); else if (this.multi.size) this.drawMulti(y); else if (c && isMark(c[3])) this.drawMark(c, y); else if (c) this.drawSel(c, y); else this.drawTool(y);
  }

  // Ряд вида: уровень, масштаб и сдвиг поля.
  drawView(vy) {
    const ui = this.ui, L = this.level, B = 50, zi = VIEWS.indexOf(this.n);
    ui.text('LEVEL', RX, vy + 33, 20, HEAD, 'left', 70, 800);
    ui.button(RX + 72, vy, B, B, 'ed:level:-1', '▼', { off: L <= 0, size: 24 });
    ui.text(`${L + 1} / ${LAYOUT.tall}`, RX + 72 + B + 46, vy + 35, 26, '#ffffff', 'center', 88, 800);
    ui.button(RX + 72 + B + 92, vy, B, B, 'ed:level:1', '▲', { off: L >= LAYOUT.tall - 1, size: 24 });
    ui.text('ZOOM', RX + 290, vy + 33, 20, HEAD, 'left', 62, 800);
    ui.button(RX + 354, vy, B, B, 'ed:zoom:-1', '−', { off: zi >= VIEWS.length - 1, size: 30 });
    ui.button(RX + 410, vy, B, B, 'ed:zoom:1', '+', { off: zi <= 0, size: 30 });
    ui.text('MOVE', RX + 486, vy + 33, 20, HEAD, 'left', 62, 800);
    [['l', '◀', this.vx <= 0], ['u', '▲', this.vz <= 0], ['d', '▼', this.vz >= F - this.n], ['r', '▶', this.vx >= F - this.n]]
      .forEach(([id, label, off], i) => ui.button(RX + 552 + i * 56, vy, B, B, `ed:pan:${id}`, label, { off, size: 24 }));
  }

  // Шапка выбранного: значок, имя и кнопки — повернуть, скопировать, перенести, убрать.
  selHead(it, sub, y, turn) {
    const ui = this.ui;
    ui.tile(RX, y, 60, it, { sel: true });
    ui.text(it.name, RX + 74, y + 28, 26, '#ffffff', 'left', 216, 800);
    ui.text(sub, RX + 74, y + 54, 17, SOFT, 'left', 216, 600);
    if (turn) ui.button(RX + 298, y + 4, 130, 52, 'ed:turn', `TURN ${turn}`, { size: 21 });
    ui.button(RX + 436, y + 4, 106, 52, 'ed:mcopy', 'COPY', { size: 21 });
    ui.button(RX + 550, y + 4, 106, 52, 'ed:mmove', 'MOVE', { size: 21 });
    ui.button(RX + 664, y + 4, 122, 52, 'ed:del', 'REMOVE', { warn: true, size: 21 });
  }

  // Выделено рамкой несколько деталей: что с ними сделать разом.
  drawMulti(y) {
    const ui = this.ui, ks = this.group(), here = ks.filter((k) => this.cells.get(k)[1] === this.level).length;
    ui.text(`${plural(ks.length, 'piece')} selected`, RX, y + 30, 30, '#7dffb0', 'left', 420, 800);
    ui.text(ks.length > here ? `${here} on this level, ${ks.length - here} on other levels` : 'all on this level', RX, y + 58, 20, SOFT, 'left', 420, 600);
    ui.button(RX + 436, y + 4, 350, 52, 'ed:alllv', this.allLv ? 'THE FRAME TAKES ALL LEVELS' : 'THE FRAME TAKES THIS LEVEL', { on: this.allLv, size: 20 });
    y += 84;
    ui.button(RX, y, 186, 62, 'ed:mmove', 'MOVE', { size: 26 });
    ui.button(RX + 198, y, 186, 62, 'ed:mcopy', 'COPY', { size: 26 });
    ui.button(RX + 396, y, 186, 62, 'ed:paste', 'PASTE', { off: !this.clip, size: 26 });
    ui.button(RX + 594, y, 192, 62, 'ed:mdel', 'REMOVE ALL', { warn: true, size: 24 });
    y += 96;
    ui.wrap('MOVE lifts the pieces off the sheet: point at the new place and click — they keep their settings. COPY remembers them; PASTE puts copies down, as many times as you click. While a piece is carried, TURN (or the turn button) turns it whole. A click on the sheet with the pointer drops the selection; hold and drag to frame another.', RX, y, 21, SOFT, RW, 28);
  }

  // Кусок в руке: его ставят щелчком по полю.
  drawCarry(y) {
    const ui = this.ui, q = this.carry, n = q.cells.length;
    ui.text(q.move ? `MOVING ${plural(n, 'piece')}` : `PASTING ${plural(n, 'piece')}`, RX, y + 30, 30, '#7dffb0', 'left', 420, 800);
    ui.text(`${q.w} × ${q.d}${q.h > 1 ? `, ${q.h} levels high` : ''} — its bottom goes on level ${this.level + 1}`, RX, y + 58, 20, SOFT, 'left', 420, 600);
    ui.button(RX + 436, y + 4, 168, 52, 'ed:turn', 'TURN ⟳', { size: 22 });
    ui.button(RX + 612, y + 4, 174, 52, 'ed:cancel', q.move ? 'CANCEL' : 'DONE', { warn: q.move, go: !q.move, size: 22 });
    y += 96;
    ui.wrap(q.move ? 'Point at the sheet: the pieces follow. Green — a click puts them there; red — something is in the way or the sheet ends. CANCEL puts them back where they were. LEVEL, ZOOM and MOVE of the view work as usual.' : 'Point at the sheet and click: a copy is put there, settings and all. Click again elsewhere for one more; DONE when you have enough. Red — something is in the way or the sheet ends.', RX, y, 21, SOFT, RW, 28);
  }

  // Выбрана метка входа: что приходит и как часто.
  drawMark(c, y) {
    const ui = this.ui, cfg = c[5] || {}, it = ITEMS[cfg.item];
    this.selHead(MARK, 'Not built: a note for you', y, ARROW[c[4]]);
    y += 84;
    ui.text('COMES IN HERE — click to change', RX, y, 20, HEAD, 'left', RW, 800);
    ui.tile(RX, y + 10, 78, it || null, { sel: true });
    ui.zone(RX, y + 10, 78, 78, 'ed:pick:mark');
    ui.text(it ? it.name : 'Nothing chosen', RX + 92, y + 46, 28, '#ffffff', 'left', 400, 800);
    ui.text(`moves ${ARROW[c[4]]} on the sheet, into the piece next to it`, RX + 92, y + 74, 20, SOFT, 'left', 520, 600);
    y += 124;
    ui.text('IN THE SIMULATION IT GIVES', RX, y, 20, HEAD, 'left', RW, 800);
    MARK_RATES.forEach((r, i) => ui.button(RX + i * 150, y + 10, 142, 50, `ed:rate:${r}`, r < 1 ? `1 in ${1 / r} s` : `${r} a second`, { on: (cfg.rate || 1) === r, size: 20 }));
    y += 96;
    ui.wrap('An input mark is not a machine: it costs no parts. When you hold the finished layout, its hologram shows this icon and arrow, large — what has to be brought there — and after the layout is built the mark stays there as a sign that takes no room: build anything on it; a pickaxe or the dismantler removes it. RUN feeds the material from it, so the sheet can be tried before anything is built.', RX, y, 21, SOFT, RW, 28);
  }

  // ---- симуляция идёт: вместо палитры — что происходит на листе
  drawSim() {
    const ui = this.ui, s = this.sim;
    ui.button(RX, 104, 136, 50, 'ed:back', '◀ BACK', { size: 22 });
    ui.text(this.id ? `LAYOUT ${this.id} — SIMULATION` : 'SIMULATION', RX + 152, 128, 26, '#7dffb0', 'left', 460, 800);
    ui.text(`${mmss(s.t)} of factory time · any change of the sheet stops it`, RX + 152, 152, 19, SOFT, 'left', 460, 600);
    ui.button(RX + RW - 160, 104, 160, 50, 'ed:sim', '■ STOP', { warn: true, size: 24 });
    ui.text('SPEED', RX, 203, 20, HEAD, 'left', 80, 800);
    SPEEDS.forEach((v, i) => ui.button(RX + 84 + i * 92, 170, 84, 50, `ed:speed:${v}`, `×${v}`, { on: s.speed === v, size: 24 }));
    ui.text(s.src.length ? `Power: ${plural(s.src.length, 'source')} on the sheet, fuel not counted` : 'Power: taken as given — no boiler on the sheet', RX + 372, 203, 20, s.src.length ? '#9fd8ff' : '#ffd24a', 'left', RW - 372, 600);
    this.drawView(234);
    const c = this.cells.get(this.sel);
    if (c) this.drawSimSel(c, 300); else this.drawSimSum(300);
  }

  // Плитки с числами в ряд; возвращает y под рядом. list: [[предмет, число, пометка]…].
  simTiles(title, list, y, none) {
    const ui = this.ui, S = 62, per = Math.floor((RW + GAP) / (S + GAP));
    ui.text(title, RX, y, 20, HEAD, 'left', RW, 800);
    if (!list.length) { ui.text(none, RX, y + 32, 21, SOFT, 'left', RW, 600); return y + 58; }
    list.slice(0, per * 2).forEach(([id, n, tag], i) => ui.tile(RX + (i % per) * (S + GAP), y + 10 + Math.floor(i / per) * (S + GAP), S, ITEMS[id], { count: n, cf: 0.3, tag: tag || '', tagColor: '#ffd24a' }));
    return y + 10 + Math.ceil(Math.min(list.length, per * 2) / per) * (S + GAP) + 22;
  }

  // Ничего не выбрано: что пришло, что накопилось и кто простаивает.
  drawSimSum(y) {
    const ui = this.ui, s = this.sim, sum = (m, id, n) => m.set(id, (m.get(id) || 0) + n);
    const fed = new Map(), stuck = new Set(), held = new Map();
    for (const m of s.marks) { sum(fed, m.id, m.n); if (m.due > 4 && m.wait / m.due > 0.5) stuck.add(m.id); }
    for (const c of s.chests.values()) { for (const [id, n] of c.items) sum(held, id, n); for (const q of c.gear) sum(held, q.id, 1); }
    y = this.simTiles('CAME IN FROM THE INPUT MARKS', [...fed].map(([id, n]) => [id, n || '0', stuck.has(id) ? 'HELD' : '']), y, 'No input marks: put one where a material comes in (the green tile in the palette)');
    y = this.simTiles('LIES IN THE CHESTS NOW', [...held].sort((a, b) => b[1] - a[1]), y, 'Nothing has reached a chest yet');
    // кто простаивает: машины, что работают меньше половины времени, худшие первыми
    const idle = [...s.f.ents.values()].filter((e) => e._n > 30 && e.out && e._w / e._n < 0.5).sort((a, b) => a._w / a._n - b._w / b._n);
    ui.text(idle.length ? 'STAND IDLE — click one to see why' : 'STAND IDLE', RX, y, 20, HEAD, 'left', RW, 800);
    if (!idle.length) { ui.wrap(s.t < 4 ? 'Counting: give it a few seconds.' : 'Nobody: every machine here works at least half of the time. Click any piece of the sheet to look inside it.', RX, y + 32, 21, '#9ff0c0', RW, 28); return; }
    const rows = Math.max(1, Math.floor((MENU_END - y - 10) / 48));
    idle.slice(0, rows).forEach((e, i) => {
      const ry = y + 10 + i * 48;
      ui.tile(RX, ry, 44, ITEMS[e.kind], {});
      ui.text(`${ITEMS[e.kind].name} · level ${e.y + 1}`, RX + 54, ry + 20, 20, '#ffffff', 'left', 250, 800);
      ui.text(`works ${Math.round((e._w / e._n) * 100)}% — ${this.simStatus(e)}`, RX + 54, ry + 41, 17, '#ffd24a', 'left', RW - 60, 600);
      ui.zone(RX, ry, RW, 46, `ed:simsel:${e.x},${e.y},${e.z}`);
    });
    if (idle.length > rows) ui.text(`…and ${idle.length - rows} more`, RX + RW, y, 19, SOFT, 'right', 200, 600);
  }

  // Выбрана клетка: что в ней сейчас.
  drawSimSel(c, y) {
    const ui = this.ui, s = this.sim, kind = c[3], it = kindItem(kind), k = key(c[0], c[1], c[2]);
    ui.tile(RX, y, 60, it, { sel: true });
    ui.text(it.name, RX + 74, y + 28, 28, '#ffffff', 'left', 360, 800);
    ui.button(RX + RW - 330, y + 4, 330, 52, 'ed:sim', 'STOP AND CHANGE IT', { size: 22 });
    const e = s.f.ents.get(k), ch = s.chests.get(k), m = s.marks.find((q) => q.x === c[0] && q.y === c[1] && q.z === c[2]);
    y += 84;
    if (m) {
      ui.text(`${m.n} × ${ITEMS[m.id].name} fed in`, RX, y, 26, '#ffffff', 'left', RW, 800);
      const w = m.due ? m.wait / m.due : 0;
      ui.wrap(w > 0.02 ? `Held back ${Math.round(w * 100)}% of the time: the piece ${ARROW[m.d]} of it does not take more — the line behind is full, or nothing stands there.` : 'Everything it gives is taken.', RX, y + 34, 21, w > 0.5 ? '#ffd24a' : '#9ff0c0', RW, 28);
    } else if (ch) {
      const n = ch.items.reduce((a, o) => a + o[1], 0) + ch.gear.length;
      ui.text(n ? `${n} things inside` : 'Empty so far', RX + 74, y - 30, 19, SOFT, 'left', 360, 600);
      this.simTiles('INSIDE', [...ch.items.map(([id, q]) => [id, q]), ...ch.gear.map((q) => [q.id, 1])], y, 'Nothing has come here yet');
    } else if (e) {
      const st = this.simStatus(e), ok = e.st === 'work', soso = e.st === 'wait' || e.st === 'full' || e.st === 'stock';
      ui.text(e._n && e.out ? `works ${Math.round((e._w / e._n) * 100)}% of the time${e.made ? ` · made ${e.made}` : ''}` : '', RX + 74, y - 30, 19, SOFT, 'left', 360, 600);
      const carrier = e.kind === 'belt' || e.kind === 'lift' || e.kind === 'splitter' || e.kind === 'loader';
      y = ui.wrap(carrier && (soso || ok || !st) ? 'Carries what comes to it' : st, RX, y, 23, carrier && (soso || !st) ? SOFT : ok ? '#9ff0c0' : soso || !e.out ? '#ffd24a' : '#ff9a8a', RW, 29) + 14;
      if (e.items) y = this.simTiles(e.kind === 'belt' ? 'ON THE BELT' : 'INSIDE', e.items.map((o) => [o.id, 1]), y, 'Nothing');
      if (e.in && !FCFG.sources[e.kind]) y = this.simTiles('INPUT', Object.entries(e.in).filter(([, n]) => n > 0), y, 'Empty: nothing brings it what it needs');
      if (e.out) this.simTiles('OUTPUT — waits for the piece in front to take it', e.out.map((o) => (o.q ? [o.q.id, 1] : [o.id, o.n])), y, 'Empty');
    } else ui.wrap(isBlock(kind) ? 'A block: machines stand on it. The simulation does not need it.' : isMark(kind) ? 'This mark has no material chosen: it gives nothing.' : 'Nothing happens here.', RX, y, 22, SOFT, RW, 28);
  }

  // Ничего не выбрано: что делает инструмент в руке.
  drawTool(y) {
    const ui = this.ui, t = this.tool, it = t === 'point' ? POINT : t === 'erase' ? ERASE : kindItem(t);
    ui.tile(RX, y, 60, it, {});
    ui.text(it.name, RX + 74, y + 28, 28, '#ffffff', 'left', 330, 800);
    const dir = hasDir(t);
    ui.text(dir ? `The next one faces ${ARROW[this.dir]}` : it === POINT || it === ERASE ? 'A tool of the sheet' : isBlock(t) ? 'A block: something to stand machines on' : 'It has no front or back', RX + 74, y + 54, 19, SOFT, 'left', 330, 600);
    if (dir) ui.button(RX + 416, y + 4, 176, 52, 'ed:turn', `TURN  ${ARROW[this.dir]}`, { size: 24 });
    // скопированный кусок можно вставить, пока ничего не выбрано
    if (this.clip) ui.button(RX + 604, y + 4, 182, 52, 'ed:paste', `PASTE ${this.clip.cells.length}`, { size: 22 });
    y += 96;
    if (isMark(t)) {
      // метка входа: какой предмет понесёт следующая
      const mi = ITEMS[this.markItem];
      ui.text('THE NEXT MARK BRINGS — click to change', RX, y - 12, 20, HEAD, 'left', RW, 800);
      ui.tile(RX, y, 70, mi || null, { sel: true });
      ui.zone(RX, y, 70, 70, 'ed:pick:mark');
      ui.text(mi ? mi.name : 'Nothing chosen: click here', RX + 84, y + 44, 26, mi ? '#ffffff' : '#ffd24a', 'left', 500, 800);
      y += 100;
    }
    if (t === 'point') {
      y = ui.wrap('Click a piece to see and change its settings; click it again to turn it. Hold and drag over the sheet to frame several pieces at once: then MOVE, COPY, PASTE or REMOVE them together.', RX, y, 21, '#d8e6f4', RW, 27) + 8;
      ui.button(RX, y, 350, 46, 'ed:alllv', this.allLv ? 'THE FRAME TAKES ALL LEVELS' : 'THE FRAME TAKES THIS LEVEL', { on: this.allLv, size: 20, r: 10 });
      y += 62;
    }
    const about = t === 'point' ? '' : it.about || MACHINES[t]?.hint || '';
    if (about) y = ui.wrap(about.length > 330 ? `${about.slice(0, 330).replace(/\s+\S*$/, '')}…` : about, RX, y, 21, '#d8e6f4', RW, 27) + 8;
    if (BUILD[t] || CHESTS.includes(t) || isBlock(t)) {
      ui.text(`To build one: ${(BUILD[t] || [[t, 1]]).map(([id, n]) => `${n} ${ITEMS[id].name.toLowerCase()}`).join(' + ')}`, RX, y + 6, 21, '#9fe8c0', 'left', RW, 600);
      y += 36;
    }
    ui.wrap(`A click on an empty cell puts the piece there; a click on a piece selects it — its settings open here — and one more click turns it. Hold and sweep: conveyors follow the hand. The yellow corner shows where a piece puts out. Lower levels show through faintly; a blue corner means something stands above. The bottom row of the palette is blocks to stand upper levels on. ${this.ui.game?.ctl?.vr ? 'Hold the grip and drag the sheet with your hand, or push a stick.' : 'Drag the sheet with the right button; arrows or WASD slide it.'} ▶ RUN tries the sheet out.`, RX, y + 10, 20, SOFT, RW, 26);
  }

  // Выбранная деталь: имя, поворот, снос и её настройки — те же, что в меню стоящей машины.
  drawSel(c, y) {
    const ui = this.ui, p = ui.player, kind = c[3], it = ITEMS[kind], cfg = c[5] || {}, M = MACHINES[kind], make = M?.make;
    this.selHead(it, hasDir(kind) ? 'Click it again to turn it' : isBlock(kind) ? 'A block to stand machines on' : 'It has no front or back', y, hasDir(kind) ? ARROW[c[4]] : '');
    y += 72;

    let list = null, grp = null;
    if (kind === 'maker') {
      // конструктор: сначала — чем он занят
      M.groups.forEach((q, i) => ui.button(RX + (i % 5) * 158, y + Math.floor(i / 5) * 44, 152, 38, `ed:grp:${q.id}`, q.name, { on: cfg.grp === q.id, size: 20 }));
      y += 44 * Math.ceil(M.groups.length / 5) + 2;
      grp = M.groups.find((q) => q.id === cfg.grp);
      if (!grp) ui.text('Choose what this constructor makes', RX, y + 26, 23, '#ffd24a', 'left', RW, 600);
      else if (grp.id === 'mags') ui.wrap(`${grp.hint}. Nothing more to set.`, RX, y + 26, 22, '#d8e6f4', RW, 28);
      // как и у стоящей машины — только то, что игрок умеет делать сам (и то, что уже выбрано)
      else list = make.filter((r, i) => r.grp === grp.id && (!r.src || p.knows(r.src) || make.indexOf(r) === cfg.rec));
    } else if (make && make.length > 1) list = make;

    if (list && !list.length) { ui.text(`${grp.name}: nothing here that you know how to make yet`, RX, y + 26, 22, '#ffd24a', 'left', RW, 600); y += 40; }
    else if (list) {
      const nt = list.length + 1, R = nt <= 22 ? 62 : 47, per = Math.floor((RW + GAP) / (R + GAP));
      ui.text(grp ? `MAKES — ${grp.hint}` : 'MAKES — one thing, or ANY: whatever it has the inputs for', RX, y + 16, 20, HEAD, 'left', RW, 800);
      y += 24;
      ui.button(RX, y, R, R, 'ed:rec:-1', grp ? '✕' : 'ANY', { on: !(cfg.rec >= 0), size: grp ? 28 : 20 });
      list.forEach((r, j) => {
        const i = make.indexOf(r), k = j + 1, x = RX + (k % per) * (R + GAP), ty = y + Math.floor(k / per) * (R + GAP);
        ui.tile(x, ty, R, ITEMS[r.out], { sel: cfg.rec === i, count: r.n, tag: recTag(list, r), tagColor: '#9fd8ff' });
        ui.zone(x, ty, R, R, `ed:rec:${i}`);
      });
      y += Math.ceil(nt / per) * (R + GAP) + 2;
    }

    if (FCFG.drills[kind]) {
      ui.text('A WORN-OUT BIT', RX, y + 28, 20, HEAD, 'left', 200, 800);
      ui.button(RX + 210, y, 180, 44, 'ed:bit:1', 'STAYS INSIDE', { on: cfg.keepBit !== false, size: 20, r: 10 });
      ui.button(RX + 398, y, 180, 44, 'ed:bit:0', 'GOES OUT', { on: cfg.keepBit === false, size: 20, r: 10 });
      ui.text('Which ore to drill is chosen on the spot: it depends on the ground.', RX, y + 74, 20, SOFT, 'left', RW, 600);
      y += 92;
    } else if (kind === 'recycler') {
      ui.text('MELTS GRADES UP TO', RX, y + 20, 20, HEAD, 'left', 400, 800);
      for (let q = 0; q < 4; q++) ui.button(RX + q * 196, y + 30, 188, 50, `ed:grade:${q}`, GRADES[q].name.toUpperCase(), { on: (cfg.maxG || 0) === q, size: 22 });
      y += 92;
    } else if (kind === 'loader') {
      const a = (cfg.only || []).filter((id) => ITEMS[id]);
      ui.text(a.length ? 'CARRIES ONLY THESE — click one to take it off the list' : 'CARRIES EVERYTHING — add things and it carries only them', RX, y + 20, 20, HEAD, 'left', RW, 800);
      a.forEach((id, i) => { ui.tile(RX + i * 70, y + 30, 62, ITEMS[id], {}); ui.zone(RX + i * 70, y + 30, 62, 62, `ed:rm:only:${id}`); });
      ui.button(RX + a.length * 70, y + 30, 150, 62, 'ed:pick:only', '+ ADD', { off: a.length >= FCFG.onlyList, size: 24 });
      y += 104;
    } else if (kind === 'splitter') this.drawOutputs(c, y);
    else if (kind === 'chest_sec') {
      ui.text(`SECTIONS — ${CHEST_SEC.secs} kinds, ${CHEST_SEC.cells} cells each. Keep a section for a kind, or leave it free`, RX, y + 20, 20, HEAD, 'left', RW, 800);
      for (let s = 0; s < CHEST_SEC.secs; s++) {
        const id = cfg.pins?.[s], x = RX + s * 196;
        if (id && ITEMS[id]) { ui.tile(x, y + 30, 62, ITEMS[id], { mark: true }); ui.zone(x, y + 30, 62, 62, `ed:rm:pin:${s}`); ui.text('kept', x + 72, y + 68, 20, '#ffd24a', 'left', 110, 700); }
        else ui.button(x, y + 30, 180, 62, `ed:pick:pin:${s}`, `${s + 1}: FREE — SET`, { size: 19 });
      }
      ui.wrap('A free section goes to the next new kind that arrives. A full section takes no more of its kind. Click a kept kind to free its section.', RX, y + 124, 20, SOFT, RW, 26);
      y += 150;
    } else if (CHESTS.includes(kind)) {
      const lim = cfg.lim > 0 ? Math.min(cfg.lim, CHEST_SLOTS) : 0;
      ui.text('CELLS CONVEYORS AND MACHINES MAY FILL', RX, y + 20, 20, HEAD, 'left', RW, 800);
      [['-5', '−5'], ['-1', '−1']].forEach(([v, label], i) => ui.button(RX + i * 78, y + 30, 70, 50, `ed:lim:${v}`, label, { off: lim === 1, size: 22 }));
      ui.text(lim ? `${lim} of ${CHEST_SLOTS}` : `all ${CHEST_SLOTS}`, RX + 236, y + 65, 26, '#ffffff', 'center', 150, 800);
      [['1', '+1'], ['5', '+5']].forEach(([v, label], i) => ui.button(RX + 316 + i * 78, y + 30, 70, 50, `ed:lim:${v}`, label, { off: !lim, size: 22 }));
      ui.button(RX + 490, y + 30, 180, 50, 'ed:lim:off', 'NO LIMIT', { on: !lim, size: 22 });
      y += 92;
    } else if (!make && kind !== 'maker' && !isBlock(kind)) {
      ui.wrap(M?.hint ? (M.hint.length > 300 ? `${M.hint.slice(0, 300).replace(/\s+\S*$/, '')}…` : M.hint) : 'Nothing to set here.', RX, y + 24, 21, '#d8e6f4', RW, 27);
    }

    // сколько продукта держать в сундуке впереди — у всего, что делает одно из сырья или бурит
    const mags = cfg.grp === 'mags';
    if (FCFG.drills[kind] || (kind === 'maker' ? list?.length > 0 && !mags : make?.length > 0)) {
      ui.text('STOP WHEN THE CHEST AHEAD HOLDS', RX, y + 30, 20, HEAD, 'left', 380, 800);
      FCFG.keep.slice().sort((a, b) => (a || 1e9) - (b || 1e9)).forEach((n, i) => ui.button(RX + 392 + i * 60, y, 54, 44, `ed:keep:${n}`, n ? String(n) : '∞', { on: (cfg.keep ?? FCFG.keep[0]) === n, size: 22 }));
      y += 50;
    }
    const r = cfg.rec >= 0 ? make?.[cfg.rec] : null;
    if (r && y + 20 <= 858) ui.text(`${r.n} × ${ITEMS[r.out].name}  ←  ${r.ins.map(([id, n]) => `${n} ${ITEMS[id].name}`).join(' + ') || `nothing but power, every ${r.time} s`}`, RX, y + 20, 21, '#ffffff', 'left', RW, 600);
  }

  // Выходы разветвителя: у каждого — метка грейда и список вещей, которые идут только туда.
  drawOutputs(c, y) {
    const ui = this.ui, S = 56, cfg = c[5] || {}, [dx, dz] = DIRS[c[4]];
    // куда выходы смотрят на листе: вперёд, влево и вправо по ходу (как Factory.sideCell)
    const way = [ARROW[c[4]], ARROW[dirOf(dz, -dx)], ARROW[dirOf(-dz, dx)]];
    if (!ui.player.plans.has('sort')) {
      ui.wrap(`Deals to the front, the left and the right in turn. Sending chosen things to a chosen output needs the blueprint "${PLAN.sort.name}" — look for bunkers ${BUNKER.where}.${cfg.filt || cfg.gmin ? ' The lists already set here are kept.' : ''}`, RX, y + 24, 21, '#ffd24a', RW, 27);
      return;
    }
    ui.text('OUTPUTS — things on a list go only there; the rest is dealt among outputs without one', RX, y + 16, 19, HEAD, 'left', RW, 800);
    y += 26;
    for (let s = 0; s < 3; s++) {
      const a = (cfg.filt?.[s] || []).filter((id) => ITEMS[id]), gm = cfg.gmin?.[s] || 0;
      ui.text(`${SIDES[s]} ${way[s]}`, RX, y + 36, 22, '#ffffff', 'left', 120, 800);
      ui.button(RX + 124, y + 6, 200, 44, `ed:gmin:${s}`, gm ? `GRADE: ${GRADES[gm].name.toUpperCase()}+` : 'ANY GRADE', { on: gm > 0, size: 18, r: 10 });
      a.forEach((id, i) => { const tx = RX + 336 + i * (S + GAP); ui.tile(tx, y, S, ITEMS[id], {}); ui.zone(tx, y, S, S, `ed:rm:filt:${s}:${id}`); });
      ui.button(RX + 336 + a.length * (S + GAP), y, 110, S, `ed:pick:filt:${s}`, '+ ADD', { off: a.length >= FCFG.sideList, size: 20 });
      y += S + 8;
    }
    ui.text('The arrows are directions on the sheet. Click a thing in a list to take it off.', RX, y + 18, 19, SOFT, 'left', RW, 600);
  }

  // Выбор предмета в список загрузчика или выхода разветвителя: всё, что игроку уже открыто.
  drawPick() {
    const ui = this.ui, q = this.pick, c = this.cells.get(this.sel), cfg = c?.[5] || {}, mark = q.what === 'mark';
    const have = mark ? [c && isMark(c[3]) ? cfg.item : this.markItem] : q.what === 'pin' ? [cfg.pins?.[q.side]] : q.what === 'filt' ? cfg.filt?.[q.side] || [] : cfg.only || [];
    ui.text(mark ? 'INPUT MARK — click the material that comes in there' : q.what === 'pin' ? `SECTIONED CHEST, SECTION ${q.side + 1} — click the kind it is kept for` : q.what === 'filt' ? `SPLITTER, OUTPUT ${SIDES[q.side]} — click the thing that goes only there` : 'LOADER — click the thing it should carry', 24, 136, 24, '#9fd8ff', 'left', 1100, 800);
    // метка несёт только то, что лежит стопкой: вещи с грейдом по лентам идут, но меткой их не подают
    const ids = openItems(ui.player).filter((id) => !mark || !ITEMS[id].inst), S = 90, cols = 15, rows = 6, per = cols * rows, pages = Math.max(1, Math.ceil(ids.length / per));
    this.pickPage = clamp(this.pickPage, 0, pages - 1);
    ids.slice(this.pickPage * per, (this.pickPage + 1) * per).forEach((id, i) => {
      const x = 24 + (i % cols) * (S + GAP), y = 150 + Math.floor(i / cols) * (S + GAP);
      ui.tile(x, y, S, ITEMS[id], { sel: have.includes(id) });
      ui.zone(x, y, S, S, `ed:add:${id}`);
    });
    const y = 150 + rows * (S + GAP) + 6;
    ui.button(24, y, 110, 54, 'ed:page:-1', '◀', { off: this.pickPage === 0 });
    ui.text(`${this.pickPage + 1} / ${pages}`, 224, y + 38, 28, '#ffffff', 'center', 160);
    ui.button(314, y, 110, 54, 'ed:page:1', '▶', { off: this.pickPage >= pages - 1 });
    ui.button(1324, y, 252, 54, 'ed:back', 'BACK', { size: 24 });
  }
}
