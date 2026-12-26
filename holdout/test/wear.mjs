// Надетое (wear.js): голова, тело, спина; электрическая ловушка; сумка меняет размер. Запуск из корня:
// node holdout/test/wear.mjs
//
// Проверяется: у каждой вещи есть место, модель, рецепт; жилеты чинятся; рюкзаки по лестнице — каждый следующий
// больше, грейд добавляет; жилет берёт долю и дырявый — ничего; старое сохранение со сшитым рюкзаком получает его
// надетым; сумка уменьшается, только если вещи помещаются, и ничего не теряет; ловушка по чертежу, бьёт сквозь
// броню и дальше шиповой; чертежи новых вещей лежат в городе.
import { WEAR, WEAR_SLOTS, CELL_BONUS, packCells, vestAbsorb, vestDur, wearCond, wearRows, loadWorn, isWear } from '../js/wear.js';
import { ITEMS, GROUPS } from '../js/items.js';
import { RECIPES, BLUEPRINTS, known, bpHint } from '../js/craft.js';
import { Bag, BAG_CELLS } from '../js/player.js';
import { SH, BUILD } from '../js/shelter.js';
import { bpWhere } from '../js/places.js';

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };

// --- вещи
for (const [id, W] of Object.entries(WEAR)) {
  ok(WEAR_SLOTS.includes(W.slot), `${id}: a slot`);
  ok(ITEMS[id] && ITEMS[id].group === 'wear' && ITEMS[id].stack === 1 && ITEMS[id].model.length > 0, `${id}: an item of the wear group, one per cell, with a model`);
  ok(RECIPES.some((r) => r.out === id), `${id}: can be made`);
  ok(wearRows({ id, q: 0, wear: 0 }).length > 0, `${id}: says what it does`);
  if (W.dur) ok(RECIPES.some((r) => r.repair === id), `${id}: can be repaired`);
  ok(isWear(id), `${id}: isWear`);
}
ok(GROUPS.some(([g]) => g === 'wear'), 'the bag has a WEAR filter');
for (const sl of WEAR_SLOTS) ok(Object.values(WEAR).some((W) => W.slot === sl), `slot ${sl}: something goes there`);
ok(WEAR.headlamp.light && WEAR.nvg.nv, 'a headlamp lights, goggles see in the dark');
ok(RECIPES.find((r) => r.out === 'headlamp').cost.flashlight === 1 && !RECIPES.find((r) => r.out === 'headlamp').bp, 'a headlamp is a flashlight on a strap, no blueprint');
ok(RECIPES.find((r) => r.out === 'nvg').bp === 'nvg' && RECIPES.find((r) => r.out === 'nvg').cost.hubsteel >= 1, 'goggles: late, by blueprint, need Hub steel');

// --- рюкзаки: лестница, грейд
const packs = ['pack_sack', 'pack', 'pack_hike', 'pack_frame'];
for (let i = 1; i < packs.length; i++) ok(WEAR[packs[i]].cells > WEAR[packs[i - 1]].cells, `${packs[i]} holds more than ${packs[i - 1]}`);
for (let q = 1; q < 5; q++) ok(packCells({ id: 'pack', q }) > packCells({ id: 'pack', q: q - 1 }), `pack grade ${q} holds more`);
ok(packCells({ id: 'pack', q: 0 }) === 16 && packCells({ id: 'pack_frame', q: 4 }) === 32 + CELL_BONUS[4] && packCells(null) === 0 && packCells({ id: 'vest_soft', q: 3 }) === 0, 'pack cells');
ok(!RECIPES.find((r) => r.out === 'pack_sack').bp && RECIPES.find((r) => r.out === 'pack_sack').at === 'hand', 'a sack is sewn by hand, no blueprint');

// --- жилеты
const vests = ['vest_soft', 'vest_plate', 'vest_heavy'];
for (let i = 1; i < vests.length; i++) ok(WEAR[vests[i]].absorb > WEAR[vests[i - 1]].absorb && WEAR[vests[i]].dur > WEAR[vests[i - 1]].dur, `${vests[i]} stops more and lasts longer`);
const v = { id: 'vest_plate', q: 0, wear: 0 };
ok(Math.abs(vestAbsorb(v) - 0.4) < 1e-9 && vestAbsorb({ ...v, q: 4 }) > vestAbsorb(v) && vestAbsorb({ ...v, q: 4 }) < 0.45, 'absorb, a little more by grade');
ok(vestAbsorb({ ...v, wear: vestDur(v) }) === 0 && wearCond({ ...v, wear: vestDur(v) }) === 0 && wearCond(v) === 1, 'a vest worn through stops nothing');
ok(vestDur({ ...v, q: 2 }) > vestDur(v), 'a better grade lasts longer');
ok(vestAbsorb(null) === 0 && vestAbsorb({ id: 'headlamp', q: 0, wear: 0 }) === 0, 'no vest — nothing');
ok(WEAR.vest_heavy.slow < 1 && !WEAR.vest_soft.slow, 'heavy plates slow you down, a padded vest does not');

// --- сохранение
const w0 = loadWorn(null, {});
ok(!w0.head && !w0.body && !w0.back, 'a new game: nothing worn');
const w1 = loadWorn(null, { pack: 1 });
ok(w1.back && w1.back.id === 'pack' && packCells(w1.back) === 16, 'an old save with the sewn backpack: it is worn');
const w2 = loadWorn({ head: { id: 'nvg', q: 9, wear: -3 }, body: { id: 'pack', q: 1 }, back: { id: 'nope' } }, {});
ok(w2.head.id === 'nvg' && w2.head.q === 4 && w2.head.wear === 0 && !w2.body && !w2.back, 'a broken save: grade clamped, wrong slot and unknown thrown away');
ok(JSON.stringify(loadWorn(JSON.parse(JSON.stringify({ body: { id: 'vest_soft', q: 2, wear: 30 } })))) === JSON.stringify({ head: null, body: { id: 'vest_soft', q: 2, wear: 30 }, back: null }), 'round trip');

// --- сумка меняет размер
{
  const b = new Bag(BAG_CELLS + 16);
  for (let i = 0; i < 32; i++) b.cells[i] = { id: 'wood', n: 1 };
  ok(!b.resize(BAG_CELLS) && b.size === 36, 'smaller bag refused when things do not fit — nothing changed');
  for (let i = 1; i < 26; i += 2) b.cells[i] = null;
  const before = b.count('wood');
  ok(b.resize(BAG_CELLS) && b.size === BAG_CELLS && b.count('wood') === before && b.used() === before, 'smaller bag: things move into free cells, nothing lost');
  ok(b.resize(BAG_CELLS + 32) && b.size === 52 && b.count('wood') === before, 'a bigger bag keeps everything');
  const c = new Bag(10); c.putWeapon('vest_soft', { q: 3, wear: 12 });
  const back = new Bag(10).load(c.toJSON());
  ok(back.cells[0].id === 'vest_soft' && back.cells[0].g.q === 3 && back.cells[0].g.wear === 12, 'a vest in the bag keeps its grade and wear through a save');
}

// --- электрическая ловушка
ok(BUILD.shock && BUILD.shock.where === 'ground' && BUILD.shock.bp === 'shock' && BLUEPRINTS.shock, 'the shock trap: on the ground, by blueprint');
ok(SH.shock.r > SH.trap.r * 2 && SH.shock.pen >= 4 && SH.shock.stun > SH.trap.stun && SH.shock.uses > SH.trap.uses && SH.shock.cd > 0, 'the shock trap reaches past the plate, ignores armour, shorts longer, lasts longer');
ok(SH.crate === 40, 'crates hold forty');

// --- чертежи лежат в городе
for (const bp of ['carrier', 'shock', 'hikepack', 'heavyvest', 'framepack', 'nvg']) {
  ok(BLUEPRINTS[bp] && bpHint(bp).length > 20, `blueprint ${bp}: a hint`);
  for (const seed of [1, 2, 7]) ok(bpWhere(seed, bp).filter(Boolean).length >= 1, `seed ${seed}: blueprint ${bp} lies somewhere`);
}
ok(!known(RECIPES.find((r) => r.out === 'vest_plate'), () => false) && known(RECIPES.find((r) => r.out === 'vest_soft'), () => false), 'a padded vest needs no blueprint, a plate carrier does');

console.log(fails ? `${fails} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
