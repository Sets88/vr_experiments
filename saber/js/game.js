import { BoxBatch } from '../../engine/js/batch.js';
import { CFG, squads, squadSize } from './config.js';
import { Road } from './road.js';
import { PieceBatch, SkinBatch, BladeBatch, Trail, Shadows } from './draw.js';
import { MarkBatch, addMark, addHole } from './marks.js';
import { Blood } from './blood.js';
import { Props, arrowGeo, knifeGeo } from './models.js';
import * as THREE from 'three';
import { Enemies } from './enemies.js';
import { Shots } from './shots.js';
import { Arms } from './arms.js';
import { Drones } from './drones.js';
import { Climb } from './climb.js';
import { stepDoll, splitBody, cleave, weld, Doll, setPits } from './ragdoll.js';
import { clipSeg, section, pierced } from '../../engine/js/cut.js';
import { tp, td, itp, segSeg, segOut, norm, cross, dot } from './mat.js';
import { chestAt, toDoll, chain, ghostPart, limitOf, TEMPLATES, UARM_L, HAND_L, UARM_R, HAND_R, FARM_L, FARM_R } from './people.js';

// Игра: круг за кругом по одной дороге. Здесь — ход круга (отряды, выход, смерть) и всё, что происходит между
// клинком игрока и остальным миром.
//
// Взмах меча за кадр делится на короткие шаги (конец клинка проходит не больше CFG.step за шаг), и на каждом:
//   • клинок игрока упирается в клинок рыцаря — дальше он в этом кадре не идёт и стоит, пока рука не отведёт
//     его обратно: следующий кадр снова ведёт клинок оттуда, где он встал, к руке, и снова упирается;
//   • клинок рыцаря, который бьёт, упирается в клинок игрока — удар отбит, или доходит до тела игрока;
//   • клинок игрока входит в кусок тела — запоминается, где он вошёл (в осях куска); когда он вышел, через
//     линию входа и линию выхода проводится плоскость, и кусок делится ровно по ней (ragdoll.js). Клинок в
//     теле, голове или ноге убивает сразу; в руке — нет: рука отлетает, а враг остаётся жив (sever).
//     Делится только то, что клинок прошёл насквозь, от края до края: всё сечение куска должно лежать в
//     полосе, которую клинок замёл. Иначе на куске остаётся след — дыра там, где клинок вошёл (и вышел с
//     другой стороны), и прорез там, где его вели, — а кусок цел (marks.js);
//   • так же клинок режет укрытия — домики, баррикады, ящики (road.js): отрезанное падает обломком;
//   • так же он режет дронов (drones.js): задетый клинком дрон падает, прошедший сквозь него клинок делит его;
//   • заряд пистолета, оказавшийся у клинка, отлетает: попал точно в клинок — обратно в стрелявшего, иначе —
//     вбок, в ту сторону, с которой он прошёл.

const CAP = [0.2, 0.012, 0.012], CAP_STONE = [0.035, 0.03, 0.027], CAP_METAL = [0.09, 0.09, 0.1];      // срез тела, стены и дрона, когда остынут
const CARVE_MIN = 0.05, SLIT_R = 0.009, HOLE_R = 0.016, BOLT_R = 0.03;                  // полуширина прореза, радиус дыры от клинка и от заряда
const MAX_LINES = 72;
const _sec = [], _l2 = new Float64Array(MAX_LINES * 4), _qb = new Float64Array(MAX_LINES * 4), _near = [], _hit = { t0: 2, f0: null, t1: -1, f1: null };
const ARM_LEN = { [UARM_L]: 0.29, [UARM_R]: 0.29, [FARM_L]: 0.26, [FARM_R]: 0.26 };
const isArm = (bone) => bone >= UARM_L && bone <= HAND_R;
const _ss = segOut(), _o = [0, 0];
const _ca = [0, 0, 0], _cb = [0, 0, 0], _oa = [0, 0, 0], _ob = [0, 0, 0], _na = [0, 0, 0], _nb = [0, 0, 0], _c0 = [0, 0, 0], _c1 = [0, 0, 0];
const _la = [0, 0, 0], _lb = [0, 0, 0], _w = [0, 0, 0], _w2 = [0, 0, 0], _n = [0, 0, 0], _d = [0, 0, 0], _e = [0, 0, 0], _q0 = [0, 0, 0], _q1 = [0, 0, 0], _t = [0, 0, 0], _vp = [0, 0, 0];
const _P = { x: 0, y: 0, z: 0 };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const set = (o, a) => { o[0] = a[0]; o[1] = a[1]; o[2] = a[2]; };
const rand = (a, b) => a + Math.random() * (b - a);
// С какой стороны от отрезка a→b лежит отрезок c→d: знак меняется, когда один проходит сквозь другой.
function side(a, b, c, d) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2];
  return (uy * vz - uz * vy) * (c[0] - a[0]) + (uz * vx - ux * vz) * (c[1] - a[1]) + (ux * vy - uy * vx) * (c[2] - a[2]);
}

export class Game {
  // hooks: pulse(рука 0 | 1, сила, мс), place(x, z) — поставить игрока, loop(n) — пройден круг n
  constructor({ scene, camera, fx, sfx, hud, hooks }) {
    this.scene = scene; this.camera = camera; this.fx = fx; this.sfx = sfx; this.hud = hud; this.hooks = hooks;
    this.road = new Road(scene);
    this.pieces = new PieceBatch(scene);
    this.holed = new PieceBatch(scene, 36000, true);      // тела и укрытия со сквозными дырами
    this.marks = new MarkBatch(scene);
    this.skins = new Map(TEMPLATES.map((t) => [t, [new SkinBatch(scene, t), new SkinBatch(scene, t.far)]]));      // [вблизи, вдали]
    this.blood = new Blood(scene);
    this.arrowsB = new Props(scene, arrowGeo(), new THREE.MeshLambertMaterial({ vertexColors: true }), 64);
    this.knivesB = new Props(scene, knifeGeo(), new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 80, specular: 0x707070 }), 48);
    this.blood.pitAt = (z) => this.road.pitAt(z);
    setPits(this.road.pits, CFG.pit.depth, this.road.walls);
    this.shadows = new Shadows(scene);
    this.lit = new BoxBatch(scene, 700);
    this.glow = new BoxBatch(scene, 260, { glow: true });
    this.blades = new BladeBatch(scene, 160);
    this.trail = new Trail(scene);
    this.enemies = new Enemies(this);
    this.shots = new Shots(this);
    this.arms = new Arms(this);
    this.drones = new Drones(this);
    this.climb = new Climb(this);
    this.player = { head: [0, 1.6, CFG.startZ], yaw: 0, hp: CFG.hp, hitT: -9 };
    this.dolls = [];
    this.cutting = [];        // куски, в которых сейчас клинок
    this.later = [];          // надрезы укрытий, которые ещё предстоит сделать: [ячейка, запись, …]
    this.queue = [];          // враги отряда, которым ещё выходить: [вид, x, z]
    this.bodies = 0;
    this.stepId = 0;
    this.now = 0;
    this.level = 1;
    this.state = 'idle';      // idle — заставка, play, dead
    this.deadT = 0;
    this.plan = [];
    this.next = 0;
    this.kills = 0;
    this.deaths = 0;
    this.clashT = 0; this.sizzleT = 0; this.warnT = 0; this.strainT = 0;
    this.open = false;
    this.vr = false;
  }

  // Начать круг level с начала дороги.
  start(level) {
    this.level = level;
    this.enemies.clear();
    this.drones.clear();
    this.climb.reset();
    this.shots.clear();
    this.dolls.length = 0;
    this.cutting.length = 0;
    this.later.length = 0;
    this.blood.clear();
    this.road.reset();
    this.plan = squads(level);
    this.next = 0;
    this.queue.length = 0;
    this.player.hp = CFG.hp;
    this.player.hitT = -9;
    this.arms.reset();
    this.trail.clear();
    this.state = 'play';
    this.open = false;
    this.hooks.place(0, CFG.startZ);
    this.hud.msg(level === 1 ? 'Reach the far gate — and leave no one standing' : `Loop ${level}: more of them`, '#7dffa0', 4);
  }

  // Сколько врагов осталось в круге: те, кто ещё дерётся, и те, что ещё не вышли на дорогу.
  left() {
    let n = this.enemies.fighting() + this.drones.count + this.queue.length;
    for (let i = this.next; i < this.plan.length; i++) n += squadSize(this.plan[i]);
    return n;
  }

  spawn() {
    const head = this.player.head, en = this.enemies, queue = this.queue;
    // отряд выходит по одному за кадр: разом — заметная заминка
    if (queue.length) { const q = queue.shift(); en.spawn(q[0], q[1], q[2]); }
    while (this.next < this.plan.length && -head[2] >= this.plan[this.next].trigger) {
      const sq = this.plan[this.next], size = squadSize(sq) - sq.drones;
      const now = en.fighting() + queue.length;
      if (now && now + size > CFG.alive) break;
      if (sq.drones && this.drones.count + sq.drones > 8) break;      // стайки не копятся
      this.next++;
      if (sq.drones) this.drones.pack(sq.drones);
      const z0 = Math.max(head[2] - CFG.spawnAhead, -CFG.length - 5);
      const put = (kind) => {
        // не внутри домика
        for (let k = 0; k < 8; k++) {
          this.road.collide(rand(-8.4, 8.4), z0 - rand(0, 7), 0.5, _o);
          if (!this.road.inRoom(_o[0], _o[1])) break;
        }
        // и не над провалом
        const pit = this.road.pitAt(_o[1], 0.6);
        if (pit) _o[1] = pit.z0 - 1;
        // и не в стене
        const wall = this.road.wallAt(_o[1], 0.8);
        if (wall) _o[1] = wall.z0 - 1.2;
        queue.push([kind, _o[0], Math.max(_o[1], -CFG.length - 5.8)]);
      };
      for (let i = 0; i < sq.troopers; i++) put('trooper');
      for (let i = 0; i < sq.knights; i++) put('knight');
      for (let i = 0; i < sq.staffs; i++) put('staff');
      for (let i = 0; i < sq.runners; i++) put('runner');
    }
  }

  // Куда игроку можно встать: укрытия, стены, закрытый выход. Пишет в out [x, z].
  limit(x, z, out) {
    this.road.collide(x, z, CFG.playerRadius, out);
    // стена поперёк дороги: пока игрок не наверху, она его не пускает — с той стороны, где он стоял
    for (const w of this.road.walls) {
      const r = CFG.playerRadius;
      if (this.climb.y < w.h - 0.3 && out[1] < w.z1 + r && out[1] > w.z0 - r) out[1] = this.player.head[2] >= w.zc ? w.z1 + r : w.z0 - r;
    }
    const end = -CFG.length;
    if (!this.open && out[1] < end + 0.6) {
      out[1] = end + 0.6;
      if (this.state === 'play' && this.now - this.warnT > 3) { this.warnT = this.now; const n = this.left(); this.hud.msg(`The gate is sealed: ${n} ${n === 1 ? 'enemy' : 'enemies'} left`, '#ff9a7a', 2.5); }
    } else if (out[1] < end + 0.4) out[0] = Math.max(-3.6, Math.min(3.6, out[0]));
    return out;
  }

  onKill() { this.kills++; }

  // Рыцарь показал, куда ударит. На экране голограмма у бедра в кадр не попадает — подсказка ещё и словами.
  onTell(p) {
    if (this.vr || this.state !== 'play') return;
    const q = p.ai.q;
    this.hud.msg(`Strike coming: ${q.hi ? 'high' : 'low'} ${q.sx > 0 ? 'left' : 'right'} — hold block`, '#ffb347', 1.1);
  }

  // ------------------------------------------------------------------ кадр

  // ctl: { vr, head: Vector3, yaw, hands: [{ on, m, pos, grip, gripDown, trig, trigDown }], select, use, useDown, alt, mx, my }
  update(dt, ctl) {
    this.now += dt;
    this.vr = ctl.vr;
    const head = this.player.head, P = this.player;
    this.climb.update(dt, ctl);      // провалы и рукоходы: двигает игрока
    head[0] = ctl.head.x; head[1] = ctl.head.y; head[2] = ctl.head.z;
    P.yaw = ctl.yaw;
    if (this.state === 'dead') {
      this.deadT -= dt;
      if (this.deadT <= 0) this.start(this.level);
    }
    if (this.state === 'play') this.spawn();
    this.arms.update(dt, ctl);
    this.enemies.update(dt);
    this.drones.update(dt);
    this.swing(dt, ctl);
    this.carveSome();
    this.shots.update(dt);
    this.stepDolls(dt);
    this.blood.update(dt);
    if (this.state === 'play') {
      if (P.hp < CFG.hp && this.now - P.hitT > CFG.regenDelay) P.hp = Math.min(CFG.hp, P.hp + CFG.regen * dt);
      const open = this.left() === 0;
      if (open && !this.open) { this.hud.msg('The gate is open', '#7dffa0', 3); this.sfx.win(); }
      this.open = open;
      if (open && head[2] < -CFG.length - 0.7) {
        this.hooks.loop(this.level);
        this.fx.flash(0xffffff, 0.8);
        this.start(this.level + 1);
      }
    }
    const S = this.arms.saber;
    this.sfx.hum(S.on, S.on ? dist(S.b, S.pb2 || S.b) / Math.max(dt, 1e-3) : 0);
    (S.pb2 || (S.pb2 = [0, 0, 0]))[0] = S.b[0]; S.pb2[1] = S.b[1]; S.pb2[2] = S.b[2];
    this.draw();
    this.hud.vitals(P.hp, this.level, Math.max(0, Math.round(CFG.length + head[2])), this.left(), this.arms.arrows, this.state === 'dead');
  }

  // Заставка: камера висит над началом дороги.
  idle(dt) {
    this.now += dt;
    this.blood.update(dt);
    this.draw();
  }

  // Отложенные надрезы укрытий: хотя бы один за кадр и дальше, пока есть время.
  carveSome() {
    const L = this.later;
    if (!L.length) return;
    const t0 = performance.now();
    let k = 0;
    do {
      const body = L[k], c = L[k + 1];
      k += 2;
      // ячейка уже выпала вместе с соседями — резать нечего
      if (body.fixed) this.finish(body, c);
    } while (k < L.length && performance.now() - t0 < 0.6);
    L.splice(0, k);
  }

  stepDolls(dt) {
    const dolls = this.dolls, head = this.player.head;
    let live = 0, n = 0, rubble = 0;
    for (let i = dolls.length - 1; i >= 0; i--) {
      const d = dolls[i];
      if (!d.bodies.length) { dolls.splice(i, 1); continue; }
      if (d.sink > 0) {
        d.sink -= dt;
        for (const b of d.bodies) b.M[13] -= dt * 0.7;
        if (d.sink <= 0) { this.forget(d); dolls.splice(i, 1); }
        continue;
      }
      if (d.at[2] > head[2] + 45) { this.forget(d); dolls.splice(i, 1); continue; }
      // обломок опирается на укрытия рядом
      if (d.debris && !d.asleep) d.statics = this.road.near(d.at[2], 6, d.statics || []);
      stepDoll(d, dt);
      if (d.debris) rubble++; else live++;
      n += d.bodies.length;
    }
    this.bodies = n;
    // слишком много тел или обломков: самое старое уходит в землю
    if (live > CFG.maxDolls || n > CFG.maxBodies) {
      const old = dolls.find((d) => d.sink <= 0 && !d.debris) || dolls.find((d) => d.sink <= 0);
      if (old) { old.sink = 1.6; old.asleep = true; }
    }
    if (rubble > CFG.maxRubble) {
      const old = dolls.find((d) => d.sink <= 0 && d.debris);
      if (old) { old.sink = 1.6; old.asleep = true; }
    }
  }

  forget(doll) {
    for (let i = this.cutting.length - 1; i >= 0; i--) if (this.cutting[i].doll === doll) { this.cutting[i].cut = null; this.cutting.splice(i, 1); }
  }

  // ------------------------------------------------------------------ взмах

  swing(dt, ctl) {
    const S = this.arms.saber, en = this.enemies, head = this.player.head, on = S.on, play = this.state === 'play';
    if (on && S.fresh) { S.fresh = false; set(S.pa, S.ra); set(S.pb, S.rb); }
    if (!on) {
      for (let i = this.cutting.length - 1; i >= 0; i--) this.finish(this.cutting[i]);
      set(S.a, S.ra); set(S.b, S.rb); set(S.pa, S.ra); set(S.pb, S.rb);
    }
    _c0[0] = head[0]; _c0[1] = head[1] - CFG.bodyH; _c0[2] = head[2]; _c1[0] = head[0]; _c1[1] = head[1] + 0.08; _c1[2] = head[2];
    // клинки рыцарей рядом с игроком
    const near = this.near || (this.near = []);
    near.length = 0;
    let travel = 0;
    for (const eb of en.blades) {
      if (eb.owner.dist > 4.5) continue;
      near.push(eb);
      if (eb.owner.ai.striking || on) travel = Math.max(travel, dist(eb.pa, eb.a), dist(eb.pb, eb.b));
      eb.d = on ? Math.sqrt(segSeg(S.pa, S.pb, eb.pa, eb.pb, null)) : 9;
      eb.sg = on ? side(S.pa, S.pb, eb.pa, eb.pb) : 0;
    }
    // M шагов нужно клинку игрока, чтобы дойти до руки; за кадр делается не больше maxSteps — упёршийся клинок,
    // от которого рука ушла далеко, возвращается к ней теми же короткими шагами и снова упирается
    const M = Math.max(1, Math.ceil((on ? Math.max(dist(S.pa, S.ra), dist(S.pb, S.rb)) : 0) / CFG.step));
    const N = Math.max(1, Math.min(CFG.maxSteps, Math.max(M, Math.ceil(travel / CFG.step))));
    set(_ca, S.pa); set(_cb, S.pb);
    // Клинок, упёршийся в клинок рыцаря, стоит, пока рука не вернётся на свою сторону от него: обойти блок,
    // продавив руку насквозь и подняв её над чужим клинком, нельзя — только отвести меч назад
    let stop = false, by = null, held = false;
    if (on && S.lockEb) {
      const eb = S.lockEb, o = eb.owner, st = o.ai.state;
      if (en.list.indexOf(o) < 0 || st === 'windup' || st === 'strike') S.lockEb = null;
      else {
        // место, которым клинок упёрся, и его конец — у руки они сейчас всё ещё за клинком рыцаря?
        const n = S.lockN, s = S.lockS, k = S.lockK;
        let q = 0, qt = 0;
        for (let i = 0; i < 3; i++) {
          const c = eb.a[i] + (eb.b[i] - eb.a[i]) * k;
          q += (S.ra[i] + (S.rb[i] - S.ra[i]) * s - c) * n[i]; qt += (S.rb[i] - c) * n[i];
        }
        if (q > -0.02 || qt > -0.02) { held = true; by = o; } else S.lockEb = null;
      }
    } else if (!on) S.lockEb = null;
    // после блока клинок догоняет руку не быстрее, чем им можно махнуть
    const cap = S.lag ? Math.max(1, Math.round((CFG.catchUp * dt) / CFG.step)) : N;
    for (let s = 1; s <= N; s++) {
      const f = s / N, fp = Math.min(1, s / M);
      if (on && !stop && !held && s <= cap) for (let i = 0; i < 3; i++) { _na[i] = S.pa[i] + (S.ra[i] - S.pa[i]) * fp; _nb[i] = S.pb[i] + (S.rb[i] - S.pb[i]) * fp; }
      else { set(_na, _ca); set(_nb, _cb); }
      for (let j = 0; j < near.length; j++) {
        const eb = near[j], ai = eb.owner.ai;
        for (let i = 0; i < 3; i++) { eb.ia[i] = eb.pa[i] + (eb.a[i] - eb.pa[i]) * f; eb.ib[i] = eb.pb[i] + (eb.b[i] - eb.pb[i]) * f; }
        if (on) {
          let d = Math.sqrt(segSeg(_na, _nb, eb.ia, eb.ib, _ss)), sg = side(_na, _nb, eb.ia, eb.ib);
          // клинки сошлись — или один прошёл сквозь другой за этот шаг
          if ((d < CFG.clashR && d < eb.d - 1e-5) || (sg * eb.sg < 0 && d < 0.2 && _ss.s > 0.01 && _ss.s < 0.99 && _ss.t > 0.01 && _ss.t < 0.99)) {
            if (ai.striking) { if (!ai.parried) this.parry(eb.owner, _ss.a); }
            else if (!stop) {
              // упёрся: клинок остаётся там, где был шаг назад
              stop = true; by = eb.owner;
              // куда клинок шёл в месте встречи (поперёк клинка рыцаря): за эту плоскость руке и надо вернуться
              segSeg(_ca, _cb, eb.ia, eb.ib, _ss);
              const n = S.lockN, s = _ss.s;
              for (let i = 0; i < 3; i++) n[i] = _na[i] + (_nb[i] - _na[i]) * s - _ca[i] - (_cb[i] - _ca[i]) * s;
              if (norm(n) < 1e-6) { for (let i = 0; i < 3; i++) n[i] = _ss.b[i] - _ss.a[i]; norm(n); }
              S.lockEb = eb; S.lockS = s; S.lockK = _ss.t; S.lag = true; S.lagBy = eb.owner;
              this.clash(_ss.a, 0.6);
              set(_na, _ca); set(_nb, _cb);
              d = Math.sqrt(segSeg(_na, _nb, eb.ia, eb.ib, null));
              sg = eb.sg;
            }
          }
          eb.d = d; eb.sg = sg;
        }
        if (play && ai.striking && !ai.struck && !ai.parried && segSeg(eb.ia, eb.ib, _c0, _c1, null) < CFG.bodyR * CFG.bodyR) {
          ai.struck = true;
          this.hurt(CFG.slashDmg, -eb.owner.dx, -eb.owner.dz);
        }
      }
      set(_oa, _ca); set(_ob, _cb);
      set(_ca, _na); set(_cb, _nb);
      if (on) {
        this.stepId++;
        this.slice(_ca, _cb, _oa, _ob, stop || held ? by : S.lag ? S.lagBy : null);
        if (play) this.deflect(_ca, _cb, f, 1 / N, dt);
      }
    }
    if (on) {
      set(S.a, _ca); set(S.b, _cb); set(S.pa, _ca); set(S.pb, _cb);
      S.locked = stop || held;
      if (S.lag && !S.locked && dist(_ca, S.ra) < 1e-4 && dist(_cb, S.rb) < 1e-4) S.lag = false;
      if (S.locked) {
        S.lockedBy = by;
        // рука давит на упёршийся клинок — рукоять дрожит тем сильнее, чем дальше рука от него ушла
        if (this.now - this.strainT > 0.09) { this.strainT = this.now; this.pulseSaber(Math.min(1, 0.25 + dist(_cb, S.rb) * 1.2), 60); }
      } else S.lockedBy = null;
      if (play && !ctl.vr && this.arms.desk.guard) this.deskDeflect();
    }
    S.record(this.now);
  }

  // Клинок a→b на этом шаге (шаг назад он был в oa→ob): в какие куски он вошёл и из каких вышел. skip — рыцарь,
  // в чей клинок меч упёрся: пока меч стоит и пока, отпущенный, догоняет руку, его самого он не режет (его руки —
  // у самого места, где сошлись клинки, а путь к руке — не взмах).
  slice(a, b, oa, ob, skip) {
    const id = this.stepId, list = this.enemies.list, dolls = this.dolls;
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, mz = (a[2] + b[2]) / 2;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      if (p === skip || Math.abs(p.x - mx) > 2.2 || Math.abs(p.z - mz) > 2.2) continue;
      const parts = p.parts;
      for (let j = 0; j < parts.length; j++) this.touch(parts[j], a, b, id, oa, ob);
    }
    for (let i = 0; i < dolls.length; i++) {
      const d = dolls[i], at = d.at;
      if (d.sink > 0 || Math.abs(at[0] - mx) > 3.5 || Math.abs(at[2] - mz) > 3.5 || Math.abs(at[1] - my) > 3.5) continue;
      const bodies = d.bodies, n = bodies.length;
      for (let j = 0; j < n; j++) this.touch(bodies[j], a, b, id, oa, ob);
    }
    // дроны
    const drones = this.drones.list;
    for (let i = drones.length - 1; i >= 0; i--) {
      const d = drones[i];
      if (Math.abs(d.x - mx) > 1.6 || Math.abs(d.z - mz) > 1.6 || Math.abs(d.y - my) > 1.6) continue;
      this.touch(d.body, a, b, id, oa, ob);
    }
    // укрытия
    const solids = this.road.near(mz, 1.2, _near);
    for (let i = 0; i < solids.length; i++) this.touch(solids[i], a, b, id, oa, ob);
    const cut = this.cutting;
    for (let i = cut.length - 1; i >= 0; i--) {
      const body = cut[i], c = body.cut;
      if (c.id === id) continue;
      // вышел: линия выхода — клинок сейчас, уже снаружи куска
      itp(c.a1, body.M, a[0], a[1], a[2]); itp(c.b1, body.M, b[0], b[1], b[2]);
      for (let k = 0; k < 3; k++) c.m1[k] = c.a1[k] + (c.b1[k] - c.a1[k]) * c.u;
      line(c, c.a1, c.b1);
      // надрезы укрытий — в очередь: взмах через десяток ячеек разом — заметная заминка (см. carveSome)
      if (body.fixed) { cut.splice(i, 1); body.cut = null; this.later.push(body, c); } else this.finish(body);
    }
  }

  touch(body, a, b, id, oa, ob) {
    if (body.gone) return;
    const M = body.M, c0 = body.c;
    // сначала — сфера вокруг куска
    tp(_w, M, c0[0], c0[1], c0[2]);
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    let t = ((_w[0] - a[0]) * abx + (_w[1] - a[1]) * aby + (_w[2] - a[2]) * abz) / (abx * abx + aby * aby + abz * abz || 1);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = a[0] + abx * t - _w[0], qy = a[1] + aby * t - _w[1], qz = a[2] + abz * t - _w[2], rr = body.r + 0.01;
    if (qx * qx + qy * qy + qz * qz > rr * rr) return;
    itp(_la, M, a[0], a[1], a[2]); itp(_lb, M, b[0], b[1], b[2]);
    let hit = clipSeg(body.main, _la[0], _la[1], _la[2], _lb[0], _lb[1], _lb[2], _o);
    if (!hit && body.extra) for (const x of body.extra) if (clipSeg(x, _la[0], _la[1], _la[2], _lb[0], _lb[1], _lb[2], _o)) { hit = true; break; }
    if (!hit) return;
    const u = (_o[0] + _o[1]) / 2, mx = _la[0] + (_lb[0] - _la[0]) * u, my = _la[1] + (_lb[1] - _la[1]) * u, mz = _la[2] + (_lb[2] - _la[2]) * u;
    let c = body.cut;
    if (!c) {
      // клинок коснулся дрона — тот сбит и дальше режется уже как обломок
      if (body.drone) this.drones.kill(body.drone, (b[0] - ob[0]) * 20, 1 + (b[1] - ob[1]) * 20, (b[2] - ob[2]) * 20);
      if (!body.owner && this.bodies >= CFG.maxBodies) return;
      // линия входа — клинок шаг назад, ещё снаружи куска
      c = body.cut = { a0: [0, 0, 0], b0: [0, 0, 0], m0: [0, 0, 0], a1: [0, 0, 0], b1: [0, 0, 0], m1: [0, 0, 0], u, t: this.now, id, lines: [], deep: 0 };
      itp(c.a0, M, oa[0], oa[1], oa[2]); itp(c.b0, M, ob[0], ob[1], ob[2]);
      line(c, c.a0, c.b0);
      for (let k = 0; k < 3; k++) c.m0[k] = c.a0[k] + (c.b0[k] - c.a0[k]) * u;
      this.cutting.push(body);
      tp(_w, M, mx, my, mz);
      this.spark(_w, 0xffb060, 4, 2.2);
      if (this.now - this.sizzleT > 0.07) { this.sizzleT = this.now; this.sfx.sizzle(); this.pulseSaber(0.5, 25); }
      // клинок коснулся живого — он убит; но не через руку: её только отрубит
      if (body.owner && !isArm(body.bone)) this.enemies.kill(body.owner);
    }
    c.a1[0] = _la[0]; c.a1[1] = _la[1]; c.a1[2] = _la[2]; c.b1[0] = _lb[0]; c.b1[1] = _lb[1]; c.b1[2] = _lb[2];
    c.m1[0] = mx; c.m1[1] = my; c.m1[2] = mz;
    c.u = u;
    c.id = id;
    // насколько глубоко клинок входил в кусок
    const deep = (_o[1] - _o[0]) * Math.hypot(_lb[0] - _la[0], _lb[1] - _la[1], _lb[2] - _la[2]);
    if (deep > c.deep) c.deep = deep;
    line(c, _la, _lb);
  }

  // Клинок вышел из куска: плоскость через линию входа и линию выхода. Если клинок прошёл кусок насквозь —
  // всё сечение куска этой плоскостью лежит в полосе, которую он замёл, — кусок делится по ней; иначе на нём
  // остаётся след. Укрытие режется и не насквозь: ячейка делится, но половины держатся друг за друга там, где
  // клинок не прошёл (road.carve).
  finish(body, c = body.cut) {
    if (c === body.cut) {
      const i = this.cutting.indexOf(body);
      if (i >= 0) this.cutting.splice(i, 1);
      body.cut = null;
    }
    const doll = body.doll, owner = body.owner;
    if (!c || body.gone || (!doll && !owner && !body.fixed)) return;
    for (let k = 0; k < 3; k++) { _d[k] = c.b0[k] - c.a0[k] + c.b1[k] - c.a1[k]; _e[k] = c.m1[k] - c.m0[k]; }
    norm(_d);
    // путь клинка поперёк самого себя; укол — клинок вошёл и вышел там же — оставляет только дыру
    const along = dot(_e, _d);
    for (let k = 0; k < 3; k++) _e[k] -= _d[k] * along;
    if (norm(_e) < CFG.stab) { this.pierce(body, c); return; }
    cross(_n, _d, _e);
    if (norm(_n) < 1e-6) { this.pierce(body, c); return; }
    const px = (c.m0[0] + c.m1[0]) / 2, py = (c.m0[1] + c.m1[1]) / 2, pz = (c.m0[2] + c.m1[2]) / 2;
    let d = _n[0] * px + _n[1] * py + _n[2] * pz;
    // один взмах режет все ячейки укрытия одной плоскостью: иначе у соседних ячеек она чуть разная, и между
    // ними остаются перемычки
    // Так же плоскость ложится на прежний разрез ячейки, если идёт почти по нему: его дорезают, а не строгают
    // рядом тонкую щепку.
    const block = body.fixed ? body.block : null;
    if (block) {
      let sn = null, sd = 0;
      const l = block.last;
      if (body.cuts) for (const f of body.main.f) {
        if (f.col !== CAP_STONE) continue;
        if (Math.abs(dot(_n, f.n)) > 0.996 && Math.abs(f.n[0] * px + f.n[1] * py + f.n[2] * pz - f.d) < 0.03) { sn = f.n; sd = f.d; break; }
      }
      if (!sn && l && this.now - l.t < 0.4 && Math.abs(dot(_n, l.n)) > 0.995 && Math.abs(l.n[0] * px + l.n[1] * py + l.n[2] * pz - l.d) < 0.03) { sn = l.n; sd = l.d; }
      if (sn) {
        const sg = dot(_n, sn) < 0 ? -1 : 1;
        _n[0] = sn[0] * sg; _n[1] = sn[1] * sg; _n[2] = sn[2] * sg; d = sd * sg;
        const k = dot(_e, _n);
        for (let q = 0; q < 3; q++) _e[q] -= _n[q] * k;
        norm(_e);
        cross(_d, _e, _n);
      }
      block.last = { n: [_n[0], _n[1], _n[2]], d, t: this.now };
    }
    const sx = _e[0], sy = _e[1], sz = _e[2], ux = _d[0], uy = _d[1], uz = _d[2], nx = _n[0], ny = _n[1], nz = _n[2];
    // всё, что клинок замёл, — в осях плоскости: u — вдоль клинка, v — куда он шёл
    const L = c.lines, nl = L.length / 6;
    for (let k = 0; k < nl; k++) {
      const ax = L[k * 6] - px, ay = L[k * 6 + 1] - py, az = L[k * 6 + 2] - pz, bx = L[k * 6 + 3] - px, by = L[k * 6 + 4] - py, bz = L[k * 6 + 5] - pz;
      _l2[k * 4] = ax * ux + ay * uy + az * uz; _l2[k * 4 + 1] = ax * sx + ay * sy + az * sz;
      _l2[k * 4 + 2] = bx * ux + by * uy + bz * uz; _l2[k * 4 + 3] = bx * sx + by * sy + bz * sz;
    }
    strips(nl);
    // насквозь ли: сечения всех кусков тела (обломок бывает из нескольких) — целиком в замётенной полосе
    let through = !block, ns = 0;
    for (let q = -1; through && q < (body.extra ? body.extra.length : 0); q++) {
      const m = section(q < 0 ? body.main : body.extra[q], nx, ny, nz, d, _sec);
      ns += m;
      for (let k = 0; k < m && through; k++) {
        for (let e = 1; e < 7 && through; e += 3) {
          const x = _sec[k * 7 + e] - px, y = _sec[k * 7 + e + 1] - py, z = _sec[k * 7 + e + 2] - pz;
          through = swept(nl, x * ux + y * uy + z * uz, x * sx + y * sy + z * sz, 0.014);
        }
      }
    }
    if (!block && !ns) { this.pierce(body, c); return; }
    tp(_w2, body.M, px, py, pz);
    td(_w, body.M, sx, sy, sz);
    if (!through) {
      // прорез: та часть сечения на каждой грани — куска и накладок на нём, — по которой клинок прошёл
      let made = 0;
      const nx_ = body.extra ? body.extra.length : 0;
      for (let q = -1 - nx_; q < body.decor.length; q++) {
        const poly = q < -1 ? body.extra[q + 1 + nx_] : q < 0 ? body.main : body.decor[q], m = section(poly, nx, ny, nz, d, _sec);
        for (let k = 0; k < m; k++) {
          const o = k * 7, f = poly.f[_sec[o]];
          const ax = _sec[o + 1], ay = _sec[o + 2], az = _sec[o + 3], ex = _sec[o + 4] - ax, ey = _sec[o + 5] - ay, ez = _sec[o + 6] - az;
          const K = Math.max(2, Math.min(40, Math.ceil(Math.hypot(ex, ey, ez) / 0.012)));
          let from = -1;
          for (let j = 0; j <= K; j++) {
            let in_ = false;
            if (j < K) { const t = (j + 0.5) / K, x = ax + ex * t - px, y = ay + ey * t - py, z = az + ez * t - pz; in_ = swept(nl, x * ux + y * uy + z * uz, x * sx + y * sy + z * sz, 0.004); }
            if (in_ && from < 0) from = j;
            else if (!in_ && from >= 0) {
              const t0 = from / K, t1 = j / K;
              addMark(body, ax + ex * t0, ay + ey * t0, az + ez * t0, ax + ex * t1, ay + ey * t1, az + ez * t1, f.n, SLIT_R, this.now);
              from = -1; made++;
            }
          }
        }
      }
      if (!block) { if (!made) this.pierce(body, c); return; }
      // до самой земли клинок доводить не обязательно: ниже колена считается прорезанным то же, что на его высоте
      const low = block.y0 + 0.3;
      const cov = (x, y, z, tol) => {
        if (y < low) y = low;
        x -= px; y -= py; z -= pz;
        return swept(nl, x * ux + y * uy + z * uz, x * sx + y * sy + z * sz, tol);
      };
      // царапина кончиком клинка ячейку не делит
      const loose = c.deep < CARVE_MIN ? null : this.road.carve(body, nx, ny, nz, d, CAP_STONE, this.now, cov);
      if (!loose) { if (!made) this.pierce(body, c); return; }
      if (loose.length) this.crumble(loose);
      return;
    }
    if (!doll) { this.sever(owner, body, nx, ny, nz, d); return; }
    const res = splitBody(doll, body, nx, ny, nz, d, doll.metal ? CAP_METAL : doll.debris ? CAP_STONE : CAP, this.now, doll.metal ? 0.6 : doll.debris ? 0.15 : 0.45);
    if (!res) return;
    this.bodies++;
    // половины немного тянет за клинком
    for (const b of res) { const k = Math.min(1.2, 4 / b.mass); b.v[0] += _w[0] * k; b.v[1] += _w[1] * k; b.v[2] += _w[2] * k; }
    if (!doll.debris) {
      // кровь: из только что убитого бьёт, из давно лежащего — едва сочится
      const fresh = doll.age < 5, big = body.bone >= 0 && body.bone < 4 ? 1 : 0.6;
      this.bleed(res[0], res[1], fresh ? big : 0.15, fresh ? 1.9 : 0.4);
    }
    this.cutFx();
  }

  // Клинок вошёл в кусок и вышел там же: дыра там, где он вошёл, и там, где его конец вышел с другой стороны.
  pierce(body, c) {
    const L = c.lines, main = body.main;
    let best = 0, bk = -1, t0 = 0, t1 = 0;
    for (let k = 0; k < L.length; k += 6) {
      if (!clipSeg(main, L[k], L[k + 1], L[k + 2], L[k + 3], L[k + 4], L[k + 5], _o)) continue;
      const len = (_o[1] - _o[0]) * Math.hypot(L[k + 3] - L[k], L[k + 4] - L[k + 1], L[k + 5] - L[k + 2]);
      if (len > best) { best = len; bk = k; t0 = _o[0]; t1 = _o[1]; }
    }
    if (bk < 0 || best < 0.004) return;
    // концы клинка, оставшиеся внутри куска, дыр не дают
    this.burn(body, L[bk], L[bk + 1], L[bk + 2], L[bk + 3], L[bk + 4], L[bk + 5], HOLE_R, t0 > 1e-3, t1 < 1 - 1e-3);
  }

  // Отрезок a→b (в осях куска) прожигает тело: там, где он входит и выходит — на самой наружной поверхности,
  // куска или накладки на нём, — остаётся след. open — дыра настоящая, сквозная: от входа до выхода (или до
  // конца отрезка, если тот остался внутри); иначе только ожог на поверхности. Возвращает, задет ли кусок.
  // flare — насколько дыра шире на выходе на каждый метр пути (заряд выжигает конус: сквозь толстый ящик
  // иначе было бы видно только строго вдоль выстрела).
  burn(body, ax, ay, az, bx, by, bz, r, entry = true, exit = true, open = true, flare = 0) {
    _hit.t0 = 2; _hit.t1 = -1;
    pierced(body.main, ax, ay, az, bx, by, bz, _hit);
    for (const d of body.decor) pierced(d, ax, ay, az, bx, by, bz, _hit);
    if (_hit.t1 < 0) return false;
    const ex = bx - ax, ey = by - ay, ez = bz - az, l = Math.hypot(ex, ey, ez) || 1, m = 0.02 / l;
    const t0 = entry ? _hit.t0 : 0, t1 = exit ? _hit.t1 : 1;
    let hole = null;
    const rb = r * Math.min(4, 1 + flare * (t1 - t0) * l);
    if (open) { const u = Math.max(0, t0 - m), v = exit ? t1 + m : 1; hole = addHole(body, ax + ex * u, ay + ey * u, az + ez * u, ax + ex * v, ay + ey * v, az + ez * v, r, rb); }
    if (entry) { const x = ax + ex * t0, y = ay + ey * t0, z = az + ez * t0; addMark(body, x, y, z, x, y, z, _hit.f0.n, r, this.now, hole); }
    if (exit && t1 > t0 + 1e-6) { const x = ax + ex * t1, y = ay + ey * t1, z = az + ez * t1; addMark(body, x, y, z, x, y, z, _hit.f1.n, rb, this.now, hole); }
    return true;
  }

  // Заряд прошёл сквозь человека p: дыры в каждом куске на его пути — где вошёл и где вышел.
  holes(p, s) {
    const l = Math.hypot(s.vx, s.vy, s.vz) || 1, k = 1.6 / l;
    const ax = s.x - s.vx * 0.02, ay = s.y - s.vy * 0.02, az = s.z - s.vz * 0.02, bx = s.x + s.vx * k, by = s.y + s.vy * k, bz = s.z + s.vz * k;
    for (const part of p.parts) {
      if (part.gone) continue;
      itp(_la, part.M, ax, ay, az); itp(_lb, part.M, bx, by, bz);
      // далеко от пути заряда — не задет
      const c = part.c, ex = _lb[0] - _la[0], ey = _lb[1] - _la[1], ez = _lb[2] - _la[2], t = Math.max(0, Math.min(1, ((c[0] - _la[0]) * ex + (c[1] - _la[1]) * ey + (c[2] - _la[2]) * ez) / (ex * ex + ey * ey + ez * ez)));
      if (Math.hypot(_la[0] + ex * t - c[0], _la[1] + ey * t - c[1], _la[2] + ez * t - c[2]) > part.r + 0.15) continue;
      this.burn(part, _la[0], _la[1], _la[2], _lb[0], _lb[1], _lb[2], BOLT_R, true, true, true, 2.2);
    }
  }

  // От укрытия отделились группы склеенных ячеек: каждая падает одним обломком. В _w2 — место разреза, в _w —
  // куда шёл клинок.
  crumble(loose) {
    const head = this.player.head;
    for (const g of loose) {
      for (const cell of g.cells) {
        if (!cell.cut) continue;
        const k = this.cutting.indexOf(cell);
        if (k >= 0) this.cutting.splice(k, 1);
        cell.cut = null;
      }
      const b = weld(g.cells), doll = new Doll();
      doll.debris = true;
      b.fixed = false; b.block = null;
      b.fromM();
      b.v[0] = b.v[1] = b.v[2] = 0; b.w[0] = b.w[1] = b.w[2] = 0;
      if (g.grounded !== undefined) {
        // вырезанное выбивает из проёма — от игрока; то, что стоит на земле, валит туда же
        let ax = b.x[0] - head[0], az = b.x[2] - head[2];
        const l = Math.hypot(ax, az) || 1, k = Math.max(0.4, Math.min(1, Math.sqrt(150 / b.mass)));
        ax /= l; az /= l;
        if (g.grounded) {
          b.v[0] = ax * 0.6; b.v[2] = az * 0.6;
          b.w[0] = az * 1.1; b.w[2] = -ax * 1.1;
        } else {
          b.v[0] = ax * 2.4 * k + _w[0] * 0.3; b.v[1] = 0.7 * k + _w[1] * 0.3; b.v[2] = az * 2.4 * k + _w[2] * 0.3;
        }
      }
      doll.add(b);
      this.dolls.push(doll);
    }
    // обломки, лежавшие на этом укрытии, просыпаются
    for (const dd of this.dolls) if (dd.debris && dd.asleep && dd.sink <= 0 && Math.abs(dd.at[2] - _w2[2]) < 6) dd.wake();
    _P.x = _w2[0]; _P.y = _w2[1]; _P.z = _w2[2];
    this.fx.burst(_P, 0xb8a88a, 10, 1.6, 0.22);
    this.cutFx();
  }

  // Срез: искры от клинка, звук, отдача. В _w2 — место, в _w — куда шёл клинок.
  cutFx() {
    _P.x = _w2[0]; _P.y = _w2[1]; _P.z = _w2[2];
    this.fx.spray(_P, _w[0], _w[1], _w[2], 0xff9a30, 6, 3.2, 0.16, 0.7);
    this.sfx.slice();
    this.pulseSaber(0.9, 55);
  }

  // Кровь из разреза между половинами a и b: брызги по ходу клинка (он в _w, место — в _w2) и раны на обоих
  // срезах (срез — последняя грань куска). k — насколько сильно, life — сколько секунд бьёт.
  bleed(a, b, k, life) {
    const B = this.blood;
    B.burst(_w2[0], _w2[1], _w2[2], _w[0], _w[1] + 0.25, _w[2], Math.round(22 * k), 3.4, 0.55, 1);
    B.burst(_w2[0], _w2[1], _w2[2], 0, 1, 0, Math.round(10 * k), 2.2, 0.9, 0.8);
    for (const body of [a, b]) {
      const f = body.main.f[body.main.f.length - 1], p = f.p, n = p.length / 3;
      let x = 0, y = 0, z = 0;
      for (let i = 0; i < p.length; i += 3) { x += p[i] / n; y += p[i + 1] / n; z += p[i + 2] / n; }
      _t[0] = x; _t[1] = y; _t[2] = z;
      B.wound(body, _t, f.n, life * (0.7 + 0.5 * Math.random()), 85 * k, 2.3);
    }
  }

  // Клинок прошёл через руку живого врага p (кусок body) по плоскости n·p = d в осях кости: часть руки за
  // плоскостью — и всё, что на ней держалось, — отлетает отдельным телом; враг остаётся жив.
  sever(p, body, nx, ny, nz, d) {
    // сустав кости — в начале её координат: эта сторона остаётся на человеке
    if (d > 0) { nx = -nx; ny = -ny; nz = -nz; d = -d; }
    const bone = body.bone, len = ARM_LEN[bone], side = bone >= UARM_R ? 1 : 0;
    // следующий сустав тоже по эту сторону — срезан только край: рука цела
    const through = len === undefined || -ny * len - d < 0;
    const pv = body.pv, vx = pv[0], vy = pv[1], vz = pv[2];
    const other = cleave(body, nx, ny, nz, d, CAP, this.now);
    if (!other) return;
    const kids = through ? chain(bone).slice(1).filter((i) => !p.parts[i].gone) : [];
    const doll = kids.length ? toDoll(p, 0, 0, 0, kids) : new Doll();
    for (const i of kids) p.parts[i] = ghostPart(p, i);
    other.fromM();
    doll.add(other);
    if (kids.length) doll.link(other, [0, -len, 0], doll.skin[kids[0]], [0, 0, 0], limitOf(kids[0]));
    // отлетает за клинком и немного в сторону от тела
    td(_e, body.M, -nx, -ny, -nz);
    for (const b of doll.bodies) {
      b.v[0] = vx + _w[0] * 1.6 + _e[0] * 0.8; b.v[1] = vy + _w[1] * 1.6 + _e[1] * 0.8 + 1.2; b.v[2] = vz + _w[2] * 1.6 + _e[2] * 0.8;
      b.w[0] = rand(-4, 4); b.w[1] = rand(-2, 2); b.w[2] = rand(-4, 4);
    }
    this.dolls.push(doll);
    this.bodies += doll.bodies.length;
    this.bleed(body, other, through ? 1 : 0.4, through ? 3.2 : 1);
    this.cutFx();
    if (through) this.enemies.lose(p, side);
  }

  // Можно ли зажечь клинок там, где он сейчас был бы (от a в сторону b, во всю длину): не поперёк клинка рыцаря
  // и не в упор к нему самому.
  clear(a, b0) {
    const en = this.enemies, b = _t;
    for (let i = 0; i < 3; i++) _e[i] = b0[i] - a[i];
    norm(_e);
    for (let i = 0; i < 3; i++) b[i] = a[i] + _e[i] * CFG.blade;
    for (const eb of en.blades) if (eb.owner.dist < 4 && segSeg(a, b, eb.a, eb.b, null) < 0.012) return false;
    for (const p of en.list) if ((p.kind === 'knight' || p.kind === 'staff') && p.dist < 4 && en.saberDist(p, a, b) < 0.42) return false;
    return true;
  }

  // Заряды у клинка на этом шаге (заряд за шаг проходит свою долю пути кадра).
  deflect(a, b, f, df, dt) {
    const list = this.shots.list, R2 = CFG.deflectR * CFG.deflectR;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.from !== 'enemy' || s.hold || Math.abs(s.x - a[0]) > 4 || Math.abs(s.z - a[2]) > 4) continue;
      const t0 = dt * (f - df), t1 = dt * f;
      _q0[0] = s.x + s.vx * t0; _q0[1] = s.y + s.vy * t0; _q0[2] = s.z + s.vz * t0;
      _q1[0] = s.x + s.vx * t1; _q1[1] = s.y + s.vy * t1; _q1[2] = s.z + s.vz * t1;
      if (segSeg(_q0, _q1, a, b, null) > R2) continue;
      // насколько точно заряд шёл в клинок: расстояние между клинком и его путём дальше, а не там, где его застал шаг
      const sp = Math.hypot(s.vx, s.vy, s.vz) || 1;
      _q1[0] = _q0[0] + (s.vx / sp) * 0.4; _q1[1] = _q0[1] + (s.vy / sp) * 0.4; _q1[2] = _q0[2] + (s.vz / sp) * 0.4;
      const d = Math.sqrt(segSeg(_q0, _q1, a, b, _ss));
      this.bounce(s, _ss.a, _ss.b, d, a, b, d < CFG.perfect);
    }
  }

  // Заряд s отбит клинком a→b: p — точка на пути заряда, q — на клинке, d — промах между ними.
  bounce(s, p, q, d, a, b, perfect) {
    const sp = Math.hypot(s.vx, s.vy, s.vz) || 1, vx = s.vx / sp, vy = s.vy / sp, vz = s.vz / sp;
    if (perfect && s.owner && s.owner.alive) {
      // точно в клинок: обратно в стрелявшего
      chestAt(_t, s.owner);
      _d[0] = _t[0] - p[0]; _d[1] = _t[1] - p[1]; _d[2] = _t[2] - p[2];
      norm(_d);
    } else if (perfect) { _d[0] = -vx; _d[1] = -vy; _d[2] = -vz; } else {
      // как от круглого стержня: чем дальше от оси клинка прошёл заряд, тем сильнее его уводит в ту сторону
      _e[0] = b[0] - a[0]; _e[1] = b[1] - a[1]; _e[2] = b[2] - a[2];
      norm(_e);
      _n[0] = p[0] - q[0]; _n[1] = p[1] - q[1]; _n[2] = p[2] - q[2];
      let k = dot(_n, _e);
      _n[0] -= _e[0] * k; _n[1] -= _e[1] * k; _n[2] -= _e[2] * k;
      if (norm(_n) < 1e-5) { cross(_n, _e, [vx, vy, vz]); norm(_n); }
      k = vx * _e[0] + vy * _e[1] + vz * _e[2];
      _vp[0] = vx - _e[0] * k; _vp[1] = vy - _e[1] * k; _vp[2] = vz - _e[2] * k;
      if (norm(_vp) < 1e-4) { _vp[0] = vx; _vp[1] = vy; _vp[2] = vz; }
      const h = Math.min(0.97, d / CFG.deflectR), c = Math.sqrt(1 - h * h);
      _n[0] = _n[0] * h - _vp[0] * c; _n[1] = _n[1] * h - _vp[1] * c; _n[2] = _n[2] * h - _vp[2] * c;
      norm(_n);
      const dn = vx * _n[0] + vy * _n[1] + vz * _n[2];
      _d[0] = vx - 2 * dn * _n[0]; _d[1] = vy - 2 * dn * _n[1]; _d[2] = vz - 2 * dn * _n[2];
      norm(_d);
    }
    this.shots.turn(s, p[0], p[1], p[2], _d[0], _d[1], _d[2], Math.max(sp * 1.5, 22), 'player');
    this.spark(p, perfect ? 0xffffff : 0xffd0a0, perfect ? 10 : 6, 3);
    this.sfx.deflect(perfect);
    this.pulseSaber(perfect ? 1 : 0.6, perfect ? 60 : 35);
  }

  // На экране меч в блоке сам встречает заряды, летящие рядом с прицелом: чем ближе к прицелу, тем точнее.
  deskDeflect() {
    const list = this.shots.list, cam = this.camera.matrixWorld.elements, S = this.arms.saber;
    const fx = -cam[8], fy = -cam[9], fz = -cam[10];
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.from !== 'enemy' || s.hold) continue;
      const rx = s.x - cam[12], ry = s.y - cam[13], rz = s.z - cam[14], l = Math.hypot(rx, ry, rz);
      if (l > 1.25 || l < 0.2 || rx * s.vx + ry * s.vy + rz * s.vz > 0) continue;
      const ang = Math.acos(Math.max(-1, Math.min(1, (rx * fx + ry * fy + rz * fz) / l)));
      if (ang > CFG.deskCone) continue;
      // точка на клинке напротив заряда — чтобы отскок шёл в ту сторону, с которой заряд от прицела
      _w[0] = cam[12] + fx * l; _w[1] = cam[13] + fy * l; _w[2] = cam[14] + fz * l;
      _q0[0] = s.x; _q0[1] = s.y; _q0[2] = s.z;
      this.bounce(s, _q0, _w, (ang / CFG.deskCone) * CFG.deflectR, S.a, S.b, ang < CFG.deskPerfect);
    }
  }

  // Блок на экране: если рыцарь рядом замахнулся, клинок встаёт поперёк линии его удара. Пишет рукоять и
  // направление клинка (мир); false — замаха нет.
  deskGuard(pos, dir) {
    const cam = this.camera.matrixWorld.elements, k = CFG.knight;
    let best = null, bd = 3.4;
    for (const p of this.enemies.list) {
      const ai = p.ai;
      if (!ai.blades || !ai.plan || (ai.state !== 'tell' && ai.state !== 'windup' && ai.state !== 'strike') || p.dist > bd) continue;
      if ((-p.dx * cam[8] - p.dz * cam[10]) / p.dist > -0.55) continue;      // не перед глазами
      best = p; bd = p.dist;
    }
    if (!best) return false;
    const pl = best.ai.plan;
    this.enemies.planPose(pl, k.ghost, _w, _d);
    cross(_n, _d, pl.m);
    if (norm(_n) < 1e-3) return false;
    if (_n[1] < 0) { _n[0] = -_n[0]; _n[1] = -_n[1]; _n[2] = -_n[2]; }      // рукоять снизу
    for (let i = 0; i < 3; i++) { dir[i] = _n[i]; pos[i] = _w[i] + _d[i] * 0.62 - _n[i] * (CFG.hilt + 0.42); }
    return true;
  }

  // ------------------------------------------------------------------ события боя

  // Удар рыцаря принят на клинок.
  parry(p, at) {
    this.enemies.parried(p);
    this.clash(at, 1);
    this.hud.msg('Parried — strike now', '#9fd8ff', 1.2);
  }

  clash(at, k) {
    if (this.now - this.clashT < 0.1) return;
    this.clashT = this.now;
    this.spark(at, 0xffffff, Math.round(6 + 8 * k), 3.5);
    this.spark(at, 0xff7040, 5, 2.5);
    this.sfx.clash(k);
    this.pulseSaber(0.6 + 0.4 * k, 40 + 50 * k);
  }

  // Рыцарь отбрасывает клинок, который слишком долго давит на его блок.
  shove(p) {
    this.arms.short();
    this.clash(this.arms.saber.a, 1);
    p.ai.cool = 0;
  }

  // Рыцарь отбил заряд или стрелу игрока своим клинком.
  knightDeflect(s, blade, at) {
    this.spark(at, 0xff8060, 7, 3);
    this.sfx.deflect(false, Math.min(1, 10 / blade.owner.dist));
    if (s.arrow) return;
    const head = this.player.head, sp = Math.hypot(s.vx, s.vy, s.vz) || 1;
    if (Math.random() < CFG.knight.back) { _d[0] = head[0] - at[0]; _d[1] = head[1] - at[1]; _d[2] = head[2] - at[2]; } else {
      // куда попало: вверх и в стороны
      _d[0] = -s.vx / sp * 0.3 + rand(-1, 1); _d[1] = rand(0.05, 1); _d[2] = -s.vz / sp * 0.3 + rand(-1, 1);
    }
    norm(_d);
    this.shots.turn(s, at[0], at[1], at[2], _d[0], _d[1], _d[2], 18, 'enemy', blade.owner);
  }

  // Бросок ножа из точки p в сторону d (единичный вектор) со скоростью speed: если он прошёл бы рядом с врагом,
  // d доворачивается в него — с поправкой на то, куда враг успеет уйти и на сколько нож просядет.
  aim(p, d, speed) {
    let best = CFG.knifeAssist, bx = 0, by = 0, bz = 0;
    const G = CFG.knifeGravity;
    const see = (x, y, z, vx, vz) => {
      let rx = x - p[0], ry = y - p[1], rz = z - p[2];
      const l = Math.hypot(rx, ry, rz);
      if (l > 40 || l < 0.3) return;
      const t = l / speed;
      rx += vx * t; rz += vz * t; ry += 0.5 * G * t * t;
      const l2 = Math.hypot(rx, ry, rz), ang = Math.acos(Math.max(-1, Math.min(1, (rx * d[0] + ry * d[1] + rz * d[2]) / l2)));
      if (ang < best) { best = ang; bx = rx / l2; by = ry / l2; bz = rz / l2; }
    };
    for (const e of this.enemies.list) if (!e.out) see(e.x, e.down ? 0.6 : 1.25 + e.a.up, e.z, e.vx, e.vz);
    for (const q of this.drones.list) see(q.x, q.y, q.z, q.vx, q.vz);
    if (best >= CFG.knifeAssist) return;
    d[0] += (bx - d[0]) * 0.85; d[1] += (by - d[1]) * 0.85; d[2] += (bz - d[2]) * 0.85;
    norm(d);
  }

  // Заряд, стрела или нож попали в человека p (в кусок part) в точке (x, y, z).
  shotKill(p, part, s, x, y, z) {
    const sp = Math.hypot(s.vx, s.vy, s.vz) || 1, j = s.arrow ? 30 : 45;
    if (!s.arrow) this.holes(p, s);      // заряд прожигает насквозь
    else if (s.knife) {
      // нож входит по рукоять: колотая рана
      const k = 0.14 / sp;
      itp(_la, part.M, x - s.vx * 0.02 / sp, y - s.vy * 0.02 / sp, z - s.vz * 0.02 / sp); itp(_lb, part.M, x + s.vx * k, y + s.vy * k, z + s.vz * k);
      this.burn(part, _la[0], _la[1], _la[2], _lb[0], _lb[1], _lb[2], HOLE_R, true, false);
    }
    this.enemies.kill(p);
    part.impulse(x, y, z, (s.vx / sp) * j, (s.vy / sp) * j + 6, (s.vz / sp) * j);
    _P.x = x; _P.y = y; _P.z = z;
    this.fx.burst(_P, s.arrow ? 0xd8d2c0 : 0xffa060, 6, 2.5, 0.16);
    this.blood.burst(x, y, z, s.vx / sp, s.vy / sp + 0.2, s.vz / sp, s.arrow ? 9 : 14, 2.6, 0.5, 0.9);
    this.sfx.hit(Math.min(1, 12 / (p.dist || 12)));
  }

  hurt(dmg, vx, vz) {
    if (this.state !== 'play') return;
    const P = this.player;
    P.hp -= dmg;
    P.hitT = this.now;
    this.fx.flash(0xff1a1a, Math.min(0.75, 0.3 + dmg / 60));
    this.sfx.hurt();
    this.hooks.pulse(0, 1, 150); this.hooks.pulse(1, 1, 150);
    if (P.hp <= 0) {
      P.hp = 0;
      this.state = 'dead';
      this.deadT = CFG.respawn;
      this.deaths++;
      for (let i = this.cutting.length - 1; i >= 0; i--) this.finish(this.cutting[i]);
      this.fx.flash(0x200000, 1);
      this.sfx.die();
      this.hud.msg('You fell. The road starts over', '#ff8a70', CFG.respawn);
    }
  }

  spark(p, color, n, speed) {
    _P.x = p[0]; _P.y = p[1]; _P.z = p[2];
    this.fx.burst(_P, color, n, speed, 0.16);
  }

  pulseSaber(k, ms) {
    const h = this.arms.saber.held;
    if (h === 0 || h === 1) this.hooks.pulse(h, k, ms);
  }

  // ------------------------------------------------------------------ отрисовка

  draw() {
    const now = this.now, en = this.enemies, S = this.arms.saber;
    const pieces = this.pieces, skins = this.skins;
    // где глаза — в мире: в шлеме камера стоит на тележке, её собственное положение — не место в мире
    const cw = this.camera.matrixWorld.elements, hx = cw[12], hz = cw[14];
    const holed = this.holed;
    holed.begin();
    pieces.begin(); this.shadows.begin();
    for (const sk of skins.values()) { sk[0].begin(); sk[1].begin(); }
    // целые куски — строкой матриц в SkinBatch своего облика, разрезанные — треугольниками
    for (const p of en.list) {
      if (p.dist > 140) continue;
      skins.get(p.tpl)[p.dist > CFG.lod ? 1 : 0].put(p.parts);
      for (const part of p.parts) {
        if (part.gone) continue;
        if (part.holes && holed.room) holed.put(part, now); else if (!part.intact || part.holes) pieces.put(part, now);
      }
      if (!p.hop) this.shadows.put(p.x, p.z, 0.34);
    }
    const marks = this.marks;
    marks.begin();
    for (const p of en.list) if (p.dist < CFG.lod) for (const part of p.parts) if (part.marks) marks.put(part, now);
    for (const d of this.dolls) {
      const M = d.bodies[0].M, far = Math.hypot(M[12] - hx, M[14] - hz) > CFG.lod;
      if (d.tpl) skins.get(d.tpl)[far ? 1 : 0].put(d.skin);
      for (const b of d.bodies) {
        if (b.holes && holed.room) holed.put(b, now); else if (!b.intact || b.holes) pieces.put(b, now);
        if (b.marks && !far) marks.put(b, now);
      }
    }
    this.road.draw(pieces, holed, marks, now, hz);
    marks.end();
    holed.end();
    this.lit.begin(); this.glow.begin(); this.blades.begin(); this.arrowsB.begin(); this.knivesB.begin();
    this.arms.draw(this.lit, this.glow, this.blades, this.arrowsB, this.knivesB);
    en.draw(pieces, this.glow, this.blades, now);
    this.drones.draw(pieces, this.lit, this.glow, this.shadows, now);
    this.road.bars(this.lit, hz, this.climb.barY);
    this.road.handles(this.lit, hz, this.climb.barY);
    this.shots.draw(this.blades, this.arrowsB, this.knivesB);
    pieces.end(); this.shadows.end();
    for (const sk of skins.values()) { sk[0].end(); sk[1].end(); }
    this.lit.end(); this.glow.end(); this.blades.end(); this.arrowsB.end(); this.knivesB.end();
    this.trail.push(S.on ? S.a : null, S.b, S.rgb);
    this.road.setExit(this.open, now);
  }
}

// Ещё одно положение клинка (в осях куска) — в запись разреза. Когда запись полна, она прореживается вдвое.
function line(c, a, b) {
  const L = c.lines;
  if (L.length >= MAX_LINES * 6) {
    let o = 0;
    for (let k = 0; k < L.length; k += 12) for (let j = 0; j < 6; j++) L[o++] = L[k + j];
    L.length = o;
  }
  L.push(a[0], a[1], a[2], b[0], b[1], b[2]);
}

// Лежит ли точка (u, v) плоскости разреза в полосе, которую замёл клинок: между соседними его положениями
// (их n штук в _l2: начало и конец клинка) — или не дальше tol от неё.
function swept(n, u, v, tol) {
  const t2 = tol * tol;
  for (let k = 0; k < n; k++) {
    const o = k * 4;
    if (u < _qb[o] - tol || u > _qb[o + 1] + tol || v < _qb[o + 2] - tol || v > _qb[o + 3] + tol) continue;
    const au = _l2[o], av = _l2[o + 1], bu = _l2[o + 2], bv = _l2[o + 3];
    if (near2(u, v, au, av, bu, bv) <= t2) return true;
    if (k + 1 >= n) break;
    const cu = _l2[o + 4], cv = _l2[o + 5], du = _l2[o + 6], dv = _l2[o + 7];
    if (inTri(u, v, au, av, bu, bv, du, dv) || inTri(u, v, au, av, du, dv, cu, cv)) return true;
    if (near2(u, v, au, av, cu, cv) <= t2 || near2(u, v, bu, bv, du, dv) <= t2) return true;
  }
  return false;
}

// Габариты каждой полосы между соседними линиями клинка (_l2) — в _qb: по ним swept отбрасывает дальние.
function strips(n) {
  for (let k = 0; k < n; k++) {
    const o = k * 4, m = k + 1 < n ? 8 : 4;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let j = 0; j < m; j += 2) {
      const u = _l2[o + j], v = _l2[o + j + 1];
      if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    _qb[o] = u0; _qb[o + 1] = u1; _qb[o + 2] = v0; _qb[o + 3] = v1;
  }
}

function inTri(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax), d2 = (cx - bx) * (py - by) - (cy - by) * (px - bx), d3 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
  return (d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0);
}

// Квадрат расстояния от точки до отрезка a→b на плоскости.
function near2(px, py, ax, ay, bx, by) {
  const ex = bx - ax, ey = by - ay, l = ex * ex + ey * ey;
  let t = l > 1e-12 ? ((px - ax) * ex + (py - ay) * ey) / l : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - ax - ex * t, dy = py - ay - ey * t;
  return dx * dx + dy * dy;
}
