/** Sceaux magiques : cibles flottantes, et cercle de vie sous chaque mannequin. */
import * as THREE from 'three';
import { DISC_RADIUS } from '../../sim/targets';
import { NOISE, RUNES } from './glsl';

const FACE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uSeed;
uniform float uBreak;
${NOISE}
${RUNES}
void main() {
  vec2 p = vUv * 1.0;
  float r = length(p);
  if (uBreak > 0.0 && noise2(p * 6.0 + uSeed) * 0.5 + (1.0 - r) * 0.5 > 1.0 - uBreak) discard;
  float a = atan(p.y, p.x);
  // Cible : fond sombre, anneau écarlate, cœur doré. Contrasté de jour comme de nuit.
  vec3 color = vec3(0.07, 0.03, 0.12);
  color = mix(color, vec3(0.8, 0.02, 0.05), stroke(abs(r - 0.56), 0.1));
  color = mix(color, vec3(1.3, 0.8, 0.22), stroke(r, 0.2));
  color = mix(color, vec3(0.1, 0.03, 0.12), stroke(r, 0.07) );
  // Couronne de runes qui tourne lentement.
  float turn = a / 6.2831853 * 12.0 + uTime * 0.35;
  float cell = floor(turn);
  vec2 uv = vec2(0.5 - fract(turn), (r - 0.81) / 0.22);
  if (abs(uv.y) < 0.5) {
    float d = min(rune(uv, mod(cell, 12.0) + uSeed), 0.15);
    color += vec3(1.9, 1.15, 0.4) * stroke(d, 0.07);
  }
  // Rayons fins entre le cœur et l'anneau, en sens inverse.
  float ray = abs(fract(a / 6.2831853 * 8.0 - uTime * 0.12) - 0.5) / 8.0 * 6.28 * r;
  color += vec3(1.5, 0.85, 0.35) * stroke(ray, 0.012) * step(0.26, r) * step(r, 0.43);
  color += vec3(1.6, 1.0, 0.4) * (stroke(abs(r - 0.69), 0.012) + stroke(abs(r - 0.43), 0.012));
  float edge = uBreak * smoothstep(0.12, 0.0, abs(1.0 - uBreak - noise2(p * 6.0 + uSeed) * 0.5 - (1.0 - r) * 0.5));
  gl_FragColor = vec4(color + vec3(2.5, 1.4, 0.5) * edge, 1.0);
}`;

const SEGMENTS = 8;
const _object = new THREE.Object3D();

/** Disque flottant : face gravée, cadre en huit segments, trois cristaux en orbite. */
export class FloatingSeal {
  readonly root = new THREE.Group();
  private readonly uniforms: Record<'uTime' | 'uSeed' | 'uBreak', { value: number }>;
  private readonly rim: THREE.InstancedMesh;
  private readonly orbit = new THREE.Group();
  /** 0 = brisé, 1 = entier. */
  private whole = 1;

  constructor(seed: number, time: { value: number }) {
    this.uniforms = { uTime: time, uSeed: { value: seed * 13 }, uBreak: { value: 0 } };
    const face = new THREE.Mesh(
      new THREE.CircleGeometry(DISC_RADIUS * 0.95, 32),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
        fragmentShader: FACE_FRAGMENT,
        side: THREE.DoubleSide,
      }),
    );
    const arc = (Math.PI * 2) / SEGMENTS;
    const piece = new THREE.TorusGeometry(DISC_RADIUS, 0.055, 5, 3, arc * 0.92);
    piece.rotateZ(-arc * 0.46);
    this.rim = new THREE.InstancedMesh(
      piece,
      new THREE.MeshStandardMaterial({
        color: '#e8c987',
        emissive: '#8a5a1c',
        emissiveIntensity: 0.55,
        flatShading: true,
        roughness: 0.55,
      }),
      SEGMENTS,
    );
    this.rim.castShadow = true;
    this.rim.frustumCulled = false;
    const gem = new THREE.OctahedronGeometry(0.07).scale(1, 1.7, 1);
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 0.12, 0.2) });
    for (let i = 0; i < 3; i++) {
      const crystal = new THREE.Mesh(gem, glow);
      const a = (i / 3) * Math.PI * 2;
      crystal.position.set(Math.cos(a) * 0.78, Math.sin(a) * 0.78, 0);
      crystal.rotation.z = a - Math.PI / 2;
      this.orbit.add(crystal);
    }
    this.root.add(face, this.rim, this.orbit);
  }

  update(up: boolean, dt: number): void {
    this.whole = THREE.MathUtils.clamp(this.whole + (up ? dt / 0.55 : -dt / 0.5), 0, 1);
    this.root.visible = this.whole > 0;
    if (!this.root.visible) return;
    const gone = 1 - this.whole;
    this.uniforms.uBreak.value = gone;
    this.orbit.rotation.z += dt * (0.5 + gone * 6);
    this.orbit.scale.setScalar(up ? this.whole : 1 + gone * 1.2);
    for (const crystal of this.orbit.children) crystal.scale.setScalar(Math.max(0.001, this.whole));
    const time = this.uniforms.uTime.value;
    for (let i = 0; i < SEGMENTS; i++) {
      const a = (i / SEGMENTS) * Math.PI * 2 + time * 0.1;
      // Les segments s'écartent en tournant, et se rassemblent au retour.
      const out = gone * (1.1 + (i % 3) * 0.35);
      _object.position.set(
        Math.cos(a) * out,
        Math.sin(a) * out - (up ? 0 : gone * gone * 0.8),
        out * ((i % 2) - 0.5) * 0.7,
      );
      _object.rotation.set(gone * (i % 2 ? 3 : -2.4), gone * 2, a);
      _object.scale.setScalar(Math.max(0.001, Math.min(1, this.whole * 1.6)));
      _object.updateMatrix();
      this.rim.setMatrixAt(i, _object.matrix);
    }
    this.rim.instanceMatrix.needsUpdate = true;
  }
}

/** Cercles au sol : l'arc doré montre la vie restante, puis le retour après un K.O. */
export class LifeCircles {
  private readonly mesh: THREE.InstancedMesh;
  private readonly state: THREE.InstancedBufferAttribute;

  constructor(scene: THREE.Scene, count: number, time: { value: number }) {
    const geometry = new THREE.PlaneGeometry(1.7, 1.7);
    geometry.rotateX(-Math.PI / 2);
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    this.state.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aState', this.state);
    this.mesh = new THREE.InstancedMesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: { uTime: time },
        vertexShader: /* glsl */ `
        attribute vec3 aState; // arc (0 à 1), éveillé (0 ou 1), éclat
        varying vec2 vUv;
        varying vec3 vState;
        void main() {
          vUv = uv * 2.0 - 1.0;
          vState = aState;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
        fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vState;
        uniform float uTime;
        ${NOISE}
        ${RUNES}
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float a = atan(vUv.x, vUv.y);
          float full = step(abs(a) / 3.14159265, vState.x);
          vec3 gold = mix(vec3(0.45, 0.6, 1.0), vec3(1.0, 0.6, 0.2), vState.y);
          float arc = stroke(abs(r - 0.86), 0.035);
          vec3 color = gold * arc * (0.12 + full * 1.0);
          float turn = a / 6.2831853 * 10.0 + uTime * 0.12;
          vec2 uv = vec2(0.5 - fract(turn), (r - 0.66) / 0.24);
          if (abs(uv.y) < 0.5)
            color += gold * stroke(min(rune(uv, mod(floor(turn), 10.0) + 20.0), 0.15), 0.05) * 0.5;
          color += gold * stroke(abs(r - 0.5), 0.012) * 0.5;
          color += gold * (0.1 + vState.z * 0.9) * pow(1.0 - r, 1.5);
          gl_FragColor = vec4(color, 1.0);
        }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      count,
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  set(i: number, x: number, z: number, arc: number, awake: boolean, glow: number): void {
    _object.position.set(x, 0.012, z);
    // Le milieu de l'arc fait face au centre de l'arène, donc au joueur.
    _object.rotation.set(0, Math.atan2(x, z), 0);
    _object.scale.setScalar(1);
    _object.updateMatrix();
    this.mesh.setMatrixAt(i, _object.matrix);
    this.state.setXYZ(i, arc, awake ? 1 : 0, glow);
  }

  update(): void {
    this.mesh.instanceMatrix.needsUpdate = this.state.needsUpdate = true;
  }
}
