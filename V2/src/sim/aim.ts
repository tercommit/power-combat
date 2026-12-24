/** Caméra du joueur, visée et cible la plus proche du réticule. */
import { WALL_SIZE } from './spells';
import { type Vec3, add, forward, length, normalize, right, scale, sub, vec } from './vec';
import { type Mage, type Wall, type World, centerOf, foesOf } from './world';

const AIM_RANGE = 45;
/** Aide à la visée : écart angulaire toléré autour de l'adversaire, en radians. */
const ASSIST = 0.13;

/** Caméra par-dessus l'épaule droite. Dans la simulation car la visée en dépend. */
export function cameraRig(m: Mage): { pos: Vec3; dir: Vec3; distance: number } {
  const dir = forward(m.yaw, m.pitch);
  const shoulder = add(
    add(m.pos, vec(0, 1.65 + m.zoom * 0.35, 0)),
    right(m.yaw),
    0.8 - m.zoom * 0.1,
  );
  let distance = 3.2 + m.zoom;
  // En visant vers le haut, on rapproche la caméra plutôt que de passer sous le sol.
  if (dir.y > 0) distance = Math.min(distance, (shoulder.y - 0.25) / dir.y);
  return { pos: add(shoulder, dir, -distance), dir, distance };
}

/** Point visé, attiré vers l'adversaire si le réticule en est proche. */
export function aimPoint(w: World, m: Mage): { point: Vec3; target: Mage | null } {
  const { pos, dir, distance } = cameraRig(m);
  let target: Mage | null = null;
  let best = 0;
  for (const foe of foesOf(w, m.team)) {
    const to = sub(centerOf(foe), pos);
    const d = length(to);
    if (d < distance * 0.6) continue;
    const cos = (to.x * dir.x + to.y * dir.y + to.z * dir.z) / d;
    // Tolérance élargie de près, où la cible occupe plus de place à l'écran.
    if (cos < Math.cos(ASSIST + 0.5 / d) || cos < best) continue;
    best = cos;
    target = foe;
  }
  if (target) return { point: centerOf(target), target };
  const reach = dir.y < 0 ? Math.min(AIM_RANGE, pos.y / -dir.y) : AIM_RANGE;
  return { point: add(pos, dir, reach), target: null };
}

/** Point de départ des sorts, devant les mains. */
export const castOrigin = (m: Mage): Vec3 =>
  add(add(m.pos, vec(0, 1.35, 0)), forward(m.yaw, m.pitch * 0.5), 0.6);

/** Direction horizontale du mage vers le point visé. */
export function flatAim(w: World, m: Mage): Vec3 {
  const d = sub(aimPoint(w, m).point, m.pos);
  return Math.hypot(d.x, d.z) < 0.3 ? forward(m.yaw) : normalize(vec(d.x, 0, d.z));
}

/** Coordonnées d'un point dans le repère d'un mur (x = largeur, z = vers l'avant). */
export function wallLocal(wall: Wall, p: Vec3): { x: number; z: number } {
  const dx = p.x - wall.pos.x;
  const dz = p.z - wall.pos.z;
  const s = Math.sin(wall.yaw);
  const c = Math.cos(wall.yaw);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

export function insideWall(wall: Wall, p: Vec3, radius: number): boolean {
  if (p.y > WALL_SIZE.height + radius) return false;
  const { x, z } = wallLocal(wall, p);
  return Math.abs(x) < WALL_SIZE.halfWidth + radius && Math.abs(z) < WALL_SIZE.halfDepth + radius;
}

/** Premier mur adverse entre deux points, ou null. */
export function wallBetween(w: World, team: 0 | 1, from: Vec3, to: Vec3): Wall | null {
  const d = sub(to, from);
  const steps = Math.ceil(length(d) / 0.2);
  for (let i = 0; i <= steps; i++) {
    const p = add(from, scale(d, i / steps));
    const wall = w.walls.find((o) => w.mages[o.owner].team !== team && insideWall(o, p, 0));
    if (wall) return wall;
  }
  return null;
}
