/** Blizzard : tempête centrée sur le mage, étoile de glace qui grossit, puis gel éclatant. */
import * as THREE from 'three';
import { ZONES } from '../../../sim/spells';
import type { World, Zone } from '../../../sim/world';
import type { Fx } from '../context';
import { Mark } from '../decals';
import { crystalMaterial } from '../ice';
import { ICE_FLAKE, ICE_GLINT, ICE_MIST } from './styles';
import { COLOR, NOISE, clamp01, easeOutBack, fxTime, rand, smooth } from '../shared';
import {
  CLEARING,
  type Erupt,
  type Frame,
  HASH,
  RING_NOISE,
  UltimateView,
  seeded,
  shader,
} from './common';

const { life: LIFE, radius: RADIUS } = ZONES.blizzard;
const FLAKES = 800;
const RIBBONS = 16;
const GUARDS = 9;
const SPIKES = 96;
/** Les cristaux du gel final restent dressés, puis se brisent. */
const HOLD = 1.3;
const STAR_HEIGHT = 5;

const FLAT_VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** Sol gelé : front de givre qui s'étend jusqu'au rayon réel, bord toujours net. */
const FROST = /* glsl */ `
uniform float uTime, uGrow, uFade, uCharge;
varying vec2 vP;
${NOISE}
/** Plaques de glace : distance au bord de la cellule la plus proche, et sa teinte. */
vec2 plates(vec2 p) {
  p += (vec2(vnoise(p * 1.3), vnoise(p * 1.3 + 9.0)) - 0.5) * 0.7;
  vec2 cell = floor(p), f = fract(p);
  float near = 8.0, next = 8.0, id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    float h = hash21(cell + g);
    vec2 d = g + 0.15 + 0.7 * vec2(h, fract(h * 57.3)) - f;
    float l = dot(d, d);
    if (l < near) { next = near; near = l; id = h; } else next = min(next, l);
  }
  return vec2(sqrt(next) - sqrt(near), id);
}
void main() {
  float r = length(vP), a = atan(vP.y, vP.x);
  float needles = vnoise(vec2(abs(a) * 17.0, 2.0)) * 0.6 + vnoise(vec2(abs(a) * 41.0, 5.0)) * 0.4;
  float edge = uGrow * ${RADIUS.toFixed(1)} * (0.93 + 0.07 * needles);
  float body = smoothstep(edge, edge - 0.5, r);
  float n = fbm(vP * 0.8), c;
  vec2 plate = plates(vP * 0.62);
  c = plate.x;
  float ice = smoothstep(0.3, 0.0, c);
  vec3 color = mix(vec3(0.03, 0.12, 0.25), vec3(0.16, 0.36, 0.56), n * n * 1.2 + 0.35 * plate.y);
  color += vec3(0.1, 0.24, 0.34) * ice * 0.6;
  color += vec3(0.25, 0.7, 1.0) * smoothstep(0.05, 0.015, c) * (0.45 + 1.3 * uCharge);
  // Givre poudré par plaques, vagues de froid qui partent du mage.
  color += vec3(0.3, 0.4, 0.48) * smoothstep(0.5, 0.75, fbm(vP * 2.3 + 5.0));
  float wave = fract(r * 0.16 - uTime * 0.7);
  color += vec3(0.08, 0.28, 0.5) * smoothstep(0.75, 1.0, wave) * (0.4 + 1.2 * uCharge);
  float cover = body * (0.5 + 0.3 * ice);
  float rim = smoothstep(0.1, 0.03, abs(r - ${(RADIUS - 0.05).toFixed(2)} * uGrow)) + 0.3 * exp(-abs(r - ${RADIUS.toFixed(1)} * uGrow) * 3.5);
  // Compte à rebours : un anneau vif gagne le bord à l'instant du gel.
  float ring = smoothstep(0.16, 0.05, abs(r - uCharge * ${RADIUS.toFixed(1)})) * step(0.01, uCharge);
  vec3 glow = color * cover * 0.62 + vec3(0.2, 0.75, 1.3) * rim * 0.9 + vec3(0.5, 1.1, 1.6) * ring;
  gl_FragColor = vec4(glow, cover * 0.85) * (1.0 - uFade);
}`;

/** Flocons emportés par le tourbillon ; ils s'effacent près de la caméra. */
const FLAKE_VERTEX = /* glsl */ `
attribute float aSeed;
uniform float uTime, uGrow;
varying vec4 vF;
${HASH}
${CLEARING}
void main() {
  float s = h1(aSeed), s2 = h1(aSeed + 71.0), s3 = h1(aSeed + 137.0);
  float r = (0.9 + ${(RADIUS - 0.4).toFixed(1)} * sqrt(s)) * (0.4 + 0.6 * uGrow);
  float fall = fract(s2 - uTime * (0.09 + 0.1 * s3));
  float y = fall * 6.5;
  float speed = 6.5 / (1.4 + r * 0.45);
  float a = s3 * 6.28318 + uTime * speed + y * 0.12;
  vec3 p = vec3(cos(a) * r, y + sin(uTime * 2.0 + s * 30.0) * 0.25, sin(a) * r);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec2 d = (modelViewMatrix * vec4(-sin(a), -0.12, cos(a), 0.0)).xy;
  d /= max(length(d), 0.2);
  float size = min(0.022 + 0.055 * s2 * s2, -mv.z * 0.0075);
  mv.xy += d * position.y * size * 3.2 + vec2(-d.y, d.x) * position.x * size;
  gl_Position = projectionMatrix * mv;
  vF = vec4(position.xy, smoothstep(0.0, 0.1, fall) * smoothstep(1.0, 0.85, fall) * smoothstep(2.2, 5.0, -mv.z) * clearing(mv.xyz, 1.2), s2);
}`;
const FLAKE_FRAGMENT = /* glsl */ `
uniform float uAlpha;
varying vec4 vF;
void main() {
  float d = abs(vF.x) + abs(vF.y);
  if (d > 1.0) discard;
  float a = smoothstep(1.0, 0.4, d) * vF.z * uAlpha;
  gl_FragColor = vec4(mix(vec3(0.5, 0.78, 1.0), vec3(1.15, 1.3, 1.4), vF.w) * a * 0.85, a * 0.5);
}`;

/** Vents givrés : longues écharpes tournantes. */
const RIBBON_VERTEX = /* glsl */ `
attribute float aSeed;
uniform float uTime, uGrow;
varying vec4 vR;
${HASH}
${CLEARING}
void main() {
  float s = h1(aSeed + 3.0), s2 = h1(aSeed + 19.0);
  float clock = uTime * (0.32 + 0.2 * s) + s2 * 5.0, t = fract(clock);
  float turn = floor(clock) * 3.7 + aSeed;
  float r = mix(3.2, ${(RADIUS - 0.2).toFixed(1)}, sqrt(h1(turn))) * (0.3 + 0.7 * uGrow);
  float x = position.x;
  float a = h1(turn + 5.0) * 6.28318 + uTime * 11.0 / (2.0 + r) + x * (1.1 + s);
  float y = 0.3 + 4.6 * h1(turn + 9.0) + sin(x * 4.0 + uTime * 2.0 + aSeed) * 0.3;
  r += sin(x * 3.0 + aSeed) * 0.35;
  y += position.y * (0.1 + 0.32 * s2) * sin(3.14159 * x);
  vec4 mv = modelViewMatrix * vec4(cos(a) * r, y, sin(a) * r, 1.0);
  gl_Position = projectionMatrix * mv;
  vR = vec4(x, position.y, sin(3.14159 * t) * smoothstep(1.6, 4.2, -mv.z) * clearing(mv.xyz, 1.2), aSeed);
}`;
const RIBBON_FRAGMENT = /* glsl */ `
uniform float uAlpha;
varying vec4 vR;
${NOISE}
void main() {
  float x = clamp(vR.x, 0.0, 1.0);
  float n = fbm(vec2(x * 5.0 + vR.w, vR.y * 2.0));
  float v = sin(3.14159 * x) * (1.0 - vR.y * vR.y) * smoothstep(0.3, 0.75, n) * vR.z * uAlpha;
  gl_FragColor = vec4(vec3(0.3, 0.62, 0.95) * v * 0.85, v * 0.22);
}`;

/** Muraille de vent au bord : visible de loin, presque absente quand on la traverse du regard. */
const WALL_VERTEX = /* glsl */ `
uniform float uGrow;
varying vec4 vW;
${CLEARING}
void main() {
  float h = uv.y;
  float r = ${RADIUS.toFixed(1)} * uGrow * (1.0 + 0.1 * h);
  vec3 radial = vec3(position.x, 0.0, position.z);
  vec4 mv = modelViewMatrix * vec4(radial * r + vec3(0.0, h * 3.4, 0.0), 1.0);
  vW = vec4(uv, smoothstep(2.0, 6.0, -mv.z) * clearing(mv.xyz, 1.2), 0.0);
  gl_Position = projectionMatrix * mv;
}`;
const WALL_FRAGMENT = /* glsl */ `
uniform float uTime, uAlpha;
varying vec4 vW;
${NOISE}
${RING_NOISE}
void main() {
  float h = clamp(vW.y, 0.0, 1.0);
  float n = ringNoise(vW.x + uTime * 0.16 + h * 0.05, h * 9.0, 14.0) * 0.6 + ringNoise(vW.x + uTime * 0.24, h * 22.0, 34.0) * 0.4;
  float v = smoothstep(0.42, 0.85, n) * pow(1.0 - h, 1.6) * vW.z * uAlpha;
  gl_FragColor = vec4(vec3(0.25, 0.55, 0.85) * v * 0.6, v * 0.25);
}`;

/** Écran protecteur à facettes autour du mage. */
const SHIELD_VERTEX = /* glsl */ `
attribute vec3 aCell;
varying vec3 vN, vView, vEdge, vP;
void main() {
  vEdge = aCell;
  vP = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = mv.xyz;
  vN = normalMatrix * normal;
  gl_Position = projectionMatrix * mv;
}`;
const SHIELD_FRAGMENT = /* glsl */ `
uniform float uTime, uAlpha;
varying vec3 vN, vView, vEdge, vP;
void main() {
  float facing = min(1.0, abs(dot(normalize(vN), normalize(vView))));
  float rim = pow(1.0 - facing, 2.0);
  float edge = smoothstep(0.045, 0.0, min(vEdge.x, min(vEdge.y, vEdge.z)));
  float sweep = smoothstep(0.8, 1.0, sin(vP.y * 2.2 - uTime * 2.4 + vP.x));
  float v = rim * 0.55 + edge * (0.16 + 0.5 * rim + 0.35 * sweep) + sweep * 0.05;
  v *= smoothstep(-0.02, 0.25, vP.y);
  gl_FragColor = vec4(vec3(0.2, 0.6, 1.0) * v * 0.8 * uAlpha, 0.1 * rim * uAlpha);
}`;

function shieldGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const n = g.getAttribute('position').count;
  const cell = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) cell[i * 3 + (i % 3)] = 1;
  g.setAttribute('aCell', new THREE.BufferAttribute(cell, 3));
  return g;
}

function crystal(): THREE.BufferGeometry {
  const profile = [
    [0, -0.02],
    [0.13, 0.1],
    [0.17, 0.62],
    [0, 1],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(profile, 6);
}

/** Étoile de glace : six branches et leurs barbules, plus un cœur. */
function starGeometry(): THREE.BufferGeometry {
  const position: number[] = [];
  const index: number[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3();
  const shard = (at: THREE.Vector3, dir: THREE.Vector3, length: number, width: number) => {
    const g = crystal();
    m.compose(at, q.setFromUnitVectors(up, dir), new THREE.Vector3(width, length, width));
    const start = position.length / 3;
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++)
      position.push(...v.fromBufferAttribute(p, i).applyMatrix4(m).toArray());
    for (const i of g.getIndex()!.array) index.push(start + i);
  };
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const dir = new THREE.Vector3(Math.sin(a), Math.cos(a), 0);
    shard(new THREE.Vector3(), dir, 1.5, 0.75);
    for (const [k, l] of [
      [0.55, 0.5],
      [0.9, 0.36],
    ])
      for (const s of [-1, 1]) {
        const b = a + s * 0.95;
        shard(
          dir.clone().multiplyScalar(k),
          new THREE.Vector3(Math.sin(b), Math.cos(b), 0),
          l,
          0.45,
        );
      }
  }
  for (const s of [-1, 1]) shard(new THREE.Vector3(), new THREE.Vector3(0, 0, s), 0.5, 1.5);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  return g;
}

export function blizzardShapes() {
  return {
    disc: new THREE.RingGeometry(0, RADIUS * 1.12, 56, 14).rotateX(-Math.PI / 2),
    flakes: seeded(new THREE.PlaneGeometry(2, 2), FLAKES),
    ribbons: seeded(new THREE.PlaneGeometry(1, 2, 26, 1).translate(0.5, 0, 0), RIBBONS),
    wall: new THREE.CylinderGeometry(1, 1, 1, 56, 5, true),
    shield: shieldGeometry(),
    crystal: crystal(),
    star: starGeometry(),
    solid: crystalMaterial(false),
    growing: crystalMaterial(true),
  };
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _dir = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class BlizzardView extends UltimateView {
  readonly spell = 'blizzard';
  protected readonly outro = HOLD + 0.5;
  /** Tout ce qui accompagne le mage. */
  private readonly follow = new THREE.Group();
  private readonly storm = new THREE.Group();
  private readonly shield: THREE.Mesh;
  private readonly star: THREE.Mesh;
  private readonly guards: THREE.InstancedMesh;
  private readonly spikes: THREE.InstancedMesh;
  private readonly births = new THREE.InstancedBufferAttribute(new Float32Array(SPIKES * 2), 2);
  private readonly uniforms = {
    uTime: fxTime,
    uGrow: { value: 1 },
    uFade: { value: 0 },
    uAlpha: { value: 1 },
    uCharge: { value: 0 },
  };
  /** Temps avant que les cristaux ne se brisent (0 : rien de dressé). */
  private standing = 0;
  private mist = 0;

  constructor(fx: Fx, shapes: ReturnType<typeof blizzardShapes>) {
    super(fx);
    const { uniforms } = this;
    const mesh = (g: THREE.BufferGeometry, vertex: string, fragment: string, order: number) => {
      const m = new THREE.Mesh(g, shader(uniforms, vertex, fragment));
      m.renderOrder = order;
      return m;
    };
    const frost = mesh(shapes.disc, FLAT_VERTEX, FROST, 1);
    frost.position.y = 0.04;
    this.shield = mesh(shapes.shield, SHIELD_VERTEX, SHIELD_FRAGMENT, 5);
    this.shield.scale.set(1.45, 2.35, 1.45);
    this.star = new THREE.Mesh(shapes.star, shapes.solid);
    this.guards = new THREE.InstancedMesh(shapes.crystal, shapes.solid, GUARDS);
    this.guards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const spiky = shapes.crystal.clone();
    spiky.setAttribute('aBirth', this.births);
    this.spikes = new THREE.InstancedMesh(spiky, shapes.growing, SPIKES);
    this.storm.add(
      mesh(shapes.wall, WALL_VERTEX, WALL_FRAGMENT, 3),
      mesh(shapes.ribbons, RIBBON_VERTEX, RIBBON_FRAGMENT, 4),
      mesh(shapes.flakes, FLAKE_VERTEX, FLAKE_FRAGMENT, 5),
      this.shield,
    );
    this.follow.add(frost, this.storm);
    this.root.add(this.follow, this.star, this.guards, this.spikes);
  }

  protected start(z: Zone, w: World): void {
    const by = w.mages[z.owner];
    this.standing = 0;
    this.births.array.fill(-99);
    this.births.needsUpdate = true;
    this.fx.particles.ring(by.pos, ICE_MIST, 18, 1, 6, 0.4);
    this.fx.particles.ring(by.pos, ICE_FLAKE, 30, 1, 9, 2);
    this.fx.shake(0.05);
  }

  /** Gel final : une vague de cristaux jaillit du mage vers le bord. */
  override erupt(e: Erupt): void {
    const { particles, decals, lights, shake } = this.fx;
    const { pos } = e;
    for (let i = 0; i < SPIKES; i++) {
      const k = Math.sqrt((i + 1.2) / SPIKES);
      const r = 1.7 + (RADIUS - 2) * k;
      const a = i * 2.39996 + rand(-0.15, 0.15);
      const tilt = 0.25 + 0.4 * k;
      _dir.set(Math.cos(a) * tilt, 1, Math.sin(a) * tilt).normalize();
      const h = rand(0.45, 1.05) * (i % 7 === 0 ? 1.6 : 1);
      _p.set(pos.x + Math.cos(a) * r, 0, pos.z + Math.sin(a) * r);
      _q.setFromUnitVectors(UP, _dir);
      this.spikes.setMatrixAt(i, _m.compose(_p, _q, _s.set(h * 1.1, h, h * 1.1)));
      this.births.setXY(i, fxTime.value + k * 0.16, HOLD - k * 0.16 + rand(-0.12, 0.05));
    }
    this.spikes.instanceMatrix.needsUpdate = true;
    this.births.needsUpdate = true;
    this.standing = HOLD;
    const star = { x: pos.x, y: STAR_HEIGHT, z: pos.z };
    particles.burst(star, ICE_FLAKE, 60, 9, 0, 0.6);
    particles.burst(star, ICE_GLINT, 16, 4, 0, 1);
    particles.ring(pos, ICE_MIST, 26, 2, 7, 0.5);
    decals.add(pos.x, pos.z, Mark.Shock, RADIUS * 1.12, 0.7, COLOR.ice);
    decals.add(pos.x, pos.z, Mark.Frost, RADIUS, 4, COLOR.ice);
    lights.add({ x: pos.x, y: 2.5, z: pos.z }, COLOR.ice, 45, 0.8, 18);
    shake(0.12);
  }

  protected animate({ by, zone, age, dt }: Frame): void {
    const u = this.uniforms;
    const p = zone?.pos ?? this.follow.position;
    this.follow.position.set(p.x, 0, p.z);
    const over = this.leaving * this.outro;
    const grow = smooth(0, 0.8, age);
    u.uGrow.value = 0.08 + 0.92 * (1 - (1 - grow) ** 2);
    u.uFade.value = smooth(HOLD - 0.2, HOLD + 0.45, over);
    u.uAlpha.value = grow * (1 - smooth(0, 0.35, over));
    u.uCharge.value = zone ? smooth(LIFE - 1.1, LIFE, age) : 0;
    this.storm.visible = u.uAlpha.value > 0;

    // Étoile : de plus en plus grande et rapide, elle annonce le gel, puis éclate.
    this.star.visible = zone !== undefined;
    const charge = u.uCharge.value;
    const size = easeOutBack(clamp01(age / 0.7)) * (0.55 + 0.35 * (age / LIFE) + 0.25 * charge);
    this.star.scale.setScalar(Math.max(0.01, size));
    this.star.position.set(p.x, by.pos.y + STAR_HEIGHT - 0.6 * charge, p.z);
    this.star.rotation.set(0, Math.sin(age * 0.8) * 0.5, age * (0.6 + 1.5 * charge));

    // Couronne de cristaux en garde autour du mage.
    this.guards.visible = zone !== undefined;
    for (let i = 0; i < GUARDS; i++) {
      const a = (i / GUARDS) * Math.PI * 2 + age * 1.5;
      const k = easeOutBack(clamp01((age - i * 0.04) / 0.4));
      const r = 1.75 + 0.12 * Math.sin(age * 3 + i);
      _p.set(
        p.x + Math.cos(a) * r,
        by.pos.y + 0.35 + (i % 3) * 0.22 + 0.12 * Math.sin(age * 2.4 + i * 1.9),
        p.z + Math.sin(a) * r,
      );
      _dir.set(Math.cos(a) * 0.25, 1, Math.sin(a) * 0.25).normalize();
      _q.setFromUnitVectors(UP, _dir);
      const h = 0.95 * Math.max(0.01, k);
      this.guards.setMatrixAt(i, _m.compose(_p, _q, _s.set(h, h, h)));
    }
    this.guards.instanceMatrix.needsUpdate = true;
    this.shield.position.y = by.pos.y - 0.1;

    this.spikes.visible = this.standing > 0;
    if (this.standing > 0) {
      this.standing -= dt;
      if (this.standing <= 0) {
        for (let i = 0; i < 26; i++) {
          this.spikes.getMatrixAt(Math.floor(rand(0, SPIKES)), _m);
          _p.setFromMatrixPosition(_m).setY(0.5);
          this.fx.ice.burst(_p, 2, 2, 2, 0.16, 0.3);
          this.fx.particles.burst(_p, ICE_FLAKE, 3, 2.5, 1, 0.3);
        }
      }
    }
    if (!zone) return;
    this.fx.lights.add(_p.set(p.x, 2.6, p.z), COLOR.ice, 14 + 16 * charge, 0, 14);
    this.mist += dt * 9;
    while (this.mist > 1) {
      this.mist--;
      const a = rand(0, Math.PI * 2);
      const r = rand(3, RADIUS);
      this.fx.particles.emit(
        p.x + Math.cos(a) * r,
        0.25,
        p.z + Math.sin(a) * r,
        -Math.sin(a) * 4,
        0.2,
        Math.cos(a) * 4,
        ICE_MIST,
      );
    }
  }

  override reset(): void {
    super.reset();
    this.standing = 0;
  }
}
