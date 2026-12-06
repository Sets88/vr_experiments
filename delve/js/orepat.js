// Рисунок руды. У каждой руды свой узор вкраплений, а не только цвет: медь от железа под факелом по цвету
// не отличить, а квадратные самородки от длинных прожилок — сразу. Узор считается по месту на грани (u, v от
// 0 до 1) и по числу s — у каждой грани оно своё, чтобы соседние блоки не повторялись.
//
// Узор написан дважды: для шейдера мира (ORE_GLSL) и для холста меню (oreMask) — справочник рисует образец
// рядом с каждой рудой. Меняя одно, поменяйте и другое: номера и формы должны совпадать.

// Номер узора — место в этом списке. Какой узор у какой руды, сказано в таблице руд (blocks.js, поле pat).
export const ORE_PATTERNS = ['nuggets', 'chunks', 'grit', 'bands', 'drips', 'veins', 'crystals', 'sparks', 'rings', 'pairs', 'star'];

export const ORE_GLSL = /* glsl */`
float oreMask(float pat, vec2 uv, float s) {
  if (pat < 0.5) {            // nuggets: квадраты разного размера на сетке 4×4
    vec2 g = uv * 4.0, c = floor(g) + s, f = abs(fract(g) - 0.5);
    return step(hash(c), 0.4) * step(max(f.x, f.y), 0.2 + 0.16 * hash(c + 3.7));
  }
  if (pat < 1.5) {            // chunks: крупные куски на сетке 3×3, соседние сливаются в глыбы
    vec2 g = uv * 3.0, c = floor(g) + s, f = abs(fract(g) - 0.5);
    return step(hash(c), 0.5) * step(max(f.x, f.y), 0.36 + 0.14 * hash(c + 3.7));
  }
  if (pat < 2.5) {            // grit: мелкая крупа на сетке 8×8
    vec2 g = uv * 8.0, c = floor(g) + s, f = abs(fract(g) - 0.5);
    return step(hash(c), 0.24) * step(max(f.x, f.y), 0.4);
  }
  if (pat < 4.5) {            // bands и drips: длинные штрихи — лежачие и стоячие; ряды сдвинуты друг от друга
    vec2 g = (pat < 3.5 ? uv : uv.yx) * vec2(2.5, 6.0);
    g.x += hash(vec2(floor(g.y), s));
    vec2 c = floor(g) + s, f = abs(fract(g) - 0.5);
    return step(hash(c), 0.45) * step(f.x, 0.42) * step(f.y, 0.3);
  }
  if (pat < 5.5) {            // veins: ступенчатые жилы наискось, местами прерываются
    vec2 p = floor(uv * 16.0);
    return step(mod(p.x + p.y + s, 8.0), 1.5) * step(0.3, hash(floor(p / 4.0) + s));
  }
  if (pat < 6.5) {            // crystals: ромбы на сетке 3×3
    vec2 g = uv * 3.0, c = floor(g) + s, f = abs(fract(g) - 0.5);
    return step(hash(c), 0.42) * step(f.x + f.y, 0.3 + 0.14 * hash(c + 3.7));
  }
  if (pat < 7.5) {            // sparks: крестики на сетке 4×4
    vec2 g = uv * 4.0, c = floor(g) + s, f = abs(fract(g) - 0.5);
    return step(hash(c), 0.4) * step(min(f.x, f.y), 0.11) * step(max(f.x, f.y), 0.4);
  }
  if (pat < 8.5) {            // rings: пустые внутри квадраты на сетке 3×3
    vec2 g = uv * 3.0, c = floor(g) + s, f = abs(fract(g) - 0.5);
    float r = max(f.x, f.y);
    return step(hash(c), 0.5) * step(0.2, r) * step(r, 0.36);
  }
  if (pat < 9.5) {            // pairs: по две точки наискось в клетках сетки 4×4
    vec2 p = floor(uv * 8.0);
    return step(hash(floor(uv * 4.0) + s), 0.45) * mod(p.x + p.y, 2.0);
  }
  vec2 f = abs(uv - 0.5);     // star: одна большая звезда на всю грань
  return max(step(min(f.x, f.y), 0.07) * step(max(f.x, f.y), 0.38), step(f.x + f.y, 0.2));
}`;

const fr = (x) => x - Math.floor(x);
const hash = (x, y) => fr(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
const cell = (u, v, n, s) => {
  const gx = u * n, gy = v * n;
  return [Math.floor(gx) + s, Math.floor(gy) + s, Math.abs(fr(gx) - 0.5), Math.abs(fr(gy) - 0.5)];
};

// То же самое на холсте: есть ли вкрапление в точке (u, v) грани.
export function oreMask(pat, u, v, s = 0) {
  if (pat === 0) { const [cx, cy, fx, fy] = cell(u, v, 4, s); return hash(cx, cy) <= 0.4 && Math.max(fx, fy) <= 0.2 + 0.16 * hash(cx + 3.7, cy + 3.7); }
  if (pat === 1) { const [cx, cy, fx, fy] = cell(u, v, 3, s); return hash(cx, cy) <= 0.5 && Math.max(fx, fy) <= 0.36 + 0.14 * hash(cx + 3.7, cy + 3.7); }
  if (pat === 2) { const [cx, cy, fx, fy] = cell(u, v, 8, s); return hash(cx, cy) <= 0.24 && Math.max(fx, fy) <= 0.4; }
  if (pat === 3 || pat === 4) {
    const a = pat === 3 ? u : v, b = pat === 3 ? v : u, gy = b * 6, gx = a * 2.5 + hash(Math.floor(gy), s);
    return hash(Math.floor(gx) + s, Math.floor(gy) + s) <= 0.45 && Math.abs(fr(gx) - 0.5) <= 0.42 && Math.abs(fr(gy) - 0.5) <= 0.3;
  }
  if (pat === 5) {
    const px = Math.floor(u * 16), py = Math.floor(v * 16);
    return (px + py + s) % 8 <= 1.5 && hash(Math.floor(px / 4) + s, Math.floor(py / 4) + s) >= 0.3;
  }
  if (pat === 6) { const [cx, cy, fx, fy] = cell(u, v, 3, s); return hash(cx, cy) <= 0.42 && fx + fy <= 0.3 + 0.14 * hash(cx + 3.7, cy + 3.7); }
  if (pat === 7) { const [cx, cy, fx, fy] = cell(u, v, 4, s); return hash(cx, cy) <= 0.4 && Math.min(fx, fy) <= 0.11 && Math.max(fx, fy) <= 0.4; }
  if (pat === 8) { const [cx, cy, fx, fy] = cell(u, v, 3, s), r = Math.max(fx, fy); return hash(cx, cy) <= 0.5 && r >= 0.2 && r <= 0.36; }
  if (pat === 9) { return hash(Math.floor(u * 4) + s, Math.floor(v * 4) + s) <= 0.45 && (Math.floor(u * 8) + Math.floor(v * 8)) % 2 === 1; }
  const fx = Math.abs(u - 0.5), fy = Math.abs(v - 0.5);
  return (Math.min(fx, fy) <= 0.07 && Math.max(fx, fy) <= 0.38) || fx + fy <= 0.2;
}
