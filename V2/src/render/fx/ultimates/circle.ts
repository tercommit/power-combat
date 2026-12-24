/** Préparation d'une ultime : grand cercle de runes et énergie aspirée vers le mage. */
import * as THREE from 'three';
import { ELEMENT_ORDER, type ElementId } from '../../../sim/elements';
import { COLOR, CORE, NOISE, clamp01, fxTime, smooth } from '../shared';
import { HASH, RING_NOISE, seeded, shader } from './common';

const RADIUS = 3.3;
const FADE = 0.75;
const STREAKS = 70;
/** Compense la clarté propre à chaque couleur. */
const GAIN: Record<ElementId, number> = {
  fire: 0.9,
  lightning: 0.95,
  ice: 0.6,
  earth: 0.65,
  wind: 0.5,
};

const FLAT_VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FLOOR = /* glsl */ `
uniform float uTime, uOpen, uFade, uElement, uSky;
uniform vec3 uColor, uCore;
varying vec2 vP;
${NOISE}
const float TAU = 6.28318;
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
/** Replie dans un secteur symétrique : x le long de l'axe, y >= 0. */
vec2 fold(vec2 p, float n) {
  float a = atan(p.y, p.x), w = TAU / n;
  a = abs(mod(a + w * 0.5, w) - w * 0.5);
  return length(p) * vec2(cos(a), sin(a));
}
float line(float d, float w) {
  float aa = fwidth(d) + 0.0015;
  return (1.0 - smoothstep(w, w + aa, d)) + 0.2 * exp(-max(d, 0.0) * 32.0);
}
vec2 node(float i, vec2 h) { return vec2(mod(i, 2.0) * 2.0 - 1.0, floor(i / 2.0) - 1.0) * h; }
float glyphs(vec2 p, float r, float radius, float n, float size) {
  float a = atan(p.y, p.x) / TAU * n, id = floor(a) + uElement * 31.0 + n;
  vec2 q = vec2((fract(a) - 0.5) * TAU * radius / n, r - radius), h = vec2(0.6, 1.0) * size;
  float d = seg(q, node(floor(hash21(vec2(id, 1.7)) * 2.0), h), node(4.0 + floor(hash21(vec2(id, 5.1)) * 2.0), h));
  for (float i = 0.0; i < 3.0; i++) {
    float s = floor(hash21(vec2(id, i + 2.3)) * 6.0);
    d = min(d, seg(q, node(s, h), node(mod(s + 1.0 + floor(hash21(vec2(i + 8.1, id)) * 5.0), 6.0), h)));
  }
  return line(d, 0.004) * smoothstep(size * 1.7, size * 1.3, abs(r - radius));
}
void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  // Branches de l'étoile selon l'élément : 3, 7, 6, 4 et 5.
  float n = uElement < 0.5 ? 3.0 : uElement < 1.5 ? 7.0 : uElement < 2.5 ? 6.0 : uElement < 3.5 ? 4.0 : 5.0;
  float v = 0.0, hot = 0.0;
  float open = smoothstep(0.0, 0.6, uOpen), inner = smoothstep(0.25, 0.9, uOpen);
  vec2 p1 = rot(uTime * 0.5 + (1.0 - uOpen) * 3.0) * vP, p2 = rot(-uTime * 0.7 - (1.0 - uOpen) * 4.0) * vP;
  float pen = smoothstep(open * 1.1, open * 1.1 - 0.1, fract(atan(p1.y, p1.x) / TAU));
  v += (line(abs(r - 0.975), 0.01) + line(abs(r - 0.94), 0.003) + line(abs(r - 0.79), 0.005)) * pen;
  v += glyphs(p1, r, 0.865, 40.0, 0.042) * pen * 1.2;
  if (uSky < 0.5) {
    // Deux polygones étoilés contrarotatifs et leurs sceaux satellites.
    vec2 f = fold(p2, n), g = fold(rot(TAU * 0.5 / n) * p2, n);
    float edge = 0.79 * cos(3.14159 / max(n, 4.0));
    float star = min(seg(f, vec2(0.79, 0.0), vec2(0.36 * cos(3.14159 / n), 0.36 * sin(3.14159 / n))), abs(max(g.x, 0.0) - edge * 0.72));
    v += line(star, 0.006) * inner * step(r, 0.79);
    float moon = length(f - vec2(0.62, 0.0));
    v += (line(abs(moon - 0.1), 0.005) + line(abs(moon - 0.045), 0.004)) * inner;
    v += (line(abs(r - 0.36), 0.006) + line(abs(r - 0.33), 0.003)) * inner;
    v += glyphs(rot(uTime * 1.1) * vP, r, 0.27, 12.0, 0.032) * inner;
    hot = exp(-r * 7.0) * inner + line(star, 0.004) * inner * step(r, 0.79) * 0.5;
    v += 0.07 * open;
  }
  float grain = fbm(vP * 5.0 + uElement * 9.0) + 0.1;
  float keep = smoothstep(uFade * 1.3 - 0.15, uFade * 1.3, grain);
  float shade = uSky > 0.5 ? 0.0 : 0.6 * open * smoothstep(1.0, 0.9, r) * keep * (1.0 - uFade);
  gl_FragColor = vec4((uColor * v * 1.5 + uCore * hot * 0.6) * keep * (1.0 - uFade * uFade), shade);
}`;

const CURTAIN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const CURTAIN = /* glsl */ `
uniform float uTime, uOpen, uFade;
uniform vec3 uColor;
varying vec2 vUv;
${NOISE}
${RING_NOISE}
void main() {
  float s = ringNoise(vUv.x, uTime * 1.5, 70.0) * ringNoise(vUv.x, vUv.y * 2.0 - uTime * 3.0, 160.0);
  float v = pow(1.0 - clamp(vUv.y, 0.0, 1.0), 2.0) * (0.05 + 1.1 * s) * uOpen * (1.0 - uFade);
  gl_FragColor = vec4(uColor * v * 0.7, 0.0);
}`;

/** Filets d'énergie qui convergent en spirale vers la poitrine du mage. */
const STREAK_VERTEX = /* glsl */ `
attribute float aSeed;
uniform float uTime, uOpen;
uniform vec3 uHeart;
varying vec3 vS;
${HASH}
vec3 at(float t, float s) {
  float a = h1(s) * 6.28318 + t * (2.6 + h1(s + 7.0) * 1.5);
  float r = (3.0 + 4.5 * h1(s + 3.0)) * pow(1.0 - t, 1.4) + 0.12;
  float y = mix(h1(s + 5.0) * 3.4 + 0.05, uHeart.y, t * t * (3.0 - 2.0 * t));
  return vec3(uHeart.x + cos(a) * r, y, uHeart.z + sin(a) * r);
}
void main() {
  float life = 0.5 + 0.3 * h1(aSeed + 11.0);
  float clock = uTime / life + h1(aSeed + 13.0);
  float turn = floor(clock) * 17.0 + aSeed, t = fract(clock);
  float head = pow(t, 1.5), k = clamp(head - (1.0 - position.x) * 0.16, 0.0, 1.0);
  vec4 a = viewMatrix * vec4(at(k, turn), 1.0);
  vec4 b = viewMatrix * vec4(at(min(1.0, k + 0.02), turn), 1.0);
  vec2 d = b.xy - a.xy;
  d /= max(length(d), 1e-4);
  a.xy += vec2(-d.y, d.x) * position.y * 0.02 * position.x;
  gl_Position = projectionMatrix * a;
  vS = vec3(position.x, position.y, smoothstep(0.0, 0.2, t) * smoothstep(0.05, 0.3, uOpen) * smoothstep(1.5, 4.5, -a.z));
}`;
const STREAK = /* glsl */ `
uniform vec3 uColor, uCore;
varying vec3 vS;
void main() {
  float v = vS.x * vS.x * (1.0 - abs(vS.y)) * vS.z;
  gl_FragColor = vec4((uColor * 2.4 + uCore * 1.2 * vS.x) * v, 0.0);
}`;

export class SummonCircle {
  readonly root = new THREE.Group();
  /** Dissipation : 0 pendant la préparation, 1 une fois disparu. */
  private fade = 1;
  private readonly floating = new THREE.Group();
  private readonly streaks: THREE.Mesh;
  private readonly uniforms = {
    uTime: fxTime,
    uOpen: { value: 0 },
    uFade: { value: 0 },
    uElement: { value: 0 },
    uColor: { value: new THREE.Color() },
    uCore: { value: new THREE.Color() },
    uHeart: { value: new THREE.Vector3() },
  };

  constructor() {
    const { uniforms } = this;
    const flat = (inner: number) => new THREE.RingGeometry(inner, 1, 56, 7).rotateX(-Math.PI / 2);
    const disc = new THREE.Mesh(
      flat(0),
      shader({ ...uniforms, uSky: { value: 0 } }, FLAT_VERTEX, FLOOR),
    );
    disc.position.y = 0.05;
    disc.scale.set(RADIUS, 1, RADIUS);
    disc.renderOrder = 2;
    const curtain = new THREE.Mesh(
      new THREE.CylinderGeometry(RADIUS * 1.03, RADIUS * 0.97, 1.5, 56, 3, true).translate(
        0,
        0.75,
        0,
      ),
      shader(uniforms, CURTAIN_VERTEX, CURTAIN),
    );
    curtain.renderOrder = 3;
    const band = flat(0.76);
    const sky = shader({ ...uniforms, uSky: { value: 1 } }, FLAT_VERTEX, FLOOR);
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(band, sky);
      ring.renderOrder = 3;
      this.floating.add(ring);
    }
    this.streaks = new THREE.Mesh(
      seeded(new THREE.PlaneGeometry(1, 2, 8, 1).translate(0.5, 0, 0), STREAKS),
      shader(uniforms, STREAK_VERTEX, STREAK),
    );
    this.streaks.renderOrder = 6;
    this.root.add(disc, curtain, this.floating, this.streaks);
  }

  /** `windup` : avancement de la préparation, 0 s'il n'y en a pas (le cercle se dissipe). */
  update(
    element: ElementId,
    p: THREE.Vector3Like,
    windup: number,
    heart: THREE.Vector3,
    dt: number,
  ): void {
    const u = this.uniforms;
    if (windup > 0) {
      this.fade = 0;
      u.uOpen.value = windup;
      u.uElement.value = ELEMENT_ORDER.indexOf(element);
      const gain = GAIN[element];
      u.uColor.value.copy(COLOR[element]).multiplyScalar(gain);
      u.uCore.value.copy(CORE[element]).multiplyScalar(gain);
      this.root.position.set(p.x, 0, p.z);
    } else this.fade = Math.min(1, this.fade + dt / FADE);
    this.root.visible = this.fade < 1;
    if (!this.root.visible) return;
    u.uFade.value = this.fade;
    u.uHeart.value.copy(heart);
    this.root.scale.set(1 + 0.25 * this.fade, 1, 1 + 0.25 * this.fade);
    this.streaks.visible = windup > 0;
    // Deux couronnes de runes montent en se resserrant, puis éclatent vers l'extérieur.
    this.floating.children.forEach((ring, i) => {
      const k = clamp01(windup * 1.25 - i * 0.2);
      ring.visible = k > 0 || this.fade > 0;
      const r = this.fade > 0 ? 0.4 + 2.4 * this.fade : 1.35 - 0.95 * smooth(0, 1, k);
      ring.scale.set(r, 1, r);
      ring.position.y = this.fade > 0 ? 1.5 + i * 0.7 : 0.15 + (1.4 + i * 0.7) * smooth(0, 0.8, k);
      ring.rotation.set(0.12 * (i ? 1 : -1), 0, 0.1);
    });
  }

  reset(): void {
    this.fade = 1;
    this.root.visible = false;
  }
}
