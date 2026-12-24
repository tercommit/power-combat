/** Élément qui vit dans les deux mains : flammes, étincelles, givre, éclats de roche ou souffle. */
import * as THREE from 'three';
import { ELEMENT_ORDER, type ElementId } from '../../sim/elements';
import { NOISE } from '../arena/glsl';
import { PREMULTIPLIED, fxTime } from '../fx/shared';
import type { Look } from './lookMaterial';

const VERTEX = /* glsl */ `
attribute float aHand;
uniform vec3 uPalms[2];
uniform vec2 uHands;
uniform int uKind;
varying vec2 vUv;
varying float vPower;
varying float vSeed;
void main() {
  vUv = position.xy * 2.0;
  vPower = aHand < 0.5 ? uHands.x : uHands.y;
  vSeed = aHand * 17.0;
  float size = 0.34 + 0.2 * clamp(vPower - 0.8, 0.0, 1.5);
  vec3 center = uPalms[int(aHand + 0.5)];
  if (uKind == 0) center.y += size * 0.24;
  vec4 mv = viewMatrix * vec4(center, 1.0);
  // Un peu vers la caméra : la main ne coupe pas la lueur en deux.
  mv.xyz *= 1.0 - 0.1 / max(0.5, -mv.z);
  mv.xy += position.xy * size * (uKind == 0 ? vec2(0.8, 1.35) : vec2(1.0));
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying float vPower;
varying float vSeed;
uniform float uTime;
uniform int uKind;
uniform vec3 uGlowColor, uCoreColor;
${NOISE}
const float TAU = 6.2831853;
void main() {
  vec2 p = clamp(vUv, -1.0, 1.0);
  float r = length(p);
  float angle = atan(p.y, p.x);
  float t = uTime + vSeed;
  float halo = pow(max(0.0, 1.0 - r), 2.5) * 0.35;
  float body = 0.0, core = 0.0;
  if (uKind == 0) {
    // Flammèches qui montent.
    float y = p.y * 0.5 + 0.5;
    float n = noise2(vec2(p.x * 2.6 + vSeed, y * 2.4 - t * 2.6));
    float width = 0.62 * sqrt(clamp(y * 3.0, 0.0, 1.0)) * (1.0 - y) + 0.02;
    float d = abs(p.x + (n - 0.5) * 0.75 * y) / width;
    float heat = (1.0 - smoothstep(0.35, 1.0, d)) * smoothstep(0.98, 0.6, y + n * 0.3);
    body = heat;
    core = smoothstep(0.5, 1.0, heat) * (1.0 - y);
  } else if (uKind == 1) {
    // Petits arcs qui jaillissent du poing, redessinés dix fois par seconde.
    float beat = floor(t * 10.0);
    for (int i = 0; i < 4; i++) {
      float s = float(i) + beat * 4.0;
      float a = hash1(s) * TAU;
      vec2 dir = vec2(cos(a), sin(a));
      float along = dot(p, dir);
      float side = dot(p, vec2(-dir.y, dir.x));
      float zig = (noise2(vec2(along * 7.0, s)) - 0.5) * 0.45 * along;
      float reach = 0.55 + 0.4 * hash1(s + 0.5);
      float line = smoothstep(0.075, 0.0, abs(side - zig)) * step(0.0, along) * smoothstep(reach, reach - 0.3, along);
      body = max(body, line);
    }
    core = body * body;
  } else if (uKind == 2) {
    // Flocon qui tourne lentement dans une brume froide.
    float a = angle + t * 0.7;
    float arms = abs(fract(a / TAU * 6.0) - 0.5) * TAU / 6.0 * r;
    float spoke = smoothstep(0.045, 0.012, arms) * smoothstep(0.85, 0.7, r);
    float barb = smoothstep(0.05, 0.015, abs(r - 0.48 - arms * 0.9)) * step(arms, 0.17);
    body = max(spoke, barb) * 0.8;
    core = smoothstep(0.2, 0.0, r);
    halo *= 1.4;
  } else if (uKind == 3) {
    // Éclats anguleux en orbite.
    for (int i = 0; i < 5; i++) {
      float a = t * 1.5 + float(i) * TAU / 5.0;
      vec2 c = vec2(cos(a) * 0.68, sin(a) * 0.3 + sin(t * 2.0 + float(i) * 2.0) * 0.12);
      vec2 q = p - c;
      float turn = t * 2.0 + float(i);
      q = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * q;
      body = max(body, smoothstep(0.11, 0.08, max(abs(q.x) * 1.4, abs(q.y) + abs(q.x) * 0.5)));
    }
    core = body * 0.4 + smoothstep(0.35, 0.0, r) * 0.25;
  } else {
    // Deux rubans d'air enroulés.
    float swirl = fract((angle / TAU) * 2.0 + r * 1.5 - t * 1.3);
    float ring = smoothstep(0.2, 0.4, r) * smoothstep(0.98, 0.6, r);
    body = smoothstep(0.3, 0.05, abs(swirl - 0.5) * (1.0 + r)) * ring * 0.75;
    core = body * smoothstep(0.7, 0.3, r) * 0.6;
  }
  float power = min(vPower, 2.0) * 0.8;
  vec3 color = uGlowColor * (body * 0.75 + halo) + uCoreColor * core * 0.55;
  gl_FragColor = vec4(color * power, clamp(body * 0.25 * power, 0.0, 0.6));
}`;

export class HandAura {
  readonly mesh: THREE.Mesh;
  private readonly kind = { value: 0 };

  constructor(look: Look, palms: { r: THREE.Vector3; l: THREE.Vector3 }) {
    const quad = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    geometry.setAttribute('aHand', new THREE.InstancedBufferAttribute(new Float32Array([0, 1]), 1));
    geometry.instanceCount = 2;
    const material = new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      uniforms: {
        uTime: fxTime,
        uKind: this.kind,
        uPalms: { value: [palms.r, palms.l] },
        uHands: look.uHands,
        uGlowColor: look.uGlowColor,
        uCoreColor: look.uCoreColor,
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  setElement(id: ElementId): void {
    this.kind.value = ELEMENT_ORDER.indexOf(id);
  }
}
