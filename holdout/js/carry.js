import * as THREE from 'three';
import { compile } from '../../engine/js/batch.js';
import { ITEMS, WEAPONS, THROWN, isNote, modelOf } from './items.js';
import { FOOD } from './needs.js';
import { GRADES } from './guns.js';
import { isWear } from './wear.js';
import { NOISE } from './stealth.js';
import { PULL, aimAt, flick, launch, arcAt, pickArc, overShoulder, holdOf } from './pull.js';

// Вещи в руках (шлем). Вещь берут рукой — вплотную или издали — и только в руку: в сумку её кладут сами,
// отпустив руку за плечом (оружие — на своё место). Сама в сумку вещь не уходит никогда. Пока сжат хват, вещь в
// руке: её можно поднести ко рту, бросить, убрать за плечо или просто уронить.
//
// Издали: рука показывает на вещь — та обводится рамкой, от руки к ней тянется пунктир (конус широкий: точно
// целиться не нужно, берётся ближайшая к лучу, которую видит рука или глаза). Хват цепляет её; рывок руки на
// себя или вверх — и вещь летит к руке (ближе метра и после трети секунды удержания — и без рывка). Отпустил
// хват раньше — зацеп снят, вещь осталась на месте. Долетев до сжатой руки, вещь ложится в неё сама; разжал руку
// в полёте — вещь падает у руки, её можно поймать хватом. Рука с оружием вещи издали не тянет (числа — PULL в
// pull.js).
//
// Полёт — не бросок: вещь ведут по дуге, выбранной так, чтобы не задеть стол, полку и стенку ящика (pickArc), и
// стены её в это время не останавливают. Цель дуги — рука, где бы та ни оказалась, или сумка за плечом.
// Брошенная и уроненная вещь — обычная: падает, бьётся о стены и ложится только на свободное место (rest).

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
const _e = new Float64Array(16), _pt = { x: 0, y: 0, z: 0 };
const IDENT = new THREE.Matrix4().elements;
const models = new Map(), holds = new Map(), boxes = new Map();
const modelC = (id) => { let m = models.get(id); if (!m) models.set(id, m = compile(modelOf(id))); return m; };
const holdC = (id) => { let h = boxes.get(id); if (!h) boxes.set(id, h = holdOf(modelOf(id))); return h; };

// Где вещь id относительно кисти (ps: +1 левая, −1 правая): середина — в кулаке у ладони, длинная ось — вдоль
// кулака. Оси кисти: пальцы вперёд (−Z), большой палец вверх (+Y), ладонь — к ps · X.
export function holdMatrix(id, ps) {
  const key = id + ps;
  let m = holds.get(key);
  if (m) return m;
  const h = holdC(id);
  m = new THREE.Matrix4().makeTranslation(ps * (0.02 + Math.min(0.05, h.thick / 2)), 0, h.fist ? -0.02 : -0.035);
  if (h.axis === 0) m.multiply(_m.makeRotationZ(Math.PI / 2)); else if (h.axis === 2) m.multiply(_m.makeRotationX(-Math.PI / 2));
  m.multiply(_m.makeTranslation(-h.c[0], -h.c[1], -h.c[2]));
  holds.set(key, m);
  return m;
}
export const holdFist = (id) => holdC(id).fist;

export class Carry {
  constructor(game) {
    this.g = game;
    this.fly = [];                    // вещи в полёте: { id, n, x, y, z, vx, vy, vz, t, thrown, spin, lead — ведут ли её и куда }
    this.h = [0, 1].map(() => ({ item: null, itemT: -9, lock: null, lockT: 0, target: null, vel: new THREE.Vector3(), sqT: -9, mouth: 0, scan: 0 }));
  }

  // Рука занята другим (ручка, край, меню): ни рамки, ни зацепа.
  clear(i) { const st = this.h[i]; st.lock = st.target = null; }

  held(i) { return this.h[i].item; }

  // Под лучом руки: ближайшая к лучу видимая вещь, до которой нет стены — от руки или от глаз (eye): вещь на
  // столе видна глазам, даже когда рука ниже столешницы. cur — уже подсвеченная: ей послабление. Место или null.
  find(o, d, eye = null, cur = null) {
    const city = this.g.city, list = this._list || (this._list = []);
    list.length = 0;
    for (const ch of city.chunks.values()) for (const S of ch.spots) {
      if (!city.visible(S)) continue;
      const p = city.spotPos(S, _v), r = aimAt(o.x, o.y, o.z, d.x, d.y, d.z, p.x, p.y + 0.03, p.z, PULL, S === cur ? PULL.keep : 1);
      if (r) { list.push({ S, score: S === cur ? r.score * 0.6 : r.score }); continue; }
      // у самой руки вещь берётся, куда бы рука ни смотрела (рука в ящике, над полкой)
      const l = Math.hypot(p.x - o.x, p.y + 0.03 - o.y, p.z - o.z);
      if (l < PULL.hand * (S === cur ? PULL.keep : 1)) list.push({ S, score: (0.6 + l) * (S === cur ? 0.6 : 1) });
    }
    list.sort((a, b) => a.score - b.score);
    for (let i = 0; i < list.length && i < 8; i++) { const S = list[i].S; if (this.sees(o, S) || (eye && this.sees(eye, S))) return S; }
    return null;
  }

  // Нет ли стены между точкой o и вещью. Вещь на столе закрыта его краем, вещь в ящике лежит в коробке мебели —
  // им запас (slack). Вещь внутри мебели (шкаф с открытой дверцей, ванна) закрыта самой этой мебелью со всех
  // сторон: её коробка — не преграда.
  sees(o, S) {
    const s = this.g.city.solids, p = this.g.city.spotPos(S, _v), px = p.x, py = p.y + 0.03, pz = p.z;
    const x = px - o.x, y = py - o.y, z = pz - o.z, l = Math.hypot(x, y, z);
    if (l < 1e-3) return true;
    const hit = s.ray(o.x, o.y, o.z, x / l, y / l, z / l, l);
    if (hit >= l - this.slack(S)) return true;
    const hx = o.x + x / l * hit, hy = o.y + y / l * hit, hz = o.z + z / l * hit;
    for (const b of this.around(px, py, pz)) if (hx > b.x0 - 0.02 && hx < b.x1 + 0.02 && hy > b.y0 - 0.02 && hy < b.y1 + 0.02 && hz > b.z0 - 0.02 && hz < b.z1 + 0.02) return true;
    return false;
  }

  // Коробки, внутри которых лежит точка: мебель вокруг вещи.
  around(x, y, z) {
    const out = this._box || (this._box = []);
    out.length = 0;
    for (const b of this.g.city.solids.near(x - 0.01, x + 0.01, z - 0.01, z + 0.01)) if (b.on && !b.ramp && x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && z > b.z0 && z < b.z1) out.push(b);
    return out;
  }

  slack(S) { return S.part >= 0 ? 0.7 : 0.25; }

  // Взять место в руку i целиком.
  take(i, S, ctrl) {
    const g = this.g, st = this.h[i];
    st.item = { id: S.item, n: S.n, g: g.gunOf(S) }; st.itemT = st.sqT; g.hv[i].hold = { item: true };
    g.city.take(S);
    st.lock = st.target = null;
    g.sfx.grab();
    if (ctrl) g.app.pulse(ctrl, 0.45, 25);
    g.dirty = true;
  }

  // Летящая вещь у ладони — в руку. true — поймал.
  tryCatch(i, h, ctrl, dt) {
    const g = this.g, st = this.h[i];
    for (let k = this.fly.length - 1; k >= 0; k--) {
      const f = this.fly[k], sp = Math.hypot(f.vx, f.vy, f.vz);
      if (f.real || Math.hypot(f.x - h.pos.x, f.y - h.pos.y, f.z - h.pos.z) > PULL.catchR + sp * dt) continue;
      this.fly.splice(k, 1);
      st.item = { id: f.id, n: f.n, g: f.g }; st.itemT = st.sqT; h.hold = { item: true }; st.lock = st.target = null;
      g.sfx.catch(); g.app.pulse(ctrl, 0.9, 45);
      return true;
    }
    return false;
  }

  label(it) { return this.g.labelOf(it.id, it.n, it.g); }

  // Рука i в этом кадре. h — запись руки из игры (pos, sq, sqDown, dx…), ctrl — контроллер, can — рука может
  // показывать на вещи (не держит ручку, край, магазин), full — в ней оружие: вещь издали уйдёт только в сумку.
  // near — у руки есть ручка или вещь вплотную (тогда издали не тянем). Возвращает подпись для табло или ''.
  update(i, h, ctrl, dt, can, near, head, yaw, full = false) {
    const g = this.g, st = this.h[i], app = g.app;
    // скорость руки в мире: движение рукояти в осях площадки, повёрнутое вместе с ней
    if (dt > 0) {
      const ry = app.rig.rotation.y, c = Math.cos(ry), s = Math.sin(ry);
      _v.set((h.dx * c + h.dz * s) / dt, h.dy / dt, (-h.dx * s + h.dz * c) / dt);
      st.vel.lerp(_v, 0.45);
    }
    if (h.sqDown) st.sqT = g.time;
    const it = st.item;
    if (it) {
      if (h.sq) st.soft = 0;
      else if (st.soft && g.time < st.soft) return `${this.label(it)} — squeeze to hold it`;
      if (h.sq) {
        // еду и воду можно поднести ко рту
        if (FOOD[it.id]) {
          app.camera.getWorldDirection(_d);
          _a.copy(head).addScaledVector(_d, 0.07); _a.y -= 0.09;
          if (h.pos.distanceTo(_a) < 0.14) { if ((st.mouth += dt) > 0.35) { st.mouth = -0.5; if (g.consume(it.id)) { if (--it.n <= 0) { st.item = null; h.hold = null; } app.pulse(ctrl, 0.5, 60); } } } else st.mouth = Math.max(0, st.mouth);
        }
        const back = overShoulder(h.pos.x, h.pos.y, h.pos.z, head.x, head.y, head.z, yaw);
        if (back && !st.back) app.pulse(ctrl, 0.25, 15);
        st.back = back;
        return st.item ? `${this.label(it)} — ${back ? 'let go to put it in the bag' : FOOD[it.id] ? 'behind your shoulder to keep, to your mouth to eat' : 'let go behind your shoulder to keep'}` : '';
      }
      this.letGo(i, h, ctrl, head, yaw);
      return '';
    }
    if (!can) { st.lock = st.target = null; return ''; }
    // перехватить летящую вещь: хват нажат только что, и она у ладони
    if (!full && h.sq && g.time - st.sqT < PULL.buffer && this.tryCatch(i, h, ctrl, dt)) return this.label(st.item);
    if (near || full) { st.lock = st.target = null; return ''; }
    const city = g.city;
    // зацеплена: отпустили — в сумку; держат — в руку (сразу, если близко или рванули, иначе через треть секунды)
    if (st.lock) {
      const S = st.lock;
      if (S.ch.spots.indexOf(S) < 0 || !city.visible(S)) { st.lock = null; return ''; }
      if (!h.sq) { st.lock = null; return ''; }      // отпустил, не потянув: вещь осталась на месте
      const p = city.spotPos(S, _v);
      _a.set(p.x - h.pos.x, p.y + 0.03 - h.pos.y, p.z - h.pos.z);
      const l = _a.length() || 1, sp = flick(st.vel.x, st.vel.y, st.vel.z, _a.x / l, _a.y / l, _a.z / l);
      if (sp > 0 || l < PULL.reach || g.time - st.lockT > PULL.auto) { this.send(S, i, i, sp, ctrl); return ''; }
      return g.labelS(S);
    }
    // что под лучом руки (ищем не каждый кадр)
    if (--st.scan <= 0) {
      st.scan = 3;
      _d.set(0, 0, -1).applyQuaternion(ctrl.getWorldQuaternion(_q));
      const S = this.find(_a.copy(h.pos), _d, head, st.target);
      if (S !== st.target) { st.target = S; if (S) app.pulse(ctrl, 0.12, 8); }
    }
    const S = st.target;
    if (!S) return '';
    if (S.ch.spots.indexOf(S) < 0) { st.target = null; return ''; }
    // хват, нажатый за мгновение до рамки, — тоже в счёт
    if (h.sq && g.time - st.sqT < PULL.buffer) {
      st.lock = S; st.lockT = st.sqT; st.vel.set(0, 0, 0); app.pulse(ctrl, 0.4, 20); g.sfx.click();
      return g.labelS(S);
    }
    return `${g.labelS(S)} — grip and pull it to your hand`;
  }

  // Куда летит вещь, которую тянут в сумку: за плечо игрока.
  bagPoint(out) {
    const g = this.g, yaw = g.yaw();
    g.app.camera.getWorldPosition(out);
    out.x += Math.sin(yaw) * 0.1; out.y -= 0.26; out.z += Math.cos(yaw) * 0.1;
    return out;
  }

  // Вещь S полетела: to — рука, в которую она ляжет, или −1 — в сумку. sp — сила рывка (0 — без него).
  send(S, i, to, sp, ctrl) {
    const g = this.g, city = g.city, st = this.h[i], s = city.solids, p = city.spotPos(S, _v);
    const sx = p.x, sy = p.y + 0.03, sz = p.z;
    if (to >= 0) _a.copy(g.hv[to].pos).setY(g.hv[to].pos.y + 0.04); else this.bagPoint(_a);
    const hx = _a.x, hy = _a.y, hz = _a.z, L = launch(sx, sy, sz, hx, hy, hz, sp);
    // вещь внутри мебели вылетает в открытую сторону — прямо к руке; её мебель дуге не преграда
    const own = this.around(sx, sy, sz).slice(), inOwn = (x, y, z) => own.some((b) => x > b.x0 - 0.02 && x < b.x1 + 0.02 && y > b.y0 - 0.02 && y < b.y1 + 0.02 && z > b.z0 - 0.02 && z < b.z1 + 0.02);
    const arc = pickArc((x, y, z, dx, dy, dz, len) => (inOwn(x, y, z) ? len : s.ray(x, y, z, dx, dy, dz, len)), sx, sy, sz, hx, hy, hz, L.T, this.slack(S), PULL, own.length || S.part >= 0 ? PULL.flat : PULL.lifts);
    this.fly.push({ id: S.item, n: S.n, g: g.gunOf(S), x: sx, y: sy, z: sz, vx: L.vx, vy: L.vy, vz: L.vz, t: 0, thrown: false, spin: Math.random() * 6,
      lead: { i: to, sx, sy, sz, hx, hy, hz, T: L.T, g: arc.g } });
    city.take(S);
    st.lock = st.target = null;
    g.sfx.pull(); if (ctrl) g.app.pulse(ctrl, 0.7, 35);
    g.dirty = true;
  }

  // Вещь — в сумку (оружие — на своё место). Возвращает, сколько штук не поместилось.
  stow(it, ctrl = null) {
    const g = this.g;
    let left = it.n;
    if (WEAPONS[it.id]) {
      const slot = g.arms.give(it.id, it.g || null);
      if (slot >= 0) { left = 0; g.gotWeapon(it.id, slot, it.g); }
      else if (g.bag.putWeapon(it.id, it.g || null) >= 0) { left = 0; g.hud.toast(`${ITEMS[it.id].name} — in the bag (weapon places are full)`, 3); }      // места заняты — в рюкзак
      else g.hud.toast('No free weapon place and no room in the bag', 4);
    } else if (isWear(it.id)) {
      // надеваемое — своей клеткой, с грейдом и износом (как на экране, game.js)
      if (g.bag.putWeapon(it.id, it.g || { q: 0, wear: 0 }) >= 0) { left--; g.bag.seen.add(it.id); g.hud.toast(`${it.g && it.g.q ? `${GRADES[it.g.q].name} ` : ''}${ITEMS[it.id].name} — in the bag (GEAR: put it on)`, 3); }
      else g.hud.toast('The bag is full');
    } else {
      const got = g.bag.add(it.id, it.n);
      left -= got;
      if (isNote(it.id)) { if (got) g.gotNote(it.id); else g.hud.toast('You already have this', 3); left = 0; }
      else if (got) g.hud.toast(`+${got} ${ITEMS[it.id].name}${left ? ' — the rest does not fit' : ''}`);
      else g.hud.toast('The bag is full');
    }
    if (left < it.n) { if (isNote(it.id)) g.sfx.key(); else g.sfx.stow(); if (ctrl) g.app.pulse(ctrl, 0.6, 40); } else g.sfx.full();
    g.dirty = true;
    return left;
  }

  // Рука разжалась: за плечом — в сумку; иначе вещь падает или летит.
  letGo(i, h, ctrl, head, yaw) {
    const g = this.g, st = this.h[i], it = st.item;
    st.item = null; st.back = false; h.hold = null;
    if (!it) return;
    const v = st.vel, sp = v.length();
    if (head && overShoulder(h.pos.x, h.pos.y, h.pos.z, head.x, head.y, head.z, yaw)) {
      const left = this.stow(it, ctrl);
      if (left <= 0) return;
      it.n = left;
    }
    // уронил или бросил: со скоростью руки
    const thrown = sp > PULL.throwV, k = thrown ? Math.min(1.5, 14 / sp) : 1;
    this.fly.push({ id: it.id, n: it.n, g: it.g, x: h.pos.x, y: h.pos.y, z: h.pos.z, vx: v.x * k, vy: v.y * k + (thrown ? 0.6 : 0), vz: v.z * k, t: 0, thrown, spin: Math.random() * 6, real: true });
    if (thrown) g.sfx.whoosh();
  }

  // Всё из рук — на пол (гибель, выход из шлема).
  dropAll() {
    const g = this.g, b = g.body;
    for (const st of this.h) { if (st.item) g.city.drop(st.item.id, st.item.n, b.x, g.city.solids.ground(b.x, b.y + 0.3, b.z, 0.1), b.z, false, st.item.g); st.item = st.lock = st.target = null; }
    for (const h of g.hv) if (h.hold && h.hold.item) h.hold = null;
  }

  // Где вещи лечь: точка (x, y, z), куда она прилетела по (dx, dy, dz). Отступаем назад по пути, пока место не
  // окажется свободным; если свободного нет (прилетела изнутри мебели) — к ногам игрока. Возвращает в out.
  rest(x, y, z, dx, dy, dz, out) {
    const s = this.g.city.solids, b = this.g.body;
    for (const back of [0.12, 0.3, 0.55, 0.9]) {
      const px = x - dx * back, py = y - dy * back, pz = z - dz * back, gy = s.ground(px, py + 0.1, pz, 0.08);
      if (!s.solidAt(px, gy + 0.05, pz) && !s.solidAt(px, py + 0.02, pz)) return out.set(px, gy, pz);
    }
    return out.set(b.x, s.ground(b.x, b.y + 0.3, b.z, 0.1), b.z);
  }

  // Полёт вещей. К руке и в сумку вещь ведут по выбранной дуге, стены её не держат; брошенная и уроненная
  // летит сама: тяжесть, стены, пол.
  step(dt) {
    const g = this.g, s = g.city.solids;
    for (let i = this.fly.length - 1; i >= 0; i--) {
      const f = this.fly[i], L = f.lead;
      f.t += dt;
      if (L) {
        // рука занялась другим — дальше вещь летит сама, со своей скоростью, и падает у руки. Разжатый хват полёт
        // не прерывает: после рывка руку обычно раскрывают, чтобы поймать
        if (L.i >= 0) { const hd = g.hv[L.i]; if (!hd.ctrl || (hd.hold && !hd.hold.item) || this.h[L.i].item) L.i = -1; }
        if (L.i < 0) {
          const u = Math.min(1, f.t / L.T), du = Math.min(1, (f.t + 0.02) / L.T);
          arcAt(L.sx, L.sy, L.sz, L.hx, L.hy, L.hz, L.T, L.g, u, _pt); const x0 = _pt.x, y0 = _pt.y, z0 = _pt.z;
          arcAt(L.sx, L.sy, L.sz, L.hx, L.hy, L.hz, L.T, L.g, du, _pt);
          const k = du > u ? 1 / 0.02 : 0;
          f.x = x0; f.y = y0; f.z = z0; f.vx = (_pt.x - x0) * k * 0.6; f.vy = (_pt.y - y0) * k * 0.6; f.vz = (_pt.z - z0) * k * 0.6;
          f.lead = null; f.thrown = false;
          continue;
        }
        _a.copy(g.hv[L.i].pos).setY(g.hv[L.i].pos.y + 0.04);
        const k = Math.min(1, dt * PULL.follow);
        L.hx += (_a.x - L.hx) * k; L.hy += (_a.y - L.hy) * k; L.hz += (_a.z - L.hz) * k;
        arcAt(L.sx, L.sy, L.sz, L.hx, L.hy, L.hz, L.T, L.g, Math.min(1, f.t / L.T), _pt);
        f.x = _pt.x; f.y = _pt.y; f.z = _pt.z;
        if (f.t < L.T) continue;
        // долетела — в руку; раскрытой руке даётся полсекунды сжать хват, иначе вещь выпадет у ладони
        this.fly.splice(i, 1);
        const hd = g.hv[L.i], st = this.h[L.i];
        st.item = { id: f.id, n: f.n, g: f.g }; st.itemT = st.sqT; hd.hold = { item: true }; st.lock = st.target = null;
        st.soft = hd.sq ? 0 : g.time + PULL.open;
        g.sfx.catch(); g.app.pulse(hd.ctrl, 0.9, 45);
        continue;
      }
      f.vy -= 9.8 * dt;
      const sp = Math.hypot(f.vx, f.vy, f.vz) || 1e-6, st = sp * dt, dx = f.vx / sp, dy = f.vy / sp, dz = f.vz / sp;
      const wall = s.ray(f.x, f.y, f.z, dx, dy, dz, st + 0.03);      // луч возвращает свой предел, если ничего не задел
      const hit = f.thrown ? g.robots.hitRay(f.x, f.y, f.z, dx, dy, dz, Math.min(st, wall)) : null;
      if (hit || wall < st + 0.03 - 1e-6 || f.t > 6) {
        const t = hit ? hit.t : Math.min(wall, st), x = f.x + dx * t, y = f.y + dy * t, z = f.z + dz * t, T = THROWN[f.id];
        _a.set(x, y, z);
        if (hit) { g.robots.damage(hit.r, T ? T.dmg : 2, { pen: 0, mod: hit.mod, x: g.body.x, z: g.body.z }); g.fx.burst(_a, 0xffc050, 6, 2.5, 0.4); g.sfx.clang(0.6); }
        if (f.thrown && T && T.breaks) { g.fx.burst(_a, 0xa9d4dc, 12, 3, 0.5); g.debris.chips(x, y + 0.03, z, 8, 0xa9d4dc, 0.07, 2.4, g.light(x, y, z)); g.sfx.smash(); g.noise(x, y, z, T.noise, 'impact'); if (T.blast) g.blast(x, y, z, T.blast[0], T.blast[1]); }
        else {
          this.rest(x, y, z, dx, dy, dz, _d);
          g.city.drop(f.id, f.n, _d.x, _d.y, _d.z, false, f.g);
          if (f.thrown) { g.sfx.clank(); g.noise(x, y, z, T ? T.noise : NOISE.drop * 2, 'impact'); } else { g.sfx.drop(); g.noise(x, y, z, NOISE.drop, 'drop'); }
        }
        this.fly.splice(i, 1);
        continue;
      }
      f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
    }
  }

  // Рамка вокруг вещи: рёбра её габарита. k — яркость.
  frame(glow, e, id, k) {
    const h = holdC(id), c = h.c, d = h.d, p = 0.012, w = 0.006;
    const sx = d[0] + p * 2, sy = d[1] + p * 2, sz = d[2] + p * 2, r = 1 * k, gr = 0.62 * k, b = 0.18 * k;
    for (const a of [-1, 1]) for (const q of [-1, 1]) {
      glow.put(e, c[0], c[1] + a * sy / 2, c[2] + q * sz / 2, sx, w, w, r, gr, b);
      glow.put(e, c[0] + a * sx / 2, c[1], c[2] + q * sz / 2, w, sy, w, r, gr, b);
      glow.put(e, c[0] + a * sx / 2, c[1] + q * sy / 2, c[2], w, w, sz, r, gr, b);
    }
  }

  // grips — матрицы кистей [левая, правая] или null для руки, которой нет.
  draw(lit, glow, light, grips, time) {
    const g = this.g, city = g.city;
    for (const f of this.fly) {
      const k = light(f.x, f.y, f.z), a = f.spin + f.t * (f.thrown ? 11 : 7);
      _m.makeRotationY(a).multiply(_m2.makeRotationX(a * 0.7)); _m.setPosition(f.x, f.y, f.z);
      const h = holdC(f.id);
      _m.multiply(_m2.makeTranslation(-h.c[0], -h.c[1], -h.c[2]));
      lit.boxes(_m.elements, modelC(f.id), k);
      if (f.lead) this.frame(glow, _m.elements, f.id, 0.5 + 0.3 * Math.sin(time * 18));
    }
    for (let i = 0; i < 2; i++) {
      const st = this.h[i], M = grips[i];
      if (!M) continue;
      if (st.item) {
        _m.copy(M).multiply(holdMatrix(st.item.id, i ? -1 : 1));
        _a.setFromMatrixPosition(_m);
        lit.boxes(_m.elements, modelC(st.item.id), light(_a.x, _a.y, _a.z));
        continue;
      }
      // рамка — у вещи под лучом и у вещи вплотную к руке
      const nr = g.hv[i].near, S = st.lock || st.target || (nr && nr.item && !g.hv[i].sq && !g.hv[i].hold ? nr : null);
      if (!S || S.ch.spots.indexOf(S) < 0 || !city.visible(S)) continue;
      const e = city.spotMatrix(S).elements;
      _e.set(e);
      this.frame(glow, _e, S.item, st.lock ? 1.5 : 0.75 + 0.2 * Math.sin(time * 6));
      if (S !== st.lock && S !== st.target) continue;
      // пунктир от руки к вещи, с провисом: видно, какая рука на неё показывает (зацеплена — ярче)
      _a.setFromMatrixPosition(M);
      const x1 = _e[12], y1 = _e[13] + 0.03, z1 = _e[14], n = 7, w = st.lock ? 0.014 : 0.008, lum = st.lock ? 1.2 : 0.55;
      for (let k = 1; k < n; k++) { const t = (k + (time * 2) % 1) / n, sag = Math.sin(t * Math.PI) * 0.12; glow.put(IDENT, _a.x + (x1 - _a.x) * t, _a.y + (y1 - _a.y) * t + sag, _a.z + (z1 - _a.z) * t, w, w, w, 1, 0.62, 0.18, lum); }
    }
  }
}
