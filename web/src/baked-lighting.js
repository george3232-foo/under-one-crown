import {
  CanvasTexture, ClampToEdgeWrapping, DepthTexture, DoubleSide, FrontSide, LinearFilter, Matrix4, Mesh, MeshBasicMaterial,
  MeshDepthMaterial, PerspectiveCamera, PlaneGeometry, Scene, SRGBColorSpace, UnsignedIntType,
  Vector2, Vector4, WebGLRenderTarget,
} from 'three';

// The source PNGs are display-ready AgX. White, unlit materials preserve that grade.
export function bakedMaterial(map, side = DoubleSide) {
  return new MeshBasicMaterial({
    map, side, color: 0xffffff, toneMapped: false, fog: false,
    transparent: false, opacity: 1, alphaTest: 0, vertexColors: false,
    lightMap: null, aoMap: null, envMap: null,
  });
}

export function prepareBakedTexture(texture) {
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = true;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

export function orbitCamera(spec) {
  const camera = new PerspectiveCamera(spec.fov, spec.aspect, spec.near, spec.far);
  camera.position.fromArray(spec.position);
  camera.quaternion.fromArray(spec.quaternion);
  return camera;
}

export function bakedFrame(plates) {
  const material = bakedMaterial(plates[0], FrontSide);
  material.depthTest = false;
  material.depthWrite = false;
  const frame = new Scene();
  const quad = new Mesh(new PlaneGeometry(2, 2), material);
  frame.add(quad);
  return { frame, material, quad };
}

export function bakedProjections(renderer, model, cameras, plates) {
  const columns = 2;
  const rows = Math.ceil(plates.length / columns);
  const widest = Math.max(...plates.map((p) => p.image.width));
  const tallest = Math.max(...plates.map((p) => p.image.height));
  const glLimit = renderer.capabilities.maxTextureSize;
  const scale = Math.min(1, glLimit / (columns * widest), glLimit / (rows * tallest));
  const tileWidth = Math.floor(widest * scale);
  const tileHeight = Math.floor(tallest * scale);
  const width = tileWidth * columns;
  const height = tileHeight * rows;
  const atlas = document.createElement('canvas');
  atlas.width = width;
  atlas.height = height;
  const context = atlas.getContext('2d');
  if (!context) throw new Error('Could not allocate the Cycles projection atlas');
  context.imageSmoothingQuality = 'high';

  const depth = new WebGLRenderTarget(width, height, { depthTexture: new DepthTexture(width, height, UnsignedIntType) });
  const depthMaterial = new MeshDepthMaterial({ side: DoubleSide, colorWrite: false });
  const matrices = [], rects = [], clipping = [], origins = [];
  model.overrideMaterial = depthMaterial;
  try {
    renderer.setRenderTarget(depth);
    renderer.clear();
    depth.scissorTest = true;
    for (const [i, plate] of plates.entries()) {
      const x = (i % columns) * tileWidth;
      const y = Math.floor(i / columns) * tileHeight;
      const w = Math.floor(plate.image.width * scale);
      const h = Math.floor(plate.image.height * scale);
      context.drawImage(plate.image, x, height - y - h, w, h);

      const camera = cameras[i];
      camera.updateWorldMatrix(true, false);
      matrices.push(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      clipping.push(new Vector2(camera.near, camera.far));
      origins.push(camera.position);
      rects.push(new Vector4(x / width, y / height, w / width, h / height));
      depth.viewport.set(x, y, w, h);
      depth.scissor.copy(depth.viewport);
      renderer.setRenderTarget(depth);
      renderer.render(model, camera);
    }
  } finally {
    model.overrideMaterial = null;
    renderer.setRenderTarget(null);
    depthMaterial.dispose();
  }

  return {
    projectionColor: { value: prepareBakedTexture(new CanvasTexture(atlas)) },
    projectionDepth: { value: depth.depthTexture },
    projectionClip: { value: matrices },
    projectionRect: { value: rects },
    projectionPlanes: { value: clipping },
    projectionOrigin: { value: origins },
  };
}
