import * as THREE from 'three';
import { canvasTex } from '../../engine/js/util.js';
import { TABLE, BALL, GAME } from './config.js';
import { makeBall, step, trace, planShot, STEP, EV, rnd } from './physics.js';
import { Referee, Score, hitWindow, other, sideOf } from './rules.js';
import { Npc } from './npc.js';

// Игра: мяч, судья, счёт и соперник. Игрока она видит через input (его каждый кадр передаёт main.js):
//   head   — где голова игрока (соперник бьёт от неё подальше)
//   hand   — где лежит мяч перед подачей игрока (Vector3) или null
//   racket — ракетка в руке (HandRacket, шлем): сталкивается с мячом по-настоящему
//   desk   — управление мышью (DeskPlayer, экран): удар рассчитывается по движению мыши
//
// Состояния: off — игра не идёт; serve — мяч в руке у подающего; toss — подброшен, но ещё не ударен;
// rally — розыгрыш; point — розыгрыш решён, мяч доскакивает; over — матч окончен.

const HL = TABLE.L / 2, HW = TABLE.W / 2, R = BALL.r;
const TRAIL = 7;

const _ev = { speed: 0, x: 0, y: 0, z: 0 }, _hit = { speed: 0 }, _out = {};
const _axis = new THREE.Vector3(), _pos = new THREE.Vector3();
const _dummy = new THREE.Object3D();

// Что написать про очко: [если выиграл игрок, если соперник].
const REASONS = {
  net: ['Opponent hit the net', 'Net!'],
  out: ['Opponent hit it out', 'Out!'],
  miss: ['Point!', 'Missed'],
  fault: ['Opponent’s serve fault', 'Serve fault'],
  volley: ['Opponent volleyed', 'Let it bounce first'],
  double: ['Opponent hit twice', 'Double hit'],
  own: ['Opponent missed the table', 'Onto your own half'],
};

export class Game {
  constructor({ scene, fx, sfx, hud, haptic, onOver, cheer }) {
    this.fx = fx;
    this.sfx = sfx;
    this.hud = hud;
    this.haptic = haptic || (() => {});
    this.onOver = onOver;
    this.cheer = cheer || (() => {});

    this.ball = makeBall();
    this.ref = new Referee();
    this.ref.onPoint = (w, r) => this.onPoint(w, r);
    this.ref.onLet = () => this.onLet();
    this.score = new Score();
    this.npc = new Npc(scene);
    this.world = { floorE: 0.8, floorMu: 0.3, bounds: null, kind: 'wood' };

    this.mode = null;
    this.level = null;
    this.state = 'off';
    this.server = 'player';
    this.serveHint = '';      // подсказка, как подбросить мяч (зависит от управления)
    this.rally = 0;           // ударов в текущем розыгрыше
    this.best = 0;            // лучший розыгрыш свободной подачи
    this.acc = 0;
    this.timer = 0;
    this.lastHit = -1;
    this.rollT = 0;
    this.input = { head: new THREE.Vector3(), hand: null, racket: null, desk: null };
    this.bigBall = 1;         // на экране мяч рисуется крупнее

    // --- мяч: полоски нужны, чтобы было видно вращение
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(R, 20, 14),
      new THREE.MeshLambertMaterial({
        emissive: 0xffffff, emissiveIntensity: 0.12,
        map: canvasTex(128, 64, (c) => {
          c.fillStyle = '#ffffff';
          c.fillRect(0, 0, 128, 64);
          c.fillStyle = 'rgba(40,50,70,0.55)';
          c.fillRect(0, 28, 128, 8);
          c.fillRect(60, 0, 8, 64);
        }),
      }),
    );
    this.mesh.visible = false;
    scene.add(this.mesh);

    this.trail = new THREE.InstancedMesh(
      new THREE.SphereGeometry(R, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, depthWrite: false }),
      TRAIL,
    );
    this.trail.frustumCulled = false;
    this.trail.visible = false;
    this.trail.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.trailPts = Array.from({ length: TRAIL }, () => new THREE.Vector3());
    scene.add(this.trail);

    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(R * 1.15, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
    );
    this.shadow.visible = false;
    scene.add(this.shadow);
  }

  get playing() { return this.state !== 'off' && this.state !== 'over'; }
  get flying() { return this.state === 'toss' || this.state === 'rally' || this.state === 'point'; }

  setEnv(env) {
    this.world = { floorE: env.floor.e, floorMu: env.floor.mu, bounds: env.bounds || null, kind: env.floor.kind };
    this.mesh.material.color.set(env.ball ?? 0xffffff);
    this.trail.material.color.set(env.ball ?? 0xffffff);
  }

  setLevel(level) {
    this.level = level;
    this.npc.setLevel(level);
    if (this.playing) this.push();
  }

  start(mode) {
    this.mode = mode;
    this.score.reset(mode.bestOf || 1, Math.random() < 0.5 ? 'player' : 'npc');
    this.npc.reset();
    this.npc.aside = false;
    this.rally = 0;
    this.setupServe();
  }

  stop() {
    this.state = 'off';
    this.npc.relax();
    this.npc.serve = null;
    this.input.desk?.plan(null);
    this.mesh.visible = this.trail.visible = this.shadow.visible = false;
  }

  // ---------------------------------------------------------------- розыгрыш

  setupServe() {
    this.state = 'serve';
    this.server = this.mode.bestOf ? this.score.server : 'player';
    this.ref.reset();
    this.npc.relax();
    this.input.desk?.plan(null);
    this.rally = 0;
    this.rollT = 0;
    const b = this.ball;
    b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0;
    if (this.server === 'npc') {
      this.npc.beginServe();
      this.push('Opponent serves');
    } else {
      this.npc.serve = null;
      this.push('Your serve', 'go');
    }
  }

  launch() {
    this.state = 'toss';
    this.acc = 0;
    this.lastHit = -1;
    for (const p of this.trailPts) p.set(this.ball.x, this.ball.y, this.ball.z);
  }

  // Игрок подбросил мяч (из того места, где он лежал в руке).
  playerToss(vx, vy, vz) {
    if (this.state !== 'serve' || this.server !== 'player' || !this.input.hand) return false;
    const b = this.ball, h = this.input.hand;
    b.x = h.x; b.y = h.y; b.z = h.z;   // подброс мог прийти раньше первого кадра нового розыгрыша
    b.vx = vx; b.vy = vy; b.vz = vz;
    b.wx = b.wy = b.wz = 0;
    this.launch();
    this.push('');
    return true;
  }

  npcToss() {
    const b = this.ball;
    this.npc.holdPos(b);
    b.vx = rnd(-0.04, 0.04); b.vy = rnd(2.6, 2.9); b.vz = 0;
    b.wx = b.wy = b.wz = 0;
    this.launch();
    this.npc.planServe(trace(b, this.world, 1.2), b);
  }

  // Удар игрока уже изменил скорость мяча — осталось сообщить судье.
  playerHit(speed) {
    const b = this.ball;
    if (b.t - this.lastHit < 0.12) return;   // всё то же касание
    this.lastHit = b.t;
    this.sfx.racket(speed);
    this.haptic(Math.min(1, 0.25 + speed * 0.07), 40);
    if (this.state === 'toss') {
      if (this.server !== 'player') return;
      this.state = 'rally';
      this.ref.begin('player');
      this.rally = 1;
    } else if (this.state === 'rally') {
      this.ref.hit('player', b.x, b.z);
      if (this.ref.live) this.rally++;
    } else return;
    this.npc.noteSpin(b);
    if (this.state === 'rally') this.replan();
  }

  // Удар с экрана: s — куда и как хотел ударить игрок (см. DeskPlayer.shot).
  deskHit(s) {
    const b = this.ball;
    if (!planShot(b, s.tx, s.tz, s, _out)) {
      // задуманный удар невозможен — хотя бы перекинуть
      const soft = { serve: s.serve, pace: 4, margin: 0.1 };
      if (!planShot(b, s.tx * 0.4, -0.6 * HL, soft, _out)) {
        _out.vx = 0; _out.vy = 2.2; _out.vz = -3; _out.wx = _out.wy = _out.wz = 0;
      }
    }
    b.vx = _out.vx; b.vy = _out.vy; b.vz = _out.vz;
    b.wx = _out.wx; b.wy = _out.wy; b.wz = _out.wz;
    this.lastHit = -1;
    this.playerHit(Math.hypot(b.vx, b.vy, b.vz) * 0.6);
  }

  npcHit(vx, vy, vz, wx, wy, wz) {
    const b = this.ball;
    b.vx = vx; b.vy = vy; b.vz = vz;
    b.wx = wx; b.wy = wy; b.wz = wz;
    this.sfx.racket(Math.hypot(vx, vy, vz) * 0.6);
    if (this.state === 'toss') {
      this.state = 'rally';
      this.ref.begin('npc');
      this.rally = 1;
    } else if (this.state === 'rally') {
      this.ref.hit('npc', b.x, b.z);
      if (this.ref.live) this.rally++;
    }
    if (this.state === 'rally') this.replan();
  }

  // Траектория изменилась: принимающий заново решает, где встретить мяч.
  replan() {
    const receiver = other(this.ref.last);
    const tr = trace(this.ball, this.world);
    const win = hitWindow(tr, this.ref, receiver);
    if (receiver === 'npc') {
      this.input.desk?.plan(null);
      this.npc.think(tr, win, this.ball, this.input.head.x);
    } else {
      this.npc.relax();
      this.input.desk?.plan(tr, win);
    }
    if (!this.mode.bestOf) this.push(null);
  }

  onEvent(code) {
    const b = this.ball, live = this.state === 'rally';
    if (code === EV.ROLL) {
      // мяч лёг и катится: каждые четверть секунды это считается ещё одним касанием
      this.rollT += STEP;
      if (live && this.rollT > 0.25) {
        this.rollT = 0;
        if (b.y > TABLE.H) this.ref.table(sideOf(b.z)); else this.ref.out();
      } else if (this.state === 'toss' && this.rollT > 0.25) this.retake();
      return;
    }
    if (code === EV.TABLE) this.sfx.table(_ev.speed);
    else if (code === EV.NET) this.sfx.net(_ev.speed);
    else this.sfx.floor(_ev.speed, this.world.kind);
    if (this.state === 'toss') {
      if (code !== EV.NET) this.retake();
      return;
    }
    if (!live) return;
    if (code === EV.TABLE) this.ref.table(sideOf(_ev.z));
    else if (code === EV.NET) this.ref.net();
    else this.ref.out();
    if (this.state === 'rally') this.replan();
  }

  // Подброшенный мяч упал без удара — подаём заново, без штрафа.
  retake() {
    this.npc.relax();
    this.npc.serve = null;
    this.after('Toss again', 0.7);
  }

  after(msg, time, tone) {
    this.state = 'point';
    this.timer = time;
    this.input.desk?.plan(null);
    this.push(msg, tone);
  }

  onPoint(winner, reason) {
    const b = this.ball, mine = winner === 'player';
    this.npc.relax();
    let msg = REASONS[reason][mine ? 0 : 1], tone = mine ? 'win' : 'lose';
    this.fx.popup(msg, _pos.set(b.x, Math.max(b.y, TABLE.H) + 0.25, b.z), mine ? '#7dffb0' : '#ff8a8a', 0.8);
    if (this.mode.bestOf) {
      const pts = { ...this.score.pts };
      pts[winner]++;
      const res = this.score.add(winner);
      if (res === 'point') {
        this.sfx.point(mine);
        this.cheer(mine ? 0.6 : 0.3);
      } else {
        msg = `${mine ? 'You take' : 'Opponent takes'} the game ${pts.player}:${pts.npc}`;
        this.sfx.game(mine);
        this.cheer(1);
      }
    } else {
      this.best = Math.max(this.best, this.rally);
      this.sfx.point(mine);
      this.cheer(this.rally > 6 ? 0.8 : 0.3);
    }
    this.after(msg, this.score.winner ? 2.2 : GAME.linger, tone);
  }

  onLet() {
    const b = this.ball;
    this.npc.relax();
    this.sfx.let();
    this.fx.popup('LET', _pos.set(b.x, b.y + 0.25, b.z), '#ffe14d', 0.8);
    this.after('Let — serve again', 1.1);
  }

  next() {
    if (this.mode.bestOf && this.score.winner) {
      this.state = 'over';
      this.mesh.visible = this.trail.visible = this.shadow.visible = false;
      this.onOver(this.score);
    } else this.setupServe();
  }

  // Состояние для табло.
  push(msg, tone = '') {
    if (msg !== null) { this.msg = msg; this.tone = tone; }
    const s = this.score, serving = this.state === 'serve' || this.state === 'toss' || this.state === 'rally';
    this.hud({
      match: !!this.mode.bestOf, mode: this.mode.name, level: this.level.name,
      you: s.pts.player, cpu: s.pts.npc, gamesYou: s.games.player, gamesCpu: s.games.npc, bestOf: s.bestOf,
      server: serving ? this.server : null, rally: this.rally, best: this.best,
      msg: this.msg, tone: this.tone,
      hint: this.state === 'serve' && this.server === 'player' ? this.serveHint : '',
    });
  }

  // -------------------------------------------------------------------- кадр

  update(dt, input) {
    this.input = input;
    const b = this.ball;
    this.npc.update(dt, b, this.flying);
    if (!this.playing) return;

    if (this.state === 'serve') {
      if (this.server === 'npc') {
        this.npc.holdPos(b);
        if (this.npc.serveReady()) this.npcToss();
      } else if (input.hand) {
        b.x = input.hand.x; b.y = input.hand.y; b.z = input.hand.z;
      }
    } else if (this.state === 'point') {
      this.timer -= dt;
      if (this.timer <= 0) this.next();
    }
    if (this.flying) this.simulate(dt, input);
    this.draw(dt, input);
  }

  simulate(dt, input) {
    const b = this.ball;
    this.acc += dt;
    const n = Math.min(40, Math.floor(this.acc / STEP));
    this.acc = Math.min(this.acc - n * STEP, STEP);
    for (let i = 0; i < n; i++) {
      const px = b.x, py = b.y, pz = b.z;
      const code = step(b, STEP, this.world, _ev);
      if (code) this.onEvent(code); else this.rollT = 0;
      if (input.racket) {
        if (input.racket.collide(b, px, py, pz, i / n, (i + 1) / n, _hit)) this.playerHit(_hit.speed);
      } else if (input.desk) {
        const s = input.desk.check(b, pz, this);
        if (s) this.deskHit(s);
      }
      this.npc.tick(b, this);
      if (b.y < -1 || Math.abs(b.x) > 30 || Math.abs(b.z) > 30) {
        // улетел за пределы мира
        if (this.state === 'rally') this.ref.out();
        else if (this.state === 'toss') this.retake();
        b.vx = b.vy = b.vz = 0;
        b.y = Math.max(b.y, R);
        break;
      }
    }
  }

  draw(dt, input) {
    const b = this.ball, m = this.mesh;
    const held = this.state === 'serve';
    m.visible = !(held && this.server === 'player' && !input.hand);
    const k = this.flying ? this.acc : 0;   // доля шага, которую физика ещё не прошла
    m.position.set(b.x + b.vx * k, b.y + b.vy * k, b.z + b.vz * k);
    m.scale.setScalar(this.bigBall);
    const w = Math.hypot(b.wx, b.wy, b.wz);
    if (w > 0.5) m.rotateOnWorldAxis(_axis.set(b.wx / w, b.wy / w, b.wz / w), w * dt);

    // тень: на столе, если мяч над ним, иначе на полу
    const overTable = Math.abs(b.x) < HW && Math.abs(b.z) < HL && b.y > TABLE.H;
    const ground = overTable ? TABLE.H : 0, h = Math.max(0, m.position.y - ground - R);
    this.shadow.visible = m.visible && h < 2.5;
    this.shadow.position.set(m.position.x, ground + 0.004, m.position.z);
    this.shadow.scale.setScalar((1 + h * 1.5) * this.bigBall);
    this.shadow.material.opacity = 0.45 / (1 + h * 3);

    // шлейф
    const fast = this.flying && Math.hypot(b.vx, b.vy, b.vz) > 2;
    this.trail.visible = m.visible && fast;
    for (let i = TRAIL - 1; i > 0; i--) this.trailPts[i].copy(this.trailPts[i - 1]);
    this.trailPts[0].copy(m.position);
    if (this.trail.visible) {
      for (let i = 0; i < TRAIL; i++) {
        _dummy.position.copy(this.trailPts[i]);
        _dummy.scale.setScalar(this.bigBall * (1 - (i + 1) / (TRAIL + 2)));
        _dummy.updateMatrix();
        this.trail.setMatrixAt(i, _dummy.matrix);
      }
      this.trail.instanceMatrix.needsUpdate = true;
    }
  }
}
