/** Base commune des ultimes : un exemplaire par mage, suivi de la préparation à la fin. */
import * as THREE from 'three';
import type { Mage, SimEvent, World, Zone } from '../../../sim/world';
import type { ZoneSpell } from '../../../sim/spells';
import type { Fx } from '../context';
import { PREMULTIPLIED, clamp01 } from '../shared';

export type Uniforms = Record<string, THREE.IUniform>;
export type Erupt = Extract<SimEvent, { type: 'erupt' }>;

/** Matériau lumineux (transparent) ou plein, avec double face. */
export function shader(
  uniforms: Uniforms,
  vertexShader: string,
  fragmentShader: string,
  solid = false,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...(solid ? {} : PREMULTIPLIED),
    side: THREE.DoubleSide,
    uniforms,
    vertexShader,
    fragmentShader,
  });
}

/** Géométrie instanciée ; `aSeed` va de 0 à count - 1. */
export function seeded(base: THREE.BufferGeometry, count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(base.getIndex());
  for (const name of Object.keys(base.attributes)) g.setAttribute(name, base.getAttribute(name));
  const ids = Float32Array.from({ length: count }, (_, i) => i);
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(ids, 1));
  g.instanceCount = count;
  return g;
}

export const HASH = /* glsl */ `
float h1(float n) { return fract(sin(n * 12.9898 + 4.1) * 43758.5453); }
`;

/**
 * Trouée dans les effets placés entre la caméra et le mage au centre : il reste
 * toujours visible. `p` est en repère caméra.
 */
export const CLEARING = /* glsl */ `
float clearing(vec3 p, float height) {
  vec3 c = (modelViewMatrix * vec4(0.0, height, 0.0, 1.0)).xyz;
  vec2 gap = (p.xy / -p.z - c.xy / -c.z) * -c.z;
  float open = smoothstep(1.0, 2.6, length(gap * vec2(1.0, 0.75)));
  return mix(mix(0.12, 1.0, open), 1.0, smoothstep(0.5, -1.5, p.z - c.z));
}
`;

/** Un tour de bruit qui se raccorde (x de 0 à 1, n cases par tour). */
export const RING_NOISE = /* glsl */ `
float ringNoise(float x, float y, float n) {
  float ix = floor(x * n), fx = fract(x * n), iy = floor(y), fy = fract(y);
  fx = fx * fx * (3.0 - 2.0 * fx); fy = fy * fy * (3.0 - 2.0 * fy);
  float x0 = mod(ix, n), x1 = mod(ix + 1.0, n);
  return mix(mix(hash21(vec2(x0, iy)), hash21(vec2(x1, iy)), fx),
             mix(hash21(vec2(x0, iy + 1.0)), hash21(vec2(x1, iy + 1.0)), fx), fy);
}
`;

export interface Frame {
  w: World;
  dt: number;
  /** Mage qui lance l'ultime. */
  by: Mage;
  /** Avancement de la préparation (0 = pas de préparation en cours). */
  windup: number;
  /** La zone, tant qu'elle existe. */
  zone: Zone | undefined;
  /** Âge de la zone ; continue de courir après sa disparition. */
  age: number;
}

export abstract class UltimateView {
  readonly root = new THREE.Group();
  abstract readonly spell: ZoneSpell;
  /** Durée du fondu après la disparition de la zone. */
  protected abstract readonly outro: number;
  /** Partie visible hors zone pendant la préparation (la créature se forme). */
  protected readonly forming: boolean = false;
  protected readonly fx: Fx;
  private id = -1;
  private age = 0;
  private gone = Infinity;

  constructor(fx: Fx) {
    this.fx = fx;
  }

  /** Fondu de sortie : 0 tant que la zone vit, 1 à la fin. */
  protected get leaving(): number {
    return clamp01(this.gone / this.outro);
  }

  protected abstract start(z: Zone, w: World): void;
  protected abstract animate(f: Frame): void;
  erupt?(e: Erupt, w: World): void;

  tick(w: World, by: Mage, windup: number, dt: number): void {
    const zone = w.zones.find((z) => z.spell === this.spell && z.owner === by.id);
    if (zone) {
      if (zone.id !== this.id) {
        this.id = zone.id;
        this.start(zone, w);
      }
      this.age = zone.age;
      this.gone = 0;
    } else {
      this.age += dt;
      this.gone += dt;
    }
    this.root.visible = this.gone < this.outro || (this.forming && windup > 0);
    if (this.root.visible) this.animate({ w, dt, by, windup, zone, age: this.age });
  }

  reset(): void {
    this.id = -1;
    this.gone = Infinity;
    this.root.visible = false;
  }
}
