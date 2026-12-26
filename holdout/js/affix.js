// Свойства эпического и легендарного оружия — как во Frontier: у эпической вещи одно, у легендарной два разных,
// сверх множителей грейда. Выпадают при находке или изготовлении и остаются у вещи (её экземпляра): в ящике,
// в рюкзаке, на полу. Чистый модуль — проверяется в node (test/affix.mjs).
//
// on — каким видам оружия свойство может выпасть: 'melee' — холодное, 'bow' — лук и арбалет, 'gun' — огнестрел.
// mods — что меняет: ключ → число. У «прибавок» (ADD) числа складываются (нет свойства — 0), у остальных —
// перемножаются (нет — 1). Где ключ действует — в скобках у раздела.

export const AFFIXES = {
  // ---- всем (robots.damage: pen)
  piercing: { name: 'Piercing', desc: 'goes through one class of armour more', on: ['melee', 'bow', 'gun'], mods: { pen: 1 } },

  // ---- самодельному: холодному и луку (weapons.use, weapons.update, robots.damage)
  sturdy: { name: 'Sturdy', desc: 'wears 30% slower', on: ['melee', 'bow'], mods: { wear: 0.7 } },
  mend: { name: 'Self-mending', desc: 'slowly restores itself while you are not fighting', on: ['melee', 'bow'], mods: { mend: 1 } },
  shorting: { name: 'Shorting', desc: 'a hit shorts a machine out for a second', on: ['melee', 'bow'], mods: { short: 1 } },

  // ---- холодному (weapons.landed, weapons.swingCd, robots.damage)
  keen: { name: 'Keen', desc: '25% more damage', on: ['melee'], mods: { dmg: 1.25 } },
  leech: { name: 'Leeching', desc: 'each hit on a machine restores 3 health', on: ['melee'], mods: { leech: 3 } },
  stagger: { name: 'Staggering', desc: 'knocks machines back twice as far', on: ['melee'], mods: { knock: 2 } },
  surgeon: { name: 'Surgical', desc: 'double damage to modules: cells, optics, guns', on: ['melee'], mods: { modDmg: 2 } },
  ambush: { name: 'Ambush', desc: 'half as much again to a machine that has not noticed you', on: ['melee'], mods: { ambush: 1.5 } },
  finisher: { name: 'Finishing', desc: 'double damage to a machine below a third of its health', on: ['melee'], mods: { finish: 2 } },
  flurry: { name: 'Flurry', desc: 'strikes follow a third sooner', on: ['melee'], mods: { flurry: 0.35 } },
  salvage: { name: 'Salvaging', desc: 'machines it destroys leave 2 more iron', on: ['melee'], mods: { salvage: 2 } },

  // ---- луку и арбалету (weapons.fireArrow, weapons.update, robots.damage)
  heavydraw: { name: 'Heavy draw', desc: 'arrows hit 25% harder', on: ['bow'], mods: { dmg: 1.25 } },
  quickdraw: { name: 'Quick draw', desc: 'draws and spans 30% faster', on: ['bow'], mods: { draw: 0.7 } },
  returning: { name: 'Returning', desc: '35% chance that the arrow comes back to the quiver', on: ['bow'], mods: { keep: 0.35 } },
  hunter: { name: 'Hunter', desc: 'double damage to a machine that has not noticed you', on: ['bow'], mods: { ambush: 2 } },
  flat: { name: 'Flat-shooting', desc: 'arrows fly 40% faster and drop less', on: ['bow'], mods: { fly: 1.4 } },
  twinstring: { name: 'Twin string', desc: '20% chance to loose a second arrow for free', on: ['bow'], mods: { double: 0.2 } },

  // ---- огнестрелу (weapons.fire, robots.damage)
  deadeye: { name: 'Deadeye', desc: '+40% damage to modules and weak spots', on: ['gun'], mods: { modDmg: 1.4 } },
  stopping: { name: 'Stopping', desc: 'hits knock machines back twice as hard', on: ['gun'], mods: { knock: 2 } },
  arcing: { name: 'Arcing', desc: 'a hit has a 20% chance to short a machine out for a second', on: ['gun'], mods: { short: 0.2 } },
  closer: { name: 'Closing', desc: '+50% damage to a machine below a third of its health', on: ['gun'], mods: { finish: 1.5 } },
  opener: { name: 'Opening', desc: '+50% damage to a machine at full health', on: ['gun'], mods: { opener: 1.5 } },
  adrenal: { name: 'Adrenaline', desc: 'a machine it destroys restores 6 health', on: ['gun'], mods: { killHeal: 6 } },
  scavenger: { name: 'Scavenging', desc: 'a machine it destroys gives back 2 rounds', on: ['gun'], mods: { killAmmo: 2 } },
  bottomless: { name: 'Bottomless', desc: '15% chance that a shot takes no round', on: ['gun'], mods: { free: 0.15 } },
};

const ADD = new Set(['pen', 'mend', 'short', 'leech', 'flurry', 'salvage', 'keep', 'double', 'killHeal', 'killAmmo', 'free']);
export const isAdd = (key) => ADD.has(key);

// Вид оружия для свойств: запись WEAPONS → 'melee' | 'bow' | 'gun'.
export const fxClass = (w) => (w.kind === 'gun' ? 'gun' : w.kind === 'bow' || w.kind === 'xbow' ? 'bow' : 'melee');
// Сколько свойств у грейда g: эпическое — одно, легендарное — два.
export const fxCount = (g) => (g >= 4 ? 2 : g >= 3 ? 1 : 0);
// Какие свойства могут выпасть виду cls.
export const affixesFor = (cls) => Object.keys(AFFIXES).filter((k) => AFFIXES[k].on.includes(cls));

// Бросок свойств для оружия вида cls грейда g; rnd() → 0…1.
export function rollFx(cls, g, rnd = Math.random) {
  const pool = affixesFor(cls), out = [];
  for (let i = 0; i < fxCount(g) && pool.length; i++) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  return out;
}

// Число свойства key у набора fx (список имён): произведение множителей или сумма прибавок.
export function fxMod(fx, key) {
  let v = ADD.has(key) ? 0 : 1;
  for (const f of fx || []) {
    const m = AFFIXES[f] && AFFIXES[f].mods[key];
    if (m === undefined) continue;
    v = ADD.has(key) ? v + m : v * m;
  }
  return v;
}

// Всё, что свойства меняют в самом попадании (robots.damage): { pen, modDmg, finish, opener, ambush, short, knock }.
// Пустой набор — null (урон считается как раньше).
export function hitFx(fx) {
  if (!fx || !fx.length) return null;
  return { pen: fxMod(fx, 'pen'), modDmg: fxMod(fx, 'modDmg'), finish: fxMod(fx, 'finish'), opener: fxMod(fx, 'opener'), ambush: fxMod(fx, 'ambush'), short: fxMod(fx, 'short'), knock: fxMod(fx, 'knock') };
}

// Строки карточки: «Piercing — goes through one class of armour more».
export const fxRows = (fx) => (fx || []).filter((f) => AFFIXES[f]).map((f) => `${AFFIXES[f].name} — ${AFFIXES[f].desc}`);
export const fxNames = (fx) => (fx || []).filter((f) => AFFIXES[f]).map((f) => AFFIXES[f].name);
