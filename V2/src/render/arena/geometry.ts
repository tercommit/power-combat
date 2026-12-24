/** Outils de géométrie low poly : aléa déterministe, couleurs par sommet, fusion. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Générateur déterministe (mulberry32) : le décor est le même à chaque partie. */
export function createRandom(seed: number): (min?: number, max?: number) => number {
  let s = seed;
  return (min = 0, max = 1) => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return min + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (max - min);
  };
}

const _v = new THREE.Vector3();
const _color = new THREE.Color();
const _object = new THREE.Object3D();

/** Déplace les sommets au hasard ; les sommets confondus bougent ensemble. */
export function roughen(geometry: THREE.BufferGeometry, amount: number, seed = 0) {
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i);
    const k = Math.round(_v.x * 97) * 7.13 + Math.round(_v.y * 97) * 3.71;
    const h = k + Math.round(_v.z * 97) * 5.37 + seed;
    const wobble = (n: number) => {
      const s = Math.sin(h * n) * 43758.5453;
      return (s - Math.floor(s) - 0.5) * 2 * amount;
    };
    pos.setXYZ(i, _v.x + wobble(1.27), _v.y + wobble(2.39), _v.z + wobble(3.11));
  }
  return geometry;
}

export interface Placement {
  at: [number, number, number];
  rotation?: [number, number, number];
  scale?: number | [number, number, number];
}

/** Accumule des morceaux colorés, puis les fusionne en une seule géométrie à facettes. */
export class Builder {
  private readonly parts: THREE.BufferGeometry[] = [];

  /** `parent` : repère dans lequel se lit le placement. */
  add(
    geometry: THREE.BufferGeometry,
    color: string,
    { at, rotation = [0, 0, 0], scale = 1 }: Placement,
    parent?: THREE.Matrix4,
    shade = 1,
  ): this {
    const part = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    for (const name of Object.keys(part.attributes))
      if (name !== 'position') part.deleteAttribute(name);
    _object.position.set(...at);
    _object.rotation.set(...rotation);
    if (typeof scale === 'number') _object.scale.setScalar(scale);
    else _object.scale.set(...scale);
    _object.updateMatrix();
    part.applyMatrix4(_object.matrix);
    if (parent) part.applyMatrix4(parent);
    _color.set(color).multiplyScalar(shade);
    const count = part.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) _color.toArray(colors, i * 3);
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(part);
    return this;
  }

  build(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.parts);
    merged.computeVertexNormals();
    return merged;
  }
}

/** Repère posé sur le cercle de rayon r à l'angle a (0 = +z), face au centre. */
export function facingCenter(a: number, r: number, y = 0, turn = 0): THREE.Matrix4 {
  _object.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
  _object.rotation.set(0, a + Math.PI + turn, 0);
  _object.scale.setScalar(1);
  _object.updateMatrix();
  return _object.matrix.clone();
}
