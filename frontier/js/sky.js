import * as THREE from 'three';
import { sky as skyDome, stars, glow } from '../../engine/js/scenery.js';
import { clamp, lerp, smoothstep } from '../../engine/js/util.js';
import { SIDE } from './world.js';

// Небо и время суток. Сутки — 15 минут: 10 минут день, 5 минут ночь. От времени зависят цвет купола,
// солнце и луна, звёзды, туман и цвет света неба в материале мира (uniform uSky) — блоки не трогаются.
// Под землёй туман чернеет и подходит ближе: дальние стены пещеры тонут в темноте.

export const DAY = 600, NIGHT = 300, CYCLE = DAY + NIGHT;

const C = (h) => new THREE.Color(h);
const NIGHT_TOP = C(0x04060e), NIGHT_HOR = C(0x0d1626), DAY_TOP = C(0x3a86d8), DAY_HOR = C(0xb5d8f5);
const SET_TOP = C(0x39457a), SET_HOR = C(0xff8f4a);
const SUN_DAY = C(0xffffff), SUN_SET = C(0xffb070), MOONLIGHT = C(0x1b2238), WATER_FOG = C(0x0c3a55);
const HAZE = C(0x93a044);       // ядовитая дымка топей
const RIME = C(0xc8dcec);       // морозная мгла плато
const STORM = C(0x8a5cff), STORM_TOP = C(0x2ee6a8);      // магнитная буря: фиолетовый горизонт, зелёное зарево
const _a = new THREE.Color(), _b = new THREE.Color(), _dir = new THREE.Vector3();

export class Sky {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.time = DAY * 0.2;        // утро
    this.day = 1;                 // 0 — ночь, 1 — день
    this.lum = 1;                 // яркость света неба, 0..1 — для освещения врагов и вещей
    this.elev = 0;
    this.under = 0;               // 0 — под открытым небом, 1 — глубоко под землёй
    this.far = 80;
    this.haze = 0;                // 0..1 — дымка топей: небо и туман желтеют, видно ближе (ставит игра)
    this.frost = 0;               // 0..1 — морозная мгла плато: небо и туман белеют, туман начинается ближе
    this.storm = 0;               // 0..1 — магнитная буря (events.js): небо в сполохах
    this.group = new THREE.Group();
    scene.add(this.group);
    this.dome = skyDome({ top: 0x3a86d8, horizon: 0xb5d8f5, bottom: 0x6f8fa8 });
    this.dome.renderOrder = 10;   // после блоков: закрашивается только то небо, что видно (звёзды и солнце прозрачные — они и так позже)
    this.stars = stars(900, 77, { minY: -0.05, size: 1.6 });
    this.stars.material.transparent = true;
    this.sun = glow(0xfff2c0, 230, 0, 0, 0);
    this.moon = glow(0xc8d8ff, 110, 0, 0, 0, 0.9);
    this.group.add(this.dome, this.stars, this.sun, this.moon);
    this.fog = scene.fog = new THREE.Fog(0xb5d8f5, 40, 80);
    this.horizon = new THREE.Color();
  }

  get night() { return this.day < 0.25; }

  // Часы игрового дня: восход в 6:00, закат в 20:00.
  clock() {
    const h = this.time < DAY ? 6 + (this.time / DAY) * 14 : 20 + ((this.time - DAY) / NIGHT) * 10;
    const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 6) * 10;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  // head — мировая позиция головы; under — доля «под землёй»; water — голова под водой;
  // far — на сколько метров видно на поверхности (радиус построенного мира).
  update(dt, head, under, water, far) {
    this.time = (this.time + dt) % CYCLE;
    const p = this.time, day = p < DAY;
    const th = day ? (p / DAY) * Math.PI : ((p - DAY) / NIGHT) * Math.PI;
    const elev = day ? Math.sin(th) : -Math.sin(th) * 0.8;
    this.elev = elev;
    const d = smoothstep(-0.12, 0.3, elev);
    const set = (1 - smoothstep(0, 0.4, Math.abs(elev))) * smoothstep(-0.3, 0, elev);
    this.day = d;
    this.lum = lerp(0.13, 1, d);
    this.under += clamp(under - this.under, -dt * 1.2, dt * 1.2);

    const u = this.dome.material.uniforms;
    // под землёй купол гаснет вместе с туманом: далёкие тёмные секции мира не рисуются, и сквозь них
    // иначе светило бы дневное небо
    const open = 1 - this.under;
    this.horizon.copy(NIGHT_HOR).lerp(DAY_HOR, d).lerp(SET_HOR, set * 0.75);
    const hz = this.haze;
    if (hz > 0) this.horizon.lerp(_a.copy(HAZE).multiplyScalar(0.18 + this.lum * 0.82), hz * 0.8);
    const fz = this.frost;
    if (fz > 0) this.horizon.lerp(_a.copy(RIME).multiplyScalar(0.14 + this.lum * 0.86), fz * 0.7);
    const st = this.storm, wave = 0.75 + 0.25 * Math.sin(this.time * 1.7);
    if (st > 0) this.horizon.lerp(_a.copy(STORM).multiplyScalar(0.3 + this.lum * 0.5), st * 0.7 * wave);
    u.top.value.copy(NIGHT_TOP).lerp(DAY_TOP, d).lerp(SET_TOP, set * 0.6);
    if (hz > 0) u.top.value.lerp(_a.copy(HAZE).multiplyScalar(0.12 + this.lum * 0.6), hz * 0.5);
    if (fz > 0) u.top.value.lerp(_a.copy(RIME).multiplyScalar(0.1 + this.lum * 0.7), fz * 0.35);
    if (st > 0) u.top.value.lerp(_a.copy(STORM_TOP).multiplyScalar(0.35 + this.lum * 0.4), st * 0.8 * wave);
    u.top.value.multiplyScalar(open);
    u.horizon.value.copy(this.horizon).multiplyScalar(open);
    u.bottom.value.copy(this.horizon).multiplyScalar(0.7 * open);
    this.stars.material.opacity = (1 - d) * open;
    this.stars.visible = d < 0.98 && open > 0.02;

    // свет неба: белый днём, тёплый на закате, слабый синий ночью
    this.world.uniforms.uSky.value.copy(MOONLIGHT).lerp(_a.copy(SUN_DAY).lerp(SUN_SET, set * 0.7), d);

    this.group.position.copy(head);
    _dir.set(Math.cos(th), Math.sin(th), 0.3).normalize();
    // боковой свет на блоках: у горизонта светило сбоку не светит — иначе на смене дня и ночи свет прыгал бы
    // с запада на восток
    this.world.setSun(_dir.x, _dir.z, (day ? SIDE.sun : SIDE.moon) * smoothstep(0, 0.22, Math.abs(elev)));
    this.sun.visible = (day || p > CYCLE - 20) && open > 0.1;
    this.moon.visible = !day && open > 0.1;
    (day ? this.sun : this.moon).position.copy(_dir).multiplyScalar(820);
    this.sun.material.color.copy(_b.set(0xfff2c0).lerp(SUN_SET, set));

    const fog = this.fog, un = this.under;
    if (water) {
      fog.color.copy(WATER_FOG).multiplyScalar(0.25 + this.lum * 0.75);
      fog.near = 0.5; fog.far = 16;
    } else {
      fog.color.copy(this.horizon).multiplyScalar(1 - un);
      // в дымке топей видно ближе
      // мгла плато только подтягивает начало тумана: дальность не режет — стрелков надо видеть издалека
      fog.near = lerp(far * 0.55 * (1 - 0.7 * hz) * (1 - 0.25 * fz), 5, un);
      fog.far = lerp(far * (1 - 0.3 * hz), 42, un);
    }
    this.far = far;
  }
}
