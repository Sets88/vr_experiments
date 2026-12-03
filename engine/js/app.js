import * as THREE from 'three';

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
//
// После сборки сцены стоит вызвать app.warmup() — см. ниже.
// Для сетевой игры есть app.keepAlive(true): игра шагает и тогда, когда браузер кадры не зовёт.

export function makeStore(prefix) {
  return {
    get(k, d) { try { return localStorage.getItem(prefix + k) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(prefix + k, v); } catch { /* приватный режим */ } },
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
  fov = 70, eye = 1.6, near = 0.08, far = 2200, hooks = {}, texts = {},
}) {
  const T = { ...TEXTS, ...texts };
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);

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

  const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

  const app = {
    renderer, scene, rig, camera, controllers, state, hooks, eye, fov,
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
      try {
        const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
        await renderer.xr.setSession(session);
      } catch (err) {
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

    pulse(ctrl, strength, ms) {
      const gp = ctrl?.userData.source?.gamepad;
      const act = gp?.hapticActuators?.[0];
      if (act?.pulse) act.pulse(strength, ms).catch(() => {});
      else gp?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength })?.catch?.(() => {});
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
    session.addEventListener('visibilitychange', () => {
      state.paused = session.visibilityState !== 'visible'; // системное меню шлема
    });
    hooks.vrStart?.(session);
    app.showOverlay(false);
  });

  renderer.xr.addEventListener('sessionend', () => {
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

  let last = performance.now();
  function step(render) {
    const t = performance.now();
    const dt = Math.min((t - last) / 1000, 0.05);
    last = t;
    app.now += dt;
    hooks.frame?.(dt, app.now);
    if (render) renderer.render(scene, camera);
  }
  renderer.setAnimationLoop(() => step(true));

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
      ticker.onmessage = () => { if (performance.now() - last >= 30) step(false); };
    } catch { /* воркеры запрещены — в фоне игра будет стоять */ }
  };

  return app;
}
