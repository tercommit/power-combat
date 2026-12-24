/** Assemble toutes les familles d'effets et leurs ressources communes. */
import * as THREE from 'three';
import { SPELLS } from '../sim/spells';
import type { SimEvent, World } from '../sim/world';
import type { Fx, FxModule } from './fx/context';
import { Decals } from './fx/decals';
import { EarthFx, rockGeometry } from './fx/earth';
import { FireFx } from './fx/fire';
import { GuardFx } from './fx/guard';
import { IceFx, crystalMaterial } from './fx/ice';
import { handFlash, impact } from './fx/impacts';
import { LightningFx } from './fx/lightning';
import { FxLights } from './fx/lights';
import { Particles } from './fx/particles';
import { fxTime } from './fx/shared';
import { Shards } from './fx/shards';
import { UltimatesFx } from './fx/ultimates';
import { WindFx } from './fx/wind';

const MAX_SHAKE = 0.14;

export class MagicEffects {
  readonly shake = new THREE.Vector3();
  readonly ultimates: UltimatesFx;
  private shakeAmount = 0;
  private readonly root = new THREE.Group();
  /** Les premières images dessinent tout hors champ, pour compiler les shaders d'avance. */
  private warmup = 2;
  private readonly fx: Fx;
  private readonly modules: FxModule[];

  constructor(scene: THREE.Scene, hand: Fx['hand']) {
    const rock = new THREE.MeshStandardMaterial({
      color: '#7a6a62',
      roughness: 0.95,
      flatShading: true,
    });
    this.fx = {
      particles: new Particles(),
      lights: new FxLights(scene),
      decals: new Decals(),
      ice: new Shards(110, new THREE.OctahedronGeometry(0.5), crystalMaterial(false), 2.1),
      rocks: new Shards(60, rockGeometry(), rock, 1),
      shake: (amount) => {
        this.shakeAmount = Math.min(MAX_SHAKE, Math.max(this.shakeAmount, amount));
      },
      hand,
    };
    this.fx.rocks.mesh.castShadow = true;
    this.ultimates = new UltimatesFx(this.fx);
    this.modules = [
      new FireFx(this.fx),
      new IceFx(this.fx),
      new LightningFx(this.fx),
      new EarthFx(this.fx),
      new WindFx(this.fx),
      new GuardFx(this.fx),
      this.ultimates,
    ];
    this.root.add(
      this.fx.particles.mesh,
      this.fx.decals.mesh,
      this.fx.ice.mesh,
      this.fx.rocks.mesh,
      ...this.modules.map((m) => m.root),
    );
    // Les positions sont calculées dans les shaders : le tri par champ de vision serait faux.
    this.root.traverse((o) => (o.frustumCulled = false));
    scene.add(this.root);
  }

  handle(e: SimEvent, w: World): void {
    for (const m of this.modules) m.handle(e, w);
    if (e.type === 'cast')
      handFlash(this.fx, SPELLS[e.spell].element, this.fx.hand(e.mage, 'both'), 1);
    else if (e.type === 'hit') impact(this.fx, SPELLS[e.spell].element, e.pos, e.dot, e.ko);
    else if (e.type === 'impact') impact(this.fx, SPELLS[e.spell].element, e.pos, false, false);
  }

  /** À appeler à chaque image, après la pose des mages. */
  update(w: World, dt: number): void {
    fxTime.value += dt;
    this.fx.lights.viewer.copy(w.mages[0].pos);
    for (const m of this.modules) m.update(w, dt);
    this.fx.ice.update(dt);
    this.fx.rocks.update(dt);
    this.fx.lights.update(dt);

    this.root.position.y = this.warmup > 0 ? -200 : 0;
    if (this.warmup > 0) {
      this.warmup--;
      this.root.traverse((o) => (o.visible = true));
    }

    // Tremblement continu (sinus) plutôt que des sauts au hasard à chaque image.
    this.shakeAmount *= Math.exp(-6.5 * dt);
    const t = fxTime.value;
    this.shake
      .set(Math.sin(t * 71), Math.sin(t * 83 + 1), Math.sin(t * 67 + 2))
      .multiplyScalar(this.shakeAmount);
  }

  /** Nouvelle manche : plus aucune trace de la précédente. */
  reset(): void {
    const { particles, decals, ice, rocks, lights } = this.fx;
    for (const shared of [particles, decals, ice, rocks, lights]) shared.reset();
    this.shakeAmount = 0;
    for (const m of this.modules) m.reset();
  }
}
