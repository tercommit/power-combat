/** Bois enchanté des mannequins : runes, brûlure, givre, foudre et dissolution. */
import * as THREE from 'three';
import { NOISE, RUNES } from './glsl';

export interface DummyUniforms {
  uTime: { value: number };
  /** Bois noirci (0 à 1), puis braises encore vives. */
  uChar: { value: number };
  uEmber: { value: number };
  uFrost: { value: number };
  uShock: { value: number };
  /** 0 = entier, 1 = disparu. */
  uDissolve: { value: number };
  /** Éclat des runes. */
  uRune: { value: number };
}

const HEAD = /* glsl */ `
varying vec3 vBind;
uniform float uTime, uChar, uEmber, uFrost, uShock, uDissolve, uRune;
${NOISE}
${RUNES}
/** Runes en pose de repos : sceau sur la poitrine et anneaux sur les membres. */
float enchantment(vec3 p) {
  float glow = 0.0;
  if (abs(p.x) < 0.24) {
    vec2 c = p.xy - vec2(0.0, 0.33);
    float r = length(c);
    if (p.z > 0.0 && r < 0.14)
      glow += stroke(abs(r - 0.105), 0.007) + stroke(rune(c / 0.17, 12.0), 0.055);
    glow += stroke(abs(p.y - 0.8), 0.006) + stroke(abs(p.y - 0.06), 0.006);
    glow += stroke(abs(p.y + 0.27), 0.006) + stroke(abs(p.y + 0.64), 0.006);
  }
  glow += stroke(abs(abs(p.x) - 0.38), 0.006) + stroke(abs(abs(p.x) - 0.62), 0.006);
  return min(glow, 1.0);
}`;

const COLOR = /* glsl */ `
#include <color_fragment>
float grain = noise3(vBind * vec3(9.0, 9.0, 9.0) + vec3(0.0, 0.0, 4.0));
float fine = noise3(vBind * 27.0);
float eaten = grain * 0.4 + fine * 0.15 + (vBind.y + 0.94) * 0.239;
if (uDissolve > 0.0 && eaten < uDissolve) discard;
diffuseColor.rgb *= 0.78 + 0.4 * noise3(vBind * vec3(6.0, 3.0, 22.0));
float burnt = smoothstep(0.0, 0.4, uChar * 1.45 - grain);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.013, 0.012), burnt);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.55, 0.72), uFrost * (0.5 + 0.3 * fine));`;

const EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
float rimLight = pow(max(0.0, 1.0 - abs(dot(normal, normalize(vViewPosition)))), 3.0);
totalEmissiveRadiance += vec3(0.32, 0.46, 0.85) * rimLight * 0.55 * (1.0 - burnt * 0.6);
totalEmissiveRadiance += vec3(1.5, 0.92, 0.36) * enchantment(vBind) * uRune * (1.0 - uFrost);
// Braises dans les fissures du bois noirci.
float crack = smoothstep(0.075, 0.0, abs(grain - 0.5)) * (0.6 + 0.4 * sin(uTime * 4.0 + fine * 12.0));
totalEmissiveRadiance += vec3(3.2, 0.75, 0.12) * crack * uEmber;
totalEmissiveRadiance += vec3(0.65, 0.45, 1.6) * uShock * (rimLight * 1.1 + 0.05);
totalEmissiveRadiance += vec3(0.2, 0.6, 1.0) * uFrost * (rimLight * 0.35 + 0.03);
if (uDissolve > 0.0)
  totalEmissiveRadiance += vec3(3.4, 1.9, 0.6) * smoothstep(0.07, 0.0, eaten - uDissolve);`;

/** Ajoute l'enchantement aux matériaux d'un mannequin (trouvés sous sa racine). */
export function enchant(root: THREE.Object3D, time: { value: number }): DummyUniforms {
  const uniforms: DummyUniforms = {
    uTime: time,
    uChar: { value: 0 },
    uEmber: { value: 0 },
    uFrost: { value: 0 },
    uShock: { value: 0 },
    uDissolve: { value: 0 },
    uRune: { value: 1 },
  };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as THREE.MeshStandardMaterial;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${HEAD}`)
        .replace('#include <color_fragment>', COLOR)
        .replace('#include <emissivemap_fragment>', EMISSIVE);
    };
    material.customProgramCacheKey = () => 'enchanted-dummy';
  });
  return uniforms;
}
