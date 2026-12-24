import { type Vec3, vec } from './vec';

export const TARGET_HP = 100;
export const RESPAWN_TIME = 2.5;
export const HEAD_MULTIPLIER = 2;

const BODY_RADIUS = 0.32;
const BODY_TOP = 1.45;
const HEAD_Y = 1.65;
const HEAD_RADIUS = 0.19;
export const DISC_RADIUS = 0.6;

export interface Target {
  id: number;
  kind: 'dummy' | 'disc';
  home: Vec3;
  pos: Vec3;
  yaw: number;
  /** Va-et-vient latéral : amplitude (m), vitesse (rad/s) et phase courante. */
  sway: number;
  swaySpeed: number;
  phase: number;
  hp: number;
  /** Temps depuis le dernier coup direct (99 = jamais), et depuis la mise au sol. */
  sinceHit: number;
  hitHead: boolean;
  downTime: number;
  /** États élémentaires : temps restant en secondes (0 = inactif). */
  burn: number;
  freeze: number;
  shock: number;
  /** Vitesse verticale quand la cible est projetée ; pos.y > 0 = en l'air. */
  velocityY: number;
}

function target(kind: Target['kind'], x: number, y: number, z: number, sway = 0, swaySpeed = 0) {
  return (id: number): Target => ({
    id,
    kind,
    home: vec(x, y, z),
    pos: vec(x, y, z),
    yaw: Math.atan2(-x, -z),
    sway,
    swaySpeed,
    phase: 0,
    hp: kind === 'disc' ? 1 : TARGET_HP,
    sinceHit: 99,
    hitHead: false,
    downTime: 0,
    burn: 0,
    freeze: 0,
    shock: 0,
    velocityY: 0,
  });
}

export const createTargets = (): Target[] =>
  [
    target('dummy', 0, 0, 5),
    target('dummy', -2.6, 0, 7),
    target('dummy', 2.6, 0, 7),
    target('dummy', 0, 0, 11, 4, 0.8),
    target('disc', -6, 2.2, 13),
    target('disc', 6, 2.8, 13),
    target('disc', 0, 3.6, 17, 5, 1.1),
  ].map((make, i) => make(i));

export const isUp = (t: Target): boolean => t.hp > 0;

/** Point visé au centre de la cible (pour les effets et les zones). */
export const centerOf = (t: Target): Vec3 =>
  vec(t.pos.x, t.pos.y + (t.kind === 'dummy' ? 1.1 : 0), t.pos.z);

/** Zone touchée par une sphère en `p`, ou null. */
export function hitZone(t: Target, p: Vec3, radius: number): 'head' | 'body' | null {
  if (!isUp(t)) return null;
  const dx = p.x - t.pos.x;
  const dy = p.y - t.pos.y;
  const dz = p.z - t.pos.z;
  if (t.kind === 'disc') return Math.hypot(dx, dy, dz) < DISC_RADIUS + radius ? 'body' : null;
  if (Math.hypot(dx, dy - HEAD_Y, dz) < HEAD_RADIUS + radius) return 'head';
  if (dy > -radius && dy < BODY_TOP + radius && Math.hypot(dx, dz) < BODY_RADIUS + radius)
    return 'body';
  return null;
}
