// Все константы бокса в одном месте: ринг, тело бойца, правила боя, игрок, экипировка.
// Мир: ринг стоит в начале координат, настил — на высоте y = 0 (пол площадки ниже, на -RING.height).
// Игрок начинает бой на стороне +Z и смотрит в -Z, соперник — на стороне -Z.

export const RING = {
  half: 2.6,       // от центра до канатов, м
  post: 2.78,      // от центра до угловых стоек
  height: 0.9,     // помост над полом площадки
  keep: 0.38,      // ближе к канатам боец не подходит
  corner: 1.45,    // где бойцы стоят перед гонгом (по Z)
};

// Тело бойца при росте 1 (метры). Боец стоит лицом к +Z своего пространства, правая рука — на стороне -X.
export const BODY = {
  hip: 0.93,       // высота таза
  chest: 0.5,      // линия плеч над тазом
  shoulder: 0.2,   // полуширина плеч
  upper: 0.29,     // плечо
  fore: 0.26,      // предплечье
  wrist: 0.075,    // от запястья до центра перчатки
  thigh: 0.47,
  shin: 0.46,
  neck: 0.2,       // центр головы над линией плеч
  head: 0.108,     // радиус головы
  glove: 0.085,    // радиус перчатки
};

export const FIGHT = {
  // Сила удара складывается из двух измерений руки игрока:
  //   скорость сближения перчатки с целью в момент касания (hitMin → hitFull)
  //   и разгон — путь, который рука прошла к цели одним движением перед касанием (strokeMin → strokeFull).
  // Они перемножаются и возводятся в степень curve: вдвое более слабый удар — втрое меньше урона.
  // Мелкая тряска контроллером у лица соперника быстра, но без разгона, и остаётся касанием.
  hitMin: 1.2,       // скорость сближения, с которой касание вообще считается ударом, м/с
  hitFull: 8,        // скорость удара в полную силу
  strokeMin: 0.07,   // разгон короче этого силы не даёт, м
  strokeFull: 0.32,  // разгон настоящего удара
  strokeTime: 0.45,  // дальше в прошлое разгон не ищем, с
  curve: 1.5,
  tap: 0.04,         // сила касания без скорости и разгона (доля от полной)
  bruise: 0.42,      // сила удара (0..1), с которой остаётся ссадина
  damage: 6,         // урон удара в полную силу по голове
  body: 0.65,        // доля урона при ударе по корпусу (зато он сбивает дыхание)
  counter: 1.35,     // встречный удар: соперник в этот момент бил сам
  rearm: 0.22,       // сколько перчатка должна пробыть без касания, чтобы следующий удар засчитался, с
  intro: 3.2,        // от выхода в ринг до гонга, с
  rest: 9,           // перерыв между раундами, с
  count: 0.95,       // один счёт рефери, с
  ending: 4,         // сколько длится объявление результата, с
  blockReach: 0.115, // радиус перчатки игрока как защиты (чуть больше видимого)
};

// Игрок без экипировки. Вещи умножают эти числа — см. SLOTS и career.stats().
export const PLAYER = {
  hp: 100,
  stamina: 100,
  regen: 6,          // восстановление выносливости, ед/с
  regenDelay: 0.4,   // пауза после усилия, прежде чем она начнёт восстанавливаться
  swingFree: 2,      // скорость руки, медленнее которой движение ничего не стоит, м/с
  swingCost: 8,      // выносливости на каждый метр пути руки сверх этой скорости
  hitCost: 3,        // и ещё столько — за сам удар в полную силу, попал он или пришёлся в блок
  blockCost: 0.25,   // доля урона принятого в блок удара, которая уходит из выносливости
  tired: 30,         // ниже этой выносливости удары слабеют
  tiredPower: 0.4,   // сила удара при нулевой выносливости
  rest: 0.22,        // доля потерянного здоровья, которая возвращается в перерыве
  guardLeak: 0.4,    // доля урона сквозь блок, когда выносливости не осталось
  // Выносливость кончилась — игрок «выдохся»: перчатки еле ползут за руками и почти не бьют,
  // пока он не отдышится.
  gasUntil: 0.3,     // до какой доли выносливости надо отдышаться
  gasSpeed: 0.6,     // быстрее перчатка выдохшегося не движется, м/с
  gasPower: 0.12,    // доля от и без того слабого удара
  gasLeash: 0.4,     // дальше этого перчатка выдохшегося от руки не отстаёт, м
  getUp: [0.42, 0.26],   // здоровье после первого и второго нокдауна (доля от полного)
};

// --- экипировка
// Восемь вещей по шесть уровней. Уровень 0 — то, с чем приходят с улицы: бесплатно, не изнашивается и ничего
// не даёт. Остальные покупаются; bonus — прибавка (или скидка, если sign «−») на уровнях 0..5.
//   k — множитель цены и износа: перчатки дороже полотенца и рвутся быстрее.
const PRICE = [0, 30, 90, 240, 600, 1500];
const WEAR = [0, 0.15, 0.13, 0.115, 0.1, 0.085];   // доля состояния за один бой

export const SLOTS = [
  {
    id: 'gloves', name: 'Gloves', effect: 'Punch damage', sign: '+', k: 1.4, wear: 1.15,
    bonus: [0, 0.08, 0.16, 0.25, 0.35, 0.46],
    items: ['Borrowed gym gloves', 'Training gloves', 'Leather sparring gloves', 'Competition gloves', 'Pro fight gloves', 'Champion’s gloves'],
    colors: [0x6b4a36, 0xb3262b, 0x2456c8, 0x1b1c20, 0xeeeeee, 0xd9a520],
  },
  {
    id: 'wraps', name: 'Hand wraps', effect: 'Stamina per punch', sign: '−', k: 0.6, wear: 1.2,
    bonus: [0, 0.07, 0.14, 0.21, 0.28, 0.35],
    items: ['No wraps', 'Cotton wraps', 'Elastic wraps', 'Gel wraps', 'Pro tape job', 'Moulded wraps'],
  },
  {
    id: 'shirt', name: 'Shirt', effect: 'Max stamina', sign: '+', k: 0.8, wear: 1,
    bonus: [0, 0.08, 0.16, 0.25, 0.34, 0.44],
    items: ['Old T-shirt', 'Cotton tank top', 'Mesh tank top', 'Compression top', 'Pro-fit singlet', 'Aero singlet'],
  },
  {
    id: 'shorts', name: 'Trunks', effect: 'Body damage taken', sign: '−', k: 0.9, wear: 1,
    bonus: [0, 0.07, 0.13, 0.19, 0.25, 0.32],
    items: ['Cut-off sweatpants', 'Nylon trunks', 'Satin trunks', 'Padded-belt trunks', 'Pro trunks', 'Champion’s trunks'],
  },
  {
    id: 'guard', name: 'Mouthguard', effect: 'Head damage taken', sign: '−', k: 0.8, wear: 0.9,
    bonus: [0, 0.07, 0.13, 0.19, 0.25, 0.32],
    items: ['No mouthguard', 'Boil-and-bite guard', 'Double-layer guard', 'Gel-fit guard', 'Dentist-moulded guard', 'Carbon-shell guard'],
  },
  {
    id: 'boots', name: 'Boots', effect: 'Stamina recovery', sign: '+', k: 1.1, wear: 0.8,
    bonus: [0, 0.1, 0.2, 0.3, 0.42, 0.55],
    items: ['Old sneakers', 'Canvas boxing shoes', 'Light ring boots', 'Mid-cut pro boots', 'Featherweight boots', 'Custom ring boots'],
  },
  {
    id: 'towel', name: 'Towel', effect: 'Recovery between rounds', sign: '+', k: 0.5, wear: 0.7,
    bonus: [0, 0.15, 0.3, 0.5, 0.7, 0.95],
    items: ['A rag', 'Cotton towel', 'Terry towel', 'Cooling towel', 'Ice towel kit', 'Cutman’s kit'],
  },
  {
    id: 'food', name: 'Nutrition', effect: 'Max health', sign: '+', k: 1, wear: 1.5,
    bonus: [0, 0.08, 0.16, 0.25, 0.35, 0.46],
    items: ['Tap water', 'Sports drink', 'Energy bars', 'Protein and isotonic', 'Pro nutrition plan', 'Personal nutritionist'],
  },
];

export const MAX_LEVEL = 5;
export const priceOf = (slot, lvl) => Math.round((PRICE[lvl] * slot.k) / 5) * 5;
export const wearOf = (slot, lvl) => WEAR[lvl] * slot.wear;

export const GEAR = {
  half: 0.5,         // пока состояние выше, вещь работает в полную силу; ниже — прибавка тает до нуля
  repair: 0.45,      // цена полного ремонта как доля цены вещи
  lossWear: 1.7,     // после поражения вещи изнашиваются сильнее
};
