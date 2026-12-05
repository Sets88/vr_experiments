import { SLOTS, MAX_LEVEL, GEAR, priceOf } from './config.js';
import { TOURNAMENTS, TIERS } from './tournaments.js';
import { VENUE_NAMES } from './venues.js';

// Экран карьеры: список турниров, карточка ближайшего боя, магазин, итог боя и пауза.
// Рисует на Screen (ui3d.js) и разбирает нажатия; что делать дальше — вход в турнир, бой, смена площадки —
// решает main.js через hooks.

const W = 1600, H = 1000;
const INK = '#ffffff', MUTED = 'rgba(170,200,228,0.9)', DIM = 'rgba(150,170,195,0.6)', GOLD = '#ffe14d', GOOD = '#7dffb0', BAD = '#ff8a8a';
const PER_PAGE = 7;
const money = (v) => `$${Math.round(v).toLocaleString('en-US')}`;
const pct = (v) => `${Math.round(v * 100)}%`;
const condColor = (c) => (c >= GEAR.half ? '#3ddc84' : c >= 0.25 ? '#ffd23a' : '#ff5a5a');

export class Hub {
  // hooks: enter(t) — вошли в турнир, fight() — начать бой, leave() — турнир закончен или брошен,
  //        resume(), forfeit() — пауза посреди боя, changed() — карьера изменилась (деньги, вещи), sound(name)
  constructor(screen, career, hooks) {
    this.screen = screen;
    this.career = career;
    this.hooks = hooks;
    this.view = 'list';       // list | bout | shop | result | pause
    this.page = 0;
    this.sel = null;          // выбранный турнир
    this.slot = SLOTS[0].id;
    this.confirm = null;      // кнопка, которая ждёт второго нажатия
    this.msg = '';
    this.report = null;
    this.result = null;
    this.opp = null;
    this.pick();
  }

  // Выбрать в списке самый дорогой турнир из тех, что по карману (если денег нет совсем — первый бесплатный).
  pick() {
    const m = this.career.money;
    let i = 0;
    TOURNAMENTS.forEach((t, k) => { if (t.fee > 0 && t.fee <= m) i = k; });
    this.sel = TOURNAMENTS[i].id;
    this.page = Math.floor(i / PER_PAGE);
  }

  // Открыть экран на том, что сейчас важно: идущий турнир или список.
  home() {
    this.view = this.career.active ? 'bout' : 'list';
    this.opp = this.career.opponent();
    this.confirm = null;
    this.msg = '';
    if (!this.career.active) this.pick();
    this.draw();
  }

  showResult(result, report) {
    this.result = result;
    this.report = report;
    this.view = 'result';
    this.confirm = null;
    this.msg = '';
    this.draw();
  }

  showPause() {
    this.view = 'pause';
    this.confirm = null;
    this.draw();
  }

  click(id) {
    const { career, hooks } = this;
    const twice = (key) => {   // опасные кнопки срабатывают со второго нажатия
      if (this.confirm === key) { this.confirm = null; return true; }
      this.confirm = key;
      return false;
    };
    if (id !== this.confirm) this.confirm = id === 'withdraw' || id === 'forfeit' ? this.confirm : null;
    this.msg = '';
    let sound = 'click';

    if (id === 'tab:fights') this.view = career.active ? 'bout' : 'list';
    else if (id === 'tab:shop') this.view = 'shop';
    else if (id.startsWith('t:')) this.sel = id.slice(2);
    else if (id === 'page:prev') this.page = Math.max(0, this.page - 1);
    else if (id === 'page:next') this.page = Math.min(Math.ceil(TOURNAMENTS.length / PER_PAGE) - 1, this.page + 1);
    else if (id === 'enter') {
      const t = TOURNAMENTS.find((x) => x.id === this.sel);
      if (t && career.enter(t)) {
        this.opp = career.opponent();
        this.view = 'bout';
        sound = t.fee ? 'cash' : 'click';
        hooks.enter(t);
      } else sound = 'deny';
    } else if (id === 'fight') {
      hooks.sound('click');
      hooks.fight();
      return;
    } else if (id === 'withdraw') {
      if (twice('withdraw')) {
        career.withdraw();
        this.opp = null;
        this.view = 'list';
        this.pick();
        hooks.leave();
      }
    } else if (id.startsWith('slot:')) this.slot = id.slice(5);
    else if (id.startsWith('buy:')) sound = career.buy(this.slot, Number(id.slice(4))) ? 'cash' : 'deny';
    else if (id === 'repair') sound = career.repair(this.slot) ? 'cash' : 'deny';
    else if (id.startsWith('wear:')) { if (career.wear(this.slot, Number(id.slice(5)))) hooks.changed(); }
    else if (id.startsWith('kit:')) { if (career.kit(Number(id.slice(4)))) hooks.changed(); }
    else if (id === 'repairall') sound = career.repairAll() ? 'cash' : 'deny';
    else if (id === 'continue') {
      const next = this.report?.next;
      this.report = this.result = null;
      this.opp = career.opponent();
      this.view = next ? 'bout' : 'list';
      if (!next) { this.pick(); hooks.leave(); } else hooks.enter(career.tournament());
    } else if (id === 'resume') {
      hooks.sound('click');
      hooks.resume();
      return;
    } else if (id === 'forfeit') {
      if (twice('forfeit')) { hooks.forfeit(); return; }
    }
    if (sound === 'deny') this.msg = 'Not enough money';
    hooks.sound(sound);
    if (sound === 'cash') hooks.changed();
    this.draw();
  }

  // ------------------------------------------------------------------ рисование

  draw() {
    const s = this.screen, c = s.begin();
    s.box(4, 4, W - 8, H - 8, 36, 'rgba(8,12,24,0.96)', 'rgba(90,220,255,0.75)', 5);
    if (this.view === 'pause') this.drawPause(s);
    else if (this.view === 'result') this.drawResult(s);
    else {
      this.header(s);
      if (this.view === 'shop') this.drawShop(s);
      else if (this.view === 'bout') this.drawBout(s);
      else this.drawList(s);
      if (this.msg) s.text(this.msg, W / 2, H - 22, { size: 30, weight: 700, color: BAD, align: 'center' });
    }
    c.globalAlpha = 1;
    s.end();
  }

  header(s) {
    const st = this.career.s;
    s.text('BOXING', 44, 84, { size: 64, weight: 900, color: '#5adcff' });
    s.text('CAREER', 300, 84, { size: 64, weight: 900 });
    s.text(`${this.career.name}   ·   ${st.wins} W  (${st.kos} KO)   ·   ${st.losses} L`, 600, 80, { size: 36, weight: 600, color: MUTED, max: 640 });
    s.text(money(st.money), W - 44, 86, { size: 68, weight: 900, color: GOLD, align: 'right' });
    const shop = this.view === 'shop';
    s.button('tab:fights', 44, 112, 330, 70, this.career.active ? 'NEXT BOUT' : 'TOURNAMENTS', { active: !shop });
    s.button('tab:shop', 390, 112, 250, 70, 'SHOP', { active: shop });
    const worst = this.career.worst();
    if (worst && !shop) {
      s.text(`${worst.slot.name} worn out: ${pct(worst.cond)} — repair in the shop`, 670, 158, { size: 28, weight: 600, color: BAD, max: 880 });
    }
  }

  drawList(s) {
    const c = s.ctx, career = this.career, m = career.money;
    const pages = Math.ceil(TOURNAMENTS.length / PER_PAGE);
    const x = 44, w = 940, rh = 92;
    TOURNAMENTS.slice(this.page * PER_PAGE, (this.page + 1) * PER_PAGE).forEach((t, i) => {
      const y = 204 + i * (rh + 8), sel = t.id === this.sel, can = t.fee <= m;
      s.box(x, y, w, rh, 18, sel ? 'rgba(53,200,245,0.2)' : 'rgba(255,255,255,0.05)', sel ? '#35c8f5' : 'rgba(120,200,255,0.25)', sel ? 4 : 2);
      c.globalAlpha = can ? 1 : 0.45;
      s.text(t.name, x + 22, y + 40, { size: 34, weight: 800, max: 520 });
      s.text(`${t.tierName} · ${VENUE_NAMES[t.venue]} · ${t.stages.length} ${t.stages.length > 1 ? 'bouts' : 'bout'} × ${t.rounds} rounds`, x + 22, y + 76, { size: 24, color: MUTED, max: 560 });
      s.text(t.fee ? money(t.fee) : 'FREE', x + w - 230, y + 56, { size: 34, weight: 700, color: t.fee ? INK : GOOD, align: 'right' });
      s.text(money(t.prize), x + w - 22, y + 56, { size: 38, weight: 800, color: GOLD, align: 'right' });
      s.text('entry', x + w - 230, y + 82, { size: 20, color: DIM, align: 'right' });
      s.text('prize', x + w - 22, y + 82, { size: 20, color: DIM, align: 'right' });
      const won = career.wonCount(t.id);
      if (won) s.text(`★ won${won > 1 ? ' ×' + won : ''}`, x + w - 380, y + 40, { size: 24, weight: 700, color: GOLD, align: 'right' });
      c.globalAlpha = 1;
      s.region(`t:${t.id}`, x, y, w, rh);
    });
    s.button('page:prev', x, 912, 150, 62, '◀', { disabled: this.page === 0 });
    s.text(`Page ${this.page + 1} of ${pages}`, x + w / 2, 954, { size: 30, color: MUTED, align: 'center' });
    s.button('page:next', x + w - 150, 912, 150, 62, '▶', { disabled: this.page >= pages - 1 });

    // справа — выбранный турнир
    const t = TOURNAMENTS.find((k) => k.id === this.sel);
    if (!t) return;
    const px = 1016, pw = 540;
    s.box(px, 204, pw, 770, 22, 'rgba(255,255,255,0.05)', 'rgba(120,200,255,0.3)', 2);
    s.text(t.name, px + 26, 262, { size: 42, weight: 900, max: pw - 52 });
    s.text(`${t.tierName} tier  ·  level ${t.tier + 1} of ${TIERS.length}`, px + 26, 304, { size: 26, color: MUTED });
    s.text(`${VENUE_NAMES[t.venue]}  ·  ${t.rounds} rounds × ${t.roundTime} s`, px + 26, 342, { size: 26, color: MUTED });
    s.text('BOUTS AND PURSES', px + 26, 404, { size: 22, weight: 700, color: DIM });
    t.stages.forEach((name, i) => {
      s.text(name, px + 26, 446 + i * 44, { size: 30 });
      s.text(money(t.purses[i]), px + pw - 26, 446 + i * 44, { size: 30, weight: 700, color: GOLD, align: 'right' });
    });
    const y = 446 + t.stages.length * 44 + 26;
    s.text('Entry fee', px + 26, y, { size: 28, color: MUTED });
    s.text(t.fee ? money(t.fee) : 'free', px + pw - 26, y, { size: 28, weight: 700, align: 'right' });
    s.text('Profit if you win it all', px + 26, y + 42, { size: 28, color: MUTED });
    s.text(`+${money(t.prize - t.fee)}`, px + pw - 26, y + 42, { size: 28, weight: 700, color: GOOD, align: 'right' });
    s.text('Lose a bout and you are out:', px + 26, y + 102, { size: 23, color: DIM });
    s.text('the entry fee is not returned.', px + 26, y + 132, { size: 23, color: DIM });
    const can = t.fee <= m;
    s.button('enter', px + 26, 862, pw - 52, 88, can ? (t.fee ? `ENTER · ${money(t.fee)}` : 'ENTER · FREE') : `NEED ${money(t.fee)}`, { kind: 'primary', disabled: !can, size: 42 });
  }

  drawBout(s) {
    const career = this.career, t = career.tournament(), a = career.active, o = this.opp;
    if (!t || !o) return;
    const x = 44;
    s.text(t.name, x, 260, { size: 50, weight: 900, max: 720 });
    s.text(`${t.stages[a.stage]}  ·  bout ${a.stage + 1} of ${t.stages.length}`, x, 312, { size: 34, weight: 700, color: '#5adcff' });
    s.text(`${VENUE_NAMES[t.venue]}  ·  ${t.rounds} rounds × ${t.roundTime} s`, x, 356, { size: 28, color: MUTED });
    s.text('Purse for this bout', x, 430, { size: 30, color: MUTED });
    s.text(money(t.purses[a.stage]), x + 700, 430, { size: 40, weight: 800, color: GOLD, align: 'right' });
    s.text('Earned in this tournament', x, 480, { size: 30, color: MUTED });
    s.text(money(a.earned), x + 700, 480, { size: 34, weight: 700, align: 'right' });
    s.text('Entry fee paid', x, 526, { size: 30, color: MUTED });
    s.text(t.fee ? money(t.fee) : 'free', x + 700, 526, { size: 34, weight: 700, align: 'right' });

    // состояние вещей — чтобы не выйти на бой в рванье
    s.text('YOUR GEAR', x, 596, { size: 22, weight: 700, color: DIM });
    SLOTS.forEach((slot, i) => {
      const g = career.item(slot.id), bx = x + (i % 4) * 178, by = 614 + ((i / 4) | 0) * 62;
      s.text(slot.name, bx, by + 22, { size: 21, color: g.lvl ? MUTED : DIM, max: g.lvl ? 92 : 160 });
      if (g.lvl) {
        s.text(`grade ${g.lvl}`, bx + 158, by + 22, { size: 18, color: DIM, align: 'right' });
        s.bar(bx, by + 30, 158, 10, g.cond, condColor(g.cond));
      } else s.text('—', bx + 130, by + 22, { size: 21, color: DIM });
    });

    s.button('fight', x, 800, 470, 150, 'FIGHT!', { kind: 'primary', size: 84 });
    s.button('withdraw', x + 494, 868, 226, 82, this.confirm === 'withdraw' ? 'SURE?' : 'WITHDRAW', { kind: 'danger', size: 30 });
    if (this.confirm === 'withdraw') s.text('The entry fee is lost', x + 607, 852, { size: 22, color: BAD, align: 'center' });

    // карточка соперника
    const px = 800, pw = 756;
    s.box(px, 204, pw, 770, 22, 'rgba(255,255,255,0.05)', 'rgba(120,200,255,0.3)', 2);
    s.text('OPPONENT', px + 30, 250, { size: 22, weight: 700, color: DIM });
    s.text(o.name, px + 30, 312, { size: 58, weight: 900, max: pw - 60 });
    s.text(`${o.nick ? '“' + o.nick + '”  ·  ' : ''}${o.record.w}–${o.record.l} (${o.record.ko} KO)${o.look.southpaw ? '  ·  southpaw' : ''}`, px + 30, 360, { size: 30, color: MUTED, max: pw - 60 });
    s.text(o.type.name, px + 30, 432, { size: 40, weight: 800, color: '#5adcff' });
    s.text(`+ ${o.type.strong}`, px + 30, 478, { size: 28, color: GOOD, max: pw - 60 });
    s.text(`− ${o.type.weak}`, px + 30, 516, { size: 28, color: BAD, max: pw - 60 });
    Object.entries(o.bars).forEach(([name, v], i) => {
      const y = 578 + i * 62;
      s.text(name, px + 30, y + 24, { size: 28, color: MUTED });
      s.bar(px + 200, y, pw - 250, 28, v, '#35c8f5');
    });
    s.text('He stands in the far corner — take a look.', px + 30, 940, { size: 24, color: DIM });
  }

  drawShop(s) {
    const career = this.career, m = career.money;
    const x = 44, w = 560, rh = 68;
    SLOTS.forEach((slot, i) => {
      const y = 204 + i * (rh + 5), g = career.item(slot.id), sel = slot.id === this.slot;
      s.box(x, y, w, rh, 16, sel ? 'rgba(53,200,245,0.2)' : 'rgba(255,255,255,0.05)', sel ? '#35c8f5' : 'rgba(120,200,255,0.25)', sel ? 4 : 2);
      s.text(slot.name, x + 20, y + 31, { size: 28, weight: 800 });
      s.text(slot.items[g.lvl], x + 20, y + 57, { size: 20, color: MUTED, max: 300 });
      // квадратики уровней: золотой — надет, голубой — куплен и лежит в сумке
      for (let k = 1; k <= MAX_LEVEL; k++) {
        s.ctx.fillStyle = k === g.lvl ? GOLD : g.own[k] != null ? '#3b9fc4' : 'rgba(255,255,255,0.14)';
        s.ctx.fillRect(x + 340 + (k - 1) * 22, y + 13, 16, 16);
      }
      if (g.lvl) {
        s.bar(x + 340, y + 42, 150, 12, g.cond, condColor(g.cond));
        s.text(pct(g.cond), x + w - 14, y + 55, { size: 22, weight: 700, color: condColor(g.cond), align: 'right' });
      }
      s.region(`slot:${slot.id}`, x, y, w, rh);
    });
    // переодеться разом: лучшее из купленного, но не выше выбранного уровня
    s.text('WEAR YOUR BEST UP TO GRADE', x + 4, 812, { size: 20, weight: 700, color: DIM });
    const bw = (w - 5 * 8) / 6;
    for (let k = 0; k <= MAX_LEVEL; k++) {
      s.button(`kit:${k}`, x + k * (bw + 8), 824, bw, 60, k ? String(k) : 'NONE', { size: k ? 34 : 24, active: career.isKit(k), disabled: k > 0 && !career.hasLevel(k) });
    }
    const all = career.repairAllCost();
    s.button('repairall', x, 898, w, 76, all ? `REPAIR WHAT I WEAR · ${money(all)}` : 'NOTHING TO REPAIR', { disabled: !all || all > m, size: 30 });

    const slot = SLOTS.find((k) => k.id === this.slot), g = career.item(slot.id);
    const px = 630, pw = 926;
    s.box(px, 204, pw, 770, 22, 'rgba(255,255,255,0.05)', 'rgba(120,200,255,0.3)', 2);
    s.text(slot.name, px + 28, 258, { size: 44, weight: 900 });
    const now = career.bonus(slot);
    s.text(`${slot.effect}: ${now > 0 ? slot.sign + pct(now) : 'no bonus'}${g.lvl && g.cond < GEAR.half ? '  (worn out — bonus reduced)' : ''}`, px + 28, 300, { size: 27, color: g.lvl && g.cond < GEAR.half ? BAD : MUTED, max: pw - 56 });
    for (let lvl = 1; lvl <= MAX_LEVEL; lvl++) {
      const y = 324 + (lvl - 1) * 128, own = g.lvl === lvl, price = priceOf(slot, lvl), kept = g.own[lvl];
      s.box(px + 20, y, pw - 40, 116, 16, own ? 'rgba(61,220,132,0.12)' : kept != null ? 'rgba(59,159,196,0.12)' : 'rgba(255,255,255,0.04)', own ? '#3ddc84' : kept != null ? '#3b9fc4' : 'rgba(120,200,255,0.2)', 2);
      s.text(slot.items[lvl], px + 44, y + 48, { size: 34, weight: 800, max: 470 });
      s.text(`${slot.effect} ${slot.sign}${pct(slot.bonus[lvl])}`, px + 44, y + 90, { size: 26, color: MUTED, max: 470 });
      if (own) {
        const cost = career.repairCost(slot);
        s.text('WEARING', px + 540, y + 44, { size: 24, weight: 800, color: GOOD });
        s.bar(px + 540, y + 62, 130, 14, g.cond, condColor(g.cond));
        s.text(pct(g.cond), px + 540, y + 104, { size: 22, color: condColor(g.cond) });
        s.button('repair', px + pw - 240, y + 20, 200, 76, cost ? `REPAIR ${money(cost)}` : 'LIKE NEW', { disabled: !cost || cost > m, size: 26 });
      } else if (kept != null) {
        // куплена и лежит в сумке: со своим состоянием, не изнашивается, пока не надета
        s.text('IN THE BAG', px + 540, y + 44, { size: 24, weight: 800, color: '#6fcdf0' });
        s.bar(px + 540, y + 62, 130, 14, kept, condColor(kept));
        s.text(pct(kept), px + 540, y + 104, { size: 22, color: condColor(kept) });
        s.button(`wear:${lvl}`, px + pw - 240, y + 20, 200, 76, 'WEAR', { size: 34 });
      } else {
        s.text(money(price), px + 660, y + 70, { size: 38, weight: 800, color: price <= m ? GOLD : DIM, align: 'right' });
        s.button(`buy:${lvl}`, px + pw - 240, y + 20, 200, 76, 'BUY', { kind: 'primary', disabled: price > m, size: 34 });
      }
    }
  }

  drawResult(s) {
    const r = this.result, rep = this.report, t = rep.tournament;
    const win = rep.win;
    s.text(win ? 'VICTORY' : 'DEFEAT', W / 2, 150, { size: 130, weight: 900, color: win ? '#3dffa0' : '#ff5a6e', align: 'center' });
    const how = r.method === 'Decision' ? `Decision ${r.cards[0]} : ${r.cards[1]}` : r.method === 'Forfeit' ? 'Forfeit' : `${r.method} in round ${r.round}`;
    s.text(`${t.name}  ·  ${rep.stage}  ·  ${how}`, W / 2, 214, { size: 36, color: MUTED, align: 'center', max: W - 100 });

    const x = 70;
    s.text('THE BOUT', x, 300, { size: 22, weight: 700, color: DIM });
    const st = r.stats;
    [['Punches landed', st.landed], ['Blocked by him', st.blocked], ['Punches taken', st.taken], ['Blocked by you', st.guarded],
      ['He missed', st.dodged], ['Damage dealt', pct(st.out)], ['Damage taken', pct(st.in)]].forEach(([k, v], i) => {
      s.text(k, x, 348 + i * 48, { size: 30, color: MUTED });
      s.text(String(v), x + 420, 348 + i * 48, { size: 30, weight: 700, align: 'right' });
    });

    const mx = 560;
    s.text('MONEY', mx, 300, { size: 22, weight: 700, color: DIM });
    if (win) {
      s.text('Purse', mx, 352, { size: 32, color: MUTED });
      s.text(`+${money(rep.purse)}`, mx + 400, 352, { size: 44, weight: 900, color: GOLD, align: 'right' });
    } else {
      s.text('No purse', mx, 352, { size: 32, color: MUTED });
      s.text(t.fee ? `Entry fee ${money(t.fee)} is lost` : 'A free tournament: nothing lost', mx, 396, { size: 26, color: BAD, max: 420 });
    }
    s.text('Tournament total', mx, 452, { size: 28, color: MUTED });
    s.text(`${money(rep.earned)}${t.fee ? ' of ' + money(t.prize) : ''}`, mx + 400, 452, { size: 28, weight: 700, align: 'right' });
    s.text('You have', mx, 498, { size: 28, color: MUTED });
    s.text(money(this.career.money), mx + 400, 498, { size: 32, weight: 800, color: GOLD, align: 'right' });
    if (rep.champion) s.text('★ TOURNAMENT WON', mx, 570, { size: 40, weight: 900, color: GOLD });
    else if (rep.next) s.text('You are through to the next bout', mx, 566, { size: 28, weight: 700, color: GOOD, max: 420 });
    else s.text('You are out of the tournament', mx, 566, { size: 28, weight: 700, color: BAD, max: 420 });

    const gx = 1040;
    s.text('GEAR WEAR', gx, 300, { size: 22, weight: 700, color: DIM });
    if (!rep.wear.length) s.text('Nothing to wear out yet', gx, 348, { size: 28, color: MUTED });
    rep.wear.forEach((wr, i) => {
      const y = 324 + i * 56;
      s.text(wr.slot.name, gx, y + 26, { size: 26, color: MUTED, max: 170 });
      s.bar(gx + 180, y + 8, 200, 18, wr.from, 'rgba(255,255,255,0.25)');
      s.ctx.fillStyle = condColor(wr.to);
      s.ctx.fillRect(gx + 180, y + 8, Math.round(200 * wr.to), 18);
      s.text(pct(wr.to), gx + 480, y + 26, { size: 26, weight: 700, color: condColor(wr.to), align: 'right' });
    });
    if (!win && rep.wear.length) s.text('A lost fight is hard on the gear.', gx, 324 + rep.wear.length * 56 + 34, { size: 24, color: DIM });

    s.button('continue', W / 2 - 260, 840, 520, 110, 'CONTINUE', { kind: 'primary', size: 60 });
  }

  drawPause(s) {
    s.text('PAUSED', W / 2, 300, { size: 150, weight: 900, color: '#5adcff', align: 'center' });
    s.text('The bout waits for you.', W / 2, 380, { size: 40, color: MUTED, align: 'center' });
    s.button('resume', W / 2 - 300, 480, 600, 150, 'RESUME', { kind: 'primary', size: 84 });
    s.button('forfeit', W / 2 - 220, 700, 440, 100, this.confirm === 'forfeit' ? 'SURE? IT IS A LOSS' : 'FORFEIT THE BOUT', { kind: 'danger', size: 36 });
  }
}
