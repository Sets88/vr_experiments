import * as THREE from 'three';
import { compile } from '../../engine/js/batch.js';
import { Sabotage, SAB, SITES, siteGuard, turn } from './sabotage.js';
import { convoyDay, convoyZone, convoyKinds, zoneName } from './convoy.js';
import { groundBase } from './citygen.js';

// Узлы связи и склады машин в игре (правила — sabotage.js): преграды, охрана, вид, взрывы, карточки.

const _m = new THREE.Matrix4(), _p = new THREE.Vector3();
const STEEL = 0x4a525c, DARK = 0x23272d, PLATE = 0x6a727c, HAZ = 0xd9a02a, BURNT = 0x1a1816, RUST = 0x5a4334;

// Узел связи: ящик связи на плите и мачта за ним; высота — 11 м, видно над крышами малых домов.
function mast() {
  const L = [[0, 0.06, 0, 2.6, 0.12, 2.6, 0x6e6f70], [0, 0.85, 0, 1.1, 1.46, 0.8, STEEL], [0, 1.62, 0, 1.24, 0.08, 0.94, DARK], [0, 0.95, 0.41, 0.8, 0.9, 0.03, PLATE], [0, 0.42, 0.415, 0.9, 0.1, 0.03, HAZ], [0.66, 0.5, 0, 0.2, 0.7, 0.4, DARK]];
  const H = 11, w = 0.32;
  for (const [x, z] of [[-w, -0.8 - w], [w, -0.8 - w], [-w, -0.8 + w], [w, -0.8 + w]]) L.push([x, H / 2, z, 0.08, H, 0.08, PLATE]);
  for (let y = 1; y < H; y += 1.25) { L.push([0, y, -0.8 - w, 0.64, 0.05, 0.05, STEEL], [0, y, -0.8 + w, 0.64, 0.05, 0.05, STEEL], [-w, y + 0.6, -0.8, 0.05, 0.05, 0.64, STEEL], [w, y + 0.6, -0.8, 0.05, 0.05, 0.64, STEEL]); }
  L.push([0, 9.2, -0.3, 0.9, 0.9, 0.12, 0xb8bec4], [0, 9.2, -0.18, 0.1, 0.1, 0.3, DARK], [0.62, 7.6, -0.8, 0.12, 1.1, 0.3, 0xb8bec4], [-0.62, 7.6, -0.8, 0.12, 1.1, 0.3, 0xb8bec4], [0, H + 0.6, -0.8, 0.04, 1.3, 0.04, DARK]);
  return compile(L);
}
function mastDown() {
  const L = [[0, 0.06, 0, 2.6, 0.12, 2.6, 0x3a3836], [0, 0.32, 0, 1.1, 0.42, 0.8, BURNT], [0.5, 0.62, 0.1, 0.12, 0.3, 0.5, RUST], [-0.9, 0.2, 0.7, 0.6, 0.06, 0.5, BURNT], [0.9, 0.16, 0.9, 0.5, 0.1, 0.4, RUST]];
  // мачта лежит рядом с плитой
  for (const [y, z] of [[0.16, -1.1], [0.16, -0.5], [0.72, -1.1], [0.72, -0.5]]) L.push([1.1, y, z, 3.8, 0.08, 0.08, PLATE]);
  for (let x = -0.6; x < 3; x += 0.8) L.push([x, 0.44, -1.1, 0.05, 0.6, 0.05, STEEL], [x + 0.4, 0.72, -0.8, 0.05, 0.05, 0.6, STEEL]);
  for (const [x, z] of [[-0.32, -1.12], [0.32, -1.12], [0.32, -0.48]]) L.push([x, 0.55, z, 0.08, 0.9, 0.08, RUST]);
  return compile(L);
}
// Склад машин: площадка, навес на четырёх столбах, посты зарядки и машины под ними.
const PARTS = SITES.depot.parts;
function shed() {
  const L = [[0, 0.05, 0, 8.6, 0.1, 5.2, 0x55585c], [0, 0.105, -2.35, 8.4, 0.012, 0.16, HAZ], [0, 0.105, 2.45, 8.4, 0.012, 0.16, HAZ], [0, 3.12, 0.3, 8.8, 0.12, 4.6, STEEL], [0, 3.0, 2.5, 8.8, 0.24, 0.1, DARK], [0, 3.0, -1.95, 8.8, 0.24, 0.1, HAZ]];
  for (const x of [-4.2, 4.2]) for (const z of [-1.85, 2.4]) L.push([x, 1.55, z, 0.14, 3.0, 0.14, DARK]);
  return compile(L);
}
function post(on) {
  if (!on) return compile([[0, 0.24, 0, 0.7, 0.3, 0.6, BURNT], [0.1, 0.5, 0.1, 0.16, 0.5, 0.12, RUST], [-0.5, 0.14, -0.5, 0.4, 0.08, 0.5, BURNT], [0.1, 0.3, -1.7, 0.7, 0.42, 0.9, BURNT], [-0.1, 0.55, -1.8, 0.4, 0.2, 0.4, RUST]]);
  const L = [[0, 0.85, 0, 0.7, 1.5, 0.5, PLATE], [0, 1.63, 0, 0.78, 0.08, 0.58, DARK], [0, 0.5, -0.26, 0.5, 0.3, 0.03, DARK], [0, 0.22, 0, 0.76, 0.12, 0.56, HAZ]];
  // спящая машина: корпус на поджатых ногах, кабель от поста
  L.push([0, 0.95, -1.75, 0.72, 0.62, 0.6, STEEL], [0, 1.4, -1.8, 0.4, 0.26, 0.36, DARK], [0, 1.12, -2.07, 0.5, 0.2, 0.05, PLATE]);
  for (const s of [-1, 1]) L.push([s * 0.26, 0.4, -1.75, 0.18, 0.6, 0.3, DARK], [s * 0.48, 0.9, -1.78, 0.14, 0.66, 0.2, PLATE]);
  L.push([0, 1.2, -0.8, 0.05, 0.05, 1.3, 0x17191c]);
  return compile(L);
}
const M = { comm: mast(), commDown: mastDown(), shed: shed(), post: post(true), postDown: post(false) };
// Преграды [x0, x1, y0, y1, z0, z1] от середины.
const BOX = {
  comm: [[-0.6, 0.6, 0, 1.66, -0.45, 0.45], [-0.4, 0.4, 0, 11, -1.2, -0.42]],
  commDown: [[-0.6, 0.6, 0, 0.55, -0.45, 0.45], [-0.8, 3, 0, 0.76, -1.16, -0.46]],
  roof: [[-4.4, 4.4, 3.06, 3.18, -2, 2.6], [-4.3, -4.1, 0, 3.06, -1.95, -1.75], [4.1, 4.3, 0, 3.06, -1.95, -1.75], [-4.3, -4.1, 0, 3.06, 2.3, 2.5], [4.1, 4.3, 0, 3.06, 2.3, 2.5]],
  post: [[-0.4, 0.4, 0, 1.67, -0.3, 0.3], [-0.5, 0.5, 0, 1.5, -2.1, -1.45]],
};

export class Sites {
  constructor(game) {
    const g = this.g = game;
    g.save.sab = g.save.sab || {};
    this.sab = new Sabotage({ now: () => g.needs.t, quiet: () => !!g.robots.quiet, robots: g.robots, player: g.player, event: (k, S, d) => this.event(k, S, d) }, g.save.sab, g.seed);
    this.on = new Map();      // id → какие преграды стоят (ключ состояния)
    this.near = '';
  }

  // Ключ состояния: какие цели целы.
  look(S) { return this.sab.down(S.id) ? '-' : this.sab.of(S.id).hp.map((h) => (h > 0 ? 1 : 0)).join(''); }

  // Преграды рядом с игроком — по состоянию постройки.
  solids() {
    const g = this.g, b = g.body, so = g.city.solids;
    for (const S of this.sab.sites) {
      const own = `sab:${S.id}`, key = Math.hypot(S.x - b.x, S.z - b.z) < 170 ? this.look(S) : '';
      if ((this.on.get(S.id) || '') === key) continue;
      so.remove(own); this.on.set(S.id, key); so.ver++;
      if (!key) continue;
      const put = (list, du = 0, dv = 0) => { for (const [u0, u1, y0, y1, v0, v1] of list) { const [xa, za] = turn(S.rot, u0 + du, v0 + dv), [xb, zb] = turn(S.rot, u1 + du, v1 + dv); so.add({ x0: S.x + Math.min(xa, xb), x1: S.x + Math.max(xa, xb), y0: S.y + y0, y1: S.y + y1, z0: S.z + Math.min(za, zb), z1: S.z + Math.max(za, zb), own }); } };
      if (S.kind === 'comm') put(key === '-' ? BOX.commDown : BOX.comm);
      else { put(BOX.roof); PARTS.forEach(([u, v], i) => { if (key[i] === '1') put(BOX.post, u, v); }); }
      // кто из дворовых машин родился на этом месте — в сторону
      const R = SITES[S.kind].R + 0.4;
      for (const r of g.robots.list) { const d = Math.hypot(r.x - S.x, r.z - S.z); if (r.squad || r.d.fly || r.state !== 'idle' || d > R || r.y > S.y + 1) continue; const a = d > 0.1 ? Math.atan2(r.z - S.z, r.x - S.x) : 0; r.x = r.home.x = S.x + Math.cos(a) * R; r.z = r.home.z = S.z + Math.sin(a) * R; }
    }
  }

  // Охрана: стоит, когда построен двор и постройка цела; убитые не возвращаются, пока её не починят.
  guards() {
    const g = this.g, R = g.robots;
    for (const S of this.sab.sites) {
      const e = g.city.sites.get(`${S.qx}_${S.qz}`);
      if (!e || e.st !== 'ready' || this.sab.down(S.id)) continue;
      const kinds = SITES[S.kind].guards[S.zone], n = this.sab.of(S.id).n;
      kinds.forEach((kind, i) => {
        const id = `sb:${S.id}.${n}.${i}`;
        if (R.dead.has(id) || R.list.some((r) => r.id === id)) return;
        const p = siteGuard(S, i, kinds.length), r = R.make(kind, id, p.x, groundBase(p.x, p.z), p.z, p.yaw);
        r.wander = 4; r.group = `q${S.qx}_${S.qz}`;
        R.list.push(r);
      });
    }
  }

  blast(x, y, z, r, dmg) { this.sab.blast(x, y, z, r, dmg); }

  event(kind, S, d) {
    const g = this.g, name = SITES[S.kind].name;
    g.dirty = true; g.ui.dirty = true;
    if (kind === 'part') { _p.set(d.x, d.y, d.z); g.fx.burst(_p, 0x6fc8ff, 26, 6, 0.8); g.fx.burst(_p, 0x3a3a3a, 14, 2, 1.4); g.sfx.zap(1); if (S.kind === 'depot') { const n = this.sab.of(S.id).hp.filter((h) => h > 0).length; if (n) g.hud.toast(`A charging post is gone — ${n} left`, 4); } return; }
    if (kind === 'hit') { if (S.kind === 'comm') g.hud.toast('The comm box is cracked — one more', 3); return; }
    if (kind === 'fixed') { this.solids(); this.guards(); if (g.people.radioOn()) g.hud.toast(`Radio: the ${name.toLowerCase()} in ${zoneName(S.zone)} is working again`, 5); return; }
    // взорвана
    this.solids();
    SITES[S.kind].loot.forEach(([id, n], i, L) => { const a = (i / L.length) * 6.283, q = SITES[S.kind].R + 0.5, x = S.x + Math.cos(a) * q, z = S.z + Math.sin(a) * q; g.city.drop(id, n, x, groundBase(x, z), z); });
    g.sfx.done(); g.qTarget = g.questTarget();
    const rows = S.kind === 'comm' ? [`For two days nobody in ${zoneName(S.zone)} answers a call for backup.`] : [`The next convoy goes out at half strength.`];
    if (!d.quiet) rows.push(`${zoneName(S.zone)}: more patrols on the streets for a day.`);
    g.hud.card({ title: `${name} destroyed`, color: '#ff9a5a', rows: d.quiet ? ['Nobody is left to call, and nobody to send.'] : rows, foot: S.kind === 'comm' ? 'The machines will put it back up' : 'The machines rebuild it after that convoy' }, 8);
  }

  // Раз в полсекунды.
  slow() {
    const g = this.g, b = g.body, sab = this.sab;
    if (g.deadT > 0) return;
    sab.step(); this.solids(); this.guards();
    this.near = '';
    for (const S of sab.sites) {
      const d = Math.hypot(S.x - b.x, S.z - b.z);
      if (d > SAB.see) continue;
      // заметил: видно с улицы, а не сквозь дома
      if (!g.save.sab.seen.includes(S.id) && this.visible(S, d)) {
        sab.see(S.id); g.dirty = true; g.ui.dirty = true; g.sfx.click();
        g.hud.toast(S.kind === 'comm' ? 'A comm node: the machines here call for help through it. Bullets do nothing — a charge against the box does. Stand next to it to listen in.' : 'A machine depot: convoys are fitted out here. Three charging posts, and only explosives break them.', 8);
      }
      if (S.kind === 'comm' && d < SAB.tap && !sab.down(S.id) && Math.abs(b.y - S.y) < 1.5) { this.near = S.id; this.listen(S); }
    }
  }
  visible(S, d) {
    if (d < 12) return true;
    const b = this.g.body, y0 = b.y + 1.6, y1 = S.y + (S.kind === 'comm' ? 8 : 2), l = Math.hypot(S.x - b.x, y1 - y0, S.z - b.z), hit = this.g.city.solids.ray(b.x, y0, b.z, (S.x - b.x) / l, (y1 - y0) / l, (S.z - b.z) / l, l, true);
    return hit > l - 6;
  }

  // Узел связи прослушан: ближайший конвой и склад района — на карту. Раз в день.
  listen(S) {
    const g = this.g, s = g.save.sab, day = g.needs.day, stray = !!g.robots.quiet;
    if (s.heard === `${S.id}.${day}` || g.robots.list.some((r) => !r.dead && r.state === 'alert')) return;
    s.heard = `${S.id}.${day}`;
    let next = null;
    for (let k = day; k <= day + SAB.ahead && !next; k++) if (convoyDay(g.seed, k, stray) && !(k === day && (g.people.s.convoy === day || g.needs.hour >= 14))) next = k;
    const rows = [];
    if (next) {
      const own = g.people.s.cv && g.people.s.cv.day === next ? g.people.s.cv.zone : convoyZone(g.seed, next, g.save.far || 0);
      s.tap = { day: next, zone: own, stray };
      const n = convoyKinds(own, next, stray, s.weak).length;
      rows.push(`Next convoy: day ${next}${next === day ? ', today' : next === day + 1 ? ', tomorrow' : ''}, after two — the ${zoneName(own)} avenue.`, `${n} machines.`);
    } else rows.push('No convoy is due for a while.');
    const dep = this.sab.get(`m${S.zone}`);
    if (dep && this.sab.see(dep.id)) rows.push('The depot of this district is on your map.');
    g.sfx.done(); g.dirty = true; g.ui.dirty = true;
    g.hud.card({ title: 'You listen in', color: '#7fd4ff', rows, foot: 'on the map' }, 9);
  }
  // Что узел связи рассказал о дне day: { day, zone, stray } или null.
  tapped(day) { const t = this.g.save.sab.tap; return t && t.day === day ? t : null; }

  known(S) { return this.g.save.sab.seen.includes(S.id) || (S.kind === 'comm' && this.g.people.folk.has('routes')); }
  // Подпись под картой: что сейчас с районом.
  left(S) { const q = this.sab.s.st[S.id]; return q && q.until > 0 ? Math.max(0, Math.ceil(q.until - this.g.needs.t)) : 0; }

  // near — обычные коробки, far — упрощённые (без фасок): для того, что дальше 40 м.
  draw(near, far, glow, light, time, head) {
    for (const S of this.sab.sites) {
      const d = Math.hypot(S.x - head.x, S.z - head.z), down = this.sab.down(S.id);
      if (d > (S.kind === 'comm' && !down ? 220 : 110)) continue;
      const k = light(S.x, S.y + 1.5, S.z + 1.5), lit = d > 40 ? far : near;
      _m.makeRotationY(S.rot * Math.PI / 2).setPosition(S.x, S.y, S.z);
      if (S.kind === 'comm') {
        lit.boxes(_m.elements, down ? M.commDown : M.comm, k);
        if (down) continue;
        const bl = time % 1.6 < 0.5 ? 1.6 : 0.25;
        glow.put(_m.elements, 0, 11.35, -0.8, 0.22, 0.22, 0.22, 1, 0.16, 0.1, bl);
        if (d < 40) for (let i = 0; i < 4; i++) glow.put(_m.elements, -0.24 + i * 0.16, 1.2, 0.43, 0.06, 0.03, 0.01, 0.35, 0.8, 1, Math.sin(time * (5 + i * 3) + i) > 0 ? 1.1 : 0.2);
        continue;
      }
      lit.boxes(_m.elements, M.shed, k);
      const hp = down ? [0, 0, 0] : this.sab.of(S.id).hp;
      PARTS.forEach(([u, v], i) => {
        const [x, z] = turn(S.rot, u, v), px = S.x + x, pz = S.z + z;
        _m.makeRotationY(S.rot * Math.PI / 2).setPosition(px, S.y, pz);
        lit.boxes(_m.elements, hp[i] > 0 ? M.post : M.postDown, k);
        if (hp[i] > 0 && d < 60) { glow.put(_m.elements, 0, 1.3, -0.26, 0.4, 0.05, 0.01, 0.3, 1, 0.55, 0.6 + 0.4 * Math.sin(time * 2 + i)); glow.put(_m.elements, 0, 1.42, -1.99, 0.22, 0.03, 0.01, 1, 0.6, 0.2, 0.35 + 0.25 * Math.sin(time * 1.3 + i * 2)); }
      });
    }
  }
}
