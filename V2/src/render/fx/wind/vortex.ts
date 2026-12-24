/** Charge du vent : petit tourbillon qui s'enroule autour de chaque main. */
import * as THREE from 'three';
import { SPELLS } from '../../../sim/spells';
import type { World } from '../../../sim/world';
import type { Fx } from '../context';
import { InstancePool } from '../guard/instancePool';
import { COLOR, PREMULTIPLIED, clamp01, fxTime } from '../shared';
import { WIND_MOTE } from './styles';

const RIBBONS = 5;

/** aData.x = charge, aData.y = numéro du ruban. */
const VERTEX = /* glsl */ `
attribute vec2 aData;
uniform float uTime;
varying vec3 vR;
void main() {
  float s = position.x, id = aData.y, k = aData.x;
  float a = uTime * (9.0 + id) + id * 2.4 + s * 3.6;
  float tilt = id * 1.256;
  float r = (0.75 + 0.35 * sin(id * 2.0 + s * 2.0)) * (1.6 - 0.6 * k);
  vec3 p = vec3(cos(a) * r, sin(a) * r * cos(tilt), sin(a) * r * sin(tilt));
  vec4 mv = viewMatrix * instanceMatrix * vec4(p, 1.0);
  mv.y += position.y * 0.012 * sin(3.1416 * s);
  vR = vec3(s, position.y, k);
  gl_Position = projectionMatrix * mv;
}`;
const FRAGMENT = /* glsl */ `
varying vec3 vR;
void main() {
  float s = clamp(vR.x, 0.0, 1.0);
  float a = s * smoothstep(1.0, 0.9, s) * max(0.0, 1.0 - vR.y * vR.y) * vR.z;
  gl_FragColor = vec4(vec3(0.55, 2.1, 1.6) * a, 0.0);
}`;

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

export class HandVortices {
  readonly pool: InstancePool;

  constructor(private readonly fx: Fx) {
    this.pool = new InstancePool(
      new THREE.PlaneGeometry(1, 2, 18, 1).translate(0.5, 0, 0),
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        side: THREE.DoubleSide,
        uniforms: { uTime: fxTime },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      }),
      RIBBONS * 4,
    );
    this.pool.mesh.renderOrder = 5;
  }

  update(w: World, dt: number): void {
    this.pool.begin();
    for (const m of w.mages) {
      const { cast } = m;
      if (m.element !== 'wind' || !cast || cast.released || cast.slot === 3) continue;
      const k = clamp01(cast.time / SPELLS[cast.spell].windup);
      _s.setScalar(0.16 + 0.07 * cast.slot);
      for (const side of ['r', 'l'] as const) {
        _p.copy(this.fx.hand(m.id, side));
        for (let i = 0; i < RIBBONS; i++) this.pool.add(_p, _q, _s, 0.35 + 0.65 * k, i);
        if (Math.random() < dt * 25) this.fx.particles.burst(_p, WIND_MOTE, 1, 0.5, 0.2, 0.2);
      }
      this.fx.lights.add(_p, COLOR.wind, 5 * k, 0, 6);
    }
    this.pool.end();
  }
}
