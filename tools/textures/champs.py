"""Boîte à outils de synthèse de champs répétables (tore) : bruits spectraux, Perlin périodique, Worley, déformation
de domaine, érosion, estampage, puis normales, occlusion et courbure dérivées de la hauteur.
Convention : tableau [ligne, colonne] = [v, u], la ligne 0 correspond à v = 0 (pas de retournement vertical)."""
import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

N = 1024


def grille(n=None):
    n = n or N
    c = (np.arange(n, dtype=np.float32) + 0.5) / n
    return np.meshgrid(c, c)  # u, v


def norm01(a, lo=0.0, hi=100.0):
    x, y = np.percentile(a, [lo, hi]) if (lo > 0 or hi < 100) else (a.min(), a.max())
    return np.clip((a - x) / max(1e-9, y - x), 0, 1).astype(np.float32)


def lisse(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return (t * t * (3 - 2 * t)).astype(np.float32)


def melange(a, b, t):
    t = np.asarray(t, np.float32)
    if np.ndim(a) == 3 or np.ndim(b) == 3 or np.size(a) == 3:
        t = t[..., None]
    return a + (b - a) * t


def flou(a, s):
    return ndi.gaussian_filter(a, s, mode='wrap').astype(np.float32)


def spectral(seed, beta=2.0, bas=1, haut=512, etire=(1, 1)):
    """Bruit gaussien au spectre en 1/f^beta, limité en bande, étirable : naturellement répétable."""
    r = np.random.default_rng(seed)
    f = np.fft.rfft2(r.standard_normal((N, N)))
    ky = np.fft.fftfreq(N, 1 / N)[:, None] * etire[1]
    kx = np.fft.rfftfreq(N, 1 / N)[None, :] * etire[0]
    k = np.hypot(kx, ky)
    amp = np.where(k > 0, 1 / np.maximum(k, 1e-6) ** (beta / 2), 0)
    amp *= np.exp(-(k / haut) ** 4) * (1 - np.exp(-(k / bas) ** 4))
    a = np.fft.irfft2(f * amp, s=(N, N))
    return (a / (a.std() + 1e-12)).astype(np.float32)


def rides(seed, k0, angle=0.0, largeur=0.18, ouverture=0.16):
    """Ondulations à fréquence dominante avec bifurcations (somme de Gabor) : rides de vent, écorce, tissage."""
    r = np.random.default_rng(seed)
    f = np.fft.rfft2(r.standard_normal((N, N)))
    ky = np.fft.fftfreq(N, 1 / N)[:, None]
    kx = np.fft.rfftfreq(N, 1 / N)[None, :]
    k = np.hypot(kx, ky) + 1e-9
    th = np.arctan2(ky, kx) - angle
    th = np.abs((th + np.pi / 2) % np.pi - np.pi / 2)
    g = np.exp(-((k / k0 - 1) / largeur) ** 2) * np.exp(-(th / ouverture) ** 2)
    a = np.fft.irfft2(f * g, s=(N, N))
    env = np.sqrt(ndi.gaussian_filter(a * a, N / k0 * 1.2, mode='wrap')) + 1e-9
    return (a / env / 1.5).astype(np.float32)


def perlin(fx, fy, seed):
    u, v = grille()
    r = np.random.default_rng(seed)
    a = r.uniform(0, 2 * np.pi, (fy, fx))
    gx, gy = np.cos(a), np.sin(a)
    x, y = u * fx, v * fy
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    xf, yf = x - xi, y - yi

    def g(ix, iy, dx, dy):
        i, j = (yi + iy) % fy, (xi + ix) % fx
        return gx[i, j] * dx + gy[i, j] * dy
    s, t = xf ** 3 * (xf * (xf * 6 - 15) + 10), yf ** 3 * (yf * (yf * 6 - 15) + 10)
    a0 = g(0, 0, xf, yf) * (1 - s) + g(1, 0, xf - 1, yf) * s
    a1 = g(0, 1, xf, yf - 1) * (1 - s) + g(1, 1, xf - 1, yf - 1) * s
    return ((a0 * (1 - t) + a1 * t) * 1.5).astype(np.float32)


def fbm(f, oct, seed, gain=0.5, mode='fbm', fy=None):
    fy = fy or f
    s, a, tot = 0, 1.0, 0
    for o in range(oct):
        if f * 2 ** o > N // 2:
            break
        p = perlin(int(f * 2 ** o), int(fy * 2 ** o), seed + o * 17)
        if mode == 'crete':
            p = 1 - 2 * np.abs(p)
        elif mode == 'bosse':
            p = 2 * np.abs(p) - 0.5
        s = s + p * a
        tot += a
        a *= gain
    return (s / tot).astype(np.float32)


def warp(a, du, dv):
    """Échantillonne a en (u+du, v+dv), du/dv en fraction de tuile."""
    j, i = np.meshgrid(np.arange(N, dtype=np.float32), np.arange(N, dtype=np.float32))
    c = [i + dv * N, j + du * N]
    if a.ndim == 3:
        return np.stack([ndi.map_coordinates(a[..., k], c, order=1, mode='grid-wrap') for k in range(a.shape[2])], -1)
    return ndi.map_coordinates(a, c, order=1, mode='grid-wrap').astype(np.float32)


class Worley:
    """Cellules périodiques : f1, f2 (en unités de cellule), id aléatoire, vecteur vers le centre."""

    def __init__(self, n, seed, jitter=1.0, etire=1.0, du=0, dv=0, regulier=True, k=2):
        r = np.random.default_rng(seed)
        nx, ny = n, max(1, int(round(n * etire)))
        if regulier:
            gx, gy = np.meshgrid(np.arange(nx), np.arange(ny))
            p = np.stack([gx.ravel() + 0.5, gy.ravel() + 0.5], 1) + r.uniform(-0.5, 0.5, (nx * ny, 2)) * jitter
            p /= [nx, ny]
        else:
            p = r.uniform(0, 1, (nx * ny, 2))
        # métrique étirée : on dilate v pour des cellules allongées
        S = np.array([1.0, ny / nx])
        p = (p % 1.0) * S
        self.pts = p
        t = cKDTree(np.minimum(p, S * (1 - 1e-7)), boxsize=S)
        u, v = grille()
        q = np.stack([((u + du) % 1.0).ravel(), ((v + dv) % 1.0).ravel()], 1) * S
        q = np.minimum(q, S * (1 - 1e-7))
        d, i = t.query(q, k=k, workers=2)
        self.f1 = (d[:, 0] * nx).reshape(N, N).astype(np.float32)
        self.f2 = (d[:, 1] * nx).reshape(N, N).astype(np.float32)
        self.i = i[:, 0].reshape(N, N)
        self.id = r.uniform(0, 1, len(p)).astype(np.float32)[self.i]
        self.id2 = r.uniform(0, 1, len(p)).astype(np.float32)[self.i]
        dx = q - p[i[:, 0]]
        dx -= np.round(dx / S) * S
        self.dx = (dx[:, 0] * nx).reshape(N, N).astype(np.float32)
        self.dy = (dx[:, 1] * nx).reshape(N, N).astype(np.float32)
        # distance au bord exact de la cellule (bissectrice)
        a, b = p[i[:, 0]], p[i[:, 1]]
        ab = b - a
        ab -= np.round(ab / S) * S
        l = np.linalg.norm(ab, axis=1) + 1e-9
        self.bord = ((l / 2 - (dx * ab).sum(1) / l) * nx).reshape(N, N).astype(np.float32)


def erosion_thermique(h, iters=40, talus=0.004, k=0.25):
    h = h.copy()
    for _ in range(iters):
        d = np.zeros_like(h)
        for ax, s in ((0, 1), (0, -1), (1, 1), (1, -1)):
            diff = h - np.roll(h, s, ax)
            m = np.maximum(diff - talus, 0) * k
            d -= m
            d += np.roll(m, -s, ax)
        h += d
    return h


def erosion_hydraulique(h, gouttes=60000, pas=48, seed=0, force=0.35, inertie=0.25, capacite=6.0, depot=0.2, rayon=0.8):
    """Gouttes simulées par lots : ravines et dépôts. h en fraction de tuile (hauteur métrique / taille)."""
    r = np.random.default_rng(seed)
    h = h.astype(np.float64).copy()
    lot = 6000
    for _ in range(max(1, gouttes // lot)):
        x, y = r.uniform(0, N, lot), r.uniform(0, N, lot)
        vx, vy = np.zeros(lot), np.zeros(lot)
        eau, sed, vit = np.ones(lot), np.zeros(lot), np.ones(lot)
        hs = ndi.gaussian_filter(h, 0.7, mode='wrap')
        gy = (np.roll(hs, -1, 0) - np.roll(hs, 1, 0)) * 0.5
        gx = (np.roll(hs, -1, 1) - np.roll(hs, 1, 1)) * 0.5
        delta = np.zeros(N * N)
        for _ in range(pas):
            i = (y.astype(int) % N) * N + (x.astype(int) % N)
            sx, sy = gx.ravel()[i], gy.ravel()[i]
            pente = np.hypot(sx, sy)
            vx = vx * inertie - sx / (pente + 1e-9) * (1 - inertie)
            vy = vy * inertie - sy / (pente + 1e-9) * (1 - inertie)
            l = np.hypot(vx, vy) + 1e-9
            vx, vy = vx / l, vy / l
            cap = pente * vit * eau * capacite
            ds = np.where(sed > cap, -(sed - cap) * depot, (cap - sed) * force * 0.1)
            delta -= np.bincount(i, ds, N * N)
            sed += ds
            vit = np.sqrt(np.clip(vit * vit * 0.9 + pente * 40, 0, 9))
            eau *= 0.97
            x, y = (x + vx) % N, (y + vy) % N
        h += ndi.gaussian_filter(delta.reshape(N, N), rayon, mode='wrap')
    return h.astype(np.float32)


def estampe(nb, seed, forme, taille, angle=None, prof=None, fond=None, bombe=0.0):
    """Empile nb motifs tournés (brins, feuilles, cailloux). forme(x, y, r) -> (masque 0..1, relief 0..1), x, y dans [-1, 1].
    Renvoie hauteur, identifiant aléatoire et coordonnée x locale du motif visible."""
    r = np.random.default_rng(seed)
    H = np.full((N, N), -1.0, np.float32) if fond is None else fond.copy()
    ID = np.zeros((N, N), np.float32)
    LX = np.zeros((N, N), np.float32)
    LY = np.zeros((N, N), np.float32)
    for k in range(nb):
        L, W = taille(r)
        a = r.uniform(0, 2 * np.pi) if angle is None else angle(r)
        cx, cy = r.uniform(0, N, 2)
        R = int(np.ceil(np.hypot(L, W))) + 1
        yy, xx = np.mgrid[-R:R + 1, -R:R + 1].astype(np.float32)
        yy -= cy % 1
        xx -= cx % 1
        ca, sa = np.cos(a), np.sin(a)
        x, y = (xx * ca + yy * sa) / L, (-xx * sa + yy * ca) / W
        m, z = forme(x, y, r)
        base = (k / nb) if prof is None else prof(k / nb, r)
        tilt = r.uniform(-1, 1) * bombe
        z = base + z + tilt * x
        ii = (np.arange(-R, R + 1) + int(cy)) % N
        jj = (np.arange(-R, R + 1) + int(cx)) % N
        ix = np.ix_(ii, jj)
        cur = H[ix]
        ok = (m > 0.5) & (z > cur)
        H[ix] = np.where(ok, z, cur)
        ID[ix] = np.where(ok, r.uniform(), ID[ix])
        LX[ix] = np.where(ok, x, LX[ix])
        LY[ix] = np.where(ok, y, LY[ix])
    return H, ID, LX, LY


# ------------------------------------------------------------------ dérivés de la hauteur
def normales(h, amp, taille):
    """h 0..1, amp = relief total en mètres, taille = côté de la tuile en mètres. Sobel périodique."""
    k = amp / taille * N / 8
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 2
    dx = dx + np.roll(dx, 1, 0) * 0.5 + np.roll(dx, -1, 0) * 0.5
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 2
    dy = dy + np.roll(dy, 1, 1) * 0.5 + np.roll(dy, -1, 1) * 0.5
    n = np.stack([-dx * k, -dy * k, np.ones_like(h)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def occlusion(h, amp, taille, dirs=12, rayon=0.045):
    """Occlusion par horizons (HBAO hors ligne) : pour chaque direction, plus haut angle rencontré."""
    n = h.shape[0]
    z = h * amp / taille * n
    vis = np.zeros_like(h)
    dist = np.unique(np.round(np.geomspace(1, max(3, rayon * n), 9)).astype(int))
    for k in range(dirs):
        a = 2 * np.pi * (k + 0.5) / dirs
        hz = np.zeros_like(h)
        for d in dist:
            ox, oy = int(round(np.cos(a) * d)), int(round(np.sin(a) * d))
            l = np.hypot(ox, oy)
            if l == 0:
                continue
            t = (np.roll(z, (-oy, -ox), (0, 1)) - z) / l
            hz = np.maximum(hz, t * (1 - (d / dist[-1]) ** 2 * 0.5))
        vis += 1 / (1 + hz * hz)  # 1 - sin² : poids cosinus
    return (vis / dirs).astype(np.float32)


def courbure(h, s=3):
    """> 0 sur les arêtes, < 0 dans les creux (normalisée)."""
    c = h - flou(h, s)
    return np.clip(c / (3 * c.std() + 1e-9), -1, 1)


def rampe(t, *arrets):
    """Dégradé sRVB : arrets = (position, 0xRRGGBB)."""
    p = [a[0] for a in arrets]
    c = np.array([[(a[1] >> s & 255) / 255 for s in (16, 8, 0)] for a in arrets])
    return np.stack([np.interp(t, p, c[:, k]) for k in range(3)], -1).astype(np.float32)
