import { rng, hash } from './rnd.js';
import { PLACES } from './citygen.js';

// Квартиры с историей: примерно в каждой восьмой квартире видно, кто в ней жил и чем это кончилось. История решает,
// что в ней стоит сверх обычной мебели, что в этом лежит, и какая записка оставлена; иногда записка ведёт в другую
// квартиру того же дома — к припрятанному. Чистый модуль.
//
// put — чем обставить: [вещь, комнаты по порядку желания, метка добычи]. Мебель истории идёт последней: номера
// остальной (save.gone) не сдвигаются.
export const TALES = {
  siege: { w: 5, name: 'Barricaded', tag: 'st_siege', put: [['crate', ['hall', 'living', 'studio']], ['boxes', ['hall', 'living', 'studio']], ['crate', ['living', 'studio', 'bed']], ['boxes', ['living', 'bed', 'kitchen']]],
    notes: ['Day 9. Boards on every window. It walks the stairs at night and stops at each door. It has not stopped at mine yet.',
      'Day 21. They do not hear you if you do not move. I have stopped moving much. Whoever reads this: the boards held. I did not.',
      'Three marks a day on the wall, so I know I am still counting. Tomorrow I go down for water.'] },
  packed: { w: 5, name: 'About to leave', tag: 'st_pack', put: [['crate', ['hall', 'living', 'studio']], ['boxes', ['hall', 'living', 'studio']], ['boxes', ['bed', 'living', 'studio']], ['crate', ['bed', 'living', 'studio']]],
    notes: ['Anna — the bus leaves from the avenue at six. I took the small bag and left yours by the door. Do not wait for the phone to work.',
      'Two bags each, no more, they said. We packed four. Then the lights went out and nobody came for any of us.',
      'If you got back before me: stay. If I got back before you: I am still here, knock twice.'] },
  hunter: { w: 3, name: 'A hunter’s flat', tag: 'st_hunt', put: [['workbench', ['living', 'studio', 'bed']], ['rack', ['living', 'studio', 'bed', 'hall']], ['crate', ['hall', 'living', 'studio']]],
    notes: ['Crawlers: the neck. Sentries: the pack on the back, then run. Never twice from the same window.',
      'Eleven so far. The trick is the bush by the corner: they look at the noise, not at you.',
      'They learn the sound of a gun in a day. A bow they have not learned in a year.'] },
  shop: { w: 3, name: 'A home workshop', tag: 'tools', put: [['workbench', ['living', 'studio', 'bed', 'kitchen']], ['toolcab', ['living', 'studio', 'hall', 'bed']], ['crate', ['living', 'studio', 'hall']]],
    notes: ['Mrs. Oram’s radio — done. The Kowal boy’s bicycle — done. My own door lock — tomorrow.',
      'I took one of them apart on this bench. Inside it is just a delivery machine. Somebody told it to be this.',
      'Whoever takes the tools: put them back. Whoever does not: I understand.'] },
  sick: { w: 3, name: 'A sickroom', tag: 'st_med', put: [['bed', ['living', 'studio', 'hall']], ['crate', ['living', 'studio', 'bed']], ['crate', ['bed', 'living', 'studio']]],
    notes: ['Morning — 38.9. Noon — 39.4. The clinic does not pick up. Evening — she asked for soup.',
      'Four of us in one room, because one room is easier to keep warm. We had enough of everything but water.',
      'One tablet at eight, one at twenty. I have written it on the wall too, in case I forget how to read.'] },
  fire: { w: 3, name: 'A fire', tag: 'st_hoard', put: [['crate', ['bath', 'kitchen', 'hall', 'living', 'studio']]],
    notes: ['The stove. It was only the stove. We put it out with the last of the bath. Everything that mattered is in the box.',
      'They do not like smoke. It hides you, it hides everything. I burnt the curtains, then the rest caught.'] },
  hoard: { w: 0, name: 'Hidden supplies', tag: 'st_hoard', put: [['crate', ['bath', 'bed', 'kitchen', 'hall', 'living', 'studio']], ['crate', ['bed', 'kitchen', 'bath', 'hall', 'living', 'studio']]], notes: [] },
};
const KINDS = Object.entries(TALES).filter(([, t]) => t.w).map(([id, t]) => [id, t.w]);
export const TALE = { p: 0.13, link: 0.45 };

// Годится ли помещение: обычная квартира — не лавка, не укрытие, не тайник, не сгоревшая, не та, где игрок уже был.
const plainFlat = (plan, u) => u.kind !== 'shop' && !u.use && !u.haven && u.state !== 'burnt' && !!u.entry && plan.cache !== u.key && !PLACES.plain.has(u.key);

// Истории дома plan: Map помещение → { kind, note — текст или '', to — помещение, куда ведёт записка, или null }.
export function talesOf(seed, plan) {
  const out = new Map(), b = plan.b;
  if (b.use) return out;
  const flats = plan.units.filter((u) => plainFlat(plan, u));
  for (const u of flats) {
    const r = rng(hash(u.hash, 0x7a1e));
    if (out.has(u.key) || !r.chance(TALE.p)) continue;
    const kind = r.weighted(KINDS), T = TALES[kind], tale = { kind, note: r.pick(T.notes), to: null };
    if (r.chance(TALE.link)) {
      const other = flats.filter((x) => x !== u && !out.has(x.key));
      if (other.length) {
        const o = r.pick(other);
        out.set(o.key, { kind: 'hoard', note: '', to: null });
        tale.to = o.key;
        tale.note += ` The rest is in apartment ${o.num}, floor ${o.f + 1}${o.state === 'locked' ? ' — I locked it behind me' : ''}.`;
      }
    }
    out.set(u.key, tale);
  }
  return out;
}

// Расставить историю в помещении: ctx — расстановщики комнат (bldgen.RoomCtx), по одному на комнату.
export function furnishTale(unit, ctx) {
  const T = TALES[unit.tale.kind];
  for (const [id, want] of T.put) for (const t of [...want, ...ctx.map((x) => x.room.t).filter((x) => !want.includes(x))]) {
    const c = ctx.find((x) => x.room.t === t);
    if (c && c.place(id, { o: id === 'boxes' || id === 'bed' ? null : { tag: T.tag }, must: true })) break;
  }
}
// Верх мебели, на которой лежит записка, м.
export const TOPS = { table: 0.752, ktable: 0.752, desk: 0.752, coffee: 0.422, bed: 0.522, bed2: 0.522, workbench: 0.922 };
