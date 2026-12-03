import * as THREE from 'three';
import { CFG } from './config.js';
import { arrowGeo, arrowMat, ARROW_LEN, ARROW_STYLES } from './bow.js';
import { distToSegSq } from '../../engine/js/hit.js';

const FREE = 0, FLYING = 1, STUCK = 2;
const STYLES = Object.keys(ARROW_STYLES); // порядок пачек инстансов

// Летящие и воткнувшиеся стрелы. Полёт — по параболе: скорость + гравитация,
// каждый шаг проверяется отрезком против стен, земли и персонажей.
//
// Рисуются все стрелы несколькими InstancedMesh (по одному на вид стрелы): несколько draw call на
// весь пул, а не по одному на стрелу. У каждой стрелы есть невидимый узел node с её позой — его можно
// прицепить к персонажу (attach), и стрела поедет вместе с ним; позы узлов раз в кадр
// переписываются в буферы инстансов.
//
// Вдали стрела рисуется толще настоящей (CFG.arrowFat), иначе её не разглядеть: толщина — множитель fat
// в матрице инстанса, сам узел не масштабируется. Остриё — в начале координат стрелы, поэтому
// точка попадания от толщины не зависит.
//
// Снаружи задаются:
//   hitTest(a, b, owner) → { t, … } | null — попадание отрезка в персонажа (t — доля отрезка)
//   onHit(hit, arrow, point) → Object3D | null — обработать попадание; вернуть узел, в котором стрела останется торчать
//   onLand(arrow, point, wall) — стрела воткнулась в стену (wall — в какую) или в землю (wall === null)
//   probe(a, b, arrow) → true — стрелу «съело» что-то ещё (кнопка меню)
//   onBlast(arrow, point)   — взрывная стрела во что-то врезалась (в стену или землю)
//   onSpawn(arrow)          — стрела выпущена (сетевая игра рассказывает о ней остальным)
//
// Хозяин стрелы (owner): 'player' — я сам; объект с isPlayer — другой игрок (сетевая игра): его стрелы
// выглядят и летят так же, как мои; всё остальное — враг.
//
// Виды стрел игрока (arrow.type): normal; power — урон считает игра; explosive — не втыкается,
// а взрывается; pierce — пролетает сквозь стены (кроме ограды арены); blind и ice летят как обычные,
// а что они делают с целью, решает игра.
export class Arrows {
  constructor(scene, world, { fx, sfx }) {
    this.scene = scene;
    this.world = world;
    this.fx = fx;
    this.sfx = sfx;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.listener = new THREE.Vector3(0, 1.6, 0); // голова игрока: громкость и свист стрел
    this.hitTest = null;
    this.onHit = null;
    this.onLand = null;
    this.probe = null;
    this.onBlast = null;
    this.onSpawn = null;
    this.slow = 1;   // множитель времени для стрел врагов (навык «замедление времени»); стрелы игроков летят как обычно

    const trailGeo = new THREE.BoxGeometry(0.012, 0.012, 1.5).translate(0, 0, -ARROW_LEN - 0.75);
    const trailMat = (color) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    this.trailMats = STYLES.map((s) => trailMat(ARROW_STYLES[s].trail));

    // batches[kind] — по одной пачке на вид стрелы (kind — индекс в STYLES)
    this.batches = STYLES.map((style) => {
      const im = new THREE.InstancedMesh(arrowGeo(style), arrowMat, CFG.arrowPool);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false; // стрелы разбросаны по всей карте
      im.count = 0;
      scene.add(im);
      return im;
    });

    this.pool = [];
    for (let i = 0; i < CFG.arrowPool; i++) {
      const node = new THREE.Group();
      const trail = new THREE.Mesh(trailGeo, this.trailMats[0]);
      node.add(trail);
      node.visible = false;
      this.root.add(node);
      this.pool.push({
        node, trail, kind: 0, state: FREE, pos: new THREE.Vector3(), vel: new THREE.Vector3(), from: new THREE.Vector3(),
        owner: null, type: 'normal', dmg: 1, pierce: false, age: 0, ttl: 0, fat: 1, whooshed: false, stuckTo: null, inWall: false, lastWall: null,
      });
    }
    this._counts = STYLES.map(() => 0);
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this._s = new THREE.Vector3();
  }

  // Во сколько раз толще настоящей рисовать стрелу в точке p (см. CFG.arrowFat).
  _fatAt(p, stuck) {
    const [from, max] = stuck ? CFG.arrowFatStuck : CFG.arrowFat;
    return Math.min(max, Math.max(1, this.listener.distanceTo(p) / from));
  }

  _free(a) {
    if (a.node.parent !== this.root) this.root.add(a.node);
    a.node.visible = false;
    a.state = FREE;
    a.stuckTo = null;
    a.inWall = false;
    a.lastWall = null;
  }

  _take() {
    let best = null;
    for (const a of this.pool) {
      if (a.state === FREE) return a;
      // свободных нет — забираем самую старую воткнувшуюся, а если и их нет, то просто самую старую
      if (!best || (a.state === STUCK && best.state !== STUCK) || (a.state === best.state && a.age > best.age)) best = a;
    }
    this._free(best);
    return best;
  }

  // owner: 'player', другой игрок или объект NPC. pos — остриё, vel — скорость, м/с.
  // type — вид стрелы игрока: 'normal' или ключ CFG.arrowTypes.
  spawn(pos, vel, owner, type = 'normal') {
    const a = this._take();
    const mine = owner === 'player' || !!owner?.isPlayer;
    a.state = FLYING;
    a.owner = owner;
    a.type = mine ? type : 'normal';
    a.dmg = 1;
    a.pierce = false;   // обычная стрела, которая проходит сквозь стены (карта «Ghost Arrows»): ставит игра
    a.pos.copy(pos);
    a.from.copy(pos);
    a.vel.copy(vel);
    a.age = 0;
    a.whooshed = false;
    a.kind = STYLES.indexOf(mine ? a.type : 'npc');
    a.trail.material = this.trailMats[a.kind];
    a.trail.visible = true;
    a.node.visible = true;
    a.node.position.copy(pos);
    a.node.lookAt(this._look.copy(pos).add(vel));
    a.fat = this._fatAt(pos, false); // сразу нужной толщины: чужая стрела вдали не «надувается» на глазах
    a.trail.scale.set(a.fat, a.fat, 1);
    this.onSpawn?.(a);
    return a;
  }

  clear() {
    for (const a of this.pool) this._free(a);
    for (const im of this.batches) im.count = 0;
  }

  // Убрать стрелы, торчащие в персонаже (его удаляют со сцены).
  detach(node) {
    for (const a of this.pool) if (a.state === STUCK && a.stuckTo === node) this._free(a);
  }

  // После взрыва: убрать стрелы, торчавшие в снесённом куске стены, — иначе повиснут в воздухе.
  pruneWalls() {
    for (const a of this.pool) {
      if (a.state === STUCK && a.inWall && !this.world.inWall(a.pos, 0.12)) this._free(a);
    }
  }

  get flying() {
    let n = 0;
    for (const a of this.pool) if (a.state === FLYING) n++;
    return n;
  }

  // Громкость события в точке p для игрока: рядом — 1, вдали затухает.
  volumeAt(p) {
    return 1 / (1 + this.listener.distanceToSquared(p) / 90);
  }

  update(dt) {
    for (const a of this.pool) {
      if (a.state === FREE) continue;
      if (a.state === STUCK) {
        a.age += dt;
        a.ttl -= dt;
        if (a.ttl <= 0) this._free(a);
        continue;
      }
      const d = a.owner === 'player' || a.owner?.isPlayer ? dt : dt * this.slow;
      a.age += d;
      this._fly(a, d);
    }
    this._sync(dt);
  }

  // Позы всех занятых стрел — в буферы инстансов. Мировая матрица узла считается здесь же
  // (вместе с цепочкой родителей), поэтому стрела в идущем персонаже не отстаёт от него на кадр.
  _sync(dt) {
    const counts = this._counts.fill(0);
    const ease = Math.min(1, dt * 10); // толщина меняется плавно: воткнувшись, стрела не «сдувается» рывком
    const m = this._m, s = this._s;
    for (const a of this.pool) {
      if (a.state === FREE) continue;
      a.node.updateWorldMatrix(true, false);
      const flying = a.state === FLYING;
      a.fat += (this._fatAt(s.setFromMatrixPosition(a.node.matrixWorld), !flying) - a.fat) * ease;
      if (flying) a.trail.scale.set(a.fat, a.fat, 1);
      s.set(a.fat, a.fat, flying ? 1 + (a.fat - 1) * CFG.arrowFatLen : 1);
      this.batches[a.kind].setMatrixAt(counts[a.kind]++, m.copy(a.node.matrixWorld).scale(s));
    }
    this.batches.forEach((im, k) => {
      im.count = counts[k];
      if (counts[k]) im.instanceMatrix.needsUpdate = true;
    });
  }

  _fly(arrow, dt) {
    const A = this._a, B = this._b;
    const steps = Math.max(1, Math.ceil((arrow.vel.length() * dt) / 0.5));
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      A.copy(arrow.pos);
      arrow.vel.y -= CFG.gravity * h;
      B.copy(arrow.vel).multiplyScalar(h).add(A);

      if (this.probe?.(A, B, arrow)) { this._free(arrow); return; }

      let t = this.world.segmentHit(A, B);
      const wall = this.world.hitWall;
      let kind = t <= 1 ? 'wall' : null;
      // (бочку пробивная стрела не проходит: втыкается и взрывает её, как любая другая)
      if (kind && (arrow.type === 'pierce' || arrow.pierce) && !wall.border && !wall.barrel) {
        // пробивная стрела проходит стену насквозь: только крошка в месте входа
        if (wall !== arrow.lastWall) {
          arrow.lastWall = wall;
          this._look.copy(B).sub(A).multiplyScalar(Math.max(0, t)).add(A);
          this.fx.burst(this._look, 0x9af4ff, 8, 2.2, 0.55);
          const vol = this.volumeAt(this._look);
          if (vol > 0.03) this.sfx.pierce(vol);
        }
        t = Infinity;
        kind = null;
      }
      if (B.y <= 0 && A.y > B.y) {
        const tg = A.y / (A.y - B.y);
        if (tg < t) { t = tg; kind = 'ground'; }
      }
      const hit = this.hitTest?.(A, B, arrow.owner);
      if (hit && hit.t <= Math.min(t, 1)) {
        B.sub(A).multiplyScalar(hit.t).add(A);
        this._stick(arrow, B, this.onHit?.(hit, arrow, B) || null, 14);
        return;
      }
      if (kind) {
        B.sub(A).multiplyScalar(Math.max(0, t)).add(A);
        if (arrow.type === 'explosive') {
          // взрывная не втыкается; взрыв — чуть не доходя до препятствия, чтобы не оказаться внутри стены
          this._look.copy(arrow.vel).normalize().multiplyScalar(-0.1);
          B.add(this._look);
          this._free(arrow);
          this.onBlast?.(arrow, B);
          return;
        }
        // остриё чуть утоплено в препятствие
        this._look.copy(arrow.vel).normalize().multiplyScalar(0.05);
        B.add(this._look);
        this._stick(arrow, B, this.root, CFG.arrowStuckTime);
        arrow.inWall = kind === 'wall';
        const vol = this.volumeAt(B);
        if (vol > 0.03) this.sfx.thunk(vol, kind === 'ground');
        this.fx.burst(B, kind === 'ground' ? 0xc9b183 : 0xd8d2c4, 5, 1.6, 0.5);
        this.onLand?.(arrow, B, kind === 'wall' ? wall : null);
        return;
      }

      // свист стрелы у самой головы
      if (arrow.owner !== 'player' && !arrow.whooshed && distToSegSq(this.listener, A, B) < 1.1) {
        arrow.whooshed = true;
        this.sfx.whoosh();
      }
      arrow.pos.copy(B);
      if (B.y < -2 || Math.abs(B.x) > 200 || Math.abs(B.z) > 200) { this._free(arrow); return; }
    }
    arrow.node.position.copy(arrow.pos);
    arrow.node.lookAt(this._look.copy(arrow.pos).add(arrow.vel));
  }

  // Стрела остаётся торчать в точке point; parent === null — исчезает (попала в игрока).
  _stick(arrow, point, parent, ttl) {
    if (!parent) { this._free(arrow); return; }
    arrow.state = STUCK;
    arrow.ttl = ttl;
    arrow.trail.visible = false;
    arrow.pos.copy(point);
    arrow.node.position.copy(point);
    arrow.node.lookAt(this._look.copy(point).add(arrow.vel));
    if (parent !== this.root) {
      parent.attach(arrow.node); // сохраняет мировую позу, дальше стрела двигается вместе с целью
      arrow.stuckTo = parent;
    }
  }
}
