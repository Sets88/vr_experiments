import * as THREE from 'three';
import { compile, rgbOf } from '../../engine/js/batch.js';
import { clamp } from '../../engine/js/util.js';
import { ITEMS, GUNS, AMMO } from './items.js';
import { gunStats, gunWear, gunFault, wear, GRADES, mod, magCap, attMod, attOf, attWear, gunLaser, ATTACH } from './quality.js';
import { perk } from './perks.js';
import { Hand, POSE, gripAt, OVER, UNDER } from './hands.js';

// Оружие в руке: стрельба, перезарядка руками, отдача, клин и износ.
//
// Состояние ствола лежит в самой вещи (см. quality.js): mag — вставленный магазин (вещь с n патронами вида a),
// ch — патрон в патроннике, foul — нагар. Выстрел возможен только с патроном в патроннике; после выстрела затвор
// сам досылает следующий из магазина — если не случился клин. Клин и осечка лечатся одинаково: передёрнуть затвор.
//
// Перезарядка в шлеме — руками: свободная рука берёт магазин в оружии и вытягивает его (или хват руки с
// оружием просто сбрасывает его в сумку), берёт заряженный из-за плеча, подносит к приёмнику — тот подсвечен
// «призраком» магазина, — и магазин встаёт. Если патронник пуст, рукоятка взвода горит красным: её нужно взять
// и оттянуть назад. На экране всё это делает клавиша R.
//
// Двуручное оружие (two): в одной руке его при стрельбе задирает и водит, разброс больше. Свободная рука на
// цевье — и ствол ложится на линию двух рук, отдача почти гаснет.
//
// Всё рисуется коробками в общие пачки (BoxBatch): отдельных мешей у оружия нет. Ствол смотрит вдоль −Z.

// Зона за плечом: за головой, по высоте — от плеч до макушки. Отсюда вторая рука берёт магазин, а главная —
// достаёт и убирает главное оружие (game.js, slingTick).
export function overShoulder(pos, head, yaw) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const rx = pos.x - head.x, rz = pos.z - head.z;
  const back = rx * sin + rz * cos, sideways = rx * cos - rz * sin, up = pos.y - head.y;
  return back > 0.02 && back < 0.5 && Math.abs(sideways) < 0.5 && up > -0.42 && up < 0.3;
}

export const GCFG = {
  range: 150,            // дальность пули, м
  hear: 48,              // на таком расстоянии машины слышат выстрел (× шум оружия)
  grabRadius: 0.13,      // на таком расстоянии от магазина / затвора свободная рука их берёт
  insertRadius: 0.08,    // магазин в руке ближе этого к приёмнику — встаёт на место
  insertArm: 0.13,       // вынутый магазин надо отвести дальше этого, прежде чем он вставится обратно
  rackHold: 0.3,         // рука ушла от затвора дальше этого — затвор отпущен
  foreRadius: 0.15,      // на таком расстоянии от цевья свободная рука берётся за него
  foreHold: 0.3,         // рука ушла от цевья дальше этого — хват потерян
  deskReload: { out: 0.25, in: 0.95, rack: 1.4, end: 1.65, pull: 0.24, hold: 0.07, rise: 0.4 },      // pull — за сколько до взвода затвор начинают тянуть, hold — сколько держат; rise — сколько новый магазин идёт к приёмнику
  oneHand: { spread: 2.6, climb: 0.09, sway: 0.08, recover: 3.5, twoHand: 0.1, jerk: 0.04, wobble: 0.02, flip: 0.34, flipMax: 1.2, flipSway: 0.16, flipRecover: 0.9 },
};

const STEEL = 0x2b2f38, DARK = 0x17191e, GRIP = 0x1c1a18, WOOD = 0x6b4526, WOOD2 = 0x7a5230;
const SLIDE = 0x3a3f4a, SLIDE2 = 0x464c58, LIGHT = 0x8d939e, HOLE = 0x0b0c0f, PANEL = 0x33261c, BRASS = 0xc9a23a;
// Коробка и её зеркальная пара по X.
const both = (b) => [b, [-b[0], b[1], b[2], b[3], b[4], b[5], b[6]]];
// Ряд одинаковых коробок с шагом (dx, dy, dz).
const row = (b, n, dx, dy, dz) => Array.from({ length: n }, (_, i) => [b[0] + dx * i, b[1] + dy * i, b[2] + dz * i, b[3], b[4], b[5], b[6]]);

// Коробки: [x, y, z, sx, sy, sz, цвет]. Ствол смотрит вдоль −Z, рука держит оружие в начале координат.
// body — неподвижное; slide — то, что ходит назад при выстреле и взводе (затвор пистолета, рукоятка взвода);
// mag — магазин от верхнего торца вниз, round — патрон, видный сверху в непустом магазине.
// magAt — где сидит магазин (его верхний торец), magTilt — его наклон; rackAt — рукоятка взвода, rackTravel — на
// сколько её надо оттянуть (вдоль +Z); fore — точка хвата цевья; stripe — полоска цвета грейда.
// port — окно выброса гильз в стенке коробки: затвор в нём уходит назад вместе с рукояткой (x, y, z переднего
// края, длина, высота); eject — откуда вылетает гильза; trigger и hammer — спуск и курок: ось и коробка от неё.
const SHAPES = {
  pistol: {
    body: [
      [0, 0.018, -0.09, 0.032, 0.024, 0.19, STEEL], [0, 0.02, 0.014, 0.032, 0.028, 0.03, STEEL],                 // рамка
      [0, 0.004, -0.13, 0.024, 0.008, 0.08, DARK],                                                               // планка под стволом
      [0, 0.048, -0.086, 0.016, 0.016, 0.2, LIGHT], [0, 0.033, -0.12, 0.008, 0.008, 0.13, 0x6a6f7a],             // ствол и направляющая пружины
      [0, -0.036, 0.006, 0.03, 0.066, 0.048, GRIP], [0, -0.094, 0.022, 0.03, 0.06, 0.048, GRIP],                  // рукоять
      ...both([0.0158, -0.04, 0.008, 0.004, 0.05, 0.036, PANEL]), ...both([0.0158, -0.092, 0.022, 0.004, 0.05, 0.036, PANEL]),
      [0, -0.04, 0.031, 0.024, 0.06, 0.006, DARK], [0, -0.094, 0.047, 0.024, 0.056, 0.006, DARK],                 // спинка рукояти
      [0, -0.044, -0.046, 0.012, 0.006, 0.062, DARK], [0, -0.025, -0.075, 0.012, 0.04, 0.006, DARK],              // скоба
      [0.0172, 0.027, -0.03, 0.004, 0.006, 0.032, DARK], [0.0172, 0.031, 0.014, 0.004, 0.008, 0.018, DARK],       // задержка и предохранитель
      [0.0168, -0.012, -0.02, 0.005, 0.009, 0.009, LIGHT],                                                        // кнопка магазина
    ],
    slide: [
      [0, 0.05, -0.08, 0.034, 0.03, 0.21, SLIDE], [0, 0.0675, -0.08, 0.024, 0.006, 0.21, SLIDE2],                 // затвор со скосом
      [0.007, 0.0675, -0.03, 0.02, 0.0064, 0.04, HOLE], [0.0172, 0.058, -0.03, 0.001, 0.012, 0.04, HOLE],         // окно выброса
      ...row([0.0174, 0.05, -0.012, 0.002, 0.026, 0.003, DARK], 5, 0, 0, 0.007), ...row([-0.0174, 0.05, -0.012, 0.002, 0.026, 0.003, DARK], 5, 0, 0, 0.007),
      ...row([0.0174, 0.05, -0.17, 0.002, 0.022, 0.003, DARK], 3, 0, 0, 0.007), ...row([-0.0174, 0.05, -0.17, 0.002, 0.022, 0.003, DARK], 3, 0, 0, 0.007),
      [0, 0.074, -0.176, 0.005, 0.009, 0.01, 0xe8eaf0], ...both([0.008, 0.074, 0.016, 0.006, 0.009, 0.008, DARK]),   // мушка и целик
      [0, 0.05, 0.0255, 0.03, 0.026, 0.003, DARK],
    ],
    mag: [[0, -0.065, 0, 0.024, 0.13, 0.04, 0x23262d], [0, -0.134, -0.004, 0.032, 0.01, 0.052, DARK], ...both([0.0124, -0.07, 0.01, 0.001, 0.07, 0.004, HOLE])],
    round: [[0, 0.003, -0.003, 0.011, 0.008, 0.026, BRASS]],
    muzzle: [0, 0.046, -0.19], magAt: [0, -0.012, 0], magSize: [0.024, 0.13, 0.04], magTilt: 0.28, magDeep: true,
    rackAt: [0, 0.05, 0], rackBox: [0.042, 0.042, 0.09], rackTravel: 0.055, slideLocks: true, rackR: 0.021, hold: [-0.06, 0.012, -0.27],
    eject: [0.014, 0.07, -0.03], flash: 1,
    trigger: { at: [0, -0.006, -0.044], box: [0, -0.014, 0, 0.008, 0.026, 0.006, LIGHT], swing: 0.42 },
    hammer: { at: [0, 0.036, 0.029], box: [0, 0.012, 0.004, 0.01, 0.024, 0.008, DARK], cock: 0.85 },
    stripe: [0, 0.016, -0.03, 0.037, 0.012, 0.05],
    desk: [0.24, -0.2, -0.46],
  },
  carbine: {
    body: [
      [0, 0.012, -0.12, 0.042, 0.036, 0.36, STEEL], [0, 0.048, -0.12, 0.04, 0.036, 0.36, 0x333842], [0, 0.069, -0.1, 0.028, 0.008, 0.26, SLIDE],      // коробка и крышка
      [0.0203, 0.058, -0.155, 0.002, 0.014, 0.09, HOLE], [0.0203, 0.045, -0.055, 0.002, 0.007, 0.11, HOLE],      // окно выброса и паз рукоятки
      [0.0212, 0.016, -0.02, 0.003, 0.006, 0.034, LIGHT], ...row([0.0206, 0.014, -0.2, 0.002, 0.006, 0.006, LIGHT], 2, 0, 0, 0.12),   // переводчик и штифты
      [0, 0.036, -0.44, 0.02, 0.02, 0.3, 0x22252b], [0, 0.036, -0.585, 0.03, 0.03, 0.034, DARK], [0, 0.036, -0.585, 0.032, 0.008, 0.012, HOLE],        // ствол и дульный тормоз
      [0, 0.058, -0.38, 0.012, 0.012, 0.2, SLIDE], [0, 0.048, -0.485, 0.024, 0.04, 0.024, STEEL],                 // газовая трубка и блок
      [0, 0.072, -0.485, 0.014, 0.012, 0.02, DARK], [0, 0.086, -0.485, 0.004, 0.018, 0.004, DARK], ...both([0.009, 0.084, -0.485, 0.003, 0.02, 0.014, DARK]),   // мушка в ушах
      [0, 0.016, -0.37, 0.05, 0.04, 0.2, WOOD], [0, 0.05, -0.37, 0.042, 0.03, 0.2, WOOD2],                        // цевьё и накладка
      ...row([0.0255, 0.032, -0.43, 0.002, 0.008, 0.03, DARK], 3, 0, 0, 0.05), ...row([-0.0255, 0.032, -0.43, 0.002, 0.008, 0.03, DARK], 3, 0, 0, 0.05),
      [0, 0.03, -0.275, 0.054, 0.072, 0.012, STEEL],
      [0, 0.012, 0.13, 0.038, 0.06, 0.14, WOOD], [0, -0.004, 0.27, 0.04, 0.1, 0.14, WOOD], [0, 0.052, 0.21, 0.03, 0.02, 0.17, WOOD2], [0, -0.004, 0.345, 0.042, 0.104, 0.01, DARK],   // приклад
      [0, -0.042, 0.01, 0.03, 0.068, 0.046, GRIP], [0, -0.1, 0.028, 0.03, 0.058, 0.046, GRIP], [0, -0.131, 0.03, 0.032, 0.006, 0.05, DARK],
      ...both([0.0158, -0.07, 0.018, 0.004, 0.09, 0.03, PANEL]),
      [0, -0.038, -0.052, 0.012, 0.006, 0.07, DARK], [0, -0.022, -0.086, 0.012, 0.034, 0.006, DARK],              // скоба
      [0, 0.077, -0.04, 0.02, 0.008, 0.03, DARK], ...both([0.006, 0.087, -0.04, 0.004, 0.014, 0.006, DARK]),      // целик
      [0, -0.014, -0.16, 0.036, 0.018, 0.068, DARK],                                                             // горловина магазина
    ],
    slide: [[0.03, 0.045, -0.1, 0.024, 0.012, 0.014, LIGHT], [0.045, 0.045, -0.1, 0.012, 0.02, 0.022, DARK]],
    mag: [[0, -0.03, 0, 0.028, 0.06, 0.056, 0x2a2d33], [0, -0.085, -0.007, 0.028, 0.052, 0.056, 0x2a2d33], [0, -0.13, -0.018, 0.028, 0.045, 0.056, 0x2a2d33],
      ...both([0.0145, -0.05, 0, 0.002, 0.08, 0.012, 0x1e2126]), ...both([0.0145, -0.118, -0.014, 0.002, 0.05, 0.012, 0x1e2126]), [0, -0.155, -0.02, 0.032, 0.008, 0.064, DARK]],
    round: [[0, 0.003, -0.004, 0.012, 0.008, 0.04, BRASS]],
    muzzle: [0, 0.036, -0.6], magAt: [0, -0.008, -0.16], magSize: [0.028, 0.15, 0.056], magTilt: -0.18, magDeep: false,
    rackAt: [0.04, 0.045, -0.1], rackBox: [0.05, 0.03, 0.05], rackTravel: 0.09, slideLocks: false, rackR: 0.028, hold: [-0.068, 0.018, -0.3],
    port: { x: 0.0214, y: 0.058, z: -0.2, len: 0.09, h: 0.012 }, eject: [0.024, 0.06, -0.15], flash: 1.35,
    trigger: { at: [0, -0.006, -0.05], box: [0, -0.013, 0, 0.008, 0.024, 0.006, LIGHT], swing: 0.4 },
    fore: [0, 0, -0.36],
    stripe: [0, 0.03, -0.02, 0.045, 0.014, 0.06],
    desk: [0.22, -0.2, -0.34],
  },
  // пистолет-пулемёт: короткая коробка, магазин торчит вниз перед рукояткой, ручка взвода сбоку
  smg: {
    body: [
      [0, 0.03, -0.1, 0.038, 0.038, 0.3, STEEL], [0, 0.052, -0.1, 0.026, 0.008, 0.3, 0x333842], [0, 0.002, -0.07, 0.034, 0.022, 0.2, 0x23262d],      // коробка
      [0.0193, 0.036, -0.15, 0.002, 0.016, 0.07, HOLE], [0.0193, 0.036, -0.05, 0.002, 0.007, 0.09, HOLE],        // окно выброса и паз рукоятки
      [0, 0.03, -0.3, 0.03, 0.03, 0.1, 0x23262d], [0, 0.03, -0.36, 0.016, 0.016, 0.03, LIGHT],                    // кожух и ствол
      ...row([0.0153, 0.03, -0.33, 0.002, 0.01, 0.012, HOLE], 3, 0, 0, 0.026), ...row([-0.0153, 0.03, -0.33, 0.002, 0.01, 0.012, HOLE], 3, 0, 0, 0.026),
      ...row([0, 0.0453, -0.33, 0.01, 0.002, 0.012, HOLE], 3, 0, 0, 0.026),
      [0, -0.022, -0.12, 0.034, 0.03, 0.05, STEEL],                                                              // горловина магазина
      [0, -0.04, 0.01, 0.03, 0.068, 0.046, GRIP], [0, -0.097, 0.026, 0.03, 0.058, 0.046, GRIP], ...both([0.0158, -0.068, 0.018, 0.004, 0.09, 0.03, PANEL]),
      [0, -0.036, -0.045, 0.012, 0.006, 0.06, DARK], [0, -0.022, -0.073, 0.012, 0.03, 0.006, DARK],               // скоба
      [0, 0.064, -0.24, 0.016, 0.016, 0.01, DARK], [0, 0.066, -0.24, 0.004, 0.014, 0.012, LIGHT],                 // мушка
      [0, 0.064, 0.02, 0.02, 0.016, 0.012, DARK], [0, 0.07, 0.02, 0.006, 0.006, 0.014, HOLE],                     // целик
      ...both([0.014, 0.022, 0.14, 0.006, 0.006, 0.18, DARK]), [0, 0.002, 0.235, 0.036, 0.08, 0.01, DARK],        // проволочный приклад
      [0.0204, 0.012, -0.01, 0.003, 0.006, 0.03, LIGHT],
    ],
    slide: [[0.03, 0.036, -0.08, 0.024, 0.012, 0.014, LIGHT], [0.044, 0.036, -0.08, 0.01, 0.02, 0.02, DARK]],
    mag: [[0, -0.095, 0, 0.026, 0.19, 0.04, 0x23262d], ...both([0.0135, -0.1, 0, 0.002, 0.16, 0.01, 0x191b20]), [0, -0.193, 0, 0.03, 0.008, 0.046, DARK]],
    round: [[0, 0.003, -0.003, 0.011, 0.008, 0.026, BRASS]],
    muzzle: [0, 0.03, -0.37], magAt: [0, -0.006, -0.12], magSize: [0.026, 0.19, 0.04], magTilt: 0, magDeep: false,
    rackAt: [0.036, 0.036, -0.08], rackBox: [0.05, 0.03, 0.05], rackTravel: 0.07, slideLocks: false, rackR: 0.02, hold: [-0.066, 0.017, -0.28],
    port: { x: 0.0204, y: 0.036, z: -0.185, len: 0.07, h: 0.014 }, eject: [0.023, 0.04, -0.15], flash: 0.9,
    trigger: { at: [0, -0.006, -0.042], box: [0, -0.013, 0, 0.008, 0.024, 0.006, LIGHT], swing: 0.4 },
    stripe: [0, 0.022, 0.0, 0.041, 0.012, 0.05],
    desk: [0.23, -0.2, -0.4],
  },
};
// винтовка: карабин с длинным тяжёлым стволом, щекой на прикладе, планкой и коротким магазином
{
  const c = SHAPES.carbine;
  SHAPES.rifle = { ...c,
    body: [...c.body,
      [0, 0.036, -0.7, 0.022, 0.022, 0.24, 0x22252b], [0, 0.036, -0.83, 0.034, 0.034, 0.05, DARK], [0, 0.036, -0.83, 0.036, 0.01, 0.02, HOLE],      // удлинитель ствола и тормоз
      [0, 0.014, -0.5, 0.044, 0.034, 0.1, WOOD],                                                                    // длинное цевьё
      [0, 0.072, 0.2, 0.034, 0.02, 0.12, WOOD2],                                                                    // щека
      [0, 0.078, -0.14, 0.012, 0.012, 0.2, DARK], ...row([0, 0.086, -0.22, 0.014, 0.004, 0.008, LIGHT], 5, 0, 0, 0.04)],   // планка
    mag: [[0, -0.04, 0, 0.028, 0.08, 0.056, 0x2a2d33], [0, -0.084, -0.004, 0.032, 0.008, 0.062, DARK]],
    muzzle: [0, 0.036, -0.86], magSize: [0.028, 0.085, 0.056], magTilt: 0, flash: 1.7, fore: [0, 0, -0.44], desk: [0.22, -0.2, -0.3],
  };
}
// Обвес на модели (quality.js, ATTACH). opt — где на крышке стоит прицел: at — середина его основания, rise — на
// сколько окно поднято над ней, чтобы мушка и целик его не закрывали; slide — прицел стоит на затворе и ходит с
// ним (пистолет). rail — точка под стволом, к которой сверху примыкает лазер. bore — толщина дульного устройства.
Object.assign(SHAPES.pistol, { opt: { at: [0, 0.0705, -0.012], rise: 0.008, slide: true }, rail: [0, 0, -0.13], bore: 0.028 });
Object.assign(SHAPES.carbine, { opt: { at: [0, 0.066, 0.04], rise: 0.03 }, rail: [0, 0.026, -0.53], bore: 0.034 });
Object.assign(SHAPES.smg, { opt: { at: [0, 0.056, -0.07], rise: 0.018 }, rail: [0, 0.015, -0.3], bore: 0.03 });
Object.assign(SHAPES.rifle, { opt: SHAPES.carbine.opt, rail: [0, 0.025, -0.61], bore: 0.036 });
// Окно коллиматора: ширина, высота, насколько оно впереди середины основания; r — угловой радиус точки, рад.
const LENS = { w: 0.024, h: 0.02, z: -0.012, r: 0.003 };
const ATT_BOXES = {
  // основание, две стойки и козырёк вокруг окна, сзади — излучатель
  sight_reflex: (s) => { const [x, y, z] = s.opt.at, r = s.opt.rise, t = 0.003; return [
    [x, y + r / 2, z, 0.026, r, 0.036, DARK],
    ...both([LENS.w / 2 + t / 2, y + r + LENS.h / 2, z + LENS.z, t, LENS.h, 0.012, DARK]),
    [x, y + r + LENS.h + t / 2, z + LENS.z, LENS.w + 2 * t, t, 0.012, DARK],
    [x, y + r + 0.001, z + 0.013, 0.008, 0.002, 0.006, LIGHT],
  ]; },
  // коробочка под стволом с глазком спереди и красной кнопкой сбоку
  sight_laser: (s) => { const [x, y, z] = s.rail; return [
    [x, y - 0.009, z, 0.02, 0.018, 0.05, DARK], [x, y - 0.009, z - 0.0258, 0.011, 0.011, 0.003, LIGHT], [x + 0.0105, y - 0.009, z + 0.012, 0.002, 0.008, 0.012, 0xd9423a],
  ]; },
  // короткий блок с окнами по бокам и сверху
  compensator: (s) => { const [x, y, z] = s.muzzle, w = s.bore, L = ATT_LEN.compensator(s); return [
    [x, y, z - L / 2, w, w * 1.12, L, LIGHT],
    ...row([x + w / 2 + 0.0004, y + 0.002, z - L * 0.3, 0.001, w * 0.42, L * 0.2, HOLE], 2, 0, 0, -L * 0.4), ...row([x - w / 2 - 0.0004, y + 0.002, z - L * 0.3, 0.001, w * 0.42, L * 0.2, HOLE], 2, 0, 0, -L * 0.4),
    ...row([x, y + w * 0.56 + 0.0004, z - L * 0.3, w * 0.42, 0.001, L * 0.2, HOLE], 2, 0, 0, -L * 0.4),
    [x, y, z - L - 0.0004, w * 0.4, w * 0.4, 0.001, HOLE],
  ]; },
  // штык: кольцо на стволе, прилив под ним и клинок вперёд
  bayonet: (s) => { const [x, y, z] = s.muzzle, w = s.bore, by = y - BLADE.y(s); return [
    [x, y, z + 0.016, w * 1.12, w * 1.12, 0.014, DARK], [x, by + 0.002, z + 0.03, 0.012, 0.018, 0.07, DARK],
    [x, by, z - BLADE.len / 2 + 0.01, 0.005, 0.024, BLADE.len - 0.02, 0xc9ced6], [x, by + 0.003, z - BLADE.len + 0.012, 0.004, 0.016, 0.03, 0xc9ced6],
    [x, by + 0.011, z - BLADE.len / 2 + 0.02, 0.006, 0.003, BLADE.len - 0.06, 0x8d939e],
  ]; },
  // рукоять-упор под стволом: хомут, рукоять и пятка
  foregrip: (s) => { const [x, y, z] = s.rail; return [
    [x, y - 0.006, z, 0.024, 0.012, 0.042, DARK], [x, y - 0.05, z + 0.004, 0.024, 0.078, 0.026, GRIP], [x, y - 0.091, z + 0.004, 0.027, 0.006, 0.03, DARK],
    ...row([x, y - 0.03, z - 0.0095, 0.02, 0.004, 0.002, DARK], 4, 0, -0.012, 0),
  ]; },
  // анализатор: коробочка под стволом с голубым глазком и антенной
  analyzer: (s) => { const [x, y, z] = s.rail; return [
    [x, y - 0.008, z, 0.022, 0.016, 0.046, 0x2b3a44], [x, y - 0.008, z - 0.0238, 0.014, 0.01, 0.002, 0x40d8ff],
    ...both([0.0115, y - 0.008, z + 0.006, 0.001, 0.006, 0.02, 0x40d8ff]), [x + 0.008, y - 0.021, z + 0.014, 0.003, 0.012, 0.003, LIGHT],
  ]; },
  // длинная тёмная труба с кольцами
  suppressor: (s) => { const [x, y, z] = s.muzzle, w = s.bore, L = ATT_LEN.suppressor(s); return [
    [x, y, z - L / 2, w, w, L, 0x1b1d22], [x, y, z - 0.006, w * 1.08, w * 1.08, 0.012, 0x2b2f38], [x, y, z - L + 0.006, w * 1.08, w * 1.08, 0.012, 0x2b2f38],
    [x, y, z - L - 0.0004, w * 0.34, w * 0.34, 0.001, HOLE],
  ]; },
};
// На сколько дульное устройство удлиняет ствол: отсюда летят пуля, вспышка и трассер.
const ATT_LEN = { compensator: (s) => s.bore * 1.5, suppressor: (s) => s.bore * 4.2 };
// Штык: клинок под стволом, на BLADE.len вперёд от дульного среза; BLADE.y — на сколько он ниже оси ствола.
const BLADE = { len: 0.19, y: (s) => s.bore * 0.55 + 0.008 };
const ATT_FLASH = { suppressor: 0.35, compensator: 1.15 };       // вспышка: глушитель её прячет, компенсатор бросает в стороны
for (const s of Object.values(SHAPES)) {
  s.attC = Object.fromEntries(Object.keys(ATT_BOXES).map((id) => [id, compile(ATT_BOXES[id](s))]));
  s.mzLen = Object.fromEntries(Object.keys(ATT_LEN).map((id) => [id, ATT_LEN[id](s)]));
  s.gripAt = [s.rail[0], s.rail[1] - 0.05, s.rail[2] + 0.004];                               // где вторая рука берёт рукоять-упор
  s.stabTip = [s.muzzle[0], s.muzzle[1] - BLADE.y(s), s.muzzle[2] - BLADE.len];              // остриё штыка
}
for (const s of Object.values(SHAPES)) {
  const sy = s.magSize[1];
  s.bodyC = compile(s.body);
  s.slideC = compile(s.slide);
  s.magC = compile(s.mag);
  s.roundC = compile(s.round);
  s.trigC = compile([s.trigger.box]);
  if (s.hammer) s.hamC = compile([s.hammer.box]);
  s.depth = s.magDeep ? sy - 0.015 : 0.02;                       // на сколько магазин уходит в приёмник
  s.grabY = Math.max(s.depth + (sy - s.depth) / 2, s.depth + 0.04);
}

// Отдача и толчки, которые только видно (V): пружина с затуханием. Прицел считается по G — без них.
const REC = { k: 520, c: 30, auto: 0.9 };
const CASE_LIFE = 0.9, DROP_LIFE = 1.1;

// Модель оружия в руке — для тех, кому нужны её размеры (значки, подсказки).
export const gunShape = (id) => SHAPES[id];

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _d = new THREE.Vector3();
const _o = new THREE.Vector3(), _end = new THREE.Vector3(), _hl = new THREE.Vector3(), _up = new THREE.Vector3(), _mz = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4(), _m4 = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _e = new THREE.Euler();
const _hp = new THREE.Vector3(), _hq = new THREE.Quaternion(), _hs = new THREE.Vector3();
const _grip = { f: [0.5, 1, 1, 1], t: 0.75 };      // поза руки на рукояти: указательный палец — на спуске
const _one = new THREE.Vector3(1, 1, 1);
const _ray = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };

// Окно коллиматора — единственный меш у оружия (всё остальное — коробки в общих пачках): стекло с красной точкой.
// Точку рисует шейдер по направлению взгляда: она там, где луч из глаза в точку прицеливания aim проходит сквозь
// окно, — поэтому её видно, только когда смотришь через прицел, и у каждого глаза она своя, как у настоящего.
function lensMesh() {
  const r = LENS.r, f = (v) => v.toFixed(5);
  const mat = new THREE.ShaderMaterial({
    uniforms: { aim: { value: new THREE.Vector3() }, on: { value: 1 } },
    vertexShader: 'varying vec3 vView; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = mv.xyz; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform vec3 aim; uniform float on; varying vec3 vView;
      void main() {
        vec3 d = normalize(vView), b = normalize((viewMatrix * vec4(aim, 1.0)).xyz);
        float a = length(cross(d, b)) + step(dot(d, b), 0.0);
        float k = on * min(1.0, (1.0 - smoothstep(${f(r * 0.55)}, ${f(r)}, a)) + 0.2 * (1.0 - smoothstep(${f(r)}, ${f(r * 3.5)}, a)));
        gl_FragColor = vec4(mix(vec3(0.3, 0.55, 0.65), vec3(1.0, 0.14, 0.08), k), mix(0.12, 1.0, k));
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(LENS.w, LENS.h), mat);
  m.matrixAutoUpdate = false; m.frustumCulled = false; m.visible = false; m.renderOrder = 5;
  return m;
}

export class Guns {
  // game: { world, mobs, fx, sfx, hud, player, camera, scene, hooks: { pulse(hand, k, ms) } }
  constructor(game) {
    this.game = game;
    this.lens = lensMesh();                   // окно коллиматора (обвес sight_reflex)
    this.scanHit = { m: null, mod: null };
    game.scene?.add(this.lens);
    this.base = new THREE.Matrix4();          // где рука (или «рука» на экране)
    this.G = new THREE.Matrix4();             // где оружие: рука × хват двумя руками × отдача
    this.V = new THREE.Matrix4();             // где оно нарисовано: G × видимая отдача и толчки (rec)
    this.cases = [];                          // гильзы в полёте
    this.drops = [];                          // выпавшие магазины в полёте
    this.pivot = new THREE.Quaternion();
    this.gun = null;                          // вещь-оружие в руке
    this.vr = false;
    this.fh = { state: 'none', was: false, mag: null, armed: true, zone: false, pulled: false, start: new THREE.Vector3(), ref: new THREE.Vector3(), len: 0 };
    this.heldM = new THREE.Matrix4();
    this.toldMag = false;
    this.toldOne = false;
    this.zoneTick = 0;
    this.reset();
  }

  reset() {
    this.trig = false; this.fresh = false; this.cool = 0;
    this.kickV = 0; this.climb = 0; this.push = 0; this.sway = 0;
    this.supported = false;
    this.slideOff = 0; this.slideLock = 0; this.blink = 0; this.dry = 0; this.insertT = 0;
    this.reloadT = -1; this.reloadStage = 0;
    this.raise = 0; this.flashT = 0; this.flashRoll = 0;
    this.rec = [0, 0, 0, 0, 0]; this.recV = [0, 0, 0, 0, 0];      // видимая отдача: назад, вверх, тангаж, курс, крен
    this.cycT = -1;                           // ход затвора после выстрела, с (−1 — стоит)
    this.slideV = 0;                          // скорость, с которой отпущенный затвор летит вперёд
    this.pulling = false;                     // затвор тянут (рукой в шлеме или «рукой» на экране)
    this.trigK = 0; this.hamK = 0;            // спуск нажат, курок взведён — 0…1
    this.grabT = 1;                           // магазин едет из приёмника в руку — 0…1
    this.deskMag = false;                     // на экране: новый магазин уже идёт к приёмнику
    // руки на оружии: главная держит рукоять, свободная берётся за затвор, цевьё или магазин
    this.mainHand = new Hand(); this.offHand = new Hand();
    this.offCtl = null;                       // где контроллер свободной руки (шлем)
    this.offL = new THREE.Vector3();          // он же в осях оружия
    this.offWas = 'none'; this.offBlend = 1; this.offT = 0;
    this.offP = new THREE.Vector3(); this.offQ = new THREE.Quaternion(); this.offShown = new THREE.Matrix4();
    this.deskOn = false;                      // экран: левая рука уже показана
    this.poseM = 0; this.poseR = 0;           // на экране: оружие повёрнуто приёмником магазина / затвором к игроку — 0…1
    this.streak = 0;                          // попаданий подряд (свойство рамки «разгон»)
    this.autoRack = 0;                        // через сколько секунд затвор передёрнется сам («самоочистка»)
    this.pivot.identity();
    this.fh.state = 'none'; this.fh.mag = null; this.fh.was = false;
    this.scan = null;                         // что под стволом — для анализатора цели: { m, mod } или null
  }

  get def() { return this.gun ? GUNS[this.gun.id] : null; }
  get shape() { return this.gun ? SHAPES[this.gun.id] : null; }

  // Оружие в руке сменилось (или его убрали): магазин из свободной руки — обратно в сумку.
  hold(gun) {
    if (!gun) this.lens.visible = false;
    if (gun === this.gun) return;
    this.dropHeld(true);
    this.gun = gun;
    this.reset();
  }

  // Что показать на табло: патронов наготове, магазинов в запасе и чего оружию не хватает.
  info() {
    const g = this.gun, def = this.def;
    if (!g) return null;
    const res = this.game.player.reserve(g.id), n = g.mag ? g.mag.n || 0 : 0;
    const fault = gunFault(g);
    let hint = '';
    if (fault) hint = `${fault.toUpperCase()} WORN OUT`;
    else if (!g.mag) hint = this.fh.state === 'mag' ? 'INSERT MAG' : res.mags ? (this.vr ? 'MAG: OVER SHOULDER' : 'RELOAD: R') : 'NO LOADED MAGS';
    else if (!g.ch) hint = n > 0 ? (this.vr ? 'RACK IT' : 'RACK: R') : res.mags ? 'EMPTY MAG' : 'NO AMMO';
    else if (this.oneHanded()) hint = 'ONE HAND';
    else if (g.foul > 0.7) hint = 'FOULED — CLEAN IT';
    // анализатор цели: машина под стволом, её прочность и модуль, в который смотрит ствол. Строку подсказки он
    // занимает, только когда та не о том, что оружие не выстрелит
    const sc = this.scan, free = !hint || hint === 'ONE HAND' || hint.startsWith('FOULED');
    if (sc && free && !sc.m.dead && attMod(g, 'scan') > 0) {
      const q = sc.mod && !sc.mod.broken ? sc.mod : null;
      return { name: def.name, grade: g.parts.frame.g, ready: n + (g.ch ? 1 : 0), mags: res.mags, rounds: res.rounds, foul: g.foul || 0, ammo: g.ch || g.mag?.a || null, scan: true,
        hint: `${sc.m.d.name.toUpperCase()} ${Math.ceil(sc.m.hp)}/${Math.ceil(sc.m.max)}${q ? ` · ${q.def.name.toUpperCase()} ${Math.ceil(q.hp)}/${Math.ceil(q.max)}` : ''}` };
    }
    return { name: def.name, grade: g.parts.frame.g, ready: n + (g.ch ? 1 : 0), mags: res.mags, rounds: res.rounds, hint, foul: g.foul || 0, ammo: g.ch || g.mag?.a || null };
  }

  // Точка хвата второй рукой: у двуручного — цевьё, у остальных — рукоять-упор (обвес), пока она цела.
  fore() { const sh = this.shape; return sh.fore || (attMod(this.gun, 'grip') > 0 ? sh.gripAt : null); }

  // Двуручное оружие держат одной рукой: его задирает и водит. «Сбалансированной» рамке всё равно.
  oneHanded() { return !!this.gun && this.def.two && this.vr && !this.supported && !(mod(this.gun.parts.frame, 'onehand') > 0); }

  // ------------------------------------------------------------------ магазин и затвор

  // Сбросить магазин в сумку (хват руки с оружием в шлеме).
  eject() {
    const g = this.gun;
    if (!g || !g.mag) return false;
    this.dropMag(g.mag);
    this.game.player.give(g.mag);
    g.mag = null;
    this.kick(0, 0.25, 0.5, 0, 0.6);
    this.game.sfx.magOut();
    this.game.hooks.pulse('main', 0.4, 30);
    this.game.player.changed = true;
    return true;
  }

  // Толчок оружию, который только видно: скорости пружины (назад, вверх, тангаж, курс, крен).
  kick(z, y, pitch, yaw, roll) {
    const v = this.recV;
    v[0] += z; v[1] += y; v[2] += pitch; v[3] += yaw; v[4] += roll;
  }

  // Сброшенный магазин выскальзывает из приёмника и падает (сама вещь уже в сумке — это только видно).
  dropMag(mag) {
    const sh = this.shape, d = this.drops.length < 4 ? { M: new THREE.Matrix4(), v: new THREE.Vector3() } : this.drops.shift();
    _m.makeRotationX(sh.magTilt).setPosition(sh.magAt[0], sh.magAt[1], sh.magAt[2]);
    d.M.copy(this.V).multiply(_m);
    d.v.set(0, -1, 0).transformDirection(d.M).multiplyScalar(1.3).add(this.game.vel);
    d.w = (Math.random() - 0.5) * 7; d.t = DROP_LIFE; d.sh = sh; d.full = mag.n > 0;
    this.drops.push(d);
  }

  // Гильза (или целый патрон при взводе) вылетает из окна вправо-вверх.
  spit(color, live = false) {
    const sh = this.shape, c = this.cases.length < 14 ? { ax: new THREE.Vector3() } : this.cases.shift();
    _v.fromArray(sh.eject).applyMatrix4(this.V);
    _v2.set(0.75 + Math.random() * 0.3, 0.6 + Math.random() * 0.35, 0.18 + Math.random() * 0.25).transformDirection(this.V).multiplyScalar(live ? 1.3 : 2.3 + Math.random() * 0.9).add(this.game.vel);
    c.x = _v.x; c.y = _v.y; c.z = _v.z; c.vx = _v2.x; c.vy = _v2.y; c.vz = _v2.z;
    c.ax.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    c.a = Math.random() * 6; c.w = 18 + Math.random() * 22; c.t = CASE_LIFE; c.color = color; c.len = live ? 0.03 : 0.02;
    this.cases.push(c);
  }

  insert(mag) {
    this.gun.mag = mag;
    this.insertT = 1;
    this.game.sfx.magIn();
    this.game.hooks.pulse('main', 0.7, 40);
    this.game.hooks.pulse('off', 0.7, 40);
    // «досылающий» магазин сам подаёт первый патрон: взводить после перезарядки не нужно
    if (!this.gun.ch && mod(mag, 'chamber') > 0 && this.feed()) { this.release(); this.game.sfx.rack(); }
    this.game.player.changed = true;
  }

  // Патрон из магазина — в патронник. Изнашивает пружину магазина. false — подавать нечего.
  // Свойства магазина решаются здесь: chK — во сколько раз сильнее бьёт досланный патрон («горячий» магазин,
  // первый и последний патрон полного — mag.f), «бездонный» иногда патрона не тратит.
  feed() {
    const g = this.gun, mag = g.mag;
    if (!mag || !(mag.n > 0)) return false;
    let k = mod(mag, 'magDmg');
    if (mag.f && mag.n >= magCap(mag, ITEMS[mag.id])) k *= mod(mag, 'first');
    if (!(Math.random() < mod(mag, 'free'))) mag.n--;
    if (mag.f && mag.n === 0) k *= mod(mag, 'last');
    g.ch = mag.a;
    g.chK = k;
    wear(mag, 1);
    return true;
  }

  // Полный магазин расстрелян до конца: «второе дыхание» лечит, «ударная волна» бьёт по машинам вокруг.
  magEmpty() {
    const g = this.gun, mag = g.mag, game = this.game;
    if (!mag || !mag.f) return;
    mag.f = 0;
    const wind = mod(mag, 'wind'), wave = mod(mag, 'wave');
    if (wind > 0) { game.heal(game.player.maxHp() * wind); game.hud.msg('Second wind', '#9ff0c0', 1.6); }
    if (wave > 0) game.shockWave(wave, 6);
  }

  // Затвор снят с задержки: он не прыгает вперёд, а летит оттуда, где стоял.
  release() {
    const sh = this.shape;
    if (this.slideLock > 0 && sh.slideLocks) this.slideOff = Math.max(this.slideOff, sh.rackTravel * this.slideLock);
    this.slideLock = 0;
  }

  // Взвод: что было в патроннике, вылетает обратно в сумку; следующий патрон идёт из магазина.
  rack() {
    const g = this.gun;
    if (g.ch) { this.spit(ITEMS[g.ch].color, true); this.game.player.add(g.ch, 1); g.ch = null; }
    this.feed();
    this.release();
    this.game.sfx.rack();
    this.game.hooks.pulse('main', 0.8, 50);
    this.game.player.changed = true;
  }

  // Перезарядка одной клавишей (экран): магазин вон — новый — взвод, по времени из GCFG.deskReload.
  reload() {
    const g = this.gun, p = this.game.player;
    if (!g || this.reloadT >= 0) return false;
    const n = g.mag ? g.mag.n || 0 : 0, res = p.reserve(g.id), cap = g.mag ? magCap(g.mag, ITEMS[g.mag.id]) : GUNS[g.id].mag;
    if (g.mag && n > 0 && !g.ch) { this.reloadT = GCFG.deskReload.in; this.reloadStage = 2; return true; }   // только взвести
    if (!res.mags) {
      if (!g.mag || !n) this.game.hud.msg(p.mags(g.id).length ? 'No loaded magazines — load them in the Bag tab' : 'No magazines for this gun', '#ff9a7a', 3);
      return false;
    }
    if (g.mag && n >= cap) return false;
    this.reloadT = 0;
    this.reloadStage = 0;
    return true;
  }

  stepReload(dt) {
    const T = GCFG.deskReload, g = this.gun;
    this.reloadT += dt;
    if (this.reloadStage === 0 && this.reloadT >= T.out) { this.reloadStage = 1; if (g.mag) this.eject(); this.deskMag = this.game.player.reserve(g.id).mags > 0; }
    if (this.reloadStage === 1 && this.reloadT >= T.in) {
      this.reloadStage = 2;
      this.deskMag = false;
      const mag = this.game.player.pullMag(g.id);
      if (mag) this.insert(mag);
    }
    // взвод: затвор видно оттягивают, держат и отпускают
    this.pulling = false;
    if (this.reloadStage === 2 && !g.ch && g.mag && g.mag.n > 0) {
      const u = clamp((this.reloadT - (T.rack - T.pull)) / (T.pull - T.hold), 0, 1);
      if (u > 0) { this.pulling = true; this.slideOff = this.shape.rackTravel * u * (2 - u); }
    }
    if (this.reloadStage === 2 && this.reloadT >= T.rack) {
      this.reloadStage = 3;
      this.pulling = false;
      if (!g.ch) { this.rack(); this.slideOff = this.shape.rackTravel; }
    }
    if (this.reloadT >= T.end) { this.reloadT = -1; this.deskMag = false; }
  }

  // Магазин из свободной руки — обратно в сумку.
  dropHeld(silent = false) {
    const fh = this.fh;
    if (fh.state === 'mag' && fh.mag) {
      this.game.player.give(fh.mag);
      if (!silent) this.game.sfx.magOut();
    }
    if (fh.state === 'rack') this.slideOff = 0;
    fh.state = 'none';
    fh.mag = null;
    this.supported = false;
    this.pivot.identity();
  }

  // ------------------------------------------------------------------ свободная рука (шлем)

  // pos — где кисть свободной руки, down — зажат ли её курок или хват, head — голова, yaw — курс взгляда.
  hand(pos, down, head, yaw) {
    const fh = this.fh, g = this.gun, def = this.def, sh = this.shape, p = this.game.player, hooks = this.game.hooks, sfx = this.game.sfx;
    const edge = down && !fh.was;
    fh.was = down;
    _inv.copy(this.G).invert();
    _hl.copy(pos).applyMatrix4(_inv);            // рука в системе оружия
    this.offL.copy(_hl);

    const zone = overShoulder(pos, head, yaw);
    if (zone !== fh.zone) {
      fh.zone = zone;
      if (zone && fh.state === 'none') hooks.pulse('off', 0.25, 20);
    }
    const loaded = p.reserve(g.id).mags > 0;
    const wantMag = !g.mag && loaded && fh.state === 'none';
    if (wantMag && !this.toldMag) {
      this.toldMag = true;
      this.game.hud.msg('New magazine: reach over your shoulder and squeeze', '#7dffa0', 4.5);
    }
    // рука там, где надо: контроллер тикает, пока магазин не взят
    if (wantMag && zone && (this.zoneTick -= 1) <= 0) { this.zoneTick = 22; hooks.pulse('off', 0.35, 18); }

    const well = _v.fromArray(sh.magAt), tilt = sh.magTilt;
    const magDown = _v2.set(0, -Math.cos(tilt), -Math.sin(tilt));      // куда вынимается магазин

    if (edge && fh.state === 'none') {
      const dRack = _v3.fromArray(sh.rackAt).setZ(sh.rackAt[2] + this.slideOff).distanceTo(_hl) / GCFG.grabRadius;
      const dMag = g.mag ? _v3.copy(well).addScaledVector(magDown, sh.grabY).distanceTo(_hl) / GCFG.grabRadius : Infinity;
      const fore = this.fore(), dFore = fore ? _v3.fromArray(fore).distanceTo(_hl) / GCFG.foreRadius : Infinity;
      const needRack = !g.ch && g.mag && g.mag.n > 0;
      if (needRack && dRack < 1.35) this.grab('rack');
      else if (dFore < 1 && dFore <= dMag && (g.ch || dRack >= 1)) this.grab('fore', pos);
      else if (dMag < 1 && dMag <= dRack) {
        // магазин из оружия — в руку
        fh.state = 'mag'; fh.mag = g.mag; fh.armed = false;
        this.grabT = 0;                // магазин не прыгает в руку, а выезжает из приёмника
        g.mag = null;
        sfx.magOut();
        hooks.pulse('off', 0.5, 30);
        p.changed = true;
      } else if (dRack < 1) this.grab('rack');
      else if (dFore < 1) this.grab('fore', pos);
      else if (zone) {
        // заряженный магазин из-за плеча
        const mag = p.pullMag(g.id);
        if (mag) {
          fh.state = 'mag'; fh.mag = mag; fh.armed = true;
          this.grabT = 1;
          sfx.grabMag();
          hooks.pulse('off', 0.6, 40);
        } else {
          this.game.hud.msg(p.mags(g.id).length ? 'No loaded magazines — load them in the Bag tab' : 'No magazines for this gun', '#ff8a70');
          sfx.dryFire();
        }
      }
    }

    if (fh.state === 'mag') {
      // магазин в руке повёрнут так же, как сидит в оружии: его остаётся только поднести
      _q.setFromRotationMatrix(this.G);
      _q2.setFromEuler(_e.set(tilt, 0, 0));
      _q.multiply(_q2);
      _up.set(0, 1, 0).applyQuaternion(_q);
      const sy = sh.magSize[1];
      _v3.copy(pos).addScaledVector(_up, sy / 2);                      // верхний торец магазина
      if (this.grabT < 1) { const u = this.grabT * (2 - this.grabT); _v.fromArray(sh.magAt).applyMatrix4(this.G); _v3.lerpVectors(_v, _v3, u); }
      this.heldM.compose(_v3, _q, _one);
      _end.copy(well).addScaledVector(magDown, sh.depth).applyMatrix4(this.G);
      const dist = _end.distanceTo(_v3);
      if (!fh.armed && dist > GCFG.insertArm) fh.armed = true;
      if (!g.mag && fh.armed && dist < GCFG.insertRadius) {
        const mag = fh.mag;
        fh.state = 'none'; fh.mag = null;
        this.insert(mag);
      } else if (!down) this.dropHeld();
    } else if (fh.state === 'rack') {
      const pull = clamp(_hl.z - fh.start.z, 0, sh.rackTravel);
      this.slideOff = pull;
      if (pull > sh.rackTravel * 0.75 && !fh.pulled) { fh.pulled = true; sfx.rackBack(); hooks.pulse('off', 0.5, 25); }
      const far = _v3.fromArray(sh.rackAt).distanceTo(_hl) > GCFG.rackHold;
      if (!down || far || (fh.pulled && pull < sh.rackTravel * 0.25)) {
        fh.state = 'none';
        if (fh.pulled) this.rack();
      }
    } else if (fh.state === 'fore') {
      // ствол — на линию двух рук: поворот, который переводит запомненное направление на руку в нынешнее
      _q.setFromRotationMatrix(this.base);
      _o.setFromMatrixPosition(this.base);
      _v3.copy(pos).sub(_o);
      const len = _v3.length();
      _d.copy(fh.ref).applyQuaternion(_q);
      if (!down || Math.abs(len - fh.len) > GCFG.foreHold || _d.dot(_v3) / len < 0.15) this.dropHeld();
      else {
        _q2.setFromUnitVectors(_d, _v3.divideScalar(len));
        this.pivot.copy(_q3.copy(_q).invert()).multiply(_q2).multiply(_q);
      }
    }
  }

  grab(what, pos) {
    const fh = this.fh;
    fh.state = what;
    this.game.hooks.pulse('off', 0.5, 30);
    if (what === 'rack') {
      fh.start.copy(_hl).z -= this.slideOff;
      fh.pulled = false;
      return;
    }
    // цевьё: запомнить, за какое место оружия взялась рука. Дальше ствол держится на линии двух рук
    _o.setFromMatrixPosition(this.base);
    fh.len = _o.distanceTo(pos);
    fh.ref.copy(_hl).normalize();
    this.climb = this.sway = this.push = 0;
    this.supported = true;
    this.game.sfx.grip();
  }

  // ------------------------------------------------------------------ стрельба

  // Дульный срез в осях оружия: с глушителем или компенсатором он дальше на длину устройства.
  muzzleAt(v) {
    v.fromArray(this.shape.muzzle);
    v.z -= this.shape.mzLen[this.gun.att?.id] || 0;
    return v;
  }

  // Штык в мире: from — дульный срез, tip — остриё. false — штыка нет или он изношен.
  blade(from, tip) {
    if (!this.gun || !(attMod(this.gun, 'stab') > 0)) return false;
    from.fromArray(this.shape.muzzle).applyMatrix4(this.G);
    tip.fromArray(this.shape.stabTip).applyMatrix4(this.G);
    return true;
  }

  // Откуда и куда летит пуля: в шлеме — из ствола, на экране — из глаз по прицелу (с той же отдачей).
  aim(o, d) {
    if (this.vr) {
      this.muzzleAt(o).applyMatrix4(this.G);
      d.set(0, 0, -1).transformDirection(this.G);
    } else {
      const cam = this.game.camera;
      o.setFromMatrixPosition(cam.matrixWorld);
      _e.set(this.climb, this.sway, 0, 'YXZ');
      d.set(0, 0, -1).applyEuler(_e).transformDirection(cam.matrixWorld);
    }
  }

  // Одна пуля из o вдоль d с разбросом spread; dmg — её урон. Рисует трассер. true — попала в машину.
  bullet(o, d, spread, dmg, ammo, st) {
    const { world, mobs, fx } = this.game;
    _v2.set(d.x + (Math.random() * 2 - 1) * spread, d.y + (Math.random() * 2 - 1) * spread, d.z + (Math.random() * 2 - 1) * spread).normalize();
    let t = GCFG.range;
    const wall = world.raycast(o.x, o.y, o.z, _v2.x, _v2.y, _v2.z, GCFG.range, 'solid', _ray).hit;
    if (wall) t = _ray.t;
    const hit = mobs.hitRay(o.x, o.y, o.z, _v2.x, _v2.y, _v2.z, t);
    if (hit) t = hit.t;
    // мина на пути пули, ближе стены и машины, — подрывается
    const mine = this.game.mineRay?.(o.x, o.y, o.z, _v2.x, _v2.y, _v2.z, t) ?? -1;
    if (mine >= 0) t = mine;
    _end.copy(o).addScaledVector(_v2, t);
    let got = false;
    if (mine >= 0) this.game.mineShot();
    else if (hit) {
      got = true;
      const first = hit.m;
      this.strike(first, hit.mod, hit.weak, dmg, ammo, st, _v2);
      // «навылет»: пуля идёт дальше — в следующую машину на той же линии, вполсилы
      if (st.pierce > 0) {
        const far = wall ? _ray.t : GCFG.range, next = mobs.hitRay(o.x, o.y, o.z, _v2.x, _v2.y, _v2.z, far, first);
        if (next) { _end.copy(o).addScaledVector(_v2, next.t); this.strike(next.m, next.mod, next.weak, dmg * 0.5, ammo, st, _v2); }
      }
    } else if (wall) fx.burst(_end, 0xa8a8a0, 3, 2.2, 0.5);
    fx.tracer(_mz, _end);
    return got;
  }

  // Пуля попала в машину m (mod — в какой модуль, weak — в оптику): урон со свойствами рамки и ствола и то,
  // что бывает после попадания, — метка, замыкание, награда за уничтоженную машину.
  strike(m, part, weak, dmg, ammo, st, dir) {
    const { mobs, player } = this.game, game = this.game;
    let k = 1 + Math.min(0.48, this.streak * st.momentum);
    if (m.hp >= m.max) k *= st.opener;
    if (m.hp < m.max / 3) k *= st.finish;
    if ((part && !part.broken) || weak) k *= st.modDmg;
    if (!mobs.damage(m, dmg * k, dir.x, dir.z, 2.5 * st.knock, { pen: ammo.pen, weak, mod: part, fast: true })) return;
    if (st.mark > 0) m.markT = 5;
    if (Math.random() < st.short) mobs.short(m, 1);
    if (m.dead) {
      if (st.killHeal > 0) game.heal(st.killHeal);
      if (st.killAmmo > 0) game.give(this.firedId, st.killAmmo);
    }
  }

  fire(head) {
    const g = this.gun, def = this.def, { world, mobs, fx, sfx, hooks, player } = this.game;
    const ammoId = g.ch, ammo = AMMO[ammoId], st = gunStats(g, def, ammo), O = GCFG.oneHand;
    // перки стрелка: износ, нагар, разброс
    { const pl = this.game.player; st.rust = this.game.rustK || 1; st.wear *= (1 - perk(pl, 'care')) * st.rust; st.foul *= 1 - perk(pl, 'clean'); st.spread *= 1 - perk(pl, 'steady');
      // остальные перки листа GUNS и метка разведчика: всё, что зависит от st, дальше берёт уже эти числа
      // мороз плато: без зимней смазки клинит и даёт осечки чаще
      st.jam *= this.game.frostK || 1; st.dud *= this.game.frostDud || 1;
      st.kick *= 1 - perk(pl, 'grip'); st.jam *= 1 - perk(pl, 'smooth'); st.dud *= 1 - perk(pl, 'smooth'); st.rate /= 1 + perk(pl, 'rapid');
      st.modDmg *= 1 + perk(pl, 'weak'); st.opener *= 1 + perk(pl, 'opener'); st.finish *= 1 + perk(pl, 'finish');
      st.momentum += perk(pl, 'rhythm'); st.pierce += perk(pl, 'pierce'); st.selfclear += perk(pl, 'drill'); st.mark += perk(pl, 'tag'); }
    // у автомата остаток кадра идёт в счёт следующего выстрела: темп очереди не зависит от частоты кадров
    this.cool = def.rate * st.rate + (def.auto ? Math.max(-0.03, Math.min(0, this.cool)) : 0);
    // осечка: патрон не выстрелил и пропал — следующий досылает взвод
    if (Math.random() < st.dud) {
      g.ch = null;
      this.dry = 1;
      sfx.dryFire();
      hooks.pulse('main', 0.25, 20);
      if (st.selfclear > 0) this.autoRack = 1;
      else this.game.hud.msg(this.vr ? 'Misfire — rack the slide' : 'Misfire — press R', '#ffb060', 2.4);
      player.changed = true;
      return;
    }
    const chK = g.chK || 1;      // во сколько раз сильнее этот патрон (свойства магазина, см. feed)
    g.ch = null;
    g.chK = 0;
    this.firedId = ammoId;
    player.stats.shots++;
    const o = _o, d = _d;
    this.aim(o, d);
    this.muzzleAt(_mz).applyMatrix4(this.G);                   // дульный срез — отсюда рисуется трассер
    // ствол, просунутый сквозь стену, не стреляет: пуля остаётся в стене
    let blocked = false;
    if (this.vr) {
      _v2.copy(_mz).sub(head);
      const len = _v2.length();
      if (len > 1e-3) { _v2.divideScalar(len); blocked = world.raycast(head.x, head.y, head.z, _v2.x, _v2.y, _v2.z, len, 'solid', _ray).hit && _ray.t < len - 0.02; }
    }
    const one = this.oneHanded();
    // рукоять-упор: вторая рука на ней (на экране — всегда) гасит отдачу и собирает разброс
    const brace = attMod(g, 'grip') > 0 && (!this.vr || this.supported) ? ATTACH.foregrip.brace : null;
    if (brace) { st.kick *= brace.kick; st.spread *= brace.spread; }
    const spread = st.spread * (one ? O.spread : 1);
    if (one) {
      const j = O.jerk * st.kick;
      d.set(d.x + (Math.random() * 2 - 1) * j, d.y + Math.random() * j, d.z + (Math.random() * 2 - 1) * j).normalize();
    }
    if (blocked) fx.burst(_mz, 0x9a9a92, 5, 2, 0.5);
    else {
      const dmg = ammo.dmg * def.dmg * st.shot * chK;
      let got = this.bullet(o, d, spread, dmg, ammo, st);
      // «двойной удар»: вторая пуля с того же патрона
      if (Math.random() < st.double) got = this.bullet(o, d, spread * 1.5 + 0.004, dmg, ammo, st) || got;
      this.streak = got ? this.streak + 1 : 0;
    }
    // износ, нагар и подача следующего патрона
    const brokeNow = gunWear(g, st);
    if (brokeNow) this.game.hud.msg(`The ${brokeNow} is worn out — repair or replace it at the gun bench`, '#ff9a7a', 5);
    // обвес изнашивается с каждым выстрелом (штык — с ударом) и не чинится
    if (attWear(g, 'shot')) { this.game.hud.msg(`The ${ITEMS[g.att.id].name.toLowerCase()} is worn out — it cannot be repaired`, '#ff9a7a', 5); sfx.clink?.(); }
    if (Math.random() < st.jam && g.mag && g.mag.n > 0) {
      this.slideLock = 0.5;
      if (st.selfclear > 0) this.autoRack = 1;
      else this.game.hud.msg(this.vr ? 'Jam — rack the slide' : 'Jam — press R', '#ffb060', 2.4);
    } else if (!this.feed()) { this.slideLock = 1; this.magEmpty(); }

    // отдача: двуручное в одной руке задирает и водит всерьёз
    const k = st.kick * (one ? 1 : def.two ? O.twoHand : 0.22);
    if (one) {
      this.push += O.flip * st.kick * (0.8 + Math.random() * 0.4);
      this.sway = clamp(this.sway + (Math.random() * 2 - 1) * O.flipSway * st.kick, -0.5, 0.5);
    } else {
      this.climb = Math.min(0.6, this.climb + O.climb * k * (0.7 + Math.random() * 0.6));
      this.sway = clamp(this.sway + (Math.random() * 2 - 1) * O.sway * k, -0.4, 0.4);
    }
    this.kickV = 1;
    this.flashT = 0.05;
    this.flashRoll = Math.random() * 3.14;
    if (this.slideLock === 0) this.cycT = 0; else this.blink = 0;
    // видимая отдача: оружие бросает назад и вверх, чуть ведёт и кренит; на двух руках и у автомата — слабее
    const vk = Math.min(1.6, st.kick) * (one ? 1.3 : this.supported ? 0.6 : 1) * (def.auto ? REC.auto : 1);
    this.kick(1.6 * vk, 0.4 * vk, 5.8 * vk, (Math.random() - 0.5) * 3.2 * vk, (Math.random() - 0.5) * 4.2 * vk);
    sfx.shot(g.id, attMod(g, 'noise'));
    hooks.pulse('main', Math.min(1, 0.45 + st.kick * 0.3), 30 + st.kick * 25);
    if (this.supported) hooks.pulse('off', 0.3, 30);
    mobs.alert(o.x, o.y, o.z, GCFG.hear * st.noise);
    this.game.shotNoise?.(st.noise * st.alarm);
    // гильза; «гильзоулавливатель» иногда возвращает её в сумку
    this.spit(ITEMS[ammoId].case);
    if (Math.random() < st.brass) player.add(ammo.shell, 1);
    if (one && !this.toldOne) { this.toldOne = true; this.game.hud.msg('Steady it: grip the fore-end with your other hand', '#ffe14d'); }
    player.changed = true;
  }

  // Матрица оружия: рука × хват двумя руками × отдача.
  place(dt) {
    const def = this.def, O = GCFG.oneHand, vr = this.vr;
    const kv = this.kickV * this.kickV * (def.kick || 0) * 0.5;
    // экран, перезарядка: оружие не ныряет вниз, а поворачивается к игроку — сначала приёмником магазина
    // (pm: ствол вверх, рукоять к середине экрана), потом затвором (pr); сами позы плавно сменяют друг друга
    const pm = this.poseM, pr = this.poseR;
    const wob = this.oneHanded() ? O.wobble : 0, wt = performance.now() / 1000;
    _e.set(
      (vr ? this.climb : this.climb * 0.5) + kv * 0.12 + (1 - this.raise) * -0.9 + pm * 0.62 + pr * 0.12 + wob * (Math.sin(wt * 2.3) + 0.5 * Math.sin(wt * 5.7 + 1)),
      (vr ? this.sway : this.sway * 0.5) + pm * 0.25 + pr * 0.3 + wob * (Math.cos(wt * 1.7) + 0.5 * Math.sin(wt * 4.9)),
      -pm * 0.6 + pr * 0.45,
    );
    _q.setFromEuler(_e);
    _m.compose(_v.set(-pm * 0.08 - pr * 0.05, pm * 0.1 + pr * 0.04 - (1 - this.raise) * 0.2, kv * 0.035 + pm * 0.04), _q, _one);
    _m2.makeRotationFromQuaternion(this.pivot);
    this.G.copy(this.base).multiply(_m2).multiply(_m);
    // то, что видно: поверх — пружина отдачи и толчков
    const r = this.rec;
    _q.setFromEuler(_e.set(r[2], r[3], r[4]));
    _m.compose(_v.set(0, r[1], r[0]), _q, _one);
    this.V.copy(this.G).multiply(_m);
  }

  // Руки на оружии. Главная обхватывает рукоять, указательный палец лежит на спуске и жмёт его. Свободная (шлем)
  // берётся: за затвор — ложится на него сверху и едет вместе с ним, за цевьё — снизу, за магазин — вокруг него;
  // к месту хвата она переходит от контроллера плавно. На экране при перезарядке левая рука подаёт магазин и
  // оттягивает затвор. back — на сколько затвор сейчас оттянут.
  drawHands(lit, k, back) {
    const sh = this.shape, g = this.gun, V = this.V, vr = this.vr, T = GCFG.deskReload;
    const ps = vr && this.game.hooks.hand?.() === 'left' ? 1 : -1, os = -ps, oi = os > 0 ? 0 : 1;
    const now = performance.now() / 1000, dt = Math.min(0.05, now - this.offT);
    this.offT = now;
    const H = sh.hold;
    _m.makeRotationX(H[2]).setPosition(0, H[0], H[1]);
    _grip.f[0] = 0.45 + 0.22 * this.trigK;
    this.mainHand.draw(lit, gripAt(_m3, _m4.copy(V).multiply(_m), ps, 0.015), ps, _grip, k, vr ? 0.07 : 0.34);
    // куда свободной руке лечь и как сжаться
    const st = vr ? this.fh.state : 'none';
    let pose = null;
    const over = () => { _m.copy(OVER[oi]).setPosition(0, sh.rackAt[1], sh.rackAt[2] + back); gripAt(_m3, _m4.copy(V).multiply(_m), os, sh.rackR); return POSE.wrap; };
    const onMag = (M) => { gripAt(_m3, _m4.copy(M).multiply(_m.makeTranslation(0, -sh.magSize[1] * 0.62, 0)), os, sh.magSize[0] / 2); return POSE.mag; };
    if (st === 'rack') pose = over();
    else if (st === 'fore') {
      // цевьё берут где удобно, рукоять-упор — за неё саму
      const fo = this.fore() || sh.gripAt, slack = sh.fore ? 0.1 : 0;
      _m.copy(UNDER[oi]).setPosition(fo[0], fo[1], clamp(this.offL.z, fo[2] - slack, fo[2] + slack));
      gripAt(_m3, _m4.copy(V).multiply(_m), os, 0.026);
      pose = POSE.wrap;
    } else if (st === 'mag') pose = onMag(this.heldM);
    if (vr) {
      if (st !== this.offWas) {
        // взялась или перехватилась: от того места, где рука была, — к новому
        if (pose) { (this.offWas === 'none' && this.offCtl ? this.offCtl : this.offShown).decompose(this.offP, this.offQ, _hs); this.offBlend = 0; }
        this.offWas = st;
      }
      if (!pose) return;
      if (this.offBlend < 1) {
        this.offBlend = Math.min(1, this.offBlend + dt / 0.11);
        const u = this.offBlend * (2 - this.offBlend);
        _m3.decompose(_hp, _hq, _hs);
        this.offShown.compose(_hp.lerpVectors(this.offP, _hp, u), _hq.slerpQuaternions(this.offQ, _hq, u), _one);
      } else this.offShown.copy(_m3);
      this.offHand.draw(lit, this.offShown, os, pose, k);
      return;
    }
    // экран: рука приходит снизу, подаёт магазин, перехватывается на затвор, оттягивает его и уходит
    if (this.reloadT >= 0) {
      const u = clamp((this.reloadT - (T.in - T.rise)) / T.rise, 0, 1), q = 1 - u;
      if (!g.mag && this.deskMag && u > 0) {
        _m.makeRotationX(sh.magTilt).setPosition(sh.magAt[0] - 0.05 * q, sh.magAt[1] - Math.cos(sh.magTilt) * (sh.depth + 0.02 + 0.34 * q * q), sh.magAt[2] - Math.sin(sh.magTilt) * (sh.depth + 0.02 + 0.34 * q * q));
        pose = onMag(_m2.copy(V).multiply(_m));
      } else if (this.reloadStage === 2 && g.mag && this.insertT < 0.5 && !g.ch) pose = over();
    }
    if (!pose) { _m.copy(OVER[oi]).setPosition(-0.2, -0.45, 0.12); _m3.copy(V).multiply(_m); }
    _m3.decompose(_hp, _hq, _hs);
    if (!this.deskOn) { if (!pose) return; this.offP.copy(_hp).y -= 0.3; this.offQ.copy(_hq); this.deskOn = true; }
    const q = Math.min(1, dt * 15);
    this.offP.lerp(_hp, q); this.offQ.slerp(_hq, q);
    if (!pose && this.offP.distanceTo(_hp) < 0.04) { this.deskOn = false; return; }
    this.offHand.draw(lit, this.offShown.compose(this.offP, this.offQ, _one), os, pose || POSE.relax, k, 0.34);
  }

  // Гильзы и выпавшие магазины летят и пропадают; идёт каждый кадр, с оружием в руке или без.
  step(dt) {
    const cs = this.cases;
    for (let i = cs.length - 1; i >= 0; i--) {
      const c = cs[i];
      if ((c.t -= dt) <= 0) { cs.splice(i, 1); continue; }
      c.vy -= 9.8 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      c.a += c.w * dt;
    }
    const ds = this.drops;
    for (let i = ds.length - 1; i >= 0; i--) {
      const d = ds[i], e = d.M.elements;
      if ((d.t -= dt) <= 0) { ds.splice(i, 1); continue; }
      d.v.y -= 9.8 * dt;
      d.M.multiply(_m.makeRotationX(d.w * dt));
      e[12] += d.v.x * dt; e[13] += d.v.y * dt; e[14] += d.v.z * dt;
    }
  }
  drawFlying(lit, light) {
    this.lens.visible = false;                // окно коллиматора показывает draw(), когда оружие в руке
    for (const c of this.cases) {
      _m.makeRotationAxis(c.ax, c.a).setPosition(c.x, c.y, c.z);
      lit.box(_m.elements, 0, 0, 0, 0.009, 0.009, c.len, c.color, Math.max(0.35, light(c.x, c.y, c.z)));
    }
    for (const d of this.drops) {
      const e = d.M.elements, k = light(e[12], e[13], e[14]);
      lit.boxes(e, d.sh.magC, k);
      if (d.full) lit.boxes(e, d.sh.roundC, k);
    }
  }

  // Каждый кадр. ctl — ввод (см. main.js); active — игрок жив и меню закрыто; reloadKey — нажата R.
  update(dt, ctl, active, reloadKey) {
    const g = this.gun;
    if (!g) return;
    const def = this.def, sh = this.shape, game = this.game, vr = this.vr = ctl.vr;
    // рука с оружием
    this.offCtl = vr && ctl.off.on ? ctl.off.m : null;
    if (vr) this.base.copy(ctl.main.m);
    else { _m.makeTranslation(sh.desk[0], sh.desk[1], sh.desk[2]); this.base.copy(game.camera.matrixWorld).multiply(_m); }
    this.place(dt);
    if (vr && ctl.off.on && active) {
      this.hand(ctl.off.pos, ctl.off.use || ctl.off.alt, ctl.head, ctl.yaw || 0);
      this.place(dt);
    } else if (this.fh.state !== 'none') this.dropHeld(true);

    // хват руки с оружием сбрасывает только пустой магазин: оружие в шлеме привычно держат сжатой рукой, и
    // магазин с патронами от этого не выпадает — стрелять можно и с зажатым хватом. Магазин с патронами вынимает
    // вторая рука (hand)
    if (active && vr && ctl.main.altDown && !game.grab[0].on && g.mag) {
      if (g.mag.n > 0) game.tell('gripmag', 'The grip drops only an empty magazine. To take a loaded one out, pull it with your other hand', 5);
      else this.eject();
    }
    if (active && !vr && reloadKey) {
      // на экране R ещё и передёргивает затвор, когда этого достаточно
      this.reload();
    }
    this.trig = active && ctl.main.use;
    if (active && ctl.main.useDown) this.fresh = true;

    this.cool -= dt;
    // «самоочистка»: клин и осечку затвор снимает сам
    if (this.autoRack > 0 && (this.autoRack -= dt) <= 0 && !g.ch && g.mag && g.mag.n > 0 && this.fh.state !== 'rack') { this.rack(); this.blink = 1; }
    if (this.reloadT >= 0) this.stepReload(dt);
    this.raise = Math.min(1, this.raise + dt * 5);
    const fault = gunFault(g);
    if (this.trig && this.reloadT < 0 && this.raise > 0.6 && this.cool <= 0 && (def.auto || this.fresh)) {
      if (g.ch && !fault) this.fire(ctl.head);
      else if (this.fresh) {
        // пусто в патроннике: щелчок, а то, что нужно сделать, вспыхивает ярче
        this.dry = 1;
        this.cool = 0.15;
        game.sfx.dryFire();
        game.hooks.pulse('main', 0.2, 15);
        if (fault) game.hud.msg(`The ${fault} is worn out — repair or replace it at the gun bench`, '#ff9a7a', 4);
        else if (!vr) this.reload();
      }
      this.fresh = false;
    }
    if (!this.trig) this.fresh = false;

    // отдача сходит на нет; в одной руке двуручное опускается медленно
    const O = GCFG.oneHand, one = this.oneHanded();
    const rec = Math.exp(-dt * (one ? O.flipRecover : O.recover * (this.trig ? 1 : 2.2)) * mod(g.parts.spring, 'settle'));
    const mv = this.push * (1 - Math.exp(-dt * 26));
    this.push -= mv;
    this.climb = Math.min(one ? O.flipMax : Math.max(0.6, this.climb), this.climb + mv);
    this.climb *= rec;
    this.sway *= rec;
    this.kickV = Math.max(0, this.kickV - dt * 10);
    if (this.flashT > 0) this.flashT -= dt;
    // видимая отдача: пружина с затуханием (мелкими шагами, чтобы не разносило на редких кадрах)
    for (let n = Math.max(1, Math.ceil(dt / 0.009)), h = dt / n, j = 0; j < n; j++) {
      const r = this.rec, v = this.recV;
      for (let i = 0; i < 5; i++) { v[i] += (-REC.k * r[i] - REC.c * v[i]) * h; r[i] += v[i] * h; }
    }
    // отпущенный затвор летит вперёд с разгоном и встаёт с толчком
    if (this.fh.state !== 'rack' && !this.pulling) {
      if (this.slideOff > 0) {
        this.slideV += 30 * dt;
        this.slideOff = Math.max(0, this.slideOff - (0.25 + this.slideV) * dt);
        if (this.slideOff === 0) { this.kick(-0.45, 0, -0.9, 0, 0); this.slideV = 0; }
      } else this.slideV = 0;
    } else this.slideV = 0;
    // ход затвора после выстрела: быстро назад, медленнее вперёд — всё укладывается до следующего выстрела
    if (this.cycT >= 0) {
      this.cycT += dt;
      const u = this.cycT / Math.min(0.13, def.rate * 0.8);
      this.blink = u >= 1 ? 0 : u < 0.28 ? u / 0.28 : 1 - (u - 0.28) / 0.72;
      if (u >= 1) this.cycT = -1;
    } else this.blink = Math.max(0, this.blink - dt * 9);
    // магазин входит в приёмник и защёлкивается — оружие вздрагивает
    if (this.insertT > 0 && (this.insertT = Math.max(0, this.insertT - dt * 7)) === 0) this.kick(0, 0.5, -1.1, 0, 0.5);
    this.grabT = Math.min(1, this.grabT + dt * 9);
    {
      // позы перезарядки на экране: магазин — пока его меняют и он защёлкивается, затвор — пока его взводят
      const R = GCFG.deskReload, on = !vr && this.reloadT >= 0, magPose = on && (this.reloadStage < 2 || this.insertT > 0);
      const rackPose = on && !magPose && this.reloadT < R.rack + 0.1, q = Math.min(1, dt * 11);
      this.poseM += ((magPose ? 1 : 0) - this.poseM) * q;
      this.poseR += ((rackPose ? 1 : 0) - this.poseR) * q;
    }
    this.trigK += ((this.trig ? 1 : 0) - this.trigK) * Math.min(1, dt * 30);
    this.hamK += ((g.ch ? 1 : 0) - this.hamK) * Math.min(1, dt * 22);
    this.dry = Math.max(0, this.dry - dt * 2.5);
    this.place(dt);
  }

  // Рисует оружие, магазин, подсказки и точку прицела в пачки коробок. k — освещённость.
  draw(lit, glow, k, active) {
    const g = this.gun;
    if (!g) return;
    const sh = this.shape, G = this.V, t = performance.now() / 1000, T = GCFG.deskReload;
    lit.boxes(G.elements, sh.bodyC, k);
    // полоска грейда рамки
    const s = sh.stripe;
    lit.box(G.elements, s[0], s[1], s[2], s[3], s[4], s[5], GRADES[g.parts.frame.g].hex, Math.max(k, 0.5));
    // затвор: оттянут рукой, стоит на задержке или ходит после выстрела
    const back = Math.min(sh.rackTravel, Math.max(this.slideOff, this.slideLock * sh.rackTravel * (sh.slideLocks ? 1 : 0), this.blink * sh.rackTravel));
    _m.makeTranslation(0, 0, back);
    _m2.copy(G).multiply(_m);
    lit.boxes(_m2.elements, sh.slideC, k);
    // обвес: прицел на крышке (у пистолета — на затворе и ходит с ним), лазер под стволом, устройство на срезе
    const att = sh.attC[g.att?.id] ? g.att.id : null, reflex = att === 'sight_reflex', onSlide = reflex && sh.opt.slide;
    if (att) lit.boxes((onSlide ? _m2 : G).elements, sh.attC[att], k);
    if (reflex) {
      const o = sh.opt, L = this.lens;
      _m.makeTranslation(o.at[0], o.at[1] + o.rise + LENS.h / 2, o.at[2] + LENS.z + (onSlide ? back : 0));
      L.matrix.copy(G).multiply(_m);
      L.matrixWorld.copy(L.matrix);
      L.visible = true;
    }
    // затвор в окне выброса уходит назад вместе с рукояткой; в открытом окне виден патрон
    const P = sh.port;
    if (P) {
      const open = Math.min(P.len, back * (P.len / sh.rackTravel)), rest = P.len - open;
      if (rest > 0.003) lit.box(G.elements, P.x, P.y, P.z + open + rest / 2, 0.002, P.h, rest, 0xa8adb8, k);
      if (open > P.len * 0.45 && g.mag && g.mag.n > 0) lit.box(G.elements, P.x - 0.0004, P.y - 0.002, P.z + 0.024, 0.002, 0.008, 0.036, BRASS, k);
    }
    // спуск и курок
    const tr = sh.trigger;
    _m.makeRotationX(-tr.swing * this.trigK).setPosition(tr.at[0], tr.at[1], tr.at[2]);
    lit.boxes(_m2.copy(G).multiply(_m).elements, sh.trigC, k);
    if (sh.hammer) {
      const hm = sh.hammer, cock = Math.max(this.hamK, Math.min(1, back / (sh.rackTravel * 0.5)));
      _m.makeRotationX(hm.cock * cock).setPosition(hm.at[0], hm.at[1], hm.at[2]);
      lit.boxes(_m2.copy(G).multiply(_m).elements, sh.hamC, k);
    }
    // магазин и «призрак» магазина, въезжающий в приёмник
    const tilt = sh.magTilt, [sx, sy, sz] = sh.magSize;
    const magAt = (off, side = 0) => {
      _m.makeRotationX(tilt).setPosition(sh.magAt[0] + side, sh.magAt[1] - Math.cos(tilt) * off, sh.magAt[2] - Math.sin(tilt) * off);
      return _m2.copy(G).multiply(_m);
    };
    if (g.mag) {
      // только что вставленный магазин доезжает до упора: путь — насколько он сидит в приёмнике
      magAt(this.insertT * this.insertT * (sh.depth + 0.02));
      const empty = !(g.mag.n > 0) && !g.ch;
      if (empty) glow.put(_m2.elements, 0, -sy / 2, 0, sx * 1.02, sy * 1.02, sz * 1.02, 1, 0.13, 0.06, 0.5 + 0.3 * Math.sin(t * 8) + this.dry * 0.5);
      else { lit.boxes(_m2.elements, sh.magC, k); if (g.mag.n > 0 && this.insertT > 0.2) lit.boxes(_m2.elements, sh.roundC, k); }
    } else if (!this.vr && this.deskMag && this.reloadT >= 0) {
      // экран: новый магазин поднимается к приёмнику снизу
      const u = clamp((this.reloadT - (T.in - T.rise)) / T.rise, 0, 1), q = 1 - u;
      if (u > 0) { magAt(sh.depth + 0.02 + 0.34 * q * q, -0.05 * q); lit.boxes(_m2.elements, sh.magC, k); lit.boxes(_m2.elements, sh.roundC, k); }
    } else if (active) {
      const ph = (t * 1.4) % 1;
      magAt(sh.depth + 0.1 * (1 - ph));
      glow.put(_m2.elements, 0, -sy / 2, 0, sx * 1.06, sy * 1.06, sz * 1.06, 0.25, 1, 0.69, 0.25 + 0.5 * ph + this.dry * 0.3);
    }
    // рукоятка взвода горит красным, пока патронник пуст, а в магазине есть патроны
    if (active && this.reloadT < 0 && !g.ch && g.mag && g.mag.n > 0) {
      const r = sh.rackBox, q = 1 + this.dry * 0.5;
      glow.put(G.elements, sh.rackAt[0], sh.rackAt[1], sh.rackAt[2] + back, r[0] * 1.25 * q, r[1] * 1.25 * q, r[2] * 1.15 * q, 1, 0.16, 0.12, 0.6 + 0.3 * Math.sin(t * 9) + this.dry * 0.4);
    }
    // вспышка: ядро и две скрещённые пластины, каждый выстрел повёрнутые по-своему
    if (this.flashT > 0) {
      const f = (0.05 + Math.random() * 0.03) * (sh.flash || 1) * (ATT_FLASH[att] || 1);
      this.muzzleAt(_v);
      _m.makeRotationZ(this.flashRoll).setPosition(_v.x, _v.y, _v.z);
      _m2.copy(G).multiply(_m);
      glow.put(_m2.elements, 0, 0, -f * 1.1, f, f, f * 2.2, 1, 0.88, 0.54, 1.6);
      glow.put(_m2.elements, 0, 0, -f * 0.9, f * 2.8, f * 0.3, f * 1.5, 1, 0.74, 0.34, 1.3);
      glow.put(_m2.elements, 0, 0, -f * 0.9, f * 0.3, f * 2.8, f * 1.5, 1, 0.74, 0.34, 1.3);
    }
    this.drawHands(lit, k, back);
    // магазин в свободной руке
    if (this.fh.state === 'mag') { lit.boxes(this.heldM.elements, sh.magC, k); if (this.fh.mag?.n > 0) lit.boxes(this.heldM.elements, sh.roundC, k); }
    // Куда ляжет пуля, считают только прицелы: без них целятся по мушке и целику. Лазер (обвес или свойство
    // рамки) кладёт на это место точку — её видно из любого хвата, и она голубеет на силовой ячейке и желтеет на
    // остальных модулях. Коллиматору то же место нужно, чтобы поставить на него точку в своём окне.
    const laser = this.vr && active && gunLaser(g), live = !!attOf(g), scan = active && live && att === 'analyzer';
    if (reflex) this.lens.material.uniforms.on.value = live ? 1 : 0;       // изношенный коллиматор — пустое стекло
    this.scan = null;
    if (laser || (reflex && live) || scan) {
      this.aim(_o, _d);
      const { world, mobs } = this.game;
      let dist = 60;
      if (world.raycast(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, 60, 'solid', _ray).hit) dist = _ray.t;
      const hit = mobs.hitRay(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, dist);
      if (hit) dist = hit.t;
      if (reflex) this.lens.material.uniforms.aim.value.copy(_o).addScaledVector(_d, dist);
      if (scan && hit) { const sc = this.scanHit; sc.m = hit.m; sc.mod = hit.mod; this.scan = sc; }       // hitRay отдаёт общий объект: копия
      if (laser) {
        const sz2 = Math.max(0.008, dist * 0.004), c = rgbOf(!hit?.mod ? 0xff3030 : hit.mod.def.kind === 'cell' ? 0x40d8ff : 0xffd24a);
        _m.makeTranslation(_o.x + _d.x * (dist - 0.02), _o.y + _d.y * (dist - 0.02), _o.z + _d.z * (dist - 0.02));
        glow.put(_m.elements, 0, 0, 0, sz2, sz2, sz2, c[0], c[1], c[2], 1.5);
        // глазок лазера под стволом светится
        const r = sh.rail;
        glow.put(G.elements, r[0], r[1] - 0.009, r[2] - 0.028, 0.006, 0.006, 0.003, 1, 0.2, 0.14, 1.4);
      }
    }
  }
}

