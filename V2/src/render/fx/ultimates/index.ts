/** Les cinq ultimes et leur mise en scène (version provisoire). */
import * as THREE from 'three';
import type { SimEvent, World } from '../../../sim/world';
import type { Fx, FxModule } from '../context';

export class UltimatesFx implements FxModule {
  readonly root = new THREE.Group();
  /** Ambiance du ciel et de la lumière, lue par le décor : couleur et force (0 à 1). */
  readonly mood = { color: new THREE.Color('#ffffff'), amount: 0 };

  constructor(private readonly fx: Fx) {
    void this.fx;
  }

  handle(e: SimEvent, w: World): void {
    void e;
    void w;
  }

  update(w: World, dt: number): void {
    void w;
    void dt;
  }

  reset(): void {
    this.mood.amount = 0;
  }
}
