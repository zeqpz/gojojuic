"""Juice Dojo: the juice splashes as real liquid - Mantaflow FLIP simulations rendered with Cycles.

    blender -b --python tools/blender/juice_splash.py -- [only=burst_a,fan0_a,drops] [res=160] [spp=64] [quick=1] [stage=sim,render]

(never --factory-startup: that drops Cycles' GPU set-up and the add-ons; tools/blender/build_juice.py runs the lot.)

Every splash is the juice of one fruit-sized body (r = 5 cm, at real scale: g = 9.81 m/s^2, juice-like surface tension)
bursting out of the cut: frame 1 is the liquid still sitting where the fruit was, then a velocity field throws it out -
radially, along the cut line both ways, as a sheet that thins and tears into ligaments and drops, as heavy pulp, as a
fine spray, as a big glob that stretches and breaks up. The liquid is made of small emitter blobs, each with its own
initial velocity (that is what breaks the symmetry into jets and fingers); FLIP (Mantaflow) does the rest.

The look is rendered in neutral grey, once for every juice: the game colours it (fxkit.js: hard-light, so the
highlights stay white). Per rendered frame, art/raw/juice/sims/<name>/f<NN>.npz holds float16 planes:
    comb    the picture (denoised: OIDN with albedo and normals) - glossy surface over a subsurface-scattering body
    spec    the glossy passes (raw): where the highlights are
    back    the back light's light group (raw): where it shines through, the juice is thin
    alpha   coverage, motion-blurred
and meta.json the frames' sim times. "drops" renders the single drops the game throws around a splash. The camera is orthographic, front on (looking along +Y), gravity down the picture;
PX_PER_M sets the scale (the fruit's 10 cm = 128 px). tools/blender/pack_juice.py trims, fades and packs them.
"""
import json
import math
import os
import random
import shutil
import sys
import time

import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "art", "raw", "juice")
R0 = .05                      # the fruit's radius (m)
PX_PER_M = 1280               # render scale: the fruit's diameter is 128 px
FPS, TSCALE = 100, .5         # 100 frames a second at half time: one frame is 5 ms of the splash
FRAMES = 37                   # 0.18 s of splash, played in the game over ~0.5 s (a high-speed camera)
# which sim frames are rendered (the start is dense: the burst changes fastest there)
HX, ZLO, ZHI = .30, -.34, .24   # the domain's half width, bottom and top (the camera frames it: the cut is at HX, ZHI px)
PICK = [1, 2, 3, 5, 7, 9, 12, 15, 19, 24, 30, 37]
PACE = .72                    # every emitter's speed times this (tuned by eye: the splash stays in frame as it falls)


def args():
    out = {}
    if "--" in sys.argv:
        for a in sys.argv[sys.argv.index("--") + 1:]:
            k, _, v = a.partition("=")
            out[k] = v
    return out


ARGS = args()


# ---------------------------------------------------------------- the splashes
# Each SPEC is (kind, seed, options); emit() turns it into emitter blobs [(pos, radius, velocity)].
def unit(rng, flat=.35):
    """A random direction, flattened in depth (Y): the splash plays out mostly across the picture."""
    while True:
        v = Vector((rng.gauss(0, 1), rng.gauss(0, 1) * flat, rng.gauss(0, 1)))
        if v.length > 1e-3:
            return v.normalized()


def in_ball(rng, r):
    while True:
        v = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))
        if v.length <= 1:
            return v * r


def lobes(rng, k0=5, k1=9, amp=1.0):
    """A rim speed that varies round the splash (a few lobes): the liquid's own instability, so it throws fingers."""
    ks = [rng.randint(k0, k1) for _ in range(2)]
    ph = [rng.uniform(0, math.tau) for _ in range(2)]
    return lambda a: 1 + amp * (.22 * math.sin(ks[0] * a + ph[0]) + .12 * math.sin(ks[1] * a + ph[1]))


def emit(kind, seed, o):
    rng = random.Random(seed)
    blobs = []
    up = Vector((0, 0, o.get("up", .3)))
    if kind == "burst":                     # radial explosion: the fruit's juice blown out every way, in jets
        rim = lobes(rng)
        for j in range(o.get("jets", 22)):
            d = unit(rng, .4)
            vj = rng.uniform(*o.get("v", (1.3, 2.6))) * rim(math.atan2(d.z, d.x))
            for k in range(rng.randint(2, 4)):  # each jet a string of blobs, the outer ones faster: it stretches
                f = rng.uniform(.25, .95)
                r = rng.uniform(.006, .011)
                p = d * (f * (R0 - r)) + Vector((rng.gauss(0, .004), rng.gauss(0, .004), rng.gauss(0, .004)))
                blobs.append((p, r, d * vj * (.3 + .7 * f) + up))
        for i in range(o.get("fine", 34)):  # fine fast drops
            d = unit(rng, .4)
            blobs.append((d * rng.uniform(.02, R0 * .9), rng.uniform(.004, .006), d * rng.uniform(2.0, 3.4) + up))
        for i in range(o.get("fill", 4)):   # a little left at the cut, slow
            blobs.append((in_ball(rng, R0 * .4), rng.uniform(.008, .012), unit(rng) * rng.uniform(.3, .7) + up))
    elif kind == "fan":                     # along the cut line, both ways: streams of juice fanning out of the cut
        th = math.radians(o.get("axis", 0))
        a = Vector((math.cos(th), 0, math.sin(th)))          # the cut line in the picture
        nrm = Vector((-math.sin(th), 0, math.cos(th)))       # across it
        for i in range(o.get("n", 30)):
            u = rng.uniform(-1, 1)
            s = 1 if u >= 0 else -1
            r = rng.uniform(.005, .010)
            p = a * (u * R0 * .8) + Vector((0, rng.uniform(-.02, .02), 0)) + nrm * rng.gauss(0, .006)
            spd = rng.uniform(*o.get("v", (1.4, 2.9))) * (.45 + .55 * abs(u))
            ang = rng.gauss(0, o.get("spread", .32))           # each stream's own angle off the line: it fans
            d = (a * s * math.cos(ang) + nrm * math.sin(ang)).normalized()
            blobs.append((p, r, d * spd + Vector((0, rng.gauss(0, .2), 0)) + up))
        for i in range(o.get("fine", 22)):  # fine drops flung along the line
            u = rng.choice((-1, 1))
            ang = rng.gauss(0, o.get("spread", .32) * 1.3)
            d = (a * u * math.cos(ang) + nrm * math.sin(ang)).normalized()
            blobs.append((a * u * rng.uniform(.01, R0 * .8), rng.uniform(.0035, .0055), d * rng.uniform(2.2, 3.6) + up))
        for i in range(o.get("core", 3)):    # what dribbles off the cut
            blobs.append((in_ball(rng, R0 * .3), rng.uniform(.008, .012), unit(rng) * rng.uniform(.15, .45) + up))
    elif kind == "sheet":                   # a sheet flung out in the picture's plane: its rim throws fingers, it tears
        ring = o.get("ring", 0)
        rim = lobes(rng, 6, 11, 1.7 if ring else 1.0)
        for i in range(o.get("n", 120)):
            ang = rng.uniform(0, math.tau)
            rr = R0 * (rng.uniform(.7, 1.0) if ring else math.sqrt(rng.uniform(.03, 1.0)))
            p = Vector((math.cos(ang) * rr, rng.uniform(-.004, .004), math.sin(ang) * rr))
            k = rr / R0
            spd = o.get("v", 2.4) * (k if not ring else 1) * rim(ang) * rng.uniform(*((.8, 1.2) if ring else (.92, 1.08)))
            v = Vector((math.cos(ang), 0, math.sin(ang))) * spd + Vector((0, rng.gauss(0, .06), 0)) + up
            blobs.append((p, rng.uniform(.005, .008), v))
    elif kind == "pulp":                    # heavy and thick: a few big gobs, slower, viscous
        for i in range(o.get("n", 20)):
            d = unit(rng, .5)
            d.z = d.z * .8 + .25
            d.normalize()
            p = d * rng.uniform(0, R0 * .6)
            blobs.append((p, rng.uniform(.009, .016), d * rng.uniform(*o.get("v", (.6, 2.0))) + up * .5))
    elif kind == "mist":                    # a fine spray: many small fast drops
        for i in range(o.get("n", 120)):
            d = unit(rng, .4)
            p = d * rng.uniform(.01, R0 * .9)
            blobs.append((p, rng.uniform(.0035, .0055), d * rng.uniform(*o.get("v", (2.2, 4.0))) + up))
        for i in range(o.get("core", 4)):
            blobs.append((in_ball(rng, R0 * .3), rng.uniform(.007, .010), unit(rng) * rng.uniform(.3, .8) + up))
    elif kind == "blob":                    # one big glob, pulled apart: it necks, strings out and breaks into drops
        th = math.radians(o.get("axis", 0))
        a = Vector((math.cos(th), 0, math.sin(th)))
        for s in (1, -1):
            for i in range(o.get("n", 11)):
                p = a * s * rng.uniform(R0 * .1, R0 * .65) + in_ball(rng, R0 * .3)
                f = rng.uniform(.4, 1.5)                  # each piece at its own speed: it necks and tears apart
                spd = o.get("v", 1.4) * f * (1.2 if s > 0 else .85)
                blobs.append((p, rng.uniform(.011, .017), a * s * spd + up * 1.2 + unit(rng) * .35))
    k = o.get("pace", PACE)
    return [(p, r, v * k) for p, r, v in blobs]


# name -> (kind, seed, options, sim settings)
SPECS = {
    "burst_a": ("burst", 11, {}, {}),
    "burst_b": ("burst", 23, {"jets": 28, "v": (1.6, 3.0), "fill": 2}, {}),
    "fan0_a": ("fan", 41, {"axis": 0}, {}),
    "fan0_b": ("fan", 43, {"axis": 0, "spread": .45, "v": (1.2, 2.5)}, {}),
    "fan45_a": ("fan", 47, {"axis": 45}, {}),
    "fan45_b": ("fan", 53, {"axis": 45, "spread": .45, "v": (1.2, 2.5)}, {}),
    "fan90_a": ("fan", 59, {"axis": 90}, {}),
    "fan90_b": ("fan", 61, {"axis": 90, "spread": .45, "v": (1.2, 2.5)}, {}),
    "sheet_a": ("sheet", 67, {}, {"tension": .06}),
    "sheet_b": ("sheet", 71, {"ring": 1, "v": 2.0, "n": 140}, {"tension": .06}),
    "pulp_a": ("pulp", 73, {}, {"tension": .07}),
    "pulp_b": ("pulp", 79, {"n": 15, "v": (.8, 2.2)}, {"tension": .07}),
    "mist_a": ("mist", 83, {}, {}),
    "mist_b": ("mist", 89, {"n": 150, "v": (2.6, 4.6)}, {}),
    "blob_a": ("blob", 97, {"axis": 12}, {"tension": .06}),
    "blob_b": ("blob", 101, {"axis": -30, "v": 1.7}, {"tension": .06}),
}


# ---------------------------------------------------------------- scene
def clear():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras):
        for b in list(coll):
            if b.users == 0:
                coll.remove(b)


def use_gpu(sc):
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.refresh_devices()
            gpus = [d for d in prefs.devices if d.type == kind]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type == kind
                sc.cycles.device = "GPU"
                return kind
        except TypeError:
            pass
    sc.cycles.device = "CPU"
    return "CPU"


def light(name, kind, loc, size, power, aim=(0, 0, 0), col=(1, 1, 1), shape="RECTANGLE", sy=None):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = power
    ld.color = col
    if kind == "AREA":
        ld.shape = shape
        ld.size = size
        ld.size_y = sy if sy is not None else size
    ob = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    d = Vector(aim) - Vector(loc)
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    return ob


def card(name, loc, size, strength, aim=(0, 0, 0)):
    """An emitting card seen only in reflections: the window shapes in the juice's highlights."""
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = (size[0], size[1], 1)
    d = Vector(aim) - Vector(loc)
    ob.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = strength
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    ob.data.materials.append(m)
    ob.visible_camera = False
    ob.visible_diffuse = False
    ob.visible_shadow = False
    ob.visible_transmission = True
    ob.visible_glossy = True
    return ob


def juice_material(look="juice"):
    """Neutral juice: a glossy liquid surface (IOR 1.34) over a turbid body - random-walk subsurface scattering, the
    pulp - so it glows where it is thin and the back light comes through. The game tints it. (A clear surface over a
    scattering volume was tried: right in principle, far too noisy to render 200 frames of.)"""
    m = bpy.data.materials.new("Juice")
    m.use_nodes = True
    nt = m.node_tree
    bs = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bs.inputs["Base Color"].default_value = (.7, .7, .7, 1)
    bs.inputs["Roughness"].default_value = .03
    bs.inputs["IOR"].default_value = 1.34
    bs.inputs["Subsurface Weight"].default_value = 1.0
    bs.inputs["Subsurface Radius"].default_value = (1, 1, 1)
    bs.inputs["Subsurface Scale"].default_value = .02 if look == "juice" else .008
    bs.inputs["Specular IOR Level"].default_value = .65
    bs.inputs["Coat Weight"].default_value = .4
    bs.inputs["Coat Roughness"].default_value = .02
    try:
        bs.subsurface_method = "RANDOM_WALK"
    except TypeError:
        pass
    return m


def build(name, quick=False):
    """The simulation: an empty scene, the domain and the emitter blobs."""
    kind, seed, o, simo = SPECS[name]
    sc = bpy.context.scene
    clear()
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1
    sc.use_gravity = True
    sc.gravity = (0, 0, -9.81)
    sc.render.fps = FPS
    sc.frame_start, sc.frame_end = 1, FRAMES
    # the domain: wide enough that the liquid has faded out of the packed frames before it leaves (pack_juice.py)
    hx, hy, zlo, zhi = HX, .14, ZLO, ZHI
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, (zlo + zhi) / 2))
    dom = bpy.context.active_object
    dom.name = "Juice"
    dom.scale = (hx * 2, hy * 2, zhi - zlo)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mod = dom.modifiers.new("Fluid", "FLUID")
    mod.fluid_type = "DOMAIN"
    ds = mod.domain_settings
    ds.domain_type = "LIQUID"
    res = int(ARGS.get("res", 100 if quick else 160))
    ds.resolution_max = int(res * simo.get("res", 1.0))
    cache = os.path.join(RAW, "cache", name)
    ds.cache_directory = cache
    ds.cache_type = "ALL"
    ds.cache_frame_start, ds.cache_frame_end = 1, FRAMES
    for side in ("front", "back", "right", "left", "top", "bottom"):
        setattr(ds, "use_collision_border_" + side, False)        # (open borders: what leaves is gone)
    ds.time_scale = TSCALE
    ds.use_adaptive_timesteps = True
    ds.cfl_condition = 3.0
    ds.timesteps_min, ds.timesteps_max = 1, 10
    ds.simulation_method = "FLIP"
    ds.flip_ratio = .97
    ds.particle_number = 2
    ds.particle_randomness = .1
    ds.particle_radius = 1.0
    ds.use_fractions = True
    ds.surface_tension = simo.get("tension", .04)
    if simo.get("visc"):
        ds.use_viscosity = True
        ds.viscosity_value = simo["visc"]
    ds.use_mesh = True
    ds.mesh_generator = "IMPROVED"
    ds.mesh_scale = 2
    ds.mesh_particle_radius = simo.get("mrad", .9)
    ds.mesh_smoothen_pos, ds.mesh_smoothen_neg = 1, 1
    ds.mesh_concave_upper, ds.mesh_concave_lower = 3.5, .4
    ds.use_speed_vectors = True
    # the emitter blobs
    blobs = emit(kind, seed, o)
    o_rand = o.get("rand", .6)
    for i, (p, r, v) in enumerate(blobs):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=r, location=p)
        ob = bpy.context.active_object
        ob.name = f"Emit{i:03d}"
        fm = ob.modifiers.new("Fluid", "FLUID")
        fm.fluid_type = "FLOW"
        fs = fm.flow_settings
        fs.flow_type = "LIQUID"
        fs.flow_behavior = "GEOMETRY"
        fs.flow_source = "MESH"
        fs.use_initial_velocity = True
        fs.velocity_coord = v
        fs.velocity_random = o_rand
        fs.surface_distance = 0
        fs.subframes = 0
        ob.hide_render = True
        ob.visible_camera = False
    return dom


LOOK = ("Cam", "Key", "Back", "Fill", "Window", "Top", "Strip", "Floor")


def look(dom, quick=False):
    """Camera, light and material (rebuilt on every render, so the look can change without baking again)."""
    sc = bpy.context.scene
    for n in LOOK:
        if n in bpy.data.objects:
            bpy.data.objects.remove(bpy.data.objects[n], do_unlink=True)
    dom.data.materials.clear()
    dom.data.materials.append(juice_material())
    hx, zlo, zhi = HX, ZLO, ZHI
    # camera: orthographic, front on
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    sc.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.location = (0, -3, 0)
    cam.rotation_euler = (math.radians(90), 0, 0)
    sc.camera = cam
    W, H = hx * 2, zhi - zlo
    cam.data.ortho_scale = max(W, H)
    cam.data.shift_y = ((zlo + zhi) / 2) / max(W, H)
    sc.render.resolution_x = round(W * PX_PER_M)
    sc.render.resolution_y = round(H * PX_PER_M)
    sc.render.resolution_percentage = 50 if quick else 100
    cam.data.clip_start, cam.data.clip_end = .1, 10
    # light: a big soft key from the top left (the game's fruit are lit from there), a back light through the juice
    # (it glows in thin sheets), a cool fill, and window cards that only show up as highlights
    light("Key", "AREA", (-1.1, -1.4, 1.3), 1.0, 45, col=(1, .97, .92))
    light("Back", "AREA", (.9, 1.3, .7), .8, 70, col=(1, .98, .95)).lightgroup = "back"
    light("Fill", "AREA", (1.4, -1.2, -.3), 1.2, 12, col=(.92, .96, 1))
    card("Window", (-1.0, -1.2, 1.1), (.8, .55), 9)
    card("Top", (0, -.6, 1.6), (1.4, .3), 3)
    card("Strip", (1.2, -.9, .5), (.14, .8), 4)
    card("Floor", (0, -1.0, -1.4), (1.6, .5), .5)
    sc.world = sc.world or bpy.data.worlds.new("World")
    sc.world.use_nodes = True
    bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (.06, .055, .05, 1)
    bg.inputs[1].default_value = 1.0
    return cam


def render_setup(sc, quick=False):
    dev = use_gpu(sc)
    cy = sc.cycles
    cy.samples = 24 if quick else int(ARGS.get("spp", 64))
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = .02
    cy.max_bounces = 12
    cy.diffuse_bounces = 3
    cy.glossy_bounces = 6
    cy.transmission_bounces = 10
    cy.transparent_max_bounces = 32
    cy.volume_bounces = 0
    cy.caustics_reflective = False
    cy.caustics_refractive = False
    cy.blur_glossy = 1.0
    cy.sample_clamp_direct = 40
    cy.sample_clamp_indirect = 8
    sc.render.film_transparent = True
    sc.render.use_persistent_data = True          # (no kernel reload, no re-sync between frames)
    sc.render.use_motion_blur = True
    sc.render.motion_blur_shutter = .45                # (a fast camera: crisp liquid, a little streak on the fastest drops)
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = 0
    sc.render.image_settings.file_format = "OPEN_EXR_MULTILAYER"
    sc.render.image_settings.color_depth = "16"
    sc.render.image_settings.exr_codec = "ZIP"
    vl = sc.view_layers[0]
    vl.name = "juice"
    for p in ("use_pass_glossy_direct", "use_pass_glossy_indirect"):
        setattr(vl, p, True)
    if "back" not in vl.lightgroups:
        vl.lightgroups.add(name="back")
    # the colour is denoised (OIDN, with albedo and normals): the glossy and back-light passes stay raw, and are only
    # used as masks (pack_juice.py)
    cy.use_denoising = True
    cy.denoiser = "OPENIMAGEDENOISE"
    cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    cy.denoising_prefilter = "ACCURATE"
    try:
        cy.denoising_use_gpu = True
    except AttributeError:
        pass
    return dev


def bake(dom):
    sc = bpy.context.scene
    vl = sc.view_layers[0]
    # (a fresh cache folder instead of fluid.free_all: freeing first starts a second solver whose mesh grids are never
    # made - "name 'mesh_sm2' is not defined" - and the bake dies)
    shutil.rmtree(dom.modifiers["Fluid"].domain_settings.cache_directory, ignore_errors=True)
    with bpy.context.temp_override(scene=sc, view_layer=vl, active_object=dom, object=dom, selected_objects=[dom]):
        bpy.ops.fluid.bake_all()


def extract(exr, out_npz):
    """The EXR's passes -> comb (the denoised colour), spec (glossy), back (the back light), alpha planes (float16)."""
    import numpy as np
    import OpenImageIO as oiio
    inp = oiio.ImageInput.open(exr)
    names = []
    planes = {}
    sub = 0
    while inp.seek_subimage(sub, 0):
        spec = inp.spec()
        px = inp.read_image(0, 0, 0, spec.nchannels, "float")
        for i, ch in enumerate(spec.channelnames):
            planes[ch] = px[..., i]
            names.append(ch)
        sub += 1
    inp.close()

    def g(layer, p):
        out = 0
        for c, w in (("R", .2126), ("G", .7152), ("B", .0722)):
            k = f"{layer}.{p}.{c}"
            if k in planes:
                out = out + planes[k] * w
        return out
    spec = g("juice", "GlossDir") + g("juice", "GlossInd")
    comb = g("juice", "Combined")                       # (denoised)
    back = g("juice", "Combined_back")
    alpha = planes["juice.Combined.A"]
    out = dict(comb=np.asarray(comb, np.float16), spec=np.asarray(spec, np.float16),
               back=np.asarray(back, np.float16), alpha=np.asarray(alpha, np.float16))
    z = next((planes[k] for k in planes if k.endswith("Depth.Z")), None)
    if z is not None:                                   # (the wall renders: how far the juice's surface is)
        out["depth"] = np.asarray(z, np.float32)
    np.savez_compressed(out_npz, **out)
    return names


def run(name, quick, stages):
    t0 = time.time()
    cache = os.path.join(RAW, "cache", name)
    blend = os.path.join(cache, "sim.blend")
    if "sim" in stages:
        bpy.ops.wm.read_homefile(use_empty=True)
        dom = build(name, quick)
        bake(dom)
        bpy.ops.wm.save_as_mainfile(filepath=blend, copy=True)
        print(f"[juice] {name}: baked in {time.time() - t0:.0f} s", flush=True)
    if "render" not in stages:
        return
    bpy.ops.wm.open_mainfile(filepath=blend)           # (the bake is only read back by the file that made it)
    sc = bpy.context.scene
    dom = bpy.data.objects["Juice"]
    look(dom, quick)
    dev = render_setup(sc, quick)
    out = os.path.join(RAW, "sims", name)
    os.makedirs(out, exist_ok=True)
    for fn in os.listdir(out):                          # (an earlier render's frames)
        if fn.endswith(".npz"):
            os.remove(os.path.join(out, fn))
    t1 = time.time()
    frames = PICK if not quick else PICK[::2]
    times = []
    for i, f in enumerate(frames):
        sc.frame_set(f)
        exr = os.path.join(out, f"r{i:02d}.exr")
        sc.render.filepath = exr
        bpy.ops.render.render(write_still=True)
        names = extract(exr, os.path.join(out, f"f{i:02d}.npz"))
        if i == 0:
            print("[juice] passes:", [n for n in names if n.endswith(".R") or n.endswith(".A")], flush=True)
        os.remove(exr)
        times.append(round((f - 1) / FPS * TSCALE, 4))
    ppm = PX_PER_M * sc.render.resolution_percentage / 100
    meta = {"name": name, "kind": SPECS[name][0], "axis": SPECS[name][2].get("axis"), "frames": frames, "t": times,
            "px_per_m": ppm, "origin": [round(HX * ppm, 2), round(ZHI * ppm, 2)],
            "fruit_px": round(2 * R0 * ppm, 2), "device": dev}
    with open(os.path.join(out, "meta.json"), "w") as fh:
        json.dump(meta, fh, indent=1)
    print(f"[juice] {name}: {len(frames)} frames rendered in {time.time() - t1:.0f} s ({dev})", flush=True)


# ---------------------------------------------------------------- single drops
# What the game throws on its own around a splash (world.drops): drops of the same juice, under the same light, each a
# few metaballs (so a bead, a teardrop, a ligament with beads melt into one smooth surface). Head at +x: the game turns
# each to its flight. One row of cells, CELL m apart.
DROPS = [
    [(0, 0, .011, 1, 1, 1)],
    [(0, 0, .012, 1.2, 1, .85)],
    [(.004, 0, .010, 1, 1, 1), (-.009, 0, .006, 1, 1, 1), (-.017, 0, .0035, 1, 1, 1)],
    [(.010, 0, .008, 1, 1, 1), (0, 0, .0035, 1, 1, 1), (-.010, .001, .0065, 1, 1, 1)],
    [(0, 0, .010, 1.4, 1, .8)],
    [(.005, 0, .008, 1, 1, 1), (-.009, -.002, .005, 1, 1, 1)],
    [(.003, 0, .009, 1, 1, 1), (-.003, .001, .0085, 1, 1, .9)],
    [(.015, 0, .0065, 1, 1, 1), (.006, 0, .0032, 1, 1, 1), (-.004, 0, .0032, 1, 1, 1), (-.014, .001, .0058, 1, 1, 1)],
]
CELL = .05


def render_drops():
    bpy.ops.wm.read_homefile(use_empty=True)
    sc = bpy.context.scene
    n = len(DROPS)
    for i, balls in enumerate(DROPS):
        mb = bpy.data.metaballs.new(f"Drop{i}")
        mb.resolution = mb.render_resolution = .0008
        mb.threshold = .6
        ob = bpy.data.objects.new(f"Drop{i}", mb)
        sc.collection.objects.link(ob)
        ob.location = ((i + .5) * CELL - n * CELL / 2, 0, 0)
        for (x, z, r, sx, sy, sz) in balls:
            el = mb.elements.new()
            el.type = "ELLIPSOID" if (sx, sy, sz) != (1, 1, 1) else "BALL"
            el.co = (x, 0, z)
            el.radius = r * 2.0
            el.size_x, el.size_y, el.size_z = sx, sy, sz
        ob.data.materials.append(juice_material())
    bpy.context.view_layer.update()
    # (the metaballs as one mesh: the material, the camera and the lights then work as for the splashes)
    dom = bpy.data.objects["Drop0"]
    for ob in [o for o in sc.objects if o.name.startswith("Drop")]:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = dom
    bpy.ops.object.convert(target="MESH")
    dom = bpy.context.active_object
    dom.name = "Juice"
    cam = look(dom)
    cam.data.ortho_scale = n * CELL
    cam.data.shift_y = 0
    cam.location = (0, -3, 0)
    sc.render.resolution_x, sc.render.resolution_y = round(n * CELL * PX_PER_M), round(CELL * PX_PER_M)
    sc.render.resolution_percentage = 100
    render_setup(sc)
    sc.render.use_motion_blur = False
    out = os.path.join(RAW, "drops")
    os.makedirs(out, exist_ok=True)
    exr = os.path.join(out, "row.exr")
    sc.render.filepath = exr
    bpy.ops.render.render(write_still=True)
    extract(exr, os.path.join(out, "row.npz"))
    os.remove(exr)
    with open(os.path.join(out, "meta.json"), "w") as fh:
        json.dump({"n": n, "cell_px": round(CELL * PX_PER_M), "fruit_px": 2 * R0 * PX_PER_M}, fh)
    print(f"[juice] drops: {n} rendered", flush=True)


def main():
    quick = ARGS.get("quick") == "1"
    stages = ARGS.get("stage", "sim,render").split(",")
    names = ARGS["only"].split(",") if ARGS.get("only") else list(SPECS) + ["drops"]
    for n in names:
        if n == "drops":
            render_drops()
        else:
            run(n, quick, stages)


if __name__ == "__main__":
    main()
