/** Vague de flammes : mur bas qui avance au ras du sol et laisse une traînée de braises. */
import * as THREE from 'three';
import { ZONES } from '../../../sim/spells';
import type { World, Zone } from '../../../sim/world';
import type { Fx } from '../context';
import { Mark } from '../decals';
import type { Style } from '../particles';
import { COLOR, NOISE, PREMULTIPLIED, clamp01, easeOutBack, fxTime, hdr, rand } from '../shared';
import { FIRE_EMBER, FIRE_FLAME, FIRE_FLOAT, FIRE_SMOKE, FLAME } from './flame';
import { type Slot, claim, has } from './slots';

const WAVES = 4;
const HALF = ZONES.flameWave.radius;
const SPEED = 11;
/** Longueur maximale de la traînée au sol. */
const REACH = 14;
const TONGUES = 30;
/** Temps d'extinction du mur, puis de refroidissement du sol. */
const DYING = 0.32;
const COOLING = 2.2;

const WALL_VERTEX = /* glsl */ `
attribute float aLayer;
uniform float uTime, uSeed, uPower;
varying vec3 vW;
${NOISE}
void main() {
  float u = position.x, v = position.y;
  float n = vnoise(vec2(u * 2.2 + uSeed + aLayer * 7.0, uTime * 3.0));
  float height = (1.55 - aLayer * 0.28) * (0.65 + 0.6 * n) * (1.0 - 0.45 * pow(abs(u), 4.0)) * uPower;
  // Le mur est légèrement arqué et se couche vers l'avant, comme une lame.
  vec3 p = vec3(u * ${(HALF + 0.12).toFixed(2)}, v * height, -0.38 * u * u - aLayer * 0.3 + 0.2);
  p.z += v * v * (0.55 + 0.25 * sin(uTime * 9.0 + u * 5.0 + aLayer));
  vW = vec3(u, v, aLayer);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const WALL_FRAGMENT = /* glsl */ `
uniform float uTime, uSeed, uPower;
varying vec3 vW;
${NOISE}
${FLAME}
void main() {
  float u = vW.x * 1.9, v = clamp(vW.y, 0.0, 1.0);
  float n = fbm(vec2(u * 2.4 + uSeed + vW.z * 5.0, v * 1.7 - uTime * 4.2));
  float ends = smoothstep(1.0, 0.86, abs(vW.x));
  float body = (1.15 - v * 0.95) * ends - n * 0.95 - (1.0 - uPower) * 0.6;
  float a = smoothstep(0.0, 0.05, body);
  if (a < 0.01) discard;
  gl_FragColor = vec4(flame(clamp(body * 1.05, 0.0, 1.0)) * a * 0.85, a * 0.6);
}`;

/** Langues de feu pleines, à facettes, au pied du mur. */
const TONGUE_VERTEX = /* glsl */ `
attribute float aSeed;
uniform float uTime, uPower;
varying vec3 vView;
varying float vH;
void main() {
  vec3 p = position;
  float beat = fract(uTime * (1.7 + fract(aSeed * 5.3)) + aSeed * 7.0);
  float grow = sin(3.1416 * beat);
  p.y *= (0.5 + 0.7 * grow) * uPower;
  p.xz *= (0.75 + 0.35 * grow) * uPower;
  p.x += sin(uTime * 11.0 + aSeed * 40.0 + p.y * 2.0) * 0.16 * position.y;
  p.z += position.y * 0.35;
  vH = position.y + 0.25 * (1.0 - grow);
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const TONGUE_FRAGMENT = /* glsl */ `
varying vec3 vView;
varying float vH;
${FLAME}
void main() {
  vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
  float facet = abs(dot(n, normalize(vec3(-0.4, 0.8, 0.45))));
  gl_FragColor = vec4(flame(clamp(0.86 - vH * 0.62 + (facet - 0.5) * 0.3, 0.0, 1.0)) * 0.95, 1.0);
}`;

const GROUND_VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const GROUND_FRAGMENT = /* glsl */ `
uniform float uTime, uSeed, uRun, uAfter;
varying vec2 vP;
${NOISE}
void main() {
  // Temps écoulé depuis le passage du front à cet endroit.
  float t = (uRun - vP.y) / ${SPEED.toFixed(1)} + uAfter;
  if (vP.y > uRun + 0.25) discard;
  float n = fbm(vec2(vP.x * 1.6 + uSeed, vP.y * 1.1));
  float x = abs(vP.x) / ${HALF.toFixed(2)};
  float body = smoothstep(1.02, 0.72, x + (n - 0.5) * 0.45) * smoothstep(-0.3, 0.3, vP.y);
  float fade = 1.0 - smoothstep(0.9, ${COOLING.toFixed(1)}, t);
  float vein = 1.0 - smoothstep(0.0, 0.06, abs(fbm(vP * vec2(2.6, 1.9) + uSeed) - 0.48));
  float heat = exp(-max(t, 0.0) * 2.4);
  float lick = smoothstep(0.35, 0.75, fbm(vec2(vP.x * 2.5, vP.y * 1.6 + uTime * 2.0) + uSeed));
  vec3 glow = vec3(1.0, 0.16, 0.015) * (vein * heat * 2.6 + lick * heat * heat * 1.5);
  glow += vec3(1.7, 0.6, 0.08) * lick * exp(-max(t, 0.0) * 11.0);
  gl_FragColor = vec4(glow * body * fade, body * fade * 0.62);
}`;

interface Wave extends Slot {
  root: THREE.Group;
  wall: THREE.Mesh;
  tongues: THREE.InstancedMesh;
  uniforms: Record<'uSeed' | 'uPower' | 'uRun' | 'uAfter', { value: number }>;
  front: THREE.Vector3;
  start: THREE.Vector3;
  yaw: number;
  age: number;
  /** Temps écoulé depuis la disparition de la zone. */
  after: number;
}

const WAVE_FLAME: Style = { ...FIRE_FLAME, life: 0.42, size: [0.2, 0.3] };
const SCORCH = hdr('#ff6a1f', 1.6);
const _p = new THREE.Vector3();

export class FlameWaves {
  readonly root = new THREE.Group();
  private readonly waves: Wave[];

  constructor(private readonly fx: Fx) {
    const wallGeometry = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(2, 1, 28, 7).translate(0, 0.5, 0);
    wallGeometry.setAttribute('position', plane.getAttribute('position'));
    wallGeometry.setIndex(plane.getIndex());
    wallGeometry.setAttribute(
      'aLayer',
      new THREE.InstancedBufferAttribute(new Float32Array([2, 1, 0]), 1),
    );
    wallGeometry.instanceCount = 3;

    const tongue = new THREE.LatheGeometry(
      [
        [0.02, -0.05],
        [0.75, 0.05],
        [1, 0.25],
        [0.62, 0.62],
        [0, 1],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      5,
    );
    const seeds = Float32Array.from({ length: TONGUES }, () => Math.random());
    tongue.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    const ground = new THREE.PlaneGeometry(HALF * 2.1, REACH, 4, 28)
      .rotateX(-Math.PI / 2)
      .translate(0, 0, REACH / 2 - 0.4);

    this.waves = Array.from({ length: WAVES }, () => {
      const root = new THREE.Group();
      const uniforms = {
        uTime: fxTime,
        uSeed: { value: Math.random() * 30 },
        uPower: { value: 0 },
        uRun: { value: 0 },
        uAfter: { value: 0 },
      };
      const wall = new THREE.Mesh(
        wallGeometry,
        new THREE.ShaderMaterial({
          ...PREMULTIPLIED,
          side: THREE.DoubleSide,
          vertexShader: WALL_VERTEX,
          fragmentShader: WALL_FRAGMENT,
          uniforms,
        }),
      );
      wall.renderOrder = 4;
      const tongues = new THREE.InstancedMesh(
        tongue,
        new THREE.ShaderMaterial({
          vertexShader: `${TONGUE_VERTEX}`,
          fragmentShader: TONGUE_FRAGMENT,
          uniforms,
        }),
        TONGUES,
      );
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      for (let i = 0; i < TONGUES; i++) {
        const u = ((i + 0.5) / TONGUES) * 2 - 1;
        const w = rand(0.1, 0.17);
        const h = rand(0.5, 0.95) * (1 - 0.4 * u ** 4);
        _p.set(u * HALF, 0, -0.38 * u * u + rand(-0.3, 0.3));
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand(0, 0.8));
        tongues.setMatrixAt(i, m.compose(_p, q, new THREE.Vector3(w, h, w)));
      }
      const trail = new THREE.Mesh(
        ground,
        new THREE.ShaderMaterial({
          ...PREMULTIPLIED,
          vertexShader: GROUND_VERTEX,
          fragmentShader: GROUND_FRAGMENT,
          uniforms,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        }),
      );
      trail.renderOrder = 1;
      root.add(trail, wall, tongues);
      root.visible = false;
      this.root.add(root);
      return {
        id: -1,
        root,
        wall,
        tongues,
        uniforms,
        front: new THREE.Vector3(),
        start: new THREE.Vector3(),
        yaw: 0,
        age: 0,
        after: COOLING,
      };
    });
  }

  reset(): void {
    for (const s of this.waves) {
      s.id = -1;
      s.root.visible = false;
    }
  }

  private open(s: Wave, z: Zone): void {
    s.id = z.id;
    s.after = 0;
    s.yaw = z.yaw;
    s.start.copy(z.pos).addScaledVector(_p.copy(z.vel), -z.age);
    s.front.copy(z.pos);
    s.uniforms.uSeed.value = Math.random() * 30;
    s.root.position.set(s.start.x, 0.035, s.start.z);
    s.root.rotation.y = z.yaw;
    this.fx.decals.add(s.start.x, s.start.z, Mark.Shock, 2, 0.45, COLOR.fire);
    this.fx.shake(0.03);
  }

  /** Le mur retombe : gerbe de flammes sur toute sa largeur. */
  private splash(s: Wave): void {
    const right = _p.set(-Math.cos(s.yaw), 0, Math.sin(s.yaw));
    for (let i = 0; i < 26; i++) {
      const u = rand(-HALF, HALF);
      const style = i % 3 === 0 ? FIRE_SMOKE : i % 3 === 1 ? FIRE_EMBER : FIRE_FLOAT;
      const v = rand(0.5, 3);
      this.fx.particles.emit(
        s.front.x + right.x * u,
        rand(0.1, 0.9),
        s.front.z + right.z * u,
        Math.sin(s.yaw) * v,
        rand(0.5, 2.4),
        Math.cos(s.yaw) * v,
        style,
      );
    }
    this.fx.decals.add(s.front.x, s.front.z, Mark.Scorch, 1.5, 3.5, SCORCH);
  }

  private sparks(s: Wave, dt: number): void {
    const sin = Math.sin(s.yaw);
    const cos = Math.cos(s.yaw);
    const n = Math.min(9, Math.round(dt * 210 + Math.random()));
    for (let i = 0; i < n; i++) {
      const u = rand(-HALF, HALF);
      const back = rand(-0.6, 0.3);
      const style =
        i % 7 === 0 ? FIRE_SMOKE : i % 7 < 3 ? WAVE_FLAME : i % 2 ? FIRE_EMBER : FIRE_FLOAT;
      const v = style === FIRE_SMOKE ? 2 : rand(3, 9);
      this.fx.particles.emit(
        s.front.x - cos * u + sin * back,
        rand(0.1, 0.8),
        s.front.z + sin * u + cos * back,
        sin * v,
        rand(0.6, 2.6),
        cos * v,
        style,
      );
    }
    _p.set(s.front.x + sin * 0.4, 0.9, s.front.z + cos * 0.4);
    this.fx.lights.add(_p, COLOR.fire, 7, 0, 9);
  }

  update(w: World, dt: number): void {
    for (const z of w.zones) {
      if (z.spell !== 'flameWave') continue;
      const s = claim(this.waves, z.id);
      if (!s) continue;
      if (s.id === -1) this.open(s, z);
      s.front.copy(z.pos);
      s.age = z.age;
      this.sparks(s, dt);
    }
    for (const s of this.waves) {
      s.root.visible = s.id !== -1;
      if (s.id === -1) continue;
      if (!has(w.zones, s.id)) {
        if (s.after === 0) this.splash(s);
        s.after += dt;
        if (s.after > COOLING) {
          s.id = -1;
          s.root.visible = false;
          continue;
        }
      }
      const dying = clamp01(s.after / DYING);
      const run = s.front.distanceTo(s.start);
      const u = s.uniforms;
      u.uPower.value = easeOutBack(clamp01(0.25 + s.age * 5)) * (1 - dying);
      u.uRun.value = run;
      u.uAfter.value = s.after;
      s.wall.visible = s.tongues.visible = dying < 1;
      s.wall.position.z = s.tongues.position.z = run;
    }
  }
}
