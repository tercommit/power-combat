/** Bouquets de cristaux luisants, à la couleur de chaque élément. */
import * as THREE from 'three';
import { ELEMENTS, ELEMENT_ORDER } from '../../sim/elements';
import { createRandom } from './geometry';
import { MOOD, MOOD_UNIFORMS } from './mood';
import { MONOLITH_RADIUS, monolithAngle } from './ruins';

/** Cristal hexagonal pointu : base en y = 0, hauteur 1, à facettes. */
export function crystalGeometry(sides = 6): THREE.BufferGeometry {
  const profile = [
    [0.1, -0.1],
    [0.17, 0.08],
    [0.15, 0.72],
    [0, 1],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const geometry = new THREE.LatheGeometry(profile, sides).toNonIndexed();
  geometry.computeVertexNormals();
  return geometry;
}

const VERTEX = /* glsl */ `
attribute vec4 aTint; // couleur, phase
varying vec3 vTint;
varying vec3 vNormal;
varying vec3 vView;
varying float vHeight;
varying float vPulse;
uniform float uTime;
${MOOD_UNIFORMS}
#include <fog_pars_vertex>
void main() {
  vTint = mix(aTint.rgb, uMoodColor * 1.2, uMood * 0.75);
  vHeight = position.y;
  vPulse = 0.78 + 0.22 * sin(uTime * 0.9 + aTint.w) + uMood * (0.5 + 0.3 * sin(uTime * 3.0 - position.y * 2.0));
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vNormal = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
  vView = -mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
varying vec3 vTint;
varying vec3 vNormal;
varying vec3 vView;
varying float vHeight;
varying float vPulse;
#include <fog_pars_fragment>
void main() {
  vec3 n = normalize(vNormal);
  float facing = min(1.0, abs(dot(n, normalize(vView))));
  float facet = 0.55 + 0.45 * n.y + 0.25 * n.x;
  // Cœur lumineux vu à travers les facettes de face, bords colorés et profonds.
  float core = pow(facing, 3.0) * smoothstep(1.05, 0.1, vHeight);
  vec3 color = vTint * (0.28 + 0.5 * facet);
  color += vTint * core * 1.7 * vPulse;
  color += mix(vTint, vec3(1.0), 0.6) * pow(1.0 - facing, 3.0) * 0.7;
  gl_FragColor = vec4(color, 1.0);
  #include <fog_fragment>
}`;

export function createCrystals(scene: THREE.Scene): (time: number) => void {
  const random = createRandom(5);
  const matrices: THREE.Matrix4[] = [];
  const tints: number[] = [];
  const o = new THREE.Object3D();
  const color = new THREE.Color();
  const cluster = (x: number, z: number, size: number, count: number, tint: string) => {
    const phase = random(0, 6);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + random(-0.4, 0.4);
      const lean = i === 0 ? 0.08 : random(0.25, 0.75);
      const h = size * (i === 0 ? 1.25 : random(0.4, 0.85));
      o.position.set(x + Math.sin(a) * lean * size * 0.4, 0, z + Math.cos(a) * lean * size * 0.4);
      o.rotation.set(0, 0, 0);
      o.rotateY(a);
      o.rotateX(lean);
      o.scale.set(h * random(0.9, 1.35), h, h * random(0.9, 1.35));
      o.updateMatrix();
      matrices.push(o.matrix.clone());
      color.set(tint);
      tints.push(color.r, color.g, color.b, phase + random(-0.4, 0.4));
    }
  };
  ELEMENT_ORDER.forEach((id, i) => {
    const tint = ELEMENTS[id].color;
    const a = monolithAngle(i);
    const around = (da: number, r: number, size: number, count: number) =>
      cluster(Math.sin(a + da) * r, Math.cos(a + da) * r, size, count, tint);
    around(0.085, MONOLITH_RADIUS - 0.2, 1.7, 7);
    around(-0.09, MONOLITH_RADIUS + 0.4, 2.2, 8);
    around(0.17, MONOLITH_RADIUS + 1.6, 1.1, 5);
    around(-0.2, MONOLITH_RADIUS - 1.6, 0.7, 5);
  });
  // Quelques pousses isolées dans les ruines, plus rares vers le lointain.
  for (let i = 0; i < 16; i++) {
    const a = random(0, Math.PI * 2);
    const r = i < 9 ? random(27.5, 32) : random(33, 46);
    const tint = ELEMENTS[ELEMENT_ORDER[i % 5]].color;
    cluster(Math.sin(a) * r, Math.cos(a) * r, i < 9 ? random(0.7, 1.4) : random(1.6, 3), 5, tint);
  }

  const time = { value: 0 };
  const geometry = crystalGeometry();
  geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(tints), 4));
  const mesh = new THREE.InstancedMesh(
    geometry,
    new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...MOOD, uTime: time },
      fog: true,
    }),
    matrices.length,
  );
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.frustumCulled = false;
  scene.add(mesh);
  return (t) => {
    time.value = t;
  };
}
