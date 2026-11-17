"""Builds RealSim's lab hardware as separate .glb files (run headless):

    blender -b -P assets/blender/build_parts.py

Parts and their origins (Blender Z up; glTF export turns Z into Y):
  bench_rail      1 m long along X, top face at z = 0, centred
  bench_carriage  sits on the rail: origin on the rail's top face
  lens_mount      a ring for a lens of radius 1 (axis along X), clamp on top, stem socket below
  stand_base      cast-iron retort-stand base; origin where the rod enters it, on the floor
  stand_rod       steel rod, 1 m tall from z = 0
  boss_clamp      boss head with an arm along +X ending in a pivot; origin at the rod's axis
  string_clamp    a jaw clamp; origin where the string is held
  satellite       a 1 m bus with gold foil, solar wings and a dish; centred
  battery         a cell 1 m long along X (+ at +X), radius 0.17; centred
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bmesh  # noqa: E402
import bpy  # noqa: E402
import lib  # noqa: E402
from lib import aluminium, box, brass, cast_iron, cylinder, dark_aluminium, export, knob, knurled_knob, mat, reset, sphere, steel, torus  # noqa: E402


def bench_rail():
    reset()
    L, W, H = 1.0, 0.07, 0.045
    rail = box("rail", (L, W, H), loc=(0, 0, -H / 2), bevel=0.003, material=aluminium())
    # two T-slots along the top and one along each side
    for y in (-0.016, 0.016):
        cut = box("slot", (L * 1.1, 0.008, 0.02), loc=(0, y, -0.006))
        lib.boolean(rail, cut)
    for s in (-1, 1):
        cut = box("side", (L * 1.1, 0.012, 0.01), loc=(0, s * W / 2, -H / 2))
        lib.boolean(rail, cut)
    for s in (-1, 1):
        box(f"cap{s}", (0.012, W * 1.04, H * 1.04), loc=(s * (L / 2 + 0.006), 0, -H / 2), bevel=0.003, material=knob())
    export("bench_rail")


def bench_carriage():
    reset()
    top = box("saddle", (0.07, 0.1, 0.022), loc=(0, 0, 0.011), bevel=0.004, material=dark_aluminium())
    for s in (-1, 1):
        box(f"skirt{s}", (0.07, 0.012, 0.03), loc=(0, s * 0.044, -0.012), bevel=0.003, material=dark_aluminium())
    knurled_knob("lock", 0.014, 0.012, loc=(0, 0.058, 0.0), rot=(math.pi / 2, 0, 0))
    cylinder("screw", 0.004, 0.012, loc=(0, 0.049, 0.0), rot=(math.pi / 2, 0, 0), material=steel())
    cylinder("socket", 0.013, 0.022, loc=(0, 0, 0.033), bevel=0.002, material=dark_aluminium())
    knurled_knob("post_lock", 0.008, 0.008, loc=(0.017, 0, 0.034), rot=(0, math.pi / 2, 0))
    export("bench_carriage")
    del top


def lens_mount():
    reset()
    R = 1.0
    torus("ring", R * 1.06, 0.055, rot=(0, math.pi / 2, 0), material=dark_aluminium())
    torus("lip", R * 1.0, 0.018, rot=(0, math.pi / 2, 0), material=steel(), minor_seg=12)
    box("clamp", (0.12, 0.16, 0.12), loc=(0, 0, R * 1.12), bevel=0.012, material=dark_aluminium())
    cylinder("screw", 0.018, 0.12, loc=(0, 0, R * 1.24), material=steel())
    knurled_knob("thumb", 0.06, 0.05, loc=(0, 0, R * 1.31), rot=(0, 0, 0))
    box("stem_block", (0.1, 0.14, 0.12), loc=(0, 0, -R * 1.13), bevel=0.012, material=dark_aluminium())
    export("lens_mount")


def stand_base():
    reset()
    base = box("plate", (0.34, 0.2, 0.024), loc=(0.11, 0, 0.012), bevel=0.006, material=cast_iron())
    # a raised rib and the rod boss
    box("rib", (0.26, 0.03, 0.01), loc=(0.13, 0, 0.029), bevel=0.003, material=cast_iron())
    cylinder("boss", 0.022, 0.03, loc=(0, 0, 0.039), bevel=0.003, material=cast_iron())
    for x, y in ((-0.04, -0.08), (-0.04, 0.08), (0.26, -0.08), (0.26, 0.08)):
        cylinder("foot", 0.012, 0.006, loc=(x, y, -0.002), material=knob())
    knurled_knob("rod_lock", 0.011, 0.01, loc=(0.0, 0.03, 0.04), rot=(math.pi / 2, 0, 0))
    export("stand_base")
    del base


def stand_rod():
    reset()
    cylinder("rod", 0.0065, 1.0, loc=(0, 0, 0.5), verts=32, material=steel())
    sphere("cap", 0.0068, loc=(0, 0, 1.0), material=steel(), seg=24)
    export("stand_rod")


def boss_clamp():
    reset()
    box("boss", (0.04, 0.035, 0.05), loc=(0, 0, 0), bevel=0.004, material=dark_aluminium())
    knurled_knob("k1", 0.012, 0.012, loc=(0, -0.026, 0.01), rot=(math.pi / 2, 0, 0))
    knurled_knob("k2", 0.012, 0.012, loc=(0.0, 0.026, -0.012), rot=(math.pi / 2, 0, 0))
    cylinder("arm", 0.0055, 0.2, loc=(0.12, 0, 0.012), rot=(0, math.pi / 2, 0), verts=32, material=steel())
    # the pivot: a small bearing housing at the arm's end
    cylinder("bearing", 0.012, 0.022, loc=(0.22, 0, 0.012), rot=(math.pi / 2, 0, 0), bevel=0.002, material=brass())
    cylinder("axle", 0.003, 0.034, loc=(0.22, 0, 0.012), rot=(math.pi / 2, 0, 0), material=steel())
    export("boss_clamp")


def string_clamp():
    reset()
    box("body", (0.05, 0.06, 0.07), loc=(-0.025, 0, 0), bevel=0.005, material=dark_aluminium())
    box("jaw", (0.012, 0.05, 0.03), loc=(0.006, 0, 0.012), bevel=0.003, material=steel())
    box("jaw2", (0.012, 0.05, 0.03), loc=(0.006, 0, -0.012), bevel=0.003, material=steel())
    knurled_knob("screw", 0.016, 0.014, loc=(-0.025, 0, 0.045), rot=(0, 0, 0))
    cylinder("thread", 0.005, 0.03, loc=(-0.025, 0, 0.03), material=steel())
    export("string_clamp")


def crinkle(obj, amount, seed=3, cuts=6):
    """Gold-foil wrinkles: subdivide and jitter the surface (geometry, so it survives export)."""
    random.seed(seed)
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * (random.random() - 0.5) * amount
    bm.to_mesh(me)
    bm.free()


def satellite():
    reset()
    gold = mat("gold_foil", "#d8a33c", metallic=1.0, roughness=0.3)
    silver = mat("silver_foil", "#cfd5dc", metallic=1.0, roughness=0.22)
    cell = mat("solar_cell", "#16255a", metallic=0.6, roughness=0.18, clearcoat=1.0, coat_roughness=0.03)
    frame = mat("panel_frame", "#b9c1cb", metallic=0.9, roughness=0.3)
    white = mat("white_paint", "#eef0f2", metallic=0.0, roughness=0.5)
    bus = box("bus", (1.0, 1.0, 1.2), loc=(0, 0, 0), bevel=0.02, material=gold)
    crinkle(bus, 0.018)
    box("top_deck", (1.04, 1.04, 0.06), loc=(0, 0, 0.63), bevel=0.01, material=silver)
    box("bottom_deck", (1.04, 1.04, 0.06), loc=(0, 0, -0.63), bevel=0.01, material=silver)
    for s in (-1, 1):
        cylinder(f"yoke{s}", 0.04, 0.5, loc=(s * 0.75, 0, 0), rot=(0, math.pi / 2, 0), material=frame)
        # a wing: 3 x 2 panels, each a grid of cells inside a frame
        for i in range(3):
            cx = s * (1.2 + i * 0.86)
            box(f"pframe{s}{i}", (0.82, 1.5, 0.03), loc=(cx, 0, 0), bevel=0.006, material=frame)
            for gx in range(4):
                for gy in range(6):
                    box(f"cell{s}{i}{gx}{gy}", (0.18, 0.225, 0.034), loc=(cx - 0.3 + gx * 0.2, -0.625 + gy * 0.25, 0), material=cell)
    # dish antenna on a mast
    cylinder("mast", 0.03, 0.4, loc=(0, 0, 0.86), material=frame)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.42, location=(0, 0, 1.36), segments=48, ring_count=24)
    dish = bpy.context.active_object
    dish.name = "dish"
    bm = bmesh.new()
    bm.from_mesh(dish.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > -0.25], context="VERTS")
    bm.to_mesh(dish.data)
    bm.free()
    m = dish.modifiers.new("Solidify", "SOLIDIFY")
    m.thickness = 0.015
    lib.finish(dish, material=white)
    cylinder("feed", 0.012, 0.32, loc=(0, 0, 1.08), material=frame)
    for x, y in ((0.35, 0.35), (-0.35, 0.35), (0.35, -0.35), (-0.35, -0.35)):
        cylinder("thruster", 0.04, 0.08, loc=(x, y, -0.7), material=steel())
    export("satellite")


def battery():
    reset()
    blue = mat("cell_wrap", "#1d3fb0", metallic=0.3, roughness=0.32, clearcoat=0.8, coat_roughness=0.08)
    copper = mat("cell_band", "#d98b2b", metallic=0.9, roughness=0.3)
    cylinder("wrap", 0.17, 0.78, loc=(-0.06, 0, 0), rot=(0, math.pi / 2, 0), verts=64, bevel=0.01, material=blue)
    cylinder("band", 0.171, 0.16, loc=(0.4, 0, 0), rot=(0, math.pi / 2, 0), verts=64, bevel=0.01, material=copper)
    cylinder("neg_cap", 0.165, 0.03, loc=(-0.47, 0, 0), rot=(0, math.pi / 2, 0), verts=64, bevel=0.01, material=steel())
    cylinder("pos_cap", 0.165, 0.03, loc=(0.49, 0, 0), rot=(0, math.pi / 2, 0), verts=64, bevel=0.01, material=steel())
    cylinder("nub", 0.06, 0.05, loc=(0.525, 0, 0), rot=(0, math.pi / 2, 0), verts=48, bevel=0.012, material=steel())
    export("battery")


def pulley():
    """A grooved pulley wheel (radius 1 at the groove, axis along Z) in a fork bracket hanging from a hook."""
    reset()
    wheel = mat("pulley_wheel", "#c9ced6", metallic=0.9, roughness=0.25)
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.12, depth=0.34, rotation=(0, 0, 0))
    w = bpy.context.active_object
    w.name = "wheel"
    groove = torus("groove_cut", 1.12, 0.12, material=None, major_seg=96, minor_seg=16)
    lib.boolean(w, groove)
    lib.finish(w, bevel=0.02, material=wheel)
    cylinder("hub", 0.32, 0.42, material=dark_aluminium())
    cylinder("axle", 0.09, 0.62, material=steel())
    for z in (-0.25, 0.25):
        box(f"fork{z}", (0.34, 1.6, 0.06), loc=(0, 0.55, z), bevel=0.02, material=dark_aluminium())
    box("fork_top", (0.34, 0.12, 0.56), loc=(0, 1.38, 0), bevel=0.02, material=dark_aluminium())
    cylinder("stem", 0.07, 0.5, loc=(0, 1.66, 0), rot=(math.pi / 2, 0, 0), material=steel())
    torus("hook", 0.16, 0.04, loc=(0, 2.05, 0), rot=(0, 0, 0), material=steel())
    # glTF is Y-up: model with Y as "up" here, so rotate the whole part so +Y (Blender) becomes up (+Z)
    for o in bpy.context.scene.objects:
        o.select_set(True)
    bpy.ops.transform.rotate(value=math.pi / 2, orient_axis="X")
    bpy.ops.object.transform_apply(rotation=True)
    export("pulley")


def mass_hanger():
    """A hanger with a stack of brass slotted masses: hook at the top (z = 0.18), stack centred on z = 0."""
    reset()
    br = brass()
    cylinder("rod", 0.012, 0.32, loc=(0, 0, 0.02), material=steel())
    torus("hook", 0.03, 0.007, loc=(0, 0, 0.2), rot=(math.pi / 2, 0, 0), material=steel())
    cylinder("base", 0.07, 0.014, loc=(0, 0, -0.12), bevel=0.003, material=br)
    for i in range(5):
        d = cylinder(f"slot{i}", 0.068, 0.034, loc=(0, 0, -0.095 + i * 0.037), bevel=0.004, material=br, verts=64)
        cut = box("slit", (0.08, 0.016, 0.06), loc=(0.05, 0, -0.095 + i * 0.037))
        lib.boolean(d, cut)
    export("mass_hanger")


def launcher():
    """A spring projectile launcher: barrel along +X (muzzle at x = 0.3), on a clamp base; origin at the bore axis."""
    reset()
    body = mat("launcher_body", "#2a4fd0", metallic=0.4, roughness=0.35, clearcoat=0.6)
    cylinder("barrel", 0.035, 0.36, loc=(0.12, 0, 0), rot=(0, math.pi / 2, 0), material=body, verts=48)
    cylinder("muzzle", 0.042, 0.03, loc=(0.3, 0, 0), rot=(0, math.pi / 2, 0), bevel=0.004, material=steel())
    cylinder("rear", 0.05, 0.06, loc=(-0.08, 0, 0), rot=(0, math.pi / 2, 0), bevel=0.006, material=dark_aluminium())
    box("mount", (0.16, 0.06, 0.08), loc=(0.06, 0, -0.07), bevel=0.008, material=dark_aluminium())
    box("base", (0.32, 0.18, 0.025), loc=(0.06, 0, -0.12), bevel=0.006, material=cast_iron())
    knurled_knob("angle_lock", 0.02, 0.016, loc=(0.06, 0.045, -0.07), rot=(math.pi / 2, 0, 0))
    export("launcher")


def launch_pad():
    """A launch pad disc with an angle scale (origin at the top centre)."""
    reset()
    cylinder("pad", 0.5, 0.06, loc=(0, 0, -0.03), bevel=0.01, material=dark_aluminium(), verts=64)
    torus("rim", 0.5, 0.02, material=steel())
    for k in range(10):
        a = math.radians(k * 10)
        box(f"tick{k}", (0.06, 0.012, 0.012), loc=(0.42 * math.cos(a), 0.0, 0.0 + 0.42 * math.sin(a) * 0 + 0.006), material=steel())
    export("launch_pad")


PARTS = [bench_rail, bench_carriage, lens_mount, stand_base, stand_rod, boss_clamp, string_clamp, satellite, battery, pulley, mass_hanger, launcher, launch_pad]

if __name__ == "__main__":
    only = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    for part in PARTS:
        if not only or part.__name__ in only:
            part()
    print("done")
