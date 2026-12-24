/** Petits vecteurs sans dépendance : la simulation n'utilise pas Three.js. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const vec = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3, k = 1): Vec3 =>
  vec(a.x + b.x * k, a.y + b.y * k, a.z + b.z * k);
export const sub = (a: Vec3, b: Vec3): Vec3 => vec(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, k: number): Vec3 => vec(a.x * k, a.y * k, a.z * k);
export const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export const normalize = (a: Vec3): Vec3 => scale(a, 1 / (length(a) || 1));
export const clamp = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

/** Avant d'un personnage tourné de `yaw` (0 = +z), incliné de `pitch` vers le haut. */
export const forward = (yaw: number, pitch = 0): Vec3 =>
  vec(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
/** Droite du personnage (sa main droite). */
export const right = (yaw: number): Vec3 => vec(-Math.cos(yaw), 0, Math.sin(yaw));
