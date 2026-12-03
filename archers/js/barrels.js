import * as THREE from 'three';
import { part, merge } from '../../engine/js/util.js';

// Взрывные бочки. Для мира бочка — низкая «стена» (world.barrels): в неё упираются, за ней можно присесть,
// в неё втыкаются стрелы. Здесь — только то, как она выглядит, и запал: бочка, которую задело чужим
// взрывом, рвётся следом, чуть погодя. Взрывает их игра:
//   onFuse(wall) — у бочки догорел запал
export class Barrels {
  constructor(scene, { fx }) {
    this.scene = scene;
    this.fx = fx;
    this.onFuse = null;
    this.list = [];   // { wall, mesh, fuse }

    const RED = 0xb3261e, DARK = 0x2a2a2e, YELLOW = 0xf2c230;
    const parts = [
      part(new THREE.CylinderGeometry(0.29, 0.29, 0.9, 14), { y: 0.47, color: RED }),
      part(new THREE.CylinderGeometry(0.305, 0.305, 0.05, 14), { y: 0.14, color: DARK }),
      part(new THREE.CylinderGeometry(0.305, 0.305, 0.05, 14), { y: 0.8, color: DARK }),
      part(new THREE.CylinderGeometry(0.3, 0.3, 0.16, 14), { y: 0.47, color: YELLOW }),
      part(new THREE.CylinderGeometry(0.25, 0.25, 0.02, 14), { y: 0.93, color: DARK }),
      part(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 8), { x: 0.13, y: 0.955, color: YELLOW }),
    ];
    // чёрные косые полосы на жёлтом поясе — «осторожно»
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      parts.push(part(new THREE.BoxGeometry(0.05, 0.19, 0.012), { x: Math.sin(a) * 0.3, y: 0.47, z: Math.cos(a) * 0.3, ry: a, rz: 0.5, color: DARK }));
    }
    this.geo = merge(parts);
    for (const p of parts) p.dispose();
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.pool = [];
  }

  // Новая карта: поставить бочки на места стен-бочек.
  reset(walls) {
    for (const b of this.list) b.mesh.visible = false;
    this.list.length = 0;
    walls.forEach((wall, i) => {
      let mesh = this.pool[i];
      if (!mesh) {
        mesh = this.pool[i] = new THREE.Mesh(this.geo, this.mat);
        this.scene.add(mesh);
      }
      mesh.position.set((wall.x0 + wall.x1) / 2, 0, (wall.z0 + wall.z1) / 2);
      mesh.rotation.y = i * 2.1;
      mesh.visible = true;
      this.list.push({ wall, mesh, fuse: 0 });
    });
  }

  clear() {
    this.reset([]);
  }

  byWall(wall) {
    return this.list.find((b) => b.wall === wall);
  }

  byId(id) {
    return this.list.find((b) => b.wall.id === id);
  }

  // Бочки больше нет (взорвалась).
  remove(b) {
    const i = this.list.indexOf(b);
    if (i < 0) return false;
    this.list.splice(i, 1);
    b.mesh.visible = false;
    return true;
  }

  // Взрыв рядом: бочки в радиусе r рванут следом, с небольшой задержкой (цепочкой).
  ignite(point, r) {
    for (const b of this.list) {
      const m = b.mesh.position;
      if (b.fuse <= 0 && Math.hypot(m.x - point.x, 0.5 - point.y, m.z - point.z) < r + 0.3) b.fuse = 0.14 + Math.random() * 0.12;
    }
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      if (b.fuse <= 0) continue;
      b.fuse -= dt;
      if (b.fuse <= 0) this.onFuse?.(b.wall);
    }
  }
}
