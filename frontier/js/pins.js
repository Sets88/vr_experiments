import { BoxBatch } from '../../engine/js/batch.js';
import { B, BLOCKS, BOXES, DIRS, UNLOADED } from './blocks.js';
import { ITEMS } from './items.js';
import { IconBatch } from './cargo.js';

// Метки входа в мире. В макете завода метка входа — пометка «сюда приходит такой-то предмет и едет туда-то»
// (layout.js INPUT). Когда макет построен, метка остаётся на своём месте значком: видно, какое сырьё куда
// подвести. Места она не занимает: клетка свободна, в неё ставится любая деталь завода (значок тогда висит над
// деталью). Снимают метку киркой или разборщиком: сначала деталь, что стоит в клетке, потом саму метку.
//
// В сохранении — список [x, y, z, предмет, куда едет (0..3)].

export const PINS = {
  max: 600,        // больше меток в мире не хранится (самые старые уходят)
  show: 34,        // значки видны не дальше этого, м
  near: 80,        // столько ближайших рисуется разом
  plate: 0.3,      // высота плашки, в которую целятся киркой, блока
};

const key = (x, y, z) => `${x},${y},${z}`;
const FREE = (id) => id === B.AIR || id === B.WATER || BLOCKS[id]?.shape === 'cross';
const _e = new Float64Array(16);
function pose(x, y, z) {
  _e.fill(0);
  _e[0] = _e[5] = _e[10] = _e[15] = 1;
  _e[12] = x; _e[13] = y; _e[14] = z;
  return _e;
}

export class Pins {
  constructor(game, scene) {
    this.game = game;
    this.map = new Map();         // «x,y,z» → { x, y, z, item, d }
    this.b = new BoxBatch(scene, PINS.near * 6, { glow: true });
    Object.assign(this.b.mesh.material, { transparent: true, opacity: 0.6 });
    this.b.mesh.renderOrder = 5;
    this.icons = new IconBatch(scene, PINS.near, 0.5);
    this.icons.mesh.renderOrder = 6;
    this.aim = null;              // метка под лучом руки: её снимет кирка или разборщик
  }

  load(list) {
    this.map.clear();
    this.aim = null;
    for (const q of list || []) if (Array.isArray(q) && ITEMS[q[3]] && Number.isInteger(q[0]) && Number.isInteger(q[1]) && Number.isInteger(q[2])) this.add(q[0], q[1], q[2], q[3], q[4]);
  }

  save() { return [...this.map.values()].map((p) => [p.x, p.y, p.z, p.item, p.d]); }

  add(x, y, z, item, d) {
    if (!ITEMS[item]) return null;
    const k = key(x, y, z);
    this.map.delete(k);
    if (this.map.size >= PINS.max) this.map.delete(this.map.keys().next().value);
    const p = { x, y, z, item, d: d & 3 };
    this.map.set(k, p);
    return p;
  }

  at(x, y, z) { return this.map.get(key(x, y, z)) || null; }

  remove(p) {
    if (this.aim === p) this.aim = null;
    return this.map.delete(key(p.x, p.y, p.z));
  }

  // Свободна ли клетка метки: в занятой метку не снять — сначала убирают то, что в ней стоит.
  open(p) {
    const id = this.game.world.getBlock(p.x, p.y, p.z);
    return id !== UNLOADED && FREE(id);
  }

  // Метка, в чью плашку (низ клетки) упирается луч из (ox, oy, oz) вдоль (dx, dy, dz) не дальше max: ближайшая или null.
  pick(ox, oy, oz, dx, dy, dz, max) {
    let best = null, bt = max;
    for (const p of this.map.values()) {
      if (Math.abs(p.x + 0.5 - ox) > max + 1 || Math.abs(p.z + 0.5 - oz) > max + 1 || Math.abs(p.y - oy) > max + 1) continue;
      // луч против коробки [x, x+1] × [y, y+plate] × [z, z+1]
      let t0 = 0, t1 = bt, ok = true;
      for (const [o, d, lo, hi] of [[ox, dx, p.x, p.x + 1], [oy, dy, p.y, p.y + PINS.plate], [oz, dz, p.z, p.z + 1]]) {
        if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { ok = false; break; } continue; }
        let a = (lo - o) / d, b = (hi - o) / d;
        if (a > b) { const s = a; a = b; b = s; }
        if (a > t0) t0 = a;
        if (b < t1) t1 = b;
        if (t0 > t1) { ok = false; break; }
      }
      if (!ok || !this.open(p)) continue;
      best = p; bt = t0;
    }
    return best;
  }

  // Снять метку p (киркой или разборщиком): звук, искры, строка на экране.
  take(p) {
    const g = this.game;
    if (!this.remove(p)) return false;
    g.sfx.broke('stone');
    g.hud.msg(`Input mark removed: ${ITEMS[p.item].name}`, '#9ff0c0', 2);
    g.save();
    return true;
  }

  clear() { this.b.begin(); this.b.end(); this.icons.begin(); this.icons.end(); }

  draw(now) {
    const g = this.game, b = this.b, icons = this.icons, w = g.world;
    b.begin(); icons.begin();
    if (g.state === 'play' && this.map.size) {
      const c = g.top.on ? g.top : g.head, R = PINS.show + (g.top.on ? g.top.h : 0);
      let n = 0;
      for (const p of this.map.values()) {
        const dx = p.x + 0.5 - c.x, dz = p.z + 0.5 - c.z;
        if (dx * dx + dz * dz > R * R || Math.abs(p.y - g.head.y) > 24) continue;
        if (++n > PINS.near) break;
        const id = w.getBlock(p.x, p.y, p.z);
        if (id === UNLOADED) continue;
        // в свободной клетке метка лежит на полу; над деталью завода — висит над ней, поменьше
        const free = FREE(id), base = free ? 0.03 : (BOXES[id]?.[4] || 1) + 0.14, s = free ? 1 : 0.6;
        const hot = this.aim === p, k = hot ? 1.6 + Math.sin(now * 8) * 0.3 : 1, e = pose(p.x, p.y, p.z);
        const [ax, az] = DIRS[p.d], sl = Math.abs(ax), sw = Math.abs(az);
        const r = hot ? 1 : 0.3, gr = hot ? 0.5 : 1, bl = hot ? 0.35 : 0.6;
        // плашка, на ней стрелка — куда предмет поедет
        b.put(e, 0.5, base, 0.5, 0.9 * s, 0.04, 0.9 * s, r, gr, bl, 0.45 * k);
        b.put(e, 0.5 - ax * 0.08 * s, base + 0.04, 0.5 - az * 0.08 * s, (sl * 0.46 + 0.14) * s, 0.04, (sw * 0.46 + 0.14) * s, r, gr, bl, 1.2 * k);
        for (let i = 0; i < 3; i++) b.put(e, 0.5 + ax * (0.2 + i * 0.09) * s, base + 0.04, 0.5 + az * (0.2 + i * 0.09) * s, (sl * 0.09 + sw * (0.44 - i * 0.14)) * s, 0.04, (sw * 0.09 + sl * (0.44 - i * 0.14)) * s, r, gr, bl, 1.2 * k);
        icons.add(p.item, p.x + 0.5, p.y + base + 0.52, p.z + 0.5, 1);
      }
    }
    b.end(); icons.end();
  }
}
