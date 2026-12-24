/** Particules de la terre : poussière, étincelles d'ambre et lueurs. */
import { Shape, type Style } from '../particles';
import { hdr } from '../shared';

export const EARTH_DUST: Style = {
  shape: Shape.Smoke,
  color: hdr('#8d7358', 0.34),
  opacity: 0.5,
  life: 1.5,
  size: [0.3, 0.95],
  gravity: 0.1,
  drag: 2.4,
};
export const EARTH_SPARK: Style = {
  shape: Shape.Spark,
  color: hdr('#ffab3d', 4),
  life: 0.7,
  size: [0.022, 0.006],
  gravity: 7,
  drag: 0.8,
  stretch: 0.025,
};
export const EARTH_MOTE: Style = {
  shape: Shape.Glow,
  color: hdr('#ffa63a', 4),
  life: 1.6,
  size: [0.04, 0.01],
  gravity: -0.8,
  drag: 1,
};
