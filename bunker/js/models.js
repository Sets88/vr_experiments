import * as THREE from 'three';
import { compile } from '../../engine/js/batch.js';
import { WEAPONS, ITEMS, KEY_COLORS } from './config.js';

// Модели врагов и вещей: наборы коробок по частям тела и поза, которая каждый кадр расставляет эти части.
// Модель смотрит вдоль своего +Z (курс yaw = atan2(dx, dz)), левая рука — в +X, правая — в −X.
// Высота человека при scale = 1 — около 1.8 м.

const SKIN = 0xd9a47c, BOOT = 0x15140f, DARK = 0x16181c, STEEL = 0x30343c, WOOD = 0x6b4526;
const HIP = 0.9, NECK = 0.66, SHOULDER = 0.58;

// Оружие в правой руке. Координаты — в системе руки: −Y — вдоль руки к кисти и дальше (туда смотрит ствол),
// +Z — «верх» оружия, когда рука вытянута вперёд.
const NPC_GUNS = {
  pistol: [[0, -0.74, 0.06, 0.04, 0.2, 0.05, DARK]],
  rifle: [[0, -0.74, 0.05, 0.05, 0.5, 0.07, STEEL], [0, -0.42, 0.04, 0.045, 0.18, 0.06, WOOD], [0, -1.08, 0.06, 0.025, 0.22, 0.025, DARK], [0, -0.72, -0.04, 0.03, 0.06, 0.14, DARK]],
  shotgun: [[0, -0.8, 0.05, 0.05, 0.62, 0.06, DARK], [0, -0.9, 0.0, 0.056, 0.16, 0.05, WOOD]],
  mg: [[0, -0.78, 0.05, 0.08, 0.6, 0.1, 0x3d4a2e], [0, -1.2, 0.06, 0.035, 0.3, 0.035, DARK], [0, -0.7, -0.07, 0.1, 0.13, 0.1, 0x39452b]],
  launcher: [[0, -0.76, 0.07, 0.1, 0.62, 0.1, 0x3d4a2e], [0, -1.08, 0.07, 0.12, 0.04, 0.12, DARK]],
  plasma: [[0, -0.76, 0.05, 0.07, 0.5, 0.09, 0x3b4252], [0, -1.04, 0.05, 0.04, 0.1, 0.04, 0x1d2230]],
  sniper: [[0, -0.9, 0.05, 0.04, 0.9, 0.05, DARK], [0, -0.7, 0.11, 0.035, 0.22, 0.04, STEEL], [0, -0.44, 0.03, 0.045, 0.16, 0.07, WOOD]],
  baton: [[0, -0.9, 0, 0.045, 0.56, 0.045, DARK]],
};
const NPC_GUN_GLOW = { plasma: [[0, -0.76, 0.1, 0.075, 0.3, 0.012, 0x35e0ff]] };

// Человек по описанию look (см. MOBS в config.js).
export function humanRig(look) {
  const b = look.bulk || 1, U = look.uniform, P = look.pants, H = look.headColor ?? U;
  const torso = [
    [0, 0.33, 0, 0.44 * b, 0.6, 0.26 * b, U],
    [0, 0.03, 0, 0.46 * b, 0.08, 0.28 * b, DARK],
    [0, 0.5, 0.135 * b, 0.3 * b, 0.16, 0.02, P],     // нагрудная пластина
  ];
  if (look.pack) torso.push([0, 0.36, -0.2 * b, 0.3, 0.36, 0.14, look.pack]);
  const head = [[0, 0.12, 0, 0.24, 0.24, 0.24, SKIN]];
  const headGlow = [];
  if (look.head === 'cap') head.push([0, 0.255, 0, 0.26, 0.06, 0.26, H], [0, 0.235, 0.17, 0.24, 0.02, 0.1, H]);
  else if (look.head === 'helmet') head.push([0, 0.21, 0, 0.3, 0.14, 0.3, H], [0, 0.13, -0.14, 0.3, 0.12, 0.03, H]);
  else if (look.head === 'hood') head.push([0, 0.255, -0.01, 0.29, 0.06, 0.29, H], [0, 0.1, -0.135, 0.29, 0.3, 0.035, H], [0.135, 0.1, 0, 0.03, 0.3, 0.26, H], [-0.135, 0.1, 0, 0.03, 0.3, 0.26, H]);
  else if (look.head === 'visor') head.push([0, 0.2, 0, 0.3, 0.16, 0.3, H], [0, 0.05, -0.02, 0.28, 0.14, 0.26, H]);
  if (look.head === 'visor') headGlow.push([0, 0.14, 0.125, 0.2, 0.05, 0.02, look.lens]);
  else {
    head.push([0.055, 0.14, 0.121, 0.045, 0.03, 0.01, DARK], [-0.055, 0.14, 0.121, 0.045, 0.03, 0.01, DARK]);
    if (look.lens) headGlow.push([-0.055, 0.14, 0.14, 0.06, 0.05, 0.05, look.lens]);
  }
  const arm = [[0, -0.3, 0, 0.12 * b, 0.62, 0.12 * b, U], [0, -0.63, 0, 0.1, 0.1, 0.1, SKIN]];
  const leg = [[0, -0.45, 0, 0.16 * b, 0.9, 0.18 * b, P], [0, -0.86, 0.03, 0.17 * b, 0.1, 0.26, BOOT]];
  return {
    kind: 'human', scale: look.scale || 1, bulk: b,
    shoulder: 0.22 * b + 0.07,
    torso: compile(torso), head: compile(head), headGlow: compile(headGlow),
    arm: compile(arm), leg: compile(leg),
    gun: compile(NPC_GUNS[look.weapon] || []), gunGlow: compile(NPC_GUN_GLOW[look.weapon] || []),
    twoHand: !['pistol', 'baton'].includes(look.weapon),
    // для попаданий: радиус тела, высота, центр и радиус головы (при scale = 1)
    bodyR: 0.3 * b, top: 1.5, headY: 1.68, headR: 0.17,
  };
}

export function dogRig(look) {
  const F = look.fur, D = look.dark;
  return {
    kind: 'dog', scale: look.scale || 1, bulk: 1,
    body: compile([[0, 0.52, 0, 0.3, 0.3, 0.8, F], [0, 0.64, 0.1, 0.24, 0.1, 0.5, D]]),
    head: compile([[0, 0.05, 0.12, 0.24, 0.24, 0.26, F], [0, 0, 0.3, 0.13, 0.12, 0.16, D], [0.08, 0.2, 0.05, 0.06, 0.1, 0.05, D], [-0.08, 0.2, 0.05, 0.06, 0.1, 0.05, D]]),
    headGlow: compile([[0.06, 0.1, 0.255, 0.04, 0.03, 0.01, 0xff5030], [-0.06, 0.1, 0.255, 0.04, 0.03, 0.01, 0xff5030]]),
    leg: compile([[0, -0.19, 0, 0.09, 0.38, 0.09, D]]),
    tail: compile([[0, 0.08, -0.1, 0.06, 0.06, 0.26, D]]),
    bodyR: 0.4, top: 0.85, headY: 0.66, headR: 0.2, headZ: 0.5,
  };
}

const _root = new THREE.Matrix4(), _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _p = new THREE.Matrix4();
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const WHITE = [1, 1, 1];

// out = parent · T(x, y, z) · R(rx, ry, rz)
function joint(out, parent, x, y, z, rx = 0, ry = 0, rz = 0) {
  _m.makeRotationFromEuler(_e.set(rx, ry, rz, 'YXZ'));
  _m.elements[12] = x; _m.elements[13] = y; _m.elements[14] = z;
  return out.multiplyMatrices(parent, _m);
}

// Поза p: x, y, z, yaw; walk — фаза шага, move — идёт ли (0..1); aim — оружие поднято (0..1), pitch — наклон
// прицела; recoil, swing (замах 0..1), flinch — вздрогнул от попадания; dead — упал (0..1), fall — куда (±1);
// flash — вспышка «попали» (0..1).
export function drawHuman(lit, glow, rig, p) {
  const s = rig.scale, k = p.k, mix = p.flash * 0.7;
  const fall = p.dead * p.dead * (3 - 2 * p.dead) * p.fall * (Math.PI / 2);
  _root.compose(_v.set(p.x, p.y + Math.abs(Math.sin(fall)) * 0.14 * s, p.z), _q.setFromEuler(_e.set(-fall, p.yaw, 0, 'YXZ')), _s.set(s, s, s));
  const sw = Math.sin(p.walk) * 0.65 * p.move;
  const live = 1 - p.dead;

  joint(_t, _root, 0, HIP, 0, (-p.flinch * 0.3 + p.aim * 0.06) * live, 0, 0);
  lit.boxes(_t.elements, rig.torso, k, WHITE, mix);

  joint(_p, _t, 0, NECK, 0, (-p.pitch * 0.6 - p.flinch * 0.3) * live, 0, p.dead * 0.3);
  lit.boxes(_p.elements, rig.head, k, WHITE, mix);
  if (rig.headGlow.length && live > 0.5) glow.boxes(_p.elements, rig.headGlow);

  // правая рука с оружием: опущена, поднята в прицел или в замахе
  const aimR = -Math.PI / 2 - p.pitch + p.recoil * 0.22;
  let rx = -sw * 0.6 + (aimR + sw * 0.6) * p.aim;
  if (p.swing > 0) rx = -2.7 + 2.3 * Math.max(0, (p.swing - 0.55) / 0.45);
  joint(_p, _t, -rig.shoulder, SHOULDER, 0, rx * live - p.dead * 0.5, 0, -p.dead * 0.7);
  lit.boxes(_p.elements, rig.arm, k, WHITE, mix);
  if (rig.gun.length) lit.boxes(_p.elements, rig.gun, k);
  if (rig.gunGlow.length) glow.boxes(_p.elements, rig.gunGlow);

  // левая: поддерживает длинное оружие или качается при ходьбе
  const two = rig.twoHand ? p.aim : 0;
  joint(_p, _t, rig.shoulder, SHOULDER, 0, (sw * 0.6 + (-1.25 - sw * 0.6) * two) * live - p.dead * 0.4, 0, -0.5 * two * live + p.dead * 0.8);
  lit.boxes(_p.elements, rig.arm, k, WHITE, mix);

  joint(_p, _root, 0.1 * rig.bulk, HIP, 0, sw * live, 0, p.dead * 0.25);
  lit.boxes(_p.elements, rig.leg, k, WHITE, mix);
  joint(_p, _root, -0.1 * rig.bulk, HIP, 0, -sw * live, 0, -p.dead * 0.15);
  lit.boxes(_p.elements, rig.leg, k, WHITE, mix);
}

export function drawDog(lit, glow, rig, p) {
  const s = rig.scale, mix = p.flash * 0.7;
  const roll = p.dead * p.dead * (3 - 2 * p.dead) * p.fall * (Math.PI / 2);
  // бег — прыжками: тело покачивается, передние и задние лапы работают в противофазе
  const run = Math.sin(p.walk) * p.move, live = 1 - p.dead;
  const lunge = p.swing > 0 ? Math.sin(Math.min(1, p.swing) * Math.PI) : 0;
  _root.compose(
    _v.set(p.x, p.y + Math.abs(run) * 0.06 * live + lunge * 0.25 - p.dead * 0.3 * s, p.z),
    _q.setFromEuler(_e.set(-lunge * 0.35 + run * 0.08 * live, p.yaw, roll, 'YXZ')), _s.set(s, s, s),
  );
  const k = p.k;
  lit.boxes(_root.elements, rig.body, k, WHITE, mix);
  joint(_p, _root, 0, 0.6, 0.42, (-0.2 - lunge * 0.5 - p.flinch * 0.4) * live, 0, 0);
  lit.boxes(_p.elements, rig.head, k, WHITE, mix);
  if (live > 0.5) glow.boxes(_p.elements, rig.headGlow);
  const a = run * 0.9 * live;
  for (let i = 0; i < 4; i++) {
    const front = i < 2, side = i & 1 ? -1 : 1;
    joint(_p, _root, 0.11 * side, 0.38, front ? 0.3 : -0.3, (front ? a : -a) + p.dead * 0.4 * side, 0, 0);
    lit.boxes(_p.elements, rig.leg, k, WHITE, mix);
  }
  joint(_p, _root, 0, 0.6, -0.4, 0.5 * live, Math.sin(p.walk * 2) * 0.3 * live, 0);
  lit.boxes(_p.elements, rig.tail, k, WHITE, mix);
}

// ------------------------------------------------------------------ вещи

const itemModels = new Map();

// Аптечка: коробка с красным крестом, размер по объёму лечения.
function medkit(s, color) {
  const h = s * 0.62, c = 0xe02020;
  return [
    [0, 0, 0, s, h, s * 0.8, color],
    [0, h / 2 + 0.004, 0, s * 0.56, 0.008, s * 0.17, c], [0, h / 2 + 0.004, 0, s * 0.17, 0.008, s * 0.56, c],
    [0, 0, s * 0.4 + 0.004, s * 0.5, h * 0.24, 0.008, c], [0, 0, s * 0.4 + 0.004, s * 0.16, h * 0.74, 0.008, c],
    [0, 0, -s * 0.4 - 0.004, s * 0.5, h * 0.24, 0.008, c], [0, 0, -s * 0.4 - 0.004, s * 0.16, h * 0.74, 0.008, c],
  ];
}

function armorModel(amount, color) {
  if (amount <= 5) return [[0, 0, 0, 0.13, 0.16, 0.04, color], [0, 0.03, 0.022, 0.07, 0.07, 0.01, 0xdfe8ff]];   // пластина
  const s = amount >= 100 ? 1.25 : amount >= 50 ? 1.1 : 0.95;
  return [
    [0, 0, 0, 0.34 * s, 0.4 * s, 0.17 * s, color],
    [0.12 * s, 0.24 * s, 0, 0.08 * s, 0.1 * s, 0.15 * s, color], [-0.12 * s, 0.24 * s, 0, 0.08 * s, 0.1 * s, 0.15 * s, color],
    [0, 0.04 * s, 0.09 * s, 0.24 * s, 0.2 * s, 0.01, 0xdfe8ff],
    [0, -0.17 * s, 0, 0.36 * s, 0.05 * s, 0.19 * s, 0x1c2030],
  ];
}

// Модель вещи type: { lit, glow, y — высота над полом, spin — вращается ли }.
export function itemModel(type) {
  let m = itemModels.get(type);
  if (m) return m;
  let lit = [], glow = [], y = 0.32, spin = true;
  if (type.startsWith('w:')) {
    // оружие — то же, что в руке у игрока, только крупнее; наклон рукояти не передаётся
    const w = WEAPONS[type.slice(2)];
    const k = 1.25;
    lit = [...w.model, ...(w.slide || [])].map((b) => [b[0] * k, b[1] * k, (b[2] + 0.15) * k, b[3] * k, b[4] * k, b[5] * k, b[6]]);
    const [mx, my, mz] = w.magAt, [sx, sy, sz] = w.magSize;
    lit.push([mx * k, (my - sy / 2) * k, (mz + 0.15) * k, sx * k, sy * k, sz * k, w.magColor]);
    if (w.glow) glow = [[0, 0.07 * k, 0, 0.02, 0.02, 0.3, w.glow]];
    y = 0.7;
  } else if (type.startsWith('key:')) {
    const c = KEY_COLORS[type.slice(4)];
    glow = [[0, 0, 0, 0.24, 0.15, 0.02, c]];
    lit = [[0.06, 0.03, 0.012, 0.07, 0.05, 0.006, 0x101010], [-0.05, -0.04, 0.012, 0.1, 0.02, 0.006, 0xf0f0f0], [0, 0, -0.012, 0.2, 0.03, 0.006, 0x101010]];
    y = 0.95;
  } else {
    const it = ITEMS[type];
    if (it.heal) {
      lit = medkit(it.size, it.color);
      y = 0.18 + it.size * 0.4;
    } else if (it.armor) {
      lit = armorModel(it.armor, it.color);
      y = it.armor <= 5 ? 0.25 : 0.5;
    } else {
      // патроны: коробка с тёмной крышкой и рядком гильз
      const s = it.ammo > 8 ? 1.7 : 1;
      lit = [[0, 0, 0, 0.15 * s, 0.08 * s, 0.1 * s, 0x4a5a34], [0, 0.045 * s, 0, 0.16 * s, 0.02 * s, 0.11 * s, 0x2a331c]];
      for (let i = -2; i <= 2; i++) lit.push([i * 0.025 * s, 0.065 * s, 0, 0.014 * s, 0.03 * s, 0.014 * s, it.color]);
      y = 0.16;
    }
  }
  itemModels.set(type, m = { lit: compile(lit), glow: compile(glow), y, spin });
  return m;
}

// Вещь в точке (x, z), повёрнутая на angle; bob — покачивание по высоте.
export function drawItem(lit, glow, model, x, z, angle, bob, k = 1) {
  joint(_p, _root.identity(), x, model.y + bob, z, 0, angle, 0);
  lit.boxes(_p.elements, model.lit, k);
  if (model.glow.length) glow.boxes(_p.elements, model.glow);
}
