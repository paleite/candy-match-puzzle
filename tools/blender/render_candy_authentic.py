"""Render the authentic confectionery artwork pass and controlled experiments.

Usage:
    blender -b --python tools/blender/render_candy_authentic.py -- \
        --out docs/artwork/authentic --stage all

Stages:
    masters, experiments, diagnostics, metadata
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path

import bpy

TOOLS_DIR = Path(__file__).resolve().parent
REPO_ROOT = TOOLS_DIR.parents[1]
sys.path.insert(0, str(TOOLS_DIR))

import artlib  # noqa: E402
import authentic_art as A  # noqa: E402

DEFAULT_OUT = REPO_ROOT / 'docs' / 'artwork' / 'authentic'
FAMILIES = A.COLORS
TARGET_COVERAGE = {
    'green': 0.600, 'blue': 0.520, 'orange': 0.260,
    'red': 0.310, 'purple': 0.470, 'yellow': 0.400,
}
WRAPPED_TARGET = 0.482
FISH_TARGET = 0.28
BOMB_TARGET = 0.475


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', default=str(DEFAULT_OUT))
    p.add_argument('--stage', default='all',
                   help='all or comma list: masters,experiments,diagnostics')
    p.add_argument('--master-samples', type=int, default=64)
    p.add_argument('--special-samples', type=int, default=48)
    p.add_argument('--experiment-samples', type=int, default=24)
    p.add_argument('--only', default='',
                   help='Optional comma list of master categories to render: normal,horizontal,vertical,wrapped,fish,bomb')
    return p.parse_args(argv)


def ensure_dirs(out: Path):
    for sub in ('', 'masters', 'candidates', 'renders', 'comparisons', 'experiments',
                'diagnostics', 'tmp'):
        (out / sub).mkdir(parents=True, exist_ok=True)


def shot(name, rel, family, stage, **extra):
    d = {'name': name, 'file': str(rel), 'family': family, 'stage': stage}
    d.update(extra)
    return d


def render_to(scene, path: Path, resolution=1024, samples=64, depth='16', view_transform=None):
    A.reset_render(scene, resolution=resolution, samples=samples, depth=depth,
                   view_transform=view_transform)
    path.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(path)
    t = time.time()
    bpy.ops.render.render(write_still=True)
    print(f'[shot] {path.relative_to(DEFAULT_OUT) if path.is_relative_to(DEFAULT_OUT) else path.name}: '
          f'{time.time() - t:.1f}s', flush=True)


def build_regular(color, prefix, stripes=None, **kwargs):
    return A.make_regular_candy(color, prefix=prefix, stripes=stripes, **kwargs)


# ---------------------------------------------------------------------------
# Masters: all 31 production candidates
# ---------------------------------------------------------------------------

def master_stripe_mapping(color):
    # Project onto the board axes after the bean rotation and sphere tilt.
    return 'planar' if color in ('red', 'blue') else 'attribute'


def render_masters(scene, out: Path, shots, args, only=None):
    temp = out / 'tmp' / 'preview.png'

    def selected(category):
        return not only or category in only

    # 6 normal
    for color in FAMILIES:
        if not selected('normal'):
            continue
        A.clear_scene(scene)
        obj = build_regular(color, f'master_{color}_normal')
        A.frame_to_coverage(scene, A.visible_renderable_objects(), TARGET_COVERAGE[color], temp, 0.84, samples=8)
        rel = Path('masters') / f'candy-{color}-normal.png'
        render_to(scene, out / rel, 1024, args.master_samples, '16')
        shots.append(shot(f'candy-{color}-normal', rel, color, 'masters',
                          resolution=1024, samples=args.master_samples,
                          targetCoverage=TARGET_COVERAGE[color],
                          material=color, geometryParams=A.REGULAR_PARAMS[color],
                          viewTransform=A.RENDER_CONFIG['view_transform']))
    # 12 striped
    for color in FAMILIES:
        for orient in ('horizontal', 'vertical'):
            if not selected(orient):
                continue
            A.clear_scene(scene)
            build_regular(color, f'master_{color}_{orient}', stripes=orient,
                          stripe_mapping=master_stripe_mapping(color))
            A.frame_to_coverage(scene, A.visible_renderable_objects(), TARGET_COVERAGE[color], temp, 0.84, samples=8)
            rel = Path('masters') / f'candy-{color}-{orient}.png'
            render_to(scene, out / rel, 1024, args.special_samples, '16')
            shots.append(shot(f'candy-{color}-{orient}', rel, color, 'masters',
                              resolution=1024, samples=args.special_samples,
                              targetCoverage=TARGET_COVERAGE[color],
                              material=color + ' striped', stripeMapping=master_stripe_mapping(color),
                              stripeWhite=A.STRIPE_LIGHTS[color],
                              stripeBorder=A.STRIPE_BORDERS[color],
                              stripeBorderWidth=A.STRIPE_BORDER_WIDTH))
    # 6 wrapped
    for color in FAMILIES:
        if not selected('wrapped'):
            continue
        A.clear_scene(scene)
        A.make_wrapped(f'master_{color}_wrapped', color)
        A.frame_to_coverage(scene, A.visible_renderable_objects(), WRAPPED_TARGET, temp, 0.84, samples=8)
        rel = Path('masters') / f'candy-{color}-wrapped.png'
        render_to(scene, out / rel, 1024, args.special_samples, '16')
        shots.append(shot(f'candy-{color}-wrapped', rel, color, 'masters',
                          resolution=1024, samples=args.special_samples,
                          targetCoverage=WRAPPED_TARGET,
                          material='conformal packaging film + enclosed candy',
                          notes='Sealed rectangular translucent film pouch with serrated ends, crimped edge seals and enclosed candy.'))
    # 6 fish
    for color in FAMILIES:
        if not selected('fish'):
            continue
        A.clear_scene(scene)
        A.make_fish(f'master_{color}_fish', color)
        A.frame_to_coverage(scene, A.visible_renderable_objects(), FISH_TARGET, temp, 0.84, samples=8)
        rel = Path('masters') / f'candy-{color}-fish.png'
        render_to(scene, out / rel, 1024, args.special_samples, '16')
        shots.append(shot(f'candy-{color}-fish', rel, color, 'masters',
                          resolution=1024, samples=args.special_samples,
                          targetCoverage=FISH_TARGET,
                          material='translucent gummy fish',
                          notes='Left-facing molded gummy fish with rounded dorsal hump, short fan tail and embossed scale/fin-ray surface detail; no cartoon eye or sharp fins.'))
    # 1 color bomb
    if selected('bomb'):
        A.clear_scene(scene)
        A.make_color_bomb(prefix='master_color_bomb')
        A.frame_to_coverage(scene, A.visible_renderable_objects(), BOMB_TARGET, temp, 0.84, samples=8)
        rel = Path('masters') / 'candy-color-bomb.png'
        render_to(scene, out / rel, 1024, args.special_samples, '16')
        shots.append(shot('candy-color-bomb', rel, 'color-bomb', 'masters',
                          resolution=1024, samples=args.special_samples,
                          targetCoverage=BOMB_TARGET,
                          material='chocolate + sugar pearls',
                          notes='Deterministic Poisson-disk sugar dragees embedded in chocolate.'))


# ---------------------------------------------------------------------------
# Experiments
# ---------------------------------------------------------------------------

def render_experiments(scene, out: Path, shots, args):
    exp = out / 'experiments'
    temp = out / 'tmp' / 'preview.png'
    samples = args.experiment_samples
    res = 512

    def setup(rig=None, enabled=('key', 'strip', 'fill', 'rim'), world=0.035,
              view='Khronos PBR Neutral'):
        A.configure_lighting(scene, rig=rig or A.LIGHT_RIG, enabled=enabled,
                             world_strength=world, world_color=(0.5, 0.5, 0.5))
        scene.view_settings.view_transform = view

    def shot_file(name, family='blue', **meta):
        rel = Path('experiments') / f'{name}.png'
        render_to(scene, out / rel, res, samples, '8')
        shots.append(shot(name, rel, family, 'experiments', resolution=res,
                          samples=samples, **meta))

    # --- Lighting ablations (blue normal, same material/geometry) ---
    # Incremental, controlled contribution tests use the same new-rig light
    # definitions, exposure and environment. Only the enabled set changes.
    lighting_configs = [
        ('lighting-baseline-rig', A.BASELINE_LIGHT_RIG, ('key', 'fill', 'rim'), 0.15,
         'Previous pass rig (key 3.2x2.2 / fill 145 W / rim 55 W, world 0.15)'),
        ('lighting-environment-only', A.LIGHT_RIG, (), 0.035,
         'New rig baseline: neutral environment only, no area lights'),
        ('lighting-key-only', A.LIGHT_RIG, ('key',), 0.035,
         'Isolate key light contribution (2.6x1.5 key, world 0.035)'),
        ('lighting-key-fill', A.LIGHT_RIG, ('key', 'fill'), 0.035,
         'Isolate fill contribution on top of key (key + 35 W fill)'),
        ('lighting-key-strip', A.LIGHT_RIG, ('key', 'strip'), 0.035,
         'Isolate elongated strip contribution on top of key (key + 220 W strip)'),
        ('lighting-key-strip-fill', A.LIGHT_RIG, ('key', 'strip', 'fill'), 0.035,
         'Selected rig without rim (key + strip + fill)'),
        ('lighting-strip-added', A.LIGHT_RIG, ('key', 'strip', 'fill', 'rim'), 0.035,
         'Selected studio rig: key + narrow horizontal strip + fill + 85 W rim, world 0.035'),
    ]
    for name, rig, enabled, world, desc in lighting_configs:
        A.clear_scene(scene)
        build_regular('blue', f'exp_{name}')
        A.frame_to_coverage(scene, A.visible_renderable_objects(), TARGET_COVERAGE['blue'], temp, 0.84, samples=8)
        setup(rig=rig, enabled=enabled, world=world)
        shot_file(name, 'blue', experiment='lighting', description=desc,
                  enabledLights=list(enabled), worldStrength=world,
                  lightRig=rig)

    # --- Color management comparison (all six normals) ---
    setup()
    for vt, slug in (('Standard', 'standard'), ('AgX', 'agx'), ('Khronos PBR Neutral', 'khronos-pbr-neutral')):
        for color in FAMILIES:
            A.clear_scene(scene)
            build_regular(color, f'exp_cm_{slug}_{color}')
            A.frame_to_coverage(scene, A.visible_renderable_objects(), TARGET_COVERAGE[color], temp, 0.84, samples=8)
            setup(view=vt)
            shot_file(f'color-{slug}-{color}', color, experiment='color-management',
                      description=f'View transform {vt}', viewTransform=vt)

    # --- Material ablations (blue sphere unless noted) ---
    material_variants = [
        ('mat-roughness-008', 'blue', {'roughness': 0.08}, 'Roughness 0.08'),
        ('mat-roughness-014', 'blue', {'roughness': 0.14}, 'Roughness 0.14'),
        ('mat-roughness-020', 'blue', {'roughness': 0.20}, 'Roughness 0.20'),
        ('mat-coat-weight-020', 'blue', {'coat': 0.20, 'coat_roughness': 0.05}, 'Coat weight 0.20 at fixed coat roughness 0.05'),
        ('mat-coat-weight-035', 'blue', {'coat': 0.35, 'coat_roughness': 0.05}, 'Coat weight 0.35 at fixed coat roughness 0.05'),
        ('mat-coat-weight-050', 'blue', {'coat': 0.50, 'coat_roughness': 0.05}, 'Coat weight 0.50 at fixed coat roughness 0.05'),
        ('mat-coat-roughness-003', 'blue', {'coat': 0.30, 'coat_roughness': 0.03}, 'Coat roughness 0.03 at fixed coat weight 0.30'),
        ('mat-coat-roughness-010', 'blue', {'coat': 0.30, 'coat_roughness': 0.10}, 'Coat roughness 0.10 at fixed coat weight 0.30'),
        ('mat-coat-roughness-020', 'blue', {'coat': 0.30, 'coat_roughness': 0.20}, 'Coat roughness 0.20 at fixed coat weight 0.30'),
        ('mat-transmission-000', 'orange', {'transmission': 0.0}, 'Orange transmission 0.0'),
        ('mat-transmission-008', 'orange', {'transmission': 0.08}, 'Orange transmission 0.08'),
        ('mat-transmission-018', 'orange', {'transmission': 0.18}, 'Orange transmission 0.18'),
        ('mat-sss-000', 'purple', {'subsurface': 0.0}, 'Purple subsurface 0.0'),
        ('mat-sss-012', 'purple', {'subsurface': 0.12}, 'Purple subsurface 0.12'),
        ('mat-sss-024', 'purple', {'subsurface': 0.24}, 'Purple subsurface 0.24'),
        ('mat-ior-145', 'green', {'ior': 1.45}, 'Green IOR 1.45'),
        ('mat-ior-152', 'green', {'ior': 1.52}, 'Green IOR 1.52'),
        ('mat-ior-160', 'green', {'ior': 1.60}, 'Green IOR 1.60'),
        ('mat-specular-025', 'red', {'specular': 0.25}, 'Red specular IOR level 0.25'),
        ('mat-specular-045', 'red', {'specular': 0.45}, 'Red specular IOR level 0.45 (selected)'),
        ('mat-specular-070', 'red', {'specular': 0.70}, 'Red specular IOR level 0.70'),
        ('mat-chroma-muted-red', 'red', {'_color': '#E83C4B'}, 'Previous muted red palette'),
        ('mat-chroma-selected-red', 'red', {}, 'Selected chroma red'),
        ('mat-chroma-saturated-red', 'red', {'_color': '#FF0000'}, 'More saturated red albedo'),
        ('mat-chroma-muted-blue', 'blue', {'_color': '#3295ED'}, 'Previous muted blue palette'),
        ('mat-chroma-selected-blue', 'blue', {}, 'Selected chroma blue'),
        ('mat-chroma-saturated-blue', 'blue', {'_color': '#001CFF'}, 'More saturated blue albedo'),
    ]
    for name, color, overrides, desc in material_variants:
        A.clear_scene(scene)
        eff_overrides = dict(overrides)
        color_hex = eff_overrides.pop('_color', A.PALETTE[color])
        mat = A.make_confection_material(f'exp_{name}_mat', color_hex, color, overrides=eff_overrides)
        A.BUILDERS[color](f'exp_{name}', mat)
        A.frame_to_coverage(scene, A.visible_renderable_objects(), TARGET_COVERAGE[color], temp, 0.84, samples=8)
        setup()
        shot_file(name, color, experiment='material', description=desc,
                  familyColor=color, overrides=overrides)

    # --- Blue directional finish ablations ---
    # Same geometry, same material except selected mechanisms, same rig except
    # the elongated strip is disabled when testing non-light mechanisms.
    directional_variants = [
        ('blue-dir-isotropic', {'overrides': {'anisotropic': 0.0}, 'micro': 0.0,
                                'enabled': ('key', 'fill', 'rim')},
         'Isotropic baseline material, no strip light'),
        ('blue-dir-anisotropy-only', {'overrides': {'anisotropic': 0.58}, 'micro': 0.0,
                                      'enabled': ('key', 'fill', 'rim')},
         'Circumferential anisotropy only, no strip light'),
        ('blue-dir-micro-only', {'overrides': {'anisotropic': 0.0}, 'micro': 0.035,
                                 'enabled': ('key', 'fill', 'rim')},
         'Directional micro-normal only, no strip light'),
        ('blue-dir-strip-only', {'overrides': {'anisotropic': 0.0}, 'micro': 0.0,
                                 'enabled': ('key', 'strip', 'fill', 'rim')},
         'Elongated strip-light reflections only, isotropic material'),
        ('blue-dir-combined', {'overrides': {'anisotropic': 0.58}, 'micro': 0.0,
                               'enabled': ('key', 'strip', 'fill', 'rim')},
         'Selected: circumferential anisotropy + elongated strip light (no microtexture)'),
    ]
    for name, spec, desc in directional_variants:
        A.clear_scene(scene)
        build_regular('blue', f'exp_{name}', overrides=spec['overrides'], directional_micro=spec['micro'])
        A.frame_to_coverage(scene, A.visible_renderable_objects(), TARGET_COVERAGE['blue'], temp, 0.84, samples=8)
        setup(enabled=spec['enabled'])
        shot_file(name, 'blue', experiment='blue-directional', description=desc,
                  anisotropic=spec['overrides'].get('anisotropic', 0.0),
                  directionalMicro=spec['micro'], enabledLights=list(spec['enabled']))

    # --- Stripe construction ablations (blue horizontal + red vertical) ---
    stripe_variants = [
        ('stripe-planar-cream-blue-h', 'blue', 'horizontal', 'planar', '#FFF4D9', 0.0, 'Legacy planar Generated mapping with cream white'),
        ('stripe-attr-cream-blue-h', 'blue', 'horizontal', 'attribute', '#FFF4D9', 0.0, 'Geometry-aware attributes with legacy cream white'),
        ('stripe-attr-inclined-blue-h', 'blue', 'horizontal', 'attribute', A.STRIPE_WHITE, 0.06, 'Geometry-aware mapping with controlled 0.06 inclination along the meridian'),
        ('stripe-attr-neutral-blue-h', 'blue', 'horizontal', 'attribute', A.STRIPE_WHITE, 0.0, 'Selected: geometry-aware attributes + neutral white'),
        ('stripe-attr-neutral-red-v', 'red', 'vertical', 'attribute', A.STRIPE_WHITE, 0.0, 'Selected red longitudinal mapping + neutral white'),
        ('stripe-planar-cream-red-v', 'red', 'vertical', 'planar', '#FFF4D9', 0.0, 'Legacy planar Generated mapping on red vertical'),
        ('stripe-attr-neutral-purple-h', 'purple', 'horizontal', 'attribute', A.STRIPE_WHITE, 0.0, 'Selected purple horizontal mapping'),
    ]
    for name, color, orient, mapping, white, inclination, desc in stripe_variants:
        A.clear_scene(scene)
        build_regular(color, f'exp_{name}', stripes=orient, stripe_mapping=mapping,
                      stripe_white=white, stripe_inclination=inclination)
        A.frame_to_coverage(scene, A.visible_renderable_objects(), TARGET_COVERAGE[color], temp, 0.84, samples=8)
        setup()
        shot_file(name, color, experiment='stripe-construction', description=desc,
                  stripeMapping=mapping, stripeWhite=white, orientation=orient,
                  stripeInclination=inclination)


# ---------------------------------------------------------------------------
# Diagnostics
# ---------------------------------------------------------------------------

def render_diagnostics(scene, out: Path, shots, args):
    temp = out / 'tmp' / 'preview.png'
    diag = out / 'diagnostics'
    A.clear_scene(scene)
    build_regular('blue', 'diag_blue')
    A.frame_to_coverage(scene, A.visible_renderable_objects(), TARGET_COVERAGE['blue'], temp, 0.84, samples=8)
    A.configure_lighting(scene)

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
    A.reset_render(scene, resolution=512, samples=max(32, args.experiment_samples), depth='8')
    beauty_path = diag / 'blue-beauty.png'
    scene.render.filepath = str(beauty_path)
    # Export individual PNG passes through compositor nodes as well as a
    # multilayer EXR for downstream inspection.
    tree = bpy.data.node_groups.new('AuthenticDiagnostics', 'CompositorNodeTree')
    scene.compositing_node_group = tree
    rlayers = tree.nodes.new('CompositorNodeRLayers')
    input_names = {
        'DiffuseColor': 'Diffuse Color',
        'DiffuseDirect': 'Diffuse Direct',
        'DiffuseIndirect': 'Diffuse Indirect',
        'GlossyDirect': 'Glossy Direct',
        'GlossyIndirect': 'Glossy Indirect',
        'Transmission': 'Transmission Direct',
        'AmbientOcclusion': 'Ambient Occlusion',
        'Normal': 'Normal',
    }
    out_node = tree.nodes.new('CompositorNodeOutputFile')
    out_node.format.file_format = 'OPEN_EXR_MULTILAYER'
    out_node.format.color_mode = 'RGBA'
    out_node.format.color_depth = '16'
    out_node.directory = str(diag)
    out_node.file_name = 'blue-diagnostic'
    exported = []
    for item_name, pass_attr in passes.items():
        if not getattr(vl, pass_attr, False):
            continue
        input_name = input_names[item_name]
        if input_name not in [o.name for o in rlayers.outputs]:
            continue
        try:
            out_node.file_output_items.new('RGBA', item_name)
            sock = None
            for candidate in out_node.inputs:
                if candidate.name == item_name:
                    sock = candidate
                    break
            if sock is None:
                sock = out_node.inputs[-1]
            tree.links.new(rlayers.outputs[input_name], sock)
            exported.append(item_name)
        except Exception as exc:
            print('[diagnostics] pass output failed', item_name, exc, flush=True)
    t = time.time()
    bpy.ops.render.render(write_still=True)
    print(f'[shot] blue-beauty + diagnostic passes: {time.time() - t:.1f}s', flush=True)
    shots.append(shot('blue-diagnostic-beauty', Path('diagnostics') / 'blue-beauty.png', 'blue',
                      'diagnostics', resolution=512, passes=exported))
    shots.append(shot('blue-diagnostic-passes', Path('diagnostics') / 'blue-diagnostic.exr', 'blue',
                      'diagnostics', resolution=512, passes=exported,
                      note='Multilayer EXR containing view-layer diagnostic passes.'))
    # Stripe mask diagnostic (emission-mask material on the geometry-aware mesh).
    scene.compositing_node_group = None
    A.clear_scene(scene)
    obj = build_regular('blue', 'diag_stripe_mask', stripes='horizontal')
    A.frame_to_coverage(scene, A.visible_renderable_objects(), TARGET_COVERAGE['blue'], temp, 0.84, samples=8)
    mask_mat = A.make_stripe_mask_material('diag_stripe_mask_mat', 'horizontal')
    obj.data.materials.clear()
    obj.data.materials.append(mask_mat)
    A.configure_lighting(scene, enabled=())
    A.reset_render(scene, resolution=512, samples=16, depth='8', film_transparent=True,
                   view_transform='Standard')
    scene.render.filepath = str(diag / 'stripe-mask.png')
    bpy.ops.render.render(write_still=True)
    shots.append(shot('stripe-mask', Path('diagnostics') / 'stripe-mask.png', 'blue',
                      'diagnostics', resolution=512, note='Emission mask from stripe_h attribute'))


def main():
    args = parse_args()
    out = Path(args.out)
    if not out.is_absolute():
        out = REPO_ROOT / out
    ensure_dirs(out)
    stages = {s.strip() for s in args.stage.split(',') if s.strip()}
    run_all = 'all' in stages
    scene = A.setup_scene()
    A.configure_lighting(scene)
    A.reset_render(scene, resolution=512, samples=32, depth='8', view_transform=A.RENDER_CONFIG['view_transform'])

    shots = []
    only = {s.strip() for s in args.only.split(',') if s.strip()} or None
    valid_only = {'normal', 'horizontal', 'vertical', 'wrapped', 'fish', 'bomb'}
    if only and not only <= valid_only:
        raise SystemExit(f'Unknown --only categories: {sorted(only - valid_only)}')
    if run_all or 'masters' in stages:
        render_masters(scene, out, shots, args, only=only)
    if run_all or 'experiments' in stages:
        render_experiments(scene, out, shots, args)
    if run_all or 'diagnostics' in stages:
        render_diagnostics(scene, out, shots, args)

    meta_path = out / 'renders' / 'metadata.json'
    meta = {
        'project': 'Candy Match Puzzle',
        'purpose': 'Authentic confectionery artwork refinement pass',
        'blenderVersion': bpy.app.version_string,
        'renderConfig': A.RENDER_CONFIG,
        'lightRig': A.LIGHT_RIG,
        'baselineLightRig': A.BASELINE_LIGHT_RIG,
        'palette': A.PALETTE,
        'stripeWhite': A.STRIPE_WHITE,
        'stripeLights': A.STRIPE_LIGHTS,
        'stripeCenters': list(A.STRIPE_CENTERS),
        'stripeWidth': A.STRIPE_WIDTH,
        'stripeBorders': A.STRIPE_BORDERS,
        'stripeBorderWidth': A.STRIPE_BORDER_WIDTH,
        'materials': A.MATERIALS,
        'specialColorConfig': {
            'fishSurfaceDarkMix': A.FISH_SURFACE_DARK_MIX,
            'fishMaterialOverrides': A.FISH_MATERIAL_OVERRIDES,
            'wrappedFilmColorLighten': A.WRAPPED_FILM_COLOR_LIGHTEN,
            'wrappedFilmAlpha': A.WRAPPED_FILM_ALPHA,
            'wrappedSealColorLighten': A.WRAPPED_SEAL_COLOR_LIGHTEN,
            'wrappedSealAlpha': A.WRAPPED_SEAL_ALPHA,
            'wrappedCoreOffsetY': A.WRAPPED_CORE_OFFSET_Y,
        },
        'geometryParams': A.REGULAR_PARAMS,
        'targetCoverage': {
            **TARGET_COVERAGE, 'wrapped': WRAPPED_TARGET,
            'fish': FISH_TARGET, 'color-bomb': BOMB_TARGET,
        },
        'shots': shots,
    }
    if not run_all and meta_path.exists():
        try:
            old = json.loads(meta_path.read_text())
            # Replace only the stages rendered in this invocation; retain the
            # others, and drop stale shots from the replaced stages so removed
            # ablations do not linger in metadata.
            if only:
                new_names = {s.get('name') for s in shots}
                retained = [s for s in old.get('shots', []) if s.get('name') not in new_names]
            else:
                retained = [s for s in old.get('shots', []) if s.get('stage') not in stages]
            meta['shots'] = retained + shots
        except Exception:
            pass
    meta_path.write_text(json.dumps(meta, indent=2) + '\n')
    print(f'[metadata] wrote {meta_path} with {len(meta["shots"])} shots', flush=True)


if __name__ == '__main__':
    main()
