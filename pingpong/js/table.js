import * as THREE from 'three';
import { canvasTex, part, merge } from '../../engine/js/util.js';
import { TABLE } from './config.js';

// Стол с сеткой. Центр столешницы — над началом координат, длинная сторона вдоль Z.
export function createTable() {
  const { L, W, H, thick, netH, netOver } = TABLE;
  const g = new THREE.Group();

  // столешница: белая кромка 2 см и осевая линия 3 мм, как на настоящем столе
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 920;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const paint = (color) => {
    const w = canvas.width, h = canvas.height, edge = (0.02 / W) * w;
    ctx.fillStyle = '#f4f6f8';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(edge, edge, w - edge * 2, h - edge * 2);
    ctx.fillStyle = 'rgba(244,246,248,0.9)';
    ctx.fillRect(w / 2 - 1, 0, 2, h);
    tex.needsUpdate = true;
  };
  // Столешница занимает полкадра, поэтому материал у неё самый дешёвый из освещаемых (и стол матовый).
  // Грани коробки собраны в три группы вместо шести: бока, верх, остальное.
  const side = new THREE.MeshLambertMaterial({ color: 0x1a1d24 });
  const topMat = new THREE.MeshLambertMaterial({ map: tex });
  const box = new THREE.BoxGeometry(W, thick, L);
  box.clearGroups();
  box.addGroup(0, 12, 0);
  box.addGroup(12, 6, 1);
  box.addGroup(18, 18, 0);
  const top = new THREE.Mesh(box, [side, topMat]);
  top.position.y = H - thick / 2;
  g.add(top);

  // рама и ноги
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const steel = 0x2b2f38, parts = [];
  for (const sz of [-1, 1]) {
    parts.push(part(B(W - 0.16, 0.05, 0.04), { y: H - thick - 0.025, z: sz * (L / 2 - 0.12), color: steel }));
    parts.push(part(B(W - 0.3, 0.035, 0.035), { y: 0.14, z: sz * 0.72, color: steel }));
    for (const sx of [-1, 1]) {
      parts.push(part(B(0.045, H - thick - 0.05, 0.045), { x: sx * (W / 2 - 0.16), y: (H - thick - 0.05) / 2 + 0.05, z: sz * 0.72, color: steel }));
      parts.push(part(B(0.04, 0.05, L / 2 - 0.2), { x: sx * (W / 2 - 0.16), y: H - thick - 0.025, z: sz * (L / 4 + 0.02), color: steel }));
      parts.push(part(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 10), { x: sx * (W / 2 - 0.16), y: 0.04, z: sz * 0.72, rz: Math.PI / 2, color: 0x0c0d10 }));
    }
  }
  // стойки и струбцины сетки
  for (const sx of [-1, 1]) {
    parts.push(part(B(0.014, netH + 0.01, 0.014), { x: sx * (W / 2 + netOver), y: H + netH / 2, color: 0x111318 }));
    parts.push(part(B(netOver, 0.016, 0.03), { x: sx * (W / 2 + netOver / 2), y: H - 0.004, color: 0x111318 }));
    parts.push(part(B(0.03, 0.07, 0.04), { x: sx * (W / 2 + 0.012), y: H - 0.035, color: 0x111318 }));
  }
  // белая лента по верху сетки
  parts.push(part(B(W + netOver * 2, 0.014, 0.004), { y: H + netH - 0.007, color: 0xf2f4f6 }));
  g.add(new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true })));

  // полотно сетки
  const mesh = canvasTex(256, 32, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = 'rgba(12,14,20,0.42)';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(8,10,14,0.85)';
    c.lineWidth = 1;
    for (let x = 0; x <= w; x += 4) { c.beginPath(); c.moveTo(x + 0.5, 0); c.lineTo(x + 0.5, h); c.stroke(); }
    for (let y = 0; y <= h; y += 4) { c.beginPath(); c.moveTo(0, y + 0.5); c.lineTo(w, y + 0.5); c.stroke(); }
  }, { repeat: [10, 1] });
  const net = new THREE.Mesh(
    new THREE.PlaneGeometry(W + netOver * 2, netH - 0.014),
    new THREE.MeshBasicMaterial({ map: mesh, transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false }),
  );
  net.position.y = H + (netH - 0.014) / 2;
  g.add(net);

  // мягкая тень под столом
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(W + 1.1, L + 1.1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: canvasTex(64, 64, (c) => {
        const gr = c.createRadialGradient(32, 32, 6, 32, 32, 32);
        gr.addColorStop(0, 'rgba(0,0,0,0.6)');
        gr.addColorStop(0.6, 'rgba(0,0,0,0.42)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = gr;
        c.fillRect(0, 0, 64, 64);
      }),
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }),
  );
  shadow.position.y = 0.012;
  g.add(shadow);

  paint('#1f4f9c');
  return { group: g, setColor: paint };
}
