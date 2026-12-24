/**
 * Gestes du mage : poses clés des deux bras et du corps, par élément. Les
 * directions sont dans le repère du personnage : x < 0 = sa droite, y = haut,
 * z = devant.
 */
import * as THREE from 'three';
import { ELEMENTS, type ElementId } from '../sim/elements';
import type { Player } from '../sim/world';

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
const pose = (p: Partial<ArmPose>, from = REST): ArmPose => ({ ...from, ...p });

/** `at` : -1 → 0 pendant la préparation, 0 = impact, 0 → 1 pendant le retour. */
interface Key {
  at: number;
  pose: ArmPose;
  /** Accélération jusqu'à cette clé (coup), ou freinage après l'impact. */
  ease?: 'in' | 'out';
}

interface Gesture {
  hold: ArmPose;
  /** Clés de l'invocation, de 0 à 1 ; la pose de garde suit. */
  summon: Key[];
  cast: Key[];
  /** Le geste suit la visée vers le haut et le bas. */
  followPitch: boolean;
}

/** Mains face à face : la gauche remonte le long de l'arme et la fait apparaître. */
const DRAW = pose({
  upper: [-0.5, -0.45, 0.75],
  lower: [-0.2, 0.25, 0.95],
  item: [-0.05, 1, 0.2],
  leftUpper: [0.5, -0.65, 0.6],
  leftLower: [-0.45, 0.1, 0.9],
  leftPalm: [-0.8, 0.3, 0.2],
  leftWeight: 1,
});
const DRAWN = pose(
  {
    leftUpper: [0.45, 0.35, 0.8],
    leftLower: [-0.15, 0.9, 0.4],
    leftPalm: [-0.8, -0.3, 0.3],
    lean: -0.1,
  },
  DRAW,
);

/** Bras gauche tendu devant, paume vers la cible. */
const AIM_LEFT = {
  leftUpper: [0.15, 0, 1] as Dir,
  leftLower: [-0.05, 0.12, 1] as Dir,
  leftPalm: [0, 0, 1] as Dir,
  leftWeight: 1,
};
/** Bras gauche rejeté en arrière pour équilibrer. */
const BACK_LEFT = {
  leftUpper: [0.75, -0.5, -0.45] as Dir,
  leftLower: [0.6, -0.65, -0.3] as Dir,
  leftPalm: [0, -1, 0] as Dir,
  leftWeight: 1,
};

const GESTURES: Record<ElementId, Gesture> = {
  // Épée : armée loin en arrière, puis grande taille de droite à gauche.
  fire: {
    hold: pose({
      upper: [-0.5, -0.8, 0.1],
      lower: [-0.45, 0.1, 0.85],
      item: [-0.25, 0.85, 0.45],
    }),
    summon: [
      { at: 0, pose: DRAW },
      { at: 0.75, pose: DRAWN },
    ],
    cast: [
      {
        at: -0.6,
        pose: pose({
          upper: [-0.95, 0.15, -0.35],
          lower: [-0.65, 0.55, -0.4],
          item: [-0.75, 0.35, -0.6],
          twist: -0.75,
          ...AIM_LEFT,
          leftLower: [-0.5, 0.1, 0.8],
          hips: [0, -0.06, -0.05],
        }),
      },
      {
        at: 0,
        ease: 'in',
        pose: pose({
          upper: [-0.45, -0.02, 0.9],
          lower: [-0.1, -0.02, 1],
          item: [-0.4, 0.12, 1],
          twist: 0.25,
          ...BACK_LEFT,
          lean: 0.18,
          hips: [0, -0.12, 0.12],
        }),
      },
      {
        at: 0.25,
        ease: 'out',
        pose: pose({
          upper: [0.35, -0.12, 0.9],
          lower: [0.85, -0.05, 0.5],
          item: [0.95, -0.1, -0.1],
          twist: 0.8,
          ...BACK_LEFT,
          lean: 0.22,
          hips: [0.02, -0.13, 0.13],
        }),
      },
      {
        at: 0.5,
        pose: pose({
          upper: [0.2, -0.45, 0.85],
          lower: [0.55, 0.2, 0.8],
          item: [0.7, 0.6, 0.2],
          twist: 0.5,
          ...BACK_LEFT,
          leftWeight: 0.7,
          lean: 0.1,
          hips: [0, -0.06, 0.06],
        }),
      },
    ],
    followPitch: false,
  },

  // Lance : lancer de javelot, bras gauche pointé vers la cible.
  ice: {
    hold: pose({
      upper: [-0.55, -0.8, 0],
      lower: [-0.4, 0.05, 0.9],
      item: [-0.08, 0.95, 0.3],
    }),
    summon: [
      { at: 0, pose: DRAW },
      { at: 0.75, pose: DRAWN },
    ],
    cast: [
      {
        at: -0.4,
        pose: pose({
          upper: [-0.85, 0.25, -0.5],
          lower: [-0.15, 0.9, -0.35],
          item: [0.08, 0.1, 1],
          twist: -0.75,
          ...AIM_LEFT,
          leftUpper: [0.1, 0.12, 1],
          lean: -0.2,
          hips: [0, -0.06, -0.14],
        }),
      },
      {
        at: 0,
        ease: 'in',
        pose: pose({
          upper: [-0.2, 0.45, 0.9],
          lower: [0, 0.3, 1],
          item: [0, 0, 1],
          twist: 0.5,
          ...BACK_LEFT,
          lean: 0.22,
          hips: [0, -0.1, 0.16],
        }),
      },
      {
        at: 0.3,
        ease: 'out',
        pose: pose({
          upper: [0.1, -0.3, 0.95],
          lower: [0.35, -0.5, 0.8],
          item: [0.1, -0.2, 1],
          twist: 0.65,
          ...BACK_LEFT,
          lean: 0.35,
          hips: [0, -0.12, 0.18],
        }),
      },
      { at: 0.8, pose: pose({ item: [0, 0.5, 0.85], leftWeight: 0.4 }) },
    ],
    followPitch: true,
  },

  // Éclair : capté bras levé vers le ciel, projeté main tendue.
  lightning: {
    hold: pose({
      upper: [-0.55, -0.75, 0.15],
      lower: [-0.4, 0.2, 0.85],
      item: [0.1, 0.75, 0.65],
    }),
    summon: [
      {
        at: 0,
        pose: pose({
          upper: [-0.4, 0.85, 0.3],
          lower: [0, 1, 0.1],
          item: [0.45, 0.85, 0.2],
          leftUpper: [0.75, -0.5, 0.35],
          leftLower: [0.6, -0.1, 0.7],
          leftPalm: [0, 0.9, 0.3],
          leftWeight: 1,
          lean: -0.15,
        }),
      },
      {
        at: 0.7,
        pose: pose({
          upper: [-0.3, 0.92, 0.2],
          lower: [0.05, 1, 0],
          item: [0.35, 0.92, 0.1],
          leftUpper: [0.8, -0.35, 0.3],
          leftLower: [0.65, 0.35, 0.6],
          leftPalm: [0, 0.9, 0.3],
          leftWeight: 1,
          lean: -0.2,
        }),
      },
    ],
    cast: [
      {
        at: -0.5,
        pose: pose({
          upper: [-0.85, 0.2, -0.35],
          lower: [-0.1, 0.8, 0.35],
          item: [0.05, 0.35, 0.95],
          twist: -0.5,
          ...AIM_LEFT,
          lean: -0.08,
          hips: [0, -0.03, -0.06],
        }),
      },
      {
        at: 0,
        ease: 'in',
        pose: pose({
          upper: [-0.12, 0.05, 1],
          lower: [0.05, 0.08, 1],
          item: [0.02, 0.24, 1],
          twist: 0.5,
          ...BACK_LEFT,
          lean: 0.12,
          hips: [0, -0.1, 0.12],
        }),
      },
      // Recul du bras, puis la main reste tendue un instant.
      {
        at: 0.18,
        ease: 'out',
        pose: pose({
          upper: [-0.25, 0.15, 0.9],
          lower: [0, 0.45, 0.9],
          item: [0.02, 0.45, 0.9],
          twist: 0.3,
          ...BACK_LEFT,
          hips: [0, -0.06, 0.04],
        }),
      },
      {
        at: 0.45,
        pose: pose({
          upper: [-0.2, 0, 1],
          lower: [0, 0.15, 1],
          item: [0.02, 0.35, 0.95],
          twist: 0.35,
          ...BACK_LEFT,
          leftWeight: 0.7,
          hips: [0, -0.05, 0.05],
        }),
      },
    ],
    followPitch: true,
  },

  // Marteau : levé à deux mains, puis abattu au sol en fléchissant.
  earth: {
    hold: pose({
      upper: [-0.55, -0.82, 0.05],
      lower: [-0.4, -0.05, 0.9],
      item: [-0.3, 0.92, 0.12],
    }),
    summon: [
      {
        at: 0,
        pose: pose({
          upper: [-0.4, -0.65, 0.65],
          lower: [0.05, -0.35, 0.9],
          item: [-0.1, 0.8, 0.65],
          leftUpper: [0.55, -0.6, 0.55],
          leftLower: [0.05, -0.3, 0.95],
          leftPalm: [0, 1, 0],
          leftWeight: 1,
          lean: 0.2,
        }),
      },
      {
        at: 0.75,
        pose: pose({
          upper: [-0.5, -0.35, 0.8],
          lower: [-0.2, 0.35, 0.9],
          item: [-0.15, 1, 0.2],
          leftUpper: [0.6, 0.2, 0.7],
          leftLower: [0.05, 0.8, 0.6],
          leftPalm: [-0.4, 0.9, 0],
          leftWeight: 1,
          lean: -0.12,
        }),
      },
    ],
    cast: [
      {
        at: -0.72,
        pose: pose({
          upper: [-0.25, -0.35, 0.9],
          lower: [0.2, 0.5, 0.8],
          item: [-0.1, 0.95, 0.15],
          leftGrip: 1,
          twist: -0.1,
        }),
      },
      {
        at: -0.36,
        pose: pose({
          upper: [-0.3, 0.85, 0.6],
          lower: [0.3, 0.95, 0.1],
          item: [0.02, 0.6, -0.75],
          leftGrip: 1,
          lean: -0.3,
          hips: [0, 0.02, -0.08],
        }),
      },
      {
        at: 0,
        ease: 'in',
        pose: pose({
          upper: [0.05, -0.5, 0.85],
          lower: [0.3, -0.7, 0.75],
          item: [0.03, -0.27, 0.95],
          leftGrip: 1,
          twist: 0.12,
          lean: 0.72,
          hips: [0, -0.34, 0.08],
        }),
      },
      {
        at: 0.35,
        ease: 'out',
        pose: pose({
          upper: [0.05, -0.52, 0.85],
          lower: [0.3, -0.72, 0.72],
          item: [0.03, -0.25, 0.95],
          leftGrip: 1,
          twist: 0.12,
          lean: 0.76,
          hips: [0, -0.36, 0.08],
        }),
      },
      {
        at: 0.7,
        pose: pose({
          upper: [-0.25, -0.65, 0.7],
          lower: [0.1, 0.1, 0.95],
          item: [-0.1, 0.65, 0.75],
          leftGrip: 0.6,
          lean: 0.25,
          hips: [0, -0.1, 0.03],
        }),
      },
    ],
    followPitch: false,
  },

  // Orbe : les deux mains tracent un cercle, puis poussent la tempête.
  wind: {
    hold: pose({
      upper: [-0.55, -0.75, 0.2],
      lower: [-0.45, 0.1, 0.85],
      item: [0, 1, 0.05],
    }),
    summon: [
      {
        at: 0,
        pose: pose({
          upper: [-0.8, -0.4, 0.4],
          lower: [-0.35, 0.1, 0.9],
          item: [0.3, 0.95, 0],
          leftUpper: [0.8, -0.1, 0.45],
          leftLower: [0.1, 0.5, 0.85],
          leftPalm: [-0.7, -0.5, 0],
          leftWeight: 1,
        }),
      },
      {
        at: 0.75,
        pose: pose({
          upper: [-0.4, -0.55, 0.75],
          lower: [0, 0.1, 1],
          item: [0, 1, 0.05],
          leftUpper: [0.35, 0.35, 0.85],
          leftLower: [-0.6, 0.35, 0.7],
          leftPalm: [0, -1, 0],
          leftWeight: 1,
          lean: -0.05,
        }),
      },
    ],
    cast: [
      {
        at: -0.7,
        pose: pose({
          upper: [-0.95, 0.2, 0.2],
          lower: [-0.6, 0.7, 0.3],
          item: [0.2, 0.8, 0.5],
          twist: -0.45,
          leftUpper: [0.35, -0.6, 0.65],
          leftLower: [-0.6, -0.15, 0.75],
          leftPalm: [-0.2, 0.6, 0.7],
          leftWeight: 1,
          hips: [-0.05, -0.05, -0.04],
        }),
      },
      {
        at: -0.35,
        pose: pose({
          upper: [-0.6, -0.55, -0.45],
          lower: [-0.1, 0.35, 0.9],
          item: [0.1, 0.35, 0.9],
          twist: -0.35,
          leftUpper: [0.75, -0.45, -0.1],
          leftLower: [-0.2, 0.5, 0.8],
          leftPalm: [-0.2, 0.2, 0.9],
          leftWeight: 1,
          lean: -0.08,
          hips: [0, -0.1, -0.12],
        }),
      },
      {
        at: 0,
        ease: 'in',
        pose: pose({
          upper: [-0.15, -0.05, 1],
          lower: [0.12, 0.05, 1],
          item: [0, 0.05, 1],
          twist: 0.15,
          leftUpper: [0.2, -0.08, 1],
          leftLower: [-0.12, 0, 1],
          leftPalm: [0, 0, 1],
          leftWeight: 1,
          lean: 0.2,
          hips: [0, -0.12, 0.16],
        }),
      },
      {
        at: 0.35,
        ease: 'out',
        pose: pose({
          upper: [-0.4, 0.05, 0.9],
          lower: [-0.15, 0.1, 1],
          item: [-0.1, 0.1, 1],
          twist: 0.1,
          leftUpper: [0.45, 0, 0.9],
          leftLower: [0.15, 0.08, 1],
          leftPalm: [0.1, 0, 1],
          leftWeight: 1,
          lean: 0.2,
          hips: [0, -0.12, 0.16],
        }),
      },
    ],
    followPitch: false,
  },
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

const EASE = {
  smooth: (k: number) => k * k * (3 - 2 * k),
  in: (k: number) => k ** 1.4,
  out: (k: number) => 1 - (1 - k) * (1 - k),
};

/** Incline une pose vers le haut (pitch > 0) autour des épaules. */
function tilt(p: ArmPose, pitch: number): ArmPose {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  const turn = ([x, y, z]: Dir): Dir => [x, y * c + z * s, z * c - y * s];
  return {
    ...p,
    upper: turn(p.upper),
    lower: turn(p.lower),
    item: turn(p.item),
    leftUpper: turn(p.leftUpper),
    leftLower: turn(p.leftLower),
    leftPalm: turn(p.leftPalm),
    lean: p.lean - pitch * 0.25,
  };
}

/** Pose à l'instant `t` d'une suite de clés encadrée par `start` et `end`. */
function sample(keys: Key[], t: number, start: Key, end: Key, pitch: number): ArmPose {
  let before = start;
  for (const key of [...keys, end]) {
    if (t <= key.at) {
      const k = THREE.MathUtils.clamp((t - before.at) / (key.at - before.at || 1), 0, 1);
      const place = (at: Key) => (at === start || at === end ? at.pose : tilt(at.pose, pitch));
      return mix(place(before), place(key), EASE[key.ease ?? 'smooth'](k));
    }
    before = key;
  }
  return end.pose;
}

export function armPoseFor(p: Player): ArmPose | null {
  if (!p.element) return null;
  const { hold, summon, cast, followPitch } = GESTURES[p.element];
  const { windup, recovery } = ELEMENTS[p.element];
  if (p.useTime === null) {
    if (p.summon >= 1) return hold;
    return sample(summon, p.summon, summon[0], { at: 1, pose: hold }, 0);
  }
  const t = p.useTime < windup ? p.useTime / windup - 1 : (p.useTime - windup) / recovery;
  const ends: [Key, Key] = [
    { at: -1, pose: hold },
    { at: 1, pose: hold },
  ];
  return sample(cast, t, ...ends, followPitch ? p.pitch : 0);
}
