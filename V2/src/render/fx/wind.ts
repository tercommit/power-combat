/** Vent : tornade en nappes tournantes, rubans de lumière et débris en orbite. */
import * as THREE from 'three';
import { ZONES } from '../../sim/spells';
import type { SimEvent, World, Zone } from '../../sim/world';
import type { Fx, FxModule } from './context';
import { Mark } from './decals';
import { FIRE_EMBER, FIRE_FLOAT } from './fire';
import { Shape, type Style } from './particles';
import { COLOR, NOISE, PREMULTIPLIED, clamp01, fxTime, hdr, rand, smooth } from './shared';

const POOL = 6;
const LAYERS = 3;
const RIBBONS = 7;
const DEBRIS = 34;

export const WIND_STREAK: Style = {
  shape: Shape.Spark,
  color: hdr('#74ffd2', 1.6),
  life: 0.5,
  size: [0.02, 0.005],
  drag: 2.5,
  stretch: 0.07,
};
export const WIND_MOTE: Style = {
  shape: Shape.Glow,
  color: hdr('#7dffd6', 2.5),
  life: 0.9,
  size: [0.045, 0.01],
  gravity: -0.6,
  drag: 2,
};
export const WIND_DUST: Style = {
  shape: Shape.Smoke,
  color: hdr('#6f8f8a', 0.36),
  opacity: 0.28,
  life: 1.2,
  size: [0.25, 0.8],
  gravity: -0.3,
  drag: 1.6,
};

/** Profil commun : rayon selon la hauteur et balancement de l'axe. */
const FUNNEL = /* glsl */ `
uniform float uTime, uGrow, uSeed, uFire;
float radiusAt(float h) { return (0.2 + 1.25 * pow(h, 1.35) + 0.22 * exp(-h * 14.0)) * (0.35 + 0.65 * uGrow); }
vec3 axisAt(float h) {
  float t = uTime * 2.3 + uSeed;
  return vec3(sin(t - h * 3.0) * 0.26 * h, h * 4.1 * uGrow, cos(t * 0.8 - h * 3.6) * 0.26 * h);
}
`;

const FUNNEL_VERTEX = /* glsl */ `
attribute float aLayer;
varying vec3 vF;
varying float vFacing;
${FUNNEL}
void main() {
  float h = uv.y, a = uv.x * 6.28318;
  vec3 radial = vec3(cos(a), 0.0, sin(a));
  float r = radiusAt(h) * (1.0 - aLayer * 0.24);
  vec4 mv = modelViewMatrix * vec4(axisAt(h) + radial * r, 1.0);
  vF = vec3(uv, aLayer);
  vFacing = abs(dot(normalize((modelViewMatrix * vec4(radial, 0.0)).xyz), normalize(mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`;
const FUNNEL_FRAGMENT = /* glsl */ `
uniform float uAlpha;
varying vec3 vF;
varying float vFacing;
${NOISE}
${FUNNEL}
// Bruit qui se raccorde sur le tour (x de 0 à 1).
float ringNoise(float x, float y, float n) {
  float ix = floor(x * n), fx = fract(x * n), iy = floor(y), fy = fract(y);
  fx = fx * fx * (3.0 - 2.0 * fx); fy = fy * fy * (3.0 - 2.0 * fy);
  float x0 = mod(ix, n), x1 = mod(ix + 1.0, n);
  return mix(mix(hash21(vec2(x0, iy)), hash21(vec2(x1, iy)), fx),
             mix(hash21(vec2(x0, iy + 1.0)), hash21(vec2(x1, iy + 1.0)), fx), fy);
}
void main() {
  float h = vF.y, layer = vF.z;
  float spin = vF.x + uTime * (0.85 + layer * 0.35) + h * 1.4 + uSeed;
  float rise = h * 5.0 - uTime * 1.6;
  float n = ringNoise(spin, h * 13.0 - uTime * 2.0 + layer * 9.0, 5.0) * 0.6
          + ringNoise(spin * 1.0, h * 30.0 - uTime * 4.0, 9.0) * 0.4;
  float ends = smoothstep(0.0, 0.05, h) * smoothstep(1.0, 0.55, h);
  float soft = smoothstep(0.02, 0.6, vFacing);
  // Air : fines stries vives sur une brume sombre.
  float streak = smoothstep(0.52, 0.86, n);
  vec3 air = vec3(0.05, 0.50, 0.36) * (0.12 + streak * 0.75) + vec3(0.45, 1.0, 0.8) * pow(streak, 4.0) * 0.6;
  // Feu : langues qui montent en tournant.
  float f = ringNoise(spin * 1.0, rise * 1.3, 6.0) * 0.65 + ringNoise(spin, rise * 3.0 + 4.0, 13.0) * 0.35;
  float body = f - 0.41 - h * 0.12 + layer * 0.05;
  float cover = mix(0.10 + 0.24 * n, 0.75 * smoothstep(-0.03, 0.09, body), uFire);
  float heat = smoothstep(0.0, 0.34, body);
  vec3 flame = mix(vec3(0.8, 0.055, 0.008), vec3(1.9, 0.36, 0.025), heat);
  flame = mix(flame, vec3(2.7, 1.05, 0.15), smoothstep(0.6, 1.0, heat) * (1.0 - h * 0.6));
  flame *= smoothstep(-0.03, 0.09, body) * 0.55;
  vec3 color = mix(air, flame, uFire);
  gl_FragColor = vec4(color * ends * soft * uAlpha, cover * ends * soft * uAlpha);
}`;

const RIBBON_VERTEX = /* glsl */ `
attribute float aIndex;
varying vec2 vR;
${FUNNEL}
void main() {
  float s = position.x, id = aIndex / ${RIBBONS.toFixed(1)};
  float cycle = fract(uTime * (0.42 + 0.2 * fract(id * 5.3)) + id * 3.7);
  float h = clamp(cycle * 1.25 - 0.18 + s * 0.2, 0.0, 1.0);
  float a = id * 6.283 + uTime * 5.5 + s * 2.6 + uSeed;
  float r = radiusAt(h) * (1.05 + 0.18 * fract(id * 9.1));
  vec3 p = axisAt(h) + vec3(cos(-a) * r, 0.0, sin(-a) * r);
  p.y += position.y * (0.016 + 0.028 * h);
  vR = vec2(s, sin(3.1416 * s) * smoothstep(0.0, 0.2, cycle) * smoothstep(1.0, 0.7, cycle));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const RIBBON_FRAGMENT = /* glsl */ `
uniform float uAlpha, uFire;
varying vec2 vR;
void main() {
  vec3 color = mix(vec3(0.3, 1.7, 1.2), vec3(2.0, 0.6, 0.08), uFire);
  gl_FragColor = vec4(color * vR.y * pow(vR.x, 0.7) * uAlpha, 0.0);
}`;

const DEBRIS_VERTEX = /* glsl */ `
attribute float aIndex;
varying float vShade;
varying float vHot;
${FUNNEL}
void main() {
  float s = fract(sin(aIndex * 12.9898) * 43758.5453), s2 = fract(s * 91.7), s3 = fract(s * 37.3);
  float cycle = fract(uTime * (0.16 + 0.16 * s) + s2);
  float h = pow(cycle, 0.8) * 0.92;
  float a = -(uTime * (4.6 - 2.0 * h) + s3 * 6.283);
  float r = radiusAt(h) * (1.05 + 0.75 * s2) + 0.15 * s;
  float spin = uTime * (3.0 + 8.0 * s);
  vec3 q = position * (0.035 + 0.075 * s3 * s3 + 0.02) * smoothstep(0.0, 0.1, cycle) * smoothstep(1.0, 0.85, cycle) * uGrow;
  float c = cos(spin), n = sin(spin);
  q.xy = mat2(c, n, -n, c) * q.xy;
  q.yz = mat2(c, n, -n, c) * q.yz;
  vShade = 0.35 + 0.65 * fract(position.x * 3.1 + position.y * 5.7 + spin * 0.16);
  vHot = step(0.45, s2);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(axisAt(h) + vec3(cos(a) * r, 0.06, sin(a) * r) + q, 1.0);
}`;
const DEBRIS_FRAGMENT = /* glsl */ `
uniform float uFire;
varying float vShade;
varying float vHot;
void main() {
  vec3 rock = mix(vec3(0.10, 0.16, 0.17), vec3(0.18, 0.95, 0.66) * 1.3, vHot * 0.55);
  vec3 ember = mix(vec3(0.13, 0.05, 0.03), vec3(3.2, 0.75, 0.10), vHot);
  gl_FragColor = vec4(mix(rock, ember, uFire) * vShade, 1.0);
}`;

const instanced = (base: THREE.BufferGeometry, name: string, count: number) => {
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(base.getIndex());
  g.setAttribute('position', base.getAttribute('position'));
  g.setAttribute('uv', base.getAttribute('uv'));
  const ids = Float32Array.from({ length: count }, (_, i) => i);
  g.setAttribute(name, new THREE.InstancedBufferAttribute(ids, 1));
  g.instanceCount = count;
  return g;
};

const TORNADO_LIFE = ZONES.tornado.life;
const TORNADO_RADIUS = ZONES.tornado.radius;

class TornadoView {
  readonly root = new THREE.Group();
  id = -1;
  leaving = 0;
  private dust = 0;
  private swirl = 0;
  private readonly uniforms = {
    uTime: fxTime,
    uGrow: { value: 0 },
    uSeed: { value: 0 },
    uFire: { value: 0 },
    uAlpha: { value: 0 },
  };

  constructor(shapes: THREE.BufferGeometry[]) {
    const { uniforms } = this;
    const side = THREE.DoubleSide;
    const materials = [
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        uniforms,
        side,
        vertexShader: FUNNEL_VERTEX,
        fragmentShader: FUNNEL_FRAGMENT,
      }),
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        uniforms,
        side,
        vertexShader: RIBBON_VERTEX,
        fragmentShader: RIBBON_FRAGMENT,
      }),
      new THREE.ShaderMaterial({
        uniforms,
        side,
        vertexShader: DEBRIS_VERTEX,
        fragmentShader: DEBRIS_FRAGMENT,
      }),
    ];
    shapes.forEach((shape, i) => {
      const mesh = new THREE.Mesh(shape, materials[i]);
      if (i < 2) mesh.renderOrder = 3 + i;
      this.root.add(mesh);
    });
  }

  start(t: Zone): void {
    this.id = t.id;
    this.leaving = 0;
    this.uniforms.uSeed.value = rand(0, 10);
    this.uniforms.uFire.value = 0;
    this.swirl = 0;
  }

  /** `t` absent : la tornade vient de disparaître, on finit le fondu. */
  update(t: Zone | undefined, fx: Fx, dt: number): void {
    this.root.visible = this.id !== -1;
    if (this.id === -1) return;
    const u = this.uniforms;
    if (!t) {
      this.leaving += dt;
      const k = clamp01(1 - this.leaving / 0.35);
      u.uAlpha.value = Math.min(u.uAlpha.value, k);
      u.uGrow.value *= Math.exp(-dt * 5);
      if (k === 0) this.id = -1;
      return;
    }
    const end = smooth(0, 0.8, TORNADO_LIFE - t.age);
    const birth = Math.max(u.uFire.value, smooth(0, 0.55, t.age));
    u.uGrow.value = birth * (0.45 + 0.55 * end);
    u.uAlpha.value = birth * (0.25 + 0.75 * end);
    if (t.fire) u.uFire.value = Math.min(1, u.uFire.value + dt * 3.5);
    this.root.position.set(t.pos.x, 0, t.pos.z);

    const fire = u.uFire.value;
    const light = _p.set(t.pos.x, 1.6, t.pos.z);
    fx.lights.add(light, t.fire ? COLOR.fire : COLOR.wind, (8 + 10 * fire) * u.uAlpha.value, 0, 10);

    // Poussière arrachée au sol, aspirée en tournant.
    this.dust += dt * 16;
    while (this.dust > 1) {
      this.dust--;
      const a = rand(0, Math.PI * 2);
      const r = rand(0.7, TORNADO_RADIUS * 0.75);
      const x = Math.cos(a);
      const z = Math.sin(a);
      const style = Math.random() < 0.35 ? WIND_DUST : t.fire ? FIRE_FLOAT : WIND_STREAK;
      const speed = 3.6;
      fx.particles.emit(
        t.pos.x + x * r,
        rand(0.05, 0.35),
        t.pos.z + z * r,
        t.vel.x + z * speed - x * r * 1.4,
        rand(0.2, 1.2),
        t.vel.z - x * speed - z * r * 1.4,
        style,
      );
      if (t.fire)
        fx.particles.emit(
          t.pos.x + x * 0.8,
          rand(0.5, 3.8),
          t.pos.z + z * 0.8,
          z * 4 + x * 1.5,
          rand(1, 3),
          -x * 4 + z * 1.5,
          FIRE_EMBER,
        );
    }
    this.swirl -= dt;
    if (this.swirl <= 0) {
      this.swirl = 0.35;
      fx.decals.add(
        t.pos.x + t.vel.x * 0.4,
        t.pos.z + t.vel.z * 0.4,
        Mark.Swirl,
        TORNADO_RADIUS * 0.9,
        0.95,
        t.fire ? COLOR.fire : COLOR.wind,
      );
    }
  }
}

const _p = new THREE.Vector3();

export class WindFx implements FxModule {
  readonly root = new THREE.Group();
  private readonly views: TornadoView[];

  constructor(private readonly fx: Fx) {
    const shapes = [
      instanced(new THREE.PlaneGeometry(1, 1, 28, 20), 'aLayer', LAYERS),
      instanced(new THREE.PlaneGeometry(1, 2, 26, 1).translate(0.5, 0, 0), 'aIndex', RIBBONS),
      instanced(new THREE.TetrahedronGeometry(1), 'aIndex', DEBRIS),
    ];
    this.views = Array.from({ length: POOL }, () => new TornadoView(shapes));
    this.root.add(...this.views.map((v) => v.root));
  }

  handle(e: SimEvent): void {
    void e;
  }

  reset(): void {}

  update(w: World, dt: number): void {
    const tornadoes = w.zones.filter((z) => z.spell === 'tornado');
    for (const t of tornadoes)
      if (!this.views.some((v) => v.id === t.id)) this.views.find((v) => v.id === -1)?.start(t);
    for (const v of this.views)
      v.update(
        tornadoes.find((t) => t.id === v.id),
        this.fx,
        dt,
      );
  }
}
