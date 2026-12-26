import * as THREE from 'three';
import { CFG, COLORS } from './config.js';
import { tp, td, norm, cross, basis } from './mat.js';
import { lin } from './people.js';
import { hiltGeo, bowGeo, handGeo, prop, show } from './models.js';

// Снаряжение игрока: световой меч на поясе с одной стороны, метательные ножи — с другой, лук со стрелами за
// спиной.
//
// В шлеме вещь берут хватом: рука у бедра (или за плечом) — сжать, и вещь в руке, пока хват зажат; отпустил —
// она снова на поясе. Нож бросают: отпускают хват на взмахе, и он летит туда, куда шла рука (на поясе тут же
// следующий). Быстрый взмах пустой руки рядом с врагом сбивает его с ног (enemies.shove). Лук держит одна рука, стрелу из-за плеча достаёт другая (тоже хватом), подносит к
// тетиве, оттягивает и отпускает. На экране вещи выбирают клавишами, меч рубит по щелчку мыши и встаёт в блок
// по правой кнопке.
//
// Вещи и руки в перчатках — меши из models.js: кисть сжата на том, что держит, и раскрыта, когда пуста.
//
// Меч здесь — только «где рука»: настоящий клинок (ra → rb). Где клинок оказался на самом деле (a → b) —
// он останавливается о меч рыцаря — решает game.js.

const TILT = new THREE.Matrix4().makeRotationX(-50 * Math.PI / 180);      // предмет в кулаке: его ось — вдоль рукояти контроллера
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _v = new THREE.Vector3();
const _p = [0, 0, 0], _d = [0, 0, 0], _q = [0, 0, 0], _n = [0, 0, 0], _x = [0, 0, 0], _y = [0, 0, 0], _z = [0, 0, 0];
const E = new Float64Array(16);

const TIP_Y = 0.56, TIP_Z = 0.075, STRING = 0xe8e2cc;

// Скорость точки по её последним положениям (за последние ~60 мс): o = { hist: [], v: [0, 0, 0] }.
function track(o, t, x, y, z) {
  const h = o.hist, v = o.v, e = h.length >= 10 ? h.shift() : { t: 0, x: 0, y: 0, z: 0 };
  e.t = t; e.x = x; e.y = y; e.z = z;
  h.push(e);
  let k = h.length - 1;
  while (k > 0 && t - h[k].t < 0.055) k--;
  const q = h[k], d = t - q.t;
  if (d < 1e-4) { v[0] = v[1] = v[2] = 0; return; }
  v[0] = (x - q.x) / d; v[1] = (y - q.y) / d; v[2] = (z - q.z) / d;
  // рывок на десятки метров в секунду — это игрока переставили, а не взмах
  if (Math.hypot(v[0], v[1], v[2]) > 40) { v[0] = v[1] = v[2] = 0; h.length = 0; }
}

// Рука за плечом: позади головы, не ниже лопатки (как в frontier).
function overShoulder(pos, head, yaw) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const rx = pos.x - head[0], rz = pos.z - head[2];
  const back = rx * sin + rz * cos, sideways = rx * cos - rz * sin, up = pos.y - head[1];
  return back > 0.02 && back < 0.5 && Math.abs(sideways) < 0.5 && up > -0.42 && up < 0.3;
}

export class Arms {
  constructor(game) {
    this.game = game;
    this.h = [0, 1].map((i) => ({ item: null, zone: '', F: new THREE.Matrix4(), on: false, left: i === 1, pos: new THREE.Vector3(), hist: [], v: [0, 0, 0], shoveT: 0 }));
    this.headV = { hist: [], v: [0, 0, 0] };
    this.saber = {
      held: -1, len: 0, on: false, shortT: 0, fresh: true, locked: false, lockedBy: null, lockEb: null, lockN: [0, 0, 0], lockS: 0, lockK: 0, lag: false, lagBy: null, bind: 0, rgb: lin(COLORS[0].hex), hex: COLORS[0].hex,
      a: [0, 0, 0], b: [0, 1, 0], pa: [0, 0, 0], pb: [0, 1, 0], ra: [0, 0, 0], rb: [0, 1, 0], hist: [],
      // Где был клинок в момент t: пишет концы в A и B, возвращает, был ли меч в руке.
      poseAt(t, A, B) {
        const h = this.hist;
        for (let i = h.length - 1; i >= 0; i--) {
          if (h[i].t <= t || i === 0) { const e = h[i]; A[0] = e.a[0]; A[1] = e.a[1]; A[2] = e.a[2]; B[0] = e.b[0]; B[1] = e.b[1]; B[2] = e.b[2]; return e.on; }
        }
        return false;
      },
      record(t) {
        const h = this.hist;
        let e = h.length > 70 ? h.shift() : { t: 0, a: [0, 0, 0], b: [0, 0, 0], on: false };
        e.t = t; e.on = this.held >= 0;      // рыцарь следит и за погасшим мечом в руке: тот может зажечься
        e.a[0] = this.a[0]; e.a[1] = this.a[1]; e.a[2] = this.a[2]; e.b[0] = this.b[0]; e.b[1] = this.b[1]; e.b[2] = this.b[2];
        h.push(e);
      },
    };
    this.knife = { held: -1, cool: 0, M: new THREE.Matrix4() };
    this.bow = { held: -1, nocked: false, pull: 0, power: 0, twang: 0, drawT: 0, base: new THREE.Matrix4(), G: new THREE.Matrix4(), ap: new THREE.Vector3() };
    this.arrows = CFG.arrows;
    this.side = 1;            // на каком боку меч: +1 — справа
    this.beltYaw = 0;
    this.hip = [[0, 0, 0], [0, 0, 0]];      // меч, ножи — в мире
    this.vr = false;
    // экран
    this.desk = { item: null, swing: 0, ang: 0, n: 0, mx: 0, my: 0, guard: false, hp: [0.26, -0.3, -0.5], hd: [-0.25, 0.85, -0.45] };
    this.F = new Float64Array(16);          // рукоять меча, как она нарисована
    this.jamT = 0;
    // меши вещей и рук (models.js): кисть — правая и левая, сжатая и раскрытая
    const scene = game.scene;
    const metal = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: 0x505050 }), soft = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.mHilt = prop(scene, hiltGeo(), metal);
    this.mBow = prop(scene, bowGeo(), soft);
    this.mHand = [1, -1].map((side) => [prop(scene, handGeo(side, false), soft), prop(scene, handGeo(side, true), soft)]);      // [правая, левая][раскрытая, сжатая]
  }

  // Кисть: left — левая, grip — сжата на предмете; e — её матрица.
  hand(left, grip, e) { show(this.mHand[left ? 1 : 0][grip ? 1 : 0], e); }

  setColor(hex) { this.saber.hex = hex; this.saber.rgb = lin(hex); }

  // Новый круг или смерть: всё на поясе.
  reset() {
    for (const st of this.h) st.item = null;
    const S = this.saber, B = this.bow;
    S.held = -1; S.len = 0; S.on = false; S.shortT = 0; S.fresh = true; S.locked = false; S.lockedBy = null; S.hist.length = 0;
    this.knife.held = -1; this.knife.cool = 0;
    B.held = -1; B.nocked = false; B.pull = B.power = B.drawT = 0;
    this.desk.item = null; this.desk.swing = 0;
    this.arrows = CFG.arrows;
  }

  // Клинок гаснет на shortT секунд: рыцарь отбросил его от своего блока.
  short() {
    const S = this.saber;
    if (S.shortT > 0) return;
    S.shortT = CFG.shortT;
    S.on = false;
    S.locked = false; S.lockedBy = null; S.lockEb = null; S.lag = false; S.fresh = true;
    this.game.sfx.retract();
    if (S.held >= 0 && S.held < 2) this.game.hooks.pulse(S.held, 1, 120);
  }

  update(dt, ctl) {
    const g = this.game, S = this.saber, K = this.knife, B = this.bow, play = g.state === 'play';
    this.vr = ctl.vr;
    if (K.cool > 0) K.cool -= dt;
    if (B.twang > 0) B.twang -= dt;
    if (S.shortT > 0) S.shortT -= dt;
    if (!play) {
      if (S.held >= 0 || K.held >= 0 || B.held >= 0) { const c = S.rgb, hex = S.hex, a = this.arrows; this.reset(); S.rgb = c; S.hex = hex; this.arrows = a; }
    } else if (ctl.vr) this.headset(dt, ctl); else this.screen(dt, ctl);
    // клинок выдвигается и убирается
    const was = S.len;
    S.len = Math.max(0, Math.min(1, S.len + (S.held >= 0 ? dt : -dt) / 0.14));
    if (S.held < 0 && was > 0 && S.len === 0) S.fresh = true;
    // вплотную к рыцарю или поперёк его клинка меч не зажечь: иначе блок обходился бы выключателем
    const want = play && S.held >= 0 && S.len > 0.5 && S.shortT <= 0;
    if (want && !S.on && !g.clear(S.ra, S.rb)) {
      S.len = Math.min(S.len, 0.3); S.fresh = true;
      if (g.now - this.jamT > 0.25) { this.jamT = g.now; g.sfx.sizzle(); if (S.held < 2) g.hooks.pulse(S.held, 0.4, 30); }
    } else S.on = want;
    if (!want) S.on = false;
    if (!S.on) { S.locked = false; S.lockedBy = null; S.lockEb = null; S.lag = false; S.bind = 0; }
  }

  // ------------------------------------------------------------------ шлем

  headset(dt, ctl) {
    const g = this.game, S = this.saber, K = this.knife, B = this.bow, head = g.player.head, hooks = g.hooks, sfx = g.sfx;
    track(this.headV, g.now, head[0], head[1], head[2]);
    // пояс поворачивается за головой, когда та ушла далеко в сторону, и понемногу всегда
    let dy = ctl.yaw - this.beltYaw;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    if (Math.abs(dy) > CFG.beltLag) this.beltYaw += dy - Math.sign(dy) * CFG.beltLag;
    else this.beltYaw += Math.sign(dy) * Math.min(Math.abs(dy), dt * 0.5);
    const yaw = this.beltYaw, rx = Math.cos(yaw), rz = -Math.sin(yaw), fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    for (let i = 0; i < 2; i++) {
      const s = (i ? -1 : 1) * this.side, hp = this.hip[i];
      hp[0] = head[0] + rx * s * CFG.hipSide + fx * CFG.hipFwd; hp[1] = Math.max(0.35, head[1] - CFG.hipDown); hp[2] = head[2] + rz * s * CFG.hipSide + fz * CFG.hipFwd;
    }
    for (let i = 0; i < 2; i++) {
      const hand = ctl.hands[i], st = this.h[i], other = this.h[1 - i];
      st.on = hand.on;
      st.left = hand.left ?? i === 1;
      if (!hand.on) { if (st.item) this.drop(i); st.zone = ''; st.hist.length = 0; continue; }
      st.F.copy(hand.m).multiply(TILT);
      st.pos.copy(hand.pos);
      const pos = hand.pos;
      track(st, g.now, pos.x, pos.y, pos.z);
      if (st.shoveT > 0) st.shoveT -= dt;
      // рука держится за перекладину над провалом: ей не до вещей
      if (g.climb.grab[i]) { if (st.item) this.drop(i); st.zone = ''; continue; }
      // что под рукой
      let zone = '';
      if (!st.item) {
        const near = (hp) => Math.hypot(pos.x - hp[0], pos.y - hp[1], pos.z - hp[2]) < CFG.grabR;
        if (B.held === 1 - i && B.nocked && other.item === 'bow' && pos.distanceTo(this.stringAt(_v)) < CFG.bowNock) zone = 'string';
        else if (S.held < 0 && near(this.hip[0])) zone = 'saber';
        else if (K.held < 0 && K.cool <= 0 && near(this.hip[1])) zone = 'knife';
        else if (overShoulder(pos, head, ctl.yaw)) zone = B.held < 0 ? 'bow' : B.held === 1 - i && !B.nocked && this.arrows > 0 ? 'arrow' : '';
      }
      if (zone !== st.zone) { st.zone = zone; if (zone) hooks.pulse(i, 0.3, 20); }
      // стрелу и тетиву держит и хват, и курок
      const arrowHand = st.item === 'arrow' || st.item === 'string' || zone === 'arrow' || zone === 'string';
      const down = hand.grip || (arrowHand && hand.trig), edge = hand.gripDown || (arrowHand && hand.trigDown);
      if (edge && !st.item && zone) {
        st.item = zone; st.zone = '';
        hooks.pulse(i, 0.7, 40);
        if (zone === 'saber') { S.held = i; S.fresh = true; sfx.ignite(); }
        else if (zone === 'knife') { K.held = i; sfx.grab(); }
        else if (zone === 'bow') { B.held = i; B.nocked = false; B.pull = B.power = 0; sfx.grab(); }
        else sfx.grab();
      } else if (!down && st.item) this.drop(i);
      // толчок: пустая рука быстро идёт рядом с врагом (скорость — относительно головы: шаг стиком не в счёт)
      if (!st.item && st.shoveT <= 0 && !g.climb.hang) {
        const hv = this.headV.v, vx = st.v[0] - hv[0], vy = st.v[1] - hv[1], vz = st.v[2] - hv[2];
        if (Math.hypot(vx, vy, vz) > CFG.shove.speed) {
          const r = g.enemies.shove(pos.x, pos.y, pos.z, vx, vz);
          if (r) { st.shoveT = 0.3; hooks.pulse(i, r > 1 ? 1 : 0.45, r > 1 ? 90 : 40); }
        }
      }
    }
    // меч
    if (S.held >= 0) {
      const e = this.h[S.held].F.elements;
      tp(S.ra, e, 0, CFG.hilt, 0); tp(S.rb, e, 0, CFG.hilt + CFG.blade * Math.max(0.02, S.len), 0);
    }
    // нож — в кулаке, клинком вверх
    if (K.held >= 0) K.M.copy(this.h[K.held].F);
    // лук
    if (B.held >= 0) {
      const ai = 1 - B.held, st = this.h[ai], ah = ctl.hands[ai];
      B.base.copy(this.h[B.held].F);
      this.placeBow(st.item === 'string' && ah.on ? ah.pos : null);
      if (st.item === 'arrow') {
        B.ap.copy(ah.pos);
        if (ah.pos.distanceTo(this.stringAt(_v)) < CFG.bowNock) { B.nocked = true; st.item = 'string'; sfx.nock(); hooks.pulse(ai, 0.7, 40); hooks.pulse(B.held, 0.4, 30); }
      }
      if (st.item === 'string') {
        _v.setFromMatrixPosition(B.base);
        const pull = Math.min(0.62, Math.max(0, ah.pos.distanceTo(_v) - CFG.bowRest));
        if (Math.floor(pull / 0.06) !== Math.floor(B.pull / 0.06)) hooks.pulse(ai, 0.25 + 0.5 * B.power, 14);
        B.pull = pull;
        B.power = Math.min(1, pull / CFG.bowPull);
        this.placeBow(ah.pos);
      } else if (!B.nocked) B.pull = B.power = 0;
    }
  }

  // Рука i отпустила то, что держала.
  drop(i) {
    const st = this.h[i], S = this.saber, K = this.knife, B = this.bow, sfx = this.game.sfx, other = this.h[1 - i];
    const item = st.item;
    st.item = null;
    if (item === 'saber') { S.held = -1; sfx.retract(); }
    else if (item === 'knife') { K.held = -1; if (!st.on || !this.throw(i)) sfx.grab(); }
    else if (item === 'bow') { B.held = -1; B.nocked = false; B.pull = B.power = 0; if (other.item === 'arrow' || other.item === 'string') other.item = null; sfx.grab(); }
    else if (item === 'string') {
      // тетива отпущена: слабо натянутая — стрела остаётся на ней
      if (B.power >= CFG.bowMin && B.held >= 0 && st.on) {
        _v.setFromMatrixPosition(B.base);
        const p = st.pos, l = _v.distanceTo(p) || 1;
        this.loose(p.x, p.y, p.z, (_v.x - p.x) / l, (_v.y - p.y) / l, (_v.z - p.z) / l, B.power);
        this.game.hooks.pulse(B.held, 0.5 + 0.4 * B.power, 50);
        this.game.hooks.pulse(i, 0.3, 25);
      }
      B.pull = B.power = 0;
    }
  }

  // Тетива в покое — в мире.
  stringAt(out) { return out.set(0, 0, CFG.bowRest).applyMatrix4(this.bow.G); }

  // Лук: в руке; пока тетиву тянут — нос на линии двух рук.
  placeBow(off) {
    const B = this.bow;
    if (off) {
      _v.setFromMatrixPosition(B.base);
      const e = B.base.elements;
      _z[0] = off.x - _v.x; _z[1] = off.y - _v.y; _z[2] = off.z - _v.z;
      if (norm(_z) > 0.04) {
        _y[0] = e[4]; _y[1] = e[5]; _y[2] = e[6];
        cross(_x, _y, _z);
        if (norm(_x) < 1e-2) { _x[0] = e[0]; _x[1] = e[1]; _x[2] = e[2]; }
        cross(_y, _z, _x);
        B.G.set(_x[0], _y[0], _z[0], _v.x, _x[1], _y[1], _z[1], _v.y, _x[2], _y[2], _z[2], _v.z, 0, 0, 0, 1);
        return;
      }
    }
    B.G.copy(B.base);
  }

  // Хват отпущен с ножом в руке i: на взмахе нож летит туда, куда шла рука, — и тем быстрее, чем быстрее она
  // шла. Возвращает false, если рука почти стояла: нож просто вернулся на пояс.
  throw(i) {
    const st = this.h[i], g = this.game, v = st.v, sp = Math.hypot(v[0], v[1], v[2]);
    if (sp < CFG.knifeMin || g.state !== 'play') return false;
    tp(_p, st.F.elements, 0, 0.08, 0);
    _d[0] = v[0] / sp; _d[1] = v[1] / sp; _d[2] = v[2] / sp;
    const speed = Math.min(CFG.knifeMax, CFG.knifeBase + sp * CFG.knifeBoost);
    g.aim(_p, _d, speed);
    g.shots.knife(_p[0], _p[1], _p[2], _d[0], _d[1], _d[2], speed);
    g.sfx.toss(Math.min(1, speed / 22));
    g.hooks.pulse(i, 0.6, 40);
    this.knife.cool = 0.12;
    return true;
  }

  // Стрела с тетивы.
  loose(x, y, z, dx, dy, dz, power) {
    const B = this.bow, g = this.game;
    B.nocked = false;
    if (this.arrows < 1) return;
    this.arrows--;
    g.shots.arrow(x, y, z, dx, dy, dz, CFG.arrowSpeed * (0.3 + 0.7 * power));
    g.sfx.twang(power);
    B.twang = 0.25;
  }

  // ------------------------------------------------------------------ экран

  screen(dt, ctl) {
    const g = this.game, S = this.saber, K = this.knife, B = this.bow, D = this.desk, cam = g.camera.matrixWorld.elements, sfx = g.sfx;
    if (ctl.select) {
      const item = ['saber', 'knife', 'bow'][ctl.select - 1];
      D.item = D.item === item ? null : item;
      if (S.held >= 0 && D.item !== 'saber') sfx.retract();
      S.held = D.item === 'saber' ? 2 : -1;
      K.held = D.item === 'knife' ? 2 : -1;
      B.held = D.item === 'bow' ? 2 : -1;
      B.nocked = false; B.drawT = B.pull = B.power = 0;
      D.swing = 0;
      if (D.item === 'saber') { S.fresh = true; sfx.ignite(); } else if (D.item) sfx.grab();
    }
    // толчок и рывок — клавишами: кто перед глазами и рядом, тот летит прочь или к игроку
    if (ctl.shove) g.enemies.shoveDesk(ctl.shove, -cam[8], -cam[10]);
    // куда вела мышь в последнее мгновение: туда и пойдёт удар
    const k = Math.max(0, 1 - dt * 9);
    D.mx = D.mx * k + ctl.mx; D.my = D.my * k + ctl.my;
    if (D.item === 'saber') {
      const SW = 0.27;
      D.guard = ctl.alt && D.swing <= 0;
      if (ctl.useDown && D.swing <= 0 && S.on) {
        D.swing = SW;
        if (Math.hypot(D.mx, D.my) > 14) D.ang = Math.atan2(-D.my, D.mx);
        else D.ang = [Math.PI + 0.6, -0.6, Math.PI, 0][D.n++ % 4];      // без движения мыши — по очереди: наискось вниз и вбок
        sfx.swing();
      }
      let hx, hy, hz, dx, dy, dz;
      if (D.swing > 0) {
        D.swing -= dt;
        const u = Math.min(1, 1 - D.swing / SW), e = u * u * (3 - 2 * u), th = -1.3 + 2.6 * e, c = Math.cos(th), s = Math.sin(th), sx = Math.cos(D.ang), sy = Math.sin(D.ang);
        dx = sx * s; dy = sy * s + 0.05 * c; dz = -c;
        hx = 0.08 + sx * 0.24 * s; hy = -0.2 + sy * 0.24 * s; hz = -0.42 - 0.2 * c;
        D.hp[0] = hx; D.hp[1] = hy; D.hp[2] = hz; D.hd[0] = dx; D.hd[1] = dy; D.hd[2] = dz;
      } else {
        // стойка и блок — в осях камеры; к ним клинок переходит плавно
        const special = D.guard && g.deskGuard(_p, _d);
        const q = Math.min(1, dt * 16);
        if (special) {
          // блок по голограмме удара: цель задана в мире — переводим в оси камеры
          _m.copy(g.camera.matrixWorld).invert();
          _v.set(_p[0], _p[1], _p[2]).applyMatrix4(_m); hx = _v.x; hy = _v.y; hz = _v.z;
          _v.set(_d[0], _d[1], _d[2]).transformDirection(_m); dx = _v.x; dy = _v.y; dz = _v.z;
        } else if (D.guard) { hx = 0.14; hy = -0.3; hz = -0.52; dx = -0.5; dy = 0.82; dz = -0.2; } else { hx = 0.27; hy = -0.31; hz = -0.5; dx = -0.22; dy = 0.86; dz = -0.42; }
        D.hp[0] += (hx - D.hp[0]) * q; D.hp[1] += (hy - D.hp[1]) * q; D.hp[2] += (hz - D.hp[2]) * q;
        D.hd[0] += (dx - D.hd[0]) * q; D.hd[1] += (dy - D.hd[1]) * q; D.hd[2] += (dz - D.hd[2]) * q;
      }
      norm(D.hd);
      tp(_p, cam, D.hp[0], D.hp[1], D.hp[2]);
      td(_d, cam, D.hd[0], D.hd[1], D.hd[2]);
      const len = CFG.blade * Math.max(0.02, S.len);
      for (let i = 0; i < 3; i++) { S.ra[i] = _p[i] + _d[i] * CFG.hilt; S.rb[i] = _p[i] + _d[i] * (CFG.hilt + len); }
    } else if (D.item === 'knife') {
      // нож в руке у правого плеча, клинком вверх и чуть вперёд; щелчок — бросок в прицел
      K.M.copy(g.camera.matrixWorld).multiply(_m.makeTranslation(0.27, -0.2, -0.46)).multiply(_m.makeRotationX(-0.45));
      if (ctl.useDown && K.cool <= 0) {
        tp(_p, cam, 0.2, -0.08, -0.4); tp(_q, cam, 0, 0, -40);
        _d[0] = _q[0] - _p[0]; _d[1] = _q[1] - _p[1]; _d[2] = _q[2] - _p[2];
        norm(_d);
        g.aim(_p, _d, CFG.knifeDesk);
        g.shots.knife(_p[0], _p[1], _p[2], _d[0], _d[1], _d[2], CFG.knifeDesk);
        sfx.toss(1);
        K.cool = CFG.knifeCool;
      }
    } else if (D.item === 'bow') {
      B.base.copy(g.camera.matrixWorld).multiply(_m.makeTranslation(0.34, -0.14, -0.8)).multiply(_m.makeRotationZ(-0.45));
      B.G.copy(B.base);
      if (ctl.use && this.arrows > 0) {
        if (!B.nocked) { B.nocked = true; sfx.nock(); }
        B.drawT += dt;
        B.power = Math.min(1, B.drawT / CFG.deskDraw);
      } else if (B.drawT > 0) {
        if (B.power >= CFG.bowMin) { tp(_p, cam, 0, -0.06, -0.4); td(_d, cam, 0, 0, -1); this.loose(_p[0], _p[1], _p[2], _d[0], _d[1], _d[2], B.power); }
        B.nocked = false; B.drawT = 0; B.power = 0;
      }
      B.pull = B.power * 0.3;
    }
  }

  // ------------------------------------------------------------------ отрисовка

  draw(lit, glow, blades, arrows, knives) {
    const S = this.saber, K = this.knife, B = this.bow, g = this.game;
    this.mHilt.visible = this.mBow.visible = false;
    for (const h of this.mHand) h[0].visible = h[1].visible = false;
    if (g.state !== 'play') return;
    const cam = g.camera.matrixWorld.elements;
    if (this.vr) {
      // вещи на поясе: рукоять висит, нож в ножнах клинком вниз
      _d[0] = 0; _d[1] = -1; _d[2] = 0;
      if (S.held < 0) { hiltFrame(E, this.hip[0], _d, null); show(this.mHilt, E); }
      if (K.held < 0 && K.cool <= 0) { hiltFrame(E, this.hip[1], _d, null); knives.put(E); }
    }
    // меч: рукоять — там, где клинок на самом деле (упёршийся клинок отстаёт от руки)
    if (S.held >= 0) {
      for (let i = 0; i < 3; i++) _d[i] = (S.len > 0.1 && S.shortT <= 0 ? S.b[i] - S.a[i] : S.rb[i] - S.ra[i]);
      norm(_d);
      const a = S.len > 0.1 && S.shortT <= 0 ? S.a : S.ra;
      for (let i = 0; i < 3; i++) _p[i] = a[i] - _d[i] * CFG.hilt;
      // запястье — туда, где рука на самом деле (на экране — вниз и вправо, к плечу)
      if (S.held < 2) { const e = this.h[S.held].F.elements; _z[0] = e[8]; _z[1] = e[9]; _z[2] = e[10]; } else td(_z, cam, 0.45, -0.75, 0.6);
      hiltFrame(this.F, _p, _d, _z);
      show(this.mHilt, this.F);
      this.hand(S.held < 2 ? this.h[S.held].left : false, true, this.F);
      if (S.len > 0.03 && S.shortT <= 0) blades.blade(S.a, S.b, S.rgb, 1);
    }
    // нож (на экране сразу после броска рука пуста: тянется за следующим)
    if (K.held >= 0 && (K.held < 2 || K.cool <= 0.12)) {
      knives.put(K.M.elements);
      this.hand(K.held < 2 ? this.h[K.held].left : false, true, K.M.elements);
    }
    if (B.held >= 0) {
      const e = B.G.elements, st = this.vr ? this.h[1 - B.held] : null;
      show(this.mBow, e);
      this.hand(B.held < 2 ? this.h[B.held].left : true, true, e);
      const nz = CFG.bowRest + B.pull + (B.twang > 0 ? Math.sin(B.twang * 90) * 0.012 * (B.twang / 0.25) : 0);
      for (const q of [1, -1]) {
        const dy = TIP_Y * q, dz = TIP_Z - nz, len = Math.hypot(dy, dz);
        _m.makeRotationX(Math.atan2(dz, dy)).setPosition(0, dy / 2, (TIP_Z + nz) / 2);
        _m.premultiply(B.G);
        lit.box(_m.elements, 0, 0, 0, 0.004, len, 0.004, STRING);
      }
      if (B.nocked) {
        // стрела на тетиве: хвост у тетивы, наконечник впереди
        _m.makeTranslation(0.012, 0, nz - 0.72).premultiply(B.G);
        arrows.put(_m.elements);
      } else if (st && st.item === 'arrow') {
        _m.copy(B.G).setPosition(B.ap);
        _m.multiply(_m2.makeTranslation(0, 0, -0.72));
        arrows.put(_m.elements);
        glow.put(e, 0, 0, CFG.bowRest, 0.03, 0.03, 0.03, 0.25, 1, 0.69, 0.5 + 0.3 * Math.sin(performance.now() / 125));
      }
    }
    // руки без вещей (и рука на тетиве или со стрелой) — в шлеме
    if (this.vr) {
      for (let i = 0; i < 2; i++) {
        const st = this.h[i];
        if (!st.on || S.held === i || K.held === i || B.held === i) continue;
        this.hand(st.left, st.item === 'arrow' || st.item === 'string' || !!g.climb.grab[i], st.F.elements);
      }
    }
  }
}

// Матрица рукояти: Y — вдоль клинка d, Z — к запястью z (насколько это поперёк клинка) или как придётся.
function hiltFrame(e, p, d, z) {
  let zx, zy, zz;
  if (z) { const k = z[0] * d[0] + z[1] * d[1] + z[2] * d[2]; zx = z[0] - d[0] * k; zy = z[1] - d[1] * k; zz = z[2] - d[2] * k; }
  if (!z || Math.hypot(zx, zy, zz) < 0.05) { if (Math.abs(d[1]) < 0.9) { zx = -d[0] * d[1]; zy = 1 - d[1] * d[1]; zz = -d[2] * d[1]; } else { zx = 0; zy = 0; zz = 1; } }
  const l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
  return basis(e, d[1] * zz - d[2] * zy, d[2] * zx - d[0] * zz, d[0] * zy - d[1] * zx, d[0], d[1], d[2], zx, zy, zz, p[0], p[1], p[2]);
}
