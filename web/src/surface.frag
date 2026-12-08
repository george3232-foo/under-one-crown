precision highp sampler3D;

in vec3 vWorld;
in vec3 vNormal;
in vec3 vLocal;
out vec4 outColor;

uniform vec3 baseColor;
uniform float baseRoughness;
uniform float specular;
uniform float coat;
uniform vec3 sunDirection;
uniform vec3 sunColor;
uniform float sunRadius;
uniform mat4 shadowMatrix;
uniform sampler2D sunDepth;
uniform vec2 shadowSize;
uniform vec2 shadowScale;
uniform sampler2D groundLight;
uniform sampler2D groundDetail;
uniform sampler3D probes;
uniform vec3 probeMin;
uniform vec3 probeMax;
uniform vec3 probeDims;
uniform float probeRange;
uniform vec3 openLight[6];
uniform bool useBakes;
#ifdef COMBINED_WOOD
  in vec3 vCombined;
  in vec3 vBakedBaseColor;
#endif

#if defined(BARK) || defined(TWIG)
  in vec3 vFlow;
#endif
#ifdef BARK
  in float vJoin;
  uniform sampler2D barkColor;
  uniform sampler2D barkHeight;
#endif
#ifdef FLOOR
  in float vCover;
  uniform sampler2D floorColor;
  uniform sampler2D floorHeight;
  uniform sampler2D groundCombined;
  uniform sampler2D groundDetailCombined;
#endif
#ifdef GRASS
  in float vGrade;
#endif
#ifdef LEAF
  in vec2 vBladeUV;
  uniform sampler2D venation;
  uniform vec3 veinColor;
  uniform vec3 backlightColor;
  uniform float veinAmount;
  uniform float backlightTint;
  uniform float leafRelief;
#endif
#ifdef GROVE
  in vec3 vGenerated;
#endif
#if defined(LEAF) || defined(GROVE)
  uniform float translucency;
#endif

/* NOISE */
/* RAMPS */
/* GRADE */
/* PROJECTION */

const float INV_PI = 0.31830988618;
const vec2 disk[8] = vec2[8](vec2(-0.51, 0.21), vec2(0.32, 0.16), vec2(-0.87, -0.39), vec2(0.13, -0.56),
                            vec2(0.91, 0.43), vec2(-0.20, 0.87), vec2(0.62, -0.72), vec2(-0.43, -0.90));

vec3 perturb(vec3 normal, float height, float strength) {
  vec3 dx = dFdx(vWorld), dy = dFdy(vWorld);
  vec3 u = cross(dy, normal), v = cross(normal, dx);
  float determinant = dot(dx, u);
  if (abs(determinant) < 1e-10) return normal;
  vec3 slope = (dFdx(height) * u + dFdy(height) * v) / determinant;
  return normalize(normal - strength * slope);
}

float reliefValue(vec2 channels) {
  return dot(channels, vec2(65280.0, 255.0)) / 65535.0;
}

float sunlight(vec3 point, vec3 normal) {
  float ndl = abs(dot(normal, sunDirection));
  // Both sides of a blade see the same blocker, so bias toward the source.
  vec3 offset = sign(dot(normal, sunDirection)) * normal * mix(0.019, 0.005, ndl) + sunDirection * 0.007;
  vec3 p = (shadowMatrix * vec4(point + offset, 1.0)).xyz;
  if (any(lessThan(p, vec3(0.002))) || any(greaterThan(p, vec3(0.998)))) return 1.0;

  float blocker = 0.0, count = 0.0;
  float center = texture(sunDepth, p.xy).r;
  if (center < p.z) { blocker += center; count += 1.0; }
  for (int i = 0; i < 4; ++i) {
    float depth = texture(sunDepth, p.xy + disk[i * 2] * 4.0 / shadowSize).r;
    if (depth < p.z) { blocker += depth; count += 1.0; }
  }
  if (count == 0.0) return 1.0;

  float gap = (p.z - blocker / count) * shadowScale.y;
  float radius = clamp(gap * sunRadius / shadowScale.x, 1.2 / shadowSize.x, 0.006);
  float visible = step(p.z, center);
  for (int i = 0; i < 8; ++i) visible += step(p.z, texture(sunDepth, p.xy + disk[i] * radius).r);
  return visible / 9.0;
}

vec3 irradianceLobe(vec3 grid, int lobe) {
  float axis = float(lobe);
  vec3 offset = vec3(mod(axis, 3.0) * probeDims.x, 0.0, floor(axis / 3.0) * probeDims.z);
  vec3 size = probeDims * vec3(3.0, 1.0, 2.0);
  vec3 value = texture(probes, (grid + offset + 0.5) / size).rgb;
  return value * value * probeRange;
}

vec3 ambient(vec3 point, vec3 normal) {
  vec3 t = (point - probeMin) / (probeMax - probeMin);
  vec3 grid = clamp(t, 0.0, 1.0) * (probeDims - 1.0);
  vec3 margin = min(t, 1.0 - t);
  float fade = smoothstep(0.0, 0.055, min(margin.x, min(margin.y, margin.z)));
  int x = normal.x < 0.0 ? 1 : 0;
  int y = normal.y < 0.0 ? 3 : 2;
  int z = normal.z < 0.0 ? 5 : 4;
  vec3 n = normal * normal;
  vec3 incident = openLight[x] * n.x + openLight[y] * n.y + openLight[z] * n.z;
  if (fade <= 0.0) return incident;
  vec3 shaded = irradianceLobe(grid, x) * n.x + irradianceLobe(grid, y) * n.y + irradianceLobe(grid, z) * n.z;
  return mix(incident, shaded, fade);
}

vec3 sunGgx(vec3 n, vec3 v, float roughness, float f0) {
  vec3 h = normalize(sunDirection + v);
  float nl = max(dot(n, sunDirection), 0.0);
  float nv = max(dot(n, v), 0.0001);
  float nh = max(dot(n, h), 0.0);
  float hv = max(dot(h, v), 0.0);
  float alpha = max(roughness * roughness, 0.01);
  float a2 = alpha * alpha;
  float denominator = 1.0 + (a2 - 1.0) * nh * nh;
  float distribution = a2 * INV_PI / (denominator * denominator);
  float vis = 0.5 / max(nl * sqrt(a2 + (1.0 - a2) * nv * nv) + nv * sqrt(a2 + (1.0 - a2) * nl * nl), 0.001);
  float fresnel = f0 + (1.0 - f0) * pow(1.0 - hv, 5.0);
  return sunColor * min(distribution * vis * fresnel * nl, 2.0);
}

void main() {
  vec3 geometric = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 n = geometric;
  vec3 albedo = baseColor;
  float roughness = baseRoughness;

  #ifdef BARK
    float macro = fbm(0.79 * vLocal, 4.0, 0.57);
    float micro = fbm(28.0 * vLocal, 2.0, 0.57);
    float grain = fbm(vFlow * vec3(16.15, 16.15, 2.2325), 3.0, 0.64);
    float colonies = fbm(2.2 * vLocal, 4.0, 0.57);
    vec3 fiber = vFlow * vec3(1.46, 1.46, 1.29);
    vec2 a = vec2(fiber.y + 0.37, fiber.z), b = fiber.xz;
    vec2 rr = fiber.xy * fiber.xy;
    float weight = rr.y / max(rr.x + rr.y, 1e-8);
    float seam = 1.0 - clamp(vJoin, 0.0, 1.0);
    vec3 scan = mix(texture(barkColor, a).rgb, texture(barkColor, b).rgb, weight);
    float scanRelief = mix(reliefValue(texture(barkHeight, a).rg), reliefValue(texture(barkHeight, b).rg), weight);
    albedo = mix(barkAge(macro + 0.16 * grain), scan, 0.64 * seam);
    albedo = mix(albedo, lichenColor(micro), lichenMask(colonies + 0.36 * micro));
    float moss = clamp(0.66 - 0.33 * vLocal.z, 0.0, 1.0) * mossMask(colonies);
    albedo = mix(albedo, vec3(0.06301, 0.07036, 0.03820), moss);
    roughness = barkRoughness(micro);
    n = perturb(n, 0.004 * micro + 0.01462 * grain, 1.0);
    n = perturb(n, scanRelief, 0.02478 * seam);
  #endif
  #ifdef TWIG
    float grain = fbm(vFlow * vec3(9.8, 9.8, 2.646), 3.0, 0.57);
    albedo = twigColor(grain);
    roughness = twigRoughness(grain);
    n = perturb(n, grain, 0.00276);
  #endif
  #ifdef FLOOR
    float patchiness = fbm(vLocal * 1.43, 3.7, 0.57);
    float grit = fbm(vLocal * 39.0, 3.0, 0.57);
    float blend = patchiness + 0.40 * grit;
    vec2 a = vLocal.xy * 0.43, b = vLocal.xy * vec2(-0.29, 0.29);
    vec3 scan = mix(texture(floorColor, a).rgb, texture(floorColor, b).rgb, patchiness);
    vec3 dry = mix(soilColor(blend), scan, 0.77);
    vec3 clover = mix(grassColor(blend), scan, 0.28);
    albedo = mix(dry, clover, clamp(vCover * (0.72 + 0.52 * patchiness), 0.0, 1.0));
    roughness = soilRoughness(grit);
    n = perturb(n, 0.00405 * grit + 0.03479 * reliefValue(texture(floorHeight, a).rg), 1.0);
  #endif
  #ifdef GRASS
    albedo = bladeColor(vGrade);
  #endif
  #ifdef LEAF
    vec2 vein = texture(venation, vBladeUV).rg;
    albedo = gl_FrontFacing ? leafFront(vein.g) : leafBack(vein.g);
    albedo = mix(albedo, veinColor, vein.r * veinAmount);
    roughness = leafRoughness(vein.g);
    n = perturb(n, vein.r, leafRelief);
  #endif
  #ifdef GROVE
    albedo = groveColor(fbm(13.5 * vGenerated, 2.0, 0.57));
  #endif

  vec3 eye = normalize(cameraPosition - vWorld);
  float diffuseSun = max(dot(n, sunDirection), 0.0) * INV_PI;
  vec3 incident;
  float visible;
  #ifdef FLOOR
    vec2 bakeUV = vec2(vWorld.x + 58.0, 52.0 - vWorld.z) / 124.0;
    vec2 edge = min(bakeUV, 1.0 - bakeUV);
    float weight = smoothstep(0.0, 0.028, min(edge.x, edge.y));
    vec3 baked = texture(groundLight, clamp(bakeUV, 0.0, 1.0)).rgb;
    vec2 detailUV = vec2(vWorld.x + 21.0, 22.0 - vWorld.z) / 46.0;
    vec2 detailEdge = min(detailUV, 1.0 - detailUV);
    float nearWeight = smoothstep(0.015, 0.11, min(detailEdge.x, detailEdge.y));
    if (nearWeight > 0.0) baked = mix(baked, texture(groundDetail, detailUV).rgb, nearWeight);
    float skyLevel = openLight[2].g;
    float plainSun = max(0.005, max(dot(geometric, sunDirection), 0.0) * INV_PI);
    float bakedSun = clamp((baked.g - skyLevel * 0.56) / max(sunColor.g * plainSun, 0.01), 0.0, 1.0);
    visible = weight > 0.999 ? bakedSun : mix(sunlight(vWorld, geometric), bakedSun, weight);
    incident = baked + (diffuseSun - plainSun) * sunColor * bakedSun;
    if (weight < 0.999) {
      incident = mix(ambient(vWorld + geometric * 0.35, n) + sunColor * diffuseSun * visible, incident, weight);
    }
  #else
    visible = sunlight(vWorld, geometric);
    incident = ambient(vWorld + geometric * 0.24, n) + sunColor * diffuseSun * visible;
  #endif

  vec3 gloss = sunGgx(n, eye, roughness, 0.08 * specular);
  gloss += coat * sunGgx(geometric, eye, 0.42, 0.04);
  vec3 radiance = albedo * max(incident, vec3(0.0)) * (1.0 - 0.08 * specular) + visible * gloss;
  #if defined(LEAF) || defined(GROVE)
    vec3 transmitted = ambient(vWorld - geometric * 0.10, -geometric);
    transmitted += sunColor * INV_PI * max(-dot(geometric, sunDirection), 0.0) * visible;
    vec3 tint = albedo;
    #ifdef LEAF
      tint = mix(albedo, backlightColor, backlightTint);
    #endif
    radiance = mix(radiance, transmitted * tint, translucency);
  #endif
  if (useBakes) {
    #ifdef COMBINED_WOOD
      // The combined pass keeps the baked light and shadows. Restore scan detail
      // above the vertex bake's resolution by dividing out its filtered albedo.
      vec3 detailRatio = clamp(albedo / max(vBakedBaseColor, vec3(0.025)), 0.67, 1.49);
      radiance = vCombined * mix(vec3(1.0), detailRatio, 0.84);
    #endif
    #ifdef FLOOR
      vec3 groundColor = texture(groundCombined, clamp(bakeUV, 0.0, 1.0)).rgb;
      if (nearWeight > 0.0) groundColor = mix(groundColor, texture(groundDetailCombined, detailUV).rgb, nearWeight);
      float mip = mix(6.7, 4.7, nearWeight);
      vec3 coarseScan = mix(textureLod(floorColor, a, mip).rgb, textureLod(floorColor, b, mip).rgb, patchiness);
      float cover = clamp(vCover * (0.72 + 0.52 * patchiness), 0.0, 1.0);
      vec3 coarse = mix(mix(soilColor(blend), coarseScan, 0.77), mix(grassColor(blend), coarseScan, 0.28), cover);
      vec3 detailRatio = clamp(albedo / max(coarse, vec3(0.025)), 0.68, 1.45);
      radiance = mix(radiance, groundColor * mix(vec3(1.0), detailRatio, 0.9), weight);
    #endif
  }
  vec3 display = displayLinear(radiance);
  if (useBakes) display = projectedColor(display, vWorld, geometric, eye);
  outColor = vec4(display, 1.0);
}
