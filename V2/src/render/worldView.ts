/** Affiche l'état de la simulation : personnage, objet tenu, cibles, projectiles. */
import * as THREE from 'three';
import { ITEMS, type ItemId } from '../sim/items';
import { DISC_RADIUS, isUp } from '../sim/targets';
import { type SimEvent, type World, cameraRig } from '../sim/world';
import { armPoseFor } from './armPoses';
import { type CharacterAssets, CharacterModel, type Layer } from './characterModel';
import { Effects } from './effects';
import { createItemModel, createProjectileModel, disposeModel } from './itemModels';

const WALK_DURATION = 1.33;
const IDLE_DURATION = 2;
const wrap = (t: number, d: number) => ((t % d) + d) % d;
const _v = new THREE.Vector3();

function createDisc(): THREE.Group {
  const group = new THREE.Group();
  ['#f4efe4', '#d8452e', '#f4efe4', '#d8452e'].forEach((color, i) => {
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(
        DISC_RADIUS * (1 - i * 0.27),
        DISC_RADIUS * (1 - i * 0.27),
        0.08,
        20,
      ),
      new THREE.MeshStandardMaterial({ color, roughness: 0.8 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.z = i * 0.02;
    ring.castShadow = true;
    group.add(ring);
  });
  return group;
}

export class WorldView {
  private readonly player: CharacterModel;
  private readonly dummies = new Map<number, CharacterModel>();
  private readonly discs = new Map<number, THREE.Group>();
  private readonly projectiles = new Map<number, THREE.Group>();
  private readonly effects: Effects;
  private held: { id: ItemId; model: THREE.Group } | null = null;
  private walkPhase = 0;
  private legYaw = 0;

  constructor(
    private readonly scene: THREE.Scene,
    assets: CharacterAssets,
    world: World,
  ) {
    this.effects = new Effects(scene);
    // Couleurs de Kai, le combattant de la V1.
    this.player = new CharacterModel(assets, { main: '#f2ede2', joints: '#c8402f' });
    scene.add(this.player.root, this.player.hand);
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

  handle(e: SimEvent): void {
    const color = e.type === 'dismiss' ? '#ffffff' : ITEMS[e.item].color;
    const fx = this.effects;
    const hand = this.player.hand.position;
    switch (e.type) {
      case 'summon':
        // La main se lève : l'éclat part de l'endroit où elle arrive.
        fx.burst(_v.copy(hand).setY(this.player.root.position.y + 1.6), color, 26, 2.2);
        fx.wave(_v.copy(this.player.root.position).setY(0.03), color, 0.2, 1.3, 0.5);
        break;
      case 'dismiss':
        fx.burst(hand, color, 14, 1.5);
        break;
      case 'use':
        if (e.item === 'blaster') fx.burst(hand, color, 4, 2, 0.6);
        break;
      case 'hit':
        fx.burst(e.pos, e.head ? '#fff2a8' : color, e.ko ? 30 : 12, e.ko ? 5 : 3.5);
        fx.addShake(Math.min(0.12, e.damage / 700));
        break;
      case 'impact':
        fx.burst(e.pos, '#d9c49a', 7, 2);
        break;
      case 'slam':
        fx.wave(_v.copy(e.pos).setY(0.04), color, 0.3, 2.4, 0.45);
        fx.burst(_v, '#d9c49a', 28, 4, 1.3);
        fx.addShake(0.2);
        break;
      case 'explosion':
        fx.wave(e.pos, '#ffd27a', 0.3, 2.2, 0.35, true);
        fx.wave(_v.copy(e.pos).setY(0.05), color, 0.5, 3.4, 0.5);
        fx.burst(e.pos, '#ff9a3d', 50, 8, 1.8);
        fx.addShake(0.28);
        break;
    }
  }

  update(w: World, camera: THREE.PerspectiveCamera, dt: number): void {
    this.updatePlayer(w, dt);
    this.updateTargets(w, dt);
    this.updateProjectiles(w);
    this.effects.update(dt);
    const rig = cameraRig(w.player);
    camera.position.copy(rig.pos as THREE.Vector3);
    camera.lookAt(_v.copy(rig.pos as THREE.Vector3).add(rig.dir as THREE.Vector3));
    camera.position.add(this.effects.shake);
  }

  private updatePlayer(w: World, dt: number): void {
    const p = w.player;
    const model = this.player;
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
    const layers = p.item ? [base, { clip: 'Fist_R', time: 0 }] : [base];
    model.pose(key + (p.item ? '-armed' : ''), layers, dt);
    model.aimUpperBody(p.yaw, armPoseFor(p), dt, p.useTime !== null);

    if (this.held?.id !== p.item) {
      if (this.held) {
        model.hand.remove(this.held.model);
        disposeModel(this.held.model);
      }
      this.held = p.item ? { id: p.item, model: createItemModel(p.item) } : null;
      if (this.held) model.hand.add(this.held.model);
    }
    if (!this.held) return;
    const item = ITEMS[this.held.id];
    const thrown = item.kind === 'ranged' && !!item.thrown && p.useTime !== null && p.released;
    this.held.model.visible = !thrown;
    // Apparition : l'objet grandit en tournoyant avec un léger dépassement.
    const k = p.summon - 1;
    this.held.model.scale.setScalar(Math.max(0.01, 1 + 2.7 * k ** 3 + 1.7 * k ** 2));
    this.held.model.rotation.z = (1 - p.summon) ** 2 * 9;
  }

  private updateTargets(w: World, dt: number): void {
    for (const t of w.targets) {
      const disc = this.discs.get(t.id);
      if (disc) {
        disc.visible = isUp(t);
        disc.position.set(t.pos.x, t.pos.y, t.pos.z);
        disc.rotation.y = t.yaw;
        disc.scale.setScalar(Math.min(1, t.sinceHit > 90 ? 1 : t.sinceHit * 4));
        continue;
      }
      const dummy = this.dummies.get(t.id)!;
      dummy.root.position.set(t.pos.x, t.pos.y, t.pos.z);
      dummy.root.rotation.y = t.yaw;
      if (!isUp(t)) {
        dummy.pose('down', [{ clip: 'Death01', time: Math.min(1.5, t.downTime * 1.3) }], dt, 0.06);
      } else if (t.sinceHit < 0.35) {
        const clip = t.hitHead ? 'Hit_Head' : 'Hit_Chest';
        dummy.pose(clip, [{ clip, time: Math.min(0.33, t.sinceHit) }], dt, 0.03);
      } else {
        dummy.pose('idle', [{ clip: 'Idle_Loop', time: 0 }], dt, 0.25);
      }
      dummy.flash(t.sinceHit < 0.06 ? 0.7 : 0);
    }
  }

  private updateProjectiles(w: World): void {
    const alive = new Set(w.projectiles.map((p) => p.id));
    for (const [id, model] of this.projectiles) {
      if (alive.has(id)) continue;
      this.scene.remove(model);
      disposeModel(model);
      this.projectiles.delete(id);
    }
    for (const p of w.projectiles) {
      let model = this.projectiles.get(p.id);
      if (!model) {
        model = createProjectileModel(p.item);
        this.projectiles.set(p.id, model);
        this.scene.add(model);
      }
      model.position.set(p.pos.x, p.pos.y, p.pos.z);
      if (ITEMS[p.item].id === 'bomb') model.rotation.set(p.age * 9, 0, p.age * 4);
      else {
        model.lookAt(p.pos.x + p.vel.x, p.pos.y + p.vel.y, p.pos.z + p.vel.z);
        // La pointe est en avant du centre : on recule pour qu'elle soit au point touché.
        if (p.item === 'spear') model.translateZ(-0.95);
      }
    }
  }
}
