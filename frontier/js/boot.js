// Обычный скрипт (не модуль), грузится раньше игры. Если игра не запустилась или упала, на стартовом экране
// видно почему: текст ошибки, каких файлов нет на сервере, и кнопка, которая перечитывает все файлы игры мимо
// кеша браузера и перезагружает страницу. Без этого сломанная загрузка выглядит как чёрный экран и мёртвые
// кнопки — и понять, что случилось, в шлеме нельзя.
//
// Игра сообщает о своих ошибках через window.frontierError(err, где), о том, что запустилась, — frontierReady = true.
(() => {
  const errors = [];
  let box = null, missing = null, checked = 0, busy = false;
  const here = location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
  // в отчёте адрес сервера не нужен: только пути внутри игры
  const short = (s) => String(s || '').split(location.origin).join('').replace(/\?[^\s:)]*/g, '');

  function add(text, where) {
    const line = `${where ? `[${where}] ` : ''}${short(text)}`.slice(0, 900);
    if (errors.length >= 6 || errors.includes(line)) return;
    errors.push(line);
    show();
    // игра не успела запуститься: скорее всего, файлы на сервере или в кеше — разных версий. Проверяем сами,
    // и один раз за вкладку сами же перезагружаемся со свежими файлами
    if (!window.frontierReady && !busy && !checked) check(!sessionStorage.getItem('frontier-boot-retry'));
  }

  window.frontierError = (e, where) => add(e && e.stack ? `${e.message}\n${e.stack.split('\n').slice(0, 5).join('\n')}` : String(e), where);
  window.addEventListener('error', (e) => {
    if (e.target && e.target !== window && (e.target.src || e.target.href)) add(`could not load ${e.target.src || e.target.href}`, 'load');
    else add(`${e.message} (${e.filename}:${e.lineno})${e.error && e.error.stack ? `\n${e.error.stack.split('\n').slice(0, 5).join('\n')}` : ''}`, 'error');
  }, true);
  window.addEventListener('unhandledrejection', (e) => window.frontierError(e.reason, 'promise'));

  function show() {
    const panel = document.querySelector('#overlay .panel');
    if (!panel) { document.addEventListener('DOMContentLoaded', show, { once: true }); return; }
    if (!box) {
      box = document.createElement('section');
      box.style.cssText = 'border:2px solid #ff7a66;border-radius:14px;padding:12px 14px;background:rgba(255,90,74,0.16);';
      box.innerHTML = '<h2 style="color:#ffb3a6">The game hit an error</h2><pre style="white-space:pre-wrap;word-break:break-word;font-size:12px;line-height:1.35;margin:6px 0 10px;max-height:220px;overflow:auto"></pre>'
        + '<p style="margin:0 0 10px;font-size:14px"></p><div style="display:flex;gap:10px;flex-wrap:wrap"></div>';
      const row = box.lastElementChild;
      const btn = (label, run) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.style.cssText = 'padding:10px 16px;border-radius:12px;border:1px solid #ff7a66;background:rgba(255,255,255,0.08);color:inherit;font:inherit;font-weight:700;cursor:pointer';
        b.addEventListener('click', () => run(b));
        row.appendChild(b);
      };
      btn('Refresh the game files and reload', () => check(true));
      panel.insertBefore(box, panel.children[1] || null);
    }
    box.querySelector('pre').textContent = errors.join('\n\n');
    box.querySelector('p').textContent = busy ? 'Checking the game files…'
      : missing === null ? ''
        : missing.length ? `Missing on the server: ${missing.join(', ')}. The copy of the game there is incomplete.`
          : `All ${checked} game files are on the server and were re-read past the browser cache.`;
  }

  // Обходит модули игры от main.js и worker.js по их import-ам, волнами: все файлы одной глубины — разом.
  // cache: 'reload' — перечитать мимо кеша браузера; 'no-cache' — спросить сервер, не изменился ли файл
  // (ответ «не изменился» почти ничего не стоит, изменившийся файл заменяет копию в кеше).
  // Возвращает { seen — что обошли, gone — чего на сервере нет }.
  async function crawl(cache) {
    let map = {};
    try { map = JSON.parse(document.querySelector('script[type=importmap]').textContent).imports || {}; } catch { /* нет карты */ }
    const seen = new Set(), gone = [];
    let wave = [new URL('./js/main.js', here).href, new URL('./js/worker.js', here).href];
    while (wave.length) {
      for (const url of wave) seen.add(url);
      const texts = await Promise.all(wave.map(async (url) => {
        try { const r = await fetch(url, { cache }); if (r.ok) return await r.text(); } catch { /* сеть */ }
        gone.push(short(url));
        return null;
      }));
      const next = new Set();
      texts.forEach((text, i) => {
        if (text === null) return;
        for (const m of text.matchAll(/(?:\bfrom|\bimport)\s*['"]([^'"]+)['"]|new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g)) {
          const spec = m[1] || m[2], to = map[spec] ? new URL(map[spec], here).href : /^[./]/.test(spec) ? new URL(spec, wave[i]).href : null;
          if (to && !seen.has(to)) next.add(to);
        }
      });
      wave = [...next];
    }
    return { seen, gone };
  }

  // Перечитывает все файлы игры мимо кеша; reload — после этого перезагрузить страницу.
  async function check(reload) {
    if (busy) return;
    busy = true;
    show();
    const { seen, gone } = await crawl('reload');
    missing = gone;
    checked = seen.size;
    busy = false;
    show();
    if (reload && !gone.length) { sessionStorage.setItem('frontier-boot-retry', '1'); location.reload(); }
  }

  // Запуск игры. Браузер держит файлы в кеше и сам решает, как долго им верить: после обновления игры часть
  // модулей может прийти из кеша старой версии, часть — новой, и игра ломается в случайном месте. Поэтому перед
  // запуском про каждый файл игры спрашиваем сервер, не изменился ли он, и только потом грузим main.js — тогда
  // он и всё, что он тянет, берётся уже из обновлённого кеша. Нет сети или сервер молчит — запускаемся как есть.
  async function start() {
    // саму страницу, этот скрипт и стили сверяем тоже — на следующий раз (в этот они уже загружены)
    for (const el of [null, ...document.querySelectorAll('script[src], link[rel=stylesheet]')]) fetch(el ? el.src || el.href : location.href, { cache: 'no-cache' }).catch(() => {});
    try { await Promise.race([crawl('no-cache'), new Promise((r) => setTimeout(r, 8000))]); } catch { /* запускаемся как есть */ }
    if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
    // тегом, а не import(): так ошибка в любом модуле приходит с именем файла и строкой
    const el = document.createElement('script');
    el.type = 'module';
    el.src = new URL('./js/main.js', here).href;
    document.body.appendChild(el);
  }
  start();
})();
