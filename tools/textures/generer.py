"""Génère les jeux PBR répétables du jeu (assets/textures) : couches (champs.py + couches.py), décalcomanies, manifeste JS.

  python3 tools/textures/generer.py [--basisu CHEMIN] [--png DOSSIER] [couche ...]

Emballage par couche, fichiers KTX2 :
  <couche>.a.<1024|512>.ktx2 : RVB = albédo sRVB, A = hauteur             (Basis ETC1S)
  <couche>.n.512.ktx2        : R, V = normale xy, B = rugosité, A = AO    (Basis UASTC + RDO, zstd)
Les normales restent en 512 à tous les paliers : en 1024 elles pèseraient 25 Mo de plus ; la normale de détail apporte le grain.
Les mipmaps du second sont calculés ici : normales moyennées puis renormalisées, la variance perdue est versée dans la
rugosité (anticrénelage spéculaire précalculé, d'après Toksvig). Les textures sont ensuite rangées à l'exécution dans
deux texture arrays. basisu 1.16 : `npm pack basisu` (binaire de l'encodeur, licence Apache 2.0, non livré)."""
import json, os, shutil, struct, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
import champs as C
import couches
import decalques

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.normpath(os.path.join(ICI, '..', '..'))
SORTIE = os.path.join(RACINE, 'assets', 'textures')
TAILLES = (1024, 512)
TAILLE_N = 512


def lin(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def srgb(c): return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 0, 1) ** (1 / 2.4) - 0.055)
def moitie(a): return (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4
def u8(a): return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)


def basisu(exe, png, ktx, *opts):
    r = subprocess.run([exe, '-ktx2', '-file', png, '-output_file', ktx, *opts], capture_output=True, text=True)
    if r.returncode or not os.path.exists(ktx):
        raise RuntimeError(r.stdout[-2000:] + r.stderr[-2000:])


def assembler(niveaux, ktx):
    """Fusionne des KTX2 UASTC sans mipmaps en un seul fichier avec mipmaps, supercompressé en zstd (via node)."""
    subprocess.run(['node', os.path.join(ICI, 'assembler.mjs'), ktx, *niveaux], check=True)


def encoder(exe, nom, alb, h, n, rug, ao, tmp):
    """alb sRVB, h, n (3), rug, ao en 1024 : écrit les fichiers et renvoie leurs tailles."""
    tailles = {}
    al = lin(alb)
    niv = [(al, h, n, rug, ao)]
    while niv[-1][1].shape[0] > 1:
        a, hh, nn, r, o = niv[-1]
        m = moitie(nn)
        niv.append((moitie(a), moitie(hh), m, moitie(r ** 2) ** 0.5, moitie(o)))
    for t in TAILLES:
        k = int(np.log2(C.N // t))
        a, hh = niv[k][0], niv[k][1]
        p = os.path.join(tmp, f'{nom}.a.{t}.png')
        Image.fromarray(np.dstack([u8(srgb(a)), u8(hh)])).save(p)
        f = os.path.join(SORTIE, f'{nom}.a.{t}.ktx2')
        basisu(exe, p, f, '-q', '88' if t == 1024 else '128', '-comp_level', '2', '-mipmap', '-no_multithreading')
        tailles[f] = os.path.getsize(f)
        if t != TAILLE_N:
            continue
        morceaux = []
        for j in range(k, len(niv)):
            _, _, m, r, o = niv[j]
            l = np.linalg.norm(m, axis=-1)
            d = m / np.maximum(l, 1e-4)[..., None]
            var = np.clip((1 - l) / np.maximum(l, 1e-3), 0, 0.09)       # variance des normales perdue dans ce niveau
            r2 = np.clip((r ** 4 + 2 * var) ** 0.25, 0, 1)
            p = os.path.join(tmp, f'{nom}.n.{t}.{j}.png')
            Image.fromarray(np.dstack([u8(d[..., 0] * 0.5 + 0.5), u8(d[..., 1] * 0.5 + 0.5), u8(r2), u8(o)])).save(p)
            q = p[:-4] + '.ktx2'
            basisu(exe, p, q, '-uastc', '-uastc_level', '1', '-uastc_rdo_l', RDO, '-uastc_rdo_d', '32768', '-linear', '-ktx2_no_zstandard', '-no_multithreading')
            morceaux.append(q)
        f = os.path.join(SORTIE, f'{nom}.n.{t}.ktx2')
        assembler(morceaux, f)
        tailles[f] = os.path.getsize(f)
    return tailles


RDO = '4.5'


def couche(exe, f, tmp, png):
    nom = f.__name__
    m = f()
    h = m['h'].astype(np.float32)
    n = C.normales(h, m['amp'], m['taille'])
    ao = C.occlusion(h, m['amp'], m['taille']) ** 1.15
    if png:
        os.makedirs(png, exist_ok=True)
        Image.fromarray(u8(m['alb'])).save(os.path.join(png, nom + '.alb.png'))
        Image.fromarray(u8(h)).save(os.path.join(png, nom + '.h.png'))
        Image.fromarray(u8(np.dstack([n * 0.5 + 0.5]))).save(os.path.join(png, nom + '.n.png'))
    t = encoder(exe, nom, m['alb'], h, n, np.clip(m['rug'], 0.04, 1).astype(np.float32), ao, tmp)
    moy = lin(m['alb']).reshape(-1, 3).mean(0)
    info = dict(moy=[round(float(x), 4) for x in moy], rug=round(float(m['rug'].mean()), 3), h=round(float(h.mean()), 3),
                taille=m['taille'], amp=m['amp'], metal=list(m.get('metal', (0, 0, 0))))
    return nom, info, t


def main():
    a = sys.argv[1:]
    def opt(n, d):
        if n in a:
            i = a.index(n); v = a[i + 1]; del a[i:i + 2]; return v
        return d
    exe = opt('--basisu', os.environ.get('BASISU') or shutil.which('basisu'))
    png = opt('--png', None)
    procs = int(opt('--procs', '2'))
    if not exe:
        sys.exit("basisu introuvable : npm pack basisu, puis --basisu .../bin/linux/x64/basisu")
    os.makedirs(SORTIE, exist_ok=True)
    fich = os.path.join(ICI, 'manifeste.json')
    man = json.load(open(fich)) if os.path.exists(fich) else {}
    tot = 0
    with tempfile.TemporaryDirectory() as tmp:
        choix = [f for f in couches.COUCHES if not a or f.__name__ in a]
        with ThreadPoolExecutor(procs) as ex:
            for nom, info, t in ex.map(lambda f: couche(exe, f, tmp, png), choix):
                man[nom] = info
                tot += sum(t.values())
                print(nom, {os.path.basename(k).split('.', 1)[1]: round(v / 1024) for k, v in t.items()}, 'Ko', flush=True)
                json.dump(man, open(fich, 'w'), indent=1)
        if not a or 'decals' in a:
            for f, v in decalques.generer(exe, SORTIE, tmp, basisu, png).items():
                print(os.path.basename(f), round(v / 1024), 'Ko', flush=True)
                tot += v
    with open(os.path.join(RACINE, 'js', 'gfx', 'materials', 'layers.js'), 'w') as f:
        f.write('// Fichier généré par tools/textures/generer.py : ne pas modifier à la main.\n'
                '// moy : albédo moyen linéaire ; rug : rugosité moyenne ; h : hauteur moyenne ; taille : mètres par répétition ;\n'
                '// amp : relief (m) ; metal : [base, seuil de hauteur peinture, seuil métal] (métallicité lue dans la hauteur).\n'
                'export const LAYERS = {\n')
        for i, fn in enumerate(couches.COUCHES):
            m = man.get(fn.__name__)
            if m:
                f.write(f"  {fn.__name__}: {{ i: {i}, moy: {m['moy']}, rug: {m['rug']}, h: {m['h']}, taille: {m['taille']}, amp: {m['amp']}, metal: {m['metal']} }},\n")
        f.write('};\n')
    print('total', round(tot / 1048576, 2), 'Mo')


if __name__ == '__main__':
    main()
