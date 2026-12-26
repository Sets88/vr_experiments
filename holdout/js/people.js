import * as THREE from 'three';
import { compile } from '../../engine/js/batch.js';
import { FOLK, WHO, JOBS, TRADE, STORY, STASH, RADIO, Folk, havens, standAt, jobPlace, guardAt, stashSpot, radioJob, needText } from './npc.js';
import { CONVOY, convoyDay, convoyZone, convoyKinds, convoyHeading, convoySquad, cargoLoot, zoneName } from './convoy.js';
import { view } from './talk.js';
import { ITEMS, QITEMS, isQuest } from './items.js';
import { rollGun, maxShots, PROPS, propCount } from './guns.js';
import { BLUEPRINTS } from './craft.js';
import { openings } from './shelter.js';
import { toWorldX, toWorldZ, footprint, groundBase, USES, AVENUES, zoneAt } from './citygen.js';
import { floorY, WALL_EXT } from './consts.js';
import { hash } from './rnd.js';

// Выжившие в мире (правила — npc.js, реплики — talk.js): люди в своих квартирах, приметы их укрытий, разговор,
// награды; машины у мест заданий, просьбы по радио, колонна на проспекте, чужие тайники.

const _m = new THREE.Matrix4(), _h = new THREE.Matrix4(), _r = new THREE.Matrix4(), _v = new THREE.Vector3();
const IDENT = new THREE.Matrix4().elements;
const TALK_R = 2.6;       // с такого расстояния можно заговорить

// Человек из коробок, начало — между ступнями, лицо — к −z. Голова — отдельно (поворачивается к игроку).
function bodyModel(L) {
  const shoe = 0x2a2724;
  return compile([
    [-0.1, 0.04, -0.03, 0.11, 0.08, 0.26, shoe], [0.1, 0.04, -0.03, 0.11, 0.08, 0.26, shoe],
    [-0.1, 0.46, 0, 0.14, 0.8, 0.16, L.trousers], [0.1, 0.46, 0, 0.14, 0.8, 0.16, L.trousers],
    [0, 0.9, 0, 0.36, 0.16, 0.2, L.trousers],
    [0, 1.2, 0, 0.42, 0.54, 0.25, L.coat], [0, 0.88, 0, 0.44, 0.22, 0.27, L.coat],
    [0, 1.2, -0.126, 0.02, 0.5, 0.005, 0x1c1d20], [0, 1.47, 0, 0.27, 0.08, 0.21, L.scarf],
    [-0.27, 1.16, 0, 0.11, 0.56, 0.13, L.coat], [0.27, 1.16, 0, 0.11, 0.56, 0.13, L.coat],
    [-0.27, 0.84, -0.01, 0.08, 0.1, 0.09, L.skin], [0.27, 0.84, -0.01, 0.08, 0.1, 0.09, L.skin],
    [0, 1.535, 0, 0.09, 0.07, 0.09, L.skin, 'y'],
  ]);
}
function headModel(L) {
  return compile([
    [0, 0.12, 0, 0.19, 0.23, 0.21, L.skin, 'o'], [0, 0.205, 0.015, 0.2, 0.08, 0.2, L.hair, 'o'], [0, 0.14, 0.07, 0.19, 0.16, 0.08, L.hair],
    [-0.045, 0.135, -0.1, 0.028, 0.02, 0.012, 0x1c1d20], [0.045, 0.135, -0.1, 0.028, 0.02, 0.012, 0x1c1d20], [0, 0.1, -0.11, 0.028, 0.05, 0.03, L.skin],
  ]);
}
const MODELS = Object.fromEntries(WHO.map((w) => [w, { body: bodyModel(FOLK[w].look), head: headModel(FOLK[w].look) }]));
export const manModel = (look) => ({ body: bodyModel(look), head: headModel(look) });      // человек не из списка (events.js)
const PAINT = 0xe9e6dd, BOARD = 0x7d5a33, BOARD2 = 0xa67c49;

export class People {
  constructor(game) {
    this.g = game;
    game.save.npc = game.save.npc || {};
    this.folk = new Folk(game.save.npc, game.seed);
    this.at = new Map();          // who → { x, y, z, yaw, head, hx, door, plan, unit, b }
    this.yaw = {}; this.head = {};
    this.hello = new Set();
  }

  get s() { return this.folk.s; }
  // С крыши высотки видно то же, что слышно по радио, — сутки.
  seesAll() { return this.radioOn() || !!(this.g.lookout && this.g.lookout.on()); }
  radioOn() { const hm = this.g.home; return !!hm.s && hm.has('radio'); }

  // Где живёт выживший: место в квартире и вход в подъезд. Считается один раз, по плану дома.
  where(who) {
    let a = this.at.get(who);
    if (a) return a;
    const h = havens(this.g.seed).get(who);
    if (!h) return null;
    const plan = this.g.city.town.plan(h.bid), unit = plan ? plan.byKey.get(h.key) : null;
    if (!unit) return null;
    const st = standAt(plan, unit), b = plan.b, sec = plan.secs[unit.sec];
    a = { ...st, plan, unit, b, key: h.key, ex: toWorldX(b, sec.uc, b.D + 1.2), ez: toWorldZ(b, sec.uc, b.D + 1.2), sec, ops: openings(plan, unit), f: unit.f, num: unit.num, many: plan.secs.length > 1 };
    this.at.set(who, a);
    this.yaw[who] = st.yaw; this.head[who] = 0;
    return a;
  }

  // Цель для карты и столба света: как к тайнику — с улицы подъезд, в доме — сама квартира.
  homeOf(who, goal) {
    const a = this.where(who), b = this.g.body;
    if (!a) return null;
    const w = this.g.city.where(b.x, b.y + 1, b.z);
    const label = `${FOLK[who].name} — apartment ${a.num}, floor ${a.f + 1}`;
    if (!(w && w.plan.b.id === a.b.id)) return { x: a.ex, y: floorY(0), z: a.ez, label: `${label}${a.many ? ' — this entrance' : ''}`, goal };
    return { x: a.x, y: a.y, z: a.z, label, goal };
  }

  ctx() { const g = this.g; return { count: (id) => g.bag.count(id), has: (id) => g.bag.has(id), dead: (id) => g.robots.dead.has(id), did: (J) => (J.kind === 'convoy' ? (this.s.hauls || 0) > 0 : (g.save.sab.blown[J.site] || 0) > 0) }; }

  // ------------------------------------------------------------------ шаг (раз в полсекунды)

  slow() {
    const g = this.g, b = g.body, f = this.folk, nd = g.needs;
    if (g.deadT > 0) return;
    // первая встреча: вошёл в квартиру выжившего — он заговаривает сам
    for (const who of WHO) {
      const a = this.at.get(who) || (Math.hypot(havens(g.seed).get(who).qx * 96 - b.x, havens(g.seed).get(who).qz * 96 - b.z) < 120 ? this.where(who) : null);
      if (!a || f.met(who) || this.hello.has(who)) continue;
      if (Math.hypot(a.x - b.x, a.z - b.z) < 3.4 && Math.abs(a.y - b.y) < 1.5 && !g.ui.open) { this.hello.add(who); this.talk(who); }
    }
    this.guards();
    // отнести припасы по просьбе: у двери подъезда, если всё с собой
    const R = this.s.radio, J = R.job && !R.job.done ? radioJob(g.seed, R.job.n) : null;
    if (J && J.kind === 'deliver' && Math.hypot(J.to.x - b.x, J.to.z - b.z) < 2.6 && Math.abs(J.to.y - b.y) < 2) {
      if (Object.entries(J.need).every(([id, n]) => g.bag.count(id) >= n)) {
        for (const [id, n] of Object.entries(J.need)) g.bag.take(id, n);
        f.delivered(); g.sfx.done(); g.dirty = true; g.ui.dirty = true;
        g.hud.toast(`You leave ${needText(J.need)} at the door. Somebody whispers thanks through it. Report on the radio at home.`, 7);
      } else if (!this.nagT || g.time > this.nagT) { this.nagT = g.time + 20; g.hud.toast(`They asked for ${needText(J.need)} — you do not have it all`, 4); }
    }
    // радио: утренняя просьба; в день колонны — предупреждение
    const radio = this.radioOn(), nj = f.radioStep(nd.day, nd.hour, radio);
    if (nj) { g.sfx.done(); g.hud.card({ title: 'Radio', color: '#7fd4ff', rows: [nj.ask], foot: 'QUEST in the menu · marked on the map' }, 9); g.dirty = true; this.guards(); }
    const cv = radio && nd.hour >= RADIO.warnHour && nd.hour < RADIO.convoyHour && this.s.warned !== nd.day ? this.convoyPlan() : null;
    if (cv) {
      this.s.warned = nd.day; g.dirty = true;
      g.hud.card({ title: 'Radio', color: '#ff9a5a', rows: cv.stray ? [`"…something still moves on the ${zoneName(cv.zone)} avenue.`, 'Hardly an escort. It answers to nobody."'] : [`"…${cv.weak ? 'a thin convoy' : 'convoy'} on the ${zoneName(cv.zone)} avenue after two,`, `heading ${cv.heading}. Repeat: stay off the avenue."`],
        foot: `${cv.n} machines, ${cv.haulers > 1 ? `${cv.haulers} haulers` : 'a hauler'} · north side of the avenue · on the map` }, 9);
    }
    this.convoy();
    // чужой тайник: подошёл — метка гаснет
    for (const st of this.s.stash) if (!st.done && Math.hypot(st.x - b.x, st.z - b.z) < 2.5 && Math.abs(st.y - b.y) < 2) { st.done = true; g.dirty = true; g.sfx.done(); g.hud.toast(`${st.label}: take what you can carry`, 4); }
  }

  // Машины у мест заданий: встают, когда построен их двор; убитые не возвращаются.
  guards() {
    const g = this.g, R = g.robots, f = this.folk, list = [];
    for (const id of Object.keys(JOBS)) if (JOBS[id].kind === 'clear' && f.state(id) === 'on') list.push([id, jobPlace(g.seed, id), JOBS[id].guards]);
    const rj = f.s.radio.job ? radioJob(g.seed, f.s.radio.job.n) : null;
    if (rj && rj.kind === 'clear') list.push([`r${rj.n}`, rj.at, rj.guards]);
    for (const [id, site, kinds] of list) {
      if (!site) continue;
      const e = g.city.sites.get(`${site.qx}_${site.qz}`);
      if (!e || e.st !== 'ready') continue;
      kinds.forEach((kind, i) => {
        const rid = `${id}.${i}`;
        if (R.dead.has(rid) || R.list.some((r) => r.id === rid)) return;
        const p = guardAt(site, i, kinds.length), r = R.make(kind, rid, p.x, groundBase(p.x, p.z), p.z, p.yaw);
        r.wander = 5; r.group = `q${site.qx}_${site.qz}`;
        R.list.push(r);
      });
    }
  }

  // Колонна этого дня: { day, zone, stray, heading, n, haulers } или null. Район выбирается раз — с утра.
  convoyPlan() {
    const g = this.g, s = this.s, day = g.needs.day, stray = !!g.robots.quiet;
    if (!convoyDay(g.seed, day, stray)) return null;
    if (!s.cv || s.cv.day !== day) { const tap = g.sites.tapped(day); s.cv = { day, zone: tap ? tap.zone : convoyZone(g.seed, day, g.save.far || 0), stray }; g.dirty = true; }
    const { zone } = s.cv, weak = g.sites.sab.s.weak, kinds = convoyKinds(zone, day, s.cv.stray, weak);
    return { ...s.cv, weak, heading: convoyHeading(g.seed, day), n: kinds.length, haulers: kinds.filter((k) => k.startsWith('hauler')).length };
  }

  // Что игрок знает о колонне: { …convoyPlan, live — отряд, если он в пути } или null. Путь известен по радио или с
  // картой патрулей; где она сейчас — только по радио.
  convoyKnown() {
    const g = this.g, h = g.needs.hour, radio = this.seesAll(), sq = g.robots.squads.find((q) => q.convoy);
    // прослушанный узел связи (sites.js) называет день вперёд
    const day = g.needs.day, tap = g.save.sab.tap, later = tap && (tap.day > day || (tap.day === day && h < RADIO.convoyHour && this.s.convoy !== day)) ? { ...tap, heading: convoyHeading(g.seed, tap.day), later: tap.day > day } : null;
    if (!radio && !this.folk.has('routes')) return later;
    if (sq) return { ...sq.convoy, heading: convoyHeading(g.seed, sq.convoy.day), n: sq.members.length, haulers: sq.members.filter((r) => r.d.hauler).length, live: radio ? sq : null, on: true };
    return (h >= RADIO.warnHour && this.s.convoy !== day ? this.convoyPlan() : null) || later;
  }

  // Колонна: в свой день после двух — по северной стороне проспекта, из конца в конец (convoy.js, robots.halt).
  // s.run — та, что в пути: { day, zone, stray, at — сколько прошла, gone — убитые }; после загрузки идёт дальше.
  convoy() {
    const g = this.g, nd = g.needs, s = this.s, b = g.body, R = g.robots;
    let sq = R.squads.find((q) => q.convoy);
    if (s.run && !sq) {
      if (this.cvOn || s.run.day !== nd.day) { s.run = null; g.dirty = true; } else sq = R.addSquad(convoySquad(g.seed, s.run.day, s.run.zone, s.run), true);
    }
    if (sq) {
      this.cvOn = true;
      if (s.run) s.run.at = Math.round(sq.s);
      // встала и осталась далеко — к ночи её убирают
      if ((sq.convoy.day !== nd.day || nd.hour >= CONVOY.late) && !sq.members.some((r) => r.state === 'alert' || Math.hypot(r.x - b.x, r.z - b.z) < 160)) { R.list = R.list.filter((r) => r.squad !== sq); sq.members = []; }
      return;
    }
    this.cvOn = false;
    if (nd.hour < RADIO.convoyHour || nd.hour > 18 || s.convoy === nd.day) return;
    const P = this.convoyPlan();
    if (!P) return;
    s.convoy = nd.day; s.run = { day: nd.day, zone: P.zone, stray: P.stray, weak: g.sites.sab.convoyOut(), at: 0, gone: [] }; g.dirty = true;
    R.addSquad(convoySquad(g.seed, nd.day, P.zone, s.run), true);
    this.cvOn = true;
    if (Math.abs(b.z - AVENUES[P.zone - 1]) < 160 || this.radioOn()) g.hud.toast(`A machine convoy is moving along the ${zoneName(P.zone)} avenue`, 5);
  }

  // Машина колонны убита; тягач роняет груз: целый — весь, взорванный — треть.
  killed(r) {
    const C = r.squad && r.squad.convoy;
    if (!C) return;
    if (this.s.run) this.s.run.gone.push(r.slot);
    this.g.dirty = true;
    if (!r.d.hauler) return;
    this.s.hauls = (this.s.hauls || 0) + 1;
    const L = cargoLoot(this.g.seed, C.day, C.zone, r.slot, r.blown);
    L.forEach(([id, n], i) => { const a = (i / L.length) * 6.283, x = r.x + Math.cos(a) * 0.9, z = r.z + Math.sin(a) * 0.9; this.g.city.drop(id, n, x, groundBase(x, z), z); });
    this.g.hud.toast(r.blown ? 'The cargo went up with the hauler — a third of it is left' : 'The hauler is down — its cargo is yours. Backup may be on the way', 5);
  }

  // ------------------------------------------------------------------ разговор

  // Начать разговор: меню открывается на странице TALK.
  talk(who, node = null) {
    const g = this.g, f = this.folk;
    const first = !f.met(who);
    if (first) { f.meet(who); g.dirty = true; g.sfx.done(); }
    g.ui.talk = { who, node: node || (first ? 'hello' : 'hub') };
    g.ui.tab = 'talk'; g.ui.dirty = true;
    if (!g.ui.open) g.toggleMenu();
  }

  view() { const t = this.g.ui.talk; return t ? view(this.folk, t.who, t.node, { ready: (id) => this.folk.ready(id, this.ctx()) }) : null; }

  // Нажата кнопка ответа.
  act(a) {
    const g = this.g, t = g.ui.talk, f = this.folk;
    if (!t) return;
    if (a.bye) { g.ui.talk = null; g.ui.tab = 'quest'; g.closeMenu(); return; }
    if (a.trade) { t.node = 'trade'; return; }
    if (a.go) {
      t.node = a.go;
      const v = this.view();
      if (v && v.learn && f.learn(v.learn)) { g.hud.toast('New in your journal — QUEST', 3); g.dirty = true; }
      return;
    }
    if (a.take) {
      f.take(a.take); if (g.save.track) g.save.track = `job:${a.take}`; g.dirty = true; g.sfx.click();
      const J = JOBS[a.take];
      g.hud.toast(`${J.title}${J.kind === 'fetch' ? '' : ' — marked on the map'}`, 4);
      this.guards();
      if (J.kind === 'sab') g.sites.sab.see(J.site);
      t.node = 'hub'; g.qTarget = g.questTarget();
      return;
    }
    if (a.turnIn) {
      const res = f.turnIn(a.turnIn, this.ctx());
      if (!res) { t.node = 'hub'; return; }
      for (const [id, n] of Object.entries(res.take)) { if (isQuest(id)) g.bag.keys.delete(id); else g.bag.take(id, n); }
      this.reward(a.turnIn, res.reward);
      if (JOBS[a.turnIn].learn) g.hud.toast('New in your journal — QUEST', 3);
      g.sfx.done(); g.dirty = true; g.ui.dirty = true;
      t.node = `done:${a.turnIn}`;
    }
  }

  // Награда задания: вещи в сумку (что не влезло — к ногам), ствол на место, чертёж, метки.
  reward(jid, list) {
    const g = this.g, b = g.body, said = [];
    for (const x of list) {
      if (Array.isArray(x)) { const [id, n] = x, k = g.bag.add(id, n); if (k < n) g.city.drop(id, n - k, b.x, b.y, b.z); said.push(`${n} ${ITEMS[id].name}`); continue; }
      if (x.gun) {
        // ствол заданного грейда, в хорошем состоянии; свойства — по зерну
        const q = rollGun(x.gun, hash(g.seed, jid.charCodeAt(0), jid.charCodeAt(1)), 0, 0), ids = Object.keys(PROPS);
        q.g = x.g; q.p = [];
        for (let i = 0, h = hash(g.seed, jid.length, 0x9e1); q.p.length < propCount(x.g); i++) { const p = ids[(h + i * 7) % ids.length]; if (!q.p.includes(p)) q.p.push(p); }
        q.w = Math.round(maxShots(q) * 0.2);
        const slot = g.arms.give(x.gun, q);
        if (slot < 0) { g.city.drop(x.gun, 1, b.x, b.y, b.z, false, q); g.hud.toast('No free slot — it lies at your feet', 4); } else g.gotWeapon(x.gun, slot, q);
        continue;
      }
      if (x.bp) {
        const bp = x.bp === 'any' ? this.folk.pickBp((id) => g.bag.keys.has(id)) : g.bag.keys.has(`bp:${x.bp}`) ? null : x.bp;
        if (bp) { g.bag.add(`bp:${bp}`); g.gotNote(`bp:${bp}`); } else { g.bag.add('gunparts', 3); said.push('3 Gun parts'); }
        continue;
      }
      if (x.flag === 'radio') said.push('how to build a radio set (BUILD)');
      if (x.flag === 'routes') said.push('patrol routes on your map');
      if (x.know) said.push(`${FOLK[x.know].name} on your map`);
      if (x.stash) {
        // тайник — в квартале, где было дело
        const site = jobPlace(g.seed, jid), p = stashSpot(g.seed, x.stash, site ? site.qx : 0, site ? site.qz : 0);
        if (p) {
          STASH[x.stash].loot.forEach(([id, n], i) => { const a = i * 1.1; g.city.drop(id, n, p.x + Math.cos(a) * 0.35, p.y, p.z + Math.sin(a) * 0.35); });
          this.s.stash.push({ id: x.stash, x: p.x, y: p.y, z: p.z, label: STASH[x.stash].label, done: false });
          said.push('a stash on your map');
        }
      }
    }
    if (said.length) g.hud.toast(`You get: ${said.join(', ')}`, 6);
  }

  // Обмен: одно предложение.
  trade(oid) {
    const g = this.g, t = g.ui.talk, res = t ? this.folk.trade(t.who, oid, g.needs.day, this.ctx()) : null;
    if (!res) { g.sfx.full(); g.hud.toast('Not enough to trade', 2.5); return; }
    for (const [id, n] of Object.entries(res.take)) g.bag.take(id, n);
    const b = g.body;
    for (const [id, n] of Object.entries(res.get)) { const k = g.bag.add(id, n); if (k < n) g.city.drop(id, n - k, b.x, b.y, b.z); }
    g.sfx.pick(); g.dirty = true;
    g.hud.toast(`+${Object.entries(res.get).map(([id, n]) => `${n} ${ITEMS[id].name}`).join(', ')}`, 3);
  }

  // Доложить по радио (у радио дома): награда в сумку.
  report() {
    const g = this.g, pay = this.folk.radioReport(this.ctx());
    if (!pay) { g.hud.toast('Nothing to report yet', 2.5); return; }
    const b = g.body, said = [];
    for (const [id, n] of pay) { const k = g.bag.add(id, n); if (k < n) g.city.drop(id, n - k, b.x, b.y, b.z); said.push(`${n} ${ITEMS[id].name}`); }
    g.sfx.done(); g.dirty = true; g.ui.dirty = true;
    g.hud.toast(`"Thank you. We left something by your door." — ${said.join(', ')}`, 6);
  }

  // Кто рядом и можно заговорить: who или ''.
  near(max = TALK_R) {
    const b = this.g.body;
    for (const who of WHO) { const a = this.at.get(who); if (a && this.visible(who) && Math.hypot(a.x - b.x, a.z - b.z) < max && Math.abs(a.y - b.y) < 1.4) return who; }
    return '';
  }
  // Луч взгляда (o, d) упирается в выжившего не дальше max: who или ''.
  aimAt(o, d, max = TALK_R + 0.6) {
    for (const who of WHO) {
      const a = this.at.get(who);
      if (!a || !this.visible(who)) continue;
      const x = a.x - o.x, z = a.z - o.z, t = x * d.x + z * d.z, flat = Math.hypot(d.x, d.z);
      if (t < 0.2 || t / Math.max(flat, 1e-3) > max) continue;
      const tt = t / Math.max(flat * flat, 1e-6), px = o.x + d.x * tt - a.x, pz = o.z + d.z * tt - a.z, py = o.y + d.y * tt - a.y;
      if (Math.hypot(px, pz) < 0.38 && py > 0.1 && py < 1.9) {
        const hit = this.g.city.solids.ray(o.x, o.y, o.z, d.x, d.y, d.z, Math.hypot(x, z) - 0.4);
        if (hit >= Math.hypot(x, z) - 0.5) return who;
      }
    }
    return '';
  }
  // Рука у выжившего (плечо, голова): who или ''.
  handAt(p) {
    for (const who of WHO) { const a = this.at.get(who); if (a && this.visible(who) && Math.hypot(a.x - p.x, a.z - p.z) < 0.45 && p.y > a.y + 0.9 && p.y < a.y + 1.95) return who; }
    return '';
  }
  // Выживший виден, когда построена его квартира.
  visible(who) { const a = this.at.get(who); return !!a && this.g.city.chunks.has(a.key); }

  // ------------------------------------------------------------------ куда вести

  // Цель для табло, карты и столба света: { x, y, z, label, goal } или null; line — строка табло без цели.
  target() {
    const g = this.g, f = this.folk, s = this.s;
    let jid = s.track && f.state(s.track) === 'on' ? s.track : Object.keys(JOBS).find((id) => f.state(id) === 'on');
    // ждать конвоя — не дело: пока о нём ничего не слышно, цель — другое задание или новый человек
    const wait = jid && JOBS[jid].kind === 'convoy' && !f.ready(jid, this.ctx()) && !this.convoyKnown();
    if (wait) {
      const other = Object.keys(JOBS).find((id) => f.state(id) === 'on' && id !== jid), who = WHO.find((w) => s.known.includes(w) && !f.met(w));
      if (other) jid = other; else if (who) return { ...this.homeOf(who, `Find ${FOLK[who].name}`), who };
    }
    if (jid) { const t = this.jobTarget(jid); return t && { ...t, job: jid }; }
    const R = s.radio, rj = R.job ? radioJob(g.seed, R.job.n) : null;
    if (rj) {
      if (f.radioReady(this.ctx())) { const hm = g.home; if (hm.inside) return { line: 'Report on the radio' }; const w = hm.wake(); return { x: w.x, y: w.y, z: w.z, label: 'Home — report on the radio', goal: rj.title }; }
      if (rj.kind === 'deliver') return { x: rj.to.x, y: rj.to.y, z: rj.to.z, label: `Leave ${needText(rj.need)} at the entrance`, goal: rj.title };
      return { x: rj.at.x, y: rj.at.y, z: rj.at.z, label: `Machines: ${rj.guards.length - rj.guards.filter((_, i) => g.robots.dead.has(`r${rj.n}.${i}`)).length} left`, goal: rj.title };
    }
    // никого не нашёл, а о ком-то уже знает — к нему
    for (const who of WHO) if (s.known.includes(who) && !f.met(who)) return { ...this.homeOf(who, `Find ${FOLK[who].name}`), who };
    return null;
  }

  // То же, что выбирает target, но номером задания (journal.js); '' — ничего.
  leadId() {
    const t = this.target(), f = this.folk, s = this.s;
    if (!t) return '';
    if (t.job) return `job:${t.job}`;
    if (t.who) return `find:${t.who}`;
    return s.radio.job ? 'radio' : f.s.track ? `job:${f.s.track}` : '';
  }

  // Куда ведёт взятое дело jid: как target.
  jobTarget(jid) {
    const g = this.g, f = this.folk;
    const J = JOBS[jid], who = J.who, name = FOLK[who].name, ready = f.ready(jid, this.ctx());
    if (ready) return this.homeOf(who, `${J.title} — back to ${name}`);
    if (J.kind === 'fetch') return { line: `${J.title}: ${Object.entries(J.need).map(([k, n]) => `${ITEMS[k].name} ${Math.min(g.bag.count(k), n)}/${n}`).join(', ')}` };
    if (J.kind === 'convoy') {
      const cv = this.convoyKnown(), h = cv && cv.live && (cv.live.members.find((r) => r.d.hauler) || cv.live.members[0]);
      if (h) return { x: h.x, y: h.y, z: h.z, label: 'The convoy — bring the hauler down', goal: J.title };
      return { line: `${J.title}: ${cv ? `${zoneName(cv.zone)} avenue, ${cv.on ? 'now' : cv.later ? `day ${cv.day}, after two` : 'today after two'}` : 'listen to a radio set or a comm node'}` };
    }
    if (J.kind === 'sab') { const S = g.sites.sab.get(J.site); return { x: S.x, y: S.y, z: S.z, label: `Charging posts: ${g.sites.sab.of(S.id).hp.filter((x) => x > 0).length} left`, goal: J.title }; }
    const p = jobPlace(g.seed, jid);
    if (J.kind === 'find') return p ? { x: p.x, y: p.y, z: p.z, label: `${USES[p.use].name} — ${{ shelf: 'the storeroom', desk: 'the office desk', safe: 'the office safe' }[p.tag]}`, goal: J.title } : null;
    return p ? { x: p.x, y: p.y, z: p.z, label: `Machines: ${J.guards.length - J.guards.filter((_, i) => g.robots.dead.has(`${jid}.${i}`)).length} left`, goal: J.title } : null;
  }

  // Первая встреча, которую ведёт игра: после тайника — к дыму над крышей.
  firstLead() {
    const f = this.folk;
    if (f.met('vera') || !this.g.save.cache) return null;
    return this.homeOf('vera', 'Smoke over a roof — someone is alive');
  }

  // ------------------------------------------------------------------ отрисовка

  draw(lit, glow, light, time, head) {
    const g = this.g, day = g.city.day;
    for (const who of WHO) {
      const hv = havens(g.seed).get(who);
      if (!hv || Math.hypot(hv.qx * 96 - head.x, hv.qz * 96 - head.z) > 300) continue;
      const a = this.where(who);
      if (!a) continue;
      const d = Math.hypot(a.x - head.x, a.z - head.z);
      this.signs(lit, glow, who, a, d, day, time, light);
      if (!this.visible(who) || d > 24) continue;
      // поворачивается к игроку, когда тот рядом; голова следит
      const b = g.body, near = d < 4.5 && Math.abs(a.y - b.y) < 1.5, want = near ? Math.atan2(-(b.x - a.x), -(b.z - a.z)) : a.yaw;
      let dy = want - this.yaw[who]; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw[who] += dy * 0.04;
      const k = light(a.x, a.y + 1.2, a.z), M = MODELS[who], br = 1 + Math.sin(time * 1.7 + who.length) * 0.006;
      _m.makeRotationY(this.yaw[who]).setPosition(a.x, a.y, a.z);
      _m.elements[5] *= br;
      lit.boxes(_m.elements, M.body, k);
      const talking = g.ui.open && g.ui.talk && g.ui.talk.who === who;
      let hy = near ? Math.atan2(-(b.x - a.x), -(b.z - a.z)) - this.yaw[who] : Math.sin(time * 0.3 + who.length) * 0.5;
      hy = Math.max(-1.1, Math.min(1.1, Math.atan2(Math.sin(hy), Math.cos(hy))));
      this.head[who] += (hy - this.head[who]) * 0.08;
      _h.makeRotationY(this.yaw[who] + this.head[who]).multiply(_r.makeRotationX(talking ? Math.sin(time * 6) * 0.05 : -0.05)).setPosition(a.x, a.y + 1.56 * br, a.z);
      lit.boxes(_h.elements, M.head, k);
    }
    // чужие тайники: зелёный ромб, пока не подошёл
    for (const st of this.s.stash) {
      if (st.done || Math.hypot(st.x - head.x, st.z - head.z) < 3) continue;
      _m.makeRotationY(time * 1.5).multiply(_r.makeRotationZ(Math.PI / 4)).setPosition(st.x, st.y + 2.4 + Math.sin(time * 2.4) * 0.12, st.z);
      glow.put(_m.elements, 0, 0, 0, 0.2, 0.2, 0.05, 0.5, 1, 0.55, 1.2);
    }
  }

  // Приметы укрытия: дым над крышей (Vera), знак краской у подъезда (Tomas), свет в окнах ночью (Ines) —
  // и доски в окнах у всех.
  signs(lit, glow, who, a, d, day, time, light) {
    const F = FOLK[who], b = a.b;
    // доски изнутри: три горизонтальные поперёк проёма
    if (d < 40) for (const o of a.ops) {
      const [x0, x1, y0, y1, z0, z1] = o.box, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, alongX = x1 - x0 > z1 - z0, L = Math.max(x1 - x0, z1 - z0) + 0.1, k = light(cx, y0 + 0.5, cz);
      for (let i = 0; i < 3; i++) {
        const y = y0 + (y1 - y0) * (0.2 + i * 0.3), c = i % 2 ? BOARD2 : BOARD;
        lit.box(IDENT, cx - o.nx * 0.01, y, cz - o.nz * 0.01, alongX ? L : 0.035, 0.16, alongX ? 0.035 : L, c, k);
      }
    }
    if (F.sign === 'smoke' && day > 0.25 && d < 300) {
      // печная труба и дым: клубы поднимаются, растут и светлеют
      const f = footprint(b), cx = (f[0] + f[1]) / 2 + 1.2, cz = (f[2] + f[3]) / 2, top = floorY(b.floors) + 1.6;
      lit.box(IDENT, cx, top + 0.3, cz, 0.4, 1.4, 0.4, 0x7a4a3a, Math.max(0.3, day));
      for (let i = 0; i < 9; i++) {
        const p = (time * 0.09 + i / 9) % 1, s = 0.35 + p * 1.7, y = top + 1.1 + p * 11, x = cx + p * p * 4, z = cz + Math.sin(p * 5 + i) * 0.5;
        lit.box(IDENT, x, y, z, s, s * 0.8, s, 0x8c8f92, (0.55 + 0.35 * p) * Math.max(0.3, day));
      }
    }
    if (F.sign === 'paint' && d < 70) {
      // белое кольцо со стрелкой на фасаде, справа от двери подъезда
      const u0 = a.sec.uc + 1.15, y0 = floorY(0) + 1.65, v = b.D + 0.012, k = Math.max(0.35, light(a.ex, y0, a.ez));
      for (let i = 0; i < 10; i++) {
        const t = (i / 10) * Math.PI * 2, u = u0 + Math.cos(t) * 0.34, y = y0 + Math.sin(t) * 0.34;
        lit.box(IDENT, toWorldX(b, u, v), y, toWorldZ(b, u, v), b.r & 1 ? 0.012 : 0.2, 0.2, b.r & 1 ? 0.2 : 0.012, PAINT, k);
      }
      lit.box(IDENT, toWorldX(b, u0 - 0.62, v), y0 - 0.55, toWorldZ(b, u0 - 0.62, v), b.r & 1 ? 0.012 : 0.4, 0.07, b.r & 1 ? 0.4 : 0.012, PAINT, k);
    }
    if (F.sign === 'light' && day < 0.55 && d < 260) {
      // ночью сквозь щели между досками виден тёплый свет: полосы стоят перед стеклом (оно в 0.1 м от
      // наружной грани и закрыло бы всё, что за ним), по высоте — в промежутках между досками
      const out = WALL_EXT - 0.04 - 0.08, fl = 0.85 + 0.1 * Math.sin(time * 3.1);
      for (const o of a.ops) {
        const [x0, x1, y0, y1, z0, z1] = o.box, h = y1 - y0, cx = (x0 + x1) / 2 + o.nx * out, cz = (z0 + z1) / 2 + o.nz * out;
        for (const [p0, p1] of GAPS) glow.put(IDENT, cx, y0 + h * (p0 + p1) / 2, cz, Math.max(0.01, x1 - x0 - 0.06), h * (p1 - p0), Math.max(0.01, z1 - z0 - 0.06), 1, 0.72, 0.36, fl);
      }
    }
  }
}

// Промежутки между тремя досками окна (доли высоты проёма): доски стоят на 0.2, 0.5 и 0.8 высотой 0.16 м.
const GAPS = [[0.03, 0.13], [0.3, 0.42], [0.58, 0.7], [0.87, 0.97]];

export { STORY, TRADE, FOLK, WHO, JOBS };
