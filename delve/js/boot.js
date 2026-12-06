// Обычный скрипт (не модуль), грузится раньше игры. Если игра не запустилась или упала, на стартовом экране
// видно почему: текст ошибки, каких файлов нет на сервере, и кнопка, которая перечитывает все файлы игры мимо
// кеша браузера и перезагружает страницу. Без этого сломанная загрузка выглядит как чёрный экран и мёртвые
// кнопки — и понять, что случилось, в шлеме нельзя.
//
// Игра сообщает о своих ошибках через window.delveError(err, где), о том, что запустилась, — delveReady = true.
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
    if (!window.delveReady && !busy && !checked) check(!sessionStorage.getItem('delve-boot-retry'));
  }

  window.delveError = (e, where) => add(e && e.stack ? `${e.message}\n${e.stack.split('\n').slice(0, 5).join('\n')}` : String(e), where);
  window.addEventListener('error', (e) => {
    if (e.target && e.target !== window && (e.target.src || e.target.href)) add(`could not load ${e.target.src || e.target.href}`, 'load');
    else add(`${e.message} (${e.filename}:${e.lineno})${e.error && e.error.stack ? `\n${e.error.stack.split('\n').slice(0, 5).join('\n')}` : ''}`, 'error');
  }, true);
  window.addEventListener('unhandledrejection', (e) => window.delveError(e.reason, 'promise'));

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

  // Обходит модули игры от main.js и worker.js по их import-ам, перечитывая каждый мимо кеша. Возвращает, каких нет.
  async function check(reload) {
    if (busy) return;
    busy = true;
    show();
    let map = {};
    try { map = JSON.parse(document.querySelector('script[type=importmap]').textContent).imports || {}; } catch { /* нет карты */ }
    const seen = new Set(), gone = [], queue = [new URL('./js/main.js', here).href, new URL('./js/worker.js', here).href];
    while (queue.length) {
      const url = queue.pop();
      if (seen.has(url)) continue;
      seen.add(url);
      let text = null;
      try { const r = await fetch(url, { cache: 'reload' }); if (r.ok) text = await r.text(); } catch { /* сеть */ }
      if (text === null) { gone.push(short(url)); continue; }
      for (const m of text.matchAll(/(?:\bfrom|\bimport)\s*['"]([^'"]+)['"]|new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g)) {
        const spec = m[1] || m[2], to = map[spec] ? new URL(map[spec], here).href : /^[./]/.test(spec) ? new URL(spec, url).href : null;
        if (to && !seen.has(to)) queue.push(to);
      }
    }
    missing = gone;
    checked = seen.size;
    busy = false;
    show();
    if (reload && !gone.length) { sessionStorage.setItem('delve-boot-retry', '1'); location.reload(); }
  }
})();
