import { Box3, DoubleSide, FrontSide, GLSL3, ShaderMaterial, Vector3 } from 'three';
import vertexShader from './surface.vert?raw';
import fragmentShader from './surface.frag?raw';
import noise from './noise.glsl?raw';
import grade from './grade.glsl?raw';
import projection from './projection.glsl?raw';

const rampsByMaterial = {
  solid: [],
  bark: [
    ['barkAge', 'Weathered grey-brown'],
    ['lichenColor', 'Pale mineral tint'],
    ['lichenMask', 'Sparse lichen', true],
    ['mossMask', 'Patchy basal moss', true],
    ['barkRoughness', 'Mixed dry and sheltered bark', true],
  ],
  twig: [['twigColor', 'Weathered cambium'], ['twigRoughness', 'Dryness', true]],
  floor: [
    ['soilColor', 'Ochre clay and litter'],
    ['grassColor', 'Understory cover'],
    ['soilRoughness', 'Ground roughness', true],
  ],
  grass: [['bladeColor', 'Colour from base to tip']],
  leaf: [
    ['leafFront', 'Cuticle and mesophyll'],
    ['leafBack', 'Paler back of leaf'],
    ['leafRoughness', 'Broken-up cuticle', true],
  ],
  grove: [['groveColor', 'Muted greens in depth']],
};

function colorRamp(name, stops, grayscale) {
  const number = (value) => value.toFixed(9);
  const color = (stop) => grayscale ? number(stop[1]) : `vec3(${stop.slice(1).map(number).join(', ')})`;
  const spans = stops.slice(1).map((stop, index) => {
    const prior = stops[index];
    const interpolation = `smoothstep(${number(prior[0])}, ${number(stop[0])}, x)`;
    const result = `return mix(${color(prior)}, ${color(stop)}, ${interpolation});`;
    return index === stops.length - 2 ? result : `if (x < ${number(stop[0])}) ${result}`;
  });
  return `${grayscale ? 'float' : 'vec3'} ${name}(float x) { ${spans.join('\n')} }`;
}

export function applyMaterials(model, looks, lighting, viewCount) {
  const materials = new Map();
  const stockMaterials = new Set();
  model.traverse((mesh) => {
    if (!mesh.isMesh) return;
    stockMaterials.add(mesh.material);
    const name = mesh.material.name;
    const look = looks[name];
    if (!look) throw new Error(`Missing material settings for ${name}`);
    const { kind, color, roughness, specular, coat, ramps } = look;
    const geometry = mesh.geometry;
    const local = kind === 'grove' ? geometry.uuid : '';
    const combinedWood = geometry.hasAttribute('_combined_vertex');
    const key = `${name}:${local}:${combinedWood}`;
    let material = materials.get(key);
    if (!material) {
      const uniforms = {
        ...lighting,
        baseColor: { value: new Vector3(...color) },
        baseRoughness: { value: roughness },
        specular: { value: specular },
        coat: { value: coat },
      };
      if (kind === 'leaf') {
        for (const attr of ['veinColor', 'backlightColor']) uniforms[attr] = { value: new Vector3(...look[attr]) };
        for (const attr of ['veinAmount', 'backlightTint', 'leafRelief']) uniforms[attr] = { value: look[attr] };
      }
      if (kind === 'leaf' || kind === 'grove') uniforms.translucency = { value: look.translucency };
      if (kind === 'grove') {
        const box = new Box3().setFromBufferAttribute(geometry.getAttribute('position'));
        uniforms.localMin = { value: box.min };
        uniforms.localSize = { value: box.getSize(new Vector3()) };
      }
      const glslRamps = rampsByMaterial[kind].map(([label, source, isFloat]) => colorRamp(label, ramps[source], isFloat));
      material = new ShaderMaterial({
        name, uniforms, vertexShader, glslVersion: GLSL3, toneMapped: false,
        side: mesh.material.side === DoubleSide ? DoubleSide : FrontSide,
        defines: { [kind.toUpperCase()]: 1, BAKED_VIEW_COUNT: viewCount, ...(combinedWood ? { COMBINED_WOOD: 1 } : {}) },
        fragmentShader: fragmentShader.replace('/* NOISE */', noise).replace('/* RAMPS */', glslRamps.join('\n'))
          .replace('/* GRADE */', grade).replace('/* PROJECTION */', projection),
      });
      material.defaultAttributeValues._bark_flow = [0, 0, 0];
      material.defaultAttributeValues._bark_join = [0];
      materials.set(key, material);
    }
    mesh.material = material;
    if (mesh.isInstancedMesh) mesh.computeBoundingBox();
  });
  const textures = new Set();
  for (const material of stockMaterials) {
    if (material.map) textures.add(material.map);
    material.dispose();
  }
  for (const texture of textures) {
    texture.source.data?.close?.();
    texture.dispose();
  }
}
