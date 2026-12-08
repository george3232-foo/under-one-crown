import {
  ClampToEdgeWrapping, Data3DTexture, DepthTexture, DoubleSide, GLSL3, HalfFloatType, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Mesh, MeshDepthMaterial, NearestFilter, NoColorSpace, NoToneMapping, OrthographicCamera,
  PerspectiveCamera, PlaneGeometry, RepeatWrapping, RGBAFormat, Scene, ShaderMaterial,
  SRGBColorSpace, TextureLoader, UnsignedIntType, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { applyMaterials } from './materials.js';
import { bakedFrame, bakedProjections, orbitCamera, prepareBakedTexture } from './baked-lighting.js';
import gradeShader from './grade.glsl?raw';

const asset = (name) => `${import.meta.env.BASE_URL}scene/${name}`;
const asVector = (value) => new Vector3(...value);
const uniform = (value) => ({ value });

async function response(name) {
  const result = await fetch(asset(name));
  if (!result.ok) throw new Error(`${name}: HTTP ${result.status}`);
  return result;
}

function volume(data, [x, y, z], type) {
  const texture = new Data3DTexture(data, x, y, z);
  texture.format = RGBAFormat;
  if (type) texture.type = type;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function fullscreenPass(fragmentShader, uniforms) {
  const scene = new Scene();
  const geometry = new PlaneGeometry(2, 2);
  const material = new ShaderMaterial({
    glslVersion: GLSL3, depthTest: false, depthWrite: false, toneMapped: false, uniforms,
    vertexShader: `out vec2 screen;
      void main() { screen = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader,
  });
  const quad = new Mesh(geometry, material);
  quad.frustumCulled = false;
  scene.add(quad);
  return scene;
}

const photoShader = `
  ${gradeShader}
  in vec2 screen;
  out vec4 outColor;
  uniform mat4 inverseLens;
  uniform mat4 viewToWorld;
  uniform sampler2D sky;
  uniform float heading;
  uniform float strength;
  void main() {
    vec4 p = inverseLens * vec4(screen * 2.0 - 1.0, 1.0, 1.0);
    vec3 world = normalize(mat3(viewToWorld) * p.xyz);
    float u = 0.5 - (atan(-world.z, world.x) + heading) / 6.28318530718;
    float v = 0.5 + asin(clamp(world.y, -1.0, 1.0)) / 3.14159265359;
    outColor = vec4(displayLinear(texture(sky, vec2(u, v)).rgb * strength), 1.0);
  }`;

const displayShader = `
  in vec2 screen;
  out vec4 outColor;
  uniform sampler2D frame;
  void main() {
    vec3 display = max(texture(frame, screen).rgb, vec3(0.0));
    vec3 srgb = mix(12.92 * display, 1.055 * pow(display, vec3(1.0 / 2.4)) - 0.055,
      greaterThan(display, vec3(0.0031308)));
    outColor = vec4(srgb, 1.0);
  }`;

function captureSunDepth(renderer, model, direction) {
  const extent = 106;
  const size = Math.min(4096, renderer.capabilities.maxTextureSize);
  const center = new Vector3(5, 5, -10);
  const camera = new OrthographicCamera(-extent / 2, extent / 2, extent / 2, -extent / 2, 3, 213);
  camera.position.copy(center).addScaledVector(direction, 105);
  camera.lookAt(center);
  camera.updateMatrixWorld();
  const target = new WebGLRenderTarget(size, size, { depthTexture: new DepthTexture(size, size, UnsignedIntType) });
  const depthMaterial = new MeshDepthMaterial({ side: DoubleSide, colorWrite: false });
  model.overrideMaterial = depthMaterial;
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(model, camera);
  renderer.setRenderTarget(null);
  model.overrideMaterial = null;
  depthMaterial.dispose();
  const clipToTexture = new Matrix4().set(
    0.5, 0, 0, 0.5,
    0, 0.5, 0, 0.5,
    0, 0, 0.5, 0.5,
    0, 0, 0, 1,
  );
  return {
    sunDepth: uniform(target.depthTexture),
    shadowMatrix: uniform(clipToTexture.multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse)),
    shadowSize: uniform(new Vector2(size, size)),
    shadowScale: uniform(new Vector2(extent, camera.far - camera.near)),
  };
}

async function loadScene(renderer, references, onProgress) {
  const images = new TextureLoader();
  const scan = async (name, { color = false, repeat = true } = {}) => {
    const texture = await images.loadAsync(asset(name));
    texture.colorSpace = color ? SRGBColorSpace : NoColorSpace;
    texture.wrapS = texture.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    return texture;
  };
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const exr = (name) => new EXRLoader().loadAsync(asset(name));
  const bakedTexture = (url) => images.loadAsync(url).then(prepareBakedTexture);
  const orbit = response('baked-views.json').then((result) => result.json()).then(async (specs) => ({
    cameras: specs.map(orbitCamera), plates: await Promise.all(specs.map(({ url }) => bakedTexture(asset(url)))),
  }));
  const [info, gltf, photo, displayData, ground, detail, probeInfo, probeData, barkColor, barkHeight, floorColor, floorHeight,
    venation, woodCombined, woodBaseColor, groundCombined, groundDetailCombined, authoredPlates, orbitViews] = await Promise.all([
    response('scene.json').then((result) => result.json()),
    loader.loadAsync(asset('banyan.glb'), onProgress),
    new HDRLoader().loadAsync(asset('sky.hdr')),
    response('agx.bin').then((result) => result.arrayBuffer()),
    exr('ground-light.exr'), exr('ground-detail.exr'),
    response('probes.json').then((result) => result.json()),
    response('probes.pack').then((result) => new Response(result.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()),
    scan('bark.jpg', { color: true }), scan('bark-relief.png'),
    scan('floor.jpg', { color: true }), scan('floor-relief.png'), scan('venation.png', { repeat: false }),
    exr('wood-combined.exr'), exr('wood-base-color.exr'), exr('ground-light-combined.exr'), exr('ground-detail-combined.exr'),
    Promise.all(references.map(bakedTexture)), orbit,
  ]);
  photo.wrapS = RepeatWrapping;
  for (const texture of [woodCombined, woodBaseColor]) texture.minFilter = texture.magFilter = NearestFilter;
  if (woodCombined.image.width * woodCombined.image.height < info.woodCombinedVertices) throw new Error('The wood bake is incomplete');
  if (woodCombined.image.width !== woodBaseColor.image.width || woodCombined.image.height !== woodBaseColor.image.height) {
    throw new Error('The wood bakes use different atlas dimensions');
  }
  for (const texture of [ground, detail, groundCombined, groundDetailCombined]) {
    texture.generateMipmaps = true;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }
  const { display, sun } = info;
  const [x, y, z] = probeInfo.dims;
  if (probeData.byteLength !== x * y * z * 6 * 4) throw new Error('The directional probe data is incomplete');
  const lut = volume(new Uint16Array(displayData), [display.size, display.size, display.size], HalfFloatType);
  const grade = {
    gradeLut: uniform(lut), gradeSize: uniform(display.size), gradeLogMin: uniform(display.logMin),
    gradeLogMax: uniform(display.logMax), gradeExposure: uniform(2 ** display.exposure),
  };
  const lighting = {
    ...grade,
    useBakes: uniform(true),
    sunDirection: uniform(asVector(sun.direction).normalize()),
    sunColor: uniform(asVector(sun.color).multiplyScalar(sun.energy)),
    sunRadius: uniform(Math.tan(sun.angle / 2)),
    barkColor: uniform(barkColor), barkHeight: uniform(barkHeight),
    floorColor: uniform(floorColor), floorHeight: uniform(floorHeight), venation: uniform(venation),
    groundLight: uniform(ground), groundDetail: uniform(detail),
    woodCombined: uniform(woodCombined), woodBaseColor: uniform(woodBaseColor), groundCombined: uniform(groundCombined),
    groundDetailCombined: uniform(groundDetailCombined), probes: uniform(volume(new Uint8Array(probeData), [x * 3, y, z * 2])),
    probeMin: uniform(asVector(probeInfo.min)), probeMax: uniform(asVector(probeInfo.max)),
    probeDims: uniform(asVector(probeInfo.dims)), probeRange: uniform(probeInfo.range),
    openLight: uniform(probeInfo.open.map(asVector)),
  };
  const model = new Scene();
  model.add(gltf.scene);
  const cameras = info.cameras.map(({ name }) => {
    const camera = gltf.cameras.find((candidate) => candidate.name === name);
    if (!camera) throw new Error(`Missing camera ${name}`);
    return camera;
  });
  const plates = [...authoredPlates, ...orbitViews.plates];
  const projection = bakedProjections(renderer, model, [...cameras, ...orbitViews.cameras], plates);
  const shadow = captureSunDepth(renderer, model, lighting.sunDirection.value);
  applyMaterials(model, info.looks, { ...lighting, ...shadow, ...projection }, plates.length);
  return { info, model, cameras, photo, grade, authoredPlates, useBakes: lighting.useBakes };
}

export async function createViewer(canvas, stage, references, onProgress) {
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  const gl = renderer.getContext();
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
    renderer.dispose();
    throw new Error('HDR render targets are unavailable');
  }
  renderer.autoClear = false;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.toneMappingExposure = 1;
  const { info, model, cameras, photo, grade, authoredPlates, useBakes } = await loadScene(renderer, references, onProgress);
  const camera = new PerspectiveCamera();
  const controls = new OrbitControls(camera, canvas);
  controls.minDistance = 2.5;
  controls.maxDistance = 145;
  controls.maxPolarAngle = 1.76;
  controls.zoomSpeed = 0.85;
  controls.rotateSpeed = 0.55;

  const sampleCounts = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
  const target = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    samples: sampleCounts?.find((count) => count <= 4) ?? 0,
  });
  const sky = fullscreenPass(photoShader, {
    ...grade,
    inverseLens: uniform(camera.projectionMatrixInverse), viewToWorld: uniform(camera.matrixWorld), sky: uniform(photo),
    heading: uniform(info.sky.rotation), strength: uniform(info.sky.strength),
  });
  const present = fullscreenPass(displayShader, { frame: uniform(target.texture) });
  const fullscreen = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  fullscreen.position.z = 1;
  const still = bakedFrame(authoredPlates);
  const frameAspect = cameras[0].aspect;
  const pixels = new Vector2();
  let frameId = 0;
  let fixedShot = null;

  function render() {
    frameId = 0;
    const exact = useBakes.value && fixedShot !== null;
    if (exact) {
      // Use the original subpixel coverage at the bookmarked camera positions.
      still.material.map = authoredPlates[fixedShot];
      renderer.render(still.frame, fullscreen);
    } else {
      camera.updateMatrixWorld();
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(sky, fullscreen);
      renderer.render(model, camera);
      renderer.setRenderTarget(null);
      renderer.render(present, fullscreen);
    }
    canvas.dispatchEvent(new CustomEvent('scene-frame', { detail: { exact, baked: useBakes.value } }));
  }

  function invalidate() {
    if (!frameId) frameId = requestAnimationFrame(render);
  }

  function resize() {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio, 2);
    const bufferWidth = Math.floor(width * ratio);
    const bufferHeight = Math.floor(height * ratio);
    if (target.width === bufferWidth && target.height === bufferHeight) return;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    renderer.getDrawingBufferSize(pixels);
    target.setSize(pixels.x, pixels.y);
    camera.aspect = width / height;
    // Match object-fit: cover for the baked frames and the orbit camera.
    const verticalScale = Math.max(1, camera.aspect / frameAspect);
    still.quad.scale.set(Math.max(1, frameAspect / camera.aspect), verticalScale, 1);
    camera.zoom = verticalScale;
    camera.updateProjectionMatrix();
    invalidate();
  }

  function selectView(index) {
    const shot = info.cameras[index];
    const source = cameras[index];
    camera.position.copy(source.position);
    camera.quaternion.copy(source.quaternion);
    camera.fov = source.fov;
    camera.near = source.near;
    camera.far = source.far;
    camera.updateProjectionMatrix();
    controls.target.set(...shot.target);
    controls.update();
    fixedShot = index;
    invalidate();
  }

  controls.addEventListener('change', () => {
    fixedShot = null;
    invalidate();
  });
  new ResizeObserver(resize).observe(stage);
  resize();
  return { selectView, setBakedLighting(value) { useBakes.value = value; invalidate(); } };
}
