import * as THREE from 'three';
import { part, merge } from '../../engine/js/util.js';

// Лук и стрела. Общие для игрока и NPC.
// Оси лука: стрела летит вдоль -Z, плечи — вдоль ±Y, начало координат — в рукояти.

export const ARROW_LEN = 0.74;
export const STRING_REST = 0.17;     // тетива в покое — на столько позади рукояти

const TIP_Y = 0.62;
const Z_AXIS = new THREE.Vector3(0, 0, 1);

// Виды стрел: обычная игрока, вражеская и особые — их должно быть видно и на луке, и в полёте.
// Новые виды дописываются в конец: номер в этом списке ходит по сети (поза игрока).
//   head: какой наконечник; trail — цвет следа в полёте
export const ARROW_STYLES = {
  normal: { fletch: 0xf2f2f2, tip: 0x9aa0a8, shaft: 0xc9a56b, trail: 0xfff2b0 },
  npc: { fletch: 0xe0412f, tip: 0x9aa0a8, shaft: 0xc9a56b, trail: 0xff6a3a },
  power: { fletch: 0xffb02e, tip: 0xffcf3a, shaft: 0x7a2416, trail: 0xffa020, head: 'broad' },    // широкий золотой наконечник
  explosive: { fletch: 0xff5a2a, tip: 0x26262a, shaft: 0x3a3530, trail: 0xff3a1a, head: 'bomb' }, // чёрная бомбочка
  pierce: { fletch: 0x4de3ff, tip: 0x9af4ff, shaft: 0xdfe9f2, trail: 0x4de3ff, head: 'needle' },  // длинная голубая игла
  blind: { fletch: 0x8a5cff, tip: 0x1b1030, shaft: 0x2a2140, trail: 0x9a6cff, head: 'smoke' },    // тёмный шарик в лиловом кольце
  ice: { fletch: 0xe8f7ff, tip: 0xbfe9ff, shaft: 0x8fb8d8, trail: 0xd6f1ff, head: 'crystal' },    // ледяной кристалл
};

const arrowGeos = new Map();
// Стрела: остриё в начале координат и смотрит в +Z (так её ставит lookAt), древко уходит в -Z.
export function arrowGeo(style = 'normal') {
  let g = arrowGeos.get(style);
  if (!g) {
    const st = ARROW_STYLES[style];
    const HALF_PI = Math.PI / 2;
    const parts = [];
    let neck = 0.06; // где кончается наконечник и начинается древко
    if (st.head === 'broad') {
      neck = 0.1;
      parts.push(part(new THREE.ConeGeometry(0.034, 0.1, 4), { rx: HALF_PI, z: -0.05, sx: 0.3, color: st.tip }));
      parts.push(part(new THREE.CylinderGeometry(0.011, 0.011, 0.03, 6), { rx: HALF_PI, z: -0.115, color: st.tip }));
    } else if (st.head === 'bomb') {
      neck = 0.09;
      parts.push(part(new THREE.ConeGeometry(0.012, 0.03, 6), { rx: HALF_PI, z: -0.015, color: 0xff7a2a }));
      parts.push(part(new THREE.IcosahedronGeometry(0.036, 1), { z: -0.055, color: st.tip }));
      parts.push(part(new THREE.CylinderGeometry(0.038, 0.038, 0.012, 10), { rx: HALF_PI, z: -0.055, color: 0xff5a2a }));
    } else if (st.head === 'needle') {
      neck = 0.15;
      parts.push(part(new THREE.ConeGeometry(0.013, 0.15, 6), { rx: HALF_PI, z: -0.075, color: st.tip }));
    } else if (st.head === 'smoke') {
      neck = 0.08;
      parts.push(part(new THREE.IcosahedronGeometry(0.033, 1), { z: -0.04, color: st.tip }));
      parts.push(part(new THREE.TorusGeometry(0.036, 0.007, 5, 12), { z: -0.04, color: st.fletch }));
    } else if (st.head === 'crystal') {
      neck = 0.12;
      parts.push(part(new THREE.OctahedronGeometry(0.03), { z: -0.06, sz: 2, color: st.tip }));
      parts.push(part(new THREE.OctahedronGeometry(0.016), { x: 0.024, z: -0.085, sz: 1.6, color: 0xffffff }));
      parts.push(part(new THREE.OctahedronGeometry(0.016), { x: -0.024, z: -0.085, sz: 1.6, color: 0xffffff }));
    } else {
      parts.push(part(new THREE.ConeGeometry(0.017, 0.06, 6), { rx: HALF_PI, z: -0.03, color: st.tip }));
    }
    parts.push(part(new THREE.CylinderGeometry(0.0065, 0.0065, ARROW_LEN - neck, 6), { rx: HALF_PI, z: -neck - (ARROW_LEN - neck) / 2, color: st.shaft }));
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      parts.push(part(new THREE.BoxGeometry(0.003, 0.036, 0.11), {
        rz: a, x: -Math.sin(a) * 0.022, y: Math.cos(a) * 0.022, z: -ARROW_LEN + 0.075, color: st.fletch,
      }));
    }
    g = merge(parts);
    for (const p of parts) p.dispose();
    arrowGeos.set(style, g);
  }
  return g;
}

export const arrowMat = new THREE.MeshLambertMaterial({ vertexColors: true });

const limbGeo = (() => {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -TIP_Y, STRING_REST),
    new THREE.Vector3(0, -0.4, 0.045),
    new THREE.Vector3(0, -0.12, 0),
    new THREE.Vector3(0, 0.12, 0),
    new THREE.Vector3(0, 0.4, 0.045),
    new THREE.Vector3(0, TIP_Y, STRING_REST),
  ]);
  return new THREE.TubeGeometry(curve, 28, 0.013, 6, false);
})();
const gripGeo = new THREE.CylinderGeometry(0.019, 0.019, 0.17, 8);
const stringGeo = new THREE.BoxGeometry(0.004, 0.004, 1).translate(0, 0, 0.5); // от начала координат вдоль +Z

// Материалы общие для всех луков: меньше переключений состояния при отрисовке толпы лучников.
const stringMat = new THREE.MeshBasicMaterial({ color: 0xf4efe0, toneMapped: false });
const woodMats = new Map();
function woodMat(color) {
  let m = woodMats.get(color);
  if (!m) woodMats.set(color, m = new THREE.MeshLambertMaterial({ color }));
  return m;
}

export function createBow({ wood = 0x8a5a2b, grip = 0x3a2a1c, arrow: style = 'normal' } = {}) {
  const object = new THREE.Group();

  const limbs = new THREE.Mesh(limbGeo, woodMat(wood));
  object.add(limbs);
  object.add(new THREE.Mesh(gripGeo, woodMat(grip)));

  const strTop = new THREE.Mesh(stringGeo, stringMat), strBot = new THREE.Mesh(stringGeo, stringMat);
  object.add(strTop, strBot);

  // точка на тетиве, за которую берётся рука
  const nock = new THREE.Object3D();
  object.add(nock);

  // стрела на тетиве: остриё вперёд (-Z лука)
  const arrow = new THREE.Mesh(arrowGeo(style), arrowMat);
  arrow.rotation.y = Math.PI;
  arrow.visible = false;
  object.add(arrow);

  const _tip = new THREE.Vector3(), _dir = new THREE.Vector3();
  function stretch(mesh, sign, tipZ, tipY, nockZ) {
    _tip.set(0, sign * tipY, tipZ);
    _dir.set(0, -sign * tipY, nockZ - tipZ);
    const len = _dir.length();
    mesh.position.copy(_tip);
    mesh.quaternion.setFromUnitVectors(Z_AXIS, _dir.divideScalar(len));
    mesh.scale.z = len;
  }

  const bow = {
    object, nock, arrow,
    draw: 0,
    // Какая стрела лежит на тетиве (ключ ARROW_STYLES).
    setArrow(name) {
      arrow.geometry = arrowGeo(name);
    },
    // d — натяг в метрах (0 — тетива в покое). Плечи слегка сгибаются.
    setDraw(d) {
      bow.draw = d;
      const flexZ = 1 + d * 0.7, flexY = 1 - d * 0.1;
      limbs.scale.set(1, flexY, flexZ);
      const tipZ = STRING_REST * flexZ, tipY = TIP_Y * flexY;
      const nockZ = Math.max(tipZ, STRING_REST + d);
      stretch(strTop, 1, tipZ, tipY, nockZ);
      stretch(strBot, -1, tipZ, tipY, nockZ);
      nock.position.set(0, 0, nockZ);
      arrow.position.set(0, 0, nockZ - ARROW_LEN);
    },
    // Остриё стрелы на тетиве в мировых координатах.
    tipWorld(target) {
      return object.localToWorld(target.set(0, 0, arrow.position.z));
    },
  };
  bow.setDraw(0);
  return bow;
}
