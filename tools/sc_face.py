"""The golden star fruit's cut face: a photographed carambola cross-section (OpenRouter), warped onto the cut.

    python tools/sc_face.py gen [n]        # art/raw/sc_face/cand_<i>.png (skips what exists); cost -> art/log.jsonl
    python tools/sc_face.py warp <i>       # art/sc_face/face.png + face.json, from candidate i

warp: the photo's star and the mesh's cut (art/blender/sc_cap.json, from tools/blender/sc_cut.py cap) are both
star-shaped about their centres, so each is described by its outline radius R(angle). Every texel of the face texture
at angle a and radius r (in the mesh's y, z) takes the photo's pixel at the same fraction of its own outline,
r / Rmesh(a) * Rphoto(a + turn), with the photo turned so its points land on the mesh's points. The photo's rim then
sits exactly on the cut's rim, its seeds and core stay in the middle, and nothing of the background shows.
sc_cut.py maps the texture with u = .5 + y * scale, v = .5 + z * scale (face.json carries the scale)."""
import json
import math
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "art", "raw", "sc_face")
OUT = os.path.join(ROOT, "art", "sc_face")
CAP = os.path.join(ROOT, "art", "blender", "sc_cap.json")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
MODEL = "openai/gpt-image-2.6-flare"
SIZE = 1024
SCALE = 0.5 / 1.02          # texture UV per mesh unit: the cut (radius <= .943) fills ~92% of the texture

PROMPT = ("Macro studio photograph of a ripe golden star fruit (carambola) cut straight across, the cut face seen "
          "exactly face-on from directly in front, so it is a perfect five-pointed star, centred and filling the "
          "frame, one point straight up. The cut face: translucent, juicy golden-amber flesh with a fine cellular "
          "texture, glowing with warm light from within; a small pale star-shaped core in the centre; five thin pale "
          "lines running from the core out to the five points; a few flat glossy light-brown seeds set in the arms near "
          "the centre; a thin waxy golden-orange skin along the outline. Glistening wet, tiny beads of juice, crisp "
          "specular highlights. Photorealistic. No shadow, no plate, no knife, no other fruit, no text. Fully "
          "transparent background.")


def gen(n):
    import orimg
    os.makedirs(RAW, exist_ok=True)
    jobs = [i for i in range(n) if not os.path.exists(os.path.join(RAW, f"cand_{i}.png"))]

    def one(i):
        try:
            _, cost = orimg.generate(os.path.join(RAW, f"cand_{i}.png"), PROMPT, "1:1", True, (), MODEL, "high")
            return f"cand_{i}: ok ${cost}"
        except Exception as e:
            return f"cand_{i}: FAIL {str(e)[:200]}"
    with ThreadPoolExecutor(4) as ex:
        for line in ex.map(one, jobs):
            print(line, flush=True)


def outline(alpha, cx, cy, n=720):
    """R(angle) of a star-shaped alpha mask about (cx, cy): the farthest opaque pixel along each ray (y up)."""
    h, w = alpha.shape
    rs = np.arange(0, max(w, h), .5)
    R = np.zeros(n)
    for k in range(n):
        a = 2 * math.pi * k / n
        xs = np.clip((cx + rs * math.cos(a)).astype(int), 0, w - 1)
        ys = np.clip((cy - rs * math.sin(a)).astype(int), 0, h - 1)
        on = alpha[ys, xs] > 128
        R[k] = rs[np.nonzero(on)[0][-1]] if on.any() else 0
    return R


def points(R, n=5):
    """The angle (radians) that best lines up n evenly spaced maxima of R: the star's first point."""
    N = len(R)
    best, at = -1, 0
    for k in range(N // n):
        s = sum(R[(k + j * N // n) % N] for j in range(n))
        if s > best:
            best, at = s, k
    return 2 * math.pi * at / N


def warp(i):
    src = Image.open(os.path.join(RAW, f"cand_{i}.png")).convert("RGBA")
    px = np.asarray(src, np.float32)
    al = px[..., 3]
    # the photo's star: the largest opaque blob's centre of mass (alpha), then its outline
    ys, xs = np.nonzero(al > 128)
    cy, cx = ys.mean(), xs.mean()
    Rp = outline(al, cx, cy)
    # the mesh's cut, in its own (y, z): z up, as the texture's v
    pts = np.array(json.load(open(CAP))["pts"])
    am = np.arctan2(pts[:, 1], pts[:, 0]) % (2 * math.pi)
    rm = np.hypot(pts[:, 0], pts[:, 1])
    o = np.argsort(am)
    am, rm = am[o], rm[o]
    N = len(Rp)
    grid = 2 * math.pi * np.arange(N) / N
    Rm = np.interp(grid, np.concatenate([am - 2 * math.pi, am, am + 2 * math.pi]), np.concatenate([rm, rm, rm]))
    turn = points(Rp) - points(Rm)                    # photo angle = mesh angle + turn
    # the face texture: texel (u, v) -> mesh (y, z) -> polar -> the photo's pixel at the same fraction of its outline
    u = (np.arange(SIZE) + .5) / SIZE
    U, V = np.meshgrid(u, u[::-1])                    # row 0 is the top (v = 1)
    Y, Z = (U - .5) / SCALE, (V - .5) / SCALE
    a = np.arctan2(Z, Y) % (2 * math.pi)
    r = np.hypot(Y, Z)
    rm_a = np.interp(a, grid, Rm, period=2 * math.pi)
    frac = np.minimum(r / np.maximum(rm_a, 1e-6), 1.0) * .985   # (just inside the photo's own edge: no fringe)
    ap = (a + turn) % (2 * math.pi)
    rp_a = np.interp(ap, grid, Rp, period=2 * math.pi)
    sx = cx + frac * rp_a * np.cos(ap)
    sy = cy - frac * rp_a * np.sin(ap)
    out = np.zeros((SIZE, SIZE, 3), np.float32)
    # bilinear sample of the photo (colour only: the cut's own outline is the mask)
    x0, y0 = np.floor(sx).astype(int), np.floor(sy).astype(int)
    fx, fy = (sx - x0)[..., None], (sy - y0)[..., None]
    H, W = al.shape
    c = lambda yy, xx: px[np.clip(yy, 0, H - 1), np.clip(xx, 0, W - 1), :3]
    out = (c(y0, x0) * (1 - fx) * (1 - fy) + c(y0, x0 + 1) * fx * (1 - fy) + c(y0 + 1, x0) * (1 - fx) * fy
           + c(y0 + 1, x0 + 1) * fx * fy)
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray(out.clip(0, 255).astype(np.uint8), "RGB").save(os.path.join(OUT, "face.png"), optimize=True)
    json.dump({"scale": SCALE, "glow": 0.03, "hue": 0.52, "sat": 1.1, "val": 0.55, "coat": 0.24, "coat_rough": 0.03, "dome": 0.06, "source": f"cand_{i}", "turn_deg": round(math.degrees(turn), 2),
               "model": MODEL}, open(os.path.join(OUT, "face.json"), "w"), indent=1)
    # a preview: the texture, the cut's outline drawn on it
    pv = Image.open(os.path.join(OUT, "face.png")).convert("RGB")
    from PIL import ImageDraw
    d = ImageDraw.Draw(pv)
    poly = [((.5 + y * SCALE) * SIZE, (1 - (.5 + z * SCALE)) * SIZE) for y, z in pts[o]]
    d.line(poly + poly[:1], fill=(0, 255, 255), width=2)
    pv.save(os.path.join(RAW, f"warp_preview_{i}.png"))
    print("face.png from", f"cand_{i}", "turn", round(math.degrees(turn), 1), "deg")


if __name__ == "__main__":
    step = sys.argv[1]
    if step == "gen":
        gen(int(sys.argv[2]) if len(sys.argv) > 2 else 3)
    elif step == "warp":
        warp(int(sys.argv[2]))
