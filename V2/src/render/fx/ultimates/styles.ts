/** Particules des ultimes. */
import { Shape, type Style } from '../particles';
import { hdr } from '../shared';

export const FIRE_EMBER: Style = {
  shape: Shape.Spark,
  color: hdr('#ff7a22', 5),
  life: 0.75,
  size: [0.022, 0.006],
  gravity: 2.5,
  drag: 2.4,
  stretch: 0.03,
};
export const FIRE_FLOAT: Style = {
  shape: Shape.Glow,
  color: hdr('#ff7422', 3.5),
  life: 1.5,
  size: [0.035, 0.01],
  gravity: -0.9,
  drag: 1.2,
};
export const ICE_FLAKE: Style = {
  shape: Shape.Flake,
  color: hdr('#8fdcff', 2.2),
  opacity: 0.2,
  life: 0.9,
  size: [0.05, 0.02],
  gravity: 3,
  drag: 1.5,
};
export const ICE_GLINT: Style = {
  shape: Shape.Glint,
  color: hdr('#8fd8ff', 1.5),
  life: 0.7,
  size: [0.16, 0.02],
  gravity: 0.3,
  drag: 2,
};
export const ICE_MIST: Style = {
  shape: Shape.Smoke,
  color: hdr('#8cc4e6', 0.34),
  opacity: 0.3,
  life: 2,
  size: [0.4, 1.15],
  gravity: 0,
  drag: 1.8,
};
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
export const WIND_DUST: Style = {
  shape: Shape.Smoke,
  color: hdr('#6f8f8a', 0.36),
  opacity: 0.28,
  life: 1.2,
  size: [0.25, 0.8],
  gravity: -0.3,
  drag: 1.6,
};
export const WIND_MOTE: Style = {
  shape: Shape.Glow,
  color: hdr('#7dffd6', 2.5),
  life: 0.9,
  size: [0.045, 0.01],
  gravity: -0.6,
  drag: 2,
};
export const WIND_STREAK: Style = {
  shape: Shape.Spark,
  color: hdr('#74ffd2', 1.6),
  life: 0.5,
  size: [0.02, 0.005],
  drag: 2.5,
  stretch: 0.07,
};
