import type { ElementId, Role } from '../sim/elements';

export const ICONS: Record<ElementId, string> = {
  fire: '🔥',
  lightning: '⚡',
  ice: '❄️',
  earth: '🪨',
  wind: '🌪️',
};

export const ROLES: Record<Role, string> = {
  offensive: 'Offensif',
  defensive: 'Défensif',
  both: 'Attaque et défense',
};
