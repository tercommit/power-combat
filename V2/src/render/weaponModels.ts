/**
 * Armes élémentaires (version provisoire). Convention : prise en main à l'origine,
 * pointe vers +z, haut vers +y.
 */
import * as THREE from 'three';
import { ELEMENTS, type ElementId } from '../sim/elements';

export interface WeaponState {
  /** 0 → 1 : l'arme se forme pendant l'invocation. */
  summon: number;
  /** Progression du sort en cours (0 → 1), ou null au repos. */
  cast: number | null;
  /** false quand l'arme vient d'être lancée : il ne reste rien en main. */
  visible: boolean;
  time: number;
  dt: number;
}

export interface Weapon {
  root: THREE.Group;
  update(state: WeaponState): void;
  dispose(): void;
}

export function createWeapon(id: ElementId): Weapon {
  const root = new THREE.Group();
  const geometry = new THREE.BoxGeometry(0.08, 0.08, id === 'wind' ? 0.2 : 1).translate(0, 0, 0.4);
  const material = new THREE.MeshBasicMaterial({ color: ELEMENTS[id].color });
  root.add(new THREE.Mesh(geometry, material));
  return {
    root,
    update: ({ summon, visible }) => {
      root.visible = visible;
      root.scale.setScalar(Math.max(0.01, summon));
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
