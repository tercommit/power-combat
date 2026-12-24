/** Sorts qui occupent le terrain : vagues, piliers, orbes, tornades et ultimes. */
import { aimPoint, castOrigin, flatAim, wallBetween, wallLocal } from './aim';
import {
  control,
  damage,
  flatDistance,
  isUntouchable,
  meltWall,
  react,
  removeWall,
  shove,
  strike,
} from './combat';
import { sendBack, shatterWall } from './projectiles';
import {
  COLOSSUS_SLAMS,
  COLOSSUS_WARNING,
  SPELLS,
  WALL_SIZE,
  ZONES,
  type ZoneSpell,
} from './spells';
import { type Vec3, add, forward, scale, vec } from './vec';
import {
  ARENA_RADIUS,
  MAX_ENERGY,
  type Mage,
  STEP,
  type SimEvent,
  type World,
  type Zone,
  centerOf,
  foesOf,
  isUp,
} from './world';

const ground = (p: Vec3): Vec3 => vec(p.x, 0, p.z);

function clampToArena(p: Vec3): void {
  const r = Math.hypot(p.x, p.z);
  if (r <= ARENA_RADIUS) return;
  p.x *= ARENA_RADIUS / r;
  p.z *= ARENA_RADIUS / r;
}

export function openZone(w: World, by: Mage, spell: ZoneSpell): void {
  const dir = flatAim(w, by);
  const yaw = Math.atan2(dir.x, dir.z);
  const { point, target } = aimPoint(w, by);
  const aimed = ground(target ? target.pos : point);
  clampToArena(aimed);
  let pos = add(ground(by.pos), dir, 1);
  let speed = 0;
  if (spell === 'flameWave') speed = 11;
  else if (spell === 'stormOrb') {
    pos = add(castOrigin(by), dir, 0.4);
    pos.y = 1.3;
    speed = 3;
  } else if (spell === 'tornado') speed = 4.5;
  else if (spell === 'phoenix') {
    pos = add(ground(by.pos), dir, -3);
    speed = 14;
  } else if (spell === 'lavaPillar' || spell === 'dragon' || spell === 'hurricane') pos = aimed;
  else if (spell === 'blizzard') pos = ground(by.pos);
  else if (spell === 'colossus') pos = add(ground(by.pos), dir, -1.2);

  if (spell === 'blizzard' || spell === 'colossus') by.guarded = ZONES[spell].life;
  if (spell === 'hurricane') by.evasive = 3;
  w.zones.push({
    id: w.nextId++,
    spell,
    owner: by.id,
    pos,
    vel: scale(dir, speed),
    yaw,
    age: 0,
    struck: [],
    fire: false,
    mark: null,
  });
}

interface Context {
  w: World;
  z: Zone;
  by: Mage;
  events: SimEvent[];
  /** Vrai une seule fois, au pas où l'âge de la zone franchit `t`. */
  at: (t: number) => boolean;
  /** Vrai toutes les `period` secondes. */
  every: (period: number) => boolean;
}

/** Frappe chaque adversaire au plus une fois. */
function strikeOnce({ w, z, by, events }: Context, foe: Mage, after?: () => void): void {
  if (z.struck.includes(foe.id)) return;
  z.struck.push(foe.id);
  if (strike(w, by, foe, z.spell, SPELLS[z.spell].damage, events) === 'hit') after?.();
}

function erupt({ z, events }: Context, pos: Vec3): void {
  events.push({ type: 'erupt', spell: z.spell, zone: z.id, by: z.owner, pos: { ...pos } });
}

/** Le front d'une vague a-t-il rencontré ce point ? */
function inFront(z: Zone, p: Vec3, halfDepth: number): boolean {
  const f = forward(z.yaw);
  const dx = p.x - z.pos.x;
  const dz = p.z - z.pos.z;
  const across = Math.abs(dx * f.z - dz * f.x);
  return Math.abs(dx * f.x + dz * f.z) < halfDepth && across < ZONES[z.spell].radius + 0.35;
}

function zap(c: Context, from: Vec3, foe: Mage, spell: 'chain' | 'stormOrb'): void {
  const { w, by, events, z } = c;
  const points = [from, centerOf(foe)];
  const wall = wallBetween(w, by.team, from, points[1]);
  if (wall) {
    points[1] = add(wall.pos, vec(0, 1.3, 0));
    if (wall.spell === 'rampart') {
      const owner = w.mages[wall.owner];
      owner.energy = Math.min(MAX_ENERGY, owner.energy + 8);
      react('absorb', points[1], events);
    } else {
      wall.hp -= 20;
      if (wall.hp <= 0) removeWall(w, wall, 'broken', events);
    }
  }
  events.push({ type: 'bolt', spell, by: by.id, points, fromHand: spell === 'chain' });
  if (wall) return;
  const amount = SPELLS[spell].damage;
  if (spell === 'stormOrb') {
    if (!isUntouchable(foe)) damage(w, by, foe, spell, amount, events, { dot: true });
    return;
  }
  // Paré ou esquivé : la suite de la chaîne est perdue.
  if (strike(w, by, foe, spell, amount, events) !== 'hit') z.age = ZONES.chain.life;
  else {
    // À l'entraînement, l'éclair saute aussi sur les mannequins voisins.
    for (const other of foesOf(w, by.team))
      if (other !== foe && flatDistance(other.pos, foe.pos) < 6) {
        points.push(centerOf(other));
        damage(w, by, other, spell, amount * 0.7, events);
      }
  }
}

function pull(m: Mage, to: Vec3, speed: number, lift: number): void {
  if (isUntouchable(m) || m.stoneSkin > 0 || m.freeze > 0) return;
  const d = flatDistance(m.pos, to);
  if (d > 0.5 && m.kind === 'mage') {
    m.pos.x += ((to.x - m.pos.x) / d) * speed * STEP;
    m.pos.z += ((to.z - m.pos.z) / d) * speed * STEP;
  }
  if (lift > 0 && m.pos.y < lift) {
    m.velocityY = Math.max(m.velocityY, 2);
    m.launched = true;
    m.cast = null;
  }
}

const BEHAVIOURS: Record<ZoneSpell, (c: Context) => void> = {
  flameWave: (c) => {
    const { w, z, by, events } = c;
    for (const wall of w.walls) {
      if (w.mages[wall.owner].team === by.team) continue;
      const { x, z: depth } = wallLocal(wall, z.pos);
      if (Math.abs(x) > WALL_SIZE.halfWidth + 1 || Math.abs(depth) > 0.5) continue;
      if (wall.spell === 'iceWall') meltWall(w, wall, events);
      else {
        wall.hp -= 40;
        if (wall.hp <= 0) removeWall(w, wall, 'broken', events);
      }
      z.age = ZONES.flameWave.life;
      return;
    }
    for (const o of w.zones)
      if (o.spell === 'tornado' && !o.fire && flatDistance(o.pos, z.pos) < 2.2) {
        o.fire = true;
        react('firestorm', o.pos, events);
      }
    for (const foe of foesOf(w, by.team))
      if (foe.pos.y < 0.7 && inFront(z, foe.pos, 0.6)) strikeOnce(c, foe, () => (foe.burn = 2.5));
  },

  lavaPillar: (c) => {
    if (!c.at(ZONES.lavaPillar.delay)) return;
    erupt(c, c.z.pos);
    for (const foe of foesOf(c.w, c.by.team))
      if (flatDistance(foe.pos, c.z.pos) < ZONES.lavaPillar.radius + 0.3)
        strikeOnce(c, foe, () => {
          foe.burn = 3;
          shove(foe, c.z.pos, 2, 6.5);
        });
    for (const wall of [...c.w.walls])
      if (wall.spell === 'iceWall' && flatDistance(wall.pos, c.z.pos) < 2.4)
        meltWall(c.w, wall, c.events);
  },

  phoenix: (c) => {
    const { w, z, by, events } = c;
    for (const wall of [...w.walls])
      if (w.mages[wall.owner].team !== by.team && flatDistance(wall.pos, z.pos) < 2.6) {
        if (wall.spell === 'iceWall') meltWall(w, wall, events);
        else removeWall(w, wall, 'broken', events);
      }
    for (const foe of foesOf(w, by.team))
      if (inFront(z, foe.pos, 1.3))
        strikeOnce(c, foe, () => {
          foe.burn = 4;
          shove(foe, z.pos, 7, 5);
        });
  },

  chain: (c) => {
    if (!c.at(STEP) && !c.at(0.19) && !c.at(0.37)) return;
    const from = castOrigin(c.by);
    const { point, target } = aimPoint(c.w, c.by);
    if (target && flatDistance(target.pos, c.by.pos) < ZONES.chain.radius)
      zap(c, from, target, 'chain');
    else
      c.events.push({
        type: 'bolt',
        spell: 'chain',
        by: c.by.id,
        points: [from, point],
        fromHand: true,
      });
  },

  stormOrb: (c) => {
    if (!c.every(0.55)) return;
    for (const foe of foesOf(c.w, c.by.team))
      if (flatDistance(foe.pos, c.z.pos) < ZONES.stormOrb.radius)
        zap(c, { ...c.z.pos }, foe, 'stormOrb');
  },

  dragon: (c) => {
    const { w, z, by } = c;
    const { delay, radius } = ZONES.dragon;
    // Suit l'adversaire, puis se fixe juste avant la frappe.
    if (z.age < delay - 0.4) {
      const foe = foesOf(w, by.team).sort(
        (a, b) => flatDistance(a.pos, z.pos) - flatDistance(b.pos, z.pos),
      )[0];
      if (foe) z.pos = add(z.pos, add(ground(foe.pos), z.pos, -1), Math.min(1, 6 * STEP));
    }
    if (!c.at(delay)) return;
    erupt(c, z.pos);
    for (const foe of foesOf(w, by.team))
      if (flatDistance(foe.pos, z.pos) < radius)
        strikeOnce(c, foe, () => {
          control(foe, 'shock', 1, c.events);
        });
    for (const wall of [...w.walls])
      if (flatDistance(wall.pos, z.pos) < radius) removeWall(w, wall, 'broken', c.events);
  },

  blizzard: (c) => {
    const { w, z, by, events } = c;
    z.pos = ground(by.pos);
    const { radius } = ZONES.blizzard;
    const inside = foesOf(w, by.team).filter((f) => flatDistance(f.pos, z.pos) < radius);
    for (const foe of inside) if (!isUntouchable(foe)) foe.slow = Math.max(foe.slow, 0.5);
    if (c.every(0.5))
      for (const foe of inside)
        if (!isUntouchable(foe)) damage(w, by, foe, 'blizzard', 5, events, { dot: true });
    if (z.age < ZONES.blizzard.life - STEP * 1.5 || z.struck.includes(-1)) return;
    z.struck.push(-1);
    erupt(c, z.pos);
    for (const foe of inside) strikeOnce(c, foe, () => control(foe, 'freeze', 1.8, events));
  },

  colossus: (c) => {
    const { w, z, by } = c;
    z.pos = add(ground(by.pos), forward(by.yaw), -1.2);
    z.yaw = by.yaw;
    for (const slam of COLOSSUS_SLAMS) {
      if (c.at(slam - COLOSSUS_WARNING)) {
        const foe = foesOf(w, by.team).sort(
          (a, b) => flatDistance(a.pos, by.pos) - flatDistance(b.pos, by.pos),
        )[0];
        z.mark = foe ? ground(foe.pos) : add(ground(by.pos), forward(by.yaw), 5);
      }
      if (!c.at(slam) || !z.mark) continue;
      const { mark } = z;
      erupt(c, mark);
      z.struck = [];
      for (const foe of foesOf(w, by.team))
        if (flatDistance(foe.pos, mark) < ZONES.colossus.radius + 0.3)
          strikeOnce(c, foe, () => shove(foe, by.pos, 4, 5));
      z.mark = null;
    }
  },

  gust: (c) => {
    const { w, z, by, events } = c;
    const f = forward(z.yaw);
    const inCone = (p: Vec3) => {
      const dx = p.x - by.pos.x;
      const dz = p.z - by.pos.z;
      const d = Math.hypot(dx, dz);
      return d < 0.8 || (d < ZONES.gust.radius && (dx * f.x + dz * f.z) / d > 0.78);
    };
    for (const p of w.projectiles)
      if (w.mages[p.owner].team !== by.team && inCone(p.pos)) {
        sendBack(w, p, by, 1.2);
        react('deflect', p.pos, events);
      }
    for (const wall of [...w.walls])
      if (wall.spell === 'iceWall' && w.mages[wall.owner].team !== by.team && inCone(wall.pos))
        shatterWall(w, wall, by, f, events);
    for (const foe of foesOf(w, by.team))
      if (inCone(foe.pos) && !wallBetween(w, by.team, centerOf(by), centerOf(foe)))
        strikeOnce(c, foe, () => shove(foe, by.pos, 13));
  },

  tornado: (c) => {
    const { w, z, by, events } = c;
    const victims = z.fire ? w.mages.filter(isUp) : foesOf(w, by.team);
    for (const m of victims) {
      if (flatDistance(m.pos, z.pos) > ZONES.tornado.radius) continue;
      pull(m, z.pos, 3, 0);
      if (!z.fire && m.burn > 0) {
        z.fire = true;
        react('firestorm', z.pos, events);
      }
      if (!c.every(0.45) || isUntouchable(m)) continue;
      damage(w, by, m, 'tornado', SPELLS.tornado.damage * (z.fire ? 1.4 : 1), events, {
        dot: true,
      });
      if (z.fire) m.burn = Math.max(m.burn, 1.5);
    }
  },

  hurricane: (c) => {
    const { w, z, by, events } = c;
    const { delay, life, radius } = ZONES.hurricane;
    const foes = foesOf(w, by.team);
    const near = foes.sort((a, b) => flatDistance(a.pos, z.pos) - flatDistance(b.pos, z.pos))[0];
    if (near) {
      const d = flatDistance(near.pos, z.pos);
      if (d > 0.1)
        z.pos = add(z.pos, add(ground(near.pos), z.pos, -1), Math.min(1, (3 * STEP) / d));
    }
    if (z.age < delay) return;
    if (c.at(delay)) erupt(c, z.pos);
    for (const foe of foes) {
      if (flatDistance(foe.pos, z.pos) > radius) continue;
      pull(foe, z.pos, 5, foe.steady > 0 ? 0 : 2.4);
      if (c.every(0.35) && !isUntouchable(foe))
        damage(w, by, foe, 'hurricane', SPELLS.hurricane.damage, events, { dot: true });
      if (c.at(life - STEP * 2)) shove(foe, z.pos, 9, 4);
    }
  },
};

export function stepZone(w: World, z: Zone, events: SimEvent[]): boolean {
  const before = z.age;
  z.age += STEP;
  z.pos = add(z.pos, z.vel, STEP);
  if (z.spell === 'tornado' || z.spell === 'stormOrb') clampToArena(z.pos);
  BEHAVIOURS[z.spell]({
    w,
    z,
    by: w.mages[z.owner],
    events,
    at: (t) => before < t && z.age >= t,
    every: (period) => Math.floor(z.age / period) > Math.floor(before / period),
  });
  return z.age < ZONES[z.spell].life;
}
