/** Terre : fissure incandescente qui file au sol et soulève des rochers. */
import * as THREE from 'three';
import type { SimEvent, World } from '../../sim/world';
import type { Fx, FxModule } from './context';
import { Mark } from './decals';
import { Shape, type Style } from './particles';
import { COLOR, NOISE, PREMULTIPLIED, clamp01, easeOutBack, hdr, rand, smooth } from './shared';

const FISSURE_LENGTH = 6;

const LIFE = 3.4;
const TRAVEL = 0.36;
const FISSURES = 2;
const ROCKS = 24;
const HALF_WIDTH = 1.3;

export const EARTH_DUST: Style = {
  shape: Shape.Smoke,
  color: hdr('#8d7358', 0.34),
  opacity: 0.5,
  life: 1.5,
  size: [0.3, 0.95],
  gravity: 0.1,
  drag: 2.4,
};
export const EARTH_SPARK: Style = {
  shape: Shape.Spark,
  color: hdr('#ffab3d', 4),
  life: 0.7,
  size: [0.022, 0.006],
  gravity: 7,
  drag: 0.8,
  stretch: 0.025,
};
export const EARTH_MOTE: Style = {
  shape: Shape.Glow,
  color: hdr('#ffa63a', 4),
  life: 1.6,
  size: [0.04, 0.01],
  gravity: -0.8,
  drag: 1,
};

/** Bloc irrégulier, plus large à la base. */
export function rockGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.5, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    // Même décalage pour les sommets confondus : la surface reste fermée.
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const n = Math.sin(x * 41.3 + y * 17.7 + z * 29.1) * 0.16;
    const taper = 1.12 - y * 0.55;
    p.setXYZ(i, x * (1 + n) * taper, y * (1 - n), z * (1 + n) * taper);
  }
  g.computeVertexNormals();
  return g;
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

const VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform float uAge, uSeed;
varying vec2 vP;
${NOISE}
float path(float z) {
  return (vnoise(vec2(z * 1.3, uSeed)) - 0.5) * 0.75 + (abs(fract(z * 1.15 + uSeed) - 0.5) - 0.25) * 0.42;
}
void main() {
  float z = vP.y, len = ${FISSURE_LENGTH.toFixed(1)};
  float front = len * min(1.0, uAge / ${TRAVEL}) + 0.15;
  if (z > front) discard;
  float n = fbm(vP * 4.0 + uSeed);
  float x = vP.x - path(z);
  float ends = smoothstep(-0.25, 0.35, z) * smoothstep(len + 0.1, len - 1.2, z);
  float close = 1.0 - smoothstep(${(LIFE - 1.1).toFixed(1)}, ${LIFE.toFixed(1)}, uAge);
  float width = (0.05 + 0.17 * ends) * (0.65 + n * 0.8) * close * smoothstep(0.0, 0.12, (front - z) / len + 0.03);
  float d = abs(x) - width;
  // Fentes secondaires en épi, de part et d'autre.
  float cell = fract(z * 1.6 + (x > 0.0 ? 0.5 : 0.0)) - 0.5;
  float side = abs(cell / 1.6 - (abs(x) - 0.3) * 0.55 + (n - 0.5) * 0.3) - 0.035 * close * smoothstep(1.05, 0.1, abs(x));
  side += smoothstep(0.5, 1.1, abs(x)) * 0.2 + (1.0 - ends) * 0.3;
  d = min(d, side);
  float heat = 0.35 * exp(-uAge * 0.5) + exp(-uAge * 1.1);
  float inside = smoothstep(0.02, -0.02, d);
  float lava = smoothstep(0.0, -0.14, d);
  vec3 color = mix(vec3(1.0, 0.16, 0.015), vec3(1.9, 0.95, 0.28), lava) * inside * (0.6 + n) * heat * 1.5;
  // Lueur sur les bords, et tête de propagation plus vive.
  color += vec3(1.0, 0.33, 0.05) * exp(-max(d, 0.0) * 9.0) * 0.32 * heat * ends;
  color += vec3(1.0, 0.6, 0.2) * exp(-(front - z) * 3.0) * inside * 1.2 * step(uAge, ${TRAVEL});
  float dark = clamp(inside + smoothstep(0.16, 0.0, d) * 0.6, 0.0, 1.0) * 0.9;
  float fade = smoothstep(${LIFE.toFixed(1)}, ${(LIFE - 0.6).toFixed(1)}, uAge) * smoothstep(${HALF_WIDTH}, 0.8, abs(vP.x));
  gl_FragColor = vec4(color * fade, dark * fade);
}`;

interface Rock {
  x: number;
  z: number;
  delay: number;
  height: number;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
}

export class EarthFx implements FxModule {
  readonly root = new THREE.Group();
  private readonly fissures;
  private readonly rocks: THREE.InstancedMesh;
  private next = 0;

  constructor(
    private readonly fx: Fx,
    material: THREE.Material,
  ) {
    const strip = new THREE.PlaneGeometry(HALF_WIDTH * 2, FISSURE_LENGTH + 0.8, 6, 20)
      .rotateX(-Math.PI / 2)
      .translate(0, 0, FISSURE_LENGTH / 2);
    this.rocks = new THREE.InstancedMesh(rockGeometry(), material, FISSURES * ROCKS);
    this.rocks.castShadow = this.rocks.receiveShadow = true;
    this.root.add(this.rocks);
    this.fissures = Array.from({ length: FISSURES }, () => {
      const uniforms = { uAge: { value: LIFE }, uSeed: { value: 0 } };
      const mesh = new THREE.Mesh(
        strip,
        new THREE.ShaderMaterial({
          ...PREMULTIPLIED,
          vertexShader: VERTEX,
          fragmentShader: FRAGMENT,
          uniforms,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        }),
      );
      mesh.renderOrder = 1;
      this.root.add(mesh);
      return {
        mesh,
        uniforms,
        origin: new THREE.Vector3(),
        sin: 0,
        cos: 1,
        rocks: Array.from({ length: ROCKS }, (): Rock => ({
          x: 0,
          z: 0,
          delay: 0,
          height: 1,
          quaternion: new THREE.Quaternion(),
          scale: new THREE.Vector3(),
        })),
      };
    });
    for (let i = 0; i < FISSURES * ROCKS; i++) this.rocks.setMatrixAt(i, _m.makeScale(0, 0, 0));
  }

  fissure(p: THREE.Vector3Like, yaw: number): void {
    const { particles, lights, decals, rocks, shake } = this.fx;
    const f = this.fissures[this.next];
    this.next = (this.next + 1) % FISSURES;
    f.uniforms.uAge.value = 0;
    f.uniforms.uSeed.value = Math.random() * 20;
    f.origin.set(p.x, 0, p.z);
    f.sin = Math.sin(yaw);
    f.cos = Math.cos(yaw);
    f.mesh.position.set(p.x, 0.05, p.z);
    f.mesh.rotation.y = yaw;

    f.rocks.forEach((r, i) => {
      const k = (i + 0.5) / ROCKS;
      const side = i % 2 ? 1 : -1;
      const along = 0.2 + k * (FISSURE_LENGTH - 0.4);
      const across = side * rand(0.45, 0.8) * (1 - k * 0.15);
      r.x = p.x + f.sin * along + f.cos * across;
      r.z = p.z + f.cos * along - f.sin * across;
      r.delay = k * TRAVEL;
      // Les rochers grandissent vers le bout, où l'onde culmine.
      const size = rand(0.6, 1.1) * (0.4 + 0.5 * Math.sin(Math.min(1, k * 1.2) * 2.2));
      r.height = size * rand(1.1, 1.7);
      r.scale.set(size * rand(0.55, 0.8), r.height, size * rand(0.55, 0.8));
      // Couchés vers l'extérieur de la fente.
      r.quaternion
        .setFromEuler(_e.set(0, yaw, -side * rand(0.25, 0.6)))
        .multiply(_q.setFromEuler(_e.set(rand(-0.2, 0.2), rand(0, 6), 0)));

      const cx = p.x + f.sin * along;
      const cz = p.z + f.cos * along;
      const vx = f.cos * side;
      const vz = -f.sin * side;
      particles.emit(
        r.x,
        0.2,
        r.z,
        vx * rand(0.6, 1.8),
        rand(0.4, 1.2),
        vz * rand(0.6, 1.8),
        EARTH_DUST,
        r.delay,
      );
      for (let j = 0; j < 2; j++)
        particles.emit(
          cx,
          0.08,
          cz,
          vx * rand(-1, 1.5),
          rand(2, 5.5),
          vz * rand(-1, 1.5),
          EARTH_SPARK,
          r.delay,
        );
      particles.emit(
        cx + rand(-0.3, 0.3),
        0.1,
        cz + rand(-0.3, 0.3),
        0,
        rand(0.2, 0.9),
        0,
        EARTH_MOTE,
        r.delay + rand(0, 1.4),
      );
    });
    particles.ring({ x: p.x, y: 0, z: p.z }, EARTH_DUST, 9, 0.4, 2, 0.5, 0.2);
    decals.add(p.x, p.z, Mark.Shock, 2.2, 0.55, COLOR.earth);
    rocks.burst(_p.set(p.x, 0.2, p.z), 10, 2.5, 3.5, 0.13);
    lights.add(_p.setY(0.6), COLOR.earth, 9, 0.5, 8);
    shake(0.085);
  }

  handle(e: SimEvent, w: World): void {
    if (e.type === 'cast' && e.spell === 'rampart')
      this.fissure(w.mages[e.mage].pos, w.mages[e.mage].yaw);
  }

  reset(): void {}

  update(_w: World, dt: number): void {
    let active = false;
    this.fissures.forEach((f, index) => {
      const before = f.uniforms.uAge.value;
      f.mesh.visible = before < LIFE;
      if (before >= LIFE + 0.2) return;
      active = true;
      const age = (f.uniforms.uAge.value = before + dt);
      const reach = FISSURE_LENGTH * clamp01(age / TRAVEL);
      const heat = 10 * Math.exp(-age * 1.3) * clamp01((LIFE - age) * 2);
      if (heat > 0.5)
        this.fx.lights.add(
          _p.set(f.origin.x + f.sin * reach * 0.75, 0.9, f.origin.z + f.cos * reach * 0.75),
          COLOR.earth,
          heat,
          0,
          8,
        );
      f.rocks.forEach((r, i) => {
        const t = age - r.delay;
        const rise = t <= 0 ? 0 : easeOutBack(clamp01(t / 0.2));
        const sink = smooth(LIFE - 1.5 + r.delay, LIFE + r.delay * 0.3, age);
        const up = Math.max(0, rise - sink * 1.4);
        // Enfoui d'un peu plus de sa demi-hauteur au repos.
        _p.set(r.x, (up - 0.72) * r.height * 0.62, r.z);
        _s.copy(r.scale).multiplyScalar(up > 0 ? 1 : 0);
        this.rocks.setMatrixAt(index * ROCKS + i, _m.compose(_p, r.quaternion, _s));
        if (t > 0 && t - dt <= 0 && i % 4 === 0)
          this.fx.rocks.burst(_p.setY(0.3), 3, 1.8, 3.2, 0.11);
      });
    });
    this.rocks.visible = active;
    if (active) this.rocks.instanceMatrix.needsUpdate = true;
  }
}
