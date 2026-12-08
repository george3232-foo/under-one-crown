"""Read the linear Cycles EXRs for the ambient-probe baker."""

from pathlib import Path
import struct
import sys

import bpy
import numpy as np


def read_rgb(path):
    image = bpy.data.images.load(str(path))
    width, height = image.size[:]
    pixels = np.empty(width * height * 4, dtype='f')
    image.pixels.foreach_get(pixels)
    return np.maximum(pixels.reshape(height, width, 4)[..., :3], 0)


sky_path, ground_path, destination = map(Path, sys.argv[sys.argv.index('--') + 1:])
sky = read_rgb(sky_path)
ground = read_rgb(ground_path)
bins = 128
points = (np.arange(bins) + 0.5) / bins
rows = (points * ground.shape[0]).astype(int)
cols = (points * ground.shape[1]).astype(int)
ground = ground[rows[:, None], cols[None, :]]
with destination.open('wb') as output:
    for pixels in (sky, ground):
        output.write(struct.pack('<II', pixels.shape[1], pixels.shape[0]))
        output.write(pixels.astype('<f4').tobytes())
print('Physical sky / Cycles ground ranges:', sky.min(), sky.max(), ground.min(), ground.max(), flush=True)
