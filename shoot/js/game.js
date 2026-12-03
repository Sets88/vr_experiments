import * as THREE from 'three';
import { CFG } from './config.js';
import { clamp, canvasTex, heartGeo } from '../../engine/js/util.js';
import { raySphere, rayBox } from '../../engine/js/hit.js';

// --- фигуры-мишени ---------------------------------------------------------

// r — радиус попадания, pts — очки, speed — множитель скорости, w — вес при выборе,
// minLevel — с какой волны появляется, weave — летит «змейкой».
const TYPES = [
  { id: 'cube', geo: new THREE.BoxGeometry(0.5, 0.5, 0.5), flat: true, r: 0.38, pts: 10, speed: 1.0, w: 30, minLevel: 0 },
  { id: 'sphere', geo: new THREE.IcosahedronGeometry(0.32, 3), flat: false, r: 0.35, pts: 10, speed: 1.0, w: 28, minLevel: 0 },
  { id: 'cone', geo: new THREE.ConeGeometry(0.3, 0.6, 18), flat: false, r: 0.34, pts: 15, speed: 1.1, w: 18, minLevel: 0 },
  { id: 'tetra', geo: new THREE.TetrahedronGeometry(0.42), flat: true, r: 0.32, pts: 20, speed: 1.3, w: 16, minLevel: 1 },
  { id: 'octa', geo: new THREE.OctahedronGeometry(0.36), flat: true, r: 0.32, pts: 20, speed: 1.15, w: 14, minLevel: 1 },
  { id: 'torus', geo: new THREE.TorusGeometry(0.27, 0.1, 10, 22), flat: false, r: 0.37, pts: 30, speed: 1.0, w: 12, minLevel: 2, weave: true },
  { id: 'star', geo: new THREE.IcosahedronGeometry(0.24, 0), flat: true, r: 0.26, pts: 50, speed: 1.55, w: 6, minLevel: 3, color: 0xffd23d },
];
const HEART = { id: 'heart', geo: heartGeo(), flat: false, r: 0.38, pts: 0, speed: 0.9, bonus: true, color: 0xff4f8b };

const matCache = new Map();
function targetMat(color, flat) {
  const key = color + (flat ? 'f' : 's');
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: 0.5, roughness: 0.35, metalness: 0.05, flatShading: flat,
    });
    matCache.set(key, m);
  }
  return m;
}

// --- стены -----------------------------------------------------------------

let wallTex = null, arrowTex = null;
function wallTextures() {
  if (!wallTex) {
    wallTex = canvasTex(128, 128, (c) => {
      c.fillStyle = '#c4141c';
      c.fillRect(0, 0, 128, 128);
      c.strokeStyle = '#ff6a3a';
      c.lineWidth = 22;
      for (let i = -128; i < 256; i += 64) {
        c.beginPath();
        c.moveTo(i, 128);
        c.lineTo(i + 128, 0);
        c.stroke();
      }
    }, { repeat: [1, 1] });
    const arrow = (dirs) => canvasTex(256, 256, (c) => {
      c.strokeStyle = '#ffffff';
      c.fillStyle = '#ffffff';
      c.lineWidth = 34;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      const one = (ang) => {
        c.save();
        c.translate(128, 128);
        c.rotate(ang);
        c.beginPath();
        c.moveTo(dirs.length > 1 ? 10 : -90, 0);
        c.lineTo(80, 0);
        c.stroke();
        c.beginPath();
        c.moveTo(40, -55);
        c.lineTo(100, 0);
        c.lineTo(40, 55);
        c.stroke();
        c.restore();
      };
      dirs.forEach(one);
    });
    arrowTex = { right: arrow([0]), left: arrow([Math.PI]), down: arrow([Math.PI / 2]), both: arrow([0, Math.PI]) };
  }
  return { wallTex, arrowTex };
}

const wallMat = () => new THREE.MeshBasicMaterial({
  map: wallTextures().wallTex, transparent: true, opacity: 0.6, depthWrite: false,
  side: THREE.DoubleSide, toneMapped: false,
});
const edgeMat = new THREE.LineBasicMaterial({ color: 0xfff1a8, toneMapped: false });
const arrowMats = {};
function arrowMat(kind) {
  if (!arrowMats[kind]) {
    arrowMats[kind] = new THREE.MeshBasicMaterial({
      map: wallTextures().arrowTex[kind], transparent: true, depthWrite: false, toneMapped: false, opacity: 0.95,
    });
  }
  return arrowMats[kind];
}
const arrowGeo = new THREE.PlaneGeometry(0.9, 0.9);

function wallLayout(kind, headY) {
  const H = CFG.wallHeight;
  switch (kind) {
    case 'left': return { boxes: [{ x0: -3, x1: 0.25, y0: 0, y1: H }], arrow: ['right', -0.5, 1.45] };
    case 'right': return { boxes: [{ x0: -0.25, x1: 3, y0: 0, y1: H }], arrow: ['left', 0.5, 1.45] };
    case 'pillar': return { boxes: [{ x0: -0.5, x1: 0.5, y0: 0, y1: H }], arrow: ['both', 0, 1.45] };
    case 'gapL': return { boxes: [{ x0: -3, x1: -1.25, y0: 0, y1: H }, { x0: -0.3, x1: 3, y0: 0, y1: H }], arrow: ['left', 0.35, 1.45] };
    case 'gapR': return { boxes: [{ x0: -3, x1: 0.3, y0: 0, y1: H }, { x0: 1.25, x1: 3, y0: 0, y1: H }], arrow: ['right', -0.35, 1.45] };
    default: { // 'top' — нужно присесть
      const y0 = clamp(headY - CFG.duckDrop, 0.7, 1.7);
      return { boxes: [{ x0: -3, x1: 3, y0, y1: H }], arrow: ['down', 0, y0 + 0.55] };
    }
  }
}

// --- игра ------------------------------------------------------------------

export class Game {
  constructor({ scene, fx, sfx, hud, onOver, haptic }) {
    this.scene = scene;
    this.fx = fx;
    this.sfx = sfx;
    this.hud = hud;
    this.onOver = onOver;
    this.haptic = haptic || (() => {});
    this.root = new THREE.Group();
    scene.add(this.root);
    this.targets = [];
    this.walls = [];
    this.palette = [0xff3b6b, 0xff9f1c, 0xffe14d, 0x8a5cff, 0x00d1ff];
    this.playing = false;
    this.score = 0;
    this.lives = CFG.lives;
    this.streak = 0;
    this.level = 0;
    this.time = 0;
    this.headY = 1.6;
    this._v = new THREE.Vector3();
  }

  setPalette(p) { this.palette = p; }

  get mult() { return Math.min(CFG.comboMax, 1 + Math.floor(this.streak / CFG.comboStep)); }

  start(headY = 1.6) {
    this.clear();
    this.headY = clamp(headY, 1.0, 2.05);
    this.score = 0;
    this.lives = CFG.lives;
    this.streak = 0;
    this.level = 0;
    this.time = 0;
    this.spawnT = 1.3;
    this.wallT = CFG.wallFirst;
    this.heartT = 25;
    this.lastWall = '';
    this.playing = true;
    this._hud();
  }

  stop() {
    this.playing = false;
    this.clear();
  }

  clear() {
    for (const t of this.targets) this.root.remove(t.mesh);
    for (const w of this.walls) this._disposeWall(w);
    this.targets.length = 0;
    this.walls.length = 0;
  }

  _hud() {
    this.hud.set({ score: this.score, lives: this.lives, maxLives: CFG.lives, mult: this.mult, level: this.level + 1 });
  }

  // ---------------------------------------------------------------- спавн

  _pickType() {
    const pool = TYPES.filter((t) => t.minLevel <= this.level);
    let total = 0;
    for (const t of pool) total += t.w;
    let r = Math.random() * total;
    for (const t of pool) {
      r -= t.w;
      if (r <= 0) return t;
    }
    return pool[0];
  }

  // Не ставим мишень прямо за стеной — её было бы невозможно сбить.
  _blockedByWall(x, y) {
    for (const w of this.walls) {
      if (w.z - CFG.spawnZ > 16) continue;
      for (const b of w.boxes) {
        if (x > b.x0 - 0.45 && x < b.x1 + 0.45 && y > b.y0 - 0.45 && y < b.y1 + 0.45) return true;
      }
    }
    return false;
  }

  _spawnTarget(speed, type) {
    let x = 0, y = 0, ok = false;
    for (let i = 0; i < 10 && !ok; i++) {
      x = (Math.random() * 2 - 1) * CFG.laneX;
      y = CFG.laneYMin + Math.random() * (CFG.laneYMax - CFG.laneYMin);
      // не летим точно в лицо
      if (Math.abs(x) < 0.4 && Math.abs(y - this.headY) < 0.35) x = (x < 0 ? -1 : 1) * (0.4 + Math.random() * 0.3);
      ok = !this._blockedByWall(x, y);
    }
    if (!ok) return;
    const color = type.color ?? this.palette[(Math.random() * this.palette.length) | 0];
    const mesh = new THREE.Mesh(type.geo, targetMat(color, type.flat));
    mesh.position.set(x, y, CFG.spawnZ);
    mesh.scale.setScalar(0.001);
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    if (type.bonus) mesh.rotation.set(0, 0, 0);
    this.root.add(mesh);
    this.targets.push({
      mesh, type, color, x0: x, y0: y, z: CFG.spawnZ, age: 0, phase: Math.random() * 6.28,
      speed: speed * type.speed,
      spin: type.bonus ? [0, 2.4, 0] : [(Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2],
    });
  }

  _spawnWall(speed) {
    const kinds = ['left', 'right', 'top', 'pillar'];
    if (this.level >= 2) kinds.push('gapL', 'gapR', 'top');
    let kind;
    do { kind = kinds[(Math.random() * kinds.length) | 0]; } while (kind === this.lastWall);
    this.lastWall = kind;

    const { boxes, arrow } = wallLayout(kind, this.headY);
    const group = new THREE.Group();
    const D = CFG.wallDepth;
    const mat = wallMat();
    for (const b of boxes) {
      const w = b.x1 - b.x0, h = b.y1 - b.y0;
      const geo = new THREE.BoxGeometry(w, h, D);
      // шаг полос — 1 метр
      const uv = geo.attributes.uv;
      for (let f = 0; f < 6; f++) {
        for (let i = 0; i < 4; i++) {
          const k = f * 4 + i;
          const su = f < 2 ? D : w, sv = f === 2 || f === 3 ? D : h;
          uv.setXY(k, uv.getX(k) * su, uv.getY(k) * sv);
        }
      }
      const m = new THREE.Mesh(geo, mat);
      m.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 0);
      m.renderOrder = 2;
      group.add(m);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
      e.position.copy(m.position);
      group.add(e);
    }
    const am = new THREE.Mesh(arrowGeo, arrowMat(arrow[0]));
    am.position.set(arrow[1], arrow[2], D / 2 + 0.02);
    am.renderOrder = 3;
    group.add(am);
    group.position.z = CFG.spawnZ;
    this.root.add(group);
    this.walls.push({ group, mat, boxes, z: CFG.spawnZ, speed, hit: false, flash: 0 });
  }

  _disposeWall(w) {
    this.root.remove(w.group);
    w.group.traverse((o) => {
      if (o.geometry && o.geometry !== arrowGeo) o.geometry.dispose();
    });
    w.mat.dispose();
  }

  // --------------------------------------------------------------- события

  _loseLife(n, text, pos) {
    this.lives = Math.max(0, this.lives - n);
    this.streak = 0;
    this.fx.flash(0xff1a1a, 0.6);
    if (pos) this.fx.popup(text, pos, '#ff5a6e', 1.2);
    this._hud();
    if (this.lives <= 0) this._over();
  }

  _over() {
    this.playing = false;
    for (const t of this.targets) this.fx.burst(t.mesh.position, t.color, 10, 3);
    this.clear();
    this.sfx.gameOver();
    this.onOver(this.score);
  }

  // ----------------------------------------------------------------- кадр

  update(dt, head) {
    if (!this.playing) return;
    this.time += dt;

    const level = Math.floor(this.time / CFG.levelTime);
    if (level !== this.level) {
      this.level = level;
      this.sfx.levelUp();
      this.fx.popup(`WAVE ${level + 1}`, this._v.set(0, 2.6, -7), '#5adcff', 1.6);
      this._hud();
    }
    const speed = Math.min(CFG.speedMax, CFG.speed0 + level * CFG.speedStep);

    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this._spawnTarget(speed, this._pickType());
      if (level >= 3 && Math.random() < 0.25) this._spawnTarget(speed, this._pickType());
      const interval = Math.max(CFG.spawnMin, CFG.spawn0 - level * CFG.spawnStep);
      this.spawnT = interval * (0.7 + Math.random() * 0.6);
    }

    this.wallT -= dt;
    if (this.wallT <= 0) {
      this._spawnWall(speed);
      const interval = Math.max(CFG.wallMin, CFG.wall0 - level * CFG.wallStep);
      this.wallT = interval * (0.8 + Math.random() * 0.4);
    }

    // бонусное сердце — только когда жизнь потеряна
    this.heartT -= dt;
    if (this.heartT <= 0) {
      this.heartT = 22 + Math.random() * 14;
      if (this.lives < CFG.lives) this._spawnTarget(speed, HEART);
    }

    // мишени
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const t = this.targets[i];
      t.age += dt;
      t.z += t.speed * dt;
      const m = t.mesh;
      let x = t.x0, y = t.y0;
      if (t.type.weave) {
        x = clamp(t.x0 + Math.sin(t.age * 2.3 + t.phase) * 0.75, -CFG.laneX - 0.3, CFG.laneX + 0.3);
        y = Math.max(0.6, t.y0 + Math.cos(t.age * 1.8 + t.phase) * 0.3);
      }
      m.position.set(x, y, t.z);
      m.rotation.x += t.spin[0] * dt;
      m.rotation.y += t.spin[1] * dt;
      m.rotation.z += t.spin[2] * dt;
      const pulse = t.type.bonus ? 1 + Math.sin(t.age * 7) * 0.1 : 1;
      m.scale.setScalar(Math.min(1, t.age / 0.4) * pulse);

      if (t.z > CFG.missZ) {
        this.root.remove(m);
        this.targets.splice(i, 1);
        if (!t.type.bonus) {
          this.sfx.lifeLost();
          this.haptic(0.7, 150);
          this._loseLife(1, 'MISS', this._v.set(clamp(x, -1.2, 1.2), 1.5, -3));
          if (!this.playing) return;
        }
      }
    }

    // стены
    const hr = CFG.headRadius, half = CFG.wallDepth / 2;
    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i];
      const prevZ = w.z;
      w.z += w.speed * dt;
      w.group.position.z = w.z;
      if (w.flash > 0) {
        w.flash = Math.max(0, w.flash - dt * 4);
        w.mat.opacity = 0.6 + w.flash * 0.4;
      }

      if (!w.hit && head.z + hr > prevZ - half && head.z - hr < w.z + half) {
        for (const b of w.boxes) {
          if (head.x > b.x0 - hr && head.x < b.x1 + hr && head.y > b.y0 - hr && head.y < b.y1 + hr) {
            w.hit = true;
            w.flash = 1;
            this.sfx.crash();
            this.haptic(1, 400);
            this.fx.burst(this._v.set(head.x, head.y, head.z - 0.6), 0xff5030, 26, 5);
            this._loseLife(CFG.wallDamage, 'WALL!', this._v.set(0, 1.5, -3));
            if (!this.playing) return;
            break;
          }
        }
      }

      if (w.z > CFG.wallGoneZ) {
        this._disposeWall(w);
        this.walls.splice(i, 1);
      } else if (!w.hit && !w.passed && prevZ - half > head.z + hr) {
        w.passed = true;
        this.score += CFG.dodgeScore;
        this.sfx.dodge();
        this.fx.popup(`+${CFG.dodgeScore}`, this._v.set(0, 1.3, -3.5), '#9dffb8');
        this._hud();
      }
    }
  }

  // ----------------------------------------------------------- стрельба

  _cast(o, d) {
    let best = Infinity, target = null, wall = null;
    const half = CFG.wallDepth / 2;
    for (const w of this.walls) {
      for (const b of w.boxes) {
        const t = rayBox(o, d, b.x0, b.x1, b.y0, b.y1, w.z - half, w.z + half);
        if (t < best) { best = t; wall = w; target = null; }
      }
    }
    for (const tg of this.targets) {
      const p = tg.mesh.position;
      // радиус растёт с дистанцией — небольшая помощь в прицеливании по дальним мишеням
      const t = raySphere(o, d, p.x, p.y, p.z, tg.type.r, CFG.aimAssist);
      if (t < best) { best = t; target = tg; wall = null; }
    }
    return { dist: best, target, wall };
  }

  // Дистанция до первого препятствия на луче (для лазерного прицела).
  probe(o, d) {
    return this.playing ? this._cast(o, d).dist : Infinity;
  }

  shoot(o, d) {
    if (!this.playing) return null;
    const { dist, target, wall } = this._cast(o, d);
    if (dist === Infinity) return null;
    const point = new THREE.Vector3().copy(d).multiplyScalar(dist).add(o);

    if (wall) {
      wall.flash = 1;
      this.fx.burst(point, 0xffd070, 7, 2.5, 0.6);
      this.sfx.ricochet();
      return { point, kind: 'wall' };
    }

    const pos = target.mesh.position;
    this.root.remove(target.mesh);
    this.targets.splice(this.targets.indexOf(target), 1);
    this.fx.burst(pos, target.color, 22, 5);
    this.fx.burst(pos, 0xffffff, 6, 7, 0.5);

    if (target.type.bonus) {
      this.lives = Math.min(CFG.lives, this.lives + 1);
      this.sfx.bonus();
      this.fx.popup('+1 LIFE', pos, '#ff7aa8', 1.3);
    } else {
      this.streak++;
      const far = dist > CFG.farBonusDist;
      const pts = Math.round(target.type.pts * this.mult * (far ? 1.5 : 1));
      this.score += pts;
      this.sfx.hit(this.mult);
      this.fx.popup(`+${pts}`, pos, far ? '#ffe14d' : '#ffffff');
    }
    this.haptic(0.5, 60);
    this._hud();
    return { point, kind: 'target' };
  }
}
