import * as THREE from 'three';
import { panel, rr, FONT } from '../../engine/js/ui3d.js';
import { ORES, BLOCKS, BELTS, BUNKER, ENV, rockAt } from './blocks.js';
import { ORE_PATTERNS, oreMask } from './orepat.js';
import { ITEMS, RECIPES, STATIONS, CATEGORIES, GUNS, AMMO, BOWS, ARROWS, BUILD, BUILD_PLAN, PLANS, PLAN, recipeOf, recipeById, buildPage, stackOf, chestCells, chestSecs, chestCount, CHEST_SEC, mainOk } from './items.js';
import { HOTBAR, MAX_HP, CHEST_SLOTS, keyOf, QUICK_N, QUICK_RING, QUICK_NAV, quickNav, quickOk, quickId } from './player.js';
import { gunLacks, gunWhole, GRADES, AFFIXES, ATTACH, PART_SLOTS, MERGE_N, MERGE_TOP, RECYCLE, gradeOdds, stationU, canRepair, spent, repairsLeft, repairTop, condition, gstat, mod, magCap, gunStats, FORGE, forgePos, forgeAcc, forgeBonus } from './quality.js';
import { perk } from './perks.js';
import { Stations } from './player.js';
import { drawIcon } from './icons.js';
import { drawWear, DISMANTLE, SELECT, layoutItem } from './hud.js';
import { LAYOUT, CHESTS, layoutKey, layoutNeed, layoutKinds, layoutTimes, layoutCount } from './layout.js';
import { guidePages, oreInfo, makeInfo, sourceOf, an } from './guide.js';
import { MACHINES, FCFG } from './factory.js';
import { LayoutEditor, recTag } from './layedit.js';
import { SHEETS, PERKS, LEVEL_MAX, xpFor, points, spentIn } from './perks.js';
import { drawResearch, researchClick, researchReady } from './resui.js';
import { nodeOfBuild, nodeSeen } from './research.js';

const SIDES = ['AHEAD', 'LEFT', 'RIGHT'];      // выходы разветвителя, если смотреть по ходу
import { ABOUT, BOOK_CATS, bookCat, openItems, ways, isRaw, madeBy, dropsOf, rawSource, usedIn, madeAt } from './book.js';

// Меню игрока — один большой холст в мире: вкладки крафта, сумки, верстака и справочника, а у сундука — ещё и
// его вкладка. В шлеме по нему водят лучом контроллера, на экране — курсором, который двигает мышь. Холст
// перерисовывается только по событию (щелчок, изменение сумки); подсветка кнопки под лучом — отдельная плоскость.
//
// draw() заодно собирает zones — прямоугольники, по которым можно щёлкнуть: { x, y, w, h, id }.
// Выбранное в сумке — ключ: id стопки или «#номер» вещи (см. player.js).

const W = 1600, Hh = 1000, PW = 1.44, PH = 0.9;
// Фильтр сумки: по какой группе показывать вещи. Группа вещи — bagGroup.
const BAG_FILTERS = [['all', 'ALL'], ['arms', 'WEAPONS'], ['gear', 'GEAR'], ['aid', 'AID'], ['blocks', 'BLOCKS'], ['mats', 'MATERIALS']];
const BAG_ARMS = new Set(['gun', 'bow', 'weapon', 'mag', 'part', 'att', 'throw', 'ammo', 'arrow']);
const BAG_GEAR = new Set(['tool', 'bit', 'armor', 'lamp', 'light']);
// оружие — всё, чем стреляют и что в него идёт; снаряжение — инструменты, броня, свет; помощь — то, что лечит
// и защищает (аптечки, еда, фильтры, грелки, смазки от среды); блоки — всё, что ставят; остальное — материалы
export const bagGroup = (it) => (it.heal || it.kind === 'food' || it.cart ? 'aid' : BAG_ARMS.has(it.kind) ? 'arms' : BAG_GEAR.has(it.kind) ? 'gear'
  : it.kind === 'block' || it.kind === 'station' || it.kind === 'machine' ? 'blocks' : 'mats');
const MENU_BOTTOM = 850;            // ниже — ряд пояса: содержимое вкладки сюда не заходит
const TILE = 122, GAP = 8;
const SLOT_NAMES = { head: 'Head', chest: 'Body', lamp: 'Headlamp', off: 'Off hand', main: 'On the back' };
const PART_LABEL = { frame: 'Frame', barrel: 'Barrel', slide: 'Slide', spring: 'Spring' };
const pct = (v) => `${(v * 100).toFixed(v < 0.0095 ? 1 : 0)}%`;

// Что предмет умеет. q — сама вещь, если это вещь: тогда числа — с её грейдом и свойствами.
function describe(it, q = null) {
  const out = [], k = q ? gstat(q) : 1;
  if (q?.nr || (q?.parts && Object.values(q.parts).some((x) => x?.nr))) out.push('Salvaged: cannot be repaired — it serves until it wears out');
  if (spent(q)) out.push('Repaired too many times: it cannot be repaired again and falls apart when it wears out');
  if (it.tool) out.push(`${it.tool === 'pick' ? 'Pickaxe' : 'Axe'} level ${it.tier + 1} · works ×${(it.speed * k * (q ? mod(q, 'speed') : 1)).toFixed(1)}`);
  if (it.dmg && it.kind !== 'ammo') out.push(`Melee damage ${Math.round(it.dmg * k * (q ? mod(q, 'dmg') : 1))} · pierces armor class ${it.pen}`);
  if (it.armor) out.push(`Damage taken −${Math.round((1 - 1.17 ** -(it.armor * k * (q ? mod(q, 'armor') : 1))) * 100)}% while the plates hold`);
  if (it.kind === 'ammo') { const a = AMMO[it.id]; out.push(`Damage ${a.dmg} · pierces armor class ${a.pen}`, `Fouling ${(a.foul * 100).toFixed(2)}% a shot · misfires ${pct(a.dud)}`); }
  if (it.kind === 'mag') out.push(`Holds ${q ? magCap(q, it) : it.cap} rounds`);
  if (it.kind === 'bow') {
    const b = BOWS[it.id], hit = b.dmg * k * (q ? mod(q, 'shot') : 1);
    out.push(`Silent: neither machines nor the belt hear it · arrows hit ×${hit.toFixed(2)} and fly ${Math.round(b.speed * (q ? mod(q, 'fly') : 1))} m/s`, `A machine that has not noticed you takes ×${(1.5 * (q ? mod(q, 'ambush') : 1)).toFixed(1)}`, `Lasts ${Math.round(it.dur * (q ? GRADES[q.g].dur : 1))} shots`);
  }
  if (it.kind === 'arrow') { const a = ARROWS[it.id]; out.push(`Damage ${a.dmg} from a wooden bow · pierces armor class ${a.pen}${a.blast ? ` · bursts: ${a.blast} m, and it is loud` : ''}`, 'An arrow that misses can be picked up where it stuck'); }
  if (it.nv) out.push(`Night vision: everything within ${Math.round(it.nv * k * (q ? mod(q, 'reach') : 1))} blocks shows in the dark, in green — all around you, not a beam`, 'Worn in place of a headlamp. Switch: a hand at your head and the trigger — on a screen, the L key');
  else if (it.kind === 'lamp') out.push(`A beam ${Math.round(it.light * k * (q ? mod(q, 'reach') : 1))} blocks long where you look; both hands stay free`, 'Switch: a hand at your head and the trigger — on a screen, the L key');
  if (it.att) {
    const a = ATTACH[it.id];
    out.push(`Gun add-on${a.guns ? ` for the ${a.guns.map((g) => GUNS[g].name.toLowerCase()).join(' and the ')}` : ''}: ${a.desc}`,
      `Lasts ${Math.round(a.dur * (q ? GRADES[q.g].dur : 1))} ${a.use === 'stab' ? 'thrusts' : 'shots'} and cannot be repaired`, 'A gun takes one add-on. Put it on in the Bench tab: pick the gun, then the Add-on row');
  }
  if (it.kind === 'part') out.push(`Part of the ${GUNS[it.gun].name.toLowerCase()}: lasts ${it.dur} shots at common grade`);
  if (it.heal) out.push(`Restores ${it.heal} health`);
  if (it.kind === 'light') out.push('Hold it in the off hand or place it');
  if (it.kind === 'station') out.push(q ? `Better grade odds: +${pct(stationU(q))} to step up` : 'Place it, then craft next to it');
  if (it.kind === 'block') out.push('Building block');
  if (it.kind === 'machine') { out.push(MACHINES[it.machine].hint); if (MACHINES[it.machine].power) out.push('Needs power: a fuelled boiler or a linked pylon nearby'); if (q) out.push(`Works ×${(k * mod(q, 'speed')).toFixed(2)}`); }
  if (it.kind === 'bit') out.push(`Goes into a drill: drills ×${(it.speed * k * (q ? mod(q, 'speed') : 1)).toFixed(1)} and lasts ${Math.round(it.dur * k)} ore`);
  if (it.fuel) out.push(`Fuel: ${it.fuel}`);
  if (it.tool === 'pick') {
    const ores = ORES.filter((o) => o.need === it.tier).map((o) => o.name);
    const rocks = BLOCKS.filter((b) => b.ore < 0 && b.tool === 'pick' && b.need === it.tier && b.need > 0).map((b) => b.label);
    if (ores.length || rocks.length) out.push(`Can mine: ${[...rocks, ...ores].join(', ')}`);
  }
  return out;
}

// Вкладки меню: значок (icons.js, tab_*), имя — оно написано только на выбранной вкладке — и строка для подсказки
// под лучом. Запись устроена как предмет, чтобы подсказка (label) показывала её тем же способом.
const tabDef = (id, name, icon, color, about) => ({ id: `tab:${id}`, name, icon, color, about });
const TABS = {
  craft: tabDef('craft', 'CRAFT', 'tab_craft', 0xb9c2cc, 'Make things by hand and at the benches you stand next to'),
  research: tabDef('research', 'RESEARCH', 'tab_research', 0x3fd07a, 'Pay resources to open new recipes, machines and menu sections'),
  build: tabDef('build', 'BUILD', 'tab_build', 0xe0a040, 'Take a machine in hand as a project and place it in the world'),
  layout: tabDef('layout', 'LAYOUTS', 'tab_layout', 0x2f6fd0, 'Pieces of a factory on paper: draw, test and build them in one press'),
  quick: tabDef('quick', 'QUICK', 'tab_quick', 0x4a6a9a, 'Set up the two quick wheels'),
  bag: tabDef('bag', 'BAG', 'tab_bag', 0x8a6a3a, 'Everything you carry, what you wear, and your skills'),
  bench: tabDef('bench', 'BENCH', 'tab_bench', 0xc9ced6, 'Repair, refine and recycle gear; load magazines'),
  guide: tabDef('guide', 'GUIDE', 'tab_guide', 0xffd24a, 'What to do next'),
  book: tabDef('book', 'RECIPES', 'tab_book', 0xa0522d, 'Every thing you have met: what it is for and how to get it'),
  chest: tabDef('chest', 'CHEST', 'chest', 0x9a6b3a, 'The chest in front of you'),
  machine: tabDef('machine', 'MACHINE', 'gear', 0xc9ced6, 'The machine in front of you'),
};
const TAB_W = 100, TAB_ON = 224;      // ширина вкладки-значка и выбранной вкладки (значок и имя)

export class Ui {
  constructor({ player, sfx, hooks }) {
    this.player = player;
    this.sfx = sfx;
    this.hooks = hooks;               // { eat(id), close() }
    this.group = new THREE.Group();
    this.group.visible = false;
    this.p = panel(PW, PH, W, Hh, { onTop: true, mips: false });
    this.p.mesh.renderOrder = 940;
    this.group.add(this.p.mesh);
    const hl = (color, opacity) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
        color, transparent: true, opacity, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
      }));
      m.renderOrder = 941;
      m.visible = false;
      this.group.add(m);
      return m;
    };
    this.hl = hl(0x7dffb0, 0.22);
    this.mark = hl(0xffffff, 1);        // метка ручной ковки: бегает по полосе (frame)
    this.mark.renderOrder = 942;
    this.queueOpen = false;             // на вкладке CRAFT вместо рецепта показана очередь печей рядом
    this.forge = null;                  // идёт ковка: { r — рецепт, accs — точность сделанных ударов, t0 — начало текущего }
    // кусок макета в руке (лист, MOVE и PASTE): своя плоскость поверх поля — её только двигают за указателем,
    // а меню при этом не перерисовывается (см. ghostSet, ghostPlace; картинку готовит layedit.js)
    this.ghost = hl(0xffffff, 1);
    this.ghostTex = [null, null];       // «не встанет», «встанет»
    this.cursor = hl(0xffffff, 0.95);
    this.cursor.geometry = new THREE.RingGeometry(0.006, 0.01, 20);
    this.cursor.renderOrder = 942;
    // подпись: имя предмета на плитке, на которую наведён луч (плитки — одни значки)
    this.tip = panel((640 / W) * PW, (170 / Hh) * PH, 640, 170, { onTop: true, mips: false });
    this.tipH = 64;
    this.tips = [];                 // плитки с вещами, нарисованные в этом кадре меню: по ним — подсказка под лучом
    this.overTip = null;
    this.tip.mesh.renderOrder = 943;
    this.tip.mesh.visible = false;
    this.tipKey = '';
    this.group.add(this.tip.mesh);
    this.ray = new THREE.Raycaster();
    this.zones = [];
    this.over = null;
    this.tab = 'craft';
    this.cat = 'basic';
    this.page = 0;
    this.bagPage = 0;
    this.bagFilter = 'all';         // фильтр вкладки BAG (BAG_FILTERS)
    this.benchPage = 0;
    this.sheet = 0;                           // какой лист перков открыт (perks.js SHEETS)
    this.recipe = null;
    this.item = null;
    this.bookItem = '';             // раздел RECIPES: открытая карточка предмета
    this.bookCat = 'all';
    this.bookPage = 0;
    this.seek = false;              // долистать список до открытой карточки
    this.trail = [];                // откуда пришли по ссылкам: { tab, item } — для кнопки BACK
    this.chapter = '';                // открытая страница справочника
    this.fresh = '';                // страница, которая только что появилась и ещё не прочитана
    this.near = new Map();
    this.note = '';
    this.chest = null;              // открытый сундук (состояние из Stations) или null
    this.machine = null;            // открытая машина завода (запись из Factory) или null
    this.factory = null;            // сам завод: его даёт игра
    this.game = null;               // игра: у неё берут проект в руку (вкладка BUILD)
    this.sig = '';
    this.back = 'craft';            // вкладка, на которую вернуться, когда сундук закроют
    this.qsel = 0;                  // выбранное место быстрого меню (вкладка QUICK): колесо * 8 + место на колесе
    this.quickPage = 0;
    this.bside = null;              // страница вкладки BUILD: 'shop' — мастерская, 'factory' — завод; null — ещё не открывали
    this.amt = 'all';               // по сколько перекладывать в сундук и обратно: '1', '10', 'all'
    this.doom = '';                 // уничтожение, ждущее второго нажатия: 'one' или 'all'
    this.laySel = 0;                // вкладка LAYOUTS: выбранный макет (его номер)
    this.layIcons = false;          // …и открыт ли выбор значка для него
    this.layPage = 0;
    this.edit = new LayoutEditor(this);   // лист макета: редактор на той же вкладке (layedit.js)
    this.held = false;              // кнопка указателя зажата (её ведёт main.js): по листу макета рисуют протяжкой
    this.dragId = '';               // зона, по которой щёлкнули или провели последней
    this.grabOn = false;            // хват (правая кнопка) зажат на листе макета: лист тащат (editGrab)
    this.u = 0.5; this.v = 0.5;
    this.perf = '';                 // строка о темпе кадров (её пишет main.js): видна в углу меню
    this.rbranch = 'basics';        // вкладка RESEARCH: открытая ветка и выбранный узел (resui.js)
    this.rsel = '';
  }

  get visible() { return this.group.visible; }

  // chest — сундук, по которому щёлкнули: меню открывается на его вкладке.
  open(near, chest = null, machine = null) {
    this.near = near;
    this.note = '';
    this.doom = '';
    this.chest = chest;
    this.limMode = false;           // выбирают предел ячеек сундука для автоматики: следующий щелчок по ячейке его ставит
    this.machine = machine;
    this.side = -1;          // выбранный выход разветвителя: щелчок по вещи в сумке добавит её в его список
    const own = chest ? 'chest' : machine ? 'machine' : '';
    if (own) { if (this.tab !== 'chest' && this.tab !== 'machine') this.back = this.tab; this.tab = own; } else if (this.tab === 'chest' || this.tab === 'machine') this.tab = this.back;
    this.group.visible = true;
    this.u = 0.5; this.v = 0.5;
    this.draw();
  }

  close() {
    this.group.visible = false;
    this.hl.visible = false;
    this.tip.mesh.visible = false;
    this.cursor.visible = false;
    this.over = null;
    this.overTip = null;
    this.doom = '';
    this.held = false;
    this.edit.flush();
    if (this.tab === 'chest' || this.tab === 'machine') this.tab = this.back;
    this.chest = null;
    this.machine = null;
  }

  // Открытая машина или сундук меняются и без игрока (их кормит завод): раз в секунду меню сверяется с ними.
  live() {
    if (!this.visible) return;
    const e = this.machine, c = this.chest;
    let sig = '';
    if (this.tab === 'machine' && e) sig = JSON.stringify([e.st, e.in, e.out, e.items?.length, e.bit?.d, e.keepBit, e.spent?.length, e.filt, e.seen?.length, e.mags?.map((m) => m.n), e.inq?.length, Math.ceil((e.burn || 0) / 5), e.last, e.found, e.ore, e.left, e.grp, e.rec, e.d, e.only, e.gmin, e.shots]);
    else if (this.tab === 'chest' && c) sig = JSON.stringify([c.items, c.gear.length]);
    // плавка идёт: счётчик очереди на вкладке CRAFT и сама очередь обновляются сами
    else if (this.tab === 'craft' && this.recipe?.fuel) sig = JSON.stringify(this.furnaces(this.recipe).map((s) => [s.queue.length, s.out.length, this.queueOpen ? Math.floor(Stations.left(s)) : 0]));
    if (sig === this.sig) return;
    this.sig = sig;
    this.draw();
  }

  setNear(near) {
    const a = [...this.near.keys()].join(), b = [...near.keys()].join();
    this.near = near;
    if (a !== b) this.draw();
  }

  // ---- указатель

  // Луч из мира: возвращает расстояние до панели или null.
  point(origin, dir) {
    this.ray.set(origin, dir);
    const hit = this.ray.intersectObject(this.p.mesh, false)[0];
    if (!hit) { this.hover(-1, -1); return null; }
    this.u = hit.uv.x; this.v = 1 - hit.uv.y;
    this.hover(this.u, this.v);
    return hit.distance;
  }

  // Курсор мыши (игра на экране): сдвиг в долях панели.
  nudge(du, dv) {
    this.u = Math.min(1, Math.max(0, this.u + du));
    this.v = Math.min(1, Math.max(0, this.v + dv));
    this.cursor.visible = true;
    this.cursor.position.set((this.u - 0.5) * PW, (0.5 - this.v) * PH, 0.003);
    this.hover(this.u, this.v);
  }

  hover(u, v) {
    const x = u * W, y = v * Hh;
    let z = null;
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const q = this.zones[i];
      if (x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h) { z = q; break; }
    }
    // лист макета: кусок в руке (MOVE, PASTE) показан там, куда показывают, — отдельной плоскостью, без перерисовки меню
    if (this.tab === 'layout' && this.edit.on && this.visible) this.edit.hoverCell(z && z.id.startsWith('ed:cell:') ? z.id.slice(8) : '');
    // лист макета: с зажатой кнопкой каждая новая клетка под указателем — ещё один мазок
    if (this.held && z && z.id !== this.dragId && this.tab === 'layout' && this.edit.on && z.id.startsWith('ed:cell:')) {
      this.dragId = z.id;
      if (this.edit.click(z.id.slice(3), true)) { this.sfx.click(); this.draw(); this.hover(u, v); return; }
    }
    // плитка с вещью под лучом — и там, где щёлкать не по чему (сырьё в машине, пояс)
    let t = null;
    for (let i = this.tips.length - 1; i >= 0 && !t; i--) { const q = this.tips[i]; if (x >= q.x && x <= q.x + q.s && y >= q.y && y <= q.y + q.s) t = q; }
    if (z === this.over && t === this.overTip) return;
    this.overTip = t;
    this.label(z, t);
    if (z === this.over) return;
    this.over = z;
    this.hl.visible = !!z;
    if (z) {
      this.hl.position.set(((z.x + z.w / 2) / W - 0.5) * PW, (0.5 - (z.y + z.h / 2) / Hh) * PH, 0.002);
      this.hl.scale.set((z.w / W) * PW, (z.h / Hh) * PH, 1);
    }
  }

  // Подсказка над плиткой под лучом: имя вещи, у вещи с грейдом — грейд и состояние, ниже — для чего она
  // (book.js, ABOUT) или её свойства. Плитки — одни значки: без подсказки руду от руды и слиток от слитка не
  // отличить. z — зона под лучом, t — плитка под лучом ({ x, y, s, it, q, count }, см. tile).
  label(z, t = null) {
    const tip = this.tip;
    let it = null, q = null, count;
    // широким строкам, где имя и так написано, подсказка не нужна
    if (z && z.w <= 160) {
      const i = z.id.indexOf(':'), kind = z.id.slice(0, i), arg = z.id.slice(i + 1);
      if (kind === 'book' || kind === 'bsel') it = ITEMS[arg] || null;
      else if (kind === 'tab') it = TABS[arg] || null;
      else if (kind === 'rec') it = ITEMS[recipeById(Number(arg))?.out] || null;
    }
    if (t && (!z || z.w <= 160) && t.s < 150) { it = t.it; q = t.q; count = t.count; }
    tip.mesh.visible = !!it;
    if (!it) return;
    const a = t || z, key = `${it.id}|${q ? `${q.u}|${q.g}|${Math.round((q.d / q.c) * 100)}|${q.n}` : count}`;
    const { ctx, canvas, tex } = tip, CW = canvas.width, CH = canvas.height;
    if (key !== this.tipKey) {
      this.tipKey = key;
      ctx.clearRect(0, 0, CW, CH);
      // строки: имя; грейд и состояние; описание в две строки
      const lines = [[typeof count === 'number' && count > 1 ? `${it.name} × ${count}` : it.name, 30, 800, q ? GRADES[q.g].color : '#ffffff']];
      if (q) {
        const bits = [q.parts ? `${GRADES[q.g].name} frame` : GRADES[q.g].name];
        if (q.parts && !gunWhole(q)) bits.push(`needs a ${gunLacks(q).join(', ')}`);
        else if (!q.parts && q.c > 1) bits.push(q.d <= 0 ? 'worn out' : `condition ${condition(q)}`);
        if (it.kind === 'mag') bits.push(q.n ? `${q.n} / ${magCap(q, it)} × ${ITEMS[q.a].name}` : 'empty');
        if (q.parts) bits.push(`${(q.mag?.n || 0) + (q.ch ? 1 : 0)} rounds in it`);
        lines.push([bits.join(' · '), 22, 700, GRADES[q.g].color]);
      }
      const about = ABOUT[it.id] || it.about || describe(it, q).join('. ');
      if (about) {
        ctx.font = `600 22px ${FONT}`;
        const words = about.split(' '), wrapped = [];
        let line = '';
        for (const w of words) { const n = line ? `${line} ${w}` : w; if (line && ctx.measureText(n).width > CW - 48) { wrapped.push(line); line = w; } else line = n; }
        if (line) wrapped.push(line);
        if (wrapped.length > 3) { wrapped.length = 3; wrapped[2] = wrapped[2].replace(/[\s,.;:—-]+\S*$/, '') + '…'; }
        for (const l of wrapped) lines.push([l, 22, 600, 'rgba(205,222,240,0.95)']);
      }
      let w = 0, h = 20;
      for (const [str, size, weight] of lines) { ctx.font = `${weight} ${size}px ${FONT}`; w = Math.max(w, ctx.measureText(str).width); h += size + 8; }
      w = Math.min(CW - 8, w + 44);
      this.tipH = h;
      rr(ctx, (CW - w) / 2, (CH - h) / 2, w, h, 14);
      ctx.fillStyle = 'rgba(4,10,20,0.97)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = q ? GRADES[q.g].color : '#35c8f5';
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      let y = (CH - h) / 2 + 8;
      for (const [str, size, weight, color] of lines) { y += size + 4; ctx.font = `${weight} ${size}px ${FONT}`; ctx.fillStyle = color; ctx.fillText(str, CW / 2, y, w - 28); y += 4; }
      tex.needsUpdate = true;
    }
    // над плиткой; у верхнего края меню — под ней
    const ax = a.x, ay = a.y, aw = a.w ?? a.s, ah = a.h ?? a.s, half = this.tipH / 2 + 6;
    const cx = Math.min(W - CW / 2 - 6, Math.max(CW / 2 + 6, ax + aw / 2)), cy = ay - this.tipH - 12 > 90 ? ay - half : ay + ah + half;
    tip.mesh.position.set((cx / W - 0.5) * PW, (0.5 - cy / Hh) * PH, 0.004);
  }

  // Выбранное в сумке: { key, it — запись ITEMS, q — вещь или null } или null, если такого уже нет.
  sel() {
    const p = this.player, key = this.item;
    if (!key) return null;
    const q = p.byKey(key), it = p.itemOf(key);
    if (!it || (!q && !p.count(key))) return null;
    return { key, it, q };
  }

  fixNear() { return [...this.near.keys()].some((k) => STATIONS[k].fix); }
  // Ремонт, доводка и переплавка появляются в меню с исследованием наковальни: до него эти кнопки только
  // сбивали бы с толку. Сама вкладка BENCH видна и раньше, если есть что собирать: оружие, детали, магазины, обвес.
  fixKnown() { return this.player.research.has('anvil') || this.fixNear(); }
  benchTab() { return this.fixKnown() || this.player.gear.some((q) => q.parts || ['part', 'mag', 'att'].includes(ITEMS[q.id]?.kind)); }
  gunsNear() { return this.near.has('gunbench'); }

  click() {
    const z = this.over;
    if (!z) return null;
    const i0 = z.id.indexOf(':'), kind = i0 < 0 ? z.id : z.id.slice(0, i0), arg = i0 < 0 ? '' : z.id.slice(i0 + 1), p = this.player;
    let ok = true;
    this.dragId = z.id;
    if (kind !== 'forge') this.forge = null;
    if (kind !== 'fq') this.queueOpen = false;
    if (kind !== 'clim') this.limMode = false;        // любой другой щелчок бросает ковку: сырьё ещё не потрачено
    // уничтожение срабатывает со второго нажатия подряд; любой другой щелчок его отменяет
    const doom = this.doom;
    this.doom = '';
    if (kind === 'tab') { this.tab = arg; this.note = ''; if (arg === 'guide' && this.fresh) { this.chapter = this.fresh; this.fresh = ''; } }
    else if (kind === 'guide') this.chapter = arg;
    else if (kind === 'gpart') this.gpart = (this.gpart || 0) + Number(arg);
    // быстрое меню: qslot — выбрать место, qset — положить в него вещь или проект, qclear — очистить
    else if (kind === 'qslot') this.qsel = Number(arg);
    else if (kind === 'qwheel') {
      // показать другое колесо: выбранным становится его первое пустое место
      const base = Number(arg) ? QUICK_RING : 0, free = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => base + k).filter((i) => !quickNav(i));
      this.qsel = free.find((i) => !p.quick[i]) ?? free[0];
    }
    else if (kind === 'qpage') this.quickPage += Number(arg);
    else if (kind === 'qclear') p.setQuick(this.qsel, null);
    else if (kind === 'qset') {
      ok = p.setQuick(this.qsel, arg);
      // дальше — следующее пустое место того же колеса, если оно есть
      if (ok) for (let k = 1, base = this.qsel - (this.qsel % QUICK_RING); k < QUICK_RING; k++) { const i = base + ((this.qsel + k) % QUICK_RING); if (!p.quick[i] && !quickNav(i)) { this.qsel = i; break; } }
    }
    // макеты завода и вид сверху (вкладка LAYOUTS)
    else if (kind === 'ltop') {
      const T = this.game.top, was = T.on;
      T.toggle(this.game.ctl || { vr: false, yaw: 0 });
      if (T.on !== was) { this.sfx.click(); this.hooks.close(); return z.id; }
      ok = false;
    } else if (kind === 'lcut') ok = this.game.top.cutStep(Number(arg));
    else if (kind === 'lsave') { const l = this.game.top.saveSel(); if (l) { this.laySel = l.id; this.layIcons = false; } else ok = false; }
    else if (kind === 'lclear') this.game.top.clearSel();
    else if (kind === 'lsel') { this.laySel = Number(arg); this.layIcons = false; }
    // лист макета: ledit — открыть выбранный макет, lnew — пустой лист, ed — всё, что на самом листе
    else if (kind === 'ledit' || kind === 'lnew') { this.note = ''; this.layIcons = false; ok = this.edit.open(kind === 'ledit' ? p.layoutOf(this.laySel) : null); }
    else if (kind === 'ed') ok = this.edit.on && this.edit.click(arg);
    else if (kind === 'licon') { this.layIcons = !this.layIcons; this.layPage = 0; }
    else if (kind === 'lipage') this.layPage += Number(arg);
    else if (kind === 'lico') {
      const l = p.layoutOf(this.laySel);
      if (l && ITEMS[arg]) { l.icon = arg; this.layIcons = false; p.changed = true; this.game.save(); } else ok = false;
    } else if (kind === 'lquick') {
      // макет — на первое свободное место быстрого меню; уже там — убрать
      const e = `build:${layoutKey(this.laySel)}`, at = p.quick.indexOf(e), free = p.quick.findIndex((q, i) => !q && !quickNav(i));
      if (at >= 0) p.setQuick(at, null);
      else if (free < 0) { this.note = 'Both quick wheels are full: clear a place on the QUICK tab'; ok = false; }
      else ok = p.setQuick(free, e);
    }
    else if (kind === 'bcat') { this.bookCat = arg; this.bookPage = 0; }
    else if (kind === 'kpage') this.bookPage += Number(arg);
    else if (kind === 'bsel') { this.bookItem = arg; this.note = ''; }
    else if (kind === 'book') {
      // ссылка на карточку предмета — с любой вкладки; BACK вернёт туда, откуда пришли
      if (this.tab !== 'book' || this.bookItem !== arg) { this.trail.push({ tab: this.tab, item: this.bookItem }); if (this.trail.length > 40) this.trail.shift(); }
      this.tab = 'book'; this.bookItem = arg; this.seek = true; this.note = '';
    } else if (kind === 'bback') {
      const e = this.trail.pop();
      if (e) { this.tab = e.tab; if (e.tab === 'book') { this.bookItem = e.item; this.seek = true; } }
    } else if (kind === 'bcraft') {
      // карточка → тот же рецепт на вкладке CRAFT
      const r = recipeById(Number(arg));
      this.tab = 'craft'; this.cat = r.cat; this.recipe = r; this.note = '';
      this.page = Math.floor(Math.max(0, RECIPES.filter((q) => q.cat === r.cat && p.knows(q)).indexOf(r)) / 30);
    }
    else if (kind === 'cat') { this.cat = arg; this.page = 0; this.recipe = null; }
    else if (kind === 'page') this.page += Number(arg);
    else if (kind === 'bpage') this.bagPage += Number(arg);
    else if (kind === 'bfil') { this.bagFilter = BAG_FILTERS.some((f) => f[0] === arg) ? arg : 'all'; this.bagPage = 0; }
    else if (kind === 'bside') this.bside = arg === 'factory' ? 'factory' : 'shop';
    else if (kind === 'npage') this.benchPage += Number(arg);
    else if (kind === 'sheet') this.sheet = Number(arg);
    else if (kind === 'rec') { this.recipe = recipeById(Number(arg)); this.note = ''; }
    else if (kind === 'item') { this.item = arg; this.note = ''; }
    else if (kind === 'slot') { if (p.equip[arg]) this.item = p.equip[arg]; else ok = false; }
    else if (kind === 'belt') {
      const i = Number(arg), s = this.sel();
      if ((this.tab === 'bag' || this.tab === 'bench') && s && p.hotbar[i] !== s.key && this.holdable(s.it)) p.toHotbar(s.key, i);
      else { p.select(i); this.game?.setBuild(null); }
    } else if (kind === 'build') {
      // проект машины, разборщик, рамка выделения или макет — сразу в руку, меню закрывается
      const tool = arg === 'dismantle' || arg === 'select' || arg.startsWith('layout:');
      const lock = tool ? null : this.game.planLock(arg);
      const lack = tool ? null : BUILD[arg].find(([id, n]) => p.count(id) < n);
      if (lock) { this.note = lock.research ? `${ITEMS[arg].name} ${this.game.lockText(lock)}` : `${ITEMS[arg].name} needs the blueprint "${lock.name}": bunkers ${BUNKER.where}`; ok = false; } else if (lack) { this.note = `Not enough ${ITEMS[lack[0]].name.toLowerCase()}: ${p.count(lack[0])} of ${lack[1]}`; ok = false; } else {
        this.game.setBuild(arg);
        this.note = '';
        this.sfx.click();
        this.hooks.close();
        return z.id;
      }
    } else if (kind === 'perk') ok = p.learn(arg);
    else if (kind === 'rbr' || kind === 'rnode' || kind === 'rdo') ok = researchClick(this, kind, arg);
    else if (kind === 'forge') ok = this.forgeAct(arg);
    else if (kind === 'clim') ok = this.chestLimit(arg);
    else if (kind === 'cpin') ok = this.chestPin(Number(arg));
    else if (kind === 'craft') ok = this.craft(arg);
    else if (kind === 'fq') ok = this.queueAct(arg);
    else if (kind === 'act') ok = this.act(arg);
    else if (kind === 'bench' || kind === 'pfix' || kind === 'pswap' || kind === 'pout' || kind === 'pmag' || kind === 'patt') ok = this.bench(kind, arg, doom);
    else if (kind === 'doom') { if (doom === arg) ok = arg === 'lay' || arg === 'lsel' ? this.layoutDoom(arg) : this.destroy(arg); else { this.doom = arg; this.note = ''; } }
    else if (kind === 'amt') this.amt = arg;
    else if (kind === 'put' || kind === 'take' || kind === 'takeg' || kind === 'takeall') ok = this.move(kind, arg);
    else if (kind[0] === 'm' && this.machine) ok = this.machineAct(kind, arg);
    else if (kind === 'close') { this.sfx.click(); this.hooks.close(); return z.id; }
    else if (kind === 'opt' && arg === 'edges') { this.game.setEdges((this.game.edges + 1) % 3); this.note = ['Block edges off: sharp plain cubes, fastest', 'Block edges lite: bevels and corner shadows', 'Block edges full: bevels, corner shadows and soft ground seams'][this.game.edges]; ok = true; }
    else if (kind === 'opt') { this.game.setTextures(!this.game.textures); this.note = this.game.textures ? 'Photo textures on' : 'Photo textures off: plain colours, fastest'; ok = true; }
    if (ok) this.sfx.click(); else this.sfx.deny();
    const id = z.id;
    // после щелчка под указателем может не оказаться ни кнопки, ни плитки: подсветка и подпись прежних не остаются
    this.over = null;
    this.hl.visible = false;
    this.tip.mesh.visible = false;
    this.draw();
    this.hover(this.u, this.v);
    return id;
  }

  // Открыт ли лист макета (не выбор предмета на нём): тогда стик и клавиши двигают поле (main.js).
  sheetOpen() { return this.visible && this.tab === 'layout' && this.edit.on && !this.edit.pick; }
  // Сдвиг поля листа: x, y — отклонение стика; нули — стик отпущен.
  editPan(dt, x, y) {
    if (!this.edit.pan(x, y, dt)) return;
    this.draw();
    this.hover(this.u, this.v);
  }

  // Лист макета берут хватом (на экране — правой кнопкой) и тащат: on — кнопка зажата; (u, v) — куда на панели
  // показывает рука с хватом (null — мимо панели). true — лист в руке.
  editGrab(on, u = null, v = null) {
    const e = this.edit;
    if (!on || !this.sheetOpen()) { e.drop(); this.grabOn = false; return false; }
    if (u === null) return !!e.held;
    if (!this.grabOn) { this.grabOn = true; return e.grab(u * W, v * Hh); }      // взять можно только в момент нажатия
    if (e.drag(u * W, v * Hh)) { this.draw(); this.hover(this.u, this.v); }
    return !!e.held;
  }
  // Где луч встречает панель: [u, v] или null. Подсветку не трогает (её ведёт point).
  rayUV(origin, dir) {
    this.ray.set(origin, dir);
    const hit = this.ray.intersectObject(this.p.mesh, false)[0];
    return hit ? [hit.uv.x, 1 - hit.uv.y] : null;
  }

  // Кнопка поворота при открытом меню (R, в шлеме — A): на листе макета поворачивает выбранную деталь.
  turnKey() {
    if (!this.visible || this.tab !== 'layout' || !this.edit.on || this.edit.pick) return false;
    this.edit.click('turn');
    this.sfx.click();
    this.draw();
    return true;
  }

  // Второе нажатие подряд: 'lay' — удалить выбранный макет, 'lsel' — разобрать всё выделенное.
  layoutDoom(arg) {
    const p = this.player, g = this.game;
    if (arg === 'lsel') {
      const n = g.top.dismantleSel();
      this.note = n ? `Dismantled: ${n} — the parts are in your bag` : '';
      return n > 0;
    }
    const id = this.laySel;
    if (!p.dropLayout(id)) return false;
    if (g.build === layoutKey(id)) g.setBuild(null);
    this.layIcons = false;
    g.save();
    return true;
  }

  holdable(it) { return ['tool', 'weapon', 'gun', 'bow', 'block', 'light', 'station', 'machine', 'food', 'throw'].includes(it.kind); }

  // Все станки вида, нужного рецепту r, в досягаемости — от ближнего.
  furnaces(r) { return (r?.at && (this.near.all?.get(r.at) || (this.near.has(r.at) ? [this.near.get(r.at)] : []))) || []; }

  // Очередь печи s по группам одинаковых партий подряд: [{ r — рецепт, i — с какой партии, n — сколько их }].
  queueGroups(s) {
    const out = [];
    s.queue.forEach((id, i) => {
      const last = out[out.length - 1];
      if (last && last.r.id === id && i > 0) last.n++; else out.push({ r: recipeById(id), i, n: 1 });
    });
    // первая партия уже плавится — она идёт отдельной строкой
    if (out.length && out[0].n > 1) out.splice(0, 1, { r: out[0].r, i: 0, n: 1 }, { r: out[0].r, i: 1, n: out[0].n - 1 });
    return out;
  }

  // Кнопки очереди: open, back, all — снять всё, del:печь:с какой партии:сколько.
  queueAct(arg) {
    const p = this.player, fs = this.furnaces(this.recipe), [op, a, b, c] = arg.split(':');
    if (op === 'open') { this.queueOpen = fs.some((s) => s.queue.length); return this.queueOpen; }
    if (op === 'back') { this.queueOpen = false; return true; }
    let n = 0;
    if (op === 'all') for (const s of fs) { n += s.queue.length; this.game.stations.unqueue(s, 0, s.queue.length, p); }
    else if (op === 'del' && fs[Number(a)]) { const s = fs[Number(a)], k = Math.min(Number(c), s.queue.length - Number(b)); if (k > 0) { n = k; this.game.stations.unqueue(s, Number(b), k, p); } }
    if (!n) return false;
    p.changed = true;
    this.noteColor = '';
    this.note = `${n} batch${n === 1 ? '' : 'es'} taken off the queue: the materials are back in the bag, the fuel stays in the furnace`;
    if (!fs.some((s) => s.queue.length)) this.queueOpen = false;
    this.game.save();
    return true;
  }

  // Очередь печей рядом вместо страницы рецепта: что плавится, что ждёт, сколько осталось; строку можно снять.
  drawQueue(dx, r) {
    const fs = this.furnaces(r), name = STATIONS[r.at].name, mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    this.text(`${name} queue`, dx, 142, 36, '#ffffff', 'left', 520, 800);
    this.text('✕ takes a line off: its materials go back to the bag', dx, 178, 20, 'rgba(160,190,215,0.85)', 'left', 520, 600);
    let y = 214, rows = 0;
    const ROWS = 9;
    fs.forEach((s, si) => {
      if (y > MENU_BOTTOM - 170 || rows >= ROWS) return;
      const groups = this.queueGroups(s), left = Stations.left(s);
      this.text(`${fs.length > 1 ? `${name} ${si + 1}` : name}${s.g ? ` · ${GRADES[s.g].name}` : ''}`, dx, y + 8, 26, GRADES[s.g || 0].color, 'left', 300, 800);
      this.text(groups.length ? `${s.queue.length} to go · ${mmss(left)}` : 'idle', dx + 520, y + 8, 24, groups.length ? '#ffd24a' : 'rgba(160,190,215,0.85)', 'right', 220, 700);
      y += 36;
      groups.forEach((q, gi) => {
        if (rows >= ROWS) return;
        if (rows === ROWS - 1 && gi < groups.length - 1) { this.text(`… and ${s.queue.length - q.i} more`, dx + 56, y + 14, 24, 'rgba(200,215,235,0.8)'); rows++; y += 50; return; }
        const it = ITEMS[q.r.out], now = q.i === 0;
        drawIcon(this.p.ctx, it, dx, y - 16, 44);
        this.text(`${it.name} × ${q.r.n * q.n}`, dx + 56, y + 14, 26, now ? '#ffffff' : 'rgba(225,235,245,0.9)', 'left', 280);
        this.text(now ? `smelting ${Math.round(Math.min(1, s.t / q.r.time) * 100)}%` : `${q.n} batch${q.n === 1 ? '' : 'es'}`, dx + 448, y + 14, 22, now ? '#ffd24a' : 'rgba(160,190,215,0.85)', 'right', 150, 700);
        this.button(dx + 462, y - 18, 58, 46, `fq:del:${si}:${q.i}:${q.n}`, '✕', { size: 24, r: 10 });
        rows++; y += 50;
      });
      y += 10;
    });
    const by = Math.min(Hh - 170, Math.max(y + 10, 640));
    this.button(dx, by, 250, 74, 'fq:back', 'BACK', { size: 32 });
    this.button(dx + 262, by, 258, 74, 'fq:all', 'CLEAR ALL', { size: 30 });
  }

  craft(arg) {
    const r = this.recipe, p = this.player;
    if (!r) return false;
    const miss = p.missing(r, this.near);
    if (miss) { this.note = miss; return false; }
    const want = arg === 'max' ? 999 : Number(arg);
    let n = 0;
    p.made.length = 0;
    while (n < want && p.craft(r, this.near)) n++;
    if (!n) return false;
    const made = p.made.splice(0);
    if (made.length) {
      // вышли вещи: сказать, какого грейда лучшая, и прозвенеть по ней
      const best = made.reduce((a, b) => (b.g > a.g ? b : a));
      this.note = made.length > 1 ? `Made ${made.length} × ${ITEMS[r.out].name} — best: ${GRADES[best.g].name}` : `Made: ${GRADES[best.g].name} ${ITEMS[r.out].name}`;
      this.noteColor = GRADES[best.g].color;
      this.item = keyOf(best);
      this.sfx.grade(best.g);
      return true;
    }
    this.noteColor = '';
    this.note = r.fuel ? `${n} × ${ITEMS[r.out].name} — smelting…` : `Made ${n * r.n} × ${ITEMS[r.out].name}`;
    this.sfx.craft();
    return true;
  }

  act(arg) {
    const p = this.player, s = this.sel();
    if (!s) return false;
    if (arg === 'equip') { p.toggleEquip(s.key); this.sfx.equip(); return true; }
    if (arg === 'main') { const ok = p.setMain(p.equip.main === s.key ? null : s.key); if (ok) this.sfx.equip(); return ok; }
    if (arg === 'belt') { p.toHotbar(s.key); return true; }
    if (arg === 'eat') return this.hooks.eat(s.key);
    if (arg === 'load' && s.q) {
      const n = p.loadMag(s.q);
      this.note = n ? `Loaded ${n} × ${ITEMS[s.q.a].name}` : s.q.n >= magCap(s.q, s.it) ? 'The magazine is full' : 'No rounds for it in the bag';
      return n > 0;
    }
    if (arg === 'unload' && s.q?.n) { p.add(s.q.a, s.q.n); s.q.n = 0; s.q.f = 0; return true; }
    // лук: следующий вид стрел из тех, что есть; фонарь: включить и выключить
    if (arg === 'arrow' && s.q) { const a = p.cycleArrow(s.q); this.note = a ? `Arrows: ${ITEMS[a].name}` : 'No arrows in the bag'; return !!a; }
    if (arg === 'lamp') return this.hooks.lamp();
    if (arg === 'bowhand') return this.hooks.bowHand();
    return false;
  }

  // Верстак: сборка оружия, ремонт, доводка, переплавка, чистка.
  bench(kind, arg, doom) {
    const p = this.player, s = this.sel(), q = s?.q;
    this.noteColor = '';
    if (arg === 'loadall') {
      const n = p.loadAll();
      this.note = n ? `Loaded ${n} rounds into magazines` : 'Nothing to load';
      return n > 0;
    }
    if (!q) return false;
    if (kind === 'patt' || (kind === 'pout' && arg === 'att')) {
      // обвес: поставить следующий из сумки (несколько видов идут по кругу) или снять
      if (!q.parts) return false;
      if (kind === 'pout') { const was = q.att; if (!p.pullAtt(q)) return false; this.note = `${ITEMS[was.id]?.name || 'Add-on'} is in the bag`; return true; }
      const a = p.swapAtt(q);
      if (!a) { this.note = `No other add-on for the ${ITEMS[q.id].name.toLowerCase()} in the bag`; return false; }
      this.note = `${ITEMS[a.id].name} is on the ${ITEMS[q.id].name.toLowerCase()}`;
      return true;
    }
    if (kind === 'pout' || kind === 'pmag') {
      // вынуть деталь или магазин; вставить магазин
      if (!q.parts) return false;
      if (kind === 'pmag') { if (!p.putMag(q)) { this.note = 'No spare magazine in the bag'; return false; } this.note = 'Magazine in'; return true; }
      if (!p.pullPart(q, arg)) return false;
      this.note = `${arg === 'mag' ? 'Magazine' : PART_LABEL[arg]} is in the bag`;
      return true;
    }
    if (kind === 'pfix' || kind === 'pswap') {
      if (!q.parts) return false;
      if (kind === 'pfix') { const e = p.repair(q.parts[arg]); this.note = e || `${PART_LABEL[arg]} repaired`; return !e; }
      if (!p.swapPart(q, arg)) { this.note = `No spare ${PART_LABEL[arg].toLowerCase()} in the bag`; return false; }
      this.note = `${PART_LABEL[arg]} is in the ${ITEMS[q.id].name.toLowerCase()}`;
      return true;
    }
    if (arg === 'repair') { const e = p.repair(q); this.note = e || 'Repaired'; return !e; }
    if (arg === 'clean') { const e = p.clean(q); this.note = e || 'Cleaned'; return !e; }
    if (arg === 'strip') { if (!p.strip(q)) return false; this.note = 'Parts are in the bag — the frame stays'; return true; }
    if (arg === 'merge') {
      const n = p.merge(q);
      if (!n) { this.note = `Refining needs ${MERGE_N} of the same grade`; return false; }
      this.item = keyOf(n);
      this.note = `Refined: ${GRADES[n.g].name} ${ITEMS[n.id].name}`;
      this.noteColor = GRADES[n.g].color;
      this.sfx.grade(n.g);
      return true;
    }
    if (arg === 'recycle') {
      // переплавка — со второго нажатия, как уничтожение
      if (doom !== 'recycle') { this.doom = 'recycle'; this.note = ''; return true; }
      const got = p.recycle(q);
      if (!got) return false;
      this.item = null;
      this.note = got[1] ? `Recycled: +${got[1]} ${ITEMS[got[0]].name}` : 'Recycled: nothing worth keeping';
      return true;
    }
    return false;
  }

  // Навсегда убирает из сумки выбранное: вещь, одну штуку из стопки или всю стопку.
  destroy(arg) {
    const p = this.player, s = this.sel();
    if (!s) return false;
    if (s.q) {
      if (s.q.parts && !p.bare(s.q)) return false;   // оружие с деталями не уничтожают, а разбирают
      if (s.q.n) p.add(s.q.a, s.q.n);
      p.take(s.q);
      this.note = `Destroyed ${s.it.name}`;
      this.item = null;
      return true;
    }
    const n = arg === 'one' ? 1 : p.count(s.key);
    p.remove(s.key, n);
    this.note = `Destroyed ${n} × ${s.it.name}`;
    return true;
  }

  // Сундук: put — из сумки в сундук, take — обратно (takeg — вещь по её месту в сундуке), takeall — забрать всё.
  move(kind, arg) {
    const p = this.player, c = this.chest;
    if (!c) return false;
    this.note = '';
    if (kind === 'takeall') {
      if (!c.items.length && !c.gear.length) return false;
      for (const [i, n] of [...c.items]) p.unstow(c, i, n);
      for (const q of [...c.gear]) p.unstowInst(c, q);
      return true;
    }
    if (kind === 'takeg') return p.unstowInst(c, c.gear[Number(arg)]);
    // по сколько: 1, 10, половина или всё — от той плитки, по которой щёлкнули. В сундуке плитка — одна ячейка
    // (одна пачка): «всё» забирает её, а не все пачки этого вида; в сумке плитка — весь запас вида
    const amount = (have) => (this.amt === 'all' ? have : this.amt === 'half' ? Math.ceil(have / 2) : Math.min(have, Number(this.amt)));
    if (kind === 'take') { const [id, cell] = arg.split(':'); return p.unstow(c, id, amount(Number(cell) || Infinity)) > 0; }
    const n = amount(p.count(arg));
    const q = p.byKey(arg);
    if (q) { if (p.stowInst(c, q)) return true; } else {
      // в сундук входит столько, сколько помещается в его ячейки
      const want = Math.min(n, p.count(arg)), moved = p.stow(c, arg, n);
      if (moved > 0) { if (moved < want) this.note = c.sec ? `Only ${moved} fit: its section is full` : `Only ${moved} fit: the chest is full`; return true; }
    }
    this.note = c.sec ? `No room for it: ${CHEST_SEC.secs} kinds, ${CHEST_SEC.cells} cells each` : 'The chest is full';
    return false;
  }

  // Сундук с разделами: закрепить раздел i за видом, который в нём лежит, или снять закрепление.
  chestPin(i) {
    const c = this.chest;
    if (!c?.sec) return false;
    const id = chestSecs(c)[i], pins = c.pins ? [...c.pins] : [];
    while (pins.length < CHEST_SEC.secs) pins.push(null);
    if (pins[i]) pins[i] = null; else if (id) pins[i] = id; else return false;
    if (pins.some(Boolean)) c.pins = pins; else delete c.pins;
    if (this.player) this.player.changed = true;
    return true;
  }

  // Предел ячеек сундука для конвейеров и машин: mode — включить или бросить выбор, off — снять предел,
  // номер ячейки — автоматика заполняет ячейки с первой по эту включительно.
  chestLimit(arg) {
    const c = this.chest;
    if (!c) return false;
    this.note = '';
    if (arg === 'mode') { this.limMode = !this.limMode; return true; }
    this.limMode = false;
    const n = arg === 'off' ? 0 : Number(arg) + 1;
    c.lim = n >= CHEST_SLOTS ? 0 : n;
    if (this.player) this.player.changed = true;
    return true;
  }

  // Машина завода: mput — из сумки в машину; mtake — забрать готовое (out), сырьё (in) или коронку (bit);
  // mrec — рецепт; mkeep — сколько держать в сундуке впереди; more — какую руду бурить; mgrade — что плавить.
  machineAct(kind, arg) {
    const f = this.factory, e = this.machine, p = this.player;
    this.note = '';
    this.sig = '';
    const give = (id, n) => p.add(id, n), giveInst = (q) => p.give(q);
    // разветвитель: mside — выбрать выход; mfadd — вещь в его список; mfdel — убрать из списка
    if ((kind === 'mside' || kind === 'mfadd') && !this.player.plans.has('sort')) return false;
    if (kind === 'mside') { const s = Number(arg); this.side = this.side === s ? -1 : s; return true; }
    if (kind === 'mfadd') {
      const q = p.byKey(arg), id = q ? q.id : arg, a = e.filt?.[this.side] || [];
      if (this.side < 0) return false;
      if (a.includes(id)) { this.note = 'Already on this list'; return false; }
      if (!f.setFilter(e, this.side, id, true)) { this.note = `An output takes ${FCFG.sideList} kinds at most`; return false; }
      return true;
    }
    if (kind === 'mfdel') { const i = arg.indexOf(':'); return f.setFilter(e, Number(arg.slice(0, i)), arg.slice(i + 1), false); }
    // метка грейда у выхода разветвителя: по кругу — без метки, от хорошего, от отличного, от эпического
    if (kind === 'mgmin') { if (!this.player.plans.has('sort')) return false; const s = Number(arg); f.setGrade(e, s, ((e.gmin?.[s] || 0) + 1) % 4); return true; }
    // загрузчик: moadd — вещь в его список, model — убрать
    if (kind === 'moadd') {
      const q = p.byKey(arg), id = q ? q.id : arg;
      if (e.only?.includes(id)) { this.note = 'Already on the list'; return false; }
      if (!f.setOnly(e, id, true)) { this.note = `A loader takes ${FCFG.onlyList} kinds at most`; return false; }
      return true;
    }
    if (kind === 'model') return f.setOnly(e, arg, false);
    if (kind === 'mput') {
      const q = p.byKey(arg), id = q ? q.id : arg;
      const no = () => { this.note = e.kind === 'loader' ? 'A loader holds nothing' : `The ${MACHINES[e.kind].name.toLowerCase()} does not take that now`; return false; };
      if (q) {
        if (!f.accepts(e, id, q)) return no();
        p.take(q);
        f.insert(e, id, q);
        return true;
      }
      const have = p.count(id), n = f.put(e, id, this.amt === 'all' ? have : this.amt === 'half' ? Math.ceil(have / 2) : Math.min(Number(this.amt), have));
      if (!n) return no();
      p.remove(id, n);
      return true;
    }
    if (kind === 'mtake') {
      if (arg === 'bit') { const q = f.takeBit(e); if (q) p.give(q); return !!q; }
      if (arg === 'spent') return f.takeSpent(e, giveInst) > 0;
      return (arg === 'out' ? f.takeOut(e, give, giveInst) : f.takeIn(e, give, giveInst)) > 0;
    }
    if (kind === 'mrec') { f.setRecipe(e, Number(arg)); return true; }
    if (kind === 'mgrp') { f.setGroup(e, arg); return true; }
    if (kind === 'mturn') { this.game.turn(e); return true; }
    if (kind === 'mkeep') { e.keep = Number(arg); return true; }
    if (kind === 'mbitkeep') { f.setKeepBit(e, arg === '1'); return true; }
    if (kind === 'more') { f.setOre(e, arg); return true; }
    if (kind === 'mgrade') { e.maxG = Number(arg); return true; }
    return false;
  }

  // Сумка по порядку: сначала вещи (оружие, инструменты, магазины, броня, детали, станки — лучшие первыми),
  // потом стопки. Возвращает ключи.
  gearList() {
    const order = ['gun', 'bow', 'tool', 'weapon', 'mag', 'armor', 'lamp', 'part', 'bit', 'station', 'machine'];
    return [...this.player.gear].sort((a, b) => {
      const A = ITEMS[a.id], Bq = ITEMS[b.id];
      return order.indexOf(A.kind) - order.indexOf(Bq.kind) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) || b.g - a.g || b.d / b.c - a.d / a.c;
    });
  }

  bagList() {
    const order = ['ammo', 'arrow', 'light', 'food', 'block', 'machine', 'mat'];
    const stacks = [...this.player.inv.keys()].sort((a, b) => order.indexOf(ITEMS[a].kind) - order.indexOf(ITEMS[b].kind) || (a < b ? -1 : 1));
    return [...this.gearList().map(keyOf), ...stacks];
  }

  // ---- рисование

  zone(x, y, w, h, id) { this.zones.push({ x, y, w, h, id }); }

  button(x, y, w, h, id, label, o = {}) {
    const { ctx } = this.p;
    rr(ctx, x, y, w, h, o.r ?? 14);
    ctx.fillStyle = o.bad ? '#c8372d' : o.on ? '#35c8f5' : o.go ? '#19c97a' : o.off ? 'rgba(40,46,60,0.7)' : 'rgba(24,34,56,0.92)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = o.bad ? '#ffd0c8' : o.on ? '#ffffff' : o.go ? '#d6ffe9' : o.warn ? 'rgba(255,138,122,0.75)' : 'rgba(120,200,255,0.5)';
    ctx.stroke();
    ctx.fillStyle = o.bad ? '#ffffff' : o.on || o.go ? '#04131f' : o.off ? 'rgba(255,255,255,0.35)' : o.warn ? '#ffb3a6' : '#ffffff';
    ctx.font = `800 ${o.size || 30}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 2, w - 16);
    if (!o.off) this.zone(x, y, w, h, id);
  }

  tile(x, y, s, it, o = {}) {
    const { ctx } = this.p;
    rr(ctx, x, y, s, s, 14);
    ctx.fillStyle = o.sel ? 'rgba(60,110,90,0.95)' : 'rgba(18,24,40,0.9)';
    ctx.fill();
    ctx.lineWidth = o.sel ? 4 : o.q ? 3 : 2;
    ctx.strokeStyle = o.sel ? '#7dffb0' : o.q ? GRADES[o.q.g].color : o.mark ? '#ffd24a' : 'rgba(120,200,255,0.3)';
    ctx.stroke();
    if (o.q && o.sel) { rr(ctx, x + 5, y + 5, s - 10, s - 10, 10); ctx.lineWidth = 3; ctx.strokeStyle = GRADES[o.q.g].color; ctx.stroke(); }
    if (!it) return;
    this.tips.push({ x, y, s, it, q: o.q || null, count: o.count });
    ctx.globalAlpha = o.dim ? 0.32 : 1;
    drawIcon(ctx, it, x + s * 0.14, y + s * 0.1, s * 0.72);
    ctx.globalAlpha = 1;
    if (o.count !== undefined && o.count !== 1) {
      ctx.font = `800 ${Math.round(s * (o.cf || 0.23))}px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(String(o.count), x + s - 8, y + s - 9);
      // у вещи с грейдом число — не «сколько штук», а патроны в ней: оно жёлтое, чтобы не читалось как пачка
      ctx.fillStyle = o.dim ? 'rgba(255,255,255,0.5)' : o.q ? '#ffd24a' : '#ffffff';
      ctx.fillText(String(o.count), x + s - 8, y + s - 9);
    }
    if (o.q) drawWear(ctx, o.q, x + 9, y + s - 15, s - 18, 8);
    if (o.tag) {
      ctx.font = `800 ${Math.round(s * 0.17)}px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = o.tagColor || '#ffd24a';
      ctx.fillText(o.tag, x + 8, y + 7);
    }
  }

  // Плитка по ключу сумки: стопка — с числом, вещь — в рамке грейда, с полоской прочности.
  keyTile(x, y, s, key, o = {}) {
    const p = this.player, q = p.byKey(key), it = p.itemOf(key);
    if (!q) { this.tile(x, y, s, it, { ...o, count: p.count(key) }); return; }
    this.instTile(x, y, s, q, { ...o, mark: p.equip.head === key || p.equip.chest === key || p.equip.main === key || p.equip.lamp === key });
  }

  instTile(x, y, s, q, o = {}) {
    const it = ITEMS[q.id];
    const n = q.parts ? (q.mag?.n || 0) + (q.ch ? 1 : 0) : it.kind === 'mag' ? q.n || 0 : undefined;
    const part = q.parts && !gunWhole(q);              // оружие, в котором не все детали
    this.tile(x, y, s, it, { ...o, q, count: n === undefined ? undefined : n || '0', tag: part ? 'PARTS?' : o.mark ? 'ON' : q.fx.length ? '✦' : '', tagColor: part ? '#ff8a7a' : o.mark ? '#ffd24a' : GRADES[q.g].color });
  }

  text(str, x, y, size, color = '#ffffff', align = 'left', max = 520, weight = 700) {
    const { ctx } = this.p;
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y, max);
  }

  // Строка длиннее ширины переносится по словам; возвращает y следующей строки.
  wrap(str, x, y, size, color, max, lh = size * 1.25) {
    const { ctx } = this.p;
    ctx.font = `600 ${size}px ${FONT}`;
    let line = '';
    for (const word of str.split(' ')) {
      const t = line ? `${line} ${word}` : word;
      if (ctx.measureText(t).width > max && line) { this.text(line, x, y, size, color, 'left', max, 600); y += lh; line = word; } else line = t;
    }
    if (line) { this.text(line, x, y, size, color, 'left', max, 600); y += lh; }
    return y;
  }

  // Картинки куска в руке: холсты «не встанет» и «встанет» одного размера.
  ghostSet(no, ok) {
    [no, ok].forEach((canvas, i) => {
      this.ghostTex[i]?.dispose();
      const t = this.ghostTex[i] = new THREE.CanvasTexture(canvas);
      t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
    });
  }

  // Показать кусок: прямоугольник (x, y, w, h) холста меню; (u0, v0)–(u1, v1) — какая часть картинки в него
  // попадает (доли от её левого верхнего угла): то, что вышло за поле, не рисуется.
  ghostPlace(ok, x, y, w, h, u0, v0, u1, v1) {
    const g = this.ghost, t = this.ghostTex[ok ? 1 : 0];
    if (!t) return;
    t.offset.set(u0, 1 - v1); t.repeat.set(u1 - u0, v1 - v0);
    if (g.material.map !== t) { g.material.map = t; g.material.needsUpdate = true; }
    g.scale.set((w / W) * PW, (h / Hh) * PH, 1);
    g.position.set(((x + w / 2) / W - 0.5) * PW, (0.5 - (y + h / 2) / Hh) * PH, 0.002);
    g.visible = true;
  }

  draw() {
    if (!this.group.visible) return;
    const { ctx, tex } = this.p, p = this.player;
    this.ghost.visible = false;       // лист макета покажет его снова, если кусок в руке
    this.zones.length = 0;
    this.tips.length = 0;
    this.overTip = null;
    ctx.clearRect(0, 0, W, Hh);
    rr(ctx, 4, 4, W - 8, Hh - 8, 30);
    ctx.fillStyle = 'rgba(8,12,24,0.93)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(120,200,255,0.55)';
    ctx.stroke();

    // вкладка BUILD появляется с первым проектом (верстак), LAYOUTS — со своим исследованием (research.js);
    // точка на RESEARCH — есть что открыть сейчас
    const tabs = ['craft', 'research'], building = p.buildOpen();
    if (building) tabs.push('build');
    if (p.feat('layouts')) tabs.push('layout');
    tabs.push('quick', 'bag');
    if (this.benchTab()) tabs.push('bench'); else if (this.tab === 'bench') this.tab = 'bag';
    tabs.push('guide', 'book');
    if (this.chest) tabs.push('chest');
    if (this.machine) tabs.push('machine');
    if ((this.tab === 'build' && !building) || (this.tab === 'layout' && !p.feat('layouts'))) this.tab = 'research';
    // Вкладка — значок; имя написано только на выбранной, у остальных оно в подсказке под лучом (label). Выбранная
    // шире и растёт вправо от своего места, так что нажатая вкладка остаётся под лучом, куда бы ни сдвинулись
    // остальные. Точка в углу: на RESEARCH — есть что открыть сейчас, на GUIDE — новая страница.
    let nx = 24;
    for (const id of tabs) {
      const on = this.tab === id || (id === 'bag' && this.tab === 'skills'), w = on ? TAB_ON : TAB_W, T = TABS[id];
      rr(ctx, nx, 20, w, 64, 14);
      ctx.fillStyle = on ? '#35c8f5' : 'rgba(24,34,56,0.92)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = on ? '#ffffff' : 'rgba(120,200,255,0.5)';
      ctx.stroke();
      drawIcon(ctx, T, nx + (on ? 12 : (w - 52) / 2), 26, 52);
      if (on) {
        ctx.font = `800 24px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#04131f';
        ctx.fillText(T.name, nx + 74, 54, w - 88);
      }
      if (id === 'research' ? researchReady(p) : id === 'guide' && this.fresh) {
        ctx.beginPath(); ctx.arc(nx + w - 15, 35, 8, 0, 6.2832);
        ctx.fillStyle = '#ffd24a'; ctx.fill();
        ctx.lineWidth = 3; ctx.strokeStyle = '#10202e'; ctx.stroke();
      }
      this.zone(nx, 20, w, 64, `tab:${id}`);
      nx += w + 8;
    }
    this.button(W - 96, 20, 72, 64, 'close', '✕', { size: 34 });
    // фото-материалы: выключатель для тех, кому важнее частота кадров
    this.button(W - 96 - 8 - 132, 20, 132, 30, 'opt:tex', this.game.textures ? 'TEX ON' : 'TEX OFF', { on: this.game.textures, size: 19 });
    // рёбра кубов: скос, тень внутренних углов, мягкий стык пород
    this.button(W - 96 - 8 - 132, 54, 132, 30, 'opt:edges', ['EDGES OFF', 'EDGES LITE', 'EDGES FULL'][this.game.edges], { on: this.game.edges > 0, size: 19 });
    // станки рядом — в две-три строки справа от вкладок
    nx += 6;
    const near = [...this.near.keys()].map((k) => STATIONS[k].tag || STATIONS[k].name), tight = W - 256 - nx < 300;
    this.wrap(near.length ? `Near: ${near.join(', ')}` : tight ? 'No bench near' : 'No bench near: hand recipes only', nx, tight ? 40 : 46, tight ? 18 : 21, near.length ? '#9ff0c0' : 'rgba(200,215,235,0.7)', W - 256 - nx, tight ? 22 : 27);

    // Ошибка в одной вкладке не должна оставлять игрока без меню: вкладки и пояс остаются, а на месте вкладки —
    // текст ошибки (в шлеме его больше негде прочитать).
    try {
      if (this.tab === 'chest' && this.chest) this.drawChest();
      else if (this.tab === 'machine' && this.machine) this.drawMachine();
      else if (this.tab === 'craft') this.drawCraft(); else if (this.tab === 'build') this.drawBuild(); else if (this.tab === 'layout') this.drawLayouts(); else if (this.tab === 'quick') this.drawQuick(); else if (this.tab === 'guide') this.drawGuide(); else if (this.tab === 'bench') this.drawBench();
      else if (this.tab === 'book') this.drawBook(); else if (this.tab === 'skills') this.drawSkills(); else if (this.tab === 'research') drawResearch(this); else this.drawBag();
    } catch (e) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(8,12,24,0.96)';
      ctx.fillRect(16, 100, W - 32, Hh - 240);
      this.zones = this.zones.filter((z) => z.id.startsWith('tab:') || z.id === 'close');
      this.text(`This tab hit an error (${this.tab})`, 40, 170, 34, '#ffb3a6', 'left', W - 80, 800);
      let ey = this.wrap(String(e?.message || e), 40, 220, 26, '#ffffff', W - 80, 34);
      for (const line of String(e?.stack || '').split('\n').slice(1, 5)) ey = this.wrap(line.trim().replace(/\(?https?:\/\/[^/]+/g, '').replace(/\?[^\s:)]*/g, ''), 40, ey + 4, 21, 'rgba(200,215,235,0.8)', W - 80, 27);
      this.text('The other tabs still work.', 40, ey + 30, 24, '#ffd9a0', 'left', W - 80, 600);
      if (this.badTab !== this.tab + e?.message) { this.badTab = this.tab + e?.message; window.frontierError?.(e, `menu, ${this.tab}`); }
    }

    // пояс — внизу на обеих вкладках
    const S = 96, x0 = 24, y0 = Hh - S - 22;
    this.text('BELT', x0, y0 - 10, 22, 'rgba(160,190,215,0.8)', 'left', 200, 800);
    for (let i = 0; i < HOTBAR; i++) {
      const id = p.hotbar[i], x = x0 + i * (S + GAP);
      if (id) this.keyTile(x, y0, S, id, { sel: i === p.sel }); else this.tile(x, y0, S, null, { sel: i === p.sel });
      this.zone(x, y0, S, S, `belt:${i}`);
    }
    if (this.note) this.text(this.note, 1060, Hh - 40, 28, this.noteColor || '#ffe14d', 'left', 520, 700);
    else {
      // угол меню: место под сохранение (предел браузера — общий на сайт) и темп кадров
      if (this.perf) this.text(this.perf, W - 24, Hh - 28, 20, 'rgba(160,190,215,0.6)', 'right', 520, 600);
      const s = this.game.storage?.(), mb = (n) => (n / 1048576).toFixed(n < 104858 ? 2 : 1);
      if (s) {
        const k = s.limit ? s.used / s.limit : 0, x = W - 24 - (this.perf ? Math.min(520, ctx.measureText(this.perf).width) + 22 : 0);
        // сохранение (игрок, сундуки, машины — у него предел браузера) и отдельно изменённые блоки мира: у них предел —
        // место на устройстве, о нём пишется, только когда оно на исходе
        const tight = s.disk && s.disk.usage >= s.disk.quota * 0.7;
        // protected — браузер обещал не удалять данные сайта сам; not protected — может стереть блоки, если на устройстве
        // кончится место (см. Game.keepAsk)
        const world = ` · blocks ${mb(s.edits)} MB${s.kept === true ? ' · protected' : s.kept === false ? ' · not protected' : ''}${tight ? ` — device ${Math.round((s.disk.usage / s.disk.quota) * 100)}% full` : ''}`;
        const str = !s.ok ? `NOT SAVED — storage full: ${mb(s.used)} of ${mb(s.limit)} MB` : (s.limit ? `save ${mb(s.size)} MB · ${mb(Math.max(0, s.limit - s.used))} free of ${mb(s.limit)}` : `save ${mb(s.size)} MB`) + world;
        this.text(str, x, Hh - 28, 20, !s.ok || k >= 0.9 ? '#ff6a5a' : k >= 0.7 || tight ? '#ffd24a' : 'rgba(160,190,215,0.6)', 'right', Math.max(120, x - 944), !s.ok || k >= 0.7 ? 800 : 600);      // левее — пояс
      }
    }
    tex.needsUpdate = true;
    p.changed = false;
  }

  // Быстрое меню: два колеса по восемь мест (как они выглядят в руке — quick.js); одно место у каждого — стрелка
  // на соседнее. Слева — колесо (какое показано — кнопки WHEEL 1 / WHEEL 2 или сама стрелка): щелчок выбирает место;
  // справа — что в него положить: проект со вкладки BUILD или вещь из сумки, которую берут в руку. Вещь
  // записывается видом («железная кирка»): в руку пойдёт лучшая такая из сумки.
  drawQuick() {
    const { ctx } = this.p, p = this.player, g = this.game;
    const lx = 24, CX = 372, CY = 562, R = 208, T = 112;
    this.qsel = Math.min(QUICK_N - 1, Math.max(0, this.qsel));
    if (quickNav(this.qsel)) this.qsel -= this.qsel % QUICK_RING;
    const wheel = Math.floor(this.qsel / QUICK_RING), base = wheel * QUICK_RING;
    this.text('QUICK MENU', lx, 140, 28, '#9fd8ff', 'left', 300, 800);
    [0, 1].forEach((w) => this.button(lx + 392 + w * 156, 104, 150, 46, `qwheel:${w}`, `WHEEL ${w + 1}`, { on: w === wheel, size: 22, r: 10 }));
    this.wrap('Hold B on the main hand (on a screen: G): the wheel opens — tilt the controller towards a place and let go. A short press takes the last pick again. Keep the mark on the arrow for a second to turn to the other wheel; it stays open until you turn back.', lx, 178, 21, 'rgba(170,200,225,0.85)', 700, 26);
    for (let i = 0; i < QUICK_RING; i++) {
      const at = base + i, a = (i * Math.PI * 2) / QUICK_RING, x = CX + Math.sin(a) * R - T / 2, y = CY - Math.cos(a) * R - T / 2, e = p.quick[at], o = e ? g.quickInfo(e) : null;
      if (i === QUICK_NAV[wheel]) {
        // место стрелки: в него ничего не кладут; щелчок показывает соседнее колесо
        this.button(x, y, T, T, `qwheel:${1 - wheel}`, wheel ? '◀' : '▶', { size: 46 });
        this.text(`WHEEL ${2 - wheel}`, x + T / 2, y + T - 12, 18, '#ffd24a', 'center', T - 8, 800);
        continue;
      }
      this.tile(x, y, T, o ? o.it : null, { sel: at === this.qsel, dim: o && !o.n, q: o?.q || undefined, count: o ? (o.build ? (o.tool ? undefined : `×${o.n}`) : o.it.inst ? (o.n ? undefined : '0') : o.n || '0') : undefined, tag: o?.lock ? (o.lock === 'research' ? 'LOCK' : 'PLAN') : at === p.qlast && o ? 'LAST' : '', tagColor: o?.lock ? '#ffd24a' : '#7dffb0' });
      this.zone(x, y, T, T, `qslot:${at}`);
    }
    // середина: что в выбранном месте
    const e = p.quick[this.qsel], o = e ? g.quickInfo(e) : null;
    ctx.textBaseline = 'alphabetic';
    this.text(`WHEEL ${wheel + 1} · PLACE ${(this.qsel % QUICK_RING) + 1}`, CX, CY - 44, 22, 'rgba(160,190,215,0.85)', 'center', 230, 800);
    this.text(o ? o.name : 'Empty', CX, CY - 8, o && o.name.length > 14 ? 24 : 30, '#ffffff', 'center', 230, 800);
    this.text(o ? (o.lock ? (o.lock === 'research' ? 'needs research' : 'needs a blueprint') : o.build ? (o.tool ? 'tool' : o.n ? `parts for ${o.n}` : 'no parts now') : o.q ? `${GRADES[o.q.g].name.toLowerCase()} · this very one` : o.n ? `${o.n} in the bag` : 'none in the bag now') : 'click a thing on the right', CX, CY + 22, 20, o && !o.n ? '#ff9a7a' : 'rgba(170,200,225,0.85)', 'center', 230, 600);
    this.button(CX - 80, CY + 38, 160, 50, 'qclear', 'CLEAR', { off: !e, size: 24, warn: !!e });

    const rx = 760, S = 84, cols = 9;
    // проекты — только с открытой вкладкой BUILD, рамка выделения — с вкладкой LAYOUTS (исследования)
    const builds = !p.buildOpen() ? [] : ['dismantle', ...(p.feat('layouts') ? ['select'] : []), ...this.buildKinds()];
    this.text(builds.length ? 'BUILD — click to put it into the chosen place' : 'BUILD — projects come with the research "Workbench"', rx, 140, 24, builds.length ? '#9fd8ff' : 'rgba(160,190,215,0.6)', 'left', 800, 800);
    builds.forEach((id, i) => {
      const x = rx + (i % cols) * (S + GAP), y = 156 + Math.floor(i / cols) * (S + GAP), entry = `build:${id}`, tool = id === 'dismantle' || id === 'select';
      this.tile(x, y, S, id === 'select' ? SELECT : tool ? DISMANTLE : ITEMS[id], { mark: p.quick.includes(entry), dim: !tool && !g.canBuild(id), tag: tool ? '' : g.lockTag(g.planLock(id)) });
      this.zone(x, y, S, S, `qset:${entry}`);
    });
    const by = 156 + Math.ceil(builds.length / cols) * (S + GAP) + 44;
    this.text('BAG — things you take in hand', rx, by - 16, 24, '#9fd8ff', 'left', 800, 800);
    // по одному значку на вид: в руку пойдёт лучшая вещь этого вида
    // вещь с грейдом — каждая своей плиткой (два пистолета — две плитки, их кладут в разные места); стопки — по виду
    const ids = [...this.gearList().map((q) => p.quickEntry(keyOf(q))), ...p.inv.keys()].filter(quickOk);
    const rows = 3, per = cols * rows, pages = Math.max(1, Math.ceil(ids.length / per));
    this.quickPage = Math.min(pages - 1, Math.max(0, this.quickPage));
    if (!ids.length) this.text('Nothing to hold yet', rx + 4, by + 40, 26, 'rgba(160,190,215,0.6)', 'left', 600, 700);
    ids.slice(this.quickPage * per, (this.quickPage + 1) * per).forEach((entry, i) => {
      const x = rx + (i % cols) * (S + GAP), y = by + Math.floor(i / cols) * (S + GAP), id = quickId(entry), q = entry === id ? null : p.byKey(entry.slice(id.length));
      if (q) this.instTile(x, y, S, q, { mark: p.quick.includes(entry) }); else this.tile(x, y, S, ITEMS[id], { count: p.count(id), mark: p.quick.includes(entry) });
      this.zone(x, y, S, S, `qset:${entry}`);
    });
    const py = by + rows * (S + GAP) + 4;
    if (pages > 1) {
      this.button(rx, py, 110, 54, 'qpage:-1', '◀', { off: this.quickPage === 0 });
      this.text(`${this.quickPage + 1} / ${pages}`, rx + 200, py + 38, 28, '#ffffff', 'center', 160);
      this.button(rx + 290, py, 110, 54, 'qpage:1', '▶', { off: this.quickPage >= pages - 1 });
    }
    this.text('On a wheel already: marked ON or framed yellow; another place moves it. Saved layouts go on a wheel from the LAYOUTS tab.', rx + (pages > 1 ? 420 : 0), py + 34, 20, 'rgba(160,190,215,0.7)', 'left', pages > 1 ? 390 : 800, 600);
  }

  // Машины вкладки BUILD, о которых игрок уже знает: та, чьё исследование ему ещё не показано (research.js, see),
  // в списках не стоит.
  buildKinds() { const p = this.player; return Object.keys(BUILD).filter((k) => { const n = nodeOfBuild(k); return !n || nodeSeen(n, p); }); }

  // Стройка: станки, сундуки и машины завода ставятся прямо из деталей в сумке. Щелчок по строке даёт проект в
  // руку и закрывает меню. Две страницы — мастерская (станки, сундуки, маяк) и завод (машины): вторая появляется
  // с исследованием завода. В шапке — разборщик и вид сверху. Вкладка не прокручивается: строки мельчают.
  drawBuild() {
    const { ctx } = this.p, p = this.player, g = this.game, f = this.factory;
    // страница завода — с исследованием завода: до него машины в списке не стоят
    const all = this.buildKinds(), two = p.feat('build');
    if (!two) this.bside = 'shop'; else this.bside ||= 'factory';
    const side = this.bside, ids = all.filter((k) => buildPage(k) === side), rows = Math.ceil(ids.length / 2);
    const CW = 770, x0 = 24, HY = 100, HH = 58, HW = (CW - 12) / 2, x1 = x0 + CW + 12, y0 = HY + HH + 12;
    if (two) {
      this.button(x0, HY, HW, HH, 'bside:shop', 'WORKSHOP', { on: side === 'shop', size: 27 });
      this.button(x0 + HW + 12, HY, HW, HH, 'bside:factory', 'FACTORY', { on: side === 'factory', size: 27 });
    } else this.text('WORKSHOP — stations and chests', x0 + 4, HY + 40, 27, '#9fd8ff', 'left', CW, 800);
    // разборщик и вид сверху — общие для обеих страниц; вид сверху приходит с исследованием завода
    this.button(x1, HY, HW, HH, 'build:dismantle', g.build === 'dismantle' ? 'DISMANTLE · IN HAND' : 'DISMANTLE', { on: g.build === 'dismantle', warn: true, size: 27 });
    if (p.feat('build')) this.button(x1 + HW + 12, HY, HW, HH, 'ltop', g.top.on ? 'LEAVE THE TOP VIEW' : 'TOP VIEW', { on: g.top.on, size: 27 });
    const RH = Math.min(96, Math.floor((MENU_BOTTOM - y0 - 62) / Math.max(1, rows)) - 6), dy = RH - 96;
    ids.forEach((id, i) => {
      const x = x0 + (i % 2) * (CW + 12), y = y0 + (i >> 1) * (RH + 6);
      const it = ITEMS[id], lock = g.planLock(id), n = g.canBuild(id), on = g.build === id;
      rr(ctx, x, y, CW, RH, 14);
      ctx.fillStyle = on ? 'rgba(30,90,110,0.95)' : 'rgba(18,24,40,0.9)';
      ctx.fill();
      ctx.lineWidth = on ? 4 : 2;
      ctx.strokeStyle = on ? '#8fe8ff' : n ? 'rgba(120,200,255,0.55)' : 'rgba(120,200,255,0.2)';
      ctx.stroke();
      ctx.globalAlpha = n ? 1 : 0.4;
      drawIcon(ctx, it, x + 10, y + 8, 80 + dy);
      ctx.globalAlpha = 1;
      this.text(it.name, x + 104, y + 40 + dy / 2, 30, n ? '#ffffff' : 'rgba(255,255,255,0.55)', 'left', 420, 800);
      this.text(lock ? (lock.research ? 'research' : 'blueprint') : n ? `×${n}` : 'no parts', x + CW - 16, y + 40 + dy / 2, 28, lock ? '#ffd24a' : n ? '#9ff0c0' : '#ff8a7a', 'right', 160, 800);
      const next = f.bestSpare(id);
      if (next?.g) this.text(`next: ${GRADES[next.g].name}`, x + CW - 110, y + 40 + dy / 2, 22, GRADES[next.g].color, 'right', 200, 700);
      // состав: чего хватает — зелёным, чего нет — красным, со счётом из сумки
      // длинный состав (четыре детали) пишется мельче, чтобы уместиться в строке
      let cx = x + 104;
      const strs = BUILD[id].map(([cid, c], j) => { const have = p.count(cid); return [`${j ? '+ ' : ''}${c} ${ITEMS[cid].name.toLowerCase()}${have < c ? ` (${have})` : ''}`, have >= c]; });
      ctx.font = `600 23px ${FONT}`;
      const fs = Math.max(16, Math.floor(23 * Math.min(1, (CW - 122) / (strs.reduce((a, q) => a + ctx.measureText(q[0]).width, 0) + 12 * (strs.length - 1)))));
      strs.forEach(([str, ok]) => {
        this.text(str, cx, y + 76 + dy, fs, ok ? '#9fe8c0' : '#ff9a8a', 'left', 300, 600);
        cx += ctx.measureText(str).width + 12 * fs / 23;
      });
      this.zone(x, y, CW, RH, `build:${id}`);
    });
    const fy = y0 + rows * (RH + 6) + 4;
    this.wrap(`Pick a row: its project goes into your hand and the menu closes. A hologram shows where it will stand${side === 'factory' ? ' and an arrow where it puts out — R (in the headset: A) turns it' : ''}. DISMANTLE: point at what you built and press — its parts come back, its grade waits for the next one you build.`, x0, fy + 20, 21, 'rgba(160,190,215,0.85)', W - 48, 26);
  }

  // Макеты завода (layout.js, topview.js). Слева — вид сверху, срез и рамка выделения; справа — сохранённые
  // макеты: щелчок выбирает, ниже — из чего макет и что с ним сделать. Ничего не прокручивается: мест под макеты
  // ровно столько, сколько их можно хранить.
  drawLayouts() {
    if (this.edit.on) { this.edit.draw(); return; }
    const p = this.player, g = this.game, T = g.top, lx = 24, LW = 520, soft = 'rgba(170,200,225,0.85)';
    const head = (str, x, y) => this.text(str, x, y, 24, '#9fd8ff', 'left', 900, 800);
    head('FACTORY FROM ABOVE', lx, 136);
    this.button(lx, 150, LW, 64, 'ltop', T.on ? 'LEAVE THE TOP VIEW' : 'TOP VIEW', { on: T.on, size: 28 });
    let y = this.wrap('On a screen: V. In the headset: press the right stick. A drone goes up from you: you stay where you stand and look at the factory through it; every build tool reaches wherever you point.', lx, 246, 21, soft, LW, 27);
    const cut = T.on && T.cutRel !== null;
    this.text(!T.on ? 'Crown cut: works in the top view' : cut ? `Crown cut: hides leaves and trunks higher than ${T.cutRel} m above your feet` : 'Crown cut: off — LOWER takes tree crowns out of the way', lx, y + 20, 21, cut ? '#ffd24a' : soft, 'left', LW, 600);
    y += 34;
    this.button(lx, y, 166, 54, 'lcut:-1', 'LOWER', { off: !T.on, size: 24 });
    this.button(lx + 177, y, 166, 54, 'lcut:1', 'RAISE', { off: !cut, size: 24 });
    this.button(lx + 354, y, 166, 54, 'lcut:0', 'OFF', { off: !cut, size: 24 });

    y += 96;
    head('SELECTION', lx, y);
    const tool = g.build === 'select', [n, nb] = layoutCount(T.selCells()), level = T.base !== null;
    this.button(lx, y + 14, LW, 64, 'build:select', tool ? 'SELECT AREA — IN HAND' : 'SELECT AREA', { on: tool, go: !tool, size: 28 });
    this.text(n ? `Selected: ${n} piece${n === 1 ? '' : 's'}${nb ? ` + ${nb} block${nb === 1 ? '' : 's'} under them` : ''}` : level ? 'Level is set, nothing selected yet' : 'Nothing is selected', lx, y + 112, 24, n || level ? '#7dffb0' : soft, 'left', LW, 700);
    const canSave = n > 0 && p.layouts.length < LAYOUT.slots;
    this.button(lx, y + 126, LW, 60, 'lsave', n && !canSave ? `ALL ${LAYOUT.slots} LAYOUTS TAKEN` : 'SAVE AS A LAYOUT', { off: !canSave, go: canSave, size: 26 });
    const armed = this.doom === 'lsel';
    this.button(lx, y + 196, 254, 54, 'lclear', 'CLEAR', { off: !n && !level, size: 24 });
    this.button(lx + 266, y + 196, 254, 54, 'doom:lsel', armed ? `SURE? ALL ${n}` : 'DISMANTLE', { off: !n, bad: armed, warn: true, size: 24 });
    this.wrap(`The first press sets the level: frames take what stands from it up to ${LAYOUT.tall} m above, with the blocks under machines. Trigger (left button) adds, grip (right) takes out; CLEAR resets the level.`, lx, y + 280, 20, soft, LW, 25);

    const rx = 580;
    if (!p.layoutOf(this.laySel)) this.laySel = p.layouts[0]?.id || 0;
    const lay = p.layoutOf(this.laySel);
    if (this.layIcons && lay) { this.drawLayoutIcons(lay, rx); return; }
    this.layIcons = false;
    head(`SAVED LAYOUTS   ${p.layouts.length} / ${LAYOUT.slots}`, rx, 136);
    // пустой лист: макет рисуют с нуля, а не снимают с завода
    this.button(rx + 636, 98, 360, 44, 'lnew', 'DRAW A NEW LAYOUT', { off: p.layouts.length >= LAYOUT.slots, size: 22, r: 10 });
    const S = 112, cols = 8;
    for (let i = 0; i < LAYOUT.slots; i++) {
      const l = p.layouts[i], x = rx + (i % cols) * (S + GAP), ty = 150 + Math.floor(i / cols) * (S + GAP);
      this.tile(x, ty, S, l ? layoutItem(l) : null, { sel: !!l && l.id === this.laySel, count: l ? layoutCount(l.cells)[0] : undefined, cf: 0.2, mark: !!l && g.build === layoutKey(l.id) });
      if (l) this.zone(x, ty, S, S, `lsel:${l.id}`);
    }
    const dy = 150 + 3 * (S + GAP) + 16;
    if (!lay) {
      this.wrap('No layouts yet. Take SELECT AREA, drag a frame over a piece of your factory and save it: after that the whole piece — machines, conveyors, chests and their settings — is built anywhere in one press from the parts in your bag. Or press DRAW A NEW LAYOUT and put a line together on a squared sheet, piece by piece, with no parts spent until it is built.', rx, dy + 40, 24, soft, 940, 32);
      return;
    }
    const it = layoutItem(lay), need = layoutNeed(lay.cells), ids = Object.keys(need), kinds = layoutKinds(lay);
    const times = layoutTimes(lay, (id) => p.count(id)), lock = kinds.map(([k]) => (MACHINES[k] ? g.planLock(k) : null)).find(Boolean);
    this.tile(rx, dy, 110, it, { sel: true });
    this.text(it.name, rx + 126, dy + 40, 34, '#ffffff', 'left', 480, 800);
    const [np, nbl] = layoutCount(lay.cells);
    this.text(`${np} piece${np === 1 ? '' : 's'}${nbl ? ` + ${nbl} block${nbl === 1 ? '' : 's'}` : ''} · ${lay.w} × ${lay.d}${lay.h > 1 ? `, ${lay.h} high` : ''}`, rx + 126, dy + 72, 22, '#9ff0c0', 'left', 480, 700);
    this.text(kinds.slice(0, 4).map(([k, c]) => `${c} ${ITEMS[k].name.toLowerCase()}`).join(', ') + (kinds.length > 4 ? '…' : ''), rx + 126, dy + 102, 21, soft, 'left', 490, 600);
    this.text('PARTS FOR ONE BUILD — red: how many you have', rx, dy + 146, 20, 'rgba(160,190,215,0.85)', 'left', 620, 800);
    const NS = 62;
    ids.slice(0, 16).forEach((id, i) => {
      const have = p.count(id);
      this.tile(rx + (i % 8) * (NS + GAP), dy + 158 + Math.floor(i / 8) * (NS + GAP), NS, ITEMS[id], { count: need[id], cf: 0.3, tag: have < need[id] ? String(have) : '', tagColor: '#ff8a7a' });
    });
    const bx = rx + 636, BW = 360, onWheel = p.quick.includes(`build:${layoutKey(lay.id)}`), del = this.doom === 'lay';
    this.button(bx, dy, BW, 64, `build:${layoutKey(lay.id)}`, g.build === layoutKey(lay.id) ? 'IN HAND' : 'TAKE IN HAND', { go: g.build !== layoutKey(lay.id), on: g.build === layoutKey(lay.id), size: 28 });
    this.button(bx, dy + 74, 174, 54, 'ledit', 'EDIT', { size: 24 });
    this.button(bx + 186, dy + 74, 174, 54, 'licon', 'ICON', { size: 24 });
    this.button(bx, dy + 138, 174, 54, 'lquick', onWheel ? 'ON WHEEL ✓' : 'TO WHEEL', { on: onWheel, size: 22 });
    this.button(bx + 186, dy + 138, 174, 54, 'doom:lay', del ? 'SURE?' : 'DELETE', { bad: del, warn: true, size: 24 });
    const lack = ids.find((id) => p.count(id) < need[id]);
    this.wrap(lock ? (lock.research ? `Needs the research "${lock.name}"` : `Needs the blueprint "${lock.name}"`) : times ? `Parts in the bag: enough for ${times} build${times === 1 ? '' : 's'}` : lack ? `Not enough ${ITEMS[lack].name.toLowerCase()}: ${p.count(lack)} of ${need[lack]}` : 'Nothing to build in it: only input marks',
      bx, dy + 228, 22, lock ? '#ffd24a' : times ? '#9ff0c0' : '#ff9a8a', BW, 28);
  }

  // Выбор значка макета: сначала то, из чего он сам, потом машины и все остальные предметы.
  drawLayoutIcons(lay, rx) {
    this.text(`ICON FOR LAYOUT ${lay.id} — click one`, rx, 136, 24, '#9fd8ff', 'left', 700, 800);
    const ids = [...new Set([...layoutKinds(lay).map(([k]) => k), ...Object.keys(BUILD), ...CHESTS, ...Object.keys(ITEMS)])].filter((id) => ITEMS[id]);
    const S = 90, cols = 10, rows = 6, per = cols * rows, pages = Math.max(1, Math.ceil(ids.length / per));
    this.layPage = Math.min(pages - 1, Math.max(0, this.layPage));
    ids.slice(this.layPage * per, (this.layPage + 1) * per).forEach((id, i) => {
      const x = rx + (i % cols) * (S + GAP), y = 150 + Math.floor(i / cols) * (S + GAP);
      this.tile(x, y, S, ITEMS[id], { sel: id === lay.icon });
      this.zone(x, y, S, S, `lico:${id}`);
    });
    const y = 150 + rows * (S + GAP) + 6;
    this.button(rx, y, 110, 54, 'lipage:-1', '◀', { off: this.layPage === 0 });
    this.text(`${this.layPage + 1} / ${pages}`, rx + 200, y + 38, 28, '#ffffff', 'center', 160);
    this.button(rx + 290, y, 110, 54, 'lipage:1', '▶', { off: this.layPage >= pages - 1 });
    this.button(rx + 720, y, 252, 54, 'licon', 'BACK', { size: 24 });
  }

  drawCraft() {
    const p = this.player;
    CATEGORIES.forEach((c, i) => this.button(24, 110 + i * 78, 200, 66, `cat:${c.id}`, c.name, { on: this.cat === c.id, size: 28 }));
    const list = RECIPES.filter((r) => r.cat === this.cat && p.knows(r));
    const cols = 6, rows = 5, per = cols * rows, pages = Math.max(1, Math.ceil(list.length / per));
    this.page = Math.min(pages - 1, Math.max(0, this.page));
    const gx = 244, gy = 110;
    if (!list.length) this.text('Nothing here yet — open recipes on the RESEARCH tab', gx + 20, gy + 60, 30, 'rgba(200,215,235,0.7)', 'left', 760, 600);
    else if (list.length <= 12 && p.research.size < 4) this.text('More recipes are opened on the RESEARCH tab: they are paid with what you gather', gx, gy + 3 * (TILE + GAP) + 40, 24, '#bfeaff', 'left', 780, 600);
    list.slice(this.page * per, (this.page + 1) * per).forEach((r, i) => {
      const x = gx + (i % cols) * (TILE + GAP), y = gy + Math.floor(i / cols) * (TILE + GAP);
      const miss = p.missing(r, this.near), st = r.at && !this.near.has(r.at);
      this.tile(x, y, TILE, ITEMS[r.out], { sel: this.recipe === r, dim: !!miss, count: r.n, tag: st ? (STATIONS[r.at].tag || STATIONS[r.at].name) : r.plan ? 'PLAN' : '', tagColor: st ? '#ff9a7a' : '#8fe8ff' });
      this.zone(x, y, TILE, TILE, `rec:${r.id}`);
    });
    if (pages > 1) {
      const y = gy + rows * (TILE + GAP) + 4;
      this.button(gx, y, 110, 54, 'page:-1', '◀', { off: this.page === 0 });
      this.text(`${this.page + 1} / ${pages}`, gx + 200, y + 38, 28, '#ffffff', 'center', 160);
      this.button(gx + 290, y, 110, 54, 'page:1', '▶', { off: this.page >= pages - 1 });
    }

    // справа — выбранный рецепт
    const r = this.recipe, dx = 1060;
    if (!r) { this.text('Pick a recipe', dx, 170, 32, 'rgba(200,215,235,0.7)'); return; }
    const it = ITEMS[r.out];
    if (this.forge && this.forge.r === r) return this.drawForge(dx, r, it);
    if (this.queueOpen && r.fuel && this.furnaces(r).length) return this.drawQueue(dx, r);
    this.tile(dx, 110, 150, it, { count: r.n });
    this.zone(dx, 110, 150, 150, `book:${r.out}`);
    this.info(dx + 130, 130);
    let y = this.wrap(it.name, dx + 170, 150, 36, '#ffffff', 350, 42);
    for (const line of describe(it)) y = this.wrap(line, dx + 170, y + 2, 24, '#9fd8ff', 350);
    y = Math.max(y, 290);
    if (it.inst) {
      // шансы грейдов с этим станком: цветные проценты в ряд
      const odds = gradeOdds(stationU(r.at ? this.near.get(r.at) : null) + perk(p, 'fine'));
      this.text('Grade odds', dx, y + 4, 22, 'rgba(160,190,215,0.85)', 'left', 150, 800);
      odds.forEach((v, i) => this.text(v >= 0.1 ? `${Math.round(v * 100)}%` : `${(v * 100).toFixed(1)}%`, dx + 150 + i * 76, y + 4, 24, GRADES[i].color, 'left', 74, 800));
      y += 40;
    }
    if (r.at) {
      const ok = this.near.has(r.at);
      this.text(`${ok ? '✓' : '✗'} ${STATIONS[r.at].name}`, dx, y + 6, 28, ok ? '#9ff0c0' : '#ff8a7a', 'left', 520, 800);
      y += 42;
    }
    this.text('Tap a component or the item: its page in RECIPES', dx, y + 2, 20, 'rgba(160,190,215,0.85)', 'left', 520, 600);
    y += 34;
    for (const [id, n] of r.ins) {
      const have = p.count(id), ok = have >= n;
      this.zone(dx - 6, y - 28, 532, 50, `book:${id}`);
      drawIcon(this.p.ctx, ITEMS[id], dx, y - 22, 44);
      this.text(ITEMS[id].name, dx + 56, y + 10, 28, ok ? '#ffffff' : '#ff8a7a', 'left', 320);
      this.text(`${have} / ${n}`, dx + 520, y + 10, 28, ok ? '#9ff0c0' : '#ff8a7a', 'right', 150, 800);
      y += 52;
    }
    if (r.fuel) {
      const st = this.near.get(r.at), fuel = (st ? st.fuel : 0) + p.fuelOnHand();
      this.text(`Fuel ${r.fuel} per batch`, dx + 56, y + 10, 26, fuel >= r.fuel ? '#ffd24a' : '#ff8a7a', 'left', 320);
      this.text(`${fuel}`, dx + 520, y + 10, 28, fuel >= r.fuel ? '#9ff0c0' : '#ff8a7a', 'right', 150, 800);
      y += 52;
      // очередь всех печей рядом: сколько партий впереди; кнопка открывает её — посмотреть и снять лишнее
      const fs = this.furnaces(r), nq = fs.reduce((a, s) => a + s.queue.length, 0);
      if (fs.length) {
        const name = STATIONS[r.at].name.toLowerCase();
        this.button(dx, y - 16, 520, 50, 'fq:open', nq ? `QUEUE · ${nq} to go${fs.length > 1 ? ` in ${fs.length} ${name}s` : ''}` : fs.length > 1 ? `QUEUE · ${fs.length} ${name}s, all idle` : 'QUEUE · empty', { size: 24, off: !nq, r: 10 });
        y += 50;
      }
    }
    // чего не хватает — где это взять: сначала станок, потом первое из недостающего
    if (r.at && !this.near.has(r.at)) {
      const st = STATIONS[r.at].name;
      const how = p.count(r.at) ? 'place it and stay next to it' : p.known.has(r.at) ? 'stand next to the one you placed' : sourceOf(r.at);
      y = this.wrap(`${st}: ${how}`, dx, y + 14, 23, '#ffd9a0', 520, 29) - 10;
    }
    const lack = r.ins.find(([id, k]) => p.count(id) < k);
    if (lack) {
      const src = sourceOf(lack[0]);
      if (src) y = this.wrap(`${ITEMS[lack[0]].name}: ${src}`, dx, y + 14, 23, '#ffd9a0', 520, 29) - 10;
    }
    const can = !p.missing(r, this.near), n = p.times(r);
    const by = Math.min(Hh - 170, Math.max(y + 16, 640));
    this.button(dx, by, 250, 74, 'craft:1', r.fuel ? 'SMELT' : 'CRAFT', { go: can, off: !can, size: 34 });
    this.button(dx + 262, by, 120, 74, 'craft:5', '×5', { off: !can || n < 2 });
    this.button(dx + 394, by, 126, 74, 'craft:max', 'ALL', { off: !can || n < 2 });
    // вещь с грейдом на наковальне можно выковать вручную: три удара вовремя прибавляют шанс грейда
    if (r.at === 'anvil' && it.inst) this.button(dx, by + 84, 520, 64, 'forge:start', `FORGE BY HAND · up to +${Math.round(FORGE.max * 100)}% grade chance`, { off: !can, size: 24 });
  }

  // Ручная ковка: полоса с бегущей меткой и кнопка удара. Метку двигает frame(), холст не перерисовывается.
  drawForge(dx, r, it) {
    const { ctx } = this.p, f = this.forge, n = f.accs.length;
    this.tile(dx, 110, 110, it, { count: r.n });
    this.wrap(`Forging: ${it.name}`, dx + 130, 150, 32, '#ffffff', 390, 38);
    this.wrap('Strike when the mark crosses the bright middle of the bar. The closer to the middle, the better the chance of a higher grade.', dx, 262, 22, '#9fd8ff', 520, 28);
    // полоса: края тёмные, к середине светлее
    const bx = dx, by = 380, bw = 520, bh = 46;
    f.bar = [bx, by, bw, bh];
    rr(ctx, bx, by, bw, bh, 10); ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fill();
    const zw = bw * FORGE.reach * 2;
    rr(ctx, bx + (bw - zw) / 2, by, zw, bh, 8); ctx.fillStyle = 'rgba(255,210,74,0.22)'; ctx.fill();
    rr(ctx, bx + bw / 2 - zw * 0.14, by, zw * 0.28, bh, 8); ctx.fillStyle = 'rgba(255,225,77,0.85)'; ctx.fill();
    // удары: сделанные — с точностью, остальные — пустые
    for (let i = 0; i < FORGE.hits; i++) {
      const x = dx + i * 176, done = i < n;
      rr(ctx, x, 452, 168, 60, 10); ctx.fillStyle = done ? 'rgba(125,255,176,0.16)' : 'rgba(255,255,255,0.06)'; ctx.fill();
      this.text(done ? `${Math.round(f.accs[i] * 100)}%` : i === n ? 'strike…' : '—', x + 84, 492, 28, done ? (f.accs[i] > 0.66 ? '#9ff0c0' : f.accs[i] > 0.3 ? '#ffd24a' : '#ff8a7a') : 'rgba(200,215,235,0.6)', 'center', 160, 800);
    }
    this.text(`Grade chance so far: +${Math.round(forgeBonus(f.accs) * 100)}%`, dx, 556, 24, '#d8e2ee', 'left', 520, 700);
    this.button(dx, 590, 520, 130, 'forge:hit', 'STRIKE', { go: true, size: 50 });
    this.button(dx, 734, 250, 60, 'forge:stop', 'CANCEL', { size: 24 });
  }

  // Каждый кадр: метка ковки едет по полосе.
  frame(dt = 0) {
    // симуляция листа макета идёт, пока лист на виду; перерисовка — пару раз в секунду
    if (dt > 0 && this.visible && this.tab === 'layout' && this.edit.on && this.edit.tick(dt)) { this.draw(); this.hover(this.u, this.v); }
    const f = this.forge, m = this.mark;
    if (!f || !this.visible || this.tab !== 'craft' || !f.bar) { if (m.visible) m.visible = false; if (f && !this.visible) this.forge = null; return; }
    const [bx, by, bw, bh] = f.bar, pos = forgePos((performance.now() - f.t0) / 1000, f.accs.length);
    m.visible = true;
    m.position.set(((bx + bw * pos) / W - 0.5) * PW, (0.5 - (by + bh / 2) / Hh) * PH, 0.003);
    m.scale.set((10 / W) * PW, ((bh + 16) / Hh) * PH, 1);
  }

  forgeAct(arg) {
    const p = this.player, r = this.recipe;
    if (arg === 'stop') { this.forge = null; this.note = ''; return true; }
    if (arg === 'start') {
      const miss = r ? p.missing(r, this.near) : 'Pick a recipe';
      if (miss) { this.note = miss; return false; }
      this.forge = { r, accs: [], t0: performance.now(), bar: null };
      this.note = '';
      return true;
    }
    const f = this.forge;
    if (!f) return false;
    f.accs.push(forgeAcc(forgePos((performance.now() - f.t0) / 1000, f.accs.length)));
    f.t0 = performance.now();
    this.sfx.clink?.();
    if (f.accs.length < FORGE.hits) return true;
    // последний удар: вещь готова
    const bonus = forgeBonus(f.accs);
    this.forge = null;
    p.made.length = 0;
    if (!p.craft(r, this.near, Math.random, bonus)) { this.note = p.missing(r, this.near) || 'Cannot forge it now'; return false; }
    const q = p.made.splice(0)[0];
    this.note = `Forged: ${GRADES[q.g].name} ${ITEMS[r.out].name} · your strikes gave +${Math.round(bonus * 100)}% grade chance`;
    this.noteColor = GRADES[q.g].color;
    this.item = keyOf(q);
    this.sfx.grade(q.g);
    return true;
  }

  // Справочник: слева открытые страницы (новые — ниже), справа текст выбранной.
  drawGuide() {
    const p = this.player, pages = guidePages(p.known);
    if (this.game?.questPage) pages.unshift(this.game.questPage());      // задания — первой страницей
    const cur = pages.find((g) => g.id === this.chapter) || pages[pages.length - 1];
    this.chapter = cur.id;
    // страниц становится больше — кнопки ниже: список не уходит под ряд пояса
    const step = Math.min(74, Math.floor((MENU_BOTTOM - 106) / pages.length));
    pages.forEach((g, i) => this.button(24, 110 + i * step, 330, step - 10, `guide:${g.id}`, g.title, { on: g === cur, size: step < 60 ? 23 : 26 }));
    if (pages.length < 8) this.wrap('More pages appear as you get further.', 30, 110 + pages.length * step + 34, 22, 'rgba(160,190,215,0.7)', 320, 28);

    const x = 390, max = W - x - 40, ctx = this.p.ctx;
    // лучшая кирка, что есть в сумке: по ней видно, какую руду уже можно брать
    let best = -1;
    for (const q of p.gear) if (ITEMS[q.id].tool === 'pick' && q.d > 0) best = Math.max(best, ITEMS[q.id].tier);
    // Одна строка страницы на высоте y; возвращает y следующей.
    const one = (l, y) => {
      if (l.task) y = this.wrap(l.task, x, y, 31, '#7dffb0', max, 40) + 10;
      else if (l.text) y = this.wrap(l.text, x, y, 27, '#e8f0fa', max, 35) + 12;
      else if (l.note) y = this.wrap(l.note, x, y, 23, 'rgba(170,200,225,0.85)', max, 30) + 12;
      else if (l.ore) {
        const o = oreInfo(l.ore), can = best >= o.need;
        // образец грани — крупно: по рисунку руду и узнают
        this.oreFace(l.ore, x, y - 40, 64);
        this.zone(x - 34, y - 44, max + 34, 72, `book:${o.item}`);
        this.info(x - 18, y - 8);
        this.text(o.name, x + 80, y + 2, 28, '#ffffff', 'left', 215, 800);
        this.text(`${o.from}–${o.to} m, most near ${o.best} m`, x + 300, y + (o.where ? -12 : 2), 27, '#ffd24a', 'left', 380, 700);
        if (o.where) this.text(o.where, x + 300, y + 18, 21, '#ffb08a', 'left', 390, 600);
        this.text(can ? 'your pickaxe takes it' : `needs ${an(o.pickName)}`, x + 700, y + 2, 25, can ? '#9ff0c0' : '#ffb08a', 'left', max - 700, 600);
        y += 78;
      } else if (l.plans) {
        // чертежи: найденные — с описанием, остальные — только имя
        for (const pl of PLANS) {
          const got = p.plans.has(pl.id);
          this.text(got ? '✓' : '·', x + 6, y, 26, got ? '#9ff0c0' : 'rgba(160,190,215,0.6)', 'left', 30, 800);
          this.text(pl.name, x + 40, y, 25, got ? '#ffffff' : 'rgba(200,215,235,0.6)', 'left', 250, 800);
          this.text(got ? pl.text : `not found yet — ${pl.use}`, x + 300, y, 21, got ? '#9fd8ff' : 'rgba(160,190,215,0.6)', 'left', max - 300, 600);
          y += 36;
        }
        y += 8;
      } else if (l.make) {
        const k = makeInfo(l.make);
        drawIcon(ctx, ITEMS[k.item], x, y - 30, 44);
        this.zone(x - 34, y - 34, max + 34, 48, `book:${k.item}`);
        this.info(x - 18, y - 8);
        this.text(k.n > 1 ? `${k.name} ×${k.n}` : k.name, x + 58, y, 28, '#ffffff', 'left', 230, 800);
        this.text(k.build ? 'BUILD tab, from parts' : k.at ? `at the ${k.at.toLowerCase()}` : 'by hand', x + 900, y, 24, 'rgba(200,215,235,0.8)', 'left', max - 900, 600);
        // длинный состав (дуговая кузня) переносится на вторую строку
        y = Math.max(y + 50, this.wrap(k.ins.map(([n, c]) => `${c} ${n.toLowerCase()}`).join(' + '), x + 300, y, 25, '#9fd8ff', 580, 30) + 20);
      }
      return y;
    };
    // Длинная страница не уходит под пояс: она делится на части, которые листают. Высоты строк меряются
    // пробным проходом, в котором ничего не рисуется (обрезка в пустой прямоугольник) и зоны не заводятся.
    const TOP = 198, zn = this.zones.length, parts = [[]];
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, 0, 0); ctx.clip();
    let used = 0;
    for (const l of cur.lines) {
      const h = one(l, TOP) - TOP;
      if (used + h - 12 > MENU_BOTTOM - TOP && parts[parts.length - 1].length) { parts.push([]); used = 0; }
      parts[parts.length - 1].push(l); used += h;
    }
    ctx.restore();
    this.zones.length = zn;
    if (this.gpage !== cur.id) { this.gpage = cur.id; this.gpart = 0; }
    this.gpart = Math.max(0, Math.min(parts.length - 1, this.gpart || 0));
    this.text(cur.title, x, 146, 40, '#ffffff', 'left', max - 380, 800);
    if (parts.length > 1) {
      this.button(W - 400, 104, 110, 56, 'gpart:-1', '◀', { off: this.gpart === 0, size: 28 });
      this.text(`${this.gpart + 1} / ${parts.length}`, W - 220, 142, 28, '#ffffff', 'center', 120, 800);
      this.button(W - 150, 104, 110, 56, 'gpart:1', '▶', { off: this.gpart === parts.length - 1, size: 28 });
    }
    let y = TOP;
    for (const l of parts[this.gpart]) y = one(l, y);
    if (this.gpart < parts.length - 1) this.text('continues on the next page ▶', W - 40, MENU_BOTTOM + 4, 22, 'rgba(160,190,215,0.85)', 'right', 500, 700);
  }

  // Значок «i»: по этой плитке или строке можно перейти на карточку предмета в разделе RECIPES.
  info(x, y) {
    const { ctx } = this.p;
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#35c8f5';
    ctx.fill();
    ctx.font = `800 20px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#04131f';
    ctx.fillText('i', x, y + 1);
  }

  // Плитка-ссылка на карточку предмета.
  link(x, y, s, id, o = {}) {
    this.tile(x, y, s, ITEMS[id], { cf: 0.34, ...o });
    this.zone(x, y, s, s, `book:${id}`);
  }

  // Раздел RECIPES: слева разделы, посередине то, что игроку открыто, справа карточка выбранного предмета — для
  // чего он, как его получить и во что он идёт. Любая плитка в карточке — ссылка на карточку этого предмета;
  // BACK возвращает туда, откуда пришли (в том числе на другую вкладку).
  drawBook() {
    const p = this.player, grey = 'rgba(160,190,215,0.85)';
    // «во что идёт»: и то, чей рецепт ещё не открыт, если сама вещь уже есть в списке (глина → кирпич)
    const open = openItems(p), listed = new Set(open), knows = (r) => p.knows(r) || listed.has(r.out), cols = 5, rows = 5, per = cols * rows, gx = 244, gy = 110;
    if (this.seek) {
      // пришли по ссылке: долистать список до этого предмета
      this.seek = false;
      if (this.bookCat !== 'all' && bookCat(this.bookItem) !== this.bookCat) this.bookCat = 'all';
      const at = (this.bookCat === 'all' ? open : open.filter((k) => bookCat(k) === this.bookCat)).indexOf(this.bookItem);
      if (at >= 0) this.bookPage = Math.floor(at / per);
    }
    BOOK_CATS.forEach((c, i) => this.button(24, 110 + i * 78, 200, 66, `bcat:${c.id}`, c.name, { on: this.bookCat === c.id, size: 28 }));
    const list = this.bookCat === 'all' ? open : open.filter((k) => bookCat(k) === this.bookCat);
    const pages = Math.max(1, Math.ceil(list.length / per));
    this.bookPage = Math.min(pages - 1, Math.max(0, this.bookPage));
    if (!list.length) this.text('Nothing here yet', gx + 20, gy + 60, 30, 'rgba(200,215,235,0.7)', 'left', 600, 600);
    list.slice(this.bookPage * per, (this.bookPage + 1) * per).forEach((k, i) => {
      const x = gx + (i % cols) * (TILE + GAP), y = gy + Math.floor(i / cols) * (TILE + GAP);
      this.tile(x, y, TILE, ITEMS[k], { sel: k === this.bookItem, tag: isRaw(k) ? 'RAW' : '', tagColor: '#9ff0c0' });
      this.zone(x, y, TILE, TILE, `bsel:${k}`);
    });
    if (pages > 1) {
      const y = gy + rows * (TILE + GAP) + 4;
      this.button(gx, y, 110, 54, 'kpage:-1', '◀', { off: this.bookPage === 0 });
      this.text(`${this.bookPage + 1} / ${pages}`, gx + 200, y + 38, 28, '#ffffff', 'center', 160);
      this.button(gx + 290, y, 110, 54, 'kpage:1', '▶', { off: this.bookPage >= pages - 1 });
    }

    // карточка
    const dx = 924, DW = 656, id = this.bookItem, it = ITEMS[id];
    if (this.trail.length) this.button(dx, 862, 170, 54, 'bback', '◀ BACK', { size: 24 });
    if (!it) { this.wrap('Pick an item: what it is for, where it comes from and what it goes into.', dx, 170, 30, 'rgba(200,215,235,0.7)', DW, 40); return; }
    const raw = isRaw(id), src = raw ? rawSource(id) : null, how = ways(id);
    this.tile(dx, 110, 120, it);
    if (src?.ore) this.oreFace(src.ore, dx + DW - 76, 110, 76);
    const tw = DW - 136 - (src?.ore ? 90 : 0);
    let y = this.wrap(it.name, dx + 136, 146, 34, '#ffffff', tw, 40);
    const kind = raw ? 'Raw material' : BUILD[id] ? (MACHINES[id] ? 'Factory machine' : 'Built from parts') : BOOK_CATS.find((c) => c.id === bookCat(id)).name;
    this.text(`${kind} · in the bag: ${p.count(id)}`, dx + 136, y - 8, 22, grey, 'left', tw, 700);
    y += 22;
    if (ABOUT[id]) y = this.wrap(ABOUT[id], dx + 136, y, 24, '#e8f0fa', tw, 30);
    y = Math.max(y - 24, 242);                    // дальше y — верх следующей строки
    const para = (str, size, color, max = DW) => { y = this.wrap(str, dx, y + size, size, color, max, Math.round(size * 1.25)) - size + 6; };
    for (const line of describe(it)) para(line, 23, '#9fd8ff');

    y += 12;
    this.text(raw ? 'WHERE IT COMES FROM' : 'HOW TO GET IT', dx, y + 20, 21, grey, 'left', DW, 800);
    y += 32;
    if (raw) {
      const top = y;
      para(src.text, 24, '#ffd9a0', src.pick ? DW - 78 : DW);
      if (src.pick) { this.link(dx + DW - 64, top, 64, src.pick); y = Math.max(y, top + 70); }
    }
    const wide = Math.max(1, ...how.map((w) => w.ins.length));
    for (const w of how.slice(0, 4)) { this.wayRow(dx, y, DW, w, wide); y += 72; }
    // сырьё из этих рецептов, которого игрок ещё не держал в руках: сразу сказать, где его берут
    const need = raw ? [] : [...new Set(how.slice(0, 4).flatMap((w) => w.ins.map(([i]) => i)))].filter((i) => isRaw(i) && !p.known.has(i) && !p.count(i));
    for (const i of need.slice(0, 2)) { const t = rawSource(i).text; if (t) para(`${ITEMS[i].name} — ${t[0].toLowerCase()}${t.slice(1)}`, 22, '#ffd9a0'); }
    const drops = raw ? [] : dropsOf(id), mk = how.some((w) => w.kind === 'machine') ? [] : madeBy(id);
    if (drops.length) para(`Also drops from: ${drops.join(', ')}`, 22, '#ffd9a0');
    if (mk.length) para(`Machines make it too: ${mk.join(', ')}`, 22, grey);

    const station = it.kind === 'station', use = station ? { ids: madeAt(id, knows), hidden: 0 } : usedIn(id, knows);
    if (use.ids.length || use.hidden) {
      y += 10;
      this.text(station ? 'MADE AT IT' : 'GOES INTO', dx, y + 20, 21, grey, 'left', DW, 800);
      y += 32;
      const S = 64, P = 70, row = 9, cap = row * Math.max(1, Math.floor((850 - y) / P));
      const show = use.ids.length > cap ? use.ids.slice(0, cap - 1) : use.ids;
      show.forEach((k, i) => this.link(dx + (i % row) * P, y + Math.floor(i / row) * P, S, k));
      if (show.length < use.ids.length) this.text(`+${use.ids.length - show.length}`, dx + (show.length % row) * P + S / 2, y + Math.floor(show.length / row) * P + 42, 26, grey, 'center', S, 800);
      y += Math.ceil((show.length + (show.length < use.ids.length ? 1 : 0)) / row) * P;
      if (use.hidden && y < 836) para(`+ ${use.hidden} more you have not discovered yet`, 20, grey);
    }

    // с карточки — к делу: тот же рецепт на вкладке CRAFT или вкладка BUILD
    const kr = (it.kind === 'gun' ? ways(GUNS[id].parts.frame) : how).find((w) => w.kind === 'craft' && p.knows(w.r));
    if (kr) this.button(dx + DW - 300, 862, 300, 54, `bcraft:${kr.r.id}`, it.kind === 'gun' ? 'FRAME IN CRAFT ▸' : 'OPEN IN CRAFT ▸', { size: 24 });
    else if (BUILD[id]) this.button(dx + DW - 300, 862, 300, 54, 'tab:build', 'BUILD TAB ▸', { size: 24 });
  }

  // Один способ получить предмет: плитки того, что нужно (каждая — ссылка), что выйдет и где это делают.
  wayRow(dx, y, DW, w, wide) {
    const p = this.player, S = 64, P = 70;
    const known = w.kind !== 'craft' || p.knows(w.r);
    w.ins.forEach(([cid, n], i) => this.link(dx + i * P, y, S, cid, { count: n, dim: !known }));
    const st = w.kind === 'craft' ? w.at : w.kind === 'machine' ? w.machine : null;
    const tx = dx + wide * P + 10, tw = DW - (tx - dx) - (st ? P + 4 : 0);
    const where = w.kind === 'craft' ? `${w.at ? `at the ${STATIONS[w.at].name.toLowerCase()}` : 'by hand'}${w.fuel ? ` · fuel ${w.fuel}` : ''}`
      : w.kind === 'build' ? 'BUILD tab, from these parts'
        : w.kind === 'gun' ? 'the frame is the gun'
          : `${MACHINES[w.machine].name}${w.grp ? `, ${MACHINES.maker.groups.find((g) => g.id === w.grp).name}` : ''}`;
    const sub = !known ? (w.r.plan ? `needs the blueprint "${PLAN[w.r.plan].name}" from a bunker` : `not discovered: pick up ${ITEMS[w.ins[0][0]].name.toLowerCase()} first`)
      : w.kind === 'craft' && w.r.plan ? `blueprint: ${PLAN[w.r.plan].name}`
      : w.kind === 'gun' ? 'the other parts go into it'
        : w.kind === 'machine' ? 'only a machine makes it'
          : w.kind === 'build' ? 'no bench needed' : '';
    this.text(`→ ${w.n > 1 ? `×${w.n} ` : ''}${where}`, tx, y + (sub ? 28 : 40), 24, known ? '#ffffff' : 'rgba(255,255,255,0.6)', 'left', tw, 700);
    if (sub) this.text(sub, tx, y + 54, 20, known ? 'rgba(160,190,215,0.85)' : '#ffb08a', 'left', tw, 600);
    if (st) this.link(dx + DW - S, y, S, st);
  }

  // Вкрапления руды из её текстуры (tex.js) цветом руды на прозрачном фоне — образец для меню; null — текстуры
  // ещё не пришли. Складывается так же, как в шейдере мира: рисунок × цвет по маске, под ним — тень на породе.
  oreSwatch(o, pat) {
    const img = this.game.tex?.oreImg?.[pat];
    if (!img || !this.game.tex.ore) return null;
    const cache = this.oreFaces || (this.oreFaces = new Map());
    if (cache.has(o.id)) return cache.get(o.id);
    const S = 128, cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const c = cv.getContext('2d');
    c.drawImage(img, 0, 0, img.width / 2, img.height / 2, 0, 0, S, S);
    const d = c.getImageData(0, 0, S, S), q = d.data, lin = (v) => (v / 255) ** 2.2, col = [o.color >> 16 & 255, o.color >> 8 & 255, o.color & 255].map(lin);
    for (let i = 0; i < q.length; i += 4) {
      const sh = (q[i] / 255) * 2.2, m = q[i + 1] / 255, rim = q[i + 2] / 255;
      // под маской — цвет руды, вокруг — только тень (чёрным с прозрачностью)
      const a = m + (1 - m) * (1 - rim);
      for (let k = 0; k < 3; k++) q[i + k] = a > 0 ? Math.min(255, 255 * (Math.min(1, col[k] * sh) * m / a) ** (1 / 2.2)) : 0;
      q[i + 3] = 255 * a;
    }
    c.putImageData(d, 0, 0);
    // строки картинки растут к верху грани — образец переворачиваем, чтобы свет был сверху, как в мире
    const out = document.createElement('canvas');
    out.width = out.height = S;
    const oc = out.getContext('2d');
    oc.translate(0, S); oc.scale(1, -1); oc.drawImage(cv, 0, 0);
    cache.set(o.id, out);
    return out;
  }

  // Образец руды: как выглядит грань её блока в породе — тот же узор, что рисует мир.
  oreFace(id, x, y, s) {
    const { ctx } = this.p, o = ORES.find((q) => q.id === id), pat = ORE_PATTERNS.indexOf(o.pat);
    const rock = BLOCKS[rockAt(Math.round((o.y[0] + o.y[1]) / 2))].color;
    const css = (c) => `#${c.toString(16).padStart(6, '0')}`;
    ctx.fillStyle = css(Array.isArray(rock) ? rock[1] : rock);
    ctx.fillRect(x, y, s, s);
    const face = this.game.textures ? this.oreSwatch(o, pat) : null;
    if (face) ctx.drawImage(face, x, y, s, s);
    else {
      ctx.fillStyle = css(o.color);
      const n = 32, k = s / n;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (oreMask(pat, (i + 0.5) / n, (j + 0.5) / n, 7)) ctx.fillRect(x + i * k, y + j * k, k + 0.5, k + 0.5);
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeRect(x, y, s, s);
  }

  // Сетка плиток по ключам с листанием. Возвращает y под сеткой.
  grid(list, gx, gy, T, cols, rows, pageKey, zone, pager) {
    const per = cols * rows, pages = Math.max(1, Math.ceil(list.length / per));
    this[pageKey] = Math.min(pages - 1, Math.max(0, this[pageKey]));
    list.slice(this[pageKey] * per, (this[pageKey] + 1) * per).forEach((key, i) => {
      const x = gx + (i % cols) * (T + GAP), y = gy + Math.floor(i / cols) * (T + GAP);
      this.keyTile(x, y, T, key, { sel: this.item === key && zone === 'item' });
      this.zone(x, y, T, T, `${zone}:${key}`);
    });
    const y = gy + rows * (T + GAP) + 4;
    if (pages > 1) {
      this.button(gx, y, 110, 54, `${pager}:-1`, '◀', { off: this[pageKey] === 0 });
      this.text(`${this[pageKey] + 1} / ${pages}`, gx + 200, y + 38, 28, '#ffffff', 'center', 160);
      this.button(gx + 290, y, 110, 54, `${pager}:1`, '▶', { off: this[pageKey] >= pages - 1 });
    }
    return y;
  }

  // Шапка выбранного справа: плитка, имя, грейд, прочность, свойства, что умеет. Возвращает y под ней.
  head(dx, s) {
    const { it, q, key } = s, p = this.player;
    if (q) this.instTile(dx, 110, 150, q); else this.tile(dx, 110, 150, it, { count: p.count(key) });
    this.zone(dx, 110, 150, 150, `book:${it.id}`);
    this.info(dx + 130, 130);
    let y = this.wrap(it.name, dx + 170, 150, 34, q ? GRADES[q.g].color : '#ffffff', 350, 40);
    if (q) {
      y = this.wrap(q.parts ? `${GRADES[q.g].name} frame` : GRADES[q.g].name, dx + 170, y + 2, 24, GRADES[q.g].color, 350);
      if (q.parts && !gunWhole(q)) y = this.wrap(`Will not fire: needs a ${gunLacks(q).join(', ')}`, dx + 170, y + 2, 23, '#ff8a7a', 350);
      if (!q.parts && q.c > 1) y = this.wrap(`Condition ${condition(q)}${q.d <= 0 ? ' — worn out' : ''}`, dx + 170, y + 2, 24, q.d <= 0 ? '#ff8a7a' : 'rgba(200,215,235,0.9)', 350);
      if (it.kind === 'mag') y = this.wrap(q.n ? `${q.n} / ${magCap(q, it)} × ${ITEMS[q.a].name}` : `Empty · holds ${magCap(q, it)}`, dx + 170, y + 2, 24, '#ffd24a', 350);
    }
    y = Math.max(y + 14, 290);
    if (q) for (const f of q.fx) y = this.wrap(`✦ ${AFFIXES[f].name}: ${AFFIXES[f].desc}`, dx, y, 25, GRADES[q.g].color, 520, 32);
    if (!q?.parts) for (const line of describe(it, q)) y = this.wrap(line, dx, y, 25, '#9fd8ff', 520, 32);
    return y;
  }

  // Детали оружия: грейд, прочность, а у оружейного верстака — ещё «починить» и «заменить».
  // Что вставлено в оружие: четыре детали и магазин. Вставить, заменить и вынуть можно где угодно; чинить
  // (tools) — только у оружейного верстака.
  gunRows(dx, y, gun, tools) {
    const p = this.player, def = GUNS[gun.id], ctx = this.p.ctx, ROW = 50;
    for (const slot of PART_SLOTS) {
      const q = gun.parts[slot], spare = slot === 'frame' ? null : p.bestPart(gun.id, slot);
      this.text(PART_LABEL[slot], dx, y + 8, 24, q ? GRADES[q.g].color : '#ff8a7a', 'left', 100, 800);
      if (q) {
        this.text(`${Math.ceil(q.d)} / ${q.c}${q.fx.length ? ' ✦' : ''}`, dx + 104, y + 8, 22, q.d <= 0 ? '#ff8a7a' : '#ffffff', 'left', 150, 600);
        drawWear(ctx, q, dx + 104, y + 16, 150, 7);
        // отжившую деталь (spent) уже не чинят: вместо кнопки — пометка
        if (tools && spent(q)) this.text('LAST LIFE', dx + 310, y + 8, 17, '#ff8a7a', 'center', 92, 800);
        else if (tools) this.button(dx + 264, y - 20, 92, 44, `pfix:${slot}`, repairsLeft(q) === 1 ? 'REPAIR !' : 'REPAIR', { off: !canRepair(q) || !p.count(p.repairCost(q)), size: 18, r: 10 });
        if (slot !== 'frame') {
          this.button(dx + 362, y - 20, 96, 44, `pswap:${slot}`, spare ? `SWAP ${GRADES[spare.g].name[0]}` : 'SWAP', { off: !spare, size: 18, r: 10 });
          this.button(dx + 464, y - 20, 56, 44, `pout:${slot}`, 'OUT', { size: 18, r: 10 });
        }
      } else {
        this.text('empty', dx + 104, y + 8, 22, '#ff8a7a', 'left', 150, 600);
        this.button(dx + 264, y - 20, 256, 44, `pswap:${slot}`, spare ? `PUT IN · ${GRADES[spare.g].name}` : 'NONE IN THE BAG', { go: !!spare, off: !spare, size: 18, r: 10 });
      }
      y += ROW;
    }
    const m = gun.mag, more = p.mags(gun.id).length > 0;
    this.text('Mag', dx, y + 8, 24, m ? GRADES[m.g].color : 'rgba(200,215,235,0.7)', 'left', 100, 800);
    this.text(m ? `${m.n || 0} / ${magCap(m, ITEMS[m.id])}${m.n ? ' · ' + ITEMS[m.a].name : ''}` : 'none', dx + 104, y + 8, 22, m ? '#ffffff' : 'rgba(200,215,235,0.7)', 'left', 250, 600);
    this.button(dx + 362, y - 20, 96, 44, 'pmag', m ? 'SWAP' : 'PUT IN', { go: !m && more, off: !more, size: 18, r: 10 });
    if (m) this.button(dx + 464, y - 20, 56, 44, 'pout:mag', 'OUT', { size: 18, r: 10 });
    y += ROW;
    // ячейка обвеса: одна на оружие; несколько видов из сумки идут по кругу. Обвес изнашивается и не чинится
    const aq = gun.att, at = aq && ATTACH[aq.id], dead = at && aq.d <= 0, next = p.nextAtt(gun);
    this.text('Add-on', dx, y + 8, 24, dead ? '#ff8a7a' : at ? '#ffd24a' : 'rgba(200,215,235,0.7)', 'left', 100, 800);
    this.text(at ? `${at.name}${dead ? ' — worn out' : ''}` : 'none', dx + 104, y + 8, 22, dead ? '#ff8a7a' : at ? '#ffffff' : 'rgba(200,215,235,0.7)', 'left', 250, 600);
    if (at) drawWear(ctx, aq, dx + 104, y + 16, 150, 7);
    this.button(dx + 362, y - 20, 96, 44, 'patt', at ? 'SWAP' : 'PUT IN', { go: (!at || dead) && !!next, off: !next, size: 18, r: 10 });
    if (at) this.button(dx + 464, y - 20, 56, 44, 'pout:att', 'OUT', { size: 18, r: 10 });
    y += ROW;
    if (!gunWhole(gun)) {
      this.text('Parts you make go straight into a gun that lacks them', dx, y + 2, 21, 'rgba(160,190,215,0.85)', 'left', 520, 600);
      return y + 30;
    }
    const st = gunStats(gun, def, AMMO[gun.ch || gun.mag?.a] || AMMO.round_lead);
    this.text(`Fouling ${Math.round((gun.foul || 0) * 100)}% · jam ${pct(st.jam)} · misfire ${pct(st.dud)} · spread ×${(st.spread / def.spread).toFixed(2)}`, dx, y + 2, 22, gun.foul > 0.7 ? '#ff8a7a' : 'rgba(200,215,235,0.9)', 'left', 520, 600);
    for (const slot of PART_SLOTS) for (const f of gun.parts[slot].fx) { y += 28; this.text(`✦ ${PART_LABEL[slot]} — ${AFFIXES[f].name}: ${AFFIXES[f].desc}`, dx, y + 2, 21, GRADES[gun.parts[slot].g].color, 'left', 520, 600); }
    if (m) for (const f of m.fx) { y += 28; this.text(`✦ Mag — ${AFFIXES[f].name}: ${AFFIXES[f].desc}`, dx, y + 2, 21, GRADES[m.g].color, 'left', 520, 600); }
    if (at) { y += 28; this.text(dead ? `✦ ${at.name}: worn out — it does nothing now` : `✦ ${at.name}: ${at.desc} · ${Math.ceil(aq.d)} ${at.use === 'stab' ? 'thrusts' : 'shots'} left`, dx, y + 2, 21, dead ? '#ff8a7a' : '#ffd24a', 'left', 520, 600); }
    return y + 30;
  }

  drawBag() {
    const p = this.player;
    // слева — что надето
    Object.keys(SLOT_NAMES).forEach((s, i) => {
      const key = p.equip[s], y = 106 + i * 98, lit = s === 'lamp' && key && p.lampOn;
      if (key) this.keyTile(24, y, 90, key, { sel: key === this.item }); else this.tile(24, y, 90, null);
      this.zone(24, y, 90, 90, `slot:${s}`);
      this.text(SLOT_NAMES[s] + (lit ? ' · ON' : ''), 126, y + 32, 23, lit ? '#ffe08a' : 'rgba(160,190,215,0.85)', 'left', 160, 800);
      this.text(key ? p.itemOf(key).name : '—', 126, y + 64, 21, '#ffffff', 'left', 164, 600);
    });
    this.text(`Health ${Math.ceil(p.hp)} / ${p.maxHp()}`, 24, 628, 26, '#9ff0c0', 'left', 260);
    this.text(`Armor: −${Math.round((1 - p.damageMul()) * 100)}% damage`, 24, 660, 26, '#cfe2ff', 'left', 280);
    // уровень и перки
    const pts = points(p);
    this.text(`Level ${p.level}${p.level < LEVEL_MAX ? ` · ${Math.floor(p.xp)} / ${xpFor(p.level)} XP` : ''}`, 24, 698, 26, '#c9a8ff', 'left', 280);
    this.button(24, 714, 250, 64, 'tab:skills', pts ? `SKILLS · ${pts} ●` : 'SKILLS', { go: pts > 0, size: 26 });

    // фильтр: материалов много, и оружие с аптечками среди них теряются. Группа без вещей — серая
    const all = this.bagList(), has = new Set(all.map((k) => bagGroup(p.itemOf(k))));
    const FW = 118, fil = this.bagFilter;
    BAG_FILTERS.forEach(([id, name], i) => this.button(300 + i * (FW + 6), 102, FW, 50, `bfil:${id}`, name, { on: fil === id, off: id !== 'all' && id !== fil && !has.has(id), size: 20 }));
    const list = fil === 'all' ? all : all.filter((k) => bagGroup(p.itemOf(k)) === fil);
    if (!list.length) this.text(all.length ? 'Nothing of this kind in the bag' : 'The bag is empty', 320, 220, 30, 'rgba(200,215,235,0.7)');
    this.grid(list, 300, 162, 116, 6, 5, 'bagPage', 'item', 'bpage');

    const dx = 1060, s = this.sel();
    if (!s) { this.text('Pick an item', dx, 170, 32, 'rgba(200,215,235,0.7)'); return; }
    const { it, q, key } = s;
    let y = this.head(dx, s);
    if (q?.parts) y = this.gunRows(dx, y, q, false);
    if (!q) { this.text(`A chest cell holds ${stackOf(key)} of these`, dx, y + 22, 22, 'rgba(160,190,215,0.85)', 'left', 520, 600); y += 34; }
    y = Math.max(y + 10, q?.parts ? y : 470);
    const slot = it.slot || (it.kind === 'light' ? 'off' : null);
    if (slot === 'lamp') {
      // фонарь: надеть и снять — и тут же выключатель
      const on = p.equip.lamp === key;
      this.button(dx, y, on ? 254 : 520, 70, 'act:equip', on ? 'TAKE OFF' : 'PUT ON', { go: !on, size: 30 });
      if (on) this.button(dx + 266, y, 254, 70, 'act:lamp', p.lampOn ? 'SWITCH OFF' : 'SWITCH ON', { go: !p.lampOn, on: p.lampOn, size: 28 });
      y += 82;
    } else if (slot) {
      const on = p.equip[slot] === key;
      this.button(dx, y, 520, 70, 'act:equip', on ? 'TAKE OFF' : slot === 'off' ? 'TO OFF HAND' : 'PUT ON', { go: !on, size: 30 });
      y += 82;
    }
    // главное оружие: своё место за спиной вместо ячейки пояса — кнопка делит ряд с кнопкой пояса
    const back = !!q && mainOk(it);
    if (back) {
      const on = p.equip.main === key;
      this.button(dx, y, 254, 70, 'act:main', on ? 'OFF THE BACK' : 'ON THE BACK', { go: !on && !p.mainKey(), on, size: 26 });
    }
    if (this.holdable(it)) {
      const on = p.hotbar.includes(key);
      if (back) this.button(dx + 266, y, 254, 70, 'act:belt', on ? 'TO THIS SLOT' : 'ADD TO BELT', { size: 26 });
      else this.button(dx, y, 520, 70, 'act:belt', on ? 'MOVE TO SELECTED BELT SLOT' : 'ADD TO BELT', { size: 28 });
    }
    if (back || this.holdable(it)) y += 82;
    if (it.kind === 'bow') {
      // какой стрелой он выстрелит; кнопка листает виды, что есть в сумке
      const a = p.arrowFor(q);
      this.button(dx, y, 520, 64, 'act:arrow', a ? `ARROWS: ${ITEMS[a].name.toUpperCase()} × ${p.count(a)}` : 'NO ARROWS IN THE BAG', { off: !a, size: 24 });
      y += 72;
      // в какой руке лук в шлеме: выбор запоминается (стрелы достаёт другая)
      const mainSide = this.hooks.hand?.() === 'left' ? 'left' : 'right', side = p.bowSwap ? (mainSide === 'left' ? 'right' : 'left') : mainSide;
      this.button(dx, y, 520, 64, 'act:bowhand', `BOW HAND IN VR: ${side.toUpperCase()} — SWITCH`, { size: 24 });
      y += 76;
    }
    if (it.kind === 'mag') {
      const cap = magCap(q, it);
      this.button(dx, y, 254, 70, 'act:load', 'LOAD', { go: (q.n || 0) < cap, off: (q.n || 0) >= cap, size: 30 });
      this.button(dx + 266, y, 254, 70, 'act:unload', 'UNLOAD', { off: !q.n, size: 30 });
      y += 82;
    }
    if (it.kind === 'gun' || it.kind === 'mag') { this.button(dx, y, 520, 60, 'bench:loadall', 'LOAD ALL MAGAZINES', { size: 26 }); y += 72; }
    if (it.heal) { this.button(dx, y, 520, 70, 'act:eat', 'USE', { go: p.hp < p.maxHp(), off: p.hp >= p.maxHp(), size: 30 }); y += 82; }
    if (q?.parts && !p.bare(q)) { this.wrap('Repair and clean it at a gun bench — the Bench tab.', dx, y + 26, 22, 'rgba(160,190,215,0.8)', 520, 28); return; }
    // уничтожить навсегда — внизу, отдельно от остального, и только со второго нажатия
    const by = Math.max(y + 10, 790), n = q ? 1 : p.count(key), armed = this.doom;
    if (armed) this.text('Gone for good — press again to confirm', dx, by - 12, 22, '#ffb3a6', 'left', 520, 700);
    if (n > 1) {
      this.button(dx, by, 254, 60, 'doom:one', armed === 'one' ? 'SURE? DESTROY 1' : 'DESTROY 1', { bad: armed === 'one', warn: true, size: 24 });
      this.button(dx + 266, by, 254, 60, 'doom:all', armed === 'all' ? `SURE? ALL ${n}` : `DESTROY ALL ${n}`, { bad: armed === 'all', warn: true, size: 24 });
    } else this.button(dx, by, 520, 60, 'doom:all', armed === 'all' ? 'SURE? DESTROY IT' : 'DESTROY', { bad: armed === 'all', warn: true, size: 24 });
  }

  // Перки: уровень и опыт сверху, под ними ярлыки листов; на листе три ветки — по три перка в три ступени
  // и одно мастерство за несколько очков. Кнопка вкладывает очки.
  drawSkills() {
    const p = this.player, { ctx } = this.p, pts = points(p), top = p.level >= LEVEL_MAX;
    this.button(24, 104, 150, 56, 'tab:bag', '◀ BAG', { size: 24 });
    this.text(`LEVEL ${p.level}`, 200, 144, 40, '#c9a8ff', 'left', 260, 900);
    // полоса опыта
    const bx = 440, bw = 560, f = top ? 1 : Math.min(1, p.xp / xpFor(p.level));
    rr(ctx, bx, 116, bw, 30, 8); ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fill();
    if (f > 0) { rr(ctx, bx, 116, Math.max(16, bw * f), 30, 8); ctx.fillStyle = '#9a6cff'; ctx.fill(); }
    this.text(top ? 'the last level' : `${Math.floor(p.xp)} / ${xpFor(p.level)} XP`, bx + bw / 2, 139, 22, '#ffffff', 'center', bw, 800);
    this.text(pts ? `Perk points to spend: ${pts}` : 'No perk points: one comes with every level', 1030, 139, 26, pts ? '#9ff0c0' : 'rgba(200,215,235,0.7)', 'left', 540, 800);
    // листы: на ярлыке — сколько очков в лист уже вложено
    const sheet = SHEETS[this.sheet] || SHEETS[0], SW = (W - 48 - (SHEETS.length - 1) * 10) / SHEETS.length;
    SHEETS.forEach((s, i) => {
      const n = spentIn(p, s);
      this.button(24 + i * (SW + 10), 170, SW, 52, `sheet:${i}`, n ? `${s.name} · ${n}` : s.name, { on: s === sheet, size: 24 });
    });
    // ниже 846 — пояс: он общий для всех вкладок
    const CW = 500, T = 138, TM = 152, Y0 = 262;
    sheet.branches.forEach(([bid, title], c) => {
      const x = 24 + c * (CW + 26);
      this.text(title, x, 252, 24, '#9fd8ff', 'left', CW, 900);
      const list = PERKS.filter((q) => q.branch === bid);
      [...list.filter((q) => !q.master), ...list.filter((q) => q.master)].forEach((q, r) => {
        const y = Y0 + r * (T + 6), h = q.master ? TM : T, n = p.perks[q.id] || 0, full = n >= q.max;
        rr(ctx, x, y, CW, h, 14); ctx.fillStyle = q.master ? 'rgba(255,196,64,0.09)' : 'rgba(255,255,255,0.05)'; ctx.fill();
        if (q.master) { ctx.lineWidth = 2; ctx.strokeStyle = n ? '#ffd24a' : 'rgba(255,210,74,0.45)'; ctx.stroke(); }
        this.text(q.name, x + 16, y + 33, 26, q.master ? '#ffd24a' : '#ffffff', 'left', 300, 800);
        // ступени
        for (let i = 0; i < q.max; i++) { rr(ctx, x + CW - 18 - (q.max - i) * 36 + 8, y + 12, 28, 28, 6); ctx.fillStyle = i < n ? (q.master ? '#ffd24a' : '#9a6cff') : 'rgba(255,255,255,0.14)'; ctx.fill(); }
        if (q.master) this.text('MASTERY', x + CW - 62, y + 32, 18, 'rgba(255,210,74,0.8)', 'right', 150, 800);
        const line = q.master ? q.text(1) : n ? `Now: ${q.text(n)}` : `Gives: ${q.text(1)}`;
        const ty = this.wrap(line, x + 16, y + 60, 19, n ? '#9ff0c0' : 'rgba(200,215,235,0.85)', CW - 180, 23);
        if (n && !full) this.text(`Next rank: ${q.val(n + 1)}`, x + 16, Math.min(ty + 2, y + h - 10), 19, 'rgba(200,215,235,0.85)', 'left', CW - 180, 600);
        const can = !full && pts >= q.cost;
        this.button(x + CW - 152, y + h - 62, 138, 50, `perk:${q.id}`, full ? (q.master ? 'LEARNED' : 'MAX') : q.cost > 1 ? `LEARN · ${q.cost} ●` : 'LEARN', { go: can, off: !can, size: q.cost > 1 || (full && q.master) ? 21 : 24 });
      });
    });
  }

  // Верстак: слева — сборка оружия и все вещи из сумки, справа — что сделать с выбранной: починить, довести
  // (пять одинаковых → одна грейдом выше), переплавить; оружию — заменить деталь, почистить, разобрать.
  drawBench() {
    const p = this.player, fix = this.fixNear(), guns = this.gunsNear(), known = this.fixKnown();
    this.button(24, 110, 330, 64, 'bench:loadall', 'LOAD ALL MAGAZINES', { size: 24 });
    if (!known) this.text('A frame is the gun: barrel, slide, spring and magazine go into it — pick the gun to see what is inside', 24, 210, 24, 'rgba(160,190,215,0.85)', 'left', 1000, 600);
    else if (!fix) this.text('Stand next to an anvil or a gun bench to repair, refine and recycle', 24, 210, 24, '#ffd9a0', 'left', 1000, 600);
    else if (!guns) this.text('Gun parts are repaired and guns cleaned at a gun bench', 24, 210, 24, 'rgba(160,190,215,0.85)', 'left', 1000, 600);
    else this.text('A frame is the gun: barrel, slide, spring and magazine go into it — pick the gun to see what is inside', 24, 210, 24, 'rgba(160,190,215,0.85)', 'left', 1000, 600);
    const list = this.gearList().map(keyOf);
    if (!list.length) this.text('Nothing made yet: tools, parts, armor and stations appear here', 44, 290, 28, 'rgba(200,215,235,0.7)', 'left', 900);
    this.grid(list, 24, 232, 116, 8, 4, 'benchPage', 'item', 'npage');

    const dx = 1060, s = this.sel();
    if (!s || !s.q) { this.text('Pick a thing to work on', dx, 170, 30, 'rgba(200,215,235,0.7)'); return; }
    const { it, q } = s;
    let y = this.head(dx, s);
    if (q.parts) {
      y = this.gunRows(dx, y, q, guns) + 8;
      this.button(dx, y, 254, 64, 'bench:clean', 'CLEAN · 1 cloth', { go: guns && q.foul > 0.01 && p.count('cloth') > 0, off: !guns || !(q.foul > 0.01), size: 24 });
      this.button(dx + 266, y, 254, 64, 'bench:strip', 'TAKE ALL PARTS OUT', { off: p.bare(q), size: 22 });
      // пустую рамку можно довести и переплавить, как любую деталь
      if (!p.bare(q)) return;
      y += 68;
    }
    if (!known) return;       // наковальня ещё не исследована: ни ремонта, ни доводки, ни переплавки
    y = Math.max(y + 10, 500);
    const mat = p.repairCost(q), can = fix && canRepair(q) && it.kind !== 'station';
    if (it.kind !== 'station' && !q.parts && !it.att && !q.nr) {
      const left = repairsLeft(q), gone = spent(q);
      this.button(dx, y, 520, 66, 'bench:repair', gone ? 'CANNOT BE REPAIRED AGAIN' : mat ? `REPAIR · 1 ${ITEMS[mat].name}` : 'REPAIR', { go: can && p.count(mat) > 0, off: !can, size: gone ? 23 : 26 });
      // ремонтов не бесконечно: каждый срезает потолок, ниже половины исходного вещь уже не чинят
      const after = `${q.c} → ${repairTop(q)}`;
      if (gone) this.text('It falls apart when it wears out — recycle it before that', dx, y + 92, 21, '#ff8a7a', 'left', 520, 600);
      else if (left === 1) this.text(`Last repair: top ${after}, then it falls apart when worn out`, dx, y + 92, 21, '#ffb060', 'left', 520, 600);
      else if (q.c > 1) this.text(can ? `Top condition after it: ${after} · repairs left: ${left}` : `Repairs left: ${left}`, dx, y + 92, 21, 'rgba(160,190,215,0.85)', 'left', 520, 600);
      y += 108;
    }
    const n = p.mergeCount(q), top = q.g >= MERGE_TOP;
    this.button(dx, y, 520, 66, 'bench:merge', top ? 'REFINE — only up to Excellent' : `REFINE ${Math.min(n, MERGE_N)} / ${MERGE_N} → ${GRADES[q.g + 1].name}`, { go: fix && p.canMerge(q), off: !fix || top, size: 24 });
    y += 78;
    const r = recipeOf(q.parts ? q.parts.frame.id : q.id), armed = this.doom === 'recycle';
    if (r) {
      this.button(dx, y, 520, 66, 'bench:recycle', armed ? 'SURE? RECYCLE IT' : `RECYCLE → ~${(r.ins[0][1] * RECYCLE * (1 + perk(p, 'recycle'))).toFixed(1)} ${ITEMS[r.ins[0][0]].name}`, { bad: armed, warn: true, off: !fix, size: 24 });
    }
  }

  // Сундук: слева он, справа сумка; щелчок по предмету перекладывает его на другую сторону — стопку по одному,
  // по десять или всю (кнопки посередине), вещь — целиком.
  // Ряд плиток с подписью: entries — [{ it, count, q, zone, sel, tag }]. Возвращает y под рядом.
  // Ряд плиток с подписью. В ряд встаёт столько, сколько влезает в 700 px; остальное — числом «+N» в последней
  // клетке. take — { id, label, off }: кнопка в строке подписи справа (забрать то, что в ряду).
  tiles(label, x, y, entries, T = 80, empty = '—', take = null) {
    this.text(label, x, y, 22, 'rgba(160,190,215,0.85)', 'left', take ? 520 : 700, 800);
    if (take) this.button(x + 700 - 176, y - 30, 176, 38, take.id, take.label, { off: take.off, size: 20, r: 10 });
    if (!entries.length) { this.text(empty, x + 4, y + Math.min(50, 12 + T * 0.6), 24, 'rgba(200,215,235,0.55)', 'left', 690, 600); return y + T + (T < 80 ? 34 : 22); }
    const cap = Math.floor((700 + GAP) / (T + GAP)), show = entries.length > cap ? cap - 1 : entries.length;
    entries.slice(0, show).forEach((o, i) => {
      const tx = x + i * (T + GAP), ty = y + 12;
      if (o.q) this.instTile(tx, ty, T, o.q, { sel: o.sel }); else this.tile(tx, ty, T, o.it, { count: o.count, sel: o.sel, tag: o.tag, tagColor: '#9fd8ff' });
      if (o.zone) this.zone(tx, ty, T, T, o.zone);
    });
    if (show < entries.length) this.text(`+${entries.length - show}`, x + show * (T + GAP) + T / 2, y + 12 + T / 2 + 10, Math.round(T * 0.36), 'rgba(200,215,235,0.85)', 'center', T, 800);
    return y + T + 34;
  }

  drawMachine() {
    const f = this.factory, e = this.machine, M = MACHINES[e.kind], lx = 24, T = 80;
    const outs = (e.out || []).map((o) => (o.q ? { q: o.q } : { it: ITEMS[o.id], count: o.n }));
    const ins = Object.entries(e.in || {}).filter(([, n]) => n > 0).map(([id, n]) => ({ it: ITEMS[id], count: n }));
    const bad = ['nopower', 'emp', 'nobit', 'noore', 'out', 'sealed', 'far', 'nofuel', 'nofit', 'noammo'].includes(e.st);
    if (e.kind === 'pylon') f.stepPylon(e);
    this.text(M.name, lx, 142, 36, GRADES[e.g].color, 'left', 700, 800);
    this.text(`● ${f.status(e)}`, lx, 178, 26, e.st === 'work' ? '#9ff0c0' : bad ? '#ff8a7a' : '#ffd24a', 'left', 700, 800);
    const dome = e.kind === 'dome';
    let y = this.wrap(M.hint + (M.power ? '. Needs power.' : '.') + (dome ? ` This one covers ${(ENV.dome.r * gstat(e) * mod(e, 'reach')).toFixed(1)} blocks around itself — ${(ENV.dome.r * gstat(e) * mod(e, 'reach') * 2).toFixed(0)} across.` : e.g ? ` ${GRADES[e.g].name}: works ×${gstat(e).toFixed(2)}.` : ''), lx, 210, 22, 'rgba(200,215,235,0.8)', 700, 27) + 16;
    // куполу нечего ни класть, ни поворачивать: под описанием — только что он делает сейчас
    if (dome) {
      const g = this.game, inside = g.inDome, belt = g.gen.beltAt(e.x, e.z);
      this.wrap(ENV.toxic.belts.includes(belt) ? (inside ? 'You stand inside its bubble: no filter is spent, nothing rusts, the water does not burn.' : 'You stand outside its bubble.') : `The air of the ${BELTS[belt]} is clean without it: a dome is for the ${BELTS[ENV.toxic.belts[0]]}.`, lx, y + 8, 24, inside ? '#9ff0c0' : '#ffd24a', 700, 30);
      return;
    }

    // повернуть уже стоящую машину
    if (e.kind !== 'lift' && e.kind !== 'pylon') this.button(590, 104, 130, 50, 'mturn', 'TURN ⟳', { size: 22 });      // (купол до этой строки не доходит)
    const mags = e.kind === 'maker' && e.grp === 'mags';
    if (M.groups) {
      // конструктор: сначала — чем он занят
      M.groups.forEach((g, i) => this.button(lx + (i % 5) * 142, y - 14 + Math.floor(i / 5) * 48, 136, 42, `mgrp:${g.id}`, g.name, { on: e.grp === g.id, size: 20 }));
      y += 48 * Math.ceil(M.groups.length / 5) + 12;
      if (!e.grp) { this.text('Choose what this constructor makes', lx, y, 23, '#ffd24a', 'left', 700, 600); y += 30; }
    }
    const grp = M.groups?.find((o) => o.id === e.grp);
    // конструктор показывает только то, что игрок уже умеет делать сам (и то, что на нём выбрано)
    const known = (r) => !r.src || this.player.knows(r.src) || M.make.indexOf(r) === e.rec;
    const list = !M.make ? null : M.groups ? M.make.filter((r) => r.grp === e.grp && known(r)) : M.make;
    if (mags) {
      y = this.tiles(`MAGAZINES — ${grp.hint}`, lx, y, e.mags.map((q) => ({ q })), T, 'None: click magazines in the bag, or keep them in a chest next to it');
    } else if (list?.length) {
      // что делать: печь плавит всё, что пришло, или одно выбранное; конструктор — только выбранное (✕ — ничего)
      // плитки рецептов мельчают, когда их много: больше двух рядов меню не занимает
      const nt = list.length + (M.groups || list.length > 1 ? 1 : 0), R = nt <= 8 ? T : nt <= 20 ? 62 : 47, per = nt <= 8 ? 8 : nt <= 20 ? 10 : 13;
      this.text(grp ? `MAKES — ${grp.hint}` : 'MAKES', lx, y, 21, 'rgba(160,190,215,0.85)', 'left', 700, 800);
      // у машины с единственным рецептом (теплица) выбирать нечего: кнопки «любой» нет
      const k0 = M.groups || list.length > 1 ? 1 : 0;
      if (k0) this.button(lx, y + 12, R, R, 'mrec:-1', M.groups ? '✕' : 'ANY', { on: e.rec < 0, size: M.groups ? 30 : 22 });
      list.forEach((r, j) => {
        const i = M.make.indexOf(r), k = j + k0, x = lx + (k % per) * (R + GAP), ty = y + 12 + Math.floor(k / per) * (R + GAP);
        // одно и то же из разного сырья: плитки различает подпись — из чего
        this.tile(x, ty, R, ITEMS[r.out], { sel: e.rec === i, count: r.n, tag: recTag(list, r), tagColor: '#9fd8ff' });
        this.zone(x, ty, R, R, `mrec:${i}`);
      });
      y += 12 + Math.ceil((list.length + k0) / per) * (R + GAP) + 26;
      const r = e.rec >= 0 ? M.make[e.rec] : null;
      this.text(r ? `${r.n} × ${ITEMS[r.out].name}  ←  ${r.ins.map(([id, n]) => `${n} ${ITEMS[id].name}`).join(' + ') || `nothing but power, every ${r.time} s`}` : M.groups ? 'Nothing chosen — it waits. Click what it should make' : 'Makes whatever it has the inputs for, each in turn', lx, y, 24, r || !M.groups ? '#ffffff' : '#ffd24a', 'left', 700, 600);
      if (r && ITEMS[r.out].inst) {
        y += 32;
        this.text('Grade odds', lx, y, 22, 'rgba(160,190,215,0.85)', 'left', 150, 800);
        gradeOdds(stationU(e)).forEach((v, i) => this.text(v >= 0.1 ? `${Math.round(v * 100)}%` : `${(v * 100).toFixed(1)}%`, lx + 150 + i * 76, y, 24, GRADES[i].color, 'left', 74, 800));
      }
      y += 40;
    } else if (grp && !mags) {
      // вся группа по чертежу (дробление) — сказать, какой нужен
      const need = M.make.find((r) => r.grp === e.grp && r.src?.plan && !this.player.plans.has(r.src.plan))?.src.plan;
      this.text(need ? `${grp.name}: needs the blueprint "${PLAN[need].name}" from a bunker` : `${grp.name}: nothing here that you know how to make yet`, lx, y + 8, 24, '#ffd24a', 'left', 700, 600);
      y += 44;
    } else if (FCFG.drills[e.kind]) {
      const by = y, kx = lx + 380, worn = e.spent?.length || 0;
      y = this.tiles('DRILL BIT — click to take', lx, y, e.bit ? [{ q: e.bit, zone: 'mtake:bit' }] : [], T, 'None: click one in the bag');
      // что делать со стёртой коронкой: лежать в буре или ехать по ленте с рудой
      this.text('A WORN-OUT BIT', kx, by, 22, 'rgba(160,190,215,0.85)', 'left', 320, 800);
      this.button(kx, by + 12, 156, 36, 'mbitkeep:1', 'STAYS HERE', { on: !!e.keepBit, size: 20, r: 10 });
      this.button(kx + 164, by + 12, 156, 36, 'mbitkeep:0', 'GOES OUT', { on: !e.keepBit, size: 20, r: 10 });
      if (worn) this.button(kx, by + 54, 320, 34, 'mtake:spent', `TAKE ${worn} WORN-OUT`, { go: true, size: 20, r: 10 });
      else this.text(e.keepBit ? 'kept inside until you take it' : 'leaves by the belt with the ore', kx, by + 78, 20, 'rgba(200,215,235,0.6)', 'left', 320, 600);
      // сколько руды осталось под буром: по каждому виду — штук, а не блоков
      const found = e.found ? Object.keys(e.found).map((id) => ({ it: ITEMS[id], count: f.oreLeft(e, id), sel: e.ore === id, zone: `more:${id}` })) : [];
      y = this.tiles(e.sealed ? 'ORE LEFT BELOW — more is sealed by the relays of this belt' : e.st === 'pick' || e.st === 'out' ? 'ORE LEFT BELOW — click the one to drill' : 'ORE LEFT BELOW — it drills the one you chose; click another to switch', lx, y, found, T, e.found === undefined ? 'It has not looked yet' : e.sealed ? 'Only sealed ore here: break the relays of this belt (red marks on the map)' : 'No ore within reach: move the drill onto a vein');
    } else if (e.kind === 'turret') {
      const n = ins.reduce((a, o) => a + o.count, 0);
      this.text(`${n} of ${FCFG.turret.ammo} rounds · ${e.shots || 0} fired`, lx, y + 4, 26, n ? '#ffffff' : '#ff8a7a', 'left', 700, 700);
      this.text(`Reach ${Math.round(FCFG.turret.range * mod(e, 'reach'))} blocks; a shot every ${(FCFG.turret.every / (gstat(e))).toFixed(2)} s; it does not fire through blocks`, lx, y + 40, 22, 'rgba(200,215,235,0.8)', 'left', 700, 600);
      y = this.tiles('ROUNDS — the best go first', lx, y + 84, ins, T, 'Empty: click rounds in the bag, or put a chest of them next to the turret');
    } else if (e.kind === 'loader') {
      // список загрузчика: только названное в нём он и перекладывает
      const a = e.only || [];
      y = this.tiles(a.length ? 'CARRIES ONLY THESE — click one to take it off the list' : 'CARRIES EVERYTHING', lx, y, a.filter((id) => ITEMS[id]).map((id) => ({ it: ITEMS[id], zone: `model:${id}` })), T, `Click a thing below or in the bag: the loader will carry only what is on its list (up to ${FCFG.onlyList} kinds)`);
      // что лежит в сундуке или машине за его спиной: щелчок вносит вид в список — не нужно держать такую вещь в сумке
      const src = f.behind(e), there = !src ? [] : src.kind === 'chest' ? [...src.c.gear.map((q) => q.id), ...src.c.items.map((q) => q[0])] : (src.out || []).map((o) => (o.q ? o.q.id : o.id));
      const more = [...new Set(there)].filter((id) => ITEMS[id] && !a.includes(id));
      y = this.tiles(!src ? 'NOTHING STANDS BEHIND IT' : `IN THE ${src.kind === 'chest' ? 'CHEST' : MACHINES[src.kind].name.toUpperCase()} BEHIND — click what it should take`, lx, y, more.map((id) => ({ it: ITEMS[id], zone: `moadd:${id}` })), T, !src ? 'A loader takes from the chest or machine behind it' : there.length ? 'Everything there is on the list already' : 'It is empty now');
    } else if (FCFG.sources[e.kind]) {
      const cap = Math.round(FCFG.sources[e.kind].power * gstat(e)), gen = e.kind === 'generator';
      const net = f.netInfo(e);
      this.text(`Powers ${e.last || 0} of ${cap} machines`, lx, y + 4, 26, '#ffffff', 'left', 700, 700);
      this.text(net.boilers > 1 || net.pylons ? `Its network: ${net.boilers} sources, ${net.pylons} pylons — ${net.load} of ${net.cap} machines` : `Reaches ${FCFG.boilerRange} blocks; pylons carry it further`, lx + 330, y + 4, 22, 'rgba(200,215,235,0.8)', 'left', 380, 600);
      this.text(e.burn > 0 ? `Fire lasts ${Math.ceil(e.burn)} s more — it burns only while something runs` : 'The fire is out', lx, y + 40, 24, e.burn > 0 ? '#ffd24a' : 'rgba(200,215,235,0.7)', 'left', 700, 600);
      y = this.tiles('FUEL', lx, y + 84, ins, T, gen ? 'Empty: click fuel canisters in the bag, or put a chest of them next to the generator' : 'Empty: click coal or wood in the bag, or put a chest of it next to the boiler');
    } else if (e.kind === 'pylon') {
      const net = f.netInfo(e);
      this.text(net.boilers ? `Network: ${net.boilers} boiler${net.boilers > 1 ? 's' : ''}, ${net.pylons} pylon${net.pylons > 1 ? 's' : ''}` : 'No boiler in this network', lx, y + 4, 26, net.boilers ? '#ffffff' : '#ff8a7a', 'left', 700, 700);
      this.text(net.boilers ? `Powering ${net.load} of ${net.cap} machines` : `Stand it within ${FCFG.pylonLink} blocks of a boiler or of a pylon that leads to one`, lx, y + 40, 24, 'rgba(200,215,235,0.8)', 'left', 700, 600);
      y += 84;
    } else if (e.kind === 'splitter') {
      y = this.tiles('INSIDE', lx, y, e.items.map((o) => (o.q ? { q: o.q } : { it: ITEMS[o.id] })), 60, 'Nothing');
      y = this.drawOutputs(e, lx, y);
    } else if (e.kind === 'belt' || e.kind === 'lift') {
      y = this.tiles(e.kind === 'belt' ? 'ON THE BELT' : 'INSIDE', lx, y, e.items.map((o) => (o.q ? { q: o.q } : { it: ITEMS[o.id] })), T, 'Nothing');
    } else if (e.kind === 'recycler') {
      this.text('MELTS GRADES UP TO', lx, y, 22, 'rgba(160,190,215,0.85)', 'left', 400, 800);
      for (let g = 0; g < 4; g++) this.button(lx + g * 172, y + 12, 164, 56, `mgrade:${g}`, GRADES[g].name.toUpperCase(), { on: e.maxG === g, size: 22 });
      y = this.tiles('WAITING', lx, y + 104, e.inq.map((q) => ({ q })), T, 'Nothing: click a thing in the bag, or feed it from a chest');
    }

    if ((list?.length && !mags) || FCFG.drills[e.kind]) {
      // сколько продукта держать в сундуке впереди
      this.text('STOP WHEN THE CHEST AHEAD HOLDS', lx, y, 22, 'rgba(160,190,215,0.85)', 'left', 390, 800);
      FCFG.keep.slice().sort((a, b) => (a || 1e9) - (b || 1e9)).forEach((n, i) => this.button(lx + 404 + i * 60, y - 30, 54, 44, `mkeep:${n}`, n ? String(n) : '∞', { on: e.keep === n, size: 22 }));
      y += 48;
    }
    // машине без сырья (теплица) строка входа ни к чему
    const fed = mags || (list?.length && M.make.some((r) => r.ins.length));
    const anyIn = ins.length || e.items?.length || e.inq?.length || e.mags?.length;
    // ряды сырья и готового всегда умещаются над поясом: плитки мельчают под оставшееся место. Кнопки «забрать»
    // стоят в строке подписи ряда, а не под ним, — их не закрывает и не уводит за край
    const rows = (fed ? 1 : 0) + (e.out ? 1 : 0), S = Math.max(44, Math.min(M.groups ? 62 : T, Math.floor((MENU_BOTTOM - y) / Math.max(1, rows)) - 34));
    if (fed) y = this.tiles(mags ? 'ROUNDS' : 'INPUT', lx, y, ins, S, mags ? 'None' : 'Empty: click things in the bag, or stand a chest against the machine', { id: 'mtake:in', label: 'TAKE INPUT', off: !anyIn });
    if (e.out) y = this.tiles('OUTPUT — goes to whatever stands in front', lx, y, outs, S, 'Empty', { id: 'mtake:out', label: 'TAKE OUTPUT', off: !outs.length });
    // у машин без ряда сырья (лента, труба, разветвитель, котёл, переплавка) — одна кнопка под меню
    if ((e.in || e.items || e.inq) && !fed && !M.make) {
      this.button(lx, Math.min(y, MENU_BOTTOM - 54), 220, 54, 'mtake:in', e.kind === 'belt' || e.kind === 'splitter' || e.kind === 'lift' ? 'TAKE ALL' : FCFG.sources[e.kind] ? 'TAKE FUEL' : e.kind === 'turret' ? 'TAKE ROUNDS' : 'TAKE INPUT', { off: !anyIn, size: 24 });
    }

    this.text('PER CLICK', 792, 200, 20, 'rgba(160,190,215,0.85)', 'center', 100, 800);
    [['1', '1'], ['10', '10'], ['half', 'HALF'], ['all', 'ALL']].forEach(([id, label], i) => this.button(744, 216 + i * 74, 96, 64, `amt:${id}`, label, { on: this.amt === id, size: id === 'half' ? 24 : 28 }));
    const bag = this.bagList(), rx = 852;
    // у разветвителя с выбранным выходом щелчок по вещи в сумке не кладёт её, а вносит в список выхода
    const pick = e.kind === 'splitter' && this.side >= 0, only = e.kind === 'loader';
    this.text(pick ? `BAG — click a thing: only it will go ${SIDES[this.side].toLowerCase()}` : only ? 'BAG — click a thing to put it on the list' : 'BAG — click a thing to put it in', rx, 140, 26, pick ? '#ffd24a' : '#9fd8ff', 'left', 700, 800);
    if (!bag.length) this.text('The bag is empty', rx + 20, 220, 30, 'rgba(200,215,235,0.7)');
    this.grid(bag, rx, 160, 110, 6, 5, 'bagPage', pick ? 'mfadd' : only ? 'moadd' : 'mput', 'bpage');
  }

  // Выходы разветвителя: у каждого — что стоит за ним и список вещей, которые идут только туда. Выход выбирают
  // кнопкой, потом щёлкают по вещи в сумке или в строке «проходило»; щелчок по плитке списка убирает её.
  drawOutputs(e, lx, y) {
    const f = this.factory, any = !!e.filt, S = 60, dim = 'rgba(200,215,235,0.6)';
    if (!this.player.plans.has('sort')) {
      // без чертежа разветвитель только делит поровну (уже заданные списки продолжают работать)
      this.text('OUTPUT LISTS', lx, y, 22, 'rgba(160,190,215,0.85)', 'left', 700, 800);
      return this.wrap(`Deals to the front, the left and the right in turn. Sending chosen things to a chosen output needs the blueprint "${PLAN.sort.name}" — look for bunkers ${BUNKER.where}: a concrete hut under a mast with a light.${any ? ' The lists already set here keep working.' : ''}`, lx, y + 34, 23, '#ffd24a', 700, 30) + 10;
    }
    this.text('OUTPUTS — pick one, then click a thing: only it will go there', lx, y, 22, 'rgba(160,190,215,0.85)', 'left', 700, 800);
    y += 12;
    for (let s = 0; s < 3; s++) {
      const [x, z] = f.sideCell(e, s), n = f.at(x, e.y, z), a = e.filt?.[s] || [];
      this.button(lx, y, 168, S, `mside:${s}`, `${SIDES[s]} ${'▲◀▶'[s]}`, { on: this.side === s, size: 22 });
      this.text(n ? `to ${n.kind === 'chest' ? 'a chest' : MACHINES[n.kind].name.toLowerCase()}` : 'nothing stands there', lx + 180, y + 20, 19, n ? '#9fd8ff' : dim, 'left', 215, 600);
      // метка грейда: вещи с грейдом не ниже этого идут сюда (щелчок меняет её по кругу)
      const gm = e.gmin?.[s] || 0;
      this.button(lx + 178, y + 28, 214, 30, `mgmin:${s}`, gm ? `GRADE: ${GRADES[gm].name.toUpperCase()}+` : a.length ? 'ONLY THESE · ANY GRADE' : any ? 'THE REST · ANY GRADE' : 'ANY GRADE', { on: gm > 0, size: 16, r: 8 });
      a.forEach((id, i) => {
        const tx = lx + 400 + i * (S + GAP);
        this.tile(tx, y, S, ITEMS[id], {});
        this.zone(tx, y, S, S, `mfdel:${s}:${id}`);
      });
      y += S + 8;
    }
    const seen = (e.seen || []).filter((id) => ITEMS[id]);
    if (this.side >= 0 && seen.length) {
      this.text('PASSED THROUGH — click to add', lx, y + 18, 22, 'rgba(160,190,215,0.85)', 'left', 380, 800);
      seen.slice(0, 5).forEach((id, i) => {
        const tx = lx + 400 + i * (S + GAP);
        this.tile(tx, y, S, ITEMS[id], {});
        this.zone(tx, y, S, S, `mfadd:${id}`);
      });
      y += S + 8;
    } else { this.text(`${any ? 'Click a thing in a list to take it off. ' : ''}GRADE button: things of that grade or better go there`, lx, y + 18, 20, dim, 'left', 700, 600); y += 30; }
    return y + 6;
  }

  // Сундук с разделами: четыре вида вещей, у каждого — раздел в две ячейки (items.js, CHEST_SEC). Полный раздел
  // больше не принимает свой вид — ни с ленты, ни из сумки; остальные разделы при этом свободны для своих.
  drawChestSec() {
    const { ctx } = this.p, c = this.chest, lx = 24, rx = 852, T = 104, RH = 130, gy = 160, soft = 'rgba(160,190,215,0.85)';
    const secs = chestSecs(c);
    this.text('SECTIONED CHEST', lx, 140, 26, '#ffd9a0', 'left', 260, 800);
    this.text(`${CHEST_SEC.secs} kinds, ${CHEST_SEC.cells} cells each: a full section takes no more of its kind`, lx + 250, 140, 21, soft, 'left', 450, 600);
    for (let i = 0; i < CHEST_SEC.secs; i++) {
      const y = gy + i * RH, id = secs[i], it = id ? ITEMS[id] : null, pinned = !!c.pins?.[i], st = id ? stackOf(id) : 0, have = id ? chestCount(c, id) : 0;
      const full = !!id && have >= CHEST_SEC.cells * st;
      rr(ctx, lx, y, 700, RH - 8, 14);
      ctx.fillStyle = 'rgba(18,24,40,0.6)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = pinned ? 'rgba(255,210,74,0.7)' : 'rgba(120,200,255,0.25)';
      ctx.stroke();
      this.text(String(i + 1), lx + 22, y + 72, 34, soft, 'center', 30, 800);
      const gear = it?.inst ? c.gear.filter((q) => q.id === id) : null;
      for (let k = 0; k < CHEST_SEC.cells; k++) {
        const x = lx + 44 + k * (T + GAP), ty = y + 9;
        if (gear) {
          if (gear[k]) { this.instTile(x, ty, T, gear[k]); this.zone(x, ty, T, T, `takeg:${c.gear.indexOf(gear[k])}`); } else this.tile(x, ty, T, null);
        } else {
          const n = Math.min(st, Math.max(0, have - k * st));
          // закреплённый пустой раздел показывает свой вид бледным
          this.tile(x, ty, T, n || (pinned && !k) ? it : null, { count: n || undefined, dim: !n });
          if (n) this.zone(x, ty, T, T, `take:${id}:${n}`);
        }
      }
      const tx = lx + 44 + CHEST_SEC.cells * (T + GAP) + 12;
      this.text(it ? it.name : 'Free section', tx, y + 36, 25, it ? '#ffffff' : soft, 'left', 400, 800);
      this.text(it ? `${have} of ${CHEST_SEC.cells * st}${full ? ' — full: takes no more' : ''}` : 'the next new kind takes it', tx, y + 64, 21, full ? '#ffd24a' : soft, 'left', 400, 600);
      this.button(tx, y + 74, 300, 40, `cpin:${i}`, pinned ? 'KEPT FOR THIS KIND ✓' : 'KEEP FOR THIS KIND', { on: pinned, off: !id, size: 20, r: 10 });
    }
    const by = gy + CHEST_SEC.secs * RH + 4;
    this.button(lx, by, 200, 54, 'takeall', 'TAKE ALL', { off: !c.items.length && !c.gear.length, size: 26 });
    this.wrap('A section belongs to the kind that lies in it and is free again when empty; KEEP holds it for that kind even then. A loader with a list takes out what you choose.', lx + 214, by + 16, 19, soft, 486, 24);

    this.text('PER CLICK', 792, 200, 20, 'rgba(160,190,215,0.85)', 'center', 100, 800);
    [['1', '1'], ['10', '10'], ['half', 'HALF'], ['all', 'ALL']].forEach(([id, label], i) => this.button(744, 216 + i * 74, 96, 64, `amt:${id}`, label, { on: this.amt === id, size: id === 'half' ? 24 : 28 }));
    const list = this.bagList();
    this.text('BAG', rx, 140, 26, '#9fd8ff', 'left', 200, 800);
    this.text('Click moves 1, 10, half or all of the tile — PER CLICK', rx + 80, 140, 22, 'rgba(160,190,215,0.8)', 'left', 620, 600);
    if (!list.length) this.text('The bag is empty', rx + 20, gy + 60, 30, 'rgba(200,215,235,0.7)');
    this.grid(list, rx, gy, 110, 6, 5, 'bagPage', 'put', 'bpage');
  }

  drawChest() {
    if (this.chest.sec) { this.drawChestSec(); return; }
    const p = this.player, c = this.chest, T = 110, cols = 6, rows = 5, per = cols * rows, gy = 160;
    const lx = 24, rx = 852, lim = c.lim > 0 ? Math.min(c.lim, CHEST_SLOTS) : 0, pick = this.limMode, { ctx } = this.p;
    // ячейки: сначала вещи с грейдом, потом каждый вид — полными стопками и остатком. Сундук из старого
    // сохранения может держать больше, чем входит в ячейки: тогда виды показаны по одной плитке, как раньше
    const used = chestCells(c), over = used > CHEST_SLOTS, cells = c.gear.map((q) => ({ q }));
    for (const [id, n] of c.items) {
      const st = over ? Infinity : stackOf(id);
      for (let k = n; k > 0; k -= st) cells.push({ id, n: Math.min(k, st) });
    }
    this.text('CHEST', lx, 140, 26, '#ffd9a0', 'left', 200, 800);
    if (pick) this.text('Click the last cell conveyors and machines may fill', lx + 110, 140, 24, '#ffe14d', 'left', 600, 700);
    else if (over) this.text(`Overfull: holds ${used} cells of ${CHEST_SLOTS} — takes nothing more until emptied`, lx + 110, 140, 22, '#ffb060', 'left', 600, 600);
    else this.text(`${used} of ${CHEST_SLOTS} cells${lim ? ` · conveyors and machines fill the first ${lim}` : ''}`, lx + 110, 140, 24, 'rgba(160,190,215,0.85)', 'left', 600, 600);
    for (let i = 0; i < per; i++) {
      const x = lx + (i % cols) * (T + GAP), y = gy + Math.floor(i / cols) * (T + GAP), e = cells[i];
      if (e?.q) this.instTile(x, y, T, e.q);
      else this.tile(x, y, T, e ? ITEMS[e.id] : null, { count: e ? e.n : undefined });
      // ячейки за пределом автоматика не трогает — они темнее; при выборе предела подсвечены те, что в нём
      if (lim && i >= lim) { rr(ctx, x, y, T, T, 14); ctx.fillStyle = 'rgba(4,6,12,0.66)'; ctx.fill(); }
      if (pick) {
        if (!lim || i < lim) { rr(ctx, x + 2, y + 2, T - 4, T - 4, 13); ctx.strokeStyle = 'rgba(255,225,77,0.55)'; ctx.lineWidth = 3; ctx.stroke(); }
        this.zone(x, y, T, T, `clim:${i}`);
      } else if (e?.q) this.zone(x, y, T, T, `takeg:${i}`);
      else if (e) this.zone(x, y, T, T, `take:${e.id}:${e.n}`);
    }
    const by = gy + rows * (T + GAP) + 6;
    this.button(lx, by, 200, 54, 'takeall', 'TAKE ALL', { off: !c.items.length && !c.gear.length, size: 26 });
    // предел для автоматики: кнопка включает выбор, следующий щелчок по ячейке ставит предел
    this.button(lx + 212, by, pick && lim ? 250 : 488, 54, 'clim:mode', pick ? 'CANCEL' : lim ? `CONVEYOR LIMIT: ${lim} CELLS — CHANGE` : 'LIMIT CELLS FOR CONVEYORS', { on: pick, size: 22 });
    if (pick && lim) this.button(lx + 474, by, 226, 54, 'clim:off', 'NO LIMIT', { size: 22 });

    this.text('PER CLICK', 792, 200, 20, 'rgba(160,190,215,0.85)', 'center', 100, 800);
    [['1', '1'], ['10', '10'], ['half', 'HALF'], ['all', 'ALL']].forEach(([id, label], i) => this.button(744, 216 + i * 74, 96, 64, `amt:${id}`, label, { on: this.amt === id, size: id === 'half' ? 24 : 28 }));

    const list = this.bagList();
    this.text('BAG', rx, 140, 26, '#9fd8ff', 'left', 200, 800);
    this.text('Click moves 1, 10, half or all of the tile — PER CLICK', rx + 80, 140, 22, 'rgba(160,190,215,0.8)', 'left', 620, 600);
    if (!list.length) this.text('The bag is empty', rx + 20, gy + 60, 30, 'rgba(200,215,235,0.7)');
    this.grid(list, rx, gy, T, cols, rows, 'bagPage', 'put', 'bpage');
  }
}
