"""Original 3D turtle candy model (lime gummy shell over white marshmallow body).

The turtle is built procedurally for lookdev and future asset production:

- White soft body: six fused lobes (head, tail, four legs) around a central body.
- Lime translucent shell: oval gummy dome with a 7-scute raised honeycomb relief
  (one central plate plus six ring plates conforming to the dome).
- Studio renders: hero three-quarter, top, three-quarter, side and shell detail.
- Board blocker sprites: top-down 256/128 transparent intact and cracked states.

Run from the repository root:

    blender -b --python tools/blender/turtle_candy.py -- \
        --out docs/artwork/lookdev/turtle-candy --samples 64

Writes renders, metadata.json, turtle-candy.blend and turtle-candy.glb.
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lookdev_experiments import ROOT, reset_scene, setup_render, smooth  # noqa: E402

DEFAULT_OUT = ROOT / "docs/artwork/lookdev/turtle-candy"

# Model dimensions (Blender units; Z up, turtle head faces +Y).
BODY_WIDTH = 2.56
BODY_LENGTH = 2.82
BODY_HEIGHT = 0.72

SHELL_RX = 0.85
SHELL_RY = 1.00
SHELL_ZC = 0.64
SHELL_RZ = 0.37
SHELL_ELEV_EXP = 0.88

SCUTE_HEX_RADIUS = 0.24
SCUTE_RING_SCALE_X = 1.12
SCUTE_RING_SCALE_Y = 1.30
SCUTE_GAP = 0.955
SCUTE_RELIEF = 0.030
SCUTE_CORNER_CUT = 0.16

WHITE_COLOR = "#f1ede3"
SHELL_COLOR = "#c4cb4d"
GROUND_COLOR = "#3d4039"


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="Output directory")
    parser.add_argument("--samples", type=int, default=64)
    parser.add_argument("--only", default="", help="Comma-separated views: hero,top,three-quarter,side,detail")
    parser.add_argument("--no-assets", action="store_true", help="Skip saving turtle-candy.blend and turtle-candy.glb (preview runs)")
    parser.add_argument("--board-sprites", action="store_true", help="Render the 256/128 transparent turtle blocker sprites and exit")
    parser.add_argument("--sprites-out", default=str(ROOT / "public/assets/images"), help="Master image directory for --board-sprites")
    return parser.parse_args(argv)


def srgb_to_linear(value: float) -> float:
    value = value / 255.0
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def hex_linear(hex_color: str) -> tuple[float, float, float, float]:
    raw = hex_color.lstrip("#")
    rgb = [srgb_to_linear(int(raw[i:i + 2], 16)) for i in (0, 2, 4)]
    return (rgb[0], rgb[1], rgb[2], 1.0)


def link_object(obj: bpy.types.Object) -> bpy.types.Object:
    bpy.context.scene.collection.objects.link(obj)
    return obj


def make_candy_material(name: str, hex_color: str, *, roughness: float, coat: float, coat_roughness: float, subsurface: float, transmission: float, ior: float, bump: float = 0.0) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    color = hex_linear(hex_color)
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["IOR"].default_value = ior
    bsdf.inputs["Specular IOR Level"].default_value = 0.5
    bsdf.inputs["Coat Weight"].default_value = coat
    bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    bsdf.inputs["Subsurface Weight"].default_value = subsurface
    bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.72, 0.35)
    bsdf.inputs["Subsurface Scale"].default_value = 0.32
    bsdf.inputs["Transmission Weight"].default_value = transmission
    if bump > 0.0:
        noise = mat.node_tree.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 26.0
        noise.inputs["Detail"].default_value = 3.0
        noise.inputs["Roughness"].default_value = 0.55
        bump_node = mat.node_tree.nodes.new("ShaderNodeBump")
        bump_node.inputs["Strength"].default_value = bump
        bump_node.inputs["Distance"].default_value = 0.025
        mat.node_tree.links.new(noise.outputs["Fac"], bump_node.inputs["Height"])
        mat.node_tree.links.new(bump_node.outputs["Normal"], bsdf.inputs["Normal"])
    mat.diffuse_color = color
    return mat


def build_white_body(material: bpy.types.Material) -> bpy.types.Object:
    meta = bpy.data.metaballs.new("TurtleBodyMeta")
    meta.resolution = 0.035
    meta.render_resolution = 0.035
    meta.threshold = 0.62
    elements = [
        ((0.0, 0.0), 0.66, 2.0),
        ((0.0, 0.64), 0.56, 2.0),
        ((0.0, 0.80), 0.47, 2.0),
        ((0.0, -0.64), 0.53, 2.0),
        ((0.0, -0.80), 0.45, 2.0),
        ((-0.62, 0.38), 0.56, 2.0),
        ((0.62, 0.38), 0.56, 2.0),
        ((-0.78, 0.48), 0.45, 2.0),
        ((0.78, 0.48), 0.45, 2.0),
        ((-0.60, -0.36), 0.55, 2.0),
        ((0.60, -0.36), 0.55, 2.0),
        ((-0.76, -0.46), 0.44, 2.0),
        ((0.76, -0.46), 0.44, 2.0),
    ]
    for (x, y), radius, stiffness in elements:
        element = meta.elements.new()
        element.co = (x, y, 0.0)
        element.radius = radius
        element.stiffness = stiffness
    obj = link_object(bpy.data.objects.new("TurtleBody", meta))
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.object
    obj.name = "TurtleBody"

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
    scale_x = BODY_WIDTH / extent_x
    scale_y = BODY_LENGTH / extent_y
    scale_z = BODY_HEIGHT / extent_z
    for vertex in mesh.vertices:
        vertex.co.x = (vertex.co.x - cx) * scale_x
        vertex.co.y = (vertex.co.y - cy) * scale_y
        vertex.co.z = (vertex.co.z - cz) * scale_z
    min_z = min(v.co.z for v in mesh.vertices)
    for vertex in mesh.vertices:
        vertex.co.z -= min_z
    mesh.update()
    obj.data.materials.append(material)
    smooth(obj)
    return obj


def build_shell_cracks(material: bpy.types.Material) -> bpy.types.Object:
    paths = [
        [(-0.52, 0.54), (-0.30, 0.30), (-0.08, 0.12), (0.06, -0.08), (0.34, -0.34), (0.52, -0.62)],
        [(0.06, -0.08), (-0.20, -0.32), (-0.44, -0.58)],
        [(0.06, -0.08), (0.30, 0.24), (0.52, 0.50)],
        [(-0.30, 0.30), (-0.54, 0.22)],
        [(0.30, 0.24), (0.16, 0.48)],
    ]
    width = 0.065
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for path in paths:
        start = len(verts)
        for index, (x, y) in enumerate(path):
            previous = path[max(0, index - 1)]
            following = path[min(len(path) - 1, index + 1)]
            dx = following[0] - previous[0]
            dy = following[1] - previous[1]
            length = math.hypot(dx, dy) or 1.0
            nx = -dy / length
            ny = dx / length
            taper = 0.55 if index in (0, len(path) - 1) else 1.0
            half = width * taper / 2.0
            z = shell_top_z(x, y) + 0.038
            verts.append((x + nx * half, y + ny * half, z))
            verts.append((x - nx * half, y - ny * half, z))
        for index in range(len(path) - 1):
            a = start + index * 2
            faces.append((a, a + 1, a + 3, a + 2))
    mesh = bpy.data.meshes.new("ShellCracksMesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = link_object(bpy.data.objects.new("ShellCracks", mesh))
    obj.data.materials.append(material)
    return obj


def shell_top_z(x: float, y: float) -> float:
    q = (x / SHELL_RX) ** 2 + (y / SHELL_RY) ** 2
    return SHELL_ZC + SHELL_RZ * max(0.0, 1.0 - q) ** (SHELL_ELEV_EXP / 2.0)


def build_shell_dome(material: bpy.types.Material) -> bpy.types.Object:
    segments = 96
    rings = 48
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for ring in range(1, rings):
        v = -math.pi / 2.0 + math.pi * ring / rings
        cos_v = math.cos(v)
        sin_v = math.sin(v)
        z = SHELL_ZC + SHELL_RZ * (1.0 if sin_v >= 0 else -1.0) * abs(sin_v) ** SHELL_ELEV_EXP
        for segment in range(segments):
            u = math.tau * segment / segments
            verts.append((SHELL_RX * cos_v * math.cos(u), SHELL_RY * cos_v * math.sin(u), z))
    bottom = len(verts)
    verts.append((0.0, 0.0, SHELL_ZC - SHELL_RZ))
    top = len(verts)
    verts.append((0.0, 0.0, SHELL_ZC + SHELL_RZ))
    ring_count = rings - 1
    for segment in range(segments):
        nxt = (segment + 1) % segments
        faces.append((bottom, nxt, segment))
        last = (ring_count - 1) * segments
        faces.append((top, last + segment, last + nxt))
    for ring in range(ring_count - 1):
        for segment in range(segments):
            nxt = (segment + 1) % segments
            a = ring * segments + segment
            b = ring * segments + nxt
            c = (ring + 1) * segments + nxt
            d = (ring + 1) * segments + segment
            faces.append((a, b, c, d))
    mesh = bpy.data.meshes.new("ShellDomeMesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = link_object(bpy.data.objects.new("ShellDome", mesh))
    obj.data.materials.append(material)
    smooth(obj)
    return obj


def rounded_hex_boundary(radius: float, corner_cut: float, samples: int = 6) -> list[tuple[float, float]]:
    vertices = [
        (radius * math.cos(math.radians(30.0 + 60.0 * index)), radius * math.sin(math.radians(30.0 + 60.0 * index)))
        for index in range(6)
    ]
    points: list[tuple[float, float]] = []
    for index, vertex in enumerate(vertices):
        previous = vertices[index - 1]
        following = vertices[(index + 1) % 6]
        start = (vertex[0] + (previous[0] - vertex[0]) * corner_cut, vertex[1] + (previous[1] - vertex[1]) * corner_cut)
        end = (vertex[0] + (following[0] - vertex[0]) * corner_cut, vertex[1] + (following[1] - vertex[1]) * corner_cut)
        for sample in range(samples):
            t = sample / samples
            inv = 1.0 - t
            points.append((
                inv * inv * start[0] + 2.0 * inv * t * vertex[0] + t * t * end[0],
                inv * inv * start[1] + 2.0 * inv * t * vertex[1] + t * t * end[1],
            ))
    return points


def build_shell_scutes(material: bpy.types.Material) -> bpy.types.Object:
    boundary = rounded_hex_boundary(SCUTE_HEX_RADIUS * SCUTE_GAP, SCUTE_CORNER_CUT)
    spacing = math.sqrt(3.0) * SCUTE_HEX_RADIUS
    centers: list[tuple[float, float]] = [(0.0, 0.0)]
    for index in range(6):
        angle = math.radians(60.0 * index)
        centers.append((spacing * math.cos(angle) * SCUTE_RING_SCALE_X, spacing * math.sin(angle) * SCUTE_RING_SCALE_Y))
    ring_fractions = [0.0, 0.24, 0.46, 0.66, 0.83, 0.95, 1.0]
    ring_count = len(ring_fractions) - 1
    boundary_count = len(boundary)
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for cx, cy in centers:
        start = len(verts)
        center_z = shell_top_z(cx, cy) + SCUTE_RELIEF
        verts.append((cx, cy, center_z))
        for t in ring_fractions[1:]:
            lift = SCUTE_RELIEF * (1.0 - t ** 3) ** 1.1
            for lx, ly in boundary:
                x = cx + lx * SCUTE_RING_SCALE_X * t
                y = cy + ly * SCUTE_RING_SCALE_Y * t
                verts.append((x, y, shell_top_z(x, y) + lift))
        skirt_start = len(verts)
        for lx, ly in boundary:
            x = cx + lx * SCUTE_RING_SCALE_X * 1.06
            y = cy + ly * SCUTE_RING_SCALE_Y * 1.06
            verts.append((x, y, shell_top_z(x, y) - 0.065))
        first_ring = start + 1
        for index in range(boundary_count):
            nxt = (index + 1) % boundary_count
            faces.append((start, first_ring + index, first_ring + nxt))
        for ring in range(ring_count - 1):
            inner = first_ring + ring * boundary_count
            outer = inner + boundary_count
            for index in range(boundary_count):
                nxt = (index + 1) % boundary_count
                faces.append((inner + index, outer + index, outer + nxt, inner + nxt))
        last_ring = first_ring + (ring_count - 1) * boundary_count
        for index in range(boundary_count):
            nxt = (index + 1) % boundary_count
            faces.append((last_ring + index, skirt_start + index, skirt_start + nxt, last_ring + nxt))
    mesh = bpy.data.meshes.new("ShellScutesMesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = link_object(bpy.data.objects.new("ShellScutes", mesh))
    obj.data.materials.append(material)
    smooth(obj)
    return obj


def build_ground(material: bpy.types.Material) -> bpy.types.Object:
    mesh = bpy.data.meshes.new("GroundMesh")
    size = 8.0
    mesh.from_pydata([(-size, -size, 0.0), (size, -size, 0.0), (size, size, 0.0), (-size, size, 0.0)], [], [(0, 1, 2, 3)])
    mesh.update()
    obj = link_object(bpy.data.objects.new("StudioGround", mesh))
    obj.data.materials.append(material)
    return obj


def make_ground_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("TurtleGround")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_linear(GROUND_COLOR)
    bsdf.inputs["Roughness"].default_value = 0.86
    bsdf.inputs["Specular IOR Level"].default_value = 0.25
    noise = mat.node_tree.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 85.0
    noise.inputs["Detail"].default_value = 4.0
    noise.inputs["Roughness"].default_value = 0.65
    bump = mat.node_tree.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.28
    bump.inputs["Distance"].default_value = 0.025
    mat.node_tree.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    mat.node_tree.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    mat.diffuse_color = hex_linear(GROUND_COLOR)
    return mat


def add_area_light(name: str, location: tuple[float, float, float], target: tuple[float, float, float], *, energy: float, size: float, size_y: float | None = None, color: tuple[float, float, float] = (1.0, 1.0, 1.0)) -> bpy.types.Object:
    data = bpy.data.lights.new(name, "AREA")
    data.shape = "RECTANGLE" if size_y is not None else "DISK"
    data.size = size
    if size_y is not None:
        data.size_y = size_y
    data.energy = energy
    data.color = color
    obj = link_object(bpy.data.objects.new(name, data))
    obj.location = location
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return obj


def setup_studio(scene: bpy.types.Scene) -> dict[str, bpy.types.Object]:
    world = bpy.data.worlds.new("TurtleWorld")
    scene.world = world
    world.use_nodes = True
    background = world.node_tree.nodes.get("Background")
    background.inputs["Color"].default_value = (0.35, 0.38, 0.36, 1.0)
    background.inputs["Strength"].default_value = 0.35
    lights = {
        "key": add_area_light("TurtleKey", (-3.6, -3.2, 5.8), (0.0, 0.0, 0.55), energy=620.0, size=4.0, size_y=3.0, color=(1.0, 0.97, 0.92)),
        "fill": add_area_light("TurtleFill", (4.2, -2.4, 3.6), (0.0, 0.0, 0.5), energy=150.0, size=4.5, color=(0.92, 0.96, 1.0)),
        "rim": add_area_light("TurtleRim", (1.2, 4.2, 3.8), (0.0, 0.0, 0.6), energy=260.0, size=2.5, size_y=3.5, color=(1.0, 0.98, 0.9)),
    }
    camera_data = bpy.data.cameras.new("TurtleCamera")
    camera_data.type = "ORTHO"
    camera = link_object(bpy.data.objects.new("TurtleCamera", camera_data))
    scene.camera = camera
    return {"lights": lights, "camera": camera}


def render_board_sprites(scene: bpy.types.Scene, camera: bpy.types.Object, ground: bpy.types.Object, cracks: bpy.types.Object, out_dir: Path, samples: int) -> None:
    ground.hide_render = True
    aim_camera(camera, (0.0, 0.0, 8.0), (0.0, 0.0, 0.0), 3.25)
    standard_dir = out_dir / "standard"
    standard_dir.mkdir(parents=True, exist_ok=True)
    shots = [
        (2, "blocker-turtle-2.png", False),
        (1, "blocker-turtle-1.png", True),
    ]
    for size, directory in ((256, out_dir), (128, standard_dir)):
        scene.render.resolution_x = size
        scene.render.resolution_y = size
        for layers, filename, cracked in shots:
            cracks.hide_render = not cracked
            scene.render.filepath = str(directory / filename)
            print(f"[turtle] board sprite {size}px, {layers} layer(s), cracked={cracked}: {filename}", flush=True)
            bpy.ops.render.render(write_still=True)
    cracks.hide_render = True
    print(f"[turtle] wrote board sprites to {out_dir} and {standard_dir} ({samples} samples)", flush=True)


def aim_camera(camera: bpy.types.Object, location: tuple[float, float, float], target: tuple[float, float, float], ortho_scale: float) -> None:
    camera.location = location
    direction = Vector(target) - camera.location
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    camera.data.ortho_scale = ortho_scale


def main() -> None:
    args = parse_args()
    out_dir = Path(args.out)
    if not out_dir.is_absolute():
        out_dir = ROOT / out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    only = {part.strip() for part in args.only.split(",") if part.strip()}

    scene = reset_scene()
    setup_render(scene, args.samples)
    studio = setup_studio(scene)
    camera = studio["camera"]

    white_mat = make_candy_material(
        "TurtleWhiteMarshmallow", WHITE_COLOR,
        roughness=0.48, coat=0.07, coat_roughness=0.24, subsurface=0.16, transmission=0.0, ior=1.42, bump=0.07,
    )
    shell_mat = make_candy_material(
        "TurtleLimeGummy", SHELL_COLOR,
        roughness=0.20, coat=0.30, coat_roughness=0.15, subsurface=0.26, transmission=0.28, ior=1.40,
    )
    ground = build_ground(make_ground_material())

    root = link_object(bpy.data.objects.new("TurtleCandy", None))
    body = build_white_body(white_mat)
    dome = build_shell_dome(shell_mat)
    scutes = build_shell_scutes(shell_mat)
    cracks = build_shell_cracks(make_candy_material(
        "TurtleShellCrack", "#4e5320",
        roughness=0.62, coat=0.0, coat_roughness=0.3, subsurface=0.0, transmission=0.0, ior=1.4,
    ))
    cracks.hide_render = True
    for part in (body, dome, scutes, cracks):
        part.parent = root

    if args.board_sprites:
        render_board_sprites(scene, camera, ground, cracks, Path(args.sprites_out), args.samples)
        return

    views: dict[str, dict[str, object]] = {
        "hero": {
            "label": "Hero — three-quarter view on studio fabric",
            "file": "turtle-candy-hero.png",
            "resolution": [1024, 768],
            "camera": {"location": [0.0, -5.4, 4.6], "target": [0.0, 0.02, 0.40], "ortho_scale": 3.5},
            "ground": True,
        },
        "top": {
            "label": "Top — shell pattern and six-lobe silhouette",
            "file": "turtle-candy-top.png",
            "resolution": [800, 800],
            "camera": {"location": [0.0, 0.0, 8.0], "target": [0.0, 0.0, 0.0], "ortho_scale": 3.25},
            "ground": False,
        },
        "three-quarter": {
            "label": "Three-quarter — transparent volume study",
            "file": "turtle-candy-three-quarter.png",
            "resolution": [900, 700],
            "camera": {"location": [-4.0, -4.7, 3.9], "target": [0.0, 0.0, 0.38], "ortho_scale": 3.45},
            "ground": False,
        },
        "side": {
            "label": "Side — dome height and body thickness",
            "file": "turtle-candy-side.png",
            "resolution": [900, 600],
            "camera": {"location": [3.7, -5.6, 2.0], "target": [0.0, 0.0, 0.38], "ortho_scale": 3.35},
            "ground": False,
        },
        "detail": {
            "label": "Shell detail — raised tortoise scutes",
            "file": "turtle-candy-shell-detail.png",
            "resolution": [900, 700],
            "camera": {"location": [0.0, -2.6, 5.0], "target": [0.0, 0.0, 0.72], "ortho_scale": 2.05},
            "ground": False,
        },
    }

    shots: list[dict[str, object]] = []
    for name, view in views.items():
        if only and name not in only:
            continue
        resolution = view["resolution"]
        scene.render.resolution_x = resolution[0]
        scene.render.resolution_y = resolution[1]
        cam = view["camera"]
        aim_camera(camera, tuple(cam["location"]), tuple(cam["target"]), float(cam["ortho_scale"]))
        ground.hide_render = not view["ground"]
        scene.render.filepath = str(out_dir / view["file"])
        print(f"[turtle] {view['file']}: {view['label']}", flush=True)
        bpy.ops.render.render(write_still=True)
        shots.append({
            "name": name,
            "label": view["label"],
            "image": view["file"],
            "resolution": resolution,
            "camera": cam,
            "ground": view["ground"],
            "samples": args.samples,
        })

    # Leave the scene in the hero presentation for the saved .blend.
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 768
    aim_camera(camera, (0.0, -5.4, 4.6), (0.0, 0.02, 0.40), 3.5)
    ground.hide_render = False
    scene.render.filepath = str(out_dir / "turtle-candy-hero.png")

    if not args.no_assets:
        blend_path = out_dir / "turtle-candy.blend"
        bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
        print(f"[turtle] saved {blend_path}", flush=True)
        glb_path = out_dir / "turtle-candy.glb"
        bpy.ops.object.select_all(action="DESELECT")
        for part in (root, body, dome, scutes):
            part.select_set(True)
        bpy.context.view_layer.objects.active = root
        bpy.ops.export_scene.gltf(filepath=str(glb_path), export_format="GLB", use_selection=True)
        print(f"[turtle] exported {glb_path}", flush=True)

    metadata = {
        "project": "Candy Match Puzzle",
        "model": "turtle-candy",
        "description": "Original turtle-shaped candy: six-lobe white marshmallow body under a translucent lime gummy dome shell with seven raised tortoise scutes.",
        "blenderVersion": bpy.app.version_string,
        "engine": "CYCLES",
        "device": "CPU",
        "viewTransform": "Khronos PBR Neutral",
        "colors": {"whiteBody": WHITE_COLOR, "limeShell": SHELL_COLOR, "ground": GROUND_COLOR},
        "materials": {
            "whiteBody": {"roughness": 0.48, "coat": 0.07, "coatRoughness": 0.24, "subsurface": 0.16, "transmission": 0.0, "ior": 1.42},
            "limeShell": {"roughness": 0.20, "coat": 0.30, "coatRoughness": 0.15, "subsurface": 0.26, "transmission": 0.28, "ior": 1.40},
        },
        "geometry": {
            "body": {"width": BODY_WIDTH, "length": BODY_LENGTH, "height": BODY_HEIGHT, "lobes": 6},
            "shell": {"rx": SHELL_RX, "ry": SHELL_RY, "zc": SHELL_ZC, "rz": SHELL_RZ, "elevationExponent": SHELL_ELEV_EXP},
            "scutes": {"count": 7, "hexRadius": SCUTE_HEX_RADIUS, "relief": SCUTE_RELIEF, "ringScaleX": SCUTE_RING_SCALE_X, "ringScaleY": SCUTE_RING_SCALE_Y},
        },
        "shots": shots,
    }
    import json
    (out_dir / "metadata.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    print(f"[turtle] wrote {out_dir / 'metadata.json'} ({len(shots)} shots)", flush=True)


if __name__ == "__main__":
    main()
