import * as THREE from 'three';
import { createApp, makeStore } from '../../engine/js/app.js';
import { Fx } from '../../engine/js/fx.js';
import { Menu } from '../../engine/js/ui3d.js';
import { Keys, PointerLook } from '../../engine/js/input.js';
import { Locomotion } from '../../engine/js/locomotion.js';
import { clamp } from '../../engine/js/util.js';
import { CFG, DIFFS, DIFF_DEFAULT, WEAPONS, WEAPON_ORDER, MOBS } from './config.js';
import { Game } from './game.js';
import { Sfx } from './audio.js';
import { Hud, Automap } from './hud.js';

const $ = (id) => document.getElementById(id);
const store = makeStore('vr-bunker-');
const sfx = new Sfx();
const params = new URLSearchParams(location.search);

// ------------------------------------------------------------------ сцена

const canvas = $('scene');
const app = createApp({
  canvas,
  overlay: $('overlay'),
  vrButton: $('btn-vr'),
  desktopButton: $('btn-desktop'),
  note: $('xr-note'),
  near: 0.04,
  far: 110,
  hooks: {
    gesture: () => sfx.unlock(),
    desktop: playDesktop,
    overlay: onOverlay,
    vrStart: onVrStart,
    vrEnd: onVrEnd,
    frame: onFrame,
  },
});
const { scene, rig, camera, state, controllers, grips } = app;
const EYE = app.eye;

state.best = Number(store.get('best', 0)) || 0;
state.hand = store.get('hand', CFG.hand) === 'left' ? 'left' : 'right';
const diffSpec = (id) => DIFFS.find((d) => d.id === id) || DIFFS.find((d) => d.id === DIFF_DEFAULT);
state.diffId = diffSpec(store.get('difficulty', DIFF_DEFAULT)).id;

const fx = new Fx(scene, camera);
fx.gravity = 9;
const hud = new Hud(camera);
const automap = new Automap(camera);
const game = new Game({
  scene, camera, rig, fx, sfx, hud,
  hooks: { place: placePlayer, over: onOver, pulse },
});
const { arsenal, player } = game;
// ?floor=N — начать сразу с этажа N (посмотреть на поздних врагов и оружие)
const START_FLOOR = Math.max(1, Math.floor(Number(params.get('floor'))) || 1);

const prevHead = new THREE.Vector3();
let teleported = true;

function placePlayer(x, z, yaw) {
  if (state.mode === 'vr') app.placeHead(x, z, yaw);
  else {
    desk.x = x;
    desk.z = z;
    desk.eye = EYE;
    look.yaw = yaw;
    look.pitch = 0;
  }
  teleported = true;
}

function pulse(which, strength, ms) {
  app.pulse(which === 'gun' ? gunCtrl : freeCtrl, strength, ms);
}

// ----------------------------------------------------------- начало и конец игры

let menuAt = 0;       // когда показать меню в шлеме (после входа или гибели)
let lastResult = null;

function startGame() {
  menu.visible = false;
  menuAt = 0;
  lastResult = null;
  $('result').hidden = true;
  hud.setMode(state.mode);
  hud.visible = true;
  game.start(diffSpec(state.diffId));
  if (START_FLOOR > 1) {
    game.floor = START_FLOOR;
    for (const id of WEAPON_ORDER) if (WEAPONS[id].mags) game.arsenal.give(id, WEAPONS[id].mag * 3);
    game.build();
  }
  arsenal.mode = state.mode === 'vr' ? 'vr' : 'desktop';
  arsenal.holder.visible = true;
  automap.update(0, game.level, player.head.x, player.head.z, 0, true);
}

function onOver(stats) {
  const beaten = stats.floor > state.best, record = beaten && state.best > 0;   // первая игра — ещё не рекорд
  if (beaten) {
    state.best = stats.floor;
    store.set('best', stats.floor);
  }
  $('best').textContent = state.best;
  lastResult = { ...stats, record };
  automap.visible = false;
  if (state.mode === 'vr') {
    menuAt = app.now + 1.6;   // сначала пусть погаснет красная вспышка
    return;
  }
  // на экране итог показывает стартовый экран, а за ним — заставка
  hud.visible = false;
  arsenal.holder.visible = false;
  $('result').textContent = `You died on floor ${stats.floor} · ${stats.kills} kills${record ? ' · new record!' : ''}`;
  $('result').hidden = false;
  $('btn-desktop').textContent = 'Play again';
  state.mode = 'none';
  look.unlock();
  app.showOverlay(true);
  toDemo();
}

// ------------------------------------------------------------------ меню в шлеме

const BW = 0.74, BGAP = 0.06;
const menu = new Menu(scene, {
  onTop: true,
  hint: 'Point at a button and pull the trigger',
  buttons: [
    { id: 'start', label: '▶  START', primary: true, w: 1.5, h: 0.44, x: 0, y: 1.62, pw: 640, ph: 188 },
    ...DIFFS.map((d, i) => ({
      id: 'diff:' + d.id, label: d.name, w: BW, h: 0.31, x: (i - (DIFFS.length - 1) / 2) * (BW + BGAP), y: 1.1, pw: 340, ph: 150,
    })),
  ],
});
menu.group.scale.setScalar(0.62);   // стартовая комната невелика: меню стоит в двух метрах

function showMenu() {
  if (lastResult) {
    menu.setLabel('start', '↻  RETRY');
    menu.show({
      title: 'YOU DIED',
      lines: [`Floor ${lastResult.floor} · ${lastResult.kills} kills`, lastResult.record ? 'New record!' : `Best: floor ${state.best}`],
      color: '#ff5a4a', gold: lastResult.record,
    });
  } else {
    menu.setLabel('start', '▶  START');
    menu.show({
      title: 'BUNKER',
      lines: ['Fight your way down, floor by floor', state.best > 0 ? `Best: floor ${state.best}` : 'Find the keys, reach the lift'],
      color: '#ffb347',
    });
  }
  const yaw = app.headYaw();
  menu.place(player.head.x - Math.sin(yaw) * 2, player.head.z - Math.cos(yaw) * 2, yaw);
}

function onMenu(id) {
  sfx.click();
  if (id === 'start') startGame();
  else if (id.startsWith('diff:')) setDifficulty(id.slice(5));
}

function mark() {
  document.querySelectorAll('.opt-card').forEach((c) => {
    const d = c.dataset;
    c.classList.toggle('active', d.diff ? d.diff === state.diffId : d.hand === state.hand);
  });
  menu.setActive('diff:' + state.diffId);
}

// Сложность берётся при старте игры: идущую игру выбор не меняет.
function setDifficulty(id) {
  state.diffId = diffSpec(id).id;
  store.set('difficulty', state.diffId);
  mark();
}

function setHand(h) {
  state.hand = h;
  store.set('hand', h);
  mark();
  assignHands();
}

// ------------------------------------------------------------------ шлем

const loco = new Locomotion(app, { speed: CFG.moveSpeedVr });
let gunCtrl = null, freeCtrl = null;

// перчатка на свободной руке и указки для меню
const glove = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.1, 0.13), new THREE.MeshLambertMaterial({ color: 0x2a2d33 }));
const laserGeo = new THREE.BoxGeometry(0.004, 0.004, 1).translate(0, 0, -0.5);
const lasers = controllers.map((c) => {
  const m = new THREE.Mesh(laserGeo, new THREE.MeshBasicMaterial({
    color: 0xffb347, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false,
  }));
  m.renderOrder = 950;
  m.visible = false;
  c.add(m);
  return m;
});

function assignHands() {
  const live = controllers.filter((c) => c.userData.connected && c.userData.source?.targetRayMode === 'tracked-pointer');
  gunCtrl = live.find((c) => c.userData.source.handedness === state.hand) || live[0] || null;
  freeCtrl = live.find((c) => c !== gunCtrl) || null;
  glove.removeFromParent();
  if (state.mode !== 'vr') return;
  if (gunCtrl) {
    gunCtrl.add(arsenal.holder);
    arsenal.holder.position.set(0, 0, 0);
    arsenal.holder.rotation.set(0, 0, 0);
  }
  if (freeCtrl) grips[freeCtrl.userData.index].add(glove);
  arsenal.dropHeld(true);
}

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
function ctrlRay(c) {
  c.getWorldPosition(_o);
  _d.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(_q));
}

for (const c of controllers) {
  c.userData.trig = c.userData.sq = false;
  c.addEventListener('connected', assignHands);
  c.addEventListener('disconnected', assignHands);
  c.addEventListener('selectstart', () => {
    sfx.unlock();
    if (state.paused) return;
    if (menu.visible) {
      ctrlRay(c);
      const hit = menu.raycast(_o, _d);
      if (hit) onMenu(hit.id);
      return;
    }
    c.userData.trig = true;
    if (c === gunCtrl) arsenal.trigger(true);
  });
  c.addEventListener('selectend', () => {
    c.userData.trig = false;
    if (c === gunCtrl) arsenal.trigger(false);
  });
  // боковая кнопка: на руке с оружием — сбросить магазин, на свободной — взять (то же, что её курок)
  c.addEventListener('squeezestart', () => {
    c.userData.sq = true;
    if (c === gunCtrl && game.state === 'play' && !state.paused) arsenal.eject();
  });
  c.addEventListener('squeezeend', () => { c.userData.sq = false; });
}

// Кнопки A / X и B / Y: на руке с оружием — следующее и предыдущее оружие, на свободной — карта.
function pollButtons() {
  for (const c of controllers) {
    const buttons = c.userData.source?.gamepad?.buttons;
    const was = c.userData.held || (c.userData.held = {});
    for (const i of [4, 5]) {
      const down = !!buttons?.[i]?.pressed;
      if (down && !was[i] && game.state === 'play') {
        if (c === gunCtrl) {
          if (arsenal.cycle(i === 4 ? 1 : -1)) app.pulse(c, 0.3, 25);
        } else {
          automap.visible = !automap.visible;
          if (automap.visible) automap.update(0, game.level, player.head.x, player.head.z, player.yaw, true);
        }
      }
      was[i] = down;
    }
  }
}

let vrInitAt = 0;

function onVrStart() {
  menu.visible = false;
  hud.visible = false;
  automap.visible = false;
  $('minimap').hidden = true;
  lastResult = null;
  game.idle();
  arsenal.mode = 'vr';
  arsenal.holder.visible = true;
  assignHands();
  vrInitAt = app.now + 0.7;   // к этому моменту шлем уже отдал первую позу
}

function onVrEnd() {
  menu.visible = false;
  hud.visible = false;
  automap.visible = false;
  for (const l of lasers) l.visible = false;
  glove.removeFromParent();
  arsenal.holder.visible = false;
  $('btn-desktop').textContent = 'Play on screen';
  toDemo();
}

const _p = { x: 0, z: 0 }, _hand = new THREE.Vector3(), _hand2 = new THREE.Vector3();
const reach = [];

function updateVR(dt) {
  if (vrInitAt && app.now > vrInitAt) {
    vrInitAt = 0;
    const s = game.level.map.start;
    placePlayer(s.x * CFG.cell, s.y * CFG.cell, s.yaw);
    app.headPos(player.head);
    showMenu();
  }
  if (menuAt && app.now > menuAt) {
    menuAt = 0;
    hud.visible = false;
    app.headPos(player.head);
    showMenu();
  }

  const walked = game.state === 'dead' ? false : loco.update(dt);
  const head = app.headPos(player.head);
  player.yaw = app.headYaw();
  // сквозь стены не пройти ни стиком, ни своими ногами
  _p.x = head.x; _p.z = head.z;
  game.level.resolve(_p, walked ? CFG.playerRadius : 0.16);
  if (_p.x !== head.x || _p.z !== head.z) {
    rig.position.x += _p.x - head.x;
    rig.position.z += _p.z - head.z;
    rig.updateMatrixWorld(true);
    head.x = _p.x; head.z = _p.z;
  }

  pollButtons();
  reach.length = 0;
  if (gunCtrl) reach.push(gunCtrl.getWorldPosition(_hand));
  if (freeCtrl) {
    reach.push(grips[freeCtrl.userData.index].getWorldPosition(_hand2));
    if (game.state === 'play') arsenal.hand(_hand2, freeCtrl.userData.trig || freeCtrl.userData.sq, head, player.yaw);
  }
  glove.visible = arsenal.fh.state !== 'mag';

  for (let i = 0; i < 2; i++) {
    const c = controllers[i], l = lasers[i];
    l.visible = menu.visible && c.userData.connected;
    if (!l.visible) continue;
    ctrlRay(c);
    const hit = menu.raycast(_o, _d);
    if (hit) menu.setHover(hit.id);
    l.scale.z = hit?.dist ?? 4;
    l.userData.hit = !!hit;
  }
  if (menu.visible && !lasers.some((l) => l.visible && l.userData.hit)) menu.setHover(null);
}

// --------------------------------------------------------- режим «на экране»

const desk = { x: 0, z: 0, eye: EYE };
const look = new PointerLook(canvas);
const BASE_SENS = look.sensitivity;
function setSens(mul) {
  const [lo, hi] = CFG.mouseSens;
  state.sens = clamp(Number(mul) || 1, lo, hi);
  look.sensitivity = BASE_SENS * state.sens;
  store.set('sens', state.sens);
  $('sens').value = state.sens;
  $('sens-value').textContent = `×${state.sens.toFixed(1)}`;
}
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyC', 'ControlLeft', 'ShiftLeft', 'Tab'];
const keys = new Keys(MOVE_KEYS, () => state.mode === 'desktop' && !state.paused);

// оружие у правого нижнего края экрана
const deskMount = new THREE.Group();
deskMount.position.set(0.19, -0.2, -0.4);
camera.add(deskMount);

look.onUnlock = () => {
  if (state.mode === 'desktop' && !state.paused && game.playing) pause();
};
window.addEventListener('keydown', (e) => {
  if (state.mode !== 'desktop' || state.paused || e.repeat) return;
  if (e.code === 'Escape' || e.code === 'KeyP') pause();
  else if (e.code === 'KeyR') arsenal.reload();
  else if (e.code === 'KeyE') arsenal.cycle(1);
  else if (e.code === 'KeyQ') arsenal.cycle(-1);
  else if (e.code === 'KeyM' || e.code === 'Tab') $('minimap').hidden = !$('minimap').hidden;
  else if (/^Digit[1-9]$/.test(e.code)) {
    const id = WEAPON_ORDER.find((w) => WEAPONS[w].slot === Number(e.code.slice(-1)));
    if (id) arsenal.select(id);
  }
});
let wheelAt = 0;
canvas.addEventListener('wheel', (e) => {
  if (state.mode !== 'desktop' || state.paused) return;
  e.preventDefault();
  if (!e.deltaY || app.now - wheelAt < 0.14) return;
  wheelAt = app.now;
  arsenal.cycle(e.deltaY > 0 ? 1 : -1);
}, { passive: false });
window.addEventListener('blur', () => {
  if (state.mode === 'desktop' && !state.paused && game.playing) pause();
});
canvas.addEventListener('mousedown', (e) => {
  if (state.mode !== 'desktop' || state.paused || e.button !== 0) return;
  sfx.unlock();
  if (!look.locked) look.lock();
  arsenal.trigger(true);
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) arsenal.trigger(false);
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function updateDesktop(dt) {
  look.rotate(
    ((keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0)) * dt * 2.2,
    ((keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0)) * dt * 1.4,
  );
  const crouch = keys.any('KeyC', 'ControlLeft');
  if (game.state !== 'dead') {
    const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    if (f || r) {
      const k = (CFG.moveSpeedDesk * (crouch ? 0.5 : keys.has('ShiftLeft') ? 0.55 : 1) * dt) / Math.hypot(f, r);
      const sin = Math.sin(look.yaw), cos = Math.cos(look.yaw);
      desk.x += (-sin * f + cos * r) * k;
      desk.z += (-cos * f - sin * r) * k;
    }
    game.level.resolve(desk, CFG.playerRadius);
  }
  desk.eye += clamp((crouch ? 1.0 : EYE) - desk.eye, -dt * 4, dt * 4);
  camera.position.set(desk.x, desk.eye, desk.z);
  camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
  player.head.copy(camera.position);
  player.yaw = look.yaw;
}

// --------------------------------------------------------------- оверлей

function onOverlay(show) {
  const playingOnScreen = state.mode === 'desktop' && !show;
  $('crosshair').hidden = !playingOnScreen;
  $('minimap').hidden = !playingOnScreen;
  canvas.classList.toggle('playing', playingOnScreen);
}

function pause() {
  keys.clear();
  arsenal.trigger(false);
  $('btn-desktop').textContent = game.playing ? 'Continue' : 'Play on screen';
  app.pause();
  look.unlock();
}

function playDesktop() {
  const resume = state.mode === 'desktop' && game.playing;
  app.playDesktop();
  rig.position.set(0, 0, 0);
  rig.rotation.set(0, 0, 0);
  deskMount.add(arsenal.holder);
  arsenal.holder.position.set(0, 0, 0);
  arsenal.holder.rotation.set(0, 0, 0);
  look.lock();
  if (!resume) startGame();
}

// Заставка: камера стоит в самой людной комнате этажа и медленно осматривается.
const demo = { x: 0, z: 0 };
function toDemo() {
  game.idle();
  const map = game.level.map, count = new Map();
  for (const m of map.mobs) count.set(m.feat, (count.get(m.feat) || 0) + 1);
  let best = map.feats[0], top = -1;
  for (const f of map.feats) {
    const n = (count.get(f.id) || 0) + (f.kind === 'room' ? f.w * f.h * 0.2 : 0);
    if (f.kind === 'room' && n > top) { top = n; best = f; }
  }
  demo.x = (best.x + best.w / 2) * CFG.cell;
  demo.z = (best.y + best.h / 2) * CFG.cell;
  arsenal.holder.visible = false;
}

// ------------------------------------------------------------------ цикл

const _inst = new THREE.Vector3();

function onFrame(dt, now) {
  if (state.paused) return;

  if (state.mode === 'vr') updateVR(dt);
  else if (state.mode === 'desktop') updateDesktop(dt);
  else {
    camera.position.set(demo.x, 2.5, demo.z);
    camera.rotation.set(-0.42, now * 0.12, 0, 'YXZ');
    player.head.copy(camera.position);
  }

  // скорость головы — враги берут по ней упреждение
  if (teleported) {
    teleported = false;
    player.vel.set(0, 0, 0);
  } else if (dt > 0) {
    _inst.copy(player.head).sub(prevHead).divideScalar(dt);
    player.vel.lerp(_inst, Math.min(1, dt * 6));
  }
  prevHead.copy(player.head);

  game.update(dt, state.mode === 'vr' ? reach : null);
  if (game.playing && (automap.visible || !$('minimap').hidden)) automap.update(dt, game.level, player.head.x, player.head.z, player.yaw);
  fx.update(dt);
}

// ------------------------------------------------------------------ старт

function addCard(box, key, id, name, desc, pick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'opt-card';
  b.dataset[key] = id;
  b.innerHTML = '<span class="name"></span><span class="desc"></span>';
  b.querySelector('.name').textContent = name;
  b.querySelector('.desc').textContent = desc;
  b.addEventListener('click', pick);
  $(box).appendChild(b);
}
for (const d of DIFFS) addCard('diff-cards', 'diff', d.id, d.name, d.desc, () => setDifficulty(d.id));
addCard('hand-cards', 'hand', 'right', 'Right hand', 'Weapon in the right, magazines with the left', () => setHand('right'));
addCard('hand-cards', 'hand', 'left', 'Left hand', 'Weapon in the left, magazines with the right', () => setHand('left'));
mark();

$('minimap').appendChild(automap.canvas);
$('best').textContent = state.best;
$('sens').min = CFG.mouseSens[0];
$('sens').max = CFG.mouseSens[1];
$('sens').addEventListener('input', (e) => setSens(e.target.value));
setSens(store.get('sens', 1));

toDemo();
app.showOverlay(true);
// шейдеры того, что появится позже (взрывы, подсветка магазина и затвора), собираются на заставке
app.warmup(game.samples());

if (params.has('debug')) {
  window.vrBunker = { THREE, app, scene, camera, rig, game, arsenal, player, state, menu, hud, automap, fx, desk, look, keys, CFG, WEAPONS, MOBS, startGame };
}
