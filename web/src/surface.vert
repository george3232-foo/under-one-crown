#if defined(BARK) || defined(TWIG)
  in vec3 _bark_flow;
  out vec3 vFlow;
#endif
#ifdef BARK
  in float _bark_join;
  out float vJoin;
#endif
#ifdef FLOOR
  in float _green_cover;
  out float vCover;
#endif
#ifdef GRASS
  in float _blade_grade;
  out float vGrade;
#endif
#ifdef LEAF
  out vec2 vBladeUV;
#endif
#ifdef GROVE
  uniform vec3 localMin;
  uniform vec3 localSize;
  out vec3 vGenerated;
#endif
#ifdef COMBINED_WOOD
  in float _combined_vertex;
  uniform bool useBakes;
  uniform sampler2D woodCombined;
  uniform sampler2D woodBaseColor;
  out vec3 vCombined;
  out vec3 vBakedBaseColor;
#endif

out vec3 vWorld;
out vec3 vNormal;
out vec3 vLocal;

void main() {
  vec4 point = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    point = instanceMatrix * point;
    mat3 axes = mat3(instanceMatrix);
    n /= vec3(dot(axes[0], axes[0]), dot(axes[1], axes[1]), dot(axes[2], axes[2]));
    n = axes * n;
  #endif
  vWorld = (modelMatrix * point).xyz;
  vNormal = mat3(modelMatrix) * n;
  vLocal = vec3(position.x, -position.z, position.y);
  #if defined(BARK) || defined(TWIG)
    vFlow = _bark_flow;
  #endif
  #ifdef BARK
    vJoin = _bark_join;
  #endif
  #ifdef FLOOR
    vCover = _green_cover;
  #endif
  #ifdef GRASS
    vGrade = _blade_grade;
  #endif
  #ifdef LEAF
    vBladeUV = vec2(uv.x, 1.0 - uv.y);
  #endif
  #ifdef GROVE
    vec3 p = (position - localMin) / localSize;
    vGenerated = vec3(p.x, 1.0 - p.z, p.y);
  #endif
  #ifdef COMBINED_WOOD
    if (useBakes) {
      int index = int(_combined_vertex);
      int width = textureSize(woodCombined, 0).x;
      ivec2 texel = ivec2(index % width, index / width);
      vCombined = texelFetch(woodCombined, texel, 0).rgb;
      vBakedBaseColor = texelFetch(woodBaseColor, texel, 0).rgb;
    }
  #endif
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
