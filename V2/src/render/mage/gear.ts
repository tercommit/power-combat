/** Pièces rigides d'une tenue, fusionnées en un seul maillage lié au squelette. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { roughen } from '../arena/geometry';
import type { CharacterModel } from './characterModel';
import { Role } from './lookMaterial';

const BONES = [
  'Head',
  'neck_01',
  'spine_03',
  'spine_02',
  'spine_01',
  'pelvis',
  'upperarm_l',
  'upperarm_r',
  'lowerarm_l',
  'lowerarm_r',
  'hand_l',
  'hand_r',
  'thigh_l',
  'thigh_r',
  'calf_l',
  'calf_r',
  'foot_l',
  'foot_r',
];
type Point = [number, number, number];
const UP = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** Squelette réduit, partagé par toutes les tenues d'un mage. À créer en pose de repos. */
export const gearSkeleton = (model: CharacterModel): THREE.Skeleton =>
  new THREE.Skeleton(BONES.map((name) => model.bone(name)));

/** Pointe orientée : cône à `sides` faces, de la base `at` vers `dir`. */
export function spike(
  at: Point,
  dir: Point,
  length: number,
  radius: number,
  sides = 4,
): THREE.BufferGeometry {
  _q.setFromUnitVectors(UP, _dir.set(...dir).normalize());
  return new THREE.ConeGeometry(radius, length, sides)
    .translate(0, length * 0.42, 0)
    .applyQuaternion(_q)
    .translate(...at);
}

/** Cristal : prisme effilé aux deux bouts. */
export function crystal(
  at: Point,
  dir: Point,
  length: number,
  radius: number,
): THREE.BufferGeometry {
  _q.setFromUnitVectors(UP, _dir.set(...dir).normalize());
  const profile = [
    [0, -0.1],
    [0.8, 0.1],
    [1, 0.55],
    [0, 1],
  ].map(([r, y]) => new THREE.Vector2(r * radius, y * length));
  return new THREE.LatheGeometry(profile, 5).applyQuaternion(_q).translate(...at);
}

export function rock(at: Point, size: Point, seed: number): THREE.BufferGeometry {
  return roughen(new THREE.IcosahedronGeometry(1, 1), 0.13, seed)
    .rotateY(seed)
    .scale(...size)
    .translate(...at);
}

type Ring = [y: number, rx: number, rz: number, z: number];
/** Anneau facetté elliptique entre deux hauteurs ; `teeth` : bas dentelé. */
export function band(bottom: Ring, top: Ring, sides = 12, teeth = 0.018): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, sides, 1, true);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const high = p.getY(i) > 0;
    const [y, rx, rz, z] = high ? top : bottom;
    p.setXYZ(i, p.getX(i) * rx, y - (high ? 0 : (i % 2) * teeth), p.getZ(i) * rz + z);
  }
  return g;
}

/** Manche autour d'un bras en T, de x0 à x1. */
export function sleeve(
  side: number,
  x0: number,
  r0: number,
  x1: number,
  r1: number,
  sides = 8,
): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r1, r0, x1 - x0, sides, 1, true)
    .rotateZ((-side * Math.PI) / 2)
    .translate((side * (x0 + x1)) / 2, 1.441, -0.067);
}

/** Capuche : arches du bord du visage jusqu'à une pointe à l'arrière. */
export function hood(size: number, tail: number, drop: number): THREE.BufferGeometry {
  /** Demi-arche du bas du cou au sommet : x, y, avancée du bord. */
  const arch = [
    [0.085, 1.5, 0.075],
    [0.118, 1.6, 0.098],
    [0.126, 1.71, 0.108],
    [0.1, 1.81, 0.118],
    [0.052, 1.865, 0.13],
    [0, 1.882, 0.138],
  ];
  const mirrored = arch.slice(0, -1).reverse();
  const outline = [...arch, ...mirrored.map(([x, y, z]) => [-x, y, z])];
  /** Largeur, hausse et recul de chaque arche. */
  const rings = [
    [0.94, -0.006, 0],
    [1.12, 0.014, 0.06],
    [1.1, 0.002, 0.14],
    [0.84, -0.05, 0.22],
    [0, -0.1 - drop, 0.26 + tail],
  ];
  const position: number[] = [];
  const index: number[] = [];
  rings.forEach(([width, up, back], r) => {
    outline.forEach(([x, y, z], c) => {
      const high = Math.max(0, (y - 1.56) / 0.32);
      position.push(
        x * width * size,
        1.6 + (y - 1.6) * size + up * high * 2,
        (z - back * (0.85 + 0.15 * high)) * size,
      );
      if (r === 0 || c === 0) return;
      const i = r * outline.length + c;
      const n = i - outline.length;
      index.push(n - 1, i - 1, n, n, i - 1, i);
    });
  });
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    .setIndex(index);
}

/** Accumule les pièces, décrites sur le corps au repos (bras en T, y depuis le sol). */
export class GearBuilder {
  private readonly parts: THREE.BufferGeometry[] = [];

  /** `also` : second os et sa part, pour une pièce entre deux articulations. */
  add(
    bone: string,
    geometry: THREE.BufferGeometry,
    role: Role,
    shade = 1,
    also: [bone: string, share: number] = [bone, 0],
  ): this {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    for (const name of Object.keys(part.attributes))
      if (name !== 'position') part.deleteAttribute(name);
    const n = part.attributes.position.count;
    const joints = [BONES.indexOf(bone), BONES.indexOf(also[0]), 0, 0];
    const weights = [1 - also[1], also[1], 0, 0];
    const fill = (values: number[]) => Array.from({ length: n }, () => values).flat();
    part.setAttribute('aStyle', new THREE.Float32BufferAttribute(fill([role, shade]), 2));
    part.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(fill(joints), 4));
    part.setAttribute('skinWeight', new THREE.Float32BufferAttribute(fill(weights), 4));
    this.parts.push(part);
    return this;
  }

  /** La même pièce de chaque côté ; `make` reçoit 1 à gauche, -1 à droite. */
  pair(
    bone: string,
    make: (side: 1 | -1) => THREE.BufferGeometry,
    role: Role,
    shade = 1,
    also?: [bone: string, share: number],
  ): this {
    for (const side of [1, -1] as const) {
      const s = side > 0 ? '_l' : '_r';
      const name = BONES.includes(bone) ? bone : bone + s;
      this.add(name, make(side), role, shade, also && [also[0] + s, also[1]]);
    }
    return this;
  }

  build(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.parts);
    // Relief non éclairé par sommet : le matériau calcule des facettes.
    merged.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(new Float32Array(merged.attributes.position.count * 3), 3),
    );
    return merged;
  }
}
