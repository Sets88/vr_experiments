import { CFG } from './config.js';
import { clipSeg } from '../../engine/js/cut.js';
import { itp, segSeg, segOut, basis } from './mat.js';
import { frame } from './enemies.js';
import { KNIFE_TIP } from './models.js';

// Заряды пистолетов, стрелы и метательные ножи. Заряд летит медленно — от него можно уйти, его можно отбить
// мечом; солдат, в которого он летит издалека, отпрыгивает, рыцарь подставляет клинок. Стрела быстрая и летит
// по дуге. Нож летит, кувыркаясь, туда, куда его бросила рука; для попаданий он — та же стрела (arrow), только
// помедленнее, и солдат иногда успевает от него отпрыгнуть.
// Отбивание зарядов мечом игрока — в game.js (там клинок делится на шаги взмаха); здесь — полёт и попадания.

const BURN = 2.6;      // столько метров укрытий прожигает один заряд, отбитый мечом игрока
const _a = [0, 0, 0], _b = [0, 0, 0], _la = [0, 0, 0], _lb = [0, 0, 0], _o = [0, 0], _p = [0, 0, 0];
const _ss = segOut();
const _A = { x: 0, y: 0, z: 0 }, _B = { x: 0, y: 0, z: 0 };
const M = new Float64Array(16), _y = [0, 0, 0];
const BOLT_ENEMY = [1, 0.16, 0.1], BOLT_PLAYER = [0.25, 0.85, 1];

export class Shots {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.stuck = [];       // воткнувшиеся стрелы
  }

  clear() { this.list.length = 0; this.stuck.length = 0; }

  bolt(x, y, z, dx, dy, dz, speed, from, owner) {
    const s = { x, y, z, vx: dx * speed, vy: dy * speed, vz: dz * speed, from, owner, life: CFG.boltLife, arrow: false, back: false, hold: false, seen: null };
    this.list.push(s);
    return s;
  }

  arrow(x, y, z, dx, dy, dz, speed) {
    this.list.push({ x, y, z, vx: dx * speed, vy: dy * speed, vz: dz * speed, from: 'player', owner: null, life: 6, arrow: true, back: false, hold: false, seen: null });
  }

  knife(x, y, z, dx, dy, dz, speed) {
    this.list.push({ x, y, z, vx: dx * speed, vy: dy * speed, vz: dz * speed, from: 'player', owner: null, life: 5, arrow: true, knife: true, spin: 0, back: false, hold: false, seen: null });
  }

  // Заряд или стрела игрока, что долетит до человека p раньше чем через t секунд (и пройдёт рядом).
  threat(p, t) {
    let best = null, bt = t;
    for (const s of this.list) {
      if (s.from !== 'player') continue;
      const rx = p.x - s.x, ry = 1.2 - s.y, rz = p.z - s.z, v2 = s.vx * s.vx + s.vy * s.vy + s.vz * s.vz;
      const tt = (rx * s.vx + ry * s.vy + rz * s.vz) / v2;
      if (tt < 0 || tt > bt) continue;
      const mx = rx - s.vx * tt, mz = rz - s.vz * tt;
      if (mx * mx + mz * mz > 0.5) continue;
      bt = tt; best = s;
    }
    return best;
  }

  // Заряд отбит: летит из точки (x, y, z) в сторону d со скоростью speed; теперь он from.
  turn(s, x, y, z, dx, dy, dz, speed, from, owner = s.owner) {
    s.x = x; s.y = y; s.z = z;
    s.vx = dx * speed; s.vy = dy * speed; s.vz = dz * speed;
    s.from = from; s.owner = owner; s.back = true; s.hold = true; s.seen = null;
    s.life = CFG.boltLife;
  }

  update(dt) {
    const g = this.game, list = this.list, en = g.enemies, T = CFG.trooper, head = g.player.head, road = g.road;
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      s.life -= dt;
      if (s.life <= 0) { list.splice(i, 1); continue; }
      if (s.hold) { s.hold = false; continue; }
      if (s.arrow) s.vy -= (s.knife ? CFG.knifeGravity : CFG.arrowGravity) * dt;
      if (s.knife) s.spin += CFG.knifeSpin * dt;
      const nx = s.x + s.vx * dt, ny = s.y + s.vy * dt, nz = s.z + s.vz * dt;
      _a[0] = s.x; _a[1] = s.y; _a[2] = s.z; _b[0] = nx; _b[1] = ny; _b[2] = nz;
      // стены укрытий и земля
      _A.x = s.x; _A.y = s.y; _A.z = s.z; _B.x = nx; _B.y = ny; _B.z = nz;
      let tw = g.road.blocked(_A, _B);
      const wall = tw <= 1 ? g.road.hit : null, wt = tw;
      // заряд, отбитый мечом игрока, прожигает укрытие насквозь и летит дальше — с той его стороны; сил у него —
      // на BURN метров
      let thru = false;
      if (wall && s.from === 'player' && !s.arrow && (s.burnt || 0) < BURN) { thru = true; tw = Infinity; }
      // земля — но не над провалом: туда всё падает молча
      if (ny < 0 && s.y > ny) { const t = s.y / (s.y - ny); if (!road.pitAt(s.z + s.vz * dt * t)) tw = Math.min(tw, t); else if (ny < -CFG.pit.depth) { list.splice(i, 1); continue; } }
      if (Math.abs(nx) > 10 || nz > 6 || nz < -CFG.length - 12) tw = Math.min(tw, 0.5);
      let gone = false;

      if (s.from === 'player') {
        // клинки рыцарей
        for (const b of en.blades) {
          if (Math.abs(b.owner.x - s.x) > 6 || Math.abs(b.owner.z - s.z) > 6) continue;
          if (segSeg(_a, _b, b.a, b.b, _ss) > 0.0081 || _ss.s > tw) continue;
          g.knightDeflect(s, b, _ss.a);
          gone = s.arrow;
          tw = -1;
          break;
        }
        if (tw < 0) { if (gone) list.splice(i, 1); continue; }
        // тела
        let hit = null, ht = tw, hp = null;
        for (const p of en.list) {
          const rx = p.x - s.x, rz = p.z - s.z, dxz = s.vx * s.vx + s.vz * s.vz;
          // солдат решает, прыгать ли: один раз на каждый заряд
          if (p.kind === 'trooper' && (!s.arrow || s.knife) && p.ai.dodgeT <= 0 && !p.down && !p.hop && !(s.seen && s.seen.has(p)) && dxz > 1) {
            const tt = (rx * s.vx + rz * s.vz) / dxz;
            if (tt > 0 && tt < 2.6) {
              const mx = rx - s.vx * tt, mz = rz - s.vz * tt, my = s.y + s.vy * tt;
              if (mx * mx + mz * mz < 0.3 && my > -0.2 && my < 2.1) {
                (s.seen || (s.seen = new Set())).add(p);
                if (tt > T.react && Math.random() < (s.knife ? T.dodgeKnife : s.back ? T.dodgeBack : T.dodge)) {
                  // вбок от линии полёта, в ту сторону, где он уже стоит
                  const l = Math.sqrt(dxz), px = -s.vz / l, pz = s.vx / l, side = mx * px + mz * pz >= 0 ? 1 : -1;
                  en.dodge(p, px * side, pz * side);
                }
              }
            }
          }
          if (rx * rx + rz * rz > 9) continue;
          for (const part of p.parts) {
            if (part.gone) continue;
            itp(_la, part.M, _a[0], _a[1], _a[2]); itp(_lb, part.M, _b[0], _b[1], _b[2]);
            if (clipSeg(part.main, _la[0], _la[1], _la[2], _lb[0], _lb[1], _lb[2], _o) && _o[0] < ht) { ht = _o[0]; hit = p; hp = part; }
          }
        }
        // дрон на пути — раньше, чем человек
        const dr = g.drones.strike(_a, _b, Math.min(1, ht));
        if (dr) {
          g.drones.kill(dr, s.vx * 0.25, 1.5, s.vz * 0.25, true);
          if (s.arrow) { list.splice(i, 1); continue; }
          hit = null;
        }
        if (hit) {
          const x = s.x + s.vx * dt * ht, y = s.y + s.vy * dt * ht, z = s.z + s.vz * dt * ht;
          g.shotKill(hit, hp, s, x, y, z);
          // стрела и нож остаются в теле; заряд прожигает его насквозь и летит дальше
          if (s.arrow) { list.splice(i, 1); continue; }
        }
      } else if (g.state === 'play') {
        // игрока заряд задевает только в шлем: мимо головы — сквозь тело — пролетает дальше
        const ex = _b[0] - _a[0], ey = _b[1] - _a[1], ez = _b[2] - _a[2], hx = head[0] - _a[0], hy = head[1] - _a[1], hz = head[2] - _a[2];
        const ht = Math.max(0, Math.min(1, (hx * ex + hy * ey + hz * ez) / (ex * ex + ey * ey + ez * ez || 1)));
        const qx = hx - ex * ht, qy = hy - ey * ht, qz = hz - ez * ht;
        if (qx * qx + qy * qy + qz * qz < CFG.headR * CFG.headR && ht <= tw) {
          g.hurt(CFG.boltDmg, s.vx, s.vz);
          list.splice(i, 1);
          continue;
        }
      }
      if (thru) {
        // укрытие — первое на пути (до него заряд никого не задел и никуда не упёрся)
        const l = Math.hypot(s.vx, s.vy, s.vz) || 1, k = 8 / l;
        const ax = s.x + s.vx * dt * wt - s.vx * 0.05 / l, ay = s.y + s.vy * dt * wt - s.vy * 0.05 / l, az = s.z + s.vz * dt * wt - s.vz * 0.05 / l;
        const bx = ax + s.vx * k, by = ay + s.vy * k, bz = az + s.vz * k;
        if (clipSeg(wall.main, ax, ay, az, bx, by, bz, _o)) {
          g.burn(wall, ax, ay, az, bx, by, bz, 0.045, true, true, true, 2.2);
          const t = _o[1] + 0.004;
          s.x = ax + (bx - ax) * t; s.y = ay + (by - ay) * t; s.z = az + (bz - az) * t;
          s.burnt = (s.burnt || 0) + (_o[1] - _o[0]) * 8;
          _p[0] = ax; _p[1] = ay; _p[2] = az;
          g.spark(_p, 0x7fdcff, 5, 2.5);
          continue;
        }
      }
      if (tw <= 1) {
        const x = s.x + s.vx * dt * tw, y = Math.max(0.01, s.y + s.vy * dt * tw), z = s.z + s.vz * dt * tw;
        _p[0] = x; _p[1] = y; _p[2] = z;
        if (s.arrow) {
          const l = Math.hypot(s.vx, s.vy, s.vz) || 1;
          this.stuck.push({ x, y, z, dx: s.vx / l, dy: s.vy / l, dz: s.vz / l, t: 40, knife: !!s.knife });
          if (this.stuck.length > 30) this.stuck.shift();
          g.sfx.thunk();
        } else {
          g.spark(_p, s.from === 'player' ? 0x7fdcff : 0xff5030, 5, 2.5);
          // на стене остаётся ожог
          if (wall && tw === wt) g.burn(wall, s.x - s.vx * 0.01, s.y - s.vy * 0.01, s.z - s.vz * 0.01, x + s.vx * 0.004, y + s.vy * 0.004, z + s.vz * 0.004, 0.03, true, false, false);
        }
        list.splice(i, 1);
        continue;
      }
      s.x = nx; s.y = ny; s.z = nz;
    }
    for (let i = this.stuck.length - 1; i >= 0; i--) if ((this.stuck[i].t -= dt) <= 0) this.stuck.splice(i, 1);
  }

  // Заряды — короткими светящимися стержнями вдоль полёта (в пачку клинков), стрелы — в пачку стрел, ножи — в
  // пачку ножей: в полёте нож кувыркается (остриё ходит по кругу в вертикальной плоскости полёта), воткнувшийся
  // торчит остриём туда, куда летел.
  draw(blades, arrows, knives) {
    for (const s of this.list) {
      const l = Math.hypot(s.vx, s.vy, s.vz) || 1;
      if (s.knife) {
        const dx = s.vx / l, dy = s.vy / l, dz = s.vz / l, c = Math.cos(s.spin), sn = Math.sin(s.spin);
        // u — перпендикуляр к полёту в вертикальной плоскости
        let ux = -dx * dy, uy = 1 - dy * dy, uz = -dz * dy;
        const ul = Math.hypot(ux, uy, uz);
        if (ul < 1e-3) { ux = 1; uy = 0; uz = 0; } else { ux /= ul; uy /= ul; uz /= ul; }
        _y[0] = dx * c + ux * sn; _y[1] = dy * c + uy * sn; _y[2] = dz * c + uz * sn;
        _a[0] = s.x - _y[0] * 0.08; _a[1] = s.y - _y[1] * 0.08; _a[2] = s.z - _y[2] * 0.08;
        knives.put(frame(M, _a, _y));
        continue;
      }
      if (s.arrow) { arrows.put(along(M, s.x, s.y, s.z, s.vx / l, s.vy / l, s.vz / l)); continue; }
      const k = 0.42 / l;
      _a[0] = s.x - s.vx * k; _a[1] = s.y - s.vy * k; _a[2] = s.z - s.vz * k; _b[0] = s.x; _b[1] = s.y; _b[2] = s.z;
      blades.blade(_a, _b, s.from === 'player' && !s.back ? BOLT_PLAYER : BOLT_ENEMY, 1.25);
    }
    for (const s of this.stuck) {
      if (!s.knife) { arrows.put(along(M, s.x, s.y, s.z, s.dx, s.dy, s.dz)); continue; }
      const k = KNIFE_TIP - 0.05;
      _a[0] = s.x - s.dx * k; _a[1] = s.y - s.dy * k; _a[2] = s.z - s.dz * k;
      _y[0] = s.dx; _y[1] = s.dy; _y[2] = s.dz;
      knives.put(frame(M, _a, _y));
    }
  }
}

// Матрица: начало в точке, ось −Z вдоль (dx, dy, dz) — «нос» предмета смотрит по полёту.
export function along(e, x, y, z, dx, dy, dz) {
  const zx = -dx, zy = -dy, zz = -dz;
  let xx, xy, xz;
  if (Math.abs(zy) < 0.95) { xx = zz; xy = 0; xz = -zx; } else { xx = 1; xy = 0; xz = 0; }
  const l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  return basis(e, xx, xy, xz, zy * xz - zz * xy, zz * xx - zx * xz, zx * xy - zy * xx, zx, zy, zz, x, y, z);
}
