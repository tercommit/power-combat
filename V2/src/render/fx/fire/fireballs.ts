/** Boules de feu : charge dans les mains, vol avec traînée, explosion. */
import * as THREE from 'three';
import type { World } from '../../../sim/world';
import type { Fx } from '../context';
import { Mark } from '../decals';
import type { Style } from '../particles';
import { COLOR, PREMULTIPLIED, clamp01, easeOutBack, fxTime, hdr, rand } from '../shared';
import { FIRE_EMBER, FIRE_FLAME, FIRE_FLOAT, FIRE_SMOKE, FLAME, NOISE3 } from './flame';
import { chargeOf } from './sigil';
import { type Slot, claim, has } from './slots';

const BALLS = 8;
const CHARGES = 4;
const BLASTS = 6;
const BLAST_LIFE = 0.55;
const SIZE = 0.34;
/** Longueur de la traînée, en rayons de boule. */
const TAIL = 5.2;

const TRAIL_FLAME: Style = { ...FIRE_FLAME, life: 0.36, size: [0.17, 0.05], gravity: -2 };
const TRAIL_SMOKE: Style = { ...FIRE_SMOKE, life: 0.9, size: [0.1, 0.4], opacity: 0.25 };
const INWARD: Style = { ...FIRE_FLOAT, life: 0.3, size: [0.03, 0.012], gravity: 0, drag: 0 };
const SCORCH = hdr('#ff6a1f', 1.6);

/** Enveloppe de flammes : sphère étirée vers l'arrière (-z) et rongée par le bruit. */
const SHELL_VERTEX = /* glsl */ `
attribute vec2 aBall; // longueur de traînée, graine
uniform float uTime;
varying vec3 vP;
varying float vBack, vFacing, vSeed;
${NOISE3}
void main() {
  vec3 p = position;
  float back = max(0.0, -p.z);
  float n = noise3(p * 1.9 + vec3(aBall.y, 0.0, uTime * 6.0));
  p *= 0.88 + n * 0.42;
  p.xy *= 1.0 - 0.25 * back;
  p.xy += vec2(sin(uTime * 17.0 + back * 4.0), cos(uTime * 14.0 + back * 5.0)) * back * back * 0.16;
  p.z -= back * back * aBall.x;
  vP = vec3(position.xy, p.z);
  vBack = back;
  vSeed = aBall.y;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  vec3 normal = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * position);
  vFacing = abs(dot(normal, normalize(mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`;
const SHELL_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec3 vP;
varying float vBack, vFacing, vSeed;
${NOISE3}
${FLAME}
void main() {
  // Les flammes défilent vers l'arrière.
  float n = noise3(vec3(vP.xy * 2.6, vP.z * 1.1 + uTime * 11.0) + vSeed) * 0.65
    + noise3(vec3(vP.xy * 5.5, vP.z * 2.2 + uTime * 17.0) + vSeed) * 0.35;
  float body = 1.12 - vBack * 0.95 - n * 1.05 + clamp(vFacing, 0.0, 1.0) * 0.25;
  float a = smoothstep(0.0, 0.07, body);
  if (a < 0.01) discard;
  gl_FragColor = vec4(flame(clamp(body * 0.98, 0.0, 1.0)) * a * 0.9, a * 0.75);
}`;

/** Cœur en fusion, à facettes. */
const CORE_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec3 vView, vLocal;
${NOISE3}
${FLAME}
void main() {
  vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
  float facet = abs(dot(n, normalize(vec3(-0.4, 0.8, 0.45))));
  float heat = 0.6 + 0.28 * facet + 0.3 * (noise3(vLocal * 3.0 + uTime * 3.0) - 0.5);
  gl_FragColor = vec4(flame(clamp(heat, 0.0, 1.0)), 1.0);
}`;
const CORE_VERTEX = /* glsl */ `
varying vec3 vView, vLocal;
void main() {
  vLocal = position;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

/** Explosion : une boule de flammes à facettes qui enfle, se troue et laisse de la fumée. */
const BLAST_VERTEX = /* glsl */ `
attribute vec2 aBall; // progression, graine
varying vec3 vP;
varying float vK, vFacing;
${NOISE3}
void main() {
  float n = noise3(position * 2.3 + aBall.y);
  vec3 p = position * (0.62 + 0.75 * n);
  vP = position + aBall.y;
  vK = aBall.x;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  vec3 normal = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * position);
  vFacing = abs(dot(normal, normalize(mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`;
const BLAST_FRAGMENT = /* glsl */ `
varying vec3 vP;
varying float vK, vFacing;
${NOISE3}
${FLAME}
void main() {
  float n = noise3(vP * 2.6 - vec3(0.0, vK * 2.5, 0.0)) * 0.65 + noise3(vP * 6.0) * 0.35;
  float body = 1.05 - vK * 1.05 - n * (0.45 + vK * 0.6) + (clamp(vFacing, 0.0, 1.0) - 0.5) * 0.35;
  float a = smoothstep(0.0, 0.06, body);
  if (a < 0.01) discard;
  float heat = clamp(body * 1.7 * (1.0 - vK * 0.75), 0.0, 1.0);
  gl_FragColor = vec4(flame(heat) * a * 0.9, a * 0.8);
}`;

interface Ball extends Slot {
  last: THREE.Vector3;
  /** Distance parcourue depuis le départ ou le dernier renvoi. */
  run: number;
  bounces: number;
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _dir = new THREE.Vector3();
const FORWARD = new THREE.Vector3(0, 0, 1);

export class Fireballs {
  readonly root = new THREE.Group();
  private readonly shell: THREE.InstancedMesh;
  private readonly core: THREE.InstancedMesh;
  private readonly blast: THREE.InstancedMesh;
  private readonly shellInfo = instanced(BALLS + CHARGES);
  private readonly blastInfo = instanced(BLASTS);
  private readonly balls: Ball[] = Array.from({ length: BALLS }, () => ({
    id: -1,
    last: new THREE.Vector3(),
    run: 0,
    bounces: 0,
  }));
  private readonly blasts = Array.from({ length: BLASTS }, () => ({
    pos: new THREE.Vector3(),
    age: BLAST_LIFE,
    size: 1,
    seed: 0,
  }));
  private nextBlast = 0;
  private count = 0;

  constructor(private readonly fx: Fx) {
    const uniforms = { uTime: fxTime };
    const mesh = (
      geometry: THREE.BufferGeometry,
      vertexShader: string,
      fragmentShader: string,
      count: number,
      order: number,
    ) => {
      const material = new THREE.ShaderMaterial({
        ...(order ? PREMULTIPLIED : {}),
        uniforms,
        vertexShader,
        fragmentShader,
      });
      const m = new THREE.InstancedMesh(geometry, material, count);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.renderOrder = order;
      this.root.add(m);
      return m;
    };
    const ball = new THREE.IcosahedronGeometry(1, 5).setAttribute('aBall', this.shellInfo);
    const burst = new THREE.IcosahedronGeometry(1, 4).setAttribute('aBall', this.blastInfo);
    this.shell = mesh(ball, SHELL_VERTEX, SHELL_FRAGMENT, BALLS + CHARGES, 4);
    this.core = mesh(
      new THREE.IcosahedronGeometry(1, 1),
      CORE_VERTEX,
      CORE_FRAGMENT,
      BALLS + CHARGES,
      0,
    );
    this.blast = mesh(burst, BLAST_VERTEX, BLAST_FRAGMENT, BLASTS, 4);
  }

  reset(): void {
    for (const b of this.balls) b.id = -1;
    for (const b of this.blasts) b.age = BLAST_LIFE;
  }

  explode(p: THREE.Vector3Like, size: number): void {
    const { particles, decals, lights } = this.fx;
    const b = this.blasts[this.nextBlast];
    this.nextBlast = (this.nextBlast + 1) % BLASTS;
    b.pos.copy(p);
    b.age = 0;
    b.size = size;
    b.seed = Math.random() * 20;
    particles.burst(p, FIRE_EMBER, 30, 7 * size, 2.5, 0.2);
    particles.burst(p, FIRE_FLOAT, 12, 2.2, 1, 0.5);
    particles.burst(p, FIRE_SMOKE, 5, 1.3, 1, 0.4, 0.15);
    lights.add(p, COLOR.fire, 15 * size, 0.6, 10);
    if (p.y < 1.6) {
      decals.add(p.x, p.z, Mark.Shock, 2.3 * size, 0.45, COLOR.fire);
      decals.add(p.x, p.z, Mark.Scorch, p.y < 0.5 ? 1.3 : 0.8, 4, SCORCH);
    }
    this.fx.shake(0.035 * size);
  }

  /** Boule de rayon `size`, étirée vers l'arrière de `dir`. */
  private put(p: THREE.Vector3Like, dir: THREE.Vector3, size: number, tail: number, seed: number) {
    if (this.count >= BALLS + CHARGES) return;
    _q.setFromUnitVectors(FORWARD, dir);
    this.shell.setMatrixAt(this.count, _m.compose(_p.copy(p), _q, _s.setScalar(size)));
    this.shellInfo.setXY(this.count, tail, seed);
    _q.setFromAxisAngle(_dir.set(0.5, 0.7, 0.5), fxTime.value * 7);
    this.core.setMatrixAt(this.count, _m.compose(_p, _q, _s.setScalar(size * 0.62)));
    this.count++;
  }

  private charge(w: World, id: number): void {
    const m = w.mages[id];
    const k = m?.element === 'fire' ? chargeOf(w, id) : -1;
    if (k < 0) return;
    const { slot } = m.cast!;
    // Vague : une flamme dans chaque main ; sinon les deux mains nourrissent un seul foyer.
    const sides = slot === 1 ? (['r', 'l'] as const) : (['both'] as const);
    const size = [0.17, 0.15, 0.27, 0.32][slot] * easeOutBack(clamp01(0.25 + k * 0.75));
    for (const side of sides) {
      const hand = this.fx.hand(id, side);
      this.put(hand, _dir.set(0, -1, 0), size * rand(0.94, 1.06), 1.1 + slot * 0.3, id * 9 + slot);
      for (let i = 0; i <= slot; i++) {
        _dir.randomDirection();
        const r = 0.45 + slot * 0.14;
        this.fx.particles.emit(
          hand.x + _dir.x * r,
          hand.y + _dir.y * r,
          hand.z + _dir.z * r,
          (-_dir.x * r) / 0.3,
          (-_dir.y * r) / 0.3,
          (-_dir.z * r) / 0.3,
          INWARD,
        );
      }
      if (side !== 'l') this.fx.lights.add(hand, COLOR.fire, (4 + slot * 4) * k, 0, 6);
    }
    // Les grands sorts arrachent des braises au sol, autour du mage.
    if (slot < 2) return;
    const a = Math.random() * 6.28;
    const r = rand(0.6, 1.2);
    this.fx.particles.emit(
      m.pos.x + Math.cos(a) * r,
      0.05,
      m.pos.z + Math.sin(a) * r,
      Math.sin(a) * 1.4,
      rand(1, 2.6),
      -Math.cos(a) * 1.4,
      FIRE_FLOAT,
    );
  }

  private trail(from: THREE.Vector3, to: THREE.Vector3Like): void {
    const { particles } = this.fx;
    const n = Math.min(12, Math.ceil(from.distanceTo(_p.copy(to)) / 0.24));
    for (let i = 0; i < n; i++) {
      _p.copy(from).lerp(_dir.copy(to), (i + Math.random()) / n);
      const style = i % 3 === 0 ? TRAIL_FLAME : i % 3 === 1 ? FIRE_EMBER : FIRE_FLOAT;
      const v = style === FIRE_EMBER ? 1.4 : 0.35;
      const [x, y, z] = [rand(-v, v), rand(-v, v) + 0.2, rand(-v, v)];
      particles.emit(_p.x + x * 0.1, _p.y + y * 0.1, _p.z + z * 0.1, x, y, z, style);
    }
    if (Math.random() < 0.5) particles.emit(_p.x, _p.y, _p.z, 0, 0.4, 0, TRAIL_SMOKE, 0.12);
  }

  update(w: World, dt: number): void {
    this.count = 0;
    for (const b of this.balls) if (b.id !== -1 && !has(w.projectiles, b.id)) b.id = -1;
    for (const p of w.projectiles) {
      if (p.spell !== 'fireball') continue;
      const b = claim(this.balls, p.id);
      if (!b) continue;
      if (b.id === -1 || b.bounces !== p.bounces) {
        if (b.id === -1) b.last.copy(p.pos).addScaledVector(p.vel as THREE.Vector3, -p.age);
        b.id = p.id;
        b.bounces = p.bounces;
        b.run = 0;
      }
      b.run += b.last.distanceTo(_p.copy(p.pos));
      this.trail(b.last, p.pos);
      b.last.copy(p.pos);
      const size = SIZE * (0.55 + 0.45 * clamp01(b.run / 1.5));
      _dir.copy(p.vel).normalize();
      this.put(p.pos, _dir, size, Math.min(TAIL, b.run / size), p.id * 1.7);
      this.fx.lights.add(p.pos, COLOR.fire, 8, 0, 8);
    }
    this.charge(w, 0);
    this.charge(w, 1);
    this.shell.count = this.core.count = this.count;
    this.shell.visible = this.core.visible = this.count > 0;
    this.shell.instanceMatrix.needsUpdate = this.core.instanceMatrix.needsUpdate = true;
    this.shellInfo.needsUpdate = true;

    let n = 0;
    for (const b of this.blasts) {
      if (b.age >= BLAST_LIFE) continue;
      const k = b.age / BLAST_LIFE;
      b.age += dt;
      const size = b.size * (0.35 + 0.8 * (1 - (1 - k) ** 4));
      _p.copy(b.pos);
      _p.y += k * 0.35;
      this.blast.setMatrixAt(n, _m.compose(_p, _q.identity(), _s.setScalar(size)));
      this.blastInfo.setXY(n++, k, b.seed);
    }
    this.blast.count = n;
    this.blast.visible = n > 0;
    this.blast.instanceMatrix.needsUpdate = this.blastInfo.needsUpdate = true;
  }
}

function instanced(count: number): THREE.InstancedBufferAttribute {
  const attribute = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2);
  return attribute.setUsage(THREE.DynamicDrawUsage);
}
