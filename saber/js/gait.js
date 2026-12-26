// Походка. Ноги человека не «машут» в такт счётчику: у каждой стопы есть место на земле. Пока стопа стоит, она
// не двигается (тело идёт над ней); когда приходит её черёд, она переносится туда, где понадобится к концу
// шага. Отсюда и шаг вбок, и шаг назад, и переступание при повороте на месте — без отдельной анимации.
//
// Ритм задаёт пройденный путь: полный цикл (два шага) — C(v) метров, стопа стоит долю цикла duty (при беге
// меньше половины — появляется полёт). Стоя на месте, человек переступает, только если стопа оказалась далеко
// от своего места под телом.
//
// Здесь же прыжок в сторону (солдат уходит от заряда): присед, толчок дальней ногой, полёт боком, приземление
// на ближнюю ногу с глубоким приседом — и падение на колени (обезоруженный враг сдаётся).
//
// Модуль не знает ни о костях, ни о three.js: он ведёт стопы и таз, а кости по ним расставляет people.js.

export const ANKLE = 0.08;        // высота щиколотки стоящей стопы
const HIP_X = 0.095, HIP_DROP = 0.09, PELVIS_Y = 0.99, LEG = 0.8;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const frac = (v) => v - Math.floor(v);
const ease = (u) => u * u * (3 - 2 * u);
const _h = [0, 0], _o = [0, 0];

// stance: { w — на сколько стопы шире бёдер, f — левая впереди на столько (правая — позади), crouch — присед }.
export function initGait(p, stance) {
  const mk = () => ({ x: 0, y: ANKLE, z: 0, yaw: p.yaw, pitch: 0, plant: true, u: 0, sx: 0, sz: 0, syaw: 0, lift: 0.05 });
  const g = p.g = {
    feet: [mk(), mk()], ph: 0, moving: false, stance,
    lx: p.x, lz: p.z, mvx: 0, mvz: 0, sp: 0, ax: 0, az: 0,
    px: 0, py: -stance.crouch, pz: 0, pyaw: 0,      // таз относительно (p.x, PELVIS_Y, p.z) и p.yaw
    leanF: 0, leanS: 0, twist: 0, arm: 0, run: 0, amt: 0, spread: 0,
    leap: null, kneel: 0,
  };
  for (let i = 0; i < 2; i++) { home(p, i, _h); g.feet[i].x = _h[0]; g.feet[i].z = _h[1]; }
  return g;
}

// Место стопы i (0 — левая) под телом.
function home(p, i, out) {
  const g = p.g, st = g.stance, side = i ? 1 : -1, rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw), fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
  const w = (HIP_X + st.w * (1 - 0.6 * g.run)) * side, f = st.f * -side * (1 - g.run);
  out[0] = p.x + rx * w + fx * f; out[1] = p.z + rz * w + fz * f;
  return out;
}

function lift(f) { f.plant = false; f.u = 0; f.sx = f.x; f.sz = f.z; f.syaw = f.yaw; }

function turnTo(a, b, k) {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return a + d * k;
}

// Шаг походки. Человек уже передвинут (p.x, p.z, p.yaw) — отсюда и берётся его настоящая скорость.
export function stepGait(p, dt) {
  const g = p.g, feet = g.feet, st = g.stance;
  if (dt < 1e-5) return;
  const k = Math.min(1, dt * 14), ovx = g.mvx, ovz = g.mvz;
  g.mvx += ((p.x - g.lx) / dt - g.mvx) * k; g.mvz += ((p.z - g.lz) / dt - g.mvz) * k;
  g.lx = p.x; g.lz = p.z;
  const ka = Math.min(1, dt * 8);
  g.ax += ((g.mvx - ovx) / dt - g.ax) * ka; g.az += ((g.mvz - ovz) / dt - g.az) * ka;
  const v = g.sp = Math.hypot(g.mvx, g.mvz), dx = v > 1e-3 ? g.mvx / v : 0, dz = v > 1e-3 ? g.mvz / v : 0;
  const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw), fx = rz, fz = -rx;      // вправо и вперёд
  g.run += (clamp((v - 2.2) / 1.6, 0, 1) - g.run) * Math.min(1, dt * 6);
  g.amt += (Math.min(1, v / 1.2) - g.amt) * Math.min(1, dt * 8);
  if (g.leap) { leapStep(p, dt, rx, rz); return; }

  const C = 0.45 + 0.6 * v - 0.02 * v * v, duty = clamp(0.72 / C, 0.22, 0.62), moving = v > 0.35 && g.kneel <= 0;
  if (moving && !g.moving) {
    // первой идёт та стопа, что сильнее отстала по ходу
    let b0 = 0, b1 = 0;
    home(p, 0, _h); b0 = (_h[0] - feet[0].x) * dx + (_h[1] - feet[0].z) * dz;
    home(p, 1, _h); b1 = (_h[0] - feet[1].x) * dx + (_h[1] - feet[1].z) * dz;
    g.ph = frac(duty - (b1 > b0 ? 0.5 : 0) + 1);
  }
  g.moving = moving;
  if (moving) g.ph = frac(g.ph + (v * dt) / C);
  const rate = moving ? Math.max(2.2, v / (C * (1 - duty))) : 4.2;
  for (let i = 0; i < 2; i++) {
    const f = feet[i], o = feet[1 - i], phi = frac(g.ph + i * 0.5);
    home(p, i, _h);
    if (f.plant && g.kneel <= 0) {
      const err = Math.hypot(f.x - _h[0], f.z - _h[1]);
      if (moving) {
        if ((phi >= duty && phi < duty + (1 - duty) * 0.5) || (err > 0.62 && (o.plant || g.run > 0.5))) lift(f);
      } else if (o.plant) {
        // на месте: переступает та, что дальше от своего места (и та, что смотрит не туда)
        const eo = Math.hypot(o.x - home(p, 1 - i, _o)[0], o.z - _o[1]);
        let dy = Math.abs(turnTo(0, p.yaw - f.yaw, 1));
        if ((err > 0.13 || dy > 0.6) && err + dy * 0.2 >= eo) lift(f);
        home(p, i, _h);
      }
    }
    if (!f.plant) {
      f.u += dt * rate;
      const u = Math.min(1, f.u), rest = (1 - u) / rate;
      const lead = moving ? duty * C * 0.5 : 0;
      const tx = _h[0] + dx * lead + g.mvx * rest, tz = _h[1] + dz * lead + g.mvz * rest, s = ease(u);
      f.x = f.sx + (tx - f.sx) * s; f.z = f.sz + (tz - f.sz) * s;
      const hi = moving ? Math.min(0.36, 0.045 + 0.068 * v) : 0.05;
      f.y = ANKLE + hi * Math.sin(Math.PI * u ** (1 - 0.25 * g.run));
      // носок: в начале переноса вниз (пятка уже оторвалась), перед постановкой — на себя
      f.pitch = -(0.22 + 0.16 * Math.min(4, v)) * Math.sin(Math.PI * u) * (1 - u) * 2 + 0.22 * Math.min(1, v / 2) * ease(clamp((u - 0.6) / 0.4, 0, 1));
      f.yaw = turnTo(f.syaw, p.yaw, s);
      if (f.u >= 1) { f.plant = true; f.y = ANKLE; f.pitch = 0; f.yaw = p.yaw; }
    } else if (f.pitch !== 0 && g.kneel <= 0) f.pitch *= Math.max(0, 1 - dt * 14);
  }

  // таз: присед стойки, ниже на бегу; покачивание в такт (при ходьбе ниже всего в момент постановки стопы,
  // при беге — посреди опоры); не выше, чем дотянутся стоящие ноги
  const walk = g.amt * (1 - g.run), sh = g.ph - (duty / 2) * g.run;
  let py = -st.crouch * (1 - 0.5 * g.run) - 0.05 * g.run - (0.014 * walk + 0.034 * g.run * g.amt) * Math.cos(2 * TAU * sh);
  if (g.kneel > 0) py = -st.crouch - (0.45 - st.crouch) * ease(g.kneel);
  for (let i = 0; i < 2; i++) {
    const f = feet[i];
    if (!f.plant) continue;
    const side = i ? 1 : -1, hd = Math.hypot(f.x - (p.x + rx * side * HIP_X), f.z - (p.z + rz * side * HIP_X));
    const top = f.y + Math.sqrt(Math.max(0.09, LEG * LEG - hd * hd)) + HIP_DROP - PELVIS_Y;
    if (top < py) py = Math.max(top, py - 0.12);
  }
  g.py += (py - g.py) * Math.min(1, dt * 18);
  // таз подаётся к опорной ноге и поворачивается за шагающей; грудь — навстречу, руки — в противоход ногам
  const c1 = Math.cos(TAU * g.ph), sway = -0.022 * walk * Math.cos(TAU * (g.ph - duty / 2));
  g.px += (rx * sway - g.px) * Math.min(1, dt * 10); g.pz += (rz * sway - g.pz) * Math.min(1, dt * 10);
  // куда идёт относительно того, куда смотрит: вперёд — таз качается вокруг вертикали, вбок — почти нет
  const along = v > 0.1 ? (g.mvx * fx + g.mvz * fz) / v : 0;
  g.pyaw = -(0.07 + 0.07 * g.run) * g.amt * c1 * along;
  g.twist = (0.16 + 0.2 * g.run) * g.amt * c1 * along;
  g.arm = -g.amt * c1 * along;
  // наклон: по ходу и в сторону ускорения
  const vf = g.mvx * fx + g.mvz * fz, vs = g.mvx * rx + g.mvz * rz, af = g.ax * fx + g.az * fz, as = g.ax * rx + g.az * rz;
  const lf = clamp(-0.034 * vf - 0.012 * af, -0.3, 0.2), ls = clamp(-0.03 * vs - 0.01 * as, -0.22, 0.22), kl = Math.min(1, dt * 7);
  g.leanF += (lf - g.leanF) * kl; g.leanS += (ls - g.leanS) * kl;
}

// ------------------------------------------------------------------ прыжок в сторону

const TC = 0.13, TA = 0.36, TL = 0.3;
export const LEAP_T = TC + TA + TL;

// Прыжок на dist метров в сторону (dx, dz).
export function startLeap(p, dx, dz, dist) {
  const g = p.g, rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
  for (const f of g.feet) { f.plant = true; f.y = ANKLE; f.pitch = 0; }
  g.leap = { t: 0, dx, dz, dist, done: 0, lead: dx * rx + dz * rz > 0 ? 1 : 0, la: false, tr: false };
  g.moving = false;
}

// Скорость тела в прыжке, м/с: присед — почти на месте, полёт — ровно, приземление — гасится.
export function leapSpeed(p) {
  const L = p.g.leap;
  if (!L) return 0;
  const va = (0.8 * L.dist) / TA, t = L.t;
  if (t < TC) return va * 0.25 * (t / TC) ** 2;
  if (t < TC + TA) return va;
  const u = (t - TC - TA) / TL;
  return va * (1 - u) * (1 - u);
}

function leapStep(p, dt, rx, rz) {
  const g = p.g, L = g.leap, feet = g.feet, st = g.stance, side = L.lead ? 1 : -1;
  L.t += dt;
  L.done += Math.hypot(g.mvx, g.mvz) * dt;
  const t = L.t, rest = Math.max(0, L.dist - L.done);
  const lead = feet[L.lead], trail = feet[1 - L.lead];
  const ua = clamp((t - TC) / TA, 0, 1), ul = clamp((t - TC - TA) / TL, 0, 1);
  // ближняя к прыжку нога выносится в сторону и встречает землю первой
  if (t >= TC * 0.7 && !L.la) { L.la = true; lift(lead); }
  if (!lead.plant) {
    lead.u = clamp((t - TC * 0.7) / (TC * 0.3 + TA * 0.92), 0, 1);
    home(p, L.lead, _h);
    const tx = _h[0] + L.dx * (rest + 0.2), tz = _h[1] + L.dz * (rest + 0.2), s = ease(lead.u);
    lead.x = lead.sx + (tx - lead.sx) * s; lead.z = lead.sz + (tz - lead.sz) * s;
    lead.y = ANKLE + 0.2 * Math.sin(Math.PI * lead.u);
    lead.pitch = -0.4 * Math.sin(Math.PI * lead.u);
    lead.yaw = turnTo(lead.syaw, p.yaw, s);
    if (lead.u >= 1) { lead.plant = true; lead.y = ANKLE; lead.pitch = 0; }
  }
  // дальняя толкается, потом подбирается под тело и встаёт уже после приземления
  const t0 = TC + TA * 0.24, t1 = TC + TA + TL * 0.5;
  if (t >= t0 && !L.tr) { L.tr = true; lift(trail); }
  if (!trail.plant) {
    trail.u = clamp((t - t0) / (t1 - t0), 0, 1);
    home(p, 1 - L.lead, _h);
    const tx = _h[0] + L.dx * rest, tz = _h[1] + L.dz * rest, s = ease(trail.u);
    trail.x = trail.sx + (tx - trail.sx) * s; trail.z = trail.sz + (tz - trail.sz) * s;
    trail.y = ANKLE + 0.3 * Math.sin(Math.PI * trail.u);
    trail.pitch = -0.7 * Math.sin(Math.PI * trail.u);
    trail.yaw = turnTo(trail.syaw, p.yaw, s);
    if (trail.u >= 1) { trail.plant = true; trail.y = ANKLE; trail.pitch = 0; }
  } else if (t < t0 && t > TC * 0.5) trail.pitch = -0.5 * clamp((t - TC * 0.5) / (t0 - TC * 0.5), 0, 1);      // толчок с носка
  // таз: присед, дуга полёта, глубокий присед при приземлении
  const base = -st.crouch;
  let py, roll, spread;
  if (t < TC) { const u = ease(t / TC); py = base - 0.2 * u; roll = 0.16 * u; spread = 0.3 * u; }
  else if (ua < 1) { py = base - 0.2 + 0.1 * ua + 0.3 * 4 * ua * (1 - ua); roll = 0.16 + 0.3 * Math.sin(Math.PI * ua) + 0.06 * ua; spread = 0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, ua * 1.3) * 0.5); }
  else { py = base - 0.1 * (1 - ul) - 0.17 * Math.sin(Math.PI * Math.min(1, ul * 1.25)) * (1 - ul * 0.5); roll = 0.22 * (1 - ease(ul)); spread = 1 - ease(ul); }
  g.py += (py - g.py) * Math.min(1, dt * 30);
  g.leanS = -roll * side;      // наклон в сторону прыжка
  g.leanF += (-0.12 - g.leanF) * Math.min(1, dt * 8);
  g.spread = spread;
  g.px *= Math.max(0, 1 - dt * 10); g.pz *= Math.max(0, 1 - dt * 10);
  g.pyaw = 0; g.twist = 0.25 * roll * side; g.arm = 0;
  if (t >= LEAP_T) { g.leap = null; g.spread = 0; for (const f of feet) if (!f.plant) { f.plant = true; f.y = ANKLE; f.pitch = 0; } }
}

// Опускается на колени (k: 0 → 1): стопы остаются на месте, таз идёт вперёд и вниз — двигать p.x, p.z на
// kneelShift() вперёд должен вызывающий.
export function setKneel(p, k) {
  const g = p.g;
  g.kneel = k;
  const e = ease(k);
  for (const f of g.feet) { if (!f.plant) { f.plant = true; } f.y = ANKLE - 0.03 * e; f.pitch = -2.7 * e; }
}
export const KNEEL_SHIFT = 0.36;
