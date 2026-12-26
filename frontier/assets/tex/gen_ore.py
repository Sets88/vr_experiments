# Текстуры руд: вкрапления природной формы вместо квадратиков. На каждый узор (ORE_PATTERNS) — картинка 512 × 512,
# четыре варианта 256 × 256 в клетках 2 × 2. Каналы — не цвет, а данные для шейдера мира:
#   R — рисунок самого вкрапления (0.5 — средняя яркость: грани, блики, зерно);
#   G — маска: 1 — вкрапление, 0 — порода;
#   B — тень на породе у края вкрапления (1 — тени нет).
# У края клетки вкраплений нет: на грани блока они не обрезаются, а клетки не затекают друг в друга.
import sys, math
import numpy as np
from PIL import Image

S = 256
OUT = sys.argv[1] if len(sys.argv) > 1 else 'ore_out'
NAMES = ['nuggets', 'chunks', 'grit', 'bands', 'drips', 'veins', 'crystals', 'sparks', 'rings', 'pairs', 'star']
Y, X = np.mgrid[0:S, 0:S]
X = (X + 0.5) / S; Y = (Y + 0.5) / S
L = np.array([-0.55, 0.83])          # свет слева-сверху (строки картинки растут к верху грани)

def noise(rng, n):
    g = rng.random((n + 1, n + 1)).astype(np.float32)
    return np.asarray(Image.fromarray(g).resize((S, S), Image.BICUBIC)) - 0.5

def fbm(rng, ns=(4, 8, 16, 32), amp=(1, 0.5, 0.25, 0.12)):
    return sum(a * noise(rng, n) for n, a in zip(ns, amp))

def rot(dx, dy, a):
    c, s = math.cos(a), math.sin(a)
    return dx * c + dy * s, -dx * s + dy * c

def spots(rng, n, r, margin, tries=4000):
    """n точек не ближе r друг к другу и не ближе margin к краю клетки"""
    pts = []
    for _ in range(tries):
        if len(pts) >= n: break
        p = margin + rng.random(2) * (1 - 2 * margin)
        if all(np.hypot(*(p - q)) > r for q in pts): pts.append(p)
    return pts

def poly(dx, dy, rng, r, k):
    """выпуклый многогранник: расстояние и номер ближайшей грани"""
    a0 = rng.random() * 6.28
    d = np.full(dx.shape, -9.0, np.float32); f = np.zeros(dx.shape, np.int32)
    for i in range(k):
        a = a0 + i * 6.283 / k + (rng.random() - 0.5) * 2.2 / k
        q = dx * math.cos(a) + dy * math.sin(a) - r * (0.72 + 0.4 * rng.random())
        f = np.where(q > d, i, f); d = np.maximum(d, q)
    return d, f

def seg(ax, ay, bx, by):
    px, py = X - ax, Y - ay; vx, vy = bx - ax, by - ay
    t = np.clip((px * vx + py * vy) / (vx * vx + vy * vy + 1e-9), 0, 1)
    return np.hypot(px - vx * t, py - vy * t), t

class Cell:
    def __init__(self):
        self.d = np.full((S, S), 9.0, np.float32)      # расстояние до ближайшего вкрапления (внутри — меньше нуля)
        self.tone = np.zeros((S, S), np.float32)        # своя яркость вкрапления: грани, полосы
    def add(self, d, tone=0.0):
        m = d < self.d
        self.tone = np.where(m, tone, self.tone); self.d = np.where(m, d, self.d)

def make(name, rng):
    c = Cell()
    warp = fbm(rng)
    if name == 'nuggets':                 # округлые самородки разного размера
        for p in spots(rng, 7, 0.2, 0.17):
            r = 0.05 + 0.075 * rng.random()
            dx, dy = rot(X - p[0], Y - p[1], rng.random() * 3.14)
            c.add(np.hypot(dx, dy * (1 + 0.5 * rng.random())) - r + warp * 0.05, (rng.random() - 0.5) * 0.14)
    elif name == 'chunks':                # крупные угловатые глыбы с гранями
        for p in spots(rng, 4, 0.3, 0.22):
            d, f = poly(X - p[0], Y - p[1], rng, 0.13 + 0.06 * rng.random(), 5 + int(rng.random() * 3))
            tone = np.take(rng.random(9) * 0.44 - 0.22, f)
            c.add(d + warp * 0.012, tone)
    elif name == 'grit':                  # мелкая крупа
        for p in spots(rng, 40, 0.095, 0.08):
            d, f = poly(X - p[0], Y - p[1], rng, 0.02 + 0.026 * rng.random(), 5)
            c.add(d, np.take(rng.random(6) * 0.4 - 0.05, f))
    elif name in ('bands', 'drips'):      # вытянутые линзы: лежачие и стоячие
        A, Bc = (X, Y) if name == 'bands' else (Y, X)
        rows = np.linspace(0.13, 0.87, 6)
        for i, y0 in enumerate(rows):
            x = 0.1 + rng.random() * 0.12
            while x < 0.84:
                ln = min(0.16 + rng.random() * 0.3, 0.92 - x)
                if ln < 0.07: break
                cx = x + ln / 2; yy = y0 + (rng.random() - 0.5) * 0.04
                wav = warp * 0.045
                d = (np.hypot((A - cx) / (ln / 2), (Bc - yy + wav) / (0.022 + 0.016 * rng.random())) - 1) * 0.024
                c.add(d, (rng.random() - 0.5) * 0.16)
                x += ln + 0.07 + rng.random() * 0.14
    elif name == 'veins':                 # ветвящиеся жилы наискось
        def walk(p, a, n, w, depth):
            for i in range(n):
                a += (rng.random() - 0.5) * 0.9
                q = p + np.array([math.cos(a), math.sin(a)]) * (0.07 + rng.random() * 0.05)
                if not (0.08 < q[0] < 0.92 and 0.08 < q[1] < 0.92): break
                d, t = seg(p[0], p[1], q[0], q[1])
                c.add(d - w * (0.75 + 0.5 * rng.random()) + warp * 0.012, (rng.random() - 0.5) * 0.1)
                if depth and rng.random() < 0.34: walk(q, a + (1 if rng.random() < 0.5 else -1) * (0.7 + rng.random() * 0.5), 3 + int(rng.random() * 3), w * 0.7, depth - 1)
                p = q
        walk(np.array([0.1 + rng.random() * 0.1, 0.12 + rng.random() * 0.25]), 0.75, 12, 0.02, 2)
        walk(np.array([0.3 + rng.random() * 0.3, 0.1 + rng.random() * 0.08]), 0.85, 9, 0.016, 1)
        walk(np.array([0.1, 0.55 + rng.random() * 0.2]), 0.7, 6, 0.015, 1)
    elif name == 'crystals':              # ромбы-кристаллы с четырьмя гранями
        for p in spots(rng, 5, 0.26, 0.2):
            a, b = 0.07 + 0.05 * rng.random(), 0.11 + 0.06 * rng.random()
            dx, dy = rot(X - p[0], Y - p[1], (rng.random() - 0.5) * 0.9)
            d = (np.abs(dx) / a + np.abs(dy) / b - 1) * (a * b / math.hypot(a, b))
            tone = np.where(dx < 0, 0.14, -0.12) + np.where(dy > 0, 0.1, -0.1)
            c.add(d, tone)
    elif name == 'sparks':                # иглы крест-накрест — искры
        for p in spots(rng, 8, 0.22, 0.17):
            r = 0.075 + 0.045 * rng.random(); a0 = rng.random() * 1.57
            for k in range(2):
                dx, dy = rot(X - p[0], Y - p[1], a0 + k * 1.571 + (rng.random() - 0.5) * 0.3)
                c.add((np.abs(dx) / r + np.abs(dy) / (r * 0.27) - 1) * r * 0.27, 0.1 - 0.2 * k)
    elif name == 'rings':                 # кольца-жеоды: пустые внутри
        for p in spots(rng, 5, 0.27, 0.2):
            r = 0.07 + 0.045 * rng.random(); w = 0.017 + 0.012 * rng.random()
            dx, dy = rot(X - p[0], Y - p[1], rng.random() * 3.14)
            c.add(np.abs(np.hypot(dx, dy * (1 + 0.3 * rng.random())) - r + warp * 0.03) - w, (rng.random() - 0.5) * 0.14)
    elif name == 'pairs':                 # сдвоенные кристаллики наискось
        for p in spots(rng, 7, 0.21, 0.16):
            r = 0.036 + 0.018 * rng.random(); a = 0.785 + (rng.random() - 0.5) * 0.5
            for k in (-1, 1):
                d, f = poly(X - p[0] - k * math.cos(a) * r * 1.25, Y - p[1] - k * math.sin(a) * r * 1.25, rng, r, 6)
                c.add(d, np.take(rng.random(7) * 0.4 - 0.2, f))
    elif name == 'star':                  # одна большая друза: лучи из середины
        n = 7 + int(rng.random() * 3); a0 = rng.random() * 6.28
        for i in range(n):
            a = a0 + i * 6.283 / n + (rng.random() - 0.5) * 0.35; r = 0.2 + 0.17 * rng.random()
            dx, dy = rot(X - 0.5, Y - 0.5, a)
            c.add((np.abs(dx - r / 2) / (r / 2) + np.abs(dy) / (0.03 + 0.02 * rng.random()) - 1) * 0.022, 0.16 * math.sin(a * 2 + 1) )
        d, f = poly(X - 0.5, Y - 0.5, rng, 0.07, 6)
        c.add(d, np.take(rng.random(7) * 0.3 - 0.05, f))
    d = c.d
    # у края клетки вкраплений нет
    edge = np.minimum(np.minimum(X, 1 - X), np.minimum(Y, 1 - Y))
    d = np.maximum(d, (0.045 - edge) * 0.6)
    mask = np.clip(0.5 - d / (1.6 / S), 0, 1)
    # выпуклость: у края вкрапление скруглено, свет слева-сверху
    h = np.clip(-d / 0.02, 0, 1); h = h * h * (3 - 2 * h)
    gy, gx = np.gradient(h * 0.02 * S)
    lit = np.clip(-(gx * L[0] + gy * L[1]), -1.2, 1.2)
    grain = fbm(rng, (32, 64, 128), (0.5, 0.35, 0.25))
    shade = np.clip(0.5 + c.tone + lit * 0.2 + grain * 0.16, 0.06, 0.97)
    shade = np.where(mask > 0.01, shade, 0.5)
    # тень на породе: ободок вокруг и падающая тень со стороны, противоположной свету
    out = np.maximum(d, 0)
    sh = np.roll(np.roll(d, int(round(L[0] * -3.5)), axis=1), int(round(L[1] * -3.5)), axis=0)
    rim = 1 - 0.3 * np.exp(-out / 0.012) - 0.3 * np.clip(0.5 - sh / 0.008, 0, 1) * (1 - mask)
    rim = np.clip(np.where(edge < 0.02, 1, rim), 0.35, 1)
    return np.dstack([shade, mask, rim])

for i, name in enumerate(NAMES):
    img = np.zeros((S * 2, S * 2, 3), np.float32)
    cover = []
    for v in range(4):
        cell = make(name, np.random.default_rng(1000 + i * 17 + v))
        img[(v >> 1) * S:(v >> 1) * S + S, (v & 1) * S:(v & 1) * S + S] = cell
        cover.append(round(float(cell[..., 1].mean()), 3))
    Image.fromarray((img * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/{19 + i:02d}_ore_{name}.jpg', quality=90, subsampling=0)
    print(name, cover)
