import { GAME, FOOT_Z, isStripe } from './config.js';
import { rackSpots } from './physics.js';

// Судья. Знает, чей ход, какие шары можно бить первыми, и по итогу удара решает, что дальше:
// фол или нет, продолжает ли бьющий, кто выиграл, какие шары вернуть на стол.
//
//   8-Ball    — после разбоя стол «открыт»: кто первым чисто забил шар, тому и достаётся эта группа
//               (сплошные 1–7 или полосатые 9–15). Своя группа сыграна — бей восьмёрку. Восьмёрка,
//               забитая раньше времени или с фолом, — поражение.
//   9-Ball    — первым надо задеть младший шар на столе; забивать можно любой. Чисто забитая девятка — победа.
//   Free play — считается любой забитый шар, игра до 8. Шары, забитые с фолом, уходят сопернику.
//
// Фол во всех режимах: биток в лузе, биток ничего не задел или задел первым не тот шар.
// После фола соперник ставит биток куда хочет («с руки»).

export const other = (who) => (who === 'player' ? 'npc' : 'player');

function shuffle(a, rnd) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class Rules {
  constructor() {
    this.mode = 'eight';
    this.turn = 'player';
    this.groups = { player: null, npc: null };   // 'solid' | 'stripe' | null
    this.score = { player: 0, npc: 0 };          // свободная игра
    this.open = true;
    this.breaking = true;
    this.winner = null;
    this.targets = [];                           // шары, которые сейчас можно бить первыми
  }

  start(mode, breaker) {
    this.mode = mode;
    this.turn = breaker;
    this.groups.player = this.groups.npc = null;
    this.score.player = this.score.npc = 0;
    this.open = true;
    this.breaking = true;
    this.winner = null;
    this.targets = [];
  }

  // Расстановка пирамиды: [{ id, x, z }].
  rack(rnd = Math.random) {
    if (this.mode === 'nine') {
      const spots = rackSpots([1, 2, 3, 2, 1], FOOT_Z);
      const rest = shuffle([2, 3, 4, 5, 6, 7, 8], rnd);
      const ids = [1, rest[0], rest[1], rest[2], 9, rest[3], rest[4], rest[5], rest[6]];
      return ids.map((id, i) => ({ id, ...spots[i] }));
    }
    const spots = rackSpots([1, 2, 3, 4, 5], FOOT_Z);
    if (this.mode === 'free') {
      const ids = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], rnd);
      return ids.map((id, i) => ({ id, ...spots[i] }));
    }
    // восьмёрка — в середине третьего ряда, в задних углах — сплошной и полосатый
    const solids = shuffle([1, 2, 3, 4, 5, 6, 7], rnd), stripes = shuffle([9, 10, 11, 12, 13, 14, 15], rnd);
    const ids = new Array(15);
    ids[4] = 8;
    const flip = rnd() < 0.5;
    ids[10] = flip ? solids.pop() : stripes.pop();
    ids[14] = flip ? stripes.pop() : solids.pop();
    const rest = shuffle([...solids, ...stripes], rnd);
    for (let i = 0; i < 15; i++) if (ids[i] === undefined) ids[i] = rest.pop();
    return ids.map((id, i) => ({ id, ...spots[i] }));
  }

  inGroup(id, who) {
    const g = this.groups[who];
    if (!g || id === 8 || id === 0) return false;
    return (g === 'stripe') === isStripe(id);
  }

  // Какие шары бьющий вправе задеть первыми. Запоминается в this.targets до следующего вызова.
  legal(balls, who = this.turn) {
    const on = balls.filter((b) => b.on && b.id !== 0).map((b) => b.id);
    let t;
    if (this.mode === 'nine') t = on.length ? [Math.min(...on)] : [];
    else if (this.mode === 'free') t = on;
    else if (this.open) {
      t = on.filter((id) => id !== 8);
      if (!t.length) t = on;
    } else {
      t = on.filter((id) => this.inGroup(id, who));
      if (!t.length) t = on.filter((id) => id === 8);
    }
    this.targets = t;
    return t;
  }

  // Шары, которые игроку who осталось забить (для табло).
  remaining(balls, who) {
    const on = balls.filter((b) => b.on && b.id !== 0).map((b) => b.id);
    if (this.mode === 'eight') return this.open ? [] : on.filter((id) => this.inGroup(id, who));
    return on;
  }

  // Итог удара. shot: { first — первый задетый битком шар или -1, pocketed — номера забитых, scratch — биток в лузе }.
  // balls — стол после удара. Возвращает вердикт и сам переводит ход.
  //   { foul, reason, keep — бьющий продолжает, next, inHand, winner, respot: [номера], assigned, potted }
  resolve(balls, shot) {
    const who = this.turn, opp = other(who);
    const v = { shooter: who, foul: false, reason: '', keep: false, next: opp, inHand: false, winner: null, respot: [], assigned: false, potted: shot.pocketed.length };

    if (shot.scratch) { v.foul = true; v.reason = 'scratch'; }
    else if (shot.first < 0) { v.foul = true; v.reason = 'nohit'; }
    else if (!this.targets.includes(shot.first)) { v.foul = true; v.reason = 'wrong'; }

    if (this.mode === 'eight') this._eight(balls, shot, v, who, opp);
    else if (this.mode === 'nine') this._nine(shot, v, who, opp);
    else this._free(balls, shot, v, who, opp);

    this.breaking = false;
    if (v.winner) {
      this.winner = v.winner;
      v.keep = false;
      return v;
    }
    if (v.foul) {
      v.keep = false;
      v.inHand = 'table';
    }
    v.next = v.keep ? who : opp;
    this.turn = v.next;
    return v;
  }

  _eight(balls, shot, v, who, opp) {
    const potted = shot.pocketed.filter((id) => id !== 8);
    if (shot.pocketed.includes(8)) {
      if (this.breaking) v.respot.push(8);   // восьмёрка с разбоя возвращается на стол
      else {
        const onEight = this.targets.length === 1 && this.targets[0] === 8;
        v.winner = onEight && !v.foul ? who : opp;
        v.reason = v.winner === who ? 'eight' : v.foul ? 'eightfoul' : 'eightearly';
        return;
      }
    }
    if (v.foul) return;
    if (this.breaking) {
      v.keep = shot.pocketed.length > 0;
      return;
    }
    if (this.open) {
      if (!potted.length) return;
      const stripe = isStripe(potted[0]);
      this.groups[who] = stripe ? 'stripe' : 'solid';
      this.groups[opp] = stripe ? 'solid' : 'stripe';
      this.open = false;
      v.assigned = true;
      v.keep = true;
      return;
    }
    v.keep = potted.some((id) => this.inGroup(id, who));
  }

  _nine(shot, v, who) {
    const nine = shot.pocketed.includes(9);
    if (v.foul) {
      if (nine) v.respot.push(9);
      return;
    }
    if (nine) {
      v.winner = who;
      v.reason = 'nine';
      return;
    }
    v.keep = shot.pocketed.length > 0;
  }

  _free(balls, shot, v, who, opp) {
    const n = shot.pocketed.length;
    this.score[v.foul ? opp : who] += n;
    v.keep = !v.foul && n > 0;
    const left = balls.filter((b) => b.on && b.id !== 0).length;
    for (const p of [who, opp]) {
      if (this.score[p] >= GAME.freeTarget) v.winner = p;
    }
    if (!v.winner && left === 0) v.winner = this.score.player >= this.score.npc ? 'player' : 'npc';
    if (v.winner) v.reason = 'score';
  }
}
