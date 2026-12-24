/** Coups, parades, états et réactions. */
import { ELEMENTS, type ReactionId } from './elements';
import { SPELLS, type SpellId } from './spells';
import { type Vec3, normalize, scale, sub, vec } from './vec';
import {
  DODGE_SAFE,
  MAX_ENERGY,
  MAX_ULTIMATE,
  type Mage,
  type SimEvent,
  type Wall,
  type World,
  centerOf,
  isUp,
} from './world';

const MAGE_RADIUS = 0.35;
const MAGE_HEIGHT = 1.8;
const STEADY_TIME = 2.2;

export const flatDistance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);

export function touches(m: Mage, p: Vec3, radius: number): boolean {
  const dy = p.y - m.pos.y;
  return dy > -radius && dy < MAGE_HEIGHT + radius && flatDistance(m.pos, p) < MAGE_RADIUS + radius;
}

export const isParrying = (m: Mage): boolean =>
  m.parry !== null && m.parry < ELEMENTS[m.element].parryWindow;
export const isUntouchable = (m: Mage): boolean =>
  m.evasive > 0 || (m.dodge !== null && m.dodge.time < DODGE_SAFE);

export function react(reaction: ReactionId, pos: Vec3, events: SimEvent[]): void {
  events.push({ type: 'reaction', reaction, pos: { ...pos } });
}

export function gainUltimate(m: Mage, amount: number, events: SimEvent[]): void {
  if (m.kind === 'dummy') return;
  const before = m.ultimate;
  m.ultimate = Math.min(MAX_ULTIMATE, m.ultimate + amount);
  if (before < MAX_ULTIMATE && m.ultimate === MAX_ULTIMATE)
    events.push({ type: 'ultimateReady', mage: m.id });
}

function interrupt(m: Mage): void {
  m.cast = null;
  m.parry = null;
  m.dodge = null;
}

/** Applique un contrôle, sauf si la cible est inébranlable ou vient d'en subir un. */
export function control(
  m: Mage,
  kind: 'freeze' | 'shock' | 'disoriented',
  time: number,
  events: SimEvent[],
): boolean {
  if (!isUp(m) || m.stoneSkin > 0 || m.steady > 0 || isUntouchable(m)) return false;
  m[kind] = time;
  m.steady = time + STEADY_TIME;
  interrupt(m);
  if (kind === 'freeze') {
    m.burn = 0;
    events.push({ type: 'frozen', mage: m.id });
  } else if (kind === 'disoriented') events.push({ type: 'disoriented', mage: m.id });
  return true;
}

export function shove(m: Mage, from: Vec3, speed: number, up = 0): void {
  if (m.stoneSkin > 0 || m.kind === 'dummy') speed *= 0.2;
  m.push = scale(normalize(vec(m.pos.x - from.x, 0, m.pos.z - from.z)), speed);
  if (up > 0 && m.stoneSkin === 0) {
    m.velocityY = up;
    m.launched = true;
    interrupt(m);
  }
}

export function damage(
  w: World,
  by: Mage,
  victim: Mage,
  spell: SpellId,
  amount: number,
  events: SimEvent[],
  { pos = centerOf(victim), dot = false } = {},
): void {
  if (!isUp(victim) || w.phase.name !== 'fight') return;
  if (victim.stoneSkin > 0) amount *= 0.5;
  if (victim.guarded > 0) amount *= 0.45;
  amount = Math.max(1, Math.round(amount));
  let absorbed = false;
  if (victim.frostArmor > 0) {
    absorbed = true;
    victim.frostHp -= amount;
    if (victim.frostHp <= 0) victim.frostArmor = 0;
    if (!dot && by !== victim && flatDistance(by.pos, victim.pos) < 4)
      control(by, 'freeze', 1.2, events);
  } else victim.hp = Math.max(0, victim.hp - amount);
  if (!dot) victim.sinceHit = 0;
  const ko = !isUp(victim);
  if (ko) {
    interrupt(victim);
    victim.downTime = victim.burn = victim.slow = victim.freeze = 0;
    victim.shock = victim.disoriented = 0;
  }
  if (by !== victim && SPELLS[spell].slot !== 3) gainUltimate(by, amount * 0.3, events);
  gainUltimate(victim, amount * 0.17, events);
  events.push({
    type: 'hit',
    mage: victim.id,
    by: by.id,
    spell,
    pos: { ...pos },
    damage: amount,
    dot,
    absorbed,
    ko,
  });
}

/** Parade réussie contre `by`. `reflected` : le projectile repart (géré par l'appelant). */
export function succeedParry(
  m: Mage,
  by: Mage,
  reflected: boolean,
  events: SimEvent[],
  pos: Vec3 = centerOf(m),
): void {
  m.parry = null;
  m.energy = Math.min(MAX_ENERGY, m.energy + 18);
  gainUltimate(m, 14, events);
  events.push({ type: 'parry', mage: m.id, by: by.id, reflected, pos: { ...pos } });
}

export type StrikeResult = 'hit' | 'evaded' | 'parried';

/** Attaque directe qui peut être esquivée ou parée. */
export function strike(
  w: World,
  by: Mage,
  victim: Mage,
  spell: SpellId,
  amount: number,
  events: SimEvent[],
): StrikeResult {
  if (isUntouchable(victim)) {
    events.push({ type: 'evade', mage: victim.id });
    return 'evaded';
  }
  if (isParrying(victim)) {
    if (SPELLS[spell].slot === 3) {
      // Une ultime ne se renvoie pas : la parade en absorbe la plus grande partie.
      succeedParry(victim, by, false, events);
      damage(w, by, victim, spell, amount * 0.35, events);
    } else {
      succeedParry(victim, by, false, events);
      control(by, 'disoriented', ELEMENTS[victim.element].parryStun, events);
    }
    return 'parried';
  }
  damage(w, by, victim, spell, amount, events);
  return 'hit';
}

/** Le feu fait fondre un mur de glace en nuage de vapeur. */
export function meltWall(w: World, wall: Wall, events: SimEvent[]): void {
  removeWall(w, wall, 'broken', events);
  w.clouds.push({ id: w.nextId++, pos: { ...wall.pos }, age: 0 });
  react('steam', wall.pos, events);
}

export function removeWall(
  w: World,
  wall: Wall,
  state: 'down' | 'broken',
  events: SimEvent[],
): void {
  w.walls = w.walls.filter((o) => o !== wall);
  const { id, spell, pos, yaw } = wall;
  events.push({ type: 'wall', wall: id, spell, pos: { ...pos }, yaw, state });
}

export const directionTo = (from: Vec3, to: Vec3): Vec3 => normalize(sub(to, from));
