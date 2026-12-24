/**
 * Particules : un seul appel de dessin. Tout le mouvement est calculé par la carte
 * graphique à partir de la naissance ; le processeur n'écrit qu'à l'émission.
 */
import * as THREE from 'three';
import { NOISE, PREMULTIPLIED, fxTime, rand } from './shared';

const MAX = 1400;
const STRIDE = 20;

export enum Shape {
  Glow,
  Spark,
  Smoke,
  Flame,
  Glint,
  Flake,
}

export interface Style {
  shape: Shape;
  color: THREE.Color;
  /** 0 = lumière pure, 1 = matière opaque (fumée). */
  opacity?: number;
  life: number;
  /** Taille à la naissance et à la mort, en mètres. */
  size: [number, number];
  gravity?: number;
  drag?: number;
  /** Étirement selon la vitesse (étincelles). */
  stretch?: number;
}

export class Particles {
  readonly mesh: THREE.Mesh;
  private readonly data = new Float32Array(MAX * STRIDE);
  private readonly buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE);
  private cursor = 0;

  constructor() {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = MAX;
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const attribute = (name: string, size: number, offset: number) =>
      geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, offset));
    attribute('aPos', 3, 0);
    attribute('aVel', 3, 3);
    attribute('aLife', 4, 6);
    attribute('aColor', 4, 10);
    attribute('aMisc', 4, 14);
    attribute('aShape', 1, 18);
    const material = new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      uniforms: { uTime: fxTime },
      vertexShader: /* glsl */ `
        attribute vec3 aPos, aVel;
        attribute vec4 aLife, aColor, aMisc;
        attribute float aShape;
        uniform float uTime;
        varying vec2 vUv;
        varying vec4 vColor;
        varying vec3 vInfo;
        void main() {
          float t = uTime - aLife.x;
          if (t < 0.0 || t >= aLife.y) { gl_Position = vec4(2, 2, 2, 1); return; }
          float k = t / aLife.y;
          float gravity = aMisc.x, drag = aMisc.y, stretch = aMisc.z, seed = aMisc.w;
          float e = drag > 0.0 ? (1.0 - exp(-drag * t)) / drag : t;
          vec3 pos = aPos + aVel * e;
          pos.y -= 0.5 * gravity * t * t;
          vec3 vel = aVel * exp(-drag * t);
          vel.y -= gravity * t;
          if (stretch > 0.0 && pos.y < 0.04 && aPos.y > 0.0) { pos.y = 0.04; vel.y = 0.0; }
          float grow = aShape > 1.5 && aShape < 3.5 ? 1.0 - (1.0 - k) * (1.0 - k) : k;
          float size = mix(aLife.z, aLife.w, grow);
          vec4 mv = viewMatrix * vec4(pos, 1.0);
          vec2 q = position.xy;
          if (stretch > 0.0) {
            vec2 dir = (viewMatrix * vec4(vel, 0.0)).xy;
            float len = length(dir);
            dir = len > 1e-4 ? dir / len : vec2(0, 1);
            mv.xy += dir * q.y * (size + len * stretch) + vec2(-dir.y, dir.x) * q.x * size;
          } else {
            float a = seed * 6.283 + (aShape > 1.5 ? (seed - 0.5) * 3.0 * t : 0.0);
            if (aShape > 3.5 && aShape < 4.5) a = seed * 0.8;
            mv.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * q * size;
          }
          gl_Position = projectionMatrix * mv;
          vUv = q;
          vColor = aColor;
          // Une bouffée contre la caméra masquerait tout l'écran.
          float near = aShape > 1.5 ? smoothstep(0.5, 1.8, -mv.z) : 1.0;
          vInfo = vec3(k, aShape, seed);
          vColor *= near;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec4 vColor;
        varying vec3 vInfo;
        ${NOISE}
        void main() {
          float k = vInfo.x, shape = vInfo.y, seed = vInfo.z;
          float d = length(vUv);
          if (d > 1.42) discard;
          float fade = min(1.0, k * 12.0) * (1.0 - k * k);
          float a;
          vec3 color = vColor.rgb;
          if (shape < 0.5) {
            a = max(0.0, exp(-d * d * 4.5) - 0.011);
          } else if (shape < 1.5) {
            a = max(0.0, 1.0 - abs(vUv.y)) * max(0.0, 1.0 - abs(vUv.x));
          } else if (shape < 2.5) {
            float n = fbm(vUv * 1.5 + seed * 37.0);
            a = smoothstep(1.0, 0.35, d + (n - 0.5) * 1.1);
            color *= 0.7 + 0.6 * n;
            fade = min(1.0, k * 6.0) * (1.0 - k) ;
          } else if (shape < 3.5) {
            float n = fbm(vUv * 1.7 + seed * 53.0 + vec2(0, -k * 1.5));
            float body = 1.05 - d - (n * 0.75 + k * 0.75);
            a = smoothstep(0.0, 0.12, body);
            float heat = clamp(body * 2.2 * (1.0 - k), 0.0, 1.0);
            color = mix(color, color.r * vec3(1.0, 0.5, 0.11) * 1.3, heat);
            fade = 1.0 - k * k * 0.6;
          } else if (shape < 4.5) {
            vec2 q = abs(vUv);
            a = max(0.0, 1.0 - d) * (0.05 / (q.x * q.y * 9.0 + 0.045)) + exp(-d * d * 30.0);
          } else {
            float m = abs(vUv.x) * 1.7 + abs(vUv.y);
            a = step(m, 1.0) * (vUv.x > 0.0 ? 1.0 : 0.55);
          }
          a *= fade;
          if (a < 0.003) discard;
          gl_FragColor = vec4(color * a, vColor.a * a);
        }`,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.renderOrder = 5;
  }

  reset(): void {
    this.data.fill(0);
    this.buffer.needsUpdate = true;
  }

  emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    s: Style,
    delay = 0,
    scale = 1,
  ): void {
    const d = this.data;
    const jitter = rand(0.75, 1.25);
    let i = this.cursor * STRIDE;
    this.cursor = (this.cursor + 1) % MAX;
    d[i++] = x;
    d[i++] = y;
    d[i++] = z;
    d[i++] = vx;
    d[i++] = vy;
    d[i++] = vz;
    d[i++] = fxTime.value + delay;
    d[i++] = s.life * rand(0.7, 1.2);
    d[i++] = s.size[0] * jitter * scale;
    d[i++] = s.size[1] * jitter * scale;
    d[i++] = s.color.r;
    d[i++] = s.color.g;
    d[i++] = s.color.b;
    d[i++] = s.opacity ?? 0;
    d[i++] = s.gravity ?? 0;
    d[i++] = s.drag ?? 0;
    d[i++] = s.stretch ?? 0;
    d[i++] = Math.random();
    d[i] = s.shape;
    this.buffer.needsUpdate = true;
  }

  /** Gerbe dans toutes les directions ; `up` ajoute une poussée vers le haut. */
  burst(
    p: THREE.Vector3Like,
    s: Style,
    n: number,
    speed: number,
    up = 0,
    spread = 0.05,
    delay = 0,
  ) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const c = rand(-1, 1);
      const r = Math.sqrt(1 - c * c);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const v = speed * rand(0.35, 1.15);
      const o = spread * Math.random();
      this.emit(p.x + x * o, p.y + c * o, p.z + z * o, x * v, c * v + up, z * v, s, delay);
    }
  }

  /** Couronne au ras du sol, qui s'écarte de `p` à partir du rayon `radius`. */
  ring(p: THREE.Vector3Like, s: Style, n: number, radius: number, speed: number, up = 0, y = 0.1) {
    const offset = Math.random() * 6;
    for (let i = 0; i < n; i++) {
      const a = offset + ((i + Math.random() * 0.6) / n) * Math.PI * 2;
      const x = Math.cos(a);
      const z = Math.sin(a);
      const r = radius * rand(0.8, 1.1);
      const v = speed * rand(0.7, 1.2);
      this.emit(p.x + x * r, y, p.z + z * r, x * v, up * rand(0.4, 1.2), z * v, s);
    }
  }
}
