/**
 * Éclats et ondes d'impact : un seul appel de dessin, animé par la carte graphique
 * (comme les marques au sol). Partagé par impact() et la garde.
 */
import * as THREE from 'three';
import { PREMULTIPLIED, fxTime } from '../shared';

const MAX = 28;

export enum Flare {
  /** Étoile de lumière à branches inégales : le choc. */
  Star,
  /** Anneau qui s'élargit, face à la caméra ou à la direction donnée. */
  Ring,
  /** Anneau qui se resserre : absorption, retour après l'esquive. */
  Gather,
  /** Entaille en croissant. */
  Cut,
}

class Flares {
  readonly mesh: THREE.Mesh;
  private readonly place = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly info = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly tint = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  private readonly facing = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  private cursor = 0;

  constructor() {
    const plane = new THREE.PlaneGeometry(2, 2, 2, 2);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', plane.getAttribute('position'));
    g.setIndex(plane.getIndex());
    g.instanceCount = MAX;
    g.setAttribute('aPlace', this.place);
    g.setAttribute('aInfo', this.info);
    g.setAttribute('aTint', this.tint);
    g.setAttribute('aFacing', this.facing);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        side: THREE.DoubleSide,
        uniforms: { uTime: fxTime },
        vertexShader: /* glsl */ `
          attribute vec4 aPlace, aInfo;
          attribute vec3 aTint, aFacing;
          uniform float uTime;
          varying vec2 vP;
          varying vec3 vInfo;
          varying vec3 vTint;
          void main() {
            float t = uTime - aInfo.x;
            if (t < 0.0 || t >= aInfo.y) { gl_Position = vec4(2, 2, 2, 1); return; }
            vP = position.xy;
            vInfo = vec3(t / aInfo.y, aInfo.z, aInfo.w);
            vTint = aTint;
            vec4 mv = viewMatrix * vec4(aPlace.xyz, 1.0);
            if (dot(aFacing, aFacing) > 0.1) {
              vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), aFacing));
              vec3 up = cross(aFacing, side);
              mv += viewMatrix * vec4((side * position.x + up * position.y) * aPlace.w, 0.0);
            } else {
              // Face à la caméra, et un peu devant le corps touché.
              mv.xyz *= 1.0 - min(0.35, 0.5 / max(-mv.z, 0.1));
              mv.xy += position.xy * aPlace.w;
            }
            vTint *= smoothstep(0.4, 1.6, -mv.z);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vP;
          varying vec3 vInfo;
          varying vec3 vTint;
          void main() {
            float k = clamp(vInfo.x, 0.0, 1.0), type = vInfo.y, seed = vInfo.z;
            float d = length(vP), v = 0.0, white = 0.0;
            if (d > 1.0) discard;
            float out_ = (1.0 - k) * (1.0 - k);
            float e = 1.0 - pow(1.0 - k, 3.0);
            if (type < 0.5) {
              // Six branches de longueurs inégales, effilées, qui se rétractent.
              float a = atan(vP.y, vP.x) + seed * 6.28;
              float cell = a * 6.0 / 6.28318;
              float id = mod(floor(cell + 0.5), 6.0);
              float reach = (0.45 + 0.55 * fract(sin((id + seed * 9.0) * 78.2) * 43.7)) * (0.55 + 0.45 * e);
              float across = abs(fract(cell + 0.5) - 0.5) * 6.28318 / 6.0 * d;
              float width = 0.075 * (1.0 - k) * max(0.0, 1.0 - d / reach);
              v = smoothstep(width, width * 0.3, across) * step(d, reach) * step(0.001, width);
              float ball = max(0.0, exp(-d * d * 60.0 / (0.3 + out_)) - 0.01);
              v = v * 1.3 + ball * 0.8;
              white = v * 0.25;
              v *= smoothstep(1.0, 0.5, k);
            } else if (type < 2.5) {
              float r = type < 1.5 ? 0.1 + 0.84 * e : 0.94 * (1.0 - k * k);
              float w = type < 1.5 ? 0.015 + 0.13 * (1.0 - e) : 0.05;
              v = smoothstep(r - w * 2.0, r, d) * smoothstep(r + 0.03, r, d);
              v *= type < 1.5 ? out_ + 0.25 * (1.0 - k) : sin(3.1416 * k);
              // Encore ramassé sur lui-même, l'anneau ferait une boule blanche.
              v *= smoothstep(0.0, 0.3, k);
              white = smoothstep(0.7, 1.0, v) * 0.2;
            } else {
              float s = seed * 6.28;
              vec2 q = mat2(cos(s), sin(s), -sin(s), cos(s)) * vP;
              float bend = q.y + 0.35 * q.x * q.x - 0.1;
              float w = 0.09 * (1.0 - k) * max(0.0, 1.0 - q.x * q.x * 1.3);
              v = smoothstep(w, w * 0.2, abs(bend)) * step(0.002, w) * step(q.x, -1.0 + 2.6 * min(1.0, k * 5.0)) * 1.6;
              white = v * 0.4;
            }
            gl_FragColor = vec4(vTint * v + vec3(white) * dot(vTint, vec3(0.33)), 0.0);
          }`,
      }),
    );
    this.mesh.renderOrder = 6;
    this.reset();
  }

  /** Nombre d'éclats nés depuis moins de 0,15 s à moins de 2 m : une salve ne doit pas aveugler. */
  crowd(p: THREE.Vector3Like): number {
    let n = 0;
    for (let i = 0; i < MAX; i++) {
      if (fxTime.value - this.info.getX(i) > 0.15) continue;
      const dx = this.place.getX(i) - p.x;
      const dy = this.place.getY(i) - p.y;
      const dz = this.place.getZ(i) - p.z;
      if (dx * dx + dy * dy + dz * dz < 4) n++;
    }
    return n;
  }

  /** `dir` : direction à laquelle l'onde fait face ; sinon elle regarde la caméra. */
  add(
    p: THREE.Vector3Like,
    type: Flare,
    radius: number,
    life: number,
    color: THREE.Color,
    delay = 0,
    dir?: THREE.Vector3Like,
  ): void {
    const k = 1 / (1 + 0.45 * Math.max(0, this.crowd(p) - 1));
    const i = this.cursor;
    this.cursor = (i + 1) % MAX;
    this.place.setXYZW(i, p.x, p.y, p.z, radius);
    this.info.setXYZW(i, fxTime.value + delay, life, type, Math.random());
    this.tint.setXYZ(i, color.r * k, color.g * k, color.b * k);
    this.facing.setXYZ(i, dir?.x ?? 0, dir?.y ?? 0, dir?.z ?? 0);
    for (const a of [this.place, this.info, this.tint, this.facing]) a.needsUpdate = true;
  }

  reset(): void {
    for (let i = 0; i < MAX; i++) this.info.setXYZW(i, -100, 0, 0, 0);
    this.info.needsUpdate = true;
  }
}

/** Le jeu n'a qu'une scène : un seul exemplaire, ajouté par GuardFx. */
export const flares = new Flares();
