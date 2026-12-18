"""Juice Dojo: rebuild the juice splashes and the wall residue from scratch - one command.

    python tools/blender/build_juice.py [res=160] [spp=64] [only=burst_a,drops] [skip=splash,wall,pack]

Runs, in turn (each step's output is the next one's input; raw renders and sim caches stay in art/raw/juice/,
gitignored):
  1. Blender: tools/blender/juice_splash.py - every splash simulated (Mantaflow FLIP) and rendered (Cycles, GPU), and
     the single drops                                                      ~1.5-2 h at res 160 on an RTX 3070 Ti
  2. Blender: tools/blender/juice_wall.py - the wall residue: splats thrown at a wall, and runs      ~15 min
  3. this Python: tools/blender/pack_juice.py splash wall sheets - the atlases and stain tiles into
     frontend/assets/fx/, and contact sheets into art/raw/juice/sheets/ (needs numpy + Pillow)
Blender is run headless (-b) but not with --factory-startup (that drops the Cycles GPU set-up). BLENDER overrides
the path to blender.exe.
"""
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
BLENDER = os.environ.get("BLENDER", r"C:\Program Files\Blender Foundation\Blender 4.2\blender.exe")


def blender(script, args):
    t = time.time()
    cmd = [BLENDER, "-b", "--python", os.path.join(HERE, script), "--"] + args
    print("$", " ".join(cmd), flush=True)
    subprocess.run(cmd, cwd=ROOT, check=True)
    print(f"[build] {script}: {time.time() - t:.0f} s", flush=True)


def main():
    kv = dict(a.split("=", 1) for a in sys.argv[1:] if "=" in a)
    skip = kv.pop("skip", "").split(",")
    passthrough = [f"{k}={v}" for k, v in kv.items() if k in ("res", "spp", "only", "stage")]
    if "splash" not in skip:
        blender("juice_splash.py", passthrough)
    if "wall" not in skip:
        blender("juice_wall.py", [a for a in passthrough if not a.startswith("only=")])
    if "pack" not in skip:
        subprocess.run([sys.executable, os.path.join(HERE, "pack_juice.py"), "splash", "wall", "sheets", "orange", "red", "milk", "ice"],
                       cwd=ROOT, check=True)


if __name__ == "__main__":
    main()
