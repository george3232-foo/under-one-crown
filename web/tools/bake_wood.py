"""Bake Cycles COMBINED lighting into a scene-linear texture indexed by wood vertex."""

import argparse
from pathlib import Path
import sys

import bpy
import numpy as np


WOOD = (
    'SM_Ficus_Aerial_Root_Curtains',
    'SM_Ficus_Bole_and_Load_Bearing_Limbs',
    'SM_Ficus_Leaf_Bearing_Twigs',
    'SM_Ficus_Secondary_Limbs',
)
ATTRIBUTE = 'Cycles Combined Lighting'


def wood_offsets(scene):
    offsets = {}
    size = 0
    for name in WOOD:
        offsets[name] = size
        size += len(scene.objects[name].data.vertices)
    return offsets, size


def bake(output, samples, signal):
    scene = bpy.context.scene
    layer = bpy.context.view_layer
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.render.use_persistent_data = True

    offsets, count = wood_offsets(scene)
    width = 1024
    height = (count + width - 1) // width
    pixels = np.ones((width * height, 4), dtype='f')
    if signal == 'combined':
        bake_type, passes = 'COMBINED', {'DIRECT', 'INDIRECT', 'DIFFUSE', 'GLOSSY', 'TRANSMISSION', 'EMIT'}
    else:
        bake_type, passes = 'DIFFUSE', {'COLOR'}
    bpy.ops.object.select_all(action='DESELECT')
    for name, start in offsets.items():
        obj = scene.objects[name]
        obj.select_set(True)
        layer.objects.active = obj
        colors = obj.data.color_attributes.new(name=ATTRIBUTE, type='FLOAT_COLOR', domain='POINT')
        obj.data.color_attributes.active_color = colors
        print(f'Cycles {signal}: {name}, {len(colors.data)} vertices', flush=True)
        result = bpy.ops.object.bake(type=bake_type, target='VERTEX_COLORS', pass_filter=passes)
        if result != {'FINISHED'}:
            raise RuntimeError(f'{signal} bake failed for {name}: {result}')
        end = start + len(colors.data)
        colors.data.foreach_get('color', pixels[start:end].reshape(-1))
        rgb = pixels[start:end, :3]
        if not np.all(np.isfinite(rgb)) or float(rgb.max()) < 0.001:
            raise RuntimeError(f'Invalid or empty bake for {name}')
        print(f'{name}: mean scene-linear RGB {rgb.mean(axis=0)}', flush=True)
        obj.select_set(False)

    # Texture rows are in the same order as the exported vertex index. No lossy
    # display transform or gamma conversion is applied to the EXR.
    image = bpy.data.images.new(f'Banyan Wood · {signal}', width, height, alpha=False, float_buffer=True)
    image.colorspace_settings.name = 'Linear Rec.709'
    image.pixels.foreach_set(pixels.ravel())
    settings = scene.render.image_settings
    settings.file_format = 'OPEN_EXR'
    settings.color_depth = '16'
    settings.color_mode = 'RGB'
    settings.exr_codec = 'ZIP'
    output.parent.mkdir(parents=True, exist_ok=True)
    image.save_render(str(output), scene=scene)
    print(f'Saved {count} {signal} samples in {output}', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path)
    parser.add_argument('--samples', type=int, default=16)
    parser.add_argument('--signal', choices=('combined', 'base-color'), default='combined')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    output = args.out or Path(__file__).resolve().parents[1] / f'public/scene/wood-{args.signal}.exr'
    bake(output, args.samples, args.signal)
