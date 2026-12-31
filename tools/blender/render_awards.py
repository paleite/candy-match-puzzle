"""Run blender -b --python tools/blender/render_awards.py from the repo root."""
import math
import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import victory_stars as stars

A = stars.A
OUT = stars.REPO_ROOT / 'src/assets/awards'
OUT.mkdir(exist_ok=True)
ANGLES = (-30, 19.5, -13.5)


def outline():
    # Mirror one cubic half-arm from tip to valley. The endpoint tangents
    # are perpendicular to their radii, giving smooth joins at both ends.
    half = math.pi / 5
    tip = np.array([0., 1.])
    valley = .645 * np.array([math.sin(half), math.cos(half)])
    c1 = np.array([.245, 1.])
    c2 = valley - .14 * np.array([math.cos(half), -math.sin(half)])
    points = []
    for arm in range(5):
        angle = math.tau * arm / 5
        for i in range(-32, 32):
            t = abs(i) / 32
            u = 1 - t
            x, z = u**3*tip + 3*u*u*t*c1 + 3*u*t*t*c2 + t**3*valley
            x = math.copysign(x, i)
            points.append((x*math.cos(angle) + z*math.sin(angle),
                           z*math.cos(angle) - x*math.sin(angle)))
    return np.array(points)


boundary = outline()
radius_at = stars._radius_function(boundary)


def height(x, z):
    # Smooth the distance to the rim so adjoining arms share one surface.
    distances = np.hypot(boundary[:, 0] - x, boundary[:, 1] - z)
    nearest = distances.min()
    weights = np.exp(-(distances - nearest) / .035)
    blended = np.average(distances, weights=weights)
    d = nearest + (blended - nearest) * min(1, nearest / .16)
    return (.225 + .046 * (1 - x*x - z*z)) * math.sqrt(1 - math.exp(-d * 8))


def body(material):
    # Join both hemispheres at a shared rim with dense sampling near tangency.
    steps, rings = 240, 56
    vertices = []
    faces = []
    for i in range(steps):
        x, z = math.cos(math.tau*i/steps), math.sin(math.tau*i/steps)
        lo = radius_at(math.tau*i/steps)
        for j in range(1, 2*rings):
            r = lo * math.sin(math.pi*j/(2*rings))
            y = height(x*r, z*r)
            vertices.append((x*r, 0 if j == rings else (-y if j < rings else y), z*r))
    n = 2*rings - 1
    pole = len(vertices)
    pole_height = height(0, 0)
    vertices.extend([(0, -pole_height, 0), (0, pole_height, 0)])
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
    inputs['Roughness'].default_value = .225
    inputs['Specular IOR Level'].default_value = .125
    inputs['Coat Weight'].default_value = .015
    inputs['Subsurface Weight'].default_value = .12
    inputs['Subsurface Scale'].default_value = .16
    return mat


scene = A.setup_scene()
A.configure_lighting(scene)
stars.configure_camera(scene)
scene.camera.data.ortho_scale = 2.25
A.reset_render(scene, resolution=(320,320), samples=24, depth='8', view_transform='Standard')
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.quality = 94
for state, color, glow in [('filled', (1,.36,.020), .92), ('empty', (.39,.29,.49), .30), ('crying', (.45,.34,.60), .34)]:
    A.clear_scene(scene)
    star = body(candy(state, color, glow))
    face = []
    if state in ('filled', 'crying'):
        face_material = candy('Amber', (.62, .14, .003), .36) if state == 'filled' else candy('Plum', (.20, .09, .30), .22)
        def bead(x, z, radius, mat=face_material, lift=.014, stretch=1.0):
            y = -height(x, z) + lift
            return stars.artlib.uv_sphere('Face', loc=(x, y, z),
                scale=(radius, .034, radius * stretch), mat=mat, segments=40, rings=20)

        eye_offset = .267
        face_lift = .035
        if state == 'filled':
            face = [bead(x, face_lift + .025, .078) for x in (-eye_offset, eye_offset)]
            # Mirror the arc about the midpoint of the eyes.
            smile = []
            for i in range(-24, 25):
                t = math.pi * .36 * i / 24
                x = .16 * math.sin(t)
                z = face_lift - .05 - .155 * math.cos(t)
                smile.append(stars.Vector((x, -height(x, z) + .014, z)))
            face.append(stars._make_tube('Smile', smile, .029, face_material))
            face.extend(bead(point.x, point.z, .029) for point in (smile[0], smile[-1]))
        else:
            face = [bead(x, face_lift + .020, .072) for x in (-eye_offset, eye_offset)]
            tears = candy('Tear', (.18, .60, .98), .62)
            # Inner brows lift for a worried expression.
            for sign in (-1, 1):
                brow = []
                for i in range(-8, 9):
                    t = i / 8
                    x = sign * (.205 + .115 * t)
                    z = face_lift + .150 - .050 * t
                    brow.append(stars.Vector((x, -height(x, z) + .014, z)))
                face.append(stars._make_tube('Brow', brow, .021, face_material))
            frown = []
            for i in range(-24, 25):
                t = math.pi * .36 * i / 24
                x = .16 * math.sin(t)
                z = face_lift - .20 + .13 * math.cos(t)
                frown.append(stars.Vector((x, -height(x, z) + .014, z)))
            face.append(stars._make_tube('Frown', frown, .026, face_material))
            face.extend(bead(point.x, point.z, .026) for point in (frown[0], frown[-1]))
            for sign in (-1, 1):
                face.append(bead(sign * .275, face_lift - .075, .044, mat=tears, lift=.020, stretch=1.45))
                face.append(bead(sign * .290, face_lift - .180, .032, mat=tears, lift=.020, stretch=1.35))
        for obj in face:
            for vertex in obj.data.vertices:
                vertex.co += obj.location
            obj.location = (0, 0, 0)
    for slot, angle in enumerate(ANGLES, 1):
        for obj in [star, *face]:
            obj.rotation_euler.y = math.radians(angle)
        scene.render.filepath = str(OUT / f'{state}-{slot}.webp')
        bpy.ops.render.render(write_still=True)
