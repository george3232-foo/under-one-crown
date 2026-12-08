"""Render additional Cycles surface projections to light the sides and rear of the scene."""

import argparse
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector


parser = argparse.ArgumentParser()
parser.add_argument('--out', type=Path, default=Path(__file__).resolve().parents[1] / 'public/scene')
parser.add_argument('--width', type=int, default=1056)
parser.add_argument('--samples', type=int, default=16)
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
args.out.mkdir(parents=True, exist_ok=True)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = args.samples
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_min_samples = min(args.samples, 6)
scene.cycles.adaptive_threshold = 0.052
scene.cycles.use_denoising = True
scene.cycles.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
scene.render.use_persistent_data = True
scene.render.resolution_x = args.width
scene.render.resolution_y = round(args.width / 1.6)
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.image_settings.color_depth = '8'

camera_data = scene.objects['CAM_01_The_Whole_Crown'].data.copy()
camera = bpy.data.objects.new('Orbit texture camera', camera_data)
scene.collection.objects.link(camera)
scene.camera = camera
convert = Matrix.Rotation(-math.pi / 2, 4, 'X')
target = Vector((-0.45, 0.2, 10.3))
aspect = scene.render.resolution_x / scene.render.resolution_y
settings = {'aspect': aspect, 'fov': math.degrees(2 * math.atan(math.tan(camera_data.angle_x / 2) / aspect)),
            'near': camera_data.clip_start, 'far': camera_data.clip_end}
views = []
for name, position in (
    ('baked-east.png', (64.0, 11.0, 11.0)),
    ('baked-rear.png', (-11.0, 64.0, 13.0)),
    ('baked-west.png', (-64.0, -16.0, 11.0)),
):
    camera.location = position
    camera.rotation_euler = (target - camera.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.view_layer.update()
    location, quat, _ = (convert @ camera.matrix_world).decompose()
    views.append({'url': name, 'position': list(location), 'quaternion': [quat.x, quat.y, quat.z, quat.w], **settings})
    scene.render.filepath = str(args.out / name)
    bpy.ops.render.render(write_still=True)

(args.out / 'baked-views.json').write_text(json.dumps(views, indent=2) + '\n')
