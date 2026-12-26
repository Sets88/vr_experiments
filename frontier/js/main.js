import * as THREE from 'three';
import { createApp, makeStore } from '../../engine/js/app.js';
import { Fx } from '../../engine/js/fx.js';
import { Keys, PointerLook, stick } from '../../engine/js/input.js';
import { Locomotion } from '../../engine/js/locomotion.js';
import { clamp } from '../../engine/js/util.js';
import { Game, CFG } from './game.js';
import { TOP } from './topview.js';
import { Profiles, MAX_PROFILES, MAX_WORLDS } from './profiles.js';
import { Sfx } from './audio.js';
import { Hud } from './hud.js';
import { Ui } from './ui.js';
import { ITEMS, RECIPES, GUNS, AMMO } from './items.js';
import * as quality from './quality.js';
import { BLOCKS, B } from './blocks.js';
import { MOBS } from './mobs.js';

const $ = (id) => document.getElementById(id);
const store = makeStore('vr-frontier-');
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
  hooks: { pulse, teleport, menu: onMenu, top: onTop, hand: () => state.hand },
});
const ui = game.ui = new Ui({
  player: game.player, sfx,
  hooks: { eat: (id) => game.eat(id), close: () => game.toggleMenu(), lamp: () => game.lampSwitch(), bowHand: () => game.bowHand(), hand: () => state.hand },
});
ui.factory = game.factory;
ui.game = game;
const body = game.body;

// Что нажато и где руки — в таком виде это получает игра (и в шлеме, и на экране).
const mkHand = () => ({
  on: false, pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), m: new THREE.Matrix4(),
  use: false, useDown: false, alt: false, altDown: false,
});
const ctl = {
  vr: false, head: new THREE.Vector3(), teleported: false, main: mkHand(), off: mkHand(),
  next: false, prev: false, rotate: false, belt: -1, offCycle: false, menu: false, interact: false, reload: false, yaw: 0, sling: false, lamp: false,
  quick: false, qdx: 0, qdy: 0,      // кнопка быстрого меню нажата; ход мыши, пока его колесо открыто
  top: false,                        // войти в вид сверху или выйти из него (topview.js)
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
  return st ? `${st.mined || 0} dug · ${st.crafted || 0} crafted · ${st.shots || 0} shots · ${st.kills || 0} machines · ${st.deaths || 0} deaths` : 'New — nothing dug yet';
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
let uiHold = null;          // рука, чей курок зажат в меню: по листу макета рисуют протяжкой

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
    if (ui.visible) { uiClick = uiHold = c; return; }     // курок в меню — щелчок по кнопке, а не удар
    c.userData.trig = c.userData.trigDown = true;
  });
  c.addEventListener('selectend', () => { c.userData.trig = false; if (uiHold === c) uiHold = null; });
  c.addEventListener('squeezestart', () => { if (!state.paused) c.userData.sq = c.userData.sqDown = true; });
  c.addEventListener('squeezeend', () => { c.userData.sq = false; });
}

// Кнопка A главной руки листает пояс, B — быстрое меню (коротко — последнее выбранное в руку, удерживать — колесо,
// см. quick.js); X второй руки открывает меню, Y меняет то, что во второй руке.
function pollButtons() {
  ctl.quick = false;
  // нажатие на стик поворота (правый) — вид сверху и обратно
  const turner = app.hand('right') || mainCtrl;
  for (const c of controllers) {
    const buttons = c.userData.source?.gamepad?.buttons, was = c.userData.held;
    const click = !!buttons?.[3]?.pressed;
    if (click && !was[3] && c === turner) { ctl.top = true; app.pulse(c, 0.4, 30); }
    was[3] = click;
    for (const i of [4, 5]) {
      const down = !!buttons?.[i]?.pressed;
      if (c === mainCtrl && i === 5) { ctl.quick = down; if (down && !was[i]) app.pulse(c, 0.3, 20); was[i] = down; continue; }
      if (down && !was[i]) {
        // с проектом в руке A поворачивает его; на листе макета — выбранную там деталь
        if (c === mainCtrl) { if ((game.build && game.build !== 'dismantle') || (ui.visible && ui.tab === 'layout' && ui.edit.on)) ctl.rotate = true; else ctl.next = true; } else if (i === 4) ctl.menu = true; else ctl.offCycle = true;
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
  game.top.leave();
  ctl.vr = true;
  hud.setMode('vr');
  hud.visible = true;
  if (ui.visible) game.toggleMenu();
  assignHands();
  if (game.state !== 'loading') teleport(body.x, body.y, body.z);
}

function onVrEnd() {
  game.top.leave();
  ctl.vr = false;
  hud.visible = false;
  game.wrist.hide();
  if (ui.visible) game.toggleMenu();
  for (const l of lasers) l.visible = false;
  game.save();
  lists();
  $('btn-desktop').textContent = 'Play on screen';
}

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = { x: 0, y: 0 };
const handWas = [{ p: new THREE.Vector3(), ok: false }, { p: new THREE.Vector3(), ok: false }];   // руки в осях площадки кадр назад

const NO_STICK = { x: 0, y: 0 };
function updateVR(dt) {
  // лист макета: с зажатым хватом лист тащат лучом той же руки, как карту, а стик — любой руки: хват держат
  // рукой, что показывает, а ведут привычным стиком ходьбы — двигает поле. Ни игрок, ни взгляд при этом не едут
  let pan = false;
  if (ui.sheetOpen()) {
    const c = controllers.find((q) => q.userData.connected && q.userData.sq);
    let mx = 0, my = 0;
    if (c) for (const q of controllers) { if (!q.userData.connected) continue; const m = stick(q, 0.2); if (Math.hypot(m.x, m.y) > Math.hypot(mx, my)) { mx = m.x; my = m.y; } }
    ui.editPan(dt, mx, my);
    pan = !!c;
    if (c) {
      c.getWorldPosition(_o);
      _d.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(_q));
      const uv = ui.rayUV(_o, _d), had = ui.grabOn;
      if (ui.editGrab(true, uv ? uv[0] : null, uv ? uv[1] : null) && !had) app.pulse(c, 0.5, 30);
    } else ui.editGrab(false);
  } else ui.editGrab(false);
  if (!pan) loco.update(dt);
  const head = app.headPos(ctl.head);
  if (game.state === 'play' && game.top.on) {
    // вид сверху: тело стоит на земле, а площадка с игроком висит над заводом. Левый стик носит её над землёй
    // (чем выше, тем быстрее), правый стик вперёд и назад — ниже и выше; шаги по комнате остаются шагами
    const T = game.top, m = stick(app.hand('left') || mainCtrl);
    _s.x = m.x; _s.y = m.y;
    const t = stick(app.hand('right'), 0.3), lift = Math.abs(t.y) > 0.4 && Math.abs(t.x) < 0.5 ? t.y : 0;
    const yaw = app.headYaw(), sin = Math.sin(yaw), cos = Math.cos(yaw), v = TOP.pan * T.h * dt;
    rig.position.x += (-sin * -_s.y + cos * _s.x) * v;
    rig.position.z += (-cos * -_s.y - sin * _s.x) * v;
    // под потолком дрон начинает ниже обычного нижнего предела — тогда предел там, где он есть
    const wantH = clamp(T.h + lift * TOP.zoomVr * dt, Math.min(TOP.hMin, T.h), TOP.hMax);
    rig.updateMatrixWorld(true);
    app.headPos(head);
    const p = T.keep(head.x, head.z);
    T.fly(p.x, p.z, wantH);      // дрон — голова игрока: в породу и постройки он не входит
    rig.position.x += T.x - head.x;
    rig.position.z += T.z - head.z;
    rig.position.y = T.y + T.alt(app.eye) - app.eye;
    rig.updateMatrixWorld(true);
    app.headPos(head);
    for (let i = 0; i < 2; i++) { handWas[i].ok = false; game.grip(i, false); }
    game.move(dt, 0, 0, false, 0, 0, body.h);
  } else if (game.state === 'play') {
    // тело идёт туда, куда ведёт стик, и туда, куда человек шагнул по комнате; rig подтягивается так,
    // чтобы голова осталась над телом — поэтому в стену не войти ни стиком, ни своими ногами
    const m = pan ? NO_STICK : stick(app.hand('left') || mainCtrl);
    _s.x = m.x; _s.y = m.y;
    const t = pan ? NO_STICK : stick(app.hand('right'), 0.3), up = t.y < -0.75 && Math.abs(t.x) < 0.5;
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
  ctl.yaw = app.headYaw();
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
      const lead = uiClick ? c === uiClick : uiHold ? c === uiHold : !any;
      const dist = lead ? ui.point(_o, _d) : null;
      if (dist !== null) any = true;
      l.scale.z = dist ?? 1.5;
      if (uiClick === c && dist !== null) { ui.click(); app.pulse(c, 0.4, 25); }
    }
    uiClick = null;
    // зажатым курок считается со следующего кадра после щелчка: сам щелчок — не протяжка
    ui.held = !!uiHold;
    if (ui.visible && ui.group.position.distanceTo(head) > 3) game.toggleMenu();
  } else uiHold = null;
  if (!ui.visible) {
    // в виде сверху главная рука — указка: луч до того места, на которое она показывает
    const far = game.top.on && game.state === 'play' && !game.quick.open;
    lasers.forEach((l, i) => {
      l.visible = far && controllers[i] === mainCtrl && controllers[i].userData.connected;
      l.scale.set(l.visible ? 4 : 1, l.visible ? 4 : 1, l.visible ? game.top.rayLen : 1);
    });
  } else for (const l of lasers) l.scale.x = l.scale.y = 1;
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
const topLook = { yaw: 0, pitch: 0 };      // куда смотрели из глаз, когда ушли в вид сверху: туда же и вернутся
const _eul = new THREE.Euler();
let curWas = '';
let wheelWas = false;
const mouse = { use: false, useDown: false, alt: false, altDown: false };

// где на экране руки: главная справа внизу, вторая слева
const M_TOOL = new THREE.Matrix4().makeTranslation(0.34, -0.44, -0.62);
const M_OFF = new THREE.Matrix4().makeTranslation(-0.38, -0.5, -0.6);

look.onUnlock = () => {
  if (state.mode === 'desktop' && !state.paused) pause();
};
document.addEventListener('mousemove', (e) => {
  if (state.mode === 'desktop' && !state.paused && ui.visible && look.locked) { ui.nudge(e.movementX / 1100, e.movementY / 690); if (ui.grabOn) ui.editGrab(true, ui.u, ui.v); }
  else if (state.mode === 'desktop' && !state.paused && game.quick.open) { ctl.qdx += e.movementX; ctl.qdy += e.movementY; }      // колесо быстрого меню выбирают мышью
  else if (state.mode === 'desktop' && !state.paused && game.top.on && look.locked) {
    // в виде сверху мышь двигает курсор по экрану, а не взгляд
    const T = game.top, k = (2 * state.sens) / Math.min(window.innerWidth, window.innerHeight);
    T.cx = clamp(T.cx + e.movementX * k * (window.innerHeight / window.innerWidth), -1, 1);
    T.cy = clamp(T.cy - e.movementY * k, -1, 1);
  }
});
window.addEventListener('keydown', (e) => {
  if (state.mode !== 'desktop' || state.paused || e.repeat) return;
  if (e.code === 'Escape' || e.code === 'KeyP') pause();
  else if (e.code === 'KeyE' || e.code === 'Tab') ctl.menu = true;
  else if (e.code === 'KeyQ') ctl.offCycle = true;
  else if (e.code === 'KeyF') ctl.interact = true;
  else if (e.code === 'KeyG') ctl.quick = true;
  else if (e.code === 'KeyX') ctl.sling = true;        // главное оружие из-за спины и обратно
  else if (e.code === 'KeyL') ctl.lamp = true;         // налобный фонарь
  else if (e.code === 'KeyV') ctl.top = true;          // вид сверху и обратно
  else if (e.code === 'PageDown' || e.code === 'PageUp') game.top.cutStep(e.code === 'PageUp' ? 1 : -1);      // срез в виде сверху
  else if (e.code === 'KeyR') { ctl.reload = true; ctl.rotate = true; }
  else if (/^Digit[1-8]$/.test(e.code)) ctl.belt = Number(e.code.slice(-1)) - 1;
});
window.addEventListener('keyup', (e) => { if (e.code === 'KeyG') ctl.quick = false; });
let wheelAt = 0;
canvas.addEventListener('wheel', (e) => {
  if (state.mode !== 'desktop' || state.paused) return;
  e.preventDefault();
  if (!e.deltaY) return;
  // в виде сверху колесо — высота камеры
  if (game.top.on) { if (!ui.visible) game.top.zoom(e.deltaY > 0 ? TOP.zoom : 1 / TOP.zoom); return; }
  if (app.now - wheelAt < 0.1) return;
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
  if (ui.visible) { if (e.button === 0) { ui.click(); ui.held = ui.visible; } else if (e.button === 2) ui.editGrab(true, ui.u, ui.v); return; }
  if (e.button === 0) mouse.use = mouse.useDown = true;
  else if (e.button === 2) mouse.alt = mouse.altDown = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) { mouse.use = false; ui.held = false; }
  else if (e.button === 2) { mouse.alt = false; ui.editGrab(false); }
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function updateDesktop(dt) {
  const menu = ui.visible, wheel = game.quick.open, T = game.top;
  // пока открыто колесо быстрого меню, мышь выбирает на нём, а взгляд стоит
  if (wheel && !wheelWas) { frozen.yaw = look.yaw; frozen.pitch = look.pitch; }
  wheelWas = wheel;
  // лист макета: стрелки и W A S D двигают поле
  if (menu && ui.sheetOpen()) ui.editPan(dt, (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0), (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0));
  if (T.on) {
    // вид сверху: взгляд из глаз стоит, каким был; W A S D носят камеру над землёй, стрелки её поворачивают,
    // курсор у края экрана тоже ведёт её за собой — так рамку тянут дальше экрана
    look.yaw = topLook.yaw; look.pitch = topLook.pitch;
    if (!menu && !wheel) {
      const edge = (v) => (Math.abs(v) > 0.985 ? Math.sign(v) : 0);
      const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0) + edge(T.cy), r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) + edge(T.cx);
      if (f || r) T.pan(dt, clamp(f, -1, 1), clamp(r, -1, 1), keys.has('ShiftLeft') ? 2.2 : 1);
      T.yaw += ((keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0)) * dt * 1.8;
      T.pitch = clamp(T.pitch + ((keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0)) * dt * 1.1, TOP.pitchMin, TOP.pitchMax);
    }
  } else if (menu || wheel) { look.yaw = frozen.yaw; look.pitch = frozen.pitch; } else {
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
    if (T.on) game.move(dt, 0, 0, false, 0, 0, body.h); else game.move(dt, wx, wz, !menu && keys.has('Space'), 0, 0, crouch ? 0.9 : 1.8);
    camera.position.set(body.x, rise(body.y + body.h - 0.18, dt), body.z);
    camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
    if (T.away) {
      // камера между глазами и местом над заводом: туда и обратно она летит плавно (T.k)
      const k = T.k * T.k * (3 - 2 * T.k), cp = Math.cos(T.pitch);
      _d.set(-Math.sin(T.yaw) * cp, Math.sin(T.pitch), -Math.cos(T.yaw) * cp);
      _o.set(T.eye.x, T.eye.y, T.eye.z);      // дрон: не дальше h от точки вида и не в породе (TopView.place)
      _q.setFromEuler(_eul.set(T.ep, T.yaw, 0, 'YXZ'));
      camera.position.lerp(_o, k);
      camera.quaternion.slerp(_q, k);
    }
  }
  camera.updateMatrixWorld(true);
  ctl.head.copy(camera.position);
  ctl.yaw = T.on ? T.yaw : look.yaw;
  // прицел — там, где курсор: в виде сверху он ходит по экрану
  const cur = T.on ? `${((T.cx + 1) * 50).toFixed(2)}%|${((1 - T.cy) * 50).toFixed(2)}%` : '';
  if (cur !== curWas) { curWas = cur; const st = $('crosshair').style, [l, t] = cur.split('|'); st.left = l || ''; st.top = t || ''; }

  const main = ctl.main, off = ctl.off;
  main.on = off.on = true;
  main.pos.copy(camera.position);
  if (T.on) main.dir.set(T.cx, T.cy, 0.5).unproject(camera).sub(camera.position).normalize();
  else main.dir.set(0, 0, -1).transformDirection(camera.matrixWorld);
  off.pos.copy(main.pos);
  off.dir.copy(main.dir);
  main.m.multiplyMatrices(camera.matrixWorld, M_TOOL);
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

// Вид сверху включили или выключили (topview.js). В шлеме игрок сразу оказывается на площадке над своим телом и
// так же сразу возвращается в него; на экране камера отлетает сама (updateDesktop).
function onTop(on) {
  mouse.use = mouse.alt = mouse.useDown = mouse.altDown = false;
  for (const c of controllers) c.userData.trig = c.userData.trigDown = c.userData.sq = c.userData.sqDown = false;
  if (state.mode === 'vr') {
    if (on) {
      // дрон взлетает от головы игрока: без затемнения, подъём — в updateVr (TopView.alt)
      app.placeHead(body.x, body.z, app.headYaw());
      rig.position.y = game.top.y + game.top.alt(app.eye) - app.eye;
      rig.updateMatrixWorld(true);
      tp = 2;
    } else { teleport(body.x, body.y, body.z); fx.flash(0x000000, 0.5); }
  } else if (on) { topLook.yaw = look.yaw; topLook.pitch = look.pitch; }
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
  ctl.quick = false;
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
    if (frameErrors++ < 3) window.frontierError?.(e, state.mode === 'vr' ? 'frame, headset' : 'frame');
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

  ctl.rotate = ctl.next = ctl.prev = ctl.offCycle = ctl.menu = ctl.interact = ctl.reload = ctl.top = false;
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
addCard('hand-cards', 'hand', 'right', 'Right hand', 'Tools and guns in the right; the left holds the torch and reloads', () => setHand('right'));
addCard('hand-cards', 'hand', 'left', 'Left hand', 'Tools and guns in the left; the right holds the torch and reloads', () => setHand('left'));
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

window.frontierReady = true;

if (params.has('debug')) {
  window.vrFrontier = { THREE, app, scene, camera, rig, game, ui, hud, fx, sfx, state, ctl, look, keys, mouse, body, CFG, ITEMS, RECIPES, GUNS, AMMO, quality, BLOCKS, B, MOBS, playDesktop, pause };
}
