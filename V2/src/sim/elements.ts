/** Les cinq armes élémentaires que le mage invoque. */
export type ElementId = 'fire' | 'ice' | 'lightning' | 'earth' | 'wind';

export interface ElementData {
  id: ElementId;
  name: string;
  weapon: string;
  hint: string;
  /** Couleur principale et couleur du cœur (plus claire), pour tout le rendu. */
  color: string;
  core: string;
  damage: number;
  /** Durées en secondes : préparation du geste, puis retour après l'effet. */
  windup: number;
  recovery: number;
  /** L'arme quitte la main et doit être invoquée à nouveau. */
  thrown?: boolean;
}

export const ELEMENTS: Record<ElementId, ElementData> = {
  fire: {
    id: 'fire',
    name: 'Feu',
    weapon: 'Épée de flammes',
    hint: 'Taille qui embrase',
    color: '#ff6a1f',
    core: '#ffe08a',
    damage: 25,
    windup: 0.16,
    recovery: 0.32,
  },
  ice: {
    id: 'ice',
    name: 'Glace',
    weapon: 'Lance de cristal',
    hint: 'Se lance et gèle la zone',
    color: '#5cc8ff',
    core: '#e6fbff',
    damage: 30,
    windup: 0.26,
    recovery: 0.3,
    thrown: true,
  },
  lightning: {
    id: 'lightning',
    name: 'Foudre',
    weapon: 'Éclair',
    hint: 'Saute de cible en cible',
    color: '#a27bff',
    core: '#fff6c9',
    damage: 28,
    windup: 0.12,
    recovery: 0.38,
  },
  earth: {
    id: 'earth',
    name: 'Terre',
    weapon: 'Marteau de roche',
    hint: 'Fissure le sol et projette en l’air',
    color: '#d99a3d',
    core: '#ffe0a0',
    damage: 40,
    windup: 0.45,
    recovery: 0.55,
  },
  wind: {
    id: 'wind',
    name: 'Vent',
    weapon: 'Orbe de tempête',
    hint: 'Tornade qui aspire',
    color: '#5ff0c0',
    core: '#eafff6',
    damage: 5,
    windup: 0.3,
    recovery: 0.6,
  },
};

export const ELEMENT_ORDER: ElementId[] = ['fire', 'ice', 'lightning', 'earth', 'wind'];

export type ComboId = 'shatter' | 'steam' | 'firestorm';

export const COMBOS: Record<ComboId, { name: string; hint: string }> = {
  shatter: { name: 'Brisure', hint: 'Marteau sur une cible gelée' },
  steam: { name: 'Vapeur', hint: 'Feu sur une cible gelée' },
  firestorm: { name: 'Tornade de feu', hint: 'Feu dans une tornade' },
};
