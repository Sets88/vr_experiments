import * as THREE from 'three';
import { TABLE, BALL, GAME, HL, HW, HEAD_Z, FOOT_Z } from './config.js';
import { makeBalls, step, STEP, strike, anyMoving, halt, freeSpot, spotFree, castAim } from './physics.js';
import { Rules, other } from './rules.js';
import { BallsView } from './balls.js';
import { Npc } from './npc.js';
import { AimGuide } from './cue.js';

// Партия: шары, судья, соперник и очерёдность ходов. Как именно бьёт игрок (кием в шлеме или мышью),
// игра не знает: main.js зовёт shoot() с готовым ударом и placeCue(), когда биток переставляют «с руки».
//
// Состояния: off — игры нет; aim — бьющий целится, шары стоят; roll — шары катятся; over — партия кончилась.

const R = BALL.r;
const FOUL = { scratch: 'cue ball potted', nohit: 'no ball hit', wrong: 'wrong ball first' };
const GROUP = { solid: 'solids', stripe: 'stripes' };
const _pos = new THREE.Vector3();

export class Game {
  constructor({ scene, fx, sfx, hud, onOver }) {
    this.fx = fx;
    this.sfx = sfx;
    this.hud = hud;
    this.onOver = onOver;

    this.balls = makeBalls(16);
    this.view = new BallsView(scene);
    this.view.visible = false;
    this.rules = new Rules();
    this.npc = new Npc(scene);
    this.guide = new AimGuide(scene);
    this.cast = {};

    this.mode = null;
    this.level = null;
    this.state = 'off';
    this.inHand = false;        // false | 'table' — биток ставится куда угодно | 'kitchen' — только в дом
    this.breaker = 'player';    // кто разбивает следующую партию
    this.hints = { aim: '', inHand: '', kitchen: '' };   // подсказки по управлению — их задаёт main.js
    this.msg = '';
    this.tone = '';
    this.acc = 0;
    this.rollT = 0;
    this.settle = 0;
    this.log = null;
    this.clicks = 0;

    this.ev = {
      ball: (i, j, speed) => {
        if (this.log.first < 0 && (i === 0 || j === 0)) this.log.first = i === 0 ? j : i;
        if (this.clicks++ < 5) this.sfx.ball(speed);
      },
      cushion: (i, speed) => {
        if (this.clicks++ < 6) this.sfx.cushion(speed);
      },
      pocket: (i, p) => {
        if (i === 0) this.log.scratch = true;
        else this.log.pocketed.push(i);
        this.view.drop(i, this.balls[i], p);
        this.sfx.pocket();
      },
    };
  }

  get playing() { return this.state === 'aim' || this.state === 'roll'; }
  get turn() { return this.rules.turn; }
  // Игрок может бить (и переставлять биток, если он «с руки»).
  get canShoot() { return this.state === 'aim' && this.rules.turn === 'player'; }
  get cueBall() { return this.balls[0]; }

  setLevel(level) {
    this.level = level;
    this.npc.setLevel(level);
    if (this.playing) this.push();
  }

  start(mode) {
    this.mode = mode;
    this.rules.start(mode.id, this.breaker);
    this.breaker = other(this.breaker);
    this._rack();
    this.npc.reset();
    this.npc.visible = true;
    this.acc = 0;
    this.say(this.rules.turn === 'player' ? 'Your break' : 'Opponent breaks', 'go');
    this.beginTurn('kitchen');
  }

  // Пирамида и биток на исходных местах.
  _rack() {
    for (const b of this.balls) {
      b.on = false;
      halt(b);
    }
    for (const s of this.rules.rack()) {
      const b = this.balls[s.id];
      b.on = true;
      b.x = s.x;
      b.z = s.z;
    }
    const cue = this.balls[0];
    cue.on = true;
    cue.x = 0;
    cue.z = HEAD_Z + 0.14;
    this.view.reset();
    this.view.mark(this.balls, []);
    this.view.visible = true;
  }

  // Заставка: расставленные шары на столе, игры нет.
  demo(mode) {
    this.state = 'off';
    this.rules.start(mode.id, 'player');
    this._rack();
    this.npc.visible = false;
    this.guide.hide();
  }

  stop() {
    this.state = 'off';
    this.view.visible = false;
    this.npc.visible = false;
    this.guide.hide();
  }

  say(msg, tone = '') {
    this.msg = msg;
    this.tone = tone;
  }

  popup(text, color) {
    this.fx.popup(text, _pos.set(0, TABLE.H + 0.42, 0), color, 1.25);
  }

  beginTurn(inHand) {
    this.state = 'aim';
    this.inHand = inHand;
    const r = this.rules, targets = r.legal(this.balls);
    if (r.turn === 'npc') {
      const onEight = targets.length === 1 && targets[0] === 8;
      this.npc.begin(this.balls, { targets, avoid: this.mode.id === 'eight' && !onEight ? [8] : [], inHand, breaking: r.breaking });
      this.view.mark(this.balls, []);
    } else {
      this.npc.wait();
      // обвести шары, которые можно бить, — если выбор действительно ограничен (своя группа, младший шар)
      const on = this.balls.filter((b) => b.on && b.id !== 0).length;
      this.view.mark(this.balls, targets.length < on && targets.length <= 7 ? targets : []);
    }
    this.push();
  }

  // Удар: { dx, dz — направление, speed, a, b — винт, miscue }. who — кто бьёт.
  shoot(shot, who) {
    if (this.state !== 'aim' || this.rules.turn !== who) return false;
    strike(this.balls[0], shot.dx, shot.dz, shot.speed, shot.a || 0, shot.b || 0);
    this.state = 'roll';
    this.inHand = false;
    this.rollT = 0;
    this.settle = 0;
    this.log = { first: -1, pocketed: [], scratch: false };
    this.guide.hide();
    this.view.mark(this.balls, []);
    if (shot.miscue) {
      this.sfx.miscue();
      this.popup('Miscue!', '#ff8a8a');
    } else this.sfx.cue(shot.speed);
    this.say('');
    this.push();
    return true;
  }

  // Переставить биток «с руки». force — без проверки, чей ход (ставит соперник).
  placeCue(x, z, force = false) {
    if (!force && !(this.canShoot && this.inHand)) return false;
    const zMin = this.inHand === 'kitchen' ? HEAD_Z : -HL + R;
    x = Math.max(-HW + R, Math.min(HW - R, x));
    z = Math.max(zMin, Math.min(HL - R, z));
    const cue = this.balls[0];
    if (!spotFree(this.balls, x, z, 0)) {
      const s = freeSpot(this.balls, x, z, 0, zMin);
      // прыгать далеко от руки незачем — пусть лучше останется, где был
      if (Math.hypot(s.x - x, s.z - z) > 0.08 && !force) return false;
      x = s.x;
      z = s.z;
    }
    cue.x = x;
    cue.z = z;
    cue.on = true;
    halt(cue);
    if (force) this.sfx.place();
    return true;
  }

  // Линия прицела для направления (dx, dz); noAim() её прячет.
  aimLine(dx, dz) {
    if (!this.canShoot) return this.guide.hide();
    castAim(this.balls, this.balls[0], dx, dz, this.cast);
    this.guide.show(this.balls[0], dx, dz, this.cast, this.balls);
  }

  noAim() { this.guide.hide(); }

  // input: { head — где голова игрока (Vector3) }.
  update(dt, now, input) {
    if (this.state === 'off') {
      if (this.view.group.visible) this.view.update(this.balls, dt, now, false);
      return;
    }
    this.clicks = 0;
    const shot = this.npc.update(dt, this, input.head);
    if (shot) this.shoot(shot, 'npc');

    if (this.state === 'roll') {
      this.acc += dt;
      while (this.acc >= STEP) {
        step(this.balls, STEP, this.ev);
        this.acc -= STEP;
      }
      this.rollT += dt;
      if (!anyMoving(this.balls) || this.rollT > GAME.maxRoll) {
        this.settle += dt;
        if (this.settle > GAME.settle) this.resolve();
      }
    }
    this.view.update(this.balls, dt, now, this.canShoot && this.inHand);
  }

  resolve() {
    for (const b of this.balls) halt(b);
    const r = this.rules, shot = this.log;
    const v = r.resolve(this.balls, shot);
    for (const id of v.respot) {
      const b = this.balls[id], s = freeSpot(this.balls, 0, FOOT_Z, id);
      b.on = true;
      b.x = s.x;
      b.z = s.z;
    }
    if (shot.scratch) {
      const cue = this.balls[0], s = freeSpot(this.balls, 0, HEAD_Z, 0);
      cue.on = true;
      cue.x = s.x;
      cue.z = s.z;
    }

    const you = v.shooter === 'player';
    if (v.winner) {
      const won = v.winner === 'player';
      const who = you ? 'You' : 'Opponent';
      const line = {
        eight: `${who} potted the 8`, eightearly: `${who} potted the 8 too early`, eightfoul: `${who} fouled on the 8`,
        nine: `${who} potted the 9`, score: `${r.score.player} : ${r.score.npc}`,
      }[v.reason] || '';
      this.state = 'over';
      this.guide.hide();
      this.view.mark(this.balls, []);
      this.say(won ? 'You win' : 'You lose', won ? 'win' : 'lose');
      this.push();
      this.onOver?.({ won, line1: line, line2: `${this.mode.name} · ${this.level.name}` });
      return;
    }

    if (v.foul) {
      this.sfx.foul();
      this.say(you ? `Foul: ${FOUL[v.reason]}. Opponent has ball in hand` : `Opponent’s foul: ${FOUL[v.reason]}. You have ball in hand`, you ? 'lose' : 'win');
      this.popup('Foul', you ? '#ff8a8a' : '#7dffb0');
    } else if (v.assigned) {
      const mine = GROUP[r.groups.player];
      this.say(you ? `Potted! You play ${mine}` : `Opponent takes ${GROUP[r.groups.npc]} — you play ${mine}`, 'go');
      this.popup(`You: ${mine}`, '#ffe14d');
    } else if (v.keep) {
      this.say(you ? 'Potted! Shoot again' : 'Opponent potted and shoots again', you ? 'win' : 'lose');
      if (you) this.popup('Nice shot!', '#7dffb0');
    } else if (you) this.say(v.potted ? 'Not your ball. Opponent’s turn' : 'No pot. Opponent’s turn', '');
    else {
      this.say('Your turn', 'go');
      this.sfx.turn();
    }
    if (v.respot.length) this.msg += ` · the ${v.respot.join(', ')} is back on the table`;
    this.beginTurn(v.inHand);
  }

  // Данные для табло и строки состояния.
  status() {
    const r = this.rules, kind = this.mode.id;
    const d = {
      mode: this.mode.name, level: this.level.name, kind, turn: r.turn, over: this.state === 'over',
      msg: this.msg, tone: this.tone, hint: '',
      you: { label: '', balls: [] }, cpu: { label: '', balls: [] }, score: null, rest: [],
    };
    if (kind === 'eight') {
      for (const [who, side] of [['player', d.you], ['npc', d.cpu]]) {
        if (r.open) side.label = 'open table';
        else {
          side.label = GROUP[r.groups[who]];
          side.balls = r.remaining(this.balls, who);
          if (!side.balls.length) side.balls = [8];
        }
      }
    } else {
      d.rest = r.remaining(this.balls, 'player').sort((a, b) => a - b);
      if (kind === 'free') d.score = { you: r.score.player, cpu: r.score.npc, target: GAME.freeTarget };
    }
    if (this.state === 'aim') {
      if (r.turn === 'npc') d.hint = this.inHand ? 'Opponent is placing the cue ball' : 'Opponent is at the table';
      else d.hint = this.inHand === 'kitchen' ? this.hints.kitchen : this.inHand ? this.hints.inHand : this.hints.aim;
    }
    return d;
  }

  push() { this.hud?.(this.status()); }
}
