/** Éclairs en ruban, entièrement animés par la carte graphique ; communs à tous les ultimes. */
import * as THREE from 'three';
import { fxTime, rand } from '../shared';
import { HASH, seeded, shader } from './common';

const MAX = 72;
const STEPS = 18;

export class Bolts {
  readonly mesh: THREE.Mesh;
  private readonly from = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly to = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly look = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private cursor = 0;

  constructor() {
    const g = seeded(new THREE.PlaneGeometry(1, 2, STEPS, 1).translate(0.5, 0, 0), MAX);
    g.setAttribute('aFrom', this.from);
    g.setAttribute('aTo', this.to);
    g.setAttribute('aLook', this.look);
    this.mesh = new THREE.Mesh(
      g,
      shader(
        { uTime: fxTime },
        /* glsl */ `
        attribute vec4 aFrom, aTo, aLook; // naissance, durée ; largeur, écart, blancheur, graine
        uniform float uTime;
        varying vec3 vB;
        ${HASH}
        vec3 at(float t, float turn) {
          vec3 d = aTo.xyz - aFrom.xyz;
          vec3 n = normalize(d + 1e-4);
          vec3 side = normalize(cross(n, abs(n.y) > 0.8 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0)));
          vec3 up = cross(side, n);
          float i = floor(t * ${STEPS.toFixed(1)} + 0.5);
          float free = min(1.0, 5.0 * t * (1.0 - t)) * aLook.y;
          float bow = sin(t * 5.0 + turn) * 0.8;
          return aFrom.xyz + d * t
            + side * free * (h1(i + turn) - 0.5 + bow) + up * free * (h1(i * 1.7 + turn * 3.1) - 0.5);
        }
        void main() {
          float age = uTime - aFrom.w;
          if (age < 0.0 || age >= aTo.w) { gl_Position = vec4(2, 2, 2, 1); return; }
          // Le tracé change quelques fois, sans clignoter.
          float turn = floor(age / 0.085) * 7.3 + aLook.w;
          float t = position.x, e = 1.0 / ${STEPS.toFixed(1)};
          vec4 a = viewMatrix * vec4(at(t, turn), 1.0);
          vec4 b = viewMatrix * vec4(at(min(1.0, t + e), turn), 1.0);
          vec4 c = viewMatrix * vec4(at(max(0.0, t - e), turn), 1.0);
          vec2 d = b.xy - c.xy;
          d /= max(length(d), 1e-4);
          a.xy += vec2(-d.y, d.x) * position.y * max(aLook.x * (1.0 - 0.5 * t) * min(1.0, -a.z * 0.09), -a.z * 0.008);
          gl_Position = projectionMatrix * a;
          float k = age / aTo.w;
          vB = vec3(position.y, (1.0 - k) * (1.0 - k) * min(1.0, 0.4 + age * 20.0), aLook.z);
        }`,
        /* glsl */ `
        varying vec3 vB;
        void main() {
          float x = min(1.0, abs(vB.x));
          float halo = (1.0 - x) * (1.0 - x) * (1.0 - x);
          vec3 c = vec3(0.34, 0.12, 1.0) * halo * 1.3 + vec3(1.0, 0.9, 1.0) * smoothstep(0.26, 0.1, x) * vB.z;
          gl_FragColor = vec4(c * vB.y, 0.0);
        }`,
      ),
    );
    this.mesh.renderOrder = 7;
  }

  add(
    a: THREE.Vector3Like,
    b: THREE.Vector3Like,
    width: number,
    life: number,
    jag = 0.6,
    delay = 0,
    white = 2.2,
  ): void {
    const i = this.cursor;
    this.cursor = (i + 1) % MAX;
    this.from.setXYZW(i, a.x, a.y, a.z, fxTime.value + delay);
    this.to.setXYZW(i, b.x, b.y, b.z, life);
    this.look.setXYZW(i, width, jag, white, rand(0, 40));
    this.from.needsUpdate = this.to.needsUpdate = this.look.needsUpdate = true;
  }

  reset(): void {
    for (let i = 0; i < MAX; i++) this.to.setW(i, 0);
    this.to.needsUpdate = true;
  }
}
