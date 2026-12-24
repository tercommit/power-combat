/** Un pas de simulation : mages, sorts, terrain et manches. */
import { aimPoint, castOrigin, flatAim, insideWall, wallLocal } from './aim';
import { damage, flatDistance, removeWall, shove, strike } from './combat';
import { ELEMENTS } from './elements';
import { launch, stepProjectile } from './projectiles';
import {
  BUFF_TIME,
  FROST_ARMOR_HP,
  SPELLBOOK,
  SPELLS,
  type Slot,
  type SpellData,
  WALLS,
  WALL_SIZE,
  type WallSpell,
} from './spells';
import { type Vec3, add, clamp, forward, length, right, scale, sub, vec } from './vec';
import {
  ARENA_RADIUS,
  CLOUD_LIFE,
  DODGE_TIME,
  INTRO_TIME,
  MAX_ENERGY,
  MAX_ULTIMATE,
  type Mage,
  PARRY_COST,
  PARRY_RECOVERY,
  ROUND_END_TIME,
  ROUND_TIME,
  STEP,
  type SimEvent,
  WINS_NEEDED,
  type World,
  foesOf,
  isHelpless,
  isUp,
  resetRound,
} from './world';
import { openZone, stepZone } from './zones';

export interface Input {
  /** Déplacement souhaité dans le repère du mage (-1 à 1). */
  moveForward: number;
  moveRight: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  /** Attaque demandée, ou null. */
  cast: Slot | null;
  parry: boolean;
  dodge: boolean;
}

export const NEUTRAL: Input = {
  moveForward: 0,
  moveRight: 0,
  yaw: 0,
  pitch: 0,
  jump: false,
  cast: null,
  parry: false,
  dodge: false,
};

const JUMP_SPEED = 5.4;
const GRAVITY = 14;
const MAX_PITCH = 1.1;
const ENERGY_REGEN = 13;
const BURN_TICK = 0.5;
const BURN_DAMAGE = 3;
const DUMMY_RESPAWN = 2.5;
const DUMMY_SHOT_PERIOD = 3.2;

export function canCast(m: Mage, slot: Slot): boolean {
  if (isHelpless(m) || m.cast || m.dodge || m.parry !== null) return false;
  return slot === 3 ? m.ultimate >= MAX_ULTIMATE : m.energy >= SPELLBOOK[m.element][slot].cost;
}

function raiseWall(w: World, m: Mage, spell: WallSpell, events: SimEvent[]): void {
  const dir = flatAim(w, m);
  const pos = add(vec(m.pos.x, 0, m.pos.z), dir, 2.1);
  const yaw = Math.atan2(dir.x, dir.z);
  // Un seul mur de chaque mage à la fois.
  for (const old of w.walls.filter((o) => o.owner === m.id)) removeWall(w, old, 'down', events);
  const id = w.nextId++;
  w.walls.push({ id, spell, owner: m.id, pos, yaw, hp: WALLS[spell].hp, age: 0 });
  events.push({ type: 'wall', wall: id, spell, pos: { ...pos }, yaw, state: 'up' });
  if (spell !== 'rampart') return;
  for (const foe of foesOf(w, m.team))
    if (flatDistance(foe.pos, pos) < 2.4)
      if (strike(w, m, foe, spell, SPELLS[spell].damage, events) === 'hit') shove(foe, m.pos, 9, 4);
}

function release(w: World, m: Mage, spell: SpellData, events: SimEvent[]): void {
  events.push({ type: 'cast', mage: m.id, spell: spell.id });
  switch (spell.id) {
    case 'fireball':
    case 'spark':
    case 'rock':
    case 'airBlade':
    case 'shards': {
      const from = castOrigin(m);
      const dir = sub(aimPoint(w, m).point, from);
      const yaw = Math.atan2(dir.x, dir.z);
      const flat = Math.hypot(dir.x, dir.z);
      const spread = spell.id === 'shards' ? [-0.07, 0, 0.07] : [0];
      for (const s of spread)
        launch(w, m, spell.id, from, add(scale(forward(yaw + s), flat), vec(0, dir.y, 0)));
      break;
    }
    case 'iceWall':
    case 'rampart':
      raiseWall(w, m, spell.id, events);
      break;
    case 'frostArmor':
      m.frostArmor = BUFF_TIME.frostArmor;
      m.frostHp = FROST_ARMOR_HP;
      break;
    case 'stoneSkin':
      m.stoneSkin = BUFF_TIME.stoneSkin;
      break;
    default:
      openZone(w, m, spell.id);
  }
}

function act(m: Mage, input: Input, events: SimEvent[]): void {
  const data = ELEMENTS[m.element];
  if (input.dodge && !m.dodge && m.energy >= data.dodgeCost && !m.cast?.released) {
    const x = input.moveForward;
    const y = input.moveRight;
    const dir = add(scale(forward(m.yaw), x), right(m.yaw), y);
    const len = length(dir);
    // Sans direction : recul.
    m.dodge = { time: 0, dir: len > 0.2 ? scale(dir, 1 / len) : forward(m.yaw + Math.PI) };
    m.energy -= data.dodgeCost;
    m.cast = null;
    m.parry = null;
    events.push({ type: 'dodge', mage: m.id });
    return;
  }
  if (input.parry && m.parry === null && !m.dodge && !m.cast?.released && m.energy >= PARRY_COST) {
    m.parry = 0;
    m.energy -= PARRY_COST;
    m.cast = null;
    events.push({ type: 'parryStart', mage: m.id });
    return;
  }
  if (input.cast === null || !canCast(m, input.cast)) return;
  const spell = SPELLBOOK[m.element][input.cast];
  // Le coût est payé au départ : interrompre un sort le fait perdre.
  if (input.cast === 3) m.ultimate = 0;
  else m.energy -= spell.cost;
  m.cast = { spell: spell.id, slot: input.cast, time: 0, released: false };
  events.push({ type: 'windup', mage: m.id, spell: spell.id });
}

function move(m: Mage, input: Input): void {
  const free = !isHelpless(m);
  const len = Math.max(1, Math.hypot(input.moveForward, input.moveRight));
  let k = free ? 1 / len : 0;
  if (m.cast) k *= m.cast.slot === 3 ? 0.15 : 0.5;
  if (m.parry !== null) k *= 0.35;
  if (m.slow > 0) k *= 0.55;
  if (m.dodge) k = 0;
  m.moveForward = input.moveForward * k;
  m.moveRight = input.moveRight * k;
  const { speed, dodgeSpeed } = ELEMENTS[m.element];
  m.pos = add(m.pos, forward(m.yaw), m.moveForward * speed * STEP);
  m.pos = add(m.pos, right(m.yaw), m.moveRight * speed * STEP);
  if (m.dodge) {
    m.pos = add(m.pos, m.dodge.dir, dodgeSpeed * (1 - 0.6 * (m.dodge.time / DODGE_TIME)) * STEP);
    m.dodge.time += STEP;
    if (m.dodge.time >= DODGE_TIME) m.dodge = null;
  }
  m.pos = add(m.pos, m.push, STEP);
  m.push = scale(m.push, Math.exp(-5 * STEP));

  if (input.jump && free && m.pos.y === 0 && !m.cast) m.velocityY = JUMP_SPEED;
  m.velocityY -= GRAVITY * STEP;
  m.pos.y = Math.max(0, m.pos.y + m.velocityY * STEP);
  if (m.pos.y === 0) {
    m.velocityY = 0;
    m.launched = false;
  }
}

function collide(w: World, m: Mage): void {
  for (const wall of w.walls) {
    if (!insideWall(wall, m.pos, 0.35)) continue;
    // On ressort par la face la plus proche.
    const { x, z } = wallLocal(wall, m.pos);
    const out = WALL_SIZE.halfDepth + 0.36 - Math.abs(z);
    const side = WALL_SIZE.halfWidth + 0.36 - Math.abs(x);
    if (out <= side) m.pos = add(m.pos, forward(wall.yaw), z >= 0 ? out : -out);
    else m.pos = add(m.pos, right(wall.yaw), x >= 0 ? -side : side);
  }
  for (const o of w.mages) {
    if (o === m || !isUp(o) || !isUp(m) || Math.abs(o.pos.y - m.pos.y) > 1.5) continue;
    const d = flatDistance(m.pos, o.pos);
    if (d >= 0.8) continue;
    const dir = d > 0.01 ? scale(vec(m.pos.x - o.pos.x, 0, m.pos.z - o.pos.z), 1 / d) : vec(1);
    m.pos = add(m.pos, dir, m.kind === 'dummy' ? 0 : 0.8 - d);
  }
  const r = Math.hypot(m.pos.x, m.pos.z);
  if (r <= ARENA_RADIUS) return;
  m.pos.x *= ARENA_RADIUS / r;
  m.pos.z *= ARENA_RADIUS / r;
}

function tickStates(w: World, m: Mage, events: SimEvent[]): void {
  m.sinceHit += STEP;
  if (m.burn > 0) {
    const before = m.burn;
    m.burn = Math.max(0, m.burn - STEP);
    if (Math.floor(before / BURN_TICK) > Math.floor(m.burn / BURN_TICK)) {
      const by = foesOf(w, m.team)[0] ?? m;
      damage(w, by, m, 'fireball', BURN_DAMAGE, events, { dot: true });
    }
  }
  const states = [
    'slow',
    'freeze',
    'shock',
    'disoriented',
    'steady',
    'frostArmor',
    'stoneSkin',
    'guarded',
    'evasive',
  ] as const;
  for (const s of states) m[s] = Math.max(0, m[s] - STEP);
  // Les ultimes reculent la caméra, le temps du geste et de l'effet.
  const epic = m.cast?.slot === 3 || w.zones.some((z) => SPELLS[z.spell].slot === 3);
  m.zoom += ((epic ? 2.6 : 0) - m.zoom) * (1 - Math.exp(-3 * STEP));
}

function stepMage(w: World, m: Mage, input: Input, events: SimEvent[]): void {
  tickStates(w, m, events);
  if (!isUp(m)) {
    m.downTime += STEP;
    move(m, NEUTRAL);
    if (m.kind === 'dummy' && m.downTime > DUMMY_RESPAWN) {
      m.hp = m.maxHp;
      m.pos = { ...m.home };
      m.sinceHit = 99;
    }
    return;
  }
  if (m.freeze === 0) {
    m.yaw = input.yaw;
    m.pitch = clamp(input.pitch, -MAX_PITCH, MAX_PITCH);
  }
  const fighting = w.phase.name === 'fight';
  if (fighting) {
    m.energy = Math.min(MAX_ENERGY, m.energy + ENERGY_REGEN * STEP);
    if (w.mode === 'training' && m.id === 0) {
      m.energy = Math.min(MAX_ENERGY, m.energy + 25 * STEP);
      m.ultimate = Math.min(MAX_ULTIMATE, m.ultimate + 12 * STEP);
      m.hp = Math.min(m.maxHp, m.hp + 12 * STEP);
    }
  }
  if (m.parry !== null) {
    const before = m.parry;
    m.parry += STEP;
    const { parryWindow } = ELEMENTS[m.element];
    if (before < parryWindow && m.parry >= parryWindow)
      events.push({ type: 'parryMiss', mage: m.id });
    if (m.parry >= parryWindow + PARRY_RECOVERY) m.parry = null;
  }
  if (m.cast) {
    const spell = SPELLS[m.cast.spell];
    m.cast.time += STEP;
    if (!m.cast.released && m.cast.time >= spell.windup) {
      m.cast.released = true;
      release(w, m, spell, events);
    }
    if (m.cast && m.cast.time >= spell.windup + spell.recovery) m.cast = null;
  }
  if (fighting && !isHelpless(m)) act(m, input, events);
  move(m, fighting ? input : NEUTRAL);
  collide(w, m);
}

/** Mannequin 1 : vise le joueur et tire à intervalle régulier. Les autres attendent. */
function dummyInput(w: World, m: Mage): Input {
  const to = sub(w.mages[0].pos, m.pos);
  const input = { ...NEUTRAL, yaw: Math.atan2(to.x, to.z) };
  const shoot =
    Math.floor(w.time / DUMMY_SHOT_PERIOD) > Math.floor((w.time - STEP) / DUMMY_SHOT_PERIOD);
  if (m.id === 1 && shoot && isUp(w.mages[0])) input.cast = 0;
  return input;
}

function setPhase(
  w: World,
  name: World['phase']['name'],
  winner: 0 | 1 | null,
  events: SimEvent[],
): void {
  w.phase = { name, time: 0, winner };
  events.push({ type: 'round', state: name, winner });
}

function stepPhase(w: World, events: SimEvent[]): void {
  const { phase } = w;
  phase.time += STEP;
  if (w.mode === 'training') {
    const me = w.mages[0];
    if (!isUp(me) && me.downTime > DUMMY_RESPAWN) resetRound(w);
    return;
  }
  if (phase.name === 'intro' && phase.time >= INTRO_TIME) setPhase(w, 'fight', null, events);
  else if (phase.name === 'fight') {
    const [a, b] = w.mages;
    if (isUp(a) && isUp(b) && phase.time < ROUND_TIME) return;
    const score = (m: Mage) => m.hp / m.maxHp;
    const winner = score(a) === score(b) ? null : score(a) > score(b) ? 0 : 1;
    if (winner !== null) w.wins[winner]++;
    setPhase(w, 'end', winner, events);
  } else if (phase.name === 'end' && phase.time >= ROUND_END_TIME) {
    const champion = w.wins.findIndex((n) => n >= WINS_NEEDED);
    if (champion >= 0) return setPhase(w, 'match', champion as 0 | 1, events);
    w.round++;
    resetRound(w);
    setPhase(w, 'intro', null, events);
  }
}

/** `inputs[i]` commande w.mages[i] ; les mannequins se commandent seuls. */
export function stepWorld(w: World, inputs: Input[]): SimEvent[] {
  const events: SimEvent[] = [];
  w.time += STEP;
  for (const m of w.mages)
    stepMage(w, m, m.kind === 'dummy' ? dummyInput(w, m) : (inputs[m.id] ?? NEUTRAL), events);

  // Copies : un projectile ou une zone peut en créer d'autres pendant la boucle.
  const spent = new Set<object>();
  for (const p of [...w.projectiles]) if (!stepProjectile(w, p, events)) spent.add(p);
  for (const z of [...w.zones]) if (!stepZone(w, z, events)) spent.add(z);
  w.projectiles = w.projectiles.filter((p) => !spent.has(p));
  w.zones = w.zones.filter((z) => !spent.has(z));
  for (const wall of [...w.walls]) {
    wall.age += STEP;
    if (wall.age > WALLS[wall.spell].life) removeWall(w, wall, 'down', events);
  }
  for (const c of w.clouds) c.age += STEP;
  w.clouds = w.clouds.filter((c) => c.age < CLOUD_LIFE);
  stepPhase(w, events);
  return events;
}

/** Orientation qui place le réticule de `m` sur le point `p` (verrouillage et ordinateur). */
export function lookAt(m: Mage, p: Vec3): { yaw: number; pitch: number } {
  // La caméra est décalée vers la droite : on corrige l'angle en conséquence.
  const dx = p.x - m.pos.x;
  const dz = p.z - m.pos.z;
  const d = Math.max(0.9, Math.hypot(dx, dz));
  const side = 0.8 - m.zoom * 0.1;
  const yaw = Math.atan2(dx, dz) + Math.asin(Math.min(0.9, side / d));
  const eye = m.pos.y + 1.65 + m.zoom * 0.35;
  return { yaw, pitch: Math.atan2(p.y - eye, d) };
}
