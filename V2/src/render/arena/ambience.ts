/** Brume basse en bordure, lucioles et poussières magiques. */
import * as THREE from 'three';
import { createRandom } from './geometry';
import { NOISE } from './glsl';
import { MOOD, MOOD_UNIFORMS } from './mood';

const FIREFLIES = 150;

export function createAmbience(scene: THREE.Scene): (time: number) => void {
  const time = { value: 0 };
  // Nappe : anneau au ras du sol, hors de l'arène, plus deux voiles verticaux.
  const mist = new THREE.ShaderMaterial({
    uniforms: { ...MOOD, uTime: time },
    vertexShader: /* glsl */ `
    varying vec3 vWorld;
    varying vec2 vUv;
    void main() {
      vUv = uv;
      vWorld = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
    fragmentShader: /* glsl */ `
    varying vec3 vWorld;
    varying vec2 vUv;
    uniform float uTime;
    ${MOOD_UNIFORMS}
    ${NOISE}
    void main() {
      float r = length(vWorld.xz);
      vec2 p = vWorld.xz * 0.16;
      float n = noise2(p + vec2(uTime * 0.06, uTime * 0.03));
      n = n * 0.6 + noise2(p * 2.7 - vec2(uTime * 0.05, vWorld.y * 0.9)) * 0.4;
      #ifdef VEIL
      float shape = pow(1.0 - vUv.y, 1.7) * smoothstep(0.0, 0.12, vUv.y);
      #else
      float shape = smoothstep(20.0, 23.5, r) * smoothstep(48.0, 32.0, r);
      #endif
      float alpha = smoothstep(0.28, 0.85, n) * shape * STRENGTH;
      gl_FragColor = vec4(mix(vec3(0.2, 0.32, 0.6), uMoodColor * 0.45, uMood), alpha);
    }`,
    defines: { STRENGTH: '0.55' },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const sheet = new THREE.RingGeometry(20, 48, 48, 6);
  sheet.rotateX(-Math.PI / 2);
  sheet.translate(0, 0.35, 0);
  scene.add(new THREE.Mesh(sheet, mist));
  const veil = mist.clone();
  veil.uniforms = mist.uniforms;
  veil.defines = { VEIL: '', STRENGTH: '0.6' };
  for (const [r, h] of [
    [31, 3.2],
    [58, 9],
  ]) {
    const band = new THREE.CylinderGeometry(r, r, h, 48, 2, true);
    band.translate(0, h / 2 - 0.4, 0);
    scene.add(new THREE.Mesh(band, veil));
  }

  const random = createRandom(77);
  const quad = new THREE.PlaneGeometry(1, 1);
  const flies = new THREE.InstancedBufferGeometry();
  flies.index = quad.index;
  flies.setAttribute('position', quad.attributes.position);
  const home = new Float32Array(FIREFLIES * 4);
  const tint = new Float32Array(FIREFLIES * 4);
  const colors = ['#ffd884', '#ffd884', '#8fe9ff', '#b99bff', '#8affc9'].map(
    (c) => new THREE.Color(c),
  );
  for (let i = 0; i < FIREFLIES; i++) {
    const a = random(0, Math.PI * 2);
    // Surtout en bordure ; quelques poussières discrètes au-dessus des dalles.
    const inside = i % 4 === 0;
    const r = inside ? Math.sqrt(random()) * 18 : random(19, 34);
    home.set(
      [Math.sin(a) * r, random(0.5, inside ? 5 : 4), Math.cos(a) * r, random(0, 100)],
      i * 4,
    );
    const c = colors[Math.floor(random(0, colors.length))];
    tint.set([c.r, c.g, c.b, inside ? random(0.035, 0.05) : random(0.05, 0.1)], i * 4);
  }
  flies.setAttribute('aHome', new THREE.InstancedBufferAttribute(home, 4));
  flies.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 4));
  flies.instanceCount = FIREFLIES;
  const swarm = new THREE.Mesh(
    flies,
    new THREE.ShaderMaterial({
      uniforms: { uTime: time },
      vertexShader: /* glsl */ `
      attribute vec4 aHome;
      attribute vec4 aTint;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vTint;
      void main() {
        float t = uTime * 0.25 + aHome.w;
        vec3 p = aHome.xyz + vec3(sin(t * 1.3), sin(t * 0.9 + 2.0) * 0.5, cos(t * 1.1)) * 1.2;
        p.y = max(p.y, 0.2);
        float glow = smoothstep(-0.3, 0.8, sin(t * 3.1));
        vUv = position.xy * 2.0;
        vTint = aTint.rgb * glow;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        // Au moins ~2 px au loin.
        mv.xy += position.xy * max(aTint.w * 3.0, -mv.z * 0.007);
        gl_Position = projectionMatrix * mv;
      }`,
      fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vTint;
      void main() {
        float d = length(vUv);
        float core = smoothstep(0.32, 0.12, d) * 3.0 + pow(max(0.0, 1.0 - d), 3.0) * 0.5;
        gl_FragColor = vec4(vTint * core, 1.0);
      }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  swarm.frustumCulled = false;
  scene.add(swarm);
  return (t) => {
    time.value = t;
  };
}
