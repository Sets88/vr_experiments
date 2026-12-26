// Мерцающие поверхности: две грани в одной плоскости, которые смотрят в одну сторону и перекрываются.
// Видеокарта не знает, какую из них рисовать, и поверхность рябит. Проверка собирает все грани двора, каркасов
// домов и помещений квартала и ищет такие пары — и внутри одного куска, и между каркасом дома и его квартирами.
//
//   node holdout/test/zfight.mjs [зерно …]
import { quarter } from '../js/citygen.js';
import { planBuilding } from '../js/bldgen.js';
import { buildSite, buildFrame, buildUnit } from '../js/citymesh.js';

const SHOW = 12;
const EPS = 0.0008;      // ближе этого плоскости считаются одной
let fails = 0, checks = 0;
const seeds = process.argv.slice(2).map(Number).filter((n) => n > 0);
if (!seeds.length) seeds.push(1, 2, 7);

// Осевые грани куска: { ax — ось нормали, s — её знак, c — где стоит плоскость, a0, a1, b0, b1 — прямоугольник }.
function quads(chunk, tag) {
  const p = chunk.geo.pos, n = chunk.geo.nrm, out = [];      // look — слой, цвет и свет первой вершины
  for (let q = 0; q < p.length / 12; q++) {
    const o = q * 12, nx = n[q * 16], ny = n[q * 16 + 1], nz = n[q * 16 + 2];
    const ax = Math.abs(nx) > 120 ? 0 : Math.abs(ny) > 120 ? 1 : Math.abs(nz) > 120 ? 2 : -1;
    if (ax < 0) continue;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < 4; v++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[o + v * 3 + k]); hi[k] = Math.max(hi[k], p[o + v * 3 + k]); }
    if (hi[ax] - lo[ax] > 1e-4) continue;
    const a = (ax + 1) % 3, b = (ax + 2) % 3;
    if (hi[a] - lo[a] < 0.02 || hi[b] - lo[b] < 0.02) continue;
    // только прямоугольники по осям: у круглого торцы собраны из клиньев, их габариты перекрываются, а сами они — нет
    let ar = 0;
    for (let v = 0; v < 4; v++) { const w = (v + 1) % 4; ar += p[o + v * 3 + a] * p[o + w * 3 + b] - p[o + w * 3 + a] * p[o + v * 3 + b]; }
    if (Math.abs(ar) / 2 < 0.985 * (hi[a] - lo[a]) * (hi[b] - lo[b])) continue;
    out.push({ ax, s: Math.sign(ax === 0 ? nx : ax === 1 ? ny : nz), c: lo[ax], a0: lo[a], a1: hi[a], b0: lo[b], b1: hi[b], tag, look: `${n[q * 16 + 3]}:${chunk.geo.col[q * 16]}:${chunk.geo.col[q * 16 + 1]}:${chunk.geo.col[q * 16 + 2]}:${chunk.geo.col[q * 16 + 3]}` });
  }
  return out;
}

// Пары перекрывающихся граней одной плоскости. Перекрытие меньше min (100 см²) — не в счёт: стык встык или
// полоска, которую не разглядеть.
function clashes(list, min = 0.01) {
  const groups = new Map(), out = [];
  for (const q of list) {
    const key = `${q.ax}:${q.s}:${Math.round(q.c / EPS / 2)}`;
    for (const k of [key, `${q.ax}:${q.s}:${Math.round(q.c / EPS / 2) + 1}`]) { let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(q); }
  }
  const seen = new Set();
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort((x, y) => x.a0 - y.a0);
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length && g[j].a0 < g[i].a1; j++) {
      const x = g[i], y = g[j];
      if (x === y || Math.abs(x.c - y.c) > EPS || x.look === y.look) continue;      // одинаковые на вид грани спорить могут: разницы не видно
      const wa = Math.min(x.a1, y.a1) - Math.max(x.a0, y.a0), wb = Math.min(x.b1, y.b1) - Math.max(x.b0, y.b0);
      if (wa <= 0.01 || wb <= 0.01 || wa * wb < min) continue;
      const id = `${x.ax}${x.c.toFixed(3)}:${x.a0.toFixed(2)}:${x.b0.toFixed(2)}:${y.a0.toFixed(2)}:${y.b0.toFixed(2)}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ x, y, area: wa * wb });
    }
  }
  return out;
}

const AX = 'xyz';
const dims = (q) => `[${(q.a1 - q.a0).toFixed(3)} × ${(q.b1 - q.b0).toFixed(3)} look ${q.look}]`;
const show = (c) => `${process.env.ZF ? dims(c.x) + dims(c.y) + ' ' : ''}${c.x.tag} × ${c.y.tag}: plane ${AX[c.x.ax]} = ${c.x.c.toFixed(3)}, ${c.area.toFixed(3)} m² at ${AX[(c.x.ax + 1) % 3]} ${Math.max(c.x.a0, c.y.a0).toFixed(2)}, ${AX[(c.x.ax + 2) % 3]} ${Math.max(c.x.b0, c.y.b0).toFixed(2)}`;

for (const seed of seeds) {
  let total = 0, area = 0;
  const report = (name, list) => {
    checks++;
    const cl = clashes(list);
    if (!cl.length) return;
    fails++; total += cl.length; area += cl.reduce((s, c) => s + c.area, 0);
    if (fails <= SHOW) { console.log(`  FAIL seed ${seed} ${name}: ${cl.length} overlapping coplanar faces`); for (const c of cl.sort((p, q) => q.area - p.area).slice(0, 5)) console.log('       ', show(c)); }
  };
  for (const [qx, qz] of [[0, 0], [1, -1]]) {
    const q = quarter(seed, qx, qz);
    report(`yard ${qx},${qz}`, quads(buildSite(seed, qx, qz), 'yard'));
    for (const b of q.buildings) {
      const plan = planBuilding(b, seed), frame = quads(buildFrame(plan), 'frame');
      report(`frame ${b.id}`, frame);
      for (const u of plan.units) {
        const uq = quads(buildUnit(plan, u), 'unit');
        report(`unit ${u.key}`, uq);
        // квартира против каркаса: только пары «квартира — каркас»
        checks++;
        const cross = clashes([...uq, ...frame]).filter((c) => c.x.tag !== c.y.tag);
        if (cross.length) { fails++; total += cross.length; if (fails <= SHOW) { console.log(`  FAIL seed ${seed} unit ${u.key} against its frame: ${cross.length}`); for (const c of cross.sort((p, q) => q.area - p.area).slice(0, 5)) console.log('       ', show(c)); } }
      }
    }
  }
  console.log(`seed ${seed}: ${total} clashes, ${area.toFixed(1)} m²`);
}
console.log(fails ? `${fails} of ${checks} checks FAILED` : `all ${checks} checks passed`);
process.exit(fails ? 1 : 0);
