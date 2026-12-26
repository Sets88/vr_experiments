import { Core } from './core.js';

// Воркер мира: строит чанки, считает свет, собирает меши (всё это — в core.js) и хранит правки игрока
// в IndexedDB. Главный поток шлёт: init (зерно и имя мира), center (где игрок), edit (блок изменён),
// save, close (дописать правки и закрыться). В init можно передать wipe — миры, правки которых надо стереть.
// В ответ идут ready, chunk, mesh, unload, settled — см. Core.

const DB = 'vr-frontier', STORE = 'edits';
let core = null, world = '', db = null, ready = null, saveTimer = 0, pumping = false;

function openDb() {
  return new Promise((resolve) => {
    try {
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => resolve(null);
    } catch { resolve(null); }   // хранилище запрещено — мир просто не сохранится
  });
}

const range = (w) => IDBKeyRange.bound(`${w}:`, `${w}:￿`);

// Правки мира: ключ записи — «мир:номер чанка», значение — пары «индекс блока, id» одним массивом.
function loadEdits(w) {
  return new Promise((resolve) => {
    const edits = new Map();
    if (!db) { resolve(edits); return; }
    const rq = db.transaction(STORE).objectStore(STORE).openCursor(range(w));
    rq.onsuccess = () => {
      const cur = rq.result;
      if (!cur) { resolve(edits); return; }
      const a = cur.value, m = new Map();
      for (let i = 0; i < a.length; i += 2) m.set(a[i], a[i + 1]);
      edits.set(Number(String(cur.key).slice(w.length + 1)), m);
      cur.continue();
    };
    rq.onerror = () => resolve(edits);
  });
}

// Дописывает правки; обещание выполняется, когда они легли в базу.
function save() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!db || !core || !core.editDirty.size) return Promise.resolve();
  const tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE);
  for (const key of core.editDirty) {
    const m = core.edits.get(key), a = new Int32Array(m.size * 2);
    let i = 0;
    for (const [idx, id] of m) { a[i++] = idx; a[i++] = id; }
    st.put(a, `${world}:${key}`);
  }
  core.editDirty.clear();
  return new Promise((res) => { tx.oncomplete = tx.onerror = tx.onabort = res; });
}

// Сколько блоков мира изменил игрок (всё, что лежит в базе или ждёт записи): главный поток показывает это в
// меню рядом с размером сохранения. В базе на блок уходит 8 байт — пара чисел «где, что».
function stored() {
  if (!core) return;
  let blocks = 0;
  for (const m of core.edits.values()) blocks += m.size;
  self.postMessage({ type: 'stored', blocks, chunks: core.edits.size });
}

function send() {
  for (const o of core.out) self.postMessage(o.msg, o.transfer || []);
  core.out.length = 0;
}

// Работа кусками по ~10 мс: между ними воркер успевает принять сообщение о новой правке.
const ch = new MessageChannel();
ch.port1.onmessage = pump;
function pump() {
  pumping = false;
  if (!core) return;
  const t0 = performance.now();
  let more = true;
  while (more && performance.now() - t0 < 10) more = core.step();
  send();
  if (more) kick();
}
function kick() {
  if (pumping) return;
  pumping = true;
  ch.port2.postMessage(0);
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'init') {
    ready = (async () => {
      db = db || await openDb();
      const wipe = [].concat(m.wipe || []);
      if (wipe.length && db) {
        await new Promise((res) => {
          const t = db.transaction(STORE, 'readwrite'), st = t.objectStore(STORE);
          for (const w of wipe) st.delete(range(w));
          t.oncomplete = t.onerror = t.onabort = res;
        });
      }
      world = m.world;
      core = new Core({ seed: m.seed, edits: await loadEdits(world) });
      self.postMessage({ type: 'ready', spawn: core.gen.findSpawn() });
      stored();
    })();
    return;
  }
  await ready;
  if (m.type === 'close') {
    // мир сменили: правки дописываются, и воркер закрывается сам
    await save();
    self.close();
    return;
  }
  if (!core) return;
  if (m.type === 'center') {
    core.setCenter(m.cx, m.cz, m.radius);
    send();
    kick();
  } else if (m.type === 'edit') {
    core.edit(m.x, m.y, m.z, m.id);
    core.flush();
    send();
    if (!saveTimer) saveTimer = setTimeout(save, 3000);
  } else if (m.type === 'edits') {
    for (let i = 0; i < m.list.length; i += 4) core.edit(m.list[i], m.list[i + 1], m.list[i + 2], m.list[i + 3]);
    core.flush();
    send();
    if (!saveTimer) saveTimer = setTimeout(save, 3000);
  } else if (m.type === 'save') {
    save().then(stored);
  }
};
