import { rng, hash } from './rnd.js';
import { DISTRICT, ZONES, zoneAt, quarter, isNode, groundBase, onPlaces, placeOf } from './citygen.js';
import { yardSpot } from './npc.js';
import { bossSpot } from './robots.js';

// Охота: в каждом районе ходит одна именная машина со своей повадкой. Сперва следы (их три), каждый сужает круг на
// карте; после третьего известно логово. За каждую — своя насадка на оружие, другой такой нет.
// Чистый модуль: места — по зерну, состояние — save.hunt = { район: { f — найдено следов, st: 'on' | 'done', hp, mv } }.

export const HUNT = {
  R: [185, 120, 70],      // радиус круга поиска, пока найдено 0, 1, 2 следа
  see: 2.6, near: 32,     // след найден; рядом со следом — подсказка
  pounce: 8, brood: 5, night: [21, 5],
  flee: [0.62, 0.32],     // беглец уходит, когда здоровья осталось меньше этой доли
  loot: [['gunparts', 3], ['electronics', 2], ['medkit', 1]],
};
export const BEASTS = [
  { name: 'The Lamplighter', kind: 'hunt0', habit: 'night', att: 'att_owl', text: 'It walks its yard only between nine in the evening and five in the morning. By day there is nobody to hunt: use the light to lay your traps.' },
  { name: 'The Lodger', kind: 'hunt1', habit: 'den', att: 'att_hush', text: 'It sits in the dark — in a garage, if there is one — and waits until you are eight steps away. Shoot first, or throw something loud.' },
  { name: 'Echo', kind: 'hunt2', habit: 'voice', att: 'att_coil', text: 'It calls for help in a human voice and stands still while you come. Nobody there needs help.' },
  { name: 'Mother Rust', kind: 'hunt3', habit: 'brood', att: 'att_drum', text: 'Ticks pour out of it when it sees you, and once more when it is half broken. Leave yourself room, or mines.' },
  { name: 'Zero', kind: 'hunt4', habit: 'runner', att: 'att_zero', text: 'It does not fight to the end: hurt, it throws smoke and is gone to another yard. Its wounds stay. Close its way out, or follow it.' },
];
const CLUES = ['Spent casings and a long scratch on the ground', 'Claw marks, and a door torn off its hinges', 'What it left of another machine'];
// Не под деревом и не в кусте: след и логово должны быть видны.
const open = (seed, s) => !quarter(seed, s.qx, s.qz).trees.some((t) => Math.hypot(t.x - s.x, t.z - s.z) < t.r + 1.8);
const cache = new Map();
onPlaces(() => cache.clear());

// План охоты района: { lair: { qx, qz, x, y, z }, clues: [3], rings: [{ x, z, r }] }. mv — сколько раз машина ушла.
export function huntPlan(seed, zone, mv = 0) {
  const ck = `${seed}:${zone}:${mv}`;
  let p = cache.get(ck);
  if (p) return p;
  if (cache.size > 60) cache.clear();
  const r = rng(hash(seed, zone, mv, 0x4a17)), Z = ZONES[zone], cells = [], boss = zone > 1 ? bossSpot(seed, zone) : null;
  for (let qx = DISTRICT.x0; qx <= DISTRICT.x1; qx++) for (let qz = Z.z0; qz <= Z.z1; qz++) if (!(qx === 0 && qz >= -1) && !isNode(qx, qz)) cells.push([qx, qz]);
  const quiet = r.shuffle(cells.filter(([x, z]) => (!placeOf(x, z) || placeOf(x, z) === 'tower') && !(boss && boss.qx === x && boss.qz === z)));
  let lair = null;
  if (BEASTS[zone].habit === 'den') for (const [qx, qz] of quiet) { const g = quarter(seed, qx, qz).garages.find((o) => o.open); if (g) { lair = { qx, qz, x: (g.x0 + g.x1) / 2, y: 0.12, z: g.z0 + 1.7, yaw: 0, garage: true }; break; } }
  for (const [qx, qz] of quiet) { if (lair) break; if (placeOf(qx, qz)) continue; const s = yardSpot(seed, qx, qz, 0x1a1 + mv); if (s && open(seed, s)) lair = { ...s, yaw: r.range(0, 6.28) }; }
  const a = r.range(0, 6.28), rings = HUNT.R.map((R, i) => ({ x: Math.round(lair.x + Math.cos(a + i * 2) * R * 0.5), z: Math.round(lair.z + Math.sin(a + i * 2) * R * 0.5), r: R }));
  const used = [], clues = rings.map((c, i) => {
    const far = [70, 45, 14][i], list = [];
    for (const [qx, qz] of cells) for (let k = 0; k < (i === 2 ? 8 : 2); k++) { const s = yardSpot(seed, qx, qz, 0x2b0 + i * 9 + k); if (s && open(seed, s)) list.push({ s, d: Math.hypot(s.x - c.x, s.z - c.z), l: Math.hypot(s.x - lair.x, s.z - lair.z) }); }
    const free = list.filter((e) => used.every((u) => Math.hypot(u.x - e.s.x, u.z - e.s.z) > 25)), good = free.filter((e) => e.d < c.r - 8 && e.l > far);
    const s = (good.length ? r.pick(good) : free.sort((p1, p2) => p1.d - p2.d)[0]).s;
    // в круге места не нашлось — круг встаёт между следом и логовом
    if (!good.length) { c.x = Math.round((s.x + lair.x) / 2); c.z = Math.round((s.z + lair.z) / 2); c.r = Math.max(c.r, Math.round(Math.hypot(s.x - lair.x, s.z - lair.z) / 2 + 12)); }
    used.push(s);
    return { x: s.x, y: s.y, z: s.z, kind: i, text: CLUES[i], rot: r.range(0, 6.28) };
  });
  cache.set(ck, p = { lair, clues, rings });
  return p;
}
// Ночной ли час для той, что ходит ночью.
export const awake = (zone, hour) => BEASTS[zone].habit !== 'night' || hour >= HUNT.night[0] || hour < HUNT.night[1];
const compass = (dx, dz) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) & 7];

export class Hunt {
  constructor(g) { this.g = g; g.save.hunt = g.save.hunt || {}; this.callT = 3; this.told = {}; }
  get s() { return this.g.save.hunt; }
  plan(z) { return huntPlan(this.g.seed, z, (this.s[z] && this.s[z].mv) || 0); }
  beast(z) { return this.g.robots.list.find((r) => r.hunt === z && !r.dead) || null; }
  // Где искать: круг, пока следов меньше трёх, потом логово.
  at(z) { const s = this.s[z], P = this.plan(z); return s.f < 3 ? { ...P.rings[s.f], y: 0, ring: true } : { ...P.lair, ring: false }; }

  slow() {
    const g = this.g, b = g.body, z = zoneAt(b.z), under = b.y < -1.2;
    if (g.deadT > 0 || under) return;
    // о машине слышно со второго дня, а за проспектом — сразу
    if (!this.s[z] && (z > 0 || g.needs.day >= 2 || g.save.cache)) {
      this.s[z] = { f: 0, st: 'on', hp: 0, mv: 0 }; g.dirty = g.ui.dirty = true;
      g.hud.toast(`People here have a name for one machine: ${BEASTS[z].name}. Find its traces — three of them — and you will find where it lives. QUEST has the hunt.`, 8);
    }
    for (const k of Object.keys(this.s)) this.one(+k, b);
  }
  one(z, b) {
    const g = this.g, s = this.s[z];
    if (s.st !== 'on') return;
    const P = this.plan(z), R = g.robots, L = P.lair, r = this.beast(z);
    if (s.f < 3) {
      const c = P.clues[s.f], d = Math.hypot(c.x - b.x, c.z - b.z);
      if (d < HUNT.see && b.y < 2.4) this.found(z, c);
      else if (d < HUNT.near && this.told[z] !== s.f) { this.told[z] = s.f; g.hud.toast('Fresh scratches on the ground. Something heavy went through this yard — look around.', 5); }
    }
    if (r) {
      s.hp = Math.round(r.hp);
      if (s.f < 3 && Math.hypot(r.x - b.x, r.z - b.z) < 18 && r.state === 'alert') { s.f = 3; g.dirty = g.ui.dirty = true; g.hud.toast(`${BEASTS[z].name}. You found it without its traces.`, 5); }
      if (!awake(z, g.needs.hour) && r.state === 'idle' && Math.hypot(r.x - b.x, r.z - b.z) > 30) R.list = R.list.filter((o) => o !== r);
      return;
    }
    const S = g.city.sites.get(`${L.qx}_${L.qz}`);
    if (!S || S.st !== 'ready' || !awake(z, g.needs.hour) || Math.hypot(L.x - b.x, L.z - b.z) < 14) return;
    const B = BEASTS[z], q = R.make(B.kind, `hunt${z}`, L.x, L.garage ? L.y : groundBase(L.x, L.z), L.z, L.yaw);
    q.hunt = z; q.group = `q${L.qx}_${L.qz}`; q.wander = B.habit === 'night' || B.habit === 'brood' || B.habit === 'runner' ? 11 : 0; q.wait = B.habit === 'den' || B.habit === 'voice';
    if (s.hp > 0) q.hp = Math.min(q.max, s.hp);
    R.list.push(q);
  }
  found(z, c) {
    const g = this.g, s = this.s[z], P = this.plan(z), L = P.lair;
    s.f++; g.dirty = g.ui.dirty = true; g.sfx.done();
    g.hud.toast(s.f < 3 ? `${c.text}. The trail goes ${compass(P.rings[s.f].x - c.x, P.rings[s.f].z - c.z)}: the circle on the map is smaller now.` : `${c.text}, still warm. ${BEASTS[z].name} lives ${Math.round(Math.hypot(L.x - c.x, L.z - c.z) / 5) * 5} m to the ${compass(L.x - c.x, L.z - c.z)}. ${BEASTS[z].text}`, s.f < 3 ? 6 : 10);
  }

  // Повадки: засада, голос, выводок, бегство.
  step(dt) {
    const g = this.g, b = g.body, R = g.robots;
    for (const r of R.list) {
      if (r.hunt === undefined || r.dead) continue;
      const z = r.hunt, s = this.s[z], B = BEASTS[z], d = Math.hypot(r.x - b.x, r.z - b.z);
      if (!s) continue;
      if (r.wait) {
        if (B.habit === 'voice' && d < 85 && (this.callT -= dt) <= 0) {
          this.callT = 6 + Math.random() * 4; g.sfx.shout(0.75 * (1 - d / 90));
          if (!this.told.voice && d < 60) { this.told.voice = 1; g.hud.toast('“Help… please… I am over here.”', 5); }
        }
        if (r.state !== 'idle' || r.hp < r.max * 0.995 && r.hp < (s.hp || r.max) || (d < HUNT.pounce && Math.abs(b.y - r.y) < 2.5 && !g.player.dead)) {
          r.wait = false; r.wander = 9; r.last.x = b.x; r.last.y = b.y; r.last.z = b.z; r.since = 0; R.alert(r); g.sfx.growl(1);
        }
      }
      if (B.habit === 'brood' && r.state === 'alert') { const k = r.hp < r.max * 0.5 ? 2 : 1; if ((s.br || 0) < k) { s.br = k; this.brood(r); } }
      if (B.habit === 'runner' && s.mv < HUNT.flee.length && r.hp < r.max * HUNT.flee[s.mv]) { this.flee(z, r); break; }
    }
  }
  brood(m) {
    const g = this.g, R = g.robots;
    for (let i = 0; i < HUNT.brood; i++) {
      const a = i / HUNT.brood * 6.283, x = m.x + Math.cos(a) * 1.3, y = m.y, z = m.z + Math.sin(a) * 1.3;
      if (!g.city.solids.fits(x, y, z, 0.2, 0.3)) continue;
      const t = R.make('tick', `brood${m.hunt}.${this.s[m.hunt].br}.${i}`, x, y, z, a);
      t.group = m.group; t.wander = 6; t.last = { ...m.last }; R.list.push(t); R.alert(t, true);
    }
    g.sfx.rummage(1); g.hud.toast('Ticks pour out from under its plates', 3);
  }
  flee(z, r) {
    const g = this.g, s = this.s[z];
    s.hp = Math.round(r.hp); s.mv++; g.dirty = g.ui.dirty = true;
    g.robots.list = g.robots.list.filter((o) => o !== r);
    g.smoke(r.x, r.y + 0.8, r.z); g.sfx.wreck(0.5);
    const L = this.plan(z).lair, b = g.body;
    g.hud.toast(`Smoke — and ${BEASTS[z].name} is gone, leaking oil. The trail leads ${Math.round(Math.hypot(L.x - b.x, L.z - b.z) / 10) * 10} m to the ${compass(L.x - b.x, L.z - b.z)}. Its wounds stay.`, 8);
  }
  killed(r) {
    if (r.hunt === undefined || !this.s[r.hunt]) return;
    const g = this.g, z = r.hunt, B = BEASTS[z], s = this.s[z], y = g.city.solids.ground(r.x, r.y + 0.3, r.z, 0.1);
    s.st = 'done'; s.f = 3; s.hp = 0; g.dirty = g.ui.dirty = true;
    [[B.att, 1], ...HUNT.loot].forEach(([id, n], i) => g.city.drop(id, n, r.x + Math.cos(i * 1.6) * 0.45, y, r.z + Math.sin(i * 1.6) * 0.45));
    g.sfx.done(); g.hud.toast(`${B.name} is down. What made it special is on the ground: there is no other like it.`, 8);
  }

  // Следы: C — [царапины с гильзами, дверь, обломки].
  draw(lit, C, head, m, light) {
    for (const k of Object.keys(this.s)) {
      const s = this.s[k];
      if (s.st !== 'on') continue;
      this.plan(+k).clues.forEach((c, i) => {
        if (i > s.f || Math.hypot(c.x - head.x, c.z - head.z) > 60) return;
        m.makeRotationY(c.rot).setPosition(c.x, c.y, c.z); lit.boxes(m.elements, C[i], light(c.x, c.y + 0.3, c.z));
      });
    }
  }
}
