// Навыки: четыре ветки, растут от дела, а не от очков. Чистый модуль.
//
// У ветки счётчик (save.perks[ветка]) и три ступени: набрал steps[k] — ступень k открыта навсегда. Ступень даёт
// множители mods (см. perkMods): их читают оружие, шум, замки и станки.
export const PERKS = {
  shooter: { name: 'Shooter', by: 'machines brought down with a firearm', steps: [6, 20, 50], tiers: [
    ['Steady hands', 'Firearm spread −20%', { spread: 0.8 }],
    ['Weak spots', 'Firearm damage +12%', { gun: 1.12 }],
    ['Easy on the gun', 'Firearms wear and foul 25% slower', { gwear: 0.75 }]] },
  maker: { name: 'Craftsman', by: 'things made at a workbench, an anvil or a press', steps: [10, 30, 70], tiers: [
    ['Solid work', 'Handmade weapons last 25% longer', { dur: 1.25 }],
    ['Nothing wasted', 'Stripping a gun gives one more part, a repair takes one less', { parts: 1 }],
    ['Full measure', 'The ammo press gives a quarter more rounds', { press: 1.25 }]] },
  brawler: { name: 'Brawler', by: 'machines brought down with a blade, a bat or a club', steps: [5, 15, 40], tiers: [
    ['Heavy hand', 'Close-combat blows hit 15% harder', { melee: 1.15 }],
    ['Firm grip', 'Blades, bats and clubs wear 30% slower', { mwear: 0.7 }],
    ['Bowling over', 'Blows throw machines back further and stun them longer', { mknock: 1.5 }]] },
  shadow: { name: 'Shadow', by: 'machines caught unaware, locks picked', steps: [5, 15, 35], tiers: [
    ['Soft step', 'Your steps carry 20% less far', { step: 0.8 }],
    ['Light fingers', 'Lockpicks snap half as often; the pin is easier to feel', { snap: 0.5, win: 1.35 }],
    ['Muffled', 'Your shots carry 15% less far', { noise: 0.85 }]] },
};
export const BRANCHES = Object.keys(PERKS);
const BASE = { spread: 1, gun: 1, gwear: 1, dur: 1, parts: 0, press: 1, step: 1, snap: 1, win: 1, noise: 1, melee: 1, mwear: 1, mknock: 1 };

// Сколько ступеней ветки открыто при счётчике n.
export const tierOf = (branch, n) => PERKS[branch].steps.filter((s) => n >= s).length;
// Множители от всех открытых ступеней. counts: { shooter, maker, brawler, shadow }.
export function perkMods(counts = {}) {
  const m = { ...BASE };
  for (const b of BRANCHES) for (let k = 0; k < tierOf(b, counts[b] || 0); k++) for (const [key, v] of Object.entries(PERKS[b].tiers[k][2])) m[key] = key === 'parts' ? m[key] + v : m[key] * v;
  return m;
}
