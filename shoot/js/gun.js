import * as THREE from 'three';
import { part, merge } from '../../engine/js/util.js';

// Пистолет. Ствол смотрит вдоль -Z (как луч WebXR-контроллера), начало координат — в районе рукояти.
export function createGun() {
  const gun = new THREE.Group();
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);

  const body = new THREE.Mesh(
    merge([
      part(B(0.036, 0.05, 0.21), { y: 0.012, z: -0.085, color: 0x363b48 }),              // затвор
      part(B(0.03, 0.03, 0.15), { y: -0.022, z: -0.075, color: 0x1e2129 }),              // рамка
      part(B(0.032, 0.12, 0.05), { y: -0.078, z: 0.014, rx: 0.3, color: 0x15171d }),     // рукоять
      part(B(0.01, 0.01, 0.06), { y: -0.066, z: -0.04, color: 0x1e2129 }),               // скоба
      part(B(0.01, 0.034, 0.01), { y: -0.05, z: -0.068, color: 0x1e2129 }),
      part(B(0.008, 0.024, 0.01), { y: -0.048, z: -0.035, rx: -0.3, color: 0xc9ccd6 }),  // спуск
      part(B(0.006, 0.012, 0.012), { y: 0.043, z: -0.178, color: 0xe8eaf0 }),            // мушка
      part(B(0.022, 0.012, 0.01), { y: 0.043, z: 0.012, color: 0x0e1014 }),              // целик
      part(new THREE.CylinderGeometry(0.011, 0.011, 0.02, 10), { y: 0.014, z: -0.196, rx: Math.PI / 2, color: 0x0a0b0e }),
    ]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 }),
  );
  gun.add(body);

  // светящаяся полоска — видно пистолет даже в тёмных сценах
  const accent = new THREE.Mesh(
    B(0.038, 0.007, 0.13),
    new THREE.MeshBasicMaterial({ color: 0x35e0ff, toneMapped: false, fog: false }),
  );
  accent.position.set(0, 0.008, -0.08);
  gun.add(accent);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.014, -0.208);
  gun.add(muzzle);

  const flash = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.035, 1),
    new THREE.MeshBasicMaterial({
      color: 0xffe08a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false, fog: false,
    }),
  );
  flash.position.copy(muzzle.position);
  flash.visible = false;
  gun.add(flash);

  // лазерный целеуказатель (только в VR)
  const laserGeo = new THREE.BoxGeometry(0.003, 0.003, 1);
  laserGeo.translate(0, 0, -0.5);
  const laser = new THREE.Mesh(
    laserGeo,
    new THREE.MeshBasicMaterial({
      color: 0xff3b3b, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false, fog: false,
    }),
  );
  laser.position.copy(muzzle.position);
  gun.add(laser);

  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(1, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xff4040, toneMapped: false, fog: false, depthWrite: false, transparent: true, opacity: 0.9 }),
  );
  gun.add(dot);

  let kick = 0, flashT = 0;

  return {
    object: gun,
    body,
    muzzle,
    laser,
    dot,
    setLaser(visible, dist = 30) {
      laser.visible = dot.visible = visible;
      if (!visible) return;
      laser.scale.z = dist;
      dot.position.set(muzzle.position.x, muzzle.position.y, muzzle.position.z - dist);
      dot.scale.setScalar(Math.max(0.006, dist * 0.0022));
    },
    kick() {
      kick = 1;
      flashT = 0.05;
      flash.visible = true;
      flash.rotation.z = Math.random() * 6.28;
      flash.scale.setScalar(0.8 + Math.random() * 0.6);
    },
    update(dt) {
      kick = Math.max(0, kick - dt * 9);
      const k = kick * kick;
      body.rotation.x = accent.rotation.x = k * 0.22;
      accent.position.z = -0.08 + k * 0.02;
      body.position.z = k * 0.02;
      if (flashT > 0) {
        flashT -= dt;
        if (flashT <= 0) flash.visible = false;
      }
    },
  };
}
