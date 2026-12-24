/** Épée dont la lame est une flamme : noyau facetté, langues de feu, garde incandescente. */
import * as THREE from 'three';
import { ELEMENTS } from '../../sim/elements';
import {
  Motes,
  NOISE,
  Pieces,
  type Weapon,
  castPhase,
  clamp01,
  disposeGroup,
  hdr,
  smooth,
} from './common';

const BASE = 0.13;
const LENGTH = 1.12;
const { color } = ELEMENTS.fire;

const uniforms = () => ({
  uTime: { value: 0 },
  uGrow: { value: 0 },
  uHeat: { value: 0 },
  /** Retard des flammes sur la lame, dans le repère de l'arme. */
  uBend: { value: new THREE.Vector3() },
  uHot: { value: hdr('#ffd873', 1.7) },
  uMid: { value: hdr('#ff5a12', 1.7) },
  uDark: { value: hdr('#c01a04', 1) },
});

/** Langues de feu : plan axial toujours tourné vers la caméra, découpé par le bruit. */
const flameMaterial = (shared: ReturnType<typeof uniforms>) =>
  new THREE.ShaderMaterial({
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform vec3 uBend;
      uniform float uHeat;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        float y = uv.y;
        vec3 axis = vec3(0.0, 0.0, ${(BASE - 0.05).toFixed(2)} + y * ${(LENGTH * 1.22).toFixed(2)});
        axis += uBend * y * y;
        vec4 mv = modelViewMatrix * vec4(axis, 1.0);
        vec3 dir = normalize(mat3(modelViewMatrix) * (vec3(0.0, 0.0, 1.0) + uBend * 2.0 * y));
        vec3 side = normalize(cross(dir, mv.xyz) + 1e-5);
        mv.xyz += side * position.x * (0.23 + 0.07 * uHeat);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      uniform float uTime, uGrow, uHeat;
      uniform vec3 uHot, uMid, uDark;
      varying vec2 vUv;
      void main() {
        float x = vUv.x * 2.0 - 1.0;
        float y = vUv.y;
        float t = uTime * (2.6 + uHeat);
        float big = noise3(vec3(x * 1.6, y * 4.0 - t, uTime * 0.7)) - 0.5;
        float fine = noise3(vec3(x * 4.5, y * 9.0 - t * 1.9, uTime * 1.3 + 7.0)) - 0.5;
        x += big * 0.9 * smoothstep(0.05, 0.8, y);
        // Silhouette d'épée : pleine à la garde, effilée au bout.
        float width = 0.62 * pow(max(0.0, 1.0 - y), 0.55) * smoothstep(-0.05, 0.1, y);
        float heat = 1.0 - abs(x) / max(width, 0.001);
        heat += fine * 1.15 + big * 0.35 - smoothstep(0.55, 1.0, y) * 0.35;
        // Front de formation : la flamme court de la garde vers la pointe.
        heat -= smoothstep(uGrow - 0.12, uGrow + 0.05, y * 0.98) * 3.0;
        // Aplats nets, dans le style low poly.
        float outer = smoothstep(0.02, 0.1, heat);
        vec3 c = mix(uDark, uMid, smoothstep(0.2, 0.32, heat));
        c = mix(c, uHot, smoothstep(0.62, 0.74, heat));
        gl_FragColor = vec4(c * (1.0 + uHeat * 0.5), outer * 0.92);
        if (gl_FragColor.a < 0.02) discard;
      }
    `,
  });

/** Noyau solide de la lame, qui ondule comme du métal en fusion. */
const coreMaterial = (shared: ReturnType<typeof uniforms>) =>
  new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */ `
      ${NOISE}
      uniform float uTime, uHeat;
      uniform vec3 uBend;
      varying vec3 vView;
      varying float vY;
      void main() {
        float y = clamp((position.z - ${BASE.toFixed(2)}) / ${LENGTH.toFixed(2)}, 0.0, 1.0);
        vY = y;
        vec3 p = position;
        float n = noise3(vec3(position.xy * 9.0, y * 5.0 - uTime * 3.0)) - 0.5;
        p.xy *= 1.0 + n * 0.9 + uHeat * 0.35;
        p.x += (noise3(vec3(y * 3.0 - uTime * 2.0, 3.0, 1.0)) - 0.5) * 0.09 * y;
        p += uBend * y * y * 0.6;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vView = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uGrow, uHeat;
      uniform vec3 uHot, uMid;
      varying vec3 vView;
      varying float vY;
      void main() {
        if (vY > uGrow * 1.02 - 0.01) discard;
        vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
        float facet = abs(n.x) * 0.6 + abs(n.y) * 0.4;
        vec3 c = mix(uHot, uMid * 1.3, clamp(facet * 0.8 + vY * 0.55, 0.0, 1.0));
        float edge = smoothstep(uGrow - 0.1, uGrow, vY) * (1.0 - step(0.999, uGrow));
        gl_FragColor = vec4(mix(c, uHot * 1.5, edge) * (1.0 + uHeat * 0.6), 1.0);
      }
    `,
  });

/** Garde et pommeau : métal sombre, incandescent près de la lame. */
const HILT = [
  // Poignée.
  { pos: [0, 0, -0.03], scale: [0.036, 0.04, 0.17], delay: 0 },
  // Pommeau.
  { pos: [0, 0, -0.17], scale: [0.06, 0.06, 0.06], rot: [0.6, 0.6, 0], delay: 0.05 },
  // Quillons en griffes, relevés vers la pointe.
  { pos: [0, 0, 0.1], scale: [0.075, 0.1, 0.07], delay: 0.12, open: 0.02 },
  { pos: [0, 0.095, 0.115], scale: [0.045, 0.13, 0.05], rot: [0.35, 0, 0], delay: 0.2, open: 0.04 },
  {
    pos: [0, -0.095, 0.115],
    scale: [0.045, 0.13, 0.05],
    rot: [-0.35, 0, 0],
    delay: 0.26,
    open: 0.04,
  },
  { pos: [0, 0.175, 0.175], scale: [0.035, 0.12, 0.035], rot: [1, 0, 0], delay: 0.34, open: 0.06 },
  { pos: [0, -0.175, 0.175], scale: [0.035, 0.12, 0.035], rot: [-1, 0, 0], delay: 0.4, open: 0.06 },
] satisfies ConstructorParameters<typeof Pieces>[2];

const hiltMaterial = (glow: { value: number }) => {
  const material = new THREE.MeshStandardMaterial({
    color: '#3a2220',
    roughness: 0.5,
    metalness: 0.3,
    flatShading: true,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = glow;
    shader.uniforms.uEmber = { value: hdr(color, 1) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vLocal = (instanceMatrix * vec4(position, 1.0)).xyz;
        #else
          vLocal = position;
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${NOISE}\nvarying vec3 vLocal;\nuniform float uGlow;\nuniform vec3 uEmber;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `float ember = smoothstep(0.02, 0.17, vLocal.z) * (0.7 + 0.6 * noise3(vLocal * 40.0));
        totalEmissiveRadiance += uEmber * ember * uGlow;`,
      );
  };
  material.customProgramCacheKey = () => 'fire-hilt';
  return material;
};

export function createFireSword(): Weapon {
  const root = new THREE.Group();
  const shared = uniforms();
  const glow = { value: 0 };

  const hilt = new Pieces(new THREE.BoxGeometry(1, 1, 1), hiltMaterial(glow), HILT, 0.5);

  // Losange aplati, plus large à la base, avec assez d'anneaux pour onduler.
  const bladeShape = new THREE.CylinderGeometry(1, 1, 1, 4, 9);
  bladeShape.rotateX(Math.PI / 2);
  const position = bladeShape.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const y = position.getZ(i) + 0.5;
    const w = (0.055 + 0.02 * Math.sin(y * Math.PI * 1.4)) * Math.pow(1 - y, 0.6) + 0.002;
    position.setXYZ(i, position.getX(i) * w * 0.55, position.getY(i) * w, BASE + y * LENGTH);
  }
  const blade = new THREE.Mesh(bladeShape, coreMaterial(shared));
  blade.frustumCulled = false;

  const flames = new THREE.Mesh(new THREE.PlaneGeometry(2, 1, 2, 12), flameMaterial(shared));
  flames.frustumCulled = false;
  flames.renderOrder = 2;

  const embers = new Motes(
    new THREE.OctahedronGeometry(1),
    new THREE.MeshBasicMaterial({ color: hdr(color, 3.2) }),
    46,
    { z0: 0.15, z1: 1.25, radius: 0.05, rise: 2.2, drift: 0.35, life: 0.8, size: 0.011, rate: 26 },
  );
  root.add(hilt.mesh, blade, flames, embers.mesh);

  const phase = { charge: 0, burst: 0 };
  const tip = new THREE.Vector3();
  const lastTip = new THREE.Vector3();
  const lag = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  let started = false;
  return {
    root,
    update({ summon, cast, visible, time, dt }) {
      root.visible = visible;
      castPhase('fire', cast, phase);
      const heat = Math.max(phase.charge, phase.burst);
      hilt.update(summon, phase.charge * 0.6);
      glow.value = smooth(summon * 1.4 - 0.3) * (1.5 + 0.4 * Math.sin(time * 7) + heat * 2.5);

      shared.uTime.value = time;
      shared.uGrow.value = smooth((summon - 0.4) / 0.6);
      shared.uHeat.value = THREE.MathUtils.damp(shared.uHeat.value, heat, 18, dt);

      // Les flammes traînent derrière la pointe et montent toujours un peu.
      root.updateWorldMatrix(true, false);
      tip.set(0, 0, BASE + LENGTH).applyMatrix4(root.matrixWorld);
      if (!started || summon < 0.4) lastTip.copy(tip);
      started = true;
      lag.subVectors(lastTip, tip).multiplyScalar(0.05 / Math.max(dt, 0.004));
      lag.y += 0.07;
      lag.clampLength(0, 0.42);
      lastTip.copy(tip);
      root.getWorldQuaternion(turn).invert();
      lag.applyQuaternion(turn);
      shared.uBend.value.lerp(lag, 1 - Math.exp(-14 * dt));

      const forming = summon < 1 ? 2.5 : 1;
      embers.update(root, clamp01(shared.uGrow.value), forming + heat * 4, dt);
    },
    dispose: () => disposeGroup(root),
  };
}
