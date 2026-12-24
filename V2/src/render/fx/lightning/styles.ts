/** Particules de la foudre. */
import { Shape, type Style } from '../particles';
import { hdr } from '../shared';

export const BOLT_SPARK: Style = {
  shape: Shape.Spark,
  color: hdr('#b79cff', 5),
  life: 0.45,
  size: [0.02, 0.005],
  gravity: 9,
  drag: 1.2,
  stretch: 0.035,
};
export const BOLT_GLOW: Style = {
  shape: Shape.Glow,
  color: hdr('#7a48ff', 0.9),
  life: 0.32,
  size: [0.4, 0.65],
};
export const BOLT_MOTE: Style = {
  shape: Shape.Glint,
  color: hdr('#b9a2ff', 3),
  life: 0.8,
  size: [0.1, 0.02],
  gravity: -0.5,
  drag: 2.5,
};
