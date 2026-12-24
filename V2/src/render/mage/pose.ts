/**
 * Pose du haut du corps, des hanches et des appuis, rangée dans un tableau plat :
 * mélanger deux poses n'alloue rien.
 *
 * Directions en [extérieur, haut, avant] : une même direction donne un geste
 * symétrique à droite et à gauche.
 */
export type Dir = [out: number, up: number, front: number];

export interface Arm {
  /** Épaule → coude, puis coude → main, et direction de la paume. */
  upper: Dir;
  lower: Dir;
  palm: Dir;
}

export interface PoseShape {
  r: Arm;
  l: Arm;
  /** Rotation du buste (positif = épaule droite vers l'avant), en radians. */
  twist?: number;
  /** Buste penché vers l'avant, et vers sa gauche. */
  lean?: number;
  roll?: number;
  /** Tête levée. */
  look?: number;
  /** Déplacement du bassin [gauche, haut, avant], en mètres. */
  hips?: [number, number, number];
  /** Doigts, main droite puis gauche : 0 = ouverte, 1 = poing. */
  curl?: [number, number];
  /** Lévitation, en mètres. */
  rise?: number;
  /** Appuis [extérieur, avant] : pied droit, puis pied gauche. */
  feet?: [[number, number], [number, number]];
}

export type Pose = Float32Array;

/** Indices des valeurs qui suivent les six directions. */
export const TWIST = 18;
export const LEAN = 19;
export const ROLL = 20;
export const LOOK = 21;
export const HIPS = 22;
export const CURL = 25;
export const RISE = 27;
export const FEET = 28;
const SIZE = 32;
const DIRECTIONS = 18;

export function pose(s: PoseShape): Pose {
  const feet = s.feet ?? [
    [0.17, -0.2],
    [0.18, 0.16],
  ];
  return new Float32Array([
    ...s.r.upper,
    ...s.r.lower,
    ...s.r.palm,
    ...s.l.upper,
    ...s.l.lower,
    ...s.l.palm,
    s.twist ?? 0,
    s.lean ?? 0,
    s.roll ?? 0,
    s.look ?? 0,
    ...(s.hips ?? [0, 0, 0]),
    ...(s.curl ?? [0.25, 0.25]),
    s.rise ?? 0,
    ...feet[0],
    ...feet[1],
  ]);
}

export const arm = (upper: Dir, lower: Dir, palm: Dir): Arm => ({ upper, lower, palm });
export const both = (upper: Dir, lower: Dir, palm: Dir) => {
  const a = arm(upper, lower, palm);
  return { r: a, l: a };
};
export const emptyPose = (): Pose => new Float32Array(SIZE);

/** out = a → b ; les directions suivent l'arc : le geste balaie au lieu de couper droit. */
export function mixPose(out: Pose, a: Pose, b: Pose, k: number): Pose {
  for (let i = 0; i < DIRECTIONS; i += 3) {
    const la = Math.hypot(a[i], a[i + 1], a[i + 2]) || 1;
    const lb = Math.hypot(b[i], b[i + 1], b[i + 2]) || 1;
    const dot = (a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2]) / (la * lb);
    const angle = Math.acos(Math.min(1, Math.max(-1, dot)));
    const s = Math.sin(angle);
    const wa = (s < 1e-3 ? 1 - k : Math.sin((1 - k) * angle) / s) / la;
    const wb = (s < 1e-3 ? k : Math.sin(k * angle) / s) / lb;
    for (let c = i; c < i + 3; c++) out[c] = a[c] * wa + b[c] * wb;
  }
  for (let i = DIRECTIONS; i < SIZE; i++) out[i] = a[i] + (b[i] - a[i]) * k;
  return out;
}

/** Incline les deux bras autour des épaules pour suivre la visée (pitch > 0 = vers le haut). */
export function tiltPose(p: Pose, pitch: number): void {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  for (let i = 0; i < DIRECTIONS; i += 3) {
    const y = p[i + 1];
    const z = p[i + 2];
    p[i + 1] = y * c + z * s;
    p[i + 2] = z * c - y * s;
  }
  p[LEAN] -= pitch * 0.25;
}
