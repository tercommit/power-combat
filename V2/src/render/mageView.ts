/** Le mage : déplacement, gestes et arme en main. */
import * as THREE from 'three';
import { ELEMENTS, type ElementId } from '../sim/elements';
import type { World } from '../sim/world';
import { armPoseFor } from './armPoses';
import { type CharacterAssets, CharacterModel, type Layer } from './characterModel';
import { type Weapon, createWeapon } from './weaponModels';

const WALK_DURATION = 1.33;
const IDLE_DURATION = 2;
const wrap = (t: number, d: number) => ((t % d) + d) % d;

export class MageView {
  private readonly model: CharacterModel;
  private held: { id: ElementId; weapon: Weapon } | null = null;
  private walkPhase = 0;
  private legYaw = 0;

  constructor(scene: THREE.Scene, assets: CharacterAssets) {
    // Couleurs de Kai, le combattant de la V1.
    this.model = new CharacterModel(assets, { main: '#f2ede2', joints: '#c8402f' });
    scene.add(this.model.root, this.model.hand);
  }

  /** Position monde de la main droite. */
  get hand(): THREE.Vector3 {
    return this.model.hand.position;
  }

  update(w: World, dt: number): void {
    const p = w.player;
    const model = this.model;
    // Les jambes s'orientent vers le déplacement ; en reculant, la marche est inversée.
    const speed = Math.hypot(p.moveForward, p.moveRight);
    const backwards = p.moveForward < -0.1;
    let legs = 0;
    if (speed > 0.05) {
      const s = backwards ? -1 : 1;
      legs = THREE.MathUtils.clamp(-Math.atan2(p.moveRight * s, p.moveForward * s), -1.1, 1.1);
    }
    this.legYaw = THREE.MathUtils.damp(this.legYaw, legs, 12, dt);
    this.walkPhase += dt * 2.1 * speed * (backwards ? -1 : 1);
    model.root.position.set(p.pos.x, p.pos.y, p.pos.z);
    model.root.rotation.y = p.yaw + this.legYaw;

    let key = 'idle';
    let base: Layer = { clip: 'Idle_Loop', time: wrap(w.time, IDLE_DURATION) };
    if (p.pos.y > 0.02) {
      key = 'jump';
      base = { clip: 'Jump_Loop', time: 0.3 };
    } else if (speed > 0.05) {
      key = 'walk';
      base = { clip: 'Walk_Loop', time: wrap(this.walkPhase, WALK_DURATION) };
    }
    const layers = p.element ? [base, { clip: 'Fist_R', time: 0 }] : [base];
    model.pose(key + (p.element ? '-armed' : ''), layers, dt);
    model.aimUpperBody(p.yaw, armPoseFor(p), dt, p.useTime !== null);

    if (this.held?.id !== (p.element ?? undefined)) {
      if (this.held) {
        model.hand.remove(this.held.weapon.root);
        this.held.weapon.dispose();
      }
      this.held = p.element ? { id: p.element, weapon: createWeapon(p.element) } : null;
      if (this.held) model.hand.add(this.held.weapon.root);
    }
    if (!this.held) return;
    const data = ELEMENTS[this.held.id];
    this.held.weapon.update({
      summon: p.summon,
      cast: p.useTime === null ? null : p.useTime / (data.windup + data.recovery),
      visible: !(data.thrown && p.useTime !== null && p.released),
      time: w.time,
      dt,
    });
  }
}
