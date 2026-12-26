import { QUESTS } from './quests.js';
import { FOLK, WHO, JOBS, jobPlace, radioJob, needText } from './npc.js';
import { ITEMS, QITEMS } from './items.js';
import { USES, ZONES, AVENUE_Z, QUARTER, toWorldX, toWorldZ } from './citygen.js';
import { ROBOTS, bossSpot } from './robots.js';
import { nodeCores } from './node.js';
import { zoneName } from './convoy.js';
import { EV_NAME } from './events.js';
import { floorY } from './consts.js';
import { BEASTS } from './hunt.js';
import { T, TY, VIEW } from './tower.js';

// Все задания игры одним списком (вкладка QUEST): начальная цепочка и сюжет, дела выживших, просьбы по радио, письма
// и то, что происходит сейчас. Сам модуль ничего не хранит: каждое задание собирается из сохранения по своему id.
// Чистый: g — игра или то, что на неё похоже (test/journal.mjs).
//
// Задание: { id, group, from, title, text, steps: [{ t, done }], at: { x, y, z, label } | null, line, state, color };
// state: 'on' — идёт, 'ready' — осталось вернуться и сдать, 'done' — сделано. line — чем занят сейчас, одной строкой.

export const GROUP = { main: 'Story', people: 'People', radio: 'Radio', street: 'Right now', letter: 'Letter', goal: 'Your goal', hunt: 'Hunt', metro: 'Metro' };
const COLOR = { main: '#ffd24a', people: '#f2d08a', radio: '#7fd4ff', street: '#ffb04a', letter: '#e9e2a8', goal: '#ffd24a', hunt: '#ff8a7a', metro: '#b9a0ff' };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const EV_TEXT = {
  repair: 'Two machines are putting a third back together. Stop them, or there will be three.', survivor: 'Somebody climbed a garage roof, and machines wait below. Clear them and come closer.',
  drone: 'A small drone came down with its load. Take it before a patrol does.', alarm: 'An alarm rings on a house wall and calls every machine around. Somebody left a bag under it.',
};

// Что есть у игрока сейчас: id заданий, сделанные тоже. Порядок — порядок в списке.
export function questIds(g) {
  const s = g.save, f = g.people.folk, out = [], far = s.far || 0;
  if (s.goal) out.push('goal');
  out.push('start');
  if (!g.quest || s.cache) out.push('cache');
  if (s.cache) out.push('market');
  for (const id of Object.keys(JOBS)) if (f.state(id)) out.push(`job:${id}`);
  for (const who of WHO) if (f.s.known.includes(who) && !f.met(who)) out.push(`find:${who}`);
  if (s.cache && !f.met('vera') && !f.s.known.includes('vera')) out.push('find:vera');
  if (f.s.radio.job) out.push('radio');
  f.s.stash.forEach((_, i) => out.push(`stash:${i}`));
  if (s.drop && !s.drop.done) out.push('drop');
  if (g.events.cur && g.events.cur.st === 'on') out.push('event');
  if (g.people.convoyKnown()) out.push('convoy');
  if (s.gleaner && s.gleaner.st === 'on' && (s.gleaner.seen || (g.people.seesAll ? g.people.seesAll() : g.people.radioOn()))) out.push('glean');
  for (const z of Object.keys(s.hunt || {})) out.push(`hunt:${z}`);
  if (g.metro && s.metro && ((s.metro.near && s.metro.near.length) || s.metro.seen.length)) out.push('metro');
  if (g.lookout && g.lookout.at && (s.cache || far >= 1 || s.tower.f >= 0)) out.push('tower');
  for (const z of [2, 3]) if (far >= z) out.push(`dir${z}`);
  if (far >= 4 || f.s.log.includes('node') || f.s.log.includes('hub')) out.push('node');
  for (const id of f.s.log) if (id.startsWith('note:')) { const L = g.letter(id); if (L && L.to) out.push(id); }
  return out;
}

const place = (p, label) => (p ? { x: p.x, y: p.y || 0, z: p.z, label } : null);
const homeAt = (g, label) => { const hm = g.home; if (!hm.s || hm.inside) return null; const w = hm.wake(); return place(w, label); };

// Дело выжившего: шаги и место.
function job(g, jid) {
  const P = g.people, f = P.folk, J = JOBS[jid], name = FOLK[J.who].name, done = f.state(jid) === 'done', ready = !done && f.ready(jid, P.ctx()), all = done || ready, steps = [];
  if (J.kind === 'fetch') for (const [k, n] of Object.entries(J.need)) { const c = done ? n : Math.min(g.bag.count(k), n); steps.push({ t: `${ITEMS[k].name} ${c}/${n}`, done: c >= n }); }
  else if (J.kind === 'find') { const p = jobPlace(g.seed, jid); steps.push({ t: `${QITEMS[J.item.slice(2)].name}${p ? ` — ${USES[p.use].name.toLowerCase()}, ${{ shelf: 'the storeroom', desk: 'the office desk', safe: 'the office safe' }[p.tag]}` : ''}`, done: all }); }
  else if (J.kind === 'convoy') steps.push({ t: 'Bring down a hauler of a convoy', done: all });
  else if (J.kind === 'sab') { const n = done ? 0 : g.sites.sab.of(J.site).hp.filter((x) => x > 0).length; steps.push({ t: all ? 'Blow up the charging posts' : `Blow up the charging posts — ${n} left`, done: all }); }
  else { const n = done ? J.guards.length : J.guards.filter((_, i) => g.robots.dead.has(`${jid}.${i}`)).length; steps.push({ t: `Machines destroyed ${n}/${J.guards.length}`, done: n >= J.guards.length }); }
  steps.push({ t: `Go back to ${name}`, done });
  const t = done ? null : P.jobTarget(jid), at = t && t.x !== undefined ? place(t, t.label) : null;
  return { group: 'people', from: name, title: J.title, text: done ? `“${J.thanks}”` : `“${J.ask}”`, note: done ? '' : J.remind, steps, at, state: done ? 'done' : ready ? 'ready' : 'on', who: J.who,
    line: done ? 'Done' : ready ? `Done — go back to ${name}` : J.kind === 'convoy' && t ? (t.line || t.label).replace(`${J.title}: `, '') : steps.filter((x) => !x.done).slice(0, -1).map((x) => x.t).join(', ') };
}

// Собрать одно задание; null — такого сейчас нет.
export function questOf(g, id) {
  const s = g.save, P = g.people, f = P.folk, [kind, arg] = id.startsWith('note:') ? ['note', id] : id.split(':');
  const make = (group, o) => ({ id, group, color: COLOR[group], from: '', text: '', note: '', steps: [], at: null, state: 'on', line: '', ...o });
  switch (kind) {
    case 'goal': {
      const p = s.goal && g.places.find((x) => x.id === s.goal);
      return p ? make('goal', { title: USES[p.use].name, text: `${cap(USES[p.use].about)}.`, note: 'You marked it on the map. It is done when you walk in.', at: place(g.placeDoor(p), 'Entrance'), line: 'Marked on the map' }) : null;
    }
    case 'start': {
      const q = g.quest, S = g.qState || {}, cur = q ? QUESTS.indexOf(q) : QUESTS.length;
      return make('main', { title: 'A place to hold', text: q ? q.hint : 'You have a home that holds.', steps: QUESTS.map((x, i) => ({ t: x.text, done: i < cur || !!x.done(S) })), state: q ? 'on' : 'done', line: q ? q.text : 'Done' });
    }
    case 'cache': {
      const c = g.cachePos;
      return make('main', { title: 'The cache with a pistol', text: 'Somebody left a cache in a house nearby: a pistol and rounds for it. Every shot is heard three blocks away — keep it for when there is no other way.',
        steps: [{ t: c && c.num ? `Search apartment ${c.num}, floor ${c.f + 1}` : 'Search the marked house', done: !!s.cache }], at: s.cache || !c ? null : place(c.ex !== undefined ? { x: c.ex, y: 0, z: c.ez } : c, 'Cache house'), state: s.cache ? 'done' : 'on', line: s.cache ? 'Done' : 'Marked on the map' });
    }
    case 'market':
      return make('main', { title: 'Reach the Old market', text: 'The next district lies across the avenue to the north: police, gun shops, hardware stores, pharmacies — and class 1 machines.', steps: [{ t: 'Cross the avenue', done: !!s.market }],
        at: s.market ? null : { x: Math.round(g.body.x / 24) * 24, y: 0, z: AVENUE_Z, label: 'Across the avenue, north' }, state: s.market ? 'done' : 'on', line: s.market ? 'Done' : 'North, across the avenue' });
    case 'dir2': case 'dir3': {
      const z = +kind[3], dead = !!(s.bosses && s.bosses[`director${z}`]), name = ROBOTS[`director${z}`].name;
      return make('main', { title: name, text: `The machine that keeps the orders of ${ZONES[z].name}. Plated everywhere: shoot off its weapon, sensor and power nodes, and it opens up. ${z === 2 ? 'Cored' : 'Tungsten'} rounds only. Its yard holds what it guarded.`,
        steps: [{ t: 'Destroy the director', done: dead }], at: dead ? null : place(bossSpot(g.seed, z), name), state: dead ? 'done' : 'on', line: dead ? 'Done' : ZONES[z].name });
    }
    case 'node': {
      const ended = !!(s.node && s.node.ended), shield = !(s.bosses && s.bosses.director4), cores = nodeCores(g.seed), left = cores.filter((c) => !g.robots.dead.has(c.id)), n = cores.length - left.length, there = (s.far || 0) >= 4;
      const c = !shield && left[0], near = shield ? place(bossSpot(g.seed, 4), 'The Hub director') : c ? place(c, `Core on floor ${c.f + 1}`) : null;
      return make('main', { title: 'Silence the Node', text: 'Every order in the city comes from the Node, in the middle of the Hub. Its director holds a shield over the cores: take the director first. Each broken core calls three waves of machines.',
        steps: [{ t: 'Reach the Hub, beyond the fourth avenue', done: there || ended }, { t: 'Destroy the Hub director', done: !shield || ended }, { t: `Break the cores ${ended ? cores.length : n}/${cores.length}`, done: ended }],
        at: ended ? null : near, state: ended ? 'done' : 'on', line: ended ? 'Done' : !there ? 'Find a way to the Hub' : shield ? 'The Hub director first' : `Cores broken ${n}/${cores.length}` });
    }
    case 'hunt': {
      const h = s.hunt && s.hunt[arg], B = BEASTS[+arg];
      if (!h || !B) return null;
      const done = h.st === 'done', a = done ? null : g.hunt.at(+arg), label = a && a.ring ? 'Look for traces in the circle' : `${B.name} lives here`;
      return make('hunt', { title: B.name, from: ZONES[+arg].name, text: h.f >= 3 || done ? B.text : 'One machine of this district has a name. Walk the yards inside the circle on the map and look for scratches, wreckage, spent casings. Each trace makes the circle smaller.',
        note: done ? '' : `The reward is a gun attachment found nowhere else${h.hp ? '. It is already hurt' : ''}.`, steps: [{ t: `Find its traces ${done ? 3 : h.f}/3`, done: h.f >= 3 || done }, { t: `Destroy ${B.name}`, done }],
        at: a ? { x: a.x, y: a.y, z: a.z, label } : null, state: done ? 'done' : 'on', line: done ? 'Done' : h.f < 3 ? `Traces ${h.f}/3 — look inside the circle` : B.habit === 'night' ? 'It comes out at nine in the evening' : 'You know where it lives' });
    }
    case 'metro': {
      const M = g.metro, m = s.metro, n = m.on.length, b = g.body, under = M.under(), left = M.P.stations.filter((S) => !m.on.includes(S.i)), next = left.sort((p, q) => Math.abs(p.z - b.z) - Math.abs(q.z - b.z))[0];
      const e = next && !under ? next.entries.reduce((p, q) => (Math.hypot(q.top.x - b.x, q.top.z - b.z) < Math.hypot(p.top.x - b.x, p.top.z - b.z) ? q : p), next.entries[0]) : null;
      const at = !next ? null : under ? { x: next.sw.x, y: next.sw.y, z: next.sw.z, label: `Breaker of ${next.name} station` } : e ? { ...e.top, label: `Metro entrance — ${next.name}` } : null;
      return make('metro', { title: 'The line under the city', text: 'One metro line joins all five districts. Its machines hardly see, but they hear every step, and a lamp gives you away. A breaker on each platform brings the lights back, opens the service room and lets the railcar run to the next station with power.',
        steps: M.P.stations.map((S) => ({ t: `Power at ${S.name}`, done: m.on.includes(S.i) })), at, state: n === 5 ? 'done' : 'on', line: n === 5 ? 'The whole line runs' : `Stations with power ${n}/5` });
    }
    case 'tower': {
      const L = g.lookout, m = s.tower, f = m.f, a = L.at, done = m.n > 0, here = L.floor() >= 0;
      return make('main', { title: 'The Spire', from: ZONES[2].name, text: 'A tower with a tall mast: its red light blinks over the roofs, far across the city. The stairs are broken in three places, and there the way up is outside or through the lift shaft. From the roof you see the whole city.', note: done ? '' : 'Falling from there kills — unless you carry a canopy.',
        steps: [{ t: 'Get inside', done: f >= 0 }, { t: 'Take the balcony ladder from floor 4', done: f >= 5 }, { t: 'Climb the lift shaft from floor 9', done: f >= 10 }, { t: 'Get to the roof', done: f >= T.n }, { t: 'Look through the viewer', done }],
        at: done ? null : f >= T.n || here ? { x: a.x + VIEW.x, y: TY(T.n), z: a.z + VIEW.z, label: 'The roof of the Spire' } : { x: a.x, y: 0, z: a.z - 2, label: 'The Spire — the way in' }, state: done ? 'done' : 'on', line: done ? 'Done' : f < 0 ? 'In Glass mile, under the red light' : `Been up to ${f >= T.n ? 'the roof' : `floor ${f + 1}`}` });
    }
    case 'job': return JOBS[arg] && f.state(arg) ? make('people', job(g, arg)) : null;
    case 'find': {
      const F = FOLK[arg];
      if (!F || f.met(arg)) return null;
      const lead = !f.s.known.includes(arg), t = P.homeOf(arg, '');
      return make('people', { title: lead ? 'Smoke over a roof' : `Find ${F.name}`, text: lead ? 'Someone is alive over there. Walk in, and they will speak first.' : `Somebody told you about ${F.name}. Look for ${F.signText}.`, steps: [{ t: lead ? 'See who it is' : `Meet ${F.name}`, done: false }],
        at: t && place(t, t.label), line: `Look for ${F.signText}` });
    }
    case 'radio': {
      const J = f.s.radio.job ? radioJob(g.seed, f.s.radio.job.n) : null;
      if (!J) return null;
      const ready = f.radioReady(P.ctx()), n = J.kind === 'clear' ? J.guards.filter((_, i) => g.robots.dead.has(`r${J.n}.${i}`)).length : 0, first = J.kind === 'deliver' ? `Leave ${needText(J.need)} at the entrance` : `Machines destroyed ${n}/${J.guards.length}`;
      return make('radio', { title: J.title.replace(/^A request on the radio: /, '').replace(/^./, (c) => c.toUpperCase()), from: 'A voice on the radio', text: J.ask, steps: [{ t: first, done: ready }, { t: 'Report on the radio at home', done: false }], state: ready ? 'ready' : 'on',
        at: ready ? homeAt(g, 'Home — report on the radio') : place(J.kind === 'deliver' ? J.to : J.at, first), line: ready ? 'Done — report on the radio at home' : first, report: ready });
    }
    case 'stash': {
      const st = f.s.stash[+arg];
      return st ? make('people', { title: st.label, text: 'It was given to you. Take what you can carry.', steps: [{ t: 'Get to the stash', done: !!st.done }], at: st.done ? null : place(st, st.label), state: st.done ? 'done' : 'on', line: st.done ? 'Done' : 'Marked on the map' }) : null;
    }
    case 'drop': {
      const d = s.drop;
      return d && !d.done ? make('street', { title: 'Supply drop', text: 'A cargo drone came down: boards, iron, cloth, food and bandages. Machines guard it.', steps: [{ t: 'Reach the wreck', done: false }], at: place(d, 'Supply drop'), line: 'Guarded' }) : null;
    }
    case 'event': {
      const e = g.events.cur;
      return e && e.st === 'on' ? make('street', { title: EV_NAME[e.kind], text: EV_TEXT[e.kind], note: 'It will not last long, and you can walk past.', at: place(e, EV_NAME[e.kind]), line: 'Not for long' }) : null;
    }
    case 'convoy': {
      const c = P.convoyKnown();
      if (!c) return null;
      const m = c.live && (c.live.members.find((r) => r.d.hauler) || c.live.members[0]), when = c.on ? 'on the move now' : c.later ? `day ${c.day}, after two` : 'today, after two';
      return make('street', { title: `Convoy — ${zoneName(c.zone)} avenue`, text: 'Machines of that district around a slow, unarmed hauler, on the north side of the avenue. The cargo is yours if the hauler goes down whole; blown up, only a third is left.', steps: [{ t: 'Bring the hauler down', done: false }], at: m ? place(m, 'The convoy') : null, line: cap(when) });
    }
    case 'glean': {
      const G = s.gleaner, p = G && G.st === 'on' ? g.gleaners.now() : null;
      if (!p) return null;
      const at = G.seen ? { x: G.seen[0], z: G.seen[1] } : { x: p.qx * QUARTER, z: p.qz * QUARTER };
      return make('street', { title: 'A gleaner with a load', text: 'It walks from house to house and carries everything to a hideout. Follow it unseen and take it all, or shoot it down and take what is on its back.', at: place(at, G.seen ? 'Seen here last' : 'Somewhere in this block'), line: G.seen ? 'Seen here last' : 'Heard on the radio' });
    }
    case 'note': {
      const L = g.letter(id), to = L && L.to;
      if (!to || !f.s.log.includes(id)) return null;
      const b = to.plan.b, sec = to.plan.secs.find((x) => x.units.includes(to.unit)) || to.plan.secs[0], done = !!s.city.seen[to.unit.key];
      return make('letter', { title: `Apartment ${to.unit.num}, floor ${to.unit.f + 1}`, from: `A letter from apartment ${L.num}`, text: `“${L.text}”`, steps: [{ t: `Look into apartment ${to.unit.num}`, done }], at: done ? null : { x: toWorldX(b, sec.uc, b.D + 1.2), y: floorY(0), z: toWorldZ(b, sec.uc, b.D + 1.2), label: `Entrance — apartment ${to.unit.num}, floor ${to.unit.f + 1}` },
        state: done ? 'done' : 'on', line: done ? 'Done' : 'The rest is hidden there' });
    }
  }
  return null;
}

// Весь список: { on, done }. Сверху — то, что осталось сдать; сделанные — последние сверху.
export function questLog(g) {
  const all = questIds(g).map((id) => questOf(g, id)).filter(Boolean), on = all.filter((q) => q.state !== 'done');
  return { on: [...on.filter((q) => q.state === 'ready'), ...on.filter((q) => q.state === 'on')], done: all.filter((q) => q.state === 'done').reverse() };
}
