import { Body } from './phys.js';
import { ST, exposure, meterStep, heard, hiddenIn, bushBlocks } from './stealth.js';
import { rng, hash, rotX, rotZ } from './rnd.js';
import { DISTRICT, ZONES, NODE, zoneAt, toWorldX, toWorldZ, footprint, groundBase, quarter, blockedAt, onPlaces } from './citygen.js';
import { NAV } from './nav.js';
import { roofRoute } from './roofs.js';
import { QUARTER, floorY, LOT } from './consts.js';

// Машины района: где стоят и ходят, что видят и слышат, как нападают. Модуль без three.js и DOM: тот же код
// считает бой и скрытность в node (проверки и боты) и в игре.
//
// На улицах — патрули часовых (ведущий с антенной зовёт подмогу) и дроны, во дворах и квартирах — ползуны, на
// фасадах — наблюдатели: камера сама не опасна, но поднимает тревогу района. Места — по зерну; убитые остаются
// убитыми (save.dead).
//
// Машина всегда в одном из состояний:
//   idle    — стоит, бродит по двору или идёт своим маршрутом;
//   suspect — насторожилась (шкала замеченности выше ST.suspect или услышала шум): идёт проверить место;
//   alert   — увидела: нападает, пока видит, и ещё LOSE секунд помнит, где игрок;
//   search  — потеряла: стоит на последнем известном месте и оглядывается;
//   back    — возвращается на своё место.
// Патруль и дрон вдали от игрока едут «по рельсам» — без тела и столкновений; тело появляется, когда машина
// сходит с маршрута.
//
// Мир даёт игра (env): { solids, nav, base(x, z), lightAt(x, y, z), bushes() → [Float32Array], player: { x, y, z,
// eye — высота головы над ногами, speed, lamp, dead }, hurt(dmg, x, y, z, kind), drop(id, n, x, y, z),
// event(kind, robot, data) — звуки и вспышки; необязательные: night() — ночь ли (машины настороже),
// doors(x, y, z, rad) → [{ id, x, y, z — середина дверного проёма, nx, nz — нормаль полотна, breakable, out — дверь
// на улицу, shut() —
// закрыта ли, hit(dmg, cls) → true, если выбита }] — двери рядом на этой высоте: машина в погоне идёт к закрытой,
// что стоит на пути, и выбивает её, а потеряв игрока, заглядывает в ближние;
// barrier(robot) → { x, y, z — куда встать, near — с какого расстояния бить, hit(dmg, cls) } | null — дверь или щит
// убежища, за которыми скрылся игрок }.

const TAU = Math.PI * 2;
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
const angDiff = (a, b) => ((a - b + Math.PI) % TAU + TAU) % TAU - Math.PI;
const turnTo = (yaw, want, max) => { const d = angDiff(want, yaw); return yaw + (d > max ? max : d < -max ? -max : d); };

// hp; dmg, reach, cd, wind — удар; speed и slow — бег и шаг; sight — как далеко видит, fov — половина поля зрения,
// рад; eye — высота глаза; turn — рад/с; armor — класс брони; shot — орудие; mods — модули, которые можно выбить:
// at — середина в осях машины (нос в −Z), r — радиус попадания, body — доля урона корпусу.
export const ROBOTS = {
  crawler: { name: 'Scrap crawler', hp: 36, dmg: 8, r: 0.33, h: 0.6, eye: 0.42, speed: 4.2, slow: 1.1, reach: 1.35, cd: 1.1, wind: 0.34, sight: 16, fov: 0.95, turn: 5, armor: 0, scale: 0.8,
    drops: [['iron', 2, 0.95], ['nails', 3, 0.55], ['wire', 1, 0.35], ['spring', 1, 0.25], ['lead', 1, 0.2]] },
  drone: { name: 'Scavenger drone', fly: true, hp: 20, dmg: 5, r: 0.3, h: 0.36, eye: 0.15, speed: 5.5, slow: 2.4, reach: 1.1, cd: 1.5, wind: 0.3, sight: 26, fov: 1.15, turn: 4, armor: 0, scale: 1,
    drops: [['electronics', 1, 0.6], ['wire', 1, 0.5], ['plastic', 1, 0.5]] },
  sentry: { name: 'Sentry', hp: 90, dmg: 16, r: 0.33, h: 1.7, eye: 1.5, speed: 3.0, slow: 1.3, reach: 1.6, cd: 1.6, wind: 0.4, sight: 34, fov: 0.96, turn: 3, armor: 0, scale: 1, keep: 11,
    shot: { dmg: 14, speed: 38, cd: 1.3, range: 30, wind: 0.6, spread: 0.022 },
    mods: [{ id: 'gun', kind: 'gun', name: 'Gun', hp: 24, body: 0.35, at: [0.34, 1.2, -0.25], r: 0.2 }, { id: 'optics', kind: 'optics', name: 'Optics', hp: 16, body: 1.6, at: [0, 1.5, -0.02], r: 0.2 },
      { id: 'cell', kind: 'cell', name: 'Power cell', hp: 22, body: 2.5, at: [-0.17, 1.47, 0.2], r: 0.15 }],
    drops: [['iron', 3, 1], ['nails', 4, 0.5], ['ammo9', 5, 0.7], ['casing', 4, 0.5], ['lead', 1, 0.4], ['powder', 1, 0.3], ['primer', 3, 0.3], ['electronics', 1, 0.5]] },
  // --- район 1, класс брони 1: свинцовая пуля и кухонный нож оставляют пятую часть урона. look — чья модель.
  warden: { name: 'Warden', look: 'sentry', breach: true, hp: 120, dmg: 20, r: 0.33, h: 1.7, eye: 1.5, speed: 3.2, slow: 1.3, reach: 1.6, cd: 1.5, wind: 0.4, sight: 36, fov: 0.96, turn: 3, armor: 1, scale: 1, keep: 12,
    shot: { dmg: 18, speed: 42, cd: 1.1, range: 32, wind: 0.55, spread: 0.02 },
    mods: [{ id: 'gun', kind: 'gun', name: 'Gun', hp: 30, body: 0.35, at: [0.34, 1.2, -0.25], r: 0.2 }, { id: 'optics', kind: 'optics', name: 'Optics', hp: 20, body: 1.6, at: [0, 1.5, -0.02], r: 0.2 },
      { id: 'cell', kind: 'cell', name: 'Power cell', hp: 26, body: 2.5, at: [-0.17, 1.47, 0.2], r: 0.15 }],
    drops: [['iron', 3, 1], ['gunparts', 1, 0.45], ['lead', 2, 0.75], ['ammo9j', 4, 0.5], ['ammo9', 4, 0.5], ['ammo76', 3, 0.25], ['powder', 1, 0.5], ['primer', 6, 0.5], ['casing', 5, 0.5], ['electronics', 1, 0.5]] },
  hunter: { name: 'Hunter', look: 'crawler', hp: 70, dmg: 16, r: 0.4, h: 0.75, eye: 0.52, speed: 6.2, slow: 1.6, reach: 1.5, cd: 0.9, wind: 0.3, sight: 24, fov: 1.1, turn: 6, armor: 1, scale: 1.25,
    // оптика — сенсорный блок на голове (выбита — слепнет), ячейка — пластина на спине (сзади и сверху)
    mods: [{ id: 'optics', kind: 'optics', name: 'Optics', hp: 16, body: 1.6, at: [0, 0.51, -0.4], r: 0.13 }, { id: 'cell', kind: 'cell', name: 'Power cell', hp: 24, body: 2.5, at: [0, 0.555, 0.22], r: 0.14 }],
    drops: [['iron', 3, 0.9], ['sheet', 1, 0.5], ['spring', 2, 0.5], ['wire', 2, 0.4]] },
  guard: { name: 'Guard android', look: 'sentry', hp: 100, dmg: 14, r: 0.3, h: 1.6, eye: 1.4, speed: 3.8, slow: 1.4, reach: 1.5, cd: 1.3, wind: 0.35, sight: 30, fov: 1.05, turn: 4, armor: 1, scale: 0.92, keep: 7,
    shot: { dmg: 9, speed: 44, cd: 0.45, range: 26, wind: 0.4, spread: 0.035 },
    mods: [{ id: 'gun', kind: 'gun', name: 'Gun', hp: 22, body: 0.35, at: [0.34, 1.2, -0.25], r: 0.2 }, { id: 'optics', kind: 'optics', name: 'Optics', hp: 16, body: 1.6, at: [0, 1.5, -0.02], r: 0.2 },
      { id: 'cell', kind: 'cell', name: 'Power cell', hp: 20, body: 2.5, at: [-0.17, 1.47, 0.2], r: 0.15 }],
    drops: [['ammo9j', 5, 0.75], ['gunparts', 1, 0.6], ['electronics', 1, 0.6], ['iron', 2, 0.8], ['primer', 6, 0.45], ['casing', 4, 0.5], ['lead', 1, 0.4]] },
  // --- район 2, класс 2: оболочечная пуля и стальной клинок оставляют пятую часть, свинец — двадцать пятую.
  enforcer: { name: 'Enforcer', look: 'sentry', breach: true, hp: 170, dmg: 24, r: 0.34, h: 1.75, eye: 1.55, speed: 3.4, slow: 1.3, reach: 1.6, cd: 1.3, wind: 0.4, sight: 40, fov: 1.0, turn: 3.4, armor: 2, scale: 1.08, keep: 15,
    shot: { dmg: 15, speed: 50, cd: 0.55, range: 36, wind: 0.45, spread: 0.024 },
    mods: [{ id: 'gun', kind: 'gun', name: 'Gun', hp: 36, body: 0.35, at: [0.34, 1.2, -0.25], r: 0.2 }, { id: 'optics', kind: 'optics', name: 'Optics', hp: 24, body: 1.6, at: [0, 1.5, -0.02], r: 0.2 },
      { id: 'cell', kind: 'cell', name: 'Power cell', hp: 30, body: 2.5, at: [-0.17, 1.47, 0.2], r: 0.15 }],
    drops: [['iron', 3, 1], ['sheet', 1, 0.6], ['gunparts', 1, 0.5], ['electronics', 2, 0.6], ['ammo9j', 4, 0.5], ['ammo9c', 3, 0.5], ['ammo76c', 3, 0.35], ['lead', 2, 0.6], ['powder', 2, 0.5], ['primer', 6, 0.5], ['casing', 5, 0.5]] },
  // снайпер на крыше башни: стоит на месте, водит оптикой, перед выстрелом светит лучом в цель
  marksman: { name: 'Marksman', fixed: true, perch: true, hp: 60, dmg: 0, r: 0.24, h: 0.34, eye: 0, speed: 0, slow: 0, sight: 72, fov: 0.62, sweep: 0.9, turn: 0.9, armor: 2, scale: 1.2,
    shot: { dmg: 34, speed: 95, cd: 3.4, range: 78, wind: 1.5, spread: 0.005 }, muzzle: [0, 0, -0.42],
    drops: [['electronics', 2, 0.8], ['glass', 1, 0.6], ['ammo76c', 3, 0.5], ['powder', 1, 0.4], ['casing', 4, 0.5]] },
  // --- район 3, класс 3: пробивает только патрон с вольфрамовым сердечником. Тяжёлая машина медленная, бьёт
  // сплеча и закидывает гранатами — пусковая установка на правом плече (модуль 'gun' модели) отстреливается, и
  // она сама бронирована слабее корпуса (класс 1).
  hulk: { name: 'Hulk', look: 'sentry', hp: 640, dmg: 38, r: 0.32, h: 1.75, eye: 1.55, speed: 3.1, slow: 1.0, reach: 2.2, cd: 1.9, wind: 0.6, sight: 34, fov: 0.9, turn: 1.8, armor: 3, scale: 1.45, keep: 10,
    lob: { dmg: 46, r: 3.3, cd: 4.2, fuse: 1.7, range: 36, min: 5 },
    mods: [{ id: 'gun', kind: 'launcher', name: 'Launcher', hp: 60, body: 0.3, armor: 1, at: [0.34, 1.2, -0.25], r: 0.21 }, { id: 'optics', kind: 'optics', name: 'Optics', hp: 40, body: 1.2, armor: 2, at: [0, 1.5, -0.02], r: 0.2 },
      { id: 'cell', kind: 'cell', name: 'Power cell', hp: 50, body: 2.5, at: [-0.17, 1.47, 0.2], r: 0.15 }],
    drops: [['iron', 5, 1], ['sheet', 2, 0.8], ['tungsten', 1, 0.55], ['gunparts', 2, 0.6], ['fuel', 1, 0.5], ['electronics', 2, 0.5], ['lead', 3, 0.6], ['powder', 2, 0.5], ['ammo76t', 2, 0.3]] },
  // клещи: мелкие, быстрые, по одному слабые — ходят роем
  tick: { name: 'Tick', look: 'crawler', hp: 12, dmg: 5, r: 0.17, h: 0.26, eye: 0.2, speed: 5.6, slow: 1.8, reach: 0.95, cd: 0.8, wind: 0.2, sight: 14, fov: 1.3, turn: 8, armor: 1, scale: 0.42,
    drops: [['wire', 1, 0.2], ['spring', 1, 0.2], ['iron', 1, 0.25]] },
  // Директор района: не пробивается ничем, разбирается по узлам. Пока цел хоть один узел, корпус держит любой
  // патрон; выбиты все три — корпус открыт (класс 0). Узлы — модули модели: орудие, сенсор, питание; у каждого
  // свой класс брони — класс района.
  director2: { name: 'Glass mile director', nodeCls: 2, look: 'sentry', boss: true, hp: 420, dmg: 44, r: 0.3, h: 1.75, eye: 1.55, speed: 2.2, slow: 1.0, reach: 2.6, cd: 1.6, wind: 0.6, sight: 52, fov: 1.1, turn: 1.6, armor: 9, scale: 2.2, keep: 14,
    shot: { dmg: 13, speed: 46, cd: 0.85, range: 44, wind: 0.5, spread: 0.04 },
    mods: [{ id: 'gun', kind: 'gun', name: 'Weapon node', hp: 120, body: 0, node: true, at: [0.34, 1.2, -0.25], r: 0.2 }, { id: 'optics', kind: 'optics', name: 'Sensor node', hp: 90, body: 0, node: true, at: [0, 1.5, -0.02], r: 0.2 },
      { id: 'cell', kind: 'cell', name: 'Power node', hp: 100, body: 0, node: true, at: [-0.17, 1.47, 0.2], r: 0.15 }],
    drops: [['electronics', 4, 1], ['gunparts', 4, 1], ['sheet', 3, 1], ['tungsten', 2, 1]] },
  // --- район 4, класс 4: пробивает только бронебойный винтовочный (машинная сталь на вольфраме). Часовой центра
  // быстрый, стреляет очередями и рвёт двери; копейщик — низкий бегун с выдвижным жалом, ходит парами.
  sentinel: { name: 'Sentinel', look: 'sentry', breach: true, hp: 220, dmg: 28, r: 0.33, h: 1.75, eye: 1.55, speed: 3.6, slow: 1.4, reach: 1.7, cd: 1.2, wind: 0.38, sight: 44, fov: 1.05, turn: 3.8, armor: 4, scale: 1.12, keep: 13,
    shot: { dmg: 17, speed: 56, cd: 0.5, range: 40, wind: 0.42, spread: 0.022 },
    mods: [{ id: 'gun', kind: 'gun', name: 'Gun', hp: 44, body: 0.35, armor: 3, at: [0.34, 1.2, -0.25], r: 0.2 }, { id: 'optics', kind: 'optics', name: 'Optics', hp: 30, body: 1.6, armor: 4, at: [0, 1.5, -0.02], r: 0.2 },
      { id: 'cell', kind: 'cell', name: 'Power cell', hp: 36, body: 2.5, armor: 4, at: [-0.17, 1.47, 0.2], r: 0.15 }],
    drops: [['hubsteel', 1, 0.6], ['ammo76p', 3, 0.35], ['electronics', 2, 0.7], ['gunparts', 1, 0.5], ['sheet', 1, 0.5]] },
  lancer: { name: 'Lancer', look: 'crawler', hp: 110, dmg: 24, r: 0.38, h: 0.7, eye: 0.5, speed: 6.6, slow: 1.7, reach: 1.9, cd: 1.0, wind: 0.28, sight: 26, fov: 1.15, turn: 6.5, armor: 4, scale: 1.2,
    mods: [{ id: 'optics', kind: 'optics', name: 'Optics', hp: 22, body: 1.6, armor: 2, at: [0, 0.51, -0.4], r: 0.13 }, { id: 'cell', kind: 'cell', name: 'Power cell', hp: 30, body: 2.5, armor: 2, at: [0, 0.555, 0.22], r: 0.14 }],
    drops: [['hubsteel', 1, 0.4], ['spring', 2, 0.5], ['electronics', 1, 0.5], ['wire', 2, 0.4]] },
  // Ядро Узла: столб с машинной памятью на посту комнаты. Не видит и не бьёт — только гудит; пока цел директор
  // центра, его щит (env.shielded) держит любой патрон. Броня класса 3 — вольфрам берёт.
  core: { name: 'Node core', fixed: true, core: true, hp: 260, dmg: 0, r: 0.36, h: 1.9, eye: 0, speed: 0, slow: 0, sight: 0, fov: 0.1, sweep: 0.01, turn: 0.1, armor: 3, scale: 1,
    drops: [['hubsteel', 2, 1], ['electronics', 3, 1]] },
  watcher: { name: 'Watcher', fixed: true, hp: 14, dmg: 0, r: 0.22, h: 0.3, eye: 0, speed: 0, slow: 0, sight: 24, fov: 0.5, sweep: 1.1, turn: 0.5, armor: 0, scale: 1,
    drops: [['electronics', 1, 0.8], ['glass', 1, 0.5]] },
};

// Тягачи конвоев (стадия 8, convoy.js) — по одному на район 1–4, броня класса района. Не видит и не стреляет, едет
// на гусеницах. Слабые места на класс мягче корпуса: гусеница (выбита любая — тягач встал навсегда) и груз (выбит —
// взрывается вместе с тягачом). hull — корпус для попаданий: коробки [x, y, z, полуразмеры ×3] в осях машины.
[300, 420, 560, 560].forEach((hp, i) => {
  const cls = i + 1, soft = cls - 1;
  ROBOTS[`hauler${cls}`] = { name: 'Hauler', look: 'hauler', hauler: cls, hp, dmg: 0, r: 0.75, h: 1.75, eye: 1.4, speed: 1.6, slow: 1.2, reach: 0, cd: 9, wind: 1, sight: 0, fov: 0.1, turn: 1.2, armor: cls, scale: 1,
    hull: [[0, 0.55, 0, 0.58, 0.32, 1.42], [0, 1.22, -1, 0.54, 0.4, 0.42]],
    mods: [{ id: 'trackL', kind: 'chassis', name: 'Left track', hp: 70, body: 0.3, armor: soft, at: [-0.78, 0.36, 0], r: 0.36, box: [0.17, 0.35, 1.32] },
      { id: 'trackR', kind: 'chassis', name: 'Right track', hp: 70, body: 0.3, armor: soft, at: [0.78, 0.36, 0], r: 0.36, box: [0.17, 0.35, 1.32] },
      { id: 'cargo', kind: 'cargo', name: 'Cargo', hp: 120, body: 0.3, armor: soft, at: [0, 1.35, 0.55], r: 0.5, box: [0.62, 0.47, 0.8] }],
    drops: [['iron', 4, 1], ['fuel', 1, 0.6], ['spring', 2, 0.6]] };
});

// Сборщики (gleaner.js) — по одному на район 0–3, броня класса района. Не дерутся: заметив игрока, убегают.
[0, 1, 2, 3].forEach((cls) => {
  ROBOTS[`gleaner${cls}`] = { name: 'Gleaner', look: 'crawler', gleaner: true, hp: 50 + 25 * cls, dmg: 0, r: 0.4, h: 0.95, eye: 0.6, speed: 5.3, slow: 1.6, reach: 0, cd: 9, wind: 1, sight: 20, fov: 0.9, sweep: 0.7, turn: 5, armor: cls, scale: 1.15,
    drops: [['iron', 2, 0.9], ['wire', 2, 0.6], ['spring', 1, 0.5]] };
});

// Слухачи метро — по одному виду на район, броня класса района. Глаз у них почти нет (sight), зато ear — во столько
// раз дальше они слышат; свет фонаря видят и они.
[0, 1, 2, 3, 4].forEach((cls) => {
  ROBOTS[`listener${cls}`] = { name: 'Listener', look: 'crawler', ear: 1.7, hp: 40 + 28 * cls, dmg: 12 + 4 * cls, r: 0.36, h: 0.65, eye: 0.46, speed: 4.6 + 0.35 * cls, slow: 0.9, reach: 1.5, cd: 1.1, wind: 0.36, sight: 7, fov: 1.2, sweep: 1.2, turn: 5, armor: cls, scale: 1,
    drops: [['electronics', 1, 0.6], ['wire', 2, 0.6], ['spring', 1, 0.4], ...(cls === 3 ? [['tungsten', 1, 0.3]] : cls === 4 ? [['hubsteel', 1, 0.4]] : [['iron', 2, 0.7]])] };
});
// Именные машины охоты (hunt.js): кто за основу и чем отличается.
[['sentry', { name: 'The Lamplighter', hp: 300, dmg: 24, speed: 3.7, scale: 1.25, sight: 40 }], ['hunter', { name: 'The Lodger', hp: 340, dmg: 28, speed: 6.6, scale: 1.6 }], ['enforcer', { name: 'Echo', hp: 420, scale: 1.2 }],
  ['hulk', { name: 'Mother Rust', hp: 900, scale: 1.6 }], ['lancer', { name: 'Zero', hp: 520, dmg: 28, speed: 7, scale: 1.5 }]].forEach(([k, o], i) => {
  const b = ROBOTS[k];
  ROBOTS[`hunt${i}`] = { ...b, look: b.look || k, ...o, named: true, breach: false, mods: b.mods.map((m) => ({ ...m, hp: Math.round(m.hp * 2.2) })) };
});

// Директор центра: узлы класса 4, орудие и пусковая — всё сразу; держит щит ядер Узла, пока жив.
ROBOTS.director4 = { ...ROBOTS.director2, name: 'Hub director', nodeCls: 4, hp: 520, dmg: 52, scale: 2.4, speed: 2.4,
  shot: { dmg: 15, speed: 52, cd: 0.7, range: 46, wind: 0.45, spread: 0.035 }, lob: { dmg: 48, r: 3.4, cd: 6, fuse: 1.6, range: 40, min: 5 },
  drops: [['hubsteel', 5, 1], ['ammo76p', 10, 1], ['electronics', 4, 1], ['tungsten', 3, 1]] };
// Директор промзоны: узлы класса 3, и вместо орудия — пусковая установка, как у тяжёлой машины.
ROBOTS.director3 = { ...ROBOTS.director2, name: 'Foundry director', nodeCls: 3, shot: null, lob: { dmg: 50, r: 3.6, cd: 4.5, fuse: 1.6, range: 44, min: 4 },
  mods: ROBOTS.director2.mods.map((m) => (m.id === 'gun' ? { ...m, kind: 'launcher', name: 'Launcher node' } : m)) };

// Вызов охраны камерой: перекрёсток не ближе min м к игроку, отряд идёт со скоростью speed (бегом).
export const CAM = { min: 35, speed: 3.8 };
export const RCFG = {
  knock: 15,            // толчок от удара: скорость машины, м/с = импульс × это / (20 + 0,6 × прочность)
  lose: 3,            // столько секунд машина ещё знает, где игрок, потеряв его из виду
  search: 9,          // столько оглядывается на последнем известном месте
  look: 3.5,          // и столько — на месте шума
  call: 4,            // ведущий патруля вызывает подмогу столько секунд
  active: 70,         // дальше от игрока машины не смотрят и не слушают
  alarmFade: 120,     // тревога района спадает на ступень за столько секунд
  stealthMelee: 3,    // множитель урона клинком по машине, которая не насторожена
  stealthShot: 2,     // и стрелой
  glance: [5, 2],     // замыкающий патруля оглядывается: раз во столько секунд, на столько секунд
  bash: 45,           // столько секунд машина ломится в дверь или щит, за которыми скрылся игрок
  floorGap: 1.1,      // цель выше или ниже на столько — машина ищет лестницу
  stairK: 0.75,       // на марше машина идёт медленнее
  doorSee: 26,        // дальше этого двери на пути не ищет
  hunt: 75,           // столько секунд после погони машина ищет: ломает двери на шум и заглядывает в комнаты
  rooms: 2,           // во столько дверей рядом с местом, где потеряла игрока, она заглянет
  roomNear: 8,        // двери не дальше этого от места потери
  peek: 2.6,          // столько оглядывается между комнатами
  // Подрывной заряд (машины с breach — страж): ставит на дверь вместо ударов, отходит, заряд пищит и рвёт дверь.
  // plant — столько ставит, fuse — столько пищит, r — докуда достаёт вспышка, dmg — урон игроку у самой двери,
  // door — урон постройке (обычную дверь сносит всегда, засов убежища — по классу), back — на столько отходит.
  breach: { plant: 0.9, fuse: 2.4, r: 3.4, dmg: 34, door: 90, back: 2.6, cd: 4 },
  modSink: 0.26,      // м: модуль за входом луча в столбик корпуса ещё виден (hitRay); ячейка на спине спереди — нет
  night: 1.5,         // ночью машины настороже: как полторы ступени тревоги
  guards: { armory: 2, duty: 1, guns: 1 },      // андроиды-охранники в помещениях участка и оружейного
  shop1: 0.3,         // доля прочих помещений первого этажа района 1 с охотником
  house: { open: 0.14, burnt: 0.3, shop: 0.2 },      // доля помещений с ползуном
  watcher: 0.3,       // доля домов с наблюдателем
  // Районы: patrol — кто ходит патрулями и сколько их (n — машин в патруле: от, сколько ещё), drones, yard — кто
  // во дворах ([вид, сколько: веса]), wander, house — кто сидит в квартире и магазине (shop — доля магазинов),
  // swarm — сколько клещей в рое, watcher — доля домов с камерой, perch — доля башен со снайпером на крыше.
  zones: [
    { patrol: 'sentry', patrols: 4, n: [2, 2], drones: 6, yard: 'crawler', yn: [[1, 3], [2, 4], [3, 2]], wander: 9, house: 'crawler', shop: 0.2, watcher: 0.3 },
    { patrol: 'warden', patrols: 4, n: [3, 2], drones: 3, yard: 'hunter', yn: [[1, 3], [2, 4], [3, 2]], wander: 14, house: 'hunter', shop: 0.3, watcher: 0.3 },
    { patrol: 'enforcer', patrols: 4, n: [3, 2], drones: 3, yard: 'enforcer', yn: [[0, 3], [1, 4], [2, 2]], wander: 12, house: 'enforcer', shop: 0.35, watcher: 0.6, perch: 0.55 },
    { patrol: 'hulk', patrols: 3, n: [2, 2], drones: 2, yard: 'tick', yn: [[0, 2], [1, 4], [2, 2]], swarm: [4, 4], wander: 10, house: 'tick', shop: 0.5, watcher: 0.25 },
    // центр: патрулей больше, чем укрытий
    { patrol: 'sentinel', patrols: 6, n: [3, 2], drones: 4, yard: 'lancer', yn: [[1, 3], [2, 4], [3, 2]], wander: 12, house: 'lancer', shop: 0.4, watcher: 0.6, perch: 0.6 },
  ],
  // Конвой встал: ведущий вызывает подмогу за call секунд, охрана расходится на ring метров вокруг места; снова
  // собрать круг — не раньше, чем через again.
  convoy: { call: 8, ring: 9, again: 10 },
  boss: { escort: [2, 3, 3] },      // охрана директора: районы 2, 3 и 4 — по стольку машин района
  // Узел (стадия 7): post — доля квартир с постом (часовой центра), в квартирах первого этажа — копейщики;
  // cores — этажи, на которых стоит по ядру; waves — машин в волнах штурма (robots.wave), gap — секунд между ними.
  node: { post: 0.55, cores: [2, 3, 4, 5, 7], waves: [5, 7, 9], gap: 45 },
};
RCFG.patrols = RCFG.zones[0].patrols; RCFG.drones = RCFG.zones[0].drones; RCFG.patrols1 = RCFG.zones[1].patrols; RCFG.drones1 = RCFG.zones[1].drones;

// Урон с учётом брони: каждый недостающий класс пробития оставляет пятую часть.
const _mp = [0, 0, 0];
// Насколько модель машины выступает от середины, м (с масштабом): [вперёд, назад, вбок]. Считано по моделям
// robodraw (test/weak.mjs сверяет); по ним машина держится от стен (Robots.standoff).
export const FOOT = {
  crawler: [0.58, 0.45, 0.49], sentry: [0.64, 0.28, 0.46], warden: [0.64, 0.28, 0.46], hunter: [0.9, 0.7, 0.76], guard: [0.59, 0.25, 0.42],
  enforcer: [0.69, 0.3, 0.5], hulk: [0.93, 0.4, 0.67], tick: [0.3, 0.24, 0.25], sentinel: [0.72, 0.31, 0.52], lancer: [0.86, 0.67, 0.73],
  hauler1: [1.49, 1.46, 0.95], hauler2: [1.49, 1.46, 0.95], hauler3: [1.49, 1.46, 0.95], hauler4: [1.49, 1.46, 0.95],
  gleaner0: [0.83, 0.64, 0.7], gleaner1: [0.83, 0.64, 0.7], gleaner2: [0.83, 0.64, 0.7], gleaner3: [0.83, 0.64, 0.7],
  director2: [1.41, 0.61, 1.01], director3: [1.41, 0.61, 1.01], director4: [1.54, 0.66, 1.1],
};
for (let i = 0; i < 5; i++) {
  const k = ['sentry', 'hunter', 'enforcer', 'hulk', 'lancer'][i], s = ROBOTS[`hunt${i}`].scale / ROBOTS[k].scale;
  FOOT[`hunt${i}`] = FOOT[k].map((v) => +(v * s).toFixed(2)); FOOT[`listener${i}`] = FOOT.crawler.map((v) => +(v / ROBOTS.crawler.scale).toFixed(2));
}
export const penMul = (pen, armor) => 0.2 ** Math.max(0, armor - pen);

// ------------------------------------------------------------------ места по зерну

// Патрули: замкнутые маршруты по осям улиц вокруг одного-двух кварталов. Южный ряд (у старта) патрули не обходят.
// В каждом районе ходят свои машины (RCFG.zones): часовые, стражи района 1, силовики района 2, тяжёлые машины
// промзоны. Маршруты первых двух районов — те же, что были до стадии 6.
const SALT_P = [0x9a7, 0x9a71, 0x9a72, 0x9a73, 0x9a74], SALT_D = [0xd40, 0xd41, 0xd42, 0xd43, 0xd44], TAG = ['p', 'P', 'g', 'f', 'h'], DTAG = ['d', 'D', 'G', 'F', 'H'];
export function patrolSpawns(seed) {
  const out = [], Q = QUARTER, W = DISTRICT.x1 - DISTRICT.x0 + 1;
  ZONES.forEach((Z, k) => {
    const C = RCFG.zones[k], r = rng(hash(seed, SALT_P[k])), rows = Z.z1 - Z.z0 + (k ? 1 : 0);      // южный ряд района 0 патрули не обходят
    for (let i = 0; i < C.patrols; i++) {
      const w = 1 + r.int(2), h = 1 + r.int(2), qx = DISTRICT.x0 + r.int(W + 1 - w), qz = Z.z0 + r.int(rows + 1 - h);
      const xa = (qx - 0.5) * Q, xb = (qx + w - 0.5) * Q, za = (qz - 0.5) * Q, zb = (qz + h - 0.5) * Q;
      out.push({ id: `${TAG[k]}${i}`, route: [[xa, za], [xb, za], [xb, zb], [xa, zb]], n: C.n[0] + r.int(C.n[1]), at: r(), kind: C.patrol });
    }
  });
  return out;
}

// Дроны: по кругу над тротуаром одного квартала.
export function droneSpawns(seed) {
  const out = [], used = new Set(['0_0']), W = DISTRICT.x1 - DISTRICT.x0 + 1;
  const ring = (id, qx, qz, rr) => { const cx = qx * QUARTER, cz = qz * QUARTER, e = 44.5; out.push({ id, route: [[cx - e, cz - e], [cx + e, cz - e], [cx + e, cz + e], [cx - e, cz + e]], n: 1, at: rr(), kind: 'drone', alt: 4.5 + rr.range(0, 2) }); };
  ZONES.forEach((Z, k) => {
    const r = rng(hash(seed, SALT_D[k])), rows = Z.z1 - Z.z0 + 1;
    for (let i = 0; i < RCFG.zones[k].drones; i++) {
      let qx, qz;
      do { qx = DISTRICT.x0 + r.int(W); qz = Z.z0 + r.int(rows); } while (used.has(`${qx}_${qz}`));
      used.add(`${qx}_${qz}`);
      ring(`${DTAG[k]}${i}`, qx, qz, r);
    }
  });
  return out;
}

// Директоры районов 2 и 3: во дворе квартала в глубине района (не в первом ряду за проспектом). { zone, qx, qz, x, z }.
const bossCache = new Map();
onPlaces(() => bossCache.clear());
export function bossSpot(seed, zone) {
  const ck = `${seed}:${zone}`;
  if (bossCache.has(ck)) return bossCache.get(ck);
  const Z = ZONES[zone], r = rng(hash(seed, zone, 0xb055));
  let out = null;
  if (zone === 4) {
    // директор центра стоит на площади перед Узлом, в 14 м от его лица
    const q = quarter(seed, NODE.qx, NODE.qz), b = q.buildings.find((x) => x.use === 'node');
    if (b) { const x = toWorldX(b, b.L / 2, b.D + 14), z = toWorldZ(b, b.L / 2, b.D + 14); out = { zone, qx: NODE.qx, qz: NODE.qz, x: +x.toFixed(2), z: +z.toFixed(2), id: 'boss4' }; }
    bossCache.set(ck, out);
    return out;
  }
  for (let t = 0; t < 40 && !out; t++) {
    const qx = DISTRICT.x0 + 1 + r.int(DISTRICT.x1 - DISTRICT.x0 - 1), qz = Z.z0 + r.int(Math.max(1, Z.z1 - Z.z0));
    const q = quarter(seed, qx, qz);
    for (let k = 0; k < 40; k++) {
      const x = q.cx + r.range(-18, 18), z = q.cz + r.range(-18, 18);
      if (q.buildings.some((b) => { const f = footprint(b, 7); return x > f[0] && x < f[1] && z > f[2] && z < f[3]; })) continue;
      if (q.garages.some((g) => x > g.x0 - 6 && x < g.x1 + 6 && z > g.z0 - 6 && z < g.z1 + 6)) continue;
      out = { zone, qx, qz, x: +x.toFixed(2), z: +z.toFixed(2), id: `boss${zone}` };
      break;
    }
  }
  bossCache.set(ck, out);
  return out;
}

// Ползуны во дворе и наблюдатели на фасадах квартала q (citygen.quarter). В стартовом квартале — никого.
export function yardSpawns(seed, q) {
  const out = [];
  if (q.home) return out;
  const C = RCFG.zones[q.zone || 0], r = rng(hash(seed, q.qx, q.qz, 0x9a4d)), n = r.weighted(C.yn);
  const free = (x, z, pad = 2) => !blockedAt(q, x, z, pad) && !q.buildings.some((b) => { const f = footprint(b, pad); return x > f[0] && x < f[1] && z > f[2] && z < f[3]; }) && !q.garages.some((g) => x > g.x0 - 1 && x < g.x1 + 1 && z > g.z0 - 1 && z < g.z1 + 1);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 30; k++) {
      const x = q.cx + r.range(-22, 22), z = q.cz + r.range(-22, 22);
      if (!free(x, z)) continue;
      if (C.swarm) {
        // рой клещей: гнездо и вокруг него несколько машин
        const m = C.swarm[0] + r.int(C.swarm[1]);
        for (let j = 0; j < m; j++) { const a = (j / m) * TAU, d = 0.8 + (j % 2) * 0.7; out.push({ id: `y${q.qx}_${q.qz}_${i}_${j}`, kind: C.yard, x: x + Math.cos(a) * d, y: groundBase(x, z), z: z + Math.sin(a) * d, yaw: r.range(0, TAU), wander: C.wander }); }
      } else out.push({ id: `y${q.qx}_${q.qz}_${i}`, kind: C.yard, x, y: groundBase(x, z), z, yaw: r.range(0, TAU), wander: C.wander });
      break;
    }
  }
  // особый квартал: машины стоят внутри него, на его ярусах и в проходах (special.js)
  if (q.special) q.special.posts.forEach((p, i) => {
    const kind = p.who === 'patrol' ? C.patrol : C.yard;
    out.push({ id: `p${q.qx}_${q.qz}_${i}`, kind, x: p.x, y: p.y, z: p.z, yaw: r.range(0, TAU), wander: p.wander });
  });
  // на крыше, по которой идёт дорога, — одна машина двора, с района 1 (roofs.js)
  if (q.route && q.zone && r.chance(0.5)) { const R = roofRoute(seed, q); if (R && R.post) out.push({ id: `h${q.qx}_${q.qz}`, kind: C.yard, x: R.post.x, y: R.post.y, z: R.post.z, yaw: r.range(0, TAU), wander: 3 }); }
  for (const b of q.buildings) {
    if (!r.chance(C.watcher)) continue;
    // на тыльном фасаде, над вторым этажом (у одноэтажного дома — под карнизом), смотрит от дома
    const u = b.L * r.range(0.3, 0.7), dx = rotX(0, -1, b.r), dz = rotZ(0, -1, b.r);
    out.push({ id: `w${b.id}`, kind: 'watcher', x: toWorldX(b, u, -0.3), y: Math.min(floorY(1) + 1.2, floorY(b.floors) - 0.45), z: toWorldZ(b, u, -0.3), yaw: yawTo(dx, dz) });
  }
  // снайперы на крышах башен: у края над улицей, смотрят от дома
  if (C.perch) for (const b of q.buildings) {
    if (b.floors < 6 || b.roof !== 'flat' || !r.chance(C.perch)) continue;
    const u = b.L * r.range(0.25, 0.75), dx = rotX(0, -1, b.r), dz = rotZ(0, -1, b.r);
    out.push({ id: `m${b.id}`, kind: 'marksman', x: toWorldX(b, u, 0.7), y: floorY(b.floors) + 0.55, z: toWorldZ(b, u, 0.7), yaw: yawTo(dx, dz) });
  }
  // директор района и его охрана
  for (const zone of [2, 3, 4]) {
    const B = bossSpot(seed, zone);
    if (!B || B.qx !== q.qx || B.qz !== q.qz) continue;
    out.push({ id: B.id, kind: `director${zone}`, x: B.x, y: groundBase(B.x, B.z), z: B.z, yaw: r.range(0, TAU), wander: 0 });
    const k = RCFG.boss.escort[zone - 2], kind = ['enforcer', 'hulk', 'sentinel'][zone - 2];
    for (let j = 0; j < k; j++) { const a = (j / k) * TAU + 0.5, x = B.x + Math.cos(a) * 5, z = B.z + Math.sin(a) * 5; out.push({ id: `${B.id}e${j}`, kind, x, y: groundBase(x, z), z, yaw: a, wander: 4 }); }
  }
  return out;
}

// Машины в помещении: ползун (в районе 1 — охотник) сидит в самой большой комнате, пока не услышит или не увидит;
// участок и оружейный сторожат андроиды — в зале и у двери склада.
export function unitSpawns(seed, plan, unit) {
  if (unit.haven) return [];      // укрытие выжившего: обжито, машин нет
  const r = rng(hash(unit.hash, 0xc4a1)), b = plan.b, home = b.qx === 0 && b.qz === 0, zone = b.zone || 0;
  const mid = (m) => [(m.i.u0 + m.i.u1) / 2, (m.i.v0 + m.i.v1) / 2];
  const at = (id, kind, u, v) => ({ id, kind, x: toWorldX(b, u, v), y: floorY(unit.f), z: toWorldZ(b, u, v), yaw: r.range(0, TAU), wander: 0, indoor: true });
  if (b.use === 'node') return nodeSpawns(plan, unit, r, at, mid);
  const guards = unit.use ? RCFG.guards[unit.use] || 0 : 0;
  if (guards) {
    const sales = unit.rooms.find((m) => m.t === 'sales') || unit.rooms[0], [u, v] = mid(sales), out = [];
    for (let i = 0; i < guards; i++) out.push(at(`g${i}:${unit.key}`, 'guard', u + (i ? 1.6 : -1.2), v + (i ? 1.4 : 0.6)));
    return out;
  }
  const C = RCFG.zones[zone];
  const p = zone >= 1 && unit.kind === 'shop' ? C.shop : (unit.kind === 'shop' ? RCFG.house.shop : unit.state === 'burnt' ? RCFG.house.burnt : unit.state === 'open' ? RCFG.house.open : 0) * (home ? 0.5 : 1);
  if (!r.chance(p)) return [];
  let room = unit.rooms[0];
  for (const m of unit.rooms) if ((m.i.u1 - m.i.u0) * (m.i.v1 - m.i.v0) > (room.i.u1 - room.i.u0) * (room.i.v1 - room.i.v0)) room = m;
  const [u, v] = mid(room);
  if (C.house === 'tick') { const out = []; for (let j = 0; j < 3; j++) out.push(at(`h${j}:${unit.key}`, 'tick', u + (j - 1) * 0.7, v + (j % 2) * 0.6)); return out; }
  return [at(`h:${unit.key}`, C.house, u, v)];
}

// Узел: в квартире — пост (часовой центра в самой большой комнате, на первом этаже — пара копейщиков), а на
// этажах RCFG.node.cores — ядро: в правой большой квартире первого подъезда, посреди её гостиной.
export const coreUnit = (unit) => RCFG.node.cores.includes(unit.f) && unit.sec === (unit.f & 1) && unit.slot === 'R';
function nodeSpawns(plan, unit, r, at, mid) {
  const out = [];
  let room = unit.rooms[0];
  for (const m of unit.rooms) if ((m.i.u1 - m.i.u0) * (m.i.v1 - m.i.v0) > (room.i.u1 - room.i.u0) * (room.i.v1 - room.i.v0)) room = m;
  const [u, v] = mid(room);
  if (coreUnit(unit)) {
    out.push(at(`core:${unit.key}`, 'core', u, v));
    out.push(at(`np:${unit.key}`, 'sentinel', u + 1.4, v - 1.2));      // у ядра пост всегда
    return out;
  }
  if (!r.chance(RCFG.node.post)) return out;
  if (unit.f === 0) { out.push(at(`np:${unit.key}`, 'lancer', u - 0.6, v)); out.push(at(`np2:${unit.key}`, 'lancer', u + 0.6, v + 0.4)); }
  else out.push(at(`np:${unit.key}`, 'sentinel', u, v));
  return out;
}

// Точка маршрута: s — метров от начала замкнутой ломаной. Пишет в out { x, z, yaw, total }. open — ломаная не
// замкнута (подмога, конвой): за её концами путь продолжается прямо.
function railAt(route, s, out, open = false) {
  const n = route.length;
  let total = 0;
  if (open) {
    for (let i = 0; i < n - 1; i++) total += Math.hypot(route[i + 1][0] - route[i][0], route[i + 1][1] - route[i][1]);
    out.total = total;
    for (let i = 0; i < n - 1; i++) {
      const a = route[i], b = route[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6;
      if (s <= l || i === n - 2) { const t = s / l; out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t; out.yaw = yawTo(b[0] - a[0], b[1] - a[1]); return out; }
      s -= l;
    }
    out.x = route[0][0]; out.z = route[0][1]; out.yaw = 0;      // точка вместо пути: место тревоги — сам перекрёсток
    return out;
  }
  for (let i = 0; i < n; i++) { const a = route[i], b = route[(i + 1) % n]; total += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  s = ((s % total) + total) % total;
  for (let i = 0; i < n; i++) {
    const a = route[i], b = route[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (s <= l) { const t = s / l; out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t; out.yaw = yawTo(b[0] - a[0], b[1] - a[1]); out.total = total; return out; }
    s -= l;
  }
  return out;
}

// Луч (единичный d из начала координат) до коробки с серединой (cx, cy, cz), повёрнутой на yaw; b — полуразмеры
// с места at, S — масштаб. Мимо — Infinity.
function boxRay(yaw, cx, cy, cz, dx, dy, dz, b, S, at = 0) {
  const c = Math.cos(yaw), n = Math.sin(yaw), O = [-(cx * c - cz * n), -cy, -(cx * n + cz * c)], D = [dx * c - dz * n, dy, dx * n + dz * c];
  let t0 = 0, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    const h = b[at + i] * S;
    if (Math.abs(D[i]) < 1e-9) { if (Math.abs(O[i]) > h) return Infinity; continue; }
    const a = (-h - O[i]) / D[i], e = (h - O[i]) / D[i];
    t0 = Math.max(t0, Math.min(a, e)); t1 = Math.min(t1, Math.max(a, e));
  }
  return t0 <= t1 ? t0 : Infinity;
}
// Расстояние от точки до корпуса из коробок (d.hull) и модулей-коробок машины r.
function hullDist(r, x, y, z) {
  const c = Math.cos(r.yaw), n = Math.sin(r.yaw), S = r.d.scale, wx = x - r.x, wz = z - r.z, L = [(wx * c - wz * n) / S, (y - r.y) / S, (wx * n + wz * c) / S];
  let best = Infinity;
  const to = (p, b, at) => { best = Math.min(best, Math.hypot(...[0, 1, 2].map((i) => Math.max(0, Math.abs(L[i] - p[i]) - b[at + i]))) * S); };
  for (const b of r.d.hull) to(b, b, 3);
  for (const m of r.mods) if (!m.broken && m.def.box) to(m.def.at, m.def.box, 0);
  return best;
}

const _o = { x: 0, z: 0 }, _rp = { x: 0, z: 0, yaw: 0, total: 0 }, _hit = { r: null, t: 0, mod: null };
let uid = 0;

// Двери перед машинами. Деревянную дверь квартиры машина выбивает за несколько ударов, железную подъездную —
// дольше; запертая держится чуть дольше; двери складов с замком второго уровня и выше и сейфы — не по зубам.
// Выбитую дверь можно прикрыть снова, но держит она уже один удар.
export const DOOR = { wood: 30, metal: 60, lock: 20, again: 8, maxLvl: 1 };
export function doorHp(P) { return (P.snd === 'metal' ? DOOR.metal : DOOR.wood) + (P.lock ? DOOR.lock : 0); }
export function doorBreakable(P) { return (P.lvl || 0) <= DOOR.maxLvl; }
// Середина дверного проёма и нормаль полотна по коробке-преграде [x0, x1, y0, y1, z0, z1].
export function doorFace(b) {
  const X = b[1] - b[0] < b[5] - b[4];
  return { x: (b[0] + b[1]) / 2, y: b[2], z: (b[4] + b[5]) / 2, nx: X ? 1 : 0, nz: X ? 0 : 1 };
}

export class Robots {
  constructor(env, seed, save = {}) {
    this.env = env; this.seed = seed; this.save = save;
    save.dead = save.dead || [];
    this.dead = new Set(save.dead);
    this.list = [];
    this.squads = [];
    this.shots = [];
    this.charges = [];              // заряды на дверях: { door, x, y, z, t, beep, by }
    this.lobs = [];                 // гранаты тяжёлых машин: { x, y, z — куда упадёт, t — до взрыва, beep, by, r, dmg }
    this.heardNow = [];          // шумы этого кадра
    this.alarm = save.alarm || 0;
    this.time = 0;
    this.bush = null; this.bushArr = null; this.bushIdx = -1; this.bushOff = -1; this.shotHeard = false;
    this.fieldBudget = 0;
    this.kills = 0;
    this.backupN = 0;
    for (const sp of [...patrolSpawns(seed), ...droneSpawns(seed)]) this.addSquad(sp);
  }

  // ------------------------------------------------------------------ появление

  make(kind, id, x, y, z, yaw) {
    const d = ROBOTS[kind];
    return {
      id, uid: ++uid, kind, d, x, y, z, yaw, hp: d.hp, max: d.hp, state: 'idle', meter: 0, rate: 0, since: 99, tick: Math.random() * 0.1,
      last: { x, y, z }, target: null, home: { x, y, z, yaw }, body: null, squad: null, leader: false, rail: false, slot: 0,
      mods: (d.mods || []).map((m) => ({ def: m, hp: m.hp, broken: false, kick: 0 })), blind: false, nogun: false,
      cd: 0, wind: 0, windKind: '', stun: 0, stateT: 0, lookT: 0, wanderT: Math.random() * 5, wander: 0, indoor: false, alt: 0,
      sawBush: -1, everAlert: false, dead: false, dieT: 0, group: '', fieldT: 0, field: null, layer: null, stuck: 0, callT: 0,
      // только для вида
      walk: 0, moving: 0, hitT: 0, alertT: 0, scan: 0, seed: Math.random() * 100, vx: 0, vz: 0, tilt: 0,
      // отдача от удара: корпус качается (наклон вперёд-назад и вбок — пружины) и отъезжает; stage — сколько накладок сбито
      rockP: 0, rockR: 0, rockVP: 0, rockVR: 0, shove: 0, shoveX: 0, shoveZ: 0, stage: 0, wrecked: false,
    };
  }

  // sp: { id, route, n, at — доля пути, kind, alt, once — пройти раз и сойти у goal }; у конвоя (convoy.convoySquad)
  // ещё kinds — вид каждой машины, form — место в строю, s — метров пройдено, gone — кого уже нет, convoy.
  addSquad(sp, temp = false) {
    const sq = { id: sp.id, route: sp.route, s: 0, speed: sp.speed || (sp.kind === 'drone' ? 2.4 : 1.3), members: [], kind: sp.kind, alt: sp.alt || 0, temp, callT: 0, called: false, once: !!sp.once, done: false,
      convoy: sp.convoy || null, glean: sp.glean || null, form: sp.form || (sp.glean ? [{ off: 0, side: 0 }] : null), haltAt: -99, hx: 0, hz: 0 };
    railAt(sp.route, 0, _rp, sq.once);
    sq.s = sp.s ?? (sp.at || 0) * _rp.total;
    sq.total = _rp.total;
    // конвой уходит за край города весь: последняя машина тоже
    if (sq.form) sq.total += sq.form[sq.form.length - 1].off;
    for (let i = 0; i < sp.n; i++) {
      const id = `${sp.id}.${i}`, kind = sp.kinds ? sp.kinds[i] : sp.kind;
      if (this.dead.has(id) || (sp.gone && sp.gone.includes(i))) continue;
      const r = this.make(kind, id, 0, 0, 0, 0);
      r.squad = sq; r.slot = i; r.leader = (!!sq.convoy || kind === 'sentry' || kind === 'warden' || kind === 'sentinel') && i === 0; r.rail = true; r.alt = sq.alt; r.group = 'street';
      sq.members.push(r);
      this.list.push(r);
      this.onRail(r);
    }
    this.squads.push(sq);
    return sq;
  }

  // Двор квартала построен: его ползуны и наблюдатели.
  quarterIn(q) {
    for (const sp of yardSpawns(this.seed, q)) {
      if (this.dead.has(sp.id) || this.list.some((r) => r.id === sp.id)) continue;
      const r = this.make(sp.kind, sp.id, sp.x, sp.y, sp.z, sp.yaw);
      r.wander = sp.wander || 0; r.group = `q${q.qx}_${q.qz}`;
      this.list.push(r);
    }
  }

  // Помещение построено: его ползун.
  unitIn(plan, unit) {
    for (const sp of unitSpawns(this.seed, plan, unit)) {
      if (this.dead.has(sp.id) || this.list.some((r) => r.id === sp.id)) continue;
      const r = this.make(sp.kind, sp.id, sp.x, sp.y, sp.z, sp.yaw);
      r.indoor = true; r.group = unit.key;
      this.list.push(r);
    }
  }

  // Двор или помещение убрано: машины, что там жили, уходят вместе с ним (кроме тех, кто гонится за игроком).
  groupOut(group) {
    this.list = this.list.filter((r) => r.group !== group || r.state === 'alert');
  }

  // ------------------------------------------------------------------ шум и тревога

  // Шум в точке: r — на сколько метров слышен. kind: 'shot' — выстрел, 'impact' — упавшая вещь (идут смотреть
  // туда, где упала), остальное — сам игрок.
  noise(x, y, z, r, kind = 'step') {
    if (this.env.hush) r *= this.env.hush(r);      // дождь и гром (weather.js)
    if (r > 0) this.heardNow.push({ x, y, z, r, kind });
  }

  // Тревога района: растёт от вызова подмоги, камер и выстрелов; на место идёт подмога.
  raise(by, x, z, send = true) {
    if (this.env.player.y < -1.2) return;      // под землёй района не слышно
    if (this.quiet) return;      // после Узла тревогу поднимать некому
    const was = Math.floor(this.alarm);
    this.alarm = Math.min(3, this.alarm + by);
    this.save.alarm = this.alarm;
    this.env.event('alarm', null, { level: this.alarm });
    if (send && (Math.floor(this.alarm) > was || by >= 1)) this.backup(x, z);
  }

  // Подмога: пара часовых выходит с ближайшего перекрёстка вне поля зрения и идёт по улице к месту тревоги.
  // min — не ближе стольких метров к игроку; speed — шаг отряда (3 — быстрым шагом). Возвращает отряд или null.
  backup(x, z, min = 75, speed = 3) {
    if (this.env.cut?.(zoneAt(z))) return null;      // узел связи района взорван (sabotage.js)
    const Q = QUARTER, H = Q / 2, p = this.env.player;
    let best = null, bd = Infinity;
    for (let kx = DISTRICT.x0 - 1; kx <= DISTRICT.x1; kx++) for (let kz = DISTRICT.z0 - 1; kz <= DISTRICT.z1; kz++) {
      const ix = kx * Q + H, iz = kz * Q + H, dp = Math.hypot(ix - p.x, iz - p.z), dt = Math.hypot(ix - x, iz - z);
      if (dp < min || dt > 190) continue;
      if (dt < bd) { bd = dt; best = [ix, iz]; }
    }
    if (!best) return;
    // по улице: сперва вдоль одной оси до улицы, ближайшей к месту, потом вдоль другой
    const sx = Math.round((x - H) / Q) * Q + H, sz = Math.round((z - H) / Q) * Q + H;
    const alongX = Math.abs(x - sx) > Math.abs(z - sz);      // место стоит на улице вдоль x (z = sz) или вдоль z
    const end = alongX ? [x, sz] : [sx, z], mid = alongX ? [best[0], sz] : [sx, best[1]];
    const route = [best, mid, end].filter((a, i, l) => i === 0 || Math.hypot(a[0] - l[i - 1][0], a[1] - l[i - 1][1]) > 1);
    const sq = this.addSquad({ id: `bk${++this.backupN}`, route, n: 2, at: 0, kind: RCFG.zones[zoneAt(z)].patrol, once: true }, true);
    sq.speed = speed;
    sq.goal = { x, z };
    return sq;
  }

  // Волна штурма Узла: n машин центра (каждая третья — копейщик) выходят с улиц вокруг квартала Узла — с двух
  // перекрёстков подальше от игрока, но ближе RCFG.active, — и сразу знают, где он. Возвращает их число.
  wave(tag, n) {
    const p = this.env.player, Q = QUARTER, H = Q / 2, cx = NODE.qx * Q, cz = NODE.qz * Q;
    const spots = [[cx - H, cz + H], [cx + H, cz + H], [cx - H, cz - H], [cx + H, cz - H], [cx, cz + H], [cx - H, cz], [cx + H, cz]]
      .map(([x, z]) => [x, z, Math.hypot(x - p.x, z - p.z)]).filter((s) => s[2] > 24 && s[2] < RCFG.active - 8).sort((a, b) => b[2] - a[2]);
    if (!spots.length) spots.push([cx, cz + H, 0]);
    let made = 0;
    for (let k = 0; k < 2; k++) {
      const [x, z] = spots[k % spots.length], m = Math.ceil(n / 2) - (k && n % 2 ? 1 : 0);
      const kinds = Array.from({ length: m }, (_, i) => (i % 3 === 2 ? 'lancer' : 'sentinel'));
      for (const kind of new Set(kinds)) {
        const c = kinds.filter((x) => x === kind).length;
        const sq = this.addSquad({ id: `${tag}${k}${kind[0]}`, route: [[x, z], [p.x, p.z]], n: c, at: 0, kind, once: true }, true);
        sq.speed = 3; sq.goal = { x: p.x, z: p.z };
        for (const r of sq.members) { r.wave = tag; this.alert(r, true); made++; }
      }
    }
    return made;
  }
  // Сколько машин волны tag ещё на ногах.
  waveLeft(tag) { let n = 0; for (const r of this.list) if (!r.dead && r.wave === tag) n++; return n; }

  // ------------------------------------------------------------------ восприятие

  // Скорость роста шкалы замеченности машины r (0 — не видит).
  sense(r) {
    const env = this.env, p = env.player, d = r.d, s = env.solids;
    if (p.dead) return 0;
    const ex = r.x, ey = r.y + d.eye * d.scale, ez = r.z, hx = p.x, hy = p.y + p.eye - 0.08, hz = p.z;
    // после Узла (quiet) машины без приказов: видят вполовину и не зовут подмогу
    const dx = hx - ex, dy = hy - ey, dz = hz - ez, dist = Math.hypot(dx, dy, dz), sight = d.sight * (r.blind ? 0.3 : 1) * (this.quiet ? 0.5 : 1) * (d.ear ? (p.lamp ? 2.6 : 1) : env.sightK ? env.sightK() : 1);      // слухач видит только свет фонаря
    if ((r.y < -2) !== (p.y < -2) && Math.abs(r.y - p.y) > 4) return 0;      // улица и метро друг друга не видят
    if (dist >= sight) return 0;
    const look = r.yaw + r.scan, hl = Math.hypot(dx, dz) || 1e-6;
    const infov = (dx * -Math.sin(look) + dz * -Math.cos(look)) / hl > Math.cos(d.fov) || (d.fly && dy < -hl * 1.2);
    if (!infov && dist > ST.close) return 0;
    if (this.bush && r.sawBush !== this.bushIdx && dist > ST.bushNear) return 0;
    // видно ли голову и корпус; куст у самого глаза машины не в счёт
    const vis = (ty) => {
      const ddy = ty - ey, l = Math.hypot(dx, ddy, dz);
      if (s.ray(ex, ey, ez, dx / l, ddy / l, dz / l, l, true) < l - 0.05) return 0;
      const k = Math.min(1.5, l * 0.5) / l, ax = ex + dx * k, ay = ey + ddy * k, az = ez + dz * k;
      for (const a of env.bushes()) if (bushBlocks(a, env.base, ax, ay, az, hx, ty, hz, a === this.bushArr ? this.bushOff : -1)) return 0;
      return 1;
    };
    const frac = (vis(hy) + vis(p.y + p.eye * 0.5)) / 2;
    if (!frac) return 0;
    const rate = exposure({ d: dist, sight, light: env.lightAt(p.x, p.y + 1, p.z), eye: p.eye, speed: p.speed, lamp: p.lamp, frac, alarm: this.alarm + (env.night && env.night() ? RCFG.night : 0), infov });
    return this.bush ? rate * 0.5 : rate;
  }

  // В каком кусте сидит игрок (и не выдан ли он).
  bushStep() {
    const env = this.env, p = env.player;
    let found = null, arr = null, off = -1;
    for (const a of env.bushes()) {
      for (let i = 0; i < a.length; i += 4) {
        _b[0] = a[i]; _b[1] = a[i + 1]; _b[2] = a[i + 2]; _b[3] = a[i + 3];
        if (hiddenIn(_b, p.x, p.z, p.y + p.eye - env.base(a[i], a[i + 1]))) { found = [a[i], a[i + 1], a[i + 2], a[i + 3]]; arr = a; off = i; break; }
      }
      if (found) break;
    }
    const idx = found ? Math.round(found[0] * 37 + found[1] * 1013) : -1;
    if (found && idx !== this.bushIdx) {
      // вошёл в куст: кто видел его только что — знает, где он
      for (const r of this.list) if (!r.dead && r.since < ST.enter && r.meter >= ST.enterMin) { r.sawBush = idx; r.last.x = p.x; r.last.y = p.y; r.last.z = p.z; }
    }
    if (!found && this.bush) for (const r of this.list) r.sawBush = -1;
    this.bush = found; this.bushArr = arr; this.bushOff = off; this.bushIdx = idx;
  }

  // Что табло показывает игроку: eye — 0 закрыт, 1 кто-то насторожился, 2 увидели; level — самая полная шкала;
  // dir — куда смотреть (угол на машину в мире); hidden — сидит в кусте и никем не выдан.
  status(out) {
    const p = this.env.player;
    let eye = 0, level = 0, who = null;
    for (const r of this.list) {
      if (r.dead || r.stun > 1000) continue;      // разобранная (events.js) не смотрит
      if (r.state === 'alert') { if (eye < 2 || r.meter > level) who = r; eye = 2; level = 1; } else if (eye < 2 && r.meter > 0.05 && r.meter > level) { level = Math.min(1, r.meter); eye = 1; who = r; }
    }
    out.eye = eye; out.level = level; out.dir = who ? yawTo(who.x - p.x, who.z - p.z) : 0; out.who = who;
    out.hidden = !!this.bush && eye < 2 && !this.list.some((r) => !r.dead && (r.sawBush === this.bushIdx || Math.hypot(r.x - p.x, r.z - p.z) < ST.bushNear));
    out.alarm = this.alarm;
    return out;
  }

  // ------------------------------------------------------------------ движение

  onRail(r) {
    const sq = r.squad, F = sq.form && sq.form[r.slot];
    railAt(sq.route, sq.s - (F ? F.off : r.slot * 2.4), _rp, sq.once);
    // строй: ведущий впереди по правой стороне улицы, остальные — уступом за ним
    const side = F ? F.side : 1.8 + (r.slot % 2) * 1.1, fx = -Math.sin(_rp.yaw), fz = -Math.cos(_rp.yaw);
    r.x = _rp.x - fz * side * (r.d.fly ? 0 : 1); r.z = _rp.z + fx * side * (r.d.fly ? 0 : 1);
    r.y = this.env.base(r.x, r.z, r.y) + r.alt;
    r.yaw = _rp.yaw;
    if (r.body) { r.body.place(r.x, r.y, r.z); r.body.onGround = true; }
  }

  // Машина не входит в стену своей моделью. Тело машины для столкновений — столбик r, а модель выступает дальше:
  // ствол часового — на 0,64 м вперёд, ноги ползуна — на полметра вбок (FOOT). У перегородки в 10 см это значит,
  // что ствол и бок видно из соседней комнаты. Поэтому рядом с игроком машина отодвигается от стены (дверь,
  // перегородка — тонкое и высокое) так, чтобы модель до неё не доставала: вперёд-назад — по курсу, вбок — поперёк.
  // В проёме косяки давят с обеих сторон поровну — машина встаёт посередине, а не застревает. roomF — сколько
  // места перед мордой: на столько выпад удара может уйти вперёд (robodraw).
  // Считать ли упор у машины r: ходит по земле, с выступом, не на маршруте отряда и не дальше 40 м от игрока.
  near(r) {
    const d = r.d, p = this.env.player;
    return !!FOOT[r.kind] && !d.fly && !d.fixed && !r.rail && !r.dead && !(r.squad && r.squad.glean) && Math.abs(r.x - p.x) < 40 && Math.abs(r.z - p.z) < 40 && Math.abs(r.y - p.y) < 8;
  }

  // Есть ли дверь (открытая или закрытая) ближе 1,3 м от машины r — раз в 0,3 с.
  byDoor(r) {
    if (this.time < (r.doorNearT ?? -1)) return r.doorNear;
    r.doorNearT = this.time + 0.3;
    const env = this.env;
    r.doorNear = !!env.doors && env.doors(r.x, r.y, r.z, 1.3).length > 0;
    return r.doorNear;
  }

  standoff(r, dt) {
    // на лестнице — нет: площадка марша у самой стены, упор не дал бы до неё дойти; у двери — тоже: в проём
    // входят наискось, и луч вперёд упирался бы в косяк (а выступ в открытом проёме и так не за стеной)
    if (!this.near(r) || r.stair || r.door || r.bashing || this.byDoor(r)) { r.roomF = 1; return; }
    const F = FOOT[r.kind];
    const fx = -Math.sin(r.yaw), fz = -Math.cos(r.yaw), m = 0.03;
    const tF = this.wallRay(r, fx, fz, F[0] + 0.4), tB = this.wallRay(r, -fx, -fz, F[1] + 0.4);
    const tL = this.wallRay(r, fz, -fx, F[2] + 0.2), tR = this.wallRay(r, -fz, fx, F[2] + 0.2);
    r.roomF = Math.max(0, tF - F[0] - m);
    let back = Math.max(0, F[0] + m - tF) - Math.max(0, F[1] + m - tB), side = Math.max(0, F[2] + m - tL) - Math.max(0, F[2] + m - tR);
    // где места нет ни спереди, ни сзади (узкий коридор поперёк) — не толкается: обе стороны гасят друг друга
    const lim = 2.5 * dt;
    back = Math.max(-lim, Math.min(lim, back)); side = Math.max(-lim, Math.min(lim, side));
    if (Math.abs(back) < 1e-4 && Math.abs(side) < 1e-4) return;
    const b = this.body(r);
    // назад — против курса, вбок — от стены (левая сторона — (fz, −fx))
    b.slide(-fx * back - fz * side, -fz * back + fx * side);
    r.x = b.x; r.z = b.z;
  }

  // Сколько от середины машины r до стены в сторону (dx, dz), не дальше max. Стена — тонкая (до 35 см) коробка
  // выше 1,8 м, от пола машины: стена, перегородка, дверь (не ступенька, не мебель, не машина на улице).
  wallRay(r, dx, dz, max) {
    const s = this.env.solids, x = r.x, z = r.z, y = r.y;
    const list = s.near(Math.min(x, x + dx * max), Math.max(x, x + dx * max), Math.min(z, z + dz * max), Math.max(z, z + dz * max));
    let best = max;
    for (let i = 0; i < list.length; i++) {
      const bx = list[i];
      // только тонкое и высокое — стены и двери (сквозь них видно выступ); машины, столбы, шкафы — нет
      if (bx.ramp || bx.y1 < y + 1.8 || bx.y0 > y + 0.5 || bx.y1 - bx.y0 < 1.8 || Math.min(bx.x1 - bx.x0, bx.z1 - bx.z0) > 0.35) continue;
      // луч и прямоугольник на плане
      let t0 = 0, t1 = best;
      if (Math.abs(dx) < 1e-9) { if (x < bx.x0 || x > bx.x1) continue; }
      else { let a = (bx.x0 - x) / dx, c = (bx.x1 - x) / dx; if (a > c) { const q = a; a = c; c = q; } t0 = Math.max(t0, a); t1 = Math.min(t1, c); }
      if (Math.abs(dz) < 1e-9) { if (z < bx.z0 || z > bx.z1) continue; }
      else { let a = (bx.z0 - z) / dz, c = (bx.z1 - z) / dz; if (a > c) { const q = a; a = c; c = q; } t0 = Math.max(t0, a); t1 = Math.min(t1, c); }
      if (t0 <= t1 && t0 < best) best = t0;
    }
    return best;
  }

  body(r) {
    if (!r.body) { const b = r.body = new Body(this.env.solids); b.r = r.d.r; b.h = r.d.h * r.d.scale; b.place(r.x, r.y, r.z); }
    return r.body;
  }

  // Шаг к точке (tx, tz) со скоростью speed; возвращает расстояние до неё по прямой.
  // direct — без поля путей, по прямой (лестничный марш, короткая площадка).
  move(r, tx, tz, speed, dt, ty = null, direct = false) {
    const d = r.d, dx = tx - r.x, dz = tz - r.z, dist = Math.hypot(dx, dz);
    if (r.lame) speed *= 0.5;      // подорвалась на мине (sapper.js): ходовая перебита
    if (d.fly) return this.fly(r, tx, ty ?? r.y, tz, speed, dt);
    if (dist < 0.08) { r.moving += (0 - r.moving) * Math.min(1, dt * 8); return dist; }
    let ux = dx / dist, uz = dz / dist;
    const b = this.body(r), nav = this.env.nav;
    if (nav && dist > 0.6 && !direct) {
      // поле путей к цели обновляется не чаще трёх раз в секунду, и не больше одного нового поля за кадр
      r.fieldT -= dt;
      if (r.fieldT <= 0 || !r.layer || r.layer.ver !== this.env.solids.ver) {
        const L = nav.layer(r.x, r.y, r.z), had = L.fields.length;
        const f = this.fieldBudget > 0 || had ? L.field(Math.round(tx), Math.round(tz)) : r.field;
        if (L.fields.length !== had) this.fieldBudget--;
        r.layer = L; r.field = f; r.fieldT = 0.35;
      }
      if (r.field && r.layer) {
        const left = r.layer.dir(r.field, r.x, r.z, _o);
        if (left > 0.9 && (_o.x || _o.z)) { ux = _o.x; uz = _o.z; }
      }
    }
    r.yaw = turnTo(r.yaw, yawTo(ux, uz), d.turn * dt);
    const face = Math.cos(angDiff(yawTo(ux, uz), r.yaw)), px = b.x, pz = b.z;
    let st = Math.min(dist, speed * dt * (face > 0.2 ? 1 : 0.15));
    // у стены шаг вперёд — не дальше, чем позволяет выступ модели (standoff): ствол не уходит в перегородку
    if (!r.stair && this.near(r) && !this.byDoor(r)) { const F = FOOT[r.kind], room = this.wallRay(r, ux, uz, F[0] + st + 0.1) - F[0] - 0.03; if (room < st) st = Math.max(0, room); }
    b.step(dt, ux * st, uz * st);
    r.x = b.x; r.y = b.y; r.z = b.z;
    const went = Math.hypot(b.x - px, b.z - pz);
    r.stuck = went < st * 0.25 ? r.stuck + dt : 0;
    r.moving += ((went > 1e-4 ? 1 : 0) - r.moving) * Math.min(1, dt * 8);
    r.walk += went / ((r.d.look || r.kind) === 'sentry' ? 1.45 : 1.2);
    return dist;
  }

  // ------------------------------------------------------------------ этажи и двери

  // Идти к цели, которая может быть на другом этаже и за закрытой дверью. Этаж: машина находит лестничный марш
  // (коробки-пандусы мира), идёт к его концу и проходит по нему. Дверь (force — в погоне): если поле путей до
  // цели не доходит, машина идёт к закрытой двери, которая стоит на пути, и выбивает её. Возвращает расстояние
  // до цели по прямой в плане.
  go(r, tx, ty, tz, speed, dt, force = false) {
    const d = r.d, env = this.env;
    if (d.fly) return this.move(r, tx, tz, speed, dt, ty);
    if (r.charge) {
      // заряд пищит: машина отходит от двери и ждёт
      const c = r.charge;
      if (c.t <= 0) { r.charge = null; r.door = null; r.doorT = 0; }
      else { const D = c.door, b = RCFG.breach.back; this.move(r, D.ax + D.nx * D.sg * b, D.az + D.nz * D.sg * b, speed, dt, null, true); r.stuck = 0; return Math.hypot(tx - r.x, tz - r.z); }
    }
    if (r.bashing) {
      // замах по двери (или установка заряда): стоит лицом к ней
      const B = r.bashing, D = B.door;
      r.yaw = turnTo(r.yaw, yawTo(D.x - r.x, D.z - r.z), d.turn * dt);
      r.moving += (0 - r.moving) * Math.min(1, dt * 8);
      if ((B.t -= dt) <= 0) {
        r.bashing = null;
        if (B.charge) {
          r.doorCd = RCFG.breach.cd;
          if (D.shut()) {
            const c = { door: D, x: D.x + D.nx * D.sg * 0.14, y: D.y + 1.15, z: D.z + D.nz * D.sg * 0.14, t: RCFG.breach.fuse, beep: 0, by: r, cls: d.armor || 0 };
            this.charges.push(c); r.charge = c;
            env.event('charge', r, c);
          }
        } else {
          r.doorCd = d.cd;
          const broke = D.hit(d.dmg, d.armor || 0);
          env.event('bash', r, D);
          if (broke) { env.event('doorbreak', r, D); r.door = null; r.doorT = 0; }
        }
      }
      return Math.hypot(tx - r.x, tz - r.z);
    }
    if (r.doorCd > 0) r.doorCd -= dt;
    let wx = tx, wz = tz, direct = false, k = 1;
    const w = this.stairs(r, tx, ty, tz, dt);
    if (w) { wx = w.x; wz = w.z; direct = w.direct; k = w.k; }
    if (!force) r.door = null;
    if (force && !direct && env.doors) {
      r.doorT = (r.doorT || 0) - dt;
      if (r.doorT <= 0 && this.doorBudget > 0) { this.doorBudget--; r.doorT = 0.6 + Math.random() * 0.2; r.door = this.doorInWay(r, wx, wz); }
      const D = r.door;
      if (D) {
        if (!D.shut()) { r.door = null; r.doorT = 0; }
        else {
          const dd = this.move(r, D.ax, D.az, speed, dt);
          if (dd < 0.5 && !(r.doorCd > 0)) {
            if (d.breach) { r.bashing = { door: D, t: RCFG.breach.plant, charge: true }; env.event('plant', r, D); }
            else { r.bashing = { door: D, t: d.wind + 0.2 }; env.event('wind', r, null); }
          }
          return Math.hypot(tx - r.x, tz - r.z);
        }
      }
    }
    this.move(r, wx, wz, speed * k, dt, null, direct);
    return Math.hypot(tx - r.x, tz - r.z);
  }

  // Поиск после погони: следующая дверь рядом с местом, где игрок пропал, — машина идёт за неё (закрытую выбьет
  // по дороге) и оглядывается там. Ближние двери раньше; в каждую заглядывает один раз.
  nextRoom(r) {
    const env = this.env, L = r.lost;
    if (!env.doors || !L) return false;
    const seen = r.seen || (r.seen = new Set());
    let best = null, bs = Infinity;
    for (const D of env.doors(L.x, r.y, L.z, RCFG.roomNear)) {
      if (seen.has(D.id) || D.out || (D.shut() && !D.breakable)) continue;      // наружные двери — не комната
      const sc = Math.hypot(D.x - L.x, D.z - L.z) + 0.5 * Math.hypot(D.x - r.x, D.z - r.z);
      if (sc < bs) { bs = sc; best = D; }
    }
    if (!best) { r.rooms = 0; return false; }
    seen.add(best.id); r.rooms--;
    // за дверь — на ту сторону, где машины сейчас нет
    const sg = (r.x - best.x) * best.nx + (r.z - best.z) * best.nz > 0 ? -1 : 1;
    this.suspect(r, best.x + best.nx * sg * 1.9, r.y, best.z + best.nz * sg * 1.9, true);
    return true;
  }

  // Заряды на дверях: пищат всё чаще и рвутся. Дверь сносит; вспышка достаёт игрока, если он рядом и между ним и
  // дверью нет стены: по свою сторону двери — всегда, по ту — если дверь вылетела.
  chargesStep(dt) {
    const env = this.env, p = env.player, s = env.solids, B = RCFG.breach;
    for (let i = this.charges.length - 1; i >= 0; i--) {
      const c = this.charges[i], D = c.door;
      c.t -= dt;
      if (c.t > 0) {
        if ((c.beep -= dt) <= 0) { c.beep = Math.max(0.11, c.t * 0.22); c.lit = 0.12; env.event('beep', null, c); }
        if (c.lit > 0) c.lit -= dt;
        continue;
      }
      this.charges.splice(i, 1);
      const broke = D.shut() ? D.hit(B.door, Math.max(1, c.cls)) : true;
      env.event('blast', c.by, { x: c.x, y: c.y, z: c.z, broke });
      if (broke) env.event('doorbreak', c.by, D);
      if (p.dead) continue;
      const py = p.y + p.eye * 0.6;
      if (Math.abs(py - c.y) > 1.9) continue;
      let hit = 0;
      for (const sg of broke ? [D.sg, -D.sg] : [D.sg]) {
        const ox = D.x + D.nx * sg * 0.35, oz = D.z + D.nz * sg * 0.35, dx = p.x - ox, dy = py - c.y, dz = p.z - oz, l = Math.hypot(dx, dy, dz);
        if (l > B.r) continue;
        if (l < 0.3 || s.ray(ox, c.y, oz, dx / l, dy / l, dz / l, l, true) >= l - 0.05) hit = Math.max(hit, B.dmg * (1 - 0.7 * l / B.r));
      }
      if (hit > 0) env.hurt(hit, c.x, c.y, c.z, 'blast');
    }
  }

  // Гранаты: летят, падают, пищат и рвутся. Достаёт, если между местом взрыва и игроком нет стены.
  lobsStep(dt) {
    const env = this.env, p = env.player, s = env.solids;
    for (let i = this.lobs.length - 1; i >= 0; i--) {
      const L = this.lobs[i];
      L.t -= dt;
      if (L.t > 0) { if ((L.beep -= dt) <= 0) { L.beep = Math.max(0.12, L.t * 0.3); L.lit = 0.1; env.event('beep', null, L); } if (L.lit > 0) L.lit -= dt; continue; }
      this.lobs.splice(i, 1);
      env.event('blast', L.by, { x: L.x, y: L.y + 0.3, z: L.z, broke: false });
      this.noise(L.x, L.y, L.z, 30, 'impact');
      if (p.dead) continue;
      const py = p.y + p.eye * 0.6, dx = p.x - L.x, dy = py - L.y - 0.3, dz = p.z - L.z, l = Math.hypot(dx, dy, dz);
      if (l > L.r) continue;
      if (l < 0.3 || s.ray(L.x, L.y + 0.3, L.z, dx / l, dy / l, dz / l, l, true) >= l - 0.05) env.hurt(L.dmg * (1 - 0.65 * l / L.r), L.x, L.y, L.z, 'blast');
    }
  }

  // Лестница к цели на другой высоте: куда идти сейчас — { x, z, direct, k } или null (этаж тот же, лестницы нет).
  stairs(r, tx, ty, tz, dt) {
    let S = r.stair;
    if (S && S.phase === 1) {
      // на марше: до его дальнего конца, ни на что не отвлекаясь
      S.t += dt;
      const dd = Math.hypot(S.ox - r.x, S.oz - r.z);
      if ((Math.abs(r.y - S.oy) < 0.3 && dd < 0.45) || r.stuck > 1.5 || S.t > 14) { r.stair = S = null; r.stuck = 0; }
      else return { x: S.ox, z: S.oz, direct: true, k: RCFG.stairK };
    }
    if (Math.abs(ty - r.y) <= RCFG.floorGap) { r.stair = null; return null; }
    const up = ty > r.y;
    if (S && (S.up !== up || (S.t += dt) > 10)) S = r.stair = null;
    if (!S) {
      // марш, чей ближний конец на высоте машины: вверх — нижний, вниз — верхний; ближе к машине и к цели
      let best = null, bs = Infinity;
      for (const f of this.flights(r.x, r.z)) {
        if (Math.abs((up ? f.ly : f.hy) - r.y) > 0.45) continue;
        const ex = up ? f.lx : f.hx, ez = up ? f.lz : f.hz, ox = up ? f.hx : f.lx, oz = up ? f.hz : f.lz;
        const sc = Math.hypot(ex - r.x, ez - r.z) + 0.6 * Math.hypot(ox - tx, oz - tz);
        if (sc < bs) { bs = sc; best = { up, phase: 0, t: 0, ex, ez, ox, oz, oy: up ? f.hy : f.ly }; }
      }
      if (!best) return null;
      S = r.stair = best;
    }
    const de = Math.hypot(S.ex - r.x, S.ez - r.z);
    if (de < 0.35) { S.phase = 1; S.t = 0; r.stuck = 0; return { x: S.ox, z: S.oz, direct: true, k: RCFG.stairK }; }
    return { x: S.ex, z: S.ez, direct: de < 3, k: 1 };
  }

  // Лестничные марши рядом (пандусы мира с толщиной): нижний конец (lx, lz, ly) и верхний (hx, hz, hy) — точки
  // на площадках в полушаге от края марша.
  flights(x, z) {
    const out = [], M = 0.5;
    for (const b of this.env.solids.near(x - 16, x + 16, z - 16, z + 16)) {
      const q = b.ramp;
      if (!q || !q.th || b.on === false) continue;
      const X = q.ax === 'x', a0 = X ? b.x0 : b.z0, a1 = X ? b.x1 : b.z1, c = X ? (b.z0 + b.z1) / 2 : (b.x0 + b.x1) / 2;
      const lo = q.ya < q.yb ? a0 - M : a1 + M, hi = q.ya < q.yb ? a1 + M : a0 - M;
      out.push({ lx: X ? lo : c, lz: X ? c : lo, ly: Math.min(q.ya, q.yb), hx: X ? hi : c, hz: X ? c : hi, hy: Math.max(q.ya, q.yb) });
    }
    return out;
  }

  // Закрытая дверь на пути к точке (wx, wz): null, если путь есть или двери нет. Берётся дверь, до которой
  // машина может дойти и от которой до цели ближе всего: { x, z, ax, az — куда встать, shut(), hit() }.
  doorInWay(r, wx, wz) {
    const env = this.env, nav = env.nav;
    if (!nav) return null;
    const L = nav.layer(r.x, r.y, r.z), c = L.free(r.x, r.z);
    if (c < 0) return null;
    const f = L.field(Math.round(wx), Math.round(wz));
    if (!f || f[c] !== NAV.FAR) return null;      // путь есть (или цель вне слоя — тогда и дверь не поможет)
    const fr = L.field(r.x, r.z);                  // расстояния от самой машины
    if (!fr) return null;
    let best = null, bs = Infinity;
    const here = Math.hypot(r.x - wx, r.z - wz);
    for (const D of env.doors(r.x, r.y, r.z, RCFG.doorSee)) {
      if (!D.breakable || !D.shut()) continue;
      for (const sg of [1, -1]) {
        const ca = L.free(D.x + D.nx * 0.62 * sg, D.z + D.nz * 0.62 * sg);
        if (ca < 0 || fr[ca] === NAV.FAR) continue;
        // с какой стороны двери оказалась свободная клетка: по ту сторону — не подход
        const ax = L.x0 + (ca % NAV.SIZE + 0.5) * NAV.CELL, az = L.z0 + (Math.floor(ca / NAV.SIZE) + 0.5) * NAV.CELL;
        if (((ax - D.x) * D.nx + (az - D.z) * D.nz) * sg < 0.2) continue;
        // дверь должна вести к цели: за ней не дальше, чем отсюда
        const beyond = Math.hypot(D.x - D.nx * 0.6 * sg - wx, D.z - D.nz * 0.6 * sg - wz);
        if (beyond > here + 0.5) continue;
        const sc = fr[ca] * NAV.CELL / 10 + 1.3 * beyond;
        if (sc < bs) { bs = sc; best = { x: D.x, y: D.y, z: D.z, nx: D.nx, nz: D.nz, sg, ax, az, shut: D.shut, hit: D.hit, id: D.id }; }
      }
    }
    return best;
  }

  // Полёт к точке: упёрся — облетает сверху.
  fly(r, tx, ty, tz, speed, dt) {
    const s = this.env.solids, dx = tx - r.x, dy = ty - r.y, dz = tz - r.z, dist = Math.hypot(dx, dy, dz);
    if (dist < 0.05) return dist;
    const st = Math.min(dist, speed * dt);
    let nx = r.x + dx / dist * st, ny = r.y + dy / dist * st, nz = r.z + dz / dist * st;
    if (s.solidAt(nx, ny, nz) || s.solidAt(nx, ny - 0.2, nz)) {
      nx = r.x; nz = r.z; ny = r.y + speed * dt;
      if (s.solidAt(nx, ny + 0.3, nz)) ny = r.y;
    }
    const g = this.env.base(nx, nz, r.y) + 0.4;
    r.vx = (nx - r.x) / dt; r.vz = (nz - r.z) / dt;
    r.x = nx; r.y = Math.max(g, ny); r.z = nz;
    if (Math.hypot(dx, dz) > 0.3) r.yaw = turnTo(r.yaw, yawTo(dx, dz), r.d.turn * dt);
    r.moving = 1;
    return dist;
  }

  // ------------------------------------------------------------------ шаг

  update(dt) {
    const env = this.env, p = env.player;
    this.time += dt;
    if (this.alarm > 0) { this.alarm = Math.max(0, this.alarm - dt / RCFG.alarmFade); this.save.alarm = Math.round(this.alarm * 100) / 100; }
    this.fieldBudget = 1; this.doorBudget = 1; this.shotHeard = false;
    this.bushT = (this.bushT || 0) - dt;
    if (this.bushT <= 0) { this.bushT = 0.1; this.bushStep(); }
    // маршруты: отряд идёт, пока все его машины в строю
    for (const sq of this.squads) {
      const m = sq.members;
      if (!m.length) continue;
      if (sq.glean) { if (!m[0].dead) this.gleanStep(sq, m[0], dt); continue; }
      if (m.every((r) => r.rail)) {
        sq.s += sq.speed * dt;
        if (sq.convoy && sq.s >= sq.total) {
          // конвой ушёл из города
          this.list = this.list.filter((r) => r.squad !== sq); sq.members = [];
          continue;
        }
        if (sq.once && !sq.convoy && sq.s >= sq.total - 0.5 && !sq.done) {
          // подмога дошла: сходит с улицы и осматривает место
          sq.done = true;
          for (const r of m) { r.rail = false; this.suspect(r, sq.goal.x + (Math.random() - 0.5) * 4, r.y, sq.goal.z + (Math.random() - 0.5) * 4, true); }
          continue;
        }
        for (const r of m) { this.onRail(r); r.moving = 1; r.walk += sq.speed * dt / 1.45; }
      } else for (const r of m) if (r.rail) r.moving += (0 - r.moving) * Math.min(1, dt * 8);      // ждёт отставших
      if (sq.callT > 0 && !sq.called) {
        const lead = m.find((r) => r.leader && !r.dead), halt = sq.convoy && lead && lead.state !== 'alert' && lead.state !== 'idle';      // конвой стоит: зовёт и не видя игрока
        if (!lead || this.quiet || (lead.state !== 'alert' && !halt)) sq.callT = 0;
        else if (!(lead.stun > 0) && (sq.callT += dt) > (sq.convoy ? RCFG.convoy.call : RCFG.call) + 0.01) {
          // слышит ли кто-нибудь: узел связи района того, кто зовёт
          const cut = env.cut?.(sq.convoy ? sq.convoy.zone : zoneAt(lead.z)) || false;
          sq.called = true; this.raise(1, halt ? sq.hx : lead.last.x, halt ? sq.hz : lead.last.z, !cut); env.event(cut ? 'cut' : 'backup', lead, null);
        }
      }
    }
    this.camStep();
    for (const r of this.list) if (!r.dead) { this.step(r, dt); this.standoff(r, dt); }
    if (this.charges.length) this.chargesStep(dt);
    if (this.lobs.length) this.lobsStep(dt);
    // убитые лежат несколько секунд и пропадают
    for (let i = this.list.length - 1; i >= 0; i--) {
      const r = this.list[i];
      if (!r.dead) continue;
      r.dieT += dt;
      // убитая машина заваливается и через треть секунды рассыпается на куски
      if (!r.wrecked && r.dieT > (r.d.fly ? 0.12 : 0.32)) { r.wrecked = true; this.env.event('wreck', r, null); }
      if (r.dieT > 6) this.list.splice(i, 1);
    }
    for (const sq of this.squads) if (sq.members.some((r) => r.dead)) sq.members = sq.members.filter((r) => !r.dead);
    // подмога, что вернулась на улицу, уходит
    for (let i = this.squads.length - 1; i >= 0; i--) {
      const sq = this.squads[i];
      if (!sq.temp) continue;
      if (!sq.members.length || (sq.done && sq.members.every((r) => r.state === 'idle') && Math.hypot(sq.members[0].x - p.x, sq.members[0].z - p.z) > 60)) {
        for (const r of sq.members) { const k = this.list.indexOf(r); if (k >= 0) this.list.splice(k, 1); }
        this.squads.splice(i, 1);
      }
    }
    this.shotsStep(dt);
    this.heardNow.length = 0;
  }

  // Конвой остановлен у точки (x, z): тягачи встают, охрана расходится кругом и ищет, ведущий зовёт подмогу.
  halt(sq, x, z) {
    if (!sq || !sq.convoy || this.time - sq.haltAt < RCFG.convoy.again) return;
    sq.haltAt = this.time; sq.hx = x; sq.hz = z;
    const m = sq.members.filter((r) => !r.dead), n = m.filter((r) => !r.d.hauler).length, R = RCFG.convoy.ring;
    let i = 0;
    for (const r of m) {
      if (r.d.hauler) { this.brake(r); continue; }
      const a = (i++ / n) * TAU + 0.4;
      this.suspect(r, x + Math.cos(a) * R, r.y, z + Math.sin(a) * R, true);
    }
    const lead = m.find((r) => r.leader);
    if (lead && !this.quiet && !sq.called && sq.callT <= 0) { sq.callT = 0.01; this.env.event('call', lead, null); }
  }

  // Сборщик на своём круге (gleaner.js): идёт от остановки к остановке, стоит у подъездов и тайника; насторожился —
  // замер и смотрит; увидел игрока — бежит по кругу прочь от него и, скрывшись, пропадает.
  gleanStep(sq, r, dt) {
    const G = sq.glean, p = this.env.player, T = sq.total, far = Math.hypot(r.x - p.x, r.z - p.z), still = () => { r.moving += (0 - r.moving) * Math.min(1, dt * 8); };
    if (r.stun > 0) return;
    if (r.state === 'suspect' && r.stateT < 3.5) { still(); if (r.target) r.yaw = turnTo(r.yaw, yawTo(r.target.x - r.x, r.target.z - r.z), r.d.turn * dt); return; }
    let v = r.d.slow;
    if (r.state === 'alert') {
      if (!G.dir) { G.t = 0; G.flip = 0; this.env.event('glean', r, 'spook'); }
      G.t += dt; G.flip -= dt;
      if (!G.dir || (G.flip <= 0 && far < 14)) {
        // в какую сторону круга дальше от игрока
        const d = (o) => { railAt(sq.route, sq.s + o, _rp); return Math.hypot(_rp.x - p.x, _rp.z - p.z); };
        G.dir = d(7) >= d(-7) ? 1 : -1; G.flip = 4;
      }
      if ((far > 55 && r.since > 1.5) || (G.t > 40 && far > 22 && r.since > 1.5)) { this.env.event('glean', r, 'away'); return; }
      v = r.d.speed * G.dir;
    } else {
      if (r.state !== 'idle') { r.state = 'idle'; r.stateT = 0; }
      if (G.wait > 0) {
        still();
        if ((G.wait -= dt) <= 0 && G.at) this.env.event('glean', r, 'load');
        return;
      }
    }
    const was = sq.s;
    sq.s = (((sq.s + v * dt) % T) + T) % T;
    if (v > 0 && r.state === 'idle') for (const q of G.stops) if (sq.s < was ? q.s > was || q.s <= sq.s : q.s > was && q.s <= sq.s) { G.wait = q.wait; G.at = q.den; }
    railAt(sq.route, sq.s, _rp);
    r.x = _rp.x; r.z = _rp.z; r.y = this.env.base(r.x, r.z);
    r.yaw = turnTo(r.yaw, _rp.yaw + (v < 0 ? Math.PI : 0), r.d.turn * dt);
    this.body(r).place(r.x, r.y, r.z); r.body.onGround = true;
    r.moving = 1; r.walk += Math.abs(v) * dt / 1.2;
  }

  // Тягач встал.
  brake(r) { r.state = 'suspect'; r.stateT = 0; r.rail = false; r.target = null; }

  // Тягач едет в строю или стоит: трогается, когда охрана успокоилась. С выбитой гусеницей — уже никогда.
  haul(r, dt) {
    r.meter = 0;
    if (r.rail) return;
    r.moving += (0 - r.moving) * Math.min(1, dt * 4);
    if (r.halted) { r.state = 'idle'; return; }
    if (r.squad && r.squad.members.some((m) => !m.dead && !m.d.hauler && !m.rail)) { r.stateT = 0; return; }
    if (r.stateT > 3) { r.state = 'idle'; r.stateT = 0; r.rail = !!r.squad; }
  }

  alert(r, quiet = false) {
    if (r.d.hauler) { this.brake(r); this.halt(r.squad, r.x, r.z); return; }
    if (r.state === 'alert') return;
    const p = this.env.player;
    r.state = 'alert'; r.stateT = 0; r.meter = 1.2; r.everAlert = true; r.alertT = 0.4; r.rail = false; r.cd = Math.max(r.cd, 0.5);
    r.last.x = p.x; r.last.y = p.y; r.last.z = p.z;
    if (!quiet) this.env.event('alert', r, null);
    if (r.kind === 'watcher') {
      // камера вызывает охрану: пара машин района бегом с перекрёстка поближе (от 35 м); пока камера видит
      // игрока, она ведёт их к нему (camStep). Раз в 30 с.
      if (this.quiet || this.time - (r.rang || -99) <= 30) return;
      r.rang = this.time;
      this.raise(1, p.x, p.z, false);
      const sq = this.backup(p.x, p.z, CAM.min, CAM.speed);
      if (sq) { sq.cam = r; this.env.event('camcall', r, null); }
      return;
    }
    // отряд узнаёт сразу; ведущий начинает вызывать подмогу
    const sq = r.squad;
    if (sq) {
      for (const m of sq.members) if (m !== r && !m.dead && m.state !== 'alert') this.alert(m, true);
      if (!this.quiet && !sq.called && sq.callT <= 0 && sq.members.some((m) => m.leader)) { sq.callT = 0.01; this.env.event('call', r, null); }
    }
  }

  // Охрана, вызванная камерой: пока камера цела и видит игрока, цель отряда — где он сейчас; дошедшие до места и
  // ещё не увидевшие его идут туда же.
  camStep() {
    const p = this.env.player;
    for (const sq of this.squads) {
      const c = sq.cam;
      if (!c) continue;
      if (c.dead || c.since > 0.5) continue;
      sq.goal.x = p.x; sq.goal.z = p.z;
      if (sq.done) for (const r of sq.members) if (!r.dead && r.state === 'suspect' && r.target && Math.hypot(r.target.x - p.x, r.target.z - p.z) > 3) { r.target.x = p.x; r.target.y = p.y; r.target.z = p.z; r.hurry = true; }
    }
  }

  suspect(r, x, y, z, hurry = false) {
    if (r.state === 'alert' || r.d.fixed) return;
    if (r.d.hauler) { this.brake(r); return; }
    if (r.squad && r.squad.glean && hurry) { this.alert(r); return; }      // выстрел или удар — сборщик убегает
    if (r.state !== 'suspect') this.env.event('suspect', r, null);
    r.state = 'suspect'; r.stateT = 0; r.lookT = 0; r.rail = false; r.hurry = hurry;
    r.target = { x, y, z };
  }

  // Толчок: удар оружием сдвигает машину в сторону (ux, uz) — импульс imp делится на её массу (по запасу
  // прочности: ползун отлетает на полметра, тяжёлая почти не сдвигается). Стоящие на месте не сдвигаются.
  knock(r, ux, uz, imp) {
    const d = r.d;
    if (d.fixed || r.dead) return;
    const dv = Math.min(4, imp * RCFG.knock / (20 + r.max * 0.6));
    r.kvx = (r.kvx || 0) + ux * dv; r.kvz = (r.kvz || 0) + uz * dv;
  }

  step(r, dt) {
    const env = this.env, p = env.player, d = r.d;
    if (r.hitT > 0) r.hitT -= dt;
    if (r.stagT > 0) r.stagT -= dt;
    if (r.kvx || r.kvz) {
      // скольжение от толчка: со стенами (тело машины), быстро гаснет
      const b = this.body(r), sp = Math.hypot(r.kvx, r.kvz);
      if (sp < 0.05) { r.kvx = r.kvz = 0; }
      else {
        if (d.fly) { r.x += r.kvx * dt; r.z += r.kvz * dt; }
        else { b.step(dt, r.kvx * dt, r.kvz * dt); r.x = b.x; r.y = b.y; r.z = b.z; }
        const f = Math.max(0, 1 - dt * 7); r.kvx *= f; r.kvz *= f;
      }
    }
    r.rockVP += (-r.rockP * 150 - r.rockVP * 11) * dt; r.rockP += r.rockVP * dt;
    r.rockVR += (-r.rockR * 150 - r.rockVR * 11) * dt; r.rockR += r.rockVR * dt;
    if (r.shove > 0) r.shove = Math.max(0, r.shove - dt * 5);
    if (r.alertT > 0) r.alertT -= dt;
    for (const m of r.mods) if (m.kick > 0) m.kick = Math.max(0, m.kick - dt * 5);
    if (r.stun > 0) { r.stun -= dt; r.moving = 0; return; }
    const far = Math.hypot(r.x - p.x, r.z - p.z);
    const active = far < RCFG.active;
    // восприятие — десять раз в секунду
    r.tick -= dt;
    if (r.tick <= 0) { r.tick += 0.1; r.rate = active ? this.sense(r) : 0; }
    if (r.rate > 0) { r.since = 0; if (r.meter > 0.2 || r.state === 'alert') { r.last.x = p.x; r.last.y = p.y; r.last.z = p.z; } } else r.since += dt;
    if (r.state !== 'alert') {
      r.meter = meterStep(r.meter, r.rate * (r.state === 'search' ? 2.5 : 1), r.since, dt);
      if (r.meter >= ST.seen) this.alert(r);
      else if (r.meter >= ST.suspect && r.state !== 'suspect' && r.state !== 'search') this.suspect(r, r.last.x, r.last.y, r.last.z);
    }
    if (active) for (const n of this.heardNow) {
      const dn = Math.hypot(n.x - r.x, n.y - r.y, n.z - r.z), k = (n.y < -1.2) !== (r.y < -1.2) && Math.abs(n.y - r.y) > 4 ? 0 : heard(dn, n.r * (Math.abs(n.y - r.y) > 2.5 ? 0.6 : 1) * (d.ear || 1));
      if (!k) continue;
      if (n.kind === 'shot') { r.meter = Math.max(r.meter, 0.8); if (r.state !== 'alert') this.suspect(r, n.x, n.y, n.z, true); if (!this.shotHeard) { this.shotHeard = true; this.raise(0.34, n.x, n.z, false); } }
      else if (r.state !== 'alert') {
        r.meter = Math.min(0.95, r.meter + k);
        // охрана конвоя, только что вставшая в круг, на сам взрыв не сбегается
        if (r.meter >= ST.suspect && !(r.squad && r.squad.convoy && this.time - r.squad.haltAt < 2)) this.suspect(r, n.x + (Math.random() - 0.5) * 2, n.y, n.z + (Math.random() - 0.5) * 2, r.huntT > this.time);
      }
    }
    r.stateT += dt;
    if (r.cd > 0) r.cd -= dt;
    if (d.hauler) { this.haul(r, dt); return; }
    if (r.wait && r.state === 'idle') { r.moving = 0; r.meter = 0; return; }      // в засаде (hunt.js)
    // оптика водит по сторонам, пока машина никого не видит
    // Замыкающий патруля время от времени оглядывается: идти за патрулём след в след нельзя.
    const sweep = d.sweep || 0.5, sq = r.squad;
    const back = sq && sq.glean ? r.state === 'idle' && !(sq.glean.wait > 0) && (this.time + r.seed) % 9 < 2.2 : r.rail && sq && sq.members.length > 1 && sq.members[sq.members.length - 1] === r && (this.time + r.seed) % RCFG.glance[0] < RCFG.glance[1];
    r.scan += ((r.state === 'alert' ? 0 : back ? Math.PI : Math.sin(this.time * (d.fixed ? d.turn : 0.9) + r.seed) * sweep) - r.scan) * Math.min(1, dt * 5);
    if (sq && sq.glean) return;      // ход — gleanStep

    if (d.fixed) {
      if (r.state === 'alert') {
        r.scan = angDiff(yawTo(p.x - r.x, p.z - r.z), r.yaw);
        if (r.since > RCFG.lose) { r.state = 'idle'; r.meter = 0.5; r.wind = 0; }
        else if (d.shot && !r.nogun) this.perchShot(r, dt);
      }
      return;
    }
    switch (r.state) {
      case 'idle': this.idle(r, dt); break;
      case 'suspect': {
        const t = r.target;
        if (r.stateT < 0.8 && !r.hurry) { r.yaw = turnTo(r.yaw, yawTo(t.x - r.x, t.z - r.z), d.turn * dt); r.moving = 0; break; }      // сперва смотрит
        const dist = d.fly ? this.move(r, t.x, t.z, r.hurry ? d.speed : d.slow * 1.3, dt, t.y + 2.5) : this.go(r, t.x, t.y, t.z, r.hurry ? d.speed : d.slow * 1.3, dt, !!r.hurry);
        const busy = !!(r.stair || r.door || r.bashing || r.charge);      // на лестнице и у двери время не идёт
        if (busy) { r.stateT = Math.min(r.stateT, 20); if (r.door || r.bashing) r.stuck = 0; }
        if ((dist < 1.4 && Math.abs(t.y - r.y) < 1.3 && !(r.stair && r.stair.phase) && !r.door && !r.bashing && !r.charge) || (!busy && r.stuck > 1.5) || r.stateT > 25 || (r.busyT = busy ? (r.busyT || 0) + dt : 0) > RCFG.bash) { r.state = 'search'; r.stateT = 0; r.lookT = RCFG.look; r.lookYaw = r.yaw; r.stuck = 0; }
        break;
      }
      case 'search':
        // оглядывается: поворачивается то в одну, то в другую сторону
        r.moving += (0 - r.moving) * Math.min(1, dt * 8);
        r.yaw = turnTo(r.yaw, (r.lookYaw ?? r.yaw) + Math.sin(r.stateT * 1.3) * 1.4, d.turn * 0.6 * dt);
        if (r.rooms > 0 && r.huntT > this.time && r.stateT > RCFG.peek && this.nextRoom(r)) break;
        if (r.stateT > (r.lookT || RCFG.search)) { r.state = 'back'; r.stateT = 0; r.sawBush = -1; r.huntT = 0; }
        break;
      case 'back': {
        let hx = r.home.x, hz = r.home.z, hy = r.home.y;
        if (r.squad) { const y0 = r.y, x0 = r.x, z0 = r.z, yw = r.yaw; this.onRail(r); hx = r.x; hz = r.z; hy = r.y; r.x = x0; r.y = y0; r.z = z0; r.yaw = yw; if (r.body) r.body.place(x0, y0, z0); }
        const dist = d.fly ? this.move(r, hx, hz, d.slow * 1.5, dt, hy) : this.go(r, hx, hy, hz, d.slow * 1.5, dt, false);
        if ((dist < 0.8 && Math.abs(hy - r.y) < 1.3) || (!r.stair && r.stuck > 3) || r.stateT > (r.stair ? 90 : 40)) { r.state = 'idle'; r.stateT = 0; r.stuck = 0; if (r.squad) r.rail = true; }
        break;
      }
      case 'alert': this.fight(r, dt, far); break;
    }
  }

  // Снайпер на крыше: видит — целится (луч в цель всё время прицела) и стреляет; цель скрылась — выстрела нет.
  perchShot(r, dt) {
    const d = r.d, sees = r.since < 0.25, p = this.env.player;
    if (r.wind > 0) {
      r.wind -= dt;
      if (r.wind <= 0) { if (sees) this.fire(r, d.shot); r.cd = d.shot.cd * (0.85 + Math.random() * 0.3); }
      return;
    }
    if (sees && r.cd <= 0 && Math.hypot(p.x - r.x, p.z - r.z) < d.shot.range) { r.wind = d.shot.wind; r.windKind = 'shot'; this.env.event('aim', r, null); }
  }

  idle(r, dt) {
    if (r.rail) return;
    if (!r.wander) { r.moving += (0 - r.moving) * Math.min(1, dt * 8); return; }
    // бродит около своего места: точка рядом, до которой видно пол
    r.wanderT -= dt;
    if (r.wanderT <= 0 || !r.target) {
      r.wanderT = 4 + Math.random() * 6;
      const a = Math.random() * TAU, l = 2 + Math.random() * r.wander, tx = r.home.x + Math.cos(a) * l, tz = r.home.z + Math.sin(a) * l;
      const dx = tx - r.x, dz = tz - r.z, dl = Math.hypot(dx, dz) || 1;
      r.target = this.env.solids.ray(r.x, r.y + 0.3, r.z, dx / dl, 0, dz / dl, dl) >= dl - 0.01 ? { x: tx, y: r.y, z: tz } : null;
    }
    if (r.target) { if (this.move(r, r.target.x, r.target.z, r.d.slow, dt) < 0.3 || r.stuck > 1) { r.target = null; r.stuck = 0; } } else r.moving += (0 - r.moving) * Math.min(1, dt * 8);
  }

  fight(r, dt, far) {
    const env = this.env, p = env.player, d = r.d, sees = r.since < 0.25, knows = r.since < RCFG.lose;
    if (!knows || p.dead || far > RCFG.active) {
      // потеряла: идёт на последнее известное место и оглядывается
      r.state = 'suspect'; r.stateT = 1; r.hurry = true; r.target = { x: r.last.x, y: r.last.y, z: r.last.z }; r.meter = 0.9; r.wind = 0;
      r.huntT = this.time + RCFG.hunt; r.rooms = d.fly ? 0 : RCFG.rooms; r.lost = { x: r.last.x, y: r.last.y, z: r.last.z }; r.seen = null;
      if (p.dead) { r.state = 'back'; r.meter = 0; r.huntT = 0; }
      return;
    }
    const tx = sees ? p.x : r.last.x, tz = sees ? p.z : r.last.z, ty = sees ? p.y : r.last.y;
    const dx = tx - r.x, dz = tz - r.z, hd = Math.hypot(dx, dz), dy = ty - r.y;
    const shot = d.shot && !r.nogun ? d.shot : null;
    // игрок скрылся за дверью или щитом убежища: машина идёт к преграде и ломает её
    const bar = env.barrier && !sees && !d.breach && !(r.wind > 0 && r.windKind !== 'bash') ? env.barrier(r) : null;      // с зарядом — через go()
    if (bar) {
      r.bashT = (r.bashT || 0) + dt;
      if (r.bashT > RCFG.bash) { r.state = 'back'; r.stateT = 0; r.meter = 0; r.bashT = 0; r.wind = 0; return; }
      r.since = Math.min(r.since, 1);
      if (r.wind > 0) {
        r.wind -= dt; r.moving += (0 - r.moving) * Math.min(1, dt * 8);
        if (r.wind <= 0) { bar.hit(d.dmg, d.armor || 0); env.event('bash', r, bar); r.cd = d.cd; }
        return;
      }
      const dist = d.fly ? this.fly(r, bar.x, bar.y, bar.z, d.speed, dt) : this.go(r, bar.x, bar.y, bar.z, d.speed, dt, true);
      if (dist < bar.near && r.cd <= 0) { r.wind = d.wind; r.windKind = 'bash'; env.event('wind', r, null); }
      return;
    }
    r.bashT = 0;
    if (r.wind > 0) {
      // замах или прицел: стоит и доворачивается
      r.wind -= dt;
      r.yaw = turnTo(r.yaw, yawTo(dx, dz), d.turn * dt);
      r.moving += (0 - r.moving) * Math.min(1, dt * 8);
      if (r.wind <= 0) {
        if (r.windKind === 'shot') { if (sees && shot) this.fire(r, shot); r.cd = d.shot.cd * (0.8 + Math.random() * 0.4); }      // ствол могли выбить, пока целилась
        else { if (Math.hypot(p.x - r.x, p.z - r.z) < d.reach + 0.35 && Math.abs(p.y - r.y + (d.fly ? 1.2 : 0)) < 1.5) env.hurt(d.dmg, r.x, r.y, r.z, r.kind); r.cd = d.cd; if (d.fly) r.retreat = 1.2; }
      }
      return;
    }
    if (d.fly) {
      // дрон: заходит на голову, клюёт и отходит вверх
      if (r.retreat > 0) { r.retreat -= dt; this.fly(r, r.x - dx / (hd || 1) * 2, ty + 3.5, r.z - dz / (hd || 1) * 2, d.speed * 0.7, dt); return; }
      const dist = this.fly(r, tx, ty + p.eye - 0.2, tz, d.speed, dt);
      if (dist < d.reach && r.cd <= 0 && sees) { r.wind = d.wind; r.windKind = 'hit'; env.event('wind', r, null); }
      return;
    }
    // тяжёлая машина: пока цела пусковая установка, закидывает гранатами туда, где игрок стоит сейчас
    if (d.lob && sees && (r.lobCd = (r.lobCd ?? 2) - dt) <= 0 && hd > d.lob.min && hd < d.lob.range && r.mods.some((m) => m.def.kind === 'launcher' && !m.broken)) {
      r.lobCd = d.lob.cd * (0.8 + Math.random() * 0.4);
      const L = { x: p.x + (Math.random() - 0.5) * 1.2, y: p.y, z: p.z + (Math.random() - 0.5) * 1.2, t: d.lob.fuse, beep: 0, by: r, r: d.lob.r, dmg: d.lob.dmg, lit: 0 };
      this.lobs.push(L);
      const gm = r.mods.find((m) => m.def.kind === 'launcher'); if (gm) gm.kick = 1;
      this.env.event('lob', r, L);
    }
    if (shot && sees && hd < shot.range && hd > d.reach) {
      // стрелок: держит расстояние и стреляет
      r.yaw = turnTo(r.yaw, yawTo(dx, dz), d.turn * dt);
      if (hd > d.keep + 6) this.go(r, tx, ty, tz, d.speed * 0.6, dt, true); else r.moving += (0 - r.moving) * Math.min(1, dt * 8);
      if (r.cd <= 0 && Math.abs(angDiff(yawTo(dx, dz), r.yaw)) < 0.25) { r.wind = shot.wind; r.windKind = 'shot'; env.event('aim', r, null); }
      return;
    }
    if (hd < d.reach && Math.abs(dy) < 1.3 && sees) {
      r.yaw = turnTo(r.yaw, yawTo(dx, dz), d.turn * dt);
      r.moving += (0 - r.moving) * Math.min(1, dt * 8);
      if (r.cd <= 0) { r.wind = d.wind; r.windKind = 'hit'; env.event('wind', r, null); }
      return;
    }
    this.go(r, tx, ty, tz, d.speed, dt, true);
  }

  // ------------------------------------------------------------------ выстрелы машин

  fire(r, shot) {
    const env = this.env, p = env.player, c = Math.cos(r.yaw), s = Math.sin(r.yaw), gm = r.mods.find((m) => m.def.kind === 'gun');
    // дульный срез — в осях машины (нос в −Z)
    const S = r.d.scale, M = r.d.muzzle, mx = M ? M[0] : 0.34 * S, my = M ? M[1] : 1.2 * S, mz = M ? M[2] : -0.64 * S, yw = r.yaw + (r.d.fixed ? r.scan : 0);
    const cc = Math.cos(yw), ss = Math.sin(yw), ox = r.x + mx * cc + mz * ss, oy = r.y + my, oz = r.z - mx * ss + mz * cc;
    const tx = p.x, ty = p.y + p.eye * 0.62, tz = p.z;
    let dx = tx - ox, dy = ty - oy, dz = tz - oz;
    const l = Math.hypot(dx, dy, dz) || 1, sp = shot.spread * (r.blind ? 4 : 1);
    dx = dx / l + (Math.random() - 0.5) * 2 * sp; dy = dy / l + (Math.random() - 0.5) * 2 * sp; dz = dz / l + (Math.random() - 0.5) * 2 * sp;
    const n = Math.hypot(dx, dy, dz);
    this.shots.push({ x: ox, y: oy, z: oz, vx: dx / n * shot.speed, vy: dy / n * shot.speed, vz: dz / n * shot.speed, life: shot.range / shot.speed + 0.3, dmg: shot.dmg, from: r });
    if (gm) gm.kick = 1;
    env.event('shot', r, { x: ox, y: oy, z: oz });
  }

  shotsStep(dt) {
    const env = this.env, p = env.player, s = env.solids;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const q = this.shots[i], sp = Math.hypot(q.vx, q.vy, q.vz), st = sp * dt, dx = q.vx / sp, dy = q.vy / sp, dz = q.vz / sp;
      let end = false;
      // игрок — столбик от ног до макушки
      if (!p.dead) {
        const px = p.x - q.x, pz = p.z - q.z, t = Math.max(0, Math.min(st, px * dx + pz * dz)), hx = q.x + dx * t, hy = q.y + dy * t, hz = q.z + dz * t;
        if (Math.hypot(hx - p.x, hz - p.z) < 0.3 && hy > p.y && hy < p.y + p.eye + 0.15 && s.ray(q.x, q.y, q.z, dx, dy, dz, t, true) >= t - 1e-3) { env.hurt(q.dmg, q.from.x, q.from.y, q.from.z, 'shot'); end = true; }
      }
      if (!end) {
        const t = s.ray(q.x, q.y, q.z, dx, dy, dz, st, true);
        if (t < st) { env.event('spark', null, { x: q.x + dx * t, y: q.y + dy * t, z: q.z + dz * t }); end = true; }
      }
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      if (end || (q.life -= dt) <= 0) this.shots.splice(i, 1);
    }
  }

  // ------------------------------------------------------------------ попадания по машинам

  // Луч (o, единичный d) до первой машины: { r, t, mod } или null. Модули — шары, корпус — столбик.
  // Столбик толще нарисованного корпуса (голова-оптика и ячейка на спине целиком в нём), поэтому модуль
  // засчитывается, если луч вошёл в его шар не дальше RCFG.modSink за входом в столбик: модуль — часть
  // силуэта. Что за корпусом глубже (ячейка, если стреляют в грудь), — не задевается.
  hitRay(ox, oy, oz, dx, dy, dz, max) {
    let best = null, bt = max, bm = null;
    for (const r of this.list) {
      if (r.dead) continue;
      const d = r.d, S = d.scale, rx = r.x - ox, rz = r.z - oz, ry = r.y - oy;
      if (Math.abs(rx) > max + 2 || Math.abs(rz) > max + 2) continue;
      const along = rx * dx + ry * dy + rz * dz;
      if (along < -2 || along > bt + 2) continue;
      // модули: вход луча в шар (там, где модуль нарисован, — с наклоном и качкой корпуса, modPos)
      let mt = Infinity, mm = null;
      for (const m of r.mods) {
        if (m.broken) continue;
        this.modPos(r, m, _mp);
        const mx = _mp[0] - ox, my = _mp[1] - oy, mz = _mp[2] - oz;
        if (m.def.box) { const t = boxRay(r.yaw, mx, my, mz, dx, dy, dz, m.def.box, S); if (t < mt) { mt = t; mm = m; } continue; }
        const t0 = mx * dx + my * dy + mz * dz, px = mx - dx * t0, py = my - dy * t0, pz = mz - dz * t0, R = m.def.r * S, q = R * R - (px * px + py * py + pz * pz);
        if (q <= 0) continue;
        const t = t0 - Math.sqrt(q);
        if (t >= 0 && t < mt) { mt = t; mm = m; }
      }
      // корпус: столбик радиуса r от земли до роста (у летуна и камеры — шар)
      let ct = Infinity;
      const R = d.r * S * (d.fly || d.fixed ? 1.3 : 1), H = d.h * S;
      if (d.hull) {
        const c = Math.cos(r.yaw) * S, n = Math.sin(r.yaw) * S;
        for (const b of d.hull) ct = Math.min(ct, boxRay(r.yaw, rx + b[0] * c + b[2] * n, ry + b[1] * S, rz - b[0] * n + b[2] * c, dx, dy, dz, b, S, 3));
      } else if (d.fly || d.fixed) {
        const my = ry + H * 0.5, t0 = rx * dx + my * dy + rz * dz, px = rx - dx * t0, py = my - dy * t0, pz = rz - dz * t0, q = R * R - (px * px + py * py + pz * pz);
        if (q > 0 && t0 - Math.sqrt(q) >= 0) ct = t0 - Math.sqrt(q);
      } else {
        const hl = dx * dx + dz * dz;
        if (hl > 1e-9) {
          const tb = (rx * dx + rz * dz) / hl, cx = rx - dx * tb, cz = rz - dz * tb, d2 = cx * cx + cz * cz;
          if (d2 <= R * R) {
            const t = tb - Math.sqrt((R * R - d2) / hl), y = oy + dy * t - r.y;
            if (t >= 0 && y >= 0 && y <= H) ct = t;
          }
        }
      }
      if (mm && mt <= ct + RCFG.modSink && mt < bt) { bt = mt; best = r; bm = mm; }
      else if (ct < bt) { bt = ct; best = r; bm = null; }
    }
    if (!best) return null;
    _hit.r = best; _hit.t = bt; _hit.mod = bm;
    return _hit;
  }

  // Машина, которую задевает шар (удар клинком, брошенная вещь): ближайшая или null.
  hitSphere(x, y, z, rad) {
    let best = null, bd = Infinity;
    for (const r of this.list) {
      if (r.dead) continue;
      const d = r.d, H = d.h * d.scale, cy = Math.max(r.y, Math.min(r.y + H, y)), dd = d.hull ? hullDist(r, x, y, z) : Math.hypot(x - r.x, y - cy, z - r.z) - d.r * d.scale;
      if (dd < rad && dd < bd) { bd = dd; best = r; }
    }
    return best;
  }

  // Где модуль m машины r в мире (out — [x, y, z]). Пока машину рисуют (robodraw), там же запоминается поза
  // корпуса r.pm — с наклоном от удара, выпадом, просадкой; по ней модуль и считается, чтобы попадало туда,
  // куда видно. Нет свежей позы (не рисуется, тесты) — по месту и курсу машины.
  modPos(r, m, out) {
    const a = m.def.at, e = r.pm;
    if (e && this.time - r.pmT < 0.25 && Math.abs(e[12] - r.x) < 1.5 && Math.abs(e[14] - r.z) < 1.5) {
      for (let i = 0; i < 3; i++) out[i] = e[i] * a[0] + e[4 + i] * a[1] + e[8 + i] * a[2] + e[12 + i];
      return out;
    }
    const S = r.d.scale, c = Math.cos(r.yaw), s = Math.sin(r.yaw);
    out[0] = r.x + (a[0] * c + a[2] * s) * S; out[1] = r.y + a[1] * S; out[2] = r.z + (-a[0] * s + a[2] * c) * S;
    return out;
  }

  // Модуль машины r в точке (x, y, z) — куда пришёлся удар клинком; null — в корпус.
  modAt(r, x, y, z) {
    let best = null, bd = Infinity;
    for (const m of r.mods) {
      if (m.broken) continue;
      this.modPos(r, m, _mp);
      const d = Math.hypot(_mp[0] - x, _mp[1] - y, _mp[2] - z), R = m.def.r * r.d.scale + 0.06;
      if (d < R && d < bd) { bd = d; best = m; }
    }
    return best;
  }

  // Урон машине. o: { pen — класс пробития, mod — модуль, в который попали, melee, arrow, quiet — без тревоги,
  // x, z — откуда }. Возвращает нанесённый корпусу урон.
  damage(r, dmg, o = {}) {
    if (r.dead) return 0;
    const env = this.env, unaware = r.state !== 'alert' && r.meter < ST.seen, fx = o.fx;
    // свойства эпического и легендарного оружия (affix.hitFx): пробитие на класс выше, урон по модулям, добивание,
    // первый удар, исподтишка
    const pen = (o.pen || 0) + (fx ? fx.pen : 0);
    if (fx) dmg *= (o.mod && !o.mod.broken ? fx.modDmg : 1) * (r.hp < r.max / 3 ? fx.finish : 1) * (r.hp >= r.max ? fx.opener : 1) * (unaware ? fx.ambush : 1);
    // директор: пока цел хоть один узел, корпус не берёт ничто; узлы бронированы классом района
    const shut = (r.d.boss && !r.mods.every((x) => x.broken)) || (r.d.core && !!env.shielded && env.shielded(r)), armor = r.d.boss ? 0 : r.d.armor;
    let k = shut ? 0 : penMul(pen, armor);
    const sk = unaware && o.melee ? RCFG.stealthMelee : unaware && o.arrow ? RCFG.stealthShot : 1;
    k *= sk;
    let body = dmg * k;
    const m = o.mod;
    // armor — какую долю урона пропустила броня (без скрытности): 1 — пробил, 0.2 — класс сверх, 0.04 и меньше — отскок
    let pass = shut ? 0 : penMul(pen, armor), broke = false, modF = 1, hm = null;
    if (m && !m.broken) {
      hm = m;
      const mk = m.def.armor !== undefined || m.def.node ? penMul(pen, m.def.node ? (r.d.nodeCls ?? 2) : m.def.armor) * sk : k;
      pass = sk ? mk / sk : 0;
      m.hp -= dmg * mk;
      modF = Math.max(0, m.hp / m.def.hp);
      body = (m.def.node ? 0 : dmg * mk) * m.def.body;
      if (m.def.kind === 'cell') r.stun = Math.max(r.stun, 0.9);
      if (m.hp <= 0) {
        m.broken = true; broke = true;
        if (m.def.kind === 'optics') r.blind = true;
        else if (m.def.kind === 'gun') r.nogun = true;
        else if (m.def.kind === 'chassis') { r.halted = true; r.rail = false; }
        else if (m.def.kind === 'cargo') { r.blown = true; body = r.hp + 1; }
        else if (m.def.kind === 'cell') { r.stun = 3.5; body += m.def.node ? 0 : r.max * 0.3; }
        env.event('mod', r, { mod: m });
        if (r.d.boss && r.mods.every((x) => x.broken)) env.event('exposed', r, null);
      }
    }
    r.hp -= body;
    r.hitT = 0.15;
    // замыкание: машина на секунду встаёт (директор и ядро — нет)
    if (fx && fx.short && body > 0 && !r.d.fixed && !r.d.boss && Math.random() < fx.short) { r.stun = Math.max(r.stun, 1); o.zapped = true; }
    {
      // корпус отшатывается от удара — тем сильнее, чем больше досталось
      const p = env.player, hx = r.x - (o.x ?? p.x), hz = r.z - (o.z ?? p.z), hl = Math.hypot(hx, hz) || 1;
      const j = Math.min(1, 0.45 + (2.2 * body) / r.max) * (r.d.fixed ? 0.25 : 1) * (o.melee ? 1 : 0.85);
      // пуля сбивает шаг: машина на долю секунды замирает (тяжёлая — почти нет) и чуть отъезжает от стрелка
      // (не чаще раза в 0,7 с — очередь не держит машину на месте)
      if (o.shot && !r.d.fixed) { if (!(r.stagT > 0)) { r.stun = Math.max(r.stun, 0.14 * Math.min(1, 100 / r.max)); r.stagT = 0.7; } this.knock(r, hx / hl, hz / hl, (1.2 + body * 0.08) * (fx ? fx.knock : 1)); }
      const c = Math.cos(r.yaw), n = Math.sin(r.yaw), fwd = (hx * -n + hz * -c) / hl, side = (hx * c - hz * n) / hl;
      r.rockVP += fwd * j * 5.5; r.rockVR -= side * j * 5.5;
      r.shove = j; r.shoveX = hx / hl; r.shoveZ = hz / hl;
      const stage = r.hp > r.max * 0.66 ? 0 : r.hp > r.max * 0.33 ? 1 : 2;
      if (stage > r.stage && r.hp > 0) { env.event('shed', r, { from: r.stage, to: stage }); r.stage = stage; }
      // px, py, pz — куда пришлось (нет — середина корпуса); mod — в какой модуль (и выбитый этим ударом),
      // modF — сколько в нём осталось (0…1), broke — выбит этим ударом, pass — доля, пропущенная бронёй
      env.event('hit', r, { dmg: body, stealth: unaware && (o.melee || o.arrow), melee: !!o.melee, mod: hm, modF, broke, pass, shut,
        zap: !!o.zapped, px: o.px, py: o.py, pz: o.pz, sx: o.sx, sz: o.sz, k: o.k, x: hx / hl, z: hz / hl });
    }
    if (r.hp <= 0) { this.kill(r, unaware, o.shot ? 'shot' : o.melee ? 'melee' : o.arrow ? 'arrow' : ''); if (r.blown) env.event('cargo', r, null); return body; }
    // уцелела: знает, что на неё напали, и идёт туда, откуда прилетело (ядро никуда не идёт — оно только гудит)
    if (r.d.core) return body;
    const p = env.player;
    if (r.squad && r.squad.convoy) this.halt(r.squad, r.x, r.z);
    if (o.melee || Math.hypot(p.x - r.x, p.z - r.z) < 6) this.alert(r);
    else { r.meter = Math.max(r.meter, 0.8); this.suspect(r, o.x ?? p.x, p.y, o.z ?? p.z, true); }
    return body;
  }

  kill(r, clean, by = '') {
    const env = this.env;
    r.dead = true; r.dieT = 0; r.hp = 0; r.state = 'dead';
    this.kills++;
    if (r.squad && r.squad.convoy) this.halt(r.squad, r.x, r.z);
    if (!r.squad || !r.squad.temp) { this.dead.add(r.id); this.save.dead.push(r.id); }
    // чистое убийство — машина так и не подняла шума — снимает тревогу района
    if (clean && !r.everAlert) this.alarm = Math.max(0, this.alarm - 0.25);
    const g = Math.max(env.base(r.x, r.z, r.y), r.d.fly || r.d.fixed ? env.solids.ground(r.x, r.y, r.z, 0.2) : r.y);
    for (const [id, n, ch] of r.d.drops) if (Math.random() < ch) env.drop(id, n, r.x + (Math.random() - 0.5) * 0.6, g, r.z + (Math.random() - 0.5) * 0.6);
    env.event('kill', r, { clean, by });
  }

  // Игрок погиб или проснулся: все забывают о нём и возвращаются на места.
  calm() {
    for (const r of this.list) {
      if (r.dead) continue;
      r.meter = 0; r.since = 99; r.wind = 0; r.sawBush = -1;
      if (r.state !== 'idle') { r.state = r.d.fixed ? 'idle' : 'back'; r.stateT = 0; }
    }
    this.shots.length = 0;
  }
}

const _b = [0, 0, 0, 0];
export { LOT };
