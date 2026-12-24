/** Morceaux de shader partagés par le décor et les cibles. */

export const NOISE = /* glsl */ `
float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x),
             mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x),
        mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x),
        mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;

/** Traits antialiasés et runes anguleuses (une hampe, deux ou trois branches). */
export const RUNES = /* glsl */ `
float segment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
/** Couverture d'un trait de demi-largeur w ; s'estompe au loin au lieu de scintiller. */
float stroke(float d, float w) {
  float px = max(fwidth(d), 1e-5);
  return clamp((w - d) / px + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / px);
}
/** Distance à la rune numéro n ; uv dans [-0.5, 0.5], hauteur utile 0.8. */
float rune(vec2 uv, float n) {
  float x = (hash1(n + 0.3) - 0.5) * 0.3;
  float d = segment(uv, vec2(x, -0.4), vec2(x, 0.4));
  float side = hash1(n + 1.7) > 0.5 ? 1.0 : -1.0;
  float y1 = mix(0.05, 0.4, hash1(n + 2.9));
  float y2 = mix(-0.3, 0.05, hash1(n + 4.1));
  d = min(d, segment(uv, vec2(x, y1), vec2(x + side * 0.26, y1 - 0.24)));
  float side2 = hash1(n + 5.3) > 0.4 ? side : -side;
  d = min(d, segment(uv, vec2(x, y2), vec2(x + side2 * 0.26, y2 + (hash1(n + 6.1) > 0.5 ? 0.22 : -0.2))));
  return d;
}
`;
