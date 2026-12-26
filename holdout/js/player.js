import { ITEMS, isNote } from './items.js';
import { isWear } from './wear.js';

// Сумка игрока: клетки. В клетке — стопка одного вида, не больше ITEMS[id].stack штук. Унести всё нельзя:
// сумка должна заполняться раньше, чем кончается подъезд. Ключи клеток не занимают — они в связке (keys).
// Чистый модуль: проверяется в node.

export const BAG_CELLS = 20;

// Вещь лежит стопкой, а не своей клеткой с состоянием (оружие, надеваемое).
export const pours = (id) => ITEMS[id].group !== 'weapon' && !isWear(id);

export class Bag {
  constructor(cells = BAG_CELLS) {
    this.cells = new Array(cells).fill(null);      // { id, n } | null
    this.keys = new Set();                          // ключи квартир: 'key:<квартира>'
    this.seen = new Set();                          // что когда-либо лежало в сумке: справка RESOURCES рассказывает, где это брать
    this.onChange = null;
  }

  used() { let n = 0; for (const c of this.cells) if (c) n++; return n; }
  get size() { return this.cells.length; }
  count(id) { let n = 0; for (const c of this.cells) if (c && c.id === id) n += c.n; return n; }
  has(id) { return isNote(id) ? this.keys.has(id) : this.count(id) > 0; }

  // Сколько штук вида id ещё войдёт.
  room(id) {
    if (isNote(id)) return this.keys.has(id) ? 0 : 1;
    const st = ITEMS[id].stack;
    let n = 0;
    for (const c of this.cells) {
      if (!c) n += st;
      else if (c.id === id) n += st - c.n;
    }
    return n;
  }

  // Положить n штук; возвращает, сколько вошло. Сначала доливаются начатые стопки, потом занимаются пустые клетки.
  add(id, n = 1) {
    if (ITEMS[id] && ITEMS[id].group === 'weapon') return 0;      // оружие — не в сумку, а на своё место (Arms)
    if (isNote(id)) { if (this.keys.has(id)) return 0; this.keys.add(id); this.onChange?.(); return 1; }
    const st = ITEMS[id].stack;
    let left = n;
    for (const c of this.cells) {
      if (left <= 0) break;
      if (c && c.id === id && c.n < st) { const k = Math.min(left, st - c.n); c.n += k; left -= k; }
    }
    for (let i = 0; i < this.cells.length && left > 0; i++) {
      if (!this.cells[i]) { const k = Math.min(left, st); this.cells[i] = { id, n: k }; left -= k; }
    }
    if (left !== n) { this.seen.add(id); this.onChange?.(); }
    return n - left;
  }

  // Оружие в ящик: одна вещь — одна клетка, с экземпляром g (у ствола — guns.js, у самодельного — { q, wear }).
  // В сумку оружие не кладут (add) — только в ящики убежища. Возвращает номер клетки или −1.
  putWeapon(id, g) {
    const i = this.cells.indexOf(null);
    if (i < 0) return -1;
    this.cells[i] = { id, n: 1, g: g ? JSON.parse(JSON.stringify(g)) : null };
    this.onChange?.();
    return i;
  }

  // Забрать n штук из клетки i (выбросить): возвращает { id, n } или null.
  takeAt(i, n = Infinity) {
    const c = this.cells[i];
    if (!c) return null;
    const k = Math.min(n, c.n);
    c.n -= k;
    if (c.n <= 0) this.cells[i] = null;
    this.onChange?.();
    return { id: c.id, n: k, g: c.g || null };
  }

  // Пересыпать в другую сумку (ящик) все стопки, для которых want(id). Оружие и надеваемое (клетки со своим
  // состоянием) не трогает. Возвращает { moved, left } — сколько штук ушло и сколько не поместилось.
  pour(to, want) {
    let moved = 0, left = 0;
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      if (!c || !pours(c.id) || !want(c.id)) continue;
      const n = c.n, k = to.add(c.id, n);
      if (k) this.takeAt(i, k);
      moved += k; left += n - k;
    }
    return { moved, left };
  }

  // Забрать n штук вида id откуда придётся; возвращает, сколько забрано.
  take(id, n = 1) {
    let left = n;
    for (let i = this.cells.length - 1; i >= 0 && left > 0; i--) {
      const c = this.cells[i];
      if (!c || c.id !== id) continue;
      const k = Math.min(left, c.n);
      c.n -= k; left -= k;
      if (c.n <= 0) this.cells[i] = null;
    }
    if (left !== n) this.onChange?.();
    return n - left;
  }

  // Сумка меньше или больше (сменили рюкзак): вещи из пропадающих клеток переезжают в свободные. false — не
  // помещаются, ничего не изменено.
  resize(n) {
    if (n === this.cells.length) return true;
    const out = this.cells.slice(n).filter(Boolean);
    if (n < this.cells.length && out.length > this.cells.slice(0, n).filter((c) => !c).length) return false;
    const cells = this.cells.slice(0, n);
    while (cells.length < n) cells.push(null);
    for (const c of out) cells[cells.indexOf(null)] = c;
    this.cells = cells;
    this.onChange?.();
    return true;
  }

  toJSON() { return { cells: this.cells.map((c) => (c ? (c.g ? [c.id, c.n, c.g] : [c.id, c.n]) : 0)), keys: [...this.keys], seen: [...this.seen] }; }

  load(data) {
    this.cells.fill(null);
    this.keys.clear();
    if (!data) return this;
    (data.cells || []).forEach((c, i) => { if (c && i < this.cells.length && ITEMS[c[0]] && c[1] > 0) this.cells[i] = { id: c[0], n: Math.min(c[1], ITEMS[c[0]].stack), ...(c[2] ? { g: c[2] } : {}) }; });
    for (const k of data.keys || []) this.keys.add(k);
    this.seen.clear();
    for (const k of data.seen || []) if (ITEMS[k]) this.seen.add(k);
    for (const c of this.cells) if (c && ITEMS[c.id].group !== 'weapon') this.seen.add(c.id);      // сохранение до справки — хотя бы то, что в сумке
    return this;
  }
}
