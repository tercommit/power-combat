/** Foudre : éclairs ramifiés, redessinés plusieurs fois avec fondu. */
import * as THREE from 'three';
import type { SimEvent, World } from '../../sim/world';
import type { Fx, FxModule } from './context';
import { Mark } from './decals';
import { Shape, type Style } from './particles';
import { COLOR, PREMULTIPLIED, fxTime, hdr, rand } from './shared';

const MAX = 900;
const STRIDE = 16;
const STRIKES = 4;
const INTERVAL = 0.065;
const MAX_NODES = 40;

export const BOLT_SPARK: Style = {
  shape: Shape.Spark,
  color: hdr('#b79cff', 5),
  life: 0.45,
  size: [0.02, 0.005],
  gravity: 9,
  drag: 1.2,
  stretch: 0.035,
};
export const BOLT_GLOW: Style = {
  shape: Shape.Glow,
  color: hdr('#7a48ff', 0.9),
  life: 0.32,
  size: [0.4, 0.65],
};
export const BOLT_MOTE: Style = {
  shape: Shape.Glint,
  color: hdr('#b9a2ff', 3),
  life: 0.8,
  size: [0.1, 0.02],
  gravity: -0.5,
  drag: 2.5,
};

interface Strike {
  points: THREE.Vector3[];
  count: number;
  left: number;
  wait: number;
}

const _origin = new THREE.Vector3();

export class LightningFx implements FxModule {
  readonly root = new THREE.Group();
  private readonly data = new Float32Array(MAX * STRIDE);
  private readonly buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE);
  private cursor = 0;
  private readonly strikes: Strike[] = Array.from({ length: 2 }, () => ({
    points: Array.from({ length: 5 }, () => new THREE.Vector3()),
    count: 0,
    left: 0,
    wait: 0,
  }));
  private next = 0;
  private readonly nodes = Array.from({ length: MAX_NODES }, () => new THREE.Vector3());
  private readonly forks = Array.from({ length: 6 }, () => new THREE.Vector3());
  private readonly along = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly lift = new THREE.Vector3();
  private readonly end = new THREE.Vector3();
  private readonly start = new THREE.Vector3();

  constructor(private readonly fx: Fx) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = MAX;
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    ['aP0', 'aP1', 'aP2', 'aP3'].forEach((name, i) =>
      geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 3, i * 3)),
    );
    geometry.setAttribute('aInfo', new THREE.InterleavedBufferAttribute(this.buffer, 4, 12));
    const material = new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      side: THREE.DoubleSide,
      uniforms: { uTime: fxTime },
      vertexShader: /* glsl */ `
        attribute vec3 aP0, aP1, aP2, aP3;
        attribute vec4 aInfo; // naissance, durée, largeur, intensité
        uniform float uTime;
        varying float vSide, vGlow;
        vec2 direction(vec3 a, vec3 b) {
          vec2 d = (viewMatrix * vec4(b - a, 0.0)).xy;
          return d / max(length(d), 1e-5);
        }
        void main() {
          float t = uTime - aInfo.x;
          if (t < 0.0 || t >= aInfo.y) { gl_Position = vec4(2, 2, 2, 1); return; }
          bool last = position.x > 0.5;
          vec2 d = direction(aP1, aP2);
          vec2 other = last ? direction(aP2, aP3) : direction(aP0, aP1);
          // Onglet : les segments se raccordent sans trou ni recouvrement.
          vec2 n = d + other;
          n = length(n) > 0.6 ? normalize(n) : d;
          n = vec2(-n.y, n.x) / max(0.55, dot(n, d));
          vec4 mv = viewMatrix * vec4(last ? aP2 : aP1, 1.0);
          // Largeur minimale à l'écran, pour rester lisible de loin.
          float width = max(aInfo.z, -mv.z * 0.011 * step(0.09, aInfo.z));
          mv.xy += n * position.y * width;
          gl_Position = projectionMatrix * mv;
          vSide = position.y;
          float k = t / aInfo.y;
          // Vu dans l'axe, l'éclair s'empile sur lui-même : on l'atténue pour garder son tracé.
          vec3 along = (viewMatrix * vec4(aP2 - aP1, 0.0)).xyz;
          float side = smoothstep(0.0, 0.6, length(along.xy) / max(length(along), 1e-4));
          vGlow = mix(0.22, 1.0, side) * aInfo.w * (1.0 - k) * (1.0 - k) * min(1.0, 0.6 + t * 20.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vSide, vGlow;
        void main() {
          float x = abs(vSide);
          float core = smoothstep(0.2, 0.09, x);
          float halo = pow(1.0 - x, 3.0);
          vec3 c = vec3(0.30, 0.09, 1.0) * halo * 1.1 + vec3(0.95, 0.85, 1.0) * core * 2.2;
          gl_FragColor = vec4(c * vGlow, 0.0);
        }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 7;
    this.root.add(mesh);
  }

  bolt(points: readonly THREE.Vector3Like[], hand: THREE.Vector3): void {
    const { particles, decals, lights, shake } = this.fx;
    const strike = this.strikes[this.next];
    this.next = (this.next + 1) % this.strikes.length;
    strike.count = Math.min(points.length, strike.points.length);
    for (let i = 0; i < strike.count; i++) strike.points[i].copy(i ? points[i] : hand);
    strike.left = STRIKES;
    strike.wait = 0;
    for (let i = 1; i < strike.count; i++) {
      const p = strike.points[i];
      particles.burst(p, BOLT_SPARK, 26, 5, 1.5);
      particles.burst(p, BOLT_GLOW, 1, 0);
      particles.burst(p, BOLT_MOTE, 7, 1.6, 0.6, 0.3);
      const above = p.y < 1.8;
      if (above) decals.add(p.x, p.z, Mark.Lightning, i === 1 ? 1.25 : 0.95, 3.5, MARK);
      lights.add({ x: p.x, y: p.y + 0.5, z: p.z }, COLOR.lightning, i === 1 ? 17 : 11, 0.5, 9);
    }
    particles.burst(hand, BOLT_SPARK, 10, 3);
    particles.burst(hand, BOLT_MOTE, 4, 1);
    shake(0.028);
  }

  private segment(i: number, count: number, width: number, glow: number, life: number): void {
    const n = this.nodes;
    const d = this.data;
    const o = this.cursor * STRIDE;
    this.cursor = (this.cursor + 1) % MAX;
    n[Math.max(0, i - 1)].toArray(d, o);
    n[i].toArray(d, o + 3);
    n[i + 1].toArray(d, o + 6);
    n[Math.min(count - 1, i + 2)].toArray(d, o + 9);
    d[o + 12] = fxTime.value;
    d[o + 13] = life;
    d[o + 14] = width;
    d[o + 15] = glow;
  }

  /** Ligne brisée entre deux points, écartée surtout en son milieu. */
  private path(a: THREE.Vector3, b: THREE.Vector3, count: number, amplitude: number): void {
    this.dir.copy(b).sub(a).normalize();
    this.side.set(-this.dir.z, 0, this.dir.x);
    if (this.side.lengthSq() < 0.01) this.side.set(1, 0, 0);
    this.side.normalize();
    this.lift.crossVectors(this.dir, this.side);
    const bow = rand(-0.6, 0.6) * amplitude;
    const phase = rand(0, 6);
    for (let i = 0; i < count; i++) {
      const k = i / (count - 1);
      const free = Math.min(1, 5 * k * (1 - k));
      const wave = Math.sin(k * 7 + phase) * 0.35 * amplitude;
      const jag = i % 2 ? 1 : -1;
      this.nodes[i]
        .copy(a)
        .lerp(b, k)
        .addScaledVector(this.side, free * (bow + wave + jag * rand(0, 0.75) * amplitude))
        .addScaledVector(this.lift, free * (rand(-0.7, 0.7) * amplitude));
    }
  }

  private draw(s: Strike): void {
    const power = s.left === STRIKES ? 1 : 0.45 + 0.1 * s.left;
    for (let hop = 0; hop < s.count - 1; hop++) {
      const a = s.points[hop];
      const b = s.points[hop + 1];
      const length = a.distanceTo(b);
      const count = Math.round(THREE.MathUtils.clamp(length * 3.2, 7, MAX_NODES));
      this.path(a, b, count, Math.min(0.32, 0.05 + length * 0.05));
      for (let i = 0; i < count - 1; i++) this.segment(i, count, 0.17, power, 0.2);
      // Départs des branches, relevés avant de réutiliser les nœuds.
      const forks = Math.min(this.forks.length, 2 + Math.floor(length / 2));
      for (let f = 0; f < forks; f++)
        this.forks[f].copy(this.nodes[Math.floor((count - 1) * rand(0.12, 0.9))]);
      this.along.copy(b).sub(a).normalize();
      for (let f = 0; f < forks; f++) {
        this.start.copy(this.forks[f]);
        this.end.randomDirection().multiplyScalar(rand(0.5, 1.2));
        this.end.addScaledVector(this.along, 0.7).add(this.start);
        this.end.y = Math.max(0.05, this.end.y);
        this.branch(6, power * 0.6);
      }
      // Petits arcs qui rampent au sol autour du point frappé.
      if (b.y > 1.9) continue;
      for (let f = 0; f < 3; f++) {
        const angle = rand(0, 6.28);
        const r = rand(0.5, 1.1);
        this.start.set(b.x, Math.min(b.y, 0.4), b.z);
        this.end.set(b.x + Math.cos(angle) * r, 0.06, b.z + Math.sin(angle) * r);
        this.branch(6, power * 0.55);
      }
    }
    this.buffer.needsUpdate = true;
  }

  private branch(count: number, glow: number): void {
    this.path(this.start, this.end, count, 0.13);
    for (let i = 0; i < count - 1; i++)
      this.segment(i, count, 0.075 * (1 - (i / count) * 0.6), glow * (1 - i / count), 0.16);
  }

  handle(e: SimEvent): void {
    if (e.type === 'bolt')
      this.bolt(e.points, e.fromHand ? this.fx.hand(e.by) : _origin.copy(e.points[0]));
  }

  reset(): void {}

  update(_w: World, dt: number): void {
    for (const s of this.strikes) {
      if (s.left === 0) continue;
      s.wait -= dt;
      if (s.wait > 0) continue;
      this.draw(s);
      s.left--;
      s.wait = INTERVAL;
    }
  }
}

const MARK = hdr('#a27bff', 1.3);
