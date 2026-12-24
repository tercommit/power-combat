/** Feu : boule de feu, vague de flammes et pilier de lave. */
import * as THREE from 'three';
import type { SimEvent, World } from '../../sim/world';
import type { Fx, FxModule } from './context';
import { Fireballs } from './fire/fireballs';
import { LavaPillars } from './fire/pillar';
import { CastSigils } from './fire/sigil';
import { FlameWaves } from './fire/wave';

export { FIRE_EMBER, FIRE_FLAME, FIRE_FLOAT, FIRE_SMOKE } from './fire/flame';

export class FireFx implements FxModule {
  readonly root = new THREE.Group();
  private readonly balls: Fireballs;
  private readonly parts: {
    root: THREE.Object3D;
    reset(): void;
    update(w: World, dt: number): void;
  }[];

  constructor(fx: Fx) {
    this.balls = new Fireballs(fx);
    this.parts = [this.balls, new FlameWaves(fx), new LavaPillars(fx), new CastSigils('fire')];
    this.root.add(...this.parts.map((p) => p.root));
  }

  handle(e: SimEvent): void {
    if (e.type === 'impact' && e.spell === 'fireball') this.balls.explode(e.pos, 1);
    // Plus petite sur un mage : l'adversaire touché reste visible.
    else if (e.type === 'hit' && e.spell === 'fireball' && !e.dot) this.balls.explode(e.pos, 0.75);
  }

  reset(): void {
    for (const p of this.parts) p.reset();
  }

  update(w: World, dt: number): void {
    for (const p of this.parts) p.update(w, dt);
  }
}
