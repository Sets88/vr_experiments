import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../engine/js/util.js';
import { BODY as B, RING } from './config.js';

// «Голова» соперника: где стоять, чем прикрываться и когда бить.
//
// Защита у него настоящая, а не бросок кубика: перчатки ставятся между руками игрока и тем, что они сейчас
// могут достать, — головой или корпусом. Но видит он руки игрока с опозданием (reaction), двигает свои
// с конечной скоростью, а временами зевает; всё это зависит от его навыка (guard). Поэтому слабого можно
// пробить просто быстрым ударом, а сильного приходится обманывать: показать удар в голову и пробить в корпус.
//
// Удар — это замах, который видно (тем короче, чем соперник быстрее), и выпад в точку, где голова игрока
// была в конце замаха. Попал ли он, решает бой (fight.js): по пути перчатка может упереться в перчатки
// игрока — тогда это блок, — или голова успеет уйти.

// hand: lead — передняя рука, rear — задняя; hook — боковой (перчатка заходит сбоку);
// dmg — урон при силе 1, cost — выносливость, wind / speed — множители длительности замаха и скорости выпада.
const PUNCHES = {
  jab: { hand: 'lead', zone: 'head', hook: 0, dmg: 6, cost: 5, wind: 0.8, speed: 1.15 },
  cross: { hand: 'rear', zone: 'head', hook: 0, dmg: 9.5, cost: 8, wind: 1.1, speed: 1 },
  hook: { hand: 'lead', zone: 'head', hook: 1, dmg: 10, cost: 9, wind: 1.2, speed: 0.95 },
  rhook: { hand: 'rear', zone: 'head', hook: 1, dmg: 11, cost: 10, wind: 1.3, speed: 0.9 },
  body: { hand: 'rear', zone: 'body', hook: 0, dmg: 7, cost: 7, wind: 1, speed: 1 },
  lbody: { hand: 'lead', zone: 'body', hook: 0.6, dmg: 7.5, cost: 7, wind: 1.1, speed: 1 },
};
const COMBOS = [
  ['jab'], ['cross'], ['hook'], ['body'], ['jab', 'cross'], ['jab', 'jab'], ['jab', 'body'], ['body', 'hook'], ['lbody', 'rhook'],
  ['jab', 'cross', 'hook'], ['jab', 'jab', 'cross'], ['cross', 'hook', 'cross'], ['jab', 'lbody', 'cross'],
  ['jab', 'cross', 'lbody', 'cross'], ['jab', 'body', 'hook', 'cross'], ['jab', 'cross', 'hook', 'body'],
];

const _h = new THREE.Vector3(), _w = new THREE.Vector3(), _p = [new THREE.Vector3(), new THREE.Vector3()];
const _home = new THREE.Vector3(), _pt = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const rnd = (a, b) => a + Math.random() * (b - a);

export class Brain {
  constructor(boxer) {
    this.b = boxer;
    this.S = null;
    this.on = { swing() {}, miss() {} };   // начало выпада (для звука) и промах
    this.want = [new THREE.Vector3(), new THREE.Vector3()];
    this.kb = new THREE.Vector2();        // скорость, с которой его отбросил удар
    this.spot = new THREE.Vector2();      // куда встать, пока боя нет
    this.aim = new THREE.Vector3();       // цель выпада (в мире)
    this.from = new THREE.Vector3();
    this.time = 0;
    this.reset();
  }

  setFighter(S) {
    this.S = S;
    this.b.open = 1 - S.guard;
    this.reset();
  }

  reset() {
    const S = this.S;
    this.hp = S ? S.hp : 1;
    this.st = S ? S.stamina : 1;
    this.kd = 0;                 // сколько раз был в нокдауне
    this.mode = 'wait';          // wait — стоит на месте; fight; down — лежит; rise — встаёт; cheer — победил
    this.attack = null;
    this.strike = null;          // идущий выпад: { hand, zone, dmg, live } — его читает бой
    this.cool = 1.5;
    this.stun = 0;
    this.zone = ['head', 'head'];
    this.lapse = [0, 0];         // > 0 — рука «зевает»
    this.lapseAt = [rnd(2, 5), rnd(4, 8)];
    this.strafe = Math.random() < 0.5 ? -1 : 1;
    this.strafeT = rnd(1.5, 4);
    this.hover = rnd(0.08, 0.22);
    this.missed = 0;             // время после промаха, когда он открыт для встречного
    this.poise = 0;              // > 0 — его не сбить с удара и не оглушить: только что уже сбили
    this.shell = 0;              // > 0 — глухая защита: пропустил несколько подряд и закрылся
    this.recent = 0;             // сколько пропустил подряд
    this.recentT = 0;
    this.kb.set(0, 0);
    this.relaxed = true;
  }

  // --- команды боя

  hold(x, z, relaxed = true) {
    this.mode = 'wait';
    this.spot.set(x, z);
    this.relaxed = relaxed;
    this.attack = this.strike = null;
  }

  fight() {
    this.mode = 'fight';
    this.relaxed = false;
    this.cool = Math.max(this.cool, rnd(0.6, 1.4));
  }

  knockdown() {
    this.mode = 'down';
    this.kd++;
    this.attack = this.strike = null;
    this.stun = 0;
  }

  rise() { this.mode = 'rise'; }

  cheer() {
    this.mode = 'cheer';
    this.attack = this.strike = null;
  }

  // Открыт для встречного удара: замахивается, бьёт или только что промахнулся.
  get open() { return (!!this.attack && this.attack.phase !== 'recover') || this.missed > 0; }

  // Пропустил удар силой power (0..1) в зону zone, потеряв dmg здоровья.
  hurt(zone, power, dmg) {
    const S = this.S;
    if (power < 0.15) return;   // касание: ни сбить, ни напугать
    this.recent = this.recentT > 0 ? this.recent + 1 : 1;
    this.recentT = 1.6;
    // сильный удар сбивает ему атаку и на миг оглушает — но не раз за разом: иначе частые удары
    // не дают ему ни ударить, ни закрыться
    if ((power > 0.6 || dmg > S.hp * 0.07) && this.poise <= 0) {
      this.attack = this.strike = null;
      this.cool = Math.max(this.cool, 0.3 + power * 0.4);
      this.stun = Math.max(this.stun, (0.1 + power * 0.28) * (zone === 'head' ? 1 : 0.6) * (1.25 - S.guard * 0.5));
      this.poise = 1.6 + S.guard * 1.2;
    }
    // пропустил два подряд — уходит в глухую защиту
    if (this.recent >= 2) this.shell = Math.max(this.shell, 0.6 + S.guard * 1.2);
  }

  // Принял удар на руку i: рука подаётся назад.
  jolt(i, lx, ly, lz, amount) {
    this.b.gl[i].x += lx * amount;
    this.b.gl[i].y += ly * amount;
    this.b.gl[i].z += lz * amount;
  }

  // Выносливость кончилась под ударами в блок: руки ненадолго опускаются.
  guardBreak() {
    this.stun = Math.max(this.stun, 0.9);
    this.attack = this.strike = null;
  }

  knock(dx, dz, v) {
    this.kb.x += dx * v;
    this.kb.y += dz * v;
  }

  // Выпад закончился касанием: kind — 'block' | 'hit'.
  endStrike(kind) {
    const a = this.attack;
    this.strike = null;
    if (!a) return;
    a.phase = 'recover';
    a.t = 0;
    a.dur = a.recover * (kind === 'hit' ? 0.8 : 1);
    a.hold = 0.07;
  }

  // ------------------------------------------------------------------ удары

  startCombo() {
    const S = this.S, max = 1 + Math.round(S.combo * 3);
    let total = 0;
    const weights = COMBOS.map((list) => {
      if (list.length > max) return 0;
      let w = 1 + list.length * S.combo * 1.5;
      for (const name of list) {
        const p = PUNCHES[name];
        w *= p.zone === 'body' ? 0.25 + S.bodyAtk * 2.2 : 1.1 - S.bodyAtk * 0.6;
        if (p.hook) w *= 0.4 + S.hookAtk * 1.8;
      }
      total += w;
      return w;
    });
    let k = Math.random() * total, pick = 0;
    for (let i = 0; i < weights.length; i++) { k -= weights[i]; if (k <= 0) { pick = i; break; } }
    this.attack = { list: COMBOS[pick], idx: 0 };
    this.setPunch(1);
  }

  setPunch(windK) {
    const S = this.S, a = this.attack, p = PUNCHES[a.list[a.idx]];
    const lead = this.b.side === 1 ? 1 : 0;
    a.p = p;
    a.hand = p.hand === 'lead' ? lead : 1 - lead;
    a.phase = 'wind';
    a.t = 0;
    a.dur = lerp(0.62, 0.2, S.speed) * p.wind * windK;
    a.strikeDur = lerp(0.2, 0.105, S.speed) / p.speed;
    a.recover = lerp(0.55, 0.22, S.speed);
    a.hold = 0;
  }

  // ------------------------------------------------------------------ кадр

  // P: { head — центр головы игрока в мире, headVel — её скорость,
  //      glove(i, ago, out) — где перчатка игрока была ago секунд назад }
  update(dt, P) {
    const b = this.b, S = this.S;
    if (!S) return;
    this.time += dt;
    const fighting = this.mode === 'fight';
    const dx = P.head.x - b.x, dz = P.head.z - b.z, dist = Math.hypot(dx, dz) || 1e-3;
    const tired = this.st < S.stamina * 0.22;
    this.stun = Math.max(0, this.stun - dt);
    this.missed = Math.max(0, this.missed - dt);
    this.poise = Math.max(0, this.poise - dt);
    this.shell = Math.max(0, this.shell - dt);
    this.recentT = Math.max(0, this.recentT - dt);

    // --- падение и подъём
    if (this.mode === 'down') b.fall = Math.min(1, b.fall + dt / 0.5);
    else if (b.fall > 0) {
      b.fall = Math.max(0, b.fall - dt / 1.1);
      if (b.fall === 0 && this.mode === 'rise') this.mode = 'wait';
    }
    const up = this.mode !== 'down' && b.fall < 0.3;

    // --- курс: лицом к игроку
    if (up) {
      let dy = Math.atan2(dx, dz) - b.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      b.yaw += clamp(dy, -(3 + S.speed * 5) * dt, (3 + S.speed * 5) * dt);
    }

    // --- ноги
    const vmax = lerp(0.7, 1.9, S.speed) * (tired ? 0.7 : 1);
    let wx = 0, wz = 0;
    if (fighting && up) {
      this.strafeT -= dt;
      if (this.strafeT <= 0) {
        this.strafeT = rnd(1.5, 4.5);
        this.strafe = Math.random() < 0.25 ? 0 : -this.strafe || (Math.random() < 0.5 ? -1 : 1);
        this.hover = rnd(0.08, 0.22);
      }
      let want = this.attack || this.cool < 0.5 ? S.range - 0.05 : S.range + this.hover;
      if (tired) want = S.range + 0.4;
      if (this.stun > 0 || (this.shell > 0 && !this.attack)) want = Math.max(want, S.range + 0.25);
      const radial = clamp((dist - want) * 4, -vmax * 0.75, vmax);
      const side = this.attack || this.stun > 0 ? 0 : this.strafe * vmax * 0.3;
      wx = (dx / dist) * radial + (dz / dist) * side;
      wz = (dz / dist) * radial - (dx / dist) * side;
    } else if (up && this.mode === 'wait') {
      const sx = this.spot.x - b.x, sz = this.spot.y - b.z, sd = Math.hypot(sx, sz);
      if (sd > 0.03) {
        const v = Math.min(1.5, sd * 4);
        wx = (sx / sd) * v; wz = (sz / sd) * v;
      }
    }
    const acc = 9 * dt * Math.max(vmax, 1);
    b.vx += clamp(wx - b.vx, -acc, acc);
    b.vz += clamp(wz - b.vz, -acc, acc);
    this.kb.multiplyScalar(Math.exp(-dt * 6));
    const lim = RING.half - RING.keep;
    const ox = b.x, oz = b.z;
    b.x = clamp(b.x + (b.vx + this.kb.x) * dt, -lim, lim);
    b.z = clamp(b.z + (b.vz + this.kb.y) * dt, -lim, lim);
    // не лезть в игрока вплотную
    const nd = Math.hypot(P.head.x - b.x, P.head.z - b.z);
    if (up && nd < 0.52 && nd > 1e-3) {
      const push = Math.min(0.52 - nd, 2.5 * dt);
      b.x = clamp(b.x - ((P.head.x - b.x) / nd) * push, -lim, lim);
      b.z = clamp(b.z - ((P.head.z - b.z) / nd) * push, -lim, lim);
    }
    if (dt > 0) { b.vx = lerp(b.vx, (b.x - ox) / dt - this.kb.x, 0.5); b.vz = lerp(b.vz, (b.z - oz) / dt - this.kb.y, 0.5); }

    // --- выносливость
    if (fighting) this.st = Math.min(S.stamina, this.st + S.regen * dt * (this.attack ? 0.3 : 1));

    // --- комбинация
    const a = this.attack;
    if (fighting && up && !a && this.stun <= 0) {
      this.cool -= dt;
      if (this.cool <= 0 && dist < S.range + 0.24 && this.st > 12) this.startCombo();
    }
    let twist = -0.32 * b.side, lean = 0.14, crouch = 0.07;
    if (this.attack) {
      const at = this.attack, p = at.p, hs = at.hand ? 1 : -1, tw = at.hand ? -1 : 1;
      at.t += dt;
      if (at.phase === 'wind') {
        twist -= 0.3 * tw;
        if (p.zone === 'body') { crouch = 0.15; lean = 0.24; }
        if (at.t >= at.dur) {
          // цель: где голова игрока сейчас (быстрый соперник немного упреждает её движение)
          at.phase = 'strike';
          at.t = 0;
          const lead = S.speed * 0.5 * at.strikeDur;
          this.aim.copy(P.head).addScaledVector(P.headVel, lead);
          if (p.zone === 'body') this.aim.y -= 0.43;
          this.from.copy(b.gl[at.hand]);
          this.st -= p.cost;
          this.strike = { hand: at.hand, zone: p.zone, dmg: p.dmg * S.power * (tired ? 0.65 : 1), live: true, name: at.list[at.idx] };
          this.on.swing();
        }
      }
      if (at.phase === 'strike') {
        twist = twist * 0.3 + 0.55 * tw;
        lean = p.zone === 'body' ? 0.36 : 0.3;
        if (p.zone === 'body') crouch = 0.17;
        const u = Math.min(1, at.t / at.strikeDur);
        const L = b.toLocal(this.aim, _pt);
        // боковой заходит по дуге со стороны бьющей руки, прямой идёт по прямой
        _c.lerpVectors(this.from, L, 0.5);
        if (p.hook) { _c.x = L.x + hs * 0.42 * p.hook; _c.z = L.z - 0.06; _c.y = L.y; }
        _d.subVectors(L, _c).normalize();
        L.addScaledVector(_d, 0.08);   // сквозь цель, а не до неё
        const v = 1 - u;
        b.gl[at.hand].set(
          v * v * this.from.x + 2 * v * u * _c.x + u * u * L.x,
          v * v * this.from.y + 2 * v * u * _c.y + u * u * L.y,
          v * v * this.from.z + 2 * v * u * _c.z + u * u * L.z,
        );
        if (u >= 1) {
          // мимо: голова ушла или он не дотянулся
          this.strike = null;
          this.missed = 0.45;
          this.on.miss();
          this.st -= p.cost * 0.3;
          at.phase = 'recover';
          at.t = 0;
          at.dur = at.recover * 1.25;
          at.hold = 0.05;
        }
      } else if (at.phase === 'recover') {
        lean = 0.2;
        if (at.t >= at.dur) {
          at.idx++;
          if (at.idx < at.list.length && this.st > 10 && dist < S.range + 0.35 && fighting) this.setPunch(0.7);
          else {
            this.attack = null;
            this.cool = lerp(3, 0.75, S.aggro) * rnd(0.7, 1.3) * (tired ? 1.8 : 1);
          }
        } else if (at.t < at.dur * 0.4 && at.idx + 1 < at.list.length) twist = twist * 0.3 + 0.3 * tw;
      }
    }

    // --- руки: защита и замах
    const delay = lerp(0.36, 0.17, S.guard) * (this.shell > 0 ? 0.6 : 1);
    const g0 = b.toLocal(P.glove(0, delay, _w), _p[0]), g1 = b.toLocal(P.glove(1, delay, _w), _p[1]);
    const swap = g0.x > g1.x;   // рука со стороны +X (левая) берёт на себя ту перчатку игрока, что с её стороны
    const headY = b.headY, hipY = B.hip - b.crouch;
    for (let i = 0; i < 2; i++) {
      const want = this.want[i], home = b.home(i, _home), hs = i ? 1 : -1;
      const at = this.attack && this.attack.hand === i ? this.attack : null;
      if (at && at.phase === 'strike') continue;
      if (this.mode === 'cheer') want.set(hs * 0.3, headY + 0.32, 0.05);
      else if (this.mode !== 'fight') {
        want.copy(home);
        if (this.relaxed) { want.y -= 0.3; want.x += hs * 0.07; want.z -= 0.04; }
      } else if (at && at.phase === 'wind') {
        const p = at.p;
        if (p.hook) want.set(hs * 0.4, (p.zone === 'body' ? hipY + 0.3 : headY - 0.12), 0.1);
        else if (p.zone === 'body') want.set(hs * 0.2, hipY + 0.3, 0.02);
        else want.set(hs * 0.16, headY - 0.2, 0.05);
      } else {
        // зевок: рука на время опускается
        this.lapseAt[i] -= dt;
        if (this.lapseAt[i] <= 0) {
          this.lapse[i] = 0.5 + (1 - S.guard) * 1.3;
          this.lapseAt[i] = 3 + S.guard * 4 + Math.random() * 4;
        }
        this.lapse[i] = Math.max(0, this.lapse[i] - dt);
        const lapse = this.lapse[i] > 0 && this.shell <= 0 ? Math.max(0.4, 1 - S.guard) : 0;

        const thr = swap === (i === 1) ? g0 : g1;
        const near = smoothstep(1.35, 0.9, Math.hypot(thr.x, thr.z));
        const line = headY - 0.33;
        if (near <= 0) this.zone[i] = 'head';
        else if (thr.y < line - 0.05) this.zone[i] = 'body';
        else if (thr.y > line + 0.05) this.zone[i] = 'head';
        const low = this.zone[i] === 'body';
        if (low) {
          _c.set(0, hipY + 0.26, 0);
          _pt.subVectors(thr, _c).normalize().multiplyScalar(0.25).add(_c);
          _pt.set(clamp(_pt.x, -0.24, 0.24), clamp(_pt.y, hipY + 0.05, hipY + 0.42), Math.max(_pt.z, 0.14));
        } else {
          _c.set(0, headY, 0.02);
          _pt.subVectors(thr, _c).normalize().multiplyScalar(0.22).add(_c);
          _pt.set(clamp(_pt.x, -0.26, 0.26), clamp(_pt.y, headY - 0.14, headY + 0.1), Math.max(_pt.z, 0.12));
        }
        let cover = clamp(0.35 + S.guard * 0.4, 0, 0.8) * near * (1 - lapse * 0.7);
        if (S.open && S.open === this.zone[i]) cover *= 0.7;
        if (tired) cover *= 0.7;
        if (this.shell > 0) cover = Math.max(cover, 0.95);
        if (this.stun > 0) cover *= 0.4;
        want.lerpVectors(home, _pt, cover);
        want.y -= lapse * 0.24 + (tired ? 0.08 : 0) + Math.min(0.14, this.stun * 0.4);
      }
      if (at && at.hold > 0) { at.hold -= dt; continue; }
      const speed = at ? 7 : lerp(2.2, 5.5, S.guard) * (tired ? 0.7 : 1) * (this.stun > 0 ? 0.6 : 1) * (this.shell > 0 ? 1.3 : 1);
      _d.subVectors(want, b.gl[i]).multiplyScalar(1 - Math.exp(-dt * 18));
      const len = _d.length(), max = speed * dt;
      if (len > max) _d.multiplyScalar(max / len);
      b.gl[i].add(_d);
    }

    // --- корпус
    const k = 1 - Math.exp(-dt * 14);
    b.twist = lerp(b.twist, twist, k);
    b.lean = lerp(b.lean, lean + (tired ? 0.08 : 0), k);
    b.crouch = lerp(b.crouch, crouch, k);
    b.sway = fighting && !this.attack ? Math.sin(this.time * 1.7) * 0.05 : lerp(b.sway, 0, k);
  }
}
