"""The golden star fruit's (SC) cut face, redone with a photographed carambola cross-section (owner, 2026-12-18:
"Redo star fruit halves" - the old cut face was a flat glowing yellow star).

The fruit, its halves and the lighting are fruitkit's (same mesh, same bisect, same rig); only the INSIDE material of
the halves changes: tools/sc_face.py warps the photo so its star outline sits exactly on the cut's outline (the cut
face's boundary, exported here by the "cap" step), and this material maps it on by object coordinates, under the
kit's wet coat, dome-tilted normal and fine fibre bump.

    blender -b --python tools/blender/sc_cut.py -- cap                     # art/blender/sc_cap.json (the cut's outline)
    blender -b --python tools/blender/sc_cut.py -- test <dir> [old]        # whole_00, wob_00, open*_00 + last, into <dir>
    blender -b --python tools/blender/sc_cut.py -- render [clips]          # art/blender/frames/SC/<clip>_NN.png
"""
import json
import math
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
FACE = os.path.join(ROOT, "art", "sc_face", "face.png")       # tools/sc_face.py writes it
CAP = os.path.join(ROOT, "art", "blender", "sc_cap.json")

K = {"__name__": "fruitkit", "__file__": os.path.join(HERE, "fruitkit.py")}
exec(open(K["__file__"], encoding="utf-8").read(), K)


def cap_outline():
    """The right half's cut face, in the mesh's own (= Object texture) coordinates: its boundary as (y, z) points."""
    K["build"]("SC")
    h = bpy.data.objects["SC_halfL"]                  # make_half(ob, -1): the right half, cut face toward -X
    me = h.data
    caps = [p for p in me.polygons if p.material_index == 1]
    pts = []
    for p in caps:
        for vi in p.vertices:
            co = me.vertices[vi].co
            pts.append((round(co.y, 5), round(co.z, 5)))
    os.makedirs(os.path.dirname(CAP), exist_ok=True)
    json.dump({"pts": pts, "faces": len(caps), "x": round(me.vertices[caps[0].vertices[0]].co.x, 5)}, open(CAP, "w"))
    print("cap:", len(caps), "faces", len(pts), "points ->", CAP)


def face_material():
    """fruitkit's inside_gloss with the photo as its colour: Object (y, z) -> the face texture's UV."""
    meta = json.load(open(FACE.replace(".png", ".json")))
    s, glow = meta["scale"], meta.get("glow", 0.0)

    def colour(nt):
        n = K["_n"]
        co = n(nt, "ShaderNodeTexCoord", -1300, 0).outputs["Object"]
        sep = n(nt, "ShaderNodeSeparateXYZ", -1100, 0)
        nt.links.new(co, sep.inputs[0])
        # u = .5 + y * s, v = .5 + z * s (the warp in sc_face.py uses the same map)
        mk = lambda a, op, b, x, y: K["mnode"](nt, op, a, b, x, y)
        u = mk(mk(sep.outputs["Y"], "MULTIPLY", s, -900, 100), "ADD", 0.5, -700, 100)
        v = mk(mk(sep.outputs["Z"], "MULTIPLY", s, -900, -100), "ADD", 0.5, -700, -100)
        cmb = n(nt, "ShaderNodeCombineXYZ", -500, 0)
        nt.links.new(u, cmb.inputs[0])
        nt.links.new(v, cmb.inputs[1])
        tex = n(nt, "ShaderNodeTexImage", -300, 0)
        tex.image = bpy.data.images.load(FACE, check_existing=True)
        tex.extension = "EXTEND"
        tex.interpolation = "Cubic"
        nt.links.new(cmb.outputs[0], tex.inputs["Vector"])
        return tex.outputs["Color"]
    # The photo already has its own wet highlights and its seeds: the kit's full wet coat, its lens-shaped dome and
    # its subsurface washed the middle white and turned the seeds pink. So: a thinner, rougher coat on a flatter
    # dome (a soft sheen that still moves as the half turns), little subsurface, a faint glow (the scatter fruit is
    # lit from within).
    m = K["inside_gloss"]("fk_SC_in_photo", colour, glow=glow, sss_rad=(1.0, 0.8, 0.2), sat=meta.get("sat", 1.0),
                          val=meta.get("val", 1.0), rough=0.34, spec=0.18, coat=meta.get("coat", 0.22),
                          coat_rough=meta.get("coat_rough", 0.1), sss=0.05, dome=meta.get("dome", 0.04), bump_str=0.04)
    for nd in m.node_tree.nodes:                     # turned toward the gold of the skin (the photo is a warmer orange)
        if nd.type == "HUE_SAT":
            nd.inputs["Hue"].default_value = meta.get("hue", 0.5)
    return m


def use_face():
    m = face_material()
    for name in ("SC_halfL", "SC_halfR"):
        ob = bpy.data.objects[name]
        if len(ob.material_slots) > 1:
            ob.material_slots[1].material = m        # slot 1 is the INSIDE material (fruitkit make_half)
        else:
            ob.data.materials.append(m)


if __name__ == "__main__" and "--" in sys.argv:
    args = sys.argv[sys.argv.index("--") + 1:]
    step = args[0]
    if step == "cap":
        cap_outline()
    elif step == "test":
        # a few frames into <dir>, the same poses as the clips' frames: whole_00 (n = 1 is frame 0 of any n), wob_00,
        # open*_00 and open*_01 (n = 2: the eased end, = frame 7 of 8)
        K["build"]("SC")
        if len(args) < 3 or args[2] != "old":
            use_face()
        K["FRAMES"], K["N_WHOLE"], K["N_WOB"], K["N_OPEN"] = args[1], 1, 4, 2   # wob: 0, +28, 0, -28 deg
        K["render"]("SC")
    elif step == "render":
        K["build"]("SC")
        use_face()
        K["render"]("SC", tuple(args[1].split(",")) if len(args) > 1 else ("wob", "openR", "openL"))
