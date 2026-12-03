import { panel, rr, heart, FONT } from '../../engine/js/ui3d.js';
import { CFG } from './config.js';

// Табличка перед глазами (закреплена на камере): сердечки игрока, раунд, сколько врагов осталось, очки,
// а под сердечками — колчан: стрела, что сейчас на тетиве, — словом, остальные пачки — цветными кружками
// с числом. На ярлычке, который свисает под табличкой, когда есть что показать, — модификатор раунда,
// оставшееся время ускорения, рывка, заморозки и слепоты и постоянные усиления (сила, скорость, скорость
// стрел, заметность). Над табличкой справа — ярлычок активного навыка: готов ли он; слева — код комнаты
// сетевой игры (чтобы позвать друга, не выходя из боя).
// Строку про раунд и число очков можно заменить своими (info, big) — так делает дуэль: там счёт серии
// и сердечки противника.
const W_M = 0.52, H_M = 0.13;   // сама табличка, м
const PW = 768, PH = 192;       // …и в пикселях холста
const TAB = 56;                 // высота ярлычка, пикс.: один над табличкой (навык), другой под ней

export class Hud {
  constructor(camera) {
    this.p = panel(W_M, (H_M * (PH + 2 * TAB)) / PH, PW, PH + 2 * TAB, { onTop: true });
    this.p.mesh.material.opacity = 0.92;
    this.p.mesh.visible = false;
    camera.add(this.p.mesh);
    this.data = {
      lives: 3, maxLives: 3, level: 1, enemies: 0, score: 0, quiver: [], sel: 'normal', boost: 0, rush: 0, slow: 0, blind: 0,
      might: 0, swift: 0, arrow: 0, stealth: 0, armor: 0, shield: 0, slowmo: 0, skill: null, room: null, mod: null, info: null, big: null,
    };
    this.setMode('vr');
    this.draw();
  }

  set visible(v) { this.p.mesh.visible = v; }
  get visible() { return this.p.mesh.visible; }

  // В шлеме табличка чуть ниже линии взгляда, на экране — у нижнего края.
  setMode(mode) {
    const m = this.p.mesh;
    const y = mode === 'vr' ? -0.4 : -0.66, z = -1.15;
    m.position.set(0, y, z);                          // ярлычки — сверху и снизу поровну: сама табличка по центру холста
    m.rotation.x = -Math.atan2(-y, -z);               // лицом к глазам
  }

  set(d) {
    Object.assign(this.data, d);
    this.draw();
  }

  draw() {
    const { ctx, canvas, tex } = this.p;
    const { lives, maxLives, level, enemies, score, quiver, sel, boost, rush, slow, blind, might, swift, mod, info, big } = this.data;
    const { arrow, stealth, armor, shield, slowmo, skill, room } = this.data;
    const W = PW, H = PH;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(0, TAB);   // дальше y = 0 — верх самой таблички; верхний ярлычок — выше нуля
    rr(ctx, 6, 6, W - 12, H - 12, 40);
    ctx.fillStyle = 'rgba(8,12,24,0.72)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,225,77,0.7)';
    ctx.stroke();

    // сердечки: если их больше трёх или под ними есть строка, рисуются мельче
    const extra = quiver.length > 0;
    const gap = Math.min(extra ? 84 : 96, 300 / maxLives), size = gap * 0.375;
    for (let i = 0; i < maxLives; i++) {
      heart(ctx, 50 + gap * 0.5 + i * gap, extra ? 72 : 98, size);
      if (i < lives) {
        ctx.fillStyle = '#ff3b5c';
        ctx.fill();
      } else {
        ctx.lineWidth = Math.max(3, size / 6);
        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
        ctx.stroke();
      }
    }

    if (extra) {
      const A = CFG.arrowTypes, cur = quiver.find((q) => q.type === sel);
      const parts = [cur ? { text: `${A[sel].name} ×${cur.n}`, color: A[sel].color } : { text: CFG.normalArrow.name, color: CFG.normalArrow.color }];
      for (const q of quiver) if (q !== cur) parts.push({ text: String(q.n), color: A[q.type].color, dot: true });
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      // все пачки сразу в строку помещаются не всегда — тогда шрифт мельче
      const width = (px) => {
        ctx.font = `800 ${px}px ${FONT}`;
        return parts.reduce((w, p, i) => w + ctx.measureText(p.text).width + (p.dot ? px * 0.72 : 0) + (i ? (p.dot ? px * 0.42 : px * 0.65) : 0), 0);
      };
      let px = 34;
      const total = width(px);
      if (total > 410) width(px = Math.max(16, Math.floor((px * 410) / total)));
      let x = 44;
      parts.forEach((p, i) => {
        if (i) x += p.dot ? px * 0.42 : px * 0.65;
        ctx.fillStyle = p.color;
        if (p.dot) {
          ctx.beginPath();
          ctx.arc(x + px * 0.28, 152 - px * 0.36, px * 0.26, 0, Math.PI * 2);
          ctx.fill();
          x += px * 0.72;
          ctx.fillStyle = '#ffffff';
        }
        ctx.fillText(p.text, x, 152);
        x += ctx.measureText(p.text).width;
      });
    }

    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(190,215,235,0.95)';
    ctx.font = `600 38px ${FONT}`;
    ctx.fillText(info ?? `Round ${level} · Enemies: ${enemies}`, W - 44, 76, 380);
    ctx.fillStyle = big ? '#ff8aa0' : '#ffffff';
    ctx.font = `800 62px ${FONT}`;
    ctx.fillText(big ?? String(score), W - 44, 150, extra ? 250 : 400);

    // код комнаты — над табличкой слева
    if (room) {
      ctx.font = `800 30px ${FONT}`;
      const label = 'ROOM ', lw = ctx.measureText(label).width, w = lw + ctx.measureText(room).width + 48;
      rr(ctx, 40, 6 - TAB, w, TAB - 2, 22);
      ctx.fillStyle = 'rgba(8,12,24,0.72)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,225,77,0.7)';
      ctx.stroke();
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(190,215,235,0.85)';
      ctx.fillText(label, 64, 44 - TAB);
      ctx.fillStyle = '#ffe14d';
      ctx.fillText(room, 64 + lw, 44 - TAB);
    }

    // ярлычок навыка — над табличкой справа: название и готов ли он (READY, сколько секунд осталось, USED)
    if (skill) {
      const text = `◆ ${skill.name} · ${skill.state}`;
      ctx.font = `800 30px ${FONT}`;
      const tw = Math.min(room ? 380 : 420, ctx.measureText(text).width), w = tw + 48;
      const color = skill.on ? '#5ad4ff' : skill.ready ? '#9dffb8' : 'rgba(190,215,235,0.75)';
      rr(ctx, W - 40 - w, 6 - TAB, w, TAB - 2, 22);
      ctx.fillStyle = 'rgba(8,12,24,0.72)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.textAlign = 'left';
      ctx.fillStyle = color;
      ctx.fillText(text, W - 40 - w + 24, 44 - TAB, tw);
    }

    if (mod || boost > 0 || rush > 0 || slow > 0 || blind > 0 || might > 0 || swift || arrow > 0 || stealth
      || armor > 0 || shield > 0 || slowmo > 0) {
      const parts = [];
      if (mod) parts.push({ text: mod.name, color: mod.color });
      if (shield > 0) parts.push({ text: `SHIELD ${shield}s`, color: '#5ab4ff' });
      if (slowmo > 0) parts.push({ text: `SLOW TIME ${slowmo}s`, color: '#9fe8ff' });
      // рывок сильнее ускорения и действует вместо него — показывается то, что работает сейчас
      if (rush > 0) parts.push({ text: `RUSH ${rush}s`, color: '#ff8a2a' });
      else if (boost > 0) parts.push({ text: `SPEED ${boost}s`, color: '#fff04d' });
      if (slow > 0) parts.push({ text: `FROZEN ${slow}s`, color: '#bfe9ff' });
      if (blind > 0) parts.push({ text: `BLIND ${blind}s`, color: '#b48cff' });
      // постоянные усиления: short — подпись покороче, на случай если всё сразу в строку не помещается
      if (might > 0) parts.push({ text: `STRENGTH +${might}`, short: `STR +${might}`, color: '#ff7a6a' });
      // карты с ценой могут увести скорость и заметность в минус
      if (swift > 0) parts.push({ text: `SPEED +${swift}%`, short: `SPD +${swift}%`, color: '#6dff9a' });
      else if (swift < 0) parts.push({ text: `SPEED −${-swift}%`, short: `SPD −${-swift}%`, color: '#ff9a8a' });
      if (arrow > 0) parts.push({ text: `ARROW +${arrow}%`, short: `ARW +${arrow}%`, color: '#ffd9a0' });
      if (stealth > 0) parts.push({ text: `STEALTH ${stealth}`, short: `STL ${stealth}`, color: '#b9a0ff' });
      else if (stealth < 0) parts.push({ text: `EXPOSED ${-stealth}`, short: `EXP ${-stealth}`, color: '#ff9a8a' });
      if (armor > 0) parts.push({ text: 'VEST', color: '#5ab4ff' });
      ctx.textAlign = 'left';
      const width = (px) => {
        ctx.font = `800 ${px}px ${FONT}`;
        return parts.reduce((w, p) => w + ctx.measureText(p.text).width, 0) + (parts.length - 1) * px * 0.9;
      };
      let px = 30;
      let total = width(px);
      if (total > W - 136) {
        for (const p of parts) if (p.short) p.text = p.short;
        total = width(px);
      }
      if (total > W - 136) total = width(px = Math.floor((px * (W - 136)) / total));
      const gap = px * 0.9;
      rr(ctx, 40, H - 4, total + 48, TAB - 2, 22);
      ctx.fillStyle = 'rgba(8,12,24,0.72)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,210,61,0.7)';
      ctx.stroke();
      let x = 64;
      for (const p of parts) {
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, x, H + 34);
        x += ctx.measureText(p.text).width + gap;
      }
    }
    ctx.restore();
    tex.needsUpdate = true;
  }
}
