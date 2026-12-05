import * as THREE from 'three';
import { panel, rr, FONT } from '../../engine/js/ui3d.js';
import { CFG, KEY_COLORS, KEY_ORDER } from './config.js';
import { SOLID, DOOR } from './gen.js';

// Табло перед глазами (закреплено на камере) — три небольших холста, чтобы частая перерисовка была дешёвой:
//   слева — здоровье, броня, ключи, этаж и счёт убитых (меняется редко);
//   справа — оружие: патронов наготове / в запасе и чего ему не хватает (меняется с каждым выстрелом);
//   над ними — строка сообщений («Красный ключ», «Нужен синий ключ»), гаснет сама.
// Карта этажа — отдельный холст: в шлеме это табличка перед глазами, которую включает кнопка, на экране —
// тот же холст в углу страницы.

const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;

export class Hud {
  constructor(camera) {
    this.root = new THREE.Group();
    this.root.visible = false;
    camera.add(this.root);
    const mk = (w, h, pw, ph) => {
      const p = panel(w, h, pw, ph, { onTop: true, mips: false });
      p.mesh.material.opacity = 0.92;
      this.root.add(p.mesh);
      return p;
    };
    this.vit = mk(0.36, 0.1125, 512, 160);
    this.gun = mk(0.27, 0.1125, 384, 160);
    this.say = mk(0.62, 0.062, 800, 80);
    this.say.mesh.visible = false;
    this.sayT = 0;
    this.v = { hp: 100, armor: 0, keys: [], floor: 1, kills: 0, total: 0 };
    this.a = { name: '', melee: false, ready: 0, reserve: 0, hint: '' };
    this.vKey = '';
    this.aKey = '';
    this.setMode('vr');
    this.drawVitals();
    this.drawAmmo();
  }

  set visible(v) { this.root.visible = v; }
  get visible() { return this.root.visible; }

  // В шлеме табло чуть ниже линии взгляда, на экране — у нижнего края.
  setMode(mode) {
    const y = mode === 'vr' ? -0.36 : -0.6, z = -1.1, tilt = -Math.atan2(-y, -z);
    this.vit.mesh.position.set(-0.19, y, z);
    this.gun.mesh.position.set(0.2, y, z);
    this.say.mesh.position.set(0, mode === 'vr' ? -0.24 : 0.34, z);
    for (const p of [this.vit, this.gun]) p.mesh.rotation.x = tilt;
  }

  vitals(d) {
    const key = `${Math.ceil(d.hp)}|${Math.ceil(d.armor)}|${d.keys.join()}|${d.floor}|${d.kills}|${d.total}`;
    if (key === this.vKey) return;
    this.vKey = key;
    Object.assign(this.v, d);
    this.drawVitals();
  }

  ammo(d) {
    const key = `${d.name}|${d.ready}|${d.reserve}|${d.hint}`;
    if (key === this.aKey) return;
    this.aKey = key;
    Object.assign(this.a, d);
    this.drawAmmo();
  }

  msg(text, color = '#ffffff', time = 2.6) {
    const { ctx, canvas, tex } = this.say;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.font = `800 44px ${FONT}`;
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

  frame(p, color) {
    const { ctx, canvas } = p;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    rr(ctx, 5, 5, canvas.width - 10, canvas.height - 10, 30);
    ctx.fillStyle = 'rgba(8,10,16,0.74)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.textBaseline = 'alphabetic';
  }

  drawVitals() {
    const { ctx, tex } = this.vit, { hp, armor, keys, floor, kills, total } = this.v;
    const low = hp <= 25;
    this.frame(this.vit, low ? 'rgba(255,80,70,0.9)' : 'rgba(255,170,60,0.7)');
    // здоровье: красный крест и число
    ctx.fillStyle = low ? '#ff5046' : '#ff6a5a';
    ctx.fillRect(34, 56, 44, 16);
    ctx.fillRect(48, 42, 16, 44);
    ctx.fillStyle = low ? '#ff8a80' : '#ffffff';
    ctx.font = `900 76px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(String(Math.max(0, Math.ceil(hp))), 92, 92);
    // броня: щиток и число
    ctx.fillStyle = '#5a9bff';
    ctx.beginPath();
    ctx.moveTo(262, 42); ctx.lineTo(300, 42); ctx.lineTo(300, 68); ctx.lineTo(281, 88); ctx.lineTo(262, 68);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = armor > 0 ? '#cfe2ff' : 'rgba(207,226,255,0.4)';
    ctx.font = `900 60px ${FONT}`;
    ctx.fillText(String(Math.ceil(armor)), 312, 88);
    // ключи: три гнезда
    KEY_ORDER.forEach((k, i) => {
      rr(ctx, 418 + i * 26, 40, 20, 46, 5);
      if (keys.includes(k)) {
        ctx.fillStyle = hex(KEY_COLORS[k]);
        ctx.fill();
      } else {
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255,255,255,0.25)';
        ctx.stroke();
      }
    });
    ctx.fillStyle = 'rgba(200,210,225,0.9)';
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText(`FLOOR ${floor}`, 34, 134);
    ctx.textAlign = 'right';
    ctx.fillText(`KILLS ${kills}/${total}`, 478, 134);
    tex.needsUpdate = true;
  }

  drawAmmo() {
    const { ctx, canvas, tex } = this.gun, { name, melee, ready, reserve, hint } = this.a;
    const W = canvas.width, bad = hint && hint !== 'ONE HAND';
    this.frame(this.gun, bad ? 'rgba(255,80,70,0.9)' : 'rgba(255,170,60,0.7)');
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(200,210,225,0.9)';
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText(name.toUpperCase(), 30, 48, W - 60);
    if (!melee) {
      ctx.fillStyle = ready > 0 ? '#ffffff' : '#ff6a5a';
      ctx.font = `900 72px ${FONT}`;
      const text = String(ready);
      ctx.fillText(text, 30, 116);
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(200,210,225,0.8)';
      ctx.font = `700 40px ${FONT}`;
      ctx.fillText(`/ ${reserve}`, 44 + tw, 114);
    }
    if (hint) {
      ctx.textAlign = 'right';
      ctx.fillStyle = bad ? '#ff6a5a' : '#ffe14d';
      ctx.font = `800 28px ${FONT}`;
      ctx.fillText(hint, W - 28, 140, W - 56);
    }
    tex.needsUpdate = true;
  }
}

// Карта этажа: открытые части, двери (запертые — цветом ключа), выход и стрелка игрока. Север сверху.
export class Automap {
  constructor(camera) {
    this.p = panel(0.42, 0.42, 368, 368, { onTop: true, mips: false });
    this.p.mesh.position.set(0, -0.02, -0.95);
    this.p.mesh.material.opacity = 0.9;
    this.p.mesh.visible = false;
    camera.add(this.p.mesh);
    this.canvas = this.p.canvas;
    this.cell = -1;
    this.yaw = 0;
    this.t = 0;
  }

  set visible(v) { this.p.mesh.visible = v; }
  get visible() { return this.p.mesh.visible; }

  // Перерисовка — только когда на карте что-то изменилось и не чаще пяти раз в секунду.
  update(dt, level, x, z, yaw, force = false) {
    this.t -= dt;
    const CS = CFG.cell, cell = Math.floor(z / CS) * level.w + Math.floor(x / CS);
    if (!force && !level.mapDirty && cell === this.cell && Math.abs(yaw - this.yaw) < 0.25) return;
    if (!force && this.t > 0) return;
    this.t = 0.2;
    this.cell = cell;
    this.yaw = yaw;
    level.mapDirty = false;
    const { ctx, canvas, tex } = this.p, S = canvas.width, W = level.w, H = level.h;
    const k = Math.floor(S / W), off = (S - k * W) / 2;
    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = 'rgba(6,8,12,0.82)';
    ctx.fillRect(0, 0, S, S);
    for (let y = 0; y < H; y++) {
      for (let cx = 0; cx < W; cx++) {
        const i = y * W + cx;
        if (!level.seen[i] || level.cells[i] === SOLID) continue;
        if (level.cells[i] === DOOR) {
          const d = level.doorAt.get(i);
          ctx.fillStyle = d.exit ? '#40ff80' : d.key ? hex(KEY_COLORS[d.key]) : '#c9a23a';
        } else ctx.fillStyle = level.map.feat[i] === level.map.exit.feat ? '#2a8a4a' : '#5c6672';
        ctx.fillRect(off + cx * k, off + y * k, k, k);
      }
    }
    // игрок: стрелка по курсу взгляда (0 — на север, то есть вверх)
    const px = off + (x / CS) * k, py = off + (z / CS) * k;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-yaw);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -k * 1.5); ctx.lineTo(k, k * 1.1); ctx.lineTo(0, k * 0.5); ctx.lineTo(-k, k * 1.1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    tex.needsUpdate = true;
  }
}
