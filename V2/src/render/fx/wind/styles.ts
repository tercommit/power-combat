/** Particules du vent : filets d'air, lueurs et poussière. */
import { Shape, type Style } from '../particles';
import { hdr } from '../shared';

export const WIND_STREAK: Style = {
  shape: Shape.Spark,
  color: hdr('#74ffd2', 1.6),
  life: 0.5,
  size: [0.02, 0.005],
  drag: 2.5,
  stretch: 0.07,
};
export const WIND_MOTE: Style = {
  shape: Shape.Glow,
  color: hdr('#7dffd6', 2.5),
  life: 0.9,
  size: [0.045, 0.01],
  gravity: -0.6,
  drag: 2,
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
