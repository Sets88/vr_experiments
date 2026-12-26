// Машины не входят в стены своей моделью (Robots.standoff). Запуск из корня: node holdout/test/walls.mjs
//
// Тело машины для столкновений — столбик, а модель выступает дальше (ствол, ноги): у перегородки в 10 см её было
// видно из соседней комнаты. Проверяется: выступы FOOT совпадают с моделями robodraw; машина, идущая в стену,
// и машина, повернувшаяся к стене на месте, держат модель перед стеной; бок у стены отходит; дверной проём
// (0,85 м) проходят все, кто ходит по домам, — и посередине, и со смещением; на улице машины, столбы и шкафы не
// отталкивают (там нечего видеть насквозь).
import { register } from 'node:module';
import { makeWorld } from './world.mjs';
import { Robots, ROBOTS, FOOT } from '../js/robots.js';
import { DOOR_W } from '../js/consts.js';

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, n) { return s === 'three' ? { url: ${JSON.stringify(new URL('../../engine/vendor/three.module.js', import.meta.url).href)}, shortCircuit: true } : n(s, c); }`));
const { ROBOT_MODELS } = await import('../js/robodraw.js');

let failed = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failed++; console.log('  FAIL', msg); } };

// 1. выступы — по моделям
for (const [kind, F] of Object.entries(FOOT)) {
  const M = ROBOT_MODELS[kind], S = ROBOTS[kind].scale;
  const lists = [[M.body, 0, 0], ...(M.trim || []).map((t) => [t, 0, 0]), ...Object.values(M.mods || {}).map((g) => [g.lit, 0, 0])];
  for (const l of M.legs || []) { lists.push([l.up, l.hip[0], l.hip[2]]); lists.push([l.low, l.hip[0] + l.knee[0], l.hip[2] + l.knee[2]]); }
  let f = 0, b = 0, s = 0;
  for (const [L, ox, oz] of lists) for (let i = 0; i < L.length; i += 9) {
    const x = L[i] + ox, z = L[i + 2] + oz, hx = L[i + 3] / 2, hz = L[i + 5] / 2;
    f = Math.max(f, hz - z); b = Math.max(b, z + hz); s = Math.max(s, Math.abs(x) + hx);
  }
  ok(Math.abs(f * S - F[0]) < 0.02 && Math.abs(b * S - F[1]) < 0.02 && Math.abs(s * S - F[2]) < 0.02, `${kind}: FOOT matches the model (${[f, b, s].map((v) => (v * S).toFixed(2)).join(', ')} against ${F.join(', ')})`);
}
for (const [kind, d] of Object.entries(ROBOTS)) if (!d.fly && !d.fixed && !d.core) ok(!!FOOT[kind], `${kind}: has a footprint`);

// мир: улица, на ней ставятся стены из коробок (own 'test')
const env = makeWorld(1, [[0, 0], [0, -1]], { frames: false }), s = env.solids, p = env.player;
const R = new Robots(env, 1, {});
const X = 6, Z = -48, Y = env.base(X, Z);
p.x = X - 10; p.z = Z; p.y = Y;
const wall = (x0, x1, z0, z1, h = 2.8) => s.add({ x0, x1, y0: Y, y1: Y + h, z0, z1, own: 'test' });
const clear = () => s.remove('test');
const make = (kind, x, z, yaw) => { R.list.length = 0; const r = R.make(kind, `t-${kind}`, x, Y, z, yaw); R.list.push(r); return r; };
// курс на +x: вперёд — (−sin yaw, −cos yaw)
const EAST = -Math.PI / 2, NORTH = Math.PI;
const run = (r, tx, tz, T) => { for (let t = 0; t < T; t += 1 / 60) { R.time += 1 / 60; R.move(r, tx, tz, r.d.speed, 1 / 60, null, true); R.standoff(r, 1 / 60); } };
const indoor = Object.keys(FOOT).filter((k) => !k.startsWith('director'));
// тяжёлая машина (hulk) выше дверного проёма: в дома она не ходит и без упора — проём ей не проверяется
// тягач конвоя с проспекта не сходит
const doors = indoor.filter((k) => ROBOTS[k].h * ROBOTS[k].scale < 2.05 && !ROBOTS[k].hauler);

for (const kind of indoor) {
  const F = FOOT[kind];
  // 2. идёт прямо в перегородку (10 см): модель остаётся перед ней
  clear(); wall(X + 2, X + 2.1, Z - 3, Z + 3);
  let r = make(kind, X, Z, EAST);
  run(r, X + 3, Z, 4);
  ok(r.x + F[0] <= X + 2 + 0.01, `${kind}: walking into a partition, its nose stays this side (${(X + 2 - r.x - F[0]).toFixed(2)} m to spare)`);
  ok(r.x + F[0] > X + 2 - 0.15, `${kind}: …and it still comes close (${(X + 2 - r.x).toFixed(2)} m from the wall)`);
  // поворачивается к стене, стоя вплотную
  r = make(kind, X + 2 - r.d.r - 0.01, Z, 0);
  r.yaw = EAST;
  for (let t = 0; t < 1; t += 1 / 60) { R.time += 1 / 60; R.standoff(r, 1 / 60); }
  ok(r.x + F[0] <= X + 2 + 0.01, `${kind}: turning to face the wall up close, it backs off (${(X + 2 - r.x).toFixed(2)} m)`);
  // 3. боком у стены: отходит на выступ
  r = make(kind, X + 2 - r.d.r - 0.01, Z, NORTH);
  for (let t = 0; t < 1; t += 1 / 60) { R.time += 1 / 60; R.standoff(r, 1 / 60); }
  ok(r.x + F[2] <= X + 2 + 0.01, `${kind}: side to the wall, it steps off (${(X + 2 - r.x).toFixed(2)} m)`);
  // 4. дверной проём в перегородке: проходит посередине и со смещением
  for (const off of doors.includes(kind) ? [0, 0.15, -0.2] : []) {
    clear(); wall(X + 2, X + 2.1, Z - 4, Z - DOOR_W / 2); wall(X + 2, X + 2.1, Z + DOOR_W / 2, Z + 4); wall(X + 2, X + 2.1, Z - DOOR_W / 2, Z + DOOR_W / 2, 3).y0 = Y + 2.1;      // перемычка над дверью
    r = make(kind, X, Z + off, EAST);
    run(r, X + 4, Z + off * 0.3, 6);
    ok(r.x > X + 3.5, `${kind}: goes through a doorway${off ? ` ${off > 0 ? 'left' : 'right'} of the middle` : ''} (got to ${(r.x - X).toFixed(2)})`);
  }
}
// 5. улица: машина у стоящей машины (широкая коробка) не отталкивается
clear(); wall(X + 2, X + 4, Z - 1, Z + 1, 1.5);
{
  const r = make('sentry', X + 2 - 0.34, Z, EAST), x0 = r.x;
  for (let t = 0; t < 1; t += 1 / 60) { R.time += 1 / 60; R.standoff(r, 1 / 60); }
  ok(Math.abs(r.x - x0) < 1e-6, 'a car on the street does not push a machine off');
}
// далеко от игрока — не считается
clear(); wall(X + 2, X + 2.1, Z - 3, Z + 3);
{
  p.x = X - 100;
  const r = make('sentry', X + 2 - 0.34, Z, EAST), x0 = r.x;
  R.standoff(r, 0.5);
  ok(r.x === x0 && r.roomF === 1, 'far from the player nothing is checked');
  p.x = X - 10;
}
// выпад удара: места перед мордой — сколько до стены за вычетом выступа
{
  const r = make('sentry', X + 2 - 0.9, Z, EAST);
  R.standoff(r, 1 / 60);
  ok(Math.abs(r.roomF - (0.9 - FOOT.sentry[0] - 0.03)) < 0.02, `a lunge only has the room in front of it (${r.roomF.toFixed(2)})`);
}
clear();

console.log(failed ? `${failed} of ${checks} checks failed` : `all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
