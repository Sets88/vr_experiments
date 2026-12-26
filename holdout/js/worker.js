import { buildSite, buildFrame, buildUnit, buildFar, Town, transfers, lod } from './citymesh.js';
import { buildMetro } from './metromesh.js';
import { cluster, LOD } from './lod.js';
import { PLACES, setPlaces } from './citygen.js';

// Сборка кусков города в отдельном потоке: главный не останавливается, пока строится квартира.
// Запрос: { id, kind: 'far' | 'site' | 'frame' | 'unit' | 'metro', seed, qx, qz, building, unit, opts }. Ответ: { id, chunk } или
// { id, error }.

let town = null;

// Кусок с сеткой, разложенной по клеткам и дальности.
export function build(m) {
  lod.on = LOD;
  try { return cluster(make(m)); } finally { lod.on = false; }
}

function make(m) {
  if (m.places && m.places.ver !== PLACES.ver) { setPlaces(m.places.list, m.places.plain); PLACES.ver = m.places.ver; town = null; }
  if (!town || town.seed !== m.seed) town = new Town(m.seed);
  if (m.kind === 'far') return buildFar(m.seed);
  if (m.kind === 'site') return buildSite(m.seed, m.qx, m.qz);
  if (m.kind === 'metro') return buildMetro(m.seed, m.key, m.opts || {});
  const plan = town.plan(m.building);
  if (!plan) throw new Error(`no building ${m.building}`);
  if (m.kind === 'frame') return buildFrame(plan);
  const unit = plan.byKey.get(m.unit);
  if (!unit) throw new Error(`no unit ${m.unit}`);
  // планы держатся, пока дом рядом: главный поток говорит, когда дом ушёл
  return buildUnit(plan, unit, m.opts || {});
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof window === 'undefined') {
  self.onmessage = (e) => {
    const m = e.data;
    if (m.kind === 'forget') { town?.forget(m.building); return; }
    try {
      const chunk = build(m);
      self.postMessage({ id: m.id, chunk }, transfers(chunk));
    } catch (err) {
      self.postMessage({ id: m.id, error: String(err && err.stack || err) });
    }
  };
}
