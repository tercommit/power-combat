/** Mage rival : produit la même entrée qu'un joueur, avec un temps de réaction. */
import { castOrigin, wallBetween } from './aim';
import { flatDistance } from './combat';
import { ELEMENTS, type ElementId } from './elements';
import { PROJECTILES, SPELLS, type Slot, ZONES } from './spells';
import { type Input, NEUTRAL, canCast, lookAt } from './step';
import { type Vec3, forward, length, right, sub } from './vec';
import {
  ARENA_RADIUS,
  CLOUD_RADIUS,
  type Mage,
  STEP,
  type World,
  type Zone,
  centerOf,
  foesOf,
  isUp,
} from './world';

export type Difficulty = 'easy' | 'normal' | 'hard';

interface Skill {
  name: string;
  /** Pause entre deux attaques, en secondes. */
  pause: [number, number];
  parry: number;
  dodge: number;
  /** Erreur de moment sur les parades, en secondes. */
  timing: number;
  /** Erreur de visée, en radians. */
  aim: number;
}

export const SKILLS: Record<Difficulty, Skill> = {
  easy: { name: 'Apprenti', pause: [0.9, 1.9], parry: 0.1, dodge: 0.2, timing: 0.14, aim: 0.16 },
  normal: { name: 'Mage', pause: [0.4, 1.1], parry: 0.28, dodge: 0.4, timing: 0.08, aim: 0.08 },
  hard: { name: 'Archimage', pause: [0.1, 0.5], parry: 0.5, dodge: 0.65, timing: 0.04, aim: 0.03 },
};

const RANGE: Record<ElementId, number> = { fire: 8, lightning: 10, ice: 7, earth: 6, wind: 8 };

type Defence = { kind: 'parry' | 'dodge'; wait: number };

export class RivalAi {
  private readonly skill: Skill;
  private seed: number;
  /** Menaces déjà évaluées : une seule décision par menace. */
  private readonly judged = new Set<string>();
  private defence: Defence | null = null;
  private pause = 1;
  private strafe = 1;
  private strafeTime = 0;
  private aimError = 0;

  constructor(
    private readonly id: number,
    difficulty: Difficulty,
    seed = 1,
  ) {
    this.skill = SKILLS[difficulty];
    this.seed = seed * 7919 + 17;
  }

  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 2 ** 32;
  }

  private range([a, b]: [number, number]): number {
    return a + (b - a) * this.random();
  }

  update(w: World): Input {
    const m = w.mages[this.id];
    const foe = foesOf(w, m.team).sort(
      (a, b) => flatDistance(a.pos, m.pos) - flatDistance(b.pos, m.pos),
    )[0];
    if (!foe || !isUp(m) || w.phase.name !== 'fight') return { ...NEUTRAL, yaw: m.yaw };
    const input: Input = { ...NEUTRAL, ...lookAt(m, centerOf(foe)) };
    input.yaw += this.aimError;
    this.move(w, m, foe, input);
    this.defend(w, m, foe, input);
    this.attack(w, m, foe, input);
    return input;
  }

  private move(w: World, m: Mage, foe: Mage, input: Input): void {
    this.strafeTime -= STEP;
    if (this.strafeTime <= 0) {
      this.strafeTime = this.range([0.6, 1.8]);
      this.strafe = this.random() < 0.5 ? -1 : 1;
    }
    const gap = flatDistance(m.pos, foe.pos) - RANGE[m.element];
    input.moveForward = Math.abs(gap) > 1.2 ? Math.sign(gap) : 0;
    input.moveRight = this.strafe * 0.8;
    // Sort d'une zone dangereuse annoncée ou active.
    const danger = w.zones.find((z) => this.threatens(w, z, m));
    if (danger) this.steer(m, sub(m.pos, danger.pos), input);
    if (Math.hypot(m.pos.x, m.pos.z) > ARENA_RADIUS - 2.5)
      this.steer(m, { x: -m.pos.x, y: 0, z: -m.pos.z }, input);
  }

  /** Marche dans une direction du monde, quel que soit le regard. */
  private steer(m: Mage, dir: Vec3, input: Input): void {
    const d = Math.hypot(dir.x, dir.z);
    const f = forward(m.yaw);
    const r = right(m.yaw);
    if (d < 0.05) return void (input.moveRight = this.strafe);
    input.moveForward = (dir.x * f.x + dir.z * f.z) / d;
    input.moveRight = (dir.x * r.x + dir.z * r.z) / d;
  }

  private threatens(w: World, z: Zone, m: Mage): boolean {
    if (w.mages[z.owner].team === m.team && !z.fire) return false;
    if (z.mark) return flatDistance(z.mark, m.pos) < 2.6;
    const { radius } = ZONES[z.spell];
    if (z.spell === 'chain' || z.spell === 'gust' || z.spell === 'colossus') return false;
    return flatDistance(z.pos, m.pos) < radius + 0.8;
  }

  /** Programme une parade ou une esquive pour une menace nouvelle qui frappe dans `eta`. */
  private judge(key: string, eta: number, parryable: boolean): void {
    if (this.defence || eta > 0.5 || this.judged.has(key)) return;
    this.judged.add(key);
    const error = (this.random() * 2 - 1) * this.skill.timing;
    const roll = this.random();
    const parry = parryable ? this.skill.parry : this.skill.parry * 0.4;
    if (roll < parry) this.defence = { kind: 'parry', wait: Math.max(0, eta - 0.1 + error) };
    else if (roll < parry + this.skill.dodge * (1 - parry))
      this.defence = { kind: 'dodge', wait: Math.max(0, eta - 0.14 + error) };
  }

  private defend(w: World, m: Mage, foe: Mage, input: Input): void {
    for (const p of w.projectiles) {
      if (w.mages[p.owner].team === m.team) continue;
      const to = sub(centerOf(m), p.pos);
      const speed = length(p.vel);
      const along = (to.x * p.vel.x + to.y * p.vel.y + to.z * p.vel.z) / speed;
      const miss = Math.sqrt(Math.max(0, length(to) ** 2 - along ** 2));
      if (along < 0 || miss > 0.9 + PROJECTILES[p.spell].radius) continue;
      if (wallBetween(w, foe.team, p.pos, centerOf(m))) continue;
      this.judge(`p${p.id}.${p.bounces}`, along / speed, true);
    }
    for (const z of w.zones) {
      if (!this.threatens(w, z, m) && z.spell !== 'flameWave' && z.spell !== 'phoenix') continue;
      if (w.mages[z.owner].team === m.team) continue;
      const speed = length(z.vel);
      const { delay } = ZONES[z.spell];
      if (z.spell === 'flameWave' || z.spell === 'phoenix')
        this.judge(`z${z.id}`, flatDistance(z.pos, m.pos) / speed, z.spell === 'flameWave');
      else if (z.mark) this.judge(`z${z.id}.${Math.round(z.mark.x * 9)}`, 0.45, true);
      else if (delay > z.age) this.judge(`z${z.id}`, delay - z.age, true);
    }
    // Attaques instantanées : on réagit au geste.
    const { cast } = foe;
    if (cast && !cast.released && (cast.spell === 'chain' || cast.spell === 'gust'))
      this.judge(
        `c${Math.round((w.time - cast.time) * 20)}`,
        SPELLS[cast.spell].windup - cast.time,
        true,
      );

    if (!this.defence) return;
    this.defence.wait -= STEP;
    if (this.defence.wait > 0) return;
    input[this.defence.kind] = true;
    if (this.defence.kind === 'dodge') {
      input.moveForward = 0;
      input.moveRight = this.strafe;
    }
    this.defence = null;
    if (this.judged.size > 200) this.judged.clear();
  }

  private attack(w: World, m: Mage, foe: Mage, input: Input): void {
    this.pause -= STEP;
    if (this.pause > 0 || this.defence || m.cast) return;
    const slot = this.choose(w, m, foe);
    if (slot === null || !canCast(m, slot)) return;
    input.cast = slot;
    this.pause = this.range(this.skill.pause);
    this.aimError = (this.random() * 2 - 1) * this.skill.aim;
    // Perdu dans la vapeur : la visée devient très approximative.
    if (w.clouds.some((c) => flatDistance(c.pos, foe.pos) < CLOUD_RADIUS)) this.aimError *= 4;
  }

  private choose(w: World, m: Mage, foe: Mage): Slot | null {
    const roll = this.random();
    const distance = flatDistance(m.pos, foe.pos);
    const exposed =
      foe.freeze > 0 || foe.disoriented > 0 || foe.shock > 0 || (foe.parry ?? 0) > 0.36;
    const hurt = m.hp / m.maxHp < 0.55;
    if (canCast(m, 3) && (exposed || roll < 0.5)) return 3;
    if (wallBetween(w, m.team, castOrigin(m), centerOf(foe)))
      return m.element === 'fire' || m.element === 'wind' ? (roll < 0.6 ? 1 : 0) : 0;
    const incoming = w.projectiles.some((p) => w.mages[p.owner].team !== m.team) || !!foe.cast;
    switch (m.element) {
      case 'fire':
        if (m.energy > 60 && (exposed || roll < 0.3)) return 2;
        return distance < 9 && roll < 0.6 ? 1 : 0;
      case 'lightning':
        if (m.energy > 65 && roll < 0.35) return 2;
        return distance < 16 && (exposed || roll < 0.6) ? 1 : 0;
      case 'ice':
        if (m.frostArmor === 0 && m.energy > 60 && (hurt || roll < 0.25)) return 2;
        return incoming && m.energy > 45 && roll < 0.3 ? 1 : 0;
      case 'earth':
        if (m.stoneSkin === 0 && m.energy > 60 && (hurt || roll < 0.25)) return 2;
        if (distance < 3.8 && roll < 0.7) return 1;
        return incoming && m.energy > 45 && roll < 0.25 ? 1 : 0;
      case 'wind':
        if (m.energy > 60 && roll < 0.35) return 2;
        return distance < ZONES.gust.radius - 1 && (incoming || roll < 0.3) ? 1 : 0;
    }
  }
}

/** Adversaire surprise. */
export const randomElement = (): ElementId => {
  const ids = Object.keys(ELEMENTS) as ElementId[];
  return ids[Math.floor(Math.random() * ids.length)];
};
