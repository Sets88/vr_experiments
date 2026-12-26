import { PLACES, QUARTER, zoneOf } from './citygen.js';
import { T, TY, VIEW } from './tower.js';
import { WHO, havens } from './npc.js';

// Высотка в игре: прибор на крыше, парашют, отметки на карте. План самой башни — tower.js. Чистый модуль.
// save.tower = { f — до какого этажа поднялся, view — до какого часа игры видно с крыши, n — сколько раз смотрел }.

export const VIEW_H = 24;                                    // часов держатся отметки
export const GLIDE = { v: 4.6, sink: 2.5, open: 4 };         // м/с вперёд, вниз; ниже 4 м парашют не раскрыть
export const towerAt = () => { const k = Object.keys(PLACES.list).find((c) => PLACES.list[c] === 'tower'); if (!k) return null; const [qx, qz] = k.split('_').map(Number); return { qx, qz, x: qx * QUARTER, z: qz * QUARTER }; };

export class Lookout {
  constructor(g) { this.g = g; g.save.tower = g.save.tower || { f: -1, view: 0, n: 0 }; this.chute = false; this.yaw = 0; this.at = towerAt(); this.L = this.at ? { k: 'viewer', x: this.at.x + VIEW.x, y: TY(T.n) + 1.25, z: this.at.z + VIEW.z } : null; }
  get s() { return this.g.save.tower; }
  // Видно ли сейчас на карте то, что высмотрел с крыши.
  on() { return this.g.needs.t < this.s.view; }
  inside(b = this.g.body) { const a = this.at; return !!a && b.x > a.x + T.x0 - 2 && b.x < a.x + T.x1 + 2 && b.z > a.z + T.z0 - 1.2 && b.z < a.z + T.z1 + 0.2; }
  floor(b = this.g.body) { return this.inside(b) ? Math.max(0, Math.min(T.n, Math.floor((b.y - TY(0) + 0.6) / T.h))) : -1; }

  pick(o, d, tip = null) {
    const L = this.L;
    if (!L) return null;
    if (tip) return Math.hypot(L.x - tip.x, L.y - tip.y, L.z - tip.z) < 0.28 ? L : null;
    const x = L.x - o.x, y = L.y - o.y, z = L.z - o.z, t = x * d.x + y * d.y + z * d.z;
    return t > 0.05 && t < 2.2 && x * x + y * y + z * z - t * t < 0.06 ? L : null;
  }
  label() { return this.on() ? 'Viewer — everything is on your map' : 'Viewer — look over the city'; }
  use() {
    const g = this.g, s = this.s;
    if (this.on()) { g.hud.toast('Nothing new yet. The map keeps what you saw for a day', 3); return; }
    s.view = g.needs.t + VIEW_H; s.n++;
    const m = g.save.metro, F = g.people.folk; m.near = [0, 1, 2, 3, 4];
    let found = 0;
    for (const who of WHO) { const h = havens(g.seed).get(who); if (h && !F.met(who) && !F.s.known.includes(who) && zoneOf(h.qz) <= Math.max(2, g.save.far || 0)) { F.s.known.push(who); found++; } }
    g.dirty = g.ui.dirty = true; g.sfx.done();
    g.hud.toast(`On your map for a day: patrol routes, the gleaner, the convoy. For good: every metro entrance${found ? ` and smoke from ${found} ${found > 1 ? 'homes' : 'home'}` : ''}.`, 9);
  }

  // Парашют: раскрыть в воздухе. true — раскрылся.
  open() {
    const g = this.g, b = g.body;
    if (this.chute || b.onGround || g.lad || b.hangBy || b.hang.on || b.vy > -1 || !g.bag.has('chute') || b.y - g.city.solids.ground(b.x, b.y, b.z, b.r) < GLIDE.open) return false;
    this.chute = true; this.yaw = g.yaw(); g.sfx.creak('cloth', 1); g.noise(b.x, b.y, b.z, 14, 'step');
    return true;
  }
  close() { this.chute = false; }
  // Сдвиг под куполом за dt: летит туда, куда смотрит голова; стик от себя — быстрее, на себя — почти на месте.
  glide(dt, dx, dz) {
    const b = this.g.body, y = this.g.yaw(); let a = y - this.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); this.yaw += a * Math.min(1, dt * 1.8);
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), f = (dx * fx + dz * fz) / Math.max(dt, 1e-3), v = GLIDE.v * Math.max(0.15, Math.min(1.25, 0.75 + f * 0.25));
    b.vy = Math.max(b.vy, -GLIDE.sink);
    return [fx * v * dt, fz * v * dt];
  }

  slow() {
    const g = this.g, s = this.s, f = this.floor();
    if (f <= s.f) return;
    s.f = f; g.dirty = g.ui.dirty = true;
    if (f === 3) g.hud.toast('The stairs above are gone. A door leads out to a balcony on the east side', 5);
    if (f === 6) g.hud.toast('A wall splits this floor. A ledge runs outside, along the north windows', 5);
    if (f === 8) g.hud.toast('Pitch dark, and no way up but the lift shaft', 5);
    if (f === 12) g.hud.toast('One floor left: the balcony on the west side', 5);
    if (f === T.n) g.hud.toast('The roof. A viewer stands at the north edge, and somebody left a canopy: jump, then press jump again to open it', 9);
  }
}
