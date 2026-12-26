import * as THREE from 'three';
import { rng, canvasTex, glowTex, part, merge, instanced, boxUV, smoothstep, fbm2 } from '../../engine/js/util.js';
import { sky as skyDome, stars as starDots, glow } from '../../engine/js/scenery.js';
import { makeEarth } from './earth.js';

// Соглашение для всех сеттингов: игрок стоит в (0, 0, 0) и смотрит в -Z, земля — y = 0,
// коридор |x| < 3.5 перед игроком свободен, чтобы декорации не заслоняли мишени.
// Каждый build() возвращает { group, fog, background, gravity, palette, update(dt, t) }.

const PI = Math.PI;
const flat = (geo) => geo.rotateX(-PI / 2);

// Материал «наклейки» на земле (дорожки, разметка) без z-fighting.
const decal = (params, Mat = THREE.MeshLambertMaterial) =>
  new Mat({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...params });

// Порядок отрисовки непрозрачного (renderOrder): предметы — 0, земля под ними — GROUND, купол неба — после всего,
// звёзды — поверх купола. Так пиксели земли и неба, которые всё равно заслонены, отбрасываются по глубине,
// а не закрашиваются дважды.
const GROUND = 5, SKY = 10;
const late = (m, order) => { m.renderOrder = order; return m; };
const sky = (o) => late(skyDome(o), SKY);
const stars = (...a) => late(starDots(...a), SKY + 1);

// Ближние экземпляры — первыми: игрок стоит в начале координат, и дальние, которые они заслоняют, отбрасываются.
const nearFirst = (items) => items.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));

// Большая сетка — n × n кусками с общими вершинами: в поле зрения попадает лишь часть.
function tiles(geo, segs, mat, n = 3) {
  const g = new THREE.Group(), idx = geo.index.array, pos = geo.attributes.position, v = new THREE.Vector3();
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const list = [], box = new THREE.Box3();
    const r0 = Math.floor((a * segs) / n), r1 = Math.floor(((a + 1) * segs) / n), c0 = Math.floor((b * segs) / n), c1 = Math.floor(((b + 1) * segs) / n);
    for (let r = r0; r < r1; r++) for (let k = (r * segs + c0) * 6; k < (r * segs + c1) * 6; k++) list.push(idx[k]);
    for (const i of list) box.expandByPoint(v.fromBufferAttribute(pos, i));
    const t = new THREE.BufferGeometry();
    for (const k in geo.attributes) t.setAttribute(k, geo.attributes[k]);
    t.setIndex(new THREE.BufferAttribute(new Uint16Array(list), 1));
    t.boundingBox = box;
    t.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    g.add(late(new THREE.Mesh(t, mat), GROUND));
  }
  return g;
}

function speckle(base, colors, n, size = 256, dot = 3) {
  return (c) => {
    const R = rng(n);
    c.fillStyle = base;
    c.fillRect(0, 0, size, size);
    for (let i = 0; i < n; i++) {
      c.fillStyle = colors[(R() * colors.length) | 0];
      c.fillRect(R() * size, R() * size, 1 + R() * dot, 1 + R() * dot);
    }
  };
}

// Сетка с уплотнением к центру: мелкие ячейки рядом с игроком, крупные у горизонта.
function terrain(size, segs, height, color, uvScale) {
  const geo = flat(new THREE.PlaneGeometry(2, 2, segs, segs));
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  const col = new Float32Array(pos.count * 3);
  const c = [0, 0, 0];
  const warp = (u) => Math.sign(u) * Math.pow(Math.abs(u), 1.6) * size / 2;
  for (let i = 0; i < pos.count; i++) {
    const x = warp(pos.getX(i)), z = warp(pos.getZ(i));
    pos.setXYZ(i, x, height(x, z), z);
    uv.setXY(i, x / uvScale, z / uvScale);
    color(x, z, c);
    col.set(c, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

// =============================================================== ПАРК

function buildPark() {
  const g = new THREE.Group(), R = rng(7);
  g.add(sky({ top: 0x2e7fdb, horizon: 0xcbe8ff, bottom: 0x7fae66, exp: 0.55 }));
  g.add(new THREE.HemisphereLight(0xd6ecff, 0x5d8a45, 2.0));
  const sun = new THREE.DirectionalLight(0xfff0cf, 2.7);
  sun.position.set(-60, 90, 40);
  g.add(sun);
  g.add(glow(0xfff4c8, 300, -330, 495, 220));

  const lambert = (p) => new THREE.MeshLambertMaterial(p);
  const vc = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

  // газон
  const grass = canvasTex(256, 256, speckle('#4f9b3f', ['#5aa848', '#468f38', '#62b04e', '#3f8433'], 2600), { repeat: [220, 220] });
  g.add(late(new THREE.Mesh(flat(new THREE.CircleGeometry(620, 64)), lambert({ map: grass })), GROUND));

  // аллея, площадки
  const sand = canvasTex(256, 256, speckle('#d9c39a', ['#cdb68a', '#e3d0aa', '#c4ab7e'], 2200), { repeat: [3, 36] });
  const path = new THREE.Mesh(flat(new THREE.PlaneGeometry(6, 76)), decal({ map: sand }));
  path.position.set(0, 0.02, -28);
  path.renderOrder = GROUND - 1;
  g.add(path);
  const sand2 = canvasTex(256, 256, speckle('#d9c39a', ['#cdb68a', '#e3d0aa', '#c4ab7e'], 2200), { repeat: [6, 6] });
  for (const [z, r] of [[0, 5.5], [-76, 13]]) {
    const plaza = new THREE.Mesh(flat(new THREE.CircleGeometry(r, 40)), decal({ map: sand2 }));
    plaza.position.set(0, 0.025, z);
    plaza.renderOrder = GROUND - 1;
    g.add(plaza);
  }
  const curb = merge([-1, 1].map((s) => part(new THREE.BoxGeometry(0.2, 0.14, 60), { x: s * 3.1, y: 0.07, z: -34, color: 0xb7b2a6 })));
  g.add(new THREE.Mesh(curb, vc));

  // деревья
  const ico = (r) => new THREE.IcosahedronGeometry(r, 1);
  const leafy = merge([
    part(new THREE.CylinderGeometry(0.16, 0.27, 2.6, 6), { y: 1.3, color: 0x6b4a2b }),
    part(ico(1.5), { y: 3.6, color: 0x3f8f3a }),
    part(ico(1.1), { x: 0.9, y: 3.0, z: 0.3, color: 0x4aa044 }),
    part(ico(1.0), { x: -0.8, y: 3.2, z: -0.4, color: 0x37803a }),
    part(ico(0.9), { x: 0.1, y: 4.6, z: 0.2, color: 0x55ab4c }),
  ]);
  const pine = merge([
    part(new THREE.CylinderGeometry(0.14, 0.2, 1.6, 6), { y: 0.8, color: 0x5d4025 }),
    part(new THREE.ConeGeometry(1.5, 2.3, 7), { y: 2.4, color: 0x2f6b3a }),
    part(new THREE.ConeGeometry(1.15, 2.0, 7), { y: 3.6, color: 0x357a40 }),
    part(new THREE.ConeGeometry(0.75, 1.7, 7), { y: 4.7, color: 0x3d8748 }),
  ]);
  const tint = () => new THREE.Color().setHSL(0, 0, 0.82 + R() * 0.18).getHex();
  const leafyItems = [], pineItems = [];
  for (let z = 4; z >= -60; z -= 8) {
    for (const s of [-1, 1]) leafyItems.push({ x: s * 5.6, z, s: 1.15 + R() * 0.3, ry: R() * 6, color: tint() });
  }
  for (let i = 0; i < 190; i++) {
    const x = (R() * 2 - 1) * 180, z = 50 - R() * 250;
    if (Math.abs(x) < 9 || Math.hypot(x, z + 76) < 17 || Math.hypot((x + 24) / 1.5, z + 30) < 11) continue;
    (R() < 0.4 ? pineItems : leafyItems).push({ x, z, s: 0.9 + R() * 1.1, ry: R() * 6, color: tint() });
  }
  g.add(instanced(leafy, vc, nearFirst(leafyItems)), instanced(pine, vc, nearFirst(pineItems)));

  // кусты и цветы
  const bushes = [], flowers = [];
  for (let i = 0; i < 80; i++) {
    const x = (R() * 2 - 1) * 70, z = 30 - R() * 130;
    if (Math.abs(x) < 4.2 || Math.hypot(x, z + 76) < 14) continue;
    bushes.push({ x, y: 0.35, z, sx: 0.7 + R() * 0.8, sy: 0.5 + R() * 0.4, sz: 0.7 + R() * 0.8, ry: R() * 6, color: [0x3c8a3a, 0x4b9c44, 0x2f7434][(R() * 3) | 0] });
  }
  const petals = [0xff5f8f, 0xffd84a, 0xffffff, 0xb07cff, 0xff7043];
  for (let k = 0; k < 26; k++) {
    const cx = (R() < 0.5 ? -1 : 1) * (3.6 + R() * 4), cz = 4 - R() * 62, color = petals[(R() * petals.length) | 0];
    for (let i = 0; i < 16; i++) flowers.push({ x: cx + (R() - 0.5) * 1.6, y: 0.14, z: cz + (R() - 0.5) * 1.6, s: 0.7 + R() * 0.7, color });
  }
  g.add(instanced(new THREE.IcosahedronGeometry(1, 1), lambert({ flatShading: true }), nearFirst(bushes)));
  g.add(instanced(new THREE.IcosahedronGeometry(0.09, 0), lambert({ flatShading: true }), flowers));

  // фонари и скамейки вдоль аллеи
  const lamp = merge([
    part(new THREE.CylinderGeometry(0.05, 0.08, 3.4, 6), { y: 1.7, color: 0x23382b }),
    part(new THREE.CylinderGeometry(0.16, 0.05, 0.2, 6), { y: 3.45, color: 0x23382b }),
    part(new THREE.IcosahedronGeometry(0.22, 1), { y: 3.72, color: 0xfffbe6 }),
  ]);
  const bench = merge([
    part(new THREE.BoxGeometry(1.7, 0.07, 0.48), { y: 0.46, color: 0x9a6a3a }),
    part(new THREE.BoxGeometry(1.7, 0.42, 0.06), { y: 0.82, z: -0.24, rx: -0.15, color: 0x9a6a3a }),
    part(new THREE.BoxGeometry(0.07, 0.46, 0.44), { x: -0.7, y: 0.23, color: 0x2b2b2e }),
    part(new THREE.BoxGeometry(0.07, 0.46, 0.44), { x: 0.7, y: 0.23, color: 0x2b2b2e }),
  ]);
  const lamps = [], benches = [];
  for (let z = -4; z >= -56; z -= 13) for (const s of [-1, 1]) lamps.push({ x: s * 3.5, z });
  for (let z = -10.5; z >= -50; z -= 13) for (const s of [-1, 1]) benches.push({ x: s * 3.9, z, ry: -s * PI / 2 });
  g.add(instanced(lamp, vc, lamps), instanced(bench, vc, benches));

  // фонтан в конце аллеи
  const stone = 0xbdb8ac;
  const fountain = new THREE.Mesh(merge([
    part(new THREE.CylinderGeometry(4.3, 4.5, 0.75, 22), { y: 0.375, color: stone }),
    part(new THREE.CylinderGeometry(0.38, 0.55, 2.4, 10), { y: 1.9, color: stone }),
    part(new THREE.CylinderGeometry(1.6, 0.4, 0.45, 16), { y: 3.2, color: stone }),
    part(new THREE.CylinderGeometry(0.16, 0.26, 0.9, 8), { y: 3.85, color: stone }),
  ]), new THREE.MeshLambertMaterial({ vertexColors: true }));
  fountain.position.set(0, 0, -76);
  const waterMat = new THREE.MeshBasicMaterial({ color: 0x58b6ea });
  const water = new THREE.Mesh(merge([
    part(new THREE.CylinderGeometry(4.0, 4.0, 0.06, 22), { y: 0.74 }),
    part(new THREE.CylinderGeometry(1.45, 1.45, 0.05, 16), { y: 3.42 }),
  ]), waterMat);
  const jet = new THREE.Mesh(
    new THREE.ConeGeometry(0.55, 2.6, 10).translate(0, 1.3, 0),
    new THREE.MeshBasicMaterial({ color: 0xe8f6ff, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  jet.position.y = 4.2;
  const fall = new THREE.Mesh(
    new THREE.CylinderGeometry(1.5, 2.6, 2.7, 16, 1, true).translate(0, 2.05, 0),
    new THREE.MeshBasicMaterial({ color: 0xdff2ff, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
  );
  fountain.add(water, jet, fall);
  g.add(fountain);

  // пруд
  const pond = new THREE.Mesh(flat(new THREE.CircleGeometry(9, 32)), decal({ color: 0x4f9fd6 }, THREE.MeshBasicMaterial));
  pond.scale.set(1.5, 1, 1);
  pond.position.set(-24, 0.03, -30);
  g.add(pond);

  // далёкие холмы и облака
  const hills = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2 + R() * 0.3, d = 270 + R() * 50;
    hills.push({ x: Math.cos(a) * d, y: -6, z: Math.sin(a) * d, sx: 90 + R() * 70, sy: 22 + R() * 26, sz: 70 + R() * 50, ry: R() * 3, color: 0x3d7a3a });
  }
  g.add(instanced(new THREE.IcosahedronGeometry(1, 2), lambert({}), hills));

  const blobs = [];
  for (let i = 0; i < 18; i++) {
    const a = R() * PI * 2, d = 160 + R() * 420, y = 110 + R() * 70;
    const cx = Math.cos(a) * d, cz = Math.sin(a) * d, k = 0.7 + R() * 0.9;
    for (let j = 0; j < 5; j++) {
      blobs.push({ x: cx + (R() - 0.5) * 60 * k, y: y + (R() - 0.5) * 8, z: cz + (R() - 0.5) * 34 * k, sx: (18 + R() * 16) * k, sy: (7 + R() * 5) * k, sz: (13 + R() * 10) * k });
    }
  }
  const clouds = instanced(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x8fa3b8, fog: false }), blobs);
  clouds.frustumCulled = false;
  g.add(clouds);

  return {
    group: g,
    fog: new THREE.Fog(0xcbe8ff, 80, 430),
    background: 0xcbe8ff,
    gravity: 7,
    palette: [0xff3b6b, 0xff8a1c, 0xffe14d, 0x8a5cff, 0x00c8ff],
    update(dt, t) {
      clouds.rotation.y += dt * 0.004;
      jet.scale.set(1 + Math.sin(t * 9) * 0.06, 1 + Math.sin(t * 3.1) * 0.1, 1 + Math.cos(t * 8) * 0.06);
    },
  };
}

// =============================================================== ЦЕНТР ГОРОДА

function windowTextures(R, wallColor, litChance) {
  const warm = ['#ffd98a', '#ffc66b', '#fff1c4', '#bfe3ff', '#ffe9a8'];
  const cells = [];
  for (let i = 0; i < 64; i++) cells.push(R() < litChance ? warm[(R() * warm.length) | 0] : null);
  const paint = (emissive) => (c) => {
    c.fillStyle = emissive ? '#000' : wallColor;
    c.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 8; r++) {
      for (let k = 0; k < 8; k++) {
        const col = cells[r * 8 + k];
        if (!col && emissive) continue;
        c.fillStyle = col || '#0e131c';
        c.fillRect(k * 32 + 7, r * 32 + 6, 18, 20);
      }
    }
  };
  return {
    map: canvasTex(256, 256, paint(false), { repeat: [1, 1], aniso: 8 }),
    emissiveMap: canvasTex(256, 256, paint(true), { repeat: [1, 1], aniso: 8 }),
  };
}

function bladeSign(text, color) {
  const tex = canvasTex(128, 512, (c) => {
    c.fillStyle = 'rgba(10,8,20,0.92)';
    c.fillRect(0, 0, 128, 512);
    c.strokeStyle = color;
    c.lineWidth = 8;
    c.shadowColor = color;
    c.shadowBlur = 18;
    c.strokeRect(10, 10, 108, 492);
    c.fillStyle = '#ffffff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const step = 472 / text.length, fs = Math.min(84, step * 0.9);
    c.font = `900 ${fs}px system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif`;
    [...text].forEach((ch, i) => {
      c.shadowBlur = 22;
      c.fillStyle = color;
      c.fillText(ch, 64, 20 + step * (i + 0.5));
      c.shadowBlur = 0;
      c.fillStyle = 'rgba(255,255,255,0.85)';
      c.fillText(ch, 64, 20 + step * (i + 0.5));
    });
  });
  return new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 6),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false }),
  );
}

function buildCity() {
  const g = new THREE.Group(), R = rng(21);
  g.add(sky({ top: 0x070b26, horizon: 0xd9705a, bottom: 0x1a1426, exp: 0.42 }));
  g.add(stars(350, 5, { minY: 0.25, size: 1.5 }));
  g.add(new THREE.HemisphereLight(0x8f96ff, 0x2a2233, 1.7));
  const dusk = new THREE.DirectionalLight(0xff9e6e, 1.5);
  dusk.position.set(-30, 40, -120);
  const fill = new THREE.DirectionalLight(0x6f86ff, 0.9);
  fill.position.set(20, 60, 50);
  g.add(dusk, fill);
  g.add(glow(0xff8a5a, 700, -120, 20, -900, 0.55));

  const vc = new THREE.MeshLambertMaterial({ vertexColors: true });

  // дорога, тротуары, разметка
  const asphalt = canvasTex(256, 256, speckle('#2a2c33', ['#30333b', '#24262c', '#353841'], 3000), { repeat: [3, 140] });
  const road = new THREE.Mesh(flat(new THREE.PlaneGeometry(10, 480)), new THREE.MeshLambertMaterial({ map: asphalt }));
  road.position.z = -170;
  road.renderOrder = GROUND - 1;
  g.add(road);
  g.add(late(new THREE.Mesh(flat(new THREE.PlaneGeometry(900, 900)).translate(0, -0.05, -100), new THREE.MeshLambertMaterial({ color: 0x1c1d24 })), GROUND));
  g.add(new THREE.Mesh(merge([-1, 1].map((s) => part(new THREE.BoxGeometry(4.5, 0.18, 480), { x: s * 7.25, y: 0.09, z: -170, color: 0x70757f }))), vc));
  const marks = [];
  for (let z = 60; z > -400; z -= 6) if (z > 4 || z < -10) marks.push({ x: 0, y: 0.012, z, sz: 2.4, sx: 0.16 });
  for (let x = -4.5; x <= 4.5; x += 1) marks.push({ x, y: 0.012, z: -6.5, sx: 0.55, sz: 3 });
  g.add(instanced(new THREE.BoxGeometry(1, 0.02, 1), decal({ color: 0xcfd2d8 }), marks));

  // здания: три варианта фасадов, каждый склеен в один меш
  const variants = [
    windowTextures(R, '#2a2f3d', 0.34),
    windowTextures(R, '#3a3340', 0.28),
    windowTextures(R, '#25323a', 0.42),
  ];
  const bparts = [[], [], []], fronts = [];
  const addBuilding = (x, z, sx, h, sz) => bparts[(R() * 3) | 0].push(part(boxUV(sx, h, sz, 16, 24), { x, z }));
  for (const s of [-1, 1]) {
    let z = 44;
    while (z > -210) {
      const w = 10 + R() * 14, d = 14 + R() * 10, h = 14 + R() * R() * 62;
      addBuilding(s * (9.5 + d / 2), z - w / 2, d, h, w);
      fronts.push(part(boxUV(0.3, 3.5, w - 0.8, 8, 3.5, false), { x: s * 9.45, z: z - w / 2 }));
      z -= w + (R() < 0.22 ? 5 + R() * 4 : 0.3);
    }
    for (let i = 0; i < 20; i++) { // второй ряд — высотки
      const w = 16 + R() * 14;
      addBuilding(s * (42 + R() * 80), 70 - R() * 300, w, 50 + R() * 110, w);
    }
  }
  for (let x = -70; x <= 70; x += 24) { // замыкаем перспективу спереди и сзади
    if (Math.abs(x) > 14) addBuilding(x + R() * 6, -235, 22, 40 + R() * 80, 22);
    addBuilding(x + R() * 6, 62, 22, 20 + R() * 30, 20);
  }
  variants.forEach((v, i) => {
    g.add(new THREE.Mesh(merge(bparts[i]), new THREE.MeshLambertMaterial({
      map: v.map, emissiveMap: v.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.15,
    })));
  });

  // витрины первых этажей
  const shopTex = canvasTex(256, 128, (c) => {
    c.fillStyle = '#15171d';
    c.fillRect(0, 0, 256, 128);
    const cols = ['#ffe2a0', '#fff4d6', '#a8ecff', '#ffb0e0', '#ffd27a', '#d8ffd0'];
    for (let i = 0; i < 4; i++) {
      const gr = c.createLinearGradient(0, 30, 0, 118);
      const col = cols[(R() * cols.length) | 0];
      gr.addColorStop(0, col);
      gr.addColorStop(1, '#6a5a48');
      c.fillStyle = gr;
      c.fillRect(i * 64 + 6, 34, 52, 84);
      c.fillStyle = ['#c2334d', '#2f7fd0', '#e0a020', '#2aa070'][i];
      c.fillRect(i * 64 + 2, 8, 60, 20);
    }
  }, { repeat: [1, 1], aniso: 8 });
  g.add(new THREE.Mesh(merge(fronts), new THREE.MeshBasicMaterial({ map: shopTex, toneMapped: false })));

  // телебашня в конце проспекта
  const tower = new THREE.Mesh(merge([
    part(new THREE.CylinderGeometry(6, 13, 120, 10), { y: 60, color: 0x232838 }),
    part(new THREE.CylinderGeometry(15, 10, 14, 14), { y: 126, color: 0x39415c }),
    part(new THREE.CylinderGeometry(15.5, 15.5, 2.5, 14), { y: 127, color: 0xffd98a }),
    part(new THREE.CylinderGeometry(4, 6, 30, 8), { y: 148, color: 0x232838 }),
    part(new THREE.ConeGeometry(2.4, 70, 8), { y: 198, color: 0x2c3247 }),
  ]), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x1a1f33 }));
  tower.position.set(0, 0, -250);
  g.add(tower);
  const beacon = glow(0xff3030, 26, 0, 234, -250);
  g.add(beacon);

  // фонари
  const lampGeo = merge([
    part(new THREE.CylinderGeometry(0.07, 0.1, 6, 6), { y: 3, color: 0x2a2d36 }),
    part(new THREE.BoxGeometry(1.5, 0.07, 0.07), { x: 0.72, y: 5.95, color: 0x2a2d36 }),
    part(new THREE.BoxGeometry(0.55, 0.09, 0.24), { x: 1.35, y: 5.9, color: 0x3a3e4a }),
  ]);
  const lamps = [], bulbs = [], pools = [];
  const glowPos = [];
  for (let z = 10; z > -230; z -= 20) {
    for (const s of [-1, 1]) {
      lamps.push({ x: s * 5.5, z, ry: s > 0 ? PI : 0 });
      const bx = s * 4.15;
      bulbs.push({ x: bx, y: 5.82, z });
      pools.push({ x: bx, y: 0.03, z, s: 5.5 });
      glowPos.push(bx, 5.8, z);
    }
  }
  g.add(instanced(lampGeo, vc, lamps));
  g.add(instanced(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe9b8, toneMapped: false }), bulbs));
  g.add(instanced(flat(new THREE.CircleGeometry(1, 20)), decal({
    map: glowTex(), color: 0xffb060, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false,
  }, THREE.MeshBasicMaterial), pools));
  const halo = new THREE.BufferGeometry();
  halo.setAttribute('position', new THREE.Float32BufferAttribute(glowPos, 3));
  g.add(new THREE.Points(halo, new THREE.PointsMaterial({
    map: glowTex(), color: 0xffc070, size: 3.4, sizeAttenuation: true, transparent: true, opacity: 0.75,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  })));

  // припаркованные машины
  const wheel = () => new THREE.CylinderGeometry(0.33, 0.33, 0.24, 10);
  const car = merge([
    part(new THREE.BoxGeometry(1.8, 0.62, 4.3), { y: 0.62, color: 0xffffff }),
    part(new THREE.BoxGeometry(1.62, 0.56, 2.3), { y: 1.2, z: 0.15, color: 0x2a3038 }),
    ...[[-0.9, 1.4], [0.9, 1.4], [-0.9, -1.4], [0.9, -1.4]].map(([x, z]) => part(wheel(), { x, y: 0.33, z, rz: PI / 2, color: 0x16171a })),
  ]);
  const carColors = [0xc0392b, 0x2f6fb0, 0xe8e8e8, 0x2c2f36, 0xd9a520, 0x3a8f6a, 0x8a8f99];
  const cars = [];
  for (const s of [-1, 1]) {
    for (let z = -14 - R() * 6; z > -200; z -= 6.5 + R() * 14) {
      cars.push({ x: s * 3.95, z, ry: s > 0 ? 0 : PI, color: carColors[(R() * carColors.length) | 0] });
    }
  }
  g.add(instanced(car, vc, cars));

  // светофоры у перехода
  const tl = merge([
    part(new THREE.CylinderGeometry(0.06, 0.08, 3.4, 6), { y: 1.7, color: 0x2a2d36 }),
    part(new THREE.BoxGeometry(0.32, 0.9, 0.28), { y: 3.6, color: 0x15171c }),
  ]);
  g.add(instanced(tl, vc, [{ x: -5.25, z: -8.4 }, { x: 5.25, z: -8.4 }]));
  const lights = [];
  for (const x of [-5.25, 5.25]) {
    lights.push({ x, y: 3.88, z: -8.25, color: 0xff3020 }, { x, y: 3.6, z: -8.25, color: 0x3a3000 }, { x, y: 3.32, z: -8.25, color: 0x003a12 });
  }
  g.add(instanced(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), lights));

  // неоновые вывески-«флажки» на фасадах
  const words = ['CAFE', 'FILM', 'HOTEL', 'BAR', 'PIZZA', 'BOOKS', 'OPERA', 'FLORA', 'MUSEUM', 'TEA'];
  const neon = ['#ff3df2', '#3df2ff', '#ffe93d', '#5dff7a', '#ff7a3d'];
  const signs = [];
  words.forEach((w, i) => {
    const s = i % 2 ? 1 : -1;
    const sign = bladeSign(w, neon[i % neon.length]);
    sign.position.set(s * 8.55, 7.2 + R() * 3.5, -12 - i * 11 - R() * 4);
    g.add(sign);
    signs.push(sign);
  });
  signs[3].material.transparent = true;

  return {
    group: g,
    fog: new THREE.Fog(0x2a1f45, 60, 440),
    background: 0x0a0d24,
    gravity: 7,
    palette: [0x00f0ff, 0xff4fd8, 0xfff05a, 0x7dff6b, 0xff8a33],
    update(dt, t) {
      beacon.material.opacity = Math.sin(t * 2.2) > 0.2 ? 1 : 0.12;
      // одна вывеска барахлит
      signs[3].material.opacity = Math.sin(t * 31) * Math.sin(t * 7.3) > 0.55 ? 0.35 : 1;
    },
  };
}

// =============================================================== ЛУНА

function buildMoon() {
  const g = new THREE.Group(), R = rng(42);
  g.add(stars(2600, 9, { size: 1.6 }));

  const sunDir = new THREE.Vector3(0.75, 0.5, 0.42).normalize();
  const sun = new THREE.DirectionalLight(0xffffff, 4.6);
  sun.position.copy(sunDir).multiplyScalar(100);
  g.add(sun);
  g.add(new THREE.HemisphereLight(0x8fb4ff, 0x30302c, 0.5)); // отражённый свет Земли и грунта
  g.add(glow(0xffffff, 150, sunDir.x * 880, sunDir.y * 880, sunDir.z * 880));
  g.add(glow(0xfff2d0, 520, sunDir.x * 880, sunDir.y * 880, sunDir.z * 880, 0.35));

  // рельеф: холмы + кратеры, ровная площадка вокруг игрока и коридора
  const craters = [];
  for (let i = 0; i < 70; i++) {
    const r = 3 + R() * R() * 22, x = (R() * 2 - 1) * 210, z = (R() * 2 - 1) * 210;
    if (Math.abs(x) < 7 + r * 1.6 && z < 16 + r && z > -80) continue;
    craters.push({ x, z, r, d: r * 0.2 });
  }
  const height = (x, z) => {
    const k = Math.min(1, smoothstep(4, 13, Math.abs(x)) + smoothstep(58, 90, -z) + smoothstep(9, 22, z));
    let h = (fbm2(x * 0.018 + 10, z * 0.018, 4) - 0.5) * 8 + (fbm2(x * 0.12, z * 0.12 + 4, 3) - 0.5) * 0.5;
    for (const c of craters) {
      const dd = Math.hypot(x - c.x, z - c.z) / c.r;
      if (dd > 1.8) continue;
      const rim = Math.exp(-(((dd - 1) / 0.24) ** 2)) * c.d * 0.4;
      h += rim - (dd < 1 ? c.d * (1 - dd * dd) : 0);
    }
    return h * k - (x * x + z * z) / 24000; // лёгкая кривизна — близкий лунный горизонт
  };
  const tone = (x, z, c) => {
    const v = 0.56 + (fbm2(x * 0.05, z * 0.05 + 30, 3) - 0.5) * 0.3 - smoothstep(0.55, 0.7, fbm2(x * 0.006 + 3, z * 0.006, 3)) * 0.14;
    c[0] = v; c[1] = v; c[2] = v * 1.03;
  };
  const regolith = canvasTex(256, 256, (c) => {
    speckle('#a2a2a2', ['#8e8e8e', '#b4b4b4', '#989898', '#c0c0c0', '#7c7c7c'], 5000, 256, 2)(c);
    const Rr = rng(3);
    for (let i = 0; i < 26; i++) { // мелкие кратеры
      const x = Rr() * 256, y = Rr() * 256, r = 2 + Rr() * Rr() * 9;
      c.fillStyle = 'rgba(70,70,70,0.28)';
      c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
      c.strokeStyle = 'rgba(215,215,215,0.4)';
      c.lineWidth = 1.5;
      c.beginPath(); c.arc(x, y, r, 3.6, 6.2); c.stroke();
    }
  }, { repeat: [1, 1], aniso: 8 });
  // чуть светлее единицы: прежний шероховатый MeshStandardMaterial добавлял к цвету грунта слабый белёсый отсвет
  const soil = new THREE.MeshLambertMaterial({ map: regolith, vertexColors: true });
  soil.color.setRGB(1.055, 1.055, 1.055);
  g.add(tiles(terrain(620, 190, height, tone, 7), 190, soil));

  // камни
  const rocks = [];
  for (let i = 0; i < 150; i++) {
    const x = (R() * 2 - 1) * 110, z = 30 - R() * 170;
    if (Math.abs(x) < 3.6) continue;
    const s = 0.12 + R() * R() * 1.5;
    rocks.push({ x, y: height(x, z) + s * 0.25, z, sx: s * (0.7 + R() * 0.7), sy: s * (0.5 + R() * 0.5), sz: s * (0.7 + R() * 0.7), rx: R() * 6, ry: R() * 6, color: new THREE.Color().setHSL(0, 0, 0.45 + R() * 0.3).getHex() });
  }
  g.add(instanced(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ flatShading: true }), rocks));

  // сглаженные лунные горы на горизонте
  const hills = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * PI * 2 + R() * 0.5, d = 170 + R() * 60;
    hills.push({ x: Math.cos(a) * d, y: -d * d / 24000 - 4, z: Math.sin(a) * d, sx: 50 + R() * 50, sy: 12 + R() * 18, sz: 40 + R() * 40, ry: R() * 3, color: 0x8e8e92 });
  }
  g.add(instanced(new THREE.IcosahedronGeometry(1, 3), new THREE.MeshLambertMaterial(), hills));

  // Земля над горизонтом
  const earth = makeEarth(62, sunDir);
  earth.position.set(-0.42, 0.42, -1).normalize().multiplyScalar(640);
  earth.rotation.set(0.25, 0, -0.41); // наклон оси
  earth.userData.globe.rotation.y = 4.4; // на старте видны Африка и Европа
  g.add(earth);

  // посадочный модуль
  const GOLD = 0xd0a640, GREY = 0xc2c6ce, DARK = 0x2c2e34;
  const lp = [
    part(new THREE.CylinderGeometry(2.1, 2.1, 1.3, 8), { y: 2.0, color: GOLD }),
    part(new THREE.ConeGeometry(0.75, 0.9, 12, 1, true), { y: 1.0, color: DARK }),
    part(new THREE.CylinderGeometry(1.25, 1.65, 1.5, 8), { y: 3.4, ry: PI / 8, color: GREY }),
    part(new THREE.BoxGeometry(1.3, 0.7, 1.3), { y: 4.45, color: GREY }),
    part(new THREE.BoxGeometry(0.7, 0.8, 0.06), { y: 3.35, z: 1.42, color: DARK }),
    part(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 5), { x: 0.5, y: 5.3, z: -0.3, color: GREY }),
    part(new THREE.ConeGeometry(0.55, 0.3, 14, 1, true), { x: 0.5, y: 5.95, z: -0.3, rx: PI, color: GREY }),
  ];
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + (i * PI) / 2;
    lp.push(part(part(new THREE.CylinderGeometry(0.07, 0.07, 2.25, 6), { x: 2.6, y: 0.95, rz: 0.72, color: GREY }), { ry: a }));
    lp.push(part(part(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 6), { x: 2.5, y: 1.55, rz: 1.25, color: GOLD }), { ry: a }));
    lp.push(part(part(new THREE.CylinderGeometry(0.5, 0.5, 0.09, 12), { x: 3.33, y: 0.05, color: GOLD }), { ry: a }));
  }
  const lander = new THREE.Mesh(merge(lp), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1, flatShading: true, side: THREE.DoubleSide }));
  lander.position.set(9.5, height(9.5, -19), -19);
  lander.rotation.y = 0.5;
  g.add(lander);

  // флаг (на Луне ветра нет — висит неподвижно на перекладине)
  const flag = new THREE.Group();
  flag.add(new THREE.Mesh(merge([
    part(new THREE.CylinderGeometry(0.025, 0.025, 2.5, 6), { y: 1.25, color: GREY }),
    part(new THREE.CylinderGeometry(0.015, 0.015, 1.2, 5), { x: 0.6, y: 2.46, rz: PI / 2, color: GREY }),
  ]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })));
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.72), new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide, roughness: 0.9,
    map: canvasTex(256, 160, (c) => {
      c.fillStyle = '#15346e'; c.fillRect(0, 0, 256, 160);
      c.fillStyle = '#ff7a2a'; c.fillRect(0, 118, 256, 42);
      c.strokeStyle = '#fff'; c.lineWidth = 9;
      c.beginPath(); c.arc(128, 62, 36, 0, 7); c.stroke();
      c.fillStyle = '#fff'; c.font = '900 40px system-ui, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('VR', 128, 64);
    }),
  }));
  cloth.position.set(0.6, 2.08, 0);
  flag.add(cloth);
  flag.position.set(-5.4, height(-5.4, -10), -10);
  flag.rotation.y = 0.3;
  g.add(flag);

  return {
    group: g,
    fog: null,
    background: 0x000000,
    gravity: 1.62,
    palette: [0xff5a3c, 0x3cf2ff, 0xffe14d, 0xb46bff, 0x6bff8a],
    update(dt) {
      earth.userData.globe.rotation.y += dt * 0.012;
    },
  };
}

// =============================================================== КАНЬОН

function buildDesert() {
  const g = new THREE.Group(), R = rng(63);
  g.add(sky({ top: 0x2a2f7a, horizon: 0xffb061, bottom: 0xc98a55, exp: 0.45 }));
  g.add(stars(200, 4, { minY: 0.45, size: 1.4 }));
  g.add(new THREE.HemisphereLight(0xffc9a0, 0x8a5030, 2.3));
  const sunPos = new THREE.Vector3(-210, 62, -850);
  const sun = new THREE.DirectionalLight(0xffa860, 2.6);
  sun.position.copy(sunPos);
  g.add(sun);
  g.add(glow(0xfff0c0, 150, sunPos.x, sunPos.y, sunPos.z));
  g.add(glow(0xffb060, 620, sunPos.x, sunPos.y, sunPos.z, 0.6));

  // песок с дюнами, ровный у дороги
  const height = (x, z) => {
    const k = smoothstep(6, 34, Math.abs(x));
    return ((fbm2(x * 0.011, z * 0.011 + 5, 4) - 0.45) * 16 + (fbm2(x * 0.06, z * 0.06, 2) - 0.5) * 1.2) * k;
  };
  const tone = (x, z, c) => {
    const v = 0.88 + (fbm2(x * 0.04 + 8, z * 0.04, 3) - 0.5) * 0.35;
    c[0] = 0.86 * v; c[1] = 0.63 * v; c[2] = 0.4 * v;
  };
  const sandTex = canvasTex(256, 256, speckle('#f2e6d4', ['#e6d6be', '#fff4e2', '#dccab0'], 3600, 256, 2), { repeat: [1, 1] });
  g.add(tiles(terrain(1500, 150, height, tone, 9), 150, new THREE.MeshLambertMaterial({ map: sandTex, vertexColors: true })));

  // старое шоссе
  const asphalt = canvasTex(256, 256, speckle('#3b3733', ['#44403b', '#33302c', '#4a453f'], 3000), { repeat: [2, 260] });
  const road = new THREE.Mesh(flat(new THREE.PlaneGeometry(7.6, 1100)), decal({ map: asphalt }));
  road.position.set(0, 0.02, -420);
  road.renderOrder = GROUND - 1;
  g.add(road);
  const marks = [];
  for (let z = 60; z > -700; z -= 9) marks.push({ x: 0, y: 0.03, z, sx: 0.16, sz: 3.2, color: 0xe0b020 });
  for (const s of [-1, 1]) marks.push({ x: s * 3.5, y: 0.03, z: -420, sx: 0.12, sz: 1100, color: 0xd8d2c4 });
  g.add(instanced(new THREE.BoxGeometry(1, 0.02, 1), decal({}), marks));

  // столовые горы и останцы
  const mesaGeo = merge([
    part(new THREE.CylinderGeometry(1.0, 1.3, 0.42, 9), { y: 0.21, color: 0x8f4326 }),
    part(new THREE.CylinderGeometry(0.8, 0.96, 0.36, 9), { y: 0.6, ry: 0.4, color: 0xa9512c }),
    part(new THREE.CylinderGeometry(0.66, 0.76, 0.3, 9), { y: 0.93, ry: 0.9, color: 0xbd6236 }),
    part(new THREE.CylinderGeometry(0.6, 0.66, 0.06, 9), { y: 1.11, ry: 0.2, color: 0xd07a48 }),
  ]);
  const mesas = [];
  for (let i = 0; i < 34; i++) {
    const side = R() < 0.5 ? -1 : 1, x = side * (75 + R() * 330), z = 140 - R() * 720;
    const butte = R() < 0.3, w = butte ? 9 + R() * 12 : 34 + R() * 60;
    mesas.push({ x, y: -3, z, sx: w, sz: w * (0.7 + R() * 0.6), sy: (butte ? 55 : 38) + R() * 60, ry: R() * 6, color: new THREE.Color().setHSL(0.04, 0.1, 0.8 + R() * 0.2).getHex() });
  }
  g.add(instanced(mesaGeo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), mesas));

  // кактусы-сагуаро
  const cyl = (r, h) => new THREE.CylinderGeometry(r, r, h, 8);
  const cap = (r) => new THREE.SphereGeometry(r, 8, 6);
  const G1 = 0x3f7a3c, G2 = 0x4a8a45;
  const cactus = merge([
    part(new THREE.CylinderGeometry(0.24, 0.28, 3.2, 8), { y: 1.6, color: G1 }), part(cap(0.24), { y: 3.2, color: G1 }),
    part(cyl(0.14, 0.75), { x: 0.5, y: 1.75, rz: PI / 2, color: G2 }), part(cyl(0.14, 1.1), { x: 0.86, y: 2.3, color: G2 }), part(cap(0.14), { x: 0.86, y: 2.85, color: G2 }),
    part(cyl(0.13, 0.7), { x: -0.48, y: 1.2, rz: PI / 2, color: G2 }), part(cyl(0.13, 0.85), { x: -0.82, y: 1.62, color: G2 }), part(cap(0.13), { x: -0.82, y: 2.05, color: G2 }),
  ]);
  const cacti = [], rocks = [], scrub = [];
  for (let i = 0; i < 60; i++) {
    const x = (R() < 0.5 ? -1 : 1) * (7 + R() * R() * 120), z = 30 - R() * 260;
    cacti.push({ x, y: height(x, z) - 0.1, z, s: 0.8 + R() * 0.9, ry: R() * 6 });
  }
  for (let i = 0; i < 130; i++) {
    const x = (R() < 0.5 ? -1 : 1) * (4.6 + R() * 110), z = 30 - R() * 240, s = 0.15 + R() * R() * 1.6;
    rocks.push({ x, y: height(x, z) + s * 0.2, z, sx: s, sy: s * 0.6, sz: s * (0.7 + R() * 0.6), ry: R() * 6, rx: R(), color: [0xa35a34, 0x8c4a2c, 0xb87248][(R() * 3) | 0] });
    const bx = (R() < 0.5 ? -1 : 1) * (4.6 + R() * 90), bz = 30 - R() * 240;
    scrub.push({ x: bx, y: height(bx, bz) + 0.2, z: bz, sx: 0.4 + R() * 0.5, sy: 0.3 + R() * 0.25, sz: 0.4 + R() * 0.5, ry: R() * 6, color: [0x9a8a4a, 0x7f8446, 0xb09a58][(R() * 3) | 0] });
  }
  const lam = (p) => new THREE.MeshLambertMaterial({ flatShading: true, ...p });
  g.add(instanced(cactus, lam({ vertexColors: true, flatShading: false }), cacti));
  g.add(instanced(new THREE.DodecahedronGeometry(1, 0), lam({}), rocks));
  g.add(instanced(new THREE.IcosahedronGeometry(1, 0), lam({}), scrub));

  // телеграфные столбы с провисшими проводами
  const pole = merge([
    part(new THREE.CylinderGeometry(0.09, 0.12, 7.2, 6), { y: 3.6, color: 0x4a3524 }),
    part(new THREE.BoxGeometry(2, 0.11, 0.11), { y: 6.6, color: 0x4a3524 }),
  ]);
  const poles = [], wire = [];
  const STEP = 28, PX = -6.8;
  for (let z = 30; z > -420; z -= STEP) {
    poles.push({ x: PX, z });
    for (const dx of [-0.9, 0.9]) {
      for (let k = 0; k < 6; k++) {
        const a = k / 6, b = (k + 1) / 6, sag = (u) => 6.68 - Math.sin(u * PI) * 0.7;
        wire.push(PX + dx, sag(a), z - a * STEP, PX + dx, sag(b), z - b * STEP);
      }
    }
  }
  g.add(instanced(pole, new THREE.MeshLambertMaterial({ vertexColors: true }), poles));
  const wires = new THREE.BufferGeometry();
  wires.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  g.add(new THREE.LineSegments(wires, new THREE.LineBasicMaterial({ color: 0x2a1c12 })));

  return {
    group: g,
    fog: new THREE.Fog(0xf2a56a, 90, 720),
    background: 0xffb061,
    gravity: 7,
    palette: [0x18d6ff, 0x7b5cff, 0xff3b8e, 0x3dff9a, 0xffffff],
    update() {},
  };
}

// =============================================================== НЕОН

function buildNeon() {
  const g = new THREE.Group(), R = rng(88);
  g.add(sky({ top: 0x04010d, horizon: 0x5a0f6e, bottom: 0x0a0214, exp: 0.38 }));
  g.add(stars(900, 12, { minY: 0.08, size: 1.6 }));
  g.add(new THREE.AmbientLight(0xb090ff, 1.7));
  const l1 = new THREE.DirectionalLight(0xff70d0, 2.0);
  l1.position.set(0, 50, -100);
  const l2 = new THREE.DirectionalLight(0x50d0ff, 1.6);
  l2.position.set(0, 30, 60);
  g.add(l1, l2);

  // полосатое солнце
  const sunTex = canvasTex(512, 512, (c) => {
    const gr = c.createLinearGradient(0, 40, 0, 472);
    gr.addColorStop(0, '#fff46b');
    gr.addColorStop(0.45, '#ff9a3d');
    gr.addColorStop(1, '#ff2fa0');
    c.fillStyle = gr;
    c.beginPath();
    c.arc(256, 256, 216, 0, 7);
    c.fill();
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 8; i++) c.fillRect(0, 262 + i * 27, 512, 4 + i * 2.6);
  });
  const sunDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(330, 330),
    new THREE.MeshBasicMaterial({ map: sunTex, transparent: true, fog: false, depthWrite: false, toneMapped: false }),
  );
  sunDisc.position.set(0, 78, -800);
  g.add(glow(0xff3fa8, 900, 0, 70, -810, 0.5));
  g.add(sunDisc);

  // бегущая сетка
  const gridMat = new THREE.ShaderMaterial({
    uniforms: {
      t: { value: 0 },
      line: { value: new THREE.Color(0xff3df2) },
      base: { value: new THREE.Color(0x07020f) },
      far: { value: new THREE.Color(0x4a0d5e) },
    },
    vertexShader: /* glsl */`
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform float t; uniform vec3 line; uniform vec3 base; uniform vec3 far;
      varying vec3 vW;
      void main() {
        vec2 p = vec2(vW.x, vW.z - t * 7.0) / 4.0;
        vec2 gr = abs(fract(p - 0.5) - 0.5) / (fwidth(p) * 1.6);
        float l = 1.0 - min(min(gr.x, gr.y), 1.0);
        float d = length(vW.xz);
        vec3 c = mix(base, line, l * (0.25 + 0.75 * exp(-d * 0.01)));
        c = mix(c, far, 1.0 - exp(-d * 0.0035));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  g.add(late(new THREE.Mesh(flat(new THREE.PlaneGeometry(1800, 1800)), gridMat), GROUND));

  // каркасные горы по бокам
  const fillMat = new THREE.MeshBasicMaterial({ color: 0x0b0220, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const wireMat = new THREE.LineBasicMaterial({ color: 0x25e0ff, transparent: true, opacity: 0.85 });
  for (const s of [-1, 1]) {
    const geo = flat(new THREE.PlaneGeometry(260, 900, 20, 64));
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i) * s + 130; // 0 у дороги → 260 снаружи
      const z = pos.getZ(i);
      const n = Math.abs(fbm2(lx * 0.035 + (s > 0 ? 40 : 0), z * 0.035, 3) - 0.5) * 2;
      pos.setY(i, Math.pow(smoothstep(0, 90, lx), 1.3) * (6 + n * 90));
    }
    const ridge = new THREE.Group();
    ridge.add(new THREE.Mesh(geo, fillMat), new THREE.LineSegments(new THREE.WireframeGeometry(geo), wireMat));
    ridge.position.set(s * (24 + 130), -0.05, -330);
    g.add(ridge);
  }

  // светящиеся обелиски вдоль трассы
  const box = new THREE.BoxGeometry(0.7, 8, 0.7);
  const edges = new THREE.EdgesGeometry(box).attributes.position.array;
  const obelisks = [], lpos = [], lcol = [];
  const cA = new THREE.Color(0x25e0ff), cB = new THREE.Color(0xff3df2);
  let n = 0;
  for (let z = -8; z > -330; z -= 24) {
    for (const s of [-1, 1]) {
      obelisks.push({ x: s * 8, y: 4, z });
      const c = n++ % 2 ? cA : cB;
      for (let i = 0; i < edges.length; i += 3) {
        lpos.push(edges[i] + s * 8, edges[i + 1] + 4, edges[i + 2] + z);
        lcol.push(c.r, c.g, c.b);
      }
    }
    n++;
  }
  g.add(instanced(box, new THREE.MeshBasicMaterial({ color: 0x12052a }), obelisks));
  const og = new THREE.BufferGeometry();
  og.setAttribute('position', new THREE.Float32BufferAttribute(lpos, 3));
  og.setAttribute('color', new THREE.Float32BufferAttribute(lcol, 3));
  g.add(new THREE.LineSegments(og, new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false })));

  // парящие каркасные фигуры
  const floaters = [];
  const shapes = [new THREE.OctahedronGeometry(11), new THREE.TetrahedronGeometry(13), new THREE.IcosahedronGeometry(10, 0), new THREE.TorusGeometry(9, 3, 6, 10)];
  for (let i = 0; i < 9; i++) {
    const s = i % 2 ? 1 : -1;
    const m = new THREE.LineSegments(
      new THREE.EdgesGeometry(shapes[i % shapes.length]),
      new THREE.LineBasicMaterial({ color: [0xff3df2, 0x25e0ff, 0xfff46b][i % 3], toneMapped: false }),
    );
    m.position.set(s * (45 + R() * 90), 34 + R() * 50, -60 - R() * 320);
    m.userData.spin = [(R() - 0.5) * 0.5, (R() - 0.5) * 0.5];
    g.add(m);
    floaters.push(m);
  }

  return {
    group: g,
    fog: new THREE.Fog(0x2a0840, 80, 560),
    background: 0x04010d,
    gravity: 5,
    palette: [0xfff23d, 0x3dffb0, 0xffffff, 0xff8a1e, 0x48a8ff],
    update(dt, t) {
      gridMat.uniforms.t.value = t;
      for (const f of floaters) {
        f.rotation.x += f.userData.spin[0] * dt;
        f.rotation.y += f.userData.spin[1] * dt;
      }
    },
  };
}

// ---------------------------------------------------------------------------

export const ENVS = [
  {
    id: 'park', name: 'Park', short: 'Park', desc: 'A sunny alley, a fountain and trees',
    thumb: 'linear-gradient(180deg,#2e7fdb 0%,#cbe8ff 52%,#4f9b3f 53%,#3f8433 100%)', build: buildPark,
  },
  {
    id: 'city', name: 'Downtown', short: 'City', desc: 'An evening avenue full of lights',
    thumb: 'linear-gradient(180deg,#070b26 0%,#6b3a6e 45%,#d9705a 60%,#2a2c33 61%,#15161b 100%)', build: buildCity,
  },
  {
    id: 'moon', name: 'Moon', short: 'Moon', desc: 'Craters, a lander and Earth in the sky',
    thumb: 'radial-gradient(circle at 28% 30%,#3f8fe0 0 9%,#1c3f8a 10% 12%,transparent 13%),linear-gradient(180deg,#000 0%,#05060a 58%,#9a9a9e 59%,#6c6c70 100%)', build: buildMoon,
  },
  {
    id: 'desert', name: 'Canyon', short: 'Canyon', desc: 'Sunset over a desert highway',
    thumb: 'linear-gradient(180deg,#2a2f7a 0%,#ffb061 55%,#d9a066 56%,#a35a34 100%)', build: buildDesert,
  },
  {
    id: 'neon', name: 'Neon', short: 'Neon', desc: 'A retro grid and a striped sun',
    thumb: 'radial-gradient(circle at 50% 56%,#fff46b 0 14%,#ff2fa0 22%,transparent 23%),linear-gradient(180deg,#04010d 0%,#5a0f6e 56%,#12052a 57%,#07020f 100%)', build: buildNeon,
  },
];
