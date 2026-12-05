import * as THREE from 'three';
import { createApp, makeStore } from '../../engine/js/app.js';
import { Fx } from '../../engine/js/fx.js';
import { Locomotion } from '../../engine/js/locomotion.js';
import { disposeTree, clamp } from '../../engine/js/util.js';
import { TABLE, BALL, LEVELS, MODES, PLAYER_START, ROOM } from './config.js';
import { ENVS } from './environments.js';
import { Game } from './game.js';
import { Sfx } from './audio.js';
import { createTable } from './table.js';
import { createCue, HandCue } from './cue.js';
import { DeskPlayer } from './desk.js';
import { Scoreboard, createMenu } from './ui3d.js';

const $ = (id) => document.getElementById(id);
const store = makeStore('vr-billiards-');
const sfx = new Sfx();
const R = BALL.r;

// ------------------------------------------------------------------ сцена

// Стол стоит в начале координат вдоль Z, игрок начинает у торца +Z лицом к -Z.
const canvas = $('scene');
const app = createApp({
  canvas,
  overlay: $('overlay'),
  vrButton: $('btn-vr'),
  desktopButton: $('btn-desktop'),
  note: $('xr-note'),
  fov: 58,
  near: 0.03,
  far: 60,
  hooks: {
    gesture: () => sfx.unlock(),
    desktop: playDesktop,
    overlay: onOverlay,
    vrStart: onVrStart,
    vrEnd: onVrEnd,
    frame: onFrame,
  },
});
const { scene, camera, state, controllers } = app;

const table = createTable();
scene.add(table.group);
const fx = new Fx(scene, camera);
// игрок ходит вокруг стола, поэтому табло — на каждой стене
const board = new Scoreboard(scene, [
  [0, 2.05, -ROOM.z + 0.04, 0], [0, 2.05, ROOM.z - 0.04, Math.PI],
  [-ROOM.x + 0.04, 2.05, 0, Math.PI / 2], [ROOM.x - 0.04, 2.05, 0, -Math.PI / 2],
]);
const menu = createMenu(scene, MODES, LEVELS, ENVS);

// state.mode / state.paused ведёт движок, остальное — наше
const pick = (list, id) => list.find((x) => x.id === id) || list[0];
state.envId = pick(ENVS, store.get('env', 'pub')).id;
state.levelId = pick(LEVELS, store.get('level', 'casual')).id;
state.modeId = pick(MODES, store.get('mode', 'eight')).id;
state.hand = store.get('hand', 'right') === 'left' ? 'left' : 'right';   // в какой руке кий
state.guide = store.get('guide', 'on') === 'off' ? 'off' : 'on';         // линия прицела в шлеме
state.tilt = clamp(Number(store.get('tilt', 0)) || 0, -40, 60);          // наклон кия в кулаке, градусы

let env = null;
let runMode = null;      // режим идущей партии (в меню можно выбрать другой — тогда «старт» начнёт заново)
let frozen = false;      // пауза в шлеме: открыто меню

const game = new Game({
  scene, fx, sfx,
  hud: setHud,
  onOver(info) {
    sfx.match(info.won);
    fx.clearPopups();
    openMenu('over', info);
    $('btn-desktop').textContent = 'Play on screen';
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
  table.setColor(env.cloth, env.wood);
  state.envId = meta.id;
  store.set('env', meta.id);
  syncChoices();
  app.warmup();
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
  if (!game.playing && game.state !== 'over') game.demo(pick(MODES, state.modeId));
}

function setHand(hand) {
  state.hand = hand;
  store.set('hand', hand);
  syncChoices();
  assignHands();
}

function setGuide(v) {
  state.guide = v;
  store.set('guide', v);
  syncChoices();
}

function syncChoices() {
  menu.setActive('mode:' + state.modeId, 'level:' + state.levelId, 'env:' + state.envId);
  const chosen = { mode: state.modeId, level: state.levelId, env: state.envId, hand: state.hand, guide: state.guide };
  document.querySelectorAll('[data-pick]').forEach((c) => c.classList.toggle('active', chosen[c.dataset.pick] === c.dataset.id));
}

// ------------------------------------------------------------ кий и руки

// Кий один: в шлеме его ведёт HandCue по рукам игрока, на экране — DeskPlayer по мыши.
const cueMesh = createCue();
cueMesh.visible = false;
scene.add(cueMesh);
const handCue = new HandCue(cueMesh);
const desk = new DeskPlayer(camera, cueMesh);
const loco = new Locomotion(app, { speed: 1.4, moveHand: 'left', turnHand: 'right' });

let cueCtrl = null, offCtrl = null;   // рука с кием и свободная рука (мост)
let grab = null;                      // контроллер, которым держат биток «с руки»

// Зацеп. Держать мост на весу тяжело и неточно, а опереть контроллер о настоящий стол или спинку стула
// нельзя: виртуальный стол не там. Поэтому хват свободной руки прикалывает её к тому месту в мире,
// где она сейчас: пока кнопка зажата, настоящую руку можно нести куда угодно — мир едет за ней,
// и кисть остаётся на сукне. Донёс контроллер до опоры — она и оказалась на месте моста.
// Сдвиг (в том числе по высоте) остаётся и после того, как кнопку отпустили.
let anchor = null;                    // контроллер, зацепленный за мир
const anchorAt = new THREE.Vector3(); // точка мира, в которой он должен оставаться
const pinShift = new THREE.Vector3(); // на сколько зацеп сдвинул игрока за этот кадр
const LIFT = 1.0;                     // на столько мир можно поднять или опустить, м

const gripOf = (c) => (c.userData.source?.gripSpace ? app.grips[c.userData.index] : c);

// кисти: шарики на месте рук; у свободной руки он желтеет, когда кий лёг на мост
const palms = controllers.map(() => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.034, 14, 10), new THREE.MeshStandardMaterial({ color: 0xd8dde6, roughness: 0.7 }));
  m.scale.set(1, 0.72, 1.15);
  m.visible = false;
  scene.add(m);
  return m;
});

function assignHands() {
  if (state.mode !== 'vr') return;
  const live = controllers.filter((c) => c.userData.connected);
  cueCtrl = app.hand(state.hand) || live[0] || null;
  offCtrl = live.find((c) => c !== cueCtrl) || null;
  // свободная рука ходит стиком, рука с кием поворачивает
  loco.turnHand = state.hand;
  loco.moveHand = state.hand === 'right' ? 'left' : 'right';
  grab = null;
  anchor = null;
  handCue.reset();
}

// лазерные указки для меню
const lasers = controllers.map((c) => {
  const geo = new THREE.BoxGeometry(0.003, 0.003, 1).translate(0, 0, -0.5);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    color: 0x5adcff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false, fog: false,
  }));
  m.renderOrder = 950;
  m.visible = false;
  c.add(m);
  return m;
});

const head = new THREE.Vector3(), ballPos = new THREE.Vector3();
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _v = new THREE.Vector3();

function rayOf(c) {
  c.getWorldPosition(_o);
  c.getWorldQuaternion(_q);
  _d.set(0, 0, -1).applyQuaternion(_q).normalize();
  return true;
}

// Курок (у руки с кием — и хват) рядом с битком берёт его, если он «с руки».
function tryGrab(c) {
  if (grab || frozen || !(game.canShoot && game.inHand)) return false;
  gripOf(c).getWorldPosition(_v);
  const b = game.cueBall;
  if (Math.hypot(_v.x - b.x, _v.z - b.z) > 0.2 || Math.abs(_v.y - TABLE.H) > 0.35) return false;
  grab = c;
  sfx.place();
  return true;
}

for (const c of controllers) {
  c.addEventListener('connected', assignHands);
  c.addEventListener('disconnected', assignHands);
  c.addEventListener('selectstart', () => {
    sfx.unlock();
    if (menu.visible) {
      const hit = rayOf(c) && menu.raycast(_o, _d);
      if (hit) onMenu(hit.id);
      return;
    }
    if (!tryGrab(c)) c.userData.trigger = true;
  });
  c.addEventListener('selectend', () => {
    c.userData.trigger = false;
    if (grab === c) release();
  });
  c.addEventListener('squeezestart', () => {
    if (menu.visible) return;
    if (c === offCtrl && grab !== c) {
      // хват свободной руки — зацеп (а заодно и мост: кий ляжет на эту руку)
      anchor = c;
      gripOf(c).getWorldPosition(anchorAt);
      c.userData.squeeze = true;
      app.pulse(c, 0.5, 40);
    } else if (!tryGrab(c)) c.userData.squeeze = true;
  });
  c.addEventListener('squeezeend', () => {
    c.userData.squeeze = false;
    if (anchor === c) anchor = null;
    if (grab === c) release();
  });
}

// Двигает игрока так, чтобы зацепленная рука осталась в своей точке мира.
function pin() {
  pinShift.set(0, 0, 0);
  if (!anchor) return;
  if (!anchor.userData.connected) { anchor = null; return; }
  const rig = app.rig;
  gripOf(anchor).getWorldPosition(_v);
  pinShift.copy(rig.position);
  rig.position.add(_v.subVectors(anchorAt, _v));
  rig.position.y = clamp(rig.position.y, -LIFT, LIFT);
  rig.updateMatrixWorld(true);
  pinShift.subVectors(rig.position, pinShift);
}

function release() {
  grab = null;
  sfx.place();
  handCue.disarm();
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

// Игрок не выходит за стены зала.
function keepInRoom() {
  app.headPos(head);
  const ex = clamp(head.x, -ROOM.x + 0.3, ROOM.x - 0.3) - head.x, ez = clamp(head.z, -ROOM.z + 0.3, ROOM.z - 0.3) - head.z;
  if (ex || ez) {
    app.rig.position.x += ex;
    app.rig.position.z += ez;
    app.rig.updateMatrixWorld(true);
  }
}

function updateVR(dt) {
  pollButtons();
  if (!menu.visible) {
    loco.update(dt);
    pin();
    keepInRoom();
  } else pinShift.set(0, 0, 0);
  app.headPos(head);

  const live = !menu.visible && !!cueCtrl;
  cueMesh.visible = live;
  controllers.forEach((c, i) => {
    palms[i].visible = c.userData.connected && !menu.visible;
    if (palms[i].visible) {
      const g = gripOf(c);
      g.getWorldPosition(palms[i].position);
      g.getWorldQuaternion(palms[i].quaternion);
    }
  });

  if (live) {
    const off = offCtrl && grab !== offCtrl ? offCtrl : null;
    handCue.update(dt, gripOf(cueCtrl), off && gripOf(off), {
      bridge: !!off && !!(off.userData.trigger || off.userData.squeeze),
      lock: !!cueCtrl.userData.trigger && grab !== cueCtrl,
      tilt: THREE.MathUtils.degToRad(state.tilt),
      shift: pinShift,
    });
    // кисть свободной руки: зелёная — зацеплена, жёлтая — на ней лежит кий
    if (offCtrl) palms[offCtrl.userData.index].material.color.set(anchor === offCtrl ? 0x3ddc84 : handCue.bridgeOn ? 0xffe14d : 0xd8dde6);
  }

  if (grab) {
    if (!(game.canShoot && game.inHand) || frozen) grab = null;
    else {
      gripOf(grab).getWorldPosition(_v);
      game.placeCue(_v.x, _v.z);
    }
  }

  const b = game.cueBall;
  if (live && !frozen && !grab && game.canShoot) {
    const shot = handCue.hit(ballPos.set(b.x, TABLE.H + R, b.z));
    if (shot) {
      game.shoot(shot, 'player');
      app.pulse(cueCtrl, clamp(0.25 + shot.speed * 0.12, 0, 1), 70);
    } else if (state.guide === 'on') {
      // линия прицела — когда кий смотрит на биток и наклейка недалеко
      const flat = Math.hypot(handCue.dir.x, handCue.dir.z);
      const dx = handCue.dir.x / (flat || 1), dz = handCue.dir.z / (flat || 1);
      const wx = b.x - handCue.tip.x, wz = b.z - handCue.tip.z;
      const along = wx * dx + wz * dz, perp = Math.abs(wx * dz - wz * dx);
      if (flat > 0.35 && along > -0.01 && along < 0.9 && perp < R * 0.95 && Math.abs(handCue.tip.y - TABLE.H - R) < 0.25) game.aimLine(dx, dz);
      else game.noAim();
    } else game.noAim();
  } else {
    handCue.disarm();
    game.noAim();
  }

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
}

// ------------------------------------------------------------------- меню

function openMenu(kind, info) {
  if (state.mode === 'vr') {
    // перед игроком, где бы он ни стоял
    app.headPos(head);
    const yaw = app.headYaw();
    menu.face(head.x - Math.sin(yaw) * 2.1, head.z - Math.cos(yaw) * 2.1, yaw, 0.4 + app.rig.position.y);
  } else menu.face(0, 0.8, 0);
  menu.open(kind, info);
  syncChoices();
  if (kind === 'pause') menu.setLabel('start', state.modeId === runMode ? '▶  RESUME' : '▶  START');
  frozen = kind === 'pause';
  for (const c of controllers) c.userData.trigger = c.userData.squeeze = false;
  grab = null;
  anchor = null;
  desk.cancel();
  syncCursor();
}

function closeMenu() {
  menu.visible = false;
  menu.setHover(null);
  frozen = false;
  handCue.reset();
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
    // высоту, подогнанную зацепом под настоящую опору, новая партия не сбрасывает
    const lift = app.rig.position.y;
    app.placeHead(PLAYER_START.x, PLAYER_START.z, 0);
    app.rig.position.y = lift;
    app.rig.updateMatrixWorld(true);
    game.hints.aim = 'Free hand on the table is the bridge · hold its grip to pin it there · cue-hand trigger locks the aim';
    game.hints.inHand = 'Ball in hand: grab the cue ball with a trigger and put it anywhere';
    game.hints.kitchen = 'You may grab the cue ball (trigger) and move it behind the line, then shoot';
  } else {
    desk.reset();
    game.hints.aim = 'Aim with the mouse · hold the button, pull back and release to shoot';
    game.hints.inHand = 'Ball in hand: drag the cue ball anywhere, then shoot';
    game.hints.kitchen = 'Drag the cue ball behind the line if you like · aim, hold the button, pull back, release';
  }
  runMode = state.modeId;
  board.visible = true;
  game.start(pick(MODES, runMode));
  syncCursor();
}

// --------------------------------------------------------- режим «на экране»

const hudEl = $('hud'), powerEl = $('power'), powerBar = $('power-bar'), spinEl = $('spin'), spinDot = $('spin-dot');
const mouse = new THREE.Vector2();
const raycaster = new THREE.Raycaster();

function setPointer(e) {
  mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  desk.setPointer(mouse.x, mouse.y);
}

canvas.addEventListener('pointermove', setPointer);
canvas.addEventListener('pointerdown', (e) => {
  if (state.mode !== 'desktop' || state.paused) return;
  e.preventDefault();
  setPointer(e);
  sfx.unlock();
  if (e.button !== 0) {
    desk.cancel();
    return;
  }
  if (menu.visible) {
    camera.updateMatrixWorld();
    raycaster.setFromCamera(mouse, camera);
    const hit = menu.raycast(raycaster.ray.origin, raycaster.ray.direction);
    if (hit) onMenu(hit.id);
    return;
  }
  try { canvas.setPointerCapture(e.pointerId); } catch { /* не страшно: замах просто кончится у края окна */ }
  desk.down(game);
});
canvas.addEventListener('pointerup', (e) => {
  if (state.mode === 'desktop' && e.button === 0) desk.up();
});
canvas.addEventListener('pointercancel', () => desk.cancel());
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  if (state.mode !== 'desktop' || state.paused || menu.visible) return;
  e.preventDefault();
  desk.wheel(e.deltaY);
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if (state.mode !== 'desktop') return;
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (!state.paused) pause();
  } else if (state.paused) return;
  else if (menu.visible) {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      onMenu('start');
    }
  } else if (!e.ctrlKey && !e.metaKey && !e.altKey && desk.key(e.code)) e.preventDefault();
});
window.addEventListener('blur', () => {
  if (state.mode === 'desktop' && !state.paused && game.playing) pause();
});

function updateDesktop(dt) {
  const shot = desk.update(dt, game, menu.visible);
  if (shot) game.shoot(shot, 'player');
  if (game.canShoot && !menu.visible && desk.aiming) game.aimLine(desk.dx, desk.dz);
  else game.noAim();
  if (menu.visible) {
    raycaster.setFromCamera(mouse, camera);
    const hit = menu.raycast(raycaster.ray.origin, raycaster.ray.direction);
    menu.setHover(hit ? hit.id : null);
  }
  // сила удара и точка удара по битку
  const can = game.canShoot && !menu.visible;
  powerEl.hidden = !(can && (desk.charging || desk.stroke > 0));
  powerBar.style.width = `${Math.round(desk.power * 100)}%`;
  spinEl.hidden = !can;
  spinDot.style.transform = `translate(${desk.spin.a * 100}%, ${-desk.spin.b * 100}%)`;
}

// Строка состояния поверх экрана (в шлеме её роль играет табло на стенах).
function setHud(d) {
  board.set(d);
  let head1;
  if (d.kind === 'eight') head1 = d.you.label === 'open table' ? 'Open table' : `You: ${d.you.label} · ${d.you.balls.join(' ')}`;
  else if (d.kind === 'nine') head1 = d.rest.length ? `Hit first: ${d.rest[0]}` : '';
  else head1 = `You ${d.score.you} : ${d.score.cpu} CPU · to ${d.score.target}`;
  const who = d.over ? '' : d.turn === 'player' ? 'Your turn' : 'Opponent’s turn';
  hudEl.replaceChildren(
    Object.assign(document.createElement('b'), { textContent: [d.mode, head1, who].filter(Boolean).join('  ·  ') }),
    Object.assign(document.createElement('span'), { textContent: [d.msg, d.hint].filter(Boolean).join(' — '), className: d.tone || '' }),
  );
}

// --------------------------------------------------------------- оверлей

function syncCursor() {
  const playing = state.mode === 'desktop' && !state.paused;
  canvas.classList.toggle('playing', playing && !menu.visible);
  hudEl.hidden = !playing || menu.visible || !game.playing;
  if (!playing || menu.visible) powerEl.hidden = spinEl.hidden = true;
}

function onOverlay() {
  syncCursor();
}

function pause() {
  $('btn-desktop').textContent = game.playing ? 'Continue' : 'Play on screen';
  desk.cancel();
  app.pause();
}

function playDesktop() {
  const resume = state.mode === 'desktop' && game.playing && runMode === state.modeId;
  for (const p of palms) p.visible = false;
  app.playDesktop();
  if (!resume) startGame();
  else syncCursor();
}

let recenterAt = 0;

function onVrStart() {
  game.stop();
  game.demo(pick(MODES, state.modeId));
  runMode = null;
  board.visible = false;
  desk.reset();
  cueMesh.visible = false;
  assignHands();
  openMenu('title');
  recenterAt = app.now + 0.7;   // к этому моменту шлем уже отдал первую позу
}

function onVrEnd() {
  game.stop();
  game.demo(pick(MODES, state.modeId));
  runMode = null;
  board.visible = false;
  closeMenu();
  anchor = null;
  for (const l of lasers) l.visible = false;
  for (const p of palms) p.visible = false;
  cueMesh.visible = false;
  camera.up.set(0, 1, 0);
  $('btn-desktop').textContent = 'Play on screen';
  hudEl.replaceChildren();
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
cards('hand-cards', [{ id: 'right', name: 'Cue in the right hand' }, { id: 'left', name: 'Cue in the left hand' }], 'hand', setHand);
cards('guide-cards', [{ id: 'on', name: 'Aim line on' }, { id: 'off', name: 'Aim line off' }], 'guide', setGuide);

const tilt = $('tilt'), tiltOut = $('tilt-value');
tilt.value = state.tilt;
const showTilt = () => { tiltOut.textContent = `${state.tilt}°`; };
tilt.addEventListener('input', () => {
  state.tilt = Number(tilt.value);
  store.set('tilt', state.tilt);
  showTilt();
});
showTilt();

// ------------------------------------------------------------------ цикл

const input = { head };

// Движок зовёт каждый кадр и сам рисует сцену после.
function onFrame(dt, now) {
  if (state.mode === 'vr') {
    if (recenterAt && now > recenterAt) {
      recenterAt = 0;
      if (!game.playing) {
        app.placeHead(PLAYER_START.x, PLAYER_START.z, 0);
        if (menu.visible) openMenu(menu.kind);
      }
    }
  } else if (state.mode === 'none') {
    // заставка: камера медленно ходит вокруг стола за оверлеем
    const a = now * 0.08;
    camera.up.set(0, 1, 0);
    camera.position.set(Math.sin(a) * 2.7, 1.95, Math.cos(a) * 2.7);
    camera.lookAt(0, 0.8, 0);
  }

  env?.update(dt, now);
  if (state.paused) return;

  if (state.mode === 'vr') updateVR(dt);
  else if (state.mode === 'desktop') {
    updateDesktop(dt);
    head.set(camera.position.x, 1.6, camera.position.z);
  } else head.set(camera.position.x, 1.6, camera.position.z);

  if (!frozen) game.update(dt, now, input);
  fx.update(dt);

  // на экране: лампа не должна закрывать стол в виде сверху, а соперник — когда он стоит перед камерой
  const desktop = state.mode === 'desktop';
  if (env?.lamp) env.lamp.visible = !(desktop && camera.position.y > 2.12 && Math.abs(camera.position.z) < 1.4);
  const n = game.npc.root.position;
  game.npc.fade(desktop && Math.hypot(n.x - camera.position.x, n.z - camera.position.z) < 1.7 ? 0.3 : 1);
}

// ------------------------------------------------------------------ старт

game.setLevel(pick(LEVELS, state.levelId));
setEnv(state.envId);
game.demo(pick(MODES, state.modeId));
syncChoices();
app.showOverlay(true);

if (new URLSearchParams(location.search).has('debug')) {
  window.vrBilliards = {
    THREE, app, scene, camera, game, state, env: () => env, setEnv, setLevel, setMode, startGame, menu, board, fx, desk, handCue, cueMesh, input,
    vr: { start: onVrStart, end: onVrEnd, update: updateVR },   // для проверки ветки шлема без шлема
  };
}
