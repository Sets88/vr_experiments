import { CFG, RED } from './config.js';
import { Person, pose, toDoll, muzzle, baton, HEIGHT, hiltPolys, lin, CHEST, HAND_R } from './people.js';
import { Body, Doll } from './ragdoll.js';
import { initGait, stepGait, startLeap, leapSpeed, LEAP_T, setKneel, KNEEL_SHIFT } from './gait.js';
import { basis, segSeg, segOut, norm, cross, dot, tp } from './mat.js';

// Враги: солдаты с пистолетами и рыцари с красными мечами — с одним клинком (knight) и с двумя (staff).
//
// Солдат бежит к игроку, встаёт на своей дистанции и стреляет; от медленного заряда отпрыгивает, если тот
// летит издалека. Рыцарь подбегает вплотную и ведёт бой: его клинок всё время стоит между мечом игрока и
// собственным телом (он видит меч с задержкой и переносит клинок не мгновенно — на этом его и ловят), а сам он
// бьёт с одной из четырёх сторон. Перед ударом в воздухе висит голограмма клинка: туда надо поставить меч.
// Всё, что касается столкновения клинков и попаданий, — в game.js: здесь только то, где клинок рыцаря сейчас.
//
// Бегун с дубинкой (runner) быстрее всех. В лоб на меч он не лезет: добежав, кружит вокруг игрока дальше, чем
// достаёт клинок, и заходит ему за спину; оказавшись сбоку или сзади (или потеряв терпение), бросается, бьёт и
// отскакивает обратно на круг. Перед броском он вскрикивает. Дубинка задевает игрока, только если дотянулась
// до него: от удара можно отойти.
//
// Солдата и бегуна можно сбить с ног взмахом пустой руки (shove): он отлетает туда, куда шла рука, садится на
// землю и тут же встаёт. Рыцарь на ногах устоит. Сбитый в провал дороги падает в него; сами же враги провалы
// перепрыгивают с разбега (hop).
//
// Отрубленная рука не убивает, но раненый — уже не боец: роняет оружие, пятится и падает на колени, зажав
// рану целой рукой. Такой враг считается поверженным — выход откроется и с ним.

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const smooth = (u) => u * u * (3 - 2 * u);

const UP = [0, 1, 0];
const _o = [0, 0], _a = [0, 0, 0], _b = [0, 0, 0], _c0 = [0, 0, 0], _c1 = [0, 0, 0], _u = [0, 0, 0], _g = [0, 0, 0], _gd = [0, 0, 0], _t = [0, 0, 0], _v = [0, 0, 0];
const _tp = [0, 0, 0], _td = [0, 0, 0], _pa = [0, 0, 0], _pb = [0, 0, 0], _n = [0, 0, 0], _qa = [0, 0, 0], _qb = [0, 0, 0], _ra = [0, 0, 0], _rb = [0, 0, 0];
const _ss = segOut(), _hold = segOut(), _pn = [0, 0, 0];
let pnOk = false;      // foresee нашла плоскость, в которой идёт (или пойдёт) удар: _pn — её нормаль
const _A = { x: 0, y: 0, z: 0 }, _B = { x: 0, y: 0, z: 0 };
const GHOST = [1.0, 0.5, 0.08];
const HILTS = { knight: hiltPolys(false), staff: hiltPolys(true) };
const STANCE = { trooper: { w: 0.025, f: 0.05, crouch: 0.02 }, knight: { w: 0.075, f: 0.14, crouch: 0.07 }, staff: { w: 0.075, f: 0.14, crouch: 0.07 }, runner: { w: 0.03, f: 0.09, crouch: 0.06 } };
const HOT = [1, 0.72, 0.1];
export const RED_RGB = lin(RED);

export class Enemies {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.blades = [];        // клинки рыцарей в этом кадре: { a, b — сейчас, pa, pb — кадр назад, owner }
    this.attackers = 0;      // сколько рыцарей сейчас замахнулись или бьют
    this.firmT = -9;
    this.lungers = 0;
  }

  clear() { this.list.length = 0; this.blades.length = 0; this.attackers = 0; }

  get level() { return this.game.level; }

  spawn(kind, x, z) {
    const p = new Person(kind), T = CFG.trooper, lv = this.level;
    p.x = x; p.z = z;
    p.yaw = Math.PI;       // лицом ко входу
    p.pain = 0;            // секунд ещё корчится от раны
    p.out = 0;             // > 0 — вышел из боя (обезоружен): сколько секунд назад
    p.down = null;         // сбит с ног: { t, dx, dz, back }
    p.hop = null;          // прыгает через провал или лезет через стену: { t, T, z0, z1, vx, h, wall }
    p.again = 0;           // столько секунд его не сбить снова
    p.vx = p.vz = p.wx = p.wz = 0;
    initGait(p, STANCE[kind]);
    if (kind === 'trooper') {
      p.ai = { range: rand(T.range[0], T.range[1]), cool: rand(0.6, 2.2), aim: 0, strafe: 0, strafeT: 0, dodgeT: 0, ddx: 0, ddz: 0, lane: x, los: false, losT: Math.random() * 0.3, slide: 0, slideT: 0, rh: [0, 0, 0], lh: [0, 0, 0] };
    } else if (kind === 'runner') {
      p.ai = { state: 'rush', t: 0, seed: Math.random() * 6, side: Math.random() < 0.5 ? -1 : 1, struck: false, wait: 0, patience: rand(1.2, 2.6), bearing: 0, slide: 0, slideT: 0, rh: [0, 0, 0], lh: [0, 0, 0] };
    } else {
      const staff = kind === 'staff', k = CFG.knight;
      const mk = () => ({ a: [0, 0, 0], b: [0, 0, 0], pa: [0, 0, 0], pb: [0, 0, 0], ia: [0, 0, 0], ib: [0, 0, 0], owner: p, d: 9 });
      p.ai = {
        state: 'run', t: 0, cool: rand(0.5, 1.4), hp: [x, 1.05, z + 0.4], hd: [0, 1, 0], blades: staff ? [mk(), mk()] : [mk()], seed: Math.random() * 6,
        circle: Math.random() < 0.5 ? -1 : 1, circleT: rand(1.5, 3.5), bind: 0, sd: 9, plan: null, q: { sx: 1, hi: 1 }, lastQ: -1,
        striking: false, struck: false, parried: false, combo: 0, token: false, W: 0, W1: 0,
        hp0: [0, 0, 0], hd0: [0, 1, 0], fp: [0, 0, 0], fd: [0, 1, 0], th: 0, slide: 0, slideT: 0, rh: [0, 0, 0], lh: [0, 0, 0], first: true,
        react: Math.max(k.reactMin, k.react - 0.01 * (lv - 1)),
        slip: Math.max(k.slipMin, k.slip - 0.015 * (lv - 1)), slipAt: -9, blind: 0, calm: 0, threat: false, back: 0, tipV: 0, md: 9, tellT: 0, gu: [0, 0, 0], gtp: [x, 1.05, z + 0.4], gtd: [0, 1, 0],
        hiltSpeed: k.hiltSpeed * (1 + 0.1 * (lv - 1)) * (staff ? 1.15 : 1),
        turnSpeed: k.turnSpeed * (1 + 0.1 * (lv - 1)) * (staff ? 1.15 : 1),
        tempo: Math.max(0.6, 1 - 0.07 * (lv - 1)),
      };
    }
    pose(p);
    this.list.push(p);
    return p;
  }

  maxAttackers() { return 1 + Math.floor((this.level - 1) / 2); }

  // Человек убит: кости становятся куклой, она получает скорость (vx, vy, vz). Возвращает куклу.
  kill(p, vx = 0, vy = 0, vz = 0) {
    const i = this.list.indexOf(p);
    if (i < 0) return null;
    this.list.splice(i, 1);
    this.release(p);
    const doll = toDoll(p, vx, vy, vz);
    if (p.ai.blades && p.ai.blades.length) doll.add(this.hilt(p));      // рукоять выпадает из руки
    this.game.dolls.push(doll);
    if (!p.out) this.game.onKill(p);
    return doll;
  }

  // Рукоять меча рыцаря — отдельным телом, там, где он её держал.
  hilt(p) {
    const ai = p.ai, hp = HILTS[p.kind], h = new Body(hp.main, hp.decor);
    frame(h.M, ai.hp, ai.hd);
    h.fromM();
    h.v[0] = p.vx; h.v[1] = 1; h.v[2] = p.vz;
    h.w[0] = rand(-3, 3); h.w[2] = rand(-3, 3);
    return h;
  }

  // Сколько врагов ещё дерётся.
  fighting() {
    let n = 0;
    for (const p of this.list) if (!p.out) n++;
    return n;
  }

  // Рука side (0 — левая, 1 — правая) отрублена (или отрублена кисть): раненый больше не боец. Рыцарь
  // роняет меч, солдат — пистолет, бегун — дубинку; все падают на колени, зажав рану, и считаются поверженными.
  lose(p, side) {
    if (p.lost[side]) return;
    p.lost[side] = true;
    p.pain = 0.9;
    const ai = p.ai, g = this.game;
    g.sfx.hurtFoe(Math.min(1, 6 / (p.dist || 6)));
    if (p.tpl.gun) {
      ai.aim = 0;
      // пистолет или дубинка выпадает из руки (если рука с ним не отлетела сама)
      const hand = p.parts[HAND_R], gun = p.tpl.gun;
      if (!hand.gone && hand.decor.includes(gun[0])) {
        hand.decor = hand.decor.filter((q) => !gun.includes(q));
        hand.intact = false;
        const b = new Body(gun[0], gun.slice(1)), d = new Doll();
        b.M.set(hand.M);
        b.fromM();
        b.v[0] = p.vx + rand(-0.6, 0.6); b.v[1] = 0.8; b.v[2] = p.vz + rand(-0.6, 0.6);
        b.w[0] = rand(-4, 4); b.w[2] = rand(-4, 4);
        d.add(b);
        g.dolls.push(d);
      }
    } else if (ai.blades && ai.blades.length) {
      this.release(p);
      ai.plan = null;
      const d = new Doll();
      d.add(this.hilt(p));
      g.dolls.push(d);
      ai.blades.length = 0;
      const S = g.arms.saber;
      if (S.lockedBy === p) { S.locked = false; S.lockedBy = null; S.lockEb = null; }
    }
    this.yield(p);
  }

  // Ранен: выходит из боя.
  yield(p) {
    if (p.out) return;
    p.out = 1e-4;
    this.release(p);
    this.game.onKill(p);
  }

  release(p) {
    if (p.ai.token) { p.ai.token = false; this.attackers = Math.max(0, this.attackers - 1); }
    p.ai.striking = false;
  }

  // ------------------------------------------------------------------ кадр

  update(dt) {
    const g = this.game, head = g.player.head, list = this.list, road = g.road;
    this.blades.length = 0;
    // сколько бегунов сейчас в броске: разом бросаются не все
    this.lungers = 0;
    for (let i = 0; i < list.length; i++) { const st = list[i].ai.state; if (list[i].kind === 'runner' && !list[i].out && !list[i].down && (st === 'lunge' || st === 'windup' || st === 'strike')) this.lungers++; }
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      p.dx = head[0] - p.x; p.dz = head[2] - p.z;
      p.dist = Math.hypot(p.dx, p.dz) || 1e-4;
      p.ox = p.x; p.oz = p.z;
      p.dt = dt;
      if (p.pain > 0) p.pain -= dt;
      if (p.again > 0) p.again -= dt;
      if (p.hop) { this.hopMove(p, dt); continue; }
      if (p.down) this.downMove(p, dt); else if (p.out) this.outMove(p, dt); else if (p.kind === 'trooper') this.trooperMove(p, dt); else if (p.kind === 'runner') this.runnerMove(p, dt); else this.knightMove(p, dt);
      // разгон к нужной скорости и шаг
      const ai = p.ai, acc = Math.min(1, dt * 9);
      if (ai.slideT > 0) { ai.slideT -= dt; const sp = Math.hypot(p.wx, p.wz); const lx = -p.wz, lz = p.wx; p.wx = p.wx * 0.4 + lx * ai.slide * 0.9; p.wz = p.wz * 0.4 + lz * ai.slide * 0.9; const s2 = Math.hypot(p.wx, p.wz) || 1; p.wx *= sp / s2; p.wz *= sp / s2; }
      p.vx += (p.wx - p.vx) * acc; p.vz += (p.wz - p.vz) * acc;
      p.x += p.vx * dt; p.z += p.vz * dt;
    }
    // не стоят друг в друге
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j], dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
        if (d2 > 0.64 || d2 < 1e-8) continue;
        const d = Math.sqrt(d2), k = (0.8 - d) / d / 2;
        a.x -= dx * k; a.z -= dz * k; b.x += dx * k; b.z += dz * k;
      }
    }
    for (let i = 0; i < list.length; i++) {
      const p = list[i], ai = p.ai;
      // в игрока не входят
      if (p.dist < 0.75) { const d = Math.hypot(head[0] - p.x, head[2] - p.z) || 1e-4; if (d < 0.75) { p.x = head[0] - ((head[0] - p.x) / d) * 0.75; p.z = head[2] - ((head[2] - p.z) / d) * 0.75; } }
      const want = Math.hypot(p.wx, p.wz) * dt;
      if (road.collide(p.x, p.z, 0.36, _o) && want > 1e-4 && ai.slideT <= 0) {
        // упёрся в укрытие: какое-то время обходит его сбоку — тем боком, что ближе к оси дороги
        const moved = Math.hypot(_o[0] - p.ox, _o[1] - p.oz);
        if (moved < want * 0.45) { const lx = -p.wz; ai.slide = (lx > 0) === (p.x < 0) ? 1 : -1; ai.slideT = 0.9; }
      }
      p.x = _o[0]; p.z = _o[1];
      if (p.z < -CFG.length - 6) p.z = -CFG.length - 6;
      // провал: сбитый с ног падает в него; бегущий к игроку на ту сторону — перепрыгивает; остальных край держит
      const pit = p.hop ? null : road.pitAt(p.z);
      if (pit) {
        if (p.down) { this.kill(p, p.vx * 0.6, -1, p.vz * 0.6); g.sfx.hurtFoe(Math.min(1, 6 / p.dist)); i--; continue; }
        const across = (head[2] - pit.zc) * (p.oz - pit.zc) < 0 && !road.pitAt(head[2], 0.4);
        if (g.state === 'play' && across && !p.out && Math.hypot(p.wx, p.wz) >= 3 && p.wx * p.dx + p.wz * p.dz > 0) this.startHop(p, pit);
        else p.z = p.oz >= pit.z1 ? pit.z1 : p.oz <= pit.z0 ? pit.z0 : p.z > pit.zc ? pit.z1 : pit.z0;
      }
      // стена: кто идёт к игроку на ту её сторону — перелезает; остальных она держит
      const wl = p.hop ? null : road.wallAt(p.z, 0.36);
      if (wl) {
        const side = p.oz >= wl.z1 + 0.35 ? 1 : p.oz <= wl.z0 - 0.35 ? -1 : p.z > wl.zc ? 1 : -1;
        const across = (head[2] - wl.zc) * side < 0 && !road.wallAt(head[2], 0.5);
        if (g.state === 'play' && across && !p.out && !p.down && Math.hypot(p.wx, p.wz) >= 1 && p.wx * p.dx + p.wz * p.dz > 0) this.startClimb(p, wl, side);
        else p.z = side > 0 ? wl.z1 + 0.36 : wl.z0 - 0.36;
      }
      p.dx = head[0] - p.x; p.dz = head[2] - p.z;
      p.dist = Math.hypot(p.dx, p.dz) || 1e-4;
      const sp = Math.hypot(p.vx, p.vz), a = p.a;
      a.amt += (Math.min(1, sp / 4.6) - a.amt) * Math.min(1, dt * 8);
      // от раны его скручивает к ней
      const hurt = Math.max(0, p.pain) / 0.9, hs = p.lost[1] && !p.lost[0] ? 1 : -1;
      if (!p.out) a.slump += (hurt * 0.55 - a.slump) * Math.min(1, dt * 12);
      a.twist = hurt * 0.5 * hs;
      if (p.out) this.outAct(p, dt);
      else if (p.down) this.downAct(p, dt);
      else {
        // лицом к игроку
        p.yaw += clamp(wrap(Math.atan2(-p.dx, -p.dz) - p.yaw), -9 * dt, 9 * dt);
        if (p.kind === 'trooper') this.trooperAct(p, dt); else if (p.kind === 'runner') this.runnerAct(p, dt); else this.knightAct(p, dt);
      }
      stepGait(p, dt);
      pose(p);
    }
    // вышедшие из боя и оставшиеся далеко позади исчезают
    for (let i = list.length - 1; i >= 0; i--) if (list[i].out && list[i].z > head[2] + 45) list.splice(i, 1);
  }

  // ------------------------------------------------------------------ через провал

  startHop(p, pit) {
    const back = p.oz >= pit.z1, from = back ? pit.z1 : pit.z0, to = back ? pit.z0 - 0.5 : pit.z1 + 0.5;
    const g = p.g;
    if (g.leap) { g.leap = null; g.spread = 0; for (const f of g.feet) f.plant = true; }
    if (p.ai.dodgeT > 0) p.ai.dodgeT = 0;
    p.hop = { t: 0, T: Math.abs(to - from) / Math.max(5.5, Math.hypot(p.vx, p.vz)), z0: from, z1: to, vx: p.vx * 0.4, h: 0.85 };
    p.z = from;
  }

  // Через стену: вверх по её стороне, поперёк площадки и вниз с другого края.
  startClimb(p, w, side) {
    const g = p.g;
    if (g.leap) { g.leap = null; g.spread = 0; for (const f of g.feet) f.plant = true; }
    if (p.ai.dodgeT > 0) p.ai.dodgeT = 0;
    const from = side > 0 ? w.z1 + 0.36 : w.z0 - 0.36, to = side > 0 ? w.z0 - 0.55 : w.z1 + 0.55;
    p.hop = { t: 0, T: CFG.wall.foe[p.kind] || 2.4, z0: from, z1: to, vx: 0, h: w.h, wall: true };
    p.z = from;
  }

  hopMove(p, dt) {
    const h = p.hop;
    h.t += dt;
    const u = Math.min(1, h.t / h.T);
    let z = h.z0 + (h.z1 - h.z0) * u, up = h.h * 4 * u * (1 - u);
    if (h.wall) {
      // 0…0.45 — лезет вверх, до 0.76 — перебегает площадку, дальше — спрыгивает
      z = h.z0 + (h.z1 - h.z0) * clamp((u - 0.44) / 0.32, 0, 1);
      up = h.h * (u < 0.45 ? smooth(u / 0.45) : u < 0.76 ? 1 : 1 - ((u - 0.76) / 0.24) ** 2);
    }
    p.vx = p.wx = h.vx; p.vz = p.wz = (z - p.z) / Math.max(dt, 1e-4);
    p.x += h.vx * dt; p.z = z;
    p.a.up = up;
    if (u >= 1) { p.hop = null; p.a.up = 0; }
  }

  // ------------------------------------------------------------------ сбитый с ног

  // Пустая рука игрока в точке (x, y, z) идёт со скоростью (vx, vz): кто рядом, того сбивает. Возвращает 2 —
  // кого-то сбила, 1 — упёрлась в рыцаря, 0 — никого.
  shove(x, y, z, vx, vz) {
    const S = CFG.shove, g = this.game;
    if (g.state !== 'play' || y < 0.4 || y > 2.2) return 0;
    let res = 0;
    for (const p of this.list) {
      if (p.out || p.down || p.hop || p.again > 0 || p.dist > S.near || Math.hypot(p.x - x, p.z - z) > S.reach) continue;
      if (p.kind === 'knight' || p.kind === 'staff') { if (!res) res = 1; continue; }
      this.knock(p, vx, vz);
      res = 2;
    }
    if (res === 1 && g.now - this.firmT > 1.5) { this.firmT = g.now; g.sfx.thunk(); g.hud.msg('A knight will not be pushed', '#ffb347', 1.4); }
    return res;
  }

  // То же с экрана: dir > 0 — оттолкнуть, < 0 — дёрнуть к себе того, кто перед глазами (fx, fz) и ближе всех.
  shoveDesk(dir, fx, fz) {
    const S = CFG.shove;
    let best = null, bd = S.desk;
    for (const p of this.list) {
      if (p.out || p.down || p.hop || p.again > 0 || p.dist > bd || (-p.dx * fx - p.dz * fz) / p.dist < 0.5) continue;
      best = p; bd = p.dist;
    }
    if (!best) return 0;
    if (best.kind === 'knight' || best.kind === 'staff') { this.game.sfx.thunk(); this.game.hud.msg('A knight will not be pushed', '#ffb347', 1.4); return 1; }
    this.knock(best, -best.dx * dir, -best.dz * dir);
    return 2;
  }

  // Человек p сбит с ног в сторону (dx, dz).
  knock(p, dx, dz) {
    const ai = p.ai, g = this.game;
    let l = Math.hypot(dx, dz);
    if (l < 0.5) { dx = -p.dx; dz = -p.dz; l = p.dist; }      // рука шла вверх или вниз: прочь от игрока
    dx /= l; dz /= l;
    p.down = { t: 0, dx, dz, back: dx * p.fx() + dz * p.fz() < 0 };
    this.release(p);
    if (p.g.leap) { p.g.leap = null; p.g.spread = 0; for (const f of p.g.feet) f.plant = true; }
    if (p.kind === 'trooper') { ai.aim = 0; ai.dodgeT = 0; ai.cool = Math.max(ai.cool, 0.8); } else { ai.state = 'recover'; ai.t = 0; }
    p.a.rh = p.a.lh = null;
    g.sfx.hit(1);
    tp(_a, p.parts[CHEST].M, 0, 0.14, 0);
    g.spark(_a, 0xfff0c0, 5, 2);
  }

  downMove(p, dt) {
    const d = p.down, S = CFG.shove;
    d.t += dt;
    const v = d.t < S.fall ? S.slide * (1 - d.t / S.fall) : 0;
    p.wx = p.vx = d.dx * v; p.wz = p.vz = d.dz * v;
  }

  // Падает — назад, на землю, опершись на руки, или вперёд, на руки, — лежит и встаёт.
  downAct(p, dt) {
    const d = p.down, S = CFG.shove, a = p.a, ai = p.ai, t = d.t;
    const k = t < S.fall ? smooth(t / S.fall) : t < S.fall + S.lie ? 1 : 1 - smooth(Math.min(1, (t - S.fall - S.lie) / S.rise));
    if (d.back) { a.lean = 1.2 * k; a.drop = 0.7 * k; a.shift = 0.27 * k; a.head = 0.25 * k; } else { a.lean = -1.1 * k; a.drop = 0.52 * k; a.shift = -0.16 * k; a.head = -0.3 * k; }
    a.spread = t < S.fall ? Math.sin(Math.PI * Math.min(1, t / S.fall)) : 0;
    if (k > 0.6) {
      // ладони — на земле: позади таза или перед собой
      const fx = p.fx(), fz = p.fz(), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw), o = d.back ? -0.62 : 0.5, w = d.back ? 0.3 : 0.22;
      a.pole[0] = 0.5; a.pole[1] = d.back ? 0.2 : -0.6; a.pole[2] = d.back ? 0.8 : 0.3;
      ai.lh[0] = p.x + fx * o - rx * w; ai.lh[1] = 0.07; ai.lh[2] = p.z + fz * o - rz * w;
      ai.rh[0] = p.x + fx * o + rx * w; ai.rh[1] = 0.07; ai.rh[2] = p.z + fz * o + rz * w;
      a.lh = ai.lh; a.rh = ai.rh;
    } else a.rh = a.lh = null;
    if (t >= S.fall + S.lie + S.rise) {
      p.down = null; p.again = S.again;
      a.lean = a.drop = a.shift = a.head = a.spread = 0; a.rh = a.lh = null;
      a.pole[0] = 0.6; a.pole[1] = -0.75; a.pole[2] = 0.25;
    }
  }

  // ------------------------------------------------------------------ бегун с дубинкой

  runnerMove(p, dt) {
    const ai = p.ai, R = CFG.runner, g = this.game, nx = p.dx / p.dist, nz = p.dz / p.dist, st = ai.state;
    p.wx = p.wz = 0;
    if (g.state !== 'play') return;
    // с какой стороны от взгляда игрока он сейчас: 0 — прямо перед ним, ±π — за спиной
    const yaw = g.player.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const be = ai.bearing = Math.atan2(-nx * rx - nz * rz, -nx * fx - nz * fz);
    if (st === 'rush') {
      // несётся к игроку, петляя
      const z = Math.sin(g.now * 3.1 + ai.seed) * R.weave + ai.side * 1.1;
      p.wx = nx * R.speed - nz * z; p.wz = nz * R.speed + nx * z;
    } else if (st === 'circle') {
      // по кругу — за спину игроку, своей стороной; на круге держится сам
      const sd = Math.abs(be) > 0.25 ? Math.sign(be) : ai.side, k = clamp((R.behind - Math.abs(be)) / 0.5, 0, 1) * R.around;
      const sb = Math.sin(be), cb = Math.cos(be), tx = (-fx * sb + rx * cb) * sd, tz = (-fz * sb + rz * cb) * sd;
      const v = clamp((p.dist - R.ring) * 6, -R.speed, R.speed);
      p.wx = nx * v + tx * k; p.wz = nz * v + tz * k;
    } else if (st === 'lunge') { p.wx = nx * R.speed; p.wz = nz * R.speed; }
    else if (st === 'windup') { const v = clamp((p.dist - 1.12) * 6, -1.5, 5); p.wx = nx * v; p.wz = nz * v; }
    else if (st === 'strike') { const v = clamp((p.dist - 0.95) * 7, 0, 4.5); p.wx = nx * v; p.wz = nz * v; }
    else { p.wx = -nx * 4.6 - nz * ai.side * 3.4; p.wz = -nz * 4.6 + nx * ai.side * 3.4; }      // отскакивает назад и вбок
  }

  runnerAct(p, dt) {
    const ai = p.ai, R = CFG.runner, g = this.game, a = p.a, head = g.player.head;
    ai.t += dt;
    if (g.state !== 'play') { ai.state = 'rush'; a.rh = null; a.lean = 0; return; }
    if (ai.state === 'rush') { if (p.dist < R.ring + 4) { ai.state = 'circle'; ai.t = 0; ai.wait = 0; } }
    else if (ai.state === 'circle') {
      // бросается, когда игрок на него не смотрит, — или когда надоело ждать
      ai.wait += dt;
      if (p.dist > R.ring + 7) ai.state = 'rush';
      else if (p.dist < R.ring + 1.2 && this.lungers < this.maxAttackers() && ((Math.abs(ai.bearing) > R.flank && ai.wait > 0.45) || ai.wait > ai.patience)) {
        ai.state = 'lunge'; ai.t = 0;
        this.lungers++;
        g.sfx.cry(Math.min(1, 4 / p.dist));
      }
    } else if (ai.state === 'lunge') {
      if (p.dist < R.near) { ai.state = 'windup'; ai.t = 0; } else if (ai.t > 1.5) { ai.state = 'circle'; ai.wait = 0; }
    } else if (ai.state === 'windup') { if (ai.t >= R.windup) { ai.state = 'strike'; ai.t = 0; ai.struck = false; g.sfx.swing(); } }
    else if (ai.state === 'strike') { if (ai.t >= R.swing) { ai.state = 'recover'; ai.t = 0; ai.side = -ai.side; } }
    else if (ai.t >= R.recover) { ai.state = 'circle'; ai.t = 0; ai.wait = 0; ai.patience = rand(1.2, 2.6) / (1 + 0.1 * (this.level - 1)); }
    // рука с дубинкой: замах — над плечом, удар — вперёд и вниз, потом опускается
    const st = ai.state;
    let lean = -0.1;
    if (st === 'windup') { lean = 0.1; const q = smooth(Math.min(1, ai.t / (R.windup * 0.7))); setHand(ai.rh, p, 0.26 + 0.08 * q, -0.1 + 0.62 * q, -0.22 + 0.38 * q); a.rh = ai.rh; }
    else if (st === 'strike') { const q = Math.min(1, ai.t / R.swing) ** 1.3; setHand(ai.rh, p, 0.34 - 0.04 * q, 0.52 - 0.52 * q, 0.16 - 0.68 * q); a.rh = ai.rh; lean = -0.3; }
    else if (st === 'recover' && ai.t < 0.22) { setHand(ai.rh, p, 0.3, 0, -0.52); a.rh = ai.rh; lean = -0.2; }
    else a.rh = null;
    a.lh = null;
    a.pole[0] = 0.75; a.pole[1] = -0.45; a.pole[2] = 0.5;
    a.lean += (lean - a.lean) * Math.min(1, dt * 16);
    // дубинка (где она была кадр назад) дотянулась до игрока — попал
    if ((st === 'strike' || (st === 'recover' && ai.t < 0.05)) && !ai.struck) {
      baton(_a, _b, p);
      _c0[0] = head[0]; _c0[1] = head[1] - CFG.bodyH; _c0[2] = head[2]; _c1[0] = head[0]; _c1[1] = head[1] + 0.08; _c1[2] = head[2];
      if (segSeg(_a, _b, _c0, _c1, null) < R.reach * R.reach) { ai.struck = true; g.hurt(R.dmg, -p.dx, -p.dz); g.spark(_b, 0xffe060, 8, 3); }
    }
  }

  // ------------------------------------------------------------------ вышедший из боя

  outMove(p, dt) {
    const t = p.out, nx = p.dx / p.dist, nz = p.dz / p.dist;
    p.out += dt;
    p.wx = p.wz = 0;
    if (t < 0.55) { p.wx = -nx * 1.5; p.wz = -nz * 1.5; }      // пятится
  }

  outAct(p, dt) {
    const a = p.a, t = p.out, k0 = p.g.kneel, k = clamp((t - 0.6) / 0.75, 0, 1);
    if (k > k0) {
      // падает на колени: стопы на месте, тело — вперёд и вниз
      setKneel(p, k);
      const e = (u) => u * u * (3 - 2 * u), sh = (e(k) - e(k0)) * KNEEL_SHIFT;
      p.x += p.fx() * sh; p.z += p.fz() * sh;
      p.vx = p.vz = 0;
    }
    a.lean = -0.3 * k;
    a.slump += (0.35 + 0.5 * k - a.slump) * Math.min(1, dt * 6);
    a.roll = 0.035 * Math.sin(t * 1.4) * k;
    a.head = -0.25 * k;
    // целая рука зажимает рану
    const chest = p.parts[CHEST].M;
    a.rh = a.lh = null;
    if (!p.lost[0] && p.lost[1]) a.lh = tp(p.ai.lh, chest, 0.225, 0.11, -0.09);
    else if (!p.lost[1] && p.lost[0]) a.rh = tp(p.ai.rh, chest, -0.225, 0.11, -0.09);
  }

  // ------------------------------------------------------------------ солдат

  trooperMove(p, dt) {
    const ai = p.ai, T = CFG.trooper, g = this.game, nx = p.dx / p.dist, nz = p.dz / p.dist;
    p.wx = p.wz = 0;
    if (ai.dodgeT > 0) {
      // прыжок в сторону: скорость ведёт сам прыжок (присед — толчок — полёт — приземление)
      ai.dodgeT -= dt;
      const v = leapSpeed(p);
      p.wx = p.vx = ai.ddx * v; p.wz = p.vz = ai.ddz * v;
    } else if (g.state !== 'play') return;
    else if (p.pain > 0) { p.wx = -nx * 1.2; p.wz = -nz * 1.2; }      // ранен: пятится
    else if (p.dist > ai.range + 1.5 || (!ai.los && p.dist > 5)) {
      // бежит к игроку, издалека — по своей полосе дороги
      const k = clamp((p.dist - 8) / 25, 0, 1), tx = p.dx + (ai.lane - (p.x + p.dx)) * k, l = Math.hypot(tx, p.dz) || 1;
      p.wx = (tx / l) * T.speed; p.wz = (p.dz / l) * T.speed;
    } else if (p.dist < Math.min(ai.range - 4, 4.5)) { p.wx = -nx * 2; p.wz = -nz * 2; } else {
      ai.strafeT -= dt;
      if (ai.strafeT <= 0) { ai.strafeT = rand(1.2, 3); ai.strafe = [-1, 0, 0, 1][Math.floor(Math.random() * 4)]; }
      p.wx = -nz * ai.strafe * 1.6; p.wz = nx * ai.strafe * 1.6;
    }
  }

  trooperAct(p, dt) {
    const ai = p.ai, T = CFG.trooper, g = this.game, head = g.player.head, a = p.a;
    ai.losT -= dt;
    if (ai.losT <= 0) {
      ai.losT = 0.3;
      _A.x = p.x; _A.y = 1.45; _A.z = p.z; _B.x = head[0]; _B.y = head[1]; _B.z = head[2];
      ai.los = g.road.blocked(_A, _B) === Infinity;
    }
    const dodging = ai.dodgeT > 0;
    const can = g.state === 'play' && ai.los && p.dist < T.far && !dodging && p.pain <= 0;
    if (can) {
      if (ai.aim > 0) {
        ai.aim -= dt;
        if (ai.aim <= 0) this.fire(p);
      } else {
        ai.cool -= dt * (a.amt > 0.5 ? 0.55 : 1);
        if (ai.cool <= 0) { ai.aim = T.aimT; ai.cool = rand(T.cool[0], T.cool[1]) / (1 + 0.08 * (this.level - 1)); }
      }
    } else ai.aim = 0;
    // рука с пистолетом смотрит на игрока (в прыжке и от боли — нет); локоть — вниз, чтобы пистолет не заваливался
    a.pole[0] = 0.15; a.pole[1] = -1; a.pole[2] = 0.1;
    if (p.dist < T.far + 8 && g.state === 'play' && !dodging && p.pain <= 0) {
      tp(_a, p.parts[CHEST].M, 0.25, 0.25, 0);
      const ax = head[0] - _a[0], ay = head[1] - _a[1], az = head[2] - _a[2], l = Math.hypot(ax, ay, az) || 1;
      // запястье идёт к линии прицела не мгновенно
      const q = a.rh ? Math.min(1, dt * 14) : 1;
      for (let i = 0; i < 3; i++) { const t = _a[i] + ([ax, ay, az][i] / l) * 0.52; ai.rh[i] = a.rh ? ai.rh[i] + (t - ai.rh[i]) * q : t; }
      a.rh = ai.rh;
    } else a.rh = null;
    // раненый прижимает целую руку к ране
    a.lh = null;
    if (p.pain > 0 && p.lost[0] && !p.lost[1]) a.rh = tp(ai.rh, p.parts[CHEST].M, -0.19, 0.16, -0.1);
  }

  fire(p) {
    const g = this.game, T = CFG.trooper, head = g.player.head;
    muzzle(_a, p);
    let dx = head[0] - _a[0], dy = head[1] - _a[1], dz = head[2] - _a[2];      // в шлем: больше игрока ничем не задеть
    const l = Math.hypot(dx, dy, dz) || 1, s = T.spread * l;
    dx += rand(-s, s); dy += rand(-s, s) * 0.7; dz += rand(-s, s);
    const n = Math.hypot(dx, dy, dz) || 1;
    g.shots.bolt(_a[0], _a[1], _a[2], dx / n, dy / n, dz / n, T.boltSpeed, 'enemy', p);
    g.sfx.shot(Math.min(1, 14 / p.dist));
  }

  // Солдат отпрыгивает вбок от заряда: (sx, sz) — в какую сторону.
  dodge(p, sx, sz) {
    const ai = p.ai, T = CFG.trooper;
    if (Math.abs(p.x + sx * T.dodgeDist) > CFG.wallX - 0.5) { sx = -sx; sz = -sz; }
    ai.ddx = sx; ai.ddz = sz;
    ai.dodgeT = LEAP_T;
    startLeap(p, sx, sz, T.dodgeDist);
    ai.aim = 0;
  }

  // ------------------------------------------------------------------ рыцарь

  knightMove(p, dt) {
    const ai = p.ai, k = CFG.knight, g = this.game, nx = p.dx / p.dist, nz = p.dz / p.dist;
    p.wx = p.wz = 0;
    if (g.state !== 'play') return;
    const S = g.arms.saber;
    if (S.locked && S.lockedBy === p) return;      // клинки сцеплены — стоит
    if (ai.back > 0) { ai.back -= dt; p.wx = -nx * 4.2; p.wz = -nz * 4.2; return; }      // после своего удара отскакивает
    if (p.pain > 0.3) { p.wx = -nx * 2.2; p.wz = -nz * 2.2; return; }                    // ранен: отступает
    if (ai.state === 'run') {
      const z = Math.sin(g.now * 1.7 + ai.seed) * 1.3;
      p.wx = nx * k.speed - nz * z; p.wz = nz * k.speed + nx * z;
      if (p.dist < 3.2) { ai.state = 'duel'; ai.t = 0; }
    } else if (ai.state === 'duel') {
      ai.circleT -= dt;
      if (ai.circleT <= 0) { ai.circleT = rand(1.5, 3.5); ai.circle = -ai.circle; }
      const v = clamp((p.dist - k.duel) * 2.4, -2.6, k.speed * 0.85);
      p.wx = nx * v - nz * ai.circle * 0.5; p.wz = nz * v + nx * ai.circle * 0.5;
      if (p.dist > 5.5) ai.state = 'run';
    } else if (ai.state === 'tell' || ai.state === 'windup') {
      const v = clamp((p.dist - k.strike) * 5, -1.5, 3.8);
      p.wx = nx * v; p.wz = nz * v;
    } else if (ai.state === 'stagger' && ai.t < 0.3) { p.wx = -nx * 1.4; p.wz = -nz * 1.4; }
  }

  knightAct(p, dt) {
    const ai = p.ai, k = CFG.knight, g = this.game, S = g.arms.saber, a = p.a, staff = p.kind === 'staff';
    ai.t += dt;
    for (const b of ai.blades) { b.pa[0] = b.a[0]; b.pa[1] = b.a[1]; b.pa[2] = b.a[2]; b.pb[0] = b.b[0]; b.pb[1] = b.b[1]; b.pb[2] = b.b[2]; }
    a.lean += (-(ai.state === 'strike' ? 0.24 : ai.state === 'windup' ? -0.08 : 0) - a.lean) * Math.min(1, dt * 16);
    const st = ai.state;
    if (st === 'run' || st === 'duel') {
      this.guard(p, dt, 1);
      if (st === 'duel' && g.state === 'play') {
        ai.cool -= dt;
        // клинок игрока давит на блок — терпение уходит (и понемногу возвращается); кончилось — отбрасывает его
        // и тут же бьёт сам
        const bound = S.locked && S.lockedBy === p, free = this.attackers < this.maxAttackers();
        ai.bind = bound ? ai.bind + dt : Math.max(0, ai.bind - dt * 0.4);
        if (bound && ai.bind > CFG.bindT) { g.shove(p); ai.bind = 0; ai.cool = 0; if (free && p.dist < k.reach) this.attack(p, true); }
        // а так — только когда меч игрока ему не грозит
        else if (ai.cool <= 0 && p.dist < 2.5 && !bound && ai.calm > k.calm && free) this.attack(p, false);
      }
    } else if (st === 'tell') {
      // показывает, куда ударит, — в воздухе висит голограмма, — но пока закрыт; линия удара следит за игроком
      this.guard(p, dt, 1);
      this.plan(p);
      if (g.state !== 'play' || p.dist > k.reach) this.endAttack(p, 0.5);
      else if (!ai.fast && ((ai.threat && ai.md < 0.55) || (S.locked && S.lockedBy === p))) this.endAttack(p, 0.4);      // игрок бьёт сам — не до удара
      else if (ai.t >= ai.tellT) this.windup(p, k.windup * ai.tempo, 0);
    } else if (st === 'windup') {
      // замах: с этого мгновения он открыт, а линия удара уже не меняется
      const u = smooth(Math.min(1, ai.t / ai.W1));
      this.planPose(ai.plan, -k.wind, _tp, _td);
      for (let i = 0; i < 3; i++) { ai.hp[i] = ai.hp0[i] + (_tp[i] - ai.hp0[i]) * u; ai.hd[i] = ai.hd0[i] + (_td[i] - ai.hd0[i]) * u; }
      if (norm(ai.hd) < 1e-3) { ai.hd[0] = _td[0]; ai.hd[1] = _td[1]; ai.hd[2] = _td[2]; }
      if (ai.t >= ai.W) { ai.state = 'strike'; ai.t = 0; ai.struck = false; ai.parried = false; ai.striking = true; g.sfx.swing(); }
    } else if (st === 'strike') {
      const u = Math.min(1, ai.t / (k.swing * ai.tempo));
      ai.th = -k.wind + (k.wind + 0.95) * u ** 1.6;
      this.planPose(ai.plan, ai.th, ai.hp, ai.hd);
      ai.striking = u < 1;
      if (u >= 1) {
        if (staff && ai.combo < 1 && !ai.fast) {
          // второй клинок — сразу с другой стороны
          ai.combo++;
          ai.q = { sx: -ai.q.sx, hi: Math.random() < 0.7 ? 1 - ai.q.hi : ai.q.hi };
          this.windup(p, 0.24, 0.16);
        } else { this.endAttack(p, rand(k.cool[0], k.cool[1]) * ai.tempo); ai.back = 0.28; }
      }
    } else if (st === 'stagger') {
      if (ai.t < k.open) this.moveBlade(ai, ai.fp, ai.fd, dt, 2.2, false);
      else this.guard(p, dt, 0.8);
      if (ai.t >= k.stagger) { ai.state = 'duel'; ai.t = 0; ai.cool = rand(0.5, 1.2); }
    }
    // клинки
    const hp = ai.hp, hd = ai.hd, B = ai.blades;
    if (staff) {
      for (let i = 0; i < 3; i++) { B[0].a[i] = hp[i] + hd[i] * 0.14; B[0].b[i] = hp[i] + hd[i] * (0.14 + k.staffBlade); B[1].a[i] = hp[i] - hd[i] * 0.14; B[1].b[i] = hp[i] - hd[i] * (0.14 + k.staffBlade); }
    } else for (let i = 0; i < 3; i++) { B[0].a[i] = hp[i] + hd[i] * 0.13; B[0].b[i] = hp[i] + hd[i] * (0.13 + k.blade); }
    if (ai.first) { ai.first = false; for (const b of B) { b.pa[0] = b.a[0]; b.pa[1] = b.a[1]; b.pa[2] = b.a[2]; b.pb[0] = b.b[0]; b.pb[1] = b.b[1]; b.pb[2] = b.b[2]; } }
    for (const b of B) this.blades.push(b);
    // руки на рукояти: запястья чуть не доходят до неё (кулак — на ней)
    const chest = p.parts[CHEST].M;
    a.pole[0] = 0.6; a.pole[1] = -0.75; a.pole[2] = 0.25;
    for (let s = 0; s < 2; s++) {
      const t = s ? ai.rh : ai.lh, side = s ? 1 : -1, o = staff ? side * 0.11 : s ? 0.03 : -0.075;
      tp(_a, chest, side * 0.25, 0.25, 0);
      const x = hp[0] + hd[0] * o, y = hp[1] + hd[1] * o, z = hp[2] + hd[2] * o;
      const l = Math.hypot(x - _a[0], y - _a[1], z - _a[2]) || 1, q = Math.max(0, l - 0.055) / l;
      t[0] = _a[0] + (x - _a[0]) * q; t[1] = _a[1] + (y - _a[1]) * q; t[2] = _a[2] + (z - _a[2]) * q;
    }
    a.rh = ai.rh; a.lh = ai.lh;
  }

  // Расстояние от клинка a→b до оси тела рыцаря.
  saberDist(p, a, b, out = null) {
    _c0[0] = p.x; _c0[1] = 0.45; _c0[2] = p.z; _c1[0] = p.x; _c1[1] = HEIGHT - 0.07; _c1[2] = p.z;
    return Math.sqrt(segSeg(a, b, _c0, _c1, out));
  }

  // Меч игрока, каким рыцарь его видит — с опозданием late — и куда тот, по его прикидке, придёт. Берёт две позы
  // меча (late и late + 0.05 с назад), продолжает то же движение — перенос рукояти и поворот клинка — и ищет
  // первую позу, в которой клинок окажется у самого тела (или ближайшую к телу за k.see секунд). Пишет её в
  // _pa → _pb, ближайшие точки клинка и оси тела — в _ss; возвращает расстояние между ними (9 — меч не горит).
  // В ai.sd — где меч, по той же прикидке, сейчас.
  foresee(p, late) {
    const ai = p.ai, k = CFG.knight, S = this.game.arms.saber, now = this.game.now;
    if (!S.poseAt(now - late, _pa, _pb)) { ai.sd = ai.md = 9; ai.tipV = 0; return 9; }
    if (!S.poseAt(now - late - 0.05, _a, _b)) { ai.tipV = 0; ai.sd = ai.md = this.saberDist(p, _pa, _pb, _ss); return ai.sd; }
    // как быстро клинок поворачивается (скорость его конца относительно рукояти)
    ai.tipV = Math.hypot(_pb[0] - _pa[0] - _b[0] + _a[0], _pb[1] - _pa[1] - _b[1] + _a[1], _pb[2] - _pa[2] - _b[2] + _a[2]) / 0.05;
    let vx = (_pa[0] - _a[0]) / 0.05, vy = (_pa[1] - _a[1]) / 0.05, vz = (_pa[2] - _a[2]) / 0.05;
    const vl = Math.hypot(vx, vy, vz);
    if (vl > 10) { vx *= 10 / vl; vy *= 10 / vl; vz *= 10 / vl; }
    for (let i = 0; i < 3; i++) { _t[i] = _pb[i] - _pa[i]; _v[i] = _b[i] - _a[i]; }
    const len = norm(_t);
    norm(_v);
    cross(_n, _v, _t);
    const sn = norm(_n);
    let w = Math.asin(Math.min(1, sn));
    if (dot(_v, _t) < 0) w = Math.PI - w;
    w = Math.min(w / 0.05, 24);
    let best = 9;
    const steps = Math.ceil(k.see / 0.03);
    for (let i = 0; i <= steps; i++) {
      const tt = late + i * 0.03, c = Math.cos(w * tt), sn2 = Math.sin(w * tt);
      // клинок, повёрнутый вокруг _n на w·tt
      const dx = _t[0] * c + (_n[1] * _t[2] - _n[2] * _t[1]) * sn2, dy = _t[1] * c + (_n[2] * _t[0] - _n[0] * _t[2]) * sn2, dz = _t[2] * c + (_n[0] * _t[1] - _n[1] * _t[0]) * sn2;
      _qa[0] = _pa[0] + vx * tt; _qa[1] = _pa[1] + vy * tt; _qa[2] = _pa[2] + vz * tt;
      _qb[0] = _qa[0] + dx * len; _qb[1] = _qa[1] + dy * len; _qb[2] = _qa[2] + dz * len;
      const d = this.saberDist(p, _qa, _qb);
      if (i === 0) { ai.sd = d; for (let j = 0; j < 3; j++) { _a[j] = _qa[j]; _b[j] = _qb[j]; } }
      if (d < best) { best = d; for (let j = 0; j < 3; j++) { _ra[j] = _qa[j]; _rb[j] = _qb[j]; } }
      if (d < k.cover) break;
    }
    ai.md = best;
    pnOk = false;
    if (ai.tipV > 3 && best < k.cover) {
      // взмах идёт и до тела дойдёт. Плоскость, которую клинок заметает у тела: t × (скорость точки клинка)
      this.saberDist(p, _ra, _rb, _ss);
      const q = w * _ss.s * len;
      _u[0] = (_rb[0] - _ra[0]) / len; _u[1] = (_rb[1] - _ra[1]) / len; _u[2] = (_rb[2] - _ra[2]) / len;
      _pn[0] = _u[1] * vz - _u[2] * vy + _n[0] * q; _pn[1] = _u[2] * vx - _u[0] * vz + _n[1] * q; _pn[2] = _u[0] * vy - _u[1] * vx + _n[2] * q;
      pnOk = norm(_pn) > 0.5;
    } else {
      // взмаха нет. Тогда — откуда его ждать: меч из нынешней позы кратчайшим поворотом идёт к телу. Защита
      // встаёт на этом пути заранее: удар с места быстрее, чем рыцарь успел бы на него ответить
      for (let j = 0; j < 3; j++) _t[j] = _b[j] - _a[j];
      norm(_t);
      const cy = clamp(_a[1], 0.7, 1.45);
      _v[0] = p.x - _a[0]; _v[1] = cy - _a[1]; _v[2] = p.z - _a[2];
      const rl = norm(_v), between = Math.acos(clamp(dot(_t, _v), -1, 1)), stop = Math.asin(Math.min(1, k.cover / rl));
      cross(_pn, _t, _v);
      if (norm(_pn) > 1e-3 && between > stop && rl < len + 1.1) {
        const th = between - stop, c = Math.cos(th), sn2 = Math.sin(th);
        const dx = _t[0] * c + (_pn[1] * _t[2] - _pn[2] * _t[1]) * sn2, dy = _t[1] * c + (_pn[2] * _t[0] - _pn[0] * _t[2]) * sn2, dz = _t[2] * c + (_pn[0] * _t[1] - _pn[1] * _t[0]) * sn2;
        for (let j = 0; j < 3; j++) _ra[j] = _a[j];
        _rb[0] = _a[0] + dx * len; _rb[1] = _a[1] + dy * len; _rb[2] = _a[2] + dz * len;
        pnOk = true;
      } else for (let j = 0; j < 3; j++) { _ra[j] = _a[j]; _rb[j] = _b[j]; }
    }
    for (let j = 0; j < 3; j++) { _pa[j] = _ra[j]; _pb[j] = _rb[j]; }
    return this.saberDist(p, _pa, _pb, _ss);
  }

  // Защита: цель для рукояти и клинка — и шаг к ней. speed — доля обычной скорости.
  guard(p, dt, speed) {
    const ai = p.ai, k = CFG.knight, g = this.game, staff = p.kind === 'staff';
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    const mid = 0.45, tp = _tp, td = _td;
    const sd = this.foresee(p, ai.react), on = sd < 9;
    ai.threat = on && ((ai.tipV > 2.5 && ai.md < 0.9) || ai.sd < 0.45);      // меч игрока идёт на него
    ai.calm = ai.threat ? 0 : ai.calm + dt;
    if (ai.blind > 0) {
      // зевнул: какое-то время держит прежнюю защиту
      ai.blind -= dt;
      this.moveBlade(ai, ai.gtp, ai.gtd, dt, speed, staff);
      return;
    }
    if (on) {
      // клинки сцеплены — держит как есть; и так же, если его клинок уже стоит поперёк пути меча игрока
      const S = g.arms.saber;
      if (S.locked && S.lockedBy === p) return;
      if (sd < k.threat) for (const b of ai.blades) if (segSeg(b.a, b.b, _pa, _pb, _hold) < 0.01 && _hold.s > 0.28 && _hold.s < 0.92) return;
    }
    const bolt = g.shots.threat(p, k.boltSee);
    let has = false;
    if (bolt && !(on && sd < 0.9)) {
      // заряд: клинок встаёт поперёк его пути перед телом
      const sp = Math.hypot(bolt.vx, bolt.vy, bolt.vz) || 1;
      _u[0] = bolt.vx / sp; _u[1] = bolt.vy / sp; _u[2] = bolt.vz / sp;
      const along = Math.max(0, (p.x - bolt.x) * _u[0] + (1.2 - bolt.y) * _u[1] + (p.z - bolt.z) * _u[2] - 0.5);
      _g[0] = bolt.x + _u[0] * along; _g[1] = clamp(bolt.y + _u[1] * along, 0.5, 1.9); _g[2] = bolt.z + _u[2] * along;
      const d = dot(ai.hd, _u);
      _gd[0] = ai.hd[0] - _u[0] * d; _gd[1] = ai.hd[1] - _u[1] * d; _gd[2] = ai.hd[2] - _u[2] * d;
      if (norm(_gd) < 0.2) { cross(_gd, _u, UP); norm(_gd); }
      has = true;
    } else if (on && sd < k.threat) {
      // меч: клинок встаёт поперёк и ему, и направлению, с которого он идёт
      _u[0] = _ss.b[0] - _ss.a[0]; _u[1] = _ss.b[1] - _ss.a[1]; _u[2] = _ss.b[2] - _ss.a[2];
      if (norm(_u) < 1e-3) { _u[0] = -fx; _u[1] = 0; _u[2] = -fz; }
      _t[0] = _pb[0] - _pa[0]; _t[1] = _pb[1] - _pa[1]; _t[2] = _pb[2] - _pa[2];
      const len = norm(_t) || 1;
      if (sd < k.cover + 0.06) {
        // меч вот-вот дойдёт до тела: встречает его ближе к руке игрока — оттуда короче путь к удару с другой стороны
        const q = Math.max(Math.min(_ss.s, 0.25 / len), _ss.s - k.inner / len);
        for (let i = 0; i < 3; i++) _g[i] = _pa[i] + (_pb[i] - _pa[i]) * q;
      } else for (let i = 0; i < 3; i++) _g[i] = _ss.b[i] - _u[i] * k.guardR;
      // удар с новой стороны рыцарь иногда «зевает»
      if (dot(_u, ai.gu) < 0.3 && g.now - ai.slipAt > 0.45) {
        ai.slipAt = g.now;
        if (Math.random() < ai.slip) { ai.blind = k.slipT; ai.gu[0] = _u[0]; ai.gu[1] = _u[1]; ai.gu[2] = _u[2]; this.moveBlade(ai, ai.gtp, ai.gtd, dt, speed, staff); return; }
      }
      ai.gu[0] = _u[0]; ai.gu[1] = _u[1]; ai.gu[2] = _u[2];
      if (pnOk) { _gd[0] = _pn[0]; _gd[1] = _pn[1]; _gd[2] = _pn[2]; } else {
        cross(_gd, _t, _u);
        if (norm(_gd) < 0.25) { cross(_gd, UP, _u); if (norm(_gd) < 0.2) { _gd[0] = rx; _gd[1] = 0; _gd[2] = rz; } }
      }
      // из двух направлений — то, до которого рукояти и клинку ближе идти (перекидывать клинок на другую сторону —
      // долго), и немного — то, при котором рукоять ближе к рукам
      const hx = p.x + fx * 0.3 + rx * 0.1, hy = 0.9, hz = p.z + fz * 0.3 + rz * 0.1, hp = ai.hp;
      const turn = staff ? 0 : 0.35 * dot(_gd, ai.hd);
      let d1 = -turn, d2 = turn;
      for (let i = 0; i < 2; i++) {
        const q = i ? mid : -mid, x = _g[0] + _gd[0] * q, y = _g[1] + _gd[1] * q, z = _g[2] + _gd[2] * q;
        const c = Math.hypot(x - hp[0], y - hp[1], z - hp[2]) + 0.3 * Math.hypot(x - hx, y - hy, z - hz);
        if (i) d2 += c; else d1 += c;
      }
      if (d2 < d1) { _gd[0] = -_gd[0]; _gd[1] = -_gd[1]; _gd[2] = -_gd[2]; }
      has = true;
    }
    if (has) {
      // рукоять — на прямой клинка там, куда рука дотянется (место встречи — от трети до трёх четвертей клинка)
      const sx = p.x + rx * 0.2, sy = 1.38, sz = p.z + rz * 0.2;
      const m = clamp((_g[0] - sx) * _gd[0] + (_g[1] - sy) * _gd[1] + (_g[2] - sz) * _gd[2], 0.32, 0.7);
      tp[0] = _g[0] - _gd[0] * m; tp[1] = _g[1] - _gd[1] * m; tp[2] = _g[2] - _gd[2] * m;
      // …не дальше вытянутой руки и не за спиной
      let ox = tp[0] - sx, oy = tp[1] - sy, oz = tp[2] - sz;
      const f = ox * fx + oz * fz;
      if (f < 0.18) { ox += fx * (0.18 - f); oz += fz * (0.18 - f); }
      const l = Math.hypot(ox, oy, oz);
      if (l > 0.66) { ox *= 0.66 / l; oy *= 0.66 / l; oz *= 0.66 / l; }
      tp[0] = sx + ox; tp[1] = Math.max(0.45, sy + oy); tp[2] = sz + oz;
      // клинок всё равно проходит через нужную точку
      td[0] = _g[0] - tp[0]; td[1] = _g[1] - tp[1]; td[2] = _g[2] - tp[2];
      if (norm(td) < 0.15) { td[0] = _gd[0]; td[1] = _gd[1]; td[2] = _gd[2]; }
    } else if (staff) {
      tp[0] = p.x + fx * 0.42; tp[1] = 1.15; tp[2] = p.z + fz * 0.42;
      td[0] = rx * 0.8; td[1] = 0.6; td[2] = rz * 0.8; norm(td);
    } else {
      tp[0] = p.x + fx * 0.38 + rx * 0.12; tp[1] = 1.05; tp[2] = p.z + fz * 0.38 + rz * 0.12;
      td[0] = fx * 0.35 - rx * 0.15; td[1] = 0.9; td[2] = fz * 0.35 - rz * 0.15; norm(td);
    }
    for (let i = 0; i < 3; i++) { ai.gtp[i] = tp[i]; ai.gtd[i] = td[i]; }
    this.moveBlade(ai, tp, td, dt, speed, staff);
  }

  // Рукоять и клинок идут к цели не быстрее своих скоростей. flip — у посоха оба конца равны.
  moveBlade(ai, tp, td, dt, speed, flip) {
    const hp = ai.hp, hd = ai.hd;
    let dx = tp[0] - hp[0], dy = tp[1] - hp[1], dz = tp[2] - hp[2];
    const l = Math.hypot(dx, dy, dz), step = ai.hiltSpeed * speed * dt;
    if (l > step) { dx *= step / l; dy *= step / l; dz *= step / l; }
    hp[0] += dx; hp[1] += dy; hp[2] += dz;
    let c = dot(hd, td), sx = 1;
    if (flip && c < 0) { c = -c; sx = -1; }
    const ang = Math.acos(clamp(c, -1, 1)), max = ai.turnSpeed * speed * dt;
    if (ang < 1e-4) return;
    if (ang <= max) { hd[0] = td[0] * sx; hd[1] = td[1] * sx; hd[2] = td[2] * sx; return; }
    if (ang > 3.1) { hd[0] += 0.05; hd[1] += 0.03; norm(hd); return; }      // строго назад: сначала чуть в сторону
    const s = max / ang, sn = Math.sin(ang), k0 = Math.sin((1 - s) * ang) / sn, k1 = (Math.sin(s * ang) / sn) * sx;
    hd[0] = hd[0] * k0 + td[0] * k1; hd[1] = hd[1] * k0 + td[1] * k1; hd[2] = hd[2] * k0 + td[2] * k1;
    norm(hd);
  }

  // ---- атака

  // fast — сразу после того, как отбросил клинок игрока: показывает удар совсем недолго.
  attack(p, fast) {
    const ai = p.ai, k = CFG.knight;
    // сторона: одна из четырёх, не та же, что в прошлый раз
    let q;
    do q = Math.floor(Math.random() * 4); while (q === ai.lastQ);
    ai.lastQ = q;
    ai.q = { sx: q & 1 ? 1 : -1, hi: q & 2 ? 1 : 0 };
    ai.combo = 0;
    ai.token = true;
    this.attackers++;
    ai.state = 'tell'; ai.t = 0;
    ai.fast = fast;
    ai.tellT = (fast ? k.tellFast : k.tell) * ai.tempo;
    ai.striking = false; ai.struck = false; ai.parried = false;
    this.plan(p);
    this.game.onTell(p);
  }

  windup(p, move, hold) {
    const ai = p.ai;
    ai.state = 'windup'; ai.t = 0;
    ai.W1 = move; ai.W = move + hold;
    ai.striking = false; ai.struck = false; ai.parried = false;
    for (let i = 0; i < 3; i++) { ai.hp0[i] = ai.hp[i]; ai.hd0[i] = ai.hd[i]; }
    this.plan(p);
  }

  endAttack(p, cool) {
    const ai = p.ai;
    this.release(p);
    ai.state = 'duel'; ai.t = 0; ai.cool = cool; ai.plan = null;
  }

  // Линия удара — по тому, где игрок сейчас. sx: +1 — по левому боку игрока, −1 — по правому; hi — в плечо, иначе в бедро.
  plan(p) {
    const ai = p.ai, head = this.game.player.head, sx = ai.q.sx, hi = ai.q.hi;
    const fx = p.dx / p.dist, fz = p.dz / p.dist;
    const lx = -fz, lz = fx;                 // левая сторона игрока, если он стоит лицом к рыцарю
    const pl = ai.plan || (ai.plan = { T: [0, 0, 0], H: [0, 0, 0], b0: [0, 0, 0], m: [0, 0, 0], f: [0, 0, 0], hi: 0 });
    pl.hi = hi;
    pl.f[0] = fx; pl.f[1] = 0; pl.f[2] = fz;
    pl.T[0] = head[0] + lx * sx * 0.17; pl.T[1] = head[1] - (hi ? 0.24 : 0.74); pl.T[2] = head[2] + lz * sx * 0.17;
    pl.H[0] = p.x + fx * 0.5 + lx * sx * 0.12; pl.H[1] = Math.min(hi ? 1.32 : 1.02, pl.T[1] + (hi ? 0.1 : 0.25)); pl.H[2] = p.z + fz * 0.5 + lz * sx * 0.12;
    for (let i = 0; i < 3; i++) pl.b0[i] = pl.T[i] - pl.H[i];
    norm(pl.b0);
    // куда клинок движется в момент удара: сверху — вниз наискось, снизу — вбок и чуть вверх
    _v[0] = -lx * sx * (hi ? 0.55 : 0.86); _v[1] = hi ? -0.83 : 0.3; _v[2] = -lz * sx * (hi ? 0.55 : 0.86);
    const d = dot(_v, pl.b0);
    for (let i = 0; i < 3; i++) pl.m[i] = _v[i] - pl.b0[i] * d;
    norm(pl.m);
  }

  // Рукоять и клинок на угле th от момента удара (минус — до него).
  planPose(pl, th, pos, dir) {
    const c = Math.cos(th), s = Math.sin(th), w = clamp(-th / CFG.knight.wind, 0, 1);
    for (let i = 0; i < 3; i++) {
      pos[i] = pl.H[i] + pl.m[i] * 0.2 * s - pl.f[i] * 0.15 * w;
      dir[i] = pl.b0[i] * c + pl.m[i] * s;
    }
    if (pl.hi) pos[1] += 0.12 * w;
  }

  // Удар рыцаря принят на меч игрока: клинок отлетает назад, рыцарь на время открыт.
  parried(p) {
    const ai = p.ai;
    if (ai.state !== 'strike') return;
    this.planPose(ai.plan, ai.th - 1.15, ai.fp, ai.fd);
    this.release(p);
    ai.parried = true;
    ai.state = 'stagger'; ai.t = 0;
  }

  // ------------------------------------------------------------------ отрисовка

  // Рукояти мечей и огоньки на дулах — коробками; клинки и голограммы ударов — в пачку клинков.
  draw(pieces, glow, blades, now) {
    const k = CFG.knight;
    for (const p of this.list) {
      const ai = p.ai;
      if (p.kind === 'runner') {
        // конец дубинки светится; перед ударом — ярко
        if (!p.parts[HAND_R].gone && !p.lost[1] && p.dist < 40) {
          baton(_a, _b, p);
          M[12] = _b[0]; M[13] = _b[1]; M[14] = _b[2];
          const hot = ai.state === 'windup' || ai.state === 'strike', sz = hot ? 0.075 : 0.04;
          glow.put(M, 0, 0, 0, sz, sz, sz, HOT[0], HOT[1], HOT[2], hot ? 1.8 : 0.9);
        }
        continue;
      }
      if (p.kind === 'trooper') {
        if (ai.aim > 0) { muzzle(_a, p); M[12] = _a[0]; M[13] = _a[1]; M[14] = _a[2]; const s = 0.04 + 0.04 * (1 - ai.aim / CFG.trooper.aimT); glow.put(M, 0, 0, 0, s, s, s, 1, 0.25, 0.15, 1.6); }
        continue;
      }
      if (!ai.blades.length) continue;
      const staff = p.kind === 'staff', hp = HILTS[p.kind];
      frame(F, ai.hp, ai.hd);
      pieces.poly(hp.main, F, now);
      for (const d of hp.decor) pieces.poly(d, F, now);
      for (const b of ai.blades) blades.blade(b.a, b.b, RED_RGB, 1);
      // голограмма: где клинок пройдёт перед телом игрока
      if (ai.plan && (ai.state === 'tell' || ai.state === 'windup' || (ai.state === 'strike' && ai.th < k.ghost))) {
        const pulse = 0.75 + 0.25 * Math.sin(now * 22);
        for (let i = 0; i < 3; i++) {
          const th = k.ghost - i * 0.3;
          if (ai.state === 'strike' && th < ai.th) continue;
          this.planPose(ai.plan, th, _tp, _td);
          for (let j = 0; j < 3; j++) { _a[j] = _tp[j] + _td[j] * 0.13; _b[j] = _tp[j] + _td[j] * (0.13 + (staff ? k.staffBlade : k.blade)); }
          blades.blade(_a, _b, GHOST, (i ? 0.5 - i * 0.16 : 1.15) * pulse, true);
        }
      }
    }
  }
}

// Цель для запястья — в осях груди человека p.
function setHand(o, p, x, y, z) { return tp(o, p.parts[CHEST].M, x, y, z); }

const M = new Float64Array(16), F = new Float64Array(16);
M[0] = M[5] = M[10] = M[15] = 1;

// Матрица с осью Y вдоль d и началом в p.
export function frame(e, p, d) {
  let xx, xy, xz;
  if (Math.abs(d[1]) < 0.9) { xx = -d[2]; xy = 0; xz = d[0]; } else { xx = 0; xy = d[2]; xz = -d[1]; }
  const l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  return basis(e, xx, xy, xz, d[0], d[1], d[2], xy * d[2] - xz * d[1], xz * d[0] - xx * d[2], xx * d[1] - xy * d[0], p[0], p[1], p[2]);
}
