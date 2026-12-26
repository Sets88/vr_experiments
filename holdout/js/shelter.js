import { toWorldX, toWorldZ } from './citygen.js';
import { floorY, WALL_EXT } from './consts.js';

// Убежище: какие у помещения проёмы, годится ли оно, что нужно построить и когда оно безопасно. Чистый модуль —
// проверяется в node.
//
// Убежищем становится помещение, которое игрок объявил своим. Четыре шага: зачистить (внутри нет машин),
// закрыть щитом каждое окно и балконную дверь, поставить засов на входную дверь, устроить кровать. Готово —
// SAFE: сквозь щиты машины не видят, в убежище спят, после гибели в нём просыпаются.

export const SH = {
  maxOpen: 8,          // больше окон — не убежище
  reach: 3.2,          // с такого расстояния проект встаёт в проём
  trap: { uses: 3, dmg: 24, stun: 3, r: 0.5 },      // ловушка: держит столько машин, ранит и на столько секунд останавливает
  // электрическая: бьёт всё, что прошло в r метрах (не только наступило), броня не спасает (pen), и замыкает —
  // машина стоит stun секунд; держит больше, cd — между разрядами
  shock: { uses: 5, dmg: 30, pen: 4, stun: 4, r: 1.3, cd: 1.5 },
  grid: 0.25,          // сетка пола для станков и ящиков
  crate: 40,           // клеток в ящике
  bench: 2.6,          // станок работает, пока игрок не дальше
  collect: [6, 3],     // сборщик воды: бутылка раз в столько часов, не больше стольких
  repair: 30,          // удар молотка по повреждённому возвращает столько прочности
  pry: 3, pryGap: 3, prySp: 3.5,      // лом разбирает своё за столько ударов, не дольше pryGap с между ними; в шлеме — замахом, конец быстрее prySp м/с
  lampR: 6,            // лампа светит на столько метров
  homes: Infinity,     // сколько убежищ можно держать разом: сколько угодно (было 4); переход между ними — на карте
};

// Что строят. cost — материалы; hits — ударов молотка; hp и cls — прочность и класс (у того, что ломают машины);
// where: 'opening' — в окно, 'door' — на входную дверь, 'floor' — на пол убежища, 'balcony' — под открытым
// небом, 'ground' — на любой пол и землю, хоть посреди улицы (убежище для этого не нужно); size — [ширина,
// высота, глубина] для того, что стоит на полу. hits: 0 — молоток не нужен.
export const BUILD = {
  shield: { name: 'Window shield', cost: { wood: 3, nails: 5 }, hits: 3, hp: 60, cls: 0, where: 'opening', about: 'Boards over a window or a balcony door. Machines do not see through it. The room goes dark.' },
  door: { name: 'Door bar', cost: { wood: 4, nails: 6, iron: 2 }, hits: 4, hp: 90, cls: 0, where: 'door', about: 'Braces and a bar on the entrance door. Shut, it holds until a machine breaks it down.' },
  bed: { name: 'Bed', cost: { wood: 4, cloth: 4, nails: 4 }, hits: 3, where: 'floor', size: [0.9, 0.36, 1.9], about: 'Sleep through the night: health, energy, a saved game. A bed that is already in the room only needs 2 cloth — aim at it.' },
  crate: { name: 'Supply crate', cost: { wood: 4, nails: 6 }, hits: 3, where: 'floor', size: [0.8, 0.5, 0.5], about: 'Forty more cells that stay home. Benches take materials from crates as well as from the bag.' },
  bench: { name: 'Workbench', cost: { wood: 6, nails: 8, iron: 2 }, hits: 5, where: 'floor', size: [1.4, 0.9, 0.6], about: 'Knives, bats, bows and arrows, tools — and repair of what wore out.' },
  stove: { name: 'Stove', cost: { iron: 4, brick: 2 }, hits: 4, where: 'floor', size: [0.6, 0.8, 0.6], about: 'Boils dirty water and cooks. Burns a piece of wood each time.' },
  lamp: { name: 'Lamp', cost: { glass: 1, cloth: 1, tape: 1 }, hits: 1, where: 'floor', size: [0.2, 0.32, 0.2], about: 'Light for a boarded-up room. Nobody outside sees it through the shields.' },
  collector: { name: 'Rain collector', cost: { plastic: 2, wood: 2, cloth: 1 }, hits: 2, where: 'balcony', size: [0.6, 0.7, 0.6], about: 'Stands on the balcony and fills with dirty water: a bottle every six hours.' },
};
BUILD.trap = { name: 'Spike trap', cost: { wood: 2, nails: 6 }, hits: 0, where: 'ground', size: [0.7, 0.07, 0.7], about: 'Boards with nails driven through, laid on any floor or ground — a doorway, a stair, the street. A machine that steps on it is hurt and stalls for three seconds: time for two good blows. Holds three machines. No shelter and no hammer needed.' };
BUILD.shock = { name: 'Shock trap', bp: 'shock', cost: { wire: 4, electronics: 2, iron: 2, sheet: 1 }, hits: 0, where: 'ground', size: [0.6, 0.08, 0.6], about: 'A charged plate with a coil, laid on any floor or ground. Every machine that walks over it or passes within a step and a half is hit by a discharge — armour does not help — and shorts out for four seconds. Holds five discharges.' };
// Стадия 8: подрывное (правила — sapper.js). where: 'stick' — на любую поверхность или машину, 'wire' — между двух стен.
BUILD.charge = { name: 'Remote charge', bp: 'charge', cost: { powder: 3, primer: 1, electronics: 1, tape: 1 }, hits: 0, where: 'stick', size: [0.26, 0.1, 0.2], about: 'Sticks to a wall, a door, a car — or to a machine that has not noticed you. The detonator (WHEEL, or T) sets off every charge within 120 metres. Class 3. Blows locks and safes open, and spoils a third of what a safe holds.' };
BUILD.mine = { name: 'Pressure mine', bp: 'mine', cost: { powder: 2, primer: 1, sheet: 1, spring: 1 }, hits: 0, where: 'ground', size: [0.4, 0.09, 0.4], about: 'Goes off under the machine that steps on it. Class 2. What survives, limps at half speed. You do not set it off — but the blast does not know you.' };
BUILD.wire = { name: 'Tripwire', cost: { powder: 1, primer: 1, wire: 2, nails: 4 }, hits: 0, where: 'wire', size: [0.1, 0.3, 0.1], about: 'A wire between two walls no more than four metres apart: a doorway, a stairwell, an arch. The first machine through sets off a can of nails. Class 1.' };
BUILD.emp = { name: 'EMP plate', bp: 'emp', cost: { electronics: 3, wire: 3, sheet: 1 }, hits: 0, where: 'ground', size: [0.6, 0.1, 0.6], about: 'No harm, only silence: every machine within four metres stands dead for five seconds, whatever its armour. Holds two pulses. Put a charge next to it.' };
BUILD.decoy = { name: 'Decoy', cost: { electronics: 1, plastic: 1, tape: 1 }, hits: 0, where: 'ground', size: [0.2, 0.22, 0.2], about: 'Six seconds after you set it down it starts to chirp, for forty seconds. Machines within 24 metres come to look. Leave — or wait with the detonator.' };
// Турели (правила — turret.js).
BUILD.turret = { name: 'Machine-gun turret', bp: 'turret', cost: { iron: 8, gunparts: 3, electronics: 3, spring: 2 }, hits: 0, where: 'ground', size: [0.7, 1, 0.7], about: 'Shoots at whatever machine it sees within 26 metres. Takes 9 mm and rifle rounds out of the bag — their class is its class. Loud: machines come for it, not for you. Two in the field, two in a shelter.' };
BUILD.arc = { name: 'Arc turret', bp: 'arc', cost: { iron: 6, electronics: 5, wire: 6 }, hits: 0, where: 'ground', size: [0.6, 1.1, 0.6], about: 'A coil on a post. Every two seconds and a half it strikes three machines within five metres and stalls them — armour does not help. Runs on battery packs from the workbench. Best behind a door.' };
// Ставится где угодно, без убежища и молотка.
export const isFree = (k) => ['ground', 'stick', 'wire'].includes(BUILD[k].where);
// Район 1: наковальня и пресс — станки второй ступени; листовая сталь поверх готового щита или засова.
BUILD.anvil = { name: 'Anvil', cost: { iron: 8, wood: 2 }, hits: 5, where: 'floor', size: [0.7, 0.8, 0.4], about: 'Sheet metal, machetes, steel blades, sledgehammers and tungsten cleavers, and everything bolted onto a gun: suppressors, scopes, magazines.' };
BUILD.press = { name: 'Ammo press', cost: { iron: 6, spring: 2, screws: 6, gunparts: 1 }, hits: 5, where: 'floor', size: [0.6, 1.05, 0.5], about: 'Rounds out of casings, lead, powder and primers. Casings fall into your pocket as you shoot.' };
// Разборочный станок: правила — breaker.js.
BUILD.breaker = { name: 'Breaker', cost: { iron: 6, wood: 2, spring: 2, screws: 6 }, hits: 4, where: 'floor', size: [0.8, 1.1, 0.5], about: 'Two toothed rollers and a crank. Takes weapons, armour, tools, rounds and grenades apart into what they were made of — about half of it comes back. Firearms give parts, iron and a spring.' };
BUILD.plate = { name: 'Steel plating', lvl: 1, cost: { sheet: 2, screws: 4 }, hits: 0, where: 'plate', about: 'Sheet metal over a finished window shield or door bar: class 1 and two and a half times the strength. Machines of the Old market go through bare boards five times faster.' };
// Стадия 6: обшивка дальних районов — поверх стальной; в районе z передовое убежище считается безопасным, только
// когда каждый щит и засов обшиты не слабее класса z − 1 (needCls).
BUILD.plate2 = { name: 'Reinforced plating', lvl: 2, cost: { sheet: 3, screws: 6, iron: 4 }, hits: 0, where: 'plate', about: 'Braced plate over steel plating: class 2, four times the strength of boards. A shelter on the Glass mile is no shelter until every shield and the door carry steel; in Foundry row — this.' };
BUILD.plate3 = { name: 'Armour plating', lvl: 3, cost: { tungsten: 2, sheet: 2, screws: 6 }, hits: 0, where: 'plate', about: 'Tungsten-faced plate over reinforced plating: class 3, six times the strength of boards. The hulks of Foundry row go through anything less.' };
// Стадия 5: радио. Строится, когда Tomas научил (флаг 'radio' в npc.js): слышно выживших издалека, просьбы — задания
// без визита, предупреждения о колонне машин.
BUILD.radio = { name: 'Radio set', cost: { electronics: 2, wire: 3, plastic: 1, tape: 1 }, hits: 2, where: 'floor', size: [0.5, 0.36, 0.3], need: 'radio', about: 'A receiver on a battery. You hear survivors from across the district, their requests, and warnings of machine convoys. Grip it or press F to tune in.' };
// Обшивка по ступеням: st.m — сколько слоёв (1 — сталь, 2 — усиленная, 3 — броня).
export const PLATES = [null, { k: 'plate', hp: 2.5, cls: 1 }, { k: 'plate2', hp: 4, cls: 2 }, { k: 'plate3', hp: 6, cls: 3 }];
export const PLATE = PLATES[1];
// Прочность и класс постройки с учётом обшивки (st.m).
export const hpMax = (st) => (BUILD[st.k].hp || 0) * (st.m ? PLATES[st.m].hp : 1);
export const clsOf = (st) => (st.m ? PLATES[st.m].cls : BUILD[st.k].cls || 0);
// Какой класс щитов и засова нужен убежищу в районе zone, чтобы оно было безопасным.
export const needCls = (zone) => Math.max(0, (zone || 0) - 1);
export const MEND = { cloth: 2 };      // застелить кровать, которая уже стоит в помещении

// Урон машины по щиту или двери: каждый класс машины сверх класса щита — впятеро (то же правило, что у брони).
export const structDamage = (dmg, robotCls, shieldCls) => dmg * 5 ** Math.max(0, robotCls - shieldCls);

// Проёмы помещения в мире: окна, балконная дверь, витрина. Щит стоит в толще стены у внутренней её грани:
// box — его коробка [x0, x1, y0, y1, z0, z1]; nx, nz — куда смотрит стена наружу.
export function openings(plan, unit) {
  const b = plan.b, fy = floorY(unit.f), out = [];
  for (const w of unit.wins) {
    if (w.kind === 'sdoor') continue;
    const a = w.p - w.w / 2, c = w.p + w.w / 2, d0 = w.c - w.out * (WALL_EXT - 0.07), d1 = w.c - w.out * (WALL_EXT - 0.01);
    const ua = w.ax === 'u' ? a : d0, ub = w.ax === 'u' ? c : d1, va = w.ax === 'u' ? d0 : a, vb = w.ax === 'u' ? d1 : c;
    const xa = toWorldX(b, ua, va), xb = toWorldX(b, ub, vb), za = toWorldZ(b, ua, va), zb = toWorldZ(b, ub, vb);
    const nu = w.ax === 'u' ? 0 : w.out, nv = w.ax === 'u' ? w.out : 0;
    out.push({
      id: `w${w.gi}`, gi: w.gi, kind: w.kind, w: w.w, h: w.y1 - w.y0,
      x: (xa + xb) / 2, y: fy + (w.y0 + w.y1) / 2, z: (za + zb) / 2,
      nx: Math.round(toWorldX(b, nu, nv) - toWorldX(b, 0, 0)), nz: Math.round(toWorldZ(b, nu, nv) - toWorldZ(b, 0, 0)),
      box: [Math.min(xa, xb), Math.max(xa, xb), fy + w.y0, fy + w.y1, Math.min(za, zb), Math.max(za, zb)],
    });
  }
  return out;
}

// Годится ли помещение: { ok, why } — why: 'shop' | 'burnt' | 'open' | 'entry' | ''.
export function verdict(unit) {
  if (unit.kind === 'shop') return { ok: false, why: 'shop' };
  if (unit.haven) return { ok: false, why: 'haven' };      // здесь живёт выживший (npc.js)
  if (unit.state === 'burnt') return { ok: false, why: 'burnt' };
  const wins = unit.wins.filter((w) => w.kind !== 'sdoor').length, entries = unit.doors.filter((d) => d.kind === 'entry').length;
  if (wins > SH.maxOpen) return { ok: false, why: 'open' };
  if (entries < 1 || entries > 2) return { ok: false, why: 'entry' };
  return { ok: true, why: '' };
}
export const WHY = {
  shop: 'A shop front is too wide to board up.',
  burnt: 'Burnt out: no door left to bar.',
  open: 'Too many windows to close.',
  entry: 'It has no door of its own.',
  haven: 'Somebody already lives here.',
};

// Состояние убежища. o: { threats — машин внутри, open — проёмов всего, shields — закрыто щитами (готовыми),
// door — засов стоит и цел, bed; need — какой класс обшивки нужен (needCls), armoured — сколько щитов и засов
// обшиты не слабее }. Возвращает шаги и safe.
export function status(o) {
  const steps = [
    { id: 'clear', done: o.threats === 0, text: o.threats ? `Machines inside: ${o.threats}` : 'No machines inside' },
    { id: 'shields', done: o.shields >= o.open, text: `Windows closed: ${Math.min(o.shields, o.open)} / ${o.open}` },
    { id: 'door', done: !!o.door, text: o.door ? 'Door barred' : 'Door: needs a bar' },
    { id: 'bed', done: !!o.bed, text: o.bed ? 'Bed ready' : 'No bed' },
  ];
  if (o.need > 0) steps.splice(3, 0, { id: 'armour', done: (o.armoured || 0) >= o.open + 1, text: `${PLATE_NAMES[o.need]}: ${Math.min(o.armoured || 0, o.open + 1)} / ${o.open + 1}` });
  return { steps, safe: steps.every((s) => s.done) };
}
const PLATE_NAMES = ['', 'Steel on shields and door', 'Reinforced plate on shields and door', 'Armour plate on shields and door'];

// Сколько материалов нужно, чтобы довести помещение до SAFE: n окон, кровать новая или найденная.
// В районе zone к этому прибавляется обшивка всех щитов и засова до нужного класса.
export function safeCost(open, foundBed, zone = 0) {
  const need = {};
  const add = (c, k = 1) => { for (const [id, n] of Object.entries(c)) need[id] = (need[id] || 0) + n * k; };
  add(BUILD.shield.cost, open); add(BUILD.door.cost); add(foundBed ? MEND : BUILD.bed.cost);
  for (let l = 1; l <= needCls(zone); l++) add(BUILD[PLATES[l].k].cost, open + 1);
  return need;
}

// Хватает ли: have(id) → сколько есть. Возвращает список нехватки [[id, сколько не хватает]].
export function lacking(cost, have) {
  const out = [];
  for (const [id, n] of Object.entries(cost)) { const h = have(id); if (h < n) out.push([id, n - h]); }
  return out;
}
