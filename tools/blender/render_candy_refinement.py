"""Render refined regular-candy artwork and comparison evidence.

This script uses the existing production Blender source (tools/blender/artlib.py)
and extends it with the geometry/look-development pass described in the
artwork refinement brief. It never writes into public/assets/images/; all
master renders, comparison views and metadata go to
docs/artwork/refinement/ for review.

Run headless from the repository root:

    blender -b --python tools/blender/render_candy_refinement.py -- \
        --out docs/artwork/refinement --stage all

Stages: masters, comparison, variants, lighting, material, color, diagnostics.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

TOOLS_DIR = Path(__file__).resolve().parent
REPO_ROOT = TOOLS_DIR.parents[1]
sys.path.insert(0, str(TOOLS_DIR))

import artlib  # noqa: E402
import baseline_geometry  # noqa: E402

DEFAULT_OUT = REPO_ROOT / 'docs' / 'artwork' / 'refinement'
FAMILIES = ('green', 'blue', 'orange', 'red', 'purple', 'yellow')
SLOTS = {'green': -5.5, 'blue': -3.3, 'orange': -1.1, 'red': 1.1, 'purple': 3.3, 'yellow': 5.5}

# Optical-weight targets: occupied alpha coverage after the reference board
# hierarchy is scaled to a slightly lighter green anchor for the thicker 3D
# forms. Existing production coverages are recorded separately for baseline
# comparison; they are diagnostics, not equal-area constraints.
CANDIDATE_TARGETS = {
    'green': 0.600,
    'blue': 0.520,
    'orange': 0.260,
    'red': 0.310,
    'purple': 0.470,
    'yellow': 0.400,
}
CURRENT_COVERAGE = {
    'green': 0.6623,
    'blue': 0.5365,
    'orange': 0.2742,
    'red': 0.3270,
    'purple': 0.4994,
    'yellow': 0.4332,
}
WRAPPED_TARGET = 0.482


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', default=str(DEFAULT_OUT))
    p.add_argument('--stage', default='all',
                   help='all or comma list: masters,compat,comparison,variants,lighting,material,color,diagnostics')
    p.add_argument('--master-samples', type=int, default=128)
    p.add_argument('--special-samples', type=int, default=32)
    p.add_argument('--view-samples', type=int, default=32)
    return p.parse_args(argv)


def ensure_dirs(out: Path):
    for sub in ('', 'masters', 'candidates', 'renders', 'comparison', 'variants',
                'lighting', 'material', 'color', 'diagnostics', 'views', 'tmp'):
        (out / sub).mkdir(parents=True, exist_ok=True)


def reset_render(scene, resolution=512, samples=32, depth='8', color_mode='RGBA',
                 film_transparent=True, view_transform=None):
    r = scene.render
    r.engine = 'CYCLES'
    if isinstance(resolution, (tuple, list)):
        r.resolution_x, r.resolution_y = resolution
    else:
        r.resolution_x = resolution
        r.resolution_y = resolution
    r.resolution_percentage = 100
    r.film_transparent = film_transparent
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = color_mode
    r.image_settings.color_depth = depth
    r.image_settings.compression = 30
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
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0


def configure_lighting(scene, rig=None, enabled=('key', 'fill', 'rim'),
                       world_strength=0.15, world_color=(0.5, 0.5, 0.5)):
    for obj in list(bpy.data.objects):
        if obj.type == 'LIGHT':
            bpy.data.objects.remove(obj, do_unlink=True)
    rig = rig or artlib.LIGHT_RIG
    lights = artlib.add_studio_lights(scene, rig)
    for name, obj in lights.items():
        obj.hide_render = name not in enabled
    if scene.world and scene.world.use_nodes:
        bg = next((n for n in scene.world.node_tree.nodes if n.type == 'BACKGROUND'), None)
        if bg:
            bg.inputs['Color'].default_value = (*world_color, 1.0)
            bg.inputs['Strength'].default_value = world_strength
    return lights


def clay_material(name='Clay'):
    return artlib.make_material(name, '#B8B8B8', roughness=0.56, ior=1.45, specular=0.35,
                                coat=0.0, coat_roughness=0.5, bump_strength=0.0, metallic=0.0)


def emission_material(name, color=(1.0, 1.0, 1.0, 1.0), strength=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    em = nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = color
    em.inputs['Strength'].default_value = strength
    links.new(em.outputs[0], out.inputs['Surface'])
    return mat


def replace_material(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def set_bsdf_overrides(obj, *, roughness=None, coat=None, subsurface=None,
                       transmission=None, ior=None, coat_roughness=None):
    for slot in obj.data.materials:
        if slot is None or not slot.use_nodes:
            continue
        bsdf = next((n for n in slot.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf is None:
            continue
        if roughness is not None:
            bsdf.inputs['Roughness'].default_value = roughness
        if coat is not None:
            bsdf.inputs['Coat Weight'].default_value = coat
        if coat_roughness is not None:
            bsdf.inputs['Coat Roughness'].default_value = coat_roughness
        if subsurface is not None:
            bsdf.inputs['Subsurface Weight'].default_value = subsurface
            try:
                bsdf.inputs['Subsurface Radius'].default_value = (1.0, 0.45, 0.28)
                bsdf.inputs['Subsurface Scale'].default_value = 0.25
            except Exception:
                pass
        if transmission is not None:
            bsdf.inputs['Transmission Weight'].default_value = transmission
        if ior is not None:
            bsdf.inputs['IOR'].default_value = ior


def visible_renderable_objects():
    out = []
    for obj in bpy.data.objects:
        if obj.get('persistent'):
            continue
        if obj.hide_render:
            continue
        if obj.type in {'MESH', 'CURVE', 'FONT', 'META', 'SURFACE'}:
            out.append(obj)
    return out


def world_bbox(objects):
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    min_x = min_y = min_z = 1e9
    max_x = max_y = max_z = -1e9
    found = False
    for obj in objects:
        ev = obj.evaluated_get(dg)
        try:
            mesh = ev.to_mesh(preserve_all_data_layers=False, depsgraph=dg)
        except Exception:
            mesh = None
        if mesh is None:
            continue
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
    if not found:
        return None
    return (min_x, max_x, min_y, max_y, min_z, max_z)


def measure_alpha(path: Path):
    img = bpy.data.images.load(str(path), check_existing=False)
    w, h = img.size
    pixels = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(pixels)
    alpha = pixels.reshape(h, w, 4)[:, :, 3]
    cov = float((alpha > 0.02).mean())
    occupied = float(alpha.mean())
    bpy.data.images.remove(img)
    return cov, occupied


def set_camera_box(scene, objects, occupancy=0.84):
    box = world_bbox(objects)
    if box is None:
        return
    min_x, max_x, min_y, max_y, min_z, max_z = box
    cx = 0.5 * (min_x + max_x)
    cz = 0.5 * (min_z + max_z)
    width = max_x - min_x
    height = max_z - min_z
    cam = bpy.data.objects['CAM_Main']
    cam.location = (cx, -10.0, cz)
    cam.rotation_euler = (math.pi / 2.0, 0.0, 0.0)
    cam.data.ortho_scale = max(width, height, 0.2) / occupancy
    scene.camera = cam
    return cam


def frame_to_coverage(scene, objects, target_coverage, preview_path: Path, occupancy=0.84):
    set_camera_box(scene, objects, occupancy)
    cam = bpy.data.objects['CAM_Main']
    reset_render(scene, resolution=192, samples=8, depth='8')
    scene.render.filepath = str(preview_path)
    bpy.ops.render.render(write_still=True)
    cov, _ = measure_alpha(preview_path)
    if cov > 1e-5 and target_coverage:
        factor = math.sqrt(target_coverage / cov)
        cam.data.ortho_scale = max(0.15, cam.data.ortho_scale / factor)
        # Second preview corrects the small nonlinearity from alpha thresholding.
        scene.render.filepath = str(preview_path)
        bpy.ops.render.render(write_still=True)
        cov2, _ = measure_alpha(preview_path)
        if cov2 > 1e-5:
            factor2 = math.sqrt(target_coverage / cov2)
            if abs(factor2 - 1.0) > 0.008:
                cam.data.ortho_scale = max(0.15, cam.data.ortho_scale / factor2)
    if preview_path.exists():
        preview_path.unlink()
    return cam.data.ortho_scale


def render_shot(scene, path: Path, resolution, samples, depth='8', view_transform=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    reset_render(scene, resolution=resolution, samples=samples, depth=depth,
                 view_transform=view_transform)
    scene.render.filepath = str(path)
    t = time.time()
    bpy.ops.render.render(write_still=True)
    print(f'[shot] {path.name}: {time.time() - t:.1f}s', flush=True)


def build_selected(color, prefix=None, mat=None, params=None, stripes=None):
    if color == 'purple' and mat is None:
        return artlib.make_regular_candy(color, prefix=prefix, stripes=stripes)
    if mat is not None:
        fn = {
            'blue': artlib.build_blue,
            'green': artlib.build_green,
            'orange': artlib.build_orange,
            'red': artlib.build_red,
            'yellow': artlib.build_yellow,
            'purple': artlib.build_purple,
        }[color]
        return fn(prefix or f'refined_{color}', mat, params=params)
    obj = artlib.make_regular_candy(color, prefix=prefix, stripes=stripes)
    if params:
        # Rebuild with explicit overrides so all geometry parameters are honored.
        artlib.clear_assets(scene)
        fn = {
            'blue': artlib.build_blue,
            'green': artlib.build_green,
            'orange': artlib.build_orange,
            'red': artlib.build_red,
            'yellow': artlib.build_yellow,
            'purple': artlib.build_purple,
        }[color]
        mat = artlib.candy_material(f'{prefix or color}_mat', artlib.PALETTE[color],
                                    'gummy' if color == 'purple' else 'sugar')
        return fn(prefix or f'refined_{color}', mat, params=params)
    return obj


def scene_reset(scene):
    artlib.clear_assets(scene)
    # clear_assets preserves persistent camera/lights and removes materials.
    for mat in list(bpy.data.materials):
        if mat.users == 0:
            bpy.data.materials.remove(mat)


def shot_entry(name, rel_path, family, stage, view, **extra):
    entry = {
        'name': name,
        'file': str(rel_path),
        'family': family,
        'stage': stage,
        'view': view,
    }
    entry.update(extra)
    return entry


def selected_params_json():
    def convert(value):
        if isinstance(value, tuple):
            return list(value)
        if isinstance(value, dict):
            return {k: convert(v) for k, v in value.items()}
        return value
    return convert(artlib.REGULAR_CANDY_PARAMS)


# ---------------------------------------------------------------------------
# Stage: masters (production-compatible candidate sources)
# ---------------------------------------------------------------------------

def render_masters(scene, out: Path, shots, args):
    temp = out / 'tmp' / 'preview.png'
    # Regular normal candies: 1024 master, 128 samples, 16-bit RGBA.
    for color in FAMILIES:
        scene_reset(scene)
        obj = artlib.make_regular_candy(color, prefix=f'master_{color}')
        frame_to_coverage(scene, [obj], CANDIDATE_TARGETS[color], temp)
        rel = Path('masters') / f'candy-{color}-normal.png'
        render_shot(scene, out / rel, 1024, args.master_samples, depth='16')
        shots.append(shot_entry(f'candy-{color}-normal', rel, color, 'masters', 'front',
                                resolution=1024, samples=args.master_samples,
                                target_coverage=CANDIDATE_TARGETS[color],
                                view_transform='Khronos PBR Neutral',
                                material='refined sugar' if color != 'purple' else 'refined gummy',
                                notes='Regular candy production candidate master; 16-bit RGBA.'))
    # Striped regular candies conform through the existing Generated-coordinate material.
    for color in FAMILIES:
        for orientation in ('horizontal', 'vertical'):
            scene_reset(scene)
            obj = artlib.make_regular_candy(color, prefix=f'master_{color}_{orientation}', stripes=orientation)
            frame_to_coverage(scene, [obj], CANDIDATE_TARGETS[color], temp)
            rel = Path('masters') / f'candy-{color}-{orientation}.png'
            render_shot(scene, out / rel, 1024, args.special_samples, depth='16')
            shots.append(shot_entry(f'candy-{color}-{orientation}', rel, color, 'masters', 'front',
                                    resolution=1024, samples=args.special_samples,
                                    target_coverage=CANDIDATE_TARGETS[color],
                                    view_transform='Khronos PBR Neutral',
                                    material='refined striped sugar' if color != 'purple' else 'refined striped gummy',
                                    notes='Striped variant inherits selected geometry and refined material.'))
    # Wrapped candies keep their wrapper and inherit the revised inner body.
    for color in FAMILIES:
        scene_reset(scene)
        artlib.make_wrapped(f'master_wrapped_{color}', color)
        objs = visible_renderable_objects()
        frame_to_coverage(scene, objs, WRAPPED_TARGET, temp)
        rel = Path('masters') / f'candy-{color}-wrapped.png'
        render_shot(scene, out / rel, 1024, args.special_samples, depth='16')
        shots.append(shot_entry(f'candy-{color}-wrapped', rel, color, 'masters', 'front',
                                resolution=1024, samples=args.special_samples,
                                target_coverage=WRAPPED_TARGET,
                                view_transform='Khronos PBR Neutral',
                                material='refined sugar body + retained wrapper',
                                notes='Wrapper silhouette retained; inner regular body uses revised geometry.'))


# ---------------------------------------------------------------------------
# Stage: compatibility candidates (fish / color bomb)
# ---------------------------------------------------------------------------

FISH_TARGET = 0.362
COLOR_BOMB_TARGET = 0.475


def render_specials(scene, out: Path, shots, args):
    """Render fish and color-bomb candidates with preserved geometry and refined look."""
    temp = out / 'tmp' / 'preview.png'
    for color in FAMILIES:
        scene_reset(scene)
        artlib.make_fish(f'master_fish_{color}', color)
        objs = visible_renderable_objects()
        frame_to_coverage(scene, objs, FISH_TARGET, temp)
        rel = Path('masters') / f'candy-{color}-fish.png'
        render_shot(scene, out / rel, 1024, args.special_samples, depth='16')
        shots.append(shot_entry(f'candy-{color}-fish', rel, color, 'compat', 'front',
                                resolution=1024, samples=args.special_samples,
                                target_coverage=FISH_TARGET,
                                view_transform='Khronos PBR Neutral',
                                material='refined gummy (preserved fish geometry)',
                                notes='Fish geometry preserved; refined gummy material and studio rig applied.'))
    scene_reset(scene)
    artlib.make_color_bomb(prefix='master_color_bomb')
    objs = visible_renderable_objects()
    frame_to_coverage(scene, objs, COLOR_BOMB_TARGET, temp)
    rel = Path('masters') / 'candy-color-bomb.png'
    render_shot(scene, out / rel, 1024, args.special_samples, depth='16')
    shots.append(shot_entry('candy-color-bomb', rel, 'color-bomb', 'compat', 'front',
                            resolution=1024, samples=args.special_samples,
                            target_coverage=COLOR_BOMB_TARGET,
                            view_transform='Khronos PBR Neutral',
                            material='retained chocolate + refined studio rig',
                            notes='Chocolate sphere and sugar decorations preserved; refined studio rig and Khronos PBR Neutral applied.'))


# ---------------------------------------------------------------------------
# Stage: geometry comparison and QA views
# ---------------------------------------------------------------------------

def order_objects_for_single(objs):
    objs = [o for o in objs if o.type in {'MESH', 'CURVE', 'FONT', 'META', 'SURFACE'}]
    objs.sort(key=lambda o: o.name)
    return objs


def render_comparison(scene, out: Path, shots, args):
    temp = out / 'tmp' / 'preview.png'
    # Existing clay and revised clay, plus side, three-quarter, wireframe,
    # silhouette and diagnostic views for the six selected families.
    for color in FAMILIES:
        # Existing geometry, neutral clay, front view.
        scene_reset(scene)
        clay = clay_material('Clay_Legacy')
        legacy = baseline_geometry.build_baseline(color, prefix=f'legacyclay_{color}', mat=clay)
        frame_to_coverage(scene, [legacy], CURRENT_COVERAGE[color], temp)
        rel = Path('comparison') / f'legacy-clay-{color}.png'
        render_shot(scene, out / rel, 512, args.view_samples, depth='8')
        shots.append(shot_entry(f'legacy-clay-{color}', rel, color, 'comparison', 'front-clay',
                                resolution=512, samples=args.view_samples,
                                target_coverage=CURRENT_COVERAGE[color],
                                note='Legacy mesh rendered with neutral clay under the refined studio rig.'))

        # Revised geometry, neutral clay, front view.
        scene_reset(scene)
        clay = clay_material('Clay_Refined')
        refined = build_selected(color, prefix=f'refinedclay_{color}', mat=clay)
        frame_to_coverage(scene, [refined], CANDIDATE_TARGETS[color], temp)
        rel = Path('comparison') / f'revised-clay-{color}.png'
        render_shot(scene, out / rel, 512, args.view_samples, depth='8')
        shots.append(shot_entry(f'revised-clay-{color}', rel, color, 'comparison', 'front-clay',
                                resolution=512, samples=args.view_samples,
                                target_coverage=CANDIDATE_TARGETS[color],
                                note='Selected refined mesh rendered with the same neutral clay.'))

        # Side profile (neutral clay, yaw 90 degrees).
        scene_reset(scene)
        clay = clay_material('Clay_Side')
        side = build_selected(color, prefix=f'side_{color}', mat=clay)
        side.rotation_euler[2] = math.radians(90.0)
        frame_to_coverage(scene, [side], CANDIDATE_TARGETS[color] * 0.82, temp, occupancy=0.80)
        rel = Path('comparison') / f'side-clay-{color}.png'
        render_shot(scene, out / rel, 512, args.view_samples, depth='8')
        shots.append(shot_entry(f'side-clay-{color}', rel, color, 'comparison', 'side-clay',
                                resolution=512, samples=args.view_samples,
                                target_coverage=CANDIDATE_TARGETS[color] * 0.82,
                                note='Side profile showing thickness and molded relief.'))

        # Three-quarter view (textured, yaw -35 degrees).
        scene_reset(scene)
        threeq = artlib.make_regular_candy(color, prefix=f'threeq_{color}')
        threeq.rotation_euler[2] = math.radians(-35.0)
        frame_to_coverage(scene, [threeq], CANDIDATE_TARGETS[color], temp)
        rel = Path('comparison') / f'three-quarter-{color}.png'
        render_shot(scene, out / rel, 512, max(48, args.view_samples), depth='8')
        shots.append(shot_entry(f'three-quarter-{color}', rel, color, 'comparison', 'three-quarter',
                                resolution=512, samples=max(48, args.view_samples),
                                target_coverage=CANDIDATE_TARGETS[color],
                                note='Three-quarter textured view of the selected refined form.'))

        # Wireframe/topology view: frame before adding the wireframe modifier.
        scene_reset(scene)
        clay = clay_material('Clay_Frame')
        wf = build_selected(color, prefix=f'wire_{color}', mat=clay)
        frame_to_coverage(scene, [wf], CANDIDATE_TARGETS[color], temp)
        wire_mat = emission_material('Wire_Emission', (0.86, 0.92, 1.0, 1.0), 1.0)
        replace_material(wf, wire_mat)
        mod = wf.modifiers.new('RefinementWireframe', 'WIREFRAME')
        mod.thickness = 0.010 if color != 'purple' else 0.006
        mod.use_replace = True
        mod.use_even_offset = True
        rel = Path('comparison') / f'wireframe-{color}.png'
        render_shot(scene, out / rel, 512, 12, depth='8')
        shots.append(shot_entry(f'wireframe-{color}', rel, color, 'comparison', 'wireframe',
                                resolution=512, samples=12,
                                note='Topology/edge-flow diagnostic; actual mesh edges via Wireframe modifier.'))

        # Silhouette-only view.
        scene_reset(scene)
        sil_mat = emission_material('Silhouette', (1.0, 1.0, 1.0, 1.0), 1.0)
        sil = build_selected(color, prefix=f'sil_{color}', mat=sil_mat)
        frame_to_coverage(scene, [sil], CANDIDATE_TARGETS[color], temp)
        rel = Path('comparison') / f'silhouette-{color}.png'
        render_shot(scene, out / rel, 512, 8, depth='8')
        shots.append(shot_entry(f'silhouette-{color}', rel, color, 'comparison', 'silhouette',
                                resolution=512, samples=8,
                                note='Silhouette-only geometry view; lighting and material removed.'))


# ---------------------------------------------------------------------------
# Stage: controlled geometry variants
# ---------------------------------------------------------------------------

VARIANT_SPECS = {
    'blue': [
        ('subtle-ridge', {'ridge_protrusion': 0.025}, 'Ridge protrusion 0.025 (subtle)'),
        ('medium-ridge', {'ridge_protrusion': 0.050}, 'Ridge protrusion 0.050 (selected medium)'),
        ('pronounced-ridge', {'ridge_protrusion': 0.065}, 'Ridge protrusion 0.065 (pronounced)'),
    ],
    'green': [
        ('waist-02', {'waist_depth': 0.02}, 'Waist depth 2% of width'),
        ('waist-04', {'waist_depth': 0.04}, 'Waist depth 4% of width'),
        ('waist-06', {'waist_depth': 0.06}, 'Waist depth 6% of width'),
    ],
    'orange': [
        ('aspect-065', {'width_to_height': 0.65}, 'Width/height 0.65'),
        ('aspect-072', {'width_to_height': 0.72}, 'Width/height 0.72'),
        ('aspect-080', {'width_to_height': 0.80}, 'Width/height 0.80'),
    ],
}


def render_variants(scene, out: Path, shots, args):
    temp = out / 'tmp' / 'preview.png'
    for color, variants in VARIANT_SPECS.items():
        for suffix, overrides, label in variants:
            full_params = dict(artlib.REGULAR_CANDY_PARAMS[color])
            full_params.update(overrides)
            # Neutral clay.
            scene_reset(scene)
            clay = clay_material('Clay_Variant')
            obj = build_selected(color, prefix=f'variant_{color}_{suffix}_clay', mat=clay, params=overrides)
            frame_to_coverage(scene, [obj], CANDIDATE_TARGETS[color], temp)
            rel = Path('variants') / f'{color}-{suffix}-clay.png'
            render_shot(scene, out / rel, 480, args.view_samples, depth='8')
            shots.append(shot_entry(f'{color}-{suffix}-clay', rel, color, 'variants', 'front-clay',
                                    resolution=480, samples=args.view_samples,
                                    variant=suffix, label=label, parameters=full_params,
                                    note='Controlled variant sweep with one principal geometry parameter varied.'))
            # Refined textured.
            scene_reset(scene)
            mat = artlib.candy_material(f'variant_{color}_{suffix}_mat', artlib.PALETTE[color], 'sugar')
            obj = build_selected(color, prefix=f'variant_{color}_{suffix}', mat=mat, params=overrides)
            frame_to_coverage(scene, [obj], CANDIDATE_TARGETS[color], temp)
            rel = Path('variants') / f'{color}-{suffix}-textured.png'
            render_shot(scene, out / rel, 480, max(32, args.view_samples), depth='8')
            shots.append(shot_entry(f'{color}-{suffix}-textured', rel, color, 'variants', 'front-textured',
                                    resolution=480, samples=max(32, args.view_samples),
                                    variant=suffix, label=label, parameters=full_params,
                                    note='Same geometry variant with the refined material and studio rig.'))


# ---------------------------------------------------------------------------
# Stage: lighting ablation
# ---------------------------------------------------------------------------

LIGHTING_ABLATIONS = [
    ('key-only', ['key'], 0.15, 'Key only'),
    ('key-fill', ['key', 'fill'], 0.15, 'Key + fill'),
    ('key-fill-rim', ['key', 'fill', 'rim'], 0.15, 'Key + fill + rim (selected rig)'),
    ('key-environment', ['key'], 0.50, 'Key + neutral environment (strength 0.50)'),
    ('existing-rig', ['key', 'fill', 'rim', 'under'], 0.75, 'Existing production-style four-light rig'),
]


def render_lighting(scene, out: Path, shots, args):
    temp = out / 'tmp' / 'preview.png'
    scene_reset(scene)
    obj = artlib.make_regular_candy('blue', prefix='lighting_blue')
    frame_to_coverage(scene, [obj], CANDIDATE_TARGETS['blue'], temp)
    for suffix, enabled, world_strength, label in LIGHTING_ABLATIONS:
        if suffix == 'existing-rig':
            configure_lighting(scene, rig=artlib.LEGACY_LIGHT_RIG, enabled=enabled,
                               world_strength=world_strength, world_color=(0.105, 0.102, 0.169))
            reset_render(scene, resolution=512, samples=args.view_samples)
            scene.cycles.max_bounces = 10
        else:
            configure_lighting(scene, rig=artlib.LIGHT_RIG, enabled=enabled,
                               world_strength=world_strength, world_color=(0.5, 0.5, 0.5))
        rel = Path('lighting') / f'lighting-{suffix}.png'
        render_shot(scene, out / rel, 512, args.view_samples, depth='8')
        shots.append(shot_entry(f'lighting-{suffix}', rel, 'blue', 'lighting', 'front',
                                resolution=512, samples=args.view_samples,
                                config=suffix, label=label,
                                lights=enabled, world_strength=world_strength,
                                note='Lighting ablation on fixed refined blue geometry/material.'))
    # Restore selected rig for any later stages.
    configure_lighting(scene, rig=artlib.LIGHT_RIG, enabled=['key', 'fill', 'rim'],
                       world_strength=0.15, world_color=(0.5, 0.5, 0.5))


# ---------------------------------------------------------------------------
# Stage: material comparisons
# ---------------------------------------------------------------------------

MATERIAL_EXPERIMENTS = [
    ('roughness', 'Roughness', [(0.15, '0.15'), (0.23, '0.23 (selected)'), (0.30, '0.30')]),
    ('coat', 'Coat weight', [(0.0, '0.00'), (0.25, '0.25'), (0.45, '0.45')]),
    ('subsurface', 'Subsurface weight', [(0.0, '0.00'), (0.05, '0.05'), (0.10, '0.10')]),
    ('transmission', 'Transmission weight', [(0.0, '0.00'), (0.04, '0.04'), (0.08, '0.08')]),
]


def render_material(scene, out: Path, shots, args):
    temp = out / 'tmp' / 'preview.png'
    for suffix, label, values in MATERIAL_EXPERIMENTS:
        for index, (value, value_label) in enumerate(values):
            scene_reset(scene)
            obj = artlib.make_regular_candy('blue', prefix=f'material_{suffix}_{index}')
            set_bsdf_overrides(obj, **{suffix: value})
            frame_to_coverage(scene, [obj], CANDIDATE_TARGETS['blue'], temp)
            rel = Path('material') / f'material-{suffix}-{index + 1:02d}-{value_label.split()[0]}.png'
            render_shot(scene, out / rel, 480, max(32, args.view_samples), depth='8')
            shots.append(shot_entry(f'material-{suffix}-{value_label}', rel, 'blue', 'material', 'front',
                                    resolution=480, samples=max(32, args.view_samples),
                                    variable=suffix, value=value, value_label=value_label,
                                    label=f'{label}: {value_label}',
                                    note='Controlled material study on fixed refined blue geometry and studio rig.'))


# ---------------------------------------------------------------------------
# Stage: color management
# ---------------------------------------------------------------------------

def render_color_management(scene, out: Path, shots, args):
    """Render every family under each view transform with the studio rig fixed.

    Rendering each family individually avoids falloff bias at the ends of a wide
    lineup while keeping geometry, camera, lighting and materials identical
    across the three view transforms.
    """
    temp = out / 'tmp' / 'preview.png'
    transforms = [
        ('standard', 'Standard'),
        ('agx', 'AgX'),
        ('khronos-pbr-neutral', 'Khronos PBR Neutral (selected)'),
    ]
    for color in FAMILIES:
        scene_reset(scene)
        obj = artlib.make_regular_candy(color, prefix=f'color_mgmt_{color}')
        frame_to_coverage(scene, [obj], CANDIDATE_TARGETS[color], temp)
        for suffix, label in transforms:
            transform = label.split(' (')[0]
            rel = Path('color') / f'color-{color}-{suffix}.png'
            render_shot(scene, out / rel, 360, max(32, args.view_samples),
                        depth='8', view_transform=transform)
            shots.append(shot_entry(f'color-{color}-{suffix}', rel, color, 'color', 'front',
                                    resolution=360, samples=max(32, args.view_samples),
                                    view_transform=label,
                                    note='View-transform comparison with identical geometry, material, camera and lighting.'))


# ---------------------------------------------------------------------------
# Stage: diagnostic passes
# ---------------------------------------------------------------------------

def render_diagnostics(scene, out: Path, shots, args):
    """Export representative blue diagnostic passes as separate EXR layers.

    Cycles' view-layer passes are routed through a compositor File Output node;
    the beauty render stays a plain RGBA PNG.
    """
    temp = out / 'tmp' / 'preview.png'
    scene_reset(scene)
    obj = artlib.make_regular_candy('blue', prefix='diagnostic_blue')
    frame_to_coverage(scene, [obj], CANDIDATE_TARGETS['blue'], temp)
    camera = bpy.data.objects['CAM_Main']
    cam_loc = tuple(camera.location)
    cam_scale = camera.data.ortho_scale

    vl = bpy.context.view_layer
    passes = {
        'DiffuseColor': 'use_pass_diffuse_color',
        'DiffuseDirect': 'use_pass_diffuse_direct',
        'DiffuseIndirect': 'use_pass_diffuse_indirect',
        'GlossyDirect': 'use_pass_glossy_direct',
        'GlossyIndirect': 'use_pass_glossy_indirect',
        'Transmission': 'use_pass_transmission_direct',
        'AmbientOcclusion': 'use_pass_ambient_occlusion',
        'Normal': 'use_pass_normal',
    }
    for attr in passes.values():
        try:
            setattr(vl, attr, True)
        except Exception:
            pass
    reset_render(scene, resolution=512, samples=max(48, args.view_samples), depth='8')
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.render.filepath = str(out / 'diagnostics' / 'blue-beauty.png')
    tree = bpy.data.node_groups.new('RefinementDiagnostics', 'CompositorNodeTree')
    scene.compositing_node_group = tree
    rlayers = tree.nodes.new('CompositorNodeRLayers')
    out_node = tree.nodes.new('CompositorNodeOutputFile')
    out_node.format.file_format = 'OPEN_EXR_MULTILAYER'
    out_node.format.color_mode = 'RGBA'
    out_node.format.color_depth = '16'
    out_node.directory = str(out / 'diagnostics')
    out_node.file_name = 'blue-diagnostic'
    wanted = []
    for item_name, pass_attr in passes.items():
        if not getattr(vl, pass_attr, False):
            continue
        input_name = {
            'DiffuseColor': 'Diffuse Color',
            'DiffuseDirect': 'Diffuse Direct',
            'DiffuseIndirect': 'Diffuse Indirect',
            'GlossyDirect': 'Glossy Direct',
            'GlossyIndirect': 'Glossy Indirect',
            'Transmission': 'Transmission Direct',
            'AmbientOcclusion': 'Ambient Occlusion',
            'Normal': 'Normal',
        }[item_name]
        if input_name not in [o.name for o in rlayers.outputs]:
            continue
        try:
            out_node.file_output_items.new('RGBA', item_name)
            out_node.inputs.get(item_name)
            # Input sockets on the file output node correspond to items by name.
            sock = None
            for candidate in out_node.inputs:
                if candidate.name == item_name:
                    sock = candidate
                    break
            if sock is None:
                sock = out_node.inputs[-1]
            tree.links.new(rlayers.outputs[input_name], sock)
            wanted.append(item_name)
        except Exception as exc:
            print('[diagnostics] could not add pass', item_name, exc, flush=True)
    # Combined beauty uses the normal PNG path; the node tree only exports passes.
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.color_depth = '8'
    scene.render.filepath = str(out / 'diagnostics' / 'blue-beauty.png')
    t = time.time()
    bpy.ops.render.render(write_still=True)
    print(f'[shot] blue-beauty/diagnostic passes: {time.time() - t:.1f}s', flush=True)
    shots.append(shot_entry('blue-diagnostic-passes', Path('diagnostics') / 'blue-diagnostic.exr', 'blue',
                            'diagnostics', 'front', resolution=512,
                            samples=max(48, args.view_samples),
                            passes=wanted,
                            note='Cycles view-layer diagnostic passes exported through compositor File Output.'))
    shots.append(shot_entry('blue-beauty', Path('diagnostics') / 'blue-beauty.png', 'blue',
                            'diagnostics', 'front', resolution=512,
                            samples=max(48, args.view_samples),
                            note='Combined beauty render for the diagnostic look-dev pass.'))
    # Restore plain PNG output for any subsequent stage.
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.color_depth = '8'


def main():
    args = parse_args()
    out = Path(args.out)
    if not out.is_absolute():
        out = REPO_ROOT / out
    ensure_dirs(out)
    stages = {s.strip() for s in args.stage.split(',') if s.strip()}
    run_all = 'all' in stages

    scene = artlib.setup_scene()
    configure_lighting(scene, rig=artlib.LIGHT_RIG, enabled=['key', 'fill', 'rim'],
                       world_strength=0.15, world_color=(0.5, 0.5, 0.5))
    reset_render(scene, resolution=512, samples=32, depth='8', view_transform='Khronos PBR Neutral')

    shots = []
    if run_all or 'masters' in stages:
        render_masters(scene, out, shots, args)
    if run_all or 'compat' in stages:
        configure_lighting(scene, rig=artlib.LIGHT_RIG, enabled=['key', 'fill', 'rim'],
                           world_strength=0.15, world_color=(0.5, 0.5, 0.5))
        render_specials(scene, out, shots, args)
    if run_all or 'comparison' in stages:
        configure_lighting(scene, rig=artlib.LIGHT_RIG, enabled=['key', 'fill', 'rim'],
                           world_strength=0.15, world_color=(0.5, 0.5, 0.5))
        render_comparison(scene, out, shots, args)
    if run_all or 'variants' in stages:
        configure_lighting(scene, rig=artlib.LIGHT_RIG, enabled=['key', 'fill', 'rim'],
                           world_strength=0.15, world_color=(0.5, 0.5, 0.5))
        render_variants(scene, out, shots, args)
    if run_all or 'lighting' in stages:
        render_lighting(scene, out, shots, args)
    if run_all or 'material' in stages:
        configure_lighting(scene, rig=artlib.LIGHT_RIG, enabled=['key', 'fill', 'rim'],
                           world_strength=0.15, world_color=(0.5, 0.5, 0.5))
        render_material(scene, out, shots, args)
    if run_all or 'color' in stages:
        configure_lighting(scene, rig=artlib.LIGHT_RIG, enabled=['key', 'fill', 'rim'],
                           world_strength=0.15, world_color=(0.5, 0.5, 0.5))
        render_color_management(scene, out, shots, args)
    if run_all or 'diagnostics' in stages:
        configure_lighting(scene, rig=artlib.LIGHT_RIG, enabled=['key', 'fill', 'rim'],
                           world_strength=0.15, world_color=(0.5, 0.5, 0.5))
        render_diagnostics(scene, out, shots, args)

    metadata = {
        'project': 'Candy Match Puzzle',
        'purpose': 'Refined regular candy geometry and look-development pass',
        'blenderVersion': bpy.app.version_string,
        'renderConfig': artlib.RENDER_CONFIG,
        'masterSamples': args.master_samples,
        'specialSamples': args.special_samples,
        'viewSamples': args.view_samples,
        'selectedGeometryParameters': selected_params_json(),
        'opticalWeightTargets': CANDIDATE_TARGETS,
        'currentProductionCoverage': CURRENT_COVERAGE,
        'wrappedTargetCoverage': WRAPPED_TARGET,
        'fishTargetCoverage': FISH_TARGET,
        'colorBombTargetCoverage': COLOR_BOMB_TARGET,
        'lightRig': artlib.LIGHT_RIG,
        'legacyLightRig': artlib.LEGACY_LIGHT_RIG,
        'refinedMaterials': artlib.REFINED_MATERIALS,
        'legacyMaterials': artlib.BASELINE_MATERIALS,
        'palette': artlib.PALETTE,
        'shots': shots,
    }
    meta_path = out / 'renders' / 'metadata.json'
    if run_all:
        meta_path.write_text(json.dumps(metadata, indent=2) + '\n')
    else:
        # Preserve shots from previous partial stages when possible.
        existing = {}
        if meta_path.exists():
            try:
                existing = json.loads(meta_path.read_text())
            except Exception:
                existing = {}
        old_shots = existing.get('shots', [])
        by_name = {s.get('name'): s for s in old_shots}
        for s in shots:
            by_name[s.get('name')] = s
        metadata['shots'] = list(by_name.values())
        meta_path.write_text(json.dumps(metadata, indent=2) + '\n')
    print(f'[metadata] wrote {meta_path} with {len(metadata["shots"])} shots', flush=True)


if __name__ == '__main__':
    main()
