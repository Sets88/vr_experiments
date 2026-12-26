import * as THREE from 'three';
import { createApp, makeStore } from '../../engine/js/app.js';
import { Fx } from '../../engine/js/fx.js';
import { Keys, PointerLook } from '../../engine/js/input.js';
import { Locomotion } from '../../engine/js/locomotion.js';
import { clamp } from '../../engine/js/util.js';
import { CFG, COLORS } from './config.js';
import { Game } from './game.js';
import { Sfx } from './audio.js';
import { Hud } from './hud.js';

const $ = (id) => document.getElementById(id);
const store = makeStore('vr-saber-');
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
  near: 0.05,
  far: 1400,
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
state.color = (COLORS.find((c) => c.id === store.get('color', 'blue')) || COLORS[0]).id;
state.side = store.get('side', 'right') === 'left' ? 'left' : 'right';

const fx = new Fx(scene, camera);
fx.gravity = 9;
const hud = new Hud(camera);
const game = new Game({ scene, camera, fx, sfx, hud, hooks: { pulse, place, shift, loop: onLoop } });

// Что нажато и где руки — в таком виде это получает игра (и в шлеме, и на экране).
const mkHand = () => ({ on: false, m: new THREE.Matrix4(), pos: new THREE.Vector3(), grip: false, gripDown: false, trig: false, trigDown: false });
const ctl = { vr: false, head: new THREE.Vector3(0, EYE, CFG.startZ), yaw: 0, hands: [mkHand(), mkHand()], select: 0, use: false, useDown: false, alt: false, shove: 0, mx: 0, my: 0 };
const _o = [0, 0];

function pulse(i, strength, ms) { app.pulse(controllers[i], strength, ms); }

// Поставить игрока в точку (x, z) лицом к выходу.
function place(x, z) {
  if (state.mode === 'vr') app.placeHead(x, z, 0);
  else { camera.position.set(x, EYE, z); look.yaw = 0; look.pitch = 0; }
  ctl.head.set(x, state.mode === 'vr' ? ctl.head.y : EYE, z);
}

// Игра сдвинула игрока (он висит на перекладине и подтягивается или падает в провал): в шлеме за ним идёт
// тележка; на экране высоту камеры берёт updateDesktop.
function shift(dx, dy, dz) {
  if (state.mode !== 'vr') { camera.position.x += dx; camera.position.z += dz; return; }
  rig.position.x += dx; rig.position.y += dy; rig.position.z += dz;
  rig.updateMatrixWorld(true);
}

function onLoop(n) {
  if (n > state.best) { state.best = n; store.set('best', n); }
  $('best').textContent = state.best;
}

// ------------------------------------------------------------------ шлем

const loco = new Locomotion(app, { speed: CFG.walkVr });
let settle = 0;      // через столько кадров после входа в шлем игрок ставится на место: раньше поза головы ещё не пришла

for (const c of controllers) {
  Object.assign(c.userData, { trig: false, trigDown: false, sq: false, sqDown: false });
  c.addEventListener('selectstart', () => { sfx.unlock(); if (!state.paused) c.userData.trig = c.userData.trigDown = true; });
  c.addEventListener('selectend', () => { c.userData.trig = false; });
  c.addEventListener('squeezestart', () => { sfx.unlock(); if (!state.paused) c.userData.sq = c.userData.sqDown = true; });
  c.addEventListener('squeezeend', () => { c.userData.sq = false; });
  c.addEventListener('disconnected', () => { c.userData.trig = c.userData.sq = false; });
}

function onVrStart() {
  ctl.vr = true;
  hud.setMode('vr');
  hud.visible = true;
  settle = 4;
}

function onVrEnd() {
  ctl.vr = false;
  hud.visible = false;
  $('btn-desktop').textContent = game.state === 'idle' ? 'Play on screen' : 'Continue on screen';
}

function updateVR(dt) {
  if (settle > 0 && --settle === 0) {
    if (game.state === 'idle') game.start(START_LOOP);
    else { game.climb.y = game.climb.vy = 0; app.placeHead(game.player.head[0], game.player.head[2], 0); }
  }
  if (game.state === 'play' && !game.climb.hang) loco.update(dt);      // на перекладине стик не ведёт
  const head = app.headPos(ctl.head);
  game.limit(head.x, head.z, _o);
  rig.position.x += _o[0] - head.x;
  rig.position.z += _o[1] - head.z;
  rig.updateMatrixWorld(true);
  app.headPos(ctl.head);
  ctl.yaw = app.headYaw();
  for (let i = 0; i < 2; i++) {
    const c = controllers[i], h = ctl.hands[i], u = c.userData;
    h.on = u.connected && u.source?.targetRayMode === 'tracked-pointer';
    if (!h.on) { h.grip = h.gripDown = h.trig = h.trigDown = false; continue; }
    h.left = u.source.handedness === 'left';
    h.m.copy(c.matrixWorld);
    h.pos.setFromMatrixPosition(h.m);
    h.grip = u.sq; h.gripDown = u.sqDown; h.trig = u.trig; h.trigDown = u.trigDown;
  }
}

// --------------------------------------------------------- игра на экране

const look = new PointerLook(canvas);
const BASE_SENS = look.sensitivity;
function setSens(mul) {
  state.sens = clamp(Number(mul) || 1, CFG.mouseSens[0], CFG.mouseSens[1]);
  look.sensitivity = BASE_SENS * state.sens;
  store.set('sens', state.sens);
  $('sens').value = state.sens;
  $('sens-value').textContent = `×${state.sens.toFixed(1)}`;
}
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyC', 'ControlLeft', 'ShiftLeft'];
const keys = new Keys(MOVE_KEYS, () => state.mode === 'desktop' && !state.paused);
const mouse = { use: false, useDown: false, alt: false };
let eyeY = EYE;

look.onUnlock = () => { if (state.mode === 'desktop' && !state.paused) pause(); };
document.addEventListener('mousemove', (e) => {
  if (state.mode === 'desktop' && !state.paused && look.locked) { ctl.mx += e.movementX; ctl.my += e.movementY; }
});
window.addEventListener('keydown', (e) => {
  if (state.mode !== 'desktop' || state.paused || e.repeat) return;
  if (e.code === 'Escape' || e.code === 'KeyP') pause();
  else if (/^Digit[1-3]$/.test(e.code)) ctl.select = Number(e.code.slice(-1));
  else if (e.code === 'KeyF') ctl.shove = 1;
  else if (e.code === 'KeyG') ctl.shove = -1;
  else if (e.code === 'KeyQ') ctl.select = 1;
  else if (e.code === 'KeyE') ctl.select = 2;
  else if (e.code === 'KeyR') ctl.select = 3;
});
window.addEventListener('blur', () => { if (state.mode === 'desktop' && !state.paused) pause(); });
canvas.addEventListener('mousedown', (e) => {
  if (state.mode !== 'desktop' || state.paused) return;
  sfx.unlock();
  if (!look.locked) look.lock();
  if (e.button === 0) mouse.use = mouse.useDown = true;
  else if (e.button === 2) mouse.alt = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouse.use = false;
  else if (e.button === 2) mouse.alt = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function updateDesktop(dt) {
  look.rotate(
    ((keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0)) * dt * 2.2,
    ((keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0)) * dt * 1.4,
  );
  const crouch = keys.any('KeyC', 'ControlLeft');
  const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0), r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  let x = camera.position.x, z = camera.position.z;
  if ((f || r) && game.state === 'play') {
    const sp = game.climb.hang ? CFG.pit.hangSpeed : CFG.walkDesk * (crouch ? 0.5 : keys.has('ShiftLeft') ? 0.5 : 1);
    const k = (sp * dt) / Math.hypot(f, r), sin = Math.sin(look.yaw), cos = Math.cos(look.yaw);
    x += (-sin * f + cos * r) * k;
    z += (-cos * f - sin * r) * k;
  }
  game.limit(x, z, _o);
  eyeY += ((crouch ? 1.0 : EYE) - eyeY) * Math.min(1, dt * 12);
  camera.position.set(_o[0], eyeY + game.climb.y, _o[1]);
  camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
  camera.updateMatrixWorld(true);
  ctl.head.copy(camera.position);
  ctl.yaw = look.yaw;
  ctl.use = mouse.use; ctl.useDown = mouse.useDown; ctl.alt = mouse.alt;
}

// --------------------------------------------------------------- оверлей

function onOverlay(show) {
  const onScreen = state.mode === 'desktop' && !show;
  $('crosshair').hidden = !onScreen;
  $('hint').hidden = !onScreen;
  canvas.classList.toggle('playing', onScreen);
}

function pause() {
  keys.clear();
  mouse.use = mouse.alt = false;
  $('btn-desktop').textContent = 'Continue';
  sfx.hum(false, 0);
  app.pause();
  look.unlock();
}

function playDesktop() {
  app.playDesktop();
  ctl.vr = false;
  rig.position.set(0, 0, 0);
  rig.rotation.set(0, 0, 0);
  hud.setMode('desktop');
  hud.visible = true;
  if (game.state === 'idle') game.start(START_LOOP);
  else camera.position.set(game.player.head[0], EYE, game.player.head[2]);
  look.lock();
}

// ------------------------------------------------------------------ цикл

// ?loop=N — начать сразу с круга N (посмотреть на поздние отряды)
const START_LOOP = Math.max(1, Math.floor(Number(params.get('loop'))) || 1);

function onFrame(dt) {
  if (state.paused) return;
  if (state.mode === 'none') {
    // заставка: камера над началом дороги
    if (game.state === 'idle') { camera.position.set(0, 2.6, 1.5); camera.rotation.set(-0.1, 0, 0); }
    game.idle(dt);
    fx.update(dt);
    return;
  }
  if (state.mode === 'vr') updateVR(dt); else updateDesktop(dt);
  if (game.state !== 'idle') game.update(dt, ctl);
  else game.idle(dt);
  fx.update(dt);
  hud.update(dt);
  ctl.select = 0; ctl.shove = 0; ctl.mx = ctl.my = 0;
  mouse.useDown = false;
  for (const c of controllers) c.userData.trigDown = c.userData.sqDown = false;
}

// ------------------------------------------------------------------ старт

function addCard(box, key, id, name, desc, pick, swatch) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'opt-card';
  b.dataset[key] = id;
  b.innerHTML = '<span class="name"></span><span class="desc"></span>';
  b.querySelector('.name').textContent = name;
  b.querySelector('.desc').textContent = desc;
  if (swatch) b.style.setProperty('--swatch', swatch);
  b.addEventListener('click', pick);
  $(box).appendChild(b);
}

function mark() {
  document.querySelectorAll('.opt-card').forEach((c) => {
    c.classList.toggle('active', c.dataset.color ? c.dataset.color === state.color : c.dataset.side === state.side);
  });
}

function setColor(id) {
  state.color = id;
  store.set('color', id);
  game.arms.setColor(COLORS.find((c) => c.id === id).hex);
  mark();
}

function setSide(side) {
  state.side = side;
  store.set('side', side);
  game.arms.side = side === 'left' ? -1 : 1;
  mark();
}

for (const c of COLORS) addCard('color-cards', 'color', c.id, c.name, '', () => setColor(c.id), `#${c.hex.toString(16).padStart(6, '0')}`);
addCard('side-cards', 'side', 'right', 'Sword on the right hip', 'The knives hang on the left', () => setSide('right'));
addCard('side-cards', 'side', 'left', 'Sword on the left hip', 'The knives hang on the right', () => setSide('left'));
$('sens').min = CFG.mouseSens[0];
$('sens').max = CFG.mouseSens[1];
$('sens').addEventListener('input', (e) => setSens(e.target.value));
setSens(store.get('sens', 1));
setColor(state.color);
setSide(state.side);
$('best').textContent = state.best;

app.showOverlay(true);
app.warmup();

if (params.has('debug')) {
  window.vrSaber = { THREE, app, scene, camera, rig, game, hud, fx, sfx, state, ctl, look, keys, mouse, CFG, playDesktop, pause };
}
