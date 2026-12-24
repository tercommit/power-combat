/** Lame d'air : croissant tranchant incliné, suivi de son sillage. */
import * as THREE from 'three';
import { SPELLS } from '../../../sim/spells';
import type { World } from '../../../sim/world';
import type { Fx } from '../context';
import { InstancePool } from '../guard/instancePool';
import { COLOR, NOISE, PREMULTIPLIED, clamp01, fxTime, rand } from '../shared';
import { WIND_MOTE, WIND_STREAK } from './styles';

/** Demi-envergure affichée : rayon de contact réel (0,4) plus celui d'un corps. */
const REACH = 0.95;

const LEAN = 0.85;

const VERTEX = /* glsl */ `
attribute vec2 aData;
varying vec3 vB;
varying vec2 vData;
void main() {
  float a = mix(-1.45, 1.45, position.x), v = position.y;
  // Croissant bombé vers +z : épais au milieu, effilé aux pointes, puis traîne.
  float body = 0.5 * cos(a * 1.05);
  float r = 1.0 - (1.0 - v) * body;
  vec3 p = vec3(sin(a) * r, 0.0, cos(a) * r - 0.75);
  p.z -= position.z * (1.0 - v) * (0.5 + 1.1 * cos(a));
  vB = vec3(position.x, v, position.z);
  vData = aData;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec3 vB;
varying vec2 vData;
${NOISE}
void main() {
  float u = vB.x, v = clamp(vB.y, 0.0, 1.0);
  float tips = smoothstep(0.0, 0.16, u) * smoothstep(1.0, 0.84, u);
  float n = fbm(vec2(u * 9.0, v * 2.0 + uTime * 9.0 + vData.y));
  vec3 color;
  float cover;
  if (vB.z < 0.5) {
    // Fil blanc très net, corps vert translucide.
    float wire = smoothstep(0.8, 0.95, v) + 0.4 * smoothstep(0.16, 0.0, v);
    color = vec3(0.14, 1.0, 0.7) * (0.45 + 1.1 * v * n) + vec3(1.2, 2.3, 1.9) * wire * tips;
    cover = 0.3 * v;
  } else {
    float lines = smoothstep(0.5, 0.75, vnoise(vec2(u * 26.0 + vData.y, v * 1.5 + uTime * 6.0)));
    color = vec3(0.2, 1.0, 0.75) * lines * v * v * 0.7;
    cover = 0.0;
  }
  float power = tips * vData.x;
  gl_FragColor = vec4(color * power, cover * power);
}`;

function crescent(): THREE.BufferGeometry {
  const sheets = [0, 1].map((layer) =>
    new THREE.PlaneGeometry(1, 1, 28, 4).translate(0.5, 0.5, layer).toNonIndexed(),
  );
  const g = new THREE.BufferGeometry();
  const positions = sheets.map((s) => s.getAttribute('position').array as Float32Array);
  const all = new Float32Array(positions[0].length * 2);
  positions.forEach((p, i) => all.set(p, i * p.length));
  g.setAttribute('position', new THREE.BufferAttribute(all, 3));
  return g;
}

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

export class Blades {
  readonly pool: InstancePool;

  constructor(private readonly fx: Fx) {
    this.pool = new InstancePool(
      crescent(),
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        side: THREE.DoubleSide,
        uniforms: { uTime: fxTime },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      }),
      24,
    );
    this.pool.mesh.renderOrder = 4;
  }

  update(w: World, dt: number): void {
    const { particles, lights, hand } = this.fx;
    this.pool.begin();
    for (const m of w.mages) {
      if (m.cast?.spell !== 'airBlade' || m.cast.released) continue;
      // Le croissant se forme devant les mains.
      const k = clamp01(m.cast.time / SPELLS.airBlade.windup);
      _p.copy(hand(m.id, 'both'));
      _p.x += Math.sin(m.yaw) * 0.3;
      _p.z += Math.cos(m.yaw) * 0.3;
      this.draw(m.id, m.yaw, 0, REACH * (0.25 + 0.6 * k), k);
    }
    for (const b of w.projectiles) {
      if (b.spell !== 'airBlade') continue;
      _p.set(b.pos.x, b.pos.y, b.pos.z);
      const yaw = Math.atan2(b.vel.x, b.vel.z);
      const pitch = -Math.atan2(b.vel.y, Math.hypot(b.vel.x, b.vel.z));
      const grow = 0.85 + 0.15 * clamp01(b.age * 8);
      this.draw(b.id, yaw, pitch, REACH * grow * (b.bounces ? 1.2 : 1), 1.1);
      lights.add(_p, COLOR.wind, 5, 0, 6);
      const count = Math.floor(dt * 90 + Math.random());
      for (let i = 0; i < count; i++) {
        const side = rand(-0.8, 0.8);
        const back = Math.random() * dt;
        particles.emit(
          b.pos.x + Math.cos(yaw) * side - b.vel.x * back,
          b.pos.y + side * 0.35,
          b.pos.z - Math.sin(yaw) * side - b.vel.z * back,
          b.vel.x * 0.25,
          rand(-0.4, 0.4),
          b.vel.z * 0.25,
          i % 4 ? WIND_STREAK : WIND_MOTE,
        );
      }
    }
    this.pool.end();
  }

  /**
   * Deux croissants croisés, l'un franc, l'autre plus pâle. Cabrés : la lame montre sa
   * surface à celui qui la lance comme à celui qui la reçoit.
   */
  private draw(id: number, yaw: number, pitch: number, size: number, power: number): void {
    const roll = id % 2 ? 0.42 : -0.42;
    _s.setScalar(size);
    this.pool.add(_p, _q.setFromEuler(_e.set(pitch - LEAN, yaw, roll, 'YXZ')), _s, power, id);
    _s.setScalar(size * 0.78);
    this.pool.add(
      _p,
      _q.setFromEuler(_e.set(pitch - LEAN * 0.4, yaw, -roll * 1.4, 'YXZ')),
      _s,
      power * 0.5,
      id,
    );
  }
}
