"""Repack ONE fruit's three sheets after a re-render (tools/blender/sc_cut.py for the star fruit), touching nothing else.

    python tools/pack_sc.py [ID]          # default SC

  assets/fruit/<ID>.webp     192 px cells   pack_sprites.pack (its meta entry updated in meta.json)
  assets/fruit/m/<ID>.webp   144 px cells   the same layout, from the same renders (the game takes it on touch screens)
  assets/fruit/s/<ID>.webp   128 px cells   the phone tier: pack_phone_sheets' frame picks, from the new desktop sheet
                                            (its entry updated in s/meta.json)
pack_sprites.py and pack_phone_sheets.py each redo every fruit (and pack_sprites rewrites the contact sheet with only the
fruit given): re-encoding fourteen untouched sheets would only churn them."""
import json
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pack_phone_sheets as phone  # noqa: E402
import pack_sprites as ps  # noqa: E402

FRUIT = os.path.join(HERE, "..", "frontend", "assets", "fruit")
M_CELL, M_Q = 144, 86


def main(ID):
    # desktop
    sheet, clips, m = ps.pack(ID)
    meta_path = os.path.join(FRUIT, "meta.json")
    meta = json.load(open(meta_path, encoding="utf-8"))
    meta["fruit"][ID] = m
    json.dump(meta, open(meta_path, "w", encoding="utf-8"), indent=1)
    print(f"{ID}: {sheet.size[0]}x{sheet.size[1]}, {m['bytes'] // 1024} KB")
    # 3/4 size, from the renders themselves
    seqs = [im for c in ps.CLIPS for im in ps.frames(ID, c)]
    rows = (len(seqs) + ps.COLS - 1) // ps.COLS
    ms = Image.new("RGBA", (M_CELL * ps.COLS, M_CELL * rows), (0, 0, 0, 0))
    for t, im in enumerate(seqs):
        ms.paste(im.resize((M_CELL, M_CELL), Image.LANCZOS), ((t % ps.COLS) * M_CELL, (t // ps.COLS) * M_CELL))
    mp = os.path.join(FRUIT, "m", f"{ID}.webp")
    ms.save(mp, "WEBP", quality=M_Q, method=6)
    print(f"m/{ID}: {ms.size[0]}x{ms.size[1]}, {os.path.getsize(mp) // 1024} KB")
    # phone: pack_phone_sheets' picks, for this fruit only
    C, cols = meta["cell"], meta["cols"]
    frames, pclips = [], {}
    for name in ("whole", "wob", "openR", "openL"):
        if name not in m["clips"]:
            continue
        first, n = m["clips"][name]
        keep = list(range(first, first + n, phone.STEP[name]))
        pclips[name] = [len(frames), len(keep)]
        for q in keep:
            x, y = (q % cols) * C, (q // cols) * C
            frames.append(sheet.crop((x, y, x + C, y + C)).resize((phone.CELL, phone.CELL), Image.LANCZOS))
    prow = (len(frames) + phone.COLS - 1) // phone.COLS
    out = Image.new("RGBA", (phone.COLS * phone.CELL, prow * phone.CELL), (0, 0, 0, 0))
    for i, fr in enumerate(frames):
        out.paste(fr, ((i % phone.COLS) * phone.CELL, (i // phone.COLS) * phone.CELL))
    sp = os.path.join(FRUIT, "s", f"{ID}.webp")
    out.save(sp, "WEBP", quality=88, method=6)
    smeta_path = os.path.join(FRUIT, "s", "meta.json")
    smeta = json.load(open(smeta_path, encoding="utf-8"))
    mm = {k: v for k, v in m.items() if k not in ("clips", "bytes", "track")}
    mm["clips"] = pclips
    if "bbox" in m:
        mm["bbox"] = [round(v * phone.CELL / C) for v in m["bbox"]]
    mm["bytes"] = os.path.getsize(sp)
    smeta["fruit"][ID] = mm
    json.dump(smeta, open(smeta_path, "w", encoding="utf-8"), indent=1)
    print(f"s/{ID}: {out.size[0]}x{out.size[1]}, {mm['bytes'] // 1024} KB")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "SC")
