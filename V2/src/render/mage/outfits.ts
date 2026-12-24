/** Les cinq tenues : couleurs, pièces rigides et tissus propres à chaque élément. */
import * as THREE from 'three';
import type { ElementId } from '../../sim/elements';
import type { PanelShape } from './cloth';
import { GearBuilder, band, crystal, hood, rock, sleeve, spike } from './gear';
import { Role } from './lookMaterial';

const { Primary, Secondary, Accent, Solid, Glow, Dark } = Role;

interface Palette {
  /** Principale, secondaire, liseré, matière (cuir, roche, cristal). */
  colors: [string, string, string, string];
}
export interface Outfit {
  palette: Palette;
  /** Variante du rival quand les deux mages ont le même élément. */
  rival: Palette;
  /** Visage, torse, jambes, bottes, bras, avant-bras. */
  zones: [Role, Role, Role, Role, Role, Role];
  gear: () => THREE.BufferGeometry;
  panels: PanelShape[];
}

/** Ombre des visages. */
export const DARK = '#0d0b14';
/** Bois des mannequins. */
export const WOOD = '#b98a55';

type Point = [number, number, number];

/** Yeux : deux fentes lumineuses. */
const eyes = (g: GearBuilder, z = 0.116, slant = 0.22) =>
  g.pair(
    'Head',
    (s) =>
      new THREE.BoxGeometry(0.036, 0.013, 0.012).rotateZ(s * slant).translate(s * 0.036, 1.725, z),
    Glow,
    1.6,
  );
const gem = (at: Point, size: number) =>
  new THREE.OctahedronGeometry(size).scale(0.8, 1.25, 0.6).translate(...at);
/** Plaque découpée dans un contour, posée dans le dos ou devant (axe z). */
function plate(points: [number, number][], depth: number, at: Point): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(...at);
}
const belt = (g: GearBuilder, role: Role, buckle = 0.026) =>
  g
    .add('spine_01', band([0.98, 0.18, 0.14, 0], [1.07, 0.168, 0.131, 0], 12, 0), role)
    .add('spine_01', gem([0, 1.03, 0.145], buckle), Glow, 0.8);

function fireGear(): THREE.BufferGeometry {
  const g = new GearBuilder();
  eyes(g);
  g.add('Head', hood(1.06, 0.12, 0.02), Primary);
  // Mantelet en lambeaux, sur un second rang noirci.
  g.add('spine_03', band([1.33, 0.29, 0.235, -0.035], [1.5, 0.16, 0.15, -0.02], 14, 0.07), Dark, 3);
  g.add(
    'spine_03',
    band([1.39, 0.265, 0.21, -0.035], [1.57, 0.115, 0.125, -0.015], 14, 0.05),
    Primary,
  );
  g.add('spine_03', band([1.555, 0.13, 0.135, -0.015], [1.59, 0.118, 0.122, -0.01], 12, 0), Accent);
  g.add('spine_03', gem([0, 1.46, 0.16], 0.036), Glow);
  // Épaulières en flammes : langues de braise recourbées vers le haut.
  const tongues: [number, number, number, number, number][] = [
    [0.2, 0, 0.34, 0.3, 0.075],
    [0.27, 0.05, 0.62, 0.25, 0.062],
    [0.25, -0.12, 0.5, 0.26, 0.06],
  ];
  for (const [x, z, out, length, r] of tongues) {
    const at = (s: number): Point => [s * x, 1.47, -0.065 + z];
    g.pair('spine_03', (s) => spike(at(s), [s * out, 1, z * 2], length, r), Solid, 1, [
      'upperarm',
      0.35,
    ]);
    g.pair(
      'spine_03',
      (s) => spike(at(s), [s * out * 1.15, 1, z * 2 - 0.12], length * 0.86, r * 0.72),
      Glow,
      0.75,
      ['upperarm', 0.35],
    );
  }
  g.pair('lowerarm', (s) => sleeve(s, 0.5, 0.056, 0.69, 0.092), Primary);
  g.pair('lowerarm', (s) => sleeve(s, 0.685, 0.095, 0.71, 0.099), Accent);
  g.pair(
    'calf',
    (s) =>
      band([0.42, 0.085, 0.09, 0.0], [0.53, 0.095, 0.1, 0.0], 7, 0.03).translate(s * 0.089, 0, 0),
    Solid,
  );
  belt(g, Dark, 0.034);
  return g.build();
}

function lightningGear(): THREE.BufferGeometry {
  const g = new GearBuilder();
  eyes(g, 0.122, -0.3);
  // Masque et crinière dressée, rejetée vers l'arrière.
  g.add('Head', band([1.6, 0.098, 0.12, 0.012], [1.69, 0.112, 0.125, 0.0], 9, 0), Primary);
  const hair: [number, number, number, number, number, number, number][] = [
    [0, 1.84, 0.08, 0, 1, 0.35, 0.2],
    [0.045, 1.85, 0.03, 0.35, 1, 0.05, 0.24],
    [-0.045, 1.85, 0.03, -0.3, 1, 0.0, 0.27],
    [0.0, 1.86, -0.03, 0.05, 1, -0.45, 0.33],
    [0.08, 1.8, -0.02, 0.85, 0.75, -0.3, 0.26],
    [-0.08, 1.8, -0.02, -0.9, 0.7, -0.35, 0.25],
    [0.05, 1.8, -0.09, 0.4, 0.55, -1, 0.32],
    [-0.05, 1.8, -0.09, -0.45, 0.6, -1, 0.3],
    [0.08, 1.72, -0.07, 0.85, 0.1, -0.8, 0.25],
    [-0.08, 1.72, -0.07, -0.85, 0.15, -0.8, 0.26],
    [0, 1.73, -0.11, 0.05, 0.05, -1, 0.3],
    [0, 1.65, -0.09, 0, -0.35, -1, 0.2],
  ];
  for (const [x, y, z, dx, dy, dz, length] of hair)
    g.add(
      'Head',
      spike([x, y, z], [dx, dy, dz], length, 0.062),
      Accent,
      0.85 + (length % 0.07) * 3,
    );
  // Col relevé, veste courte et liserés vifs.
  g.add('spine_03', band([1.47, 0.15, 0.15, -0.02], [1.62, 0.175, 0.17, -0.035], 9, 0), Primary);
  g.add(
    'spine_03',
    band([1.6, 0.176, 0.171, -0.035], [1.63, 0.18, 0.175, -0.036], 9, 0),
    Glow,
    0.7,
  );
  g.add('spine_03', band([1.36, 0.215, 0.175, -0.03], [1.5, 0.14, 0.14, -0.02], 10, 0), Primary);
  g.add(
    'spine_03',
    band([1.345, 0.219, 0.178, -0.03], [1.365, 0.216, 0.176, -0.03], 10, 0),
    Glow,
    0.7,
  );
  g.add('spine_01', band([0.86, 0.235, 0.2, -0.01], [1.02, 0.172, 0.136, 0], 10, 0.05), Primary);
  g.add(
    'spine_01',
    band([0.845, 0.24, 0.205, -0.01], [0.868, 0.234, 0.199, -0.01], 10, 0.05),
    Glow,
    0.6,
  );
  // Éclair dans le dos, lisible de loin.
  const bolt: [number, number][] = [
    [0.05, 0.17],
    [-0.075, -0.02],
    [-0.012, -0.02],
    [-0.055, -0.19],
    [0.08, 0.035],
    [0.012, 0.035],
  ];
  g.add(
    'spine_03',
    plate(
      bolt.map(([x, y]) => [x * 1.35, y * 1.1] as [number, number]),
      0.02,
      [0, 1.27, -0.215],
    ),
    Glow,
    0.95,
  );
  // Épaules en lames, plus longues à droite.
  g.pair(
    'spine_03',
    (s) => spike([s * 0.2, 1.46, -0.065], [s, 0.42, -0.25], s < 0 ? 0.36 : 0.26, 0.07, 3),
    Accent,
    1,
    ['upperarm', 0.4],
  );
  g.pair(
    'spine_03',
    (s) => spike([s * 0.21, 1.42, -0.065], [s, 0.05, -0.3], 0.24, 0.062, 3),
    Primary,
    1.1,
    ['upperarm', 0.4],
  );
  g.pair('lowerarm', (s) => sleeve(s, 0.48, 0.062, 0.68, 0.066, 6), Primary);
  g.pair('lowerarm', (s) => sleeve(s, 0.67, 0.07, 0.695, 0.07, 6), Glow, 0.8);
  g.pair(
    'calf',
    (s) =>
      band([0.16, 0.066, 0.08, -0.01], [0.5, 0.088, 0.094, 0], 7, 0).translate(s * 0.089, 0, 0),
    Primary,
  );
  g.pair(
    'calf',
    (s) => band([0.485, 0.09, 0.096, 0], [0.51, 0.091, 0.097, 0], 7, 0).translate(s * 0.089, 0, 0),
    Glow,
    0.7,
  );
  belt(g, Accent);
  return g.build();
}

function iceGear(): THREE.BufferGeometry {
  const g = new GearBuilder();
  eyes(g, 0.116, 0.1);
  g.add('Head', hood(1.04, 0.02, 0.06), Primary);
  // Couronne de cristaux portée par la capuche.
  for (let i = 0; i < 7; i++) {
    const a = ((i - 3) / 3) * 1.45;
    const [x, z] = [Math.sin(a) * 0.115, Math.cos(a) * 0.11];
    const length = 0.24 - Math.abs(i - 3) * 0.032;
    g.add(
      'Head',
      crystal([x, 1.82 - Math.abs(x) * 0.25, z - 0.02], [x * 3.4, 1, z * 1.2], length, 0.027),
      i % 2 ? Solid : Glow,
      i % 2 ? 1 : 0.55,
    );
  }
  // Col de fourrure givrée.
  g.add(
    'spine_03',
    band([1.44, 0.24, 0.215, -0.04], [1.54, 0.2, 0.185, -0.035], 14, 0.035),
    Accent,
  );
  g.add(
    'spine_03',
    band([1.54, 0.2, 0.185, -0.035], [1.6, 0.13, 0.13, -0.02], 14, 0.02),
    Accent,
    0.85,
  );
  // Buste du manteau, cintré, et haut de la jupe.
  g.add('spine_03', band([1.2, 0.185, 0.165, -0.015], [1.47, 0.235, 0.19, -0.035], 12, 0), Primary);
  g.add('spine_01', band([0.84, 0.225, 0.2, -0.02], [1.04, 0.176, 0.142, 0], 12, 0), Primary);
  g.add('spine_03', gem([0, 1.42, 0.17], 0.04), Glow);
  // Grappes de cristaux sur les épaules.
  const cluster: [number, number, number, number, number][] = [
    [0.2, -0.05, 0.25, 0.44, 0.052],
    [0.27, 0.0, 0.6, 0.33, 0.045],
    [0.24, -0.15, 0.4, 0.36, 0.044],
    [0.17, -0.12, 0.0, 0.27, 0.036],
    [0.31, -0.08, 1.1, 0.24, 0.036],
  ];
  cluster.forEach(([x, z, out, length, r], i) =>
    g.pair(
      'spine_03',
      (s) => crystal([s * x, 1.45, z], [s * out, 1, (z + 0.065) * 3], length, r),
      i % 2 ? Glow : Solid,
      i % 2 ? 0.5 : 1,
      ['upperarm', 0.3],
    ),
  );
  g.pair('upperarm', (s) => sleeve(s, 0.2, 0.082, 0.46, 0.068), Primary);
  g.pair('lowerarm', (s) => sleeve(s, 0.45, 0.066, 0.66, 0.105), Primary);
  g.pair('lowerarm', (s) => sleeve(s, 0.645, 0.108, 0.69, 0.113), Accent);
  belt(g, Secondary, 0.032);
  return g.build();
}

function earthGear(): THREE.BufferGeometry {
  const g = new GearBuilder();
  eyes(g, 0.128, 0.3);
  // Heaume de roche à cornes.
  g.add('Head', rock([0, 1.79, -0.015], [0.15, 0.13, 0.155], 3), Solid);
  g.add('Head', band([1.735, 0.135, 0.15, 0.0], [1.8, 0.14, 0.152, 0.0], 9, 0.012), Solid, 0.72);
  g.add('Head', rock([0, 1.6, 0.07], [0.085, 0.09, 0.06], 8), Solid, 0.8);
  g.pair('Head', (s) => spike([s * 0.12, 1.8, 0], [s, 0.15, 0], 0.16, 0.055, 5), Accent, 0.9);
  g.pair('Head', (s) => spike([s * 0.225, 1.805, 0.0], [s * 0.35, 1, 0.12], 0.2, 0.042, 5), Accent);
  // Torse massif et col de fourrure.
  g.add('spine_03', band([1.1, 0.215, 0.175, -0.01], [1.46, 0.285, 0.225, -0.035], 10, 0), Primary);
  g.add(
    'spine_03',
    band([1.44, 0.29, 0.235, -0.035], [1.58, 0.15, 0.15, -0.02], 13, 0.05),
    Secondary,
  );
  // Carapace : trois dalles et leurs braises d'ambre.
  g.add('spine_03', rock([0, 1.36, -0.24], [0.21, 0.17, 0.085], 5), Solid);
  g.add('spine_03', rock([0.0, 1.12, -0.2], [0.17, 0.12, 0.075], 11), Solid, 0.85);
  g.add(
    'spine_03',
    plate(
      [
        [0, 0.085],
        [0.05, 0],
        [0, -0.085],
        [-0.05, 0],
      ],
      0.03,
      [0, 1.36, -0.345],
    ),
    Glow,
    0.95,
  );
  g.pair(
    'spine_03',
    (s) =>
      plate(
        [
          [0, 0.04],
          [0.025, 0],
          [0, -0.04],
          [-0.025, 0],
        ],
        0.03,
        [s * 0.1, 1.36, -0.325],
      ),
    Glow,
    0.8,
  );
  // Épaulières : rochers énormes, fissure lumineuse entre les deux blocs.
  g.pair(
    'spine_03',
    (s) => rock([s * 0.33, 1.5, -0.065], [0.185, 0.155, 0.18], s + 21),
    Solid,
    1.05,
    ['upperarm', 0.35],
  );
  g.pair('spine_03', (s) => rock([s * 0.41, 1.4, -0.065], [0.11, 0.075, 0.145], 7), Glow, 0.7, [
    'upperarm',
    0.35,
  ]);
  g.pair('spine_03', (s) => rock([s * 0.44, 1.35, -0.065], [0.13, 0.095, 0.15], 14), Solid, 0.8, [
    'upperarm',
    0.5,
  ]);
  g.pair(
    'spine_03',
    (s) => spike([s * 0.33, 1.6, -0.07], [s * 0.45, 1, -0.1], 0.2, 0.075, 5),
    Solid,
    0.9,
    ['upperarm', 0.35],
  );
  // Gantelets et bottes de pierre.
  g.pair('lowerarm', (s) => rock([s * 0.61, 1.441, -0.067], [0.125, 0.1, 0.1], 17), Solid);
  g.pair('lowerarm', (s) => sleeve(s, 0.69, 0.075, 0.725, 0.08, 7), Glow, 0.8);
  g.pair(
    'calf',
    (s) =>
      band([0.1, 0.125, 0.14, -0.01], [0.47, 0.105, 0.115, 0], 7, 0).translate(s * 0.095, 0, 0),
    Solid,
    0.8,
  );
  g.pair('calf', (s) => rock([s * 0.095, 0.5, 0.055], [0.085, 0.085, 0.07], 9), Solid);
  g.add('spine_01', band([0.93, 0.225, 0.185, -0.01], [1.1, 0.21, 0.17, 0], 10, 0), Secondary);
  g.add('spine_01', rock([0, 1.01, 0.17], [0.075, 0.07, 0.04], 2), Accent);
  g.add('spine_01', gem([0, 1.01, 0.215], 0.032), Glow);
  return g.build();
}

function windGear(): THREE.BufferGeometry {
  const g = new GearBuilder();
  eyes(g, 0.114, 0);
  // Grand chapeau conique, cerclé d'un courant d'air lumineux.
  const cone = (y0: number, r0: number, y1: number, r1: number) =>
    band([y0, r0, r0, -0.01], [y1, r1, r1, -0.025], 13, 0);
  g.add('Head', cone(1.765, 0.43, 1.9, 0.2), Accent);
  g.add('Head', cone(1.9, 0.2, 2.09, 0.012), Accent, 0.92);
  g.add('Head', cone(1.885, 0.226, 1.91, 0.19), Primary);
  g.add('Head', cone(1.752, 0.44, 1.772, 0.425), Glow, 0.75);
  g.add('Head', cone(1.76, 0.425, 1.85, 0.1), Secondary, 0.8);
  // Foulard remonté sur le visage.
  g.add('neck_01', band([1.47, 0.17, 0.165, -0.015], [1.6, 0.125, 0.135, 0.0], 10, 0.03), Primary);
  g.add('Head', band([1.58, 0.105, 0.125, 0.01], [1.69, 0.112, 0.128, 0.005], 9, 0), Primary, 0.85);
  // Tunique croisée et courte jupe évasée.
  g.add('spine_03', band([1.36, 0.225, 0.18, -0.03], [1.52, 0.14, 0.14, -0.02], 11, 0.03), Accent);
  g.add('spine_01', band([0.8, 0.27, 0.235, -0.015], [1.03, 0.172, 0.136, 0], 12, 0.05), Primary);
  g.add(
    'spine_01',
    band([0.775, 0.28, 0.245, -0.015], [0.805, 0.268, 0.234, -0.015], 12, 0.05),
    Accent,
  );
  // Plumes d'air aux épaules, couchées vers l'arrière.
  [
    [0.2, 0.25, 0.42],
    [0.24, -0.02, 0.36],
    [0.27, -0.25, 0.28],
  ].forEach(([x, up, length], i) =>
    g.pair(
      'spine_03',
      (s) => spike([s * x, 1.47 - i * 0.03, -0.09], [s * 0.95, 0.35 + up, -0.95], length, 0.05, 3),
      i === 1 ? Glow : Accent,
      i === 1 ? 0.6 : 1,
      ['upperarm', 0.3],
    ),
  );
  g.pair('lowerarm', (s) => sleeve(s, 0.5, 0.058, 0.62, 0.075), Accent);
  g.pair(
    'calf',
    (s) =>
      band([0.36, 0.088, 0.1, 0.0], [0.56, 0.125, 0.135, 0.0], 8, 0).translate(s * 0.092, 0, 0),
    Secondary,
    1.2,
  );
  belt(g, Accent);
  // Médaillon en spirale dans le dos.
  for (let i = 0; i < 9; i++) {
    const a = i * 0.8;
    const r = 0.025 + i * 0.0095;
    g.add(
      'spine_03',
      new THREE.OctahedronGeometry(0.012 + i * 0.0014).translate(
        Math.cos(a) * r,
        1.27 + Math.sin(a) * r,
        -0.2,
      ),
      Glow,
      0.9,
    );
  }
  return g.build();
}

const CAPE = { bone: 'spine_03', rows: 9, facing: -1 } as const;
const FRONT_FLAP = {
  bone: 'spine_01',
  from: [-0.08, 1.0, 0.145] as Point,
  to: [0.08, 1.0, 0.145] as Point,
  columns: 3,
  rows: 6,
  facing: 1,
} as const;
/** Écharpe portée par l'air. */
const RIBBON = {
  bone: 'spine_03',
  columns: 2,
  rows: 12,
  facing: -1,
  weight: 0.12,
  drift: 3.4,
  flutter: 2.6,
  glow: 0.8,
} as const;

export const OUTFITS: Record<ElementId, Outfit> = {
  fire: {
    palette: { colors: ['#b8291a', '#3a1a20', '#ffb03a', '#2b1f24'] },
    rival: { colors: ['#33202c', '#a02418', '#ff7a2a', '#7a1f18'] },
    zones: [Dark, Secondary, Secondary, Solid, Secondary, Dark],
    gear: fireGear,
    panels: [
      {
        ...CAPE,
        from: [0.0, 1.41, -0.235],
        to: [0.23, 1.41, -0.15],
        columns: 4,
        length: 1.16,
        flare: 1.75,
        role: Primary,
        ragged: 0.75,
        glow: 1,
      },
      {
        ...CAPE,
        from: [-0.23, 1.41, -0.15],
        to: [0.0, 1.41, -0.235],
        columns: 4,
        length: 1.08,
        flare: 1.75,
        role: Primary,
        ragged: 0.75,
        glow: 1,
      },
      { ...FRONT_FLAP, length: 0.6, flare: 1.5, role: Primary, ragged: 0.6, glow: 0.9 },
    ],
  },
  lightning: {
    palette: { colors: ['#8436ee', '#22123f', '#ffd21f', '#c9bdf5'] },
    rival: { colors: ['#e8b91e', '#2a1c4a', '#efe6ff', '#c9bdf5'] },
    zones: [Dark, Secondary, Secondary, Secondary, Secondary, Dark],
    gear: lightningGear,
    panels: [
      {
        ...RIBBON,
        from: [0.1, 1.5, -0.16],
        to: [0.18, 1.49, -0.14],
        rows: 10,
        length: 1.25,
        flare: 1.5,
        role: Accent,
        weight: 0.4,
        drift: 2.2,
        glow: 0.5,
      },
      {
        ...RIBBON,
        from: [-0.18, 1.49, -0.14],
        to: [-0.1, 1.5, -0.16],
        rows: 10,
        length: 1.05,
        flare: 1.5,
        role: Accent,
        weight: 0.4,
        drift: 2.2,
        glow: 0.5,
      },
    ],
  },
  ice: {
    palette: { colors: ['#2468b4', '#14305e', '#cdeaf7', '#7fcdf2'] },
    rival: { colors: ['#b9d8ea', '#2a4f86', '#2f6fb0', '#8fb8ff'] },
    zones: [Dark, Primary, Secondary, Secondary, Primary, Dark],
    gear: iceGear,
    panels: [
      {
        ...CAPE,
        bone: 'spine_01',
        from: [-0.2, 0.98, -0.09],
        to: [0.2, 0.98, -0.09],
        columns: 7,
        rows: 8,
        length: 0.86,
        flare: 1.9,
        role: Primary,
        hem: 0.1,
        glow: 0.25,
      },
      {
        ...CAPE,
        from: [-0.22, 1.47, -0.18],
        to: [0.22, 1.47, -0.18],
        columns: 5,
        rows: 6,
        length: 0.52,
        flare: 1.35,
        role: Secondary,
        hem: 0.13,
      },
      {
        ...FRONT_FLAP,
        from: [0.05, 1.0, 0.145],
        to: [0.19, 1.0, 0.09],
        length: 0.78,
        flare: 1.4,
        role: Primary,
        hem: 0.1,
      },
      {
        ...FRONT_FLAP,
        from: [-0.19, 1.0, 0.09],
        to: [-0.05, 1.0, 0.145],
        length: 0.78,
        flare: 1.4,
        role: Primary,
        hem: 0.1,
      },
    ],
  },
  earth: {
    palette: { colors: ['#8a4f22', '#3d2a1c', '#e8c27a', '#8b8079'] },
    rival: { colors: ['#4c6a2c', '#28301c', '#d8c49a', '#5d5a66'] },
    zones: [Dark, Primary, Secondary, Solid, Primary, Dark],
    gear: earthGear,
    panels: [
      {
        ...FRONT_FLAP,
        from: [-0.1, 0.97, 0.185],
        to: [0.1, 0.97, 0.185],
        length: 0.56,
        flare: 1.2,
        role: Primary,
        hem: 0.14,
      },
      {
        ...FRONT_FLAP,
        facing: -1,
        from: [-0.15, 0.97, -0.18],
        to: [0.15, 0.97, -0.18],
        columns: 4,
        length: 0.62,
        flare: 1.25,
        role: Primary,
        hem: 0.14,
      },
    ],
  },
  wind: {
    palette: { colors: ['#149a80', '#0f4650', '#d9cf9c', '#c9b27a'] },
    rival: { colors: ['#dfe8d8', '#2c5a5c', '#1fae8e', '#c9b27a'] },
    zones: [Dark, Secondary, Secondary, Accent, Secondary, Dark],
    gear: windGear,
    panels: [
      {
        ...RIBBON,
        from: [0.06, 1.53, -0.15],
        to: [0.19, 1.5, -0.13],
        length: 1.75,
        flare: 1.4,
        role: Primary,
      },
      {
        ...RIBBON,
        from: [-0.19, 1.5, -0.13],
        to: [-0.06, 1.53, -0.15],
        length: 1.5,
        flare: 1.4,
        role: Primary,
      },
      {
        ...RIBBON,
        bone: 'spine_01',
        from: [-0.05, 1.05, -0.15],
        to: [0.05, 1.05, -0.15],
        rows: 9,
        length: 1.1,
        flare: 1.6,
        role: Accent,
        weight: 0.3,
      },
      {
        ...RIBBON,
        bone: 'lowerarm_l',
        from: [0.5, 1.4, -0.07],
        to: [0.64, 1.38, -0.07],
        rows: 6,
        length: 0.55,
        flare: 0.8,
        role: Accent,
        weight: 0.35,
        free: true,
      },
      {
        ...RIBBON,
        bone: 'lowerarm_r',
        from: [-0.64, 1.38, -0.07],
        to: [-0.5, 1.4, -0.07],
        rows: 6,
        length: 0.55,
        flare: 0.8,
        role: Accent,
        weight: 0.35,
        free: true,
      },
    ],
  },
};
