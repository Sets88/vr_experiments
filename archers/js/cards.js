import { CFG } from './config.js';

// Карты усилений: после каждого зачищенного раунда (одиночная игра и кооператив) игрок выбирает одну
// из нескольких. Здесь — сами карты и жребий; что карта делает с игроком — Game._applyCard.
//
// Четыре редкости (CFG.rarities), от частой к редкой: white, green, blue, gold.
// Виды карт:
//   perk + add — складывается: perks[perk] += add, пока не упрётся в CFG.perkCaps[perk];
//   unique     — даётся один раз за игру: perks[id] = 1;
//   skill      — активный навык (id — ключ CFG.skills). Он у игрока один: новая карта заменяет прежний.
//                Навык, который у игрока был раньше, больше не предлагается; а карта того, что есть сейчас,
//                поднимает его на уровень (CFG.skills[id].up). Описание такой карты — функция от чисел
//                навыка на нужном уровне;
//   pact       — карта с ценой (CFG.pacts[id]): cost — чем за неё платят; берётся один раз;
//   arrows     — пачка особых стрел: [вид, сколько];
//   остальное  — по id: bandage, health, might, dice.
const A = CFG.arrowTypes, P = CFG.pacts;
const pct = (v) => `${Math.round(v * 100)}%`;
const every = (s) => (s.once ? 'once per round' : `recharges in ${s.cooldown} s`);
const skill = (id, rarity, name, desc) => ({ id, rarity, name, skill: true, desc });
const pact = (id, rarity, name, desc, cost) => ({ id, rarity, name, pact: true, unique: true, desc, cost });
const pack = (id, rarity, type) => ({
  id, rarity, name: `${A[type].name[0]}${A[type].name.slice(1).toLowerCase()} Arrows`,
  desc: `+${A[type].count} ${A[type].name.toLowerCase()} arrows`, arrows: [type, A[type].count],
});
const speed = (id, rarity, name, add) => ({ id, rarity, name, desc: `Run speed +${pct(add)}`, perk: 'speed', add });
const arrow = (id, rarity, name, add) => ({ id, rarity, name, desc: `Arrow speed +${pct(add)}`, perk: 'arrow', add });
const stealth = (id, rarity, name, add) => ({
  id, rarity, name, desc: `Visibility −${add} · enemies notice you later and from closer`, perk: 'stealth', add,
});

export const CARDS = [
  // --- белые: мелочи и расходники
  speed('speed1', 'white', 'Light Boots', 0.01),
  arrow('arrow1', 'white', 'Waxed String', 0.01),
  { id: 'bandage', rarity: 'white', name: 'Bandage', desc: 'Restore 1 heart right now' },
  pack('packPower', 'white', 'power'),
  pack('packIce', 'white', 'ice'),
  pack('packBlind', 'white', 'blind'),
  pack('packPierce', 'white', 'pierce'),
  { id: 'magnet', rarity: 'white', name: 'Long Reach', desc: `Pick up loot and hearts from ${pct(CFG.magnetStep)} farther`, perk: 'magnet', add: 1 },
  { id: 'dice', rarity: 'white', name: 'Loaded Dice', desc: '+1 reroll of the cards on offer' },

  // --- зелёные
  speed('speed2', 'green', 'Runner', 0.02),
  arrow('arrow2', 'green', 'Recurve Limbs', 0.02),
  stealth('stealth1', 'green', 'Soft Step', 1),
  pack('packExplosive', 'green', 'explosive'),
  { id: 'quiver', rarity: 'green', name: 'Deep Quiver', desc: 'Every arrow pack you get holds 1 more arrow', perk: 'quiver', add: 1 },
  { id: 'grace', rarity: 'green', name: 'Thick Skin', desc: `+${CFG.graceStep} s of invulnerability after a hit`, perk: 'grace', add: 1 },
  skill('sprint', 'green', 'Sprint', (s) => `Run ${pct(s.boost)} faster for ${s.time} s · ${every(s)}`),
  skill('jump', 'green', 'Jump', (s) => `Leap ${((s.speed * s.speed) / (2 * CFG.gravity)).toFixed(1)} m high: over walls, and shoot from the air`),
  pact('heavy', 'green', 'Heavy Quiver', `Every arrow pack you get holds ${P.heavy.quiver} more arrows`, `Run speed −${pct(P.heavy.speed)}`),

  // --- синие
  speed('speed3', 'blue', 'Sprinter', 0.03),
  arrow('arrow3', 'blue', 'Heavy Draw', 0.03),
  stealth('stealth2', 'blue', 'Dark Cloak', 2),
  { id: 'silent', rarity: 'blue', name: 'Silent Arrows', unique: true, desc: 'Enemies cannot tell where your arrows came from' },
  { id: 'head', rarity: 'blue', name: 'Headhunter', desc: 'Headshots deal +1 damage', perk: 'head', add: 1 },
  { id: 'regen', rarity: 'blue', name: 'Second Wind', unique: true, desc: 'Restore 1 heart at the start of every round' },
  { id: 'armor', rarity: 'blue', name: 'Padded Vest', unique: true, desc: 'The first hit in every round is absorbed' },
  { id: 'luck', rarity: 'blue', name: 'Fortune', desc: 'Rarer cards turn up more often', perk: 'luck', add: 1 },
  skill('shield', 'blue', 'Shield', (s) => `Nothing can hurt you for ${s.time} s · ${every(s)}`),
  skill('punch', 'blue', 'Fist', (s) => `Punch an enemy within reach: ${s.damage} hearts and a ${s.push} m knockback`),
  skill('blink', 'blue', 'Blink', (s) => `Teleport to a random spot away from enemies · ${every(s)}`),
  skill('slowmo', 'blue', 'Slow Time', (s) => `Enemies and their arrows crawl for ${s.time} s · ${every(s)}`),
  skill('volley', 'blue', 'Volley', (s) => `Your next shot looses ${s.arrows} arrows in a fan · ${every(s)}`),
  pact('warcry', 'blue', 'War Cry', `Arrow speed +${pct(P.warcry.arrow)}`, `Visibility +${P.warcry.stealth}: enemies spot you sooner`),
  pact('vow', 'blue', 'Marksman\'s Vow', `Headshots deal +${P.vow.head} damage`, `Body shots deal −${P.vow.body}`),
  pact('gambler', 'blue', 'Wide Hand', `Choose from ${CFG.cardChoices + P.gambler.choices} cards instead of ${CFG.cardChoices}`, 'No more rerolls'),

  // --- золотые
  speed('speed5', 'gold', 'Wind Runner', 0.05),
  speed('speed10', 'gold', 'Seven-League Boots', 0.1),
  arrow('arrow5', 'gold', 'Dragon Bow', 0.05),
  stealth('stealth5', 'gold', 'Shadow', 5),
  { id: 'health', rarity: 'gold', name: 'Golden Heart', desc: '+1 max heart' },
  { id: 'might', rarity: 'gold', name: 'Strength', desc: `+${CFG.mightStep} damage to every arrow` },
  { id: 'pierce', rarity: 'gold', name: 'Ghost Arrows', unique: true, desc: 'Regular arrows fly through walls' },
  { id: 'revive', rarity: 'gold', name: 'Second Chance', unique: true, desc: 'Once, a fatal hit leaves you with one heart' },
  { id: 'vampire', rarity: 'gold', name: 'Trophy Hunter', unique: true, desc: `Every ${CFG.vampireKills}th kill restores a heart` },
  skill('grenade', 'gold', 'Grenade', (s) => `Throw a grenade where you look: ${s.damage} hearts within ${s.radius} m · ${every(s)}`),
  skill('bolt', 'gold', 'Thunder', (s) => `Lightning strikes the enemy you look at for ${CFG.boltDamage} hearts · ${every(s)}`),
  skill('reveal', 'gold', 'Eagle Eye', (s) => `See every enemy's hearts through walls for ${s.time} s · ${every(s)}`),
  skill('nova', 'gold', 'Frost Nova', (s) => `Freeze every enemy within ${s.radius} m · ${every(s)}`),
  pact('glass', 'gold', 'Glass Cannon', `+${P.glass.damage} damage to every arrow`, `−${P.glass.hearts} max heart`),
  pact('giant', 'gold', 'Iron Hide', `+${P.giant.hearts} max hearts`, `Run speed −${pct(P.giant.speed)}`),
];

export const RARITIES = Object.keys(CFG.rarities);   // от частой к редкой
export const cardById = (id) => CARDS.find((c) => c.id === id);

// Жребий: count разных карт из тех, что проходят проверку ok(card).
//   luck — сколько раз взята «Fortune»: веса редких карт растут;
//   min  — редкость, ниже которой карты не предлагаются (пока есть из чего выбирать).
// В одном наборе не бывает двух навыков, двух карт с ценой, двух пачек стрел и двух карт на одно и то же
// (скорость и скорость): выбирать должно быть из чего. Редкость, в которой подходящих карт не осталось,
// в жребии не участвует.
export function deal(count, ok = () => true, luck = 0, min = RARITIES[0], random = Math.random) {
  const pool = CARDS.filter(ok), out = [];
  const group = (c) => (c.skill ? 'skill' : c.pact ? 'pact' : c.arrows ? 'arrows' : c.perk || c.id);
  const floor = Math.max(0, RARITIES.indexOf(min));
  while (out.length < count) {
    const left = pool.filter((c) => out.every((x) => group(x) !== group(c)));
    const high = left.filter((c) => RARITIES.indexOf(c.rarity) >= floor);
    const from = high.length ? high : left;
    if (!from.length) break;
    const tiers = RARITIES.filter((r) => from.some((c) => c.rarity === r))
      .map((r) => ({ r, w: CFG.rarities[r].w * CFG.rarities[r].luck ** luck }));
    let roll = random() * tiers.reduce((s, t) => s + t.w, 0), rarity = tiers[tiers.length - 1].r;
    for (const t of tiers) {
      if (roll < t.w) { rarity = t.r; break; }
      roll -= t.w;
    }
    const cards = from.filter((c) => c.rarity === rarity);
    out.push(cards[Math.min(cards.length - 1, Math.floor(random() * cards.length))]);
  }
  return out;
}
