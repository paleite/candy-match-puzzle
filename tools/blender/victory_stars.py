"""Procedural inflated candy stars for the victory award (design exploration).

Usage:
    blender -b --python tools/blender/victory_stars.py -- \
        --out docs/artwork/victory-stars --stage explore --samples 40

Each candidate is a single closed, smooth-shaded puffed surface generated from
an analytic five-point star outline. Filled and empty states share the exact
same geometry, orientation and camera; only the material changes. Production
`ui-star-*` assets are deliberately untouched until a candidate is approved.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

TOOLS_DIR = Path(__file__).resolve().parent
REPO_ROOT = TOOLS_DIR.parents[1]
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import artlib  # noqa: E402
import authentic_art as A  # noqa: E402

DEFAULT_OUT = REPO_ROOT / 'docs' / 'artwork' / 'victory-stars'

# All candidates share the same studio rig, material family, fixed orthographic
# camera and subtle three-dimensional orientation so geometry differences are
# directly comparable. Z rotation stays at 0 because CSS owns composition Z.
COMMON = {
    'outer_radius': 1.0,
    'orientation': {'x': -6.0, 'y': 10.0, 'z': 0.0},
    'front_exponent': 0.56,
    'back_exponent': 0.62,
    'front_inflation': 0.57,
    'back_inflation': 0.43,
    'arm_surface_bulge': 0.10,
}

CANDIDATES = [
    {
        'id': 'VS-01',
        'slug': 'vs01-plump-classic',
        'label': 'Plump classic',
        'params': dict(COMMON, inner_radius=0.43, arm_fullness=0.10,
                       outer_tip_roundness=0.24, inner_corner_roundness=0.18,
                       thickness=0.36),
    },
    {
        'id': 'VS-02',
        'slug': 'vs02-balloon-gummy',
        'label': 'Balloon gummy',
        'params': dict(COMMON, inner_radius=0.47, arm_fullness=0.16,
                       outer_tip_roundness=0.32, inner_corner_roundness=0.24,
                       thickness=0.42, arm_surface_bulge=0.16),
    },
    {
        'id': 'VS-03',
        'slug': 'vs03-crisp-gummy',
        'label': 'Crisp gummy',
        'params': dict(COMMON, inner_radius=0.39, arm_fullness=0.08,
                       outer_tip_roundness=0.16, inner_corner_roundness=0.12,
                       thickness=0.33, arm_surface_bulge=0.08),
    },
    {
        'id': 'VS-04',
        'slug': 'vs04-soft-pillow',
        'label': 'Soft pillow',
        'params': dict(COMMON, inner_radius=0.45, arm_fullness=0.09,
                       outer_tip_roundness=0.30, inner_corner_roundness=0.24,
                       thickness=0.40),
    },
    {
        'id': 'VS-05',
        'slug': 'vs05-chubby-swell',
        'label': 'Chubby swell',
        'params': dict(COMMON, inner_radius=0.49, arm_fullness=0.12,
                       outer_tip_roundness=0.28, inner_corner_roundness=0.20,
                       thickness=0.38, arm_surface_bulge=0.14),
    },
    {
        'id': 'VS-06',
        'slug': 'vs06-deep-puff',
        'label': 'Deep puff',
        'params': dict(COMMON, inner_radius=0.42, arm_fullness=0.10,
                       outer_tip_roundness=0.22, inner_corner_roundness=0.16,
                       thickness=0.50, front_inflation=0.60, back_inflation=0.40,
                       arm_surface_bulge=0.12),
    },
    {
        'id': 'VS-07',
        'slug': 'vs07-juicy-candy',
        'label': 'Juicy candy',
        'params': dict(COMMON, inner_radius=0.44, arm_fullness=0.12,
                       outer_tip_roundness=0.26, inner_corner_roundness=0.20,
                       thickness=0.44, front_inflation=0.59, back_inflation=0.41,
                       arm_surface_bulge=0.15),
    },
    {
        'id': 'VS-08',
        'slug': 'vs08-sculpted',
        'label': 'Sculpted',
        'params': dict(COMMON, inner_radius=0.46, arm_fullness=0.14,
                       outer_tip_roundness=0.22, inner_corner_roundness=0.16,
                       thickness=0.38, front_inflation=0.62, back_inflation=0.38,
                       arm_surface_bulge=0.18),
    },
]

FILLED = {
    'color': A.PALETTE['yellow'],
    'kind': 'yellow',
    'overrides': None,
}
EMPTY = {
    'color': '#CBBBD9',
    'kind': 'yellow',
    'overrides': {
        'roughness': 0.26,
        'coat': 0.10,
        'coat_roughness': 0.10,
        'subsurface': 0.0,
        'transmission': 0.0,
        'bump_strength': 0.004,
        'bump_scale': 55.0,
    },
}

ORTHO_SCALE = 2.24
MASTER_RESOLUTION = 512


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', default=str(DEFAULT_OUT))
    parser.add_argument('--stage', default='explore', choices=('explore',))
    parser.add_argument('--samples', type=int, default=40)
    parser.add_argument('--resolution', type=int, default=MASTER_RESOLUTION)
    parser.add_argument('--only', default='', help='Comma-separated candidate ids')
    parser.add_argument('--states', default='filled,empty')
    return parser.parse_args(argv)


def candidate_params(candidate):
    params = candidate['params']
    total = params['front_inflation'] + params['back_inflation']
    if abs(total - 1.0) > 1e-6:
        raise ValueError(f'{candidate["id"]}: front/back inflation must sum to 1')
    return params


def _star_polygon(params: dict, iterations: int = 7):
    """Closed rounded five-point star polygon in the XZ plane.

    Starts from a regular ten-corner star and runs variable corner cutting at
    the outer tips and inner valleys, followed by uniform Chaikin smoothing.
    Arm fullness applies a smooth radial swell between corners; all points are
    normalized back to `outer_radius` so candidates share the same scale.
    """
    outer = params['outer_radius']
    inner = params['inner_radius']
    points = []
    for index in range(5):
        tip_angle = math.pi / 2.0 + index * 2.0 * math.pi / 5.0
        valley_angle = tip_angle + math.pi / 5.0
        points.append((outer * math.cos(tip_angle), outer * math.sin(tip_angle), 'tip'))
        points.append((inner * math.cos(valley_angle), inner * math.sin(valley_angle), 'valley'))
    for iteration in range(iterations):
        next_points = []
        count = len(points)
        for index, (x, y, kind) in enumerate(points):
            ax, ay, _ = points[(index - 1) % count]
            cx, cy, _ = points[(index + 1) % count]
            if iteration == 0:
                cut = params['outer_tip_roundness'] if kind == 'tip' else params['inner_corner_roundness']
            else:
                cut = 0.25
            next_points.append((x + cut * (ax - x), y + cut * (ay - y), kind))
            next_points.append((x + cut * (cx - x), y + cut * (cy - y), kind))
        points = next_points
    fullness = params['arm_fullness']
    if fullness:
        sector = 2.0 * math.pi / 5.0
        swelled = []
        for x, y, kind in points:
            angle = math.atan2(y, x)
            phase = ((angle - math.pi / 2.0) % sector) / sector
            scale = 1.0 + fullness * math.sin(math.pi * phase) ** 2
            swelled.append((x * scale, y * scale, kind))
        points = swelled
    max_radius = max(math.hypot(x, y) for x, y, _ in points)
    return [(x / max_radius * outer, y / max_radius * outer) for x, y, _ in points]


def _star_radius_function(params: dict):
    polygon = _star_polygon(params)
    segments = [
        (polygon[index], polygon[(index + 1) % len(polygon)])
        for index in range(len(polygon))
    ]

    def radius(theta: float) -> float:
        dx, dz = math.cos(theta), math.sin(theta)
        best = None
        for (px, pz), (qx, qz) in segments:
            ex, ez = qx - px, qz - pz
            denom = dx * ez - dz * ex
            if abs(denom) < 1e-12:
                continue
            t = (px * ez - pz * ex) / denom
            u = (px * dz - pz * dx) / denom
            if t > 1e-9 and -1e-9 <= u <= 1.0 + 1e-9:
                if best is None or t < best:
                    best = t
        if best is None:
            raise ValueError('Star outline ray did not intersect the boundary')
        return best

    return radius


def make_star_mesh(prefix: str, params: dict, material, state: str):
    thickness = params['thickness']
    front_depth = thickness * params['front_inflation']
    back_depth = thickness * params['back_inflation']
    front_expo = params['front_exponent']
    back_expo = params['back_exponent']
    bulge = params['arm_surface_bulge']
    radius_at = _star_radius_function(params)

    def front_height(r: float, theta: float) -> float:
        # The angular arm swell fades to zero at the pole so the front surface
        # stays smooth and free of radial pinching at the center.
        sector = 2.0 * math.pi / 5.0
        phase = ((theta - math.pi / 2.0) % sector) / sector
        arm_swell = math.sin(math.pi * phase) ** 2
        swell = 1.0 + bulge * arm_swell * (r ** 4)
        return front_depth * max(0.0, 1.0 - r * r) ** front_expo * swell

    def back_height(r: float, theta: float) -> float:
        return back_depth * max(0.0, 1.0 - r * r) ** back_expo

    def outline(theta: float) -> tuple[float, float]:
        radius = radius_at(theta)
        return radius * math.cos(theta), radius * math.sin(theta)
    obj = artlib._puffed_surface(
        prefix,
        outline,
        front_height,
        back_height,
        material,
        angular_steps=240,
        radial_steps=72,
    )
    orient = params['orientation']
    rx, ry, rz = (math.radians(orient[key]) for key in ('x', 'y', 'z'))
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    coords = []
    for v in obj.data.vertices:
        x, y, z = v.co
        # Rotate around X, then Y, then Z, matching the documented orientation.
        y, z = y * cx - z * sx, y * sx + z * cx
        x, z = x * cy + z * sy, -x * sy + z * cy
        x, y = x * cz - y * sz, x * sz + y * cz
        coords.append([x, y, z])
    xs = [c[0] for c in coords]
    ys = [c[1] for c in coords]
    zs = [c[2] for c in coords]
    mid = (0.5 * (min(xs) + max(xs)), 0.5 * (min(ys) + max(ys)), 0.5 * (min(zs) + max(zs)))
    for v, c in zip(obj.data.vertices, coords):
        v.co = (c[0] - mid[0], c[1] - mid[1], c[2] - mid[2])
    obj.data.update()
    obj['candidate_state'] = state
    return obj


def mesh_stats(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.normal_update()
    non_manifold = sum(1 for edge in bm.edges if not edge.is_manifold)
    degenerate = sum(1 for face in bm.faces if face.calc_area() <= 1e-10)
    volume = bm.calc_volume(signed=True)
    stats = {
        'vertices': len(bm.verts),
        'faces': len(bm.faces),
        'nonManifoldEdges': non_manifold,
        'degenerateFaces': degenerate,
        'signedVolume': round(volume, 6),
    }
    bm.free()
    return stats


def configure_camera(scene):
    cam = bpy.data.objects['CAM_Main']
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = ORTHO_SCALE
    cam.location = (0.0, -10.0, 0.0)
    cam.rotation_euler = (math.pi / 2.0, 0.0, 0.0)
    scene.camera = cam


def make_material(prefix: str, state: str):
    spec = FILLED if state == 'filled' else EMPTY
    return A.make_confection_material(
        prefix + '_' + state + '_mat',
        spec['color'],
        spec['kind'],
        overrides=spec['overrides'],
    )


def render_candidate(scene, candidate, state, out: Path, args):
    params = candidate_params(candidate)
    A.clear_scene(scene)
    material = make_material(candidate['slug'], state)
    prefix = f'{candidate["slug"]}_{state}'
    obj = make_star_mesh(prefix, params, material, state)
    stats = mesh_stats(obj)
    configure_camera(scene)
    A.reset_render(scene, resolution=(args.resolution, args.resolution), samples=args.samples,
                   depth='8', view_transform=A.RENDER_CONFIG['view_transform'])
    rel = Path('masters') / f'{candidate["slug"]}-{state}.png'
    path = out / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(path)
    started = time.time()
    bpy.ops.render.render(write_still=True)
    print(f'[victory-star] {candidate["id"]} {state}: {time.time() - started:.1f}s', flush=True)
    return {
        'id': candidate['id'],
        'slug': candidate['slug'],
        'label': candidate['label'],
        'state': state,
        'file': str(rel),
        'params': params,
        'material': FILLED if state == 'filled' else EMPTY,
        'mesh': stats,
    }


def main():
    args = parse_args()
    out = Path(args.out)
    if not out.is_absolute():
        out = REPO_ROOT / out
    selected = {s.strip() for s in args.only.split(',') if s.strip()}
    states = [s.strip() for s in args.states.split(',') if s.strip()]
    scene = A.setup_scene()
    A.configure_lighting(scene)
    configure_camera(scene)

    shots = []
    candidates = [c for c in CANDIDATES if not selected or c['id'] in selected]
    for candidate in candidates:
        for state in states:
            shots.append(render_candidate(scene, candidate, state, out, args))

    meta_path = out / 'renders' / 'metadata.json'
    meta_path.parent.mkdir(parents=True, exist_ok=True)
    meta = {
        'project': 'Candy Match Puzzle',
        'purpose': 'Victory reward star procedural design exploration',
        'status': 'exploratory; production assets unchanged pending visual review',
        'blenderVersion': bpy.app.version_string,
        'renderConfig': {**A.RENDER_CONFIG, 'explorationSamples': args.samples,
                         'explorationResolution': args.resolution,
                         'orthoScale': ORTHO_SCALE},
        'lightRig': A.LIGHT_RIG,
        'filledMaterial': FILLED,
        'emptyMaterial': EMPTY,
        'commonParams': COMMON,
        'candidates': CANDIDATES,
        'shots': shots,
    }
    if meta_path.exists():
        try:
            old = json.loads(meta_path.read_text())
            if selected or states != ['filled', 'empty']:
                kept = [s for s in old.get('shots', [])
                        if not any(s['id'] == c['id'] and s['state'] in states for c in candidates)]
                meta['shots'] = kept + shots
        except Exception:
            pass
    meta_path.write_text(json.dumps(meta, indent=2) + '\n')
    print(f'[victory-star] wrote {meta_path} ({len(meta["shots"])} shots)', flush=True)


if __name__ == '__main__':
    main()
