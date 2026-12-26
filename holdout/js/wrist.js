import * as THREE from 'three';
import { panel, rr, FONT } from '../../engine/js/ui3d.js';
import { footprint, quarterOf } from './citygen.js';
import { LOT, WALK } from './consts.js';

// Карта на руке. В шлеме она появляется над запястьем левой руки, когда руку подносят к лицу и смотрят на неё
// (как на часы), и всегда повёрнута к глазам; на экране — висит в правом верхнем углу.
//
// Карта — вид сверху, «вверх» на ней — туда, куда смотрит игрок, в середине — он сам. На ней дома (серые — не
// был, жёлтые — что-то осталось, зелёные — пусто), гаражи, своё убежище, сумка на месте гибели, дом с тайником
// и цель текущего задания. То, что за краем карты, показано стрелкой на ободе с расстоянием. Над картой —
// задание и сколько до его цели. Большая карта района — в меню (MAP).

const PX = 256, CX = 128, CY = 150, R = 98, RANGE = 62, EVERY = 0.1;
const QUEST = '#ffd24a', HOMEC = '#7fe08a', CRATE = '#ff5a4a', CACHE = '#ffb84a';
const _b = new THREE.Vector3(), _v = new THREE.Vector3(), _d = new THREE.Vector3();

export class Wrist {
  constructor(scene, hud, game) {
    this.g = game;
    this.p = panel(0.15, 0.15, PX, PX, { mips: false });
    const m = this.p.mesh;
    m.material.opacity = 0; m.material.depthTest = false; m.visible = false; m.renderOrder = 890;
    scene.add(m);
    // тот же холст — в углу экрана для игры без шлема
    this.desk = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.15), new THREE.MeshBasicMaterial({ map: this.p.tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false, opacity: 0.95 }));
    this.desk.renderOrder = 900; this.desk.visible = false; this.desk.position.set(0.37, 0.185, -0.55);
    game.app.camera.add(this.desk);
    this.show = 0; this.t = 0; this.seen = null; this.seenT = 0;
  }

  // hand — где левая кисть (в мире) или null; off — карту не показывать (меню, колесо, рука занята).
  // hand — где левая кисть, q — её поворот (рукоять контроллера): карта открывается, только если руку поднесли к
  // себе (ближе 0,45 м) и повернули тыльной стороной к глазам, как смотрят на часы — и с луком или оружием в
  // руках (off только пока натягивают лук). Рука под цевьём на вытянутых руках карту не открывает: она далеко.
  update(dt, vr, hand, off, q = null) {
    const g = this.g, cam = g.app.camera, m = this.p.mesh;
    let want = false;
    if (vr && hand && !off) {
      cam.getWorldPosition(_v); cam.getWorldDirection(_d);
      const dx = hand.x - _v.x, dy = hand.y + 0.1 - _v.y, dz = hand.z - _v.z, dist = Math.hypot(dx, dy, dz) || 1, on = this.show > 0.5;
      want = dist < (on ? 0.5 : 0.45) && (dx * _d.x + dy * _d.y + dz * _d.z) / dist > (on ? 0.66 : 0.8);
      if (want && q) {
        // тыльная сторона левой кисти — −X рукояти (ладонь смотрит в +X, см. hands.js); к глазам — от руки к голове
        _b.set(-1, 0, 0).applyQuaternion(q);
        want = (-dx * _b.x - (hand.y - _v.y) * _b.y - dz * _b.z) / Math.hypot(dx, hand.y - _v.y, dz) > (on ? 0.25 : 0.45);
      }
    }
    this.show += ((want ? 1 : 0) - this.show) * Math.min(1, dt * 9);
    const on = vr && this.show > 0.03;
    m.visible = on;
    this.desk.visible = !vr && !off && g.deadT <= 0;
    if (on) {
      m.material.opacity = this.show * 0.97;
      m.position.set(hand.x, hand.y + 0.135, hand.z);
      cam.getWorldQuaternion(m.quaternion);
      m.scale.setScalar(0.75 + 0.25 * this.show);
    }
    if (!on && !this.desk.visible) return;
    if ((this.t -= dt) > 0) return;
    this.t = EVERY;
    this.draw();
  }

  draw() {
    const g = this.g, { ctx, tex } = this.p, b = g.body, yaw = g.yaw(), c = Math.cos(yaw), s = Math.sin(yaw), S = R / RANGE, town = g.city.town;
    if (!this.seen || g.time - this.seenT > 2) { this.seen = g.ui.seenBy(); this.seenT = g.time; }
    ctx.clearRect(0, 0, PX, PX);
    // задание и расстояние до цели
    const tg = g.qTarget;
    ctx.fillStyle = 'rgba(14,18,24,0.9)'; rr(ctx, 4, 2, PX - 8, 44, 10); ctx.fill();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = QUEST; ctx.font = `700 17px ${FONT}`;
    ctx.fillText(g.goalText() || (g.save.cache ? 'You hold this place' : 'Find the cache'), PX / 2, 15, PX - 20);
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = `500 14px ${FONT}`;
    if (tg) ctx.fillText(`${tg.label} · ${Math.round(Math.hypot(tg.x - b.x, tg.z - b.z))} m${Math.abs(tg.y - b.y) > 2 ? (tg.y > b.y ? ' ↑' : ' ↓') : ''}`, PX / 2, 34, PX - 20);
    // диск
    ctx.save();
    ctx.beginPath(); ctx.arc(CX, CY, R, 0, 6.283); ctx.closePath();
    ctx.fillStyle = 'rgba(30,32,36,0.94)'; ctx.fill();
    ctx.clip();
    ctx.translate(CX, CY); ctx.rotate(yaw); ctx.scale(S, S); ctx.translate(-b.x, -b.z);
    const q0 = quarterOf(b.x), q1 = quarterOf(b.z), E = LOT + WALK;
    for (let qx = q0 - 1; qx <= q0 + 1; qx++) for (let qz = q1 - 1; qz <= q1 + 1; qz++) {
      const Q = town.quarter(qx, qz);
      if (Math.hypot(Math.max(0, Math.abs(Q.cx - b.x) - E), Math.max(0, Math.abs(Q.cz - b.z) - E)) > RANGE) continue;
      ctx.fillStyle = '#4a4c4f'; ctx.fillRect(Q.cx - E, Q.cz - E, 2 * E, 2 * E);
      ctx.fillStyle = Q.inside ? '#3d4a36' : '#34382f'; ctx.fillRect(Q.cx - LOT, Q.cz - LOT, 2 * LOT, 2 * LOT);
      if (Q.special) { ctx.fillStyle = Q.special.kind === 'park' ? '#4f7f86' : '#4f5862'; for (const k of Q.special.blocks) ctx.fillRect(k[0], k[2], k[1] - k[0], k[3] - k[2]); }
      for (const h of Q.buildings) {
        const f = footprint(h), e = this.seen.get(h.id);
        ctx.fillStyle = !Q.inside ? '#55585c' : !e ? '#8a8e96' : e[1] ? '#d9a441' : '#5f9a52';
        ctx.fillRect(f[0], f[2], f[1] - f[0], f[3] - f[2]);
      }
      ctx.fillStyle = '#6a6258';
      for (const ga of Q.garages) ctx.fillRect(ga.x0, ga.z0, ga.x1 - ga.x0, ga.z1 - ga.z0);
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(CX, CY, R, 0, 6.283); ctx.stroke();
    // север
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = `700 13px ${FONT}`; ctx.fillText('N', CX + s * (R - 9), CY - c * (R - 9));
    // метки: на карте — значок, за краем — стрелка на ободе и расстояние
    const mark = (x, z, col, kind, far) => {
      const dx = x - b.x, dz = z - b.z, mx = (dx * c - dz * s) * S, my = (dx * s + dz * c) * S, l = Math.hypot(mx, my);
      if (l <= R - 8) {
        ctx.fillStyle = col; ctx.strokeStyle = '#101418'; ctx.lineWidth = 2;
        const X = CX + mx, Y = CY + my;
        ctx.beginPath();
        if (kind === 'quest') { const k = 7 + 2 * Math.sin(g.time * 5); ctx.moveTo(X, Y - k); ctx.lineTo(X + k, Y); ctx.lineTo(X, Y + k); ctx.lineTo(X - k, Y); }
        else if (kind === 'home') { ctx.moveTo(X, Y - 8); ctx.lineTo(X + 7, Y - 1); ctx.lineTo(X + 7, Y + 6); ctx.lineTo(X - 7, Y + 6); ctx.lineTo(X - 7, Y - 1); }
        else ctx.arc(X, Y, 5, 0, 6.283);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        return;
      }
      if (!far) return;
      const ux = mx / l, uy = my / l, X = CX + ux * (R - 4), Y = CY + uy * (R - 4);
      ctx.fillStyle = col; ctx.strokeStyle = '#101418'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(X + ux * 9, Y + uy * 9); ctx.lineTo(X - uy * 7 - ux * 5, Y + ux * 7 - uy * 5); ctx.lineTo(X + uy * 7 - ux * 5, Y - ux * 7 - uy * 5); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.font = `700 13px ${FONT}`; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      const tx = CX + ux * (R - 26), ty = CY + uy * (R - 26), text = `${Math.round(Math.hypot(dx, dz))}`;
      ctx.strokeText(text, tx, ty); ctx.fillText(text, tx, ty);
    };
    const hm = g.home, cr = g.save.crate;
    if (!g.save.cache && g.cachePos) mark(g.cachePos.x, g.cachePos.z, CACHE, 'dot', true);
    if (cr) mark(cr.x, cr.z, CRATE, 'dot', true);
    if (hm.s) { const w = hm.wake(); mark(w.x, w.z, HOMEC, 'home', true); }
    if (tg) mark(tg.x, tg.z, QUEST, 'quest', true);
    // игрок
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#101418'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(CX, CY - 10); ctx.lineTo(CX + 7, CY + 8); ctx.lineTo(CX, CY + 4); ctx.lineTo(CX - 7, CY + 8); ctx.closePath(); ctx.fill(); ctx.stroke();
    tex.needsUpdate = true;
  }
}
