"""Juice Dojo: the juice a cut leaves on the back wall - real liquid thrown at a wall (Mantaflow FLIP), and drips.

    blender -b --python tools/blender/juice_wall.py -- [only=splat_round,drip1] [res=200] [spp=128] [stage=sim,render]

splat_*  a fruit's worth of juice hits a vertical wall (the domain's back border is the wall) at 2-3 m/s: it flattens
         into a film, throws fingers and beads at its rim, a few satellite drops land beyond it. The frame where it has
         spread is rendered from the front: only what lies on the wall (the camera's clip starts 20 mm in front of it -
         whatever bounces back is not residue), flattened onto the wall (a geometry-nodes squash after the fluid), with the wall itself seen only in the juice's reflections.
drip*    a run of juice down the wall: a tapering strand with a bead at its head (a curve, not a sim - FLIP liquid has
         no adhesion, it would slide off as a blob), same material and light.
Each is rendered twice, the window light from the left and from the right: the game moves the wet highlight between
the two as the camera moves (fxkit.js drawWet). Writes art/raw/juice/wall/<name>/{a,b}.npz (+ meta.json);
tools/blender/pack_juice.py wall packs them into the stain tiles.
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

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import juice_splash as JS  # noqa: E402

RAW = os.path.join(JS.RAW, "wall")
WALL_Y = .02
PX = 1280                      # px per m: the fruit's 10 cm = 128 px, as the splashes
FPS, TSCALE = 100, .5

# name -> (kind, seed, options)
SPLATS = {
    "splat_round": ("round", 5, {}),
    "splat_burst": ("round", 9, {"n": 26, "v": 3.0, "side": .9}),
    "splat_dir": ("dir", 13, {}),
    "splat_dir2": ("dir", 17, {"v": 2.6, "side": 1.6}),
    "splat_heavy": ("heavy", 21, {}),
    "splat_spray": ("spray", 25, {}),
}
DRIPS = {"drip1": (31, .11), "drip2": (37, .16), "drip3": (41, .07), "drip4": (43, .19), "drip5": (47, .13)}


def args():
    return JS.ARGS


def emit(kind, seed, o):
    rng = random.Random(seed)
    out = []
    y0 = -.045
    if kind == "round":                     # a burst of juice square on: a round splat with fingers all round
        for i in range(o.get("n", 18)):
            p = JS.in_ball(rng, .028)
            lat = Vector((p.x, 0, p.z)).normalized() * rng.uniform(.2, o.get("side", .6)) if p.length > 1e-3 else Vector()
            out.append((Vector((p.x, y0 + p.y, p.z)), rng.uniform(.008, .014), Vector((0, rng.uniform(.8, 1.2) * o.get("v", 2.4), 0)) + lat))
    elif kind == "dir":                     # thrown along the stroke: an elongated splat, its tail and drops one way
        for i in range(o.get("n", 22)):
            u = rng.uniform(-1, 1)
            p = Vector((u * .035, y0 + rng.uniform(-.01, .01), rng.gauss(0, .008)))
            lat = Vector((o.get("side", 1.1) * (.4 + .6 * (u + 1) / 2), 0, rng.gauss(0, .12)))
            out.append((p, rng.uniform(.007, .012), Vector((0, rng.uniform(.85, 1.15) * o.get("v", 2.2), 0)) + lat))
    elif kind == "heavy":                   # a thick gob: a deep round pool with a short rim
        for i in range(o.get("n", 6)):
            p = JS.in_ball(rng, .02)
            out.append((Vector((p.x, y0 + p.y, p.z)), rng.uniform(.016, .022), Vector((rng.gauss(0, .15), rng.uniform(1.4, 1.8), rng.gauss(0, .15)))))
    elif kind == "spray":                   # a fine spatter: many small drops landing over a patch
        for i in range(o.get("n", 60)):
            p = JS.in_ball(rng, .05)
            out.append((Vector((p.x, y0 + p.y * .3, p.z)), rng.uniform(.004, .007),
                        Vector((rng.gauss(0, .5), rng.uniform(2.0, 3.2), rng.gauss(.1, .5)))))
        for i in range(4):
            out.append((Vector((rng.gauss(0, .01), y0, rng.gauss(0, .01))), rng.uniform(.009, .012), Vector((0, 2.2, 0))))
    return out


def sim(name, res):
    kind, seed, o = SPLATS[name]
    bpy.ops.wm.read_homefile(use_empty=True)
    sc = bpy.context.scene
    sc.use_gravity = True
    sc.gravity = (0, 0, -9.81)
    sc.render.fps = FPS
    sc.frame_start, sc.frame_end = 1, 24
    x0, x1, y0, y1, z0, z1 = -.24, .24, -.08, WALL_Y, -.30, .18
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    dom = bpy.context.active_object
    dom.name = "Juice"
    dom.scale = (x1 - x0, y1 - y0, z1 - z0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    ds = dom.modifiers.new("Fluid", "FLUID")
    ds.fluid_type = "DOMAIN"
    d = ds.domain_settings
    d.domain_type = "LIQUID"
    d.resolution_max = res
    d.cache_directory = os.path.join(RAW, "cache", name)
    d.cache_type = "ALL"
    d.cache_frame_start, d.cache_frame_end = 1, 24
    for side in ("front", "right", "left", "top", "bottom"):
        setattr(d, "use_collision_border_" + side, False)
    d.use_collision_border_back = True      # the wall (+Y, behind the splash)
    d.time_scale = TSCALE
    d.use_adaptive_timesteps = True
    d.cfl_condition = 3.0
    d.timesteps_max = 10
    d.flip_ratio = .9
    d.particle_number = 2
    d.use_fractions = True
    d.surface_tension = .07                 # (Mantaflow's viscosity solver is ~20x slower: tension holds it together)
    d.use_mesh = True
    d.mesh_scale = 2
    d.mesh_particle_radius = 1.0
    d.mesh_smoothen_pos, d.mesh_smoothen_neg = 3, 1
    d.use_speed_vectors = False
    for i, (p, r, v) in enumerate(emit(kind, seed, o)):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=r, location=p)
        ob = bpy.context.active_object
        ob.name = f"Emit{i:03d}"
        fm = ob.modifiers.new("Fluid", "FLUID")
        fm.fluid_type = "FLOW"
        fs = fm.flow_settings
        fs.flow_type = "LIQUID"
        fs.flow_behavior = "GEOMETRY"
        fs.use_initial_velocity = True
        fs.velocity_coord = v
        fs.velocity_random = .2
        ob.hide_render = True
    shutil.rmtree(d.cache_directory, ignore_errors=True)
    with bpy.context.temp_override(scene=sc, active_object=dom, object=dom, selected_objects=[dom]):
        bpy.ops.fluid.bake_all()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(d.cache_directory, "sim.blend"), copy=True)


def flatten(ob, k=.3):
    """Squash what lies on the wall onto it (a geometry-nodes modifier after the fluid)."""
    ng = bpy.data.node_groups.new("Flatten", "GeometryNodeTree")
    ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    gi = ng.nodes.new("NodeGroupInput")
    go = ng.nodes.new("NodeGroupOutput")
    pos = ng.nodes.new("GeometryNodeInputPosition")
    sep = ng.nodes.new("ShaderNodeSeparateXYZ")
    ng.links.new(pos.outputs[0], sep.inputs[0])
    sub = ng.nodes.new("ShaderNodeMath")
    sub.operation = "SUBTRACT"
    sub.inputs[1].default_value = WALL_Y - ob.matrix_world.translation.y   # (the wall in the object's own space)
    ng.links.new(sep.outputs["Y"], sub.inputs[0])
    mul = ng.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = k - 1
    ng.links.new(sub.outputs[0], mul.inputs[0])
    off = ng.nodes.new("ShaderNodeCombineXYZ")
    ng.links.new(mul.outputs[0], off.inputs["Y"])
    sp = ng.nodes.new("GeometryNodeSetPosition")
    ng.links.new(gi.outputs[0], sp.inputs["Geometry"])
    ng.links.new(off.outputs[0], sp.inputs["Offset"])
    ng.links.new(sp.outputs[0], go.inputs[0])
    m = ob.modifiers.new("Flatten", "NODES")
    m.node_group = ng


def drip_mesh(seed, length):
    """A run down the wall: a strand that leaves the splat wide, thins and wavers as it creeps, leaves a bead or two
    behind on the way, and swells into the drop at its head."""
    rng = random.Random(seed)
    cu = bpy.data.curves.new("Drip", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = .0026 * rng.uniform(.8, 1.2)
    cu.bevel_resolution = 6
    cu.use_fill_caps = True
    sp = cu.splines.new("BEZIER")
    n = 15
    sp.bezier_points.add(n - 1)
    swell = [rng.uniform(.25, .8) for _ in range(rng.randint(0, 2))]   # beads left on the way
    x, dx = 0, 0
    for i, bp in enumerate(sp.bezier_points):
        u = i / (n - 1)
        dx = dx * .6 + rng.gauss(0, .0007)                # (it wanders a little, not a ruled line)
        x += dx
        bp.co = (x, WALL_Y - .0015, -u * length)
        bp.handle_left_type = bp.handle_right_type = "AUTO"
        r = 1.5 * (1 - u) ** 2.2 + .32 + .08 * math.sin(u * 13 + seed)
        for c in swell:
            r += .45 * math.exp(-((u - c) / .035) ** 2)
        r += 1.1 * max(0.0, (u - .8) / .2) ** 2          # (the strand swells into the drop at its head)
        bp.radius = r
    ob = bpy.data.objects.new("Drip", cu)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.convert(target="MESH")
    ob = bpy.context.active_object
    rb = .0042 * rng.uniform(.85, 1.2)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=rb, location=(x, WALL_Y - .0015, -length - rb * .35), segments=24, ring_count=12)
    bead = bpy.context.active_object
    bead.scale = (1, .7, 1.3)                         # (flattened on the wall, hanging)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bead.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.join()
    bpy.ops.object.shade_smooth()
    ob.name = "Juice"
    return ob, length + rb * 1.8


def stage(name, ob, frame_box, glint_side):
    """Camera, light, material for one wall render; the window light on the left or the right."""
    sc = bpy.context.scene
    for n in JS.LOOK + ("Wall",):
        if n in bpy.data.objects:
            bpy.data.objects.remove(bpy.data.objects[n], do_unlink=True)
    ob.data.materials.clear()
    ob.data.materials.append(JS.juice_material())
    x0, x1, z0, z1 = frame_box
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    sc.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.location = ((x0 + x1) / 2, -3, (z0 + z1) / 2)
    cam.rotation_euler = (math.radians(90), 0, 0)
    cam.data.ortho_scale = max(x1 - x0, z1 - z0)
    cam.data.clip_start = 3 + WALL_Y - .02            # (only what lies on the wall - squashed onto it: flatten)
    cam.data.clip_end = 4
    sc.camera = cam
    sc.render.resolution_x = round((x1 - x0) * PX)
    sc.render.resolution_y = round((z1 - z0) * PX)
    sc.render.resolution_percentage = 100
    s = -1 if glint_side == "a" else 1
    JS.light("Key", "AREA", (1.1 * s, -1.4, 1.3), 1.0, 45, col=(1, .97, .92))
    JS.light("Fill", "AREA", (-1.4 * s, -1.2, -.3), 1.2, 12, col=(.92, .96, 1))
    JS.card("Window", (1.0 * s, -1.2, 1.1), (.55, .38), 6)
    JS.card("Strip", (-1.2 * s, -.9, .5), (.12, .7), 2)
    # the room's window straight behind the camera, off to one side: the flat film mirrors it - the watery
    # reflection, with its edge running across the splat (the two renders mirror it: it slides as the camera moves)
    JS.card("Top", (-.38 * s, -1.6, .32), (.9, .6), 3, aim=(-.38 * s, 0, .32))
    # the wall, seen only in the juice's reflections
    bpy.ops.mesh.primitive_plane_add(size=2, location=(0, WALL_Y + .0005, 0), rotation=(math.radians(90), 0, 0))
    wall = bpy.context.active_object
    wall.name = "Wall"
    wm = bpy.data.materials.new("Wall")
    wm.use_nodes = True
    bs = next(n for n in wm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bs.inputs["Base Color"].default_value = (.08, .02, .015, 1)
    bs.inputs["Roughness"].default_value = .35
    wall.data.materials.append(wm)
    wall.visible_camera = False
    wall.visible_transmission = False
    wall.visible_diffuse = True
    wall.visible_glossy = True
    wall.visible_shadow = False
    sc.world = sc.world or bpy.data.worlds.new("World")
    sc.world.use_nodes = True
    bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (.06, .055, .05, 1)
    JS.render_setup(sc)
    sc.render.use_motion_blur = False
    sc.view_layers[0].use_pass_z = True                 # (depth: the wall minus it is how thick the juice stands)


def shoot(out, tag):
    sc = bpy.context.scene
    exr = os.path.join(out, f"r{tag}.exr")
    sc.render.filepath = exr
    bpy.ops.render.render(write_still=True)
    JS.extract(exr, os.path.join(out, f"{tag}.npz"))
    os.remove(exr)


def render_splat(name, frame=12):
    blend = os.path.join(RAW, "cache", name, "sim.blend")
    bpy.ops.wm.open_mainfile(filepath=blend)
    sc = bpy.context.scene
    ob = bpy.data.objects["Juice"]
    flatten(ob)
    sc.frame_set(frame)
    out = os.path.join(RAW, name)
    os.makedirs(out, exist_ok=True)
    box = (-.24, .24, -.30, .18)
    for side in ("a", "b"):
        stage(name, ob, box, side)
        sc.frame_set(frame)
        shoot(out, side)
    with open(os.path.join(out, "meta.json"), "w") as fh:
        json.dump({"name": name, "kind": SPLATS[name][0], "px_per_m": PX, "origin": [.24 * PX, .18 * PX], "fruit_px": .1 * PX,
                   "frame": frame, "wall_depth": 3 + WALL_Y}, fh)


def render_drip(name):
    seed, length = DRIPS[name]
    bpy.ops.wm.read_homefile(use_empty=True)
    ob, L = drip_mesh(seed, length)
    out = os.path.join(RAW, name)
    os.makedirs(out, exist_ok=True)
    box = (-.025, .025, -L - .002, .004)
    for side in ("a", "b"):
        stage(name, ob, box, side)
        shoot(out, side)
    with open(os.path.join(out, "meta.json"), "w") as fh:
        json.dump({"name": name, "kind": "drip", "px_per_m": PX, "length": L, "wall_depth": 3 + WALL_Y}, fh)


def main():
    a = JS.ARGS
    names = a["only"].split(",") if a.get("only") else list(SPLATS) + list(DRIPS)
    stages = a.get("stage", "sim,render").split(",")
    res = int(a.get("res", 160))
    for n in names:
        t0 = time.time()
        if n in SPLATS:
            if "sim" in stages:
                sim(n, res)
            if "render" in stages:
                render_splat(n, int(a.get("frame", 12)))
        elif "render" in stages:
            render_drip(n)
        print(f"[wall] {n}: {time.time() - t0:.0f} s", flush=True)


if __name__ == "__main__":
    main()
