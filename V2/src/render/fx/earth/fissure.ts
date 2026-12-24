/** Fissure d'ambre qui file du mage vers l'endroit où le rempart va jaillir. */
import * as THREE from 'three';
import { flatAim } from '../../../sim/aim';
import { SPELLS } from '../../../sim/spells';
import type { SimEvent, World } from '../../../sim/world';
import type { Fx } from '../context';
import { COLOR, NOISE, PREMULTIPLIED, clamp01 } from '../shared';
import { EARTH_DUST, EARTH_SPARK } from './styles';

/** Distance du rempart, moins le pas du mage. */
const LENGTH = 2.4;
const START = 0.35;
const LIFE = 2.6;
const TRAVEL = SPELLS.rampart.windup * 0.85;
const HALF_WIDTH = 1.1;

const VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform float uAge, uSeed;
varying vec2 vP;
${NOISE}
float path(float z) {
  return (vnoise(vec2(z * 1.3, uSeed)) - 0.5) * 0.75 + (abs(fract(z * 1.15 + uSeed) - 0.5) - 0.25) * 0.42;
}
void main() {
  float z = vP.y, len = ${LENGTH.toFixed(1)};
  float front = len * min(1.0, uAge / ${TRAVEL}) + 0.15;
  if (z > front) discard;
  float n = fbm(vP * 4.0 + uSeed);
  float x = vP.x - path(z);
  float ends = smoothstep(-0.25, 0.35, z) * smoothstep(len + 0.1, len - 0.5, z);
  float close = 1.0 - smoothstep(${(LIFE - 1).toFixed(1)}, ${LIFE.toFixed(1)}, uAge);
  float width = (0.05 + 0.17 * ends) * (0.65 + n * 0.8) * close * smoothstep(0.0, 0.12, (front - z) / len + 0.03);
  float d = abs(x) - width;
  // Fentes secondaires en épi, de part et d'autre.
  float cell = fract(z * 1.6 + (x > 0.0 ? 0.5 : 0.0)) - 0.5;
  float side = abs(cell / 1.6 - (abs(x) - 0.3) * 0.55 + (n - 0.5) * 0.3) - 0.035 * close * smoothstep(1.05, 0.1, abs(x));
  side += smoothstep(0.5, 1.1, abs(x)) * 0.2 + (1.0 - ends) * 0.3;
  d = min(d, side);
  float heat = 0.55 * (0.35 * exp(-uAge * 0.5) + exp(-uAge * 1.1));
  float inside = smoothstep(0.02, -0.02, d);
  float lava = smoothstep(0.0, -0.14, d);
  vec3 color = mix(vec3(1.0, 0.16, 0.015), vec3(1.9, 0.95, 0.28), lava) * inside * (0.6 + n) * heat * 1.5;
  // Lueur sur les bords, et tête de propagation plus vive.
  color += vec3(1.0, 0.33, 0.05) * exp(-max(d, 0.0) * 9.0) * 0.32 * heat * ends;
  color += vec3(1.0, 0.6, 0.2) * exp(-(front - z) * 3.0) * inside * 1.2 * step(uAge, ${TRAVEL});
  float dark = clamp(inside + smoothstep(0.16, 0.0, d) * 0.6, 0.0, 1.0) * 0.9;
  float fade = smoothstep(${LIFE.toFixed(1)}, ${(LIFE - 0.6).toFixed(1)}, uAge) * smoothstep(${HALF_WIDTH}, 0.8, abs(vP.x));
  gl_FragColor = vec4(color * fade, dark * fade);
}`;

const _p = new THREE.Vector3();

export class Fissures {
  readonly root = new THREE.Group();
  /** Une par mage. */
  private readonly views;

  constructor(private readonly fx: Fx) {
    const strip = new THREE.PlaneGeometry(HALF_WIDTH * 2, LENGTH + 0.8, 6, 12)
      .rotateX(-Math.PI / 2)
      .translate(0, 0, LENGTH / 2);
    this.views = [0, 1].map(() => {
      const uniforms = { uAge: { value: LIFE }, uSeed: { value: 0 } };
      const mesh = new THREE.Mesh(
        strip,
        new THREE.ShaderMaterial({
          ...PREMULTIPLIED,
          vertexShader: VERTEX,
          fragmentShader: FRAGMENT,
          uniforms,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        }),
      );
      mesh.renderOrder = 1;
      this.root.add(mesh);
      return { mesh, uniforms };
    });
  }

  handle(e: SimEvent): void {
    if (e.type !== 'windup' || e.spell !== 'rampart') return;
    const u = this.views[e.mage]?.uniforms;
    if (!u) return;
    u.uAge.value = 0;
    u.uSeed.value = Math.random() * 20;
  }

  update(w: World, dt: number): void {
    this.views.forEach(({ mesh, uniforms }, i) => {
      const age = (uniforms.uAge.value += dt);
      mesh.visible = age < LIFE;
      const m = w.mages[i];
      if (!mesh.visible || m?.cast?.spell !== 'rampart' || m.cast.released) return;
      // Tant que le geste dure, la fissure suit la visée.
      const dir = flatAim(w, m);
      mesh.position.set(m.pos.x + dir.x * START, 0.05, m.pos.z + dir.z * START);
      mesh.rotation.y = Math.atan2(dir.x, dir.z);
      const reach = START + LENGTH * clamp01(age / TRAVEL);
      _p.set(m.pos.x + dir.x * reach, 0.1, m.pos.z + dir.z * reach);
      this.fx.particles.burst(_p, EARTH_SPARK, 1, 1.2, 2.6, 0.1);
      this.fx.particles.burst(_p, EARTH_DUST, 1, 0.5, 0.4, 0.2);
      this.fx.lights.add(_p.setY(0.7), COLOR.earth, 8, 0, 7);
    });
  }

  reset(): void {
    for (const v of this.views) v.uniforms.uAge.value = LIFE;
  }
}
