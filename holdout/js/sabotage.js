import { rng, hash } from './rnd.js';
import { quarter, footprint, groundBase, isNode, DISTRICT, ZONES, blockedAt, onPlaces } from './citygen.js';
import { RCFG, patrolSpawns, bossSpot } from './robots.js';
import { havens, jobPlace, JOB_IDS, JOBS } from './npc.js';
import { falloff } from './sapper.js';

// Диверсии (стадия 8): в каждом районе машин — узел связи и склад машин. Чистый модуль (без three.js) — проверяется
// в node; рисует и связывает с игрой sites.js.
//
//   узел связи (comm)  — одна цель; взорван — SAB.down часов в районе никто не приходит на вызов;
//   склад машин (depot) — три зарядных поста, рвать надо все; следующий конвой выйдет вдвое слабее.
//
// Пули их не берут, только взрывы (sapper.js); броня ни при чём, урон копится. Взорвал — район сутки ходит усиленным:
// лишние отряды на путях патрулей. Узел машины чинят в срок, склад — на другой день после ослабленного конвоя.
// Состояние — save.sab. Время — в часах игры (needs.t).

export const SAB = {
  hp: 120,             // прочность цели: заряд вплотную — хватает одного, гранат — две
  down: 48, boost: 24, // часов
  squads: 2,           // столько лишних отрядов выходит в ответ
  away: 80,            // не ближе стольких метров к игроку
  see: 60,             // отсюда постройку замечают — она остаётся на карте
  tap: 2.6,            // отсюда узел связи можно прослушать
  back: 60,            // чинят, только когда игрок дальше
  ahead: 12,           // на столько дней вперёд узел связи знает о конвоях
};
// R — радиус, который занимает постройка; parts — цели [x, z, высота середины]; loot — что остаётся; guards — кто
// стоит, по району.
export const SITES = {
  comm: { name: 'Comm node', R: 2.2, parts: [[0, 0, 0.8]], loot: [['electronics', 3], ['wire', 4]],
    guards: [null, ['warden', 'guard'], ['enforcer', 'enforcer'], ['hulk', 'tick', 'tick'], ['sentinel', 'lancer', 'sentinel']] },
  depot: { name: 'Machine depot', R: 4.4, parts: [[-3, 1.2, 0.9], [0, 1.2, 0.9], [3, 1.2, 0.9]], loot: [['electronics', 3], ['spring', 3], ['sheet', 2], ['powder', 4], ['battery', 1]],
    guards: [null, ['warden', 'hunter', 'guard'], ['enforcer', 'guard', 'enforcer'], ['hulk', 'tick', 'tick', 'tick'], ['sentinel', 'lancer', 'sentinel', 'lancer']] },
};

// Место во дворе: до домов — запас и на охрану, вокруг — ни машин, ни гаражей, ни стволов; кусты — по возможности.
function spot(seed, qx, qz, R, r, strict) {
  const q = quarter(seed, qx, qz);
  for (let t = 0; t < 160; t++) {
    const x = q.cx + r.range(-34, 34), z = q.cz + r.range(-34, 34), D = (p) => Math.hypot(p.x - x, p.z - z);
    if (q.buildings.some((b) => { const f = footprint(b, R + 2.2); return x > f[0] && x < f[1] && z > f[2] && z < f[3]; })) continue;
    if (q.garages.some((g) => x > g.x0 - R - 2 && x < g.x1 + R + 2 && z > g.z0 - R - 3 && z < g.z1 + R + 2)) continue;
    if (q.props.some((p) => D(p) < R + (p.id === 'car' || p.id === 'wreck' ? 3.2 : 1.6)) || (q.play && D(q.play) < R + 7)) continue;
    if (blockedAt(q, x, z, R + 2)) continue;
    if (q.trees.some((p) => (p.kind === 'tree' ? D(p) < R + 1 : strict && D(p) < R))) continue;
    return { x: +x.toFixed(2), z: +z.toFixed(2) };
  }
  return null;
}

const cache = new Map();
onPlaces(() => cache.clear());
// Все постройки города: [{ id, kind, zone, qx, qz, x, y, z, rot, parts: [{ x, y, z }] }]. id: 'c<район>', 'm<район>'.
export function sabSites(seed) {
  let out = cache.get(seed);
  if (out) return out;
  if (cache.size > 8) cache.clear();
  out = [];
  // не в кварталах людей, заданий и директора
  const taken = new Set([...havens(seed).values()].map((h) => `${h.qx}_${h.qz}`));
  for (const id of JOB_IDS) if (JOBS[id].kind === 'clear') { const p = jobPlace(seed, id); if (p) taken.add(`${p.qx}_${p.qz}`); }
  for (let zone = 1; zone < ZONES.length; zone++) {
    const Z = ZONES[zone], r = rng(hash(seed, zone, 0x5ab0)), cells = [], boss = zone > 1 ? bossSpot(seed, zone) : null;
    if (boss) taken.add(`${boss.qx}_${boss.qz}`);
    for (let qz = Z.z0; qz <= Z.z1; qz++) for (let qx = DISTRICT.x0; qx <= DISTRICT.x1; qx++) if (!isNode(qx, qz)) cells.push([qx, qz]);
    r.shuffle(cells);
    for (const kind of ['depot', 'comm']) {
      const S = SITES[kind];
      let p = null;
      // сперва строго: свободный квартал и ни куста; потом — как выйдет
      for (const pass of [0, 1, 2]) for (const [qx, qz] of cells) {
        if (p) break;
        const key = `${qx}_${qz}`;
        if (pass < 2 && taken.has(key)) continue;
        const at = spot(seed, qx, qz, S.R, r, pass === 0);
        if (at) { p = { qx, qz, ...at }; taken.add(key); }
      }
      if (!p) continue;
      const rot = r.int(4), y = groundBase(p.x, p.z), s = { id: `${kind === 'comm' ? 'c' : 'm'}${zone}`, kind, zone, ...p, y, rot };
      s.parts = S.parts.map(([u, v, h]) => { const [x, z] = turn(rot, u, v); return { x: p.x + x, y: y + h, z: p.z + z }; });
      out.push(s);
    }
  }
  cache.set(seed, out);
  return out;
}
// Поворот на rot четвертей (как Matrix4.makeRotationY(rot·π/2)).
export const turn = (rot, u, v) => (rot === 0 ? [u, v] : rot === 1 ? [v, -u] : rot === 2 ? [-u, -v] : [-v, u]);

// Где стоит i-й охранник из k.
export function siteGuard(s, i, k) {
  const a = (i / k) * Math.PI * 2 + 0.7, d = SITES[s.kind].R + 1;
  return { x: s.x + Math.cos(a) * d, z: s.z + Math.sin(a) * d, yaw: a };
}

export class Sabotage {
  // env: { now() — часы игры, quiet() — Узел молчит, robots, player, event(kind, site, data) }; s — save.sab.
  constructor(env, s, seed) {
    this.env = env; this.s = s; this.seed = seed; this.sites = sabSites(seed);
    s.st = s.st || {}; s.seen = s.seen || []; s.blown = s.blown || {}; s.resp = s.resp || {}; s.n = s.n || 0; s.weak = !!s.weak;
  }
  // Состояние постройки: { n — которая по счёту, hp: [по целям], until — до какого часа лежит (0 — цела; −1 — пока не
  // выйдет ослабленный конвой) }.
  of(id) { return this.s.st[id] || (this.s.st[id] = { n: 0, hp: this.get(id).parts.map(() => SAB.hp), until: 0 }); }
  get(id) { return this.sites.find((x) => x.id === id); }
  down(id) { const q = this.s.st[id]; return !!q && q.until !== 0; }
  // В районе некому ответить на вызов.
  cut(zone) { return this.down(`c${zone}`); }
  see(id) { if (this.s.seen.includes(id)) return false; this.s.seen.push(id); return true; }

  // Взрыв в точке: r — докуда, dmg — урон в середине. Возвращает постройку, если добил её.
  blast(x, y, z, r, dmg) {
    let out = null;
    for (const S of this.sites) {
      if (Math.hypot(S.x - x, S.z - z) > r + 6 || this.down(S.id)) continue;
      const q = this.of(S.id);
      let hit = false;
      S.parts.forEach((p, i) => {
        if (q.hp[i] <= 0) return;
        const d = Math.max(0, Math.hypot(p.x - x, p.y - y, p.z - z) - 0.7), k = falloff(dmg, d, r);      // 0,7 — половина самой постройки
        if (k <= 0) return;
        q.hp[i] = Math.max(0, Math.round(q.hp[i] - k)); hit = true;
        if (!q.hp[i]) this.env.event('part', S, p);
      });
      if (!hit) continue;
      if (q.hp.some((h) => h > 0)) this.env.event('hit', S, null);
      else { this.fall(S, q); out = S; }
    }
    return out;
  }

  fall(S, q) {
    const s = this.s, now = this.env.now(), quiet = this.env.quiet();
    s.blown[S.id] = (s.blown[S.id] || 0) + 1;
    q.until = S.kind === 'comm' ? now + SAB.down : -1;
    if (S.kind === 'depot') s.weak = true;
    this.see(S.id);
    // ответ района: ещё отряды на сутки; уже ходят — ходят дольше
    if (!quiet) { const R = s.resp[S.zone]; if (R) R.until = now + SAB.boost; else s.resp[S.zone] = { until: now + SAB.boost, n: ++s.n, gone: [] }; }
    this.env.event('down', S, { quiet });
  }

  // Конвой вышел: ослаблен ли он. Склады к завтрашнему дню починят.
  convoyOut() {
    const s = this.s, w = s.weak, end = (Math.floor(this.env.now() / 24) + 1) * 24;
    s.weak = false;
    if (w) for (const S of this.sites) if (S.kind === 'depot' && this.down(S.id)) this.of(S.id).until = end;
    return w;
  }

  // Раз в полсекунды: починка и лишние патрули.
  step() {
    const s = this.s, env = this.env, now = env.now(), p = env.player, R = env.robots, quiet = env.quiet();
    if (!quiet) for (const S of this.sites) {
      const q = s.st[S.id];
      if (!q || !(q.until > 0) || now < q.until || Math.hypot(S.x - p.x, S.z - p.z) < SAB.back) continue;
      q.until = 0; q.n++; q.hp = S.parts.map(() => SAB.hp);
      env.event('fixed', S, null);
    }
    for (const zone of Object.keys(s.resp)) {
      const E = s.resp[zone], mine = R.squads.filter((sq) => sq.resp === E.n);
      if (now < E.until && !quiet) { if (!E.on) this.reinforce(+zone, E); continue; }
      // сутки прошли: уходят те, кого игрок не видит
      let left = 0;
      for (const sq of mine) {
        if (sq.members.some((r) => !r.dead && (r.state === 'alert' || Math.hypot(r.x - p.x, r.z - p.z) < SAB.away))) { left++; continue; }
        R.list = R.list.filter((r) => r.squad !== sq); sq.members = [];
      }
      if (!left) delete s.resp[zone];
    }
  }
  // Лишние отряды идут путями патрулей района, начиная подальше от игрока. on не сохраняется: после загрузки
  // отряды выходят снова — без убитых.
  reinforce(zone, E) {
    const R = this.env.robots, p = this.env.player, C = RCFG.zones[zone], routes = patrolSpawns(this.seed).filter((x) => zoneOfRoute(x) === zone);
    Object.defineProperty(E, 'on', { value: true, enumerable: false, configurable: true });
    for (let i = 0; i < SAB.squads && routes.length; i++) {
      const sp = routes[(E.n + i) % routes.length], id = `sr${E.n}.${i}`, n = C.n[0];
      let at = 0, bd = -1;
      for (let k = 0; k < 16; k++) { const [x, z] = alongRoute(sp.route, k / 16), d = Math.hypot(x - p.x, z - p.z); if (d > bd) { bd = d; at = k / 16; } }
      const gone = E.gone.filter((g) => g[0] === i).map((g) => g[1]);
      if (gone.length >= n) continue;
      const sq = R.addSquad({ id, route: sp.route, n, at, kind: C.patrol, gone }, true);
      sq.resp = E.n; sq.respI = i;
    }
  }
  // Машина лишнего отряда убита.
  killed(r) {
    const sq = r.squad;
    if (!sq || !sq.resp) return;
    const E = Object.values(this.s.resp).find((x) => x.n === sq.resp);
    if (E) E.gone.push([sq.respI, r.slot]);
  }
}

const zoneOfRoute = (sp) => RCFG.zones.findIndex((z) => z.patrol === sp.kind);
// Точка замкнутого пути на доле k.
export function alongRoute(route, k) {
  const seg = route.map((a, i) => { const b = route[(i + 1) % route.length]; return [a, b, Math.hypot(b[0] - a[0], b[1] - a[1])]; });
  let s = k * seg.reduce((q, x) => q + x[2], 0);
  for (const [a, b, l] of seg) { if (s <= l) return [a[0] + (b[0] - a[0]) * s / l, a[1] + (b[1] - a[1]) * s / l]; s -= l; }
  return route[0];
}
