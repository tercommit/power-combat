import type { ElementId } from './elements';

/** 0 = simple, 1 = moyenne, 2 = élaborée, 3 = ultime. */
export type Slot = 0 | 1 | 2 | 3;

export type ProjectileSpell = 'fireball' | 'spark' | 'shards' | 'rock' | 'airBlade';
export type ZoneSpell =
  | 'flameWave'
  | 'lavaPillar'
  | 'phoenix'
  | 'chain'
  | 'stormOrb'
  | 'dragon'
  | 'blizzard'
  | 'colossus'
  | 'gust'
  | 'tornado'
  | 'hurricane';
export type WallSpell = 'iceWall' | 'rampart';
export type BuffSpell = 'frostArmor' | 'stoneSkin';
export type SpellId = ProjectileSpell | ZoneSpell | WallSpell | BuffSpell;

export interface SpellData {
  id: SpellId;
  element: ElementId;
  slot: Slot;
  name: string;
  hint: string;
  /** Énergie (les ultimes vident leur propre jauge). */
  cost: number;
  damage: number;
  /** Durées en secondes : préparation du geste, puis retour après l'effet. */
  windup: number;
  recovery: number;
}

const COSTS = [10, 25, 45, 0];
const TIMES: [number, number][] = [
  [0.2, 0.25],
  [0.36, 0.38],
  [0.55, 0.45],
  [0.95, 0.6],
];

function spell(
  element: ElementId,
  slot: Slot,
  id: SpellId,
  name: string,
  damage: number,
  hint: string,
): SpellData {
  const [windup, recovery] = TIMES[slot];
  return { id, element, slot, name, hint, damage, cost: COSTS[slot], windup, recovery };
}

const LIST: SpellData[] = [
  spell('fire', 0, 'fireball', 'Boule de feu', 21, 'Explose et brûle'),
  spell('fire', 1, 'flameWave', 'Vague de flammes', 34, 'Balaie le sol, saute par-dessus'),
  spell('fire', 2, 'lavaPillar', 'Pilier de lave', 58, 'Jaillit sous l’adversaire'),
  spell('fire', 3, 'phoenix', 'Phénix', 85, 'Traverse l’arène et embrase tout'),
  spell('lightning', 0, 'spark', 'Décharge', 16, 'Très rapide'),
  spell('lightning', 1, 'chain', 'Éclair en chaîne', 13, 'Frappe trois fois, sans délai'),
  spell('lightning', 2, 'stormOrb', 'Orbe foudroyante', 12, 'Foudroie autour d’elle'),
  spell('lightning', 3, 'dragon', 'Dragon de foudre', 95, 'S’abat depuis le ciel'),
  spell('ice', 0, 'shards', 'Éclats de glace', 9, 'Trois éclats qui ralentissent'),
  spell('ice', 1, 'iceWall', 'Mur de glace', 0, 'Bloque les sorts'),
  spell('ice', 2, 'frostArmor', 'Armure de givre', 0, 'Absorbe, gèle les attaquants proches'),
  spell('ice', 3, 'blizzard', 'Blizzard', 45, 'Te protège, puis gèle l’adversaire'),
  spell('earth', 0, 'rock', 'Jet de rocher', 21, 'Lourd, repousse'),
  spell('earth', 1, 'rampart', 'Rempart', 22, 'Jaillit et bloque les sorts'),
  spell('earth', 2, 'stoneSkin', 'Peau de pierre', 0, 'Dégâts réduits, inébranlable'),
  spell('earth', 3, 'colossus', 'Colosse', 34, 'Te protège et frappe trois fois'),
  spell('wind', 0, 'airBlade', 'Lame d’air', 14, 'Large et rapide'),
  spell('wind', 1, 'gust', 'Bourrasque', 16, 'Repousse et renvoie les projectiles'),
  spell('wind', 2, 'tornado', 'Tornade', 7, 'Aspire et bloque les tirs'),
  spell('wind', 3, 'hurricane', 'Ouragan', 8, 'Soulève l’adversaire, te rend insaisissable'),
];

export const SPELLS = Object.fromEntries(LIST.map((s) => [s.id, s])) as Record<SpellId, SpellData>;

export const SPELLBOOK = Object.fromEntries(
  LIST.map((s) => [s.element, LIST.filter((o) => o.element === s.element)]),
) as Record<ElementId, SpellData[]>;

/** Vitesse (m/s) et rayon (m) des projectiles. */
export const PROJECTILES: Record<ProjectileSpell, { speed: number; radius: number }> = {
  fireball: { speed: 20, radius: 0.28 },
  spark: { speed: 38, radius: 0.12 },
  shards: { speed: 25, radius: 0.12 },
  rock: { speed: 18, radius: 0.32 },
  airBlade: { speed: 27, radius: 0.4 },
};

/**
 * Zones : durée de vie, délai avant l'effet (annoncé au sol) et rayon ou
 * demi-largeur, en secondes et en mètres. Le rendu s'appuie sur ces valeurs.
 */
export const ZONES: Record<ZoneSpell, { life: number; delay: number; radius: number }> = {
  flameWave: { life: 1.1, delay: 0, radius: 1.8 },
  lavaPillar: { life: 1.7, delay: 0.75, radius: 1.7 },
  phoenix: { life: 2.4, delay: 0, radius: 2.4 },
  chain: { life: 0.5, delay: 0, radius: 18 },
  stormOrb: { life: 4.5, delay: 0, radius: 4.5 },
  dragon: { life: 2.4, delay: 1.3, radius: 3 },
  blizzard: { life: 4, delay: 4, radius: 8 },
  colossus: { life: 5, delay: 0, radius: 2 },
  gust: { life: 0.45, delay: 0, radius: 8 },
  tornado: { life: 4, delay: 0, radius: 3 },
  hurricane: { life: 4, delay: 0.7, radius: 6 },
};

export const WALLS: Record<WallSpell, { hp: number; life: number }> = {
  iceWall: { hp: 60, life: 7 },
  rampart: { hp: 80, life: 6 },
};
/** Demi-largeur, demi-épaisseur et hauteur d'un mur. */
export const WALL_SIZE = { halfWidth: 1.7, halfDepth: 0.25, height: 2.3 };

export const BUFF_TIME: Record<BuffSpell, number> = { frostArmor: 6, stoneSkin: 6 };
export const FROST_ARMOR_HP = 60;
/** Instants des frappes du colosse ; chacune est annoncée COLOSSUS_WARNING avant. */
export const COLOSSUS_SLAMS = [1.3, 2.8, 4.3];
export const COLOSSUS_WARNING = 0.65;
