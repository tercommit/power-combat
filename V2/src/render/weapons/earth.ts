/** Marteau de roche : blocs assemblés autour d'un cœur en fusion, cailloux en orbite. */
import * as THREE from 'three';
import { ELEMENTS } from '../../sim/elements';
import {
  Motes,
  NOISE,
  Orbit,
  type Piece,
  Pieces,
  type Weapon,
  castPhase,
  clamp01,
  disposeGroup,
  hdr,
  rand,
  smooth,
} from './common';

const { color, core } = ELEMENTS.earth;
const HEAD_Z = 0.82;

/** Bloc taillé grossièrement : cube aux coins rabattus et bosselés, dans un cube unité. */
function rock(seed: number): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const p = geometry.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Même décalage pour les sommets confondus : la surface reste fermée.
    const id = Math.round(v.x * 50) * 7 + Math.round(v.y * 50) * 31 + Math.round(v.z * 50) * 113;
    const box = 0.56 / Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z));
    v.multiplyScalar(Math.min(box, 0.84) * (0.9 + rand(id + seed) * 0.2));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Pierre éclairée par la scène, parcourue de fissures en fusion. */
function stoneMaterial(tint: string, glow: { value: number }) {
  const material = new THREE.MeshStandardMaterial({
    color: tint,
    roughness: 0.95,
    flatShading: true,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = glow;
    shader.uniforms.uLava = { value: hdr('#ff9a2e', 1.7) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStone;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vStone = position;
        #ifdef USE_INSTANCING
          // Taille réelle, et motif différent sur chaque bloc.
          vStone *= vec3(length(instanceMatrix[0]), length(instanceMatrix[1]), length(instanceMatrix[2]));
          vStone += float(gl_InstanceID) * 3.7;
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${NOISE}\nvarying vec3 vStone;\nuniform float uGlow;\nuniform vec3 uLava;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `float ridge = abs(noise3(vStone * 13.0) - 0.5);
        float where = smoothstep(0.42, 0.62, noise3(vStone * 6.0 + 9.0) + uGlow * 0.12);
        float crack = smoothstep(0.045, 0.012, ridge) * where;
        diffuseColor.rgb *= 1.0 - 0.5 * smoothstep(0.12, 0.03, ridge) * where;
        totalEmissiveRadiance += uLava * crack * uGlow;`,
      );
  };
  material.customProgramCacheKey = () => 'earth-stone';
  return material;
}

const HANDLE: Piece[] = [-0.3, -0.14, 0.02, 0.18, 0.34, 0.5, 0.64].map((z, i) => ({
  pos: [0, 0, z],
  scale: [0.062 + (i % 2) * 0.012, 0.062 + ((i + 1) % 2) * 0.012, 0.2],
  rot: [0, 0, i * 1.1],
  delay: 0.03 + Math.abs(i - 2) * 0.05,
}));

/** Tête : deux masses de frappe et des plaques, séparées par des joints lumineux. */
const HEAD: Piece[] = [
  { pos: [0, -0.22, HEAD_Z], scale: [0.32, 0.2, 0.33], delay: 0.45, open: 0.07 },
  { pos: [0, 0.22, HEAD_Z], scale: [0.32, 0.2, 0.33], rot: [0, 0.08, 0], delay: 0.52, open: 0.07 },
  { pos: [0.1, 0, HEAD_Z + 0.09], scale: [0.19, 0.2, 0.19], delay: 0.3, open: 0.09 },
  {
    pos: [-0.1, 0, HEAD_Z + 0.09],
    scale: [0.18, 0.21, 0.19],
    rot: [0.1, 0, 0],
    delay: 0.34,
    open: 0.09,
  },
  { pos: [0.1, 0, HEAD_Z - 0.1], scale: [0.18, 0.21, 0.18], delay: 0.38, open: 0.09 },
  { pos: [-0.1, 0, HEAD_Z - 0.1], scale: [0.19, 0.2, 0.18], delay: 0.42, open: 0.09 },
  // Faces de frappe et arête du dessus.
  { pos: [0, -0.385, HEAD_Z], scale: [0.4, 0.15, 0.41], rot: [0, 0.06, 0], delay: 0.58, open: 0.1 },
  { pos: [0, 0.385, HEAD_Z], scale: [0.4, 0.15, 0.4], rot: [0, -0.08, 0], delay: 0.62, open: 0.1 },
  {
    pos: [0, 0.05, HEAD_Z + 0.22],
    scale: [0.16, 0.2, 0.12],
    rot: [0, 0, 0.5],
    delay: 0.6,
    open: 0.1,
  },
];

export function createEarthHammer(): Weapon {
  const root = new THREE.Group();
  const glow = { value: 0 };
  const handle = new Pieces(rock(3), stoneMaterial('#5d4a3c', { value: 0.35 }), HANDLE);
  const head = new Pieces(rock(1), stoneMaterial('#8a7a68', glow), HEAD, 1);
  handle.mesh.castShadow = head.mesh.castShadow = true;

  // Cœur en fusion visible entre les blocs.
  const magmaMaterial = new THREE.MeshBasicMaterial({ color: hdr(color, 2) });
  const magma = new THREE.Mesh(
    rock(9).scale(0.25, 0.7, 0.27).translate(0, 0, HEAD_Z),
    magmaMaterial,
  );
  const pebbles = new Orbit(rock(5), stoneMaterial('#9c8468', { value: 0.6 }), 10, {
    z0: HEAD_Z - 0.3,
    z1: HEAD_Z + 0.32,
    radius: 0.52,
    size: 0.062,
    speed: 0.9,
  });
  const dust = new Motes(
    new THREE.TetrahedronGeometry(1),
    new THREE.MeshBasicMaterial({ color: hdr(core, 1.2) }),
    28,
    {
      z0: HEAD_Z - 0.2,
      z1: HEAD_Z + 0.2,
      radius: 0.24,
      rise: -1.4,
      drift: 0.25,
      life: 0.8,
      size: 0.012,
      rate: 12,
    },
  );
  root.add(handle.mesh, head.mesh, magma, pebbles.mesh, dust.mesh);

  const phase = { charge: 0, burst: 0 };
  const cool = hdr('#ff8a26', 1.3);
  const hot = hdr('#ffb648', 1.9);
  return {
    root,
    update({ summon, cast, visible, time, dt }) {
      root.visible = visible;
      castPhase('earth', cast, phase);
      const heat = Math.max(phase.charge, phase.burst);
      glow.value = smooth((summon - 0.5) * 2.5) * (0.9 + 0.25 * Math.sin(time * 2.4) + heat * 0.7);
      // Les blocs s'écartent en chargeant, et sursautent à l'impact.
      const jolt = phase.burst > 0.7 ? Math.sin(((1 - phase.burst) / 0.3) * Math.PI) : 0;
      handle.update(summon);
      head.update(summon, smooth(phase.charge) * 0.7 + jolt * 0.9);
      magmaMaterial.color.lerpColors(cool, hot, clamp01(heat + 0.12 * Math.sin(time * 2.4)));
      const born = smooth((summon - 0.5) * 2.4);
      magma.position.z = HEAD_Z * (1 - born);
      magma.scale.setScalar(Math.max(1e-4, born));
      pebbles.update(summon, time, phase.charge - phase.burst * 0.8);
      dust.update(root, summon > 0.3 ? 1 : 0, (summon < 1 ? 3 : 1) + heat * 4, dt);
    },
    dispose: () => disposeGroup(root),
  };
}
