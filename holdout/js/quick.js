// Кольца быстрого доступа (как во Frontier): два кольца по восемь мест. В месте — действие: «пустые руки»,
// оружейное место 1–5, бросаемое, лечение, молоток, лом, еда, последний проект, фонарь. Что где лежит,
// игрок настраивает на вкладке WHEEL меню (save.quick).
//
// Кнопка B правой руки:
//   удерживать — перед рукой кольцо (ui.js Wheel), выбирают наклоном; отпустили — сделано. Одно место у каждого
//                кольца — стрелка на другое (QUICK_NAV): метка простояла на ней QUICK.dwell секунд — кольцо
//                сменилось. Какое кольцо открыто, помнится (save.qpage): следующее откроется им же.
//   коротко    — второе из двух последних выборов (save.qhist): нажал — взял, нажал снова — вернул прежнее.
// Чистый модуль: проверяется в node.
import { WEAPONS, ITEMS, THROWN, HEAL } from './items.js';
import { GRADES, cond as gunCond } from './guns.js';
import { FOOD } from './needs.js';
import { BUILD, isFree } from './shelter.js';

export const QUICK = { ring: 8, hold: 0.22, dwell: 0.8 };
export const QUICK_NAV = [2, 6];             // стрелка: у первого кольца справа, у второго слева
export const isNav = (i) => i % QUICK.ring === QUICK_NAV[Math.floor(i / QUICK.ring)];

// Что можно положить в место: [id, имя в списке настройки]
export const ENTRIES = [
  ['hands', 'Empty hands'], ['slot0', 'Weapon place 1'], ['slot1', 'Weapon place 2'], ['slot2', 'Weapon place 3'],
  ['slot3', 'Weapon place 4'], ['slot4', 'Weapon place 5'], ['throw', 'Throwable'], ['heal', 'Treat wounds'],
  ['hammer', 'Hammer'], ['crowbar', 'Crowbar'], ['eat', 'Eat / drink'], ['build', 'Last project'], ['lamp', 'Flashlight'], ['det', 'Detonator'],
];
export const ENTRY_NAME = Object.fromEntries(ENTRIES);

// Раскладка по умолчанию: первое кольцо — оружие, второе — инструмент и прочее. null — пусто, места стрелок — null.
export function defaultQuick() {
  return ['hands', 'slot0', null, 'slot1', 'slot2', 'slot3', 'slot4', 'heal',
    'hammer', 'crowbar', 'eat', 'throw', 'build', 'lamp', null, 'det'];
}

// Раскладка из сохранения: 16 мест, неизвестное — пусто, на стрелках — пусто.
export function loadQuick(a) {
  const out = defaultQuick();
  if (!Array.isArray(a) || a.length !== QUICK.ring * 2) return out;
  return a.map((e, i) => (isNav(i) || !ENTRY_NAME[e] ? null : e));
}

// Что показать на месте с действием e: { label, icon, sub, ok } — ok: сейчас это можно сделать.
// arms, bag — оружие и сумка; game нужна для проекта и фонаря.
export function entryInfo(e, arms, bag, game) {
  if (e === 'hands') return { label: 'Hands', icon: 'hands', sub: 'put the weapon away', ok: true };
  if (e.startsWith('slot')) {
    const i = +e[4], id = arms.slots[i];
    if (!id) return { label: `Place ${i + 1}`, icon: '', sub: 'empty', ok: false };
    const w = WEAPONS[id], st = arms.st[i];
    let sub;
    if (w.kind === 'gun') sub = `${st.mag < 0 ? 0 : st.mag}${st.ch ? '+1' : ''} loaded · ${bag.count(st.am)} ${ITEMS[st.am].name.toLowerCase()} · ${Math.ceil(gunCond(st) * 100)}% condition`;
    else if (w.kind === 'bow' || w.kind === 'xbow') sub = `${GRADES[arms.q[i]].name} · ${arms.arrowsLeft()} ${ITEMS[arms.arrowAm()].name.toLowerCase()} · ${Math.ceil(arms.cond(i) * 100)}% condition`;
    else sub = `${GRADES[arms.q[i]].name} · ${Math.round(w.dmg * arms.statOf(i))} damage · ${Math.ceil(arms.cond(i) * 100)}% condition`;
    return { label: ITEMS[id].name, icon: id, sub, ok: true };
  }
  if (e === 'throw') {
    const th = Object.keys(THROWN).filter((id) => bag.count(id) > 0);
    if (!th.length) return { label: 'Throw', icon: 'firebomb', sub: 'nothing to throw', ok: false };
    const id = arms.sel === 5 && arms.throwId && bag.count(arms.throwId) ? arms.throwId : th[0];
    return { label: `Throw: ${ITEMS[id].name}`, icon: id, sub: `${bag.count(id)} in the bag · trigger mid-swing`, ok: true, id };
  }
  if (e === 'heal') {
    const heal = Object.keys(HEAL).filter((id) => bag.count(id) > 0);
    return heal.length ? { label: 'Treat wounds', icon: heal[heal.length - 1], sub: heal.map((id) => `${bag.count(id)} ${ITEMS[id].name.toLowerCase()}`).join(' · '), ok: true }
      : { label: 'Treat wounds', icon: 'bandage', sub: 'nothing to treat with', ok: false };
  }
  if (e === 'hammer') return { label: 'Hammer', icon: 'hammer', sub: bag.count('hammer') ? 'builds and repairs · breaks furniture' : 'no hammer in the bag', ok: bag.count('hammer') > 0 };
  if (e === 'crowbar') return { label: 'Crowbar', icon: 'crowbar', sub: bag.count('crowbar') ? 'takes things apart · saves the nails' : 'no crowbar in the bag', ok: bag.count('crowbar') > 0 };
  if (e === 'eat') {
    const food = Object.keys(FOOD).filter((id) => bag.count(id) > 0);
    return food.length ? { label: 'Eat / drink', icon: food[0], sub: food.slice(0, 3).map((id) => `${bag.count(id)} ${ITEMS[id].name.toLowerCase()}`).join(' · '), ok: true }
      : { label: 'Eat / drink', icon: 'water', sub: 'nothing to eat', ok: false };
  }
  if (e === 'build') {
    const id = game && game.home && game.save.lastBuild, last = id && BUILD[id] && (game.home.s || isFree(id)) ? id : null;      // ловушкам убежище не нужно
    return last && BUILD[last] ? { label: `Build: ${BUILD[last].name}`, icon: 'hammer', sub: 'the last project again', ok: true }
      : { label: 'Last project', icon: '', sub: game && game.home && game.home.s ? 'nothing built yet' : 'only at home', ok: false };
  }
  if (e === 'det') {
    const n = game && game.sapper ? game.sapper.count(true) : 0;
    return { label: 'Detonator', icon: '', sub: n ? `${n} charge${n > 1 ? 's' : ''} set · the trigger sets them all off` : 'no charges set', ok: n > 0 };
  }
  if (e === 'lamp' && game && game.worn && game.worn.head) {
    // на голове фонарь или ПНВ — колесо включает его
    const id = game.worn.head.id, nv = id === 'nvg';
    return { label: nv ? 'Night vision' : 'Headlamp', icon: id, sub: (nv ? game.nv : game.lamp) ? 'on — turn it off' : 'off — turn it on', ok: true };
  }
  if (e === 'lamp') return bag.count('flashlight') ? { label: 'Flashlight', icon: 'flashlight', sub: game && game.lamp ? 'on — turn it off' : 'off — turn it on', ok: true } : { label: 'Flashlight', icon: 'flashlight', sub: 'no flashlight', ok: false };
  return null;
}

// Два последних выбора: новый встаёт первым, прежний первый — вторым (повтор того же ничего не меняет).
export function remember(hist, e) {
  if (!e || hist[0] === e) return hist;
  return [e, hist[0] || null];
}
