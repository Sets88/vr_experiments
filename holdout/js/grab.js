import { rotX, rotZ } from './rnd.js';

// Привод подвижной части рукой. Ящик идёт за проекцией руки на свою ось, дверца — за углом руки вокруг петли:
// рука ведёт часть, а не «нажимает кнопку», поэтому открыть можно на палец, рывком или медленно и тихо.
//
// P — часть из city.js: { kind: 'slide' | 'hinge', x, y, z — начало (для петли — точка на оси), q — поворот
// предмета в четвертях, axis — ось в осях предмета, t — текущее положение }.
export class Drive {
  constructor(P, hand) {
    this.P = P;
    const a = P.axis, q = P.q;
    this.ax = rotX(a[0], a[2], q); this.ay = a[1]; this.az = rotZ(a[0], a[2], q);
    if (P.kind === 'hinge') {
      // две оси в плоскости поворота: e2 = ось × e1, так что поворот на +t ведёт e1 к e2
      const p = Math.abs(a[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      this.e1 = [rotX(p[0], p[2], q), p[1], rotZ(p[0], p[2], q)];
      const e = this.e1;
      this.e2 = [this.ay * e[2] - this.az * e[1], this.az * e[0] - this.ax * e[2], this.ax * e[1] - this.ay * e[0]];
      this.last = this.angle(hand);
      this.acc = P.t;
    } else this.off = this.along(hand) - P.t;
  }

  along(h) { const P = this.P; return (h.x - P.x) * this.ax + (h.y - P.y) * this.ay + (h.z - P.z) * this.az; }

  angle(h) {
    const P = this.P, x = h.x - P.x, y = h.y - P.y, z = h.z - P.z, e1 = this.e1, e2 = this.e2;
    return Math.atan2(x * e2[0] + y * e2[1] + z * e2[2], x * e1[0] + y * e1[1] + z * e1[2]);
  }

  // Куда рука ведёт часть: новое положение (ещё не ограниченное упорами).
  move(h) {
    const P = this.P;
    if (P.kind !== 'hinge') return this.along(h) - this.off;
    const a = this.angle(h);
    let d = a - this.last;
    if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
    this.last = a;
    // упоры: накопленный угол не уходит далеко за пределы, иначе дверь «залипает» у упора
    const m = Math.abs(P.max), lo = (P.both ? -m : Math.min(0, P.max)) - 0.15, hi = (P.both ? m : Math.max(0, P.max)) + 0.15;
    this.acc = Math.max(lo, Math.min(hi, this.acc + d));
    return this.acc;
  }
}
