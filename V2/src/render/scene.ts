import * as THREE from 'three';
import { ARENA_RADIUS } from '../sim/world';

const flat = (color: string) =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.95 });

/** Terrain d'entraînement avec des repères de distance au sol. */
export interface Arena {
  scene: THREE.Scene;
  /** Animations du décor (cristaux, brume, ciel). */
  update(time: number, dt: number): void;
}

export function createArena(): Arena {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#8fb4c9');
  scene.fog = new THREE.Fog('#8fb4c9', 35, 95);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(120, 48), flat('#5c7f63'));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  ground.receiveShadow = true;
  const floor = new THREE.Mesh(
    // Dalle subdivisée : les très longs triangles sont mal découpés par certains rendus.
    new THREE.RingGeometry(0, ARENA_RADIUS + 1, 40, 14),
    flat('#c9b48c'),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(ground, floor);

  const lineMaterial = new THREE.MeshBasicMaterial({ color: '#a8926a' });
  for (const r of [5, 10, 15]) {
    const line = new THREE.Mesh(new THREE.RingGeometry(r - 0.04, r + 0.04, 72), lineMaterial);
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.01;
    scene.add(line);
  }

  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 1.1, 0.3), flat('#7d4f35'), 40);
  const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(3.4, 0.14, 0.1), flat('#96613f'), 40);
  const o = new THREE.Object3D();
  for (let i = 0; i < 40; i++) {
    const place = (a: number, y: number) => {
      const r = ARENA_RADIUS + 0.7;
      o.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
      o.rotation.y = a;
      o.updateMatrix();
      return o.matrix;
    };
    posts.setMatrixAt(i, place((i / 40) * Math.PI * 2, 0.5));
    rails.setMatrixAt(i, place(((i + 0.5) / 40) * Math.PI * 2, 0.8));
  }
  posts.castShadow = rails.castShadow = true;
  scene.add(posts, rails);

  // Arbres et collines, répartis de façon déterministe.
  const trunk = flat('#5f4330');
  const leaves = ['#3f7355', '#4d8560', '#36654d'].map(flat);
  const hill = flat('#6d8f8c');
  for (let i = 0; i < 34; i++) {
    const a = i * 2.4;
    const r = 26 + ((i * 7) % 11) * 1.6;
    const s = 1 + ((i * 5) % 7) * 0.12;
    const tree = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 1.6, 5), trunk);
    stem.position.y = 0.8;
    tree.add(stem);
    for (let k = 0; k < 3; k++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.7 - k * 0.4, 1.9, 6), leaves[i % 3]);
      cone.position.y = 2.2 + k * 1.1;
      tree.add(cone);
    }
    tree.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
    tree.scale.setScalar(s);
    scene.add(tree);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const h = 14 + ((i * 5) % 4) * 5;
    const mountain = new THREE.Mesh(new THREE.ConeGeometry(17, h, 6), hill);
    mountain.position.set(Math.sin(a) * 78, h / 2 - 2, Math.cos(a) * 78);
    mountain.rotation.y = i;
    scene.add(mountain);
  }

  scene.add(new THREE.HemisphereLight('#dcecff', '#6b5a48', 1.5));
  const sun = new THREE.DirectionalLight('#ffe2b8', 2.6);
  sun.position.set(-9, 14, -7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, far: 50 });
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  return { scene, update: () => undefined };
}
