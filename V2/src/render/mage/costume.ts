/** Garde-robe d'un mage : les cinq tenues existent d'avance, une seule est affichée. */
import * as THREE from 'three';
import { ELEMENTS, ELEMENT_ORDER, type ElementId } from '../../sim/elements';
import type { CharacterModel } from './characterModel';
import { type Capsule, Cloth } from './cloth';
import { gearSkeleton } from './gear';
import { type Look, lookMaterial } from './lookMaterial';
import { DARK, OUTFITS } from './outfits';

const STEP = 1 / 60;
const _forward = new THREE.Vector3();
const _white = new THREE.Color('#ffffff');
/** Pièces rigides partagées par les deux mages. */
const gearCache = new Map<ElementId, THREE.BufferGeometry>();

function gearGeometry(id: ElementId): THREE.BufferGeometry {
  let geometry = gearCache.get(id);
  if (!geometry) gearCache.set(id, (geometry = OUTFITS[id].gear()));
  return geometry;
}

/** Couleurs lumineuses de l'élément. */
export function setGlow(look: Look, id: ElementId): void {
  const { color, core } = ELEMENTS[id];
  look.uGlowColor.value.set(color).multiplyScalar(2);
  look.uCoreColor.value.set(core).lerp(_white, 0.1).multiplyScalar(2.1);
}

export class Costume {
  private readonly sets = {} as Record<ElementId, { gear: THREE.Mesh; cloth: Cloth }>;
  private readonly capsules: Capsule[] = [];
  private readonly starts: Capsule[];
  private readonly goals: Capsule[];
  private readonly segments: [string, string][] = [];
  private element: ElementId = 'fire';
  private clock = 0;
  /** Le corps vient d'être replacé : pas de balayage depuis l'ancienne position. */
  private moved = true;

  /** À construire avant la première pose : tout est décrit sur le corps au repos. */
  constructor(
    scene: THREE.Scene,
    private readonly model: CharacterModel,
    private readonly look: Look,
  ) {
    const skeleton = gearSkeleton(model);
    const solid = lookMaterial(look, 'gear');
    const fabric = lookMaterial(look, 'cloth');
    for (const id of ELEMENT_ORDER) {
      const gear = new THREE.SkinnedMesh(gearGeometry(id), solid);
      gear.bind(skeleton, new THREE.Matrix4());
      gear.castShadow = true;
      gear.frustumCulled = false;
      gear.visible = false;
      model.root.add(gear);
      const cloth = new Cloth(model, OUTFITS[id].panels, fabric);
      cloth.mesh.visible = false;
      scene.add(cloth.mesh);
      this.sets[id] = { gear, cloth };
    }

    for (const side of ['l', 'r'])
      this.segments.push([`thigh_${side}`, `calf_${side}`], [`calf_${side}`, `foot_${side}`]);
    this.segments.push(['pelvis', 'spine_03']);
    for (const [from] of this.segments)
      this.capsules.push({
        a: new THREE.Vector3(),
        b: new THREE.Vector3(),
        radius: from === 'pelvis' ? 0.18 : from.startsWith('thigh') ? 0.12 : 0.09,
      });
    const copy = () => this.capsules.map((c) => ({ ...c, a: c.a.clone(), b: c.b.clone() }));
    this.starts = copy();
    this.goals = copy();
  }

  setElement(id: ElementId, rival: boolean): void {
    this.element = id;
    const { palette, rival: other, zones } = OUTFITS[id];
    const { uPalette, uZones } = this.look;
    [...(rival ? other : palette).colors, '#ffffff', DARK].forEach((c, i) =>
      uPalette.value[i].set(c),
    );
    uZones.value.set(zones);
    setGlow(this.look, id);
    this.restart();
  }

  /** Repose les tissus sur le corps. */
  restart(): void {
    this.moved = true;
    this.sets[this.element].cloth.restart();
  }

  show(visible: boolean, shadow = true): void {
    for (const id of ELEMENT_ORDER) {
      const on = visible && id === this.element;
      const { gear, cloth } = this.sets[id];
      gear.visible = cloth.mesh.visible = on;
      gear.castShadow = cloth.mesh.castShadow = shadow;
    }
  }

  /** Mage gelé : le tissu garde ses plis et suit le bloc de glace. */
  carry(by: THREE.Vector3): void {
    if (by.lengthSq() > 0) this.sets[this.element].cloth.move(by);
  }

  /** À appeler après la pose complète. `lift` : souffle ascendant de la lévitation. */
  update(lift: number, dt: number): void {
    if (dt <= 0) return;
    const { cloth } = this.sets[this.element];
    this.segments.forEach(([from, to], i) => {
      const { a, b } = this.goals[i];
      this.starts[i].a.copy(a);
      this.starts[i].b.copy(b);
      this.model.bone(from).getWorldPosition(a);
      this.model.bone(to).getWorldPosition(b);
      if (!this.moved) return;
      this.starts[i].a.copy(a);
      this.starts[i].b.copy(b);
    });
    this.moved = false;
    _forward.set(0, 0, 1).applyQuaternion(this.model.body).setY(0).normalize();
    cloth.follow();
    // Sous-pas réguliers : le corps avance par interpolation, même à faible cadence.
    const steps = Math.max(1, Math.round(dt / STEP));
    const h = dt / steps;
    for (let n = 1; n <= steps; n++) {
      const k = n / steps;
      this.clock += h;
      this.capsules.forEach(({ a, b }, i) => {
        a.lerpVectors(this.starts[i].a, this.goals[i].a, k);
        b.lerpVectors(this.starts[i].b, this.goals[i].b, k);
      });
      // La dernière capsule part du bassin.
      const hips = this.capsules[this.capsules.length - 1].a;
      cloth.step(this.capsules, hips, _forward, this.clock, lift, h, k);
    }
    cloth.write();
  }
}
