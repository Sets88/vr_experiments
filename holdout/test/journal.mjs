// Вкладка QUEST: список всех заданий (js/journal.js). node holdout/test/journal.mjs
import { questIds, questOf, questLog, GROUP } from '../js/journal.js';
import { QUESTS, currentQuest } from '../js/quests.js';
import { Folk, FOLK, WHO, JOBS, JOB_IDS, STASH, jobPlace } from '../js/npc.js';
import { nodeCores } from '../js/node.js';
import { Town } from '../js/citymesh.js';
import { pickEvent } from '../js/events.js';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; if (bad < 40) console.log(`  FAIL ${m}`); } };
// Игра в том объёме, который нужен списку.
function game(seed = 1, save = {}) {
  const s = { goal: '', track: '', city: { seen: {} }, npc: {}, bosses: {}, node: {}, ...save }, folk = new Folk(s.npc, seed), bag = {}, dead = new Set(), town = new Town(seed);
  const g = { seed, save: s, body: { x: 0, y: 0, z: 0 }, needs: { day: 3, hour: 9 }, quest: null, qState: {}, places: [], robots: { dead }, events: { cur: null }, gleaners: { now: () => null }, cachePos: { x: 9, y: 0, z: 9, num: 4, f: 1, ex: 8, ez: 8 },
    bag: { count: (id) => bag[id] || 0, has: (id) => !!bag[id] }, stuff: bag, home: { s: { k: 1 }, inside: false, wake: () => ({ x: 1, y: 0, z: 1 }) }, sites: { sab: { of: () => ({ hp: [5, 5, 0] }) } }, letter: () => null, did: false, town };
  g.people = { folk, ctx: () => ({ count: g.bag.count, has: g.bag.has, dead: (id) => dead.has(id), did: () => g.did }), radioOn: () => true, convoyKnown: () => null, homeOf: (w) => ({ x: 5, y: 0, z: 5, label: FOLK[w].name }),
    jobTarget: (id) => { const p = jobPlace(seed, id); return p ? { x: p.x, y: p.y, z: p.z, label: 'there' } : { line: `${JOBS[id].title}: somewhere` }; } };
  return g;
}
const fine = (q, m) => {
  ok(q && q.title && GROUP[q.group] && /^#/.test(q.color) && ['on', 'ready', 'done'].includes(q.state) && q.line, `${m}: whole`);
  if (!q) return;
  ok(!JSON.stringify(q).match(/undefined|NaN|\[object/), `${m}: no holes in the text — ${JSON.stringify(q).slice(0, 200)}`);
  if (q.at) ok([q.at.x, q.at.y, q.at.z].every(Number.isFinite) && q.at.label, `${m}: the place is a place`);
  if (q.state === 'done') ok(!q.at && q.steps.every((s) => s.done), `${m}: nothing left to do`); else ok(!q.steps.length || q.steps.some((s) => !s.done), `${m}: something left to do`);
};
{ // новая игра: одна цепочка, сделанные шаги отмечены
  const g = game(); g.qState = { visited: 1, hammer: true }; g.quest = currentQuest(g.qState); const L = questLog(g);
  ok(L.on.length === 1 && L.on[0].id === 'start' && !L.done.length, `a new game: ${L.on.map((q) => q.id)}`); fine(L.on[0], 'start');
  ok(L.on[0].steps.length === QUESTS.length && L.on[0].steps.filter((s) => s.done).length === 2 && L.on[0].line === g.quest.text, 'steps of the first chain');
}
// каждое дело выживших: взято, выполнено, сдано
for (const id of JOB_IDS) {
  const g = game(), f = g.people.folk, J = JOBS[id];
  ok(!questIds(g).includes(`job:${id}`) && questOf(g, `job:${id}`) === null, `${id}: not taken — not listed`);
  f.take(id); let q = questOf(g, `job:${id}`); fine(q, id); ok(q.state === 'on' && q.from === FOLK[J.who].name && q.text.includes(J.ask) && questLog(g).on.some((x) => x.id === `job:${id}`), `${id}: taken`);
  for (const [k, c] of Object.entries(J.need || {})) g.stuff[k] = c; if (J.item) g.stuff[J.item] = 1; (J.guards || []).forEach((_, i) => g.robots.dead.add(`${id}.${i}`)); g.did = true;
  q = questOf(g, `job:${id}`); fine(q, `${id} ready`); ok(q.state === 'ready' && q.steps.filter((s) => !s.done).length === 1 && questLog(g).on[0].id === `job:${id}`, `${id}: ready — on top of the list`);
  ok(!!f.turnIn(id, g.people.ctx()), `${id}: turned in`); q = questOf(g, `job:${id}`); fine(q, `${id} done`); ok(q.state === 'done' && questLog(g).done.some((x) => x.id === `job:${id}`), `${id}: among the finished`);
}
{ // радио
  const g = game(), f = g.people.folk; let kinds = new Set();
  for (let k = 1; k < 14; k++) { f.s.radio.job = { n: k, st: 'on', done: false }; const J = f.radioJob(); if (!J) continue; kinds.add(J.kind); fine(questOf(g, 'radio'), `radio ${k}`); f.s.radio.job.done = true; const q = questOf(g, 'radio'); fine(q, `radio ${k} ready`); ok(q.state === 'ready' && q.report, `radio ${k}: report it`); }
  ok(kinds.size === 2, 'both kinds of requests');
}
{ // сюжет, люди, улица
  const g = game(1, { cache: 1, market: 1, far: 4, drop: { x: 1, y: 0, z: 2, done: false }, bosses: { director2: 1 } }), f = g.people.folk; f.s.known.push('tomas'); f.s.stash.push({ id: 'v2', x: 1, y: 0, z: 1, label: STASH.v2.label, done: false });
  let L = questLog(g); for (const q of [...L.on, ...L.done]) fine(q, q.id);
  for (const id of ['dir3', 'node', 'find:tomas', 'find:vera', 'stash:0', 'drop']) ok(L.on.some((q) => q.id === id), `${id} is going on (${L.on.map((q) => q.id)})`);
  for (const id of ['start', 'cache', 'market', 'dir2']) ok(L.done.some((q) => q.id === id), `${id} is finished`);
  ok(questOf(g, 'node').at.label === 'The Hub director', 'the director first'); g.save.bosses.director4 = 1; const C = nodeCores(1); g.robots.dead.add(C[0].id);
  const q = questOf(g, 'node'); ok(q.at.x === C[1].x && q.line.includes(`1/${C.length}`), 'then the cores, one by one'); g.save.node.ended = true; fine(questOf(g, 'node'), 'the end'); ok(questOf(g, 'node').state === 'done', 'the story ends');
  const seen = new Set(); for (let k = 1; k < 60; k++) { const e = pickEvent(1, k, 0, -3); if (!e) continue; seen.add(e.kind); g.events.cur = { ...e, st: 'on' }; fine(questOf(g, 'event'), e.kind); } ok(seen.size === 4, 'every street event'); g.events.cur.st = 'done'; ok(!questOf(g, 'event'), 'over — gone from the list');
}
{ // письма: ведут — в списке, просто рассказывают — нет
  const g = game(), f = g.people.folk; let led = 0, told = 0;
  for (let x = -2; x <= 2; x++) for (const b of g.town.quarter(x, -2).buildings) { const plan = g.town.plan(b.id); for (const u of plan.units) if (u.tale && u.tale.note) {
    const id = `note:${u.key}`, to = u.tale.to && plan.byKey.get(u.tale.to); g.letter = () => ({ name: 'x', text: u.tale.note, num: u.num, to: to ? { plan, unit: to } : null });
    ok(questOf(g, id) === null, 'not read yet'); f.s.log = [id];
    if (!to) { told++; ok(!questIds(g).includes(id), 'a story only'); continue; }
    led++; fine(questOf(g, id), id); g.save.city.seen[to.key] = [1]; fine(questOf(g, id), `${id} done`); ok(questOf(g, id).state === 'done', 'found'); f.s.log = [];
  } }
  ok(led > 0 && told > 0, `letters ${led} leading, ${told} telling`);
}
for (const id of ['job:zz', 'stash:9', 'goal', 'radio', 'find:nobody', 'zz', 'note:zz']) ok(questOf(game(), id) === null, `${id}: nothing`);
void WHO;
console.log(bad ? `journal: ${bad} of ${n} FAILED` : `journal: ${n} checks passed`);
process.exit(bad ? 1 : 0);
