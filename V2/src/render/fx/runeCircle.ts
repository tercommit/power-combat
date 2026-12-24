/** Cercle de runes de l'invocation, avec un motif propre à chaque élément. */
import * as THREE from 'three';
import { ELEMENT_ORDER, type ElementId } from '../../sim/elements';
import { COLOR, CORE, NOISE, PREMULTIPLIED, clamp01, easeOutBack, fxTime, smooth } from './shared';

const RADIUS = 1.9;
const FADE = 0.55;
/** Compense la clarté propre à chaque couleur. */
const GAIN: Record<ElementId, number> = {
  fire: 1,
  ice: 0.62,
  lightning: 0.95,
  earth: 0.85,
  wind: 0.6,
};
const TRAILS = 9;
const BEADS = 9;

const VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vP;
void main() {
  vUv = uv;
  vP = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const RUNES = /* glsl */ `
uniform float uTime, uOpen, uFade, uElement, uBand;
uniform vec3 uColor, uCore;
varying vec2 vUv;
varying vec3 vP;
${NOISE}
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
void main() {
  vec2 p = vec2(vP.x, vP.z);
  float r = length(p);
  if (r > 1.0) discard;
  float v = 0.0, core = 0.0;
  float turn = uTime * 0.7 + (1.0 - uOpen) * 2.5;
  vec2 p1 = rot(turn) * p, p2 = rot(-turn * 1.3) * p;
  // Tracé progressif, comme dessiné par une plume de lumière.
  float sweep = fract(atan(p1.y, p1.x) / TAU);
  float pen = smoothstep(uOpen * 1.15, uOpen * 1.15 - 0.12, sweep);
  float glyphs = line(band(p1, r, 0.81, 24.0), 0.006) * smoothstep(0.09, 0.07, abs(r - 0.81));
  if (uBand > 0.5) {
    v = glyphs * 1.2 + line(abs(r - 0.92), 0.006) + line(abs(r - 0.7), 0.004);
    v *= smoothstep(0.6, 0.68, r);
  } else {
    v = (line(abs(r - 0.955), 0.013) + line(abs(r - 0.905), 0.004) + glyphs) * pen;
    v += line(abs(r - 0.71), 0.007) * pen;
    float inner = smoothstep(0.25, 0.85, uOpen);
    float m = line(motif(p2 / max(inner, 0.05), r / max(inner, 0.05)), 0.009) * step(r, 0.71 * inner);
    v += m * inner;
    core = m * inner;
    // Ticks extérieurs et lueur de fond.
    vec2 f = fold(p2, 36.0);
    v += line(seg(f, vec2(0.93, 0.0), vec2(0.955, 0.0)), 0.004) * 0.5 * pen;
    v += 0.09 * (1.0 - r) * uOpen + 0.05 * uOpen;
  }
  float n = fbm(p * 5.0 + uElement * 9.0);
  float keep = smoothstep(uFade * 1.3 - 0.12, uFade * 1.3, n + 0.12);
  float burn = uFade > 0.0 ? smoothstep(0.2, 0.0, abs(n + 0.06 - uFade * 1.3)) * v * 0.6 : 0.0;
  v = (v + burn) * keep;
  vec3 color = mix(uColor, uCore, clamp(core * 0.12 + burn * 0.15, 0.0, 0.4));
  float out_ = smoothstep(1.0, 0.985, r) * (1.0 - uFade * uFade);
  // Le sol s'assombrit sous le cercle : les runes ressortent sans éblouir.
  float shade = uBand > 0.5 ? 0.0 : 0.62 * uOpen * smoothstep(1.0, 0.9, r) * keep;
  gl_FragColor = vec4(color * v * 1.25 * out_, shade * out_);
}`;

/** Voile de lumière qui monte du bord du cercle. */
const CURTAIN = /* glsl */ `
uniform float uTime, uOpen, uFade, uElement;
uniform vec3 uColor, uCore;
varying vec2 vUv;
varying vec3 vP;
${NOISE}
void main() {
  float a = vUv.x * 44.0;
  float streak = vnoise(vec2(a, uTime * 1.5)) * vnoise(vec2(a * 2.7 + 5.0, vUv.y * 2.0 - uTime * 3.0));
  float v = pow(1.0 - vUv.y, 2.2) * (0.12 + 1.5 * streak) * uOpen * (1.0 - uFade);
  gl_FragColor = vec4(mix(uColor, uCore, streak * 0.3) * v * 0.5, 0.0);
}`;

/** Perles de lumière en spirale, du bord du cercle jusqu'à la main. */
const SPIRAL_VERTEX = /* glsl */ `
attribute vec2 aSeed;
uniform float uProgress, uSize;
uniform vec3 uOrigin, uHand;
varying vec2 vUv;
varying float vA;
void main() {
  float trail = aSeed.x, bead = aSeed.y;
  float start = fract(trail * 5.37) * 0.32;
  float t = clamp((uProgress - start - bead * 0.13) / 0.62, 0.0, 1.0);
  float a = trail * 6.2832 + t * (5.5 + fract(trail * 3.1) * 2.0);
  float r = mix(1.75, 0.55, smoothstep(0.0, 0.75, t));
  vec3 p = uOrigin + vec3(cos(a) * r, 0.05 + 1.55 * t * t * (1.0 + 0.3 * fract(trail * 7.7)), sin(a) * r);
  p = mix(p, uHand, smoothstep(0.62, 1.0, t));
  vA = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.93, 1.0, t)) * (1.0 - bead * 0.85);
  vUv = position.xy;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.xy += position.xy * uSize * (1.0 - bead * 0.7) * step(0.001, vA);
  gl_Position = projectionMatrix * mv;
}`;
const SPIRAL_FRAGMENT = /* glsl */ `
uniform vec3 uColor, uCore;
varying vec2 vUv;
varying float vA;
void main() {
  float d = dot(vUv, vUv);
  float a = max(0.0, exp(-d * 5.0) - 0.0067) * vA;
  gl_FragColor = vec4(mix(uColor, uCore, exp(-d * 12.0)) * a * 3.0, 0.0);
}`;

class Circle {
  readonly root = new THREE.Group();
  element: ElementId = 'fire';
  active = false;
  /** Le cercle suit l'invocation, puis se dissipe. */
  private leaving = false;
  private fade = 0;
  private readonly halo: THREE.Mesh;
  private readonly spiral: THREE.Mesh;
  private readonly uniforms = {
    uTime: fxTime,
    uOpen: { value: 0 },
    uFade: { value: 0 },
    uElement: { value: 0 },
    uColor: { value: new THREE.Color() },
    uCore: { value: new THREE.Color() },
    uProgress: { value: 0 },
    uSize: { value: 0.075 },
    uOrigin: { value: new THREE.Vector3() },
    uHand: { value: new THREE.Vector3() },
  };

  constructor() {
    const material = (fragmentShader: string, uBand = 0, vertexShader = VERTEX) =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: { ...this.uniforms, uBand: { value: uBand } },
        ...PREMULTIPLIED,
        side: THREE.DoubleSide,
      });
    const flat = (inner: number) => new THREE.RingGeometry(inner, 1, 40, 5).rotateX(-Math.PI / 2);
    const disc = new THREE.Mesh(flat(0), material(RUNES));
    disc.position.y = 0.045;
    disc.scale.setScalar(RADIUS);
    const curtain = new THREE.Mesh(
      new THREE.CylinderGeometry(1.06, 1, 1, 40, 1, true).translate(0, 0.5, 0),
      material(CURTAIN),
    );
    curtain.scale.set(RADIUS * 0.955, 1.05, RADIUS * 0.955);
    this.halo = new THREE.Mesh(flat(0.6), material(RUNES, 1));
    const beads = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(2, 2);
    beads.setAttribute('position', plane.getAttribute('position'));
    beads.setIndex(plane.getIndex());
    const seeds = new Float32Array(TRAILS * BEADS * 2);
    for (let i = 0; i < TRAILS * BEADS; i++) {
      seeds[i * 2] = Math.floor(i / BEADS) / TRAILS;
      seeds[i * 2 + 1] = (i % BEADS) / BEADS;
    }
    beads.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 2));
    beads.instanceCount = TRAILS * BEADS;
    this.spiral = new THREE.Mesh(beads, material(SPIRAL_FRAGMENT, 0, SPIRAL_VERTEX));
    disc.renderOrder = 2;
    curtain.renderOrder = this.halo.renderOrder = 3;
    this.spiral.renderOrder = 6;
    this.root.add(disc, curtain, this.halo, this.spiral);
    this.root.visible = false;
  }

  start(element: ElementId, leaving: boolean): void {
    this.element = element;
    this.active = true;
    this.leaving = leaving;
    this.fade = 0;
    const u = this.uniforms;
    u.uElement.value = ELEMENT_ORDER.indexOf(element);
    u.uColor.value.copy(COLOR[element]).multiplyScalar(GAIN[element]);
    u.uCore.value.copy(CORE[element]).multiplyScalar(GAIN[element]);
    u.uOpen.value = leaving ? 1 : 0;
    u.uProgress.value = leaving ? 1 : 0;
    u.uSize.value = element === 'earth' ? 0.095 : 0.075;
  }

  release(): void {
    this.leaving = true;
  }

  update(p: THREE.Vector3Like, summon: number, hand: THREE.Vector3, dt: number): void {
    this.root.visible = this.active;
    if (!this.active) return;
    const u = this.uniforms;
    if (!this.leaving) {
      this.root.position.set(p.x, 0, p.z);
      u.uOpen.value = smooth(0, 0.55, summon);
      u.uProgress.value = summon;
      if (summon >= 1) this.leaving = true;
    } else {
      this.fade += dt / FADE;
      u.uProgress.value = Math.min(1.2, u.uProgress.value + dt);
      if (this.fade >= 1) this.active = false;
    }
    u.uFade.value = clamp01(this.fade);
    u.uOrigin.value.copy(this.root.position);
    u.uHand.value.copy(hand);
    const grow = this.leaving ? 1 + 0.12 * this.fade : easeOutBack(clamp01(summon * 2.4));
    this.root.scale.set(grow, 1, grow);

    // Anneau de glyphes qui s'élève autour du mage puis se resserre sur la main.
    const k = clamp01(summon);
    const close = smooth(0.6, 1, k);
    this.halo.visible = !this.leaving && k > 0.05;
    this.halo.position
      .set(0, 0.1 + 1.25 * smooth(0.05, 0.75, k), 0)
      .lerp(_target.copy(hand).sub(this.root.position), close);
    this.halo.scale.setScalar((0.95 - 0.8 * close) * smooth(0, 0.2, k));
    this.spiral.visible = !this.leaving || this.fade < 0.3;
  }
}

const _target = new THREE.Vector3();

export class RuneCircles {
  readonly root = new THREE.Group();
  private readonly circles = [new Circle(), new Circle(), new Circle()];
  private next = 0;

  constructor() {
    this.root.add(...this.circles.map((c) => c.root));
  }

  /** `leaving` : le cercle apparaît déjà ouvert et se dissout (arme dissipée). */
  start(element: ElementId, p: THREE.Vector3Like, leaving = false): void {
    for (const c of this.circles) c.release();
    const circle = this.circles[this.next];
    this.next = (this.next + 1) % this.circles.length;
    circle.root.position.set(p.x, 0, p.z);
    circle.start(element, leaving);
  }

  update(p: THREE.Vector3Like, summon: number, hand: THREE.Vector3, dt: number): void {
    for (const c of this.circles) c.update(p, summon, hand, dt);
  }
}
