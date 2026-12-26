import { ITEMS, STATIONS, SLOTS, ARMOR_SLOTS, mainOk, FUELS, GUNS, AMMO_ORDER, ARROW_ORDER, BUILD, BUILD_PLAN, recipeOf, recipeById, CHEST_CELLS, chestFits, chestRoom } from './items.js';
import { OLD_MACHINES } from './blocks.js';
import { perk, PERK, points } from './perks.js';
import { makeInst, rollGrade, stationU, mod, modAll, magCap, gstat, wear, broken, repair, canRepair, spent, GRADES, AFFIXES, MERGE_N, MERGE_TOP, RECYCLE, DEATH_WEAR, PART_SLOTS, ATTACH, attFits } from './quality.js';
import { LAYOUT, cleanLayout, layoutKey } from './layout.js';
import { RNODE, nodeOfRecipe, nodeOfBuild, nodeOfFeat, nodeSeen, researchFromOld } from './research.js';

// Игрок как набор вещей и чисел: сумка, снаряжение, пояс быстрого доступа, здоровье, известные рецепты.
// И станки с ящиками — всё, что лежит в мире и помнит состояние. Без three.js: проверяется в node.
//
// В сумке два рода предметов: стопки (inv: предмет → сколько) и вещи с грейдом и прочностью (gear — список
// экземпляров, см. quality.js). В поясе и в снаряжении вещь записана ключом «#номер», стопка — своим id.

export const HOTBAR = 8;
export const MAX_HP = 100;
export const CHEST_SLOTS = CHEST_CELLS;      // ячеек в сундуке: в каждой — стопка одного предмета или одна вещь с грейдом
const HOLD = new Set(['tool', 'weapon', 'gun', 'bow', 'block', 'light', 'station', 'food', 'throw']);   // что можно взять в руку

export const keyOf = (inst) => '#' + inst.u;
// Быстрое меню — два колеса по QUICK_RING мест; записи обоих лежат подряд в player.quick (место = колесо * 8 + место
// на колесе). Одно место каждого колеса занято стрелкой на соседнее: у первого — крайнее правое, у второго — крайнее
// левое (QUICK_NAV); в них ничего не кладут.
export const QUICK_RING = 8;
export const QUICK_N = QUICK_RING * 2;
export const QUICK_NAV = [2, 6];
export const quickNav = (i) => i % QUICK_RING === QUICK_NAV[Math.floor(i / QUICK_RING)];
// Годится ли запись быстрого меню: проект со вкладки BUILD или предмет, который берут в руку.
// Запись быстрого меню: 'build:вид' — проект; 'id' — стопка (блоки, гранаты, еда); 'id#номер' — именно эта вещь
// с грейдом (этот пистолет, эта кирка): два пистолета — две разные записи, а не «пачка» из двух.
export const quickId = (e) => { const i = e.indexOf('#'); return i < 0 ? e : e.slice(0, i); };
export const quickOk = (e) => typeof e === 'string' && (e.startsWith('build:') ? e === 'build:dismantle' || e === 'build:select' || /^build:layout:[1-9]\d*$/.test(e) || !!BUILD[e.slice(6)] : !!ITEMS[quickId(e)] && HOLD.has(ITEMS[quickId(e)].kind));
const better = (a, b) => b.g - a.g || b.d / b.c - a.d / a.c;       // сортировка: лучший грейд, потом целее

// Вещь отжила своё и износилась: рассыпается (см. Player.crumble).
const dead = (q) => !!q && q.d <= 0 && spent(q);

export class Player {
  constructor() {
    this.reset();
  }

  reset() {
    this.hp = MAX_HP;
    this.inv = new Map();                       // предмет → сколько
    this.gear = [];                             // вещи с грейдом
    this.nextU = 1;
    this.equip = { head: null, chest: null, lamp: null, off: null, main: null };   // head, chest, lamp — ключи вещей; off — id светильника
    this.lampOn = false;                        // налобный фонарь включён
    this.bowSwap = false;                       // лук держит не главная рука, а вторая (стрелы — главная)
    this.hotbar = new Array(HOTBAR).fill(null);
    this.sel = 0;
    this.over = null;                           // ключ вещи, взятой в руку из быстрого меню мимо пояса (см. quick.js)
    this.quick = new Array(QUICK_N).fill(null); // быстрое меню: запись в каждом месте (см. quickOk)
    this.qlast = -1;                            // место, выбранное в быстром меню последним
    this.layouts = [];                          // макеты завода, снятые игроком (layout.js)
    this.layoutN = 0;                           // номер последнего макета: номера не повторяются
    this.known = new Set();                     // предметы, которые игрок хоть раз держал (справочник, опыт, видимость узлов)
    this.research = new Set();                  // открытые узлы дерева исследований (research.js)
    this.plans = new Set();                     // чертежи из бункеров (items.js PLANS)
    this.xp = 0;                                // опыт на текущем уровне (perks.js)
    this.level = 1;
    this.perks = {};                            // перк → ступень
    this.xpKnown = 0;                           // за сколько открытых предметов опыт уже начислен
    this.belts = 0;                             // самый дальний пояс, в который игрок заходил
    this.carts = { toxic: 0, rust: 0, cold: 0, frost: 0 };      // картриджи защиты в работе: сколько секунд осталось фильтру, смазке, грелке и зимней смазке
    this.grown = false;                         // опыт за прошлое уже посчитан (старые сохранения — один раз)
    this.stats = { kills: 0, deaths: 0, mined: 0, crafted: 0, shots: 0 };
    this.guide = new Set();                     // страницы справочника, о которых игроку уже сказано
    this.quests = new Set();                    // сделанные начальные задания (quests.js)
    this.questSilent = true;                    // первая проверка заданий — молча: сохранение могло уйти далеко вперёд
    this.made = [];                             // вещи, вышедшие из последнего крафта (меню показывает их грейд)
    this.changed = true;                        // табло и меню перерисовываются по этому флагу
  }

  count(id) {
    if (!ITEMS[id]?.inst) return this.inv.get(id) || 0;
    let n = 0;
    for (const q of this.gear) if (q.id === id) n++;
    return n;
  }

  inst(u) { return this.gear.find((q) => q.u === u) || null; }
  // Вещь по ключу пояса или снаряжения («#12») или null.
  byKey(key) { return key && key[0] === '#' ? this.inst(Number(key.slice(1))) : null; }
  // Предмет (запись ITEMS) по ключу: и для вещи, и для стопки.
  itemOf(key) {
    if (!key) return null;
    if (key[0] !== '#') return ITEMS[key] || null;
    const q = this.byKey(key);
    return q ? ITEMS[q.id] : null;
  }

  _belt(key, kind) {
    if (!HOLD.has(kind) || this.hotbar.includes(key)) return;
    const free = this.hotbar.indexOf(null);
    if (free >= 0) this.hotbar[free] = key;
  }

  add(id, n = 1, grade = 0) {
    const it = ITEMS[id];
    if (!it || n <= 0) return;
    if (it.inst) { for (let i = 0; i < n; i++) this.addInst(id, grade); return; }
    this.inv.set(id, this.count(id) + n);
    this.known.add(id);
    this._belt(id, it.kind);
    this.changed = true;
  }

  // Новая вещь грейда grade — в сумку.
  // Деталь оружия и магазин сразу встают в оружие, которому их не хватает; рамка — сама становится оружием.
  addInst(id, grade = 0) {
    return this.fit(this.give(makeInst(0, ITEMS[id], grade)));
  }

  // Готовая вещь (из ящика, сундука, сломанного станка) — в сумку; номер у неё свой, здешний.
  give(q) {
    // рамка в сумке одна не лежит: она и есть оружие, пусть пока без остальных деталей
    if (ITEMS[q.id].kind === 'part' && ITEMS[q.id].slot === 'frame') {
      this.known.add(q.id);
      const gun = this.give({ u: 0, id: ITEMS[q.id].gun, g: q.g, d: 1, c: 1, fx: [], parts: { frame: q, barrel: null, slide: null, spring: null }, foul: 0, mag: null, ch: null });
      for (const s of PART_SLOTS) if (!gun.parts[s]) { const o = this.bestPart(gun.id, s); if (o) gun.parts[s] = this.take(o); }
      return gun;
    }
    q.u = this.nextU++;
    this.gear.push(q);
    this.known.add(q.id);
    this._belt(keyOf(q), ITEMS[q.id].kind);
    // первое оружие само встаёт на место главного — за спину
    if ((ITEMS[q.id].kind === 'gun' || ITEMS[q.id].kind === 'bow') && !this.mainKey()) this.equip.main = keyOf(q);
    // и первый налобный фонарь — на голову
    if (ITEMS[q.id].kind === 'lamp' && !this.byKey(this.equip.lamp)) this.equip.lamp = keyOf(q);
    this.changed = true;
    return q;
  }

  // Убирает вещь из сумки (и отовсюду, где она записана). Возвращает её.
  take(q) {
    const i = this.gear.indexOf(q);
    if (i < 0) return null;
    this.gear.splice(i, 1);
    const key = keyOf(q);
    for (let k = 0; k < HOTBAR; k++) if (this.hotbar[k] === key) this.hotbar[k] = null;
    for (const s of ARMOR_SLOTS) if (this.equip[s] === key) this.equip[s] = null;
    if (this.equip.lamp === key) this.equip.lamp = null;
    if (this.equip.main === key) this.equip.main = null;
    this.changed = true;
    return q;
  }

  remove(id, n = 1) {
    if (ITEMS[id]?.inst) {
      // вещи: уходят худшие
      const list = this.gear.filter((q) => q.id === id).sort(better).reverse();
      if (list.length < n) return false;
      for (let i = 0; i < n; i++) this.take(list[i]);
      return true;
    }
    const have = this.count(id);
    if (have < n) return false;
    if (have === n) {
      this.inv.delete(id);
      for (let i = 0; i < HOTBAR; i++) if (this.hotbar[i] === id) this.hotbar[i] = null;
      if (this.equip.off === id) this.equip.off = null;
    } else this.inv.set(id, have - n);
    this.changed = true;
    return true;
  }

  // Предмет в руке (запись ITEMS) и сама вещь, если это вещь.
  held() { return this.itemOf(this.handKey()); }
  heldInst() { return this.byKey(this.handKey()); }
  // Ключ того, что в руке: взятое из быстрого меню мимо пояса или выбранная ячейка пояса.
  handKey() {
    const k = this.over;
    if (k) { if (k[0] === '#' ? this.byKey(k) : this.count(k) > 0) return k; this.over = null; }
    return this.hotbar[this.sel];
  }

  select(i) {
    this.sel = ((i % HOTBAR) + HOTBAR) % HOTBAR;
    this.over = null;
    this.changed = true;
  }

  // Главное оружие (ключ вещи) или null, если место пусто.
  mainKey() {
    const k = this.equip.main;
    if (k && this.byKey(k)) return k;
    if (k) this.equip.main = null;
    return null;
  }

  // Повесить вещь за спину главным оружием (null — снять). Своё место вместо ячейки пояса: с пояса вещь уходит,
  // а снятая — возвращается на свободную ячейку.
  setMain(key) {
    const was = this.mainKey();
    if (!key) {
      if (!was) return false;
      this.equip.main = null;
      if (this.over === was) this.over = null;
      this._belt(was, this.itemOf(was).kind);
    } else {
      if (!mainOk(this.itemOf(key)) || !this.byKey(key)) return false;
      if (was && was !== key) this._belt(was, this.itemOf(was).kind);
      this.equip.main = key;
      const hand = this.handKey() === key;
      for (let i = 0; i < HOTBAR; i++) if (this.hotbar[i] === key) this.hotbar[i] = null;
      if (hand) this.over = key;          // было в руке — в руке и остаётся
    }
    this.changed = true;
    return true;
  }

  // Лучшая вещь вида id, что есть в сумке: её ключ (у стопки — сам id) или null.
  bestKey(id) {
    if (!ITEMS[id]) return null;
    if (!ITEMS[id].inst) return this.count(id) > 0 ? id : null;
    const list = this.gear.filter((q) => q.id === id).sort((a, b) => (broken(a) ? 1 : 0) - (broken(b) ? 1 : 0) || better(a, b));
    return list.length ? keyOf(list[0]) : null;
  }

  // Ключ сумки для записи быстрого меню e: названная вещь, если она ещё в сумке; если её уже нет (сломалась и
  // выброшена, побывала в сундуке и получила новый номер) — лучшая такая же, чтобы место не пустело. null — нет.
  quickKey(e) {
    const id = quickId(e);
    if (e.length > id.length) { const k = e.slice(id.length), q = this.byKey(k); if (q && q.id === id) return k; }
    return this.bestKey(id);
  }

  // Запись для вещи с ключом key (или id стопки): как её кладут в быстрое меню.
  quickEntry(key) { const q = key[0] === '#' ? this.byKey(key) : null; return q ? q.id + key : key; }

  // Место быстрого меню: entry — запись (см. quickOk) или null (очистить). Одна запись — в одном месте.
  setQuick(slot, entry) {
    if (!(slot >= 0 && slot < QUICK_N) || quickNav(slot)) return false;
    if (entry && !quickOk(entry)) return false;
    if (entry) for (let i = 0; i < QUICK_N; i++) if (this.quick[i] === entry) this.quick[i] = null;
    this.quick[slot] = entry || null;
    if (!this.quick[this.qlast]) this.qlast = -1;
    this.changed = true;
    return true;
  }

  // ---- макеты завода (layout.js)

  layoutOf(id) { return this.layouts.find((l) => l.id === id) || null; }

  // Новый макет в список: получает номер. null — список полон.
  addLayout(lay) {
    if (this.layouts.length >= LAYOUT.slots) return null;
    lay.id = ++this.layoutN;
    this.layouts.push(lay);
    this.changed = true;
    return lay;
  }

  // Удалить макет; из быстрого меню он тоже уходит.
  dropLayout(id) {
    const i = this.layouts.findIndex((l) => l.id === id);
    if (i < 0) return false;
    this.layouts.splice(i, 1);
    const e = `build:${layoutKey(id)}`;
    this.quick = this.quick.map((q) => (q === e ? null : q));
    if (!this.quick[this.qlast]) this.qlast = -1;
    this.changed = true;
    return true;
  }

  // Следующий занятый слот пояса в сторону dir.
  cycle(dir) {
    this.over = null;
    for (let k = 1; k <= HOTBAR; k++) {
      const i = (((this.sel + dir * k) % HOTBAR) + HOTBAR) % HOTBAR;
      if (this.hotbar[i]) { this.select(i); return; }
    }
  }

  toHotbar(key, slot = this.sel) {
    const was = this.hotbar.indexOf(key);
    if (was >= 0) this.hotbar[was] = this.hotbar[slot];
    this.hotbar[slot] = key;
    this.changed = true;
  }

  // Надеть или снять броню (ключ вещи); светильник (id) — во вторую руку.
  toggleEquip(key) {
    const it = this.itemOf(key);
    if (!it) return false;
    const slot = it.slot || (it.kind === 'light' ? 'off' : null);
    if (!slot) return false;
    this.equip[slot] = this.equip[slot] === key ? null : key;
    this.changed = true;
    return true;
  }

  // Что можно взять во вторую руку: лучший светильник или ничего.
  cycleOff() {
    let light = null;
    for (const id of this.inv.keys()) {
      const it = ITEMS[id];
      if (it.kind === 'light' && (!light || it.light > ITEMS[light].light)) light = id;
    }
    this.equip.off = this.equip.off ? null : light;
    this.changed = true;
    return this.equip.off;
  }

  // Суммарная броня: каждая единица — урон меньше в 1.17 раза. Пробитая (сломанная) броня не защищает.
  armor() {
    let a = 0;
    for (const s of ARMOR_SLOTS) {
      const q = this.byKey(this.equip[s]);
      if (q && q.d > 0) a += ITEMS[q.id].armor * gstat(q) * mod(q, 'armor');
    }
    return a;
  }

  damageMul() { return 1.17 ** -this.armor(); }

  // Броня приняла удар: её пластины изнашиваются. Возвращает имя пробитой этим ударом вещи или ''.
  armorHit(dmg) {
    let out = '';
    for (const s of ARMOR_SLOTS) {
      const q = this.byKey(this.equip[s]);
      if (q && wear(q, dmg * 0.5)) out = ITEMS[q.id].name;
    }
    if (dmg > 0) this.changed = true;
    return out;
  }

  // Самовосстанавливающиеся вещи вне боя: надетая броня и то, что лежит в сумке (инструмент, клинок, лук).
  mend(dt) {
    for (const q of this.gear) if (!q.nr && q.d < q.c && q.d > 0 && mod(q, 'mend') > 0) q.d = Math.min(q.c, q.d + dt * q.c * 0.004);
  }

  // Надетая броня (целая): её вещи.
  wornList() {
    const out = [];
    for (const s of ARMOR_SLOTS) { const q = this.byKey(this.equip[s]); if (q && q.d > 0) out.push(q); }
    return out;
  }
  // Свойство key надетой брони (quality.js, modAll): прибавки складываются, множители перемножаются.
  worn(key) { return modAll(this.wornList(), key); }
  // Предел здоровья: «живучая» броня его поднимает.
  maxHp() { return MAX_HP + this.worn('hp') + perk(this, 'tough'); }

  // Надетый налобный фонарь (вещь) или null.
  lamp() { return this.byKey(this.equip.lamp); }

  // ---- перки

  // Вложить очко в перк. true — вложено.
  learn(id) {
    const q = PERK[id];
    if (!q || (this.perks[id] || 0) >= q.max || points(this) < q.cost) return false;
    this.perks[id] = (this.perks[id] || 0) + 1;
    this.changed = true;
    return true;
  }

  // ---- рецепты

  // Рецепт по чертежу известен только с чертежом; основной (basic) — сразу; прочие открывает узел исследований.
  knows(r) { if (r.gone) return false; if (r.plan) return this.plans.has(r.plan); const n = nodeOfRecipe(r); return !n || this.research.has(n.id); }

  // ---- исследования (research.js)

  // Открыт ли раздел меню ('build', 'layouts') и машина вкладки BUILD (те, что по чертежу, узла не имеют).
  feat(f) { const n = nodeOfFeat(f); return !n || this.research.has(n.id); }
  canBuildKind(kind) { const n = nodeOfBuild(kind); return !n || this.research.has(n.id); }
  // Есть ли что строить: вкладка BUILD появляется с первым открытым проектом — с верстаком.
  buildOpen() {
    for (const k in BUILD) { const n = nodeOfBuild(k); if (n ? this.research.has(n.id) : this.plans.has(BUILD_PLAN[k])) return true; }
    return false;
  }
  // Почему узел нельзя открыть сейчас: null — можно. Уже открытый — 'done'.
  researchLock(id) {
    const n = RNODE[id];
    if (!n || !nodeSeen(n, this)) return 'Unknown';
    if (this.research.has(id)) return 'done';
    const need = n.need.find((o) => !this.research.has(o));
    if (need) return `First research "${RNODE[need].name}"`;
    for (const [it, c] of n.cost) if (this.count(it) < c) return `Not enough ${ITEMS[it].name}: ${this.count(it)} of ${c}`;
    return null;
  }
  // Открывает узел: цена уходит из сумки. Возвращает узел или null.
  doResearch(id) {
    if (this.researchLock(id)) return null;
    const n = RNODE[id];
    for (const [it, c] of n.cost) this.remove(it, c);
    this.research.add(id);
    this.changed = true;
    return n;
  }

  // Чего не хватает для рецепта: null — всё есть. near — станки рядом: вид → состояние станка.
  missing(r, near) {
    if (r.at && !near.has(r.at)) return `Needs ${STATIONS[r.at].name}`;
    for (const [id, n] of r.ins) if (this.count(id) < n) return `Not enough ${ITEMS[id].name}`;
    const st = r.fuel ? this.stationFor(r, near) : null;
    if (r.fuel && st.fuel + this.fuelOnHand() < r.fuel * mod(st, 'fuel') * (1 - perk(this, 'stoker'))) return 'No fuel (coal, charcoal or wood)';
    return null;
  }

  // Станок для рецепта. Плавку берёт та из печей рядом, что освободится раньше всех (near.all — все станки в
  // досягаемости, от ближнего): две печи плавят вдвое быстрее одной. Остальное делает ближайший станок.
  stationFor(r, near) {
    if (!r.at) return null;
    const all = r.fuel ? near.all?.get(r.at) : null;
    if (!all || all.length < 2) return near.get(r.at) || null;
    let best = all[0], bt = Infinity;
    for (const s of all) { const t = Stations.left(s); if (t < bt - 1e-6) { bt = t; best = s; } }
    return best;
  }

  fuelOnHand() {
    let f = 0;
    for (const id of FUELS) f += this.count(id) * ITEMS[id].fuel;
    return f;
  }

  // Сколько раз подряд можно сделать рецепт (по ингредиентам).
  times(r) {
    let n = Infinity;
    for (const [id, k] of r.ins) n = Math.min(n, Math.floor(this.count(id) / k));
    return n;
  }

  // Делает рецепт один раз. Плавка уходит в очередь станка, остальное — сразу в сумку. true — получилось.
  // Вещи получают грейд по броску; шанс повышения даёт станок (его грейд и свойства).
  // bonus — прибавка к шансу грейда за ручную ковку (quality.js FORGE).
  craft(r, near, rnd = Math.random, bonus = 0) {
    if (this.missing(r, near)) return false;
    const st = this.stationFor(r, near);
    // бережливый станок иногда не тратит сырьё; мастерство инженера — то же и без станка
    const spare = perk(this, 'thrift'), keep = (st || spare > 0) && rnd() < (st ? mod(st, 'thrift') : 0) + spare;
    const twice = st && rnd() < mod(st, 'bounty') ? 2 : 1; // «щедрый» — иногда выдаёт двойную партию
    if (r.fuel) {
      const fuel = r.fuel * mod(st, 'fuel') * (1 - perk(this, 'stoker'));      // «экономный» жжёт вдвое меньше; перк — ещё меньше
      while (st.fuel < fuel) {
        // топливо: сначала уголь, дерево — в последнюю очередь; то, что нужно самому рецепту, не сжигается
        const f = FUELS.find((id) => this.count(id) > (r.ins.find(([i]) => i === id)?.[1] || 0));
        if (!f) return false;
        this.remove(f, 1);
        st.fuel += ITEMS[f].fuel;
      }
      st.fuel -= fuel;
      if (!keep) for (const [id, n] of r.ins) this.remove(id, n);
      Stations.free(st).push(keep ? 1 : 0);      // на эту партию сырьё не потрачено — при снятии из очереди его не вернут
      st.queue.push(r.id);      // двойная партия плавки решается, когда она готова (Stations.update)
    } else {
      if (!keep) for (const [id, n] of r.ins) this.remove(id, n);
      if (ITEMS[r.out].inst) {
        // «двойной бросок»: грейд бросается дважды, остаётся лучший
        const u = stationU(st) + perk(this, 'fine') + bonus, roll = () => (mod(st, 'twin') > 0 ? Math.max(rollGrade(u, rnd), rollGrade(u, rnd)) : rollGrade(u, rnd));
        for (let i = 0; i < r.n * twice; i++) this.made.push(this.addInst(r.out, roll()));
      } else this.add(r.out, r.n * twice);
    }
    this.stats.crafted++;
    this.changed = true;
    return true;
  }

  // ---- верстак: ремонт, доводка, переплавка

  // Чем чинят вещь: главный материал её рецепта, одна штука.
  repairCost(q) {
    const r = recipeOf(q.id);
    return r ? r.ins[0][0] : null;
  }

  // Полный ремонт: прочность до потолка, потолок на шаг ниже (quality.js). Возвращает '' или причину отказа.
  repair(q) {
    if (q?.nr) return 'Salvaged: cannot be repaired';
    if (spent(q)) return 'Repaired too many times: it cannot be repaired again';
    if (!canRepair(q)) return 'Nothing to repair';
    const mat = this.repairCost(q);
    if (!mat || !this.count(mat)) return `Needs 1 ${ITEMS[mat]?.name || 'material'}`;
    this.remove(mat, 1);
    repair(q);
    this.changed = true;
    return '';
  }

  // Отжившие вещи (spent: потолок прочности ниже половины исходного) рассыпаются, как только износятся:
  // и в сумке, и надетые, и детали в оружии. Магазин в оружии сначала достреливают; без рамки оружия нет —
  // остальные его детали возвращаются в сумку. Возвращает названия рассыпавшегося.
  crumble() {
    let any = false;
    for (const q of this.gear) {
      if (!q.parts) { if (dead(q)) { any = true; break; } continue; }
      const t = q.parts;
      if (dead(t.frame) || dead(t.barrel) || dead(t.slide) || dead(t.spring) || (dead(q.mag) && !(q.mag.n > 0))) { any = true; break; }
    }
    if (!any) return null;
    const out = [];
    for (const q of [...this.gear]) {
      if (!q.parts) {
        if (!dead(q)) continue;
        if (q.n) this.add(q.a, q.n);                 // патроны из магазина — обратно
        this.take(q);
        out.push(ITEMS[q.id].name);
        continue;
      }
      if (dead(q.mag) && !(q.mag.n > 0)) { out.push(ITEMS[q.mag.id].name); q.mag = null; }
      for (const s of PART_SLOTS) if (s !== 'frame' && dead(q.parts[s])) { out.push(ITEMS[q.parts[s].id].name); q.parts[s] = null; }
      if (dead(q.parts.frame)) { out.push(ITEMS[q.parts.frame.id].name); this.strip(q); this.take(q); }
    }
    this.changed = true;
    return out;
  }

  // Доводка: сколько вещей того же вида и грейда лежит в сумке (сама q тоже в счёте).
  mergeCount(q) {
    let n = 0;
    for (const o of this.gear) if (o.id === q.id && o.g === q.g && (!o.parts || this.bare(o))) n++;
    return n;
  }

  canMerge(q) { return q.g < MERGE_TOP && (!q.parts || this.bare(q)) && this.gear.includes(q) && this.mergeCount(q) >= MERGE_N; }

  // Пять одинаковых вещей одного грейда → одна следующего. Возвращает новую вещь или null.
  merge(q) {
    if (!this.canMerge(q)) return null;
    // пустые рамки оружия доводятся как рамки
    const wear = (o) => (o.parts ? o.parts.frame : o);
    const list = this.gear.filter((o) => o.id === q.id && o.g === q.g && o !== q && (!o.parts || this.bare(o))).sort((a, b) => better(wear(a), wear(b))).reverse();
    for (const o of [q, ...list.slice(0, MERGE_N - 1)]) { if (o.n) this.add(o.a, o.n); this.take(o); }
    return this.addInst(q.parts ? q.parts.frame.id : q.id, q.g + 1);
  }

  // Переплавка: вещь уходит, возвращается часть главного материала. Возвращает [предмет, сколько].
  recycle(q, rnd = Math.random) {
    if (q.parts && !this.bare(q)) return null;         // оружие с деталями сначала разбирают
    const r = recipeOf(q.parts ? q.parts.frame.id : q.id);
    if (!r || !this.gear.includes(q)) return null;
    if (q.n) this.add(q.a, q.n);                  // патроны из магазина — обратно
    this.take(q);
    const [mat, k] = r.ins[0], want = k * RECYCLE * (1 + perk(this, 'recycle'));
    const n = Math.floor(want) + (rnd() < want % 1 ? 1 : 0);
    if (n) this.add(mat, n);
    return [mat, n];
  }

  // ---- оружие

  // Лучшая свободная деталь для места slot оружия gunId (кроме not).
  bestPart(gunId, slot, not = null) {
    const id = GUNS[gunId].parts[slot];
    return this.gear.filter((q) => q.id === id && q !== not).sort(better)[0] || null;
  }

  // Оружие, в котором только рамка: ни деталей, ни магазина, ни патрона.
  bare(gun) { return !!gun.parts && !gun.mag && !gun.ch && !gun.att && PART_SLOTS.every((s) => s === 'frame' || !gun.parts[s]); }

  // Обвес (quality.js, ATTACH): какая вещь из сумки встанет в ячейку оружия следующей. Ячейка одна; виды идут
  // по кругу в порядке таблицы, начиная за тем, что уже стоит (последним — тот же вид: поменять изношенный на
  // целый); из вида берётся самый целый, изношенные и не подходящие этому оружию — мимо. null — ставить нечего.
  nextAtt(gun) {
    const ids = Object.keys(ATTACH), from = gun.att ? ids.indexOf(gun.att.id) : -1;
    for (let i = 1; i <= ids.length; i++) {
      const id = ids[(from + i + ids.length) % ids.length];
      if (!attFits(id, gun.id)) continue;
      const q = this.gear.filter((o) => o.id === id && o.d > 0).sort(better)[0];
      if (q) return q;
    }
    return null;
  }
  // Поставить в ячейку следующий обвес из сумки; тот, что стоял, уходит в сумку. Возвращает поставленную вещь.
  swapAtt(gun) {
    const next = this.nextAtt(gun);
    if (!next) return null;
    const cur = gun.att;
    gun.att = this.take(next);
    if (cur) this.give(cur);
    this.changed = true;
    return next;
  }
  // Снять обвес в сумку.
  pullAtt(gun) {
    if (!gun.att) return false;
    if (ITEMS[gun.att.id]) this.give(gun.att);
    gun.att = null;
    this.changed = true;
    return true;
  }

  // Только что полученная деталь или магазин встаёт в оружие, которому её не хватает. Возвращает q.
  fit(q) {
    const it = ITEMS[q.id];
    if (it.kind === 'part' && this.gear.includes(q)) {
      const gun = this.gear.find((g) => g.parts && g.id === it.gun && !g.parts[it.slot]);
      if (gun) gun.parts[it.slot] = this.take(q);
    } else if (it.kind === 'mag') {
      const gun = this.gear.find((g) => g.parts && g.id === it.gun && !g.mag);
      if (gun) gun.mag = this.take(q);
    }
    return q;
  }

  // Вставить в оружие лучшую деталь из сумки на место slot; та, что стояла, уходит в сумку. true — вставлено.
  swapPart(gun, slot) {
    if (slot === 'frame') return false;                 // рамка — само оружие
    const cur = gun.parts[slot], next = this.bestPart(gun.id, slot);
    if (!next) return false;
    gun.parts[slot] = this.take(next);
    if (cur) this.give(cur);
    this.changed = true;
    return true;
  }

  // Вынуть деталь (не рамку) или магазин ('mag') из оружия в сумку.
  pullPart(gun, slot) {
    if (slot === 'mag') {
      if (!gun.mag) return false;
      this.give(gun.mag);
      gun.mag = null;
    } else {
      if (slot === 'frame' || !gun.parts[slot]) return false;
      this.give(gun.parts[slot]);
      gun.parts[slot] = null;
    }
    this.changed = true;
    return true;
  }

  // Вставить в оружие самый полный магазин из сумки; тот, что стоял, уходит в сумку.
  putMag(gun) {
    const next = this.mags(gun.id).filter((q) => !broken(q)).sort((a, b) => (b.n || 0) - (a.n || 0))[0];
    if (!next) return false;
    const cur = gun.mag;
    gun.mag = this.take(next);
    if (cur) this.give(cur);
    this.changed = true;
    return true;
  }

  // Разбирает оружие: всё, кроме рамки, — детали, магазин и патрон из патронника — уходит в сумку.
  strip(gun) {
    if (!this.gear.includes(gun) || this.bare(gun)) return false;
    for (const s of PART_SLOTS) if (s !== 'frame' && gun.parts[s]) { this.give(gun.parts[s]); gun.parts[s] = null; }
    if (gun.mag) { this.give(gun.mag); gun.mag = null; }
    this.pullAtt(gun);
    if (gun.ch) { this.add(gun.ch, 1); gun.ch = null; }
    this.changed = true;
    return true;
  }

  // Чистка: тряпка снимает весь нагар.
  clean(gun) {
    if (!(gun.foul > 0.01)) return 'The barrel is clean';
    if (!this.count('cloth')) return 'Needs 1 Cloth';
    this.remove('cloth', 1);
    gun.foul = 0;
    this.changed = true;
    return '';
  }

  // ---- магазины: вещь с полями n — патронов, a — каких

  mags(gunId) {
    const id = GUNS[gunId].magItem;
    return this.gear.filter((q) => q.id === id);
  }

  // Набивает магазин из сумки: тем же патроном, что в нём, а пустой — лучшим из того, что есть.
  loadMag(mag, max = Infinity) {
    const cap = magCap(mag, ITEMS[mag.id]);
    if (broken(mag)) return 0;
    const a = mag.n > 0 ? mag.a : AMMO_ORDER.find((id) => this.count(id) > 0);
    if (!a) return 0;
    const n = Math.min(cap - (mag.n || 0), this.count(a), max);
    if (n <= 0) return 0;
    this.remove(a, n);
    mag.a = a;
    mag.n = (mag.n || 0) + n;
    mag.f = mag.n >= cap ? 1 : 0;      // набит доверху: свойства «первый / последний патрон полного магазина» взведены
    this.changed = true;
    return n;
  }

  // «Самозарядные» магазины (свойство selfload) добирают по патрону из россыпи в сумке — и в сумке, и в оружии.
  selfLoad() {
    let n = 0;
    for (const q of this.gear) {
      const m = ITEMS[q.id].kind === 'mag' ? q : q.mag;
      if (m && mod(m, 'selfload') > 0) n += this.loadMag(m, 1);
    }
    return n;
  }

  // ---- стрелы

  // Какой стрелой выстрелит лук: той, что выбрана (bow.a), пока она есть; иначе лучшей из тех, что есть, —
  // разрывная сама не берётся. null — стрел нет.
  arrowFor(bow) {
    if (bow?.a && this.count(bow.a) > 0) return bow.a;
    return ARROW_ORDER.find((id) => id !== 'arrow_blast' && this.count(id) > 0) || (this.count('arrow_blast') > 0 ? 'arrow_blast' : null);
  }
  // Следующий вид стрел из тех, что есть в сумке: он запоминается за луком. Возвращает id или null.
  cycleArrow(bow) {
    const have = ARROW_ORDER.filter((id) => this.count(id) > 0);
    if (!have.length) return null;
    const cur = this.arrowFor(bow);
    bow.a = have[(have.indexOf(cur) + 1) % have.length];
    this.changed = true;
    return bow.a;
  }
  arrows() { let n = 0; for (const id of ARROW_ORDER) n += this.count(id); return n; }

  loadAll() {
    let n = 0;
    for (const q of this.gear) {
      if (ITEMS[q.id].kind === 'mag') n += this.loadMag(q);
      else if (q.mag) n += this.loadMag(q.mag);        // и тот, что вставлен в оружие
    }
    return n;
  }

  // Самый полный заряженный магазин к оружию: вынимается из сумки (его вставят в оружие). null — нет.
  pullMag(gunId) {
    const best = this.mags(gunId).filter((q) => q.n > 0 && !broken(q)).sort((a, b) => b.n - a.n)[0];
    return best ? this.take(best) : null;
  }

  // Патронов в заряженных магазинах к оружию (в сумке) и самих таких магазинов.
  reserve(gunId) {
    let rounds = 0, mags = 0;
    for (const q of this.mags(gunId)) if (q.n > 0) { rounds += q.n; mags++; }
    return { rounds, mags };
  }

  // ---- сундук: { items: [[предмет, сколько]…], gear: [вещи] }

  // Перекладывает до n штук из сумки в сундук — сколько войдёт в его ячейки. Возвращает, сколько переложено
  // (0 — нечего или нет места).
  stow(chest, id, n) {
    n = Math.min(n, this.count(id), chestRoom(chest, id));
    if (n <= 0) return 0;
    let e = chest.items.find((q) => q[0] === id);
    if (!e) chest.items.push(e = [id, 0]);
    e[1] += n;
    this.remove(id, n);
    return n;
  }

  // Достаёт до n штук из сундука в сумку.
  unstow(chest, id, n) {
    const i = chest.items.findIndex((q) => q[0] === id);
    if (i < 0) return 0;
    const e = chest.items[i];
    n = Math.min(n, e[1]);
    if (n <= 0) return 0;
    e[1] -= n;
    if (!e[1]) chest.items.splice(i, 1);
    this.add(id, n);
    return n;
  }

  stowInst(chest, q) {
    chest.gear = chest.gear || [];
    if (!chestFits(chest, q) || !this.take(q)) return false;
    chest.gear.push(q);
    return true;
  }

  unstowInst(chest, q) {
    const i = (chest.gear || []).indexOf(q);
    if (i < 0) return false;
    chest.gear.splice(i, 1);
    this.give(q);
    return true;
  }

  // ---- смерть: всё, что было, уходит в ящик; надетое и то, что в поясе, теряет четверть прочности
  dropAll() {
    for (const key of new Set([...this.hotbar, this.equip.head, this.equip.chest, this.equip.lamp, this.equip.main])) {
      const q = this.byKey(key);
      if (!q) continue;
      const hit = (o) => { if (o && o.c > 1) o.d = Math.max(0, o.d - o.c * DEATH_WEAR); };
      if (q.parts) for (const s of PART_SLOTS) hit(q.parts[s]); else hit(q);       // hit пропускает пустые места
    }
    const crate = { items: [...this.inv], gear: this.gear, equip: { ...this.equip }, hotbar: [...this.hotbar] };
    this.inv = new Map();
    this.gear = [];
    this.equip = { head: null, chest: null, lamp: null, off: null, main: null };
    this.hotbar = new Array(HOTBAR).fill(null);
    this.sel = 0;
    this.over = null;
    this.changed = true;
    return crate;
  }

  takeAll(crate) {
    const empty = this.inv.size === 0 && this.gear.length === 0, hadMain = this.mainKey();
    const map = new Map();                       // прежний ключ вещи → новый
    for (const [id, n] of crate.items) this.add(id, n);
    for (const q of crate.gear || []) { const old = keyOf(q); map.set(old, keyOf(this.give(q))); }
    const fix = (k) => (k && k[0] === '#' ? map.get(k) || null : k);
    for (const s of SLOTS) if (!this.equip[s] && crate.equip[s]) this.equip[s] = s === 'off' ? (this.count(crate.equip[s]) ? crate.equip[s] : null) : fix(crate.equip[s]);
    // за спиной — то же оружие, что было, а не первое попавшееся из ящика
    if (!hadMain && crate.equip.main && fix(crate.equip.main)) this.equip.main = fix(crate.equip.main);
    // записи быстрого меню идут за вещами: у поднятых из ящика номера новые
    this.quick = this.quick.map((e) => { if (!e || e.startsWith('build:')) return e; const id = quickId(e), k = e.slice(id.length); return k && map.has(k) ? id + map.get(k) : e; });
    if (empty) this.hotbar = crate.hotbar.map(fix);
    this.changed = true;
  }

  save() {
    return {
      hp: this.hp, inv: [...this.inv], gear: this.gear, nextU: this.nextU, equip: this.equip, hotbar: this.hotbar, sel: this.sel,
      known: [...this.known], plans: [...this.plans], stats: this.stats, guide: [...this.guide],
      xp: this.xp, level: this.level, perks: this.perks, xpKnown: this.xpKnown, belts: this.belts, grown: true, carts: this.carts, quick: this.quick, qlast: this.qlast,
      layouts: this.layouts, layoutN: this.layoutN, research: [...this.research], lampOn: this.lampOn, bowSwap: this.bowSwap,
      quests: [...this.quests],
    };
  }

  load(d) {
    this.reset();
    if (!d) { this.grown = true; return; }
    this.hp = d.hp ?? MAX_HP;
    this.xp = d.xp || 0; this.level = Math.max(1, d.level || 1); this.xpKnown = d.xpKnown || 0; this.belts = d.belts || 0; this.grown = !!d.grown;
    for (const [id, n] of Object.entries(d.perks || {})) if (PERK[id] && n > 0) this.perks[id] = Math.min(PERK[id].max, n);
    this.carts = { toxic: Math.max(0, +d.carts?.toxic || 0), rust: Math.max(0, +d.carts?.rust || 0), cold: Math.max(0, +d.carts?.cold || 0), frost: Math.max(0, +d.carts?.frost || 0) };
    this.inv = new Map((d.inv || []).filter(([id]) => ITEMS[id] && !ITEMS[id].inst));
    this.gear = (d.gear || []).filter((q) => q && ITEMS[q.id]?.inst && GRADES[q.g]);
    // машины, станки и сундуки больше не носят в сумке — их строят из деталей: то, что лежало в старом
    // сохранении, разбирается. Грейд разобранного не пропадает: он уходит в запас завода (oldSpare — его
    // забирает игра после загрузки), и его получит следующая постройка этого вида.
    const parts = (id, n) => { for (const [i, c] of BUILD[OLD_MACHINES[id] || id] || []) this.inv.set(i, (this.inv.get(i) || 0) + c * n); };
    this.oldSpare = [];
    for (const [id, n] of d.inv || []) if (BUILD[id] || OLD_MACHINES[id]) { parts(id, n); this.inv.delete(id); }
    for (const q of d.gear || []) {
      if (!q || !(BUILD[q.id] || OLD_MACHINES[q.id])) continue;
      parts(q.id, 1);
      const kind = OLD_MACHINES[q.id] || q.id;
      if (ITEMS[kind]?.inst && GRADES[q.g] && (q.g > 0 || q.fx?.length)) this.oldSpare.push({ kind, g: q.g, fx: Array.isArray(q.fx) ? q.fx.filter((f) => AFFIXES[f]) : [] });
    }
    this.gear = this.gear.filter((q) => !BUILD[q.id]);
    // Номера вещей — до всего, что заводит новые вещи. Раньше рамки превращались в оружие при счётчике,
    // сброшенном в 1, и оружие получало номер, уже занятый другой вещью (обычно киркой): на пояс вместо него
    // вставала она. Такие сохранения чинятся здесь: из двух вещей с одним номером новый получает оружие.
    this.nextU = Math.max(d.nextU || 1, ...this.gear.map((q) => (q.u || 0) + 1));
    const seen = new Set();
    for (const q of [...this.gear].sort((x, y) => !!x.parts - !!y.parts)) { if (!(q.u > 0) || seen.has(q.u)) q.u = this.nextU++; seen.add(q.u); }
    // обвес сначала лежал стопкой, а в оружии был записан одним названием: теперь это вещи с прочностью
    for (const [id, n] of d.inv || []) if (ATTACH[id]) for (let i = 0; i < Math.min(n, 20); i++) this.gear.push(makeInst(this.nextU++, ITEMS[id], 0));
    for (const q of this.gear) if (q.parts && q.att && (typeof q.att === 'string' || !ATTACH[q.att.id])) q.att = ATTACH[q.att] ? makeInst(this.nextU++, ITEMS[q.att], 0) : null;
    // рамки, лежавшие отдельно, становятся оружием (и забирают подходящие детали и магазин из сумки)
    const made = [];
    for (const q of this.gear.filter((o) => ITEMS[o.id].kind === 'part' && ITEMS[o.id].slot === 'frame')) {
      this.gear.splice(this.gear.indexOf(q), 1);
      const gun = this.give(q);
      if (!gun.mag) this.putMag(gun);
      made.push(gun);
    }
    const ok = (k) => (k && (k[0] === '#' ? this.byKey(k) : this.count(k)) ? k : null);
    for (const s of SLOTS) this.equip[s] = ok(d.equip?.[s]);
    this.lampOn = !!d.lampOn && !!this.equip.lamp;
    this.bowSwap = !!d.bowSwap;
    this.hotbar = Array.from({ length: HOTBAR }, (_, i) => ok(d.hotbar?.[i]));
    for (const gun of made) this._belt(keyOf(gun), 'gun');      // новое оружие — на свободное место пояса
    this.sel = d.sel || 0;
    if (!this.equip.main && !('main' in (d.equip || {}))) { const gun = this.gear.filter((q) => ITEMS[q.id].kind === 'gun').sort(better)[0]; if (gun) this.equip.main = keyOf(gun); }
    // макеты: у каждого свой номер; запись быстрого меню о макете, которого нет, пустеет
    const ids = new Set();
    this.layouts = (Array.isArray(d.layouts) ? d.layouts : []).map(cleanLayout).filter((l) => l && l.id && !ids.has(l.id) && ids.add(l.id)).slice(0, LAYOUT.slots);
    this.layoutN = Math.max(d.layoutN | 0, 0, ...this.layouts.map((l) => l.id));
    const quickLive = (e) => quickOk(e) && (!e.startsWith('build:layout:') || ids.has(Number(e.slice(13))));
    this.quick = Array.from({ length: QUICK_N }, (_, i) => (quickLive(d.quick?.[i]) ? d.quick[i] : null));
    let ql = d.qlast;
    // прежнее сохранение (одно колесо): то, что лежало на месте стрелки, переезжает на первое свободное место
    for (let i = 0; i < QUICK_N; i++) {
      if (!this.quick[i] || !quickNav(i)) continue;
      const to = this.quick.findIndex((q, k) => !q && !quickNav(k));
      if (to >= 0) { this.quick[to] = this.quick[i]; if (ql === i) ql = to; }
      this.quick[i] = null;
    }
    this.qlast = ql >= 0 && this.quick[ql] ? ql : -1;
    this.known = new Set(d.known || []);
    this.plans = new Set(d.plans || []);
    // сохранение до исследований: открыто всё, что игрок уже делал и держал в руках (и то, от чего это зависит);
    // стоящие машины добавляет игра (Game.start) — здесь завода не видно
    this.research = Array.isArray(d.research) ? new Set(d.research.filter((id) => RNODE[id])) : researchFromOld(this.known, new Set(), this.layouts.length > 0);
    this.guide = new Set(d.guide || []);
    this.quests = new Set(d.quests || []);
    this.questSilent = !Array.isArray(d.quests);
    Object.assign(this.stats, d.stats);
  }
}

// Станки, ящики и сундуки, поставленные в мире. Ключ — «x,y,z» блока.
//   станок: { kind, g, fx — грейд и свойства, fuel — запас топлива, queue — рецепты в очереди,
//             free — по числу на партию очереди: 1 — сырьё на неё не тратилось («бережливый» станок),
//             t — сколько уже плавится первый, out — готовое }
//   ящик:   { kind: 'crate', items, gear, equip, hotbar } — вещи погибшего игрока
//   сундук: { kind: 'chest', items: [[предмет, сколько]…], gear: [вещи] }
// Плавка идёт и тогда, когда игрок далеко: update зовётся каждый кадр для всех станков.
export class Stations {
  constructor() {
    this.map = new Map();
  }

  static key(x, y, z) { return `${x},${y},${z}`; }

  // Пометки «сырьё не тратилось» по партиям очереди станка s — той же длины, что очередь (в старых сохранениях их нет).
  static free(s) {
    const f = s.free || (s.free = []);
    while (f.length < s.queue.length) f.push(0);
    f.length = s.queue.length;
    return f;
  }

  // Скорость плавки станка и сколько секунд ему осталось до конца очереди.
  static rate(s) { return GRADES[s.g || 0].stat * mod(s, 'speed'); }
  static left(s) {
    let t = -s.t;
    for (const id of s.queue) t += recipeById(id).time;
    return Math.max(0, t) / Stations.rate(s);
  }

  get(x, y, z, kind) {
    const k = Stations.key(x, y, z);
    let s = this.map.get(k);
    if (!s) this.map.set(k, s = { kind, x, y, z, g: 0, fx: [], fuel: 0, queue: [], t: 0, out: [] });
    return s;
  }

  // Станок поставили: его грейд и свойства остаются за этим местом.
  put(x, y, z, kind, inst) {
    const s = this.get(x, y, z, kind);
    s.g = inst?.g || 0;
    s.fx = inst?.fx ? [...inst.fx] : [];
    return s;
  }

  remove(x, y, z) {
    const k = Stations.key(x, y, z), s = this.map.get(k);
    this.map.delete(k);
    return s || null;
  }

  addCrate(x, y, z, content) {
    this.map.set(Stations.key(x, y, z), { kind: 'crate', x, y, z, ...content });
  }

  // Сундук в этой клетке (пустой, если в него ещё не клали).
  // sec — это сундук с разделами (его знает блок: BLOCKS[…].sec); undefined — не трогать пометку.
  // stone — это каменный сундук: запоминается (as), чтобы блок можно было поставить заново по сохранению.
  chest(x, y, z, sec, stone) {
    const k = Stations.key(x, y, z);
    let s = this.map.get(k);
    if (!s || s.kind !== 'chest') this.map.set(k, s = { kind: 'chest', x, y, z, items: [], gear: [] });
    s.gear = s.gear || [];
    if (sec !== undefined) { if (sec) s.sec = true; else { delete s.sec; delete s.pins; } }
    if (stone !== undefined) { if (stone) s.as = 'chest_stone'; else delete s.as; }
    return s;
  }

  crates() { return [...this.map.values()].filter((s) => s.kind === 'crate'); }

  // Шаг плавки. Возвращает станки, у которых в этот шаг что-то доплавилось.
  update(dt) {
    let done = null;
    for (const s of this.map.values()) {
      if (!s.queue || !s.queue.length) continue;     // ящик, сундук или станок без дела
      const r = recipeById(s.queue[0]);
      s.t += dt * Stations.rate(s);
      if (s.t < r.time) continue;
      s.t = 0;
      Stations.free(s).shift();
      s.queue.shift();
      s.out.push([r.out, r.n * (Math.random() < mod(s, 'bounty') ? 2 : 1)]);      // «щедрая» печь иногда выдаёт вдвое
      (done || (done = [])).push(s);
    }
    return done;
  }

  // Забрать готовое из станка в сумку игрока. Возвращает список [предмет, сколько].
  collect(s, player) {
    const got = s.out;
    s.out = [];
    for (const [id, n] of got) player.add(id, n);
    return got;
  }

  // Снять из очереди станка n партий, начиная с i-й: сырьё возвращается в сумку (кроме партий, на которые
  // «бережливый» станок сырья не взял), топливо — в запас станка. Возвращает { предмет: сколько вернулось }.
  unqueue(s, i, n, player) {
    const free = Stations.free(s), ids = s.queue.splice(i, n), fr = free.splice(i, n), back = {};
    ids.forEach((id, k) => {
      const r = recipeById(id);
      if (!r) return;
      if (!fr[k]) for (const [it, c] of r.ins) { player.add(it, c); back[it] = (back[it] || 0) + c; }
      if (r.fuel) s.fuel += r.fuel * mod(s, 'fuel') * (1 - perk(player, 'stoker'));
    });
    if (i === 0 && ids.length) s.t = 0;      // первая партия плавилась — начатое пропало
    return back;
  }

  // Станок разобрали: вернуть то, что в нём было, — готовое и ещё не расплавленное. Детали самого станка и его
  // грейд возвращает игра (Game.unstation).
  refund(s, player) {
    if (!s?.queue) return;
    this.collect(s, player);
    this.unqueue(s, 0, s.queue.length, player);
  }

  save() { return [...this.map.values()]; }

  load(list) {
    this.map.clear();
    for (const s of list || []) {
      if (s.kind === 'chest') {
        s.items = (s.items || []).filter((q) => ITEMS[q[0]] && q[1] > 0);
        s.gear = (s.gear || []).filter((q) => q && ITEMS[q.id]?.inst);
        if (s.pins) s.pins = Array.isArray(s.pins) ? s.pins.slice(0, 4).map((id) => (ITEMS[id] ? id : null)) : undefined;
      }
      // партии с рецептом, которого больше нет, из очереди уходят (вместе со своими пометками)
      if (s.queue?.some((id) => !recipeById(id))) {
        const free = Stations.free(s), keep = s.queue.map((id) => !!recipeById(id));
        s.queue = s.queue.filter((_, i) => keep[i]);
        s.free = free.filter((_, i) => keep[i]);
        s.t = 0;
      }
      this.map.set(Stations.key(s.x, s.y, s.z), s);
    }
  }
}
