import * as THREE from 'three';
import { panel, rr, FONT } from '../../engine/js/ui3d.js';
import { TIERS, ORES, BLOCKS, rockAt } from './blocks.js';
import { ORE_PATTERNS, oreMask } from './orepat.js';
import { ITEMS, RECIPES, STATIONS, CATEGORIES, SLOTS } from './items.js';
import { HOTBAR, MAX_HP, CHEST_SLOTS } from './player.js';
import { drawIcon } from './icons.js';
import { guidePages, oreInfo, makeInfo, sourceOf, an } from './guide.js';

// Меню игрока — один большой холст в мире: вкладки крафта, сумки и справочника, а у сундука — ещё и его вкладка. В шлеме по нему водят лучом
// контроллера, на экране — курсором, который двигает мышь. Холст перерисовывается только по событию
// (щелчок, изменение сумки); подсветка кнопки под лучом — отдельная плоскость поверх.
//
// draw() заодно собирает zones — прямоугольники, по которым можно щёлкнуть: { x, y, w, h, id }.

const W = 1600, Hh = 1000, PW = 1.44, PH = 0.9;
const TILE = 122, GAP = 8;
const SLOT_NAMES = { head: 'Head', chest: 'Body', legs: 'Legs', feet: 'Feet', off: 'Off hand' };

function describe(it) {
  const out = [];
  if (it.tool) out.push(`${it.tool === 'pick' ? 'Pickaxe' : 'Axe'} level ${it.tier + 1} · works ×${it.speed.toFixed(1)}`);
  if (it.dmg && it.kind !== 'arrow') out.push(`Damage ${it.dmg}`);
  if (it.kind === 'arrow') out.push(`Arrow damage ${it.dmg}`);
  if (it.kind === 'shield') out.push(`Blocks ${Math.round(it.block * 100)}% of a hit`);
  if (it.armor) out.push(`Damage taken −${Math.round((1 - 1.17 ** -it.armor) * 100)}%`);
  if (it.kind === 'bow') out.push(`Arrow damage ×${it.mult.toFixed(1)}`);
  if (it.heal) out.push(`Restores ${it.heal} health`);
  if (it.kind === 'light') out.push('Hold it in the off hand or place it');
  if (it.kind === 'station') out.push('Place it, then craft next to it');
  if (it.kind === 'block') out.push('Building block');
  if (it.fuel) out.push(`Fuel: ${it.fuel}`);
  if (it.tool === 'pick') {
    const ores = ORES.filter((o) => o.need === it.tier).map((o) => o.name);
    const rocks = BLOCKS.filter((b) => b.ore < 0 && b.tool === 'pick' && b.need === it.tier && b.need > 0).map((b) => b.label);
    if (ores.length || rocks.length) out.push(`Can mine: ${[...rocks, ...ores].join(', ')}`);
  }
  return out;
}

export class Ui {
  constructor({ player, sfx, hooks }) {
    this.player = player;
    this.sfx = sfx;
    this.hooks = hooks;               // { eat(id), msg(text) }
    this.group = new THREE.Group();
    this.group.visible = false;
    this.p = panel(PW, PH, W, Hh, { onTop: true, mips: false });
    this.p.mesh.renderOrder = 940;
    this.group.add(this.p.mesh);
    const hl = (color, opacity) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
        color, transparent: true, opacity, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
      }));
      m.renderOrder = 941;
      m.visible = false;
      this.group.add(m);
      return m;
    };
    this.hl = hl(0x7dffb0, 0.22);
    this.cursor = hl(0xffffff, 0.95);
    this.cursor.geometry = new THREE.RingGeometry(0.006, 0.01, 20);
    this.cursor.renderOrder = 942;
    this.ray = new THREE.Raycaster();
    this.zones = [];
    this.over = null;
    this.tab = 'craft';
    this.cat = 'basic';
    this.page = 0;
    this.bagPage = 0;
    this.recipe = null;
    this.item = null;
    this.chapter = '';                // открытая страница справочника
    this.fresh = '';                // страница, которая только что появилась и ещё не прочитана
    this.near = new Map();
    this.note = '';
    this.chest = null;              // открытый сундук (состояние из Stations) или null
    this.back = 'craft';            // вкладка, на которую вернуться, когда сундук закроют
    this.amt = 'all';               // по сколько перекладывать в сундук и обратно: '1', '10', 'all'
    this.doom = '';                 // уничтожение, ждущее второго нажатия: 'one' или 'all'
    this.u = 0.5; this.v = 0.5;
    this.perf = '';                 // строка о темпе кадров (её пишет main.js): видна в углу меню
  }

  get visible() { return this.group.visible; }

  // chest — сундук, по которому щёлкнули: меню открывается на его вкладке.
  open(near, chest = null) {
    this.near = near;
    this.note = '';
    this.doom = '';
    this.chest = chest;
    if (chest) { if (this.tab !== 'chest') this.back = this.tab; this.tab = 'chest'; } else if (this.tab === 'chest') this.tab = this.back;
    this.group.visible = true;
    this.u = 0.5; this.v = 0.5;
    this.draw();
  }

  close() {
    this.group.visible = false;
    this.hl.visible = false;
    this.cursor.visible = false;
    this.over = null;
    this.doom = '';
    if (this.tab === 'chest') this.tab = this.back;
    this.chest = null;
  }

  setNear(near) {
    const a = [...this.near.keys()].join(), b = [...near.keys()].join();
    this.near = near;
    if (a !== b) this.draw();
  }

  // ---- указатель

  // Луч из мира: возвращает расстояние до панели или null.
  point(origin, dir) {
    this.ray.set(origin, dir);
    const hit = this.ray.intersectObject(this.p.mesh, false)[0];
    if (!hit) { this.hover(-1, -1); return null; }
    this.hover(hit.uv.x, 1 - hit.uv.y);
    return hit.distance;
  }

  // Курсор мыши (игра на экране): сдвиг в долях панели.
  nudge(du, dv) {
    this.u = Math.min(1, Math.max(0, this.u + du));
    this.v = Math.min(1, Math.max(0, this.v + dv));
    this.cursor.visible = true;
    this.cursor.position.set((this.u - 0.5) * PW, (0.5 - this.v) * PH, 0.003);
    this.hover(this.u, this.v);
  }

  hover(u, v) {
    const x = u * W, y = v * Hh;
    let z = null;
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const q = this.zones[i];
      if (x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h) { z = q; break; }
    }
    if (z === this.over) return;
    this.over = z;
    this.hl.visible = !!z;
    if (z) {
      this.hl.position.set(((z.x + z.w / 2) / W - 0.5) * PW, (0.5 - (z.y + z.h / 2) / Hh) * PH, 0.002);
      this.hl.scale.set((z.w / W) * PW, (z.h / Hh) * PH, 1);
    }
  }

  click() {
    const z = this.over;
    if (!z) return null;
    const [kind, arg] = z.id.split(':'), p = this.player;
    let ok = true;
    // уничтожение срабатывает со второго нажатия подряд; любой другой щелчок его отменяет
    const doom = this.doom;
    this.doom = '';
    if (kind === 'tab') { this.tab = arg; this.note = ''; if (arg === 'guide' && this.fresh) { this.chapter = this.fresh; this.fresh = ''; } }
    else if (kind === 'guide') this.chapter = arg;
    else if (kind === 'cat') { this.cat = arg; this.page = 0; this.recipe = null; }
    else if (kind === 'page') this.page += Number(arg);
    else if (kind === 'bpage') this.bagPage += Number(arg);
    else if (kind === 'rec') { this.recipe = RECIPES[Number(arg)]; this.note = ''; }
    else if (kind === 'item') { this.item = arg; this.note = ''; }
    else if (kind === 'slot') { if (p.equip[arg]) this.item = p.equip[arg]; else ok = false; }
    else if (kind === 'belt') {
      const i = Number(arg), it = this.item && ITEMS[this.item];
      if (this.tab === 'bag' && it && p.count(this.item) && p.hotbar[i] !== this.item && this.holdable(it)) p.toHotbar(this.item, i);
      else p.select(i);
    } else if (kind === 'craft') ok = this.craft(arg);
    else if (kind === 'act') ok = this.act(arg);
    else if (kind === 'doom') { if (doom === arg) ok = this.destroy(arg); else { this.doom = arg; this.note = ''; } }
    else if (kind === 'amt') this.amt = arg;
    else if (kind === 'put' || kind === 'take' || kind === 'takeall') ok = this.move(kind, arg);
    else if (kind === 'close') { this.sfx.click(); this.hooks.close(); return z.id; }
    if (ok) this.sfx.click(); else this.sfx.deny();
    const id = z.id;
    this.over = null;
    this.draw();
    this.hover(this.u, this.v);
    return id;
  }

  holdable(it) { return ['tool', 'weapon', 'bow', 'block', 'light', 'station', 'food'].includes(it.kind); }

  craft(arg) {
    const r = this.recipe, p = this.player;
    if (!r) return false;
    const miss = p.missing(r, this.near);
    if (miss) { this.note = miss; return false; }
    const want = arg === 'max' ? 999 : Number(arg);
    let n = 0;
    while (n < want && p.craft(r, this.near)) n++;
    if (!n) return false;
    this.note = r.fuel ? `${n} × ${ITEMS[r.out].name} — smelting…` : `Made ${n * r.n} × ${ITEMS[r.out].name}`;
    this.sfx.craft();
    return true;
  }

  act(arg) {
    const p = this.player, id = this.item;
    if (!id || !p.count(id)) return false;
    if (arg === 'equip') { p.toggleEquip(id); this.sfx.equip(); return true; }
    if (arg === 'belt') { p.toHotbar(id); return true; }
    if (arg === 'eat') return this.hooks.eat(id);
    return false;
  }

  // Навсегда убирает из сумки выбранный предмет: одну штуку или все.
  destroy(arg) {
    const p = this.player, id = this.item;
    if (!id || !p.count(id)) return false;
    const n = arg === 'one' ? 1 : p.count(id);
    p.remove(id, n);
    this.note = `Destroyed ${n} × ${ITEMS[id].name}`;
    return true;
  }

  // Сундук: put — из сумки в сундук, take — обратно, takeall — забрать всё.
  move(kind, id) {
    const p = this.player, c = this.chest;
    if (!c) return false;
    this.note = '';
    if (kind === 'takeall') {
      if (!c.items.length) return false;
      for (const [i, n] of [...c.items]) p.unstow(c, i, n);
      return true;
    }
    const n = this.amt === 'all' ? Infinity : Number(this.amt);
    if (kind === 'take') return p.unstow(c, id, n) > 0;
    if (p.stow(c, id, n) > 0) return true;
    this.note = 'The chest is full';
    return false;
  }

  // Сумка по порядку: сначала то, что берут в руки и надевают, потом материалы; внутри — по уровню.
  bagList() {
    const order = ['tool', 'weapon', 'bow', 'shield', 'armor', 'arrow', 'light', 'food', 'station', 'block', 'mat'];
    return [...this.player.inv.keys()].sort((a, b) => {
      const A = ITEMS[a], Bq = ITEMS[b];
      return order.indexOf(A.kind) - order.indexOf(Bq.kind) || Bq.tier - A.tier || (a < b ? -1 : 1);
    });
  }

  // ---- рисование

  zone(x, y, w, h, id) { this.zones.push({ x, y, w, h, id }); }

  button(x, y, w, h, id, label, o = {}) {
    const { ctx } = this.p;
    rr(ctx, x, y, w, h, o.r ?? 14);
    ctx.fillStyle = o.bad ? '#c8372d' : o.on ? '#35c8f5' : o.go ? '#19c97a' : o.off ? 'rgba(40,46,60,0.7)' : 'rgba(24,34,56,0.92)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = o.bad ? '#ffd0c8' : o.on ? '#ffffff' : o.go ? '#d6ffe9' : o.warn ? 'rgba(255,138,122,0.75)' : 'rgba(120,200,255,0.5)';
    ctx.stroke();
    ctx.fillStyle = o.bad ? '#ffffff' : o.on || o.go ? '#04131f' : o.off ? 'rgba(255,255,255,0.35)' : o.warn ? '#ffb3a6' : '#ffffff';
    ctx.font = `800 ${o.size || 30}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 2, w - 16);
    if (!o.off) this.zone(x, y, w, h, id);
  }

  tile(x, y, s, it, o = {}) {
    const { ctx } = this.p;
    rr(ctx, x, y, s, s, 14);
    ctx.fillStyle = o.sel ? 'rgba(60,110,90,0.95)' : 'rgba(18,24,40,0.9)';
    ctx.fill();
    ctx.lineWidth = o.sel ? 4 : 2;
    ctx.strokeStyle = o.sel ? '#7dffb0' : o.mark ? '#ffd24a' : 'rgba(120,200,255,0.3)';
    ctx.stroke();
    if (!it) return;
    ctx.globalAlpha = o.dim ? 0.32 : 1;
    drawIcon(ctx, it, x + s * 0.14, y + s * 0.1, s * 0.72);
    ctx.globalAlpha = 1;
    if (o.count !== undefined && o.count !== 1) {
      ctx.font = `800 ${Math.round(s * 0.23)}px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(String(o.count), x + s - 8, y + s - 9);
      ctx.fillStyle = o.dim ? 'rgba(255,255,255,0.5)' : '#ffffff';
      ctx.fillText(String(o.count), x + s - 8, y + s - 9);
    }
    if (o.tag) {
      ctx.font = `800 ${Math.round(s * 0.17)}px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = o.tagColor || '#ffd24a';
      ctx.fillText(o.tag, x + 8, y + 7);
    }
  }

  text(str, x, y, size, color = '#ffffff', align = 'left', max = 520, weight = 700) {
    const { ctx } = this.p;
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y, max);
  }

  // Строка длиннее ширины переносится по словам; возвращает y следующей строки.
  wrap(str, x, y, size, color, max, lh = size * 1.25) {
    const { ctx } = this.p;
    ctx.font = `600 ${size}px ${FONT}`;
    let line = '';
    for (const word of str.split(' ')) {
      const t = line ? `${line} ${word}` : word;
      if (ctx.measureText(t).width > max && line) { this.text(line, x, y, size, color, 'left', max, 600); y += lh; line = word; } else line = t;
    }
    if (line) { this.text(line, x, y, size, color, 'left', max, 600); y += lh; }
    return y;
  }

  draw() {
    if (!this.group.visible) return;
    const { ctx, tex } = this.p, p = this.player;
    this.zones.length = 0;
    ctx.clearRect(0, 0, W, Hh);
    rr(ctx, 4, 4, W - 8, Hh - 8, 30);
    ctx.fillStyle = 'rgba(8,12,24,0.93)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(120,200,255,0.55)';
    ctx.stroke();

    this.button(24, 20, 220, 64, 'tab:craft', 'CRAFT', { on: this.tab === 'craft' });
    this.button(256, 20, 220, 64, 'tab:bag', 'BAG', { on: this.tab === 'bag' });
    this.button(488, 20, 220, 64, 'tab:guide', this.fresh ? 'GUIDE •' : 'GUIDE', { on: this.tab === 'guide' });
    this.button(W - 96, 20, 72, 64, 'close', '✕', { size: 34 });
    if (this.chest) this.button(720, 20, 220, 64, 'tab:chest', 'CHEST', { on: this.tab === 'chest' });
    const near = [...this.near.keys()].map((k) => STATIONS[k].name), nx = this.chest ? 964 : 732;
    this.text(near.length ? `Nearby: ${near.join(', ')}` : 'No workbench nearby — only hand recipes', nx, 62, 26, near.length ? '#9ff0c0' : 'rgba(200,215,235,0.7)', 'left', W - 120 - nx, 600);

    if (this.tab === 'chest' && this.chest) this.drawChest();
    else if (this.tab === 'craft') this.drawCraft(); else if (this.tab === 'guide') this.drawGuide(); else this.drawBag();

    // пояс — внизу на обеих вкладках
    const S = 96, x0 = 24, y0 = Hh - S - 22;
    this.text('BELT', x0, y0 - 10, 22, 'rgba(160,190,215,0.8)', 'left', 200, 800);
    for (let i = 0; i < HOTBAR; i++) {
      const id = p.hotbar[i], x = x0 + i * (S + GAP);
      this.tile(x, y0, S, id ? ITEMS[id] : null, { sel: i === p.sel, count: id ? p.count(id) : undefined });
      this.zone(x, y0, S, S, `belt:${i}`);
    }
    if (this.note) this.text(this.note, 1060, Hh - 40, 28, '#ffe14d', 'left', 520, 700);
    else if (this.perf) this.text(this.perf, W - 24, Hh - 28, 20, 'rgba(160,190,215,0.6)', 'right', 520, 600);
    tex.needsUpdate = true;
    p.changed = false;
  }

  drawCraft() {
    const p = this.player;
    CATEGORIES.forEach((c, i) => this.button(24, 110 + i * 78, 200, 66, `cat:${c.id}`, c.name, { on: this.cat === c.id, size: 28 }));
    const list = RECIPES.filter((r) => r.cat === this.cat && p.knows(r));
    const cols = 6, rows = 5, per = cols * rows, pages = Math.max(1, Math.ceil(list.length / per));
    this.page = Math.min(pages - 1, Math.max(0, this.page));
    const gx = 244, gy = 110;
    if (!list.length) this.text('Nothing here yet — find new materials', gx + 20, gy + 60, 30, 'rgba(200,215,235,0.7)', 'left', 760, 600);
    list.slice(this.page * per, (this.page + 1) * per).forEach((r, i) => {
      const x = gx + (i % cols) * (TILE + GAP), y = gy + Math.floor(i / cols) * (TILE + GAP);
      const miss = p.missing(r, this.near), st = r.at && !this.near.has(r.at);
      this.tile(x, y, TILE, ITEMS[r.out], { sel: this.recipe === r, dim: !!miss, count: r.n, tag: st ? (STATIONS[r.at].tag || STATIONS[r.at].name) : '', tagColor: '#ff9a7a' });
      this.zone(x, y, TILE, TILE, `rec:${r.id}`);
    });
    if (pages > 1) {
      const y = gy + rows * (TILE + GAP) + 4;
      this.button(gx, y, 110, 54, 'page:-1', '◀', { off: this.page === 0 });
      this.text(`${this.page + 1} / ${pages}`, gx + 200, y + 38, 28, '#ffffff', 'center', 160);
      this.button(gx + 290, y, 110, 54, 'page:1', '▶', { off: this.page >= pages - 1 });
    }

    // справа — выбранный рецепт
    const r = this.recipe, dx = 1060;
    if (!r) { this.text('Pick a recipe', dx, 170, 32, 'rgba(200,215,235,0.7)'); return; }
    const it = ITEMS[r.out];
    this.tile(dx, 110, 150, it, { count: r.n });
    let y = this.wrap(it.name, dx + 170, 150, 36, '#ffffff', 350, 42);
    for (const line of describe(it)) y = this.wrap(line, dx + 170, y + 2, 24, '#9fd8ff', 350);
    y = Math.max(y, 290);
    if (r.at) {
      const ok = this.near.has(r.at);
      this.text(`${ok ? '✓' : '✗'} ${STATIONS[r.at].name}`, dx, y + 6, 28, ok ? '#9ff0c0' : '#ff8a7a', 'left', 520, 800);
      y += 42;
    }
    for (const [id, n] of r.ins) {
      const have = p.count(id), ok = have >= n;
      drawIcon(this.p.ctx, ITEMS[id], dx, y - 22, 44);
      this.text(ITEMS[id].name, dx + 56, y + 10, 28, ok ? '#ffffff' : '#ff8a7a', 'left', 320);
      this.text(`${have} / ${n}`, dx + 520, y + 10, 28, ok ? '#9ff0c0' : '#ff8a7a', 'right', 150, 800);
      y += 52;
    }
    if (r.fuel) {
      const st = this.near.get(r.at), fuel = (st ? st.fuel : 0) + p.fuelOnHand();
      this.text(`Fuel ${r.fuel} per batch`, dx + 56, y + 10, 26, fuel >= r.fuel ? '#ffd24a' : '#ff8a7a', 'left', 320);
      this.text(`${fuel}`, dx + 520, y + 10, 28, fuel >= r.fuel ? '#9ff0c0' : '#ff8a7a', 'right', 150, 800);
      y += 52;
      if (st && (st.queue.length || st.out.length)) { this.text(`In the ${STATIONS[r.at].name.toLowerCase()}: ${st.queue.length} to go`, dx, y + 10, 26, '#ffd24a'); y += 44; }
    }
    // чего не хватает — где это взять: сначала станок, потом первое из недостающего
    if (r.at && !this.near.has(r.at)) {
      const st = STATIONS[r.at].name;
      const how = p.count(r.at) ? 'place it and stay next to it' : p.known.has(r.at) ? 'stand next to the one you placed' : sourceOf(r.at);
      y = this.wrap(`${st}: ${how}`, dx, y + 14, 23, '#ffd9a0', 520, 29) - 10;
    }
    const lack = r.ins.find(([id, k]) => p.count(id) < k);
    if (lack) {
      const src = sourceOf(lack[0]);
      if (src) y = this.wrap(`${ITEMS[lack[0]].name}: ${src}`, dx, y + 14, 23, '#ffd9a0', 520, 29) - 10;
    }
    const can = !p.missing(r, this.near), n = p.times(r);
    const by = Math.min(Hh - 250, Math.max(y + 16, 640));
    this.button(dx, by, 250, 74, 'craft:1', r.fuel ? 'SMELT' : 'CRAFT', { go: can, off: !can, size: 34 });
    this.button(dx + 262, by, 120, 74, 'craft:5', '×5', { off: !can || n < 2 });
    this.button(dx + 394, by, 126, 74, 'craft:max', 'ALL', { off: !can || n < 2 });
  }

  // Справочник: слева открытые страницы (новые — ниже), справа текст выбранной.
  drawGuide() {
    const p = this.player, pages = guidePages(p.known);
    const cur = pages.find((g) => g.id === this.chapter) || pages[pages.length - 1];
    this.chapter = cur.id;
    pages.forEach((g, i) => this.button(24, 110 + i * 78, 330, 66, `guide:${g.id}`, g.title, { on: g === cur, size: 26 }));
    if (pages.length < 8) this.wrap('More pages appear as you get further.', 30, 110 + pages.length * 78 + 34, 22, 'rgba(160,190,215,0.7)', 320, 28);

    const x = 390, max = W - x - 40, ctx = this.p.ctx;
    this.text(cur.title, x, 146, 40, '#ffffff', 'left', max, 800);
    let y = 198;
    // лучшая кирка, что есть в сумке: по ней видно, какую руду уже можно брать
    let best = -1;
    for (const id of p.inv.keys()) if (ITEMS[id].tool === 'pick') best = Math.max(best, ITEMS[id].tier);
    for (const l of cur.lines) {
      if (l.text) y = this.wrap(l.text, x, y, 27, '#e8f0fa', max, 35) + 12;
      else if (l.note) y = this.wrap(l.note, x, y, 23, 'rgba(170,200,225,0.85)', max, 30) + 12;
      else if (l.ore) {
        const o = oreInfo(l.ore), can = best >= o.need;
        // образец грани — крупно: по рисунку руду и узнают
        this.oreFace(l.ore, x, y - 40, 64);
        this.text(o.name, x + 80, y + 2, 28, '#ffffff', 'left', 215, 800);
        this.text(`${o.from}–${o.to} m, most near ${o.best} m`, x + 300, y + 2, 27, '#ffd24a', 'left', 380, 700);
        this.text(can ? 'your pickaxe takes it' : `needs ${an(o.pickName)}`, x + 700, y + 2, 25, can ? '#9ff0c0' : '#ffb08a', 'left', max - 700, 600);
        y += 78;
      } else if (l.make) {
        const k = makeInfo(l.make);
        drawIcon(ctx, ITEMS[k.item], x, y - 30, 44);
        this.text(k.n > 1 ? `${k.name} ×${k.n}` : k.name, x + 58, y, 28, '#ffffff', 'left', 230, 800);
        this.text(k.at ? `at the ${k.at.toLowerCase()}` : 'by hand', x + 900, y, 24, 'rgba(200,215,235,0.8)', 'left', max - 900, 600);
        // длинный состав (дуговая кузня) переносится на вторую строку
        y = Math.max(y + 50, this.wrap(k.ins.map(([n, c]) => `${c} ${n.toLowerCase()}`).join(' + '), x + 300, y, 25, '#9fd8ff', 580, 30) + 20);
      }
    }
  }

  // Образец руды: как выглядит грань её блока в породе — тот же узор, что рисует мир.
  oreFace(id, x, y, s) {
    const { ctx } = this.p, o = ORES.find((q) => q.id === id), pat = ORE_PATTERNS.indexOf(o.pat);
    const rock = BLOCKS[rockAt(Math.round((o.y[0] + o.y[1]) / 2))].color;
    const css = (c) => `#${c.toString(16).padStart(6, '0')}`;
    ctx.fillStyle = css(Array.isArray(rock) ? rock[1] : rock);
    ctx.fillRect(x, y, s, s);
    ctx.fillStyle = css(o.color);
    const n = 32, k = s / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (oreMask(pat, (i + 0.5) / n, (j + 0.5) / n, 7)) ctx.fillRect(x + i * k, y + j * k, k + 0.5, k + 0.5);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeRect(x, y, s, s);
  }

  drawBag() {
    const p = this.player;
    // слева — что надето
    SLOTS.forEach((s, i) => {
      const id = p.equip[s], y = 110 + i * 112;
      this.tile(24, y, 104, id ? ITEMS[id] : null, { sel: id && id === this.item });
      this.zone(24, y, 104, 104, `slot:${s}`);
      this.text(SLOT_NAMES[s], 140, y + 36, 24, 'rgba(160,190,215,0.85)', 'left', 140, 800);
      this.text(id ? ITEMS[id].name : '—', 140, y + 70, 24, '#ffffff', 'left', 150, 600);
    });
    this.text(`Health ${Math.ceil(p.hp)} / ${MAX_HP}`, 24, 700, 26, '#9ff0c0', 'left', 260);
    this.text(`Armor: −${Math.round((1 - p.damageMul()) * 100)}% damage`, 24, 736, 26, '#cfe2ff', 'left', 280);
    const held = p.held();
    if (held?.dmg) this.text(`In hand: ${held.dmg} damage`, 24, 772, 26, '#ffd24a', 'left', 280);

    const list = this.bagList();
    const cols = 6, rows = 5, per = cols * rows, pages = Math.max(1, Math.ceil(list.length / per));
    this.bagPage = Math.min(pages - 1, Math.max(0, this.bagPage));
    const gx = 300, gy = 110, T = 116;
    if (!list.length) this.text('The bag is empty', gx + 20, gy + 60, 30, 'rgba(200,215,235,0.7)');
    list.slice(this.bagPage * per, (this.bagPage + 1) * per).forEach((id, i) => {
      const x = gx + (i % cols) * (T + GAP), y = gy + Math.floor(i / cols) * (T + GAP);
      const worn = SLOTS.some((s) => p.equip[s] === id);
      this.tile(x, y, T, ITEMS[id], { sel: this.item === id, count: p.count(id), mark: worn, tag: worn ? 'ON' : '' });
      this.zone(x, y, T, T, `item:${id}`);
    });
    if (pages > 1) {
      const y = gy + rows * (T + GAP) + 4;
      this.button(gx, y, 110, 54, 'bpage:-1', '◀', { off: this.bagPage === 0 });
      this.text(`${this.bagPage + 1} / ${pages}`, gx + 200, y + 38, 28, '#ffffff', 'center', 160);
      this.button(gx + 290, y, 110, 54, 'bpage:1', '▶', { off: this.bagPage >= pages - 1 });
    }

    const dx = 1060, id = this.item;
    if (!id || !p.count(id)) { this.text('Pick an item', dx, 170, 32, 'rgba(200,215,235,0.7)'); return; }
    const it = ITEMS[id];
    this.tile(dx, 110, 150, it, { count: p.count(id) });
    let y = this.wrap(it.name, dx + 170, 150, 36, '#ffffff', 350, 42);
    if (it.tier >= 0 && it.kind !== 'mat') y = this.wrap(`Tier ${it.tier + 1} of ${TIERS.length}`, dx + 170, y + 2, 24, 'rgba(200,215,235,0.8)', 350);
    y = Math.max(y + 20, 300);
    for (const line of describe(it)) y = this.wrap(line, dx, y, 28, '#9fd8ff', 520, 38);
    y = Math.max(y + 20, 470);
    const slot = it.slot || (it.kind === 'light' ? 'off' : null);
    if (slot) {
      const on = p.equip[slot] === id;
      this.button(dx, y, 520, 74, 'act:equip', on ? 'TAKE OFF' : slot === 'off' ? 'TO OFF HAND' : 'PUT ON', { go: !on, size: 32 });
      y += 88;
    }
    if (this.holdable(it)) {
      const on = p.hotbar.includes(id);
      this.button(dx, y, 520, 74, 'act:belt', on ? 'MOVE TO SELECTED BELT SLOT' : 'ADD TO BELT', { size: 28 });
      y += 88;
    }
    if (it.heal) { this.button(dx, y, 520, 74, 'act:eat', 'EAT', { go: p.hp < MAX_HP, off: p.hp >= MAX_HP, size: 32 }); y += 88; }
    // уничтожить навсегда — внизу, отдельно от остального, и только со второго нажатия
    const by = Math.max(y + 16, 770), n = p.count(id), armed = this.doom;
    if (armed) this.text('Gone for good — press again to confirm', dx, by - 14, 24, '#ffb3a6', 'left', 520, 700);
    if (n > 1) {
      this.button(dx, by, 254, 66, 'doom:one', armed === 'one' ? 'SURE? DESTROY 1' : 'DESTROY 1', { bad: armed === 'one', warn: true, size: 26 });
      this.button(dx + 266, by, 254, 66, 'doom:all', armed === 'all' ? `SURE? ALL ${n}` : `DESTROY ALL ${n}`, { bad: armed === 'all', warn: true, size: 26 });
    } else this.button(dx, by, 520, 66, 'doom:all', armed === 'all' ? 'SURE? DESTROY IT' : 'DESTROY', { bad: armed === 'all', warn: true, size: 26 });
  }

  // Сундук: слева он, справа сумка; щелчок по предмету перекладывает его на другую сторону — по одному,
  // по десять или весь запас (кнопки посередине).
  drawChest() {
    const p = this.player, c = this.chest, T = 110, cols = 6, rows = 5, per = cols * rows, gy = 160;
    const lx = 24, rx = 852;
    this.text('CHEST', lx, 140, 26, '#ffd9a0', 'left', 200, 800);
    this.text(`${c.items.length} of ${CHEST_SLOTS} kinds`, lx + 110, 140, 24, 'rgba(160,190,215,0.85)', 'left', 300, 600);
    for (let i = 0; i < per; i++) {
      const x = lx + (i % cols) * (T + GAP), y = gy + Math.floor(i / cols) * (T + GAP), e = c.items[i];
      this.tile(x, y, T, e ? ITEMS[e[0]] : null, { count: e ? e[1] : undefined });
      if (e) this.zone(x, y, T, T, `take:${e[0]}`);
    }
    this.button(lx, gy + rows * (T + GAP) + 6, 220, 54, 'takeall', 'TAKE ALL', { off: !c.items.length, size: 26 });
    this.text('Click a thing to move it across', lx + 240, gy + rows * (T + GAP) + 42, 24, 'rgba(160,190,215,0.8)', 'left', 460, 600);

    this.text('MOVE', 792, 200, 22, 'rgba(160,190,215,0.85)', 'center', 96, 800);
    [['1', '1'], ['10', '10'], ['all', 'ALL']].forEach(([id, label], i) => this.button(744, 216 + i * 78, 96, 66, `amt:${id}`, label, { on: this.amt === id, size: 28 }));

    const list = this.bagList(), pages = Math.max(1, Math.ceil(list.length / per));
    this.bagPage = Math.min(pages - 1, Math.max(0, this.bagPage));
    this.text('BAG', rx, 140, 26, '#9fd8ff', 'left', 200, 800);
    list.slice(this.bagPage * per, (this.bagPage + 1) * per).forEach((id, i) => {
      const x = rx + (i % cols) * (T + GAP), y = gy + Math.floor(i / cols) * (T + GAP);
      const worn = SLOTS.some((s) => p.equip[s] === id);
      this.tile(x, y, T, ITEMS[id], { count: p.count(id), mark: worn, tag: worn ? 'ON' : '' });
      this.zone(x, y, T, T, `put:${id}`);
    });
    if (!list.length) this.text('The bag is empty', rx + 20, gy + 60, 30, 'rgba(200,215,235,0.7)');
    if (pages > 1) {
      const y = gy + rows * (T + GAP) + 6;
      this.button(rx, y, 110, 54, 'bpage:-1', '◀', { off: this.bagPage === 0 });
      this.text(`${this.bagPage + 1} / ${pages}`, rx + 200, y + 38, 28, '#ffffff', 'center', 160);
      this.button(rx + 290, y, 110, 54, 'bpage:1', '▶', { off: this.bagPage >= pages - 1 });
    }
  }
}
