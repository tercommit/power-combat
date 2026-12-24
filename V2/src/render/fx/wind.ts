/** Vent : lame d'air, bourrasque et tornade. */
import * as THREE from 'three';
import type { SimEvent, World } from '../../sim/world';
import type { Fx, FxModule } from './context';
import { GroundMarks } from './guard/groundMark';
import { CastSeals } from './runeCircle';
import { Blades } from './wind/blade';
import { Gusts } from './wind/gust';
import { Tornadoes } from './wind/tornado';
import { HandVortices } from './wind/vortex';

export { WIND_DUST, WIND_MOTE, WIND_STREAK } from './wind/styles';

export class WindFx implements FxModule {
  readonly root = new THREE.Group();
  private readonly blades: Blades;
  private readonly gusts: Gusts;
  private readonly tornadoes: Tornadoes;
  private readonly vortices: HandVortices;
  private readonly marks = new GroundMarks(['gust', 'tornado']);
  private readonly seals = new CastSeals('wind');

  constructor(fx: Fx) {
    this.blades = new Blades(fx);
    this.gusts = new Gusts(fx);
    this.tornadoes = new Tornadoes(fx);
    this.vortices = new HandVortices(fx);
    this.root.add(
      this.blades.pool.mesh,
      this.gusts.root,
      this.tornadoes.root,
      this.vortices.pool.mesh,
      this.marks.root,
      this.seals.root,
    );
  }

  /** Tout suit l'état du monde : zones, projectiles et geste en cours. */
  handle(e: SimEvent): void {
    void e;
  }

  update(w: World, dt: number): void {
    this.blades.update(w, dt);
    this.gusts.update(w, dt);
    this.tornadoes.update(w, dt);
    this.vortices.update(w, dt);
    this.marks.update(w, dt);
    this.seals.update(w, dt);
  }

  reset(): void {
    this.gusts.reset();
    this.tornadoes.reset();
    this.marks.reset();
    this.seals.reset();
  }
}
