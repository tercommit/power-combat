/** Glace : lance en vol, pics de cristal qui jaillissent du sol puis se brisent. */
import * as THREE from 'three';
import type { Projectile, SimEvent, World } from '../../sim/world';
import type { Fx, FxModule } from './context';
import { Mark } from './decals';
import { Shape, type Style } from './particles';
import { COLOR, NOISE, PREMULTIPLIED, fxTime, hdr, rand } from './shared';

const ICE_RADIUS = 1.8;
const LANCES = 9;
const BURSTS = 3;
const SPIKES = 30;
const HOLD = 1.25;
const AIR_HOLD = 0.4;

export const ICE_FLAKE: Style = {
  shape: Shape.Flake,
  color: hdr('#8fdcff', 2.2),
  opacity: 0.2,
  life: 0.9,
  size: [0.05, 0.02],
  gravity: 3,
  drag: 1.5,
};
export const ICE_GLINT: Style = {
  shape: Shape.Glint,
  color: hdr('#8fd8ff', 1.5),
  life: 0.7,
  size: [0.16, 0.02],
  gravity: 0.3,
  drag: 2,
};
export const ICE_MIST: Style = {
  shape: Shape.Smoke,
  color: hdr('#8cc4e6', 0.34),
  opacity: 0.3,
  life: 2,
  size: [0.4, 1.15],
  gravity: 0,
  drag: 1.8,
};
const TRAIL: Style = {
  shape: Shape.Glow,
  color: hdr('#4db8ff', 0.7),
  life: 0.5,
  size: [0.14, 0.02],
  drag: 1,
};

/** Cristal à facettes : reflets calculés par face, liserés vifs, sans éclairage de scène. */
export const crystalMaterial = (animated: boolean): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    defines: animated ? { ANIMATED: '' } : {},
    uniforms: { uTime: fxTime },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vView;
      varying float vH;
      varying float vFlash;
      #ifdef ANIMATED
        attribute vec2 aBirth;
      #endif
      void main() {
        vec3 p = position;
        vH = position.y;
        vFlash = 0.0;
        #ifdef ANIMATED
          float t = uTime - aBirth.x;
          if (t < 0.0 || t > aBirth.y) { gl_Position = vec4(2, 2, 2, 1); return; }
          float k = min(1.0, t / 0.17) - 1.0;
          p *= max(0.02, 1.0 + 2.7 * k * k * k + 1.7 * k * k);
          // Le cristal s'illumine juste avant de se briser.
          vFlash = exp(-t * 6.0) + smoothstep(0.16, 0.0, aBirth.y - t);
        #endif
        #ifdef USE_INSTANCING
          p = (instanceMatrix * vec4(p, 1.0)).xyz;
        #endif
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vView = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vView;
      varying float vH;
      varying float vFlash;
      void main() {
        vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
        vec3 e = normalize(-vView);
        float facing = abs(dot(n, e));
        vec3 light = normalize(vec3(-0.4, 0.8, 0.45));
        float diffuse = 0.5 + 0.5 * dot(n, light);
        float spec = pow(max(0.0, dot(reflect(-light, n), e)), 14.0);
        vec3 deep = vec3(0.012, 0.10, 0.30), pale = vec3(0.12, 0.46, 0.85);
        vec3 color = mix(deep, pale, diffuse * diffuse * 0.85);
        color += vec3(0.07, 0.38, 0.75) * pow(1.0 - facing, 2.0);
        color += vec3(0.8, 0.95, 1.0) * spec * 0.9;
        color += vec3(0.10, 0.45, 0.9) * smoothstep(0.35, 1.0, vH) * 0.45;
        color += vec3(0.10, 0.5, 1.0) * vFlash * 0.7;
        gl_FragColor = vec4(color, 1.0);
      }`,
  });

function spikeGeometry(): THREE.BufferGeometry {
  const profile = [
    [0.3, -0.12],
    [0.5, 0.3],
    [0.36, 0.72],
    [0, 1],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(profile, 5);
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _dir = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);

interface LanceSlot {
  id: number;
  root: THREE.Group;
  last: THREE.Vector3;
  trail: THREE.Group;
}

export class IceFx implements FxModule {
  readonly root = new THREE.Group();
  private readonly spikes: THREE.InstancedMesh;
  private readonly births = new THREE.InstancedBufferAttribute(
    new Float32Array(BURSTS * SPIKES * 2),
    2,
  );
  private readonly bursts = Array.from({ length: BURSTS }, () => ({
    pos: new THREE.Vector3(),
    air: false,
    breakIn: 0,
  }));
  private next = 0;
  private readonly lances: LanceSlot[];

  constructor(private readonly fx: Fx) {
    const geometry = spikeGeometry();
    geometry.setAttribute('aBirth', this.births);
    this.spikes = new THREE.InstancedMesh(geometry, crystalMaterial(true), BURSTS * SPIKES);
    this.root.add(this.spikes);

    const crystal = crystalMaterial(false);
    const shaft = new THREE.LatheGeometry(
      [
        [0, -0.85],
        [0.045, -0.5],
        [0.05, 0.25],
        [0.12, 0.42],
        [0.05, 0.75],
        [0, 1.05],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      6,
    ).rotateX(Math.PI / 2);
    // Traînée : deux rubans croisés qui s'effilent vers l'arrière.
    const a = new THREE.PlaneGeometry(1, 1, 1, 12).rotateX(Math.PI / 2).translate(0, 0, -0.5);
    const trailMaterial = new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      side: THREE.DoubleSide,
      uniforms: { uTime: fxTime },
      vertexShader: /* glsl */ `
        varying vec2 vT;
        void main() {
          vT = vec2(position.x * 2.0, -position.z);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vT;
        ${NOISE}
        void main() {
          float w = 1.0 - vT.y * 0.55;
          float x = abs(vT.x) / w;
          float n = fbm(vec2(vT.x * 4.0, vT.y * 7.0 + uTime * 14.0));
          float a = max(0.0, 1.0 - x) * (1.0 - vT.y);
          vec3 c = vec3(0.10, 0.45, 1.0) * a * (0.35 + 1.5 * n) + vec3(0.5, 0.9, 1.0) * pow(a, 5.0) * 1.6;
          gl_FragColor = vec4(c * 1.4, 0.0);
        }`,
    });
    this.lances = Array.from({ length: LANCES }, () => {
      const root = new THREE.Group();
      const trail = new THREE.Group();
      const flat = new THREE.Mesh(a, trailMaterial);
      const upright = new THREE.Mesh(a, trailMaterial);
      upright.rotation.z = Math.PI / 2;
      flat.renderOrder = upright.renderOrder = 4;
      trail.add(flat, upright);
      root.add(new THREE.Mesh(shaft, crystal), trail);
      this.root.add(root);
      return { id: -1, root, last: new THREE.Vector3(), trail };
    });
  }

  burst(p: THREE.Vector3Like): void {
    const { particles, decals, lights, shake } = this.fx;
    const air = p.y > 1.9;
    const index = this.next;
    this.next = (index + 1) % BURSTS;
    const burst = this.bursts[index];
    if (burst.breakIn > 0) this.shatter(burst);
    burst.pos.set(p.x, air ? p.y : 0, p.z);
    burst.air = air;
    burst.breakIn = air ? AIR_HOLD : HOLD;
    const offset = Math.random() * 6;
    for (let i = 0; i < SPIKES; i++) {
      const n = index * SPIKES + i;
      let delay = 0;
      if (air) {
        // Étoile de givre suspendue.
        const y = 1 - ((i + 0.5) / SPIKES) * 2;
        const a = i * 2.4 + offset;
        const r = Math.sqrt(1 - y * y);
        _dir.set(Math.cos(a) * r, y, Math.sin(a) * r);
        _s.set(0.13, rand(0.45, 0.95), 0.13);
        _p.copy(burst.pos).addScaledVector(_dir, 0.08);
      } else {
        // Couronnes : petits cristaux au centre, grands pics couchés vers l'extérieur.
        const k = Math.sqrt((i + 0.6) / SPIKES);
        const a = i * 2.4 + offset + rand(-0.2, 0.2);
        const r = 0.35 + k * (ICE_RADIUS - 0.45);
        const tilt = 0.12 + k * 0.62;
        _dir.set(Math.cos(a) * tilt, 1, Math.sin(a) * tilt).normalize();
        const big = Math.sin(Math.min(1, k * 1.15) * Math.PI * 0.62);
        const h = (0.35 + 0.95 * big) * rand(0.65, 1.25);
        const w = 0.13 + h * rand(0.16, 0.26);
        _s.set(w, h, w);
        _p.set(p.x + Math.cos(a) * r, 0, p.z + Math.sin(a) * r);
        delay = k * 0.13;
      }
      _q.setFromUnitVectors(UP, _dir);
      this.spikes.setMatrixAt(n, _m.compose(_p, _q, _s));
      this.births.setXY(n, fxTime.value + delay, burst.breakIn - delay + rand(0, 0.05));
    }
    this.spikes.instanceMatrix.needsUpdate = this.births.needsUpdate = true;

    particles.burst(p, ICE_FLAKE, 26, 4.5, 1);
    particles.burst(p, ICE_GLINT, 10, 2, 0.5, 0.5);
    if (air) particles.burst(p, ICE_MIST, 5, 0.8);
    else {
      particles.ring(burst.pos, ICE_MIST, 16, 0.9, 1.5, 0.12, 0.28);
      decals.add(p.x, p.z, Mark.Frost, ICE_RADIUS * 1.35, 4.5, COLOR.ice);
      decals.add(p.x, p.z, Mark.Shock, ICE_RADIUS * 1.6, 0.5, COLOR.ice);
    }
    lights.add({ x: p.x, y: Math.max(p.y, 0.9), z: p.z }, COLOR.ice, 18, 0.7, 9);
    lights.add({ x: p.x, y: burst.pos.y + 1, z: p.z }, COLOR.ice, 6, burst.breakIn * 1.4, 6);
    shake(0.03);
  }

  /** Les pics éclatent : poussière et éclats de cristal. */
  private shatter(b: { pos: THREE.Vector3; air: boolean; breakIn: number }): void {
    b.breakIn = 0;
    _p.copy(b.pos);
    if (!b.air) _p.y = 0.35;
    const spread = b.air ? 0.5 : ICE_RADIUS * 0.8;
    this.fx.ice.burst(_p, b.air ? 18 : 30, 2.2, 1.6, 0.09, spread);
    this.fx.particles.burst(_p, ICE_FLAKE, 22, 2, 1, spread);
    this.fx.particles.burst(_p, ICE_GLINT, 8, 0.8, 0.5, spread);
  }

  /** Givre semé tous les 20 cm, quel que soit le nombre d'images par seconde. */
  private trail(from: THREE.Vector3, to: THREE.Vector3Like): void {
    _dir.copy(to).sub(from);
    const n = Math.min(40, Math.ceil(_dir.length() / 0.25));
    for (let i = 0; i < n; i++) {
      _p.copy(from).addScaledVector(_dir, (i + Math.random()) / n);
      const a = i * 1.1 + fxTime.value * 20;
      const vx = Math.cos(a) * 0.5;
      const vy = Math.sin(a) * 0.5;
      const style = i % 5 === 0 ? ICE_GLINT : i % 2 ? ICE_FLAKE : TRAIL;
      this.fx.particles.emit(_p.x, _p.y, _p.z, vx, vy, rand(-0.3, 0.3), style);
    }
  }

  private slotFor(l: Projectile): LanceSlot | undefined {
    const known = this.lances.find((s) => s.id === l.id);
    if (known) return known;
    const slot = this.lances.find((s) => s.id === -1);
    if (!slot) return undefined;
    slot.id = l.id;
    // Repart du point de lancer, même si la première image arrive un peu tard.
    slot.last.copy(l.pos).addScaledVector(_dir.copy(l.vel), Math.min(0, 0.04 - l.age));
    slot.root.quaternion.setFromUnitVectors(FORWARD, _dir.normalize());
    return slot;
  }

  handle(e: SimEvent): void {
    if (e.type === 'erupt' && e.spell === 'blizzard') this.burst(e.pos);
  }

  reset(): void {}

  update(w: World, dt: number): void {
    const lances = w.projectiles.filter((p) => p.spell === 'shards');
    for (const slot of this.lances)
      if (slot.id !== -1 && !lances.some((l) => l.id === slot.id)) slot.id = -1;
    for (const l of lances) {
      const slot = this.slotFor(l);
      if (!slot) continue;
      this.trail(slot.last, l.pos);
      slot.last.copy(l.pos);
      slot.root.position.copy(slot.last);
      slot.root.rotateZ(dt * 9);
      slot.trail.scale.set(0.34, 0.34, Math.min(4.5, 0.3 + l.age * 26));
      this.fx.lights.add(l.pos, COLOR.ice, 10, 0, 7);
    }
    for (const slot of this.lances) slot.root.visible = slot.id !== -1;
    for (const b of this.bursts) {
      if (b.breakIn <= 0) continue;
      b.breakIn -= dt;
      if (b.breakIn <= 0) this.shatter(b);
    }
  }
}
