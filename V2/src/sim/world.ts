/**
 * Simulation du terrain d'entraînement, à pas fixe et sans rendu : déplacement,
 * invocation des armes élémentaires, sorts, états des cibles et combos.
 */
import { type ComboId, ELEMENTS, type ElementId } from './elements';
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
export const SUMMON_TIME = 0.7;
export const TORNADO_LIFE = 4;
export const TORNADO_RADIUS = 3.2;
export const ICE_RADIUS = 1.8;
export const FISSURE_LENGTH = 6;
export const BURN_TIME = 3;
export const FREEZE_TIME = 3;
const MOVE_SPEED = 3.8;
const JUMP_SPEED = 5.2;
const GRAVITY = 14;
const MAX_PITCH = 1.1;
const AIM_RANGE = 45;
const SLASH_REACH = 2.7;
const SLASH_ARC = 1.15;
const LANCE_SPEED = 30;
const TORNADO_SPEED = 4.5;
const CHAIN_RANGE = 6;
const CHAIN_JUMPS = 3;
const TICK = 0.5;
const BURN_DAMAGE = 5;

export interface Input {
  /** Déplacement souhaité dans le repère du personnage (-1 à 1). */
  moveForward: number;
  moveRight: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  use: boolean;
  /** Arme à invoquer ; null pour la dissiper. */
  summon?: ElementId | null;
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
  element: ElementId | null;
  /** 0 → 1 pendant l'invocation (SUMMON_TIME secondes). */
  summon: number;
  /** Temps écoulé dans le sort en cours, ou null. */
  useTime: number | null;
  /** L'effet du sort en cours a déjà eu lieu. */
  released: boolean;
}

/** Lance de cristal en vol. */
export interface Lance {
  id: number;
  pos: Vec3;
  vel: Vec3;
  age: number;
}

export interface Tornado {
  id: number;
  /** Au sol (y = 0). */
  pos: Vec3;
  vel: Vec3;
  age: number;
  /** Embrasée par le combo « tornade de feu ». */
  fire: boolean;
}

export type SimEvent =
  | { type: 'summon' | 'dismiss'; element: ElementId }
  /** Moment où le sort part (fin de la préparation). */
  | { type: 'cast'; element: ElementId }
  /** `dot` : dégâts répétés (brûlure, tornade), à montrer discrètement. */
  | {
      type: 'hit';
      element: ElementId;
      targetId: number;
      pos: Vec3;
      damage: number;
      head: boolean;
      ko: boolean;
      dot: boolean;
    }
  | { type: 'combo'; combo: ComboId; pos: Vec3 }
  /** Taille de l'épée de flammes, devant `pos` dans la direction `yaw`. */
  | { type: 'slash'; pos: Vec3; yaw: number }
  /** Impact de la lance : pics de glace dans ICE_RADIUS (au sol si pos.y est proche de 0). */
  | { type: 'iceBurst'; pos: Vec3 }
  /** Éclair instantané : de la main au premier point, puis de cible en cible. */
  | { type: 'bolt'; points: Vec3[] }
  /** Fissure au sol, de `pos` sur FISSURE_LENGTH mètres. */
  | { type: 'fissure'; pos: Vec3; yaw: number };

export interface World {
  time: number;
  player: Player;
  targets: Target[];
  lances: Lance[];
  tornadoes: Tornado[];
  nextId: number;
  stats: { casts: number; hits: number; kos: number; combos: number };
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
    element: null,
    summon: 0,
    useTime: null,
    released: false,
  },
  targets: createTargets(),
  lances: [],
  tornadoes: [],
  nextId: 0,
  stats: { casts: 0, hits: 0, kos: 0, combos: 0 },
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

const flatDistance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const isDummy = (t: Target) => t.kind === 'dummy';

function combo(w: World, id: ComboId, pos: Vec3, events: SimEvent[]): void {
  w.stats.combos++;
  events.push({ type: 'combo', combo: id, pos });
}

function hit(
  w: World,
  t: Target,
  element: ElementId,
  damage: number,
  events: SimEvent[],
  { pos = centerOf(t), head = false, dot = false } = {},
): void {
  if (!isUp(t)) return;
  damage = Math.max(1, Math.round(damage * (head ? HEAD_MULTIPLIER : 1)));
  t.hp = Math.max(0, t.hp - damage);
  if (!dot) {
    t.sinceHit = 0;
    t.hitHead = head;
    w.stats.hits++;
  }
  const ko = !isUp(t);
  if (ko) {
    t.downTime = t.burn = t.freeze = t.shock = 0;
    w.stats.kos++;
  }
  events.push({ type: 'hit', element, targetId: t.id, pos, damage, head, ko, dot });
}

/** Feu direct : embrase, ou fait éclater la glace en vapeur. */
function scorch(w: World, t: Target, damage: number, events: SimEvent[]): void {
  if (t.freeze > 0) {
    t.freeze = 0;
    combo(w, 'steam', centerOf(t), events);
    damage *= 2;
  }
  hit(w, t, 'fire', damage, events);
  if (isUp(t) && isDummy(t)) t.burn = BURN_TIME;
}

function castFire(w: World, events: SimEvent[]): void {
  const p = w.player;
  const fwd = forward(p.yaw);
  events.push({ type: 'slash', pos: { ...p.pos }, yaw: p.yaw });
  const inArc = (pos: Vec3, reach: number) => {
    const dist = flatDistance(pos, p.pos);
    const cos = ((pos.x - p.pos.x) * fwd.x + (pos.z - p.pos.z) * fwd.z) / (dist || 1);
    return dist < reach && cos > Math.cos(SLASH_ARC);
  };
  for (const t of w.targets) {
    if (!isUp(t) || Math.abs(centerOf(t).y - p.pos.y - 1.1) > 1.3) continue;
    if (inArc(t.pos, SLASH_REACH)) scorch(w, t, ELEMENTS.fire.damage, events);
  }
  for (const tornado of w.tornadoes)
    if (inArc(tornado.pos, SLASH_REACH + 1.2)) ignite(w, tornado, events);
}

function ignite(w: World, tornado: Tornado, events: SimEvent[]): void {
  if (tornado.fire) return;
  tornado.fire = true;
  tornado.age = Math.min(tornado.age, 1);
  combo(w, 'firestorm', { ...tornado.pos }, events);
}

/** Point de départ des sorts, près de la main droite. */
export const castOrigin = (p: Player): Vec3 =>
  add(add(add(p.pos, vec(0, 1.5, 0)), right(p.yaw), 0.25), forward(p.yaw, p.pitch), 0.5);

function castIce(w: World): void {
  const pos = castOrigin(w.player);
  const vel = scale(normalize(sub(aimPoint(w).point, pos)), LANCE_SPEED);
  w.lances.push({ id: w.nextId++, pos, vel, age: 0 });
}

function iceBurst(w: World, pos: Vec3, direct: Target | null, head: boolean, events: SimEvent[]) {
  events.push({ type: 'iceBurst', pos: { ...pos } });
  for (const t of w.targets) {
    if (!isUp(t)) continue;
    if (t === direct) hit(w, t, 'ice', ELEMENTS.ice.damage, events, { pos: { ...pos }, head });
    else if (length(sub(centerOf(t), vec(pos.x, Math.max(pos.y, 1), pos.z))) < ICE_RADIUS)
      hit(w, t, 'ice', ELEMENTS.ice.damage * 0.5, events);
    else continue;
    if (!isUp(t) || !isDummy(t)) continue;
    t.freeze = FREEZE_TIME;
    t.burn = 0;
  }
}

function castLightning(w: World, events: SimEvent[]): void {
  const { point, targetId } = aimPoint(w);
  const points = [castOrigin(w.player), point];
  const struck = new Set<number>();
  let current = w.targets.find((t) => t.id === targetId);
  let damage = ELEMENTS.lightning.damage;
  for (let jump = 0; current; jump++) {
    struck.add(current.id);
    const from = centerOf(current);
    if (jump > 0) points.push(from);
    hit(w, current, 'lightning', damage, events);
    if (isUp(current) && isDummy(current)) current.shock = 0.8;
    if (jump === CHAIN_JUMPS) break;
    damage *= 0.8;
    const distance = (t: Target) => length(sub(centerOf(t), from));
    current = w.targets
      .filter((t) => isUp(t) && !struck.has(t.id) && distance(t) < CHAIN_RANGE)
      .sort((a, b) => distance(a) - distance(b))[0];
  }
  events.push({ type: 'bolt', points });
}

function castEarth(w: World, events: SimEvent[]): void {
  const p = w.player;
  const fwd = forward(p.yaw);
  const start = vec(p.pos.x + fwd.x, 0, p.pos.z + fwd.z);
  events.push({ type: 'fissure', pos: start, yaw: p.yaw });
  for (const t of w.targets) {
    if (!isUp(t) || !isDummy(t) || t.pos.y > 1) continue;
    const dx = t.pos.x - start.x;
    const dz = t.pos.z - start.z;
    const along = dx * fwd.x + dz * fwd.z;
    const across = Math.abs(dx * fwd.z - dz * fwd.x);
    if (along < -0.8 || along > FISSURE_LENGTH + 0.4 || across > 1.1) continue;
    let damage = ELEMENTS.earth.damage;
    if (t.freeze > 0) {
      t.freeze = 0;
      damage *= 3;
      combo(w, 'shatter', centerOf(t), events);
    }
    hit(w, t, 'earth', damage, events);
    if (isUp(t)) t.velocityY = 6.5;
  }
}

function castWind(w: World): void {
  const p = w.player;
  const fwd = forward(p.yaw);
  const pos = vec(p.pos.x + fwd.x * 1.5, 0, p.pos.z + fwd.z * 1.5);
  // Vers le point visé au sol, depuis la position du mage.
  const { point } = aimPoint(w);
  const dir = normalize(vec(point.x - pos.x, 0, point.z - pos.z));
  w.tornadoes.push({
    id: w.nextId++,
    pos,
    vel: scale(dir, TORNADO_SPEED),
    age: 0,
    fire: false,
  });
}

function cast(w: World, element: ElementId, events: SimEvent[]): void {
  events.push({ type: 'cast', element });
  if (element === 'fire') castFire(w, events);
  else if (element === 'ice') castIce(w);
  else if (element === 'lightning') castLightning(w, events);
  else if (element === 'earth') castEarth(w, events);
  else castWind(w);
}

/** Avance une lance ; renvoie false quand elle disparaît. */
function stepLance(w: World, l: Lance, events: SimEvent[]): boolean {
  l.age += STEP;
  // Petits sous-pas : une lance rapide ne traverse pas une cible.
  const substeps = Math.ceil((LANCE_SPEED * STEP) / 0.1);
  for (let i = 0; i < substeps; i++) {
    l.pos = add(l.pos, l.vel, STEP / substeps);
    for (const t of w.targets) {
      const zone = hitZone(t, l.pos, 0.06);
      if (!zone) continue;
      iceBurst(w, l.pos, t, zone === 'head', events);
      return false;
    }
    if (l.pos.y <= 0) {
      l.pos.y = 0;
      iceBurst(w, l.pos, null, false, events);
      return false;
    }
  }
  return l.age < 2.5;
}

const ticks = (before: number, after: number) =>
  Math.floor(after / TICK) > Math.floor(before / TICK);

function stepTornado(w: World, tornado: Tornado, events: SimEvent[]): boolean {
  const before = tornado.age;
  tornado.age += STEP;
  tornado.pos = add(tornado.pos, tornado.vel, STEP);
  const r = Math.hypot(tornado.pos.x, tornado.pos.z);
  if (r > ARENA_RADIUS) tornado.pos = scale(tornado.pos, ARENA_RADIUS / r);
  for (const t of w.targets) {
    if (!isUp(t) || !isDummy(t)) continue;
    const dist = flatDistance(t.pos, tornado.pos);
    if (dist > TORNADO_RADIUS) continue;
    if (t.burn > 0) ignite(w, tornado, events);
    // Une cible gelée est trop lourde pour être aspirée.
    if (t.freeze === 0 || tornado.fire) {
      const pull = Math.min(1, (5 * STEP) / Math.max(dist, 0.01));
      if (dist > 0.6) {
        t.pos.x += (tornado.pos.x - t.pos.x) * pull;
        t.pos.z += (tornado.pos.z - t.pos.z) * pull;
      }
      if (t.pos.y < 1.2) t.velocityY = Math.max(t.velocityY, 1.6);
    }
    if (!ticks(before, tornado.age)) continue;
    if (tornado.fire) {
      if (t.freeze > 0) scorch(w, t, 10, events);
      else hit(w, t, 'fire', 10, events, { dot: true });
      if (isUp(t)) t.burn = BURN_TIME;
    } else hit(w, t, 'wind', ELEMENTS.wind.damage, events, { dot: true });
  }
  return tornado.age < TORNADO_LIFE;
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
    if (!isDummy(t) || !isUp(t) || t.pos.y > 1) continue;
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

  if (input.summon !== undefined && input.summon !== p.element) {
    if (input.summon) events.push({ type: 'summon', element: input.summon });
    else events.push({ type: 'dismiss', element: p.element! });
    p.element = input.summon;
    p.summon = 0;
    p.useTime = null;
  }
  if (!p.element) return;

  const data = ELEMENTS[p.element];
  if (p.useTime === null) {
    p.summon = Math.min(1, p.summon + STEP / SUMMON_TIME);
    if (!input.use || p.summon < 1) return;
    p.useTime = 0;
    p.released = false;
    w.stats.casts++;
    return;
  }
  p.useTime += STEP;
  if (!p.released && p.useTime >= data.windup) {
    p.released = true;
    cast(w, p.element, events);
  }
  if (p.useTime >= data.windup + data.recovery) {
    p.useTime = null;
    // Une arme lancée est invoquée à nouveau toute seule.
    if (data.thrown) {
      p.summon = 0;
      events.push({ type: 'summon', element: p.element });
    }
  }
}

function stepTargets(w: World, events: SimEvent[]): void {
  for (const t of w.targets) {
    t.sinceHit += STEP;
    const ground = isDummy(t) ? 0 : t.home.y;
    if (t.pos.y > ground || t.velocityY > 0) {
      t.velocityY -= GRAVITY * STEP;
      t.pos.y = Math.max(ground, t.pos.y + t.velocityY * STEP);
      if (t.pos.y === ground) t.velocityY = 0;
    }
    if (!isUp(t)) {
      t.downTime += STEP;
      if (t.downTime < RESPAWN_TIME) continue;
      t.hp = isDummy(t) ? TARGET_HP : 1;
      t.sinceHit = 99;
      t.velocityY = 0;
      t.pos = vec(t.home.x + Math.sin(t.phase) * t.sway, t.home.y, t.home.z);
      continue;
    }
    if (t.burn > 0) {
      const before = BURN_TIME - t.burn;
      t.burn = Math.max(0, t.burn - STEP);
      if (ticks(before, BURN_TIME - t.burn)) hit(w, t, 'fire', BURN_DAMAGE, events, { dot: true });
    }
    t.shock = Math.max(0, t.shock - STEP);
    t.freeze = Math.max(0, t.freeze - STEP);
    if (t.freeze > 0 || t.shock > 0 || t.pos.y > ground) continue;
    // Va-et-vient, et retour en glissant vers sa place si la cible a été déplacée.
    t.phase += t.swaySpeed * STEP;
    const to = vec(t.home.x + Math.sin(t.phase) * t.sway - t.pos.x, 0, t.home.z - t.pos.z);
    const dist = length(to);
    const step = (1.5 + t.sway * t.swaySpeed) * STEP;
    t.pos = add(t.pos, to, Math.min(1, step / (dist || 1)));
  }
}

export function stepWorld(w: World, input: Input): SimEvent[] {
  const events: SimEvent[] = [];
  w.time += STEP;
  stepTargets(w, events);
  stepPlayer(w, input, events);
  w.lances = w.lances.filter((l) => stepLance(w, l, events));
  w.tornadoes = w.tornadoes.filter((t) => stepTornado(w, t, events));
  return events;
}
