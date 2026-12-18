"""Juice Dojo: the bits of flesh a cut fruit throws, as photographs (OpenRouter) instead of drawn toon cubes with a dark
outline (owner, 2026-12-17: "change whatever fx / art you can with real art").

    python tools/gen_chunks.py gen  [fruit ...]   # -> art/raw/chunks/<fruit>.png (skips what exists)
    python tools/gen_chunks.py pack               # -> frontend/assets/fx/chunks.webp (+ chunks_s.webp) + chunks.json

Each photo is a loose scatter of separate pieces on a transparent background; pack cuts the separate pieces out (the
biggest, cleanest ones), each centred in its own square cell: one row per fruit. fxkit.js draws the chunk particles
from it, each turning as it flies. Model and cost per image are logged to art/log.jsonl by orimg.py."""
import json, os, sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "art", "raw", "chunks")
FX = os.path.join(ROOT, "frontend", "assets", "fx")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
MODEL = "openai/gpt-image-2.6-flare"
CELL, PER = 96, 8

FLESH = {
    "H1": "ripe red watermelon flesh, glistening, a few flat black seeds in some pieces",
    "H2": "ripe golden pineapple flesh, fibrous and juicy",
    "H3": "white dragon fruit flesh speckled with tiny black seeds; one or two pieces still with a strip of the bright "
          "magenta skin",
    "H4": "white coconut meat; one or two pieces still with a piece of the brown hairy shell",
    "L1": "juicy orange flesh: torn bits of segment and pulp, bright orange",
    "L2": "crisp pale-cream apple flesh; one or two pieces still with a strip of shiny red skin",
    "L3": "pale yellow lemon flesh and pulp, translucent and juicy",
    "L4": "bright green kiwi flesh with tiny black seeds",
    "SC": "golden-yellow star fruit (carambola): mostly thin five-pointed star-shaped cross-section slices, a few chunks",
    "PW": "ripe juicy peach flesh, warm orange-yellow with a red blush near the skin",
    "FRZ": "frozen grapes broken into icy pieces, pale green and purple, frosted with white ice crystals",
    "JM": "ripe golden melon flesh, pale gold and juicy",
}
# fruit id -> row
ROW = {"H1": "H1", "H2": "H2", "H3": "H3", "H4": "H4", "L1": "L1", "L2": "L2", "L3": "L3", "L4": "L4", "SC": "SC",
       "PW2": "PW", "PW3": "PW", "PW5": "PW", "PW10": "PW", "FRZ": "FRZ", "JM": "JM"}
PROMPT = ("Ten small, irregular, freshly cut bite-sized pieces of {what}, flung apart in mid-air, photographed with a "
          "high-speed flash: each piece separate, well apart from the others with clear empty space between them, "
          "scattered loosely over the whole frame, in different sizes and seen from different angles. Photorealistic "
          "macro photograph, glistening wet, crisp specular highlights. No whole fruit, no juice splash, no plate, no "
          "surface, no shadow, no text. Fully transparent background.")


def gen(names):
    import orimg
    os.makedirs(RAW, exist_ok=True)
    jobs = [n for n in names if not os.path.exists(os.path.join(RAW, f"{n}.png"))]

    def one(n):
        try:
            _, cost = orimg.generate(os.path.join(RAW, f"{n}.png"), PROMPT.format(what=FLESH[n]), "1:1", True, (), MODEL, "high")
            return f"{n}: ok ${cost}"
        except Exception as e:
            return f"{n}: FAIL {str(e)[:200]}"
    with ThreadPoolExecutor(4) as ex:
        for line in ex.map(one, jobs):
            print(line, flush=True)


def pieces(im):
    """The biggest separate pieces (whole: none touching the frame's edge), each centred in a CELL square."""
    px = np.asarray(im)
    a = px[..., 3] > 100
    lab, n = ndimage.label(ndimage.binary_closing(a, iterations=2))
    H, W = a.shape
    cands = []
    for i, sl in enumerate(ndimage.find_objects(lab), 1):
        y0, y1, x0, x1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        if y0 < 2 or x0 < 2 or y1 > H - 2 or x1 > W - 2:
            continue
        area = (lab[sl] == i).sum()
        if area < (W * .03) ** 2:
            continue
        cands.append((area, sl, i))
    cands.sort(key=lambda c: -c[0])
    out = []
    for area, sl, i in cands[:PER]:
        y0, y1, x0, x1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        s = int(max(y1 - y0, x1 - x0) * 1.12) + 4
        cy, cx = (y0 + y1) // 2, (x0 + x1) // 2
        box = (cx - s // 2, cy - s // 2, cx - s // 2 + s, cy - s // 2 + s)
        c = np.asarray(im.crop(box), float)
        m = np.asarray(Image.fromarray(((lab == i) * 255).astype(np.uint8)).crop(box), float) / 255
        m = ndimage.gaussian_filter(ndimage.binary_dilation(m > .5, iterations=2).astype(float), 1)
        c[..., 3] *= m                                  # this piece only, its neighbours cut away
        out.append(Image.fromarray(c.clip(0, 255).astype(np.uint8), "RGBA").convert("RGBa")
                   .resize((CELL, CELL), Image.LANCZOS).convert("RGBA"))
    return out


def pack():
    rows = [n for n in FLESH if os.path.exists(os.path.join(RAW, f"{n}.png"))]
    sheet = Image.new("RGBA", (CELL * PER, CELL * len(rows)), (0, 0, 0, 0))
    meta = {"cell": CELL, "rows": {}, "fruit": ROW}
    for r, n in enumerate(rows):
        ps = pieces(Image.open(os.path.join(RAW, f"{n}.png")).convert("RGBA"))
        for i, p in enumerate(ps):
            sheet.paste(p, (i * CELL, r * CELL))
        meta["rows"][n] = [r, len(ps)]
        print(n, len(ps), "pieces")
    meta["size"] = list(sheet.size)
    sheet.save(os.path.join(FX, "chunks.webp"), "WEBP", quality=78, alpha_quality=80, method=6)
    sheet.convert("RGBa").resize((sheet.width // 2, sheet.height // 2), Image.LANCZOS).convert("RGBA") \
        .save(os.path.join(FX, "chunks_s.webp"), "WEBP", quality=76, alpha_quality=78, method=6)
    with open(os.path.join(FX, "chunks.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=1)


if __name__ == "__main__":
    step, rest = sys.argv[1], sys.argv[2:]
    if step == "gen":
        gen(rest or list(FLESH))
    elif step == "pack":
        pack()
