"""Authentic confectionery artwork pass for Candy Match Puzzle.

This module is deliberately separate from `artlib.py`: the previous production
library remains reproducible as the baseline, while this module implements the
more materially differentiated, higher-chroma candy pass described in the
authentic-artwork brief.

Key ideas:
- Geometry-aware stripe coordinates are stored as per-vertex float attributes
  (`stripe_h` and `stripe_v`) so stripes follow each candy's own surface rather
  than a screen-aligned or universal cube projection.
- Every candy family gets its own dielectric confectionery material. Blue gets
  a circumferential tangent field for anisotropy; gummy/fish get subsurface
  scattering plus a little transmission; orange/yellow are translucent
  hard-boiled sugar; red/green are polished sugar-coated candy.
- Lighting is a controlled studio rig: large key, narrow horizontal strip,
  low fill and optional rim with a very low neutral environment.
"""

from __future__ import annotations

import math
import random
import sys
import bmesh
from math import atan2, cos, exp, pi, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Vector

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import artlib  # noqa: E402

# ---------------------------------------------------------------------------
# Palette and shared constants
# ---------------------------------------------------------------------------

# More chromatic than the previous pass; these are material albedo directions,
# not direct screenshot pixel values. Linear conversion happens in hex_rgba().
PALETTE = {
    'red': '#F0000A',
    'orange': '#FF8A00',
    'yellow': '#FFE000',
    'green': '#26BA00',
    'blue': '#007AFF',
    'purple': '#C400FF',
}
COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple']
STRIPE_WHITE = '#F5F6FA'
STRIPE_CENTERS = (0.23, 0.50, 0.77)
STRIPE_WIDTH = 0.064
CREAM = '#FFF4D9'
GOLD = '#E6B43C'

# ---------------------------------------------------------------------------
# Render / lighting configuration
# ---------------------------------------------------------------------------

RENDER_CONFIG = {
    'engine': 'CYCLES',
    'device': 'CPU',
    'samples': 64,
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
    'world_strength': 0.035,
    'exposure': -0.40,
}

# Proposed studio rig. The horizontal strip is intentionally narrow and broad
# to generate elongated reflection shapes without relying on texture overlays.
LIGHT_RIG = {
    'key': {
        'location': (-3.4, -5.0, 4.0),
        'shape': 'RECTANGLE',
        'size': 2.6,
        'size_y': 1.5,
        'energy': 850.0,
        'color': (1.0, 1.0, 1.0),
    },
    'strip': {
        'location': (2.6, -3.8, 2.8),
        'shape': 'RECTANGLE',
        'size': 3.6,
        'size_y': 0.42,
        'energy': 220.0,
        'color': (1.0, 1.0, 1.0),
    },
    'fill': {
        'location': (3.0, -4.2, -1.6),
        'shape': 'DISK',
        'size': 4.2,
        'size_y': 4.2,
        'energy': 35.0,
        'color': (1.0, 1.0, 1.0),
    },
    'rim': {
        'location': (2.0, 2.2, 3.4),
        'shape': 'RECTANGLE',
        'size': 0.9,
        'size_y': 2.4,
        'energy': 85.0,
        'color': (1.0, 1.0, 1.0),
    },
}

BASELINE_LIGHT_RIG = {
    'key': {
        'location': (-3.2, -5.2, 4.2), 'shape': 'RECTANGLE',
        'size': 3.2, 'size_y': 2.2, 'energy': 680.0, 'color': (1.0, 1.0, 1.0),
    },
    'fill': {
        'location': (3.2, -4.2, -1.2), 'shape': 'DISK',
        'size': 3.6, 'size_y': 3.6, 'energy': 145.0, 'color': (1.0, 1.0, 1.0),
    },
    'rim': {
        'location': (2.2, 2.0, 3.2), 'shape': 'RECTANGLE',
        'size': 0.9, 'size_y': 2.4, 'energy': 55.0, 'color': (1.0, 1.0, 1.0),
    },
}

# Confectionery materials. All dielectric (metallic=0); transmission and
# subsurface are deliberately independent mechanisms.
MATERIALS = {
    'red': dict(
        roughness=0.110, ior=1.49, specular=0.45, coat=0.22, coat_roughness=0.040,
        subsurface=0.010, subsurface_radius=(1.00, 0.14, 0.08), subsurface_scale=0.18,
        transmission=0.0, anisotropic=0.0, bump_strength=0.003, bump_scale=60.0,
    ),
    'blue': dict(
        roughness=0.120, ior=1.52, specular=0.45, coat=0.18, coat_roughness=0.050,
        subsurface=0.0, subsurface_radius=(0.10, 0.35, 1.00), subsurface_scale=0.12,
        transmission=0.0, anisotropic=0.60, anisotropic_rotation=0.0,
        bump_strength=0.003, bump_scale=55.0,
    ),
    'green': dict(
        roughness=0.150, ior=1.47, specular=0.45, coat=0.26, coat_roughness=0.050,
        subsurface=0.03, subsurface_radius=(0.30, 1.00, 0.22), subsurface_scale=0.15,
        transmission=0.01, anisotropic=0.0, bump_strength=0.004, bump_scale=48.0,
    ),
    'orange': dict(
        roughness=0.100, ior=1.53, specular=0.45, coat=0.20, coat_roughness=0.040,
        subsurface=0.04, subsurface_radius=(1.00, 0.32, 0.05), subsurface_scale=0.18,
        transmission=0.02, anisotropic=0.0, bump_strength=0.003, bump_scale=50.0,
    ),
    'yellow': dict(
        roughness=0.095, ior=1.53, specular=0.45, coat=0.22, coat_roughness=0.040,
        subsurface=0.08, subsurface_radius=(1.00, 0.68, 0.10), subsurface_scale=0.18,
        transmission=0.05, anisotropic=0.0, bump_strength=0.003, bump_scale=50.0,
    ),
    'purple': dict(
        roughness=0.170, ior=1.46, specular=0.45, coat=0.20, coat_roughness=0.060,
        subsurface=0.08, subsurface_radius=(0.55, 0.10, 1.00), subsurface_scale=0.18,
        transmission=0.03, anisotropic=0.0, bump_strength=0.004, bump_scale=44.0,
    ),
    'fish': dict(
        roughness=0.155, ior=1.46, specular=0.45, coat=0.20, coat_roughness=0.060,
        subsurface=0.12, subsurface_radius=(0.55, 0.16, 0.70), subsurface_scale=0.20,
        transmission=0.06, anisotropic=0.0, bump_strength=0.004, bump_scale=42.0,
    ),
    'film': dict(
        roughness=0.075, ior=1.44, specular=0.72, coat=0.82, coat_roughness=0.025,
        subsurface=0.0, transmission=0.12, anisotropic=0.0,
        bump_strength=0.010, bump_scale=34.0,
    ),
    'chocolate': dict(
        roughness=0.235, ior=1.46, specular=0.48, coat=0.24, coat_roughness=0.090,
        subsurface=0.02, subsurface_radius=(0.35, 0.15, 0.08), subsurface_scale=0.18,
        transmission=0.0, anisotropic=0.0, bump_strength=0.016, bump_scale=28.0,
    ),
    'pearl': dict(
        roughness=0.095, ior=1.55, specular=0.62, coat=0.62, coat_roughness=0.022,
        subsurface=0.0, transmission=0.0, anisotropic=0.0,
        bump_strength=0.002, bump_scale=70.0,
    ),
}


# ---------------------------------------------------------------------------
# Geometry parameters
# ---------------------------------------------------------------------------

REGULAR_PARAMS = {
    'blue': {
        'body_radius': 0.985,
        'half_height': 1.00,
        'flange_protrusion': 0.074,
        'flange_width': 0.150,
        'flange_offset': 0.015,
        'upper_dome_swell': 0.075,
        'lower_dome_swell': -0.018,
        'shoulder_relief': 0.016,
        'inclination_degrees': 12.0,
    },
    'green': {
        'width': 2.08,
        'height': 2.00,
        'thickness_ratio': 0.56,
        'superellipse_exponent': 3.15,
        'waist_depth': 0.140,
        'front_inflation': 0.60,
        'rear_inflation': 0.44,
        'front_profile_exponent': 0.56,
        'lip_relief': 0.032,
        'lip_position': 0.62,
        'lip_width': 0.20,
    },
    'orange': {
        'width_to_height': 0.75,
        'height': 1.333333,
        'thickness_to_width_ratio': 0.56,
        'perimeter_relief': 0.060,
        'ridge_radius': 0.84,
        'ridge_width': 0.070,
        'groove_radius': 0.68,
        'groove_width': 0.085,
        'groove_depth': 0.050,
        'boss_relief': 0.040,
        'boss_width': 0.48,
        'front_profile_exponent': 0.54,
        'rear_profile_exponent': 0.65,
    },
    'red': {
        'length': 1.78,
        'half_width': 0.66,
        'half_thickness': 0.45,
        'bend': 0.42,
        'rotation_degrees': -40.0,
        'taper_asymmetry': 0.11,
        'section_exponent': 2.08,
        'end_bulge': 0.05,
    },
    'yellow': {
        'width_to_height': 0.80,
        'height': 1.00,
        'thickness_to_width_ratio': 0.55,
        'teardrop_taper': 0.39,
        'perimeter_relief': 0.014,
        'ridge_radius': 0.86,
        'ridge_width': 0.080,
        'groove_radius': 0.75,
        'groove_width': 0.070,
        'groove_depth': 0.010,
        'boss_relief': 0.036,
        'boss_width': 0.50,
        'front_profile_exponent': 0.55,
        'rear_profile_exponent': 0.62,
    },
    'purple': {
        'ring_radius': 0.545,
        'center_radius': 0.64,
        'lobe_radius': 0.545,
        'lobe_variation': (0.535, 0.555, 0.540, 0.548, 0.530, 0.558),
        'depth_ratio': 0.86,
        'aspect_x': 1.015,
        'lobe_angles_degrees': (0.0, 60.0, 120.0, 180.0, 240.0, 300.0),
        'voxel_size': 0.026,
        'smooth_iterations': 2,
    },
}


# ---------------------------------------------------------------------------
# Attributes / material helpers
# ---------------------------------------------------------------------------

def set_vertex_attribute(obj, name: str, values: list[float]) -> None:
    if obj.type != 'MESH':
        return
    mesh = obj.data
    existing = mesh.attributes.get(name)
    if existing is not None:
        mesh.attributes.remove(existing)
    attr = mesh.attributes.new(name=name, type='FLOAT', domain='POINT')
    attr.data.foreach_set('value', values)


def set_vector_attribute(obj, name: str, vectors: list[tuple[float, float, float]]) -> None:
    if obj.type != 'MESH':
        return
    mesh = obj.data
    existing = mesh.attributes.get(name)
    if existing is not None:
        mesh.attributes.remove(existing)
    attr = mesh.attributes.new(name=name, type='FLOAT_VECTOR', domain='POINT')
    flat = [component for vector in vectors for component in vector]
    attr.data.foreach_set('vector', flat)


def normalized_range(values: list[float]) -> list[float]:
    lo = min(values)
    hi = max(values)
    if hi - lo < 1e-9:
        return [0.5 for _ in values]
    return [(v - lo) / (hi - lo) for v in values]


def add_stripe_attributes(obj, color: str, params: dict | None = None) -> None:
    """Compute geometry-aware horizontal/vertical coordinates for a mesh."""
    if obj.type != 'MESH':
        return
    params = params or REGULAR_PARAMS.get(color, {})
    verts = [tuple(v.co) for v in obj.data.vertices]
    if color == 'green':
        w = params['width']
        h = params['height']
        hs = normalized_range([z for _, _, z in verts])
        vs = normalized_range([x for x, _, _ in verts])
    elif color in ('orange', 'yellow'):
        # Meridional angle around the vertical axis gives vertical stripes that
        # converge naturally toward the rounded ends/apex. The depth-scaled
        # denominator keeps the coordinate stable on the front and back faces.
        hs = normalized_range([z for _, _, z in verts])
        raw = []
        for x, y, z in verts:
            depth = max(0.14, sqrt(max(0.0, 1.0 - (x * 0.42) ** 2 - (z * 0.35) ** 2)) * 0.48)
            raw.append(atan2(x, -y + depth))
        vs = normalized_range(raw)
    elif color == 'purple':
        angles = [atan2(z, x) for x, _, z in verts]
        hs = normalized_range([z + 0.020 * cos(6.0 * a) for (_, _, z), a in zip(verts, angles)])
        vs = normalized_range([x + 0.018 * sin(6.0 * a) for (x, _, _), a in zip(verts, angles)])
    else:
        hs = normalized_range([z for _, _, z in verts])
        vs = normalized_range([x for x, _, _ in verts])
    set_vertex_attribute(obj, 'stripe_h', hs)
    set_vertex_attribute(obj, 'stripe_v', vs)


def _add_tangent_field(mat, bsdf):
    """Geometry-aware circumferential tangent stored on the blue mesh.

    The blue builder writes `anisotropic_tangent` per vertex in the molded
    flange axis before the presentation tilt, then rotates the vectors with the
    mesh. This follows the actual circumferential direction rather than the
    screen/world axis.
    """
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    attr = nodes.new('ShaderNodeAttribute')
    attr.attribute_name = 'anisotropic_tangent'
    norm = nodes.new('ShaderNodeVectorMath')
    norm.operation = 'NORMALIZE'
    links.new(attr.outputs['Vector'], norm.inputs[0])
    links.new(norm.outputs['Vector'], bsdf.inputs['Tangent'])


def _add_directional_micro(mat, bsdf, strength: float, scale: float = 1.0):
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    tc = nodes.new('ShaderNodeTexCoord')
    mapping = nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = (2.0 * scale, 46.0 * scale, 4.0 * scale)
    links.new(tc.outputs['Object'], mapping.inputs['Vector'])
    noise = nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 1.0
    noise.inputs['Detail'].default_value = 2.0
    noise.inputs['Roughness'].default_value = 0.45
    links.new(mapping.outputs['Vector'], noise.inputs['Vector'])
    bump = nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = strength
    bump.inputs['Distance'].default_value = 0.045
    links.new(noise.outputs['Fac'], bump.inputs['Height'])
    links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])


def make_confection_material(
    name: str,
    color_hex: str,
    kind: str = 'sugar',
    stripes: str | None = None,
    overrides: dict | None = None,
    *,
    stripe_white: str = STRIPE_WHITE,
    stripe_mapping: str = 'attribute',
    directional_micro: float = 0.0,
    stripe_inclination: float = 0.0,
):
    """Create a dielectric confectionery material.

    `stripes` is 'horizontal' or 'vertical'. Stripes mix base color only: both
    colors share normals, roughness, coat and surface height, and no emission
    or displacement is added.
    """
    cfg = dict(MATERIALS.get(kind, MATERIALS['red']))
    if overrides:
        cfg.update(overrides)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = artlib.hex_rgba(color_hex)
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['Roughness'].default_value = cfg.get('roughness', 0.15)
    bsdf.inputs['IOR'].default_value = cfg.get('ior', 1.47)
    bsdf.inputs['Specular IOR Level'].default_value = cfg.get('specular', 0.5)
    bsdf.inputs['Coat Weight'].default_value = cfg.get('coat', 0.35)
    bsdf.inputs['Coat Roughness'].default_value = cfg.get('coat_roughness', 0.05)
    # Blender 4.0+ name is Anisotropic (not Anisotropic IOR Level).
    if 'Anisotropic' in bsdf.inputs:
        bsdf.inputs['Anisotropic'].default_value = cfg.get('anisotropic', 0.0)
    if 'Anisotropic Rotation' in bsdf.inputs:
        bsdf.inputs['Anisotropic Rotation'].default_value = cfg.get('anisotropic_rotation', 0.0)
    if cfg.get('subsurface', 0.0) > 0:
        bsdf.inputs['Subsurface Weight'].default_value = cfg['subsurface']
        try:
            bsdf.inputs['Subsurface Radius'].default_value = cfg.get('subsurface_radius', (1.0, 0.4, 0.3))
            bsdf.inputs['Subsurface Scale'].default_value = cfg.get('subsurface_scale', 0.2)
        except Exception:
            pass
    if cfg.get('transmission', 0.0) > 0:
        bsdf.inputs['Transmission Weight'].default_value = cfg['transmission']
    if cfg.get('alpha', 1.0) < 0.999:
        bsdf.inputs['Alpha'].default_value = cfg['alpha']
        try:
            mat.surface_render_method = 'BLENDED'
            mat.use_transparency_overlap = False
        except Exception:
            pass
    if cfg.get('anisotropic', 0.0) > 0.0:
        _add_tangent_field(mat, bsdf)
    if directional_micro > 0:
        _add_directional_micro(mat, bsdf, directional_micro)
    elif cfg.get('bump_strength', 0.0) > 0:
        tex = nodes.new('ShaderNodeTexNoise')
        tex.inputs['Scale'].default_value = cfg.get('bump_scale', 40.0)
        tex.inputs['Detail'].default_value = 3.0
        tex.inputs['Roughness'].default_value = 0.55
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = cfg['bump_strength']
        bump.inputs['Distance'].default_value = 0.06
        links.new(tex.outputs['Fac'], bump.inputs['Height'])
        links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])

    if stripes:
        if stripe_mapping == 'planar':
            tc = nodes.new('ShaderNodeTexCoord')
            sep = nodes.new('ShaderNodeSeparateXYZ')
            links.new(tc.outputs['Generated'], sep.inputs['Vector'])
            coord = sep.outputs['Z'] if stripes == 'horizontal' else sep.outputs['X']
        else:
            attr = nodes.new('ShaderNodeAttribute')
            attr.attribute_name = 'stripe_h' if stripes == 'horizontal' else 'stripe_v'
            coord = attr.outputs['Fac']
            if stripe_inclination:
                # Experimental controlled inclination: skew the primary
                # coordinate slightly along its orthogonal surface coordinate.
                other = nodes.new('ShaderNodeAttribute')
                other.attribute_name = 'stripe_v' if stripes == 'horizontal' else 'stripe_h'
                sub = nodes.new('ShaderNodeMath')
                sub.operation = 'SUBTRACT'
                sub.inputs[1].default_value = 0.5
                links.new(other.outputs['Fac'], sub.inputs[0])
                mul = nodes.new('ShaderNodeMath')
                mul.operation = 'MULTIPLY'
                mul.inputs[1].default_value = stripe_inclination
                links.new(sub.outputs[0], mul.inputs[0])
                add = nodes.new('ShaderNodeMath')
                add.operation = 'ADD'
                links.new(coord, add.inputs[0])
                links.new(mul.outputs[0], add.inputs[1])
                coord = add.outputs[0]
        # Three crisp white bands. The path tracer antialiases the threshold;
        # the band positions/widths are explicit and reproducible.
        centers = STRIPE_CENTERS
        width = STRIPE_WIDTH
        mask = None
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
            if mask is None:
                mask = lt
            else:
                mx = nodes.new('ShaderNodeMath')
                mx.operation = 'MAXIMUM'
                links.new(mask.outputs[0], mx.inputs[0])
                links.new(lt.outputs[0], mx.inputs[1])
                mask = mx
        mix = nodes.new('ShaderNodeMixRGB')
        mix.blend_type = 'MIX'
        links.new(mask.outputs[0], mix.inputs['Fac'])
        mix.inputs['Color1'].default_value = artlib.hex_rgba(color_hex)
        mix.inputs['Color2'].default_value = artlib.hex_rgba(stripe_white)
        links.new(mix.outputs['Color'], bsdf.inputs['Base Color'])
    return mat


def make_emission_material(name: str, color=(1.0, 1.0, 1.0, 1.0), strength=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (0.0, 0.0, 0.0, 1.0)
    bsdf.inputs['Emission Color'].default_value = color
    bsdf.inputs['Emission Strength'].default_value = strength
    return mat


def make_stripe_mask_material(name: str, orient: str = 'horizontal'):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    attr = nodes.new('ShaderNodeAttribute')
    attr.attribute_name = 'stripe_h' if orient == 'horizontal' else 'stripe_v'
    coord = attr.outputs['Fac']
    mask = None
    for c in STRIPE_CENTERS:
        sub = nodes.new('ShaderNodeMath'); sub.operation = 'SUBTRACT'; sub.inputs[1].default_value = c
        links.new(coord, sub.inputs[0])
        ab = nodes.new('ShaderNodeMath'); ab.operation = 'ABSOLUTE'
        links.new(sub.outputs[0], ab.inputs[0])
        lt = nodes.new('ShaderNodeMath'); lt.operation = 'LESS_THAN'; lt.inputs[1].default_value = STRIPE_WIDTH
        links.new(ab.outputs[0], lt.inputs[0])
        if mask is None:
            mask = lt
        else:
            mx = nodes.new('ShaderNodeMath'); mx.operation = 'MAXIMUM'
            links.new(mask.outputs[0], mx.inputs[0]); links.new(lt.outputs[0], mx.inputs[1])
            mask = mx
    bsdf.inputs['Base Color'].default_value = (0.0, 0.0, 0.0, 1.0)
    bsdf.inputs['Emission Color'].default_value = (1.0, 1.0, 1.0, 1.0)
    links.new(mask.outputs[0], bsdf.inputs['Emission Strength'])
    return mat


# ---------------------------------------------------------------------------
# Geometry helpers and regular candy builders
# ---------------------------------------------------------------------------

def _signed_pow(value, exponent):
    return (1.0 if value >= 0.0 else -1.0) * (abs(value) ** exponent)


def _superellipse_outline(p):
    a = p['width'] * 0.5
    b = p['height'] * 0.5
    n = p['superellipse_exponent']
    waist = p['waist_depth']

    def outline(theta):
        c, s = cos(theta), sin(theta)
        x = a * _signed_pow(c, 2.0 / n)
        z = b * _signed_pow(s, 2.0 / n)
        x *= 1.0 - waist * (1.0 - (z / b) ** 2)
        # Slight corner flare from the waisted mid-section.
        x *= 1.0 + 0.018 * (z / b) ** 2
        return (x, z)
    return outline


def _puff_front(p, c):
    expo = p['front_profile_exponent']
    lip_relief = p.get('lip_relief', 0.0)
    lip_pos = p.get('lip_position', 0.62)
    lip_w = p.get('lip_width', 0.20)
    n = p.get('superellipse_exponent', 3.0)
    def height(r, theta):
        h = c * max(0.0, 1.0 - r * r) ** expo
        if lip_relief:
            z = r * _signed_pow(sin(theta), 2.0 / n)
            window = max(0.0, 1.0 - r ** 8)
            h += lip_relief * window * (exp(-(((z - lip_pos) / lip_w) ** 2)) +
                                        exp(-(((z + lip_pos) / lip_w) ** 2)))
        return max(0.0, h)
    return height


def _puff_back(p, c):
    expo = p.get('rear_profile_exponent', p.get('front_profile_exponent', 0.62))
    return lambda r, theta: c * max(0.0, 1.0 - r * r) ** expo


def _ellipse_outline(width, height):
    a = width * 0.5
    b = height * 0.5
    return lambda theta: (a * cos(theta), b * sin(theta))


def _molded_front_fn(base_depth, p, ridge_relief, groove_depth, expo):
    rr = p['ridge_radius']
    rw = p['ridge_width']
    gr = p['groove_radius']
    gw = p['groove_width']
    boss_relief = p.get('boss_relief', 0.0)
    boss_width = p.get('boss_width', 0.5)
    def height(r, theta):
        h = base_depth * max(0.0, 1.0 - r * r) ** expo
        window = max(0.0, 1.0 - r ** 8)
        h += ridge_relief * window * exp(-(((r - rr) / rw) ** 2))
        h -= groove_depth * window * exp(-(((r - gr) / gw) ** 2))
        if boss_relief:
            # Convex central boss integrated into the same surface.
            h += boss_relief * exp(-((r / boss_width) ** 2)) * max(0.0, 1.0 - r ** 8)
        return max(0.0, h)
    return height


def _teardrop_outline(p):
    taper = p['teardrop_taper']
    height = p['height']
    width = p['width_to_height'] * height
    sample = 720
    max_x = 0.0
    for i in range(sample):
        theta = 2.0 * pi * i / sample
        x = cos(theta) * (1.0 - taper * (sin(theta) + 1.0) * 0.5)
        max_x = max(max_x, abs(x))
    scale_x = (width * 0.5) / max_x
    scale_z = height * 0.5
    def outline(theta):
        x = cos(theta) * (1.0 - taper * (sin(theta) + 1.0) * 0.5)
        return (x * scale_x, sin(theta) * scale_z)
    return outline


def build_green(prefix, mat, loc=(0, 0, 0), scale=1.0, params=None):
    p = dict(REGULAR_PARAMS['green'])
    if params:
        p.update(params)
    total_depth = p['thickness_ratio'] * p['width']
    front_depth = total_depth * p['front_inflation'] / (p['front_inflation'] + p['rear_inflation'])
    rear_depth = total_depth - front_depth
    outline = _superellipse_outline(p)
    obj = artlib._puffed_surface(prefix, outline, _puff_front(p, front_depth), _puff_back(p, rear_depth),
                                 mat, loc=loc, scale=scale, angular_steps=224, radial_steps=52)
    add_stripe_attributes(obj, 'green', p)
    return obj


def build_orange(prefix, mat, loc=(0, 0, 0), scale=1.0, params=None):
    p = dict(REGULAR_PARAMS['orange'])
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
    obj = artlib._puffed_surface(prefix, outline, front, rear, mat, loc=loc, scale=scale,
                                 angular_steps=224, radial_steps=60)
    add_stripe_attributes(obj, 'orange', p)
    return obj


def build_yellow(prefix, mat, loc=(0, 0, 0), scale=1.0, params=None):
    p = dict(REGULAR_PARAMS['yellow'])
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
    obj = artlib._puffed_surface(prefix, outline, front, rear, mat, loc=loc, scale=scale,
                                 angular_steps=224, radial_steps=60)
    add_stripe_attributes(obj, 'yellow', p)
    return obj


def _blue_radius(p):
    def radius_fn(phi):
        s = sin(phi)
        z = p['half_height'] * s
        base_r = p['body_radius'] * cos(phi)
        base_r *= 1.0 + p['upper_dome_swell'] * max(0.0, s)
        base_r *= 1.0 + p['lower_dome_swell'] * max(0.0, -s)
        d = z - p['flange_offset']
        fw = p['flange_width']
        # Rounded circumferential flange: a flat-topped, filleted band rather
        # than a thin parting-line groove. Shoulder bumps add transitions.
        flange = p['flange_protrusion'] * exp(-((d / (fw * 0.58)) ** 4))
        shoulder = p['shoulder_relief'] * (
            exp(-(((d - fw * 1.12) / (fw * 0.50)) ** 2)) +
            exp(-(((d + fw * 1.12) / (fw * 0.50)) ** 2))
        )
        return max(0.0, base_r + flange + shoulder)
    return radius_fn


def build_blue(prefix, mat, loc=(0, 0, 0), scale=1.0, params=None):
    p = dict(REGULAR_PARAMS['blue'])
    if params:
        p.update(params)
    z_fn = lambda phi: p['half_height'] * sin(phi)
    obj = artlib._build_revolved(prefix, _blue_radius(p), z_fn, mat, scale=1.0, rings=80, segments=160)
    # Geometry-aware coordinates are computed before the presentation tilt.
    hvals = []
    vvals = []
    tangents = []
    for v in obj.data.vertices:
        x, y, z = v.co
        hvals.append((z / (p['half_height'] * 1.35)) * 0.5 + 0.5)
        # Front-hemisphere meridian angle: longitudinal bands converge toward
        # the poles while three bands remain readable across the front view.
        vvals.append(0.5 + atan2(x, -y) / pi)
        tangent = Vector((-y, x, 0.0))
        if tangent.length < 1e-8:
            tangent = Vector((1.0, 0.0, 0.0))
        tangent.normalize()
        tangents.append(tangent)
    set_vertex_attribute(obj, 'stripe_h', hvals)
    set_vertex_attribute(obj, 'stripe_v', vvals)
    rot = artlib._rotate_x_verts([tuple(v.co) for v in obj.data.vertices], p['inclination_degrees'])
    for v, co in zip(obj.data.vertices, rot):
        v.co = co
    angle = math.radians(p['inclination_degrees'])
    ca, sa = cos(angle), sin(angle)
    rotated_tangents = [(t.x, t.y * ca - t.z * sa, t.y * sa + t.z * ca) for t in tangents]
    set_vector_attribute(obj, 'anisotropic_tangent', rotated_tangents)
    obj.data.update()
    return artlib._finalize_scaled_loc(obj, loc, scale)


def _swept_bean(name, mat, p):
    L = p['length'] * 0.5
    bend = p['bend']
    w0 = p['half_width']
    d0 = p['half_thickness']
    n_sec = p['section_exponent']
    asym = p['taper_asymmetry']
    end_bulge = p.get('end_bulge', 0.0)
    rings_n = 80
    segments = 136
    verts = []
    hvals = []
    vvals = []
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
        nx, nz = -tz, tx
        return xc, zc, nx, nz

    for i in range(1, rings_n):
        phi = -pi / 2.0 + pi * i / rings_n
        s = sin(phi)
        xc, zc, nx, nz = centerline(phi)
        cap = cos(phi) ** 0.72
        taper = max(0.0, 1.0 + asym * s)
        bulge = 1.0 + end_bulge * (s * s)
        w = w0 * cap * taper * bulge
        d = d0 * cap * (1.0 - 0.45 * asym * s) * bulge
        for j in range(segments):
            theta = 2.0 * pi * j / segments
            c = _signed_pow(cos(theta), 2.0 / n_sec)
            ss = _signed_pow(sin(theta), 2.0 / n_sec)
            x = xc + w * c * nx
            z = zc + w * c * nz
            y = d * ss
            verts.append((x, y, z))
            hvals.append(s * 0.5 + 0.5)
            # Longitudinal bands follow the curved body across its width.
            vvals.append(c * 0.5 + 0.5)
    for sgn in (-1.0, 1.0):
        xc, zc, _, _ = centerline(sgn * pi / 2.0)
        verts.append((xc, 0.0, zc))
        hvals.append(0.0 if sgn < 0 else 1.0)
        vvals.append(0.0)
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
    obj = artlib._finish_mesh(name, verts, faces, mat)
    set_vertex_attribute(obj, 'stripe_h', hvals)
    set_vertex_attribute(obj, 'stripe_v', vvals)
    rot = artlib._rotate_y_verts([tuple(v.co) for v in obj.data.vertices], p['rotation_degrees'])
    for v, co in zip(obj.data.vertices, rot):
        v.co = co
    obj.data.update()
    return obj


def build_red(prefix, mat, loc=(0, 0, 0), scale=1.0, params=None):
    p = dict(REGULAR_PARAMS['red'])
    if params:
        p.update(params)
    obj = _swept_bean(prefix, mat, p)
    return artlib._finalize_scaled_loc(obj, loc, scale)


def build_purple(prefix, mat, loc=(0, 0, 0), scale=1.0, params=None):
    p = dict(REGULAR_PARAMS['purple'])
    if params:
        p.update(params)
    lobes = []
    depth = p['depth_ratio']
    lobes.append(artlib.uv_sphere(prefix + '_lobe_center', loc=(0.0, 0.0, 0.0),
                                  scale=(p['center_radius'], p['center_radius'] * depth, p['center_radius']),
                                  mat=mat, segments=56, rings=28))
    for i, (angle_deg, radius) in enumerate(zip(p['lobe_angles_degrees'], p['lobe_variation'])):
        a = math.radians(angle_deg)
        px = p['ring_radius'] * cos(a)
        pz = p['ring_radius'] * sin(a)
        lobes.append(artlib.uv_sphere(prefix + f'_lobe_{i}', loc=(px, 0.0, pz),
                                      scale=(radius, radius * depth, radius), mat=mat, segments=56, rings=28))
    joined = artlib.join_objects(lobes, prefix + '_purple_joined')
    joined = artlib.remesh_voxel(joined, voxel_size=p['voxel_size'], smooth_iterations=p['smooth_iterations'])
    for v in joined.data.vertices:
        v.co.x *= p['aspect_x']
    joined.data.update()
    add_stripe_attributes(joined, 'purple', p)
    return artlib._finalize_scaled_loc(joined, loc, scale)


BUILDERS = {
    'red': build_red,
    'orange': build_orange,
    'yellow': build_yellow,
    'green': build_green,
    'blue': build_blue,
    'purple': build_purple,
}


def make_regular_candy(color, prefix=None, stripes=None, material=None, params=None,
                       loc=(0, 0, 0), scale=1.0, overrides=None, stripe_white=STRIPE_WHITE,
                       stripe_mapping='attribute', directional_micro=0.0,
                       stripe_inclination=0.0):
    prefix = prefix or f'candy_{color}'
    kind = material or color
    mat = make_confection_material(prefix + '_mat', PALETTE[color], kind, stripes,
                                   overrides=overrides, stripe_white=stripe_white,
                                   stripe_mapping=stripe_mapping,
                                   directional_micro=directional_micro,
                                   stripe_inclination=stripe_inclination)
    return BUILDERS[color](prefix + '_' + color, mat, loc=loc, scale=scale, params=params)


# ---------------------------------------------------------------------------
# Wrapped film construction
# ---------------------------------------------------------------------------

def _fan_mesh(name, sign, mat, inner_x=0.60, outer_x=1.16, inner_h=0.42, outer_h=0.68,
              y_center=0.0, folds=4.0):
    nx, nz = 12, 24
    verts = []
    for ix in range(nx):
        t = ix / (nx - 1)
        x_abs = inner_x + (outer_x - inner_x) * t
        half_h = inner_h + (outer_h - inner_h) * t
        for iz in range(nz):
            s = -1.0 + 2.0 * iz / (nz - 1)
            x = sign * x_abs
            z = s * half_h
            phase = s * folds * pi
            y = y_center + 0.055 * cos(phase) * (0.30 + 0.70 * t) + 0.035 * sin(pi * t)
            if ix == nx - 1:
                x = sign * (x_abs - 0.028 * abs(sin(phase)))
            verts.append((x, y, z))
    faces = []
    for ix in range(nx - 1):
        for iz in range(nz - 1):
            a = ix * nz + iz
            b = (ix + 1) * nz + iz
            c = (ix + 1) * nz + iz + 1
            d = ix * nz + iz + 1
            faces.append((a, b, c, d) if sign > 0 else (a, d, c, b))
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
    sol.thickness = 0.026
    sol.offset = 0.0
    artlib.shade_smooth(obj)
    artlib.link_mat(obj, mat)
    return obj


def make_wrapped(prefix, color):
    """Conformal wrapper shell with gathered/crimped film ends.

    The wrapper shell follows the candy volume, is opaque colored film with a
    thin-film coat, and has pleated gathered ends. Decorative fasteners from
    the previous pass are removed.
    """
    film_hex = artlib.lighten_hex(PALETTE[color], 0.10)
    film_mat = make_confection_material(prefix + '_film', film_hex, 'film')
    # Slightly darker crease material shares optical properties but is not a
    # separate fastener; it simply gives folds readable shadow contacts.
    crease_mat = make_confection_material(prefix + '_crease', artlib.lighten_hex(PALETTE[color], 0.04),
                                          'film', overrides={'coat_roughness': 0.04, 'roughness': 0.09})
    p = {
        'width': 1.46, 'height': 1.56, 'thickness_ratio': 0.48,
        'superellipse_exponent': 3.05, 'waist_depth': 0.075,
        'front_inflation': 0.58, 'rear_inflation': 0.42,
        'front_profile_exponent': 0.58,
    }
    total_depth = p['thickness_ratio'] * p['width']
    front_depth = total_depth * p['front_inflation'] / (p['front_inflation'] + p['rear_inflation'])
    rear_depth = total_depth - front_depth
    outline = _superellipse_outline(p)
    shell = artlib._puffed_surface(prefix + '_shell', outline, _puff_front(p, front_depth),
                                   _puff_back(p, rear_depth), film_mat, angular_steps=192,
                                   radial_steps=52)
    # Hidden core body: keeps the construction physically honest (film encloses
    # candy) and produces contact shading through the wrapper cavity.
    core_mat = make_confection_material(prefix + '_core_mat', PALETTE[color], color)
    BUILDERS[color](prefix + '_core', core_mat, loc=(0, -0.03, 0), scale=0.72)
    # Gathered fan ends; both use the same film and have pleated folds.
    _fan_mesh(prefix + '_fan_left', -1, film_mat, inner_x=0.64, outer_x=1.18, inner_h=0.44, outer_h=0.70)
    _fan_mesh(prefix + '_fan_right', 1, film_mat, inner_x=0.64, outer_x=1.18, inner_h=0.44, outer_h=0.70)
    # Crimp seal bands at the gathered neck, same film (not metallic fasteners).
    for sx in (-1, 1):
        artlib.torus(prefix + f'_crimp_{sx}', loc=(sx * 0.70, -0.01, 0), major=0.34, minor=0.022,
                     mat=crease_mat, rotation=(0.0, pi / 2.0, 0.0), scale=(1.0, 1.0, 1.45))
    # Subtle folds on the wrapper face; shallow tubes follow the shell curvature.
    for i, (sz, x0, x1) in enumerate(((-1, -0.48, 0.42), (1, -0.42, 0.48))):
        pts = [(x0, -0.36, sz * 0.72), ((x0 + x1) * 0.5, -0.39, sz * 0.76), (x1, -0.36, sz * 0.70)]
        artlib.curve_tube(prefix + f'_fold_{i}', pts, radius=0.010, mat=crease_mat, resolution=10, bevel_res=2)
    for sx in (-1, 1):
        pts = [(sx * 0.57, -0.35, -0.56), (sx * 0.61, -0.38, 0.0), (sx * 0.56, -0.35, 0.56)]
        artlib.curve_tube(prefix + f'_side_fold_{sx}', pts, radius=0.009, mat=crease_mat, resolution=10, bevel_res=2)
    return shell


# ---------------------------------------------------------------------------
# Gummy fish
# ---------------------------------------------------------------------------

def _fish_body_mesh(name, mat):
    """Streamlined molded gummy fish body along +X with tapered peduncle."""
    rings_n = 72
    segments = 72
    verts = []
    faces = []

    def profile(s):
        t = (s + 1.0) * 0.5
        base = sqrt(max(0.0, 1.0 - s * s))
        # Narrow peduncle near the tail, full belly around the middle, rounded
        # snout. The transition is smooth so it reads as one molded body.
        tail_factor = 0.34 + 0.66 * min(1.0, max(0.0, t / 0.46)) ** 0.85
        snout_factor = 1.0 - 0.24 * max(0.0, (t - 0.72) / 0.28) ** 1.7
        height = 0.58 * base * tail_factor * snout_factor
        depth = 0.36 * base * tail_factor * (0.94 + 0.06 * t)
        x = 0.98 * s + 0.06 * t
        zc = 0.035 * sin(pi * t) - 0.015 * t
        return x, height, depth, zc

    for i in range(1, rings_n):
        s = -1.0 + 2.0 * i / rings_n
        x, h, d, zc = profile(s)
        for j in range(segments):
            th = 2.0 * pi * j / segments
            verts.append((x, d * sin(th), zc + h * cos(th)))
    x0, _, _, zc0 = profile(-1.0)
    x1, _, _, zc1 = profile(1.0)
    verts.append((x0, 0.0, zc0))
    verts.append((x1, 0.0, zc1))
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
    return artlib._finish_mesh(name, verts, faces, mat)


def make_fish(prefix, color):
    mat = make_confection_material(prefix + '_gummy', PALETTE[color], 'fish')
    dark = make_confection_material(prefix + '_eye_dark', '#1A1118', 'pearl',
                                    overrides={'roughness': 0.09, 'coat': 0.6, 'coat_roughness': 0.025})
    white = make_confection_material(prefix + '_eye_white', '#F7F5EC', 'pearl',
                                     overrides={'roughness': 0.14, 'coat': 0.45})
    body = _fish_body_mesh(prefix + '_body', mat)
    # Caudal fin with a rounded fork, integrated by voxel union.
    tail_pts = [(-0.72, 0.0), (-0.74, 0.19), (-1.13, 0.50), (-1.05, 0.17),
                (-1.17, 0.0), (-1.05, -0.17), (-1.13, -0.50), (-0.74, -0.19)]
    tail = artlib.prism_polygon(prefix + '_tail', tail_pts, depth=0.13, mat=mat, loc=(0, 0.01, 0),
                                bevel=0.075, segments=6, smooth=True)
    # Lower, less exaggerated dorsal fin.
    dorsal_pts = [(-0.34, 0.42), (-0.04, 0.69), (0.25, 0.46), (0.06, 0.42)]
    dorsal = artlib.prism_polygon(prefix + '_dorsal', dorsal_pts, depth=0.11, mat=mat, loc=(0, 0.01, 0),
                                  bevel=0.065, segments=5, smooth=True)
    # Small pectoral fin conforming to the flank.
    pec_pts = [(-0.10, -0.10), (-0.32, -0.35), (-0.06, -0.39), (0.10, -0.20)]
    pec = artlib.prism_polygon(prefix + '_pectoral', pec_pts, depth=0.075, mat=mat, loc=(0, -0.30, 0),
                               bevel=0.050, segments=5, smooth=True)
    # Integrate all parts into one continuous gummy volume.
    joined = artlib.join_objects([body, tail, dorsal, pec], prefix + '_joined')
    joined = artlib.remesh_voxel(joined, voxel_size=0.032, smooth_iterations=3)
    # Small, less anthropomorphic eye; no cartoon mouth tube.
    artlib.uv_sphere(prefix + '_eye_white', loc=(0.59, -0.28, 0.12),
                     scale=(0.105, 0.045, 0.105), mat=white, segments=28, rings=14)
    artlib.uv_sphere(prefix + '_eye_pupil', loc=(0.63, -0.315, 0.125),
                     scale=(0.058, 0.030, 0.058), mat=dark, segments=28, rings=14)
    artlib.uv_sphere(prefix + '_eye_glint', loc=(0.655, -0.338, 0.155),
                     scale=(0.018, 0.010, 0.018), mat=white, segments=16, rings=8)
    return joined


# ---------------------------------------------------------------------------
# Color Bomb
# ---------------------------------------------------------------------------

def make_color_bomb(prefix='candy-color-bomb', scale=1.0, loc=(0, 0, 0), decorations=46):
    choc_mat = make_confection_material(prefix + '_choc', '#32120A', 'chocolate')
    sphere = artlib.uv_sphere(prefix + '_sphere', loc=loc, scale=(1.04 * scale, 0.92 * scale, 1.04 * scale),
                              mat=choc_mat, segments=72, rings=36)
    pearl_colors = [
        '#F81018', '#FF7A00', '#FFD400', '#22D000', '#0064FF', '#B000FF',
        '#F4F5F8', '#FFE9A8',
    ]
    mats = []
    for i, c in enumerate(pearl_colors):
        mats.append(make_confection_material(prefix + f'_pearl_{i}', c, 'pearl'))
    rng = random.Random(4271)
    chosen = []  # (x, y, z, radius)
    tries = 0
    while len(chosen) < decorations and tries < 20000:
        tries += 1
        z = rng.uniform(-0.96, 0.96)
        phi = rng.uniform(-pi * 0.98, pi * 0.98)
        r_xy = sqrt(max(0.0, 1.0 - z * z))
        x = r_xy * sin(phi)
        y = -r_xy * cos(phi)
        if y > -0.04:
            continue
        radius = rng.uniform(0.072, 0.112)
        # Deterministic Poisson-disk rejection on the front hemisphere.
        if any(((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) < (0.148 ** 2) for cx, cy, cz, _ in chosen):
            continue
        chosen.append((x, y, z, radius))
    for i, (x, y, z, radius) in enumerate(chosen):
        px = loc[0] + x * 1.04 * scale
        py = loc[1] + y * 0.92 * scale
        pz = loc[2] + z * 1.04 * scale
        normal = Vector((x / 1.04, y / 0.92, z / 1.04)).normalized()
        # Embed the pearl centre slightly below the chocolate surface so the
        # visible cap is a spherical dragee with a contact shadow.
        pos = Vector((px, py, pz)) + normal * (-0.018 * scale)
        mat = mats[i % len(mats)]
        artlib.uv_sphere(prefix + f'_pearl_{i}', loc=pos,
                         scale=(radius * scale, radius * 0.90 * scale, radius * scale),
                         mat=mat, segments=28, rings=14)
    return sphere


# ---------------------------------------------------------------------------
# Scene / lighting helpers
# ---------------------------------------------------------------------------

def setup_scene(view_transform: str | None = None):
    scene = artlib.setup_scene(with_lights=False, view_transform=view_transform or RENDER_CONFIG['view_transform'])
    # Replace environment strength with the lower authentic studio ambient.
    if scene.world and scene.world.use_nodes:
        bg = next((n for n in scene.world.node_tree.nodes if n.type == 'BACKGROUND'), None)
        if bg:
            bg.inputs['Color'].default_value = (0.5, 0.5, 0.5, 1.0)
            bg.inputs['Strength'].default_value = RENDER_CONFIG['world_strength']
    return scene


def configure_lighting(scene, rig=None, enabled=('key', 'strip', 'fill', 'rim'),
                       world_strength=0.035, world_color=(0.5, 0.5, 0.5)):
    for obj in list(bpy.data.objects):
        if obj.type == 'LIGHT':
            bpy.data.objects.remove(obj, do_unlink=True)
    rig = rig or LIGHT_RIG
    lights = {}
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
        lights[name] = obj
    for name, obj in lights.items():
        obj.hide_render = name not in enabled
    if scene.world and scene.world.use_nodes:
        bg = next((n for n in scene.world.node_tree.nodes if n.type == 'BACKGROUND'), None)
        if bg:
            bg.inputs['Color'].default_value = (*world_color, 1.0)
            bg.inputs['Strength'].default_value = world_strength
    return lights


def reset_render(scene, resolution=512, samples=32, depth='8', color_mode='RGBA',
                 film_transparent=True, view_transform=None, exposure=None):
    r = scene.render
    r.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    if isinstance(resolution, (tuple, list)):
        r.resolution_x, r.resolution_y = resolution
    else:
        r.resolution_x = r.resolution_y = resolution
    r.resolution_percentage = 100
    r.film_transparent = film_transparent
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = color_mode
    r.image_settings.color_depth = depth
    r.image_settings.compression = 35
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.01
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 12
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 6
    scene.cycles.transmission_bounces = 8
    if view_transform:
        scene.view_settings.view_transform = view_transform
    try:
        scene.view_settings.look = 'None'
    except Exception:
        pass
    scene.view_settings.exposure = RENDER_CONFIG.get('exposure', 0.0) if exposure is None else exposure
    scene.view_settings.gamma = 1.0


def clear_scene(scene):
    artlib.clear_assets(scene)
    for mat in list(bpy.data.materials):
        if mat.users == 0:
            bpy.data.materials.remove(mat)


def visible_renderable_objects():
    return [o for o in bpy.context.scene.objects
            if o.type in {'MESH', 'CURVE', 'FONT', 'SURFACE'} and not o.hide_render]


def world_bbox(objects):
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    deps = bpy.context.evaluated_depsgraph_get()
    for obj in objects:
        ev = obj.evaluated_get(deps)
        for corner in ev.bound_box:
            w = ev.matrix_world @ Vector(corner)
            lo.x = min(lo.x, w.x); lo.y = min(lo.y, w.y); lo.z = min(lo.z, w.z)
            hi.x = max(hi.x, w.x); hi.y = max(hi.y, w.y); hi.z = max(hi.z, w.z)
    return lo, hi


def set_camera_box(scene, objects, occupancy=0.84):
    camera = bpy.data.objects.get('CAM_Main')
    if camera is None:
        return
    lo, hi = world_bbox(objects)
    cx = (lo.x + hi.x) * 0.5
    cz = (lo.z + hi.z) * 0.5
    width = hi.x - lo.x
    height = hi.z - lo.z
    camera.location = (cx, -10.0, cz)
    camera.rotation_euler = (pi / 2.0, 0.0, 0.0)
    camera.data.ortho_scale = max(width, height) / max(0.1, occupancy)


def measure_alpha(path: Path):
    import numpy as np
    img = bpy.data.images.load(str(path), check_existing=False)
    w, h = img.size
    pixels = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(pixels)
    alpha = pixels.reshape(h, w, 4)[:, :, 3]
    cov = float((alpha > 0.02).mean())
    bpy.data.images.remove(img)
    return cov


def frame_to_coverage(scene, objects, target_coverage, preview_path: Path, occupancy=0.84, samples=8):
    preview_path.parent.mkdir(parents=True, exist_ok=True)
    set_camera_box(scene, objects, occupancy)
    cam = bpy.data.objects['CAM_Main']
    reset_render(scene, resolution=160, samples=samples, depth='8')
    scene.render.filepath = str(preview_path)
    bpy.ops.render.render(write_still=True)
    cov = measure_alpha(preview_path)
    if cov > 1e-5 and target_coverage:
        factor = math.sqrt(target_coverage / cov)
        cam.data.ortho_scale = max(0.15, cam.data.ortho_scale / factor)
        scene.render.filepath = str(preview_path)
        bpy.ops.render.render(write_still=True)
        cov2 = measure_alpha(preview_path)
        if cov2 > 1e-5:
            factor2 = math.sqrt(target_coverage / cov2)
            if abs(factor2 - 1.0) > 0.008:
                cam.data.ortho_scale = max(0.15, cam.data.ortho_scale / factor2)
    if preview_path.exists():
        preview_path.unlink()
    return cam.data.ortho_scale
