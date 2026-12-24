/** Les cinq classes de mage. On en choisit une avant le combat. */
export type ElementId = 'fire' | 'lightning' | 'ice' | 'earth' | 'wind';
export type Role = 'offensive' | 'defensive' | 'both';

export interface ElementData {
  id: ElementId;
  name: string;
  role: Role;
  style: string;
  /** Couleur principale et couleur du cœur (plus claire), pour tout le rendu. */
  color: string;
  core: string;
  hp: number;
  speed: number;
  /** Durée pendant laquelle la parade fonctionne, en secondes. */
  parryWindow: number;
  /** Désorientation infligée par une parade réussie. */
  parryStun: number;
  /** Multiplicateur de dégâts d'un sort renvoyé. */
  reflectPower: number;
  dodgeCost: number;
  dodgeSpeed: number;
}

const OFFENSIVE = { parryWindow: 0.24, parryStun: 1.6, reflectPower: 1.6 };
const DEFENSIVE = { parryWindow: 0.36, parryStun: 2.5, reflectPower: 1.2 };
const DODGE = { dodgeCost: 15, dodgeSpeed: 11 };

export const ELEMENTS: Record<ElementId, ElementData> = {
  fire: {
    id: 'fire',
    name: 'Feu',
    role: 'offensive',
    style: 'Brûlure et gros dégâts, mais fragile',
    color: '#ff6a1f',
    core: '#ffe08a',
    hp: 240,
    speed: 4,
    ...OFFENSIVE,
    ...DODGE,
  },
  lightning: {
    id: 'lightning',
    name: 'Foudre',
    role: 'offensive',
    style: 'Le plus rapide, difficile à esquiver',
    color: '#a27bff',
    core: '#fff6c9',
    hp: 240,
    speed: 4.5,
    ...OFFENSIVE,
    ...DODGE,
  },
  ice: {
    id: 'ice',
    name: 'Glace',
    role: 'defensive',
    style: 'Ralentit, bloque, puis gèle',
    color: '#5cc8ff',
    core: '#e6fbff',
    hp: 290,
    speed: 3.8,
    ...DEFENSIVE,
    ...DODGE,
  },
  earth: {
    id: 'earth',
    name: 'Terre',
    role: 'defensive',
    style: 'Très résistant, frappe fort en contre',
    color: '#d99a3d',
    core: '#ffe0a0',
    hp: 300,
    speed: 3.5,
    ...DEFENSIVE,
    ...DODGE,
  },
  wind: {
    id: 'wind',
    name: 'Vent',
    role: 'both',
    style: 'Mobile, dévie et repousse',
    color: '#5ff0c0',
    core: '#eafff6',
    hp: 245,
    speed: 4.6,
    parryWindow: 0.29,
    parryStun: 2,
    reflectPower: 1.35,
    dodgeCost: 9,
    dodgeSpeed: 14.5,
  },
};

export const ELEMENT_ORDER: ElementId[] = ['fire', 'lightning', 'ice', 'earth', 'wind'];

/** Rencontres entre les sorts des deux mages. */
export type ReactionId = 'steam' | 'firestorm' | 'shatter' | 'absorb' | 'deflect';

export const REACTIONS: Record<ReactionId, string> = {
  steam: 'Vapeur',
  firestorm: 'Tornade de feu',
  shatter: 'Éclats',
  absorb: 'Absorption',
  deflect: 'Renvoi',
};
