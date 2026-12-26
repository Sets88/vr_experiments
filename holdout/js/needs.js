// Шкалы игрока — еда, вода, энергия — и время суток. Чистый модуль — проверяется в node.
//
// Числа мягкие: шкалы дают причину вернуться, а не убивают и не отнимают здоровье. Сытого хватает на два дня,
// напоенного — почти на столько же: в сутки — банка с небольшим и бутылка с небольшим. Пустая шкала еды или воды
// отнимает силы (weak): не побежать, оружие водит, удар и бросок слабее. Энергия убывает от времени без сна,
// быстрее — на бегу и от ударов; низкая — медленнее ходьба. Полностью её возвращает только сон.

export const NEEDS = {
  hour: 150,           // секунд игры в часе: сутки — час, из них ночь (21–5) — двадцать минут
  start: 8,            // игра начинается в 8 утра
  food: 2.0,           // убыль еды за час (100 — сытый)
  water: 2.4,          // и воды
  asleep: 0.5,         // во сне еда и вода убывают вдвое медленнее
  energy: 4.2,         // убыль энергии за час бодрствования
  run: 6,              // добавка за час бега
  blow: 0.25,          // за удар (оружием, молотком, ломом)
  // пустая шкала еды или воды (каждая — своя ступень, обе — две): бега нет, разброс оружия ×spread,
  // сила удара, натяжения лука и броска ×power
  weak: { spread: 1.6, power: 0.72 },
  tired: 25, spent: 8, // энергия ниже этого — медленнее: ×0.85 и ×0.7
  sleepHp: 50,         // сон лечит
  wake: 7,             // и кончается в 7 утра
  bedtime: [19, 6],    // спать можно с 19 до 6 — или когда энергии меньше sleepy
  sleepy: 60,
  init: { food: 70, water: 70, energy: 85 },
};

// Что даёт съеденное и выпитое: food, water — к шкалам, hp — к здоровью (грязная вода его отнимает).
export const FOOD = {
  can: { food: 35 }, crackers: { food: 15, water: -3 }, meal: { food: 55, water: 10 },
  water: { water: 40 }, soda: { water: 22, food: 6 }, dwater: { water: 30, hp: -12 },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Светло ли на улице, 0…1: час суток 0…24. Ночь — с 21 до 5, сумерки по полтора часа.
export function daylight(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 6.5 && h <= 19.5) return 1;
  if (h >= 21 || h <= 5) return 0;
  return h < 12 ? (h - 5) / 1.5 : (21 - h) / 1.5;
}
export const isNight = (hour) => daylight(hour) < 0.5;
export function clockText(t) {
  const h = ((t % 24) + 24) % 24, hh = Math.floor(h), mm = Math.floor((h - hh) * 6) * 10;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export class Needs {
  constructor(data) {
    const d = data || {};
    this.food = d.food ?? NEEDS.init.food; this.water = d.water ?? NEEDS.init.water; this.energy = d.energy ?? NEEDS.init.energy;
    this.t = d.t ?? NEEDS.start;      // часы с начала игры (первый день начинается в 0, игра — в start)
  }

  toJSON() { return { food: +this.food.toFixed(1), water: +this.water.toFixed(1), energy: +this.energy.toFixed(1), t: +this.t.toFixed(3) }; }

  get hour() { return this.t % 24; }
  get day() { return Math.floor(this.t / 24) + 1; }

  // Шаг: hours — сколько прошло часов игры; o: { run — доля времени на бегу, asleep }.
  step(hours, o = {}) {
    const k = o.asleep ? NEEDS.asleep : 1;
    this.t += hours;
    this.food = Math.max(0, this.food - NEEDS.food * k * hours); this.water = Math.max(0, this.water - NEEDS.water * k * hours);
    if (!o.asleep) this.energy = Math.max(0, this.energy - (NEEDS.energy + NEEDS.run * (o.run || 0)) * hours);
  }

  // Слабость от пустых шкал: n — сколько их пусто (0, 1, 2), run — можно ли бежать, spread и power — множители.
  weak() {
    const n = (this.food <= 0 ? 1 : 0) + (this.water <= 0 ? 1 : 0), W = NEEDS.weak;
    return { n, run: n === 0, spread: W.spread ** n, power: W.power ** n };
  }

  blow(n = 1) { this.energy = Math.max(0, this.energy - NEEDS.blow * n); }

  // Съесть или выпить: возвращает { food, water, hp } — что изменилось, или null (несъедобно).
  eat(id) {
    const e = FOOD[id];
    if (!e) return null;
    this.food = clamp(this.food + (e.food || 0), 0, 100); this.water = clamp(this.water + (e.water || 0), 0, 100);
    return e;
  }

  // Что из сумки сейчас нужнее: имя вещи или null. count(id) — сколько есть.
  best(count) {
    const thirsty = 100 - this.water, hungry = 100 - this.food, want = thirsty >= hungry ? ['water', 'food'] : ['food', 'water'];
    for (const kind of want) {
      const need = kind === 'water' ? thirsty : hungry;
      if (need < 12) continue;
      // то, что даёт больше, не переливая через край; грязная вода — в последнюю очередь
      let best = null, bs = -Infinity;
      for (const [id, e] of Object.entries(FOOD)) {
        if (!(e[kind] > 0) || count(id) <= 0) continue;
        const sc = Math.min(e[kind], need) - Math.max(0, e[kind] - need) * 0.5 + (e.hp || 0) * 3;
        if (sc > bs) { bs = sc; best = id; }
      }
      if (best) return best;
    }
    return null;
  }

  // Множитель скорости ходьбы от усталости.
  speed() { return this.energy < NEEDS.spent ? 0.7 : this.energy < NEEDS.tired ? 0.85 : 1; }

  canSleep() { const h = this.hour; return h >= NEEDS.bedtime[0] || h < NEEDS.bedtime[1] || this.energy < NEEDS.sleepy; }

  // Сон до утра: возвращает { hours, hp — сколько здоровья прибавить }.
  sleep() {
    const h = this.hour;
    let hours = NEEDS.wake - h;
    if (hours <= 0.5) hours += 24;      // лёг под утро или днём — спит до следующего утра, но не дольше 10 часов
    hours = Math.min(hours, 10);
    this.step(hours, { asleep: true });
    this.energy = 100;
    return { hours, hp: NEEDS.sleepHp };
  }
}
