import * as THREE from 'three';
import { panel, rr, FONT } from '../../engine/js/ui3d.js';
import { CFG } from './config.js';

// Выбор карты усиления: несколько карт дугой перед игроком, строка над ними, под ними — кнопки
// «перебросить» и «отказаться» и полоска с тем, что у игрока уже набрано. Карту и кнопку выбирают лучом
// (указкой в шлеме, взглядом на экране) или выстрелом — как кнопки меню; на экране ещё и клавишами.
// Рисуется поверх мира: за стеной не спрячется.
const R = 2.4;                    // на таком расстоянии от игрока
const STEP = 0.3;                 // угол между соседними картами, рад
const W_M = 0.64, H_M = 0.9;      // карта, м
const PW = 512, PH = 720;         // …и в пикселях холста
const Y = 1.72;                   // высота центра карт: прицел на экране приходится на свободное место под текстом
const BTN_W = 0.66, BTN_H = 0.15; // кнопка под картами, м
const BTN_PW = 528, BTN_PH = 120;
const BTN_Y = Y - H_M / 2 - 0.14;
const MAX_CARDS = CFG.cardChoices + CFG.pacts.gambler.choices;
const COST = '#ff8a7a';           // цвет строки «чем платят»

// Текст по строкам не шире max пикселей (шрифт уже задан в ctx).
function wrap(ctx, text, max) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > max) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Ставит плашку на дугу вокруг игрока: он стоит в (0, 0, R) группы, плашка под углом a повёрнута к нему лицом.
function onArc(mesh, a, y) {
  mesh.position.set(Math.sin(a) * R, y, R - Math.cos(a) * R);
  mesh.rotation.y = -a;
}

// Полоска «что набрано из карт»: подпись и цветные названия через точку, в одну–три строки.
// Используется под картами и над меню с итогами игры.
//   width — ширина в метрах; items: [{ text, color }] (Game.build()). Пустой набор — полоска спрятана.
const S_PW = 1536, S_ROW = 58, S_PAD = 22, S_ROWS = 3;
export class BuildStrip {
  constructor(width, { onTop = true, label = 'YOUR BUILD' } = {}) {
    const ph = S_ROWS * S_ROW + 2 * S_PAD;
    this.p = panel(width, (width * ph) / S_PW, S_PW, ph, { onTop });
    this.mesh = this.p.mesh;
    this.mesh.visible = false;
    this.label = label;
    this.height = (width * ph) / S_PW;
    this._key = '';
  }

  set(items) {
    const key = items.map((i) => i.text).join('|');
    this.mesh.visible = items.length > 0;
    if (key === this._key) return;
    this._key = key;
    const { ctx, canvas, tex } = this.p;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    if (!items.length) { tex.needsUpdate = true; return; }
    ctx.font = `700 38px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const SEP = '  ·  ', sepW = ctx.measureText(SEP).width, max = W - 2 * S_PAD - 40;
    // раскладка по строкам: подпись — первым «словом» первой строки
    const words = [{ text: `${this.label}:`, color: 'rgba(170,195,220,0.85)' }, ...items];
    const rows = [[]];
    let w = 0;
    for (const it of words) {
      const tw = ctx.measureText(it.text).width, row = rows[rows.length - 1];
      if (row.length && w + sepW + tw > max) {
        if (rows.length === S_ROWS) { row.push({ text: '…', color: '#ffffff', w: ctx.measureText('…').width }); break; }
        rows.push([{ ...it, w: tw }]);
        w = tw;
      } else {
        w += (row.length ? sepW : 0) + tw;
        row.push({ ...it, w: tw });
      }
    }
    const h = rows.length * S_ROW + 2 * S_PAD, top = (H - h) / 2;
    rr(ctx, 6, top + 4, W - 12, h - 8, 30);
    ctx.fillStyle = 'rgba(8,12,24,0.8)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(160,200,230,0.45)';
    ctx.stroke();
    rows.forEach((row, r) => {
      const total = row.reduce((s, it) => s + it.w, 0) + (row.length - 1) * sepW;
      let x = (W - total) / 2;
      const y = top + S_PAD + S_ROW * (r + 0.5) + 2;
      row.forEach((it, i) => {
        if (i) {
          ctx.fillStyle = 'rgba(150,170,195,0.6)';
          ctx.fillText(SEP, x, y);
          x += sepW;
        }
        ctx.fillStyle = it.color;
        ctx.fillText(it.text, x, y);
        x += it.w;
      });
    });
    tex.needsUpdate = true;
  }
}

export class CardPicker {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);

    this.title = panel(2.2, 0.4, 1024, 186, { onTop: true });
    this.title.mesh.position.set(0, Y + H_M / 2 + 0.3, 0);
    this.group.add(this.title.mesh);

    // всё, во что можно попасть лучом: карты (userData.pick — номер) и кнопки (userData.pick — id)
    this.slots = [];
    this.buttons = [];
    this.meshes = [];
    for (let i = 0; i < MAX_CARDS; i++) {
      const p = panel(W_M, H_M, PW, PH, { onTop: true });
      p.mesh.userData.pick = i;
      p.mesh.visible = false;
      this.group.add(p.mesh);
      this.slots.push({ p, card: null, hover: false });
      this.meshes.push(p.mesh);
    }
    for (let i = 0; i < 2; i++) {
      const p = panel(BTN_W, BTN_H, BTN_PW, BTN_PH, { onTop: true });
      onArc(p.mesh, (i - 0.5) * 0.3, BTN_Y);
      p.mesh.visible = false;
      this.group.add(p.mesh);
      this.buttons.push({ p, spec: null, hover: false });
      this.meshes.push(p.mesh);
    }
    this.strip = new BuildStrip(2.3);
    this.strip.mesh.position.set(0, BTN_Y - BTN_H / 2 - 0.05 - this.strip.height / 2, 0);
    this.group.add(this.strip.mesh);

    this.cards = null;     // что сейчас предложено (null — карт нет: только строка или ничего)
    this.keys = false;     // подписывать карты и кнопки клавишами (игра на экране)
    this.hover = -1;
    this.ray = new THREE.Raycaster();
  }

  get visible() { return this.group.visible; }
  // Есть из чего выбирать (а не только строка «ждём остальных»).
  get open() { return this.group.visible && !!this.cards; }

  // Ставит карты в R метрах перед точкой (x, z) по курсу yaw (как app.headYaw: 0 — взгляд вдоль -Z).
  place(x, z, yaw) {
    this.group.position.set(x - Math.sin(yaw) * R, 0, z - Math.cos(yaw) * R);
    this.group.rotation.set(0, yaw, 0);
    this.group.updateMatrixWorld(true);
  }

  // cards:   [{ name, desc, rarity, tag, cost, note }] (Game.cardView): tag — ярлык над названием, cost — чем
  //          за карту платят, note — строка внизу (что у игрока уже есть);
  // actions: кнопки под картами, не больше двух: [{ id, label, key, off }] (off — нажать нельзя);
  // build:   что у игрока уже набрано (Game.build()).
  show(cards, { title, sub = '', keys = false, actions = [], build = [] }) {
    this.cards = cards;
    this.keys = keys;
    this.hover = -1;
    this.slots.forEach((s, i) => {
      s.card = cards[i] || null;
      s.hover = false;
      s.p.mesh.visible = !!s.card;
      s.p.mesh.scale.setScalar(1);
      if (!s.card) return;
      onArc(s.p.mesh, (i - (cards.length - 1) / 2) * STEP, Y);
      this._draw(s, i);
    });
    this.buttons.forEach((b, i) => {
      b.spec = actions[i] || null;
      b.hover = false;
      b.p.mesh.visible = !!b.spec;
      b.p.mesh.scale.setScalar(1);
      b.p.mesh.userData.pick = b.spec ? b.spec.id : null;
      if (b.spec) this._drawButton(b);
    });
    this.strip.set(build);
    this.setTitle(title, sub);
    this.group.visible = true;
    this.group.updateMatrixWorld(true);
  }

  // Выбор сделан, ждём остальных: карты убраны, строка остаётся.
  wait(title, sub = '') {
    this.cards = null;
    for (const s of this.slots) s.p.mesh.visible = false;
    for (const b of this.buttons) b.p.mesh.visible = false;
    this.strip.mesh.visible = false;
    this.setTitle(title, sub);
    this.group.visible = true;
  }

  hide() {
    this.cards = null;
    this.group.visible = false;
  }

  setTitle(title, sub = '') {
    if (title === this._title && sub === this._sub) return;
    this._title = title;
    this._sub = sub;
    const { ctx, canvas, tex } = this.title;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    rr(ctx, 6, 6, W - 12, H - 12, 36);
    ctx.fillStyle = 'rgba(8,12,24,0.82)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,225,77,0.7)';
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ffe14d';
    ctx.font = `900 72px ${FONT}`;
    ctx.fillText(title, W / 2, sub ? 86 : 116, W - 70);
    ctx.fillStyle = 'rgba(200,225,245,0.92)';
    ctx.font = `600 36px ${FONT}`;
    ctx.fillText(sub, W / 2, 142, W - 70);
    tex.needsUpdate = true;
  }

  _draw(s, i) {
    const { ctx, tex } = s.p;
    const c = s.card, rar = CFG.rarities[c.rarity], color = rar.color;
    ctx.clearRect(0, 0, PW, PH);
    rr(ctx, 10, 10, PW - 20, PH - 20, 38);
    ctx.fillStyle = s.hover ? 'rgba(34,48,78,0.97)' : 'rgba(10,14,26,0.94)';
    ctx.fill();
    ctx.lineWidth = s.hover ? 14 : 8;
    ctx.strokeStyle = color;
    ctx.stroke();

    // шапка в цвет редкости
    ctx.save();
    rr(ctx, 10, 10, PW - 20, PH - 20, 38);
    ctx.clip();
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, PW, 118);
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.font = `800 40px ${FONT}`;
    ctx.fillText(rar.name, PW / 2, 80, PW - 80);

    let y = 186;
    if (c.tag) {
      // ярлык: активный навык, его улучшение или карта с ценой
      ctx.font = `800 28px ${FONT}`;
      const w = ctx.measureText(c.tag).width + 44;
      rr(ctx, (PW - w) / 2, y - 34, w, 48, 24);
      ctx.fillStyle = c.cost ? COST : color;
      ctx.fill();
      ctx.fillStyle = '#04131f';
      ctx.fillText(c.tag, PW / 2, y);
      y += 80;
    } else {
      y += 44;
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 58px ${FONT}`;
    for (const line of wrap(ctx, c.name, PW - 90)) {
      ctx.fillText(line, PW / 2, y, PW - 70);
      y += 64;
    }
    y += 22;
    ctx.fillStyle = 'rgba(205,225,245,0.95)';
    ctx.font = `600 35px ${FONT}`;
    for (const line of wrap(ctx, c.desc, PW - 96)) {
      ctx.fillText(line, PW / 2, y, PW - 70);
      y += 44;
    }
    if (c.cost) {
      // расплата — красным, сразу под тем, что карта даёт
      y += 8;
      ctx.fillStyle = COST;
      ctx.font = `700 35px ${FONT}`;
      for (const line of wrap(ctx, c.cost, PW - 96)) {
        ctx.fillText(line, PW / 2, y, PW - 70);
        y += 44;
      }
    }

    // внизу — что у игрока уже есть, и цифра, которой карта выбирается с клавиатуры
    if (c.note) {
      ctx.fillStyle = color;
      ctx.font = `700 30px ${FONT}`;
      ctx.fillText(c.note, PW / 2, this.keys ? PH - 118 : PH - 58, PW - 80);
    }
    if (this.keys) {
      ctx.beginPath();
      ctx.arc(PW / 2, PH - 62, 28, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 34px ${FONT}`;
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), PW / 2, PH - 60);
    }
    tex.needsUpdate = true;
  }

  _drawButton(b) {
    const { ctx, tex } = b.p;
    const { label, key, off } = b.spec;
    const W = BTN_PW, H = BTN_PH;
    ctx.clearRect(0, 0, W, H);
    rr(ctx, 6, 6, W - 12, H - 12, 34);
    ctx.fillStyle = off ? 'rgba(10,14,26,0.7)' : b.hover ? 'rgba(70,110,160,0.97)' : 'rgba(14,22,40,0.92)';
    ctx.fill();
    ctx.lineWidth = b.hover && !off ? 8 : 5;
    ctx.strokeStyle = off ? 'rgba(120,140,165,0.35)' : 'rgba(120,200,255,0.85)';
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = off ? 'rgba(160,175,195,0.5)' : '#ffffff';
    ctx.font = `800 44px ${FONT}`;
    ctx.fillText(this.keys && key ? `${label}  [${key}]` : label, W / 2, H / 2 + 3, W - 44);
    tex.needsUpdate = true;
  }

  // Что под лучом: { i, point, dist } или null; i — номер карты или id кнопки. dir — единичный вектор.
  raycast(origin, dir, maxDist = Infinity) {
    if (!this.open) return null;
    this.ray.set(origin, dir);
    this.ray.far = maxDist;
    const hit = this.ray.intersectObjects(this.meshes.filter((m) => m.visible), false)[0];
    return hit ? { i: hit.object.userData.pick, point: hit.point, dist: hit.distance } : null;
  }

  // i — номер карты, id кнопки или -1 (ничего).
  setHover(i) {
    if (i === this.hover) return;
    this.hover = i;
    this.slots.forEach((s, k) => {
      const h = k === i;
      if (h === s.hover || !s.card) return;
      s.hover = h;
      s.p.mesh.scale.setScalar(h ? 1.06 : 1);
      this._draw(s, k);
    });
    for (const b of this.buttons) {
      const h = !!b.spec && b.spec.id === i && !b.spec.off;
      if (h === b.hover || !b.spec) continue;
      b.hover = h;
      b.p.mesh.scale.setScalar(h ? 1.06 : 1);
      this._drawButton(b);
    }
  }
}
