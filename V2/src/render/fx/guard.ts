/** Parade, esquive, renvois et réactions (version provisoire). */
import * as THREE from 'three';
import type { SimEvent, World } from '../../sim/world';
import type { Fx, FxModule } from './context';
import { comboBurst } from './impacts';

export class GuardFx implements FxModule {
  readonly root = new THREE.Group();

  constructor(private readonly fx: Fx) {}

  handle(e: SimEvent, w: World): void {
    void w;
    if (e.type === 'reaction') comboBurst(this.fx, e.reaction, e.pos);
  }

  update(w: World, dt: number): void {
    void w;
    void dt;
  }

  reset(): void {}
}
