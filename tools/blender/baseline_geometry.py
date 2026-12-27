"""Baseline regular-candy geometry for before/after comparisons.

This reproduces the geometry builders from the production Blender art library
that generated the original 256px EEVEE textures now kept under docs/artwork/source/.
Only the regular-candy shapes are included here; the full original pipeline is
preserved in tools/blender/artlib.py history and the rendered production PNGs
remain untouched as the visual baseline.

The builders accept a material so the same shapes can be rendered with the
neutral clay look used by the refinement comparison sheets.
"""

from __future__ import annotations

import math
from math import exp, pi

import bpy

import artlib


def bean_shape(x, y, z):
    sx = 0.78
    sy = 0.64
    sz = 1.18
    bx = x * sx
    by = y * sy
    bz = z * sz
    curve = 0.34 * (z * z - 0.32)
    ind = 0.22 * max(x, 0.0) * exp(-(z / 0.58) ** 2)
    return (bx + curve - ind, by, bz)


def lemon_shape(x, y, z):
    sx, sy, sz = 1.02, 0.68, 1.14
    t = (z + 1.0) * 0.5
    factor = 1.0 - 0.34 * (t ** 1.7) + 0.06 * exp(-((t - 0.18) / 0.25) ** 2)
    return (x * sx * factor, y * sy * factor, z * sz)


def make_red_bean(prefix, mat=None):
    mat = mat or artlib.candy_material(prefix + '_mat', artlib.PALETTE['red'], 'sugar')
    return artlib.deformed_sphere(prefix + '_red', bean_shape, mat)


def make_orange_lozenge(prefix, mat=None):
    mat = mat or artlib.candy_material(prefix + '_mat', artlib.PALETTE['orange'], 'sugar')
    return artlib.uv_sphere(prefix + '_orange', scale=(1.34, 0.72, 0.68), mat=mat, segments=64, rings=32)


def make_yellow_drop(prefix, mat=None):
    mat = mat or artlib.candy_material(prefix + '_mat', artlib.PALETTE['yellow'], 'sugar')
    return artlib.deformed_sphere(prefix + '_yellow', lemon_shape, mat)


def make_green_chiclet(prefix, mat=None):
    mat = mat or artlib.candy_material(prefix + '_mat', artlib.PALETTE['green'], 'sugar')
    return artlib.rounded_box(prefix + '_green', size=(2.08, 0.80, 2.08), radius=0.44, mat=mat, segments=10)


def make_blue_disc(prefix, mat=None):
    mat = mat or artlib.candy_material(prefix + '_mat', artlib.PALETTE['blue'], 'sugar')
    obj = artlib.cylinder(prefix + '_blue', radius=1.06, depth=0.46, mat=mat, vertices=96,
                          rotation=(pi / 2.0, 0.0, 0.0), bevel=0.20, segments=10)
    artlib.set_active(obj)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    return obj


def make_purple_cluster(prefix, mat=None):
    mat = mat or artlib.candy_material(prefix + '_mat', artlib.PALETTE['purple'], 'gummy')
    lobes = [
        artlib.uv_sphere(prefix + '_lobe_c', scale=(0.72, 0.62, 0.72), mat=mat, segments=40, rings=20)
    ]
    for i in range(5):
        a = pi / 2 + i * 2 * pi / 5
        px = 0.54 * math.cos(a)
        pz = 0.54 * math.sin(a)
        lobes.append(artlib.uv_sphere(prefix + f'_lobe_{i}', loc=(px, 0.02 * math.sin(a), pz),
                                      scale=(0.56, 0.52, 0.56), mat=mat, segments=40, rings=20))
    joined = artlib.join_objects(lobes, prefix + '_purple_joined')
    return artlib.remesh_voxel(joined, voxel_size=0.052, smooth_iterations=2)


BASELINE_BUILDERS = {
    'red': make_red_bean,
    'orange': make_orange_lozenge,
    'yellow': make_yellow_drop,
    'green': make_green_chiclet,
    'blue': make_blue_disc,
    'purple': make_purple_cluster,
}


def build_baseline(color, prefix=None, mat=None):
    prefix = prefix or f'legacy_{color}'
    return BASELINE_BUILDERS[color](prefix, mat=mat)
