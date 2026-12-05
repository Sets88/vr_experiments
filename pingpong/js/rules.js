import { TABLE, GAME } from './config.js';
import { EV } from './physics.js';

// Правила настольного тенниса без графики: судья одного розыгрыша и счёт матча.
// Стороны — 'player' (половина стола z > 0) и 'npc' (z < 0).

const HW = TABLE.W / 2, HL = TABLE.L / 2;

export const other = (who) => (who === 'player' ? 'npc' : 'player');
export const sideOf = (z) => (z > 0 ? 'player' : 'npc');

// Судья розыгрыша. Игра сообщает ему, что случилось с мячом, он решает, чьё очко:
//   onPoint(winner, reason) — reason: 'net', 'out', 'miss' (не отбил), 'fault' (ошибка подачи),
//                             'volley' (удар с лёта), 'double' (второй удар подряд), 'own' (в свою половину)
//   onLet() — подача задела сетку и попала: переподача
export class Referee {
  constructor() {
    this.onPoint = null;
    this.onLet = null;
    this.reset();
  }

  reset() {
    this.live = false;
    this.last = null;      // кто ударил последним
    this.serve = false;    // мяч ещё летит с подачи и не принят
    this.own = 0;          // отскоков на половине ударившего
    this.opp = 0;          // отскоков на половине принимающего
    this.netHit = false;   // после удара мяч задел сетку
  }

  // Подающий ударил по подброшенному мячу.
  begin(by) {
    this.reset();
    this.live = true;
    this.last = by;
    this.serve = true;
  }

  // Удар ракеткой в розыгрыше; (x, z) — где был мяч.
  hit(by, x, z) {
    if (!this.live) return;
    if (by === this.last) return this.end(other(by), 'double');
    if (this.opp === 0) {
      // удар с лёта: над столом или пока мяч к нему летит — очко сопернику;
      // если мяч уже улетел за стол, он в ауте, как бы его ни поймали
      const s = by === 'player' ? 1 : -1;
      const beyond = z * s > HL || Math.abs(x) > HW;
      return beyond ? this.end(by, this.serve ? 'fault' : 'out') : this.end(this.last, 'volley');
    }
    this.last = by;
    this.serve = false;
    this.own = this.opp = 0;
    this.netHit = false;
  }

  // Отскок от стола на половине side.
  table(side) {
    if (!this.live) return;
    if (side === this.last) {
      if (this.opp >= 1) return this.end(this.last, 'miss');  // мяч вернулся через сетку сам — соперник не отбил
      if (this.serve && this.own === 0) { this.own = 1; return; }
      return this.end(other(this.last), this.serve ? 'fault' : this.netHit ? 'net' : 'own');
    }
    if (this.serve && this.own === 0) return this.end(side, 'fault');  // подача сразу на чужую половину
    this.opp++;
    if (this.opp === 1 && this.serve && this.netHit) {
      this.live = false;
      return this.onLet?.();
    }
    if (this.opp === 2) return this.end(this.last, 'miss');
  }

  net() {
    if (this.live) this.netHit = true;
  }

  // Мяч упал на пол, улетел или остановился.
  out() {
    if (!this.live) return;
    if (this.opp >= 1) return this.end(this.last, 'miss');
    this.end(other(this.last), this.netHit ? 'net' : this.serve ? 'fault' : 'out');
  }

  end(winner, reason) {
    this.live = false;
    this.onPoint?.(winner, reason);
  }
}

// Окно, в котором принимающий может законно ударить: отсчёты прогноза [от, до] — после первого
// отскока на его половине и до следующего события. null — мяч до него по правилам не дойдёт.
export function hitWindow(tr, ref, receiver) {
  let own = ref.own, start = ref.opp === 1 ? 0 : -1;
  for (const e of tr.events) {
    if (e.code === EV.NET) continue;
    if (start >= 0) return e.i > start ? [start, e.i] : null;
    if (e.code !== EV.TABLE) return null;
    if (sideOf(e.z) !== receiver) {
      if (ref.serve && own === 0) { own = 1; continue; }
      return null;
    }
    if (ref.serve && own === 0) return null;
    start = e.i + 1;
  }
  return start >= 0 && tr.n - 1 > start ? [start, tr.n - 1] : null;
}

// Счёт матча: партии до 11 с разницей в два, подача меняется каждые два очка, при 10:10 — каждое очко.
export class Score {
  constructor() { this.reset(1, 'player'); }

  reset(bestOf, first = 'player') {
    this.bestOf = bestOf;
    this.first = first;                 // кто подаёт первым в текущей партии
    this.pts = { player: 0, npc: 0 };
    this.games = { player: 0, npc: 0 };
    this.history = [];                  // счёт сыгранных партий
    this.winner = null;
  }

  get server() {
    const { player: p, npc: n } = this.pts, t = p + n, deuce = GAME.points - 1;
    const turn = p >= deuce && n >= deuce ? t : Math.floor(t / GAME.serveRun);
    return turn % 2 === 0 ? this.first : other(this.first);
  }

  // Возвращает, чем кончилось очко: 'point', 'game' или 'match'.
  add(who) {
    const o = other(who);
    this.pts[who]++;
    if (this.pts[who] < GAME.points || this.pts[who] - this.pts[o] < 2) return 'point';
    this.games[who]++;
    this.history.push({ ...this.pts });
    if (this.games[who] > this.bestOf / 2) {
      this.winner = who;
      return 'match';
    }
    this.pts.player = this.pts.npc = 0;
    this.first = other(this.first);
    return 'game';
  }
}
