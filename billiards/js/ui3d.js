import * as THREE from 'three';
import { panel, rr, FONT, Menu } from '../../engine/js/ui3d.js';
import { ballColor, isStripe } from './config.js';

const TONES = { win: '#7dffb0', lose: '#ff8a8a', go: '#ffe14d' };

// Шар-значок с номером: сплошной или полосатый.
export function ballIcon(ctx, n, x, y, r) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = isStripe(n) ? '#f4f1e6' : ballColor(n);
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  if (isStripe(n)) {
    ctx.fillStyle = ballColor(n);
    ctx.fillRect(x - r, y - r * 0.55, r * 2, r * 1.1);
  }
  ctx.restore();
  ctx.fillStyle = '#f7f4ea';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.56, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(r * (n > 9 ? 0.74 : 0.9))}px ${FONT}`;
  ctx.fillText(String(n), x, y + r * 0.06);
}

// Табло: чей ход, кому какие шары остались, что только что случилось. Игрок ходит вокруг стола,
// поэтому одно и то же табло висит на всех четырёх стенах (places: [x, y, z, поворот]).
export class Scoreboard {
  constructor(scene, places) {
    this.p = panel(1.8, 0.78, 1024, 444);
    this.group = new THREE.Group();
    this.group.visible = false;
    this.p.mesh.renderOrder = 5;
    places.forEach(([x, y, z, ry], i) => {
      const m = i ? this.p.mesh.clone() : this.p.mesh;
      m.position.set(x, y, z);
      m.rotation.y = ry;
      this.group.add(m);
    });
    scene.add(this.group);
    this.data = null;
  }

  set visible(v) { this.group.visible = v; }
  get visible() { return this.group.visible; }

  set(d) {
    this.data = d;
    this.draw();
  }

  draw() {
    const d = this.data;
    if (!d) return;
    const { ctx, canvas, tex } = this.p;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    rr(ctx, 6, 6, W - 12, H - 12, 40);
    ctx.fillStyle = 'rgba(8,12,24,0.92)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(90,220,255,0.85)';
    ctx.stroke();

    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(160,200,230,0.9)';
    ctx.font = `600 32px ${FONT}`;
    ctx.fillText(`${d.mode} · ${d.level}`.toUpperCase(), W / 2, 62, W - 100);

    // две половины: игрок и соперник; у того, чей ход, — жёлтая рамка
    const side = (x, half, name, s, active, score) => {
      rr(ctx, x - half, 84, half * 2, 190, 26);
      ctx.fillStyle = active ? 'rgba(255,225,77,0.12)' : 'rgba(255,255,255,0.04)';
      ctx.fill();
      ctx.lineWidth = active ? 5 : 2;
      ctx.strokeStyle = active ? '#ffe14d' : 'rgba(120,200,255,0.3)';
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = active ? '#ffe14d' : '#ffffff';
      ctx.font = `800 46px ${FONT}`;
      ctx.fillText(name, x, 138);
      if (score !== null) {
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 104px ${FONT}`;
        ctx.fillText(String(score), x, 250);
        return;
      }
      ctx.fillStyle = 'rgba(160,200,230,0.9)';
      ctx.font = `600 30px ${FONT}`;
      ctx.fillText(s.label.toUpperCase(), x, 180, half * 2 - 30);
      const n = s.balls.length, r = 23, gap = 54;
      s.balls.forEach((id, i) => ballIcon(ctx, id, x + (i - (n - 1) / 2) * gap, 228, r));
    };
    const my = !d.over && d.turn === 'player', his = !d.over && d.turn === 'npc';
    if (d.kind === 'eight') {
      side(W / 2 - 235, 215, 'YOU', d.you, my, null);
      side(W / 2 + 235, 215, 'CPU', d.cpu, his, null);
    } else if (d.kind === 'free') {
      side(W / 2 - 235, 215, 'YOU', d.you, my, d.score.you);
      side(W / 2 + 235, 215, 'CPU', d.cpu, his, d.score.cpu);
    } else {
      // девятка: своих шаров у игроков нет; посередине — что осталось на столе, крупно — шар, который надо бить
      side(170, 130, 'YOU', { label: my ? 'your turn' : '', balls: [] }, my, null);
      side(W - 170, 130, 'CPU', { label: his ? 'at the table' : '', balls: [] }, his, null);
      ctx.fillStyle = 'rgba(160,200,230,0.9)';
      ctx.font = `600 28px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('HIT FIRST', W / 2, 116);
      if (d.rest.length) ballIcon(ctx, d.rest[0], W / 2, 172, 40);
      d.rest.slice(1).forEach((id, i, a) => ballIcon(ctx, id, W / 2 + (i - (a.length - 1) / 2) * 36, 252, 16));
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = TONES[d.tone] || '#ffffff';
    ctx.font = `700 40px ${FONT}`;
    ctx.fillText(d.msg || '', W / 2, 338, W - 70);
    ctx.fillStyle = 'rgba(160,200,230,0.8)';
    ctx.font = `500 27px ${FONT}`;
    ctx.fillText(d.hint || '', W / 2, 398, W - 70);
    tex.needsUpdate = true;
  }
}

// Меню: старт и три ряда настроек (режим, соперник, место). Кнопки выбираются лучом —
// из контроллера или из курсора. Рисуется поверх всего: игрок может стоять где угодно у стола.
export function createMenu(scene, modes, levels, envs) {
  const row = (items, prefix, y, bw) => items.map((it, i) => ({
    id: `${prefix}:${it.id}`, label: it.short || it.name,
    w: bw, h: 0.28, x: (i - (items.length - 1) / 2) * (bw + 0.05), y, pw: Math.round(bw * 480), ph: 134,
  }));
  const menu = new Menu(scene, {
    hint: 'Point at a button and pull the trigger (or click)',
    onTop: true,
    buttons: [
      { id: 'start', label: '▶  START', primary: true, w: 1.5, h: 0.42, x: 0, y: 1.7, pw: 640, ph: 180 },
      ...row(modes, 'mode', 1.26, 1.0),
      ...row(levels, 'level', 0.93, 0.78),
      ...row(envs, 'env', 0.6, 1.0),
    ],
  });
  menu.group.scale.setScalar(0.62);

  // Поставить меню перед зрителем: в (x, z), лицом по курсу yaw, приподняв над полом.
  menu.face = (x, z, yaw, lift = 0.4) => {
    menu.group.position.set(x, lift, z);
    menu.group.rotation.set(0, yaw, 0);
    menu.group.updateMatrixWorld(true);
  };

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
      menu.show({ title: 'BILLIARDS', lines: ['A cue in one hand, a bridge with the other', 'Pick a game, an opponent and a place'] });
    }
  };
  return menu;
}
