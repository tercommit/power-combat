/**
 * Effets collés au corps : flammes, petits arcs et poussières de
 * dissolution. Tout est animé dans les shaders ; un seul appel de dessin par effet.
 */
import * as THREE from 'three';
import { createRandom } from '../arena/geometry';
import { NOISE } from '../arena/glsl';
import { fxTime } from '../fx/shared';

const FLAMES = 34;
const ARCS = 8;
const MOTES = 60;
const ARC_STEPS = 9;

const BODY = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform vec3 uFeet;
uniform vec3 uAxis;
uniform float uAmount;
uniform vec3 uGlowColor;
${NOISE}
/** Point du corps : h de 0 (pieds) à 1 (sommet du crâne), à la distance r de l'axe. */
vec3 onBody(float h, float angle, float r) {
  vec3 axis = normalize(uAxis);
  vec3 side = normalize(cross(axis, abs(axis.y) > 0.8 ? vec3(0, 0, 1) : vec3(0, 1, 0)));
  vec3 front = cross(axis, side);
  return uFeet + uAxis * h + (side * cos(angle) + front * sin(angle)) * r;
}`;

const FLAME_VERTEX = /* glsl */ `
varying vec2 vUv;
varying float vLife;
varying float vSeed;
void main() {
  float s = aSeed;
  float clock = uTime * (0.95 + 0.6 * hash1(s)) + hash1(s + 3.0);
  float life = fract(clock);
  float turn = floor(clock) * 1.37 + s;
  float h = mix(0.12, 1.0, sqrt(hash1(turn + 1.0)));
  // Plus serré à la tête et aux jambes qu'aux épaules.
  float r = 0.08 + 0.2 * sin(3.1416 * clamp(h * 0.95, 0.0, 1.0));
  vec3 p = onBody(h, hash1(turn + 2.0) * 6.2831, r);
  p.y += life * (0.25 + 0.45 * hash1(turn + 4.0));
  p.x += sin(uTime * 5.0 + s) * 0.05 * life;
  float size = mix(0.2, 0.34, hash1(turn + 5.0)) * sin(3.1416 * pow(life, 0.55));
  size *= smoothstep(0.0, 0.3, uAmount);
  vUv = position.xy * 2.0;
  vLife = life;
  vSeed = s;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.xy += position.xy * vec2(size, size * 1.9);
  gl_Position = projectionMatrix * mv;
}`;

const FLAME_FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying float vLife;
varying float vSeed;
uniform float uTime;
void main() {
  vec2 p = vUv;
  p.x += sin(p.y * 3.0 - uTime * 9.0 + vSeed) * 0.16 * (p.y + 1.0) * 0.5;
  // Goutte pointue vers le haut.
  float width = 0.78 * sqrt(clamp((p.y + 1.0) * 1.6, 0.0, 1.0)) * (1.0 - smoothstep(-0.5, 1.0, p.y));
  float d = abs(p.x) / max(width, 0.001);
  if (d > 1.0 || p.y > 0.98) discard;
  float heat = (1.0 - d) * (1.0 - vLife * 0.75) * (0.75 - p.y * 0.55);
  vec3 color = mix(vec3(1.5, 0.16, 0.02), vec3(2.3, 0.75, 0.1), smoothstep(0.08, 0.35, heat));
  color = mix(color, vec3(2.6, 1.9, 0.75), smoothstep(0.38, 0.72, heat));
  gl_FragColor = vec4(color, smoothstep(1.0, 0.7, d) * 0.85 * smoothstep(1.0, 0.7, vLife));
}`;

const ARC_VERTEX = /* glsl */ `
varying float vSide;
varying float vGlow;
vec3 along(float s, float turn, float t) {
  float a0 = hash1(turn + 1.0) * 6.2831;
  float a1 = a0 + (hash1(turn + 2.0) - 0.5) * 2.6;
  float h0 = hash1(turn + 3.0);
  float h1 = clamp(h0 + (hash1(turn + 4.0) - 0.5) * 0.9, 0.05, 1.05);
  float bow = sin(3.1416 * t);
  float n = floor(t * STEPS + 0.5);
  float j = (hash1(turn + n * 3.1) - 0.5) * bow;
  float k = (hash1(turn + n * 5.7) - 0.5) * bow;
  return onBody(mix(h0, h1, t) + j * 0.12, mix(a0, a1, t) + k * 0.7, 0.24 + bow * 0.16 + k * 0.12);
}
void main() {
  float s = aSeed;
  // Chaque arc se retrace environ 9 fois par seconde, en décalé.
  float clock = uTime * (7.5 + 3.0 * hash1(s)) + s;
  float turn = floor(clock) * 7.31 + s;
  float t = position.x;
  vec4 a = viewMatrix * vec4(along(s, turn, t), 1.0);
  vec4 b = viewMatrix * vec4(along(s, turn, t + (t > 0.95 ? -1.0 : 1.0) / STEPS), 1.0);
  vec2 dir = normalize(b.xy - a.xy + 1e-5) * (t > 0.95 ? -1.0 : 1.0);
  float width = max(0.034, -a.z * 0.0042) * (1.0 - 0.7 * abs(t * 2.0 - 1.0));
  float on = smoothstep(0.0, 0.15, uAmount);
  a.xy += vec2(-dir.y, dir.x) * position.y * width * on;
  a.z += 0.05;
  vSide = position.y;
  vGlow = (1.0 - 0.6 * fract(clock)) * on;
  gl_Position = projectionMatrix * a;
}`;

const ARC_FRAGMENT = /* glsl */ `
varying float vSide;
varying float vGlow;
void main() {
  float d = abs(vSide);
  vec3 color = vec3(0.9, 0.55, 2.4) * (1.0 - d) + vec3(2.4, 2.3, 2.6) * smoothstep(0.45, 0.1, d);
  gl_FragColor = vec4(color * vGlow, 1.0);
}`;

const MOTE_VERTEX = /* glsl */ `
varying vec2 vUv;
varying float vGlow;
void main() {
  float s = aSeed;
  // uAmount : +p = dissolution (vers le haut), -p = réapparition (vers le corps).
  float p = uAmount;
  float h = hash1(s + 1.0);
  float local = clamp(abs(p) * 1.9 - h * 0.9, 0.0, 1.0);
  float away = p > 0.0 ? local : 1.0 - local;
  float angle = hash1(s + 2.0) * 6.2831 + away * 2.5;
  vec3 q = onBody(h, angle, 0.12 + away * (0.35 + 0.5 * hash1(s + 3.0)));
  q.y += away * (0.5 + 1.1 * hash1(s + 4.0)) * (p > 0.0 ? 1.0 : 0.6);
  float shown = sin(3.1416 * local) * step(0.001, abs(p));
  vUv = position.xy * 2.0;
  vGlow = shown;
  vec4 mv = viewMatrix * vec4(q, 1.0);
  mv.xy += position.xy * shown * max(0.05 + 0.09 * hash1(s + 5.0), -mv.z * 0.006);
  gl_Position = projectionMatrix * mv;
}`;

const MOTE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying float vGlow;
uniform vec3 uGlowColor;
void main() {
  // Petits losanges à la couleur de l'élément.
  float d = abs(vUv.x) + abs(vUv.y);
  gl_FragColor = vec4((uGlowColor * 1.2 + 0.25) * smoothstep(1.0, 0.25, d) * vGlow, 1.0);
}`;

export class BodyFx {
  /** Milieu des chevilles, et axe jusqu'au sommet du crâne. */
  readonly feet = new THREE.Vector3();
  readonly axis = new THREE.Vector3(0, 1.75, 0);
  /** Force de chaque effet ; motes : + dissolution, - réapparition. */
  readonly burn = { value: 0 };
  readonly shock = { value: 0 };
  readonly motes = { value: 0 };
  private readonly meshes: { mesh: THREE.Mesh; amount: { value: number } }[] = [];

  constructor(parent: THREE.Object3D, glow: { value: THREE.Color }) {
    const quad = new THREE.PlaneGeometry(1, 1);
    const strip = new THREE.PlaneGeometry(1, 2, ARC_STEPS, 1).translate(0.5, 0, 0);
    const add = (
      base: THREE.BufferGeometry,
      count: number,
      vertexShader: string,
      fragmentShader: string,
      amount: { value: number },
      blending: THREE.Blending,
    ) => {
      const random = createRandom(count);
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.index = base.index;
      geometry.setAttribute('position', base.attributes.position);
      const seeds = Float32Array.from({ length: count }, () => random(0, 60));
      geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
      geometry.instanceCount = count;
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.ShaderMaterial({
          defines: { STEPS: `${ARC_STEPS}.0` },
          uniforms: {
            uTime: fxTime,
            uFeet: { value: this.feet },
            uAxis: { value: this.axis },
            uAmount: amount,
            uGlowColor: glow,
          },
          vertexShader: BODY + vertexShader,
          fragmentShader,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending,
        }),
      );
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      this.meshes.push({ mesh, amount });
      parent.add(mesh);
    };
    add(quad, FLAMES, FLAME_VERTEX, FLAME_FRAGMENT, this.burn, THREE.NormalBlending);
    add(strip, ARCS, ARC_VERTEX, ARC_FRAGMENT, this.shock, THREE.AdditiveBlending);
    add(quad, MOTES, MOTE_VERTEX, MOTE_FRAGMENT, this.motes, THREE.AdditiveBlending);
  }

  /** Ne dessine que les effets en cours ; `all` : tout, pour compiler les shaders. */
  update(all: boolean): void {
    for (const { mesh, amount } of this.meshes) mesh.visible = all || amount.value !== 0;
  }
}
