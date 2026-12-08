"""Bake scene-linear ground irradiance and the original physical sky from Cycles."""

import argparse
import math
from pathlib import Path
import sys
import tempfile

import bpy
import numpy as np


parser = argparse.ArgumentParser()
parser.add_argument('--out', type=Path, default=Path(__file__).resolve().parents[1] / 'public/scene')
parser.add_argument('--size', type=int, default=2048)
parser.add_argument('--samples', type=int, default=12)
parser.add_argument('--only', choices=('ground', 'detail', 'sky'), required=True)
parser.add_argument('--tiles', type=int, default=1)
parser.add_argument('--combined', action='store_true', help='Bake the original ground material and received lighting together')
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
args.out.mkdir(parents=True, exist_ok=True)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'OPEN_EXR'
scene.render.image_settings.color_mode = 'RGB'
scene.render.image_settings.color_depth = '16'
scene.render.image_settings.exr_codec = 'ZIP'

data = bpy.data.cameras.new('Bake camera')
camera = bpy.data.objects.new('Bake camera', data)
scene.collection.objects.link(camera)
scene.camera = camera
camera.location = (4, 10, 34)
data.clip_end = 130
data.type = 'ORTHO'
data.ortho_scale = 124

ground = scene.objects['SM_Undulating_Loam_and_Grass_Sward']
for obj in scene.objects:
    if obj.type == 'MESH' and obj != ground:
        obj.visible_camera = False


def render_ground(destination, size, tiles):
    if tiles == 1:
        scene.render.filepath = str(destination)
        bpy.ops.render.render(write_still=True)
        return

    # Small overlapping render borders limit OpenImageDenoise's peak memory.
    # Keep the original camera and pixel grid so the tile interiors line up.
    render = scene.render
    render.use_border = True
    render.use_crop_to_border = True
    render.use_persistent_data = True
    stitched = np.zeros((size, size, 4), dtype='f')
    edges = [round(i * size / tiles) for i in range(tiles + 1)]
    bleed = 24
    with tempfile.TemporaryDirectory(dir=args.out) as directory:
        path = Path(directory) / 'tile.exr'
        for y0, y1 in zip(edges, edges[1:]):
            for x0, x1 in zip(edges, edges[1:]):
                left, right = max(x0 - bleed, 0), min(x1 + bleed, size)
                bottom, top = max(y0 - bleed, 0), min(y1 + bleed, size)
                render.border_min_x, render.border_max_x = left / size, right / size
                render.border_min_y, render.border_max_y = bottom / size, top / size
                render.filepath = str(path)
                bpy.ops.render.render(write_still=True)
                image = bpy.data.images.load(str(path))
                width, height = image.size[:]
                assert (width, height) == (right - left, top - bottom), (width, height, left, right, bottom, top)
                pixels = np.empty(width * height * 4, dtype='f')
                image.pixels.foreach_get(pixels)
                stitched[y0:y1, x0:x1] = pixels.reshape(height, width, 4)[y0 - bottom:y1 - bottom, x0 - left:x1 - left]
                bpy.data.images.remove(image)
        image = bpy.data.images.new('Ground irradiance tiles', size, size, alpha=False, float_buffer=True)
        image.colorspace_settings.name = 'Linear Rec.709'
        image.pixels.foreach_set(stitched.ravel())
        image.save_render(str(destination), scene=scene)

if args.only in ('ground', 'detail'):
    if args.only == 'detail':
        camera.location = (2, 1, 34)
        data.ortho_scale = 46
    if not args.combined:
        # Measure irradiance divided by pi on a unit-reflectance diffuse surface.
        # The ground keeps its original shader for secondary rays.
        graph = ground.data.materials[0].node_tree
        output = next(node for node in graph.nodes if node.type == 'OUTPUT_MATERIAL')
        original = output.inputs['Surface'].links[0].from_socket
        diffuse = graph.nodes.new('ShaderNodeBsdfDiffuse')
        diffuse.inputs['Color'].default_value = (1, 1, 1, 1)
        path = graph.nodes.new('ShaderNodeLightPath')
        mix = graph.nodes.new('ShaderNodeMixShader')
        graph.links.new(path.outputs['Is Camera Ray'], mix.inputs[0])
        graph.links.new(original, mix.inputs[1])
        graph.links.new(diffuse.outputs[0], mix.inputs[2])
        graph.links.new(mix.outputs[0], output.inputs['Surface'])

    scene.render.resolution_x = scene.render.resolution_y = args.size
    scene.cycles.samples = args.samples
    scene.cycles.adaptive_threshold = 0.055
    scene.cycles.adaptive_min_samples = min(8, args.samples)
    scene.cycles.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
    scene.cycles.use_denoising = True
    suffix = 'detail' if args.only == 'detail' else 'light'
    filename = f'ground-{suffix}{"-combined" if args.combined else ""}.exr'
    render_ground(args.out / filename, args.size, args.tiles)

if args.only == 'sky':
    # With a +90-degree X camera rotation, the panorama center faces Blender +Y.
    world = scene.world.node_tree
    world_output = next(node for node in world.nodes if node.type == 'OUTPUT_WORLD')
    world_mix = world_output.inputs['Surface'].links[0].from_node
    world.links.new(world_mix.inputs[1].links[0].from_socket, world_output.inputs['Surface'])
    for obj in scene.objects:
        if obj.type == 'MESH':
            obj.hide_render = True
    data.type = 'PANO'
    data.panorama_type = 'EQUIRECTANGULAR'
    camera.rotation_euler.x = math.pi / 2
    scene.render.resolution_x = 512
    scene.render.resolution_y = 256
    scene.cycles.use_denoising = False
    scene.cycles.samples = 8
    scene.render.filepath = str(args.out / 'sky-light.exr')
    bpy.ops.render.render(write_still=True)
