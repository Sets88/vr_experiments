import * as THREE from 'three';
import { panel, rr, FONT } from '../../engine/js/ui3d.js';
import { ITEMS } from './items.js';
import { HOTBAR, MAX_HP } from './player.js';
import { drawIcon } from './icons.js';

// Табло перед глазами (закреплено на камере). Три холста, каждый перерисовывается только когда изменилось
// его содержимое: здоровье с бронёй и часами, пояс быстрого доступа, строка сообщений. Полоска копания —
// отдельная плоскость, которая просто растягивается: она меняется каждый кадр.

export class Hud {
  constructor(camera) {
    this.root = new THREE.Group();
    this.root.visible = false;
    camera.add(this.root);
    const mk = (w, h, pw, ph) => {
      const p = panel(w, h, pw, ph, { onTop: true, mips: false });
      p.mesh.material.opacity = 0.94;
      this.root.add(p.mesh);
      return p;
    };
    this.vit = mk(0.3, 0.06, 500, 100);
    this.belt = mk(0.48, 0.066, 800, 110);
    this.say = mk(0.6, 0.05, 960, 80);
    this.say.mesh.visible = false;
    this.sayT = 0;
    this.sayKey = '';
    this.vKey = '';
    this.bKey = '';
    this.feed = { id: null, n: 0, t: 0 };

    const geo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
    const bar = (color) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
      m.renderOrder = 901;
      m.visible = false;
      this.root.add(m);
      return m;
    };
    this.digBack = bar(0x101418);
    this.digBar = bar(0xffd24a);
    this.setMode('vr');
  }

  set visible(v) { this.root.visible = v; }
  get visible() { return this.root.visible; }

  // В шлеме табло чуть ниже линии взгляда, на экране — у нижнего края и крупнее.
  setMode(mode) {
    const vr = mode === 'vr', y = vr ? -0.34 : -0.6, z = -1.05, k = vr ? 1 : 1.6;
    const tilt = vr ? -Math.atan2(-y, -z) : 0;
    this.belt.mesh.position.set(vr ? 0.1 : 0.2, y, z);
    this.vit.mesh.position.set(vr ? -0.31 : -0.46, y, z);
    this.say.mesh.position.set(0, vr ? -0.24 : 0.4, z);
    this.say.mesh.scale.setScalar(vr ? 1 : 1.35);
    for (const p of [this.vit, this.belt]) { p.mesh.rotation.x = tilt; p.mesh.scale.setScalar(k); }
    this.digBack.position.set(-0.1, vr ? -0.12 : -0.09, z);
    this.digBar.position.set(-0.098, vr ? -0.12 : -0.09, z + 0.001);
    this.digBack.scale.set(0.2, 0.014, 1);
  }

  // Доля выкопанного, 0..1; меньше нуля — спрятать.
  dig(f) {
    const on = f > 0;
    this.digBack.visible = this.digBar.visible = on;
    if (on) this.digBar.scale.set(Math.max(0.001, 0.196 * Math.min(1, f)), 0.009, 1);
  }

  msg(text, color = '#ffffff', time = 2.6) {
    const key = text + color;
    this.sayT = time;
    this.say.mesh.visible = true;
    if (key === this.sayKey) return;
    this.sayKey = key;
    const { ctx, canvas, tex } = this.say;
    const W = canvas.width, Hh = canvas.height;
    ctx.clearRect(0, 0, W, Hh);
    ctx.font = `800 40px ${FONT}`;
    const tw = Math.min(W - 60, ctx.measureText(text).width);
    rr(ctx, W / 2 - tw / 2 - 26, 6, tw + 52, Hh - 12, 26);
    ctx.fillStyle = 'rgba(8,10,16,0.78)';
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, W / 2, Hh / 2 + 2, W - 60);
    tex.needsUpdate = true;
  }

  // «+3 Stone»: одинаковые находки подряд складываются в одну строку.
  gain(id, n) {
    const f = this.feed;
    if (f.id === id && f.t > 0) f.n += n; else { f.id = id; f.n = n; }
    f.t = 1.6;
    this.msg(`+${f.n} ${ITEMS[id].name}`, '#bfffd0', 1.6);
  }

  update(dt) {
    if (this.feed.t > 0) this.feed.t -= dt;
    if (this.sayT > 0) {
      this.sayT -= dt;
      this.say.mesh.material.opacity = Math.min(1, this.sayT * 3);
      if (this.sayT <= 0) { this.say.mesh.visible = false; this.sayKey = ''; }
    }
  }

  // hp, armor (доля урона, которую снимает броня), clock, night, place — где игрок («Caves», «Deep»), poison
  vitals(d) {
    const key = `${Math.ceil(d.hp)}|${d.armor}|${d.clock}|${d.night}|${d.place}|${d.poison}`;
    if (key === this.vKey) return;
    this.vKey = key;
    const { ctx, canvas, tex } = this.vit, W = canvas.width, Hh = canvas.height;
    const low = d.hp <= 25;
    ctx.clearRect(0, 0, W, Hh);
    rr(ctx, 4, 4, W - 8, Hh - 8, 22);
    ctx.fillStyle = 'rgba(8,10,16,0.74)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = low ? 'rgba(255,80,70,0.9)' : 'rgba(140,220,160,0.6)';
    ctx.stroke();
    // полоса здоровья
    const bx = 22, by = 20, bw = 280, bh = 30, f = Math.max(0, d.hp / MAX_HP);
    rr(ctx, bx, by, bw, bh, 8);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    if (f > 0) {
      rr(ctx, bx, by, Math.max(16, bw * f), bh, 8);
      ctx.fillStyle = d.poison ? '#9adf40' : low ? '#ff5046' : '#3ddc84';
      ctx.fill();
    }
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 26px ${FONT}`;
    ctx.fillText(String(Math.max(0, Math.ceil(d.hp))), bx + bw / 2, by + bh / 2 + 2);
    // броня
    ctx.fillStyle = '#5a9bff';
    ctx.beginPath();
    ctx.moveTo(322, 18); ctx.lineTo(352, 18); ctx.lineTo(352, 38); ctx.lineTo(337, 54); ctx.lineTo(322, 38);
    ctx.closePath();
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = d.armor > 0 ? '#cfe2ff' : 'rgba(207,226,255,0.4)';
    ctx.font = `800 30px ${FONT}`;
    ctx.fillText(`${d.armor}%`, 362, 37);
    ctx.fillStyle = 'rgba(200,210,225,0.9)';
    ctx.font = `700 24px ${FONT}`;
    ctx.fillText(d.place, 22, 76);
    ctx.textAlign = 'right';
    ctx.fillStyle = d.night ? '#9db4ff' : '#ffe14d';
    ctx.fillText(`${d.night ? '☾' : '☀'} ${d.clock}`, W - 22, 76);
    tex.needsUpdate = true;
  }

  hotbar(player) {
    const key = player.hotbar.map((id) => (id ? `${id}:${player.count(id)}` : '-')).join('|') + player.sel + (player.equip.off || '');
    if (key === this.bKey) return;
    this.bKey = key;
    const { ctx, canvas, tex } = this.belt, W = canvas.width, Hh = canvas.height;
    ctx.clearRect(0, 0, W, Hh);
    const S = 92, gap = 6, x0 = (W - HOTBAR * S - (HOTBAR - 1) * gap) / 2;
    for (let i = 0; i < HOTBAR; i++) {
      const x = x0 + i * (S + gap), y = (Hh - S) / 2, id = player.hotbar[i], sel = i === player.sel;
      rr(ctx, x, y, S, S, 14);
      ctx.fillStyle = sel ? 'rgba(60,90,70,0.92)' : 'rgba(8,10,16,0.74)';
      ctx.fill();
      ctx.lineWidth = sel ? 5 : 2;
      ctx.strokeStyle = sel ? '#7dffb0' : 'rgba(160,190,210,0.4)';
      ctx.stroke();
      if (!id) continue;
      drawIcon(ctx, ITEMS[id], x + 12, y + 8, S - 24);
      const n = player.count(id);
      if (n > 1) {
        ctx.font = `800 26px ${FONT}`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'alphabetic';
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.strokeText(String(n), x + S - 8, y + S - 8);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(String(n), x + S - 8, y + S - 8);
      }
    }
    tex.needsUpdate = true;
  }
}
