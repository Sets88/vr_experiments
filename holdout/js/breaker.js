import { ITEMS, WEAPONS } from './items.js';
import { RECIPES } from './craft.js';
import { stripGun, plainGun } from './guns.js';

// Разборочный станок: вещь — обратно на материалы. Чистый модуль — проверяется в node.
//
// Правило одно: ни одного материала назад не больше, чем ушло на изготовление, а в сумме — почти всегда меньше (вещь,
// где всего по одному, как налобный фонарь, целой разбирается без потерь), — иначе станок печатал бы материалы. Что из чего
// сделано, берётся из рецептов (craft.js); чего не делают, но разобрать можно, — в FOUND. Сырьё, еду и лекарства
// станок не берёт.
export const BREAK = {
  heap: 0.5,           // штучное (патроны, стрелы, гранаты): доля от рецепта, дробное пропадает — выгодно ломать помногу
  gear: [0.3, 0.3],    // вещь: доля = [0] + [1] × состояние; каждая составная часть округляется отдельно
};
const FOUND = { flashlight: { electronics: 1, plastic: 1 }, screwdriver: { iron: 1, plastic: 1 } };
const GUN = { iron: 2, spring: 1 };      // ствол, сверх деталей: верстак этого не достаёт
const RAW = new Set(['nails', 'water', 'meal', 'powder', 'primer', 'bandage', 'medkit']);

const recipe = (id) => RECIPES.find((r) => r.out === id && !r.up);
// Из чего сделано: { cost, n } или null — станок такое не берёт.
export function madeOf(id) {
  if (RAW.has(id) || !ITEMS[id]) return null;
  if (FOUND[id]) return { cost: FOUND[id], n: 1 };
  const r = recipe(id);
  return r ? { cost: r.cost, n: r.n } : null;
}
export const isGun = (id) => !!WEAPONS[id] && WEAPONS[id].kind === 'gun';
export const breakable = (id) => isGun(id) || !!madeOf(id);
// Штучное: ломают счётом, а не по одной вещи с её состоянием.
export const isHeap = (id) => !WEAPONS[id] && ITEMS[id].stack > 1;

// Что выйдет из n штук вида id. cond — состояние вещи 0…1; g — экземпляр (для ствола); parts — прибавка навыка.
export function breakdown(id, { n = 1, cond = 1, g = null, parts = 0 } = {}) {
  const out = {}, put = (k, v) => { if (v > 0) out[k] = (out[k] || 0) + v; };
  if (isGun(id)) {
    const q = g && g.id ? g : { ...plainGun(id), ...(g || {}) }, s = stripGun(q);
    put('gunparts', s.gunparts + parts);
    for (const a of s.give) put(a, 1);
    for (const [k, v] of Object.entries(GUN)) put(k, v);
    put(q.am, Math.max(0, q.mag || 0) + (q.ch ? 1 : 0));      // заряженное не пропадает
    return out;
  }
  const m = madeOf(id);
  if (!m) return out;
  if (isHeap(id)) for (const [k, v] of Object.entries(m.cost)) put(k, Math.floor((v * n * BREAK.heap) / m.n + 1e-9));
  else for (const [k, v] of Object.entries(m.cost)) put(k, Math.round(v * (BREAK.gear[0] + BREAK.gear[1] * Math.max(0, Math.min(1, cond)))) * n);
  return out;
}
// Сколько штук нужно, чтобы вышло хоть что-то (у вещи — одна).
export function lot(id) {
  if (!isHeap(id)) return 1;
  const m = madeOf(id);
  return m ? Math.ceil(m.n / (BREAK.heap * Math.max(...Object.values(m.cost))) - 1e-9) : 0;
}
// Полная партия: столько штук, чтобы вышло всё, из чего вещь сделана, — и вольфрам из патронов, а не одни гильзы.
export function fullLot(id) {
  if (!isHeap(id)) return 1;
  const m = madeOf(id);
  return m ? Math.ceil(m.n / (BREAK.heap * Math.min(...Object.values(m.cost))) - 1e-9) : 0;
}
export const listOf = (o) => Object.entries(o).map(([k, n]) => `${n} ${ITEMS[k].name.toLowerCase()}`).join(', ');
