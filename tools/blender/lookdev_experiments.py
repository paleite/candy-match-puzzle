"""Reproducible Cycles look-development experiments for Candy Match Puzzle.

Run headless from the repository root:

    blender -b --python tools/blender/lookdev_experiments.py -- --out docs/artwork/lookdev/renders

The scene contains six representative candy families (hard candy, gummy fish,
chocolate sprinkle sphere, piped frosting, licorice coil and jelly tile) in a
shared studio lighting rig. Experiments follow the ablation plan in the
rendering study:

- A: lighting contributions
- B: hard-candy roughness
- C: hard-candy coat weight
- D: gummy subsurface weight
- E: color management view transform

All parameters are proposed experimental starting points, not recovered King
production settings. Rendered PNGs and metadata are written for the contact
sheet builder in tools/blender/build_lookdev_sheets.py.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = ROOT / "docs/artwork/lookdev/renders"

# Scene scale: representative candies are ~2 Blender units in diameter and sit
# around the origin in the XY plane, facing the camera along +Z.
SLOTS = {
    "hard_candy": -5.0,
    "gummy_fish": -3.0,
    "chocolate": -1.0,
    "frosting": 1.0,
    "licorice": 3.0,
    "jelly": 5.0,
}
SLOT_LABELS = {
    "hard_candy": "Hard candy (red)",
    "gummy_fish": "Gummy fish (blue)",
    "chocolate": "Chocolate + sugar sprinkles",
    "frosting": "Piped frosting",
    "licorice": "Licorice coil",
    "jelly": "Jelly tile",
}

# Production starting materials from the study (all tunable experimental defaults).
PRODUCTION_MATERIALS = {
    "hard_candy": {
        "base_hex": "#e5203f", "roughness": 0.21, "ior": 1.48, "metallic": 0.0,
        "specular": 0.5, "coat": 0.35, "coat_roughness": 0.13,
        "subsurface": 0.05, "transmission": 0.03,
    },
    "gummy_fish": {
        "base_hex": "#179cff", "roughness": 0.27, "ior": 1.45, "metallic": 0.0,
        "specular": 0.5, "coat": 0.22, "coat_roughness": 0.18,
        "subsurface": 0.18, "transmission": 0.18,
    },
    "chocolate": {
        "base_hex": "#43241a", "roughness": 0.36, "ior": 1.46, "metallic": 0.0,
        "specular": 0.5, "coat": 0.08, "coat_roughness": 0.24,
        "subsurface": 0.04, "transmission": 0.0,
    },
    "frosting": {
        "base_hex": "#f6e7d2", "roughness": 0.48, "ior": 1.44, "metallic": 0.0,
        "specular": 0.5, "coat": 0.05, "coat_roughness": 0.30,
        "subsurface": 0.14, "transmission": 0.0,
    },
    "licorice": {
        "base_hex": "#201923", "roughness": 0.33, "ior": 1.48, "metallic": 0.0,
        "specular": 0.5, "coat": 0.12, "coat_roughness": 0.20,
        "subsurface": 0.01, "transmission": 0.0,
    },
    "jelly": {
        "base_hex": "#ff8cc6", "roughness": 0.14, "ior": 1.36, "metallic": 0.0,
        "specular": 0.5, "coat": 0.12, "coat_roughness": 0.14,
        "subsurface": 0.30, "transmission": 0.45,
    },
    "sprinkle_red": {"base_hex": "#ff4466", "roughness": 0.20, "ior": 1.48, "metallic": 0.0, "specular": 0.5, "coat": 0.25, "coat_roughness": 0.14, "subsurface": 0.02, "transmission": 0.0},
    "sprinkle_yellow": {"base_hex": "#ffd43b", "roughness": 0.20, "ior": 1.48, "metallic": 0.0, "specular": 0.5, "coat": 0.25, "coat_roughness": 0.14, "subsurface": 0.02, "transmission": 0.0},
    "sprinkle_green": {"base_hex": "#38d36b", "roughness": 0.20, "ior": 1.48, "metallic": 0.0, "specular": 0.5, "coat": 0.25, "coat_roughness": 0.14, "subsurface": 0.02, "transmission": 0.0},
    "sprinkle_blue": {"base_hex": "#32a4ff", "roughness": 0.20, "ior": 1.48, "metallic": 0.0, "specular": 0.5, "coat": 0.25, "coat_roughness": 0.14, "subsurface": 0.02, "transmission": 0.0},
}

LIGHT_DEFS = {
    "key": {"location": (-3.0, 4.0, 5.0), "shape": "RECTANGLE", "size": 3.0, "size_y": 2.0, "energy": 600.0},
    "fill": {"location": (3.0, -1.0, 4.0), "shape": "DISK", "size": 4.0, "size_y": 4.0, "energy": 180.0},
    "rim": {"location": (2.0, 3.0, -2.0), "shape": "RECTANGLE", "size": 1.0, "size_y": 3.0, "energy": 120.0},
}


def srgb_to_linear(value: float) -> float:
    value = value / 255.0
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_color: str) -> tuple[float, float, float, float]:
    raw = hex_color.lstrip("#")
    rgb = [srgb_to_linear(int(raw[index:index + 2], 16)) for index in (0, 2, 4)]
    return (rgb[0], rgb[1], rgb[2], 1.0)


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="Directory for rendered PNGs and metadata.json")
    parser.add_argument("--samples", type=int, default=32, help="Cycles samples per experiment render")
    parser.add_argument("--hero-samples", type=int, default=48, help="Cycles samples for the production hero renders")
    parser.add_argument("--only", default="", help="Comma-separated experiment names to render (lighting,roughness,coat,subsurface,color,hero)")
    parser.add_argument("--metadata-only", action="store_true", help="Build metadata without rendering")
    parser.add_argument("--save-blend", default="", help="Optional path to save the canonical six-family scene as a .blend file")
    return parser.parse_args(argv)


def reset_scene() -> bpy.types.Scene:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    return scene


def setup_render(scene: bpy.types.Scene, samples: int) -> None:
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 10
    scene.cycles.transmission_bounces = 8
    scene.cycles.glossy_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.image_settings.compression = 20
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "Khronos PBR Neutral"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0


def setup_world(scene: bpy.types.Scene) -> bpy.types.World:
    world = bpy.data.worlds.new("LookdevWorld")
    scene.world = world
    world.use_nodes = True
    background = world.node_tree.nodes.get("Background")
    background.inputs["Color"].default_value = (0.5, 0.5, 0.5, 1.0)
    background.inputs["Strength"].default_value = 0.15
    return world


def setup_lights() -> dict[str, bpy.types.Object]:
    lights: dict[str, bpy.types.Object] = {}
    collection = bpy.context.scene.collection
    for name, spec in LIGHT_DEFS.items():
        data = bpy.data.lights.new(f"Lookdev_{name}", "AREA")
        data.shape = spec["shape"]
        data.size = spec["size"]
        data.size_y = spec["size_y"]
        data.energy = spec["energy"]
        data.color = (1.0, 1.0, 1.0)
        obj = bpy.data.objects.new(f"Lookdev_{name}", data)
        collection.objects.link(obj)
        obj.location = spec["location"]
        direction = Vector((0.0, 0.0, 0.0)) - obj.location
        obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        lights[name] = obj
    return lights


def setup_camera(scene: bpy.types.Scene) -> bpy.types.Object:
    data = bpy.data.cameras.new("LookdevCamera")
    data.type = "ORTHO"
    data.ortho_scale = 12.6
    data.dof.use_dof = False
    obj = bpy.data.objects.new("LookdevCamera", data)
    scene.collection.objects.link(obj)
    obj.location = (0.0, 0.0, 10.0)
    obj.rotation_euler = (0.0, 0.0, 0.0)
    scene.camera = obj
    return obj


def set_principled(mat: bpy.types.Material, spec: dict[str, float | str]) -> None:
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_to_linear_rgba(str(spec["base_hex"]))
    bsdf.inputs["Metallic"].default_value = float(spec["metallic"])
    bsdf.inputs["Roughness"].default_value = float(spec["roughness"])
    bsdf.inputs["IOR"].default_value = float(spec["ior"])
    bsdf.inputs["Specular IOR Level"].default_value = float(spec["specular"])
    bsdf.inputs["Coat Weight"].default_value = float(spec["coat"])
    bsdf.inputs["Coat Roughness"].default_value = float(spec["coat_roughness"])
    bsdf.inputs["Subsurface Weight"].default_value = float(spec["subsurface"])
    bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.45, 0.25)
    bsdf.inputs["Subsurface Scale"].default_value = 0.35
    bsdf.inputs["Transmission Weight"].default_value = float(spec["transmission"])
    mat.diffuse_color = hex_to_linear_rgba(str(spec["base_hex"]))


def make_material(name: str, spec: dict[str, float | str] | None = None) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    set_principled(mat, spec or PRODUCTION_MATERIALS[name])
    return mat


def smooth(obj: bpy.types.Object) -> None:
    for polygon in obj.data.polygons:
        polygon.use_smooth = True


def convert_to_mesh(obj: bpy.types.Object) -> bpy.types.Object:
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    return bpy.context.object


def add_uv_sphere(name: str, location: tuple[float, float, float], scale: tuple[float, float, float], material: bpy.types.Material, *, segments: int = 48, rings: int = 24, radius: float = 1.0) -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=radius, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(material)
    smooth(obj)
    return obj


def build_hard_candy(materials: dict[str, bpy.types.Material]) -> list[bpy.types.Object]:
    candy = add_uv_sphere("HardCandy", (0.0, 0.0, 0.0), (1.08, 1.02, 0.64), materials["hard_candy"], segments=64, rings=32)
    return [candy]


def build_gummy_fish(materials: dict[str, bpy.types.Material]) -> list[bpy.types.Object]:
    meta = bpy.data.metaballs.new("GummyFishMeta")
    meta.resolution = 0.075
    meta.render_resolution = 0.075
    meta.threshold = 0.6
    elements = [
        ((-0.28, 0.00, 0.0), 0.62),
        ((-0.62, 0.10, 0.0), 0.46),
        ((0.20, 0.16, 0.0), 0.48),
        ((0.62, 0.28, 0.0), 0.40),
        ((0.94, 0.40, 0.0), 0.31),
        ((1.16, 0.46, 0.0), 0.20),
        ((-0.10, 0.48, 0.0), 0.30),
        ((0.05, -0.30, 0.0), 0.34),
    ]
    for co, radius in elements:
        element = meta.elements.new()
        element.co = co
        element.radius = radius
        element.stiffness = 2.0
    obj = bpy.data.objects.new("GummyFish", meta)
    bpy.context.scene.collection.objects.link(obj)
    obj = convert_to_mesh(obj)
    obj.name = "GummyFish"
    obj.scale = (0.86, 0.86, 0.56)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(materials["gummy_fish"])
    smooth(obj)
    # Small pressed eyes make the fish silhouette read as a gummy character.
    eye = add_uv_sphere("GummyFishEye", (-0.66, 0.20, 0.44), (0.075, 0.095, 0.075), materials["licorice"], segments=24, rings=12)
    return [obj, eye]


def build_chocolate(materials: dict[str, bpy.types.Material]) -> list[bpy.types.Object]:
    sphere = add_uv_sphere("ChocolateSphere", (0.0, 0.0, 0.0), (0.96, 0.96, 0.96), materials["chocolate"], segments=64, rings=32)
    objs = [sphere]
    sprinkle_names = ["sprinkle_red", "sprinkle_yellow", "sprinkle_green", "sprinkle_blue"]
    count = 22
    for index in range(count):
        z = 0.16 + 0.78 * ((index * 0.61803398875) % 1.0)
        phi = index * 2.399963229728653
        xy = math.sqrt(max(0.0, 1.0 - z * z))
        direction = Vector((xy * math.cos(phi), xy * math.sin(phi), z))
        position = direction * 0.965
        sprinkle = add_uv_sphere(
            f"Sprinkle_{index:02d}",
            (position.x, position.y, position.z),
            (0.055, 0.055, 0.045),
            materials[sprinkle_names[index % len(sprinkle_names)]],
            segments=16,
            rings=8,
        )
        objs.append(sprinkle)
    return objs


def make_tube_spiral(name: str, *, radius_start: float, radius_end: float, turns: float, height: float, bevel_depth: float, material: bpy.types.Material, points: int = 180) -> list[bpy.types.Object]:
    curve = bpy.data.curves.new(f"{name}Curve", "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 8
    curve.bevel_depth = bevel_depth
    curve.bevel_resolution = 6
    curve.use_fill_caps = True
    spline = curve.splines.new("POLY")
    spline.points.add(points - 1)
    for index in range(points):
        t = index / (points - 1)
        angle = t * turns * math.tau
        radius = radius_start * (1.0 - t) + radius_end * t
        z = height * t
        spline.points[index].co = (radius * math.cos(angle), radius * math.sin(angle), z, 1.0)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(obj)
    obj = convert_to_mesh(obj)
    obj.name = name
    obj.data.materials.append(material)
    smooth(obj)
    return [obj]


def build_frosting(materials: dict[str, bpy.types.Material]) -> list[bpy.types.Object]:
    swirl = make_tube_spiral(
        "FrostingSwirl",
        radius_start=0.84, radius_end=0.11, turns=2.35, height=0.34,
        bevel_depth=0.155, material=materials["frosting"], points=220,
    )
    center = add_uv_sphere("FrostingPeak", (0.0, 0.0, 0.42), (0.20, 0.20, 0.24), materials["frosting"], segments=32, rings=16)
    base = add_uv_sphere("FrostingBase", (0.0, 0.0, 0.0), (0.78, 0.78, 0.16), materials["frosting"], segments=48, rings=20)
    return [*swirl, center, base]


def build_licorice(materials: dict[str, bpy.types.Material]) -> list[bpy.types.Object]:
    coil = make_tube_spiral(
        "LicoriceCoil",
        radius_start=0.86, radius_end=0.24, turns=2.7, height=0.0,
        bevel_depth=0.135, material=materials["licorice"], points=220,
    )
    return coil


def build_jelly(materials: dict[str, bpy.types.Material]) -> list[bpy.types.Object]:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 0.0))
    tile = bpy.context.object
    tile.name = "JellyTile"
    tile.scale = (1.66, 1.66, 0.58)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel = tile.modifiers.new("SoftJellyBevel", "BEVEL")
    bevel.width = 0.22
    bevel.segments = 9
    bevel.limit_method = "ANGLE"
    bevel.harden_normals = True
    tile.data.materials.append(materials["jelly"])
    smooth(tile)
    return [tile]


def build_scene(materials: dict[str, bpy.types.Material]) -> dict[str, list[bpy.types.Object]]:
    slots: dict[str, list[bpy.types.Object]] = {
        "hard_candy": build_hard_candy(materials),
        "gummy_fish": build_gummy_fish(materials),
        "chocolate": build_chocolate(materials),
        "frosting": build_frosting(materials),
        "licorice": build_licorice(materials),
        "jelly": build_jelly(materials),
    }
    for key, objects in slots.items():
        offset = SLOTS[key]
        for obj in objects:
            obj.location.x += offset
    return slots


def apply_lighting(lights: dict[str, bpy.types.Object], world: bpy.types.World, enabled: list[str], world_strength: float) -> None:
    for name, obj in lights.items():
        obj.hide_render = name not in enabled
        obj.hide_viewport = name not in enabled
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = world_strength


def configure_camera(scene: bpy.types.Scene, camera: bpy.types.Object, slot: str | None) -> tuple[int, int, str]:
    if slot is None:
        scene.render.resolution_x = 840
        scene.render.resolution_y = 360
        camera.data.ortho_scale = 12.6
        camera.location = (0.0, 0.0, 10.0)
        return 840, 360, "lineup"
    scene.render.resolution_x = 420
    scene.render.resolution_y = 420
    camera.data.ortho_scale = 2.45
    camera.location = (SLOTS[slot], 0.0, 10.0)
    return 420, 420, f"closeup:{slot}"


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

    materials: dict[str, bpy.types.Material] = {}
    for name, spec in PRODUCTION_MATERIALS.items():
        materials[name] = make_material(name, spec)
    slots = build_scene(materials)

    def reset_materials() -> None:
        for name, mat in materials.items():
            set_principled(mat, PRODUCTION_MATERIALS[name])

    def show_only(slot: str | None) -> None:
        if slot is None:
            for objects in slots.values():
                for obj in objects:
                    obj.hide_render = False
            return
        for key, objects in slots.items():
            hidden = key != slot
            for obj in objects:
                obj.hide_render = hidden

    if args.save_blend:
        blend_path = Path(args.save_blend)
        if not blend_path.is_absolute():
            blend_path = ROOT / blend_path
        blend_path.parent.mkdir(parents=True, exist_ok=True)
        reset_materials()
        show_only(None)
        apply_lighting(lights, world, ["key", "fill", "rim"], 0.15)
        configure_camera(scene, camera, None)
        scene.view_settings.view_transform = "Khronos PBR Neutral"
        scene.cycles.samples = args.hero_samples
        scene.render.filepath = "//renders/hero-lineup.png"
        bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
        print(f"[lookdev] saved scene -> {blend_path}", flush=True)

    shots: list[dict[str, object]] = []

    def render_shot(
        name: str,
        experiment: str,
        label: str,
        slot: str | None,
        *,
        lighting: list[str],
        world_strength: float,
        view_transform: str,
        material_overrides: dict[str, float | str] | None = None,
        material_target: str = "hard_candy",
        samples: int | None = None,
        notes: str = "",
        settings_lines: list[str] | None = None,
    ) -> None:
        if only and experiment not in only:
            return
        scene.view_settings.view_transform = view_transform
        scene.cycles.samples = samples or args.samples
        apply_lighting(lights, world, lighting, world_strength)
        show_only(slot)
        reset_materials()
        if material_overrides:
            spec = {**PRODUCTION_MATERIALS[material_target], **material_overrides}
            set_principled(materials[material_target], spec)
        width, height, camera_kind = configure_camera(scene, camera, slot)
        image_path = out_dir / f"{name}.png"
        scene.render.filepath = str(image_path)
        record = {
            "name": name,
            "experiment": experiment,
            "label": label,
            "image": image_path.name,
            "camera": camera_kind,
            "resolution": [width, height],
            "samples": scene.cycles.samples,
            "view_transform": view_transform,
            "lighting": lighting,
            "world_strength": world_strength,
            "material_target": material_target,
            "material_overrides": material_overrides or {},
            "notes": notes,
            "settings_lines": settings_lines or [],
        }
        shots.append(record)
        print(f"[lookdev] {name}: {label} -> {image_path}", flush=True)
        if not args.metadata_only:
            bpy.ops.render.render(write_still=True)

    # Experiment A: lighting contributions on the six-family lineup.
    if not only or "lighting" in only:
        render_shot(
            "lighting-01-key-only", "lighting", "Key only", None,
            lighting=["key"], world_strength=0.15, view_transform="Khronos PBR Neutral",
            notes="Only the upper-left rectangular key area light plus 0.15 world illumination.",
            settings_lines=["Key: (-3, 4, 5) 3x2 m 600 W", "Fill/rim: off", "World: gray 0.15"],
        )
        render_shot(
            "lighting-02-key-fill", "lighting", "Key + fill", None,
            lighting=["key", "fill"], world_strength=0.15, view_transform="Khronos PBR Neutral",
            notes="Adds the lower-right disk fill area light to the key.",
            settings_lines=["Key: (-3, 4, 5) 3x2 m 600 W", "Fill: (3, -1, 4) disk 4 m 180 W", "Rim: off | World: 0.15"],
        )
        render_shot(
            "lighting-03-key-fill-rim", "lighting", "Key + fill + rim", None,
            lighting=["key", "fill", "rim"], world_strength=0.15, view_transform="Khronos PBR Neutral",
            notes="Full three-light studio rig plus 0.15 neutral-gray world.",
            settings_lines=["Key 600 W + fill 180 W + rim 120 W", "Rim: (2, 3, -2) 1x3 m", "World: gray 0.15"],
        )
        render_shot(
            "lighting-04-env-key", "lighting", "Environment + key", None,
            lighting=["key"], world_strength=0.5, view_transform="Khronos PBR Neutral",
            notes="Key light with a stronger neutral-gray environment instead of fill/rim lights.",
            settings_lines=["Key: (-3, 4, 5) 3x2 m 600 W", "Fill/rim: off", "World: gray 0.50"],
        )

    # Experiment B: hard-candy roughness ablation.
    if not only or "roughness" in only:
        for index, roughness in enumerate([0.08, 0.18, 0.28, 0.38], start=1):
            render_shot(
                f"roughness-{index:02d}-{roughness:.2f}", "roughness", f"Hard candy roughness {roughness:.2f}", "hard_candy",
                lighting=["key", "fill", "rim"], world_strength=0.15, view_transform="Khronos PBR Neutral",
                material_overrides={"roughness": roughness},
                notes="Roughness ablation with coat 0.35, coat roughness 0.13, SSS 0.05, transmission 0.03 held constant.",
                settings_lines=[f"Roughness: {roughness:.2f}", "Coat 0.35 / coat rough 0.13", "IOR 1.48 | SSS 0.05 | Transmission 0.03", "Full studio rig | PBR Neutral"],
            )

    # Experiment C: hard-candy coat weight ablation.
    if not only or "coat" in only:
        for index, coat in enumerate([0.0, 0.25, 0.5, 1.0], start=1):
            render_shot(
                f"coat-{index:02d}-{coat:.2f}", "coat", f"Hard candy coat weight {coat:.2f}", "hard_candy",
                lighting=["key", "fill", "rim"], world_strength=0.15, view_transform="Khronos PBR Neutral",
                material_overrides={"coat": coat},
                notes="Coat weight ablation with roughness 0.21, coat roughness 0.13, SSS 0.05 and transmission 0.03 held constant.",
                settings_lines=[f"Coat weight: {coat:.2f}", "Roughness 0.21 / coat rough 0.13", "IOR 1.48 | SSS 0.05 | Transmission 0.03", "Full studio rig | PBR Neutral"],
            )

    # Experiment D: gummy-fish subsurface weight ablation.
    if not only or "subsurface" in only:
        for index, subsurface in enumerate([0.0, 0.05, 0.15, 0.30], start=1):
            render_shot(
                f"subsurface-{index:02d}-{subsurface:.2f}", "subsurface", f"Gummy fish subsurface weight {subsurface:.2f}", "gummy_fish",
                lighting=["key", "fill", "rim"], world_strength=0.15, view_transform="Khronos PBR Neutral",
                material_overrides={"subsurface": subsurface}, material_target="gummy_fish",
                notes="Subsurface weight ablation with roughness 0.27, coat 0.22 and transmission 0.18 held constant.",
                settings_lines=[f"Subsurface weight: {subsurface:.2f}", "Roughness 0.27 / coat 0.22", "IOR 1.45 | Transmission 0.18", "Full studio rig | PBR Neutral"],
            )

    # Experiment E: color management view transform.
    if not only or "color" in only:
        for index, transform in enumerate(["Standard", "AgX", "Khronos PBR Neutral"], start=1):
            render_shot(
                f"color-{index:02d}-{transform.lower().replace(' ', '-')}", "color", f"View transform: {transform}", None,
                lighting=["key", "fill", "rim"], world_strength=0.15, view_transform=transform,
                notes="Same production materials and full studio rig; only the view transform changes.",
                settings_lines=[f"View transform: {transform}", "Exposure 0.0 EV | Gamma 1.0", "Production materials | Full studio rig"],
            )

    # Production hero lineup and per-family closeups.
    if not only or "hero" in only:
        render_shot(
            "hero-lineup", "hero", "Production preset lineup", None,
            lighting=["key", "fill", "rim"], world_strength=0.15, view_transform="Khronos PBR Neutral",
            samples=args.hero_samples,
            notes="Canonical studio scene with production starting materials and full three-light rig.",
            settings_lines=["Cycles | 48 samples | Khronos PBR Neutral", "Camera: orthographic 12.6 units", "Key 600 W + fill 180 W + rim 120 W", "World gray 0.15 | transparent film"],
        )
        for index, slot in enumerate(SLOTS, start=1):
            render_shot(
                f"production-{index:02d}-{slot}", "hero_closeups", f"{SLOT_LABELS[slot]} — Cycles production start", slot,
                lighting=["key", "fill", "rim"], world_strength=0.15, view_transform="Khronos PBR Neutral",
                samples=args.hero_samples,
                notes="Production starting material from the lookdev preset in the shared studio rig.",
                settings_lines=["Cycles | 48 samples | Khronos PBR Neutral", "Orthographic 2.45 units | transparent film", "Full studio rig | world gray 0.15"],
            )

    metadata = {
        "project": "Candy Match Puzzle",
        "purpose": "Cycles look-development experiments (proposed experimental starting points, not verified King production settings)",
        "blenderVersion": bpy.app.version_string,
        "engine": "CYCLES",
        "device": "CPU",
        "defaultSamples": args.samples,
        "heroSamples": args.hero_samples,
        "filmTransparent": True,
        "colorDepth": 8,
        "lights": LIGHT_DEFS,
        "materials": PRODUCTION_MATERIALS,
        "materialNotes": {
            "jelly": "Starting value uses a hybrid SSS 0.30 + transmission 0.45 approximation instead of the study's 0.70-1.0 transmission: pure transmission rendered as a dark, nearly opaque tile against a transparent film/environment. Revisit with composited alpha passes or a dedicated runtime shader before production adoption."
        },
        "slots": SLOTS,
        "slotLabels": SLOT_LABELS,
        "shots": shots,
    }
    metadata_path = out_dir / "metadata.json"
    metadata_path.write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    print(f"[lookdev] wrote {metadata_path} ({len(shots)} shots)", flush=True)


if __name__ == "__main__":
    main()
