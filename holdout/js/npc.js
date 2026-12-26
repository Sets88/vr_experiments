import { rng, hash } from './rnd.js';
import { quarter, footprint, groundBase, inDistrict, cacheHouse, specials, toWorldX, toWorldZ, DISTRICT, AVENUE_Z, QUARTER, zoneOf, blockedAt, onPlaces } from './citygen.js';
import { planBuilding, furnishUnit } from './bldgen.js';
import { FURN } from './furn.js';
import { verdict } from './shelter.js';
import { floorY } from './consts.js';
import { ITEMS, QITEMS } from './items.js';
import { BLUEPRINTS } from './craft.js';

// Выжившие: кто, где живёт, что просит, чем платит и чем торгует. Чистый модуль — проверяется в node.
//
// В городе трое. Каждый живёт в обычной квартире, уже обжитой: окна заколочены, машин внутри нет, дверь не
// заперта. Квартира выбирается по зерну (havens) и в плане дома помечена (Town.plan в citymesh.js): там не
// появляются машины, мебель пуста, убежищем её не объявить. Выдаёт выжившего примета: дым над крышей днём, знак
// краской у подъезда, свет в окне ночью.
//
// У каждого три задания по порядку — принести (fetch), найти вещь в здании (find), зачистить место (clear); за
// каждое — награда, и последнее ведёт к следующему выжившему. Сюжет — в разговорах (talk.js): откуда машины, что
// говорит с ними по ночам и почему игроку надо в деловой район. Состояние — save.npc, класс Folk.

export const FOLK = {
  vera: {
    name: 'Vera', zone: 0, rows: [-1, -2], span: 1, sign: 'smoke', look: { coat: 0x7a4f3a, trousers: 0x3a3f4a, hair: 0xb9b6ae, skin: 0xd9b08c, scarf: 0x8a3a3a },
    about: 'Keeps a stove going in a boarded-up flat. Was the district nurse.',
    signText: 'smoke over the roof by day',
  },
  tomas: {
    name: 'Tomas', zone: 0, rows: [-4], span: 2, sign: 'paint', look: { coat: 0x4f5a3a, trousers: 0x2b2d31, hair: 0x3a2a1f, skin: 0xc49a76, scarf: 0xd9b23c },
    about: 'Lives by the avenue with a radio that still works. Trades in tools and rounds.',
    signText: 'a white ring painted by the entrance',
  },
  ines: {
    name: 'Ines', zone: 1, rows: [-6, -5], span: 2, sign: 'light', look: { coat: 0x2f4f6a, trousers: 0x2b2d31, hair: 0x1c1d20, skin: 0xa8784f, scarf: 0xd9772e },
    about: 'Was an engineer at the relay company. Watches the Old market from an upper floor.',
    signText: 'a lit window at night',
  },
  // стадия 6: дальние районы
  marek: {
    name: 'Marek', zone: 2, rows: [-9, -8], span: 2, sign: 'light', look: { coat: 0x2b2d31, trousers: 0x3a3f4a, hair: 0x8a8f96, skin: 0xd9b08c, scarf: 0x3f7fa8 },
    about: 'Ran the night shift in the server halls. Lives low in a tower with the lifts dead, and reads what the machines say to each other.',
    signText: 'a lit window at night',
  },
  hollis: {
    name: 'Hollis', zone: 3, rows: [-12, -11], span: 2, sign: 'smoke', look: { coat: 0x5a3f2a, trousers: 0x2b2d31, hair: 0x2a1f18, skin: 0x8a5a3c, scarf: 0xd96a2a },
    about: 'A caster from the foundry. Breathes through a rag and keeps a furnace going in a workshop flat.',
    signText: 'smoke over the roof by day',
  },
};
export const WHO = Object.keys(FOLK);

// ----------------------------------------------------------------------------------------------- где живут

const havenCache = new Map();
onPlaces(() => { havenCache.clear(); placeCache.clear(); });
// Укрытия: Map who → { who, qx, qz, bid, key, f, num }. Квартира не на первом этаже (если в доме есть второй), не
// сгоревшая, не магазин, с входной дверью, не в доме с тайником и не в здании с назначением; у каждого свой дом.
export function havens(seed) {
  let m = havenCache.get(seed);
  if (m) return m;
  if (havenCache.size > 8) havenCache.clear();
  m = new Map();
  const c = cacheHouse(seed), taken = new Set();
  WHO.forEach((who, k) => {
    const F = FOLK[who], r = rng(hash(seed, k, 0x5e1f)), cells = [];
    for (const qz of F.rows) for (let qx = -F.span; qx <= F.span; qx++) if (inDistrict(qx, qz) && !(qx === 0 && qz === 0)) cells.push([qx, qz]);
    r.shuffle(cells);
    // сначала дома в два этажа и выше (свет в окне виден с улицы, дым — над крышей), потом любые
    for (const tall of [true, false]) {
      for (const [qx, qz] of cells) {
        if (m.has(who)) break;
        const bs = quarter(seed, qx, qz).buildings.filter((b) => !b.use && !taken.has(b.id) && !(qx === c.qx && qz === c.qz && b.n === c.n) && (!tall || b.floors >= 2));
        for (const b of r.shuffle(bs)) {
          const plan = planBuilding(b, seed);
          const ok = plan.units.filter((u) => u.kind !== 'shop' && u.state !== 'burnt' && u.entry && verdict(u).ok && (b.floors < 2 || u.f >= 1) && u.f <= 2);
          if (!ok.length) continue;
          const u = ok[r.int(ok.length)];
          m.set(who, { who, qx, qz, bid: b.id, key: u.key, f: u.f, num: u.num });
          taken.add(b.id);
          break;
        }
      }
    }
  });
  havenCache.set(seed, m);
  return m;
}
// Чьё укрытие в доме bid: [who, key] или null.
export function havenIn(seed, bid) { for (const h of havens(seed).values()) if (h.bid === bid) return h; return null; }

// Где выживший стоит в своей квартире (по плану дома): в самой большой комнате, на свободном от мебели месте
// поближе к трети пути от середины к двери; yaw — лицом к двери комнаты.
export function standAt(plan, unit) {
  const b = plan.b;
  let room = unit.rooms[0];
  for (const m of unit.rooms) if ((m.i.u1 - m.i.u0) * (m.i.v1 - m.i.v0) > (room.i.u1 - room.i.u0) * (room.i.v1 - room.i.v0)) room = m;
  const ri = unit.rooms.indexOf(room), I = room.i, cu = (I.u0 + I.u1) / 2, cv = (I.v0 + I.v1) / 2;
  const d = unit.doors.find((x) => x.a === ri || x.b === ri) || unit.entry, du = d.ax === 'u' ? d.p : d.c, dv = d.ax === 'u' ? d.c : d.p;
  const want = [cu + (du - cu) * 0.35, cv + (dv - cv) * 0.35];
  // мебель комнаты (то, во что упираются) и полоса перед каждой дверью
  const rects = [];
  for (const it of furnishUnit(plan, unit)) {
    const def = FURN[it.id];
    if (!def || !def.solid || it.room !== ri) continue;
    const hw = ((it.rot & 1) ? def.d : def.w) / 2, hd = ((it.rot & 1) ? def.w : def.d) / 2;
    rects.push([it.u - hw, it.u + hw, it.v - hd, it.v + hd]);
  }
  for (const x of unit.doors) if (x.a === ri || x.b === ri) rects.push(x.ax === 'u' ? [x.p - x.w / 2, x.p + x.w / 2, x.c - 0.9, x.c + 0.9] : [x.c - 0.9, x.c + 0.9, x.p - x.w / 2, x.p + x.w / 2]);
  const R = 0.36;
  let best = null, bd = Infinity;
  for (let u = I.u0 + R; u <= I.u1 - R; u += 0.1) for (let v = I.v0 + R; v <= I.v1 - R; v += 0.1) {
    if (rects.some((q) => u > q[0] - R && u < q[1] + R && v > q[2] - R && v < q[3] + R)) continue;
    const dd = Math.hypot(u - want[0], v - want[1]);
    if (dd < bd) { bd = dd; best = [u, v]; }
  }
  const [u, v] = best || [cu, cv];
  const x = toWorldX(b, u, v), z = toWorldZ(b, u, v), fx = toWorldX(b, du, dv) - x, fz = toWorldZ(b, du, dv) - z;
  return { x, y: floorY(unit.f), z, yaw: Math.atan2(-fx, -fz), room: ri };
}

// ----------------------------------------------------------------------------------------------- задания

// Задание выжившего. kind: fetch — принести need; find — вещь item лежит в здании вида use (роль role, место tag:
// 'shelf' — пол склада за стальной дверью, 'desk' — стол конторы, 'safe' — сейф); clear — машины guards стоят
// у места (site: квартал рядом с укрытием, dz — сдвиг по рядам); convoy — уничтожить тягач любого конвоя; sab —
// взорвать постройку машин site (sabotage.js); сделанное раньше, чем попросили, засчитывается. after — какие задания до этого. reward — список:
// [вещь, сколько] | { gun, g } — ствол грейда g | { bp: 'any' } — чертёж, которого ещё нет | { flag } — умение или
// знание (radio — можно строить радио, routes — пути патрулей на карте) | { know } — выживший на карте |
// { stash } — метка чужого тайника.
export const JOBS = {
  v1: {
    who: 'vera', kind: 'fetch', need: { cloth: 4, tape: 2 }, title: 'Patch Vera\'s roof',
    ask: 'The roof over the kitchen lets the rain in, and wet plaster is the first thing they hear falling. Four pieces of cloth and two rolls of tape, and I can patch it.',
    remind: 'Cloth and tape. Wardrobes, bathrooms, garages.', thanks: 'That will hold till spring. Take these — I have more bandages than patients.',
    reward: [['medkit', 1], ['bandage', 2]],
  },
  v2: {
    who: 'vera', kind: 'clear', site: { dz: 0, near: 1 }, guards: ['crawler', 'crawler', 'crawler'], title: 'Crawlers in the next yard', after: ['v1'],
    ask: 'Three crawlers have dug in the next yard. At night they come to my door and listen. Make them stop listening.',
    remind: 'The yard is marked on your map. Three of them.', thanks: 'Quiet tonight, then. The woman from the third floor kept a stash in her garage before she left — it is yours, I marked it. And go and see Tomas, by the avenue. He paints a white ring by his door.',
    reward: [{ stash: 'v2' }, { know: 'tomas' }],
  },
  v3: {
    who: 'vera', kind: 'find', item: 'q:insulin', use: 'pharmacy', role: 'pharm', tag: 'shelf', title: 'Insulin from the pharmacy', after: ['v2'],
    ask: 'Across the avenue there is a pharmacy. In its storeroom, in a cold box, insulin. Not for me — for a boy two streets over whose mother still comes to my door. The storeroom key hangs somewhere in that building.',
    remind: 'The pharmacy on the Old market. Storeroom, cold box.', thanks: 'You went over there for a stranger. Here — my husband\'s revolver. He never fired it. It is a good one. He walked to the centre the first winter and did not come back.',
    reward: [{ gun: 'revolver', g: 2 }, ['ammo9', 12]],
  },
  t1: {
    who: 'tomas', kind: 'fetch', need: { electronics: 3, wire: 4 }, title: 'Parts for Tomas\'s radio',
    ask: 'My set is dying. Three handfuls of electronics and four lengths of copper wire, and I will show you how to build one of your own.',
    remind: 'Electronics — televisions, washers, cash registers. Wire — anything with a cord.', thanks: 'Listen. Every night at three, a carrier tone — and after it the patrols change. With a set of your own you will hear it, and people asking for help. Build it at home.',
    reward: [{ flag: 'radio' }, ['ammo9', 12]],
  },
  t2: {
    who: 'tomas', kind: 'clear', site: { dz: 0, near: 1, row: true }, guards: ['sentry', 'sentry', 'crawler'], title: 'The post by the crossing', after: ['t1'],
    ask: 'Two sentries stand in the yard by the crossing and watch the avenue. Nobody crosses while they stand. Take them down and I will show you where the patrols walk.',
    remind: 'The yard by the crossing — on your map.', thanks: 'Here — I have walked these streets for three winters. Every patrol route is on your map now. Use the gaps.',
    reward: [{ flag: 'routes' }, ['ammo9j', 10]],
  },
  t3: {
    who: 'tomas', kind: 'find', item: 'q:notebook', use: 'station', role: 'duty', tag: 'desk', title: 'A constable\'s notebook', after: ['t2'],
    ask: 'My brother was a constable. The first winter he went into the police station to get rifles for us. He wrote everything down — the notebook will be on the desk in the duty room. I want to know what he found.',
    remind: 'The police station on the Old market: the duty room, the office desk.', thanks: '"The orders come over the relay. The towers on the Glass mile." He knew. There is a woman on the market, Ines — she worked for the relay company. Her window is the only lit one at night. Take his carbine, he would want it used.',
    reward: [{ gun: 'carbine', g: 2 }, { know: 'ines' }], learn: 'relay',
  },
  // стадия 8: подрывное дело
  t4: {
    who: 'tomas', kind: 'convoy', title: 'Stop a convoy', after: ['t3'],
    ask: 'Some days, after two, a column goes down the avenue: a slow hauler in the middle, guards around it. Everything they ever took from us left like that. Stop one. Not with a rifle — with a mine in the road and a charge you set off from a doorway.',
    remind: 'After two, along an avenue, on the north side. A radio set warns you the same morning. Their comm nodes know days ahead: stand by the box and listen.', thanks: 'I heard it from here. Three winters, and I have never heard one of theirs go up. Take this — my brother drew it, for a gun he never found. The police armory had one.',
    reward: [{ bp: 'gren' }, ['powder', 8], ['primer', 8]],
  },
  i1: {
    who: 'ines', kind: 'fetch', need: { water: 4, can: 3 }, title: 'Supplies for Ines',
    ask: 'I do not go down to the street any more — hunters live in the yard. Four bottles of water and three cans, and I will give you something I took from the gun shop before it fell.',
    remind: 'Water and tinned food. Diners and kitchens.', thanks: 'Thank you. A blueprint — I cannot use it, my hands shake too much now.',
    reward: [{ bp: 'any' }, ['gunparts', 2]],
  },
  i2: {
    who: 'ines', kind: 'clear', site: { dz: 0, near: 1 }, guards: ['warden', 'hunter', 'hunter'], title: 'The wardens\' yard', after: ['i1'],
    ask: 'A warden and two hunters keep the yard next to mine. Class one: armour. Lead will not do it — bring jacketed rounds or a steel blade.',
    remind: 'The yard is marked. A warden and two hunters.', thanks: 'That warden has been under my window for a year. Take the rifle — I kept it for whoever could use it.',
    reward: [{ gun: 'rifle', g: 3 }, ['ammo76j', 10]],
  },
  i3: {
    who: 'ines', kind: 'find', item: 'q:keycard', use: 'hotel', role: 'lobby', tag: 'safe', title: 'The relay keycard', after: ['i2'],
    ask: 'Our service crew lodged at the hotel. Their keycard for the Glass mile tower is in the office safe — the code will be on a note somewhere in the building.',
    remind: 'The hotel on the Old market: the safe in the office.', thanks: 'Lift B of the Glass mile tower. At the top is the relay every machine here listens to. Cut it, and they go deaf — long enough to reach the hub. That is where you go next.',
    reward: [{ flag: 'glass' }, { know: 'marek' }, ['medkit', 2], ['ammo76j', 10]], learn: 'glass',
  },
  // --- Стеклянная миля: Марек
  m1: {
    who: 'marek', kind: 'fetch', need: { electronics: 3, wire: 3, sheet: 1 }, title: 'A reader for Marek', after: [],
    ask: 'My drive reader burnt out. Three handfuls of electronics, three lengths of wire and a sheet of steel for the case — and I will start reading what the machines say to each other again.',
    remind: 'Electronics and wire — the server cabinets have plenty. Sheet steel — machine shops, or Ines trades it.', thanks: 'It reads. Take these — cored rounds, off a guard who will not need them. Steel cores: they go through plate.',
    reward: [['ammo9c', 12], ['ammo76c', 8]],
  },
  m2: {
    who: 'marek', kind: 'clear', site: { dz: 0, near: 1 }, guards: ['enforcer', 'enforcer'], title: 'The enforcers at the plaza', after: ['m1'],
    ask: 'Two enforcers stand on the plaza by my tower and breach any door they hear. Class two — jacketed rounds bounce off them. Cored rounds, from cover.',
    remind: 'The plaza is marked. Two enforcers.', thanks: 'I slept last night. Take the blueprint — I copied it off a drive months ago and never had a press to use it.',
    reward: [{ bp: 'core' }, ['sheet', 3]],
  },
  m3: {
    who: 'marek', kind: 'find', item: 'q:drive', use: 'servers', role: 'servers', tag: 'shelf', title: 'The relay drive', after: ['m2'],
    ask: 'In the server hall the machines keep a drive marked RELAY-B, in the locked machine room. Bring it and I will read you their orders — where they walk, and who tells them to.',
    remind: 'The server hall on the Glass mile: the machine room behind the steel door. The key hangs somewhere in the same building.', thanks: 'They copy the hub every night at three, and every district has a director that keeps the copy. And what they take, they carry to Foundry row and melt. There is a caster alive down there — Hollis, smoke over a workshop roof. Take a respirator: the smog kills slowly, then quickly.',
    reward: [{ know: 'hollis' }, ['mask', 1], ['filter', 4]], learn: 'orders',
  },
  // --- Литейный ряд: Холлис
  h1: {
    who: 'hollis', kind: 'fetch', need: { filter: 2, can: 3, water: 3 }, title: 'Supplies for Hollis', after: [],
    ask: 'My last filter goes black tonight. Two filter cartridges, and something to eat and drink — three of each. I will pay you in tungsten.',
    remind: 'Filters — the fuel depots, or a bench: cloth, chemicals, plastic. Cans and water.', thanks: 'Tungsten bars, from before. Rifle cases take a tungsten core — nothing else goes through the hulks.',
    reward: [['tungsten', 4], ['ammo76c', 6]],
  },
  h2: {
    who: 'hollis', kind: 'find', item: 'q:mould', use: 'foundry', role: 'melt', tag: 'shelf', title: 'The core mould', after: ['h1'],
    ask: 'In the foundry store, behind the steel door, the graphite mould for cores. With it, any press makes tungsten rounds. The machines guard it like a child.',
    remind: 'The foundry: the alloy store behind the steel door.', thanks: 'This is the one. Take the pattern — and I keep the mould, I have the furnace.',
    reward: [{ bp: 'tungsten' }, ['tungsten', 3]],
  },
  h3: {
    who: 'hollis', kind: 'clear', site: { dz: 0, near: 1 }, guards: ['hulk', 'tick', 'tick', 'tick'], title: 'The hulk in the yard', after: ['h2'],
    ask: 'A hulk and its ticks sit in the yard by my door. It throws grenades at anything that moves. Shoot the launcher off its shoulder first, then tungsten into the body.',
    remind: 'The yard is marked. A hulk and three ticks.', thanks: 'Quiet. First time in a year. The director of this row sits in its own yard to the north — red on your map. It is plated everywhere: take its nodes, weapon, sensor, power, one by one, and it opens up.',
    reward: [['ammo76t', 10], ['medkit', 2]], learn: 'director',
  },
  h4: {
    who: 'hollis', kind: 'fetch', need: { hubsteel: 2 }, title: 'Machine steel', after: ['h3'],
    ask: 'North of here the Hub begins — the city centre, rebuilt for machines. They cast their own steel there: black, it rings like a bell. Bring me two ingots and I will cut you a pattern for rounds that go through it.',
    remind: 'Machine steel — assembly halls in the Hub, or off the sentinels.', thanks: 'Machine steel over a tungsten needle. Here is the pattern — any press. And listen: in the middle of the Hub stands the Node. Five cores in it, on five floors — that is where the orders come from. Its director keeps a shield over them. Take the director first.',
    reward: [{ bp: 'pen4' }, ['ammo76p', 8]], learn: 'node',
  },
  h5: {
    who: 'hollis', kind: 'sab', site: 'm3', title: 'The depot on Foundry row', after: ['h4'],
    ask: 'There is a depot in this row: three posts under a steel roof, machines sleeping on the cables. Every convoy is fitted out in one of those. Bullets just ring on it. Bring charges — two well placed will do for all three.',
    remind: 'The depot is marked on your map. Three charging posts; a charge between two of them takes both.', thanks: 'The whole row went dark for a second. Did you see it? The next convoy will be half of one. Here — shaped, for the launcher. That pattern I never wanted to use on people.',
    reward: [{ bp: 'grenheat' }, ['grenheat', 2], ['tungsten', 3]],
  },
};
export const JOB_IDS = Object.keys(JOBS);
export const jobsOf = (who) => JOB_IDS.filter((id) => JOBS[id].who === who);

const placeCache = new Map();
// Где задание: find — { bid, key — помещение, tag, x, y, z — дверь здания с улицы, use }; clear — { qx, qz, x, y, z }.
export function jobPlace(seed, id) {
  const ck = `${seed}:${id}`;
  if (placeCache.has(ck)) return placeCache.get(ck);
  if (placeCache.size > 200) placeCache.clear();
  const J = JOBS[id];
  if (!J) return null;
  const h = havens(seed).get(J.who);
  let out = null;
  if (J.kind === 'find') {
    // здание нужного вида, ближайшее к укрытию просившего
    const list = specials(seed).filter((s) => s.use === J.use).sort((a, b) => Math.hypot(a.qx - h.qx, a.qz - h.qz) - Math.hypot(b.qx - h.qx, b.qz - h.qz) || (a.id < b.id ? -1 : 1));
    const s = list[0];
    if (s) {
      const plan = planBuilding(s.b, seed), u = plan.units.find((x) => x.use === J.role) || plan.units.find((x) => x.use);
      const e = u.entry, b = s.b, cu = e.ax === 'u' ? e.p : e.c - 1.4, cv = e.ax === 'u' ? e.c - 1.4 : e.p;
      out = { bid: s.b.id, key: u.key, tag: J.tag, use: J.use, x: toWorldX(b, cu, cv), y: floorY(0), z: toWorldZ(b, cu, cv) };
    }
  } else if (J.kind === 'clear') {
    out = J.site.qx !== undefined ? yardSpot(seed, J.site.qx, J.site.qz, hash(id.charCodeAt(0), id.charCodeAt(1))) : null;
    if (!out) {
      // соседний квартал того же ряда (или ряда dz), не сам квартал укрытия
      const r = rng(hash(seed, id.charCodeAt(0), id.charCodeAt(1), 0xc1ea));
      const cand = [];
      for (let dx = -J.site.near; dx <= J.site.near; dx++) for (let dz = J.site.row ? 0 : -1; dz <= (J.site.row ? 0 : 1); dz++) {
        const qx = h.qx + dx, qz = h.qz + dz + J.site.dz;
        if ((dx || dz) && inDistrict(qx, qz) && !(qx === 0 && qz === 0) && zoneOf(qz) === FOLK[J.who].zone) cand.push([qx, qz, Math.abs(dx) + Math.abs(dz) + r() * 0.5]);
      }
      cand.sort((a, b) => a[2] - b[2]);
      for (const [qx, qz] of cand) { out = yardSpot(seed, qx, qz, r.int(1e6)); if (out) break; }
    }
  }
  placeCache.set(ck, out);
  return out;
}

// Свободное место во дворе квартала (как у груза): не в доме, не в гараже, не у машин; охране вокруг — 5 м.
export function yardSpot(seed, qx, qz, salt) {
  const r = rng(hash(seed, qx, qz, salt, 0x7a2d)), q = quarter(seed, qx, qz);
  for (let t = 0; t < 60; t++) {
    const x = q.cx + r.range(-22, 22), z = q.cz + r.range(-22, 22);
    if (q.buildings.some((b) => { const f = footprint(b, 5.6); return x > f[0] && x < f[1] && z > f[2] && z < f[3]; })) continue;
    if (q.garages.some((g) => x > g.x0 - 5.2 && x < g.x1 + 5.2 && z > g.z0 - 5.2 && z < g.z1 + 5.2)) continue;
    if ((q.props || []).some((p) => Math.hypot(p.x - x, p.z - z) < 3.5) || blockedAt(q, x, z, 5)) continue;
    return { qx, qz, x: +x.toFixed(2), y: groundBase(x, z), z: +z.toFixed(2) };
  }
  return null;
}
// Где стоит i-я машина из k у места задания.
export function guardAt(site, i, k) {
  const a = (i / k) * Math.PI * 2 + 0.4, d = 2.6 + (i % 2) * 1.4;
  return { x: site.x + Math.cos(a) * d, z: site.z + Math.sin(a) * d, yaw: a };
}

// Вещи заданий find — для плана дома (Town.plan): [{ bid, key, tag, id }].
export function findMarks(seed) {
  const out = [];
  for (const id of JOB_IDS) { const J = JOBS[id]; if (J.kind !== 'find') continue; const p = jobPlace(seed, id); if (p) out.push({ bid: p.bid, key: p.key, tag: p.tag, id: J.item }); }
  return out;
}

// Чужой тайник — награда: в гараже или во дворе квартала рядом с тем, кто рассказал. { x, y, z, loot }.
export const STASH = {
  v2: { loot: [['wood', 8], ['nails', 16], ['can', 2], ['water', 2], ['crowbar', 1], ['picks', 2]], label: 'The neighbour\'s stash' },
  r: [['ammo9', 10], ['bandage', 2], ['iron', 4], ['electronics', 2]],
};
export function stashSpot(seed, id, qx, qz) {
  const q = quarter(seed, qx, qz), r = rng(hash(seed, id.length, id.charCodeAt(0), id.charCodeAt(id.length - 1), 0x57a5));
  // в гараже, если он есть (у задней стены), иначе — свободное место во дворе
  const g = q.garages.length ? q.garages[r.int(q.garages.length)] : null;
  if (g) { const x = (g.x0 + g.x1) / 2, z = (g.z0 + g.z1) / 2; return { x: +x.toFixed(2), y: groundBase(x, z), z: +z.toFixed(2), garage: true }; }
  return yardSpot(seed, qx, qz, 0x57a5);
}

// ----------------------------------------------------------------------------------------------- обмен

// Что выживший меняет: give — что отдаёт игрок, get — что получает, n — сколько раз в день (запас пополняется
// по одному за день). Нужды выжившего — то, что в give.
export const TRADE = {
  vera: [
    { id: 'v.a', give: { cloth: 2 }, get: { bandage: 1 }, n: 3 },
    { id: 'v.b', give: { can: 2 }, get: { pills: 2 }, n: 2 },
    { id: 'v.c', give: { dwater: 2 }, get: { water: 2 }, n: 4 },
    { id: 'v.d', give: { grain: 1, wood: 1 }, get: { meal: 1 }, n: 2 },
  ],
  tomas: [
    { id: 't.a', give: { iron: 3 }, get: { ammo9: 6 }, n: 3 },
    { id: 't.b', give: { electronics: 1 }, get: { picks: 2 }, n: 2 },
    { id: 't.c', give: { can: 2 }, get: { nails: 10 }, n: 3 },
    { id: 't.d', give: { plastic: 3, rubber: 2 }, get: { tape: 2 }, n: 2 },
    { id: 't.e', give: { soda: 2 }, get: { arrow: 6 }, n: 2 },
  ],
  marek: [
    { id: 'm.a', give: { electronics: 3 }, get: { ammo9c: 6 }, n: 2 },
    { id: 'm.b', give: { can: 2, water: 2 }, get: { ammo76c: 5 }, n: 2 },
    { id: 'm.c', give: { iron: 6 }, get: { sheet: 2 }, n: 2 },
  ],
  hollis: [
    { id: 'h.a', give: { can: 2, water: 2 }, get: { filter: 2 }, n: 3 },
    { id: 'h.b', give: { sheet: 2, lead: 2 }, get: { tungsten: 1 }, n: 2 },
    { id: 'h.c', give: { medkit: 1 }, get: { ammo76t: 5 }, n: 1 },
  ],
  ines: [
    { id: 'i.a', give: { water: 2, can: 2 }, get: { ammo9j: 8 }, n: 2 },
    { id: 'i.b', give: { medkit: 1 }, get: { gunparts: 2 }, n: 2 },
    { id: 'i.c', give: { iron: 4 }, get: { sheet: 1 }, n: 2 },
    { id: 'i.d', give: { bandage: 2, pills: 2 }, get: { powder: 3, primer: 6 }, n: 2 },
  ],
};

// ----------------------------------------------------------------------------------------------- радио

// Просьба по радио номер n (с единицы): нечётные — зачистить двор, чётные — отнести припасы к двери квартиры,
// где прячутся люди. Сделал — доложил по радио дома, награда приходит туда же. Место и вещи — по зерну.
export const RADIO = { hour: 7, convoyHour: 14, warnHour: 8 };
const RADIO_PAY = [[['ammo9', 10], ['bandage', 1]], [['nails', 12], ['wood', 4]], [['medkit', 1]], [['electronics', 2], ['wire', 2]], [['ammo9j', 6]], [['gunparts', 1], ['spring', 2]]];
const RADIO_NEED = [{ can: 2 }, { water: 2 }, { bandage: 2 }, { pills: 2 }, { can: 1, water: 1 }];
export function radioJob(seed, n) {
  const r = rng(hash(seed, n, 0x4ad1)), clear = n % 2 === 1, far = Math.min(4, 1 + Math.floor(n / 2));
  const pay = RADIO_PAY[(n - 1) % RADIO_PAY.length];
  for (let t = 0; t < 40; t++) {
    const qx = r.int(5) - 2, qz = -r.int(far + 1);
    if (!inDistrict(qx, qz) || (qx === 0 && qz === 0)) continue;
    if (clear) {
      const s = yardSpot(seed, qx, qz, n * 7 + 3);
      if (!s) continue;
      const z1 = zoneOf(qz) === 1;
      return { n, kind: 'clear', site: { qx, qz }, at: s, guards: z1 ? ['hunter', 'hunter'] : n > 4 ? ['crawler', 'sentry'] : ['crawler', 'crawler'], pay, title: 'A request on the radio: a yard', ask: `"…anyone hearing this — machines in the yard of block ${qx} · ${-qz}. We cannot get to the water. Please."` };
    }
    // отнести: к подъезду дома в квартале района 0, квартира — по зерну
    if (zoneOf(qz) !== 0) continue;
    const bs = quarter(seed, qx, qz).buildings;
    if (!bs.length) continue;
    const b = bs[r.int(bs.length)], plan = planBuilding(b, seed), sec = plan.secs[r.int(plan.secs.length)];
    const apts = sec.units.filter((u) => u.kind !== 'shop' && u.state === 'open');
    if (!apts.length) continue;
    const u = apts[r.int(apts.length)], need = RADIO_NEED[(n / 2 - 1) % RADIO_NEED.length];
    const x = toWorldX(b, sec.uc, b.D + 1.2), z = toWorldZ(b, sec.uc, b.D + 1.2);
    return { n, kind: 'deliver', need, to: { bid: b.id, num: u.num, f: u.f, x: +x.toFixed(2), y: groundBase(x, z), z: +z.toFixed(2) }, pay, title: 'A request on the radio: supplies', ask: `"…two of us in apartment ${u.num}, block ${qx} · ${-qz}. Leave ${needText(need)} at the entrance door. We will not open — we cannot."` };
  }
  return null;
}
export const needText = (need) => Object.entries(need).map(([id, k]) => `${k} ${ITEMS[id].name.toLowerCase()}`).join(' and ');

// ----------------------------------------------------------------------------------------------- состояние

// Сюжет: записи журнала (то, что игрок узнал в разговорах). Какая запись открывается каким разговором — talk.js.
export const STORY = {
  winter: 'Three winters ago the delivery machines left their depots at night and took the streets, one by one. — Vera',
  centre: 'Everyone who walked to the centre of the city went for good. Vera\'s husband too. — Vera',
  tone: 'Every night at three a carrier tone comes over the radio, and after it the patrols change. — Tomas',
  north: 'The tone comes from the north, beyond the Old market. — Tomas',
  relay: '"The orders come over the relay. The towers on the Glass mile." — the constable\'s notebook',
  towers: 'Every machine in these districts takes its orders through the relay on top of the tallest Glass mile tower. — Ines',
  hub: 'The relay is fed from the hub — the old logistics centre in the middle of the city, rebuilt by the machines. — Ines',
  glass: 'Lift B of the Glass mile tower. Cut the relay and the machines go deaf — long enough to reach the hub. That is where you go next.',
  orders: 'Every night at three the machines copy the hub\'s orders. In each district a director keeps the copy. — Marek, off the relay drive',
  foundry: 'What the machines take, they carry to Foundry row and melt down. They are building something there. — Hollis',
  director: 'A director is plated everywhere; its weapon, sensor and power nodes come off one by one, and then it opens up. — Hollis',
  smog: 'The smog over Foundry row comes from the furnaces the machines keep lit day and night. — Hollis',
  node: 'The Node in the middle of the Hub holds five cores, on five floors. Its director keeps a shield over them: take the director first. — Hollis',
  end: 'The last core of the Node went dark. At three in the morning no tone came over the radio.',
  plaza: 'On the Glass mile the machines keep the plazas empty and watch them from the roofs. Cross under the arcades. — Marek',
};

// Состояние выживших в сохранении: s = save.npc. Все решения — здесь; game.js и ui.js только показывают и зовут.
export class Folk {
  constructor(s = {}, seed = 1) {
    this.seed = seed;
    this.s = s;
    s.met = s.met || []; s.known = s.known || []; s.jobs = s.jobs || {}; s.flags = s.flags || []; s.log = s.log || [];
    s.stock = s.stock || {}; s.stash = s.stash || []; s.radio = s.radio || { n: 0, job: null, day: 0, heard: 0 }; s.track = s.track || '';
  }

  has(flag) { return this.s.flags.includes(flag); }
  met(who) { return this.s.met.includes(who); }
  // Выжившего видно на карте: встречен, о нём рассказали, или его слышно по радио.
  shown(who, radio = false) { return this.met(who) || this.s.known.includes(who) || radio; }
  meet(who) { if (this.met(who)) return false; this.s.met.push(who); return true; }
  state(id) { return this.s.jobs[id] || ''; }                // '' | 'on' | 'done'
  learn(entry) { if (STORY[entry] && !this.s.log.includes(entry)) { this.s.log.push(entry); return true; } return false; }

  // Следующее задание, которое выживший может дать: первое из его списка, которое не взято и не сделано и до
  // которого всё нужное сделано. null — сейчас нечего.
  offer(who) {
    for (const id of jobsOf(who)) {
      const st = this.state(id);
      if (st === 'on') return null;      // одно дело за раз
      if (st === 'done') continue;
      return (JOBS[id].after || []).every((a) => this.state(a) === 'done') ? id : null;
    }
    return null;
  }
  active(who) { return jobsOf(who).find((id) => this.state(id) === 'on') || null; }
  take(id) { if (this.state(id)) return false; this.s.jobs[id] = 'on'; this.s.track = id; return true; }

  // Выполнено ли задание: ctx — { count(id), has(id), dead(id) }. Для clear — все машины места убиты.
  ready(id, ctx) {
    const J = JOBS[id];
    if (!J || this.state(id) !== 'on') return false;
    if (J.kind === 'fetch') return Object.entries(J.need).every(([k, n]) => ctx.count(k) >= n);
    if (J.kind === 'find') return ctx.has(J.item);
    if (!J.guards) return !!ctx.did && ctx.did(J);      // convoy, sab: помнит игра (people.ctx)
    return J.guards.every((_, i) => ctx.dead(`${id}.${i}`));
  }

  // Сдать задание: отмечает сделанным, возвращает награду (список из JOBS) и что забрать у игрока (take). Второй раз
  // — null: награда не выдаётся дважды.
  turnIn(id, ctx) {
    if (!this.ready(id, ctx)) return null;
    const J = JOBS[id];
    this.s.jobs[id] = 'done';
    if (this.s.track === id) this.s.track = '';
    const take = J.kind === 'fetch' ? { ...J.need } : J.kind === 'find' ? { [J.item]: 1 } : {};
    for (const x of J.reward) {
      if (x.flag && !this.has(x.flag)) this.s.flags.push(x.flag);
      if (x.know && !this.s.known.includes(x.know)) this.s.known.push(x.know);
    }
    if (J.learn) this.learn(J.learn);
    return { take, reward: J.reward };
  }

  // Чертёж «какой ещё нет»: первый по списку, которого нет у игрока; все есть — null.
  pickBp(has) { return Object.keys(BLUEPRINTS).find((bp) => !has(`bp:${bp}`)) || null; }

  // Обмен: сколько раз ещё можно сегодня. Запас пополняется на одно за каждый прошедший день.
  left(o, day) {
    const st = this.s.stock[o.id];
    if (!st) return o.n;
    return Math.min(o.n, st.n + Math.max(0, day - st.day));
  }
  trade(who, oid, day, ctx) {
    const o = (TRADE[who] || []).find((x) => x.id === oid);
    if (!o || !this.met(who)) return null;
    const n = this.left(o, day);
    if (n <= 0) return null;
    if (!Object.entries(o.give).every(([k, c]) => ctx.count(k) >= c)) return null;
    this.s.stock[o.id] = { n: n - 1, day };
    return { take: { ...o.give }, get: { ...o.get } };
  }

  // Радио: утром, если дома есть радио и прежняя просьба закрыта, приходит новая. Возвращает её или null.
  radioStep(day, hour, hasRadio) {
    const R = this.s.radio;
    if (!hasRadio || R.job || hour < RADIO.hour || R.day >= day) return null;
    const n = R.n + 1, J = radioJob(this.seed, n);
    if (!J) return null;
    R.n = n; R.day = day; R.job = { n, st: 'on', done: false };
    return J;
  }
  radioJob() { const j = this.s.radio.job; return j ? radioJob(this.seed, j.n) : null; }
  // Отнёс припасы: просьба выполнена, осталось доложить. ctx как у ready.
  radioReady(ctx) {
    const R = this.s.radio, j = R.job;
    if (!j) return false;
    if (j.done) return true;
    const J = radioJob(this.seed, j.n);
    return J.kind === 'clear' && J.guards.every((_, i) => ctx.dead(`r${j.n}.${i}`));
  }
  delivered() { const j = this.s.radio.job; if (j && !j.done) { j.done = true; return true; } return false; }
  // Доложить по радио: награда; второй раз — null.
  radioReport(ctx) {
    if (!this.radioReady(ctx)) return null;
    const J = radioJob(this.seed, this.s.radio.job.n);
    this.s.radio.job = null;
    return J.pay;
  }
}

// Проверка таблиц при загрузке: все вещи существуют.
for (const [id, J] of Object.entries(JOBS)) {
  for (const k of Object.keys(J.need || {})) if (!ITEMS[k]) throw new Error(`job ${id}: no item ${k}`);
  for (const x of J.reward) if (Array.isArray(x) && !ITEMS[x[0]]) throw new Error(`job ${id}: no reward item ${x[0]}`);
  if (J.item && !QITEMS[J.item.slice(2)]) throw new Error(`job ${id}: no quest item ${J.item}`);
}
for (const list of Object.values(TRADE)) for (const o of list) for (const k of [...Object.keys(o.give), ...Object.keys(o.get)]) if (!ITEMS[k]) throw new Error(`trade ${o.id}: no item ${k}`);
