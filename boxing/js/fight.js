import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../engine/js/util.js';
import { distToSegSq } from '../../engine/js/hit.js';
import { RING, FIGHT, PLAYER } from './config.js';

// Бой: раунды, удары в обе стороны, нокдауны, счёт судей.
//
// Удар игрока — это касание перчатки с телом соперника на скорости. Перчатка каждый кадр идёт за рукой
// маленькими шагами и выталкивается из головы, торса и рук соперника, так что насквозь не проходит;
// первое касание после паузы и есть удар, а сила — скорость сближения по нормали. Куда пришлось касание,
// то и случилось: перчатки и предплечья соперника — блок (урона нет, он лишь теряет выносливость),
// голова и корпус — попадание.
//
// Удар соперника решается так же, только наоборот: его перчатка летит в точку, где была голова игрока,
// и на пути может встретить перчатки или предплечья игрока (блок), голову или корпус. Не встретила
// ничего — игрок увернулся.

const GLOVE_R = 0.08;       // перчатка игрока при столкновениях
const HEAD_R = 0.1;         // голова игрока как цель
const BODY_R = 0.15;        // и его корпус: столб под головой
const FORE_R = 0.06;        // предплечье игрока как защита
const SWEAT = 0xdfefff;

const _step = new THREE.Vector3(), _n = new THREE.Vector3(), _q = new THREE.Vector3(), _v = new THREE.Vector3();
const _p = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _dir = new THREE.Vector3();
const _to = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const _hit = { zone: '', hand: 0, n: new THREE.Vector3(), p: new THREE.Vector3() };

// Ближайшая к p точка отрезка a→b — в out.
function closest(p, a, b, out) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const len2 = dx * dx + dy * dy + dz * dz;
  const t = len2 > 0 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / len2, 0, 1) : 0;
  return out.set(a.x + dx * t, a.y + dy * t, a.z + dz * t);
}

// Выталкивает шар радиуса GLOVE_R с центром pos из шара (c, r). true — было касание; нормаль — в _n, точка — в _q.
function push(pos, c, r) {
  const R = r + GLOVE_R;
  _n.subVectors(pos, c);
  const d2 = _n.lengthSq();
  if (d2 >= R * R) return false;
  const d = Math.sqrt(d2);
  if (d < 1e-5) _n.set(0, 0, 1); else _n.divideScalar(d);
  pos.copy(c).addScaledVector(_n, R);
  _q.copy(c).addScaledVector(_n, r);
  return true;
}

export class Fight {
  // fx, sfx — эффекты и звук; hud, banner — табло над соперником и объявления;
  // pulse(i, сила, мс) — отдача в руку i; crowd(сила) — реакция зала.
  constructor({ camera, fx, sfx, boxer, brain, hands, hud, banner, pulse, crowd }) {
    Object.assign(this, { fx, sfx, boxer, brain, hands, hud, banner, pulse, crowd });
    this.phase = 'off';
    this.head = new THREE.Vector3();
    this.headPrev = new THREE.Vector3();
    this.carry = new THREE.Vector3();   // на сколько голова игрока сместилась за кадр
    this.turn = 0;
    this.headVel = new THREE.Vector3();
    this.oppPrev = [new THREE.Vector3(), new THREE.Vector3()];
    this.P = { head: this.head, headVel: this.headVel, glove: (i, ago, out) => hands.at(i, ago, out) };
    this.me = { hp: 1, st: 1, kd: 0, idle: 0, gassed: false };
    this.onOver = null;
    brain.on.swing = () => sfx.swing();
    brain.on.miss = () => { if (this.phase === 'round') this.stats.dodged++; };

    // пелена перед глазами: темнеет в нокдауне, краснеет, когда здоровья мало
    this.veil = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 16, 10),
      new THREE.MeshBasicMaterial({ color: 0x200000, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false, toneMapped: false }),
    );
    this.veil.renderOrder = 998;
    this.veil.frustumCulled = false;
    this.veil.visible = false;
    camera.add(this.veil);
    this.dark = 0;
  }

  get active() { return this.phase !== 'off'; }

  // opp — соперник (makeOpponent), my — числа игрока (career.stats()), rounds, roundTime — формат боя.
  start({ opp, my, rounds, roundTime, desktop, onOver }) {
    const { brain, boxer, me } = this;
    this.S = opp;
    this.my = my;
    this.rounds = rounds;
    this.roundTime = roundTime;
    this.desktop = desktop;
    this.onOver = onOver;
    brain.setFighter(opp);
    boxer.place(0, -RING.corner, 0);
    boxer.visible = true;
    brain.hold(0, -0.75, false);
    me.hp = my.hp; me.st = my.stamina; me.kd = 0; me.idle = 0; me.gassed = false;
    this.round = 1;
    this.time = roundTime;
    this.cards = [0, 0];
    this.stats = { landed: 0, blocked: 0, taken: 0, guarded: 0, dodged: 0, out: 0, in: 0 };
    this.result = null;
    this.headPrev.set(0, -1, 0);
    this.hands.reset();
    this.hud.setFighter(opp);
    this.hud.visible = true;
    this.dark = 0;
    this.intro(FIGHT.intro);
  }

  stop() {
    this.phase = 'off';
    this.hud.visible = false;
    this.banner.hide();
    this.veil.visible = false;
    this.brain.strike = null;
  }

  // Сдаться посреди боя.
  forfeit() {
    if (!this.active) return;
    this.finish(false, 'Forfeit');
    this.t = FIGHT.ending;
    this._end();
  }

  // Вне боя: соперник просто стоит (с экрана карьеры его видно в углу ринга), перчатки игрока — в руках.
  idle(dt, I) {
    this.head.copy(I.head);
    this.headVel.set(0, 0, 0);
    if (this.boxer.visible) {
      this.brain.update(dt, this.P);
      this.boxer.pose(dt);
    }
    this.hands.track(dt);
    for (const g of this.hands.g) g.pos.copy(g.target);
    this.hands.draw();
  }

  intro(time) {
    this.phase = 'intro';
    this.t = 0;
    this.introTime = time;
    this.said = false;
    this.rOut = this.rIn = this.rKdMe = this.rKdOpp = 0;
    this.banner.show(`ROUND ${this.round}`, `of ${this.rounds}`, '#ffe14d', time - 0.9);
  }

  // ------------------------------------------------------------------ кадр

  // I: { head — центр головы игрока в мире, yaw — курс взгляда, guard — что держит игрок на экране }
  update(dt, I) {
    if (this.phase === 'off') return;
    const { brain, boxer, hands, me, S, my } = this;
    this.t += dt;
    this.head.copy(I.head);
    if (this.headPrev.y < 0) { this.headPrev.copy(this.head); this.turn = I.turn || 0; }
    this.carry.subVectors(this.head, this.headPrev);
    if (this.carry.lengthSq() > 0.25) this.carry.set(0, 0, 0);   // перестановка игрока, а не шаг
    if (dt > 0) this.headVel.lerp(_v.subVectors(this.head, this.headPrev).divideScalar(dt), 0.3);
    this.headPrev.copy(this.head);
    const turned = (I.turn || 0) - this.turn;
    this.turn = I.turn || 0;

    brain.update(dt, this.P);
    boxer.pose(dt);
    const col = boxer.col, fighting = this.phase === 'round';

    // --- руки игрока
    hands.track(dt);
    // выдохся: выносливость дошла до нуля (махал руками, держал удары в блок или пропустил по корпусу);
    // отпускает, только когда она заметно восстановится — иначе у самого нуля состояние бы мигало
    if (me.st <= 0 && !me.gassed && fighting) {
      me.gassed = true;
      this.banner.show('OUT OF BREATH', 'Your gloves are heavy — rest your hands', '#aab4c4', 1.8);
    } else if (me.gassed && me.st >= my.stamina * PLAYER.gasUntil) me.gassed = false;
    const solid = boxer.fall < 0.4, reach = me.gassed ? PLAYER.gasSpeed * dt : Infinity;
    for (let i = 0; i < 2; i++) {
      const g = hands.g[i];
      if (me.gassed) {
        // перчатки медленны относительно самого игрока, а не ринга: шагнул или повернулся — они едут
        // вместе с ним, иначе остались бы висеть там, где он выдохся
        g.pos.add(this.carry);
        if (turned) g.pos.sub(this.head).applyAxisAngle(UP, turned).add(this.head);
      }
      const hit = this.moveGlove(g, col, solid, reach);
      if (me.gassed) {
        // и совсем далеко от руки перчатка не отстаёт
        const lag = g.pos.distanceTo(g.target);
        if (lag > PLAYER.gasLeash) g.pos.lerp(g.target, 1 - PLAYER.gasLeash / lag);
      }
      if (!hit) { g.free += dt; continue; }
      const armed = g.free >= FIGHT.rearm;
      g.free = 0;
      if (!armed || !fighting) continue;
      // у выдохшегося перчатка отстаёт от руки: считается её собственная скорость, а не скорость руки,
      // и удар выходит самым слабым из возможных
      const v = me.gassed ? g.own : g.vel;
      const closing = -((v.x - boxer.vx - brain.kb.x) * hit.n.x + v.y * hit.n.y + (v.z - boxer.vz - brain.kb.y) * hit.n.z);
      if (me.gassed) { if (closing >= PLAYER.gasSpeed * 0.5) this.landed(i, hit, 0); }
      else if (closing >= FIGHT.hitMin) {
        // сила: скорость в момент касания × разгон (см. FIGHT в config.js)
        if (_v.copy(g.vel).lengthSq() < 1e-6) _v.copy(hit.n).negate();
        const run = smoothstep(FIGHT.strokeMin, FIGHT.strokeFull, hands.stroke(i, _v.normalize(), FIGHT.strokeTime));
        this.landed(i, hit, clamp((closing - FIGHT.hitMin) / (FIGHT.hitFull - FIGHT.hitMin), 0, 1) * run);
      }
    }
    hands.elbows(this.head, I.yaw);
    hands.draw();

    // --- выносливость игрока: быстрые движения рук её тратят
    if (fighting) {
      let spent = 0;
      for (const g of hands.g) spent += Math.max(0, g.speed - PLAYER.swingFree) * dt;
      if (spent > 0) {
        me.st = Math.max(0, me.st - spent * my.swingCost);
        me.idle = 0;
      } else {
        me.idle += dt;
        if (me.idle > PLAYER.regenDelay) me.st = Math.min(my.stamina, me.st + my.regen * dt);
      }
    }

    // --- выпад соперника
    const s = brain.strike;
    if (s && s.live && fighting) this.incoming(s, col);
    for (let i = 0; i < 2; i++) this.oppPrev[i].copy(col.gloves[i].c);
    brain.st = clamp(brain.st, 0, S.stamina);

    this['_' + this.phase]?.(dt, I);

    // --- табло и пелена
    this.hud.set(me.hp / my.hp, me.st / my.stamina, brain.hp / S.hp, brain.st / S.stamina, me.gassed);
    this.hud.clock(this.clockText());
    this.hud.place(col.head.c, this.head, boxer.fall);
    // пока игрок на полу, перед глазами счёт рефери и подсказка — табличка над соперником их перекрывала бы
    this.hud.visible = this.phase !== 'meDown';
    this.banner.update(dt, this.head, I.yaw);
    const low = this.phase === 'round' && me.hp < my.hp * 0.25 ? 0.1 + 0.05 * Math.sin(this.t * 7) : 0;
    const want = Math.max(this.dark, low);
    const m = this.veil.material;
    m.opacity = lerp(m.opacity, want, 1 - Math.exp(-dt * 6));
    m.color.setHex(this.dark > 0 ? 0x120000 : 0x8a0000);
    this.veil.visible = m.opacity > 0.01;
  }

  clockText() {
    const mmss = (t) => { const s = Math.max(0, Math.ceil(t)); return `${(s / 60) | 0}:${String(s % 60).padStart(2, '0')}`; };
    if (this.phase === 'rest') return `REST ${mmss(FIGHT.rest - this.t)}`;
    return `R${this.round}/${this.rounds}  ${mmss(this.time)}`;
  }

  // Ведёт перчатку к руке, не пуская сквозь соперника. Возвращает первое касание или null.
  // reach — сколько перчатка может пройти за кадр (у выдохшегося игрока она не поспевает за рукой).
  moveGlove(g, col, solid, reach = Infinity) {
    let to = g.target;
    if (reach < Infinity) {
      const far = g.pos.distanceTo(to);
      if (far > reach) to = _to.copy(g.pos).addScaledVector(_step.subVectors(to, g.pos), reach / far);
      g.own.subVectors(to, g.pos);
      if (reach > 0) g.own.multiplyScalar(PLAYER.gasSpeed / reach); else g.own.set(0, 0, 0);   // reach = gasSpeed · dt
    }
    if (!solid) { g.pos.copy(to); return null; }
    const d = g.pos.distanceTo(to);
    if (d > 0.55) g.pos.copy(to);   // рука ушла далеко за спину сопернику — перчатка её догоняет
    const steps = clamp(Math.ceil(d / 0.03), 1, 14);
    let hit = null;
    const touch = (zone, hand) => {
      if (hit) return;
      hit = _hit;
      hit.zone = zone; hit.hand = hand;
      hit.n.copy(_n); hit.p.copy(_q);
    };
    for (let s = 0; s < steps; s++) {
      g.pos.add(_step.subVectors(to, g.pos).multiplyScalar(1 / (steps - s)));
      for (let it = 0; it < 2; it++) {
        // сначала руки соперника: если перчатка касается и руки, и головы — это блок
        for (let i = 0; i < 2; i++) {
          if (push(g.pos, col.gloves[i].c, col.gloves[i].r)) touch('guard', i);
          const f = col.fore[i], u = col.upper[i];
          if (push(g.pos, closest(g.pos, f.a, f.b, _p), f.r)) touch('guard', i);
          if (push(g.pos, closest(g.pos, u.a, u.b, _p), u.r)) touch('guard', i);
        }
        if (push(g.pos, col.head.c, col.head.r)) touch('head', 0);
        for (let i = 0; i < 2; i++) {
          const b = col.body[i];
          if (push(g.pos, closest(g.pos, b.a, b.b, _p), b.r)) touch('body', 0);
        }
      }
    }
    return hit;
  }

  // Игрок попал: рука i, касание hit, сила f (0..1).
  landed(i, hit, f) {
    const { brain, boxer, me, S, my, fx, sfx, stats } = this;
    const gas = me.gassed ? PLAYER.gasPower : 1;   // выдохся — удар только обозначен
    const power = (FIGHT.tap + (1 - FIGHT.tap) * f ** FIGHT.curve) * (me.gassed ? 0.5 : 1);
    // сам удар тоже стоит сил — и в цель, и в блок
    if (!me.gassed) me.st = Math.max(0, me.st - PLAYER.hitCost * (0.25 + 0.75 * power) * (my.swingCost / PLAYER.swingCost));
    const g = this.hands.g[i];
    _dir.copy(g.vel).setY(0);
    if (_dir.lengthSq() < 1e-4) _dir.copy(hit.n).negate().setY(0);
    _dir.normalize();

    if (hit.zone === 'guard') {
      // в перчатки и руки: урона нет, соперник лишь устаёт держать защиту
      brain.st -= (0.2 + 4.8 * power) * S.blockCost * (1.15 - S.guard * 0.4) * Math.sqrt(my.power) * gas;
      const c = Math.cos(boxer.yaw), sn = Math.sin(boxer.yaw);
      brain.jolt(hit.hand, _dir.x * c - _dir.z * sn, 0, _dir.x * sn + _dir.z * c, 0.03 + 0.08 * power);
      brain.knock(_dir.x, _dir.z, 0.2 * power);
      sfx.block(power);
      fx.burst(hit.p, 0xffffff, 2 + Math.round(power * 3), 1.2, 0.3);
      this.pulse(i, 0.25 + 0.4 * power, 40);
      if (power >= 0.1) stats.blocked++;   // касание — не удар, в счёт не идёт
      if (brain.st <= 0) {
        brain.st = S.stamina * 0.12;
        brain.guardBreak();
        fx.popup('GUARD BROKEN', _p.copy(hit.p).setY(hit.p.y + 0.25), '#ffe14d', 0.9);
      }
      return;
    }

    const head = hit.zone === 'head', counter = brain.open;
    const tired = me.gassed ? gas : me.st < PLAYER.tired ? lerp(PLAYER.tiredPower, 1, me.st / PLAYER.tired) : 1;
    const dmg = FIGHT.damage * power * my.power * tired * (head ? S.headTaken : FIGHT.body * S.bodyTaken) * (counter ? FIGHT.counter : 1);
    brain.hp -= dmg;
    if (!head) brain.st -= dmg * 1.3;
    if (power >= 0.1) stats.landed++;
    stats.out += dmg / S.hp;
    this.rOut += dmg / S.hp;
    brain.hurt(hit.zone, power, dmg);
    boxer.recoil(hit.zone, _dir.x, _dir.z, power);
    brain.knock(_dir.x, _dir.z, 0.3 + 0.9 * power);
    if (power >= FIGHT.bruise) boxer.bruise(hit.zone, hit.p, (power - FIGHT.bruise) / (1 - FIGHT.bruise));
    sfx.punch(hit.zone, power);
    fx.burst(hit.p, SWEAT, 3 + Math.round(power * 9), 1.4 + power * 2, 0.32);
    if (dmg >= 3 || counter) {
      fx.popup(`${counter ? 'COUNTER ' : ''}-${Math.max(1, Math.round(dmg))}`, _p.copy(hit.p).setY(hit.p.y + 0.22), counter ? '#ffe14d' : head ? '#ff8a6a' : '#ffc27a', counter ? 0.85 : 0.7);
    }
    this.pulse(i, 0.45 + 0.55 * power, 50 + 70 * power);
    if (power > 0.5) this.crowd(power * 0.6);
  }

  // Перчатка соперника в полёте: что она встретила на пути за этот кадр.
  incoming(s, col) {
    const { hands, me, my, stats, sfx, fx, brain } = this;
    const from = this.oppPrev[s.hand], to = col.gloves[s.hand].c, r = col.gloves[s.hand].r;
    _a.copy(this.head).setY(this.head.y - 0.24);
    _b.copy(this.head).setY(this.head.y - 0.66);
    for (let k = 1; k <= 3; k++) {
      const p = _p.lerpVectors(from, to, k / 3);
      for (let i = 0; i < 2; i++) {
        const g = hands.g[i];
        const R = r + FIGHT.blockReach, F = r + FORE_R;
        if (p.distanceToSquared(g.pos) > R * R && distToSegSq(p, g.pos, g.elbow) > F * F) continue;
        // блок: здоровье цело, но держать удар стоит выносливости; без неё часть удара проходит
        me.st -= s.dmg * PLAYER.blockCost;
        if (me.st <= 0) {
          me.st = 0;
          this.hurtMe(s.dmg * PLAYER.guardLeak, 0.12);
        }
        stats.guarded++;
        sfx.block(0.7);
        fx.burst(p, 0xffffff, 3, 1.2, 0.3);
        this.pulse(i, 0.7, 60);
        brain.endStrike('block');
        return;
      }
      if (p.distanceToSquared(this.head) < (r + HEAD_R) ** 2) {
        this.hurtMe(s.dmg * my.headTaken, 0.3);
        this.struck(s, 1);
        return;
      }
      if (distToSegSq(p, _a, _b) < (r + BODY_R) ** 2) {
        this.hurtMe(s.dmg * 0.75 * my.bodyTaken, 0.16);
        me.st = Math.max(0, me.st - s.dmg * 0.9);
        this.struck(s, 0.6);
        return;
      }
    }
  }

  struck(s, k) {
    this.stats.taken++;
    this.sfx.hurt(clamp(s.dmg / 14, 0.2, 1) * k);
    this.pulse(0, 0.9 * k, 90);
    this.pulse(1, 0.9 * k, 90);
    this.brain.endStrike('hit');
    this.crowd(0.3 * k);
  }

  hurtMe(dmg, flash) {
    const { me, my } = this;
    me.hp -= dmg;
    this.stats.in += dmg / my.hp;
    this.rIn += dmg / my.hp;
    this.fx.flash(0xff1a1a, clamp(flash + dmg / 35, 0, 0.75));
  }

  // ------------------------------------------------------------------ фазы

  _intro() {
    if (!this.said && this.t >= this.introTime - 0.9) {
      this.said = true;
      this.banner.show('FIGHT!', '', '#3dffa0', 1);
    }
    if (this.t < this.introTime) return;
    this.sfx.bell(1);
    this.phase = 'round';
    this.brain.fight();
  }

  _round(dt) {
    const { brain, me } = this;
    this.time -= dt;
    if (brain.hp <= 0) {
      brain.hp = 0;
      brain.knockdown();
      this.rKdOpp++;
      this.down('oppDown', 'KNOCKDOWN!', '#3dffa0');
      this.riseAt = brain.kd <= this.S.heart ? 6 + ((Math.random() * 3) | 0) : 0;
      this.crowd(1);
    } else if (me.hp <= 0) {
      me.hp = 0;
      me.kd++;
      this.rKdMe++;
      brain.hold(clamp(this.boxer.x * 2 - this.head.x, -1.8, 1.8), clamp(this.boxer.z * 2 - this.head.z, -1.8, 1.8), false);
      this.crowd(1);
      if (me.kd >= 3) { this.finish(false, 'TKO'); return; }
      this.dark = 0.8;
      this.down('meDown', 'YOU ARE DOWN', '#ff5a6e');
    } else if (this.time <= 0) this.endRound();
  }

  down(phase, text, color) {
    this.phase = phase;
    this.t = 0;
    this.count = 0;
    this.brain.strike = null;
    this.sfx.down();
    this.banner.show(text, '', color, 1.6);
  }

  // Счёт рефери: 1.5 с тишины, потом по одному счёту.
  counting() {
    const n = Math.floor((this.t - 1.5) / FIGHT.count) + 1;
    if (n > this.count && n >= 1) {
      this.count = n;
      this.sfx.count(n);
      return true;
    }
    return false;
  }

  _oppDown() {
    const { brain, S } = this;
    if (!this.counting()) return;
    if (this.riseAt && this.count >= this.riseAt) {
      brain.rise();
      brain.hp = S.hp * (brain.kd === 1 ? 0.4 : 0.26);
      brain.st = S.stamina * 0.6;
      this.phase = 'oppRise';
      this.t = 0;
      this.banner.show(String(this.count), 'He beats the count', '#ffffff', 1.4);
    } else if (this.count >= 10) this.finish(true, 'KO');
    else this.banner.show(String(this.count), '', '#ffffff', 1.2);
  }

  _oppRise() {
    if (this.t < 1.7) return;
    this.resume();
  }

  _meDown(dt, I) {
    const { me, my, hands } = this;
    const fresh = this.counting();
    // встать: поднять обе перчатки к голове (на экране — прикрыть голову)
    const upNow = this.desktop ? I.guard === 'high' : hands.g[0].pos.y > this.head.y - 0.14 && hands.g[1].pos.y > this.head.y - 0.14;
    if (this.count >= 3 && upNow) {
      me.hp = my.hp * PLAYER.getUp[me.kd - 1];
      me.st = my.stamina * 0.6;
      this.dark = 0;
      this.phase = 'meRise';
      this.t = 0;
      this.banner.show('YOU ARE UP', '', '#3dffa0', 1.1);
      return;
    }
    if (!fresh) return;
    if (this.count >= 10) this.finish(false, 'KO');
    else this.banner.show(String(this.count), this.desktop ? 'Hold W to get up' : 'Raise both gloves to get up', '#ffffff', 1.2);
  }

  _meRise() {
    if (this.t < 1.2) return;
    this.resume();
  }

  resume() {
    this.phase = 'round';
    this.brain.fight();
    this.banner.show('FIGHT!', '', '#3dffa0', 0.8);
  }

  endRound() {
    const { brain, me, my, S } = this;
    this.sfx.bell(2);
    // судьи: раунд — тому, кто нанёс больше урона (в долях здоровья), 10:9; нокдаун — минус очко
    let mine = 10, his = 10;
    if (this.rOut > this.rIn * 1.05 + 0.005) his = 9;
    else if (this.rIn > this.rOut * 1.05 + 0.005) mine = 9;
    this.cards[0] += mine - this.rKdMe;
    this.cards[1] += his - this.rKdOpp;
    brain.strike = null;
    if (this.round >= this.rounds) {
      const win = this.cards[0] > this.cards[1] || (this.cards[0] === this.cards[1] && this.stats.out > this.stats.in);   // при равном счёте бой надо забрать: ничья — не победа
      this.finish(win, 'Decision');
      return;
    }
    this.phase = 'rest';
    this.t = 0;
    brain.hold(0, -RING.corner, true);
    me.hp += (my.hp - me.hp) * my.rest;
    me.st = my.stamina;
    brain.hp += (S.hp - brain.hp) * 0.2;
    brain.st = S.stamina;
    this.banner.show(`END OF ROUND ${this.round}`, `Judges: ${this.cards[0]} : ${this.cards[1]}`, '#ffe14d', 3.5);
  }

  _rest() {
    if (this.t < FIGHT.rest) return;
    this.round++;
    this.time = this.roundTime;
    this.brain.hold(0, clamp(this.boxer.z + 0.7, -RING.corner, -0.3), false);
    this.intro(2.4);
  }

  finish(win, method) {
    const { brain } = this;
    this.phase = 'end';
    this.t = 0;
    this.dark = 0;
    brain.strike = null;
    this.result = { win, method, ko: win && (method === 'KO' || method === 'TKO'), round: this.round, cards: this.cards.slice(), stats: this.stats };
    if (!win) brain.cheer();
    else if (method === 'Decision') brain.hold(this.boxer.x, this.boxer.z, true);
    this.sfx.bell(3);
    this.sfx.result(win);
    this.crowd(1);
    const score = `${this.cards[0]} : ${this.cards[1]}`;
    if (method === 'Decision') this.banner.show(win ? 'YOU WIN' : 'YOU LOSE', `Decision ${score}`, win ? '#3dffa0' : '#ff5a6e', FIGHT.ending);
    else if (method === 'Forfeit') this.banner.show('FORFEIT', '', '#ff5a6e', 1);
    else this.banner.show(win ? 'KNOCKOUT!' : method === 'TKO' ? 'STOPPED' : 'KNOCKED OUT', win ? `Round ${this.round}` : method === 'TKO' ? 'Three knockdowns' : `Round ${this.round}`, win ? '#3dffa0' : '#ff5a6e', FIGHT.ending);
  }

  _end() {
    if (this.t < FIGHT.ending) return;
    const cb = this.onOver, result = this.result;
    this.stop();
    cb?.(result);
  }
}
