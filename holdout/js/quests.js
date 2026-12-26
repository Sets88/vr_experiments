// Начальные задания: цепочка от первой квартиры до верстака. Чистый модуль.
//
// Каждое задание — условие над снимком состояния s: { visited — осмотрено помещений, hammer, home — убежище
// выбрано, threats, open, shields, door, bed, slept, bench }. Показывается первое невыполненное.
export const QUESTS = [
  { id: 'search', text: 'Search an apartment', hint: 'The yellow beam marks the nearest entrance. Walk in and open what has a yellow handle — nothing else opens. Raise your left hand to see the map.', done: (s) => s.visited >= 1 },
  { id: 'hammer', text: 'Find a hammer', hint: 'One lies in the open garage in this yard — the beam marks it — and a bat on the floor beside it. Others turn up in hallway cabinets, crates and car trunks.', done: (s) => s.hammer || s.shields > 0 },
  { id: 'home', text: 'Choose a place to hold', hint: 'An apartment with few windows, better above the ground floor: the beam marks a good one. Stand in it, open the menu, HOME, and claim it.', done: (s) => s.home },
  { id: 'clear', text: 'Clear it', hint: 'No machine may be left inside.', done: (s) => s.home && s.threats === 0 },
  { id: 'shields', text: 'Board up every window', hint: 'Menu → BUILD → Window shield: aim at a window, place it, then hammer it in. Three boards and five nails each. Furniture is boards: break it up with the hammer, or better a crowbar.', done: (s) => s.home && s.shields >= s.open },
  { id: 'door', text: 'Bar the door', hint: 'BUILD → Door bar, aimed at the entrance door from inside.', done: (s) => s.home && s.door },
  { id: 'bed', text: 'Make a bed', hint: 'BUILD → Bed. A bed or a sofa that already stands in the room only needs two pieces of cloth.', done: (s) => s.home && s.bed },
  { id: 'sleep', text: 'Sleep through a night', hint: 'When every step is done the place is SAFE. Come back before dark, shut the door, use the bed.', done: (s) => s.slept >= 1 },
  { id: 'bench', text: 'Build a workbench', hint: 'BUILD → Workbench. It makes weapons and tools and repairs what wore out.', done: (s) => s.bench },
];

// Текущее задание или null, если цепочка пройдена.
export const currentQuest = (s) => QUESTS.find((q) => !q.done(s)) || null;
