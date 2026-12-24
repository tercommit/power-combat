/** Runes : bibliothèque GLSL, motif de chaque élément et sceau tracé sous le lanceur. */
import * as THREE from 'three';
import type { ElementId } from '../../sim/elements';
import { SPELLS } from '../../sim/spells';
import type { World } from '../../sim/world';
import { COLOR, CORE, NOISE, PREMULTIPLIED, clamp01, fxTime, smooth } from './shared';

/** Numéro du motif de chaque élément dans le shader. */
const MOTIF: Record<ElementId, number> = { fire: 0, ice: 1, lightning: 2, earth: 3, wind: 4 };
/** Compense la clarté propre à chaque couleur. */
const GAIN: Record<ElementId, number> = {
  fire: 1,
  ice: 0.62,
  lightning: 0.95,
  earth: 0.85,
  wind: 0.6,
};

/** Tracés de runes. Le shader hôte déclare uElement et inclut NOISE avant. */
export const RUNES = /* glsl */ `
uniform float uElement;
const float TAU = 6.28318;
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
// Replie l'angle dans un secteur symétrique : p.x le long de l'axe, p.y >= 0.
vec2 fold(vec2 p, float n) {
  float a = atan(p.y, p.x), w = TAU / n;
  a = abs(mod(a + w * 0.5, w) - w * 0.5);
  return length(p) * vec2(cos(a), sin(a));
}
float line(float d, float w) {
  float aa = fwidth(d) + 0.002;
  return (1.0 - smoothstep(w, w + aa, d)) + 0.22 * exp(-max(d, 0.0) * 26.0);
}
// Glyphe tiré au hasard : quelques traits entre six points.
vec2 node(float i, vec2 h) { return vec2(mod(i, 2.0) * 2.0 - 1.0, floor(i / 2.0) - 1.0) * h; }
float glyph(vec2 q, float id) {
  vec2 h = vec2(0.03, 0.045);
  float d = seg(q, node(floor(hash21(vec2(id, 1.7)) * 2.0), h), node(4.0 + floor(hash21(vec2(id, 5.1)) * 2.0), h));
  for (float i = 0.0; i < 3.0; i++) {
    float a = floor(hash21(vec2(id, i + 2.3)) * 6.0);
    float b = mod(a + 1.0 + floor(hash21(vec2(i + 8.1, id)) * 5.0), 6.0);
    d = min(d, seg(q, node(a, h), node(b, h)));
  }
  return d;
}
float band(vec2 p, float r, float radius, float n) {
  float a = atan(p.y, p.x) / TAU * n;
  float cell = fract(a) - 0.5;
  return glyph(vec2(cell * TAU * radius / n, r - radius), floor(a) + uElement * 31.0);
}
float motif(vec2 p, float r) {
  if (uElement < 0.5) {
    // Feu : triangle et couronne de flammes.
    vec2 f = fold(rot(1.5708) * p, 3.0);
    float d = abs(f.x - 0.3);
    vec2 g = fold(p, 12.0);
    d = min(d, seg(g, vec2(0.65, 0.0), vec2(0.44, 0.13)));
    vec2 s = fold(p, 3.0);
    return min(d, min(seg(s, vec2(0.15, 0.0), vec2(0.0, 0.0)), abs(r - 0.15)));
  }
  if (uElement < 1.5) {
    // Glace : flocon à six branches.
    vec2 f = fold(p, 6.0);
    float d = seg(f, vec2(0.0), vec2(0.64, 0.0));
    d = min(d, seg(f, vec2(0.44, 0.0), vec2(0.58, 0.13)));
    d = min(d, seg(f, vec2(0.3, 0.0), vec2(0.42, 0.11)));
    vec2 h = fold(rot(0.5236) * p, 6.0);
    return min(d, abs(h.x - 0.19));
  }
  if (uElement < 2.5) {
    // Foudre : étoile brisée.
    vec2 f = fold(p, 7.0);
    float d = seg(f, vec2(0.65, 0.0), vec2(0.28, 0.13));
    vec2 g = fold(rot(TAU / 14.0) * p, 7.0);
    d = min(d, seg(g, vec2(0.65, 0.0), vec2(0.5, 0.06)));
    d = min(d, seg(g, vec2(0.5, 0.06), vec2(0.47, 0.0)));
    return min(d, abs(r - 0.2));
  }
  if (uElement < 3.5) {
    // Terre : carrés emboîtés.
    vec2 a = abs(p), b = abs(rot(0.7854) * p);
    float d = min(abs(max(a.x, a.y) - 0.46), abs(max(b.x, b.y) - 0.46));
    d = min(d, abs(max(a.x, a.y) - 0.24));
    return min(d, abs(a.x + a.y - 0.24));
  }
  // Vent : triple spirale.
  float arm = abs(fract(atan(p.y, p.x) * 3.0 / TAU + log(r + 0.02) * 1.15) - 0.5);
  float d = max((0.5 - arm) * r * 0.85, max(r - 0.62, 0.1 - r));
  return min(d, abs(r - 0.1));
}
`;

export const runeUniforms = () => ({
  uTime: fxTime,
  uElement: { value: 0 },
  uColor: { value: new THREE.Color() },
  uCore: { value: new THREE.Color() },
});

export function setRuneElement(u: ReturnType<typeof runeUniforms>, element: ElementId): void {
  u.uElement.value = MOTIF[element];
  u.uColor.value.copy(COLOR[element]).multiplyScalar(GAIN[element]);
  u.uCore.value.copy(CORE[element]).multiplyScalar(GAIN[element]);
}

const VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform float uTime, uOpen, uFade;
uniform vec3 uColor, uCore;
varying vec2 vP;
${NOISE}
${RUNES}
void main() {
  vec2 p = vP;
  float r = length(p);
  if (r > 1.0) discard;
  float turn = uTime * 0.7 + (1.0 - uOpen) * 2.5;
  vec2 p1 = rot(turn) * p, p2 = rot(-turn * 1.3) * p;
  // Tracé progressif, comme dessiné par une plume de lumière.
  float sweep = fract(atan(p1.y, p1.x) / TAU);
  float pen = smoothstep(uOpen * 1.15, uOpen * 1.15 - 0.12, sweep);
  float glyphs = line(band(p1, r, 0.81, 18.0), 0.008) * smoothstep(0.09, 0.07, abs(r - 0.81));
  float v = (line(abs(r - 0.955), 0.015) + line(abs(r - 0.7), 0.008) + glyphs) * pen;
  float inner = max(smoothstep(0.1, 0.8, uOpen), 0.05);
  float m = line(motif(p2 / inner, r / inner), 0.012) * step(r, 0.7 * inner) * inner;
  v += m + 0.08 * uOpen;
  float n = fbm(p * 5.0 + uElement * 9.0);
  float keep = smoothstep(uFade * 1.3 - 0.12, uFade * 1.3, n + 0.12);
  float out_ = smoothstep(1.0, 0.985, r) * (1.0 - uFade * uFade) * keep;
  // Le sol s'assombrit sous le sceau : les runes ressortent sans éblouir.
  float shade = 0.55 * uOpen * smoothstep(1.0, 0.9, r);
  gl_FragColor = vec4(mix(uColor, uCore, min(0.4, m * 0.12)) * v * 1.3 * out_, shade * out_);
}`;

const FADE = 0.45;
/** Rayon du sceau selon l'attaque : aucun pour la simple, l'ultime a sa propre mise en scène. */
const RADIUS = [0, 1.15, 1.6, 0];

class Seal {
  readonly mesh: THREE.Mesh;
  private fade = 1;
  private readonly uniforms = {
    ...runeUniforms(),
    uOpen: { value: 0 },
    uFade: { value: 0 },
  };

  constructor(geometry: THREE.BufferGeometry) {
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: this.uniforms,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    );
    this.mesh.renderOrder = 2;
  }

  clear(): void {
    this.fade = 1;
  }

  update(w: World, id: number, element: ElementId, dt: number): void {
    const m = w.mages[id];
    const cast = m?.cast;
    const radius = cast && m.element === element ? RADIUS[cast.slot] : 0;
    const u = this.uniforms;
    if (cast && radius > 0 && !cast.released) {
      this.fade = 0;
      setRuneElement(u, element);
      u.uOpen.value = smooth(0, 0.8, cast.time / SPELLS[cast.spell].windup);
      this.mesh.position.set(m.pos.x, 0.045, m.pos.z);
      this.mesh.scale.setScalar(radius);
    } else this.fade = clamp01(this.fade + dt / FADE);
    u.uFade.value = this.fade;
    this.mesh.visible = this.fade < 1;
  }
}

/** Sceaux qui se tracent sous les mages d'un élément pendant la préparation d'un sort. */
export class CastSeals {
  readonly root = new THREE.Group();
  private readonly seals: Seal[];

  constructor(private readonly element: ElementId) {
    const disc = new THREE.RingGeometry(0, 1, 40, 5).rotateX(-Math.PI / 2);
    this.seals = [new Seal(disc), new Seal(disc)];
    this.root.add(...this.seals.map((s) => s.mesh));
  }

  update(w: World, dt: number): void {
    this.seals.forEach((s, i) => s.update(w, i, this.element, dt));
  }

  reset(): void {
    for (const s of this.seals) s.clear();
  }
}
