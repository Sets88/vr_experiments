import { ITEMS, RECIPES, STATIONS, SLOTS, FUELS, ARROWS } from './items.js';

// Игрок как набор вещей и чисел: сумка, снаряжение, пояс быстрого доступа, здоровье, известные рецепты.
// И станки с ящиками — всё, что лежит в мире и помнит состояние. Без three.js: проверяется в node.

export const HOTBAR = 8;
export const MAX_HP = 100;
export const CHEST_SLOTS = 30;      // сколько разных предметов держит сундук (штук каждого — сколько угодно)
const HOLD = new Set(['tool', 'weapon', 'bow', 'block', 'light', 'station', 'food']);   // что можно взять в руку

export class Player {
  constructor() {
    this.reset();
  }

  reset() {
    this.hp = MAX_HP;
    this.inv = new Map();                       // предмет → сколько
    this.equip = { head: null, chest: null, legs: null, feet: null, off: null };
    this.hotbar = new Array(HOTBAR).fill(null);
    this.sel = 0;
    this.known = new Set();                     // предметы, которые игрок хоть раз держал: по ним открываются рецепты
    this.stats = { kills: 0, deaths: 0, mined: 0, crafted: 0 };
    this.guide = new Set();                     // страницы справочника, о которых игроку уже сказано
    this.changed = true;                        // табло и меню перерисовываются по этому флагу
  }

  count(id) { return this.inv.get(id) || 0; }

  add(id, n = 1) {
    if (!ITEMS[id] || n <= 0) return;
    this.inv.set(id, this.count(id) + n);
    this.known.add(id);
    if (HOLD.has(ITEMS[id].kind) && !this.hotbar.includes(id)) {
      const free = this.hotbar.indexOf(null);
      if (free >= 0) this.hotbar[free] = id;
    }
    this.changed = true;
  }

  remove(id, n = 1) {
    const have = this.count(id);
    if (have < n) return false;
    if (have === n) {
      this.inv.delete(id);
      for (let i = 0; i < HOTBAR; i++) if (this.hotbar[i] === id) this.hotbar[i] = null;
      for (const s of SLOTS) if (this.equip[s] === id) this.equip[s] = null;
    } else this.inv.set(id, have - n);
    this.changed = true;
    return true;
  }

  // Предмет в руке (или null).
  held() {
    const id = this.hotbar[this.sel];
    return id ? ITEMS[id] : null;
  }

  select(i) {
    this.sel = ((i % HOTBAR) + HOTBAR) % HOTBAR;
    this.changed = true;
  }

  // Следующий занятый слот пояса в сторону dir.
  cycle(dir) {
    for (let k = 1; k <= HOTBAR; k++) {
      const i = (((this.sel + dir * k) % HOTBAR) + HOTBAR) % HOTBAR;
      if (this.hotbar[i]) { this.select(i); return; }
    }
  }

  toHotbar(id, slot = this.sel) {
    const was = this.hotbar.indexOf(id);
    if (was >= 0) this.hotbar[was] = this.hotbar[slot];
    this.hotbar[slot] = id;
    this.changed = true;
  }

  // Надеть или снять. Во вторую руку идёт щит или светильник.
  toggleEquip(id) {
    const it = ITEMS[id];
    const slot = it.slot || (it.kind === 'light' ? 'off' : null);
    if (!slot || !this.count(id)) return false;
    this.equip[slot] = this.equip[slot] === id ? null : id;
    this.changed = true;
    return true;
  }

  // Что из носимого во вторую руку есть в сумке: по кругу щит → светильник → пусто.
  cycleOff() {
    const opts = [null];
    let shield = null, light = null;
    for (const id of this.inv.keys()) {
      const it = ITEMS[id];
      if (it.kind === 'shield' && (!shield || it.tier > ITEMS[shield].tier)) shield = id;
      if (it.kind === 'light' && (!light || it.light > ITEMS[light].light)) light = id;
    }
    if (shield) opts.push(shield);
    if (light) opts.push(light);
    const i = opts.indexOf(this.equip.off);
    this.equip.off = opts[(i + 1) % opts.length];
    this.changed = true;
    return this.equip.off;
  }

  // Суммарная броня: каждая единица — урон меньше в 1.17 раза.
  armor() {
    let a = 0;
    for (const s of SLOTS) {
      const id = this.equip[s];
      if (id && ITEMS[id].armor) a += ITEMS[id].armor;
    }
    return a;
  }

  damageMul() { return 1.17 ** -this.armor(); }

  bestArrow() { return ARROWS.find((id) => this.count(id) > 0) || null; }

  // ---- рецепты

  // Рецепт виден, как только игрок подержал в руках его главный материал — первый в списке. Остального может
  // ещё не быть: в рецепте видно, чего не хватает. (Раньше нужно было знать всё, и медная кирка не появлялась,
  // пока игрок не добыл шкуру на ремень, — а узнать про ремень было неоткуда.)
  knows(r) { return r.basic || this.known.has(r.ins[0][0]); }

  // Чего не хватает для рецепта: null — всё есть. near — станки рядом: вид → состояние станка.
  missing(r, near) {
    if (r.at && !near.has(r.at)) return `Needs ${STATIONS[r.at].name}`;
    for (const [id, n] of r.ins) if (this.count(id) < n) return `Not enough ${ITEMS[id].name}`;
    if (r.fuel && near.get(r.at).fuel + this.fuelOnHand() < r.fuel) return 'No fuel (coal, charcoal or wood)';
    return null;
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
  craft(r, near) {
    if (this.missing(r, near)) return false;
    if (r.fuel) {
      const st = near.get(r.at);
      while (st.fuel < r.fuel) {
        // топливо: сначала уголь, дерево — в последнюю очередь; то, что нужно самому рецепту, не сжигается
        const f = FUELS.find((id) => this.count(id) > (r.ins.find(([i]) => i === id)?.[1] || 0));
        if (!f) return false;
        this.remove(f, 1);
        st.fuel += ITEMS[f].fuel;
      }
      st.fuel -= r.fuel;
      for (const [id, n] of r.ins) this.remove(id, n);
      st.queue.push(r.id);
    } else {
      for (const [id, n] of r.ins) this.remove(id, n);
      this.add(r.out, r.n);
    }
    this.stats.crafted++;
    this.changed = true;
    return true;
  }

  // ---- сундук: { items: [[предмет, сколько]…] }

  // Перекладывает до n штук из сумки в сундук. Возвращает, сколько переложено (0 — нечего или нет места).
  stow(chest, id, n) {
    n = Math.min(n, this.count(id));
    if (n <= 0) return 0;
    let e = chest.items.find((q) => q[0] === id);
    if (!e) {
      if (chest.items.length >= CHEST_SLOTS) return 0;
      chest.items.push(e = [id, 0]);
    }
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

  // ---- смерть: всё, что было, уходит в ящик
  dropAll() {
    const crate = { items: [...this.inv], equip: { ...this.equip }, hotbar: [...this.hotbar] };
    this.inv = new Map();
    this.equip = { head: null, chest: null, legs: null, feet: null, off: null };
    this.hotbar = new Array(HOTBAR).fill(null);
    this.sel = 0;
    this.changed = true;
    return crate;
  }

  takeAll(crate) {
    const empty = this.inv.size === 0;
    for (const [id, n] of crate.items) this.add(id, n);
    for (const s of SLOTS) if (!this.equip[s] && crate.equip[s] && this.count(crate.equip[s])) this.equip[s] = crate.equip[s];
    if (empty) this.hotbar = [...crate.hotbar];
    this.changed = true;
  }

  save() {
    return {
      hp: this.hp, inv: [...this.inv], equip: this.equip, hotbar: this.hotbar, sel: this.sel,
      known: [...this.known], stats: this.stats, guide: [...this.guide],
    };
  }

  load(d) {
    this.reset();
    if (!d) return;
    this.hp = d.hp ?? MAX_HP;
    this.inv = new Map((d.inv || []).filter(([id]) => ITEMS[id]));
    for (const s of SLOTS) this.equip[s] = d.equip?.[s] && this.count(d.equip[s]) ? d.equip[s] : null;
    this.hotbar = Array.from({ length: HOTBAR }, (_, i) => (d.hotbar?.[i] && this.count(d.hotbar[i]) ? d.hotbar[i] : null));
    this.sel = d.sel || 0;
    this.known = new Set(d.known || []);
    this.guide = new Set(d.guide || []);
    Object.assign(this.stats, d.stats);
  }
}

// Станки, ящики и сундуки, поставленные в мире. Ключ — «x,y,z» блока.
//   станок: { kind, fuel — запас топлива, queue — рецепты в очереди, t — сколько уже плавится первый, out — готовое }
//   ящик:   { kind: 'crate', items, equip, hotbar } — вещи погибшего игрока
//   сундук: { kind: 'chest', items: [[предмет, сколько]…] }
// Плавка идёт и тогда, когда игрок далеко: update зовётся каждый кадр для всех станков.
export class Stations {
  constructor() {
    this.map = new Map();
  }

  static key(x, y, z) { return `${x},${y},${z}`; }

  get(x, y, z, kind) {
    const k = Stations.key(x, y, z);
    let s = this.map.get(k);
    if (!s) this.map.set(k, s = { kind, x, y, z, fuel: 0, queue: [], t: 0, out: [] });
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
  chest(x, y, z) {
    const k = Stations.key(x, y, z);
    let s = this.map.get(k);
    if (!s || s.kind !== 'chest') this.map.set(k, s = { kind: 'chest', x, y, z, items: [] });
    return s;
  }

  crates() { return [...this.map.values()].filter((s) => s.kind === 'crate'); }

  // Шаг плавки. Возвращает станки, у которых в этот шаг что-то доплавилось.
  update(dt) {
    let done = null;
    for (const s of this.map.values()) {
      if (!s.queue || !s.queue.length) continue;     // ящик, сундук или станок без дела
      const r = RECIPES[s.queue[0]];
      s.t += dt;
      if (s.t < r.time) continue;
      s.t = 0;
      s.queue.shift();
      s.out.push([r.out, r.n]);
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

  // Станок сломали: вернуть то, что в нём было (готовое и ещё не расплавленное).
  refund(s, player) {
    if (!s || !s.queue) return;
    this.collect(s, player);
    for (const id of s.queue) for (const [i, n] of RECIPES[id].ins) player.add(i, n);
  }

  save() { return [...this.map.values()]; }

  load(list) {
    this.map.clear();
    for (const s of list || []) {
      if (s.kind === 'chest') s.items = (s.items || []).filter((q) => ITEMS[q[0]] && q[1] > 0);
      this.map.set(Stations.key(s.x, s.y, s.z), s);
    }
  }
}
