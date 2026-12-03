import * as THREE from 'three';
import { createApp, makeStore } from '../../engine/js/app.js';
import { Fx } from '../../engine/js/fx.js';
import { disposeTree, clamp } from '../../engine/js/util.js';
import { CFG } from './config.js';
import { ENVS } from './environments.js';
import { Game } from './game.js';
import { Sfx } from './audio.js';
import { createGun } from './gun.js';
import { Hud, createMenu } from './ui3d.js';

const $ = (id) => document.getElementById(id);
const store = makeStore('vr-shoot-');
const sfx = new Sfx();

// ------------------------------------------------------------------ сцена

// Игрок стоит на месте: в VR rig сдвигаем и поворачиваем так, чтобы голова оказалась
// в начале координат лицом к трассе, где бы человек ни стоял в комнате (app.recenter).
const canvas = $('scene');
const app = createApp({
  canvas,
  overlay: $('overlay'),
  vrButton: $('btn-vr'),
  desktopButton: $('btn-desktop'),
  note: $('xr-note'),
  hooks: {
    gesture: () => sfx.unlock(),
    desktop: playDesktop,
    overlay: onOverlay,
    vrStart: onVrStart,
    vrEnd: onVrEnd,
    frame: onFrame,
  },
});
const { renderer, scene, rig, camera, state, controllers } = app;
const EYE = app.eye;

// отметка «стой здесь»
const spot = new THREE.Mesh(
  new THREE.RingGeometry(0.42, 0.5, 40).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({
    color: 0x5adcff, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }),
);
spot.position.y = 0.04;
scene.add(spot);

const fx = new Fx(scene, camera);
const hud = new Hud(scene);
const menu = createMenu(scene, ENVS);
const gun = createGun();

// state.mode / state.paused ведёт движок, остальное — наше
state.best = Number(store.get('best', 0)) || 0;
state.envId = store.get('env', 'park');

const game = new Game({
  scene, fx, sfx, hud,
  haptic: (strength, ms) => pulse(strength, ms),
  onOver(score) {
    const record = score > state.best;
    if (record) {
      state.best = score;
      store.set('best', score);
    }
    hud.visible = false;
    fx.clearPopups();
    menu.showGameOver(score, state.best, record && score > 0);
    $('best').textContent = state.best;
    $('btn-desktop').textContent = 'Play on screen';
  },
});

// ------------------------------------------------------------- окружения

let env = null;
function setEnv(id) {
  const meta = ENVS.find((e) => e.id === id) || ENVS[0];
  if (env) {
    scene.remove(env.group);
    disposeTree(env.group);
  }
  env = meta.build();
  scene.add(env.group);
  scene.fog = env.fog || null;
  scene.background.set(env.background ?? 0x000000);
  fx.gravity = env.gravity ?? 7;
  game.setPalette(env.palette);
  state.envId = meta.id;
  store.set('env', meta.id);
  menu.setActive('env:' + meta.id);
  document.querySelectorAll('.env-card').forEach((c) => c.classList.toggle('active', c.dataset.env === meta.id));
}

// ------------------------------------------------------------- пистолет

// На экране пистолет висит у камеры и поворачивается за курсором.
const deskHolder = new THREE.Group();
deskHolder.position.set(0.21, -0.19, -0.46);
camera.add(deskHolder);

let gunCtrl = null;        // контроллер, в котором сейчас пистолет (VR)
let handChosen = false;    // игрок сам переложил пистолет в другую руку

function gunToDesktop() {
  gunCtrl = null;
  deskHolder.add(gun.object);
  gun.object.position.set(0, 0, 0);
  gun.object.rotation.set(0, Math.PI, 0); // lookAt направляет +Z, а ствол смотрит в -Z
  gun.setLaser(false);
}

function gunToController(c) {
  gunCtrl = c;
  c.add(gun.object);
  gun.object.rotation.set(0, 0, 0);
  // для «взгляда»/экрана (без трекинга рук) сдвигаем модель, чтобы не висела в лице
  const tracked = c.userData.source?.targetRayMode === 'tracked-pointer';
  gun.object.position.set(tracked ? 0 : 0.14, tracked ? 0 : -0.14, tracked ? 0 : -0.3);
}

// connected / source в userData контроллеров ведёт движок (его обработчики стоят раньше наших)
for (const c of controllers) {
  c.addEventListener('connected', (e) => {
    // по умолчанию пистолет в правой руке
    if (!gunCtrl || (!handChosen && e.data.handedness === 'right')) gunToController(c);
  });
  c.addEventListener('disconnected', () => {
    if (gunCtrl === c) {
      const other = controllers.find((o) => o !== c && o.userData.connected);
      if (other) gunToController(other);
      else gunCtrl = null;
    }
  });
  c.addEventListener('selectstart', () => {
    sfx.unlock();
    if (gunCtrl !== c) { // курок на «пустой» руке — перекладываем пистолет в неё
      handChosen = true;
      gunToController(c);
      sfx.click();
      return;
    }
    fire();
  });
}

function pulse(strength, ms) {
  app.pulse(gunCtrl, strength, ms);
}

// ------------------------------------------------------------ прицел и огонь

const aim = { origin: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1) };
const mouse = new THREE.Vector2(0, 0);
const raycaster = new THREE.Raycaster();
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion();

function updateAim() {
  if (state.mode === 'vr') {
    if (!gunCtrl) return false;
    gunCtrl.getWorldPosition(aim.origin);
    gunCtrl.getWorldQuaternion(_q);
    aim.dir.set(0, 0, -1).applyQuaternion(_q).normalize();
    return true;
  }
  camera.updateMatrixWorld();
  raycaster.setFromCamera(mouse, camera);
  aim.origin.copy(raycaster.ray.origin);
  aim.dir.copy(raycaster.ray.direction);
  return true;
}

let lastShot = -1;

function fire() {
  if (state.mode === 'none' || state.paused) return;
  if (app.now - lastShot < CFG.fireCooldown) return;
  if (!updateAim()) return;
  lastShot = app.now;

  sfx.shot();
  gun.kick();
  pulse(0.6, 45);

  let end = null;
  if (menu.visible) {
    const hit = menu.raycast(aim.origin, aim.dir);
    if (hit) {
      end = hit.point;
      fx.burst(hit.point, 0xffffff, 10, 2.5, 0.6);
      onMenu(hit.id);
    }
  } else {
    end = game.shoot(aim.origin, aim.dir)?.point ?? null;
  }
  if (!end) end = _v2.copy(aim.dir).multiplyScalar(90).add(aim.origin);
  gun.muzzle.getWorldPosition(_v);
  fx.tracer(_v, end);
}

function onMenu(id) {
  if (id === 'start') {
    sfx.click();
    startGame();
  } else if (id.startsWith('env:')) {
    sfx.click();
    setEnv(id.slice(4));
  }
}

function startGame() {
  let headY = EYE;
  if (state.mode === 'vr') {
    app.recenter();
    headY = camera.position.y;
  } else {
    desk.x = 0;
    desk.y = EYE;
  }
  menu.visible = false;
  hud.visible = true;
  game.start(headY);
}

// --------------------------------------------------------- режим «на экране»

const desk = { x: 0, y: EYE };
const keys = new Set();
const crosshair = $('crosshair');

function setPointer(e) {
  mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  crosshair.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
}
canvas.addEventListener('pointermove', setPointer);
canvas.addEventListener('pointerdown', (e) => {
  if (state.mode !== 'desktop' || state.paused) return;
  e.preventDefault();
  setPointer(e);
  sfx.unlock();
  fire();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

const GAME_KEYS = ['KeyA', 'KeyD', 'KeyS', 'KeyW', 'ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Space', 'ShiftLeft', 'ControlLeft', 'KeyC'];
window.addEventListener('keydown', (e) => {
  if (state.mode !== 'desktop') return;
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (!state.paused) pause();
    return;
  }
  if (GAME_KEYS.includes(e.code)) {
    keys.add(e.code);
    if (!state.paused) e.preventDefault();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  keys.clear();
  if (state.mode === 'desktop' && !state.paused && game.playing) pause();
});

// кнопки уклонения для тач-экранов
document.querySelectorAll('#touch-controls button').forEach((b) => {
  const code = b.dataset.key;
  const on = (e) => { e.preventDefault(); keys.add(code); };
  const off = () => keys.delete(code);
  b.addEventListener('pointerdown', on);
  b.addEventListener('pointerup', off);
  b.addEventListener('pointercancel', off);
  b.addEventListener('pointerleave', off);
});

function updateDesktop(dt) {
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  const duck = ['KeyS', 'ArrowDown', 'Space', 'ShiftLeft', 'ControlLeft', 'KeyC'].some((k) => keys.has(k));
  // отпустил клавишу — возвращаемся в центр, как будто шагнул обратно
  const tx = (right ? 1 : 0) - (left ? 1 : 0);
  desk.x += clamp(tx * 1.1 - desk.x, -dt * 5, dt * 5);
  desk.y += clamp((duck ? 0.9 : EYE) - desk.y, -dt * 4.5, dt * 4.5);
  camera.position.set(desk.x, desk.y, 0);
  camera.rotation.set(mouse.y * 0.05, -mouse.x * 0.07, 0);
}

// --------------------------------------------------------------- оверлей

function onOverlay(show) {
  const playingOnScreen = state.mode === 'desktop' && !show;
  crosshair.hidden = !playingOnScreen;
  canvas.classList.toggle('playing', playingOnScreen);
  $('touch-controls').hidden = !(playingOnScreen && window.matchMedia('(pointer: coarse)').matches);
}

function pause() {
  $('btn-desktop').textContent = game.playing ? 'Continue' : 'Play on screen';
  app.pause();
}

function playDesktop() {
  const resume = state.mode === 'desktop' && game.playing;
  gunToDesktop();
  gun.object.visible = true;
  app.playDesktop();
  if (!resume) startGame();
}

let recenterAt = 0;

function onVrStart() {
  game.stop();
  handChosen = false;
  hud.visible = false;
  menu.showTitle(state.best);
  gun.object.visible = true;
  gun.object.removeFromParent(); // вернётся в руку по событию connected
  gunCtrl = null;
  const ready = controllers.find((c) => c.userData.connected);
  if (ready) gunToController(ready);
  recenterAt = app.now + 0.7; // к этому моменту шлем уже отдал первую позу
}

function onVrEnd() {
  game.stop();
  hud.visible = false;
  menu.visible = false;
  gunToDesktop();
  gun.object.visible = false;
  $('btn-desktop').textContent = 'Play on screen';
}

// карточки сеттингов
const cards = $('env-cards');
for (const e of ENVS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'env-card';
  b.dataset.env = e.id;
  b.innerHTML = `<span class="thumb"></span><span class="name"></span><span class="desc"></span>`;
  b.querySelector('.thumb').style.background = e.thumb;
  b.querySelector('.name').textContent = e.name;
  b.querySelector('.desc').textContent = e.desc;
  b.addEventListener('click', () => setEnv(e.id));
  cards.appendChild(b);
}

$('best').textContent = state.best;

// ------------------------------------------------------------------ цикл

const head = new THREE.Vector3();

// Движок зовёт каждый кадр и сам рисует сцену после.
function onFrame(dt, now) {
  if (state.mode === 'vr') {
    if (recenterAt && now > recenterAt) {
      recenterAt = 0;
      if (!game.playing) app.recenter();
    }
  } else if (state.mode === 'desktop') {
    if (!state.paused) updateDesktop(dt);
  } else {
    // заставка: камера медленно осматривает сцену за оверлеем
    camera.position.set(0, EYE, 0);
    camera.rotation.set(0, Math.sin(now * 0.12) * 0.22, 0);
  }

  env?.update(dt, now);
  if (state.paused) return;

  // прицел: подсветка кнопок меню, лазер, наведение пистолета
  if (state.mode !== 'none' && updateAim()) {
    let dist = 40;
    if (menu.visible) {
      const hit = menu.raycast(aim.origin, aim.dir);
      menu.setHover(hit ? hit.id : null);
      if (hit) dist = hit.dist;
    } else {
      dist = Math.min(dist, game.probe(aim.origin, aim.dir));
    }
    if (state.mode === 'vr') {
      gun.setLaser(true, dist);
    } else {
      deskHolder.lookAt(_v.copy(aim.dir).multiplyScalar(30).add(aim.origin));
    }
  }

  camera.getWorldPosition(head);
  if (state.mode === 'desktop') head.set(desk.x, desk.y, 0);
  game.update(dt, head);
  gun.update(dt);
  fx.update(dt);
  spot.material.opacity = 0.45 + Math.sin(now * 3) * 0.15;
}

// ------------------------------------------------------------------ старт

gunToDesktop();
gun.object.visible = false;
setEnv(state.envId);
app.showOverlay(true);

if (new URLSearchParams(location.search).has('debug')) {
  window.vrShoot = { THREE, app, scene, camera, rig, renderer, game, state, setEnv, menu, hud, fx, gun, desk, mouse, fire, CFG };
}
