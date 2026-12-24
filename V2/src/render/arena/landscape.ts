/** Lointains : prairie sombre, forêt de sapins et deux lignes de montagnes. */
import * as THREE from 'three';
import { ARENA_RADIUS } from '../../sim/world';
import { Builder, createRandom } from './geometry';
import { MOOD, MOOD_UNIFORMS } from './mood';
import { MOON_DIRECTION } from './sky';

/** Couronne de crêtes à facettes, éclairée une fois pour toutes par la lune. */
function ridge(r: number, low: number, high: number, seed: number, tones: [string, string]) {
  const random = createRandom(seed);
  const count = 72;
  const peaks = Array.from({ length: count }, (_, i) => {
    const wave = Math.sin(i * 0.52 + seed) * 0.5 + Math.sin(i * 1.31 + seed * 2) * 0.3;
    return low + (high - low) * Math.max(0, 0.45 + wave * 0.55 + (i % 2 ? 0.16 : -0.16));
  });
  const position: number[] = [];
  const color: number[] = [];
  const at = (i: number, rr: number, y: number) => {
    const a = (i / count) * Math.PI * 2;
    return new THREE.Vector3(Math.sin(a) * rr, y, Math.cos(a) * rr);
  };
  const jitter = peaks.map(() => random(-0.35, 0.35));
  const dark = new THREE.Color(tones[0]);
  const lit = new THREE.Color(tones[1]);
  const c = new THREE.Color();
  const normal = new THREE.Vector3();
  const side = new THREE.Vector3();
  const face = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3, foot: boolean) => {
    normal.crossVectors(side.subVectors(b, a), d.clone().sub(a)).normalize();
    // Faces rasantes à la lune : liseré clair, le reste se fond dans la brume.
    const light = Math.abs(normal.x * MOON_DIRECTION.z - normal.z * MOON_DIRECTION.x);
    c.lerpColors(dark, lit, THREE.MathUtils.clamp(light * 0.9 + normal.y * 0.3, 0, 1));
    for (const p of [a, b, d]) {
      position.push(p.x, p.y, p.z);
      const mist = foot && p.y < 0 ? 0.6 : 0;
      color.push(c.r + 0.02 * mist, c.g + 0.035 * mist, c.b + 0.075 * mist);
    }
  };
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const p0 = at(i, r, peaks[i]);
    const p1 = at(i + 1, r, peaks[j]);
    const m0 = at(i + jitter[i], r * 0.93, peaks[i] * 0.45);
    const m1 = at(i + 1 + jitter[j], r * 0.93, peaks[j] * 0.45);
    const b0 = at(i, r * 0.86, -3);
    const b1 = at(i + 1, r * 0.86, -3);
    face(p0, m0, p1, false);
    face(p1, m0, m1, false);
    face(m0, b0, m1, true);
    face(m1, b0, b1, true);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    fog: false,
    side: THREE.DoubleSide,
  });
  // Les montagnes prennent aussi la teinte d'une ultime.
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, MOOD);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${MOOD_UNIFORMS}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float ridgeLight = dot(diffuseColor.rgb, vec3(0.3, 0.4, 0.5));
        diffuseColor.rgb = mix(diffuseColor.rgb, uMoodColor * ridgeLight * 1.1, uMood * 0.8);`,
      );
  };
  return new THREE.Mesh(geometry, material);
}

export function createLandscape(scene: THREE.Scene): void {
  const random = createRandom(42);

  // Prairie vallonnée, plate sous l'arène.
  const meadow = new THREE.RingGeometry(ARENA_RADIUS + 1, 95, 72, 18);
  meadow.rotateX(-Math.PI / 2);
  const p = meadow.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const out = Math.max(0, Math.hypot(x, z) - 30);
    const bump = Math.sin(x * 0.17 + 1) * Math.cos(z * 0.21) + Math.sin(x * 0.4 + z * 0.33) * 0.4;
    p.setY(i, -0.07 + bump * Math.min(1, out / 12) * 1.1 + out * 0.03);
  }
  const ground = new THREE.Mesh(
    meadow,
    new THREE.MeshStandardMaterial({ color: '#3c5a5c', flatShading: true, roughness: 1 }),
  );
  ground.receiveShadow = true;
  scene.add(ground, ridge(150, 14, 52, 3, ['#16234a', '#3b5690']));
  scene.add(ridge(108, 5, 24, 8, ['#0e1836', '#22386a']));

  // Sapins.
  const b = new Builder();
  b.add(new THREE.CylinderGeometry(0.14, 0.2, 1.2, 5), '#3a3344', { at: [0, 0.6, 0] });
  for (let k = 0; k < 4; k++)
    b.add(new THREE.ConeGeometry(1.35 - k * 0.27, 1.6, 7), k % 2 ? '#2f5a5a' : '#28504f', {
      at: [0, 1.7 + k * 0.95, 0],
      rotation: [0, k * 0.5, 0],
    });
  const count = 120;
  const trees = new THREE.InstancedMesh(
    b.build(),
    new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }),
    count,
  );
  const o = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const a = random(0, Math.PI * 2);
    // La trouée derrière l'arche principale laisse voir la vallée.
    const gate = Math.abs(THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI);
    const r = (gate < 0.16 ? 58 : 34) + random() ** 0.8 * 34;
    const s = random(1, 2);
    o.position.set(Math.sin(a) * r, Math.max(0, r - 30) * 0.03 - 0.5, Math.cos(a) * r);
    o.rotation.y = random(0, 6);
    o.scale.set(s, s * random(0.95, 1.35), s);
    o.updateMatrix();
    trees.setMatrixAt(i, o.matrix);
  }
  scene.add(trees);
}
