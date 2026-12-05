import * as THREE from 'three';
import { panel, rr, FONT } from '../../engine/js/ui3d.js';
import { clamp } from '../../engine/js/util.js';

// Интерфейс в мире: табло боя над соперником, объявления перед игроком и большой экран карьеры.
// Перерисовка canvas — это загрузка текстуры в видеокарту, в шлеме она стоит времени кадра. Поэтому всё, что
// меняется каждый кадр (полоски здоровья и выносливости, подсветка кнопки под лучом), сделано отдельными
// плоскостями, а текстуры перерисовываются только по событию.

const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _o = new THREE.Vector3(), _d = new THREE.Vector3();

// ------------------------------------------------------------------ табло боя

const HW = 0.52, HH = 0.2, HPW = 520, HPH = 200;
const BARS = [
  { x: 20, y: 58, w: 480, h: 24, color: 0xff4a4a },    // здоровье соперника
  { x: 20, y: 88, w: 480, h: 11, color: 0xffd23a },    // его выносливость
  { x: 92, y: 126, w: 408, h: 24, color: 0x3ddc84 },   // здоровье игрока
  { x: 92, y: 156, w: 408, h: 11, color: 0x4ac8ff },   // выносливость игрока
];

export class FightHud {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    this.plate = panel(HW, HH, HPW, HPH, { mips: false });
    this.plate.mesh.renderOrder = 20;
    this.group.add(this.plate.mesh);
    const geo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
    this.bars = BARS.map((b) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: b.color, fog: false, toneMapped: false, depthWrite: false, transparent: true }));
      m.position.set((b.x / HPW - 0.5) * HW, (0.5 - (b.y + b.h / 2) / HPH) * HH, 0.002);
      m.renderOrder = 21;
      this.group.add(m);
      return { m, full: (b.w / HPW) * HW, h: (b.h / HPH) * HH };
    });
    this.time = panel((170 / HPW) * HW, (40 / HPH) * HH, 170, 40, { mips: false });
    this.time.mesh.position.set((415 / HPW - 0.5) * HW, (0.5 - 30 / HPH) * HH, 0.002);
    this.time.mesh.renderOrder = 21;
    this.group.add(this.time.mesh);
    this.text = '';
    this.placed = false;
  }

  get visible() { return this.group.visible; }
  set visible(v) { this.group.visible = v; if (!v) this.placed = false; }

  setFighter(opp) {
    const { ctx, tex } = this.plate;
    ctx.clearRect(0, 0, HPW, HPH);
    rr(ctx, 3, 3, HPW - 6, HPH - 6, 22);
    ctx.fillStyle = 'rgba(8,12,24,0.82)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(120,200,255,0.6)';
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (const b of BARS) ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText(opp.name, 20, 42, 300);
    ctx.font = `800 26px ${FONT}`;
    ctx.fillStyle = '#9ff0c0';
    ctx.fillText('YOU', 20, 150);
    tex.needsUpdate = true;
    this.text = '';
  }

  set(php, pst, ohp, ost, gassed = false) {
    const v = [ohp, ost, php, pst];
    for (let i = 0; i < 4; i++) {
      const b = this.bars[i], f = clamp(v[i], 0, 1);
      b.m.scale.set(Math.max(1e-4, b.full * f), b.h, 1);
    }
    // устал — полоска выносливости игрока сереет, выдохся — краснеет, пока не отдышится
    this.bars[3].m.material.color.setHex(gassed ? 0xff5a6e : pst < 0.3 ? 0x8a93a0 : 0x4ac8ff);
  }

  clock(text) {
    if (text === this.text) return;
    this.text = text;
    const { ctx, canvas, tex } = this.time;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe14d';
    ctx.font = `700 28px ${FONT}`;
    ctx.fillText(text, canvas.width - 2, canvas.height / 2 + 1, canvas.width - 4);
    tex.needsUpdate = true;
  }

  // Над головой соперника, лицом к игроку.
  place(head, eye) {
    _v.set(head.x, Math.max(head.y + 0.34, 1.35), head.z);
    if (this.placed) this.group.position.lerp(_v, 0.2);
    else this.group.position.copy(_v);
    this.placed = true;
    this.group.lookAt(eye);
  }
}

// ------------------------------------------------------------------ объявления

export class Banner {
  constructor(scene) {
    this.p = panel(0.72, 0.26, 720, 260, { onTop: true, mips: false });
    this.p.mesh.visible = false;
    scene.add(this.p.mesh);
    this.left = 0;
    this.fresh = false;
  }

  show(text, sub = '', color = '#ffffff', seconds = 1.5) {
    const { ctx, canvas, tex, mesh } = this.p;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.font = `900 ${text.length > 3 ? 104 : 170}px ${FONT}`;
    const y = sub ? 140 : 170;
    ctx.lineWidth = 16;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.strokeText(text, W / 2, y, W - 40);
    ctx.fillStyle = color;
    ctx.fillText(text, W / 2, y, W - 40);
    if (sub) {
      ctx.font = `700 46px ${FONT}`;
      ctx.lineWidth = 10;
      ctx.strokeText(sub, W / 2, 220, W - 40);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(sub, W / 2, 220, W - 40);
    }
    tex.needsUpdate = true;
    mesh.visible = true;
    mesh.material.opacity = 1;
    this.left = seconds;
    this.fresh = true;
  }

  hide() {
    this.left = 0;
    this.p.mesh.visible = false;
  }

  // Висит чуть выше линии взгляда и плавно идёт за головой: head — голова, yaw — курс взгляда.
  update(dt, head, yaw) {
    const mesh = this.p.mesh;
    if (!mesh.visible) return;
    this.left -= dt;
    if (this.left <= 0) { mesh.visible = false; return; }
    mesh.material.opacity = Math.min(1, this.left * 4);
    _v.set(head.x - Math.sin(yaw) * 1.25, head.y + 0.36, head.z - Math.cos(yaw) * 1.25);
    if (this.fresh) mesh.position.copy(_v); else mesh.position.lerp(_v, 1 - Math.exp(-dt * 3));
    this.fresh = false;
    mesh.lookAt(head);
  }
}

// ------------------------------------------------------------------ экран карьеры

// Большой экран с нарисованным на canvas интерфейсом. Кнопки — прямоугольники на холсте (regions):
// луч контроллера или курсора пересекается с плоскостью, точка переводится в пиксели и ищется в них.
// Подсветка кнопки под лучом — отдельная плоскость поверх, текстура при наведении не перерисовывается.
export class Screen {
  constructor(scene, w = 2.4, h = 1.5, pw = 1600, ph = 1000) {
    this.w = w; this.h = h; this.pw = pw; this.ph = ph;
    this.p = panel(w, h, pw, ph);
    this.mesh = this.p.mesh;
    this.mesh.visible = false;
    this.mesh.renderOrder = 30;
    scene.add(this.mesh);
    this.ctx = this.p.ctx;
    this.regions = [];
    this.hover = null;
    this.hl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.26, depthWrite: false, fog: false, toneMapped: false,
    }));
    this.hl.visible = false;
    this.hl.renderOrder = 31;
    this.mesh.add(this.hl);
  }

  get visible() { return this.mesh.visible; }
  set visible(v) { this.mesh.visible = v; if (!v) this.setHover(null); }

  // В шлеме экран стоит у дальних канатов, на экране монитора — ближе, иначе надписи мелкие.
  place(x, y, z, scale = 1) {
    this.mesh.position.set(x, y, z);
    this.mesh.scale.setScalar(scale);
    this.mesh.updateMatrixWorld(true);
  }

  begin() {
    const c = this.ctx;
    c.clearRect(0, 0, this.pw, this.ph);
    c.globalAlpha = 1;
    this.regions.length = 0;
    return c;
  }

  end() {
    this.p.tex.needsUpdate = true;
    const id = this.hover;
    this.hover = null;
    this.setHover(id);
  }

  region(id, x, y, w, h) { this.regions.push({ id, x, y, w, h }); }

  // Возвращает { id, dist }: id — кнопка под лучом или null, если луч попал в экран мимо кнопок.
  // Луч мимо экрана — null. dir — единичный вектор.
  raycast(origin, dir) {
    if (!this.visible) return null;
    _m.copy(this.mesh.matrixWorld).invert();
    _o.copy(origin).applyMatrix4(_m);
    _d.copy(dir).transformDirection(_m);
    if (_d.z > -1e-4) return null;
    const t = -_o.z / _d.z;
    if (t <= 0) return null;
    const x = _o.x + _d.x * t, y = _o.y + _d.y * t;
    if (Math.abs(x) > this.w / 2 || Math.abs(y) > this.h / 2) return null;
    const px = (x / this.w + 0.5) * this.pw, py = (0.5 - y / this.h) * this.ph;
    let id = null;
    for (const r of this.regions) if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) id = r.id;
    return { id, dist: t * this.mesh.scale.x };
  }

  setHover(id) {
    if (id === this.hover) return;
    this.hover = id;
    const r = id && this.regions.find((x) => x.id === id);
    this.hl.visible = !!r;
    if (!r) return;
    this.hl.position.set(((r.x + r.w / 2) / this.pw - 0.5) * this.w, (0.5 - (r.y + r.h / 2) / this.ph) * this.h, 0.003);
    this.hl.scale.set((r.w / this.pw) * this.w, (r.h / this.ph) * this.h, 1);
  }

  // --- рисование

  box(x, y, w, h, r, fill, stroke = null, lw = 3) {
    const c = this.ctx;
    rr(c, x, y, w, h, r);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.lineWidth = lw; c.strokeStyle = stroke; c.stroke(); }
  }

  text(str, x, y, { size = 30, weight = 600, color = '#ffffff', align = 'left', max = undefined } = {}) {
    const c = this.ctx;
    c.font = `${weight} ${size}px ${FONT}`;
    c.textAlign = align;
    c.textBaseline = 'alphabetic';
    c.fillStyle = color;
    c.fillText(str, x, y, max);
  }

  // Полоска-шкала: frac — заполнение 0..1.
  bar(x, y, w, h, frac, color) {
    const c = this.ctx;
    c.fillStyle = 'rgba(255,255,255,0.12)';
    c.fillRect(x, y, w, h);
    c.fillStyle = color;
    c.fillRect(x, y, Math.round(w * clamp(frac, 0, 1)), h);
  }

  // kind: primary — главное действие, danger — то, что стоит денег или турнира, plain — остальное.
  button(id, x, y, w, h, label, { kind = 'plain', disabled = false, size = 0, active = false } = {}) {
    const fills = { primary: '#19c97a', danger: 'rgba(150,40,50,0.9)', plain: 'rgba(30,48,80,0.95)' };
    const fill = disabled ? 'rgba(40,46,60,0.7)' : active ? '#35c8f5' : fills[kind];
    this.box(x, y, w, h, Math.min(24, h / 3), fill, disabled ? 'rgba(120,130,150,0.35)' : kind === 'primary' ? '#d6ffe9' : 'rgba(120,200,255,0.8)');
    this.text(label, x + w / 2, y + h / 2 + (size || h * 0.42) * 0.36, {
      size: size || Math.round(h * 0.42), weight: 800, align: 'center', max: w - 24,
      color: disabled ? 'rgba(200,210,225,0.45)' : kind === 'primary' || active ? '#04131f' : '#ffffff',
    });
    if (!disabled) this.region(id, x, y, w, h);
  }
}
