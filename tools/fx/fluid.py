#!/usr/bin/env python3
"""Planches flipbook de fumée, d'explosion et de flammes issues d'une vraie simulation de fluide 2D.

Méthode : fluide incompressible 256 x 256 (advection MacCormack, projection de pression par FFT, flottabilité, confinement de
tourbillons, divergence imposée pour la détente des gaz), puis éclairage pré-intégré de l'épaisseur (transmission vers la droite, la
gauche et le haut). Sortie : assets/fx/{smoke,blast,fire}.webp, 8 x 8 images de 128 px, et assets/fx/noise.webp (bruit périodique).

Canaux  smoke : R lumière venant de la gauche, V du haut, B de la droite, A densité
        blast, fire : R température, V lumière du haut, B de la droite, A densité
Usage : python3 tools/fx/fluid.py [smoke blast fire noise]     (numpy, scipy, Pillow)
"""
import sys, os
import numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter, zoom
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'assets', 'fx')
N, TILE, GRID = 256, 128, 8
Y, X = np.mgrid[0:N, 0:N].astype(np.float32)
CX, CY = (X - N / 2) / N, (N / 2 - Y) / N      # repère centré, y vers le haut
KX = np.fft.fftfreq(N)[None, :] * 2 * np.pi
KY = np.fft.fftfreq(N)[:, None] * 2 * np.pi
K2 = KX ** 2 + KY ** 2
K2[0, 0] = 1


def tnoise(freq, seed, octaves=4, n=N):
    """Bruit fractal périodique dans [0, 1]."""
    rng = np.random.default_rng(seed)
    out, amp, tot = np.zeros((n, n)), 1.0, 0.0
    for o in range(octaves):
        f = freq * 2 ** o
        if f > n: break
        g = rng.random((f, f))
        t = np.arange(n) / n * f
        i = np.floor(t).astype(int); u = t - i; u = u * u * u * (u * (u * 6 - 15) + 10)
        a, b = i % f, (i + 1) % f
        r = g[np.ix_(a, a)] * (1 - u)[None] + g[np.ix_(a, b)] * u[None]
        s = g[np.ix_(b, a)] * (1 - u)[None] + g[np.ix_(b, b)] * u[None]
        out += amp * (r * (1 - u)[:, None] + s * u[:, None]); tot += amp; amp *= 0.5
    out /= tot
    return (out - out.min()) / (out.max() - out.min())


def adv(f, u, v, dt):
    """Advection MacCormack bornée (u vers la droite, v vers le haut, en pixels par seconde)."""
    bx, by = X - dt * u, Y + dt * v
    c = [by, bx]
    f1 = map_coordinates(f, c, order=1, mode='wrap')
    f0 = map_coordinates(f1, [Y - dt * v, X + dt * u], order=1, mode='wrap')
    r = f1 + 0.5 * (f - f0)
    lo = np.minimum.reduce([map_coordinates(f, [np.floor(by) + a, np.floor(bx) + b], order=0, mode='wrap') for a in (0, 1) for b in (0, 1)])
    hi = np.maximum.reduce([map_coordinates(f, [np.floor(by) + a, np.floor(bx) + b], order=0, mode='wrap') for a in (0, 1) for b in (0, 1)])
    return np.clip(r, lo, hi)


def project(u, v, div=None):
    U, V = np.fft.fft2(u), np.fft.fft2(v)
    d = 1j * KX * U - 1j * KY * V
    if div is not None: d = d - np.fft.fft2(div - div.mean())
    p = -d / K2
    return (np.real(np.fft.ifft2(U - 1j * KX * p)), np.real(np.fft.ifft2(V + 1j * KY * p)))


def confine(u, v, eps):
    w = (np.roll(v, -1, 1) - np.roll(v, 1, 1)) / 2 + (np.roll(u, -1, 0) - np.roll(u, 1, 0)) / 2
    m = np.abs(w)
    gx = (np.roll(m, -1, 1) - np.roll(m, 1, 1)) / 2
    gy = -(np.roll(m, -1, 0) - np.roll(m, 1, 0)) / 2
    l = np.sqrt(gx ** 2 + gy ** 2) + 1e-4
    return eps * gy / l * w, -eps * gx / l * w


def curl_noise(freq, seed, amp):
    a = tnoise(freq, seed, 3)
    u = -(np.roll(a, -1, 0) - np.roll(a, 1, 0)); v = -(np.roll(a, -1, 1) - np.roll(a, 1, 1))
    s = amp / (np.sqrt(u ** 2 + v ** 2).mean() + 1e-6)
    return u * s, v * s


def light(d, k):
    """Transmission vers la gauche, le haut et la droite, avec un peu de diffusion multiple."""
    d2 = gaussian_filter(d, 1.2)
    def tr(axis, rev):
        a = np.flip(d2, axis) if rev else d2
        t = np.cumsum(a, axis) - a
        t = np.flip(t, axis) if rev else t
        t = gaussian_filter(t, 1.5)
        return 0.72 * np.exp(-k * t) + 0.28 * np.exp(-k * 0.22 * t)
    return tr(1, False), tr(0, False), tr(1, True)


EDGE = np.clip((0.485 - np.maximum(np.abs(CX), np.abs(CY))) / 0.09, 0, 1)
EDGE = EDGE * EDGE * (3 - 2 * EDGE)


def sheet(name, frames, q):
    im = np.zeros((GRID * TILE, GRID * TILE, 4), np.float32)
    for k, f in enumerate(frames):
        f = f.reshape(TILE, 2, TILE, 2, 4)
        w = f[..., 3:4].mean((1, 3)) + 1e-5
        rgb = (f[..., :3] * (f[..., 3:4] + 1e-5)).mean((1, 3)) / w   # moyenne pondérée : pas de liseré sombre
        r, c = divmod(k, GRID)
        im[r * TILE:(r + 1) * TILE, c * TILE:(c + 1) * TILE] = np.concatenate([rgb, w], -1)
    a = (np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8)
    p = os.path.join(OUT, name + '.webp')
    Image.fromarray(a, 'RGBA').save(p, quality=q, alpha_quality=88, method=6, exact=True)
    print(name, os.path.getsize(p) // 1024, 'Ko')


def smoke():
    r = np.sqrt(CX ** 2 + CY ** 2)
    lump = tnoise(5, 3, 5)
    d = np.clip((0.16 + 0.10 * (lump - 0.4) - r) / 0.05, 0, 1) * (0.55 + 0.75 * tnoise(9, 4, 4))
    u, v = curl_noise(5, 5, 26)
    u2, v2 = curl_noise(12, 6, 16)
    m = np.exp(-(r / 0.2) ** 2)
    u, v = (u + u2) * m, (v + v2) * m
    frames, dt = [], 0.05
    for k in range(64):
        for s in range(3):
            t = (k + s / 3) / 64
            div = 0.62 * np.exp(-t * 7) * np.exp(-(r / 0.17) ** 2) * d
            fx, fy = confine(u, v, 5.5)
            u, v = u + dt * fx, v + dt * (fy + 20 * (gaussian_filter(d, 2) - 0.15))
            u, v = project(u, v, div)
            v -= (v * d).sum() / (d.sum() + 1e-6)            # la bouffée reste centrée
            u -= (u * d).sum() / (d.sum() + 1e-6)
            u, v = adv(u, u, v, dt) * 0.996, adv(v, u, v, dt) * 0.996
            d = np.clip(adv(d, u, v, dt) * EDGE ** 0.02 - 0.0009, 0, None)
        dd = d * EDGE
        L, T, R = light(dd, 0.042)
        a = 1 - np.exp(-2.6 * dd)
        frames.append(np.stack([L, T, R, a], -1))
    sheet('smoke', frames, 78)


def blast():
    r = np.sqrt(CX ** 2 + (CY + 0.05) ** 2)
    n = tnoise(6, 21, 5)
    d = np.clip((0.075 + 0.05 * (n - 0.4) - r) / 0.02, 0, 1)
    T = d * (0.75 + 0.5 * tnoise(10, 22, 4))
    u, v = curl_noise(7, 23, 45)
    u2, v2 = curl_noise(16, 24, 32)
    m = np.exp(-(r / 0.13) ** 2)
    u, v = (u + u2) * m, (v + v2) * m
    frames, dt = [], 0.05
    for k in range(64):
        for s in range(4):
            t = (k + s / 4) / 64
            div = (2.9 * np.exp(-t * 16) + 0.10 * np.exp(-t * 3)) * np.clip(T, 0, 1) * (0.55 + 0.9 * n)
            fx, fy = confine(u, v, 8)
            u, v = u + dt * fx, v + dt * (fy + 60 * gaussian_filter(np.clip(T, 0, 1), 2) - 4 * d)
            u, v = project(u, v, div)
            vm = (v * d).sum() / (d.sum() + 1e-6)
            v -= 0.93 * vm
            u, v = adv(u, u, v, dt) * 0.992, adv(v, u, v, dt) * 0.992
            d = np.clip(adv(d, u, v, dt) * (1 + 0.35 * dt * np.clip(T, 0, 1)) - 0.0008, 0, 1.4)
            T = adv(T, u, v, dt)
            T = np.clip(T - dt * (0.085 + 0.42 * T ** 3 * (0.4 + t)), 0, 1.3)
        dd = d * EDGE
        _, top, R = light(dd, 0.035)
        a = 1 - np.exp(-3.2 * dd)
        frames.append(np.stack([np.clip(T, 0, 1), top, R, a], -1))
    sheet('blast', frames, 80)


def fire():
    rng = np.random.default_rng(8)
    u, v, d, T = (np.zeros((N, N)) for _ in range(4))
    frames, dt, total = [], 0.05, 64 + 14
    base = np.exp(-(CX / 0.19) ** 4) * np.exp(-((CY + 0.36) / 0.045) ** 2)
    noise = [tnoise(8, 40 + i, 3) for i in range(4)]
    warm = 70
    for k in range(-warm, total):
        for s in range(3):
            tt = (k * 3 + s) * 0.05
            n = sum(np.roll(noise[i], int(tt * 60 * (i + 1)), 0) for i in range(4)) / 4
            src = base * np.clip((n - 0.30) * 3.2, 0, 1.3)
            T = np.maximum(T, src); d = np.maximum(d, src * 0.9)
            fx, fy = confine(u, v, 11)
            u, v = u + dt * fx + dt * 40 * np.sin(tt * 2.1) * base, v + dt * (fy + 125 * gaussian_filter(T, 1.5))
            u, v = project(u, v, 0.5 * src)
            u, v = adv(u, u, v, dt) * 0.985, adv(v, u, v, dt) * 0.985
            T = np.clip(adv(T, u, v, dt) - dt * (0.17 + 0.36 * T ** 2), 0, 1.3) * EDGE ** 0.15
            d = np.clip(adv(d, u, v, dt) - dt * 0.16, 0, 1.3) * EDGE ** 0.15
        if k >= 0:
            dd = d * EDGE
            _, top, R = light(dd, 0.03)
            frames.append(np.stack([np.clip(T * EDGE, 0, 1), top, R, 1 - np.exp(-2.4 * dd)], -1))
    # bouclage : fondu des 14 dernières images vers les premières
    out = []
    for k in range(64):
        w = max(0.0, 1 - k / 14)
        out.append(frames[k] * (1 - w) + frames[(k + 64) % len(frames)] * w if k < 14 else frames[k])
    sheet('fire', out, 80)


def noise():
    n = 256
    def worley(f, seed):
        rng = np.random.default_rng(seed)
        P = (np.stack(np.meshgrid(np.arange(f), np.arange(f)), -1) + rng.random((f, f, 2))) / f
        yy, xx = np.mgrid[0:n, 0:n] / n
        best = np.full((n, n), 9.0)
        for p in P.reshape(-1, 2):
            dx = np.abs(xx - p[0]); dy = np.abs(yy - p[1])
            best = np.minimum(best, np.hypot(np.minimum(dx, 1 - dx), np.minimum(dy, 1 - dy)))
        return np.clip(1 - best * f * 0.95, 0, 1)
    a = np.stack([tnoise(4, 1, 6, n), tnoise(9, 2, 5, n), 0.6 * worley(8, 3) + 0.4 * worley(16, 4)], -1)
    p = os.path.join(OUT, 'noise.webp')
    Image.fromarray((a * 255).astype(np.uint8), 'RGB').save(p, quality=90, method=6)
    print('noise', os.path.getsize(p) // 1024, 'Ko')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for w in sys.argv[1:] or ['smoke', 'blast', 'fire', 'noise']:
        {'smoke': smoke, 'blast': blast, 'fire': fire, 'noise': noise}[w]()
