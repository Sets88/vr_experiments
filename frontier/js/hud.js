import * as THREE from 'three';
import { panel, rr, FONT } from '../../engine/js/ui3d.js';
import { ITEMS } from './items.js';
import { HOTBAR, MAX_HP } from './player.js';
import { drawIcon } from './icons.js';
import { GRADES, PART_SLOTS as PARTS } from './quality.js';
import { ALARM } from './perks.js';
const ALARM_NAMES = ALARM.names;

// Значок разборщика (он не предмет: его берут на вкладке BUILD).
export const DISMANTLE = { id: 'dismantle', name: 'Dismantle', icon: 'dismantle', color: 0xff5a4a, about: 'Takes a machine, a station or a chest apart; its parts come back.' };
// Рамка выделения и вид сверху — тоже не предметы (topview.js).
export const SELECT = { id: 'select', name: 'Select area', icon: 'select', color: 0x7dffb0, about: 'The first press sets the level; then drag frames over machines, conveyors and chests: one button adds them to the selection, the other takes them out. Save the selection as a layout to build copies of it.' };
export const TOPVIEW = { id: 'top', name: 'Top view', icon: 'topview', color: 0x8fe8ff, about: 'Look at the factory from above and build anywhere you point.' };
// «Предмет» макета для значков: значок, выбранный игроком, в уголках рамки.
export const layoutItem = (lay, id = lay?.id) => ({ id: `layout:${id}`, name: `Layout ${id}`, icon: 'layout', color: 0x35c8f5, of: ITEMS[lay?.icon] || ITEMS.belt,
  about: lay ? `A saved piece of factory, ${lay.cells.length} blocks in all: build it whole wherever you point.` : 'This layout was deleted.' });

// Табло перед глазами (закреплено на камере). Три холста, каждый перерисовывается только когда изменилось
// его содержимое: здоровье с бронёй и часами, пояс быстрого доступа, строка сообщений. Полоска копания —
// отдельная плоскость, которая просто растягивается: она меняется каждый кадр.

const NO_ENV = { air: '', bad: false, rust: false };
// Текст по словам в строки не шире w (шрифт уже задан в ctx).
function wrapLines(ctx, text, w) {
  const out = [];
  let line = '';
  for (const word of String(text).split(' ')) {
    const t = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(t).width > w) { out.push(line); line = word; } else line = t;
  }
  if (line) out.push(line);
  return out;
}

// Текущее задание (quests.js) на холсте w × h: o — { n, of, title, text, prog: [есть, надо] | null }; full — с
// текстом «как это сделать», иначе только заголовок. Возвращает высоту нарисованной плашки. Этим же рисуется
// плашка над картой на запястье (wrist.js).
export const TASK_PX = [640, 300], TASK_COLOR = '#7dffb0';
export function drawTask(ctx, o, full = true) {
  const [W, H] = TASK_PX;
  ctx.clearRect(0, 0, W, H);
  if (!o) return 0;
  ctx.font = `600 22px ${FONT}`;
  const lines = full ? wrapLines(ctx, o.text, W - 44).slice(0, 7) : [];
  const h = lines.length ? Math.min(H, 96 + lines.length * 28 + 8) : 86;
  ctx.fillStyle = 'rgba(8,10,16,0.74)';
  rr(ctx, 2, 2, W - 4, h - 4, 16); ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(125,255,176,0.6)';
  rr(ctx, 2, 2, W - 4, h - 4, 16); ctx.stroke();
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.font = `800 20px ${FONT}`; ctx.fillStyle = TASK_COLOR;
  ctx.fillText(`TASK ${o.n} / ${o.of}`, 22, 26);
  if (o.prog) { ctx.textAlign = 'right'; ctx.font = `800 24px ${FONT}`; ctx.fillText(`${Math.min(o.prog[0], o.prog[1])} / ${o.prog[1]}`, W - 22, 27); ctx.textAlign = 'left'; }
  let size = 31;
  ctx.font = `800 ${size}px ${FONT}`;
  while (size > 20 && ctx.measureText(o.title).width > W - 44) { size--; ctx.font = `800 ${size}px ${FONT}`; }
  ctx.fillStyle = '#ffffff';
  ctx.fillText(o.title, 22, 60);
  ctx.font = `600 22px ${FONT}`; ctx.fillStyle = 'rgba(215,228,240,0.94)';
  lines.forEach((l, i) => ctx.fillText(l, 22, 104 + i * 28));
  return h;
}

export class Hud {
  constructor(camera) {
    this.camera = camera;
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
    this.gunP = mk(0.3, 0.05, 600, 100);
    this.gunP.mesh.visible = false;
    this.gKey = '';
    this.say = mk(0.6, 0.0875, 960, 140);
    this.say.mesh.visible = false;
    // текущее задание: на экране — в левом верхнем углу; в шлеме его показывает карта на запястье
    this.taskP = mk(0.8, 0.375, TASK_PX[0], TASK_PX[1]);
    this.taskP.mesh.visible = false;
    this.taskKey = '';
    this.desk = false;
    // карточка на всё поле зрения: чертёж, новый уровень, находка — с картинками и крупной надписью
    this.cardP = mk(0.92, 0.575, 1280, 800);
    this.cardP.mesh.visible = false;
    this.cardP.mesh.renderOrder = 905;
    this.cardT = 0; this.cardAge = 0;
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
    this.desk = !vr;
    if (vr) this.taskP.mesh.visible = false;
    const tilt = vr ? -Math.atan2(-y, -z) : 0;
    this.belt.mesh.position.set(vr ? 0.1 : 0.2, y, z);
    this.vit.mesh.position.set(vr ? -0.31 : -0.46, y, z);
    this.say.mesh.position.set(0, vr ? -0.24 : 0.4, z);
    this.say.mesh.scale.setScalar(vr ? 1 : 1.35);
    this.cardP.mesh.position.set(0, vr ? -0.02 : 0.03, -1);
    this.cardP.mesh.scale.setScalar(vr ? 1 : 1.75);
    this.gunP.mesh.position.set(vr ? 0.19 : 0.36, y + (vr ? 0.07 : 0.11), z);
    for (const p of [this.vit, this.belt, this.gunP]) { p.mesh.rotation.x = tilt; p.mesh.scale.setScalar(k); }
    this.digBack.position.set(-0.1, vr ? -0.12 : -0.09, z);
    this.digBar.position.set(-0.098, vr ? -0.12 : -0.09, z + 0.001);
    this.digBack.scale.set(0.2, 0.014, 1);
  }

  // Плашка задания на экране: o — как у drawTask, null — спрятать; full — с текстом.
  task(o, full) {
    const m = this.taskP.mesh;
    if (!o || !this.desk) { m.visible = false; this.taskKey = ''; return; }
    // левый верхний угол, каким бы ни было окно
    const cam = this.camera, top = Math.tan((cam.fov * Math.PI) / 360), z = 1.05;
    m.position.set(-top * cam.aspect * z + 0.43, top * z - 0.215, -z);
    m.visible = true;
    const key = `${o.n}|${o.title}|${full ? o.text : ''}|${o.prog ? o.prog.join('/') : ''}`;
    if (key === this.taskKey) return;
    this.taskKey = key;
    drawTask(this.taskP.ctx, o, full);
    this.taskP.tex.needsUpdate = true;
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
    // короткое — одной крупной строкой; длинное не сжимается в нечитаемое, а переносится на две-три строки
    const MAXW = W - 60;
    let size = 40, lines = [text];
    ctx.font = `800 ${size}px ${FONT}`;
    if (ctx.measureText(text).width > MAXW) {
      for (size of [36, 32]) {
        ctx.font = `800 ${size}px ${FONT}`;
        lines = wrapLines(ctx, text, MAXW);
        if (lines.length <= 3) break;
      }
      if (lines.length > 3) lines = [lines[0], lines[1], lines.slice(2).join(' ')];
    }
    const lh = size + 8, bh = Math.min(Hh, lines.length * lh + 20);
    const tw = Math.min(MAXW, Math.max(...lines.map((l) => ctx.measureText(l).width)));
    rr(ctx, W / 2 - tw / 2 - 26, Hh / 2 - bh / 2, tw + 52, bh, 26);
    ctx.fillStyle = 'rgba(8,10,16,0.78)';
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    lines.forEach((l, i) => ctx.fillText(l, W / 2, Hh / 2 + 2 + (i - (lines.length - 1) / 2) * lh, MAXW));
    tex.needsUpdate = true;
  }

  // Карточка: o = { kicker — крупная надпись сверху («BLUEPRINT»), title — что это, text — описание,
  // rows — ряды картинок: [{ it — предмет, n — число под ним } или 'to' (стрелка)], badge — число в круге вместо
  // картинок (уровень), foot — мелкая строка внизу, color, time — сколько секунд висит }.
  card(o) {
    const { ctx, canvas, tex, mesh } = this.cardP, W = canvas.width, Hh = canvas.height, col = o.color || '#8fe8ff';
    ctx.clearRect(0, 0, W, Hh);
    rr(ctx, 8, 8, W - 16, Hh - 16, 44);
    ctx.fillStyle = 'rgba(8,11,18,0.93)';
    ctx.fill();
    ctx.lineWidth = 8; ctx.strokeStyle = col; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = col;
    ctx.font = `900 64px ${FONT}`;
    ctx.fillText(o.kicker || '', W / 2, 104, W - 120);
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 88px ${FONT}`;
    ctx.fillText(o.title || '', W / 2, 206, W - 120);
    let y = 244;
    const rows = o.rows || [];
    if (o.badge !== undefined) {
      ctx.beginPath(); ctx.arc(W / 2, y + 118, 112, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fill();
      ctx.lineWidth = 10; ctx.strokeStyle = col; ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.font = `900 130px ${FONT}`; ctx.textBaseline = 'middle';
      ctx.fillText(String(o.badge), W / 2, y + 126, 190);
      ctx.textBaseline = 'alphabetic';
      y += 262;
    }
    // картинки: ряд — плитки с предметами, под каждой имя; 'to' — стрелка «из этого выходит то»
    const T = rows.length > 1 ? 128 : 190, GAPX = rows.length > 1 ? 48 : 64;
    for (const row of rows) {
      const wOf = (c) => (c === 'to' ? 70 : T), total = row.reduce((s, c) => s + wOf(c), 0) + GAPX * (row.length - 1);
      let x = W / 2 - total / 2;
      for (const c of row) {
        if (c === 'to') {
          ctx.fillStyle = col; ctx.font = `900 ${Math.round(T * 0.6)}px ${FONT}`;
          ctx.fillText('→', x + 35, y + T * 0.7);
        } else {
          rr(ctx, x, y, T, T, 20);
          ctx.fillStyle = 'rgba(255,255,255,0.09)'; ctx.fill();
          drawIcon(ctx, c.it, x + T * 0.1, y + T * 0.1, T * 0.8);
          if (c.n !== undefined) {
            ctx.font = `900 ${Math.round(T * 0.3)}px ${FONT}`; ctx.textAlign = 'right';
            ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(8,11,18,0.95)';
            ctx.strokeText(`×${c.n}`, x + T - 6, y + T - 8); ctx.fillStyle = '#ffffff'; ctx.fillText(`×${c.n}`, x + T - 6, y + T - 8);
            ctx.textAlign = 'center';
          }
          ctx.fillStyle = 'rgba(215,228,245,0.95)'; ctx.font = `700 ${rows.length > 1 ? 26 : 32}px ${FONT}`;
          ctx.fillText(c.it.name, x + T / 2, y + T + 34, T + GAPX - 8);
        }
        x += wOf(c) + GAPX;
      }
      y += T + 56;
    }
    // описание — по середине того, что осталось до нижней строки
    const bottom = o.foot ? Hh - 92 : Hh - 40;
    let size = 44, lines;
    for (size of [44, 38, 32]) {
      ctx.font = `700 ${size}px ${FONT}`;
      lines = wrapLines(ctx, o.text || '', W - 150);
      if (lines.length * (size + 10) <= bottom - y - 6) break;
    }
    const lh = size + 10, ty = y + Math.max(0, (bottom - y - lines.length * lh) / 2) + size;
    ctx.fillStyle = '#e6eefc';
    lines.forEach((l, i) => ctx.fillText(l, W / 2, ty + i * lh, W - 150));
    if (o.foot) {
      ctx.fillStyle = 'rgba(160,190,215,0.9)'; ctx.font = `700 30px ${FONT}`;
      ctx.fillText(o.foot, W / 2, Hh - 46, W - 120);
    }
    tex.needsUpdate = true;
    mesh.visible = true;
    mesh.material.opacity = 0;
    this.cardT = o.time || 6; this.cardAge = 0;
  }

  // Убрать карточку (быстро гаснет).
  cardOff() { if (this.cardT > 0.2) this.cardT = 0.2; }

  // «+3 Stone»: одинаковые находки подряд складываются в одну строку.
  gain(id, n) {
    const f = this.feed;
    if (f.id === id && f.t > 0) f.n += n; else { f.id = id; f.n = n; }
    f.t = 1.6;
    this.msg(`+${f.n} ${ITEMS[id].name}`, '#bfffd0', 1.6);
  }

  update(dt) {
    if (this.feed.t > 0) this.feed.t -= dt;
    if (this.cardT > 0) {
      this.cardT -= dt; this.cardAge += dt;
      this.cardP.mesh.material.opacity = Math.max(0, Math.min(1, this.cardAge * 5, this.cardT * 5));
      if (this.cardT <= 0) this.cardP.mesh.visible = false;
    }
    if (this.sayT > 0) {
      this.sayT -= dt;
      this.say.mesh.material.opacity = Math.min(1, this.sayT * 3);
      if (this.sayT <= 0) { this.say.mesh.visible = false; this.sayKey = ''; }
    }
  }

  // Оружие в руке: патронов наготове, заряженных магазинов в сумке и что с ним делать. null — спрятать.
  gun(d) {
    const key = d ? `${d.name}|${d.grade}|${d.ready}|${d.mags}|${d.rounds}|${d.hint}|${Math.round(d.foul * 10)}|${d.sub || ''}` : '';
    this.gunP.mesh.visible = !!d;
    if (key === this.gKey || !d) { this.gKey = key; return; }
    this.gKey = key;
    const { ctx, canvas, tex } = this.gunP, W = canvas.width, Hh = canvas.height;
    ctx.clearRect(0, 0, W, Hh);
    rr(ctx, 4, 4, W - 8, Hh - 8, 22);
    ctx.fillStyle = 'rgba(8,10,16,0.74)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = GRADES[d.grade].color;
    ctx.stroke();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = d.ready ? '#ffffff' : '#ff6a5a';
    ctx.font = `900 46px ${FONT}`;
    ctx.fillText(String(d.ready), 26, 38);
    const w0 = ctx.measureText(String(d.ready)).width;
    ctx.fillStyle = 'rgba(200,210,225,0.9)';
    ctx.font = `700 26px ${FONT}`;
    ctx.fillText(d.sub ? `× ${d.sub}` : `+ ${d.mags} mag${d.mags === 1 ? '' : 's'} (${d.rounds})`, 40 + w0, 42, W - 300 - w0);      // sub — лук: вид стрел
    ctx.textAlign = 'right';
    ctx.fillStyle = GRADES[d.grade].color;
    ctx.fillText(d.name, W - 24, 40);
    if (d.hint) {
      ctx.textAlign = 'left';
      ctx.fillStyle = d.scan ? '#7fe8ff' : '#ffd24a';      // голубая строка — анализатор цели
      ctx.font = `800 24px ${FONT}`;
      ctx.fillText(d.hint, 26, 78, W - 180);
    }
    // нагар — полоска справа внизу (у лука её нет)
    if (d.sub) { tex.needsUpdate = true; return; }
    rr(ctx, W - 164, 68, 140, 14, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fill();
    if (d.foul > 0.02) { rr(ctx, W - 164, 68, Math.max(10, 140 * d.foul), 14, 6); ctx.fillStyle = d.foul > 0.7 ? '#ff6a5a' : '#c9a23a'; ctx.fill(); }
    tex.needsUpdate = true;
  }

  // hp, armor (доля урона, которую снимает броня), clock, night, place — где игрок («Basin», «Caves»)
  vitals(d) {
    const env = d.env || NO_ENV, key = `${Math.ceil(d.hp)}|${d.max || MAX_HP}|${d.armor}|${d.clock}|${d.night}|${d.place}|${d.alarm || 0}|${env.air}|${env.rust}|${env.frost}`;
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
    const bx = 22, by = 20, bw = 280, bh = 30, f = Math.max(0, Math.min(1, d.hp / (d.max || MAX_HP)));
    rr(ctx, bx, by, bw, bh, 8);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    if (f > 0) {
      rr(ctx, bx, by, Math.max(16, bw * f), bh, 8);
      ctx.fillStyle = low ? '#ff5046' : '#3ddc84';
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
    ctx.fillStyle = env.rust ? '#ff9a4a' : d.armor > 0 ? '#cfe2ff' : 'rgba(207,226,255,0.4)';
    ctx.font = `800 30px ${FONT}`;
    ctx.fillText(`${d.armor}%`, 362, env.rust || env.frost ? 31 : 37);
    // ржавчина: броня и всё в руках изнашиваются быстрее
    if (env.rust) { ctx.font = `800 17px ${FONT}`; ctx.fillText('RUST', 362, 54); }
    // мороз: оружие без зимней смазки клинит
    else if (env.frost) { ctx.fillStyle = '#a8dcff'; ctx.font = `800 17px ${FONT}`; ctx.fillText('FROST', 362, 54); }
    // тревога пояса — вместо названия места: чем выше, тем краснее
    ctx.fillStyle = d.alarm ? ['', '#ffd24a', '#ff9a4a', '#ff5046'][d.alarm] : 'rgba(200,210,225,0.9)';
    ctx.font = `${d.alarm ? 800 : 700} 24px ${FONT}`;
    // справа — часы; в ядовитом воздухе вместо них — сколько осталось фильтру
    const right = env.air || `${d.night ? '☾' : '☀'} ${d.clock}`, rw = ctx.measureText(right).width;
    ctx.fillText(d.alarm ? `${'▲'.repeat(d.alarm)} ${ALARM_NAMES[d.alarm]} · ${d.place}` : d.place, 22, 76, W - 58 - rw);
    ctx.textAlign = 'right';
    ctx.fillStyle = env.air ? (env.bad ? '#ff5046' : env.air.startsWith('HEAT') ? '#ffb070' : '#d8f060') : d.night ? '#9db4ff' : '#ffe14d';
    ctx.font = `800 24px ${FONT}`;
    ctx.fillText(right, W - 22, 76);
    tex.needsUpdate = true;
  }

  // build — проект, разборщик, рамка выделения или макет в руке вместо предмета с пояса (см. Game.build),
  // left — на сколько ещё хватит деталей, icon — что нарисовать в ячейке.
  hotbar(player, build = null, left = 0, icon = null) {
    const one = (k) => {
      if (!k) return '-';
      const q = player.byKey(k);
      if (!q) return `${k}:${player.count(k)}`;
      return `${k}:${q.g}:${Math.round((q.d / q.c) * 20)}:${q.parts ? `${(q.mag?.n || 0) + (q.ch ? 1 : 0)}/${PARTS.filter((s) => !q.parts[s]).length}` : ''}`;
    };
    const over = build ? null : player.over && player.handKey() === player.over ? player.over : null;      // вещь из быстрого меню, взятая мимо пояса
    const key = player.hotbar.map(one).join('|') + player.sel + (player.equip.off || '') + (build ? `#${build}${left}` : '') + (over ? `>${one(over)}` : '');
    if (key === this.bKey) return;
    this.bKey = key;
    const { ctx, canvas, tex } = this.belt, W = canvas.width, Hh = canvas.height;
    ctx.clearRect(0, 0, W, Hh);
    const S = 92, gap = 6, x0 = (W - HOTBAR * S - (HOTBAR - 1) * gap) / 2;
    for (let i = 0; i < HOTBAR; i++) {
      const x = x0 + i * (S + gap), y = (Hh - S) / 2, k = player.hotbar[i], sel = i === player.sel;
      if (sel && build) {
        // в выбранной ячейке — то, что сейчас строят или чем разбирают
        const bad = build === 'dismantle', tool = bad || build === 'select', out = tool || left > 0 ? (bad ? '#ff6a5a' : '#35c8f5') : '#ff9a7a';
        rr(ctx, x, y, S, S, 14);
        ctx.fillStyle = bad ? 'rgba(90,30,26,0.94)' : 'rgba(20,60,84,0.94)';
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = out;
        ctx.stroke();
        drawIcon(ctx, icon || (bad ? DISMANTLE : ITEMS[build]), x + 12, y + 8, S - 24);
        ctx.font = `800 26px ${FONT}`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'alphabetic';
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        if (!tool) { ctx.strokeText(`×${left}`, x + S - 8, y + S - 8); ctx.fillStyle = left ? '#ffffff' : '#ff9a7a'; ctx.fillText(`×${left}`, x + S - 8, y + S - 8); }
        continue;
      }
      const mine = sel && over, kk = mine ? over : k, it = player.itemOf(kk), q = player.byKey(kk);
      rr(ctx, x, y, S, S, 14);
      ctx.fillStyle = mine ? 'rgba(84,70,20,0.94)' : sel ? 'rgba(60,90,70,0.92)' : 'rgba(8,10,16,0.74)';
      ctx.fill();
      ctx.lineWidth = sel ? 5 : q ? 3 : 2;
      ctx.strokeStyle = mine ? '#ffd24a' : sel ? '#7dffb0' : q ? GRADES[q.g].color : 'rgba(160,190,210,0.4)';
      ctx.stroke();
      if (!it) continue;
      drawIcon(ctx, it, x + 12, y + 8, S - 24);
      if (q) drawWear(ctx, q, x + 8, y + S - 13, S - 16, 7);
      if (q?.parts && PARTS.some((s) => !q.parts[s])) {
        // оружие без какой-то детали
        ctx.font = `800 20px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = '#ff8a7a';
        ctx.fillText('PARTS?', x + 8, y + 6);
      }
      const n = q ? (q.parts ? (q.mag?.n || 0) + (q.ch ? 1 : 0) : 0) : player.count(kk);
      if (n > 1 || q?.parts) {
        ctx.font = `800 26px ${FONT}`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'alphabetic';
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.strokeText(String(n), x + S - 8, y + S - (q ? 18 : 8));
        ctx.fillStyle = '#ffffff';
        ctx.fillText(String(n), x + S - 8, y + S - (q ? 18 : 8));
      }
    }
    tex.needsUpdate = true;
  }
}

// Насколько вещь цела, 0..1: у оружия — по самой изношенной детали.
export function health(q) {
  if (q.parts) return Math.min(...Object.values(q.parts).filter(Boolean).map((o) => o.d / o.c));
  return q.c > 1 ? q.d / q.c : 1;
}

// Полоска прочности под значком вещи.
export function drawWear(ctx, q, x, y, w, h) {
  if (!q.parts && q.c <= 1) return;
  const f = Math.max(0, Math.min(1, health(q)));
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = f > 0.5 ? '#3ddc84' : f > 0.2 ? '#ffd24a' : '#ff5046';
  ctx.fillRect(x, y, Math.max(f > 0 ? 3 : 0, w * f), h);
}
