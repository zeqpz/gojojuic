"""The meters' small icons (assets/meters/*.webp): single frames of the game's own 3D fruit renders (the full-size
sheets in assets/fruit), so the star collector, the wave track's Gold Melon and the bomb gauge show the very fruit
that falls, not a separate 2D drawing.

    python tools/pack_meter_icons.py
"""
import json
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "frontend", "assets", "fruit")
OUT = os.path.join(HERE, "..", "frontend", "assets", "meters")
SIZE = 112
# icon -> (sheet, tumble frame): a frame that faces the camera well
PICK = {"star": ("SC", 46), "melon": ("JM", 6), "bomb": ("BOMB", 10), "peach": ("PW5", 4), "frost": ("FRZ", 4)}


def main():
    meta = json.load(open(os.path.join(SRC, "meta.json"), encoding="utf-8"))
    C, cols = meta["cell"], meta["cols"]
    os.makedirs(OUT, exist_ok=True)
    for name, (fid, q) in PICK.items():
        first = meta["fruit"][fid]["clips"]["whole"][0]
        q += first
        sheet = Image.open(os.path.join(SRC, f"{fid}.webp")).convert("RGBA")
        x, y = (q % cols) * C, (q // cols) * C
        im = sheet.crop((x, y, x + C, y + C)).resize((SIZE, SIZE), Image.LANCZOS)
        im.save(os.path.join(OUT, f"{name}.webp"), "WEBP", quality=90, method=6)
        print(name, os.path.getsize(os.path.join(OUT, f"{name}.webp")))


if __name__ == "__main__":
    main()
