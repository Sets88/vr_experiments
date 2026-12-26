// Надетое: три места — голова (налобный фонарь, ПНВ), тело (бронежилет), спина (рюкзак). Вещь — одна, со своим
// грейдом (как самодельное оружие: guns.GRADES) и износом: { id, q, wear }. В сумке и ящике надеваемое лежит
// одной клеткой с экземпляром (Bag.putWeapon), как оружие. Чистый модуль: проверяется в node.
//
// Голова: фонарь светит от головы, руки свободны (виден машинам, как и ручной); ПНВ — ночью видно почти как в
// сумерках, в зелёном, и ничего не светится — машины его не замечают.
// Тело: жилет берёт на себя долю урона от выстрелов, ударов и взрывов (не от падения): absorb; взятое
// изнашивает его (dur — сколько урона он примет до дыр). Тяжёлый замедляет шаг.
// Спина: рюкзак — клеток в сумке больше: cells и прибавка за грейд (CELL_BONUS).
import { GRADES } from './guns.js';

export const WEAR_SLOTS = ['head', 'body', 'back'];
export const SLOT_NAME = { head: 'Head', body: 'Body', back: 'Back' };
export const WEAR = {
  headlamp: { slot: 'head', light: true },
  nvg: { slot: 'head', nv: true },
  vest_soft: { slot: 'body', absorb: 0.25, dur: 150 },
  vest_plate: { slot: 'body', absorb: 0.4, dur: 260 },
  vest_heavy: { slot: 'body', absorb: 0.55, dur: 420, slow: 0.9 },
  pack_sack: { slot: 'back', cells: 8 },
  pack: { slot: 'back', cells: 16 },
  pack_hike: { slot: 'back', cells: 24 },
  pack_frame: { slot: 'back', cells: 32 },
};
export const CELL_BONUS = [0, 2, 4, 6, 10];      // клеток сверху за грейд рюкзака
export const isWear = (id) => !!WEAR[id];

// Сколько клеток даёт рюкзак (или 0).
export const packCells = (it) => (it && WEAR[it.id] && WEAR[it.id].cells ? WEAR[it.id].cells + CELL_BONUS[it.q || 0] : 0);
// Ресурс жилета с грейдом: сколько урона он примет.
export const vestDur = (it) => WEAR[it.id].dur * GRADES[it.q || 0].dur;
// Доля урона, которую жилет возьмёт сейчас (дырявый — ничего). Грейд — чуть больше (до +10 %).
export const vestAbsorb = (it) => (it && WEAR[it.id].absorb && (it.wear || 0) < vestDur(it) ? WEAR[it.id].absorb * (1 + 0.025 * (it.q || 0)) : 0);
// Состояние надетого: 0…1 (у фонаря и рюкзака — всегда 1).
export const wearCond = (it) => (WEAR[it.id].dur ? Math.max(0, 1 - (it.wear || 0) / vestDur(it)) : 1);

// Строки описания для меню: что вещь делает.
export function wearRows(it) {
  const W = WEAR[it.id], G = GRADES[it.q || 0], rows = [];
  if (W.light) rows.push('Light from your forehead: both hands stay free. Machines see it like any other lamp.');
  if (W.nv) rows.push('Night vision: the dark turns green and readable. Nothing glows — machines do not notice it.');
  if (W.absorb) {
    rows.push(`Takes ${Math.round(vestAbsorb({ ...it, wear: 0 }) * 100)}% of the harm from shots, blows and blasts`);
    rows.push(`Holds ${Math.round(vestDur(it))} points of harm before it is worn through${G.dur > 1 ? ` (×${G.dur} for the grade)` : ''}`);
    if (W.slow) rows.push(`Heavy: you walk ${Math.round((1 - W.slow) * 100)}% slower`);
  }
  if (W.cells) rows.push(`${packCells(it)} more cells in the bag${CELL_BONUS[it.q || 0] ? ` (${W.cells} + ${CELL_BONUS[it.q || 0]} for the grade)` : ''}`);
  return rows;
}

// Надетое из сохранения: неизвестное отброшено. ups — старое сохранение: сшитый рюкзак (+8) становится надетым.
export function loadWorn(w, ups = {}) {
  const out = { head: null, body: null, back: null };
  for (const s of WEAR_SLOTS) { const it = w && w[s]; if (it && WEAR[it.id] && WEAR[it.id].slot === s) out[s] = { id: it.id, q: Math.max(0, Math.min(4, it.q | 0)), wear: Math.max(0, +it.wear || 0) }; }
  if (!out.back && ups && ups.pack) out.back = { id: 'pack', q: 0, wear: 0 };
  return out;
}
