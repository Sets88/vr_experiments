// Сглаживание в шлеме: выбор игрока на стартовом экране и то, как он доходит до three.js.
//
// По умолчанию сглаживания в шлеме нет: оно первым съедает кадры (замер — в app.js), а пропущенный кадр
// в шлеме заметнее лесенки на краях. Уровень (нет / 2× / 4×) игрок выбирает сам, выбор один на все игры
// и лежит в localStorage. На экране игры сглажены всегда.

const KEY = 'vr-xr-aa';
const LEVELS = [
  [0, 'Off', 'Steadiest frame rate'],
  [2, '2×', 'Softer edges'],
  [4, '4×', 'Softest edges, heaviest'],
];

function load() {
  try {
    const n = Number(localStorage.getItem(KEY));
    return LEVELS.some(([v]) => v === n) ? n : 0;
  } catch { return 0; }
}

// before — элемент стартового экрана, перед которым встанет выбор (обычно ряд кнопок входа).
export function createXrAa({ renderer, before }) {
  let samples = load();

  // three даёт цели отрисовки шлема 4 сэмпла, если у контекста включено сглаживание, и настройки для этого
  // не имеет, а сама цель создаётся внутри setSession и наружу не видна. Но в первом кадре three передаёт её
  // в renderer.setRenderTargetTextures, когда буферы ещё не созданы, — там samples и меняется.
  // Так устроен проекционный слой; про XRWebGLLayer см. startSession в xrdiag.js.
  const orig = renderer.setRenderTargetTextures;
  let seen = null;
  renderer.setRenderTargetTextures = function (rt, color, depth) {
    if (rt !== seen) {
      seen = rt;
      if (rt.isXRRenderTarget && renderer.properties.get(rt).__webglFramebuffer === undefined) rt.samples = samples;
    }
    return orig.call(this, rt, color, depth);
  };

  const buttons = LEVELS.map(([value, name, desc]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.append(Object.assign(document.createElement('b'), { textContent: name }), Object.assign(document.createElement('span'), { textContent: desc }));
    b.addEventListener('click', () => aa.set(value));
    return [value, b];
  });
  const sync = () => {
    for (const [value, b] of buttons) {
      b.classList.toggle('on', value === samples);
      b.setAttribute('aria-pressed', String(value === samples));
    }
  };

  const aa = {
    get samples() { return samples; },
    // Действует со следующего входа в шлем: буферы идущей сессии уже созданы.
    set(value) {
      samples = LEVELS.some(([v]) => v === value) ? value : 0;
      try { localStorage.setItem(KEY, String(samples)); } catch { /* приватный режим */ }
      sync();
    },
  };

  if (before) {
    const section = document.createElement('section');
    section.className = 'xr-aa';
    const title = document.createElement('h2');
    title.append('Antialiasing ', Object.assign(document.createElement('span'), { textContent: '· in the headset' }));
    const row = document.createElement('div');
    row.append(...buttons.map(([, b]) => b));
    section.append(title, row);
    before.before(section);
  }
  sync();
  return aa;
}
