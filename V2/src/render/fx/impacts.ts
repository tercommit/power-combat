/** Impacts propres à chaque élément, parades réussies et réactions entre les sorts. */
import * as THREE from 'three';
import type { ElementId, ReactionId } from '../../sim/elements';
import type { Fx } from './context';
import { Mark } from './decals';
import { EARTH_DUST, EARTH_MOTE, EARTH_SPARK } from './earth/styles';
import { FIRE_EMBER, FIRE_FLAME, FIRE_FLOAT, FIRE_SMOKE } from './fire';
import { Flare, flares } from './guard/flares';
import { ICE_FLAKE, ICE_GLINT, ICE_MIST } from './ice';
import { BOLT_GLOW, BOLT_MOTE, BOLT_SPARK } from './lightning';
import { Shape, type Style } from './particles';
import { COLOR, hdr, rand } from './shared';
import { WIND_DUST, WIND_MOTE, WIND_STREAK } from './wind/styles';

const FLASH: Record<ElementId, Style> = {
  fire: { shape: Shape.Glow, color: hdr('#ff7a22', 1), life: 0.22, size: [0.35, 0.7] },
  ice: { shape: Shape.Glow, color: hdr('#3aa8ff', 0.8), life: 0.25, size: [0.35, 0.7] },
  lightning: BOLT_GLOW,
  earth: { shape: Shape.Glow, color: hdr('#ff9a35', 0.8), life: 0.25, size: [0.4, 0.75] },
  wind: { shape: Shape.Glow, color: hdr('#5ff0c0', 0.6), life: 0.25, size: [0.3, 0.65] },
};
const GLINT: Record<ElementId, Style> = {
  fire: FIRE_FLOAT,
  ice: ICE_GLINT,
  lightning: BOLT_MOTE,
  earth: EARTH_MOTE,
  wind: WIND_MOTE,
};
/** Étincelle et matière de chaque élément, pour la garde et l'esquive. */
export const DODGE_STYLES: Record<ElementId, [Style, Style]> = {
  fire: [FIRE_EMBER, FIRE_FLAME],
  lightning: [BOLT_SPARK, BOLT_MOTE],
  ice: [ICE_FLAKE, ICE_MIST],
  earth: [EARTH_SPARK, EARTH_DUST],
  wind: [WIND_STREAK, WIND_DUST],
};
const STEAM: Style = {
  shape: Shape.Smoke,
  color: hdr('#c3d6e2', 0.5),
  opacity: 0.4,
  life: 1.6,
  size: [0.32, 1.0],
  gravity: -0.9,
  drag: 2.1,
};
/** Volutes proches du feu, teintées de chaud. */
const HOT_STEAM: Style = { ...STEAM, color: hdr('#ffb488', 0.75), life: 0.9, size: [0.25, 0.6] };
const BIG_FLAME: Style = {
  ...FIRE_FLAME,
  color: hdr('#ff5212', 0.75),
  life: 0.55,
  size: [0.3, 0.65],
  gravity: -2,
};
/** Couleurs des éclats : vives sans aveugler, même pour les teintes claires. */
const FLARE = Object.fromEntries(
  Object.entries(COLOR).map(([id, c]) => [
    id,
    c.clone().multiplyScalar(id === 'wind' || id === 'ice' ? 1.1 : 1.6),
  ]),
) as Record<ElementId, THREE.Color>;

const WHITE = hdr('#c9dcec', 0.35);
/** Plus sombre que l'éclat courant : cristaux et givre s'y ajoutent. */
const SHATTER = COLOR.ice.clone().multiplyScalar(0.55);
const WARM = hdr('#ffd0b0', 1);

/** Lueur et étincelles entre les mains au départ d'un sort. */
export function handFlash(fx: Fx, element: ElementId, hand: THREE.Vector3, power: number): void {
  fx.particles.burst(hand, FLASH[element], 1, 0);
  fx.particles.burst(hand, GLINT[element], Math.round(10 * power), 1.3 * power, 0.3, 0.12);
  flares.add(hand, Flare.Ring, 0.42 * power, 0.2, FLARE[element]);
  fx.lights.add(hand, COLOR[element], 4 * power, 0.35, 6);
}

export function impact(
  fx: Fx,
  element: ElementId,
  p: THREE.Vector3Like,
  dot: boolean,
  ko: boolean,
): void {
  const { particles, lights, decals } = fx;
  // Une seule échelle : discret pour les dégâts répétés, ample pour une mise au sol.
  const n = (count: number) => Math.max(1, Math.round(count * (ko ? 1.8 : dot ? 0.2 : 1)));
  const v = ko ? 1.35 : dot ? 0.6 : 1;
  if (element === 'fire') {
    particles.burst(p, FIRE_FLAME, n(7), 1.6 * v, 0.6, 0.3);
    particles.burst(p, FIRE_EMBER, n(20), 5 * v, 1.5, 0.2);
    if (!dot) particles.burst(p, FIRE_SMOKE, n(3), 0.9, 0.5, 0.3);
  } else if (element === 'ice') {
    particles.burst(p, ICE_FLAKE, n(16), 3.6 * v, 1, 0.2);
    particles.burst(p, ICE_GLINT, n(6), 1.8 * v, 0.3, 0.4);
    if (!dot) fx.ice.burst(p, n(6), 3 * v, 1.5, 0.08);
  } else if (element === 'lightning') {
    particles.burst(p, BOLT_SPARK, n(18), 6 * v, 1, 0.15);
    particles.burst(p, BOLT_MOTE, n(5), 1.6 * v, 0.4, 0.4);
  } else if (element === 'earth') {
    particles.burst(p, EARTH_SPARK, n(14), 4.6 * v, 2, 0.2);
    particles.burst(p, EARTH_DUST, n(3), 1.8 * v, 0.5, 0.35);
    if (!dot) fx.rocks.burst(p, n(7), 3.2 * v, 2.6, 0.13);
  } else {
    particles.burst(p, WIND_STREAK, n(20), 5.6 * v, 0.5, 0.2);
    particles.burst(p, WIND_MOTE, n(6), 1.6 * v, 0.5, 0.3);
    if (!dot) particles.burst(p, WIND_DUST, n(3), 1.2, 0.4, 0.2);
  }
  if (dot && !ko) return;

  const first = flares.crowd(p) < 2;
  // Le poids du coup : étoile brève, onde, poussière chassée du sol et secousse.
  const color = FLARE[element];
  flares.add(p, element === 'wind' ? Flare.Cut : Flare.Star, ko ? 1.5 : 0.95, 0.24, color);
  flares.add(p, Flare.Ring, ko ? 1.9 : 1.05, ko ? 0.5 : 0.34, color, 0.03);
  if (first || ko) particles.burst(p, FLASH[element], 1, 0);
  if (p.y < 2)
    particles.ring({ x: p.x, y: 0, z: p.z }, WIND_DUST, ko ? 12 : 6, 0.3, ko ? 3.4 : 2.2, 0.15);
  // Au-dessus du point touché : collée au corps, la lueur le rendrait tout blanc.
  if (first || ko)
    lights.add({ x: p.x, y: p.y + 0.9, z: p.z }, COLOR[element], ko ? 16 : 9, ko ? 0.55 : 0.35, 7);
  fx.shake(ko ? 0.09 : 0.04);
  if (!ko) return;
  decals.add(p.x, p.z, Mark.Shock, 3, 0.65, COLOR[element]);
  particles.burst(p, GLINT[element], 14, 2.2, 1.2, 0.4);
}

/**
 * Parade réussie en `p`, vers l'attaquant (`dir`). Renvoi : grande onde et gerbe dirigées
 * vers lui. Sinon : choc sourd qui se propage au sol jusqu'à lui.
 */
export function parryBurst(
  fx: Fx,
  element: ElementId,
  p: THREE.Vector3Like,
  dir: THREE.Vector3Like,
  reflected: boolean,
): void {
  const { particles, lights, decals, shake } = fx;
  const color = FLARE[element];
  const [spark] = DODGE_STYLES[element];
  flares.add(p, Flare.Star, 1.4, 0.3, color);
  flares.add(p, Flare.Ring, 2, 0.45, color, 0, dir);
  // Gerbe : en cône serré quand le sort repart, en couronne quand c'est un choc.
  const count = reflected ? 34 : 24;
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const out = reflected ? rand(0.2, 2.4) : rand(3, 5.5);
    const ahead = reflected ? rand(7, 15) : rand(0.5, 3);
    // Repère perpendiculaire à dir : (dir.z, 0, -dir.x) et la verticale.
    const side = Math.cos(a) * out;
    particles.emit(
      p.x + dir.z * side * 0.08,
      p.y + Math.sin(a) * out * 0.08,
      p.z - dir.x * side * 0.08,
      dir.x * ahead + dir.z * side,
      Math.sin(a) * out + 0.6,
      dir.z * ahead - dir.x * side,
      i % 4 ? spark : GLINT[element],
    );
  }
  if (reflected) {
    // Deux ondes qui filent dans l'axe du renvoi.
    for (const [i, far] of [0.9, 1.9].entries())
      flares.add(
        { x: p.x + dir.x * far, y: p.y, z: p.z + dir.z * far },
        Flare.Ring,
        1.3 - i * 0.4,
        0.32,
        color,
        0.05 + i * 0.05,
        dir,
      );
  } else {
    flares.add(p, Flare.Ring, 1.4, 0.5, WHITE, 0.07);
    decals.add(p.x, p.z, Mark.Shock, 3.6, 0.55, COLOR[element]);
    particles.ring({ x: p.x, y: 0, z: p.z }, WIND_DUST, 14, 0.5, 4, 0.25);
  }
  lights.add(p, COLOR[element], 13, 0.45, 9);
  shake(0.075);
}

/** Rencontre entre deux sorts. */
export function reactionBurst(fx: Fx, reaction: ReactionId, p: THREE.Vector3Like): void {
  REACTION_BURSTS[reaction](fx, p, { x: p.x, y: 0, z: p.z });
}

const REACTION_BURSTS: Record<
  ReactionId,
  (fx: Fx, p: THREE.Vector3Like, ground: THREE.Vector3Like) => void
> = {
  shatter: (fx, p, ground) => {
    const { particles, lights, decals, shake } = fx;
    const middle = { x: p.x, y: 1.2, z: p.z };
    fx.ice.burst(middle, 46, 5.2, 2.8, 0.18, 0.9);
    particles.burst(middle, ICE_FLAKE, 36, 7, 1.5, 0.8);
    particles.burst(middle, ICE_GLINT, 9, 3.2, 0.8, 1);
    particles.ring(ground, ICE_MIST, 14, 0.5, 3.4, 0.5, 0.4);
    flares.add(middle, Flare.Star, 2, 0.3, SHATTER);
    flares.add(middle, Flare.Ring, 3, 0.55, SHATTER, 0.04);
    decals.add(p.x, p.z, Mark.Shock, 4.4, 0.7, COLOR.ice);
    decals.add(p.x, p.z, Mark.Frost, 2.3, 4, COLOR.ice);
    lights.add(middle, COLOR.ice, 7, 0.7, 11);
    shake(0.1);
  },

  // Le nuage durable est dessiné par Clouds ; ici, le souffle de la rencontre.
  steam: (fx, p, ground) => {
    const { particles, lights, decals, shake } = fx;
    const middle = { x: p.x, y: 1, z: p.z };
    particles.burst(middle, STEAM, 12, 3.6, 1.6, 0.6);
    particles.ring(ground, STEAM, 16, 0.6, 5, 0.4, 0.35);
    particles.burst(middle, HOT_STEAM, 10, 2.2, 1.6, 0.5);
    // Jets de vapeur sous pression.
    for (let i = 0; i < 5; i++) {
      const a = i * 1.257 + rand(-0.3, 0.3);
      for (let j = 0; j < 5; j++) {
        const v = 2.5 + j * 1.6;
        const [x, z] = [Math.cos(a) * v, Math.sin(a) * v];
        particles.emit(p.x, 0.7, p.z, x, v * 0.55, z, j % 2 ? STEAM : HOT_STEAM, 0, 0.6 + j * 0.1);
      }
    }
    particles.burst(middle, ICE_FLAKE, 24, 5, 1.5, 0.6);
    particles.burst(middle, FIRE_EMBER, 22, 5, 2, 0.5);
    fx.ice.burst(middle, 16, 3.5, 2.5, 0.12, 0.8);
    flares.add(middle, Flare.Ring, 3.2, 0.6, WHITE);
    decals.add(p.x, p.z, Mark.Shock, 4.6, 0.8, WHITE);
    lights.add(middle, WARM, 20, 0.8, 10);
    shake(0.06);
  },

  firestorm: (fx, p, ground) => {
    const { particles, lights, decals, shake } = fx;
    // Le feu grimpe en hélice autour de la tornade.
    for (let i = 0; i < 44; i++) {
      const k = i / 44;
      const a = k * Math.PI * 7;
      const r = 0.6 + k * 1.2;
      const x = Math.cos(a);
      const z = Math.sin(a);
      particles.emit(
        p.x + x * r,
        0.2 + k * 3.8,
        p.z + z * r,
        z * 3 - x * 0.8,
        1.2,
        -x * 3 - z * 0.8,
        BIG_FLAME,
        k * 0.4,
      );
    }
    particles.ring(ground, BIG_FLAME, 26, 0.8, 5, 0.3, 0.3);
    particles.ring(ground, FIRE_EMBER, 46, 0.8, 6, 4.5, 0.4);
    particles.ring(ground, FIRE_FLOAT, 24, 1.4, 1.5, 2, 0.4);
    flares.add({ x: p.x, y: 1.6, z: p.z }, Flare.Ring, 3.4, 0.6, FLARE.fire);
    decals.add(p.x, p.z, Mark.Shock, 4.8, 0.75, COLOR.fire);
    decals.add(p.x, p.z, Mark.Scorch, 2.6, 5, COLOR.fire);
    lights.add({ x: p.x, y: 1.5, z: p.z }, COLOR.fire, 20, 0.9, 12);
    shake(0.08);
  },

  // La foudre se vide dans la pierre : tout converge vers le rempart.
  absorb: (fx, p) => {
    const { particles, lights } = fx;
    // Plusieurs éclairs d'affilée : un seul grand effet, sinon tout devient blanc.
    if (flares.crowd(p) > 1) return;
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2;
      const c = rand(-0.8, 1);
      const s = Math.sqrt(1 - c * c);
      const r = rand(1, 1.9);
      const v = -r / 0.32;
      const [x, z] = [Math.cos(a) * s, Math.sin(a) * s];
      const style = i % 3 ? CONVERGE : CONVERGE_AMBER;
      particles.emit(p.x + x * r, p.y + c * r, p.z + z * r, x * v, c * v, z * v, style, i * 0.006);
    }
    flares.add(p, Flare.Gather, 1.9, 0.4, FLARE.lightning);
    flares.add(p, Flare.Gather, 1.5, 0.4, FLARE.earth, 0.12);
    flares.add(p, Flare.Star, 0.9, 0.3, FLARE.earth, 0.36);
    particles.burst(p, EARTH_MOTE, 12, 1.4, 0.8, 0.5, 0.3);
    lights.add(p, COLOR.earth, 6, 0.7, 8);
  },

  // Le souffle retourne le projectile : entailles croisées et anneaux d'air.
  deflect: (fx, p) => {
    const { particles, lights, shake } = fx;
    flares.add(p, Flare.Cut, 1.7, 0.36, FLARE.wind);
    flares.add(p, Flare.Cut, 1.4, 0.36, FLARE.wind, 0.05);
    flares.add(p, Flare.Ring, 1.8, 0.45, FLARE.wind);
    flares.add(p, Flare.Star, 1.1, 0.28, FLARE.wind);
    // Tourbillon : les filets partent en tournant autour du point de renvoi.
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const [x, z] = [Math.cos(a), Math.sin(a)];
      const y = rand(-0.5, 0.5);
      particles.emit(
        p.x + x * 0.5,
        p.y + y,
        p.z + z * 0.5,
        z * 6 + x * 2,
        y * 2,
        z * 2 - x * 6,
        WIND_STREAK,
      );
    }
    particles.burst(p, WIND_MOTE, 12, 2.4, 0.4, 0.3);
    lights.add(p, COLOR.wind, 9, 0.5, 8);
    shake(0.05);
  },
};

const CONVERGE: Style = {
  shape: Shape.Spark,
  color: hdr('#b79cff', 4),
  life: 0.36,
  size: [0.02, 0.012],
  stretch: 0.05,
};
const CONVERGE_AMBER: Style = { ...CONVERGE, color: hdr('#ffb648', 4) };
