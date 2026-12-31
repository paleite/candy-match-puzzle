"""Render canonical booster and starter-booster icons.

Usage:
    blender -b --python tools/blender/render_booster_art.py -- \
        --out docs/artwork/source --samples 64

The script renders the six runtime booster PNGs (256x256 RGBA) with the shared
studio rig and frames each silhouette to a consistent 86% bounding-box
footprint. Geometry and materials live in `tools/blender/artlib.py`.
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

TOOLS_DIR = Path(__file__).resolve().parent
REPO_ROOT = TOOLS_DIR.parents[1]
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import artlib  # noqa: E402

BOOSTERS = {
    'booster-hammer': artlib.make_booster_hammer,
    'booster-free-switch': artlib.make_booster_free_switch,
    'booster-stripe-brush': artlib.make_booster_stripe_brush,
    'booster-extra-moves': artlib.make_booster_extra_moves,
    'booster-start-color-bomb': artlib.make_booster_start_color_bomb,
    'booster-start-striped-wrapped': artlib.make_booster_start_striped_wrapped,
}


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=REPO_ROOT / 'docs' / 'artwork' / 'source')
    parser.add_argument('--samples', type=int, default=64)
    parser.add_argument('--resolution', type=int, default=256)
    parser.add_argument('--occupancy', type=float, default=0.86)
    parser.add_argument('--only', default='', help='Comma-separated asset ids to render')
    return parser.parse_args(argv)


def world_bbox(objects):
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    found = False
    for obj in objects:
        ev = obj.evaluated_get(deps)
        try:
            mesh = ev.to_mesh()
            coords = [obj.matrix_world @ v.co for v in mesh.vertices]
            ev.to_mesh_clear()
        except Exception:
            coords = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
        for co in coords:
            lo.x = min(lo.x, co.x); hi.x = max(hi.x, co.x)
            lo.y = min(lo.y, co.y); hi.y = max(hi.y, co.y)
            lo.z = min(lo.z, co.z); hi.z = max(hi.z, co.z)
            found = True
    return (lo, hi) if found else None


def frame_objects(scene, occupancy):
    objects = [o for o in scene.objects if o.type in {'MESH', 'CURVE', 'FONT', 'SURFACE'} and not o.hide_render]
    box = world_bbox(objects)
    if box is None:
        return
    lo, hi = box
    cx = (lo.x + hi.x) * 0.5
    cz = (lo.z + hi.z) * 0.5
    width = max(hi.x - lo.x, 1e-3)
    height = max(hi.z - lo.z, 1e-3)
    camera = bpy.data.objects['CAM_Main']
    camera.location = (cx, -10.0, cz)
    camera.rotation_euler = (math.pi / 2.0, 0.0, 0.0)
    camera.data.ortho_scale = max(width, height, 0.2) / occupancy
    scene.camera = camera


def main():
    args = parse_args()
    out = args.out if args.out.is_absolute() else REPO_ROOT / args.out
    out.mkdir(parents=True, exist_ok=True)
    selected = [name.strip() for name in args.only.split(',') if name.strip()]
    scene = artlib.setup_scene(with_lights=True, light_rig=artlib.LIGHT_RIG)
    scene.render.resolution_x = args.resolution
    scene.render.resolution_y = args.resolution
    scene.cycles.samples = args.samples
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.color_depth = '8'
    scene.render.film_transparent = True
    for asset_id, builder in BOOSTERS.items():
        if selected and asset_id not in selected:
            continue
        artlib.clear_assets(scene)
        builder(asset_id)
        frame_objects(scene, args.occupancy)
        scene.render.filepath = str(out / f'{asset_id}.png')
        bpy.ops.render.render(write_still=True)
        print(f'[booster] {asset_id} -> {scene.render.filepath}', flush=True)


if __name__ == '__main__':
    main()
