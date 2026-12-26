import * as THREE from 'three';
import { early } from './util.js';

export const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

// Плоскость w × h метров с canvas-текстурой pw × ph пикселей — основа любых табло и кнопок.
// mips: false — для табло, которое перерисовывается посреди игры: без мип-уровней текстура
// грузится в видеокарту заметно быстрее (годится, пока табло видно примерно в свой размер).
export function panel(w, h, pw, ph, { onTop = false, mips = true } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = pw;
  canvas.height = ph;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (mips) tex.anisotropy = 4;
  else {
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
  }
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, depthTest: !onTop, fog: false, toneMapped: false,
    }),
  );
  if (onTop) mesh.renderOrder = 900;
  early(tex, mesh);
  return { mesh, canvas, ctx: canvas.getContext('2d'), tex };
}

// Контур скруглённого прямоугольника.
export function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Контур сердечка с центром (cx, cy) и «радиусом» s.
export function heart(ctx, cx, cy, s) {
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.9);
  ctx.bezierCurveTo(cx - s * 1.7, cy - s * 0.1, cx - s * 0.8, cy - s * 1.25, cx, cy - s * 0.4);
  ctx.bezierCurveTo(cx + s * 0.8, cy - s * 1.25, cx + s * 1.7, cy - s * 0.1, cx, cy + s * 0.9);
  ctx.closePath();
}

// Меню в 3D: заголовок и кнопки, которые выбирают лучом (выстрелом или указкой).
// Работает одинаково в шлеме и на экране.
//   buttons: [{ id, label, w, h, x, y, pw, ph, primary }] — размеры в метрах и пикселях текстуры
//   hint    — подсказка внизу заголовка
//   onTop   — рисовать поверх геометрии мира (меню не спрячется в стене)
export class Menu {
  constructor(scene, { buttons, hint = '', onTop = false, position = [0, 0, -4.2] }) {
    this.group = new THREE.Group();
    this.group.position.set(...position);
    this.group.visible = false;
    scene.add(this.group);
    this.hint = hint;

    this.title = panel(3.3, 1.25, 1024, 388, { onTop });
    this.title.mesh.position.set(0, 2.62, 0);
    this.group.add(this.title.mesh);

    this.buttons = [];
    this.meshes = [];
    this.active = [];
    for (const b of buttons) {
      const p = panel(b.w, b.h, b.pw, b.ph, { onTop });
      p.mesh.position.set(b.x, b.y, 0);
      p.mesh.userData.btn = b.id;
      this.group.add(p.mesh);
      this.buttons.push({ id: b.id, label: b.label, primary: !!b.primary, p, hover: false });
      this.meshes.push(p.mesh);
    }

    this.ray = new THREE.Raycaster();
    this.hover = null;
    this.redrawButtons();
  }

  get visible() { return this.group.visible; }
  set visible(v) { this.group.visible = v; }

  // Ставит меню в точку (x, z) лицом по курсу yaw (0 — лицевая сторона смотрит в +Z).
  place(x, z, yaw = 0) {
    this.group.position.set(x, 0, z);
    this.group.rotation.set(0, yaw, 0);
    this.group.updateMatrixWorld(true);
  }

  // Подсвеченные кнопки-варианты (например, выбранный сеттинг). Если в меню несколько рядов
  // с выбором, передаются сразу все выбранные: setActive('size:big', 'mode:hard').
  setActive(...ids) {
    this.active = ids;
    this.redrawButtons();
  }

  setLabel(id, label) {
    const b = this.buttons.find((x) => x.id === id);
    if (b && b.label !== label) {
      b.label = label;
      this._drawButton(b);
    }
  }

  // Рисует заголовок и показывает меню. lines — две строки под заголовком.
  show({ title, lines = ['', ''], color = '#5adcff', gold = false }) {
    const { ctx, canvas, tex } = this.title;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    rr(ctx, 6, 6, W - 12, H - 12, 40);
    ctx.fillStyle = 'rgba(8,12,24,0.8)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.font = `900 104px ${FONT}`;
    ctx.fillText(title, W / 2, 132, W - 80);
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 50px ${FONT}`;
    ctx.fillText(lines[0] || '', W / 2, 212, W - 80);
    ctx.fillStyle = gold ? '#ffe14d' : 'rgba(200,225,245,0.9)';
    ctx.font = `600 44px ${FONT}`;
    ctx.fillText(lines[1] || '', W / 2, 274, W - 80);
    ctx.fillStyle = 'rgba(160,200,230,0.75)';
    ctx.font = `500 32px ${FONT}`;
    ctx.fillText(this.hint, W / 2, 340, W - 80);
    tex.needsUpdate = true;
    this.visible = true;
  }

  redrawButtons() {
    for (const b of this.buttons) this._drawButton(b);
  }

  _drawButton(b) {
    const { ctx, canvas, tex } = b.p;
    const W = canvas.width, H = canvas.height;
    const active = this.active.includes(b.id);
    ctx.clearRect(0, 0, W, H);
    rr(ctx, 8, 8, W - 16, H - 16, b.primary ? 50 : 30);
    if (b.primary) ctx.fillStyle = b.hover ? '#3dffa0' : '#19c97a';
    else if (active) ctx.fillStyle = b.hover ? '#7ae6ff' : '#35c8f5';
    else ctx.fillStyle = b.hover ? 'rgba(70,110,160,0.95)' : 'rgba(14,22,40,0.85)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = b.primary ? '#d6ffe9' : active ? '#ffffff' : 'rgba(120,200,255,0.8)';
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = b.primary || active ? '#04131f' : '#ffffff';
    ctx.font = b.primary ? `900 88px ${FONT}` : `700 54px ${FONT}`;
    ctx.fillText(b.label, W / 2, H / 2 + 4, W - 50);
    tex.needsUpdate = true;
  }

  // Возвращает {id, point, dist} кнопки под лучом или null. dir — единичный вектор.
  raycast(origin, dir, maxDist = Infinity) {
    if (!this.visible) return null;
    this.ray.set(origin, dir);
    this.ray.far = maxDist;
    const hit = this.ray.intersectObjects(this.meshes, false)[0];
    return hit ? { id: hit.object.userData.btn, point: hit.point, dist: hit.distance } : null;
  }

  setHover(id) {
    if (id === this.hover) return;
    this.hover = id;
    for (const b of this.buttons) {
      const h = b.id === id;
      if (h !== b.hover) {
        b.hover = h;
        b.p.mesh.scale.setScalar(h ? 1.07 : 1);
        this._drawButton(b);
      }
    }
  }
}
