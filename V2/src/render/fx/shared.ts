/** Outils communs aux effets : horloge, couleurs HDR et bruit GLSL. */
import * as THREE from 'three';
import { ELEMENTS, type ElementId } from '../../sim/elements';

/** Horloge des effets, partagée par tous les shaders. */
export const fxTime = { value: 0 };

/** Couleur linéaire amplifiée : au-dessus de 1, elle alimente le halo. */
export const hdr = (color: string, k: number): THREE.Color =>
  new THREE.Color(color).multiplyScalar(k);

export const COLOR = Object.fromEntries(
  Object.values(ELEMENTS).map((e) => [e.id, new THREE.Color(e.color)]),
) as Record<ElementId, THREE.Color>;
export const CORE = Object.fromEntries(
  Object.values(ELEMENTS).map((e) => [e.id, new THREE.Color(e.core)]),
) as Record<ElementId, THREE.Color>;

export const rand = (min: number, max: number): number => min + Math.random() * (max - min);
export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const smooth = (a: number, b: number, v: number): number =>
  THREE.MathUtils.smoothstep(v, a, b);
/** Arrivée avec léger dépassement, pour ce qui jaillit. */
export const easeOutBack = (k: number): number => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;

export const NOISE = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 345.45));
  p += dot(p, p + 34.345);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x),
             mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  return vnoise(p) * 0.55 + vnoise(p * 2.1 + 7.3) * 0.3 + vnoise(p * 4.3 + 3.1) * 0.15;
}
`;

/**
 * Transparence prémultipliée : rgb s'ajoute, alpha masque le fond. Un même shader
 * peut donc éclairer (alpha 0) et assombrir (alpha 1).
 */
export const PREMULTIPLIED = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendEquation: THREE.AddEquation,
} as const;
