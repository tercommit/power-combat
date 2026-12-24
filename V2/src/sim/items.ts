/**
 * Les objets que le personnage peut faire apparaître. Pour en ajouter un :
 * une entrée ici, un modèle dans render/itemModels.ts et une pose dans
 * render/armPoses.ts.
 */
export type ItemId = 'sword' | 'hammer' | 'spear' | 'bomb' | 'blaster';

interface BaseItem {
  id: ItemId;
  name: string;
  hint: string;
  color: string;
  damage: number;
  /** Durées en secondes : préparation, puis retour après l'effet. */
  windup: number;
  recovery: number;
}

export interface MeleeItem extends BaseItem {
  kind: 'melee';
  reach: number;
  /** Demi-angle touché devant le personnage, en radians. */
  arc: number;
  /** Frappe le sol (secousse et onde de choc). */
  slam?: boolean;
}

export interface RangedItem extends BaseItem {
  kind: 'ranged';
  speed: number;
  radius: number;
  /** L'objet quitte la main et doit réapparaître. */
  thrown?: boolean;
  /** Reste planté là où il touche. */
  sticks?: boolean;
  /** Lancer en cloche, puis explosion dans ce rayon après `fuse` secondes. */
  explosion?: { radius: number; fuse: number };
}

export type Item = MeleeItem | RangedItem;

export const ITEMS: Record<ItemId, Item> = {
  sword: {
    id: 'sword',
    kind: 'melee',
    name: 'Épée',
    hint: 'Large coup de taille',
    color: '#6fd3ff',
    damage: 35,
    windup: 0.14,
    recovery: 0.28,
    reach: 2.3,
    arc: 1.1,
  },
  hammer: {
    id: 'hammer',
    kind: 'melee',
    name: 'Marteau',
    hint: 'Lent, écrase tout devant',
    color: '#ffb54a',
    damage: 80,
    windup: 0.42,
    recovery: 0.5,
    reach: 2.9,
    arc: 0.8,
    slam: true,
  },
  spear: {
    id: 'spear',
    kind: 'ranged',
    name: 'Lance',
    hint: 'Se lance et se plante',
    color: '#8dff9a',
    damage: 60,
    windup: 0.24,
    recovery: 0.3,
    speed: 30,
    radius: 0.05,
    thrown: true,
    sticks: true,
  },
  bomb: {
    id: 'bomb',
    kind: 'ranged',
    name: 'Bombe',
    hint: 'Lancer en cloche, explose',
    color: '#ff6b5e',
    damage: 90,
    windup: 0.24,
    recovery: 0.35,
    speed: 14,
    radius: 0.16,
    thrown: true,
    explosion: { radius: 3.2, fuse: 1.6 },
  },
  blaster: {
    id: 'blaster',
    kind: 'ranged',
    name: 'Blaster',
    hint: 'Tir rapide, rester appuyé',
    color: '#d58bff',
    damage: 12,
    windup: 0.02,
    recovery: 0.13,
    speed: 48,
    radius: 0.06,
  },
};

export const ITEM_ORDER: ItemId[] = ['sword', 'hammer', 'spear', 'bomb', 'blaster'];
