import { SOLID, B, BOXES } from './blocks.js';

// Движение тела по блокам: игрок и враги. Тело — коробка радиуса r и высоты h с ногами в (x, y, z).
// world — что угодно с getBlock(x, y, z). Без three.js.
//
// На уступ высотой до b.step тело поднимается само («не слишком отвесно»), выше — упирается; по ступенькам
// (полблока) идёт так же. В воде тело всплывает и держится у поверхности. b.fell после шага — высота падения, если тело только что приземлилось.

const G = 24, VMAX = 40;

export function makeBody(r, h, step = 1.05) {
  return {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r, h, step,
    onGround: false, inWater: false, blocked: false, fly: false, climb: false, hang: false, peak: 0, fell: 0,
  };
}

// Самый высокий верх того, что задевает тело в (x, y, z); -Infinity — тело ничего не задевает.
// Блок — целый куб или набор коробок (ступеньки, забор, дверь). Слой под ногами смотрится тоже: забор выше
// своей клетки.
export function topHit(world, x, y, z, r, h) {
  const x0 = Math.floor(x - r), x1 = Math.floor(x + r), z0 = Math.floor(z - r), z1 = Math.floor(z + r);
  const lo = y + 0.001, hi = y + h - 0.001, y0 = Math.floor(lo), y1 = Math.floor(hi);
  let top = -Infinity;
  for (let yy = y0 - 1; yy <= y1; yy++) {
    for (let zz = z0; zz <= z1; zz++) {
      for (let xx = x0; xx <= x1; xx++) {
        const id = world.getBlock(xx, yy, zz);
        if (!SOLID[id]) continue;
        const bx = BOXES[id];
        if (!bx) { if (yy >= y0 && yy + 1 > top) top = yy + 1; continue; }
        for (let i = 0; i < bx.length; i += 6) {
          const t = yy + bx[i + 4];
          if (t > top && hi > yy + bx[i + 1] && lo < t && x + r > xx + bx[i] && x - r < xx + bx[i + 3]
            && z + r > zz + bx[i + 2] && z - r < zz + bx[i + 5]) top = t;
        }
      }
    }
  }
  return top;
}

export const hits = (world, x, y, z, r, h) => topHit(world, x, y, z, r, h) !== -Infinity;

// Шаг на уступ: тело поднимается на верх того, во что упёрлось, если это не выше b.step. Висящему на руках
// или на лестнице (b.hang) опора под ногами не нужна, и поднимается он чуть выше — так перелезают через край.
function stepUp(world, b, nx, nz) {
  if (!b.onGround && !b.inWater && !b.hang) return false;
  const target = topHit(world, nx, b.y, nz, b.r, b.h);
  if (!(target - b.y <= (b.hang ? Math.max(b.step, 1.3) : b.step))) return false;
  if (hits(world, b.x, target, b.z, b.r, b.h) || hits(world, nx, target, nz, b.r, b.h)) return false;
  b.y = target;
  b.x = nx; b.z = nz;
  return true;
}

export function moveBody(world, b, dt) {
  const cx = Math.floor(b.x), cz = Math.floor(b.z);
  b.inWater = world.getBlock(cx, Math.floor(b.y + 0.45), cz) === B.WATER;
  const deep = world.getBlock(cx, Math.floor(b.y + 1.0), cz) === B.WATER;
  b.fell = 0;
  b.blocked = false;

  if (b.fly) { /* скорость по вертикали задаёт сам летун */ } else if (deep) b.vy += (2.4 - b.vy) * Math.min(1, dt * 5);
  else if (b.inWater) b.vy *= Math.max(0, 1 - dt * 6);
  else b.vy = Math.max(-VMAX, b.vy - G * dt);

  const nx = b.x + b.vx * dt;
  if (!hits(world, nx, b.y, b.z, b.r, b.h)) b.x = nx;
  else if (!stepUp(world, b, nx, b.z)) { b.blocked = true; }
  const nz = b.z + b.vz * dt;
  if (!hits(world, b.x, b.y, nz, b.r, b.h)) b.z = nz;
  else if (!stepUp(world, b, b.x, nz)) { b.blocked = true; }

  if (b.climb && b.blocked) b.vy = 3.4;      // паук лезет по стене

  // по вертикали — шагами меньше блока, чтобы на большой скорости не проскочить пол
  let dy = b.vy * dt;
  b.onGround = false;
  while (dy !== 0) {
    const s = Math.max(-0.9, Math.min(0.9, dy)), ny = b.y + s;
    dy -= s;
    if (!hits(world, b.x, ny, b.z, b.r, b.h)) { b.y = ny; continue; }
    if (s < 0) {
      // пол — верх того, что оказалось между прежним и новым местом ног
      const top = topHit(world, b.x, ny, b.z, b.r, b.y - ny);
      b.y = top === -Infinity ? Math.floor(ny + 0.001) + 1 : top;
      b.onGround = true;
      b.fell = Math.max(0, b.peak - b.y);
    } else {
      b.y = Math.floor(ny + b.h) - b.h - 0.002;
    }
    b.vy = 0;
    break;
  }
  if (b.onGround || b.inWater || b.fly || b.y > b.peak) b.peak = b.y;
}
