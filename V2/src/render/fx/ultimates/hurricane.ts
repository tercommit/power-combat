/** Ouragan : colonne géante coiffée d'un disque de nuages, arbres et rochers arrachés en orbite. */
import * as THREE from 'three';
import { ZONES } from '../../../sim/spells';

import type { Fx } from '../context';
import { Mark } from '../decals';
import { COLOR, NOISE, clamp01, fxTime, hdr, rand, smooth } from '../shared';
import { WIND_DUST, WIND_MOTE, WIND_STREAK } from './styles';
import { type Frame, HASH, RING_NOISE, UltimateView, seeded, shader } from './common';
import { GroundMark } from './marks';

const { life: LIFE, delay: DELAY, radius: RADIUS } = ZONES.hurricane;
const HEIGHT = 11.5;
const LAYERS = 4;
const RIBBONS = 26;
const ROCKS = 90;
const TREES = 7;
const SWIRL = hdr('#5ff0c0', 0.4);
const SHOCK = hdr('#5ff0c0', 1.2);

/** Profil de la colonne : resserrée à hauteur d'homme, très évasée vers les nuages. */
const COLUMN = /* glsl */ `
uniform float uTime, uGrow, uOut;
float radiusAt(float h) {
  return (2.1 + 0.9 * exp(-h * 16.0) + 7.6 * pow(h, 1.7)) * (0.3 + 0.7 * uGrow) + uOut * 3.5;
}
vec3 axisAt(float h) {
  float t = uTime * 1.5;
  return vec3(sin(t - h * 3.2) * 1.1 * h, h * ${HEIGHT.toFixed(1)} * uGrow, cos(t * 0.8 - h * 3.8) * 1.1 * h);
}
`;

const FUNNEL_VERTEX = /* glsl */ `
attribute float aSeed;
varying vec4 vF;
${COLUMN}
void main() {
  float h = uv.y, a = uv.x * 6.28318;
  vec3 radial = vec3(cos(a), 0.0, sin(a));
  float r = radiusAt(h) * (0.72 + 0.17 * aSeed);
  vec4 mv = modelViewMatrix * vec4(axisAt(h) + radial * r, 1.0);
  float facing = abs(dot(normalize((modelViewMatrix * vec4(radial, 0.0)).xyz), normalize(mv.xyz)));
  vF = vec4(uv, aSeed, facing * smoothstep(2.5, 7.0, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;
const FUNNEL_FRAGMENT = /* glsl */ `
uniform float uTime, uAlpha;
varying vec4 vF;
${NOISE}
${RING_NOISE}
void main() {
  float h = clamp(vF.y, 0.0, 1.0), layer = vF.z;
  float spin = vF.x + uTime * (0.55 - layer * 0.07) + h * 1.1 + layer * 0.27;
  float n = ringNoise(spin, h * 9.0 - uTime * 1.1 + layer * 9.0, 7.0) * 0.55
          + ringNoise(spin, h * 26.0 - uTime * 2.6, 15.0) * 0.3
          + ringNoise(spin, h * 60.0 - uTime * 5.0, 31.0) * 0.15;
  float dense = smoothstep(0.43, 0.72, n);
  // La victime, soulevée au pied de la colonne, doit rester visible.
  float open = mix(0.2, 1.0, smoothstep(0.2, 0.5, h));
  float ends = smoothstep(0.0, 0.03, h) * smoothstep(1.0, 0.82, h);
  float soft = smoothstep(0.03, 0.5, vF.w);
  float streak = pow(smoothstep(0.5, 0.82, n), 2.0);
  vec3 cloud = mix(vec3(0.012, 0.04, 0.052), vec3(0.05, 0.15, 0.145), dense);
  vec3 color = cloud * dense * open * 0.55 + vec3(0.1, 0.62, 0.44) * streak * (0.1 + 0.13 * open);
  float cover = dense * open * 0.5;
  gl_FragColor = vec4(color, cover) * ends * soft * uAlpha;
}`;

/** Disque de nuages en spirale, percé d'un œil. */
const CLOUD_VERTEX = /* glsl */ `
varying vec3 vC;
${COLUMN}
void main() {
  float r = length(position.xz);
  vec3 p = axisAt(0.93);
  p.xz += position.xz * (0.4 + 0.6 * uGrow);
  // Le disque s'affaisse vers l'extérieur, comme un chapeau.
  p.y += 0.9 + position.y - 0.012 * r * r + 0.5 * sin(atan(position.z, position.x) * 3.0 + uTime * 1.2 + r * 0.4);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vC = vec3(position.xz, position.y);
  gl_Position = projectionMatrix * mv;
}`;
const CLOUD_FRAGMENT = /* glsl */ `
uniform float uTime, uAlpha;
varying vec3 vC;
${NOISE}
void main() {
  float r = length(vC.xy);
  float a = uTime * 0.9 + 9.0 / (r * 0.35 + 1.5) + vC.z;
  vec2 p = mat2(cos(a), sin(a), -sin(a), cos(a)) * vC.xy;
  float n = fbm(p * 0.33 + vC.z * 3.0) * 0.65 + fbm(p * 0.9) * 0.35;
  float body = smoothstep(4.0, 7.5, r) * smoothstep(17.0, 9.5, r);
  float dense = smoothstep(0.34, 0.66, n) * body;
  vec3 color = mix(vec3(0.012, 0.04, 0.05), vec3(0.075, 0.2, 0.185), smoothstep(0.4, 0.8, n));
  color += vec3(0.05, 0.3, 0.22) * exp(-abs(r - 7.0) * 0.6) * n;
  gl_FragColor = vec4(color * dense * 0.75, dense * 0.8) * uAlpha;
}`;

const RIBBON_VERTEX = /* glsl */ `
attribute float aSeed;
varying vec3 vR;
${HASH}
${COLUMN}
void main() {
  float s = h1(aSeed), s2 = h1(aSeed + 31.0);
  float clock = uTime * (0.3 + 0.16 * s) + s2 * 7.0, t = fract(clock);
  float x = position.x;
  float h = clamp(t * 1.1 - 0.12 + x * 0.13, 0.0, 1.0);
  float a = -(s * 6.28318 + uTime * (3.9 - 1.6 * h) + x * 2.3);
  float r = radiusAt(h) * (0.95 + 0.5 * s2);
  vec3 p = axisAt(h) + vec3(cos(a) * r, 0.15, sin(a) * r);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  mv.y += position.y * (0.03 + 0.09 * h);
  vR = vec3(x, position.y, sin(3.14159 * x) * smoothstep(0.0, 0.15, t) * smoothstep(1.0, 0.75, t) * smoothstep(1.8, 4.5, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;
const RIBBON_FRAGMENT = /* glsl */ `
uniform float uAlpha;
varying vec3 vR;
void main() {
  float v = vR.z * clamp(vR.x, 0.0, 1.0) * (1.0 - vR.y * vR.y) * uAlpha;
  gl_FragColor = vec4(vec3(0.28, 1.5, 1.08) * v, 0.0);
}`;

/** Débris pleins : pierres (GRAND non défini) ou sapins arrachés. */
const DEBRIS_VERTEX = /* glsl */ `
attribute float aSeed;
attribute vec3 color;
varying vec3 vView, vTint;
${HASH}
${COLUMN}
void main() {
  float s = h1(aSeed), s2 = h1(aSeed + 17.0), s3 = h1(aSeed + 53.0);
  float cycle = fract(uTime * (0.1 + 0.1 * s) + s2);
  #ifdef TREE
    float h = 0.34 + 0.45 * fract(s2 + uTime * 0.03), size = 0.5 + 0.25 * s;
    float r = radiusAt(h) * (1.05 + 0.35 * s3) + 1.0;
    float shown = smoothstep(0.25 + 0.5 * s, 0.6 + 0.4 * s, uGrow);
  #else
    float h = 0.02 + 0.8 * cycle * cycle, size = 0.07 + 0.42 * s3 * s3 * s3 + 0.05 * s;
    float r = radiusAt(h) * (1.0 + 0.7 * s2) + 0.4 * s;
    float shown = smoothstep(0.0, 0.08, cycle) * smoothstep(1.0, 0.85, cycle);
  #endif
  float a = -(uTime * (3.0 - 1.6 * h) + s3 * 6.28318 + s * 9.0);
  float spin = uTime * (1.5 + 5.0 * s) + s * 40.0;
  vec3 q = position * size * shown * uGrow * (1.0 - uOut);
  float c = cos(spin), n = sin(spin);
  q.xy = mat2(c, n, -n, c) * q.xy;
  #ifdef TREE
    c = cos(a); n = sin(a);
    q.xz = mat2(c, n, -n, c) * q.xz;
  #else
    q.yz = mat2(c, n, -n, c) * q.yz;
  #endif
  vTint = color;
  vec4 mv = modelViewMatrix * vec4(axisAt(h) + vec3(cos(a) * r, 0.2, sin(a) * r) + q, 1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const DEBRIS_FRAGMENT = /* glsl */ `
varying vec3 vView, vTint;
${NOISE}
void main() {
  if (hash21(floor(gl_FragCoord.xy)) > smoothstep(1.2, 3.5, -vView.z)) discard;
  vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
  float light = 0.35 + 0.65 * clamp(dot(n, normalize(vec3(-0.35, 0.8, 0.45))), 0.0, 1.0);
  float rim = pow(1.0 - abs(dot(n, normalize(vView))), 2.0);
  gl_FragColor = vec4(vTint * light + vec3(0.1, 0.45, 0.35) * rim, 1.0);
}`;

function painted(parts: [THREE.BufferGeometry, string][]): THREE.BufferGeometry {
  const position: number[] = [];
  const color: number[] = [];
  const c = new THREE.Color();
  for (const [g, tint] of parts) {
    const p = (g.index ? g.toNonIndexed() : g).getAttribute('position');
    c.set(tint);
    for (let i = 0; i < p.count; i++) {
      position.push(p.getX(i), p.getY(i), p.getZ(i));
      color.push(c.r, c.g, c.b);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return out;
}

export function hurricaneShapes() {
  const pine: [THREE.BufferGeometry, string][] = [
    [new THREE.CylinderGeometry(0.12, 0.2, 1.4, 5).translate(0, -1.3, 0), '#6b4a3a'],
    [new THREE.IcosahedronGeometry(0.42, 0).scale(1, 0.6, 1).translate(0, -2, 0), '#5a4436'],
  ];
  for (let i = 0; i < 3; i++)
    pine.push([
      new THREE.ConeGeometry(1.05 - i * 0.24, 1.35, 6).translate(0, -0.35 + i * 0.75, 0),
      i % 2 ? '#3f7a68' : '#33665a',
    ]);
  const clouds = new THREE.BufferGeometry();
  // Deux nappes superposées donnent de l'épaisseur au disque.
  const sheet = new THREE.RingGeometry(3.6, 17, 56, 9).rotateX(-Math.PI / 2);
  const p = sheet.getAttribute('position');
  const position: number[] = [];
  const index: number[] = [];
  for (let layer = 0; layer < 2; layer++) {
    for (let i = 0; i < p.count; i++) position.push(p.getX(i), layer * 1.1, p.getZ(i));
    for (const i of sheet.getIndex()!.array) index.push(i + layer * p.count);
  }
  clouds.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  clouds.setIndex(index);
  return {
    funnel: seeded(new THREE.PlaneGeometry(1, 1, 44, 22), LAYERS),
    clouds,
    ribbons: seeded(new THREE.PlaneGeometry(1, 2, 24, 1).translate(0.5, 0, 0), RIBBONS),
    rocks: seeded(
      painted([[new THREE.DodecahedronGeometry(1, 0).scale(1, 0.7, 0.85), '#6d7590']]),
      ROCKS,
    ),
    trees: seeded(painted(pine), TREES),
  };
}

export class HurricaneView extends UltimateView {
  readonly spell = 'hurricane';
  protected readonly outro = 0.9;
  private readonly column = new THREE.Group();
  private readonly mark = new GroundMark('wind');
  private readonly uniforms = {
    uTime: fxTime,
    uGrow: { value: 1 },
    uAlpha: { value: 1 },
    uOut: { value: 0 },
  };
  private dust = 0;
  private swirl = 0;
  private burst = false;

  constructor(fx: Fx, shapes: ReturnType<typeof hurricaneShapes>) {
    super(fx);
    const { uniforms } = this;
    const add = (g: THREE.BufferGeometry, material: THREE.ShaderMaterial, order: number) => {
      const mesh = new THREE.Mesh(g, material);
      mesh.renderOrder = order;
      this.column.add(mesh);
    };
    const tree = shader(uniforms, DEBRIS_VERTEX, DEBRIS_FRAGMENT, true);
    tree.defines = { TREE: '' };
    add(shapes.rocks, shader(uniforms, DEBRIS_VERTEX, DEBRIS_FRAGMENT, true), 0);
    add(shapes.trees, tree, 0);
    add(shapes.clouds, shader(uniforms, CLOUD_VERTEX, CLOUD_FRAGMENT), 3);
    add(shapes.funnel, shader(uniforms, FUNNEL_VERTEX, FUNNEL_FRAGMENT), 4);
    add(shapes.ribbons, shader(uniforms, RIBBON_VERTEX, RIBBON_FRAGMENT), 5);
    this.root.add(this.column, this.mark.mesh);
  }

  protected start(): void {
    this.burst = false;
    this.swirl = 0;
  }

  override erupt(): void {
    const { x, z } = this.column.position;
    this.fx.decals.add(x, z, Mark.Shock, RADIUS * 1.1, 0.8, SHOCK);
    this.fx.particles.ring({ x, y: 0, z }, WIND_DUST, 26, 2, 5, 1.5);
    this.fx.shake(0.1);
  }

  /** Fin : la colonne éclate en une grande bourrasque et relâche ce qu'elle portait. */
  private release(): void {
    const { x, z } = this.column.position;
    const { particles, decals, rocks, shake } = this.fx;
    decals.add(x, z, Mark.Shock, RADIUS * 1.5, 0.9, SHOCK);
    particles.ring({ x, y: 0, z }, WIND_DUST, 30, 2, 9, 1);
    particles.burst({ x, y: 3, z }, WIND_STREAK, 60, 12, 1, 2);
    rocks.burst({ x, y: 4, z }, 14, 6, 2, 0.3, 3);
    shake(0.09);
  }

  protected animate({ zone, by, age, dt }: Frame): void {
    const u = this.uniforms;
    const { column } = this;
    if (zone) column.position.set(zone.pos.x, 0, zone.pos.z);
    else if (!this.burst) {
      this.burst = true;
      this.release();
    }
    const p = column.position;
    const out = this.leaving;
    const grow = smooth(0, DELAY + 0.35, age);
    u.uGrow.value = 0.05 + 0.95 * grow;
    // Quand le joueur est dedans, on allège les nuées : il doit voir son adversaire.
    u.uAlpha.value = smooth(0, 0.35, age) * (1 - smooth(0, 0.85, out)) * (by.id === 0 ? 1 : 0.6);
    u.uOut.value = out;

    this.mark.show(
      p,
      RADIUS,
      age < DELAY ? age / DELAY : 0,
      smooth(0, 0.15, age) * (age < DELAY ? 1 : 0.5) * (1 - smooth(0, 0.3, out)),
    );
    if (!zone) return;

    const { particles, decals, lights, shake } = this.fx;
    lights.add({ x: p.x, y: 5.5, z: p.z }, COLOR.wind, 13 * grow, 0, 16);
    if (age > DELAY && age < LIFE) shake(0.022);
    // Poussière et herbe aspirées depuis tout le rayon réel de la zone.
    this.dust += dt * 60 * clamp01(age / DELAY);
    while (this.dust > 1) {
      this.dust--;
      const a = rand(0, Math.PI * 2);
      const x = Math.cos(a);
      const z = Math.sin(a);
      const r = RADIUS * Math.sqrt(rand(0.2, 1));
      const pick = Math.random();
      particles.emit(
        p.x + x * r,
        rand(0.05, 0.6),
        p.z + z * r,
        z * 6 - x * 3.5,
        rand(0.4, 2.2),
        -x * 6 - z * 3.5,
        pick < 0.25 ? WIND_DUST : pick < 0.85 ? WIND_STREAK : WIND_MOTE,
      );
    }
    this.swirl -= dt;
    if (this.swirl <= 0) {
      this.swirl = 0.45;
      decals.add(p.x, p.z, Mark.Swirl, RADIUS, 1.2, SWIRL);
    }
  }
}
