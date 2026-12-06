import * as THREE from 'three';
import { BoxBatch } from '../../engine/js/batch.js';
import { clamp, lerp } from '../../engine/js/util.js';
import { distToSegSq } from '../../engine/js/hit.js';
import { B, BLOCKS, SOLID, BOXES, LADDER, TIERS, SEA, DEEP_Y, ABYSS_Y, UNLOADED, DIRS, DIR_TURNS, dirOf, doorId, turnBox } from './blocks.js';
import { ITEMS, dropOf } from './items.js';
import { guidePages, an } from './guide.js';
import { createGen, BIOMES } from './worldgen.js';
import { World } from './world.js';
import { Sky } from './sky.js';
import { Player, Stations, MAX_HP } from './player.js';
import { makeBody, moveBody, hits } from './physics.js';
import { Mobs } from './mobs.js';
import { heldModel, ARROW_BOXES, HAND_BOXES, HAND_PROBES } from './models.js';

// Правила игры: тело игрока в мире, копание и стройка, бой, станки, смерть и возрождение, сохранение.
// Ввод сюда приходит уже разобранным (см. ctl в main.js): где голова, где руки и что нажато — правилам
// всё равно, шлем это или мышь с клавиатурой.

export const CFG = {
  reach: 4.6,            // на сколько метров дотягивается луч руки
  walk: 4.3,             // скорость ходьбы, м/с
  swim: 2.6,
  jump: 7.6,             // прыжок (на экране): чуть выше одного блока
  radius: 0.3,           // «толщина» игрока
  strikeSpeed: 1.7,      // с какой скорости взмах инструментом в шлеме считается ударом по блоку, м/с
  strikeWork: 0.45,      // один такой удар — как столько секунд копания зажатым курком
  strikeCd: 0.2,
  ladderUp: 2.8,         // на экране по лестнице вверх, м/с (идти в стену или держать прыжок)
  ladderDown: 2,         // и вниз, если ничего не делать; в шлеме — если не держаться руками
  grabReach: 0.28,       // как близко рука должна быть к перекладине или к краю блока, чтобы схватиться, м
  ledgeMin: 1.2,         // за край ниже этого над ногами не хватаются: туда тело поднимается само
  handSkin: 0.035,       // на сколько нарисованная рука и предмет не доходят до блока, м
  handFree: 2,           // нарисованная рука отстала от настоящей дальше этого — больше не удерживается, м
  strikeAhead: 0.3,      // на сколько метров дальше конца инструмента «достаёт» взмах
  slashSpeed: 2.2,       // с какой скорости взмах оружием ранит, м/с
  slashFull: 5,          // скорость взмаха, дающая полный урон предмета; быстрее — урон тот же
  slashGap: 0.25,        // пауза между попаданиями по разным врагам: одним взмахом всю стаю не выкосить
  deskSwing: 0.5,       // пауза между ударами на экране, с
  meleeReach: 2.7,       // дальность удара на экране
  regenDelay: 8,         // через сколько секунд без урона здоровье начинает восстанавливаться
  regen: 1.2,            // единиц в секунду
  fallFree: 4.5,         // с такой высоты падение ещё безопасно, блоков
  fallDmg: 7,            // урон за каждый блок сверх неё
  bowDraw: 0.55,         // полный ход тетивы в шлеме, м
  bowTime: 0.9,          // время полного натяжения на экране, с
  arrowSpeed: [12, 40],
  saveEvery: 15,
};

// Инструмент описан рукоятью вверх; в руке он наклонён вперёд: в шлеме — относительно луча контроллера,
// на экране — относительно взгляда.
const TOOL_TILT = new THREE.Matrix4().makeRotationX(-50 * Math.PI / 180);
const DESK_TILT = new THREE.Matrix4().makeRotationX(-0.5);
const soundOf = (b) => (b.tool === 'axe' ? 'wood' : b.shape === 'cross' || b.tint === 'leaves' || b.tint === 'needles' ? 'leaf' : b.tool === 'pick' && b.need >= 0 ? 'stone' : 'soft');
const TREE_HINT = (vr) => (vr ? 'Hold the grip button and hit a tree trunk to get logs' : 'Hit a tree trunk to get logs');
// где в своей клетке сама лестница: у стены, для каждого из четырёх положений
const LADDER_BOX = DIR_TURNS.map((n) => turnBox([0.84, 0, 0.1, 1, 1, 0.9], n));
const GRAB_AT = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];
const REPLACE = (id) => id === B.AIR || id === B.WATER || BLOCKS[id].shape === 'cross';

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _q = new THREE.Quaternion();
const _grip = { x: 0, y: 0, z: 0 };
const NO_PROBES = [];
const _hit = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };
const _ray = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };
const _e = new Float64Array(16);

function pose(x, y, z, s = 1) {
  _e.fill(0);
  _e[0] = _e[5] = _e[10] = s; _e[15] = 1;
  _e[12] = x; _e[13] = y; _e[14] = z;
  return _e;
}

export class Game {
  constructor({ scene, camera, fx, sfx, hud, ui, store, hooks }) {
    this.scene = scene; this.camera = camera; this.fx = fx; this.sfx = sfx; this.hud = hud; this.ui = ui;
    this.store = store;
    this.hooks = hooks;               // { pulse(hand, strength, ms), teleport(x, y, z), menu(open) }
    this.player = new Player();
    this.stations = new Stations();
    this.body = makeBody(CFG.radius, 1.8);
    this.head = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.player.body = this.body; this.player.head = this.head; this.player.vel = this.vel;
    this.spawn = { x: 0, y: 80, z: 0 };
    this.state = 'loading';           // loading — мир вокруг ещё строится; play; dead
    this.dead = false;
    this.deadT = 0;
    this.radius = 5;
    this.world = null; this.sky = null; this.gen = null;
    this.lit = new BoxBatch(scene, 1400);
    this.glow = new BoxBatch(scene, 500, { glow: true });
    scene.add(new THREE.AmbientLight(0xffffff, Math.PI * 0.62));
    const sun = new THREE.DirectionalLight(0xffffff, Math.PI * 0.5);
    sun.position.set(0.4, 1, 0.3);
    scene.add(sun);
    this.mobs = new Mobs(this, this.lit, this.glow);

    // рамка вокруг блока под прицелом и «трещины» — тёмная коробка, которая проступает по мере копания
    this.frame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004)),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, fog: false, toneMapped: false }),
    );
    this.crack = new THREE.Mesh(new THREE.BoxGeometry(1.01, 1.01, 1.01),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.frame.visible = this.crack.visible = false;
    scene.add(this.frame, this.crack);

    this.target = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };
    this.dig = { x: 0, y: -1, z: 0, t: 0, hitT: 0, idle: 0 };
    this.denyT = 0;
    this.useCd = 0;
    this.swing = 0;                   // фаза взмаха на экране, 1 → 0
    this.strikeCd = 0;
    this.slashCd = 0;
    this.gripHintT = 0;
    // лазание: за что держится каждая рука (главная, вторая) и на сколько тело подтянули за кадр
    this.grab = [{ on: false, x: 0, y: 0, z: 0, ladder: false }, { on: false, x: 0, y: 0, z: 0, ladder: false }];
    this.grabLead = 0;
    this.pull = new THREE.Vector3();
    // где нарисована каждая кисть, когда настоящая ушла в блок (см. pushOut)
    this.shown = [{ x: 0, y: 0, z: 0, ok: false }, { x: 0, y: 0, z: 0, ok: false }];
    this.tip = [new THREE.Vector3(), new THREE.Vector3()];
    this.tipOk = [false, false];
    this.bow = { drawing: false, power: 0, near: false, cd: 0 };
    this.hurtCd = 0;
    this.sinceHurt = 99;
    this.poison = { dps: 0, t: 0 };
    this.blocking = false;
    this.near = new Map();
    this.nearT = 0;
    this.saveT = CFG.saveEvery;
    this.hintT = 6;
    this.stepT = 0;
    this.wasNight = false;
    this.under = 0;
    this.water = false;
    this.id = '';
    this.seed = 0;
  }

  // ------------------------------------------------------------------ мир и сохранение

  // save — разобранное сохранение или null (новый мир); wipe — id миров, правки которых надо стереть;
  // id — под каким именем лежат правки блоков и сохранение этого мира.
  start(save, seed, wipe = null, id = null) {
    this.drop(true);
    this.seed = save ? save.seed : seed;
    this.id = id || save?.id || `w${seed}`;
    this.gen = createGen(this.seed);
    this.world = new World(this.scene, { seed: this.seed, id: this.id, wipe, radius: this.radius });
    this.sky = new Sky(this.scene, this.world);
    this.mobs.clear();
    this.player.load(save?.player);
    this.stations.load(save?.stations);
    if (save) {
      this.sky.time = save.time || 0;
      this.spawn = save.spawn;
      this.at = save.pos;
    } else {
      this.at = null;
      this.world.onReady = (s) => { this.spawn = { x: s.x + 0.5, y: s.y, z: s.z + 0.5 }; this.at = null; this.world.setCenter(s.x, s.z); };
    }
    this.state = 'loading';
    this.dead = false;
    this.fresh = !save;
    this.player.hp = save?.player?.hp ?? MAX_HP;
    if (this.at) this.world.setCenter(this.at[0], this.at[2]);
    this.hud.vKey = this.hud.bKey = '';
    this.ui.fresh = this.ui.chapter = '';
  }

  // Бросить мир: flush — дописав правки блоков, иначе как есть (мир удаляют).
  drop(flush) {
    this.world?.dispose(flush);
    this.world = null;
    if (this.sky) this.scene.remove(this.sky.group);
    this.sky = null;
  }

  save() {
    if (!this.world || this.state === 'loading') return;
    const b = this.body;
    this.store.set('save:' + this.id, JSON.stringify({
      v: 1, seed: this.seed, id: this.id, time: this.sky.time, spawn: this.spawn,
      pos: this.dead ? [this.spawn.x, this.spawn.y, this.spawn.z] : [b.x, b.y, b.z],
      player: this.player.save(), stations: this.stations.save(),
    }));
    this.world.save();
  }

  setRadius(r) {
    this.radius = r;
    this.world?.setRadius(r);
  }

  // Ставит игрока в колонку (x, z): на землю, не на дерево и не в воду, если рядом есть суша.
  _land(x, y, z) {
    const w = this.world, b = this.body;
    let bx = Math.floor(x), bz = Math.floor(z), by = -1;
    if (y !== null && !hits(w, x, y, z, b.r, b.h) && w.getBlock(bx, Math.floor(y), bz) !== UNLOADED) by = y;
    else {
      // рядом ищется колонка с травой, песком или камнем сверху
      let best = Infinity;
      for (let dz = -6; dz <= 6; dz++) {
        for (let dx = -6; dx <= 6; dx++) {
          const top = w.topSolid(Math.floor(x) + dx, Math.floor(z) + dz);
          if (top < 0) continue;
          const id = w.getBlock(Math.floor(x) + dx, top, Math.floor(z) + dz), info = BLOCKS[id];
          const bad = (info.tool === 'axe' ? 50 : 0) + (w.getBlock(Math.floor(x) + dx, top + 1, Math.floor(z) + dz) === B.WATER ? 30 : 0);
          const score = dx * dx + dz * dz + bad + Math.abs(top - (y ?? top)) * 0.5;
          if (score < best) { best = score; bx = Math.floor(x) + dx; bz = Math.floor(z) + dz; by = top + 1; }
        }
      }
      x = bx + 0.5; z = bz + 0.5;
    }
    b.x = x; b.y = by < 0 ? SEA + 40 : by; b.z = z;
    b.vx = b.vy = b.vz = 0; b.peak = b.y;
    this.hooks.teleport(b.x, b.y, b.z);
  }

  // ------------------------------------------------------------------ движение

  // Шаг тела: wish — желаемая скорость по земле, ex / ez — сдвиг головы по комнате (шлем), height — рост.
  move(dt, wishX, wishZ, jump, ex = 0, ez = 0, height = 1.8) {
    const b = this.body, w = this.world;
    if (this.state !== 'play') return;
    if (height !== b.h && (height < b.h || !hits(w, b.x, b.y, b.z, b.r, height))) b.h = height;
    const k = b.inWater ? CFG.swim / CFG.walk : this.blocking ? 0.6 : 1;
    const acc = Math.min(1, dt * (b.onGround || b.inWater ? 14 : 4));
    this.wx = (this.wx || 0) + (wishX * k - (this.wx || 0)) * acc;
    this.wz = (this.wz || 0) + (wishZ * k - (this.wz || 0)) * acc;
    const el = Math.hypot(ex, ez), ek = el > 0.5 ? 0.5 / el : 1;
    b.vx = this.wx + (ex * ek) / dt; b.vz = this.wz + (ez * ek) / dt;
    const grab = this.grab[0].on || this.grab[1].on, wasHang = b.hang;
    const ladder = !grab && (LADDER[w.getBlock(Math.floor(b.x), Math.floor(b.y + 0.1), Math.floor(b.z))] >= 0
      || LADDER[w.getBlock(Math.floor(b.x), Math.floor(b.y + 0.9), Math.floor(b.z))] >= 0);
    b.hang = b.fly = grab || ladder;
    if (grab) {
      // тело висит на руке: не падает и идёт туда, куда его тянут
      const g = this.pull, gl = g.length();
      if (gl > 0.25) g.multiplyScalar(0.25 / gl);
      b.vx += g.x / dt; b.vz += g.z / dt; b.vy = g.y / dt;
    } else if (ladder) {
      // в клетке лестницы тело не падает. На экране вверх — идти в стену или держать прыжок, присев — висеть
      // на месте; в шлеме лезут только руками, а без рук тело медленно съезжает
      const vr = !!this.ctl?.vr;
      const up = !vr && (jump || (b.blocked && Math.hypot(wishX, wishZ) > 0.5));
      b.vy = up ? CFG.ladderUp : !vr && height < 1.2 ? 0 : -CFG.ladderDown;
    } else {
      if (wasHang) b.vy = clamp(b.vy, -2, 3.5);       // отпустили: рывок рукой не подбрасывает выше небольшого прыжка
      if (jump && (b.onGround || b.inWater)) { b.vy = b.inWater ? 3 : CFG.jump; b.onGround = false; }
    }
    this.pull.set(0, 0, 0);
    const px = b.x, py = b.y, pz = b.z, wasWater = b.inWater;
    moveBody(w, b, dt);
    b.fly = false;
    this.vel.set((b.x - px) / dt, (b.y - py) / dt, (b.z - pz) / dt);
    if (b.inWater && !wasWater && this.vel.y < -3) this.sfx.splash();
    if (b.fell > CFG.fallFree && !b.inWater) {
      this.sfx.thud();
      this.hurt((b.fell - CFG.fallFree) * CFG.fallDmg, b.x, b.y - 1, b.z, { fall: true });
    }
    // шаги
    const sp = Math.hypot(b.x - px, b.z - pz);
    if (b.onGround || b.inWater) {
      this.stepT += sp;
      if (this.stepT > 2.1) {
        this.stepT = 0;
        const under = BLOCKS[w.getBlock(Math.floor(b.x), Math.floor(b.y - 0.5), Math.floor(b.z))] || BLOCKS[0];
        this.sfx.step(b.inWater ? 'water' : under.tool === 'pick' && under.need >= 0 ? 'stone' : 'soft');
      }
    }
  }

  // Лазание в шлеме. Рука, сжатая у перекладины лестницы или у верхнего края блока, держит тело: пока хват
  // зажат, тело движется против движения руки — так подтягиваются по лестнице и влезают на уступ в два блока.
  // i — 0 главная рука, 1 вторая; pos — где рука в мире; (dx, dy, dz) — на сколько она сдвинулась за кадр
  // относительно площадки, в мировых осях. Зовётся каждый кадр перед move.
  grip(i, held, down = false, pos = null, dx = 0, dy = 0, dz = 0) {
    const g = this.grab[i], w = this.world;
    if (!held || this.state !== 'play' || this.ui.visible) { g.on = false; return; }
    if (!g.on) {
      if (!down || !this.holdAt(pos, g)) return;
      g.on = true;
      this.grabLead = i;
      this.hooks.pulse(i ? 'off' : 'main', 0.5, 30);
      this.sfx.step('soft');
    } else {
      // то, за что держались, выкопали
      const id = w.getBlock(g.x, g.y, g.z);
      if (g.ladder ? LADDER[id] < 0 : !SOLID[id]) { g.on = false; return; }
    }
    if (!this.grab[this.grabLead].on) this.grabLead = i;
    if (this.grabLead === i) this.pull.set(-dx, -dy, -dz);      // тянет рука, схватившаяся последней
  }

  // Есть ли у точки p, за что схватиться; если есть — блок записывается в g.
  holdAt(p, g) {
    const w = this.world, b = this.body, R = CFG.grabReach;
    // перекладина: рука у самой лестницы, а не где-нибудь в её клетке — иначе, стоя у лестницы, нельзя было бы
    // ни копать, ни сломать её саму
    for (const [ox, oy, oz] of GRAB_AT) {
      const x = Math.floor(p.x + ox * R), y = Math.floor(p.y + oy * R), z = Math.floor(p.z + oz * R), d = LADDER[w.getBlock(x, y, z)];
      if (d < 0) continue;
      const q = LADDER_BOX[d];
      const ex = Math.max(x + q[0] - p.x, 0, p.x - x - q[3]), ey = Math.max(y - p.y, 0, p.y - y - 1), ez = Math.max(z + q[2] - p.z, 0, p.z - z - q[5]);
      if (ex * ex + ey * ey + ez * ez <= R * R) { g.x = x; g.y = y; g.z = z; g.ladder = true; return true; }
    }
    // край: верх целого блока, над которым пусто. Низкие уступы не в счёт — на них тело встаёт само, и хват
    // у земли остаётся для копания; но если вторая рука уже держит, годится любой
    const top = Math.round(p.y), y = top - 1;
    if (Math.abs(p.y - top) > R + 0.06 || (top < b.y + CFG.ledgeMin && !this.grab[0].on && !this.grab[1].on)) return false;
    for (const [ox, , oz] of GRAB_AT) {
      const x = Math.floor(p.x + ox * R), z = Math.floor(p.z + oz * R), id = w.getBlock(x, y, z);
      if (SOLID[id] && !BOXES[id] && id !== UNLOADED && !SOLID[w.getBlock(x, y + 1, z)]) { g.x = x; g.y = y; g.z = z; g.ladder = false; return true; }
    }
    return false;
  }

  // Заставка и пауза входа: мир достраивается и рисуется, но игра стоит. head — откуда смотрит камера.
  view(dt, head) {
    const w = this.world;
    if (!w) return;
    w.update(dt, head, true);
    w.setHeldLight(0, 0, 0, 0);
    this.sky.update(0, head, 0, false, this.radius * 16 - 10);
    this.frame.visible = this.crack.visible = false;
    this.lit.begin(); this.glow.begin(); this.lit.end(); this.glow.end();
  }

  // Откуда показывать мир на заставке: над местом, где игрок стоит или появится.
  viewPoint(out) {
    const w = this.world, b = this.body;
    let x = this.spawn.x, y = this.spawn.y, z = this.spawn.z;
    if (this.state !== 'loading') { x = b.x; y = b.y; z = b.z; } else if (this.at) { x = this.at[0]; z = this.at[2]; y = this.at[1] ?? y; }
    const top = w ? w.topSolid(Math.floor(x), Math.floor(z)) : -1;
    return out.set(x, (top > 0 ? top : y) + 9, z);
  }

  // ------------------------------------------------------------------ главный шаг

  update(dt, now, ctl) {
    const w = this.world, sky = this.sky, p = this.player, b = this.body;
    if (!w) return;
    this.head.copy(ctl.head);
    w.update(dt, this.head, this.state === 'loading');

    if (this.state === 'loading') {
      const at = this.at || (w.ready ? [this.spawn.x, null, this.spawn.z] : null);
      if (at && w.loadedAround(at[0], at[2], 1)) {
        this._land(at[0], at[1], at[2]);
        this.state = 'play';
        this.dead = false;
        if (this.fresh) {
          this.fresh = false;
          this.hud.msg(TREE_HINT(ctl.vr), '#ffe14d', 6);
          this.save();
        }
      }
      sky.update(0, this.head, 0, false, this.radius * 16 - 10);
      this.lit.begin(); this.glow.begin(); this.lit.end(); this.glow.end();
      return;
    }

    w.setCenter(b.x, b.z);
    // где голова: под землёй ли и в воде ли
    const hx = Math.floor(this.head.x), hy = Math.floor(this.head.y), hz = Math.floor(this.head.z);
    const hl = w.getLight(hx, hy, hz);
    this.under = clamp(1 - (hl >> 4) / 7, 0, 1);
    this.water = w.getBlock(hx, Math.floor(this.head.y + 0.1), hz) === B.WATER;
    sky.update(dt, this.head, this.under, this.water, this.radius * 16 - 10);
    if (sky.night !== this.wasNight) {
      this.wasNight = sky.night;
      if (sky.night) { this.sfx.dusk(); this.hud.msg('Night falls — creatures come out in the dark', '#9db4ff', 4); } else { this.sfx.dawn(); this.hud.msg('Dawn', '#ffe14d', 3); }
    }

    if (this.state === 'dead') {
      this.deadT -= dt;
      if (this.deadT <= 0) this.respawn();
    } else {
      this.timers(dt);
      this.aim(ctl);
      this.hands(dt, ctl);
      if (ctl.next) { p.cycle(1); this.sfx.swap(); }
      if (ctl.prev) { p.cycle(-1); this.sfx.swap(); }
      if (ctl.belt >= 0) { p.select(ctl.belt); this.sfx.swap(); }
      if (ctl.offCycle) { const id = p.cycleOff(); this.sfx.equip(); this.hud.msg(id ? `Off hand: ${ITEMS[id].name}` : 'Off hand: empty', '#cfe2ff', 1.6); }
      if (ctl.menu) this.toggleMenu();
    }

    this.mobs.update(dt);
    const done = this.stations.update(dt);
    if (done) for (const s of done) if (Math.hypot(s.x - b.x, s.z - b.z) < 24) this.sfx.smelted();
    this.nearT -= dt;
    if (this.nearT <= 0) { this.nearT = 0.5; this.scanNear(); this.guideCheck(); }

    this.draw(now, ctl);
    this.hudUpdate(dt);
    this.saveT -= dt;
    if (this.saveT <= 0) { this.saveT = CFG.saveEvery; this.save(); }
  }

  timers(dt) {
    const p = this.player;
    if (this.useCd > 0) this.useCd -= dt;
    if (this.strikeCd > 0) this.strikeCd -= dt;
    if (this.slashCd > 0) this.slashCd -= dt;
    if (this.gripHintT > 0) this.gripHintT -= dt;
    if (this.hurtCd > 0) this.hurtCd -= dt;
    if (this.denyT > 0) this.denyT -= dt;
    if (this.swing > 0) this.swing = Math.max(0, this.swing - dt / 0.28);
    if (this.bow.cd > 0) this.bow.cd -= dt;
    this.sinceHurt += dt;
    if (this.poison.t > 0) {
      this.poison.t -= dt;
      p.hp -= this.poison.dps * dt;
      if (p.hp <= 0) this.die();
    } else if (this.sinceHurt > CFG.regenDelay && p.hp < MAX_HP) p.hp = Math.min(MAX_HP, p.hp + CFG.regen * dt);
    // подсказки первых минут
    this.hintT -= dt;
    if (this.hintT <= 0) {
      this.hintT = 14;
      const k = p.known;
      let h = null;
      if (!k.has('log')) h = TREE_HINT(this.ctl?.vr);
      else if (!k.has('planks')) h = 'Open the menu and craft planks from logs';
      else if (!k.has('workbench')) h = 'Craft a workbench from 4 planks';
      else if (!k.has('pick_wood') && p.count('workbench')) h = 'Place the workbench and craft a pickaxe next to it';
      else if (!k.has('stone') && k.has('pick_wood')) h = 'Dig down to stone with the pickaxe';
      else if (k.has('pick_stone') && !k.has('coal') && !k.has('ore_copper')) h = 'The Guide tab in the menu tells where to look for coal and copper';
      if (h) this.hud.msg(h, '#ffe14d', 5);
    }
  }

  // Блок под прицелом главной руки.
  aim(ctl) {
    const t = this.target, m = ctl.main;
    this.world.raycast(m.pos.x, m.pos.y, m.pos.z, m.dir.x, m.dir.y, m.dir.z, CFG.reach, 'target', t);
    // в шлеме луч руки — это «куда поставить» и «что открыть»: копают не лучом, и рамка без дела не видна
    const kind = this.player.held()?.kind;
    const useful = !ctl.vr || kind === 'block' || kind === 'light' || kind === 'station' || t.id === B.CRATE || !!BLOCKS[t.id]?.station || !!BLOCKS[t.id]?.door || !!BLOCKS[t.id]?.chest;
    const show = t.hit && useful && !this.ui.visible;
    this.frame.visible = show;
    if (show) this.frame.position.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
    const d = this.dig, on = d.y >= 0 && d.t > 0;
    this.crack.visible = on;
    if (on) {
      const info = BLOCKS[this.world.getBlock(d.x, d.y, d.z)];
      this.crack.position.set(d.x + 0.5, d.y + 0.5, d.z + 0.5);
      this.crack.material.opacity = clamp(d.t / (info.hard || 1), 0, 1) * 0.6;
    }
  }

  // ------------------------------------------------------------------ руки

  hands(dt, ctl) {
    const p = this.player, it = p.held(), main = ctl.main, off = ctl.off, t = this.target;
    const kind = it?.kind;
    const menu = this.ui.visible;

    // вторая рука: свет в ней светит, курок ставит факел
    const offIt = p.equip.off ? ITEMS[p.equip.off] : null;
    let light = null, lightItem = null;
    if (offIt?.kind === 'light') { lightItem = offIt; light = this.offTip(ctl, offIt); }
    if (kind === 'light') { if (!lightItem || it.light > lightItem.light) lightItem = it; light = this.mainTip(ctl, it); }
    if (light) this.world.setHeldLight(light.x, light.y, light.z, lightItem.light);
    else this.world.setHeldLight(0, 0, 0, 0);

    if (menu) { this.bow.drawing = false; this.blocking = false; return; }

    if (kind === 'bow') {
      this.bowStep(dt, ctl, it);
    } else {
      this.bow.drawing = false;
      this.bow.power = 0;
      const placing = kind === 'block' || kind === 'light' || kind === 'station';
      if (ctl.vr) {
        // в шлеме курок только ставит и открывает: станок или ящик под лучом, иначе — предмет из руки.
        // Копают другой кнопкой (хват) и ударом по блоку — см. strikes: выкопанный блок, попавший в руку,
        // не встанет обратно оттого, что кнопку не успели отпустить
        if (main.useDown && t.hit && this.interact(t)) { /* открыто */ }
        else if (kind === 'food') { if (main.useDown) this.eat(it.id); }
        else if (placing && main.use) {
          // блоки ставятся очередью, пока курок зажат; станок и факел — по одному на нажатие
          if ((kind === 'block' && it.orient !== 'door' ? this.useCd <= 0 : main.useDown) && this.place(it, t, main.dir)) this.useCd = 0.24;
        }
      } else if (main.altDown && t.hit && this.interact(t)) { /* на экране открывает правая кнопка */ } else if (kind === 'food') {
        if (main.useDown || main.altDown) this.eat(it.id);
      } else if (placing && main.alt) {
        // ставит тоже правая, а левая копает
        if ((kind === 'block' && it.orient !== 'door' ? this.useCd <= 0 : main.altDown) && this.place(it, t, main.dir)) this.useCd = 0.24;
      } else if (main.use) {
        // сначала враг под прицелом, потом блок
        if (this.useCd <= 0) {
          const mob = this.mobInAim(main, it);
          if (mob) { this.strikeMob(mob, it, 1, main.dir.x, main.dir.z); this.useCd = CFG.deskSwing; this.swing = 1; this.sfx.swing(); }
          else if (!t.hit && main.useDown) { this.useCd = CFG.deskSwing; this.swing = 1; this.sfx.swing(); }
        }
        if (t.hit && this.useCd <= 0) {
          this.work(t.x, t.y, t.z, dt, false);
          if (this.swing <= 0) this.swing = 1;
        }
      }
    }
    if (ctl.interact && t.hit) this.interact(t);
    if (ctl.vr && off.useDown && offIt?.kind === 'light' && kind !== 'bow') {
      // факел из второй руки ставится туда, куда она показывает
      this.world.raycast(off.pos.x, off.pos.y, off.pos.z, off.dir.x, off.dir.y, off.dir.z, CFG.reach, 'target', _ray);
      this.place(offIt, _ray, off.dir);
    }

    // щит на экране поднимается правой кнопкой
    this.blocking = !ctl.vr && main.alt && offIt?.kind === 'shield' && !['block', 'light', 'station', 'food'].includes(kind);

    // взмахи в шлеме: рабочая точка инструмента — по блокам и врагам
    if (ctl.vr) this.strikes(dt, ctl, it);
    // брошенный блок «зарастает» — но не между ударами: только когда по нему давно не били
    const d = this.dig;
    d.idle += dt;
    if (d.idle > 1.2 && d.t > 0) d.t = Math.max(0, d.t - dt * 0.6);
  }

  // Мировая точка «рабочего конца» предмета в главной / второй руке.
  mainTip(ctl, it) { return this.tipOf(ctl.main, it, ctl.vr); }
  offTip(ctl, it) { return this.tipOf(ctl.off, it, ctl.vr); }
  tipOf(hand, it, vr) {
    const model = heldModel(it);
    _m.copy(hand.m);
    if (it.kind !== 'shield' && it.kind !== 'bow') _m.multiply(vr ? TOOL_TILT : DESK_TILT);
    return _v3.set(model.tip[0], model.tip[1], model.tip[2]).applyMatrix4(_m).clone();
  }

  strikes(dt, ctl, it) {
    const main = ctl.main, w = this.world;
    if (!main.on) { this.tipOk[0] = false; return; }
    const model = it ? heldModel(it) : null;
    _m.copy(main.m);
    if (it && it.kind !== 'shield' && it.kind !== 'bow') _m.multiply(TOOL_TILT);
    const tip = this.tip[1].set(model ? model.tip[0] : 0, model ? model.tip[1] : 0, model ? model.tip[2] : -0.08).applyMatrix4(_m);
    const prev = this.tip[0];
    if (!this.tipOk[0] || ctl.teleported || this.grab[0].on) { prev.copy(tip); this.tipOk[0] = true; return; }
    // скорость конца инструмента относительно тела: ходьба стиком ударом не считается
    const vx = (tip.x - prev.x) / dt - this.vel.x, vy = (tip.y - prev.y) / dt - this.vel.y, vz = (tip.z - prev.z) / dt - this.vel.z;
    const speed = Math.hypot(vx, vy, vz);
    const kind = it?.kind;
    if (kind !== 'bow' && kind !== 'food' && speed > CFG.slashSpeed) {
      // лезвие — отрезок от кулака до конца
      for (const m of this.mobs.list) {
        const b = m.body;
        _v2.set(b.x, b.y + b.h * 0.5, b.z);
        const r = Math.max(b.r, b.h * 0.5) + 0.2;
        if (this.slashCd > 0 || distToSegSq(_v2, main.pos, tip) > r * r) continue;
        if (this.strikeMob(m, it, clamp(speed / CFG.slashFull, 0.4, 1), vx, vz)) { this.slashCd = CFG.slashGap; this.hooks.pulse('main', 0.8, 60); }
      }
    }
    if (this.strikeCd <= 0 && speed > CFG.strikeSpeed && kind !== 'bow') {
      // копают, зажав хват и ударив по блоку рукой или инструментом. Удар приходится в блок, в который летит
      // рабочий конец: луч вдоль взмаха на путь за кадр и ещё немного вперёд — быстрый взмах не проскочит
      // блок между кадрами, а до земли под ногами не нужно дотягиваться ниже пола
      const mx = tip.x - prev.x, my = tip.y - prev.y, mz = tip.z - prev.z, ml = Math.hypot(mx, my, mz);
      if (ml > 1e-4 && w.raycast(prev.x, prev.y, prev.z, mx / ml, my / ml, mz / ml, ml + CFG.strikeAhead, 'target', _ray).hit) {
        if (main.alt) {
          this.strikeCd = CFG.strikeCd;
          this.work(_ray.x, _ray.y, _ray.z, CFG.strikeWork * clamp(speed / 4, 0.6, 1.4), true);
          this.hooks.pulse('main', 0.6, 40);
        } else if (this.gripHintT <= 0 && !this.mobs.list.some((m) => m.aggro)) {
          // бьют по блоку, не зажав хват: подсказка, изредка и не посреди драки
          this.gripHintT = 8;
          this.hud.msg('Hold the grip button and hit the block to dig', '#ffe14d', 3.5);
        }
      }
    }
    prev.copy(tip);
  }

  // Враг, по которому придётся удар на экране: ближайший вдоль взгляда.
  mobInAim(hand, it) {
    let best = null, bd = CFG.meleeReach + (it?.kind === 'weapon' ? 0.3 : 0);
    const wall = this.target.hit ? this.target.t : Infinity;
    for (const m of this.mobs.list) {
      const b = m.body, cx = b.x - hand.pos.x, cy = b.y + b.h * 0.5 - hand.pos.y, cz = b.z - hand.pos.z;
      const along = cx * hand.dir.x + cy * hand.dir.y + cz * hand.dir.z;
      if (along < 0 || along > bd || along > wall + 0.6) continue;
      const off2 = cx * cx + cy * cy + cz * cz - along * along, r = Math.max(b.r, b.h * 0.5) + 0.35;
      if (off2 < r * r) { best = m; bd = along; }
    }
    return best;
  }

  strikeMob(m, it, k, dx, dz) {
    const dmg = (it?.dmg || 2) * k;
    return this.mobs.damage(m, dmg, dx, dz, it?.kind === 'weapon' ? 4 : 2.5);
  }

  // Работа по блоку: amount секунд (или удар). true — блок сломан.
  work(x, y, z, amount, strike) {
    const w = this.world, id = w.getBlock(x, y, z), info = BLOCKS[id], d = this.dig;
    if (!info || id === B.AIR || id === B.WATER) return false;
    const it = this.player.held(), match = !!it?.tool && it.tool === info.tool, tier = match ? it.tier : -1;
    if (!Number.isFinite(info.hard) || (info.need >= 0 && tier < info.need)) {
      if (this.denyT <= 0) {
        this.denyT = 0.8;
        this.sfx.clink();
        _v.set(x + 0.5, y + 0.5, z + 0.5);
        this.fx.burst(_v, 0xffe9a0, 3, 2, 0.5);
        if (id === B.CRATE) this.hud.msg('Open the crate to take your things back', '#ffe14d');
        else if (Number.isFinite(info.hard)) {
          const what = info.tool === 'pick' ? 'pickaxe' : 'axe';
          this.hud.msg(info.need === 0 ? `${info.label}: needs ${an(what)}` : `${info.label}: needs ${an(`${TIERS[info.need].name.toLowerCase()} ${what}`)} or better`, '#ff9a7a');
        }
      }
      return false;
    }
    if (d.x !== x || d.y !== y || d.z !== z) { d.x = x; d.y = y; d.z = z; d.t = 0; d.hitT = 0; }
    d.idle = 0;
    const speed = match ? it.speed : 1;
    d.t += amount * speed;
    d.hitT -= strike ? 1 : amount;
    const kind = soundOf(info);
    if (d.t >= info.hard) {
      this.breakBlock(x, y, z, id, info);
      this.sfx.broke(kind);
      d.y = -1; d.t = 0;
      return true;
    }
    if (d.hitT <= 0) {
      d.hitT = 0.24;
      this.sfx.dig(kind);
      _v.set(x + 0.5, y + 0.5, z + 0.5);
      this.fx.burst(_v, this.blockColor(id), 3, 2.2, 0.6);
    }
    return false;
  }

  blockColor(id) {
    const c = BLOCKS[id].color;
    return Array.isArray(c) ? c[1] : c;
  }

  breakBlock(x, y, z, id, info) {
    const w = this.world, p = this.player;
    // вода затекает в выкопанное рядом с ней
    let fill = B.AIR;
    if (y < SEA) {
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) if (w.getBlock(x + dx, y + dy, z + dz) === B.WATER) fill = B.WATER;
    }
    w.setBlock(x, y, z, fill);
    _v.set(x + 0.5, y + 0.5, z + 0.5);
    this.fx.burst(_v, this.blockColor(id), 12, 3.2, 0.9);
    const drop = dropOf(id, Math.random());
    if (drop) this.give(drop[0], drop[1]);
    if (info.station) this.stations.refund(this.stations.remove(x, y, z), p);
    if (info.chest) {
      // сундук сломали — всё, что в нём лежало, возвращается в сумку
      const c = this.stations.remove(x, y, z);
      if (c?.items?.length) {
        for (const [i, n] of c.items) p.add(i, n);
        this.hud.msg('Everything from the chest is back in your bag', '#ffe14d', 3);
      }
    }
    if (info.door) {
      // у двери две половины: вторая уходит вместе с первой
      const oy = y + (info.door.top ? -1 : 1);
      if (BLOCKS[w.getBlock(x, oy, z)]?.door) w.setBlock(x, oy, z, B.AIR);
    }
    p.stats.mined++;
    // то, что стояло на блоке (трава, факел), падает вместе с ним
    const up = w.getBlock(x, y + 1, z), ui = BLOCKS[up];
    if (ui && !ui.solid && !ui.hang && up !== B.AIR && up !== B.WATER && up !== UNLOADED) {
      w.setBlock(x, y + 1, z, B.AIR);
      const d2 = dropOf(up, Math.random());
      if (d2) this.give(d2[0], d2[1]);
    }
  }

  give(id, n) {
    this.player.add(id, n);
    this.hud.gain(id, n);
    this.sfx.pickup();
  }

  // Занято ли место телом игрока или врага: клетка (x, y, z) и ещё tall - 1 над ней.
  occupied(x, y, z, tall = 1) {
    const b = this.body;
    if (x + 1 > b.x - b.r && x < b.x + b.r && z + 1 > b.z - b.r && z < b.z + b.r && y + tall > b.y && y < b.y + b.h) return true;
    for (const m of this.mobs.list) {
      const q = m.body;
      if (x + 1 > q.x - q.r && x < q.x + q.r && z + 1 > q.z - q.r && z < q.z + q.r && y + tall > q.y && y < q.y + q.h) return true;
    }
    return false;
  }

  // Ставит блок предмета it к грани, на которую смотрит луч t. dir — куда смотрит тот, кто ставит: по нему
  // поворачиваются ступеньки (поднимаются от игрока) и дверь (поперёк взгляда).
  place(it, t, dir = null) {
    if (!t.hit || !this.player.count(it.id)) return false;
    const w = this.world;
    let x = t.x, y = t.y, z = t.z;
    const onto = !REPLACE(t.id);
    if (onto) { x += t.nx; y += t.ny; z += t.nz; }
    const cur = w.getBlock(x, y, z);
    if (!REPLACE(cur) || y < 1 || y > 126) return false;
    const face = dir ? dirOf(dir.x, dir.z) : 0;
    let id = it.place, tall = 1;
    if (it.orient === 'stairs') id += face;
    else if (it.orient === 'ladder') {
      // к стене, в которую ткнули; с пола — к той, что перед игроком, или к любой рядом
      const solid = (k) => SOLID[w.getBlock(x + DIRS[k][0], y, z + DIRS[k][1])] === 1;
      let d = onto && (t.nx || t.nz) ? dirOf(-t.nx, -t.nz) : solid(face) ? face : [0, 1, 2, 3].find(solid);
      if (d === undefined) d = face;
      id += d;
    } else if (it.orient === 'door') {
      if (y > 125 || !REPLACE(w.getBlock(x, y + 1, z))) return false;
      id = doorId(face < 2 ? 0 : 1, false, false);
      tall = 2;
    }
    const blk = BLOCKS[id];
    if (blk.solid) {
      if (this.occupied(x, y, z, tall)) return false;       // не в себя и не во врага
    } else if (!blk.hang && !SOLID[w.getBlock(x, y - 1, z)] && !SOLID[w.getBlock(x + 1, y, z)] && !SOLID[w.getBlock(x - 1, y, z)]
      && !SOLID[w.getBlock(x, y, z + 1)] && !SOLID[w.getBlock(x, y, z - 1)]) return false;      // факелу нужна опора
    w.setBlock(x, y, z, id);
    if (tall === 2) w.setBlock(x, y + 1, z, id + 1);
    this.player.remove(it.id, 1);
    this.sfx.place();
    this.hooks.pulse('main', 0.3, 25);
    return true;
  }

  eat(id) {
    const p = this.player, it = ITEMS[id];
    if (!it?.heal || p.hp >= MAX_HP || !p.count(id) || this.useCd > 0) return false;
    p.remove(id, 1);
    p.hp = Math.min(MAX_HP, p.hp + it.heal);
    this.useCd = 0.5;
    this.sfx.eat();
    this.hud.msg(`+${it.heal} health`, '#9ff0c0', 1.5);
    return true;
  }

  // Станок — открыть меню рядом с ним; сундук — открыть его; ящик — забрать вещи.
  interact(t) {
    const info = BLOCKS[t.id];
    if (t.id === B.CRATE) {
      const c = this.stations.remove(t.x, t.y, t.z);
      if (c) this.player.takeAll(c);
      this.world.setBlock(t.x, t.y, t.z, B.AIR);
      this.sfx.crate();
      this.hud.msg('Your things are back', '#ffe14d', 3);
      _v.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
      this.fx.burst(_v, 0xffd24a, 20, 4, 1);
      return true;
    }
    if (info?.station) {
      if (!this.ui.visible) this.toggleMenu();
      return true;
    }
    if (info?.chest) {
      if (!this.ui.visible) {
        this.scanNear();
        this.ui.open(this.near, this.stations.chest(t.x, t.y, t.z));
        this.hooks.menu(true);
        this.sfx.creak();
      }
      return true;
    }
    if (info?.door) {
      // дверь открывается и закрывается целиком; закрыть её на стоящего в проёме нельзя
      const d = info.door, y = t.y - (d.top ? 1 : 0);
      if (d.open && this.occupied(t.x, y, t.z, 2)) { this.sfx.deny(); return true; }
      this.world.setBlock(t.x, y, t.z, doorId(d.ax, !d.open, false));
      this.world.setBlock(t.x, y + 1, t.z, doorId(d.ax, !d.open, true));
      this.sfx.creak();
      this.hooks.pulse('main', 0.3, 25);
      return true;
    }
    return false;
  }

  toggleMenu() {
    if (this.ui.visible) {
      const chest = this.ui.chest;
      this.ui.close();
      this.hooks.menu(false);
      if (chest) this.save();       // переложенное в сундук записывается сразу
      return;
    }
    this.scanNear();
    this.ui.open(this.near);
    this.hooks.menu(true);
  }

  // Станки в нескольких шагах от игрока: вид → состояние ближайшего. Заодно забирает из них готовое.
  // Справочник: игрок дошёл до новой страницы — сказать об этом и пометить вкладку.
  guideCheck() {
    const p = this.player;
    let last = null;
    const first = p.guide.size === 0;
    for (const g of guidePages(p.known)) if (!p.guide.has(g.id)) { p.guide.add(g.id); last = g; }
    if (!last) return;
    // в самом начале (и в мире, сохранённом до появления справочника) — только точка на вкладке, без слов
    this.ui.fresh = first && p.guide.size <= 2 ? 'start' : last.id;
    if (this.ui.visible) this.ui.draw();
    if (first) return;
    this.hud.msg(`New in the guide: ${last.title} — open the menu`, '#9fd8ff', 5);
    this.sfx.craft();
  }

  scanNear() {
    const w = this.world, b = this.body, near = new Map(), best = new Map();
    const x0 = Math.floor(b.x), y0 = Math.floor(b.y), z0 = Math.floor(b.z);
    for (let dy = -3; dy <= 4; dy++) {
      for (let dz = -5; dz <= 5; dz++) {
        for (let dx = -5; dx <= 5; dx++) {
          const id = w.getBlock(x0 + dx, y0 + dy, z0 + dz);
          if (id === UNLOADED || id < B.WORKBENCH) continue;
          const kind = BLOCKS[id]?.station;
          if (!kind) continue;
          const d = dx * dx + dy * dy + dz * dz;
          if (d >= (best.get(kind) ?? Infinity)) continue;
          best.set(kind, d);
          near.set(kind, this.stations.get(x0 + dx, y0 + dy, z0 + dz, kind));
        }
      }
    }
    for (const s of near.values()) {
      if (!s.out.length) continue;
      for (const [id, n] of this.stations.collect(s, this.player)) this.hud.gain(id, n);
      this.sfx.pickup();
    }
    this.near = near;
    if (this.ui.visible) { this.ui.setNear(near); if (this.player.changed) this.ui.draw(); }
  }

  // ------------------------------------------------------------------ лук

  bowStep(dt, ctl, it) {
    const bow = this.bow, p = this.player, main = ctl.main, off = ctl.off;
    const arrow = p.bestArrow();
    if (ctl.vr) {
      if (!off.on) { bow.drawing = false; return; }
      // тетива в покое — в 13 см за рукоятью лука
      const nock = _v.set(0, 0, 0.13).applyMatrix4(main.m);
      const dist = nock.distanceTo(off.pos);
      const near = !bow.drawing && dist < 0.2 && bow.cd <= 0;
      if (near && !bow.near) this.hooks.pulse('off', 0.25, 20);
      bow.near = near;
      if (near && off.useDown) {
        if (!arrow) { this.hud.msg('No arrows', '#ff9a7a'); this.sfx.deny(); } else { bow.drawing = true; bow.power = 0; bow.tick = 0; this.sfx.creak(); this.hooks.pulse('off', 0.4, 30); }
      }
      if (bow.drawing) {
        const d = clamp(main.pos.distanceTo(off.pos) - 0.13, 0, CFG.bowDraw);
        bow.power = d / CFG.bowDraw;
        if (Math.abs(d - bow.tick) > 0.04) { bow.tick = d; this.hooks.pulse('off', 0.15 + bow.power * 0.35, 12); }
        if (!off.use) {
          bow.drawing = false;
          _v2.copy(main.pos).sub(off.pos).normalize();
          this.shootArrow(it, main.pos, _v2, bow.power);
        }
      }
    } else {
      if (main.useDown && bow.cd <= 0) {
        if (!arrow) { this.hud.msg('No arrows', '#ff9a7a'); this.sfx.deny(); } else { bow.drawing = true; bow.power = 0; this.sfx.creak(); }
      }
      if (bow.drawing) {
        bow.power = Math.min(1, bow.power + dt / CFG.bowTime);
        if (!main.use) {
          bow.drawing = false;
          this.shootArrow(it, main.pos, main.dir, bow.power);
        }
      }
    }
  }

  shootArrow(bowItem, pos, dir, power) {
    const p = this.player, id = p.bestArrow();
    this.bow.power = 0;
    if (!id || power < 0.15) return;
    p.remove(id, 1);
    const speed = lerp(CFG.arrowSpeed[0], CFG.arrowSpeed[1], power);
    const dmg = ITEMS[id].dmg * bowItem.mult * (0.3 + 0.7 * power);
    this.mobs.shoot(pos.x + dir.x * 0.4, pos.y + dir.y * 0.4, pos.z + dir.z * 0.4, dir.x * speed, dir.y * speed, dir.z * speed,
      { g: 11, dmg, from: 'player', color: ITEMS[id].color, arrow: true });
    this.sfx.twang(power);
    this.hooks.pulse('main', 0.5 + power * 0.5, 70);
    this.bow.cd = 0.35;
  }

  // ------------------------------------------------------------------ урон и смерть

  // Урон игроку из точки (sx, sy, sz). Щит, если он между источником и телом, снимает свою долю.
  hurt(dmg, sx, sy, sz, o = {}) {
    const p = this.player, b = this.body;
    if (this.state !== 'play' || this.hurtCd > 0) return;
    const shield = p.equip.off ? ITEMS[p.equip.off] : null;
    if (shield?.kind === 'shield' && !o.fall && this.ctl) {
      let blocked = false;
      const cx = b.x, cy = b.y + b.h * 0.6, cz = b.z;
      if (this.ctl.vr) {
        const off = this.ctl.off;
        if (off.on) {
          _v.set(0, 0.02, -0.07).applyMatrix4(off.m);
          _v2.set(o.px ?? sx, o.py ?? sy, o.pz ?? sz);
          _v3.set(cx, cy, cz);
          blocked = distToSegSq(_v, _v2, _v3) < 0.45 * 0.45 && _v.distanceTo(_v3) < 1.1;
        }
      } else if (this.blocking) {
        const dx = sx - cx, dz = sz - cz, dl = Math.hypot(dx, dz) || 1, d = this.ctl.main.dir;
        blocked = (dx * d.x + dz * d.z) / dl > 0.4;
      }
      if (blocked) {
        dmg *= 1 - shield.block;
        this.sfx.block();
        this.hooks.pulse('off', 1, 80);
        _v.set(lerp(cx, sx, 0.3), cy, lerp(cz, sz, 0.3));
        this.fx.burst(_v, 0xffe9a0, 6, 3, 0.6);
        o = { ...o, poison: 0 };
        if (dmg < 0.5) return;
      }
    }
    dmg *= p.damageMul();
    p.hp -= dmg;
    this.hurtCd = 0.3;
    this.sinceHurt = 0;
    if (o.poison) { this.poison.dps = o.poison * p.damageMul(); this.poison.t = 3; }
    this.fx.flash(0xff1a1a, clamp(0.25 + dmg / 40, 0.3, 0.75));
    this.sfx.hurt();
    this.hooks.pulse('main', 0.9, 90);
    this.hooks.pulse('off', 0.9, 90);
    if (p.hp <= 0) this.die();
  }

  die() {
    const p = this.player, b = this.body, w = this.world;
    if (this.state !== 'play') return;
    p.hp = 0;
    this.state = 'dead';
    this.dead = true;
    this.deadT = 2.6;
    this.poison.t = 0;
    p.stats.deaths++;
    this.sfx.dead();
    this.fx.flash(0x8a0000, 0.85);
    if (this.ui.visible) { this.ui.close(); this.hooks.menu(false); }
    this.frame.visible = this.crack.visible = false;
    this.hud.dig(0);
    if (p.inv.size) {
      // ящик — в ближайшей свободной клетке у места гибели
      const x = Math.floor(b.x), z = Math.floor(b.z);
      let y = Math.max(1, Math.floor(b.y + 0.2));
      for (let i = 0; i < 8 && !REPLACE(w.getBlock(x, y, z)); i++) y++;
      w.setBlock(x, y, z, B.CRATE);
      this.stations.addCrate(x, y, z, p.dropAll());
      this.crateAt = { x, y, z };
    }
    this.save();
  }

  respawn() {
    const p = this.player;
    p.hp = MAX_HP;
    this.mobs.clear();
    this.at = [this.spawn.x, null, this.spawn.z];
    this.world.setCenter(this.spawn.x, this.spawn.z);
    this.state = 'loading';
    this.sinceHurt = 99;
    this.wx = this.wz = 0;
    this.hooks.teleport(this.spawn.x, this.spawn.y, this.spawn.z);
    const c = this.crateAt;
    this.hud.msg(c ? `You died. Your things wait in a crate ${Math.round(Math.hypot(c.x - this.spawn.x, c.z - this.spawn.z))} m away` : 'You died', '#ff9a7a', 7);
    this.crateAt = null;
  }

  killed(m) {
    const p = this.player;
    p.stats.kills++;
    for (const [id, n, chance] of m.d.drops) if (Math.random() < chance) this.give(id, n);
  }

  // ------------------------------------------------------------------ отрисовка подвижного

  draw(now, ctl) {
    const lit = this.lit, glow = this.glow, p = this.player, w = this.world;
    this.ctl = ctl;
    lit.begin(); glow.begin();
    this.mobs.draw(now);
    const k = w.brightness(this.head.x, this.head.y - 0.3, this.head.z, this.sky.lum);
    if (this.state === 'play') {
      const it = p.held(), offIt = p.equip.off ? ITEMS[p.equip.off] : null;
      this.drawHand(ctl.main, it, k, ctl, true);
      this.drawHand(ctl.off, it?.kind === 'bow' ? null : offIt, k, ctl, false);
    }
    // ящики с вещами: столб света над каждым и «огонёк» у пояса, показывающий, куда идти
    for (const c of this.stations.crates()) {
      const e = pose(c.x + 0.5, c.y + 1, c.z + 0.5);
      glow.put(e, 0, 14, 0, 0.1, 28, 0.1, 1, 0.82, 0.3, 0.9 + Math.sin(now * 4) * 0.2);
      const dx = c.x + 0.5 - this.head.x, dz = c.z + 0.5 - this.head.z, d = Math.hypot(dx, dz);
      if (d > 12 && this.state === 'play') {
        const e2 = pose(this.head.x + (dx / d) * 1.1, this.head.y - 0.55, this.head.z + (dz / d) * 1.1);
        glow.put(e2, 0, 0, 0, 0.035, 0.035, 0.035, 1, 0.82, 0.3, 1.2);
      }
    }
    lit.end(); glow.end();
  }

  drawHand(hand, it, k, ctl, isMain) {
    const lit = this.lit, glow = this.glow, bow = this.bow;
    if (!hand.on || ctl.teleported) this.shown[isMain ? 0 : 1].ok = false;
    if (!hand.on) return;
    _m.copy(hand.m);
    if (!it) {
      if (ctl.vr) { this.pushOut(_m, HAND_PROBES, isMain ? 0 : 1); lit.boxes(_m.elements, HAND_BOXES, k); }
      else if (isMain && this.swing > 0) {
        _m.multiply(_m2.makeTranslation(0, 0, -Math.sin(this.swing * Math.PI) * 0.25));
        lit.boxes(_m.elements, HAND_BOXES, k);
      }
      return;
    }
    const model = heldModel(it);
    if (it.kind === 'bow') {
      if (ctl.vr && bow.drawing && ctl.off.on) {
        // лук смотрит по линии рук: +Z — на стрелка
        _z.copy(ctl.off.pos).sub(hand.pos).normalize();
        _y.set(0, 1, 0).applyQuaternion(_q.setFromRotationMatrix(hand.m));
        _x.crossVectors(_y, _z);
        if (_x.lengthSq() < 1e-4) _x.set(1, 0, 0);
        _x.normalize();
        _y.crossVectors(_z, _x);
        _m.makeBasis(_x, _y, _z).setPosition(hand.pos);
      }
      lit.boxes(_m.elements, model.lit, k);
      const pull = bow.drawing ? bow.power * CFG.bowDraw : 0;
      // тетива: две тонкие коробки от концов плеч к пальцам — без поворота их не наклонить, поэтому рисуем
      // прямую тетиву, когда лук не натянут, и одну только стрелу, когда натянут
      if (!bow.drawing) lit.put(_m.elements, 0, 0, 0.16, 0.006, 1.1, 0.006, 0.9, 0.88, 0.8, k);
      if (this.player.bestArrow() && (bow.drawing || bow.cd <= 0)) {
        _m2.makeTranslation(0, 0.02, 0.13 + pull);
        _m.multiply(_m2);
        lit.boxes(_m.elements, ARROW_BOXES, k);
      }
      return;
    }
    if (it.kind === 'shield') {
      if (!ctl.vr) _m.multiply(_m2.makeTranslation(this.blocking ? 0.16 : 0, this.blocking ? 0.1 : 0, this.blocking ? -0.12 : 0));
      else this.pushOut(_m, model.probes, isMain ? 0 : 1);
      lit.boxes(_m.elements, model.lit, k);
      return;
    }
    if (ctl.vr) { _m.multiply(TOOL_TILT); this.pushOut(_m, model.probes, isMain ? 0 : 1); } else {
      _m.multiply(DESK_TILT);
      if (isMain && this.swing > 0) {
        const s = Math.sin(this.swing * Math.PI);
        _m.multiply(_m2.makeRotationX(-s * 0.9)).multiply(_m2.makeTranslation(0, 0, -s * 0.1));
      }
    }
    lit.boxes(_m.elements, model.lit, k);
    if (model.glow) glow.boxes(_m.elements, model.glow, 1 + Math.sin(performance.now() * 0.02) * 0.06);
  }

  // Рука и предмет в ней не уходят в блоки. m — где они на самом деле (меняется на то, где их рисовать),
  // probes — точки предмета в осях модели, i — 0 главная рука, 1 вторая. Меняется только картинка: удары и
  // хват считаются по настоящей руке.
  //
  // Кисть. Пока от плеча до неё по прямой свободно, она рисуется где есть. Упёрлась — дальше нарисованная кисть
  // помнит своё место и каждый кадр идёт к настоящей, не входя в блоки: скользит по стене, а сквозь неё не
  // проходит, пока настоящая не дальше CFG.handFree от неё (и в пустоту за тонкой стеной тоже).
  // Предмет. От нарисованной кисти к каждой его точке — луч; если точка за гранью блока, всё сдвигается
  // наружу поперёк этой грани на глубину захода. Сдвиг тоже не заводит кисть в блок.
  pushOut(m, probes, i) {
    const e = m.elements, w = this.world, h = this.head, s = this.shown[i], K = CFG.handSkin;
    const rx = e[12], ry = e[13], rz = e[14];
    const ax = h.x, ay = h.y - 0.22, az = h.z, dx = rx - ax, dy = ry - ay, dz = rz - az, len = Math.hypot(dx, dy, dz);
    const far = len + K;
    const blocked = len > 1e-3 && w.raycast(ax, ay, az, dx / len, dy / len, dz / len, far, 'solid', _hit).hit && _hit.t < far
      && (_hit.nx !== 0 || _hit.ny !== 0 || _hit.nz !== 0);
    if (!blocked) { s.x = rx; s.y = ry; s.z = rz; s.ok = true; } else {
      if (!s.ok) {
        // нарисованной кисти ещё нет — она встаёт перед гранью, в которую упёрлись
        const t = Math.max(0, _hit.t - 0.01);
        s.x = ax + (dx / len) * t; s.y = ay + (dy / len) * t; s.z = az + (dz / len) * t;
        s.ok = true;
      }
      this.slide(s, rx - s.x, ry - s.y, rz - s.z);
      // предохранитель: отстала от настоящей дальше CFG.handFree (застряла за углом, игрока унесло) — рисуется
      // где есть, а в следующем кадре встаёт к грани заново
      if (Math.hypot(rx - s.x, ry - s.y, rz - s.z) > CFG.handFree) { s.x = rx; s.y = ry; s.z = rz; s.ok = false; probes = NO_PROBES; }
    }
    let ox = 0, oy = 0, oz = 0;
    for (const q of probes) {
      const px = s.x + ox, py = s.y + oy, pz = s.z + oz;
      const qx = e[0] * q[0] + e[4] * q[1] + e[8] * q[2], qy = e[1] * q[0] + e[5] * q[1] + e[9] * q[2], qz = e[2] * q[0] + e[6] * q[1] + e[10] * q[2];
      const ql = Math.hypot(qx, qy, qz);
      if (ql < 1e-3) continue;
      const qf = ql + K;
      if (!w.raycast(px, py, pz, qx / ql, qy / ql, qz / ql, qf, 'solid', _hit).hit || _hit.t >= qf) continue;
      if (!_hit.nx && !_hit.ny && !_hit.nz) continue;
      // на сколько точка (с запасом) зашла за грань, по нормали грани
      const pen = -(qf - _hit.t) * (qx * _hit.nx + qy * _hit.ny + qz * _hit.nz) / ql;
      ox += _hit.nx * pen; oy += _hit.ny * pen; oz += _hit.nz * pen;
    }
    _grip.x = s.x; _grip.y = s.y; _grip.z = s.z;
    if (ox || oy || oz) this.slide(_grip, ox, oy, oz);
    e[12] = _grip.x; e[13] = _grip.y; e[14] = _grip.z;
  }

  // Точка p идёт на (dx, dy, dz), не входя в блоки: по каждой оси отдельно, поэтому вдоль стены она скользит.
  // До блока не доходит на CFG.handSkin.
  slide(p, dx, dy, dz) {
    const w = this.world, K = CFG.handSkin;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.45));
    dx /= n; dy /= n; dz /= n;
    for (let k = 0; k < n; k++) {
      if (dx) {
        let v = p.x + dx;
        if (SOLID[w.getBlock(Math.floor(v + (dx > 0 ? K : -K)), Math.floor(p.y), Math.floor(p.z))]) v = dx > 0 ? Math.floor(v + K) - K - 1e-3 : Math.floor(v - K) + 1 + K + 1e-3;
        p.x = v;
      }
      if (dy) {
        let v = p.y + dy;
        if (SOLID[w.getBlock(Math.floor(p.x), Math.floor(v + (dy > 0 ? K : -K)), Math.floor(p.z))]) v = dy > 0 ? Math.floor(v + K) - K - 1e-3 : Math.floor(v - K) + 1 + K + 1e-3;
        p.y = v;
      }
      if (dz) {
        let v = p.z + dz;
        if (SOLID[w.getBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(v + (dz > 0 ? K : -K)))]) v = dz > 0 ? Math.floor(v + K) - K - 1e-3 : Math.floor(v - K) + 1 + K + 1e-3;
        p.z = v;
      }
    }
  }

  hudUpdate(dt) {
    const p = this.player, b = this.body, hud = this.hud;
    hud.update(dt);
    const y = b.y;
    let place;
    if (this.under > 0.6) place = y < ABYSS_Y ? 'Abyss' : y < DEEP_Y ? 'Deep caves' : 'Caves';
    else place = BIOMES[this.gen.climate(Math.floor(b.x), Math.floor(b.z)).biome];
    hud.vitals({
      hp: p.hp, armor: Math.round((1 - p.damageMul()) * 100), clock: this.sky.clock(), night: this.sky.night,
      place: `${place} · ${Math.floor(y)} m`, poison: this.poison.t > 0,
    });
    hud.hotbar(p);
    const d = this.dig;
    if (d.y >= 0 && d.t > 0 && this.state === 'play') hud.dig(d.t / (BLOCKS[this.world.getBlock(d.x, d.y, d.z)].hard || 1));
    else if (this.bow.drawing) hud.dig(this.bow.power);
    else hud.dig(0);
    if (this.ui.visible && p.changed) this.ui.draw();
  }
}
