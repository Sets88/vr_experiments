// Уязвимые места машин: батарея, оптика, ствол (и узлы директоров). Запуск из корня: node holdout/test/weak.mjs
//
// У каждой машины с модулями проверяется: модуль нарисован там же, где по нему считается попадание; в него
// попадают с открытых сторон (батарею со спины, оптику спереди, ствол сбоку) и сверху; если корпус качнулся
// (поза из robodraw), попадание идёт по нарисованному месту, а не по месту в покое; клинок по модулю тоже бьёт
// модуль; урон по модулю доходит патроном нужного класса, а событие hit несёт всё, что нужно для вида
// (модуль, сколько в нём осталось, выбит ли, сколько пропустила броня, точку попадания).
import { register } from 'node:module';
import { makeWorld } from './world.mjs';
import { Robots, ROBOTS, penMul } from '../js/robots.js';

// robodraw тянет three (через engine/js/batch.js) — в node подставляется копия из engine/vendor
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, n) { return s === 'three' ? { url: ${JSON.stringify(new URL('../../engine/vendor/three.module.js', import.meta.url).href)}, shortCircuit: true } : n(s, c); }`));
const { ROBOT_MODELS } = await import('../js/robodraw.js');

let failed = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failed++; console.log('  FAIL', msg); } };

const env = makeWorld(1, [[0, 0], [0, -1]], { frames: false }), events = [];
env.event = (kind, r, data) => events.push({ kind, r, data });
const R = new Robots(env, 1, {});
const X = 6, Z = -48, mp = [0, 0, 0];
const make = (kind, yaw = 0) => {
  R.list.length = 0; R.squads.length = 0;
  const d = ROBOTS[kind], r = R.make(kind, `w-${kind}`, X, d.fly ? env.base(X, Z) + 3 : env.base(X, Z), Z, yaw);
  R.list.push(r);
  return r;
};
// луч в точку p с расстояния 8 м: с курса ang (0 — с +z, со спины машины с курсом 0), чуть сверху
const shoot = (p, ang, up = 0.4) => {
  const ox = p[0] + Math.sin(ang) * 8, oz = p[2] + Math.cos(ang) * 8, oy = p[1] + up;
  let dx = p[0] - ox, dy = p[1] - oy, dz = p[2] - oz; const l = Math.hypot(dx, dy, dz);
  return R.hitRay(ox, oy, oz, dx / l, dy / l, dz / l, 20);
};
// откуда модуль открыт: батарея — сзади, оптика — спереди, ствол — с его бока (справа, +x)
const OPEN = { cell: [0, Math.PI / 4, -Math.PI / 4], optics: [Math.PI, Math.PI * 0.75, -Math.PI * 0.75], gun: [Math.PI / 2, Math.PI * 0.75, Math.PI / 4], launcher: [Math.PI / 2, Math.PI * 0.75, Math.PI / 4], cargo: [0, Math.PI / 4, -Math.PI / 4], chassis: [Math.PI / 2, Math.PI * 0.75, Math.PI / 4] };

const kinds = Object.keys(ROBOTS).filter((k) => (ROBOTS[k].mods || []).length);
ok(kinds.length >= 10, `machines with weak spots: ${kinds.join(', ')}`);
for (const kind of kinds) {
  const d = ROBOTS[kind], model = ROBOT_MODELS[kind];
  for (const def of d.mods) {
    const tag = `${kind} ${def.id}`;
    // 1. нарисован там, где считается
    const g = model && model.mods && model.mods[def.id];
    ok(!!g, `${tag}: has a model`);
    if (g) {
      const off = Math.hypot(g.bb[0] - def.at[0], g.bb[1] - def.at[1], g.bb[2] - def.at[2]);
      ok(off < def.r * 0.5, `${tag}: the hit sphere sits on the drawn part (${(off * 100).toFixed(1)} cm off)`);
    }
    // 2. попадает с открытых сторон и сверху; машина повёрнута — тоже
    for (const yaw of [0, 1.1, -2.3]) {
      const r = make(kind, yaw), m = r.mods.find((q) => q.def.id === def.id);
      R.modPos(r, m, mp);
      const sides = OPEN[def.kind].filter((a) => { const h = shoot(mp, (def.kind === 'chassis' && def.at[0] < 0 ? -a : a) + yaw); return h && h.r === r && h.mod === m; }).length;
      ok(sides >= 2, `${tag} (yaw ${yaw}): hit from its open side (${sides}/3 rays)`);
      const top = R.hitRay(mp[0], mp[1] + 4, mp[2], 0, -1, 0, 10);
      ok(top && top.mod === m, `${tag} (yaw ${yaw}): hit from above`);
    }
    // 3. корпус качнулся: попадание — по нарисованному месту
    {
      const r = make(kind), m = r.mods.find((q) => q.def.id === def.id), S = d.scale, a = 0.35, c = Math.cos(a) * S, s = Math.sin(a) * S;
      // наклон вперёд на 0,35 рад вокруг оси X, через ноги, плюс отъезд на 12 см
      r.pm = new Float64Array([S, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, r.x + 0.12, r.y, r.z, 1]); r.pmT = R.time;
      R.modPos(r, m, mp);
      const still = [r.x + def.at[0] * S, r.y + def.at[1] * S, r.z + def.at[2] * S], moved = Math.hypot(mp[0] - still[0], mp[1] - still[1], mp[2] - still[2]);
      const h = R.hitRay(mp[0], mp[1] + 4, mp[2], 0, -1, 0, 10);
      ok(moved > def.r * S * 0.5 || moved > 0.1, `${tag}: a tilted body moves the part (${(moved * 100).toFixed(0)} cm)`);
      ok(h && h.mod === m, `${tag}: on a tilted body the part is hit where it is drawn`);
      r.pmT = R.time - 1;
      R.modPos(r, m, mp);
      ok(Math.hypot(mp[0] - still[0], mp[1] - still[1], mp[2] - still[2]) < 1e-9, `${tag}: a stale pose is not used`);
    }
    // 4. клинок: точка у модуля — модуль
    {
      const r = make(kind), m = r.mods.find((q) => q.def.id === def.id);
      R.modPos(r, m, mp);
      ok(R.modAt(r, mp[0] + def.r * d.scale * 0.6, mp[1], mp[2]) === m, `${tag}: a blade landing on it strikes it`);
    }
    // 5. урон: патрон класса брони модуля ломает его; событие hit — со всем для вида
    {
      const r = make(kind), m = r.mods.find((q) => q.def.id === def.id);
      const armor = def.node ? d.nodeCls ?? 2 : def.armor ?? d.armor, pen = armor;
      if (d.boss) for (const q of r.mods) if (q !== m) { q.broken = false; }
      R.modPos(r, m, mp);
      let n = 0, first = null, last = null;
      while (!m.broken && n < 200 && !r.dead) {
        events.length = 0;
        R.damage(r, 7, { pen, mod: m, shot: true, x: r.x, z: r.z - 8, px: mp[0], py: mp[1], pz: mp[2] });
        const e = events.find((q) => q.kind === 'hit');
        if (!first) first = e; last = e; n++;
      }
      ok(m.broken, `${tag}: class-${pen} rounds knock it out (${n} hits)`);
      ok(first && first.data.mod === m && first.data.pass === 1 && first.data.modF < 1 && first.data.modF > 0 && !first.data.broke, `${tag}: the first hit tells which part, how much is left (${first && first.data.modF.toFixed(2)})`);
      ok(first && first.data.px === mp[0] && first.data.pz === mp[2], `${tag}: the hit carries the point it landed`);
      ok(last && last.data.broke && last.data.modF === 0, `${tag}: the last hit tells it is out`);
      ok(events.some((q) => q.kind === 'mod') || r.dead, `${tag}: the knock-out fires the mod event`);
      if (def.kind === 'optics') ok(r.blind, `${tag}: out optics blind it`);
      if (def.kind === 'gun') ok(r.nogun, `${tag}: out gun disarms it`);
      // классом ниже: проходит пятая часть; двумя и больше — отскок (pass ≤ 0.04)
      if (armor >= 1) {
        const r2 = make(kind), m2 = r2.mods.find((q) => q.def.id === def.id);
        events.length = 0; R.damage(r2, 30, { pen: armor - 1, mod: m2, shot: true });
        const e = events.find((q) => q.kind === 'hit');
        ok(e && Math.abs(e.data.pass - 0.2) < 1e-9 && m2.hp < def.hp, `${tag}: a class lower lets a fifth through`);
      }
      if (armor >= 2) {
        const r2 = make(kind), m2 = r2.mods.find((q) => q.def.id === def.id);
        events.length = 0; R.damage(r2, 30, { pen: 0, mod: m2, shot: true });
        const e = events.find((q) => q.kind === 'hit');
        ok(e && e.data.pass <= 0.05, `${tag}: lead against class ${armor} glances off (pass ${e && e.data.pass.toFixed(3)})`);
      }
    }
  }
}

// корпус: директор с целыми узлами — щит; ядро под щитом — тоже
{
  const r = make('director2');
  events.length = 0; R.damage(r, 50, { pen: 9, shot: true });
  const e = events.find((q) => q.kind === 'hit');
  ok(e && e.data.shut && e.data.dmg === 0, 'a director with its nodes up shows a shield, not damage');
}
// полицейский андроид (Old Town): стрела в батарею со спины — батарея садится, корпус теряет больше, чем от стрелы в грудь
{
  const r = make('guard'), cell = r.mods.find((q) => q.def.kind === 'cell');
  R.alert(r, true);
  events.length = 0; R.damage(r, 30, { pen: 0, mod: cell, arrow: true });
  const toCell = 100 - r.hp, e = events.find((q) => q.kind === 'hit');
  const r2 = make('guard'); R.alert(r2, true); R.damage(r2, 30, { pen: 0, arrow: true });
  ok(e && e.data.mod === cell && e.data.modF < 1 && Math.abs(e.data.pass - 0.2) < 1e-9, `guard: an arrow in the cell hurts the cell (left ${e && Math.round(e.data.modF * 100)}%)`);
  ok(toCell > (100 - r2.hp) * 2, `guard: an arrow in the cell does more than one in the chest (${toCell.toFixed(0)} against ${(100 - r2.hp).toFixed(0)})`);
  ok(penMul(0, 1) === 0.2, 'one class of armour lets a fifth through');
}

console.log(failed ? `${failed} of ${checks} checks failed` : `all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
