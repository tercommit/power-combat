/** Feu : grand arc de flammes balayé de la droite vers la gauche. */
import * as THREE from 'three';
import type { SimEvent, World } from '../../sim/world';
import type { Fx, FxModule } from './context';
import { Mark } from './decals';
import { Shape, type Style } from './particles';
import { COLOR, NOISE, PREMULTIPLIED, hdr, rand } from './shared';

const LIFE = 0.55;
const SWEEP = 0.13;
const ARC = 1.35;
const LAYERS = 3;

export const FIRE_EMBER: Style = {
  shape: Shape.Spark,
  color: hdr('#ff7a22', 5),
  life: 0.75,
  size: [0.022, 0.006],
  gravity: 2.5,
  drag: 2.4,
  stretch: 0.03,
};
/** Braises lentes qui montent en flottant. */
export const FIRE_FLOAT: Style = {
  shape: Shape.Glow,
  color: hdr('#ff7422', 3.5),
  life: 1.5,
  size: [0.035, 0.01],
  gravity: -0.9,
  drag: 1.2,
};
export const FIRE_FLAME: Style = {
  shape: Shape.Flame,
  color: hdr('#ff5a14', 1.5),
  opacity: 0.7,
  life: 0.5,
  size: [0.14, 0.3],
  gravity: -3.5,
  drag: 2,
};
export const FIRE_SMOKE: Style = {
  shape: Shape.Smoke,
  color: hdr('#4a3a3c', 0.5),
  opacity: 0.4,
  life: 1.3,
  size: [0.25, 0.7],
  gravity: -0.8,
  drag: 1.5,
};

function arcGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry(1, 1, 44, 6).translate(0.5, 0.5, 0);
  geometry.setAttribute('position', plane.getAttribute('position'));
  geometry.setIndex(plane.getIndex());
  const layers = Float32Array.from({ length: LAYERS }, (_, i) => i);
  geometry.setAttribute('aLayer', new THREE.InstancedBufferAttribute(layers, 1));
  geometry.instanceCount = LAYERS;
  return geometry;
}

const VERTEX = /* glsl */ `
attribute float aLayer;
varying vec3 vArc;
void main() {
  float u = position.x, v = position.y;
  float a = mix(-${ARC}, ${ARC}, u);
  // Deux nappes de lame puis un rideau de flammes dressé sur le bord.
  float r = aLayer < 1.5 ? mix(0.75, 2.85 - aLayer * 0.25, v) : 2.25 + v * 0.35;
  float y = aLayer < 0.5 ? 0.0 : aLayer < 1.5 ? 0.12 + v * 0.3 : v * 1.05 - 0.12;
  r *= 0.94 + 0.06 * sin(u * 3.1416);
  vec3 p = vec3(sin(a) * r, y + (cos(a) * 0.32 - sin(a) * 0.24) * r, cos(a) * r);
  vArc = vec3(u, v, aLayer);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform float uAge, uSeed;
varying vec3 vArc;
${NOISE}
void main() {
  float u = vArc.x, v = vArc.y, layer = vArc.z;
  float age = uAge - u * ${SWEEP};
  if (age < 0.0) discard;
  float k = age / ${(LIFE - SWEEP).toFixed(2)};
  float ends = smoothstep(0.0, 0.12, u) * smoothstep(1.0, 0.86, u);
  float shape, n;
  if (layer < 1.5) {
    // Stries étirées dans le sens du geste, rongées de l'intérieur.
    n = fbm(vec2(u * 7.0 - uAge * 5.0 + uSeed, v * 5.5 + layer * 5.0 + uAge * 1.5 - u * 3.0));
    shape = smoothstep(0.0, 0.85, v) * smoothstep(1.0, 0.93, v);
    shape += 0.35 * smoothstep(0.7, 0.9, v) * smoothstep(1.0, 0.93, v);
  } else {
    n = fbm(vec2(u * 13.0 + uSeed - uAge * 2.0, v * 2.2 - uAge * 6.5));
    shape = smoothstep(0.0, 0.1, v) * (1.0 - v) * 1.05;
  }
  float body = shape * ends * 1.35 - n * (0.95 + k * 0.6) - k * 0.75 + 0.12;
  float a = smoothstep(0.0, 0.1, body);
  if (a < 0.01) discard;
  float heat = clamp(body * 1.7, 0.0, 1.0) * (1.0 - k * 0.6);
  vec3 color = mix(vec3(1.0, 0.09, 0.012), vec3(1.5, 0.34, 0.03), smoothstep(0.0, 0.45, heat));
  color = mix(color, vec3(2.6, 1.15, 0.22), smoothstep(0.6, 1.2, heat));
  // Front de lame plus vif au passage de l'épée.
  color *= 0.68 + 0.2 * exp(-age * 22.0);
  gl_FragColor = vec4(color * a * (layer < 0.5 ? 1.0 : 0.65), a * (layer < 0.5 ? 0.85 : 0.5));
}`;

export class FireFx implements FxModule {
  readonly root = new THREE.Group();
  private readonly arcs = Array.from({ length: 2 }, () => {
    const uniforms = { uAge: { value: LIFE }, uSeed: { value: 0 } };
    const material = new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms,
      side: THREE.DoubleSide,
    });
    return { mesh: new THREE.Mesh(arcGeometry(), material), uniforms };
  });
  private next = 0;

  constructor(private readonly fx: Fx) {
    for (const { mesh } of this.arcs) {
      mesh.renderOrder = 4;
      this.root.add(mesh);
    }
  }

  slash(p: THREE.Vector3Like, yaw: number): void {
    const { particles, lights, decals } = this.fx;
    const arc = this.arcs[this.next];
    this.next = (this.next + 1) % this.arcs.length;
    arc.uniforms.uAge.value = 0;
    arc.uniforms.uSeed.value = Math.random() * 30;
    arc.mesh.position.set(p.x, p.y + 0.75, p.z);
    arc.mesh.rotation.y = yaw;

    for (let i = 0; i < 64; i++) {
      const u = Math.random();
      const a = yaw - ARC + u * ARC * 2;
      const r = rand(1.7, 2.75);
      const sin = Math.sin(a);
      const cos = Math.cos(a);
      const x = p.x + sin * r;
      const z = p.z + cos * r;
      const y = p.y + 0.75 + (Math.cos(a - yaw) * 0.32 - Math.sin(a - yaw) * 0.24) * r;
      const along = rand(1.5, 5);
      const out = rand(0.3, 2.2);
      const style = i < 34 ? FIRE_EMBER : i < 50 ? FIRE_FLOAT : i < 60 ? FIRE_FLAME : FIRE_SMOKE;
      this.fx.particles.emit(
        x,
        y,
        z,
        cos * along + sin * out,
        rand(-0.2, 1.8),
        -sin * along + cos * out,
        style,
        u * SWEEP + (style === FIRE_SMOKE ? 0.15 : 0),
      );
    }
    const x = p.x + Math.sin(yaw) * 1.9;
    const z = p.z + Math.cos(yaw) * 1.9;
    if (p.y < 0.6) {
      decals.add(x, z, Mark.Scorch, 1.5, 4.5, hdr2);
      particles.ring({ x, y: 0, z }, FIRE_FLOAT, 8, 0.7, 0.3, 0.5);
    }
    lights.add({ x, y: p.y + 1.3, z }, COLOR.fire, 22, 0.65, 10);
    this.fx.shake(0.018);
  }

  handle(e: SimEvent, w: World): void {
    if (e.type === 'cast' && e.spell === 'flameWave')
      this.slash(w.mages[e.mage].pos, w.mages[e.mage].yaw);
  }

  reset(): void {}

  update(_w: World, dt: number): void {
    for (const { mesh, uniforms } of this.arcs) {
      mesh.visible = uniforms.uAge.value < LIFE;
      uniforms.uAge.value += dt;
    }
  }
}

const hdr2 = hdr('#ff6a1f', 1.6);
