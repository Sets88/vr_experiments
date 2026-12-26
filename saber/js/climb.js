import { CFG } from './config.js';

// Провалы в дороге и рукоходы над ними, стена со скобами и тросы с неё (сами они — в road.js).
//
// В шлеме: рука у перекладины или скобы — сжать хват, и она держится. Пока хоть одна рука держится, тело висит
// и идёт туда, куда его тянут: рука неподвижна в мире, двигается всё остальное (как лазание во frontier).
// Перехватываясь рукой за рукой, игрок перебирается через провал или лезет на стену. Отпустил обе над
// провалом — упал: это стоит здоровья и возвращает на край, с которого начал. Меч и нож при этом на поясе —
// хват нужен перекладине; но висеть можно и на одной руке, а второй отмахиваться.
//
// Стена: по скобам — вверх, у самого верха стойки лестницы переходят в поручни над площадкой; отпустивший скобы
// у верха выбирается на площадку сам (mantle). С дальнего края площадки вниз идут тросы: взялся за рукоять —
// она поехала, тело висит на ней; внизу ноги встают на дорогу. Отпустил по дороге или шагнул с площадки —
// упал, и чем выше, тем больнее.
//
// На экране игрок сам повисает, когда идёт под рукоходом, сам лезет по лестнице, в которую упёрся, и сам едет
// по тросу, дойдя до рукояти.
//
// Высота перекладин и рукоятей подстраивается под рост: чуть выше глаз стоящего игрока.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const _h = [0, 0, 0];

export class Climb {
  constructor(game) {
    this.game = game;
    this.grab = [null, null];      // точка мира, за которую держится рука, или null
    this.kind = ['', ''];          // за что: 'bar' — рукоход, 'wall' — лестница, 'zip' — рукоять троса
    this.off = [[0, 0, 0], [0, 0, 0]];      // рука на рукояти: где она относительно её середины
    this.last = 0;                 // какая рука взялась последней: она и ведёт тело
    this.hang = false;
    this.y = 0;                    // на столько игрок сейчас выше (ниже) дороги
    this.vy = 0;
    this.peak = 0;                 // с какой высоты он падает
    this.eye = 1.6;                // высота глаз стоящего игрока
    this.barY = clamp(1.6 + CFG.pit.up, CFG.pit.y[0], CFG.pit.y[1]);
    this.safe = [0, CFG.startZ];   // где он в последний раз твёрдо стоял
    this.wall = null;              // стена, на лестнице которой он висит
    this.zip = null;               // трос, по которому едет: { w, li }
    this.mantle = null;            // стена, на площадку которой он сейчас выбирается
    this.told = null; this.toldW = null; this.toldTop = null;
  }

  reset() {
    this.grab[0] = this.grab[1] = null;
    this.kind[0] = this.kind[1] = '';
    this.hang = false;
    this.y = this.vy = this.peak = 0;
    this.safe[0] = 0; this.safe[1] = CFG.startZ;
    this.wall = this.zip = this.mantle = null;
    this.told = this.toldW = this.toldTop = null;
  }

  // Рука i отпустила то, за что держалась.
  release(i, head) {
    const kind = this.kind[i], w = this.wall;
    this.grab[i] = null; this.kind[i] = '';
    // отпустил лестницу у самого верха, ещё не встав на площадку, — выбирается на неё
    if (kind === 'wall' && w && !this.grab[1 - i] && this.y > w.h - CFG.wall.mantle && head.z > w.z1 - 0.2 && this.game.state === 'play') this.mantle = w;
  }

  // ctl — как у Game.update. Двигает игрока: правит ctl.head и руки, тележку шлема — через hooks.shift.
  update(dt, ctl) {
    const g = this.game, road = g.road, P = CFG.pit, W = CFG.wall, head = ctl.head, play = g.state === 'play';
    let pit = road.pitAt(head.z);
    const close = road.pitAt(head.z, 8);
    let zone = null;      // стена, у которой он сейчас: от подхода к ней до конца тросов
    for (const w of road.walls) if (head.z < w.z1 + 9 && head.z > w.ze - 3) zone = w;
    // рост игрока (присевший не в счёт) — и по нему высота перекладин; у самого провала и у стены она уже не меняется
    const eye = head.y - this.y;
    if (!close && !zone && !this.hang && this.y === 0 && play) {
      if (eye > this.eye - 0.12) this.eye += (eye - this.eye) * Math.min(1, dt * 1.5);
      this.barY = clamp(this.eye + P.up, P.y[0], P.y[1]);
    }
    if (play && close && this.told !== close) {
      this.told = close;
      g.hud.msg(ctl.vr ? 'A gap: grip the bars overhead, cross hand over hand' : 'A gap: walk under the bars to cross', '#9fd8ff', 4.5);
    }
    if (play && zone && this.toldW !== zone && head.z > zone.z1) {
      this.toldW = zone;
      g.hud.msg(ctl.vr ? 'A wall: grip the rungs and climb, hand over hand' : 'A wall: walk into a ladder to climb it', '#9fd8ff', 4.5);
    }
    if (play && zone && this.toldTop !== zone && this.y > zone.h - 0.05 && !this.hang && !this.mantle && road.floorAt(head.z) > 0) {
      this.toldTop = zone;
      g.hud.msg(ctl.vr ? 'Grip a cable handle at the far edge and ride down' : 'Walk into a cable handle to ride down', '#9fd8ff', 4.5);
    }
    if (!play) this.mantle = null;
    let dx = 0, dy = 0, dz = 0;
    if (ctl.vr) {
      for (let i = 0; i < 2; i++) {
        const h = ctl.hands[i];
        if (this.grab[i]) { if (!h.on || !h.grip || !play) this.release(i, head); continue; }
        if (!play || !h.on || !h.gripDown || g.arms.h[i].item) continue;
        let kind = '';
        if (road.handleAt(h.pos.x, h.pos.y, h.pos.z, this.barY)) {
          const w = road.zip[0], li = road.zip[1];
          // за две рукояти разом не едут
          if (this.zip && (this.zip.w !== w || this.zip.li !== li) && this.kind[1 - i] === 'zip') this.release(1 - i, head);
          this.zip = { w, li };
          road.handle(w, li, this.barY, _h);
          const o = this.off[i];
          o[0] = h.pos.x - _h[0]; o[1] = h.pos.y - _h[1]; o[2] = h.pos.z - _h[2];
          kind = 'zip';
        } else {
          const w = road.rungAt(h.pos.x, h.pos.y, h.pos.z);
          if (w) { this.wall = w; kind = 'wall'; } else if (road.holdAt(h.pos.x, h.pos.y, h.pos.z, this.barY)) kind = 'bar';
        }
        if (!kind) continue;
        this.grab[i] = [h.pos.x, h.pos.y, h.pos.z];
        this.kind[i] = kind;
        this.last = i;
        this.mantle = null;
        h.gripDown = false;      // этот хват — за перекладину, а не за вещь
        g.hooks.pulse(i, 0.7, 40);
        g.sfx.grab();
      }
      if (this.kind[0] !== 'zip' && this.kind[1] !== 'zip') this.zip = null;
    }
    this.ride(dt, play);
    if (ctl.vr) {
      // руки на рукояти едут вместе с ней
      if (this.zip) {
        road.handle(this.zip.w, this.zip.li, this.barY, _h);
        for (let i = 0; i < 2; i++) if (this.kind[i] === 'zip') { const a = this.grab[i], o = this.off[i]; a[0] = _h[0] + o[0]; a[1] = _h[1] + o[1]; a[2] = _h[2] + o[2]; }
      }
      const k = this.grab[this.last] ? this.last : this.grab[1 - this.last] ? 1 - this.last : -1;
      this.hang = k >= 0;
      if (k >= 0) {
        // рука остаётся на своём месте в мире: тело идёт навстречу её движению
        const a = this.grab[k], p = ctl.hands[k].pos, kind = this.kind[k];
        dx = a[0] - p.x; dy = a[1] - p.y; dz = a[2] - p.z;
        const l = Math.hypot(dx, dy, dz);
        if (l > 0.25) { dx *= 0.25 / l; dy *= 0.25 / l; dz *= 0.25 / l; }
        // ниже пола не опуститься, сквозь перекладины и выше площадки не подняться: тогда рука скользит по
        // тому, за что держится (рукоять троса не скользит: она сама везёт)
        const lo = kind === 'bar' ? 0 : road.floorAt(head.z), hi = kind === 'bar' ? 0.45 : kind === 'wall' ? this.wall.h : Infinity;
        const ny = clamp(this.y + dy, lo, Math.max(lo, hi));
        dy = ny - this.y;
        if (kind !== 'zip') a[1] = p.y + dy;
        if (kind === 'wall') {
          // сквозь стену не пролезть — только поверх
          const w = this.wall, min = w.z1 + CFG.playerRadius;
          if (ny < w.h - 0.03 && head.z >= min - 0.06 && head.z + dz < min) { dz = min - head.z; a[2] = p.z + dz; }
        }
        this.vy = 0;
        this.peak = ny;
      }
    } else if (this.zip) {
      // на экране: едет, пока рукоять не встанет
      const t = this.zip.w.trol[this.zip.li];
      road.handle(this.zip.w, this.zip.li, this.barY, _h);
      dx = _h[0] - head.x; dz = _h[2] - head.z;
      dy = Math.max(road.floorAt(_h[2]), _h[1] - this.barY) - this.y;
      this.hang = true;
      this.vy = 0;
      this.peak = this.y + dy;
      if (t.u >= W.zip - 1e-3 || !play) this.zip = null;
    } else {
      this.hang = play && !!pit && this.y > -0.3 && P.lanes.some((lx) => Math.abs(head.x - lx) < P.rail + 0.18);
      if (this.hang) { dy = -this.y * Math.min(1, dt * 10); this.vy = 0; }
      else if (play) {
        const lane = (pad) => W.lanes.findIndex((lx) => Math.abs(head.x - lx) < pad);
        // упёрся в лестницу — лезет; на площадке дошёл до рукояти — едет
        const w = road.wallAt(head.z, CFG.playerRadius + 0.08);
        if (w && head.z > w.z1 + 0.2 && this.y <= w.h + 0.01 && lane(W.rail + 0.18) >= 0) {
          this.hang = true;
          dy = Math.min(W.climbDesk * dt, w.h - this.y);
          this.vy = 0;
          this.peak = this.y + dy;
        } else if (w && this.y > w.h - 0.05 && head.z < w.zs + 0.35) {
          const li = lane(0.5);
          if (li >= 0 && w.trol[li].u < 0.05) { this.zip = { w, li }; this.hang = true; g.sfx.grab(); }
        }
      }
    }
    if (this.mantle) {
      // выбирается на площадку: сначала вверх, потом вперёд
      const w = this.mantle;
      dy = Math.min(w.h - this.y, 3.2 * dt);
      if (this.y + dy >= w.h - 0.02) dz = Math.max(-2.6 * dt, w.z1 - 0.5 - head.z);
      this.vy = 0;
      this.peak = this.y + dy;
      if (head.z + dz <= w.z1 - 0.45) this.mantle = null;
    } else if (!this.hang) {
      const fl = road.floorAt(head.z);
      // уже ниже дороги — из провала в сторону не выйти
      if (!pit && this.y < -0.25) {
        pit = road.pitAt(head.z, 2.5);
        if (pit) dz = (head.z > pit.zc ? pit.z1 - 0.05 : pit.z0 + 0.05) - head.z;
      }
      if (!pit && this.y < fl && this.y > -0.25) { dy = fl - this.y; this.vy = 0; this.peak = fl; }      // оказался в толще стены — наверх
      else if (pit || this.y !== fl) {
        this.vy -= 9.8 * dt;
        let ny = Math.max(this.y + this.vy * dt, -(P.depth - 1.9));
        if (!pit && ny <= fl) {
          ny = fl; this.vy = 0;
          // упал с высоты
          const drop = this.peak - fl;
          this.peak = fl;
          if (drop > W.free && play) { g.fx.flash(0x000000, 0.5); g.hurt((drop - W.free) * W.dmg, 0, 0); }
        }
        dy = ny - this.y;
      } else {
        this.peak = fl;
        if (fl === 0 && !road.pitAt(head.z, 0.9)) { this.safe[0] = head.x; this.safe[1] = head.z; }
      }
    }
    this.y += dy;
    if (this.y < -3.4 && play) { this.fell(ctl); return; }
    if (!dx && !dy && !dz) return;
    head.x += dx; head.y += dy; head.z += dz;
    for (const h of ctl.hands) {
      h.pos.x += dx; h.pos.y += dy; h.pos.z += dz;
      const e = h.m.elements;
      e[12] += dx; e[13] += dy; e[14] += dz;
    }
    g.hooks.shift?.(dx, dy, dz);
  }

  // Рукояти тросов: та, за которую держатся, едет вниз, разгоняясь, и тормозит у конца; брошенная — чуть погодя
  // возвращается наверх.
  ride(dt, play) {
    const W = CFG.wall, z = this.zip;
    for (const w of this.game.road.walls) {
      for (let li = 0; li < w.trol.length; li++) {
        const t = w.trol[li];
        t.held = !!z && z.w === w && z.li === li && play;
        if (t.held) {
          const left = W.zip - t.u, cap = left < W.zipBrake ? Math.max(1.2, W.zipSpeed * left / W.zipBrake) : W.zipSpeed;
          t.v = Math.min(cap, t.v + W.zipAcc * dt);
          t.u += t.v * dt;
          if (t.u >= W.zip) { t.u = W.zip; t.v = 0; }
          t.idle = 0;
        } else {
          t.v = 0;
          if (t.u > 0 && (t.idle += dt) > W.zipBack) t.u = Math.max(0, t.u - 9 * dt);
        }
      }
    }
  }

  // Упал в провал: это стоит здоровья; живой — снова на краю, с которого начинал.
  fell(ctl) {
    const g = this.game;
    g.fx.flash(0x000000, 1);
    g.hurt(CFG.pit.dmg, 0, 0);
    if (g.state !== 'play') return;
    ctl.head.x = this.safe[0]; ctl.head.y -= this.y; ctl.head.z = this.safe[1];
    this.grab[0] = this.grab[1] = null;
    this.kind[0] = this.kind[1] = '';
    this.hang = false;
    this.y = this.vy = this.peak = 0;
    this.zip = this.mantle = null;
    g.hooks.place(this.safe[0], this.safe[1]);
    g.hud.msg('You fell. Back to the edge', '#ff9a7a', 2.5);
  }
}
