import { hash } from './rnd.js';
import { specials, onPlaces } from './citygen.js';
import { BLUEPRINTS } from './craft.js';

// Здания с назначением: какие в них помещения, что заперто, где лежит ключ, код и чертёж. Чистый модуль.
//
// У здания два помещения первого этажа (слева и справа от подъезда), у каждого своя роль:
export const ROLES = {
  station: ['duty', 'armory'],      // дежурная часть и крыло с оружейной комнатой
  gunshop: ['guns', 'smith'],       // магазин с подсобкой и мастерская
  hardware: ['tool', 'tool'],
  pharmacy: ['pharm', 'food'],
  depot: ['depot', 'depot'],
  hotel: ['lobby', 'laundry'],
  diner: ['diner', 'food'],
  office: ['cubicle', 'cubicle'],
  bank: ['teller', 'cubicle'],       // кассовый зал с хранилищем за стальной дверью и контора
  servers: ['servers', 'cubicle'],   // машинный зал с запертой серверной
  plant: ['works', 'works'],
  scrap: ['scrap', 'scrap'],
  fuel: ['fuel', 'works'],
  foundry: ['melt', 'works'],        // литейный цех с запертым складом сплавов
  assembly: ['line', 'line'],        // сборочный цех машин
  relay: ['sealed', 'servers'],      // склад реле с запечатанной кладовой и машинный зал
};
// Запертый склад роли: уровень замка. 1 — берёт и лом, и отмычка; 2 — лом дольше; 3 — только ключ или отмычка.
export const STORE_LOCK = { pharm: 1, guns: 2, armory: 3, teller: 3, servers: 2, melt: 2, sealed: 3 };
// Сейф в конторе роли: u — сдвиг шанса грейда у оружия в нём, loot — что лежит кроме чертежей.
export const SAFES = {
  armory: { u: 0.5, loot: [['GUN', 1], ['ammo9j', 10]] },
  guns: { u: 0.35, loot: [['GUN', 1], ['gunparts', 3]] },
  lobby: { u: 0, loot: [['ammo9', 8], ['pills', 2], ['medkit', 1]] },
  teller: { u: 0.45, loot: [['GUN', 1], ['ammo9c', 8], ['ammo76c', 5]] },
  sealed: { u: 0.6, loot: [['GUN', 1], ['ammo76p', 6], ['ammo76t', 6]] },
};
// Что лежит на полу запертого склада роли, кроме бросков добычи (стадия 8): [вещь, сколько].
export const STOCK = { armory: [['launcher', 1], ['gren', 3]], melt: [['launcher', 1], ['grenheat', 2]] };
export const storeKey = (unitKey) => `key:${unitKey}#store`;
export const safeCode = (unitKey) => `code:${unitKey}#safe`;
// Три цифры кода: только для записки и надписи — сейф открывает сама записка.
export const codeDigits = (id) => { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0; return String(100 + hash(h) % 900); };

// Замок: чем открывается, кроме ключа. pins — сколько штифтов у отмычки, pry — сколько ударов ломом (0 — не берёт).
export const LOCKS = {
  1: { pins: 3, pry: 4, win: 14 },
  2: { pins: 4, pry: 8, win: 11 },
  3: { pins: 5, pry: 0, win: 8 },
};
export const PICK = { bend: 0.4, noise: 0, pryNoise: 22, sweep: 70 };      // на сколько промах гнёт отмычку (1 — ломается); шум лома; размах руки, °
// Где у штифта k замка id «сидит» отмычка: угол в градусах от −sweep до +sweep.
export function pinAngle(id, k) { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) >>> 0; return ((hash(h, k, 0x91c) % 1000) / 1000 * 2 - 1) * PICK.sweep; }

const cache = new Map();
onPlaces(() => cache.clear());
// Где лежат чертежи: Map имя дома → [чертежи]. У каждого чертежа — по зданию каждого из его видов (обычно два места).
export function bpPlan(seed) {
  let m = cache.get(seed);
  if (m) return m;
  if (cache.size > 8) cache.clear();
  m = new Map();
  const sp = specials(seed);
  Object.keys(BLUEPRINTS).forEach((id, n) => {
    BLUEPRINTS[id].where.forEach((use, k) => {
      const list = sp.filter((x) => x.use === use).sort((a, b) => (a.id < b.id ? -1 : 1));
      if (!list.length) return;
      // туда, где чертежей пока меньше всего (при равенстве — по зерну): в одном сейфе не лежит пять тетрадей
      const h = hash(seed, n, k, 0xb10e), cnt = (x) => (m.get(x.id) || []).length;
      const b = list.map((x, i) => [x, cnt(x) * 100 + ((i + h) % list.length)]).sort((a, c) => a[1] - c[1])[0][0];
      if (!m.has(b.id)) m.set(b.id, []);
      if (!m.get(b.id).includes(id)) m.get(b.id).push(id);
    });
  });
  cache.set(seed, m);
  return m;
}
// Где искать чертёж: [{ id — дом, use }].
export function bpWhere(seed, bp) { const out = []; const sp = specials(seed); for (const [id, list] of bpPlan(seed)) if (list.includes(bp)) out.push(sp.find((x) => x.id === id)); return out; }
