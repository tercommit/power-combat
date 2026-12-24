import type * as THREE from 'three';
import type { SimEvent, World } from '../../sim/world';
import type { Decals } from './decals';
import type { FxLights } from './lights';
import type { Particles } from './particles';
import type { Shards } from './shards';

/** Ressources communes mises à disposition de chaque famille d'effets. */
export interface Fx {
  particles: Particles;
  lights: FxLights;
  decals: Decals;
  ice: Shards;
  rocks: Shards;
  /** Secousse de caméra, en mètres. */
  shake(amount: number): void;
  /** Position monde d'une main d'un mage (droite, gauche, ou milieu des deux). */
  hand(mage: number, side?: 'r' | 'l' | 'both'): THREE.Vector3;
}

/** Une famille d'effets : réagit aux événements et suit l'état du monde. */
export interface FxModule {
  readonly root: THREE.Object3D;
  handle(e: SimEvent, w: World): void;
  update(w: World, dt: number): void;
  /** Nouvelle manche ou nouveau match : tout effacer. */
  reset(): void;
}
