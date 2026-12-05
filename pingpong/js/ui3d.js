import { panel, rr, FONT, Menu } from '../../engine/js/ui3d.js';

const TONES = { win: '#7dffb0', lose: '#ff8a8a', go: '#ffe14d' };

// Табло у стола: счёт матча или длина розыгрыша, кто подаёт, что только что случилось.
// Перерисовка табло — это загрузка текстуры в видеокарту, в шлеме она стоит кадра. Поэтому табло
// рисуется, только когда надпись действительно изменилась, а счётчик розыгрыша, который меняется
// с каждым ударом, живёт на своей маленькой текстуре поверх большой.
const NUM = { x: 472, y: 100, w: 300, h: 170 };   // место счётчика на большой текстуре, пиксели

export class Scoreboard {
  constructor(scene) {
    const W = 1.5, H = 0.6, PW = 1024, PH = 410;
    this.p = panel(W, H, PW, PH, { mips: false });
    this.p.mesh.position.set(-1.6, 1.62, -1.25);
    this.p.mesh.rotation.y = 0.5;
    this.p.mesh.visible = false;
    this.p.mesh.renderOrder = 5;
    scene.add(this.p.mesh);

    this.num = panel((NUM.w / PW) * W, (NUM.h / PH) * H, NUM.w, NUM.h, { mips: false });
    this.num.mesh.position.set(((NUM.x + NUM.w / 2) / PW - 0.5) * W, (0.5 - (NUM.y + NUM.h / 2) / PH) * H, 0.002);
    this.num.mesh.renderOrder = 6;
    this.num.mesh.visible = false;
    this.p.mesh.add(this.num.mesh);

    this.info = null;      // строка с замером кадров (см. stats)
    this.note = null;      // вторая строка: каким путём движок рисует в шлем (app.stats.note)
    this.noteText = '';
    this.data = null;
    this.key = '';
    this.rally = -1;
  }

  set visible(v) { this.p.mesh.visible = v; }
  get visible() { return this.p.mesh.visible; }

  set(d) {
    this.data = d;
    const key = [d.match, d.mode, d.level, d.you, d.cpu, d.gamesYou, d.gamesCpu, d.bestOf, d.match ? d.server : '', d.best, d.msg, d.tone, d.hint].join('|');
    if (key !== this.key) {
      this.key = key;
      this.draw();
    }
    this.num.mesh.visible = !d.match;
    if (!d.match && d.rally !== this.rally) {
      this.rally = d.rally;
      const { ctx, tex } = this.num;
      ctx.clearRect(0, 0, NUM.w, NUM.h);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 150px ${FONT}`;
      ctx.fillText(String(d.rally), NUM.w / 2, 136, NUM.w);
      tex.needsUpdate = true;
    }
  }

  // Замер темпа кадров под табло: app.stats из движка; null — убрать строку.
  stats(s) {
    this.setNote(s?.note || '');
    if (!s) {
      if (this.info) this.info.mesh.visible = false;
      return;
    }
    if (!this.info) {
      this.info = panel(1.5, 0.09, 1024, 62, { mips: false });
      this.info.mesh.position.set(0, -0.36, 0);
      this.info.mesh.renderOrder = 5;
      this.p.mesh.add(this.info.mesh);
    }
    this.info.mesh.visible = true;
    if (!this.visible) return;
    const { ctx, canvas, tex } = this.info;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(8,12,24,0.9)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = s.skipped > 0.04 ? '#ff8a8a' : '#7dffb0';
    ctx.font = `600 34px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const text = `${s.fps.toFixed(0)} fps · ${s.frameMs.toFixed(1)} ms · cpu ${s.cpuMs.toFixed(1)} ms · ${s.calls} calls · ${Math.round(s.triangles / 1000)}k tris`;
    ctx.fillText(s.target ? `${text} · ${Math.round(s.target)} Hz · skip ${(s.skipped * 100).toFixed(0)}%` : text, canvas.width / 2, canvas.height / 2 + 2, canvas.width - 30);
    tex.needsUpdate = true;
  }

  // Строка диагностики меняется пару раз за сессию, поэтому рисуется только при смене текста.
  setNote(text) {
    if (!text) {
      if (this.note) this.note.mesh.visible = false;
      return;
    }
    if (!this.note) {
      this.note = panel(1.5, 0.07, 1024, 48, { mips: false });
      this.note.mesh.position.set(0, -0.445, 0);
      this.note.mesh.renderOrder = 5;
      this.p.mesh.add(this.note.mesh);
    }
    this.note.mesh.visible = true;
    if (text === this.noteText) return;
    this.noteText = text;
    const { ctx, canvas, tex } = this.note;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(8,12,24,0.9)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(160,200,230,0.95)';
    ctx.font = `600 30px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1, canvas.width - 30);
    tex.needsUpdate = true;
  }

  draw() {
    const d = this.data;
    if (!d) return;
    const { ctx, canvas, tex } = this.p;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    rr(ctx, 6, 6, W - 12, H - 12, 40);
    ctx.fillStyle = 'rgba(8,12,24,0.9)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(90,220,255,0.85)';
    ctx.stroke();

    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(160,200,230,0.9)';
    ctx.font = `600 34px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`${d.mode} · ${d.level}`.toUpperCase(), 48, 70, 560);
    ctx.textAlign = 'right';
    ctx.fillText(d.match ? (d.bestOf > 1 ? `GAMES ${d.gamesYou} : ${d.gamesCpu}` : 'TO 11') : `BEST ${d.best}`, W - 48, 70);

    ctx.textAlign = 'center';
    if (d.match) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 150px ${FONT}`;
      ctx.fillText(String(d.you), W / 2 - 150, 232, 220);
      ctx.fillText(String(d.cpu), W / 2 + 150, 232, 220);
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillText(':', W / 2, 220);
      ctx.fillStyle = 'rgba(160,200,230,0.9)';
      ctx.font = `700 38px ${FONT}`;
      ctx.fillText('YOU', 120, 190);
      ctx.fillText('CPU', W - 120, 190);
      if (d.server) {
        // жёлтый мячик у того, кто подаёт
        ctx.fillStyle = '#ffe14d';
        ctx.beginPath();
        ctx.arc(d.server === 'player' ? 120 : W - 120, 226, 14, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = 'rgba(160,200,230,0.9)';
      ctx.font = `700 44px ${FONT}`;
      ctx.fillText('RALLY', W / 2 - 150, 205);   // само число — на своей текстуре, см. set()
    }

    ctx.fillStyle = TONES[d.tone] || '#ffffff';
    ctx.font = `700 48px ${FONT}`;
    ctx.fillText(d.msg || '', W / 2, 312, W - 80);
    ctx.fillStyle = 'rgba(160,200,230,0.8)';
    ctx.font = `500 30px ${FONT}`;
    ctx.fillText(d.hint || '', W / 2, 364, W - 80);
    tex.needsUpdate = true;
  }
}

// Меню над дальним концом стола: старт и три ряда настроек (режим, уровень, окружение).
// Кнопки выбираются лучом — из контроллера или из курсора.
export function createMenu(scene, modes, levels, envs) {
  const row = (items, prefix, y, bw) => items.map((it, i) => ({
    id: `${prefix}:${it.id}`, label: it.short || it.name,
    w: bw, h: 0.28, x: (i - (items.length - 1) / 2) * (bw + 0.05), y, pw: Math.round(bw * 480), ph: 134,
  }));
  const menu = new Menu(scene, {
    hint: 'Point at a button and pull the trigger (or click)',
    buttons: [
      { id: 'start', label: '▶  START', primary: true, w: 1.5, h: 0.42, x: 0, y: 1.7, pw: 640, ph: 180 },
      ...row(modes, 'mode', 1.26, 0.8),
      ...row(levels, 'level', 0.93, 0.63),
      ...row(envs, 'env', 0.6, 0.8),
    ],
  });
  // Меню уменьшено, чтобы заголовок помещался под потолком квартиры (2.8 м). В шлеме оно стоит сразу
  // за дальним торцом стола, на экране — ближе, над ближней половиной: иначе кнопки слишком мелкие.
  menu.setPlace = (desktop) => {
    menu.group.position.set(0, desktop ? 0.6 : 0.55, desktop ? 0.3 : -1.5);
    menu.group.scale.setScalar(desktop ? 0.5 : 0.62);
  };
  menu.setPlace(false);

  menu.open = (kind, info = {}) => {
    menu.kind = kind;
    if (kind === 'pause') {
      menu.setLabel('start', '▶  RESUME');
      menu.show({ title: 'PAUSED', lines: ['Change the opponent or the place below', 'A new mode starts a new game'] });
    } else if (kind === 'over') {
      menu.setLabel('start', '↻  AGAIN');
      menu.show({
        title: info.won ? 'YOU WIN' : 'YOU LOSE', lines: [info.line1, info.line2],
        color: info.won ? '#3dffa0' : '#ff5a6e', gold: info.won,
      });
    } else {
      menu.setLabel('start', '▶  START');
      menu.show({ title: 'PING-PONG', lines: ['A racket in one hand, the ball in the other', 'Pick a mode, an opponent and a place'] });
    }
  };
  return menu;
}
