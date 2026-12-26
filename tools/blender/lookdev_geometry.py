"""Decomp-aligned geometry lookdev experiments for the six regular candies.

Variants are compared by 50% overlays against decompiled Candy Crush HD atlas
sprites (local reference, not committed) while holding the Cycles studio rig,
camera, hard-candy shader and per-family median base hue constant. The shortlist
tracks the decompiled originals: tall waisted green barrel (aspect 0.90), blue
ball with equatorial seam (~1.05), orange ring lozenge (1.35), upright red
kidney bean, six-lobe purple cluster (1.07) and yellow teardrop (0.80).

Run from the repository root:

    blender -b --python tools/blender/lookdev_geometry.py -- \
        --out docs/artwork/lookdev/geometry/renders

Outputs comparison variant PNGs, reference-weight closeups/lineup and
metadata.json. Contact sheets are composed by
tools/blender/build_geometry_sheets.py.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lookdev_experiments import (  # noqa: E402
    ROOT,
    apply_lighting,
    reset_scene,
    setup_camera,
    setup_lights,
    setup_render,
    setup_world,
    smooth,
)

DEFAULT_OUT = ROOT / "docs/artwork/lookdev/geometry/renders"
# Measured projected alpha coverage of the six regular candies in a reference
# Candy Crush board cell (65x65 crop, 8x8 board screenshot). Preserve this
# hierarchy instead of equalizing every family to one coverage value.
REFERENCE_COVERAGE = {
    "green": 0.4854,
    "blue": 0.4369,
    "orange": 0.1988,
    "red": 0.2540,
    "purple": 0.3846,
    "yellow": 0.3221,
}

# Current production texture median hues, from public/assets/images/candy-*-normal.png.
FAMILY_COLORS = {
    "green": "#5bc843",
    "blue": "#3395eb",
    "orange": "#ed8927",
    "red": "#dd3b49",
    "purple": "#9e4dc9",
    "yellow": "#f3d02b",
}
FAMILY_LABELS = {
    "green": "Green barrel pillow",
    "blue": "Blue seam ball",
    "orange": "Orange ring lozenge",
    "red": "Red jelly bean",
    "purple": "Purple 6-lobe cluster",
    "yellow": "Yellow lemon drop",
}
SLOTS = {"green": -5.5, "blue": -3.3, "orange": -1.1, "red": 1.1, "purple": 3.3, "yellow": 5.5}

# One fixed hard-candy shader for every geometry variant; only base hue changes per family.
GEOMETRY_SHADER = {
    "metallic": 0.0,
    "roughness": 0.21,
    "ior": 1.48,
    "specular": 0.5,
    "coat": 0.35,
    "coat_roughness": 0.13,
    "subsurface": 0.05,
    "transmission": 0.03,
}


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="Directory for geometry renders and metadata.json")
    parser.add_argument("--samples", type=int, default=32)
    parser.add_argument("--only", default="", help="Comma-separated families or 'reference-weight' / 'normalized'")
    return parser.parse_args(argv)


def srgb_to_linear(value: float) -> float:
    value = value / 255.0
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def hex_linear(hex_color: str) -> tuple[float, float, float, float]:
    raw = hex_color.lstrip("#")
    rgb = [srgb_to_linear(int(raw[i:i + 2], 16)) for i in (0, 2, 4)]
    return (rgb[0], rgb[1], rgb[2], 1.0)


def make_family_material(name: str, hex_color: str) -> bpy.types.Material:
    mat = bpy.data.materials.new(f"Geom_{name}")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_linear(hex_color)
    bsdf.inputs["Metallic"].default_value = GEOMETRY_SHADER["metallic"]
    bsdf.inputs["Roughness"].default_value = GEOMETRY_SHADER["roughness"]
    bsdf.inputs["IOR"].default_value = GEOMETRY_SHADER["ior"]
    bsdf.inputs["Specular IOR Level"].default_value = GEOMETRY_SHADER["specular"]
    bsdf.inputs["Coat Weight"].default_value = GEOMETRY_SHADER["coat"]
    bsdf.inputs["Coat Roughness"].default_value = GEOMETRY_SHADER["coat_roughness"]
    bsdf.inputs["Subsurface Weight"].default_value = GEOMETRY_SHADER["subsurface"]
    bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.45, 0.25)
    bsdf.inputs["Subsurface Scale"].default_value = 0.35
    bsdf.inputs["Transmission Weight"].default_value = GEOMETRY_SHADER["transmission"]
    mat.diffuse_color = hex_linear(hex_color)
    return mat


def recalc_normals(obj: bpy.types.Object) -> None:
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def mesh_object(name: str, verts: list[tuple[float, float, float]], faces: list[tuple[int, ...]], material: bpy.types.Material) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(f"{name}Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(material)
    recalc_normals(obj)
    smooth(obj)
    return obj


def superellipsoid(name: str, a: float, b: float, c: float, *, n_xy: float, elev_power: float, material: bpy.types.Material, lobes: tuple[int, float] | None = None, dimple: tuple[float, float, float] | None = None, ridge: tuple[float, float, float] | None = None, waist: float = 0.0, seam: tuple[float, float] | None = None, segments: int = 64, rings: int = 32) -> bpy.types.Object:
    """Superellipsoid/pillow with optional 5-lobe flower modulation.

    n_xy=2 is a circle; >2 becomes a rounded-square superellipse in XY.
    elev_power=1 is an ellipsoid profile; <1 fills the rim (thicker pillow).
    """
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for ring in range(1, rings + 1):
        v = -math.pi / 2 + math.pi * ring / (rings + 1)
        cv = math.cos(v)
        sv = math.sin(v)
        r = abs(cv) ** elev_power
        z = c * (1.0 if sv >= 0 else -1.0) * abs(sv) ** elev_power
        for seg in range(segments):
            u = math.tau * seg / segments
            cu = math.cos(u)
            su = math.sin(u)
            lobe = 1.0 + (lobes[1] * math.cos(lobes[0] * u) if lobes else 0.0)
            x = a * lobe * r * (1.0 if cu >= 0 else -1.0) * abs(cu) ** (2.0 / n_xy)
            y = b * lobe * r * (1.0 if su >= 0 else -1.0) * abs(su) ** (2.0 / n_xy)
            if waist:
                x *= 1.0 - waist * (1.0 - (y / b) ** 2)
            belt = 1.0
            if seam is not None:
                belt = 1.0 + seam[0] * math.exp(-(((y / b) / seam[1]) ** 2))
                x *= belt
            zv = z * belt
            if dimple is not None:
                rho = math.sqrt((x / a) ** 2 + (y / b) ** 2)
                zv *= 1.0 - dimple[0] * math.exp(-((rho / dimple[1]) ** dimple[2]))
            if ridge is not None:
                rho = math.sqrt((x / a) ** 2 + (y / b) ** 2)
                zv *= 1.0 + ridge[0] * math.exp(-(((rho - ridge[1]) / ridge[2]) ** 2))
            verts.append((x, y, zv))
    bottom = len(verts)
    pole_z = c * (1.0 - dimple[0]) if dimple is not None else c
    verts.append((0.0, 0.0, -pole_z))
    top = len(verts)
    verts.append((0.0, 0.0, pole_z))
    for ring in range(rings - 1):
        for seg in range(segments):
            a1 = ring * segments + seg
            a2 = ring * segments + (seg + 1) % segments
            b1 = (ring + 1) * segments + seg
            b2 = (ring + 1) * segments + (seg + 1) % segments
            faces.append((a1, a2, b2, b1))
    for seg in range(segments):
        nxt = (seg + 1) % segments
        faces.append((bottom, nxt, seg))
        last = (rings - 1) * segments
        faces.append((top, last + seg, last + nxt))
    return mesh_object(name, verts, faces, material)


def rounded_cube(name: str, size_xy: float, depth: float, bevel: float, material: bpy.types.Material) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 0.0))
    obj = bpy.context.object
    obj.name = name
    obj.scale = (size_xy, size_xy, depth)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    modifier = obj.modifiers.new("RoundedCubeBevel", "BEVEL")
    modifier.width = bevel
    modifier.segments = 10
    modifier.limit_method = "ANGLE"
    modifier.harden_normals = True
    obj.data.materials.append(material)
    smooth(obj)
    return obj


def normalize_mesh_object(obj: bpy.types.Object, max_xy: float, z_ratio: float) -> None:
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mesh = obj.data
    xs = [v.co.x for v in mesh.vertices]
    ys = [v.co.y for v in mesh.vertices]
    zs = [v.co.z for v in mesh.vertices]
    cx = (min(xs) + max(xs)) / 2
    cy = (min(ys) + max(ys)) / 2
    cz = (min(zs) + max(zs)) / 2
    extent_x = max(xs) - min(xs)
    extent_y = max(ys) - min(ys)
    extent_z = max(zs) - min(zs)
    scale_xy = max_xy / max(extent_x, extent_y)
    scale_z = (z_ratio * max_xy) / extent_z if extent_z > 0 else scale_xy
    for v in mesh.vertices:
        v.co.x = (v.co.x - cx) * scale_xy
        v.co.y = (v.co.y - cy) * scale_xy
        v.co.z = (v.co.z - cz) * scale_z
    mesh.update()


def metaball_shape(name: str, elements: list[tuple[tuple[float, float], float, float]], material: bpy.types.Material, *, max_xy: float, z_ratio: float, resolution: float = 0.06) -> bpy.types.Object:
    """Build a merged shape from XY balls; third tuple item is optional y elongation via extra point."""
    meta = bpy.data.metaballs.new(f"{name}Meta")
    meta.resolution = resolution
    meta.render_resolution = resolution
    meta.threshold = 0.6
    for (x, y), radius, stiffness in elements:
        element = meta.elements.new()
        element.co = (x, y, 0.0)
        element.radius = radius
        element.stiffness = stiffness
    obj = bpy.data.objects.new(name, meta)
    bpy.context.scene.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(material)
    normalize_mesh_object(obj, max_xy, z_ratio)
    smooth(obj)
    return obj


def bean(name: str, arc_degrees: float, bend_radius: float, ball_radius: float, material: bpy.types.Material, *, depth_ratio: float = 0.46) -> bpy.types.Object:
    count = 11
    elements: list[tuple[tuple[float, float], float, float]] = []
    span = math.radians(arc_degrees)
    for index in range(count):
        t = -1.0 + 2.0 * index / (count - 1)
        angle = t * span / 2
        x = bend_radius * math.sin(angle)
        y = -bend_radius * math.cos(angle)
        taper = 1.0 - 0.18 * abs(t)
        elements.append(((x, y), ball_radius * taper, 2.0))
    return metaball_shape(name, elements, material, max_xy=1.84, z_ratio=depth_ratio)


def drop(name: str, spec: list[tuple[tuple[float, float], float, float]], material: bpy.types.Material, *, aspect: float | None = None) -> bpy.types.Object:
    obj = metaball_shape(name, spec, material, max_xy=1.84, z_ratio=0.56)
    if aspect is not None:
        match_aspect_x(obj, aspect)
    return obj


def rotate_z(obj: bpy.types.Object, degrees: float) -> bpy.types.Object:
    obj.rotation_euler[2] = math.radians(degrees)
    return obj


def match_aspect_x(obj: bpy.types.Object, target_aspect: float) -> bpy.types.Object:
    xs = [vertex.co.x for vertex in obj.data.vertices]
    ys = [vertex.co.y for vertex in obj.data.vertices]
    cx = (min(xs) + max(xs)) / 2
    width = max(xs) - min(xs)
    height = max(ys) - min(ys)
    scale_x = target_aspect * height / width
    for vertex in obj.data.vertices:
        vertex.co.x = cx + (vertex.co.x - cx) * scale_x
    obj.data.update()
    return obj


def build_variants(materials: dict[str, bpy.types.Material]) -> dict[str, list[tuple[str, str, list[str], bpy.types.Object]]]:
    """Return family -> [(shotSuffix, label, settingsLines, object)]."""
    variants: dict[str, list[tuple[str, str, list[str], bpy.types.Object]]] = {}

    green_mat = materials["green"]
    variants["green"] = [
        ("baseline-rounded-cube", "Rounded cube (current silhouette)", ["Rounded-square planform | depth 34%", "Flat front face (current-like)"], rounded_cube("GreenCube", 1.72, 0.58, 0.30, green_mat)),
        ("barrel-4.6", "Tall waisted pillow 4.6", ["Aspect 0.90 | waist 5% | depth 46%", "n_xy = 4.6 | square outline + bulge"], superellipsoid("GreenBarrel46", 0.92, 0.98, 0.42, n_xy=4.6, elev_power=0.88, waist=0.05, material=green_mat)),
        ("barrel-5.2", "Tall waisted pillow 5.2", ["Aspect 0.90 | waist 5% | depth 46%", "n_xy = 5.2 | straighter shoulders"], superellipsoid("GreenBarrel52", 0.92, 0.98, 0.42, n_xy=5.2, elev_power=0.88, waist=0.05, material=green_mat)),
        ("barrel-6.0", "Tall waisted pillow 6.0", ["Aspect 0.90 | waist 5% | depth 46%", "n_xy = 6.0 | crisper square corners"], superellipsoid("GreenBarrel60", 0.92, 0.98, 0.42, n_xy=6.0, elev_power=0.88, waist=0.05, material=green_mat)),
    ]

    blue_mat = materials["blue"]
    variants["blue"] = [
        ("thin-disc", "Shallow circular disc (current-like)", ["n_xy = 2.0 | depth 26%", "elev_power 1.0 | uniform face"], superellipsoid("BlueDisc", 0.93, 0.93, 0.24, n_xy=2.0, elev_power=1.0, material=blue_mat)),
        ("fuller-lens", "Fuller circular lens", ["n_xy = 2.0 | depth 46%", "elev_power 0.90 | stronger front curve"], superellipsoid("BlueLens", 0.93, 0.93, 0.43, n_xy=2.0, elev_power=0.90, material=blue_mat)),
        ("ball-seam-0.05", "Ball with equator seam 5%", ["Aspect ~1.05 | depth 96%", "Seam height 5% | seam width 14%"], superellipsoid("BlueSeam05", 0.90, 0.91, 0.86, n_xy=2.0, elev_power=0.95, seam=(0.05, 0.14), material=blue_mat)),
        ("ball-seam-0.09", "Ball with equator seam 9%", ["Aspect ~1.08 | depth 96%", "Seam height 9% | seam width 12%"], superellipsoid("BlueSeam09", 0.90, 0.91, 0.86, n_xy=2.0, elev_power=0.95, seam=(0.09, 0.12), material=blue_mat)),
    ]

    orange_mat = materials["orange"]
    variants["orange"] = [
        ("convex-1.35", "Convex ring lozenge (1.35)", ["Aspect 1.35 | depth 44%", "Smooth center (no ring dimple)"], superellipsoid("Orange135", 0.95, 0.704, 0.42, n_xy=2.15, elev_power=0.9, material=orange_mat)),
        ("ring-1.35-0.35", "Ring dimple 0.35 (1.35)", ["Aspect 1.35 | central dimple 35%", "Dimple radius 0.50 | super-Gaussian 2.4"], superellipsoid("OrangeRing135_35", 0.95, 0.704, 0.42, n_xy=2.15, elev_power=0.9, material=orange_mat, dimple=(0.35, 0.50, 2.4), segments=128, rings=64)),
        ("ring-1.35-0.50", "Ring dimple 0.50 (1.35)", ["Aspect 1.35 | central dimple 50%", "Dimple radius 0.50 | super-Gaussian 2.4"], superellipsoid("OrangeRing135_50", 0.95, 0.704, 0.42, n_xy=2.15, elev_power=0.9, material=orange_mat, dimple=(0.50, 0.50, 2.4), segments=128, rings=64)),
        ("ring-1.35-0.50-ridge", "Ring dimple 0.50 + torus ridge", ["Aspect 1.35 | dimple 50% at r=0.42", "Raised annulus +10% at r=0.52"], superellipsoid("OrangeRing135_50Ridge", 0.95, 0.704, 0.42, n_xy=2.15, elev_power=0.9, material=orange_mat, dimple=(0.50, 0.42, 2.2), ridge=(0.10, 0.52, 0.15), segments=128, rings=64)),
    ]

    red_mat = materials["red"]
    variants["red"] = [
        ("arc-115", "Vertical kidney arc 115°", ["Arc span 115° | bend radius 0.72", "Ball radius 0.56 | upright"], rotate_z(bean("RedDeep", 115.0, 0.72, 0.56, red_mat, depth_ratio=0.50), -90.0)),
        ("arc-95", "Vertical kidney arc 95°", ["Arc span 95° | bend radius 0.78", "Ball radius 0.60 | upright"], rotate_z(bean("RedMedium", 95.0, 0.78, 0.60, red_mat, depth_ratio=0.50), -90.0)),
        ("arc-80", "Vertical kidney arc 80°", ["Arc span 80° | bend radius 0.84", "Ball radius 0.62 | upright"], rotate_z(bean("RedPlump", 80.0, 0.84, 0.62, red_mat, depth_ratio=0.50), -90.0)),
        ("arc-65", "Vertical kidney arc 65°", ["Arc span 65° | bend radius 0.90", "Ball radius 0.66 | upright"], rotate_z(bean("RedOval", 65.0, 0.90, 0.66, red_mat, depth_ratio=0.50), -90.0)),
    ]

    purple_mat = materials["purple"]
    # Lobe angles (element XY plane, degrees) matching the decompiled purple
    # sprite's six perimeter bumps after 90-degree screen-axis conversion.
    cluster_angles = (2.0, 62.0, 113.0, 181.0, 242.0, 294.0)

    def cluster6(name: str, center_radius: float, ring_radius: float, outer_radii: tuple[float, ...]) -> bpy.types.Object:
        elements: list[tuple[tuple[float, float], float, float]] = [((0.0, 0.0), center_radius, 2.0)]
        for angle, radius in zip(cluster_angles, outer_radii):
            rad = math.radians(angle)
            elements.append(((ring_radius * math.cos(rad), ring_radius * math.sin(rad)), radius, 2.0))
        obj = metaball_shape(name, elements, purple_mat, max_xy=1.84, z_ratio=0.50, resolution=0.045)
        return match_aspect_x(obj, 1.07)

    variants["purple"] = [
        ("lobes-0.06", "Shallow radial lobes 0.06", ["5-lobe radial modulation 0.06", "Round outline | depth 0.48"], superellipsoid("PurpleRadial06", 0.88, 0.88, 0.44, n_xy=2.0, elev_power=0.85, material=purple_mat, lobes=(5, 0.06))),
        ("cluster-6-tight", "Fused 6-lobe cluster (tight)", ["Center + 6 fused lobes | radius 0.48", "Ball 0.56 | shallow valleys | aspect 1.07"], cluster6("PurpleCluster6Tight", 0.62, 0.48, (0.56,) * 6)),
        ("cluster-6-balanced", "Fused 6-lobe cluster (balanced)", ["Center + 6 fused lobes | radius 0.51", "Ball 0.53 | medium valleys | aspect 1.07"], cluster6("PurpleCluster6Balanced", 0.57, 0.51, (0.53,) * 6)),
        ("cluster-6-open", "Fused 6-lobe cluster (open)", ["Center + 6 fused lobes | radius 0.55", "Ball 0.50 | deeper valleys | aspect 1.07"], cluster6("PurpleCluster6Open", 0.52, 0.55, (0.50,) * 6)),
    ]

    yellow_mat = materials["yellow"]
    variants["yellow"] = [
        ("drop-baseline", "Teardrop baseline (aspect 0.80)", ["Bottom ball 0.78 → tip 0.28", "Scaled to reference aspect 0.80"], drop("YellowBaseline", [((0.0, -0.25), 0.78, 2.0), ((0.0, 0.08), 0.68, 2.0), ((0.0, 0.40), 0.50, 2.0), ((0.0, 0.62), 0.28, 2.0)], yellow_mat, aspect=0.80)),
        ("drop-plumper", "Plumper teardrop (aspect 0.80)", ["Broader base + rounder shoulder", "Scaled to reference aspect 0.80"], drop("YellowPlumper", [((0.0, -0.22), 0.82, 2.0), ((0.0, 0.08), 0.74, 2.0), ((0.0, 0.36), 0.55, 2.0), ((0.0, 0.56), 0.32, 2.0)], yellow_mat, aspect=0.80)),
        ("drop-rounder", "Rounder plump drop (aspect 0.80)", ["Widest base, shorter taper", "Scaled to reference aspect 0.80"], drop("YellowRounder", [((0.0, -0.18), 0.86, 2.0), ((0.0, 0.08), 0.78, 2.0), ((0.0, 0.32), 0.60, 2.0), ((0.0, 0.48), 0.36, 2.0)], yellow_mat, aspect=0.80)),
    ]
    return variants


def measure_alpha_coverage(path: Path) -> float:
    image = bpy.data.images.load(str(path), check_existing=False)
    width, height = image.size
    pixels = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    alpha = pixels.reshape(height, width, 4)[:, :, 3]
    coverage = float((alpha > 0.02).mean())
    bpy.data.images.remove(image)
    return coverage


def main() -> None:
    args = parse_args()
    out_dir = Path(args.out)
    if not out_dir.is_absolute():
        out_dir = ROOT / out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    only = {part.strip() for part in args.only.split(",") if part.strip()}

    scene = reset_scene()
    setup_render(scene, args.samples)
    world = setup_world(scene)
    lights = setup_lights()
    camera = setup_camera(scene)
    apply_lighting(lights, world, ["key", "fill", "rim"], 0.15)
    scene.view_settings.view_transform = "Khronos PBR Neutral"

    materials = {family: make_family_material(family, FAMILY_COLORS[family]) for family in FAMILY_COLORS}
    variants = build_variants(materials)

    # Hide everything initially; render each closeup solo.
    for family_variants in variants.values():
        for _, _, _, obj in family_variants:
            obj.hide_render = True
            obj.hide_viewport = True

    shots: list[dict[str, object]] = []
    coverage_data: dict[str, dict[str, float]] = {}

    def set_closeup(target_obj: bpy.types.Object | None = None) -> None:
        scene.render.resolution_x = 420
        scene.render.resolution_y = 420
        camera.data.ortho_scale = 2.45
        camera.location = (0.0, 0.0, 10.0)
        for family_variants in variants.values():
            for _, _, _, obj in family_variants:
                obj.hide_render = True
                obj.hide_viewport = True
        if target_obj is not None:
            target_obj.hide_render = False
            target_obj.hide_viewport = False
            target_obj.location = (0.0, 0.0, 0.0)

    def render_variant(family: str, suffix: str, label: str, settings_lines: list[str], obj: bpy.types.Object) -> None:
        if only and family not in only:
            return
        set_closeup(obj)
        filename = f"{family}-{suffix}.png"
        path = out_dir / filename
        scene.render.filepath = str(path)
        shots.append({
            "experiment": family,
            "name": f"{family}-{suffix}",
            "label": label,
            "image": filename,
            "camera": f"closeup:{family}",
            "resolution": [420, 420],
            "samples": args.samples,
            "view_transform": "Khronos PBR Neutral",
            "lighting": ["key", "fill", "rim"],
            "world_strength": 0.15,
            "family": family,
            "variant": suffix,
            "settings_lines": settings_lines,
            "notes": "Geometry-only study: fixed hard-candy shader parameters and studio rig; current median hue as base color.",
        })
        print(f"[geometry] {filename}: {label}", flush=True)
        bpy.ops.render.render(write_still=True)

    for family, family_variants in variants.items():
        for suffix, label, settings_lines, obj in family_variants:
            render_variant(family, suffix, label, settings_lines, obj)

    # Selected revised candidates for the reference-weight pass.
    selected = {
        "green": "barrel-6.0",
        "blue": "ball-seam-0.05",
        "orange": "ring-1.35-0.50-ridge",
        "red": "arc-80",
        "purple": "cluster-6-balanced",
        "yellow": "drop-baseline",
    }
    selected_objects: dict[str, bpy.types.Object] = {}
    for family, suffix in selected.items():
        match = next(item for item in variants[family] if item[0] == suffix)
        selected_objects[family] = match[3]

    if not only or "normalized" in only or "reference-weight" in only:
        for family, obj in selected_objects.items():
            set_closeup(obj)
            provisional = out_dir / f"__coverage-{family}.png"
            scene.render.filepath = str(provisional)
            bpy.ops.render.render(write_still=True)
            coverage = measure_alpha_coverage(provisional)
            target = REFERENCE_COVERAGE[family]
            factor = math.sqrt(target / max(coverage, 1e-6))
            obj.scale = (obj.scale.x * factor, obj.scale.y * factor, obj.scale.z * factor)
            final_path = out_dir / f"reference-weight-{family}.png"
            scene.render.filepath = str(final_path)
            scene.render.resolution_x = 420
            scene.render.resolution_y = 420
            camera.data.ortho_scale = 2.45
            camera.location = (0.0, 0.0, 10.0)
            bpy.ops.render.render(write_still=True)
            final_coverage = measure_alpha_coverage(final_path)
            coverage_data[family] = {
                "provisionalCoverage": round(coverage, 4),
                "scale": round(factor, 4),
                "referenceCoverage": target,
                "finalCoverage": round(final_coverage, 4),
            }
            shots.append({
                "experiment": "reference-weight",
                "name": f"reference-weight-{family}",
                "label": f"{FAMILY_LABELS[family]} — reference weight",
                "image": f"reference-weight-{family}.png",
                "camera": f"closeup:{family}",
                "resolution": [420, 420],
                "samples": args.samples,
                "view_transform": "Khronos PBR Neutral",
                "lighting": ["key", "fill", "rim"],
                "world_strength": 0.15,
                "family": family,
                "variant": selected[family],
                "settings_lines": [
                    f"Selected: {selected[family]}",
                    f"Optical coverage {coverage * 100:.1f}% → {final_coverage * 100:.1f}%",
                    f"Scale ×{factor:.2f} | reference coverage {target * 100:.1f}%",
                ],
                "notes": "Coverage scaled to the measured reference hierarchy instead of equalizing every family.",
            })
            print(f"[geometry] reference-weight-{family}: {coverage*100:.1f}% -> {final_coverage*100:.1f}% (scale {factor:.2f})", flush=True)
            if provisional.exists():
                provisional.unlink()

        # Lineup of all six reference-weight candidates.
        scene.render.resolution_x = 1020
        scene.render.resolution_y = 360
        camera.data.ortho_scale = 14.6
        camera.location = (0.0, 0.0, 10.0)
        for family, obj in selected_objects.items():
            obj.hide_render = False
            obj.hide_viewport = False
            obj.location = (SLOTS[family], 0.0, 0.0)
        scene.render.filepath = str(out_dir / "reference-weight-lineup.png")
        bpy.ops.render.render(write_still=True)
        shots.append({
            "experiment": "reference-weight",
            "name": "reference-weight-lineup",
            "label": "Reference-weight six-family geometry lineup",
            "image": "reference-weight-lineup.png",
            "camera": "lineup",
            "resolution": [1020, 360],
            "samples": args.samples,
            "view_transform": "Khronos PBR Neutral",
            "lighting": ["key", "fill", "rim"],
            "world_strength": 0.15,
            "family": "all",
            "variant": "selected-reference-weight",
            "settings_lines": [
                "green barrel 6.0 | blue seam ball | orange ring 1.35/ridge",
                "red arc 80° | purple 6-lobe balanced | yellow drop",
                "Coverage follows board-sample hierarchy (not equalized)",
            ],
            "notes": "Reference-weight candidates under the fixed geometry-test shader and studio rig.",
        })
        print("[geometry] reference-weight-lineup rendered", flush=True)

    metadata = {
        "project": "Candy Match Puzzle",
        "purpose": "Geometry-first regular-candy lookdev experiments; evaluates silhouette/volume critiques with fixed lighting and shader",
        "blenderVersion": bpy.app.version_string,
        "engine": "CYCLES",
        "device": "CPU",
        "samples": args.samples,
        "familyColors": FAMILY_COLORS,
        "familyLabels": FAMILY_LABELS,
        "fixedShader": GEOMETRY_SHADER,
        "referenceCoverage": REFERENCE_COVERAGE,
        "selected": selected,
        "opticalWeight": coverage_data,
        "shots": shots,
    }
    (out_dir / "metadata.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    print(f"[geometry] wrote {out_dir / 'metadata.json'} ({len(shots)} shots)", flush=True)


if __name__ == "__main__":
    main()
