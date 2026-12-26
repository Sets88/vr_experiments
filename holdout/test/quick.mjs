// Кольца быстрого доступа (quick.js), прицельные точки оружия (arsenal.js sight) и мелочи этого круга. Запуск из
// корня: node holdout/test/quick.mjs
//
// Проверяется: раскладка по умолчанию и из сохранения (стрелки пустые, чужое отброшено); что видно на месте —
// оружие, пустое место, молоток без молотка; история двух последних выборов (короткое B — туда и обратно);
// прицельные точки у каждого ствола на одной высоте (линия прицела параллельна стволу), над стволом, мушка
// впереди целика, видны сзади (не внутри коробок модели) и не ниже среза; сумка помнит, что в ней бывало.
import { register } from 'node:module';
import { QUICK, QUICK_NAV, isNav, defaultQuick, loadQuick, entryInfo, remember, ENTRIES } from '../js/quick.js';
import { GUNS } from '../js/arsenal.js';
import { Bag } from '../js/player.js';

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, n) { return s === 'three' ? { url: ${JSON.stringify(new URL('../../engine/vendor/three.module.js', import.meta.url).href)}, shortCircuit: true } : n(s, c); }`));
const { Arms } = await import('../js/weapons.js');

let failed = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failed++; console.log('  FAIL', msg); } };

// 1. раскладка
const d = defaultQuick();
ok(d.length === 16 && QUICK_NAV.every((k, p) => d[p * 8 + k] === null) && isNav(2) && isNav(14) && !isNav(6) && !isNav(10), 'two rings of eight, the arrow places are empty');
ok(['hands', 'slot0', 'slot1', 'slot2', 'slot3', 'slot4'].every((e) => d.indexOf(e) >= 0 && d.indexOf(e) < 8), 'the first ring holds hands and all five weapon places');
ok(new Set(d.filter(Boolean)).size === d.filter(Boolean).length, 'nothing twice');
const L = loadQuick(['slot1', 'nope', 'hands', ...new Array(13).fill(null)]);
ok(L[0] === 'slot1' && L[1] === null && L[2] === null, 'a saved layout: unknown dropped, an arrow place stays empty');
ok(loadQuick(null).join() === d.join() && loadQuick([1, 2]).join() === d.join(), 'no layout or a broken one — the default');

// 2. что на месте
const bag = new Bag();
const game = {
  mods: { dur: 1, mwear: 1, melee: 1, mknock: 1, gun: 1, spread: 1, noise: 1, gwear: 1 }, weak: { power: 1, spread: 1 }, bag,
  sfx: new Proxy({}, { get: () => () => {} }), hud: { toast() {} }, needs: { blow() {} }, noise() {}, time: 0, hp: 50, dirty: false,
  app: { state: { mode: 'vr' } }, home: { s: null, cancel() {} }, save: { wear: {} }, lamp: false,
};
const A = new Arms(game);
const i = A.give('machete', { q: 2, wear: 0, fx: [] });
ok(entryInfo(`slot${i}`, A, bag, game).ok && entryInfo(`slot${i}`, A, bag, game).label === 'Machete', 'a weapon place with a machete');
ok(!entryInfo('slot3', A, bag, game).ok, 'an empty place is grey');
ok(!entryInfo('hammer', A, bag, game).ok, 'no hammer — grey');
bag.add('hammer', 1); bag.add('bandage', 2);
ok(entryInfo('hammer', A, bag, game).ok && entryInfo('heal', A, bag, game).sub.startsWith('2 bandage'), 'hammer and bandages in the bag');
ok(!entryInfo('build', A, bag, game).ok && entryInfo('hands', A, bag, game).ok, 'no shelter — no project; hands always');
ok(ENTRIES.every(([e]) => entryInfo(e, A, bag, game)), 'every action has a tile');

// 3. история: короткое B — второе из двух последних
let h = [null, null];
h = remember(h, 'slot0'); h = remember(h, 'slot2');
ok(h.join() === 'slot2,slot0', 'two last picks');
h = remember(h, h[1]);
ok(h.join() === 'slot0,slot2', 'a short press takes the other, and back');
ok(remember(h, 'slot0') === h, 'the same again changes nothing');

// 4. прицельные точки: зелёная на мушке, красные на целике — на одной высоте, линия параллельна стволу
const inBox = (b, x, y, z, m = 0.0004) => !b.slice(7).some((v) => v && typeof v === 'object') && Math.abs(x - b[0]) < b[3] / 2 - m && Math.abs(y - b[1]) < b[4] / 2 - m && Math.abs(z - b[2]) < b[5] / 2 - m;
for (const [id, G] of Object.entries(GUNS)) {
  const S = G.sight;
  ok(S && typeof S.y === 'number', `${id}: has sights`);
  if (!S) continue;
  ok(S.f < S.r && S.r - S.f > 0.15, `${id}: the front sight is ahead of the rear one (${(S.r - S.f).toFixed(2)} m apart)`);
  ok(S.y > G.muzzle[1] + 0.015 && S.y - G.muzzle[1] < 0.09, `${id}: the sight line ${((S.y - G.muzzle[1]) * 100).toFixed(1)} cm over the bore`);
  ok(S.f > G.muzzle[2], `${id}: the front sight is behind the muzzle`);
  // точка видна стрелку: не внутри коробок, и между ней и глазом (сзади, по линии) нет коробки выше линии
  const parts = [...G.body, ...G.slide];
  for (const [x, z, nm] of [[0, S.f, 'front'], [-S.gap, S.r, 'rear L'], [S.gap, S.r, 'rear R']]) ok(!parts.some((b) => inBox(b, x, S.y, z)), `${id}: the ${nm} dot is on a surface, not inside the model`);
  // линия прицела свободна: от целика до мушки ни одна коробка не пересекает её посередине
  let blocked = null;
  for (let t = 0.05; t < 0.95; t += 0.05) { const z = S.r + (S.f - S.r) * t; const b = parts.find((q) => inBox(q, 0, S.y, z, 0)); if (b) { blocked = z; break; } }
  ok(blocked === null, `${id}: nothing blocks the line between the sights${blocked !== null ? ` (at z ${blocked.toFixed(3)})` : ''}`);
}

// 5. сумка помнит, что в ней бывало (справка RESOURCES)
{
  const b = new Bag(); b.add('nails', 4); b.take('nails', 4);
  ok(b.seen.has('nails') && !b.count('nails'), 'used up, still in the list');
  const c = new Bag().load(JSON.parse(JSON.stringify(b)));
  ok(c.seen.has('nails'), 'the list survives a save');
  const old = new Bag().load({ cells: [['wood', 3]] });
  ok(old.seen.has('wood'), 'an older save: what is in the bag counts');
}

console.log(failed ? `${failed} of ${checks} checks failed` : `all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
