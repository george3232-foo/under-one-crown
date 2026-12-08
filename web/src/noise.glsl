// The source material uses normalized 3D Perlin FBM. Bob Jenkins' public-domain
// lookup3 hash gives the same lattice gradients as the Blender noise texture.
uvec4 rotateBits(uvec4 v, uint n) { return (v << n) | (v >> (32u - n)); }

uvec4 gradients(uvec4 x, uvec4 y, uvec4 z) {
  const uint seed = 0xdeadbeefu + 25u;
  uvec4 a = x + seed, b = y + seed, c = z + seed;
  c = (c ^ b) - rotateBits(b, 14u);
  a = (a ^ c) - rotateBits(c, 11u);
  b = (b ^ a) - rotateBits(a, 25u);
  c = (c ^ b) - rotateBits(b, 16u);
  a = (a ^ c) - rotateBits(c, 4u);
  b = (b ^ a) - rotateBits(a, 14u);
  return ((c ^ b) - rotateBits(b, 24u)) & 15u;
}

vec4 grainDot(uvec4 h, vec4 x, vec4 y, vec4 z) {
  vec4 u = mix(y, x, lessThan(h, uvec4(8u)));
  vec4 v = mix(z, x, equal(h & 13u, uvec4(12u)));
  v = mix(v, y, lessThan(h, uvec4(4u)));
  return u * (1.0 - 2.0 * vec4(h & 1u)) + v * (1.0 - vec4(h & 2u));
}

float perlin(vec3 p) {
  vec3 base = floor(p);
  uvec3 cell = uvec3(ivec3(base));
  vec3 f = p - base;
  vec3 fade = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  uvec4 x = cell.x + uvec4(0u, 1u, 0u, 1u);
  uvec4 y = cell.y + uvec4(0u, 0u, 1u, 1u);
  vec4 dx = f.x - vec4(0, 1, 0, 1);
  vec4 dy = f.y - vec4(0, 0, 1, 1);
  vec4 nearZ = grainDot(gradients(x, y, uvec4(cell.z)), dx, dy, vec4(f.z));
  vec4 farZ = grainDot(gradients(x, y, uvec4(cell.z + 1u)), dx, dy, vec4(f.z - 1.0));
  vec4 blend = mix(nearZ, farZ, fade.z);
  vec2 across = mix(blend.xz, blend.yw, fade.x);
  return 0.982 * mix(across.x, across.y, fade.y);
}

float fbm(vec3 p, float detail, float roughness) {
  float footprint = max(length(dFdx(p)), length(dFdy(p)));
  float amp = 1.0, total = 0.0, weight = 0.0;
  for (int i = 0; i <= 4; ++i) {
    float blend = clamp(detail + 1.0 - float(i), 0.0, 1.0);
    if (blend <= 0.0) break;
    weight += amp * blend;
    // Band-limit the smallest grains to keep camera motion stable at a distance.
    if (footprint < 1.35) {
      total += perlin(p) * amp * blend * (1.0 - smoothstep(0.60, 1.35, footprint));
    }
    p *= 2.0;
    footprint *= 2.0;
    amp *= roughness;
  }
  return 0.5 + 0.5 * total / weight;
}
