import * as THREE from 'three';
import { panel, rr, FONT } from '../../engine/js/ui3d.js';
import { CFG } from './config.js';

// Табло перед глазами (закреплено на камере): полоса здоровья, круг, сколько метров до выхода, сколько врагов
// осталось и сколько стрел. Над ним — строка сообщений, гаснет сама. Перерисовывается, только когда что-то
// изменилось.
export class Hud {
  constructor(camera) {
    this.root = new THREE.Group();
    this.root.visible = false;
    camera.add(this.root);
    const mk = (w, h, pw, ph) => {
      const p = panel(w, h, pw, ph, { onTop: true, mips: false });
      p.mesh.material.opacity = 0.9;
      this.root.add(p.mesh);
      return p;
    };
    this.vit = mk(0.56, 0.07, 800, 100);
    this.say = mk(0.62, 0.062, 800, 80);
    this.say.mesh.visible = false;
    this.sayT = 0;
    this.key = '';
    this.setMode('vr');
  }

  set visible(v) { this.root.visible = v; }
  get visible() { return this.root.visible; }

  // В шлеме табло ниже линии взгляда, на экране — у нижнего края.
  setMode(mode) {
    const y = mode === 'vr' ? -0.4 : -0.62, z = -1.1;
    this.vit.mesh.position.set(0, y, z);
    this.vit.mesh.rotation.x = -Math.atan2(-y, -z);
    this.say.mesh.position.set(0, mode === 'vr' ? -0.27 : 0.36, z);
  }

  msg(text, color = '#ffffff', time = 2.6) {
    const { ctx, canvas, tex } = this.say, W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.font = `800 40px ${FONT}`;
    const tw = Math.min(W - 60, ctx.measureText(text).width);
    rr(ctx, W / 2 - tw / 2 - 26, 6, tw + 52, H - 12, 26);
    ctx.fillStyle = 'rgba(8,10,16,0.78)';
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, W / 2, H / 2 + 2, W - 60);
    tex.needsUpdate = true;
    this.say.mesh.visible = true;
    this.sayT = time;
  }

  update(dt) {
    if (this.sayT > 0) {
      this.sayT -= dt;
      this.say.mesh.material.opacity = Math.min(1, this.sayT * 3);
      if (this.sayT <= 0) this.say.mesh.visible = false;
    }
  }

  vitals(hp, level, metres, foes, arrows, dead) {
    const key = `${Math.ceil(hp / 2)}|${level}|${metres}|${foes}|${arrows}|${dead}`;
    if (key === this.key) return;
    this.key = key;
    const { ctx, canvas, tex } = this.vit, W = canvas.width, H = canvas.height, low = hp <= 30;
    ctx.clearRect(0, 0, W, H);
    rr(ctx, 4, 4, W - 8, H - 8, 26);
    ctx.fillStyle = 'rgba(8,10,16,0.72)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = low ? 'rgba(255,80,70,0.9)' : 'rgba(120,200,255,0.6)';
    ctx.stroke();
    // здоровье
    rr(ctx, 24, 34, 220, 32, 10);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    const w = Math.max(0, Math.min(1, hp / CFG.hp)) * 220;
    if (w > 6) { rr(ctx, 24, 34, w, 32, 10); ctx.fillStyle = low ? '#ff5046' : '#4ddc7a'; ctx.fill(); }
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const cell = (x, label, value, color = '#ffffff') => {
      ctx.font = `600 22px ${FONT}`;
      ctx.fillStyle = 'rgba(170,200,230,0.8)';
      ctx.fillText(label, x, 30);
      ctx.font = `800 38px ${FONT}`;
      ctx.fillStyle = color;
      ctx.fillText(value, x, 66);
    };
    cell(272, 'LOOP', String(level));
    cell(366, 'TO GATE', `${metres} m`);
    cell(540, 'ENEMIES', String(foes), foes ? '#ff9a7a' : '#7dffa0');
    cell(680, 'ARROWS', String(arrows), arrows ? '#ffffff' : 'rgba(255,255,255,0.4)');
    tex.needsUpdate = true;
  }
}
