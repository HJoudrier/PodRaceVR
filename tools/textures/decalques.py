"""Atlas de décalcomanies : 4 x 2 cases de 256 px. decals.a : RVB albédo + A opacité ; decals.n : normale xy, rugosité, AO."""
import os
import numpy as np
from PIL import Image
import champs as C
from champs import fbm, spectral, Worley, lisse, norm01, rampe, melange

GENRES = ['brulure', 'impact', 'fissure', 'huile', 'eraflure', 'fleche', 'bande', 'poussiere']


def _polaire():
    u, v = C.grille()
    x, y = u * 2 - 1, v * 2 - 1
    return np.hypot(x, y), np.arctan2(y, x)


def _rayons(a, seed, n):
    """Bruit fonction de l'angle seul, périodique."""
    r = np.random.default_rng(seed)
    s = sum(r.uniform(0.3, 1) / k ** 0.6 * np.cos(k * a + r.uniform(0, 6.28)) for k in range(2, n))
    return (s / s.std()).astype(np.float32)


def _bords(op, r):
    return op * (1 - lisse(0.86, 0.98, r))


def brulure():
    r, a = _polaire()
    d = r + fbm(6, 6, 401) * 0.22 + _rayons(a, 402, 40) * 0.07 * lisse(0.1, 0.5, r)
    op = (1 - lisse(0.22, 0.88, d)) ** 1.1
    coeur = 1 - lisse(0.05, 0.45, d)
    alb = rampe(np.clip(d, 0, 1), (0, 0x3a3430), (0.3, 0x17130f), (0.7, 0x2a2019), (1, 0x3c2f25))
    h = 0.5 - coeur * 0.25 + spectral(403, 2, 4, 200) * 0.03
    return alb, _bords(op * 0.95, r), h, 0.02, np.clip(0.95 - coeur * 0.2, 0, 1)


def impact():
    r, a = _polaire()
    f = fbm(8, 6, 411)
    d = r + f * 0.12 + _rayons(a, 412, 14) * 0.03
    trou = 1 - lisse(0.10, 0.30, d)
    bourrelet = np.exp(-((d - 0.36) / 0.10) ** 2)
    ej = lisse(0.4, 1.6, _rayons(a, 413, 60) + f * 1.5) * (1 - lisse(0.4, 0.9, r))
    w = Worley(26, 414)
    debris = ((w.id > 0.55) & (w.f1 < 0.33)) * (1 - lisse(0.45, 0.85, r)) * lisse(0.25, 0.4, r)
    alb = rampe(np.clip(d * 1.2, 0, 1), (0, 0x14110f), (0.3, 0x2d2520), (0.5, 0x8a7866), (1, 0xa08d78))
    op = np.clip(np.maximum(np.maximum(trou, bourrelet * 0.95), np.maximum(ej * 0.75, debris)), 0, 1)
    h = 0.45 - trou * 0.45 + bourrelet * 0.3 + debris * 0.12 + ej * 0.05 + spectral(415, 1.8, 4, 200) * 0.02
    return alb, _bords(op, r), h, 0.10, np.full_like(r, 0.9)


def fissure():
    r, a = _polaire()
    j, k = fbm(7, 5, 421) * 0.035, fbm(7, 5, 422) * 0.035
    w, w2 = Worley(5, 423, du=j, dv=k), Worley(13, 424, du=j, dv=k)
    masque = 1 - lisse(0.25, 0.85, r + fbm(4, 4, 425) * 0.5)
    c = (1 - lisse(0.01, 0.075, w.bord)) * masque
    c2 = (1 - lisse(0.01, 0.06, w2.bord)) * lisse(0.45, 0.9, masque)
    op = np.clip(np.maximum(c, c2), 0, 1)
    halo = np.clip(np.exp(-w.bord * 9) * masque * 0.35, 0, 1)
    alb = melange(np.full((*r.shape, 3), 0.30, np.float32), np.array([0.07, 0.06, 0.05], np.float32), op)
    return alb, _bords(np.maximum(op, halo), r), 0.7 - op * 0.6, 0.05, np.full_like(r, 0.92)


def huile():
    r, a = _polaire()
    f = fbm(4, 5, 431)
    op = 1 - lisse(0.40, 0.47, r + f * 0.42)
    w = Worley(11, 432)
    gout = ((w.id > 0.6) * (1 - lisse(0.18, 0.24, w.f1 + 0.1 * w.id2))) * (1 - lisse(0.6, 0.85, r))
    op = np.maximum(op, gout)
    alb = rampe(norm01(f), (0, 0x14100c), (1, 0x2a2018))
    return alb, _bords(op * 0.92, r), 0.5 + 0.1 * op, 0.004, np.clip(0.10 + 0.5 * (1 - op), 0, 1)


def eraflure():
    u, v = C.grille()
    x, y = u * 2 - 1, v * 2 - 1
    s = lisse(0.1, 1.6, spectral(441, 1.2, 4, 400, (0.25, 18)) + spectral(442, 2.2, 1, 12) * 0.5)
    env = (1 - lisse(0.35, 0.8, np.abs(x))) * (1 - lisse(0.55, 0.95, np.abs(y)))
    alb = rampe(s, (0, 0x4a4038), (1, 0x1a1613))
    return alb, s * env * 0.9, 0.7 - s * 0.35, 0.02, np.full_like(u, 0.85)


def _peinture(m, seed, coul):
    op = m * lisse(-0.2, 0.55, fbm(5, 6, seed) + 0.32)
    alb = np.broadcast_to(np.array(coul, np.float32), (*m.shape, 3)) * (0.92 + 0.08 * norm01(spectral(seed + 9, 2, 2, 100)))[..., None]
    return alb, op, 0.5 + 0.2 * op, 0.003, np.full_like(m, 0.55)


def fleche():
    u, v = C.grille()
    x, y = np.abs(u * 2 - 1), v * 2 - 1
    b = y * 1.15 + x * 0.6  # chevrons, pointe vers v croissant
    m = lisse(0.0, 0.02, 0.62 - b) * lisse(0.0, 0.02, b - 0.10) * lisse(0, 0.02, 0.78 - x)
    m2 = lisse(0.0, 0.02, 0.0 - b) * lisse(0.0, 0.02, b + 0.52) * lisse(0, 0.02, 0.78 - x)
    return _peinture(np.maximum(m, m2), 451, (0.93, 0.92, 0.88))


def bande():
    u, v = C.grille()
    m = lisse(0, 0.02, 0.82 - np.abs(u * 2 - 1)) * lisse(0, 0.02, 0.5 - np.abs(v * 2 - 1))
    d = ((u + v) * 5) % 1.0
    alb, op, h, amp, rug = _peinture(m, 461, (1, 1, 1))
    alb = np.where((d < 0.5)[..., None], np.array([0.90, 0.68, 0.10], np.float32), np.array([0.09, 0.085, 0.08], np.float32)).astype(np.float32)
    return alb, op, h, amp, rug


def poussiere():
    r, a = _polaire()
    d = r + fbm(4, 6, 471) * 0.5
    op = (1 - lisse(0.15, 0.85, d)) * (0.65 + 0.35 * norm01(spectral(472, 1.8, 4, 300)))
    alb = rampe(norm01(spectral(473, 2, 2, 200)), (0, 0xa8957c), (1, 0xd0bda0))
    return alb, _bords(op * 0.85, r), 0.5 + op * 0.1, 0.02, np.full_like(r, 0.95)


def generer(exe, sortie, tmp, basisu, png=None):
    a, n = np.zeros((512, 1024, 4), np.uint8), np.zeros((512, 1024, 4), np.uint8)
    for k, g in enumerate(GENRES):
        alb, op, h, amp, rug = globals()[g]()
        h = np.clip(h, 0, 1).astype(np.float32)
        nn = C.normales(h, amp, 1.0)
        A = np.dstack([alb, np.clip(op, 0, 1)])
        B = np.dstack([nn[..., 0] * 0.5 + 0.5, nn[..., 1] * 0.5 + 0.5, rug, C.occlusion(h, amp, 1.0, 8)])
        i, j = divmod(k, 4)
        for d, s in ((a, A), (n, B)):
            t = s.reshape(256, 4, 256, 4, 4).mean((1, 3))
            d[i * 256:(i + 1) * 256, j * 256:(j + 1) * 256] = (np.clip(t, 0, 1) * 255 + 0.5).astype(np.uint8)
    t = {}
    for nom, im, opt in (('decals.a', a, ['-q', '200']), ('decals.n', n, ['-uastc', '-uastc_level', '1', '-uastc_rdo_l', '2', '-linear'])):
        p = os.path.join(tmp, nom + '.png')
        Image.fromarray(im).save(p)
        if png:
            os.makedirs(png, exist_ok=True)
            Image.fromarray(im).save(os.path.join(png, nom + '.png'))
        f = os.path.join(sortie, nom + '.ktx2')
        basisu(exe, p, f, *opt, '-mipmap', '-mip_clamp', '-mip_smallest', '16')
        t[f] = os.path.getsize(f)
    return t
