import * as THREE from 'three';
import { createApp, makeStore } from '../../engine/js/app.js';
import { Fx } from '../../engine/js/fx.js';
import { Locomotion } from '../../engine/js/locomotion.js';
import { disposeTree, clamp } from '../../engine/js/util.js';
import { TABLE, LEVELS, MODES, PLAYER_Z, RACKET } from './config.js';
import { ENVS } from './environments.js';
import { Game } from './game.js';
import { Sfx } from './audio.js';
import { createTable } from './table.js';
import { createRacket, HandRacket } from './racket.js';
import { DeskPlayer } from './desk.js';
import { Scoreboard, createMenu } from './ui3d.js';

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const store = makeStore('vr-pingpong-');
const pick = (list, id) => list.find((x) => x.id === id) || list[0];

let showFps = query.has('fps') || store.get('fps', 'off') === 'on';   // замер темпа кадров под табло
const sfx = new Sfx();

// ------------------------------------------------------------------ сцена

// Стол стоит в начале координат, игрок — у ближнего торца (z = PLAYER_Z) лицом к -Z.
const canvas = $('scene');
const app = createApp({
  canvas,
  overlay: $('overlay'),
  vrButton: $('btn-vr'),
  desktopButton: $('btn-desktop'),
  note: $('xr-note'),
  fov: 58,
  near: 0.03,
  hooks: {
    gesture: () => sfx.unlock(),
    desktop: playDesktop,
    overlay: onOverlay,
    vrStart: onVrStart,
    vrEnd: onVrEnd,
    frame: onFrame,
    stats: (s) => board.stats(showFps ? s : null),
  },
});
const { scene, camera, state, controllers } = app;

const table = createTable();
scene.add(table.group);
const fx = new Fx(scene, camera);
const board = new Scoreboard(scene);
const menu = createMenu(scene, MODES, LEVELS, ENVS);

// state.mode / state.paused ведёт движок, остальное — наше
state.envId = pick(ENVS, store.get('env', 'apartment')).id;
state.levelId = pick(LEVELS, store.get('level', 'casual')).id;
state.modeId = pick(MODES, store.get('mode', 'practice')).id;
state.hand = store.get('hand', 'right') === 'left' ? 'left' : 'right';   // в какой руке ракетка
state.tilt = clamp(Number(store.get('tilt', 40)) || 0, -20, 80);         // наклон ракетки вперёд, градусы

let env = null;
let runMode = null;      // режим идущей игры (в меню можно выбрать другой — тогда «старт» начнёт заново)
let frozen = false;      // пауза в шлеме: открыто меню

const game = new Game({
  scene, fx, sfx,
  hud: setHud,
  haptic: (strength, ms) => app.pulse(racketCtrl, strength, ms),
  cheer: (amount) => {
    if (!env?.cheer) return;
    env.cheer(amount);
    sfx.cheer(amount);
  },
  onOver(score) {
    const won = score.winner === 'player';
    sfx.match(won);
    env?.cheer?.(1);
    board.visible = false;
    fx.clearPopups();
    openMenu('over', {
      won,
      line1: score.bestOf > 1 ? `Games ${score.games.player} : ${score.games.npc}` : `${score.history[0].player} : ${score.history[0].npc}`,
      line2: score.bestOf > 1 ? score.history.map((h) => `${h.player}:${h.npc}`).join('   ') : pick(LEVELS, state.levelId).name,
    });
    $('btn-desktop').textContent = 'Play on screen';
    setHud(null);
  },
});

// --------------------------------------------------------------- настройки

function setEnv(id) {
  const meta = pick(ENVS, id);
  if (env) {
    scene.remove(env.group);
    disposeTree(env.group);
  }
  env = meta.build();
  scene.add(env.group);
  scene.fog = env.fog || null;
  scene.background.set(env.background ?? 0x000000);
  table.setColor(env.table);
  game.setEnv(env);
  state.envId = meta.id;
  store.set('env', meta.id);
  syncChoices();
  app.warmup();
  app.repace();   // другая сцена — другая нагрузка: частоту кадров шлема подобрать заново
}

function setLevel(id) {
  const level = pick(LEVELS, id);
  state.levelId = level.id;
  store.set('level', level.id);
  game.setLevel(level);
  syncChoices();
}

function setMode(id) {
  state.modeId = pick(MODES, id).id;
  store.set('mode', state.modeId);
  syncChoices();
  if (menu.visible && menu.kind === 'pause') menu.setLabel('start', state.modeId === runMode ? '▶  RESUME' : '▶  START');
}

function setHand(hand) {
  state.hand = hand;
  store.set('hand', hand);
  loco.moveHand = hand === 'right' ? 'left' : 'right';
  syncChoices();
  assignHands();
}

function syncChoices() {
  menu.setActive('mode:' + state.modeId, 'level:' + state.levelId, 'env:' + state.envId);
  const chosen = { mode: state.modeId, level: state.levelId, env: state.envId, hand: state.hand };
  document.querySelectorAll('[data-pick]').forEach((c) => c.classList.toggle('active', chosen[c.dataset.pick] === c.dataset.id));
}

// ------------------------------------------------------ ракетка и мяч в руках

// На экране ракетка висит в сцене и ходит за курсором; в шлеме — закреплена в руке.
const racket = createRacket();
const holder = new THREE.Group();        // крепление к кисти: рукоять — в ладони
const handRacket = new HandRacket(racket);
const anchor = new THREE.Object3D();     // место мяча в свободной руке
const desk = new DeskPlayer(camera, racket, scene);
const loco = new Locomotion(app, { speed: 1.2, moveHand: state.hand === 'right' ? 'left' : 'right', turnHand: 'none' });

let racketCtrl = null, ballCtrl = null;

const gripOf = (c) => (c.userData.source?.gripSpace ? app.grips[c.userData.index] : c);

// Ракетка в пространстве рукояти (grip space): ось -Z идёт вдоль зажатого в кулаке стержня к большому
// пальцу, ось X — сквозь ладонь (тыльная сторона правой кисти смотрит в +X, левой — в -X).
// Лопасть — продолжение рукояти, красная накладка — со стороны ладони; tilt клонит лопасть вперёд.
const _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3();
const _m = new THREE.Matrix4(), _tq = new THREE.Quaternion(), _xAxis = new THREE.Vector3(1, 0, 0);

function placeRacket(handedness) {
  const s = handedness === 'left' ? 1 : -1;
  _m.makeBasis(_bx.set(0, -s, 0), _by.set(0, 0, -1), _bz.set(s, 0, 0));
  holder.quaternion.setFromRotationMatrix(_m).premultiply(_tq.setFromAxisAngle(_xAxis, -THREE.MathUtils.degToRad(state.tilt)));
  holder.position.set(0, 0, 0);
  holder.add(racket);
  racket.position.set(0, RACKET.blade, 0);
  racket.rotation.set(0, 0, 0);
}

function assignHands() {
  if (state.mode !== 'vr') return;
  const live = controllers.filter((c) => c.userData.connected);
  racketCtrl = app.hand(state.hand) || live[0] || null;
  ballCtrl = live.find((c) => c !== racketCtrl) || null;
  if (racketCtrl) {
    gripOf(racketCtrl).add(holder);
    placeRacket(racketCtrl.userData.source?.handedness || state.hand);
  } else holder.removeFromParent();
  if (ballCtrl) {
    gripOf(ballCtrl).add(anchor);
    anchor.position.set(0, -0.03, -0.09);   // над кулаком, чуть впереди
  } else anchor.removeFromParent();
  racket.visible = !!racketCtrl;
  handRacket.reset();
  handValid = false;
}

// На экране ракетка полупрозрачная: она между камерой и мячом и не должна его закрывать.
function ghost(on) {
  const m = racket.material;
  if (m.transparent === on) return;
  m.transparent = on;
  m.opacity = on ? 0.62 : 1;
  m.needsUpdate = true;
}

function racketToDesktop() {
  racketCtrl = ballCtrl = null;
  holder.removeFromParent();
  anchor.removeFromParent();
  scene.add(racket);
  racket.visible = true;
  ghost(true);
}

// лазерные указки для меню
const lasers = controllers.map((c) => {
  const geo = new THREE.BoxGeometry(0.003, 0.003, 1).translate(0, 0, -0.5);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    color: 0x5adcff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
  }));
  m.visible = false;
  c.add(m);
  return m;
});

for (const c of controllers) {
  c.addEventListener('connected', assignHands);
  c.addEventListener('disconnected', assignHands);
  c.addEventListener('selectstart', () => {
    sfx.unlock();
    if (menu.visible) {
      const hit = rayOf(c) && menu.raycast(_o, _d);
      if (hit) onMenu(hit.id);
    } else tossVR();
  });
  // боковая кнопка «хват» — переложить ракетку в эту руку
  c.addEventListener('squeezestart', () => {
    const h = c.userData.source?.handedness;
    if (c !== racketCtrl && (h === 'left' || h === 'right')) {
      setHand(h);
      sfx.click();
    }
  });
}

// ------------------------------------------------------------ шлем: руки

const head = new THREE.Vector3(), hand = new THREE.Vector3(), handPrev = new THREE.Vector3(), handVel = new THREE.Vector3();
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _v = new THREE.Vector3();
let handValid = false;

function rayOf(c) {
  c.getWorldPosition(_o);
  c.getWorldQuaternion(_q);
  _d.set(0, 0, -1).applyQuaternion(_q).normalize();
  return true;
}

// Где мяч перед подачей: в свободной руке, а если контроллер один — перед грудью.
function trackHand(dt) {
  if (ballCtrl) anchor.getWorldPosition(hand);
  else {
    const yaw = app.headYaw();
    hand.set(head.x - Math.sin(yaw) * 0.35 - Math.cos(yaw) * 0.15, head.y - 0.45, head.z - Math.cos(yaw) * 0.35 + Math.sin(yaw) * 0.15);
  }
  if (handValid && dt > 0) handVel.lerp(_v.subVectors(hand, handPrev).divideScalar(dt), 0.5);
  else handVel.set(0, 0, 0);
  handPrev.copy(hand);
  handValid = true;
}

// Курок подбрасывает мяч: вверх не слабее 2 м/с (это ~20 см), а движение руки добавляет высоты.
function tossVR() {
  if (frozen) return;
  if (game.playerToss(clamp(handVel.x * 0.5, -1, 1), clamp(handVel.y, 2.0, 4.2), clamp(handVel.z * 0.5, -1, 1))) sfx.toss();
}

// Кнопки A / B / X / Y открывают и закрывают меню посреди игры.
function pollButtons() {
  for (const c of controllers) {
    const b = c.userData.source?.gamepad?.buttons;
    const down = !!(b && (b[4]?.pressed || b[5]?.pressed));
    if (down && !c.userData.menuBtn) toggleMenu();
    c.userData.menuBtn = down;
  }
}

// ------------------------------------------------------------------- меню

function openMenu(kind, info) {
  menu.setPlace(state.mode === 'desktop');
  menu.open(kind, info);
  syncChoices();
  if (kind === 'pause') menu.setLabel('start', state.modeId === runMode ? '▶  RESUME' : '▶  START');
  game.npc.aside = true;
  frozen = kind === 'pause';
  syncCursor();
}

function closeMenu() {
  menu.visible = false;
  menu.setHover(null);
  game.npc.aside = false;
  frozen = false;
  handRacket.reset();
  syncCursor();
}

function toggleMenu() {
  if (state.mode !== 'vr') return;
  if (menu.visible) {
    if (menu.kind === 'pause') closeMenu();
  } else if (game.playing) {
    openMenu('pause');
    sfx.click();
  }
}

function onMenu(id) {
  sfx.click();
  if (id === 'start') {
    if (menu.kind === 'pause' && state.modeId === runMode && game.playing) closeMenu();
    else startGame();
  } else if (id.startsWith('mode:')) setMode(id.slice(5));
  else if (id.startsWith('level:')) setLevel(id.slice(6));
  else if (id.startsWith('env:')) setEnv(id.slice(4));
}

function startGame() {
  closeMenu();
  fx.clearPopups();
  if (state.mode === 'vr') {
    app.placeHead(0, PLAYER_Z, 0);
    game.serveHint = 'Trigger tosses the ball';
  } else {
    game.serveHint = 'Click to toss the ball, then sweep the racket through it';
    desk.reset();
  }
  runMode = state.modeId;
  board.visible = true;
  game.start(pick(MODES, runMode));
}

// --------------------------------------------------------- режим «на экране»

const hudEl = $('hud');
const mouse = new THREE.Vector2();
const raycaster = new THREE.Raycaster();

function setPointer(e) {
  mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  desk.setPointer(mouse.x, mouse.y, performance.now() / 1000);
}

function tossDesk() {
  if (game.playerToss((Math.random() - 0.5) * 0.06, 2.5, 0)) sfx.toss();
}

canvas.addEventListener('pointermove', setPointer);
canvas.addEventListener('pointerdown', (e) => {
  if (state.mode !== 'desktop' || state.paused) return;
  e.preventDefault();
  setPointer(e);
  sfx.unlock();
  if (menu.visible) {
    camera.updateMatrixWorld();
    raycaster.setFromCamera(mouse, camera);
    const hit = menu.raycast(raycaster.ray.origin, raycaster.ray.direction);
    if (hit) onMenu(hit.id);
  } else tossDesk();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  if (state.mode !== 'desktop') return;
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (!state.paused) pause();
  } else if (!state.paused && (e.code === 'Space' || e.code === 'Enter')) {
    e.preventDefault();
    if (menu.visible) onMenu('start'); else tossDesk();
  }
});
window.addEventListener('blur', () => {
  if (state.mode === 'desktop' && !state.paused && game.playing) pause();
});

const CAM = new THREE.Vector3(0, 1.56, TABLE.L / 2 + 1.45), LOOK = new THREE.Vector3(0, 0.84, -0.35);

function updateDesktop(dt) {
  // камера чуть сдвигается за ракеткой — так лучше читается глубина
  camera.position.set(CAM.x + desk.pos.x * 0.12, CAM.y, CAM.z);
  camera.lookAt(LOOK.x + desk.pos.x * 0.05, LOOK.y, LOOK.z);
  desk.update(dt, game);
  racket.visible = !menu.visible;
  if (menu.visible) {
    raycaster.setFromCamera(mouse, camera);
    const hit = menu.raycast(raycaster.ray.origin, raycaster.ray.direction);
    menu.setHover(hit ? hit.id : null);
  }
}

// Строка состояния поверх экрана (в шлеме её роль играет табло у стола).
function setHud(d) {
  if (d) board.set(d);
  if (!d) hudEl.textContent = '';
  else if (state.mode === 'desktop') {   // в шлеме страницу не видно — незачем её и трогать
    const score = d.match ? `You ${d.you} : ${d.cpu} Opponent` + (d.bestOf > 1 ? `  ·  games ${d.gamesYou}:${d.gamesCpu}` : '') : `Rally ${d.rally}  ·  best ${d.best}`;
    hudEl.replaceChildren(
      Object.assign(document.createElement('b'), { textContent: score }),
      Object.assign(document.createElement('span'), { textContent: [d.msg, d.hint].filter(Boolean).join(' — '), className: d.tone || '' }),
    );
  }
}

// --------------------------------------------------------------- оверлей

function syncCursor() {
  const playing = state.mode === 'desktop' && !state.paused;
  canvas.classList.toggle('playing', playing && !menu.visible);
  hudEl.hidden = !playing || menu.visible;
}

function onOverlay() {
  syncCursor();
}

function pause() {
  $('btn-desktop').textContent = game.playing ? 'Continue' : 'Play on screen';
  app.pause();
}

function playDesktop() {
  const resume = state.mode === 'desktop' && game.playing && runMode === state.modeId;
  racketToDesktop();
  game.bigBall = 1.3;
  app.playDesktop();
  if (!resume) startGame();
}

let recenterAt = 0;

function onVrStart() {
  game.stop();
  game.bigBall = 1;
  runMode = null;
  board.visible = false;
  desk.reset();
  racket.removeFromParent();
  ghost(false);
  assignHands();
  openMenu('title');
  recenterAt = app.now + 0.7;   // к этому моменту шлем уже отдал первую позу
}

function onVrEnd() {
  game.stop();
  runMode = null;
  board.visible = false;
  closeMenu();
  for (const l of lasers) l.visible = false;
  racketToDesktop();
  racket.visible = false;
  $('btn-desktop').textContent = 'Play on screen';
  setHud(null);
}

// карточки выбора на стартовом экране
function cards(containerId, items, kind, onPick) {
  const root = $(containerId);
  for (const it of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'card';
    b.dataset.pick = kind;
    b.dataset.id = it.id;
    if (it.thumb) {
      const t = document.createElement('span');
      t.className = 'thumb';
      t.style.background = it.thumb;
      b.appendChild(t);
    }
    b.appendChild(Object.assign(document.createElement('span'), { className: 'name', textContent: it.name }));
    if (it.desc) b.appendChild(Object.assign(document.createElement('span'), { className: 'desc', textContent: it.desc }));
    b.addEventListener('click', () => onPick(it.id));
    root.appendChild(b);
  }
}
cards('mode-cards', MODES, 'mode', setMode);
cards('level-cards', LEVELS, 'level', setLevel);
cards('env-cards', ENVS, 'env', setEnv);
cards('hand-cards', [{ id: 'right', name: 'Right hand' }, { id: 'left', name: 'Left hand' }], 'hand', setHand);

const fpsToggle = $('fps-toggle');
fpsToggle.checked = showFps;
fpsToggle.addEventListener('change', () => {
  showFps = fpsToggle.checked;
  store.set('fps', showFps ? 'on' : 'off');
  if (!showFps) board.stats(null);
});

const tilt = $('tilt'), tiltOut = $('tilt-value');
tilt.value = state.tilt;
const showTilt = () => { tiltOut.textContent = `${state.tilt}°`; };
tilt.addEventListener('input', () => {
  state.tilt = Number(tilt.value);
  store.set('tilt', state.tilt);
  showTilt();
  assignHands();
});
showTilt();

// ------------------------------------------------------------------ цикл

const input = { head, hand: null, racket: null, desk: null };

// Движок зовёт каждый кадр и сам рисует сцену после.
function onFrame(dt, now) {
  if (state.mode === 'vr') {
    if (recenterAt && now > recenterAt) {
      recenterAt = 0;
      if (!game.playing) app.placeHead(0, PLAYER_Z, 0);
    }
  } else if (state.mode === 'none') {
    // заставка: камера медленно ходит вокруг стола за оверлеем
    const a = now * 0.1;
    camera.position.set(Math.sin(a) * 3.2, 1.7, Math.cos(a) * 3.2 + 0.4);
    camera.lookAt(0, 0.9, 0);
  }

  env?.update(dt, now);
  if (state.paused) return;
  sfx.ambient(env?.floor.kind, dt);

  if (state.mode === 'vr') {
    pollButtons();
    if (!menu.visible) loco.update(dt);
    app.headPos(head);
    handRacket.track(dt);
    trackHand(dt);
    input.hand = hand;
    input.racket = handRacket;
    input.desk = null;

    // указки и подсветка кнопок меню
    let hover = null;
    controllers.forEach((c, i) => {
      const on = menu.visible && c.userData.connected;
      lasers[i].visible = on;
      if (!on) return;
      rayOf(c);
      const hit = menu.raycast(_o, _d);
      lasers[i].scale.z = hit ? hit.dist : 6;
      if (hit && !hover) hover = hit.id;
    });
    if (menu.visible) menu.setHover(hover);
  } else if (state.mode === 'desktop') {
    updateDesktop(dt);
    head.copy(desk.pos);
    input.hand = desk.serveSpot;
    input.racket = null;
    input.desk = desk;
  } else {
    input.hand = null;
    input.racket = null;
    input.desk = null;
  }

  // на паузе в шлеме игра стоит, но соперник отходит в сторону, чтобы не заслонять меню
  if (frozen) game.npc.update(dt, game.ball, false);
  else game.update(dt, input);
  fx.update(dt);
}

// ------------------------------------------------------------------ старт

racketToDesktop();
racket.visible = false;
game.setLevel(pick(LEVELS, state.levelId));
setEnv(state.envId);
syncChoices();
app.showOverlay(true);

if (query.has('debug')) {
  window.vrPingPong = {
    THREE, app, scene, camera, game, state, env: () => env, setEnv, setLevel, setMode, startGame, menu, board, fx, desk, handRacket, racket, input,
    vr: { start: onVrStart, end: onVrEnd, holder, anchor },   // для проверки ветки шлема без шлема
  };
}
