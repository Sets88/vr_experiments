import * as THREE from 'three';
import { rng } from './gen.js';

// Текстуры стен, пола и потолка рисуются на холсте — файлов картинок в игре нет.
// Стена — 512 × 768 пикселей на клетку стены (2 × 3 м), пол и потолок — 512 × 512 на клетку (2 × 2 м).
// Тема этажа (THEMES) — это набор из четырёх текстур: стены коридоров, стены комнат, пол, потолок.

const WW = 512, WH = 768, FW = 512;

function tex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

const rgb = (c, k = 1) => `rgb(${Math.min(255, c[0] * k) | 0},${Math.min(255, c[1] * k) | 0},${Math.min(255, c[2] * k) | 0})`;

// мелкая рябь: тёмные и светлые крапинки поверх заливки
function grain(ctx, w, h, R, n = 2600, a = 0.07) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = R() < 0.5 ? `rgba(0,0,0,${a * R()})` : `rgba(255,255,255,${a * 0.7 * R()})`;
    const s = 1 + R() * 5;
    ctx.fillRect(R() * w, R() * h, s, s * (0.5 + R()));
  }
}

// потёки сверху вниз
function stains(ctx, w, h, R, n = 7) {
  for (let i = 0; i < n; i++) {
    const x = R() * w, y = R() * h * 0.5, len = 60 + R() * 260, wd = 6 + R() * 22;
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, `rgba(0,0,0,${0.1 + R() * 0.14})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, wd, len);
  }
}

// плинтус внизу и полоса под потолком — общие для всех стен
function trim(ctx, w, h, base, band) {
  ctx.fillStyle = rgb(base, 0.5);
  ctx.fillRect(0, h - 44, w, 44);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(0, h - 46, w, 3);
  ctx.fillStyle = rgb(base, 0.62);
  ctx.fillRect(0, 0, w, 30);
  if (band) {
    ctx.fillStyle = band;
    ctx.fillRect(0, 196, w, 22);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(0, 218, w, 3);
  }
}

function concrete(base, band, seed) {
  return tex(WW, WH, (ctx, w, h) => {
    const R = rng(seed);
    ctx.fillStyle = rgb(base);
    ctx.fillRect(0, 0, w, h);
    grain(ctx, w, h, R, 3600, 0.08);
    // швы опалубки и отверстия от стяжек
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, 0, 3, h);
    ctx.fillRect(w / 2, 0, 3, h);
    ctx.fillRect(0, h * 0.42, w, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(3, 0, 2, h);
    ctx.fillRect(w / 2 + 3, 0, 2, h);
    for (const x of [64, 192, 320, 448]) {
      for (const y of [120, 420, 620]) {
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, 7);
        ctx.fill();
      }
    }
    stains(ctx, w, h, R);
    trim(ctx, w, h, base, band);
  });
}

function brick(base, mortar, band, seed) {
  return tex(WW, WH, (ctx, w, h) => {
    const R = rng(seed);
    ctx.fillStyle = rgb(mortar);
    ctx.fillRect(0, 0, w, h);
    const bh = 48, bw = 128;
    for (let row = 0, y = 0; y < h; y += bh, row++) {
      for (let x = row & 1 ? -bw / 2 : 0; x < w; x += bw) {
        ctx.fillStyle = rgb(base, 0.78 + R() * 0.42);
        ctx.fillRect(x + 3, y + 3, bw - 6, bh - 6);
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        ctx.fillRect(x + 3, y + 3, bw - 6, 4);
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(x + 3, y + bh - 8, bw - 6, 5);
      }
    }
    grain(ctx, w, h, R, 2600, 0.09);
    stains(ctx, w, h, R, 5);
    trim(ctx, w, h, mortar, band);
  });
}

function metal(base, band, seed, hazard = false) {
  return tex(WW, WH, (ctx, w, h) => {
    const R = rng(seed);
    ctx.fillStyle = rgb(base);
    ctx.fillRect(0, 0, w, h);
    grain(ctx, w, h, R, 1800, 0.05);
    // листы с фаской и заклёпками по углам
    const pw = 256, ph = 256;
    for (let y = 0; y < h; y += ph) {
      for (let x = 0; x < w; x += pw) {
        ctx.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,255,255'},${R() * 0.07})`;
        ctx.fillRect(x, y, pw, ph);
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.lineWidth = 4;
        ctx.strokeRect(x + 2, y + 2, pw - 4, ph - 4);
        ctx.strokeStyle = 'rgba(255,255,255,0.13)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 6, y + 6, pw - 12, ph - 12);
        for (const [i, j] of [[18, 18], [pw - 18, 18], [18, ph - 18], [pw - 18, ph - 18]]) {
          ctx.fillStyle = 'rgba(0,0,0,0.5)';
          ctx.beginPath();
          ctx.arc(x + i, y + j, 5, 0, 7);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.25)';
          ctx.beginPath();
          ctx.arc(x + i - 1, y + j - 1, 2, 0, 7);
          ctx.fill();
        }
      }
    }
    stains(ctx, w, h, R, 4);
    trim(ctx, w, h, base, band);
    if (hazard) {
      // жёлто-чёрная полоса у пола
      for (let x = -40; x < w; x += 64) {
        ctx.fillStyle = '#c9a21c';
        ctx.beginPath();
        ctx.moveTo(x, h - 44);
        ctx.lineTo(x + 32, h - 44);
        ctx.lineTo(x + 64, h - 84);
        ctx.lineTo(x + 32, h - 84);
        ctx.fill();
      }
    }
  });
}

function tiles(base, n, seed, grout = 0.45) {
  return tex(FW, FW, (ctx, w, h) => {
    const R = rng(seed);
    ctx.fillStyle = rgb(base, grout);
    ctx.fillRect(0, 0, w, h);
    const s = w / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        ctx.fillStyle = rgb(base, 0.85 + R() * 0.3);
        ctx.fillRect(x * s + 2, y * s + 2, s - 4, s - 4);
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x * s + 2, y * s + 2, s - 4, 3);
      }
    }
    grain(ctx, w, h, R, 2400, 0.08);
  });
}

function grating(base, seed) {
  return tex(FW, FW, (ctx, w, h) => {
    const R = rng(seed);
    ctx.fillStyle = rgb(base);
    ctx.fillRect(0, 0, w, h);
    grain(ctx, w, h, R, 1500, 0.06);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let y = 16; y < h; y += 32) for (let x = 16; x < w; x += 64) ctx.fillRect(x + (y % 64 ? 32 : 0) - 14, y - 4, 28, 8);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w / 2 - 4, h - 4);
    ctx.strokeRect(w / 2 + 2, 2, w / 2 - 4, h - 4);
  });
}

function ceiling(base, seed) {
  return tex(FW, FW, (ctx, w, h) => {
    const R = rng(seed);
    ctx.fillStyle = rgb(base);
    ctx.fillRect(0, 0, w, h);
    grain(ctx, w, h, R, 1800, 0.06);
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 6;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) ctx.strokeRect(i * w / 2 + 3, j * h / 2 + 3, w / 2 - 6, h / 2 - 6);
  });
}

// Темы этажей идут по кругу. fog — цвет дали и фона.
export const THEMES = [
  {
    name: 'Bunker', fog: 0x0a0c10,
    build: () => ({
      wallA: concrete([118, 120, 122], '#5b6b3a', 11), wallB: concrete([138, 132, 120], '#7a4a32', 12),
      floor: tiles([92, 92, 96], 4, 13), ceil: ceiling([84, 86, 90], 14),
    }),
  },
  {
    name: 'Cellars', fog: 0x0d0906,
    build: () => ({
      wallA: brick([132, 66, 48], [70, 62, 56], null, 21), wallB: brick([150, 120, 86], [74, 66, 58], '#3d2a1c', 22),
      floor: tiles([104, 92, 78], 2, 23, 0.5), ceil: ceiling([70, 60, 52], 24),
    }),
  },
  {
    name: 'Laboratory', fog: 0x070b10,
    build: () => ({
      wallA: metal([96, 108, 122], '#2a7f9a', 31), wallB: metal([150, 156, 160], '#2a7f9a', 32),
      floor: tiles([120, 126, 132], 4, 33, 0.6), ceil: ceiling([110, 116, 122], 34),
    }),
  },
  {
    name: 'Foundry', fog: 0x0e0805,
    build: () => ({
      wallA: metal([112, 78, 54], null, 41, true), wallB: metal([92, 84, 78], '#8a3a1a', 42, true),
      floor: grating([74, 68, 62], 43), ceil: ceiling([60, 52, 46], 44),
    }),
  },
];

// Табличка над дверью выхода.
let _exit = null;
export function exitSign() {
  if (_exit) return _exit;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#062412';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#4dff8a';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 246, 86);
  ctx.fillStyle = '#4dff8a';
  ctx.font = "900 62px system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('EXIT', 128, 52);
  _exit = new THREE.CanvasTexture(c);
  _exit.colorSpace = THREE.SRGBColorSpace;
  _exit.userData.keep = true;
  return _exit;
}
