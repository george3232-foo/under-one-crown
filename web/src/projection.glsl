uniform sampler2D projectionColor;
uniform sampler2D projectionDepth;
uniform mat4 projectionClip[BAKED_VIEW_COUNT];
uniform vec4 projectionRect[BAKED_VIEW_COUNT];
uniform vec2 projectionPlanes[BAKED_VIEW_COUNT];
uniform vec3 projectionOrigin[BAKED_VIEW_COUNT];

vec3 projectedColor(vec3 fallback, vec3 point, vec3 normal, vec3 eye) {
  vec3 total = vec3(0.0);
  float weights = 0.0;
  float coverage = 0.0;
  for (int i = 0; i < BAKED_VIEW_COUNT; ++i) {
    vec2 range = projectionPlanes[i];
    vec4 clip = projectionClip[i] * vec4(point, 1.0);
    if (clip.w < range.x || clip.w > range.y) continue;
    vec2 uv = 0.5 + 0.5 * clip.xy / clip.w;
    vec2 edge = min(uv, 1.0 - uv);
    float margin = smoothstep(0.003, 0.042, min(edge.x, edge.y));
    if (margin == 0.0) continue;

    vec3 fromSurface = normalize(projectionOrigin[i] - point);
    float facing = smoothstep(-0.05, 0.33, dot(normal, fromSurface));
    float similarity = smoothstep(0.15, 0.91, dot(eye, fromSurface));
    float confidence = facing * margin * similarity;
    if (confidence < 0.001) continue;

    vec4 rect = projectionRect[i];
    vec2 sampleUV = rect.xy + uv * rect.zw;
    float tolerance = 0.016 + clip.w * 0.0018;
    vec2 texel = sampleUV * vec2(textureSize(projectionDepth, 0)) - 0.5;
    ivec2 base = ivec2(floor(texel));
    vec2 fraction = fract(texel);
    vec3 color = vec3(0.0);
    float samples = 0.0;
    // Filter only texels belonging to the surface. Ordinary bilinear filtering
    // can otherwise copy a sliver of an overlapping root onto a branch behind it.
    for (int j = 0; j < 4; ++j) {
      ivec2 delta = ivec2(j & 1, j >> 1);
      vec2 bilinear = mix(1.0 - fraction, fraction, vec2(delta));
      float depth = texelFetch(projectionDepth, base + delta, 0).r;
      float sourceDistance = range.x * range.y / (range.y - depth * (range.y - range.x));
      float visible = 1.0 - smoothstep(tolerance, 2.0 * tolerance, abs(clip.w - sourceDistance));
      float contribution = bilinear.x * bilinear.y * visible;
      color += texelFetch(projectionColor, base + delta, 0).rgb * contribution;
      samples += contribution;
    }
    confidence *= samples;
    if (confidence < 0.001) continue;
    float weight = confidence * confidence * confidence;
    // All source images already include the Blender view transform and exposure.
    total += color * (weight / samples);
    weights += weight;
    coverage = max(coverage, confidence);
  }
  if (weights < 0.00001) return fallback;
  return mix(fallback, total / weights, min(coverage * 1.13, 1.0));
}
