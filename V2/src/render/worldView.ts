/** Assemble le mage, les cibles et les effets, et place la caméra. */
import * as THREE from 'three';
import { type SimEvent, type World, cameraRig } from '../sim/world';
import type { CharacterAssets } from './characterModel';
import { MageView } from './mageView';
import { MagicEffects } from './magicEffects';
import { TargetsView } from './targetsView';

const _look = new THREE.Vector3();

export class WorldView {
  private readonly mage: MageView;
  private readonly targets: TargetsView;
  private readonly effects: MagicEffects;

  constructor(scene: THREE.Scene, assets: CharacterAssets, world: World) {
    this.mage = new MageView(scene, assets);
    this.targets = new TargetsView(scene, assets, world);
    this.effects = new MagicEffects(scene);
  }

  handle(e: SimEvent, w: World): void {
    this.effects.handle(e, w, this.mage.hand);
  }

  update(w: World, camera: THREE.PerspectiveCamera, dt: number): void {
    this.mage.update(w, dt);
    this.targets.update(w, dt);
    this.effects.update(w, this.mage.hand, dt);
    const { pos, dir } = cameraRig(w.player);
    camera.position.set(pos.x, pos.y, pos.z);
    camera.lookAt(_look.set(pos.x + dir.x, pos.y + dir.y, pos.z + dir.z));
    camera.position.add(this.effects.shake);
  }
}
