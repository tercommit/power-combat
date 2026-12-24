/** Le mage : déplacement, gestes et arme en main. */
import * as THREE from 'three';
import { ELEMENTS, ELEMENT_ORDER, type ElementId } from '../sim/elements';
import type { World } from '../sim/world';
import { armPoseFor } from './armPoses';
import { type CharacterAssets, CharacterModel, type Layer } from './characterModel';
import { type Weapon, createWeapon } from './weaponModels';
import { Costume } from './weapons/costume';

const WALK_DURATION = 1.33;
const IDLE_DURATION = 2;
const wrap = (t: number, d: number) => ((t % d) + d) % d;

/** Hauteur de lévitation pendant l'invocation, en mètres. */
const HOVER_HEIGHT = 0.15;
/** Images pendant lesquelles toutes les armes sont dessinées, minuscules, pour compiler. */
const WARMUP_FRAMES = 3;
const LIGHT = Object.fromEntries(
  ELEMENT_ORDER.map((id) => [id, new THREE.Color(ELEMENTS[id].color)]),
) as Record<ElementId, THREE.Color>;

export class MageView {
  private readonly model: CharacterModel;
  private readonly costume: Costume;
  /** Les cinq armes existent en permanence : aucun matériau créé en jeu. */
  private readonly weapons: { id: ElementId; weapon: Weapon; level: number }[];
  /** Lumière unique portée par la main (intensité 0 sans arme). */
  private readonly light = new THREE.PointLight('#ffffff', 0, 8, 1.6);
  private readonly tint = new THREE.Color();
  private frames = 0;
  private walkPhase = 0;
  private legYaw = 0;
  private hover = 0;
  private power = 0;
  private open = 0;

  constructor(scene: THREE.Scene, assets: CharacterAssets) {
    // Couleurs de Kai, le combattant de la V1.
    this.model = new CharacterModel(assets, { main: '#f2ede2', joints: '#c8402f' });
    this.costume = new Costume(scene, this.model);
    this.weapons = ELEMENT_ORDER.map((id) => ({ id, weapon: createWeapon(id), level: 0 }));
    for (const { weapon } of this.weapons) this.model.hand.add(weapon.root);
    this.model.hand.add(this.light);
    scene.add(this.model.root, this.model.hand);
  }

  /** Position monde de la main droite. */
  get hand(): THREE.Vector3 {
    return this.model.hand.position;
  }

  update(w: World, dt: number): void {
    const p = w.player;
    const model = this.model;
    const { damp } = THREE.MathUtils;
    // L'invocation soulève le mage ; il se repose juste avant la fin.
    const summoning = p.element !== null && p.useTime === null && p.summon < 0.78;
    this.hover = damp(this.hover, summoning ? 1 : 0, summoning ? 11 : 9, dt);

    // Les jambes s'orientent vers le déplacement ; en reculant, la marche est inversée.
    const speed = Math.hypot(p.moveForward, p.moveRight);
    const gliding = summoning || this.hover > 0.45;
    const backwards = p.moveForward < -0.1;
    let legs = 0;
    if (speed > 0.05 && !gliding) {
      const s = backwards ? -1 : 1;
      legs = THREE.MathUtils.clamp(-Math.atan2(p.moveRight * s, p.moveForward * s), -1.1, 1.1);
    }
    this.legYaw = damp(this.legYaw, legs, 12, dt);
    this.walkPhase += dt * 2.1 * speed * (backwards ? -1 : 1);
    const float = this.hover * (HOVER_HEIGHT + 0.015 * Math.sin(w.time * 5));
    model.root.position.set(p.pos.x, p.pos.y + float, p.pos.z);
    model.root.rotation.y = p.yaw + this.legYaw;

    let key = 'idle';
    let base: Layer = { clip: 'Idle_Loop', time: wrap(w.time, IDLE_DURATION) };
    if (p.pos.y > 0.02) {
      key = 'jump';
      base = { clip: 'Jump_Loop', time: 0.3 };
    } else if (speed > 0.05 && !gliding) {
      key = 'walk';
      base = { clip: 'Walk_Loop', time: wrap(this.walkPhase, WALK_DURATION) };
    }
    const layers = p.element ? [base, { clip: 'Fist_R', time: 0 }] : [base];
    model.pose(key + (p.element ? '-armed' : ''), layers, dt);
    model.hover(this.hover, w.time);

    const arms = armPoseFor(p);
    const thrown = p.element !== null && ELEMENTS[p.element].thrown === true;
    const empty = thrown && p.useTime !== null && p.released;
    this.open = damp(this.open, p.element === 'wind' || empty ? 1 : 0, 18, dt);
    model.openHand('r', this.open * 0.85);
    model.openHand('l', arms ? arms.leftWeight * (1 - arms.leftGrip) * 0.85 : 0);
    model.palmUp = p.element === 'wind';
    model.aimUpperBody(p.yaw, arms, dt, p.useTime !== null);
    model.hand.updateMatrixWorld(true);

    this.updateWeapons(w, empty, dt);
    this.costume.update(p.yaw, this.tint, this.power, this.hover, dt);
  }

  private updateWeapons(w: World, empty: boolean, dt: number): void {
    const p = w.player;
    const { damp } = THREE.MathUtils;
    const warming = this.frames < WARMUP_FRAMES;
    this.frames++;
    let cast = 0;
    for (const slot of this.weapons) {
      const held = slot.id === p.element;
      const { windup, recovery } = ELEMENTS[slot.id];
      // Une arme quittée se défait vite, en sens inverse de sa formation.
      if (held) slot.level = p.summon;
      else slot.level = Math.max(0, slot.level - dt / 0.28);
      const root = slot.weapon.root;
      const visible = held ? !empty : slot.level > 0;
      if (held && empty) slot.level = 0;
      root.scale.setScalar(warming && !visible ? 1e-4 : 1);
      if (!visible && !warming) {
        root.visible = false;
        continue;
      }
      const casting = held && p.useTime !== null;
      if (casting) cast = 1 - Math.min(1, Math.abs(p.useTime! - windup) / windup);
      slot.weapon.update({
        summon: slot.level,
        cast: casting ? p.useTime! / (windup + recovery) : null,
        visible: true,
        time: w.time,
        dt,
      });
    }

    // Lueur commune : lumière de la main, articulations, yeux et liserés.
    if (p.element) this.tint.lerp(LIGHT[p.element], 1 - Math.exp(-12 * dt));
    const target = p.element ? 0.35 + 0.65 * p.summon : 0;
    this.power = damp(this.power, target, 10, dt);
    const flicker = 1 + 0.07 * Math.sin(w.time * 11) + 0.05 * Math.sin(w.time * 17.3);
    this.light.color.copy(this.tint);
    this.light.intensity = empty ? 0 : this.power * (2.4 + cast * 4) * flicker;
    // Devant la main, pour éclairer aussi le mage et le sol.
    this.light.position.set(0, 0, p.element === 'wind' ? 0.6 : 0.5);
    this.model.glow(this.tint, this.power * (0.75 + 0.12 * Math.sin(w.time * 3) + cast * 0.6));
  }
}
