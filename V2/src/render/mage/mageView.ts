/** Un combattant à l'écran : mage en tenue de son élément, ou mannequin d'entraînement. */
import * as THREE from 'three';
import { ELEMENTS, type ElementId } from '../../sim/elements';
import type { Mage, SimEvent, World } from '../../sim/world';
import { fxTime } from '../fx/shared';
import { Acting } from './acting';
import { BodyFx } from './bodyFx';
import { type CharacterAssets, CharacterModel } from './characterModel';
import { Costume, setGlow } from './costume';
import { HandAura } from './handAura';
import { IceBlock } from './iceBlocks';
import { Locomotion, type Motion } from './locomotion';
import { type Look, createLook, lookMaterial } from './lookMaterial';
import { WOOD } from './outfits';
import { RISE } from './pose';

const { clamp, damp, smoothstep } = THREE.MathUtils;
const TURN = Math.PI * 2;
/** Centre de rotation d'un corps projeté en l'air. */
const PIVOT = 0.95;
/** Chute (Death01), puis dissolution. */
const FALL_TIME = 1.25;
const DISSOLVE_TIME = 0.95;
const APPEAR_TIME = 0.45;
/** Tremblement et fissures avant la fin du gel. */
const THAW_WARNING = 0.9;
/** Au-delà de cette vitesse, le corps fait un salto au lieu de flotter. */
const LAUNCH_SPEED = 3.5;
/** Images où tout est dessiné une fois, pour compiler les shaders d'avance. */
const WARMUP_FRAMES = 2;

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _tilt = new THREE.Quaternion();
const _iceMatrix = new THREE.Matrix4();

export class MageView {
  /** Positions monde des paumes, à jour après update(). */
  readonly rightHand: THREE.Vector3;
  readonly leftHand: THREE.Vector3;
  private readonly model: CharacterModel;
  private readonly look: Look = createLook();
  private readonly costume: Costume | null;
  private readonly acting = new Acting();
  private readonly legs = new Locomotion();
  private readonly aura: HandAura;
  private readonly fx: BodyFx;
  private readonly ice: IceBlock;
  /** Tout ce qui vit en repère monde autour du corps. */
  private readonly around = new THREE.Group();
  private readonly motion: Motion = { left: 0, front: 0, turn: 0, air: false, velocityY: 0 };
  /** Dernière position simulée, pour porter les tissus d'un mage gelé. */
  private readonly lastPos = new THREE.Vector3();
  private mage: Mage | null = null;
  private element: ElementId = 'fire';
  private rival = false;
  private warmup = WARMUP_FRAMES;
  private yaw = 0;
  /** Bascule et vrille d'un corps projeté, en radians. */
  private tilt = 0;
  private spin = 0;
  private launch = 0;
  private airTime = 0;
  /** Esquive : inclinaison dans le repère du corps, et effacement. */
  private readonly dash = new THREE.Vector2();
  private ghost = 0;
  private iceAge = -1;
  private wasFrozen = false;
  private appear = 0;
  private flash = 0;

  constructor(
    scene: THREE.Scene,
    assets: CharacterAssets,
    readonly kind: Mage['kind'],
  ) {
    this.model = new CharacterModel(assets);
    this.rightHand = this.model.palms.r;
    this.leftHand = this.model.palms.l;
    const dummy = kind === 'dummy';
    for (const mesh of this.model.meshes) {
      const joints = (mesh.material as THREE.Material).name === 'M_Joints';
      const material = lookMaterial(this.look, dummy ? 'dummy' : 'body', joints);
      material.color.set(joints ? '#8a7a74' : '#ffffff');
      mesh.material = material;
    }
    this.costume = dummy ? null : new Costume(scene, this.model, this.look);
    this.aura = new HandAura(this.look, this.model.palms);
    this.around.add(this.aura.mesh);
    this.fx = new BodyFx(this.around, this.look.uGlowColor);
    this.ice = new IceBlock(this.around);
    scene.add(this.model.root, this.around);
    this.setElement('fire');
  }

  /** Change de classe : couleurs, tenue et aura. */
  setElement(id: ElementId): void {
    this.element = id;
    this.rival = false;
    this.dress();
  }

  private dress(): void {
    if (this.costume) this.costume.setElement(this.element, this.rival);
    else {
      this.look.uPalette.value[0].set(WOOD);
      setGlow(this.look, this.element);
    }
    this.aura.setElement(this.element);
  }

  setVisible(visible: boolean): void {
    this.model.root.visible = this.around.visible = visible;
    this.costume?.show(visible);
  }

  /** Nouvelle manche : plus aucun état en cours. */
  reset(): void {
    this.acting.reset();
    this.legs.reset();
    this.model.reset();
    this.ice.reset();
    this.costume?.restart();
    this.mage = null;
    this.tilt = this.spin = this.launch = this.airTime = this.ghost = this.flash = 0;
    this.dash.set(0, 0);
    this.iceAge = -1;
    this.wasFrozen = false;
    this.appear = 0;
    const { uChar, uEmber, uFrost, uShock, uStone, uHands } = this.look;
    for (const u of [uChar, uEmber, uFrost, uShock, uStone]) u.value = 0;
    uHands.value.set(0, 0);
  }

  handle(e: SimEvent, w: World): void {
    const m = this.mage && w.mages[this.mage.id];
    if (!m) return;
    this.acting.handle(e, m, w);
    if (e.type === 'hit' && e.mage === m.id && !e.dot) this.flash = e.absorbed ? 0.4 : 1;
  }

  update(m: Mage, w: World, dt: number): void {
    const { model, acting, legs, motion } = this;
    const first = this.mage === null;
    this.mage = m;
    const rival = m.id === 1 && w.mages[0].element === m.element;
    if (rival !== this.rival) {
      this.rival = rival;
      this.dress();
    }
    const up = m.hp > 0;
    const frozen = up && m.freeze > 0;
    const moved = _v.set(m.pos.x, m.pos.y, m.pos.z).sub(this.lastPos);
    if (first) moved.set(0, 0, 0);
    this.lastPos.set(m.pos.x, m.pos.y, m.pos.z);
    this.iceAge = frozen ? Math.max(0, this.iceAge) + dt : -1;

    if (this.iceAge > 0.1) {
      // Prisonnier de la glace : la pose et les plis ne changent plus.
      model.root.position.add(moved);
      this.costume?.carry(moved);
      model.root.updateMatrixWorld(true);
    } else {
      const turn = first ? 0 : THREE.MathUtils.euclideanModulo(m.yaw - this.yaw + Math.PI, TURN);
      motion.turn = damp(motion.turn, first || dt <= 0 ? 0 : (turn - Math.PI) / dt, 10, dt);
      this.yaw = m.yaw;
      const { speed } = ELEMENTS[m.element];
      motion.left = -m.moveRight * speed;
      motion.front = m.moveForward * speed;
      motion.air = m.pos.y > 0.02;
      motion.velocityY = m.velocityY;
      this.flight(m, up, dt);
      this.dodge(m, dt);
      if (up) acting.update(m, w, legs.gait, legs.phase, dt);
      this.place(m);
      if (up) {
        legs.update(acting.pose, motion, w.time, dt);
        model.root.quaternion.copy(model.body).multiply(_q.setFromAxisAngle(UP, legs.legYaw));
        model.base('Idle_Loop', 0, dt, 0.2);
        model.legs(legs.hips, legs.feet);
        model.upperBody(acting.pose, legs.legYaw);
      } else {
        model.root.quaternion.copy(model.body);
        model.base('Death01', Math.min(2.3, m.downTime * 1.9), dt, 0.12);
      }
      this.costume?.update(up ? smoothstep(acting.pose[RISE], 0, 0.5) : 0, dt);
    }
    model.readPalms();
    this.updateIce(m, w.time, frozen);
    this.updateLook(m, up, frozen, w.time, dt);
  }

  /** Place le corps : orientation, inclinaisons et lévitation. */
  private place(m: Mage): void {
    const { model, acting } = this;
    const { root, body } = model;
    body.setFromAxisAngle(UP, m.yaw + acting.spin + this.spin);
    // L'esquive bascule tout le corps, dans le repère du mage.
    const lean = this.dash.length();
    if (lean > 0.001) {
      _axis.set(this.dash.y / lean, 0, -this.dash.x / lean);
      body.multiply(_tilt.setFromAxisAngle(_axis, lean));
    }
    body.multiply(_q.setFromAxisAngle(_axis.set(1, 0, 0), this.tilt));
    const float = m.hp > 0 ? acting.pose[RISE] : 0;
    root.position.set(m.pos.x, m.pos.y + float, m.pos.z);
    if (Math.abs(this.tilt) > 0.001)
      root.position.add(_v.set(0, -PIVOT, 0).applyQuaternion(body)).y += PIVOT;
  }

  /** Projeté par un sort : salto s'il part vite, tournoiement s'il est soulevé. */
  private flight(m: Mage, up: boolean, dt: number): void {
    const air = m.launched && m.pos.y > 0.02;
    if (!air) {
      this.airTime = this.launch = 0;
      this.tilt -= Math.round(this.tilt / TURN) * TURN;
      this.spin -= Math.round(this.spin / TURN) * TURN;
      this.tilt = damp(this.tilt, 0, 14, dt);
      this.spin = damp(this.spin, 0, 10, dt);
      return;
    }
    this.airTime += dt;
    if (m.velocityY > LAUNCH_SPEED) this.launch = Math.max(this.launch, m.velocityY);
    if (!up || m.freeze > 0) this.tilt = damp(this.tilt, 0, 4, dt);
    else if (this.launch > 0) {
      const progress = clamp((this.launch - m.velocityY) / (2 * this.launch), 0, 1);
      this.tilt = -TURN * smoothstep(progress, 0, 0.94);
      this.spin += dt * 1.5;
    } else {
      const height = smoothstep(m.pos.y, 0, 0.9);
      this.tilt = damp(this.tilt, -1.15 * height, 6, dt);
      this.spin += dt * (2 + 7 * height);
    }
  }

  private dodge(m: Mage, dt: number): void {
    let x = 0;
    let z = 0;
    const { uSmear, uGhost } = this.look;
    if (m.dodge) {
      const { dir, time } = m.dodge;
      const s = Math.sin(m.yaw);
      const c = Math.cos(m.yaw);
      // Penché vers là où il file, puis redressé.
      const k = 0.62 * (1 - smoothstep(time, 0.24, 0.36));
      x = (dir.x * c - dir.z * s) * k;
      z = (dir.x * s + dir.z * c) * k;
      const stretch = -1.15 * smoothstep(time, 0, 0.08) * (1 - smoothstep(time, 0.18, 0.36));
      uSmear.value.set(dir.x * stretch, 0, dir.z * stretch);
    } else uSmear.value.multiplyScalar(Math.exp(-18 * dt));
    const rate = m.dodge ? 26 : 12;
    this.dash.set(damp(this.dash.x, x, rate, dt), damp(this.dash.y, z, rate, dt));
    const veiled = m.dodge ? (m.dodge.time < 0.26 ? 1 : 0) : m.evasive > 0 ? 0.2 : 0;
    this.ghost = damp(this.ghost, veiled, m.dodge ? 34 : 9, dt);
    uGhost.value = this.ghost < 0.01 ? 0 : this.ghost;
  }

  private updateIce(m: Mage, time: number, frozen: boolean): void {
    if (frozen) {
      const warning = clamp(1 - m.freeze / THAW_WARNING, 0, 1);
      const shiver = Math.sin(time * 67) * warning * 0.02;
      const { root } = this.model;
      _v.copy(root.position).setY(m.pos.y);
      _v.x += shiver;
      _iceMatrix.makeRotationY(m.yaw).setPosition(_v);
      this.ice.set(_iceMatrix, Math.min(1, this.iceAge / 0.22), warning);
      this.wasFrozen = true;
    } else if (this.wasFrozen) {
      this.wasFrozen = false;
      this.ice.set(null, 0, 0);
      this.ice.break(m.pos);
    }
  }

  private updateLook(m: Mage, up: boolean, frozen: boolean, time: number, dt: number): void {
    const { look, fx, model, acting } = this;
    const warming = this.warmup > 0;
    if (warming) this.warmup--;
    look.uTime.value = fxTime.value;

    // Dissolution après la chute, puis réapparition.
    this.appear = up ? Math.min(1, this.appear + dt / APPEAR_TIME) : 0;
    const fade = up ? 1 - this.appear : clamp((m.downTime - FALL_TIME) / DISSOLVE_TIME, 0, 1);
    look.uDissolve.value = fade;
    model.root.visible = fade < 1;
    for (const mesh of model.meshes) mesh.castShadow = fade < 0.5;
    this.costume?.show(fade < 1, fade < 0.5);
    fx.motes.value = fade === 0 || fade === 1 ? 0 : up ? -this.appear : fade;

    // Éclat des mains : il monte pendant la préparation et culmine au relâchement.
    const rest = this.kind === 'dummy' ? 0 : frozen || m.disoriented > 0 ? 0.25 : 0.8;
    const active = m.parry !== null || m.dodge ? 1.3 : rest;
    const pulse = 1 + 0.12 * Math.sin(time * 5) + acting.charge * 0.12 * Math.sin(time * 31);
    const power = up ? (active + acting.charge * 0.9) * pulse : 0;
    const solo = m.cast?.slot === 0 && m.element !== 'earth';
    const { uHands, uGlow } = look;
    uHands.value.x = damp(uHands.value.x, power, 22, dt);
    uHands.value.y = damp(uHands.value.y, solo ? power * 0.45 : power, 22, dt);
    this.aura.mesh.visible = warming || Math.max(uHands.value.x, uHands.value.y) > 0.03;
    uGlow.value = (up ? 0.85 + 0.12 * Math.sin(time * 2.1) : 0.5) + acting.charge * 0.6;
    if (this.kind === 'dummy') uGlow.value *= 0.45 + 0.55 * (m.hp / m.maxHp);

    this.flash = damp(this.flash, 0, 13, dt);
    look.uFlash.value = this.flash < 0.02 ? 0 : this.flash * 0.3;
    const frost = frozen ? 1 : m.frostArmor > 0 ? 0.4 : m.slow > 0 ? 0.3 : 0;
    look.uFrost.value = damp(look.uFrost.value, frost, frozen ? 14 : 5, dt);
    look.uStone.value = damp(look.uStone.value, m.stoneSkin > 0 ? 1 : 0, 7, dt);
    look.uShock.value = up && m.shock > 0 ? 1 : 0;
    const burning = up && m.burn > 0;
    look.uEmber.value = damp(look.uEmber.value, burning ? 1 : 0, burning ? 6 : 1.6, dt);
    // Seuls les mannequins noircissent beaucoup : la tenue d'un mage reste lisible.
    const char = burning ? (this.kind === 'dummy' ? 1 : 0.45) : 0;
    look.uChar.value = damp(look.uChar.value, char, burning ? 2.6 : 0.6, dt);
    fx.burn.value = burning ? Math.min(1, m.burn * 2) * (this.kind === 'dummy' ? 1 : 0.17) : 0;
    fx.shock.value = up ? Math.min(1, m.shock * 4) : 0;

    // De la cheville à la base du crâne, prolongé jusqu'au sommet.
    fx.feet
      .setFromMatrixPosition(model.bone('foot_l').matrixWorld)
      .add(_v.setFromMatrixPosition(model.bone('foot_r').matrixWorld))
      .multiplyScalar(0.5);
    fx.axis.setFromMatrixPosition(model.bone('Head').matrixWorld).sub(fx.feet).multiplyScalar(1.12);
    fx.update(warming);
    this.ice.update(dt, warming);
  }
}
