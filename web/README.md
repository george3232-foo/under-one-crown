# Under One Crown · Three.js

The complete Blender clearing and banyan, at the original scale, in an interactive Three.js scene. Drag to orbit, scroll to zoom, and right-drag to pan. **The Whole Crown** and **Beneath the Boughs** reset to the original Blender cameras. **Baked lighting** is enabled by default; switch it off to see the independently shaded real-time version.

## Run

From `web/` with Node.js 22.12 or newer:

```sh
npm ci
npm run dev
```

Open <http://localhost:4317>. Run `npm run build` to produce the static site in `web/dist/`, or `npm run preview` to serve that build locally. Assets are bundled locally; the viewer does not fetch any third-party textures or models at runtime.

The viewer uses WebGL 2 and is built for desktop GPUs. The scene includes the full geometry of the clearing (25.7 million triangles before view culling, mostly instanced foliage). It renders on demand while orbiting, switching views, or resizing.

## Baked lighting

- **Original camera positions:** Three.js draws the original Cycles color texture, including the exact shadows, reflections, leaf transmission and subpixel edge coverage. Use **1920×1200** drawing-buffer pixels for the whole crown and **1728×1080** for beneath the boughs when comparing pixels.
- **While orbiting:** five Cycles color textures are projected onto the original 3D geometry. Their depth maps reject surfaces hidden from the source camera. `wood-combined.exr` stores the native Cycles `COMBINED` bake for the trunk, limbs, aerial roots and twigs at 539,562 surface vertices. `wood-base-color.exr` supplies the corresponding albedo samples so the grain from the original scan can be retained between vertices. `ground-light-combined.exr` and `ground-detail-combined.exr` contain the ground material and its baked shadows. The reconstructed shading fills foliage and environment surfaces outside the projected coverage.
- `public/scene/banyan.glb` keeps all 369,515 leaf blades and the original meshes; it uses `EXT_mesh_gpu_instancing` and lossless Meshopt compression. The bake coordinates and extra textures are consumed by this Three.js viewer. A generic GLB viewer displays the portable base materials.

The match is exact at the two original camera positions. When orbiting, the lighting remains stationary on the scene geometry. New viewpoints can reveal different specular highlights and surfaces the original cameras could not see.

### Exact Three.js material settings for a graded Cycles texture

```js
const map = await new THREE.TextureLoader().loadAsync('under-one-crown.png');
map.colorSpace = THREE.SRGBColorSpace;
map.flipY = true; // Image/Three.js UVs. GLTFLoader manages glTF UV orientation itself.
map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
map.minFilter = THREE.LinearFilter;
map.magFilter = THREE.LinearFilter;
map.generateMipmaps = false;

const material = new THREE.MeshBasicMaterial({
  map,
  color: 0xffffff,
  side: THREE.DoubleSide, // For leaf blades; FrontSide is used for the camera quad.
  toneMapped: false,
  fog: false,
  transparent: false,
  opacity: 1,
  alphaTest: 0,
  vertexColors: false,
  lightMap: null,
  aoMap: null,
  envMap: null,
});

renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.toneMappingExposure = 1;
```

For the bookmarked camera quad, `depthTest` and `depthWrite` are both `false`. For a mesh in the 3D scene, both stay `true`. PNG inputs already have Blender's **AgX – Medium High Contrast**, **+0.19 EV** view transform. The combined EXRs are **scene-linear Rec.709**; the viewer applies that exact Blender grade once using `agx.bin`. Applying Three.js AgX on top of the PNGs changes their look.

For the linear wood EXRs, use `LinearSRGBColorSpace`, `NearestFilter`, and no mipmaps. `_COMBINED_VERTEX` in the GLB (loaded as `_combined_vertex` by Three.js) indexes texel `(index % 1024, floor(index / 1024))` in both EXRs. [The vertex shader](src/surface.vert) reads these texels on the original vertices. The ground bakes use world-space UVs `((x + 58), (52 - z)) / 124` for the clearing and `((x + 21), (22 - z)) / 46` for the close-up tile, with `x` and `z` in Three.js meters. [The surface shader](src/surface.frag) blends the two ground bakes.

Source and CC0 scan credits: [banyan build brief](../banyan-build-brief.md).

## Regenerate from the Blender source

These tools are only needed to regenerate assets. Run from the repository root with Blender 5.2 LTS and the Embree 4 headers and library installed. Use an existing scratch directory in place of `$SCRATCH`.

```sh
blender -b under-one-crown.blend --python-exit-code 1 -P web/tools/export-scene.py -- \
  --raw "$SCRATCH/banyan-raw.glb" --probes "$SCRATCH/probe-scene.bin"
node web/tools/pack-glb.mjs "$SCRATCH/banyan-raw.glb" web/public/scene/banyan.glb

blender -b under-one-crown.blend --python-exit-code 1 -P web/tools/bake_wood.py -- --samples 16
blender -b under-one-crown.blend --python-exit-code 1 -P web/tools/bake_wood.py -- --signal base-color --samples 1
blender -b under-one-crown.blend --python-exit-code 1 -P web/tools/bake-orbit-views.py -- \
  --width 1056 --samples 16
blender -b under-one-crown.blend --python-exit-code 1 -P web/tools/bake-daylight.py -- \
  --only ground --size 1024 --samples 12 --tiles 2 --combined
blender -b under-one-crown.blend --python-exit-code 1 -P web/tools/bake-daylight.py -- \
  --only detail --size 1536 --samples 12 --tiles 2 --combined

blender -b under-one-crown.blend --python-exit-code 1 -P web/tools/bake-daylight.py -- \
  --only ground --size 1024 --samples 16 --tiles 2
blender -b under-one-crown.blend --python-exit-code 1 -P web/tools/bake-daylight.py -- \
  --only detail --size 1536 --samples 12 --tiles 2
blender -b under-one-crown.blend --python-exit-code 1 -P web/tools/bake-daylight.py -- \
  --only sky --out "$SCRATCH"
blender -b --python-exit-code 1 -P web/tools/probe-inputs.py -- "$SCRATCH/sky-light.exr" \
  web/public/scene/ground-light.exr "$SCRATCH/probe-light.bin"

c++ -O3 -fopenmp -std=c++20 web/tools/bake-probes.cpp -lembree4 -o "$SCRATCH/bake-probes"
"$SCRATCH/bake-probes" "$SCRATCH/probe-scene.bin" "$SCRATCH/probe-light.bin" \
  "$SCRATCH/probes.raw" web/public/scene/probes.json
gzip -n -9 -c "$SCRATCH/probes.raw" > web/public/scene/probes.pack
```
