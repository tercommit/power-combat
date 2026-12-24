/**
 * Gestes du mage : garde et présentation de chaque élément, un geste par sort
 * (préparation → relâchement → retour) et poses des états.
 */
import type { ElementId } from '../../sim/elements';
import type { SpellId } from '../../sim/spells';
import { type Dir, type Pose, type PoseShape, arm, both, pose } from './pose';

/** `at` : -1 → 0 pendant la préparation, 0 = le sort part, 0 → 1 pendant le retour. */
interface Key {
  at: number;
  pose: Pose;
  /** Accélération jusqu'à cette clé (coup), ou freinage après lui. */
  ease?: 'in' | 'out';
}
export interface Gesture {
  keys: Key[];
  /** Le geste suit la visée vers le haut et le bas. */
  aimed?: boolean;
  /** Tour complet sur soi-même entre ces deux instants. */
  spin?: [number, number];
}

const key = (at: number, shape: PoseShape, ease?: Key['ease']): Key => ({
  at,
  pose: pose(shape),
  ease,
});

const FRONT: Dir = [0, 0, 1];
const UP: Dir = [0, 1, 0];
const DOWN: Dir = [0, -1, 0];

// ---- Bras souvent repris ----
/** Tendu vers la cible, paume ouverte. */
const PUSH = arm([0.12, 0.02, 1], [-0.05, 0.06, 1], FRONT);
/** Ramené au flanc, prêt à repartir. */
const AT_HIP = arm([0.5, -0.65, -0.6], [0.05, 0.05, 1], UP);
/** Rejeté en arrière pour équilibrer. */
const BACK = arm([0.75, -0.5, -0.5], [0.6, -0.6, -0.4], DOWN);
/** Vers le ciel. */
const SKY = arm([0.3, 1, 0.12], [0.05, 1, 0.05], [0, 0.4, 1]);

type Feet = PoseShape['feet'];
/** Fente : pied droit en avant (le bras droit frappe), ou pied gauche en avant. */
const LUNGE_R: Feet = [
  [0.14, 0.34],
  [0.2, -0.3],
];
const LUNGE_L: Feet = [
  [0.22, -0.32],
  [0.14, 0.3],
];
const WIDE: Feet = [
  [0.33, -0.06],
  [0.33, 0.06],
];
const NARROW: Feet = [
  [0.11, -0.08],
  [0.11, 0.09],
];

/** Garde de combat : elle dit déjà l'élément. */
export const GUARD: Record<ElementId, Pose> = {
  // Feu : agressif, une flamme dans la paume basse, griffe en avant.
  fire: pose({
    r: arm([0.6, -0.75, -0.25], [0.15, 0.12, 1], [-0.2, 1, 0.3]),
    l: arm([0.4, -0.6, 0.75], [0.05, 0.25, 1], [-0.1, 0, 1]),
    twist: -0.35,
    lean: 0.16,
    hips: [0, -0.11, 0.02],
    curl: [0.4, 0.4],
    feet: LUNGE_L,
  }),
  // Foudre : de profil comme un escrimeur, doigts pointés, l'autre bras armé en arrière.
  lightning: pose({
    r: arm([0.25, -0.35, 0.9], [-0.05, 0.25, 1], [-0.9, 0, 0.2]),
    l: arm([0.95, 0.15, -0.35], [0.05, 0.95, 0.1], [-0.2, 0.2, 1]),
    twist: 0.55,
    lean: 0.04,
    hips: [0, -0.09, -0.03],
    curl: [0.35, 0.3],
    feet: LUNGE_R,
  }),
  // Glace : droit et hautain, une main en sceau, l'autre qui retient le froid.
  ice: pose({
    r: arm([0.35, -0.75, 0.45], [-0.45, 0.85, 0.6], [-0.9, 0.1, 0.2]),
    l: arm([0.55, -0.85, 0.05], [0.35, -0.35, 0.75], DOWN),
    twist: -0.12,
    lean: -0.03,
    hips: [0, -0.02, 0],
    curl: [0.1, 0.1],
    feet: NARROW,
  }),
  // Terre : campé très bas, poings levés, coudes écartés.
  earth: pose({
    ...both([0.75, -0.6, 0.35], [-0.25, 0.65, 0.85], [-0.8, 0, 0.3]),
    lean: 0.14,
    hips: [0, -0.2, -0.02],
    curl: [1, 1],
    feet: WIDE,
  }),
  // Vent : bras ouverts en cercle, comme portés par l'air.
  wind: pose({
    r: arm([0.8, 0.1, 0.45], [0.1, 0.6, 0.8], [-0.3, -0.2, 0.9]),
    l: arm([0.75, -0.6, 0.3], [0.2, -0.25, 0.9], [-0.2, -0.9, 0.2]),
    twist: -0.2,
    lean: -0.02,
    hips: [0.02, -0.07, 0],
    curl: [0.08, 0.08],
    feet: [
      [0.13, -0.24],
      [0.12, 0.2],
    ],
  }),
};

/** Présentation : menu et début de manche. */
export const INTRO: Record<ElementId, Pose> = {
  fire: pose({
    r: arm([0.55, -0.6, 0.5], [0.1, 0.5, 0.9], UP),
    l: arm([0.75, -0.8, -0.2], [-0.55, -0.6, 0.35], [-0.9, 0, 0]),
    twist: 0.12,
    lean: -0.04,
    curl: [0.35, 1],
  }),
  lightning: pose({
    r: arm([0.75, 0.1, 0.5], [-0.25, 0.95, 0.25], [-0.3, 0, 1]),
    l: arm([0.55, -0.85, -0.15], [0.3, -0.7, 0.4], [-0.3, -0.7, 0.4]),
    twist: 0.2,
    lean: -0.05,
    hips: [0.05, -0.02, 0],
    curl: [0.45, 0.3],
  }),
  ice: pose({
    ...both([0.45, -0.75, 0.4], [-0.55, 0.12, 0.8], UP),
    lean: -0.05,
    curl: [0.12, 0.12],
    feet: NARROW,
  }),
  earth: pose({
    ...both([0.75, -0.65, 0.35], [-0.75, 0.15, 0.6], [-0.9, 0, -0.2]),
    lean: 0.02,
    hips: [0, -0.05, 0],
    curl: [1, 1],
    feet: WIDE,
  }),
  wind: pose({
    r: arm([0.7, -0.45, 0.5], [0.35, 0.6, 0.7], UP),
    l: arm([0.75, -0.55, -0.35], [0.4, -0.5, 0.2], [0, -1, 0.2]),
    twist: -0.15,
    curl: [0.08, 0.08],
    feet: NARROW,
  }),
};

export const VICTORY: Record<ElementId, Pose> = {
  fire: pose({
    ...both([0.85, 0.35, 0.1], [0.35, 1, 0.1], [-0.2, 0.3, 1]),
    lean: -0.18,
    look: 0.35,
    curl: [0.4, 0.4],
    feet: WIDE,
  }),
  lightning: pose({
    r: SKY,
    l: arm([0.75, -0.75, -0.15], [-0.6, -0.55, 0.3], [-0.9, 0, 0]),
    twist: 0.15,
    lean: -0.1,
    look: 0.35,
    curl: [0.5, 1],
  }),
  ice: pose({
    r: arm([0.5, -0.6, 0.55], [0.1, 0.6, 0.8], UP),
    l: arm([0.6, -0.8, -0.35], [-0.4, -0.7, -0.4], [0, 0, -1]),
    lean: -0.06,
    look: 0.08,
    curl: [0.1, 0.2],
    feet: NARROW,
  }),
  earth: pose({
    ...both([0.95, 0.15, 0.1], [-0.1, 1, 0.1], [-1, 0, 0]),
    lean: -0.1,
    look: 0.2,
    hips: [0, -0.08, 0],
    curl: [1, 1],
    feet: WIDE,
  }),
  wind: pose({
    ...both([0.95, 0.1, 0], [0.75, 0.6, 0.1], UP),
    lean: -0.12,
    look: 0.3,
    rise: 0.35,
    curl: [0.05, 0.05],
    feet: NARROW,
  }),
};

export const GESTURES: Record<SpellId, Gesture> = {
  // ---- Feu ----
  fireball: {
    aimed: true,
    keys: [
      key(-0.35, {
        r: arm([0.85, 0.1, -0.65], [0.25, 0.75, -0.15], [0, 0.3, 1]),
        l: PUSH,
        twist: -0.8,
        lean: -0.05,
        hips: [0, -0.1, -0.12],
        curl: [0.5, 0.1],
        feet: LUNGE_L,
      }),
      key(
        0,
        {
          r: PUSH,
          l: AT_HIP,
          twist: 0.65,
          lean: 0.26,
          hips: [0, -0.14, 0.16],
          curl: [0.05, 0.8],
          feet: LUNGE_R,
        },
        'in',
      ),
      key(
        0.4,
        {
          r: arm([0.05, 0.12, 1], [-0.1, 0.25, 1], FRONT),
          l: AT_HIP,
          twist: 0.7,
          lean: 0.24,
          hips: [0, -0.13, 0.15],
          curl: [0.1, 0.8],
          feet: LUNGE_R,
        },
        'out',
      ),
    ],
  },
  flameWave: {
    keys: [
      key(-0.4, {
        ...both([0.5, -0.6, -0.65], [0.35, -0.6, -0.6], [-0.2, -0.3, 1]),
        twist: -0.3,
        lean: 0.5,
        hips: [0, -0.3, -0.1],
        curl: [0.4, 0.4],
        feet: LUNGE_L,
      }),
      key(
        0,
        {
          ...both([0.3, -0.3, 0.95], [0.1, 0.1, 1], [0, 0.7, 0.7]),
          twist: 0.15,
          lean: 0.3,
          hips: [0, -0.24, 0.18],
          curl: [0.1, 0.1],
          feet: LUNGE_R,
        },
        'in',
      ),
      key(
        0.35,
        {
          ...both([0.75, 0.35, 0.7], [0.5, 0.75, 0.6], [0, 0.6, 0.8]),
          lean: -0.08,
          hips: [0, -0.1, 0.1],
          curl: [0.15, 0.15],
          feet: LUNGE_R,
        },
        'out',
      ),
    ],
  },
  lavaPillar: {
    keys: [
      key(-0.5, {
        ...both([0.35, -0.75, 0.6], [0.05, -0.75, 0.65], [0, 0.9, 0.4]),
        lean: 0.6,
        hips: [0, -0.38, 0],
        curl: [0.5, 0.5],
        feet: WIDE,
      }),
      key(-0.18, {
        ...both([0.45, -0.7, 0.45], [0.05, -0.1, 0.95], UP),
        lean: 0.5,
        hips: [0, -0.4, 0],
        curl: [0.7, 0.7],
        feet: WIDE,
      }),
      key(
        0,
        {
          ...both([0.45, 0.75, 0.5], [0.1, 1, 0.2], [0, 0.6, 0.8]),
          lean: -0.22,
          look: 0.15,
          hips: [0, -0.02, 0.05],
          curl: [0.55, 0.55],
          feet: WIDE,
        },
        'in',
      ),
      key(
        0.5,
        {
          ...both([0.5, 0.85, 0.35], [0.15, 1, 0.05], [0, 0.6, 0.8]),
          lean: -0.26,
          look: 0.2,
          curl: [0.6, 0.6],
          feet: WIDE,
        },
        'out',
      ),
    ],
  },
  phoenix: {
    keys: [
      key(-0.72, {
        ...both([0.3, -0.6, 0.75], [-0.95, 0.5, 0.35], [-0.5, 0, -0.8]),
        lean: 0.55,
        hips: [0, -0.34, 0],
        curl: [0.8, 0.8],
        feet: NARROW,
      }),
      key(-0.3, {
        ...both([0.95, 0.35, -0.45], [0.8, 0.55, -0.25], [0, -0.2, 1]),
        lean: -0.28,
        look: 0.3,
        rise: 0.85,
        curl: [0.05, 0.05],
      }),
      key(-0.13, {
        ...both([0.45, 1, -0.25], [0.1, 1, -0.3], [0, 0.2, 1]),
        lean: -0.4,
        look: 0.35,
        rise: 1,
        curl: [0.1, 0.1],
      }),
      key(
        0,
        {
          ...both([0.3, 0, 1], [0.05, -0.05, 1], FRONT),
          lean: 0.35,
          rise: 0.85,
          curl: [0.05, 0.05],
        },
        'in',
      ),
      key(
        0.55,
        {
          ...both([0.65, 0.1, 0.8], [0.45, 0.15, 0.9], FRONT),
          lean: 0.2,
          rise: 0.6,
          curl: [0.05, 0.05],
        },
        'out',
      ),
    ],
  },

  // ---- Foudre ----
  spark: {
    aimed: true,
    keys: [
      key(-0.4, {
        r: arm([0.45, -0.15, 0.7], [-0.9, 0.35, 0.05], [-0.2, 0, -1]),
        l: BACK,
        twist: -0.35,
        hips: [0, -0.08, -0.08],
        curl: [0.6, 0.3],
        feet: LUNGE_R,
      }),
      key(
        0,
        {
          r: arm([0.02, 0.06, 1], [0, 0.06, 1], [-0.95, 0, 0.1]),
          l: arm([0.95, 0.1, -0.6], [0.6, 0.65, -0.4], [0, 0, 1]),
          twist: 0.85,
          lean: 0.1,
          hips: [0, -0.12, 0.14],
          curl: [0.3, 0.2],
          feet: LUNGE_R,
        },
        'in',
      ),
      key(
        0.3,
        {
          r: arm([0.15, 0.3, 0.95], [0.05, 0.6, 0.8], [-0.95, 0, 0.1]),
          l: arm([0.95, 0.1, -0.6], [0.6, 0.65, -0.4], [0, 0, 1]),
          twist: 0.7,
          hips: [0, -0.1, 0.08],
          curl: [0.3, 0.2],
          feet: LUNGE_R,
        },
        'out',
      ),
    ],
  },
  chain: {
    aimed: true,
    keys: [
      key(-0.35, {
        r: arm([0.55, -0.35, -0.6], [0.1, 0.35, 0.85], FRONT),
        l: SKY,
        twist: -0.55,
        lean: -0.12,
        look: 0.15,
        hips: [0, -0.06, -0.1],
        curl: [0.4, 0.4],
        feet: LUNGE_L,
      }),
      key(
        0,
        {
          ...both([0.18, 0, 1], [-0.22, 0.04, 1], FRONT),
          lean: 0.24,
          hips: [0, -0.16, 0.16],
          curl: [0.3, 0.3],
          feet: LUNGE_L,
        },
        'in',
      ),
      key(
        0.55,
        {
          ...both([0.25, 0.05, 1], [-0.25, 0.12, 1], FRONT),
          lean: 0.12,
          hips: [0, -0.13, 0.1],
          curl: [0.4, 0.4],
          feet: LUNGE_L,
        },
        'out',
      ),
    ],
  },
  stormOrb: {
    keys: [
      key(-0.6, {
        r: arm([0.6, -0.3, -0.5], [-0.1, -0.1, 0.9], UP),
        l: arm([-0.1, -0.35, 0.85], [-0.9, 0.05, 0.1], DOWN),
        twist: -0.75,
        lean: 0.12,
        hips: [-0.05, -0.2, -0.06],
        curl: [0.35, 0.35],
        feet: LUNGE_L,
      }),
      key(-0.2, {
        r: arm([0.65, -0.3, -0.65], [0.05, 0.05, 0.9], UP),
        l: arm([-0.25, -0.3, 0.8], [-0.95, 0.1, -0.1], DOWN),
        twist: -0.95,
        lean: 0.14,
        hips: [-0.06, -0.24, -0.12],
        curl: [0.3, 0.3],
        feet: LUNGE_L,
      }),
      key(
        0,
        {
          ...both([0.3, 0, 1], [-0.05, 0.05, 1], FRONT),
          twist: 0.1,
          lean: 0.28,
          hips: [0, -0.18, 0.18],
          curl: [0.2, 0.2],
          feet: LUNGE_L,
        },
        'in',
      ),
      key(
        0.5,
        {
          ...both([0.6, 0.05, 0.85], [0.3, 0.2, 0.95], FRONT),
          lean: 0.12,
          hips: [0, -0.14, 0.12],
          curl: [0.15, 0.15],
          feet: LUNGE_L,
        },
        'out',
      ),
    ],
  },
  dragon: {
    keys: [
      key(-0.7, {
        r: SKY,
        l: arm([0.85, -0.45, 0.1], [0.6, -0.4, 0.4], UP),
        lean: -0.12,
        look: 0.4,
        hips: [0, -0.12, 0],
        curl: [0.35, 0.5],
        feet: WIDE,
      }),
      key(-0.25, {
        ...both([0.6, 0.95, -0.2], [0.3, 1, -0.15], UP),
        lean: -0.38,
        look: 0.45,
        rise: 0.9,
        curl: [0.4, 0.4],
      }),
      key(-0.12, {
        ...both([0.25, 1, -0.3], [-0.12, 1, -0.3], UP),
        lean: -0.45,
        look: 0.4,
        rise: 1.05,
        curl: [0.8, 0.8],
      }),
      key(
        0,
        {
          ...both([0.2, -0.25, 1], [-0.1, -0.45, 0.9], DOWN),
          lean: 0.55,
          rise: 0.2,
          hips: [0, -0.15, 0.05],
          curl: [0.3, 0.3],
          feet: WIDE,
        },
        'in',
      ),
      key(
        0.45,
        {
          ...both([0.45, -0.6, 0.75], [0.1, -0.65, 0.7], DOWN),
          lean: 0.6,
          hips: [0, -0.38, 0.02],
          curl: [0.15, 0.15],
          feet: WIDE,
        },
        'out',
      ),
    ],
  },

  // ---- Glace ----
  shards: {
    aimed: true,
    keys: [
      key(-0.4, {
        r: arm([-0.25, 0, 0.9], [-0.95, 0.5, -0.1], [0, 0, -1]),
        l: arm([0.5, -0.8, 0.1], [0.2, -0.5, 0.8], DOWN),
        twist: 0.45,
        lean: -0.05,
        hips: [0, -0.05, -0.05],
        curl: [0.15, 0.1],
      }),
      key(
        0,
        {
          r: arm([0.25, 0.05, 1], [0.1, 0.05, 1], [0.1, -0.85, 0.5]),
          l: arm([0.65, -0.55, -0.6], [0.3, -0.7, -0.5], DOWN),
          twist: 0.25,
          lean: 0.12,
          hips: [0, -0.08, 0.1],
          curl: [0, 0.1],
          feet: LUNGE_R,
        },
        'in',
      ),
      key(
        0.4,
        {
          r: arm([0.9, 0.1, 0.5], [0.95, 0.15, 0.4], [0.2, -0.95, 0.2]),
          l: arm([0.65, -0.55, -0.6], [0.3, -0.7, -0.5], DOWN),
          twist: -0.35,
          lean: 0.05,
          hips: [0, -0.07, 0.08],
          curl: [0, 0.1],
          feet: LUNGE_R,
        },
        'out',
      ),
    ],
  },
  iceWall: {
    keys: [
      key(-0.4, {
        ...both([0.3, -0.8, 0.5], [-0.15, -0.6, 0.8], UP),
        lean: 0.42,
        hips: [0, -0.26, 0],
        curl: [0.1, 0.1],
        feet: LUNGE_L,
      }),
      key(
        0,
        {
          ...both([0.4, 0.35, 0.85], [0.02, 0.9, 0.55], [0, 0.25, 1]),
          lean: -0.08,
          hips: [0, -0.06, 0.04],
          curl: [0, 0],
          feet: LUNGE_L,
        },
        'in',
      ),
      key(
        0.55,
        {
          ...both([0.45, 0.45, 0.8], [0.05, 0.95, 0.4], [0, 0.2, 1]),
          lean: -0.12,
          curl: [0, 0],
          feet: LUNGE_L,
        },
        'out',
      ),
    ],
  },
  frostArmor: {
    keys: [
      key(-0.45, {
        ...both([0.95, 0.15, -0.2], [0.8, 0.5, 0], [0, 0.4, 0.9]),
        lean: -0.2,
        look: 0.15,
        curl: [0, 0],
        feet: NARROW,
      }),
      key(
        0,
        {
          ...both([0.25, -0.45, 0.85], [-0.95, 0.6, 0.15], [-0.2, 0, -1]),
          lean: 0.2,
          hips: [0, -0.14, 0],
          curl: [0.15, 0.15],
          feet: NARROW,
        },
        'in',
      ),
      key(0.35, {
        ...both([0.25, -0.5, 0.8], [-0.95, 0.65, 0.1], [-0.2, 0, -1]),
        lean: 0.22,
        hips: [0, -0.15, 0],
        curl: [0.15, 0.15],
        feet: NARROW,
      }),
      key(0.7, {
        ...both([0.8, -0.55, 0], [0.65, -0.55, 0.3], [0, -0.7, 0.7]),
        lean: -0.08,
        curl: [0, 0],
        feet: NARROW,
      }),
    ],
  },
  blizzard: {
    spin: [-0.75, -0.2],
    keys: [
      key(-0.7, {
        ...both([0.3, -0.7, 0.55], [-0.9, 0.35, 0.4], [-0.2, 0, -1]),
        lean: 0.25,
        hips: [0, -0.2, 0],
        curl: [0.1, 0.1],
        feet: NARROW,
      }),
      key(-0.2, {
        ...both([0.4, 0.95, 0], [0.1, 1, 0], [-0.8, 0.2, 0.4]),
        lean: -0.25,
        look: 0.4,
        rise: 0.95,
        curl: [0, 0],
      }),
      key(
        0,
        {
          ...both([1, 0.1, 0.1], [0.95, -0.1, 0.2], DOWN),
          lean: -0.14,
          look: 0.15,
          rise: 0.8,
          curl: [0, 0],
        },
        'in',
      ),
      key(
        0.6,
        {
          ...both([0.95, -0.15, 0.2], [0.9, 0.1, 0.3], [0, -0.8, 0.5]),
          lean: -0.1,
          look: 0.1,
          rise: 0.65,
          curl: [0, 0],
        },
        'out',
      ),
    ],
  },

  // ---- Terre ----
  rock: {
    aimed: true,
    keys: [
      key(-0.35, {
        ...both([0.4, 0.85, -0.1], [-0.3, 0.85, -0.55], [-0.3, 0.6, 0.5]),
        lean: -0.32,
        hips: [0, -0.1, -0.12],
        curl: [0.4, 0.4],
        feet: LUNGE_L,
      }),
      key(
        0,
        {
          ...both([0.2, 0.1, 1], [-0.1, 0.02, 1], FRONT),
          lean: 0.42,
          hips: [0, -0.18, 0.16],
          curl: [0.15, 0.15],
          feet: LUNGE_R,
        },
        'in',
      ),
      key(
        0.4,
        {
          ...both([0.3, -0.35, 0.9], [0, -0.45, 0.9], [0, -0.5, 0.8]),
          lean: 0.5,
          hips: [0, -0.22, 0.16],
          curl: [0.3, 0.3],
          feet: LUNGE_R,
        },
        'out',
      ),
    ],
  },
  rampart: {
    keys: [
      key(-0.45, {
        ...both([0.55, 0.8, 0.1], [-0.1, 0.95, -0.1], [-1, 0, 0]),
        lean: -0.25,
        hips: [0, 0, -0.05],
        curl: [1, 1],
        feet: WIDE,
      }),
      key(
        0,
        {
          ...both([0.25, -0.7, 0.7], [0, -0.85, 0.5], [-0.7, 0, 0.3]),
          lean: 0.75,
          hips: [0, -0.42, 0.04],
          curl: [1, 1],
          feet: WIDE,
        },
        'in',
      ),
      key(0.25, {
        ...both([0.35, -0.65, 0.65], [0.05, -0.55, 0.8], [0, 0.6, 0.7]),
        lean: 0.6,
        hips: [0, -0.4, 0.04],
        curl: [0.7, 0.7],
        feet: WIDE,
      }),
      key(0.65, {
        ...both([0.6, -0.05, 0.8], [0.1, 0.75, 0.7], UP),
        lean: 0.05,
        hips: [0, -0.2, 0],
        curl: [0.4, 0.4],
        feet: WIDE,
      }),
    ],
  },
  stoneSkin: {
    keys: [
      key(-0.4, {
        ...both([0.95, -0.15, -0.35], [0.7, 0.3, 0.35], [-0.6, 0, 0.8]),
        lean: -0.15,
        hips: [0, -0.1, 0],
        curl: [1, 1],
        feet: WIDE,
      }),
      key(
        0,
        {
          ...both([0.7, -0.15, 0.7], [-0.95, 0.12, 0.25], [-0.3, 0, -0.9]),
          lean: 0.16,
          hips: [0, -0.24, 0],
          curl: [1, 1],
          feet: WIDE,
        },
        'in',
      ),
      key(
        0.55,
        {
          ...both([0.85, -0.6, 0.1], [0.15, 0.25, 0.9], [-0.6, 0.6, 0]),
          lean: 0.05,
          hips: [0, -0.24, 0],
          curl: [1, 1],
          feet: WIDE,
        },
        'out',
      ),
    ],
  },
  colossus: {
    keys: [
      key(-0.72, {
        ...both([0.35, -0.8, 0.5], [0.05, -0.95, 0.3], DOWN),
        lean: 0.85,
        hips: [0, -0.46, 0],
        curl: [0.2, 0.2],
        feet: WIDE,
      }),
      key(-0.3, {
        ...both([0.7, -0.55, 0.45], [0.15, 0.05, 0.95], UP),
        lean: 0.3,
        hips: [0, -0.32, 0],
        curl: [0.6, 0.6],
        feet: WIDE,
      }),
      key(
        0,
        {
          ...both([0.75, 0.75, 0.15], [0.05, 1, 0.1], [-0.6, 0.6, 0.4]),
          lean: -0.3,
          look: 0.4,
          rise: 0.5,
          curl: [1, 1],
        },
        'in',
      ),
      key(
        0.6,
        {
          ...both([0.8, 0.65, 0.15], [0, 1, 0.1], [-0.8, 0.5, 0.3]),
          lean: -0.25,
          look: 0.35,
          rise: 0.4,
          curl: [1, 1],
        },
        'out',
      ),
    ],
  },

  // ---- Vent ----
  airBlade: {
    aimed: true,
    keys: [
      key(-0.35, {
        r: arm([0.8, 0.65, -0.4], [0.2, 0.95, -0.3], [-0.6, 0.2, 0.7]),
        l: arm([0.1, -0.1, 0.95], [-0.5, 0.1, 0.85], [0, -1, 0]),
        twist: -0.8,
        lean: -0.08,
        hips: [0, -0.06, -0.08],
        curl: [0, 0.05],
      }),
      key(
        0,
        {
          r: arm([0.05, 0.05, 1], [-0.15, 0, 1], [-0.7, -0.6, 0.1]),
          l: arm([0.9, -0.2, -0.45], [0.8, 0.1, -0.5], DOWN),
          twist: 0.55,
          lean: 0.2,
          hips: [0, -0.12, 0.14],
          curl: [0, 0.05],
          feet: LUNGE_R,
        },
        'in',
      ),
      key(
        0.4,
        {
          r: arm([-0.5, -0.45, 0.75], [-0.85, -0.45, 0.3], [0, -0.6, -0.7]),
          l: arm([0.9, 0.15, -0.4], [0.8, 0.45, -0.4], DOWN),
          twist: 1,
          lean: 0.24,
          hips: [0, -0.14, 0.14],
          curl: [0, 0.05],
          feet: LUNGE_R,
        },
        'out',
      ),
    ],
  },
  gust: {
    aimed: true,
    keys: [
      key(-0.35, {
        ...both([0.7, -0.45, -0.65], [-0.05, 0.6, 0.75], [0, 0.1, 1]),
        lean: -0.24,
        hips: [0, -0.12, -0.16],
        curl: [0.05, 0.05],
        feet: LUNGE_L,
      }),
      key(
        0,
        {
          ...both([0.35, 0, 0.95], [0.12, 0.05, 1], FRONT),
          lean: 0.32,
          hips: [0, -0.2, 0.2],
          curl: [0, 0],
          feet: LUNGE_R,
        },
        'in',
      ),
      key(
        0.5,
        {
          ...both([0.75, 0.05, 0.7], [0.6, 0.15, 0.85], [0.2, 0, 1]),
          lean: 0.2,
          hips: [0, -0.16, 0.16],
          curl: [0, 0],
          feet: LUNGE_R,
        },
        'out',
      ),
    ],
  },
  tornado: {
    spin: [-0.85, -0.08],
    keys: [
      key(-0.6, {
        r: arm([0.95, 0.35, 0], [0.7, 0.6, 0.3], DOWN),
        l: arm([0.9, -0.45, 0], [0.8, -0.3, 0.3], UP),
        roll: 0.18,
        hips: [0, -0.12, 0],
        curl: [0, 0],
        feet: NARROW,
      }),
      key(-0.2, {
        r: arm([0.9, -0.45, 0], [0.8, -0.3, 0.3], UP),
        l: arm([0.95, 0.35, 0], [0.7, 0.6, 0.3], DOWN),
        roll: -0.18,
        hips: [0, -0.1, 0],
        curl: [0, 0],
        feet: NARROW,
      }),
      key(
        0,
        {
          r: arm([0.2, 0.55, 0.85], [0, 0.75, 0.7], [0, 0.2, 1]),
          l: arm([0.85, -0.3, -0.35], [0.7, -0.2, -0.3], DOWN),
          twist: 0.45,
          lean: 0.06,
          hips: [0, -0.1, 0.08],
          curl: [0, 0],
          feet: LUNGE_R,
        },
        'in',
      ),
      key(
        0.5,
        {
          r: arm([0.3, 0.85, 0.5], [0.05, 0.95, 0.3], [0, 0.2, 1]),
          l: arm([0.85, -0.3, -0.35], [0.7, 0.1, -0.3], DOWN),
          twist: 0.35,
          lean: -0.05,
          hips: [0, -0.07, 0.05],
          curl: [0, 0],
          feet: LUNGE_R,
        },
        'out',
      ),
    ],
  },
  hurricane: {
    spin: [-0.9, -0.12],
    keys: [
      key(-0.65, {
        r: arm([0.9, 0.5, 0], [0.7, 0.75, 0.1], DOWN),
        l: arm([0.9, -0.5, 0], [0.8, -0.4, 0.2], UP),
        roll: 0.22,
        rise: 0.35,
        curl: [0, 0],
      }),
      key(-0.25, {
        r: arm([0.85, -0.4, 0.2], [0.8, -0.2, 0.3], UP),
        l: arm([0.85, 0.7, 0], [0.5, 0.9, 0.1], DOWN),
        roll: -0.2,
        rise: 1,
        curl: [0, 0],
      }),
      key(
        0,
        {
          ...both([0.7, 0.85, 0.1], [0.4, 1, 0.1], [0, 0.6, 0.8]),
          lean: -0.35,
          look: 0.45,
          rise: 1.2,
          curl: [0, 0],
        },
        'in',
      ),
      key(
        0.6,
        {
          ...both([0.9, 0.5, 0.1], [0.75, 0.75, 0.2], [0, 0.4, 0.9]),
          lean: -0.22,
          look: 0.25,
          rise: 1,
          curl: [0, 0],
        },
        'out',
      ),
    ],
  },
};

// ---- États ----
/** Bras tendus derrière le bouclier. */
export const PARRY = pose({
  ...both([0.3, -0.1, 0.95], [-0.12, 0.35, 0.95], FRONT),
  lean: 0.08,
  hips: [0, -0.14, -0.02],
  curl: [0, 0],
  feet: LUNGE_L,
});
/** Parade réussie : les paumes repoussent. */
export const PARRIED = pose({
  ...both([0.3, 0.05, 1], [0.05, 0.12, 1], FRONT),
  lean: 0.24,
  hips: [0, -0.16, 0.16],
  curl: [0, 0],
  feet: LUNGE_L,
});
/** Parade ratée : à découvert, bras ballants. */
export const EXPOSED = pose({
  ...both([0.8, -0.65, 0.1], [0.5, -0.6, 0.55], [0, 0.3, 0.9]),
  lean: 0.34,
  look: -0.1,
  hips: [0, -0.1, 0.06],
  curl: [0.35, 0.35],
});
/** Bras traînant derrière le corps qui file. */
export const DODGE = pose({
  ...both([0.45, -0.5, -0.75], [0.25, -0.35, -0.9], [0, -0.5, 0.5]),
  lean: 0.12,
  hips: [0, -0.24, 0],
  curl: [0.2, 0.2],
  feet: LUNGE_R,
});
/** Une main sur le front, l'autre qui cherche l'équilibre. */
export const DAZED = pose({
  r: arm([0.55, 0.05, 0.75], [-0.75, 0.95, -0.15], [-0.4, 0, -0.9]),
  l: arm([0.95, -0.35, 0.15], [0.7, -0.2, 0.5], DOWN),
  lean: 0.34,
  look: -0.25,
  hips: [0, -0.12, 0],
  curl: [0.2, 0.2],
  feet: [
    [0.24, -0.12],
    [0.14, 0.2],
  ],
});
/** Parcouru de décharges : recroquevillé. */
export const SHOCKED = pose({
  ...both([0.6, -0.65, 0.3], [-0.1, 0.75, 0.6], [-0.6, 0, 0.4]),
  lean: 0.22,
  look: 0.2,
  hips: [0, -0.14, 0],
  curl: [0.7, 0.7],
});
/** En l'air sans contrôle : membres rejetés. */
export const FLUNG = pose({
  ...both([0.85, 0.45, 0.35], [0.5, 0.5, 0.65], [0, 0.2, 0.9]),
  lean: -0.25,
  look: -0.1,
  curl: [0.2, 0.2],
});
/** Vaincu mais debout (temps écoulé). */
export const BEATEN = pose({
  ...both([0.3, -0.95, 0.15], [0.05, -0.9, 0.3], [-0.9, 0, 0]),
  lean: 0.3,
  look: -0.3,
  hips: [0, -0.06, 0],
  curl: [0.35, 0.35],
  feet: NARROW,
});
/** Mannequin au repos. */
export const DUMMY_IDLE = pose({
  ...both([0.42, -0.9, 0.02], [0.25, -0.85, 0.3], [-0.9, 0, 0.1]),
  curl: [0.3, 0.3],
});
