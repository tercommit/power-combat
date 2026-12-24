/** Briques partagées par les armes : formation par morceaux, particules, bruit, arcs. */
import * as THREE from 'three';
import { ELEMENTS, type ElementId } from '../../sim/elements';

export interface WeaponState {
  /** 0 → 1 : l'arme se forme pendant l'invocation. */
  summon: number;
  /** Progression du sort en cours (0 → 1), ou null au repos. */
  cast: number | null;
  /** false quand l'arme vient d'être lancée : il ne reste rien en main. */
  visible: boolean;
  time: number;
  dt: number;
}

export interface Weapon {
  root: THREE.Group;
  update(state: WeaponState): void;
  dispose(): void;
}

/** Couleur HDR : au-delà de 1 elle déclenche le halo. */
export const hdr = (hex: string, k: number) => new THREE.Color(hex).multiplyScalar(k);
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const smooth = (x: number) => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};
/** Tirage pseudo-aléatoire stable : la même arme à chaque partie. */
export const rand = (i: number) => {
  const x = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};
const spread = (i: number) => rand(i) * 2 - 1;

/** Charge (0 → 1 pendant la préparation) et décharge (1 → 0 après le départ du sort). */
export function castPhase(
  id: ElementId,
  cast: number | null,
  out: { charge: number; burst: number },
) {
  const { windup, recovery } = ELEMENTS[id];
  const t = cast === null ? 0 : cast * (windup + recovery);
  out.charge = cast !== null && t < windup ? t / windup : 0;
  out.burst = cast !== null && t >= windup ? 1 - (t - windup) / recovery : 0;
  return out;
}

/** Bruit de valeur 3D, à inclure dans les shaders. */
export const NOISE = /* glsl */ `
  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise3(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x),
          mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x),
          mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
`;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _axis = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1);

export interface Piece {
  pos: [number, number, number];
  scale: [number, number, number];
  rot?: [number, number, number];
  /** Moment où le morceau part (0 → 0,65 de l'invocation). */
  delay: number;
  /** Éloignement supplémentaire pendant `open` (les morceaux s'écartent). */
  open?: number;
}

/** Morceaux instanciés qui convergent en spirale vers leur place. */
export class Pieces {
  readonly mesh: THREE.InstancedMesh;
  private readonly items;

  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    pieces: Piece[],
    private readonly from = 0.7,
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, pieces.length);
    this.mesh.frustumCulled = false;
    this.items = pieces.map((p, i) => ({
      pos: new THREE.Vector3(...p.pos),
      scale: new THREE.Vector3(...p.scale),
      quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot ?? [0, 0, 0]))),
      delay: p.delay,
      open: p.open ?? 0,
      start: new THREE.Vector3(spread(i * 3), spread(i * 3 + 1), spread(i * 3 + 2)).normalize(),
      seed: rand(i + 50),
    }));
  }

  update(summon: number, open = 0): void {
    this.items.forEach((it, i) => {
      const k = clamp01((summon - it.delay) / 0.35);
      const ease = 1 - (1 - k) ** 3;
      _p.copy(it.pos)
        .addScaledVector(it.start, (1 - ease) * this.from)
        .applyAxisAngle(Z, (1 - ease) * (2 + it.seed * 2));
      if (open > 0 && it.open > 0) _p.addScaledVector(it.start, open * it.open);
      // Tournoie en vol, puis se cale exactement à sa place.
      _q.copy(it.quat);
      if (ease < 1) _q.multiply(_q2.setFromAxisAngle(it.start, (1 - ease) * 5));
      // Léger dépassement de taille à l'arrivée : le morceau « claque » en place.
      const pop = smooth(k * 2.5) * (1 + 0.35 * Math.sin(k * Math.PI) * k);
      _s.copy(it.scale).multiplyScalar(Math.max(pop, 1e-4));
      this.mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Éclats en orbite autour de l'axe de l'arme. */
export class Orbit {
  readonly mesh: THREE.InstancedMesh;

  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    private readonly count: number,
    private readonly shape: {
      z0: number;
      z1: number;
      radius: number;
      size: number;
      speed: number;
    },
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.frustumCulled = false;
  }

  /** `pull` > 0 resserre l'orbite, < 0 l'élargit. */
  update(summon: number, time: number, pull = 0): void {
    const { z0, z1, radius, size, speed } = this.shape;
    for (let i = 0; i < this.count; i++) {
      const s = rand(i + 7);
      const show = smooth((summon - 0.3 - s * 0.4) / 0.3);
      const a = time * speed * (0.6 + s * 0.8) + i * 2.4;
      const r = radius * (0.75 + rand(i + 31) * 0.5) * (1 - pull * 0.45) + (1 - show) * 0.6;
      const z = z0 + (z1 - z0) * ((i + 0.5) / this.count) + Math.sin(time * 1.7 + i) * 0.04;
      _p.set(Math.cos(a) * r, Math.sin(a) * r, z);
      _axis.set(spread(i), spread(i + 9), 0.4).normalize();
      _q.setFromAxisAngle(_axis, time * (1 + s * 2) + i);
      _s.setScalar(Math.max(1e-4, size * (0.55 + s * 0.9) * show));
      this.mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Petites particules émises par l'arme mais laissées derrière elle, en espace monde. */
export class Motes {
  readonly mesh: THREE.InstancedMesh;
  private readonly items;
  private cursor = 0;
  private debt = 0;

  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    count: number,
    private readonly options: {
      z0: number;
      z1: number;
      radius: number;
      /** Accélération verticale : positive, les braises montent. */
      rise: number;
      drift: number;
      life: number;
      size: number;
      rate: number;
    },
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.frustumCulled = false;
    // Matrice monde identité : les instances sont placées directement dans le monde.
    this.mesh.matrixAutoUpdate = false;
    this.mesh.matrixWorldAutoUpdate = false;
    this.items = Array.from({ length: count }, () => ({
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      age: 1,
      life: 1,
      size: 1,
    }));
  }

  /** `reach` : partie formée de l'arme ; `boost` multiplie le débit et la vitesse. */
  update(root: THREE.Object3D, reach: number, boost: number, dt: number): void {
    const o = this.options;
    this.debt = Math.min(this.debt + (reach > 0.02 ? o.rate * boost * dt : 0), 12);
    if (this.debt >= 1) root.updateWorldMatrix(true, false);
    for (; this.debt >= 1; this.debt--) {
      const m = this.items[this.cursor];
      this.cursor = (this.cursor + 1) % this.items.length;
      const a = Math.random() * Math.PI * 2;
      const z = o.z0 + (o.z1 - o.z0) * Math.random() * reach;
      m.pos.set(Math.cos(a) * o.radius, Math.sin(a) * o.radius, z).applyMatrix4(root.matrixWorld);
      m.vel.randomDirection().multiplyScalar(o.drift * (0.4 + Math.random()) * Math.sqrt(boost));
      m.age = 0;
      m.life = o.life * (0.6 + Math.random() * 0.7);
      m.size = o.size * (0.5 + Math.random());
    }
    this.items.forEach((m, i) => {
      m.age += dt;
      const k = m.age / m.life;
      if (k < 1) {
        m.vel.y += o.rise * dt;
        m.pos.addScaledVector(m.vel, dt);
      }
      _axis.copy(m.vel).normalize();
      _q.setFromAxisAngle(_axis, m.age * 6 + i);
      _s.setScalar(k < 1 ? m.size * Math.min(1, k * 8) * (1 - k * k) : 1e-5);
      this.mesh.setMatrixAt(i, _m.compose(m.pos, _q, _s));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Libère géométries et matériaux de tout un groupe. */
export function disposeGroup(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
    if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
  });
}
