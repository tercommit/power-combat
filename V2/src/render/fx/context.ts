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
}
