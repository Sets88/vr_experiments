import * as THREE from 'three';
import { panel, rr, FONT } from '../../engine/js/ui3d.js';
import { B, BLOCKS, SOLID, H, BELTS, BELT_R } from './blocks.js';
import { drawTask, TASK_PX, TASK_COLOR } from './hud.js';

// Карта на руке. В шлеме она появляется над запястьем второй руки, когда руку подносят к лицу и смотрят на неё
// (как на часы), и всегда повёрнута к глазам; на экране — висит в правом верхнем углу.
//
// Карта — вид сверху, «вверх» на ней — туда, куда смотрит игрок. В середине — он сам. На ней: дом (место
// высадки, туда же возвращает смерть), свой завод (жёлтые точки машин и лент) и ящик с вещами после гибели.
// То, что за краем карты, показано стрелкой на ободе, а под картой — расстояния до дома и до завода.
// Граница пояса — пунктирная дуга цвета пояса, который за ней начинается; под картой — сколько до ближайшей
// границы и что за ней. Пояса — ровные круги вокруг места высадки (BELT_R), так что дуга точная.
//
// Рельеф считается понемногу каждый кадр и хранится в кольцевом буфере клеток CELL × CELL метров: верхний блок
// колонки и его высота. Сама картинка перерисовывается несколько раз в секунду и только пока карта видна.

const CELL = 2;                 // метров в клетке рельефа
const N = 128, MASK = N - 1;    // буфер клеток: N × N, по кругу
const WIN = 64;                 // вокруг игрока держится WIN × WIN клеток
const RANGE = 60;               // от середины карты до обода, м
const PX = 256, CX = 128, CY = 100, R = 96;     // холст, середина и радиус диска
const RAS = 128;                // растр рельефа, который растягивается на диск
const EVERY = 0.1;              // раз во столько секунд карта перерисовывается
const NONE = 0x7fffffff;
const HOME = '#ffffff', PLANT = '#ffd24a', CRATE = '#ff9a4d', RELAYC = '#ff4d5e', BOSSC = '#c77dff', BUNKERC = '#35c8f5';
const EVENTC = '#ffd24a';      // место редкого события
const TOWERC = '#ff9a2e';      // радиовышка с целой станцией
const WORKS_ON = '#ff7a3a', WORKS_OFF = '#7f9a8a', WORKS_HOT = '#ffe14d';      // завод машин: работает, остановлен, под угрозой
// Цвета поясов: ими рисуются границы на карте и столбы света на самой границе (см. game.js).
export const BELT_COLORS = [0x7ddc8a, 0xff8a3d, 0xb6e04a, 0x9fd8ff, 0xff4d4d, 0xc77dff];
const css = (h) => `#${h.toString(16).padStart(6, '0')}`;

// Цвет верхнего блока — в виде 0xAABBGGRR, как его ждёт ImageData на обычных (little-endian) машинах.
const TOP = BLOCKS.map((b) => {
  if (!b) return 0;
  const c = Array.isArray(b.color) ? b.color[0] : b.color;
  return 0xff000000 | ((c & 255) << 16) | (c & 0xff00) | ((c >> 16) & 255);
});
const UNKNOWN = 0xd0140f0c;
const ACID_TOP = 0xff30b08f;      // кислотная вода топей на карте — жёлто-зелёная

const _v = new THREE.Vector3(), _d = new THREE.Vector3();

export class Wrist {
  // hudRoot — табло на камере: карта на экране прячется вместе с ним.
  constructor(scene, camera, hudRoot) {
    this.camera = camera;
    this.p = panel(0.115, 0.115, PX, PX, { mips: false });
    this.p.mesh.material.opacity = 0;
    this.p.mesh.visible = false;
    this.p.mesh.renderOrder = 890;
    scene.add(this.p.mesh);
    // тот же холст — в углу экрана для игры без шлема
    this.desk = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshBasicMaterial({
      map: this.p.tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false, opacity: 0.95,
    }));
    this.desk.renderOrder = 900;
    this.desk.visible = false;
    hudRoot.add(this.desk);

    // текущее задание — плашкой над картой (в шлеме; на экране его рисует табло)
    this.task = panel(0.26, 0.122, TASK_PX[0], TASK_PX[1], { mips: false });
    this.task.mesh.position.set(0, 0.123, 0);
    this.task.mesh.renderOrder = 890;
    this.task.mesh.visible = false;
    this.p.mesh.add(this.task.mesh);
    this.taskKey = '';

    this.col = new Uint32Array(N * N);
    this.hgt = new Int16Array(N * N);
    this.kx = new Int32Array(N * N).fill(NONE);
    this.kz = new Int32Array(N * N).fill(NONE);
    this.scan = 0;
    this.ref = 0;
    this.ras = document.createElement('canvas');
    this.ras.width = this.ras.height = RAS;
    this.rctx = this.ras.getContext('2d');
    this.img = this.rctx.createImageData(RAS, RAS);
    this.pix = new Uint32Array(this.img.data.buffer);
    this.t = 0;
    this.show = 0;
  }

  // Сбросить рельеф (другой мир).
  clear() {
    this.kx.fill(NONE);
    this.kz.fill(NONE);
  }

  hide() {
    this.p.mesh.visible = this.desk.visible = false;
    this.show = 0;
  }

  // Верхний блок колонки клетки (cx, cz) — в буфер. false — мир там ещё не загружен.
  column(world, cx, cz) {
    const x = cx * CELL + 1, z = cz * CELL + 1, c = world.chunkAt(x >> 4, z >> 4);
    if (!c) return false;
    const blocks = c.blocks, at = (x & 15) + ((z & 15) << 4);
    let y = H - 1, id = 0;
    for (; y > 0; y--) {
      id = blocks[at + (y << 8)];
      if (id !== B.AIR && (SOLID[id] || id === B.WATER)) break;
    }
    const i = (cx & MASK) + (cz & MASK) * N;
    this.col[i] = id === B.WATER && this.gen && this.gen.marsh(x, z) > 0.3 ? ACID_TOP : TOP[id];
    this.hgt[i] = y;
    this.kx[i] = cx; this.kz[i] = cz;
    return true;
  }

  // Рельеф вокруг игрока: сначала клетки, которых ещё нет, потом понемногу обновляются уже известные
  // (мир меняется: копают, строят).
  survey(world, px, pz, budget) {
    const c0x = Math.floor(px / CELL) - WIN / 2, c0z = Math.floor(pz / CELL) - WIN / 2, all = WIN * WIN;
    let done = 0;
    for (let n = 0; n < 600 && done < budget; n++) {
      const k = this.scan = (this.scan + 1) % all, cx = c0x + (k % WIN), cz = c0z + Math.floor(k / WIN), i = (cx & MASK) + (cz & MASK) * N;
      if (this.kx[i] === cx && this.kz[i] === cz) continue;
      this.column(world, cx, cz);
      done++;
    }
    for (let n = 0; n < 5; n++) {
      const k = this.ref = (this.ref + 1) % all;
      this.column(world, c0x + (k % WIN), c0z + Math.floor(k / WIN));
    }
  }

  // g — игра, ctl — ввод кадра (где голова и руки, куда смотрит игрок).
  update(dt, g, ctl) {
    const mesh = this.p.mesh, vr = ctl.vr;
    if (g.state !== 'play' || !g.world) { this.hide(); return; }
    let want = 1;
    if (vr) {
      // рука поднята к лицу, и на неё смотрят; рука, занятая оружием, карту не показывает
      const off = ctl.off, busy = g.guns.gun && g.guns.fh.state !== 'none';
      _d.subVectors(off.pos, ctl.head);
      const dist = _d.length();
      this.camera.getWorldDirection(_v);
      want = off.on && !busy && dist < 0.52 && _d.dot(_v) / (dist || 1) > (this.show > 0.5 ? 0.68 : 0.8) ? 1 : 0;
      this.show += (want - this.show) * Math.min(1, dt * 9);
      mesh.visible = this.show > 0.03;
      this.desk.visible = false;
      if (mesh.visible) {
        mesh.material.opacity = this.show * 0.96;
        this.taskDraw(g.questInfo);
        mesh.position.set(off.pos.x, off.pos.y + 0.115, off.pos.z);
        this.camera.getWorldQuaternion(mesh.quaternion);
      }
    } else {
      mesh.visible = false;
      this.desk.visible = !g.ui.visible;
      // правый верхний угол, каким бы ни было окно
      const cam = this.camera, top = Math.tan((cam.fov * Math.PI) / 360), z = 1.05;
      this.desk.position.set(top * cam.aspect * z - 0.19, top * z - 0.19, -z);
      this.show = 0;
    }
    this.gen = g.gen;
    this.survey(g.world, g.body.x, g.body.z, want || !vr ? 48 : 10);
    this.t -= dt;
    if (this.t > 0 || !(mesh.visible || this.desk.visible)) return;
    this.t = EVERY;
    if (g.empT > 0) this.dead(g.empT); else this.draw(g, ctl.yaw);
  }

  // Плашка задания над картой: перерисовывается, только когда задание или его счётчик изменились.
  taskDraw(o) {
    const t = this.task;
    t.mesh.visible = !!o;
    if (!o) { this.taskKey = ''; return; }
    t.mesh.material.opacity = this.show * 0.96;
    const key = `${o.n}|${o.title}|${o.text}|${o.prog ? o.prog.join('/') : ''}`;
    if (key === this.taskKey) return;
    this.taskKey = key;
    // плашка прижата к карте низом: текст короче — она ниже
    const h = drawTask(t.ctx, o, true), img = t.ctx.getImageData(0, 0, TASK_PX[0], h);
    t.ctx.clearRect(0, 0, TASK_PX[0], TASK_PX[1]);
    t.ctx.putImageData(img, 0, TASK_PX[1] - h);
    t.tex.needsUpdate = true;
  }

  // После импульса карта молчит: помехи и сколько ещё ждать.
  dead(sec) {
    const { ctx, tex } = this.p;
    ctx.clearRect(0, 0, PX, PX);
    ctx.save();
    ctx.beginPath(); ctx.arc(CX, CY, R, 0, 6.283); ctx.clip();
    ctx.fillStyle = '#0a0d12'; ctx.fillRect(0, 0, PX, PX);
    for (let i = 0; i < 46; i++) {
      const v = 40 + Math.floor(Math.random() * 110);
      ctx.fillStyle = `rgb(${v},${v + 10},${v + 26})`;
      ctx.fillRect(Math.random() * PX, Math.random() * (CY + R), 8 + Math.random() * 60, 1 + Math.random() * 3);
    }
    ctx.restore();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#9fc8ff';
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.fillText('NO SIGNAL', CX, CY - 8);
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillText(`EMP · ${Math.ceil(sec)} s`, CX, CY + 22);
    tex.needsUpdate = true;
  }

  draw(g, yaw) {
    const { ctx, tex } = this.p, b = g.body, px = b.x, pz = b.z;
    // «вверх» на карте — вперёд по взгляду: (-sin, -cos); «вправо» — (cos, -sin)
    const sin = Math.sin(yaw), cos = Math.cos(yaw), fx = -sin, fz = -cos, rx = cos, rz = -sin;

    // рельеф: для каждой точки растра — клетка мира под ней
    const pix = this.pix, half = RAS / 2, m = RANGE / half, hy = Math.floor(b.y);
    for (let v = 0; v < RAS; v++) {
      const dv = (half - v - 0.5) * m;
      for (let u = 0; u < RAS; u++) {
        const du = (u + 0.5 - half) * m;
        if (du * du + dv * dv > (RANGE + m) * (RANGE + m)) { pix[v * RAS + u] = 0; continue; }
        const cx = Math.floor((px + rx * du + fx * dv) / CELL), cz = Math.floor((pz + rz * du + fz * dv) / CELL);
        const i = (cx & MASK) + (cz & MASK) * N;
        if (this.kx[i] !== cx || this.kz[i] !== cz) { pix[v * RAS + u] = UNKNOWN; continue; }
        // светлее — выше игрока, темнее — ниже; склон, обращённый к северо-западу, чуть светлее
        const j = ((cx - 1) & MASK) + ((cz - 1) & MASK) * N, h = this.hgt[i];
        let k = 0.9 + Math.max(-0.3, Math.min(0.3, (h - hy) * 0.02));
        if (this.kx[j] === cx - 1 && this.kz[j] === cz - 1) k += Math.max(-0.18, Math.min(0.18, (h - this.hgt[j]) * 0.07));
        const c = this.col[i];
        pix[v * RAS + u] = 0xff000000 | (Math.min(255, ((c >> 16) & 255) * k) << 16) | (Math.min(255, ((c >> 8) & 255) * k) << 8) | Math.min(255, (c & 255) * k);
      }
    }
    this.rctx.putImageData(this.img, 0, 0);

    ctx.clearRect(0, 0, PX, PX);
    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, CY, R, 0, 6.2832);
    ctx.clip();
    ctx.fillStyle = '#0c0f14';
    ctx.fillRect(0, 0, PX, PX);
    ctx.drawImage(this.ras, CX - R, CY - R, R * 2, R * 2);

    // точка мира → точка холста; за ободом — false
    const S = R / RANGE;
    const at = (wx, wz, o) => {
      const dx = wx - px, dz = wz - pz, u = dx * rx + dz * rz, v = dx * fx + dz * fz;
      o.d = Math.hypot(u, v);
      o.a = Math.atan2(u, v);              // угол от «вверх» по часовой
      o.x = CX + u * S; o.y = CY - v * S;
      return o.d < RANGE - 2;
    };
    const o = { x: 0, y: 0, d: 0, a: 0 };

    // границы поясов: круги вокруг места высадки
    const hd0 = Math.hypot(g.spawn.x - px, g.spawn.z - pz);
    at(g.spawn.x, g.spawn.z, o);
    const hx = o.x, hyy = o.y;
    ctx.setLineDash([9, 7]);
    for (let i = 1; i < BELT_R.length; i++) {
      if (Math.abs(hd0 - BELT_R[i]) > RANGE) continue;
      ctx.beginPath();
      ctx.arc(hx, hyy, BELT_R[i] * S, 0, 6.2832);
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(8,10,16,0.75)'; ctx.stroke();
      ctx.lineWidth = 3; ctx.strokeStyle = css(BELT_COLORS[i]); ctx.stroke();
    }
    ctx.setLineDash([]);

    // завод: ленты — мелко, машины — крупнее; заодно ближайшая машина — на случай, если завод за краем
    let plant = Infinity, pa = 0;
    ctx.fillStyle = PLANT;
    for (const e of g.factory.ents.values()) {
      const inside = at(e.x + 0.5, e.z + 0.5, o);
      if (o.d < plant) { plant = o.d; pa = o.a; }
      if (!inside) continue;
      const s = e.kind === 'belt' || e.kind === 'loader' || e.kind === 'splitter' || e.kind === 'lift' || e.kind === 'pylon' ? 3 : 6;
      ctx.fillRect(o.x - s / 2, o.y - s / 2, s, s);
    }
    // ящик с вещами
    let crate = Infinity, ca = 0;
    for (const c of g.stations.crates()) {
      const inside = at(c.x + 0.5, c.z + 0.5, o);
      if (o.d < crate) { crate = o.d; ca = o.a; }
      if (inside) this.mark(ctx, o.x, o.y, CRATE, 'crate');
    }
    // ретрансляторы: стоящие — красными треугольниками; ближайший из поясов не дальше следующего — цель
    let relay = Infinity, ra = 0;
    const rb = g.gen.beltAt(px, pz) + 1;
    for (const s of g.gen.relays()) {
      if (g.relays.has(`${s.belt}:${s.i}`)) continue;
      const inside = at(s.x + 0.5, s.z + 0.5, o);
      if (s.belt <= rb && o.d < relay) { relay = o.d; ra = o.a; }
      if (inside) this.mark(ctx, o.x, o.y, RELAYC, 'relay', 10);
    }
    // радиовышки с целой станцией: рыжие мачты
    for (const s of g.gen.towers()) {
      if (g.towers.has(s.key)) continue;
      if (at(s.x + 0.5, s.z + 0.5, o)) this.mark(ctx, o.x, o.y, TOWERC, 'tower', 10);
    }
    // бункеры, с терминала которых чертёж ещё не снят: голубые квадраты (только те, что попали на карту)
    for (const s of g.gen.bunkers()) {
      if (g.bunkers.has(`${s.belt}:${s.i}`)) continue;
      if (at(s.x + 0.5, s.z + 0.5, o)) this.mark(ctx, o.x, o.y, BUNKERC, 'box', 9);
    }
    // двор директора: лиловый ромб, пока директор не побеждён; стрелка к нему — когда ретрансляторы уже сломаны
    let boss = Infinity, ba = 0;
    for (const s of g.gen.bosses()) {
      if (g.bosses.has(s.belt)) continue;
      const inside = at(s.x + 0.5, s.z + 0.5, o);
      if (o.d < boss) { boss = o.d; ba = o.a; }
      if (inside) this.mark(ctx, o.x, o.y, BOSSC, 'crate', 11);
    }
    if (relay < Infinity) boss = Infinity;
    // заводы машин: работающий — рыжий, остановленный — серо-зелёный, под угрозой — мигает жёлтым
    const wst = g.works.status();
    let wd = Infinity, wa = 0;
    for (const s of g.gen.works()) {
      const inside = at(s.x0 + s.w / 2, s.z0 + s.d / 2, o), hot = wst && wst.s === s;
      if (hot) { wd = o.d; wa = o.a; }
      if (inside) this.mark(ctx, o.x, o.y, hot ? (Math.floor(performance.now() / 400) % 2 ? WORKS_HOT : '#ffffff') : g.works.stopped.has(s.key) ? WORKS_OFF : WORKS_ON, 'works', 11);
    }
    // редкие события: место, где ещё что-то лежит или бродит, — жёлтый ромб; ближайшее — подписью под картой
    const est = g.events.status();
    let ed = Infinity, ea = 0;
    for (const s of g.events.marks()) if (at(s.x + 0.5, s.z + 0.5, o)) this.mark(ctx, o.x, o.y, EVENTC, 'crate', 10);
    if (est && est.x !== undefined) { at(est.x + 0.5, est.z + 0.5, o); ed = o.d; ea = o.a; }
    // цель текущего задания: зелёное кольцо вокруг её значка; за краем карты — стрелка на ободе
    const qt = g.questTarget ? g.questTarget() : null;
    let qd = Infinity, qa = 0;
    if (qt) {
      const inside = at(qt.x, qt.z, o);
      qd = o.d; qa = o.a;
      if (inside) { ctx.beginPath(); ctx.arc(o.x, o.y, 17, 0, 6.2832); ctx.lineWidth = 6; ctx.strokeStyle = '#10141c'; ctx.stroke(); ctx.lineWidth = 3; ctx.strokeStyle = TASK_COLOR; ctx.stroke(); }
    }
    // дом
    const home = at(g.spawn.x, g.spawn.z, o), hd = o.d, ha = o.a;
    if (home) this.mark(ctx, o.x, o.y, HOME, 'home');
    ctx.restore();

    // обод и север
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#10141c';
    ctx.beginPath(); ctx.arc(CX, CY, R, 0, 6.2832); ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(150,210,255,0.8)';
    ctx.beginPath(); ctx.arc(CX, CY, R + 2, 0, 6.2832); ctx.stroke();
    // север — в сторону -Z мира
    const na = Math.atan2(-rz, -fz);
    ctx.font = `800 20px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#10141c';
    ctx.strokeText('N', CX + Math.sin(na) * (R - 13), CY - Math.cos(na) * (R - 13));
    ctx.fillStyle = '#ff8a7a';
    ctx.fillText('N', CX + Math.sin(na) * (R - 13), CY - Math.cos(na) * (R - 13));

    // то, что за краем, — стрелкой на ободе
    if (crate < Infinity && crate >= RANGE - 2) this.rim(ctx, ca, CRATE);
    if (plant < Infinity && plant >= RANGE - 2) this.rim(ctx, pa, PLANT);
    if (!home) this.rim(ctx, ha, HOME);
    if (wd < Infinity && wd >= RANGE - 2) this.rim(ctx, wa, WORKS_HOT);
    if (ed < Infinity && ed >= RANGE - 2) this.rim(ctx, ea, EVENTC);
    // стрелка с расстоянием одна: к цели задания, а без неё — к ретранслятору или директору
    const quest = qd < Infinity;
    const goal = quest ? qd : relay < Infinity ? relay : boss, ga = quest ? qa : relay < Infinity ? ra : ba, gc = quest ? TASK_COLOR : relay < Infinity ? RELAYC : BOSSC;
    if (goal < Infinity && goal >= RANGE - 2) {
      // до ретранслятора (а когда их не осталось — до директора): стрелка на ободе и расстояние рядом с ней
      this.rim(ctx, ga, gc);
      const tx = CX + Math.sin(ga) * (R - 30), ty = CY - Math.cos(ga) * (R - 30);
      ctx.font = `800 17px ${FONT}`;
      ctx.lineWidth = 4; ctx.strokeStyle = '#10141c';
      ctx.strokeText(`${Math.round(goal)}`, tx, ty);
      ctx.fillStyle = gc;
      ctx.fillText(`${Math.round(goal)}`, tx, ty);
    }

    // сам игрок
    ctx.beginPath();
    ctx.moveTo(CX, CY - 11); ctx.lineTo(CX + 8, CY + 8); ctx.lineTo(CX, CY + 3); ctx.lineTo(CX - 8, CY + 8);
    ctx.closePath();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#10141c';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // подписи: до дома и до завода; ниже — до ближайшей границы пояса и что за ней
    const far = plant < Infinity && plant >= RANGE - 2;
    this.label(ctx, far ? 66 : CX, 214, HOME, 'home', `${Math.round(hd)} m`);
    if (far) this.label(ctx, 190, 214, PLANT, 'plant', `${Math.round(plant)} m`);
    let belt = 0;
    while (belt + 1 < BELT_R.length && hd >= BELT_R[belt + 1]) belt++;
    const out = belt + 1 < BELT_R.length ? BELT_R[belt + 1] - hd : Infinity, back = belt ? hd - BELT_R[belt] : Infinity;
    const to = out <= back ? belt + 1 : belt - 1;
    // на завод машин идут: вместо границы пояса — что с ним и сколько до него
    if (wst) this.label(ctx, CX, 242, WORKS_HOT, 'works', `${wst.text} · ${Math.round(wd)} m`, 19);
    else if (est) this.label(ctx, CX, 242, EVENTC, 'crate', ed < Infinity ? `${est.text} · ${Math.round(ed)} m` : est.text, 19);
    else this.label(ctx, CX, 242, css(BELT_COLORS[to]), 'ring', `${BELTS[to]} ${Math.max(1, Math.round(Math.min(out, back)))} m`, 20);
    tex.needsUpdate = true;
  }

  // Значок на карте: дом — домик, ящик — ромб, завод — квадрат.
  mark(ctx, x, y, color, kind, s = 9) {
    ctx.beginPath();
    if (kind === 'home') { ctx.moveTo(x, y - s); ctx.lineTo(x + s, y - 1); ctx.lineTo(x + s * 0.7, y - 1); ctx.lineTo(x + s * 0.7, y + s * 0.8); ctx.lineTo(x - s * 0.7, y + s * 0.8); ctx.lineTo(x - s * 0.7, y - 1); ctx.lineTo(x - s, y - 1); }
    else if (kind === 'crate') { ctx.moveTo(x, y - s); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s, y); }
    else if (kind === 'ring') ctx.arc(x, y, s * 0.8, 0, 6.2832);
    else if (kind === 'works') { ctx.moveTo(x - s, y + s * 0.7); ctx.lineTo(x - s, y - s * 0.1); ctx.lineTo(x - s * 0.35, y - s * 0.6); ctx.lineTo(x - s * 0.35, y - s * 0.1); ctx.lineTo(x + s * 0.3, y - s * 0.6); ctx.lineTo(x + s * 0.3, y - s * 0.1); ctx.lineTo(x + s * 0.55, y - s * 0.1); ctx.lineTo(x + s * 0.55, y - s); ctx.lineTo(x + s, y - s); ctx.lineTo(x + s, y + s * 0.7); }
    else if (kind === 'relay') { ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.85, y + s * 0.75); ctx.lineTo(x - s * 0.85, y + s * 0.75); }
    else if (kind === 'tower') { ctx.moveTo(x - s * 0.25, y - s); ctx.lineTo(x + s * 0.25, y - s); ctx.lineTo(x + s * 0.25, y - s * 0.45); ctx.lineTo(x + s * 0.85, y - s * 0.45); ctx.lineTo(x + s * 0.85, y); ctx.lineTo(x + s * 0.25, y); ctx.lineTo(x + s * 0.5, y + s); ctx.lineTo(x - s * 0.5, y + s); ctx.lineTo(x - s * 0.25, y); ctx.lineTo(x - s * 0.85, y); ctx.lineTo(x - s * 0.85, y - s * 0.45); ctx.lineTo(x - s * 0.25, y - s * 0.45); }
    else ctx.rect(x - s * 0.7, y - s * 0.7, s * 1.4, s * 1.4);
    ctx.closePath();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#10141c';
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill();
  }

  // Стрелка на ободе в сторону a (от «вверх» по часовой).
  rim(ctx, a, color) {
    ctx.save();
    ctx.translate(CX + Math.sin(a) * (R - 2), CY - Math.cos(a) * (R - 2));
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, -13); ctx.lineTo(11, 8); ctx.lineTo(-11, 8);
    ctx.closePath();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#10141c';
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  label(ctx, x, y, color, kind, text, size = 23) {
    ctx.font = `800 ${size}px ${FONT}`;
    const w = ctx.measureText(text).width + 34;
    ctx.fillStyle = 'rgba(8,10,16,0.82)';
    rr(ctx, x - w / 2 - 8, y - 13, w + 16, 26, 13);
    ctx.fill();
    this.mark(ctx, x - w / 2 + 9, y, color, kind, 8);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, x - w / 2 + 26, y + 1);
  }
}
