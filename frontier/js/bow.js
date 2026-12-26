import * as THREE from 'three';
import { compile } from '../../engine/js/batch.js';
import { clamp } from '../../engine/js/util.js';
import { ITEMS, BOWS, ARROWS } from './items.js';
import { UNLOADED } from './blocks.js';
import { GRADES, gstat, mod, wear } from './quality.js';
import { perk } from './perks.js';
import { overShoulder } from './guns.js';
import { Hand, POSE, gripAt } from './hands.js';

// Лук: тихое оружие. Выстрела не слышат ни машины, ни пояс (кроме разрывной стрелы), а машина, которая игрока
// ещё не заметила, получает в полтора раза больше.
//
// В шлеме лук держит главная рука, стрелу — вторая. Каждую стрелу достают из-за плеча (рука за плечо и сжать
// курок или хват, как магазин у оружия), не отпуская подносят к тетиве — стрела встаёт на неё, — оттягивают
// руку назад и отпускают. Стрела летит по линии двух рук; сила — по длине натяжения. Отпустили, почти не
// натянув, — стрела остаётся на тетиве, её можно взять снова. На экране: кнопку зажать — лук натягивается,
// отпустить — выстрел; правая кнопка отменяет.
//
// Стрела — настоящий снаряд: летит по дуге, втыкается в блоки (её можно подобрать, пройдя рядом) и ломается
// о машину. Вид стрел листает кнопка второй руки (Y, на экране Q); он запоминается за луком (bow.a).
//
// Всё рисуется коробками в общие пачки. Лук смотрит вдоль −Z, плечи — вдоль Y, рука держит его в начале координат.

export const BCFG = {
  gravity: 9,            // стрела падает медленнее гранаты, м/с²
  rest: 0.07,            // тетива в покое — на столько позади рукояти
  pull: 0.5,             // полное натяжение в шлеме, м
  maxPull: 0.62,
  nock: 0.17,            // стрела в руке ближе этого к тетиве — встаёт на неё
  grab: 0.17,            // на таком расстоянии от тетивы рука берёт её (со стрелой на ней)
  minPower: 0.15,        // слабее этого лук не стреляет: стрела остаётся на тетиве
  ambush: 1.5,           // урон по машине, которая не заметила игрока
  life: 7,               // секунд полёта
  stuck: 300,            // столько секунд воткнувшаяся стрела ждёт, что её подберут
  stuckMax: 40,
  pick: 1.7,             // на таком расстоянии воткнувшаяся стрела подбирается сама
  len: 0.72,             // длина стрелы
  look: 4,               // на столько метров дальше шага кадра стрела ищет, во что попадёт
  desk: [0.34, -0.14, -0.8],   // где лук на экране
  deskPull: 0.3,         // и на сколько там оттягивается тетива
};

const TILT = new THREE.Matrix4().makeRotationX(-50 * Math.PI / 180);      // как инструмент: плечи лука — вдоль рукояти
const DESK_TILT = new THREE.Matrix4().makeRotationZ(-0.45);
const TIP_Y = 0.56, TIP_Z = 0.075;
const STRING = 0xe8e2cc, SHAFT = 0xc8a878;

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _gp = new THREE.Vector3(), _sp = new THREE.Vector3();
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0), _side = new THREE.Vector3(1, 0, 0);
const _ray = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, t: 0, id: 0 };

// Коробки лука: рукоять, по три колена на плечо, у блочного — ролики.
const shapes = new Map();
export function bowShape(id) {
  let s = shapes.get(id);
  if (s) return s;
  const b = BOWS[id], grip = b.cams ? 0x17191e : 0x4a3220, list = [[0, 0, -0.02, 0.032, 0.2, 0.042, grip]];
  for (const q of [1, -1]) {
    list.push([0, q * 0.17, -0.028, 0.024, 0.16, 0.024, b.limb], [0, q * 0.31, -0.008, 0.021, 0.15, 0.022, b.limb], [0, q * 0.44, 0.03, 0.018, 0.15, 0.02, b.limb],
      [0, q * 0.53, 0.062, 0.016, 0.07, 0.018, b.color]);
    if (b.cams) list.push([0, q * 0.55, 0.066, 0.012, 0.08, 0.08, 0x8d939e]);
  }
  s = compile(list);
  shapes.set(id, s);
  return s;
}
// Коробки стрелы: хвост в начале координат, наконечник — на −Z.
const arrowShapes = new Map();
export function arrowShape(id) {
  let s = arrowShapes.get(id);
  if (s) return s;
  const it = ITEMS[id], L = BCFG.len;
  s = compile([[0, 0, -L / 2, 0.009, 0.009, L, SHAFT], [0, 0, -L - 0.02, it.id === 'arrow_blast' ? 0.03 : 0.02, it.id === 'arrow_blast' ? 0.03 : 0.02, 0.055, it.head],
    [0, 0, -0.06, 0.034, 0.004, 0.08, it.color], [0, 0, -0.06, 0.004, 0.034, 0.08, it.color]]);
  arrowShapes.set(id, s);
  return s;
}

export class Bow {
  // game: { world, mobs, fx, sfx, hud, player, camera, body, hooks: { pulse(hand, k, ms) } }
  constructor(game) {
    this.game = game;
    this.base = new THREE.Matrix4();          // где рука с луком
    this.G = new THREE.Matrix4();             // где лук: при натяжении он ложится на линию двух рук
    this.bow = null;                          // вещь-лук в руке
    this.vr = false;
    this.fh = { state: 'none', was: false, zone: false, id: null };      // вторая рука: none | arrow | draw
    this.heldM = new THREE.Matrix4();
    this.heldP = new THREE.Vector3();         // кисть второй руки (там рисуется взятая стрела)
    this.flying = [];                         // стрелы в полёте
    this.stuck = [];                          // воткнувшиеся стрелы
    this.told = false;
    this.zoneTick = 0;
    this.bh = 'main'; this.ah = 'off';       // какая рука держит лук и какая — стрелу (player.bowSwap меняет их местами)
    this.reset();
  }

  reset() {
    this.nocked = null;                       // id стрелы на тетиве
    this.pull = 0;                            // на сколько оттянута тетива, м
    this.power = 0;                           // сила выстрела 0…1
    this.drawT = 0;                           // сколько секунд лук натягивают (экран)
    this.cancel = false;
    this.twangT = 0;
    this.tick = 0;
    this.fh.state = 'none'; this.fh.was = false; this.fh.id = null;
  }

  // Мир начат заново: ни летящих, ни воткнувшихся стрел.
  clear() { this.flying.length = 0; this.stuck.length = 0; this.bow = null; this.reset(); }

  get def() { return this.bow ? BOWS[this.bow.id] : null; }

  hold(bow) {
    if (bow === this.bow) return;
    this.bow = bow;
    this.reset();
  }

  // Табло оружия: стрел выбранного вида, что это за вид и что делать дальше.
  info() {
    const b = this.bow, p = this.game.player;
    if (!b) return null;
    const id = this.nocked || this.fh.id || p.arrowFor(b), n = id ? p.count(id) : 0, st = this.fh.state;
    let hint = '';
    if (!id) hint = 'NO ARROWS';
    else if (this.power > 0.02) hint = `DRAW ${'▮'.repeat(Math.round(this.power * 4))}${'▯'.repeat(4 - Math.round(this.power * 4))}`;
    else if (!this.vr) hint = 'HOLD TO DRAW · Q: ARROWS';
    else if (st === 'arrow') hint = 'BRING IT TO THE STRING';
    else if (st === 'draw') hint = 'PULL BACK AND LET GO';
    else if (this.nocked) hint = 'TAKE THE STRING AND PULL';
    else hint = 'ARROW: OVER SHOULDER';
    return { name: this.def.name, grade: b.g, ready: n, mags: 0, rounds: p.arrows(), sub: id ? ITEMS[id].name : 'arrows', hint, foul: 0, ammo: id };
  }

  // Полное натяжение в шлеме, м, и время натяжения на экране, с («быстрый» лук — короче).
  fullPull() { return BCFG.pull * mod(this.bow, 'draw'); }
  drawTime() { return this.def.draw * mod(this.bow, 'draw'); }

  // ------------------------------------------------------------------ вторая рука (шлем)

  // Лук переходит в другую руку и остаётся в ней: выбор хранится у игрока (сумка, кнопка BOW HAND).
  swapHands() {
    const game = this.game, p = game.player, fh = this.fh;
    p.bowSwap = !p.bowSwap;
    p.changed = true;
    this.nocked = null; this.pull = 0; this.power = 0;
    fh.state = 'none'; fh.id = null; fh.was = true; fh.zone = false;      // зажатая кнопка новой «руки со стрелой» ничего не берёт
    game.sfx.equip();
    game.hooks.pulse('main', 0.6, 40); game.hooks.pulse('off', 0.6, 40);
  }

  // pos — кисть руки со стрелой, down — зажат её курок или хват, head — голова, yaw — курс взгляда.
  hand(pos, down, head, yaw) {
    const fh = this.fh, p = this.game.player, hooks = this.game.hooks, sfx = this.game.sfx, b = this.bow;
    const edge = down && !fh.was;
    fh.was = down;
    this.heldP.copy(pos);
    _gp.setFromMatrixPosition(this.base);
    _sp.set(0, 0, BCFG.rest).applyMatrix4(this.G);          // тетива в покое
    const zone = overShoulder(pos, head, yaw), want = !this.nocked && fh.state === 'none' && p.arrows() > 0;
    if (zone !== fh.zone) { fh.zone = zone; if (zone && want) hooks.pulse(this.ah, 0.25, 20); }
    // рука за плечом: контроллер тикает, пока стрела не взята
    if (want && zone && (this.zoneTick -= 1) <= 0) { this.zoneTick = 22; hooks.pulse(this.ah, 0.35, 18); }

    if (edge && fh.state === 'none') {
      if (this.nocked && pos.distanceTo(_sp) < BCFG.grab) { fh.state = 'draw'; hooks.pulse(this.ah, 0.5, 30); sfx.grip(); }
      else if (zone && !this.nocked) {
        const id = p.arrowFor(b);
        if (id) { fh.state = 'arrow'; fh.id = id; sfx.grabMag(); hooks.pulse(this.ah, 0.6, 40); }
        else { this.game.hud.msg('No arrows in the bag', '#ff8a70'); sfx.dryFire(); }
      }
    }
    if (fh.state === 'arrow') {
      if (!down) { fh.state = 'none'; fh.id = null; }            // отпустили — стрела вернулась за спину
      else if (pos.distanceTo(_sp) < BCFG.nock) {
        this.nocked = fh.id;
        fh.state = 'draw'; fh.id = null;
        sfx.magIn();
        hooks.pulse(this.ah, 0.7, 40); hooks.pulse(this.bh, 0.4, 30);
      }
    }
    if (fh.state === 'draw') {
      const pull = clamp(pos.distanceTo(_gp) - BCFG.rest, 0, BCFG.maxPull);
      // тетива «щёлкает» в руке, пока её тянут
      if (Math.floor(pull / 0.06) !== Math.floor(this.pull / 0.06)) { hooks.pulse(this.ah, 0.25 + 0.5 * this.power, 14); if (pull > this.pull) sfx.creak?.(); }
      this.pull = pull;
      const was = this.power;
      this.power = clamp(pull / this.fullPull(), 0, 1);
      if (this.power >= 1 && was < 1) hooks.pulse(this.bh, 0.6, 40);
      if (!down) {
        fh.state = 'none';
        if (this.power >= BCFG.minPower) {
          _d.copy(_gp).sub(pos).normalize();
          _o.copy(pos);
          this.fire(_o, _d, this.power);
        }
        this.pull = 0; this.power = 0;
      }
    }
  }

  // Матрица лука: рука; пока тетиву тянут — нос на линии двух рук, а плечи как держит их кисть.
  place(off) {
    if (this.vr && this.fh.state === 'draw' && off) {
      _gp.setFromMatrixPosition(this.base);
      _z.copy(off).sub(_gp);
      const len = _z.length();
      if (len > 0.04) {
        _z.divideScalar(len);
        _y.setFromMatrixColumn(this.base, 1);
        _x.crossVectors(_y, _z);
        if (_x.lengthSq() < 1e-4) _x.setFromMatrixColumn(this.base, 0);
        _x.normalize();
        _y.crossVectors(_z, _x);
        this.G.makeBasis(_x, _y, _z).setPosition(_gp);
        return;
      }
    }
    this.G.copy(this.base);
  }

  // ------------------------------------------------------------------ выстрел

  // Стрела с тетивы — в полёт: из o вдоль d, power — сила 0…1.
  fire(o, d, power) {
    const game = this.game, p = game.player, b = this.bow, def = this.def, id = this.nocked;
    this.nocked = null;
    if (!id || p.count(id) < 1) return;
    p.remove(id, 1);
    const A = ARROWS[id];
    const speed = def.speed * mod(b, 'fly') * (0.3 + 0.7 * power);
    const dmg = A.dmg * def.dmg * gstat(b) * mod(b, 'shot') * (0.25 + 0.75 * power) * (1 + perk(p, 'draw'));
    this.launch(id, o, d, speed, dmg, false);
    // «двойная тетива»: иногда летят две стрелы, вторая — даром
    if (Math.random() < mod(b, 'double') + perk(p, 'twin')) {
      _v.set(d.x + (Math.random() - 0.5) * 0.05, d.y + (Math.random() - 0.5) * 0.05, d.z + (Math.random() - 0.5) * 0.05).normalize();
      this.launch(id, o, _v, speed, dmg, true);
    }
    game.sfx.twang(power);
    game.hooks.pulse(this.bh, 0.5 + 0.4 * power, 50);
    game.hooks.pulse(this.ah, 0.3, 25);
    this.twangT = 0.25;
    p.stats.shots++;
    if (wear(b, game.rustK || 1)) game.hud.msg(`${def.name} is worn out — repair it at an anvil`, '#ff9a7a', 4);
    p.changed = true;
  }

  launch(id, o, d, speed, dmg, free) {
    const A = ARROWS[id], b = this.bow, pl = this.game.player;
    this.flying.push({
      id, x: o.x, y: o.y, z: o.z, vx: d.x * speed, vy: d.y * speed, vz: d.z * speed, dmg, pen: A.pen, t: BCFG.life, free, skip: null,
      pierce: mod(b, 'pierce'), short: mod(b, 'short'), ambush: BCFG.ambush * mod(b, 'ambush') * (1 + perk(pl, 'stalk')), keep: mod(b, 'keep') + perk(pl, 'fletch'),
    });
  }

  // Полёт стрел и подбор воткнувшихся. Идёт каждый кадр, с луком в руке или без.
  step(dt) {
    const game = this.game, w = game.world, mobs = game.mobs, fl = this.flying;
    for (let i = fl.length - 1; i >= 0; i--) {
      const a = fl[i], A = ARROWS[a.id];
      a.t -= dt;
      a.vy -= BCFG.gravity * dt;
      const sp = Math.hypot(a.vx, a.vy, a.vz) || 1e-6, len = sp * dt, dx = a.vx / sp, dy = a.vy / sp, dz = a.vz / sp;
      // Луч длиннее шага кадра: точные коробки машины (модули, оптика, ячейка) лежат в глубине её габарита, и
      // отрезок в один кадр до них не доставал — попадание засчитывалось в корпус. Попала стрела в этом кадре,
      // если то, что луч встретил первым, ближе шага.
      const ext = len + BCFG.look;
      const wallT = w.raycast(a.x, a.y, a.z, dx, dy, dz, ext, 'solid', _ray).hit ? _ray.t : Infinity, wall = wallT <= len;
      const seen = mobs.hitRay(a.x, a.y, a.z, dx, dy, dz, Math.min(ext, wallT), a.skip), hit = seen && seen.t <= len ? seen : null;
      if (hit) {
        a.x += dx * hit.t; a.y += dy * hit.t; a.z += dz * hit.t;
        if (A.blast) { this.burst(a, A); fl.splice(i, 1); continue; }
        const m = hit.m, k = m.aggro ? 1 : a.ambush;
        const ok = mobs.damage(m, a.dmg * k, dx, dz, 2, { pen: a.pen, weak: hit.weak, mod: hit.mod, fast: true });
        game.sfx.arrowHit();
        if (ok && k > 1 && !m.dead) game.hud.msg('Ambush', '#9fd8ff', 1);
        if (ok && Math.random() < a.short) mobs.short(m, 1);
        if (ok && perk(game.player, 'tag') > 0) m.markT = 5;
        if (a.pierce > 0) { a.pierce = 0; a.skip = m; a.dmg *= 0.5; continue; }      // «навылет»: летит дальше вполсилы
        if (!a.free && Math.random() < a.keep) game.give(a.id, 1);                   // «возвратная» стрела — снова в сумке
        fl.splice(i, 1);
      } else if (wall) {
        const t = Math.max(0, wallT - 0.03);
        a.x += dx * t; a.y += dy * t; a.z += dz * t;
        fl.splice(i, 1);
        if (A.blast) { this.burst(a, A); continue; }
        _v.set(a.x, a.y, a.z);
        game.fx.burst(_v, 0xa8a8a0, 3, 2, 0.4);
        if (Math.hypot(a.x - game.body.x, a.z - game.body.z) < 30) game.sfx.arrowHit();
        if (!a.free) {
          this.stuck.push({ id: a.id, x: a.x, y: a.y, z: a.z, dx, dy, dz, t: BCFG.stuck });
          if (this.stuck.length > BCFG.stuckMax) this.stuck.shift();
        }
      } else {
        a.x += a.vx * dt; a.y += a.vy * dt; a.z += a.vz * dt;
        if (a.t <= 0 || w.getBlock(Math.floor(a.x), Math.floor(a.y), Math.floor(a.z)) === UNLOADED) fl.splice(i, 1);
      }
    }
    // воткнувшиеся стрелы: подобрать, проходя мимо
    const b = game.body, st = this.stuck;
    for (let i = st.length - 1; i >= 0; i--) {
      const s = st[i];
      s.t -= dt;
      const near = game.state === 'play' && Math.abs(s.x - b.x) < BCFG.pick && Math.abs(s.z - b.z) < BCFG.pick && s.y > b.y - 1 && s.y < b.y + 2.6;
      if (near) game.give(s.id, 1);
      if (near || s.t <= 0) st.splice(i, 1);
    }
  }

  // Разрывная стрела: взрыв там, куда попала. Его слышат все.
  burst(a, A) {
    const game = this.game;
    game.explode(a.x, a.y + 0.05, a.z, { boom: A.boom, blast: A.blast, dmg: a.dmg, pen: a.pen, mobs: true, from: null });
    game.mobs.alert(a.x, a.y, a.z, 60);
    game.shotNoise(1.2);
  }

  // ------------------------------------------------------------------ кадр

  // ctl — ввод (см. main.js); active — игрок жив и меню закрыто.
  update(dt, ctl, active) {
    const b = this.bow;
    if (!b) return;
    const game = this.game, p = game.player, vr = this.vr = ctl.vr;
    if (!this.told && active) {
      this.told = true;
      game.hud.msg(vr ? 'Bow: take an arrow from over your shoulder (squeeze there), bring it to the string, pull back and let go. Which hand holds the bow: Bag tab, BOW HAND' : 'Bow: hold the button to draw, release to shoot. The right button cancels; Q picks the arrows', '#7dffa0', 8);
    }
    if (this.twangT > 0) this.twangT -= dt;
    if (vr) {
      // какая рука держит лук: главная или, если игрок так выбрал, вторая
      const swap = !!p.bowSwap, bh = swap ? ctl.off : ctl.main, ah = swap ? ctl.main : ctl.off;
      this.bh = swap ? 'off' : 'main'; this.ah = swap ? 'main' : 'off';
      this.base.copy(bh.m).multiply(TILT);
      this.place(ah.pos);
      if (ah.on && active) { this.hand(ah.pos, ah.use || ah.alt, ctl.head, ctl.yaw || 0); this.place(ah.pos); }
      else if (this.fh.state !== 'none') { this.fh.state = 'none'; this.fh.id = null; this.pull = 0; this.power = 0; }
      return;
    }
    // экран: лук у правого края, тетиву тянет зажатая кнопка
    this.bh = 'main'; this.ah = 'off';
    _m.makeTranslation(BCFG.desk[0], BCFG.desk[1], BCFG.desk[2]);
    this.base.copy(game.camera.matrixWorld).multiply(_m).multiply(DESK_TILT);
    this.G.copy(this.base);
    const use = active && ctl.main.use;
    if (!use) this.cancel = false;
    if (active && ctl.main.altDown && this.drawT > 0) { this.cancel = true; this.drawT = 0; this.nocked = null; }      // правая кнопка — передумал
    if (use && !this.cancel) {
      if (!this.nocked) {
        this.nocked = p.arrowFor(b);
        if (!this.nocked) { if (ctl.main.useDown) { game.hud.msg('No arrows in the bag', '#ff8a70'); game.sfx.dryFire(); } this.cancel = true; }
        else game.sfx.grabMag();
      }
      if (this.nocked) {
        const was = this.power;
        this.drawT += dt;
        this.power = clamp(this.drawT / this.drawTime(), 0, 1);
        if (was < 1 && this.power >= 1) game.sfx.grip();
      }
    } else if (this.drawT > 0) {
      if (this.power >= BCFG.minPower && !this.cancel) {
        const cam = game.camera;
        _d.set(0, 0, -1).transformDirection(cam.matrixWorld);
        _o.setFromMatrixPosition(cam.matrixWorld).addScaledVector(_d, 0.4);
        _o.y -= 0.06;
        this.fire(_o, _d, this.power);
      }
      this.nocked = null;
      this.drawT = 0;
    }
    if (!(use && this.nocked)) this.power = 0;
    this.pull = this.power * BCFG.deskPull;
  }

  // Рисует лук, тетиву, стрелу на ней и в руке, дугу полёта. k — освещённость.
  draw(lit, glow, k, active) {
    const b = this.bow;
    if (!b) return;
    const G = this.G, e = G.elements;
    lit.boxes(e, bowShape(b.id), k);
    lit.box(e, 0, 0, -0.044, 0.036, 0.05, 0.012, GRADES[b.g].hex, Math.max(k, 0.5));
    // кисть на рукояти лука
    {
      const ps = this.vr && this.game.bowSide() === 'left' ? 1 : -1;
      _m2.copy(G).multiply(_m.makeTranslation(0, 0, -0.02));
      (this.gripHand ||= new Hand()).draw(lit, gripAt(_m, _m2, ps, 0.018), ps, POSE.fist, k, this.vr ? 0.07 : 0.34);
    }
    // тетива: два отрезка от концов плеч к точке, за которую её держат (после выстрела она дрожит)
    const nz = BCFG.rest + this.pull + (this.twangT > 0 ? Math.sin(this.twangT * 90) * 0.012 * (this.twangT / 0.25) : 0);
    for (const q of [1, -1]) {
      const dy = TIP_Y * q, dz = TIP_Z - nz, len = Math.hypot(dy, dz);
      _m.makeRotationX(Math.atan2(dz, dy)).setPosition(0, dy / 2, (TIP_Z + nz) / 2);
      _m2.copy(G).multiply(_m);
      lit.box(_m2.elements, 0, 0, 0, 0.005, len, 0.005, STRING, Math.max(k, 0.35));
    }
    // стрела на тетиве
    if (this.nocked) {
      _m.makeTranslation(0.012, 0, nz);
      _m2.copy(G).multiply(_m);
      lit.boxes(_m2.elements, arrowShape(this.nocked), k);
    }
    // стрела во второй руке: повёрнута как лук — её остаётся поднести к тетиве; тетива ждёт её и светится
    if (this.fh.state === 'arrow') {
      this.heldM.copy(G).setPosition(this.heldP);
      lit.boxes(this.heldM.elements, arrowShape(this.fh.id), k);
      const t = performance.now() / 1000;
      glow.put(e, 0, 0, BCFG.rest, 0.03, 0.03, 0.03, 0.25, 1, 0.69, 0.5 + 0.3 * Math.sin(t * 8));
    } else if (this.vr && active && this.nocked && this.fh.state === 'none') {
      const t = performance.now() / 1000;
      glow.put(e, 0, 0, BCFG.rest, 0.025, 0.025, 0.025, 1, 0.82, 0.3, 0.5 + 0.3 * Math.sin(t * 6));
    }
    // дуга полёта, пока лук натянут
    if (active && this.nocked && this.power >= BCFG.minPower) {
      if (this.vr) { _d.set(0, 0, -1).transformDirection(G); _o.set(0, 0, nz).applyMatrix4(G); }
      else { const cam = this.game.camera; _d.set(0, 0, -1).transformDirection(cam.matrixWorld); _o.setFromMatrixPosition(cam.matrixWorld).addScaledVector(_d, 0.4); _o.y -= 0.06; }
      const sp = this.def.speed * mod(b, 'fly') * (0.3 + 0.7 * this.power);
      for (let i = 2; i <= 9; i++) {
        const t = i * 0.07, s = 0.012 + i * 0.004;
        _m.makeTranslation(_o.x + _d.x * sp * t, _o.y + _d.y * sp * t - 0.5 * BCFG.gravity * t * t, _o.z + _d.z * sp * t);
        glow.put(_m.elements, 0, 0, 0, s, s, s, 0.6, 0.9, 1, 0.55 - i * 0.04);
      }
    }
  }

  // Летящие и воткнувшиеся стрелы.
  drawArrows(lit, light) {
    for (const a of this.flying) this.drawOne(lit, a.id, a.x, a.y, a.z, a.vx, a.vy, a.vz, light(a.x, a.y, a.z));
    for (const s of this.stuck) this.drawOne(lit, s.id, s.x, s.y, s.z, s.dx, s.dy, s.dz, light(s.x, s.y, s.z));
  }
  // Стрела с наконечником в точке (x, y, z), летящая вдоль (dx, dy, dz).
  drawOne(lit, id, x, y, z, dx, dy, dz, k) {
    const l = Math.hypot(dx, dy, dz) || 1, L = BCFG.len + 0.04;
    dx /= l; dy /= l; dz /= l;
    _v.set(x - dx * L, y - dy * L, z - dz * L);           // хвост
    _v2.set(x, y, z);
    _m.lookAt(_v, _v2, Math.abs(dy) > 0.98 ? _side : _up).setPosition(_v);
    lit.boxes(_m.elements, arrowShape(id), k);
  }
}
