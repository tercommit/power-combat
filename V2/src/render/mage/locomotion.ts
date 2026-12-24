/**
 * Jambes : foulée calculée à partir de la vitesse réelle (le pied posé recule
 * exactement comme le sol), appuis des gestes, saut et lévitation.
 */
import * as THREE from 'three';
import type { Foot } from './characterModel';
import { FEET, HIPS, type Pose, RISE } from './pose';

/** Hauteur de la cheville quand le pied est à plat. */
const ANKLE = 0.1;
const HIP_WIDTH = 0.1;
/** Longueur d'appui visée pendant la course, en mètres. */
const STRIDE = 0.82;
const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;
const _goal = new THREE.Vector3();

interface Leg extends Foot {
  /** +1 à gauche, -1 à droite. */
  sign: 1 | -1;
  /** Appui au sol suivi par petits pas. */
  stance: THREE.Vector3;
}
const leg = (sign: 1 | -1): Leg => ({
  sign,
  pos: new THREE.Vector3(sign * 0.15, ANKLE, 0),
  pitch: 0,
  stance: new THREE.Vector3(sign * 0.15, ANKLE, 0),
});

export interface Motion {
  /** Vitesse dans le repère du corps : vers sa gauche et vers l'avant, en m/s. */
  left: number;
  front: number;
  /** Vitesse de rotation, en rad/s : le mage piétine en se tournant. */
  turn: number;
  air: boolean;
  velocityY: number;
}

export class Locomotion {
  readonly feet = { r: leg(-1), l: leg(1) };
  readonly hips = new THREE.Vector3();
  /** Pivotement des jambes vers le déplacement, compensé par le buste. */
  legYaw = 0;
  /** Phase de la foulée (0 à 1) et part de course (0 = à l'arrêt). */
  phase = 0;
  gait = 0;
  private airborne = 0;
  private crouch = 0;
  private fallSpeed = 0;
  private wasAir = false;

  reset(): void {
    this.legYaw = this.gait = this.airborne = this.crouch = this.phase = 0;
    this.wasAir = false;
  }

  update(p: Pose, motion: Motion, time: number, dt: number): void {
    const speed = Math.hypot(motion.left, motion.front);
    const moving = speed > 0.25 && !motion.air;
    const pivoting = Math.abs(motion.turn) > 1.2 && !motion.air;
    this.gait = damp(this.gait, moving ? 1 : pivoting ? 0.8 : 0, 13, dt);

    // Les jambes s'orientent vers le déplacement ; en reculant, elles gardent la face.
    const back = motion.front < -0.1 * speed - 0.05 ? -1 : 1;
    const wanted = moving
      ? clamp(Math.atan2(motion.left * back, motion.front * back), -1.05, 1.05)
      : 0;
    this.legYaw = damp(this.legYaw, wanted, 11, dt);

    // Appui (fraction du cycle au sol) et durée du cycle selon la vitesse.
    const duty = lerp(0.6, 0.4, clamp((speed - 0.8) / 2.6, 0, 1));
    const cycle = clamp(STRIDE / Math.max(0.1, speed * duty), 0.46, 0.95);
    this.phase = (this.phase + dt / cycle) % 1;
    const travel = speed * duty * cycle;
    const lift = 0.09 + 0.045 * Math.min(4, speed);

    // Réception d'un saut : les jambes absorbent.
    if (this.wasAir && !motion.air) this.crouch = clamp(-this.fallSpeed * 0.05, 0.08, 0.3);
    this.wasAir = motion.air;
    if (motion.air) this.fallSpeed = motion.velocityY;
    this.crouch = damp(this.crouch, 0, 7, dt);
    const hover = smoothstep(p[RISE], 0.02, 0.3);
    this.airborne = damp(this.airborne, motion.air ? 1 : 0, motion.air ? 18 : 25, dt);

    const [dx, dz] = speed > 0.01 ? [motion.left / speed, motion.front / speed] : [0, 0];
    const [c, s] = [Math.cos(this.legYaw), Math.sin(this.legYaw)];
    for (const side of ['r', 'l'] as const) {
      const foot = this.feet[side];
      const { sign, stance, pos } = foot;
      const at = FEET + (side === 'l' ? 2 : 0);
      // Appui du geste : le pied se lève un peu pour rejoindre sa place.
      _goal.set(p[at] * sign, 0, p[at + 1]);
      stance.y = 0;
      const gap = stance.distanceTo(_goal);
      stance.lerp(_goal, 1 - Math.exp(-15 * dt));
      stance.y = ANKLE + Math.min(0.13, gap * 0.4);
      pos.copy(stance);
      foot.pitch = Math.min(0.4, gap);

      // Foulée.
      const k = (this.phase + (side === 'l' ? 0.5 : 0)) % 1;
      let along: number;
      let up: number;
      let pitch: number;
      if (k < duty) {
        const t = k / duty;
        along = travel * (0.5 - t);
        pitch = lerp(-0.22, 0, Math.min(1, t * 4)) + 0.65 * smoothstep(t, 0.65, 1);
        up = 0.05 * smoothstep(t, 0.65, 1);
      } else {
        const t = (k - duty) / (1 - duty);
        along = travel * (smoothstep(t, 0, 1) - 0.5);
        up = lerp(0.05, 0, t) + lift * Math.sin(Math.PI * t) * (1.25 - 0.5 * t);
        pitch = lerp(0.65, -0.22, smoothstep(t, 0.15, 0.9));
      }
      const flat = Math.min(1, speed);
      _goal.set(
        sign * HIP_WIDTH * c + dx * along,
        ANKLE + up * (0.4 + 0.6 * flat),
        -sign * HIP_WIDTH * s + dz * along,
      );
      pos.lerp(_goal, this.gait);
      foot.pitch = lerp(foot.pitch, pitch * back * flat, this.gait);

      // Saut : genoux ramassés ; la jambe gauche monte davantage.
      if (this.airborne > 0.001) {
        const tuck = clamp(0.5 + motion.velocityY * 0.08, 0.15, 0.75);
        _goal.set(sign * 0.12, ANKLE + tuck * (sign > 0 ? 0.62 : 0.32), sign > 0 ? 0.16 : -0.2);
        pos.lerp(_goal, this.airborne);
        foot.pitch = lerp(foot.pitch, sign > 0 ? 0.35 : 0.8, this.airborne);
      }
      // Lévitation : jambes relâchées, pointes vers le sol.
      if (hover > 0.001) {
        const sway = Math.sin(time * 2.4 + sign) * 0.035;
        _goal.set(sign * 0.075, sign > 0 ? 0.13 : 0.24, (sign > 0 ? 0.02 : -0.2) + sway);
        pos.lerp(_goal, hover);
        foot.pitch = lerp(foot.pitch, sign > 0 ? 0.85 : 1.15, hover);
      }
    }

    const run = this.gait * Math.min(1, speed / 2);
    const bob = 0.028 * Math.sin((this.phase * 2 - 0.05) * Math.PI * 2) - 0.075;
    this.hips.set(
      p[HIPS] * (1 - this.gait * 0.7),
      lerp(p[HIPS + 1], p[HIPS + 1] * 0.4 + bob, run) - this.crouch,
      p[HIPS + 2] * (1 - this.gait * 0.7) + 0.05,
    );
  }
}
