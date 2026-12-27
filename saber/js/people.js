import { mat, joint, basis, tp, td, itp } from './mat.js';
import { box, oval, prism, xf, mirror } from '../../engine/js/cut.js';
import { Body, Doll } from './ragdoll.js';
import { ANKLE } from './gait.js';

// Человек из шестнадцати костей. На каждой кости — кусок (выпуклый округлый многогранник; его и режет меч) и
// накладки: шлем, пластины, капюшон, пистолет в руке. Человек смотрит вдоль −Z своей системы, правая рука —
// на +X; конечности идут от сустава вниз (−Y).
//
// Куски одного облика (TEMPLATES) общие на всех людей: целые куски рисует видеокарта по матрицам костей
// (draw.js, SkinBatch), свой многогранник у куска появляется, только когда его разрезали.
//
// Пока человек жив, pose() расставляет кости: таз и спину — по анимации, ноги — от таза к стопам, которые
// ставит походка (gait.js), руки — от плеч к запястьям. toDoll() отдаёт кости физике (ragdoll.js).

export const PELVIS = 0, BELLY = 1, CHEST = 2, HEAD = 3, UARM_L = 4, FARM_L = 5, HAND_L = 6, UARM_R = 7, FARM_R = 8, HAND_R = 9,
  THIGH_L = 10, SHIN_L = 11, FOOT_L = 12, THIGH_R = 13, SHIN_R = 14, FOOT_R = 15;

const L1 = 0.29, L2 = 0.26;      // плечо и предплечье
const T1 = 0.42, T2 = 0.40;      // бедро и голень
export const PELVIS_Y = 0.99;    // высота таза у стоящего
export const HEIGHT = 1.82;
const SH_X = 0.25, SH_Y = 0.25, HIP_X = 0.095, HIP_Y = -0.09;

// [родитель, сустав в осях родителя]
const BONES = [
  [-1, 0, 0, 0], [PELVIS, 0, 0.09, 0], [BELLY, 0, 0.17, 0], [CHEST, 0, 0.29, 0],
  [CHEST, -SH_X, SH_Y, 0], [UARM_L, 0, -L1, 0], [FARM_L, 0, -L2, 0],
  [CHEST, SH_X, SH_Y, 0], [UARM_R, 0, -L1, 0], [FARM_R, 0, -L2, 0],
  [PELVIS, -HIP_X, HIP_Y, 0], [THIGH_L, 0, -T1, 0], [SHIN_L, 0, -T2, 0],
  [PELVIS, HIP_X, HIP_Y, 0], [THIGH_R, 0, -T1, 0], [SHIN_R, 0, -T2, 0],
];

// Пределы суставов упавшего тела (см. Doll.link). Колено и локоть в осях, которые даёт limb(), сгибаются в минус.
const unit = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
const UPY = [0, 1, 0], DOWN = [0, -1, 0];
const LIMITS = [
  null,
  { ref: UPY, axis: UPY, cone: 0.28, twist: 0.25 },
  { ref: UPY, axis: UPY, cone: 0.3, twist: 0.3 },
  { ref: UPY, axis: UPY, cone: 0.6, twist: 0.9 },
  { ref: unit(-0.55, -0.7, -0.35), axis: DOWN, cone: 1.45, twist: 1.3 }, { hinge: [-2.5, 0.03] }, { ref: DOWN, axis: DOWN, cone: 0.5, twist: 0.5 },
  { ref: unit(0.55, -0.7, -0.35), axis: DOWN, cone: 1.45, twist: 1.3 }, { hinge: [-2.5, 0.03] }, { ref: DOWN, axis: DOWN, cone: 0.5, twist: 0.5 },
  { ref: unit(-0.12, -0.85, -0.5), axis: DOWN, cone: 1.1, twist: 0.5 }, { hinge: [-2.5, 0.03] }, { hinge: [-0.7, 0.6] },
  { ref: unit(0.12, -0.85, -0.5), axis: DOWN, cone: 1.1, twist: 0.5 }, { hinge: [-2.5, 0.03] }, { hinge: [-0.7, 0.6] },
];

// Цвет 0xRRGGBB → линейный [r, g, b] (как у THREE.Color), с запоминанием.
const cache = new Map();
export function lin(hex) {
  let c = cache.get(hex);
  if (!c) {
    const f = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    c = [f(((hex >> 16) & 255) / 255), f(((hex >> 8) & 255) / 255), f((hex & 255) / 255)];
    cache.set(hex, c);
  }
  return c;
}
const rgb = (c) => (Array.isArray(c) ? c : lin(c));

// ------------------------------------------------------------------ облики

const I = mat();
const D2R = Math.PI / 180;
// Каждый облик строится дважды: подробный — он же режется клинком — и грубый (вдвое меньше сторон и колец),
// которым рисуют целых людей вдали: там разницы не видно, а треугольников вчетверо меньше.
let FAR = false;
const qn = (n) => (FAR ? Math.max(5, Math.round(n / 2)) : n);
const qr = (r) => (FAR && r.length > 3 ? r.filter((_, i) => i % 2 === 0 || i === r.length - 1) : r);
// труба: овал rx × rz (e — «квадратность») из n сторон по кольцам
const tube = (rx, rz, rings, col, n = 12, e = 2, cx = 0, cz = 0) => prism(oval(qn(n), rx, rz, e), qr(rings), rgb(col), cx, cz);
// пластина: дуга овала от a0 до a1 градусов (перед — −90°, спина — 90°)
const plate = (rx, rz, a0, a1, rings, col, n = 8, e = 2) => prism(oval(qn(n), rx, rz, e, a0 * D2R, a1 * D2R), qr(rings), rgb(col), 0, 0);
const at = (poly, tx, ty, tz, rx = 0, ry = 0, rz = 0) => xf(poly, joint(mat(), I, tx, ty, tz, rx, ry, rz));
const bx = (cx, cy, cz, w, h, d, col) => box(cx, cy, cz, w, h, d, rgb(col));
// кольца шара: середина cy, полувысота hy, широты в градусах
const dome = (cy, hy, lats) => lats.map((a) => [cy + hy * Math.sin(a * D2R), Math.cos(a * D2R)]);

const SUIT = 0x2a2f38, GLOVE = 0x191b20, BOOT = 0x1b1c20, VISOR = 0x0b0d11, GUN = 0x23262c, GUN_2 = 0x3a3f49, BELT = 0x3a2c1e;
const ARMORS = [0xc9c2b0, 0xb7b9bf, 0xb9a57a, 0x9aa890], MARKS = [0xd0702a, 0x2f7fc4, 0xc4b02f, 0xb8433a];
const ROBE = 0x17141b, ROBE_2 = 0x241c26, TRIM = 0x6a1218, MASK = 0xb7a691, STEEL = 0x8d939e, DARK = 0x17191e;
const GLOW_EYE = [3.2, 0.25, 0.12];      // ярче единицы: под любым светом остаётся красным огоньком

// Общее для всех: рука и нога по кольцам. Кольца — снизу вверх, сустав кости — в нуле.
const UARM_R_ = [[-0.31, 0.55], [-0.29, 0.8], [-0.2, 0.95], [-0.08, 1.05], [0, 0.95], [0.035, 0.6]];
const FARM_R_ = [[-0.27, 0.6], [-0.26, 0.78], [-0.15, 0.92], [-0.05, 1], [0.01, 0.9], [0.03, 0.6]];
const HAND_R_ = [[-0.108, 0.55], [-0.095, 0.88], [-0.055, 1], [-0.012, 0.88], [0, 0.7]];
const THIGH_R_ = [[-0.44, 0.6], [-0.42, 0.74], [-0.28, 0.9], [-0.1, 1], [0, 0.95], [0.04, 0.7]];
const SHIN_R_ = [[-0.4, 0.62], [-0.3, 0.8], [-0.14, 1], [-0.02, 0.98], [0.02, 0.8]];
// стопа: полуовал с плоской подошвой, носок — на −Z
const foot = (col, w = 0.052) => at(prism(oval(qn(8), w, 0.074, 2, Math.PI, 2 * Math.PI), qr([[-0.19, 0.34], [-0.165, 0.58], [-0.1, 0.82], [-0.02, 1], [0.05, 0.86], [0.07, 0.6]]), rgb(col), 0, 0.08), 0, 0, 0, Math.PI / 2);
const thumb = (col) => at(tube(0.014, 0.015, [[-0.03, 0.6], [-0.02, 1], [0.02, 1], [0.03, 0.6]], col, 6), 0, -0.05, -0.048, 0.5);

function trooper(v) {
  const armor = ARMORS[v % ARMORS.length], mark = MARKS[v % MARKS.length];
  const main = [], decor = Array.from({ length: 16 }, () => []);
  main[PELVIS] = tube(0.168, 0.105, [[-0.135, 0.5], [-0.1, 0.8], [-0.03, 1], [0.05, 0.98], [0.09, 0.93]], SUIT, 14, 2.4);
  decor[PELVIS].push(
    tube(0.178, 0.116, [[0.028, 0.96], [0.04, 1], [0.085, 1], [0.097, 0.96]], BELT, 14, 2.4),
    bx(0, 0.062, -0.118, 0.06, 0.046, 0.014, STEEL),
    tube(0.035, 0.02, [[-0.03, 0.85], [-0.02, 1], [0.04, 1], [0.05, 0.85]], armor, 6, 4, -0.13, -0.085),
    tube(0.035, 0.02, [[-0.03, 0.85], [-0.02, 1], [0.04, 1], [0.05, 0.85]], armor, 6, 4, 0.13, -0.085),
    plate(0.175, 0.112, 215, 325, [[-0.13, 0.6], [-0.1, 0.86], [-0.03, 1.02], [0.02, 1.0]], armor, 6, 2.4),      // пластина внизу живота
  );
  main[BELLY] = tube(0.158, 0.1, [[0, 0.97], [0.09, 1], [0.17, 1.02]], SUIT, 14, 2.4);
  for (const y of [0.025, 0.095]) decor[BELLY].push(tube(0.166, 0.108, [[y, 0.975], [y + 0.01, 1], [y + 0.05, 1], [y + 0.06, 0.975]], armor, 14, 2.4));
  main[CHEST] = tube(0.2, 0.122, [[0, 0.8], [0.09, 0.96], [0.19, 1], [0.25, 0.93], [0.295, 0.6]], armor, 16, 2.6);
  decor[CHEST].push(
    plate(0.21, 0.134, 200, 340, [[0.07, 0.9], [0.1, 0.97], [0.22, 1], [0.255, 0.93]], armor, 8, 2.6),                         // нагрудник
    bx(0, 0.185, -0.136, 0.1, 0.045, 0.012, mark),
    tube(0.125, 0.05, [[0.02, 0.88], [0.05, 1], [0.24, 1], [0.27, 0.86]], SUIT, 10, 4, 0, 0.135),                          // ранец
    tube(0.03, 0.03, [[0.05, 0.8], [0.06, 1], [0.2, 1], [0.21, 0.8]], GUN_2, 8, 2, 0.06, 0.185),
    tube(0.03, 0.03, [[0.05, 0.8], [0.06, 1], [0.2, 1], [0.21, 0.8]], GUN_2, 8, 2, -0.06, 0.185),
    tube(0.082, 0.085, [[0.265, 1], [0.3, 1], [0.315, 0.92]], SUIT, 12),                                                   // ворот
  );
  main[HEAD] = tube(0.098, 0.112, dome(0.165, 0.125, [-65, -45, -20, 0, 25, 50, 70, 82]), armor, 16);
  decor[HEAD].push(
    tube(0.055, 0.06, [[-0.01, 1], [0.07, 1]], SUIT, 10),                                                                  // шея
    plate(0.104, 0.119, 205, 335, [[0.145, 0.97], [0.158, 1], [0.2, 0.975], [0.213, 0.93]], VISOR, 10),                    // забрало
    plate(0.103, 0.118, 240, 300, [[0.06, 0.72], [0.075, 0.82], [0.12, 0.95], [0.13, 0.94]], SUIT, 5),                     // дыхательная маска
    tube(0.013, 0.095, [[0.2, 0.9], [0.285, 0.72], [0.3, 0.45]], mark, 6, 2, 0, 0.012),                                    // гребень
    at(tube(0.03, 0.03, [[-0.012, 0.85], [0, 1], [0.012, 0.85]], SUIT, 8), 0.097, 0.15, 0.01, 0, 0, Math.PI / 2),         // наушники
    at(tube(0.03, 0.03, [[-0.012, 0.85], [0, 1], [0.012, 0.85]], SUIT, 8), -0.097, 0.15, 0.01, 0, 0, Math.PI / 2),
  );
  const pad = tube(0.07, 0.072, [[-0.1, 0.9], [-0.07, 1], [0, 1], [0.04, 0.8], [0.062, 0.45]], armor, 10, 2, 0.01, 0);    // наплечник (правый)
  const bracer = tube(0.051, 0.053, [[-0.235, 0.86], [-0.215, 0.93], [-0.06, 1], [-0.04, 0.94]], armor, 10);
  const cuisse = plate(0.09, 0.096, 195, 345, [[-0.33, 0.9], [-0.3, 0.96], [-0.12, 1.02], [-0.09, 0.97]], armor, 8);       // набедренник
  const knee = tube(0.05, 0.034, [[-0.07, 0.75], [-0.035, 1], [0.03, 1], [0.055, 0.65]], armor, 8, 2, 0, -0.045);
  const greave = tube(0.064, 0.07, [[-0.33, 0.78], [-0.3, 0.84], [-0.14, 1], [-0.06, 0.98]], armor, 10);
  for (const s of [-1, 1]) {
    const o = s < 0 ? 0 : 3, m = (q) => (s < 0 ? mirror(q) : q);
    main[UARM_L + o] = tube(0.05, 0.053, UARM_R_, SUIT);
    decor[UARM_L + o].push(m(pad));
    main[FARM_L + o] = tube(0.044, 0.046, FARM_R_, SUIT);
    decor[FARM_L + o].push(bracer);
    main[HAND_L + o] = tube(0.04, 0.046, HAND_R_, GLOVE, 10, 2.6);
    decor[HAND_L + o].push(thumb(GLOVE));
    main[THIGH_L + o] = tube(0.08, 0.086, THIGH_R_, SUIT);
    decor[THIGH_L + o].push(cuisse);
    main[SHIN_L + o] = tube(0.058, 0.064, SHIN_R_, SUIT, 12, 2, 0, 0.006);
    decor[SHIN_L + o].push(knee, greave);
    main[FOOT_L + o] = foot(BOOT);
    decor[FOOT_L + o].push(tube(0.066, 0.072, [[-0.03, 0.95], [-0.02, 1], [0.03, 1], [0.04, 0.95]], BOOT, 10));
  }
  // пистолет в правой руке: рукоять — сквозь кулак (вдоль Z кости), ствол — вдоль предплечья, над кулаком
  decor[HAND_R].push(
    at(tube(0.016, 0.022, [[-0.075, 0.85], [-0.065, 1], [0.03, 1]], GUN, 8, 3), 0, -0.055, 0, Math.PI / 2),
    tube(0.018, 0.025, [[-0.215, 0.88], [-0.2, 1], [-0.03, 1], [-0.015, 0.85]], GUN_2, 8, 4, 0, 0.056),
    tube(0.011, 0.011, [[-0.31, 1], [-0.2, 1]], GUN, 8, 2, 0, 0.06),
    tube(0.017, 0.017, [[-0.318, 0.88], [-0.31, 1], [-0.285, 1], [-0.277, 0.88]], GUN, 8, 2, 0, 0.06),
    bx(0, -0.06, 0.086, 0.008, 0.03, 0.012, GUN),
    bx(0, -0.19, 0.086, 0.006, 0.012, 0.012, GUN),
  );
  // пистолет — последние шесть накладок кисти: раненый его роняет (первым идёт корпус — он и есть тело пистолета)
  const gun = decor[HAND_R].slice(-6);
  return { key: 'trooper' + v, kind: 'trooper', main, decor, gun: [gun[1], gun[0], ...gun.slice(2)] };
}

function knight(staff) {
  const robe = staff ? ROBE_2 : ROBE, trim = TRIM, face = staff ? TRIM : MASK;
  const main = [], decor = Array.from({ length: 16 }, () => []);
  main[PELVIS] = tube(0.168, 0.108, [[-0.135, 0.5], [-0.1, 0.8], [-0.03, 1], [0.05, 0.98], [0.09, 0.93]], robe, 14, 2.4);
  decor[PELVIS].push(
    tube(0.2, 0.142, [[-0.3, 1.1], [-0.1, 1.04], [0.065, 0.93]], robe, 16, 2.3),                                           // подол
    tube(0.182, 0.122, [[0.03, 0.97], [0.04, 1], [0.09, 1], [0.1, 0.97]], trim, 14, 2.4),                                  // кушак
    plate(0.206, 0.148, 252, 288, [[-0.28, 1.1], [-0.1, 1.04], [0.04, 0.95]], trim, 3, 2.3),                                   // и его концы
  );
  main[BELLY] = tube(0.16, 0.104, [[0, 0.97], [0.09, 1], [0.17, 1.02]], robe, 14, 2.4);
  main[CHEST] = tube(0.2, 0.124, [[0, 0.8], [0.09, 0.96], [0.19, 1], [0.25, 0.93], [0.295, 0.6]], robe, 16, 2.6);
  decor[CHEST].push(
    tube(0.236, 0.142, [[0.16, 0.94], [0.21, 1], [0.27, 0.9], [0.305, 0.6]], staff ? trim : ROBE_2, 16, 2.4),              // оплечье
    plate(0.212, 0.138, 15, 165, [[-0.4, 1.14], [0, 1], [0.24, 0.9]], staff ? trim : robe, 10, 2.6),                             // накидка на спине
    plate(0.206, 0.13, 250, 290, [[0, 0.82], [0.1, 0.97], [0.2, 1.0]], trim, 3, 2.6),                                          // перевязь
  );
  main[HEAD] = tube(0.108, 0.122, dome(0.165, 0.135, [-65, -45, -20, 0, 25, 50, 70, 82]), robe, 16);                       // капюшон
  decor[HEAD].push(
    tube(0.055, 0.06, [[-0.01, 1], [0.07, 1]], robe, 10),
    plate(0.113, 0.128, 222, 318, [[0.07, 0.8], [0.1, 0.93], [0.16, 1.0], [0.225, 0.93], [0.245, 0.86]], face, 8),         // маска
    bx(-0.036, 0.168, -0.121, 0.038, 0.013, 0.012, GLOW_EYE), bx(0.036, 0.168, -0.121, 0.038, 0.013, 0.012, GLOW_EYE),
    tube(0.12, 0.134, [[0.2, 1], [0.25, 0.88], [0.285, 0.6]], robe, 16, 2, 0, 0.004),                                      // край капюшона
    tube(0.095, 0.06, [[-0.03, 0.8], [0.06, 1], [0.2, 0.9]], robe, 10, 2, 0, 0.085),                                       // и его складка на спине
  );
  const sleeve = tube(0.058, 0.062, [[-0.25, 1.12], [-0.238, 1.16], [0, 0.88], [0.03, 0.6]], robe, 12);
  const cuff = tube(0.067, 0.073, [[-0.04, 0.95], [-0.02, 1], [0.05, 1], [0.07, 0.94]], BOOT, 10);
  for (const s of [-1, 1]) {
    const o = s < 0 ? 0 : 3;
    main[UARM_L + o] = tube(0.056, 0.06, UARM_R_, robe);
    main[FARM_L + o] = tube(0.044, 0.046, FARM_R_, robe);
    decor[FARM_L + o].push(sleeve);
    main[HAND_L + o] = tube(0.04, 0.046, HAND_R_, GLOVE, 10, 2.6);
    decor[HAND_L + o].push(thumb(GLOVE));
    main[THIGH_L + o] = tube(0.09, 0.096, THIGH_R_, robe);
    main[SHIN_L + o] = tube(0.062, 0.068, SHIN_R_, robe, 12, 2, 0, 0.006);
    decor[SHIN_L + o].push(tube(0.066, 0.072, [[-0.37, 0.72], [-0.3, 0.86], [-0.2, 0.97], [-0.18, 0.95]], BOOT, 10));       // голенище
    main[FOOT_L + o] = foot(BOOT);
    decor[FOOT_L + o].push(cuff);
  }
  return { key: staff ? 'staff' : 'knight', kind: staff ? 'staff' : 'knight', main, decor };
}

// Бегун с дубинкой: лёгкий, без пластин — тёмный комбинезон, обмотки на руках и голенях, капюшон с очками.
// Дубинка — в правом кулаке, наискось вперёд от предплечья; её конец светится.
const BATON_RX = 2.72, BATON_LEN = 0.56, BATON_Y = -0.055;
function runner() {
  const suit = 0x33372a, hood = 0x20231b, wrap = 0x9a8a62, hot = [3.0, 2.1, 0.25];
  const main = [], decor = Array.from({ length: 16 }, () => []);
  main[PELVIS] = tube(0.158, 0.1, [[-0.135, 0.5], [-0.1, 0.8], [-0.03, 1], [0.05, 0.98], [0.09, 0.93]], suit, 14, 2.4);
  decor[PELVIS].push(tube(0.168, 0.11, [[0.03, 0.97], [0.04, 1], [0.085, 1], [0.095, 0.97]], wrap, 14, 2.4));
  main[BELLY] = tube(0.15, 0.096, [[0, 0.97], [0.09, 1], [0.17, 1.02]], suit, 14, 2.4);
  main[CHEST] = tube(0.19, 0.118, [[0, 0.8], [0.09, 0.96], [0.19, 1], [0.25, 0.93], [0.295, 0.6]], suit, 16, 2.6);
  decor[CHEST].push(
    plate(0.198, 0.126, 205, 335, [[0.1, 0.95], [0.13, 1], [0.2, 1], [0.23, 0.94]], wrap, 8, 2.6),                           // обмотка на груди
    tube(0.082, 0.085, [[0.265, 1], [0.3, 1], [0.315, 0.92]], hood, 12),
  );
  main[HEAD] = tube(0.1, 0.114, dome(0.165, 0.127, [-65, -45, -20, 0, 25, 50, 70, 82]), hood, 16);
  decor[HEAD].push(
    tube(0.055, 0.06, [[-0.01, 1], [0.07, 1]], suit, 10),
    plate(0.106, 0.12, 215, 325, [[0.15, 0.97], [0.162, 1], [0.196, 1], [0.208, 0.95]], VISOR, 8),                           // очки
    bx(-0.036, 0.18, -0.118, 0.03, 0.012, 0.01, hot), bx(0.036, 0.18, -0.118, 0.03, 0.012, 0.01, hot),
    plate(0.105, 0.119, 235, 305, [[0.06, 0.72], [0.075, 0.84], [0.13, 0.96], [0.14, 0.95]], wrap, 5),                       // повязка на лице
  );
  const band = tube(0.05, 0.052, [[-0.24, 0.86], [-0.225, 0.95], [-0.1, 1], [-0.085, 0.94]], wrap, 10);
  const shinWrap = tube(0.062, 0.068, [[-0.34, 0.76], [-0.31, 0.84], [-0.16, 1], [-0.13, 0.96]], wrap, 10);
  for (const s of [-1, 1]) {
    const o = s < 0 ? 0 : 3;
    main[UARM_L + o] = tube(0.047, 0.05, UARM_R_, suit);
    main[FARM_L + o] = tube(0.042, 0.044, FARM_R_, suit);
    decor[FARM_L + o].push(band);
    main[HAND_L + o] = tube(0.04, 0.046, HAND_R_, GLOVE, 10, 2.6);
    decor[HAND_L + o].push(thumb(GLOVE));
    main[THIGH_L + o] = tube(0.076, 0.082, THIGH_R_, suit);
    main[SHIN_L + o] = tube(0.055, 0.061, SHIN_R_, suit, 12, 2, 0, 0.006);
    decor[SHIN_L + o].push(shinWrap);
    main[FOOT_L + o] = foot(BOOT);
    decor[FOOT_L + o].push(tube(0.064, 0.07, [[-0.03, 0.95], [-0.02, 1], [0.03, 1], [0.04, 0.95]], BOOT, 10));
  }
  const L = BATON_LEN, put = (q) => at(q, 0, BATON_Y, 0, BATON_RX);
  decor[HAND_R].push(
    put(tube(0.017, 0.017, [[-0.1, 0.8], [-0.09, 1], [L * 0.7, 1], [L * 0.7 + 0.01, 0.9]], DARK, 8)),                        // древко
    put(tube(0.023, 0.023, [[L * 0.7, 0.85], [L * 0.7 + 0.012, 1], [L - 0.012, 1], [L, 0.8]], hot, 8)),                      // светящийся конец
    put(tube(0.024, 0.024, [[0.05, 0.9], [0.058, 1], [0.07, 1], [0.078, 0.9]], STEEL, 8)),
  );
  // дубинка — последние три накладки кисти: раненый её роняет
  return { key: 'runner', kind: 'runner', main, decor, gun: decor[HAND_R].slice(-3) };
}
// Концы дубинки бегуна p — в мире: a — у кулака, b — светящийся конец.
export function baton(a, b, p) {
  const M = p.parts[HAND_R].M;
  tp(a, M, 0, BATON_Y, 0);
  return tp(b, M, 0, BATON_Y + Math.cos(BATON_RX) * BATON_LEN, Math.sin(BATON_RX) * BATON_LEN);
}

const both = (make) => { const t = make(); FAR = true; t.far = make(); FAR = false; return t; };
export const TEMPLATES = [() => trooper(0), () => trooper(1), () => trooper(2), () => trooper(3), () => knight(false), () => knight(true), runner].map(both);
const TROOPERS = TEMPLATES.filter((t) => t.kind === 'trooper'), BY_KIND = { knight: TEMPLATES[4], staff: TEMPLATES[5], runner: TEMPLATES[6] };

// Рукоять меча рыцаря в осях клинка (Y — вдоль клинка, ноль — где её держат): кусок и накладки.
export function hiltPolys(staff) {
  const a = staff ? -0.15 : -0.11, b = staff ? 0.15 : 0.13, out = [];
  const main = tube(0.0165, 0.0165, [[a, 0.85], [a + 0.012, 1], [b - 0.012, 1], [b, 0.85]], STEEL, 10);
  const emitter = (y, up) => at(tube(0.022, 0.022, [[-0.03, 0.8], [-0.022, 1], [0, 1.06], [0.008, 0.85]], DARK, 10), 0, y, 0, up ? 0 : Math.PI);
  out.push(emitter(b - 0.004, true));
  out.push(staff ? emitter(a + 0.004, false) : tube(0.021, 0.021, [[a - 0.012, 0.6], [a - 0.004, 1], [a + 0.016, 1], [a + 0.024, 0.8]], DARK, 10));
  for (const y of staff ? [-0.06, -0.03, 0, 0.03, 0.06] : [-0.07, -0.045, -0.02, 0.005]) out.push(tube(0.0195, 0.0195, [[y - 0.008, 0.9], [y - 0.004, 1], [y + 0.004, 1], [y + 0.008, 0.9]], DARK, 10));
  out.push(bx(0.017, staff ? 0.1 : 0.06, 0, 0.008, 0.024, 0.012, TRIM));
  return { main, decor: out };
}

// ------------------------------------------------------------------ человек

export class Person {
  // kind: trooper | knight | staff | runner; rnd — случайные числа для облика.
  constructor(kind, rnd = Math.random) {
    this.kind = kind;
    this.alive = true;
    const tpl = this.tpl = kind === 'trooper' ? TROOPERS[Math.floor(rnd() * TROOPERS.length) % TROOPERS.length] : BY_KIND[kind];
    this.parts = tpl.main.map((m, i) => {
      const body = new Body(m, tpl.decor[i]);
      body.owner = this;
      body.bone = i;
      body.intact = true;
      body.pv = [0, 0, 0];      // скорость кости — с ней тело начнёт падать
      return body;
    });
    this.x = 0; this.z = 0; this.yaw = 0;
    this.vx = 0; this.vz = 0;
    this.dt = 0;
    this.lost = [false, false];      // руки нет (или нет кисти): левая, правая
    // анимация: lean — наклон вперёд (рад, вперёд — минус), roll — вбок, twist — поворот груди, head — кивок;
    // rh и lh — куда тянутся запястья (мир) или null: тогда рука качается в такт шагам; pole — куда смотрит
    // локоть руки с целью (в осях груди); spread — руки разведены для равновесия (0…1); drop — таз ниже на
    // столько метров, shift — и на столько позади стоп (сбитый с ног сидит на земле); up — весь человек в
    // воздухе на такой высоте (прыжок через провал)
    this.a = { amt: 0, lean: 0, roll: 0, twist: 0, head: 0, rh: null, lh: null, pole: [0.6, -0.75, 0.25], spread: 0, slump: 0, drop: 0, shift: 0, up: 0 };
    this.g = null;      // походка (gait.js)
  }

  // Куда он смотрит (единичный вектор по земле).
  fx() { return -Math.sin(this.yaw); }
  fz() { return -Math.cos(this.yaw); }

  // Рука side (0 — левая, 1 — правая) целая до кисти.
  arm(side) { return !this.lost[side]; }
}

const _s = [0, 0, 0], _e = [0, 0, 0], _p = [0, 0, 0], _h = [0, 0, 0], _t = [0, 0, 0], _q = [0, 0, 0];

// Две кости от корня (sx, sy, sz) к цели (tx, ty, tz): длины l1 и l2, сустав между ними смотрит в сторону
// (px, py, pz). Пишет матрицы U и F; в end — где оказался конец (цель дальше длины не достать). Если дан H,
// он получает оси F в этой точке (кисть — продолжение предплечья).
function limb(U, F, H, sx, sy, sz, tx, ty, tz, l1, l2, px, py, pz, end) {
  let dx = tx - sx, dy = ty - sy, dz = tz - sz, d = Math.hypot(dx, dy, dz) || 1e-6;
  dx /= d; dy /= d; dz /= d;
  d = Math.min(l1 + l2 - 0.004, Math.max(Math.abs(l1 - l2) + 0.02, d));
  tx = sx + dx * d; ty = sy + dy * d; tz = sz + dz * d;
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const k = px * dx + py * dy + pz * dz;
  px -= dx * k; py -= dy * k; pz -= dz * k;
  let pl = Math.hypot(px, py, pz);
  if (pl < 1e-4) { px = dy; py = dz; pz = dx; const k2 = px * dx + py * dy + pz * dz; px -= dx * k2; py -= dy * k2; pz -= dz * k2; pl = Math.hypot(px, py, pz) || 1; }
  px /= pl; py /= pl; pz /= pl;
  const ex = sx + dx * a + px * h, ey = sy + dy * a + py * h, ez = sz + dz * a + pz * h;
  // ось сгиба — перпендикуляр к плоскости конечности
  const hx = dy * pz - dz * py, hy = dz * px - dx * pz, hz = dx * py - dy * px;
  let yx = (sx - ex) / l1, yy = (sy - ey) / l1, yz = (sz - ez) / l1;
  basis(U, hx, hy, hz, yx, yy, yz, hy * yz - hz * yy, hz * yx - hx * yz, hx * yy - hy * yx, sx, sy, sz);
  yx = (ex - tx) / l2; yy = (ey - ty) / l2; yz = (ez - tz) / l2;
  const zx = hy * yz - hz * yy, zy = hz * yx - hx * yz, zz = hx * yy - hy * yx;
  basis(F, hx, hy, hz, yx, yy, yz, zx, zy, zz, ex, ey, ez);
  if (H) basis(H, hx, hy, hz, yx, yy, yz, zx, zy, zz, tx, ty, tz);
  if (end) { end[0] = tx; end[1] = ty; end[2] = tz; }
}

// Расставляет кости человека: таз и спина — по анимации и походке, ноги — к стопам, руки — к запястьям.
export function pose(p) {
  const P = p.parts, a = p.a, g = p.g, dt = p.dt;
  for (let i = 0; i < 16; i++) { const b = P[i], M = b.M, v = b.pv; v[0] = M[12]; v[1] = M[13]; v[2] = M[14]; }
  const lean = a.lean + g.leanF, roll = a.roll + g.leanS, twist = a.twist + g.twist, spread = Math.min(1, a.spread + g.spread);
  joint(P[PELVIS].M, I, p.x + g.px + Math.sin(p.yaw) * a.shift, PELVIS_Y + g.py - a.drop + a.up, p.z + g.pz + Math.cos(p.yaw) * a.shift, lean * 0.4, p.yaw + g.pyaw, roll * 0.6);
  joint(P[BELLY].M, P[PELVIS].M, 0, 0.09, 0, lean * 0.3 - a.slump * 0.25, twist * 0.4 - g.pyaw * 0.5, roll * 0.25);
  joint(P[CHEST].M, P[BELLY].M, 0, 0.17, 0, lean * 0.3 - a.slump * 0.3, twist * 0.6 - g.pyaw * 0.5, roll * 0.15);
  joint(P[HEAD].M, P[CHEST].M, 0, 0.29, 0, -lean * 0.8 + a.head - a.slump * 0.5, -twist, -roll * 0.8);
  const pel = P[PELVIS].M, chest = P[CHEST].M;
  for (let s = 0; s < 2; s++) {
    const side = s ? 1 : -1, it = s ? THIGH_R : THIGH_L, f = g.feet[s];
    // нога: от бедра к щиколотке, колено — вперёд по ходу стопы и чуть наружу
    tp(_s, pel, side * HIP_X, HIP_Y, 0);
    const fy = f.yaw, kx = -Math.sin(fy) * 0.75 - pel[8] * 0.25 + pel[0] * side * 0.14, kz = -Math.cos(fy) * 0.75 - pel[10] * 0.25 + pel[2] * side * 0.14;
    limb(P[it].M, P[it + 1].M, null, _s[0], _s[1], _s[2], f.x, f.y + a.up, f.z, T1, T2, kx, 0.1 - g.kneel * 0.5, kz, _e);
    joint(P[it + 2].M, I, _e[0], _e[1], _e[2], f.pitch, fy, 0);
    // рука
    const iu = s ? UARM_R : UARM_L, t = p.lost[s] ? null : s ? a.rh : a.lh;
    tp(_s, chest, side * SH_X, SH_Y, 0);
    if (t) {
      td(_p, chest, a.pole[0] * side, a.pole[1], a.pole[2]);
      limb(P[iu].M, P[iu + 1].M, P[iu + 2].M, _s[0], _s[1], _s[2], t[0], t[1], t[2], L1, L2, _p[0], _p[1], _p[2], null);
    } else {
      // в такт шагам: плечо качается вперёд-назад, локоть согнут тем сильнее, чем быстрее бег; spread — в стороны
      const sw = g.arm * (s ? 1 : -1), th = sw * (0.35 + 0.45 * g.run) - 0.1 * g.run + spread * 0.25, bend = 0.3 + 1.15 * g.run + Math.max(0, sw) * 0.3 * g.run + spread * 0.5;
      const out = 0.1 + spread * (0.9 + 0.3 * side * Math.sign(g.leanS || 1)), co = Math.cos(out), so = Math.sin(out);
      const ux = side * so, uy = -co * Math.cos(th), uz = -co * Math.sin(th), f2 = th + bend, vx = side * so * 0.7, vy = -co * Math.cos(f2), vz = -co * Math.sin(f2);
      td(_p, chest, ux, uy, uz);
      td(_h, chest, ux * L1 + vx * L2, uy * L1 + vy * L2, uz * L1 + vz * L2);
      limb(P[iu].M, P[iu + 1].M, P[iu + 2].M, _s[0], _s[1], _s[2], _s[0] + _h[0], _s[1] + _h[1], _s[2] + _h[2], L1, L2, _p[0], _p[1], _p[2], null);
    }
  }
  if (dt > 1e-5) for (let i = 0; i < 16; i++) { const b = P[i], M = b.M, v = b.pv; v[0] = (M[12] - v[0]) / dt; v[1] = (M[13] - v[1]) / dt; v[2] = (M[14] - v[2]) / dt; }
  else for (let i = 0; i < 16; i++) { const v = P[i].pv; v[0] = v[1] = v[2] = 0; }
}

// Кости цепочки от кости bone вниз (сама кость — первой).
export function chain(bone) {
  const out = [bone];
  for (let i = bone + 1; i < 16; i++) if (out.includes(BONES[i][0])) out.push(i);
  return out;
}

// Кости bones человека p → кукла: тела, связанные суставами. Скорость тел — та, с какой двигались кости, плюс
// (vx, vy, vz). Кости, которых уже нет, пропускаются.
export function toDoll(p, vx = 0, vy = 0, vz = 0, bones = null) {
  const doll = new Doll();
  doll.tpl = p.tpl;
  doll.skin = new Array(16).fill(null);
  for (let i = 0; i < 16; i++) {
    const b = p.parts[i];
    if (b.gone || (bones && !bones.includes(i))) continue;
    b.fromM();
    const sp = Math.hypot(b.pv[0], b.pv[1], b.pv[2]), k = sp > 9 ? 9 / sp : 1;
    b.v[0] = b.pv[0] * k + vx; b.v[1] = b.pv[1] * k + vy; b.v[2] = b.pv[2] * k + vz;
    b.w[0] = b.w[1] = b.w[2] = 0;
    doll.add(b);
    doll.skin[i] = b;
  }
  BONES.forEach((bone, i) => {
    if (bone[0] < 0) return;
    const child = p.parts[i], parent = p.parts[bone[0]];
    if (child.doll !== doll || parent.doll !== doll) return;
    // точка сустава — начало кости-потомка; в осях родителя — где она сейчас
    tp(_p, child.M, 0, 0, 0);
    itp(_h, parent.M, _p[0], _p[1], _p[2]);
    doll.link(parent, [_h[0], _h[1], _h[2]], child, [0, 0, 0], LIMITS[i]);
  });
  if (!bones) p.alive = false;
  return doll;
}

export const limitOf = (bone) => LIMITS[bone];

// Пустая кость на месте отрубленной: её матрицу ещё пишет pose(), но её нет ни для меча, ни для глаз.
export function ghostPart(owner, bone) {
  return { M: mat(), pv: [0, 0, 0], gone: true, intact: false, owner, bone, doll: null, cut: null, main: { f: [] }, decor: [], c: [0, 0, 0], r: 0 };
}

// Дуло пистолета солдата и середина груди — в мире.
export function muzzle(o, p) { return tp(o, p.parts[HAND_R].M, 0, -0.32, 0.06); }
export function chestAt(o, p) { return tp(o, p.parts[CHEST].M, 0, 0.14, 0); }
export { ANKLE };
