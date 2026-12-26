import * as THREE from 'three';
import { panel, rr, FONT } from '../../engine/js/ui3d.js';
import { drawIcon } from './icons.js';
import { GRADES } from './quality.js';
import { QUICK_RING, QUICK_NAV } from './player.js';

// Быстрое меню: два колеса по восемь мест, в каждом месте — вещь из сумки (по виду: «железная кирка», а не одна определённая) или
// проект со вкладки BUILD ('build:belt', 'build:dismantle'). Что в каких местах лежит, игрок настраивает на
// вкладке QUICK меню (player.quick).
//
// Кнопка B главной руки (на экране — G):
//   коротко      — в руку берётся то, что выбирали в быстром меню последним; ещё раз — убирается обратно;
//   удерживать   — перед рукой появляется колесо. Выбирают наклоном контроллера (положение руки не важно,
//                  важен только поворот); отпустили — выбранное в руке. Вернули руку к середине — отмена.
//
//
// Колёс два. У первого крайнее правое место — стрелка на второе, у второго крайнее левое — стрелка назад
// (QUICK_NAV в player.js). Метка задержалась на стрелке на QUICK.dwell секунд — колесо сменилось; место под
// меткой при этом не выбрано, пока метка с него не уйдёт (иначе отпустили бы кнопку — и взяли не глядя). Какое
// колесо открыто, помнится до конца сеанса (this.page): колесо открывается тем, на котором остановились.
//
// На экране колесо висит посреди экрана, а выбирают движением мыши.
export const QUICK = {
  slots: 8,
  hold: 0.22,        // с — дольше этого кнопка считается удержанной
  dwell: 1,          // с — столько метка стоит на стрелке, чтобы колесо сменилось
  full: 0.3,         // рад — такой наклон доводит метку до края колеса
  dead: 0.36,        // доля радиуса: ближе к середине ничего не выбрано
  size: 0.3,         // м — колесо в шлеме
  dist: 0.42,        // м от руки
  low: 0.36,         // колесо не ниже этого тангенса под линией глаз (≈20°)
  deskPx: 130,       // точек хода мыши до края колеса
};

const PX = 640, C = PX / 2, RING = 212, TILE = 68;
const ANG = (Math.PI * 2) / QUICK.slots;
const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _f = new THREE.Vector3();

// Место i на колесе: первое — вверху, дальше по часовой стрелке. В точках холста.
export const slotAt = (i, r = RING) => [C + Math.sin(i * ANG) * r, C - Math.cos(i * ANG) * r];

// Какое место под меткой (x вправо, y вверх, в долях радиуса) или -1.
export function slotUnder(x, y) {
  if (Math.hypot(x, y) < QUICK.dead) return -1;
  return ((Math.round(Math.atan2(x, y) / ANG) % QUICK.slots) + QUICK.slots) % QUICK.slots;
}

export class Quick {
  constructor(game, scene, camera) {
    this.game = game; this.camera = camera;
    this.p = panel(QUICK.size, QUICK.size, PX, PX, { onTop: true, mips: false });
    this.p.mesh.visible = false;
    this.p.mesh.frustumCulled = false;
    scene.add(this.p.mesh);
    // метка — куда сейчас наклонена рука
    this.dot = new THREE.Mesh(new THREE.CircleGeometry(0.009, 20), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.dot.renderOrder = 901;
    this.p.mesh.add(this.dot);
    // заливка стрелки: растёт, пока метка на ней стоит (отдельной сеткой — холст колеса ради неё не перерисовывается)
    this.fill = new THREE.Mesh(new THREE.CircleGeometry((QUICK.size / PX) * TILE, 28), new THREE.MeshBasicMaterial({ color: 0x35c8f5, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.fill.renderOrder = 901;
    this.fill.visible = false;
    this.dot.renderOrder = 902;
    this.p.mesh.add(this.fill);
    this.open = false;
    this.page = 0;           // какое колесо открыто: 0 или 1 (помнится до конца сеанса)
    this.dwell = 0;          // сколько метка стоит на стрелке
    this.block = -1;         // место под меткой сразу после смены колеса: не выбирается, пока метка не уйдёт
    this.t = 0;              // сколько держат кнопку
    this.was = false;
    this.hover = -1;
    this.x = 0; this.y = 0;  // метка, в долях радиуса
    this.d0 = new THREE.Vector3(); this.right = new THREE.Vector3(); this.up = new THREE.Vector3(); this.off = new THREE.Vector3();
    this.key = '';
  }

  // Каждый кадр. ctl.quick — кнопка нажата; ctl.qdx, ctl.qdy — ход мыши, пока колесо открыто (экран).
  update(dt, ctl) {
    const g = this.game;
    if (g.state !== 'play' || g.ui.visible) { if (this.open) this.close(false); this.t = 0; this.was = false; ctl.qdx = ctl.qdy = 0; return; }
    const down = !!ctl.quick;
    if (down) {
      this.t += dt;
      if (!this.open && this.t >= QUICK.hold) this.show(ctl);
      if (this.open) this.track(ctl, dt);
    } else if (this.was) {
      if (this.open) this.close(true); else g.tapQuick();
      this.t = 0;
    }
    this.was = down;
    ctl.qdx = ctl.qdy = 0;
  }

  show(ctl) {
    const m = this.p.mesh;
    this.open = true;
    this.hover = -1;
    this.dwell = 0; this.block = -1; this.fill.visible = false;
    this.x = this.y = 0;
    this.vr = ctl.vr && ctl.main.on;
    if (this.vr) {
      // колесо встаёт перед рукой лицом к голове; оси выбора — «вправо» и «вверх» для того, кто на него смотрит
      m.position.copy(ctl.main.pos).addScaledVector(ctl.main.dir, QUICK.dist);
      // рука обычно смотрит вниз: колесо поднимается так, чтобы его было видно, не опуская головы
      const flat = Math.hypot(m.position.x - ctl.head.x, m.position.z - ctl.head.z);
      m.position.y = Math.max(m.position.y, ctl.head.y - Math.max(0.25, flat) * QUICK.low);
      this.off.copy(m.position).sub(ctl.main.pos);
      m.scale.setScalar(1);
      m.lookAt(ctl.head);
      _f.copy(m.position).sub(ctl.head).normalize();
      this.right.crossVectors(_f, UP);
      if (this.right.lengthSq() < 1e-4) this.right.set(1, 0, 0); else this.right.normalize();
      this.up.crossVectors(this.right, _f).normalize();
      this.d0.copy(ctl.main.dir);
    } else this.place();
    m.visible = true;
    this.key = '';
    this.draw();
    this.dot.position.set(0, 0, 0.002);
    g_pulse(this.game, 0.5, 30);
  }

  // На экране колесо держится перед камерой.
  place() {
    const m = this.p.mesh, cam = this.camera;
    cam.getWorldPosition(m.position);
    cam.getWorldQuaternion(m.quaternion);
    m.position.add(_v.set(0, 0, -0.62).applyQuaternion(m.quaternion));
    m.scale.setScalar(1.15);
  }

  track(ctl, dt = 0) {
    if (this.vr) {
      // колесо едет за рукой (игрок может идти), но не поворачивается вместе с ней
      this.p.mesh.position.copy(ctl.main.pos).add(this.off);
      _v.copy(ctl.main.dir).sub(this.d0);
      this.x = _v.dot(this.right) / QUICK.full;
      this.y = _v.dot(this.up) / QUICK.full;
    } else {
      this.place();
      this.x += (ctl.qdx || 0) / QUICK.deskPx;
      this.y -= (ctl.qdy || 0) / QUICK.deskPx;
    }
    const l = Math.hypot(this.x, this.y);
    if (l > 1) { this.x /= l; this.y /= l; }
    const R = (QUICK.size / 2) * (RING / C);
    this.dot.position.set(this.x * R, this.y * R, 0.002);
    let h = slotUnder(this.x, this.y);
    const was = this.hover;
    if (this.block >= 0) { if (h === this.block) h = -1; else this.block = -1; }
    // стрелка на соседнее колесо: метка стоит на ней — заливка растёт, дошла — колесо сменилось
    const nav = QUICK_NAV[this.page];
    if (h === nav) {
      this.dwell += dt;
      if (this.dwell >= QUICK.dwell) {
        this.page = 1 - this.page;
        this.block = h; h = -1; this.dwell = 0;
        g_pulse(this.game, 0.7, 45);
        this.game.sfx.swap();
      }
    } else this.dwell = 0;
    this.fill.visible = h === nav && h >= 0;
    if (this.fill.visible) {
      const [sx, sy] = slotAt(nav), k = QUICK.size / PX;
      this.fill.position.set((sx - C) * k, (C - sy) * k, 0.0015);
      this.fill.scale.setScalar(Math.max(0.05, this.dwell / QUICK.dwell));
    }
    this.hover = h;
    this.draw();
    if (h !== was) {
      if (h >= 0) { g_pulse(this.game, h === nav || this.game.player.quick[this.page * QUICK_RING + h] ? 0.4 : 0.15, 14); this.game.sfx.swap(); }
    }
  }

  // select — взять то, на чём метка (false — просто убрать колесо).
  close(select) {
    this.open = false;
    this.p.mesh.visible = false;
    this.fill.visible = false;
    // стрелку «берут» только задержкой: отпустили на ней раньше — колесо просто закрылось
    const i = this.page * QUICK_RING + this.hover;
    if (select && this.hover >= 0 && this.hover !== QUICK_NAV[this.page] && this.game.player.quick[i]) this.game.takeQuick(i);
    this.hover = -1;
    this.dwell = 0; this.block = -1;
  }

  draw() {
    const g = this.game, p = g.player, base = this.page * QUICK_RING, nav = QUICK_NAV[this.page], last = p.qlast - base;
    const infos = p.quick.slice(base, base + QUICK_RING).map((e) => (e ? g.quickInfo(e) : null));
    const key = `${this.page}|${this.block}|${this.hover}|${p.qlast}|${infos.map((o) => (o ? `${o.id}:${o.n}:${o.lock ? 1 : 0}:${o.key || ''}` : '-')).join(',')}`;
    if (key === this.key) return;
    this.key = key;
    const { ctx, tex } = this.p;
    ctx.clearRect(0, 0, PX, PX);
    ctx.beginPath(); ctx.arc(C, C, C - 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(8,12,24,0.86)'; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(120,200,255,0.55)'; ctx.stroke();
    // сектор под меткой
    if (this.hover >= 0) {
      const a = this.hover * ANG - Math.PI / 2;
      ctx.beginPath(); ctx.moveTo(C, C); ctx.arc(C, C, C - 10, a - ANG / 2, a + ANG / 2); ctx.closePath();
      ctx.fillStyle = infos[this.hover] || this.hover === nav ? 'rgba(53,200,245,0.28)' : 'rgba(160,190,215,0.1)'; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(C, C, RING * QUICK.dead + 44, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(8,12,24,0.92)'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(120,200,255,0.3)'; ctx.stroke();
    for (let i = 0; i < QUICK.slots; i++) {
      const [x, y] = slotAt(i), o = infos[i], on = i === this.hover;
      rr(ctx, x - TILE, y - TILE, TILE * 2, TILE * 2, 22);
      if (i === nav) {
        // стрелка на соседнее колесо: смотрит наружу, под ней — номер того колеса
        const s = this.page ? -1 : 1;
        ctx.fillStyle = on ? 'rgba(30,90,110,0.96)' : 'rgba(30,40,64,0.95)'; ctx.fill();
        ctx.lineWidth = on ? 6 : 3; ctx.strokeStyle = on ? '#8fe8ff' : 'rgba(255,210,74,0.75)'; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x + s * 30, y - 12); ctx.lineTo(x - s * 16, y - 44); ctx.lineTo(x - s * 16, y + 20); ctx.closePath();
        ctx.fillStyle = '#ffd24a'; ctx.fill();
        ctx.font = `800 24px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#ffffff';
        ctx.fillText(`WHEEL ${2 - this.page}`, x, y + TILE - 12, TILE * 2 - 12);
        continue;
      }
      ctx.fillStyle = on && o ? 'rgba(30,90,110,0.96)' : 'rgba(18,24,40,0.92)'; ctx.fill();
      ctx.lineWidth = on ? 6 : i === last && o ? 4 : 2;
      ctx.strokeStyle = on && o ? '#8fe8ff' : i === last && o ? '#7dffb0' : 'rgba(120,200,255,0.3)'; ctx.stroke();
      if (!o) continue;
      ctx.globalAlpha = o.n ? 1 : 0.35;
      drawIcon(ctx, o.it, x - 50, y - 56, 100);
      ctx.globalAlpha = 1;
      // вещь с грейдом: полоска его цвета — два пистолета в двух местах видно, какой где
      if (o.q) { rr(ctx, x - 44, y + TILE - 20, 88, 9, 4); ctx.fillStyle = GRADES[o.q.g].color; ctx.fill(); }
      const s = o.lock ? 'PLAN' : o.tool ? '' : o.build ? `×${o.n}` : o.n > 1 ? String(o.n) : o.n ? '' : '0';
      if (s) {
        ctx.font = `800 30px ${FONT}`; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(s, x + TILE - 10, y + TILE - 10);
        ctx.fillStyle = o.n && !o.lock ? '#ffffff' : '#ff9a7a'; ctx.fillText(s, x + TILE - 10, y + TILE - 10);
      }
    }
    // середина: что под меткой
    const o = this.hover >= 0 ? infos[this.hover] : null, any = infos.some(Boolean);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lines = this.hover === nav ? [`Wheel ${2 - this.page}`, 'hold here a second']
      : this.block >= 0 && this.hover < 0 ? [`WHEEL ${this.page + 1}`, 'now choose a place']
      : o ? [o.name, o.lock ? 'needs a blueprint' : o.n ? (o.build ? (o.tool ? 'tool' : `parts for ${o.n}`) : o.q ? `${GRADES[o.q.g].name.toLowerCase()} · let go to take` : 'let go to take') : (o.build ? 'no parts' : 'none in the bag')]
      : this.hover >= 0 ? ['Empty', 'set it in the menu'] : any ? [`WHEEL ${this.page + 1}`, this.vr ? 'tilt the hand' : 'move the mouse'] : ['Empty', 'menu → QUICK tab'];
    ctx.font = `800 ${lines[0].length > 12 ? 26 : 34}px ${FONT}`; ctx.fillStyle = o && !o.n ? '#ff9a7a' : '#ffffff';
    ctx.fillText(lines[0], C, C - 16, 210);
    ctx.font = `700 22px ${FONT}`; ctx.fillStyle = o && (!o.n || o.lock) ? '#ff9a7a' : 'rgba(170,200,225,0.9)';
    ctx.fillText(lines[1], C, C + 20, 210);
    tex.needsUpdate = true;
  }
}

function g_pulse(game, k, ms) { game.hooks.pulse('main', k, ms); }
