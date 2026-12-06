// Профили и миры. Профиль — игрок за этим устройством: своё имя, своя главная рука и свои миры; мир —
// зерно и сохранение (где игрок, что у него в сумке, что стоит в печах). Правки блоков каждого мира лежат
// в IndexedDB под его id — их ведёт воркер мира.
//
// Имена даются сами («Player 2», «World 3»): в шлеме печатать нечем, всё делается кнопками.
// В localStorage: «profiles» — список, «save:<id мира>» — сохранение мира. Без DOM: проверяется в node.

export const MAX_PROFILES = 6, MAX_WORLDS = 8;

const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const okSave = (s) => !!s && s.v === 1 && Number.isFinite(s.seed) && Array.isArray(s.pos);
// Первое свободное «Имя N».
function freeName(word, list) {
  for (let n = 1; ; n++) if (!list.some((o) => o.name === `${word} ${n}`)) return `${word} ${n}`;
}

export class Profiles {
  // store — { get, set, del }; seed() — зерно для нового мира.
  constructor(store, seed) {
    this.store = store;
    this.seed = seed;
    let d = parse(store.get('profiles', 'null'));
    if (!d || d.v !== 1 || !Array.isArray(d.list)) d = { v: 1, n: 0, cur: '', list: [] };
    d.list = d.list.filter((p) => p && typeof p.id === 'string' && Array.isArray(p.worlds));
    this.data = d;
    if (!d.list.length) {
      // первый запуск. Сохранение из прежней версии игры (одно на всех) становится первым миром первого профиля
      const p = this._newProfile(store.get('hand', 'right') === 'left' ? 'left' : 'right');
      const old = parse(store.get('save', 'null'));
      if (okSave(old)) {
        const id = old.id || `w${old.seed}`;
        p.worlds.push({ id, name: 'World 1', seed: old.seed });
        p.cur = id;
        store.set('save:' + id, JSON.stringify({ ...old, id }));
        store.del('save');
      }
    }
    if (!d.list.some((p) => p.id === d.cur)) d.cur = d.list[0].id;
    for (const p of d.list) if (!p.worlds.some((w) => w.id === p.cur)) p.cur = p.worlds[0]?.id || '';
    if (!this.profile.worlds.length) this.addWorld();
    this.persist();
  }

  persist() { this.store.set('profiles', JSON.stringify(this.data)); }

  get list() { return this.data.list; }
  get profile() { return this.data.list.find((p) => p.id === this.data.cur); }
  // Мир, в который играет текущий профиль.
  get world() { const p = this.profile; return p.worlds.find((w) => w.id === p.cur); }

  // Сохранение мира или null, если в него ещё не играли.
  saveOf(id) {
    const s = parse(this.store.get('save:' + id, 'null'));
    return okSave(s) ? s : null;
  }

  _newProfile(hand = 'right') {
    const d = this.data;
    const p = { id: `p${++d.n}`, name: freeName('Player', d.list), hand, cur: '', worlds: [] };
    d.list.push(p);
    d.cur = p.id;
    return p;
  }

  // Новый профиль с одним новым миром; становится текущим. null — профилей уже слишком много.
  addProfile() {
    if (this.data.list.length >= MAX_PROFILES) return null;
    const p = this._newProfile();
    this.addWorld();
    return p;
  }

  selectProfile(id) {
    if (!this.data.list.some((p) => p.id === id)) return;
    this.data.cur = id;
    if (!this.profile.worlds.length) this.addWorld();
    this.persist();
  }

  // Удаляет профиль со всеми мирами. Возвращает id миров, правки которых надо стереть. Последний профиль
  // заменяется новым пустым.
  removeProfile(id) {
    const d = this.data, i = d.list.findIndex((p) => p.id === id);
    if (i < 0) return [];
    const gone = d.list[i].worlds.map((w) => w.id);
    for (const w of gone) this.store.del('save:' + w);
    d.list.splice(i, 1);
    if (!d.list.length) { this._newProfile(); this.addWorld(); } else if (d.cur === id) d.cur = d.list[Math.max(0, i - 1)].id;
    this.persist();
    return gone;
  }

  // Новый мир текущего профиля; становится текущим. null — миров уже слишком много.
  addWorld() {
    const p = this.profile;
    if (p.worlds.length >= MAX_WORLDS) return null;
    const taken = new Set(this.data.list.flatMap((q) => q.worlds.map((w) => w.id)));
    let seed = this.seed();
    while (taken.has(`w${seed}`)) seed = Math.floor(Math.random() * 2147483647) + 1;
    const w = { id: `w${seed}`, name: freeName('World', p.worlds), seed };
    p.worlds.push(w);
    p.cur = w.id;
    this.persist();
    return w;
  }

  selectWorld(id) {
    const p = this.profile;
    if (!p.worlds.some((w) => w.id === id)) return;
    p.cur = id;
    this.persist();
  }

  // Удаляет мир текущего профиля. Возвращает его id (стереть правки) или null. Последний мир заменяется новым.
  removeWorld(id) {
    const p = this.profile, i = p.worlds.findIndex((w) => w.id === id);
    if (i < 0) return null;
    this.store.del('save:' + id);
    p.worlds.splice(i, 1);
    if (!p.worlds.length) this.addWorld(); else if (p.cur === id) p.cur = p.worlds[Math.max(0, i - 1)].id;
    this.persist();
    return id;
  }

  setHand(hand) {
    this.profile.hand = hand;
    this.persist();
  }
}
