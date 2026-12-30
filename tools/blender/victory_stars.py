"""Procedural organic jelly stars for the victory award (design exploration).

Usage:
    blender -b --python tools/blender/victory_stars.py -- \
        --out docs/artwork/victory-stars --stage explore --samples 48 --resolution 512

Each candidate is a closed, smooth-shaded swollen five-arm surface built from
an organic rounded star boundary and a gaussian central body. Filled and
unearned states share the exact same base geometry; the smiling/faceless
variants add or omit low-relief molded facial features in the same candy
material family. Production `ui-star-*` assets are untouched pending review.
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
ARM_COUNT = 5
SECTOR = 2.0 * math.pi / ARM_COUNT

# Deterministic organic asymmetry patterns (used at zero for faceless symmetric
# baselines, scaled by each candidate's `organic_asymmetry`).
ARM_LENGTH_PATTERN = (0.90, -0.70, 0.50, -1.00, 0.30)
ARM_ANGLE_PATTERN_DEG = (6.0, -4.0, 2.0, -5.0, 3.0)
VALLEY_RADIUS_PATTERN = (0.70, -0.50, 0.40, -0.80, 0.20)
VALLEY_ANGLE_PATTERN_DEG = (2.0, -1.5, 1.0, -2.0, 0.5)

MATERIAL_DEFAULTS = {
    'material_color': '#FFD21A',
    'roughness': 0.17,
    'subsurface_scattering': 0.20,
    'transmission': 0.12,
    'coat': 0.08,
    'coat_roughness': 0.21,
    'specular': 0.32,
    'ior': 1.47,
    'subsurface_radius': [1.0, 0.45, 0.08],
    'subsurface_scale': 0.22,
    'bump_strength': 0.002,
    'bump_scale': 44.0,
    'face_color': '#F5A21A',
    'face_roughness': 0.12,
    'face_subsurface': 0.06,
    'face_transmission': 0.03,
}

COMMON = {
    'outer_radius': 1.0,
    'orientation': {'x': -5.0, 'y': 4.0, 'z': 0.0},
    'front_inflation': 0.58,
    'back_inflation': 0.42,
    'front_exponent': 0.52,
    'back_exponent': 0.60,
    'central_radius': 0.55,
    'arm_surface_bulge': 0.12,
    'face_visible': True,
    'face_depth': 0.045,
    **MATERIAL_DEFAULTS,
}

CANDIDATES = [
    {
        'id': 'JVS-01',
        'slug': 'jvs01-reference-faithful',
        'label': 'Reference faithful',
        'study': 'reference-faithful inflated geometry',
        'params': dict(COMMON, inner_radius=0.43, arm_fullness=0.10, arm_tip_curvature=0.24,
                       concave_valley_curvature=0.26, central_body_inflation=0.12,
                       organic_asymmetry=0.06, thickness=0.42),
    },
    {
        'id': 'JVS-02',
        'slug': 'jvs02-arm-fullness',
        'label': 'Pronounced arm fullness',
        'study': 'more pronounced arm fullness',
        'params': dict(COMMON, inner_radius=0.44, arm_fullness=0.18, arm_tip_curvature=0.28,
                       concave_valley_curvature=0.22, central_body_inflation=0.12,
                       organic_asymmetry=0.06, thickness=0.42, arm_surface_bulge=0.16),
    },
    {
        'id': 'JVS-03',
        'slug': 'jvs03-deep-valleys',
        'label': 'Deep soft valleys',
        'study': 'deeper, softer concave valleys',
        'params': dict(COMMON, inner_radius=0.37, arm_fullness=0.12, arm_tip_curvature=0.24,
                       concave_valley_curvature=0.34, central_body_inflation=0.12,
                       organic_asymmetry=0.05, thickness=0.43),
    },
    {
        'id': 'JVS-04',
        'slug': 'jvs04-central-inflation',
        'label': 'Central swell',
        'study': 'greater central body inflation',
        'params': dict(COMMON, inner_radius=0.44, arm_fullness=0.12, arm_tip_curvature=0.26,
                       concave_valley_curvature=0.28, central_body_inflation=0.38,
                       organic_asymmetry=0.06, thickness=0.44, arm_surface_bulge=0.10),
    },
    {
        'id': 'JVS-05',
        'slug': 'jvs05-organic-asymmetry',
        'label': 'Organic asymmetry',
        'study': 'more organic asymmetry',
        'params': dict(COMMON, inner_radius=0.43, arm_fullness=0.12, arm_tip_curvature=0.26,
                       concave_valley_curvature=0.28, central_body_inflation=0.14,
                       organic_asymmetry=0.30, thickness=0.42),
    },
    {
        'id': 'JVS-06',
        'slug': 'jvs06-soft-translucent',
        'label': 'Soft translucent',
        'study': 'softer, more translucent material with restrained reflections',
        'params': dict(COMMON, inner_radius=0.44, arm_fullness=0.12, arm_tip_curvature=0.26,
                       concave_valley_curvature=0.28, central_body_inflation=0.14,
                       organic_asymmetry=0.08, thickness=0.42, roughness=0.24,
                       subsurface_scattering=0.28, transmission=0.20, coat=0.03,
                       coat_roughness=0.30, specular=0.25),
    },
    {
        'id': 'JVS-07',
        'slug': 'jvs07-chubby-jelly',
        'label': 'Chubby jelly',
        'study': 'combined plump body and fuller arms',
        'params': dict(COMMON, inner_radius=0.46, arm_fullness=0.16, arm_tip_curvature=0.28,
                       concave_valley_curvature=0.24, central_body_inflation=0.20,
                       organic_asymmetry=0.10, thickness=0.45, arm_surface_bulge=0.14,
                       roughness=0.18, subsurface_scattering=0.22, transmission=0.13,
                       coat=0.07, coat_roughness=0.22, specular=0.30),
    },
    {
        'id': 'JVS-08',
        'slug': 'jvs08-soft-deep-plush',
        'label': 'Soft deep plush',
        'study': 'deep plush body with softer translucent finish',
        'params': dict(COMMON, inner_radius=0.41, arm_fullness=0.14, arm_tip_curvature=0.24,
                       concave_valley_curvature=0.30, central_body_inflation=0.22,
                       organic_asymmetry=0.08, thickness=0.47, arm_surface_bulge=0.14,
                       front_inflation=0.60, back_inflation=0.40, roughness=0.20,
                       subsurface_scattering=0.22, transmission=0.14, coat=0.05,
                       coat_roughness=0.24, specular=0.28),
    },
]

STATE_DEFS = {
    'filled-smile': {'material': 'filled', 'face': True},
    'filled-faceless': {'material': 'filled', 'face': False},
    'empty-faceless': {'material': 'empty', 'face': False},
    'empty-smile': {'material': 'empty', 'face': True},
}
DEFAULT_STATES = ('filled-smile', 'filled-faceless', 'empty-faceless', 'empty-smile')

EMPTY_COLOR = '#CBBBD9'
EMPTY_FACE_COLOR = '#B7A5C8'
EMPTY_OVERRIDES = {
    'roughness': 0.26,
    'coat': 0.10,
    'coat_roughness': 0.13,
    'subsurface': 0.0,
    'transmission': 0.0,
    'specular': 0.35,
    'ior': 1.45,
    'bump_strength': 0.003,
    'bump_scale': 55.0,
}

ORTHO_SCALE = 2.24
MASTER_RESOLUTION = 512


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', default=str(DEFAULT_OUT))
    parser.add_argument('--stage', default='explore', choices=('explore',))
    parser.add_argument('--samples', type=int, default=48)
    parser.add_argument('--resolution', type=int, default=MASTER_RESOLUTION)
    parser.add_argument('--only', default='', help='Comma-separated candidate ids')
    parser.add_argument('--states', default=','.join(DEFAULT_STATES))
    return parser.parse_args(argv)


def candidate_params(candidate):
    params = dict(candidate['params'])
    params['orientation'] = dict(params['orientation'])
    total = params['front_inflation'] + params['back_inflation']
    if abs(total - 1.0) > 1e-6:
        raise ValueError(f'{candidate["id"]}: front/back inflation must sum to 1')
    return params


# ---------------------------------------------------------------------------
# Geometry
# ---------------------------------------------------------------------------

def _star_polygon(params: dict, iterations: int = 7):
    """Organic rounded five-arm star polygon in the XZ plane."""
    outer = params['outer_radius']
    inner = params['inner_radius']
    asymmetry = params['organic_asymmetry']

    tip_angles = []
    tip_radii = []
    for index in range(ARM_COUNT):
        base_angle = math.pi / 2.0 + index * SECTOR
        angle_delta = math.radians(asymmetry * ARM_ANGLE_PATTERN_DEG[index])
        tip_angles.append(base_angle + angle_delta)
        tip_radii.append(outer * (1.0 + asymmetry * 0.25 * ARM_LENGTH_PATTERN[index]))

    points = []
    for index in range(ARM_COUNT):
        tip_angle = tip_angles[index]
        tip_radius = tip_radii[index]
        points.append((tip_radius * math.cos(tip_angle), tip_radius * math.sin(tip_angle), 'tip'))
        next_angle = tip_angles[(index + 1) % ARM_COUNT]
        if index == ARM_COUNT - 1:
            next_angle += 2.0 * math.pi
        valley_angle = 0.5 * (tip_angle + next_angle) + math.radians(
            asymmetry * VALLEY_ANGLE_PATTERN_DEG[index])
        valley_radius = inner * (1.0 + asymmetry * 0.25 * VALLEY_RADIUS_PATTERN[index])
        points.append((valley_radius * math.cos(valley_angle), valley_radius * math.sin(valley_angle), 'valley'))

    for iteration in range(iterations):
        next_points = []
        count = len(points)
        for index, (x, y, kind) in enumerate(points):
            ax, ay, _ = points[(index - 1) % count]
            cx, cy, _ = points[(index + 1) % count]
            if iteration == 0:
                cut = params['arm_tip_curvature'] if kind == 'tip' else params['concave_valley_curvature']
            else:
                cut = 0.25
            next_points.append((x + cut * (ax - x), y + cut * (ay - y), kind))
            next_points.append((x + cut * (cx - x), y + cut * (cy - y), kind))
        points = next_points

    fullness = params['arm_fullness']
    if fullness:
        swelled = []
        for x, y, kind in points:
            angle = math.atan2(y, x)
            phase = ((angle - math.pi / 2.0) % SECTOR) / SECTOR
            scale = 1.0 + fullness * math.sin(math.pi * phase) ** 2
            swelled.append((x * scale, y * scale, kind))
        points = swelled

    max_radius = max(math.hypot(x, y) for x, y, _ in points)
    return [(x / max_radius * outer, y / max_radius * outer) for x, y, _ in points]


def _radius_function(polygon):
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


def _height_functions(params: dict):
    thickness = params['thickness']
    front_base = thickness * params['front_inflation']
    back_base = thickness * params['back_inflation']
    front_expo = params['front_exponent']
    back_expo = params['back_exponent']
    central = params['central_body_inflation']
    central_radius = params['central_radius']
    bulge = params['arm_surface_bulge']

    def central_factor(r: float) -> float:
        return (1.0 + central * math.exp(-((r / central_radius) ** 2))) / (1.0 + central)

    def front_height(r: float, theta: float) -> float:
        phase = ((theta - math.pi / 2.0) % SECTOR) / SECTOR
        arm_swell = math.sin(math.pi * phase) ** 2
        swell = 1.0 + bulge * arm_swell * (r ** 4)
        return front_base * max(0.0, 1.0 - r * r) ** front_expo * central_factor(r) * swell

    def back_height(r: float, theta: float) -> float:
        return back_base * max(0.0, 1.0 - r * r) ** back_expo * central_factor(r)

    return front_height, back_height, front_base, back_base


def _raw_mesh(name: str, verts, faces, mat):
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
        artlib.link_mat(obj, mat)
    artlib.shade_smooth(obj)
    return obj


def _make_tube(name: str, points, radius: float, mat, sides: int = 16):
    count = len(points)
    verts = []
    for index, point in enumerate(points):
        if index == 0:
            tangent = points[1] - points[0]
        elif index == count - 1:
            tangent = points[-1] - points[-2]
        else:
            tangent = points[index + 1] - points[index - 1]
        tangent.normalize()
        reference = Vector((0.0, -1.0, 0.0))
        binormal = tangent.cross(reference)
        if binormal.length < 1e-6:
            binormal = Vector((1.0, 0.0, 0.0))
        binormal.normalize()
        normal = binormal.cross(tangent).normalized()
        for side in range(sides):
            phi = 2.0 * math.pi * side / sides
            offset = binormal * (math.cos(phi) * radius) + normal * (math.sin(phi) * radius)
            verts.append(tuple(point + offset))
    faces = []
    for index in range(count - 1):
        for side in range(sides):
            side_next = (side + 1) % sides
            a = index * sides + side
            b = index * sides + side_next
            c = (index + 1) * sides + side_next
            d = (index + 1) * sides + side
            faces.append((a, b, c, d))
    start_center = len(verts)
    verts.append(tuple(points[0]))
    end_center = len(verts)
    verts.append(tuple(points[-1]))
    last = (count - 1) * sides
    for side in range(sides):
        side_next = (side + 1) % sides
        faces.append((start_center, side_next, side))
        faces.append((end_center, last + side, last + side_next))
    return _raw_mesh(name, verts, faces, mat)


def _make_face_objects(prefix: str, params: dict, face_mat, surface_front_y, material_state: str):
    """Low-relief molded orange-gold eyes and a curved smile on the front surface."""
    face_depth = params['face_depth']
    embed = face_depth * 0.35
    eye_x = 0.175
    eye_z = 0.145
    eye_rx = 0.058
    eye_rz = 0.072
    eye_depth = face_depth * 0.85
    objects = []
    for side, x in (('left', -eye_x), ('right', eye_x)):
        y = surface_front_y(x, eye_z) + embed
        obj = artlib.uv_sphere(f'{prefix}_eye_{side}', loc=(x, y, eye_z),
                               scale=(eye_rx, eye_depth, eye_rz), mat=face_mat,
                               segments=32, rings=16)
        # Bake the primitive's object location into mesh data so all face
        # objects share the same local/world transform pipeline as the star.
        for vertex in obj.data.vertices:
            vertex.co += Vector(obj.location)
        obj.location = (0.0, 0.0, 0.0)
        objects.append(obj)

    half_width = 0.175
    base_z = -0.02
    curve_depth = 0.13
    samples = 26
    tube_radius = face_depth * 0.85
    path = []
    for index in range(samples):
        u = -1.0 + 2.0 * index / (samples - 1)
        x = half_width * u
        z = base_z + curve_depth * (0.5 * u * u - 0.5)
        y = surface_front_y(x, z) + embed
        path.append(Vector((x, y, z)))
    objects.append(_make_tube(f'{prefix}_smile', path, tube_radius, face_mat))
    return objects


def _rotate_point(x: float, y: float, z: float, rx: float, ry: float, rz: float):
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    y, z = y * cx - z * sx, y * sx + z * cx
    x, z = x * cy + z * sy, -x * sy + z * cy
    x, y = x * cz - y * sz, x * sz + y * cz
    return x, y, z


def _orient_and_center(star, extra_objects, orientation: dict):
    rx, ry, rz = (math.radians(orientation[key]) for key in ('x', 'y', 'z'))
    all_objects = [star, *extra_objects]
    for obj in all_objects:
        for vertex in obj.data.vertices:
            x, y, z = vertex.co
            vertex.co = _rotate_point(x, y, z, rx, ry, rz)
    xs = [vertex.co.x for vertex in star.data.vertices]
    ys = [vertex.co.y for vertex in star.data.vertices]
    zs = [vertex.co.z for vertex in star.data.vertices]
    center = Vector((0.5 * (min(xs) + max(xs)), 0.5 * (min(ys) + max(ys)), 0.5 * (min(zs) + max(zs))))
    for obj in all_objects:
        for vertex in obj.data.vertices:
            vertex.co -= center
        obj.data.update()


def make_star_asset(prefix: str, params: dict, material_state: str, face_visible: bool,
                    star_mat, face_mat):
    polygon = _star_polygon(params)
    radius_at = _radius_function(polygon)
    front_height, back_height, front_base, back_base = _height_functions(params)

    def outline(theta: float) -> tuple[float, float]:
        radius = radius_at(theta)
        return radius * math.cos(theta), radius * math.sin(theta)

    star = artlib._puffed_surface(
        prefix + '_body',
        outline,
        front_height,
        back_height,
        star_mat,
        angular_steps=240,
        radial_steps=72,
    )
    star = artlib.remesh_voxel(star, voxel_size=0.030, smooth_iterations=4)
    star['candidate_state'] = material_state
    star_stats = mesh_stats(star)

    # `_puffed_surface` centers its mesh by its projected x/y/z bounds. Recover
    # the raw-to-centered offset so molded facial features sit on the surface.
    outline_samples = [outline(2.0 * math.pi * index / 720) for index in range(720)]
    bbox_x = 0.5 * (min(x for x, _ in outline_samples) + max(x for x, _ in outline_samples))
    bbox_z = 0.5 * (min(z for _, z in outline_samples) + max(z for _, z in outline_samples))
    y_center = 0.5 * (-front_base + back_base)

    def surface_front_y(x: float, z: float) -> float:
        original_x = x + bbox_x
        original_z = z + bbox_z
        theta = math.atan2(original_z, original_x)
        radius = radius_at(theta)
        r = min(0.995, math.hypot(original_x, original_z) / max(radius, 1e-6))
        height = front_height(r, theta)
        return -height - y_center

    face_objects = []
    if face_visible:
        face_objects = _make_face_objects(prefix, params, face_mat, surface_front_y, material_state)
    _orient_and_center(star, face_objects, params['orientation'])
    face_stats = [mesh_stats(obj) for obj in face_objects]

    combined = {
        'vertices': star_stats['vertices'] + sum(s['vertices'] for s in face_stats),
        'faces': star_stats['faces'] + sum(s['faces'] for s in face_stats),
        'nonManifoldEdges': star_stats['nonManifoldEdges'] + sum(s['nonManifoldEdges'] for s in face_stats),
        'degenerateFaces': star_stats['degenerateFaces'] + sum(s['degenerateFaces'] for s in face_stats),
        'signedVolume': round(star_stats['signedVolume'] + sum(s['signedVolume'] for s in face_stats), 6),
    }
    return star, face_objects, {'star': star_stats, 'face': face_stats, 'combined': combined}, polygon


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


# ---------------------------------------------------------------------------
# Materials and render
# ---------------------------------------------------------------------------

def _jelly_overrides(params: dict):
    return {
        'roughness': params['roughness'],
        'subsurface': params['subsurface_scattering'],
        'transmission': params['transmission'],
        'coat': params['coat'],
        'coat_roughness': params['coat_roughness'],
        'specular': params['specular'],
        'ior': params['ior'],
        'subsurface_radius': tuple(params['subsurface_radius']),
        'subsurface_scale': params['subsurface_scale'],
        'bump_strength': params['bump_strength'],
        'bump_scale': params['bump_scale'],
    }


def make_star_material(prefix: str, params: dict, material_state: str):
    if material_state == 'empty':
        return A.make_confection_material(
            prefix + '_empty_mat', EMPTY_COLOR, 'yellow', overrides=EMPTY_OVERRIDES)
    return A.make_confection_material(
        prefix + '_jelly_mat', params['material_color'], 'yellow', overrides=_jelly_overrides(params))


def make_face_material(prefix: str, params: dict, material_state: str):
    if material_state == 'empty':
        return A.make_confection_material(
            prefix + '_empty_face_mat', EMPTY_FACE_COLOR, 'yellow',
            overrides={**EMPTY_OVERRIDES, 'roughness': 0.24, 'coat': 0.08})
    return A.make_confection_material(
        prefix + '_face_mat', params['face_color'], 'orange',
        overrides={
            'roughness': params['face_roughness'],
            'subsurface': params['face_subsurface'],
            'transmission': params['face_transmission'],
            'coat': 0.12,
            'coat_roughness': 0.14,
            'specular': 0.35,
            'ior': 1.48,
            'subsurface_radius': (1.0, 0.36, 0.06),
            'subsurface_scale': 0.18,
            'bump_strength': 0.001,
            'bump_scale': 50.0,
        })


def configure_camera(scene):
    cam = bpy.data.objects['CAM_Main']
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = ORTHO_SCALE
    cam.location = (0.0, -10.0, 0.0)
    cam.rotation_euler = (math.pi / 2.0, 0.0, 0.0)
    scene.camera = cam


def render_candidate(scene, candidate, state, out: Path, args):
    state_def = STATE_DEFS[state]
    params = candidate_params(candidate)
    params['face_visible'] = state_def['face']
    material_state = state_def['material']
    A.clear_scene(scene)
    star_mat = make_star_material(candidate['slug'], params, material_state)
    face_mat = make_face_material(candidate['slug'], params, material_state) if state_def['face'] else None
    prefix = f'{candidate["slug"]}_{state}'
    star, face_objects, stats, polygon = make_star_asset(
        prefix, params, material_state, state_def['face'], star_mat, face_mat)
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
        'study': candidate['study'],
        'state': state,
        'materialState': material_state,
        'faceVisible': state_def['face'],
        'file': str(rel),
        'params': params,
        'materialOverrides': _jelly_overrides(params) if material_state == 'filled' else EMPTY_OVERRIDES,
        'mesh': stats,
        'polygonPoints': len(polygon),
    }


def main():
    args = parse_args()
    out = Path(args.out)
    if not out.is_absolute():
        out = REPO_ROOT / out
    selected = {s.strip() for s in args.only.split(',') if s.strip()}
    states = [s.strip() for s in args.states.split(',') if s.strip()]
    for state in states:
        if state not in STATE_DEFS:
            raise SystemExit(f'Unknown state: {state}')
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
        'purpose': 'Victory reward star organic jelly redesign exploration',
        'status': 'exploratory; production assets unchanged pending visual review',
        'referenceNote': 'Attached smiling yellow jelly star image was not available to the session; parameters follow the written brief.',
        'blenderVersion': bpy.app.version_string,
        'renderConfig': {**A.RENDER_CONFIG, 'explorationSamples': args.samples,
                         'explorationResolution': args.resolution,
                         'orthoScale': ORTHO_SCALE},
        'lightRig': A.LIGHT_RIG,
        'commonParams': COMMON,
        'stateDefs': STATE_DEFS,
        'emptyMaterial': {'color': EMPTY_COLOR, 'overrides': EMPTY_OVERRIDES,
                          'faceColor': EMPTY_FACE_COLOR},
        'candidates': CANDIDATES,
        'shots': shots,
    }
    if meta_path.exists():
        try:
            old = json.loads(meta_path.read_text())
            if selected or set(states) != set(DEFAULT_STATES):
                kept = [s for s in old.get('shots', [])
                        if not any(s['id'] == c['id'] and s['state'] in states for c in candidates)]
                meta['shots'] = kept + shots
        except Exception:
            pass
    meta_path.write_text(json.dumps(meta, indent=2) + '\n')
    print(f'[victory-star] wrote {meta_path} ({len(meta["shots"])} shots)', flush=True)


if __name__ == '__main__':
    main()
