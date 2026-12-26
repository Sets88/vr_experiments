import { ITEMS, BUILD } from './items.js';

// Макеты завода: кусок завода, снятый с места, — какие машины, ленты и сундуки стояли, куда смотрели и как были
// настроены. Макет лежит у игрока (player.layouts) и ставится целиком в другом месте из деталей в сумке
// (вид сверху и сама постройка — topview.js). Модуль не знает ни о мире, ни о three.js и проверяется в node.
//
// Макет: { id — номер, icon — предмет, чей значок показан в списке, w, h, d — размеры по x, y, z,
//          cells: [[x, y, z, вид, куда смотрит (0..3), настройки или null]…] } — клетки от угла (0, 0, 0).
// Вид — вид машины (ключ BUILD), предмет сундука ('chest', 'chest_stone', 'chest_sec') или предмет-блок ('stone', 'planks'):
// блоки — это опоры, на которых стоят машины верхних этажей; у них нет ни направления, ни настроек.
// Ещё один вид — метка входа 'input' (см. INPUT): в мире её не строят, деталей она не стоит.

export const LAYOUT = {
  max: 400,        // больше деталей в один макет не входит (блоков-опор — ещё столько же)
  slots: 24,       // столько макетов хранит игрок
  side: 48,        // сторона рамки выделения не длиннее этого, блоков
  tall: 12,        // рамка берёт то, что стоит на уровне выделения и выше него, — столько слоёв
};

export const CHESTS = ['chest', 'chest_stone', 'chest_sec'];
const TURN_CW = [2, 3, 1, 0];              // направление после четверти оборота по часовой стрелке (blocks.js DIRS)
const NO_DIR = new Set(['lift', 'pylon', 'dome', ...CHESTS]);       // им всё равно, куда смотреть
const CARRY = new Set(['belt', 'lift', 'loader', 'splitter', 'pylon', ...CHESTS]);   // обвязка: по ней макет не называют

// Метка входа: пометка на листе макета — «сюда приходит такой-то предмет и едет в эту сторону». Настройки:
// { item — предмет, rate — штук в секунду }. При постройке макета она ничего не ставит и ничему не мешает —
// голограмма показывает на её месте крупный значок предмета и стрелку; в симуляции листа из неё идёт поток.
// После постройки метка остаётся в мире значком со стрелкой (pins.js): места не занимает, снимается киркой.
export const INPUT = 'input';
export const MARK = { id: INPUT, name: 'Input mark', icon: 'inmark', color: 0x7dffb0, about: 'Not a machine: a note that a material comes in here and moves the way the arrow shows. It costs no parts, and when the layout is built it stays there as a sign that takes no room — but the simulation of the sheet feeds that material from it, and the hologram of the layout shows its icon and arrow, so you see what to bring where.' };
export const MARK_RATES = [0.5, 1, 2, 4];      // сколько штук в секунду даёт метка в симуляции
export const MARK_MAX = 40;                    // меток на одном листе
export const isMark = (k) => k === INPUT;
// Предмет для значка и имени вида клетки: у метки он свой.
export const kindItem = (k) => (k === INPUT ? MARK : ITEMS[k]);

// Деталь завода: машина, лента или сундук.
// (станки и маяк тоже строят на вкладке BUILD, но в макеты они не входят: макет — это линия завода)
export const isPiece = (k) => typeof k === 'string' && (CHESTS.includes(k) || (!!BUILD[k] && !!ITEMS[k]?.machine));
// Блок-опора: предмет, который ставится блоком.
export const isBlock = (k) => typeof k === 'string' && !isPiece(k) && ITEMS[k]?.kind === 'block' && ITEMS[k].place !== undefined;
// Смотрит ли вид куда-то (иначе при сравнении и повороте направление не важно).
export const hasDir = (k) => k === INPUT || (isPiece(k) && !NO_DIR.has(k));
// Сколько в клетках деталей завода, блоков и меток входа: [деталей, блоков, меток].
export function layoutCount(cells) {
  let n = 0, m = 0;
  for (const c of cells) if (isPiece(c[3])) n++; else if (isMark(c[3])) m++;
  return [n, cells.length - n - m, m];
}
export const layoutKey = (id) => `layout:${id}`;
// Номер макета из того, что в руке ('layout:3' → 3), или 0.
export const layoutId = (build) => (typeof build === 'string' && build.startsWith('layout:') ? Number(build.slice(7)) || 0 : 0);

// Из чего строится одна деталь макета: [[предмет, сколько]…].
const NO_PARTS = [];
export const partsOf = (kind) => (kind === INPUT ? NO_PARTS : BUILD[kind] || [[kind, 1]]);

// Клетки в мировых координатах → макет (клетки от нижнего угла, в постоянном порядке).
export function makeLayout(cells, icon = null) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const c of cells) {
    if (c[0] < x0) x0 = c[0]; if (c[0] > x1) x1 = c[0];
    if (c[1] < y0) y0 = c[1]; if (c[1] > y1) y1 = c[1];
    if (c[2] < z0) z0 = c[2]; if (c[2] > z1) z1 = c[2];
  }
  const out = cells.map((c) => [c[0] - x0, c[1] - y0, c[2] - z0, c[3], c[4] & 3, c[5] || null]);
  out.sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0]);
  const lay = { id: 0, icon: null, w: x1 - x0 + 1, h: y1 - y0 + 1, d: z1 - z0 + 1, cells: out };
  lay.icon = icon && ITEMS[icon] ? icon : autoIcon(lay);
  return lay;
}

// Макет, повёрнутый на r четвертей по часовой стрелке (если смотреть сверху): { cells, w, d, h }.
// Клетка (x, z) уходит в (d − 1 − z, x) — так же, как направление 0 (+x) становится 2 (+z).
export function turnCells(lay, r) {
  let cells = lay.cells, w = lay.w, d = lay.d;
  for (let k = (r & 3); k > 0; k--) {
    const D = d;
    cells = cells.map((c) => [D - 1 - c[2], c[1], c[0], c[3], hasDir(c[3]) ? TURN_CW[c[4]] : c[4], c[5]]);
    d = w; w = D;
  }
  return { cells, w, d, h: lay.h };
}

// Сколько чего нужно на эти клетки: { предмет: сколько }.
export function layoutNeed(cells) {
  const need = {};
  for (const c of cells) for (const [id, n] of partsOf(c[3])) need[id] = (need[id] || 0) + n;
  return need;
}

// Из чего макет состоит: [[вид, сколько]…], от самых частых (метки входа не в счёт: их не строят).
export function layoutKinds(lay) {
  const n = {};
  for (const c of lay.cells) if (!isMark(c[3])) n[c[3]] = (n[c[3]] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

// Значок по умолчанию: самая частая машина, которая что-то делает; если в макете одна обвязка — самая частая деталь.
export function autoIcon(lay) {
  const kinds = layoutKinds(lay);
  return (kinds.find(([k]) => !CARRY.has(k) && isPiece(k)) || kinds.find(([k]) => isPiece(k)) || kinds[0] || ['belt'])[0];
}

// Сколько раз макет можно построить из того, что есть: count(id) — сколько предмета в сумке.
export function layoutTimes(lay, count) {
  let n = Infinity;
  for (const [id, c] of Object.entries(layoutNeed(lay.cells))) n = Math.min(n, Math.floor(count(id) / c));
  return Number.isFinite(n) ? n : 0;
}

// Макет из сохранения: всё лишнее и непонятное отбрасывается; null — в нём ничего не осталось.
export function cleanLayout(o) {
  if (!o || !Array.isArray(o.cells)) return null;
  const cells = [];
  for (const c of o.cells) {
    if (!Array.isArray(c) || !(isPiece(c[3]) || isBlock(c[3]) || (isMark(c[3]) && ITEMS[c[5]?.item]))) continue;
    const [x, y, z] = c;
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z) || Math.abs(x) > 4096 || Math.abs(y) > 256 || Math.abs(z) > 4096) continue;
    cells.push([x, y, z, c[3], c[4] & 3, c[5] && typeof c[5] === 'object' && !Array.isArray(c[5]) ? c[5] : null]);
    if (cells.length >= LAYOUT.max * 2) break;
  }
  if (!cells.length) return null;
  const lay = makeLayout(cells, o.icon);
  lay.id = Number.isInteger(o.id) && o.id > 0 ? o.id : 0;
  return lay;
}
