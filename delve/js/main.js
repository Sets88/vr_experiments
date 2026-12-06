import * as THREE from 'three';
import { createApp, makeStore } from '../../engine/js/app.js';
import { Fx } from '../../engine/js/fx.js';
import { Keys, PointerLook, stick } from '../../engine/js/input.js';
import { Locomotion } from '../../engine/js/locomotion.js';
import { clamp } from '../../engine/js/util.js';
import { Game, CFG } from './game.js';
import { Profiles, MAX_PROFILES, MAX_WORLDS } from './profiles.js';
import { Sfx } from './audio.js';
import { Hud } from './hud.js';
import { Ui } from './ui.js';
import { ITEMS, RECIPES } from './items.js';
import { BLOCKS, B } from './blocks.js';
import { MOBS } from './mobs.js';

const $ = (id) => document.getElementById(id);
const store = makeStore('vr-delve-');
const sfx = new Sfx();
const params = new URLSearchParams(location.search);

// Дальность обзора — радиус построенного мира в чанках (16 м).
const VIEWS = [
  { id: 'near', name: 'Near', desc: '64 m — the lightest for the headset', r: 4 },
  { id: 'normal', name: 'Normal', desc: '80 m', r: 5 },
  { id: 'far', name: 'Far', desc: '112 m — for a fast computer', r: 7 },
];
const SENS = [0.3, 3];

// ------------------------------------------------------------------ сцена

const canvas = $('scene');
const app = createApp({
  canvas,
  overlay: $('overlay'),
  vrButton: $('btn-vr'),
  desktopButton: $('btn-desktop'),
  note: $('xr-note'),
  eye: 1.62,
  near: 0.06,
  far: 2000,
  hooks: {
    gesture: () => sfx.unlock(),
    desktop: playDesktop,
    overlay: onOverlay,
    vrStart: onVrStart,
    vrEnd: onVrEnd,
    frame: onFrame,
    stats: (s) => { ui.perf = `${s.fps.toFixed(0)} fps · ${(s.skipped * 100).toFixed(1)}% skipped · ${s.calls} calls`; },
  },
});
const { scene, rig, camera, state, controllers } = app;

// ?seed=N — мир с заданным зерном (для отладки: один и тот же мир при каждом запуске)
const newSeed = () => Math.floor(Number(params.get('seed'))) || Math.floor(Math.random() * 2147483647) + 1;
const profiles = new Profiles(store, newSeed);
state.hand = profiles.profile.hand === 'left' ? 'left' : 'right';
state.view = (VIEWS.find((v) => v.id === store.get('view', 'normal')) || VIEWS[1]).id;

const fx = new Fx(scene, camera);
fx.gravity = 12;
const hud = new Hud(camera);
const game = new Game({
  scene, camera, fx, sfx, hud, ui: null, store,
  hooks: { pulse, teleport, menu: onMenu },
});
const ui = game.ui = new Ui({
  player: game.player, sfx,
  hooks: { eat: (id) => game.eat(id), close: () => game.toggleMenu() },
});
const body = game.body;

// Что нажато и где руки — в таком виде это получает игра (и в шлеме, и на экране).
const mkHand = () => ({
  on: false, pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), m: new THREE.Matrix4(),
  use: false, useDown: false, alt: false, altDown: false,
});
const ctl = {
  vr: false, head: new THREE.Vector3(), teleported: false, main: mkHand(), off: mkHand(),
  next: false, prev: false, belt: -1, offCycle: false, menu: false, interact: false,
};
let tp = 2;          // столько кадров после переноса игрока взмахи руками не считаются
let riseY = 0;       // сглаженная высота: на ступеньку взгляд поднимается плавно, а не рывком

function pulse(which, strength, ms) {
  app.pulse(which === 'main' ? mainCtrl : offCtrl, strength, ms);
}

function teleport(x, y, z) {
  if (state.mode === 'vr') {
    app.placeHead(x, z, app.headYaw());
    rig.position.y = y;
    rig.updateMatrixWorld(true);
  }
  riseY = y;
  tp = 2;
}

// Плавный подъём и мгновенное падение.
function rise(target, dt) {
  const d = target - riseY;
  riseY += d > 0 ? Math.min(d, dt * (9 + Math.max(0, body.vy))) : d;
  return riseY;
}

// ------------------------------------------------------------------ мир и сохранение

// Открыть мир текущего профиля. wipe — id удалённых миров: их правки блоков сотрёт воркер нового мира.
function openWorld(wipe = null) {
  const w = profiles.world;
  disarm();
  game.start(profiles.saveOf(w.id), w.seed, wipe, w.id);
  // игра на экране в прежнем мире кончилась: за меню — заставка нового
  if (state.mode === 'desktop') {
    if (ui.visible) game.toggleMenu();
    state.mode = 'none';
    state.paused = false;
    hud.visible = false;
    onOverlay(true);
  }
  $('btn-desktop').textContent = 'Play on screen';
  setHand(profiles.profile.hand, false);
  lists();
}

// Сменить мир или профиль: прежний мир сохраняется.
function switchTo(change) {
  game.save();
  change();
  openWorld();
}

const statsOf = (save) => {
  const st = save?.player?.stats;
  return st ? `${st.mined || 0} dug · ${st.crafted || 0} crafted · ${st.kills || 0} kills · ${st.deaths || 0} deaths` : 'New — nothing dug yet';
};

// Карточки профилей и миров на стартовом экране.
function lists() {
  const p = profiles.profile, w = profiles.world;
  $('profile-cards').replaceChildren();
  for (const q of profiles.list) {
    addCard('profile-cards', 'profile', q.id, q.name, `${q.worlds.length} ${q.worlds.length === 1 ? 'world' : 'worlds'}`, () => { if (q.id !== profiles.profile.id) switchTo(() => profiles.selectProfile(q.id)); });
  }
  if (profiles.list.length < MAX_PROFILES) addCard('profile-cards', 'add', '1', '+ New profile', '', () => switchTo(() => profiles.addProfile()));
  $('world-cards').replaceChildren();
  for (const q of p.worlds) {
    addCard('world-cards', 'world', q.id, q.name, statsOf(profiles.saveOf(q.id)), () => { if (q.id !== profiles.world.id) switchTo(() => profiles.selectWorld(q.id)); });
  }
  if (p.worlds.length < MAX_WORLDS) addCard('world-cards', 'add', '1', '+ New world', '', () => switchTo(() => profiles.addWorld()));
  $('profile-info').textContent = `${p.name}: ${p.worlds.length} ${p.worlds.length === 1 ? 'world' : 'worlds'}, ${p.hand}-handed.`;
  const save = profiles.saveOf(w.id);
  $('world-info').textContent = save ? `${w.name}: ${statsOf(save)}.` : `${w.name}: a new world — everything is ahead of you.`;
  mark();
}

// Удаление — в два нажатия: первое взводит кнопку, второе в течение пяти секунд удаляет.
const DELETE = {
  'btn-del-world': { label: 'Delete world', sure: 'Press again to erase this world', run: () => { const id = profiles.world.id; game.drop(false); profiles.removeWorld(id); openWorld([id]); } },
  'btn-del-profile': { label: 'Delete profile', sure: 'Press again to erase the profile and its worlds', run: () => { game.drop(false); openWorld(profiles.removeProfile(profiles.profile.id)); } },
};
let armed = '', armedAt = 0;
function deleteClick(id) {
  if (armed !== id || performance.now() - armedAt > 5000) {
    disarm();
    armed = id;
    armedAt = performance.now();
    $(id).textContent = DELETE[id].sure;
    $(id).classList.add('danger');
    setTimeout(() => { if (armed === id && performance.now() - armedAt >= 4900) disarm(); }, 5000);
    return;
  }
  disarm();
  DELETE[id].run();
}
function disarm() {
  armed = '';
  for (const [id, d] of Object.entries(DELETE)) { $(id).textContent = d.label; $(id).classList.remove('danger'); }
}

// ------------------------------------------------------------------ шлем

const loco = new Locomotion(app, { speed: 0 });   // от него — только поворот рывками: ходит тело игрока, а не rig
let mainCtrl = null, offCtrl = null;
let jumpArmed = true;
let uiClick = null;

const laserGeo = new THREE.BoxGeometry(0.004, 0.004, 1).translate(0, 0, -0.5);
const lasers = controllers.map((c) => {
  const m = new THREE.Mesh(laserGeo, new THREE.MeshBasicMaterial({
    color: 0x7dffb0, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false,
  }));
  m.renderOrder = 950;
  m.visible = false;
  c.add(m);
  return m;
});

function assignHands() {
  const live = controllers.filter((c) => c.userData.connected && c.userData.source?.targetRayMode === 'tracked-pointer');
  mainCtrl = live.find((c) => c.userData.source.handedness === state.hand) || live[0] || null;
  offCtrl = live.find((c) => c !== mainCtrl) || null;
}

for (const c of controllers) {
  Object.assign(c.userData, { trig: false, trigDown: false, sq: false, sqDown: false, held: {} });
  c.addEventListener('connected', assignHands);
  c.addEventListener('disconnected', assignHands);
  c.addEventListener('selectstart', () => {
    sfx.unlock();
    if (state.paused) return;
    if (ui.visible) { uiClick = c; return; }     // курок в меню — щелчок по кнопке, а не удар
    c.userData.trig = c.userData.trigDown = true;
  });
  c.addEventListener('selectend', () => { c.userData.trig = false; });
  c.addEventListener('squeezestart', () => { if (!state.paused) c.userData.sq = c.userData.sqDown = true; });
  c.addEventListener('squeezeend', () => { c.userData.sq = false; });
}

// Кнопки A / B главной руки листают пояс, X второй руки открывает меню, Y меняет то, что во второй руке.
function pollButtons() {
  for (const c of controllers) {
    const buttons = c.userData.source?.gamepad?.buttons, was = c.userData.held;
    for (const i of [4, 5]) {
      const down = !!buttons?.[i]?.pressed;
      if (down && !was[i]) {
        if (c === mainCtrl) { if (i === 4) ctl.next = true; else ctl.prev = true; } else if (i === 4) ctl.menu = true; else ctl.offCycle = true;
        app.pulse(c, 0.3, 20);
      }
      was[i] = down;
    }
  }
}

function fillHand(h, c) {
  h.on = !!c && c.userData.connected;
  if (!h.on) { h.use = h.useDown = h.alt = h.altDown = false; return; }
  h.m.copy(c.matrixWorld);
  h.pos.setFromMatrixPosition(h.m);
  h.dir.set(0, 0, -1).transformDirection(h.m);
  h.use = c.userData.trig; h.useDown = c.userData.trigDown;
  h.alt = c.userData.sq; h.altDown = c.userData.sqDown;
}

function onVrStart() {
  ctl.vr = true;
  hud.setMode('vr');
  hud.visible = true;
  if (ui.visible) game.toggleMenu();
  assignHands();
  if (game.state !== 'loading') teleport(body.x, body.y, body.z);
}

function onVrEnd() {
  ctl.vr = false;
  hud.visible = false;
  if (ui.visible) game.toggleMenu();
  for (const l of lasers) l.visible = false;
  game.save();
  lists();
  $('btn-desktop').textContent = 'Play on screen';
}

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = { x: 0, y: 0 };
const handWas = [{ p: new THREE.Vector3(), ok: false }, { p: new THREE.Vector3(), ok: false }];   // руки в осях площадки кадр назад

function updateVR(dt) {
  loco.update(dt);
  const head = app.headPos(ctl.head);
  if (game.state === 'play') {
    // тело идёт туда, куда ведёт стик, и туда, куда человек шагнул по комнате; rig подтягивается так,
    // чтобы голова осталась над телом — поэтому в стену не войти ни стиком, ни своими ногами
    const m = stick(app.hand('left') || mainCtrl);
    _s.x = m.x; _s.y = m.y;
    const t = stick(app.hand('right'), 0.3), up = t.y < -0.75 && Math.abs(t.x) < 0.5;
    const jump = up && jumpArmed;
    if (up) jumpArmed = false; else if (t.y > -0.4) jumpArmed = true;
    const yaw = app.headYaw(), sin = Math.sin(yaw), cos = Math.cos(yaw), fwd = -_s.y, right = _s.x;
    const height = clamp(camera.position.y + 0.12, 0.8, 1.95);
    // лазание: где руки и на сколько каждая сдвинулась за кадр относительно площадки
    for (let i = 0; i < 2; i++) {
      const c = i ? offCtrl : mainCtrl, was = handWas[i];
      if (!c || !c.userData.connected) { was.ok = false; game.grip(i, false); continue; }
      _d.copy(c.position).sub(was.p);
      if (!was.ok) _d.set(0, 0, 0);
      was.p.copy(c.position);
      was.ok = true;
      _d.applyQuaternion(rig.quaternion);
      game.grip(i, c.userData.sq, c.userData.sqDown, c.getWorldPosition(_o), _d.x, _d.y, _d.z);
    }
    game.move(dt, (-sin * fwd + cos * right) * CFG.walk, (-cos * fwd - sin * right) * CFG.walk, jump, head.x - body.x, head.z - body.z, height);
    rig.position.x += body.x - head.x;
    rig.position.z += body.z - head.z;
    rig.position.y = rise(body.y, dt);
    rig.updateMatrixWorld(true);
    app.headPos(head);
  }
  pollButtons();
  fillHand(ctl.main, mainCtrl);
  fillHand(ctl.off, offCtrl);

  // меню: лучи из обеих рук, щелчок курком
  if (ui.visible) {
    let any = false;
    for (let i = 0; i < 2; i++) {
      const c = controllers[i], l = lasers[i];
      l.visible = c.userData.connected;
      if (!l.visible) continue;
      c.getWorldPosition(_o);
      _d.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(_q));
      // подсветку ведёт рука, которая щёлкает, иначе — первая, попавшая в меню
      const lead = uiClick ? c === uiClick : !any;
      const dist = lead ? ui.point(_o, _d) : null;
      if (dist !== null) any = true;
      l.scale.z = dist ?? 1.5;
      if (uiClick === c && dist !== null) { ui.click(); app.pulse(c, 0.4, 25); }
    }
    uiClick = null;
    if (ui.visible && ui.group.position.distanceTo(head) > 3) game.toggleMenu();
  }
  if (!ui.visible) for (const l of lasers) l.visible = false;
}

// --------------------------------------------------------- игра на экране

const look = new PointerLook(canvas);
const BASE_SENS = look.sensitivity;
function setSens(mul) {
  state.sens = clamp(Number(mul) || 1, SENS[0], SENS[1]);
  look.sensitivity = BASE_SENS * state.sens;
  store.set('sens', state.sens);
  $('sens').value = state.sens;
  $('sens-value').textContent = `×${state.sens.toFixed(1)}`;
}
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyC', 'ControlLeft', 'ShiftLeft', 'Tab'];
const keys = new Keys(MOVE_KEYS, () => state.mode === 'desktop' && !state.paused);
const frozen = { yaw: 0, pitch: 0 };
const mouse = { use: false, useDown: false, alt: false, altDown: false };

// где на экране руки: главная справа внизу, вторая слева
const M_TOOL = new THREE.Matrix4().makeTranslation(0.34, -0.44, -0.62);
const M_BOW = new THREE.Matrix4().makeTranslation(0.2, -0.1, -0.55);
const M_OFF = new THREE.Matrix4().makeTranslation(-0.38, -0.5, -0.6);

look.onUnlock = () => {
  if (state.mode === 'desktop' && !state.paused) pause();
};
document.addEventListener('mousemove', (e) => {
  if (state.mode === 'desktop' && !state.paused && ui.visible && look.locked) ui.nudge(e.movementX / 1100, e.movementY / 690);
});
window.addEventListener('keydown', (e) => {
  if (state.mode !== 'desktop' || state.paused || e.repeat) return;
  if (e.code === 'Escape' || e.code === 'KeyP') pause();
  else if (e.code === 'KeyE' || e.code === 'Tab') ctl.menu = true;
  else if (e.code === 'KeyQ') ctl.offCycle = true;
  else if (e.code === 'KeyF') ctl.interact = true;
  else if (/^Digit[1-8]$/.test(e.code)) ctl.belt = Number(e.code.slice(-1)) - 1;
});
let wheelAt = 0;
canvas.addEventListener('wheel', (e) => {
  if (state.mode !== 'desktop' || state.paused) return;
  e.preventDefault();
  if (!e.deltaY || app.now - wheelAt < 0.1) return;
  wheelAt = app.now;
  if (e.deltaY > 0) ctl.next = true; else ctl.prev = true;
}, { passive: false });
window.addEventListener('blur', () => {
  if (state.mode === 'desktop' && !state.paused) pause();
});
canvas.addEventListener('mousedown', (e) => {
  if (state.mode !== 'desktop' || state.paused) return;
  sfx.unlock();
  if (!look.locked) look.lock();
  if (ui.visible) { if (e.button === 0) ui.click(); return; }
  if (e.button === 0) mouse.use = mouse.useDown = true;
  else if (e.button === 2) mouse.alt = mouse.altDown = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouse.use = false;
  else if (e.button === 2) mouse.alt = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function updateDesktop(dt) {
  const menu = ui.visible;
  if (menu) { look.yaw = frozen.yaw; look.pitch = frozen.pitch; } else {
    look.rotate(
      ((keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0)) * dt * 2.2,
      ((keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0)) * dt * 1.4,
    );
  }
  if (game.state === 'loading') {
    game.viewPoint(camera.position);
    camera.rotation.set(-0.35, look.yaw, 0, 'YXZ');
  } else {
    const crouch = keys.any('KeyC', 'ControlLeft');
    let wx = 0, wz = 0;
    const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    if ((f || r) && !menu) {
      const k = (CFG.walk * (crouch ? 0.5 : keys.has('ShiftLeft') ? 0.55 : 1)) / Math.hypot(f, r);
      const sin = Math.sin(look.yaw), cos = Math.cos(look.yaw);
      wx = (-sin * f + cos * r) * k;
      wz = (-cos * f - sin * r) * k;
    }
    game.move(dt, wx, wz, !menu && keys.has('Space'), 0, 0, crouch ? 0.9 : 1.8);
    camera.position.set(body.x, rise(body.y + body.h - 0.18, dt), body.z);
    camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
  }
  camera.updateMatrixWorld(true);
  ctl.head.copy(camera.position);

  const main = ctl.main, off = ctl.off;
  main.on = off.on = true;
  main.pos.copy(camera.position);
  main.dir.set(0, 0, -1).transformDirection(camera.matrixWorld);
  off.pos.copy(main.pos);
  off.dir.copy(main.dir);
  main.m.multiplyMatrices(camera.matrixWorld, game.player.held()?.kind === 'bow' ? M_BOW : M_TOOL);
  off.m.multiplyMatrices(camera.matrixWorld, M_OFF);
  main.use = mouse.use && !menu; main.useDown = mouse.useDown && !menu;
  main.alt = mouse.alt && !menu; main.altDown = mouse.altDown && !menu;
}

// ------------------------------------------------------------------ меню игрока

function onMenu(open) {
  if (!open) {
    for (const l of lasers) l.visible = false;
    ui.group.removeFromParent();
    return;
  }
  const g = ui.group;
  if (state.mode === 'vr') {
    // в шлеме меню встаёт в мире перед игроком и остаётся там: к нему можно подойти и от него отойти
    const yaw = app.headYaw(), h = ctl.head;
    scene.add(g);
    g.position.set(h.x - Math.sin(yaw) * 1.05, h.y - 0.14, h.z - Math.cos(yaw) * 1.05);
    g.rotation.set(0, yaw, 0);
    g.scale.setScalar(0.82);
  } else {
    camera.add(g);
    g.position.set(0, 0.02, -0.76);
    g.rotation.set(0, 0, 0);
    g.scale.setScalar(1);
    frozen.yaw = look.yaw; frozen.pitch = look.pitch;
    mouse.use = mouse.alt = false;
    ui.nudge(0, 0);
  }
}

// --------------------------------------------------------------- оверлей

function onOverlay(show) {
  const onScreen = state.mode === 'desktop' && !show;
  $('crosshair').hidden = !onScreen;
  canvas.classList.toggle('playing', onScreen);
}

function pause() {
  keys.clear();
  mouse.use = mouse.alt = false;
  game.save();
  lists();
  $('btn-desktop').textContent = 'Continue';
  app.pause();
  look.unlock();
}

function playDesktop() {
  disarm();
  app.playDesktop();
  ctl.vr = false;
  rig.position.set(0, 0, 0);
  rig.rotation.set(0, 0, 0);
  hud.setMode('desktop');
  hud.visible = true;
  if (game.state !== 'loading') teleport(body.x, body.y + body.h - 0.18, body.z);
  look.lock();
}

// ------------------------------------------------------------------ цикл

// Ошибка в кадре не должна оставлять в шлеме чёрный экран: кадр всё равно рисуется, а ошибка показывается
// на стартовом экране (boot.js) и одной строкой на табло.
let frameErrors = 0;
function onFrame(dt, now) {
  try { frame(dt, now); } catch (e) {
    if (frameErrors++ < 3) window.delveError?.(e, state.mode === 'vr' ? 'frame, headset' : 'frame');
    if (frameErrors === 1) hud.msg('Game error — leave to the start screen to see it', '#ff9a7a', 8);
  }
}

function frame(dt, now) {
  if (state.paused) return;
  if (state.mode === 'none') {
    // заставка: камера висит над местом игрока и медленно осматривается
    game.viewPoint(camera.position);
    camera.rotation.set(-0.32, now * 0.07, 0, 'YXZ');
    game.view(dt, camera.position);
    return;
  }
  if (state.mode === 'vr') updateVR(dt); else updateDesktop(dt);
  ctl.teleported = tp > 0;
  if (tp > 0) tp--;
  game.update(dt, now, ctl);
  fx.update(dt);

  ctl.next = ctl.prev = ctl.offCycle = ctl.menu = ctl.interact = false;
  ctl.belt = -1;
  mouse.useDown = mouse.altDown = false;
  for (const c of controllers) c.userData.trigDown = c.userData.sqDown = false;
}

// ------------------------------------------------------------------ старт

function addCard(box, key, id, name, desc, pick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'opt-card';
  b.dataset[key] = id;
  if (key === 'add') b.classList.add('add');
  b.innerHTML = '<span class="name"></span><span class="desc"></span>';
  b.querySelector('.name').textContent = name;
  b.querySelector('.desc').textContent = desc;
  b.addEventListener('click', pick);
  $(box).appendChild(b);
}

function mark() {
  document.querySelectorAll('.opt-card').forEach((c) => {
    const d = c.dataset;
    c.classList.toggle('active', d.view ? d.view === state.view : d.hand ? d.hand === state.hand
      : d.profile ? d.profile === profiles.profile.id : d.world === profiles.world.id);
  });
}

function setView(id) {
  state.view = id;
  store.set('view', id);
  game.setRadius(VIEWS.find((v) => v.id === id).r);
  app.repace();
  mark();
}

// Главная рука хранится в профиле: у каждого игрока своя.
function setHand(h, keep = true) {
  state.hand = h === 'left' ? 'left' : 'right';
  if (keep) { profiles.setHand(state.hand); lists(); }
  assignHands();
  mark();
}

for (const v of VIEWS) addCard('view-cards', 'view', v.id, v.name, v.desc, () => setView(v.id));
addCard('hand-cards', 'hand', 'right', 'Right hand', 'Tools and weapons in the right, torch or shield in the left', () => setHand('right'));
addCard('hand-cards', 'hand', 'left', 'Left hand', 'Tools and weapons in the left, torch or shield in the right', () => setHand('left'));
for (const id of Object.keys(DELETE)) $(id).addEventListener('click', () => deleteClick(id));
$('sens').min = SENS[0];
$('sens').max = SENS[1];
$('sens').addEventListener('input', (e) => setSens(e.target.value));
setSens(store.get('sens', 1));

game.radius = VIEWS.find((v) => v.id === state.view).r;
openWorld();
window.addEventListener('pagehide', () => game.save());

app.showOverlay(true);
app.warmup();

window.delveReady = true;

if (params.has('debug')) {
  window.vrDelve = { THREE, app, scene, camera, rig, game, ui, hud, fx, sfx, state, ctl, look, keys, mouse, body, CFG, ITEMS, RECIPES, BLOCKS, B, MOBS, playDesktop, pause };
}
