import * as THREE from 'three';
import { CFG, WEAPONS, ITEMS, KEY_COLORS, DIFFS, DIFF_DEFAULT, floorScale } from './config.js';
import { generate } from './gen.js';
import { Level } from './level.js';
import { BoxBatch } from '../../engine/js/batch.js';
import { Shots } from './shots.js';
import { Npcs } from './npc.js';
import { Arsenal } from './arsenal.js';
import { itemModel, drawItem } from './models.js';

// Игра: этажи один за другим. Собирает этаж по карте генератора, ведёт здоровье, броню и ключи игрока,
// подбирает вещи, открывает двери и переводит на следующий этаж, когда игрок вошёл в лифт.
//
// Состояния (state): idle — заставка или меню (этаж построен, враги стоят), play — идёт игра,
// lift — затемнение между этажами, dead — игрок погиб.
// hooks: place(x, z, yaw) — поставить игрока; over(stats) — конец игры; pulse(which, strength, ms).

const CS = CFG.cell;
const hexCss = (c) => `#${c.toString(16).padStart(6, '0')}`;
const _v = new THREE.Vector3();

export class Game {
  constructor({ scene, camera, rig, fx, sfx, hud, hooks }) {
    this.scene = scene;
    this.fx = fx;
    this.sfx = sfx;
    this.hud = hud;
    this.hooks = hooks;

    scene.add(new THREE.HemisphereLight(0xdfe6f0, 0x4a4640, 1.5));
    const key = new THREE.DirectionalLight(0xfff2dd, 1.3);
    key.position.set(0.4, 1, 0.6);
    scene.add(key);
    scene.fog = new THREE.Fog(0x0a0c10, CFG.fogNear, CFG.fogFar);

    this.level = new Level(scene);
    this.lit = new BoxBatch(scene, 3600);
    this.glow = new BoxBatch(scene, 600, { glow: true });
    this.shots = new Shots({ scene, level: this.level, fx, sfx });
    this.npcs = new Npcs({ level: this.level, shots: this.shots, fx, sfx });
    this.player = { head: new THREE.Vector3(0, 1.6, 0), vel: new THREE.Vector3(), yaw: 0, alive: false, lastX: 0, lastZ: 0 };
    this.shots.npcs = this.npcs;
    this.shots.player = this.player;
    this.npcs.player = this.player;
    const hurt = (dmg, x, z, kind) => this.hurt(dmg, x, z, kind);
    this.shots.hitPlayer = hurt;
    this.npcs.hitPlayer = hurt;
    this.npcs.onKill = () => { this.kills++; this.runKills++; };
    this.npcs.onDrop = (type, x, z) => this.drop(type, x, z, true);
    this.level.onBarrel = (b) => this.shots.explode(b.x, 0.5, b.z, 4.2, 95, 'barrel', 0.12);
    this.arsenal = new Arsenal({
      scene, rig, camera, level: this.level, npcs: this.npcs, shots: this.shots, fx, sfx,
      noise: (k) => this.npcs.noise(k),
      msg: (text, color, time) => hud.msg(text, color, time),
      pulse: (which, s, ms) => hooks.pulse(which, s, ms),
    });

    this.state = 'idle';
    this.diff = DIFFS.find((d) => d.id === DIFF_DEFAULT);
    this.floor = 1;
    this.seed = 1;
    this.hp = CFG.maxHp;
    this.armor = 0;
    this.keys = new Set();
    this.kills = this.total = this.runKills = 0;
    this.time = 0;
    this.items = [];
    this.liftT = 0;
    this.now = 0;
    this.doorCtx = {
      x: 0, z: 0, keys: this.keys, npcs: this.npcs.list, now: 0,
      event: (type, d) => this.doorEvent(type, d),
    };
  }

  get playing() { return this.state === 'play' || this.state === 'lift'; }

  // Образцы для app.warmup(): материалы, которых нет в сцене в первый кадр.
  samples() {
    return [...this.shots.samples(), ...this.arsenal.samples()];
  }

  // Этаж для заставки и меню: построен, враги стоят, игра не идёт.
  idle() {
    this.state = 'idle';
    this.player.alive = false;
    this.floor = 1;
    this.seed = (Math.random() * 1e9) | 0;
    this.hp = CFG.maxHp;
    this.armor = 0;
    this.runKills = 0;
    this.arsenal.reset();
    this.build();
  }

  // Новая игра с первого этажа.
  start(diff) {
    if (diff) this.diff = diff;
    this.idle();
    this.state = 'play';
    this.player.alive = true;
    this.time = 0;
    this.hud.msg(`FLOOR 1 · ${this.level.theme.name.toUpperCase()}`, '#ffd27a', 3);
  }

  build() {
    const map = generate(this.seed + this.floor * 977, this.floor, this.diff);
    this.level.build(map);
    this.scene.fog.color.setHex(this.level.theme.fog);
    this.scene.background.setHex(this.level.theme.fog);
    this.npcs.reset(map.mobs, floorScale(this.floor), this.diff);
    this.doorCtx.npcs = this.npcs.list;
    this.shots.clear();
    this.keys.clear();
    this.kills = 0;
    this.total = map.mobs.length;
    this.items.length = 0;
    for (const it of map.items) this.drop(it.type, it.x * CS, it.y * CS, false);
    for (const k of map.keys) this.items.push({ type: 'key:' + k.color, x: (k.x + 0.5) * CS, z: (k.y + 0.5) * CS, model: itemModel('key:' + k.color), t: 0, rounds: 0 });
    const s = map.start;
    this.player.head.set(s.x * CS, 1.6, s.y * CS);
    this.hooks.place(s.x * CS, s.y * CS, s.yaw);
    this.level.flow(s.x * CS, s.y * CS, true);
    this.level.enter(s.x * CS, s.y * CS);
  }

  // Вещь на полу. fromEnemy — выпала из врага: оружие с неполным магазином, лежит чуть в стороне от тела.
  drop(type, x, z, fromEnemy) {
    let rounds = 0;
    if (type.startsWith('w:')) {
      const w = WEAPONS[type.slice(2)];
      rounds = fromEnemy ? Math.ceil(w.mag * (0.4 + Math.random() * 0.6))
        : w.mag * (w.mags[0] + Math.floor(Math.random() * (w.mags[1] - w.mags[0] + 1)));
    }
    if (fromEnemy) {
      x += (Math.random() - 0.5) * 0.7;
      z += (Math.random() - 0.5) * 0.7;
    }
    this.items.push({ type, x, z, model: itemModel(type), t: Math.random() * 6, rounds });
  }

  // Подобрать вещь. Возвращает false, если она сейчас не нужна (здоровье и броня полны).
  take(it) {
    const { hud, sfx, arsenal } = this;
    if (it.type.startsWith('w:')) {
      const id = it.type.slice(2), had = arsenal.guns[id].have;
      arsenal.give(id, it.rounds);
      hud.msg(had ? `${WEAPONS[id].name}: +${it.rounds} rounds` : `${WEAPONS[id].name} · ${it.rounds} rounds`, '#ffd27a');
      sfx.weapon();
      return true;
    }
    if (it.type.startsWith('key:')) {
      const c = it.type.slice(4);
      this.keys.add(c);
      hud.msg(`${c.toUpperCase()} KEY`, hexCss(KEY_COLORS[c]), 3.2);
      sfx.key();
      return true;
    }
    const spec = ITEMS[it.type];
    if (spec.heal) {
      if (this.hp >= CFG.maxHp) return false;
      this.hp = Math.min(CFG.maxHp, this.hp + spec.heal);
      hud.msg(spec.name, '#7dffa0');
      sfx.heal();
    } else if (spec.armor) {
      if (this.armor >= CFG.maxArmor) return false;
      this.armor = Math.min(CFG.maxArmor, this.armor + spec.armor);
      hud.msg(spec.name, '#8ab8ff');
      sfx.armor();
    } else {
      arsenal.ammo('pistol', spec.ammo);
      hud.msg(`+${spec.ammo} pistol rounds`, '#ffd27a');
      sfx.pickup();
    }
    return true;
  }

  // Урон игроку из точки (x, z). Броня, пока есть, берёт на себя часть.
  hurt(dmg, x, z, kind) {
    if (this.state !== 'play') return;
    dmg *= this.diff.dmg;
    const a = Math.min(this.armor, dmg * CFG.armorAbsorb);
    this.armor -= a;
    this.hp -= dmg - a;
    this.fx.flash(0xff1a1a, Math.min(0.75, 0.25 + dmg / 40));
    if (a > 0) this.sfx.armorHit();
    this.sfx.hurt();
    this.hooks.pulse('gun', Math.min(1, 0.4 + dmg / 30), 90);
    this.hooks.pulse('free', Math.min(1, 0.4 + dmg / 30), 90);
    if (this.hp <= 0) {
      this.hp = 0;
      this.state = 'dead';
      this.player.alive = false;
      this.arsenal.trigger(false);
      this.arsenal.dropHeld(true);
      this.sfx.dead();
      this.fx.flash(0x8a0000, 0.9);
      this.hooks.over({ floor: this.floor, kills: this.runKills, time: this.time, by: kind });
    }
  }

  doorEvent(type, d) {
    const h = this.player.head, dist = Math.hypot(d.wx - h.x, d.wz - h.z);
    if (type === 'open') this.sfx.door(dist, false);
    else if (type === 'close') this.sfx.door(dist, true);
    else if (type === 'unlock') {
      this.sfx.unlocked();
      this.hud.msg(`${d.key.toUpperCase()} KEY USED`, hexCss(KEY_COLORS[d.key]));
    } else if (this.state === 'play') {
      this.sfx.locked();
      this.hud.msg(`YOU NEED THE ${d.key.toUpperCase()} KEY`, hexCss(KEY_COLORS[d.key]));
    }
  }

  // Каждый кадр. Голова игрока (player.head, yaw) уже выставлена; reach — мировые позиции рук в шлеме
  // (ими тоже можно подбирать вещи).
  update(dt, reach = null) {
    const { level, npcs, shots, arsenal, player, hud } = this;
    const h = player.head;
    this.now += dt;

    if (this.state === 'lift') {
      // затемнение: этаж меняется, пока ничего не видно
      this.liftT -= dt;
      if (this.liftT <= 0) {
        this.floor++;
        this.build();
        this.state = 'play';
        this.fx.flash(0x000000, 1);
        hud.msg(`FLOOR ${this.floor} · ${level.theme.name.toUpperCase()}`, '#ffd27a', 3);
      }
    }

    const play = this.state === 'play';
    if (play) {
      this.time += dt;
      player.lastX = h.x;
      player.lastZ = h.z;
      level.enter(h.x, h.z);
      level.flow(h.x, h.z);
      const c = this.doorCtx;
      c.x = h.x; c.z = h.z; c.now = this.now;
      level.update(dt, c);
    }
    if (this.state !== 'dead') npcs.update(dt, player);
    arsenal.update(dt, h, play);
    if (this.state !== 'dead') shots.update(dt);

    if (play) {
      // вещи: ногами или рукой
      const R2 = CFG.pickupRadius * CFG.pickupRadius;
      for (let i = this.items.length - 1; i >= 0; i--) {
        const it = this.items[i], dx = it.x - h.x, dz = it.z - h.z;
        let near = dx * dx + dz * dz < R2;
        if (!near && reach) {
          for (const r of reach) if (Math.hypot(r.x - it.x, r.y - it.model.y, r.z - it.z) < 0.3) near = true;
        }
        if (near && this.take(it)) {
          _v.set(it.x, it.model.y, it.z);
          this.fx.burst(_v, 0xffe9a0, 6, 1.6, 0.4);
          this.items.splice(i, 1);
        }
      }
      // лифт
      const map = level.map;
      if (Math.floor(h.x / CS) === map.exit.x && Math.floor(h.z / CS) === map.exit.y) {
        this.state = 'lift';
        this.liftT = 0.3;
        this.fx.flash(0x000000, 1.4);
        this.sfx.floorDone();
        arsenal.trigger(false);
        const s = Math.floor(this.time);
        hud.msg(`FLOOR ${this.floor} CLEARED · ${this.kills}/${this.total} KILLS · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, '#7dffa0', 4);
      }
    }

    hud.vitals({ hp: this.hp, armor: this.armor, keys: [...this.keys], floor: this.floor, kills: this.kills, total: this.total });
    hud.ammo(arsenal.info());
    hud.update(dt);

    // ---- всё подвижное — в две пачки коробок
    const { lit, glow } = this;
    lit.begin();
    glow.begin();
    level.draw(lit, glow);
    npcs.draw(lit, glow, h);
    for (const it of this.items) {
      if (Math.abs(it.x - h.x) > 46 || Math.abs(it.z - h.z) > 46 || !level.los(h.x, h.z, it.x, it.z)) continue;
      it.t += dt;
      drawItem(lit, glow, it.model, it.x, it.z, it.t * 1.3, Math.sin(it.t * 2.2) * 0.04, 0.7 + level.lumAt(it.x, it.z) * 0.5);
    }
    shots.draw(lit, glow);
    arsenal.draw(lit, dt, glow);
    lit.end();
    glow.end();
  }
}
