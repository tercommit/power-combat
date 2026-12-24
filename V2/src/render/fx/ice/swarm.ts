/**
 * Cristaux volants, posés à chaque image dans un seul maillage : éclats lancés (avec leur
 * traînée de givre), charge dans les mains et armure de givre.
 */
import * as THREE from 'three';
import { FROST_ARMOR_HP } from '../../../sim/spells';
import type { Mage, World } from '../../../sim/world';
import type { Fx } from '../context';
import { Mark } from '../decals';
import { castFocus, chargeOf } from '../fire/sigil';
import { type Slot, claim, has } from '../fire/slots';
import { COLOR, NOISE, PREMULTIPLIED, clamp01, easeOutBack, fxTime, rand, smooth } from '../shared';
import { ICE_FLAKE, ICE_GLINT, ICE_MIST, crystalMaterial, shardGeometry } from './crystal';

const FLYING = 24;
const PLATES = 26;
const MAX = FLYING + 2 * (PLATES + 14);
const TAIL = 2.6;

const TRAIL_VERTEX = /* glsl */ `
varying vec2 vT;
void main() {
  vT = vec2(position.x * 2.0 + position.y * 2.0, -position.z);
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const TRAIL_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec2 vT;
${NOISE}
void main() {
  float y = clamp(vT.y, 0.0, 1.0);
  float x = abs(vT.x) / (1.0 - y * 0.55);
  float n = fbm(vec2(vT.x * 4.0, y * 7.0 + uTime * 14.0));
  float a = max(0.0, 1.0 - x) * (1.0 - y);
  vec3 c = vec3(0.10, 0.45, 1.0) * a * (0.35 + 1.5 * n) + vec3(0.5, 0.9, 1.0) * pow(a, 5.0) * 1.4;
  gl_FragColor = vec4(c * 0.9, 0.12 * a);
}`;

/** Une plaque de l'armure, dans le repère du mage (x = droite, y = haut, z = avant). */
interface Plate {
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  size: number;
  width: number;
  /** Ordre d'apparition (0 à 1). */
  order: number;
  orbit: boolean;
}

/** Épaulières, couronne dorsale et éclats en orbite basse : le dos et la visée restent dégagés. */
function armorPlates(): Plate[] {
  const plates: Plate[] = [];
  const add = (
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    size: number,
    width = 1,
    orbit = false,
  ) =>
    plates.push({
      pos: new THREE.Vector3(x, y, z),
      dir: new THREE.Vector3(dx, dy, dz).normalize(),
      size,
      width,
      order: 0,
      orbit,
    });
  for (const s of [-1, 1]) {
    add(s * 0.24, 1.47, 0, s * 0.8, 1, -0.1, 0.4, 1.3);
    add(s * 0.3, 1.42, 0.06, s * 1.4, 0.6, 0.3, 0.32, 1.3);
    add(s * 0.29, 1.42, -0.09, s * 1.2, 0.7, -0.8, 0.3, 1.2);
    add(s * 0.17, 1.32, 0.17, s * 0.4, 0.7, 0.8, 0.26, 1.4);
    add(s * 0.12, 1.3, -0.17, s * 0.5, 1, -0.7, 0.34, 1.2);
    add(s * 0.2, 0.95, 0.05, s, -0.7, 0.2, 0.26, 1.4);
    add(s * 0.18, 0.93, -0.1, s * 0.7, -0.8, -0.6, 0.26, 1.3);
    add(s * 0.15, 0.52, 0.06, s * 0.6, 0.6, 0.7, 0.2, 1.4);
  }
  for (let i = 0; i < PLATES - 16; i++) {
    const a = (i / (PLATES - 16)) * Math.PI * 2;
    const tall = i % 2;
    add(Math.sin(a), 0.42 + tall * 0.22, Math.cos(a), 0, 1, 0, 0.26 + 0.12 * tall, 1.1, true);
  }
  plates.forEach((p, i) => (p.order = ((i * 7) % PLATES) / PLATES));
  return plates;
}

interface Flying extends Slot {
  last: THREE.Vector3;
  run: number;
  bounces: number;
}
interface Armor {
  /** Présence de l'armure (0 à 1) et cristaux encore intacts. */
  open: number;
  plates: number;
  flash: number;
  pos: THREE.Vector3;
}

const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _spin = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _hand = new THREE.Vector3();

export class CrystalSwarm {
  readonly root = new THREE.Group();
  private readonly crystals: THREE.InstancedMesh;
  private readonly glow = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
  private readonly trails: THREE.InstancedMesh;
  private readonly flying: Flying[] = Array.from({ length: FLYING }, () => ({
    id: -1,
    last: new THREE.Vector3(),
    run: 0,
    bounces: 0,
  }));
  private readonly plates = armorPlates();
  private readonly armors: Armor[] = [0, 1].map(() => ({
    open: 0,
    plates: PLATES,
    flash: 0,
    pos: new THREE.Vector3(),
  }));
  private count = 0;
  private trailCount = 0;

  constructor(private readonly fx: Fx) {
    this.glow.setUsage(THREE.DynamicDrawUsage);
    this.crystals = new THREE.InstancedMesh(
      shardGeometry().setAttribute('aGlow', this.glow),
      crystalMaterial(false, true),
      MAX,
    );
    this.crystals.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Traînée : deux rubans croisés qui s'effilent vers l'arrière.
    const flat = new THREE.PlaneGeometry(1, 1, 1, 10)
      .rotateX(Math.PI / 2)
      .translate(0, 0, -0.5)
      .toNonIndexed();
    const cross = flat.clone().rotateZ(Math.PI / 2);
    const both = new Float32Array([
      ...flat.getAttribute('position').array,
      ...cross.getAttribute('position').array,
    ]);
    this.trails = new THREE.InstancedMesh(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(both, 3)),
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        side: THREE.DoubleSide,
        uniforms: { uTime: fxTime },
        vertexShader: TRAIL_VERTEX,
        fragmentShader: TRAIL_FRAGMENT,
      }),
      FLYING,
    );
    this.trails.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.trails.renderOrder = 4;
    this.root.add(this.crystals, this.trails);
  }

  reset(): void {
    for (const f of this.flying) f.id = -1;
    for (const a of this.armors) {
      a.open = a.flash = 0;
      a.plates = PLATES;
    }
  }

  /** Pose un cristal orienté par _q. */
  private put(p: THREE.Vector3Like, length: number, width: number, glow: number): void {
    if (this.count >= MAX) return;
    _s.set(length * width, length, length * width);
    this.crystals.setMatrixAt(this.count, _m.compose(_p.copy(p), _q, _s));
    this.glow.setX(this.count++, glow);
  }

  private fly(w: World): void {
    const { particles, lights } = this.fx;
    for (const f of this.flying) if (f.id !== -1 && !has(w.projectiles, f.id)) f.id = -1;
    for (const p of w.projectiles) {
      if (p.spell !== 'shards') continue;
      const f = claim(this.flying, p.id);
      if (!f) continue;
      if (f.id === -1 || f.bounces !== p.bounces) {
        if (f.id === -1) f.last.copy(p.pos).addScaledVector(_dir.copy(p.vel), -p.age);
        f.id = p.id;
        f.bounces = p.bounces;
        f.run = 0;
      }
      const step = f.last.distanceTo(_p.copy(p.pos));
      f.run += step;
      _dir.copy(p.vel).normalize();
      if (this.trailCount < FLYING) {
        _q.setFromUnitVectors(FORWARD, _dir);
        _s.set(0.3, 0.3, Math.min(TAIL, f.run));
        this.trails.setMatrixAt(this.trailCount++, _m.compose(_p.copy(p.pos), _q, _s));
      }
      _q.setFromUnitVectors(UP, _dir);
      _q.multiply(_spin.setFromAxisAngle(UP, fxTime.value * 9 + p.id * 2));
      const grow = clamp01(0.4 + f.run / 1.5);
      this.put(p.pos, 0.85 * grow, 0.62, 0.35);
      // Givre semé tous les 35 cm, quel que soit le nombre d'images par seconde.
      const n = Math.min(8, Math.ceil(step / 0.35));
      for (let i = 0; i < n; i++) {
        _p.copy(f.last).lerp(_hand.copy(p.pos), (i + Math.random()) / n);
        const style = Math.random() < 0.3 ? ICE_GLINT : ICE_FLAKE;
        particles.emit(_p.x, _p.y, _p.z, rand(-0.5, 0.5), rand(-0.4, 0.5), rand(-0.5, 0.5), style);
      }
      f.last.copy(p.pos);
      if (p.id % 3 === 1 || p.bounces > 0) lights.add(p.pos, COLOR.ice, 4, 0, 7);
    }
  }

  private charge(w: World, id: number): void {
    const m = w.mages[id];
    const k = m?.element === 'ice' ? chargeOf(w, id) : -1;
    if (k < 0) return;
    const { particles, lights } = this.fx;
    const { slot } = m.cast!;
    _hand.copy(this.fx.hand(id, 'both'));
    lights.add(_hand, COLOR.ice, (3 + slot * 2) * k, 0, 6);
    const sin = Math.sin(m.yaw);
    const cos = Math.cos(m.yaw);
    if (slot === 0) {
      // Trois éclats se forment en éventail, déjà pointés vers la cible.
      castFocus(m, _hand);
      for (let i = -1; i <= 1; i++) {
        const yaw = m.yaw + i * 0.16;
        _q.setFromUnitVectors(UP, _dir.set(Math.sin(yaw), 0, Math.cos(yaw)));
        _dir.set(
          _hand.x - sin * 0.1 - cos * i * 0.2,
          _hand.y + 0.06 + (i === 0 ? 0.1 : 0),
          _hand.z - cos * 0.1 + sin * i * 0.2,
        );
        this.put(_dir, 0.75 * easeOutBack(clamp01(k * 1.6)), 0.62, 1 - k * 0.5);
      }
    } else {
      // Les cristaux tournent autour des mains (ou du corps) et se resserrent.
      const n = slot === 1 ? 7 : 13;
      const around = slot >= 2;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283 + fxTime.value * (3 + 4 * k);
        const r = around ? 1.15 - 0.45 * k : 0.55 - 0.28 * k;
        const y = around
          ? m.pos.y + 0.2 + ((i * 0.37 + k) % 1) * 1.3
          : _hand.y + Math.sin(a * 2) * 0.1;
        _dir.set(
          (around ? m.pos.x : _hand.x) + Math.sin(a) * r,
          y,
          (around ? m.pos.z : _hand.z) + Math.cos(a) * r,
        );
        _q.setFromAxisAngle(UP, a);
        this.put(_dir, (0.14 + 0.2 * k) * (0.7 + 0.6 * ((i * 0.61) % 1)), 1, k);
      }
    }
    // Givre aspiré vers les mains, brume au sol pour les grands sorts.
    for (let i = 0; i <= slot; i++) {
      _dir.randomDirection().multiplyScalar(0.5 + slot * 0.15);
      const v = -2.6;
      particles.emit(
        _hand.x + _dir.x,
        _hand.y + _dir.y,
        _hand.z + _dir.z,
        _dir.x * v,
        _dir.y * v,
        _dir.z * v,
        i % 2 ? ICE_GLINT : ICE_FLAKE,
        0,
        0.7,
      );
    }
    if (slot > 0 && Math.random() < 0.3) particles.ring(m.pos, ICE_MIST, 1, 0.8, 0.5, 0.1, 0.12);
  }

  /** Une plaque saute : éclats là où elle se trouvait. */
  private shed(a: Armor, amount: number): void {
    _p.copy(a.pos).setY(a.pos.y + 1);
    this.fx.ice.burst(_p, amount, 2.6, 2, 0.09, 0.45);
    this.fx.particles.burst(_p, ICE_FLAKE, amount * 2, 3, 1, 0.4);
  }

  private armor(m: Mage | undefined, a: Armor, dt: number): void {
    const { particles, decals, lights } = this.fx;
    const active = m !== undefined && m.frostArmor > 0 && m.hp > 0;
    if (active) {
      if (a.open === 0) {
        a.plates = PLATES;
        a.flash = 1;
        decals.add(m.pos.x, m.pos.z, Mark.Frost, 1.7, 3.5, COLOR.ice);
        decals.add(m.pos.x, m.pos.z, Mark.Shock, 2.2, 0.5, COLOR.ice);
        particles.ring(m.pos, ICE_MIST, 12, 0.8, 1.2, 0.2, 0.2);
        _p.copy(m.pos).setY(m.pos.y + 1);
        particles.burst(_p, ICE_GLINT, 12, 1.6, 0.4, 0.6);
        lights.add(_p, COLOR.ice, 9, 0.6, 7);
      }
      a.open = Math.min(1, a.open + dt / 0.45);
      a.pos.copy(m.pos);
      const left = Math.max(5, Math.ceil((PLATES * m.frostHp) / FROST_ARMOR_HP));
      if (left < a.plates) {
        this.shed(a, Math.min(8, 2 + a.plates - left));
        a.flash = 1;
        a.plates = left;
      }
    } else if (a.open > 0) {
      // Fin ou rupture : tout vole en éclats.
      a.open = 0;
      this.shed(a, 24);
      _p.copy(a.pos).setY(a.pos.y + 1);
      particles.burst(_p, ICE_GLINT, 12, 2.2, 0.6, 0.5);
      particles.burst(_p, ICE_MIST, 4, 1, 0, 0.4);
      decals.add(a.pos.x, a.pos.z, Mark.Shock, 2, 0.45, COLOR.ice);
      lights.add(_p, COLOR.ice, 10, 0.4, 7);
      return;
    }
    if (!active) return;
    a.flash = Math.max(0, a.flash - dt * 2.5);
    // Les cristaux clignotent doucement pendant la dernière seconde.
    const ending = smooth(1.1, 0, m.frostArmor) * (0.5 + 0.5 * Math.sin(m.frostArmor * 14));
    const sin = Math.sin(m.yaw);
    const cos = Math.cos(m.yaw);
    for (const plate of this.plates) {
      if (plate.order * PLATES >= a.plates) continue;
      const k = clamp01(a.open * 1.8 - plate.order * 0.8);
      if (k <= 0) continue;
      let { x, z } = plate.pos;
      let { y } = plate.pos;
      let dx = plate.dir.x;
      let dz = plate.dir.z;
      if (plate.orbit) {
        const turn = fxTime.value * 1.1;
        const r = 0.62 + (1 - k) * 0.6;
        [x, z] = [
          (x * Math.cos(turn) + z * Math.sin(turn)) * r,
          (z * Math.cos(turn) - x * Math.sin(turn)) * r,
        ];
        y += Math.sin(fxTime.value * 2.2 + plate.order * 20) * 0.06;
        dx = x * 0.35;
        dz = z * 0.35;
      } else if (m.cast || m.moveForward !== 0) {
        // Léger flottement : les plaques lévitent, elles ne sont pas collées au corps.
        y += Math.sin(fxTime.value * 7 + plate.order * 12) * 0.012;
      }
      _q.setFromUnitVectors(
        UP,
        _dir.set(-cos * dx + sin * dz, plate.dir.y, sin * dx + cos * dz).normalize(),
      );
      _dir.set(m.pos.x - cos * x + sin * z, m.pos.y + y, m.pos.z + sin * x + cos * z);
      const glow = Math.max(a.flash, ending, 1 - k);
      this.put(_dir, plate.size * easeOutBack(k), plate.width, glow);
    }
    // Givre sur les avant-bras.
    for (const side of ['r', 'l'] as const) {
      _hand.copy(this.fx.hand(m.id, side));
      if (a.plates < 8) break;
      for (let i = 0; i < 2; i++) {
        _q.setFromUnitVectors(UP, _dir.set(i ? 0.5 : -0.5, 1, i ? -0.3 : 0.4).normalize());
        this.put(_hand, 0.17 * easeOutBack(a.open), 1.3, a.flash);
      }
    }
    if (Math.random() < dt * 9) {
      const t = Math.random() * 6.28;
      particles.emit(
        m.pos.x + Math.sin(t) * 0.5,
        m.pos.y + rand(0.3, 1.5),
        m.pos.z + Math.cos(t) * 0.5,
        0,
        -0.2,
        0,
        Math.random() < 0.4 ? ICE_GLINT : ICE_FLAKE,
        0,
        0.7,
      );
    }
  }

  update(w: World, dt: number): void {
    this.count = this.trailCount = 0;
    this.fly(w);
    for (let i = 0; i < 2; i++) {
      this.charge(w, i);
      this.armor(w.mages[i], this.armors[i], dt);
    }
    this.crystals.count = this.count;
    this.trails.count = this.trailCount;
    this.crystals.visible = this.count > 0;
    this.trails.visible = this.trailCount > 0;
    this.crystals.instanceMatrix.needsUpdate = this.trails.instanceMatrix.needsUpdate = true;
    this.glow.needsUpdate = true;
  }
}
