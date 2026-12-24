/** Sceaux de lumière : devant les mains pendant la préparation, au sol sous une zone annoncée. */
import * as THREE from 'three';
import type { ElementId } from '../../../sim/elements';
import { SPELLS } from '../../../sim/spells';
import type { Mage, World } from '../../../sim/world';
import { COLOR, CORE, NOISE, PREMULTIPLIED, clamp01, easeOutBack, fxTime } from '../shared';

export type SigilElement = Extract<ElementId, 'fire' | 'lightning' | 'ice'>;
const MOTIF: Record<SigilElement, number> = { fire: 0, lightning: 1, ice: 2 };
/** Compense la clarté propre à chaque couleur. */
const GAIN: Record<SigilElement, number> = { fire: 1.35, lightning: 1.45, ice: 0.8 };

const VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform float uTime, uOpen, uFade, uFill, uMotif, uShade;
uniform vec3 uColor, uCore;
varying vec2 vP;
${NOISE}
const float TAU = 6.28318;
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
// Replie l'angle dans un secteur symétrique : x le long de l'axe, y >= 0.
vec2 fold(vec2 p, float n) {
  float w = TAU / n, a = abs(mod(atan(p.y, p.x) + w * 0.5, w) - w * 0.5);
  return length(p) * vec2(cos(a), sin(a));
}
float line(float d, float w) {
  float aa = fwidth(d) + 0.003;
  return (1.0 - smoothstep(w, w + aa, d)) + 0.25 * exp(-max(d, 0.0) * 24.0);
}
float glyphs(vec2 p, float r) {
  float a = atan(p.y, p.x) / TAU * 18.0, id = floor(a);
  vec2 q = vec2((fract(a) - 0.5) * 0.27, r - 0.81);
  float h = hash21(vec2(id, 3.1)), g = hash21(vec2(id, 7.7));
  float d = seg(q, vec2(-0.03, -0.045), vec2(h > 0.5 ? 0.03 : -0.03, 0.045));
  d = min(d, seg(q, vec2(-0.03, g * 0.08 - 0.04), vec2(0.035, 0.045 - h * 0.09)));
  return min(d, seg(q, vec2(0.03, -0.045), vec2(g > 0.5 ? 0.03 : 0.0, 0.0)));
}
float motif(vec2 p, float r) {
  if (uMotif < 0.5) {
    float d = abs(fold(rot(1.5708) * p, 3.0).x - 0.3);
    d = min(d, seg(fold(p, 12.0), vec2(0.65, 0.0), vec2(0.44, 0.13)));
    return min(d, abs(r - 0.15));
  }
  if (uMotif < 1.5) {
    float d = seg(fold(p, 7.0), vec2(0.65, 0.0), vec2(0.28, 0.13));
    d = min(d, seg(fold(rot(TAU / 14.0) * p, 7.0), vec2(0.65, 0.0), vec2(0.48, 0.06)));
    return min(d, abs(r - 0.2));
  }
  vec2 f = fold(p, 6.0);
  float d = seg(f, vec2(0.0), vec2(0.64, 0.0));
  d = min(d, seg(f, vec2(0.44, 0.0), vec2(0.58, 0.13)));
  d = min(d, seg(f, vec2(0.3, 0.0), vec2(0.42, 0.11)));
  return min(d, abs(fold(rot(0.5236) * p, 6.0).x - 0.19));
}
void main() {
  float r = length(vP);
  if (r > 1.0 || uOpen <= 0.0) discard;
  float turn = uTime * 0.8 + (1.0 - uOpen) * 3.0;
  vec2 p1 = rot(turn) * vP, p2 = rot(-turn * 1.3) * vP;
  // Tracé progressif, comme dessiné par une plume de lumière.
  float sweep = fract(atan(p1.y, p1.x) / TAU);
  float pen = smoothstep(uOpen * 1.15, uOpen * 1.15 - 0.12, sweep);
  float v = line(abs(r - 0.955), 0.016) + line(abs(r - 0.9), 0.004) + line(abs(r - 0.71), 0.008);
  v += line(glyphs(p1, r), 0.008) * smoothstep(0.09, 0.07, abs(r - 0.81));
  v *= pen;
  float inner = max(0.05, smoothstep(0.2, 0.8, uOpen));
  float m = line(motif(p2 / inner, r / inner), 0.011) * step(r, 0.71 * inner);
  v += m + 0.07 * uOpen;
  // Disque qui grandit : la frappe tombe quand il touche le bord.
  float fill = smoothstep(uFill, uFill - 0.02, r) * step(0.001, uFill);
  float edge = smoothstep(0.07, 0.0, abs(r - uFill)) * step(0.001, uFill);
  v += fill * (0.12 + 0.25 * uFill * uFill * fbm(vP * 4.0 + uTime)) + edge * 0.8;
  float n = fbm(vP * 5.0 + 3.0);
  float keep = 1.0 - smoothstep(n - 0.1, n + 0.1, uFade * 1.3 - 0.12);
  vec3 color = mix(uColor, uCore, clamp(m * 0.15 + edge * 0.35, 0.0, 0.5));
  float rim = smoothstep(1.0, 0.985, r);
  float shade = uShade * uOpen * smoothstep(1.0, 0.9, r) * keep;
  gl_FragColor = vec4(color * v * keep * rim, shade * rim);
}`;

const GEOMETRY = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);

export class Sigil {
  readonly mesh: THREE.Mesh;
  private readonly uniforms;

  /** `shade` : assombrit le fond pour que les runes ressortent (cercles au sol). */
  constructor(element: SigilElement, shade: number) {
    this.uniforms = {
      uTime: fxTime,
      uOpen: { value: 0 },
      uFade: { value: 0 },
      uFill: { value: 0 },
      uShade: { value: shade },
      uMotif: { value: MOTIF[element] },
      uColor: { value: COLOR[element].clone().multiplyScalar(GAIN[element]) },
      uCore: { value: CORE[element].clone().multiplyScalar(GAIN[element]) },
    };
    this.mesh = new THREE.Mesh(
      GEOMETRY,
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        side: THREE.DoubleSide,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: this.uniforms,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
    );
    this.mesh.renderOrder = 2;
  }

  /** `open` : tracé du cercle ; `fade` : dissolution ; `fill` : compte à rebours (tous de 0 à 1). */
  show(open: number, fade: number, fill = 0): void {
    this.uniforms.uOpen.value = open;
    this.uniforms.uFade.value = fade;
    this.uniforms.uFill.value = fill;
    this.mesh.visible = open > 0 && fade < 1;
  }
}

const FRONT_RADIUS = [0.3, 0.42, 0.5, 0.65];
const FADE_TIME = 0.28;
const _forward = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Progression de la préparation d'un sort (0 à 1), ou -1 si le mage ne prépare rien. */
export function chargeOf(w: World, mage: number): number {
  const m = w.mages[mage];
  if (!m?.cast || m.cast.released || m.hp <= 0) return -1;
  return clamp01(m.cast.time / SPELLS[m.cast.spell].windup);
}

/** Point devant le mage où naît le sort, un peu à droite pour rester visible du joueur. */
export function castFocus(m: Mage, target: THREE.Vector3): THREE.Vector3 {
  const sin = Math.sin(m.yaw);
  const cos = Math.cos(m.yaw);
  return target.set(
    m.pos.x + sin * 0.8 - cos * 0.22,
    m.pos.y + 1.32,
    m.pos.z + cos * 0.8 + sin * 0.22,
  );
}

/** Sceau devant les mains de chaque mage de l'élément ; les grands sorts en tracent un second au sol. */
export class CastSigils {
  readonly root = new THREE.Group();
  private readonly casters;

  constructor(private readonly element: SigilElement) {
    this.casters = [0, 1].map((id) => {
      const front = new Sigil(element, 0.12);
      const ground = new Sigil(element, 0.45);
      front.mesh.renderOrder = 3;
      this.root.add(front.mesh, ground.mesh);
      return { id, front, ground, open: 0, fade: 1, slot: 0, fired: false };
    });
  }

  reset(): void {
    for (const c of this.casters) {
      c.fade = 1;
      c.open = 0;
    }
  }

  update(w: World, dt: number): void {
    for (const c of this.casters) {
      const m = w.mages[c.id];
      const k = m?.element === this.element ? chargeOf(w, c.id) : -1;
      if (k >= 0) {
        c.open = clamp01(k * 1.5);
        c.fade = 0;
        c.slot = m.cast!.slot;
        c.fired = false;
        _forward.set(Math.sin(m.yaw), 0, Math.cos(m.yaw));
        castFocus(m, c.front.mesh.position);
        c.front.mesh.quaternion.setFromUnitVectors(UP, _forward);
        c.ground.mesh.position.set(m.pos.x, 0.05, m.pos.z);
      } else if (c.fade < 1) {
        c.fired ||= m?.cast?.released ?? false;
        c.fade = Math.min(1, c.fade + dt / FADE_TIME);
      }
      const grow = easeOutBack(clamp01(c.open * 1.4)) * (1 + (c.fired ? 0.6 * c.fade : 0));
      c.front.mesh.scale.setScalar(Math.max(0.01, FRONT_RADIUS[c.slot] * grow));
      c.ground.mesh.scale.setScalar(Math.max(0.01, (c.slot === 3 ? 1.9 : 1.25) * grow));
      c.front.show(c.open, c.fade);
      c.ground.show(c.slot >= 2 ? c.open : 0, c.fade);
    }
  }
}
