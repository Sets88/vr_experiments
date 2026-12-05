import * as THREE from 'three';
import { createApp, makeStore } from '../../engine/js/app.js';
import { Fx } from '../../engine/js/fx.js';
import { Keys } from '../../engine/js/input.js';
import { Locomotion } from '../../engine/js/locomotion.js';
import { panel, FONT } from '../../engine/js/ui3d.js';
import { disposeTree, clamp } from '../../engine/js/util.js';
import { RING, SLOTS } from './config.js';
import { Career, MAX_PROFILES } from './career.js';
import { TOURNAMENTS } from './tournaments.js';
import { buildVenue } from './venues.js';
import { Boxer } from './boxer.js';
import { Brain } from './brain.js';
import { Hands, Desk, GRIP_FIX, RAY_FIX } from './player.js';
import { Fight } from './fight.js';
import { FightHud, Banner, Screen } from './ui3d.js';
import { Hub } from './hub.js';
import { Sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const store = makeStore('vr-boxing-');

let showFps = query.has('fps') || store.get('fps', 'off') === 'on';
const sfx = new Sfx();
const career = new Career();

// ------------------------------------------------------------------ сцена

// Ринг стоит в начале координат. У экрана карьеры игрок стоит в (0, HUB_Z) лицом к -Z, экран — перед ним,
// ближайший соперник — справа от экрана. Бой начинается из углов: игрок на +Z, соперник на -Z.
const HUB_Z = 0.9, SCREEN_Z = -1.1, SPOT = [1.9, -1.7];
const HOME = ['gym', 1];   // площадка между турнирами

const canvas = $('scene');
const app = createApp({
  canvas,
  overlay: $('overlay'),
  vrButton: $('btn-vr'),
  desktopButton: $('btn-desktop'),
  note: $('xr-note'),
  fov: 70,
  near: 0.03,
  hooks: {
    gesture: () => sfx.unlock(),
    desktop: playDesktop,
    overlay: syncPage,
    vrStart: onVrStart,
    vrEnd: onVrEnd,
    frame: onFrame,
    stats: drawStats,
  },
});
const { scene, camera, state, controllers } = app;

const fx = new Fx(scene, camera);
const boxer = new Boxer(scene);
const brain = new Brain(boxer);
const hands = new Hands(scene);
const hud = new FightHud(scene);
const banner = new Banner(scene);
const screen = new Screen(scene);
const desk = new Desk(camera, hands);
const loco = new Locomotion(app, { speed: 1.3 });
const handCtrl = [null, null];   // контроллер левой и правой руки

let venue = null, venueKey = '';
let stage = 'hub';       // hub — экран карьеры, fight — бой
let frozen = false;      // бой стоит: открыта пауза
let cheerAt = 0;

const fight = new Fight({
  camera, fx, sfx, boxer, brain, hands, hud, banner,
  pulse: (i, strength, ms) => app.pulse(handCtrl[i], strength, ms),
  crowd(amount) {
    if (app.now < cheerAt) return;
    cheerAt = app.now + 0.5;
    venue?.cheer(amount);
    sfx.cheer(amount, { yard: 0.15, room: 0.25, hall: 0.55, club: 0.45, arena: 1 }[venue?.kind] ?? 0.3);
  },
});

const hub = new Hub(screen, career, {
  enter: (t) => { setVenue(t.venue, t.seed); showOpponent(); },
  leave: () => { setVenue(...HOME); boxer.visible = false; },
  fight: startFight,
  resume: closePause,
  forfeit: () => { frozen = false; boxer.visible = true; fight.forfeit(); },
  changed: syncCareer,
  sound: (name) => sfx[name]?.(),
});

function setVenue(id, seed) {
  const key = `${id}:${seed}`;
  if (key === venueKey) return;
  venueKey = key;
  if (venue) {
    scene.remove(venue.group);
    disposeTree(venue.group);
  }
  venue = buildVenue(id, seed);
  scene.add(venue.group);
  scene.fog = venue.fog || null;
  scene.background.set(venue.background);
  app.warmup();
  app.repace();   // другая площадка — другая нагрузка: частоту кадров шлема подобрать заново
}

// Соперник ближайшего боя стоит у экрана карьеры: на него можно посмотреть до гонга.
function showOpponent() {
  const opp = hub.opp;
  if (!opp) { boxer.visible = false; return; }
  boxer.setLook(opp.look);
  brain.setFighter(opp);
  boxer.place(SPOT[0], SPOT[1], Math.atan2(-SPOT[0], HUB_Z - SPOT[1]));
  brain.hold(SPOT[0], SPOT[1], true);
  boxer.visible = true;
}

// ------------------------------------------------------------------ карьера и бой

function openHub() {
  stage = 'hub';
  frozen = false;
  fight.stop();
  if (state.mode === 'vr') app.placeHead(0, HUB_Z, 0);
  else desk.reset(0.3, 1.56, HUB_Z - 0.3);   // на экране монитора — ближе к экрану карьеры и так, чтобы справа был виден соперник
  placeScreen();
  screen.visible = true;
  hands.reset();
  syncPage();
}

function placeScreen() {
  screen.mesh.rotation.set(0, 0, 0);
  screen.place(0, 1.55, SCREEN_Z, 1);
}

function startFight() {
  const t = career.tournament(), opp = hub.opp;
  if (!t || !opp) return;
  screen.visible = false;
  stage = 'fight';
  frozen = false;
  fx.clearPopups();
  if (state.mode === 'vr') app.placeHead(0, RING.corner, 0);
  else desk.reset(0, 1.62, RING.corner);
  boxer.clearMarks();
  // соперник — по росту игрока: сидя или с невысоким ростом драться с двухметровым неудобно
  boxer.fit(state.mode === 'vr' ? clamp(camera.position.y / 1.62, 0.7, 1.15) : 1);
  fight.start({ opp, my: career.stats(), rounds: t.rounds, roundTime: t.roundTime, desktop: state.mode === 'desktop', onOver });
  syncPage();
}

function onOver(result) {
  const report = career.finishBout(result);
  if (brain.mode !== 'down') brain.hold(SPOT[0], SPOT[1], !result.win ? false : true);
  openHub();
  hub.showResult(result, report);
  if (report.win) sfx.cash();
  syncCareer();
}

function openPause() {
  if (stage !== 'fight' || !fight.active || frozen) return;
  frozen = true;
  // экран паузы — перед игроком, где бы он ни стоял
  const yaw = app.headYaw();
  screen.mesh.rotation.set(0, yaw, 0);
  screen.place(head.x - Math.sin(yaw) * 1.5, head.y - 0.05, head.z - Math.cos(yaw) * 1.5, 0.62);
  hub.showPause();
  screen.visible = true;
  boxer.visible = false;   // соперник стоит вплотную и заслонил бы экран
  hud.visible = false;
  sfx.click();
  syncPage();
}

function closePause() {
  if (!frozen) return;
  frozen = false;
  screen.visible = false;
  boxer.visible = true;
  hud.visible = true;
  hands.reset();
  syncPage();
}

// ------------------------------------------------------------------ шлем

const head = new THREE.Vector3();
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _v = new THREE.Vector3();

// Луч-указка и точка там, где он упирается в экран карьеры. Луч непрозрачный и толстый, точка рисуется
// поверх всего: тонкий светящийся луч на светлой площадке (двор, спортзал) терялся.
const lasers = controllers.map((c) => {
  const geo = new THREE.BoxGeometry(0.008, 0.008, 1).translate(0, 0, -0.5);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x7fe6ff, toneMapped: false, fog: false }));
  m.visible = false;
  m.renderOrder = 40;
  c.add(m);
  return m;
});
const dots = controllers.map(() => {
  const mat = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false, fog: false, depthTest: false, depthWrite: false, transparent: true });
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.03, 24), mat(0x06121c));
  const core = new THREE.Mesh(new THREE.CircleGeometry(0.02, 24), mat(0xffffff));
  dot.renderOrder = 60;
  core.renderOrder = 61;
  dot.add(core);
  dot.visible = false;
  scene.add(dot);
  return dot;
});

function rayOf(c) {
  c.getWorldPosition(_o);
  c.getWorldQuaternion(_q);
  _d.set(0, 0, -1).applyQuaternion(_q).normalize();
}

for (const c of controllers) {
  c.addEventListener('selectstart', () => {
    sfx.unlock();
    if (!screen.visible) return;
    rayOf(c);
    const hit = screen.raycast(_o, _d);
    if (hit?.id) hub.click(hit.id);
  });
}

// Перчатки надеты на контроллеры: поза рукояти, а если её нет — поза луча.
function readHands() {
  const seen = [false, false];
  for (const c of controllers) {
    if (!c.userData.connected) continue;
    const src = c.userData.source, h = src?.handedness;
    let i = h === 'left' ? 0 : h === 'right' ? 1 : seen[1] ? 0 : 1;
    if (seen[i]) i = 1 - i;
    seen[i] = true;
    handCtrl[i] = c;
    const grip = src?.gripSpace ? app.grips[c.userData.index] : null, obj = grip || c, g = hands.g[i];
    obj.getWorldPosition(g.target);
    obj.getWorldQuaternion(_q);
    g.quat.copy(_q).multiply(grip ? GRIP_FIX : RAY_FIX);
    g.target.addScaledVector(_v.set(0, 1, 0).applyQuaternion(g.quat), 0.025);   // кулак чуть впереди ладони
  }
  for (let i = 0; i < 2; i++) {
    const g = hands.g[i];
    g.mesh.visible = seen[i];
    if (seen[i]) continue;
    handCtrl[i] = null;
    g.target.set(0, -5, 0);   // руки нет — и защищать ей нечем
    g.valid = false;
  }
}

// Кнопки A / B / X / Y — пауза посреди боя.
function pollButtons() {
  for (const c of controllers) {
    const b = c.userData.source?.gamepad?.buttons;
    const down = !!(b && (b[4]?.pressed || b[5]?.pressed));
    if (down && !c.userData.menuBtn) {
      if (frozen) closePause(); else openPause();
    }
    c.userData.menuBtn = down;
  }
}

// Стиком из ринга не выйти.
function keepInRing() {
  app.headPos(_v);
  const lim = RING.half - 0.3;
  const dx = clamp(_v.x, -lim, lim) - _v.x, dz = clamp(_v.z, -lim, lim) - _v.z;
  if (dx || dz) {
    app.rig.position.x += dx;
    app.rig.position.z += dz;
    app.rig.updateMatrixWorld(true);
  }
}

let recenterAt = 0;

function onVrStart() {
  hands.visible = true;
  hands.reset();
  if (stage === 'fight') { fight.stop(); stage = 'hub'; }
  hub.home();
  showOpponent();
  openHub();
  recenterAt = app.now + 0.7;   // к этому моменту шлем уже отдал первую позу
}

function onVrEnd() {
  if (stage === 'fight') fight.stop();
  stage = 'hub';
  frozen = false;
  screen.visible = false;
  hands.visible = false;
  for (const l of lasers) l.visible = false;
  for (const d of dots) d.visible = false;
  $('btn-desktop').textContent = 'Play on screen';
  syncPage();
}

// ------------------------------------------------------------------ экран

const hudEl = $('hud');
const mouse = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const keys = new Keys(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'], () => state.mode === 'desktop' && !state.paused);

function setPointer(e) {
  mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
}

// Куда целит курсор: точка на плоскости, что проходит через голову соперника поперёк взгляда.
function aimPoint(out) {
  raycaster.setFromCamera(mouse, camera);
  const o = raycaster.ray.origin, d = raycaster.ray.direction;
  camera.getWorldDirection(_v);
  const hc = boxer.col.head.c;
  const t = clamp(((hc.x - o.x) * _v.x + (hc.y - o.y) * _v.y + (hc.z - o.z) * _v.z) / Math.max(0.2, d.dot(_v)), 0.3, 3);
  return out.copy(o).addScaledVector(d, t + 0.12);
}

canvas.addEventListener('pointermove', setPointer);
canvas.addEventListener('pointerdown', (e) => {
  if (state.mode !== 'desktop' || state.paused) return;
  e.preventDefault();
  setPointer(e);
  sfx.unlock();
  if (screen.visible) {
    camera.updateMatrixWorld();
    raycaster.setFromCamera(mouse, camera);
    const hit = screen.raycast(raycaster.ray.origin, raycaster.ray.direction);
    if (hit?.id) hub.click(hit.id);
  } else if (stage === 'fight' && !frozen && (e.button === 0 || e.button === 2)) {
    desk.hit(e.button === 0 ? 0 : 1, aimPoint(_o));
  }
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  if (state.mode !== 'desktop' || state.paused) return;
  if (e.code !== 'Escape' && e.code !== 'KeyP') return;
  if (stage !== 'fight' || !fight.active) pause();
  else if (frozen) closePause();
  else openPause();
});
window.addEventListener('blur', () => {
  if (state.mode === 'desktop' && !state.paused) openPause();
});

function pause() {
  $('btn-desktop').textContent = 'Continue';
  app.pause();
}

function playDesktop() {
  const resume = state.mode === 'desktop';
  hands.visible = true;
  app.playDesktop();
  if (resume) { syncPage(); return; }
  hub.home();
  showOpponent();
  openHub();
}

// Подсказки поверх экрана монитора.
function syncPage() {
  const playing = state.mode === 'desktop' && !state.paused;
  canvas.classList.toggle('aim', playing && stage === 'fight' && !frozen);
  hudEl.hidden = !playing;
  if (!playing) return;
  hudEl.textContent = stage === 'fight' && !frozen
    ? 'Left / right mouse button — punch where you aim  ·  W — guard the head  ·  S — guard the body  ·  A / D — slip  ·  Esc — pause'
    : frozen ? 'Esc — back to the bout' : 'Click the buttons on the big screen  ·  Esc — start page';
}

// ------------------------------------------------------------------ стартовая страница

function syncCareer() {
  hands.setColor(career.stats().gloveColor);
  syncProfiles();
  const s = career.s, won = Object.keys(s.won).length;
  const gear = SLOTS.filter((k) => s.gear[k.id].lvl > 0).length;
  const cells = [
    ['Money', `$${s.money.toLocaleString('en-US')}`],
    ['Record', `${s.wins} W (${s.kos} KO) · ${s.losses} L`],
    ['Tournaments won', `${won} of ${TOURNAMENTS.length}`],
    ['Gear', gear ? `${gear} of ${SLOTS.length} items` : 'nothing yet'],
  ];
  $('career').replaceChildren(...cells.map(([k, v]) => {
    const d = document.createElement('div');
    d.append(Object.assign(document.createElement('span'), { textContent: k }), Object.assign(document.createElement('b'), { textContent: v }));
    return d;
  }));
}

const fpsToggle = $('fps-toggle');
fpsToggle.checked = showFps;
fpsToggle.addEventListener('change', () => {
  showFps = fpsToggle.checked;
  store.set('fps', showFps ? 'on' : 'off');
  if (!showFps) info.mesh.visible = false;
});

// Карьера сменилась целиком (другой боксёр, сброс): площадка, соперник и экран карьеры — под неё.
function applyCareer() {
  if (stage === 'fight') fight.stop();
  stage = 'hub';
  frozen = false;
  const t = career.active && career.tournament();
  if (t) setVenue(t.venue, t.seed); else setVenue(...HOME);
  hub.home();
  showOpponent();
  if (state.mode === 'desktop') openHub();   // игра на экране стоит на паузе под стартовой страницей
  syncCareer();
}

// Боксёры: у каждого своя карьера. Выбор — нажатием на карточку; имя нового уже подставлено, так что
// в шлеме, где набирать нечем, хватает одной кнопки.
const profilesEl = $('profiles'), nameEl = $('profile-name'), createBtn = $('btn-create');

function syncProfiles() {
  profilesEl.replaceChildren(...career.profiles().map((p) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: p.current ? 'on' : '' });
    b.setAttribute('aria-pressed', String(p.current));
    b.append(
      Object.assign(document.createElement('b'), { textContent: p.name }),
      Object.assign(document.createElement('span'), { textContent: `$${p.money.toLocaleString('en-US')} · ${p.wins} W · ${p.losses} L` }),
    );
    b.addEventListener('click', () => { if (career.select(p.id)) { disarm(); applyCareer(); } });
    return b;
  }));
  createBtn.disabled = !career.canCreate;
  createBtn.textContent = career.canCreate ? 'New boxer' : `${MAX_PROFILES} boxers is the limit`;
}

nameEl.value = career.freeName();
$('btn-name').addEventListener('click', () => { nameEl.value = career.freeName(); });
createBtn.addEventListener('click', () => {
  if (!career.create(nameEl.value)) return;
  nameEl.value = career.freeName();
  disarm();
  applyCareer();
});
nameEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') createBtn.click(); });

// Сброс карьеры и удаление боксёра — со второго нажатия.
const DANGER = [
  { btn: $('btn-reset'), label: 'Start the career over', ask: 'Press again to erase the career', run: () => career.reset() },
  { btn: $('btn-delete'), label: 'Delete this boxer', ask: 'Press again to delete this boxer', run: () => career.remove() },
];
function disarm() {
  for (const d of DANGER) { d.armed = 0; d.btn.textContent = d.label; }
}
for (const d of DANGER) {
  d.btn.addEventListener('click', () => {
    const go = performance.now() < d.armed;
    disarm();
    if (go) { d.run(); applyCareer(); return; }
    d.armed = performance.now() + 4000;
    d.btn.textContent = d.ask;
    setTimeout(() => { if (d.armed && performance.now() >= d.armed) disarm(); }, 4100);
  });
}

// Замер темпа кадров: строка над дальними канатами.
const info = panel(1.9, 0.115, 1024, 62, { mips: false });
info.mesh.position.set(0, 3, -RING.half);
info.mesh.visible = false;
scene.add(info.mesh);

function drawStats(s) {
  info.mesh.visible = showFps && state.mode !== 'none';
  if (!info.mesh.visible) return;
  const { ctx, canvas: cv, tex } = info;
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = 'rgba(8,12,24,0.9)';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = s.skipped > 0.04 ? '#ff8a8a' : '#7dffb0';
  ctx.font = `600 34px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const text = `${s.fps.toFixed(0)} fps · ${s.frameMs.toFixed(1)} ms · cpu ${s.cpuMs.toFixed(1)} ms · ${s.calls} calls · ${Math.round(s.triangles / 1000)}k tris`;
  ctx.fillText(s.target ? `${text} · ${Math.round(s.target)} Hz · skip ${(s.skipped * 100).toFixed(0)}%` : text, cv.width / 2, cv.height / 2 + 2, cv.width - 30);
  tex.needsUpdate = true;
}

// ------------------------------------------------------------------ цикл

const input = { head, yaw: 0, turn: 0, guard: 'none' };
const hubLook = new THREE.Vector3(0.3, 1.52, SCREEN_Z);

function onFrame(dt, now) {
  venue?.update(dt, now);
  if (state.mode === 'none') {
    // заставка: камера медленно ходит вокруг ринга за оверлеем
    const a = now * 0.08;
    camera.position.set(Math.sin(a) * 5.4, 2.5, Math.cos(a) * 5.4);
    camera.lookAt(0, 1, 0);
    if (boxer.visible) {
      input.head.set(0, 1.6, HUB_Z);
      fight.idle(dt, input);
    }
    return;
  }
  if (state.paused) return;
  const playing = stage === 'fight' && !frozen;
  sfx.ambient(venue?.kind, dt, playing && fight.phase === 'round' && fight.me.hp < fight.my.hp * 0.25);

  if (state.mode === 'vr') {
    pollButtons();
    if (recenterAt && now > recenterAt) {
      recenterAt = 0;
      if (stage === 'hub') app.placeHead(0, HUB_Z, 0);
    }
    if (playing && loco.update(dt)) keepInRing();
    readHands();
    // центр головы — чуть позади глаз
    camera.getWorldQuaternion(_q);
    app.headPos(head).addScaledVector(_v.set(0, 0, 1).applyQuaternion(_q), 0.07);

    let hover = null;
    controllers.forEach((c, i) => {
      const on = screen.visible && c.userData.connected;
      lasers[i].visible = on;
      dots[i].visible = false;
      if (!on) return;
      rayOf(c);
      const hit = screen.raycast(_o, _d);
      lasers[i].scale.z = hit ? hit.dist : 4;
      if (hit) {
        // точка лежит на экране; над кнопкой она жёлтая
        dots[i].position.copy(_o).addScaledVector(_d, hit.dist - 0.004);
        dots[i].quaternion.copy(screen.mesh.quaternion);
        dots[i].children[0].material.color.setHex(hit.id ? 0xffe14d : 0xffffff);
        dots[i].visible = true;
      }
      if (hit?.id && !hover) hover = hit.id;
    });
    if (screen.visible) screen.setHover(hover);
  } else {
    if (playing) {
      desk.guard = keys.any('KeyW', 'ArrowUp', 'Space') ? 'high' : keys.any('KeyS', 'ArrowDown') ? 'low' : 'none';
      desk.slip = (keys.any('KeyD', 'ArrowRight') ? 1 : 0) - (keys.any('KeyA', 'ArrowLeft') ? 1 : 0);
      _v.copy(boxer.col.head.c);
      if (boxer.fall > 0.3) _v.y = 1.3;
      desk.update(dt, _v);
    } else {
      desk.guard = 'none';
      desk.slip = 0;
      desk.update(dt, frozen ? null : hubLook);
    }
    head.copy(camera.position);
    if (screen.visible) {
      raycaster.setFromCamera(mouse, camera);
      const hit = screen.raycast(raycaster.ray.origin, raycaster.ray.direction);
      screen.setHover(hit ? hit.id : null);
    }
  }

  input.yaw = app.headYaw();
  input.turn = app.rig.rotation.y;   // поворот стиком: вместе с игроком поворачиваются и отставшие перчатки
  input.guard = desk.guard;
  if (playing) fight.update(dt, input); else fight.idle(dt, input);
  fx.update(dt);
}

// ------------------------------------------------------------------ старт

hands.visible = false;
if (career.active) {
  const t = career.tournament();
  setVenue(t.venue, t.seed);
} else setVenue(...HOME);
hub.home();
showOpponent();
screen.visible = false;
syncCareer();
app.showOverlay(true);

if (query.has('debug')) {
  window.vrBoxing = {
    THREE, app, scene, camera, state, career, hub, screen, fight, boxer, brain, hands, desk, fx, sfx, input,
    venue: () => venue, setVenue, startFight, openHub, openPause, closePause,
    stage: () => stage,
    vr: { start: onVrStart, end: onVrEnd },   // для проверки ветки шлема без шлема
  };
}
