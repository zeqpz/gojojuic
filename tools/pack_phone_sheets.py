"""The phone tier's fruit sheets (assets/fruit/s/ + its own meta.json), cut from the full-size desktop sheets.

Why: on the iPhone 12 profile the game held ~126 MB of decoded fruit sheets (assets/fruit/m, 144 px cells, 104 frames
each) - the biggest single piece of the ~400 MB it held at the board, against the ~290 MB the sister games pass Engine's
iPhone test at. A phone draws a fruit ~140 device px wide (the fx canvas is at most 2x), and drawFruit crossfades
between frames, so the phone sheet keeps every other frame of the 64-frame tumble (32, as the game had before the
2026-11-19 re-render), half the halves' 24-frame rocking (12) and every slice-open frame, at 128 px cells:
60 frames, 8 x 8 -> 1024 x 1024 = 4.2 MB decoded a sheet, ~62 MB for all 15 (BOMB: 32 frames, 1024 x 512).

    python tools/pack_phone_sheets.py            (reads assets/fruit/*.webp + meta.json, writes assets/fruit/s/)
"""
import json
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "frontend", "assets", "fruit")
OUT = os.path.join(SRC, "s")
CELL = 128
COLS = 8
# clip -> keep every n-th frame
STEP = {"whole": 2, "wob": 2, "openR": 1, "openL": 1}


def main():
    meta = json.load(open(os.path.join(SRC, "meta.json"), encoding="utf-8"))
    C, cols = meta["cell"], meta["cols"]
    os.makedirs(OUT, exist_ok=True)
    out_meta = {k: v for k, v in meta.items() if k != "fruit"}
    out_meta.update({"cell": CELL, "cols": COLS, "fruit": {}})
    total = 0
    for fid, m in meta["fruit"].items():
        sheet = Image.open(os.path.join(SRC, f"{fid}.webp")).convert("RGBA")
        frames, clips = [], {}
        for name in ("whole", "wob", "openR", "openL"):
            if name not in m["clips"]:
                continue
            first, n = m["clips"][name]
            keep = list(range(first, first + n, STEP[name]))
            clips[name] = [len(frames), len(keep)]
            for q in keep:
                x, y = (q % cols) * C, (q // cols) * C
                frames.append(sheet.crop((x, y, x + C, y + C)).resize((CELL, CELL), Image.LANCZOS))
        rows = (len(frames) + COLS - 1) // COLS
        out = Image.new("RGBA", (COLS * CELL, rows * CELL), (0, 0, 0, 0))
        for i, fr in enumerate(frames):
            out.paste(fr, ((i % COLS) * CELL, (i // COLS) * CELL))
        path = os.path.join(OUT, f"{fid}.webp")
        out.save(path, "WEBP", quality=88, method=6)
        mm = {k: v for k, v in m.items() if k not in ("clips", "bytes", "track")}
        mm["clips"] = clips
        if "bbox" in m:
            mm["bbox"] = [round(v * CELL / C) for v in m["bbox"]]
        if "track" in m:   # the bomb's fuse spark, per tumble frame (fractions of the cell: no rescale)
            mm["track"] = {k: v[::STEP["whole"]] for k, v in m["track"].items()}
        mm["bytes"] = os.path.getsize(path)
        out_meta["fruit"][fid] = mm
        total += out.size[0] * out.size[1] * 4
        print(f"{fid}: {len(frames)} frames, {out.size[0]}x{out.size[1]}, {mm['bytes'] // 1024} KB")
    json.dump(out_meta, open(os.path.join(OUT, "meta.json"), "w", encoding="utf-8"), indent=1)
    print(f"decoded, all sheets: {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
