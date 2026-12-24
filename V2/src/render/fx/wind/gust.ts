/** Bourrasque : front d'air qui balaie le cône réel (portée et angle de la simulation). */
import * as THREE from 'three';
import { ZONES } from '../../../sim/spells';
import type { World, Zone } from '../../../sim/world';
import type { Fx } from '../context';
import { COLOR, NOISE, PREMULTIPLIED, clamp01, rand } from '../shared';
import { WIND_DUST, WIND_STREAK } from './styles';

const POOL = 3;
const FADE = 0.8;
const RANGE = ZONES.gust.radius;
/** Demi-angle : la simulation accepte un cosinus supérieur à 0,78. */
const HALF = Math.acos(0.78);
const LAYERS = 5;
const STREAKS = 40;

/** Rayon atteint par le front : il traverse le cône pendant la vie de la zone. */
const FRONT = /* glsl */ `
uniform float uAge;
float front(float t) {
  float k = clamp(t / ${(ZONES.gust.life * 0.85).toFixed(3)}, 0.0, 1.0);
  return 0.7 + ${(RANGE - 0.7).toFixed(1)} * (1.0 - (1.0 - k) * (1.0 - k));
}
`;

const WAVE_VERTEX = /* glsl */ `
attribute float aLayer;
varying vec4 vW;
${FRONT}
void main() {
  float a = mix(-1.0, 1.0, position.x) * ${HALF.toFixed(4)}, v = position.y;
  float r, y;
  float f = front(uAge - max(0.0, aLayer - 1.0) * 0.035);
  if (aLayer < 0.5) {
    // Nappe rasante derrière le front.
    r = mix(max(0.7, f - 4.5), f, v);
    y = 0.09;
  } else {
    // Rouleaux d'air dressés, recourbés vers l'avant.
    float h = (0.55 + f * 0.17) * (1.0 - 0.12 * aLayer) * (0.8 + 0.2 * cos(a * 2.0));
    r = f - (aLayer - 1.0) * 0.65 + 0.75 * v * v - 0.25;
    y = v * h;
  }
  vW = vec4(position.x, v, aLayer, r);
  vec4 mv = modelViewMatrix * vec4(sin(a) * r, y, cos(a) * r, 1.0);
  gl_Position = projectionMatrix * mv;
}`;
const WAVE_FRAGMENT = /* glsl */ `
uniform float uSeed;
varying vec4 vW;
${NOISE}
${FRONT}
void main() {
  float u = vW.x, v = clamp(vW.y, 0.0, 1.0), layer = vW.z, r = vW.w;
  float sides = smoothstep(0.0, 0.07, u) * smoothstep(1.0, 0.93, u);
  float life = smoothstep(${FADE.toFixed(1)}, 0.3, uAge) * smoothstep(0.0, 0.05, uAge);
  vec3 color;
  float cover;
  if (layer < 0.5) {
    float n = fbm(vec2(u * 22.0 + uSeed, r * 0.9 - uAge * 16.0));
    float lanes = smoothstep(0.45, 0.72, n);
    color = vec3(0.16, 0.85, 0.6) * lanes * v * 0.75;
    cover = lanes * v * 0.25;
  } else {
    float n = fbm(vec2(u * 7.0 + v * 2.0 + layer * 7.0 + uSeed, v * 9.0 - uAge * 7.0 + u * 3.0));
    float streak = smoothstep(0.42, 0.78, n);
    float crest = smoothstep(0.86, 0.95, v) * smoothstep(1.0, 0.97, v);
    float body = smoothstep(0.0, 0.12, v) * smoothstep(1.0, 0.55, v);
    color = vec3(0.12, 0.72, 0.52) * (0.1 + 0.8 * streak) * body + vec3(0.35, 1.1, 0.85) * crest * (0.2 + streak);
    color *= 1.0 - 0.17 * (layer - 1.0);
    cover = (0.06 + 0.2 * streak) * body;
  }
  float k = sides * life;
  gl_FragColor = vec4(color * k, cover * k);
}`;

const STREAK_VERTEX = /* glsl */ `
attribute float aIndex;
uniform float uSeed;
varying vec3 vS;
${FRONT}
float h1(float n) { return fract(sin(n * 12.9898 + uSeed) * 43758.5453); }
void main() {
  float id = aIndex, s = position.x;
  float a0 = mix(-1.0, 1.0, h1(id)) * ${(HALF * 0.95).toFixed(4)};
  float delay = h1(id + 40.0) * 0.22;
  float t = uAge - delay - (1.0 - s) * 0.11;
  float f = front(max(0.0, t)) * (0.8 + 0.2 * h1(id + 9.0));
  // Les filets ondulent et certains bouclent sur eux-mêmes.
  float curl = step(0.7, h1(id + 77.0));
  float phase = f * 1.6 + id;
  float a = a0 + sin(phase) * 0.05;
  float y = 0.15 + h1(id + 20.0) * (0.35 + f * 0.17) + sin(phase * 1.3) * 0.06 + curl * sin(f * 2.6) * 0.3;
  vec3 p = vec3(sin(a) * f, max(0.06, y), cos(a) * f);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  mv.y += position.y * (0.012 + 0.022 * h1(id + 3.0)) * s;
  vS = vec3(s, position.y, step(0.0, t) * smoothstep(${FADE.toFixed(1)}, 0.35, uAge));
  gl_Position = projectionMatrix * mv;
}`;
const STREAK_FRAGMENT = /* glsl */ `
varying vec3 vS;
void main() {
  float s = clamp(vS.x, 0.0, 1.0);
  float a = s * s * smoothstep(1.0, 0.93, s) * max(0.0, 1.0 - abs(vS.y)) * vS.z;
  gl_FragColor = vec4(vec3(0.75, 1.9, 1.55) * a, 0.0);
}`;

function instanced(base: THREE.BufferGeometry, name: string, count: number) {
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(base.getIndex());
  g.setAttribute('position', base.getAttribute('position'));
  const ids = Float32Array.from({ length: count }, (_, i) => i);
  g.setAttribute(name, new THREE.InstancedBufferAttribute(ids, 1));
  g.instanceCount = count;
  return g;
}

class GustView {
  readonly root = new THREE.Group();
  id = -1;
  private readonly uniforms = { uAge: { value: FADE }, uSeed: { value: 0 } };

  constructor(shapes: THREE.BufferGeometry[]) {
    const shaders = [
      [WAVE_VERTEX, WAVE_FRAGMENT],
      [STREAK_VERTEX, STREAK_FRAGMENT],
    ];
    shapes.forEach((shape, i) => {
      const [vertexShader, fragmentShader] = shaders[i];
      const mesh = new THREE.Mesh(
        shape,
        new THREE.ShaderMaterial({
          ...PREMULTIPLIED,
          uniforms: this.uniforms,
          side: THREE.DoubleSide,
          vertexShader,
          fragmentShader,
        }),
      );
      mesh.renderOrder = 4 + i;
      this.root.add(mesh);
    });
  }

  start(z: Zone, fx: Fx): void {
    this.id = z.id;
    this.uniforms.uAge.value = 0;
    this.uniforms.uSeed.value = rand(0, 50);
    this.root.rotation.y = z.yaw;
    // La zone s'ouvre un mètre devant le mage ; le cône part du mage lui-même.
    const x = z.pos.x - Math.sin(z.yaw);
    const y = z.pos.z - Math.cos(z.yaw);
    this.root.position.set(x, 0, y);
    for (let i = 0; i < 34; i++) {
      const a = z.yaw + rand(-HALF, HALF);
      const r = rand(0.6, RANGE * 0.7);
      const v = rand(5, 11);
      const style = i % 3 ? WIND_STREAK : WIND_DUST;
      fx.particles.emit(
        x + Math.sin(a) * r,
        rand(0.1, 1.2),
        y + Math.cos(a) * r,
        Math.sin(a) * v,
        rand(0, 1.2),
        Math.cos(a) * v,
        style,
        (r / RANGE) * 0.25,
      );
    }
    fx.lights.add(
      { x: x + Math.sin(z.yaw) * 2, y: 1, z: y + Math.cos(z.yaw) * 2 },
      COLOR.wind,
      14,
      0.5,
      10,
    );
    fx.shake(0.035);
  }

  update(dt: number): void {
    const age = (this.uniforms.uAge.value += dt);
    this.root.visible = clamp01(age / FADE) < 1;
    if (!this.root.visible) this.id = -1;
  }

  clear(): void {
    this.uniforms.uAge.value = FADE;
  }
}

export class Gusts {
  readonly root = new THREE.Group();
  private readonly views: GustView[];

  constructor(private readonly fx: Fx) {
    const shapes = [
      instanced(new THREE.PlaneGeometry(1, 1, 30, 7).translate(0.5, 0.5, 0), 'aLayer', LAYERS),
      instanced(new THREE.PlaneGeometry(1, 2, 14, 1).translate(0.5, 0, 0), 'aIndex', STREAKS),
    ];
    this.views = Array.from({ length: POOL }, () => new GustView(shapes));
    this.root.add(...this.views.map((v) => v.root));
  }

  update(w: World, dt: number): void {
    for (const z of w.zones)
      if (z.spell === 'gust' && !this.views.some((v) => v.id === z.id))
        this.views.find((v) => v.id === -1)?.start(z, this.fx);
    for (const v of this.views) v.update(dt);
  }

  reset(): void {
    for (const v of this.views) v.clear();
  }
}
