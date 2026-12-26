import { rng, hash } from './rnd.js';
import { quarter, footprint, groundBase, inDistrict, blockedAt } from './citygen.js';
import { ITEMS } from './items.js';

// Сброшенный груз: грузовой дрон машин падает во дворе, у обломков — охрана. Чистый модуль — проверяется в node.
//
// Это занятие вместо обыска: не десять квартир по ящику, а одна драка за кучу досок, гвоздей и припасов. Груз
// отмечен на карте и столбом света; пока его не забрали, новый не падает. Следующий — наутро после взятого, и
// каждый следующий лежит дальше и охраняется сильнее. Место, добыча и охрана — по зерну и номеру груза.

export const DROP = {
  first: 1,            // первый груз падает, когда у игрока есть молоток
  reach: 3,            // подошёл ближе — груз «взят» (метка гаснет)
  ring: 0.9,           // вещи лежат вокруг обломков на таком расстоянии
};

// Что в грузе номер n (с единицы): [[вещь, сколько], …]. Основа — материалы убежища; сверху — припас по кругу.
const BASE = [['wood', 10], ['nails', 20], ['iron', 5], ['cloth', 4], ['can', 2], ['water', 2], ['bandage', 2]];
const BONUS = [
  [['arrow', 6], ['tape', 2]],
  [['ammo9', 10], ['glue', 2]],
  [['medkit', 1], ['wire', 3], ['spring', 2]],
  [['electronics', 2], ['glass', 2], ['screws', 8]],
];
export function dropLoot(n) {
  const out = BASE.map(([id, k]) => [id, k + (id === 'wood' || id === 'nails' ? Math.min(3, n - 1) * (id === 'wood' ? 2 : 4) : 0)]);
  for (const b of BONUS[(n - 1) % BONUS.length]) out.push(b);
  return out;
}

// Охрана груза номер n: ползуны, с третьего — ещё и часовой, с пятого — два. [вид, …]
export function dropGuards(n) {
  if (n <= 1) return ['crawler', 'crawler'];
  if (n === 2) return ['crawler', 'crawler', 'crawler'];
  return n >= 5 ? ['crawler', 'crawler', 'sentry', 'sentry'] : ['crawler', 'crawler', 'sentry'];
}

// Где упал груз номер n: { n, qx, qz, x, y, z } или null. Первые лежат в кварталах рядом со стартовым, дальше —
// по всему району; во дворе, не в доме, не в гараже и не на дороге. avoid — квартал, где стоит игрок: туда груз
// не падает (он должен быть походом, а не находкой под ногами).
export function dropSite(seed, n, avoid = null) {
  const r = rng(hash(seed, n, 0xd409)), far = Math.min(3, 1 + Math.floor((n - 1) / 2));
  for (let k = 0; k < 60; k++) {
    const qx = r.int(2 * far + 1) - far, qz = -r.int(far + 1);
    if (!inDistrict(qx, qz) || (qx === 0 && qz === 0) || (avoid && avoid.qx === qx && avoid.qz === qz)) continue;
    if (n <= 2 && Math.abs(qx) + Math.abs(qz) > 1) continue;      // первые грузы — в соседнем квартале, не наискосок: идти минуту-две
    const q = quarter(seed, qx, qz);
    for (let t = 0; t < 30; t++) {
      const x = q.cx + r.range(-20, 20), z = q.cz + r.range(-20, 20);
      // охрана стоит до 4,6 м от груза — и ей не место в стене
      if (q.buildings.some((b) => { const f = footprint(b, 5.6); return x > f[0] && x < f[1] && z > f[2] && z < f[3]; })) continue;
      if (q.garages.some((g) => x > g.x0 - 5.2 && x < g.x1 + 5.2 && z > g.z0 - 5.2 && z < g.z1 + 5.2)) continue;
      if ((q.props || []).some((p) => Math.hypot(p.x - x, p.z - z) < 3.5) || blockedAt(q, x, z, 5)) continue;
      return { n, qx, qz, x: +x.toFixed(2), y: groundBase(x, z), z: +z.toFixed(2) };
    }
  }
  return null;
}

// Где лежит i-я вещь груза из k: по кругу у обломков.
export function dropSpot(site, i, k) {
  const a = (i / k) * Math.PI * 2 + site.n;
  return { x: site.x + Math.cos(a) * DROP.ring, z: site.z + Math.sin(a) * DROP.ring };
}

// Где стоит i-й охранник: в трёх-пяти метрах от груза.
export function guardSpot(site, i, k) {
  const a = (i / k) * Math.PI * 2 + site.n * 1.7 + 0.6, d = 3 + (i % 2) * 1.6;
  return { x: site.x + Math.cos(a) * d, z: site.z + Math.sin(a) * d, yaw: a };
}

// Обломки дрона: коробки [x, y, z, sx, sy, sz, цвет] — корпус на боку, грузовой ящик, лучи винтов.
export const WRECK = [
  [0, 0.16, 0, 0.9, 0.32, 0.6, 0x55606a], [0.1, 0.36, 0.02, 0.5, 0.1, 0.4, 0x3a424a], [-0.32, 0.2, 0.34, 0.5, 0.4, 0.4, 0x6f7d4a], [-0.32, 0.41, 0.34, 0.52, 0.03, 0.42, 0x4f5a34],
  [0.62, 0.3, 0.42, 0.5, 0.04, 0.06, 0x2c3238], [0.86, 0.33, 0.44, 0.24, 0.02, 0.24, 0x1f2326, 'y'], [-0.6, 0.12, -0.44, 0.5, 0.04, 0.06, 0x2c3238], [-0.84, 0.1, -0.46, 0.24, 0.02, 0.24, 0x1f2326, 'y'],
  [0.5, 0.05, -0.4, 0.3, 0.1, 0.2, 0x55606a], [0.2, 0.42, -0.1, 0.06, 0.06, 0.06, 0xd9772e, 'o'],
];

for (let n = 1; n <= 8; n++) for (const [id] of dropLoot(n)) if (!ITEMS[id]) throw new Error(`drop ${n}: no item ${id}`);
