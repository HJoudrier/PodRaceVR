"""Recettes des couches PBR. Chaque recette renvoie un dictionnaire :
  alb   albédo sRVB [N, N, 3]        h     hauteur 0..1       amp   relief total (m)
  taille côté de la tuile (m)        rug   rugosité 0..1      metal (base, seuil haut, seuil bas) : métallicité lue dans la hauteur"""
import numpy as np
import champs as C
from champs import (fbm, perlin, spectral, rides, Worley, warp, flou, lisse, norm01, melange, rampe, courbure,
                    erosion_hydraulique, erosion_thermique, estampe)


def _grain(seed, haut=420, bas=60):
    return spectral(seed, 0.6, bas, haut)


def _teinte(alb, val, amt):
    """Variation de valeur multiplicative (val centré, écart type ~1)."""
    return np.clip(alb * (1 + val[..., None] * amt), 0, 1)


def sand():
    base = spectral(1, 3.0, 1, 24)
    ond = rides(2, 26, 1.35, 0.35, 0.5) * lisse(-0.6, 1.4, spectral(3, 2.6, 1, 6))
    g = _grain(4)
    w = Worley(120, 5)
    galets = np.where((w.id > 0.955) & (w.f1 < 0.34 + 0.2 * w.id2), np.sqrt(np.clip(1 - (w.f1 / (0.34 + 0.2 * w.id2)) ** 2, 0, 1)), 0)
    h = norm01(base * 0.55 + ond * 0.16 + g * 0.035) * 0.75
    h = np.maximum(h, h + galets * 0.22)
    alb = rampe(norm01(base * 0.5 + spectral(6, 2, 3, 60) * 0.5 + g * 0.3, 1, 99), (0, 0xb18a5c), (0.5, 0xcfa878), (1, 0xe2c69a))
    alb = _teinte(alb, g, 0.055)
    # grains sombres et clairs isolés
    iso = np.random.default_rng(7).uniform(0, 1, (C.N, C.N)).astype(np.float32)
    alb = melange(alb, np.array([0.42, 0.33, 0.25], np.float32), (iso > 0.985) * 0.55)
    alb = melange(alb, np.array([0.97, 0.92, 0.82], np.float32), (iso < 0.012) * 0.5)
    gal = rampe(w.id2, (0, 0x8a6a4a), (0.5, 0xb09478), (1, 0xd8c8ae))
    alb = melange(alb, gal, np.clip(galets * 3, 0, 1))
    return dict(alb=alb, h=h, amp=0.035, taille=2.5, rug=np.clip(0.9 - galets * 0.2 + g * 0.02, 0, 1))


def sandRipple():
    env = lisse(-1.6, 0.8, spectral(12, 2.6, 1, 5))
    du, dv = spectral(13, 3.4, 1, 10) * 0.012, spectral(14, 3.4, 1, 10) * 0.012
    r = warp(rides(11, 11, np.pi / 2 - 0.12, 0.2, 0.2), du, dv)
    # profil dissymétrique : face au vent douce, face sous le vent raide
    r = r + 0.42 * (np.roll(r, 7, 0) - np.roll(r, -7, 0)) * -0.55
    c = 1 - np.abs(np.clip(r, -1.2, 1.2) / 1.2 - 0.35) ** 1.5
    r2 = warp(rides(15, 30, np.pi / 2 + 0.2, 0.25, 0.3), du, dv) * 0.5
    g = _grain(16)
    h = norm01(norm01(c) * env * 1.0 + spectral(17, 3, 1, 8) * 0.12 + r2 * 0.07 + g * 0.018)
    crete = norm01(courbure(h, 9))
    alb = rampe(norm01(h * 0.8 + spectral(18, 2, 2, 40) * 0.08 + g * 0.05, 1, 99), (0, 0xad8353), (0.45, 0xcda573), (1, 0xe6cb9f))
    alb = _teinte(alb, g, 0.05)
    alb = _teinte(alb, crete * 2 - 1, 0.06)  # grains grossiers sur les crêtes
    return dict(alb=alb, h=h, amp=0.055, taille=2.5, rug=np.clip(0.88 + g * 0.02, 0, 1))


def _facettes(seed, n, etire=1.0, force=0.5):
    """Blocs de roche fracturée : chaque cellule est un plan incliné, bords ébréchés."""
    du, dv = fbm(6, 5, seed + 1) * 0.02, fbm(6, 5, seed + 2) * 0.02
    w = Worley(n, seed, etire=etire, du=du, dv=dv)
    a = w.id * 2 * np.pi
    plan = (np.cos(a) * w.dx + np.sin(a) * w.dy) * force + w.id2 * 0.6
    return w, plan


def _fissures(seed, n, larg=0.03, etire=1.0, du=0, dv=0):
    j = fbm(10, 5, seed + 3) * 0.018
    k = fbm(10, 5, seed + 4) * 0.018
    w = Worley(n, seed, etire=etire, du=du + j, dv=dv + k)
    l = larg * (0.35 + 1.3 * norm01(fbm(5, 3, seed + 5)))
    return 1 - lisse(0, l, w.bord), w


def _blocs(seed, n, etire, force, du=0, dv=0):
    """Blocs de tailles inégales, chacun un plan incliné : cassures nettes sans trait de fissure dessiné."""
    w = Worley(n, seed, etire=etire, du=du, dv=dv, regulier=False)
    a = w.id * 2 * np.pi
    return w, np.clip((np.cos(a) * w.dx + np.sin(a) * w.dy) * force, -0.7, 0.7) + (w.id2 - 0.5)


def _terrasses(x, k, raide=0.75):
    """Quantifie un champ en marches adoucies : corniches et ressauts d'érosion."""
    y = x * k
    f = y - np.floor(y)
    return (np.floor(y) + lisse(raide, 1.0, f) * 0.85 + f * 0.15) / k


def rock():
    du, dv = fbm(5, 6, 21) * 0.045, fbm(5, 6, 22) * 0.045
    w1, p1 = _blocs(23, 4, 0.8, 0.75, du, dv)
    w2, p2 = _blocs(24, 10, 0.8, 0.7, du * 0.7, dv * 0.7)
    w3, p3 = _blocs(25, 26, 0.9, 0.6, du * 0.4, dv * 0.4)
    # bruit de crêtes décalé par bloc : la texture se rompt d'un bloc à l'autre
    cr = warp(fbm(4, 7, 26, 0.52, 'crete'), du * 2 + (w1.id - 0.5) * 0.7, dv * 2 + (w1.id2 - 0.5) * 0.7)
    ter = _terrasses(norm01(spectral(27, 2.8, 1, 40)), 7)
    f = spectral(28, 2.5, 2, 380)
    h = p1 * 0.46 + p2 * 0.27 + p3 * 0.11 + cr * 0.42 + ter * 0.65 + f * 0.03
    h = norm01(h, 0.05, 99.95)
    h = erosion_thermique(h * 0.075, 14, 0.0022) / 0.075
    h = erosion_hydraulique(h * 0.05, 30000, 40, 31) / 0.05
    fi, _ = _fissures(32, 2, 0.022)
    fi = fi * lisse(0.0, 0.9, spectral(37, 2.2, 1, 5))
    h = norm01(h - fi * 0.16, 0.05, 99.95)
    cur, cur2 = courbure(h, 3), courbure(h, 14)
    g = _grain(38)
    t = norm01(spectral(39, 2.2, 1, 90) * 0.55 + (w2.id - 0.5) * 0.8 + (w1.id - 0.5) * 0.6 + h * 1.4, 1, 99)
    alb = rampe(t, (0, 0x6d5f52), (0.35, 0x8b7b6a), (0.7, 0xa39280), (1, 0xbcad9a))
    alb = _teinte(alb, g, 0.035)
    alb = _teinte(alb, cur, 0.11)
    alb = _teinte(alb, cur2, 0.13)
    oxyde = lisse(0.6, 2.0, spectral(40, 2.6, 1, 60))
    alb = melange(alb, alb * np.array([1.1, 0.9, 0.74], np.float32), oxyde * 0.7)
    alb = melange(alb, alb * 0.45, np.clip(fi * 0.9, 0, 1))
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.55, taille=4.0, rug=np.clip(0.82 - cur * 0.07 + g * 0.015 + oxyde * 0.05, 0, 1))


def rockStrata():
    u, v = C.grille()
    r = np.random.default_rng(51)
    du, dv = fbm(5, 6, 52) * 0.05, fbm(6, 6, 53) * 0.016
    # bancs : bruit 1D de la hauteur (durs en saillie, tendres en retrait), légèrement ondulé et faillé par blocs
    w1, p1 = _blocs(54, 3, 3.2, 0.6, du, dv)
    w2, p2 = _blocs(55, 7, 3.4, 0.6, du * 0.7, dv * 0.8)
    w3, p3 = _blocs(56, 20, 2.4, 0.5, du * 0.4, dv * 0.6)
    vv = (v + dv + spectral(57, 3.6, 1, 6) * 0.010 + (w1.id - 0.5) * 0.012) % 1.0
    y = np.arange(C.N) / C.N

    def profil(k0, k1, beta, seed):
        q = np.random.default_rng(seed)
        a = sum(q.uniform(0.5, 1) / k ** beta * np.cos(2 * np.pi * (k * y + q.uniform())) for k in range(k0, k1))
        a = (a - a.mean()) / a.std()
        return np.interp(vv, np.append(y, 1.0), np.append(a, a[0])).astype(np.float32)
    banc = profil(3, 26, 0.6, 58)
    banc = np.tanh(banc * 1.6)                              # bancs francs, transitions courtes
    lam = profil(40, 170, 0.5, 59) * (0.35 + 0.65 * norm01(fbm(5, 4, 60)))
    ter = _terrasses(norm01(spectral(62, 2.7, 1, 50, (0.7, 2.6))), 8)
    f = spectral(63, 2.5, 2, 380, (1, 1.5))
    h = banc * 0.17 + p1 * 0.34 + p2 * 0.26 + p3 * 0.12 + ter * 0.75 + lam * 0.022 + f * 0.03
    h = norm01(h, 0.05, 99.95)
    h = erosion_thermique(h * 0.085, 10, 0.0028) / 0.085
    h = norm01(erosion_hydraulique(h * 0.045, 24000, 36, 64) / 0.045, 0.05, 99.95)
    cur, cur2 = courbure(h, 3), courbure(h, 14)
    g = _grain(65)
    ton = profil(2, 14, 0.4, 66) * 0.16 + lam * 0.035 + (w2.id2 - 0.5) * 0.24 + spectral(67, 2.2, 2, 60) * 0.05
    alb = rampe(np.clip(0.36 + ton + h * 0.28, 0, 1), (0, 0x74462f), (0.3, 0x986443), (0.6, 0xba8660), (1, 0xdfbb97))
    alb = _teinte(alb, g, 0.035)
    alb = _teinte(alb, cur, 0.10)
    alb = _teinte(alb, cur2, 0.15)
    coul = lisse(0.9, 2.6, spectral(68, 2.2, 1, 90, (0.4, 3.0)))
    alb = melange(alb, alb * np.array([0.66, 0.6, 0.56], np.float32), coul * 0.32)  # coulures de vernis du désert
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.75, taille=6.0, rug=np.clip(0.86 - coul * 0.18 - cur * 0.05, 0, 1))


def cliff():
    du, dv = fbm(5, 6, 71) * 0.04, fbm(5, 6, 72) * 0.05
    w1, p1 = _blocs(73, 6, 0.32, 0.9, du, dv)            # dalles verticales
    w2, p2 = _blocs(74, 13, 0.45, 0.75, du * 0.7, dv * 0.7)
    w3, p3 = _blocs(75, 32, 0.7, 0.6, du * 0.4, dv * 0.4)
    cr = warp(fbm(6, 6, 76, 0.52, 'crete', fy=3), du + (w1.id - 0.5) * 0.6, dv + (w1.id2 - 0.5) * 0.6)
    ter = _terrasses(norm01(spectral(82, 2.7, 1, 40, (1.0, 1.7))), 8)   # corniches
    f = spectral(83, 2.5, 2, 380)
    h = norm01(p1 * 0.62 + p2 * 0.30 + p3 * 0.12 + cr * 0.34 + ter * 0.75 + f * 0.03, 0.05, 99.95)
    h = erosion_thermique(h * 0.09, 12, 0.0028) / 0.09
    h = erosion_hydraulique(h * 0.05, 30000, 40, 77) / 0.05
    fi, _ = _fissures(84, 3, 0.02, 0.5)
    fi = fi * lisse(0.0, 0.8, spectral(85, 2.2, 1, 5))
    h = norm01(h - fi * 0.2, 0.05, 99.95)
    cur, cur2 = courbure(h, 3), courbure(h, 16)
    g = _grain(78)
    t = norm01(spectral(79, 2.3, 1, 70) * 0.5 + (w2.id2 - 0.5) * 0.8 + (w1.id - 0.5) * 0.7 + h * 1.4, 1, 99)
    alb = rampe(t, (0, 0x5e564c), (0.4, 0x837868), (0.75, 0x9f9382), (1, 0xbdb2a1))
    alb = _teinte(alb, g, 0.035)
    alb = _teinte(alb, cur, 0.11)
    alb = _teinte(alb, cur2, 0.15)
    coul = lisse(0.6, 2.0, spectral(80, 2.0, 1, 200, (0.3, 4.0)))
    alb = melange(alb, alb * np.array([0.68, 0.64, 0.61], np.float32), coul * 0.5)
    alb = melange(alb, alb * 0.45, fi)
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.95, taille=7.0, rug=np.clip(0.85 - coul * 0.15 - cur * 0.06, 0, 1))


def gravel():
    r = np.random.default_rng(91)

    def caillou(x, y, r):
        p = r.uniform(1.9, 3.2)
        a, b, c = r.uniform(0, 6.28, 3)
        th = np.arctan2(y, x)
        rr = (np.abs(x) ** p + np.abs(y) ** p) ** (1 / p) * (1 + 0.09 * np.sin(2 * th + a) + 0.07 * np.sin(3 * th + b) + 0.04 * np.sin(5 * th + c))
        z = np.clip(1 - rr ** 2.6, 0, 1) ** 0.5
        return (rr < 1).astype(np.float32), z
    fond = norm01(spectral(92, 1.6, 4, 300)) * 0.2
    h, i, lx, _ = estampe(3600, 93, caillou, lambda r: (lambda s: (s, s * r.uniform(0.6, 0.95)))(4 + 20 * r.power(0.45) * r.uniform(0.3, 1)),
                          prof=lambda k, r: r.uniform(0.0, 0.9) * (0.3 + 0.7 * k), fond=fond, bombe=0.12)
    f = spectral(94, 1.8, 6, 300)
    h = norm01(h + f * 0.02, 0.02, 99.98)
    base = np.array([(0x8f, 0x86, 0x7a), (0xa7, 0x9b, 0x8a), (0x74, 0x6b, 0x62), (0xb5, 0xa6, 0x90), (0x8c, 0x75, 0x62), (0x9c, 0x98, 0x92)], np.float32) / 255
    alb = base[(i * 997).astype(int) % 6] * (0.82 + 0.36 * ((i * 7919) % 1.0))[..., None]
    sol = rampe(norm01(f), (0, 0x5f5346), (1, 0x8d7c68))
    alb = np.where((i > 0)[..., None], alb, sol)
    alb = _teinte(alb, _grain(95), 0.07)
    alb = _teinte(alb, courbure(h, 3), 0.12)
    ao = C.occlusion(h, 0.05, 1.6)
    alb = alb * (0.62 + 0.38 * ao)[..., None]
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.05, taille=1.6, rug=np.clip(0.78 + f * 0.02 + (i == 0) * 0.12, 0, 1))


def snow():
    b = spectral(101, 3.2, 1, 20)
    # sastrugi : langues d'érosion allongées dans le vent
    s = warp(spectral(102, 2.7, 2, 70, (1.6, 0.5)), spectral(103, 3, 1, 8) * 0.02, 0)
    s = flou(np.maximum(s, -0.3), 1.5)
    g = _grain(104, 500, 90)
    cr = np.random.default_rng(105).uniform(0, 1, (C.N, C.N)).astype(np.float32)
    h = norm01(b * 0.6 + s * 0.15 + g * 0.022)
    alb = rampe(norm01(h * 0.8 + spectral(106, 2, 2, 60) * 0.06, 1, 99), (0, 0xd3dde9), (0.5, 0xe6ecf3), (1, 0xf5f7fa))
    alb = _teinte(alb, g, 0.018)
    rug = np.clip(0.72 + g * 0.05 - (cr > 0.992) * 0.5, 0.12, 1)  # cristaux orientés : étincelles
    return dict(alb=alb, h=h, amp=0.09, taille=3.5, rug=rug)


def ice():
    f1, w1 = _fissures(111, 4, 0.02)
    f2, w2 = _fissures(115, 9, 0.012)
    f2 = f2 * lisse(-0.2, 1.0, spectral(116, 2.2, 1, 6))
    voile = norm01(np.minimum(np.abs(spectral(117, 2.6, 1, 60)), np.abs(spectral(118, 2.6, 1, 60))), 0, 97)
    prof = norm01(spectral(119, 2.8, 1, 20) + (w1.id - 0.5) * 1.4)
    wb = Worley(70, 120)
    bulles = ((wb.id > 0.86) & (wb.f1 < 0.13 + 0.1 * wb.id2)) * lisse(0, 1.2, spectral(121, 2, 1, 5))
    h = norm01(spectral(122, 2.8, 1, 30) * 0.10 + (w1.id2 - 0.5) * 0.18 - f1 * 0.30 - f2 * 0.12 + _grain(123) * 0.004, 0.02, 100)
    alb = rampe(prof, (0, 0x6f9fbf), (0.5, 0x9cc4da), (1, 0xc9e2ee))
    blanc = np.clip(f1 * 0.75 + f2 * 0.6 + bulles * 0.6 + (1 - voile) ** 6 * 0.45, 0, 1)
    # plans de fracture internes : voile clair d'un côté des fissures
    blanc = np.clip(blanc + np.exp(-w1.bord * 9) * 0.32 * (w1.id > 0.4), 0, 1)
    alb = melange(alb, np.array([0.93, 0.965, 0.98], np.float32), blanc)
    givre = lisse(0.4, 1.6, spectral(124, 2.0, 2, 120))
    alb = melange(alb, np.array([0.9, 0.94, 0.97], np.float32), givre * 0.45)
    rug = np.clip(0.1 + givre * 0.42 + blanc * 0.22, 0, 1)
    return dict(alb=alb, h=h, amp=0.05, taille=3.5, rug=rug)


def lava():
    du, dv = fbm(5, 5, 131) * 0.045, fbm(5, 5, 132) * 0.045
    w = Worley(5, 133, du=du, dv=dv)
    w2 = Worley(15, 134, du=du * 0.8, dv=dv * 0.8)
    fend = 1 - lisse(0.0, 0.13, w.bord)
    fend2 = (1 - lisse(0.0, 0.07, w2.bord)) * lisse(-0.1, 1.0, spectral(135, 2.2, 1, 6))
    cordes = warp(rides(136, 34, 0.7, 0.3, 0.45), du * 1.3, dv * 1.3)
    f = spectral(137, 2.0, 2, 320)
    bul = Worley(90, 138)
    trous = (bul.id > 0.7) * (1 - lisse(0.1, 0.35, bul.f1))
    h = 0.62 + 0.2 * (w.id - 0.5) + 0.05 * cordes * lisse(-0.3, 0.8, spectral(139, 2.4, 1, 6)) + f * 0.035 - trous * 0.07
    h = h * (1 - fend) + 0.05 * fend
    h = h - fend2 * 0.30 * (1 - fend)
    h = norm01(h, 0.02, 99.98)
    cur = courbure(h, 4)
    alb = rampe(norm01(f + (w.id - 0.5) * 2, 1, 99), (0, 0x2c2725), (0.5, 0x443c38), (1, 0x635850))
    alb = _teinte(alb, _grain(140), 0.07)
    alb = _teinte(alb, cur, 0.2)
    chaud = np.clip(np.maximum(fend, fend2 * 0.8), 0, 1) ** 1.3
    alb = melange(alb, np.array([0.55, 0.17, 0.06], np.float32), chaud)
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.22, taille=5.0, rug=np.clip(0.8 - cur * 0.1 - (w.id > 0.6) * 0.12, 0, 1))


def _brin(courbe=0.35):
    def forme(x, y, r):
        c = r.uniform(-courbe, courbe)
        yy = y - c * (1 - x * x) * 4
        larg = np.clip((1 - x) * 0.55, 0, 1) ** 0.55
        m = (np.abs(yy) < larg) & (np.abs(x) < 1)
        z = (1 - np.abs(yy) / (larg + 1e-6)) * 0.10 + 0.22 * (1 - (x - 0.1) ** 2)
        return m.astype(np.float32), np.where(m, z, 0)
    return forme


def grass():
    fond = norm01(spectral(151, 1.8, 3, 200)) * 0.16
    touffe = norm01(spectral(152, 2.2, 2, 14))
    h, i, lx, ly = estampe(15000, 153, _brin(), lambda r: (r.uniform(20, 52), r.uniform(2.0, 3.6)), prof=lambda k, r: 0.62 * k + r.uniform(0, 0.12), fond=fond)
    h = norm01(h * (0.75 + 0.25 * touffe), 0.02, 99.98)
    t = np.clip(i * 0.7 + 0.18 + 0.22 * lx * 0.5 + (touffe - 0.5) * 0.35, 0, 1)
    alb = rampe(t, (0, 0x2f4a1c), (0.4, 0x4f7a2c), (0.75, 0x7a9c40), (1, 0xa9b563))
    sec = ((i * 6131) % 1.0) > 0.9
    alb = np.where(sec[..., None], rampe(t, (0, 0x8a7440), (1, 0xc2ab6a)), alb)
    terre = rampe(norm01(spectral(154, 1.8, 4, 300)), (0, 0x3a2c1c), (1, 0x6a5236))
    alb = np.where((i > 0)[..., None], alb, terre)
    alb = alb * (0.45 + 0.62 * lisse(0.05, 0.75, h))[..., None]
    alb = _teinte(alb, 1 - np.abs(ly) * 3, 0.04)
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.09, taille=1.6, rug=np.clip(0.72 + (i == 0) * 0.2 - lisse(0.7, 1, h) * 0.12, 0, 1))


def moss():
    du, dv = fbm(6, 4, 161) * 0.03, fbm(6, 4, 162) * 0.03
    w = Worley(8, 163, du=du, dv=dv)
    w2 = Worley(26, 164, du=du * 0.5, dv=dv * 0.5)
    w3 = Worley(150, 165)
    cous = np.clip(1 - w.f1 ** 2 * 0.9, 0, 1)
    h = norm01(cous * 0.55 + np.clip(1 - w2.f1 ** 2, 0, 1) * 0.28 + np.clip(1 - w3.f1 ** 2 * 1.2, 0, 1) * 0.15 * (0.6 + 0.8 * w3.id) + spectral(166, 1.4, 8, 400) * 0.02, 0.02, 99.98)
    t = np.clip(h * 0.7 + (w3.id - 0.5) * 0.28 + (w2.id - 0.5) * 0.2, 0, 1)
    alb = rampe(t, (0, 0x2a3914), (0.35, 0x4b6322), (0.7, 0x74893a), (1, 0xa3ad5c))
    alb = melange(alb, rampe(t, (0, 0x4a3a1c), (1, 0x98874c)), lisse(0.7, 1.7, spectral(167, 2.2, 1, 12)) * 0.7)
    return dict(alb=alb, h=h, amp=0.06, taille=1.6, rug=np.clip(0.93 - h * 0.08, 0, 1))


def mud():
    """Terre battue humide : mottes, cailloux enfoncés, creux lissés par l'eau, quelques craquelures sur les parties sèches."""
    f1, w = _fissures(171, 5, 0.05)
    b = spectral(172, 2.3, 3, 18)
    mottes = spectral(173, 2.1, 6, 120)
    f = spectral(177, 1.8, 20, 420)
    w2 = Worley(46, 178)
    cail = np.clip(1 - (w2.f1 / (0.08 + 0.3 * w2.id2 ** 2) + 0.18 * mottes) ** 2, 0, 1) ** 0.5 * (w2.id > 0.86)
    sec = lisse(0.5, 1.4, b + mottes * 0.25)
    creux = lisse(0.2, -1.2, b + mottes * 0.3)
    h = norm01(b * 0.10 + mottes * 0.055 * (1 - 0.8 * creux) + f * 0.016 * (1 - 0.7 * creux) + cail * 0.12 - f1 * 0.16 * sec, 0.02, 99.98)
    alb = rampe(np.clip(0.42 + b * 0.10 + mottes * 0.07 + f * 0.05, 0, 1), (0, 0x3f2f20), (0.5, 0x6b533c), (1, 0x947a5c))
    alb = melange(alb, rampe(w2.id2, (0, 0x5d564c), (1, 0x9a9080)), cail * 0.45)
    alb = _teinte(alb, _grain(176), 0.035)
    alb = _teinte(alb, courbure(h, 4), 0.1)
    alb = alb * (1 - 0.20 * creux - 0.35 * f1 * sec)[..., None]
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.05, taille=3.0, rug=np.clip(0.88 - 0.42 * creux, 0.15, 1))


def bark():
    du, dv = fbm(5, 5, 181, fy=3) * 0.022, fbm(5, 4, 182) * 0.03
    w = Worley(9, 183, etire=0.33, du=du, dv=dv)
    w2 = Worley(22, 184, etire=0.45, du=du, dv=dv)
    sil = 1 - lisse(0, 0.34, w.bord)
    sil2 = 1 - lisse(0, 0.2, w2.bord)
    fib = spectral(185, 1.7, 3, 340, (0.8, 5.0))
    h = norm01(0.7 + (w.id - 0.5) * 0.24 + (w2.id - 0.5) * 0.22 - sil * 0.6 - sil2 * 0.2 + fib * 0.05, 0.03, 99.97)
    cur = courbure(h, 4)
    alb = rampe(np.clip(h * 0.75 + (w2.id2 - 0.5) * 0.25 + fib * 0.05, 0, 1), (0, 0x2a1b12), (0.35, 0x57402e), (0.7, 0x7d624a), (1, 0xa38a6e))
    alb = _teinte(alb, cur, 0.14)
    lich = lisse(1.1, 2.0, spectral(186, 2.0, 2, 80)) * lisse(0.45, 0.8, h)
    alb = melange(alb, np.array([0.55, 0.58, 0.45], np.float32), lich * 0.5)
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.07, taille=1.4, rug=np.clip(0.9 - cur * 0.05, 0, 1))


def wood():
    u, v = C.grille()
    r = np.random.default_rng(191)
    nb = 6  # planches verticales (fil selon v)
    pu = u * nb
    k = np.floor(pu).astype(int)
    fr = pu - k
    dec = r.uniform(0, 1, nb).astype(np.float32)[k]
    ton = r.uniform(-1, 1, nb).astype(np.float32)[k]
    jeu = 1 - lisse(0.0, 0.03, np.minimum(fr, 1 - fr))
    vv = (v + dec) % 1.0
    bout = 1 - lisse(0, 0.003, np.minimum(vv, 1 - vv))
    # cernes : champ de distance étiré, déformé autour des noeuds
    champ = spectral(192, 3.0, 1, 16, (1.0, 7.0))
    champ = warp(champ, 0, dec * 1.0)
    cern = np.sin((champ * 2.4 + fr * 2.0 + dec * 10) * 2 * np.pi * 2.2)
    fib = spectral(193, 1.5, 6, 500, (0.7, 22.0))
    pore = lisse(1.0, 2.4, spectral(194, 1.0, 40, 480, (1.0, 14.0)))
    fente = lisse(2.0, 2.9, spectral(195, 1.8, 6, 240, (0.9, 26.0)))
    h = norm01(0.75 + 0.05 * cern + 0.035 * fib - pore * 0.08 - fente * 0.35 - np.maximum(jeu, bout) * 0.7 + ton * 0.04, 0.03, 99.97)
    alb = rampe(np.clip(0.5 + 0.17 * cern + 0.09 * fib + ton * 0.16, 0, 1), (0, 0x62432a), (0.5, 0x8f6a47), (1, 0xb99470))
    gris = norm01(spectral(196, 2.4, 1, 20, (1, 3)))
    alb = melange(alb, alb.mean(-1, keepdims=True) * np.array([1.05, 1.0, 0.94], np.float32), lisse(0.3, 0.9, gris) * 0.6)  # bois grisé par le soleil
    alb = alb * (1 - 0.45 * pore - 0.6 * fente * 0.8)[..., None]
    alb = alb * (1 - 0.75 * np.maximum(jeu, bout))[..., None]
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.016, taille=1.4, rug=np.clip(0.74 + 0.05 * fib + jeu * 0.15, 0, 1))


def leaf():
    def feuille(x, y, r):
        larg = 0.92 * np.clip(1 - np.abs(x + 0.12) ** 2.2, 0, 1) ** 0.75
        m = (np.abs(x) < 1) & (np.abs(y) < larg)
        ner = np.exp(-(np.abs(y) / 0.07) ** 2)
        sec = np.abs(((x * 4.5 + np.abs(y) * 1.6) % 1.0) - 0.5) * 2
        z = 0.13 - 0.15 * (np.abs(y) / 0.8) ** 1.6 + 0.02 * sec - ner * 0.035
        return m.astype(np.float32), np.where(m, z, 0)
    fond = np.zeros((C.N, C.N), np.float32)
    h, i, lx, ly = estampe(2300, 201, feuille, lambda r: (lambda s: (s, s * r.uniform(0.38, 0.55)))(r.uniform(26, 50)), prof=lambda k, r: 0.8 * k, fond=fond, bombe=0.11)
    h = norm01(h, 0.02, 99.98)
    t = np.clip(0.25 + i * 0.55 + (lx * 0.12), 0, 1)
    alb = rampe(t, (0, 0x2c4a1c), (0.4, 0x46702a), (0.75, 0x6c9238), (1, 0x9db455))
    ner = np.exp(-(np.abs(ly) / 0.06) ** 2)
    sec = lisse(0.8, 1.0, np.abs(((lx * 4.5 + np.abs(ly) * 1.6) % 1.0) - 0.5) * 2)
    alb = melange(alb, np.array([0.66, 0.74, 0.42], np.float32), np.clip(ner * 0.55 + sec * 0.16, 0, 1) * (i > 0))
    jaune = ((i * 4801) % 1.0) > 0.93
    alb = np.where(jaune[..., None], alb * np.array([1.5, 1.15, 0.7], np.float32), alb)
    alb = alb * (0.42 + 0.66 * lisse(0.1, 0.8, h))[..., None]
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.12, taille=1.6, rug=np.clip(0.5 + 0.12 * ner + 0.1 * i, 0, 1))


def concrete():
    u, v = C.grille()
    b = spectral(211, 2.6, 1, 20)
    t = spectral(212, 1.8, 3, 160)
    g = _grain(213)
    wp = Worley(46, 214)
    pores = (wp.id > 0.72) * (1 - lisse(0.05 + 0.18 * wp.id2 ** 3, 0.09 + 0.2 * wp.id2 ** 3, wp.f1))
    # coffrage : panneaux de 2 x 2 par tuile, trous de banche
    fu, fv = np.abs(((u * 2) % 1.0) - 0.5) * 2, np.abs(((v * 2) % 1.0) - 0.5) * 2
    joint = np.maximum(lisse(0.988, 0.997, fu), lisse(0.988, 0.997, fv))
    cu, cv = ((u * 4 + 0.5) % 1.0) - 0.5, ((v * 4 + 0.5) % 1.0) - 0.5
    pair = ((np.floor(u * 4 + 0.5) % 2) == 1) & ((np.floor(v * 4 + 0.5) % 2) == 1)
    trou = pair * (1 - lisse(0.028, 0.036, np.hypot(cu, cv)))
    fi, _ = _fissures(215, 3, 0.012)
    fi = fi * lisse(0.5, 1.2, spectral(216, 2.4, 1, 5))
    pan = np.random.default_rng(217).uniform(-1, 1, (2, 2)).astype(np.float32)[(v * 2).astype(int) % 2, (u * 2).astype(int) % 2]
    h = norm01(0.8 + b * 0.02 + t * 0.012 + g * 0.006 + pan * 0.02 - pores * 0.22 - joint * 0.4 - trou * 0.55 - fi * 0.3, 0.0, 100)
    coul = lisse(0.5, 2.2, spectral(218, 2.0, 2, 160, (0.35, 5)))
    alb = rampe(np.clip(0.5 + b * 0.09 + t * 0.07 + pan * 0.08, 0, 1), (0, 0x77736c), (0.5, 0x9b968d), (1, 0xbdb8ae))
    alb = _teinte(alb, g, 0.04)
    alb = melange(alb, alb * np.array([0.66, 0.64, 0.6], np.float32), coul * 0.6)
    alb = alb * (1 - 0.5 * pores - 0.55 * joint - 0.7 * trou - 0.5 * fi)[..., None]
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.02, taille=4.0, rug=np.clip(0.8 + t * 0.03 - coul * 0.08, 0, 1))


def asphalt():
    w = Worley(150, 221)
    w2 = Worley(75, 222)
    a1 = np.clip(1 - (w.f1 / 0.62) ** 2, 0, 1) ** 0.5
    a2 = np.clip(1 - (w2.f1 / 0.6) ** 2, 0, 1) ** 0.5 * (w2.id > 0.45)
    b = spectral(223, 2.6, 1, 16)
    use = norm01(spectral(224, 2.4, 1, 12))
    fi, _ = _fissures(225, 3, 0.03)
    fi = 0.45 * fi * lisse(0.7, 1.5, spectral(232, 2.4, 1, 5))  # rares : un enrobé entretenu
    rep = lisse(0.9, 1.0, spectral(233, 2.6, 1, 4))  # rapiéçages
    h = norm01(np.maximum(a1 * 0.5 * (0.6 + 0.6 * w.id), a2 * 0.62) + b * 0.05 - fi * 0.8 + _grain(234) * 0.03, 0.02, 99.98)
    pierre = np.where(a2 * 0.62 > a1 * 0.5 * (0.6 + 0.6 * w.id), w2.id2, w.id2)
    expo = lisse(0.45, 0.85, h) * (0.35 + 0.65 * use)
    alb = rampe(norm01(b + _grain(235) * 0.5, 1, 99), (0, 0x2c2c2d), (1, 0x47464a))
    gran = rampe(pierre, (0, 0x5a5650), (0.5, 0x7d7a75), (0.85, 0x9a9184), (1, 0xb8b2aa))
    alb = melange(alb, gran, expo * 0.75)
    alb = melange(alb, alb * 0.93, rep)
    alb = alb * (1 - 0.7 * fi)[..., None]
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.012, taille=2.5, rug=np.clip(0.86 - 0.16 * use * lisse(0.5, 0.9, h) + rep * 0.05, 0, 1))


def _rayures(seed, nb, L=(30, 260), sens=None):
    """Rayures fines rasterisées par estampage."""
    def f(x, y, r):
        m = (np.abs(y) < 1) & (np.abs(x) < 1)
        return m.astype(np.float32), np.where(m, 1 - np.abs(y) * 0.6, 0)
    h, i, _, _ = estampe(nb, seed, f, lambda r: (r.uniform(*L), r.uniform(0.55, 1.1)), angle=(lambda r: r.normal(sens, 0.25)) if sens is not None else None,
                         prof=lambda k, r: 0, fond=np.zeros((C.N, C.N), np.float32))
    return h * (0.3 + 0.7 * i)


def metal():
    bross = spectral(241, 0.9, 20, 512, (0.03, 1.0))  # brossage selon u
    b = spectral(242, 2.6, 1, 20)
    ray = _rayures(243, 420)
    tache = lisse(0.4, 2.0, spectral(244, 2.2, 1, 60))
    h = norm01(0.7 + bross * 0.018 + b * 0.05 - ray * 0.16, 0.02, 100)
    alb = rampe(np.clip(0.5 + bross * 0.05 + b * 0.10, 0, 1), (0, 0xa4a7aa), (0.5, 0xc0c2c4), (1, 0xd9dadb))
    alb = melange(alb, alb * np.array([0.72, 0.68, 0.62], np.float32), tache * 0.55)
    alb = _teinte(alb, ray, 0.08)
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.0022, taille=1.0, rug=np.clip(0.30 + bross * 0.035 + tache * 0.24 + ray * 0.12, 0.05, 1), metal=(1, 0, 0))


def metalPainted():
    b = spectral(251, 2.4, 1, 30)
    peau = spectral(252, 1.4, 40, 160)
    e = norm01(spectral(253, 1.9, 2, 260) + spectral(254, 2.8, 1, 8) * 0.9)
    ecl = lisse(0.865, 0.885, e)                       # éclats de peinture jusqu'au métal
    lis = lisse(0.835, 0.862, e) * (1 - ecl)            # liseré d'apprêt
    ray = _rayures(255, 260, (20, 200))
    prof = lisse(0.55, 0.8, ray)
    ecl = np.maximum(ecl, prof)
    # la hauteur code l'épaisseur de peinture : < 0,35 = métal nu (métallicité lue par le shader)
    h = np.clip(0.80 + peau * 0.012 + b * 0.02 - lis * 0.22, 0.52, 1.0) * (1 - ecl) + (0.12 + 0.02 * b) * ecl
    sal = lisse(0.2, 2.0, spectral(256, 2.0, 2, 140, (0.6, 3)))
    alb = rampe(np.clip(0.5 + b * 0.09, 0, 1), (0, 0xc6c6c4), (1, 0xe2e2e0))
    alb = melange(alb, np.array([0.62, 0.58, 0.52], np.float32), lis * 0.8)
    alb = melange(alb, np.array([0.66, 0.66, 0.67], np.float32), ecl)
    alb = melange(alb, alb * np.array([0.7, 0.63, 0.55], np.float32), sal * 0.42)
    rug = 0.36 + peau * 0.015 + sal * 0.26 + lis * 0.25
    return dict(alb=np.clip(alb, 0, 1), h=np.clip(h, 0, 1).astype(np.float32), amp=0.0035, taille=1.6, rug=np.clip(rug * (1 - ecl) + 0.34 * ecl, 0.05, 1), metal=(0, 0.45, 0.25))


def metalRusty():
    e = norm01(spectral(261, 1.9, 1, 300) + spectral(262, 2.8, 1, 6) * 1.1, 1, 99)
    rouille = lisse(0.34, 0.52, e)
    f = spectral(263, 1.8, 3, 380)
    wp = Worley(80, 264)
    piq = (1 - lisse(0.12, 0.4, wp.f1)) * (wp.id > 0.5) * rouille
    cloq = np.clip(1 - Worley(30, 265).f1 ** 2, 0, 1) * rouille
    # hauteur > 0,5 : rouille (gonflée) ; dessous : métal
    h = np.clip(0.18 + 0.02 * f, 0, 0.3) * (1 - rouille) + (0.62 + 0.09 * f + cloq * 0.12 - piq * 0.12) * rouille
    h = np.clip(h, 0, 1)
    alb_m = rampe(np.clip(0.5 + f * 0.1, 0, 1), (0, 0x77767a), (1, 0xa4a3a4))
    alb_r = rampe(np.clip(0.5 + f * 0.16 + (e - 0.6) * 0.7, 0, 1), (0, 0x4a2416), (0.3, 0x74391e), (0.6, 0xa05a2c), (1, 0xc98a4c))
    alb = melange(alb_m, alb_r, rouille) * (1 - 0.45 * piq)[..., None]
    coul = lisse(0.6, 2.0, spectral(266, 2, 2, 160, (0.35, 5)))
    alb = melange(alb, alb * np.array([0.75, 0.6, 0.5], np.float32), coul * 0.5)
    return dict(alb=np.clip(alb, 0, 1), h=h.astype(np.float32), amp=0.006, taille=1.8, rug=np.clip(0.42 * (1 - rouille) + (0.88 + 0.03 * f) * rouille, 0, 1), metal=(0, 0.5, 0.3))


def rubber():
    g = _grain(271)
    w = Worley(110, 272)
    b = spectral(273, 2.4, 1, 30)
    ray = _rayures(274, 160, (15, 90))
    h = norm01(0.6 + np.clip(1 - w.f1 ** 2, 0, 1) * 0.12 + g * 0.02 + b * 0.02 - ray * 0.14, 0.02, 100)
    alb = rampe(np.clip(0.4 + b * 0.12 + g * 0.05 + ray * 0.3, 0, 1), (0, 0x232324), (1, 0x4a4948))
    pou = lisse(0.3, 2.0, spectral(275, 2.0, 1, 60))
    alb = melange(alb, np.array([0.42, 0.38, 0.33], np.float32), pou * 0.25)
    return dict(alb=alb, h=h, amp=0.002, taille=0.8, rug=np.clip(0.72 + pou * 0.14 + g * 0.02, 0, 1))


def leather():
    du, dv = fbm(9, 4, 281) * 0.012, fbm(9, 4, 282) * 0.012
    w = Worley(44, 283, du=du, dv=dv)
    w2 = Worley(95, 284, du=du, dv=dv)
    plis = lisse(0.75, 1.0, fbm(4, 4, 285, mode='crete', fy=7)) * 0.7
    c1, c2 = 1 - lisse(0, 0.22, w.bord), 1 - lisse(0, 0.2, w2.bord)
    h = norm01(0.75 + (w.id - 0.5) * 0.12 - c1 * 0.32 - c2 * 0.13 - plis * 0.4 + spectral(286, 2.4, 1, 20) * 0.03, 0.02, 100)
    use = lisse(0.2, 1.8, spectral(287, 2.4, 1, 30)) * lisse(0.4, 0.8, h)
    alb = rampe(np.clip(h * 0.6 + 0.2 + spectral(288, 2.2, 1, 40) * 0.06, 0, 1), (0, 0x3a2215), (0.6, 0x6e452b), (1, 0x8d5e3d))
    alb = melange(alb, np.array([0.66, 0.5, 0.36], np.float32), use * 0.4)
    return dict(alb=alb, h=h, amp=0.0035, taille=0.7, rug=np.clip(0.52 + use * 0.12 + c1 * 0.18, 0, 1))


def fabric():
    u, v = C.grille()
    n = 64
    x, y = u * n + fbm(6, 3, 291) * 0.35, v * n + fbm(6, 3, 292) * 0.35
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    dessus = ((i + j) % 2) == 0
    fx, fy = x - i - 0.5, y - j - 0.5
    ch = np.sqrt(np.clip(1 - (fx * 2.05) ** 2, 0, 1)) * (0.55 + 0.45 * np.cos(fy * np.pi))
    tr = np.sqrt(np.clip(1 - (fy * 2.05) ** 2, 0, 1)) * (0.55 + 0.45 * np.cos(fx * np.pi))
    torsion = np.where(dessus, np.sin((fy * 3 + fx * 2) * 6.283), np.sin((fx * 3 + fy * 2) * 6.283))
    r = np.random.default_rng(293)
    ton = np.where(dessus, r.uniform(-1, 1, n + 2).astype(np.float32)[i % n], r.uniform(-1, 1, n + 2).astype(np.float32)[j % n])
    b = spectral(294, 2.6, 1, 14)
    h = norm01(np.where(dessus, ch, tr) + torsion * 0.05 + b * 0.18, 0.02, 100)
    alb = rampe(np.clip(0.5 + ton * 0.16 + torsion * 0.05 + b * 0.05, 0, 1), (0, 0xa99b86), (1, 0xd8ccb6))
    alb = alb * (0.55 + 0.45 * lisse(0.1, 0.7, h))[..., None]
    return dict(alb=alb, h=h, amp=0.0035, taille=0.5, rug=np.clip(0.93 - h * 0.05, 0, 1))


def crystal():
    w, p = _facettes(301, 6, 1.0, 0.9)
    w2, p2 = _facettes(305, 15, 1.0, 0.7)
    ar = 1 - lisse(0, 0.05, w.bord)
    f = spectral(308, 2.4, 1, 60)
    h = norm01(p * 0.7 + p2 * 0.22 + f * 0.01, 0.02, 99.98)
    alb = rampe(np.clip(w.id * 0.6 + w2.id * 0.3 + f * 0.05, 0, 1), (0, 0x9fb4c4), (0.5, 0xc4d4de), (1, 0xeef6fa))
    alb = melange(alb, np.array([1, 1, 1], np.float32), np.clip(ar * 0.5 + (1 - lisse(0, 0.03, w2.bord)) * 0.25, 0, 1))
    return dict(alb=alb, h=h, amp=0.16, taille=2.0, rug=np.clip(0.12 + w2.id * 0.16 + ar * 0.2, 0, 1))


def salt():
    j, k = fbm(8, 5, 311) * 0.02, fbm(8, 5, 312) * 0.02
    w = Worley(4, 313, 0.8, du=j, dv=k)
    crete = np.exp(-(w.bord / 0.05) ** 1.2)
    f = spectral(314, 1.8, 2, 360)
    ef = np.clip(1 - Worley(60, 315).f1 ** 2, 0, 1) * np.exp(-(w.bord / 0.14) ** 1.5)
    h = norm01(crete * 0.65 + ef * 0.22 + f * 0.03 + (w.id - 0.5) * 0.05, 0.02, 99.98)
    alb = rampe(np.clip(0.5 + f * 0.08 + crete * 0.35 + (w.id - 0.5) * 0.25, 0, 1), (0, 0xc9bdac), (0.5, 0xe2dacd), (1, 0xf6f2ea))
    alb = _teinte(alb, _grain(316), 0.025)
    return dict(alb=alb, h=h, amp=0.06, taille=4.0, rug=np.clip(0.72 + f * 0.04 - crete * 0.1, 0, 1))


def clay():
    b = spectral(321, 2.8, 1, 16)
    ench = warp(spectral(322, 2.2, 2, 90, (1.8, 0.7)), fbm(4, 4, 323) * 0.05, fbm(4, 4, 324) * 0.05)  # enduit lissé à la main
    g = _grain(325)
    fi, _ = _fissures(326, 4, 0.022)
    fi = fi * lisse(0.0, 1.0, spectral(329, 2.4, 1, 5))
    ec = lisse(1.35, 1.5, spectral(330, 2.2, 2, 120))       # enduit décollé
    paille = _rayures(331, 260, (6, 22))
    h = norm01(0.75 + b * 0.05 + ench * 0.055 + g * 0.010 - fi * 0.35 - ec * 0.22 + paille * 0.03, 0.02, 99.98)
    alb = rampe(np.clip(0.55 + b * 0.08 + ench * 0.07 - ec * 0.3, 0, 1), (0, 0x94694a), (0.5, 0xb98c66), (1, 0xd9b28a))
    alb = _teinte(alb, g, 0.04)
    coul = lisse(0.7, 2.2, spectral(332, 2, 2, 160, (0.35, 4.5)))
    alb = alb * (1 - 0.5 * fi - 0.22 * coul)[..., None]
    alb = melange(alb, np.array([0.87, 0.77, 0.55], np.float32), paille * 0.4)
    return dict(alb=np.clip(alb, 0, 1), h=h, amp=0.035, taille=3.0, rug=np.clip(0.87 - coul * 0.08, 0, 1))


COUCHES = [sand, sandRipple, rock, rockStrata, cliff, gravel, snow, ice, lava, grass, moss, mud, bark, wood, leaf, concrete,
           asphalt, metal, metalPainted, metalRusty, rubber, leather, fabric, crystal, salt, clay]
