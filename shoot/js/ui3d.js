import { panel, rr, heart, FONT, Menu } from '../../engine/js/ui3d.js';

// Табло над трассой: очки, жизни, комбо, волна.
export class Hud {
  constructor(scene) {
    this.p = panel(5.6, 1.4, 1024, 256);
    this.p.mesh.position.set(0, 4.9, -13);
    this.p.mesh.rotation.x = 0.24;
    this.p.mesh.visible = false;
    this.p.mesh.renderOrder = 5;
    scene.add(this.p.mesh);
    this.data = { score: 0, lives: 3, maxLives: 3, mult: 1, level: 1 };
    this.draw();
  }

  set visible(v) { this.p.mesh.visible = v; }
  get visible() { return this.p.mesh.visible; }

  set(d) {
    Object.assign(this.data, d);
    this.draw();
  }

  draw() {
    const { ctx, canvas, tex } = this.p;
    const { score, lives, maxLives, mult, level } = this.data;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    rr(ctx, 6, 6, W - 12, H - 12, 44);
    ctx.fillStyle = 'rgba(8,12,24,0.88)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(90,220,255,0.85)';
    ctx.stroke();

    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(160,200,230,0.9)';
    ctx.font = `600 34px ${FONT}`;
    ctx.fillText('SCORE', 52, 78);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 108px ${FONT}`;
    ctx.fillText(String(score), 48, 196, 360);

    for (let i = 0; i < maxLives; i++) {
      heart(ctx, W / 2 + (i - (maxLives - 1) / 2) * 104, 128, 40);
      if (i < lives) {
        ctx.fillStyle = '#ff3b5c';
        ctx.fill();
      } else {
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
        ctx.stroke();
      }
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(160,200,230,0.9)';
    ctx.font = `600 34px ${FONT}`;
    ctx.fillText(`WAVE ${level}`, W - 52, 78);
    ctx.fillStyle = mult > 1 ? '#ffe14d' : 'rgba(255,255,255,0.55)';
    ctx.font = `800 96px ${FONT}`;
    ctx.fillText(`×${mult}`, W - 52, 190);
    tex.needsUpdate = true;
  }
}

// Меню тира: «старт» и ряд кнопок с сеттингами. По кнопкам нужно стрелять.
export function createMenu(scene, envs) {
  const bw = 0.66, gap = 0.06, n = envs.length;
  const menu = new Menu(scene, {
    hint: 'Shoot the buttons below',
    buttons: [
      { id: 'start', label: '▶  START', primary: true, w: 1.5, h: 0.44, x: 0, y: 1.6, pw: 640, ph: 188 },
      ...envs.map((e, i) => ({
        id: 'env:' + e.id, label: e.short || e.name,
        w: bw, h: 0.34, x: (i - (n - 1) / 2) * (bw + gap), y: 1.03, pw: 320, ph: 164,
      })),
    ],
  });

  menu.showTitle = (best) => {
    menu.setLabel('start', '▶  START');
    menu.show({
      title: 'VR SHOOT',
      lines: ['Shoot the shapes, dodge the walls', best > 0 ? `Best: ${best}` : '3 lives per game'],
    });
  };
  menu.showGameOver = (score, best, isRecord) => {
    menu.setLabel('start', '↻  RETRY');
    menu.show({
      title: 'GAME OVER',
      lines: [`Score: ${score}`, isRecord ? 'New record!' : `Best: ${best}`],
      color: '#ff5a6e', gold: isRecord,
    });
  };
  return menu;
}
