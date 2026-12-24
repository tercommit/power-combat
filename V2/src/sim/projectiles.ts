import { insideWall } from './aim';
import {
  control,
  damage,
  directionTo,
  flatDistance,
  isParrying,
  isUntouchable,
  meltWall,
  react,
  removeWall,
  shove,
  succeedParry,
  touches,
} from './combat';
import { ELEMENTS } from './elements';
import { PROJECTILES, type ProjectileSpell, SPELLS } from './spells';
import { type Vec3, add, forward, length, normalize, scale, vec } from './vec';
import {
  ARENA_RADIUS,
  MAX_ENERGY,
  type Mage,
  type Projectile,
  STEP,
  type SimEvent,
  type Wall,
  type World,
  centerOf,
  foesOf,
} from './world';

/** Correction de trajectoire vers l'adversaire, en radians par seconde. */
const HOMING = 0.45;
const MAX_AGE = 2.2;

export function launch(
  w: World,
  by: Mage,
  spell: ProjectileSpell,
  pos: Vec3,
  dir: Vec3,
  power = 1,
): void {
  const vel = scale(normalize(dir), PROJECTILES[spell].speed);
  w.projectiles.push({
    id: w.nextId++,
    spell,
    owner: by.id,
    pos: { ...pos },
    vel,
    age: 0,
    power,
    bounces: 0,
  });
}

/** Renvoie un projectile vers celui qui l'a lancé, au profit de `by`. */
export function sendBack(w: World, p: Projectile, by: Mage, power: number): void {
  const sender = w.mages[p.owner];
  const speed = Math.min(45, length(p.vel) * 1.25);
  p.vel = scale(directionTo(p.pos, centerOf(sender)), speed);
  p.owner = by.id;
  p.power *= power;
  p.age = 0;
  p.bounces++;
}

function hitWall(w: World, p: Projectile, wall: Wall, events: SimEvent[]): void {
  const by = w.mages[p.owner];
  events.push({ type: 'impact', spell: p.spell, pos: { ...p.pos } });
  if (wall.spell === 'iceWall' && p.spell === 'fireball') return meltWall(w, wall, events);
  if (wall.spell === 'iceWall' && p.spell === 'rock') {
    shatterWall(w, wall, by, normalize(p.vel), events);
    return;
  }
  if (wall.spell === 'rampart' && p.spell === 'spark') {
    const owner = w.mages[wall.owner];
    owner.energy = Math.min(MAX_ENERGY, owner.energy + 12);
    react('absorb', p.pos, events);
    return;
  }
  wall.hp -= SPELLS[p.spell].damage * p.power;
  if (wall.hp <= 0) removeWall(w, wall, 'broken', events);
}

/** Le mur de glace explose en éclats qui partent dans `dir`, au profit de `by`. */
export function shatterWall(w: World, wall: Wall, by: Mage, dir: Vec3, events: SimEvent[]): void {
  removeWall(w, wall, 'broken', events);
  react('shatter', wall.pos, events);
  const yaw = Math.atan2(dir.x, dir.z);
  for (let i = -2; i <= 2; i++) {
    const start = add(add(wall.pos, vec(0, 1.2, 0)), forward(yaw + i * 0.35), 0.6);
    launch(w, by, 'shards', start, forward(yaw + i * 0.16));
  }
}

function applyHit(w: World, p: Projectile, victim: Mage, events: SimEvent[]): void {
  const by = w.mages[p.owner];
  const { spell, power } = p;
  damage(w, by, victim, spell, SPELLS[spell].damage * power, events, { pos: p.pos });
  if (spell === 'fireball') victim.burn = Math.max(victim.burn, 1.5);
  else if (spell === 'shards') victim.slow = 2;
  else if (spell === 'rock') shove(victim, add(p.pos, p.vel, -0.1), 6);
  else if (spell === 'airBlade') shove(victim, add(p.pos, p.vel, -0.1), 3);
  // Un sort renvoyé surprend son lanceur.
  if (p.bounces > 0) control(victim, 'shock', 0.35, events);
}

/** Avance un projectile ; renvoie false quand il disparaît. */
export function stepProjectile(w: World, p: Projectile, events: SimEvent[]): boolean {
  const { radius } = PROJECTILES[p.spell];
  p.age += STEP;
  const team = w.mages[p.owner].team;

  const foe = foesOf(w, team).sort(
    (a, b) => flatDistance(a.pos, p.pos) - flatDistance(b.pos, p.pos),
  )[0];
  if (foe) {
    const speed = length(p.vel);
    const now = scale(p.vel, 1 / speed);
    const want = directionTo(p.pos, centerOf(foe));
    if (now.x * want.x + now.y * want.y + now.z * want.z > 0.8)
      p.vel = scale(normalize(add(now, want, HOMING * STEP)), speed);
  }

  // Petits sous-pas : un tir rapide ne traverse ni cible ni mur.
  const substeps = Math.ceil((length(p.vel) * STEP) / 0.15);
  for (let i = 0; i < substeps; i++) {
    p.pos = add(p.pos, p.vel, STEP / substeps);
    const wall = w.walls.find(
      (o) => w.mages[o.owner].team !== team && insideWall(o, p.pos, radius * 0.7),
    );
    if (wall) {
      hitWall(w, p, wall, events);
      return false;
    }
    for (const z of w.zones) {
      if (z.spell !== 'tornado' || w.mages[z.owner].team === team) continue;
      if (flatDistance(z.pos, p.pos) > 1.2) continue;
      events.push({ type: 'impact', spell: p.spell, pos: { ...p.pos } });
      if (p.spell === 'fireball' && !z.fire) {
        z.fire = true;
        react('firestorm', z.pos, events);
      }
      return false;
    }
    for (const m of foesOf(w, team)) {
      if (!touches(m, p.pos, radius) || isUntouchable(m)) continue;
      if (isParrying(m)) {
        const by = w.mages[p.owner];
        succeedParry(m, by, true, events, p.pos);
        // Les éclats d'une même salve repartent tous ensemble.
        for (const o of w.projectiles)
          if (o.owner === by.id && (o === p || flatDistance(o.pos, m.pos) < 2.5))
            sendBack(w, o, m, ELEMENTS[m.element].reflectPower);
        return true;
      }
      applyHit(w, p, m, events);
      return false;
    }
    if (p.pos.y <= radius * 0.5 || Math.hypot(p.pos.x, p.pos.z) > ARENA_RADIUS + 5) {
      events.push({ type: 'impact', spell: p.spell, pos: { ...p.pos, y: Math.max(0, p.pos.y) } });
      return false;
    }
  }
  return p.age < MAX_AGE;
}
