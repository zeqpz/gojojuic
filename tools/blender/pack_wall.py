"""The wall residue (tools/blender/juice_wall.py -> art/raw/juice/wall/<name>/{a,b}.npz) as the stain system's tiles.

    python tools/blender/pack_juice.py wall

frontend/assets/fx/stain_<name>.webp - four tiles side by side, each the residue's size:
  juice    grey + alpha: the render's own shading (grey .5 = the juice colour: the game hard-lights it with the juice,
           fxkit.js ink) and how much juice lies at each point - from how thick it stands (the depth pass against the
           wall): a thin film lets the wall through, a bead or a pool does not - with a darker rim where drying juice
           gathers (the coffee ring). Laid on the wall canvas.
  (the other three white with alpha)
  glint    the render's highlights with the window light on the left: the wet sheen on the film, the sharp lights on the
           beads and the bright edge where the meniscus bends the light
  height   how thick the juice stands (beads, pools): the game lights the wet stain from it (a bright rim facing the
           room's light, a dark rim away from it)
  glint    the same highlights with the window on the right (the game moves the sheen between the two with the camera)
frontend/assets/fx/stain_sim.json - {tiles: 4, splat: {name: {kind}}, drip: {name: {cx, w}}}: for each drip where its
           strand runs (centre and width per row, 64 rows), so the bead leading a running drip follows it.
"""
import glob
import json
import os

import numpy as np
from PIL import Image

import pack_juice as PJ

RAW = os.path.join(PJ.RAW, "wall")
SPLAT_PX = 280       # the splat tiles' longest side (desktop and phone share them: they are painted once, not animated)
DRIP_W = 34          # the drips' width


def blur(a, r):
    if r < 1:
        return a
    k = np.exp(-np.arange(-2 * r, 2 * r + 1) ** 2 / (2 * (r / 1.5) ** 2))
    k /= k.sum()
    a = np.pad(a, 2 * r, mode="edge")                  # (so a strip narrower than the kernel keeps its size)
    a = np.apply_along_axis(lambda v: np.convolve(v, k, mode="same"), 0, a)
    a = np.apply_along_axis(lambda v: np.convolve(v, k, mode="same"), 1, a)
    return a[2 * r:-2 * r, 2 * r:-2 * r]


def planes(d):
    za, zb = PJ.load(os.path.join(d, "a.npz")), PJ.load(os.path.join(d, "b.npz"))
    with open(os.path.join(d, "meta.json")) as fh:
        m = json.load(fh)
    a = np.clip(za["alpha"], 0, 1)
    au = np.maximum(a, 1e-3)
    # how thick the juice stands (mm): the wall's distance less its surface's (the render's depth pass)
    if "depth" in za:
        t = np.clip(m.get("wall_depth", 3.02) - za["depth"], 0, .02) * 1000 * (a > .01)
    else:
        t = np.clip((a - .35) / .65, 0, 1)
    return a, za["comb"] / au, zb["comb"] / au, t


def tiles(d, size, axis="long"):
    a, ca, cb, t = planes(d)
    ys, xs = np.nonzero(a > .01)
    if not len(xs):
        return None
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    pad = 3
    y0, x0 = max(0, y0 - pad), max(0, x0 - pad)
    y1, x1 = min(a.shape[0], y1 + pad), min(a.shape[1], x1 + pad)
    a, ca, cb, t = a[y0:y1, x0:x1], ca[y0:y1, x0:x1], cb[y0:y1, x0:x1], t[y0:y1, x0:x1]
    m = a > .3
    tm = max(float(np.percentile(t[m], 96)), 1e-3) if m.any() else 1.0
    # density: a thin film lets the wall through, a bead or a pool does not; a darker rim where drying juice
    # gathers (the coffee ring)
    dens = a * (.3 + .7 * (1 - np.exp(-t / (.35 * tm))))
    edge = np.clip(blur(a, 2) - blur(a, 6), 0, 1)
    dens = np.clip(dens + edge * .5, 0, 1)
    height = np.clip(blur(t / tm, 1), 0, 1) * a
    # the juice's own shading, from the render (both lights): grey .5 is the juice colour (the game hard-lights it)
    c = (ca + cb) / 2
    med = max(float(np.median(c[m])), 1e-3) if m.any() else 1.0
    grey = np.clip(.5 * (c / med) ** .7, .24, .62)   # (no highlights baked in: those are the glint tiles, and they dry)
    # the highlights, lit from the left (a) and from the right (b): what is brighter than the juice's body - the
    # sheen of the window on the film, the lights on the beads (from the denoised picture: the glossy pass is noisy)
    both = np.concatenate([ca[m], cb[m]]) if m.any() else np.array([0.0, 1.0])
    lo, hi = np.percentile(both, 60), max(np.percentile(both, 99.5), 1e-3)
    ga = np.clip((ca - lo) / max(hi - lo, 1e-3), 0, 1) ** 1.25 * (a > .02)
    gb = np.clip((cb - lo) / max(hi - lo, 1e-3), 0, 1) ** 1.25 * (a > .02)
    h, w = a.shape
    k = size / max(h, w) if axis == "long" else size / w
    sz = (max(1, round(w * k)), max(1, round(h * k)))
    L = lambda v: Image.fromarray(np.clip(v * 255 + .5, 0, 255).astype(np.uint8), "L").resize(sz, Image.LANCZOS)
    return [(L(grey), L(dens)), L(ga), L(height), L(gb)], (x0, y0, k)


def sheet(ts):
    """The four tiles side by side: the juice (grey shading, density as alpha), then white with alpha."""
    w, h = ts[1].size
    im = Image.new("RGBA", (w * len(ts), h), (255, 255, 255, 0))
    for i, t in enumerate(ts):
        if isinstance(t, tuple):
            layer = Image.merge("RGBA", (t[0],) * 3 + (t[1],))
        else:
            layer = Image.merge("RGBA", (Image.new("L", t.size, 255),) * 3 + (t,))
        im.paste(layer, (i * w, 0))
    return im


def main():
    names = sorted(os.path.basename(d) for d in glob.glob(os.path.join(RAW, "*")) if os.path.isfile(os.path.join(d, "a.npz")))
    if not names:
        print("no wall renders under", RAW)
        return
    meta = {"tiles": 4, "splat": {}, "drip": {}}
    total = 0
    for n in names:
        d = os.path.join(RAW, n)
        with open(os.path.join(d, "meta.json")) as fh:
            m = json.load(fh)
        drip = m["kind"] == "drip"
        res = tiles(d, DRIP_W if drip else SPLAT_PX, "width" if drip else "long")
        if res is None:
            continue
        ts, (x0, y0, k) = res
        fn = os.path.join(PJ.FX, f"stain_{n}.webp")
        total += PJ.save_webp(sheet(ts), fn, q=84, aq=85)
        if drip:
            dens = np.asarray(ts[0][1], np.float32) / 255
            h, w = dens.shape
            cx, ww = [], []
            for r in range(64):
                row = dens[min(h - 1, int((r + .5) / 64 * h))]
                s = row.sum()
                c = float((row * np.arange(w)).sum() / s / w) if s > .01 else .5
                cx.append(round(c, 4))
                ww.append(round(float((row > .25).sum() / w), 4))
            meta["drip"][n] = {"cx": cx, "w": ww}
        else:
            ox, oy = m["origin"]
            meta["splat"][n] = {"kind": m["kind"], "fpx": round(m["fruit_px"] * k, 2),
                                "o": [round((ox - x0) * k / ts[1].size[0], 3), round((oy - y0) * k / ts[1].size[1], 3)]}
        print(f"stain_{n}: {ts[1].size}, {os.path.getsize(fn) / 1024:.0f} KB")
    with open(os.path.join(PJ.FX, "stain_sim.json"), "w") as fh:
        json.dump(meta, fh, separators=(",", ":"))
    print(f"wall: {len(names)} pieces, {total / 1024:.0f} KB")
    return total


if __name__ == "__main__":
    main()
