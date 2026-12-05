import { BALL, PHYS, HL, HW, HEAD_Z } from './config.js';
import { POCKETS, makeBalls, copyBalls, strike, simulate, pathClear, spotFree, freeSpot, gauss } from './physics.js';

// «Голова» соперника: выбор удара. Он не жульничает — бьёт по той же физике, что и игрок:
//   1. перебирает пары «шар — луза», для каждой находит точку прицела (куда должен прийти биток,
//      чтобы шар пошёл в лузу), отбрасывает закрытые и слишком тонкие резки, сортирует по сложности;
//   2. на уровнях посильнее проверяет лучшие варианты в уме — прогоняет удар по физике и смотрит,
//      зашёл ли шар и не упал ли биток;
//   3. если забить нечего — просто играет в разрешённый шар, а закрыт и он — ищет удар от борта;
//   4. в готовый удар добавляется ошибка руки: разброс прицела и силы по уровню.
// planShot — генератор: считает понемногу и отдаёт управление между прогонами, чтобы не было рывка кадра.

const R = BALL.r;
const ROLL = PHYS.roll * PHYS.g;
const _sim = makeBalls(16);

// Какая скорость битка нужна, чтобы шар докатился до лузы.
function paceFor(dCue, dPocket, cos) {
  const vObj = Math.sqrt(2 * ROLL * (dPocket + 0.3)) * 1.4;      // 7/5 теряется, пока шар раскатывается
  const vHit = vObj / Math.max(cos, 0.2) / ((1 + PHYS.ballE) / 2);
  return Math.min(7, Math.max(0.8, 1.4 * Math.sqrt(vHit * vHit + 2 * ROLL * dCue) * 1.2));
}

// Варианты «шар в лузу» для битка в (cx, cz), от простого к сложному.
function pots(balls, cx, cz, targets) {
  const list = [];
  for (const id of targets) {
    const t = balls[id];
    if (!t.on) continue;
    for (let p = 0; p < 6; p++) {
      const P = POCKETS[p];
      let px = P.ax - t.x, pz = P.az - t.z;
      const dP = Math.hypot(px, pz);
      if (dP < 1e-4) continue;
      px /= dP; pz /= dP;
      // в лузу надо входить не слишком вдоль борта
      if (P.corner ? (px * P.sx < 0.12 || pz * P.sz < 0.12) : px * P.sx < 0.5) continue;
      const gx = t.x - px * 2 * R, gz = t.z - pz * 2 * R;   // где должен оказаться биток
      if (Math.abs(gx) > HW - R + 0.001 || Math.abs(gz) > HL - R + 0.001) continue;
      let dx = gx - cx, dz = gz - cz;
      const dC = Math.hypot(dx, dz);
      if (dC < 1e-4) continue;
      dx /= dC; dz /= dC;
      const cos = dx * px + dz * pz;
      if (cos < 0.22) continue;                              // тоньше 77° не режем
      if (!pathClear(balls, cx, cz, gx, gz, 0, id)) continue;
      if (!pathClear(balls, t.x, t.z, P.ax, P.az, 0, id)) continue;
      list.push({ target: id, pocket: p, dx, dz, cos, dC, dP, speed: paceFor(dC, dP, cos), diff: ((dP + 0.15) * (dC + 0.3)) / (cos * cos) });
    }
  }
  return list.sort((a, b) => a.diff - b.diff);
}

// Прогон удара в уме. avoid — шары, которые забивать нельзя (восьмёрка раньше времени).
function tryShot(balls, cx, cz, dx, dz, speed, a, b) {
  copyBalls(_sim, balls);
  _sim[0].x = cx; _sim[0].z = cz; _sim[0].on = true;
  strike(_sim[0], dx, dz, speed, a, b);
  return simulate(_sim);
}

const ok = (res, targets, avoid) => !res.scratch && targets.includes(res.first) && !res.pocketed.some((id) => avoid.includes(id));

// ctx: { targets — что можно бить первым, avoid — что нельзя забивать, inHand: false | 'table' | 'kitchen', breaking }
// Возвращает { place: {x, z} | null, dx, dz, speed, a, b, kind, target }.
export function* planShot(balls, ctx, level, rnd = Math.random) {
  const cue = balls[0];
  const { targets, avoid = [] } = ctx;
  let cx = cue.x, cz = cue.z, place = null;
  const done = (dx, dz, speed, kind, target = -1) => {
    // рука не идеальна: разброс направления и силы
    const ang = Math.atan2(dx, dz) + gauss(rnd) * level.aim * (kind === 'break' ? 2.5 : 1);
    const sp = Math.min(PHYS.maxSpeed, Math.max(0.5, speed * (1 + gauss(rnd) * level.pace)));
    return { place, dx: Math.sin(ang), dz: Math.cos(ang), speed: sp, a: 0, b: kind === 'break' ? 0.1 : 0, kind, target };
  };

  // --- разбой: биток в дом, удар в вершину пирамиды
  if (ctx.breaking) {
    if (ctx.inHand) {
      place = freeSpot(balls, (rnd() - 0.5) * 0.36, HEAD_Z + 0.1 + rnd() * 0.08, 0, HEAD_Z);
      cx = place.x; cz = place.z;
    }
    let apex = null;
    for (const id of targets) if (balls[id].on && (!apex || balls[id].z > apex.z)) apex = balls[id];
    if (apex) {
      const d = Math.hypot(apex.x - cx, apex.z - cz) || 1;
      return done((apex.x - cx) / d, (apex.z - cz) / d, level.break, 'break', apex.id);
    }
  }

  // --- биток с руки: поставить его на прямой удар по самому удобному шару
  if (ctx.inHand && !ctx.breaking) {
    let best = null;
    for (const id of targets) {
      const t = balls[id];
      if (!t.on) continue;
      for (let p = 0; p < 6; p++) {
        const P = POCKETS[p];
        let px = P.ax - t.x, pz = P.az - t.z;
        const dP = Math.hypot(px, pz);
        px /= dP; pz /= dP;
        if (P.corner ? (px * P.sx < 0.2 || pz * P.sz < 0.2) : px * P.sx < 0.6) continue;
        if (!pathClear(balls, t.x, t.z, P.ax, P.az, 0, id)) continue;
        for (const back of [0.34, 0.24, 0.48, 0.16]) {
          const x = t.x - px * (2 * R + back), z = t.z - pz * (2 * R + back);
          if (!spotFree(balls, x, z, 0)) continue;
          if (!pathClear(balls, x, z, t.x - px * 2 * R, t.z - pz * 2 * R, 0, id)) continue;
          const score = dP + back * 0.3 + rnd() * 0.05 * level.pick;
          if (!best || score < best.score) best = { x, z, score };
          break;
        }
      }
    }
    place = best ? { x: best.x, z: best.z } : freeSpot(balls, 0, HEAD_Z, 0);
    cx = place.x; cz = place.z;
  }
  yield;

  // --- удары в лузу
  const list = pots(balls, cx, cz, targets);
  if (list.length && !level.verify) {
    const c = list[Math.floor(rnd() * Math.min(level.pick, list.length))];
    return done(c.dx, c.dz, c.speed * (0.9 + rnd() * 0.5), 'pot', c.target);
  }
  const good = [];
  for (let i = 0; i < list.length && i < 6 && good.length < level.pick; i++) {
    const c = list[i];
    for (const k of [1, 1.4, 0.78]) {
      const res = tryShot(balls, cx, cz, c.dx, c.dz, c.speed * k, 0, 0);
      yield;
      if (ok(res, targets, avoid) && res.pocketed.includes(c.target)) {
        good.push({ ...c, speed: c.speed * k });
        break;
      }
    }
  }
  if (good.length) {
    const c = good[Math.floor(rnd() * good.length)];
    return done(c.dx, c.dz, c.speed, 'pot', c.target);
  }

  // --- забить нечего: сыграть в разрешённый шар так, чтобы не сфолить
  const near = targets.filter((id) => balls[id].on)
    .map((id) => ({ id, d: Math.hypot(balls[id].x - cx, balls[id].z - cz) }))
    .sort((a, b) => a.d - b.d);
  for (const t of near.slice(0, 5)) {
    const b = balls[t.id];
    const dx = (b.x - cx) / t.d, dz = (b.z - cz) / t.d;
    for (const off of [0, 0.5, -0.5, 0.85, -0.85]) {
      // off — насколько тонко резать, в диаметрах шара
      const ang = Math.atan2(dx, dz) + Math.asin(Math.min(0.95, (Math.abs(off) * 2 * R) / Math.max(t.d, 2 * R))) * Math.sign(off);
      const sx = Math.sin(ang), sz = Math.cos(ang);
      const speed = Math.min(4, 1.2 + t.d * 1.1);
      if (!level.verify) return done(sx, sz, speed, 'hit', t.id);
      const res = tryShot(balls, cx, cz, sx, sz, speed, 0, 0);
      yield;
      if (ok(res, targets, avoid)) return done(sx, sz, speed, 'hit', t.id);
    }
  }
  // --- всё закрыто: от борта
  if (level.safe) {
    const start = rnd() * Math.PI * 2;
    for (let i = 0; i < 48; i++) {
      const ang = start + (i / 48) * Math.PI * 2;
      const res = tryShot(balls, cx, cz, Math.sin(ang), Math.cos(ang), 3.2, 0, 0);
      yield;
      if (ok(res, targets, avoid)) return done(Math.sin(ang), Math.cos(ang), 3.2, 'kick', res.first);
    }
  }
  if (near.length) {
    const b = balls[near[0].id];
    return done((b.x - cx) / near[0].d, (b.z - cz) / near[0].d, 2.2, 'hit', near[0].id);
  }
  return done(0, -1, 2, 'hit');
}
