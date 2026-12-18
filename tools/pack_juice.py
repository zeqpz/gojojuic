"""Pack the juice-splash photos (tools/gen_splash.py, art/raw/splash2/<family>_<shape>.png) into one atlas per juice.

    python tools/gen_splash.py pack      (numpy, scipy, Pillow; a few seconds)

frontend/assets/fx/juice_<family>.webp   (and juice_<family>_s.webp, half size, for the phone tier)
  row 0  burst: 3 frames (whole, thinning, last cores) - square cells, the splash's origin at the cell centre
  row 1  fan:   3 frames, 3:2 cells, the cut line vertical through the cell centre
  row 2  drops: single drops cut from the photos' own spray, square cells, each drop centred
frontend/assets/fx/juice.json             the cell layout, the fruit -> juice map, and each juice's mean colour
"""
import json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gen_splash as GS

CELL = {"burst": (288, 288), "fan": (360, 240)}
DROP = 48
NDROPS = 8
KEEP = (1.0, .5, .17)            # the share of the splash's liquid each frame keeps


def premul_resize(im, size):
    return im.convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")


def crop_centred(im, aspect):
    """The smallest box centred on the image centre (the splash's origin) holding all the liquid, at `aspect` (w/h)."""
    a = np.asarray(im)[..., 3]
    ys, xs = np.nonzero(a > 6)
    W, H = im.size
    cx, cy = W / 2, H / 2
    hw = max(cx - xs.min(), xs.max() - cx) + 4
    hh = max(cy - ys.min(), ys.max() - cy) + 4
    if hw / hh > aspect:
        hh = hw / aspect
    else:
        hw = hh * aspect
    box = (int(cx - hw), int(cy - hh), int(cx + hw), int(cy + hh))
    big = Image.new("RGBA", (box[2] - box[0], box[3] - box[1]), (0, 0, 0, 0))
    big.paste(im, (-box[0], -box[1]))
    return big


def noise(h, w, cells, seed):
    """Smooth value noise in 0..1."""
    rng = np.random.default_rng(seed)
    g = rng.random((cells + 3, int(cells * w / h) + 3))
    n = np.asarray(Image.fromarray((g * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), float) / 255
    return (n - n.min()) / (n.max() - n.min() + 1e-9)


def frames(im, seed):
    """The splash breaking up the way a real one does: the sheet thins and tears open into holes, pulling back into
    rims and ligaments, while the drops already flung off keep flying. So the drops (small separate blobs) are kept
    whole in every frame; in the sheet a pixel goes when the noise says so, and the sheet's rims (near its edges, or
    the edges of a hole) last longest."""
    px = np.asarray(im, float)
    a = px[..., 3] / 255
    h, w = a.shape
    solid = a > .3
    lab, n = ndimage.label(solid)
    area = ndimage.sum(np.ones_like(a), lab, index=np.arange(1, n + 1))
    small = np.zeros(n + 1, bool)
    small[1:] = area < (w * .035) ** 2
    drop = small[lab] & solid
    drop = ndimage.binary_dilation(drop, iterations=2) & (a > 0)          # (their soft edges too)
    edt = ndimage.distance_transform_edt(solid)
    rim = np.clip(1 - edt / (w * .012), 0, 1)
    nz = .7 * noise(h, w, 13, seed) + .3 * noise(h, w, 34, seed + 1)     # (a few big tears, not a lace of small holes)
    key = .5 * nz + .5 * rim
    sheet = a * ~drop
    mass = sheet.sum()
    out = []
    for keep in KEEP:
        if keep >= 1:
            out.append(im)
            continue
        lo, hi = 0.0, 1.0                                                   # the threshold keeping `keep` of the sheet
        for _ in range(30):
            t = (lo + hi) / 2
            m = (sheet * np.clip((key - t + .02) / .04, 0, 1)).sum() / mass
            lo, hi = (t, hi) if m > keep else (lo, t)
        mask = np.where(drop, 1.0, np.clip((key - t + .02) / .04, 0, 1))
        q = px.copy()
        q[..., 3] = a * mask * 255
        out.append(Image.fromarray(q.clip(0, 255).astype(np.uint8), "RGBA"))
    return out


def drops(im, n):
    """The roundest, cleanest single drops in the photo's spray, each centred in a DROP cell."""
    px = np.asarray(im)
    a = px[..., 3] > 140
    lab, k = ndimage.label(a)
    objs = ndimage.find_objects(lab)
    cands = []
    for i, sl in enumerate(objs, 1):
        hh, ww = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
        area = (lab[sl] == i).sum()
        if not (10 <= hh <= 70 and 10 <= ww <= 70):
            continue
        fill = area / (hh * ww)
        if fill < .62 or max(hh, ww) / min(hh, ww) > 1.35:
            continue
        cands.append((-(area), sl, i))
    cands.sort(key=lambda c: c[0])
    out = []
    for _, sl, i in cands[: n * 3: 3] if len(cands) >= n * 3 else cands[:n]:
        y0, y1, x0, x1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        s = int(max(y1 - y0, x1 - x0) * 1.3) + 2
        cy, cx = (y0 + y1) // 2, (x0 + x1) // 2
        box = (cx - s // 2, cy - s // 2, cx - s // 2 + s, cy - s // 2 + s)
        c = im.crop(box)
        m = (np.asarray(Image.fromarray(((lab == i) * 255).astype(np.uint8)).crop(box), float) / 255)
        m = ndimage.gaussian_filter(m, .8)          # only this drop: its neighbours cut away, softly
        q = np.asarray(c, float)
        q[..., 3] *= np.clip(m * 1.6, 0, 1)
        out.append(premul_resize(Image.fromarray(q.astype(np.uint8), "RGBA"), (DROP, DROP)))
        if len(out) == n:
            break
    return out


def main():
    meta = {"cell": CELL, "drop": DROP, "frames": len(KEEP), "fruit": GS.FRUIT, "juice": {}}
    for fam in GS.FAMILIES:
        rows, tint = {}, None
        for shape, (cw, ch) in CELL.items():
            p = os.path.join(GS.RAW, f"{fam}_{shape}.png")
            if not os.path.exists(p):
                print("missing", p)
                break
            src = Image.open(p).convert("RGBA")
            if shape == "burst":
                px = np.asarray(src, float)
                wgt = px[..., 3] / 255
                tint = [int(round((px[..., c] * wgt).sum() / wgt.sum())) for c in range(3)]
                dr = drops(src, NDROPS)
            big = crop_centred(src, cw / ch)
            rows[shape] = [premul_resize(f, (cw, ch)) for f in frames(big, hash(fam + shape) % 1000)]
        else:
            Wt = max(len(KEEP) * cw for cw, _ in CELL.values())
            Ht = sum(ch for _, ch in CELL.values()) + DROP
            sheet = Image.new("RGBA", (Wt, Ht), (0, 0, 0, 0))
            y = 0
            for shape, (cw, ch) in CELL.items():
                for i, f in enumerate(rows[shape]):
                    sheet.paste(f, (i * cw, y))
                y += ch
            for i, d in enumerate(dr):
                sheet.paste(d, (i * DROP, y))
            meta["juice"][fam] = {"tint": "#%02x%02x%02x" % tuple(tint), "drops": len(dr)}
            meta["size"] = [Wt, Ht]
            sheet.save(os.path.join(GS.FX, f"juice_{fam}.webp"), "WEBP", quality=78, alpha_quality=80, method=6)
            half = sheet.convert("RGBa").resize((Wt // 2, Ht // 2), Image.LANCZOS).convert("RGBA")
            half.save(os.path.join(GS.FX, f"juice_{fam}_s.webp"), "WEBP", quality=76, alpha_quality=78, method=6)
            print(fam, sheet.size, "drops", len(dr), "tint", meta["juice"][fam]["tint"],
                  os.path.getsize(os.path.join(GS.FX, f"juice_{fam}.webp")) // 1024, "KB")
    with open(os.path.join(GS.FX, "juice.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=1)


if __name__ == "__main__":
    main()
