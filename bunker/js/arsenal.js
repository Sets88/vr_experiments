import * as THREE from 'three';
import { CFG, WEAPONS, WEAPON_ORDER } from './config.js';
import { part, merge, clamp } from '../../engine/js/util.js';
import { compile } from '../../engine/js/batch.js';
import { itemModel } from './models.js';

// Оружие игрока: что у него есть, сколько патронов, модели в руке, стрельба и перезарядка.
//
// У каждого ствола своё состояние: magIn — вставлен ли магазин, mag — патронов в нём, chamber — патрон
// в патроннике, reserve — патроны в запасных магазинах. Выстрел возможен только с патроном в патроннике;
// после выстрела затвор сам досылает следующий из магазина. Магазин опустел — патронник пуст: нужен новый
// магазин и взвод.
//
// Перезарядка в шлеме — руками (hand): свободная рука берёт магазин в оружии и вытягивает его (или кнопка
// на руке с оружием просто сбрасывает), берёт новый из-за плеча, подносит к приёмнику — тот подсвечен
// «призраком» магазина, который раз за разом въезжает на место, — и магазин встаёт. Если патронник пуст,
// рукоятка взвода горит красным: её нужно взять и оттянуть назад. На экране всё это делает клавиша R.
//
// Двуручное оружие (two): в одной руке его при стрельбе задирает и водит (climb, sway — настоящий поворот
// ствола, пули летят туда, куда он смотрит), разброс больше. Свободная рука на цевье — и ствол ложится на
// линию двух рук, отдача почти гаснет.
//
// Дерево модели: holder (его игра сажает на контроллер или к камере) → pivot (хват двумя руками) →
// kick (отдача) → модель ствола. Ствол смотрит вдоль −Z.

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _d = new THREE.Vector3();
const _o = new THREE.Vector3(), _end = new THREE.Vector3(), _hl = new THREE.Vector3(), _up = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _e = new THREE.Euler();
const IDENT = new THREE.Matrix4().elements;

const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const ghostMat = new THREE.MeshBasicMaterial({
  color: 0x40ffb0, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
});
const redMat = new THREE.MeshBasicMaterial({
  color: 0xff2a20, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
});

function boxes(list) {
  const parts = list.map((b) => part(new THREE.BoxGeometry(b[3], b[4], b[5]), { x: b[0], y: b[1], z: b[2], rx: b[7] || 0, color: b[6] }));
  const g = merge(parts);
  for (const p of parts) p.dispose();
  return g;
}

function buildModel(id) {
  const w = WEAPONS[id];
  const group = new THREE.Group();
  group.visible = false;
  group.add(new THREE.Mesh(boxes(w.model), bodyMat));
  const m = { group, slide: null, mag: null, ghost: null, red: null, muzzle: new THREE.Object3D(), depth: 0, grabY: 0 };
  if (w.melee) return m;
  m.slide = new THREE.Mesh(boxes(w.slide), bodyMat);
  group.add(m.slide);
  const [sx, sy, sz] = w.magSize;
  const mg = new THREE.BoxGeometry(sx, sy, sz).translate(0, -sy / 2, 0);   // начало координат — верхний торец
  m.magGeo = mg;
  m.magMat = new THREE.MeshLambertMaterial({ color: w.magColor });
  m.mag = new THREE.Mesh(mg, m.magMat);
  m.mag.position.fromArray(w.magAt);
  m.mag.rotation.x = w.magTilt;
  m.ghost = new THREE.Mesh(mg, ghostMat);
  m.ghost.rotation.x = w.magTilt;
  m.ghost.scale.setScalar(1.06);
  m.ghost.visible = false;
  // магазин пистолета почти целиком в рукояти: вставляют его в её торец, а берут за донце
  m.depth = id === 'pistol' ? sy - 0.015 : 0.02;
  m.grabY = Math.max(m.depth + (sy - m.depth) / 2, m.depth + 0.04);
  const [rx, ry, rz] = w.rackBox;
  m.red = new THREE.Mesh(new THREE.BoxGeometry(rx * 1.25, ry * 1.25, rz * 1.15), redMat);
  m.red.visible = false;
  m.muzzle.position.fromArray(w.muzzle);
  group.add(m.mag, m.ghost, m.red, m.muzzle);
  m.magBox = compile([[0, -sy / 2, 0, sx, sy, sz, w.magColor]]);
  return m;
}

export class Arsenal {
  // env: scene, rig, camera, level, npcs, shots, fx, sfx;
  // hooks: noise(k), msg(text, color, time), pulse(which, strength, ms) — which: 'gun' | 'free'; changed().
  constructor(env) {
    Object.assign(this, env);
    this.mode = 'desktop';
    this.holder = new THREE.Group();
    this.pivot = new THREE.Group();
    this.kick = new THREE.Group();
    this.holder.add(this.pivot);
    this.pivot.add(this.kick);
    this.models = {};
    for (const id of WEAPON_ORDER) {
      this.models[id] = buildModel(id);
      this.kick.add(this.models[id].group);
    }
    this.flash = new THREE.Mesh(new THREE.IcosahedronGeometry(0.04, 1), new THREE.MeshBasicMaterial({
      color: 0xffe08a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
    }));
    this.flash.visible = false;
    this.flashT = 0;
    // магазин в свободной руке
    this.held = new THREE.Mesh(this.models.pistol.magGeo, this.models.pistol.magMat);
    this.held.visible = false;
    this.scene.add(this.held);
    // точка лазерного целеуказателя
    this.dot = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3030, toneMapped: false, fog: false }));
    this.dot.visible = false;
    this.scene.add(this.dot);
    this.debris = [];
    this.guns = {};
    this.guideFrom = new THREE.Vector3();
    this.guideTo = new THREE.Vector3();
    this.guideLive = 0;
    this.zoneTick = 0;
    this.fh = { state: 'none', was: false, rounds: 0, armed: true, zone: false, pulled: false, start: new THREE.Vector3(), ref: new THREE.Vector3() };
    this.reset();
  }

  // Образцы материалов для app.warmup().
  samples() {
    const g = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    return [new THREE.Mesh(g, ghostMat), new THREE.Mesh(g, redMat), new THREE.Mesh(g, this.flash.material), new THREE.Mesh(g, this.models.rifle.magMat)];
  }

  // Начало игры: нож и пистолет с одним магазином и одним запасным.
  reset() {
    for (const id of WEAPON_ORDER) this.guns[id] = { have: false, magIn: false, mag: 0, chamber: false, reserve: 0 };
    this.guns.knife.have = true;
    const p = this.guns.pistol, n = WEAPONS.pistol.mag;
    Object.assign(p, { have: true, magIn: true, mag: n - 1, chamber: true, reserve: n });
    this.cur = 'pistol';
    this.trig = false;
    this.fresh = false;       // курок нажат и ещё не отработан (одиночный огонь, сухой щелчок)
    this.cool = 0;
    this.kickV = 0;
    this.climb = 0;
    this.push = 0;
    this.toldMag = false;      // про магазин за плечом уже сказано словами (раз за игру)
    this.sway = 0;
    this.supported = false;
    this.slideOff = 0;
    this.slideLock = 0;
    this.dry = 0;
    this.reloadT = -1;
    this.reloadStage = 0;
    this.raise = 1;
    this.slash = 0;
    this.slashHit = false;
    this.insertT = 0;
    this.tipPrev = null;
    this.blink = 0;
    this.debris.length = 0;
    this.dropHeld(true);
    this.show();
  }

  get w() { return WEAPONS[this.cur]; }
  get g() { return this.guns[this.cur]; }
  get model() { return this.models[this.cur]; }

  show() {
    for (const id of WEAPON_ORDER) this.models[id].group.visible = id === this.cur;
    const m = this.model;
    if (m.muzzle) m.muzzle.add(this.flash);
    this.pivot.quaternion.identity();
    this.supported = false;
    this.changed?.();
  }

  // ------------------------------------------------------------------ запас

  // Подобрано оружие id с rounds патронами. Уже есть такое — патроны складываются.
  give(id, rounds) {
    const w = WEAPONS[id], g = this.guns[id];
    if (g.have) g.reserve += rounds;
    else {
      const first = Math.min(w.mag, rounds);
      Object.assign(g, { have: true, magIn: true, mag: Math.max(0, first - 1), chamber: first > 0, reserve: rounds - first });
      // новое оружие сразу в руку, если в ней пистолет или нож и перезарядка не идёт
      if (WEAPONS[this.cur].keep && this.fh.state === 'none' && this.reloadT < 0) this.select(id);
    }
    this.changed?.();
  }

  ammo(id, rounds) {
    this.guns[id].reserve += rounds;
    this.changed?.();
  }

  select(id) {
    if (!this.guns[id]?.have || id === this.cur) return false;
    this.dropHeld(true);
    this.reloadT = -1;
    this.cur = id;
    this.raise = 0;
    this.climb = this.sway = this.push = 0;
    this.slideOff = 0;
    this.fresh = false;
    this.show();
    this.sfx.swap();
    return true;
  }

  cycle(dir) {
    const have = WEAPON_ORDER.filter((id) => this.guns[id].have);
    const i = have.indexOf(this.cur);
    return this.select(have[(i + dir + have.length) % have.length]);
  }

  // Что показать на табло: имя, патронов наготове, в запасе и чего оружию не хватает.
  info() {
    const w = this.w, g = this.g;
    if (w.melee) return { name: w.name, melee: true, ready: 0, reserve: 0, hint: '' };
    let hint = '';
    if (!g.magIn) {
      if (this.fh.state === 'mag') hint = 'INSERT MAG';
      else if (g.reserve > 0) hint = this.mode === 'vr' ? 'MAG: OVER SHOULDER' : 'INSERT MAG';
      else hint = 'NO AMMO';
    }
    else if (!g.chamber) hint = g.mag > 0 ? 'RACK IT' : g.reserve > 0 ? 'EMPTY MAG' : 'NO AMMO';
    else if (w.two && this.mode === 'vr' && !this.supported) hint = 'ONE HAND';
    return { name: w.name, melee: false, ready: g.mag + (g.chamber ? 1 : 0), reserve: g.reserve, hint };
  }

  // ------------------------------------------------------------------ магазин и затвор

  // Сбросить магазин (кнопка на руке с оружием). Патроны из него возвращаются в запас.
  eject() {
    const g = this.g, m = this.model;
    if (this.w.melee || !g.magIn) return false;
    g.magIn = false;
    g.reserve += g.mag;
    g.mag = 0;
    m.mag.getWorldPosition(_v);
    m.mag.getWorldQuaternion(_q);
    this.spawnDebris(m.magBox, _v, _q, _v2.set(0, -0.6, 0));
    this.sfx.magOut();
    this.pulse?.('gun', 0.4, 30);
    this.changed?.();
    return true;
  }

  insert(rounds) {
    const g = this.g;
    g.magIn = true;
    g.mag = rounds;
    this.insertT = 1;
    this.sfx.magIn();
    this.pulse?.('gun', 0.7, 40);
    this.pulse?.('free', 0.7, 40);
    this.changed?.();
  }

  // Взвод: патрон из магазина — в патронник. Тот, что уже был в патроннике, вылетает и возвращается в запас.
  rack() {
    const g = this.g;
    if (g.chamber) {
      g.chamber = false;
      g.reserve++;
    }
    if (g.magIn && g.mag > 0) {
      g.mag--;
      g.chamber = true;
    }
    this.slideLock = 0;
    this.sfx.rack();
    this.pulse?.('gun', 0.8, 50);
    this.changed?.();
  }

  // Перезарядка одной клавишей (экран): магазин вон — новый — взвод, по времени из CFG.deskReload.
  reload() {
    const w = this.w, g = this.g;
    if (w.melee || this.reloadT >= 0) return false;
    const full = g.magIn && g.mag >= w.mag - 1 && g.chamber;
    if (full) return false;
    if (g.reserve <= 0 && !(g.magIn && g.mag > 0 && !g.chamber)) return false;
    this.reloadT = 0;
    // магазин на месте и не пуст, а патронник пуст — достаточно взвести
    this.reloadStage = g.magIn && g.mag > 0 && !g.chamber && g.reserve <= 0 ? 2 : 0;
    if (this.reloadStage === 2) this.reloadT = CFG.deskReload.in;
    return true;
  }

  stepReload(dt) {
    const T = CFG.deskReload, g = this.g, w = this.w;
    this.reloadT += dt;
    if (this.reloadStage === 0 && this.reloadT >= T.out) {
      this.reloadStage = 1;
      if (g.magIn) this.eject();
    }
    if (this.reloadStage === 1 && this.reloadT >= T.in) {
      this.reloadStage = 2;
      const n = Math.min(w.mag, g.reserve);
      g.reserve -= n;
      this.insert(n);
    }
    if (this.reloadStage === 2 && this.reloadT >= T.rack) {
      this.reloadStage = 3;
      if (!g.chamber) {
        this.rack();
        this.slideOff = w.rackTravel;
      }
    }
    if (this.reloadT >= T.end) this.reloadT = -1;
  }

  // Отстрелянное одноразовое оружие летит на пол, в руке — пистолет.
  discard() {
    const id = this.cur, w = this.w;
    this.dropHeld(true);
    this.guns[id].have = false;
    this.model.group.getWorldPosition(_v);
    this.model.group.getWorldQuaternion(_q);
    this.camera.getWorldDirection(_v2).multiplyScalar(2.2).setY(1.6);
    this.spawnDebris(itemModel('w:' + id).lit, _v, _q, _v2, 1 / 1.25);
    this.msg?.(`${w.name} is empty — dropped`, '#ffb060');
    this.sfx.toss();
    this.cur = 'pistol';
    this.reloadT = -1;
    this.raise = 0;
    this.climb = this.sway = this.push = this.slideOff = 0;
    this.fresh = false;
    this.show();
  }

  spawnDebris(list, pos, quat, vel, scale = 1) {
    if (this.debris.length > 14) this.debris.shift();
    this.debris.push({
      list, p: pos.clone(), q: quat.clone(), v: vel.clone(), life: 9, scale,
      spin: new THREE.Vector3(Math.random() * 6 - 3, Math.random() * 4 - 2, Math.random() * 6 - 3), rest: false,
    });
  }

  // Магазин из свободной руки: back — патроны вернуть в запас (рука разжата или оружие сменили).
  dropHeld(silent = false) {
    const fh = this.fh;
    if (fh.state === 'mag') {
      this.g.reserve += fh.rounds;
      if (!silent) {
        this.spawnDebris(this.model.magBox, this.held.position, this.held.quaternion, _v2.set(0, 0, 0));
        this.sfx.magOut();
      }
      this.changed?.();
    }
    if (fh.state === 'rack') this.slideOff = 0;
    fh.state = 'none';
    this.held.visible = false;
    this.supported = false;
    this.pivot.quaternion.identity();
  }

  // ------------------------------------------------------------------ свободная рука (шлем)

  // pos — мировая позиция кисти свободной руки, down — зажат ли её курок или боковая кнопка,
  // head — голова, yaw — курс взгляда. Звать каждый кадр, пока игрок в шлеме.
  hand(pos, down, head, yaw) {
    const fh = this.fh, w = this.w, g = this.g, m = this.model;
    const edge = down && !fh.was;
    fh.was = down;
    if (w.melee) {
      if (fh.state !== 'none') this.dropHeld();
      return;
    }
    m.group.updateWorldMatrix(true, false);
    _inv.copy(m.group.matrixWorld).invert();
    _hl.copy(pos).applyMatrix4(_inv);   // рука в системе оружия

    // зона за плечом: за головой, по высоте — от плеч до макушки
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const rx = pos.x - head.x, rz = pos.z - head.z;
    const back = rx * sin + rz * cos, sideways = rx * cos - rz * sin, up = pos.y - head.y;
    const zone = back > 0.02 && back < 0.5 && Math.abs(sideways) < 0.5 && up > -0.42 && up < 0.3;
    if (zone !== fh.zone) {
      fh.zone = zone;
      if (zone && fh.state === 'none') this.pulse?.('free', 0.25, 20);
    }
    // для дорожки-подсказки «магазин — за плечом» (см. draw): где рука и где плечо с её стороны
    const side = sideways >= 0 ? 0.17 : -0.17;
    this.guideFrom.copy(pos);
    this.guideTo.set(head.x + 0.2 * sin + side * cos, head.y - 0.06, head.z + 0.2 * cos - side * sin);
    this.guideLive = 3;
    const wantMag = !g.magIn && g.reserve > 0 && fh.state === 'none';
    if (wantMag && !this.toldMag) {
      this.toldMag = true;
      this.msg?.('New magazine: reach over your shoulder', '#7dffa0', 4.5);
    }
    // рука там, где надо: контроллер тикает, пока магазин не взят
    if (wantMag && zone && (this.zoneTick -= 1) <= 0) {
      this.zoneTick = 22;
      this.pulse?.('free', 0.35, 18);
    }

    const well = _v.fromArray(w.magAt), tilt = w.magTilt;
    const magDown = _v2.set(0, -Math.cos(tilt), -Math.sin(tilt));   // куда вынимается магазин

    if (edge && fh.state === 'none') {
      const dRack = _v3.fromArray(w.rackAt).setZ(w.rackAt[2] + this.slideOff).distanceTo(_hl) / CFG.grabRadius;
      const dMag = g.magIn ? _v3.copy(well).addScaledVector(magDown, m.grabY).distanceTo(_hl) / CFG.grabRadius : Infinity;
      const dFore = w.two ? _v3.fromArray(w.fore).distanceTo(_hl) / CFG.foreRadius : Infinity;
      const needRack = !g.chamber && g.magIn && g.mag > 0;
      if (needRack && dRack < 1.35) this.grab('rack');
      else if (dFore < 1 && dFore <= dMag && (g.chamber || dRack >= 1)) this.grab('fore', pos);
      else if (dMag < 1 && dMag <= dRack) {
        // магазин из оружия — в руку
        fh.state = 'mag';
        fh.rounds = g.mag;
        fh.armed = false;
        g.magIn = false;
        g.mag = 0;
        this.sfx.magOut();
        this.pulse?.('free', 0.5, 30);
        this.changed?.();
      } else if (dRack < 1) this.grab('rack');
      else if (dFore < 1) this.grab('fore', pos);
      else if (zone) {
        // новый магазин из-за плеча
        if (g.reserve > 0) {
          fh.state = 'mag';
          fh.rounds = Math.min(w.mag, g.reserve);
          g.reserve -= fh.rounds;
          fh.armed = true;
          this.sfx.grabMag();
          this.pulse?.('free', 0.6, 40);
          this.changed?.();
        } else {
          this.msg?.('No magazines left', '#ff8a70');
          this.sfx.dryFire();
        }
      }
    }

    if (fh.state === 'mag') {
      // магазин в руке повёрнут так же, как сидит в оружии: его остаётся только поднести
      m.mag.getWorldQuaternion(_q);
      _up.set(0, 1, 0).applyQuaternion(_q);
      const sy = w.magSize[1];
      this.held.geometry = m.magGeo;
      this.held.material = m.magMat;
      this.held.quaternion.copy(_q);
      this.held.position.copy(pos).addScaledVector(_up, sy / 2);
      this.held.visible = true;
      // расстояние от верхнего торца магазина до входа в приёмник
      _v3.copy(well).addScaledVector(magDown, m.depth).applyMatrix4(m.group.matrixWorld);
      const dist = _v3.distanceTo(this.held.position);
      if (!fh.armed && dist > CFG.insertArm) fh.armed = true;
      if (!g.magIn && fh.armed && dist < CFG.insertRadius) {
        const n = fh.rounds;
        fh.state = 'none';
        fh.rounds = 0;
        this.held.visible = false;
        this.insert(n);
      } else if (!down) this.dropHeld();
    } else if (fh.state === 'rack') {
      const pull = clamp(_hl.z - fh.start.z, 0, w.rackTravel);
      this.slideOff = pull;
      if (pull > w.rackTravel * 0.75 && !fh.pulled) {
        fh.pulled = true;
        this.sfx.rackBack();
        this.pulse?.('free', 0.5, 25);
      }
      const far = _v3.fromArray(w.rackAt).distanceTo(_hl) > CFG.rackHold;
      if (!down || far || (fh.pulled && pull < w.rackTravel * 0.25)) {
        fh.state = 'none';
        if (fh.pulled) this.rack();
      }
    } else if (fh.state === 'fore') {
      // ствол — на линию двух рук: поворот, который переводит запомненное направление на руку в нынешнее
      this.holder.getWorldQuaternion(_q);
      this.holder.getWorldPosition(_o);
      _v3.copy(pos).sub(_o);
      const len = _v3.length();
      _d.copy(fh.ref).applyQuaternion(_q);
      const off = Math.abs(len - fh.len);
      if (!down || off > CFG.foreHold || _d.dot(_v3) / len < 0.15) this.dropHeld();
      else {
        _q2.setFromUnitVectors(_d, _v3.divideScalar(len));
        this.pivot.quaternion.copy(_q3.copy(_q).invert()).multiply(_q2).multiply(_q);
      }
    }
  }

  grab(what, pos) {
    const fh = this.fh;
    fh.state = what;
    this.pulse?.('free', 0.5, 30);
    if (what === 'rack') {
      fh.start.copy(_hl).z -= this.slideOff;
      fh.pulled = false;
      return;
    }
    // цевьё: запомнить, за какое место оружия взялась рука (_hl — она в системе оружия, то есть оружия в покое).
    // Дальше ствол держится на линии двух рук; задранный отдачей, он остаётся где был и опускается вместе с рукой.
    this.holder.getWorldPosition(_o);
    fh.len = _o.distanceTo(pos);
    fh.ref.copy(_hl).normalize();
    this.climb = this.sway = this.push = 0;
    this.supported = true;
    this.sfx.grip();
    this.changed?.();
  }

  // ------------------------------------------------------------------ стрельба

  trigger(down) {
    if (down && !this.trig) this.fresh = true;
    this.trig = down;
  }

  // Откуда и куда летит пуля: в шлеме — из ствола, на экране — из глаз по прицелу (с той же отдачей).
  aim(o, d) {
    if (this.mode === 'vr') {
      const mz = this.model.muzzle;
      mz.updateWorldMatrix(true, false);
      o.setFromMatrixPosition(mz.matrixWorld);
      d.set(0, 0, -1).transformDirection(mz.matrixWorld);
    } else {
      this.camera.updateWorldMatrix(true, false);
      o.setFromMatrixPosition(this.camera.matrixWorld);
      _e.set(this.climb, this.sway, 0, 'YXZ');
      d.set(0, 0, -1).applyEuler(_e).transformDirection(this.camera.matrixWorld);
    }
  }

  fire(head) {
    const w = this.w, g = this.g, { level, npcs, shots, fx, sfx } = this;
    g.chamber = false;
    if (g.magIn && g.mag > 0) {
      g.mag--;
      g.chamber = true;
    } else this.slideLock = 1;
    this.cool = w.rate;

    const o = _o, d = _d;
    this.aim(o, d);
    const mz = this.model.muzzle;
    mz.getWorldPosition(_v);   // дульный срез — отсюда рисуется трассер
    // ствол, просунутый сквозь стену, не стреляет: пуля остаётся в стене
    let blocked = false;
    if (this.mode === 'vr') {
      _v2.copy(o).sub(head);
      const len = _v2.length();
      if (len > 1e-3 && level.ray(head, _v2.divideScalar(len), len) < len - 0.02) blocked = true;
    }
    const one = w.two && this.mode === 'vr' && !this.supported;
    const O = CFG.oneHand;
    const spread = w.spread * (one ? O.spread : 1);
    if (one) {
      // рывок: в одной руке ствол уводит ещё до того, как пуля его покинет, — чем сильнее отдача, тем дальше
      const j = O.jerk * w.kick;
      d.set(d.x + (Math.random() * 2 - 1) * j, d.y + Math.random() * j, d.z + (Math.random() * 2 - 1) * j).normalize();
    }
    if (blocked) fx.burst(_v, 0x9a9a92, 5, 2, 0.5);
    else if (w.kind === 'ray') {
      for (let i = w.pellets || 1; i > 0; i--) {
        _v2.set(d.x + (Math.random() * 2 - 1) * spread, d.y + (Math.random() * 2 - 1) * spread, d.z + (Math.random() * 2 - 1) * spread).normalize();
        let t = level.ray(o, _v2, 140);
        const kind = level.hit.kind, barrel = level.hit.barrel;
        const hit = npcs.hitRay(o, _v2, t);
        if (hit) t = hit.t;
        _end.copy(o).addScaledVector(_v2, t);
        if (hit) npcs.damage(hit.npc, w.dmg, _v2, hit.head, _end);
        else if (barrel) level.popBarrel(barrel);
        else if (kind) fx.burst(_end, kind === 'door' || kind === 'prop' ? 0xc9a060 : 0xa8a8a0, 3, 2.2, 0.5);
        if (i === 1 || i % 3 === 0) fx.tracer(_v, _end);
      }
    } else if (w.kind === 'bolt') {
      _v2.set(d.x + (Math.random() * 2 - 1) * spread, d.y + (Math.random() * 2 - 1) * spread, d.z + (Math.random() * 2 - 1) * spread).normalize();
      shots.fire(this.mode === 'vr' ? o : _v, _v2, w.speed, { dmg: w.dmg, owner: 'player', kind: 'plasma' });
    } else if (w.kind === 'nade') {
      _v2.copy(d).multiplyScalar(w.speed);
      _v2.y += 1.5;
      shots.nade(this.mode === 'vr' ? o : _v, _v2, { dmg: w.dmg, radius: w.radius, fuse: 4, impact: true, owner: 'player' });
    } else if (w.kind === 'rail') {
      const t = level.ray(o, d, 140);
      const barrel = level.hit.barrel;
      _end.copy(o).addScaledVector(d, t);
      npcs.pierce(o, d, t, w.dmg);
      if (barrel) level.popBarrel(barrel);
      shots.beam(_v, _end, w.glow, 0.07, 0.35);
      fx.burst(_end, w.glow, 12, 4, 0.8);
    }

    // отдача: двуручное в одной руке задирает и водит всерьёз
    const k = w.kick * (one ? 1 : w.two ? O.twoHand : 0.22);
    if (one) {
      // ствол закидывает вверх: не мгновенно, а рывком за несколько кадров (push), и надолго
      this.push += O.flip * w.kick * (0.8 + Math.random() * 0.4);
      this.sway = clamp(this.sway + (Math.random() * 2 - 1) * O.flipSway * w.kick, -0.5, 0.5);
    } else {
      this.climb = Math.min(0.6, this.climb + O.climb * k * (0.7 + Math.random() * 0.6));
      this.sway = clamp(this.sway + (Math.random() * 2 - 1) * O.sway * k, -0.4, 0.4);
    }
    this.kickV = 1;
    this.flashT = 0.05;
    this.flash.visible = true;
    this.flash.rotation.z = Math.random() * 6.28;
    this.flash.scale.setScalar((0.8 + Math.random() * 0.6) * (w.kick > 1.5 ? 1.8 : 1));
    if (w.glow) this.flash.material.color.setHex(w.glow); else this.flash.material.color.setHex(0xffe08a);
    if (this.slideLock === 0) this.blink = 1;
    sfx.shot(this.cur);
    this.pulse?.('gun', Math.min(1, 0.45 + w.kick * 0.3), 30 + w.kick * 25);
    if (this.supported) this.pulse?.('free', 0.3, 30);
    this.noise?.(w.noise);
    if (w.kind === 'ray') {
      // гильза
      _v2.set(0.04, 0.03, -0.04).applyMatrix4(this.model.group.matrixWorld);
      fx.burst(_v2, 0xd0a030, 1, 1.6, 0.3);
    }
    if (one && !this.warned) {
      this.warned = true;
      this.msg?.('Steady it: grip the fore-end with your other hand', '#ffe14d');
    }
    this.changed?.();
  }

  // Каждый кадр. head — голова игрока; active — игрок жив и игра идёт.
  update(dt, head, active) {
    const w = this.w, g = this.g, m = this.model, vr = this.mode === 'vr';
    this.cool -= dt;
    if (this.reloadT >= 0) this.stepReload(dt);
    this.raise = Math.min(1, this.raise + dt * 5);

    if (active && this.trig && this.reloadT < 0 && this.raise > 0.6) {
      if (w.melee) {
        if (!vr && this.cool <= 0 && this.fresh) {
          this.cool = w.rate;
          this.slash = 0.001;
          this.slashHit = false;
          this.sfx.swing();
        }
      } else if (this.cool <= 0 && (w.auto || this.fresh)) {
        if (g.chamber) this.fire(head);
        else if (this.fresh) {
          // пусто в патроннике: щелчок, а то, что нужно сделать, вспыхивает ярче
          this.dry = 1;
          this.cool = 0.15;
          this.sfx.dryFire();
          this.pulse?.('gun', 0.2, 15);
          if (!vr) this.reload();
        }
      }
      this.fresh = false;
    }
    // одноразовое оружие без единого патрона — на пол
    if (active && !w.keep && !g.chamber && g.mag === 0 && g.reserve === 0 && this.cool < w.rate - 0.25 && this.reloadT < 0
      && !(this.fh.state === 'mag' && this.fh.rounds > 0)) {
      this.discard();
      return;
    }

    // ---- отдача и положение модели
    // в одной руке двуручное опускается медленно, сколько ни жди: быстрее — только взять второй рукой
    const O = CFG.oneHand, one = vr && w.two && !this.supported;
    const rec = Math.exp(-dt * (one ? O.flipRecover : O.recover * (this.trig ? 1 : 2.2)));
    const mv = this.push * (1 - Math.exp(-dt * 26));
    this.push -= mv;
    this.climb = Math.min(one ? O.flipMax : Math.max(0.6, this.climb), this.climb + mv);
    this.climb *= rec;
    this.sway *= rec;
    this.kickV = Math.max(0, this.kickV - dt * 10);
    const kv = this.kickV * this.kickV * (w.kick || 0) * 0.5;
    const dip = this.reloadT >= 0 ? Math.sin(Math.min(1, this.reloadT / CFG.deskReload.end) * Math.PI) : 0;
    let sl = 0;
    if (this.slash > 0) {
      // взмах ножом на экране: удар приходится на середину
      this.slash += dt / 0.3;
      sl = Math.sin(Math.min(1, this.slash) * Math.PI);
      if (!this.slashHit && this.slash > 0.4) {
        this.slashHit = true;
        this.camera.getWorldPosition(_o);
        this.camera.getWorldDirection(_d);
        if (this.npcs.melee(_o, _d, w.reach, w.dmg)) this.sfx.stab();
      }
      if (this.slash >= 1) this.slash = 0;
    }
    // двуручное в одной руке не стоит на месте и без стрельбы: ствол гуляет
    const wob = vr && w.two && !this.supported ? O.wobble : 0, wt = performance.now() / 1000;
    this.kick.rotation.set(
      (vr ? this.climb : this.climb * 0.5) + kv * 0.12 + (1 - this.raise) * -0.9 - dip * 0.7 - sl * 0.9 + wob * (Math.sin(wt * 2.3) + 0.5 * Math.sin(wt * 5.7 + 1)),
      (vr ? this.sway : this.sway * 0.5) + sl * 0.7 + wob * (Math.cos(wt * 1.7) + 0.5 * Math.sin(wt * 4.9)),
      dip * 0.5,
    );
    this.kick.position.set(-sl * 0.12, -dip * 0.1 - (1 - this.raise) * 0.2, kv * 0.035 - sl * 0.2);
    if (this.flashT > 0 && (this.flashT -= dt) <= 0) this.flash.visible = false;

    if (w.melee) {
      this.dot.visible = false;
      if (vr && active) this.knife(dt);
      return;
    }

    // ---- затвор, магазин и подсказки на модели
    if (this.fh.state !== 'rack') this.slideOff = Math.max(0, this.slideOff - dt * 0.9);
    this.blink = Math.max(0, this.blink - dt * 14);
    const back = Math.max(this.slideOff, this.slideLock * w.rackTravel * (this.cur === 'pistol' ? 1 : 0), this.blink * w.rackTravel * 0.8);
    m.slide.position.z = back;
    this.insertT = Math.max(0, this.insertT - dt * 9);
    const tilt = w.magTilt, t = performance.now() / 1000;
    m.mag.visible = g.magIn;
    m.mag.position.set(w.magAt[0], w.magAt[1] - Math.cos(tilt) * this.insertT * 0.05, w.magAt[2] - Math.sin(tilt) * this.insertT * 0.05);
    // пустой магазин в оружии, когда есть чем заменить, — краснеет
    const emptyIn = g.magIn && g.mag === 0 && !g.chamber;
    m.magMat.emissive.setHex(emptyIn ? 0xff2010 : 0);
    m.magMat.emissiveIntensity = emptyIn ? 0.35 + 0.3 * Math.sin(t * 8) + this.dry * 0.5 : 0;
    // «призрак» магазина въезжает в приёмник: сюда вставлять
    m.ghost.visible = !g.magIn;
    if (!g.magIn) {
      const ph = (t * 1.4) % 1, off = m.depth + 0.1 * (1 - ph);
      m.ghost.position.set(w.magAt[0], w.magAt[1] - Math.cos(tilt) * off, w.magAt[2] - Math.sin(tilt) * off);
      ghostMat.opacity = 0.25 + 0.5 * ph + this.dry * 0.3;
    }
    // рукоятка взвода горит красным, пока патронник пуст, а в магазине есть патроны
    const needRack = !g.chamber && g.magIn && g.mag > 0;
    m.red.visible = needRack;
    if (needRack) {
      m.red.position.set(w.rackAt[0], w.rackAt[1], w.rackAt[2] + back);
      redMat.opacity = 0.45 + 0.3 * Math.sin(t * 9) + this.dry * 0.4;
      m.red.scale.setScalar(1 + this.dry * 0.5);
    }
    this.dry = Math.max(0, this.dry - dt * 2.5);

    // ---- лазерная точка там, куда смотрит ствол
    const show = vr && active && CFG.laser && g.chamber;
    this.dot.visible = show;
    if (show) {
      this.aim(_o, _d);
      let dist = this.level.ray(_o, _d, 60);
      const hit = this.npcs.hitRay(_o, _d, dist);
      if (hit) dist = hit.t;
      this.dot.position.copy(_o).addScaledVector(_d, Math.max(0, dist - 0.02));
      this.dot.scale.setScalar(Math.max(0.006, dist * 0.0028));
    }
  }

  // Нож в шлеме режет сам: лезвие движется быстро и входит во врага.
  knife(dt) {
    const w = this.w, mw = this.model.group.matrixWorld;
    this.model.group.updateWorldMatrix(true, false);
    _v.set(0, -0.02, w.blade[1]).applyMatrix4(mw);
    // скорость острия считается относительно тела: ходьба стиком за удар не сойдёт
    const local = _v2.copy(_v);
    this.rig.worldToLocal(local);
    if (!this.tipPrev) this.tipPrev = local.clone();
    const speed = dt > 0 ? local.distanceTo(this.tipPrev) / dt : 0;
    this.tipPrev.copy(local);
    if (speed < 1.4 || speed > 30 || this.cool > 0) return;
    _v3.set(0, -0.02, w.blade[0]).applyMatrix4(mw);
    _d.copy(_v).sub(_v3).normalize();
    for (const n of this.npcs.list) {
      if (!n.alive) continue;
      const s = n.rig.scale;
      if (_v.y > n.rig.top * s + 0.3 || Math.hypot(n.x - _v.x, n.z - _v.z) > n.r + 0.08) continue;
      this.npcs.stab(n, _d, w.dmg * clamp(speed / 2.5, 0.6, 1.6));
      this.cool = 0.35;
      this.sfx.stab();
      this.pulse?.('gun', 1, 90);
      return;
    }
  }

  // Упавшие магазины и выброшенное оружие — в пачку коробок.
  draw(lit, dt, glow) {
    // Дорожка бегущих огоньков от свободной руки за плечо: оружие без магазина, а новый игрок ещё не взял.
    // Само место за спиной не увидеть, поэтому путь к нему начинается от руки, которая на виду.
    if (this.guideLive > 0 && this.guideLive-- && glow && this.mode === 'vr' && !this.w.melee
      && !this.g.magIn && this.g.reserve > 0 && this.fh.state === 'none' && !this.fh.zone) {
      const a = this.guideFrom, c = this.guideTo, N = 9, ph = (performance.now() / 1000 * 1.3) % 1;
      // дуга: вверх и наружу, как идёт рука за плечо
      const mx = (a.x + c.x) / 2 + (a.x - c.x) * 0.1, my = Math.max(a.y, c.y) + 0.16, mz = (a.z + c.z) / 2 + (a.z - c.z) * 0.1;
      for (let i = 0; i < N; i++) {
        const t = (i + ph) / N, u = 1 - t;
        // у самой руки и у самого лица огоньков нет: первое лишнее, второе слепит
        if (t < 0.08 || t > 0.8) continue;
        const s = 0.015 - 0.008 * t;
        glow.box(IDENT, u * u * a.x + 2 * u * t * mx + t * t * c.x, u * u * a.y + 2 * u * t * my + t * t * c.y, u * u * a.z + 2 * u * t * mz + t * t * c.z,
          s, s, s, 0x50ff90, 1 - 0.5 * t);
      }
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const b = this.debris[i];
      if ((b.life -= dt) <= 0) {
        this.debris.splice(i, 1);
        continue;
      }
      if (!b.rest) {
        b.v.y -= 9.8 * dt;
        b.p.addScaledVector(b.v, dt);
        _q.setFromEuler(_e.set(b.spin.x * dt, b.spin.y * dt, b.spin.z * dt));
        b.q.multiply(_q);
        if (b.p.y < 0.04) {
          b.p.y = 0.04;
          if (Math.abs(b.v.y) > 1.2) {
            b.v.y *= -0.3;
            b.v.x *= 0.5; b.v.z *= 0.5;
            this.sfx.clatter();
          } else {
            b.rest = true;
            // лежит плашмя
            _e.setFromQuaternion(b.q, 'YXZ');
            b.q.setFromEuler(_e.set(Math.PI / 2, _e.y, 0, 'YXZ'));
          }
        }
      }
      _m.compose(b.p, b.q, _v.setScalar(b.scale * Math.min(1, b.life * 2)));
      lit.boxes(_m.elements, b.list);
    }
  }
}
