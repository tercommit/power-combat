/**
 * Armes élémentaires. Convention : prise en main à l'origine, pointe vers +z,
 * haut vers +y. Pour l'orbe de vent, +z est la direction de la paume.
 */
import type { ElementId } from '../sim/elements';
import type { Weapon } from './weapons/common';
import { createEarthHammer } from './weapons/earth';
import { createFireSword } from './weapons/fire';
import { createIceLance } from './weapons/ice';
import { createLightningBolt } from './weapons/lightning';
import { createWindOrb } from './weapons/wind';

export type { Weapon, WeaponState } from './weapons/common';

const FACTORIES: Record<ElementId, () => Weapon> = {
  fire: createFireSword,
  ice: createIceLance,
  lightning: createLightningBolt,
  earth: createEarthHammer,
  wind: createWindOrb,
};

export const createWeapon = (id: ElementId): Weapon => FACTORIES[id]();
