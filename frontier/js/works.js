import { B, BELTS, SOLID, UNLOADED, WORKS } from './blocks.js';
import { ITEMS } from './items.js';
import { MOBS, armorIn, levelIn } from './mobs.js';
import { XP } from './perks.js';
import { hits } from './physics.js';

// Заводы машин (стадия 5): здания-лабиринты, которые игрок штурмует и останавливает, и которые машины потом
// пытаются отбить обратно. Само здание строит worldgen.js (works, worksPlan), числа — WORKS в blocks.js.
//
// Что хранится в сохранении:
//   stopped — остановленные заводы («пояс:номер»);
//   cur     — успех штурма того завода, который игрок берёт сейчас: { key, t — секунд без игрока рядом, dead —
//             номера убитых постов, cores — сколько ядер сломано }. Полчаса без игрока — сбрасывается;
//   threat  — на остановленный завод идут: { key, phase: 'warn' | 'wave' | 'gap', left — секунд до нападения,
//             delay — секунд до рейда (−1 — игрока рядом нет), wave — номер волны, t — секунд до следующей волны,
//             away — сколько секунд игрок не у стен, n — сколько машин волны осталось };
//   clock   — секунд игры, набежавших до следующего нападения;
//   restore — блоки, которые надо вернуть, когда их чанк загрузится (ядра захваченного завода): x, y, z, блок.

const mmss = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const pick = (table, r) => {
  let sum = 0;
  for (const [, w] of table) sum += w;
  r *= sum;
  for (const [id, w] of table) { r -= w; if (r <= 0) return id; }
  return table[0][0];
};
// число 0..1 по двум целым: один и тот же пост — всегда одна и та же машина
const rnd2 = (a, b) => {
  let h = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// Добыча тайников завода: патроны пояса, гранаты или бинты и деталь оружия хорошего грейда.
const AMMO = [null, 'round_fmj', 'round_ap', 'round_ap'];
const PARTS = [null, ['pistol', 'carbine'], ['carbine', 'smg'], ['smg', 'rifle']];
const SLOTS = ['barrel', 'slide', 'spring', 'frame', 'mag'];

export class Works {
  constructor(game, save) {
    this.game = game;
    this.stopped = new Set(save?.stopped || []);
    this.cur = save?.cur ? { key: save.cur.key, t: +save.cur.t || 0, dead: new Set(save.cur.dead || []), cores: +save.cur.cores || 0 } : null;
    this.threat = save?.threat ? { ...save.threat } : null;
    // машины не сохраняются: волна, посреди которой вышли из игры, приходит заново
    if (this.threat?.phase === 'wave') { this.threat.phase = 'gap'; this.threat.t = 10; this.threat.wave = Math.max(0, this.threat.wave - 1); }
    this.clock = +save?.clock || 0;
    this.restore = [...(save?.restore || [])];
    this.acc = 0;
  }

  save() {
    return { stopped: [...this.stopped], cur: this.cur ? { key: this.cur.key, t: Math.round(this.cur.t), dead: [...this.cur.dead], cores: this.cur.cores } : null,
      threat: this.threat ? { ...this.threat, left: Math.round(this.threat.left), t: Math.round(this.threat.t) } : null, clock: Math.round(this.clock), restore: this.restore };
  }

  sites() { return this.game.gen.works(); }
  site(key) { return this.sites().find((s) => s.key === key) || null; }
  name(s) { return WORKS.per[s.belt] > 1 ? `${BELTS[s.belt]} works ${'ABC'[s.i]}` : `${BELTS[s.belt]} works`; }
  // Расстояние от точки до стен завода (внутри — 0).
  dist(s, x, z) { return Math.hypot(Math.max(s.x0 - x, 0, x - (s.x0 + s.w + 1)), Math.max(s.z0 - z, 0, z - (s.z0 + s.d + 1))); }
  // Завод, внутри которого стоит клетка (x, z).
  at(x, z) { return this.sites().find((s) => x >= s.x0 && x <= s.x0 + s.w && z >= s.z0 && z <= s.z0 + s.d) || null; }
  // Какую долю тревоги пояса снимает один его завод, в процентах.
  share(belt) { return Math.round((WORKS.share / (WORKS.per[belt] || 1)) * 100); }
  // Сколько заводов пояса остановлено.
  count(belt) {
    let n = 0;
    for (const k of this.stopped) if (+k.split(':')[0] === belt) n++;
    return n;
  }
  // Множитель набора тревоги пояса: каждый остановленный завод снимает свою равную долю от WORKS.share.
  quiet(belt) {
    const per = WORKS.per[belt] || 0;
    return per ? 1 - (WORKS.share * this.count(belt)) / per : 1;
  }

  // Поставить блок сейчас, а если его чанк не загружен — когда загрузится.
  set(x, y, z, id) { if (!this.game.world.setBlock(x, y, z, id)) this.restore.push(x, y, z, id); }

  tick(dt) {
    this.acc += dt;
    if (this.acc < 0.5) return;
    const step = this.acc, g = this.game, b = g.body, sites = this.sites();
    this.acc = 0;
    if (this.restore.length) {
      const left = [], r = this.restore;
      for (let i = 0; i < r.length; i += 4) if (!g.world.setBlock(r[i], r[i + 1], r[i + 2], r[i + 3])) left.push(r[i], r[i + 1], r[i + 2], r[i + 3]);
      this.restore = left;
    }
    let here = null, hd = WORKS.near;
    for (const s of sites) { const d = this.dist(s, b.x, b.z); if (d <= hd) { hd = d; here = s; } }
    this.here = here;
    // работающий завод: штурм
    if (here && !this.stopped.has(here.key)) {
      if (this.cur?.key !== here.key) { this.forget(); this.cur = { key: here.key, t: 0, dead: new Set(), cores: 0 }; }
      this.cur.t = 0;
      g.tell('works', `A machine works. Its walls, floor and roof cannot be broken: the only way in is the gate, and the way through is its rooms. Break the ${WORKS.cores} glowing assembly cores in the hall at the far end with a pick and the works stops`, 10, '#ffb060');
      this.guard(here);
      this.cores(here);
    } else if (this.cur) {
      this.cur.t += step;
      if (this.cur.t >= WORKS.forget) this.forget();
    }
    if (here && this.stopped.has(here.key)) g.tell('works:quiet', `${this.name(here)} is stopped: nothing guards it now. Machines may come to take it back while another works of this belt still runs — the map will warn you`, 8, '#9ff0c0');
    // отбить обратно
    if (this.threat) this.raid(step);
    else {
      const cand = sites.filter((s) => this.stopped.has(s.key) && sites.some((o) => o.belt === s.belt && !this.stopped.has(o.key)));
      if (cand.length && (this.clock += step) >= WORKS.every) { this.clock = 0; this.warn(cand[Math.floor(Math.random() * cand.length)]); }
    }
  }

  // Успех штурма сброшен: охрана и ядра завода возвращаются.
  forget() {
    const c = this.cur, s = c && this.site(c.key);
    this.cur = null;
    if (!s || !c.cores) return;
    for (const [x, y, z] of this.game.gen.worksPlan(s).cores) this.set(x, y, z, B.WORKS_CORE);
  }

  // Охрана комнат: пост встаёт, когда игрок ближе WORKS.wake; убитые не возвращаются, пока успех не сброшен.
  guard(s) {
    const g = this.game, w = g.world, b = g.body;
    if (g.dead || !g.mobs.enabled) return;
    const pl = g.gen.worksPlan(s), crew = WORKS.crew[Math.min(s.belt, WORKS.crew.length - 1)], alive = new Set();
    for (const m of g.mobs.list) {
      if (m.works !== s.key || m.dead) continue;
      // постовой, который игрока не видел и остался далеко позади, уходит: встанет снова, когда игрок вернётся
      if (!m.aggro && Math.hypot(m.body.x - b.x, m.body.z - b.z) > WORKS.sleep) { m.dead = true; continue; }
      alive.add(m.wi);
    }
    let made = 0;
    for (let i = 0; i < pl.posts.length && made < 4; i++) {
      const p = pl.posts[i];
      if (this.cur.dead.has(i) || alive.has(i) || Math.hypot(p.x + 0.5 - b.x, p.z + 0.5 - b.z) > WORKS.wake) continue;
      const id = pick(crew[p.kind], rnd2(g.gen.seed ^ (i * 7919), s.belt * 8 + s.i)), d = MOBS[id], under = w.getBlock(p.x, p.y - 1, p.z);
      if (under === UNLOADED || !SOLID[under] || hits(w, p.x + 0.5, p.y, p.z + 0.5, d.r, d.h)) continue;
      const m = g.mobs.spawn(id, p.x + 0.5, p.y, p.z + 0.5, levelIn(s.belt), armorIn(d, s.belt));
      m.post = `W${s.key}:${i}`; m.works = s.key; m.wi = i; m.hy = p.y; m.pyaw = m.yaw = p.yaw;
      made++;
    }
  }

  // Убит постовой завода: в этот заход он не вернётся.
  down(m) { if (this.cur?.key === m.works) this.cur.dead.add(m.wi); }

  // Сколько ядер зала сломано; все — завод остановлен.
  cores(s) {
    const g = this.game, pl = g.gen.worksPlan(s);
    let left = 0;
    for (const [x, y, z] of pl.cores) {
      const id = g.world.getBlock(x, y, z);
      if (id === UNLOADED) return;
      if (id === B.WORKS_CORE) left++;
    }
    const broken = pl.cores.length - left;
    if (broken > this.cur.cores) {
      this.cur.cores = broken;
      if (left) { g.hud.msg(`Assembly core destroyed: ${broken} of ${pl.cores.length}`, '#ffb060', 4); g.save(); }
    }
    if (!left) this.stop(s);
  }

  stop(s) {
    const g = this.game, pct = this.share(s.belt);
    this.stopped.add(s.key);
    this.cur = null;
    // оставшаяся охрана больше не постовая: добитые не считаются, новые не встают
    for (const m of g.mobs.list) if (m.works === s.key) { m.works = null; m.post = null; }
    g.gainXp(XP.works);
    const all = this.quiet(s.belt) <= 1 - WORKS.share + 1e-6;
    g.card({ kicker: 'MACHINE WORKS', title: 'Works liberated', color: '#9ff0c0', time: 8,
      text: `${this.name(s)} is stopped. The alarm of the ${BELTS[s.belt]} now builds ${pct}% slower${all ? ' — every works of this belt is down, and no one is left to take them back.' : '. Another works of this belt still runs: machines may come to take this one back.'}` },
    `${this.name(s)} is stopped: the alarm of the ${BELTS[s.belt]} builds ${pct}% slower`, '#9ff0c0');
    g.sfx.crate();
    g.fx.flash(0xffffff, 0.4);
    g.save();
  }

  // ---------------------------------------------------------------- отбить обратно

  warn(s) {
    const g = this.game;
    this.threat = { key: s.key, phase: 'warn', left: WORKS.warn, delay: -1, wave: 0, t: 0, away: 0, n: 0 };
    // предупреждение откладывать нельзя: строкой — сразу, даже в бою; карточка — когда станет тихо
    g.hud.msg(`Machines will attack the ${this.name(s)} in ${Math.round(WORKS.warn / 60)} minutes: be at its walls or lose it`, '#ff8a7a', 9);
    g.cards.push({ kicker: 'MACHINE WORKS', title: 'Works under threat', color: '#ffb060', time: 9,
      text: `Machines will attack the ${this.name(s)} in ${Math.round(WORKS.warn / 60)} minutes — the map shows it. Be within ${WORKS.near} m of its walls and a raid of ${WORKS.waves} waves comes to you; beat it off and the works stays stopped. Stay away and it runs again.` });
    g.sfx.mobAlert(0);
    g.save();
  }

  raid(step) {
    const g = this.game, t = this.threat, s = this.site(t.key), b = g.body;
    if (!s || !this.stopped.has(s.key)) { this.threat = null; return; }
    const near = this.dist(s, b.x, b.z) <= WORKS.near;
    if (t.phase === 'warn') {
      t.left -= step;
      if (near && !g.dead) {
        if (t.delay < 0) {
          t.delay = Math.min(WORKS.delay, Math.max(5, t.left));
          g.hud.msg(`You hold the ${this.name(s)}: the raid comes in ${mmss(t.delay)} — ${WORKS.waves} waves. Stay within ${WORKS.near} m of the walls`, '#ffb060', 8);
        }
        if ((t.delay -= step) <= 0) this.wave(s, 1);
      } else {
        if (t.delay >= 0 && !g.dead) { t.delay = -1; g.hud.msg(`You left the ${this.name(s)}: it falls in ${mmss(t.left)} unless you come back`, '#ff8a7a', 6); }
        if (t.left <= 0) this.capture(s);
      }
      return;
    }
    // рейд идёт: ушёл от стен (или убит и очнулся далеко) — завод потерян
    if (!g.dead) {
      if (near) t.away = 0;
      else if ((t.away += step) > WORKS.away) { this.capture(s); return; }
      else if (t.away === step) g.hud.msg(`Back to the walls of the ${this.name(s)}: ${WORKS.away} s away and it is lost`, '#ff8a7a', 5);
    }
    // пока игрок не у стен, рейд не идёт дальше: ушедшие за ним машины исчезают вдали, но волна не отбита
    if (!near || g.dead) return;
    if (t.phase === 'gap') {
      if ((t.t -= step) <= 0) this.wave(s, t.wave + 1);
      return;
    }
    t.n = g.mobs.list.reduce((n, m) => n + (m.raid === t.key && !m.dead ? 1 : 0), 0);
    if (t.n) return;
    if (t.wave >= WORKS.waves) this.held(s);
    else { t.phase = 'gap'; t.t = WORKS.gap; g.hud.msg(`Wave ${t.wave} of ${WORKS.waves} is beaten: the next comes in ${WORKS.gap} s`, '#9ff0c0', 5); }
  }

  // Состав волны n (с единицы): всего машин и сколько из них быстрых «кусающих».
  waveOf(belt, n) {
    const R = WORKS.raid, total = R.n + (n - 1) + (Math.max(1, belt) - 1) * R.grow, bite = R.bite[Math.min(n, R.bite.length) - 1];
    const table = WORKS.raiders[Math.min(belt, WORKS.raiders.length - 1)];
    return { total, bite, ids: [...Array(bite).fill(R.biter), ...Array.from({ length: total - bite }, () => pick(table, Math.random()))] };
  }

  wave(s, n) {
    const g = this.game, t = this.threat, b = g.body;
    // волна приходит к игроку у стен: его нет (убит, ушёл) или мир вокруг не готов — ждём
    const made = !g.dead && g.mobs.enabled && this.dist(s, b.x, b.z) <= WORKS.near ? this.send(s, this.waveOf(s.belt, n).ids) : 0;
    if (!made) { t.phase = 'gap'; t.t = 2; t.wave = n - 1; return; }
    t.phase = 'wave'; t.wave = n; t.n = made; t.delay = -1;
    g.hud.msg(`RAID · wave ${n} of ${WORKS.waves}: ${made} machines are coming`, '#ff8a7a', 6);
    g.sfx.mobAlert(0);
  }

  // Высадить машины волны вокруг игрока: с двух сторон, на земле, не внутри завода и не вплотную.
  send(s, ids) {
    const g = this.game, w = g.world, b = g.body, pl = g.gen.worksPlan(s);
    // игрок внутри — идут к воротам
    const inside = this.dist(s, b.x, b.z) === 0, ax = inside ? pl.gate[0] + 0.5 : b.x, az = inside ? pl.gate[1] - 3 : b.z;
    const base = Math.random() * 6.283;
    let made = 0;
    ids.forEach((id, i) => {
      const d = MOBS[id];
      for (let k = 0; k < 14; k++) {
        const a = base + (i % 2 ? 2.3 : 0) + (Math.random() - 0.5) * 1.1 + (k > 8 ? Math.random() * 6.283 : 0), r = 34 + Math.random() * 14;
        const x = Math.floor(ax + Math.cos(a) * r), z = Math.floor(az + Math.sin(a) * r);
        if (this.dist(s, x + 0.5, z + 0.5) < 2 || Math.hypot(x + 0.5 - b.x, z + 0.5 - b.z) < 22) continue;
        const top = w.topSolid(x, z), y = top + 1;
        if (top < 1 || w.getBlock(x, y, z) !== B.AIR || w.getBlock(x, y + 1, z) !== B.AIR || hits(w, x + 0.5, y, z + 0.5, d.r, d.h)) continue;
        const m = g.mobs.spawn(id, x + 0.5, y, z + 0.5, levelIn(s.belt), armorIn(d, s.belt));
        m.aggro = true; m.lx = b.x; m.ly = b.y; m.lz = b.z; m.raid = s.key;
        made++;
        break;
      }
    });
    return made;
  }

  held(s) {
    const g = this.game;
    this.threat = null;
    g.gainXp(Math.round(XP.works / 2));
    g.card({ kicker: 'MACHINE WORKS', title: 'Raid beaten off', color: '#9ff0c0', time: 7, text: `All ${WORKS.waves} waves are down: the ${this.name(s)} stays stopped.` },
      `The raid is beaten off: the ${this.name(s)} stays stopped`, '#9ff0c0');
    g.sfx.crate();
    g.save();
  }

  // Завод отбит машинами: он снова работает, ядра и охрана на месте, турели игрока у стен и внутри снесены.
  capture(s) {
    const g = this.game, pct = this.share(s.belt);
    this.stopped.delete(s.key);
    this.threat = null;
    if (this.cur?.key === s.key) this.cur = null;
    for (const [x, y, z] of g.gen.worksPlan(s).cores) this.set(x, y, z, B.WORKS_CORE);
    let lost = 0;
    for (const e of [...g.factory.ents.values()]) {
      if (e.kind !== 'turret' || this.dist(s, e.x + 0.5, e.z + 0.5) > WORKS.near) continue;
      g.factory.remove(e.x, e.y, e.z);
      this.set(e.x, e.y, e.z, B.AIR);
      lost++;
    }
    const text = `The ${this.name(s)} runs again: its guards and assembly cores are back${lost ? `, and ${lost > 1 ? `${lost} of your turrets there are` : 'your turret there is'} destroyed` : ''}. The alarm of the ${BELTS[s.belt]} builds ${pct}% faster again.`;
    g.card({ kicker: 'MACHINE WORKS', title: 'Works recaptured', color: '#ff8a7a', time: 8, text }, `The ${this.name(s)} is recaptured: the alarm of the ${BELTS[s.belt]} builds ${pct}% faster again`, '#ff8a7a');
    g.sfx.mobAlert(0);
    g.save();
  }

  // Строка для карты: что сейчас с заводом под угрозой ({ text, s }) или null.
  status() {
    const t = this.threat, s = t && this.site(t.key);
    if (!s) return null;
    if (t.phase === 'warn') return { s, text: t.delay >= 0 ? `RAID IN ${mmss(t.delay)}` : `ATTACK IN ${mmss(t.left)}` };
    if (t.phase === 'gap') return { s, text: `WAVE ${t.wave + 1}/${WORKS.waves} IN ${mmss(t.t)}` };
    return { s, text: `WAVE ${t.wave}/${WORKS.waves} · ${t.n} LEFT` };
  }

  // Что лежит в тайнике завода: [[предмет, сколько]] и деталь оружия { id, grade }. rnd — число 0..1 по месту тайника.
  loot(s, rnd) {
    const belt = Math.min(s.belt, AMMO.length - 1), guns = PARTS[belt];
    const got = [[AMMO[belt], 30 + Math.floor(rnd() * 31)], rnd() < 0.5 ? ['grenade', 2 + Math.floor(rnd() * 2)] : ['bandage', 2 + Math.floor(rnd() * 3)]];
    const part = `${SLOTS[Math.floor(rnd() * SLOTS.length)]}_${guns[Math.floor(rnd() * guns.length)]}`;
    return { got: got.filter(([id]) => ITEMS[id]), part: ITEMS[part] ? { id: part, grade: 1 + (rnd() < 0.35 ? 1 : 0) + (rnd() < 0.1 ? 1 : 0) } : null };
  }
}
