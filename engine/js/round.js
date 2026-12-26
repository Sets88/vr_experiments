// Скругление коробок: общая решётка угла для подвижных коробок (batch.js) и для статичных сеток игр. Без three.js —
// работает и в воркере, и в node.

// Решётка угла скруглённой коробки: точки (i, j, k), i + j + k = seg, — направления на восьмушке шара. При seg = 1
// это три оси (фаска), при 2 — ещё три середины рёбер (угол в два сегмента), и так далее. Общая для BoxBatch и
// для статичных сеток игр: возвращает { dirs: [[x, y, z]], id(i, j) → номер точки, tris: [[a, b, c]] }.
export function cornerLattice(seg) {
  const dirs = [], at = new Map(), tris = [];
  for (let i = seg; i >= 0; i--) for (let j = seg - i; j >= 0; j--) {
    const k = seg - i - j, l = Math.hypot(i, j, k);
    at.set(i * 100 + j, dirs.length);
    dirs.push([i / l, j / l, k / l]);
  }
  const id = (i, j) => at.get(i * 100 + j);
  for (let i = 1; i <= seg; i++) for (let j = 0; j <= seg - i; j++) {
    tris.push([id(i, j), id(i - 1, j + 1), id(i - 1, j)]);
    if (j > 0) tris.push([id(i, j), id(i - 1, j), id(i, j - 1)]);
  }
  return { dirs, id, tris };
}
