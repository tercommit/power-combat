/** Modèles low poly des objets : poignée à l'origine, pointe vers +z, haut vers +y. */
import * as THREE from 'three';
import { ITEMS, type ItemId } from '../sim/items';

const mat = (color: string, metalness = 0, emissive = 0) =>
  new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: metalness ? 0.35 : 0.8,
    metalness,
    emissive: color,
    emissiveIntensity: emissive,
  });

function part(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

/** Cylindre couché le long de z. */
function rod(front: number, back: number, len: number, sides = 6): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(front, back, len, sides).rotateX(Math.PI / 2);
}

const steel = '#dfe8f2';
const wood = '#8a5a34';
const dark = '#2c3140';

const BUILDERS: Record<ItemId, (glow: string) => THREE.Object3D[]> = {
  sword: (glow) => [
    part(rod(0.022, 0.022, 0.24), mat(dark)),
    part(new THREE.OctahedronGeometry(0.045), mat(glow, 0, 0.6), 0, 0, -0.14),
    part(new THREE.BoxGeometry(0.05, 0.26, 0.05), mat('#d9a441', 0.4), 0, 0, 0.13),
    part(new THREE.BoxGeometry(0.02, 0.075, 0.85), mat(steel, 0.3), 0, 0, 0.58),
    part(rod(0, 0.04, 0.16, 4), mat(steel, 0.3), 0, 0, 1.08),
    part(new THREE.BoxGeometry(0.026, 0.02, 0.75), mat(glow, 0, 0.9), 0, 0, 0.55),
  ],
  hammer: (glow) => [
    part(rod(0.03, 0.035, 1.15), mat(wood), 0, 0, 0.4),
    part(new THREE.BoxGeometry(0.3, 0.56, 0.3), mat('#6d7688', 0.3), 0, 0, 1),
    part(new THREE.BoxGeometry(0.34, 0.07, 0.34), mat(glow, 0, 0.7), 0, 0.2, 1),
    part(new THREE.BoxGeometry(0.34, 0.07, 0.34), mat(glow, 0, 0.7), 0, -0.2, 1),
  ],
  spear: (glow) => [
    part(rod(0.02, 0.02, 1.7), mat(wood)),
    part(rod(0.045, 0.03, 0.08), mat(glow, 0, 0.7), 0, 0, 0.84),
    part(rod(0, 0.06, 0.34, 4), mat(steel, 0.3), 0, 0, 1.02),
  ],
  bomb: (glow) => [
    part(new THREE.IcosahedronGeometry(0.16, 1), mat(dark), 0, 0.05, 0.08),
    part(new THREE.TorusGeometry(0.16, 0.018, 5, 14), mat(glow, 0, 0.9), 0, 0.05, 0.08),
    part(new THREE.CylinderGeometry(0.045, 0.05, 0.06, 6), mat('#8a90a0'), 0, 0.22, 0.08),
    part(new THREE.OctahedronGeometry(0.035), mat(glow, 0, 1.5), 0, 0.29, 0.08),
  ],
  blaster: (glow) => [
    part(new THREE.BoxGeometry(0.05, 0.17, 0.07), mat(dark), 0, -0.03, 0),
    part(new THREE.BoxGeometry(0.075, 0.1, 0.36), mat('#e9ebf2'), 0, 0.09, 0.1),
    part(new THREE.BoxGeometry(0.085, 0.03, 0.24), mat(glow, 0, 0.9), 0, 0.09, 0.1),
    part(rod(0.03, 0.035, 0.16), mat(dark), 0, 0.09, 0.34),
  ],
};

export function createItemModel(id: ItemId): THREE.Group {
  const group = new THREE.Group();
  group.add(...BUILDERS[id](ITEMS[id].color));
  return group;
}

/** Ce qui vole : l'objet lui-même s'il est lancé, sinon un trait lumineux. */
export function createProjectileModel(id: ItemId): THREE.Group {
  const item = ITEMS[id];
  if (item.kind === 'ranged' && item.thrown) return createItemModel(id);
  const group = new THREE.Group();
  group.add(
    new THREE.Mesh(rod(0.035, 0.035, 0.7), new THREE.MeshBasicMaterial({ color: item.color })),
  );
  return group;
}

export function disposeModel(group: THREE.Object3D): void {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  });
}
