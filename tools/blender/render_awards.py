"""Run blender -b --python tools/blender/render_awards.py from the repo root."""
import math
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import victory_stars as stars

A = stars.A
OUT = stars.REPO_ROOT / 'src/assets/awards'
OUT.mkdir(exist_ok=True)
ANGLES = (-30, 19.5, -13.5)


def field(x, z):
    # Blend the central dome with five elongated lobes in squared height space.
    heights = [0.42 ** 2 * (1 - (x*x + z*z) / 0.61 ** 2)]
    for i, length in enumerate((1, .975, 1.025, .955, 1.02)):
        angle = math.tau * i / 5
        u = x * math.sin(angle) + z * math.cos(angle)
        v = x * math.cos(angle) - z * math.sin(angle)
        heights.append(.29 ** 2 * (1 - ((u / length - .645) / .365)**2 - (v / .282)**2))
    # A broad, nearly level face flows into a soft rolled edge.
    depth = .031 * math.log(sum(math.exp(h / .031) for h in heights))
    return .051 * math.tanh(depth / .048) + .055 * depth


def body(material):
    # Join both hemispheres at a shared rim with dense sampling near tangency.
    steps, rings = 240, 56
    vertices = []
    faces = []
    for i in range(steps):
        x, z = math.cos(math.tau*i/steps), math.sin(math.tau*i/steps)
        lo, hi = 0, 1.2
        for _ in range(28):
            r = (lo + hi) / 2
            if field(x*r, z*r) > 0:
                lo = r
            else:
                hi = r
        for j in range(1, 2*rings):
            r = lo * math.sin(math.pi*j/(2*rings))
            y = math.sqrt(max(0, field(x*r, z*r)))
            vertices.append((x*r, 0 if j == rings else (-y if j < rings else y), z*r))
    n = 2*rings - 1
    pole = len(vertices)
    height = math.sqrt(field(0, 0))
    vertices.extend([(0, -height, 0), (0, height, 0)])
    for i in range(steps):
        a, b = i*n, (i+1)%steps*n
        faces.extend([(pole,a,b), (pole+1,b+n-1,a+n-1)])
        for j in range(n-1):
            faces.append((a+j,a+j+1,b+j+1,b+j))
    return stars._raw_mesh('Jelly', vertices, faces, material)


def candy(name, color, glow):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    inputs = mat.node_tree.nodes.get('Principled BSDF').inputs
    inputs['Base Color'].default_value = (*color, 1)
    inputs['Emission Color'].default_value = (*color, 1)
    inputs['Emission Strength'].default_value = glow
    inputs['Roughness'].default_value = .185
    inputs['Specular IOR Level'].default_value = .16
    inputs['Coat Weight'].default_value = .04
    inputs['Subsurface Weight'].default_value = .12
    inputs['Subsurface Scale'].default_value = .16
    return mat


scene = A.setup_scene()
A.configure_lighting(scene)
stars.configure_camera(scene)
scene.camera.data.ortho_scale = 2.12
A.reset_render(scene, resolution=(320,320), samples=24, depth='8', view_transform='Standard')
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.quality = 94
for state, color, glow in [('filled', (1,.325,.013), .92), ('empty', (.39,.29,.49), .30)]:
    A.clear_scene(scene)
    star = body(candy(state, color, glow))
    face = []
    if state == 'filled':
        amber = candy('Amber', (.62, .14, .003), .36)
        def bead(x, z, radius):
            y = -math.sqrt(field(x, z)) + .014
            return stars.artlib.uv_sphere('Face', loc=(x, y, z),
                scale=(radius, .034, radius), mat=amber, segments=40, rings=20)

        face = [bead(x, .054, .081) for x in (-.232, .232)]
        smile = []
        for i in range(41):
            t = math.pi * (.12 + .76 * i/40)
            x, z = .147 * math.cos(t), -.055 - .163 * math.sin(t)
            smile.append(stars.Vector((x, -math.sqrt(field(x, z)) + .014, z)))
        face.append(stars._make_tube('Smile', smile, .036, amber))
        face.extend(bead(point.x, point.z, .036) for point in (smile[0], smile[-1]))
        for obj in face:
            for vertex in obj.data.vertices:
                vertex.co += obj.location
            obj.location = (0, 0, 0)
    for slot, angle in enumerate(ANGLES, 1):
        for obj in [star, *face]:
            obj.rotation_euler.y = math.radians(angle)
        scene.render.filepath = str(OUT / f'{state}-{slot}.webp')
        bpy.ops.render.render(write_still=True)
