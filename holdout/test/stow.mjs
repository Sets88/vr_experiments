// Кнопки «сложить» у ящика (Bag.pour), модель арбалета и отмычка. Запуск: node holdout/test/stow.mjs
import { Bag, pours } from '../js/player.js';
import { ITEMS } from '../js/items.js';
import { WEAR } from '../js/wear.js';
import { XBOW } from '../js/arsenal.js';
import { LOCKS, PICK, pinAngle } from '../js/places.js';

let failed = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { failed++; console.log('  FAIL', msg); } };
const mat = (id) => ITEMS[id].group === 'mat';
const total = (...bags) => { const o = {}; for (const b of bags) for (const c of b.cells) if (c) o[c.id] = (o[c.id] || 0) + c.n; return JSON.stringify(Object.entries(o).sort()); };
const wearId = Object.keys(WEAR)[0], mats = Object.keys(ITEMS).filter(mat);

{ // все материалы, и только они
  const b = new Bag(20), c = new Bag(40);
  b.add('wood', 7); b.add('iron', 6); b.add('bandage', 2); b.putWeapon('bat', { q: 2, wear: 5 });
  const was = total(b, c), r = b.pour(c, mat);
  ok(r.moved === 13 && r.left === 0, `13 materials moved (${r.moved}, ${r.left})`);
  ok(!b.count('wood') && !b.count('iron') && b.count('bandage') === 2 && b.count('bat') === 1, 'the rest stays in the bag');
  ok(total(b, c) === was, 'nothing lost or doubled');
}
{ // то, что уже есть; оружие и одежда — никогда
  const b = new Bag(20), c = new Bag(40);
  b.add('bandage', 4); b.add('wood', 3); b.putWeapon('bat', { q: 2, wear: 5 }); b.putWeapon(wearId, { q: 1, wear: 2 });
  c.add('bandage', 1); c.putWeapon('bat', { q: 0, wear: 0 }); c.putWeapon(wearId, { q: 0, wear: 0 });
  const have = new Set(c.cells.filter(Boolean).map((x) => x.id)), was = total(b, c), r = b.pour(c, (id) => have.has(id));
  ok(r.moved === 4 && c.count('bandage') === 5, 'bandages join the bandages');
  ok(b.count('wood') === 3 && b.count('bat') === 1 && b.count(wearId) === 1, 'other things, weapons and clothes stay');
  ok(b.cells.find((x) => x && x.id === 'bat').g.wear === 5, 'the bat keeps its state');
  ok(total(b, c) === was, 'nothing lost or doubled');
  ok(!pours('bat') && !pours(wearId) && pours('wood'), 'what pours');
}
{ // ящик почти полон: уходит сколько влезло, остальное на месте
  const b = new Bag(20), c = new Bag(1), st = ITEMS.wood.stack;
  c.add('wood', st - 1); b.add('wood', 3);
  const r = b.pour(c, mat);
  ok(r.moved === 1 && r.left === 2 && b.count('wood') === 2 && c.count('wood') === st, `a full crate takes what fits (${JSON.stringify(r)})`);
  const z = b.pour(c, mat);
  ok(z.moved === 0 && z.left === 2, 'and then nothing');
}
{ // случайные сумки: сумма всегда та же
  for (let k = 0; k < 300; k++) {
    const b = new Bag(20), c = new Bag(1 + k % 6);
    for (let i = 0; i < 8; i++) (i % 3 ? b : c).add(mats[(k * 7 + i * 5) % mats.length], 1 + (k + i) % 9);
    const was = total(b, c), n = b.cells.reduce((a, x) => a + (x ? x.n : 0), 0), r = b.pour(c, mat);
    ok(total(b, c) === was && r.moved + r.left === n, `random bag ${k}`);
  }
}
// арбалет: прицел выше стрелы и крышки замка, тетива идёт по желобу, ничего не торчит поперёк линии прицела
ok(XBOW.rail === 0.05 && XBOW.rest < XBOW.cock && XBOW.sight.f < XBOW.rest && XBOW.sight.r > XBOW.cock, 'string and sight in order');
for (const b of XBOW.body) {
  ok(b.slice(0, 6).every(Number.isFinite), 'finite box');
  if (Math.abs(b[0]) - b[3] / 2 < 0.001) ok(b[1] + b[4] / 2 < XBOW.sight.y, `box at ${b.slice(0, 3)} does not cover the sight line`);
}
// отмычка: до любого штифта рука дотягивается; первый промах никогда не ломает
for (let i = 0; i < 2000; i++) for (let k = 0; k < 5; k++) ok(Math.abs(pinAngle(`apt:${i}`, k)) <= PICK.sweep, 'pin in reach');
ok(PICK.bend < 1 && Object.values(LOCKS).every((l) => l.pins > 0), 'one miss does not snap a pick');

console.log(failed ? `${failed} of ${checks} FAILED` : `all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
