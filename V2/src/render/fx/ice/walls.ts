/** Murs de glace : cristaux qui jaillissent en vague, se fissurent, puis éclatent ou fondent. */
import * as THREE from 'three';
import { WALLS, WALL_SIZE } from '../../../sim/spells';
import type { SimEvent, World } from '../../../sim/world';
import type { Fx } from '../context';
import { Mark } from '../decals';
import { NOISE3 } from '../fire/flame';
import { type Slot, claim } from '../fire/slots';
import { COLOR, PREMULTIPLIED, clamp01, fxTime, rand } from '../shared';
import { CRYSTAL, ICE_FLAKE, ICE_GLINT, ICE_MIST, prismGeometry } from './crystal';

const POOL = 6;
const TALL = 9;
const SMALL = 14;
const { halfWidth, halfDepth, height } = WALL_SIZE;
/** Durée de l'affaissement (fin de vie) et de la fonte. */
const SINK = 0.55;
const MELT = 0.9;

const VERTEX = /* glsl */ `
attribute float aDelay;
uniform float uAge, uSink, uMelt;
varying vec3 vView, vWall;
varying float vH, vBorn, vEdge;
void main() {
  float t = uAge - aDelay;
  float k = clamp(t / 0.2, 0.0, 1.0) - 1.0;
  float rise = t < 0.0 ? 0.0 : 1.0 + 2.7 * k * k * k + 1.7 * k * k;
  vec3 p = position;
  // Fonte : le cristal s'arrondit et s'amincit de haut en bas.
  p.xz *= 1.0 - uMelt * (0.35 + 0.5 * position.y);
  p.y *= 1.0 - 0.8 * uMelt;
  p = (instanceMatrix * vec4(p, 1.0)).xyz;
  p.y = p.y * max(0.001, rise) - uSink * 2.6 * (0.7 + aDelay * 2.0);
  vWall = p;
  vH = position.y;
  vBorn = exp(-max(t, 0.0) * 4.0);
  vEdge = p.y;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
/** Glace translucide : on devine l'adversaire à travers, les arêtes et fissures restent vives. */
const FRAGMENT = /* glsl */ `
uniform float uTime, uHurt, uFlash, uMelt;
varying vec3 vView, vWall;
varying float vH, vBorn, vEdge;
${NOISE3}
${CRYSTAL}
// Distance au bord des éclats (cellules de Voronoï) : cassures droites et anguleuses.
float fracture(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  float near = 8.0, next = 8.0;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(i, j), h = vec2(hash31(vec3(cell + o, 1.3)), hash31(vec3(cell + o, 7.9)));
      float d = length(o + h - f);
      if (d < near) { next = near; near = d; } else next = min(next, d);
    }
  return next - near;
}
void main() {
  if (vEdge < 0.0) discard;
  float facing;
  vec3 color = crystal(vView, vH, facing);
  // Fissures : elles s'étendent et s'élargissent avec les dégâts.
  float n = noise3(vWall * vec3(2.6, 2.2, 2.6) + 4.0) * 0.7 + noise3(vWall * 6.5) * 0.3;
  float line = fracture(vWall.xy * vec2(2.3, 1.9) + vWall.z);
  float reach = smoothstep(0.75 - uHurt * 0.8, 0.95 - uHurt * 0.8, noise3(vWall * 1.3 + 9.0));
  float crack = (1.0 - smoothstep(0.015 + 0.03 * uHurt, 0.04 + 0.04 * uHurt, line)) * reach * step(0.02, uHurt);
  float frost = smoothstep(0.5, 0.0, vEdge) * 0.5 + smoothstep(0.55, 0.75, n) * 0.1;
  float alpha = 0.26 + 0.34 * pow(1.0 - facing, 1.5) + frost * 0.4 + 0.08 * uHurt;
  color = mix(color, vec3(0.55, 0.78, 0.95), frost * 0.55);
  color += vec3(0.10, 0.5, 1.0) * (vBorn * 0.9 + uFlash * 0.55);
  color = mix(color, vec3(0.75, 1.1, 1.35), crack * 0.8);
  color = mix(color, vec3(1.0, 0.42, 0.14), uMelt * 0.35 * (1.0 - facing));
  alpha = clamp(max(alpha, crack), 0.0, 0.92) * (1.0 - uMelt * uMelt);
  gl_FragColor = vec4(color * alpha, alpha);
}`;

type State = 'up' | 'sinking' | 'melting';
interface WallView extends Slot {
  root: THREE.Mesh;
  uniforms: Record<'uAge' | 'uHurt' | 'uFlash' | 'uSink' | 'uMelt', { value: number }>;
  state: State;
  /** Points de vie au dernier passage, pour réagir aux coups. */
  hp: number;
  /** Temps depuis la fin du mur. */
  ended: number;
}

const _p = new THREE.Vector3();

export class IceWalls {
  readonly root = new THREE.Group();
  private readonly walls: WallView[];
  /** Mur brisé dont on attend la cause : une vapeur au même instant signifie qu'il fond. */
  private broken: WallView | null = null;

  constructor(private readonly fx: Fx) {
    const count = TALL + SMALL;
    const geometry = prismGeometry();
    const delays = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    geometry.setAttribute('aDelay', delays);
    const layout = this.layout(delays);
    this.walls = Array.from({ length: POOL }, () => {
      const uniforms = {
        uTime: fxTime,
        uAge: { value: 0 },
        uHurt: { value: 0 },
        uFlash: { value: 0 },
        uSink: { value: 0 },
        uMelt: { value: 0 },
      };
      const root = new THREE.InstancedMesh(
        geometry,
        new THREE.ShaderMaterial({
          ...PREMULTIPLIED,
          vertexShader: VERTEX,
          fragmentShader: FRAGMENT,
          uniforms,
        }),
        count,
      );
      root.instanceMatrix = layout;
      root.renderOrder = 3;
      root.visible = false;
      this.root.add(root);
      return { id: -1, root, uniforms, state: 'up', hp: 0, ended: 0 };
    });
  }

  /** Grands prismes côte à côte, petits cristaux couchés à leur pied ; la vague part du centre. */
  private layout(delays: THREE.InstancedBufferAttribute): THREE.InstancedBufferAttribute {
    const total = TALL + SMALL;
    const matrices = new THREE.InstancedBufferAttribute(new Float32Array(total * 16), 16);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const dir = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    // Suite déterministe : le mur a toujours la même silhouette.
    const noise = (i: number) => Math.abs(Math.sin(i * 78.233 + 1.7) * 43758.5) % 1;
    for (let i = 0; i < total; i++) {
      const tall = i < TALL;
      const h = noise(i);
      let u: number;
      if (tall) {
        u = ((i + 0.5) / TALL) * 2 - 1;
        const r = 0.215 + 0.05 * h;
        dir.set(u * 0.07 + (noise(i + 50) - 0.5) * 0.1, 1, (noise(i + 90) - 0.5) * 0.12);
        _p.set(u * (halfWidth - 0.1), 0, (i % 2 ? 1 : -1) * 0.07);
        m.compose(
          _p,
          q.setFromUnitVectors(up, dir.normalize()),
          new THREE.Vector3(r, height * (0.86 + 0.24 * h - 0.12 * u * u), r),
        );
      } else {
        const side = i % 2 ? 1 : -1;
        u = ((i - TALL + 0.5) / SMALL) * 2 - 1;
        const r = 0.09 + 0.08 * h;
        dir.set(u * 0.35, 1, side * (0.35 + 0.35 * noise(i + 20)));
        _p.set(u * (halfWidth + 0.12), -0.03, side * (halfDepth - 0.05));
        m.compose(
          _p,
          q.setFromUnitVectors(up, dir.normalize()),
          new THREE.Vector3(r, 0.45 + 0.75 * h, r),
        );
      }
      m.toArray(matrices.array, i * 16);
      delays.setX(i, Math.abs(u) * 0.2 + (tall ? 0 : 0.08));
    }
    return matrices;
  }

  reset(): void {
    this.broken = null;
    for (const v of this.walls) {
      v.id = -1;
      v.root.visible = false;
    }
  }

  handle(e: SimEvent): void {
    if (e.type === 'reaction' && e.reaction === 'steam' && this.broken) {
      const v = this.broken;
      this.broken = null;
      v.state = 'melting';
      v.ended = 0;
      return;
    }
    if (e.type !== 'wall' || e.spell !== 'iceWall') return;
    const v = claim(this.walls, e.wall);
    if (!v) return;
    if (e.state === 'up') {
      v.id = e.wall;
      v.state = 'up';
      v.hp = WALLS.iceWall.hp;
      v.ended = v.uniforms.uAge.value = v.uniforms.uSink.value = v.uniforms.uMelt.value = 0;
      v.uniforms.uHurt.value = v.uniforms.uFlash.value = 0;
      v.root.position.set(e.pos.x, 0, e.pos.z);
      v.root.rotation.y = e.yaw;
      this.raise(v);
    } else if (v.id !== -1) {
      this.flushBroken();
      if (e.state === 'broken') this.broken = v;
      else {
        v.state = 'sinking';
        v.ended = 0;
        this.along(v, ICE_MIST, 7, 0.5, 0.2);
      }
    }
  }

  /** Particules réparties sur toute la largeur du mur. */
  private along(v: WallView, style: typeof ICE_MIST, n: number, speed: number, y: number): void {
    const { x, z } = v.root.position;
    const cos = Math.cos(v.root.rotation.y);
    const sin = Math.sin(v.root.rotation.y);
    for (let i = 0; i < n; i++) {
      const u = rand(-halfWidth, halfWidth);
      const side = i % 2 ? 1 : -1;
      this.fx.particles.emit(
        x + cos * u + sin * side * 0.25,
        rand(0.1, 0.1 + y),
        z - sin * u + cos * side * 0.25,
        sin * side * speed * rand(0.4, 1.2),
        rand(0.1, 0.8) * speed,
        cos * side * speed * rand(0.4, 1.2),
        style,
      );
    }
  }

  private raise(v: WallView): void {
    const { decals, lights, shake } = this.fx;
    const { x, z } = v.root.position;
    this.along(v, ICE_MIST, 12, 1.3, 0.2);
    this.along(v, ICE_FLAKE, 26, 3, 1.2);
    this.along(v, ICE_GLINT, 10, 1, 2);
    decals.add(x, z, Mark.Frost, halfWidth * 1.45, WALLS.iceWall.life, COLOR.ice);
    decals.add(x, z, Mark.Shock, halfWidth * 1.5, 0.5, COLOR.ice);
    lights.add(_p.set(x, 1.2, z), COLOR.ice, 12, 0.6, 9);
    shake(0.035);
  }

  /** Brisé par un choc : gros éclats sur toute la surface. */
  private shatter(v: WallView): void {
    const { ice, decals, lights, shake } = this.fx;
    const { x, z } = v.root.position;
    const cos = Math.cos(v.root.rotation.y);
    const sin = Math.sin(v.root.rotation.y);
    for (let i = 0; i < 9; i++) {
      const u = ((i % 5) / 4 - 0.5) * 2 * (halfWidth - 0.2);
      _p.set(x + cos * u, i < 5 ? 0.5 : 1.6, z - sin * u);
      ice.burst(_p, 7, 3, 1.8, i < 5 ? 0.3 : 0.2, 0.4);
    }
    this.along(v, ICE_FLAKE, 34, 4, 2);
    this.along(v, ICE_GLINT, 12, 1.6, 2);
    this.along(v, ICE_MIST, 8, 1.1, 0.8);
    decals.add(x, z, Mark.Shock, 3, 0.5, COLOR.ice);
    lights.add(_p.set(x, 1.2, z), COLOR.ice, 12, 0.5, 9);
    shake(0.05);
    v.id = -1;
    v.root.visible = false;
  }

  private flushBroken(): void {
    if (this.broken) this.shatter(this.broken);
    this.broken = null;
  }

  update(w: World, dt: number): void {
    this.flushBroken();
    for (const v of this.walls) {
      v.root.visible = v.id !== -1;
      if (v.id === -1) continue;
      const u = v.uniforms;
      u.uAge.value += dt;
      u.uFlash.value *= Math.exp(-7 * dt);
      const wall = w.walls.find((o) => o.id === v.id);
      if (wall) {
        if (wall.hp < v.hp) {
          u.uFlash.value = 1;
          this.along(v, ICE_FLAKE, 14, 2.4, 2);
          this.fx.ice.burst(_p.copy(v.root.position).setY(1.3), 5, 2, 1.5, 0.1, 0.6);
          v.hp = wall.hp;
        }
        u.uHurt.value = 1 - clamp01(wall.hp / WALLS.iceWall.hp);
        // Dernière seconde : des craquelures annoncent la fin.
        const left = WALLS.iceWall.life - wall.age;
        u.uHurt.value = Math.max(u.uHurt.value, 0.6 * clamp01(1 - left));
        continue;
      }
      if (v.state === 'up') v.state = 'sinking';
      v.ended += dt;
      const k = v.ended / (v.state === 'melting' ? MELT : SINK);
      if (v.state === 'melting') {
        u.uMelt.value = clamp01(k);
        if (Math.random() < dt * 40) this.along(v, ICE_MIST, 1, 0.5, 1.2);
      } else u.uSink.value = clamp01(k) ** 2;
      if (k >= 1) {
        v.id = -1;
        v.root.visible = false;
      }
    }
  }
}
