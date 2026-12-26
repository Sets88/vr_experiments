import { panel, rr, FONT } from '../../engine/js/ui3d.js';

// Табло перед глазами. Сверху — глаз: закрыт (никто не смотрит), приоткрыт и заполняется (кто-то всматривается;
// дуга вокруг показывает, с какой стороны), красный (увидели). Рядом — HIDDEN, пока куст прячет, и тревога
// района. Ниже — короткие сообщения и подпись того, что под рукой или под прицелом. Внизу — здоровье, что в
// руке и счёт клеток сумки, шкалы еды, воды и энергии и час. Слева вверху — текущее задание, справа — убежище. Одно полотно на оба режима: на экране оно внизу кадра, в шлеме — ниже линии взгляда.
const W = 800, H = 300, EX = W / 2, EY = 66, EVERY = 0.12;

export class Hud {
  constructor(app) {
    this.app = app;
    this.p = panel(0.5, 0.1875, W, H, { onTop: true, mips: false });
    this.p.mesh.visible = false;
    app.camera.add(this.p.mesh);
    this.text = ''; this.toasts = []; this.bagText = ''; this.dirty = true; this.wait = 0;
    this.eye = 0; this.level = 0; this.dir = 0; this.hidden = false; this.alarm = 0; this.hp = 100; this.arm = ''; this.hurtDir = null; this.hurtT = 0;
    this.nd = [100, 100, 100]; this.clock = ''; this.night = false; this.quest = ''; this.home = ''; this.cardC = null; this.cardT = 0;
    this.mode('desktop');
  }

  mode(m) {
    const s = this.p.mesh;
    // ниже линии прицела: длинный ствол у щеки не должен смотреть сквозь шкалы (в шлеме — ≈ 18–30° под взглядом)
    if (m === 'vr') { s.position.set(0, -0.44, -1.0); s.scale.setScalar(1.25); s.rotation.x = -0.42; }
    else { s.position.set(0, -0.27, -0.55); s.scale.setScalar(1); s.rotation.x = 0; }
  }

  hint(text) { if (text !== this.text) { this.text = text || ''; this.dirty = true; } }
  toast(text, secs = 2.6) {
    if (this.toasts.some((t) => t.text === text)) return;
    this.toasts.push({ text, t: secs }); if (this.toasts.length > 2) this.toasts.shift(); this.dirty = true;
  }
  // Карточка на всё табло: находка ствола, вход в район. c: { title, color, rows, foot }.
  card(c, secs = 6) { this.cardC = c; this.cardT = secs; this.dirty = true; }
  // ключи не показываются: их набирается десятки, а дверь и так открывается сама, если ключ есть
  bag(used, size) { const s = `BAG ${used}/${size}`; if (s !== this.bagText) { this.bagText = s; this.dirty = true; } }

  // Что известно машинам: st — из Robots.status(), rel — угол на машину относительно взгляда (влево — плюс).
  stealth(st, rel) {
    const level = Math.round(st.level * 24) / 24, dir = Math.round(rel * 10) / 10, alarm = Math.ceil(st.alarm - 0.02);
    if (st.eye !== this.eye || level !== this.level || (st.eye && dir !== this.dir) || st.hidden !== this.hidden || alarm !== this.alarm) {
      this.eye = st.eye; this.level = level; this.dir = dir; this.hidden = st.hidden; this.alarm = alarm; this.dirty = true;
    }
  }

  vitals(hp, arm) { hp = Math.ceil(hp); if (hp !== this.hp || arm !== this.arm) { this.hp = hp; this.arm = arm; this.dirty = true; } }

  // Шкалы (0…100), час, ночь ли, строка задания и строка убежища ('' | 'HOME' | 'SAFE').
  // Погода у часов: слово и цвет ('' — ясно).
  weather(text, col) { if (text !== this.wx) { this.wx = text; this.wxCol = col; this.dirty = true; } }

  needs(food, water, energy, clock, night, quest, home) {
    const a = [Math.ceil(food / 4), Math.ceil(water / 4), Math.ceil(energy / 4)], n = this.nd;
    if (a[0] !== n[0] || a[1] !== n[1] || a[2] !== n[2] || clock !== this.clock || night !== this.night || quest !== this.quest || home !== this.home) {
      this.nd = a; this.clock = clock; this.night = night; this.quest = quest; this.home = home; this.dirty = true;
    }
  }

  // Откуда пришёл удар: rel — угол относительно взгляда.
  hurt(rel) { this.hurtDir = rel; this.hurtT = 0.9; this.dirty = true; }

  update(dt, show) {
    this.p.mesh.visible = show;
    for (const t of this.toasts) t.t -= dt;
    if (this.toasts.length && this.toasts[0].t <= 0) { this.toasts.shift(); this.dirty = true; }
    if (this.hurtT > 0 && (this.hurtT -= dt) <= 0) this.dirty = true;
    if (this.cardC && (this.cardT -= dt) <= 0) { this.cardC = null; this.dirty = true; }
    // не чаще EVERY: в бою глаз, дуга и здоровье меняются чуть ли не каждый кадр, а перерисовка — это весь холст
    // заново (два десятка надписей) и почти мегабайт в видеокарту
    this.wait -= dt;
    if (!this.dirty || !show || this.wait > 0) return;
    this.dirty = false; this.wait = EVERY;
    const { ctx, tex } = this.p;
    ctx.clearRect(0, 0, W, H);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const line = (text, y, size, color, bg) => {
      ctx.font = `600 ${size}px ${FONT}`; ctx.textAlign = 'center';
      const w = Math.min(W - 20, ctx.measureText(text).width + 36);
      ctx.fillStyle = bg; rr(ctx, (W - w) / 2, y - size * 0.75, w, size * 1.5, 12); ctx.fill();
      ctx.fillStyle = color; ctx.fillText(text, W / 2, y + 1, W - 40);
    };
    this.drawEye(ctx);
    // сообщения: длинное делится на две строки; строк всего две — новое вытесняет старое
    const rows = [];
    ctx.font = `600 24px ${FONT}`;
    for (const t of this.toasts) {
      if (ctx.measureText(t.text).width <= W - 60) { rows.push(t.text); continue; }
      const words = t.text.split(' ');
      let a = '', i = 0;
      while (i < words.length && ctx.measureText(`${a} ${words[i]}`).width <= W - 60) a = a ? `${a} ${words[i++]}` : words[i++];
      rows.push(a, words.slice(i).join(' '));
    }
    if (this.cardC) {
      // карточка занимает середину табло: имя цветом грейда, ниже — строки свойств
      const c = this.cardC, cw = 460, ch = 62 + 27 * c.rows.length + (c.foot ? 26 : 0), cx = (W - cw) / 2, cy = 104;
      ctx.fillStyle = 'rgba(10,12,16,0.88)'; rr(ctx, cx, cy, cw, ch, 14); ctx.fill();
      ctx.strokeStyle = c.color; ctx.lineWidth = 3; rr(ctx, cx, cy, cw, ch, 14); ctx.stroke();
      ctx.textAlign = 'center'; ctx.font = `700 28px ${FONT}`; ctx.fillStyle = c.color; ctx.fillText(c.title, W / 2, cy + 30, cw - 30);
      ctx.font = `500 20px ${FONT}`; ctx.fillStyle = '#e8ecf0';
      c.rows.forEach((t, i) => ctx.fillText(t, W / 2, cy + 64 + 27 * i, cw - 30));
      if (c.foot) { ctx.font = `500 16px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fillText(c.foot, W / 2, cy + 62 + 27 * c.rows.length + 4, cw - 30); }
    } else {
      let y = 150;
      for (const text of rows.slice(-2)) { line(text, y, 24, '#ffe9b0', 'rgba(20,16,8,0.72)'); y += 42; }
      if (this.text) line(this.text, 240, 30, '#ffffff', 'rgba(8,12,18,0.7)');
    }
    // здоровье
    const hp = Math.max(0, this.hp) / 100, bx = 12, by = H - 32, bw = 170;
    ctx.fillStyle = 'rgba(8,12,18,0.7)'; rr(ctx, bx, by, bw, 20, 8); ctx.fill();
    if (hp > 0) { ctx.fillStyle = hp > 0.5 ? '#6fbf5f' : hp > 0.25 ? '#e0a83a' : '#e0574a'; rr(ctx, bx + 3, by + 3, Math.max(8, (bw - 6) * hp), 14, 5); ctx.fill(); }
    ctx.font = `700 20px ${FONT}`; ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff';
    ctx.fillText(String(Math.max(0, this.hp)), bx + bw + 10, by + 11);
    // еда, вода, энергия: три короткие шкалы; час
    const NC = ['#d9a441', '#5aa0d8', '#b58ad8'], NL = ['F', 'W', 'E'];
    for (let i = 0; i < 3; i++) {
      const x = 262 + i * 78, v = this.nd[i] / 25;
      ctx.fillStyle = 'rgba(8,12,18,0.7)'; rr(ctx, x, by, 70, 20, 8); ctx.fill();
      if (v > 0) { ctx.fillStyle = v < 0.2 ? '#e0574a' : NC[i]; rr(ctx, x + 22, by + 4, Math.max(5, 44 * Math.min(1, v)), 12, 4); ctx.fill(); }
      ctx.font = `700 15px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = v < 0.2 ? '#ff8a7a' : 'rgba(255,255,255,0.8)'; ctx.fillText(NL[i], x + 12, by + 11);
    }
    ctx.font = `700 20px ${FONT}`; ctx.textAlign = 'left'; ctx.fillStyle = this.night ? '#9db8ff' : 'rgba(255,255,255,0.8)';
    ctx.fillText(this.clock, 504, by + 11);
    if (this.wx) { ctx.font = `700 15px ${FONT}`; ctx.fillStyle = this.wxCol; ctx.fillText(this.wx, 566, by + 11, 80); }
    if (this.quest) {
      // задание; строками ниже — куда идти и сколько до места, сброшенный груз, что осталось в этой квартире
      const lines = this.quest.split('\n'), what = lines[0], rest = lines.slice(1);
      ctx.font = `700 21px ${FONT}`; ctx.textAlign = 'left';
      let w = ctx.measureText(what).width;
      ctx.font = `500 17px ${FONT}`;
      for (const t of rest) w = Math.max(w, ctx.measureText(t).width);
      w = Math.min(330, w + 26);
      ctx.fillStyle = 'rgba(8,12,18,0.66)'; rr(ctx, 8, 4, w, 32 + 22 * rest.length, 10); ctx.fill();
      ctx.font = `700 21px ${FONT}`; ctx.fillStyle = '#ffd24a'; ctx.fillText(what, 20, 21, 306);
      ctx.font = `500 17px ${FONT}`;
      rest.forEach((t, i) => { ctx.fillStyle = t.startsWith('◆') ? '#7fd4ff' : t.startsWith('·') ? '#b9e6a8' : 'rgba(255,255,255,0.85)'; ctx.fillText(t, 20, 44 + 22 * i, 306); });
    }
    if (this.home) {
      ctx.font = `700 19px ${FONT}`; ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(8,12,18,0.6)'; rr(ctx, W - 92, 6, 84, 30, 10); ctx.fill();
      ctx.fillStyle = this.home === 'SAFE' ? '#7fe08a' : '#e8b454'; ctx.fillText(this.home, W - 22, 22);
    }
    ctx.font = `600 22px ${FONT}`; ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(this.bagText, W - 12, H - 20);
    if (this.arm) { ctx.fillStyle = '#ffe9b0'; ctx.fillText(this.arm, W - 12, H - 50, 420); }
    tex.needsUpdate = true;
  }

  drawEye(ctx) {
    const e = this.eye, lv = this.level, open = e === 2 ? 1 : e === 1 ? 0.35 + 0.65 * lv : 0.08;
    const col = e === 2 ? '#ff4a3a' : e === 1 ? '#ffc53a' : this.hidden ? '#7fd08a' : 'rgba(255,255,255,0.55)';
    ctx.fillStyle = 'rgba(8,12,18,0.62)'; rr(ctx, EX - 62, EY - 34, 124, 68, 30); ctx.fill();
    // веки: две дуги; чем выше шкала, тем шире раскрыт
    const w = 40, h = 20 * open;
    ctx.beginPath(); ctx.moveTo(EX - w, EY); ctx.quadraticCurveTo(EX, EY - h * 2, EX + w, EY); ctx.quadraticCurveTo(EX, EY + h * 2, EX - w, EY); ctx.closePath();
    ctx.lineWidth = 4; ctx.strokeStyle = col; ctx.stroke();
    if (e) {
      ctx.save(); ctx.clip();
      ctx.fillStyle = e === 2 ? 'rgba(255,74,58,0.35)' : 'rgba(255,197,58,0.25)'; ctx.fillRect(EX - w, EY - 24, w * 2 * (e === 2 ? 1 : lv), 48);
      ctx.restore();
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(EX, EY, Math.min(9, h * 0.8 + 2), 0, 6.283); ctx.fill();
      // с какой стороны смотрят: дуга вокруг глаза, вверх — прямо по взгляду
      const a = -Math.PI / 2 - this.dir;
      ctx.beginPath(); ctx.arc(EX, EY, 50, a - 0.42, a + 0.42); ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.strokeStyle = col; ctx.stroke(); ctx.lineCap = 'butt';
    } else { ctx.beginPath(); ctx.moveTo(EX - w, EY); ctx.lineTo(EX + w, EY); ctx.lineWidth = 4; ctx.strokeStyle = col; ctx.stroke(); }
    ctx.font = `700 22px ${FONT}`;
    if (e === 2) { ctx.textAlign = 'left'; ctx.fillStyle = '#ff6a5a'; ctx.fillText('SEEN', EX + 74, EY + 1); }
    else if (this.hidden) { ctx.textAlign = 'left'; ctx.fillStyle = '#7fd08a'; ctx.fillText('HIDDEN', EX + 74, EY + 1); }
    if (this.alarm > 0) { ctx.textAlign = 'right'; ctx.fillStyle = '#ff9a5a'; ctx.fillText(`ALARM ${'▮'.repeat(this.alarm)}`, EX - 74, EY + 1); }
    if (this.hurtT > 0 && this.hurtDir !== null) {
      const a = -Math.PI / 2 - this.hurtDir;
      ctx.beginPath(); ctx.arc(EX, EY, 60, a - 0.3, a + 0.3); ctx.lineWidth = 9; ctx.strokeStyle = `rgba(255,60,40,${Math.min(1, this.hurtT * 1.6)})`; ctx.stroke();
    }
  }
}
