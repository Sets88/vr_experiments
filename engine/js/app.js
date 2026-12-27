import * as THREE from 'three';
import { createXrMask } from './xrmask.js';
import { readXrOptions, startSession, createXrDiag } from './xrdiag.js';
import { createXrAa } from './xraa.js';
import { createXrTrim } from './xrtrim.js';
import { uploadEarly } from './util.js';

// Каркас WebXR-игры: рендерер, сцена, «тело» игрока (rig) с камерой, два контроллера,
// вход в шлем / игра на экране / пауза, стартовый оверлей и главный цикл.
// Игра передаёт hooks и получает объект app; вся игровая логика остаётся в игре.
//
// hooks (все необязательные):
//   frame(dt, now)   — каждый кадр перед отрисовкой (и на паузе тоже — см. app.state.paused)
//   vrStart(session) — сессия шлема началась (mode уже 'vr')
//   vrEnd()          — сессия закончилась (rig и камера уже сброшены, mode 'none')
//   desktop()        — нажата кнопка «играть на экране»
//   gesture()        — любой клик по кнопкам оверлея (разблокировать звук)
//   overlay(show)    — оверлей показан / спрятан
//   resize()
//   stats(stats)     — дважды в секунду: свежий замер темпа кадров (он же лежит в app.stats)
//
// app.controllers — лучи-указки контроллеров, app.grips — они же в «пространстве рукояти» (для предметов в руке).
// После сборки сцены стоит вызвать app.warmup() — см. ниже.
// Для сетевой игры есть app.keepAlive(true): игра шагает и тогда, когда браузер кадры не зовёт.
//
// Время кадра — это момент, когда кадр покажут (в шлеме — XRFrame.predictedDisplayTime), а не момент,
// когда до него дошёл скрипт: тот гуляет на несколько миллисекунд, и быстрые предметы от этого дёргаются.
// app.stats — замер темпа: fps, frameMs (между кадрами), cpuMs (скрипт игры и отрисовка, без видеокарты),
// calls и triangles (в шлеме — на оба глаза), target (частота шлема, Гц), skipped (доля пропущенных кадров, 0..1).
// Если игра не успевает за частотой шлема и пропускает кадры, движок сам спускается на частоту пониже
// (не ниже minXrRate): ровные 90 лучше 120 с пропусками. app.repace() — начать подбор заново (сцена стала легче).
// Шлем, который свою частоту не сообщает (session.frameRate нет), получает target по замеру — см. guessRate.
//
// Сглаживание в шлеме по умолчанию выключено, уровень (нет / 2× / 4×) игрок выбирает на стартовом экране —
// см. xraa.js; на экране оно есть всегда. Без расширения WEBGL_multisampled_render_to_texture three рисует
// в свои буферы с сэмплами и каждый кадр копирует их в текстуру шлема. Замер на автономном шлеме
// (Adreno 750, Chrome 158, 3456×1728, 120 Гц): с 4 сэмплами 110 кадров в секунду, 8 % пропусков и провалы
// до 53–67; с 2 сэмплами 118.7, 1 % пропусков, но провалы до 55 остаются; без сглаживания ровные 119.8 и 0.2 %.
//
// app.xrDiag — диагностика пути отрисовки в шлем (включается параметром адреса xrdiag, см. xrdiag.js):
// блок на стартовом экране с фактами о слое и буферах и таблицей замеров; в шлеме та же сводка одной
// строкой лежит в app.stats.note.

export function makeStore(prefix) {
  return {
    get(k, d) { try { return localStorage.getItem(prefix + k) ?? d; } catch { return d; } },
    // false — запись не прошла: хранилище переполнено или закрыто (приватный режим)
    set(k, v) { try { localStorage.setItem(prefix + k, v); return true; } catch { return false; } },
    // Предел localStorage в Chromium: столько знаков (ключи и значения вместе) на весь сайт, на все игры разом.
    // Проверено заполнением: 5 242 879 знаков входит, на один больше — нет.
    limit: 5242880,
    // Сколько знаков занято на сайте сейчас. Читает всё хранилище целиком — не для каждого кадра. skip — свой
    // ключ, значение которого не считать (и не читать: большое сохранение, длина которого и так известна).
    used(skip = null) {
      try {
        let n = 0;
        for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i); n += key.length + (key === prefix + skip ? 0 : localStorage.getItem(key)?.length || 0); }
        return n;
      } catch { return 0; }
    },
    del(k) { try { localStorage.removeItem(prefix + k); } catch { /* приватный режим */ } },
  };
}

const UP = new THREE.Vector3(0, 1, 0);

// Сообщения под кнопками входа (по-английски, как и все надписи в играх). Свои можно передать через опцию texts.
const TEXTS = {
  vrFailed: (msg) => `Could not start VR: ${msg}`,
  vrReady: 'Headset found. Put it on and press “Enter VR”.',
  vrMissing: 'No VR headset detected — you can play on screen. For a headset, open this page in its browser.',
  xrUnavailable: 'WebXR is unavailable — you can play on screen.',
  xrUnsupported: 'This browser does not support WebXR — you can play on screen.',
  xrInsecure: 'WebXR only works over HTTPS or on localhost — you can play on screen.',
};

export function createApp({
  canvas, overlay, vrButton, desktopButton, note,
  fov = 70, eye = 1.6, near = 0.08, far = 2200, minXrRate = 72, hooks = {}, texts = {},
}) {
  const T = { ...TEXTS, ...texts };
  const xrOpt = readXrOptions();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;
  if (xrOpt.fov !== null) renderer.xr.setFoveation(xrOpt.fov);
  const xrTrim = createXrTrim({ renderer, on: xrOpt.trim });
  const xrAa = createXrAa({ renderer, before: vrButton?.closest('section') || note });

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const xrMask = createXrMask({ scene, on: xrOpt.mask, remark: (text) => xrDiag.remark(text) });

  // rig — «тело» игрока. В VR камера и контроллеры двигаются внутри него (поза в комнате),
  // а сам rig игра двигает и поворачивает по миру.
  const rig = new THREE.Group();
  scene.add(rig);
  const camera = new THREE.PerspectiveCamera(fov, window.innerWidth / window.innerHeight, near, far);
  camera.position.set(0, eye, 0);
  rig.add(camera);

  const state = {
    mode: 'none',   // none — заставка, desktop — игра на экране, vr — в шлеме
    paused: false,
  };

  // userData: connected, source (XRInputSource), index. События selectstart / squeezestart и т.п.
  // игра вешает сама — это обычные контроллеры three.js.
  const controllers = [0, 1].map((i) => {
    const c = renderer.xr.getController(i);
    c.userData = { connected: false, source: null, index: i };
    rig.add(c);
    c.addEventListener('connected', (e) => {
      c.userData.connected = true;
      c.userData.source = e.data;
    });
    c.addEventListener('disconnected', () => {
      c.userData.connected = false;
      c.userData.source = null;
    });
    return c;
  });

  // grips[i] — тот же контроллер, но в «пространстве рукояти» (grip space): поза предмета, зажатого в кулаке.
  // Нужен играм, где в руке не указка, а вещь (ракетка): луч контроллера наклонён относительно кисти.
  const grips = [0, 1].map((i) => {
    const g = renderer.xr.getControllerGrip(i);
    rig.add(g);
    return g;
  });

  const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

  const stats = { fps: 0, frameMs: 0, cpuMs: 0, calls: 0, triangles: 0, target: 0, skipped: 0, note: '' };
  const xrDiag = createXrDiag({ renderer, opt: xrOpt, stats, mount: note || overlay?.lastElementChild });
  const blank = new THREE.Scene();   // вариант xrempty: в шлеме рисуется только фон
  blank.background = new THREE.Color(0x10243c);

  const app = {
    renderer, scene, rig, camera, controllers, grips, state, hooks, eye, fov, stats, xrDiag, xrAa, xrMask,
    now: 0,

    showOverlay(show) {
      overlay?.classList.toggle('hidden', !show);
      hooks.overlay?.(show);
    },

    // Переход в режим «на экране» (или снятие с паузы).
    playDesktop() {
      state.mode = 'desktop';
      state.paused = false;
      app.showOverlay(false);
    },

    pause() {
      state.paused = true;
      app.showOverlay(true);
    },

    async enterVR() {
      let session = null;
      try {
        session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
        xrMask.attach(session);
        await startSession(renderer, session, xrOpt, xrDiag, xrAa.samples > 0);
      } catch (err) {
        session?.end().catch(() => {});   // сессия открылась, а слой не создался — не оставлять её висеть
        xrMask.end();
        if (note) note.textContent = T.vrFailed(err.message);
      }
    },

    // Заранее компилирует шейдеры всего, что есть в сцене, включая спрятанное (пулы, вспышки, меню),
    // и объектов extras — образцов того, что появится позже (их в сцену добавлять не нужно).
    // Иначе шейдер собирается в тот кадр, когда материал впервые попал в поле зрения, и кадр
    // замирает на десятки миллисекунд. Звать, когда свет и туман сцены уже настроены.
    async warmup(extras = []) {
      await renderer.compileAsync(scene, camera);
      if (!extras.length) return;
      const group = new THREE.Group();
      group.add(...extras);
      await renderer.compileAsync(group, camera, scene);
    },

    // Контроллер по руке: 'left' | 'right'.
    hand(handedness) {
      return controllers.find((c) => c.userData.connected && c.userData.source?.handedness === handedness) || null;
    },

    // Живой gamepad контроллера: из текущей сессии, а не тот, что пришёл с событием connected, — он мог устареть.
    gamepad(ctrl) {
      const src = ctrl?.userData.source;
      if (!src) return null;
      for (const q of renderer.xr.getSession?.()?.inputSources || []) if (q.gamepad && q.handedness === src.handedness) return q.gamepad;
      return src.gamepad || null;
    },

    // Вибрация. Браузеры шлемов умеют её по-разному, а неудачу часто не показывают, поэтому команда уходит всеми
    // способами, какие есть: way — 'pulse' (hapticActuators), 'effect' (vibrationActuator) или оба сразу.
    // Возвращает обещание списка ответов — для экрана проверки.
    pulse(ctrl, strength, ms, way = '') {
      const gp = app.gamepad(ctrl), out = [];
      const run = (name, f) => {
        let r;
        try { r = Promise.resolve(f()); } catch (err) { r = Promise.reject(err); }
        out.push(r.then((v) => `${name}: ${v}`, (err) => `${name}: ${err?.message || err}`));
      };
      if (way !== 'effect') for (const a of gp?.hapticActuators || []) if (a?.pulse) run('pulse', () => a.pulse(strength, ms));
      const v = gp?.vibrationActuator;
      if (way !== 'pulse' && v?.playEffect) run('effect', () => v.playEffect('dual-rumble', { startDelay: 0, duration: ms, strongMagnitude: strength, weakMagnitude: strength }));
      return Promise.all(out);
    },

    // Мировая позиция головы.
    headPos(target) {
      rig.updateMatrixWorld();
      return target.copy(camera.position).applyMatrix4(rig.matrixWorld);
    },

    // Курс взгляда в мире: 0 — вдоль -Z, положительный — поворот влево (как rotation.y).
    headYaw() {
      const f = _v.set(0, 0, -1).applyQuaternion(camera.quaternion);
      return Math.atan2(-f.x, -f.z) + rig.rotation.y;
    },

    // Ставит rig так, чтобы голова оказалась над (x, z) и смотрела по курсу yaw,
    // где бы человек ни стоял в комнате. camera.position / quaternion — поза головы внутри rig.
    placeHead(x = 0, z = 0, yaw = 0) {
      const f = _v.set(0, 0, -1).applyQuaternion(camera.quaternion);
      if (Math.hypot(f.x, f.z) > 0.25) rig.rotation.set(0, yaw - Math.atan2(-f.x, -f.z), 0);
      const p = _v2.set(camera.position.x, 0, camera.position.z).applyAxisAngle(UP, rig.rotation.y);
      rig.position.set(x - p.x, 0, z - p.z);
      rig.updateMatrixWorld(true);
    },

    recenter() { app.placeHead(0, 0, 0); },

    // Поворот тела вокруг головы (snap turn): голова остаётся на месте.
    turn(angle) {
      const before = _v.set(camera.position.x, 0, camera.position.z).applyAxisAngle(UP, rig.rotation.y);
      rig.rotation.y += angle;
      const after = _v2.set(camera.position.x, 0, camera.position.z).applyAxisAngle(UP, rig.rotation.y);
      rig.position.x += before.x - after.x;
      rig.position.z += before.z - after.z;
      rig.updateMatrixWorld(true);
    },

    resetView() {
      rig.position.set(0, 0, 0);
      rig.rotation.set(0, 0, 0);
      camera.position.set(0, eye, 0);
      camera.quaternion.identity();
      camera.fov = fov;
      onResize();
    },
  };

  function onResize() {
    if (renderer.xr.isPresenting) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    hooks.resize?.();
  }
  window.addEventListener('resize', onResize);

  renderer.xr.addEventListener('sessionstart', () => {
    state.mode = 'vr';
    state.paused = false;
    const session = renderer.xr.getSession();
    // three на входе растягивает холст страницы до размера буфера шлема, а у холста свои сэмплы и глубина — сотни мегабайт,
    // в которые никто не рисует. Размер рендерера остаётся прежним (от него считаются точки), на выходе three холст вернёт.
    canvas.width = canvas.height = 1;
    session.addEventListener('visibilitychange', () => {
      state.paused = session.visibilityState !== 'visible'; // системное меню шлема
    });
    paceStart(session);
    xrDiag.begin();
    hooks.vrStart?.(session);
    app.showOverlay(false);
  });

  renderer.xr.addEventListener('sessionend', () => {
    pace = null;
    xrMask.end();
    xrDiag.end();
    stats.target = 0;
    state.mode = 'none';
    state.paused = false;
    app.resetView();
    hooks.vrEnd?.();
    app.showOverlay(true);
  });

  vrButton?.addEventListener('click', () => {
    hooks.gesture?.();
    app.enterVR();
  });
  desktopButton?.addEventListener('click', () => {
    hooks.gesture?.();
    hooks.desktop?.();
  });

  if (navigator.xr?.isSessionSupported) {
    navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
      if (vrButton) vrButton.disabled = !ok;
      if (note) note.textContent = ok ? T.vrReady : T.vrMissing;
    }).catch(() => { if (note) note.textContent = T.xrUnavailable; });
  } else if (note) {
    note.textContent = window.isSecureContext ? T.xrUnsupported : T.xrInsecure;
  }

  // --- частота кадров шлема
  // Кадр, не успевший к своему обновлению экрана, шлем пропускает и показывает прошлый — быстрый мяч от этого
  // дёргается. Пропуски видны по времени кадра: между соседними кадрами проходит два периода вместо одного.
  // Если их больше 4 % за две секунды, спускаемся на следующую частоту, которую умеет шлем (120 → 90 → 80 → 72),
  // и так до первой, что держится ровно. Не держится ни одна — остаёмся там, где кадров выходило больше всего.
  let pace = null;

  function paceClear(p) {
    p.n = p.miss = p.t = 0;
    p.settle = 1;   // первые полсекунды после смены частоты не в счёт
  }

  function paceSet(p, rate) {
    const req = ++p.req;
    p.wait = true;
    p.session.updateTargetFrameRate(rate).then(() => {
      if (pace !== p || req !== p.req) return;
      stats.target = p.session.frameRate || rate;
      p.wait = false;
      paceClear(p);
    }, () => {
      if (pace !== p || req !== p.req) return;
      p.wait = false;
      p.done = true;
    });
  }

  // Подбор с исходной частоты шлема.
  function paceReset(p) {
    p.done = false;
    p.tried.clear();
    paceClear(p);
    if (p.wait || Math.abs(p.first - (p.session.frameRate || stats.target)) > 0.5) paceSet(p, p.first);
  }

  function paceStart(session) {
    pace = null;
    stats.target = session.frameRate || 0;
    if (!session.supportedFrameRates || !session.updateTargetFrameRate || !session.frameRate) return;
    const all = Array.from(session.supportedFrameRates).sort((a, b) => a - b);
    const p = pace = { session, rates: all.filter((r) => r >= minXrRate), first: session.frameRate, tried: new Map(), done: false, wait: false, req: 0 };
    paceClear(p);
    session.addEventListener('frameratechange', () => {
      if (pace !== p) return;
      stats.target = session.frameRate || stats.target;
      paceClear(p);
    });
  }

  // n кадров и miss пропусков за t секунд; clean — без посторонних заминок.
  function paceCheck(n, miss, t, clean) {
    const p = pace;
    if (!p || p.done || p.wait || state.paused || !stats.target || !clean) return;
    if (p.settle > 0) { p.settle--; return; }
    p.n += n; p.miss += miss; p.t += t;
    if (p.t < 2) return;
    const bad = p.miss > (p.n + p.miss) * 0.04, fps = p.n / p.t;
    p.n = p.miss = p.t = 0;
    if (!bad) return;
    p.tried.set(Math.round(stats.target), fps);
    const lower = p.rates.filter((r) => r < stats.target - 0.5 && !p.tried.has(Math.round(r))).pop();
    if (lower !== undefined) { paceSet(p, lower); return; }
    let best = stats.target, top = 0;
    for (const [r, f] of p.tried) if (f > top * 1.05) { top = f; best = r; }
    p.done = true;
    if (Math.abs(best - stats.target) > 0.5) paceSet(p, best);
  }

  // Подобрать частоту заново, начиная с исходной: звать, когда сцена могла стать легче (сменили окружение).
  app.repace = () => {
    if (pace) paceReset(pace);
  };

  let last = performance.now(), lastWall = last;
  let sN = 0, sT = 0, sCpu = 0, sMax = 0, sMiss = 0;

  // Частота шлема, который её не сообщает: без неё не посчитать пропуски. Кадры приходят через целое число
  // периодов экрана, так что нижняя четверть интервалов за полсекунды — это один период. Берётся ближайшая
  // из частот, на которых шлемы работают, и только вверх: окно, где пропущен каждый кадр, покажет половину.
  const RATES = [60, 72, 75, 80, 90, 100, 120, 144];
  const gaps = new Float32Array(128);

  function guessRate(n) {
    if (renderer.xr.getSession()?.frameRate) return;
    const a = gaps.subarray(0, Math.min(n, gaps.length)).sort();
    const period = a[a.length >> 2];
    if (!(period > 0)) return;
    const rate = RATES.find((r) => Math.abs(r * period - 1) < 0.04);
    if (rate > stats.target) stats.target = rate;
  }

  // t — время кадра, мс
  function step(t, render) {
    const c0 = performance.now();
    const raw = Math.max(0, (t - last) / 1000);
    const dt = Math.min(raw, 0.05);
    last = t;
    lastWall = c0;
    app.now += dt;
    hooks.frame?.(dt, app.now);
    if (!render) return;
    const vr = state.mode === 'vr';
    uploadEarly(renderer);
    if (vr) xrDiag.before();
    renderer.render(vr && xrOpt.empty ? blank : scene, camera);
    if (vr) { xrTrim.after(); xrDiag.frame(); }

    if (vr && !pace && sN < gaps.length) gaps[sN] = raw;
    sN++;
    sT += raw;
    sCpu += performance.now() - c0;
    sMax = Math.max(sMax, raw);
    if (stats.target && raw * stats.target > 1.5) sMiss += Math.round(raw * stats.target) - 1;
    if (sT < 0.5) return;
    const clean = sMax < 0.1;   // без заминок: загрузка сцены, снятый шлем
    stats.fps = sN / sT;
    stats.frameMs = (sT / sN) * 1000;
    stats.cpuMs = sCpu / sN;
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
    stats.skipped = clean ? sMiss / (sN + sMiss) : 0;
    if (vr && !pace && clean) guessRate(sN);
    const n = sN, miss = sMiss, time = sT;
    sN = sT = sCpu = sMax = sMiss = 0;
    if (vr && clean && !state.paused) xrDiag.sample(n, miss, time);
    if (!xrOpt.hold) paceCheck(n, miss, time, clean);
    hooks.stats?.(stats);
  }
  renderer.setAnimationLoop((time, frame) => step(frame?.predictedDisplayTime ?? time ?? performance.now(), true));

  // Сетевой игре нельзя замирать, когда вкладка в фоне или шлем снят: браузер перестаёт звать кадры,
  // а на этом игроке может держаться вся симуляция. keepAlive(true) заводит таймер в воркере (их в фоне
  // не тормозят): если кадра не было дольше одного тика, игра шагает сама, без отрисовки, — раз тридцать в секунду.
  let ticker = null;
  app.keepAlive = (on) => {
    if (!on) {
      ticker?.terminate();
      ticker = null;
      return;
    }
    if (ticker) return;
    try {
      const src = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33);'], { type: 'text/javascript' }));
      ticker = new Worker(src);
      URL.revokeObjectURL(src);
      ticker.onmessage = () => { const t = performance.now(); if (t - lastWall >= 30) step(t, false); };
    } catch { /* воркеры запрещены — в фоне игра будет стоять */ }
  };

  return app;
}
