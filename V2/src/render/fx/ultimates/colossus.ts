/** Colosse : géant de pierre dressé près du mage, dont les poings s'abattent sur la marque. */
import * as THREE from 'three';
import { COLOSSUS_SLAMS, COLOSSUS_WARNING, ZONES } from '../../../sim/spells';
import type { World, Zone } from '../../../sim/world';
import type { Fx } from '../context';
import { Mark } from '../decals';
import { rockGeometry } from '../earth';
import { EARTH_DUST, EARTH_MOTE, EARTH_SPARK } from './styles';
import { COLOR, NOISE, clamp01, easeOutBack, fxTime, hdr, rand, smooth } from '../shared';
import { type Erupt, type Frame, HASH, UltimateView, seeded, shader } from './common';
import { GroundMark } from './marks';

const { life: LIFE, radius } = ZONES.colossus;
/** Portée réelle du poing (zones.ts : rayon + demi-largeur du mage). */
const REACH = radius + 0.3;
/** Main de chaque frappe : droite, gauche, puis les deux ensemble. */
const HANDS: ('r' | 'l' | 'both')[] = ['r', 'l', 'both'];
const BOULDERS = 6;
const GUARDS = 12;
const DEPTH = 6.5;
const SHOCK = hdr('#ffb04a', 1.4);

type Tri = [number, number, number];

/** Assemble des blocs de roche ; `aRock` : teinte, et 1 pour les parties luisantes. */
class RockBuilder {
  private readonly position: number[] = [];
  private readonly rock: number[] = [];

  add(
    g: THREE.BufferGeometry,
    at: Tri,
    scale: Tri,
    rotation: Tri = [0, 0, 0],
    tint = 0.5,
    glow = 0,
  ): this {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...at),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
      new THREE.Vector3(...scale),
    );
    const p = (g.index ? g.toNonIndexed() : g).getAttribute('position');
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.position.push(v.x, v.y, v.z);
      this.rock.push(tint, glow);
    }
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('aRock', new THREE.Float32BufferAttribute(this.rock, 2));
    g.computeVertexNormals();
    return g;
  }
}

/** Buste tourné vers +z ; y = 0 à la taille. */
function torsoGeometry(rock: THREE.BufferGeometry, slab: THREE.BufferGeometry) {
  const b = new RockBuilder();
  // Socle : il émerge d'un amas de rochers.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const s = 1 + 0.35 * Math.sin(i * 2.4);
    b.add(
      rock,
      [Math.cos(a) * 1.35, -1.2, Math.sin(a) * 1.15],
      [s, s * 1.1, s],
      [i, i * 2, 0],
      0.25 + 0.3 * (i % 2),
    );
  }
  b.add(rock, [0, -0.75, 0], [2.5, 1.7, 2], [0, 2, 0], 0.3)
    .add(rock, [0, 0.1, 0], [2.2, 1.7, 1.6], [0, 0.4, 0], 0.35)
    .add(rock, [0, 1.35, 0.05], [2.7, 2, 1.9], [0, 1.1, 0], 0.5)
    // Pectoraux, abdominaux, trapèzes et dos en dalles.
    .add(slab, [-0.62, 1.75, 0.82], [1.15, 0.95, 0.5], [-0.12, -0.18, 0.08], 0.7)
    .add(slab, [0.62, 1.75, 0.82], [1.15, 0.95, 0.5], [-0.12, 0.18, -0.08], 0.62)
    .add(slab, [-0.36, 0.85, 0.82], [0.62, 0.55, 0.4], [0.1, -0.1, 0], 0.5)
    .add(slab, [0.36, 0.85, 0.82], [0.62, 0.55, 0.4], [0.1, 0.1, 0], 0.6)
    .add(slab, [0, 0.25, 0.75], [0.9, 0.5, 0.4], [0.15, 0, 0], 0.45)
    .add(slab, [-0.8, 2.45, 0], [1.1, 0.6, 1.1], [0, 0, 0.45], 0.6)
    .add(slab, [0.8, 2.45, 0], [1.1, 0.6, 1.1], [0, 0, -0.45], 0.55)
    .add(slab, [-0.6, 1.85, -0.75], [1.05, 1.1, 0.5], [0.12, 0.3, 0.12], 0.45)
    .add(slab, [0.6, 1.85, -0.75], [1.05, 1.1, 0.5], [0.12, -0.3, -0.12], 0.55);
  for (let i = 0; i < 5; i++)
    b.add(
      slab,
      [0, 2.4 - i * 0.55, -0.98 + i * 0.05],
      [0.5 - i * 0.03, 0.42, 0.45],
      [0.35, 0.2 * (i % 2), 0],
      0.8,
    );
  for (const s of [-1, 1]) {
    b.add(rock, [s * 1.75, 2.15, 0], [1.75, 1.5, 1.6], [0, s, 0.3 * s], 0.65);
    b.add(slab, [s * 1.9, 2.72, 0.05], [1.3, 0.35, 1.25], [0, 0.2 * s, -0.35 * s], 0.8);
    // Aiguilles de roche sur les épaules et l'échine.
    for (const [x, y, z, h] of [
      [1.6, 2.85, -0.25, 1.1],
      [2.15, 2.65, 0.05, 0.8],
      [1.15, 2.7, -0.55, 0.8],
      [0.5, 2.6, -0.95, 0.7],
    ])
      b.add(
        new THREE.ConeGeometry(0.24, 1, 5),
        [s * x, y + h * 0.3, z],
        [1, h, 1],
        [-0.35, 0, -0.3 * s],
        0.85,
      );
  }
  // Cœur d'ambre dans la poitrine.
  b.add(
    new THREE.OctahedronGeometry(0.34, 0),
    [0, 1.62, 1.08],
    [0.8, 1.2, 0.45],
    [0, 0, 0],
    0.5,
    1,
  );
  return b.build();
}

function headGeometry(rock: THREE.BufferGeometry, slab: THREE.BufferGeometry) {
  const b = new RockBuilder();
  b.add(rock, [0, 0.42, 0], [1.05, 1.15, 1.05], [0, 0.5, 0], 0.6)
    .add(slab, [0, 0.72, 0.42], [1.05, 0.26, 0.42], [0.28, 0, 0], 0.85)
    .add(slab, [0, 0.36, 0.5], [0.24, 0.5, 0.3], [-0.12, 0, 0], 0.7)
    .add(slab, [0, 0.02, 0.4], [0.82, 0.36, 0.5], [0.08, 0, 0], 0.5)
    .add(slab, [-0.4, 0.28, 0.36], [0.3, 0.42, 0.4], [0, -0.35, 0], 0.55)
    .add(slab, [0.4, 0.28, 0.36], [0.3, 0.42, 0.4], [0, 0.35, 0], 0.6);
  for (const s of [-1, 1]) {
    b.add(
      new THREE.OctahedronGeometry(0.13),
      [s * 0.22, 0.52, 0.55],
      [1.1, 0.55, 0.6],
      [0, 0, 0.2 * s],
      1,
      2,
    );
    b.add(
      new THREE.ConeGeometry(0.17, 0.75, 5),
      [s * 0.42, 1.05, -0.1],
      [1, 1, 1],
      [-0.25, 0, -0.45 * s],
      0.8,
    );
  }
  b.add(new THREE.ConeGeometry(0.2, 0.7, 5), [0, 1.15, -0.05], [1, 1, 1], [-0.3, 0, 0], 0.9);
  return b.build();
}

/** Poing fermé, phalanges vers le bas (-y), centré sur l'origine. */
function fistGeometry(rock: THREE.BufferGeometry, slab: THREE.BufferGeometry) {
  const b = new RockBuilder();
  b.add(rock, [0, 0.2, 0], [1.75, 1.6, 1.6], [0, 0.3, 0], 0.55).add(
    slab,
    [0, 0.85, 0],
    [1.35, 0.5, 1.3],
    [0, 0.4, 0],
    0.75,
  );
  for (let i = 0; i < 4; i++)
    b.add(
      slab,
      [-0.57 + i * 0.38, -0.42, 0.3],
      [0.36, 0.72, 0.9],
      [0.1, 0, (i - 1.5) * 0.07],
      0.6 + 0.08 * (i % 2),
    );
  b.add(slab, [0.78, -0.15, 0.35], [0.38, 0.85, 0.5], [0.3, 0, 0.5], 0.7);
  b.add(new THREE.OctahedronGeometry(0.3), [0, 0.35, 0.78], [1, 1, 0.45], [0, 0, 0], 0.5, 1);
  return b.build();
}

const ROCK_FRAGMENT = /* glsl */ `
uniform float uTime, uHeat;
varying vec3 vView, vP, vWorldP;
varying vec2 vRock;
${NOISE}
void main() {
  if (hash21(floor(gl_FragCoord.xy)) > smoothstep(0.8, 3.0, -vView.z)) discard;
  vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
  vec3 e = normalize(-vView);
  float key = clamp(dot(n, normalize(vec3(-0.45, 0.75, 0.5))), 0.0, 1.0);
  float fill = 0.5 + 0.5 * n.y;
  vec3 stone = mix(vec3(0.034, 0.028, 0.032), vec3(0.125, 0.095, 0.08), vRock.x);
  stone *= 0.82 + 0.3 * vnoise(vP.xy * 3.0 + vP.z * 2.0);
  vec3 color = stone * (0.2 + 1.2 * key + 0.3 * fill);
  color += vec3(0.6, 0.3, 0.08) * pow(1.0 - abs(dot(n, e)), 3.0) * 0.4;
  // Veines d'ambre : lignes de niveau d'un bruit posé sur la roche.
  vec3 q = vP * 1.9;
  float v = abs(vnoise(q.xy + q.z * 0.7) * 0.6 + vnoise(q.yz * 1.6 + 7.0) * 0.4 - 0.5);
  // Quelques veines seulement : la pierre domine.
  v += 0.12 * smoothstep(0.55, 0.68, vnoise(vP.xy * 0.9 + vP.z + 3.0));
  float pulse = 0.65 + 0.35 * sin(uTime * 3.2 - vP.y * 1.6);
  color += vec3(1.7, 0.55, 0.06) * smoothstep(0.03, 0.01, v) * (0.75 * pulse + 0.7 * uHeat);
  color += vec3(0.4, 0.11, 0.012) * smoothstep(0.1, 0.0, v) * (0.35 * pulse + 0.5 * uHeat);
  if (vRock.y > 0.5) color = vec3(1.7, 0.6, 0.08) * (0.5 + 0.5 * key + 0.4 * pulse);
  if (vRock.y > 1.5) color = vec3(4.2, 2.5, 0.8);
  // Pied noyé dans la poussière du sol.
  color *= smoothstep(-0.1, 0.5, vWorldP.y) * 0.6 + 0.4;
  gl_FragColor = vec4(color, 1.0);
}`;

const ROCK_VERTEX = /* glsl */ `
attribute vec2 aRock;
varying vec3 vView, vP, vWorldP;
varying vec2 vRock;
void main() {
  vP = position;
  vRock = aRock;
  vec4 p = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
    vP += float(gl_InstanceID) * 2.7;
  #endif
  p = modelMatrix * p;
  vWorldP = p.xyz;
  vec4 mv = viewMatrix * p;
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

/** Dalles en orbite autour du mage protégé. */
const GUARD_VERTEX = /* glsl */ `
attribute float aSeed;
attribute vec2 aRock;
uniform float uTime, uRise;
varying vec3 vView, vP, vWorldP;
varying vec2 vRock;
${HASH}
void main() {
  float s = h1(aSeed), a = aSeed / ${GUARDS.toFixed(1)} * 6.28318 + uTime * 0.9;
  float size = (0.24 + 0.16 * s) * uRise;
  vec3 q = position * vec3(1.25, 1.9, 0.5) * size;
  float c = cos(a), n = sin(a);
  q = vec3(q.x * -n + q.z * c, q.y, q.x * c + q.z * n);
  vec3 p = q + vec3(c * 1.7, 0.45 + 0.5 * mod(aSeed, 2.0) + 0.12 * sin(uTime * 2.0 + aSeed * 2.0), n * 1.7);
  vP = position * 0.6 + aSeed;
  vRock = aRock;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vWorldP = w.xyz;
  vec4 mv = viewMatrix * w;
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

/** Énergie qui relie les blocs du bras, de l'épaule au poing. */
const TENDON_VERTEX = /* glsl */ `
uniform vec3 uA, uB, uC;
varying vec2 vT;
void main() {
  float t = position.x, k = 1.0 - t;
  vec3 p = uA * k * k + uB * 2.0 * k * t + uC * t * t;
  vec3 d = (viewMatrix * vec4((uB - uA) * k + (uC - uB) * t, 0.0)).xyz;
  vec2 n = normalize(vec2(-d.y, d.x) + 1e-4);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.xy += n * position.y * 0.3;
  vT = vec2(t, position.y);
  gl_Position = projectionMatrix * mv;
}`;
const TENDON_FRAGMENT = /* glsl */ `
uniform float uTime, uRise;
varying vec2 vT;
${NOISE}
void main() {
  float x = min(1.0, abs(vT.y + (vnoise(vec2(vT.x * 9.0 - uTime * 6.0, 1.0)) - 0.5) * 0.7));
  float v = pow(1.0 - x, 3.0) * uRise;
  gl_FragColor = vec4(vec3(1.6, 0.62, 0.1) * v, 0.0);
}`;

export function colossusShapes() {
  const rock = rockGeometry();
  const slab = new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  // Dalle taillée : dessus rétréci, coins irréguliers.
  const p = slab.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const w = Math.sin(x * 12.1 + y * 7.7 + z * 21.3) * 0.08;
    const k = z > 0 ? 0.78 : 1;
    p.setXYZ(i, x * k + w, y * k - w, z + w);
  }
  return {
    torso: torsoGeometry(rock, slab),
    head: headGeometry(rock, slab),
    fist: fistGeometry(rock, slab),
    boulder: new RockBuilder()
      .add(rock, [0, 0, 0], [1, 1, 1], [0, 0, 0], 0.55)
      .add(slab, [0.18, 0.1, 0.22], [0.6, 0.55, 0.4], [0.2, 0.5, 0.1], 0.75)
      .build(),
    guard: seeded(
      new RockBuilder().add(rock, [0, 0, 0], [1, 1, 1], [0, 0, 0], 0.7).build(),
      GUARDS,
    ),
    tendon: new THREE.PlaneGeometry(1, 2, 24, 1).translate(0.5, 0, 0),
  };
}

/** Taille des blocs, de l'épaule au poignet. */
const SIZES = [1.25, 1.1, 0.95, 1.15, 1.25, 1.15];

class Arm {
  readonly fist: THREE.Mesh;
  readonly tendon: THREE.Mesh;
  /** 0 = au repos, 1 = le poing est tout entier sur sa cible. */
  strike = 0;
  readonly target = new THREE.Vector3();
  readonly uniforms: { uA: THREE.IUniform; uB: THREE.IUniform; uC: THREE.IUniform };

  constructor(
    readonly side: 1 | -1,
    fist: THREE.BufferGeometry,
    material: THREE.Material,
    tendon: THREE.BufferGeometry,
    shared: { uTime: THREE.IUniform; uRise: THREE.IUniform },
  ) {
    this.fist = new THREE.Mesh(fist, material);
    this.uniforms = {
      uA: { value: new THREE.Vector3(0, 3, 0) },
      uB: { value: new THREE.Vector3(side, 3, 1) },
      uC: { value: new THREE.Vector3(side, 1, 2) },
    };
    this.tendon = new THREE.Mesh(
      tendon,
      shader({ ...shared, ...this.uniforms }, TENDON_VERTEX, TENDON_FRAGMENT),
    );
    this.tendon.renderOrder = 4;
  }
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _rest = new THREE.Vector3();
const _look = new THREE.Vector3();

export class ColossusView extends UltimateView {
  readonly spell = 'colossus';
  protected readonly outro = 1.1;
  private readonly body = new THREE.Group();
  private readonly head: THREE.Mesh;
  private readonly guard: THREE.Mesh;
  private readonly boulders: THREE.InstancedMesh;
  private readonly arms: Arm[];
  private readonly mark = new GroundMark('earth');
  private readonly uniforms = { uTime: fxTime, uHeat: { value: 0 }, uRise: { value: 1 } };
  private yaw = 0;
  private dust = 0;

  constructor(fx: Fx, shapes: ReturnType<typeof colossusShapes>) {
    super(fx);
    const { uniforms } = this;
    const stone = shader(uniforms, ROCK_VERTEX, ROCK_FRAGMENT, true);
    this.head = new THREE.Mesh(shapes.head, stone);
    this.head.position.set(0, 2.55, 0.35);
    this.body.add(new THREE.Mesh(shapes.torso, stone), this.head);
    this.boulders = new THREE.InstancedMesh(shapes.boulder, stone, BOULDERS * 2);
    this.boulders.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.arms = ([1, -1] as const).map(
      (side) => new Arm(side, shapes.fist, stone, shapes.tendon, uniforms),
    );
    this.guard = new THREE.Mesh(shapes.guard, shader(uniforms, GUARD_VERTEX, ROCK_FRAGMENT, true));
    this.root.add(
      this.body,
      this.boulders,
      this.guard,
      ...this.arms.flatMap((a) => [a.fist, a.tendon]),
      this.mark.mesh,
    );
    this.root.traverse(
      (o) => (o.castShadow = o !== this.mark.mesh && !this.arms.some((a) => a.tendon === o)),
    );
  }

  /** Côté joueur, le géant se dresse à sa gauche : derrière lui, il boucherait la caméra. */
  private stand(out: THREE.Vector3, w: World, z: Zone): void {
    const by = w.mages[z.owner];
    // Plus loin et moins de côté sur un écran étroit, pour rester dans le cadre.
    const portrait = window.innerWidth < window.innerHeight;
    const [right, ahead] = z.owner === 1 ? [0, -2.6] : portrait ? [-3, 4.6] : [-3.4, 3];
    const sin = Math.sin(by.yaw);
    const cos = Math.cos(by.yaw);
    out.set(by.pos.x - cos * right + sin * ahead, 0, by.pos.z + sin * right + cos * ahead);
  }

  protected start(z: Zone, w: World): void {
    this.stand(this.body.position, w, z);
    this.yaw = z.yaw;
    for (const a of this.arms) a.strike = 0;
    const { particles, rocks, decals, shake } = this.fx;
    const p = this.body.position;
    particles.ring(p, EARTH_DUST, 26, 1.4, 4, 1.5);
    particles.ring(p, EARTH_SPARK, 40, 1.2, 4, 6);
    rocks.burst(p, 18, 5, 5, 0.32, 1.2);
    decals.add(p.x, p.z, Mark.Shock, 4, 0.8, SHOCK);
    decals.add(p.x, p.z, Mark.Scorch, 2.8, 6, SHOCK);
    shake(0.12);
  }

  override erupt(e: Erupt): void {
    const { particles, rocks, decals, lights, shake } = this.fx;
    const { pos } = e;
    decals.add(pos.x, pos.z, Mark.Shock, REACH * 1.45, 0.65, SHOCK);
    decals.add(pos.x, pos.z, Mark.Scorch, REACH * 1.05, 4, SHOCK);
    const p = { x: pos.x, y: 0.2, z: pos.z };
    particles.ring(p, EARTH_DUST, 22, REACH * 0.7, 4.5, 1);
    particles.ring(p, EARTH_SPARK, 46, REACH * 0.6, 5, 7);
    rocks.burst(p, 16, 5, 5, 0.3, REACH * 0.7);
    lights.add({ x: pos.x, y: 1.2, z: pos.z }, COLOR.earth, 34, 0.6, 12);
    shake(0.14);
  }

  protected animate({ zone, w, by, age, dt }: Frame): void {
    const { body, uniforms } = this;
    if (zone) {
      this.stand(_p, w, zone);
      body.position.x += (_p.x - body.position.x) * (1 - Math.exp(-5 * dt));
      body.position.z += (_p.z - body.position.z) * (1 - Math.exp(-5 * dt));
      const turn = Math.atan2(Math.sin(zone.yaw - this.yaw), Math.cos(zone.yaw - this.yaw));
      this.yaw += turn * (1 - Math.exp(-7 * dt));
      this.guard.position.set(by.pos.x, by.pos.y, by.pos.z);
    }
    // Il s'extrait du sol, puis y retourne une fois sa tâche finie.
    const rise = zone ? easeOutBack(clamp01(age / 0.75)) : 1 - smooth(0, 1, this.leaving);
    uniforms.uRise.value = clamp01(rise);
    this.guard.visible = this.leaving < 0.6;
    // Côté rival il est au fond de la scène : plus grand, il garde sa majesté.
    const size = by.id === 0 ? 1.08 : 1.4;
    body.scale.setScalar(size);
    const breath = Math.sin(age * 2.2) * 0.06;
    body.position.y = 1.35 * size + breath - DEPTH * (1 - rise);

    // Prochaine frappe : élan pendant l'annonce, chute dans le dernier quart de seconde.
    let heat = 0;
    let lean = 0;
    let twist = 0;
    for (const arm of this.arms) arm.strike = 0;
    COLOSSUS_SLAMS.forEach((slam, i) => {
      const t = age - slam;
      if (t < -COLOSSUS_WARNING || t > 0.95) return;
      const hand = HANDS[i % HANDS.length];
      heat = Math.max(heat, t < 0 ? 1 + t / COLOSSUS_WARNING : 1 - t);
      const fall = smooth(-0.2, 0, t);
      lean = Math.max(
        lean,
        t < 0 ? fall * 0.3 - 0.16 * smooth(-0.65, -0.3, t) : 0.3 * (1 - smooth(0.3, 0.9, t)),
      );
      for (const arm of this.arms) {
        if (hand !== 'both' && (hand === 'r') !== arm.side > 0) continue;
        if (zone?.mark) arm.target.set(zone.mark.x, 0, zone.mark.z);
        arm.strike = t < 0 ? smooth(-COLOSSUS_WARNING, -0.3, t) : 1 - smooth(0.22, 0.85, t);
        twist += arm.side * 0.3 * arm.strike * (hand === 'both' ? 0 : 1);
      }
    });
    uniforms.uHeat.value = heat;
    body.rotation.set(lean, this.yaw + twist, 0, 'YXZ');
    const foe = w.mages.find((m) => zone && m.team !== by.team && m.hp > 0);
    if (foe) {
      _look.set(foe.pos.x, 1.2, foe.pos.z).sub(body.position);
      const to = Math.atan2(_look.x, _look.z) - this.yaw - twist;
      this.head.rotation.y = THREE.MathUtils.clamp(
        Math.atan2(Math.sin(to), Math.cos(to)),
        -0.9,
        0.9,
      );
      this.head.rotation.x = 0.18 - lean;
    }
    body.updateMatrixWorld();
    this.arms.forEach((arm, i) => this.pose(arm, i, age, rise, size));
    this.boulders.instanceMatrix.needsUpdate = true;

    const mark = zone?.mark ?? null;
    const next = COLOSSUS_SLAMS.find((s) => s > age - 1e-3) ?? LIFE;
    this.mark.show(mark, REACH, clamp01(1 - (next - age) / COLOSSUS_WARNING), 1.1);

    const { particles, lights } = this.fx;
    lights.add(
      _p.copy(body.position).setY(3.4),
      COLOR.earth,
      (12 + 12 * heat) * clamp01(rise),
      0,
      12,
    );
    this.dust += dt * (rise < 0.98 ? 40 : 10);
    while (this.dust > 1) {
      this.dust--;
      const a = rand(0, Math.PI * 2);
      const x = body.position.x + Math.cos(a) * 1.5;
      const z = body.position.z + Math.sin(a) * 1.5;
      if (rise < 0.98) particles.emit(x, 0.2, z, Math.cos(a), 1, Math.sin(a), EARTH_DUST);
      else particles.emit(x, rand(0.5, 4), z, 0, 0.4, 0, EARTH_MOTE);
    }
  }

  /** Place un poing et la chaîne de blocs qui le relie à l'épaule. */
  private pose(arm: Arm, index: number, age: number, rise: number, size: number): void {
    const { side, strike, target, fist } = arm;
    const { matrixWorld } = this.body;
    const a = (arm.uniforms.uA.value as THREE.Vector3).set(side * -1.95, 2.0, 0.1);
    a.applyMatrix4(_m.copy(matrixWorld));
    // Repos : bras ouverts, poings lourds devant lui.
    _rest.set(side * -2.3, -0.15 + 0.12 * Math.sin(age * 2.2 + index), 1.35).applyMatrix4(_m);
    const c = arm.uniforms.uC.value as THREE.Vector3;
    c.copy(_rest);
    if (strike > 0) {
      const slam = COLOSSUS_SLAMS.reduce((x, s) => (Math.abs(s - age) < Math.abs(x - age) ? s : x));
      const t = age - slam;
      // Suspendu haut au-dessus de la marque, puis chute accélérée jusqu'à l'instant exact.
      const height =
        t < 0 ? 6.2 * (1 - clamp01((t + 0.22) / 0.22) ** 2) : 1.5 * smooth(0.22, 0.85, t);
      const both = this.arms[1 - index].strike > 0 ? 0.62 : 0;
      _p.set(target.x, 0.62 + height, target.z);
      _p.x -= Math.cos(this.yaw) * side * both;
      _p.z += Math.sin(this.yaw) * side * both;
      c.lerp(_p, strike);
      // En route, le poing décrit un arc au lieu de traverser les mages.
      c.y += Math.sin(strike * Math.PI) * 2.4;
    }
    c.y = Math.max(c.y, 0.62 - DEPTH * (1 - Math.min(1, rise)));
    const b = (arm.uniforms.uB.value as THREE.Vector3).lerpVectors(a, c, 0.5);
    const far = a.distanceTo(c);
    b.x -= Math.cos(this.yaw) * side * (1.1 - 0.5 * strike);
    b.z += Math.sin(this.yaw) * side * (1.1 - 0.5 * strike);
    b.y += strike * (1.5 + far * 0.32);

    fist.position.copy(c);
    fist.rotation.set(-0.5 * (1 - strike), this.yaw, 0, 'YXZ');
    fist.scale.setScalar((size + (1.3 - size) * strike) * clamp01(rise * 1.5));
    for (let i = 0; i < BOULDERS; i++) {
      const k = (i + 0.35) / (BOULDERS + 0.1);
      const l = 1 - k;
      _p.set(0, 0, 0)
        .addScaledVector(a, l * l)
        .addScaledVector(b, 2 * l * k)
        .addScaledVector(c, k * k);
      _q.setFromEuler(_e.set(i * 1.3 + age * 0.4 * strike, i * 2.1, side * 0.6 + i));
      const s = SIZES[i] * (size + (1.25 - size) * strike) * clamp01(rise * 1.5);
      this.boulders.setMatrixAt(index * BOULDERS + i, _m.compose(_p, _q, _s.set(s, s, s)));
    }
  }

  override reset(): void {
    super.reset();
    for (const a of this.arms) a.strike = 0;
  }
}
