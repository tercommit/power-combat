/**
 * Poses du bras droit pour tenir et utiliser chaque objet. Les directions sont
 * dans le repère du personnage : x < 0 = sa droite, y = haut, z = devant.
 */
import * as THREE from 'three';
import { ELEMENTS, type ElementId } from '../sim/elements';
import type { Player } from '../sim/world';

type Dir = [number, number, number];

export interface ArmPose {
  /** Bras (épaule → coude), avant-bras (coude → main), axe de l'objet. */
  upper: Dir;
  lower: Dir;
  item: Dir;
  /** Rotation du buste en radians (positif = épaule droite vers l'avant). */
  twist: number;
}

const pose = (upper: Dir, lower: Dir, item: Dir, twist = 0): ArmPose => ({
  upper,
  lower,
  item,
  twist,
});

interface ItemPoses {
  hold: ArmPose;
  windup: ArmPose;
  hit: ArmPose;
  end: ArmPose;
  /** Le geste suit la visée vers le haut et le bas. */
  followPitch: boolean;
}

const THROW = {
  windup: pose([-0.85, 0.35, -0.4], [-0.1, 0.8, -0.25], [0, 0.05, 1], -0.6),
  hit: pose([-0.2, 0.25, 1], [0.05, 0, 1], [0, 0, 1], 0.45),
  end: pose([0.1, -0.35, 0.9], [0.3, -0.5, 0.8], [0, -0.4, 1], 0.55),
  followPitch: true,
};
const AIM = pose([-0.12, -0.12, 1], [0.08, 0.06, 1], [0, 0, 1], 0.25);

const POSES: Record<ElementId, ItemPoses> = {
  fire: {
    hold: pose([-0.35, -0.9, 0.2], [-0.1, 0.05, 1], [0.25, 0.85, 0.5]),
    windup: pose([-0.95, 0.25, -0.2], [-0.5, 0.7, -0.4], [-0.6, 0.6, -0.6], -0.7),
    hit: pose([-0.25, -0.1, 0.95], [0.1, -0.05, 1], [0.15, 0, 1], 0.3),
    end: pose([0.55, -0.3, 0.75], [0.9, -0.2, 0.3], [0.85, -0.25, -0.35], 0.7),
    followPitch: false,
  },
  earth: {
    hold: pose([-0.4, -0.85, 0.1], [-0.15, 0.3, 0.95], [-0.25, 0.95, 0.1]),
    windup: pose([-0.35, 0.95, 0.1], [0.1, 0.75, -0.6], [0.05, 0.3, -1], -0.35),
    hit: pose([-0.1, -0.35, 0.95], [0.1, -0.55, 0.8], [0.05, -0.45, 0.9], 0.4),
    end: pose([-0.1, -0.45, 0.9], [0.1, -0.6, 0.8], [0.05, -0.5, 0.85], 0.4),
    followPitch: false,
  },
  ice: { hold: pose([-0.5, -0.8, 0], [-0.15, 0.5, 0.85], [0, 0.35, 0.95]), ...THROW },
  wind: { hold: pose([-0.35, -0.85, 0.3], [-0.1, 0.35, 0.95], [0, 0, 1]), ...THROW },
  lightning: {
    hold: AIM,
    windup: AIM,
    hit: pose([-0.12, 0.02, 1], [0.08, 0.3, 1], [0, 0.35, 1], 0.2),
    end: AIM,
    followPitch: true,
  },
};

/** Main levée devant soi pendant que l'objet se matérialise. */
const SUMMON = pose([-0.45, 0.1, 0.9], [-0.05, 0.75, 0.65], [0, 0.6, 0.8], 0.15);

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpDir = (a: Dir, b: Dir, k: number): Dir => [
  lerp(a[0], b[0], k),
  lerp(a[1], b[1], k),
  lerp(a[2], b[2], k),
];
export const mix = (a: ArmPose, b: ArmPose, k: number): ArmPose => ({
  upper: lerpDir(a.upper, b.upper, k),
  lower: lerpDir(a.lower, b.lower, k),
  item: lerpDir(a.item, b.item, k),
  twist: lerp(a.twist, b.twist, k),
});
const smooth = (k: number) => THREE.MathUtils.smoothstep(k, 0, 1);

/** Incline une pose vers le haut (pitch > 0) autour des épaules. */
function tilt(p: ArmPose, pitch: number): ArmPose {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  const turn = ([x, y, z]: Dir): Dir => [x, y * c + z * s, z * c - y * s];
  return { ...p, upper: turn(p.upper), lower: turn(p.lower), item: turn(p.item) };
}

export function armPoseFor(p: Player): ArmPose | null {
  if (!p.element) return null;
  const poses = POSES[p.element];
  const { windup, recovery } = ELEMENTS[p.element];
  const place = (a: ArmPose) => (poses.followPitch ? tilt(a, p.pitch) : a);
  const hold = p.element === 'lightning' ? place(poses.hold) : poses.hold;
  if (p.useTime === null) {
    // Main levée au début de l'apparition, puis retour en position.
    return p.summon < 1 ? mix(SUMMON, hold, smooth((p.summon - 0.6) / 0.4)) : hold;
  }
  if (p.useTime < windup) {
    // Armé sur les trois quarts de la préparation, puis le geste part.
    const k = p.useTime / windup;
    if (k < 0.75) return mix(hold, place(poses.windup), smooth(k / 0.75));
    return mix(place(poses.windup), place(poses.hit), (k - 0.75) / 0.25);
  }
  const k = (p.useTime - windup) / recovery;
  if (k < 0.35) return mix(place(poses.hit), place(poses.end), smooth(k / 0.35));
  return mix(place(poses.end), hold, smooth((k - 0.35) / 0.65));
}
