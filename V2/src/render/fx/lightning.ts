/** Foudre : décharge, éclair en chaîne et orbe foudroyante. */
import * as THREE from 'three';
import type { SimEvent, World } from '../../sim/world';
import type { Fx, FxModule } from './context';
import { CastSigils } from './fire/sigil';
import { Bolts } from './lightning/bolts';
import { Plasma } from './lightning/plasma';

export { BOLT_GLOW, BOLT_MOTE, BOLT_SPARK } from './lightning/styles';

export class LightningFx implements FxModule {
  readonly root = new THREE.Group();
  private readonly bolts: Bolts;
  private readonly plasma: Plasma;
  private readonly sigils: CastSigils;

  constructor(fx: Fx) {
    this.bolts = new Bolts(fx);
    this.plasma = new Plasma(fx, this.bolts);
    this.sigils = new CastSigils('lightning');
    this.root.add(this.bolts.root, this.plasma.root, this.sigils.root);
  }

  handle(e: SimEvent): void {
    if (e.type === 'bolt')
      this.bolts.bolt(e.points, e.fromHand ? e.by : -1, e.spell === 'chain' ? 1 : 0.7);
  }

  reset(): void {
    this.bolts.reset();
    this.plasma.reset();
    this.sigils.reset();
  }

  update(w: World, dt: number): void {
    this.plasma.update(w, dt);
    this.sigils.update(w, dt);
    this.bolts.update(dt);
  }
}
