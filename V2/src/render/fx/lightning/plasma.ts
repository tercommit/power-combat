/**
 * Boules de plasma : charge dans les mains, tête des décharges et orbe foudroyante
 * (avec ses anneaux et le cercle au sol qui montre sa portée réelle).
 */
import * as THREE from 'three';
import { ZONES } from '../../../sim/spells';
import type { World } from '../../../sim/world';
import type { Fx } from '../context';
import { chargeOf } from '../fire/sigil';
import { NOISE3 } from '../fire/flame';
import { type Slot, claim, has } from '../fire/slots';
import {
  COLOR,
  NOISE,
  PREMULTIPLIED,
  clamp01,
  easeOutBack,
  fxTime,
  hdr,
  rand,
  smooth,
} from '../shared';
import type { Bolts } from './bolts';
import { BOLT_GLOW, BOLT_MOTE, BOLT_SPARK } from './styles';

const MAX = 18;
const ORBS = 4;
const SPARKS = 10;
const RINGS = 3 * (ORBS + 2);
const PERIOD = 0.55;
const RANGE = ZONES.stormOrb.radius;
const ORB_SIZE = 0.52;
/** Longueur du trait derrière une décharge. */
const STREAK = 3.4;

const VERTEX = /* glsl */ `
attribute vec2 aPlasma; // intensité, graine
varying vec3 vLocal;
varying float vFacing, vPower;
void main() {
  vLocal = position + aPlasma.y;
  vPower = aPlasma.x;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vec3 normal = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * position);
  vFacing = clamp(abs(dot(normal, normalize(mv.xyz))), 0.0, 1.0);
  gl_Position = projectionMatrix * mv;
}`;
const FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec3 vLocal;
varying float vFacing, vPower;
${NOISE3}
void main() {
  // Filaments : lignes de crête d'un bruit qui tourbillonne.
  vec3 q = vLocal * 2.2 + vec3(0.0, uTime * 1.6, uTime * 0.9);
  float n = noise3(q + noise3(q * 1.7 + uTime) * 1.4);
  float vein = 1.0 - smoothstep(0.0, 0.09, abs(n - 0.5));
  float rim = pow(1.0 - vFacing, 2.2);
  float core = pow(vFacing, 5.0);
  vec3 color = vec3(0.10, 0.03, 0.38);
  color += vec3(0.55, 0.28, 1.6) * rim * 1.3;
  color += vec3(0.85, 0.62, 1.9) * vein * (0.5 + 0.9 * vPower);
  color += vec3(1.5, 1.25, 1.9) * core * (0.25 + 0.75 * vPower);
  gl_FragColor = vec4(color, 0.8);
}`;

const RANGE_VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const RANGE_FRAGMENT = /* glsl */ `
uniform float uTime, uOpen, uBeat;
varying vec2 vP;
${NOISE}
void main() {
  float r = length(vP), a = atan(vP.y, vP.x) / 6.28318;
  float zig = abs(fract(a * 48.0 + uTime * 0.6) - 0.5) * 0.035;
  float line = 1.0 - smoothstep(0.004, 0.012, abs(r - 0.955 - zig));
  line += 0.6 * (1.0 - smoothstep(0.002, 0.007, abs(r - 0.925)));
  line += 0.35 * exp(-abs(r - 0.95) * 60.0);
  float dash = 0.45 + 0.55 * smoothstep(0.35, 0.5, vnoise(vec2(a * 60.0, uTime * 5.0)));
  // Onde qui gagne le bord à chaque décharge.
  gl_FragColor = vec4(vec3(0.62, 0.38, 1.6) * line * dash * (0.4 + 0.6 * uBeat) * uOpen, 0.25 * line * uOpen);
}`;

/** Trait lumineux derrière une décharge : deux rubans croisés. */
const STREAK_VERTEX = /* glsl */ `
varying vec2 vT;
void main() {
  vT = vec2(position.x * 2.0 + position.y * 2.0, -position.z);
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const STREAK_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec2 vT;
${NOISE}
void main() {
  float y = clamp(vT.y, 0.0, 1.0);
  float jag = (vnoise(vec2(y * 14.0, uTime * 40.0)) - 0.5) * 0.7 * y;
  float x = abs(vT.x + jag);
  float a = max(0.0, 1.0 - x) * (1.0 - y);
  vec3 c = vec3(0.34, 0.14, 1.2) * a * a + vec3(1.5, 1.3, 1.9) * smoothstep(0.24, 0.08, x) * (1.0 - y);
  gl_FragColor = vec4(c * 1.2, 0.0);
}`;

interface Orb extends Slot {
  pos: THREE.Vector3;
  age: number;
  beat: number;
  range: THREE.Mesh;
  uniforms: { uOpen: { value: number }; uBeat: { value: number } };
}
interface Spark extends Slot {
  last: THREE.Vector3;
  run: number;
  bounces: number;
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _e = new THREE.Euler();
const FORWARD = new THREE.Vector3(0, 0, 1);

export class Plasma {
  readonly root = new THREE.Group();
  private readonly balls: THREE.InstancedMesh;
  private readonly info = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
  private readonly rings: THREE.InstancedMesh;
  private readonly streaks: THREE.InstancedMesh;
  private readonly orbs: Orb[];
  private readonly sparks: Spark[] = Array.from({ length: SPARKS }, () => ({
    id: -1,
    last: new THREE.Vector3(),
    run: 0,
    bounces: 0,
  }));
  private count = 0;
  private ringCount = 0;
  private streakCount = 0;
  /** Cadence des petits arcs, indépendante du nombre d'images par seconde. */
  private tick = 0;

  constructor(
    private readonly fx: Fx,
    private readonly bolts: Bolts,
  ) {
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.renderOrder = 6;
      this.root.add(mesh);
      return mesh;
    };
    const shader = (vertexShader: string, fragmentShader: string) =>
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        vertexShader,
        fragmentShader,
        uniforms: { uTime: fxTime },
      });
    this.info.setUsage(THREE.DynamicDrawUsage);
    this.balls = add(
      new THREE.IcosahedronGeometry(1, 3).setAttribute('aPlasma', this.info),
      shader(VERTEX, FRAGMENT),
      MAX,
    );
    this.rings = add(
      new THREE.TorusGeometry(1, 0.015, 4, 40),
      new THREE.MeshBasicMaterial({ color: hdr('#b79cff', 1.7) }),
      RINGS,
    );
    const flat = new THREE.PlaneGeometry(1, 1, 1, 10)
      .rotateX(Math.PI / 2)
      .translate(0, 0, -0.5)
      .toNonIndexed();
    const cross = flat.clone().rotateZ(Math.PI / 2);
    const both = new Float32Array([
      ...(flat.getAttribute('position').array as Float32Array),
      ...(cross.getAttribute('position').array as Float32Array),
    ]);
    const streak = shader(STREAK_VERTEX, STREAK_FRAGMENT);
    streak.side = THREE.DoubleSide;
    this.streaks = add(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(both, 3)),
      streak,
      SPARKS,
    );

    const ring = new THREE.RingGeometry(0.88, 1, 72, 1).rotateX(-Math.PI / 2);
    this.orbs = Array.from({ length: ORBS }, () => {
      const uniforms = { uTime: fxTime, uOpen: { value: 0 }, uBeat: { value: 0 } };
      const range = new THREE.Mesh(
        ring,
        new THREE.ShaderMaterial({
          ...PREMULTIPLIED,
          vertexShader: RANGE_VERTEX,
          fragmentShader: RANGE_FRAGMENT,
          uniforms,
        }),
      );
      range.renderOrder = 2;
      range.visible = false;
      this.root.add(range);
      return { id: -1, pos: new THREE.Vector3(), age: 0, beat: 0, range, uniforms };
    });
  }

  reset(): void {
    for (const o of this.orbs) o.id = -1;
    for (const s of this.sparks) s.id = -1;
  }

  private ball(p: THREE.Vector3Like, size: number, stretch: number, power: number, seed: number) {
    if (this.count >= MAX) return;
    // _q : orientation déjà choisie par l'appelant.
    this.balls.setMatrixAt(
      this.count,
      _m.compose(_p.copy(p), _q, _s.set(size, size, size * stretch)),
    );
    this.info.setXY(this.count++, power, seed);
  }

  /** Trois anneaux en gyroscope. */
  private gyroscope(p: THREE.Vector3Like, size: number, speed: number): void {
    for (let i = 0; i < 3 && this.ringCount < RINGS; i++) {
      const t = fxTime.value * speed * (1 + i * 0.35);
      _q.setFromEuler(_e.set(t + i * 2.1, t * 0.7 + i, i * 1.05));
      _s.setScalar(size * (1 + i * 0.17));
      this.rings.setMatrixAt(this.ringCount++, _m.compose(_p.copy(p), _q, _s));
    }
  }

  /** Arcs courts qui courent à la surface d'une boule. */
  private crackle(p: THREE.Vector3Like, inner: number, outer: number, n: number, glow: number) {
    for (let i = 0; i < n; i++) {
      _a.randomDirection().multiplyScalar(inner);
      _b.randomDirection().multiplyScalar(outer).lerp(_a, 0.45);
      this.bolts.arc(_a.add(_p.copy(p)), _b.add(_p), 0.045, glow, 0.12);
    }
  }

  private charge(w: World, id: number, fire: boolean): void {
    const m = w.mages[id];
    const k = m?.element === 'lightning' ? chargeOf(w, id) : -1;
    if (k < 0) return;
    const { slot } = m.cast!;
    const size = [0.1, 0.12, 0.25, 0.27][slot] * easeOutBack(clamp01(0.2 + k * 0.8));
    _a.copy(this.fx.hand(id, 'both'));
    const center = _dir.copy(_a);
    _q.identity();
    this.ball(center, size, 1, k, id * 3);
    if (slot >= 2) this.gyroscope(center, size * 1.35, 5 + 5 * k);
    this.fx.lights.add(center, COLOR.lightning, (3 + slot * 2.5) * k, 0, 6);
    if (!fire) return;
    this.crackle(center, size, size + 0.18 + 0.12 * slot, 1 + slot, 0.5 + 0.5 * k);
    // Arcs entre les mains, puis vers le sol pour les sorts les plus forts.
    _a.copy(this.fx.hand(id, 'r'));
    _b.copy(this.fx.hand(id, 'l'));
    if (_a.distanceToSquared(_b) > 0.02) this.bolts.arc(_a, _b, 0.06, 0.6 + 0.4 * k);
    if (slot >= 1) {
      const angle = rand(0, 6.28);
      const r = rand(0.5, 0.9 + slot * 0.2);
      _b.set(m.pos.x + Math.cos(angle) * r, m.pos.y + 0.03, m.pos.z + Math.sin(angle) * r);
      this.bolts.arc(center, _b, 0.05, 0.35 + 0.4 * k);
    }
    this.fx.particles.burst(center, BOLT_MOTE, 1, 0.8, 0.2, 0.3);
  }

  private spark(w: World): void {
    const { particles, lights } = this.fx;
    for (const s of this.sparks) if (s.id !== -1 && !has(w.projectiles, s.id)) s.id = -1;
    for (const p of w.projectiles) {
      if (p.spell !== 'spark') continue;
      const s = claim(this.sparks, p.id);
      if (!s) continue;
      if (s.id === -1 || s.bounces !== p.bounces) {
        if (s.id === -1) s.last.copy(p.pos).addScaledVector(_dir.copy(p.vel), -p.age);
        s.id = p.id;
        s.bounces = p.bounces;
        s.run = 0;
      }
      const step = s.last.distanceTo(_p.copy(p.pos));
      s.run += step;
      _dir.copy(p.vel).normalize();
      _q.setFromUnitVectors(FORWARD, _dir);
      this.ball(p.pos, 0.15, 2.4, 1, p.id);
      if (this.streakCount < SPARKS) {
        _s.set(0.42, 0.42, Math.min(STREAK, s.run));
        this.streaks.setMatrixAt(this.streakCount++, _m.compose(_p.copy(p.pos), _q, _s));
      }
      // Sillage brisé, qui crépite un instant derrière la tête.
      if (step > 0.05) {
        this.bolts.arc(s.last, p.pos, 0.13, 0.95, 0.2);
        _a.copy(p.pos).addScaledVector(_dir, -Math.min(s.run, 0.9));
        _b.randomDirection().multiplyScalar(0.55).add(_a);
        this.bolts.arc(_a, _b, 0.05, 0.7, 0.14);
        particles.burst(p.pos, BOLT_SPARK, 2, 1.6, 0, 0.1);
        particles.burst(s.last, BOLT_MOTE, 1, 0.4, 0, 0.12);
      }
      s.last.copy(p.pos);
      lights.add(p.pos, COLOR.lightning, 9, 0, 8);
    }
  }

  private storm(w: World, fire: boolean): void {
    const { particles, lights } = this.fx;
    const { life } = ZONES.stormOrb;
    for (const z of w.zones) {
      if (z.spell !== 'stormOrb') continue;
      const o = claim(this.orbs, z.id);
      if (!o) continue;
      o.id = z.id;
      o.pos.copy(z.pos);
      o.age = z.age;
    }
    for (const o of this.orbs) {
      o.range.visible = o.id !== -1;
      if (o.id === -1) continue;
      if (!has(w.zones, o.id)) {
        // Fin de l'orbe : elle se disperse.
        o.id = -1;
        o.range.visible = false;
        particles.burst(o.pos, BOLT_SPARK, 26, 5, 0.5, 0.3);
        particles.burst(o.pos, BOLT_MOTE, 14, 1.6, 0.4, 0.4);
        particles.burst(o.pos, BOLT_GLOW, 1, 0);
        this.crackle(o.pos, 0.2, 1.6, 8, 0.9);
        lights.add(o.pos, COLOR.lightning, 12, 0.4, 8);
        continue;
      }
      // L'orbe se gonfle avant chaque décharge, qui tombe toutes les PERIOD secondes.
      const beat = (o.age % PERIOD) / PERIOD;
      const open = easeOutBack(clamp01(o.age / 0.3)) * smooth(0, 0.35, life - o.age);
      const swell = 0.88 + 0.2 * beat * beat;
      _a.copy(o.pos);
      _a.y += Math.sin(o.age * 3) * 0.07;
      _q.setFromEuler(_e.set(o.age, o.age * 1.3, 0));
      this.ball(_a, ORB_SIZE * open * swell, 1, beat * beat, o.id);
      this.gyroscope(_a, ORB_SIZE * open * 1.32, 1.6 + 2 * beat);
      o.range.position.set(o.pos.x, 0.05, o.pos.z);
      o.range.scale.setScalar(RANGE * Math.max(0.01, clamp01(o.age / 0.35)));
      o.uniforms.uOpen.value = open;
      o.uniforms.uBeat.value = beat * beat;
      lights.add(o.pos, COLOR.lightning, 6 + 8 * beat * beat, 0, 9);
      if (!fire) continue;
      this.crackle(o.pos, ORB_SIZE, ORB_SIZE * 1.9, 2, 0.8);
      // Filament qui lèche le sol sous l'orbe.
      const angle = rand(0, 6.28);
      const r = rand(0.2, 1.3);
      _a.set(o.pos.x, o.pos.y - ORB_SIZE * 0.8, o.pos.z);
      _b.set(o.pos.x + Math.cos(angle) * r, 0.04, o.pos.z + Math.sin(angle) * r);
      this.bolts.arc(_a, _b, 0.07, 0.8, 0.16);
      particles.burst(_b, BOLT_SPARK, 2, 1.8, 0.8);
      particles.burst(o.pos, BOLT_MOTE, 1, 1.2, 0.2, 0.5);
    }
  }

  update(w: World, dt: number): void {
    this.count = this.ringCount = this.streakCount = 0;
    this.tick += dt;
    const fire = this.tick > 0.055;
    if (fire) this.tick = 0;
    this.spark(w);
    this.storm(w, fire);
    this.charge(w, 0, fire);
    this.charge(w, 1, fire);
    this.info.needsUpdate = true;
    for (const [mesh, count] of [
      [this.balls, this.count],
      [this.rings, this.ringCount],
      [this.streaks, this.streakCount],
    ] as const) {
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
