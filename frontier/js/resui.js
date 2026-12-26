import { rr, FONT } from '../../engine/js/ui3d.js';
import { ITEMS } from './items.js';
import { drawIcon } from './icons.js';
import { TOPVIEW, layoutItem } from './hud.js';
import { RESEARCH, RNODE, R_BRANCHES, FEATS, nodeSeen, nodeGives } from './research.js';

// Вкладка RESEARCH: дерево исследований (research.js). Сверху — ветки, слева — дерево выбранной ветки (узлы на
// сетке, линии — от чего узел зависит внутри ветки), справа — выбранный узел: что открывает, что нужно, цена и
// кнопка. Всё кнопками: в шлеме печатать нечем. Состояние вкладки — ui.rbranch и ui.rsel.

const TX = 24, TY = 184, CW = 176, CH = 196, PX = 200, PY = 220;      // дерево: откуда, размер карточки, шаг сетки
const DX = 1044, DW = 532;                                              // панель узла справа
const HEAD = 'rgba(160,190,215,0.85)', SOFT = 'rgba(200,215,235,0.8)';
const FEAT_ICON = { build: TOPVIEW, layouts: layoutItem(null, 0) };

// Значок узла: первое, что он открывает; у узла-раздела — значок раздела.
export const nodeIcon = (n) => (n.feat.length && !n.build.length && !n.recipes.length ? FEAT_ICON[n.feat[0]] : n.icon ? ITEMS[n.icon] : n.build.length ? ITEMS[n.build[0]] : ITEMS[n.recipes[0]]) || ITEMS.planks;

// Есть ли узел, который можно открыть прямо сейчас (точка на вкладке).
export const researchReady = (p) => RESEARCH.some((n) => !p.researchLock(n.id));

export function drawResearch(ui) {
  const { ctx } = ui.p, p = ui.player;
  const seen = (n) => nodeSeen(n, p);
  const branches = R_BRANCHES.filter((b) => RESEARCH.some((n) => n.branch === b.id && seen(n)));
  if (!branches.some((b) => b.id === ui.rbranch)) ui.rbranch = branches[0].id;
  // ветки: сколько открыто из видимого; зелёная точка — есть что открыть сейчас
  branches.forEach((b, i) => {
    const ns = RESEARCH.filter((n) => n.branch === b.id && seen(n)), done = ns.filter((n) => p.research.has(n.id)).length;
    // шесть веток встают теснее пяти: правее — карточка исследования
    const pitch = Math.min(198, Math.floor(1010 / branches.length)), x = TX + i * pitch;
    ui.button(x, 104, pitch - 8, 58, `rbr:${b.id}`, `${b.name}  ${done}/${ns.length}`, { on: ui.rbranch === b.id, size: pitch < 198 ? 19 : 22 });
    if (ns.some((n) => !p.researchLock(n.id))) { ctx.beginPath(); ctx.arc(x + pitch - 22, 118, 8, 0, 6.2832); ctx.fillStyle = '#19c97a'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#04131f'; ctx.stroke(); }
  });
  const all = RESEARCH.filter(seen);
  ui.text(`Researched ${p.research.size} of ${all.length}`, DX, 142, 24, '#9ff0c0', 'left', DW, 800);

  const nodes = RESEARCH.filter((n) => n.branch === ui.rbranch);
  const at = (n) => [TX + n.at[0] * PX, TY + n.at[1] * PY];
  // линии зависимостей внутри ветки — под карточками
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const n of nodes) {
    const [x, y] = at(n);
    for (const id of n.need) {
      const m = RNODE[id];
      if (m.branch !== n.branch) continue;
      const [mx, my] = at(m), on = p.research.has(m.id);
      ctx.beginPath();
      if (m.at[0] === n.at[0]) { ctx.moveTo(mx + CW / 2, my + CH); ctx.lineTo(x + CW / 2, y); }
      else {
        // из правого края родителя — в просвет за ним, по просвету до строки узла, дальше к его левому краю
        const gx = mx + CW + (PX - CW) / 2;
        ctx.moveTo(mx + CW, my + CH / 2); ctx.lineTo(gx, my + CH / 2); ctx.lineTo(gx, y + CH / 2); ctx.lineTo(x, y + CH / 2);
      }
      ctx.lineWidth = on ? 5 : 3;
      ctx.strokeStyle = !seen(n) ? 'rgba(120,200,255,0.12)' : on ? 'rgba(125,255,176,0.75)' : 'rgba(120,200,255,0.35)';
      ctx.stroke();
    }
  }
  for (const n of nodes) {
    const [x, y] = at(n), sel = ui.rsel === n.id;
    rr(ctx, x, y, CW, CH, 14);
    if (!seen(n)) {
      // ещё не встречено: игрок видит только, что здесь что-то будет
      ctx.fillStyle = 'rgba(14,18,30,0.95)'; ctx.fill();
      ctx.lineWidth = sel ? 4 : 2; ctx.strokeStyle = sel ? '#ffffff' : 'rgba(120,200,255,0.16)'; ctx.setLineDash([10, 8]); ctx.stroke(); ctx.setLineDash([]);
      ui.text('?', x + CW / 2, y + 96, 72, 'rgba(160,190,215,0.35)', 'center', CW, 900);
      ui.text('not met yet', x + CW / 2, y + 150, 19, 'rgba(160,190,215,0.5)', 'center', CW - 12, 700);
      ui.zone(x, y, CW, CH, `rnode:${n.id}`);
      continue;
    }
    const done = p.research.has(n.id), lock = done ? '' : p.researchLock(n.id), need = !done && n.need.some((id) => !p.research.has(id));
    ctx.fillStyle = done ? 'rgba(22,66,52,0.96)' : !lock ? 'rgba(20,52,74,0.97)' : need ? 'rgba(14,18,30,0.95)' : 'rgba(18,24,40,0.96)';
    ctx.fill();
    ctx.lineWidth = sel ? 5 : done || !lock ? 3 : 2;
    ctx.strokeStyle = sel ? '#ffffff' : done ? '#7dffb0' : !lock ? '#19c97a' : need ? 'rgba(120,200,255,0.22)' : 'rgba(255,210,74,0.6)';
    ctx.stroke();
    ctx.globalAlpha = need ? 0.38 : 1;
    drawIcon(ctx, nodeIcon(n), x + (CW - 76) / 2, y + 8, 76);
    ctx.globalAlpha = 1;
    ui.text(n.name, x + CW / 2, y + 108, 20, need ? 'rgba(255,255,255,0.55)' : '#ffffff', 'center', CW - 12, 800);
    if (done) ui.text('✓ RESEARCHED', x + CW / 2, y + 150, 19, '#7dffb0', 'center', CW - 12, 800);
    else {
      ui.text(!lock ? 'READY' : need ? 'LOCKED' : 'COSTS', x + CW / 2, y + 132, 16, !lock ? '#7dffb0' : need ? 'rgba(160,190,215,0.6)' : '#ffd24a', 'center', CW - 12, 800);
      // цена: значки в ряд, под каждым — сколько; зелёное — хватает
      const k = n.cost.length, cw = Math.min(40, Math.floor((CW - 12) / k)), x0 = x + (CW - cw * k) / 2;
      n.cost.forEach(([id, c], i) => {
        const cx = x0 + i * cw + cw / 2;
        ctx.globalAlpha = need ? 0.5 : 1;
        drawIcon(ctx, ITEMS[id], cx - 14, y + 138, 28);
        ctx.globalAlpha = 1;
        ui.text(String(c), cx, y + 186, 17, need ? 'rgba(200,215,235,0.55)' : p.count(id) >= c ? '#9ff0c0' : '#ff9a8a', 'center', cw, 800);
      });
    }
    ui.zone(x, y, CW, CH, `rnode:${n.id}`);
  }

  // ---- справа: выбранный узел
  const n = RNODE[ui.rsel];
  if (!n) {
    ui.text('Pick a research', DX, TY + 30, 32, SOFT, 'left', DW, 700);
    ui.wrap('Recipes, machines and whole tabs of this menu are opened here. Each research is paid once, with things you dug up or made — they are spent. A green card can be paid right now; a yellow one lacks resources; a dark one waits for the research before it.', DX, TY + 76, 23, SOFT, DW, 30);
    ui.wrap('Some research shows itself only when you meet what it is about: a new belt, a trophy off a machine.', DX, TY + 270, 23, '#bfeaff', DW, 30);
    return;
  }
  if (!seen(n)) {
    ui.text('Not met yet', DX, TY + 30, 32, '#ffffff', 'left', DW, 800);
    ui.wrap(n.see.belt !== undefined ? 'This research shows itself when you reach a belt further out: what it answers has to be met first.' : 'This research shows itself when you hold what it is built of — a trophy shot off the machines.', DX, TY + 76, 23, SOFT, DW, 30);
    return;
  }
  const done = p.research.has(n.id), lock = done ? '' : p.researchLock(n.id);
  drawIcon(ctx, nodeIcon(n), DX, TY - 6, 64);
  ui.text(n.name, DX + 76, TY + 24, 32, '#ffffff', 'left', DW - 76, 800);
  ui.text(R_BRANCHES.find((b) => b.id === n.branch).name, DX + 76, TY + 50, 18, HEAD, 'left', DW - 76, 800);
  let y = ui.wrap(n.text, DX, TY + 92, 22, SOFT, DW, 28) + 8;
  ui.text('OPENS', DX, y, 19, HEAD, 'left', DW, 800);
  y += 10;
  for (const f of n.feat) { ui.text(`＋ ${FEATS[f].name}`, DX, y + 22, 24, '#8fe8ff', 'left', DW, 800); y += 32; }
  const gives = nodeGives(n), S = gives.length > 8 ? 48 : 58;
  gives.forEach((id, i) => ui.tile(DX + (i % Math.floor(DW / (S + 6))) * (S + 6), y + Math.floor(i / Math.floor(DW / (S + 6))) * (S + 6), S, ITEMS[id], {}));
  if (gives.length) y += Math.ceil(gives.length / Math.floor(DW / (S + 6))) * (S + 6);
  if (n.need.length) {
    y += 22;
    ui.text('AFTER', DX, y, 19, HEAD, 'left', DW, 800);
    y += 8;
    let x = DX;
    ctx.font = `800 19px ${FONT}`;
    for (const id of n.need) {
      const m = RNODE[id], ok = p.research.has(id), label = `${ok ? '✓' : '✗'} ${m.name}`, w = Math.ceil(ctx.measureText(label).width) + 26;
      if (x + w > DX + DW) { x = DX; y += 42; }
      ui.button(x, y, w, 36, `rnode:${id}`, label, { size: 19, r: 10, warn: !ok });
      x += w + 8;
      ctx.font = `800 19px ${FONT}`;
    }
    y += 42;
  }
  // цена и кнопка — у нижнего края панели
  const cy = 664;
  if (done) {
    ui.text('✓ RESEARCHED', DX, 826, 34, '#7dffb0', 'left', DW, 900);
    return;
  }
  ui.text('COST — taken from the bag', DX, cy - 12, 19, HEAD, 'left', DW, 800);
  n.cost.forEach(([id, c], i) => {
    const x = DX + i * 106, have = p.count(id);
    ui.tile(x, cy, 78, ITEMS[id], { dim: have < c });
    ui.text(`${Math.min(have, 999)} / ${c}`, x + 39, cy + 100, 20, have >= c ? '#9ff0c0' : '#ff9a8a', 'center', 100, 800);
  });
  ui.button(DX, 786, 300, 62, `rdo:${n.id}`, 'RESEARCH', { go: !lock, off: !!lock, size: 28 });
  if (lock) ui.wrap(lock, DX + 314, 812, 20, '#ffd24a', DW - 314, 24);
}

// Щелчки вкладки. Возвращает false, если нажатие ничего не дало.
export function researchClick(ui, kind, arg) {
  const p = ui.player;
  if (kind === 'rbr') { ui.rbranch = arg; if (RNODE[ui.rsel]?.branch !== arg) ui.rsel = ''; return true; }
  if (kind === 'rnode') { if (!RNODE[arg]) return false; ui.rsel = arg; ui.rbranch = RNODE[arg].branch; ui.note = ''; return true; }
  if (kind === 'rdo') {
    const lock = p.researchLock(arg);
    if (lock) { ui.note = lock === 'done' ? 'Researched already' : lock; return false; }
    const n = p.doResearch(arg);
    if (!n) return false;
    ui.note = n.build.length ? `Researched: ${n.name} — now in the BUILD tab: ${n.build.map((k) => ITEMS[k].name).join(', ')}` : `Researched: ${n.name}`;
    ui.game?.researched(n);
    return true;
  }
  return false;
}
