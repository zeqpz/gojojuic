"""Regrade the hall plate (the owner's own art) into the three other rooms the game cuts to:

    frenzy  the midnight hall: the red lacquer turns deep indigo-violet, the gold stays gold, a cool moon glow up top
    xtreme  the inferno hall: the lacquer burns down to black and ember red, the gold runs white-hot, heat from below
    win     the gold vault: the whole hall floods with gold light, a bright burst behind the board

    python regrade.py SRC.webp OUT_DIR NAME        (NAME: casino | casino_tall)

Pure colour work on the existing picture (selective hue turn, curves, painted light); nothing is drawn over the art.
"""
import sys, os
import numpy as np
from PIL import Image, ImageFilter


def rgb2hsv(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx = a.max(-1); mn = a.min(-1); d = mx - mn
    h = np.zeros_like(mx)
    m = d > 1e-6
    rc = np.where(m, (mx - r) / np.where(m, d, 1), 0)
    gc = np.where(m, (mx - g) / np.where(m, d, 1), 0)
    bc = np.where(m, (mx - b) / np.where(m, d, 1), 0)
    h = np.where(mx == r, bc - gc, np.where(mx == g, 2 + rc - bc, 4 + gc - rc))
    h = (h / 6) % 1
    s = np.where(mx > 1e-6, d / np.where(mx > 1e-6, mx, 1), 0)
    return h, s, mx


def hsv2rgb(h, s, v):
    i = np.floor(h * 6).astype(int) % 6
    f = h * 6 - np.floor(h * 6)
    p = v * (1 - s); q = v * (1 - f * s); t = v * (1 - (1 - f) * s)
    r = np.choose(i, [v, q, p, p, t, v]); g = np.choose(i, [t, v, v, q, p, p]); b = np.choose(i, [p, p, t, v, v, q])
    return np.stack([r, g, b], -1)


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def hue_dist(h, c):                    # circular distance, in turns
    d = np.abs(h - c)
    return np.minimum(d, 1 - d)


def light(shape, cx, cy, rx, ry, power=2.0):
    """A soft elliptical light, 1 at its centre: (cx, cy) and radii as fractions of the picture."""
    hh, ww = shape
    y, x = np.mgrid[0:hh, 0:ww].astype(np.float32)
    d = ((x / ww - cx) / rx) ** 2 + ((y / hh - cy) / ry) ** 2
    return np.clip(1 - d, 0, 1) ** power


def screen(a, col, k):                 # screen a coloured light (k: its mask, 0..1) onto a
    c = np.array(col, np.float32)[None, None, :] * k[..., None]
    return 1 - (1 - a) * (1 - c)


def grade(src, mode):
    a = np.asarray(src.convert("RGB"), np.float32) / 255
    h, s, v = rgb2hsv(a)
    # how "gold" a pixel is: hue around 40 degrees (orange-yellow), reasonably bright and saturated. The lacquer is
    # red (hue ~0), the dragons, trims, bulbs and rays are gold; the grade turns the one and keeps the other.
    gold = (1 - smooth(hue_dist(h, 42 / 360), .035, .095)) * smooth(v, .18, .5) * smooth(s, .2, .45)
    hot = smooth(v, .82, .98) * (1 - smooth(s, .25, .6))          # the bulbs' white cores
    keep = np.clip(gold + hot, 0, 1)
    sh = a.shape[:2]

    if mode == "frenzy":
        # red -> indigo / violet (a turn of ~ -105 degrees: 0 -> 255), a touch deeper in the shadows
        h2 = (h - 105 / 360 - .02 * (1 - v)) % 1
        s2 = np.clip(s * 1.04, 0, 1)
        v2 = np.clip(v ** .96 * 1.1, 0, 1)
        cool = hsv2rgb(h2, s2, v2)
        warm = hsv2rgb(np.clip(h + .012, 0, 1), np.clip(s * 1.05, 0, 1), np.clip(v * 1.1, 0, 1))   # the gold, a little richer
        out = cool * (1 - keep[..., None]) + warm * keep[..., None]
        # a moon's glow high in the middle, a violet floor glow, a breath of warm light where the board hangs
        out = screen(out, (.30, .42, 1.0), light(sh, .5, .26, .46, .56, 2.4) * .30)
        out = screen(out, (.70, .25, 1.0), light(sh, .5, 1.08, .70, .50, 2.0) * .34)
        out = screen(out, (1.0, .78, .40), light(sh, .5, .46, .20, .30, 3.0) * .08)
    elif mode == "xtreme":
        # the lacquer turns to black cherry and neon magenta: a turn of ~ -48 degrees (0 -> 312), crushed shadows
        h2 = (h - 48 / 360 + .02 * (1 - v)) % 1
        s2 = np.clip(s * 1.12, 0, 1)
        v2 = np.clip((v ** 1.35) * 1.08, 0, 1)
        dark = hsv2rgb(h2, s2, v2)
        # the gold runs hot: pushed toward orange-white
        warm = hsv2rgb((h - .03) % 1, np.clip(s * 1.0, 0, 1), np.clip(v ** .82 * 1.16, 0, 1))
        out = dark * (1 - keep[..., None]) + warm * keep[..., None]
        out = screen(out, (1.0, .20, .08), light(sh, .5, 1.14, .85, .60, 1.8) * .58)     # the fire below
        out = screen(out, (1.0, .08, .62), light(sh, .5, .40, .42, .50, 2.4) * .22)      # a magenta heart
        out = screen(out, (.50, .12, 1.0), light(sh, .5, -.10, .80, .46, 2.0) * .30)     # violet smoke light above
    elif mode == "win":
        # everything floods gold: the red lacquer turns amber in its shadows and yellow gold in its lights
        tgt = (20 + 26 * smooth(v, .1, .8)) / 360
        red = 1 - smooth(hue_dist(h, 0), .06, .12)
        h2 = (h * (1 - red) + tgt * red)
        h2 = h2 * (1 - keep) + h * keep
        s2 = np.clip(s * (1.0 - .12 * smooth(v, .6, 1.0)), 0, 1)
        v2 = np.clip(v ** .58 * 1.04, 0, 1)
        out = hsv2rgb(h2, s2, v2)
        out = screen(out, (1.0, .70, .22), light(sh, .5, .42, .56, .66, 1.5) * .46)      # the burst behind the board
        out = screen(out, (1.0, .92, .62), light(sh, .5, .42, .20, .26, 2.6) * .40)
    else:
        raise SystemExit("mode?")

    # the same soft vignette on all of them, so the HUD and the fruit sit on a calm field
    vg = 1 - .34 * (1 - light(sh, .5, .46, .95, 1.05, .9))
    out = np.clip(out * vg[..., None], 0, 1)
    im = Image.fromarray((out * 255 + .5).astype(np.uint8), "RGB")
    return im


if __name__ == "__main__":
    src, outdir, name = sys.argv[1:4]
    im = Image.open(src)
    for mode in ("frenzy", "xtreme", "win"):
        o = grade(im, mode)
        p = os.path.join(outdir, f"{name.replace('casino', 'hall_' + mode)}.webp")
        o.save(p, "WEBP", quality=82, method=6)
        print(p, o.size, os.path.getsize(p))
