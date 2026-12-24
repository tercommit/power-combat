/** Impacts propres à chaque élément, et explosions des trois combos. */
import type * as THREE from 'three';
import type { ElementId, ReactionId } from '../../sim/elements';
import type { Fx } from './context';
import { Mark } from './decals';
import { EARTH_DUST, EARTH_SPARK } from './earth';
import { FIRE_EMBER, FIRE_FLAME, FIRE_FLOAT, FIRE_SMOKE } from './fire';
import { ICE_FLAKE, ICE_GLINT, ICE_MIST } from './ice';
import { BOLT_GLOW, BOLT_MOTE, BOLT_SPARK } from './lightning';
import { Shape, type Style } from './particles';
import { COLOR, hdr } from './shared';
import { WIND_DUST, WIND_MOTE, WIND_STREAK } from './wind';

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
  earth: { ...FIRE_FLOAT, color: hdr('#ffb648', 4) },
  wind: WIND_MOTE,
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
const HOT_STEAM: Style = { ...STEAM, color: hdr('#ffb488', 0.75), life: 1.1, size: [0.3, 0.8] };
const BIG_FLAME: Style = {
  ...FIRE_FLAME,
  color: hdr('#ff5212', 0.75),
  life: 0.55,
  size: [0.3, 0.65],
  gravity: -2,
};

/** Lueur et étincelles sur la main (départ d'un sort, arme prête, arme dissipée). */
export function handFlash(fx: Fx, element: ElementId, hand: THREE.Vector3, power: number): void {
  fx.particles.burst(hand, FLASH[element], 1, 0);
  fx.particles.burst(hand, GLINT[element], Math.round(10 * power), 1.3 * power, 0.3, 0.12);
  fx.lights.add(hand, COLOR[element], 4 * power, 0.35, 6);
}

/** L'arme se défait en poussière lumineuse le long de l'avant-bras. */
export function dissolve(fx: Fx, element: ElementId, hand: THREE.Vector3): void {
  fx.particles.burst(hand, GLINT[element], 26, 0.7, 0.7, 0.55);
  fx.particles.burst(hand, FLASH[element], 1, 0);
  fx.lights.add(hand, COLOR[element], 4, 0.6, 6);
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
  if (!dot || ko) particles.burst(p, FLASH[element], 1, 0);
  if (element === 'fire') {
    particles.burst(p, FIRE_FLAME, n(6), 1.3 * v, 0.6, 0.3);
    particles.burst(p, FIRE_EMBER, n(18), 4 * v, 1.5, 0.2);
    if (!dot) particles.burst(p, FIRE_SMOKE, n(2), 0.6, 0.5, 0.2);
  } else if (element === 'ice') {
    particles.burst(p, ICE_FLAKE, n(16), 3 * v, 1, 0.2);
    particles.burst(p, ICE_GLINT, n(6), 1.6 * v, 0.3, 0.4);
    if (!dot) fx.ice.burst(p, n(5), 2.4 * v, 1.5, 0.07);
  } else if (element === 'lightning') {
    particles.burst(p, BOLT_SPARK, n(14), 4.5 * v, 1, 0.15);
    particles.burst(p, BOLT_MOTE, n(5), 1.4 * v, 0.4, 0.4);
  } else if (element === 'earth') {
    particles.burst(p, EARTH_SPARK, n(12), 4 * v, 2, 0.2);
    particles.burst(p, EARTH_DUST, n(4), 1.4 * v, 0.5, 0.3);
    if (!dot) fx.rocks.burst(p, n(7), 2.6 * v, 2.6, 0.11);
  } else {
    particles.burst(p, WIND_STREAK, n(16), 4.2 * v, 0.5, 0.2);
    particles.burst(p, WIND_MOTE, n(6), 1.4 * v, 0.5, 0.3);
    if (!dot) particles.burst(p, WIND_DUST, n(3), 1, 0.4, 0.2);
  }
  if (!dot || ko) lights.add(p, COLOR[element], ko ? 22 : 9, ko ? 0.55 : 0.35, 7);
  if (!ko) return;
  decals.add(p.x, p.z, Mark.Shock, 2.4, 0.6, COLOR[element]);
  particles.burst(p, GLINT[element], 14, 2.2, 1.2, 0.4);
  fx.shake(0.035);
}

export function comboBurst(fx: Fx, combo: ReactionId, p: THREE.Vector3Like): void {
  const { particles, lights, decals, shake } = fx;
  const ground = { x: p.x, y: 0, z: p.z };
  if (combo === 'shatter') {
    fx.ice.burst(p, 46, 5.2, 2.8, 0.17, 0.45);
    particles.burst(p, ICE_FLAKE, 60, 7, 1.5, 0.4);
    particles.burst(p, ICE_GLINT, 22, 3.2, 0.8, 0.6);
    particles.ring(ground, ICE_MIST, 14, 0.5, 3.4, 0.5, 0.4);
    particles.burst(p, { ...FLASH.ice, size: [0.8, 1.6], life: 0.35 }, 1, 0);
    decals.add(p.x, p.z, Mark.Shock, 4, 0.7, COLOR.ice);
    decals.add(p.x, p.z, Mark.Shock, 2.8, 0.75, COLOR.earth, 0.08);
    decals.add(p.x, p.z, Mark.Frost, 2.1, 4, COLOR.ice);
    lights.add(p, COLOR.ice, 32, 0.7, 11);
    shake(0.09);
  } else if (combo === 'steam') {
    particles.burst(p, STEAM, 20, 2.6, 1.3, 0.5);
    particles.ring(ground, STEAM, 14, 0.5, 3, 0.4, 0.35);
    particles.burst(p, HOT_STEAM, 9, 1.8, 0.8, 0.3);
    particles.burst(p, ICE_FLAKE, 26, 5, 1.5, 0.3);
    particles.burst(p, FIRE_EMBER, 22, 5, 2, 0.3);
    fx.ice.burst(p, 14, 3.5, 2.5, 0.09, 0.4);
    decals.add(p.x, p.z, Mark.Shock, 3.4, 0.7, WHITE);
    lights.add(p, WARM, 20, 0.8, 10);
    shake(0.05);
  } else if (combo === 'firestorm') {
    // Le feu grimpe en hélice autour de la tornade.
    for (let i = 0; i < 44; i++) {
      const k = i / 44;
      const a = k * Math.PI * 7;
      const r = 0.5 + k * 1.2;
      const x = Math.cos(a);
      const z = Math.sin(a);
      particles.emit(
        p.x + x * r,
        0.2 + k * 3.4,
        p.z + z * r,
        z * 3 - x * 0.8,
        1.2,
        -x * 3 - z * 0.8,
        BIG_FLAME,
        k * 0.4,
      );
    }
    particles.ring(ground, BIG_FLAME, 26, 0.8, 4.2, 0.3, 0.3);
    particles.ring(ground, FIRE_EMBER, 46, 0.8, 5, 4.5, 0.4);
    particles.ring(ground, FIRE_FLOAT, 24, 1.4, 1.5, 2, 0.4);
    decals.add(p.x, p.z, Mark.Shock, 4.2, 0.75, COLOR.fire);
    decals.add(p.x, p.z, Mark.Scorch, 2.4, 5, COLOR.fire);
    lights.add({ x: p.x, y: 1.5, z: p.z }, COLOR.fire, 20, 0.9, 12);
    shake(0.07);
  }
}

const WHITE = hdr('#dfeaf2', 0.8);
const WARM = hdr('#ffd0b0', 1);
