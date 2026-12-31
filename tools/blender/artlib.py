import bpy
import bmesh
import os
import math
import random
from math import pi, sin, cos, sqrt, exp, atan2
from pathlib import Path
from mathutils import Vector, Euler

ROOT = Path(__file__).resolve().parents[2]
# Candidate output is intentionally separate from runtime artwork until review.
OUT = str(ROOT / 'docs' / 'artwork' / 'refinement' / 'candidates')
RUNTIME_OUT = str(ROOT / 'public' / 'assets' / 'images')
REVIEW = str(ROOT / 'docs' / 'artwork' / 'refinement')
FONT_BOLD = '/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf'

PALETTE = {
    'red': '#E83C4B',
    'orange': '#F58A25',
    'yellow': '#F5D329',
    'green': '#59C842',
    'blue': '#3295ED',
    'purple': '#A34DD6',
}
COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple']
CREAM = '#FFF4D9'
GOLD = '#E6B43C'
DARK_CHOC = '#4A2518'

ASSET_PREFIX = 'ASSET_'
PERSISTENT_NAMES = ('CAM_Main', 'LIGHT_Key', 'LIGHT_Fill', 'LIGHT_Rim', 'LIGHT_Under')

def srgb_to_linear(v):
    if v <= 0.04045:
        return v / 12.92
    return ((v + 0.055) / 1.055) ** 2.4

def hex_rgba(hex_color, alpha=1.0):
    h = hex_color.lstrip('#')
    r, g, b = (int(h[i:i+2], 16) / 255.0 for i in (0, 2, 4))
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), alpha)

def link_mat(obj, mat):
    if obj.data is not None:
        obj.data.materials.append(mat)

def set_active(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

def apply_scale(obj):
    set_active(obj)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

def shade_smooth(obj):
    if obj.type == 'MESH':
        for p in obj.data.polygons:
            p.use_smooth = True
    return

def add_weighted_normal(obj):
    try:
        mod = obj.modifiers.new('WeightedNormal', 'WEIGHTED_NORMAL')
        mod.keep_sharp = True
        mod.weight = 50
    except Exception:
        pass

def add_bevel(obj, width=0.08, segments=4, angle_deg=30):
    mod = obj.modifiers.new('Bevel', 'BEVEL')
    mod.width = width
    mod.segments = segments
    try:
        mod.limit_method = 'ANGLE'
        mod.angle_limit = math.radians(angle_deg)
    except Exception:
        pass
    try:
        mod.harden_normals = True
    except Exception:
        pass
    add_weighted_normal(obj)
    return mod

# Studio rig mapped from the supplied study into the production XZ-facing
# convention (camera at -Y looking +Y; screen X is width, Z is height, -Y is front).
LIGHT_RIG = {
    # Starting study values adjusted slightly for the 2-unit production scale:
    # restrained rim, key dominant upper-left, softer fill for lower-body color.
    'key': {'location': (-3.2, -5.2, 4.2), 'shape': 'RECTANGLE', 'size': 3.2, 'size_y': 2.2, 'energy': 680.0, 'color': (1.0, 1.0, 1.0)},
    'fill': {'location': (3.2, -4.2, -1.2), 'shape': 'DISK', 'size': 3.6, 'size_y': 3.6, 'energy': 145.0, 'color': (1.0, 1.0, 1.0)},
    'rim': {'location': (2.2, 2.0, 3.2), 'shape': 'RECTANGLE', 'size': 0.9, 'size_y': 2.4, 'energy': 55.0, 'color': (1.0, 1.0, 1.0)},
}
LEGACY_LIGHT_RIG = {
    'key': {'location': (-3.4, -4.6, 4.4), 'shape': 'DISK', 'size': 3.6, 'size_y': 3.6, 'energy': 620.0, 'color': (1.0, 0.93, 0.85)},
    'fill': {'location': (4.0, -3.8, 0.7), 'shape': 'DISK', 'size': 4.2, 'size_y': 4.2, 'energy': 165.0, 'color': (0.76, 0.87, 1.0)},
    'rim': {'location': (2.6, 3.0, 3.2), 'shape': 'DISK', 'size': 2.6, 'size_y': 2.6, 'energy': 420.0, 'color': (1.0, 0.91, 0.95)},
    'under': {'location': (-0.5, -2.8, -3.7), 'shape': 'DISK', 'size': 3.2, 'size_y': 3.2, 'energy': 65.0, 'color': (1.0, 0.95, 0.9)},
}

RENDER_CONFIG = {
    'engine': 'CYCLES',
    'device': 'CPU',
    'samples': 128,
    'adaptive_threshold': 0.01,
    'denoise': True,
    'max_bounces': 12,
    'diffuse_bounces': 4,
    'glossy_bounces': 6,
    'transmission_bounces': 8,
    'master_resolution': 1024,
    'runtime_resolution': 256,
    'master_color_depth': '16',
    'view_transform': 'Khronos PBR Neutral',
    'world_strength': 0.15,
}

def setup_scene(with_lights=True, light_rig=None, view_transform=None):
    """Set up the refined Cycles studio scene in production coordinates."""
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(REVIEW, exist_ok=True)
    scene = bpy.context.scene
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)
    for coll in list(bpy.data.collections):
        if coll.users == 0:
            bpy.data.collections.remove(coll)

    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = RENDER_CONFIG['samples']
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = RENDER_CONFIG['adaptive_threshold']
    scene.cycles.use_denoising = RENDER_CONFIG['denoise']
    scene.cycles.max_bounces = RENDER_CONFIG['max_bounces']
    scene.cycles.diffuse_bounces = RENDER_CONFIG['diffuse_bounces']
    scene.cycles.glossy_bounces = RENDER_CONFIG['glossy_bounces']
    scene.cycles.transmission_bounces = RENDER_CONFIG['transmission_bounces']
    scene.render.resolution_x = RENDER_CONFIG['master_resolution']
    scene.render.resolution_y = RENDER_CONFIG['master_resolution']
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    for attr in ('use_dof', 'use_motion_blur'):
        try:
            setattr(scene.render, attr, False)
        except Exception:
            pass
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.color_depth = RENDER_CONFIG['master_color_depth']
    scene.render.image_settings.compression = 30
    scene.render.use_file_extension = True
    scene.render.use_overwrite = True
    scene.render.fps = 24
    scene.view_settings.view_transform = view_transform or RENDER_CONFIG['view_transform']
    try:
        scene.view_settings.look = 'None'
    except Exception:
        pass
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0

    # Neutral studio environment for controlled ambient fill.
    world = bpy.data.worlds.new('World_Studio') if not bpy.data.worlds else bpy.data.worlds[0]
    scene.world = world
    world.use_nodes = True
    bg = next((n for n in world.node_tree.nodes if n.type == 'BACKGROUND'), None)
    if bg is None:
        bg = world.node_tree.nodes.new('ShaderNodeBackground')
        out = world.node_tree.nodes.new('ShaderNodeOutputWorld')
        world.node_tree.links.new(bg.outputs[0], out.inputs[0])
    bg.inputs['Color'].default_value = (0.5, 0.5, 0.5, 1.0)
    bg.inputs['Strength'].default_value = RENDER_CONFIG['world_strength']

    # Orthographic production camera; no depth of field or motion blur.
    cam_data = bpy.data.cameras.new('CAM_Main')
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = 3.0
    cam_data.clip_start = 0.1
    cam_data.clip_end = 100.0
    cam = bpy.data.objects.new('CAM_Main', cam_data)
    scene.collection.objects.link(cam)
    cam.location = (0.0, -10.0, 0.0)
    cam.rotation_euler = (pi / 2.0, 0.0, 0.0)
    cam['persistent'] = True
    scene.camera = cam

    if with_lights:
        add_studio_lights(scene, light_rig or LIGHT_RIG)
    return scene

def add_studio_lights(scene, rig):
    created = {}
    for name, spec in rig.items():
        data = bpy.data.lights.new('LIGHT_' + name.title(), 'AREA')
        data.energy = spec['energy']
        data.shape = spec['shape']
        data.size = spec['size']
        data.size_y = spec.get('size_y', spec['size'])
        data.color = spec.get('color', (1.0, 1.0, 1.0))
        obj = bpy.data.objects.new('LIGHT_' + name.title(), data)
        scene.collection.objects.link(obj)
        obj.location = spec['location']
        direction = Vector((0.0, 0.0, 0.0)) - obj.location
        obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
        obj['persistent'] = True
        created[name] = obj
    return created

def set_lighting(scene, enabled, world_strength=None, rig=None):
    rig = rig or LIGHT_RIG
    for obj in list(bpy.data.objects):
        if obj.type == 'LIGHT':
            suffix = obj.name.replace('LIGHT_', '').lower()
            obj.hide_render = suffix not in enabled
    if world_strength is not None and scene.world is not None:
        bg = next((n for n in scene.world.node_tree.nodes if n.type == 'BACKGROUND'), None)
        if bg is not None:
            bg.inputs['Strength'].default_value = world_strength
    return scene

def clear_assets(scene=None):
    scene = scene or bpy.context.scene
    for obj in list(bpy.data.objects):
        if obj.get('persistent'):
            continue
        bpy.data.objects.remove(obj, do_unlink=True)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)
    for datablocks in (bpy.data.meshes, bpy.data.curves, bpy.data.metaballs):
        for block in list(datablocks):
            if block.users == 0:
                datablocks.remove(block)
    # ensure camera/lights/world remain
    scene.camera = bpy.data.objects.get('CAM_Main')

def make_material(name, color_hex, roughness=0.22, metallic=0.0, transmission=0.0, ior=1.45,
                  coat=0.35, coat_roughness=0.035, subsurface=0.0, alpha=1.0,
                  emission_hex=None, emission_strength=0.0, blend=False, bump_strength=0.025,
                  bump_scale=28.0, specular=0.5, thin_wall=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = hex_rgba(color_hex)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['IOR'].default_value = ior
    bsdf.inputs['Alpha'].default_value = alpha
    bsdf.inputs['Specular IOR Level'].default_value = specular
    bsdf.inputs['Coat Weight'].default_value = coat
    bsdf.inputs['Coat Roughness'].default_value = coat_roughness
    if subsurface > 0:
        bsdf.inputs['Subsurface Weight'].default_value = subsurface
        try:
            bsdf.inputs['Subsurface Radius'].default_value = (1.0, 0.45, 0.28)
            bsdf.inputs['Subsurface Scale'].default_value = 0.25
        except Exception:
            pass
    if transmission > 0:
        bsdf.inputs['Transmission Weight'].default_value = transmission
    if emission_hex is not None:
        bsdf.inputs['Emission Color'].default_value = hex_rgba(emission_hex)
        bsdf.inputs['Emission Strength'].default_value = emission_strength
    if thin_wall:
        try:
            bsdf.inputs['Thin Wall'].default_value = 1.0
        except Exception:
            pass
    if bump_strength > 0:
        tex = nodes.new('ShaderNodeTexNoise')
        tex.inputs['Scale'].default_value = bump_scale
        tex.inputs['Detail'].default_value = 3.0
        tex.inputs['Roughness'].default_value = 0.55
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = bump_strength
        bump.inputs['Distance'].default_value = 0.06
        links.new(tex.outputs['Fac'], bump.inputs['Height'])
        links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    if blend or alpha < 0.999 or transmission > 0.25:
        try:
            mat.surface_render_method = 'BLENDED'
        except Exception:
            pass
        try:
            mat.use_transparency_overlap = False
        except Exception:
            pass
    return mat

def make_striped_material(name, color_hex, orientation='horizontal', material='sugar'):
    mat = make_material(name, color_hex, **material_kwargs(material))
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    tc = nodes.new('ShaderNodeTexCoord')
    sep = nodes.new('ShaderNodeSeparateXYZ')
    links.new(tc.outputs['Generated'], sep.inputs['Vector'])
    coord = sep.outputs['Z'] if orientation == 'horizontal' else sep.outputs['X']
    masks = []
    width = 0.062 if orientation == 'horizontal' else 0.078
    centers = [0.23, 0.5, 0.77] if orientation == 'horizontal' else [0.215, 0.5, 0.785]
    for c in centers:
        sub = nodes.new('ShaderNodeMath')
        sub.operation = 'SUBTRACT'
        sub.inputs[1].default_value = c
        links.new(coord, sub.inputs[0])
        ab = nodes.new('ShaderNodeMath')
        ab.operation = 'ABSOLUTE'
        links.new(sub.outputs[0], ab.inputs[0])
        lt = nodes.new('ShaderNodeMath')
        lt.operation = 'LESS_THAN'
        lt.inputs[1].default_value = width
        links.new(ab.outputs[0], lt.inputs[0])
        masks.append(lt)
    mx = masks[0]
    for m in masks[1:]:
        n = nodes.new('ShaderNodeMath')
        n.operation = 'MAXIMUM'
        links.new(mx.outputs[0], n.inputs[0])
        links.new(m.outputs[0], n.inputs[1])
        mx = n
    mix = nodes.new('ShaderNodeMixRGB')
    mix.blend_type = 'MIX'
    links.new(mx.outputs[0], mix.inputs['Fac'])
    mix.inputs['Color1'].default_value = hex_rgba(color_hex)
    mix.inputs['Color2'].default_value = hex_rgba(CREAM)
    links.new(mix.outputs['Color'], bsdf.inputs['Base Color'])
    return mat

# Refined dielectric confectionery materials: restrained coat and roughness,
# modest subsurface/transmission, no metallic response.
REFINED_MATERIALS = {
    'sugar': dict(roughness=0.23, ior=1.47, specular=0.5, coat=0.30, coat_roughness=0.13, subsurface=0.04, transmission=0.02, metallic=0.0, bump_strength=0.006, bump_scale=36.0),
    'gummy': dict(roughness=0.27, ior=1.46, specular=0.5, coat=0.22, coat_roughness=0.16, subsurface=0.10, transmission=0.06, metallic=0.0, alpha=1.0, blend=False, bump_strength=0.008, bump_scale=28.0),
}
BASELINE_MATERIALS = {
    'sugar': dict(roughness=0.15, ior=1.45, specular=0.62, coat=0.62, coat_roughness=0.025, subsurface=0.0, transmission=0.0, metallic=0.0, bump_strength=0.018, bump_scale=38.0),
    'gummy': dict(roughness=0.27, ior=1.42, specular=0.55, coat=0.28, coat_roughness=0.08, subsurface=0.18, transmission=0.10, metallic=0.0, alpha=0.96, blend=True, bump_strength=0.025, bump_scale=22.0),
}
def material_kwargs(kind):
    if kind in REFINED_MATERIALS:
        return dict(REFINED_MATERIALS[kind])
    if kind == 'sugar_legacy':
        return dict(BASELINE_MATERIALS['sugar'])
    if kind == 'gummy_legacy':
        return dict(BASELINE_MATERIALS['gummy'])
    if kind == 'chocolate':
        return dict(roughness=0.27, coat=0.32, coat_roughness=0.1, specular=0.5, bump_strength=0.03, bump_scale=18.0)
    if kind == 'frosting':
        return dict(roughness=0.47, coat=0.1, coat_roughness=0.2, subsurface=0.08, specular=0.38, bump_strength=0.075, bump_scale=16.0)
    if kind == 'licorice':
        return dict(roughness=0.33, coat=0.36, coat_roughness=0.1, specular=0.5, bump_strength=0.04, bump_scale=24.0)
    if kind == 'cellophane':
        return dict(roughness=0.12, coat=0.72, coat_roughness=0.035, transmission=0.12, alpha=0.90, blend=True, specular=0.65, bump_strength=0.02, bump_scale=32.0)
    if kind == 'jelly':
        return dict(roughness=0.08, coat=0.5, coat_roughness=0.02, transmission=0.45, ior=1.34, alpha=0.55, blend=True, specular=0.7, bump_strength=0.01, bump_scale=20.0)
    if kind == 'metal':
        return dict(roughness=0.2, coat=0.25, coat_roughness=0.06, metallic=1.0, specular=0.6, bump_strength=0.012, bump_scale=30.0)
    if kind == 'cream':
        return dict(roughness=0.4, coat=0.18, coat_roughness=0.12, subsurface=0.12, specular=0.45, bump_strength=0.035, bump_scale=20.0)
    return dict()

def candy_material(name, color, kind='sugar', stripes=None):
    if stripes:
        return make_striped_material(name, color, stripes, kind)
    return make_material(name, color, **material_kwargs(kind))

def uv_sphere(name, loc=(0, 0, 0), scale=(1, 1, 1), mat=None, segments=48, rings=24):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=1.0, location=loc)
    obj = bpy.context.object
    obj.name = name
    obj.scale = scale
    apply_scale(obj)
    shade_smooth(obj)
    if mat:
        link_mat(obj, mat)
    return obj

def deformed_sphere(name, fn, mat=None, loc=(0, 0, 0), segments=64, rings=32):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=1.0, location=loc)
    obj = bpy.context.object
    obj.name = name
    for v in obj.data.vertices:
        x, y, z = v.co
        v.co = fn(x, y, z)
    obj.data.update()
    shade_smooth(obj)
    if mat:
        link_mat(obj, mat)
    return obj

def rounded_box(name, loc=(0, 0, 0), size=(1, 1, 1), radius=0.12, mat=None, rotation=(0, 0, 0), segments=5):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rotation)
    obj = bpy.context.object
    obj.name = name
    obj.scale = size
    apply_scale(obj)
    if radius > 0:
        add_bevel(obj, radius, segments)
    shade_smooth(obj)
    if mat:
        link_mat(obj, mat)
    return obj

def cylinder(name, loc=(0, 0, 0), radius=1.0, depth=0.5, mat=None, vertices=64, rotation=(0, 0, 0), bevel=0.05, segments=4):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=loc, rotation=rotation)
    obj = bpy.context.object
    obj.name = name
    if bevel > 0:
        add_bevel(obj, bevel, segments)
    shade_smooth(obj)
    if mat:
        link_mat(obj, mat)
    return obj

def torus(name, loc=(0, 0, 0), major=1.0, minor=0.15, mat=None, rotation=(pi / 2, 0, 0), major_segments=64, minor_segments=16, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=major_segments, minor_segments=minor_segments, location=loc, rotation=rotation)
    obj = bpy.context.object
    obj.name = name
    obj.scale = scale
    apply_scale(obj)
    shade_smooth(obj)
    if mat:
        link_mat(obj, mat)
    return obj

def curve_tube(name, points, radius=0.1, mat=None, cyclic=False, resolution=12, bevel_res=4, smooth=True, fill_caps=True):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.resolution_u = resolution
    curve.bevel_depth = radius
    curve.bevel_resolution = bevel_res
    curve.use_fill_caps = fill_caps
    if smooth and len(points) >= 4:
        spline = curve.splines.new('NURBS')
        spline.points.add(len(points) - 1)
        for i, p in enumerate(points):
            spline.points[i].co = (p[0], p[1], p[2], 1.0)
        spline.use_cyclic_u = cyclic
        spline.use_endpoint_u = not cyclic
        spline.order_u = min(4, len(points))
        spline.resolution_u = resolution
    else:
        spline = curve.splines.new('POLY')
        spline.points.add(len(points) - 1)
        for i, p in enumerate(points):
            spline.points[i].co = (p[0], p[1], p[2], 1.0)
        spline.use_cyclic_u = cyclic
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    if mat:
        link_mat(obj, mat)
    return obj

def prism_polygon(name, pts_xz, depth=0.3, mat=None, loc=(0, 0, 0), bevel=0.04, segments=4, smooth=True):
    n = len(pts_xz)
    y0, y1 = -depth / 2.0, depth / 2.0
    verts = [(x, y0, z) for x, z in pts_xz] + [(x, y1, z) for x, z in pts_xz]
    faces = [tuple(range(n)), tuple(reversed(range(n, 2 * n)))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    if bevel > 0:
        add_bevel(obj, bevel, segments)
    if smooth:
        shade_smooth(obj)
    else:
        add_weighted_normal(obj)
    if mat:
        link_mat(obj, mat)
    return obj

def star_points(points=5, outer=1.0, inner=0.45, rotation=pi / 2):
    pts = []
    for i in range(points * 2):
        a = rotation + i * pi / points
        r = outer if i % 2 == 0 else inner
        pts.append((r * cos(a), r * sin(a)))
    return pts

def sparkle_points(outer=1.15, inner=0.18, diagonal=0.34):
    pts = []
    for i in range(8):
        a = pi / 2 + i * pi / 4
        r = outer if i % 2 == 0 else (diagonal if i % 4 == 2 else inner)
        pts.append((r * cos(a), r * sin(a)))
    return pts

def extruded_text(name, text, size=1.0, loc=(0, 0, 0), mat=None, font_path=FONT_BOLD, extrude=0.14, bevel=0.025, align_x='CENTER', align_y='CENTER'):
    curve = bpy.data.curves.new(name, 'FONT')
    curve.body = text
    curve.size = size
    curve.align_x = align_x
    curve.align_y = align_y
    curve.extrude = extrude
    curve.bevel_depth = bevel
    curve.bevel_resolution = 3
    curve.resolution_u = 12
    curve.dimensions = '3D'
    if font_path and os.path.exists(font_path):
        try:
            curve.font = bpy.data.fonts.load(font_path)
        except Exception:
            pass
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.rotation_euler = (pi / 2.0, 0.0, 0.0)
    obj.location = loc
    if mat:
        link_mat(obj, mat)
    return obj

def radial_material(name, stops, emission_color='#FFFFFF', emission_strength=2.2):
    # stops: list of (position, (r,g,b,a)) where position is normalized radius (0 center, 1 edge midpoint, 1.414 corner)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    tc = nodes.new('ShaderNodeTexCoord')
    sep = nodes.new('ShaderNodeSeparateXYZ')
    links.new(tc.outputs['Generated'], sep.inputs['Vector'])
    def math_node(op, a=None, b=None):
        n = nodes.new('ShaderNodeMath')
        n.operation = op
        if a is not None:
            if hasattr(a, 'is_output'):
                links.new(a, n.inputs[0])
            else:
                n.inputs[0].default_value = a
        if b is not None:
            if hasattr(b, 'is_output'):
                links.new(b, n.inputs[1])
            else:
                n.inputs[1].default_value = b
        return n.outputs[0]
    dx = math_node('SUBTRACT', sep.outputs['X'], 0.5)
    dy = math_node('SUBTRACT', sep.outputs['Y'], 0.5)
    dx2 = math_node('MULTIPLY', dx, dx)
    dy2 = math_node('MULTIPLY', dy, dy)
    r = math_node('SQRT', math_node('ADD', dx2, dy2))
    r = math_node('MULTIPLY', r, 2.0)
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation = 'EASE'
    elements = ramp.color_ramp.elements
    elements[0].position = stops[0][0]
    elements[0].color = stops[0][1]
    elements[1].position = stops[-1][0]
    elements[1].color = stops[-1][1]
    for pos, col in stops[1:-1]:
        el = elements.new(pos)
        el.position = pos
        el.color = col
    links.new(r, ramp.inputs['Fac'])
    em = nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = hex_rgba(emission_color)
    em.inputs['Strength'].default_value = emission_strength
    transparent = nodes.new('ShaderNodeBsdfTransparent')
    mix = nodes.new('ShaderNodeMixShader')
    links.new(ramp.outputs['Alpha'], mix.inputs[0])
    links.new(transparent.outputs[0], mix.inputs[1])
    links.new(em.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], out.inputs['Surface'])
    try:
        mat.surface_render_method = 'BLENDED'
    except Exception:
        pass
    mat.use_transparency_overlap = True
    return mat

def beam_material(name, emission_color='#DDF6FF', emission_strength=3.0, x_stops=None, y_stops=None):
    # X and Y ramps: list of (pos, alpha)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    tc = nodes.new('ShaderNodeTexCoord')
    sep = nodes.new('ShaderNodeSeparateXYZ')
    links.new(tc.outputs['Generated'], sep.inputs['Vector'])
    def ramp_from(coord_output, stops):
        ramp = nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.interpolation = 'EASE'
        els = ramp.color_ramp.elements
        els[0].position = stops[0][0]
        els[0].color = (1, 1, 1, stops[0][1])
        els[1].position = stops[-1][0]
        els[1].color = (1, 1, 1, stops[-1][1])
        for pos, a in stops[1:-1]:
            el = els.new(pos)
            el.position = pos
            el.color = (1, 1, 1, a)
        links.new(coord_output, ramp.inputs['Fac'])
        return ramp.outputs['Alpha']
    ax = ramp_from(sep.outputs['X'], x_stops or [(0.0, 0.0), (0.2, 0.6), (0.5, 1.0), (0.8, 0.6), (1.0, 0.0)])
    ay = ramp_from(sep.outputs['Y'], y_stops or [(0.0, 0.0), (0.22, 0.7), (0.5, 1.0), (0.78, 0.7), (1.0, 0.0)])
    mul = nodes.new('ShaderNodeMath')
    mul.operation = 'MULTIPLY'
    links.new(ax, mul.inputs[0])
    links.new(ay, mul.inputs[1])
    em = nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = hex_rgba(emission_color)
    em.inputs['Strength'].default_value = emission_strength
    transparent = nodes.new('ShaderNodeBsdfTransparent')
    mix = nodes.new('ShaderNodeMixShader')
    links.new(mul.outputs[0], mix.inputs[0])
    links.new(transparent.outputs[0], mix.inputs[1])
    links.new(em.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], out.inputs['Surface'])
    try:
        mat.surface_render_method = 'BLENDED'
    except Exception:
        pass
    mat.use_transparency_overlap = True
    return mat

def glow_plane(name, mat, width=2.8, height=2.8, y=-0.05, loc=(0, 0, 0)):
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(loc[0], y, loc[2]), rotation=(pi / 2.0, 0.0, 0.0))
    obj = bpy.context.object
    obj.name = name
    obj.scale = (width, height, 1.0)
    apply_scale(obj)
    link_mat(obj, mat)
    obj.visible_shadow = False
    return obj

def capsule(name, p1, p2, radius, mat, vertices=32):
    p1 = Vector(p1); p2 = Vector(p2)
    d = p2 - p1
    length = d.length
    mid = (p1 + p2) * 0.5
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=length, location=mid)
    obj = bpy.context.object
    obj.name = name
    obj.rotation_mode = 'QUATERNION'
    obj.rotation_quaternion = d.to_track_quat('Z', 'X')
    shade_smooth(obj)
    if mat:
        link_mat(obj, mat)
    sphere1 = uv_sphere(name + '_A', loc=p1, scale=(radius, radius, radius), mat=mat, segments=32, rings=16)
    sphere2 = uv_sphere(name + '_B', loc=p2, scale=(radius, radius, radius), mat=mat, segments=32, rings=16)
    return obj, sphere1, sphere2

def fit_camera_and_render(name, occupancy=0.84, custom_scale=None, center=(None, None)):
    scene = bpy.context.scene
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    min_x = min_y = min_z = 1e9
    max_x = max_y = max_z = -1e9
    found = False
    for obj in bpy.data.objects:
        if obj.get('persistent'):
            continue
        if obj.type not in {'MESH', 'CURVE', 'FONT', 'META', 'SURFACE'}:
            continue
        if obj.hide_render:
            continue
        ev = obj.evaluated_get(dg)
        try:
            mesh = ev.to_mesh(preserve_all_data_layers=False, depsgraph=dg)
        except Exception:
            mesh = None
        if mesh is not None:
            mw = obj.matrix_world
            for v in mesh.vertices:
                c = mw @ v.co
                min_x = min(min_x, c.x); max_x = max(max_x, c.x)
                min_y = min(min_y, c.y); max_y = max(max_y, c.y)
                min_z = min(min_z, c.z); max_z = max(max_z, c.z)
                found = True
            try:
                ev.to_mesh_clear()
            except Exception:
                pass
    cam = bpy.data.objects['CAM_Main']
    if found:
        cx = center[0] if center[0] is not None else (min_x + max_x) * 0.5
        cz = center[1] if center[1] is not None else (min_z + max_z) * 0.5
        width = max_x - min_x
        height = max_z - min_z
        scale = custom_scale if custom_scale is not None else max(width / occupancy, height / occupancy)
        cam.location = (cx, -10.0, cz)
        cam.data.ortho_scale = max(scale, 0.2)
    cam.rotation_euler = (pi / 2.0, 0.0, 0.0)
    scene.camera = cam
    path = os.path.join(OUT, name)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print('RENDERED', name, os.path.exists(path), os.path.getsize(path) if os.path.exists(path) else 0)

def apply_modifiers(obj):
    set_active(obj)
    for mod in list(obj.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception:
            pass

def remesh_voxel(obj, voxel_size=0.06, smooth_iterations=1):
    mod = obj.modifiers.new('Remesh', 'REMESH')
    mod.mode = 'VOXEL'
    mod.voxel_size = voxel_size
    mod.use_smooth_shade = True
    apply_modifiers(obj)
    if smooth_iterations > 0:
        sm = obj.modifiers.new('Smooth', 'SMOOTH')
        sm.factor = 0.55
        sm.iterations = smooth_iterations
        apply_modifiers(obj)
    shade_smooth(obj)
    return obj

def join_objects(objs, name):
    if not objs:
        return None
    for obj in objs:
        for mod in list(obj.modifiers):
            try:
                set_active(obj)
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except Exception:
                pass
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    joined = bpy.context.object
    joined.name = name
    return joined

# ---------- refined regular candy geometry ----------
#
# Production convention: camera looks along +Y from -Y; screen X is width,
# screen Z is height, and -Y is the visible front of each candy. All meshes are
# built from explicit parametric surfaces; no finished candy is a primitive.
#
# Reference observations vs. artistic decisions:
# - Blue's equatorial raised band, green's waisted square sides, orange's
#   vertical oval ring, red's diagonal shallow-curved bean, yellow's teardrop
#   rim/groove and purple's seven-lobe cluster are visible in the local
#   decompiled references. Exact radii, relief values, exponents and sampling
#   are original hypotheses selected after controlled renders.

REGULAR_CANDY_PARAMS = {
    'blue': {
        'body_radius': 1.00,
        'half_height': 0.96,
        'ridge_protrusion': 0.050,
        'ridge_width': 0.105,
        'ridge_offset': -0.04,
        'upper_swell': 0.015,
        'inclination_degrees': 16.0,
    },
    'green': {
        'width': 1.90,
        'height': 2.00,
        'thickness_ratio': 0.50,
        'superellipse_exponent': 3.8,
        'waist_depth': 0.055,
        'front_inflation': 0.52,
        'rear_inflation': 0.43,
        'front_profile_exponent': 0.62,
    },
    'orange': {
        'width_to_height': 0.75,
        'height': 1.333333,
        'thickness_to_width_ratio': 0.50,
        'perimeter_width': 0.75,
        'perimeter_relief': 0.045,
        'ridge_radius': 0.84,
        'ridge_width': 0.055,
        'groove_radius': 0.69,
        'groove_width': 0.075,
        'groove_depth': 0.045,
        'front_profile_exponent': 0.58,
        'rear_profile_exponent': 0.65,
    },
    'red': {
        'length': 2.12,
        'half_width': 0.59,
        'half_thickness': 0.37,
        'bend': 0.14,
        'rotation_degrees': -35.0,
        'taper_asymmetry': 0.06,
        'section_exponent': 2.0,
    },
    'yellow': {
        'width_to_height': 0.80,
        'height': 1.00,
        'thickness_to_width_ratio': 0.50,
        'teardrop_taper': 0.42,
        'perimeter_width': 0.75,
        'perimeter_relief': 0.025,
        'ridge_radius': 0.84,
        'ridge_width': 0.060,
        'groove_radius': 0.69,
        'groove_width': 0.075,
        'groove_depth': 0.022,
        'front_profile_exponent': 0.58,
        'rear_profile_exponent': 0.62,
    },
    'purple': {
        'lobe_count': 6,
        'ring_radius': 0.53,
        'center_radius': 0.64,
        'lobe_radius': 0.52,
        'lobe_variation': (0.52, 0.55, 0.53, 0.54, 0.53, 0.55),
        'depth_ratio': 0.88,
        'aspect_x': 1.01,
        'lobe_angles_degrees': (0.0, 60.0, 120.0, 180.0, 240.0, 300.0),
        'voxel_size': 0.030,
        'smooth_iterations': 2,
    },
}

def _signed_pow(value, exponent):
    return (1.0 if value >= 0.0 else -1.0) * (abs(value) ** exponent)

def _center_mesh_verts(verts):
    xs = [v[0] for v in verts]
    ys = [v[1] for v in verts]
    zs = [v[2] for v in verts]
    cx = 0.5 * (min(xs) + max(xs))
    cy = 0.5 * (min(ys) + max(ys))
    cz = 0.5 * (min(zs) + max(zs))
    return [(x - cx, y - cy, z - cz) for x, y, z in verts]

def _finish_mesh(name, verts, faces, mat, loc=(0, 0, 0), scale=1.0):
    verts = _center_mesh_verts(verts)
    if scale != 1.0:
        verts = [(x * scale, y * scale, z * scale) for x, y, z in verts]
    verts = [(x + loc[0], y + loc[1], z + loc[2]) for x, y, z in verts]
    mesh = bpy.data.meshes.new(name + '_Mesh')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat:
        link_mat(obj, mat)
    shade_smooth(obj)
    return obj

def _puffed_surface(name, outline_fn, front_fn, back_fn, mat, loc=(0, 0, 0), scale=1.0,
                    angular_steps=192, radial_steps=44):
    """Closed inflated surface: front/back height fields share an edge ring."""
    verts = []
    faces = []
    n_ang = angular_steps
    n_rad = radial_steps
    cos_t = [cos(2.0 * pi * j / n_ang) for j in range(n_ang)]
    sin_t = [sin(2.0 * pi * j / n_ang) for j in range(n_ang)]
    outline = [outline_fn(2.0 * pi * j / n_ang) for j in range(n_ang)]

    def add_ring(r_value, height, front):
        start = len(verts)
        for j in range(n_ang):
            ox, oz = outline[j]
            x = ox * r_value
            z = oz * r_value
            h = height(r_value, 2.0 * pi * j / n_ang)
            y = -h if front else h
            verts.append((x, y, z))
        return start

    front_pole = len(verts)
    verts.append((0.0, -front_fn(0.0, 0.0), 0.0))
    front_rings = []
    for i in range(1, n_rad):
        r = i / n_rad
        front_rings.append(add_ring(r, front_fn, True))
    edge_start = len(verts)
    for j in range(n_ang):
        ox, oz = outline[j]
        verts.append((ox, 0.0, oz))
    back_rings = []
    for i in range(n_rad - 1, 0, -1):
        r = i / n_rad
        back_rings.append(add_ring(r, back_fn, False))
    back_pole = len(verts)
    verts.append((0.0, back_fn(0.0, 0.0), 0.0))

    def add_quads(a, b):
        for j in range(n_ang):
            jn = (j + 1) % n_ang
            faces.append((a + j, a + jn, b + jn, b + j))

    def add_fan(pole, ring):
        for j in range(n_ang):
            jn = (j + 1) % n_ang
            faces.append((pole, ring + j, ring + jn))

    add_fan(front_pole, front_rings[0])
    for i in range(len(front_rings) - 1):
        add_quads(front_rings[i], front_rings[i + 1])
    add_quads(front_rings[-1], edge_start)
    add_quads(edge_start, back_rings[0])
    for i in range(len(back_rings) - 1):
        add_quads(back_rings[i], back_rings[i + 1])
    add_fan(back_pole, back_rings[-1])
    return _finish_mesh(name, verts, faces, mat, loc=loc, scale=scale)

def _build_revolved(name, radius_fn, z_fn, mat, loc=(0, 0, 0), scale=1.0,
                    rings=64, segments=128):
    verts = []
    faces = []
    z_bottom = z_fn(-pi / 2.0)
    z_top = z_fn(pi / 2.0)
    for i in range(1, rings):
        phi = -pi / 2.0 + pi * i / rings
        r = radius_fn(phi)
        z = z_fn(phi)
        for j in range(segments):
            th = 2.0 * pi * j / segments
            verts.append((r * cos(th), r * sin(th), z))
    bottom = len(verts)
    verts.append((0.0, 0.0, z_bottom))
    top = len(verts)
    verts.append((0.0, 0.0, z_top))
    for i in range(rings - 2):
        for j in range(segments):
            jn = (j + 1) % segments
            a = i * segments + j
            b = i * segments + jn
            c = (i + 1) * segments + jn
            d = (i + 1) * segments + j
            faces.append((a, b, c, d))
    for j in range(segments):
        jn = (j + 1) % segments
        faces.append((bottom, jn, j))
        last = (rings - 2) * segments
        faces.append((top, last + j, last + jn))
    return _finish_mesh(name, verts, faces, mat, loc=loc, scale=scale)

def _rotate_x_verts(verts, degrees):
    a = math.radians(degrees)
    ca, sa = cos(a), sin(a)
    return [(x, y * ca - z * sa, y * sa + z * ca) for x, y, z in verts]

def _rotate_y_verts(verts, degrees):
    a = math.radians(degrees)
    ca, sa = cos(a), sin(a)
    return [(x * ca + z * sa, y, -x * sa + z * ca) for x, y, z in verts]

def _blue_radius(p):
    def radius_fn(phi):
        z = p['half_height'] * sin(phi)
        base_r = p['body_radius'] * cos(phi)
        base_r *= 1.0 + p['upper_swell'] * sin(phi)
        sigma = p['ridge_width'] / 2.355
        ridge = p['ridge_protrusion'] * exp(-(((z - p['ridge_offset']) / sigma) ** 2))
        return max(0.0, base_r * (1.0 + ridge))
    return radius_fn

def build_blue(prefix, mat, loc=(0, 0, 0), scale=1.0, params=None):
    p = dict(REGULAR_CANDY_PARAMS['blue'])
    if params:
        p.update(params)
    z_fn = lambda phi: p['half_height'] * sin(phi)
    obj = _build_revolved(prefix, _blue_radius(p), z_fn, mat, scale=1.0, rings=72, segments=144)
    # Bake the inclination into the mesh so Generated texture coordinates
    # remain screen-aligned for striped variants.
    rot = _rotate_x_verts([tuple(v.co) for v in obj.data.vertices], p['inclination_degrees'])
    for v, co in zip(obj.data.vertices, rot):
        v.co = co
    obj.data.update()
    return _finalize_scaled_loc(obj, loc, scale)

def _finalize_scaled_loc(obj, loc, scale):
    if scale != 1.0:
        obj.scale = (scale, scale, scale)
        apply_scale(obj)
    obj.location = loc
    return obj

def _superellipse_outline(p):
    a = p['width'] * 0.5
    b = p['height'] * 0.5
    n = p['superellipse_exponent']
    waist = p['waist_depth']

    def outline(theta):
        c, s = cos(theta), sin(theta)
        x = a * _signed_pow(c, 2.0 / n)
        z = b * _signed_pow(s, 2.0 / n)
        # Pull the middle of the vertical sides inward while preserving corners.
        x *= 1.0 - waist * (1.0 - (z / b) ** 2)
        return (x, z)
    return outline

def _puff_front(p, c):
    expo = p['front_profile_exponent']
    return lambda r, theta: c * max(0.0, 1.0 - r * r) ** expo

def _puff_back(p, c):
    expo = p.get('rear_profile_exponent', p.get('front_profile_exponent', 0.62))
    return lambda r, theta: c * max(0.0, 1.0 - r * r) ** expo

def build_green(prefix, mat, loc=(0, 0, 0), scale=1.0, params=None):
    p = dict(REGULAR_CANDY_PARAMS['green'])
    if params:
        p.update(params)
    total_depth = p['thickness_ratio'] * p['width']
    front_depth = total_depth * p['front_inflation'] / (p['front_inflation'] + p['rear_inflation'])
    rear_depth = total_depth - front_depth
    outline = _superellipse_outline(p)
    return _puffed_surface(prefix, outline, _puff_front(p, front_depth), _puff_back(p, rear_depth),
                           mat, loc=loc, scale=scale)

def _ellipse_outline(width, height):
    a = width * 0.5
    b = height * 0.5
    return lambda theta: (a * cos(theta), b * sin(theta))

def _molded_front_fn(base_depth, p, ridge_relief, groove_depth, expo):
    rr = p['ridge_radius']
    rw = p['ridge_width']
    gr = p['groove_radius']
    gw = p['groove_width']
    def height(r, theta):
        h = base_depth * max(0.0, 1.0 - r * r) ** expo
        window = max(0.0, 1.0 - r ** 8)
        h += ridge_relief * window * exp(-(((r - rr) / rw) ** 2))
        h -= groove_depth * window * exp(-(((r - gr) / gw) ** 2))
        return max(0.0, h)
    return height

def build_orange(prefix, mat, loc=(0, 0, 0), scale=1.0, params=None):
    p = dict(REGULAR_CANDY_PARAMS['orange'])
    if params:
        p.update(params)
    height = p['height']
    width = p['width_to_height'] * height
    total_depth = p['thickness_to_width_ratio'] * width
    front_depth = total_depth * 0.54
    rear_depth = total_depth * 0.46
    outline = _ellipse_outline(width, height)
    front = _molded_front_fn(front_depth, p, p['perimeter_relief'], p['groove_depth'], p['front_profile_exponent'])
    rear = _puff_back(p, rear_depth)
    return _puffed_surface(prefix, outline, front, rear, mat, loc=loc, scale=scale,
                           angular_steps=192, radial_steps=52)

def _teardrop_outline(p):
    taper = p['teardrop_taper']
    height = p['height']
    width = p['width_to_height'] * height
    # Raw boundary: x = cos(t) * (1 - taper * (sin(t)+1)/2), z = sin(t).
    # Normalize the widest point to the target aspect; boundary remains smooth
    # and rounded at both ends because the horizontal factor stays positive.
    sample = 720
    raw = []
    max_x = 0.0
    for i in range(sample):
        theta = 2.0 * pi * i / sample
        x = cos(theta) * (1.0 - taper * (sin(theta) + 1.0) * 0.5)
        z = sin(theta)
        raw.append((theta, x, z))
        max_x = max(max_x, abs(x))
    scale_x = (width * 0.5) / max_x
    scale_z = height * 0.5

    def outline(theta):
        x = cos(theta) * (1.0 - taper * (sin(theta) + 1.0) * 0.5)
        return (x * scale_x, sin(theta) * scale_z)
    return outline

def build_yellow(prefix, mat, loc=(0, 0, 0), scale=1.0, params=None):
    p = dict(REGULAR_CANDY_PARAMS['yellow'])
    if params:
        p.update(params)
    height = p['height']
    width = p['width_to_height'] * height
    total_depth = p['thickness_to_width_ratio'] * width
    front_depth = total_depth * 0.55
    rear_depth = total_depth * 0.45
    outline = _teardrop_outline(p)
    front = _molded_front_fn(front_depth, p, p['perimeter_relief'], p['groove_depth'], p['front_profile_exponent'])
    rear = _puff_back(p, rear_depth)
    return _puffed_surface(prefix, outline, front, rear, mat, loc=loc, scale=scale,
                           angular_steps=192, radial_steps=52)

def _swept_bean(name, mat, p):
    L = p['length'] * 0.5
    bend = p['bend']
    w0 = p['half_width']
    d0 = p['half_thickness']
    n_sec = p['section_exponent']
    asym = p['taper_asymmetry']
    rings_n = 72
    segments = 128
    verts = []
    faces = []

    def centerline(phi):
        s = sin(phi)
        xc = bend * (s * s)
        zc = L * s
        dxc = bend * 2.0 * s * cos(phi)
        dzc = L * cos(phi)
        tlen = sqrt(dxc * dxc + dzc * dzc)
        if tlen < 1e-9:
            tx, tz = 0.0, 1.0
        else:
            tx, tz = dxc / tlen, dzc / tlen
        # In-plane normal perpendicular to the centerline tangent.
        nx, nz = -tz, tx
        return xc, zc, nx, nz

    for i in range(1, rings_n):
        phi = -pi / 2.0 + pi * i / rings_n
        xc, zc, nx, nz = centerline(phi)
        cap = cos(phi)
        taper = max(0.0, 1.0 + asym * sin(phi))
        w = w0 * cap * taper
        d = d0 * cap * (1.0 - 0.5 * asym * sin(phi))
        for j in range(segments):
            theta = 2.0 * pi * j / segments
            c = _signed_pow(cos(theta), 2.0 / n_sec)
            s = _signed_pow(sin(theta), 2.0 / n_sec)
            x = xc + w * c * nx
            z = zc + w * c * nz
            y = d * s
            verts.append((x, y, z))
    # pole caps from the centerline endpoints
    for sgn in (-1.0, 1.0):
        xc, zc, _, _ = centerline(sgn * pi / 2.0)
        verts.append((xc, 0.0, zc))
    bottom = len(verts) - 2
    top = len(verts) - 1
    for i in range(rings_n - 2):
        for j in range(segments):
            jn = (j + 1) % segments
            a = i * segments + j
            b = i * segments + jn
            c = (i + 1) * segments + jn
            d = (i + 1) * segments + j
            faces.append((a, b, c, d))
    for j in range(segments):
        jn = (j + 1) % segments
        faces.append((bottom, jn, j))
        last = (rings_n - 2) * segments
        faces.append((top, last + j, last + jn))
    verts = _rotate_y_verts(verts, p['rotation_degrees'])
    return _finish_mesh(name, verts, faces, mat)

def build_red(prefix, mat, loc=(0, 0, 0), scale=1.0, params=None):
    p = dict(REGULAR_CANDY_PARAMS['red'])
    if params:
        p.update(params)
    obj = _swept_bean(prefix, mat, p)
    return _finalize_scaled_loc(obj, loc, scale)

def build_purple(prefix, mat, loc=(0, 0, 0), scale=1.0, params=None):
    p = dict(REGULAR_CANDY_PARAMS['purple'])
    if params:
        p.update(params)
    lobes = []
    depth = p['depth_ratio']
    lobes.append(uv_sphere(prefix + '_lobe_center', loc=(0.0, 0.0, 0.0),
                           scale=(p['center_radius'], p['center_radius'] * depth, p['center_radius']),
                           mat=mat, segments=48, rings=24))
    radii = p['lobe_variation']
    for i, (angle_deg, radius) in enumerate(zip(p['lobe_angles_degrees'], radii)):
        a = math.radians(angle_deg)
        px = p['ring_radius'] * cos(a)
        pz = p['ring_radius'] * sin(a)
        lobes.append(uv_sphere(prefix + f'_lobe_{i}', loc=(px, 0.0, pz),
                               scale=(radius, radius * depth, radius), mat=mat, segments=48, rings=24))
    joined = join_objects(lobes, prefix + '_purple_joined')
    joined = remesh_voxel(joined, voxel_size=p['voxel_size'], smooth_iterations=p['smooth_iterations'])
    # Slight width extension matches the reference flower's wider-than-tall planform.
    if p['aspect_x'] != 1.0:
        for v in joined.data.vertices:
            v.co.x *= p['aspect_x']
        joined.data.update()
    return _finalize_scaled_loc(joined, loc, scale)

def make_red_bean(prefix, color='red', stripes=None, scale=1.0, loc=(0, 0, 0), material='sugar'):
    mat = candy_material(prefix + '_mat', PALETTE[color], material, stripes)
    return build_red(prefix + '_red', mat, loc=loc, scale=scale)

def make_orange_lozenge(prefix, color='orange', stripes=None, scale=1.0, loc=(0, 0, 0), material='sugar'):
    mat = candy_material(prefix + '_mat', PALETTE[color], material, stripes)
    return build_orange(prefix + '_orange', mat, loc=loc, scale=scale)

def make_yellow_drop(prefix, color='yellow', stripes=None, scale=1.0, loc=(0, 0, 0), material='sugar'):
    mat = candy_material(prefix + '_mat', PALETTE[color], material, stripes)
    return build_yellow(prefix + '_yellow', mat, loc=loc, scale=scale)

def make_green_chiclet(prefix, color='green', stripes=None, scale=1.0, loc=(0, 0, 0), material='sugar'):
    mat = candy_material(prefix + '_mat', PALETTE[color], material, stripes)
    return build_green(prefix + '_green', mat, loc=loc, scale=scale)

def make_blue_disc(prefix, color='blue', stripes=None, scale=1.0, loc=(0, 0, 0), material='sugar'):
    mat = candy_material(prefix + '_mat', PALETTE[color], material, stripes)
    return build_blue(prefix + '_blue', mat, loc=loc, scale=scale)

def make_purple_cluster(prefix, color='purple', stripes=None, scale=1.0, loc=(0, 0, 0), material='gummy'):
    mat = candy_material(prefix + '_mat', PALETTE[color], material, stripes)
    return build_purple(prefix + '_purple', mat, loc=loc, scale=scale)

CANDY_BUILDERS = {
    'red': make_red_bean,
    'orange': make_orange_lozenge,
    'yellow': make_yellow_drop,
    'green': make_green_chiclet,
    'blue': make_blue_disc,
    'purple': make_purple_cluster,
}

def make_regular_candy(color, prefix=None, stripes=None, material=None):
    prefix = prefix or f'candy_{color}'
    if material is None:
        material = 'gummy' if color == 'purple' else 'sugar'
    return CANDY_BUILDERS[color](prefix, color=color, stripes=stripes, material=material)

def lighten_hex(hex_color, amount=0.25):
    h = hex_color.lstrip('#')
    r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
    r = int(round(r + (255 - r) * amount))
    g = int(round(g + (255 - g) * amount))
    b = int(round(b + (255 - b) * amount))
    return '#%02X%02X%02X' % (r, g, b)

def fan_mesh(name, sign, mat, inner_x=0.68, outer_x=1.18, inner_h=0.46, outer_h=0.82, y_center=0.02):
    nx, nz = 10, 20
    verts = []
    for ix in range(nx):
        t = ix / (nx - 1)
        x_abs = inner_x + (outer_x - inner_x) * t
        half_h = inner_h + (outer_h - inner_h) * t
        for iz in range(nz):
            s = -1.0 + 2.0 * iz / (nz - 1)
            x = sign * x_abs
            z = s * half_h
            y = y_center + 0.075 * cos(folds_phase := (s * 4.0 * pi)) * (0.35 + 0.65 * t) + 0.05 * sin(pi * t)
            # scallop outer silhouette slightly around folds
            if ix == nx - 1:
                x = sign * (x_abs - 0.035 * abs(sin(folds_phase)))
            verts.append((x, y, z))
    faces = []
    for ix in range(nx - 1):
        for iz in range(nz - 1):
            a = ix * nz + iz
            b = (ix + 1) * nz + iz
            c = (ix + 1) * nz + iz + 1
            d = ix * nz + iz + 1
            if sign > 0:
                faces.append((a, b, c, d))
            else:
                faces.append((a, d, c, b))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    sol = obj.modifiers.new('Solidify', 'SOLIDIFY')
    sol.thickness = 0.035
    sol.offset = 0.0
    shade_smooth(obj)
    link_mat(obj, mat)
    return obj

def make_wrapped(prefix, color):
    wrap_mat = make_material(prefix + '_cellophane', lighten_hex(PALETTE[color], 0.18), **material_kwargs('cellophane'))
    halo_mat = make_material(prefix + '_halo', lighten_hex(PALETTE[color], 0.30), roughness=0.14, coat=0.45, alpha=0.82, blend=True, bump_strength=0.02)
    tie_mat = make_material(prefix + '_tie', CREAM, roughness=0.2, coat=0.5, bump_strength=0.015)
    gold_mat = make_material(prefix + '_gold', '#F2C45A', roughness=0.22, coat=0.5, metallic=0.25, bump_strength=0.01)

    # wrapper pillow behind body
    pillow = rounded_box(prefix + '_wrapper_pillow', loc=(0, 0.15, 0), size=(1.58, 0.42, 1.74), radius=0.40, mat=wrap_mat, segments=8)
    # pleated fan wrapper ends
    left = fan_mesh(prefix + '_fan_left', -1, wrap_mat)
    right = fan_mesh(prefix + '_fan_right', 1, wrap_mat)
    # central candy body in front
    CANDY_BUILDERS[color](prefix + '_body', color=color, scale=0.58, loc=(0, -0.25, 0))
    # gathered tie bands at left/right pinch
    for sx in (-1, 1):
        rounded_box(prefix + f'_tie_{sx}', loc=(sx * 0.72, -0.10, 0), size=(0.13, 0.20, 0.98), radius=0.055, mat=tie_mat, segments=5)
        small = uv_sphere(prefix + f'_knot_{sx}', loc=(sx * 0.72, -0.22, 0), scale=(0.16, 0.12, 0.22), mat=gold_mat, segments=32, rings=16)
        # twist ridges on the fan
        pts = []
        for k in range(6):
            t = k / 5.0
            x = sx * (0.82 + 0.24 * t)
            z = 0.0
            y = -0.04 - 0.08 * t
            pts.append((x, y, z))
        curve_tube(prefix + f'_fold_seam_{sx}', pts, radius=0.016, mat=gold_mat, resolution=8, bevel_res=2)
    # subtle wrapper corner folds top/bottom on pillow
    for sz in (-1, 1):
        pts = [(-0.52, -0.09, sz * 0.82), (0.0, -0.13, sz * 0.93), (0.52, -0.09, sz * 0.82)]
        curve_tube(prefix + f'_edge_seam_{sz}', pts, radius=0.018, mat=tie_mat, resolution=10, bevel_res=2)
    return pillow

def rounded_rect_loop(hw, hh, r, y=-0.1, z0=0.0, arc_steps=6):
    pts = []
    # corners: top-right, top-left, bottom-left, bottom-right, CCW in XZ
    corners = [
        (hw - r, z0 + hh - r, 0.0, pi / 2.0),
        (-hw + r, z0 + hh - r, pi / 2.0, pi),
        (-hw + r, z0 - hh + r, pi, 3.0 * pi / 2.0),
        (hw - r, z0 - hh + r, 3.0 * pi / 2.0, 2.0 * pi),
    ]
    for cx, cz, a0, a1 in corners:
        for i in range(arc_steps + 1):
            a = a0 + (a1 - a0) * i / arc_steps
            pts.append((cx + r * cos(a), y, cz + r * sin(a)))
    return pts

def spiral_points(radius_max, turns=2.2, start_radius=0.06, y=-0.1, steps=80, y_wave=0.0, phase=0.0, z0=0.0):
    pts = []
    for i in range(steps):
        t = i / (steps - 1)
        a = phase + t * turns * 2.0 * pi
        r = start_radius + (radius_max - start_radius) * (t ** 0.9)
        pts.append((r * cos(a), y + y_wave * sin(t * turns * pi * 1.5 + phase), z0 + r * sin(a)))
    return pts

def make_frosting(prefix, layer_count):
    cream = make_material(prefix + '_cream', '#FFF0D8', **material_kwargs('frosting'))
    pipe = make_material(prefix + '_pipe', '#F4D3A8', roughness=0.42, coat=0.14, coat_roughness=0.18, subsurface=0.12, bump_strength=0.05, bump_scale=18.0)
    pearl = make_material(prefix + '_pearl', '#E7B37B', roughness=0.26, coat=0.35, coat_roughness=0.08, bump_strength=0.02)
    footprint = 2.25
    # base outer slab
    front_ys = []
    for i in range(layer_count):
        size = footprint - 0.25 * i
        depth = 0.40 + 0.06 * i
        ycenter = -0.13 * i
        mat = cream if i % 2 == 0 else pipe
        rounded_box(prefix + f'_layer_{i}', loc=(0, ycenter, 0), size=(size, depth, size), radius=0.34 - 0.035 * i, mat=mat, segments=7)
        front_y = ycenter - depth / 2.0
        front_ys.append(front_y)
        hw = size / 2.0 - 0.14
        loop = rounded_rect_loop(hw, hw, max(0.12, 0.24 - 0.025 * i), y=front_y - 0.008, arc_steps=7)
        curve_tube(prefix + f'_piped_border_{i}', loop, radius=0.085, mat=pipe, cyclic=True, resolution=6, bevel_res=4, smooth=False)
        # little corner pearls on each layer for extra piped structure
        if i >= 1:
            for cx, cz in ((hw - 0.02, hw - 0.02), (-hw + 0.02, hw - 0.02), (-hw + 0.02, -hw + 0.02), (hw - 0.02, -hw + 0.02)):
                uv_sphere(prefix + f'_pearl_{i}_{cx:.2f}_{cz:.2f}', loc=(cx, front_y - 0.10, cz), scale=(0.10, 0.085, 0.10), mat=pearl, segments=24, rings=12)
    # center piped rosette on the innermost layer
    inner_half = (footprint - 0.25 * (layer_count - 1)) / 2.0
    rosette_r = max(0.26, inner_half * 0.56)
    front = front_ys[-1] - 0.055
    spiral = spiral_points(rosette_r, turns=2.25, start_radius=0.045, y=front, steps=75)
    curve_tube(prefix + '_rosette', spiral, radius=0.085, mat=pipe, cyclic=False, resolution=6, bevel_res=4, smooth=False)
    uv_sphere(prefix + '_rosette_center', loc=(0, front - 0.08, 0), scale=(0.12, 0.10, 0.12), mat=pearl, segments=28, rings=14)
    return None

def make_jelly(prefix, state):
    if state == 1:
        gel = make_material(prefix + '_gel', '#C6F8FF', roughness=0.07, coat=0.55, coat_roughness=0.025, transmission=0.55, ior=1.34, alpha=0.40, blend=True, specular=0.75, bump_strength=0.008, emission_hex='#BFF5FF', emission_strength=0.06)
        edge = make_material(prefix + '_edge', '#DFFBFF', roughness=0.08, coat=0.5, coat_roughness=0.03, alpha=0.80, blend=True, specular=0.7, transmission=0.25)
        depth = 0.16
        edge_r = 0.075
        inset = 0.13
    else:
        gel = make_material(prefix + '_gel', '#A8F0FF', roughness=0.06, coat=0.6, coat_roughness=0.025, transmission=0.58, ior=1.34, alpha=0.55, blend=True, specular=0.78, bump_strength=0.008, emission_hex='#A6EEFF', emission_strength=0.08)
        edge = make_material(prefix + '_edge', '#E8FDFF', roughness=0.07, coat=0.55, coat_roughness=0.03, alpha=0.90, blend=True, specular=0.75, transmission=0.2)
        depth = 0.32
        edge_r = 0.105
        inset = 0.15
    rounded_box(prefix + '_gel_tile', loc=(0, 0, 0), size=(2.26, depth, 2.26), radius=0.34, mat=gel, segments=8)
    outer = rounded_rect_loop(1.13 - inset, 1.13 - inset, 0.25, y=-depth / 2.0 - 0.02, arc_steps=8)
    curve_tube(prefix + '_gel_edge', outer, radius=edge_r, mat=edge, cyclic=True, resolution=8, bevel_res=4, smooth=False)
    # inner bright bevel for depth
    inner = rounded_rect_loop(1.13 - inset - 0.18, 1.13 - inset - 0.18, 0.20, y=-depth / 2.0 - 0.03, arc_steps=8)
    curve_tube(prefix + '_gel_inner', inner, radius=0.032 if state == 1 else 0.05, mat=edge, cyclic=True, resolution=6, bevel_res=3, smooth=False)
    # two curved glossy highlights toward upper left
    curve_tube(prefix + '_gloss_top', [(-0.72, -depth / 2.0 - 0.09, 0.70), (-0.35, -depth / 2.0 - 0.11, 0.90), (0.05, -depth / 2.0 - 0.10, 0.94)], radius=0.055 if state == 1 else 0.075, mat=edge, resolution=10, bevel_res=3)
    if state == 2:
        curve_tube(prefix + '_gloss_low', [(0.42, -depth / 2.0 - 0.10, -0.88), (0.75, -depth / 2.0 - 0.09, -0.72), (0.92, -depth / 2.0 - 0.08, -0.45)], radius=0.04, mat=edge, resolution=10, bevel_res=3)
    return None

def make_chocolate(prefix):
    choc = make_material(prefix + '_milk', '#6A3B24', **material_kwargs('chocolate'))
    emboss = make_material(prefix + '_emboss', '#7E4A2E', roughness=0.24, coat=0.35, coat_roughness=0.09, bump_strength=0.025)
    base = rounded_box(prefix + '_base', loc=(0, 0, 0), size=(2.25, 0.48, 2.25), radius=0.18, mat=choc, segments=6)
    top = rounded_box(prefix + '_raised', loc=(0, -0.27, 0), size=(1.86, 0.17, 1.86), radius=0.13, mat=choc, segments=6)
    # embossed original cocoa swirl and tiny leaves
    swirl = spiral_points(0.48, turns=1.7, start_radius=0.06, y=-0.375, steps=50, z0=0.0)
    curve_tube(prefix + '_emboss_swirl', swirl, radius=0.045, mat=emboss, resolution=6, bevel_res=3, smooth=False)
    for sx in (-1, 1):
        pts = [(sx * 0.62, -0.375, 0.12), (sx * 0.84, -0.375, 0.30), (sx * 0.66, -0.375, 0.52)]
        curve_tube(prefix + f'_emboss_leaf_{sx}', pts, radius=0.04, mat=emboss, resolution=8, bevel_res=3)
    # tiny center pearl
    uv_sphere(prefix + '_emboss_center', loc=(0, -0.39, 0), scale=(0.10, 0.07, 0.10), mat=emboss, segments=24, rings=12)
    return base

def make_licorice_swirl(prefix):
    dark = make_material(prefix + '_dark', '#1D1A21', **material_kwargs('licorice'))
    pts = spiral_points(1.01, turns=2.35, start_radius=0.10, y=-0.04, steps=110, y_wave=0.16, phase=0.4)
    tube = curve_tube(prefix + '_rope', pts, radius=0.155, mat=dark, resolution=8, bevel_res=5, smooth=False)
    # small sugar sheen highlights on rope not necessary; add end cap
    end = pts[-1]
    uv_sphere(prefix + '_end', loc=(end[0], end[1], end[2]), scale=(0.155, 0.155, 0.155), mat=dark, segments=28, rings=14)
    return tube

def make_lock_overlay(prefix, layers):
    dark = make_material(prefix + '_rope', '#201B25', roughness=0.3, coat=0.42, coat_roughness=0.08, bump_strength=0.03, bump_scale=28.0)
    highlight = make_material(prefix + '_sheen', '#3C3544', roughness=0.22, coat=0.5, coat_roughness=0.06)
    # diagonal ropes across cell (X)
    for i, sign in enumerate((-1, 1)):
        pts = [(-0.92, -0.05, sign * 0.86), (-0.45, -0.10, sign * 0.34), (0.0, -0.14, 0.0), (0.45, -0.10, -sign * 0.34), (0.92, -0.05, -sign * 0.86)]
        curve_tube(prefix + f'_diag_{i}', pts, radius=0.125 if layers == 1 else 0.13, mat=dark, resolution=12, bevel_res=4)
    if layers == 2:
        # second protective layer: curved horizontal + vertical ropes and central knot
        for i, pts in enumerate([
            [(-0.94, -0.08, 0.0), (-0.42, -0.16, 0.25), (0.0, -0.19, 0.0), (0.42, -0.16, -0.25), (0.94, -0.08, 0.0)],
            [(0.0, -0.08, 0.94), (-0.25, -0.16, 0.42), (0.0, -0.19, 0.0), (0.25, -0.16, -0.42), (0.0, -0.08, -0.94)],
        ]):
            curve_tube(prefix + f'_cross_{i}', pts, radius=0.118, mat=dark, resolution=12, bevel_res=4)
        # knotted center wrap
        torus(prefix + '_knot', loc=(0, -0.24, 0), major=0.28, minor=0.115, mat=dark, scale=(1, 1.0, 1))
        uv_sphere(prefix + '_knot_core', loc=(0, -0.30, 0), scale=(0.19, 0.10, 0.19), mat=highlight, segments=28, rings=14)
    # rope highlights small curves along diagonals for rubbery depth
    for i, sign in enumerate((-1, 1)):
        pts = [(-0.72, -0.17, sign * 0.68), (-0.32, -0.20, sign * 0.25), (0.0, -0.22, 0.0)]
        curve_tube(prefix + f'_sheen_{i}', pts, radius=0.028, mat=highlight, resolution=10, bevel_res=2)
    return None

def fish_body_shape(x, y, z):
    # body facing right, tapered toward tail (left)
    t = (x + 1.0) * 0.5
    zfactor = 0.70 + 0.10 * t
    yfactor = 0.52 + 0.08 * t
    x2 = x * 0.93
    # slightly raise nose
    z2 = z * zfactor + 0.02 * t
    return (x2, y * yfactor, z2)

def make_fish(prefix, color):
    mat = make_material(prefix + '_gummy', PALETTE[color], **material_kwargs('gummy'))
    dark = make_material(prefix + '_eye_dark', '#231A26', roughness=0.12, coat=0.55)
    white = make_material(prefix + '_eye_white', '#FFFDF5', roughness=0.15, coat=0.45)
    body = deformed_sphere(prefix + '_body', fish_body_shape, mat, segments=64, rings=32)
    # tail fin (rounded V-shaped gummy)
    tail_pts = [(-0.74, 0.0), (-0.77, 0.30), (-1.28, 0.62), (-1.16, 0.24), (-1.32, 0.0),
                (-1.16, -0.24), (-1.28, -0.62), (-0.77, -0.30)]
    tail = prism_polygon(prefix + '_tail', tail_pts, depth=0.20, mat=mat, loc=(0, 0.02, 0), bevel=0.11, segments=6, smooth=True)
    # dorsal fin
    dorsal_pts = [(-0.36, 0.48), (-0.06, 0.92), (0.30, 0.62), (0.08, 0.55)]
    dorsal = prism_polygon(prefix + '_dorsal', dorsal_pts, depth=0.16, mat=mat, loc=(0, 0.02, 0), bevel=0.09, segments=5, smooth=True)
    # ventral/pectoral fin
    ventral_pts = [(-0.28, -0.58), (-0.52, -0.78), (-0.08, -0.86), (0.10, -0.64)]
    ventral = prism_polygon(prefix + '_ventral', ventral_pts, depth=0.16, mat=mat, loc=(0, 0.02, 0), bevel=0.09, segments=5, smooth=True)
    # small side fin
    side_pts = [(-0.18, -0.05), (-0.42, -0.34), (-0.20, -0.44), (0.02, -0.20)]
    side = prism_polygon(prefix + '_side_fin', side_pts, depth=0.10, mat=mat, loc=(0, -0.42, 0), bevel=0.06, segments=5, smooth=True)
    # lips / smile subtle
    # eye on visible front/right
    uv_sphere(prefix + '_eye_white', loc=(0.60, -0.43, 0.16), scale=(0.15, 0.075, 0.15), mat=white, segments=32, rings=16)
    uv_sphere(prefix + '_eye_pupil', loc=(0.65, -0.492, 0.17), scale=(0.082, 0.042, 0.082), mat=dark, segments=32, rings=16)
    uv_sphere(prefix + '_eye_glint', loc=(0.69, -0.525, 0.21), scale=(0.024, 0.014, 0.024), mat=white, segments=16, rings=8)
    # mouth groove
    curve_tube(prefix + '_mouth', [(0.78, -0.37, -0.12), (0.88, -0.28, -0.18), (0.83, -0.34, -0.25)], radius=0.018, mat=dark, resolution=8, bevel_res=2)
    return body

def make_color_bomb(prefix='candy-color-bomb', scale=1.0, loc=(0, 0, 0), decorations=34):
    choc_mat = make_material(prefix + '_choc', '#3A1D13', **material_kwargs('chocolate'))
    sphere = uv_sphere(prefix + '_sphere', loc=loc, scale=(1.04 * scale, 0.92 * scale, 1.04 * scale), mat=choc_mat, segments=64, rings=32)
    rng = random.Random(4271)
    chosen = []
    tries = 0
    while len(chosen) < decorations and tries < 6000:
        tries += 1
        z = rng.uniform(-0.88, 0.88)
        phi = rng.uniform(-pi * 0.94, pi * 0.94)
        r_xy = sqrt(max(0.0, 1.0 - z * z))
        x = r_xy * sin(phi)
        y = -r_xy * cos(phi)
        if y > -0.15:
            continue
        if any((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2 < 0.16 ** 2 for cx, cy, cz in chosen):
            continue
        chosen.append((x, y, z))
    mats = []
    for color in COLORS:
        mats.append(make_material(prefix + f'_{color}_sugar', PALETTE[color], roughness=0.16, coat=0.58, coat_roughness=0.03, specular=0.6, bump_strength=0.01))
    gold_mat = make_material(prefix + '_sprinkle_cream', CREAM, roughness=0.2, coat=0.45)
    mats.append(gold_mat)
    for i, (x, y, z) in enumerate(chosen):
        px = loc[0] + x * 1.04 * scale
        py = loc[1] + y * 0.92 * scale
        pz = loc[2] + z * 1.04 * scale
        normal = Vector((x / 1.04, y / 0.92, z / 1.04)).normalized()
        pos = Vector((px, py, pz)) + normal * (0.04 * scale)
        mat = mats[i % len(mats)]
        shape = i % 3
        if shape == 0:
            obj = uv_sphere(prefix + f'_deco_{i}', loc=pos, scale=(0.115 * scale, 0.085 * scale, 0.115 * scale), mat=mat, segments=24, rings=12)
        elif shape == 1:
            obj = cylinder(prefix + f'_deco_{i}', loc=pos, radius=0.075 * scale, depth=0.22 * scale, mat=mat, vertices=20, bevel=0.045 * scale, segments=3)
            obj.rotation_mode = 'QUATERNION'
            tangent = normal.cross(Vector((0.3, 0.5, 0.8))).normalized()
            obj.rotation_quaternion = tangent.to_track_quat('Z', 'Y')
        else:
            # small sugar flower / drop
            obj = deformed_sphere(prefix + f'_deco_{i}', lambda x, y, z: (x * 0.13 * scale, y * 0.075 * scale, z * 0.13 * scale), mat, loc=pos, segments=20, rings=10)
    return sphere
def cone(name, loc=(0, 0, 0), radius1=0.5, radius2=0.05, depth=1.0, mat=None, vertices=32, rotation=(0, 0, 0), bevel=0.02, segments=3):
    bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=radius1, radius2=radius2, depth=depth, location=loc, rotation=rotation)
    obj = bpy.context.object
    obj.name = name
    if bevel > 0:
        add_bevel(obj, bevel, segments)
    shade_smooth(obj)
    if mat:
        link_mat(obj, mat)
    return obj

def group_transform(prefix, scale=1.0, rotation_y=0.0, loc=(0, 0, 0)):
    empty = bpy.data.objects.new('GROUP_' + prefix, None)
    bpy.context.collection.objects.link(empty)
    for obj in list(bpy.data.objects):
        if obj is empty or obj.get('persistent') or obj.parent is not None:
            continue
        if obj.name.startswith(prefix):
            obj.parent = empty
    empty.scale = (scale, scale, scale)
    empty.rotation_mode = 'XYZ'
    empty.rotation_euler = (0.0, rotation_y, 0.0)
    empty.location = loc
    bpy.context.view_layer.update()
    return empty

def arrow_head_xz(center, angle, length=0.36, width=0.30, mat=None, y=-0.1, depth=0.16, bevel=0.04):
    cx, cz = center
    dx, dz = cos(angle), sin(angle)
    px, pz = -dz, dx
    tip = (cx + dx * length * 0.55, cz + dz * length * 0.55)
    b1 = (cx - dx * length * 0.45 + px * width * 0.5, cz - dz * length * 0.45 + pz * width * 0.5)
    b2 = (cx - dx * length * 0.45 - px * width * 0.5, cz - dz * length * 0.45 - pz * width * 0.5)
    return prism_polygon('arrow_head', [tip, b1, b2], depth=depth, mat=mat, loc=(0, y, 0), bevel=bevel, segments=4, smooth=True)

def make_board_tile(prefix='board-tile'):
    base_mat = make_material(prefix + '_base', '#5D5975', roughness=0.45, coat=0.2, coat_roughness=0.18, specular=0.42, bump_strength=0.045, bump_scale=20.0)
    rim_mat = make_material(prefix + '_rim', '#7A7596', roughness=0.34, coat=0.32, coat_roughness=0.12, specular=0.52, bump_strength=0.035, bump_scale=24.0)
    rounded_box(prefix + '_base', loc=(0, 0, 0), size=(2.30, 0.24, 2.30), radius=0.24, mat=base_mat, segments=8)
    loop = rounded_rect_loop(1.035, 1.035, 0.22, y=-0.145, arc_steps=9)
    curve_tube(prefix + '_rim', loop, radius=0.075, mat=rim_mat, cyclic=True, resolution=8, bevel_res=4, smooth=False)
    inner = rounded_rect_loop(0.89, 0.89, 0.17, y=-0.142, arc_steps=8)
    curve_tube(prefix + '_inner_rim', inner, radius=0.022, mat=rim_mat, cyclic=True, resolution=6, bevel_res=2, smooth=False)
    return None

def make_board_selection(prefix='board-selection'):
    glow = make_material(prefix + '_glow', '#EAFFFF', roughness=0.12, coat=0.5, coat_roughness=0.04, emission_hex='#98F5FF', emission_strength=1.7, bump_strength=0.0)
    inner = make_material(prefix + '_inner', '#FFFFFF', roughness=0.2, coat=0.45, emission_hex='#CFFBFF', emission_strength=1.2, bump_strength=0.0)
    loop = rounded_rect_loop(0.97, 0.97, 0.25, y=-0.10, arc_steps=10)
    curve_tube(prefix + '_frame', loop, radius=0.072, mat=glow, cyclic=True, resolution=8, bevel_res=4, smooth=False)
    loop2 = rounded_rect_loop(0.86, 0.86, 0.21, y=-0.06, arc_steps=10)
    curve_tube(prefix + '_inner_frame', loop2, radius=0.028, mat=inner, cyclic=True, resolution=6, bevel_res=2, smooth=False)
    for sx in (-1, 1):
        for sz in (-1, 1):
            uv_sphere(prefix + f'_glint_{sx}_{sz}', loc=(sx * 0.98, -0.10, sz * 0.98), scale=(0.065, 0.055, 0.065), mat=inner, segments=24, rings=12)
    return None

def make_board_dispenser(prefix='board-dispenser'):
    pink = make_material(prefix + '_pink', '#F25A97', **material_kwargs('sugar'))
    cream = make_material(prefix + '_cream', CREAM, **material_kwargs('sugar'))
    gold = make_material(prefix + '_gold', '#F1BE51', roughness=0.19, coat=0.45, coat_roughness=0.06, metallic=0.55, bump_strength=0.015)
    arch_pts = [(-0.80, -0.02, -0.50), (-0.80, -0.02, 0.16), (-0.68, -0.04, 0.52), (-0.42, -0.05, 0.79), (0.0, -0.05, 0.91), (0.42, -0.05, 0.79), (0.68, -0.04, 0.52), (0.80, -0.02, 0.16), (0.80, -0.02, -0.50)]
    curve_tube(prefix + '_arch', arch_pts, radius=0.155, mat=pink, resolution=14, bevel_res=5)
    for sx in (-1, 1):
        uv_sphere(prefix + f'_cap_{sx}', loc=(sx * 0.80, -0.03, -0.52), scale=(0.20, 0.18, 0.15), mat=cream, segments=32, rings=16)
        uv_sphere(prefix + f'_bead_{sx}', loc=(sx * 0.71, -0.18, 0.55), scale=(0.08, 0.07, 0.08), mat=gold, segments=24, rings=12)
    # downward arrow: cream/gold shaft + arrowhead
    rounded_box(prefix + '_shaft', loc=(0, -0.09, 0.18), size=(0.22, 0.22, 0.72), radius=0.09, mat=cream, segments=5)
    arrow_pts = [(-0.36, -0.16), (0.36, -0.16), (0.0, -0.68)]
    prism_polygon(prefix + '_arrowhead', arrow_pts, depth=0.22, mat=gold, loc=(0, -0.08, 0), bevel=0.07, segments=5, smooth=True)
    # little sugar pearls at arch crown
    for x, z in ((-0.18, 0.92), (0.0, 1.02), (0.18, 0.92)):
        uv_sphere(prefix + f'_crown_{x}', loc=(x, -0.10, z), scale=(0.06, 0.055, 0.06), mat=cream, segments=20, rings=10)
    return None

def make_board_portal(prefix, kind):
    if kind == 'entrance':
        ring_col = '#42BDEB'; glow_col = '#9DEBFF'; arrow_col = '#1E86B8'
    else:
        ring_col = '#FF8B5A'; glow_col = '#FFC69D'; arrow_col = '#D75B33'
    ring_mat = make_material(prefix + '_ring', ring_col, roughness=0.16, coat=0.55, coat_roughness=0.04, emission_hex=glow_col, emission_strength=0.55, bump_strength=0.0)
    arrow_mat = make_material(prefix + '_arrow', arrow_col, roughness=0.18, coat=0.48, coat_roughness=0.05, emission_hex=glow_col, emission_strength=0.30, bump_strength=0.0)
    bead_mat = make_material(prefix + '_bead', CREAM, roughness=0.2, coat=0.5, bump_strength=0.01)
    torus(prefix + '_ring', loc=(0, 0, 0), major=0.88, minor=0.13, mat=ring_mat, rotation=(pi / 2, 0, 0))
    # 4 gem beads on diagonal points keep the interior clear
    for a in (pi / 4, 3 * pi / 4, 5 * pi / 4, 7 * pi / 4):
        uv_sphere(prefix + f'_bead_{a:.2f}', loc=(0.88 * cos(a), -0.10, 0.88 * sin(a)), scale=(0.07, 0.065, 0.07), mat=bead_mat, segments=24, rings=12)
    # directional arrow mounted on the top rim; center remains transparent for the occupant
    if kind == 'entrance':
        pts = [(-0.22, 0.13), (0.22, 0.13), (0.0, -0.17)]
    else:
        pts = [(-0.22, -0.13), (0.22, -0.13), (0.0, 0.17)]
    prism_polygon(prefix + '_arrow_head', pts, depth=0.18, mat=arrow_mat, loc=(0, -0.10, 1.10), bevel=0.05, segments=4, smooth=True)
    return None

def make_booster_hammer(prefix='booster-hammer'):
    pink = make_material(prefix + '_pink', '#F45AB8', roughness=0.13, coat=0.55, coat_roughness=0.035,
                         specular=0.68, bump_strength=0.012, bump_scale=30.0)
    seam = make_material(prefix + '_seam', '#C92B91', roughness=0.2, coat=0.35, coat_roughness=0.06)
    cream = make_material(prefix + '_stick', '#FFF0D4', roughness=0.18, coat=0.45, coat_roughness=0.06,
                          specular=0.55, bump_strength=0.012)
    gold = make_material(prefix + '_gold', '#E7B64C', roughness=0.18, coat=0.42, coat_roughness=0.06,
                         metallic=0.55, bump_strength=0.012)
    hx, hz = -0.16, 0.34
    uv_sphere(prefix + '_head', loc=(hx, 0.0, hz), scale=(0.98, 0.56, 0.98), mat=pink, segments=72, rings=40)
    seam_pts = []
    for i in range(-12, 13):
        t = i / 12.0
        dx = t * 0.76
        dz = -t * 0.68
        y = -0.56 * sqrt(max(0.08, 1.0 - dx * dx - dz * dz)) - 0.018
        seam_pts.append((hx + dx, y, hz + dz))
    curve_tube(prefix + '_seam', seam_pts, radius=0.022, mat=seam, resolution=12, bevel_res=3)
    angle = math.radians(-32)
    direction = (sin(-angle), 0.0, -cos(angle))
    top = (hx + 0.56, 0.0, hz - 0.70)
    length = 0.78
    center = (top[0] + direction[0] * length * 0.5, 0.0, top[2] + direction[2] * length * 0.5)
    cylinder(prefix + '_stick', loc=center, radius=0.105, depth=length, mat=cream, vertices=40,
             rotation=(0.0, angle, 0.0), bevel=0.06, segments=5)
    end = (top[0] + direction[0] * length, 0.0, top[2] + direction[2] * length)
    uv_sphere(prefix + '_stick_cap', loc=end, scale=(0.12, 0.11, 0.12), mat=gold, segments=24, rings=12)
    cylinder(prefix + '_stick_collar', loc=(top[0] + direction[0] * 0.05, 0.0, top[2] + direction[2] * 0.05),
             radius=0.145, depth=0.10, mat=gold, vertices=40, rotation=(0.0, angle, 0.0), bevel=0.035, segments=4)
    group_transform(prefix, scale=1.0, rotation_y=math.radians(-8), loc=(0.0, 0.0, 0.0))
    return None

def make_booster_free_switch(prefix='booster-free-switch'):
    gummy = make_material(prefix + '_gummy', '#E83C4B', **material_kwargs('gummy'))
    palm = uv_sphere(prefix + '_palm', loc=(0.0, 0.0, -0.16), scale=(0.58, 0.40, 0.66), mat=gummy, segments=48, rings=24)
    objs = [palm]
    finger_defs = [(-0.42, 0.82, -0.12), (-0.14, 1.02, -0.04), (0.14, 0.98, 0.05), (0.42, 0.78, 0.17)]
    for i, (x, top, bend) in enumerate(finger_defs):
        c, a, b = capsule(prefix + f'_finger_{i}', (x, 0.0, 0.18), (x + bend, 0.0, top), 0.142, gummy, vertices=32)
        objs.extend([c, a, b])
    c, a, b = capsule(prefix + '_thumb', (-0.36, 0.0, -0.10), (-0.98, 0.0, 0.43), 0.17, gummy, vertices=32)
    objs.extend([c, a, b])
    joined = join_objects(objs, prefix + '_hand_joined')
    remesh_voxel(joined, voxel_size=0.045, smooth_iterations=2)
    group_transform(prefix, scale=1.0, rotation_y=math.radians(-6), loc=(0.0, 0.0, 0.0))
    return None

def make_booster_stripe_brush(prefix='booster-stripe-brush'):
    red = make_material(prefix + '_red', '#E21F1F', roughness=0.15, coat=0.50, coat_roughness=0.04,
                        specular=0.60, bump_strength=0.012, bump_scale=32.0)
    silver = make_material(prefix + '_silver', '#D9DCE8', roughness=0.21, coat=0.30, coat_roughness=0.06,
                           metallic=0.82, bump_strength=0.012)
    handle_pts = [
        (-0.58, -0.08), (-0.50, -0.27), (-0.25, -0.44), (-0.17, -0.72),
        (-0.25, -1.01), (-0.33, -1.28), (-0.25, -1.49), (-0.08, -1.60),
        (0.08, -1.60), (0.25, -1.49), (0.33, -1.28), (0.25, -1.01),
        (0.17, -0.72), (0.25, -0.44), (0.50, -0.27), (0.58, -0.08),
    ]
    prism_polygon(prefix + '_handle', handle_pts, depth=0.46, mat=red, loc=(0.0, 0.0, 0.0),
                  bevel=0.11, segments=6, smooth=True)
    rounded_box(prefix + '_ferrule', loc=(0.0, -0.02, 0.04), size=(1.50, 0.52, 0.26), radius=0.08, mat=silver, segments=7)
    rounded_box(prefix + '_ferrule_lip', loc=(0.0, -0.03, -0.12), size=(1.58, 0.58, 0.14), radius=0.06, mat=silver, segments=6)
    columns = [PALETTE['red'], PALETTE['orange'], PALETTE['yellow'], PALETTE['green'], PALETTE['blue'], PALETTE['purple'], '#E83FB3']
    n_cols = len(columns)
    span = 1.34
    col_w = span / n_cols
    for i, col in enumerate(columns):
        mat = make_material(prefix + f'_bristle_{i}', col, **material_kwargs('sugar'))
        height = 0.66 + 0.045 * sin(i * 1.13)
        x = -span * 0.5 + (i + 0.5) * col_w
        rounded_box(prefix + f'_bristle_col_{i}', loc=(x, -0.02, 0.30 + height * 0.5),
                    size=(col_w - 0.016, 0.44, height), radius=0.035, mat=mat, segments=4)
    straw = make_material(prefix + '_straw', '#EB9454', roughness=0.24, coat=0.30, coat_roughness=0.08,
                          specular=0.45, bump_strength=0.02)
    for i in range(21):
        x = -0.62 + 1.24 * i / 20
        wave = 0.045 * sin(i * 0.72)
        cylinder(prefix + f'_straw_{i}', loc=(x, -0.035, 0.20 + wave),
                 radius=0.030, depth=0.36, mat=straw, vertices=18, bevel=0.008, segments=2)
    group_transform(prefix, scale=1.0, rotation_y=0.0, loc=(0.0, 0.0, 0.0))
    return None

def make_booster_extra_moves(prefix='booster-extra-moves'):
    pink = make_material(prefix + '_pink', '#EE4AC4', roughness=0.14, coat=0.52, coat_roughness=0.04,
                         specular=0.65, bump_strength=0.012, bump_scale=32.0)
    cream = make_material(prefix + '_cream', '#FFF4DD', **material_kwargs('sugar'))
    silver = make_material(prefix + '_silver', '#C8C6D2', roughness=0.23, coat=0.32, coat_roughness=0.06,
                           metallic=0.62, bump_strength=0.012)
    dark = make_material(prefix + '_key', '#4B4348', roughness=0.24, coat=0.34, coat_roughness=0.08,
                         specular=0.52, bump_strength=0.014)
    gold = make_material(prefix + '_gold', '#FFB52D', roughness=0.20, coat=0.42, coat_roughness=0.07,
                         specular=0.58, bump_strength=0.014)
    outline = make_material(prefix + '_outline', '#8A320E', roughness=0.26, coat=0.25)
    # Glossy pink stopwatch body, offset from the dial for an asymmetric outline.
    uv_sphere(prefix + '_body', loc=(0.12, 0.0, 0.18), scale=(0.93, 0.56, 0.95), mat=pink, segments=64, rings=32)
    cylinder(prefix + '_dial', loc=(-0.16, -0.34, -0.28), radius=0.62, depth=0.14, mat=cream,
             vertices=72, rotation=(pi / 2.0, 0.0, 0.0), bevel=0.06, segments=6)
    torus(prefix + '_dial_rim', loc=(-0.16, -0.43, -0.28), major=0.62, minor=0.035, mat=silver,
          rotation=(pi / 2.0, 0.0, 0.0))
    prism_polygon(prefix + '_dial_hand',
                  [(-0.24, -0.20), (-0.10, -0.20), (-0.10, -0.44), (-0.17, -0.52), (-0.24, -0.44)],
                  depth=0.05, mat=dark, loc=(0.0, -0.44, 0.0), bevel=0.01, segments=2, smooth=False)
    # Winding key protruding from the upper-right shoulder.
    key_dir = (sin(math.radians(48)), 0.0, cos(math.radians(48)))
    key_base = (0.48, 0.0, 0.64)
    key_len = 0.62
    key_mid = (key_base[0] + key_dir[0] * key_len * 0.5, 0.0, key_base[2] + key_dir[2] * key_len * 0.5)
    cylinder(prefix + '_key_shaft', loc=key_mid, radius=0.095, depth=key_len, mat=dark,
             vertices=36, rotation=(0.0, math.radians(48), 0.0), bevel=0.035, segments=4)
    key_tip = (key_base[0] + key_dir[0] * key_len, 0.0, key_base[2] + key_dir[2] * key_len)
    ring = uv_sphere(prefix + '_key_handle', loc=key_tip, scale=(0.25, 0.13, 0.17), mat=dark, segments=32, rings=16)
    ring.rotation_euler = (0.0, math.radians(48), 0.0)
    torus(prefix + '_key_collar', loc=key_base, major=0.17, minor=0.04, mat=dark,
          rotation=(pi / 2.0, math.radians(48), 0.0), scale=(1.0, 1.0, 1.0))
    # Raised +5 numeral with a dark backing outline.
    extruded_text(prefix + '_text_outline', '+5', size=1.22, loc=(-0.12, -0.44, -0.16),
                  mat=outline, extrude=0.08, bevel=0.02)
    extruded_text(prefix + '_text', '+5', size=1.10, loc=(-0.12, -0.50, -0.16),
                  mat=gold, extrude=0.10, bevel=0.025)
    return None

def make_booster_start_color_bomb(prefix='booster-start-color-bomb'):
    make_color_bomb(prefix, scale=1.02, loc=(0.0, 0.0, 0.0), decorations=42)
    return None

def make_booster_start_striped_wrapped(prefix='booster-start-striped-wrapped'):
    # Purple sealed packet upper-left, blue striped candy overlapping lower-right.
    film = make_material(prefix + '_film', lighten_hex(PALETTE['purple'], 0.24), roughness=0.10,
                         coat=0.62, coat_roughness=0.04, alpha=0.90, blend=True, specular=0.62,
                         transmission=0.10, bump_strength=0.014)
    seal = make_material(prefix + '_seal', lighten_hex(PALETTE['purple'], 0.12), roughness=0.14,
                         coat=0.45, coat_roughness=0.06, specular=0.50, bump_strength=0.012)
    rounded_box(prefix + '_wrap', loc=(-0.18, 0.12, 0.24), size=(1.20, 0.26, 1.04), radius=0.15,
                mat=film, rotation=(0.0, math.radians(-8), 0.0), segments=7)
    for sx in (-1, 1):
        rounded_box(prefix + f'_wrap_seal_{sx}', loc=(-0.18 + sx * 0.55, 0.04, 0.24),
                    size=(0.11, 0.32, 1.06), radius=0.06, mat=seal,
                    rotation=(0.0, math.radians(-8), 0.0), segments=5)
        for i in range(6):
            z = -0.18 + i * 0.17
            uv_sphere(prefix + f'_serration_{sx}_{i}', loc=(-0.18 + sx * 0.60, 0.02, z),
                      scale=(0.075, 0.22, 0.075), mat=seal, segments=16, rings=8)
    CANDY_BUILDERS['purple'](prefix + '_wrap_candy', color='purple', scale=0.40, loc=(-0.18, -0.20, 0.24))
    CANDY_BUILDERS['blue'](prefix + '_stripe', color='blue', stripes='horizontal', scale=0.58,
                           loc=(0.40, -0.22, -0.28))
    # Bold plus sign at lower-left, with dark backing for a readable silhouette.
    plus_dark = make_material(prefix + '_plus_dark', '#7A250A', roughness=0.24, coat=0.30)
    plus = make_material(prefix + '_plus', '#F7A928', roughness=0.18, coat=0.45, coat_roughness=0.06,
                         specular=0.58, bump_strength=0.012)
    for mat, y, scale in ((plus_dark, -0.42, 1.16), (plus, -0.50, 1.0)):
        rounded_box(prefix + f'_plus_v_{scale}', loc=(-0.46, y, -0.52), size=(0.24 * scale, 0.22, 0.82 * scale),
                    radius=0.09, mat=mat, segments=5)
        rounded_box(prefix + f'_plus_h_{scale}', loc=(-0.46, y, -0.42), size=(0.82 * scale, 0.22, 0.24 * scale),
                    radius=0.09, mat=mat, segments=5)
    group_transform(prefix, scale=1.0, rotation_y=math.radians(-5), loc=(0.0, 0.0, 0.0))
    return None
def alpha_stop(pos, alpha):
    return (pos, (1.0, 1.0, 1.0, alpha))

def make_effect_sparkle(prefix='effect-sparkle'):
    glow = radial_material(prefix + '_glow', [alpha_stop(0.0, 0.95), alpha_stop(0.16, 0.7), alpha_stop(0.36, 0.28), alpha_stop(0.72, 0.05), alpha_stop(1.0, 0.0), alpha_stop(1.414, 0.0)], emission_color='#FFE7A3', emission_strength=2.5)
    glow_plane(prefix + '_glow_plane', glow, width=2.8, height=2.8, y=0.0)
    star_mat = make_material(prefix + '_star', '#FFF6D9', roughness=0.14, coat=0.4, coat_roughness=0.04, emission_hex='#FFF0B0', emission_strength=2.2, bump_strength=0.0)
    prism_polygon(prefix + '_star_a', sparkle_points(outer=1.06, inner=0.13, diagonal=0.28), depth=0.08, mat=star_mat, loc=(0, -0.12, 0), bevel=0.025, segments=4, smooth=True)
    return None

def make_effect_fragment(prefix='effect-fragment'):
    mat = make_material(prefix + '_shard', '#F6E9DC', roughness=0.15, coat=0.55, coat_roughness=0.04, transmission=0.12, alpha=0.95, blend=True, specular=0.68, subsurface=0.06, bump_strength=0.012)
    pts = [(-0.72, 0.10), (-0.38, 0.70), (0.05, 0.52), (0.34, 0.76), (0.76, 0.22), (0.54, -0.26), (0.66, -0.58), (0.06, -0.52), (-0.22, -0.74), (-0.52, -0.36)]
    obj = prism_polygon(prefix + '_shard_mesh', pts, depth=0.30, mat=mat, loc=(0, 0, 0), bevel=0.065, segments=4, smooth=True)
    obj.rotation_euler = (math.radians(10), math.radians(-14), math.radians(8))
    return None

def make_effect_beam(prefix='effect-beam'):
    glow = beam_material(prefix + '_glow', emission_color='#E4FAFF', emission_strength=3.1,
                         x_stops=[(0.0, 0.0), (0.10, 0.22), (0.30, 0.78), (0.43, 1.0), (0.5, 1.0), (0.57, 1.0), (0.70, 0.78), (0.90, 0.22), (1.0, 0.0)],
                         y_stops=[(0.0, 0.0), (0.18, 0.10), (0.36, 0.62), (0.5, 1.0), (0.64, 0.62), (0.82, 0.10), (1.0, 0.0)])
    glow_plane(prefix + '_beam_plane', glow, width=2.7, height=1.16, y=0.0)
    return None

def make_effect_shockwave(prefix='effect-shockwave'):
    glow = radial_material(prefix + '_glow', [alpha_stop(0.0, 0.0), alpha_stop(0.48, 0.0), alpha_stop(0.64, 0.15), alpha_stop(0.72, 0.82), alpha_stop(0.82, 0.66), alpha_stop(0.93, 0.16), alpha_stop(1.02, 0.0), alpha_stop(1.414, 0.0)], emission_color='#FFE8B2', emission_strength=2.9)
    glow_plane(prefix + '_glow_plane', glow, width=2.8, height=2.8, y=0.02)
    ring_mat = make_material(prefix + '_ring', '#FFF8E8', roughness=0.15, coat=0.4, emission_hex='#FFEFC4', emission_strength=2.3, bump_strength=0.0)
    torus(prefix + '_ring_mesh', loc=(0, -0.08, 0), major=0.98, minor=0.025, mat=ring_mat, rotation=(pi / 2, 0, 0))
    return None

def make_effect_electric_arc(prefix='effect-electric-arc'):
    core_mat = make_material(prefix + '_core', '#EAFBFF', roughness=0.12, coat=0.3, emission_hex='#D4F5FF', emission_strength=3.4, bump_strength=0.0)
    halo_mat = make_material(prefix + '_halo', '#A9E9FF', roughness=0.15, coat=0.2, alpha=0.22, blend=True, emission_hex='#8FDDFF', emission_strength=2.2, bump_strength=0.0)
    main_pts = [(-1.26, -0.10, -0.08), (-0.96, -0.04, 0.20), (-0.74, -0.08, -0.16), (-0.50, -0.03, 0.26), (-0.22, -0.07, -0.24), (0.04, -0.04, 0.20), (0.30, -0.08, -0.16), (0.58, -0.03, 0.24), (0.86, -0.07, -0.10), (1.20, -0.03, 0.12)]
    branches = [
        [(-0.50, -0.04, 0.26), (-0.42, -0.09, 0.48), (-0.64, -0.06, 0.62)],
        [(0.04, -0.05, 0.20), (0.18, -0.10, 0.44), (0.04, -0.06, 0.59)],
        [(0.58, -0.04, 0.24), (0.74, -0.09, 0.40), (0.66, -0.06, 0.58)],
    ]
    curve_tube(prefix + '_halo_main', main_pts, radius=0.09, mat=halo_mat, resolution=4, bevel_res=3, smooth=False)
    curve_tube(prefix + '_core_main', main_pts, radius=0.028, mat=core_mat, resolution=4, bevel_res=3, smooth=False)
    for i, pts in enumerate(branches):
        curve_tube(prefix + f'_halo_br_{i}', pts, radius=0.06, mat=halo_mat, resolution=4, bevel_res=2, smooth=False)
        curve_tube(prefix + f'_core_br_{i}', pts, radius=0.022, mat=core_mat, resolution=4, bevel_res=2, smooth=False)
    return None

def make_effect_fish_trail(prefix='effect-fish-trail'):
    glow = radial_material(prefix + '_glow', [alpha_stop(0.0, 0.32), alpha_stop(0.28, 0.28), alpha_stop(0.54, 0.10), alpha_stop(0.82, 0.0), alpha_stop(1.414, 0.0)], emission_color='#C8F7FF', emission_strength=1.6)
    glow_plane(prefix + '_glow_plane', glow, width=2.35, height=2.35, y=0.04)
    bubble_mat = make_material(prefix + '_bubble', '#DDFBFF', roughness=0.035, coat=0.7, coat_roughness=0.02, transmission=0.72, ior=1.22, alpha=0.30, blend=True, emission_hex='#CDF6FF', emission_strength=0.18, specular=0.85, bump_strength=0.0)
    uv_sphere(prefix + '_bubble', loc=(0, 0, 0), scale=(0.78, 0.74, 0.78), mat=bubble_mat, segments=64, rings=32)
    glint_mat = make_material(prefix + '_glint', '#FFFFFF', roughness=0.1, coat=0.4, emission_hex='#FFFFFF', emission_strength=1.5, bump_strength=0.0)
    uv_sphere(prefix + '_glint_a', loc=(-0.27, -0.70, 0.30), scale=(0.115, 0.055, 0.085), mat=glint_mat, segments=28, rings=14)
    uv_sphere(prefix + '_glint_b', loc=(0.18, -0.73, -0.30), scale=(0.05, 0.03, 0.075), mat=glint_mat, segments=24, rings=12)
    rim_pts = [(-0.52, -0.50, 0.45), (-0.34, -0.70, 0.60), (-0.08, -0.78, 0.65)]
    curve_tube(prefix + '_rim_glint', rim_pts, radius=0.035, mat=glint_mat, resolution=10, bevel_res=3)
    return None

def make_effect_armed_glow(prefix='effect-armed-glow'):
    glow = radial_material(prefix + '_glow', [alpha_stop(0.0, 0.02), alpha_stop(0.20, 0.03), alpha_stop(0.42, 0.30), alpha_stop(0.56, 0.84), alpha_stop(0.68, 0.58), alpha_stop(0.82, 0.20), alpha_stop(0.96, 0.0), alpha_stop(1.414, 0.0)], emission_color='#FFD66B', emission_strength=2.6)
    glow_plane(prefix + '_glow_plane', glow, width=2.8, height=2.8, y=0.0)
    ray_mat = make_material(prefix + '_ray', '#FFEAA7', roughness=0.14, coat=0.4, emission_hex='#FFE08A', emission_strength=2.2, bump_strength=0.0)
    for i in range(8):
        a = i * pi / 4 + pi / 8
        x = 1.03 * cos(a)
        z = 1.03 * sin(a)
        prism_polygon(prefix + f'_ray_{i}', sparkle_points(outer=0.11, inner=0.025, diagonal=0.04), depth=0.06, mat=ray_mat, loc=(x, -0.08, z), bevel=0.015, segments=3, smooth=True)
    return None
def ribbon_mesh(name, pts_xz, width, thickness, mat, y=-0.08, bevel=0.025):
    n = len(pts_xz)
    verts = []
    for i in range(n):
        if i == 0:
            tx, tz = pts_xz[1][0] - pts_xz[0][0], pts_xz[1][1] - pts_xz[0][1]
        elif i == n - 1:
            tx, tz = pts_xz[-1][0] - pts_xz[-2][0], pts_xz[-1][1] - pts_xz[-2][1]
        else:
            tx, tz = pts_xz[i + 1][0] - pts_xz[i - 1][0], pts_xz[i + 1][1] - pts_xz[i - 1][1]
        ln = max(1e-6, (tx * tx + tz * tz) ** 0.5)
        nx, nz = -tz / ln, tx / ln
        px, pz = pts_xz[i]
        lx, lz = px + nx * width / 2.0, pz + nz * width / 2.0
        rx, rz = px - nx * width / 2.0, pz - nz * width / 2.0
        verts.extend([(lx, y - thickness / 2.0, lz), (rx, y - thickness / 2.0, rz), (lx, y + thickness / 2.0, lz), (rx, y + thickness / 2.0, rz)])
    faces = []
    for i in range(n - 1):
        a = i * 4; b = (i + 1) * 4
        faces.extend([(a, a + 1, b + 1, b), (a + 2, b + 2, b + 3, a + 3), (a, b, b + 2, a + 2), (a + 1, a + 3, b + 3, b + 1)])
    faces.append((0, 2, 3, 1))
    faces.append(((n - 1) * 4, (n - 1) * 4 + 1, (n - 1) * 4 + 3, (n - 1) * 4 + 2))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    bm = bmesh.new(); bm.from_mesh(mesh); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(mesh); bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if bevel > 0:
        add_bevel(obj, bevel, 2)
    shade_smooth(obj)
    if mat:
        link_mat(obj, mat)
    return obj

def make_ui_star(prefix, filled):
    if filled:
        base_mat = make_material(prefix + '_gold', '#F2BD3D', roughness=0.15, coat=0.62, coat_roughness=0.035, emission_hex='#FFD76A', emission_strength=0.18, bump_strength=0.015)
        inner_mat = make_material(prefix + '_light', '#FFE58F', roughness=0.14, coat=0.58, coat_roughness=0.035, emission_hex='#FFF0B0', emission_strength=0.22, bump_strength=0.01)
    else:
        base_mat = make_material(prefix + '_empty_base', '#C9C1D8', roughness=0.46, coat=0.10, coat_roughness=0.25, specular=0.35, bump_strength=0.045, bump_scale=20.0)
        inner_mat = make_material(prefix + '_empty_inner', '#9F94B5', roughness=0.52, coat=0.06, coat_roughness=0.3, specular=0.3, bump_strength=0.03)
    pts = star_points(points=5, outer=1.10, inner=0.52, rotation=pi / 2)
    prism_polygon(prefix + '_star_base', pts, depth=0.30, mat=base_mat, loc=(0, 0, 0), bevel=0.10, segments=6, smooth=True)
    scale_inner = 0.64 if filled else 0.62
    inner_pts = [(x * scale_inner, z * scale_inner) for x, z in pts]
    prism_polygon(prefix + '_star_inner', inner_pts, depth=0.12, mat=inner_mat, loc=(0, -0.17 if filled else -0.13, 0), bevel=0.065, segments=5, smooth=True)
    if filled:
        glint_mat = make_material(prefix + '_glint', '#FFF8E6', roughness=0.1, coat=0.5, emission_hex='#FFFFFF', emission_strength=0.5, bump_strength=0.0)
        uv_sphere(prefix + '_glint', loc=(-0.40, -0.24, 0.38), scale=(0.11, 0.06, 0.075), mat=glint_mat, segments=24, rings=12)
    return None

def make_level_marker(prefix, state):
    if state == 'locked':
        rim_mat = make_material(prefix + '_rim', '#59536D', roughness=0.38, coat=0.2, coat_roughness=0.16, bump_strength=0.03)
        body_mat = make_material(prefix + '_body', '#4D475F', roughness=0.42, coat=0.22, coat_roughness=0.16, bump_strength=0.03)
        face_mat = make_material(prefix + '_face', '#D3CEE2', roughness=0.42, coat=0.14, coat_roughness=0.2, bump_strength=0.03)
        emblem_mat = make_material(prefix + '_emblem', '#2E293A', roughness=0.24, coat=0.32, coat_roughness=0.08, metallic=0.25, bump_strength=0.02)
    elif state == 'available':
        rim_mat = make_material(prefix + '_rim', '#FFE7C7', **material_kwargs('sugar'))
        body_mat = make_material(prefix + '_body', '#F0649B', roughness=0.19, coat=0.46, coat_roughness=0.06, bump_strength=0.03)
        face_mat = make_material(prefix + '_face', '#FFF2D8', **material_kwargs('frosting'))
        emblem_mat = make_material(prefix + '_emblem', '#F7C744', roughness=0.17, coat=0.5, coat_roughness=0.05, emission_hex='#FFE28A', emission_strength=0.2, bump_strength=0.01)
    else:
        rim_mat = make_material(prefix + '_rim', '#F0C45A', roughness=0.18, coat=0.5, coat_roughness=0.05, metallic=0.35, bump_strength=0.015)
        body_mat = make_material(prefix + '_body', '#4FB58A', roughness=0.2, coat=0.42, coat_roughness=0.06, bump_strength=0.03)
        face_mat = make_material(prefix + '_face', '#FFF2D8', **material_kwargs('frosting'))
        emblem_mat = make_material(prefix + '_emblem', '#FFF3C7', roughness=0.17, coat=0.48, emission_hex='#FFE69A', emission_strength=0.2, bump_strength=0.01)
    cylinder(prefix + '_body', loc=(0, 0, 0), radius=1.06, depth=0.34, mat=body_mat, vertices=96, rotation=(pi / 2.0, 0.0, 0.0), bevel=0.12, segments=8)
    cylinder(prefix + '_face', loc=(0, -0.19, 0), radius=0.76, depth=0.12, mat=face_mat, vertices=96, rotation=(pi / 2.0, 0.0, 0.0), bevel=0.055, segments=5)
    torus(prefix + '_piped_rim', loc=(0, -0.20, 0), major=0.91, minor=0.085, mat=rim_mat, rotation=(pi / 2.0, 0.0, 0.0))
    for a in (0.0, pi / 2, pi, 3 * pi / 2):
        uv_sphere(prefix + f'_bead_{a:.2f}', loc=(1.045 * cos(a), -0.15, 1.045 * sin(a)), scale=(0.058, 0.052, 0.058), mat=rim_mat, segments=24, rings=12)
    if state == 'locked':
        # padlock emblem at bottom rim, center stays blank for runtime number
        rounded_box(prefix + '_lock_body', loc=(0.0, -0.30, -0.93), size=(0.26, 0.12, 0.22), radius=0.055, mat=emblem_mat, segments=5)
        arc_pts = []
        for i in range(15):
            a = pi * i / 14.0
            arc_pts.append((0.095 * cos(a), -0.30, -0.83 + 0.095 * sin(a)))
        curve_tube(prefix + '_lock_shackle', arc_pts, radius=0.035, mat=emblem_mat, resolution=6, bevel_res=3)
    elif state == 'available':
        prism_polygon(prefix + '_sparkle', sparkle_points(outer=0.17, inner=0.04, diagonal=0.065), depth=0.07, mat=emblem_mat, loc=(0.0, -0.28, -0.92), bevel=0.018, segments=3, smooth=True)
    else:
        check_pts = [(-0.13, -0.27, -0.91), (-0.035, -0.27, -1.00), (0.16, -0.27, -0.81)]
        curve_tube(prefix + '_check', check_pts, radius=0.05, mat=emblem_mat, resolution=8, bevel_res=4)
        for p, nm in ((check_pts[0], 'a'), (check_pts[2], 'b')):
            uv_sphere(prefix + '_check_cap_' + nm, loc=p, scale=(0.055, 0.055, 0.055), mat=emblem_mat, segments=20, rings=10)
    return None

def make_ui_victory(prefix='ui-victory'):
    gold = make_material(prefix + '_gold', '#F4C44A', roughness=0.16, coat=0.55, coat_roughness=0.04, emission_hex='#FFD66B', emission_strength=0.25, bump_strength=0.012)
    pink_ribbon = make_material(prefix + '_ribbon_pink', '#F2679E', roughness=0.22, coat=0.42, coat_roughness=0.08, bump_strength=0.015)
    gold_ribbon = make_material(prefix + '_ribbon_gold', '#F1BE55', roughness=0.2, coat=0.48, coat_roughness=0.06, metallic=0.2, bump_strength=0.012)
    cream = make_material(prefix + '_cream', '#FFF3DA', **material_kwargs('sugar'))

    # sweeping satin ribbons framing the lower/side edges
    pts1 = [(-1.08, 0.22), (-0.98, -0.05), (-0.78, -0.38), (-0.48, -0.70), (-0.12, -0.91), (0.26, -0.94), (0.62, -0.78), (0.92, -0.50), (1.08, -0.16)]
    ribbon_mesh(prefix + '_ribbon_a', pts1, width=0.22, thickness=0.07, mat=pink_ribbon, y=-0.02)
    pts2 = [(-1.02, 0.30), (-1.04, 0.02), (-0.92, -0.28), (-0.68, -0.57), (-0.38, -0.79), (-0.04, -0.90)]
    ribbon_mesh(prefix + '_ribbon_b', pts2, width=0.13, thickness=0.055, mat=gold_ribbon, y=-0.12)
    pts3 = [(1.04, 0.26), (1.01, 0.0), (0.86, -0.28), (0.64, -0.55), (0.36, -0.78), (0.04, -0.89)]
    ribbon_mesh(prefix + '_ribbon_c', pts3, width=0.13, thickness=0.055, mat=gold_ribbon, y=-0.12)

    # stars across the top and corners, leaving center empty for interface text
    for i, (x, z, s, rot) in enumerate([(-0.82, 0.72, 0.28, -0.2), (-0.42, 0.95, 0.21, 0.1), (0.0, 1.04, 0.30, 0.0), (0.42, 0.95, 0.21, -0.1), (0.82, 0.72, 0.28, 0.2)]):
        pts = star_points(points=5, outer=s, inner=s * 0.46, rotation=pi / 2 + rot)
        prism_polygon(prefix + f'_star_{i}', pts, depth=0.10, mat=gold, loc=(x, -0.12, z), bevel=0.04, segments=4, smooth=True)
    # tiny sparkles / confetti in open area corners
    for i, (x, z, s) in enumerate([(-0.90, 0.18, 0.09), (0.90, 0.20, 0.085), (-0.66, 0.92, 0.07), (0.68, 0.90, 0.07), (-0.30, 0.78, 0.055), (0.32, 0.80, 0.055)]):
        prism_polygon(prefix + f'_sparkle_{i}', sparkle_points(outer=s, inner=s * 0.22, diagonal=s * 0.36), depth=0.06, mat=cream, loc=(x, -0.16, z), bevel=0.015, segments=3, smooth=True)

    # small decorative candies clustered at bottom corners and along bottom edge
    mini = [
        ('red', -0.83, -0.93, 0.26, None),
        ('orange', 0.80, -0.94, 0.25, None),
        ('yellow', -0.55, -1.02, 0.22, None),
        ('green', 0.54, -1.03, 0.23, None),
        ('blue', -0.22, -1.07, 0.19, None),
        ('red', 0.20, -1.06, 0.20, None),
    ]
    for i, (color, x, z, sc, stripes) in enumerate(mini):
        CANDY_BUILDERS[color](prefix + f'_mini_{i}', color=color, stripes=stripes, scale=sc, loc=(x, -0.08, z))
    # two little wrapped icon-free sugar flowers / pearls
    for i, (x, z) in enumerate([(-0.72, -0.72), (0.72, -0.73)]):
        uv_sphere(prefix + f'_pearl_{i}', loc=(x, -0.2, z), scale=(0.075, 0.065, 0.075), mat=gold, segments=24, rings=12)
    return None

def make_ui_failure(prefix='ui-failure'):
    cup_mat = make_material(prefix + '_cup', '#D7A6B8', roughness=0.34, coat=0.25, coat_roughness=0.12, bump_strength=0.045, bump_scale=18.0)
    band_mat = make_material(prefix + '_band', '#F4D8C4', **material_kwargs('frosting'))
    cake_mat = make_material(prefix + '_cake', '#D9A16A', roughness=0.44, coat=0.1, coat_roughness=0.2, bump_strength=0.07, bump_scale=16.0)
    frosting = make_material(prefix + '_frosting', '#FFF0DA', **material_kwargs('frosting'))
    pink = make_material(prefix + '_pink', '#F6B8CF', **material_kwargs('frosting'))
    red = make_material(prefix + '_red', PALETTE['red'], **material_kwargs('gummy'))
    # fluted tapered confectionery cup (front view)
    cone(prefix + '_cup', loc=(0, 0, -0.48), radius1=0.70, radius2=0.98, depth=0.78, mat=cup_mat, vertices=48, bevel=0.08, segments=5)
    torus(prefix + '_cup_band', loc=(0, -0.02, -0.08), major=0.95, minor=0.075, mat=band_mat, rotation=(0, 0, 0))
    # cake top and swirled frosting mound leaning slightly
    uv_sphere(prefix + '_cake_top', loc=(0, 0, 0.02), scale=(0.94, 0.76, 0.34), mat=cake_mat, segments=56, rings=28)
    uv_sphere(prefix + '_frost_1', loc=(-0.02, -0.08, 0.30), scale=(0.86, 0.68, 0.38), mat=frosting, segments=56, rings=28)
    uv_sphere(prefix + '_frost_2', loc=(-0.10, -0.12, 0.56), scale=(0.64, 0.55, 0.34), mat=pink, segments=48, rings=24)
    uv_sphere(prefix + '_frost_3', loc=(-0.12, -0.16, 0.78), scale=(0.42, 0.38, 0.28), mat=frosting, segments=44, rings=22)
    # drooping frosting curl on the right side
    droop = [(0.10, -0.2, 0.70), (0.30, -0.24, 0.64), (0.48, -0.24, 0.48), (0.51, -0.22, 0.28), (0.42, -0.2, 0.13)]
    curve_tube(prefix + '_frost_curl', droop, radius=0.13, mat=pink, resolution=12, bevel_res=5)
    # small candy slipping off to the lower right, plus fallen sprinkles
    uv_sphere(prefix + '_falling_candy', loc=(0.50, -0.30, -0.02), scale=(0.21, 0.18, 0.32), mat=red, segments=40, rings=20)
    sprinkle_mat = make_material(prefix + '_sprinkle', '#FFF1C8', roughness=0.18, coat=0.45, bump_strength=0.02)
    for i, (x, z, ang, col) in enumerate([(0.79, -0.45, 0.3, '#F8C65A'), (0.88, -0.62, -0.6, '#7CC7F0'), (0.62, -0.70, 0.9, '#F29ABB')]):
        m = make_material(prefix + f'_sprinkle_mat_{i}', col, roughness=0.2, coat=0.4, bump_strength=0.02)
        obj = rounded_box(prefix + f'_sprinkle_{i}', loc=(x, -0.22, z), size=(0.16, 0.10, 0.11), radius=0.045, mat=m, segments=4)
        obj.rotation_euler = (0.0, ang, 0.0)
    # tiny icing pearls/crumbs near left bottom
    for i, (x, z) in enumerate([(-0.78, -0.75), (-0.62, -0.88), (-0.90, -0.62)]):
        uv_sphere(prefix + f'_crumb_{i}', loc=(x, -0.16, z), scale=(0.055, 0.045, 0.055), mat=frosting, segments=20, rings=10)
    group_transform(prefix, scale=1.0, rotation_y=math.radians(-13), loc=(0.0, 0.0, 0.0))
    return None
