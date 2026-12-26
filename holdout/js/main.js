import { createApp, makeStore } from '../../engine/js/app.js';
import { Keys, PointerLook } from '../../engine/js/input.js';
import { Game } from './game.js';
import { Sfx } from './audio.js';
import { Hud } from './hud.js';

// Запуск Holdout: стартовый экран, вход в шлем или игра на экране, сохранение.
// Адрес: ?seed=N — другой город (у каждого зерна своё сохранение), ?debug — window.vrHoldout для проверок.

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const seed = (parseInt(params.get('seed'), 10) || 1) >>> 0;
const store = makeStore('holdout.');
const KEY = `save.${seed}`;

function loadSave() {
  try {
    const raw = store.get(KEY, 'null'), s = JSON.parse(raw);
    if (s && s.v === 3 && s.seed === seed) return s;
    // район перестроен (v 3): дома и квартиры прежних сохранений в нём другие. Старое не стирается, а откладывается.
    if (s && s.v === 2) store.set(`${KEY}.v2`, raw);
  } catch { /* битое сохранение — начинаем заново */ }
  return { v: 3, seed };
}

const CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyC', 'ShiftLeft', 'ShiftRight', 'KeyF', 'KeyE', 'Tab', 'KeyQ', 'KeyL', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'KeyG', 'KeyX', 'KeyR', 'KeyH', 'Digit6', 'Digit7', 'KeyB', 'KeyN', 'KeyT', 'AltLeft', 'AltRight'];
const sfx = new Sfx();
let game = null;

const app = createApp({
  canvas: $('scene'), overlay: $('overlay'), vrButton: $('btn-vr'), desktopButton: $('btn-desktop'), note: $('xr-note'),
  near: 0.04, far: 1500,
  hooks: {
    frame(dt) { if (game && app.state.mode !== 'none' && !app.state.paused) game.frame(dt); },
    gesture() { sfx.unlock(); },
    desktop() { app.playDesktop(); look.lock(); },
    vrStart() { sfx.unlock(); game?.enterVR(); },
    vrEnd() { game?.leaveVR(); game?.store(true); },
    overlay(show) { $('crosshair').hidden = show || app.state.mode !== 'desktop'; if (show) { game?.store(true); info(); } },
  },
});

// звук: браузер шлема может усыпить его при входе в сеанс — любой курок и хват будят снова (как во Frontier)
for (const c of app.controllers) for (const ev of ['selectstart', 'squeezestart']) c.addEventListener(ev, () => sfx.unlock());
window.addEventListener('keydown', () => { if (app.state.mode !== 'none') sfx.unlock(); });

const keys = new Keys(CODES, () => app.state.mode === 'desktop' && !app.state.paused);
const look = new PointerLook($('scene'));
look.onUnlock = () => { if (app.state.mode === 'desktop') app.pause(); };
keys.onPress = (code) => {
  if (!game) return;
  if (code === 'Space') game.jumpQ = true;
  else if (code === 'KeyF') game.interact();
  else if (code === 'KeyE' || code === 'Tab') game.toggleMenu();
  else if (code === 'KeyQ' || code === 'KeyL') game.toggleLamp();
  else if (code === 'Digit6') game.arms.selectTool('hammer');
  else if (code === 'Digit7') game.arms.selectTool('crowbar');
  else if (code.startsWith('Digit')) game.arms.select(+code.slice(5) - 1);
  else if (code === 'KeyG') game.arms.select(5);
  else if (code === 'KeyX') { if (game.home.project) game.home.cancel(); else { game.det = false; game.arms.select(-1); } }
  else if (code === 'KeyB') { if (game.save.lastBuild) game.home.start(game.save.lastBuild); else game.hud.toast('BUILD in the menu lists what can be made'); }
  else if (code === 'KeyT') { if (game.det) game.det = false; else game.quickDo('det'); }
  else if (code === 'KeyN') game.eat();
  else if (code === 'KeyR') game.mouse.reload = true;
  else if (code === 'KeyH') game.arms.useHeal();
};
$('scene').addEventListener('mousedown', () => sfx.unlock());
$('scene').addEventListener('mousedown', (e) => { if (e.button === 0 && look.locked && game && !app.state.paused) { game.mouse.down = true; game.mouse.held = true; } });
window.addEventListener('mouseup', (e) => { if (e.button === 0 && game) game.mouse.held = false; if (e.button === 2 && game) game.mouse.ads = false; });
// правая кнопка — к глазу, через мушку и целик (только огнестрел)
$('scene').addEventListener('mousedown', (e) => { if (e.button === 2 && look.locked && game && !app.state.paused) game.mouse.ads = true; });
$('scene').addEventListener('contextmenu', (e) => e.preventDefault());
// колесо мыши крутит длинный список открытого меню (рецепты, постройки)
window.addEventListener('wheel', (e) => { if (game && game.ui.open) game.ui.scrollBy(Math.sign(e.deltaY) * 2); }, { passive: true });

function info() {
  const el = $('save-info');
  if (!el || !game) return;
  const b = game.bag, seen = Object.keys(game.save.city.seen || {}).length;
  el.textContent = `City seed ${seed} · day ${game.needs.day} · ${game.home.s ? (game.home.safe ? 'shelter safe' : 'shelter not safe yet') : 'no shelter'} · health ${Math.ceil(game.hp)} · bag ${b.used()}/${b.size} · apartments visited ${seen} · machines destroyed ${(game.save.robots.dead || []).length}`;
}

$('btn-reset')?.addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (!b.classList.contains('danger')) { b.classList.add('danger'); b.textContent = 'Really start over?'; setTimeout(() => { b.classList.remove('danger'); b.textContent = 'Start over'; }, 4000); return; }
  store.del(KEY);
  location.reload();
});

async function start() {
  const hud = new Hud(app);
  const save = loadSave();
  if (params.has('debug') && !params.has('guide')) save.told = 1;      // проверкам первая страница руководства мешает
  game = new Game(app, { seed, save, sfx, hud, keys, look });
  game.onSave = (s) => { if (!store.set(KEY, JSON.stringify(s))) hud.toast('Could not save: browser storage is full'); };
  window.addEventListener('pagehide', () => game.store(true));
  if (params.has('debug')) window.vrHoldout = { app, game, get city() { return game.city; }, get body() { return game.body; }, get bag() { return game.bag; }, get robots() { return game.robots; }, get arms() { return game.arms; }, get home() { return game.home; }, get needs() { return game.needs; }, keys, look, sfx, store, KEY };
  await game.init();
  info();
  await app.warmup(game.mat.samples());
  window.holdoutReady = true;
}

start().catch((e) => { window.holdoutError?.(e, 'start'); console.error(e); });
