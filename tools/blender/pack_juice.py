"""Pack the Blender juice (tools/blender/juice_splash.py, juice_wall.py -> art/raw/juice/) into the game's atlases.

    python tools/blender/pack_juice.py [splash] [wall] [sheets]      (numpy + Pillow; default: all three)

splash  every simulated splash's rendered frames -> one neutral flipbook atlas for every juice:
        frontend/assets/fx/juice_sim_<page>.webp + juice_sim.json (desktop: the fruit's 10 cm at FD px)
        frontend/assets/fx/juice_sim_s_<page>.webp + juice_sim_s.json (phone: the fruit at FD_S px)
        Each frame is grey + alpha. Grey is the juice's light in a form the game colours with "hard-light" (fxkit.js
        drawSplash): 0.5 is the juice colour itself, below it the colour darkened (the shaded side), above it the
        colour paled towards white (the back light glowing through a thin sheet), 1 white (the highlights, kept white
        whatever the juice). The grey is the denoised render; the raw glossy and back-light passes, blurred, are masks:
        alpha is coverage x opacity, half see-through where the back light comes through (a thin sheet, a ligament),
        solid where a highlight is. Far drops fade out inside an envelope that follows the splash's fall, so the
        frames stay compact (the game's own drops carry the spray on). Frames are trimmed; each keeps its anchor
        (where the cut was) so the liquid starts from the fruit. The rendered single drops (render_drops) go on the
        same atlas ("drops": cells).
wall    the residue on the back wall (juice_wall.py): splats and drips as the stain system's tiles, side by side, white
        with alpha: density | glint (light from the left) | height | glint (light from the right)
        -> frontend/assets/fx/stain_<name>.webp + stain_sim.json (the drips' strand per row; the splats' kind)
sheets  contact sheets of every frame of every splash for one juice, on dark and on the hall's colour
        -> art/raw/juice/sheets/
"""
import glob
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "art", "raw", "juice")
FX = os.environ.get("JUICE_FX_OUT") or os.path.join(ROOT, "frontend", "assets", "fx")
FD, FD_S = 88, 48             # the fruit's diameter in the packed frames: desktop, phone
LATE, LATE_S = .72, .66       # later frames (spread wide, moving fast, fading) are stored smaller still
LATE_FROM = 6
PAGE = 2048
G = 9.81

# the envelope the far drops fade out at, in fruit diameters: (along, across) for the directional kinds
ENV = {"burst": (2.3, 2.3), "fan": (3.0, 1.6), "sheet": (2.4, 2.4), "pulp": (2.1, 2.1), "mist": (2.5, 2.5), "blob": (2.4, 1.9)}

# the families (fruit -> juice) and how each juice looks; the game reads these
FRUIT = {"H1": "red", "H2": "golden", "H3": "milk", "H4": "milk", "L1": "orange", "L2": "apple", "L3": "lemon", "L4": "kiwi",
         "SC": "golden", "JM": "golden", "FRZ": "ice", "PW2": "blue", "PW3": "purple", "PW5": "orange", "PW10": "golden"}
JUICE = {   # tint: the juice colour (hard-light 0.5); look: juice / milk (opaque, creamy) / ice (clear)
    "red": {"tint": "#d8232a", "look": "juice"},
    "golden": {"tint": "#f2b31c", "look": "juice"},
    "lemon": {"tint": "#e8dc6a", "look": "juice"},
    "milk": {"tint": "#efe9dc", "look": "milk"},
    "apple": {"tint": "#e9c36a", "look": "juice"},
    "orange": {"tint": "#f7921a", "look": "juice"},
    "kiwi": {"tint": "#8fbd1f", "look": "juice"},
    "ice": {"tint": "#bfe2ff", "look": "ice"},
    "blue": {"tint": "#1f86ea", "look": "juice"},
    "purple": {"tint": "#9b2ad6", "look": "juice"},
}
# the hall's wall colours (base / frenzy), for the contact sheets
HALL = {"base": (62, 14, 14), "frenzy": (38, 30, 84)}


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def load(fn):
    z = np.load(fn)
    return {k: z[k].astype(np.float32) for k in z.files}


def blur(a, r):
    """A quick separable box blur (twice: near-Gaussian)."""
    if r < 1:
        return a
    for _ in range(2):
        for ax in (0, 1):
            c = np.cumsum(np.pad(a, [(r + 1, r) if i == ax else (0, 0) for i in range(2)], mode="edge"), axis=ax)
            n = a.shape[ax]
            a = (np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=ax) - np.take(c, np.arange(n), axis=ax)) / (2 * r + 1)
    return a


def refs():
    """One exposure for every splash (so they all sit alike): the body's level, the highlights', the back light's."""
    bs, ss, ks = [], [], []
    for fn in sorted(glob.glob(os.path.join(RAW, "sims", "*", "f0[2-5].npz"))):
        z = load(fn)
        m = z["alpha"] > .9
        if m.sum() > 50:
            bs.append(np.percentile(z["comb"][m] / z["alpha"][m], 42))
            ss.append(np.percentile(z["spec"][m] / z["alpha"][m], 99.5))
            ks.append(np.percentile(z["back"][m] / z["alpha"][m], 90))
    med = lambda v: float(np.median(v)) if v else 1.0
    return med(bs), med(ss), med(ks)


def grade(z, R):
    """The render's planes -> (grey, alpha) in 0..1 (see the module notes). The colour comes from the denoised
    combined pass only; the raw glossy and back-light passes are noisy, so they are blurred and used as masks: where
    a highlight is the juice is opaque, where the back light comes through it is thin and half see-through."""
    B, S, K = R
    a = np.clip(z["alpha"], 0, 1)
    au = np.maximum(a, 1e-3)
    ab = np.maximum(blur(a, 2), 1e-3)
    c = np.clip(z["comb"] / au, 0, None) / B
    s = np.clip(blur(np.clip(z["spec"], 0, None), 1) / np.maximum(blur(a, 1), 1e-3) / S, 0, 1)
    thin = np.clip(blur(np.clip(z["back"], 0, None), 3) / ab / K, 0, 1)
    # .5 is the juice's colour; its shading kept with some contrast; the highlights (in the combined pass already)
    # lifted to white; the back light glowing through a thin sheet a little paler
    grey = .5 * np.clip(c, 0, 1) ** 1.3 + .5 * smooth(1.0, 3.2, c) ** 1.4 + .06 * thin
    grey = np.maximum(grey, .5 * smooth(.2, .7, thin))   # (a thin sheet is the juice's colour, never a muddy shade)
    grey = np.clip(grey, 0, 1)
    op = 1 - .5 * thin ** 1.2
    alpha = a * np.maximum(op, np.clip(1.4 * s, 0, 1))
    return grey, alpha


def envelope(shape, kind, axis, ox, oy, t, ppm, fpx):
    """1 inside the splash's envelope, fading to 0 at its edge; the envelope sags with the splash (g t^2 / 2)."""
    h, w = shape
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    cy = oy + .5 * G * t * t * ppm * .8
    dx, dy = xs - ox, ys - cy
    ra, rc = ENV[kind]
    th = math.radians(axis or 0)
    ca, sa = math.cos(th), -math.sin(th)                  # (image y points down)
    u = (dx * ca + dy * sa) / (ra * fpx)
    v = (-dx * sa + dy * ca) / (rc * fpx)
    r = np.sqrt(u * u + v * v)
    return 1 - smooth(.7, 1.0, r)


def to_img(grey, alpha):
    g8 = np.clip(grey * 255 + .5, 0, 255).astype(np.uint8)
    a8 = np.clip(alpha * 255 + .5, 0, 255).astype(np.uint8)
    return Image.fromarray(np.dstack([g8, g8, g8, a8]), "RGBA")


def scaled(im, k):
    w, h = im.size
    nw, nh = max(1, round(w * k)), max(1, round(h * k))
    return im.convert("RGBa").resize((nw, nh), Image.LANCZOS).convert("RGBA")


def trim(im, pad=2, thr=3):
    a = np.asarray(im)[..., 3]
    ys, xs = np.nonzero(a >= thr)
    if not len(xs):
        return im.crop((0, 0, 2, 2)), (0, 0)
    x0, y0 = max(0, xs.min() - pad), max(0, ys.min() - pad)
    x1, y1 = min(im.width, xs.max() + 1 + pad), min(im.height, ys.max() + 1 + pad)
    return im.crop((x0, y0, x1, y1)), (x0, y0)


def shelf_pack(items, page=PAGE, gap=2):
    """items: [(key, img)] -> {key: (page, x, y)}, [page sizes]. Tallest first, shelves left to right."""
    order = sorted(items, key=lambda kv: (-kv[1].height, -kv[1].width))
    pages, place = [], {}
    cur = None
    for key, im in order:
        w, h = im.size
        if cur is None or cur["x"] + w > page:
            if cur is not None:
                cur["y"] += cur["sh"] + gap
                cur["x"], cur["sh"] = 0, 0
            if cur is None or cur["y"] + h > page:
                cur = {"x": 0, "y": 0, "sh": 0, "w": 0, "h": 0}
                pages.append(cur)
        place[key] = (len(pages) - 1, cur["x"], cur["y"])
        cur["x"] += w + gap
        cur["sh"] = max(cur["sh"], h)
        cur["w"] = max(cur["w"], cur["x"])
        cur["h"] = max(cur["h"], cur["y"] + h)
    return place, [(p["w"], p["h"]) for p in pages]


def save_webp(im, fn, q=82, aq=80):
    try:
        im.save(fn, "WEBP", quality=q, method=6, alpha_quality=aq)
    except TypeError:
        im.save(fn, "WEBP", quality=q, method=6)
    return os.path.getsize(fn)


DROP_CELL, DROP_CELL_S = 40, 28   # the single drops' cells (desktop, phone)


def drops_set(R):
    """The single drops (juice_splash.py render_drops: one row of cells) -> [img] (each drop centred in its cell)."""
    d = os.path.join(RAW, "drops")
    if not os.path.isfile(os.path.join(d, "row.npz")):
        return []
    with open(os.path.join(d, "meta.json")) as fh:
        m = json.load(fh)
    grey, alpha = grade(load(os.path.join(d, "row.npz")), R)
    full = to_img(grey, alpha)
    c = m["cell_px"]
    return [full.crop((i * c, 0, (i + 1) * c, c)) for i in range(m["n"])]


# rendered but left out of the game: the ring (sheet_b) stays a clean lobed hoop for its whole life - it read as a
# shock-wave ring, not juice (sheet_a tears the same sheet into a web)
SKIP = {"sheet_b"}


def sims_dirs():
    return sorted(d for d in glob.glob(os.path.join(RAW, "sims", "*"))
                  if os.path.isfile(os.path.join(d, "meta.json")) and os.path.basename(d) not in SKIP)


def pack_splash():
    sims = sims_dirs()
    if not sims:
        print("no sims under", RAW)
        return
    R = refs()
    print("exposure: body %.3f, highlights %.3f, back light %.3f" % R)
    tiers = {"": (FD, LATE), "_s": (FD_S, LATE_S)}
    frames = {t: [] for t in tiers}
    info = {}
    for sd in sims:
        with open(os.path.join(sd, "meta.json")) as fh:
            m = json.load(fh)
        name = m["name"]
        fns = sorted(glob.glob(os.path.join(sd, "f*.npz")))
        ox, oy = m["origin"]
        info[name] = {"kind": m["kind"], "axis": m.get("axis"), "t": m["t"][:len(fns)]}
        for i, fn in enumerate(fns):
            grey, alpha = grade(load(fn), R)
            alpha *= envelope(alpha.shape, m["kind"], m.get("axis"), ox, oy, m["t"][i], m["px_per_m"], m["fruit_px"])
            full = to_img(grey, alpha)
            for t, (fd, late) in tiers.items():
                k = fd / m["fruit_px"] * (late if i >= LATE_FROM else 1)
                im, (x0, y0) = trim(scaled(full, k))
                frames[t].append(((name, i), im, (ox * k - x0, oy * k - y0, round(k * m["fruit_px"] / fd, 3))))
    drops = drops_set(R)
    sizes = {}
    for t, (fd, late) in tiers.items():
        cell = DROP_CELL if not t else DROP_CELL_S
        dims = [("_drop", i) for i in range(len(drops))]
        dimgs = [d.convert("RGBa").resize((cell, cell), Image.LANCZOS).convert("RGBA") for d in drops]
        place, pages = shelf_pack([(key, im) for key, im, _ in frames[t]] + list(zip(dims, dimgs)))
        sheets = [Image.new("RGBA", wh, (0, 0, 0, 0)) for wh in pages]
        out = {}
        for key, im, (ax, ay, sc) in frames[t]:
            pg, x, y = place[key]
            sheets[pg].paste(im, (x, y))
            out.setdefault(key[0], []).append([pg, x, y, im.width, im.height, round(ax, 1), round(ay, 1), sc])
        dl = []
        for key, im in zip(dims, dimgs):
            pg, x, y = place[key]
            sheets[pg].paste(im, (x, y))
            dl.append([pg, x, y, cell, cell])
        names = []
        total = 0
        for pg, sh in enumerate(sheets):
            fn = f"juice_sim{t}_{pg}.webp"
            total += save_webp(sh, os.path.join(FX, fn))
            names.append(fn)
        meta = {"v": 2, "fd": fd, "pages": names, "fruit": FRUIT, "juice": JUICE, "drops": dl,
                "splash": {n: dict(info[n], f=out[n]) for n in sorted(out)}}
        with open(os.path.join(FX, f"juice_sim{t}.json"), "w") as fh:
            json.dump(meta, fh, separators=(",", ":"))
        px = sum(w * h for w, h in pages)
        sizes[t] = total
        print(f"juice_sim{t}: {len(frames[t])} frames on {len(pages)} pages {pages}, {px / 1e6:.2f} MP "
              f"({px * 4 / 2 ** 20:.0f} MB decoded), {total / 1024:.0f} KB")
    return sizes


# ---------------------------------------------------------------- contact sheets
def hex_rgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255


def hard_light(grey, col):
    g = grey[..., None]
    return np.where(g <= .5, 2 * g * col, 1 - 2 * (1 - g) * (1 - col))


def colour(im, fam):
    """What the game draws for this juice (fxkit.js tintJuice): hard-light of the grey with the juice colour."""
    a = np.asarray(im).astype(np.float32) / 255
    j = JUICE[fam]
    rgb = hard_light(a[..., 0], hex_rgb(j["tint"]))
    al = a[..., 3]
    if j["look"] == "milk":
        al = 1 - (1 - al) ** 2
    elif j["look"] == "ice":
        al = al * .72
    return rgb, al


def sheets(fam="orange"):
    with open(os.path.join(FX, "juice_sim.json")) as fh:
        m = json.load(fh)
    pages = [Image.open(os.path.join(FX, p)).convert("RGBA") for p in m["pages"]]
    od = os.path.join(RAW, "sheets")
    os.makedirs(od, exist_ok=True)
    cell = 300
    for bgname, bg in (("dark", (14, 12, 12)), ("hall", HALL["base"]), ("frenzy", HALL["frenzy"])):
        names = list(m["splash"])
        nf = max(len(v["f"]) for v in m["splash"].values())
        W, Hh = nf * cell, len(names) * cell
        sheet = np.zeros((Hh, W, 3), np.float32) + np.array(bg, np.float32) / 255
        lab = []
        for r, n in enumerate(names):
            for c, f in enumerate(m["splash"][n]["f"]):
                pg, x, y, w, h, ax, ay, sc = f
                im = pages[pg].crop((x, y, x + w, y + h))
                if sc != 1:
                    im = im.convert("RGBa").resize((round(w / sc), round(h / sc)), Image.LANCZOS).convert("RGBA")
                    ax, ay = ax / sc, ay / sc
                rgb, al = colour(im, fam)
                # place the anchor at the cell's upper middle (the splash falls)
                X0, Y0 = c * cell + cell // 2 - round(ax), r * cell + round(cell * .4) - round(ay)
                hh, ww = al.shape
                sx0, sy0 = max(0, -X0), max(0, -Y0)
                x0, y0 = max(X0, c * cell), max(Y0, r * cell)
                x1, y1 = min(X0 + ww, (c + 1) * cell), min(Y0 + hh, (r + 1) * cell)
                if x1 <= x0 or y1 <= y0:
                    continue
                sub = (slice(y0 - Y0, y1 - Y0), slice(x0 - X0, x1 - X0))
                A = al[sub][..., None]
                sheet[y0:y1, x0:x1] = rgb[sub] * A + sheet[y0:y1, x0:x1] * (1 - A)
            lab.append((r * cell + 4, n))
        img = Image.fromarray(np.clip(sheet * 255, 0, 255).astype(np.uint8))
        d = ImageDraw.Draw(img)
        for y, n in lab:
            d.text((4, y), n, fill=(255, 255, 0))
        for r in range(len(names)):
            for c in range(nf):
                d.text((c * cell + cell - 30, r * cell + 4), f"{c}", fill=(160, 160, 160))
        fn = os.path.join(od, f"frames_{fam}_{bgname}.png")
        img.save(fn)
        print("sheet", fn, img.size)


if __name__ == "__main__":
    what = sys.argv[1:] or ["splash", "wall", "sheets"]
    if "splash" in what:
        pack_splash()
    if "wall" in what:
        import pack_wall  # noqa: E402  (tools/blender/pack_wall.py)
        pack_wall.main()
    if "sheets" in what:
        for fam in (sys.argv[sys.argv.index("sheets") + 1:] if "sheets" in what and sys.argv.index("sheets") + 1 < len(sys.argv) else ["orange"]):
            sheets(fam)
