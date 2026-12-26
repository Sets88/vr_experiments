// Бот-стрелок (общий для fight.mjs и far.mjs). Бот — честный игрок без уловок: стоит на улице, нажимает не чаще
// трёх раз в секунду, мажет в среднем на градус, на перезарядку тратит три секунды, от выстрелов не уворачивается;
// с ножом и битой бежит к цели. Оружие — из таблицы игры (items.js), машины — настоящие (robots.js), улица —
// настоящая. Стрела летит по дуге, как в игре; бот целит с поправкой на падение, но без упреждения.
import { makeWorld } from './world.mjs';
import { Robots, ROBOTS } from '../js/robots.js';
import { WEAPONS, AMMO, ARROWS, MAX_HP } from '../js/items.js';

const rnd = (() => { let a = 777; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.73;      // примерно нормальное, σ = 1
const ERR = Math.PI / 180, PULL = 1 / 3, RELOAD = 3, G = 9.8;

export const seed = 1, env = makeWorld(seed, [[0, 0], [0, -1]], { frames: false }), p = env.player;
const PX = 6, PZ = -48;

// who: [[вид, расстояние]] — машины на улице к востоку от бота, уже увидевшие его (alert) или нет.
// ammo — каким патроном заряжено (AMMO) или какими стрелами стреляет лук (ARROWS): от него класс пробития и множитель урона; по умолчанию — свинец калибра.
// scene(R) — вместо who: сама расставляет машины и бота; step(R, dt, t) → true — бот в этом кадре не стреляет.
// nodes — бот целит в модули (узлы директора, пусковую установку): в ближайший целый, пока они есть.
export function trial(weapon, who, { alert = true, behind = false, rounds = 24, arrows = 12, ammo: am = null, nodes = false, scene = null, step = null } = {}) {
  const w0 = WEAPONS[weapon], A = w0.kind === 'gun' ? AMMO[am || w0.ammo] : ARROWS[am || w0.ammo] || null, one = A && A.one && w0.pellets,
    // как guns.gunStats: пуля (slug) — одна, в one раз тяжелее дробины и вчетверо кучнее
    w = A ? { ...w0, pen: A.pen, dmg: w0.dmg * (one ? A.one : 1) * A.k, pellets: one ? 1 : w0.pellets || 1, spread: w0.spread * (one ? 0.25 : 1) } : w0, R = new Robots(env, seed, {});
  R.list.length = 0; R.squads.length = 0;
  p.x = PX; p.z = PZ; p.y = env.base(PX, PZ); p.eye = 1.62; p.speed = 0; p.dead = false; p.hp = MAX_HP;
  env.drops.length = 0;
  who.forEach(([kind, dist], i) => {
    const d = ROBOTS[kind], x = PX + dist, z = PZ + (i - (who.length - 1) / 2) * 1.6;
    // лицом к боту (на запад) или спиной
    const r = R.make(kind, `t${i}`, x, d.fly ? p.y + 3 : env.base(x, z), z, behind ? -Math.PI / 2 : Math.PI / 2);
    r.alt = d.fly ? 3 : 0; r.leader = (kind === 'sentry' || kind === 'warden') && i === 0;
    R.list.push(r);
    if (alert) R.alert(r, true);
  });
  if (scene) scene(R);
  let t = 0, cd = 0.4, mag = w.kind === 'gun' ? w.mag : 0, ammo = w.kind === 'gun' ? rounds - w.mag : arrows, shots = 0, hits = 0;
  const fly = [], dt = 1 / 60;
  const alive = () => R.list.filter((r) => !r.dead);
  while (t < (scene ? 240 : 90) && !p.dead && alive().length) {
    cd -= dt;
    if (step && step(R, dt, t)) { R.update(dt); t += dt; continue; }
    // граната пищит рядом — бот отбегает от неё и не стреляет (так делает любой игрок, услышав писк)
    const L = R.lobs.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < q.r + 0.6);
    if (L) {
      const lx = p.x - L.x, lz = p.z - L.z, ll = Math.hypot(lx, lz) || 1, st = 3.4 * dt;
      p.x += (lx / ll) * st; p.z += (lz / ll) * st; p.speed = 3.4;
      R.update(dt); t += dt;
      continue;
    }
    p.speed = 0;
    // ближайшая цель
    let tg = null, bd = Infinity;
    for (const r of alive()) { const d = Math.hypot(r.x - p.x, r.z - p.z); if (d < bd) { bd = d; tg = r; } }
    if (!tg) break;      // взрыв убил последних
    const ex = p.x, ey = p.y + 1.5, ez = p.z, cy = tg.y + (tg.d.fly ? 0.18 : tg.d.h * tg.d.scale * 0.55);
    let dx = tg.x - ex, dy = cy - ey, dz = tg.z - ez;
    const m = nodes ? tg.mods.find((q) => !q.broken) : null;
    // узел питания — на спине: ослепив машину, бот заходит ей за спину
    if (m && m.def.kind === 'cell' && tg.blind) {
      const bx = tg.x + Math.sin(tg.yaw) * 7, bz = tg.z + Math.cos(tg.yaw) * 7, bl = Math.hypot(bx - p.x, bz - p.z);
      if (bl > 1.5) { const st = 3.4 * dt; p.x += ((bx - p.x) / bl) * st; p.z += ((bz - p.z) / bl) * st; p.speed = 3.4; R.update(dt); t += dt; continue; }
    }
    if (m) {
      const a = m.def.at, S = tg.d.scale, c = Math.cos(tg.yaw), s = Math.sin(tg.yaw);
      dx = tg.x + (a[0] * c + a[2] * s) * S - ex; dy = tg.y + a[1] * S - ey; dz = tg.z + (-a[0] * s + a[2] * c) * S - ez;
    }
    const l = Math.hypot(dx, dy, dz);
    if (w.kind === 'melee') {
      // бьёт, когда достаёт; машину, которая его не видит, — подходит сзади крадучись
      if (!alert && tg.state !== 'alert' && l > w.reach - 0.15) { const st = 1.3 * dt; p.x += dx / l * st; p.z += dz / l * st; p.eye = 0.98; p.speed = 1.3; }
      else if (bd > 1.2 && l > w.reach - 0.4) { const st = 3.4 * dt; p.x += dx / bd * st; p.z += dz / bd * st; p.speed = 3.4; }      // к стрелку надо добежать
      else if (cd <= 0 && l < w.reach) { cd = Math.max(PULL, w.swing); shots++; hits++; R.damage(tg, w.dmg, { pen: w.pen, melee: true, x: p.x, z: p.z }); }
    } else if (w.kind === 'gun') {
      if (mag <= 0) { if (ammo > 0 && cd <= 0) { cd = RELOAD; const n = Math.min(w.mag, ammo); mag = n; ammo -= n; } }
      else if (cd <= 0) {
        cd = Math.max(PULL, w.cd); mag--; shots++;
        // ошибка прицела — одна на выстрел, разлёт — у каждой дробины
        const ax = dx / l + gauss() * ERR, ay = dy / l + gauss() * ERR, az = dz / l + gauss() * ERR;
        let hit = false;
        for (let k = 0; k < (w.pellets || 1); k++) {
          const qx = ax + (rnd() - 0.5) * 2 * w.spread, qy = ay + (rnd() - 0.5) * 2 * w.spread, qz = az + (rnd() - 0.5) * 2 * w.spread;
          const n = Math.hypot(qx, qy, qz), wall = env.solids.ray(ex, ey, ez, qx / n, qy / n, qz / n, 150), h = R.hitRay(ex, ey, ez, qx / n, qy / n, qz / n, wall);
          if (h) { hit = true; R.damage(h.r, w.dmg, { pen: w.pen, mod: h.mod, x: p.x, z: p.z }); }
        }
        if (hit) hits++;
        R.noise(ex, ey, ez, w.noise, 'shot');
      }
    } else if (cd <= 0 && ammo > 0) {
      // лук: натянуть (draw) и вложить новую стрелу — выстрел раз в 1.2 с
      cd = w.draw + 0.4; ammo--; shots++;
      const hd = Math.hypot(dx, dz), v = w.speed, tt = hd / v, vy = (dy + 0.5 * G * tt * tt) / tt;
      const yaw = Math.atan2(dz, dx) + gauss() * ERR, pit = Math.atan2(vy, v) + gauss() * ERR;
      fly.push({ x: ex, y: ey, z: ez, vx: Math.cos(yaw) * Math.cos(pit) * v, vy: Math.sin(pit) * v, vz: Math.sin(yaw) * Math.cos(pit) * v, t: 6 });
    }
    for (let i = fly.length - 1; i >= 0; i--) {
      const q = fly[i];
      q.vy -= G * dt;
      const sp = Math.hypot(q.vx, q.vy, q.vz), st = sp * dt, ux = q.vx / sp, uy = q.vy / sp, uz = q.vz / sp;
      const wall = env.solids.ray(q.x, q.y, q.z, ux, uy, uz, st), h = R.hitRay(q.x, q.y, q.z, ux, uy, uz, Math.min(st, wall));
      if (h) { hits++; R.damage(h.r, w.dmg, { pen: w.pen || 0, mod: h.mod, arrow: true, x: p.x, z: p.z }); }
      if (h || wall < st || (q.t -= dt) <= 0) { fly.splice(i, 1); continue; }
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
    }
    R.update(dt);
    t += dt;
  }
  return { win: !p.dead && !alive().length, hp: Math.max(0, p.hp), t, shots, hits, alarm: R.alarm, backup: R.backupN };
}

export function series(name, weapon, who, o = {}, N = 40) {
  let win = 0, hp = 0, t = 0, shots = 0, hits = 0, backup = 0;
  for (let i = 0; i < N; i++) { const r = trial(weapon, who, o); if (r.win) { win++; hp += r.hp; t += r.t; } shots += r.shots; hits += r.hits; if (r.backup) backup++; }
  console.log(`${name.padEnd(34)} wins ${String(win).padStart(2)}/${N}  health left ${win ? (hp / win).toFixed(0).padStart(3) : '  —'}  ${win ? (t / win).toFixed(1).padStart(5) : '    —'} s  hits ${hits}/${shots}${backup ? `  backup came in ${backup}` : ''}`);
  return { win, hp: win ? hp / win : 0, N, backup, shots: shots / N / who.length };      // shots — патронов на одну машину
}

