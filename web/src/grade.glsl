precision highp sampler3D;

uniform sampler3D gradeLut;
uniform float gradeSize;
uniform float gradeLogMin;
uniform float gradeLogMax;
uniform float gradeExposure;

vec3 displayLinear(vec3 radiance) {
  vec3 scene = max(radiance * gradeExposure, vec3(0.000001));
  vec3 lookup = clamp((log2(scene) - gradeLogMin) / (gradeLogMax - gradeLogMin), 0.0, 1.0);
  vec3 srgb = texture(gradeLut, (lookup * (gradeSize - 1.0) + 0.5) / gradeSize).rgb;
  vec3 low = srgb / 12.92;
  vec3 high = pow((srgb + 0.055) / 1.055, vec3(2.4));
  return mix(low, high, greaterThan(srgb, vec3(0.04045)));
}
