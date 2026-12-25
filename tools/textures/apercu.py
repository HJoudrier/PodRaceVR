"""Aperçu éclairé d'une ou plusieurs couches (contrôle visuel). Usage : python3 apercu.py SORTIE.png couche [couche...]"""
import sys, time
import numpy as np
from PIL import Image
import champs as C
import couches


def lin(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def eclaire(m, L=(0.55, 0.5, 0.55)):
    n = C.normales(m['h'], m['amp'], m['taille'])
    ao = C.occlusion(m['h'], m['amp'], m['taille'])
    L = np.array(L) / np.linalg.norm(L)
    V = np.array([0, 0, 1.0])
    H = (L + V) / np.linalg.norm(L + V)
    nl, nh = np.clip(n @ L, 0, 1), np.clip(n @ H, 0, 1)
    a2 = np.clip(m['rug'], 0.05, 1) ** 4
    D = a2 / (np.pi * (nh * nh * (a2 - 1) + 1) ** 2)
    spec = D * 0.04 / (4 * 0.5) * nl
    c = lin(m['alb']) * (nl * 1.5 + 0.35 * ao)[..., None] + spec[..., None]
    return srgb(c)


if __name__ == '__main__':
    noms = sys.argv[2:] or [f.__name__ for f in couches.COUCHES]
    S = 512
    out = []
    for nom in noms:
        t = time.time()
        m = getattr(couches, nom)()
        im = Image.fromarray((eclaire(m) * 255).astype(np.uint8)).resize((S, S), Image.LANCZOS)
        out.append(np.asarray(im))
        print(nom, round(time.time() - t, 1), 's  h moy %.2f  rug %.2f' % (m['h'].mean(), m['rug'].mean()), flush=True)
    col = 4 if len(out) > 3 else len(out)
    while len(out) % col:
        out.append(np.zeros((S, S, 3), np.uint8))
    Image.fromarray(np.concatenate([np.concatenate(out[i:i + col], 1) for i in range(0, len(out), col)], 0)).save(sys.argv[1])
