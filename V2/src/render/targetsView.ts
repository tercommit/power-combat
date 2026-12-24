/** Mannequins enchantés et sceaux flottants, avec leurs états élémentaires. */
import * as THREE from 'three';
import { RESPAWN_TIME, TARGET_HP, type Target, isUp } from '../sim/targets';
import type { World } from '../sim/world';
import { BodyFx } from './arena/bodyFx';
import { type DummyUniforms, enchant } from './arena/dummyMaterial';
import { IceBlocks } from './arena/iceBlocks';
import { FloatingSeal, LifeCircles } from './arena/seals';
import { type CharacterAssets, CharacterModel } from './characterModel';

const PIVOT = 0.95;
/** Chute (Death01), puis dissolution. */
const FALL_TIME = 1.1;
const DISSOLVE_TIME = 0.95;
const APPEAR_TIME = 0.7;
const LAND_TIME = 0.4;
/** Tremblement et fissures avant la fin du gel. */
const THAW_WARNING = 0.9;
/** Au-delà de cette vitesse, la cible fait un salto au lieu de flotter. */
const LAUNCH_SPEED = 3.5;

const _euler = new THREE.Euler();
const _pivot = new THREE.Vector3();
const { damp, clamp, smoothstep } = THREE.MathUtils;

class Dummy {
  readonly model: CharacterModel;
  readonly uniforms: DummyUniforms;
  private readonly head: THREE.Object3D;
  private readonly foot: THREE.Object3D;
  private readonly otherFoot: THREE.Object3D;
  private readonly meshes: THREE.Object3D[] = [];
  /** Bascule (autour de la largeur du corps) et vrille, en radians. */
  private tilt = 0;
  private spin = 0;
  private launch = 0;
  private airTime = 0;
  private sinceLanding = 9;
  private iceAge = -1;
  private appear = 1;

  constructor(
    scene: THREE.Scene,
    assets: CharacterAssets,
    private readonly index: number,
    private readonly fx: BodyFx,
    private readonly ice: IceBlocks,
    private readonly circles: LifeCircles,
    time: { value: number },
  ) {
    this.model = new CharacterModel(assets, { main: '#efbb74', joints: '#70452a' });
    const { root } = this.model;
    this.uniforms = enchant(root, time);
    this.head = root.getObjectByName('Head') ?? root;
    this.foot = root.getObjectByName('foot_l') ?? root;
    this.otherFoot = root.getObjectByName('foot_r') ?? root;
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) this.meshes.push(o);
    });
    scene.add(root);
  }

  update(t: Target, time: number, dt: number): void {
    const up = isUp(t);
    const frozen = up && t.freeze > 0;
    const { root } = this.model;
    const { uniforms: u, fx, index } = this;

    this.updateFlight(t, up, frozen, dt);
    // Frissons : foudre, ou glace sur le point de céder.
    const warning = frozen ? clamp(1 - t.freeze / THAW_WARNING, 0, 1) : 0;
    const shiver = Math.max(up && t.shock > 0 ? 0.035 : 0, warning * 0.03);
    const shake = (n: number) => Math.sin(time * n + index) * shiver;
    root.rotation.order = 'YXZ';
    root.rotation.set(this.tilt + shake(71), t.yaw + this.spin, shake(83));
    _euler.set(this.tilt, t.yaw + this.spin, 0, 'YXZ');
    _pivot.set(0, -PIVOT, 0).applyEuler(_euler);
    root.position.set(
      t.pos.x + _pivot.x + shake(67),
      t.pos.y + PIVOT + _pivot.y,
      t.pos.z + _pivot.z + shake(59),
    );

    this.pose(t, up, frozen, dt);
    this.model.flash(t.sinceHit < 0.07 ? 0.45 : 0);

    // Glace : le bloc suit le corps, puis éclate au dégel.
    if (frozen) {
      this.iceAge = Math.max(0, this.iceAge) + dt;
      root.updateMatrix();
      this.ice.set(index, root.matrix, Math.min(1, this.iceAge / 0.22), warning);
    } else if (this.iceAge >= 0) {
      this.iceAge = -1;
      this.ice.set(index, null, 0, 0);
      this.ice.break(t.pos);
    }

    // Dissolution après la chute, puis réapparition.
    this.appear = up ? Math.min(1, this.appear + dt / APPEAR_TIME) : 0;
    const fade = up ? 1 - this.appear : clamp((t.downTime - FALL_TIME) / DISSOLVE_TIME, 0, 1);
    u.uDissolve.value = fade;
    for (const mesh of this.meshes) {
      mesh.visible = fade < 1;
      mesh.castShadow = fade < 0.5;
    }
    fx.motes[index] = fade === 0 || fade === 1 ? 0 : up ? -this.appear : fade;

    u.uFrost.value = damp(u.uFrost.value, frozen ? 1 : 0, frozen ? 14 : 5, dt);
    u.uShock.value = up && t.shock > 0 ? 1 : 0;
    const burning = up && t.burn > 0;
    u.uEmber.value = damp(u.uEmber.value, burning ? 1 : 0, burning ? 6 : 1.6, dt);
    if (up && this.appear < 1) u.uChar.value = 0;
    else u.uChar.value = damp(u.uChar.value, burning ? 1 : 0, burning ? 2.6 : 0.4, dt);
    u.uRune.value = up ? 0.55 + 0.45 * (t.hp / TARGET_HP) : Math.max(0, 0.5 - t.downTime);
    fx.burn[index] = burning ? Math.min(1, t.burn * 2) : 0;
    fx.shock[index] = up ? t.shock : 0;

    fx.feet[index]
      .setFromMatrixPosition(this.foot.matrixWorld)
      .add(_pivot.setFromMatrixPosition(this.otherFoot.matrixWorld))
      .multiplyScalar(0.5);
    // De la cheville à la base du crâne, prolongé jusqu'au sommet.
    fx.axis[index]
      .setFromMatrixPosition(this.head.matrixWorld)
      .sub(fx.feet[index])
      .multiplyScalar(1.12);

    const arc = up ? t.hp / TARGET_HP : t.downTime / RESPAWN_TIME;
    const flare = up ? 1 - this.appear : 0;
    this.circles.set(index, t.pos.x, t.pos.z, arc, up, flare);
  }

  private updateFlight(t: Target, up: boolean, frozen: boolean, dt: number): void {
    const air = t.pos.y > 0.02;
    if (air && this.airTime === 0) this.launch = 0;
    if (air && t.velocityY > LAUNCH_SPEED) this.launch = Math.max(this.launch, t.velocityY);
    if (!air) {
      if (this.airTime > 0.25 && up) this.sinceLanding = 0;
      this.airTime = 0;
      this.sinceLanding += dt;
      // Fin du mouvement par le plus court chemin.
      const turn = Math.PI * 2;
      this.tilt -= Math.round(this.tilt / turn) * turn;
      this.spin -= Math.round(this.spin / turn) * turn;
      this.tilt = damp(this.tilt, 0, 14, dt);
      this.spin = damp(this.spin, 0, 10, dt);
      return;
    }
    this.airTime += dt;
    if (!up || frozen) {
      this.tilt = damp(this.tilt, 0, 4, dt);
    } else if (this.launch > 0) {
      // Projeté : un salto arrière complet, calé sur la vitesse verticale.
      const progress = clamp((this.launch - t.velocityY) / (2 * this.launch), 0, 1);
      this.tilt = -Math.PI * 2 * smoothstep(progress, 0, 0.94);
      this.spin += dt * 1.5;
    } else {
      // Aspiré : couché dans le vent, il tournoie.
      const height = smoothstep(t.pos.y, 0, 0.9);
      this.tilt = damp(this.tilt, -1.15 * height, 6, dt);
      this.spin += dt * (2 + 7 * height);
    }
  }

  private pose(t: Target, up: boolean, frozen: boolean, dt: number): void {
    const { model } = this;
    // La glace saisit la cible dans son geste ; ensuite la pose ne change plus.
    if (frozen && this.iceAge > 0.1) return;
    if (!up) {
      model.pose('down', [{ clip: 'Death01', time: Math.min(2.3, t.downTime * 2) }], dt, 0.06);
    } else if (t.sinceHit < 0.35) {
      const clip = t.hitHead ? 'Hit_Head' : 'Hit_Chest';
      model.pose(clip, [{ clip, time: Math.min(0.33, t.sinceHit) }], dt, 0.03);
    } else if (this.airTime > 0) {
      model.pose('air', [{ clip: 'Jump_Loop', time: (this.airTime * 2) % 2.5 }], dt, 0.12);
    } else if (this.sinceLanding < LAND_TIME) {
      model.pose('land', [{ clip: 'Jump_Land', time: this.sinceLanding * 1.6 }], dt, 0.08);
    } else if (t.shock > 0) {
      model.pose('shock', [{ clip: 'Hit_Chest', time: 0.12 }], dt, 0.08);
    } else {
      model.pose('idle', [{ clip: 'Idle_Loop', time: 0 }], dt, 0.25);
    }
  }
}

export class TargetsView {
  private readonly dummies = new Map<number, Dummy>();
  private readonly seals = new Map<number, FloatingSeal>();
  private readonly time = { value: 0 };
  private readonly fx: BodyFx;
  private readonly ice: IceBlocks;
  private readonly circles: LifeCircles;

  constructor(scene: THREE.Scene, assets: CharacterAssets, world: World) {
    const count = world.targets.filter((t) => t.kind === 'dummy').length;
    this.fx = new BodyFx(scene, count, this.time);
    this.ice = new IceBlocks(scene, count);
    this.circles = new LifeCircles(scene, count, this.time);
    for (const t of world.targets) {
      if (t.kind === 'disc') {
        const seal = new FloatingSeal(t.id, this.time);
        this.seals.set(t.id, seal);
        scene.add(seal.root);
      } else {
        const { fx, ice, circles, time } = this;
        const index = this.dummies.size;
        this.dummies.set(t.id, new Dummy(scene, assets, index, fx, ice, circles, time));
      }
    }
  }

  update(w: World, dt: number): void {
    this.time.value = w.time;
    for (const t of w.targets) {
      const seal = this.seals.get(t.id);
      if (seal) {
        seal.root.position.set(t.pos.x, t.pos.y, t.pos.z);
        seal.root.rotation.y = t.yaw;
        seal.update(isUp(t), dt);
      } else this.dummies.get(t.id)!.update(t, w.time, dt);
    }
    this.fx.update();
    this.ice.update(dt);
    this.circles.update();
  }
}
