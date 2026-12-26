// Рост персонажа: опыт, уровни и перки (листы, ветки, мастерство); тревога пояса. Только числа и чистые функции — проверяется
// в node. Кто что начисляет и где перки действуют — в game.js, guns.js, mobs.js.

// ---- опыт и уровни
// Опыт дают открытия, а не убийства: вещь, которую игрок держит впервые; тайник и терминал бункера; сломанный
// ретранслятор; директор; первый заход в пояс.
export const XP = { item: 6, cache: 12, terminal: 110, relay: 150, tower: 200, director: 600, belt: 80, research: 15, heavy: [0, 50, 90, 150], mine: 10, works: 400, task: 30 };
export const LEVEL_MAX = 60;
// Сколько опыта нужно, чтобы с уровня lvl подняться на следующий: растёт до 30-го уровня, дальше ровно.
export const xpFor = (lvl) => 40 + 20 * Math.min(lvl, 30);

// ---- перки: листы (SHEETS), на листе три ветки, в ветке три перка по три ступени и одно «мастерство».
// Очко — за каждый уровень после первого. Ступень обычного перка стоит одно очко; мастерство — одна ступень
// за MASTER_COST очков: оно не «проценты побольше», а то, чего обычные перки не дают.
// k — сколько даёт одна ступень (доля или единицы; что именно — в text).
export const PERK_MAX = 3, MASTER_COST = 3;
export const SHEETS = [
  { id: 'guns', name: 'GUNS', branches: [['gunner', 'GUNNER'], ['marksman', 'MARKSMAN'], ['handler', 'HANDLING']] },
  { id: 'hunt', name: 'BOW & BLADE', branches: [['archer', 'ARCHER'], ['blade', 'BLADE'], ['sapper', 'SAPPER']] },
  { id: 'body', name: 'BODY', branches: [['vitality', 'VITALITY'], ['defense', 'DEFENSE'], ['scout', 'SCOUT']] },
  { id: 'work', name: 'WORK', branches: [['engineer', 'ENGINEER'], ['gatherer', 'GATHERER'], ['salvager', 'SALVAGER']] },
  { id: 'field', name: 'FIELD', branches: [['hazard', 'HAZARDS'], ['ghost', 'GHOST'], ['operator', 'TURRETS']] },
];
export const BRANCHES = SHEETS.flatMap((s) => s.branches);
function pct(v) { return `${Math.round(v * 100)}%`; }
// Обычный перк: text(n) — что даёт ступень n; val(n) — то же одним числом (для строки «следующая ступень»).
const P = (id, branch, name, k, text, val = (n) => pct(n * k)) => ({ id, branch, name, k, max: PERK_MAX, cost: 1, text, val });
// Мастерство: одна ступень, k — её величина (или 1, если это просто «есть / нет»).
const M = (id, branch, name, k, line) => ({ id, branch, name, k, max: 1, cost: MASTER_COST, master: true, text: () => line, val: () => '' });
export const PERKS = [
  // ---- лист GUNS
  P('care', 'gunner', 'Gun care', 0.1, (n) => `Gun parts wear ${pct(n * 0.1)} slower`),
  P('clean', 'gunner', 'Clean burn', 0.12, (n) => `${pct(n * 0.12)} less fouling per shot`),
  P('steady', 'gunner', 'Steady hands', 0.1, (n) => `${pct(n * 0.1)} less spread`),
  M('rhythm', 'gunner', 'Rhythm', 0.03, 'Each bullet hit in a row adds 3% to bullet damage, up to +48%; a miss resets the count'),
  P('weak', 'marksman', 'Weak spots', 0.08, (n) => `Bullets hit modules and optics ${pct(n * 0.08)} harder`, (n) => `+${pct(n * 0.08)}`),
  P('opener', 'marksman', 'First round', 0.1, (n) => `+${pct(n * 0.1)} bullet damage to a machine that is not damaged yet`, (n) => `+${pct(n * 0.1)}`),
  P('finish', 'marksman', 'Finisher', 0.1, (n) => `+${pct(n * 0.1)} bullet damage to a machine below a third of its health`, (n) => `+${pct(n * 0.1)}`),
  M('pierce', 'marksman', 'Through and through', 1, 'Every bullet goes on into the next machine on its line, at half damage'),
  P('grip', 'handler', 'Firm grip', 0.1, (n) => `${pct(n * 0.1)} less recoil`),
  P('smooth', 'handler', 'Smooth action', 0.15, (n) => `Jams and duds ${pct(n * 0.15)} rarer`),
  P('rapid', 'handler', 'Quick trigger', 0.05, (n) => `Guns fire ${pct(n * 0.05)} faster`),
  M('drill', 'handler', 'Drilled hands', 1, 'After a jam or a dud the slide racks itself a second later'),
  // ---- лист BOW & BLADE
  P('draw', 'archer', 'Strong draw', 0.08, (n) => `Arrows hit ${pct(n * 0.08)} harder`, (n) => `+${pct(n * 0.08)}`),
  P('fletch', 'archer', 'Fletcher', 0.1, (n) => `${pct(n * 0.1)} chance that an arrow which hit a machine is back in the bag`),
  P('stalk', 'archer', 'Stalker', 0.15, (n) => `Arrows and blades hit a machine that has not noticed you ${pct(n * 0.15)} harder`, (n) => `+${pct(n * 0.15)}`),
  M('twin', 'archer', 'Twin string', 0.25, '25% chance that a second arrow flies with the first, for free'),
  P('edge', 'blade', 'Heavy hand', 0.1, (n) => `Blows with a blade, a tool or a fist hit machines ${pct(n * 0.1)} harder`, (n) => `+${pct(n * 0.1)}`),
  P('gut', 'blade', 'Wrecker', 0.12, (n) => `Blades hit modules and optics ${pct(n * 0.12)} harder`, (n) => `+${pct(n * 0.12)}`),
  P('vamp', 'blade', 'Second wind', 4, (n) => `A machine destroyed by a blow gives back ${n * 4} health`, (n) => `${n * 4} health`),
  M('shock', 'blade', 'Live wire', 0.3, '30% chance that a blade hit shorts the machine out for a second'),
  P('blast', 'sapper', 'Big charge', 0.1, (n) => `Your grenades and blast arrows hit machines ${pct(n * 0.1)} harder`, (n) => `+${pct(n * 0.1)}`),
  P('wide', 'sapper', 'Wide blast', 0.08, (n) => `Your explosions reach machines ${pct(n * 0.08)} farther`, (n) => `+${pct(n * 0.08)}`),
  P('shell', 'sapper', 'Blast drill', 0.25, (n) => `Your own explosions hurt you ${pct(n * 0.25)} less`),
  M('shaped', 'sapper', 'Shaped charge', 1, 'Your explosions go through any armor'),
  // ---- лист BODY
  P('tough', 'vitality', 'Tough', 8, (n) => `+${n * 8} health`, (n) => `+${n * 8}`),
  P('heal', 'vitality', 'Fast healer', 0.2, (n) => `Health comes back ${pct(n * 0.2)} faster`),
  P('feast', 'vitality', 'Good appetite', 0.2, (n) => `Food restores ${pct(n * 0.2)} more health`, (n) => `+${pct(n * 0.2)}`),
  M('stand', 'vitality', 'Second chance', 1, 'Once in five minutes a killing blow leaves you with 1 health'),
  P('plate', 'defense', 'Thick skin', 0.05, (n) => `Machines hurt you ${pct(n * 0.05)} less`),
  P('roll', 'defense', 'Soft landing', 0.2, (n) => `Falls hurt ${pct(n * 0.2)} less`),
  P('fit', 'defense', 'Armor care', 0.15, (n) => `Hits wear the armor you have on ${pct(n * 0.15)} slower`),
  M('reflex', 'defense', 'Reflexes', 0.1, '10% chance that a hit from a machine does nothing at all'),
  P('sense', 'scout', 'Vein sense', 8, (n) => `A pickaxe in hand tells what ore lies under the block it points at, ${n * 8} blocks deep`, (n) => `${n * 8} blocks`),
  P('quiet', 'scout', 'Soft step', 0.15, (n) => `Shots raise the alarm ${pct(n * 0.15)} less; machines notice you from ${pct(n * 0.08)} closer`, (n) => `${pct(n * 0.15)} / ${pct(n * 0.08)}`),
  P('path', 'scout', 'Pathfinder', 0.04, (n) => `Walk ${pct(n * 0.04)} faster`),
  M('tag', 'scout', 'Hunter’s mark', 1, 'A machine you hit with a bullet, an arrow or a blade is marked for 5 s: it takes 20% more damage, from turrets too'),
  // ---- лист WORK
  P('fine', 'engineer', 'Fine work', 0.07, (n) => `+${pct(n * 0.07)} to the chance of a better grade on things you make yourself`, (n) => `+${pct(n * 0.07)}`),
  P('hands', 'engineer', 'Quick hands', 0.1, (n) => `Digging and chopping ${pct(n * 0.1)} faster`),
  P('spare', 'engineer', 'Sparing hands', 0.12, (n) => `Tools and blades: ${pct(n * 0.12)} chance that a use costs no durability`),
  M('thrift', 'engineer', 'Nothing wasted', 0.1, '10% chance that crafting spends no materials'),
  P('lode', 'gatherer', 'Rich vein', 0.06, (n) => `${pct(n * 0.06)} chance that an ore block gives twice as much`),
  P('timber', 'gatherer', 'Woodsman', 0.1, (n) => `${pct(n * 0.1)} chance of a second log from a trunk block`),
  P('stoker', 'gatherer', 'Stoker', 0.1, (n) => `What you smelt and forge by hand burns ${pct(n * 0.1)} less fuel`),
  M('mother', 'gatherer', 'Mother lode', 1, 'Every ore block you break gives one more piece of ore'),
  P('loot', 'salvager', 'Scavenger', 0.1, (n) => `Destroyed machines leave their parts ${pct(n * 0.1)} more often`, (n) => `+${pct(n * 0.1)}`),
  P('trophy', 'salvager', 'Clean cut', 0.15, (n) => `A broken module leaves its trophy ${pct(n * 0.15)} more often`, (n) => `+${pct(n * 0.15)}`),
  P('recycle', 'salvager', 'Recycler', 0.15, (n) => `Recycling gives back ${pct(n * 0.15)} more material`, (n) => `+${pct(n * 0.15)}`),
  M('strip', 'salvager', 'Field strip', 1, 'Every destroyed machine, the swarm aside, leaves one more Scrap metal'),
  // ---- лист FIELD
  P('filter', 'hazard', 'Slow breath', 0.15, (n) => `Air filters and protective grease last ${pct(n * 0.15)} longer`, (n) => `+${pct(n * 0.15)}`),
  P('hazmat', 'hazard', 'Hardened', 0.2, (n) => `Bad air, gas, acid and cold burn ${pct(n * 0.2)} less`),
  P('oiled', 'hazard', 'Oiled gear', 0.2, (n) => `Rust wears your things ${pct(n * 0.2)} less`),
  M('seams', 'hazard', 'Sealed seams', 1, 'Acid no longer eats the armor you have on'),
  P('calm', 'ghost', 'Cold trail', 0.15, (n) => `The belt alarm dies down ${pct(n * 0.15)} faster`),
  P('bounty', 'ghost', 'Clean kill', 0.2, (n) => `A destroyed hunter takes ${pct(n * 0.2)} more off the alarm`, (n) => `+${pct(n * 0.2)}`),
  P('shade', 'ghost', 'Hard to find', 0.15, (n) => `Squads come for you ${pct(n * 0.15)} less often`),
  M('thin', 'ghost', 'Thin ranks', 1, 'Every squad that comes for you is one machine smaller'),
  P('crew', 'operator', 'Gun crew', 0.1, (n) => `Your turrets hit ${pct(n * 0.1)} harder`, (n) => `+${pct(n * 0.1)}`),
  P('spotter', 'operator', 'Spotter', 0.08, (n) => `Your turrets see ${pct(n * 0.08)} farther`, (n) => `+${pct(n * 0.08)}`),
  P('zero', 'operator', 'Zeroed in', 0.15, (n) => `Your turrets scatter ${pct(n * 0.15)} less`),
  M('feed', 'operator', 'Belt feed', 0.25, 'Your turrets fire 25% faster'),
];
export const PERK = Object.fromEntries(PERKS.map((p) => [p.id, p]));

// Сколько даёт перк id игроку p (ступень × k); p — объект с полем perks.
export const perk = (p, id) => (p?.perks?.[id] || 0) * PERK[id].k;
// Сколько очков вложено: ступень мастерства стоит дороже. Перки, которых больше нет, не считаются — их очки
// возвращаются сами.
export const spent = (p) => Object.entries(p.perks || {}).reduce((a, [id, n]) => a + (PERK[id] ? n * PERK[id].cost : 0), 0);
export const points = (p) => Math.max(0, p.level - 1 - spent(p));
// Сколько очков вложено в лист (для ярлыка листа).
export const spentIn = (p, sheet) => PERKS.reduce((a, q) => a + (sheet.branches.some(([b]) => b === q.branch) ? (p.perks?.[q.id] || 0) * q.cost : 0), 0);
// Проверка таблицы: список проблем (пустой — всё в порядке).
export function checkPerks() {
  const out = [], ids = new Set();
  for (const q of PERKS) {
    if (ids.has(q.id)) out.push(`${q.id}: twice`);
    ids.add(q.id);
    if (!BRANCHES.some(([b]) => b === q.branch)) out.push(`${q.id}: unknown branch ${q.branch}`);
    if (!(q.k > 0)) out.push(`${q.id}: no k`);
    for (let n = 1; n <= q.max; n++) if (typeof q.text(n) !== 'string' || !q.text(n)) out.push(`${q.id}: no text for rank ${n}`);
  }
  for (const [b] of BRANCHES) {
    const list = PERKS.filter((q) => q.branch === b);
    if (list.filter((q) => !q.master).length !== 3 || list.filter((q) => q.master).length !== 1) out.push(`${b}: wants 3 perks and 1 mastery`);
  }
  return out;
}

// Начислить опыт. Возвращает, на сколько уровней игрок поднялся.
export function addXp(p, n) {
  let up = 0;
  if (!(n > 0) || p.level >= LEVEL_MAX) return 0;
  p.xp += n;
  while (p.level < LEVEL_MAX && p.xp >= xpFor(p.level)) { p.xp -= xpFor(p.level); p.level++; up++; }
  if (p.level >= LEVEL_MAX) p.xp = 0;
  return up;
}

// ---- тревога пояса
// Одно число 0..100 на пояс. Выстрел прибавляет shot × шум ствола × (1 − тревога / 100): чем она выше, тем
// меньше добавляет каждый следующий. Спадает сама, всегда, на fall в секунду. Уничтоженная машина, которая
// охотилась на игрока, снимает kill: кто убивает немногими выстрелами, у того тревога не растёт; кто тратит
// много — поднимает её (за тяжёлую машину класса t снимается в heavy[t] раз больше). Без этого отстреливаться было нельзя: выстрелы звали машины, машины требовали выстрелов.
// Пока с игроком дерётся тяжёлая машина (она не дальше nearR метров), тревога его пояса спадает в near раз
// быстрее: на такую уходит до сотни выстрелов, и без этого бой с ней сам поднимал бы пояс до отрядов.
// Ступени — по порогам steps: на каждой машин вокруг игрока больше (more — прибавка к пределу) и новые приходят
// чаще (faster — множитель паузы); со ступени squadAt к игроку раз в squadEvery секунд приходит отряд.
// boss — во сколько раз тише пояс, чей директор побеждён.
export const ALARM = {
  shot: 3, fall: 0.55, kill: 8, heavy: [1, 4, 6, 8], near: 4, nearR: 45, steps: [20, 50, 80], more: [0, 2, 4, 6], faster: [1, 0.75, 0.55, 0.4],
  swarm: 0.3, squadAt: 2, squadEvery: [0, 0, 55, 35], squad: [0, 0, 2, 3], boss: 0.4, names: ['', 'ALERT', 'ALARM', 'HUNT'],
};
// Тревога после выстрела с шумом k (уже со всеми множителями).
export const alarmShot = (v, k) => Math.min(100, v + ALARM.shot * k * Math.max(0, 1 - v / 100));
export const alarmStep = (v) => { let s = 0; while (s < ALARM.steps.length && v >= ALARM.steps[s]) s++; return s; };
