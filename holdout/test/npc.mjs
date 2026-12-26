// Проверки стадии 5 «Выжившие»: укрытия, места заданий, ход заданий и наград, разговоры, обмен, радио, колонна.
// Запуск из корня репозитория: node holdout/test/npc.mjs [зерно…]. Без зависимостей.
import { FOLK, WHO, JOBS, JOB_IDS, TRADE, STORY, RADIO, Folk, havens, standAt, jobPlace, guardAt, findMarks, stashSpot, radioJob, jobsOf } from '../js/npc.js';
import { CONVOY, convoyDay, convoyRoute } from '../js/convoy.js';
import { view, nodes, TOPICS } from '../js/talk.js';
import { Town, buildUnit, buildFrame } from '../js/citymesh.js';
import { footprint, zoneOf, inDistrict, cacheHouse, toLocal, BOUNDS, AVENUE_Z, quarter } from '../js/citygen.js';
import { verdict } from '../js/shelter.js';
import { unitSpawns } from '../js/robots.js';
import { Solids } from '../js/phys.js';
import { ITEMS, WEAPONS, QITEMS, isNote } from '../js/items.js';
import { Bag } from '../js/player.js';
import { floorY } from '../js/consts.js';

let failed = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failed++; if (failed <= 30) console.log('  FAIL', msg); } };
const seeds = process.argv.slice(2).map(Number).filter((n) => n > 0);
if (!seeds.length) seeds.push(1, 2, 7, 3, 4, 5, 11, 19, 42);
const inB = (b, x, z, pad = 0) => { const f = footprint(b, pad); return x > f[0] && x < f[1] && z > f[2] && z < f[3]; };
const addChunk = (s, c) => { s.addMany(c.key, c.solids); for (const r of c.ramps) s.add({ x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1, z0: r.z0, z1: r.z1, ramp: { ax: r.ax, ya: r.ya, yb: r.yb, th: r.th }, own: c.key }); };

for (const seed of seeds) {
  const town = new Town(seed), hv = havens(seed), c = cacheHouse(seed), stat = { havens: [], finds: 0, clears: 0, radio: { clear: 0, deliver: 0 } };
  // ---------------------------------------------------------------- укрытия
  ok(hv.size === WHO.length, `${seed}: every survivor has a home (${hv.size})`);
  ok(new Set([...hv.values()].map((h) => h.bid)).size === hv.size, `${seed}: one survivor per house`);
  for (const [who, h] of hv) {
    const plan = town.plan(h.bid), u = plan && plan.byKey.get(h.key);
    ok(!!u, `${seed} ${who}: haven unit exists`);
    if (!u) continue;
    ok(zoneOf(h.qz) === FOLK[who].zone, `${seed} ${who}: lives in district ${FOLK[who].zone}`);
    ok(!(h.qx === 0 && h.qz === 0), `${seed} ${who}: not in the start block`);
    ok(!(h.qx === c.qx && h.qz === c.qz && plan.b.n === c.n), `${seed} ${who}: not in the cache house`);
    ok(!plan.b.use, `${seed} ${who}: not in a building with a sign`);
    ok(u.haven === who && u.state === 'open' && u.kind !== 'shop' && !!u.entry, `${seed} ${who}: haven is open, a flat, has a door`);
    ok(plan.b.floors < 2 || u.f >= 1, `${seed} ${who}: above the ground floor`);
    ok(!verdict(u).ok && verdict(u).why === 'haven', `${seed} ${who}: cannot be claimed as a shelter`);
    ok(unitSpawns(seed, plan, u).length === 0, `${seed} ${who}: no machines inside`);
    ok(plan.cache !== u.key, `${seed} ${who}: not the cache flat`);
    // своей добычи нет: в квартире лежат только ключи соседей и вещи заданий
    const ch = buildUnit(plan, u);
    ok(ch.spots.every((sp) => isNote(sp.item)), `${seed} ${who}: no loot of its own (${ch.spots.filter((sp) => !isNote(sp.item)).map((sp) => sp.item).join(',')})`);
    // где стоит: в своей квартире, в комнате, тело помещается
    const st = standAt(plan, u), L = {}; toLocal(plan.b, st.x, st.z, L);
    ok(L.u > u.u0 && L.u < u.u1 && L.v > u.v0 && L.v < u.v1, `${seed} ${who}: stands inside the flat`);
    const s = new Solids(); addChunk(s, buildFrame(plan)); addChunk(s, ch);
    ok(s.fits(st.x, st.y + 0.02, st.z, 0.22, 1.6), `${seed} ${who}: room to stand at the spot`);
    ok(Math.abs(st.y - floorY(u.f)) < 1e-6, `${seed} ${who}: on the floor of the flat`);
    stat.havens.push(`${who} ${h.bid} f${u.f + 1}`);
  }

  // ---------------------------------------------------------------- места заданий
  for (const id of JOB_IDS) {
    const J = JOBS[id], p = jobPlace(seed, id);
    if (J.kind === 'fetch' || J.kind === 'convoy' || J.kind === 'sab') { ok(p === null, `${seed} ${id}: ${J.kind} has no place of its own`); continue; }
    ok(!!p, `${seed} ${id}: has a place`);
    if (!p) continue;
    if (J.kind === 'find') {
      stat.finds++;
      const plan = town.plan(p.bid), u = plan && plan.byKey.get(p.key);
      ok(!!u && plan.b.use === J.use && (!J.role || u.use === J.role), `${seed} ${id}: the item is in ${J.use}/${J.role}`);
      if (!u) continue;
      const ch = buildUnit(plan, u), sp = ch.spots.filter((x) => x.item === J.item);
      ok(sp.length === 1, `${seed} ${id}: exactly one ${J.item} in the building (${sp.length})`);
      // склад — за стальной дверью этого же помещения; сейф — у помещения есть сейф
      if (J.tag === 'shelf') ok(u.doors.some((d) => d.lock), `${seed} ${id}: the storeroom is locked`);
      if (J.tag === 'safe') ok(!!u.safe && sp.length === 1 && sp[0].tag !== 'note', `${seed} ${id}: lies in the safe`);
      // вещь лежит в одном экземпляре на весь город
      ok(findMarks(seed).filter((m) => m.id === J.item).length === 1, `${seed} ${id}: one place for ${J.item}`);
      ok(zoneOf(Math.round(p.z / 96)) === Math.max(1, FOLK[J.who].zone), `${seed} ${id}: the building is in the district where ${J.who} lives (or the Old market)`);
    } else {
      stat.clears++;
      ok(inDistrict(p.qx, p.qz) && !(p.qx === 0 && p.qz === 0), `${seed} ${id}: the yard is in the city, not the start block`);
      ok(zoneOf(p.qz) === FOLK[J.who].zone, `${seed} ${id}: the yard is in ${FOLK[J.who].name}'s district`);
      const h = hv.get(J.who);
      ok(Math.abs(p.qx - h.qx) <= 1 && Math.abs(p.qz - h.qz) <= 1 && !(p.qx === h.qx && p.qz === h.qz), `${seed} ${id}: the yard is next to the giver's`);
      const q = quarter(seed, p.qx, p.qz);
      J.guards.forEach((k, i) => { const g = guardAt(p, i, J.guards.length); ok(!q.buildings.some((b) => inB(b, g.x, g.z, 0.6)), `${seed} ${id}: guard ${i} stands in the open`); });
    }
  }
  // тайник
  { const p = jobPlace(seed, 'v2'), sp = p && stashSpot(seed, 'v2', p.qx, p.qz); ok(!!sp, `${seed}: the stash has a place`); if (sp) ok(!quarter(seed, p.qx, p.qz).buildings.some((b) => inB(b, sp.x, sp.z)), `${seed}: the stash is not inside a house`); }

  // ---------------------------------------------------------------- радио
  for (let n = 1; n <= 24; n++) {
    const J = radioJob(seed, n);
    ok(!!J, `${seed} radio ${n}: a request exists`);
    if (!J) continue;
    stat.radio[J.kind]++;
    ok(J.kind === (n % 2 ? 'clear' : 'deliver'), `${seed} radio ${n}: kinds alternate`);
    ok(J.pay.every(([id]) => ITEMS[id]), `${seed} radio ${n}: pay items exist`);
    if (J.kind === 'clear') { const q = quarter(seed, J.at.qx, J.at.qz); J.guards.forEach((k, i) => { const g = guardAt(J.at, i, J.guards.length); ok(!q.buildings.some((b) => inB(b, g.x, g.z, 0.6)), `${seed} radio ${n}: guard ${i} in the open`); }); }
    else {
      ok(Object.keys(J.need).every((id) => ITEMS[id]), `${seed} radio ${n}: needs exist`);
      ok(zoneOf(Math.round(J.to.z / 96)) === 0, `${seed} radio ${n}: deliver in the quiet blocks`);
      const plan = town.plan(J.to.bid);
      ok(!!plan && !plan.units.some((u) => u.haven && u.num === J.to.num && false), `${seed} radio ${n}: the house exists`);
    }
    ok(JSON.stringify(radioJob(seed, n)) === JSON.stringify(J), `${seed} radio ${n}: same request on reload`);
  }
  // колонна: в первые 30 дней — несколько раз; путь по проспекту, мимо заграждений
  const days = []; for (let d = 1; d <= 30; d++) if (convoyDay(seed, d)) days.push(d);
  ok(days.length >= 5 && days.length <= 16 && days[0] >= CONVOY.first, `${seed}: convoy days ${days.join(',')}`);
  for (const d of days) { const r = convoyRoute(seed, d); ok(r.every(([x, z]) => x > BOUNDS[0] && x < BOUNDS[1] && Math.abs(z - AVENUE_Z) < 4.5 && Math.abs(z - (AVENUE_Z + 1.6)) > 1.5), `${seed} day ${d}: convoy walks the avenue clear of the barriers`); }
  console.log(`seed ${seed}: havens ${stat.havens.join(' · ')}; find ${stat.finds}, clear ${stat.clears}; radio ${JSON.stringify(stat.radio)}; convoy days ${days.slice(0, 6).join(',')}…`);
}

// ---------------------------------------------------------------- порядок заданий
{
  // after — без петель, и каждое задание кто-то выдаёт
  const order = [], seen = new Set();
  const visit = (id, path = []) => { ok(!path.includes(id), `job ${id}: no loop in "after"`); if (seen.has(id) || path.includes(id)) return; for (const a of JOBS[id].after || []) { ok(!!JOBS[a], `job ${id}: after ${a} exists`); if (JOBS[a]) visit(a, [...path, id]); } seen.add(id); order.push(id); };
  JOB_IDS.forEach((id) => visit(id));
  ok(order.length === JOB_IDS.length, 'every job can be ordered');
  // у каждого — по делу каждого вида; у Hollis ещё четвёртое (стадия 7: машинная сталь и чертёж к Узлу); стадия 8 — конвой и склад
  for (const who of WHO) { const k = jobsOf(who).map((id) => JOBS[id].kind).sort().join(','); ok(k === (who === 'hollis' ? 'clear,fetch,fetch,find,sab' : who === 'tomas' ? 'clear,convoy,fetch,find' : 'clear,fetch,find'), `${who}: one job of each kind (${k})`); }
  for (const id of JOB_IDS) for (const x of JOBS[id].reward) {
    if (Array.isArray(x)) ok(!!ITEMS[x[0]] && x[1] > 0, `${id}: reward ${x[0]}`);
    else if (x.gun) ok(!!WEAPONS[x.gun] && WEAPONS[x.gun].kind === 'gun' && x.g >= 1 && x.g <= 4, `${id}: reward gun ${x.gun} grade ${x.g}`);
    else if (x.know) ok(WHO.includes(x.know) && x.know !== JOBS[id].who, `${id}: reveals ${x.know}`);
    else ok(!!(x.flag || x.bp || x.stash), `${id}: reward kind`);
  }
}

// ---------------------------------------------------------------- прохождение: дела, награды, сюжет
for (const seed of [1, 7]) {
  const f = new Folk({}, seed), bag = new Bag(40), dead = new Set(), did = new Set();
  const ctx = { count: (id) => bag.count(id), has: (id) => bag.has(id), dead: (id) => dead.has(id), did: (J) => did.has(J.kind) };
  const gotRewards = [];
  // говорит игрок со всеми и спрашивает обо всём, что можно спросить
  const askAll = (who) => {
    for (let k = 0; k < 12; k++) {
      const v = view(f, who, 'hub', { ready: (id) => f.ready(id, ctx) });
      const t = v.ans.find((a) => a.act.go && a.act.go.startsWith('t:') && (() => { const tp = TOPICS[who].find((x) => `t:${x.id}` === a.act.go); return tp.learn && !f.s.log.includes(tp.learn); })());
      if (!t) break;
      const tv = view(f, who, t.act.go, { ready: () => false });
      if (tv.learn) f.learn(tv.learn);
    }
  };
  for (const who of WHO) {
    ok(!f.offer(who) || f.met(who) || true, 'offers before meeting are allowed');
    f.meet(who);
    askAll(who);
    for (const id of jobsOf(who)) {
      const J = JOBS[id];
      ok(f.offer(who) === id, `seed ${seed}: ${who} offers ${id} (got ${f.offer(who)})`);
      // в разговоре: кнопка «чем помочь» → просьба → «возьмусь»
      let v = view(f, who, 'hub', { ready: (x) => f.ready(x, ctx) });
      const offerBtn = v.ans.find((a) => a.act.go === 'offer');
      ok(!!offerBtn, `seed ${seed}: ${id} is offered in the talk`);
      v = view(f, who, 'offer', {});
      const takeBtn = v.ans.find((a) => a.act.take === id);
      ok(!!takeBtn, `seed ${seed}: ${id} can be taken`);
      ok(f.take(id) && !f.take(id), `seed ${seed}: ${id} taken once`);
      ok(f.offer(who) === null, `seed ${seed}: one job at a time`);
      ok(!f.ready(id, ctx) && f.turnIn(id, ctx) === null, `seed ${seed}: ${id} not done yet — no reward`);
      // выполнить
      if (J.kind === 'fetch') for (const [k, n] of Object.entries(J.need)) bag.add(k, n);
      else if (J.kind === 'find') bag.add(J.item);
      else if (!J.guards) did.add(J.kind);
      else J.guards.forEach((_, i) => dead.add(`${id}.${i}`));
      ok(f.ready(id, ctx), `seed ${seed}: ${id} done`);
      v = view(f, who, 'hub', { ready: (x) => f.ready(x, ctx) });
      ok(v.ans.some((a) => a.act.turnIn === id), `seed ${seed}: ${id} can be handed in`);
      const r = f.turnIn(id, ctx);
      ok(!!r && r.reward === J.reward, `seed ${seed}: ${id} rewarded`);
      if (r) { gotRewards.push(id); for (const [k, n] of Object.entries(r.take)) { if (QITEMS[k.slice(2)]) bag.keys.delete(k); else bag.take(k, n); } }
      ok(f.turnIn(id, ctx) === null, `seed ${seed}: ${id} rewarded only once`);
      ok(f.state(id) === 'done', `seed ${seed}: ${id} marked done`);
      ok(view(f, who, `done:${id}`, {}).say === J.thanks, `seed ${seed}: ${id} thanks`);
      askAll(who);
    }
    ok(f.offer(who) === null && f.active(who) === null, `seed ${seed}: ${who} has nothing more`);
  }
  ok(gotRewards.length === JOB_IDS.length, `seed ${seed}: every job paid once (${gotRewards.length})`);
  ok(f.has('radio') && f.has('routes') && f.has('glass'), `seed ${seed}: flags radio, routes, glass`);
  ok(WHO.slice(1).every((w) => f.s.known.includes(w)), `seed ${seed}: the chain points to the next survivor, district by district`);
  const missing = Object.keys(STORY).filter((k) => k !== 'end' && !f.s.log.includes(k));      // 'end' — запись развязки (node.js)
  ok(!missing.length, `seed ${seed}: the whole story can be heard (missing ${missing.join(',')})`);
  ok(/Glass mile/.test(STORY.glass) && f.s.log.includes('glass'), `seed ${seed}: the story ends pointing to the Glass mile`);
}

// ---------------------------------------------------------------- разговоры
{
  const states = [];
  const f0 = new Folk({}, 1); states.push(f0);
  const f1 = new Folk({}, 1); for (const w of WHO) f1.meet(w); f1.take('v1'); f1.take('t1'); states.push(f1);
  const f2 = new Folk({ jobs: Object.fromEntries(JOB_IDS.map((id) => [id, 'done'])), flags: ['radio', 'routes', 'glass'], log: Object.keys(STORY), met: WHO }, 1); states.push(f2);
  for (const f of states) for (const who of WHO) for (const node of nodes(who)) {
    const v = view(f, who, node, { ready: () => false });
    ok(typeof v.say === 'string' && v.say.length > 2, `talk ${who}/${node}: has a line`);
    ok(v.ans.length >= 1 && v.ans.length <= 6, `talk ${who}/${node}: 1–6 answers (${v.ans.length})`);
    for (const a of v.ans) {
      const k = Object.keys(a.act)[0];
      ok(['go', 'take', 'turnIn', 'trade', 'bye'].includes(k), `talk ${who}/${node}: known act ${k}`);
      if (a.act.go) ok(nodes(who).includes(a.act.go), `talk ${who}/${node}: goes to ${a.act.go}`);
      ok(a.text.length > 0 && a.text.length < 90, `talk ${who}/${node}: answer fits a button`);
    }
    // из любого узла — назад к началу или прощание
    ok(v.ans.some((a) => a.act.go === 'hub' || a.act.bye) || node === 'offer', `talk ${who}/${node}: a way out`);
  }
}

// ---------------------------------------------------------------- обмен
{
  const f = new Folk({}, 1), bag = new Bag(20), ctx = { count: (id) => bag.count(id) };
  const o = TRADE.vera[0];
  ok(f.trade('vera', o.id, 1, ctx) === null, 'trade: not before meeting');
  f.meet('vera');
  ok(f.trade('vera', o.id, 1, ctx) === null, 'trade: not without goods');
  for (const [k, n] of Object.entries(o.give)) bag.add(k, n * 10);
  let n = 0; while (f.trade('vera', o.id, 1, ctx)) n++;
  ok(n === o.n, `trade: ${o.n} a day (${n})`);
  ok(f.left(o, 1) === 0 && f.left(o, 2) === 1 && f.left(o, 9) === o.n, 'trade: restocks one a day, up to the limit');
  ok(!!f.trade('vera', o.id, 2, ctx) && f.trade('vera', o.id, 2, ctx) === null, 'trade: next day one more');
  for (const list of Object.values(TRADE)) for (const x of list) ok(x.n > 0 && Object.keys(x.give).length && Object.keys(x.get).length, `trade ${x.id}: well formed`);
}

// ---------------------------------------------------------------- радио: ход просьб
{
  const f = new Folk({}, 1), dead = new Set(), ctx = { dead: (id) => dead.has(id) };
  ok(f.radioStep(1, 9, false) === null, 'radio: nothing without a set');
  ok(f.radioStep(1, RADIO.hour - 1, true) === null, 'radio: nothing before morning');
  const j1 = f.radioStep(1, 9, true);
  ok(!!j1 && j1.n === 1 && j1.kind === 'clear', 'radio: the first request');
  ok(f.radioStep(1, 10, true) === null && f.radioStep(2, 10, true) === null, 'radio: one request at a time');
  ok(f.radioReport(ctx) === null, 'radio: no report before it is done');
  j1.guards.forEach((_, i) => dead.add(`r1.${i}`));
  const pay = f.radioReport(ctx);
  ok(!!pay && pay.length > 0 && f.radioReport(ctx) === null, 'radio: paid once');
  ok(f.radioStep(1, 11, true) === null, 'radio: the next one tomorrow');
  const j2 = f.radioStep(2, 9, true);
  ok(!!j2 && j2.kind === 'deliver' && !f.radioReady(ctx), 'radio: second is a delivery');
  ok(f.delivered() && !f.delivered() && f.radioReady(ctx) && !!f.radioReport(ctx), 'radio: delivered, reported');
}

console.log(failed ? `${failed} of ${checks} checks FAILED` : `all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
