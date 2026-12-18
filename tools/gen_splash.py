"""Juice Dojo: the juice splashes, as high-speed photographs of real juice (OpenRouter image generation) instead of drawn
beads and blobs (owner, 2026-12-17: "the splashes don't look good ... don't blend well, overlap weird and don't look
realistic ... generate them as spliced images").

    python tools/gen_splash.py gen  [family ...]   # -> art/raw/splash2/<family>_<shape>.png (skips what exists)
    python tools/gen_splash.py pack                # -> frontend/assets/fx/juice_<family>.webp + juice.json

Each family is one juice (several fruit share one: the golden fruit, the milky ones); each is photographed in two
shapes: `burst` (a splash exploding out in every direction) and `fan` (two opposed sheets flung out sideways from a
thin line, like the spray from a fruit cut clean through - the game turns it along the stroke).

pack turns each photo into a strip the game plays as a flipbook (see fxkit.js splash()):
  frame 0  the whole splash
  frame 1  the sheet thinning: its thin films, streams and fine spray gone, the thick body and the big drops left
  frame 2  what is left: the thickest cores and the biggest drops
(the dissolve key is how thick the liquid stands around each point - the alpha blurred - with a little noise, so the
sheet tears into holes and ligaments the way a real splash breaks up; the game cross-fades the frames while the splash
grows, sags and fades) and a row of single drops cut from the photo's own spray (the drops the game throws).
Model and cost per image are logged to art/log.jsonl by orimg.py."""
import json, os, sys, glob
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "art", "raw", "splash2")
FX = os.path.join(ROOT, "frontend", "assets", "fx")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

MODEL = "openai/gpt-image-2.6-flare"

FAMILIES = {
    "red":    "bright red watermelon juice: rich deep red where the liquid is thick, lighter see-through red where it "
              "is thin, a few tiny flecks of pink pulp",
    "golden": "golden-yellow pineapple juice: warm amber-gold where it is thick, bright clear yellow where it is thin, "
              "a few tiny fibres of pulp",
    "lemon":  "pale lemon juice: clear, light lemon-yellow, slightly cloudy, see-through where it is thin",
    "milk":   "creamy white coconut milk: opaque milky white with soft cool grey shading and bright highlights",
    "apple":  "cloudy pale apple juice: light golden-cream, slightly translucent",
    "orange": "bright orange juice: vivid orange where it is thick, lighter where it is thin, tiny flecks of pulp",
    "kiwi":   "bright lime-green kiwi juice: vivid green, see-through where it is thin, a few tiny black seeds",
    "ice":    "half-frozen icy pale-blue grape slush: clear pale ice-blue liquid with tiny glittering ice crystals",
    "blue":   "glowing electric-blue magical fruit juice: vivid saturated blue, luminous, see-through where it is thin",
    "purple": "glowing violet-purple magical fruit juice: vivid saturated violet, luminous, see-through where it is thin",
}
# which juice each fruit throws (fruit ids as in assets/fruit/meta.json)
FRUIT = {"H1": "red", "H2": "golden", "H3": "milk", "H4": "milk", "L1": "orange", "L2": "apple", "L3": "lemon",
         "L4": "kiwi", "SC": "golden", "JM": "golden", "FRZ": "ice", "PW2": "blue", "PW3": "purple", "PW5": "orange",
         "PW10": "golden"}

SHAPES = {
    "burst": ("1:1", "A single explosive splash of {juice}, frozen in mid-air by a high-speed flash photograph: a ragged "
                     "sheet of glossy liquid bursting outward from the centre in every direction, tearing at its edges "
                     "into thin streams and ligaments that break into hundreds of round droplets of many sizes flying "
                     "outward."),
    "fan":   ("3:2", "A splash of {juice}, frozen in mid-air by a high-speed flash photograph, exactly as it sprays out "
                     "of a fruit cut clean through by a sword: two glossy fans of liquid flung out sideways, one to the "
                     "left and one to the right, from a thin vertical line in the centre; each fan a torn sheet of liquid "
                     "breaking into long streams, ligaments and hundreds of round droplets of many sizes. Much wider "
                     "than tall."),
}
TAIL = (" Crisp glossy specular highlights, photorealistic. No fruit, no glass, no surface, no shadow, no text. Isolated "
        "on a fully transparent background, centred, the splash filling most of the frame.")


def gen(fams):
    import orimg
    jobs = [(f, s) for f in fams for s in SHAPES if not os.path.exists(os.path.join(RAW, f"{f}_{s}.png"))]
    os.makedirs(RAW, exist_ok=True)

    def one(job):
        f, s = job
        aspect, p = SHAPES[s]
        try:
            _, cost = orimg.generate(os.path.join(RAW, f"{f}_{s}.png"), p.format(juice=FAMILIES[f]) + TAIL, aspect, True,
                                     (), MODEL, "high")
            return f"{f}_{s}: ok ${cost}"
        except Exception as e:
            return f"{f}_{s}: FAIL {str(e)[:200]}"
    with ThreadPoolExecutor(4) as ex:
        for line in ex.map(one, jobs):
            print(line, flush=True)


if __name__ == "__main__":
    step, rest = sys.argv[1], sys.argv[2:]
    if step == "gen":
        gen(rest or list(FAMILIES))
    elif step == "pack":
        import pack_juice
        pack_juice.main()
