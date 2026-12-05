// Все константы настольного тенниса в одном месте: размеры, физика, уровни соперника, режимы.
// Мир: стол стоит в начале координат, длинной стороной вдоль Z, сетка — в плоскости z = 0.
// Игрок — на стороне +Z и смотрит в -Z, соперник — на стороне -Z.

export const TABLE = {
  L: 2.74,          // длина, м
  W: 1.525,         // ширина
  H: 0.76,          // высота игровой поверхности над полом
  thick: 0.03,
  netH: 0.1525,     // высота сетки над столом
  netOver: 0.1525,  // насколько сетка выступает за край стола
};

export const BALL = { r: 0.02 };  // мяч 40 мм, 2.7 г

export const PHYS = {
  g: 9.81,
  // сопротивление воздуха: a = -drag · |v| · v. ½·ρ·Cd·S / m при Cd ≈ 0.45 — предельная скорость около 9 м/с
  drag: 0.125,
  // эффект Магнуса: a = magnus · (ω × v). Для вращения 300 рад/с и 12 м/с это около 1 g
  magnus: 0.003,
  spinDecay: 0.12,  // затухание вращения в воздухе, 1/с

  tableE: 0.9,      // упругость отскока от стола (с 30 см мяч подпрыгивает на 24)
  tableMu: 0.25,    // трение мяча о стол
  roll: 0.4,        // доля скольжения точки касания, которую гасит трение (2/5 — чистое качение полой сферы)

  netE: 0.1,        // сетка почти гасит мяч
  cordE: 0.35,      // трос по верху сетки

  racketE: 0.8,     // накладка: упругость по нормали
  racketMu: 0.8,    // и её трение — отсюда берётся вращение
  racketGrip: 0.5,  // накладка ещё и пружинит вдоль себя, поэтому больше 2/5
};

export const RACKET = {
  radius: 0.078,    // видимый радиус лопасти
  hit: 0.09,        // радиус, в котором засчитывается удар
  half: 0.006,      // половина толщины
  blade: 0.125,     // от середины рукояти до центра лопасти
};

export const PLAYER_Z = TABLE.L / 2 + 0.55;  // где стоит игрок

// Соперник: чем выше уровень, тем быстрее ноги и удары, точнее попадание и лучше чтение вращения.
//   speed    — скорость перемещения, м/с          reaction — задержка перед движением, с
//   reach    — докуда дотягивается от плеча, м     comfort  — скорость мяча, с которой начинает ошибаться
//   pace     — скорость его ударов, м/с           depth    — куда целит по длине (доля половины стола)
//   wide     — насколько близко к боковым линиям   margin   — запас над сеткой, м
//   top      — диапазон вращения, рад/с (+ топспин, - подрезка), chop — доля подрезок, side — боковое
//   err      — разброс удара (радианы и доля скорости), read — насколько читает вращение игрока (0..1)
//   whiff    — шанс промахнуться мимо мяча, slip — шанс сорвать удар (мяч задет, но улетает куда попало);
//              оба заданы для удобного мяча и растут, когда мяч быстрый или до него надо тянуться
//   smash    — шанс добить высокий мяч, away — шанс бить от игрока
//   serves   — подачи: w — вес, top/side/cork — вращение, depth, wide, h — высота удара над столом,
//              margin — запас над сеткой. Скорость подачи отдельно не задаётся: её определяют высота
//              удара, длина и запас — чем ниже удар и меньше запас, тем подача быстрее
export const LEVELS = [
  {
    id: 'beginner', name: 'Beginner', short: 'Beginner', desc: 'Slow high balls to the middle', shirt: 0x58b368,
    speed: 1.9, reaction: 0.3, reach: 0.9, comfort: 6.5,
    pace: [3.4, 4.4], depth: [0.45, 0.7], wide: 0.3, margin: [0.12, 0.25],
    top: [0, 0], chop: 0, side: 0,
    err: 0.05, read: 0.25, whiff: 0.012, slip: 0.11, smash: 0, away: 0,
    serves: [{ w: 1, top: 0, side: 0, cork: 0, depth: [0.4, 0.7], wide: 0.25, h: 0.3, margin: [0.12, 0.2] }],
  },
  {
    id: 'casual', name: 'Casual', short: 'Casual', desc: 'Keeps the ball in play', shirt: 0x3fa7d6,
    speed: 2.3, reaction: 0.25, reach: 0.93, comfort: 8.5,
    pace: [4.2, 5.6], depth: [0.45, 0.78], wide: 0.45, margin: [0.08, 0.18],
    top: [0, 25], chop: 0, side: 0,
    err: 0.04, read: 0.5, whiff: 0.004, slip: 0.045, smash: 0.15, away: 0.15,
    serves: [
      { w: 2, top: 0, side: 0, cork: 0, depth: [0.4, 0.75], wide: 0.4, h: 0.27, margin: [0.08, 0.15] },
      { w: 1, top: 20, side: 0, cork: 0, depth: [0.6, 0.85], wide: 0.4, h: 0.24, margin: [0.06, 0.12] },
    ],
  },
  {
    id: 'club', name: 'Club', short: 'Club', desc: 'Placement, pace and some spin', shirt: 0xf2b134,
    speed: 2.8, reaction: 0.2, reach: 0.96, comfort: 10.5,
    pace: [5.2, 7.5], depth: [0.45, 0.85], wide: 0.62, margin: [0.05, 0.13],
    top: [-30, 70], chop: 0.12, side: 0,
    err: 0.029, read: 0.66, whiff: 0.003, slip: 0.024, smash: 0.5, away: 0.4,
    serves: [
      { w: 2, top: -35, side: 0, cork: 0, depth: [0.35, 0.7], wide: 0.6, h: 0.22, margin: [0.04, 0.1] },
      { w: 2, top: 40, side: 0, cork: 0, depth: [0.65, 0.9], wide: 0.7, h: 0.18, margin: [0.03, 0.08] },
      { w: 1, top: 0, side: 40, cork: 0, depth: [0.5, 0.8], wide: 0.6, h: 0.2, margin: [0.04, 0.1] },
    ],
  },
  {
    id: 'expert', name: 'Expert', short: 'Expert', desc: 'Fast drives into the corners', shirt: 0xe8643c,
    speed: 3.4, reaction: 0.15, reach: 1.0, comfort: 13,
    pace: [6.2, 9.5], depth: [0.4, 0.9], wide: 0.78, margin: [0.03, 0.09],
    top: [-60, 120], chop: 0.15, side: 25,
    err: 0.02, read: 0.84, whiff: 0.0015, slip: 0.011, smash: 0.8, away: 0.65,
    serves: [
      { w: 2, top: -70, side: 30, cork: 0, depth: [0.28, 0.55], wide: 0.7, h: 0.2, margin: [0.03, 0.07] },
      { w: 2, top: 60, side: 30, cork: 0, depth: [0.72, 0.92], wide: 0.85, h: 0.15, margin: [0.02, 0.06] },
      { w: 1, top: -20, side: 80, cork: 40, depth: [0.5, 0.8], wide: 0.7, h: 0.18, margin: [0.03, 0.07] },
    ],
  },
  {
    id: 'pro', name: 'Pro', short: 'Pro', desc: 'Loops, chops and spin serves', shirt: 0xb0413e,
    speed: 4.2, reaction: 0.1, reach: 1.05, comfort: 16,
    pace: [7.2, 12], depth: [0.35, 0.93], wide: 0.9, margin: [0.02, 0.06],
    top: [-90, 180], chop: 0.18, side: 60,
    err: 0.012, read: 0.95, whiff: 0, slip: 0.001, smash: 1, away: 0.85,
    serves: [
      { w: 3, top: -120, side: 60, cork: 50, depth: [0.2, 0.42], wide: 0.8, h: 0.19, margin: [0.02, 0.05] },   // короткая подрезка
      { w: 3, top: 90, side: 50, cork: 0, depth: [0.76, 0.93], wide: 0.92, h: 0.13, margin: [0.015, 0.04] },  // быстрая в угол
      { w: 3, top: -30, side: 150, cork: 90, depth: [0.5, 0.8], wide: 0.8, h: 0.17, margin: [0.02, 0.05] },   // «маятник»
      { w: 2, top: 110, side: 120, cork: -70, depth: [0.6, 0.9], wide: 0.85, h: 0.14, margin: [0.02, 0.05] }, // верхне-боковая
    ],
  },
];

// bestOf: 0 — свободная подача без счёта, иначе матч до победы в большинстве партий.
export const MODES = [
  { id: 'practice', name: 'Free serve', short: 'Free serve', desc: 'You serve every ball, the opponent returns it. No score', bestOf: 0 },
  { id: 'm1', name: 'Single game', short: '1 game', desc: 'A full game to 11 by the rules', bestOf: 1 },
  { id: 'm3', name: 'Best of 3', short: 'Best of 3', desc: 'A match: first to win two games', bestOf: 3 },
  { id: 'm5', name: 'Best of 5', short: 'Best of 5', desc: 'A long match: first to win three', bestOf: 5 },
];

export const GAME = {
  points: 11,        // партия идёт до 11 с разницей в два очка
  serveRun: 2,       // подач подряд у одного игрока
  linger: 1.5,       // сколько мяч ещё живёт после розыгрыша, с
  npcServeWait: 1.5, // пауза перед подачей соперника, с
};
