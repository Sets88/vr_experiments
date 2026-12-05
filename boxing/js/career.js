import { makeStore } from '../../engine/js/app.js';
import { clamp } from '../../engine/js/util.js';
import { SLOTS, PLAYER, GEAR, MAX_LEVEL, priceOf, wearOf } from './config.js';
import { tournamentById, makeOpponent, boxerName } from './tournaments.js';

// Карьера: деньги, вещи и их состояние, послужной список, идущий турнир. Всё лежит в localStorage одной
// записью и сохраняется после каждого изменения — бой можно бросить, закрыв страницу, но тогда он проигран
// не будет: турнир остаётся на той же стадии.
//
// Вещи: в каждом из восьми мест надета одна (lvl, cond), остальные купленные лежат в сумке (own: уровень →
// состояние). У каждой своё состояние, изнашивается только надетое — на турнир попроще можно выйти
// в вещах попроще и поберечь дорогие.
//
// Карьер может быть несколько — по одной на профиль (боксёра). Список профилей лежит в записи profiles,
// карьера профиля — в записи career-<id>.

export const MAX_PROFILES = 8;
const NAME_MAX = 24;

const slotById = (id) => SLOTS.find((s) => s.id === id);

function fresh() {
  const gear = {};
  for (const s of SLOTS) gear[s.id] = { lvl: 0, cond: 1, own: {} };
  return { v: 1, money: 0, wins: 0, losses: 0, kos: 0, bouts: 0, earned: 0, gear, won: {}, active: null };
}

export class Career {
  constructor() {
    this.store = makeStore('vr-boxing-');
    this.loadProfiles();
    this.load();
  }

  // --- профили

  loadProfiles() {
    let p = null;
    try { p = JSON.parse(this.store.get('profiles', 'null')); } catch { /* запись испорчена */ }
    const list = Array.isArray(p?.list) ? p.list.filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string') : [];
    this.p = { v: 1, next: Math.max(1, p?.next | 0), cur: p?.cur, list: list.slice(0, MAX_PROFILES) };
    if (!this.p.list.length) {
      // первый запуск; карьера, сохранённая до появления профилей, достаётся первому из них
      const id = this.newId();
      this.p.list.push({ id, name: this.freeName() });
      const old = this.store.get('career', null);
      if (old) { this.store.set(`career-${id}`, old); this.store.del('career'); }
    }
    if (!this.p.list.some((x) => x.id === this.p.cur)) this.p.cur = this.p.list[0].id;
    this.saveProfiles();
  }

  saveProfiles() { this.store.set('profiles', JSON.stringify(this.p)); }

  newId() {
    let id;
    do id = `p${this.p.next++}`; while (this.p.list.some((x) => x.id === id));
    return id;
  }

  // Имя, которого ещё нет в списке.
  freeName() {
    let name = boxerName();
    for (let i = 0; i < 20 && this.p.list.some((x) => x.name === name); i++) name = boxerName();
    return name;
  }

  get key() { return `career-${this.p.cur}`; }
  get name() { return this.p.list.find((x) => x.id === this.p.cur).name; }
  get canCreate() { return this.p.list.length < MAX_PROFILES; }

  // Список для стартовой страницы: имя и коротко — что у боксёра за плечами.
  profiles() {
    return this.p.list.map(({ id, name }) => {
      const current = id === this.p.cur;
      let s = current ? this.s : null;
      if (!s) try { s = JSON.parse(this.store.get(`career-${id}`, 'null')); } catch { /* испорчена — как новая */ }
      return { id, name, current, money: s?.money | 0, wins: s?.wins | 0, losses: s?.losses | 0 };
    });
  }

  select(id) {
    if (id === this.p.cur || !this.p.list.some((x) => x.id === id)) return false;
    this.p.cur = id;
    this.saveProfiles();
    this.load();
    return true;
  }

  // Новый боксёр с пустой карьерой; он же становится текущим.
  create(name) {
    if (!this.canCreate) return false;
    name = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) || this.freeName();
    const id = this.newId();
    this.p.list.push({ id, name });
    this.p.cur = id;
    this.saveProfiles();
    this.s = fresh();
    this.save();
    return true;
  }

  // Удалить текущего боксёра вместе с карьерой. Последнего удалить нельзя — вместо него появляется новый.
  remove() {
    this.store.del(this.key);
    this.p.list = this.p.list.filter((x) => x.id !== this.p.cur);
    if (!this.p.list.length) this.p.list.push({ id: this.newId(), name: this.freeName() });
    this.p.cur = this.p.list[0].id;
    this.saveProfiles();
    this.load();
  }

  // --- запись карьеры

  load() {
    this.s = fresh();
    try {
      const raw = JSON.parse(this.store.get(this.key, 'null'));
      if (raw && raw.v === 1) {
        Object.assign(this.s, raw);
        const gear = fresh().gear;   // вещи, которых в старой записи не было
        for (const id in gear) {
          const g = raw.gear?.[id];
          if (!g) continue;
          const lvl = clamp(g.lvl | 0, 0, MAX_LEVEL), own = {};
          for (let k = 1; k <= MAX_LEVEL; k++) {
            if (k !== lvl && g.own && g.own[k] != null) own[k] = clamp(Number(g.own[k]) || 0, 0, 1);
          }
          gear[id] = { lvl, cond: lvl ? clamp(Number(g.cond) || 0, 0, 1) : 1, own };
        }
        this.s.gear = gear;
        if (this.s.active && !tournamentById(this.s.active.id)) this.s.active = null;
      }
    } catch { /* запись испорчена — начинаем заново */ }
  }

  save() { this.store.set(this.key, JSON.stringify(this.s)); }

  reset() {
    this.s = fresh();
    this.save();
  }

  get money() { return this.s.money; }

  // --- вещи

  item(id) { return this.s.gear[id]; }

  // Прибавка вещи с учётом износа: выше половины состояния — полная, ниже — тает до нуля.
  bonus(slot) {
    const g = this.s.gear[slot.id];
    return slot.bonus[g.lvl] * clamp(g.cond / GEAR.half, 0, 1);
  }

  // Числа игрока на бой.
  stats() {
    const b = {};
    for (const s of SLOTS) b[s.id] = this.bonus(s);
    return {
      hp: PLAYER.hp * (1 + b.food),
      stamina: PLAYER.stamina * (1 + b.shirt),
      regen: PLAYER.regen * (1 + b.boots),
      power: 1 + b.gloves,
      swingCost: PLAYER.swingCost * (1 - b.wraps),
      headTaken: 1 - b.guard,
      bodyTaken: 1 - b.shorts,
      rest: Math.min(0.9, PLAYER.rest * (1 + b.towel)),
      gloveColor: slotById('gloves').colors[this.s.gear.gloves.lvl],
    };
  }

  repairCost(slot) {
    const g = this.s.gear[slot.id];
    if (!g.lvl || g.cond >= 0.995) return 0;
    return Math.max(1, Math.ceil(priceOf(slot, g.lvl) * GEAR.repair * (1 - g.cond)));
  }

  repairAllCost() { return SLOTS.reduce((sum, s) => sum + this.repairCost(s), 0); }

  repair(id) {
    const slot = slotById(id), cost = this.repairCost(slot);
    if (!cost || cost > this.s.money) return false;
    this.s.money -= cost;
    this.s.gear[id].cond = 1;
    this.save();
    return true;
  }

  repairAll() {
    const cost = this.repairAllCost();
    if (!cost || cost > this.s.money) return false;
    this.s.money -= cost;
    for (const s of SLOTS) this.s.gear[s.id].cond = 1;
    this.save();
    return true;
  }

  // Покупка: новая вещь заменяет старую (и ту же самую можно купить заново вместо ремонта).
  // Покупка: новая вещь сразу надета, прежняя уходит в сумку. Купить такую же заново — значит заменить её новой.
  buy(id, lvl) {
    const slot = slotById(id), price = priceOf(slot, lvl);
    if (lvl < 1 || lvl > MAX_LEVEL || price > this.s.money) return false;
    this.s.money -= price;
    const g = this.s.gear[id];
    if (g.lvl && g.lvl !== lvl) g.own[g.lvl] = g.cond;
    delete g.own[lvl];
    g.lvl = lvl;
    g.cond = 1;
    this.save();
    return true;
  }

  // Состояние вещи уровня lvl, если она куплена (надета или лежит в сумке), иначе null.
  condOf(id, lvl) {
    const g = this.s.gear[id];
    return g.lvl === lvl ? g.cond : g.own[lvl] ?? null;
  }

  put(g, lvl) {
    if (g.lvl === lvl) return false;
    if (g.lvl) g.own[g.lvl] = g.cond;
    g.cond = lvl ? g.own[lvl] : 1;
    delete g.own[lvl];
    g.lvl = lvl;
    return true;
  }

  // Надеть купленную вещь уровня lvl (0 — снять и остаться в своём).
  wear(id, lvl) {
    const g = this.s.gear[id];
    if (lvl && g.own[lvl] == null) return false;
    if (!this.put(g, lvl)) return false;
    this.save();
    return true;
  }

  // Какой уровень из купленных оказался бы надет в комплекте «не выше max».
  kitLevel(id, max) {
    const g = this.s.gear[id];
    for (let k = max; k >= 1; k--) if (g.lvl === k || g.own[k] != null) return k;
    return 0;
  }

  // Переодеться разом: в каждом месте — лучшее из купленного, но не выше уровня max (0 — снять всё).
  kit(max) {
    let changed = false;
    for (const s of SLOTS) changed = this.put(this.s.gear[s.id], this.kitLevel(s.id, max)) || changed;
    if (changed) this.save();
    return changed;
  }

  // Надет ли сейчас именно такой комплект.
  isKit(max) { return SLOTS.every((s) => this.s.gear[s.id].lvl === this.kitLevel(s.id, max)); }

  // Есть ли что-нибудь купленное уровня lvl.
  hasLevel(lvl) { return SLOTS.some((s) => this.condOf(s.id, lvl) != null); }

  // Самая изношенная вещь из надетых (для предупреждения перед боем) или null.
  worst() {
    let worst = null;
    for (const s of SLOTS) {
      const g = this.s.gear[s.id];
      if (g.lvl && g.cond < GEAR.half && (!worst || g.cond < worst.cond)) worst = { slot: s, cond: g.cond };
    }
    return worst;
  }

  // --- турниры

  get active() { return this.s.active; }
  tournament() { return this.s.active ? tournamentById(this.s.active.id) : null; }
  wonCount(id) { return this.s.won[id] || 0; }

  seedFor(t, stage) { return (t.seed * 7919 + stage * 131 + this.s.bouts * 17 + 5) >>> 0; }

  enter(t) {
    if (this.s.active || t.fee > this.s.money) return false;
    this.s.money -= t.fee;
    this.s.active = { id: t.id, stage: 0, seed: this.seedFor(t, 0), earned: 0 };
    this.save();
    return true;
  }

  // Сняться с турнира: взнос не возвращается.
  withdraw() {
    this.s.active = null;
    this.save();
  }

  // Соперник ближайшего боя.
  opponent() {
    const t = this.tournament();
    return t ? makeOpponent(t.levels[this.s.active.stage], this.s.active.seed) : null;
  }

  // Итог боя: призовые, износ вещей, переход на следующую стадию или конец турнира.
  // Возвращает отчёт для экрана результата.
  finishBout(result) {
    const t = this.tournament(), a = this.s.active, s = this.s;
    const report = { win: result.win, purse: 0, stage: t.stages[a.stage], tournament: t, champion: false, next: false, wear: [] };
    s.bouts++;
    if (result.win) {
      s.wins++;
      if (result.ko) s.kos++;
      report.purse = t.purses[a.stage];
      s.money += report.purse;
      s.earned += report.purse;
      a.earned += report.purse;
    } else s.losses++;

    for (const slot of SLOTS) {
      const g = s.gear[slot.id];
      if (!g.lvl) continue;
      const from = g.cond;
      g.cond = Math.max(0, g.cond - wearOf(slot, g.lvl) * (result.win ? 1 : GEAR.lossWear) * (0.8 + Math.random() * 0.4));
      report.wear.push({ slot, from, to: g.cond });
    }

    report.earned = a.earned;
    if (result.win && a.stage + 1 < t.stages.length) {
      a.stage++;
      a.seed = this.seedFor(t, a.stage);
      report.next = true;
    } else {
      if (result.win) {
        s.won[t.id] = (s.won[t.id] || 0) + 1;
        report.champion = true;
      }
      s.active = null;
    }
    this.save();
    return report;
  }
}
