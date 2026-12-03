import * as THREE from 'three';
import { createApp, makeStore } from '../../engine/js/app.js';
import { Fx } from '../../engine/js/fx.js';
import { Menu } from '../../engine/js/ui3d.js';
import { Keys, PointerLook } from '../../engine/js/input.js';
import { Locomotion } from '../../engine/js/locomotion.js';
import { clamp, lerp } from '../../engine/js/util.js';
import { CFG } from './config.js';
import { World, THEMES } from './world.js';
import { Arrows } from './arrows.js';
import { Grenades } from './grenades.js';
import { Mines } from './mines.js';
import { Barrels } from './barrels.js';
import { Game, warmupSamples } from './game.js';
import { Sfx } from './audio.js';
import { Hud } from './hud.js';
import { PlayerBow } from './playerbow.js';
import { createBow } from './bow.js';
import { CardPicker, BuildStrip } from './cardui.js';

const $ = (id) => document.getElementById(id);
const store = makeStore('vr-archers-');
const sfx = new Sfx();

// ------------------------------------------------------------------ сцена

const canvas = $('scene');
const app = createApp({
  canvas,
  overlay: $('overlay'),
  vrButton: $('btn-vr'),
  desktopButton: $('btn-desktop'),
  note: $('xr-note'),
  far: 2400,
  hooks: {
    gesture: () => sfx.unlock(),
    desktop: playDesktop,
    overlay: onOverlay,
    vrStart: onVrStart,
    vrEnd: onVrEnd,
    frame: onFrame,
  },
});
const { scene, rig, camera, state, controllers } = app;
const EYE = app.eye;

state.best = Number(store.get('best', 0)) || 0;
state.bowHand = store.get('bowHand', CFG.bowHand) === 'left' ? 'left' : 'right';
const sizeSpec = (id) => CFG.mapSizes.find((m) => m.id === id) || CFG.mapSizes.find((m) => m.id === CFG.mapSizeDefault);
state.sizeId = sizeSpec(store.get('size', CFG.mapSizeDefault)).id;
const diffSpec = (id) => CFG.difficulties.find((d) => d.id === id) || CFG.difficulties.find((d) => d.id === CFG.difficultyDefault);
state.diffId = diffSpec(store.get('difficulty', CFG.difficultyDefault)).id;
state.rule = 'solo';   // solo | coop | duel; сетевой режим каждый раз выбирается заново (см. «сетевая игра»)

// ?theme=snow — все карты в одном оформлении (посмотреть на него, не дожидаясь жребия)
const params = new URLSearchParams(location.search);
if (THEMES[params.get('theme')]) World.fixedTheme = params.get('theme');
const world = new World(scene, sizeSpec(state.sizeId).cells, camera);
const fx = new Fx(scene, camera);
fx.gravity = CFG.gravity;
const arrows = new Arrows(scene, world, { fx, sfx });
const grenades = new Grenades(scene, world, { fx, sfx, arrows });
const mines = new Mines(scene, { fx });
const barrels = new Barrels(scene, { fx });
const hud = new Hud(camera);
// меню в шлеме: «старт» и два ряда кнопок — размер карты и уровень сложности
const SIZE_W = 0.7, SIZE_GAP = 0.06;
const optionRow = (prefix, items, y) => items.map((m, i) => ({
  id: prefix + m.id, label: m.short || m.name,
  w: SIZE_W, h: 0.31, x: (i - (items.length - 1) / 2) * (SIZE_W + SIZE_GAP), y, pw: 340, ph: 150,
}));
const menu = new Menu(scene, {
  onTop: true,
  hint: 'Trigger on a button or shoot it · rows: map size, difficulty',
  buttons: [
    { id: 'start', label: '▶  START', primary: true, w: 1.5, h: 0.44, x: 0, y: 1.62, pw: 640, ph: 188 },
    ...optionRow('size:', CFG.mapSizes, 1.1),
    ...optionRow('diff:', CFG.difficulties, 0.74),
  ],
});

// выбор карты усиления после зачищенного раунда
const picker = new CardPicker(scene);
// над меню с итогами игры — что было набрано из карт
const menuBuild = new BuildStrip(3.3, { label: 'YOUR CARDS' });
menuBuild.mesh.position.set(0, 3.3 + menuBuild.height / 2, 0);
menu.group.add(menuBuild.mesh);

// голова игрока в мире — по ней целятся лучники и считаются попадания
// present — игрок на карте (в шлеме или на экране), а не смотрит заставку
const player = { head: new THREE.Vector3(0, EYE, 0), vel: new THREE.Vector3(), yaw: 0, alive: false, present: false };
const prevHead = new THREE.Vector3();
let teleported = true;

const game = new Game({
  scene, world, arrows, grenades, mines, barrels, fx, sfx, hud,
  hooks: {
    placePlayer,
    onOver,
    onRound,
    onCards,
    settings: (size, diff) => applySettings({ size, diff }),
    haptic: (strength, ms) => app.pulse(vrBow.bowCtrl, strength, ms),
  },
});

function placePlayer(x, z, yaw) {
  if (state.mode === 'vr') {
    app.placeHead(x, z, yaw);
  } else {
    desk.x = x;
    desk.z = z;
    desk.eye = EYE;
    look.yaw = yaw;
    look.pitch = 0;
    // камера — сразу на место: надписи начала раунда берут размер по расстоянию до неё
    if (state.mode === 'desktop') {
      camera.position.set(x, EYE, z);
      camera.rotation.set(0, yaw, 0, 'YXZ');
    }
  }
  teleported = true;
}

// ----------------------------------------------------------- начало и конец игры

let menuAt = 0;       // когда показать меню в шлеме (после входа или проигрыша)
let lastResult = null;
// ?round=N — начать сразу с раунда N (чтобы посмотреть на поздних врагов, не проходя всё с начала)
const START_ROUND = Math.max(1, Math.floor(Number(params.get('round'))) || 1);
// ?mod=fog — каждый раунд с этим модификатором (id из CFG.mods)
if (CFG.mods.some((m) => m.id === params.get('mod'))) game.forceMod = params.get('mod');

function startGame() {
  // сетевую игру начинает хост — и только когда все в сборе
  if (session && (!session.isHost || session.waiting())) return;
  menu.visible = false;
  menuAt = 0;
  lastResult = null;
  $('result').hidden = true;
  hud.setMode(state.mode);
  hud.visible = true;
  game.start(START_ROUND);
}

// Раунд начался (в сетевой игре — по слову хоста): меню долой, табличка — перед глазами.
function onRound() {
  menu.visible = false;
  menuAt = 0;
  lastResult = null;
  if (state.mode !== 'none') {
    hud.setMode(state.mode);
    hud.visible = true;
  }
}

function onOver(stats) {
  if (session) {
    // сетевая игра: итог — на меню в комнате, и в шлеме, и на экране; рекорд одиночной игры не трогаем
    lastResult = { ...stats, record: false, build: game.build() };
    if (state.mode !== 'none') menuAt = app.now + 1.4;
    roomUi();
    return;
  }
  const record = stats.score > state.best;
  if (record) {
    state.best = stats.score;
    store.set('best', stats.score);
  }
  $('best').textContent = state.best;
  lastResult = { ...stats, record: record && stats.score > 0, build: game.build() };
  if (state.mode === 'vr') {
    menuAt = app.now + 1.4; // сначала пусть погаснет красная вспышка
  } else {
    // на экране итог показывает оверлей, а за ним — заставка
    hud.visible = false;
    deskBow.object.visible = false;
    $('result').textContent = `Game over · round ${stats.level} · score ${stats.score}${lastResult.record ? ' · new record!' : ''}`;
    $('result').hidden = false;
    $('btn-desktop').textContent = 'Play again';
    state.mode = 'none';
    look.unlock();
    app.showOverlay(true);
  }
}

// ------------------------------------------------------- карты усилений и навык

// Что написать над картами: зовут выбирать или уже ждём остальных (в сетевой игре — и сколько секунд осталось).
function pickerText() {
  const left = session && Number.isFinite(game.pickT) ? ` · ${Math.max(0, Math.ceil(game.pickT))} s` : '';
  if (!game.offer) return { title: 'WAITING FOR THE TEAM', sub: `Next round when everyone has chosen${left}` };
  const keys = game.offer.map((c, i) => i + 1).join(' · ');
  const how = state.mode === 'vr' ? 'Point and pull the trigger, or shoot a card' : `Press ${keys}, click or shoot a card`;
  return { title: 'CHOOSE A CARD', sub: how + left };
}

// Кнопки под картами: перебросить набор (пока есть перебросы) и отказаться от карты за сердечко или очки.
function pickerActions() {
  const r = game.skipReward, n = game.rerolls;
  return [
    { id: 'reroll', label: n > 0 ? `↻ REROLL · ${n} left` : '↻ NO REROLLS', key: 'R', off: n <= 0 },
    { id: 'skip', label: r === 'heart' ? 'SKIP · +♥' : `SKIP · +${r}`, key: 'X' },
  ];
}

// Игра предлагает карты (game.offer), ждёт остальных игроков (game.waitingPick) или выбор закончен.
function onCards() {
  if (state.mode === 'none' || (!game.offer && !game.waitingPick)) {
    picker.hide();
    return;
  }
  // карты встают перед игроком там, где он стоит и куда смотрит сейчас
  if (!picker.visible) {
    if (state.mode === 'vr') {
      app.headPos(player.head);
      player.yaw = app.headYaw();
    }
    picker.place(player.head.x, player.head.z, player.yaw);
  }
  const text = pickerText();
  if (game.offer) {
    picker.show(game.offer.map((c) => game.cardView(c)), {
      ...text, keys: state.mode === 'desktop', actions: pickerActions(), build: game.build(),
    });
  } else {
    picker.wait(text.title, text.sub);
  }
}

const _say = new THREE.Vector3();
// i — номер карты или кнопка под картами: 'reroll' — перебросить набор, 'skip' — отказаться от карты.
function chooseCard(i) {
  if (i === 'reroll') {
    if (!game.reroll()) sfx.click();
    return;
  }
  if (i === 'skip') {
    game.skipCard();
    return;
  }
  const card = game.offer?.[i];
  if (!card || !game.pick(i)) return;
  // навык: чем он включается — строкой под названием карты
  if (card.skill) {
    _say.set(player.head.x - Math.sin(player.yaw) * 1.6, player.head.y - 0.5, player.head.z - Math.cos(player.yaw) * 1.6);
    fx.popup(state.mode === 'vr' ? 'USE: BOW-HAND TRIGGER' : 'USE: F / RIGHT CLICK', _say, '#9fe8ff', 0.75);
  }
}

// Активный навык: на экране — F или правая кнопка мыши, в шлеме — курок руки с луком.
// target — враг, в которого в шлеме пришёлся удар рукой.
function useSkill(target = null) {
  if (state.paused || !game.skill) return false;
  camera.getWorldDirection(_aim);
  return game.useSkill(_aim, target);
}

// keep — только перерисовать (состав комнаты изменился), с места не двигать.
function showMenu(keep = false) {
  if (session) {
    // комната сетевой игры: кто в ней, чего ждём, чем кончилась прошлая игра
    const host = session.isHost, duel = state.rule === 'duel', n = session.count;
    let title = duel ? 'DUEL' : 'CO-OP', color = '#ffe14d';
    let line = `Room ${session.code} · ${n} player${n === 1 ? '' : 's'}`;
    if (lastResult && lastResult.rule === 'duel') {
      title = lastResult.won ? 'YOU WIN' : 'YOU LOSE';
      color = lastResult.won ? '#9dffb8' : '#ff5a6e';
      line = `You ${game.wins} : ${game.losses} opponent`;
    } else if (lastResult) {
      title = 'GAME OVER';
      color = '#ff5a6e';
      line = `Round ${lastResult.level} · team score ${lastResult.score}`;
    }
    const go = state.mode === 'desktop' ? ' (or press Enter)' : '';
    const wait = host ? session.waiting() || (lastResult ? `Shoot AGAIN for another game${go}` : `Shoot START when everyone is in${go}`)
      : !session.hostId ? 'Looking for the host…'
        : session.synced ? 'Waiting for the host to start' : 'A game is in progress — you join the next one';
    menu.setLabel('start', host ? (lastResult ? '↻  AGAIN' : '▶  START') : '…  WAIT');
    menu.show({ title, lines: [line, wait], color });
    menuBuild.set((!duel && lastResult?.build) || []);
  } else if (lastResult) {
    menuBuild.set(lastResult.build || []);
    menu.setLabel('start', '↻  RETRY');
    menu.show({
      title: 'GAME OVER',
      lines: [`Round ${lastResult.level} · score ${lastResult.score}`, lastResult.record ? 'New record!' : `Best: ${state.best}`],
      color: '#ff5a6e', gold: lastResult.record,
    });
  } else {
    menuBuild.set([]);
    menu.setLabel('start', '▶  START');
    menu.show({
      title: 'ARCHERS',
      lines: ['Find the archers before they find you', state.best > 0 ? `Best: ${state.best}` : 'Take a few practice shots first'],
      color: '#ffe14d',
    });
  }
  if (keep) return;
  // в 2.6 м перед игроком, лицом к нему
  const yaw = app.headYaw();
  menu.place(player.head.x - Math.sin(yaw) * 2.6, player.head.z - Math.cos(yaw) * 2.6, yaw);
}

function onMenu(id) {
  sfx.click();
  if (id === 'start') startGame();
  else if (id.startsWith('size:')) setSize(id.slice(5));
  else if (id.startsWith('diff:')) setDifficulty(id.slice(5));
}

// ------------------------------------------------------------ размер карты

// Отмечает выбранные размер и сложность в оверлее и в меню шлема; сама карта не трогается.
function markSize() {
  document.querySelectorAll('.size-card').forEach((c) => {
    const d = c.dataset;
    c.classList.toggle('active', d.size ? d.size === state.sizeId : d.diff ? d.diff === state.diffId : d.rule === state.rule);
  });
  menu.setActive('size:' + state.sizeId, 'diff:' + state.diffId);
}

// Выбор сложности. Игру не прерывает: враги сразу начинают двигаться и стрелять по-новому.
// В сетевой игре сложность и размер карты выбирает хост.
function setDifficulty(id) {
  if (session && !session.isHost) return;
  const spec = diffSpec(id);
  state.diffId = spec.id;
  store.set('difficulty', spec.id);
  game.diff = spec;
  markSize();
  session?.set({ diff: spec.id });
}

// Выбор размера. Идущая игра (на паузе) при этом заканчивается: карта строится заново.
function setSize(id) {
  if (session && !session.isHost) return;
  const spec = sizeSpec(id);
  if (spec.id === state.sizeId) return;
  state.sizeId = spec.id;
  store.set('size', spec.id);
  markSize();
  game.setSize(spec);
  if (session) {
    session.lobby();   // все обратно в комнату — на новую карту
    return;
  }
  if (state.mode === 'vr') {
    game.practice();
    app.headPos(player.head);
    showMenu();
  } else {
    if (state.mode === 'desktop') {
      state.mode = 'none';
      state.paused = false;
      hud.visible = false;
      deskBow.object.visible = false;
      $('btn-desktop').textContent = 'Play on screen';
    }
    game.demo();
  }
}

// Стрела, попавшая в кнопку меню, нажимает её, а попавшая в карту усиления — выбирает.
const _dir = new THREE.Vector3();
arrows.probe = (a, b, arrow) => {
  if ((!menu.visible && !picker.open) || arrow.owner !== 'player') return false;
  const len = _dir.copy(b).sub(a).length();
  if (len <= 1e-6) return false;
  _dir.divideScalar(len);
  const card = picker.raycast(a, _dir, len);
  if (card) {
    fx.burst(card.point, 0xffffff, 10, 2.5, 0.6);
    chooseCard(card.i);
    return true;
  }
  const hit = menu.raycast(a, _dir, len);
  if (!hit) return false;
  fx.burst(hit.point, 0xffffff, 10, 2.5, 0.6);
  onMenu(hit.id);
  return true;
};

// ------------------------------------------------------------ сетевая игра
//
// Одиночная игра сеть не трогает совсем: модуль сеанса (а с ним сетевой слой движка и Trystero) загружается,
// только когда игрок выбрал «Co-op» или «Duel» либо пришёл по ссылке с кодом комнаты. Выбор сетевого
// режима сразу открывает свою комнату (я в ней хост); в чужую входят по коду.

const RULES = [
  { id: 'solo', name: 'Single player', desc: 'You alone against the archers' },
  { id: 'coop', name: 'Co-op', desc: `Up to ${CFG.maxPlayers} players against the archers · no friendly fire` },
  { id: 'duel', name: 'Duel', desc: 'One on one · loot appears on the map' },
];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // без похожих друг на друга знаков
const roomCode = () => Array.from({ length: 4 }, () => CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0]).join('');
const cleanCode = (text) => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

let session = null;    // комната, в которой я сейчас (multi.js), или null
let opening = 0;       // номер последней попытки войти: ответ на более раннюю уже не нужен
let pendingCode = '';  // в какую комнату сейчас входим
let roomNote = '';     // что сказать о комнате: ошибка сети или почему её больше нет («хост ушёл»)
let roomNoteT = 0;     // таймер: сообщение об ошибке сети гаснет само

// Моя поза для остальных игроков: поворот головы, лук, рука на тетиве.
function pose(out) {
  camera.getWorldQuaternion(out.headQ);
  if (state.mode === 'vr') {
    const b = vrBow.bow.object;   // лук в шлеме стоит прямо в сцене
    out.hasBow = b.visible;
    out.bowP.copy(b.position);
    out.bowQ.copy(b.quaternion);
    out.hasHand = !!vrBow.drawCtrl;
    if (out.hasHand) vrBow.drawCtrl.getWorldPosition(out.hand);
    out.draw = vrBow.bow.draw;
    out.loaded = vrBow.drawing;
  } else {
    deskBow.object.getWorldPosition(out.bowP);
    deskBow.object.getWorldQuaternion(out.bowQ);
    deskBow.nock.getWorldPosition(out.hand);
    out.hasBow = out.hasHand = deskBow.object.visible;
    out.draw = deskBow.draw;
    out.loaded = deskBow.arrow.visible;
  }
  out.style = game.arrowType;
}

const netCtx = {
  scene, game, app, state, player, pose,
  rule: () => state.rule,
  apply: applySettings,
  onLobby,
  onChange: () => {
    roomNote = '';
    roomUi();
    if (menu.visible) showMenu(true);
  },
  onError: (text) => {
    roomNote = text;
    roomUi();
    clearTimeout(roomNoteT);
    roomNoteT = setTimeout(() => {
      if (session && roomNote === text) {
        roomNote = '';
        roomUi();
      }
    }, 15000);
  },
  onClosed: afterRoom,
};

// Настройки хоста — у гостя: режим, размер карты (сторона в клетках), сложность. Чего в d нет, то не меняется.
function applySettings(d) {
  const spec = CFG.mapSizes.find((m) => m.cells === d.size);
  if (spec && spec.id !== state.sizeId) {
    state.sizeId = spec.id;
    game.setSize(spec);
  }
  const diff = CFG.difficulties.find((x) => x.id === d.diff);
  if (diff) {
    state.diffId = diff.id;
    game.diff = diff;
  }
  if (d.rule) state.rule = d.rule;
  markSize();
  roomUi();
}

// Все в комнате: общая пустая карта, игра ещё не началась (или прервана). Меню — перед тем, кто уже на карте.
function onLobby() {
  lastResult = null;
  hud.visible = false;
  menu.visible = false;
  if (state.mode === 'vr') app.headPos(player.head);
  if (state.mode !== 'none') menuAt = app.now + 0.15;
  roomUi();
}

// Выбор режима. Сетевой — сразу открывает комнату; хост может сменить режим и на ходу (все вернутся в комнату).
function setRule(id) {
  if (session && !session.isHost) return;   // у гостя режим — как у хоста
  if (id === state.rule && (id === 'solo' || session || pendingCode)) return;
  state.rule = id;
  markSize();
  if (id === 'solo') leaveRoom();
  else if (session) session.lobby();
  else openRoom(roomCode(), true);
}

// Войти в комнату code; host — открыть её самому.
async function openRoom(code, host) {
  const ticket = ++opening;
  session?.close();
  session = null;
  pendingCode = code;
  roomNote = '';
  roomUi();
  try {
    const { Session } = await import('./multi.js');
    const s = await Session.open(code, host, netCtx);
    if (ticket !== opening) {
      s.close();
      return;
    }
    pendingCode = '';
    session = s;
    if (host) {
      s.lobby();
    } else if (!s.hostId) {
      // хост ещё не откликнулся: пока — своя пустая карта
      game.practice();
      onLobby();
    }
    roomUi();
  } catch (err) {
    if (ticket === opening) afterRoom(`Could not connect: ${err.message}`);
  }
}

function leaveRoom() {
  if (!session && !pendingCode) {
    roomNote = '';
    roomUi();
    return;
  }
  opening++;
  session?.close();
  afterRoom('');
}

// Комнаты больше нет (вышел сам, ушёл хост, не удалось войти): дальше — одиночная игра.
function afterRoom(reason = '') {
  session = null;
  pendingCode = '';
  roomNote = reason;
  state.rule = 'solo';
  lastResult = null;
  menu.visible = false;
  menuAt = 0;
  hud.visible = false;
  markSize();
  roomUi();
  if (state.mode === 'vr') {
    game.practice();
    app.headPos(player.head);
    showMenu();
    return;
  }
  if (state.mode === 'desktop') {
    state.mode = 'none';
    state.paused = false;
    deskBow.object.visible = false;
    look.unlock();
    $('btn-desktop').textContent = 'Play on screen';
    app.showOverlay(true);
  }
  game.demo();
}

// Подписи о комнате на стартовом экране.
function roomUi() {
  const s = session;
  let text;
  if (pendingCode) {
    text = `Connecting to room ${pendingCode}…`;
  } else if (!s) {
    text = roomNote || 'Pick Co-op or Duel to open a room, or join a friend’s room with its code.';
  } else if (s.isHost) {
    const n = s.count;
    text = `Room ${s.code} · you are the host · ${n} player${n === 1 ? '' : 's'} here. `
      + (roomNote || s.waiting() || 'Share the code or the link, enter the game and shoot START.');
  } else if (!s.hostId) {
    text = `Room ${s.code} · looking for the host… If nothing happens in half a minute, check the code.`;
  } else {
    text = `Room ${s.code} · ${s.count} players · `
      + (s.synced ? 'the host starts the game.' : 'a game is in progress — you join the next one.');
  }
  $('room-status').textContent = text;
  runUi();
  const code = s?.code || pendingCode;
  $('room-share').hidden = !code;
  $('room-join').hidden = !!code;
  if (code) $('room-link').value = `${location.origin}${location.pathname}?room=${code}`;
  // у гостя режим, карта и сложность — как у хоста: карточки не нажимаются
  document.body.classList.toggle('guest', !!s && !s.isHost);
}

// Наверху стартового экрана, пока идёт игра (пауза) и после неё: код комнаты сетевой игры — чтобы позвать
// друга, не разыскивая его ниже, — и карты, набранные за эту игру.
function runUi() {
  const code = session && game.playing ? session.code : '';
  const items = lastResult ? lastResult.build || [] : game.playing ? game.build() : [];
  $('run').hidden = !code && !items.length;
  $('run-room').hidden = !code;
  $('run-code').textContent = code;
  $('run-cards').hidden = !items.length;
  const box = $('run-build');
  box.textContent = '';
  for (const it of items) {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = it.text;
    chip.style.color = it.color;
    box.appendChild(chip);
  }
}

// ------------------------------------------------------------------ шлем

const loco = new Locomotion(app, { speed: CFG.moveSpeed });
const vrBow = new PlayerBow(app, { arrows, sfx, ammo: { peek: () => game.arrowType, take: () => game.useArrow() } });

// указка для меню на свободной руке
const laserGeo = new THREE.BoxGeometry(0.004, 0.004, 1).translate(0, 0, -0.5);
const laser = new THREE.Mesh(laserGeo, new THREE.MeshBasicMaterial({
  color: 0x7dffb0, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false,
}));
laser.renderOrder = 950;
laser.visible = false;

function assignHands() {
  const live = controllers.filter((c) => c.userData.connected && c.userData.source?.targetRayMode === 'tracked-pointer');
  // лук — в выбранной руке; если её контроллера нет, то в любом, что есть
  const bowCtrl = live.find((c) => c.userData.source.handedness === state.bowHand) || live[0] || null;
  const drawCtrl = live.find((c) => c !== bowCtrl) || null;
  vrBow.setHands(bowCtrl, drawCtrl);
  laser.removeFromParent();
  (drawCtrl || bowCtrl)?.add(laser);
}

// Луч указки контроллера c — в _o (начало) и _d (направление).
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
function ctrlRay(c) {
  c.getWorldPosition(_o);
  _d.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(_q));
}

for (const c of controllers) {
  c.addEventListener('connected', assignHands);
  c.addEventListener('disconnected', assignHands);
  c.addEventListener('selectstart', () => {
    sfx.unlock();
    if (state.paused) return;
    if (game.canShoot && vrBow.tryNock(c)) return;
    ctrlRay(c);
    const card = picker.raycast(_o, _d);
    if (card) {
      chooseCard(card.i);
      return;
    }
    const hit = menu.raycast(_o, _d);
    if (hit) {
      onMenu(hit.id);
      return;
    }
    // курок руки с луком — активный навык
    if (c === vrBow.bowCtrl && useSkill()) app.pulse(c, 0.6, 60);
  });
  c.addEventListener('selectend', () => vrBow.release(c));
  // боковая кнопка свободной руки — переложить лук в неё
  c.addEventListener('squeezestart', () => {
    if (c !== vrBow.drawCtrl || vrBow.drawing) return;
    const h = c.userData.source?.handedness;
    if (h !== 'left' && h !== 'right') return;
    state.bowHand = h;
    store.set('bowHand', h);
    assignHands();
    sfx.click();
  });
}

// Кнопки A / X (следующая стрела) и B / Y (предыдущая) на любом контроллере: срабатывают по нажатию.
const ARROW_BUTTONS = [[4, 1], [5, -1]];
function pollArrowButtons() {
  for (const c of controllers) {
    const buttons = c.userData.source?.gamepad?.buttons;
    const was = c.userData.held || (c.userData.held = {});
    for (const [i, dir] of ARROW_BUTTONS) {
      const down = !!buttons?.[i]?.pressed;
      if (down && !was[i] && game.cycleArrow(dir)) app.pulse(c, 0.3, 25);
      was[i] = down;
    }
  }
}

// Навык «Fist» в шлеме: удар настоящий — рука (любая) быстро движется и попадает во врага.
// Скорость руки считается относительно тела (rig): ходьба стиком за удар не сойдёт.
const PUNCH_SPEED = 1.2;   // м/с
const _hand = new THREE.Vector3();
function pollPunch(dt) {
  for (const c of controllers) {
    if (!c.userData.connected || dt <= 0) continue;
    const prev = c.userData.prevPos || (c.userData.prevPos = c.position.clone());
    const speed = prev.distanceTo(c.position) / dt;
    prev.copy(c.position);
    if (game.skill !== 'punch' || !game.skillReady || speed < PUNCH_SPEED) continue;
    c.getWorldPosition(_hand);
    const n = game.npcs.find((x) => x.alive && Math.hypot(x.x - _hand.x, x.z - _hand.z) < x.bodyR + 0.15
      && _hand.y > x.y && _hand.y < x.y + x.topY);
    if (n && useSkill(n)) {
      app.pulse(c, 1, 120);
      return;
    }
  }
}

let vrInitAt = 0;

function onVrStart() {
  menu.visible = false;
  hud.visible = false;
  deskBow.object.visible = false;
  // пустая карта: можно походить и пострелять до старта. В сетевой игре карта уже есть — общая.
  if (!session) {
    lastResult = null;
    game.practice();
  }
  assignHands();
  vrInitAt = app.now + 0.7;  // к этому моменту шлем уже отдал первую позу
}

function onVrEnd() {
  if (!session) game.demo();
  vrBow.hide();
  picker.hide();
  menu.visible = false;
  hud.visible = false;
  laser.visible = false;
  $('btn-desktop').textContent = 'Play on screen';
}

const _p = { x: 0, z: 0 };

function updateVR(dt) {
  if (vrInitAt && app.now > vrInitAt) {
    vrInitAt = 0;
    const s = (session && game.spawnAt) || world.spawn;
    if (!game.playing) {
      placePlayer(s.x, s.z, s.yaw);
      app.headPos(player.head);
      showMenu();
    } else if (session) {
      // вошёл, когда сетевая игра уже идёт
      placePlayer(s.x, s.z, s.yaw);
      hud.setMode('vr');
      hud.visible = true;
      onCards();
    }
  }
  if (menuAt && app.now > menuAt) {
    menuAt = 0;
    app.headPos(player.head);
    showMenu();
  }

  loco.speed = CFG.moveSpeed * game.speedMul;
  rig.position.y = game.jumpY;   // прыжок (навык): тело целиком поднимается над землёй
  const walked = loco.update(dt);
  const head = app.headPos(player.head);
  player.yaw = app.headYaw();
  // стиком сквозь стены не пройти; наклониться над низкой стеной своим телом — можно; в прыжке стены ниже ног не мешают
  _p.x = head.x; _p.z = head.z;
  world.resolve(_p, CFG.playerRadius, Math.max(game.jumpY, walked ? 0 : head.y - 0.2));
  if (_p.x !== head.x || _p.z !== head.z) {
    rig.position.x += _p.x - head.x;
    rig.position.z += _p.z - head.z;
    rig.updateMatrixWorld(true);
    head.x = _p.x; head.z = _p.z;
  }

  pollArrowButtons();
  pollPunch(dt);
  vrBow.update(dt);

  const pointer = vrBow.drawCtrl || vrBow.bowCtrl;
  laser.visible = (menu.visible || picker.open) && !!pointer && !vrBow.drawing;
  if (laser.visible) {
    ctrlRay(pointer);
    const card = picker.raycast(_o, _d), hit = card ? null : menu.raycast(_o, _d);
    picker.setHover(card ? card.i : -1);
    menu.setHover(hit ? hit.id : null);
    laser.scale.z = (card || hit)?.dist ?? 5;
  } else {
    picker.setHover(-1);
  }
}

// --------------------------------------------------------- режим «на экране»

const desk = { x: 0, z: 0, eye: EYE, draw: 0, drawing: false, reloadT: 0 };
const look = new PointerLook(canvas);
// чувствительность мыши: множитель к обычной, выбирается ползунком на стартовом экране
const BASE_SENS = look.sensitivity;
function setSens(mul) {
  const [lo, hi] = CFG.mouseSens;
  state.sens = clamp(Number(mul) || 1, lo, hi);
  look.sensitivity = BASE_SENS * state.sens;
  store.set('sens', state.sens);
  $('sens').value = state.sens;
  $('sens-value').textContent = `×${state.sens.toFixed(1)}`;
}
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyC', 'ControlLeft', 'ShiftLeft'];
const keys = new Keys(MOVE_KEYS, () => state.mode === 'desktop' && !state.paused);
const powerBar = $('power'), powerFill = $('power-fill');

// лук у правого нижнего края экрана
const deskBow = createBow();
deskBow.object.position.set(0.3, -0.2, -0.8);
deskBow.object.rotation.z = -0.3;
deskBow.object.scale.setScalar(0.75);
deskBow.object.visible = false;
camera.add(deskBow.object);

look.onUnlock = () => {
  if (state.mode === 'desktop' && !state.paused && game.playing) pause();
};
window.addEventListener('keydown', (e) => {
  if (state.mode !== 'desktop' || state.paused) return;
  if (e.code === 'Escape' || e.code === 'KeyP') pause();
  else if (e.code === 'Enter' && menu.visible) onMenu('start');   // вместо выстрела по кнопке
  else if (e.code === 'KeyE' && !e.repeat) game.cycleArrow(1);     // сменить стрелу на тетиве
  else if (e.code === 'KeyQ' && !e.repeat) game.cycleArrow(-1);
  else if (e.code === 'KeyF' && !e.repeat) useSkill();             // активный навык
  else if (picker.open && !e.repeat && /^(Digit|Numpad)[1-9]$/.test(e.code)) chooseCard(Number(e.code.slice(-1)) - 1);
  else if (picker.open && !e.repeat && e.code === 'KeyR') chooseCard('reroll');   // перебросить набор карт
  else if (picker.open && !e.repeat && e.code === 'KeyX') chooseCard('skip');     // отказаться от карты
});
// …или колёсиком мыши (тачпад сыплет событиями — не чаще раза в 0,14 с)
let wheelAt = 0;
canvas.addEventListener('wheel', (e) => {
  if (state.mode !== 'desktop' || state.paused) return;
  e.preventDefault();
  if (!e.deltaY || app.now - wheelAt < 0.14) return;
  wheelAt = app.now;
  game.cycleArrow(e.deltaY > 0 ? 1 : -1);
}, { passive: false });
window.addEventListener('blur', () => {
  if (state.mode === 'desktop' && !state.paused && game.playing) pause();
});

canvas.addEventListener('mousedown', (e) => {
  if (state.mode !== 'desktop' || state.paused) return;
  if (e.button === 2) useSkill();   // правая кнопка — активный навык
  if (e.button !== 0) return;
  sfx.unlock();
  if (!look.locked) look.lock();
  // щелчок по карте усиления, на которую смотрит прицел, выбирает её — лук при этом не натягивается
  if (picker.open) {
    camera.getWorldDirection(_aim);
    const card = picker.raycast(player.head, _aim);
    if (card) {
      chooseCard(card.i);
      return;
    }
  }
  if (desk.reloadT <= 0 && !desk.drawing && game.canShoot) {
    desk.drawing = true;
    desk.draw = 0;
    sfx.creak();
  }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) deskRelease();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

const _tip = new THREE.Vector3(), _aim = new THREE.Vector3();

function deskRelease() {
  if (!desk.drawing) return;
  const power = desk.draw;
  desk.drawing = false;
  desk.draw = 0;
  if (state.mode !== 'desktop' || state.paused || power < CFG.minPower) return;
  // Стрела вылетает строго по линии прицела — из точки перед глазами, а не от лука в углу экрана:
  // от лука она шла бы под углом к взгляду и на любой дальности, кроме одной, ложилась бы правее прицела.
  // Дальше — как у всех стрел: гравитация тянет её вниз.
  camera.updateMatrixWorld(true);
  camera.getWorldDirection(_aim);
  _tip.copy(camera.position).addScaledVector(_aim, 0.2);   // ближе, чем радиус тела: за стену, к которой прижался, стрела не попадёт
  arrows.spawn(_tip, _aim.multiplyScalar(lerp(CFG.arrowSpeedMin, CFG.arrowSpeedMax, power)), 'player', game.useArrow());
  sfx.twang(1, power);
  desk.reloadT = CFG.reloadTime;
}

function updateDesktop(dt) {
  // обзор стрелками — запасной вариант, если мышь не захватилась
  look.rotate(
    ((keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0)) * dt * 1.9,
    ((keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0)) * dt * 1.3,
  );
  const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const crouch = keys.any('Space', 'KeyC', 'ControlLeft', 'ShiftLeft');
  if (f || r) {
    const k = (CFG.moveSpeed * game.speedMul * (crouch ? 0.5 : 1) * dt) / Math.hypot(f, r);
    const sin = Math.sin(look.yaw), cos = Math.cos(look.yaw);
    desk.x += (-sin * f + cos * r) * k;
    desk.z += (-cos * f - sin * r) * k;
  }
  world.resolve(desk, CFG.playerRadius, game.jumpY);   // в прыжке (навык) стены ниже ног не мешают
  desk.eye += clamp((crouch ? 0.95 : EYE) - desk.eye, -dt * 4, dt * 4);
  camera.position.set(desk.x, desk.eye + game.jumpY, desk.z);
  camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
  player.head.copy(camera.position);
  player.yaw = look.yaw;
  // карта усиления, на которую смотрит прицел, подсвечивается
  if (picker.open) {
    camera.getWorldDirection(_aim);
    const card = picker.raycast(player.head, _aim);
    picker.setHover(card ? card.i : -1);
  }
  if (menuAt && app.now > menuAt) {
    // меню комнаты сетевой игры — оно и на экране в мире: по кнопке стреляют (или Enter)
    menuAt = 0;
    showMenu();
  }

  if (desk.reloadT > 0) desk.reloadT -= dt;
  if (deskBow.style !== game.arrowType) deskBow.setArrow(deskBow.style = game.arrowType);
  if (desk.drawing) desk.draw = Math.min(1, desk.draw + dt / CFG.deskDrawTime);
  deskBow.setDraw(desk.draw * CFG.maxDraw * 0.8);
  deskBow.arrow.visible = desk.reloadT <= 0 && game.canShoot;
  powerBar.hidden = !desk.drawing;
  powerFill.style.width = `${Math.round(desk.draw * 100)}%`;
}

// --------------------------------------------------------------- оверлей

function onOverlay(show) {
  const playingOnScreen = state.mode === 'desktop' && !show;
  $('crosshair').hidden = !playingOnScreen;
  canvas.classList.toggle('playing', playingOnScreen);
  if (show) {
    powerBar.hidden = true;
    runUi();
  }
}

function pause() {
  keys.clear();
  desk.drawing = false;
  desk.draw = 0;
  $('btn-desktop').textContent = game.playing || session ? 'Continue' : 'Play on screen';
  app.pause();
  look.unlock();
}

function playDesktop() {
  const resume = state.mode === 'desktop' && (game.playing || !!session);
  app.playDesktop();
  rig.position.set(0, 0, 0);
  rig.rotation.set(0, 0, 0);
  deskBow.object.visible = true;
  look.lock();
  if (resume) return;
  if (!session) {
    startGame();
    return;
  }
  // сетевая игра: встать на своё место — в комнате (там меню) или прямо в идущей игре
  const s = game.spawnAt || world.spawn;
  placePlayer(s.x, s.z, s.yaw);
  if (game.playing) {
    hud.setMode('desktop');
    hud.visible = true;
    player.head.set(s.x, EYE, s.z);
    player.yaw = s.yaw;
    onCards();
  } else {
    menuAt = app.now + 0.15;
  }
}

// ------------------------------------------------------------------ цикл

const _inst = new THREE.Vector3();

function onFrame(dt, now) {
  // сетевая игра на паузе не стоит: остальные играют дальше, а я просто не двигаюсь
  if (state.paused && !session) return;

  if (state.paused) {
    // стою где стоял
  } else if (state.mode === 'vr') {
    updateVR(dt);
  } else if (state.mode === 'desktop') {
    updateDesktop(dt);
  } else {
    // заставка: камера облетает арену, по которой бродят лучники
    const a = now * 0.06, r = world.half * 1.55;
    camera.position.set(Math.sin(a) * r, world.half * 0.75, Math.cos(a) * r);
    camera.lookAt(0, 1, 0);
    player.head.set(0, -100, 0);
  }

  // скорость головы — лучники берут по ней упреждение
  if (teleported) {
    teleported = false;
    player.vel.set(0, 0, 0);
  } else if (dt > 0) {
    _inst.copy(player.head).sub(prevHead).divideScalar(dt);
    player.vel.lerp(_inst, Math.min(1, dt * 6));
  }
  prevHead.copy(player.head);

  player.present = state.mode !== 'none';
  arrows.listener.copy(player.head);
  session?.update(dt);
  game.update(dt, player);
  // в сетевой игре над картами идёт отсчёт времени на выбор
  if (picker.visible && session) {
    const text = pickerText();
    picker.setTitle(text.title, text.sub);
  }
  arrows.update(dt);
  grenades.update(dt);
  world.update(dt);
  fx.update(dt);
}

// ------------------------------------------------------------------ старт

// карточки размеров карты и уровней сложности
function addCard(box, key, id, name, desc, pick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'size-card';
  b.dataset[key] = id;
  b.innerHTML = '<span class="name"></span><span class="desc"></span>';
  b.querySelector('.name').textContent = name;
  b.querySelector('.desc').textContent = desc;
  b.addEventListener('click', pick);
  $(box).appendChild(b);
}
for (const r of RULES) addCard('mode-cards', 'rule', r.id, r.name, r.desc, () => setRule(r.id));
for (const m of CFG.mapSizes) addCard('size-cards', 'size', m.id, m.name, `${m.cells} × ${m.cells} m · up to ${m.max} enemies`, () => setSize(m.id));
for (const d of CFG.difficulties) addCard('diff-cards', 'diff', d.id, d.name, d.desc, () => setDifficulty(d.id));
game.diff = diffSpec(state.diffId);
markSize();
game.limits(sizeSpec(state.sizeId));

$('best').textContent = state.best;
game.demo();
app.showOverlay(true);

$('sens').min = CFG.mouseSens[0];
$('sens').max = CFG.mouseSens[1];
$('sens').addEventListener('input', (e) => setSens(e.target.value));
setSens(store.get('sens', 1));

// комната: войти по коду, выйти, скопировать ссылку; ?room=КОД — войти сразу
const joinTyped = () => {
  const code = cleanCode($('room-code').value);
  if (code.length === 4) openRoom(code, false);
  else $('room-code').focus();
};
$('btn-join').addEventListener('click', joinTyped);
$('room-code').addEventListener('keydown', (e) => { if (e.code === 'Enter') joinTyped(); });
$('room-code').addEventListener('input', (e) => { e.target.value = cleanCode(e.target.value); });
$('btn-leave').addEventListener('click', leaveRoom);
const copyLink = (btn, label) => {
  $('room-link').select();
  navigator.clipboard?.writeText($('room-link').value).then(() => {
    btn.textContent = 'Copied';
    setTimeout(() => { btn.textContent = label; }, 1500);
  }).catch(() => {});
};
$('btn-copy').addEventListener('click', () => copyLink($('btn-copy'), 'Copy link'));
$('btn-copy-run').addEventListener('click', () => copyLink($('btn-copy-run'), 'Copy invite link'));
roomUi();
const invited = cleanCode(params.get('room') || '');
if (invited.length === 4) openRoom(invited, false);
// шейдеры всего, что появится позже (гранаты, мины, взрывы, сердечки, меню), собираются, пока игрок смотрит на заставку
app.warmup(warmupSamples());

if (params.has('debug')) {
  window.vrArchers = {
    THREE, app, scene, camera, rig, world, game, arrows, grenades, mines, barrels, setSize, setDifficulty, setRule, openRoom, leaveRoom,
    state, menu, hud, fx, player, desk, look, keys, vrBow, deskBow, CFG, startGame, deskRelease, setSens,
    picker, chooseCard, useSkill, menuBuild,
    get session() { return session; },
  };
}
