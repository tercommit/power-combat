/** Marques et ondes au sol, dessinées par un seul shader instancié. */
import * as THREE from 'three';
import { NOISE, PREMULTIPLIED, fxTime } from './shared';

const MAX = 32;

export enum Mark {
  Scorch,
  Frost,
  Lightning,
  /** Onde de choc qui s'élargit jusqu'au rayon donné. */
  Shock,
  /** Tourbillon de poussière lumineuse. */
  Swirl,
}

export class Decals {
  readonly mesh: THREE.Mesh;
  private readonly place = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly info = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly color = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  private cursor = 0;

  constructor() {
    const geometry = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(2, 2, 4, 4).rotateX(-Math.PI / 2);
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setIndex(plane.getIndex());
    geometry.instanceCount = MAX;
    geometry.setAttribute('aPlace', this.place);
    geometry.setAttribute('aInfo', this.info);
    geometry.setAttribute('aTint', this.color);
    const material = new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      uniforms: { uTime: fxTime },
      vertexShader: /* glsl */ `
        attribute vec4 aPlace, aInfo;
        attribute vec3 aTint;
        uniform float uTime;
        varying vec2 vP;
        varying vec4 vInfo;
        varying vec3 vTint;
        void main() {
          float t = uTime - aInfo.x;
          if (t < 0.0 || t >= aInfo.y) { gl_Position = vec4(2, 2, 2, 1); return; }
          vP = position.xz;
          vInfo = vec4(t, t / aInfo.y, aInfo.z, aInfo.w);
          vTint = aTint;
          vec3 p = aPlace.xyz + vec3(position.x, 0.0, position.z) * aPlace.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        varying vec4 vInfo;
        varying vec3 vTint;
        ${NOISE}
        void main() {
          float t = vInfo.x, k = vInfo.y, type = vInfo.z, seed = vInfo.w * 40.0;
          float d = length(vP);
          if (d > 1.0) discard;
          float a = atan(vP.y, vP.x);
          float n = fbm(vP * 3.0 + seed);
          vec3 glow = vec3(0.0);
          float cover = 0.0;
          float out_ = 1.0 - smoothstep(0.6, 1.0, k);
          if (type < 0.5) {
            // Brûlure : sol noirci, veines de braise qui refroidissent.
            float body = smoothstep(0.95, 0.35, d + (n - 0.5) * 0.9);
            cover = body * 0.78 * out_;
            float vein = 1.0 - smoothstep(0.0, 0.07, abs(fbm(vP * 5.0 + seed + 9.0) - 0.48));
            float heat = exp(-t * 1.5);
            glow = vTint * (vein * body * heat * 2.6 + body * exp(-t * 7.0) * 0.5);
          } else if (type < 1.5) {
            // Givre : aiguilles rayonnantes, qui s'étendent puis fondent.
            float spread = 1.0 - exp(-t * 9.0);
            float needles = vnoise(vec2(a * 9.0 + seed, d * 2.0)) * 0.5 + vnoise(vec2(a * 23.0, seed)) * 0.3;
            float edge = spread * (0.62 + needles * 0.5);
            float body = smoothstep(edge, edge - 0.3, d);
            float crystal = 1.0 - smoothstep(0.0, 0.06, abs(vnoise(vP * 9.0 + seed) - 0.5));
            cover = body * (0.32 + 0.25 * n) * out_;
            float rim = smoothstep(0.16, 0.0, abs(d - edge + 0.08)) * exp(-t * 3.0);
            glow = (vTint * (0.28 + 0.35 * crystal) + 0.12) * cover * 1.5 + vTint * rim * 1.6;
          } else if (type < 2.5) {
            // Foudre : figure de Lichtenberg.
            float bend = (fbm(vec2(d * 4.0, seed)) - 0.5) * 2.2 + (vnoise(vP * 7.0 + seed) - 0.5) * 0.9;
            float s = abs(fract((a + bend) * 7.0 / 6.2832) - 0.5) * 6.2832 / 7.0 * d;
            float s2 = abs(fract((a + bend * 1.8 + 0.3) * 13.0 / 6.2832) - 0.5) * 6.2832 / 13.0 * d;
            float lines = (1.0 - smoothstep(0.0, 0.045 * (1.1 - d), s)) +
              (1.0 - smoothstep(0.0, 0.03, s2)) * smoothstep(0.35, 0.5, d) * 0.7;
            lines *= smoothstep(1.0, 0.5, d + n * 0.4);
            cover = clamp(lines + smoothstep(0.4, 0.0, d), 0.0, 1.0) * 0.6 * out_;
            glow = vTint * lines * (3.2 * exp(-t * 4.0) + 0.35 * out_ * exp(-t));
          } else if (type < 3.5) {
            float e = 1.0 - pow(1.0 - k, 3.0);
            float r = 0.08 + e * 0.86;
            float w = (0.02 + 0.1 * (1.0 - k)) * (0.5 + n);
            float inside = smoothstep(r - w * 2.2, r, d) * smoothstep(r + 0.05, r, d);
            glow = vTint * inside * (0.3 + 1.4 * n * n) * (1.0 - k) * 1.5;
            cover = inside * 0.35 * (1.0 - k);
          } else {
            float arms = fract((a * 3.0 / 6.2832) + log(d + 0.05) * 1.1 + t * 1.3);
            float body = smoothstep(0.0, 0.5, arms) * smoothstep(1.0, 0.75, arms);
            body *= smoothstep(1.0, 0.5, d) * smoothstep(0.05, 0.3, d) * (0.4 + n);
            glow = vTint * body * sin(3.1416 * min(1.0, k)) * 0.5;
          }
          gl_FragColor = vec4(glow, cover);
        }`,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.renderOrder = 1;
  }

  reset(): void {
    this.info.array.fill(0);
    this.info.needsUpdate = true;
  }

  add(
    x: number,
    z: number,
    type: Mark,
    radius: number,
    life: number,
    color: THREE.Color,
    delay = 0,
  ) {
    const i = this.cursor;
    this.cursor = (i + 1) % MAX;
    this.place.setXYZW(i, x, 0.03 + i * 0.0006, z, radius);
    this.info.setXYZW(i, fxTime.value + delay, life, type, Math.random());
    this.color.setXYZ(i, color.r, color.g, color.b);
    this.place.needsUpdate = this.info.needsUpdate = this.color.needsUpdate = true;
  }
}
