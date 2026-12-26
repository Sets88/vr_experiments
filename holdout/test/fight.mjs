// Бот-стрелок: можно ли выйти из боя. Запуск из корня репозитория: node holdout/test/fight.mjs
//
// Бот — честный игрок без уловок: стоит на улице, нажимает не чаще трёх раз в секунду, мажет в среднем на
// градус, на перезарядку тратит три секунды, от выстрелов не уворачивается; с ножом и битой бежит к цели. Оружие берётся из таблицы игры
// (items.js), машины — настоящие (robots.js), улица — настоящая, со своими машинами у тротуаров и фонарями.
// Стрела летит по дуге, как в игре; бот целит с поправкой на падение, но без упреждения.
import { trial, series } from './bot.mjs';
import { RCFG } from '../js/robots.js';
import { SAFES } from '../js/places.js';
import { MAX_HP } from '../js/items.js';

let failed = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failed++; console.log('  FAIL', msg); } };

const patrol = [['sentry', 22], ['sentry', 23.5], ['sentry', 25]];
const res = {
  knifeCrawler: series('knife vs crawler', 'knife', [['crawler', 14]]),
  batCrawler: series('bat vs crawler', 'bat', [['crawler', 14]]),
  bowCrawler: series('bow vs crawler', 'bow', [['crawler', 14]]),
  pistolCrawler: series('pistol vs crawler', 'pistol', [['crawler', 14]]),
  knifeDrone: series('knife vs drone', 'knife', [['drone', 18]]),
  bowDrone: series('bow vs drone', 'bow', [['drone', 18]]),
  pistolDrone: series('pistol vs drone', 'pistol', [['drone', 18]]),
  knifeSentry: series('knife vs one sentry', 'knife', [['sentry', 22]]),
  bowSentry: series('bow vs one sentry', 'bow', [['sentry', 22]]),
  pistolSentry: series('pistol vs one sentry', 'pistol', [['sentry', 22]]),
  pistolTwo: series('pistol vs two sentries', 'pistol', patrol.slice(0, 2)),
  knifePatrol: series('knife vs patrol of three', 'knife', patrol),
  bowPatrol: series('bow vs patrol of three', 'bow', patrol),
  pistolPatrol: series('pistol vs patrol of three', 'pistol', patrol),
  knifeBehind: series('knife, crawler unaware', 'knife', [['crawler', 4]], { alert: false, behind: true }),
  bowUnaware: series('bow, sentry unaware (back)', 'bow', [['sentry', 16]], { alert: false, behind: true }),
  // район 1: класс брони 1. Свинцом — отступать, оболочечными — пройти можно
  leadWarden: series('pistol, lead, vs warden', 'pistol', [['warden', 22]], { rounds: 32 }),
  jackWarden: series('pistol, jacketed, vs warden', 'pistol', [['warden', 22]], { rounds: 32, ammo: 'ammo9j' }),
  leadHunter: series('pistol, lead, vs hunter', 'pistol', [['hunter', 16]], { rounds: 32 }),
  jackHunter: series('pistol, jacketed, vs hunter', 'pistol', [['hunter', 16]], { rounds: 32, ammo: 'ammo9j' }),
  jackTwo: series('pistol, jacketed, vs two wardens', 'pistol', [['warden', 22], ['warden', 23.5]], { rounds: 40, ammo: 'ammo9j' }),
  carbTwo: series('carbine, jacketed, vs two wardens', 'carbine', [['warden', 22], ['warden', 23.5]], { rounds: 40, ammo: 'ammo76j' }),
  knifeHunter: series('knife vs hunter', 'knife', [['hunter', 14]]),
  bladeHunter: series('steel blade vs hunter', 'blade', [['hunter', 14]]),
  jackGuard: series('pistol, jacketed, vs guard', 'pistol', [['guard', 9]], { rounds: 32, ammo: 'ammo9j' }),
};

ok(res.pistolCrawler.win >= 38 && res.pistolDrone.win >= 34, 'a pistol settles a lone crawler or drone');
ok(res.knifeCrawler.win >= 30 && res.knifeCrawler.hp < 95, `a knife takes a crawler, at a price (${res.knifeCrawler.win}/40, ${res.knifeCrawler.hp.toFixed(0)} health left)`);
ok(res.batCrawler.win >= res.knifeCrawler.win, 'a bat is no worse than a knife against a crawler');
ok(res.bowDrone.win >= 24, `a bow brings a drone down more often than not (${res.bowDrone.win}/40)`);
ok(res.pistolSentry.win >= 34, `a pistol beats one sentry (${res.pistolSentry.win}/40)`);
ok(res.pistolPatrol.win >= 4 && res.pistolPatrol.win <= 33, `a pistol against a whole patrol in the open is a way out, not a plan (${res.pistolPatrol.win}/40)`);
ok(res.pistolTwo.win > res.pistolPatrol.win, 'two sentries are easier than three');
ok(res.knifePatrol.win <= 4, `a knife against a patrol in the open is death (${res.knifePatrol.win}/40)`);
ok(res.knifeBehind.win === 40 && res.knifeBehind.hp === MAX_HP, 'a knife from behind kills a crawler before it turns');
ok(res.bowUnaware.win >= 30, `an arrow in the back of an unaware sentry usually ends it (${res.bowUnaware.win}/40)`);

ok(res.leadWarden.win <= 6, `district 1 with lead rounds: a warden is a reason to retreat (${res.leadWarden.win}/40)`);
ok(res.jackWarden.win >= 26, `with jacketed rounds a warden can be beaten (${res.jackWarden.win}/40)`);
ok(res.leadHunter.hp <= 45 && res.jackHunter.win >= 34 && res.jackHunter.hp >= 80, `a hunter: with lead it costs most of your health (${res.leadHunter.hp.toFixed(0)} left), with jacketed almost nothing (${res.jackHunter.hp.toFixed(0)} left)`);
ok(res.carbTwo.win > res.jackTwo.win, `a carbine handles two wardens better than a pistol (${res.carbTwo.win} against ${res.jackTwo.win})`);
ok(res.bladeHunter.win >= res.knifeHunter.win + 15, `a steel blade cuts class 1, a kitchen knife does not (${res.bladeHunter.win} against ${res.knifeHunter.win})`);
// экономика похода в участок: охрана внутри и один патруль стражей по дороге — сколько оболочечных патронов
{
  const guards = RCFG.guards.duty + RCFG.guards.armory, need = Math.ceil(guards * res.jackGuard.shots + 2 * res.jackWarden.shots), back = SAFES.armory.loot.find((x) => x[0] === 'ammo9j')[1];
  console.log(`the station: ${guards} guards × ${res.jackGuard.shots.toFixed(1)} rounds + a patrol of two wardens × ${res.jackWarden.shots.toFixed(1)} = about ${need} jacketed rounds (${Math.ceil(need / 6)} batches at the press); the safe gives ${back} back`);
  ok(need >= 18 && need <= 60 && back < need, `the station takes preparation: ${need} jacketed rounds, more than its safe returns`);
}
console.log(failed ? `${failed} of ${checks} checks FAILED` : `all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
