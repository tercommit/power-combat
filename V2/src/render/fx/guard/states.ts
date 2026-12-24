/** États subis : étoiles et spirale au-dessus d'un mage désorienté, indices de choc et de froid. */
import * as THREE from 'three';
import type { World } from '../../../sim/world';
import type { Fx } from '../context';
import { ICE_FLAKE } from '../ice';
import { BOLT_SPARK } from '../lightning';
import { PREMULTIPLIED, clamp01, fxTime, hdr, rand } from '../shared';
import { InstancePool } from './instancePool';

const MAGES = 5;
const STARS = 4;

const SPIRAL_VERTEX = /* glsl */ `
attribute vec2 aData;
varying vec3 vP;
void main() {
  vP = vec3(position.xz, aData.x);
  gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const SPIRAL_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec3 vP;
void main() {
  float r = length(vP.xy);
  if (r > 1.0) discard;
  float a = atan(vP.y, vP.x) / 6.28318;
  float arm = abs(fract(a + r * 1.6 - uTime * 1.5) - 0.5);
  float v = smoothstep(0.17, 0.06, arm) * smoothstep(1.0, 0.8, r) * smoothstep(0.02, 0.2, r);
  gl_FragColor = vec4(vec3(1.7, 1.0, 2.4) * v * vP.z, 0.5 * v * vP.z);
}`;

/** Étoile à cinq branches en volume. */
function star(): THREE.BufferGeometry {
  const points: number[] = [];
  const at = (i: number) => {
    const a = (i / 10) * Math.PI * 2;
    const r = i % 2 ? 0.42 : 1;
    return [Math.sin(a) * r, Math.cos(a) * r, 0];
  };
  for (let i = 0; i < 10; i++)
    for (const side of [1, -1]) points.push(0, 0, 0.35 * side, ...at(i), ...at(i + 1));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.computeVertexNormals();
  return g;
}

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

export class States {
  readonly root = new THREE.Group();
  private readonly stars: InstancePool;
  private readonly spirals: InstancePool;

  constructor(private readonly fx: Fx) {
    this.stars = new InstancePool(
      star(),
      new THREE.MeshBasicMaterial({ color: hdr('#ffd75e', 1.9), side: THREE.DoubleSide }),
      MAGES * STARS,
    );
    this.spirals = new InstancePool(
      new THREE.RingGeometry(0, 1, 28, 3).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        side: THREE.DoubleSide,
        uniforms: { uTime: fxTime },
        vertexShader: SPIRAL_VERTEX,
        fragmentShader: SPIRAL_FRAGMENT,
      }),
      MAGES,
    );
    this.spirals.mesh.renderOrder = 4;
    this.root.add(this.stars.mesh, this.spirals.mesh);
  }

  update(w: World, dt: number): void {
    const t = fxTime.value;
    const { particles } = this.fx;
    this.stars.begin();
    this.spirals.begin();
    for (const m of w.mages) {
      if (m.hp <= 0) continue;
      if (m.shock > 0 && Math.random() < dt * 26) {
        _p.set(m.pos.x + rand(-0.3, 0.3), m.pos.y + rand(0.3, 1.7), m.pos.z + rand(-0.3, 0.3));
        particles.burst(_p, BOLT_SPARK, 2, 1.8, 0.2, 0.05);
      }
      if (m.slow > 0 && m.freeze === 0 && Math.random() < dt * 12) {
        _p.set(m.pos.x + rand(-0.35, 0.35), m.pos.y + rand(0.05, 0.9), m.pos.z + rand(-0.35, 0.35));
        particles.burst(_p, ICE_FLAKE, 1, 0.25);
      }
      if (m.disoriented <= 0) continue;
      // S'ouvre avec un rebond, se referme sur la fin : on voit le contrôle revenir.
      const k = clamp01(m.disoriented * 3);
      const y = m.pos.y + 2.2;
      const tilt = 0.32;
      _p.set(m.pos.x, y, m.pos.z);
      _q.setFromEuler(_e.set(tilt * Math.cos(t * 1.7), 0, tilt * Math.sin(t * 1.7)));
      this.spirals.add(_p, _q, _s.setScalar(0.5 * k), k, 0);
      for (let i = 0; i < STARS; i++) {
        const a = t * 4.2 + (i / STARS) * Math.PI * 2;
        _p.set(Math.cos(a) * 0.52 * k, 0.05, Math.sin(a) * 0.52 * k).applyQuaternion(_q);
        _p.x += m.pos.x;
        _p.y += y;
        _p.z += m.pos.z;
        _s.setScalar(0.15 * k);
        this.stars.add(_p, _starTurn.setFromEuler(_e.set(0, t * 5 + i, 0)), _s, 0, 0);
      }
    }
    this.stars.end();
    this.spirals.end();
  }
}

const _starTurn = new THREE.Quaternion();
