import * as THREE from 'three';
import { BoxBatch, compile } from '../../engine/js/batch.js';
import { BEVEL_DYN, BEVEL_SEG } from './consts.js';
import { modelOf, isKey, isPlan, isCode } from './items.js';

// Значки вещей: каждая вещь рисуется своей объёмной моделью (той же, что лежит в мире), в три четверти сверху,
// со светом, как в игре. Рисует отдельный маленький WebGL-холст — один раз на вещь; готовый значок — 2D-холст в
// кэше, меню берёт его drawImage. У чертежа поверх листа — то, что по нему делают; у ключа — бирка своего цвета.

const S = 128;
let R = null;
const cache = new Map();
const I = new THREE.Matrix4().elements;

function setup() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(S, S, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, Math.PI * 0.55));
  const sun = new THREE.DirectionalLight(0xffffff, Math.PI * 0.75);
  sun.position.set(-0.4, 1, 0.55);
  scene.add(sun);
  const lit = new BoxBatch(scene, 600, { round: 200, bevel: BEVEL_DYN * 0.2, seg: BEVEL_SEG, smooth: 1.6 });
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
  return { renderer, scene, lit, cam };
}

// Модель → картинка S × S: вещь вписана в квадрат, смотрим чуть сверху и сбоку.
function render(model) {
  if (!R) R = setup();
  const { renderer, scene, lit, cam } = R;
  lit.begin();
  lit.boxes(I, compile(model), 1);
  lit.end();
  const box = new THREE.Box3(), v = new THREE.Vector3();
  for (const b of model) {
    // повёрнутые коробки — по описанному шару, этого хватает
    const h = b.length > 7 && b.slice(7).some((x) => x && typeof x === 'object') ? Math.hypot(b[3], b[4], b[5]) / 2 : 0;
    box.expandByPoint(v.set(b[0] - (h || b[3] / 2), b[1] - (h || b[4] / 2), b[2] - (h || b[5] / 2)));
    box.expandByPoint(v.set(b[0] + (h || b[3] / 2), b[1] + (h || b[4] / 2), b[2] + (h || b[5] / 2)));
  }
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const dir = new THREE.Vector3(0.62, 0.95, 0.85).normalize();
  cam.position.copy(c).addScaledVector(dir, 5);
  cam.up.set(0, 1, 0);
  cam.lookAt(c);
  cam.updateMatrixWorld();
  // габарит на экране: углы коробки в осях камеры
  const inv = cam.matrixWorldInverse;
  let w = 0, hgt = 0;
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(inv);
    const p = v.clone().sub(c.clone().applyMatrix4(inv));
    w = Math.max(w, Math.abs(p.x)); hgt = Math.max(hgt, Math.abs(p.y));
  }
  const r = Math.max(w, hgt, 0.01) * 1.06;
  cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
  cam.updateProjectionMatrix();
  renderer.render(scene, cam);
  const out = document.createElement('canvas');
  out.width = out.height = S;
  const ctx = out.getContext('2d');
  ctx.drawImage(renderer.domElement, 0, 0);
  void size;
  return out;
}

// цвет бирки: по хешу имени, шагом золотого угла — соседние ключи расходятся по кругу цветов
const hue = (id) => { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0; return Math.round((h % 1000) * 137.508) % 360; };

// Значок вещи id: 2D-холст S × S (прозрачный фон).
export function iconOf(id) {
  let c = cache.get(id);
  if (c) return c;
  try { c = render(modelOf(id)); } catch (e) { c = document.createElement('canvas'); c.width = c.height = S; }
  const ctx = c.getContext('2d');
  if (isPlan(id)) {
    // чертёж: что по нему делают — в углу листа
    const what = id.slice(3);
    try { if (modelOf(what)) ctx.drawImage(iconOf(what), S * 0.42, S * 0.42, S * 0.58, S * 0.58); } catch (e) { /* чертёж постройки: своей модели нет */ }
  } else if (isKey(id) || isCode(id)) {
    // ключ и записка: бирка своего цвета — разные ключи различимы в сумке
    ctx.fillStyle = `hsl(${hue(id)}, 65%, 55%)`;
    ctx.beginPath(); ctx.arc(S * 0.8, S * 0.22, S * 0.1, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2; ctx.stroke();
  }
  cache.set(id, c);
  return c;
}

export const ICON_SIZE = S;
