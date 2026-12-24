/** Matière commune du feu : palette en aplats, bruit 3D et particules. */
import { Shape, type Style } from '../particles';
import { hdr } from '../shared';

export const NOISE3 = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1130, 0.1379));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0, 1);
  return mix(
    mix(mix(hash31(i), hash31(i + e.yxx), f.x), mix(hash31(i + e.xyx), hash31(i + e.yyx), f.x), f.y),
    mix(mix(hash31(i + e.xxy), hash31(i + e.yxy), f.x), mix(hash31(i + e.xyy), hash31(i + e.yyy), f.x), f.y),
    f.z);
}
`;

/** Couleur d'une flamme selon sa chaleur (0 à 1), en paliers nets : style dessiné. */
export const FLAME = /* glsl */ `
vec3 flame(float heat) {
  vec3 c = mix(vec3(0.42, 0.018, 0.008), vec3(0.95, 0.10, 0.012), smoothstep(0.08, 0.16, heat));
  c = mix(c, vec3(1.25, 0.26, 0.02), smoothstep(0.3, 0.4, heat));
  c = mix(c, vec3(1.5, 0.56, 0.055), smoothstep(0.58, 0.68, heat));
  return mix(c, vec3(1.9, 1.15, 0.32), smoothstep(0.86, 0.97, heat));
}
`;

export const FIRE_EMBER: Style = {
  shape: Shape.Spark,
  color: hdr('#ff7a22', 5),
  life: 0.75,
  size: [0.022, 0.006],
  gravity: 2.5,
  drag: 2.4,
  stretch: 0.03,
};
/** Braises lentes qui montent en flottant. */
export const FIRE_FLOAT: Style = {
  shape: Shape.Glow,
  color: hdr('#ff7422', 3.5),
  life: 1.5,
  size: [0.035, 0.01],
  gravity: -0.9,
  drag: 1.2,
};
export const FIRE_FLAME: Style = {
  shape: Shape.Flame,
  color: hdr('#ff5a14', 1.5),
  opacity: 0.7,
  life: 0.5,
  size: [0.14, 0.3],
  gravity: -3.5,
  drag: 2,
};
export const FIRE_SMOKE: Style = {
  shape: Shape.Smoke,
  color: hdr('#4a3a3c', 0.5),
  opacity: 0.4,
  life: 1.3,
  size: [0.25, 0.7],
  gravity: -0.8,
  drag: 1.5,
};
