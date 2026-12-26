// Обычный скрипт, грузится раньше игры. Если игра не запустилась или упала, на стартовом экране видно почему —
// иначе сломанная загрузка выглядит как чёрный экран и мёртвые кнопки, а в шлеме консоли нет.
(() => {
  const errors = [];
  let box = null;
  const short = (s) => String(s || '').split(location.origin).join('').replace(/\?[^\s:)]*/g, '');
  function show() {
    const panel = document.querySelector('#overlay .panel');
    if (!panel) { document.addEventListener('DOMContentLoaded', show, { once: true }); return; }
    if (!box) {
      box = document.createElement('section');
      box.style.cssText = 'border:2px solid #ff7a66;border-radius:14px;padding:12px 14px;background:rgba(255,90,74,0.16);';
      box.innerHTML = '<h2 style="color:#ffb3a6">The game hit an error</h2><pre style="white-space:pre-wrap;word-break:break-word;font-size:12px;line-height:1.35;margin:6px 0 0;max-height:220px;overflow:auto"></pre>';
      panel.insertBefore(box, panel.children[1] || null);
    }
    box.querySelector('pre').textContent = errors.join('\n\n');
  }
  function add(text, where) {
    const line = `${where ? `[${where}] ` : ''}${short(text)}`.slice(0, 900);
    if (errors.length >= 6 || errors.includes(line)) return;
    errors.push(line);
    show();
  }
  window.holdoutError = (e, where) => add(e && e.stack ? `${e.message}\n${e.stack.split('\n').slice(0, 5).join('\n')}` : String(e), where);
  window.addEventListener('error', (e) => {
    if (e.target && e.target !== window && (e.target.src || e.target.href)) add(`could not load ${e.target.src || e.target.href}`, 'load');
    else add(`${e.message} (${e.filename}:${e.lineno})`, 'error');
  }, true);
  window.addEventListener('unhandledrejection', (e) => window.holdoutError(e.reason, 'promise'));
})();
