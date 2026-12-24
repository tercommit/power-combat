/**
 * Gestes du mage : poses clés des deux bras et du corps, par élément. Les
 * directions sont dans le repère du personnage : x < 0 = sa droite, y = haut,
 * z = devant.
 */
import * as THREE from 'three';
import { SPELLS } from '../../sim/spells';
import type { Mage } from '../../sim/world';

export type Dir = [number, number, number];

export interface ArmPose {
  /** Bras droit (épaule → coude), avant-bras (coude → main), axe de l'objet. */
  upper: Dir;
  lower: Dir;
  /** Axe de l'arme ; pour l'orbe de vent, direction de la paume. */
  item: Dir;
  /** Rotation du buste en radians (positif = épaule droite vers l'avant). */
  twist: number;
  /** Bras gauche, et direction de sa paume. */
  leftUpper: Dir;
  leftLower: Dir;
  leftPalm: Dir;
  /** 0 = le bras gauche suit l'animation de base, 1 = il suit la pose. */
  leftWeight: number;
  /** 1 = la main gauche tient le manche de l'arme. */
  leftGrip: number;
  /** Buste penché vers l'avant, en radians. */
  lean: number;
  /** Déplacement du bassin en mètres ; les pieds restent plantés. */
  hips: Dir;
}

const REST: ArmPose = {
  upper: [-0.45, -0.85, 0.15],
  lower: [-0.3, 0.05, 0.95],
  item: [0, 0.9, 0.4],
  twist: 0,
  leftUpper: [0.35, -0.93, 0.05],
  leftLower: [0.2, -0.85, 0.45],
  leftPalm: [-1, 0, 0],
  leftWeight: 0,
  leftGrip: 0,
  lean: 0,
  hips: [0, 0, 0],
};
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpDir = (a: Dir, b: Dir, k: number): Dir => [
  lerp(a[0], b[0], k),
  lerp(a[1], b[1], k),
  lerp(a[2], b[2], k),
];
/** Arc le plus court entre deux directions : le geste balaie au lieu de couper tout droit. */
const slerpDir = (a: Dir, b: Dir, k: number): Dir => {
  const la = Math.hypot(...a) || 1;
  const lb = Math.hypot(...b) || 1;
  const dot = THREE.MathUtils.clamp((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb), -1, 1);
  const angle = Math.acos(dot);
  const s = Math.sin(angle);
  const wa = (s < 1e-3 ? 1 - k : Math.sin((1 - k) * angle) / s) / la;
  const wb = (s < 1e-3 ? k : Math.sin(k * angle) / s) / lb;
  return [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb];
};
export const mix = (a: ArmPose, b: ArmPose, k: number): ArmPose => ({
  upper: slerpDir(a.upper, b.upper, k),
  lower: slerpDir(a.lower, b.lower, k),
  item: slerpDir(a.item, b.item, k),
  twist: lerp(a.twist, b.twist, k),
  leftUpper: slerpDir(a.leftUpper, b.leftUpper, k),
  leftLower: slerpDir(a.leftLower, b.leftLower, k),
  leftPalm: slerpDir(a.leftPalm, b.leftPalm, k),
  leftWeight: lerp(a.leftWeight, b.leftWeight, k),
  leftGrip: lerp(a.leftGrip, b.leftGrip, k),
  lean: lerp(a.lean, b.lean, k),
  hips: lerpDir(a.hips, b.hips, k),
});

/** Version provisoire : bras droit tendu pendant les sorts, null au repos. */
export function armPoseFor(m: Mage): ArmPose | null {
  if (!m.cast) return null;
  const k = Math.min(1, m.cast.time / SPELLS[m.cast.spell].windup);
  return mix(REST, { ...REST, upper: [-0.15, 0, 1], lower: [0.05, 0.05, 1], twist: 0.3 }, k);
}
