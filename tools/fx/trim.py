#!/usr/bin/env python3
"""Planche de détails (« trim sheet ») des glisseurs : assets/fx/pod_{albedo,normal,orm}.webp, 2048 x 1024.

Toutes les pièces d'un glisseur partagent cette planche : un seul matériau, donc un seul appel de rendu. Bandes horizontales, périodiques
en u (2048 px = 4 m) ; les ordonnées sont recopiées dans js/gfx/fx/meshkit.js (BAND) :
  hull    0-400     tôle peinte : panneaux, joints, rivets, trappes, écaillures
  metal   400-592   métal usiné : stries, bagues boulonnées, teinte de chauffe
  ribs    592-656   gaine annelée (la normale ondule selon u)
  vent    656-720   ouïes et grille
  leather 720-784   cuir surpiqué
  cloth   784-848   sangle et toile tissée
  cells   848-976   16 cases de 128 px : 8 cadrans, puis les numéros 1 à 8
  tags    976-1024  8 étiquettes de 256 px
Normale : x, y (z est reconstruit), B = bruit d'usure. ORM : R occlusion, V rugosité relative (0,5 = celle du sommet), B métal mis à nu (écaillures).
Usage : python3 tools/fx/trim.py     (numpy, scipy, Pillow)
"""
import os
import numpy as np
from scipy.ndimage import gaussian_filter, sobel, distance_transform_edt
from PIL import Image, ImageDraw, ImageFont

W, H = 2048, 1024
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'assets', 'fx')
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
rng = np.random.default_rng(11)


def noise(h, w, fy, fx, octaves=4, seed=0):
    """Bruit fractal périodique en x."""
    r = np.random.default_rng(seed)
    out, amp, tot = np.zeros((h, w)), 1.0, 0.0
    for o in range(octaves):
        a, b = max(2, int(fy * 2 ** o)), max(2, int(fx * 2 ** o))
        if b > w // 2 or a > h: break
        g = r.random((a + 1, b))
        ty, tx = np.arange(h) / h * a, np.arange(w) / w * b
        iy, ix = np.floor(ty).astype(int), np.floor(tx).astype(int)
        u, v = tx - ix, ty - iy
        u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
        g00, g01 = g[iy][:, ix % b], g[iy][:, (ix + 1) % b]
        g10, g11 = g[iy + 1][:, ix % b], g[iy + 1][:, (ix + 1) % b]
        out += amp * ((g00 * (1 - u) + g01 * u) * (1 - v)[:, None] + (g10 * (1 - u) + g11 * u) * v[:, None])
        tot += amp; amp *= 0.55
    return out / tot


hgt = np.zeros((H, W)); alb = np.ones((H, W, 3)); rough = np.full((H, W), 0.5); bare = np.zeros((H, W)); ao = np.ones((H, W))
yy, xx = np.mgrid[0:H, 0:W]


def wrapdx(cx): return (xx - cx + W / 2) % W - W / 2


def rivet(cx, cy, r=5.0, h=1.6, screw=False):
    x0, y0 = int(cx), int(cy); R = int(r * 2.4) + 2
    ys = np.arange(max(0, y0 - R), min(H, y0 + R + 1)); xs = np.arange(x0 - R, x0 + R + 1)
    d = np.hypot(ys[:, None] - cy, xs[None] - cx)
    dome = np.clip(1 - (d / r) ** 2, 0, 1) ** 0.5
    ring = np.exp(-((d - r * 1.25) / (r * 0.32)) ** 2)
    ix = np.ix_(ys, xs % W)
    if screw:
        a = rng.random() * 3.14
        s = np.abs((ys[:, None] - cy) * np.cos(a) - (xs[None] - cx) * np.sin(a)) < 0.9
        dome = np.minimum(dome, 0.55) - 0.6 * (s & (d < r * 0.8))
    hgt[ix] += h * dome - 0.7 * ring
    ao[ix] *= 1 - 0.45 * ring
    bare[ix] = np.maximum(bare[ix], 0.55 * (d < r) * (rng.random() < 0.35 or screw))


# ------------------------------------------------------------------ tôle peinte
A0, A1 = 0, 400
seam = np.full((H, W), 99.0)
def vline(x, y0, y1):
    d = np.abs(wrapdx(x)); m = (yy >= y0) & (yy < y1); seam[m] = np.minimum(seam[m], d[m])
def hline(y, x0, x1):
    m = ((xx - x0) % W) < (x1 - x0); d = np.abs(yy - y); seam[m] = np.minimum(seam[m], d[m])
hline(A0 + 7, 0, W); hline(A1 - 8, 0, W)
panel_tone = np.zeros((H, W))
x = 0
while x < W - 90:
    w = int(rng.choice([170, 230, 300, 380])); w = min(w, W - x)
    if W - x - w < 120: w = W - x
    vline(x % W, A0, A1)
    m = (yy < A1) & (((xx - x) % W) < w); panel_tone[m] = rng.uniform(-1, 1)
    k = rng.random()
    if k < 0.45:
        y = int(rng.uniform(130, 270)); hline(y, x, x + w)
        m2 = m & (yy > y); panel_tone[m2] = rng.uniform(-1, 1)
        for i in range(int(w / 34)): rivet(x + 20 + i * 34, y + 13, 4)
    for i in range(int((w - 30) / 38) + 1):
        for y in (A0 + 22, A1 - 23): rivet(x + 18 + i * 38, y, 4.2)
    for i in range(int((A1 - A0 - 80) / 44)):
        rivet(x + 14, A0 + 62 + i * 44, 4.2)
    if k > 0.6 and w > 220:            # trappe de visite, coins arrondis et vis
        cx, cy, hw, hh = x + w * 0.5, 200 + rng.uniform(-30, 30), rng.uniform(46, 70), rng.uniform(34, 58)
        q = np.hypot(np.maximum(np.abs(wrapdx(cx)) - hw + 14, 0), np.maximum(np.abs(yy - cy) - hh + 14, 0)) - 14
        seam[:] = np.minimum(seam, np.where(yy < A1, np.abs(q), 99))
        hgt[q < 0] += 1.2
        for sx in (-1, 1):
            for sy in (-1, 1): rivet(cx + sx * (hw - 11), cy + sy * (hh - 11), 5, 1.4, True)
        if rng.random() < 0.6:
            m = (np.abs(wrapdx(cx)) < 15) & (np.abs(yy - cy) < 5); hgt[m] -= 4; ao[m] *= 0.45
    if 0.45 <= k <= 0.6:               # petites ouïes
        cx, cy = x + w * 0.5, 205
        for i in range(5):
            q = np.maximum(np.abs(wrapdx(cx)) - 42, 0) ** 2 + (np.abs(yy - (cy - 48 + i * 24)) - 0) ** 2
            s = np.sqrt(q); m = s < 6.5
            hgt[m] -= 5 * (1 - (s[m] / 6.5) ** 2); ao[m] *= 0.3 + 0.5 * s[m] / 6.5; hgt[(s >= 6.5) & (s < 10)] += 0.9
    x += w
hull = yy < A1
groove = np.exp(-(seam / 2.1) ** 2) * hull
hgt -= 5 * groove
ao *= 1 - 0.72 * np.exp(-(seam / 2.6) ** 2) * hull - 0.10 * np.exp(-(seam / 15) ** 2) * hull
hgt += hull * 1.4 * np.clip((9 - seam) / 7, -1, 0)           # tôle très légèrement bombée
hgt += hull * noise(H, W, 26, 52, 3, 2) * 1.5
n1, n2 = noise(H, W, 40, 80, 6, 3), noise(H, W, 14, 28, 6, 4)
grime = noise(H, W, 6, 90, 5, 5)                               # coulures verticales
edge = np.exp(-np.clip(seam - 2, 0, 99) / 6)
chips = np.clip((n1 * 0.7 + n2 * 0.5 + edge * 0.30 - 0.83) * 14, 0, 1) * hull
micro = np.clip((noise(H, W, 170, 340, 3, 6) + edge * 0.08 - 0.86) * 9, 0, 1) * hull
bare = np.maximum(bare * hull, np.maximum(chips, micro * 0.8))
hgt -= 1.1 * gaussian_filter(np.maximum(chips, micro), 0.7)
for i in range(420):                                           # rayures
    y, x0, L, s = rng.uniform(4, A1 - 6), rng.uniform(0, W), rng.uniform(20, 190), rng.uniform(-0.12, 0.12)
    t = np.arange(int(L)); py = (y + s * t + 0.6 * np.sin(t * 0.05)).astype(int); px = (x0 + t).astype(int) % W
    k = (py > 2) & (py < A1 - 2); a = rng.uniform(0.15, 0.7)
    hgt[py[k], px[k]] -= a * 0.9; rough[py[k], px[k]] += 0.16 * a; alb[py[k], px[k]] *= 1 + 0.16 * a
    if a > 0.62: bare[py[k], px[k]] = 0.6
tone = 1 + 0.045 * panel_tone - 0.20 * np.clip(grime * 1.7 - 0.72, 0, 1) - 0.16 * np.clip(n2 * 1.8 - 0.85, 0, 1)
dirt = np.clip(np.exp(-(seam / 9) ** 2) * (0.35 + n2) - 0.25, 0, 1)
tone *= 1 - 0.34 * dirt
alb *= np.where(hull, tone, 1)[..., None]
alb[..., 2] *= np.where(hull, 1 - 0.10 * dirt, 1); 
rough += hull * (0.13 * (n1 - 0.5) + 0.20 * dirt + 0.12 * np.clip(grime * 1.7 - 0.72, 0, 1) + 0.03 * panel_tone)

# ------------------------------------------------------------------ métal usiné
M0, M1 = 400, 592
mm = (yy >= M0) & (yy < M1)
brush = noise(H, W, 512, 6, 2, 7) * 0.6 + noise(H, W, 340, 40, 2, 8) * 0.4
hgt += mm * brush * 1.1
rough += mm * (0.34 * (brush - 0.5) + 0.22 * (noise(H, W, 30, 30, 5, 9) - 0.5))
heat = noise(H, W, 20, 24, 5, 10)
alb *= np.where(mm, 0.80 + 0.32 * brush * 0.6 + 0.18 * (heat - 0.5), 1)[..., None]
for y in (M0 + 8, M0 + 40, M1 - 41, M1 - 9):
    g = np.exp(-((yy - y) / 1.8) ** 2) * mm; hgt -= 5 * g; ao *= 1 - 0.6 * g
for y0, y1 in ((M0 + 12, M0 + 36), (M1 - 37, M1 - 13)):
    hgt[(yy >= y0) & (yy < y1)] += 2.2
    for i in range(32): rivet(32 + i * 64, (y0 + y1) / 2, 7.5, 3.2)
stain = np.clip(noise(H, W, 18, 60, 5, 12) * 1.8 - 0.85, 0, 1) * mm
alb *= 1 - (stain * 0.45)[..., None] * np.array([0.8, 1.0, 1.15]); rough += 0.22 * stain

# ------------------------------------------------------------------ gaine annelée, ouïes
m = (yy >= 592) & (yy < 656); r = np.sin(xx / W * 2 * np.pi * 128)
hgt += m * 3.4 * r; ao *= np.where(m, 0.62 + 0.38 * (r * 0.5 + 0.5), 1); rough += m * 0.12 * (n1 - 0.5)
m = (yy >= 656) & (yy < 720); f = (xx / W * 64) % 1
hgt += m * np.where(f < 0.72, 5 * f, -9.0); ao *= np.where(m, np.where(f < 0.72, 0.5 + 0.6 * f, 0.22), 1)
fr = (np.abs(yy - 688) > 27) & m; hgt[fr] = 3; ao[fr] = 0.95
for i in range(32):
    for y in (660, 716): rivet(16 + i * 64, y, 2.6, 1.2)

# ------------------------------------------------------------------ cuir, toile
m = (yy >= 720) & (yy < 784)
from scipy.spatial import cKDTree
pts = np.stack([rng.uniform(720, 784, 5200), rng.uniform(0, W, 5200)], 1)
pts = np.concatenate([pts, pts + [0, W], pts - [0, W]])
q = np.stack([yy[720:784].ravel(), xx[720:784].ravel()], 1)
dd, _ = cKDTree(pts).query(q, 2)
cell = np.clip((dd[:, 1] - dd[:, 0]) / 2.6, 0, 1).reshape(64, W)
hgt[720:784] += 1.6 * cell; ao[720:784] *= 0.72 + 0.28 * cell
wear = noise(H, W, 60, 70, 5, 14)
alb *= np.where(m, 0.78 + 0.42 * wear, 1)[..., None]; rough += m * (0.30 * (0.55 - wear))
for y in (727, 777):                                            # surpiqûres
    s = m & (np.abs(yy - y) < 1.7) & ((xx % 16) < 11)
    g = np.exp(-((yy - y) / 3.0) ** 2) * m
    hgt -= 2.4 * g; ao *= 1 - 0.35 * g; hgt[s] += 3.6; alb[s] = [1.5, 1.4, 1.2]
m = (yy >= 784) & (yy < 848)
wv = np.where(((xx // 4) + (yy // 4)) % 2 == 0, np.sin((xx % 4 + 0.5) / 4 * np.pi), np.sin((yy % 4 + 0.5) / 4 * np.pi))
hgt += m * 1.5 * wv; ao *= np.where(m, 0.70 + 0.30 * wv, 1); alb *= np.where(m, 0.82 + 0.3 * n2, 1)[..., None]; rough += m * 0.12

# ------------------------------------------------------------------ cadrans, numéros, étiquettes
im = Image.new('RGB', (W * 2, 176 * 2), (16, 17, 19)); dr = ImageDraw.Draw(im)
F = lambda s: ImageFont.truetype(FONT, s)
def text(cx, cy, s, size, col): dr.text((cx, cy), s, font=F(size), fill=col, anchor='mm')
names = ['TR/MIN', 'TEMP', 'PRESS', 'CARB', 'ALT', 'HUILE', 'VOLTS', 'CAP']
for i in range(8):
    cx, cy = 128 + i * 256, 128
    dr.ellipse((cx - 118, cy - 118, cx + 118, cy + 118), fill=(10, 11, 13))
    a0, a1 = (135, 405) if i != 7 else (0, 360)
    if i in (0, 1, 2, 5): dr.arc((cx - 104, cy - 104, cx + 104, cy + 104), a1 - 60, a1, fill=(200, 45, 25), width=13)
    if i in (0, 1): dr.arc((cx - 104, cy - 104, cx + 104, cy + 104), a1 - 110, a1 - 60, fill=(205, 150, 30), width=13)
    for k in range(41):
        t = np.radians(a0 + (a1 - a0) * k / 40); big = k % 5 == 0
        r0 = 80 if big else 92
        dr.line((cx + r0 * np.cos(t), cy + r0 * np.sin(t), cx + 104 * np.cos(t), cy + 104 * np.sin(t)), fill=(225, 220, 200), width=5 if big else 2)
        if big and i != 7: text(cx + 61 * np.cos(t), cy + 61 * np.sin(t), str(k // 5), 24, (225, 220, 200))
    if i == 7:
        for k, s in enumerate('NESO'): text(cx + 60 * np.sin(k * np.pi / 2), cy - 60 * np.cos(k * np.pi / 2), s, 34, (225, 190, 90))
    text(cx, cy + 34 if i != 7 else cy, names[i], 19, (150, 190, 170))
for i in range(8):
    x0 = 2048 + i * 256
    dr.rectangle((x0, 0, x0 + 255, 255), fill=(255, 255, 255)); text(x0 + 128, 126, str(i + 1), 226, (22, 22, 24))
tags = ['POUSSÉE', 'DIRECTION', 'EXTINCTEUR', 'DANGER HT', 'RÉACTEUR', 'SECOURS', 'RÉPARATION', '']
for i, s in enumerate(tags):
    x0, y0 = i * 512, 256
    if s:
        dang = 'DANGER' in s or s == 'EXTINCTEUR'
        dr.rectangle((x0, y0, x0 + 511, y0 + 95), fill=(196, 150, 28) if dang else (30, 31, 34))
        dr.rectangle((x0 + 8, y0 + 8, x0 + 503, y0 + 87), outline=(20, 20, 20) if dang else (190, 186, 172), width=4)
        text(x0 + 256, y0 + 48, s, 58, (20, 20, 20) if dang else (215, 210, 196))
    else:
        for k in range(-1, 9):
            dr.polygon([(x0 + k * 64, y0 + 95), (x0 + k * 64 + 32, y0 + 95), (x0 + k * 64 + 112, y0), (x0 + k * 64 + 80, y0)], fill=(212, 160, 24))
cells = np.asarray(im.resize((W, 176), Image.LANCZOS)).astype(float) / 255
cells = np.where(cells <= 0.04045, cells / 12.92, ((cells + 0.055) / 1.055) ** 2.4)
alb[848:] = cells
gl = noise(H, W, 60, 120, 5, 16)
alb[848:976, 1024:] *= (1 - 0.35 * np.clip(gl[848:976, 1024:] * 2 - 1, 0, 1))[..., None]
rough[848:976, :1024] = 0.25; rough[848:976, 1024:] += 0.1 * (gl[848:976, 1024:] - 0.5)

# ------------------------------------------------------------------ écriture
def save(a, name, q):
    p = os.path.join(OUT, name + '.webp')
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB').save(p, quality=q, method=6)
    print(name, os.path.getsize(p) // 1024, 'Ko')

gx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 0.5
gy = np.gradient(hgt, axis=0)
for b in (400, 592, 656, 720, 784, 848, 976): gy[b - 1:b + 1] = 0
nz = 1 / np.sqrt(1 + (0.55 * gx) ** 2 + (0.55 * gy) ** 2)
nrm = np.stack([-0.55 * gx * nz * 0.5 + 0.5, -0.55 * gy * nz * 0.5 + 0.5, np.clip((n1 - 0.5) * 1.9 + 0.5, 0, 1)], -1)   # y dans le sens de v ; B = bruit
broad = gaussian_filter(hgt, (6, 6), mode=('nearest', 'wrap'))
ao *= np.clip(1 - 0.05 * np.clip(broad - hgt, 0, 6), 0.6, 1)
save(alb * 0.5, 'pod_albedo', 84)          # 0,5 = blanc : permet d'éclaircir (écaillures, surpiqûres)
save(nrm, 'pod_normal', 90)
save(np.stack([ao, rough, bare], -1), 'pod_orm', 84)
