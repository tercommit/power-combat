/** Choisit la pose du moment (garde, sort, parade, état…) et enchaîne les poses entre elles. */
import * as THREE from 'three';
import { ELEMENTS } from '../../sim/elements';
import { SPELLS } from '../../sim/spells';
import type { Mage, SimEvent, World } from '../../sim/world';
import {
  BEATEN,
  DAZED,
  DODGE,
  DUMMY_IDLE,
  EXPOSED,
  FLUNG,
  GESTURES,
  GUARD,
  type Gesture,
  INTRO,
  PARRIED,
  PARRY,
  SHOCKED,
  VICTORY,
} from './gestures';
import {
  FEET,
  HIPS,
  LEAN,
  LOOK,
  type Pose,
  ROLL,
  TWIST,
  emptyPose,
  mixPose,
  tiltPose,
} from './pose';

const { clamp, damp, smoothstep } = THREE.MathUtils;
const TURN = Math.PI * 2;
/** Durée de la poussée après une parade réussie. */
const PARRIED_TIME = 0.3;

const EASE = {
  smooth: (k: number) => k * k * (3 - 2 * k),
  in: (k: number) => k ** 1.6,
  out: (k: number) => 1 - (1 - k) * (1 - k),
};

export class Acting {
  /** Pose affichée. */
  readonly pose = emptyPose();
  /** Tour sur soi-même pendant certains sorts, en radians. */
  spin = 0;
  /** Charge du sort, de 0 à 1 au relâchement, puis retombée. */
  charge = 0;
  /** Coup reçu : secousse amortie du buste [penché, tourné]. */
  private readonly flinch = { lean: 0, twist: 0, leanSpeed: 0, twistSpeed: 0 };
  private readonly target = emptyPose();
  /** Pose affichée sans la secousse, et pose au départ du geste. */
  private readonly clean = emptyPose();
  private readonly start = emptyPose();
  private castTime = -1;
  private sinceParried = 9;
  private started = false;

  reset(): void {
    this.spin = this.charge = 0;
    this.castTime = -1;
    this.sinceParried = 9;
    this.started = false;
    Object.assign(this.flinch, { lean: 0, twist: 0, leanSpeed: 0, twistSpeed: 0 });
  }

  handle(e: SimEvent, m: Mage, w: World): void {
    if (e.type === 'parry' && e.mage === m.id) this.sinceParried = 0;
    if (e.type !== 'hit' || e.mage !== m.id || e.dot) return;
    // Le buste part dans le sens du coup.
    const by = w.mages[e.by]?.pos ?? e.pos;
    const angle = Math.atan2(m.pos.x - by.x, m.pos.z - by.z) - m.yaw;
    const force = e.absorbed || m.stoneSkin > 0 ? 3 : 8 + Math.min(8, e.damage * 0.16);
    this.flinch.leanSpeed += Math.cos(angle) * force;
    this.flinch.twistSpeed += (Math.sin(angle) + (e.damage % 2 ? 0.7 : -0.7)) * force * 0.7;
  }

  /** `gait` et `phase` : foulée en cours, pour balancer les bras. */
  update(m: Mage, w: World, gait: number, phase: number, dt: number): void {
    const { target, clean, pose, flinch } = this;
    this.sinceParried += dt;
    const rate = this.choose(m, w, gait, phase, dt);
    mixPose(clean, clean, target, this.started ? 1 - Math.exp(-rate * dt) : 1);
    this.started = true;

    for (let left = dt; left > 1e-6; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      flinch.leanSpeed += (-190 * flinch.lean - 15 * flinch.leanSpeed) * h;
      flinch.twistSpeed += (-190 * flinch.twist - 15 * flinch.twistSpeed) * h;
      flinch.lean += flinch.leanSpeed * h;
      flinch.twist += flinch.twistSpeed * h;
    }
    pose.set(clean);
    pose[LEAN] += flinch.lean;
    pose[TWIST] += flinch.twist;
    pose[LOOK] -= flinch.lean * 0.5;
    pose[HIPS + 2] += flinch.lean * 0.25;
  }

  /** Remplit la pose visée et renvoie la vitesse d'enchaînement. */
  private choose(m: Mage, w: World, gait: number, phase: number, dt: number): number {
    const { target } = this;
    const t = w.time;
    const casting = m.cast !== null && !m.launched;
    if (!casting) {
      this.castTime = -1;
      this.charge = damp(this.charge, 0, 7, dt);
      // Tour interrompu : on finit par le plus court chemin.
      this.spin -= Math.round(this.spin / TURN) * TURN;
      this.spin = damp(this.spin, 0, 12, dt);
    }
    if (m.launched) {
      target.set(FLUNG);
      this.sway(t * 9, 0.28);
      return 14;
    }
    if (m.shock > 0) {
      target.set(SHOCKED);
      this.sway(t * 47, 0.1);
      return 22;
    }
    if (m.disoriented > 0) {
      target.set(DAZED);
      this.sway(t * 2.4, 0.14);
      target[ROLL] += Math.sin(t * 3.1) * 0.34;
      target[LEAN] += Math.sin(t * 2.3 + 1) * 0.14;
      target[TWIST] += Math.sin(t * 1.9) * 0.28;
      target[HIPS] -= Math.sin(t * 3.1 + 0.4) * 0.13;
      // Petits pas pour se rattraper.
      target[FEET + 1] += Math.sin(t * 1.55) * 0.16;
      target[FEET + 3] += Math.sin(t * 1.55 + 2) * 0.16;
      return 9;
    }
    if (m.dodge) {
      target.set(DODGE);
      return 30;
    }
    if (casting) {
      this.gesture(m, dt);
      return 70;
    }
    if (this.sinceParried < PARRIED_TIME) {
      target.set(PARRIED);
      return 40;
    }
    if (m.parry !== null) {
      const missed = m.parry >= ELEMENTS[m.element].parryWindow;
      target.set(missed ? EXPOSED : PARRY);
      return missed ? 14 : 34;
    }
    if (m.kind === 'dummy') {
      target.set(DUMMY_IDLE);
      return 8;
    }
    const { name, winner } = w.phase;
    if ((name === 'end' || name === 'match') && winner !== null) {
      target.set(winner === m.team ? VICTORY[m.element] : BEATEN);
      this.sway(t * 1.5, 0.035);
      return 5;
    }
    if (name === 'intro') {
      target.set(INTRO[m.element]);
      this.sway(t * 1.4, 0.035);
      return 6;
    }
    this.guard(m, t, gait, phase);
    return 11;
  }

  private guard(m: Mage, t: number, gait: number, phase: number): void {
    const { target } = this;
    target.set(GUARD[m.element]);
    this.sway(t * 1.7, m.element === 'wind' ? 0.13 : 0.045);
    target[HIPS + 1] += Math.sin(t * 2.2) * 0.012;
    if (gait < 0.01) return;
    // Course : bras qui balancent, buste engagé dans le mouvement.
    const swing = Math.sin(phase * TURN) * 0.3 * gait;
    target[2] += swing;
    target[5] += swing * 0.5;
    target[11] -= swing;
    target[14] -= swing * 0.5;
    target[TWIST] = target[TWIST] * (1 - gait * 0.4) + swing * 0.35;
    target[LEAN] += gait * m.moveForward * 0.2;
    target[ROLL] -= gait * m.moveRight * 0.14;
  }

  /** Respiration ou tremblement : chaque direction oscille un peu. */
  private sway(t: number, amount: number): void {
    for (let i = 0; i < 18; i++) this.target[i] += Math.sin(t + i * 1.7) * amount;
  }

  private gesture(m: Mage, dt: number): void {
    const { spell, time } = m.cast!;
    const { windup, recovery } = SPELLS[spell];
    if (time < this.castTime || this.castTime < 0) this.start.set(this.clean);
    this.castTime = time;
    const at = time < windup ? time / windup - 1 : (time - windup) / recovery;
    const gesture = GESTURES[spell];
    this.sample(gesture, at, m.kind === 'dummy' ? DUMMY_IDLE : GUARD[m.element]);
    if (gesture.aimed) tiltPose(this.target, m.pitch * 0.8 * clamp(at < 0 ? at + 1 : 1 - at, 0, 1));
    // Effort visible avant de lâcher les gros sorts.
    if (m.cast!.slot >= 2 && at < -0.05)
      this.target[TWIST] += Math.sin(time * 60) * 0.02 * (at + 1);
    if (gesture.spin) {
      const [from, to] = gesture.spin;
      this.spin = TURN * smoothstep(at, from, to);
    }
    this.charge = damp(this.charge, at < 0 ? (at + 1) ** 1.3 : Math.exp(-at * 5), 40, dt);
  }

  private sample({ keys }: Gesture, at: number, end: Pose): void {
    let from = -1;
    let before: Pose = this.start;
    for (const key of keys) {
      if (at <= key.at) {
        const k = clamp((at - from) / (key.at - from), 0, 1);
        mixPose(this.target, before, key.pose, EASE[key.ease ?? 'smooth'](k));
        return;
      }
      from = key.at;
      before = key.pose;
    }
    mixPose(this.target, before, end, EASE.smooth(clamp((at - from) / (1 - from), 0, 1)));
  }
}
