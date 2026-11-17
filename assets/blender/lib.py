"""Shared helpers for RealSim's headless Blender asset scripts (Blender 5.x).

Every part is modelled procedurally in metres, given restrained PBR materials that survive glTF export
(Principled BSDF values only, no procedural textures), bevelled for crisp highlights, and exported as its
own .glb. Sizes that depend on physics (rod lengths, lens radii) are modelled at unit size and scaled at
runtime from the engine's numbers.
"""

import math
import os

import bpy
import bmesh

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "build", "raw"))  # optimised copies go to frontend/public/models


MATS = {}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    MATS.clear()  # a factory reset deletes the materials too


def mat(name, color, metallic=0.0, roughness=0.5, clearcoat=0.0, emission=None, emission_strength=0.0, transmission=0.0, ior=1.45, coat_roughness=0.1, anisotropic=0.0):
    """A Principled BSDF material made only of exportable values."""
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*srgb(color), 1.0)
    p.inputs["Metallic"].default_value = metallic
    p.inputs["Roughness"].default_value = roughness
    p.inputs["Coat Weight"].default_value = clearcoat
    p.inputs["Coat Roughness"].default_value = coat_roughness
    p.inputs["Transmission Weight"].default_value = transmission
    p.inputs["IOR"].default_value = ior
    if anisotropic:
        p.inputs["Anisotropic"].default_value = anisotropic
    if emission:
        p.inputs["Emission Color"].default_value = (*srgb(emission), 1.0)
        p.inputs["Emission Strength"].default_value = emission_strength
    MATS[name] = m
    return m


def srgb(hexstr):
    h = hexstr.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# a small shared palette (kept in step with frontend/src/three/config/materials.ts)
def aluminium():
    # no anisotropy: exported without tangents it shades flat faces as NaN, which blacks out bloom
    return mat("anodized_aluminium", "#aab3bf", metallic=0.85, roughness=0.32)


def dark_aluminium():
    return mat("dark_anodized", "#2b313a", metallic=0.7, roughness=0.38)


def steel():
    return mat("polished_steel", "#d4d9df", metallic=1.0, roughness=0.14)


def cast_iron():
    return mat("powder_coat", "#1c2026", metallic=0.2, roughness=0.62, clearcoat=0.25)


def knob():
    return mat("black_knob", "#121418", metallic=0.0, roughness=0.42, clearcoat=0.5)


def brass():
    return mat("brass", "#c9a24a", metallic=1.0, roughness=0.28)


def active(obj):
    bpy.context.view_layer.objects.active = obj
    for o in bpy.context.selected_objects:
        o.select_set(False)
    obj.select_set(True)
    return obj


def finish(obj, bevel=0.0, segments=3, smooth_angle=35, material=None):
    """Bevel, weighted normals and smooth-by-angle: crisp machined edges that catch the light."""
    active(obj)
    if material is not None:
        obj.data.materials.clear()
        obj.data.materials.append(material)
    if bevel > 0:
        m = obj.modifiers.new("Bevel", "BEVEL")
        m.width = bevel
        m.segments = segments
        m.limit_method = "ANGLE"
        m.angle_limit = math.radians(40)
        m.harden_normals = True
    bpy.ops.object.shade_smooth()
    wn = obj.modifiers.new("WeightedNormal", "WEIGHTED_NORMAL")
    wn.keep_sharp = True
    return obj


def box(name, size, loc=(0, 0, 0), bevel=0.0, material=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    return finish(o, bevel=bevel, material=material)


def cylinder(name, r, depth, loc=(0, 0, 0), rot=(0, 0, 0), verts=48, bevel=0.0, material=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    return finish(o, bevel=bevel, material=material)


def torus(name, major, minor, loc=(0, 0, 0), rot=(0, 0, 0), material=None, major_seg=96, minor_seg=24):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=major_seg, minor_segments=minor_seg, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    return finish(o, material=material)


def sphere(name, r, loc=(0, 0, 0), material=None, seg=48):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=seg, ring_count=seg // 2)
    o = bpy.context.active_object
    o.name = name
    return finish(o, material=material)


def knurled_knob(name, r, depth, loc, rot, material=None, ridges=24):
    """A thumb screw head: a cylinder with ridges round its rim."""
    o = cylinder(name, r, depth, loc=loc, rot=rot, verts=ridges * 2, material=material or knob())
    me = o.data
    bm = bmesh.new()
    bm.from_mesh(me)
    for i, v in enumerate([v for v in bm.verts]):
        d = math.hypot(v.co.x, v.co.y)
        if d > r * 0.9:
            k = 1.0 if (int(round(math.degrees(math.atan2(v.co.y, v.co.x)) / (360 / (ridges * 2)))) % 2) else 0.9
            v.co.x *= k
            v.co.y *= k
    bm.to_mesh(me)
    bm.free()
    return o


def boolean(target, cutter, op="DIFFERENCE"):
    active(target)
    m = target.modifiers.new("Bool", "BOOLEAN")
    m.operation = op
    m.object = cutter
    m.solver = "EXACT"
    bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.data.objects.remove(cutter, do_unlink=True)
    # booleans can leave zero-area faces whose normals are NaN (which blacks out a bloom pass): clean up
    bm = bmesh.new()
    bm.from_mesh(target.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6)
    bm.to_mesh(target.data)
    bm.free()
    return target


def join(objs, name):
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    return o


def export(name):
    """Export everything in the scene as frontend/public/models/raw/<name>.glb (Y up, modifiers applied)."""
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f"{name}.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True, export_yup=True, export_materials="EXPORT", export_extras=False, export_cameras=False, export_lights=False)
    print("exported", path, os.path.getsize(path), "bytes")
    return path
