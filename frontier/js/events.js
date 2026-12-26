import { B, SOLID, UNLOADED, EVENTS, ORES, ORE_ID, SEA, DIRS, veinsOf } from './blocks.js';
import { ITEMS } from './items.js';
import { MOBS, armorIn, levelIn } from './mobs.js';
import { makeInst, magCap, PART_SLOTS } from './quality.js';
import { CYCLE } from './sky.js';

// Редкие события: раз в несколько игровых суток (в среднем раз в неделю) рядом с игроком что-то случается.
//   crash  — падает летательный аппарат: обломки, погибший экипаж, три тайника (оружие, медицина, боеприпасы);
//   drop   — на парашюте спускается грузовой ящик: припасы, через раз — оружие;
//   meteor — метеорит: воронка и комок руды в ней;
//   rogue  — машина-одиночка сильнее обычных: с убитой падает тайник с деталями оружия;
//   storm  — магнитная буря: машины видят вдвое хуже, тревога пояса не растёт.
// Числа — EVENTS в blocks.js. Всё найденное оружие — с запретом на ремонт (nr) и грейда от отличного до
// легендарного, поровну. Место выбирается на нетронутой земле и не ближе EVENTS.clear к постройкам игрока.
//
// Что хранится в сохранении:
//   next  — секунд игры до следующего события;
//   sites — места событий: { id, k — вид, x, y, z — земля в середине, d — куда смотрит, belt, seed, age — секунд,
//           caches: [[x, y, z, вид тайника]], props: [[вид, x, y, z, поворот]] — тела, ore, mob, n };
//   fall  — то, что сейчас падает (после загрузки падает сразу);
//   storm — секунд бури осталось;
//   restore — блоки, которые надо поставить, когда их чанк загрузится.

const TREE = new Set(Object.entries(B).filter(([k]) => /LOG|LEAVES|NEEDLES|CACTUS/.test(k)).map(([, v]) => v));
const LEAF = new Set(Object.entries(B).filter(([k]) => /LEAVES|NEEDLES/.test(k)).map(([, v]) => v));
const AMMO = ['round_lead', 'round_fmj', 'round_ap', 'round_t'];
const GUNS = [['pistol'], ['pistol', 'carbine'], ['carbine', 'smg'], ['smg', 'rifle']];
const NAMES = { crash: 'CRASH SITE', drop: 'CARGO DROP', meteor: 'METEORITE', rogue: 'ROGUE MACHINE' };
const RADIUS = { crash: 6, drop: 2, meteor: 5, rogue: 2 }, SPREAD = { crash: 3, drop: 2, meteor: 4, rogue: 3 };
const FALL = { crash: 6, drop: 16, meteor: 2.6 };
const mmss = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const mulberry = (a) => () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const _e = new Float32Array(16);
// Матрица: место (x, y, z), поворот вокруг вертикали yaw, наклон носа pitch (вниз — отрицательный), крен roll.
function pose(x, y, z, yaw = 0, pitch = 0, roll = 0) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  // локальная ось z — вперёд (по курсу), y — вверх, x — вправо
  const fx = sy * cp, fy = sp, fz = cy * cp;                  // вперёд
  const rx = cy, rz = -sy;                                    // вправо (без крена)
  const ux = -sy * sp, uy = cp, uz = -cy * sp;                // вверх (без крена)
  _e[0] = rx * cr + ux * sr; _e[1] = uy * sr; _e[2] = rz * cr + uz * sr; _e[3] = 0;
  _e[4] = ux * cr - rx * sr; _e[5] = uy * cr; _e[6] = uz * cr - rz * sr; _e[7] = 0;
  _e[8] = fx; _e[9] = fy; _e[10] = fz; _e[11] = 0;
  _e[12] = x; _e[13] = y; _e[14] = z; _e[15] = 1;
  return _e;
}

export class Events {
  constructor(game, save) {
    this.game = game;
    this.next = save?.next > 0 ? +save.next : this.wait();
    this.sites = (save?.sites || []).map((s) => ({ ...s, caches: (s.caches || []).map((c) => [...c]), props: (s.props || []).map((p) => [...p]) }));
    this.fall = save?.fall ? { ...save.fall, t: 1e9 } : null;      // вышли из игры, пока падало, — упадёт сразу
    this.storm = +save?.storm || 0;
    this.restore = [...(save?.restore || [])];
    this.n = +save?.n || 0;
    this.acc = 0; this.puff = 0; this.smoke = 0;
    this.v = null;
  }

  save() { return { next: this.next, sites: this.sites, fall: this.fall, storm: this.storm, restore: this.restore, n: this.n }; }

  // Через сколько секунд игры следующее событие.
  wait() { return (EVENTS.every[0] + Math.random() * (EVENTS.every[1] - EVENTS.every[0])) * CYCLE; }

  set(x, y, z, id) { if (!this.game.world.setBlock(x, y, z, id)) this.restore.push(x, y, z, id); }

  // Во сколько раз хуже видят машины и растёт ли тревога: буря.
  get sightK() { return this.storm > 0 ? EVENTS.storm.sight : 1; }
  get alarmK() { return this.storm > 0 ? 0 : 1; }

  // ------------------------------------------------------------------ где

  // Высота земли в колонке (верхний сплошной блок, не дерево) или −1: колонка не загружена.
  ground(x, z) {
    const w = this.game.world;
    for (let y = w.topSolid(x, z); y > 0; y--) {
      const id = w.getBlock(x, y, z);
      if (id === UNLOADED) return -1;
      if (SOLID[id] && !TREE.has(id)) return y;
    }
    return -1;
  }

  // Годится ли место (x, z) для события вида k: загружено, сухо, достаточно ровно, земля там нетронута, рядом нет
  // ни построек игрока, ни построек машин. Возвращает высоту земли или −1.
  fits(k, x, z) {
    const g = this.game, w = g.world, gen = g.gen, R = RADIUS[k];
    const y = this.ground(x, z);
    if (y < SEA) return -1;
    let lo = y, hi = y;
    for (let i = 0; i < 12; i++) {
      const r = i < 8 ? R : R / 2, a = (i / (i < 8 ? 8 : 4)) * Math.PI * 2, px = Math.round(x + Math.cos(a) * r), pz = Math.round(z + Math.sin(a) * r), h = this.ground(px, pz);
      if (h < SEA || w.getBlock(px, h + 1, pz) === B.WATER) return -1;
      // земля не та, что была от рождения мира: здесь копали или строили
      if (Math.abs(h - gen.column(px, pz).h) > 1) return -1;
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    if (hi - lo > SPREAD[k] || w.getBlock(x, y + 1, z) === B.WATER || Math.abs(y - gen.column(x, z).h) > 1) return -1;
    // постройки игрока: машины, ленты, сундуки, станки, маяк, место высадки
    const C = EVENTS.clear, near = (px, pz) => Math.abs(px - x) < C && Math.abs(pz - z) < C && Math.hypot(px - x, pz - z) < C;
    for (const e of g.factory.ents.values()) if (near(e.x, e.z)) return -1;
    for (const s of g.stations.map.values()) if (near(s.x, s.z)) return -1;
    if (g.beacon && near(g.beacon.x, g.beacon.z)) return -1;
    if (g.spawn && near(g.spawn.x, g.spawn.z)) return -1;
    // постройки машин
    for (const s of gen.works()) if (x > s.x0 - 14 && x < s.x0 + s.w + 14 && z > s.z0 - 14 && z < s.z0 + s.d + 14) return -1;
    for (const s of gen.bunkers()) if (Math.hypot(s.x - x, s.z - z) < 30) return -1;
    for (const s of gen.relays()) if (Math.hypot(s.x - x, s.z - z) < 26) return -1;
    for (const s of gen.towers()) if (Math.hypot(s.x - x, s.z - z) < 26) return -1;
    for (const s of gen.bosses()) if (Math.hypot(s.x - x, s.z - z) < 60) return -1;
    for (const s of this.sites) if (Math.hypot(s.x - x, s.z - z) < 24) return -1;
    // вся площадка, а не только её край: нигде ничего не построено поверх земли и ничего не выкопано
    const A = k === 'crash' ? 11 : R + 1;
    for (let dx = -A; dx <= A; dx++) for (let dz = -A; dz <= A; dz++) {
      const h = this.ground(x + dx, z + dz), nat = gen.column(x + dx, z + dz).h;
      if (h < 0 || h > nat || h < nat - 1) return -1;
    }
    return y;
  }

  // Место для события вида k в кольце вокруг игрока: { x, y, z } или null.
  spot(k) {
    const g = this.game, b = g.body, far = Math.max(30, (g.sky?.far || 70) - 10);
    const r0 = Math.min(EVENTS.ring[0], far * 0.6), r1 = Math.min(EVENTS.ring[1], far);
    // попыток немного: полная проверка площадки стоит до полумиллисекунды, а кадр в шлеме — восемь
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2, r = r0 + Math.random() * (r1 - r0), x = Math.floor(b.x + Math.cos(a) * r), z = Math.floor(b.z + Math.sin(a) * r);
      const y = this.fits(k, x, z);
      if (y >= 0) return { x, y, z };
    }
    return null;
  }

  // ------------------------------------------------------------------ ход времени

  tick(dt) {
    const g = this.game, b = g.body;
    if (g.state !== 'play') return;
    // блоки, чей чанк не был загружен
    if (this.restore.length && (this.acc += dt) >= 0.5) {
      this.acc = 0;
      const r = this.restore, left = [];
      for (let i = 0; i < r.length; i += 4) if (!g.world.setBlock(r[i], r[i + 1], r[i + 2], r[i + 3])) left.push(r[i], r[i + 1], r[i + 2], r[i + 3]);
      this.restore = left;
    }
    this.settle(dt);
    if (this.storm > 0 && (this.storm -= dt) <= 0) {
      this.storm = 0;
      g.hud.msg('The magnetic storm is over: machines see and hear as before', '#c9a8ff', 6);
      g.save();
    }
    if (g.sky) g.sky.storm = Math.max(0, Math.min(1, (g.sky.storm || 0) + (this.storm > 0 ? dt : -dt) * 0.5));      // небо меняется за пару секунд
    if (this.fall) this.fly(dt);
    // места событий стареют; одиночка возвращается на место, если игрок уходил
    for (let i = this.sites.length - 1; i >= 0; i--) {
      const s = this.sites[i];
      s.age += dt;
      if (s.age > (s.mob ? EVENTS.rogue.life : EVENTS.keep) * CYCLE) {
        // одиночка, которую не тронули, уходит
        if (s.mob) {
          const m = g.mobs.list.find((q) => q.rogue === s.id && !q.dead);
          if (!m || !m.aggro) { if (m) m.dead = true; s.mob = null; }
        }
        // место забывается, когда в нём ничего не осталось (нетронутый тайник ждёт сколько угодно) и игрок ушёл
        if (!s.mob && !s.caches.length && Math.hypot(s.x - b.x, s.z - b.z) > 50) { this.sites.splice(i, 1); continue; }
      }
      if (s.k === 'rogue' && s.mob && !g.dead && g.mobs.enabled && Math.hypot(s.x - b.x, s.z - b.z) < 62 && !g.mobs.list.some((m) => m.rogue === s.id && !m.dead)) this.rogueUp(s);
    }
    if (g.dead) return;
    if ((this.next -= dt) > 0) return;
    this.next = this.start() ? this.wait() : 15;      // не вышло (негде, игрок под землёй, идёт бой за завод) — чуть позже
    g.save();
  }

  // Свежие обломки и воронка дымят (дым виден издалека); тело, из-под которого выкопали землю, опускается.
  settle(dt) {
    const g = this.game, w = g.world, b = g.body;
    if ((this.smoke -= dt) > 0) return;
    this.smoke = 0.2;
    this.v ||= { x: 0, y: 0, z: 0 };
    for (const s of this.sites) {
      if (Math.abs(s.x - b.x) > 70 || Math.abs(s.z - b.z) > 70) continue;
      if ((s.k === 'crash' || s.k === 'meteor') && s.age < EVENTS.smoke) {
        this.v.x = s.x + 0.5; this.v.y = s.y + (s.k === 'crash' ? 3.6 : 0.4); this.v.z = s.z + 0.5;
        g.fx.burst(this.v, 0x2e2a28, 2, 2.6, 3);
      }
      for (const p of s.props) {
        const id = w.getBlock(Math.floor(p[1]), p[2] - 1, Math.floor(p[3]));
        if (id !== UNLOADED && !SOLID[id] && p[2] > 2) p[2]--;
      }
    }
  }

  // Начать событие (k — вид; без него — случайный по весам). true — началось.
  start(k = null) {
    const g = this.game, b = g.body;
    if (this.fall) return false;
    if (!k) {
      // под землёй, в постройке машин и посреди боя за завод событие ждёт: его некому увидеть
      const top = this.ground(Math.floor(b.x), Math.floor(b.z));
      if (top < 0 || b.y < top - 6 || g.works.at(b.x, b.z) || (g.works.threat && g.works.threat.phase !== 'warn')) return false;
      let sum = 0;
      for (const [, w] of EVENTS.kinds) sum += w;
      let r = Math.random() * sum;
      for (const [id, w] of EVENTS.kinds) { r -= w; if (r <= 0) { k = id; break; } }
      k ||= EVENTS.kinds[0][0];
      if (k === 'storm' && this.storm > 0) k = 'drop';
    }
    if (k === 'storm') return this.stormUp();
    const p = this.spot(k);
    if (!p) return false;
    const belt = g.gen.beltAt(p.x, p.z), seed = (Math.random() * 4294967296) >>> 0, d = Math.floor(Math.random() * 4);
    const site = { id: ++this.n, k, x: p.x, y: p.y, z: p.z, d, belt, seed, age: 0, caches: [], props: [] };
    if (k === 'rogue') { this.rogue(site); return true; }
    // падает: аппарат — полого, по курсу d; ящик — отвесно на парашюте; метеорит — круто и быстро
    const [dx, dz] = DIRS[d], T = FALL[k];
    const from = k === 'crash' ? [p.x - dx * 75, p.y + 46, p.z - dz * 75] : k === 'drop' ? [p.x + 0.5, p.y + 50, p.z + 0.5] : [p.x - dx * 55, p.y + 85, p.z - dz * 55];
    this.fall = { site, t: 0, T, from };
    const dist = Math.round(Math.hypot(p.x - b.x, p.z - b.z));
    g.sfx.incoming(Math.min(T, 4));
    g.hud.msg(k === 'crash' ? `A craft is coming down, trailing smoke — about ${dist} m from you` : k === 'drop' ? `A cargo crate is coming down on a parachute — about ${dist} m from you` : 'A meteorite!', '#ffd24a', 7);
    return true;
  }

  // Где сейчас падающее: [x, y, z].
  at(f, out) {
    const s = f.site, k = Math.min(1, f.t / f.T), tx = s.x + 0.5, ty = s.y + 1, tz = s.z + 0.5;
    // ящик на парашюте покачивается
    const sway = s.k === 'drop' ? Math.sin(f.t * 1.3) * 1.2 * (1 - k) : 0;
    out[0] = f.from[0] + (tx - f.from[0]) * k + sway; out[1] = f.from[1] + (ty - f.from[1]) * k; out[2] = f.from[2] + (tz - f.from[2]) * k + sway * 0.6;
    return out;
  }

  fly(dt) {
    const g = this.game, f = this.fall, s = f.site;
    f.t += dt;
    if (f.t < f.T) {
      // след: дым и огонь
      if ((this.puff -= dt) <= 0 && s.k !== 'drop') {
        this.puff = 0.07;
        const p = this.at(f, [0, 0, 0]);
        this.v ||= { x: 0, y: 0, z: 0 };
        this.v.x = p[0]; this.v.y = p[1]; this.v.z = p[2];
        g.fx.burst(this.v, s.k === 'meteor' ? 0xffc060 : 0x3a3632, 3, 1.5, s.k === 'meteor' ? 2.4 : 2.8);
        if (s.k === 'crash') g.fx.burst(this.v, 0xff7a20, 2, 1.2, 1.6);
      }
      return;
    }
    // упало; если чанк ещё не пришёл (игра только что загружена) — ждём
    if (g.world.getBlock(s.x, s.y, s.z) === UNLOADED) return;
    this.fall = null;
    this.land(s);
  }

  // ------------------------------------------------------------------ что случилось

  land(s) {
    const g = this.game, b = g.body, dist = Math.hypot(s.x - b.x, s.z - b.z), m = Math.round(dist);
    // за время падения место могли занять — берём землю заново
    const y = this.ground(s.x, s.z);
    if (y > 0) s.y = y;
    this.v ||= { x: 0, y: 0, z: 0 };
    this.v.x = s.x + 0.5; this.v.y = s.y + 1.2; this.v.z = s.z + 0.5;
    if (s.k === 'crash') {
      this.wreck(s);
      g.sfx.impact(dist);
      g.fx.burst(this.v, 0xffb040, 40, 12, 2.4); g.fx.burst(this.v, 0x3a3632, 40, 7, 3);
      g.card({ kicker: 'RARE EVENT', title: 'Crash site', color: '#ffd24a', time: 10,
        text: `A craft went down ${m} m from you — the map shows it. Nobody aboard lived, but what they carried is still in the wreck: a weapon, rounds, grenades, medkits. A weapon from a wreck is of a high grade and cannot be repaired: it serves until it wears out.` },
      `Crash site ${m} m from you: a weapon, rounds and medkits in the wreck`, '#ffd24a');
    } else if (s.k === 'drop') {
      this.set(s.x, s.y + 1, s.z, B.CACHE);
      s.caches.push([s.x, s.y + 1, s.z, 'crate']);
      g.sfx.landed(dist);
      g.fx.burst(this.v, 0xc8b89a, 16, 3, 1.6);
      g.card({ kicker: 'RARE EVENT', title: 'Cargo drop', color: '#ffd24a', time: 9,
        text: `A cargo crate landed ${m} m from you — the map shows it. Rounds, grenades and medkits, and sometimes a weapon of a high grade that cannot be repaired.` },
      `Cargo crate ${m} m from you: rounds, grenades, medkits`, '#ffd24a');
    } else if (s.k === 'meteor') {
      this.crater(s);
      g.sfx.impact(dist);
      const ore = ORES.find((o, i) => ORE_ID[i] === s.ore);
      g.card({ kicker: 'RARE EVENT', title: 'Meteorite', color: '#ffd24a', time: 10,
        text: `A meteorite struck ${m} m from you — the map shows the crater. At its bottom lies a lump of ${(ore?.label || `${ore?.name} ore`).toLowerCase()}: ${s.n} blocks. A pick takes one piece from a block; a drill set over the crater takes a hundred.` },
      `Meteorite ${m} m from you: ${(ore?.name || 'ore').toLowerCase()} in the crater`, '#ffd24a');
    }
    // игрок стоял прямо там, куда упало: он оказывается сверху, а не внутри блоков
    const w = g.world, bx = Math.floor(b.x), bz = Math.floor(b.z);
    for (let i = 0; i < 12 && (SOLID[w.getBlock(bx, Math.floor(b.y), bz)] || SOLID[w.getBlock(bx, Math.floor(b.y) + 1, bz)]); i++) { b.y = Math.floor(b.y) + 1; b.vy = 0; }
    this.sites.push(s);
    g.save();
  }

  // Обломки аппарата: площадка, корпус из двух кусков, хвост, крылья, гарь, три тайника и тела экипажа.
  wreck(s) {
    const g = this.game, w = g.world, R = mulberry(s.seed), [ux, uz] = DIRS[s.d], vx = -uz, vz = ux, y0 = s.y, list = [];
    const at = (u, v) => [s.x + ux * u + vx * v, s.z + uz * u + vz * v];
    const put = (u, v, y, id) => { const [x, z] = at(u, v); list.push(x, y0 + y, z, id); };
    // борозда и площадка: всё, что выше земли, срезано; ямы засыпаны
    for (let u = -11; u <= 8; u++) {
      for (let v = -5; v <= 5; v++) {
        const [x, z] = at(u, v), inner = u >= -1 && u <= 7 && Math.abs(v) <= 2, furrow = u < -1 && Math.abs(v) <= 1;
        const h = this.ground(x, z);
        if (h < 0) continue;
        // деревья и кусты над местом падения; дерево, чей ствол здесь стоял, срезано целиком, с кроной
        let trunk = false;
        for (let y = h + 1; y <= h + 14; y++) {
          const id = w.getBlock(x, y, z);
          if (id === B.AIR || id === UNLOADED || id === B.WATER) continue;
          list.push(x, y, z, B.AIR);
          if (TREE.has(id) && !LEAF.has(id)) trunk = true;
        }
        if (trunk) for (let ax = x - 3; ax <= x + 3; ax++) for (let az = z - 3; az <= z + 3; az++) for (let y = h + 1; y <= h + 16; y++) if (LEAF.has(w.getBlock(ax, y, az))) list.push(ax, y, az, B.AIR);
        if (inner) {
          for (let y = h; y > y0; y--) list.push(x, y, z, B.AIR);
          for (let y = h + 1; y < y0; y++) list.push(x, y, z, B.DIRT);
          list.push(x, y0, z, B.SCORCH);
        } else if (furrow || R() < 0.75 - Math.hypot(u, v * 1.4) * 0.08) list.push(x, h, z, B.SCORCH);
      }
    }
    // корпус: стены, крыша с дырами, нос
    const hull = () => (R() < 0.12 ? B.WRECK_HOT : B.WRECK);
    for (let u = 0; u <= 6; u++) {
      for (const v of [-2, 2]) for (let y = 1; y <= 2; y++) if (R() > (u < 2 ? 0.45 : 0.14)) put(u, v, y, hull());
      for (let v = -1; v <= 1; v++) if (R() > (u < 2 ? 0.6 : 0.25)) put(u, v, 3, hull());
    }
    for (let v = -1; v <= 1; v++) { put(7, v, 1, hull()); if (v === 0 || R() < 0.5) put(7, v, 2, B.WRECK); }
    put(7, 0, 3, B.WRECK_HOT);
    // крылья и хвост, отлетевший назад
    for (const sgn of [-1, 1]) for (let i = 3; i <= 4 + Math.floor(R() * 2); i++) put(3 + Math.floor(R() * 2), sgn * i, 1 + (R() < 0.3 ? 1 : 0), hull());
    const tv = R() < 0.5 ? -3 : 3;
    for (let u = -7; u <= -5; u++) { put(u, tv, 1, hull()); if (u !== -7) put(u, tv, 2, B.WRECK); }
    put(-6, tv, 3, B.WRECK); put(-9, -tv + Math.sign(tv), 1, B.WRECK_HOT);
    // тайники внутри: оружие, медицина, боеприпасы
    for (const [u, v, kind] of [[5, -1, 'gun'], [5, 1, 'med'], [2, -1, 'ord']]) {
      const [x, z] = at(u, v);
      list.push(x, y0 + 1, z, B.CACHE);
      s.caches.push([x, y0 + 1, z, kind]);
    }
    w.setBlocks(list);
    // экипаж: кто-то остался в корпусе, кого-то выбросило и разорвало
    const prop = (kind, u, v, inside) => {
      const [x, z] = at(u, v), h = inside ? y0 : this.ground(Math.floor(x), Math.floor(z));
      s.props.push([kind, +(x + 0.5).toFixed(2), (h < 0 ? y0 : h) + 1, +(z + 0.5).toFixed(2), +(R() * 6.28).toFixed(2)]);
    };
    prop('body', 3, 0.4, true);
    prop(R() < 0.5 ? 'body' : 'torso', 9.5 + R() * 2, R() * 4 - 2, false);
    prop('torso', -3 - R() * 2, -2.5 - R(), false);
    prop('legs', -4.5 - R() * 2, -1.2 + R() * 3, false);
    if (R() < 0.6) prop('arm', -2 + R() * 3, 3 + R(), false);
    if (R() < 0.5) prop('body', 1, 0.5, true);
  }

  // Воронка метеорита: взрыв выносит землю, на дне — комок руды, по краям гарь.
  crater(s) {
    const g = this.game, w = g.world, R = mulberry(s.seed), M = EVENTS.meteor;
    g.explode(s.x + 0.5, s.y + 0.5, s.z + 0.5, { boom: M.boom, blast: M.boom * 2.5, dmg: 70 });
    // руда: то, чего в этом поясе нет, а в следующем есть (и что здесь не запечатано); иначе — любая здешняя
    const ok = (i) => !g.sealed(ORE_ID[i], s.x, s.z);
    let kinds = ORES.map((o, i) => i).filter((i) => veinsOf(ORES[i], s.belt + 1) > 0 && !(veinsOf(ORES[i], s.belt) > 0) && ok(i));
    if (!kinds.length) kinds = ORES.map((o, i) => i).filter((i) => veinsOf(ORES[i], s.belt) > 0 && ok(i));
    const id = ORE_ID[kinds.length ? kinds[Math.floor(R() * kinds.length)] : 0];
    const want = M.ore[0] + Math.floor(R() * (M.ore[1] - M.ore[0] + 1)), cells = [], list = [];
    // дно воронки под местом удара: комок лежит на нём шаром, наполовину в земле
    let cy = s.y;
    while (cy > 2 && !SOLID[w.getBlock(s.x, cy, s.z)]) cy--;
    for (let dy = -3; dy <= 3; dy++) for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      const x = s.x + dx, y = cy + dy, z = s.z + dz, cur = w.getBlock(x, y, z);
      if (cur === UNLOADED || cur === B.WATER || (SOLID[cur] && !g.blastable(cur))) continue;
      cells.push([Math.hypot(dx, dy, dz) + R() * 0.3, x, y, z]);
    }
    cells.sort((a, b) => a[0] - b[0]);
    for (const c of cells.slice(0, want)) list.push(c[1], c[2], c[3], id);
    s.n = Math.min(want, cells.length); s.ore = id;
    // гарь по стенкам воронки
    const taken = new Set(cells.slice(0, want).map((c) => `${c[1]},${c[2]},${c[3]}`));
    for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
      if (Math.hypot(dx, dz) > 6 || R() < 0.2) continue;
      const x = s.x + dx, z = s.z + dz, h = this.ground(x, z);
      if (h > 0 && !taken.has(`${x},${h},${z}`) && g.blastable(w.getBlock(x, h, z))) list.push(x, h, z, B.SCORCH);
    }
    w.setBlocks(list);
  }

  // Машина-одиночка: сильнее обычных машин пояса, бродит у своего места.
  rogue(s) {
    const g = this.game, b = g.body, id = EVENTS.rogue.kinds[Math.min(s.belt, EVENTS.rogue.kinds.length - 1)];
    s.mob = id;
    this.sites.push(s);
    this.rogueUp(s);
    const m = Math.round(Math.hypot(s.x - b.x, s.z - b.z));
    g.card({ kicker: 'RARE EVENT', title: 'Rogue machine', color: '#ff8a7a', time: 10,
      text: `A rogue ${MOBS[id].name} walks ${m} m from you — the map shows where. It is far stronger than its kind and answers to no belt: nothing comes to help it. Destroy it and it drops a cache: gun parts of a high grade that cannot be repaired, rounds and a medkit. It leaves in a day.` },
    `A rogue ${MOBS[id].name} ${m} m from you`, '#ff8a7a');
    g.save();
  }

  rogueUp(s) {
    const g = this.game, d = MOBS[s.mob], y = this.ground(s.x, s.z);
    if (y < 0 || !g.mobs.enabled) return;
    const m = g.mobs.spawn(s.mob, s.x + 0.5, y + 1, s.z + 0.5, levelIn(s.belt) + EVENTS.rogue.level, armorIn(d, s.belt));
    if (!m) return;
    m.rogue = s.id;
    m.post = true; m.hx = s.x + 0.5; m.hz = s.z + 0.5; m.hy = y + 1; m.pyaw = 0;      // держится своего места, как постовой
  }

  // Одиночка уничтожена: на её месте — тайник.
  down(m) {
    const g = this.game, s = this.sites.find((q) => q.id === m.rogue);
    if (!s) return;
    const x = Math.floor(m.body.x), z = Math.floor(m.body.z), h = this.ground(x, z), y = (h < 0 ? Math.floor(m.body.y) - 1 : h) + 1;
    s.mob = null; s.x = x; s.z = z; s.y = y - 1; s.age = 0;
    this.set(x, y, z, B.CACHE);
    s.caches.push([x, y, z, 'rogue']);
    g.hud.msg(`The rogue ${MOBS[m.id].name} is down: its cache lies where it fell`, '#9ff0c0', 6);
    g.save();
  }

  stormUp() {
    const g = this.game, S = EVENTS.storm;
    this.storm = S.time;
    g.card({ kicker: 'RARE EVENT', title: 'Magnetic storm', color: '#c9a8ff', time: 10,
      text: `For ${Math.round(S.time / 60)} minutes machines see ${Math.round((1 - S.sight) * 100)}% less far and no belt hears a shot: the alarm does not build. The sky shows it, and the map counts the time down. A good hour for a relay, a bunker or a machine works.` },
    `Magnetic storm: ${Math.round(S.time / 60)} minutes of half-blind machines and no alarm`, '#c9a8ff');
    g.save();
    return true;
  }

  // ------------------------------------------------------------------ добыча

  // Оружие вида id грейда grade: собранное, с полным магазином, с запретом на ремонт.
  gun(id, grade, ammo, rnd) {
    const mk = (iid) => {
      const q = makeInst(0, ITEMS[iid], grade, rnd);
      q.fx = q.fx.filter((f) => f !== 'mend');      // «самовосстановление» вещи без ремонта ни к чему
      q.nr = 1;
      return q;
    };
    const parts = {};
    for (const s of PART_SLOTS) parts[s] = mk(`${s}_${id}`);
    const mag = mk(`mag_${id}`);
    mag.a = ammo; mag.n = magCap(mag, ITEMS[mag.id]);
    return { u: 0, id, g: grade, d: 1, c: 1, fx: [], nr: 1, parts, foul: 0, mag, ch: null };
  }

  // Тайник события в клетке (x, y, z): что в нём — { got: [[предмет, сколько]], insts: [вещи], kicker } или null.
  // Тайник из места события вычёркивается.
  take(x, y, z, rnd) {
    for (const s of this.sites) {
      const i = s.caches.findIndex((c) => c[0] === x && c[1] === y && c[2] === z);
      if (i < 0) continue;
      const kind = s.caches.splice(i, 1)[0][3], belt = Math.min(s.belt, AMMO.length - 1), ammo = AMMO[belt], guns = GUNS[belt];
      const n = (a, b) => a + Math.floor(rnd() * (b - a + 1)), grade = () => EVENTS.grades[Math.floor(rnd() * EVENTS.grades.length)];
      const weapon = () => this.gun(guns[Math.floor(rnd() * guns.length)], grade(), ammo, rnd);
      const out = { got: [], insts: [], kicker: `${NAMES[s.k]} · ${kind === 'gun' ? 'WEAPON LOCKER' : kind === 'med' ? 'MEDICAL BAG' : kind === 'ord' ? 'AMMUNITION BOX' : 'CACHE'}` };
      if (kind === 'gun') { out.insts.push(weapon()); out.got.push([ammo, n(40, 70)]); }
      else if (kind === 'med') out.got.push(['medkit', n(2, 3)], ['bandage', n(3, 5)]);
      else if (kind === 'ord') out.got.push(['grenade', n(3, 5)], [ammo, n(40, 70)]);
      else if (kind === 'crate') {
        out.kicker = NAMES.drop;
        out.got.push([ammo, n(60, 100)], ['grenade', n(2, 4)], ['medkit', n(1, 2)], ['bandage', n(2, 4)]);
        if (rnd() < 0.5) out.insts.push(weapon());
      } else {
        // одиночка: две детали оружия и припасы
        out.kicker = NAMES.rogue;
        const slots = ['barrel', 'slide', 'spring', 'frame'];
        for (let k = 0; k < 2; k++) {
          const gid = guns[Math.floor(rnd() * guns.length)], slot = slots.splice(Math.floor(rnd() * slots.length), 1)[0];      // две разные детали
          const q = makeInst(0, ITEMS[`${slot}_${gid}`], grade(), rnd);
          q.fx = q.fx.filter((f) => f !== 'mend'); q.nr = 1;
          out.insts.push(q);
        }
        out.got.push([ammo, n(40, 60)], ['medkit', 1]);
      }
      out.got = out.got.filter(([id]) => ITEMS[id]);
      return out;
    }
    return null;
  }

  // ------------------------------------------------------------------ карта и табло

  // Метки на карте: места, где ещё что-то лежит (или бродит).
  marks() { return this.sites.filter((s) => s.mob || (s.caches.length && s.age < EVENTS.keep * CYCLE) || (s.k === 'meteor' && s.age < CYCLE)); }

  // Строка под картой: { text, x, z } — ближайшее место события; буря — { text } без места. null — событий нет.
  status() {
    const g = this.game, b = g.body;
    if (this.fall) return { text: 'INCOMING', x: this.fall.site.x, z: this.fall.site.z };
    let best = null, bd = Infinity;
    for (const s of this.marks()) { const d = Math.hypot(s.x - b.x, s.z - b.z); if (d < bd) { bd = d; best = s; } }
    // буря и место события разом в подпись не влезают: показываются по очереди, по четыре секунды
    const storm = this.storm > 0 ? `STORM ${mmss(this.storm)}` : '';
    if (best && !(storm && Math.floor(performance.now() / 4000) % 2)) return { text: best.k === 'rogue' && best.mob ? `ROGUE ${MOBS[best.mob].name.toUpperCase()}` : NAMES[best.k], x: best.x, z: best.z };
    return storm ? { text: storm } : null;
  }

  // ------------------------------------------------------------------ рисование

  draw(lit, glow, now) {
    const g = this.game, w = g.world, b = g.body, lum = g.sky.lum;
    const f = this.fall;
    if (f && f.t < f.T) {
      const s = f.site, p = this.at(f, [0, 0, 0]), k = 0.55 + lum * 0.45;
      const [dx, dz] = DIRS[s.d], yaw = Math.atan2(dx, dz);
      if (s.k === 'crash') {
        const e = pose(p[0], p[1], p[2], yaw, -0.52, Math.sin(now * 2.3) * 0.5);
        lit.box(e, 0, 0, 0, 1.9, 1.7, 7.4, 0x59616b, k);                 // корпус
        lit.box(e, 0, 0.6, 2.4, 1.3, 0.7, 1.6, 0x24303c, k);              // кабина
        lit.box(e, 0, 0, 0.4, 10, 0.26, 2.2, 0x474e57, k);                // крылья
        lit.box(e, 0, 1.2, -3.2, 0.26, 1.7, 1.3, 0x474e57, k);            // киль
        lit.box(e, 0, 0.3, -3.3, 3.6, 0.2, 1, 0x474e57, k);               // стабилизатор
        glow.box(e, 2.6, 0, -0.6, 0.9, 0.9, 1.6, 0xff7a20, 1.3 + Math.sin(now * 31) * 0.4);      // горит двигатель
        glow.box(e, -2.6, 0, -1.4, 0.5, 0.5, 2.2, 0xffb040, 1);
      } else if (s.k === 'drop') {
        const e = pose(p[0], p[1], p[2], now * 0.3, 0, Math.sin(now * 1.3) * 0.12);
        lit.box(e, 0, 0.5, 0, 1, 1, 1, 0x4f7a8c, k);                      // ящик
        lit.box(e, 0, 0.5, 0, 1.04, 0.14, 1.04, 0xe8b23a, k);
        lit.box(e, 0, 5.2, 0, 3.6, 0.5, 3.6, 0xf2ead8, k);                // купол
        lit.box(e, 0, 5.5, 0, 2.2, 0.5, 2.2, 0xe86a2a, k);
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) lit.box(e, sx * 0.95, 3, sz * 0.95, 0.05, 4.2, 0.05, 0xd8d0c0, k);      // стропы
        glow.box(e, 0, 1.12, 0, 0.2, 0.12, 0.2, 0xff4030, 0.6 + (Math.floor(now * 2) % 2));      // маячок
      } else {
        const e = pose(p[0], p[1], p[2], yaw, -0.98, now * 5);
        glow.box(e, 0, 0, 0, 1.5, 1.5, 1.5, 0xfff0c0, 1.6);
        glow.box(e, 0, 0, -1.6, 1.1, 1.1, 2.2, 0xffa040, 1.3);
        glow.box(e, 0, 0, -4, 0.7, 0.7, 3.4, 0xff6020, 1);
      }
    }
    // тела экипажа у обломков
    for (const s of this.sites) {
      if (!s.props.length || Math.abs(s.x - b.x) > 48 || Math.abs(s.z - b.z) > 48) continue;
      for (const [kind, x, y, z, yaw] of s.props) {
        const k = w.brightness(x, y + 0.3, z, lum), e = pose(x, y, z, yaw);
        const suit = 0xc8641e, dark = 0x2c333b, skin = 0xc49a78, blood = 0x4a0e0e, helm = 0xe8e4da;      // лётный комбинезон, белый шлем
        if (kind === 'body' || kind === 'torso') {
          lit.box(e, 0, 0.012, 0, kind === 'torso' ? 1.5 : 1.1, 0.02, kind === 'torso' ? 1.3 : 1, blood, k);
          lit.box(e, 0, 0.13, 0, 0.5, 0.24, 0.62, suit, k);                // туловище
          lit.box(e, 0, 0.14, -0.46, 0.26, 0.26, 0.26, helm, k);           // шлем
          lit.box(e, 0, 0.275, -0.44, 0.2, 0.02, 0.14, dark, k);            // забрало
          lit.box(e, 0.34, 0.08, 0.3, 0.12, 0.1, 0.1, skin, k);             // кисть
          lit.box(e, 0.34, 0.08, -0.04, 0.14, 0.14, 0.6, suit, k);         // рука
          if (kind === 'body') {
            lit.box(e, -0.34, 0.08, 0.02, 0.14, 0.14, 0.6, suit, k);
            lit.box(e, 0.13, 0.09, 0.62, 0.18, 0.18, 0.62, suit, k);       // ноги
            lit.box(e, -0.13, 0.09, 0.62, 0.18, 0.18, 0.62, suit, k);
            lit.box(e, 0.13, 0.1, 1.0, 0.2, 0.2, 0.16, dark, k);           // ботинки
            lit.box(e, -0.13, 0.1, 1.0, 0.2, 0.2, 0.16, dark, k);
          }
        } else if (kind === 'legs') {
          lit.box(e, 0, 0.012, 0, 1, 0.02, 0.9, blood, k);
          lit.box(e, 0.16, 0.09, 0, 0.18, 0.18, 0.62, suit, k);
          lit.box(e, -0.2, 0.09, 0.12, 0.18, 0.18, 0.56, suit, k);
          lit.box(e, 0.16, 0.1, 0.38, 0.2, 0.2, 0.16, dark, k);
          lit.box(e, -0.2, 0.1, 0.47, 0.2, 0.2, 0.16, dark, k);
          lit.box(e, 0, 0.11, -0.44, 0.44, 0.2, 0.2, suit, k);
        } else {
          lit.box(e, 0, 0.012, 0, 0.6, 0.02, 0.5, blood, k);
          lit.box(e, 0, 0.08, 0, 0.14, 0.14, 0.6, suit, k);
          lit.box(e, 0, 0.08, 0.34, 0.12, 0.1, 0.1, skin, k);
        }
      }
    }
  }
}
