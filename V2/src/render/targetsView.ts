/** Mannequins et disques, avec leurs états élémentaires (version provisoire). */
import * as THREE from 'three';
import { DISC_RADIUS, isUp } from '../sim/targets';
import type { World } from '../sim/world';
import { type CharacterAssets, CharacterModel } from './characterModel';

function createDisc(): THREE.Group {
  const group = new THREE.Group();
  ['#f4efe4', '#d8452e', '#f4efe4', '#d8452e'].forEach((color, i) => {
    const r = DISC_RADIUS * (1 - i * 0.27);
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, 0.08, 20),
      new THREE.MeshStandardMaterial({ color, roughness: 0.8 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.z = i * 0.02;
    group.add(ring);
  });
  return group;
}

export class TargetsView {
  private readonly dummies = new Map<number, CharacterModel>();
  private readonly discs = new Map<number, THREE.Group>();

  constructor(scene: THREE.Scene, assets: CharacterAssets, world: World) {
    for (const t of world.targets) {
      if (t.kind === 'disc') {
        const disc = createDisc();
        this.discs.set(t.id, disc);
        scene.add(disc);
      } else {
        const dummy = new CharacterModel(assets, { main: '#c79a5b', joints: '#6e4a2c' });
        this.dummies.set(t.id, dummy);
        scene.add(dummy.root);
      }
    }
  }

  update(w: World, dt: number): void {
    for (const t of w.targets) {
      const disc = this.discs.get(t.id);
      if (disc) {
        disc.visible = isUp(t);
        disc.position.set(t.pos.x, t.pos.y, t.pos.z);
        disc.rotation.y = t.yaw;
        continue;
      }
      const dummy = this.dummies.get(t.id)!;
      dummy.root.position.set(t.pos.x, t.pos.y, t.pos.z);
      dummy.root.rotation.y = t.yaw;
      if (!isUp(t))
        dummy.pose('down', [{ clip: 'Death01', time: Math.min(1.5, t.downTime * 1.3) }], dt, 0.06);
      else if (t.sinceHit < 0.35) {
        const clip = t.hitHead ? 'Hit_Head' : 'Hit_Chest';
        dummy.pose(clip, [{ clip, time: Math.min(0.33, t.sinceHit) }], dt, 0.03);
      } else dummy.pose('idle', [{ clip: 'Idle_Loop', time: 0 }], dt, 0.25);
      dummy.flash(t.sinceHit < 0.06 ? 0.7 : 0);
    }
  }
}
