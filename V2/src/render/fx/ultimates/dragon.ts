/** Dragon de foudre : serpent céleste qui s'enroule dans l'orage puis plonge sur la cible. */
import * as THREE from 'three';
import { ZONES } from '../../../sim/spells';
import type { World, Zone } from '../../../sim/world';
import type { Fx } from '../context';
import { Mark } from '../decals';
import { BOLT_GLOW, BOLT_MOTE, BOLT_SPARK } from './styles';
import { COLOR, NOISE, clamp01, fxTime, hdr, rand, smooth } from '../shared';
import type { Bolts } from './bolts';
import { type Erupt, type Frame, HASH, UltimateView, shader } from './common';
import { GroundMark } from './marks';

const { delay: DELAY, radius: RADIUS } = ZONES.dragon;
/** La simulation fixe la cible juste avant la frappe (zones.ts, dragon). */
const LOCK = DELAY - 0.4;
const BODY = 16;
const NODES = 36;
const SIDES = 8;
const FILAMENTS = 46;
const FILAMENT_STEPS = 9;
/** Temps mis par le corps pour s'engouffrer dans le sol après l'impact. */
const PLUNGE = 0.5;
const BLAST = 0.75;
const MARK_COLOR = hdr('#a27bff', 1.5);

/** Rayon du corps selon la distance derrière la tête (0 à 1). */
const girth = (k: number): number =>
  0.6 * smooth(-0.12, 0.1, k) * (1 - 0.92 * Math.max(0, (k - 0.25) / 0.75) ** 1.4);

/**
 * Tout le corps est décrit dans un repère qui glisse le long de la trajectoire :
 * position = décalage (droite, haut, avant), aAlong = place le long du corps (0 à 1).
 */
function bodyGeometry(): THREE.BufferGeometry {
  const position: number[] = [];
  const along: number[] = [];
  const skin: number[] = [];
  const push = (k: number, x: number, y: number, z: number, type: number, v: number) => {
    position.push(x, y, z);
    along.push(k);
    skin.push(type, v);
  };
  const rings = 64;
  const ring = (i: number, s: number): [number, number, number, number, number, number] => {
    const k = i / rings;
    const a = (s / SIDES) * Math.PI * 2;
    // Écailles en anneaux : léger renflement un rang sur deux.
    const r = girth(k) * (1 + 0.07 * (i % 2));
    return [k, Math.cos(a) * r, Math.sin(a) * r * 1.08, 0, 0, a];
  };
  for (let i = 0; i < rings; i++)
    for (let s = 0; s < SIDES; s++)
      for (const [di, ds] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
        [1, 1],
        [0, 1],
      ])
        push(...ring(i + di, s + ds));
  const blade = (
    k: number,
    root: [number, number],
    tip: [number, number, number],
    width: number,
    type: number,
  ) => {
    // Épine à trois faces.
    const w = width / 2;
    const base: [number, number, number][] = [
      [root[0], root[1], w],
      [root[0] - w * 0.6, root[1], -w],
      [root[0] + w * 0.6, root[1], -w],
    ];
    for (let i = 0; i < 3; i++) {
      push(k, ...base[i], type, 0);
      push(k, ...base[(i + 1) % 3], type, 0);
      push(k, ...tip, type, 1);
    }
  };
  // Crête dorsale.
  for (let i = 1; i < 34; i++) {
    const k = i / 35;
    const r = girth(k);
    blade(k, [0, r * 0.9], [0, r + 0.55 * (1 - k * 0.6), -0.5], 0.42, 1);
  }
  // Quatre pattes griffues, repliées vers l'arrière.
  for (const [k, s] of [
    [0.2, -1],
    [0.23, 1],
    [0.52, -1],
    [0.55, 1],
  ]) {
    const r = girth(k);
    blade(k, [s * r * 0.8, -r * 0.3], [s * (r + 0.55), -r - 0.45, -0.5], 0.36, 0);
    for (let c = -1; c <= 1; c++) {
      const at: [number, number] = [s * (r + 0.45 + c * 0.05), -r - 0.32];
      blade(k, at, [at[0] + c * 0.22, at[1] - 0.45, 0.25], 0.16, 2);
    }
  }
  // Panache de la queue.
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    blade(0.97, [0, 0], [Math.cos(a) * 0.55, Math.sin(a) * 0.55, -1.4], 0.25, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  g.setAttribute('aSkin', new THREE.Float32BufferAttribute(skin, 2));
  return g;
}

/** Crinière : filaments électriques qui partent de la nuque et du dos. */
function maneGeometry(): THREE.BufferGeometry {
  const strip = new THREE.PlaneGeometry(1, 2, FILAMENT_STEPS, 1).translate(0.5, 0, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(strip.getIndex());
  g.setAttribute('position', strip.getAttribute('position'));
  const root = new Float32Array(FILAMENTS * 4);
  for (let i = 0; i < FILAMENTS; i++) {
    const mane = i < 30;
    const k = mane ? 0.005 + 0.09 * (i / 30) : 0.12 + 0.8 * Math.random();
    root.set([k, rand(-0.35, Math.PI + 0.35), mane ? rand(1.3, 2.5) : rand(0.6, 1.1), i], i * 4);
  }
  g.setAttribute('aRoot', new THREE.InstancedBufferAttribute(root, 4));
  g.instanceCount = FILAMENTS;
  return g;
}

type Tri = [number, number, number];

/** Tête et mâchoire séparées, tournées vers +z, articulées à l'origine. */
function headGeometry(jaw: boolean): THREE.BufferGeometry {
  const position: number[] = [];
  const skin: number[] = [];
  const v = new THREE.Vector3();
  const add = (g: THREE.BufferGeometry, type: number) => {
    const p = (g.index ? g.toNonIndexed() : g).getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      position.push(v.x, v.y, v.z);
      skin.push(type, v.z);
    }
  };
  /** Bloc effilé : sections rectangulaires (z, demi-largeur, bas, haut). */
  const loft = (sections: [number, number, number, number][], type: number) => {
    const quad = (a: Tri, b: Tri, c: Tri, d: Tri) => {
      for (const p of [a, b, c, a, c, d]) {
        position.push(...p);
        skin.push(type, p[2]);
      }
    };
    // Section hexagonale : arêtes de joue marquées.
    const loop = ([z, w, low, high]: [number, number, number, number]): Tri[] => [
      [-w * 0.6, high, z],
      [w * 0.6, high, z],
      [w, (low + high) / 2, z],
      [w * 0.7, low, z],
      [-w * 0.7, low, z],
      [-w, (low + high) / 2, z],
    ];
    const rings = sections.map(loop);
    for (let i = 0; i < rings.length - 1; i++)
      for (let j = 0; j < 6; j++)
        quad(rings[i][j], rings[i + 1][j], rings[i + 1][(j + 1) % 6], rings[i][(j + 1) % 6]);
    for (const end of [rings[0], rings[rings.length - 1]]) {
      quad(end[0], end[1], end[2], end[3]);
      quad(end[0], end[3], end[4], end[5]);
    }
  };
  const spike = (at: Tri, to: Tri, r: number, type: number) => {
    const d = new THREE.Vector3(...to).sub(v.set(...at));
    const g = new THREE.ConeGeometry(r, d.length(), 5).translate(0, d.length() / 2, 0);
    g.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()),
    );
    add(g.translate(...at), type);
  };
  if (jaw) {
    loft(
      [
        [-0.1, 0.36, -0.2, 0],
        [0.6, 0.3, -0.2, -0.02],
        [1.25, 0.2, -0.14, 0],
        [1.5, 0.08, -0.06, 0.02],
      ],
      0,
    );
    for (const s of [-1, 1])
      for (let i = 0; i < 5; i++)
        spike(
          [s * (0.27 - i * 0.035), -0.03, 0.5 + i * 0.2],
          [s * (0.25 - i * 0.035), i === 4 ? 0.28 : 0.15, 0.52 + i * 0.2],
          0.05,
          2,
        );
    for (let i = -1; i <= 1; i++)
      spike([i * 0.15, -0.15, 0.9 - Math.abs(i) * 0.3], [i * 0.3, -0.6, 0.2], 0.09, 1);
  } else {
    loft(
      [
        [-0.75, 0.34, -0.3, 0.38],
        [-0.25, 0.5, -0.12, 0.55],
        [0.3, 0.46, 0, 0.5],
        [0.75, 0.29, 0.04, 0.32],
        [1.35, 0.27, 0.05, 0.3],
        [1.7, 0.15, 0.08, 0.2],
      ],
      0,
    );
    // Arcades sourcilières, yeux, naseaux.
    for (const s of [-1, 1]) {
      spike([s * 0.32, 0.42, 0.62], [s * 0.58, 0.72, -0.35], 0.13, 0);
      add(
        new THREE.OctahedronGeometry(0.12).scale(0.55, 0.62, 1.4).translate(s * 0.4, 0.33, 0.52),
        3,
      );
      add(new THREE.OctahedronGeometry(0.09).translate(s * 0.15, 0.3, 1.5), 0);
      // Grandes cornes en deux segments, cornes secondaires, collerette.
      spike([s * 0.28, 0.48, -0.2], [s * 0.72, 1.15, -1.05], 0.15, 2);
      spike([s * 0.66, 1.05, -0.92], [s * 0.72, 1.85, -1.95], 0.105, 2);
      spike([s * 0.5, 0.7, -0.5], [s * 1.05, 0.95, -0.85], 0.07, 2);
      spike([s * 0.45, 0.1, -0.3], [s * 1.05, 0.2, -1.2], 0.15, 1);
      spike([s * 0.42, -0.08, -0.3], [s * 0.85, -0.35, -1.05], 0.12, 1);
      for (let i = 0; i < 5; i++)
        spike(
          [s * (0.29 - i * 0.02), 0.08, 0.72 + i * 0.2],
          [s * (0.28 - i * 0.02), i === 3 ? -0.3 : -0.12, 0.75 + i * 0.2],
          0.055,
          2,
        );
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('aSkin', new THREE.Float32BufferAttribute(skin, 2));
  return g;
}

const SPINE = /* glsl */ `
uniform vec3 uPath[${NODES}];
uniform vec3 uSide[${NODES}];
/** Repère du corps à la place k (0 = nuque, 1 = queue). */
void frame(float k, out vec3 p, out vec3 x, out vec3 y, out vec3 z) {
  float f = clamp(k, 0.0, 1.0) * ${(NODES - 1).toFixed(1)};
  int i = int(min(f, ${(NODES - 2).toFixed(1)}));
  float t = f - float(i);
  p = mix(uPath[i], uPath[i + 1], t);
  z = normalize(uPath[i] - uPath[i + 1] + vec3(0.0, 0.0, 1e-5));
  x = normalize(mix(uSide[i], uSide[i + 1], t));
  y = normalize(cross(z, x));
}
`;

const SKIN_FRAGMENT = /* glsl */ `
uniform float uTime, uShow;
varying vec3 vView, vSkin;
varying float vLow;
${NOISE}
void main() {
  if (hash21(floor(gl_FragCoord.xy)) > uShow * smoothstep(0.8, 3.0, -vView.z)) discard;
  vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
  vec3 e = normalize(-vView);
  float facing = abs(dot(n, e));
  float light = 0.5 + 0.5 * dot(n, normalize(vec3(-0.3, 0.85, 0.4)));
  float type = vSkin.x;
  // Écailles violettes, chargées par des impulsions qui courent vers la tête.
  vec3 color = mix(vec3(0.03, 0.012, 0.13), vec3(0.2, 0.1, 0.6), light * light);
  float pulse = smoothstep(0.72, 1.0, sin(vSkin.z * 34.0 + uTime * 15.0) * 0.5 + 0.5);
  color += vec3(0.42, 0.2, 1.5) * (pulse * 0.6 + 0.04);
  color += vec3(0.55, 0.32, 1.7) * pow(1.0 - facing, 2.5) * 0.7;
  // Ventre d'or pâle.
  color = mix(color, vec3(0.85, 0.62, 0.4) * (0.4 + 0.5 * light), vLow * 0.8);
  if (type > 0.5) color = mix(vec3(0.2, 0.08, 0.7), vec3(0.8, 0.5, 1.9), clamp(vSkin.y, 0.0, 1.0)) * (0.6 + 0.6 * light);
  if (type > 1.5) color = vec3(0.9, 0.72, 0.46) * (0.3 + 0.7 * light);
  if (type > 2.5) color = vec3(4.5, 4.0, 2.6);
  gl_FragColor = vec4(color, 1.0);
}`;

/** Coquille de lumière qui s'ouvre au point d'impact. */
const DOME_VERTEX = /* glsl */ `
varying vec3 vN, vView, vP;
void main() {
  vP = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = mv.xyz;
  vN = normalMatrix * normal;
  gl_Position = projectionMatrix * mv;
}`;
const DOME_FRAGMENT = /* glsl */ `
uniform float uTime, uBlast;
varying vec3 vN, vView, vP;
${NOISE}
void main() {
  float rim = pow(1.0 - min(1.0, abs(dot(normalize(vN), normalize(vView)))), 2.5);
  float a = atan(vP.z, vP.x);
  float arcs = smoothstep(0.07, 0.0, abs(fbm(vec2(abs(a) * 2.2, vP.y * 3.0 + floor(uTime * 12.0) * 3.7)) - 0.5));
  float k = (1.0 - uBlast) * (1.0 - uBlast);
  vec3 c = vec3(0.36, 0.14, 1.0) * rim * 1.1 + vec3(0.85, 0.6, 1.6) * arcs * 0.8;
  gl_FragColor = vec4(c * k, 0.0);
}`;

export function dragonShapes() {
  return {
    body: bodyGeometry(),
    mane: maneGeometry(),
    head: headGeometry(false),
    jaw: headGeometry(true),
    dome: new THREE.IcosahedronGeometry(1, 4),
  };
}

/**
 * Trajectoire autour de la cible : droite, hauteur, et profondeur vue du joueur.
 * Le dragon reste ainsi dans le champ de la caméra, quel que soit le lanceur.
 */
const ROUTE = [
  [-14, 13, 23],
  [-5, 7.8, 18],
  [5.5, 6.7, 12.5],
  [6, 5.6, 7],
  [-1.5, 5.3, 5],
  [-4.4, 6, 7],
  [-2.2, 7, 6],
  [-0.2, 6, 1.6],
  [0, 2.9, 0.1],
  [0, 0, 0],
  [0, -5, 0],
  [0, -26, 0],
].map(([x, y, z]) => new THREE.Vector3(x, y, z));
const curve = new THREE.CatmullRomCurve3(ROUTE);
curve.arcLengthDivisions = 300;
const LENGTH = curve.getLength();
/** Distance parcourue par la tête à l'instant de l'impact. */
const IMPACT = (() => {
  const p = new THREE.Vector3();
  for (let i = 0; i <= 600; i++)
    if (curve.getPointAt(i / 600, p).y <= 0.02) return (i / 600) * LENGTH;
  return LENGTH;
})();

const _x = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();

export class DragonView extends UltimateView {
  readonly spell = 'dragon';
  protected readonly outro = 0.5;
  private readonly mark = new GroundMark('lightning');
  private readonly creature = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly jaw: THREE.Mesh;
  private readonly dome: THREE.Mesh;
  private readonly path = Array.from({ length: NODES }, () => new THREE.Vector3());
  private readonly side = Array.from({ length: NODES }, () => new THREE.Vector3(1, 0, 0));
  private readonly target = new THREE.Vector3();
  private readonly uniforms = {
    uTime: fxTime,
    uPath: { value: this.path },
    uSide: { value: this.side },
    uShow: { value: 1 },
    uBlast: { value: 0 },
  };
  private yaw = 0;
  /** Le dragon du rival arrive par l'autre côté : deux dragons ne se confondent pas. */
  private mirror = 1;
  private spark = 0;
  private blast = 1;

  constructor(
    fx: Fx,
    shapes: ReturnType<typeof dragonShapes>,
    private readonly bolts: Bolts,
  ) {
    super(fx);
    const { uniforms } = this;
    // Corps droit par défaut, pour la compilation des shaders.
    this.path.forEach((p, i) => p.set(0, 2, -i * 0.4));
    const body = new THREE.Mesh(
      shapes.body,
      shader(
        uniforms,
        /* glsl */ `
        attribute float aAlong;
        attribute vec2 aSkin;
        varying vec3 vView, vSkin;
        varying float vLow;
        ${SPINE}
        void main() {
          vec3 p, x, y, z;
          frame(aAlong, p, x, y, z);
          p += x * position.x + y * position.y + z * position.z;
          vSkin = vec3(aSkin, aAlong);
          vLow = aSkin.x < 0.5 ? smoothstep(-0.45, -0.85, sin(aSkin.y)) : 0.0;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          vView = mv.xyz;
          gl_Position = projectionMatrix * mv;
        }`,
        SKIN_FRAGMENT,
        true,
      ),
    );
    const mane = new THREE.Mesh(
      shapes.mane,
      shader(
        uniforms,
        /* glsl */ `
        attribute vec4 aRoot; // place, angle, longueur, graine
        uniform float uTime;
        varying vec3 vM;
        ${HASH}
        ${SPINE}
        vec3 at(float t, float turn) {
          vec3 p, x, y, z;
          frame(aRoot.x + t * aRoot.z * 0.03, p, x, y, z);
          float i = floor(t * ${FILAMENT_STEPS.toFixed(1)} + 0.5);
          float a = aRoot.y + (h1(i + turn) - 0.5) * 1.1 * t;
          float r = 0.35 * (1.0 - aRoot.x) + t * aRoot.z * (0.62 + 0.3 * h1(i * 1.3 + turn));
          return p + (x * cos(a) + y * sin(a)) * r - z * t * aRoot.z * 0.75;
        }
        void main() {
          float turn = floor(uTime * 11.0 + aRoot.w * 0.37) * 5.3 + aRoot.w;
          float t = position.x;
          vec4 a = viewMatrix * vec4(at(t, turn), 1.0);
          vec4 b = viewMatrix * vec4(at(t + 0.08, turn), 1.0);
          vec2 d = b.xy - a.xy;
          d /= max(length(d), 1e-4);
          a.xy += vec2(-d.y, d.x) * position.y * max(0.1, -a.z * 0.0055) * (1.0 - 0.75 * t);
          vM = vec3(position.y, t, smoothstep(1.0, 3.0, -a.z));
          gl_Position = projectionMatrix * a;
        }`,
        /* glsl */ `
        uniform float uShow;
        varying vec3 vM;
        void main() {
          float x = min(1.0, abs(vM.x));
          vec3 c = vec3(0.36, 0.13, 1.0) * (1.0 - x) * (1.0 - x) * 1.6 + vec3(1.5, 1.25, 1.7) * smoothstep(0.35, 0.1, x);
          gl_FragColor = vec4(c * (1.0 - vM.y * 0.8) * uShow * vM.z, 0.0);
        }`,
      ),
    );
    mane.renderOrder = 5;
    const headMaterial = shader(
      uniforms,
      /* glsl */ `
      attribute vec2 aSkin;
      varying vec3 vView, vSkin;
      varying float vLow;
      void main() {
        vSkin = vec3(aSkin.x, 0.5, 0.02 - position.z * 0.012);
        vLow = 0.0;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
      SKIN_FRAGMENT,
      true,
    );
    this.jaw = new THREE.Mesh(shapes.jaw, headMaterial);
    this.jaw.position.set(0, -0.02, -0.05);
    this.head.add(new THREE.Mesh(shapes.head, headMaterial), this.jaw);
    this.head.scale.setScalar(1.45);
    this.dome = new THREE.Mesh(shapes.dome, shader(uniforms, DOME_VERTEX, DOME_FRAGMENT));
    this.dome.renderOrder = 6;
    this.creature.add(body, mane, this.head);
    this.root.add(this.creature, this.mark.mesh, this.dome);
  }

  protected start(z: Zone, w: World): void {
    this.yaw = w.mages[0].yaw;
    this.mirror = z.owner === 0 ? 1 : -1;
    this.blast = 1;
    this.spark = 0;
    this.target.set(z.pos.x, 0, z.pos.z);
  }

  override erupt(e: Erupt): void {
    const { particles, decals, lights, shake } = this.fx;
    const { pos } = e;
    this.blast = 0;
    this.dome.position.set(pos.x, 0, pos.z);
    decals.add(pos.x, pos.z, Mark.Lightning, RADIUS * 1.15, 4.5, MARK_COLOR);
    decals.add(pos.x, pos.z, Mark.Shock, RADIUS * 1.5, 0.6, MARK_COLOR);
    const p = { x: pos.x, y: 0.4, z: pos.z };
    particles.burst(p, BOLT_SPARK, 60, 9, 4, 0.5);
    particles.burst(p, BOLT_GLOW, 2, 2, 1, 1);
    particles.ring(p, BOLT_MOTE, 30, RADIUS * 0.8, 1.5, 2);
    lights.add({ x: pos.x, y: 2, z: pos.z }, COLOR.lightning, 32, 0.9, 20);
    shake(0.14);
    this.discharge(9, 0);
  }

  /** Éclairs du ciel dans la zone et arcs qui courent au sol jusqu'à son bord. */
  private discharge(n: number, spread: number): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.4, 0.4);
      const x = Math.cos(a);
      const z = Math.sin(a);
      const r = RADIUS * rand(0.8, 1.02);
      const foot = { x: this.target.x + x * r, y: 0.08, z: this.target.z + z * r };
      const delay = spread * Math.random();
      this.bolts.add(
        { x: this.target.x, y: 0.25, z: this.target.z },
        foot,
        0.12,
        rand(0.35, 0.6),
        0.6,
        delay,
      );
      if (i % 2 === 0)
        this.bolts.add(
          { x: foot.x + rand(-2, 2), y: rand(10, 13), z: foot.z + rand(-2, 2) },
          foot,
          0.2,
          rand(0.3, 0.5),
          1.4,
          delay,
        );
    }
  }

  private place(age: number): void {
    // La tête accélère jusqu'à l'impact, exactement à DELAY ; le corps suit dans le sol.
    const k = age / DELAY;
    const travel =
      age < DELAY
        ? IMPACT * (0.3 + 0.7 * (0.55 * k + 0.45 * k ** 3))
        : IMPACT + (BODY + 1.5) * clamp01((age - DELAY) / PLUNGE);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    for (let i = 0; i < NODES; i++) {
      const s = THREE.MathUtils.clamp(travel - 0.8 - (i / (NODES - 1)) * BODY, 0, LENGTH);
      const p = curve.getPointAt(s / LENGTH, this.path[i]);
      // Ondulation propre du corps, nulle près de la tête et de l'impact.
      const wave = Math.sin(i * 0.55 - age * 7) * 0.45 * smooth(0, 14, i) * smooth(0, 5, p.y);
      const { x, y, z } = p;
      const right = x * this.mirror + wave;
      p.set(
        this.target.x - cos * right + sin * z,
        y + wave * 0.4,
        this.target.z + sin * right + cos * z,
      );
    }
    // Dos vers le haut en vol ; repère transporté, sans torsion, dans le plongeon.
    _x.set(0, 0, 0);
    for (let i = NODES - 1; i >= 0; i--) {
      _z.subVectors(this.path[Math.max(0, i - 1)], this.path[Math.max(1, i)]);
      if (_z.lengthSq() < 1e-6) _z.set(0, -1, 0);
      _z.normalize();
      _x.addScaledVector(_z, -_x.dot(_z)).normalize();
      _p.set(_z.z, 0, -_z.x);
      const level = smooth(0.25, 0.7, _p.length());
      _x.lerp(_p.normalize(), Math.max(level, _x.lengthSq() < 0.5 ? 1 : 0));
      if (_x.lengthSq() < 1e-4) _x.set(1, 0, 0);
      this.side[i].copy(_x.normalize());
    }
    _p.crossVectors(_z, _x).normalize();
    this.head.matrixAutoUpdate = true;
    this.head.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _p, _z));
    this.head.position.copy(this.path[0]).addScaledVector(_z, 0.55);
    this.jaw.rotation.x = 0.12 + 0.55 * smooth(0.35, 0.95, k) + 0.06 * Math.sin(age * 17);
  }

  protected animate({ zone, age, dt }: Frame): void {
    if (zone) this.target.set(zone.pos.x, 0, zone.pos.z);
    const alive = age < DELAY + PLUNGE;
    this.creature.visible = alive;
    if (alive) {
      this.place(age);
      this.uniforms.uShow.value = smooth(0, 0.3, age);
      this.spark += dt * 26;
      while (this.spark > 1) {
        this.spark--;
        const p = this.path[Math.floor(rand(0, NODES))];
        if (p.y > 0.3) this.fx.particles.burst(p, BOLT_SPARK, 1, 1.5, 0, 0.5);
      }
      if (this.head.position.y > 0)
        this.fx.lights.add(this.head.position, COLOR.lightning, 26, 0, 16);
    }
    const warn = age < DELAY ? 1 : 0;
    this.mark.show(
      this.target,
      RADIUS,
      clamp01(age / DELAY),
      warn * smooth(0, 0.2, age) * (age > LOCK ? 1.25 : 0.85),
    );

    // Répliques : quelques décharges de plus en plus rares.
    const before = this.blast;
    this.blast += dt / BLAST;
    if (before < 0.35 && this.blast >= 0.35) this.discharge(6, 0.2);
    if (before < 0.8 && this.blast >= 0.8) this.discharge(4, 0.3);
    this.dome.visible = this.blast < 1;
    if (!this.dome.visible) return;
    this.uniforms.uBlast.value = clamp01(this.blast);
    this.dome.scale.setScalar(RADIUS * (0.3 + 0.75 * (1 - (1 - this.blast) ** 3)));
  }

  override reset(): void {
    super.reset();
    this.blast = 1;
  }
}
