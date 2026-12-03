// Сеть между игроками без своего сервера: peer-to-peer через WebRTC.
//
// Игроки находят друг друга по коду комнаты. Адресами (SDP) они обмениваются через публичные
// Nostr-релеи — этим занимается Trystero (engine/vendor/trystero-nostr.js); внешний адрес подсказывают
// публичные STUN-серверы. После этого данные идут напрямую между браузерами, по двум каналам
// на каждого соседа:
//   надёжный (с порядком) — события игры: send(type, data, to) / on(type, fn);
//   быстрый (без повторов и без порядка) — позы, которые устаревают через кадр: sendFast / onFast.
// Каналы свои, а не Trystero: от него нужно только соединение. Оба заранее оговорены (negotiated) —
// открываются без пересогласования, как только обе стороны их создали.
//
// Модуль (и Trystero вместе с ним) загружается, только когда игрок выбирает сетевой режим.

const REL_ID = 40, FAST_ID = 41;   // номера каналов; у Trystero свой канал — 0 или 1
const HELLO = '\u0001', ACK = '\u0002';

export class Net {
  // appId — имя игры (у каждой свои комнаты), roomId — код комнаты.
  // handlers: onJoin(id), onLeave(id), onFast(Float32Array, id), onError(err).
  // Зовут их не раньше, чем join вернёт сеть: сосед считается подключённым только после обмена приветствиями.
  static async join(appId, roomId, handlers = {}) {
    const { joinRoom } = await import('../vendor/trystero-nostr.js');
    const net = new Net();
    Object.assign(net, handlers);
    // identity: 'none' — одноразовый идентификатор: ничего не пишется в хранилище браузера,
    // и две вкладки одного браузера — это два разных игрока
    const room = net._room = joinRoom({ appId, identity: 'none' }, roomId);
    room.onError((e) => net.onError?.(e));
    net.id = (await room.getSelf()).peerId;
    // replay — и те соседи, что успели подключиться, пока мы узнавали свой идентификатор
    room.onPeerJoin(({ peerId }) => net._add(peerId), { replay: true });
    room.onPeerLeave(({ peerId }) => net._drop(peerId));
    return net;
  }

  constructor() {
    this.id = '';             // мой идентификатор в комнате
    this.peers = new Map();   // id → { id, rel, fast, ready } — ready: надёжный канал проверен в обе стороны
    this.onJoin = null;
    this.onLeave = null;
    this.onFast = null;
    this.onError = null;
    this._on = new Map();
    this._room = null;
    this._closed = false;
  }

  // Идентификаторы соседей, с которыми уже можно говорить.
  get ids() {
    const out = [];
    for (const p of this.peers.values()) if (p.ready) out.push(p.id);
    return out;
  }

  on(type, fn) {
    this._on.set(type, fn);
  }

  // Событие type с данными data (всё, что переживает JSON) — соседу to или, если to не задан, всем.
  send(type, data = null, to = null) {
    const text = JSON.stringify([type, data]);
    if (to) {
      const p = this.peers.get(to);
      if (p?.ready && p.rel.readyState === 'open') p.rel.send(text);
      return;
    }
    for (const p of this.peers.values()) if (p.ready && p.rel.readyState === 'open') p.rel.send(text);
  }

  // Числа, которые не жалко потерять (позы). Если канал забит — пакет просто пропускается.
  sendFast(floats, to = null) {
    for (const p of this.peers.values()) {
      if (to && p.id !== to) continue;
      const ch = p.fast;
      if (p.ready && ch.readyState === 'open' && ch.bufferedAmount < 32768) ch.send(floats);
    }
  }

  async leave() {
    if (this._closed) return;
    this._closed = true;
    for (const id of [...this.peers.keys()]) this._drop(id, true);
    try { await this._room?.leave(); } catch { /* уже закрыта */ }
  }

  _add(id) {
    if (this._closed || this.peers.has(id)) return;
    const pc = this._room.getPeers()[id]?.connection;
    if (!pc) {
      this.onError?.(new Error(`no direct connection to peer ${id}`));
      return;
    }
    let rel, fast;
    try {
      rel = pc.createDataChannel('game', { negotiated: true, id: REL_ID });
      fast = pc.createDataChannel('pose', { negotiated: true, id: FAST_ID, ordered: false, maxRetransmits: 0 });
    } catch (err) {
      this.onError?.(err);
      return;
    }
    fast.binaryType = 'arraybuffer';
    const peer = { id, rel, fast, ready: false, timer: 0 };
    this.peers.set(id, peer);

    // Сосед мог ещё не создать свой конец канала — тогда сообщение пропадёт. Поэтому сначала
    // здороваемся, пока не услышим ответ, и только потом считаем соседа подключённым.
    const hello = () => { if (rel.readyState === 'open') rel.send(HELLO); };
    const ready = () => {
      if (peer.ready || this._closed) return;
      peer.ready = true;
      clearInterval(peer.timer);
      this.onJoin?.(id);
    };
    rel.onopen = () => {
      hello();
      peer.timer = setInterval(hello, 250);
    };
    if (rel.readyState === 'open') rel.onopen();
    rel.onmessage = (e) => {
      if (e.data === HELLO) {
        if (rel.readyState === 'open') rel.send(ACK);   // канал мог уже закрываться
        ready();
        return;
      }
      if (e.data === ACK) { ready(); return; }
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      this._on.get(msg[0])?.(msg[1], id);
    };
    rel.onclose = () => this._drop(id);
    fast.onmessage = (e) => this.onFast?.(new Float32Array(e.data), id);
  }

  _drop(id, quiet = false) {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    clearInterval(p.timer);
    p.rel.onclose = null;
    try { p.rel.close(); p.fast.close(); } catch { /* соединение уже разорвано */ }
    if (p.ready && !quiet) this.onLeave?.(id);
  }
}
