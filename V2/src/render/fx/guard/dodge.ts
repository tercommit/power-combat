/** Esquive : le mage file en traînée de son élément et laisse des silhouettes derrière lui. */
import * as THREE from 'three';
import type { ElementId } from '../../../sim/elements';
import type { Mage, World } from '../../../sim/world';
import type { Fx } from '../context';
import { DODGE_STYLES } from '../impacts';
import { COLOR, CORE, NOISE, PREMULTIPLIED, clamp01, fxTime, rand } from '../shared';
import { Flare, flares } from './flares';

const GHOSTS = 14;
const GHOST_LIFE = 0.42;
/** Écart entre deux silhouettes, en mètres. */
const SPACING = 0.75;
const STRANDS = 9;
const TAIL = 0.32;
/** Les brumes larges masqueraient le mage : réduites pendant l'esquive. */
const MATTER_SCALE: Record<ElementId, number> = {
  fire: 1,
  lightning: 1,
  ice: 0.4,
  earth: 0.55,
  wind: 0.6,
};
const ORDER: ElementId[] = ['fire', 'lightning', 'ice', 'earth', 'wind'];

const GHOST_VERTEX = /* glsl */ `
attribute vec4 aPlace;
attribute vec2 aInfo;
attribute vec3 aTint;
uniform float uTime;
varying vec2 vP;
varying vec3 vInfo;
varying vec3 vTint;
void main() {
  float t = uTime - aInfo.x;
  if (t < 0.0 || t >= ${GHOST_LIFE.toFixed(2)}) { gl_Position = vec4(2, 2, 2, 1); return; }
  vP = vec2(position.x * 0.85, position.y * 2.2 - 0.1);
  vInfo = vec3(t / ${GHOST_LIFE.toFixed(2)}, aInfo.y, aPlace.w);
  // Panneau vertical tourné vers la caméra.
  vec4 mv = viewMatrix * vec4(aPlace.xyz, 1.0);
  vTint = aTint * smoothstep(0.8, 2.2, -mv.z) * 0.8;
  vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  mv.xyz += up * vP.y + vec3(1.0, 0.0, 0.0) * vP.x;
  gl_Position = projectionMatrix * mv;
}`;
const GHOST_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec2 vP;
varying vec3 vInfo;
varying vec3 vTint;
${NOISE}
float cone(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}
float blend(float a, float b) {
  float h = max(0.14 - abs(a - b), 0.0) / 0.14;
  return min(a, b) - h * h * 0.035;
}
void main() {
  float k = clamp(vInfo.x, 0.0, 1.0), element = vInfo.y, seed = vInfo.z;
  vec2 p = vP;
  // Chaque matière se défait à sa façon.
  if (element < 0.5) p.x += (vnoise(vec2(p.y * 5.0 - uTime * 9.0, seed)) - 0.5) * 0.3 * k * (0.4 + p.y);
  else if (element < 1.5) p.x += (hash21(vec2(floor(p.y * 11.0), floor(uTime * 24.0) + seed)) - 0.5) * 0.22;
  else if (element > 3.5) p.x += sin(p.y * 7.0 + uTime * 12.0 + seed) * 0.16 * k;
  // Capuche fondue dans les épaules : une silhouette de mage, pas un pictogramme.
  float body = cone(p, vec2(0.0, 1.7), vec2(0.0, 1.55), 0.1, 0.15);
  body = blend(body, cone(p, vec2(0.0, 1.36), vec2(0.0, 0.9), 0.2, 0.13));
  body = blend(body, cone(p, vec2(0.0, 0.9), vec2(0.0, 0.12), 0.14, 0.23));
  body = blend(body, cone(vec2(abs(p.x), p.y), vec2(0.2, 1.4), vec2(0.4, 0.92), 0.07, 0.05));
  float n = fbm(p * vec2(4.5, 3.0) + seed + vec2(0.0, element < 0.5 ? -uTime * 3.0 : 0.0));
  float keep = smoothstep(k * 1.2 - 0.05, k * 1.2 + 0.1, n + 0.25);
  float rim = smoothstep(0.06, 0.0, abs(body)) + 0.3 * exp(-max(body, 0.0) * 16.0) * step(0.0, body);
  float inside = smoothstep(0.02, -0.03, body);
  float v = (rim * 0.6 + inside * (0.15 + 0.95 * n * n + 0.35 * smoothstep(1.7, 0.2, p.y))) * keep * (1.0 - k) * (1.0 - k * 0.5);
  float solid = element > 2.5 && element < 3.5 ? 0.6 : element > 1.5 && element < 2.5 ? 0.3 : 0.1;
  gl_FragColor = vec4(vTint * v, inside * keep * solid * (1.0 - k));
}`;

const STRAND_VERTEX = /* glsl */ `
attribute float aIndex;
uniform vec3 uFrom, uTo;
uniform float uTime, uTail, uElement;
varying vec3 vS;
float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
vec3 at(float s) {
  float id = aIndex, k = mix(uTail, 1.0, s);
  vec3 path = uTo - uFrom, p = uFrom + path * k;
  float len = max(length(path), 0.01);
  vec3 side = normalize(vec3(path.z, 0.0, -path.x) + vec3(1e-4, 0.0, 0.0));
  float height = 0.18 + 1.5 * (id + 0.5) / ${STRANDS.toFixed(1)}, across = (h1(id) - 0.5) * 0.5;
  float d = k * len;
  if (uElement < 0.5) { height += sin(d * 3.0 + id * 2.0 - uTime * 14.0) * 0.14; across *= 1.3; }
  else if (uElement < 1.5) {
    float cell = floor(d * 4.5), beat = floor(uTime * 22.0);
    height += (mix(h1(cell + id * 7.0 + beat), h1(cell + 1.0 + id * 7.0 + beat), fract(d * 4.5)) - 0.5) * 0.55;
  } else if (uElement > 3.5) {
    float a = d * 2.6 + id * 0.7 - uTime * 6.0;
    height = 0.95 + sin(a) * 0.72; across = cos(a) * 0.42;
  } else if (uElement > 2.5) height *= 0.62;
  return p + side * across + vec3(0.0, height, 0.0);
}
void main() {
  float s = position.x;
  vec4 a = viewMatrix * vec4(at(s), 1.0), b = viewMatrix * vec4(at(min(1.0, s + 0.04)) + 1e-4, 1.0);
  vec2 dir = b.xy - a.xy;
  if (s > 0.97) dir = a.xy - (viewMatrix * vec4(at(s - 0.04), 1.0)).xy;
  dir = length(dir) > 1e-4 ? normalize(dir) : vec2(1.0, 0.0);
  float width = uElement < 0.5 ? 0.085 : uElement < 1.5 ? 0.028 : uElement < 2.5 ? 0.04 : uElement < 3.5 ? 0.1 : 0.03;
  a.xy += vec2(-dir.y, dir.x) * position.y * width * (0.3 + 0.7 * s);
  vS = vec3(s, position.y, smoothstep(0.8, 2.4, -a.z));
  gl_Position = projectionMatrix * a;
}`;
const STRAND_FRAGMENT = /* glsl */ `
uniform float uTime, uTail, uElement;
uniform vec3 uColor, uCore;
varying vec3 vS;
${NOISE}
void main() {
  float s = clamp(vS.x, 0.0, 1.0), y = abs(vS.y);
  float n = vnoise(vec2(s * 9.0 - uTime * 11.0, vS.y * 2.0));
  float soft = uElement < 0.5 || uElement > 2.5 && uElement < 3.5 ? smoothstep(1.0, 0.0, y + n * 0.8) : 1.0 - y;
  float a = max(0.0, soft) * s * smoothstep(1.0, 0.94, s) * vS.z * (1.0 - uTail * 0.5);
  bool earth = uElement > 2.5 && uElement < 3.5;
  vec3 color = mix(uColor, uCore, (1.0 - y) * 0.35) * (earth ? 0.45 : 0.95);
  gl_FragColor = vec4(color * a, earth ? a * 0.55 : 0.0);
}`;

/** Silhouettes : elles s'effacent seules, sur la carte graphique. */
class Ghosts {
  readonly mesh: THREE.Mesh;
  private readonly place = new THREE.InstancedBufferAttribute(new Float32Array(GHOSTS * 4), 4);
  private readonly info = new THREE.InstancedBufferAttribute(new Float32Array(GHOSTS * 2), 2);
  private readonly tint = new THREE.InstancedBufferAttribute(new Float32Array(GHOSTS * 3), 3);
  private cursor = 0;

  constructor() {
    const plane = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', plane.getAttribute('position'));
    g.setIndex(plane.getIndex());
    g.setAttribute('aPlace', this.place);
    g.setAttribute('aInfo', this.info);
    g.setAttribute('aTint', this.tint);
    g.instanceCount = GHOSTS;
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        side: THREE.DoubleSide,
        uniforms: { uTime: fxTime },
        vertexShader: GHOST_VERTEX,
        fragmentShader: GHOST_FRAGMENT,
      }),
    );
    this.mesh.renderOrder = 4;
    this.reset();
  }

  add(m: Mage): void {
    const i = this.cursor;
    this.cursor = (i + 1) % GHOSTS;
    const c = COLOR[m.element];
    this.place.setXYZW(i, m.pos.x, m.pos.y, m.pos.z, Math.random() * 20);
    this.info.setXY(i, fxTime.value, ORDER.indexOf(m.element));
    this.tint.setXYZ(i, c.r, c.g, c.b);
    this.place.needsUpdate = this.info.needsUpdate = this.tint.needsUpdate = true;
  }

  reset(): void {
    for (let i = 0; i < GHOSTS; i++) this.info.setXY(i, -100, 0);
    this.info.needsUpdate = true;
  }
}

class Trail {
  readonly mesh: THREE.Mesh;
  private active = false;
  private travelled = 0;
  private readonly last = new THREE.Vector3();
  private readonly uniforms = {
    uTime: fxTime,
    uFrom: { value: new THREE.Vector3() },
    uTo: { value: new THREE.Vector3(0, 0, 1) },
    uTail: { value: 1 },
    uElement: { value: 0 },
    uColor: { value: new THREE.Color() },
    uCore: { value: new THREE.Color() },
  };

  constructor(
    geometry: THREE.BufferGeometry,
    private readonly ghosts: Ghosts,
    private readonly fx: Fx,
  ) {
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        side: THREE.DoubleSide,
        uniforms: this.uniforms,
        vertexShader: STRAND_VERTEX,
        fragmentShader: STRAND_FRAGMENT,
      }),
    );
    this.mesh.renderOrder = 4;
  }

  clear(): void {
    this.active = false;
    this.uniforms.uTail.value = 1;
  }

  update(m: Mage | undefined, dt: number): void {
    const u = this.uniforms;
    if (m?.dodge) {
      if (!this.active) this.begin(m);
      u.uTo.value.set(m.pos.x, m.pos.y, m.pos.z);
      this.travelled += this.last.distanceTo(u.uTo.value);
      this.last.copy(u.uTo.value);
      while (this.travelled > SPACING) {
        this.travelled -= SPACING;
        this.ghosts.add(m);
      }
      this.sparkle(m, Math.floor(dt * 110 + Math.random()));
      this.fx.lights.add({ x: m.pos.x, y: m.pos.y + 1, z: m.pos.z }, COLOR[m.element], 2, 0, 7);
    } else {
      if (this.active && m) this.finish(m);
      this.active = false;
      u.uTail.value = Math.min(1, u.uTail.value + dt / TAIL);
    }
    this.mesh.visible = u.uTail.value < 1;
  }

  private begin(m: Mage): void {
    const u = this.uniforms;
    this.active = true;
    this.travelled = 0;
    // L'esquive a déjà avancé d'un pas : on repart de la position actuelle.
    this.last.set(m.pos.x, m.pos.y, m.pos.z);
    u.uFrom.value.copy(this.last);
    u.uTail.value = 0;
    u.uElement.value = ORDER.indexOf(m.element);
    u.uColor.value.copy(COLOR[m.element]);
    u.uCore.value.copy(CORE[m.element]);
    this.ghosts.add(m);
    const { particles } = this.fx;
    particles.ring(m.pos, DODGE_STYLES[m.element][0], 12, 0.3, 2.6, 0.5, 0.15);
    this.sparkle(m, 12);
  }

  /** Le mage se reforme : l'élément se rassemble sur lui, puis un éclat net. */
  private finish(m: Mage): void {
    const p = { x: m.pos.x, y: m.pos.y + 1, z: m.pos.z };
    flares.add(p, Flare.Gather, 1.1, 0.22, COLOR[m.element]);
    this.fx.particles.burst(p, DODGE_STYLES[m.element][0], 10, 2, 0.6, 0.4);
  }

  private sparkle(m: Mage, count: number): void {
    const { particles } = this.fx;
    const [spark, matter] = DODGE_STYLES[m.element];
    const dir = m.dodge?.dir;
    for (let i = 0; i < count; i++)
      particles.emit(
        m.pos.x + rand(-0.3, 0.3),
        m.pos.y + rand(0.1, 1.7),
        m.pos.z + rand(-0.3, 0.3),
        (dir?.x ?? 0) * 2.5 + rand(-0.7, 0.7),
        rand(-0.2, 0.9),
        (dir?.z ?? 0) * 2.5 + rand(-0.7, 0.7),
        i % 3 ? spark : matter,
        0,
        i % 3 ? 1 : MATTER_SCALE[m.element],
      );
  }
}

export class Dodges {
  readonly root = new THREE.Group();
  private readonly ghosts = new Ghosts();
  private readonly trails: Trail[];

  constructor(fx: Fx) {
    const base = new THREE.PlaneGeometry(1, 2, 22, 1).translate(0.5, 0, 0);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', base.getAttribute('position'));
    g.setIndex(base.getIndex());
    const ids = Float32Array.from({ length: STRANDS }, (_, i) => i);
    g.setAttribute('aIndex', new THREE.InstancedBufferAttribute(ids, 1));
    g.instanceCount = STRANDS;
    this.trails = [0, 1].map(() => new Trail(g, this.ghosts, fx));
    this.root.add(this.ghosts.mesh, ...this.trails.map((t) => t.mesh));
  }

  update(w: World, dt: number): void {
    this.trails.forEach((t, i) => t.update(w.mages[i], clamp01(dt)));
  }

  reset(): void {
    this.ghosts.reset();
    for (const t of this.trails) t.clear();
  }
}
