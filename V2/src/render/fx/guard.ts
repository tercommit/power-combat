/** Garde et rencontres : parade, esquive, états subis, réactions et nuages de vapeur. */
import * as THREE from 'three';
import type { SimEvent, World } from '../../sim/world';
import type { Fx, FxModule } from './context';
import { Clouds } from './guard/clouds';
import { Dodges } from './guard/dodge';
import { Flare, flares } from './guard/flares';
import { Shields } from './guard/shield';
import { States } from './guard/states';
import { DODGE_STYLES, parryBurst, reactionBurst } from './impacts';
import { COLOR } from './shared';

const _p = new THREE.Vector3();
const _dir = new THREE.Vector3();

export class GuardFx implements FxModule {
  readonly root = new THREE.Group();
  private readonly shields: Shields;
  private readonly dodges: Dodges;
  private readonly states: States;
  private readonly clouds = new Clouds();

  constructor(private readonly fx: Fx) {
    this.shields = new Shields(fx);
    this.dodges = new Dodges(fx);
    this.states = new States(fx);
    this.root.add(
      flares.mesh,
      this.shields.root,
      this.dodges.root,
      this.states.root,
      this.clouds.root,
    );
  }

  handle(e: SimEvent, w: World): void {
    if (e.type === 'reaction') reactionBurst(this.fx, e.reaction, e.pos);
    else if (e.type === 'parry') {
      this.shields.burst(w.mages[e.mage]);
      const m = w.mages[e.mage];
      const by = w.mages[e.by];
      _dir.set(by.pos.x - m.pos.x, 0, by.pos.z - m.pos.z);
      if (_dir.lengthSq() < 0.01) _dir.set(Math.sin(m.yaw), 0, Math.cos(m.yaw));
      _dir.normalize();
      _p.set(m.pos.x, m.pos.y + 1.16, m.pos.z).addScaledVector(_dir, 0.8);
      parryBurst(this.fx, m.element, _p, _dir, e.reflected);
      // Choc encaissé par le lanceur : l'onde lui revient.
      if (!e.reflected) {
        const c = { x: by.pos.x, y: by.pos.y + 1.3, z: by.pos.z };
        flares.add(c, Flare.Star, 0.9, 0.35, COLOR[m.element], 0.1);
        flares.add(c, Flare.Ring, 1.3, 0.45, COLOR[m.element], 0.1);
      }
    } else if (e.type === 'evade') {
      const m = w.mages[e.mage];
      _p.set(m.pos.x, m.pos.y + 1.1, m.pos.z);
      flares.add(_p, Flare.Cut, 0.75, 0.28, COLOR[m.element]);
      this.fx.particles.burst(_p, DODGE_STYLES[m.element][0], 6, 2.2, 0.4, 0.3);
    } else if (e.type === 'parryMiss') {
      const m = w.mages[e.mage];
      _p.set(m.pos.x + Math.sin(m.yaw) * 0.75, m.pos.y + 1, m.pos.z + Math.cos(m.yaw) * 0.75);
      this.fx.particles.burst(_p, DODGE_STYLES[m.element][0], 4, 0.5, -0.2, 0.7);
    }
  }

  update(w: World, dt: number): void {
    this.shields.update(w, dt);
    this.dodges.update(w, dt);
    this.states.update(w, dt);
    this.clouds.update(w);
  }

  reset(): void {
    this.shields.reset();
    this.dodges.reset();
    flares.reset();
  }
}
