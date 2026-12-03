import * as THREE from 'three';
import { Net } from '../../engine/js/net.js';
import { CFG } from './config.js';
import { Avatar, POSE_LEN, FLAG, STYLES } from './avatar.js';
import { handlers, HOST_SAYS, HOST_HEARS } from './netgame.js';

// Сеанс сетевой игры: комната, её игроки и всё, что ходит между ними.
//
// Комнату открывает хост — выбирает режим (кооператив или дуэль), размер карты и сложность и получает
// код из четырёх знаков. Остальные заходят по коду или ссылке (?room=КОД). До старта все гуляют по одной
// пустой карте («комнате») — её зерно раздаёт хост — и видят друг друга. Игру начинает хост.
// Кто пришёл, когда игра уже идёт, ждёт следующей: его карта ещё не та, что у остальных (synced === false).
// Хост ушёл — комната закрыта.
//
// Что ходит по сети:
//   надёжно — события комнаты (hello, lobby, set, full) и события игры (см. netgame.js);
//   быстро  — поза каждого игрока (POSE_HZ раз в секунду) и позы врагов от хоста (NPC_HZ).
// Для игры (game.net) сеанс — это { id, hostId, isHost, send(type, data, to) }.

const APP = 'vr-archers-3';   // общее имя комнат этой игры; меняется, когда протокол перестаёт быть совместимым
const POSE_HZ = 20, NPC_HZ = 15;

export class Session {
  // code — код комнаты, host — открываю её я. ctx — связь с остальной игрой (main.js):
  //   scene, game, app, state, player;
  //   pose(out)    — заполнить out моей позой (голова, лук, рука);
  //   rule()       — выбранный режим (спрашивает хост);
  //   apply(d)     — принять настройки хоста: { rule, size, diff };
  //   onLobby()    — все снова в комнате (пустая карта, игра не идёт);
  //   onChange()   — кто-то пришёл или ушёл, сменился хост и т. п. — перерисовать подписи;
  //   onError(text), onClosed(reason) — комната закрылась не по моей воле.
  static async open(code, host, ctx) {
    const s = new Session(code, host, ctx);
    const net = s.net = await Net.join(APP, code, {
      onJoin: (id) => s._join(id),
      onLeave: (id) => s._leave(id),
      onFast: (f, id) => s._fast(f, id),
      onError: (e) => s._error(e),
    });
    s.id = net.id;
    if (host) s.hostId = net.id;
    for (const type of Object.keys(handlers)) net.on(type, (d, from) => s._event(type, d, from));
    net.on('hello', (d, from) => s._hello(d, from));
    net.on('lobby', (d, from) => { if (from === s.hostId && !s.isHost) s._enter(d, true); });
    net.on('set', (d, from) => { if (from === s.hostId && !s.isHost) ctx.apply(d); });
    net.on('full', (d, from) => { if (!s.isHost && (!s.hostId || from === s.hostId)) s.close('The room is full', true); });
    ctx.game.net = s;
    ctx.app.keepAlive(true);
    return s;   // хосту остаётся позвать lobby() — открыть комнату
  }

  constructor(code, host, ctx) {
    this.code = code;
    this.isHost = host;
    this.ctx = ctx;
    this.game = ctx.game;
    this.net = null;
    this.id = '';
    this.hostId = null;        // у гостя — пока хост не поздоровался
    this.rule = 'coop';
    this.seed = 0;             // зерно карты-комнаты
    this.synced = host;        // моя карта — та же, что у хоста
    this.closed = false;
    this.byId = new Map();     // id → игрок (те же объекты, что в game.others)
    this.now = 0;
    this.poseT = 0;
    this.npcT = 0;
    this.buf = new Float32Array(POSE_LEN);
    this.out = {
      headQ: new THREE.Quaternion(), bowP: new THREE.Vector3(), bowQ: new THREE.Quaternion(), hand: new THREE.Vector3(),
      hasBow: false, hasHand: false, loaded: false, draw: 0, style: 'normal',
    };
  }

  get count() { return this.game.others.length + 1; }

  // Хост: почему игру сейчас начать нельзя ('' — можно).
  waiting() {
    if (this.rule === 'duel' && this.game.others.length !== 1) {
      return this.game.others.length ? 'A duel is for two — someone has to leave' : 'Waiting for an opponent…';
    }
    return '';
  }

  // Событие игры: to не задан — всем; задан — одному игроку (пустой — никому: хоста ещё нет).
  // Пока моя карта не та, что у остальных, я молчу.
  send(type, data = null, to) {
    if (this.closed || !this.synced) return;
    if (to === undefined) this.net.send(type, data);
    else if (to) this.net.send(type, data, to);
  }

  // ------------------------------------------------------------ комната

  _state() {
    return { rule: this.rule, size: this.game.world.size, diff: this.game.diff.id, seed: this.seed, playing: this.game.mode !== 'idle' };
  }

  // Хост: все в комнату — новая пустая карта. Так игра начинается, прерывается и меняет режим или размер карты.
  lobby() {
    this.rule = this.game.rule = this.ctx.rule();
    this.seed = this.game.freshSeed();
    this.game.practice(this.seed);
    this.net.send('lobby', this._state());
    this.ctx.onLobby();
  }

  // Хост: настройка, которая не трогает карту (сложность).
  set(d) {
    this.net.send('set', d);
  }

  // Гость: хост поздоровался — теперь известно, кто он и что в комнате.
  _hello(d, from) {
    if (this.isHost || this.hostId) return;
    this.hostId = from;
    this._enter(d, !d.playing);
  }

  // Гость: в комнату хоста. synced === false — там уже играют; подождём следующей игры на своей карте.
  _enter(d, synced) {
    this.rule = this.game.rule = d.rule;
    this.seed = d.seed;
    this.synced = synced;
    this.ctx.apply(d);
    this.game.practice(d.seed);
    this.ctx.onLobby();
  }

  _join(id) {
    if (this.closed || this.byId.has(id)) return;
    const g = this.game;
    if (this.isHost && g.others.length >= (this.rule === 'duel' ? 2 : CFG.maxPlayers) - 1) {
      this.net.send('full', null, id);
      return;
    }
    const o = {
      isPlayer: true, id, head: new THREE.Vector3(0, -100, 0), vel: new THREE.Vector3(), yaw: 0,
      alive: false, down: false, present: false, synced: false, seenAt: -10,
      stealth: 0, picked: false,   // карты усилений: заметность игрока (для врагов) и выбрал ли он карту в этом раунде
      lives: this.rule === 'duel' ? CFG.duelLives : CFG.lives,   // пока он не прислал свои
      avatar: new Avatar(this.ctx.scene),
    };
    this.byId.set(id, o);
    g.others.push(o);
    this._slots();
    if (this.isHost) {
      // пока игра не идёт, с каждым новым игроком комната строится заново: все встают в ряд на целой карте
      if (g.mode === 'idle') this.lobby();
      this.net.send('hello', this._state(), id);
    }
    this.ctx.onChange();
  }

  _leave(id) {
    const o = this.byId.get(id);
    if (!o) return;
    this.byId.delete(id);
    o.avatar.dispose();
    this.game.dropPlayer(o);
    if (id === this.hostId && !this.isHost) {
      this.close('The host left the room', true);
      return;
    }
    this._slots();
    this.ctx.onChange();
  }

  // Номера игроков — по порядку идентификаторов: у всех получаются одни и те же.
  _slots() {
    const g = this.game;
    const ids = [this.id, ...g.others.map((o) => o.id)].sort();
    g.slot = ids.indexOf(this.id);
    g.team = ids.length;
    for (const o of g.others) o.avatar.setSlot(ids.indexOf(o.id));
  }

  _error(e) {
    // «не соединились с соседом» приходит и про того, кто просто закрыл страницу посреди рукопожатия, —
    // игроку об этом говорим, только если он в комнате один (и ненадолго: см. onError в main.js)
    const text = e?.code === 'relay-failed' ? 'Cannot reach the signalling relays — check the connection.'
      : e?.code === 'peer-connect-failed' && !this.byId.size ? 'Someone could not connect directly (a strict NAT or firewall on one side).'
        : '';
    if (text) this.ctx.onError(text);
    else console.warn('net:', e?.message || e);
  }

  // Выйти из комнаты. notify — она закрылась не по моей воле (ушёл хост, нет мест): сказать об этом игре.
  close(reason = '', notify = false) {
    if (this.closed) return;
    this.closed = true;
    const g = this.game;
    for (const o of g.others) o.avatar.dispose();
    g.others.length = 0;
    this.byId.clear();
    g.net = null;
    g.rule = 'solo';
    g.down = false;
    g.slot = 0;
    g.team = 1;
    this.ctx.app.keepAlive(false);
    this.net?.leave();
    if (notify) this.ctx.onClosed(reason);
  }

  // ------------------------------------------------------------ события игры

  _event(type, d, from) {
    const o = this.byId.get(from);
    if (!o || this.closed) return;
    if (HOST_SAYS.has(type) && from !== this.hostId) return;
    if (HOST_HEARS.has(type) && !this.isHost) return;
    if (type === 'round') {
      this.rule = d.rule;
      this.synced = true;
    } else if (!this.synced) {
      return;
    }
    handlers[type](this.game, d, o);
    if (type === 'round') this.ctx.apply({ rule: d.rule });
  }

  // ------------------------------------------------------------ позы

  _fast(f, id) {
    const o = this.byId.get(id);
    if (!o) return;
    if (f[0] === 2) {
      if (id === this.hostId && !this.isHost && this.synced) this.game.applySnapshot(f);
      return;
    }
    if (f[0] !== 1 || f.length < POSE_LEN) return;
    o.seenAt = this.now;
    o.head.set(f[1], f[2], f[3]);
    o.vel.set(f[21], 0, f[22]);
    // курс взгляда — как app.headYaw: куда смотрит -Z головы
    const qx = f[4], qy = f[5], qz = f[6], qw = f[7];
    o.yaw = Math.atan2(2 * (qx * qz + qw * qy), 1 - 2 * (qx * qx + qy * qy));
    const flags = f[19];
    o.alive = !!(flags & FLAG.alive);
    o.down = !!(flags & FLAG.down);
    o.synced = !!(flags & FLAG.synced);
    const lives = Math.round(f[23]);
    if (lives !== o.lives) {
      o.lives = lives;
      if (this.rule === 'duel') this.game._hud();
    }
    o.avatar.set(f);
  }

  _sendPose() {
    const f = this.buf, g = this.game, p = this.ctx.player, out = this.out;
    this.ctx.pose(out);
    f[0] = 1;
    f[1] = p.head.x; f[2] = p.head.y; f[3] = p.head.z;
    f[4] = out.headQ.x; f[5] = out.headQ.y; f[6] = out.headQ.z; f[7] = out.headQ.w;
    f[8] = out.bowP.x; f[9] = out.bowP.y; f[10] = out.bowP.z;
    f[11] = out.bowQ.x; f[12] = out.bowQ.y; f[13] = out.bowQ.z; f[14] = out.bowQ.w;
    f[15] = out.hand.x; f[16] = out.hand.y; f[17] = out.hand.z;
    f[18] = out.draw;
    f[19] = (p.alive ? FLAG.alive : 0) | (g.down ? FLAG.down : 0) | (this.synced ? FLAG.synced : 0)
      | (out.hasBow ? FLAG.bow : 0) | (out.hasHand ? FLAG.hand : 0) | (out.loaded ? FLAG.loaded : 0);
    f[20] = Math.max(0, STYLES.indexOf(out.style));
    f[21] = p.vel.x; f[22] = p.vel.z;
    f[23] = g.lives;
    this.net.sendFast(f);
  }

  // Каждый кадр, перед game.update.
  update(dt) {
    if (this.closed) return;
    this.now += dt;
    const g = this.game;
    // пока я на заставке, меня на карте нет — и позы нет
    this.poseT -= dt;
    if (this.poseT <= 0 && this.ctx.state.mode !== 'none') {
      this.poseT = 1 / POSE_HZ;
      this._sendPose();
    }
    if (this.isHost && g.mode !== 'idle') {
      this.npcT -= dt;
      if (this.npcT <= 0) {
        this.npcT = 1 / NPC_HZ;
        const f = g.snapshot();
        if (f) this.net.sendFast(f);
      }
    }
    const coop = this.rule === 'coop';
    for (const o of g.others) {
      // на карте тот, кто недавно присылал позу и у кого та же карта, что у меня
      o.present = this.now - o.seenAt < 1.2 && o.synced && this.synced;
      if (!o.present) o.alive = false;
      // выбывший в кооперативе до следующего раунда не виден
      o.avatar.update(dt, o.present && !(coop && o.down && g.playing), coop);
    }
  }
}
