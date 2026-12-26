import { rgbOf } from '../../engine/js/batch.js';
import { distToSegSq } from '../../engine/js/hit.js';
import { makeBody, moveBody, hits } from './physics.js';
import { B, SOLID, H, BOSS } from './blocks.js';
import { ITEMS, penMul } from './items.js';
import { MOB_MODELS } from './models.js';
import { FCFG } from './factory.js';
import { ALARM, perk } from './perks.js';
import { joint, shift } from './joint.js';

// Враги — машины заброшенного комплекса. Чем дальше пояс от места высадки, тем их больше, тем они крепче и тем
// толще их броня. У брони есть класс: патрон или удар с пробитием ниже класса наносит пятую часть урона за
// каждый недостающий класс (см. penMul).
//
// У машин покрупнее есть модули — отдельные части, по которым можно попасть и которые можно отстрелить:
//   gun    — орудие: без него машина этим стволом больше не стреляет; осталась без стволов — идёт врукопашную;
//   optics — оптика (голова): броня на класс тоньше, урон корпусу больше; без неё машина видит только вблизи
//            и стреляет мимо;
//   cell   — силовая ячейка, уязвимое место: броня её не прикрывает, урон корпусу самый большой, из неё бьёт
//            дуга, и машину на миг замыкает; выбитая ячейка надолго её обездвиживает и срезает здоровье;
//   servo  — привод ног: без него машина еле ходит.
// У модуля: hp — его собственная прочность, soft — на сколько классов броня на нём тоньше, body — какая доля
// урона по нему достаётся ещё и корпусу. Где модули стоят и как выглядят — в models.js.
// У мелких машин модулей нет: у них слабое место — оптика наверху корпуса.
//
// На поверхности машины появляются и днём, и ночью — но не у самой высадки (CFG_SPAWN.safe метров вокруг неё).
// Под землёй — только в темноте, куда не достаёт свет факелов.

// hp, dmg — на нулевом уровне; armor — класс брони в родном поясе; reach — дальность удара; cd — пауза между
// атаками; shots — орудия: { mod — модуль-ствол, dmg, speed, cd, range, color, g — тяжесть снаряда };
// keep — на каком расстоянии держится стрелок; drops — [предмет, сколько, вероятность].
// Узлы оружия (actuator, trigger_unit, recoil_damper, guide_servo — items.js GUN_KIT) падают только отсюда и редко:
// с обычной машины — 6–15%, с крупной (страж, шагоход) — 30%, с тяжёлых и директора — почти наверняка.
const GUN_MOD = { kind: 'gun', name: 'Gun', soft: 0, body: 0.35 };
const OPTICS = { id: 'optics', kind: 'optics', name: 'Optics', soft: 1, body: 1.6 };
const CELL = { id: 'cell', kind: 'cell', name: 'Power cell', soft: 9, body: 2.5 };
const PLATE = { kind: 'plate', name: 'Armor plate', hp: 420, soft: 1, body: 0 };
const HULL = { kind: 'hull', name: 'Exposed hull', hp: Infinity, soft: 2, body: 1.25 };
export const MOBS = {
  scav: { name: 'Scavenger drone', hp: 20, dmg: 5, speed: 5.5, r: 0.28, h: 0.36, reach: 1.2, cd: 1.2, fly: true, armor: 0, drops: [['scrap', 1, 0.75], ['actuator', 1, 0.1]] },
  // сборщик: не нападает — приходит к лентам завода, набивает кузов и уносит; убитый отдаёт всё, что стащил
  picker: { name: 'Picker', hp: 30, dmg: 0, speed: 5, r: 0.34, h: 0.55, reach: 0, cd: 9, armor: 0, thief: true, drops: [['scrap', 1, 0.8], ['actuator', 1, 0.1]] },
  crawler: { name: 'Scrap crawler', hp: 38, dmg: 8, speed: 4.4, r: 0.42, h: 0.6, reach: 1.5, cd: 1.1, armor: 0, drops: [['scrap', 2, 0.85], ['sheet_copper', 1, 0.25], ['actuator', 1, 0.15]] },
  sentry: { name: 'Sentry', hp: 60, dmg: 8, speed: 3.2, r: 0.4, h: 1.7, reach: 1.6, cd: 1.6, keep: 14, armor: 1,
    mods: [{ ...GUN_MOD, id: 'gun', hp: 24 }, { ...OPTICS, hp: 16 }, { ...CELL, hp: 22 }],
    shots: [{ mod: 'gun', dmg: 9, speed: 38, cd: 1.5, range: 34, color: 0xff5030, g: 0, size: 0.07 }],
    drops: [['scrap', 3, 1], ['round_lead', 3, 0.4], ['ingot_iron', 1, 0.3], ['trigger_unit', 1, 0.08]] },
  hound: { name: 'Hunter', hp: 46, dmg: 11, speed: 6.4, r: 0.4, h: 0.85, reach: 1.6, cd: 0.9, armor: 1,
    mods: [{ ...OPTICS, hp: 12 }, { ...CELL, hp: 18 }],
    drops: [['scrap', 2, 0.9], ['ingot_iron', 1, 0.2], ['trigger_unit', 1, 0.06]] },
  warden: { name: 'Warden', hp: 280, dmg: 18, speed: 2.6, r: 0.6, h: 2.3, reach: 2.2, cd: 2, keep: 12, armor: 1,
    mods: [{ ...GUN_MOD, id: 'cannon', name: 'Cannon', hp: 60 }, { ...GUN_MOD, id: 'gun', name: 'Autogun', hp: 40 }, { ...OPTICS, hp: 30 }, { ...CELL, hp: 45 },
      { id: 'servo', kind: 'servo', name: 'Leg drive', hp: 45, soft: 0, body: 0.5 }],
    shots: [{ mod: 'cannon', dmg: 16, speed: 30, cd: 2.6, range: 40, color: 0xffa030, g: 0, size: 0.14 },
      { mod: 'gun', dmg: 5, speed: 44, cd: 0.7, range: 30, color: 0xff5030, g: 0, size: 0.06 }],
    drops: [['scrap', 6, 1], ['ingot_steel', 1, 0.5], ['round_fmj', 6, 0.6], ['trigger_unit', 1, 0.3]] },
  // охранник бункера: в рост человека, с винтовкой. post — стоит на посту: без дела не бродит, а возвращается на
  // своё место и оглядывается; на поверхности не появляется — его ставит игра (game.js, bunkerTick)
  android: { name: 'Guard android', hp: 70, dmg: 10, speed: 3.6, r: 0.3, h: 1.8, reach: 1.5, cd: 1.3, keep: 6, armor: 1, post: true,
    mods: [{ ...GUN_MOD, id: 'gun', name: 'Rifle', hp: 26 }, { ...OPTICS, hp: 16 }, { ...CELL, hp: 22 }],
    shots: [{ mod: 'gun', dmg: 8, speed: 40, cd: 1.4, range: 30, color: 0xff5030, g: 0, size: 0.07 }],
    // добыча получше, чем с машин поверхности: патроны всегда, сталь часто, изредка плита брони
    drops: [['scrap', 3, 1], ['round_fmj', 8, 1], ['ingot_steel', 1, 0.6], ['bandage', 1, 0.4], ['plate_steel', 1, 0.2], ['trigger_unit', 1, 0.08]] },
  // Добытчик: копает и игрока не замечает, пока тот его не тронул (passive); тронули — дерётся буром и
  // поднимает машины вокруг. В кузове у него руда.
  miner: { name: 'Mining rig', hp: 150, dmg: 16, speed: 2.8, r: 0.5, h: 0.95, reach: 1.9, cd: 1.5, armor: 0, passive: true,
    drops: [['ore_iron', 5, 1], ['coal', 4, 0.8], ['ore_copper', 4, 0.6], ['scrap', 3, 1], ['gear_iron', 1, 0.35]] },
  // Директор пояса — босс. Корпус держит всё (класс брони на один выше, чем у пояса), поэтому его разбирают по
  // частям: бронеплита (plate) принимает попадания на себя и корпусу ничего не передаёт, а когда её отбили,
  // под ней открытый корпус (hull) — без брони и с прибавкой к урону. Задняя плита прикрывает ячейку.
  // boss — не исчезает вдали и не отлетает от ударов; crush — ломает то, во что упирается; steady — попадание
  // в ячейку его не замыкает; sight — как далеко видит; cellBlow — доля здоровья за выбитую ячейку;
  // turn — как быстро поворачивается, рад/с (его можно обойти со спины); arc — на сколько радиан в сторону от
  // курса бьют его прямые орудия (миномёту всё равно, и он кладёт мины туда, где видел игрока в последний раз).
  // У орудий: boom — радиус, в котором снаряд выносит блоки, blast — радиус урона, lob — бьёт навесом.
  // Порядок модулей обязан совпадать с моделью (models.js).
  director: { name: 'Director', boss: true, crush: true, steady: true, hp: 6000, dmg: 34, speed: 1.7, turn: 0.45, arc: 1.1, r: 1.5, h: 5, reach: 4.4, cd: 2.8, keep: 20, armor: 2, sight: 85, cellBlow: 0.18,
    mods: [{ ...PLATE, id: 'plateL' }, { ...PLATE, id: 'plateR' }, { ...HULL, id: 'hullL' }, { ...HULL, id: 'hullR' }, { ...PLATE, id: 'plateB', name: 'Back plate' }, { ...CELL, hp: 360 },
      { ...GUN_MOD, id: 'cannonL', name: 'Cannon', hp: 320, soft: 1 }, { ...GUN_MOD, id: 'cannonR', name: 'Cannon', hp: 320, soft: 1 },
      { ...GUN_MOD, id: 'gunL', name: 'Autogun', hp: 200, soft: 1 }, { ...GUN_MOD, id: 'gunR', name: 'Autogun', hp: 200, soft: 1 },
      { ...GUN_MOD, id: 'mortar', name: 'Mortar', hp: 280, soft: 1 }, { ...OPTICS, hp: 520 },
      { id: 'servoL', kind: 'servo', name: 'Leg drive', hp: 300, soft: 1, body: 0.4 }, { id: 'servoR', kind: 'servo', name: 'Leg drive', hp: 300, soft: 1, body: 0.4 }],
    shots: [{ mod: 'cannonL', dmg: 30, speed: 24, cd: 5.5, range: 60, color: 0xffa030, g: 4, size: 0.3, boom: 2.2, blast: 4.2 },
      { mod: 'cannonR', dmg: 30, speed: 24, cd: 5.5, range: 60, color: 0xffa030, g: 4, size: 0.3, boom: 2.2, blast: 4.2 },
      { mod: 'gunL', dmg: 4, speed: 46, cd: 1, range: 40, color: 0xff5030, g: 0, size: 0.07 },
      { mod: 'gunR', dmg: 4, speed: 46, cd: 1, range: 40, color: 0xff5030, g: 0, size: 0.07 },
      { mod: 'mortar', dmg: 24, speed: 24, cd: 7, range: 34, color: 0xffd040, g: 16, size: 0.26, boom: 2.6, blast: 4.6, lob: true }],
    drops: [['scrap', 30, 1], ['ingot_steel', 12, 1], ['round_fmj', 40, 1], ['core_director', 1, 1], ['trigger_unit', 4, 1]] },
};

// ------------------------------------------------------------------ машины топей (пояс 2)
Object.assign(MOBS, {
  // плевун: держится поодаль и бьёт навесом; снаряд урона не наносит, а оставляет лужу кислоты (CLOUD.acid) —
  // она жжёт и разъедает броню, пока в ней стоишь
  spitter: { name: 'Spitter', hp: 55, dmg: 7, speed: 3.6, r: 0.42, h: 0.85, reach: 1.4, cd: 1.4, keep: 13, armor: 0,
    shots: [{ cloud: 'acid', dmg: 0, speed: 17, cd: 4.5, range: 30, color: 0xb8e020, g: 16, size: 0.16, lob: true }],
    drops: [['scrap', 2, 0.9], ['sulfur', 2, 0.6], ['sheet_tin', 1, 0.3], ['recoil_damper', 1, 0.1]] },
  // мошка: приходит роем (swarm — сколько их, от и до). Каждая слаба, но патронов на рой уходит много
  mite: { name: 'Swarm mite', hp: 9, dmg: 3, speed: 7, r: 0.16, h: 0.22, reach: 1.0, cd: 0.9, fly: true, armor: 0, swarm: [6, 9], drops: [['scrap', 1, 0.3], ['recoil_damper', 1, 0.02]] },
});

// ------------------------------------------------------------------ машины плато (пояс 3)
Object.assign(MOBS, {
  // стрелок: держится очень далеко и бьёт редко, но тяжело. Перед выстрелом wind секунд держит на игроке луч
  // прицела (beam): уйди за укрытие — или сбей прицел, без него он слеп. У орудия wind — своё время замаха.
  sniper: { name: 'Marksman', hp: 70, dmg: 8, speed: 3.4, r: 0.36, h: 1.9, reach: 1.5, cd: 1.6, keep: 34, armor: 1, sight: 70,
    mods: [{ ...GUN_MOD, id: 'gun', name: 'Long gun', hp: 30 }, { ...OPTICS, name: 'Scope', hp: 14, body: 2.2 }, { ...CELL, hp: 22 }],
    shots: [{ mod: 'gun', dmg: 16, speed: 150, cd: 5.5, range: 66, color: 0xff3030, g: 0, size: 0.09, wind: 1.7, beam: true }],
    drops: [['scrap', 3, 1], ['lens', 1, 0.5], ['round_ap', 4, 0.6], ['ingot_steel', 1, 0.4], ['guide_servo', 1, 0.1]] },
  // шагоход: высокая двуногая платформа с двумя пушками и автоматом под брюхом; у каждой ноги свой привод
  strider: { name: 'Strider', hp: 520, dmg: 22, speed: 2.9, turn: 1.4, r: 0.75, h: 3.1, reach: 2.6, cd: 2.2, keep: 15, armor: 1, sight: 50, steady: true,
    mods: [{ ...GUN_MOD, id: 'cannonL', name: 'Cannon', hp: 80 }, { ...GUN_MOD, id: 'cannonR', name: 'Cannon', hp: 80 }, { ...GUN_MOD, id: 'gun', name: 'Autogun', hp: 55 },
      { ...OPTICS, hp: 40 }, { ...CELL, hp: 70 },
      { id: 'servoL', kind: 'servo', name: 'Leg drive', hp: 70, soft: 0, body: 0.5 }, { id: 'servoR', kind: 'servo', name: 'Leg drive', hp: 70, soft: 0, body: 0.5 }],
    shots: [{ mod: 'cannonL', dmg: 15, speed: 32, cd: 3.4, range: 46, color: 0xffa030, g: 0, size: 0.15 }, { mod: 'cannonR', dmg: 15, speed: 32, cd: 3.4, range: 46, color: 0xffa030, g: 0, size: 0.15 },
      { mod: 'gun', dmg: 4, speed: 44, cd: 0.9, range: 34, color: 0xff5030, g: 0, size: 0.06 }],
    drops: [['scrap', 8, 1], ['ingot_steel', 3, 1], ['round_ap', 10, 0.8], ['gun_blank', 1, 0.3], ['powercell', 1, 0.3], ['guide_servo', 1, 0.3]] },
});

// ------------------------------------------------------------------ тяжёлые машины
//
// Крупные, с большим запасом здоровья и со способностью, которой нет у остальных. heavy — класс (1..3): чем
// выше, тем машина сильнее и тем реже приходит (HEAVY ниже). Попадание в ячейку их не замыкает (steady),
// удары не отбрасывают, поворачиваются они медленно (turn) — можно зайти со спины; ломают то, во что упёрлись
// (crush): за ними остаётся просека. Каждая способность держится на своём модуле: отстрелил его — способности больше нет.
//
// abil — способности: { kind, mod — модуль, на котором она держится, cd — пауза, wind — сколько секунд машина
// готовится у всех на виду, range — с какого расстояния до игрока начинает }:
//   quake  — удар в землю: всех, кто стоит на земле ближе r, бьёт (dmg у самой машины, к краю слабее) и
//            отбрасывает (knock — скорость в сторону, up — вверх); кто в этот миг в воздухе — тому ничего;
//   summon — выпускает машину вида id, пока своих вокруг меньше max;
//   call   — вызывает подмогу: n машин пояса идут к игроку, тревога пояса растёт на heat;
//   emp    — импульс: в радиусе r на time секунд гаснут карта и всё, что питается от котла.
// Дым и газ — это орудия (shots) с начинкой cloud: снаряд ничего не ломает, а оставляет облако (CLOUD);
// feed — модуль, без которого орудию нечем стрелять (баллон). thermal — машина видит сквозь дым.
const AUX = { soft: 1, body: 0.3 };
// Оптика тяжёлых машин держит 5–7 точных выстрелов из оружия своего пояса (Пустоши и Топи — карабин, Плато —
// винтовка; прочность растёт с уровнем машины), у директора — около четырнадцати: ослепить их можно, но не
// двумя выстрелами. Раньше было 50–110 (у директора 240).
const AUTOGUN = { dmg: 5, speed: 44, cd: 0.8, range: 34, color: 0xff5030, g: 0, size: 0.06 };
Object.assign(MOBS, {
  bulwark: { name: 'Bulwark', heavy: 1, crush: true, steady: true, hp: 900, dmg: 26, speed: 2.3, turn: 1.1, r: 1.0, h: 3.0, reach: 3, cd: 2.4, armor: 1, sight: 44,
    mods: [{ ...AUX, id: 'hammer', kind: 'quake', name: 'Pile driver', hp: 130 }, { ...GUN_MOD, id: 'cannon', name: 'Cannon', hp: 110 }, { ...OPTICS, hp: 200 }, { ...CELL, hp: 90 },
      { id: 'servo', kind: 'servo', name: 'Leg drive', hp: 100, soft: 0, body: 0.5 }],
    shots: [{ mod: 'cannon', dmg: 18, speed: 30, cd: 3, range: 44, color: 0xffa030, g: 0, size: 0.16 }],
    abil: [{ kind: 'quake', mod: 'hammer', cd: 7, wind: 1.2, range: 7.5, r: 9, dmg: 24, knock: 12, up: 6 }],
    drops: [['scrap', 12, 1], ['ingot_steel', 4, 1], ['gear_iron', 2, 0.7], ['round_fmj', 12, 0.8], ['plate_steel', 1, 0.5], ['trigger_unit', 1, 0.6]] },
  shroud: { name: 'Shroud', heavy: 1, crush: true, steady: true, thermal: true, hp: 700, dmg: 20, speed: 3.1, turn: 1.6, r: 0.8, h: 2.9, reach: 2.6, cd: 2, keep: 16, armor: 1, sight: 44,
    mods: [{ ...GUN_MOD, id: 'launcher', name: 'Smoke launcher', hp: 80 }, { ...GUN_MOD, id: 'gunL', name: 'Autogun', hp: 70 }, { ...GUN_MOD, id: 'gunR', name: 'Autogun', hp: 70 },
      { ...OPTICS, name: 'Thermal optics', hp: 185 }, { ...CELL, hp: 80 }, { id: 'servo', kind: 'servo', name: 'Leg drive', hp: 90, soft: 0, body: 0.5 }],
    shots: [{ mod: 'launcher', cloud: 'smoke', dmg: 0, speed: 20, cd: 11, range: 46, color: 0xc8ccd0, g: 16, size: 0.2, lob: true },
      { ...AUTOGUN, mod: 'gunL' }, { ...AUTOGUN, mod: 'gunR' }],
    drops: [['scrap', 10, 1], ['ingot_steel', 3, 1], ['round_fmj', 16, 1], ['lens', 1, 0.4], ['charcoal', 6, 0.8], ['trigger_unit', 1, 0.6]] },
  carrier: { name: 'Carrier', heavy: 2, crush: true, steady: true, hp: 1400, dmg: 24, speed: 1.9, turn: 0.9, r: 1.2, h: 2.9, reach: 3, cd: 2.6, keep: 20, armor: 1, sight: 48,
    mods: [{ ...AUX, id: 'bay', kind: 'bay', name: 'Drone bay', hp: 170, body: 0.4 }, { ...GUN_MOD, id: 'gun', name: 'Autogun', hp: 90 }, { ...OPTICS, hp: 150 }, { ...CELL, hp: 120 },
      { id: 'servo', kind: 'servo', name: 'Leg drive', hp: 130, soft: 0, body: 0.5 }],
    shots: [{ ...AUTOGUN, mod: 'gun', dmg: 6, cd: 0.6, range: 36 }],
    abil: [{ kind: 'summon', mod: 'bay', cd: 8, wind: 1, range: 60, id: 'scav', max: 4 }],
    drops: [['scrap', 16, 1], ['ingot_steel', 6, 1], ['gear_iron', 3, 0.8], ['powercell', 1, 0.6], ['round_fmj', 20, 1], ['trigger_unit', 2, 0.8]] },
  fumigator: { name: 'Fumigator', heavy: 2, crush: true, steady: true, hp: 1200, dmg: 22, speed: 2.6, turn: 1.3, r: 0.9, h: 2.6, reach: 2.8, cd: 2.2, keep: 14, armor: 1, sight: 44,
    mods: [{ ...GUN_MOD, id: 'launcher', name: 'Gas launcher', hp: 90 }, { id: 'tank', kind: 'tank', name: 'Gas tank', hp: 110, soft: 1, body: 0.6 }, { ...GUN_MOD, id: 'gun', name: 'Autogun', hp: 80 },
      { ...OPTICS, hp: 140 }, { ...CELL, hp: 100 }, { id: 'servo', kind: 'servo', name: 'Leg drive', hp: 110, soft: 0, body: 0.5 }],
    shots: [{ mod: 'launcher', feed: 'tank', cloud: 'gas', dmg: 0, speed: 20, cd: 8, range: 40, color: 0x90ff50, g: 16, size: 0.2, lob: true }, { ...AUTOGUN, mod: 'gun' }],
    drops: [['scrap', 14, 1], ['ingot_steel', 5, 1], ['sulfur', 6, 1], ['niter', 4, 0.7], ['round_fmj', 16, 1], ['recoil_damper', 2, 1]] },
  pulsar: { name: 'Pulsar', heavy: 3, crush: true, steady: true, hp: 2200, dmg: 26, speed: 2.2, turn: 1.0, r: 0.9, h: 3.4, reach: 2.8, cd: 2.4, keep: 22, armor: 1, sight: 52,
    mods: [{ ...AUX, id: 'emitter', kind: 'emitter', name: 'EMP emitter', hp: 180 }, { ...GUN_MOD, id: 'cannon', name: 'Cannon', hp: 160 }, { ...GUN_MOD, id: 'gun', name: 'Autogun', hp: 110 },
      { ...OPTICS, hp: 160 }, { ...CELL, hp: 160 }, { id: 'servo', kind: 'servo', name: 'Leg drive', hp: 170, soft: 0, body: 0.5 }],
    shots: [{ mod: 'cannon', dmg: 22, speed: 26, cd: 4.5, range: 54, color: 0xffa030, g: 4, size: 0.26, boom: 1.6, blast: 3.4 }, { ...AUTOGUN, mod: 'gun' }],
    abil: [{ kind: 'emp', mod: 'emitter', cd: 16, wind: 2.2, range: 38, r: 42, time: 12 }],
    drops: [['scrap', 20, 1], ['ingot_steel', 8, 1], ['powercell', 2, 1], ['lens', 1, 0.8], ['round_fmj', 30, 1], ['guide_servo', 1, 0.8]] },
  colossus: { name: 'Colossus', heavy: 3, crush: true, steady: true, hp: 2800, dmg: 30, speed: 1.8, turn: 0.7, r: 1.3, h: 4.2, reach: 3.6, cd: 2.6, armor: 1, sight: 56,
    mods: [{ ...AUX, id: 'hammer', kind: 'quake', name: 'Pile driver', hp: 240 }, { ...GUN_MOD, id: 'cannon', name: 'Cannon', hp: 200 }, { ...GUN_MOD, id: 'mortar', name: 'Mortar', hp: 170 },
      { ...AUX, id: 'uplink', kind: 'uplink', name: 'Uplink', hp: 120, body: 0.2 }, { ...OPTICS, hp: 180 }, { ...CELL, hp: 200 },
      { id: 'servoL', kind: 'servo', name: 'Leg drive', hp: 180, soft: 0, body: 0.4 }, { id: 'servoR', kind: 'servo', name: 'Leg drive', hp: 180, soft: 0, body: 0.4 }],
    shots: [{ mod: 'cannon', dmg: 24, speed: 26, cd: 5, range: 56, color: 0xffa030, g: 4, size: 0.28, boom: 1.8, blast: 3.6 },
      { mod: 'mortar', dmg: 20, speed: 22, cd: 8, range: 36, color: 0xffd040, g: 16, size: 0.24, boom: 2.2, blast: 4, lob: true }],
    abil: [{ kind: 'quake', mod: 'hammer', cd: 8, wind: 1.3, range: 9, r: 11, dmg: 30, knock: 14, up: 6.5 }, { kind: 'call', mod: 'uplink', cd: 45, wind: 3.5, range: 60, n: 3, heat: 12 }],
    drops: [['scrap', 24, 1], ['ingot_steel', 10, 1], ['plate_steel', 2, 1], ['powercell', 1, 0.8], ['gun_blank', 1, 0.6], ['round_fmj', 40, 1], ['guide_servo', 2, 1]] },
});

// Когда приходят тяжёлые машины. every — средняя пауза между приходами по поясам, с (0 — не приходят вовсе);
// tiers — веса классов по поясам: чем класс выше, тем реже, но с каждым поясом сильные приходят чаще;
// pair — вероятность, что придут двое; max — сколько их одновременно вокруг игрока; near, far — на каком
// расстоянии от игрока они появляются. Пока пояс поднят по тревоге, игроку и так тяжело: их часы идут в alarm
// раз медленнее (приходят в разгар тревоги очень редко), а после тревоги ещё calm секунд никто не приходит.
export const HEAVY = {
  every: [0, 600, 300, 220, 160, 120],
  tiers: [[0, 0, 0], [1, 0.25, 0.05], [1, 0.5, 0.15], [1, 0.8, 0.35], [1, 1, 0.6], [1, 1.2, 1]],
  pair: [0, 0, 0.2, 0.3, 0.4, 0.5],
  max: [0, 1, 2, 3, 3, 4],
  alarm: 0.15, calm: 45, near: 36, far: 52,
};
// Какой доли здоровья корпусу не хватает до MOD_FX.wreck, если выбить все узлы машины вида d ровно в ноль:
// { k — эта доля (0 — и так хватает), sum — прочность всех узлов }. Считается один раз на вид.
// Урон узлу достаётся и корпусу (доля body); выбитая ячейка и лопнувший баллон срезают своё.
export function wreckOf(d) {
  if (d._wreck) return d._wreck;
  let pass = 0, sum = 0;
  for (const q of d.mods || []) {
    if (q.kind === 'plate' || q.kind === 'hull') continue;
    sum += q.hp;
    pass += q.hp * q.body + (q.kind === 'cell' ? d.hp * (d.cellBlow ?? MOD_FX.cellBlow) : q.kind === 'tank' ? d.hp * TANK_BLOW : 0);
  }
  return (d._wreck = { k: d.boss || !sum ? 0 : Math.max(0, MOD_FX.wreck - pass / d.hp), sum });
}
export const HEAVY_IDS = [1, 2, 3].map((t) => Object.keys(MOBS).filter((id) => MOBS[id].heavy === t));
// Доля появлений каждого класса в поясе belt.
export const heavyOdds = (belt) => { const w = HEAVY.tiers[Math.min(belt, HEAVY.tiers.length - 1)], s = w[0] + w[1] + w[2]; return s ? w.map((v) => v / s) : [0, 0, 0]; };

// Облака: r — радиус, life — сколько секунд висит. Дым слепит: в нём не видно дальше нескольких шагов, и
// машины без тепловой оптики стреляют в него наугад (aim — их разброс). Газ жжёт: dps единиц здоровья в
// секунду мимо брони, пока стоишь в нём.
export const CLOUD = {
  smoke: { r: 7, life: 16, aim: 0.11, color: 0xb8bcc0 },
  gas: { r: 5.5, life: 13, dps: 7, color: 0x7fd040 },
  // лужа кислоты (ground — лежит на земле, а не висит): dps здоровья и wear прочности брони в секунду тому,
  // кто в ней стоит
  acid: { r: 2.8, life: 10, dps: 5, wear: 8, color: 0xb0d820, ground: true },
};
// Выбитый баллон травителя срезает ему эту долю здоровья и травит всё вокруг него самого.
const TANK_BLOW = 0.25;

// Что бывает, когда модуль выбит.
export const MOD_FX = {
  cellHit: 0.35,       // на столько секунд машину замыкает попадание в ячейку
  nick: 0.22,          // столько секунд по узлу, в который попали, бегает искра
  cellStun: 3.2,       // …и на столько — её гибель
  cellBlow: 0.35,      // выбитая ячейка срезает эту долю полного здоровья
  cellSlow: 0.65,      // и после неё машина ходит медленнее
  servoSlow: 0.35,     // скорость без привода ног
  blindSight: 9,       // без оптики машина видит только на столько метров
  blindAim: 0.16,      // и стреляет с таким разбросом, рад
  aim: 0.028,          // разброс исправного орудия, рад: издалека часть выстрелов идёт мимо
  // Разобранная машина добита: когда выбиты все узлы (орудия, оптика, ячейка, приводы, навесное), корпус потерял
  // не меньше этой доли здоровья — остаётся чуть-чуть или ничего, как повезёт с уроном. Чего для этого не
  // хватает (см. wreckOf), делится между узлами по их прочности: каждый выбитый срезает корпусу свою часть.
  // Директора не касается: у него броневые листы и свой бой.
  wreck: 0.96,
};
const MOD_COLOR = { gun: '#ffffff', optics: '#ff9a4d', cell: '#7fe6ff', servo: '#ffd24a', plate: '#c8d2dc', hull: '#ff7a5a', quake: '#d9a0ff', bay: '#d9a0ff', uplink: '#d9a0ff', emitter: '#d9a0ff', tank: '#a8ff70' };

// Кто где водится: [вид, вес]. Дальше первого пояса — те же, но с бронёй классом выше.
const SURFACE = [
  [['scav', 3], ['crawler', 2]],
  [['sentry', 4], ['hound', 3], ['scav', 2], ['warden', 0.5]],
  // топи: к прежним прибавляются плевуны и рои
  [['sentry', 3], ['hound', 2.5], ['spitter', 3], ['mite', 1.2], ['warden', 0.7]],
  // плато: стрелки издалека и шагоходы; плевунов нет
  [['sentry', 2.5], ['hound', 2.5], ['sniper', 2.2], ['strider', 0.8], ['warden', 0.5], ['mite', 0.5]],
];
// под землёй: с топей в пещерах есть и плевуны, и рои
const CAVES = [[['crawler', 3], ['scav', 2]], [['crawler', 3], ['scav', 2]], [['crawler', 3], ['scav', 2], ['spitter', 1.5], ['mite', 0.8]],
  [['crawler', 3], ['scav', 2], ['hound', 1.5], ['mite', 0.6]]];

// Сколько машин одновременно вокруг игрока и как часто появляется новая — по поясам.
// Где появляется новая машина: ring — кольцо вокруг игрока на поверхности, м (дальше, чем машина без тревоги
// видит, — 26 м: она не возникает рядом, а приходит издалека); cave — под землёй, где обзор закрыт породой;
// open — ближе этого машина не появляется там, откуда видно игрока (дальше — можно: там уже дымка);
// roam — доля отрезков, на которых праздная машина бредёт в сторону игрока, а не куда попало.
// Сломанные радиостанции пояса (Game.towerCalm) убавляют машин ещё — и предел, и частоту — независимо от зачистки.
// calm — на какую долю реже обычные машины в зачищенном поясе (остановлены все его заводы и побеждён директор):
// их предел вокруг игрока ниже, а новые приходят реже; см. Game.spawnK.
// rest — зачищенный до конца пояс (все заводы машин остановлены, директор побеждён): вокруг игрока не больше
// rest.max обычных машин, новая приходит раз в rest.every секунд, тяжёлые — в rest.heavy раз реже, патрули не ходят.
export const CFG_SPAWN = { safe: 70, max: [3, 4, 6, 7, 8, 9], every: [7, 6.5, 5, 4, 3.4, 2.8], ring: [36, 56], cave: [24, 44], open: 50, roam: 0.45, calm: 0.5,
  rest: { max: 1, every: 180, heavy: 4 } };
const GUARD_MIN = 14;      // ближе к игроку охрана ретранслятора, подмога и отряды не появляются
// Сборщики: приходят, пока по лентам рядом с игроком что-то едет, — и в безопасную зону высадки тоже.
// Добытчики: chance — доля появлений на поверхности, max — сколько их вокруг игрока, wake — на сколько метров
// вокруг тронутого добытчика просыпаются машины.
export const MINER = { chance: 0.15, max: 2, wake: 22 };
// Патруль: ведущий с антенной и ведомые (team) ходят по кругу радиуса r. Увидев игрока, ведущий call секунд
// вызывает подмогу: тревога пояса растёт на heat, к игроку идут backup машин. Убитый или ослеплённый ведущий
// (выбита оптика) вызвать не может. belt — с какого пояса патрули ходят, chance — доля появлений, gap — не чаще
// чем раз в столько секунд (иначе тот, кто быстро убивает, получал бы патруль за патрулём).
export const PATROL = { belt: 1, chance: 0.12, gap: 120, r: 20, call: 4, heat: 30, backup: 2, team: ['sentry', 'hound', 'hound'] };
export const THIEF = { every: [50, 90], max: 2, bag: 6, sense: 44, gone: 60 };

function pick(table, r) {
  let sum = 0;
  for (const [, w] of table) sum += w;
  r *= sum;
  for (const [id, w] of table) { r -= w; if (r <= 0) return id; }
  return table[0][0];
}

// Класс брони машины вида d в поясе belt: в родном поясе — свой, дальше — по классу за пояс.
export const armorIn = (d, belt) => Math.max(0, belt - (1 - d.armor));
// Уровень (здоровье ×1.2 и урон ×1.17 за уровень): растёт с третьего пояса.
export const levelIn = (belt) => Math.max(0, belt - 1) * 3;

const WHITE = [1, 1, 1], HURT = [1, 0.25, 0.2];
const _e = new Float64Array(16);
const _a = { x: 0, y: 0, z: 0 }, _b = { x: 0, y: 0, z: 0 }, _p = { x: 0, y: 0, z: 0 };
const _ray = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };
const _hitOut = { m: null, t: 0, weak: false, mod: null };
const _w = { x: 0, y: 0, z: 0 }, _w2 = { x: 0, y: 0, z: 0 };
const _t = { x: 0, z: 0, s: 0 };
const RING_T = 0.5;      // столько секунд расходится волна
const FLY_Y = 0.15;      // летуны нарисованы чуть выше своей точки опоры

// Видимое движение машин — на попадания и на бой оно не влияет: корпус качается на шаге и отшатывается от удара,
// стволы отдают, побитая машина теряет накладки и дымит, выбитый модуль отлетает куском, убитая падает и
// разваливается на обломки.
const ANIM = {
  k: 180, c: 14,            // пружина, которой корпус отвечает на попадание
  alert: 0.4,               // столько секунд машина вздрагивает, заметив игрока
  kick: 5,                  // так быстро ствол возвращается после выстрела, 1/с
  far: 46,                  // дальше мелкие детали не рисуются
  die: [0.45, 1.5, 2.8],    // сколько секунд падает обычная машина, тяжёлая и директор
  debris: 170,              // столько обломков живёт разом
  g: 14,                    // тяжесть для обломков
};
const _eb = new Float64Array(16), _el = new Float64Array(16), _l1 = new Float64Array(16), _l2 = new Float64Array(16), _em = new Float64Array(16), _ed = new Float64Array(16);

// Обломок: стоит в (x, y, z), повёрнут по курсу yaw и ещё на ang вокруг своей оси (ax, ay, az), растянут в s раз.
function tumble(out, p, s) {
  const c = Math.cos(p.ang), n = Math.sin(p.ang), t = 1 - c, x = p.ax, y = p.ay, z = p.az, cy = Math.cos(p.yaw) * s, sy = Math.sin(p.yaw) * s;
  const r00 = t * x * x + c, r01 = t * x * y - n * z, r02 = t * x * z + n * y;
  const r10 = t * x * y + n * z, r11 = t * y * y + c, r12 = t * y * z - n * x;
  const r20 = t * x * z - n * y, r21 = t * y * z + n * x, r22 = t * z * z + c;
  out[0] = cy * r00 + sy * r20; out[1] = r10 * s; out[2] = -sy * r00 + cy * r20; out[3] = 0;
  out[4] = cy * r01 + sy * r21; out[5] = r11 * s; out[6] = -sy * r01 + cy * r21; out[7] = 0;
  out[8] = cy * r02 + sy * r22; out[9] = r12 * s; out[10] = -sy * r02 + cy * r22; out[11] = 0;
  out[12] = p.x; out[13] = p.y; out[14] = p.z; out[15] = 1;
  return out;
}

export class Mobs {
  // game: { world, sky, gen, player: { body, head }, spawn, hurt(dmg, x, y, z, opts), killed(mob), sfx, fx }
  constructor(game, lit, glow) {
    this.game = game;
    this.lit = lit;
    this.glow = glow;
    this.list = [];
    this.shots = [];
    this.debris = [];                 // обломки: отлетевшие накладки, модули и то, на что развалилась машина
    this.dying = [];                  // убитые машины, которые ещё падают: { m, t, T, dir, side }
    this.spawnT = 2;
    this.patrolT = 0;                 // сколько секунд до того, как может появиться следующий патруль
    // …и до прихода тяжёлой машины. В новом мире часы пойдут с полной паузы пояса, когда игрок впервые в него
    // войдёт (см. update); дальше они хранятся в сохранении — раньше каждая загрузка заводила их на 1.5–3.5 минуты
    this.heavyT = Infinity;
    this.heavyCalm = 0;               // передышка после тревоги: столько секунд тяжёлые ещё не приходят
    this.rest = false;                // пояс, где стоит игрок, зачищен до конца (CFG_SPAWN.rest)
    this.rings = [];                  // волны от ударов в землю: { x, y, z, r, t }
    this.thiefT = THIEF.every[0];
    this.enabled = true;
  }

  clear() {
    this.list.length = 0;
    this.shots.length = 0;
    this.rings.length = 0;
    this.debris.length = 0;
    this.dying.length = 0;
  }

  spawn(id, x, y, z, level = 0, armor = MOBS[id].armor) {
    const d = MOBS[id], k = 1 + Math.min(0.45, level * 0.022);
    const body = makeBody(d.r * k, d.h * k);
    body.x = x; body.y = y; body.z = z; body.peak = y;
    body.fly = !!d.fly;
    body.climb = !!d.climb;
    const m = {
      id, d, body, level, scale: k, tint: null, armor,
      hp: d.hp * 1.2 ** level, max: d.hp * 1.2 ** level, dmg: d.dmg * 1.17 ** level,
      yaw: Math.random() * 6.28, walk: 0, moving: 0,
      aggro: false, sees: false, seeT: Math.random() * 0.3, lostT: 0, lx: x, ly: y, lz: z,
      atkT: 0.4 + Math.random(), wind: 0,
      wanderT: 0, wyaw: 0, avoidT: 0, avoid: 0, stuckT: 0,
      hitT: 0, immune: 0, kx: 0, kz: 0, age: 0, brightT: 0, dead: false, k: 1,
      mods: null, guns: null, stun: 0, arcT: 0, arc: null, nickT: 0, nick: null, nickN: 0, blind: false, slow: 1, sparkT: 0, charging: false,
      // только для вида: наклон по ходу (tp, tr), пружина от попаданий (fp, fr и скорости), вздрагивание,
      // сколько накладок уже отлетело (stage), дым, поворот оптики
      tp: 0, tr: 0, fp: 0, fr: 0, fpv: 0, frv: 0, alertT: 0, wasAggro: false, stage: 0, smokeT: 0, scan: 0, seed: Math.random() * 6.28,
    };
    const hpK = 1.2 ** level, model = MOB_MODELS[id];
    m.mods = (d.mods || []).map((def) => ({ def, geo: model.mods[def.id], hp: def.hp * hpK, max: def.hp * hpK, broken: false, kick: 0 }));
    m.guns = (d.shots || []).map((s) => ({ s, mod: m.mods.find((q) => q.def.id === s.mod) || null, feed: m.mods.find((q) => q.def.id === s.feed) || null, t: 1 + Math.random() * 2, wind: 0 }));
    m.abil = (d.abil || []).map((a) => ({ a, mod: m.mods.find((q) => q.def.id === a.mod) || null, t: 2 + Math.random() * 2, wind: 0 }));
    m.cast = null;           // способность, к которой машина сейчас готовится
    m.hx = x; m.hz = z;      // где появилась: директор возвращается сюда
    this.list.push(m);
    return m;
  }

  // Пробует поселить машину вокруг игрока: на поверхности — где угодно вне безопасной зоны высадки,
  // под землёй — в темноте.
  trySpawn() {
    const g = this.game, w = g.world, pb = g.player.body;
    const [r0, r1] = g.under > 0.6 ? CFG_SPAWN.cave : CFG_SPAWN.ring;
    const a = Math.random() * 6.283, dist = r0 + Math.random() * (r1 - r0);
    const x = Math.floor(pb.x + Math.cos(a) * dist), z = Math.floor(pb.z + Math.sin(a) * dist);
    if (g.works?.at(x, z)) return false;      // на заводе машин — только его охрана: ни на крыше, ни в комнатах никто сам не заводится
    for (const t of g.gen.towers()) if (Math.abs(t.x - x) <= 6 && Math.abs(t.z - z) <= 6) return false;      // и на радиовышке: ни на плите, ни на балконах
    // пол ищем около высоты игрока: на поверхности — сверху вниз, в пещере — рядом по высоте
    let y = Math.min(H - 3, Math.floor(pb.y + 10 - Math.random() * 14));
    let found = false;
    for (let i = 0; i < 22 && y > 2; i++, y--) {
      const below = w.getBlock(x, y - 1, z);
      if (below === 255) return false;
      if (SOLID[below] && w.getBlock(x, y, z) === B.AIR && w.getBlock(x, y + 1, z) === B.AIR && w.getBlock(x, y + 2, z) === B.AIR) { found = true; break; }
    }
    if (!found) return false;
    const l = w.getLight(x, y, z), sky = l >> 4, blk = l & 15;
    const surface = sky >= 7;
    const belt = g.gen.beltAt(x, z);
    if (surface) {
      if (g.gen.centerDist(x, z) < CFG_SPAWN.safe) return false;      // у высадки тихо
    } else if (Math.max(blk, sky * g.sky.lum) > 3.2) return false;    // в пещере светло: факел рядом
    const table = surface ? SURFACE[Math.min(belt, SURFACE.length - 1)] : CAVES[Math.min(belt, CAVES.length - 1)];
    const patrol = surface && !this.duel && !this.rest && belt >= PATROL.belt && this.patrolT <= 0 && Math.random() < PATROL.chance && !this.list.some((m) => m.patrol);
    const dig = !patrol && surface && Math.random() < MINER.chance && this.list.filter((m) => m.d.passive).length < MINER.max;
    const id = patrol ? PATROL.team[0] : dig ? 'miner' : pick(table, Math.random()), d = MOBS[id];
    if (hits(w, x + 0.5, y, z + 0.5, d.r, d.h)) return false;
    // не на глазах: под землёй — никогда, на поверхности — только издалека
    if ((!surface || dist < CFG_SPAWN.open) && w.sees(x + 0.5, y + (d.fly ? 1.8 : 0.8), z + 0.5, g.player.head.x, g.player.head.y, g.player.head.z)) return false;
    if (patrol) { this.patrolT = PATROL.gap; return this.spawnPatrol(x, y, z, belt); }
    if (d.swarm) return this.spawnSwarm(id, x, y, z, belt, d.swarm[0] + Math.floor(Math.random() * (d.swarm[1] - d.swarm[0] + 1))) > 0;
    this.spawn(id, x + 0.5, d.fly ? y + 1 : y, z + 0.5, levelIn(belt), armorIn(d, belt));
    return true;
  }

  // Рой: n машин вида id вокруг клетки (x, y, z) — кто куда поместился. Возвращает, сколько их вышло.
  spawnSwarm(id, x, y, z, belt, n) {
    const w = this.game.world, d = MOBS[id];
    let made = 0;
    for (let i = 0; i < n * 3 && made < n; i++) {
      const sx = x + 0.5 + (Math.random() - 0.5) * 4, sz = z + 0.5 + (Math.random() - 0.5) * 4, sy = y + 0.8 + Math.random() * 1.6;
      if (hits(w, sx, sy, sz, d.r, d.h)) continue;
      this.spawn(id, sx, sy, sz, levelIn(belt), armorIn(d, belt)).swarm = true;
      made++;
    }
    return made;
  }

  // Тяжёлые машины: одна или (если повезло и есть место для room штук) две; встают в стороне от игрока, на
  // поверхности, там, где такая туша помещается, и не на глазах.
  spawnHeavy(belt, room = 1) {
    const g = this.game, w = g.world, pb = g.player.body, head = g.player.head;
    const odds = heavyOdds(belt), roll = () => { let r = Math.random(); for (let t = 0; t < 3; t++) { r -= odds[t]; if (r <= 0 && HEAVY_IDS[t].length) return HEAVY_IDS[t][Math.floor(Math.random() * HEAVY_IDS[t].length)]; } return HEAVY_IDS[0][0]; };
    const floor = (x, z, y0) => { let y = Math.min(H - 6, Math.floor(y0)); for (let i = 0; i < 36 && y > 2; i++, y--) { const id = w.getBlock(x, y - 1, z); if (id === 255) return -1; if (SOLID[id]) return y; } return -1; };
    const stand = (id, x, z, y0, far) => {
      const d = MOBS[id], y = floor(x, z, y0);
      if (y < 0 || (w.getLight(x, y, z) >> 4) < 7 || g.gen.centerDist(x, z) < CFG_SPAWN.safe || hits(w, x + 0.5, y, z + 0.5, d.r, d.h)) return null;
      if (far && w.sees(x + 0.5, y + d.h * 0.8, z + 0.5, head.x, head.y, head.z)) return null;
      const m = this.spawn(id, x + 0.5, y, z + 0.5, levelIn(belt), armorIn(d, belt));
      m.yaw = Math.atan2(-(pb.x - m.body.x), -(pb.z - m.body.z));
      return m;
    };
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * 6.283, dist = HEAVY.near + Math.random() * (HEAVY.far - HEAVY.near);
      const x = Math.floor(pb.x + Math.cos(a) * dist), z = Math.floor(pb.z + Math.sin(a) * dist);
      const first = stand(roll(), x, z, pb.y + 18, i < 8);       // сначала ищем место, которого игроку не видно
      if (!first) continue;
      if (room > 1 && Math.random() < HEAVY.pair[belt]) {
        const id = roll();
        for (let j = 0; j < 10; j++) {
          const b2 = Math.random() * 6.283, r = 5 + Math.random() * 5;
          if (stand(id, Math.floor(x + Math.cos(b2) * r), Math.floor(z + Math.sin(b2) * r), first.body.y + 8, false)) break;
        }
      }
      return true;
    }
    return false;
  }

  // Патруль: ведущий в клетке (x, y, z), ведомые рядом; маршрут — круг, который проходит через это место.
  spawnPatrol(x, y, z, belt) {
    const g = this.game, w = g.world, a0 = Math.random() * 6.283;
    const pt = { cx: x + 0.5 + Math.cos(a0) * PATROL.r, cz: z + 0.5 + Math.sin(a0) * PATROL.r, a: a0 + Math.PI, dir: Math.random() < 0.5 ? 1 : -1, callT: 0, called: false, seen: false, legT: 0 };
    let lead = null, n = 0;
    for (const id of PATROL.team) {
      const d = MOBS[id];
      for (let i = 0; i < 8; i++) {
        const px = x + (n ? Math.floor(Math.random() * 7) - 3 : 0), pz = z + (n ? Math.floor(Math.random() * 7) - 3 : 0);
        let py = y + 3;
        for (let j = 0; j < 8 && py > 2; j++, py--) if (SOLID[w.getBlock(px, py - 1, pz)]) break;
        if (!SOLID[w.getBlock(px, py - 1, pz)] || hits(w, px + 0.5, py, pz + 0.5, d.r, d.h)) continue;
        const m = this.spawn(id, px + 0.5, py, pz + 0.5, levelIn(belt), armorIn(d, belt));
        m.patrol = pt;
        if (!lead) { lead = m; m.leader = true; } else { m.follow = lead; m.slot = n % 2 ? 1 : -1; }
        n++;
        break;
      }
      if (!lead) return false;
    }
    return true;
  }

  // Охрана ретранслятора: n машин пояса belt встают на землю вокруг точки (x, y, z) и сразу знают, где игрок.
  // Возвращает, сколько встало.
  guard(x, y, z, belt, n, r0 = 12, r1 = 24) {
    const g = this.game, w = g.world, pb = g.player.body, head = g.player.head, table = SURFACE[Math.min(belt, SURFACE.length - 1)];
    let made = 0;
    for (let i = 0; i < n * 10 && made < n; i++) {
      const a = Math.random() * 6.283, dist = r0 + Math.random() * (r1 - r0);
      const gx = Math.floor(x + Math.cos(a) * dist), gz = Math.floor(z + Math.sin(a) * dist);
      if (g.works?.at(gx, gz)) continue;
      let gy = Math.min(H - 3, Math.floor(y + 8));
      for (let j = 0; j < 20 && gy > 2; j++, gy--) if (SOLID[w.getBlock(gx, gy - 1, gz)]) break;
      if (!SOLID[w.getBlock(gx, gy - 1, gz)] || w.getBlock(gx, gy - 1, gz) === 255 || w.getBlock(gx, gy, gz) !== B.AIR || w.getBlock(gx, gy + 1, gz) !== B.AIR) continue;
      const id = pick(table, Math.random()), d = MOBS[id];
      // не вплотную к игроку и, пока есть попытки, не у него на глазах (на голом месте спрятаться негде — тогда уж как выйдет)
      const far = Math.hypot(gx + 0.5 - pb.x, gz + 0.5 - pb.z);
      if (hits(w, gx + 0.5, gy, gz + 0.5, d.r, d.h) || far < GUARD_MIN) continue;
      if (i < n * 7 && far < CFG_SPAWN.open && w.sees(gx + 0.5, gy + 0.8, gz + 0.5, head.x, head.y, head.z)) continue;
      const m = this.spawn(id, gx + 0.5, d.fly ? gy + 1 : gy, gz + 0.5, levelIn(belt), armorIn(d, belt));
      m.aggro = true; m.lx = pb.x; m.ly = pb.y; m.lz = pb.z;
      made++;
    }
    return made;
  }

  // Сборщик появляется в стороне от игрока, не на глазах, на земле.
  spawnThief() {
    const g = this.game, w = g.world, pb = g.player.body, head = g.player.head, d = MOBS.picker;
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * 6.283, dist = 32 + Math.random() * 16;
      const x = Math.floor(pb.x + Math.cos(a) * dist), z = Math.floor(pb.z + Math.sin(a) * dist);
      let y = Math.min(H - 3, Math.floor(pb.y + 8));
      for (let j = 0; j < 18 && y > 2; j++, y--) if (SOLID[w.getBlock(x, y - 1, z)]) break;
      if (!SOLID[w.getBlock(x, y - 1, z)] || w.getBlock(x, y, z) !== B.AIR || w.getBlock(x, y + 1, z) !== B.AIR) continue;
      if (hits(w, x + 0.5, y, z + 0.5, d.r, d.h)) continue;
      if (i < 6 && w.sees(x + 0.5, y + 0.8, z + 0.5, head.x, head.y, head.z)) continue;      // не на глазах, пока есть попытки
      return this.spawn('picker', x + 0.5, y, z + 0.5);
    }
    return null;
  }

  // Куда идёт сборщик: к ближайшей ленте с грузом — и берёт с неё по предмету; с полным кузовом или когда
  // брать нечего — прочь от игрока. Пишет направление и скорость в _t.
  thief(m, dt, dx, dz) {
    const g = this.game, f = g.factory, b = m.body;
    m.bag = m.bag || [];
    m.lootT = (m.lootT || 0) - dt;
    if (m.lootT <= 0) { m.lootT = 1; m.loot = m.bag.length < THIEF.bag ? f.lootNear(b.x, b.y, b.z, THIEF.sense) : null; }
    const e = m.loot && m.loot.items.length && f.get(m.loot.x, m.loot.y, m.loot.z) === m.loot ? m.loot : null;
    _t.x = _t.z = _t.s = 0;
    if (e && m.bag.length < THIEF.bag) {
      const gx = e.x + 0.5 - b.x, gz = e.z + 0.5 - b.z, gd = Math.hypot(gx, gz) || 1;
      _t.x = gx / gd; _t.z = gz / gd;
      if (gd < 1.25 && Math.abs(e.y - b.y) < 1.7) {
        m.stealT = (m.stealT ?? FCFG.stealEvery) - dt;
        if (m.stealT <= 0) {
          m.stealT = FCFG.stealEvery;
          const it = f.steal(e);
          if (it) { m.bag.push(it); g.stolen(m, it); }
        }
      } else _t.s = m.d.speed * m.slow;
    } else if (m.bag.length) {
      // с добычей — прочь
      const pd = Math.hypot(dx, dz) || 1;
      _t.x = -dx / pd; _t.z = -dz / pd; _t.s = m.d.speed * m.slow;
      if (pd > THIEF.gone) m.dead = true;
    } else {
      m.idleT = (m.idleT || 0) + dt;
      if (m.idleT > 20) m.dead = true;      // брать нечего — уходит
    }
  }

  // Шум (выстрел): машины в радиусе r идут смотреть, что там.
  alert(x, y, z, r) {
    for (const m of this.list) {
      const b = m.body;
      if (m.dead || Math.hypot(b.x - x, b.y - y, b.z - z) > r || (m.d.passive && !m.angry)) continue;       // добытчику шум безразличен
      if (!m.aggro) { m.aggro = true; m.lostT = 0; }
      m.lx = x; m.ly = y; m.lz = z;
    }
  }

  // Точка модели (lx, ly, lz) машины m → мир.
  static world(m, lx, ly, lz, out) {
    const b = m.body, c = Math.cos(m.yaw) * m.scale, n = Math.sin(m.yaw) * m.scale;
    out.x = b.x + c * lx + n * lz;
    out.y = b.y + (m.d.fly ? FLY_Y : 0) + ly * m.scale;
    out.z = b.z - n * lx + c * lz;
    return out;
  }

  // Во что попадает луч из o вдоль d не дальше max: { m — машина, t — расстояние, mod — модуль, в который
  // пришлось попадание (или null — корпус), weak — оптика у машины без модулей } или null.
  // Сначала грубо — по коробке вокруг всей машины, потом точно — по коробкам её модели: что луч встретил
  // первым, туда и попал (ячейку на спине спереди не достать). Мимо всех коробок, но в габарит тела —
  // всё равно попадание в корпус: целиться между ног машине не приходится.
  hitRay(ox, oy, oz, dx, dy, dz, max, skip = null) {
    let best = null, bt = max;
    for (const m of this.list) {
      if (m.dead || m === skip) continue;
      const b = m.body, model = MOB_MODELS[m.id], fy = m.d.fly ? FLY_Y : 0;
      let t0 = 0, t1 = bt;
      const slab = (o, d, lo, hi) => {
        if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
        let a = (lo - o) / d, c = (hi - o) / d;
        if (a > c) [a, c] = [c, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, c);
        return t0 <= t1;
      };
      const R = Math.max(b.r + 0.06, model.precise ? model.rad * m.scale : 0), top = Math.max(b.h + 0.05, model.precise ? model.top * m.scale + fy : 0);
      if (!slab(ox, dx, b.x - R, b.x + R) || !slab(oy, dy, b.y, b.y + top) || !slab(oz, dz, b.z - R, b.z + R)) continue;
      let t = -1, mod = null;
      if (model.precise) {
        // луч — в оси модели
        const c = Math.cos(m.yaw), n = Math.sin(m.yaw), inv = 1 / m.scale, px = ox - b.x, py = oy - b.y - fy, pz = oz - b.z;
        const lox = (px * c - pz * n) * inv, loy = py * inv, loz = (px * n + pz * c) * inv;
        const ldx = (dx * c - dz * n) * inv, ldy = dy * inv, ldz = (dx * n + dz * c) * inv;
        const H = model.hit;
        let tb = bt, hitMod = -1, any = false;
        for (let i = 0; i < H.length; i += 7) {
          const mi = H[i + 6];
          if (mi >= 0 && m.mods[mi].broken) continue;
          t0 = 0; t1 = tb;
          if (!slab(lox, ldx, H[i] - H[i + 3], H[i] + H[i + 3]) || !slab(loy, ldy, H[i + 1] - H[i + 4], H[i + 1] + H[i + 4]) || !slab(loz, ldz, H[i + 2] - H[i + 5], H[i + 2] + H[i + 5])) continue;
          tb = t0; hitMod = mi; any = true;
        }
        if (any) { t = tb; mod = hitMod >= 0 ? m.mods[hitMod] : null; }
      }
      if (t < 0) {
        // габарит тела
        t0 = 0; t1 = bt;
        const r = b.r + 0.06;
        if (!slab(ox, dx, b.x - r, b.x + r) || !slab(oy, dy, b.y, b.y + b.h + 0.05) || !slab(oz, dz, b.z - r, b.z + r)) continue;
        t = t0;
      }
      if (t > bt) continue;
      bt = t;
      _hitOut.m = m; _hitOut.t = t; _hitOut.mod = mod;
      _hitOut.weak = !model.precise && oy + dy * t > b.y + b.h * 0.78;
      best = _hitOut;
    }
    return best;
  }

  // Удар по машине. (dx, dz) — откуда (для отброса); o: pen — пробитие, mod — модуль, в который попали,
  // weak — попали в оптику машины без модулей, fast — пуля: «окно неуязвимости» после удара её не
  // останавливает. Возвращает true, если удар прошёл.
  damage(m, dmg, dx, dz, knock = 3, o = null) {
    if (m.dead || (m.immune > 0 && !o?.fast)) return false;
    const g = this.game, mod = o?.mod && !o.mod.broken ? o.mod : null;
    const soft = mod ? mod.def.soft : o?.weak ? 1 : 0;
    const armor = Math.max(0, m.armor - soft), k = penMul(o?.pen || 0, armor);
    const raw = dmg * k;
    dmg = raw * (mod ? mod.def.body : o?.weak ? 1.6 : 1) * (m.markT > 0 ? 1.2 : 1);      // «меченая» машина получает на 20% больше
    m.hp -= dmg;
    m.hitT = 0.14;
    {
      // корпус отшатывается от удара — тем сильнее, чем больше досталось; тяжёлые едва вздрагивают
      const c = Math.cos(m.yaw), n = Math.sin(m.yaw), l = Math.hypot(dx, dz), j = Math.min(6, 1.5 + (8 * dmg) / m.max) * (m.d.boss ? 0.2 : m.d.heavy ? 0.35 : 1) * (k < 1 ? 0.5 : 1);
      if (l > 1e-6) { m.fpv += ((dx * n + dz * c) / l) * j; m.frv -= ((dx * c - dz * n) / l) * j; }
    }
    if (!o?.fast) m.immune = o?.quick ? 0.2 : 0.5;      // quick — клинок со свойством «шквал»
    if (m.d.passive && !m.angry) { m.angry = true; this.alert(m.body.x, m.body.y, m.body.z, MINER.wake); g.minerHint?.(m); }      // тронули добытчика
    m.aggro = true;
    m.lostT = 0;
    const len = Math.hypot(dx, dz) || 1;
    const fixed = m.d.boss || m.d.heavy;      // этих ударом не сдвинуть
    let kb = fixed ? 0 : (knock * Math.min(1, k * 2)) / (0.6 + m.d.r * 2);
    // удар рукой, киркой или ножом отбрасывает маленькую машину, даже когда броня держит урон: чем машина
    // крупнее, тем слабее (дрон и ползун отлетают на шаг, страж не замечает)
    if (o?.shove && !fixed) kb = Math.max(kb, o.shove * Math.min(1, Math.max(0, 1.2 - (m.d.r * m.d.r * m.d.h) / 0.2)));
    m.kx = (dx / len) * kb; m.kz = (dz / len) * kb;
    if (mod) Mobs.world(m, mod.geo.at[0], mod.geo.at[1], mod.geo.at[2], _p);
    else { _p.x = m.body.x; _p.y = m.body.y + m.body.h * 0.7; _p.z = m.body.z; }
    // Попали в узел машины (орудие, оптику, привод…), а не в броневой лист или голый корпус: урон достался самому
    // узлу, даже когда броня держит. Это видно — по узлу пробегает крошечная дуга, тем гуще, чем сильнее он побит.
    const part = mod && mod.def.kind !== 'plate' && mod.def.kind !== 'hull' ? mod : null;
    if (part && part.def.kind !== 'cell') {      // у ячейки дуга своя, большая
      m.nickT = MOD_FX.nick; m.nick = part.geo;
      m.nickN = 2 + Math.round(2 * (1 - Math.max(0, part.hp - raw) / part.max));
    }
    if (k < 1) {
      // броня держит: искры, звон и серая цифра — сколько досталось корпусу. По узлу — его имя, его цвет и то, что
      // досталось ему самому: «ARMOR 4» читалось так, будто по орудию урон не прошёл вовсе
      if (part) g.fx.popup(`${part.def.name.toUpperCase()} ${Math.max(1, Math.round(raw))}`, _p, MOD_COLOR[part.def.kind], 0.6);
      else g.fx.popup(`ARMOR ${Math.max(1, Math.round(mod && !mod.def.body ? raw : dmg))}`, _p, '#aab4c0', 0.6);
      g.fx.burst(_p, 0xffe9a0, 4, 3, 0.4);
      g.sfx.clink();
      g.armorHint?.(m);
    } else {
      const hot = mod || o?.weak;
      g.fx.popup(String(Math.max(1, Math.round(mod && !mod.def.body ? raw : dmg))), _p, mod ? MOD_COLOR[mod.def.kind] : o?.weak ? '#ff9a4d' : '#ffe14d', hot ? 0.9 : 0.7);
      g.sfx.hitMob();
    }
    if (mod) {
      if (mod.def.kind === 'cell') {
        // уязвимое место: дуга и короткое замыкание
        m.arcT = Math.max(m.arcT, 0.3);
        m.arc = mod.geo.at;
        if (!m.d.steady) m.stun = Math.max(m.stun, MOD_FX.cellHit);
        g.fx.burst(_p, 0x7fe6ff, 6, 4, 0.35);
        g.sfx.zap(false);
      }
      mod.hp -= raw;
      if (mod.hp <= 0) this.breakMod(m, mod);
    }
    if (m.hp <= 0) this.kill(m);
    return true;
  }

  // Короткое замыкание от удара или пули (свойства вещей): машина стоит sec секунд. Тяжёлым и директору нипочём.
  short(m, sec) {
    if (m.dead || m.d.steady) return false;
    m.stun = Math.max(m.stun, sec);
    m.arcT = Math.max(m.arcT, 0.3);
    _p.x = m.body.x; _p.y = m.body.y + m.body.h * 0.7; _p.z = m.body.z;
    this.game.fx.burst(_p, 0x7fe6ff, 6, 4, 0.35);
    this.game.sfx.zap(false);
    return true;
  }

  kill(m) {
    if (m.dead) return;
    const g = this.game;
    m.dead = true;
    _p.x = m.body.x; _p.y = m.body.y + m.body.h * 0.7; _p.z = m.body.z;
    g.fx.burst(_p, 0xffb040, 14, 4.5, 1);
    g.sfx.mobDie(m.d.fly);
    // летун разлетается сразу; шагающая машина сначала падает — её дорисовывает dying, пока не развалится
    if (!MOB_MODELS[m.id].legs.length) this.shatter(m);
    else this.dying.push({ m, t: 0, T: ANIM.die[m.d.boss ? 2 : m.d.heavy ? 1 : 0], dir: m.fpv >= 0 ? 1 : -1, side: Math.random() < 0.5 ? -1 : 1, popT: 0 });
    g.killed(m);
  }

  // Машина разваливается: каждая коробка корпуса и ног — отдельный обломок, целые модули отлетают кусками.
  shatter(m) {
    const g = this.game, model = MOB_MODELS[m.id], b = m.body, d = m.d, big = d.heavy || d.boss;
    _p.x = b.x; _p.y = b.y + b.h * 0.5; _p.z = b.z;
    g.fx.burst(_p, 0x555a66, 10, 3, 1.2);
    const dist = Math.hypot(b.x - g.player.body.x, b.z - g.player.body.z);
    if (big) { g.fx.burst(_p, 0xffb040, 26, 8, 1.8); g.fx.burst(_p, 0x3a3e46, 20, 6, 2); g.sfx.boom(dist * 0.5); }
    if (dist > 60) return;
    const power = d.boss ? 9 : d.heavy ? 7 : 3 + m.scale;
    this.scatter(m, model.rest, power, big ? 60 : 44);
    for (let i = m.stage; i < 2; i++) this.scatter(m, model.trim[i], power, 8);
    for (const q of m.mods) if (!q.broken) this.piece(m, q.geo.chunk, q.geo.bb[0], q.geo.bb[1], q.geo.bb[2], power * 0.8, Math.min(q.geo.bb[3], q.geo.bb[4], q.geo.bb[5]), true);
  }

  // Коробки list (в осях модели) разлетаются обломками; больше max штук за раз не летит.
  scatter(m, list, power, max) {
    const n = list.length / 9, every = Math.max(1, Math.ceil(n / max));
    for (let i = Math.floor(Math.random() * every); i < n; i += every) {
      const j = i * 9, one = list.slice(j, j + 9);
      one[0] = one[1] = one[2] = 0;
      this.piece(m, one, list[j], list[j + 1], list[j + 2], power, Math.min(list[j + 3], list[j + 4], list[j + 5]) * 0.5, false);
    }
  }

  // Один обломок: коробки list (вокруг своей середины) отрываются от точки (lx, ly, lz) модели и летят от оси
  // машины наружу и вверх. h — на какой высоте над землёй он ляжет, big — целый модуль (кувыркается медленнее).
  piece(m, list, lx, ly, lz, power, h, big) {
    const b = m.body, c = Math.cos(m.yaw), n = Math.sin(m.yaw), top = MOB_MODELS[m.id].top;
    Mobs.world(m, lx, ly, lz, _w);
    let ox = lx, oy = ly - top * 0.45, oz = lz;
    const ol = Math.hypot(ox, oy, oz) || 1;
    ox = (ox / ol) * 0.7 + (Math.random() * 2 - 1) * 0.5; oz = (oz / ol) * 0.7 + (Math.random() * 2 - 1) * 0.5; oy = (oy / ol) * 0.4 + 0.5 + Math.random() * 0.6;
    const v = power * (0.45 + Math.random() * 0.55), u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = Math.sqrt(1 - u * u);
    this.debris.push({ list, x: _w.x, y: _w.y, z: _w.z, vx: (c * ox + n * oz) * v + b.vx * 0.5, vy: oy * v, vz: (-n * ox + c * oz) * v + b.vz * 0.5,
      yaw: m.yaw, ax: r * Math.cos(a), ay: u, az: r * Math.sin(a), ang: 0, w: (big ? 2 + Math.random() * 4 : 4 + Math.random() * 10) * (Math.random() < 0.5 ? -1 : 1),
      s: m.scale, k: m.k, t: 0, life: (big ? 4 : 2.4) + Math.random() * 2, h: Math.max(0.02, h * m.scale), rest: false, big, hits: 0 });
    if (this.debris.length > ANIM.debris) this.debris.splice(0, this.debris.length - ANIM.debris);
  }

  // Побитая машина теряет накладки: на двух третях здоровья — первую половину, на трети — вторую.
  shed(m, stage) {
    const g = this.game, model = MOB_MODELS[m.id], b = m.body;
    if (Math.hypot(b.x - g.player.body.x, b.z - g.player.body.z) < 50) {
      for (let i = m.stage; i < stage; i++) this.scatter(m, model.trim[i], 2.6 + m.scale, 10);
      _p.x = b.x; _p.y = b.y + b.h * 0.6; _p.z = b.z;
      g.fx.burst(_p, 0xffc050, 5, 3.5, 0.4);
    }
    m.stage = stage;
  }

  // Обломки летят, падают, раз-другой подпрыгивают и остаются лежать, пока не исчезнут.
  stepDebris(dt) {
    const g = this.game, w = g.world, D = this.debris;
    for (let i = D.length - 1; i >= 0; i--) {
      const p = D[i];
      if ((p.t += dt) > p.life) { D.splice(i, 1); continue; }
      if (p.rest) continue;
      p.vy -= ANIM.g * dt;
      const nx = p.x + p.vx * dt, nz = p.z + p.vz * dt;
      if (SOLID[w.getBlock(Math.floor(nx), Math.floor(p.y), Math.floor(nz))]) { p.vx *= -0.3; p.vz *= -0.3; } else { p.x = nx; p.z = nz; }
      p.y += p.vy * dt;
      p.ang += p.w * dt;
      if (p.vy < 0 && SOLID[w.getBlock(Math.floor(p.x), Math.floor(p.y - p.h), Math.floor(p.z))]) {
        p.y = Math.floor(p.y - p.h) + 1 + p.h;
        if (p.vy > -2.4) { p.rest = true; continue; }
        p.vy *= -0.32; p.vx *= 0.55; p.vz *= 0.55; p.w *= 0.5;
        // тяжёлый кусок бьётся о землю с искрами и лязгом
        if (p.big && !p.hits++) { _p.x = p.x; _p.y = p.y; _p.z = p.z; g.fx.burst(_p, 0xffc050, 4, 3, 0.35); g.sfx.clink(); }
      }
    }
    // убитые машины падают; тяжёлые перед этим искрят и рвутся изнутри
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const q = this.dying[i], m = q.m;
      q.t += dt;
      if (m.hitT > 0) m.hitT -= dt;
      this.spring(m, dt);
      if (q.T > 1 && (q.popT -= dt) <= 0) {
        q.popT = 0.1 + Math.random() * 0.22;
        const model = MOB_MODELS[m.id];
        Mobs.world(m, (Math.random() * 2 - 1) * model.rad * 0.6, model.top * (0.3 + Math.random() * 0.6), (Math.random() * 2 - 1) * model.rad * 0.6, _p);
        g.fx.burst(_p, 0xffb040, 7, 5, 0.8); g.fx.burst(_p, 0x2a2e36, 4, 3, 1.1);
        if (Math.random() < 0.4) g.sfx.modBreak();
      }
      if (q.t >= q.T) { this.shatter(m); this.dying.splice(i, 1); }
    }
  }

  // Пружина наклона корпуса от попаданий.
  spring(m, dt) {
    for (let left = Math.min(dt, 0.1); left > 1e-5; left -= 0.012) {
      const h = Math.min(0.012, left);
      m.fpv += (-ANIM.k * m.fp - ANIM.c * m.fpv) * h; m.fp += m.fpv * h;
      m.frv += (-ANIM.k * m.fr - ANIM.c * m.frv) * h; m.fr += m.frv * h;
    }
  }

  // Всё, что с машиной происходит только на вид: наклон по ходу, отдача стволов, поворот оптики, отлетающие
  // накладки, дым из побитой машины, пыль из-под ног тяжёлой. was — фаза шага до этого кадра.
  animate(m, dt, dist, was) {
    const g = this.game, b = m.body, d = m.d, model = MOB_MODELS[m.id], c = Math.cos(m.yaw), n = Math.sin(m.yaw);
    // летун клюёт носом и кренится в сторону полёта, шагающая машина чуть подаётся вперёд
    const fwd = -(b.vx * n + b.vz * c), side = b.vx * c - b.vz * n, kq = d.fly ? 0.07 : 0.016, q = Math.min(1, dt * 6);
    m.tp += (Math.max(-0.45, Math.min(0.45, -fwd * kq)) - m.tp) * q;
    m.tr += (Math.max(-0.45, Math.min(0.45, -side * kq)) - m.tr) * q;
    this.spring(m, dt);
    if (m.alertT > 0) m.alertT -= dt;
    if (m.aggro && !m.wasAggro) m.alertT = ANIM.alert;
    m.wasAggro = m.aggro;
    for (const p of m.mods) if (p.kick > 0) p.kick = Math.max(0, p.kick - dt * ANIM.kick);
    // пока машина никого не видит, её оптика водит по сторонам
    m.scan += ((m.aggro || m.stun > 0 ? 0 : Math.sin(m.age * 0.9 + m.seed) * 0.5) - m.scan) * Math.min(1, dt * 5);
    const stage = m.hp > m.max * 0.66 ? 0 : m.hp > m.max * 0.33 ? 1 : 2;
    if (stage > m.stage) this.shed(m, stage);
    if (m.stage > 0 && dist < 40 && (m.smokeT -= dt) <= 0) {
      m.smokeT = (m.stage > 1 ? 0.22 : 0.55) * (0.6 + Math.random() * 0.8);
      Mobs.world(m, (Math.random() * 2 - 1) * model.rad * 0.4, model.top * (0.55 + Math.random() * 0.35), (Math.random() * 2 - 1) * model.rad * 0.4, _p);
      g.fx.burst(_p, 0x2a2c30, m.stage, 0.9, 0.7 + m.scale * 0.3);
      if (m.stage > 1 && Math.random() < 0.35) g.fx.burst(_p, 0xffc050, 2, 2.5, 0.3);
    }
    if ((d.heavy || d.boss) && dist < 50 && m.walk !== was) {
      let thud = false;
      for (const l of model.legs) {
        if (Math.floor(m.walk + l.ph - 0.25) === Math.floor(was + l.ph - 0.25)) continue;
        Mobs.world(m, l.hip[0], 0.05, l.hip[2], _p);
        g.fx.burst(_p, 0x8a8070, 5, 2.4, 1.1);
        thud = true;
      }
      if (thud && dist < 24) g.sfx.thud();
    }
  }

  // Модуль выбит: обломки, надпись и то, чего машина теперь лишилась.
  breakMod(m, mod) {
    const g = this.game, kind = mod.def.kind, at = mod.geo.at;
    mod.broken = true;
    mod.hp = 0;
    // модуль отлетает целым куском (бронеплита директора — тоже)
    if (Math.hypot(m.body.x - g.player.body.x, m.body.z - g.player.body.z) < 60) this.piece(m, mod.geo.chunk, mod.geo.bb[0], mod.geo.bb[1], mod.geo.bb[2], m.d.boss ? 6.5 : m.d.heavy ? 5.5 : 4, Math.min(mod.geo.bb[3], mod.geo.bb[4], mod.geo.bb[5]), true);
    Mobs.world(m, at[0], at[1], at[2], _p);
    g.fx.burst(_p, 0x2a2e36, 9, 4, 0.9);
    g.fx.burst(_p, 0xffb040, 6, 3.5, 0.5);
    g.fx.popup(`${mod.def.name.toUpperCase()} ${kind === 'cell' ? 'BLOWN' : kind === 'optics' ? 'OUT' : kind === 'plate' ? 'OFF' : kind === 'tank' ? 'BURST' : 'DOWN'}`, _p, MOD_COLOR[kind], m.d.boss ? 2.2 : m.d.heavy ? 1.7 : 1.3);
    g.sfx.modBreak();
    m.sparkT = 0.3;
    // выбитый узел срезает корпусу свою часть здоровья: разобранная до конца машина добита (MOD_FX.wreck)
    if (kind !== 'plate' && kind !== 'hull') { const wr = wreckOf(m.d); if (wr.k > 0) m.hp -= m.max * wr.k * (mod.def.hp / wr.sum); }
    if (kind === 'gun') {
      // без стволов стрелок идёт врукопашную
      for (const w of m.guns) if (w.mod === mod) w.wind = 0;
    } else if (kind === 'optics') m.blind = true;
    else if (kind === 'servo') m.slow = Math.min(m.slow, MOD_FX.servoSlow);
    else if (kind === 'tank') {
      // баллон лопнул: газ выходит прямо на машине, и ей самой достаётся
      g.cloud?.('gas', _p.x, m.body.y + 0.6, _p.z);
      m.hp -= m.max * TANK_BLOW;
      if (m.hp <= 0) this.kill(m);
    }
    else if (kind === 'cell') {
      m.stun = Math.max(m.stun, MOD_FX.cellStun);
      m.arcT = MOD_FX.cellStun;
      m.arc = at;
      m.slow = Math.min(m.slow, MOD_FX.cellSlow);
      g.sfx.zap(true);
      m.hp -= m.max * (m.d.cellBlow ?? MOD_FX.cellBlow);
      if (m.hp <= 0) this.kill(m);
    }
    g.trophy?.(m, mod);
    g.modHint?.(m, mod);
    if (m.hp <= 0 && !m.dead) this.kill(m);
  }

  shoot(x, y, z, vx, vy, vz, o) {
    this.shots.push({ x, y, z, vx, vy, vz, g: o.g || 0, dmg: o.dmg, from: o.from, color: o.color, size: o.size || 0.11, life: 6, sx: x, sy: y, sz: z, boom: o.boom || 0, blast: o.blast || 0, cloud: o.cloud || null });
  }

  update(dt) {
    const g = this.game, w = g.world, pb = g.player.body, head = g.player.head;
    if (this.patrolT > 0) this.patrolT -= dt;
    if (this.enabled) {
      // чем дальше пояс, тем машин больше и тем чаще приходит новая
      // директор не спит — пояс в его бой не вмешивается: тревога машин не прибавляет, тяжёлые и патрули не идут
      const duel = this.duel = this.list.some((m) => m.d.boss && !m.dead);
      const belt = Math.min(g.gen.beltAt(pb.x, pb.z), CFG_SPAWN.max.length - 1), heat = duel ? 0 : g.heatStep?.() || 0;      // тревога пояса: машин больше и чаще
      // в зачищенном поясе обычных машин меньше и приходят они реже, в зачищенном до конца — совсем редко
      // (CFG_SPAWN.rest); прибавка от тревоги — прежняя
      const done = g.beltDone?.(belt) ?? 0, rest = this.rest = done >= 1, calm = (1 - CFG_SPAWN.calm * Math.min(1, done)) * (g.towerCalm?.(belt) ?? 1);      // и сломанные радиостанции пояса
      // тяжёлые машины приходят по своим часам; под землю и к высадке не приходят
      const every = HEAVY.every[belt] * (rest ? CFG_SPAWN.rest.heavy : 1 / calm);
      if (every > 0 && !duel && !(g.under > 0.6) && g.gen.centerDist(pb.x, pb.z) > CFG_SPAWN.safe) {
        if (heat) this.heavyCalm = HEAVY.calm; else if (this.heavyCalm > 0) this.heavyCalm -= dt;
        this.heavyT = Math.min(this.heavyT, every * 1.3) - dt * (heat ? HEAVY.alarm : 1);
        if (this.heavyT <= 0 && (heat || this.heavyCalm <= 0)) {
          this.heavyT = 3;      // не вышло — попробовать ещё раз через три секунды
          let have = 0;
          for (const m of this.list) if (m.d.heavy) have++;
          if (have < HEAVY.max[belt] && this.spawnHeavy(belt, HEAVY.max[belt] - have)) this.heavyT = every * (0.7 + Math.random() * 0.6);
        }
      }
      this.spawnT -= dt;
      if (this.spawnT <= 0) {
        this.spawnT = 0.5;
        let live = 0;
        for (const m of this.list) if (!m.d.passive && !m.d.thief && !m.d.boss) live++;      // добытчики, сборщики и сам директор в счёт не идут
        const cap = rest ? CFG_SPAWN.rest.max : Math.max(1, Math.round(CFG_SPAWN.max[belt] * calm)), pause = rest ? CFG_SPAWN.rest.every : CFG_SPAWN.every[belt] / calm;
        if (live < (duel ? BOSS.escort : cap + ALARM.more[heat])) for (let i = 0; i < 3; i++) if (this.trySpawn()) { this.spawnT = pause * ALARM.faster[heat] * (0.7 + Math.random() * 0.6); break; }
      }
      this.thiefT -= dt;
      if (this.thiefT <= 0) {
        this.thiefT = 5;
        let n = 0;
        for (const m of this.list) if (m.d.thief) n++;
        if (n < THIEF.max && g.factory.lootNear(pb.x, pb.y, pb.z, THIEF.sense - 8) && this.spawnThief()) this.thiefT = THIEF.every[0] + Math.random() * (THIEF.every[1] - THIEF.every[0]);
      }
    }

    for (let i = this.list.length - 1; i >= 0; i--) {
      const m = this.list[i], b = m.body, d = m.d;
      m.age += dt;
      if (m.hitT > 0) m.hitT -= dt;
      if (m.markT > 0) m.markT -= dt;
      if (m.immune > 0) m.immune -= dt;
      const dx = pb.x - b.x, dz = pb.z - b.z, dy = pb.y - b.y, d2 = Math.hypot(dx, dz), dist = Math.hypot(d2, dy);
      // далёкие исчезают
      if (m.dead || dist > (d.boss ? BOSS.leave : 90) || w.getBlock(Math.floor(b.x), Math.floor(b.y), Math.floor(b.z)) === 255) {
        this.list.splice(i, 1);
        continue;
      }

      // видит ли игрока
      m.seeT -= dt;
      if (m.seeT <= 0) {
        m.seeT = 0.3;
        const sight = g.dead ? 0 : m.blind ? MOD_FX.blindSight : d.sight ? (m.aggro ? d.sight : d.sight * 0.8) : m.aggro ? 44 : 26 * (1 - (g.quiet || 0));
        // дальше, чем игрок видит сам (туман у края прорисовки), не видит и машина; директор — исключение
        m.sees = dist < (d.boss ? sight : Math.min(sight * (g.events?.sightK || 1), (g.sky?.far || 99) - 2)) && w.sees(b.x, b.y + b.h * 0.8, b.z, head.x, head.y, head.z);
        if (m.sees && !d.thief && !(d.passive && !m.angry)) {
          if (!m.aggro) { g.sfx.mobAlert(dist); if (d.heavy) g.heavyHint?.(m); }
          m.aggro = true; m.lostT = 0; m.lx = pb.x; m.ly = pb.y; m.lz = pb.z;
        }
      }
      if (m.aggro && !m.sees) { m.lostT += dt; if (m.lostT > 9) { m.aggro = false; m.angry = false; } }
      // патруль: кто увидел игрока — поднимает остальных; ведущий вызывает подмогу
      if (m.patrol) {
        const pt = m.patrol;
        if (m.aggro && m.sees) {
          if (!pt.seen) { pt.seen = true; g.patrolHint?.(m); }
          for (const o of this.list) if (o.patrol === pt && !o.aggro && !o.dead) { o.aggro = true; o.lostT = 0; o.lx = pb.x; o.ly = pb.y; o.lz = pb.z; }
        }
        if (m.leader && !pt.called) {
          if (m.aggro && !m.blind && m.stun <= 0) {
            const was = pt.callT;
            pt.callT += dt;
            if (Math.floor(pt.callT / 0.6) !== Math.floor(was / 0.6) || !was) {
              _p.x = b.x; _p.y = b.y + b.h + 0.6; _p.z = b.z;
              g.fx.popup(was ? '· · ·' : 'CALLING BACKUP', _p, '#ff6a4a', was ? 0.6 : 0.9);
              g.sfx.mobAlert(dist);
            }
            if (pt.callT >= PATROL.call) { pt.called = true; g.patrolCall?.(m); }
          } else if (pt.callT > 0) pt.callT = Math.max(0, pt.callT - dt * 0.5);
        }
      }
      // замыкание: машина стоит и ничего не делает; из выбитых модулей сыплются искры
      const stunned = m.stun > 0;
      if (stunned) m.stun -= dt;
      if (m.arcT > 0) m.arcT -= dt;
      if (m.nickT > 0) m.nickT -= dt;
      if (m.sparkT > 0 && (m.sparkT -= dt) <= 0) {
        m.sparkT = 0.5 + Math.random() * 1.2;
        const broke = m.mods.filter((q) => q.broken), q = broke[Math.floor(Math.random() * broke.length)];
        if (q && dist < 30) { Mobs.world(m, q.geo.at[0], q.geo.at[1], q.geo.at[2], _p); g.fx.burst(_p, q.def.kind === 'cell' ? 0x7fe6ff : 0xffc050, 2, 2, 0.3); }
      }
      const armed = m.guns.some((q) => !q.mod || !q.mod.broken);

      // куда идти
      let tx = 0, tz = 0, speed = 0, face = m.yaw;
      if (d.thief) {
        m.aggro = false;
        this.thief(m, dt, dx, dz);
        tx = _t.x; tz = _t.z; speed = _t.s;
        if (tx || tz) face = Math.atan2(-tx, -tz);
      } else if (m.aggro) {
        const gx = m.sees ? dx : m.lx - b.x, gz = m.sees ? dz : m.lz - b.z, gd = Math.hypot(gx, gz) || 1;
        tx = gx / gd; tz = gz / gd; speed = d.speed * m.slow;
        face = Math.atan2(-tx, -tz);
        if (armed && m.sees && d.keep) {
          if (dist < d.keep * 0.55) { tx = -tx; tz = -tz; speed *= 0.8; } else if (dist < d.keep) speed = 0;
        }
        if (!m.sees && gd < 1) speed = 0;
        // вплотную не лезет: останавливается там, откуда достаёт, и его видно целиком
        if (m.sees && !(armed && d.keep) && d2 < Math.max(d.reach * 0.7, b.r + 0.75)) speed = 0;
      } else if (d.boss) {
        // директор без дела возвращается на свой двор и стоит
        const gx = m.hx - b.x, gz = m.hz - b.z, gd = Math.hypot(gx, gz);
        if (gd > 3) { tx = gx / gd; tz = gz / gd; speed = d.speed * m.slow; face = Math.atan2(-tx, -tz); }
      } else if (d.post || m.post) {
        // охранник без дела идёт на свой пост (если тот на его этаже) и стоит, поводя головой из стороны в сторону
        const gx = m.hx - b.x, gz = m.hz - b.z, gd = Math.hypot(gx, gz);
        if (gd > 1 && Math.abs((m.hy ?? b.y) - b.y) < 1.5) { tx = gx / gd; tz = gz / gd; speed = d.speed * 0.5 * m.slow; face = Math.atan2(-tx, -tz); }
        else face = (m.pyaw ?? m.yaw) + Math.sin(m.age * 0.6 + i) * 1.1;
      } else if (m.leader) {
        // ведущий патруля идёт по кругу от точки к точке; не дошёл за 14 с — берёт следующую
        const pt = m.patrol, gx = pt.cx + Math.cos(pt.a) * PATROL.r - b.x, gz = pt.cz + Math.sin(pt.a) * PATROL.r - b.z, gd = Math.hypot(gx, gz);
        pt.legT += dt;
        if (gd < 2.5 || pt.legT > 14) { pt.a += 0.8 * pt.dir; pt.legT = 0; }
        else { tx = gx / gd; tz = gz / gd; speed = d.speed * 0.5 * m.slow; face = Math.atan2(-tx, -tz); }
      } else if (m.follow && !m.follow.dead) {
        // ведомый держится позади ведущего, сбоку от него
        const l = m.follow, s = Math.sin(l.yaw), c = Math.cos(l.yaw);
        const gx = l.body.x + s * 2.2 + c * m.slot * 1.5 - b.x, gz = l.body.z + c * 2.2 - s * m.slot * 1.5 - b.z, gd = Math.hypot(gx, gz);
        if (gd > 1) { tx = gx / gd; tz = gz / gd; speed = Math.min(d.speed * 0.8, MOBS[l.id].speed * (gd > 4 ? 1 : 0.5)) * m.slow; face = Math.atan2(-tx, -tz); }
        else face = l.yaw;
      } else {
        m.wanderT -= dt;
        // добытчик, остановившись, бурит: пыль из-под бура
        if (d.passive && Number.isNaN(m.wyaw) && dist < 40 && (m.digT = (m.digT || 0) - dt) <= 0) {
          m.digT = 0.35;
          Mobs.world(m, 0, 0.1, -1.2, _p);
          g.fx.burst(_p, 0x9a8a78, 3, 2.2, 0.5);
        }
        if (m.wanderT <= 0) {
          m.wanderT = 2 + Math.random() * 4; m.wyaw = Math.random() < 0.4 ? NaN : Math.random() * 6.283;
          // машина бродит не куда попало, а чаще в сторону игрока: она появилась далеко и приходит сама
          // (тяжёлая — настойчивее); добытчику и патрулю игрок безразличен
          const roam = d.heavy ? 0.6 : d.passive || m.patrol ? 0 : CFG_SPAWN.roam;
          if (roam && Math.random() < roam) { m.wanderT += 3; m.wyaw = Math.atan2(-dx, -dz) + (Math.random() - 0.5) * 1.4; }
          // …но к высадке без дела не подходит
          if (roam && !Number.isNaN(m.wyaw) && g.gen.centerDist(b.x - Math.sin(m.wyaw) * 12, b.z - Math.cos(m.wyaw) * 12) < CFG_SPAWN.safe + 6) m.wyaw = NaN;
        }
        if (!Number.isNaN(m.wyaw)) { tx = -Math.sin(m.wyaw); tz = -Math.cos(m.wyaw); speed = d.speed * (d.heavy ? 0.5 : 0.3) * m.slow; face = m.wyaw; }
      }
      // упёрся в стену — на время обходит её боком
      if (m.avoidT > 0 && !d.crush) {
        m.avoidT -= dt;
        const ax = -tz * m.avoid, az = tx * m.avoid;
        tx = tx * 0.2 + ax; tz = tz * 0.2 + az;
      }
      if (m.wind > 0 || m.charging) speed *= m.cast ? 0 : 0.25;
      if (stunned) { speed = 0; face = m.yaw; }

      // пока отлетает от удара — сама не идёт
      if (m.kx * m.kx + m.kz * m.kz > 0.25) speed = 0;
      const acc = Math.min(1, dt * 8);
      b.vx += (tx * speed + m.kx - b.vx) * acc;
      b.vz += (tz * speed + m.kz - b.vz) * acc;
      m.kx *= Math.max(0, 1 - dt * 4.5); m.kz *= Math.max(0, 1 - dt * 4.5);
      if (d.fly) {
        const want = stunned ? b.y - 1 : m.aggro ? (m.sees ? head.y - 0.3 : m.ly + 1.2) + Math.sin(m.age * 3 + i) * 0.5 + (d.keep ? 1.2 : 0) : b.y + Math.sin(m.age * 1.3 + i) * 0.5;
        b.vy += ((want - b.y) * 2.5 - b.vy) * Math.min(1, dt * 4);
        if (b.blocked) b.vy = 2.5;
      }
      // паук лезет по стене только к цели, которая выше него: иначе он забирается на каждое дерево на пути
      if (d.climb) b.climb = m.aggro && (m.sees ? pb.y : m.ly) > b.y + 0.6;
      const px = b.x, pz = b.z;
      moveBody(w, b, dt);
      const moved = Math.hypot(b.x - px, b.z - pz);
      m.moving += ((moved > dt * 0.3 ? 1 : 0) - m.moving) * Math.min(1, dt * 10);
      const was = m.walk;
      m.walk += moved / (MOB_MODELS[m.id].step * m.scale);
      this.animate(m, dt, dist, was);
      // тяжёлая машина ломает то, во что упёрлась, — деревья, склоны, стены
      if (d.crush && speed > 0.2 && (b.blocked || moved < speed * dt * 0.5) && (m.crushT = (m.crushT || 0) - dt) <= 0) {
        m.crushT = 0.3;
        g.crush?.(b.x + tx * 0.7, b.y, b.z + tz * 0.7, b.r + 0.3, b.h + 1);
      }
      if (speed > 0.5 && moved < speed * dt * 0.25) {
        m.stuckT += dt;
        if (m.stuckT > 0.35 && m.avoidT <= 0) { m.avoidT = 0.7 + Math.random() * 0.6; m.avoid = Math.random() < 0.5 ? 1 : -1; m.stuckT = 0; }
      } else m.stuckT = 0;
      let dyaw = face - m.yaw;
      dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      m.yaw += d.turn ? Math.max(-d.turn * dt, Math.min(d.turn * dt, dyaw)) : dyaw * Math.min(1, dt * 8);

      // атака вблизи: замах, потом удар, если игрок не ушёл
      m.atkT -= dt;
      if (stunned) m.wind = 0;
      else if (m.wind > 0) {
        m.wind -= dt;
        if (m.wind <= 0) {
          if (d2 < d.reach + 0.5 && Math.abs(dy) < 1.9 && !g.dead) {
            g.hurt(m.dmg, b.x, b.y + b.h * 0.6, b.z, { mob: m });
          }
          m.atkT = d.cd;
        }
      } else if (m.aggro && m.sees && m.atkT <= 0 && d2 < d.reach && Math.abs(dy) < 1.7 && !g.dead) {
        m.wind = 0.34;
        g.sfx.mobAttack(d.r > 0.45);
      }
      // орудия: у каждого свой заряд — видимый замах, потом снаряд с упреждением из его ствола
      m.charging = false;
      // прямые орудия директора бьют только в сторону, куда он повёрнут
      const inArc = !d.arc || Math.abs(Math.atan2(Math.sin(Math.atan2(-dx, -dz) - m.yaw), Math.cos(Math.atan2(-dx, -dz) - m.yaw))) < d.arc;
      for (const q of m.guns) {
        if (q.mod?.broken || q.feed?.broken) continue;
        if (stunned) { q.wind = 0; continue; }
        q.t -= dt;
        if (q.wind > 0) {
          q.wind -= dt;
          m.charging = true;
          if (q.wind <= 0) {
            const s = q.s, mz = q.mod?.geo.muzzle, low = s.boom || s.cloud;       // мины и шашки летят под ноги
            if (mz) Mobs.world(m, mz[0], mz[1], mz[2], _w); else { _w.x = b.x; _w.y = b.y + b.h * 0.75; _w.z = b.z; }
            // навесом можно и вслепую: по месту, где игрока видели в последний раз
            const blindly = s.lob && !m.sees, hx0 = blindly ? m.lx : head.x, hy0 = blindly ? m.ly + 1.6 : head.y, hz0 = blindly ? m.lz : head.z, pvx = blindly ? 0 : g.player.vel.x, pvz = blindly ? 0 : g.player.vel.z;
            let t = dist / s.speed;
            // в дыму машина без тепловой оптики бьёт наугад
            const miss = Math.max(m.blind ? MOD_FX.blindAim : MOD_FX.aim, !d.thermal && !s.lob && g.smokeK > 0.3 ? CLOUD.smoke.aim : 0), lead = s.lob ? 0.35 : 0.6;
            let ax = hx0 + pvx * t * lead - _w.x, az = hz0 + pvz * t * lead - _w.z;
            let ay = hy0 - (low ? 1.2 : 0.25) - _w.y + 0.5 * s.g * t * t;
            if (s.g > 0) {
              // снаряд с тяжестью: угол из уравнения полёта; lob — навесом (большой корень), иначе настильно
              const hd = Math.hypot(ax, az) || 1, hy = hy0 - (low ? 1.2 : 0.25) - _w.y, v2 = s.speed * s.speed;
              const disc = v2 * v2 - s.g * (s.g * hd * hd + 2 * hy * v2);
              const tan = disc < 0 ? 1 : (v2 + (s.lob ? 1 : -1) * Math.sqrt(disc)) / (s.g * hd);
              ay = tan * hd;
              if (s.lob) { t = hd / (s.speed / Math.hypot(1, tan)); ax = hx0 + pvx * t * lead - _w.x; az = hz0 + pvz * t * lead - _w.z; ay = tan * (Math.hypot(ax, az) || 1); }
            }
            const al = Math.hypot(ax, ay, az) || 1;
            ax = ax / al + (Math.random() * 2 - 1) * miss; ay = ay / al + (Math.random() * 2 - 1) * miss; az = az / al + (Math.random() * 2 - 1) * miss;
            const nl = Math.hypot(ax, ay, az) || 1;
            this.shoot(_w.x, _w.y, _w.z, (ax / nl) * s.speed, (ay / nl) * s.speed, (az / nl) * s.speed,
              { g: s.g, dmg: s.dmg * 1.17 ** m.level, from: m, color: s.color, size: s.size, boom: s.boom, blast: s.blast, cloud: s.cloud });
            if (low) g.sfx.cannon?.(dist); else g.sfx.mobShoot(dist);
            if (q.mod) q.mod.kick = 1;
            q.t = s.cd * (0.8 + Math.random() * 0.4);
          }
        } else if (m.aggro && (q.s.lob ? m.sees || m.lostT < 8 : m.sees && inArc) && q.t <= 0 && dist < q.s.range && dist > d.reach + 0.6 && !g.dead) {
          q.wind = q.s.wind || (q.s.boom ? 1.1 : 0.55);
          m.charging = true;
        }
      }
      // способности: машина замирает и готовится у всех на виду, потом делает своё
      m.cast = null;
      for (const q of m.abil) {
        if (q.mod?.broken) continue;
        if (stunned) { q.wind = 0; continue; }
        const a = q.a;
        q.t -= dt;
        if (q.wind > 0) {
          q.wind -= dt;
          m.cast = q; m.charging = true;
          if (a.kind === 'emp' && q.mod) { m.arcT = Math.max(m.arcT, 0.12); m.arc = q.mod.geo.at; }      // излучатель искрит, пока копит заряд
          if (q.wind <= 0) { this.cast(m, q, dist); if (q.mod) q.mod.kick = 1; q.t = a.cd * (0.85 + Math.random() * 0.3); }
        } else if (!m.cast && m.aggro && q.t <= 0 && dist < a.range && !g.dead
          && (a.kind === 'quake' ? m.sees && Math.abs(dy) < 3 : a.kind === 'summon' ? this.list.reduce((n, o) => n + (o.parent === m && !o.dead ? 1 : 0), 0) < a.max : a.kind === 'call' ? m.sees && !m.blind : true)) {
          q.wind = a.wind;
          m.cast = q; m.charging = true;
          _p.x = b.x; _p.y = b.y + b.h + 0.7; _p.z = b.z;
          g.fx.popup({ quake: 'SLAM!', summon: 'LAUNCHING', call: 'CALLING BACKUP', emp: 'CHARGING EMP' }[a.kind], _p, a.kind === 'quake' ? '#ffb020' : '#d9a0ff', 1.3);
          g.sfx.mobAlert(dist * 0.5);
        }
      }
      m.k = w.brightness(b.x, b.y + b.h * 0.6, b.z, g.sky.lum);
    }

    // не стоят друг в друге и в игроке
    const L = this.list;
    for (const m of L) {
      const a = m.body, dx = a.x - pb.x, dz = a.z - pb.z, min = a.r + pb.r + 0.25, d2 = dx * dx + dz * dz;
      if (m.d.boss || d2 > min * min || d2 < 1e-6 || a.y > pb.y + pb.h || a.y + a.h < pb.y) continue;
      const dd = Math.sqrt(d2), push = (min - dd) * Math.min(1, dt * 10) * 20;
      a.vx += (dx / dd) * push; a.vz += (dz / dd) * push;
    }
    for (let i = 0; i < L.length; i++) {
      for (let j = i + 1; j < L.length; j++) {
        const a = L[i].body, c = L[j].body, dx = c.x - a.x, dz = c.z - a.z, min = a.r + c.r;
        const d2 = dx * dx + dz * dz;
        if (d2 > min * min || d2 < 1e-6 || Math.abs(a.y - c.y) > 1.2) continue;
        const dd = Math.sqrt(d2), push = (min - dd) * 0.5 * Math.min(1, dt * 10);
        a.vx -= (dx / dd) * push * 20; a.vz -= (dz / dd) * push * 20;
        c.vx += (dx / dd) * push * 20; c.vz += (dz / dd) * push * 20;
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) if ((this.rings[i].t += dt) > RING_T) this.rings.splice(i, 1);
    this.updateShots(dt);
    this.stepDebris(dt);
  }

  // Способность сработала.
  cast(m, q, dist) {
    const g = this.game, a = q.a, b = m.body, pb = g.player.body;
    if (a.kind === 'quake') {
      this.rings.push({ x: b.x, y: b.y + 0.15, z: b.z, r: a.r, t: 0 });
      _p.x = b.x; _p.y = b.y + 0.3; _p.z = b.z;
      g.fx.burst(_p, 0x8a7a66, 26, 9, 1.6);
      g.sfx.quake?.(dist);
      g.quake?.(m, a, dist);
    } else if (a.kind === 'summon') {
      const at = q.mod?.geo.muzzle || [0, m.d.h, 0];
      Mobs.world(m, at[0], at[1], at[2], _w);
      const d = MOBS[a.id], c = this.spawn(a.id, _w.x, _w.y, _w.z, m.level, armorIn(d, g.gen.beltAt(b.x, b.z)));
      c.parent = m; c.aggro = true; c.lx = pb.x; c.ly = pb.y; c.lz = pb.z;
      g.fx.burst(_w, 0xffb020, 8, 3, 0.6);
      g.sfx.launch?.(dist);
      g.abilHint?.('summon');
    } else if (a.kind === 'call') g.heavyCall?.(m, a);
    else if (a.kind === 'emp') {
      const at = q.mod?.geo.at || [0, m.d.h, 0];
      Mobs.world(m, at[0], at[1], at[2], _w);
      this.rings.push({ x: b.x, y: _w.y, z: b.z, r: a.r, t: 0, emp: true });
      g.fx.burst(_w, 0x9fc8ff, 20, 10, 0.8);
      g.emp?.(m, a, dist);
    }
  }

  updateShots(dt) {
    const g = this.game, w = g.world, head = g.player.head, pb = g.player.body;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.life -= dt;
      s.vy -= s.g * dt;
      _a.x = s.x; _a.y = s.y; _a.z = s.z;
      const sp = Math.hypot(s.vx, s.vy, s.vz), len = sp * dt;
      _b.x = s.x + s.vx * dt; _b.y = s.y + s.vy * dt; _b.z = s.z + s.vz * dt;
      let gone = s.life <= 0;
      if (!gone && w.raycast(s.x, s.y, s.z, s.vx / sp, s.vy / sp, s.vz / sp, len, 'solid', _ray).hit) {
        gone = true;
        _p.x = s.x + (s.vx / sp) * _ray.t; _p.y = s.y + (s.vy / sp) * _ray.t; _p.z = s.z + (s.vz / sp) * _ray.t;
        if (s.cloud) g.cloud?.(s.cloud, _p.x, _p.y + 0.4, _p.z); else if (s.boom) g.explode(_p.x, _p.y, _p.z, s); else g.fx.burst(_p, s.color, 5, 2, 0.6);
      }
      if (!gone && !g.dead) {
        // игрок: голова и корпус
        _p.x = head.x; _p.y = head.y; _p.z = head.z;
        let hit = distToSegSq(_p, _a, _b) < 0.3 * 0.3;
        _p.x = pb.x; _p.y = (pb.y + head.y) * 0.5; _p.z = pb.z;
        if (!hit) hit = distToSegSq(_p, _a, _b) < 0.42 * 0.42;
        if (hit) {
          if (s.cloud) g.cloud?.(s.cloud, s.x, pb.y + 0.6, s.z); else if (s.boom) g.explode(s.x, s.y, s.z, s); else g.hurt(s.dmg, s.sx, s.sy, s.sz, { shot: true, mob: s.from, px: s.x, py: s.y, pz: s.z });
          gone = true;
        }
      }
      if (gone) { this.shots.splice(i, 1); continue; }
      s.x = _b.x; s.y = _b.y; s.z = _b.z;
    }
  }

  // Матрица «стоит в (x, y, z), смотрит по курсу yaw, растянут в s раз» → _e.
  static pose(x, y, z, yaw, s = 1) {
    const c = Math.cos(yaw) * s, n = Math.sin(yaw) * s;
    _e[0] = c; _e[1] = 0; _e[2] = -n; _e[3] = 0;
    _e[4] = 0; _e[5] = s; _e[6] = 0; _e[7] = 0;
    _e[8] = n; _e[9] = 0; _e[10] = c; _e[11] = 0;
    _e[12] = x; _e[13] = y; _e[14] = z; _e[15] = 1;
    return _e;
  }

  // Одна машина. die — запись из dying, если она убита и падает.
  drawMob(m, now, die) {
    const lit = this.lit, glow = this.glow, b = m.body, d = m.d, model = MOB_MODELS[m.id], S = m.scale, head = this.game.head;
    const near = (head.x - b.x) ** 2 + (head.z - b.z) ** 2 < ANIM.far * ANIM.far;
    const stunned = m.stun > 0 && !die;
    const wind = m.wind > 0 && !die ? 1 - m.wind / 0.34 : 0, swing = Math.sin(wind * Math.PI);
    // замах: рывок вперёд с наклоном
    const lunge = swing * 0.35;
    // перед ударом в землю машина приседает, поднимается на ногах и падает всем весом
    let lift = 0;
    if (m.cast?.a.kind === 'quake' && !die) { const f = 1 - m.cast.wind / m.cast.a.wind; lift = f < 0.2 ? -0.25 * (f / 0.2) : f < 0.8 ? -0.25 + 1.0 * Math.sin(((f - 0.2) / 0.6) * Math.PI * 0.5) : 0.75 * (1 - (f - 0.8) / 0.2) ** 2; }
    // bob — корпус проседает, когда ноги расставлены; sag — когда они подломлены (замыкание, гибель)
    let pitch = m.tp + m.fp - swing * 0.22, roll = m.tr + m.fr, bob = 0, sag = 0;
    const mv = die ? 0 : m.moving, ph0 = m.walk * 6.283;
    if (model.bob) { bob = model.bob * (1 - Math.cos(model.swing * Math.sin(ph0))) * mv; roll += Math.sin(ph0) * model.sway * mv; }
    if (m.alertT > 0 && !die) lift += Math.sin((1 - m.alertT / ANIM.alert) * Math.PI) * 0.1 * model.hipY;
    // стоя на месте, машина чуть покачивается на ногах; готовя выстрел — отклоняется назад
    if (!die && !stunned && !d.fly) { sag += (0.5 + 0.5 * Math.sin(now * 1.7 + m.seed)) * 0.014 * model.hipY * (1 - mv); if (m.charging) pitch += 0.035; }
    if (stunned) { pitch -= 0.1; sag += model.hipY * 0.07; roll += Math.sin(now * 61 + m.seed) * 0.012; }
    if (m.slow < 1 && !d.fly) { roll += 0.05; sag += model.hipY * 0.03; }      // без привода ног машина кособочится
    if (die) {
      // тяжёлая сначала трясётся, потом падает; обычная валится сразу
      const f = die.T > 1 ? Math.max(0, (die.t - (die.T - 0.7)) / 0.7) : die.t / die.T, sh = (1 - f) * (die.T > 1 ? 0.03 : 0.012), cr = f * f;
      pitch += die.dir * cr * 0.9 + Math.sin(now * 70 + m.seed) * sh; roll += die.side * cr * 0.3 + Math.sin(now * 53 + m.seed) * sh;
      sag += model.hipY * (1 - Math.cos(cr * 1.1));
    }
    const e = Mobs.pose(b.x - Math.sin(m.yaw) * lunge, b.y + (d.fly ? FLY_Y : 0) + lift * S, b.z - Math.cos(m.yaw) * lunge, m.yaw, S);
    // ноги стоят на земле, корпус проседает и качается на тазу
    joint(_eb, e, 0, model.hipY - bob - sag, 0, pitch, 0, roll);
    shift(_eb, 0, -model.hipY, 0);
    const hurt = m.hitT > 0;
    const tint = hurt ? HURT : m.tint ? WHITE : null, mix = hurt ? 0.7 : m.tint || 0, K = m.k * (1 - 0.1 * m.stage);      // побитая машина закопчена
    lit.boxes(_eb, near ? model.body : model.far, K, tint, mix);
    if (near) for (let i = m.stage; i < 2; i++) lit.boxes(_eb, model.trim[i], K, tint, mix);
    if (model.legs.length) {
      _el.set(e);
      shift(_el, 0, -bob - sag, 0);
      // на сколько подломлены колени, чтобы ступни остались на земле
      const A = model.swing, cr = Math.acos(Math.max(0, 1 - sag / model.hipY));
      for (const l of model.legs) {
        const ph = ph0 + l.ph * 6.283, sn = Math.sin(ph) * mv, up = Math.max(0, Math.cos(ph)) * mv;
        if (l.kind === 'walk') {
          // бедро качается вперёд-назад; пока нога идёт вперёд, колено согнуто и ступня над землёй
          joint(_l1, _el, l.hip[0], l.hip[1], l.hip[2], A * sn + up * A * 0.8 + cr, 0, 0);
          lit.boxes(_l1, l.up, K, tint, mix);
          joint(_l2, _l1, l.knee[0], l.knee[1], l.knee[2], -up * A * 2.2 - cr * 2, 0, 0);
          lit.boxes(_l2, l.low, K, tint, mix);
        } else {
          // бедро ходит вокруг вертикали и поднимается; голень остаётся отвесной
          const rz = l.s * (up * 0.45 + Math.asin(Math.min(1, (bob + sag) / l.len)));
          joint(_l1, _el, l.hip[0], l.hip[1], l.hip[2], 0, l.s * A * sn, rz);
          lit.boxes(_l1, l.up, K, tint, mix);
          joint(_l2, _l1, l.knee[0], l.knee[1], l.knee[2], 0, 0, -rz);
          lit.boxes(_l2, l.low, K, tint, mix);
        }
      }
    }
    // винты вертятся (у замкнутой машины стоят)
    for (let i = 0; i < model.rotors.length; i++) {
      const r = model.rotors[i];
      joint(_l1, _eb, r[0], r[1], r[2], 0, (stunned ? 0 : now * 34) * (i % 2 ? -1 : 1) + i, 0);
      lit.put(_l1, 0, 0, 0, r[3] * 2, 0.012, 0.05, 0.36, 0.4, 0.44, K);
      lit.put(_l1, 0, 0, 0, 0.05, 0.012, r[3] * 2, 0.36, 0.4, 0.44, K);
      lit.put(_l1, 0, -0.03, 0, 0.04, 0.05, 0.04, 0.14, 0.15, 0.18, K);
    }
    for (const sp of model.spins) {
      joint(_l1, _eb, sp.at[0], sp.at[1], sp.at[2], 0, 0, stunned || die ? m.seed : now * 16);
      lit.boxes(_l1, sp.lit, K, tint, mix);
    }
    // глаза: вспыхивают, когда машина заметила игрока; гаснут при замыкании; у добитой мерцают
    if (model.eyes) glow.boxes(_eb, model.eyes, die || stunned ? 0.25 : (m.charging ? 1.8 : 1) * (m.alertT > 0 ? 1 + 2 * (m.alertT / ANIM.alert) : 1) * (m.stage > 1 && Math.sin(now * 47 + m.seed * 9) > 0.55 ? 0.25 : 1));
    // ведущий патруля: антенна с лампой — жёлтая, пока спокоен, красная и мигает, пока вызывает подмогу
    if (m.leader && !die) {
      const top = Math.max(b.h, model.precise ? model.top * m.scale : 0) / m.scale, pt = m.patrol, call = pt.callT > 0 && !pt.called;
      lit.box(_eb, 0.16, top + 0.3, 0.1, 0.03, 0.6, 0.03, 0x3c444c, m.k);
      glow.box(_eb, 0.16, top + 0.64, 0.1, 0.1, 0.1, 0.1, call ? 0xff4030 : pt.called ? 0x555555 : 0xffd24a, call ? (Math.sin(now * 24) > 0 ? 2 : 0.3) : 1);
    }
    // краденое видно в кузове сборщика
    if (m.bag) for (let j = 0; j < m.bag.length; j++) lit.box(_eb, ((j % 2) - 0.5) * 0.18, 0.43 + Math.floor(j / 4) * 0.11, (Math.floor(j / 2) % 2) * 0.22, 0.15, 0.1, 0.18, ITEMS[m.bag[j].id].color, m.k);
    // модули: целые — как есть, выбитые — обгорелый пенёк; ячейка мерцает
    for (const q of m.mods) {
      const geo = q.geo, bb = geo.bb;
      if (q.broken) { if (geo.stump) lit.boxes(_eb, geo.stump, K * 0.8); continue; }
      let em = _eb;
      if (q.kick > 0 && geo.kick) {
        // отдача: ствол отходит от дульного среза и возвращается
        const kk = q.kick * q.kick;
        _em.set(_eb); em = shift(_em, geo.kick[0] * kk, geo.kick[1] * kk, geo.kick[2] * kk);
      } else if ((geo.scan && Math.abs(m.scan) > 0.01) || (geo.spin && !stunned && !die)) {
        // оптика водит по сторонам; излучатель и антенна вертятся, перед делом — быстро
        em = shift(joint(_em, _eb, bb[0], bb[1], bb[2], 0, geo.scan ? m.scan : now * (m.cast && m.cast.mod === q ? 9 : 1.4), 0), -bb[0], -bb[1], -bb[2]);
      }
      lit.boxes(em, geo.lit, K, tint, mix);
      // модуль, которым машина сейчас что-то делает, часто мигает: по нему и стрелять
      if (geo.glow) glow.boxes(em, geo.glow, die ? 0.3 : m.stun > 0 ? 0.25 : m.cast && m.cast.mod === q ? (Math.sin(now * 26) > 0 ? 2.6 : 0.5) : q.def.kind === 'cell' ? 0.9 + 0.5 * Math.sin(now * 7 + b.x) : m.charging ? 1.8 : 1);
    }
    if (die) return;
    // полоска здоровья над раненым врагом
    if (m.hp < m.max) {
      const f = Math.max(0, m.hp / m.max), yy = (Math.max(b.h, model.precise ? model.top * m.scale : 0) + 0.3) / m.scale;
      const bw = m.d.boss ? 3.4 : m.d.heavy ? 1.8 : 0.6, bh = m.d.boss ? 0.16 : m.d.heavy ? 0.09 : 0.04;
      glow.put(e, 0, yy, 0, bw + 0.02, bh + 0.01, 0.02, 0.05, 0.05, 0.05);
      glow.put(e, (f - 1) * bw * 0.5, yy, 0, bw * f, bh, 0.03, 1 - f * 0.7, 0.2 + f * 0.7, 0.15);
    }
    // заряд перед выстрелом — у дульного среза того ствола, что стреляет
    for (const q of m.guns) {
      if (q.wind <= 0) continue;
      const full = q.s.wind || (q.s.boom ? 1.1 : 0.55), c = rgbOf(q.s.color), s = ((1 - q.wind / full) * 0.16 + 0.04) * (q.s.boom ? 2.6 : 1), mz = q.mod?.geo.muzzle;
      if (mz) glow.put(_eb, mz[0], mz[1], mz[2] - 0.04, s, s, s, c[0], c[1], c[2], 1.4);
      else glow.put(_eb, 0, (b.h * 0.75) / m.scale, -m.d.r * 1.3, s, s, s, c[0], c[1], c[2], 1.4);
      // луч прицела стрелка: от дульного среза к игроку, всё время замаха; под конец мигает
      if (q.s.beam && mz && m.sees) {
        const head = this.game.head, left = q.wind / full;
        Mobs.world(m, mz[0], mz[1], mz[2], _w);
        // луч идёт в грудь и обрывается за полтора метра до игрока: вплотную к глазам он закрыл бы пол-экрана
        _w2.x = head.x; _w2.y = head.y - 0.45; _w2.z = head.z;
        const bl = Math.hypot(_w2.x - _w.x, _w2.y - _w.y, _w2.z - _w.z), cut = Math.max(0, 1 - 1.5 / (bl || 1));
        _w2.x = _w.x + (_w2.x - _w.x) * cut; _w2.y = _w.y + (_w2.y - _w.y) * cut; _w2.z = _w.z + (_w2.z - _w.z) * cut;
        if (left > 0.3 || Math.sin(now * 50) > 0) this.beam(_w, _w2, 0.02 + 0.03 * (1 - left), c[0], c[1], c[2], 1.2 + 1.6 * (1 - left));
      }
    }
    // дуга: из ячейки бьёт в корпус и в землю, каждый кадр по-новому
    if (m.arcT > 0 && m.arc) {
      Mobs.world(m, m.arc[0], m.arc[1], m.arc[2], _w);
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * 6.283, r = model.rad * (0.5 + Math.random() * 0.9);
        Mobs.world(m, Math.cos(a) * r, i === 0 ? 0 : Math.random() * model.top, Math.sin(a) * r, _w2);
        this.bolt(_w, _w2, 0.5 + Math.random() * 0.5);
      }
    }
  }

  draw(now) {
    const lit = this.lit, glow = this.glow;
    for (const m of this.list) if (!m.dead) this.drawMob(m, now, null);
    for (const q of this.dying) this.drawMob(q.m, now, q);
    // обломки: в последние мгновения съёживаются
    for (const p of this.debris) {
      const left = p.life - p.t;
      lit.boxes(tumble(_ed, p, p.s * (left < 0.4 ? left / 0.4 : 1)), p.list, p.k);
    }
    // крошечные дуги по узлу, в который только что попали (см. damage): по граням его габарита, обращённым к
    // игроку (внутри узла и за ним дугу не видно), каждый кадр по-новому
    const head = this.game.head;
    for (const m of this.list) {
      if (m.dead || !(m.nickT > 0) || !m.nick) continue;
      const bb = m.nick.bb, b = m.body, c = Math.cos(m.yaw), n = Math.sin(m.yaw), inv = 1 / m.scale;
      // где игрок — в осях модели, от середины узла
      const px = head.x - b.x, py = head.y - b.y - (m.d.fly ? FLY_Y : 0), pz = head.z - b.z;
      const vx = Math.abs((px * c - pz * n) * inv - bb[0]), sx = (px * c - pz * n) * inv > bb[0] ? 1 : -1;
      const vy = Math.abs(py * inv - bb[1]), sy = py * inv > bb[1] ? 1 : -1;
      const vz = Math.abs((px * n + pz * c) * inv - bb[2]), sz = (px * n + pz * c) * inv > bb[2] ? 1 : -1;
      const pt = (ax, out) => {
        let x = (Math.random() * 2 - 1) * bb[3], y = (Math.random() * 2 - 1) * bb[4], z = (Math.random() * 2 - 1) * bb[5];
        if (ax === 0) x = sx * (bb[3] + 0.04); else if (ax === 1) y = sy * (bb[4] + 0.04); else z = sz * (bb[5] + 0.04);
        return Mobs.world(m, bb[0] + x, bb[1] + y, bb[2] + z, out);
      };
      for (let i = 0; i < m.nickN; i++) {
        // грань — чаще та, что смотрит на игрока прямее
        const r = Math.random() * (vx + vy + vz), ax = r < vx ? 0 : r < vx + vy ? 1 : 2;
        this.bolt(pt(ax, _w), pt(ax, _w2), 0.8 + Math.random() * 0.5, 0.5);
      }
    }
    // волна от удара в землю (и от импульса): кольцо, которое расходится до своего радиуса и гаснет
    for (const q of this.rings) {
      const f = q.t / RING_T, r = q.r * (1 - (1 - f) * (1 - f)), n = 28, k = (1 - f) * 2, seg = (r * 6.283) / n * 0.7;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283, e = Mobs.pose(q.x + Math.cos(a) * r, q.y, q.z + Math.sin(a) * r, -a, 1);
        if (q.emp) glow.put(e, 0, 0, 0, 0.06, 0.5, seg, 0.4, 0.65, 1, k); else glow.put(e, 0, 0, 0, 0.14, 0.1, seg, 1, 0.72, 0.25, k);
      }
    }
    for (const s of this.shots) {
      const c = rgbOf(s.color);
      {
        const e = Mobs.pose(s.x, s.y, s.z, now * 9, 1);
        glow.put(e, 0, 0, 0, s.size, s.size, s.size, c[0], c[1], c[2], 1.3);
        glow.put(e, 0, 0, 0, s.size * 1.7, s.size * 0.5, s.size * 0.5, c[0], c[1], c[2], 0.6);
      }
    }
  }

  // Молния из a в b: ломаная из светящихся отрезков.
  // w — толщина: 1 — дуга силовой ячейки, меньше — искра по узлу.
  // Прямой светящийся луч от a до b толщиной w.
  beam(a, b, w, r, g, bl, k) {
    let zx = b.x - a.x, zy = b.y - a.y, zz = b.z - a.z;
    const l = Math.hypot(zx, zy, zz) || 1e-6;
    zx /= l; zy /= l; zz /= l;
    let xx = zz, xz = -zx;
    const hl = Math.hypot(xx, xz);
    if (hl < 1e-4) { xx = 1; xz = 0; } else { xx /= hl; xz /= hl; }
    _e[0] = xx; _e[1] = 0; _e[2] = xz; _e[3] = 0;
    _e[4] = zy * xz; _e[5] = zz * xx - zx * xz; _e[6] = -zy * xx; _e[7] = 0;
    _e[8] = zx; _e[9] = zy; _e[10] = zz; _e[11] = 0;
    _e[12] = (a.x + b.x) / 2; _e[13] = (a.y + b.y) / 2; _e[14] = (a.z + b.z) / 2; _e[15] = 1;
    this.glow.put(_e, 0, 0, 0, w, w, l, r, g, bl, k);
  }

  bolt(a, b, k, w = 1) {
    const N = 4, glow = this.glow;
    let px = a.x, py = a.y, pz = a.z;
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), j = len * 0.22;
    for (let i = 1; i <= N; i++) {
      const f = i / N, last = i === N;
      const qx = a.x + (b.x - a.x) * f + (last ? 0 : (Math.random() * 2 - 1) * j);
      const qy = a.y + (b.y - a.y) * f + (last ? 0 : (Math.random() * 2 - 1) * j);
      const qz = a.z + (b.z - a.z) * f + (last ? 0 : (Math.random() * 2 - 1) * j);
      // отрезок: ось Z — вдоль него
      let zx = qx - px, zy = qy - py, zz = qz - pz;
      const l = Math.hypot(zx, zy, zz) || 1e-6;
      zx /= l; zy /= l; zz /= l;
      let xx = zz, xz = -zx;
      const hl = Math.hypot(xx, xz);
      if (hl < 1e-4) { xx = 1; xz = 0; } else { xx /= hl; xz /= hl; }
      _e[0] = xx; _e[1] = 0; _e[2] = xz; _e[3] = 0;
      _e[4] = zy * xz; _e[5] = zz * xx - zx * xz; _e[6] = -zy * xx; _e[7] = 0;
      _e[8] = zx; _e[9] = zy; _e[10] = zz; _e[11] = 0;
      _e[12] = (px + qx) / 2; _e[13] = (py + qy) / 2; _e[14] = (pz + qz) / 2; _e[15] = 1;
      glow.put(_e, 0, 0, 0, 0.03 * w, 0.03 * w, l, 0.85, 0.97, 1, 3 * k);
      glow.put(_e, 0, 0, 0, 0.09 * w, 0.09 * w, l, 0.2, 0.55, 1, 0.9 * k);
      px = qx; py = qy; pz = qz;
    }
  }
}
