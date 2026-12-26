import { buildMachine, MACHINES, STEEL_D, GUN, HAZ, BURNT, CELL } from '../../engine/js/machine.js';
import { joint, shift } from '../../engine/js/joint.js';
import { rgbOf } from '../../engine/js/batch.js';
import { behind } from '../../engine/js/util.js';

// Машины на экране: модели из engine/js/machine.js (те же, что во Frontier) и камера-наблюдатель. Движение на
// вид — шаг ног, наклон корпуса, поворот оптики, отдача ствола, падение убитой — на бой не влияет: его считает
// robots.js.

// Та же модель в других цветах: числа-цвета описания меняются по таблице (машины района 1 — тёмная броня).
function recolor(def, map) {
  const walk = (v) => (Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : typeof v === 'number' && map.has(v) ? map.get(v) : v);
  return walk(def);
}
// Охотник — ползун крупнее и темнее, и у него два модуля, как у охотника Frontier: оптика — сенсорный блок на
// голове, ячейка — пластина на спине (середины совпадают с mods.at в robots.js).
const HUNTER = { ...MACHINES.crawler, mods: {
  optics: { boxes: [[0, 0.51, -0.4, 0.22, 0.14, 0.18, STEEL_D]], glow: [[-0.055, 0.52, -0.495, 0.06, 0.04, 0.01, 0xffb020], [0.055, 0.52, -0.495, 0.06, 0.04, 0.01, 0xffb020]],
    deco: [[0, 0.59, -0.38, 0.16, 0.02, 0.14, GUN], ...[-1, 1].map((k) => [k * 0.09, 0.6, -0.33, 0.025, 0.06, 0.04, GUN])], stump: [[0, 0.45, -0.4, 0.12, 0.03, 0.1, BURNT]] },
  cell: { boxes: [[0, 0.555, 0.22, 0.2, 0.09, 0.3, HAZ]], glow: [[0, 0.605, 0.22, 0.07, 0.02, 0.24, CELL]],
    deco: [...[-1, 1].map((k) => [k * 0.105, 0.55, 0.22, 0.02, 0.08, 0.09, GUN])], stump: [[0, 0.52, 0.22, 0.14, 0.02, 0.2, BURNT]] },
} };
const C = { RUST: 0x8a5a3c, RUST_D: 0x6a4430, STEEL: 0x5c6670, HAZ: 0xd0a030, HAZ_D: 0xa87c20, LIGHT: 0x8a949e };
const MODELS = {
  warden: buildMachine(recolor(MACHINES.sentry, new Map([[C.STEEL, 0x2f3742], [STEEL_D, 0x1d232b], [C.LIGHT, 0x4a5562], [C.HAZ, 0xb8372f], [C.HAZ_D, 0x8a2a24]]))),
  guard: buildMachine(recolor(MACHINES.sentry, new Map([[C.STEEL, 0xcfd6dd], [STEEL_D, 0x2f4f8a], [C.LIGHT, 0xe6ebf0], [C.HAZ, 0x2f4f8a], [C.HAZ_D, 0x243d6b]]))),
  hunter: buildMachine(recolor(HUNTER, new Map([[C.RUST, 0x2b3038], [C.RUST_D, 0x1a1d22], [C.STEEL, 0x3a424c], [C.HAZ, 0xb8372f], [C.HAZ_D, 0x8a2a24]]))),
  crawler: buildMachine(MACHINES.crawler), drone: buildMachine(MACHINES.scav), sentry: buildMachine(MACHINES.sentry),
  // наблюдатель: камера на кронштейне; объектив светится
  // стадия 6. Деловой район — тёмная сталь с голубым; промзона — ржавчина с оранжевым; директора — белое с золотом
  // и чёрное с оранжевым (те же модели, что у часового и ползуна, только крупнее — r.d.scale).
  enforcer: buildMachine(recolor(MACHINES.sentry, new Map([[C.STEEL, 0x3a4a5a], [STEEL_D, 0x1a222b], [C.LIGHT, 0x8fb4cc], [C.HAZ, 0x3f9fd8], [C.HAZ_D, 0x2a6f9a]]))),
  hulk: buildMachine(recolor(MACHINES.sentry, new Map([[C.STEEL, 0x6a5a48], [STEEL_D, 0x2e2a26], [C.LIGHT, 0x8a7a62], [C.HAZ, 0xe07a20], [C.HAZ_D, 0xa85a18]]))),
  tick: buildMachine(recolor(MACHINES.crawler, new Map([[C.RUST, 0x3a3f44], [C.RUST_D, 0x23262a], [C.STEEL, 0x5a5f66], [C.HAZ, 0xe0b25a], [C.HAZ_D, 0xb08a3a]]))),
  director2: buildMachine(recolor(MACHINES.sentry, new Map([[C.STEEL, 0xe6ebf0], [STEEL_D, 0x9aa4b0], [C.LIGHT, 0xffffff], [C.HAZ, 0xc9a23a], [C.HAZ_D, 0x8f7226]]))),
  director3: buildMachine(recolor(MACHINES.sentry, new Map([[C.STEEL, 0x2b2d31], [STEEL_D, 0x141517], [C.LIGHT, 0x4a4f54], [C.HAZ, 0xd96a2a], [C.HAZ_D, 0xa84a1a]]))),
  // стадия 7, центр: чёрный металл с фиолетовым; директор центра — чёрное с розовым; ядро Узла — столб с
  // кольцами и светящейся сердцевиной
  sentinel: buildMachine(recolor(MACHINES.sentry, new Map([[C.STEEL, 0x2b2a33], [STEEL_D, 0x15141a], [C.LIGHT, 0x4a4755], [C.HAZ, 0x9a6aff], [C.HAZ_D, 0x6a44c0]]))),
  lancer: buildMachine(recolor(HUNTER, new Map([[C.RUST, 0x23222a], [C.RUST_D, 0x15141a], [C.STEEL, 0x3a3842], [C.HAZ, 0x9a6aff], [C.HAZ_D, 0x6a44c0]]))),
  director4: buildMachine(recolor(MACHINES.sentry, new Map([[C.STEEL, 0x1c1b22], [STEEL_D, 0x0e0d12], [C.LIGHT, 0x3a3842], [C.HAZ, 0xff4adf], [C.HAZ_D, 0xb02a9a]]))),
  core: buildMachine({ body: [[0, 0.06, 0, 0.9, 0.12, 0.9, 0x23222a], [0, 1.86, 0, 0.8, 0.1, 0.8, 0x23222a], ...[0.2, 0.62, 1.04, 1.46].map((y) => [0, y, 0, 0.62, 0.06, 0.62, 0x3a3842]),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => [sx * 0.33, 0.96, sz * 0.33, 0.07, 1.7, 0.07, 0x15141a]))],
    deco: [], eyes: [[0, 0.96, 0, 0.36, 1.66, 0.36, 0xd070ff]] }),
  // стрелок на крыше: винтовка на треноге, красный объектив прицела
  marksman: buildMachine({ body: [[0, 0, -0.06, 0.16, 0.13, 0.42, STEEL_D], [0, 0.015, -0.32, 0.045, 0.045, 0.24, GUN], [0, 0.1, -0.08, 0.07, 0.07, 0.24, GUN], [0, -0.02, 0.2, 0.1, 0.1, 0.12, 0x2f3540]],
    deco: [], eyes: [[0, 0.1, -0.205, 0.05, 0.05, 0.01, 0xff3020]] }),
  watcher: buildMachine({ body: [[0, 0, -0.08, 0.2, 0.16, 0.36, STEEL_D], [0, 0.095, -0.1, 0.24, 0.03, 0.44, GUN]], deco: [[0, 0, -0.28, 0.14, 0.12, 0.05, GUN]], eyes: [[0, 0, -0.31, 0.09, 0.09, 0.01, 0xff3020]] }),
};
// Тягач конвоя: рама на гусеницах, кабина спереди, контейнер сзади. Гусеницы и груз — модули (места — robots.js).
const HAUL = 6;      // траков на гусенице, что видно едущими
function hauler(c, d, l, h) {
  const track = (s) => ({ boxes: [[s * 0.78, 0.36, 0, 0.3, 0.66, 2.6, GUN]],
    deco: [[s * 0.935, 0.36, 0, 0.02, 0.34, 2.1, d], ...[-0.95, -0.32, 0.32, 0.95].map((z) => [s * 0.945, 0.34, z, 0.02, 0.3, 0.3, c])],
    stump: [[s * 0.72, 0.2, 0.3, 0.12, 0.3, 1.5, BURNT], [s * 0.82, 0.05, -0.7, 0.3, 0.08, 0.9, BURNT]] });
  return buildMachine({
    body: [[0, 0.55, 0, 1.16, 0.62, 2.8, d], [0, 1.2, -1, 1.06, 0.8, 0.8, c], [0, 0.88, 0.55, 1.2, 0.06, 1.64, d]],
    deco: [[0, 0.6, -1.44, 1.1, 0.34, 0.1, h], [0, 1.62, -1, 1.1, 0.05, 0.86, d], [0, 1.02, -1.415, 0.7, 0.2, 0.03, GUN], ...[-1, 1].flatMap((s) => [[s * 0.42, 1.85, -0.72, 0.07, 0.45, 0.07, GUN], [s * 0.54, 1.25, -1, 0.02, 0.3, 0.5, GUN]]),
      [0, 0.5, 1.43, 0.3, 0.16, 0.06, GUN]],
    trim: [[-0.3, 0.92, -1.42, 0.4, 0.08, 0.04, l], [0.3, 0.92, -1.42, 0.4, 0.08, 0.04, l], [0, 1.66, -1, 0.7, 0.05, 0.5, l], [0, 0.3, -1.44, 0.9, 0.2, 0.06, d]],
    eyes: [[-0.36, 1.32, -1.41, 0.24, 0.09, 0.02, 0xfff0c0], [0.36, 1.32, -1.41, 0.24, 0.09, 0.02, 0xfff0c0]],
    mods: { trackL: track(-1), trackR: track(1),
      cargo: { boxes: [[0, 1.35, 0.55, 1.2, 0.88, 1.56, l]], glow: [[0, 1.5, 1.335, 0.5, 0.05, 0.01, 0xff5030]],
        deco: [...[-0.62, 0, 0.62].map((z) => [0, 1.35, 0.55 + z, 1.24, 0.92, 0.08, d]), ...[-1, 1].map((s) => [s * 0.61, 1.35, 0.86, 0.02, 0.3, 0.46, h]), [0, 1.35, 1.335, 0.05, 0.8, 0.02, d]],
        stump: [[0, 0.94, 0.55, 1.1, 0.08, 1.4, BURNT]] } },
  });
}
MODELS.hauler1 = hauler(0x2f3742, 0x1d232b, 0x4a5562, 0xb8372f);
MODELS.hauler2 = hauler(0x3a4a5a, 0x1a222b, 0x8fb4cc, 0x3f9fd8);
MODELS.hauler3 = hauler(0x6a5a48, 0x2e2a26, 0x8a7a62, 0xe07a20);
MODELS.hauler4 = hauler(0x2b2a33, 0x15141a, 0x4a4755, 0x9a6aff);
// Сборщик: ползун с кузовом на спине, в кузове — добро; глаза голубые: не дерётся. Цвет — по району.
[[0x7a8a4a, 0x56632f, 0xd0a030], [0x4a6a6a, 0x2f4848, 0xb8372f], [0x5a7a94, 0x34495c, 0x3f9fd8], [0x94744a, 0x5c4629, 0xe07a20]].forEach(([a, b, h], i) => {
  const C0 = recolor(MACHINES.crawler, new Map([[C.RUST, a], [C.RUST_D, b], [C.HAZ, h]]));
  MODELS[`gleaner${i}`] = buildMachine({ ...C0, body: [...C0.body, [0, 0.6, 0.12, 0.5, 0.06, 0.66, b]],
    deco: [...C0.deco, ...[-1, 1].flatMap((s) => [[s * 0.26, 0.74, 0.12, 0.03, 0.26, 0.68, a], [0, 0.72, 0.12 + s * 0.33, 0.5, 0.22, 0.03, a], [s * 0.26, 0.88, 0.12, 0.045, 0.03, 0.7, h]]),
      [-0.1, 0.78, 0, 0.22, 0.24, 0.24, 0x6f5a3a], [0.12, 0.74, 0.2, 0.2, 0.2, 0.26, 0x8a949e], [-0.08, 0.76, 0.28, 0.18, 0.16, 0.14, 0xb9b09a], [0.12, 0.88, -0.02, 0.05, 0.34, 0.05, 0x5c4629]],
    eyes: C0.eyes.map((e) => [...e.slice(0, 6), 0x7fe0ff]) });
});
// Слухач: бледный ползун без глаз — вместо них тарелки-уши; полоска цвета района.
[0x7a8a4a, 0xb8372f, 0x3f9fd8, 0xe07a20, 0x9a6aff].forEach((h, i) => {
  const C0 = recolor(MACHINES.crawler, new Map([[C.RUST, 0xb8b4a8], [C.RUST_D, 0x8d897c], [C.STEEL, 0x6f6c64], [C.HAZ, h]]));
  MODELS[`listener${i}`] = buildMachine({ ...C0, deco: [...C0.deco, ...[-1, 1].flatMap((s) => [[s * 0.17, 0.6, -0.16, 0.2, 0.2, 0.04, 0xd9d4c4], [s * 0.17, 0.6, -0.185, 0.12, 0.12, 0.02, 0x3a3834]])], eyes: C0.eyes.map((e) => [...e.slice(0, 6), 0x5a3a30]) });
});
// Именные машины охоты: те же машины в своей окраске.
MODELS.hunt0 = buildMachine(recolor(MACHINES.sentry, new Map([[C.STEEL, 0x1f2430], [STEEL_D, 0x12151c], [C.LIGHT, 0x3a4254], [C.HAZ, 0xffd24a], [C.HAZ_D, 0xb8892e]])));
MODELS.hunt1 = buildMachine(recolor(HUNTER, new Map([[C.RUST, 0x4a3b2c], [C.RUST_D, 0x2b221a], [C.STEEL, 0x5a4a3a], [C.HAZ, 0x9ac04a], [C.HAZ_D, 0x6f8f34]])));
MODELS.hunt2 = buildMachine(recolor(MACHINES.sentry, new Map([[C.STEEL, 0xd8d2c4], [STEEL_D, 0x5a5650], [C.LIGHT, 0xf2ece0], [C.HAZ, 0xb0492f], [C.HAZ_D, 0x7a3220]])));
MODELS.hunt3 = buildMachine(recolor(MACHINES.sentry, new Map([[C.STEEL, 0x8a4a2a], [STEEL_D, 0x4a2a1a], [C.LIGHT, 0xb8693a], [C.HAZ, 0x3a3f44], [C.HAZ_D, 0x23262a]])));
MODELS.hunt4 = buildMachine(recolor(HUNTER, new Map([[C.RUST, 0xe8e8ee], [C.RUST_D, 0xa8a8b4], [C.STEEL, 0x6a6a78], [C.HAZ, 0xff4adf], [C.HAZ_D, 0xb02a9a]])));
const ARM = [0, -0.02, 0.2, 0.07, 0.07, 0.34];
const HURT = [1, 1, 1], SCORCH = [0.16, 0.13, 0.11], _e = new Float64Array(16), _eb = new Float64Array(16), _el = new Float64Array(16), _l1 = new Float64Array(16), _l2 = new Float64Array(16), _em = new Float64Array(16);

function pose(out, x, y, z, yaw, s) {
  const c = Math.cos(yaw) * s, n = Math.sin(yaw) * s;
  out[0] = c; out[1] = 0; out[2] = -n; out[3] = 0; out[4] = 0; out[5] = s; out[6] = 0; out[7] = 0;
  out[8] = n; out[9] = 0; out[10] = c; out[11] = 0; out[12] = x; out[13] = y; out[14] = z; out[15] = 1;
  return out;
}

// light(x, y, z) → освещённость 0…1 (с фонарём); head — где камера.
// litFar — пачка коробок без фасок для машин дальше PLAIN метров (нет — всё в lit).
const PLAIN = 26;
export function drawRobots(robots, lit0, glow, now, head, light, litFar = null, fw = null, hide = 0) {
  for (const r of robots.list) {
    if (hide && (r.y < -1.2) === (hide > 0)) continue;      // 1 — не видно метро, −1 — улицы
    const dx = r.x - head.x, dz = r.z - head.z, d2 = dx * dx + dz * dz;
    if (d2 > 160 * 160) continue;
    const lit = litFar && d2 > PLAIN * PLAIN ? litFar : lit0;
    const d = r.d, model = MODELS[r.kind], S = d.scale, near = d2 < 46 * 46, die = r.dead;
    const K = light(r.x, r.y + 0.5, r.z) * (die ? 0.6 : 1), tint = r.hitT > 0 ? HURT : null, mix = r.hitT > 0 ? 0.7 : 0;
    const stunned = r.stun > 0 && !die, alert = r.state === 'alert';
    if (r.wrecked && !d.fixed) continue;      // рассыпалась на обломки (debris.js)
    if (d.core) {
      // ядро Узла: столб гудит, сердцевина пульсирует; разбитое — тёмное
      pose(_e, r.x, r.y, r.z, r.yaw, S);
      lit.boxes(_e, model.body, K, tint, mix);
      if (!die) glow.boxes(_e, model.eyes, 0.9 + 0.5 * Math.sin(now * 3 + r.seed) + (r.hitT > 0 ? 1 : 0));
      marker(glow, _e, r, 2.2, now);
      continue;
    }
    if (d.fixed) {
      // кронштейн стоит, камера водит по сторонам
      pose(_e, r.x, r.y, r.z, r.yaw, S);
      if (d.perch) for (let k = 0; k < 3; k++) { joint(_l1, _e, 0, -0.08, 0, 0.5, k * 2.094, 0); lit.put(_l1, 0, -0.22, 0, 0.025, 0.46, 0.025, 0.14, 0.15, 0.18, K); }
      else lit.put(_e, ARM[0], ARM[1], ARM[2], ARM[3], ARM[4], ARM[5], 0.14, 0.15, 0.18, K);
      if (die && r.wrecked) continue;
      pose(_e, r.x, r.y, r.z, r.yaw + r.scan, S);
      // стрелок, увидев игрока, наводит ствол на голову; луч прицела — пока копит выстрел
      const tilt = d.perch ? (alert ? Math.atan2(head.y - r.y, Math.sqrt(d2)) : -0.12) : -0.35;
      joint(_eb, _e, 0, 0, 0, tilt + r.rockP, 0, r.rockR);
      if (d.perch && !die && r.wind > 0 && r.windKind === 'shot') {
        const L = Math.min(d.shot.range, Math.hypot(Math.sqrt(d2), head.y - r.y)), f = 1 - r.wind / d.shot.wind;
        pose(_em, r.x, r.y, r.z, Math.atan2(-dx, -dz), 1);
        joint(_l2, _em, 0, 0, 0, -Math.atan2(head.y - r.y, Math.sqrt(d2)), 0, 0);
        glow.put(_l2, 0, 0, L / 2, 0.012 + f * 0.01, 0.012 + f * 0.01, L, 1, 0.12, 0.08, 0.8 + f * 1.4);
      }
      lit.boxes(_eb, model.body, K, tint, mix);
      glow.boxes(_eb, model.eyes, alert ? (Math.sin(now * 24) > 0 ? 2.4 : 0.5) : 1);
      marker(glow, _e, r, 0.3, now);
      continue;
    }
    const wind = r.wind > 0 && r.windKind === 'hit' ? 1 - r.wind / d.wind : 0, swing = Math.sin(wind * Math.PI), lunge = swing * Math.min(0.35, r.roomF ?? 1);      // выпад — не дальше стены (robots.standoff)
    let pitch = -swing * 0.22 + r.rockP, roll = r.rockR, bob = 0, sag = 0;
    const mv = die ? 0 : r.moving, ph0 = r.walk * 6.283;
    if (d.fly) { pitch += Math.max(-0.4, Math.min(0.4, -(r.vx * -Math.sin(r.yaw) + r.vz * -Math.cos(r.yaw)) * 0.06)); }
    if (model.bob) { bob = model.bob * (1 - Math.cos(model.swing * Math.sin(ph0))) * mv; roll += Math.sin(ph0) * model.sway * mv; }
    let lift = r.alertT > 0 && !die ? Math.sin((1 - r.alertT / 0.4) * Math.PI) * 0.1 * model.hipY : 0;
    if (!die && !stunned && !d.fly && !d.hauler) sag += (0.5 + 0.5 * Math.sin(now * 1.7 + r.seed)) * 0.014 * model.hipY * (1 - mv);
    if (stunned) { pitch -= 0.1; sag += model.hipY * 0.07; roll += Math.sin(now * 61 + r.seed) * 0.012; }
    let y = r.y + (d.fly ? 0.15 : 0);
    if (die) {
      const f = Math.min(1, r.dieT / 0.45), cr = f * f, dir = r.seed % 2 > 1 ? 1 : -1;
      pitch += dir * cr * 0.9; roll += (r.seed % 1 - 0.5) * cr * 0.6; sag += model.hipY * (1 - Math.cos(cr * 1.1));
      if (d.fly) y = Math.max(r.ground ?? r.y - 4, r.y - 9 * r.dieT * r.dieT);      // сбитый дрон падает
    }
    const sh = r.shove * r.shove * 0.16 / Math.max(1, Math.sqrt(r.max / 100));      // от удара корпус на миг отъезжает (тяжёлый — меньше)
    pose(_e, r.x - Math.sin(r.yaw) * lunge + r.shoveX * sh, y + lift * S, r.z - Math.cos(r.yaw) * lunge + r.shoveZ * sh, r.yaw, S);
    joint(_eb, _e, 0, model.hipY - bob - sag, 0, pitch, 0, roll);
    shift(_eb, 0, -model.hipY, 0);
    // поза корпуса — для попаданий по модулям (robots.modPos): модуль бьётся там, где нарисован
    (r.pm || (r.pm = new Float64Array(16))).set(_eb); r.pmT = robots.time;
    if (fw && behind(fw, dx, r.y + 1 - head.y, dz)) continue;      // за спиной: поза посчитана, рисовать нечего
    const stage = r.stage;
    lit.boxes(_eb, near ? model.body : model.far, K * (1 - 0.1 * stage), tint, mix);
    if (near) for (let i = stage; i < 2; i++) lit.boxes(_eb, model.trim[i], K, tint, mix);
    if (model.legs.length) {
      _el.set(_e);
      shift(_el, 0, -bob - sag, 0);
      const A = model.swing, cr = Math.acos(Math.max(0, 1 - sag / model.hipY));
      for (const l of model.legs) {
        const ph = ph0 + l.ph * 6.283, sn = Math.sin(ph) * mv, up = Math.max(0, Math.cos(ph)) * mv;
        if (l.kind === 'walk') {
          joint(_l1, _el, l.hip[0], l.hip[1], l.hip[2], A * sn + up * A * 0.8 + cr, 0, 0);
          lit.boxes(_l1, l.up, K, tint, mix);
          joint(_l2, _l1, l.knee[0], l.knee[1], l.knee[2], -up * A * 2.2 - cr * 2, 0, 0);
          lit.boxes(_l2, l.low, K, tint, mix);
        } else {
          const rz = l.s * (up * 0.45 + Math.asin(Math.min(1, (bob + sag) / l.len)));
          joint(_l1, _el, l.hip[0], l.hip[1], l.hip[2], 0, l.s * A * sn, rz);
          lit.boxes(_l1, l.up, K, tint, mix);
          joint(_l2, _l1, l.knee[0], l.knee[1], l.knee[2], 0, 0, -rz);
          lit.boxes(_l2, l.low, K, tint, mix);
        }
      }
    }
    for (let i = 0; i < model.rotors.length; i++) {
      const q = model.rotors[i];
      joint(_l1, _eb, q[0], q[1], q[2], 0, (stunned || die ? 0 : now * 34) * (i % 2 ? -1 : 1) + i, 0);
      lit.put(_l1, 0, 0, 0, q[3] * 2, 0.012, 0.05, 0.36, 0.4, 0.44, K);
      lit.put(_l1, 0, 0, 0, 0.05, 0.012, q[3] * 2, 0.36, 0.4, 0.44, K);
      lit.put(_l1, 0, -0.03, 0, 0.04, 0.05, 0.04, 0.14, 0.15, 0.18, K);
    }
    if (d.hauler && near && !die) {
      // траки бегут: сверху вперёд, снизу стоят на земле — видны на верхней ветви и на морде гусеницы
      const f = (((r.walk * 1.45) / (2.6 / HAUL)) % 1 + 1) % 1;
      for (let s = 0; s < 2; s++) if (!r.mods[s].broken) for (let k = 0; k < HAUL; k++) lit.put(_eb, s ? 0.78 : -0.78, 0.705, 1.3 - ((k + f) * 2.6) / HAUL, 0.32, 0.04, 0.12, 0.17, 0.18, 0.2, K);
    }
    if (model.eyes) glow.boxes(_eb, model.eyes, die || stunned ? 0.2 : (r.wind > 0 ? 1.8 : 1) * (r.alertT > 0 ? 3 : 1));
    // ведущий патруля: антенна с лампой — жёлтая, пока спокоен; красная и мигает, пока вызывает подмогу
    if (r.leader && !die) {
      const top = model.top, sq = r.squad, call = sq && sq.callT > 0 && !sq.called;
      lit.box(_eb, 0.16, top + 0.3, 0.1, 0.03, 0.6, 0.03, 0x3c444c, K);
      glow.box(_eb, 0.16, top + 0.64, 0.1, 0.1, 0.1, 0.1, call ? 0xff4030 : sq && sq.called ? 0x555555 : 0xffd24a, call ? (Math.sin(now * 24) > 0 ? 2 : 0.3) : 1);
    }
    // модули: целые — как есть, выбитые — обгорелый пенёк
    for (const q of r.mods) {
      const geo = model.mods[q.def.id], bb = geo.bb;
      if (q.broken) { if (geo.stump) lit.boxes(_eb, geo.stump, K * 0.8); continue; }
      let em = _eb;
      if (q.kick > 0 && geo.kick) { const kk = q.kick * q.kick; _em.set(_eb); em = shift(_em, geo.kick[0] * kk, geo.kick[1] * kk, geo.kick[2] * kk); }
      else if (geo.scan && Math.abs(r.scan) > 0.01 && !die) em = shift(joint(_em, _eb, bb[0], bb[1], bb[2], 0, r.scan, 0), -bb[0], -bb[1], -bb[2]);
      // подбитый модуль темнеет и обгорает, его огни мигают и пропадают — чем меньше осталось, тем чаще
      const hurt = 1 - Math.max(0, q.hp / q.def.hp);
      if (tint) lit.boxes(em, geo.lit, K, tint, mix);
      else lit.boxes(em, geo.lit, K * (1 - 0.3 * hurt), hurt > 0.02 ? SCORCH : null, 0.25 + 0.5 * hurt);
      let gk = die ? 0.2 : stunned ? 0.25 : q.def.kind === 'cell' ? 0.9 + 0.5 * Math.sin(now * 7 + r.x) : r.wind > 0 ? 1.8 : 1;
      if (hurt > 0.02 && !die) {
        const h = Math.sin(Math.floor(now * 15) * 12.9898 + r.seed * 78.233 + q.def.at[0] * 31) * 43758.5453;
        if (h - Math.floor(h) < 0.2 + hurt * 0.6) gk *= 0.12;
        else if (q.def.kind === 'cell') gk *= 1 + hurt;      // батарея между провалами вспыхивает ярче
      }
      if (geo.glow) glow.boxes(em, geo.glow, gk);
    }
    if (die) continue;
    // заряд перед выстрелом — у дульного среза
    if (r.wind > 0 && r.windKind === 'shot') {
      const mz = model.mods.gun.muzzle, s = (1 - r.wind / d.shot.wind) * 0.16 + 0.04;
      glow.put(_eb, mz[0], mz[1], mz[2] - 0.04, s, s, s, 1, 0.3, 0.2, 1.4);
    }
    marker(glow, _e, r, (model.top + 0.28) / 1, now);
    if (r.hp < r.max) {
      const f = Math.max(0, r.hp / r.max), yy = model.top + 0.16;
      glow.put(_e, 0, yy, 0, 0.62, 0.05, 0.02, 0.05, 0.05, 0.05);
      glow.put(_e, (f - 1) * 0.3, yy, 0, 0.6 * f, 0.04, 0.03, 1 - f * 0.7, 0.2 + f * 0.7, 0.15);
    }
  }
  const lit = lit0;
  // заряды на дверях: тёмная коробка с красным огоньком, он вспыхивает на каждый писк
  for (const c of robots.charges) {
    pose(_e, c.x, c.y, c.z, c.door.nx ? Math.PI / 2 : 0, 1);
    const k = light(c.x, c.y, c.z);
    lit.put(_e, 0, 0, 0, 0.2, 0.14, 0.07, 0.16, 0.17, 0.18, k);
    const on = c.lit > 0 ? 2.2 : 0.5;
    glow.put(_e, 0, 0.02, 0, 0.06, 0.06, 0.09, 1, 0.12, 0.08, on);
  }
  // гранаты тяжёлых машин: цилиндр с огоньком, мигает всё чаще
  for (const L of robots.lobs || []) {
    pose(_e, L.x, L.y + 0.07, L.z, L.t * 3, 1);
    const k = light(L.x, L.y, L.z);
    lit.put(_e, 0, 0, 0, 0.1, 0.14, 0.1, 0.2, 0.18, 0.12, k);
    glow.put(_e, 0, 0.08, 0, 0.05, 0.03, 0.05, 1, 0.2, 0.08, L.lit > 0 ? 2.6 : 0.5);
  }
  // выстрелы машин
  for (const q of robots.shots) {
    const sp = Math.hypot(q.vx, q.vy, q.vz), yaw = Math.atan2(-q.vx, -q.vz);
    pose(_e, q.x, q.y, q.z, yaw, 1);
    joint(_eb, _e, 0, 0, 0, Math.asin(q.vy / sp), 0, 0);
    glow.put(_eb, 0, 0, 0, 0.07, 0.07, 0.9, 1, 0.31, 0.19, 1.6);
  }
}

// Значок над машиной — что она знает об игроке: жёлтая полоска растёт вместе со шкалой, красный ромб — увидела.
function marker(glow, e, r, y, now) {
  if (r.state === 'alert') { const s = 0.14 + 0.03 * Math.sin(now * 12); joint(_l1, e, 0, y + 0.08, 0, 0, now * 3, 0.785); glow.put(_l1, 0, 0, 0, s, s, 0.03, 1, 0.16, 0.1, 1.6); return; }
  const m = Math.min(1, r.meter);
  if (m < 0.05 && r.state === 'idle') return;
  const c = r.state === 'suspect' || r.state === 'search' ? rgbOf(0xffb020) : rgbOf(0xffe070);
  glow.put(e, 0, y, 0, 0.36, 0.035, 0.012, 0.08, 0.08, 0.08);
  glow.put(e, 0, y, 0, 0.34 * Math.max(m, 0.08), 0.03, 0.02, c[0], c[1], c[2], 1.3);
}

export const ROBOT_MODELS = MODELS;

// Накладки, которые машина теряет на двух третях и на трети здоровья, — в обломки.
export function shed(debris, r, from, to, k) {
  const model = MODELS[r.kind];
  pose(_e, r.x, r.y + (r.d.fly ? 0.15 : 0), r.z, r.yaw, r.d.scale);
  for (let i = from; i < to && i < 2; i++) debris.scatter(_e, model.trim[i], 2.6 + r.d.scale, 10, k, model.top);
}

// Выбитый модуль отлетает целиком.
export function modOff(debris, r, mod, k) {
  const model = MODELS[r.kind], geo = model.mods[mod.def.id];
  if (!geo || !geo.chunk) return;
  pose(_e, r.x, r.y + (r.d.fly ? 0.15 : 0), r.z, r.yaw, r.d.scale);
  debris.piece(_e, geo.chunk, geo.bb[0], geo.bb[1], geo.bb[2], 3.4, k, model.top, true, 0.06);
}

// Убитая машина разваливается: корпус, ноги, оставшиеся накладки и целые модули.
export function wreck(debris, r, k) {
  const model = MODELS[r.kind], S = r.d.scale;
  pose(_e, r.x, r.y + (r.d.fly ? 0.15 : 0), r.z, r.yaw, S);
  debris.scatter(_e, model.rest || model.body, 3 + S * 1.5, 34, k, model.top);
  for (let i = r.stage; i < 2; i++) debris.scatter(_e, model.trim[i], 3.4 + S, 8, k, model.top);
  for (const q of r.mods) { if (q.broken) continue; const geo = model.mods[q.def.id]; if (geo && geo.chunk) debris.piece(_e, geo.chunk, geo.bb[0], geo.bb[1], geo.bb[2], 3.6, k, model.top, true, 0.06); }
}
