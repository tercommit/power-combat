/**
 * Matériau commun au corps, à la tenue et aux tissus : couleurs par rôle, lueur
 * des mains et états (brûlure, givre, foudre, pierre, esquive, dissolution).
 */
import * as THREE from 'three';
import { NOISE, RUNES } from '../arena/glsl';

/** Couleurs de la tenue ; l'ordre est celui de la palette du shader. */
export enum Role {
  Primary,
  Secondary,
  Accent,
  Solid,
  /** Matière lumineuse, à la couleur de l'élément. */
  Glow,
  Dark,
}
const ROLES = 6;
/** Zones du corps : visage, torse, jambes, bottes, bras, avant-bras. */
export const BODY_ZONES = 6;

export const createLook = () => ({
  uTime: { value: 0 },
  uPalette: { value: Array.from({ length: ROLES }, () => new THREE.Color()) },
  /** Rôle de chaque zone du corps. */
  uZones: { value: new Float32Array(BODY_ZONES) },
  /** Couleurs HDR de l'élément : lueur, et cœur plus clair. */
  uGlowColor: { value: new THREE.Color() },
  uCoreColor: { value: new THREE.Color() },
  /** Éclat des parties lumineuses, puis de chaque main (droite, gauche). */
  uGlow: { value: 1 },
  uHands: { value: new THREE.Vector2() },
  uFlash: { value: 0 },
  uChar: { value: 0 },
  uEmber: { value: 0 },
  uFrost: { value: 0 },
  uShock: { value: 0 },
  uStone: { value: 0 },
  /** 0 = entier, 1 = disparu. */
  uDissolve: { value: 0 },
  /** Esquive : corps réduit à ses contours, étiré selon uSmear (en mètres, monde). */
  uGhost: { value: 0 },
  uSmear: { value: new THREE.Vector3() },
});
export type Look = ReturnType<typeof createLook>;

/** Pièce à habiller. `body` et `dummy` : zones selon la pose de repos. */
type Kind = 'body' | 'dummy' | 'gear' | 'cloth';

const VARYINGS = /* glsl */ `
varying vec3 vBind;
varying vec4 vStyle;
varying vec2 vCloth;`;

const VERTEX_HEAD = /* glsl */ `
${VARYINGS}
uniform vec3 uSmear;
#ifdef GEAR
attribute vec2 aStyle;
#endif
#ifdef CLOTH
attribute vec4 aStyle;
attribute float aSeed;
#endif
float streak(float n) {
  float i = floor(n), f = fract(n);
  float a = fract(sin(i * 91.7) * 4375.5), b = fract(sin((i + 1.0) * 91.7) * 4375.5);
  float s = mix(a, b, f * f * (3.0 - 2.0 * f));
  return s * s;
}`;

const VERTEX_BEGIN = /* glsl */ `
#include <begin_vertex>
vCloth = vec2(0.0);
#if defined(GEAR)
vStyle = vec4(aStyle, 0.0, 0.0);
vBind = position - vec3(0.0, 0.94, 0.0);
#elif defined(CLOTH)
vStyle = aStyle;
vCloth = uv;
vBind = vec3((uv.x - 0.5) * 0.4 + aSeed, 0.45 - uv.y, -0.2);
#else
vStyle = vec4(0.0);
vBind = position;
#endif`;

const VERTEX_PROJECT = /* glsl */ `
#include <project_vertex>
mvPosition.xyz += mat3(viewMatrix) * uSmear * streak(vBind.y * 9.0 + vBind.x * 2.0 + 40.0);
gl_Position = projectionMatrix * mvPosition;`;

const FRAGMENT_HEAD = /* glsl */ `
${VARYINGS}
uniform float uTime, uGlow, uFlash, uChar, uEmber, uFrost, uShock, uStone, uDissolve, uGhost;
uniform vec3 uPalette[${ROLES}];
uniform float uZones[${BODY_ZONES}];
uniform vec3 uGlowColor, uCoreColor;
uniform vec2 uHands;
${NOISE}
${RUNES}
vec3 roleColor(float role) { return uPalette[int(clamp(role + 0.5, 0.0, ${ROLES}.0 - 0.5))]; }
/** Runes des mannequins : sceau sur la poitrine et anneaux sur les membres. */
float enchantment(vec3 p) {
  float glow = 0.0;
  if (abs(p.x) < 0.24) {
    vec2 c = p.xy - vec2(0.0, 0.33);
    float r = length(c);
    if (r < 0.14) glow += stroke(abs(r - 0.105), 0.008) + stroke(rune(c / 0.17, 12.0), 0.06);
    glow += stroke(abs(p.y - 0.8), 0.008) + stroke(abs(p.y - 0.06), 0.008);
    glow += stroke(abs(p.y + 0.27), 0.008) + stroke(abs(p.y + 0.64), 0.008);
  }
  glow += stroke(abs(abs(p.x) - 0.38), 0.008) + stroke(abs(abs(p.x) - 0.62), 0.008);
  return min(glow, 1.0);
}`;

const COLOR = /* glsl */ `
#include <color_fragment>
float grain = noise3(vBind * 9.0 + vec3(0.0, 0.0, 4.0));
float fine = noise3(vBind * 27.0);
float eaten = grain * 0.4 + fine * 0.15 + (vBind.y + 0.94) * 0.239;
if (uDissolve > 0.0 && eaten < uDissolve) discard;
/** Lueur propre de la pièce, avant les états. */
vec3 shine = vec3(0.0);
#if defined(BODY)
float reach = abs(vBind.x);
float height = vBind.y + 0.94;
int zone = height > 1.53 ? 0 : reach > 0.44 ? 5 : reach > 0.2 ? 4 : height > 0.98 ? 1 : height > 0.5 ? 2 : 3;
diffuseColor.rgb = roleColor(uZones[zone]) * diffuse;
// Liserés aux coutures.
float seam = min(abs(reach - 0.44), height < 1.4 && reach < 0.2 ? abs(height - 0.5) : 1.0);
if (seam < 0.012) diffuseColor.rgb = uPalette[2];
// L'élément coule dans les veines des avant-bras et embrase les mains.
float charge = vBind.x > 0.0 ? uHands.y : uHands.x;
float flow = smoothstep(0.5, 0.86, reach);
float vein = abs(noise3(vec3(vBind.x * 9.0 - sign(vBind.x) * uTime * 1.6, vBind.yz * 26.0)) - 0.5);
float hot = smoothstep(0.16, 0.0, vein) * smoothstep(0.46, 0.62, reach);
shine = uGlowColor * (hot * 0.8 + flow * flow * 0.4) * charge + uCoreColor * hot * flow * 0.5 * charge;
diffuseColor.rgb *= 1.0 - flow * 0.5;
#elif defined(DUMMY)
diffuseColor.rgb = uPalette[0] * diffuse;
diffuseColor.rgb *= 0.78 + 0.4 * noise3(vBind * vec3(6.0, 3.0, 22.0));
shine = uGlowColor * enchantment(vBind) * uGlow;
#ifdef JOINTS
shine += uGlowColor * 0.22 * uGlow;
#endif
#elif defined(GEAR)
diffuseColor.rgb = roleColor(vStyle.x) * vStyle.y;
if (abs(vStyle.x - 4.0) < 0.5) {
  diffuseColor.rgb *= 0.3;
  shine = mix(uGlowColor, uCoreColor, 0.25 + 0.2 * sin(uTime * 2.6 + vBind.y * 9.0)) * uGlow * vStyle.y;
}
#else
// Tissu : vStyle = rôle, déchirure, ourlet, lueur du bas.
float ragged = vStyle.y;
float teeth = noise3(vec3(vCloth.x * 7.0 + vBind.x * 11.0, vCloth.y * 2.2, 3.0)) * 0.7
  + noise3(vec3(vCloth.x * 19.0, vCloth.y * 7.0, 9.0)) * 0.3;
float down = vCloth.y + ragged * (teeth - 0.35) * smoothstep(0.35, 1.0, vCloth.y);
if (down > 1.001) discard;
diffuseColor.rgb = roleColor(vStyle.x);
diffuseColor.rgb *= gl_FrontFacing ? 1.0 : 0.55;
if (ragged < 0.01 && vCloth.y > 1.0 - vStyle.z) diffuseColor.rgb = uPalette[2];
float tip = smoothstep(ragged > 0.01 ? 0.72 : 0.3, 1.0, down) * vStyle.w;
float weave = 0.75 + 0.5 * noise3(vec3(vCloth.x * 5.0, vCloth.y * 6.0 - uTime * 1.3, vBind.x * 5.0));
shine = uGlowColor * tip * tip * weave * uGlow;
if (ragged > 0.01) shine += uCoreColor * smoothstep(0.955, 1.0, down) * uGlow;
#endif
// Les liserés captent la lueur de l'élément : ils restent vifs de nuit.
#if defined(GEAR) || defined(CLOTH)
if (abs(vStyle.x - 2.0) < 0.5) shine += diffuseColor.rgb * 0.25;
#endif
float burnt = smoothstep(0.0, 0.4, uChar * 1.2 - grain);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.014, 0.012), burnt * 0.85);
// Peau de pierre : plaques grises séparées par des fissures lumineuses.
float plates = abs(noise3(vBind * 7.0 + 11.0) - 0.5) + abs(noise3(vBind * 15.0) - 0.5) * 0.3;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.25, 0.2) * (0.6 + 0.7 * grain), uStone * 0.92);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.58, 0.78), uFrost * (0.5 + 0.35 * fine));
// Esquive : trame qui efface l'intérieur du corps.
float veil = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));`;

const EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
float facing = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
float rimLight = pow(1.0 - facing, 3.0);
if (veil < uGhost * (0.94 - rimLight * 0.75)) discard;
vec3 soft = uGlowColor / max(1.0, max(uGlowColor.r, max(uGlowColor.g, uGlowColor.b)));
// Contour discret : le mage se détache toujours du décor de nuit.
totalEmissiveRadiance += (soft * 0.55 + vec3(0.1, 0.14, 0.24)) * rimLight * (1.0 - burnt * 0.6);
totalEmissiveRadiance += shine * (1.0 - uFrost * 0.85) * (1.0 - uStone * 0.6);
totalEmissiveRadiance += uFlash * (soft * 0.2 + vec3(0.5, 0.42, 0.38));
totalEmissiveRadiance += vec3(2.6, 1.1, 0.25) * smoothstep(0.045, 0.0, plates) * uStone * 0.8;
float crack = smoothstep(0.075, 0.0, abs(grain - 0.5)) * (0.6 + 0.4 * sin(uTime * 4.0 + fine * 12.0));
totalEmissiveRadiance += vec3(3.2, 0.75, 0.12) * crack * uEmber;
totalEmissiveRadiance += vec3(0.65, 0.45, 1.6) * uShock * (rimLight * 1.1 + 0.05);
totalEmissiveRadiance += vec3(0.2, 0.6, 1.0) * uFrost * (rimLight * 0.35 + 0.03);
totalEmissiveRadiance += uGlowColor * uGhost * (0.25 + rimLight);
if (uDissolve > 0.0) totalEmissiveRadiance += uCoreColor * smoothstep(0.07, 0.0, eaten - uDissolve);`;

const LIT = /* glsl */ `
// Les éclairs voisins ne font pas déborder les tissus clairs : seule la magie alimente le halo.
vec3 lit = outgoingLight - totalEmissiveRadiance;
float peak = max(lit.r, max(lit.g, lit.b));
if (peak > 0.6) lit *= (0.6 + 0.35 * (1.0 - exp(-(peak - 0.6) * 1.6))) / peak;
outgoingLight = lit + totalEmissiveRadiance;
#include <opaque_fragment>`;

/** Matériau branché sur `look` ; un seul programme par sorte de pièce (`joints` : articulations). */
export function lookMaterial(look: Look, kind: Kind, joints = false): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.82,
    flatShading: true,
    side: kind === 'body' || kind === 'dummy' ? THREE.FrontSide : THREE.DoubleSide,
  });
  material.defines = { ...material.defines, [kind.toUpperCase()]: '' };
  if (joints) material.defines.JOINTS = '';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, look);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', VERTEX_BEGIN)
      .replace('#include <project_vertex>', VERTEX_PROJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <emissivemap_fragment>', EMISSIVE)
      .replace('#include <opaque_fragment>', LIT);
  };
  material.customProgramCacheKey = () => `mage-${kind}${joints ? '-joints' : ''}`;
  return material;
}
