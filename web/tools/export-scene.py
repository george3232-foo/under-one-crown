"""Export the saved banyan, including Blender's evaluated Geometry Nodes instance transforms."""

import argparse
from collections import defaultdict
import json
import math
from pathlib import Path
import struct
import sys
import zlib

import bpy
from mathutils import Matrix, Vector
import numpy as np
import PyOpenColorIO as ocio

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bake_wood import wood_offsets


TO_Y_UP = Matrix.Rotation(-math.pi / 2, 4, 'X')
TO_Z_UP = TO_Y_UP.transposed()
ASPECT = 1.6
CANOPY_NAME = 'SM_Ficus_Canopy__Edit_Scatter_Here'
SCANS = {
    'T_Camphor_Bark_Scan_Albedo': 'bark.jpg',
    'T_Forest_Floor_Scan_Albedo': 'floor.jpg',
    'T_Ficus_Blade_Venation': 'venation.png',
    'T_Kloofendal_Morning_Sky': 'sky.hdr',
}


def values(collection, prop, width, dtype=np.float32):
    result = np.empty(len(collection) * width, dtype=dtype)
    collection.foreach_get(prop, result)
    return result.reshape(-1, width)


def y_up(array):
    return array[:, [0, 2, 1]] * np.array([1, 1, -1], dtype=np.float32)


def png(pixels):
    height, width, _ = pixels.shape

    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))

    filtered = pixels.copy()
    filtered[:, 1:] = pixels[:, 1:] - pixels[:, :-1]
    rows = b''.join(b'\1' + row.tobytes() for row in filtered)
    header = struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) + chunk(b'IDAT', zlib.compress(rows, 7)) + chunk(b'IEND', b'')


class GLB:
    def __init__(self):
        self.json = {
            'asset': {'version': '2.0', 'generator': 'Under One Crown · Blender scene export'},
            'extensionsUsed': ['EXT_mesh_gpu_instancing'],
            'extensionsRequired': ['EXT_mesh_gpu_instancing'],
            'scene': 0, 'scenes': [{'name': 'Under One Crown', 'nodes': []}],
            'bufferViews': [], 'accessors': [], 'materials': [], 'meshes': [], 'nodes': [], 'cameras': [],
            'images': [], 'textures': [],
        }
        self.binary = bytearray()

    def append(self, key, item):
        items = self.json[key]
        items.append(item)
        return len(items) - 1

    def view(self, data, **props):
        self.binary.extend(b'\0' * (-len(self.binary) % 4))
        view = self.append('bufferViews', {
            'buffer': 0, 'byteOffset': len(self.binary), 'byteLength': len(data), **props,
        })
        self.binary.extend(data)
        return view

    def attribute(self, data, *, target=None, bounds=False):
        data = np.ascontiguousarray(data)
        width = data.shape[1] if data.ndim == 2 else 1
        component = {np.dtype('float32'): 5126, np.dtype('uint32'): 5125, np.dtype('uint16'): 5123}[data.dtype]
        props = {'target': target} if target else {}
        accessor = {
            'bufferView': self.view(data.tobytes(), **props), 'componentType': component,
            'count': len(data), 'type': 'SCALAR' if width == 1 else f'VEC{width}',
        }
        if bounds:
            accessor.update(min=np.atleast_1d(data.min(axis=0)).tolist(), max=np.atleast_1d(data.max(axis=0)).tolist())
        return self.append('accessors', accessor)

    def node(self, **node):
        index = self.append('nodes', node)
        self.json['scenes'][0]['nodes'].append(index)
        return index

    def write(self, path):
        self.binary.extend(b'\0' * (-len(self.binary) % 4))
        self.json['buffers'] = [{'byteLength': len(self.binary)}]
        data = json.dumps(self.json, separators=(',', ':'), allow_nan=False).encode()
        data += b' ' * (-len(data) % 4)
        with path.open('wb') as output:
            output.write(struct.pack('<4sII', b'glTF', 2, 28 + len(data) + len(self.binary)))
            output.write(struct.pack('<I4s', len(data), b'JSON'))
            output.write(data)
            output.write(struct.pack('<I4s', len(self.binary), b'BIN\0'))
            output.write(self.binary)


def describe_material(material):
    nodes = material.node_tree.nodes
    principled = next(node for node in nodes if node.type == 'BSDF_PRINCIPLED')
    inputs = principled.inputs
    ramps = {
        node.label: [[element.position, *element.color[:3]] for element in node.color_ramp.elements]
        for node in nodes if node.type == 'VALTORGB'
    }
    name = material.name
    if 'Cuticle and mesophyll' in ramps:
        kind = 'leaf'
    elif 'Muted greens in depth' in ramps:
        kind = 'grove'
    elif 'Weathered grey-brown' in ramps:
        kind = 'bark'
    elif 'Weathered cambium' in ramps:
        kind = 'twig'
    elif 'Natural ground cover' in {node.label for node in nodes}:
        kind = 'floor'
    elif 'Colour from base to tip' in ramps:
        kind = 'grass'
    else:
        kind = 'solid'

    data = {
        'kind': kind, 'color': list(inputs['Base Color'].default_value[:3]),
        'roughness': inputs['Roughness'].default_value, 'specular': inputs['Specular IOR Level'].default_value,
        'coat': inputs['Coat Weight'].default_value, 'ramps': ramps,
    }
    if kind in ('leaf', 'grove'):
        mix = next(node for node in nodes if node.type == 'MIX_SHADER')
        data['translucency'] = mix.inputs[0].default_value
    if kind == 'leaf':
        vein = next(node for node in nodes if node.label == 'Chlorophyll and veins')
        data['veinColor'] = list(vein.inputs[2].default_value[:3])
        data['veinAmount'] = vein.inputs[0].links[0].from_node.inputs[1].default_value
        backlight = next(node for node in nodes if node.label == 'Transmitted green')
        data['backlightColor'] = list(backlight.inputs[2].default_value[:3])
        data['backlightTint'] = backlight.inputs[0].default_value
        bump = next(node for node in nodes if node.type == 'BUMP')
        data['leafRelief'] = bump.inputs['Strength'].default_value * bump.inputs['Distance'].default_value
    return name, data


def leaf_base_map(venation, look):
    ramp = np.array(look['ramps']['Cuticle and mesophyll'], dtype='f')
    x = np.clip((venation[:, :, 1] - ramp[0, 0]) / (ramp[1, 0] - ramp[0, 0]), 0, 1)
    t = (x * x * (3 - 2 * x))[:, :, None]
    bleed = venation[:, :, :1] * look['veinAmount']
    linear = (ramp[0, 1:] * (1 - t) + ramp[1, 1:] * t) * (1 - bleed) + np.array(look['veinColor']) * bleed
    display = np.where(linear <= 0.0031308, 12.92 * linear, 1.055 * linear ** (1 / 2.4) - 0.055)
    return png(np.rint(np.clip(display[::-1], 0, 1) * 255).astype(np.uint8))


def export_mesh(glb, mesh, name, materials, wood_offset):
    mesh.calc_loop_triangles()
    triangles = values(mesh.loop_triangles, 'loops', 3, np.int32)
    slots = values(mesh.loop_triangles, 'material_index', 1, np.int32).ravel()
    corners = values(mesh.loops, 'vertex_index', 1, np.int32).ravel()
    positions = y_up(values(mesh.vertices, 'co', 3))
    corner_data = [corners[:, None].view(np.uint32)]
    normals = y_up(values(mesh.vertex_normals, 'vector', 3))
    uv = None
    if mesh.uv_layers.active:
        uv = values(mesh.uv_layers.active.uv, 'vector', 2)
        uv[:, 1] = 1 - uv[:, 1]
        corner_data.append(uv.view(np.uint32))
    split_normals = mesh.normals_domain != 'POINT'
    if split_normals:
        corner_data.append(y_up(values(mesh.corner_normals, 'vector', 3)).view(np.uint32))

    # Preserve UV/normal seams without expanding smooth indexed surfaces to triangle soup.
    if len(corner_data) == 1:
        vertex_map = corners
        vert_ids = np.arange(len(mesh.vertices))
    else:
        _, selected, inverse = np.unique(np.concatenate(corner_data, axis=1), axis=0, return_index=True, return_inverse=True)
        vert_ids = corners[selected]
        vertex_map = inverse.ravel()
        if uv is not None:
            uv = uv[selected]
    if split_normals:
        normals = y_up(values(mesh.corner_normals, 'vector', 3))[selected]
    else:
        normals = normals[vert_ids]

    attributes = {
        'POSITION': glb.attribute(positions[vert_ids], target=34962, bounds=True),
        'NORMAL': glb.attribute(normals, target=34962),
    }
    if uv is not None:
        attributes['TEXCOORD_0'] = glb.attribute(uv, target=34962)
    if wood_offset is not None:
        attributes['_COMBINED_VERTEX'] = glb.attribute((vert_ids + wood_offset).astype('f'), target=34962)
    for blender_name, gltf_name, width in (
        ('bark_flow', '_BARK_FLOW', 3), ('bark_join', '_BARK_JOIN', 1),
        ('green_cover', '_GREEN_COVER', 1), ('blade_grade', '_BLADE_GRADE', 1),
    ):
        attr = mesh.attributes.get(blender_name)
        if attr:
            attributes[gltf_name] = glb.attribute(values(attr.data, 'vector' if width == 3 else 'value', width)[vert_ids], target=34962)

    primitives = []
    dtype = np.uint16 if len(vert_ids) <= 65535 else np.uint32
    for slot in np.unique(slots):
        indices = vertex_map[triangles[slots == slot]].ravel().astype(dtype)
        primitives.append({
            'attributes': attributes, 'indices': glb.attribute(indices, target=34963),
            'material': materials[mesh.materials[slot].name],
        })
    return glb.append('meshes', {'name': name, 'primitives': primitives}), positions, corners[triangles], len(triangles)


def instance_node(glb, name, index, matrices):
    transforms = defaultdict(list)
    for matrix in matrices:
        location, rotation, scale = matrix.decompose()
        check = Matrix.LocRotScale(location, rotation, scale)
        assert max(abs(a - b) for r, s in zip(matrix, check) for a, b in zip(r, s)) < 0.0001, name
        transforms['TRANSLATION'].append(tuple(location))
        transforms['ROTATION'].append((rotation.x, rotation.y, rotation.z, rotation.w))
        transforms['SCALE'].append(tuple(scale))
    attributes = {key: glb.attribute(np.asarray(data, dtype='f'), target=34962) for key, data in transforms.items()}
    glb.node(name=name, mesh=index, extensions={'EXT_mesh_gpu_instancing': {'attributes': attributes}})


def bake_display_lut(out, scene):
    root = bpy.utils.system_resource('DATAFILES', path='colormanagement')
    config = ocio.Config.CreateFromFile(str(Path(root) / 'config.ocio'))
    transform = ocio.DisplayViewTransform(src='Linear Rec.709', display='sRGB', view=scene.view_settings.view_transform)
    group = ocio.GroupTransform()
    group.appendTransform(ocio.LookTransform(src='Linear Rec.709', dst='Linear Rec.709', looks=scene.view_settings.look))
    group.appendTransform(transform)
    processor = config.getProcessor(group).getDefaultCPUProcessor()
    size, log_min, log_max = 65, -13.5, 7.0
    scale = np.exp2(np.linspace(log_min, log_max, size, dtype='f'))
    blue, green, red = np.meshgrid(scale, scale, scale, indexing='ij')
    rgb = np.stack((red, green, blue), axis=-1).copy()
    processor.applyRGB(rgb.reshape(-1, 3))
    rgba = np.ones((*rgb.shape[:3], 4), dtype='<f2')
    rgba[..., :3] = np.clip(rgb, 0, 1)
    (out / 'agx.bin').write_bytes(rgba.tobytes())
    return {'size': size, 'logMin': log_min, 'logMax': log_max, 'exposure': scene.view_settings.exposure}


def export(args):
    scene = bpy.context.scene
    depsgraph = bpy.context.evaluated_depsgraph_get()
    combined_offsets, combined_count = wood_offsets(scene)
    args.out.mkdir(parents=True, exist_ok=True)
    for image_name, file_name in SCANS.items():
        (args.out / file_name).write_bytes(bpy.data.images[image_name].packed_file.data)
    for kind, image_name in (('bark', 'T_Camphor_Bark_Scan_Height'), ('floor', 'T_Forest_Floor_Scan_Height')):
        channels = image_pixels(bpy.data.images[image_name])[..., :3]
        luminance = channels @ np.array([0.2126, 0.7152, 0.0722], dtype='f')
        depth = np.rint(np.clip(luminance, 0, 1) * 65535).astype(np.uint16)
        # Keep both bytes through standard browser texture sampling. A 16-bit PNG
        # loaded with HTMLImageElement would be reduced to eight bits by WebGL.
        packed = np.stack((depth >> 8, depth & 255, np.zeros_like(depth)), axis=-1).astype(np.uint8)
        (args.out / f'{kind}-relief.png').write_bytes(png(packed[::-1]))

    glb = GLB()
    materials = {}
    looks = {}
    venation = image_pixels(bpy.data.images['T_Ficus_Blade_Venation'])
    for material in bpy.data.materials:
        if not material.node_tree or not any(n.type == 'BSDF_PRINCIPLED' for n in material.node_tree.nodes):
            continue
        name, look = describe_material(material)
        looks[name] = look
        pbr = {'baseColorFactor': [*look['color'], 1], 'roughnessFactor': look['roughness'], 'metallicFactor': 0}
        if look['kind'] == 'leaf':
            image = glb.append('images', {'name': f'{name} · blade color', 'mimeType': 'image/png',
                                          'bufferView': glb.view(leaf_base_map(venation, look))})
            pbr['baseColorFactor'] = [1, 1, 1, 1]
            pbr['baseColorTexture'] = {'index': glb.append('textures', {'source': image})}
        materials[name] = glb.append('materials', {'name': name, 'pbrMetallicRoughness': pbr,
                                                  'doubleSided': look['kind'] in ('leaf', 'grass', 'grove')})

    instance_groups = defaultdict(list)
    probe_geometry = []
    mesh_cache = {}
    tree_meshes = {}
    total_triangles = 0

    def register(mesh, name):
        if mesh not in mesh_cache:
            index, positions, triangles, count = export_mesh(glb, mesh, name, materials, combined_offsets.get(name))
            mesh_cache[mesh] = (index, count)
            if name == 'SM_Undulating_Loam_and_Grass_Sward':
                probe_kind = 1
            elif name.startswith(('SM_Ficus_Spray_', 'SM_Horizon_Grove_', 'SM_Ferns_')):
                probe_kind = 2
            else:
                probe_kind = 0
            probe_geometry.append((positions, triangles, [], probe_kind))
        return mesh_cache[mesh]

    def group(mesh, name, matrix, tile):
        nonlocal total_triangles
        index, tris = register(mesh, name)
        if tile:
            x, _, z = matrix.translation
            cell = (math.floor(x / tile), math.floor(z / tile))
            instance_groups[(index, name, cell)].append(matrix)
        else:
            glb.node(name=name, mesh=index, matrix=[v for column in matrix.transposed() for v in column])
        probe_geometry[index][2].append(matrix)
        total_triangles += tris
        return tris

    for obj in sorted(depsgraph.objects, key=lambda obj: obj.name):
        if obj.type != 'MESH' or obj.hide_render or obj.name == CANOPY_NAME or not obj.original.visible_get():
            continue
        grove = obj.name.startswith('Grove_Tree_')
        name = obj.data.name if grove else obj.name
        tris = group(obj.data, name, TO_Y_UP @ obj.matrix_world @ TO_Z_UP, 36 if grove else None)
        if obj.name.startswith('SM_Ficus_'):
            tree_meshes[obj.name] = tris

    canopy = scene.objects[CANOPY_NAME].evaluated_get(depsgraph)
    geometry = canopy.evaluated_geometry()
    refs = geometry.instance_references()
    cloud = geometry.instances_pointcloud()
    transforms = cloud.attributes['instance_transform'].data
    ref_indices = values(cloud.attributes['.reference_index'].data, 'value', 1, np.int32).ravel()
    counts = defaultdict(int)
    for ref_id, transform in zip(ref_indices, transforms):
        prototype = bpy.data.objects[refs[ref_id].name]
        group(prototype.data, prototype.name, TO_Y_UP @ canopy.matrix_world @ transform.value @ TO_Z_UP, 10)
        counts[prototype.name] += 1
    for (index, name, cell), matrices in instance_groups.items():
        instance_node(glb, f'{name} [{cell[0]}, {cell[1]}]', index, matrices)

    cameras = []
    for ident, dist in (('CAM_01_The_Whole_Crown', 66.34), ('CAM_02_Beneath_the_Boughs', 20.25)):
        camera = scene.objects[ident]
        matrix = TO_Y_UP @ camera.matrix_world
        position, rotation, _ = matrix.decompose()
        camera_data = camera.data
        yfov = 2 * math.atan(math.tan(camera_data.angle_x / 2) / ASPECT)
        design = {'aspectRatio': ASPECT, 'yfov': yfov, 'znear': camera_data.clip_start, 'zfar': camera_data.clip_end}
        index = glb.append('cameras', {'name': ident, 'type': 'perspective', 'perspective': design})
        glb.node(name=ident, camera=index, translation=list(position), rotation=[rotation.x, rotation.y, rotation.z, rotation.w])
        cameras.append({'name': ident, 'target': list(position + rotation @ Vector((0, 0, -dist)))})

    sun = next(obj for obj in scene.objects if obj.type == 'LIGHT' and obj.data.type == 'SUN')
    photo = next(node for node in scene.world.node_tree.nodes if node.label == 'Visible sky for the cameras')
    sky_rotate = next(node for node in scene.world.node_tree.nodes if node.type == 'VECTOR_ROTATE')
    stats = {'triangles': total_triangles, 'woodTriangles': tree_meshes, 'canopyInstances': dict(counts),
             'leafBlades': sum(bpy.data.objects[name].get('Blades', 0) * count for name, count in counts.items())}
    info = {
        'cameras': cameras, 'looks': looks, 'stats': stats, 'display': bake_display_lut(args.out, scene),
        'woodCombinedVertices': combined_count,
        'sun': {'direction': list(TO_Y_UP.to_3x3() @ sun.matrix_world.to_3x3() @ Vector((0, 0, 1))),
                'energy': sun.data.energy, 'color': list(sun.data.color), 'angle': sun.data.angle},
        'sky': {'rotation': sky_rotate.inputs['Angle'].default_value, 'strength': photo.inputs['Strength'].default_value},
    }
    (args.out / 'scene.json').write_text(json.dumps(info, indent=2, allow_nan=False) + '\n')
    glb.write(args.raw)
    print('Export:', json.dumps(stats), flush=True)

    if args.probes:
        with args.probes.open('wb') as output:
            output.write(struct.pack('<I', len(probe_geometry)))
            for positions, triangles, matrices, probe_kind in probe_geometry:
                output.write(struct.pack('<IIII', len(positions), len(triangles), len(matrices), probe_kind))
                output.write(np.asarray(positions, dtype='<f4').tobytes())
                output.write(np.asarray(triangles, dtype='<u4').tobytes())
                output.write(np.asarray([list(matrix)[:3] for matrix in matrices], dtype='<f4').tobytes())


def image_pixels(image):
    pixels = np.empty(len(image.pixels), dtype='f')
    image.pixels.foreach_get(pixels)
    return pixels.reshape(image.size[1], image.size[0], 4)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, default=Path(__file__).resolve().parents[1] / 'public/scene')
    parser.add_argument('--raw', type=Path, required=True)
    parser.add_argument('--probes', type=Path)
    export(parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []))
