/**
 * Simulation du terrain d'entraînement, à pas fixe et sans rendu : déplacement,
 * apparition des objets, utilisation, projectiles et cibles.
 */
import { ITEMS, type Item, type ItemId, type MeleeItem, type RangedItem } from './items';
import {
  HEAD_MULTIPLIER,
  RESPAWN_TIME,
  TARGET_HP,
  type Target,
  centerOf,
  createTargets,
  hitZone,
  isUp,
} from './targets';
import { type Vec3, add, clamp, forward, length, normalize, right, scale, sub, vec } from './vec';

export const STEP = 1 / 60;
export const ARENA_RADIUS = 20;
export const SUMMON_TIME = 0.45;
const MOVE_SPEED = 3.8;
const JUMP_SPEED = 5.2;
const GRAVITY = 14;
const MAX_PITCH = 1.1;
const AIM_RANGE = 45;
const STUCK_TIME = 4;

export interface Input {
  /** Déplacement souhaité dans le repère du personnage (-1 à 1). */
  moveForward: number;
  moveRight: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  use: boolean;
  /** Objet à faire apparaître ; null pour le faire disparaître. */
  summon?: ItemId | null;
}

export const NEUTRAL: Input = {
  moveForward: 0,
  moveRight: 0,
  yaw: 0,
  pitch: 0,
  jump: false,
  use: false,
};

export interface Player {
  pos: Vec3;
  velocityY: number;
  yaw: number;
  pitch: number;
  /** Déplacement effectif, repris par l'animation. */
  moveForward: number;
  moveRight: number;
  item: ItemId | null;
  /** 0 → 1 pendant l'apparition de l'objet dans la main. */
  summon: number;
  /** Temps écoulé dans l'utilisation en cours, ou null. */
  useTime: number | null;
  /** L'effet (coup, lancer, tir) de l'utilisation en cours a déjà eu lieu. */
  released: boolean;
}

export interface Projectile {
  id: number;
  item: ItemId;
  pos: Vec3;
  vel: Vec3;
  age: number;
  /** Lance plantée : dans le décor (targetId null) ou dans une cible (décalage). */
  stuck: { targetId: number | null; offset: Vec3; time: number } | null;
}

export type SimEvent =
  | { type: 'summon' | 'dismiss' | 'use'; item: ItemId }
  | { type: 'hit'; pos: Vec3; damage: number; head: boolean; ko: boolean; item: ItemId }
  | { type: 'impact' | 'slam' | 'explosion'; pos: Vec3; item: ItemId };

export interface World {
  time: number;
  player: Player;
  targets: Target[];
  projectiles: Projectile[];
  nextId: number;
  stats: { uses: number; hits: number; kos: number };
}

export const createWorld = (): World => ({
  time: 0,
  player: {
    pos: vec(),
    velocityY: 0,
    yaw: 0,
    pitch: 0,
    moveForward: 0,
    moveRight: 0,
    item: null,
    summon: 0,
    useTime: null,
    released: false,
  },
  targets: createTargets(),
  projectiles: [],
  nextId: 0,
  stats: { uses: 0, hits: 0, kos: 0 },
});

/** Caméra par-dessus l'épaule droite. Dans la simulation car la visée en dépend. */
export function cameraRig(p: Player): { pos: Vec3; dir: Vec3; distance: number } {
  const dir = forward(p.yaw, p.pitch);
  const shoulder = add(add(p.pos, vec(0, 1.65, 0)), right(p.yaw), 0.8);
  let distance = 3.2;
  // En visant vers le haut, on rapproche la caméra plutôt que de passer sous le sol.
  if (dir.y > 0) distance = Math.min(distance, (shoulder.y - 0.25) / dir.y);
  return { pos: add(shoulder, dir, -distance), dir, distance };
}

/** Ce que montre le réticule : premier point touché devant le personnage. */
export function aimPoint(w: World): { point: Vec3; targetId: number | null } {
  const { pos, dir, distance } = cameraRig(w.player);
  let point = pos;
  for (let d = distance; d < AIM_RANGE; d += 0.08) {
    point = add(pos, dir, d);
    const hit = w.targets.find((t) => hitZone(t, point, 0));
    if (hit) return { point, targetId: hit.id };
    if (point.y <= 0) break;
  }
  return { point, targetId: null };
}

function damageTarget(
  w: World,
  t: Target,
  item: Item,
  pos: Vec3,
  head: boolean,
  events: SimEvent[],
  factor = 1,
): void {
  const damage = Math.max(1, Math.round(item.damage * factor * (head ? HEAD_MULTIPLIER : 1)));
  t.hp = Math.max(0, t.hp - damage);
  t.sinceHit = 0;
  t.hitHead = head;
  const ko = t.hp === 0;
  if (ko) {
    t.downTime = 0;
    w.stats.kos++;
    w.projectiles = w.projectiles.filter((p) => p.stuck?.targetId !== t.id);
  }
  w.stats.hits++;
  events.push({ type: 'hit', pos, damage, head, ko, item: item.id });
}

function strike(w: World, item: MeleeItem, events: SimEvent[]): void {
  const p = w.player;
  const fwd = forward(p.yaw);
  if (item.slam) events.push({ type: 'slam', pos: add(p.pos, fwd, 1.7), item: item.id });
  for (const t of w.targets) {
    if (!isUp(t)) continue;
    const c = centerOf(t);
    const to = vec(c.x - p.pos.x, 0, c.z - p.pos.z);
    const dist = length(to);
    const cos = (to.x * fwd.x + to.z * fwd.z) / (dist || 1);
    if (dist > item.reach || Math.abs(c.y - p.pos.y - 1.1) > 1.2 || cos < Math.cos(item.arc))
      continue;
    damageTarget(w, t, item, c, false, events);
  }
}

function launch(w: World, item: RangedItem): void {
  const p = w.player;
  const { point } = aimPoint(w);
  const pos = add(
    add(add(p.pos, vec(0, 1.5, 0)), right(p.yaw), 0.25),
    forward(p.yaw, p.pitch),
    0.5,
  );
  const to = sub(point, pos);
  let vel = scale(normalize(to), item.speed);
  if (item.explosion) {
    // Cloche qui retombe sur le point visé (dans la limite de portée).
    const dist = length(to);
    const reach = scale(to, Math.min(1, 22 / dist));
    const t = clamp(dist / item.speed, 0.4, 1.3);
    vel = add(scale(reach, 1 / t), vec(0, (GRAVITY * t) / 2, 0));
  }
  w.projectiles.push({ id: w.nextId++, item: item.id, pos, vel, age: 0, stuck: null });
}

function explode(w: World, item: RangedItem, pos: Vec3, events: SimEvent[]): void {
  const { radius } = item.explosion!;
  events.push({ type: 'explosion', pos, item: item.id });
  for (const t of w.targets) {
    if (!isUp(t)) continue;
    const c = centerOf(t);
    const dist = length(sub(c, pos));
    if (dist < radius) damageTarget(w, t, item, c, false, events, 1 - (0.6 * dist) / radius);
  }
}

/** Avance un projectile ; renvoie false quand il disparaît. */
function stepProjectile(w: World, p: Projectile, events: SimEvent[]): boolean {
  const item = ITEMS[p.item] as RangedItem;
  p.age += STEP;
  if (p.stuck) {
    p.stuck.time += STEP;
    const t = w.targets.find((o) => o.id === p.stuck!.targetId);
    if (t) p.pos = add(t.pos, p.stuck.offset);
    return p.stuck.time < STUCK_TIME;
  }
  if (item.explosion) {
    p.vel.y -= GRAVITY * STEP;
    if (p.age > item.explosion.fuse) {
      explode(w, item, p.pos, events);
      return false;
    }
  }
  // Petits sous-pas : un tir rapide ne traverse pas une cible.
  const travel = length(p.vel) * STEP;
  const substeps = Math.max(1, Math.ceil(travel / 0.1));
  for (let i = 0; i < substeps; i++) {
    p.pos = add(p.pos, p.vel, STEP / substeps);
    for (const t of w.targets) {
      const zone = hitZone(t, p.pos, item.radius);
      if (!zone) continue;
      if (item.explosion) {
        explode(w, item, p.pos, events);
        return false;
      }
      damageTarget(w, t, item, p.pos, zone === 'head', events);
      if (!item.sticks || !isUp(t)) return false;
      p.stuck = { targetId: t.id, offset: sub(p.pos, t.pos), time: 0 };
      return true;
    }
    if (p.pos.y <= item.radius) {
      p.pos.y = item.radius;
      if (item.explosion) {
        // Petit rebond presque sur place : elle explose là où on a visé.
        p.vel = vec(p.vel.x * 0.12, Math.abs(p.vel.y) * 0.3, p.vel.z * 0.12);
        break;
      }
      events.push({ type: 'impact', pos: p.pos, item: p.item });
      if (!item.sticks) return false;
      p.stuck = { targetId: null, offset: vec(), time: 0 };
      return true;
    }
  }
  return p.age < 3;
}

function stepPlayer(w: World, input: Input, events: SimEvent[]): void {
  const p = w.player;
  p.yaw = input.yaw;
  p.pitch = clamp(input.pitch, -MAX_PITCH, MAX_PITCH);

  const norm = Math.max(1, Math.hypot(input.moveForward, input.moveRight));
  p.moveForward = input.moveForward / norm;
  p.moveRight = input.moveRight / norm;
  p.pos = add(p.pos, forward(p.yaw), p.moveForward * MOVE_SPEED * STEP);
  p.pos = add(p.pos, right(p.yaw), p.moveRight * MOVE_SPEED * STEP);

  if (input.jump && p.pos.y === 0) p.velocityY = JUMP_SPEED;
  p.velocityY -= GRAVITY * STEP;
  p.pos.y = Math.max(0, p.pos.y + p.velocityY * STEP);
  if (p.pos.y === 0) p.velocityY = 0;

  // On ne traverse ni les mannequins debout, ni le bord du terrain.
  for (const t of w.targets) {
    if (t.kind !== 'dummy' || !isUp(t)) continue;
    const dx = p.pos.x - t.pos.x;
    const dz = p.pos.z - t.pos.z;
    const d = Math.hypot(dx, dz);
    if (d >= 0.7 || d === 0) continue;
    p.pos.x = t.pos.x + (dx / d) * 0.7;
    p.pos.z = t.pos.z + (dz / d) * 0.7;
  }
  const r = Math.hypot(p.pos.x, p.pos.z);
  if (r > ARENA_RADIUS) {
    p.pos.x *= ARENA_RADIUS / r;
    p.pos.z *= ARENA_RADIUS / r;
  }

  if (input.summon !== undefined && input.summon !== p.item) {
    if (input.summon) events.push({ type: 'summon', item: input.summon });
    else events.push({ type: 'dismiss', item: p.item! });
    p.item = input.summon;
    p.summon = 0;
    p.useTime = null;
  }
  if (!p.item) return;

  const item = ITEMS[p.item];
  if (p.useTime === null) {
    p.summon = Math.min(1, p.summon + STEP / SUMMON_TIME);
    if (!input.use || p.summon < 1) return;
    p.useTime = 0;
    p.released = false;
    w.stats.uses++;
    return;
  }
  p.useTime += STEP;
  if (!p.released && p.useTime >= item.windup) {
    p.released = true;
    events.push({ type: 'use', item: item.id });
    if (item.kind === 'melee') strike(w, item, events);
    else launch(w, item);
  }
  if (p.useTime >= item.windup + item.recovery) {
    p.useTime = null;
    // Un objet lancé réapparaît tout seul dans la main.
    if (item.kind === 'ranged' && item.thrown) {
      p.summon = 0;
      events.push({ type: 'summon', item: item.id });
    }
  }
}

function stepTargets(w: World): void {
  for (const t of w.targets) {
    t.sinceHit += STEP;
    if (isUp(t)) {
      t.pos.x = t.home.x + Math.sin(w.time * t.swaySpeed) * t.sway;
      continue;
    }
    t.downTime += STEP;
    if (t.downTime >= RESPAWN_TIME) {
      t.hp = t.kind === 'disc' ? 1 : TARGET_HP;
      t.sinceHit = 99;
    }
  }
}

export function stepWorld(w: World, input: Input): SimEvent[] {
  const events: SimEvent[] = [];
  w.time += STEP;
  stepTargets(w);
  stepPlayer(w, input, events);
  const kept = w.projectiles.filter((p) => stepProjectile(w, p, events));
  // damageTarget a pu retirer des lances plantées dans une cible mise au sol.
  w.projectiles = kept.filter((p) => w.projectiles.includes(p));
  return events;
}
