import * as THREE from 'three';
import { early } from './util.js';

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

// Частицы взрывов, трассеры выстрелов, всплывающие очки и красная вспышка «урон».
export class Fx {
  constructor(scene, camera) {
    this.gravity = 6;

    // --- частицы (один InstancedMesh на всё) ---
    this.N = 480;
    this.pm = new THREE.InstancedMesh(
      new THREE.TetrahedronGeometry(0.075),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
      this.N,
    );
    this.pm.frustumCulled = false;
    this.pm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.parts = [];
    this._dummy = new THREE.Object3D();
    this._dummy.scale.setScalar(0);
    this._dummy.updateMatrix();
    // живые частицы пишутся в начало буферов подряд (update): рисуются и уходят в видеокарту только они
    this.pm.setColorAt(0, new THREE.Color(1, 1, 1));
    this.pm.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.pm.count = 0;
    for (let i = 0; i < this.N; i++) this.parts.push({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, s: 1, r: 1, g: 1, b: 1 });
    this.cursor = 0;
    this.alive = 0;
    this.pm.visible = false; // рисуется, только пока есть живые частицы
    scene.add(this.pm);

    // --- трассеры ---
    const tg = new THREE.BoxGeometry(0.014, 0.014, 1);
    tg.translate(0, 0, 0.5); // lookAt направляет +Z на цель
    this.tracers = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({
        color: 0xfff0a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, toneMapped: false, fog: false,
      }));
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.tracers.push({ m, life: 0 });
    }
    this.tracerI = 0;

    // --- всплывающий текст ---
    this.popups = [];
    for (let i = 0; i < 10; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 384;
      canvas.height = 128;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex, transparent: true, depthWrite: false, depthTest: false, fog: false, toneMapped: false,
      }));
      sp.visible = false;
      sp.renderOrder = 50;
      scene.add(sp);
      early(tex, sp);
      this.popups.push({ sp, canvas, ctx: canvas.getContext('2d'), tex, life: 0, max: 1, h: 0.4 });
    }
    this.popupI = 0;

    // --- вспышка вокруг головы ---
    this.flashMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 16, 10),
      new THREE.MeshBasicMaterial({
        color: 0xff1a1a, transparent: true, opacity: 0, side: THREE.BackSide,
        depthTest: false, depthWrite: false, fog: false, toneMapped: false,
      }),
    );
    this.flashMesh.renderOrder = 999;
    this.flashMesh.frustumCulled = false;
    this.flashMesh.visible = false;
    camera.add(this.flashMesh);
    this.flashV = 0;

    this._c = new THREE.Color();
    this._camPos = new THREE.Vector3();
    this.camera = camera;
  }

  burst(pos, color, count = 16, speed = 4, size = 1) {
    this._c.set(color);
    for (let i = 0; i < count; i++) {
      const p = this.parts[this.cursor];
      if (p.life <= 0) this.alive++;
      // случайное направление на сфере
      const u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = Math.sqrt(1 - u * u);
      const v = speed * (0.35 + Math.random() * 0.65);
      p.x = pos.x; p.y = pos.y; p.z = pos.z;
      p.vx = r * Math.cos(a) * v; p.vy = u * v + speed * 0.25; p.vz = r * Math.sin(a) * v;
      p.max = p.life = 0.45 + Math.random() * 0.55;
      p.rx = Math.random() * 6; p.ry = Math.random() * 6;
      p.s = size * (0.6 + Math.random() * 0.9);
      p.r = this._c.r; p.g = this._c.g; p.b = this._c.b;
      this.cursor = (this.cursor + 1) % this.N;
    }
  }

  // Сноп частиц: как burst, но летят в сторону (dx, dy, dz); spread — разброс (0 — строго туда, 1 — почти во все
  // стороны). Осколки из-под кирки, щепа из-под топора.
  spray(pos, dx, dy, dz, color, count = 8, speed = 4, size = 1, spread = 0.6) {
    this._c.set(color);
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    for (let i = 0; i < count; i++) {
      const p = this.parts[this.cursor];
      if (p.life <= 0) this.alive++;
      const u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = Math.sqrt(1 - u * u);
      let vx = dx + r * Math.cos(a) * spread, vy = dy + u * spread, vz = dz + r * Math.sin(a) * spread;
      const n = Math.hypot(vx, vy, vz) || 1, v = speed * (0.4 + Math.random() * 0.6);
      vx /= n; vy /= n; vz /= n;
      p.x = pos.x; p.y = pos.y; p.z = pos.z;
      p.vx = vx * v; p.vy = vy * v + speed * 0.15; p.vz = vz * v;
      p.max = p.life = 0.35 + Math.random() * 0.5;
      p.rx = Math.random() * 6; p.ry = Math.random() * 6;
      p.s = size * (0.6 + Math.random() * 0.9);
      p.r = this._c.r; p.g = this._c.g; p.b = this._c.b;
      this.cursor = (this.cursor + 1) % this.N;
    }
  }

  tracer(from, to) {
    const t = this.tracers[this.tracerI];
    this.tracerI = (this.tracerI + 1) % this.tracers.length;
    t.m.position.copy(from);
    t.m.lookAt(to);
    t.m.scale.set(1, 1, Math.max(0.01, from.distanceTo(to)));
    t.m.visible = true;
    t.life = 0.09;
  }

  popup(text, pos, color = '#ffffff', size = 1) {
    const p = this.popups[this.popupI];
    this.popupI = (this.popupI + 1) % this.popups.length;
    const { ctx, canvas } = p;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = `800 76px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 12;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.strokeText(text, canvas.width / 2, canvas.height / 2, canvas.width - 20);
    ctx.fillStyle = color;
    ctx.fillText(text, canvas.width / 2, canvas.height / 2, canvas.width - 20);
    p.tex.needsUpdate = true;
    p.sp.position.copy(pos);
    this.camera.getWorldPosition(this._camPos);
    const d = this._camPos.distanceTo(pos);
    p.h = Math.min(2.4, Math.max(0.22, d * 0.065)) * size;
    p.sp.scale.set(p.h * 3, p.h, 1);
    p.sp.material.opacity = 1;
    p.sp.visible = true;
    p.max = p.life = 0.9;
  }

  clearPopups() {
    for (const p of this.popups) {
      p.life = 0;
      p.sp.visible = false;
    }
  }

  flash(color = 0xff1a1a, strength = 0.6) {
    this.flashMesh.material.color.set(color);
    this.flashV = strength;
    this.flashMesh.visible = true;
  }

  update(dt) {
    if (this.alive > 0) {
      const d = this._dummy, col = this.pm.instanceColor;
      let alive = 0;
      for (let i = 0; i < this.N; i++) {
        const p = this.parts[i];
        if (p.life <= 0) continue;
        p.life -= dt;
        if (p.life <= 0) continue;
        p.vy -= this.gravity * dt;
        const damp = 1 - dt * 1.2;
        p.vx *= damp; p.vz *= damp;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < 0.04) { p.y = 0.04; p.vy = Math.abs(p.vy) * 0.4; }
        p.rx += dt * 7; p.ry += dt * 5;
        d.position.set(p.x, p.y, p.z);
        d.rotation.set(p.rx, p.ry, 0);
        d.scale.setScalar(p.s * Math.min(1, (p.life / p.max) * 1.6));
        d.updateMatrix();
        this.pm.setMatrixAt(alive, d.matrix);
        col.setXYZ(alive++, p.r, p.g, p.b);
      }
      this.alive = this.pm.count = alive;
      this.pm.visible = alive > 0;
      for (const a of [this.pm.instanceMatrix, col]) { a.clearUpdateRanges(); a.addUpdateRange(0, alive * a.itemSize); a.needsUpdate = alive > 0; }
    }

    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      t.m.material.opacity = Math.max(0, t.life / 0.09) * 0.9;
      if (t.life <= 0) t.m.visible = false;
    }

    for (const p of this.popups) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.sp.position.y += dt * p.h * 1.3;
      p.sp.material.opacity = Math.min(1, (p.life / p.max) * 2);
      if (p.life <= 0) p.sp.visible = false;
    }

    if (this.flashV > 0) {
      this.flashV = Math.max(0, this.flashV - dt * 1.4);
      this.flashMesh.material.opacity = this.flashV;
      if (this.flashV <= 0) this.flashMesh.visible = false;
    }
  }
}
