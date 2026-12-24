/** Un combattant à l'écran : mage ou mannequin (version provisoire). */
import * as THREE from 'three';
import { ELEMENTS, type ElementId } from '../../sim/elements';
import type { Mage, SimEvent, World } from '../../sim/world';
import { armPoseFor } from './armPoses';
import { type CharacterAssets, CharacterModel, type Layer } from './characterModel';

const wrap = (t: number, d: number) => ((t % d) + d) % d;

export class MageView {
  /** Positions monde des mains, à jour après update(). */
  readonly rightHand = new THREE.Vector3();
  readonly leftHand = new THREE.Vector3();
  private readonly model: CharacterModel;
  private phase = 0;

  constructor(
    private readonly scene: THREE.Scene,
    assets: CharacterAssets,
    readonly kind: Mage['kind'],
  ) {
    this.model = new CharacterModel(assets, { main: '#f2ede2', joints: '#c8402f' });
    scene.add(this.model.root);
  }

  /** Change de classe : couleurs, tenue et aura. Appelé avant chaque match. */
  setElement(id: ElementId): void {
    this.model.glow(new THREE.Color(ELEMENTS[id].color), 0.6);
  }

  setVisible(visible: boolean): void {
    this.model.root.visible = visible;
  }

  /** Nouvelle manche : plus aucun état en cours. */
  reset(): void {
    this.phase = 0;
  }

  handle(e: SimEvent, w: World): void {
    void e;
    void w;
  }

  update(m: Mage, w: World, dt: number): void {
    const speed = Math.hypot(m.moveForward, m.moveRight);
    this.phase += dt * 2.1 * speed * (m.moveForward < -0.1 ? -1 : 1);
    this.model.root.position.set(m.pos.x, m.pos.y, m.pos.z);
    this.model.root.rotation.y = m.yaw;
    let layer: Layer = { clip: 'Idle_Loop', time: wrap(w.time, 2) };
    if (m.hp <= 0) layer = { clip: 'Death01', time: Math.min(1.5, m.downTime * 1.3) };
    else if (speed > 0.05) layer = { clip: 'Walk_Loop', time: wrap(this.phase, 1.33) };
    this.model.pose(layer.clip, [layer], dt);
    if (m.hp > 0) this.model.aimUpperBody(m.yaw, armPoseFor(m), dt, m.cast !== null);
    this.rightHand.copy(this.model.hand.position);
    this.leftHand.copy(this.rightHand);
    void this.scene;
  }
}
