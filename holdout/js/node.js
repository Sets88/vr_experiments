import { quarter, NODE, onPlaces, toWorldX, toWorldZ } from './citygen.js';
import { planBuilding } from './bldgen.js';
import { RCFG, coreUnit } from './robots.js';
import { QUARTER, floorY } from './consts.js';

// Узел (стадия 7): последний поход. Башня машин посередине центра (citygen NODE): квартиры-лабиринт, на постах —
// часовые центра, на пяти этажах — ядра (robots.js nodeSpawns). Перед башней — директор центра: пока он цел,
// ядра под щитом (env.shielded). Первое разбитое ядро поднимает штурм: три волны машин с улиц вокруг квартала
// (Robots.wave), следующая — когда прежняя выбита или прошло RCFG.node.gap секунд. Все пять ядер — развязка:
// приказов больше никто не отдаёт, машины города глохнут (Robots.quiet), выжившие говорят, что дальше.
//
// Состояние — в save.node: { wave — какая волна идёт (0 — штурма нет), t — до следующей, tag, ended, day }.
// Разбитые ядра — это убитые машины (save.robots.dead), их не нужно хранить отдельно.

export const NODE_FAR = 140;      // ушёл от Узла дальше — штурм кончается (волны остаются на улицах)

const coreCache = new Map();
onPlaces(() => coreCache.clear());
// Ядра Узла: [{ id — машины, f — этаж, x, y, z }] по зерну.
export function nodeCores(seed) {
  if (coreCache.has(seed)) return coreCache.get(seed);
  const b = quarter(seed, NODE.qx, NODE.qz).buildings.find((x) => x.use === 'node'), out = [];
  if (b) {
    const plan = planBuilding(b, seed);
    for (const u of plan.units) if (coreUnit(u)) {
      const cu = (u.u0 + u.u1) / 2, cv = (u.v0 + u.v1) / 2;
      out.push({ id: `core:${u.key}`, f: u.f, num: u.num, x: toWorldX(b, cu, cv), y: floorY(u.f), z: toWorldZ(b, cu, cv) });
    }
    out.sort((a, c) => a.f - c.f);
  }
  coreCache.set(seed, out);
  return out;
}
// Вход в Узел (середина лица башни, у первого подъезда) — для карты и цели. { x, z } или null.
export function nodeDoor(seed) {
  const b = quarter(seed, NODE.qx, NODE.qz).buildings.find((x) => x.use === 'node');
  return b ? { x: toWorldX(b, b.L / 4, b.D + 1), z: toWorldZ(b, b.L / 4, b.D + 1) } : null;
}

// Что стало с выжившими: строки эпилога по тому, чьи дела доведены до конца (npc.js JOBS).
export function epilogue(folk) {
  const done = (id) => folk.state(id) === 'done', rows = [];
  rows.push(done('t3') ? 'Vera and Tomas walk to the market in daylight. Nobody stops them.' : 'In the quiet blocks the patrols stand where they stood when the tone stopped.');
  rows.push(done('i3') ? 'Ines climbs the Glass mile tower and turns the relay on again — for people this time.' : 'The relay on the Glass mile tower hums to nobody.');
  rows.push(done('m3') ? 'Marek reads the last order off the drive: HOLD. There is no one left to send the next.' : 'The directors\' copies of the orders go stale, night after night.');
  rows.push(done('h3') ? 'Hollis lets the furnaces go out. In a week the smog over Foundry row thins to a haze.' : 'The furnaces of Foundry row burn down by themselves.');
  return rows;
}

export class NodeRun {
  constructor(g) {
    this.g = g;
    const s = g.save.node = g.save.node || {};
    s.wave = 0;      // посреди волны из игры не выходят: после загрузки штурм начнётся заново со следующим ядром
    if (s.ended) g.robots.quiet = true;
  }
  get s() { return this.g.save.node; }
  // Сколько ядер разбито и сколько всего.
  count() { const all = nodeCores(this.g.seed), dead = this.g.robots.dead; return { broken: all.filter((c) => dead.has(c.id)).length, all: all.length }; }
  // Щит ядер: держится, пока цел директор центра.
  shielded() { return !(this.g.save.bosses && this.g.save.bosses.director4); }
  near() { const b = this.g.body, c = NODE.qx * QUARTER, z = NODE.qz * QUARTER; return Math.hypot(b.x - c, b.z - z) < NODE_FAR; }

  // Машина убита (game.event 'kill').
  killed(r) {
    const g = this.g, s = this.s;
    if (r.kind === 'director4') { g.hud.card({ title: 'The Hub director is down', color: '#ff4adf', rows: ['The shield over the cores of the Node is gone.', 'Five cores, on five floors. Each one you break, the Hub calls for help.'], foot: 'MAP — the cores are marked' }, 9); g.sfx.done(); return; }
    if (!r.d.core) return;
    const { broken, all } = this.count();
    g.dirty = true;
    if (broken >= all) { this.end(); return; }
    g.sfx.done();
    g.hud.toast(`Core ${broken} of ${all} broken. ${s.wave ? 'The Hub sends more.' : 'The Hub calls for help — machines are coming.'}`, 6);
    if (!s.wave) this.start();
  }

  start() {
    const s = this.s;
    s.wave = 0; s.t = 0; s.tag = `nw${Date.now() % 1e6}_`;
    this.next();
  }
  next() {
    const g = this.g, s = this.s, W = RCFG.node.waves;
    if (s.wave >= W.length) { s.wave = 0; return; }
    const n = W[s.wave++], made = g.robots.wave(`${s.tag}${s.wave}`, n);
    s.t = RCFG.node.gap;
    g.sfx.spotted(1);
    g.hud.toast(`Wave ${s.wave} of ${W.length}: ${made} machines from the streets`, 5);
  }

  // Каждые полсекунды (game.tick): волны штурма.
  step(dt) {
    const g = this.g, s = this.s;
    if (!s.wave || s.ended) return;
    if (!this.near() || g.deadT > 0) { s.wave = 0; g.hud.toast('You left the Node — the assault is over. The cores you broke stay broken.', 6); return; }
    const left = g.robots.waveLeft(`${s.tag}${s.wave}`);
    s.t -= dt;
    if (left === 0 || s.t <= 0) {
      if (s.wave >= RCFG.node.waves.length) { if (left === 0) { s.wave = 0; g.sfx.done(); g.hud.toast('The last wave is down. Break the remaining cores before the Hub sends more.', 6); } return; }
      this.next();
    }
  }
  // Подпись под картой и на табло: что сейчас со штурмом.
  line() {
    const s = this.s;
    if (s.ended) return '';
    if (s.wave) return `◆ Node assault — wave ${s.wave}/${RCFG.node.waves.length} · ${this.g.robots.waveLeft(`${s.tag}${s.wave}`)} left`;
    return '';
  }

  end() {
    const g = this.g, s = this.s;
    s.ended = true; s.day = Math.floor(g.needs.t / 24); s.wave = 0;
    g.robots.quiet = true;
    for (const r of g.robots.list) if (!r.dead && r.state === 'alert') { r.state = 'back'; r.meter = 0; }
    g.people.folk.learn('end');
    g.sfx.done();
    g.hud.card({ title: 'The Node is silent', color: '#c77dff', rows: ['The last core goes dark. No orders come over the radio any more.', 'The machines stand where the last order left them.'], foot: 'QUEST in the menu, JOURNAL — what becomes of everyone' }, 16);
    g.dirty = true; g.ui.dirty = true;
    g.store(true);
  }
}
