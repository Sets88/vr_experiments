import * as THREE from 'three';
import { CFG } from './config.js';

// Сетевая игра: что делать с сообщениями других игроков. Правила — в game.js; здесь только разбор.
// Каждый обработчик получает игру g, данные d и игрока o, от которого пришло сообщение.
//
// Кто что говорит:
//   хост → всем     round, npcs, nshot, gren, mine+, boom, wall, nhit, sheal, pk+, pk-, ht+, ht-, zap, clear, cards, slow, over;
//                   stab — одному игроку;
//   гость → хосту   hit, land, breq, mhit, bhit, take, bolt, down, picked, skill;
//   любой → всем    shot, pgren, phit, dzap.
// Сеанс (multi.js) следит, чтобы слова хоста принимались только от хоста, а просьбы к хосту — только хостом.

export const HOST_SAYS = new Set([
  'round', 'npcs', 'nshot', 'gren', 'mine+', 'boom', 'wall', 'nhit', 'sheal', 'pk+', 'pk-', 'ht+', 'ht-', 'zap', 'clear', 'cards', 'slow', 'over', 'stab',
]);
export const HOST_HEARS = new Set(['hit', 'land', 'breq', 'mhit', 'bhit', 'take', 'bolt', 'down', 'picked', 'skill']);

const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const clampDmg = (d) => Math.min(Math.max(Number(d) || 0, 0), 12);
const EFFECT_WORDS = { blind: ['BLINDED', '#b48cff', 0.8], ice: ['FROZEN', '#d6f1ff', 0.8] };
// хозяин стрелы или гранаты врага, которого у меня (уже) нет
const SOMEONE = { id: -1 };

export const handlers = {
  // ------------------------------------------------------------ хост → всем

  // Новый раунд: та же карта по зерну (с тем же модификатором раунда), моё место на ней.
  round(g, d) {
    g._autoPick();   // не успел выбрать карту — она берётся сама
    g.hooks.settings?.(d.size, d.diff);
    g.rule = d.rule;
    g.level = d.level;
    if (d.fresh) g._fresh();
    g.score = d.score;
    g.hpMul = Math.min(Math.max(Number(d.hp) || 1, 1), 1 + (CFG.maxPlayers - 1) * Math.max(CFG.coopHpPerPlayer, 0));
    g._reset();
    g._map(d.seed, CFG.mods.some((m) => m.id === d.mod) ? d.mod : null);
    const s = g.world.spawn;
    g._begin(d.spawns[g.net.id] || [s.x, s.z, s.yaw]);
  },

  // Враги: состав раунда (intro) или подмога босса.
  npcs(g, d) {
    const added = [];
    for (const [id, kind, champ, x, z, yaw] of d.list) {
      if (!g.npc(id)) added.push(g._addNpc(kind, x, z, !!champ, id, yaw));
    }
    if (d.intro) g._intro();
    else g._backup(g.npcs.find((n) => n.alive && n.spec.summon), added);
  },

  // Враг выстрелил.
  nshot(g, d) {
    const n = g.npc(d.n);
    g.arrows.spawn(_a.fromArray(d.p), _b.fromArray(d.v), n || SOMEONE);
    if (n) n.tdraw = n.draw = 0;
    if (n?.spec.snipe) g.sfx.snipe(Math.max(0.25, g.arrows.volumeAt(_a)));
    else g.sfx.twang(g.arrows.volumeAt(_a) * 0.8);
  },

  // Шаман вылечил соседа.
  sheal(g, d) {
    const n = g.npc(d.n);
    if (!n || !n.alive) return;
    n.setHp(Math.min(Math.max(Number(d.hp) || 1, 1), n.maxHp));
    g._healFx(g.npc(d.s), n);
  },

  // Враг бросил гранату.
  gren(g, d) {
    const n = g.npc(d.n);
    g.grenades.spawn(_a.fromArray(d.p), _b.fromArray(d.v), n || SOMEONE).uid = d.u;
    if (n) {
      n.tdraw = n.draw = 0;
      n.throwT = 0.3;
    }
    g.sfx.toss(g.arrows.volumeAt(_a));
  },

  // Летун сбросил мину.
  'mine+'(g, d) {
    const m = g.mines.drop(d.p[0], d.p[1], d.p[2]);
    if (m) m.uid = d.u;
    g.sfx.mineDrop(g.arrows.volumeAt(_a.fromArray(d.p)));
  },

  // Взрыв: гранаты (g — её номер), мины (m), бочки (b — номер её стены) или взрывной стрелы игрока.
  boom(g, d) {
    if (d.g) {
      const gr = g.grenades.pool.find((x) => x.live && x.uid === d.g);
      if (gr) g.grenades.remove(gr);
    }
    if (d.m) {
      const m = g.mines.live.find((x) => x.uid === d.m);
      if (m) g.mines.remove(m);
    }
    if (d.b) {
      const b = g.barrels.byId(d.b);
      if (b) g._dropBarrel(b);
    }
    let owner;
    if (d.o === 'mine' || d.o === 'barrel') owner = d.o;
    else if (d.o === g.net.id) owner = 'player';
    else owner = (typeof d.o === 'string' ? g.other(d.o) : g.npc(d.o)) || SOMEONE;
    g.grenades.blast(_a.fromArray(d.p), owner, d.r);
  },

  // Стрела выбила кусок прочности из стены.
  wall(g, d) {
    const w = g.world.byId(d.w);
    if (w) g._chip(w, d.d, _a.fromArray(d.p));
  },

  // Враг ранен или убит.
  nhit(g, d) {
    g.score = d.sc;
    const n = g.npc(d.n);
    if (n) {
      const was = n.alive;
      n.setHp(d.hp);
      g._hitRows(n, d);
      if (d.c === 1 && d.by === g.net.id) g.sfx.hit();
      if (was && d.hp <= 0 && d.by === g.net.id) g._myKill();
    }
    g._hud();
  },

  'pk+'(g, d) {
    g.spawnPickup(d.id, d.x, d.z, d.u);
  },

  // Вещь подобрана: by — кем (никем — пропала сама).
  'pk-'(g, d) {
    const p = g.pickups.find((x) => x.uid === d.u);
    if (p) g._collect(p, d.by === g.net.id, !d.by);
  },

  'ht+'(g, d) {
    g._spawnHeart({ x: d.x, z: d.z }, d.u);
  },

  // Сердечко взято: игроком (by), врагом (n) или пропало само.
  'ht-'(g, d) {
    const h = g.hearts.find((x) => x.uid === d.u);
    if (!h) return;
    if (d.by === g.net.id) g.takeHeart(h, null);
    else if (d.by) g.takeHeart(h, g.other(d.by) || { isPlayer: true });
    else if (d.n !== undefined && g.npc(d.n)) g.takeHeart(h, g.npc(d.n));
    else g._removeHeart(h);
  },

  // Молния ударила во врага (урон придёт следом, в nhit).
  zap(g, d) {
    g._strike(d.p[0], d.p[1], d.p[2], d.by === g.net.id, d.s);
  },

  clear(g, d) {
    g.mode = 'cleared';
    g.score = d.sc;
    g._cleared(d.x, d.z);
    g._hud();
  },

  // Раунд зачищен, добыча роздана: каждый выбирает карту усиления (b — в раунде был босс).
  cards(g, d) {
    if (g.mode === 'cleared' || g.mode === 'play') g._offer(!!d.b);
  },

  // Кто-то из игроков замедлил время — на t секунд, у всех.
  slow(g, d) {
    g._slow(Math.min(Number(d.t) || 0, 30));
  },

  over(g, d) {
    g._ended(d);
  },

  // Враг ударил меня ножом (достал ли — решаю я).
  stab(g) {
    if (g.mode === 'play' && g.me?.alive && g.graceT <= 0) g._playerHit();
  },

  // ----------------------------------------------------------- гость → хосту

  // Стрела гостя попала во врага.
  hit(g, d, o) {
    const n = g.npc(d.n);
    if (!n?.alive || g.mode !== 'play') return;
    // q — стрела бесшумная; k — это удар рукой: на сколько и куда отбросить (не дальше 6 м)
    const k = Array.isArray(d.k) && Math.hypot(d.k[0], d.k[1]) <= 6 ? d.k : null;
    g._npcHit(n, clampDmg(d.d), !!d.h, { x: d.x, z: d.z }, o.id, d.e === 'blind' || d.e === 'ice' ? d.e : '', { q: d.q, k });
  },

  // Стрела гостя воткнулась: урон стене (w — её номер, 0 — попала в землю) и шум для врагов рядом.
  land(g, d) {
    _a.fromArray(d.p);
    if (d.w) g._wallOp(d.w, d.d, _a);
    if (!d.q) g._heard(_a, { x: d.f[0], z: d.f[1] });   // q — стрела бесшумная
  },

  // Взрывная стрела (или граната) гостя взорвалась: d.d — урон врагам.
  breq(g, d, o) {
    g._boom(_a.fromArray(d.p), o, d.r, null, clampDmg(d.d));
  },

  // Стрела гостя попала в мину.
  mhit(g, d) {
    const m = g.mines.live.find((x) => x.uid === d.u);
    if (m) g._detonate(m);
  },

  // Стрела гостя попала в бочку.
  bhit(g, d) {
    const b = g.barrels.byId(d.w);
    if (b) g._popBarrel(b.wall);
  },

  // Гость дошёл до вещи (u) или сердечка (h). Кто первый, того и вещь.
  take(g, d, o) {
    if (d.u) {
      const p = g.pickups.find((x) => x.uid === d.u);
      if (!p) return;
      g._cast('pk-', { u: p.uid, by: o.id });
      g._collect(p, false);
    } else {
      const h = g.hearts.find((x) => x.uid === d.h);
      if (h) g.takeHeart(h, o);
    }
  },

  // Гость подобрал молнию или вызвал её навыком (тогда d.n — в кого).
  bolt(g, d, o) {
    g._lightning(o.id, d ? g.npc(d.n) : null);
  },

  // Гость выбыл.
  down(g, d, o) {
    o.down = true;
    o.alive = false;
    g._checkOver();
  },

  // Гость выбрал карту усиления; st — его заметность (её учитывают враги, а они живут у хоста).
  picked(g, d, o) {
    o.stealth = Math.min(Math.max(Number(d?.st) || 0, -20), CFG.perkCaps.stealth);
    // отказался от карты при полном здоровье — очки в общий счёт (не больше, чем бывает за отказ)
    if (d?.pts > 0 && g.mode === 'pick' && !o.picked) g.score += Math.min(Number(d.pts) || 0, g._pts(CFG.cardSkipScore * (g.level + 1)));
    o.picked = true;
    g._checkPicked();
  },

  // Навык гостя, который действует на врагов: замедление времени, ледяная волна.
  skill(g, d) {
    if (g.mode !== 'play') return;
    if (d.id === 'slowmo') g._slowmo(Math.min(Math.max(Number(d.t) || 0, 0), 30));
    else if (d.id === 'nova') g._nova(Number(d.x) || 0, Number(d.z) || 0, Math.min(Math.max(Number(d.r) || 0, 0), 40));
  },

  // ------------------------------------------------------------ любой → всем

  // Игрок выстрелил.
  shot(g, d, o) {
    const a = g.arrows.spawn(_a.fromArray(d.p), _b.fromArray(d.v), o, d.t);
    a.dmg = d.d;
    a.pierce = !!d.x;   // «Ghost Arrows»: обычная стрела проходит сквозь стены
    g.sfx.twang(g.arrows.volumeAt(_a) * 0.8, 0.8);
  },

  // Игрок бросил гранату (навык): показать её. Взорвёт её он сам — через хоста.
  pgren(g, d, o) {
    g.grenades.spawn(_a.fromArray(d.p), _b.fromArray(d.v), o);
    g.sfx.toss(g.arrows.volumeAt(_a));
  },

  // В игрока o попала чья-то стрела (или взрыв её); если моя — мне об этом надпись и звук.
  // d.d — сколько сердечек снято, d.h — в голову; d.duel — это дуэль (иначе кооператив: попадание только
  // изображено); d.e — что стрела сделала с ним сверх урона (ослепила, заморозила).
  phit(g, d, o) {
    if (d.by !== g.net.id) return;
    const at = _a.copy(o.head).setY(o.head.y + 0.45);
    const extra = EFFECT_WORDS[d.e] ? [EFFECT_WORDS[d.e]] : [];
    if (d.d > 0) {
      g._stack(at, [[d.h ? 'HEADSHOT!' : 'HIT!', '#ffe14d', 1.2], [`−${d.d} ♥`, '#ffffff', 0.85], ...extra]);
      if (d.h) g.sfx.headshot();
      else g.sfx.hit();
      g.hooks.haptic?.(d.h ? 0.9 : 0.7, d.h ? 140 : 120);
    } else if (d.duel) {
      // раунд «только в голову»: стрела в тело сердечек не сняла
      g._stack(at, [['HEAD ONLY', '#aab4c0', 0.9], ...extra]);
    } else {
      g.fx.popup('FRIENDLY FIRE', at, '#ffc37a', 0.9);
    }
  },

  // Дуэль: молния противника — в меня.
  dzap(g, d) {
    if (d.to !== g.net.id || !g.me) return;
    const h = g.me.head;
    g._strike(h.x, 0, h.z, true);
    if (g.mode === 'play' && g.me.alive) g._playerHit(CFG.duelBoltDamage);
  },
};
