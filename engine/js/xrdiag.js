// Диагностика пути отрисовки в шлем и варианты этого пути для сравнения. В интерфейсе игр её нет:
// блок на стартовом экране появляется только с параметром адреса.
//
// Удалённой консоли у шлема нет, поэтому всё, что нужно знать о том, как three.js рисует в шлем,
// собирается здесь и показывается на стартовом экране после выхода из VR (и одной строкой в app.stats.note).
//   xrdiag           показать блок диагностики; в нём кнопки остальных параметров
//   xrdepth=0        не отдавать шлему буфер глубины — тогда three может взять multisampled render-to-texture
//   xrmask=0         рисовать и то, чего линзы не показывают (см. xrmask.js)
//   xrlayer=classic  XRWebGLLayer вместо проекционного слоя
//   xrfov=0..1       fixed foveation слоя (у three по умолчанию 1)
//   xrempty          в шлеме рисуется пустая сцена: цена самого пути, без содержимого
//   xrtrim=0         не экономить на выгрузке и очистке буферов (см. xrtrim.js)
//   xrhold           не понижать частоту шлема при пропусках, чтобы варианты сравнивались на одной частоте
// Столбец gpu ms — время видеокарты на кадр (EXT_disjoint_timer_query_webgl2), есть не в каждом браузере. По нему варианты
// сравниваются и тогда, когда оба укладываются в кадр и fps у них одинаков.
// Каждый заход в шлем дольше пары секунд попадает строкой в таблицу блока (лежит в localStorage).
// Уровень сглаживания — не вариант диагностики, а настройка игрока: см. xraa.js.

const LOG_KEY = 'vr-xrdiag-log';
const LOG_MAX = 20;

// Варианты в блоке диагностики: подпись и параметры адреса.
const VARIANTS = [
  ['default', {}],
  ['depth=0', { xrdepth: '0' }],
  ['layer=classic', { xrlayer: 'classic' }],
  ['mask=0', { xrmask: '0' }],
  ['fov=0', { xrfov: '0' }],
  ['trim=0', { xrtrim: '0' }],
  ['empty', { xrempty: '1' }],
];
const VARIANT_KEYS = ['xrdepth', 'xrmask', 'xrtrim', 'xrlayer', 'xrfov', 'xrempty'];

export function readXrOptions(search = location.search) {
  const q = new URLSearchParams(search);
  const o = {
    depth: q.get('xrdepth') !== '0',
    mask: q.get('xrmask') !== '0',
    classic: q.get('xrlayer') === 'classic',
    fov: q.has('xrfov') ? Math.min(1, Math.max(0, Number(q.get('xrfov')) || 0)) : null,
    trim: q.get('xrtrim') !== '0',
    empty: q.has('xrempty'),
    hold: q.has('xrhold'),
  };
  const tags = [];
  if (!o.depth) tags.push('depth=0');
  if (!o.mask) tags.push('mask=0');
  if (o.classic) tags.push('layer=classic');
  if (o.fov !== null) tags.push(`fov=${o.fov}`);
  if (!o.trim) tags.push('trim=0');
  if (o.empty) tags.push('empty');
  o.tag = tags.join(' + ') || 'default';
  o.active = tags.length > 0 || o.hold || q.has('xrdiag');
  return o;
}

// renderer.xr.setSession с вариантом слоя. Какой слой брать и отдавать ли глубину, three решает сам, внутри
// setSession, и настроек для этого у него нет. Поэтому на время этого вызова подменяется метод браузера
// XRWebGLBinding.createProjectionLayer: спрятан — three берёт XRWebGLLayer; с depthFormat: 0 — слой без глубины;
// с clearOnAccess: false — без лишней очистки текстур браузером (см. xrtrim.js).
// antialias — нужно ли сглаживание в шлеме (см. xraa.js). У проекционного слоя им ведает three, а XRWebGLLayer
// сглаживает сам браузер и three просит его об этом всегда — поэтому на время вызова подменяется и конструктор.
export async function startSession(renderer, session, opt, diag, antialias) {
  const Layer = globalThis.XRWebGLLayer;
  if (Layer) {
    globalThis.XRWebGLLayer = class extends Layer {
      constructor(s, gl, init) { super(s, gl, { ...init, antialias }); }
    };
  }
  const proto = globalThis.XRWebGLBinding?.prototype;
  const desc = proto && Object.getOwnPropertyDescriptor(proto, 'createProjectionLayer');
  let patched = false;
  if (desc && opt.classic) {
    patched = Reflect.deleteProperty(proto, 'createProjectionLayer');
    if (!patched) diag?.remark('could not hide createProjectionLayer');
  } else if (desc && (!opt.depth || opt.trim) && typeof desc.value === 'function') {
    patched = Reflect.defineProperty(proto, 'createProjectionLayer', {
      ...desc,
      value(init) {
        if (opt.trim) init = { ...init, clearOnAccess: false };
        if (opt.depth) return desc.value.call(this, init);
        let layer;
        try {
          layer = desc.value.call(this, { ...init, depthFormat: 0 });
        } catch (err) {
          diag?.remark(`depthFormat 0 rejected: ${err.message}`);
          return desc.value.call(this, init);
        }
        // three смотрит только на ignoreDepthValues; браузер мог оставить false и для слоя без глубины
        diag?.remark(`ignoreDepthValues from browser: ${layer.ignoreDepthValues}`);
        if (layer.ignoreDepthValues !== true) Object.defineProperty(layer, 'ignoreDepthValues', { value: true, configurable: true });
        return layer;
      },
    });
    if (!patched) diag?.remark('could not wrap createProjectionLayer');
  }
  try {
    await renderer.xr.setSession(session);
  } finally {
    if (Layer) globalThis.XRWebGLLayer = Layer;
    if (patched) Object.defineProperty(proto, 'createProjectionLayer', desc);
  }
}

const GL_ERRORS = { 0x0500: 'INVALID_ENUM', 0x0501: 'INVALID_VALUE', 0x0502: 'INVALID_OPERATION', 0x0505: 'OUT_OF_MEMORY', 0x0506: 'INVALID_FRAMEBUFFER_OPERATION', 0x9242: 'CONTEXT_LOST' };
const hex = (v) => GL_ERRORS[v] || `0x${v.toString(16)}`;
const yes = (v) => (v ? 'yes' : 'no');

function readLog() {
  try { return JSON.parse(localStorage.getItem(LOG_KEY)) || []; } catch { return []; }
}
function writeLog(log) {
  try { localStorage.setItem(LOG_KEY, JSON.stringify(log.slice(-LOG_MAX))); } catch { /* приватный режим */ }
}

// mount — элемент стартового экрана, после которого встанет блок диагностики.
export function createXrDiag({ renderer, opt, stats, mount }) {
  let facts = null;        // что узнали о текущей сессии
  let remarks = [];
  let frames = 0, settle = 0, lastHz = -1;
  let buckets = new Map(); // частота шлема → накопленный замер
  let root = null;

  // Время видеокарты: запрос вокруг отрисовки кадра, ответ приходит через несколько кадров. Не больше восьми разом.
  let timer = null, open = null, asked = [], spare = [], gpuT = 0, gpuN = 0;

  function gpuRead(gl) {
    while (asked.length && gl.getQueryParameter(asked[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = asked.shift();
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) { gpuT += gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gpuN++; }
      spare.push(q);
    }
  }

  renderer.domElement.addEventListener('webglcontextlost', () => { remarks.push('WebGL context lost'); });

  function checkError(gl) {
    const e = gl.getError();
    if (e && facts && !facts.err) facts.err = hex(e);
  }

  // Третий кадр сессии: буферы уже созданы, кадр отрисован.
  function probe() {
    const gl = renderer.getContext(), xr = renderer.xr, f = facts;
    const session = xr.getSession(), layer = xr.getBaseLayer(), rt = renderer.getRenderTarget();
    if (!session || !layer) return;
    const proj = 'textureWidth' in layer;
    f.layer = proj ? 'XRProjectionLayer' : 'XRWebGLLayer';
    f.size = proj ? `${layer.textureWidth}×${layer.textureHeight}` : `${layer.framebufferWidth}×${layer.framebufferHeight}`;
    f.views = xr.getCamera().cameras.map((c) => `${c.viewport.z}×${c.viewport.w}`).join(', ');
    f.array = proj ? layer.textureArrayLength : undefined;
    f.ignoreDepth = layer.ignoreDepthValues;
    f.fov = layer.fixedFoveation;   // null — шлем не умеет
    f.fovAsked = xr.getFoveation();
    // Chromium значение у проекционного слоя только запоминает и возвращает, до шлема оно не доходит: само по себе
    // число ничего не доказывает. У XRWebGLLayer этого свойства там нет вовсе — это и есть примета.
    f.fovReal = 'fixedFoveation' in (globalThis.XRWebGLLayer?.prototype || {});
    f.features = session.enabledFeatures ? Array.from(session.enabledFeatures).join(', ') : '?';
    f.rate = session.frameRate;
    f.rates = session.supportedFrameRates ? Array.from(session.supportedFrameRates).join('/') : '?';

    const exts = gl.getSupportedExtensions() || [];
    f.msrtt = exts.includes('WEBGL_multisampled_render_to_texture');
    f.multiview = exts.includes('OCULUS_multiview') ? 'OCULUS_multiview' : exts.includes('OVR_multiview2') ? 'OVR_multiview2' : 'no';
    f.timer = exts.includes('EXT_disjoint_timer_query_webgl2');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    f.gpu = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER));

    // Внутренности three: что он сделал с целью отрисовки шлема.
    const p = rt ? renderer.properties.get(rt) : {};
    f.samples = rt?.samples ?? 0;
    f.maxSamples = renderer.capabilities.maxSamples;
    f.rtt = f.samples > 0 && f.msrtt && p.__useRenderToTexture !== false;   // то же условие, что useMultisampledRTT в three
    f.blit = !!p.__webglMultisampledFramebuffer;                            // three завёл свои MSAA-буферы и копирует из них
    f.resolveDepth = !!rt?.resolveDepthBuffer;
    f.layerDepth = !!(rt?.depthTexture && renderer.properties.get(rt.depthTexture).__webglTexture);
    f.glSamples = gl.getParameter(gl.SAMPLES);
    const status = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER);
    f.fbo = status === gl.FRAMEBUFFER_COMPLETE ? 'complete' : hex(status);

    if (!proj) f.path = `XRWebGLLayer framebuffer, ${layer.antialias ? 'browser MSAA' : 'no AA'}`;
    else if (!f.samples) f.path = 'direct to layer textures, no MSAA';
    else if (f.rtt) f.path = `MSAA×${f.samples} render-to-texture`;
    else f.path = `MSAA×${f.samples} renderbuffers + blit ${f.resolveDepth ? 'color+depth' : 'color'}`;
    checkError(gl);
    note();
  }

  function note() {
    const f = facts;
    stats.note = opt.active && f?.path ? `${opt.tag} · ${f.path} · ${f.size} · fov ${f.fov}${f.err ? ` · GL ${f.err}` : ''}` : '';
  }

  function factLines(f) {
    return [
      `UA: ${f.ua}`,
      `GPU: ${f.gpu}`,
      `layer: ${f.layer} ${f.size} · per eye ${f.views}${f.array === undefined ? '' : ` · textureArrayLength ${f.array}`}`,
      `ignoreDepthValues: ${f.ignoreDepth} · layer depth texture in use: ${yes(f.layerDepth)} · three resolves depth: ${yes(f.resolveDepth)}`,
      `WEBGL_multisampled_render_to_texture: ${yes(f.msrtt)} · useMultisampledRTT: ${yes(f.rtt)} · three MSAA blit: ${yes(f.blit)}`,
      `samples: target ${f.samples}, gl ${f.glSamples}, max ${f.maxSamples} · framebuffer ${f.fbo} · gl.getError: ${f.err || 'none'}`,
      `path: ${f.path}`,
      `foveation: three asked for ${f.fovAsked}, layer returned ${f.fov} — ${f.fov == null ? 'not supported' : f.fovReal ? 'supported by the browser' : 'only stored: this browser shows no sign of applying it'}`,
      `frameRate ${f.rate} of ${f.rates} · features: ${f.features}`,
      `multiview: ${f.multiview} · GPU timer query: ${yes(f.timer)}`,
      ...(f.remarks.length ? [`notes: ${f.remarks.join('; ')}`] : []),
    ];
  }

  // ---- блок на стартовом экране

  function el(tag, props = {}, ...kids) {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  }

  function href(change) {
    const q = new URLSearchParams(location.search);
    change(q);
    if (!q.has('xrdiag')) q.set('xrdiag', '1');
    return `${location.pathname}?${q}`;
  }

  function render() {
    if (!root) return;
    const log = readLog();
    const last = log[log.length - 1];

    const links = VARIANTS.map(([label, params]) => el('a', {
      textContent: label,
      className: label === opt.tag ? 'on' : '',
      href: href((q) => {
        for (const k of VARIANT_KEYS) q.delete(k);
        for (const [k, v] of Object.entries(params)) q.set(k, v);
      }),
    }));
    const hold = el('a', {
      textContent: opt.hold ? 'hold rate: on' : 'hold rate: off',
      className: opt.hold ? 'on' : '',
      href: href((q) => { if (opt.hold) q.delete('xrhold'); else q.set('xrhold', '1'); }),
    });

    const rows = [];
    log.forEach((r, i) => {
      r.rows.forEach((b, j) => rows.push(el('tr', {},
        el('td', { textContent: j ? '' : String(i + 1) }),
        el('td', { textContent: j ? '' : `${r.tag}${r.hold ? ' · hold' : ''}` }),
        el('td', { textContent: j ? '' : `${r.path}${r.err ? ` · GL ${r.err}` : ''}` }),
        el('td', { textContent: `${b.hz || '?'} Hz` }),
        el('td', { textContent: `${b.secs.toFixed(0)} s` }),
        el('td', { textContent: b.fps.toFixed(1) }),
        el('td', { textContent: `${(b.skip * 100).toFixed(1)}%` }),
        el('td', { textContent: b.low.toFixed(0) }),
        el('td', { textContent: b.cpu.toFixed(1) }),
        el('td', { textContent: b.gpu ? b.gpu.toFixed(2) : '—' }),
      )));
    });
    const head = el('tr', {}, ...['#', 'variant', 'path', 'rate', 'time', 'fps', 'skip', 'worst ½ s', 'cpu ms', 'gpu ms'].map((t) => el('th', { textContent: t })));
    const clear = el('button', { type: 'button', textContent: 'Clear' });
    clear.addEventListener('click', () => { writeLog([]); render(); });

    root.replaceChildren(
      el('h2', { textContent: 'XR diagnostics' }),
      el('p', { className: 'xr-diag-links' }, ...links, hold),
      el('p', { className: 'xr-diag-hint', textContent: `Now: ${opt.tag}${opt.hold ? ' · hold rate' : ''}. Pick a variant (the page reloads), enter VR, play the same scene for half a minute, leave VR — the run lands in the table.` }),
      ...(rows.length ? [el('table', {}, head, ...rows), clear] : []),
      ...(last ? [el('pre', { textContent: `Last run (${last.tag}):\n${last.facts.join('\n')}` })] : []),
    );
  }

  const diag = {
    options: opt,

    remark(text) { remarks.push(text); },

    begin() {
      facts = { ua: navigator.userAgent, remarks, err: '' };
      frames = 0;
      settle = 2;   // первая секунда не в счёт
      lastHz = -1;
      buckets = new Map();
      timer = opt.active ? renderer.getContext().getExtension('EXT_disjoint_timer_query_webgl2') : null;
      gpuT = gpuN = 0;
    },

    // перед отрисовкой каждого кадра в шлеме
    before() {
      if (!timer || !facts || asked.length >= 8) return;
      const gl = renderer.getContext();
      open = spare.pop() || gl.createQuery();
      gl.beginQuery(timer.TIME_ELAPSED_EXT, open);
    },

    // после отрисовки каждого кадра в шлеме
    frame() {
      if (open) {
        renderer.getContext().endQuery(timer.TIME_ELAPSED_EXT);
        asked.push(open);
        open = null;
      }
      if (timer) gpuRead(renderer.getContext());
      if (!facts) return;
      frames++;
      if (frames === 3) probe();
      else if (frames === 120) { checkError(renderer.getContext()); note(); }
    },

    // свежий замер из app.stats: n кадров и miss пропусков за t секунд
    sample(n, miss, t) {
      if (!facts) return;
      const gt = gpuT, gn = gpuN;
      gpuT = gpuN = 0;
      const hz = Math.round(stats.target) || 0;
      if (hz !== lastHz) { lastHz = hz; settle = Math.max(settle, 1); }   // частоту только что сменили
      if (settle > 0) { settle--; return; }
      let b = buckets.get(hz);
      if (!b) buckets.set(hz, b = { hz, t: 0, n: 0, miss: 0, cpu: 0, gt: 0, gn: 0, low: Infinity });
      b.gt += gt; b.gn += gn;
      b.t += t; b.n += n; b.miss += miss; b.cpu += stats.cpuMs * n;
      b.low = Math.min(b.low, n / t);
    },

    end() {
      const f = facts;
      facts = null;
      stats.note = '';
      const rows = [...buckets.values()].filter((b) => b.t >= 1).map((b) => ({
        hz: b.hz, secs: b.t, fps: b.n / b.t, skip: b.miss / (b.n + b.miss), low: b.low, cpu: b.cpu / b.n, gpu: b.gn ? b.gt / b.gn : 0,
      }));
      remarks = [];
      if (!f?.path || !rows.length) { render(); return; }
      const log = readLog();
      log.push({ at: Date.now(), page: location.pathname, tag: f.samples ? `${opt.tag} · aa ${f.samples}` : opt.tag, hold: opt.hold, path: f.path, err: f.err, rows, facts: factLines(f) });
      writeLog(log);
      render();
    },
  };

  if (opt.active && mount) {
    root = el('section', { className: 'xr-diag' });
    mount.after(root);
    render();
  }
  return diag;
}
