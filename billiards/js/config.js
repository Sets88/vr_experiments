// Все константы бильярда в одном месте: размеры стола и шаров, физика, режимы, уровни соперника.
// Мир: стол стоит в начале координат, длинной стороной вдоль Z. Игрок начинает у торца +Z и разбивает
// в сторону -Z: пирамида стоит на дальней половине, «дом» (откуда разбивают) — за линией z = +L/4.
// Этот файл, physics.js, rules.js и ai.js не зависят от three.js — их можно гонять в node.

export const TABLE = {
  L: 2.24,          // игровое поле между носами бортов, м (восьмифутовый стол)
  W: 1.12,
  H: 0.78,          // высота сукна над полом
  cushion: 0.04,    // глубина резинового борта: от носа до деревянного поручня
  rail: 0.12,       // ширина деревянного поручня
  railH: 0.038,     // высота бортов над сукном
  cornerCut: 0.083, // на сколько борт не доходит до угла (зев угловой лузы ≈ 11.7 см)
  sideCut: 0.068,   // половина зева средней лузы
  cornerPocket: { off: 0.022, r: 0.062 },   // центр лузы — на столько за углом игрового поля, и её радиус
  sidePocket: { off: 0.04, r: 0.058 },
};

export const BALL = { r: 0.028575 };   // шар 57.15 мм

export const PHYS = {
  g: 9.81,
  slide: 0.2,       // трение скольжения шара по сукну
  roll: 0.016,      // сопротивление качению
  spin: 0.044,      // трение, гасящее вращение вокруг вертикальной оси (боковой винт)
  ballE: 0.95,      // упругость удара шара о шар
  cushionE: 0.76,   // упругость борта
  cushionMu: 0.2,   // трение о борт — через него работает боковой винт
  cushionRoll: 0.6, // какую долю качения шар сохраняет после борта (остальное — проскальзывание)
  cue: 1.5,         // во сколько раз биток быстрее кия в момент удара (кий втрое тяжелее шара)
  maxSpeed: 11,     // предел скорости битка, м/с
  maxOffset: 0.5,   // предел смещения точки удара от центра битка, в радиусах; дальше — кикс
};

export const CUE = {
  length: 1.45,
  hold: 0.38,       // на каком расстоянии от турняка (толстого конца) кий держит рука
  tipR: 0.0065,
  buttR: 0.0145,
};

// Цвета шаров 1..8; у полосатых 9..15 — те же, что у 1..7.
export const BALL_COLORS = ['#f4f1e6', '#f2c21a', '#1d4fc4', '#d92a1e', '#5b2a8f', '#f07a16', '#1c8a48', '#7a1f1f', '#17171a'];
export const ballColor = (n) => (n === 0 ? BALL_COLORS[0] : BALL_COLORS[n <= 8 ? n : n - 8]);
export const isStripe = (n) => n >= 9;

// rack — как ставить пирамиду: 15 шаров треугольником или 9 ромбом.
export const MODES = [
  { id: 'eight', name: '8-Ball', short: '8-Ball', desc: 'Solids against stripes, then the black 8', rack: 15 },
  { id: 'nine', name: '9-Ball', short: '9-Ball', desc: 'Always hit the lowest ball first. Whoever pots the 9 wins', rack: 9 },
  { id: 'free', name: 'Free play', short: 'Free play', desc: 'Any ball counts. First to pot 8 wins', rack: 15 },
];

// Соперник.
//   aim    — разброс прицела, радианы (σ)      pace   — разброс силы удара (доля)
//   verify — проверяет ли удар в уме (прогоном физики): не уронит ли биток, зайдёт ли шар
//   pick   — из скольких лучших вариантов выбирает наугад (1 — всегда самый простой)
//   safe   — умеет ли искать удар от борта, когда нужный шар закрыт
//   think  — сколько секунд думает, break — скорость разбоя, м/с
export const LEVELS = [
  { id: 'beginner', name: 'Beginner', short: 'Beginner', desc: 'Pots only the easy ones', shirt: 0x58b368, aim: 0.016, pace: 0.22, verify: false, pick: 3, safe: false, think: 1.4, break: 5.5 },
  { id: 'casual', name: 'Casual', short: 'Casual', desc: 'A decent bar player', shirt: 0x3fa7d6, aim: 0.0075, pace: 0.14, verify: true, pick: 2, safe: false, think: 1.2, break: 6.5 },
  { id: 'club', name: 'Club', short: 'Club', desc: 'Rarely misses a clear shot', shirt: 0xf2b134, aim: 0.0035, pace: 0.08, verify: true, pick: 1, safe: true, think: 1.0, break: 7.5 },
  { id: 'pro', name: 'Pro', short: 'Pro', desc: 'Runs the table if you let him', shirt: 0xb0413e, aim: 0.0012, pace: 0.04, verify: true, pick: 1, safe: true, think: 0.8, break: 8.5 },
];

export const GAME = {
  freeTarget: 8,    // свободная игра: до скольких шаров
  settle: 0.35,     // пауза после остановки шаров перед решением судьи, с
  maxRoll: 25,      // страховка: дольше этого шары не катятся
};

export const HL = TABLE.L / 2, HW = TABLE.W / 2;
export const HEAD_Z = HL / 2;     // линия дома: разбивают из-за неё
export const FOOT_Z = -HL / 2;    // задняя отметка: вершина пирамиды
export const PLAYER_START = { x: 0, z: HL + TABLE.cushion + TABLE.rail + 0.55 };
// Комната: игрок и соперник ходят внутри этого прямоугольника.
export const ROOM = { x: 3.4, z: 4.3, h: 3.1 };
