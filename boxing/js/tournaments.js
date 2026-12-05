import { rng, clamp } from '../../engine/js/util.js';

// Турниры и соперники. Турниров шесть десятков, по шесть на каждую из десяти ступеней карьеры (на бесплатной
// ступени — четыре). Турнир — это один, два или три боя подряд; за каждый выигранный бой платят, и вместе
// выплаты за весь турнир перекрывают взнос. Проиграл — выбыл, взнос не возвращается.
// Соперник для каждого боя собирается заново из зерна: внешность, одежда, имя и характер каждый раз другие,
// а сила задаётся ступенью турнира и стадией (финал труднее четвертьфинала).

// fee — взнос «среднего» турнира ступени, round — длина раунда в секундах, venues — где проходят турниры.
export const TIERS = [
  { name: 'Open mat', fee: 0, round: 60, venues: ['yard', 'gym', 'basement', 'gym'] },
  { name: 'Novice', fee: 25, round: 60, venues: ['gym', 'yard', 'basement', 'gym', 'yard', 'basement'] },
  { name: 'Amateur', fee: 60, round: 60, venues: ['gym', 'hall', 'basement', 'gym', 'yard', 'hall'] },
  { name: 'District', fee: 130, round: 60, venues: ['hall', 'gym', 'hall', 'basement', 'gym', 'club'] },
  { name: 'City', fee: 280, round: 75, venues: ['hall', 'club', 'basement', 'hall', 'club', 'basement'] },
  { name: 'Regional', fee: 600, round: 75, venues: ['hall', 'club', 'arena', 'club', 'hall', 'arena'] },
  { name: 'National', fee: 1300, round: 75, venues: ['arena', 'club', 'arena', 'hall', 'club', 'arena'] },
  { name: 'Continental', fee: 2800, round: 90, venues: ['arena', 'club', 'club', 'arena', 'arena', 'arena'] },
  { name: 'World series', fee: 6000, round: 90, venues: ['arena', 'arena', 'club', 'arena', 'arena', 'arena'] },
  { name: 'Title', fee: 12000, round: 90, venues: ['arena', 'arena', 'club', 'arena', 'arena', 'arena'] },
];

const NAMES = [
  ['Backyard Scrap', 'Open Mat Night', 'Garage Gloves', 'Rookie Smoker'],
  ['Novice Gloves', 'Friday Night Smoker', 'Dockside Dust-up', 'Blue Collar Cup', 'Old Mill Rumble', 'Brick Lane Brawl'],
  ['Amateur Open', 'Golden Mitts', 'Basement Kings', 'Iron Bell Classic', 'Neighbourhood Cup', 'Southside Showdown'],
  ['District Championship', 'Harbour Cup', 'School Hall Slam', 'Lamplight Fights', 'Steelworkers’ Belt', 'Three Bridges Trophy'],
  ['City Championship', 'Neon Gloves', 'Underground League', 'Mayor’s Cup', 'Night Shift Series', 'Riverside Rumble'],
  ['Regional Open', 'Casino Fight Night', 'Northern Belt', 'Silver Gloves', 'Thunder Hall Classic', 'Coast-to-Coast Qualifier'],
  ['National Championship', 'Kings of the Ring', 'Golden Belt', 'Capital Showdown', 'Grand Prix of Boxing', 'Friday Night Lights'],
  ['Continental Cup', 'Midnight Gala', 'Platinum Gloves', 'Atlantic Title Series', 'Champions’ Invitational', 'Battle of Nations'],
  ['World Series Opener', 'Intercontinental Belt', 'Legends’ Night', 'Super Six', 'Diamond Gloves', 'Road to the Title'],
  ['Title Eliminator', 'Grand Arena Showdown', 'Night of Champions', 'Unified Belt', 'Super-fight of the Year', 'World Championship'],
];

// Форматы: сколько боёв и раундов, во сколько раз призовые больше взноса, насколько соперники сильнее ступени.
//   mult — множитель взноса: дорогой турнир ступени ещё и труднее.
const FORMATS = [
  { bouts: 1, rounds: 2, ratio: 1.75, mult: 0.7, up: -0.25 },
  { bouts: 2, rounds: 2, ratio: 1.9, mult: 0.85, up: -0.1 },
  { bouts: 2, rounds: 3, ratio: 2, mult: 1, up: 0 },
  { bouts: 3, rounds: 2, ratio: 2.2, mult: 1.15, up: 0.05 },
  { bouts: 3, rounds: 3, ratio: 2.3, mult: 1.35, up: 0.15 },
  { bouts: 1, rounds: 4, ratio: 2.1, mult: 1.6, up: 0.7 },
];
const STAGES = [['Main event'], ['Semi-final', 'Final'], ['Quarter-final', 'Semi-final', 'Final']];
const SPLIT = [[1], [0.36, 0.64], [0.2, 0.3, 0.5]];
const STAGE_UP = [[0.2], [-0.1, 0.35], [-0.3, 0.05, 0.45]];   // прибавка к силе соперника по стадиям
const FREE = [   // бесплатная ступень: призы назначены вручную
  { bouts: 1, rounds: 2, prize: 20, up: -0.3 },
  { bouts: 2, rounds: 2, prize: 35, up: -0.2 },
  { bouts: 1, rounds: 3, prize: 25, up: 0 },
  { bouts: 2, rounds: 3, prize: 45, up: 0.15 },
];

const round5 = (v) => Math.max(5, Math.round(v / 5) * 5);

function build() {
  const list = [];
  TIERS.forEach((tier, t) => {
    NAMES[t].forEach((name, i) => {
      const f = t === 0 ? FREE[i] : FORMATS[i];
      const fee = t === 0 ? 0 : round5(tier.fee * f.mult);
      const total = t === 0 ? f.prize : fee * f.ratio + tier.fee * 0.25 + 20;
      const n = f.bouts;
      list.push({
        id: `t${t}-${i}`, name, tier: t, tierName: tier.name, venue: tier.venues[i],
        fee, rounds: f.rounds, roundTime: tier.round,
        stages: STAGES[n - 1],
        purses: SPLIT[n - 1].map((s) => round5(total * s)),
        levels: STAGE_UP[n - 1].map((s) => t + f.up + s),
        seed: 1000 + t * 37 + i * 101,
      });
    });
  });
  for (const t of list) t.prize = t.purses.reduce((a, b) => a + b, 0);
  return list.sort((a, b) => a.fee - b.fee || a.prize - b.prize);
}

export const TOURNAMENTS = build();
export const tournamentById = (id) => TOURNAMENTS.find((t) => t.id === id) || null;

// --- соперники

// Характеры. Множители и прибавки к числам, которые даёт ступень; strong / weak — подсказка игроку на карточке.
//   hp, st, power — множители; speed, guard, aggro, combo — прибавки к 0..1; range — к дистанции, м;
//   head / body — во сколько раз больнее удары по голове и корпусу; block — цена блока в выносливости;
//   bodyAtk — доля ударов по корпусу, hook — доля боковых; open — что он хуже прикрывает.
const TYPES = [
  {
    id: 'slugger', name: 'Slugger', strong: 'Heavy hands', weak: 'Slow, soft body',
    hp: 1.1, st: 0.9, power: 1.3, speed: -0.15, guard: -0.1, aggro: 0.05, combo: -0.1, range: -0.03,
    head: 0.95, body: 1.3, block: 1, bodyAtk: 0.2, hook: 0.5, open: 'body', bulk: 0.12,
  },
  {
    id: 'outboxer', name: 'Out-boxer', strong: 'Fast jab, long reach', weak: 'Light punches, weak body',
    hp: 0.92, st: 1, power: 0.84, speed: 0.16, guard: 0.05, aggro: 0, combo: 0, range: 0.1,
    head: 1, body: 1.25, block: 1, bodyAtk: 0.1, hook: 0.12, open: 'body', bulk: -0.08, tall: 0.03,
  },
  {
    id: 'swarmer', name: 'Swarmer', strong: 'Endless pressure and combinations', weak: 'Leaky guard, weak chin',
    hp: 0.95, st: 1.35, power: 0.88, speed: 0.05, guard: -0.1, aggro: 0.25, combo: 0.25, range: -0.06,
    head: 1.25, body: 0.95, block: 1.1, bodyAtk: 0.35, hook: 0.35, open: 'head', bulk: 0.02, tall: -0.03,
  },
  {
    id: 'turtle', name: 'Defender', strong: 'Tight guard, hard to hurt', weak: 'Rarely attacks, guard tires him',
    hp: 1.15, st: 0.95, power: 0.92, speed: 0, guard: 0.22, aggro: -0.18, combo: -0.1, range: 0,
    head: 0.95, body: 0.95, block: 1.6, bodyAtk: 0.2, hook: 0.25, open: null, bulk: 0.05,
  },
  {
    id: 'counter', name: 'Counter-puncher', strong: 'Sharp reflexes, punishes misses', weak: 'Passive, tires fast',
    hp: 0.98, st: 0.82, power: 1.12, speed: 0.12, guard: 0.12, aggro: -0.1, combo: -0.05, range: 0.05,
    head: 1, body: 1.15, block: 1, bodyAtk: 0.15, hook: 0.3, open: 'body', bulk: 0,
  },
  {
    id: 'glass', name: 'Glass cannon', strong: 'Hits like a truck', weak: 'Cannot take a punch',
    hp: 0.72, st: 1, power: 1.36, speed: 0.08, guard: -0.05, aggro: 0.1, combo: 0, range: 0,
    head: 1.2, body: 1.1, block: 1.1, bodyAtk: 0.15, hook: 0.4, open: 'head', bulk: 0.04,
  },
  {
    id: 'tank', name: 'Iron chin', strong: 'Takes everything, never tires', weak: 'Slow hands and feet',
    hp: 1.4, st: 1.25, power: 0.96, speed: -0.14, guard: -0.06, aggro: 0, combo: -0.05, range: -0.02,
    head: 0.85, body: 1, block: 0.9, bodyAtk: 0.25, hook: 0.35, open: 'head', bulk: 0.16,
  },
  {
    id: 'body', name: 'Body snatcher', strong: 'Digs to the body', weak: 'Leaves his head open',
    hp: 1, st: 1.1, power: 1.05, speed: 0.02, guard: 0, aggro: 0.1, combo: 0.1, range: -0.05,
    head: 1.15, body: 0.85, block: 1, bodyAtk: 0.65, hook: 0.3, open: 'head', bulk: 0.06,
  },
  {
    id: 'allround', name: 'All-rounder', strong: 'Does everything well', weak: 'No obvious weakness',
    hp: 1.04, st: 1.05, power: 1.03, speed: 0.03, guard: 0.04, aggro: 0.03, combo: 0.05, range: 0,
    head: 1, body: 1, block: 1, bodyAtk: 0.25, hook: 0.3, open: null, bulk: 0.02,
  },
];

const FIRST = ['Aleks', 'Bruno', 'Carlos', 'Danny', 'Emil', 'Felix', 'Goran', 'Hugo', 'Ivan', 'Jamal', 'Kenji', 'Leon', 'Marco', 'Nico',
  'Omar', 'Pavel', 'Quinn', 'Rafa', 'Sergio', 'Tomas', 'Usman', 'Viktor', 'Wade', 'Xavi', 'Yuri', 'Zane', 'Andre', 'Boris', 'Dmitri',
  'Eddie', 'Frankie', 'Gino', 'Hamid', 'Isaac', 'Jorge', 'Kofi', 'Luka', 'Mateo', 'Nate', 'Oleg', 'Rico', 'Sam', 'Tito', 'Vince'];
const LAST = ['Alvarez', 'Baker', 'Castillo', 'Dragan', 'Eriksen', 'Fofana', 'Gallo', 'Horvat', 'Ibarra', 'Jovic', 'Kowalski', 'Lombardi',
  'Mendez', 'Novak', 'Okafor', 'Petrov', 'Quintero', 'Rossi', 'Sato', 'Torres', 'Ulloa', 'Vargas', 'Walsh', 'Yilmaz', 'Zielinski',
  'Abara', 'Brandt', 'Costa', 'Duran', 'Evans', 'Ferrer', 'Grant', 'Haddad', 'Ito', 'Kane', 'Lopez', 'Moreau', 'Nunez', 'Ortega', 'Reyes'];
const NICKS = ['The Hammer', 'Iron', 'Kid', 'The Wall', 'Lightning', 'Bones', 'The Butcher', 'Smoke', 'Dynamite', 'The Professor',
  'Bulldog', 'Razor', 'The Ghost', 'Thunder', 'Stone Hands', 'The Mule', 'Cobra', 'Sugar', 'The Truth', 'Pitbull', 'El Toro',
  'The Machine', 'Quicksilver', 'Mad Dog', 'The Tailor', 'Brick', 'Night Train', 'The Surgeon', 'Hurricane', 'Granite'];

const SKINS = [0xf2cfae, 0xe6b98f, 0xd9a273, 0xc68b5c, 0xa86f44, 0x8a5633, 0x6e4226, 0x553019];
const HAIRS = [0x16110d, 0x2a1c12, 0x4a2f1a, 0x70502c, 0xb08a4a, 0x8a2f1c, 0x9a9a9a];
const CLOTH = [0xc8242b, 0x1f4fc4, 0x16181d, 0xf2f2f2, 0xe0a020, 0x1f8a4c, 0x6a2fa8, 0xe86a1c, 0x12a3b0, 0xc41f7a, 0x7a1620, 0x24304a];
const TRIM = [0xffffff, 0xf2c230, 0x16181d, 0xc8242b, 0x1f4fc4, 0xd0d0d0];

const pickOf = (R, list) => list[(R() * list.length) | 0];

// Случайное имя для нового боксёра игрока: в шлеме набрать его нечем.
export const boxerName = () => `${pickOf(Math.random, FIRST)} ${pickOf(Math.random, LAST)}`;

// level — сила (ступень турнира плюс поправки), seed — зерно: один и тот же даёт одного и того же бойца.
export function makeOpponent(level, seed) {
  const R = rng(seed);
  const type = pickOf(R, TYPES);
  const L = Math.max(-0.4, level);
  const j = () => 0.93 + R() * 0.14;   // у двух бойцов одной ступени числа немного расходятся

  const hp = Math.round((72 + 18 * L) * type.hp * j());
  const stamina = Math.round((65 + 9 * L) * type.st * j());
  const power = (0.55 + 0.11 * L) * type.power * j();
  const speed = clamp(0.2 + 0.075 * L + type.speed + (R() - 0.5) * 0.06, 0.03, 1);
  const guard = clamp(0.12 + 0.08 * L + type.guard + (R() - 0.5) * 0.06, 0.06, 1);
  const aggro = clamp(0.3 + 0.058 * L + type.aggro + (R() - 0.5) * 0.08, 0.08, 1);
  const combo = clamp(0.15 + 0.085 * L + type.combo, 0, 1);
  let heart = L < 1 ? 0 : L < 4 ? 1 : 2;   // сколько раз встанет после нокдауна
  if (type.id === 'tank') heart = Math.min(2, heart + 1);
  if (type.id === 'glass') heart = Math.max(0, heart - 1);

  const wins = Math.round((2 + L * 4) * (0.6 + R() * 0.8)), losses = Math.round((1 + (10 - L) * 0.5) * R() * 1.2);
  const skin = pickOf(R, SKINS);
  const bare = R() < 0.55;
  const shorts = pickOf(R, CLOTH);
  let top = pickOf(R, CLOTH);
  if (top === shorts && R() < 0.5) top = pickOf(R, CLOTH);

  return {
    seed, level: L, type,
    name: `${pickOf(R, FIRST)} ${pickOf(R, LAST)}`,
    nick: R() < 0.7 ? pickOf(R, NICKS) : '',
    record: { w: wins, l: losses, ko: Math.round(wins * (0.25 + R() * 0.5) * clamp(type.power, 0.8, 1.2)) },
    hp, stamina, regen: (4.5 + 0.6 * L) * type.st, power, speed, guard, aggro, combo, heart,
    range: 0.86 + type.range,
    headTaken: type.head, bodyTaken: type.body, blockCost: type.block,
    bodyAtk: type.bodyAtk, hookAtk: type.hook, open: type.open,
    // полоски на карточке: одна шкала на всю игру, чтобы рост соперников был виден
    bars: {
      Power: clamp(power / 1.9, 0.04, 1), Speed: speed, Defence: guard,
      Stamina: clamp(stamina / 200, 0.04, 1), Health: clamp(hp / 320, 0.04, 1),
    },
    look: {
      skin,
      hair: { style: pickOf(R, ['bald', 'buzz', 'short', 'short', 'top', 'top']), color: pickOf(R, HAIRS) },
      beard: pickOf(R, ['none', 'none', 'none', 'stubble', 'moustache', 'goatee', 'full']),
      brow: 0.7 + R() * 0.8,
      eyes: pickOf(R, [0x3a2a1a, 0x2a1c12, 0x4a6a8a, 0x3f6a4a, 0x5a4a2a]),
      top: bare ? null : { color: top, trim: pickOf(R, TRIM) },
      tattoo: bare && R() < 0.4 ? 1 + ((R() * 3) | 0) : 0,
      shorts: { color: shorts, trim: pickOf(R, TRIM), stripe: R() < 0.6 },
      gloves: pickOf(R, [0xc8242b, 0x1f4fc4, 0x16181d, 0xf2f2f2, 0xe0a020, 0x1f8a4c, 0x7a1620]),
      boots: pickOf(R, [0x16181d, 0xf2f2f2, 0xc8242b, 0x1f4fc4, 0xe0a020]),
      height: clamp(0.96 + R() * 0.1 + (type.tall || 0), 0.93, 1.09),
      bulk: clamp(0.94 + R() * 0.14 + type.bulk + L * 0.008, 0.84, 1.3),
      southpaw: R() < 0.14,
    },
  };
}
