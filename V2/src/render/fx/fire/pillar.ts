/** Pilier de lave : cercle runique et fissures pendant l'annonce, puis colonne en fusion. */
import * as THREE from 'three';
import { ZONES } from '../../../sim/spells';
import type { World } from '../../../sim/world';
import type { Fx } from '../context';
import { Mark } from '../decals';
import type { Style } from '../particles';
import { COLOR, NOISE, PREMULTIPLIED, clamp01, fxTime, hdr, rand, smooth } from '../shared';
import { FIRE_EMBER, FIRE_FLAME, FIRE_FLOAT, FIRE_SMOKE, FLAME, NOISE3 } from './flame';
import { Sigil } from './sigil';
import { type Slot, claim, has } from './slots';

const PILLARS = 3;
const { delay: DELAY, radius: RADIUS } = ZONES.lavaPillar;
/** Durée de la colonne, puis refroidissement de la mare. */
const COLUMN = 1;
const POOL = 3.4;
const HEIGHT = 6.2;
const BLOBS = 20;
const SLABS = 11;

/** Fissures qui s'ouvrent depuis le centre, puis mare de lave qui se fige. */
const GROUND_FRAGMENT = /* glsl */ `
uniform float uTime, uSeed, uCrack, uPool, uAge;
varying vec2 vP;
${NOISE}
${FLAME}
void main() {
  float d = length(vP);
  if (d > 1.0) discard;
  float a = atan(vP.y, vP.x);
  float n = fbm(vP * 3.0 + uSeed);
  float bend = (vnoise(vP * 4.0 + uSeed) - 0.5) * 1.5 + (vnoise(vP * 11.0 + uSeed) - 0.5) * 0.5;
  float ray = abs(fract((a + bend) * 8.0 / 6.2832) - 0.5) * 6.2832 / 8.0 * d;
  float cell = abs(vnoise(vP * 5.0 + uSeed * 2.0) - 0.5) * 0.35;
  float gap = min(ray, cell + 0.02 * d);
  float reach = smoothstep(uCrack * 1.15, uCrack * 1.15 - 0.3, d + (n - 0.5) * 0.3);
  float width = 0.055 * uCrack * reach * (1.15 - d);
  float crack = 1.0 - smoothstep(width * 0.55, width + 0.012, gap);
  crack *= step(0.01, reach);
  float halo = exp(-gap * 16.0) * reach * uCrack;
  float cool = exp(-uAge * 0.9);
  float out_ = 1.0 - smoothstep(${(POOL - 1.1).toFixed(1)}, ${POOL.toFixed(1)}, uAge);
  // Mare : croûte sombre qui se referme sur la lave.
  float edge = 0.82 * uPool + (n - 0.5) * 0.3;
  float pool = smoothstep(edge, edge - 0.07, d) * step(0.01, uPool);
  float crust = fbm(vP * 4.5 + uSeed + vec2(0.0, uTime * 0.12));
  float molten = clamp(cool * 1.25 - crust * 0.85 + (0.55 - d) * 0.35, 0.0, 1.0);
  float seam = (1.0 - smoothstep(0.0, 0.07, abs(crust - 0.5))) * cool;
  vec3 glow = flame(clamp(0.45 + 0.5 * uCrack - d * 0.35, 0.0, 1.0)) * crack * cool * 1.15;
  glow += vec3(1.0, 0.2, 0.02) * halo * 0.55 * cool;
  glow = mix(glow, flame(max(molten, seam * 0.7)) * 0.95, pool);
  float cover = max(max(crack, halo * 0.5), pool * 0.92);
  gl_FragColor = vec4(glow * out_, cover * out_);
}`;
const GROUND_VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** Colonne : jaillit, ondule, s'amincit et retombe. `uShell` = 1 : nappe de flammes autour. */
const COLUMN_VERTEX = /* glsl */ `
uniform float uTime, uSeed, uRise, uFall, uShell, uNear;
varying vec3 vC, vView;
varying float vFacing;
${NOISE3}
void main() {
  float y = position.y;
  vec2 dir = position.xz;
  float neck = mix(1.45, 0.66, smoothstep(0.0, 0.2, y)) + 0.3 * smoothstep(0.45, 0.8, y);
  float cap = sqrt(max(0.0, 1.0 - pow(clamp((y - 0.62) / 0.38, 0.0, 1.0), 1.4)));
  float n = noise3(vec3(dir * 1.6, y * 5.0 - uTime * 6.5) + uSeed);
  float r = neck * cap * (0.68 + 0.62 * n) * (1.0 - 0.85 * uFall * smoothstep(0.0, 0.5, y)) * (1.0 + 0.4 * uShell) * (1.0 - 0.3 * uNear);
  float height = ${HEIGHT.toFixed(1)} * uRise * (1.0 - 0.35 * uFall) * (1.0 + 0.08 * uShell);
  // Sommet déchiqueté : plusieurs jets de hauteurs différentes qui s'écartent.
  float jet = noise3(vec3(dir * 2.6, uTime * 1.6) + uSeed);
  float top = smoothstep(0.4, 1.0, y);
  height *= 1.0 + top * (jet * 1.3 - 0.75);
  r += top * jet * 0.35;
  vec3 p = vec3(dir.x * r, y * height, dir.y * r);
  p.x += sin(y * 5.0 + uTime * 7.0) * 0.1 * y;
  p.z += cos(y * 4.0 + uTime * 6.0) * 0.1 * y;
  vC = vec3(dir, y);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vView = mv.xyz;
  vFacing = abs(dot(normalize(mat3(modelViewMatrix) * vec3(dir.x, 0.0, dir.y)), normalize(mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`;
const COLUMN_FRAGMENT = /* glsl */ `
uniform float uTime, uSeed, uRise, uFall, uShell;
varying vec3 vC, vView;
varying float vFacing;
${NOISE3}
${FLAME}
void main() {
  // Coulées étirées vers le haut.
  vec3 q = vec3(vC.xy * 2.0, vC.z * 3.6 - uTime * 5.2) + uSeed;
  float n = noise3(q) * 0.62 + noise3(q * vec3(2.4, 2.4, 1.8)) * 0.38;
  if (uShell > 0.5) {
    float body = 0.95 - vC.z * 0.55 - n * 1.15 - uFall * 0.9 + clamp(vFacing, 0.0, 1.0) * 0.15;
    float a = smoothstep(0.0, 0.06, body);
    if (a < 0.01) discard;
    gl_FragColor = vec4(flame(clamp(body * 0.95, 0.0, 0.7)) * a * 0.8, a * 0.45);
    return;
  }
  if (n < uFall * (0.35 + vC.z * 0.75)) discard;
  vec3 normal = normalize(cross(dFdx(vView), dFdy(vView)));
  float facet = abs(dot(normal, normalize(vec3(-0.4, 0.8, 0.45))));
  float heat = 1.2 - n * 1.3 + (facet - 0.5) * 0.28 + clamp(vFacing, 0.0, 1.0) * 0.2 - uFall * 0.35 - vC.z * 0.22;
  gl_FragColor = vec4(flame(clamp(heat, 0.0, 1.0)), 1.0);
}`;

/** Paquets de lave en cloche, et dalles du sol soulevées : trajectoires calculées par le shader. */
const BLOB_VERTEX = /* glsl */ `
attribute vec4 aFly; // vitesse, graine
uniform float uAge;
varying vec3 vView;
varying float vHeat;
void main() {
  float t = max(0.0, uAge - aFly.w * 0.18);
  vec3 center = vec3(0.0, 0.3, 0.0) + aFly.xyz * t;
  center.y -= 5.5 * t * t;
  float size = (0.07 + 0.11 * fract(aFly.w * 7.3)) * smoothstep(0.0, 0.06, t) * smoothstep(-0.25, 0.1, center.y);
  size *= 1.0 - smoothstep(1.0, 1.5, t);
  float a = t * 7.0 + aFly.w * 20.0;
  vec3 p = position;
  p.xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xy;
  vHeat = 1.0 - t * 0.6;
  vec4 mv = modelViewMatrix * vec4(center + p * size, 1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const BLOB_FRAGMENT = /* glsl */ `
varying vec3 vView;
varying float vHeat;
${FLAME}
void main() {
  vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
  float facet = abs(dot(n, normalize(vec3(-0.4, 0.8, 0.45))));
  gl_FragColor = vec4(flame(clamp(vHeat * (0.4 + 0.5 * facet), 0.05, 1.0)), 1.0);
}`;

interface Pillar extends Slot {
  root: THREE.Group;
  sigil: Sigil;
  column: THREE.Mesh[];
  blobs: THREE.Mesh;
  slabs: THREE.InstancedMesh;
  uniforms: Record<
    'uSeed' | 'uCrack' | 'uPool' | 'uAge' | 'uRise' | 'uFall' | 'uNear',
    { value: number }
  >;
  /** Temps depuis l'ouverture de la zone. */
  age: number;
  erupted: boolean;
}

const RISING: Style = { ...FIRE_FLOAT, life: 0.9, size: [0.045, 0.012], gravity: -3 };
const HOT_SMOKE: Style = { ...FIRE_SMOKE, color: hdr('#5a3b36', 0.55), size: [0.4, 1.1] };
const SCORCH = hdr('#ff6a1f', 1.5);
const _p = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _axis = new THREE.Vector3();

export class LavaPillars {
  readonly root = new THREE.Group();
  private readonly pillars: Pillar[];

  constructor(private readonly fx: Fx) {
    const disc = new THREE.CircleGeometry(1, 36).rotateX(-Math.PI / 2);
    const tube = new THREE.CylinderGeometry(1, 1, 1, 16, 22, true).translate(0, 0.5, 0);
    const blob = new THREE.InstancedBufferGeometry();
    const octa = new THREE.OctahedronGeometry(1);
    blob.setAttribute('position', octa.getAttribute('position'));
    const fly = new Float32Array(BLOBS * 4);
    for (let i = 0; i < BLOBS; i++) {
      const a = i * 2.4;
      const v = rand(1.6, 4.6);
      fly.set([Math.cos(a) * v, rand(5, 10), Math.sin(a) * v, Math.random()], i * 4);
    }
    blob.setAttribute('aFly', new THREE.InstancedBufferAttribute(fly, 4));
    blob.instanceCount = BLOBS;
    const slab = new THREE.CylinderGeometry(0.8, 1, 1, 5);
    const stone = new THREE.MeshStandardMaterial({
      color: '#4a4152',
      roughness: 0.95,
      flatShading: true,
    });

    this.pillars = Array.from({ length: PILLARS }, () => {
      const root = new THREE.Group();
      const uniforms = {
        uTime: fxTime,
        uSeed: { value: 0 },
        uCrack: { value: 0 },
        uPool: { value: 0 },
        uAge: { value: 0 },
        uRise: { value: 0 },
        uFall: { value: 0 },
        uNear: { value: 0 },
      };
      const sigil = new Sigil('fire', 0.5);
      sigil.mesh.scale.setScalar(RADIUS);
      sigil.mesh.position.y = 0.055;
      const ground = new THREE.Mesh(
        disc,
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
      ground.position.y = 0.045;
      ground.scale.setScalar(RADIUS * 1.12);
      ground.renderOrder = 1;
      const column = [0, 1].map((shell) => {
        const mesh = new THREE.Mesh(
          tube,
          new THREE.ShaderMaterial({
            ...(shell ? PREMULTIPLIED : {}),
            side: shell ? THREE.FrontSide : THREE.DoubleSide,
            vertexShader: COLUMN_VERTEX,
            fragmentShader: COLUMN_FRAGMENT,
            uniforms: { ...uniforms, uShell: { value: shell } },
          }),
        );
        mesh.renderOrder = shell ? 4 : 0;
        return mesh;
      });
      const blobs = new THREE.Mesh(
        blob,
        new THREE.ShaderMaterial({
          vertexShader: BLOB_VERTEX,
          fragmentShader: BLOB_FRAGMENT,
          uniforms,
        }),
      );
      const slabs = new THREE.InstancedMesh(slab, stone, SLABS);
      slabs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      slabs.castShadow = true;
      root.add(ground, sigil.mesh, ...column, blobs, slabs);
      root.visible = false;
      this.root.add(root);
      return { id: -1, root, sigil, column, blobs, slabs, uniforms, age: 0, erupted: false };
    });
  }

  reset(): void {
    for (const s of this.pillars) {
      s.id = -1;
      s.root.visible = false;
    }
  }

  private erupt(s: Pillar): void {
    s.erupted = true;
    const { particles, decals, lights, rocks, shake } = this.fx;
    const { x, z } = s.root.position;
    _p.set(x, 0.3, z);
    rocks.burst(_p, 14, 3.5, 6, 0.24, RADIUS * 0.8);
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * 6.28;
      const r = rand(0.2, 1);
      const out = rand(0.6, 3.4);
      const style = i < 22 ? FIRE_EMBER : i < 34 ? FIRE_FLOAT : HOT_SMOKE;
      const up = style === HOT_SMOKE ? rand(1, 3) : rand(3, 11);
      particles.emit(
        x + Math.cos(a) * r,
        0.2,
        z + Math.sin(a) * r,
        Math.cos(a) * out,
        up,
        Math.sin(a) * out,
        style,
        style === HOT_SMOKE ? rand(0.2, 0.7) : rand(0, 0.15),
      );
    }
    particles.ring(_p, FIRE_FLAME, 22, RADIUS * 0.8, 2.6, 1);
    decals.add(x, z, Mark.Shock, RADIUS * 2, 0.55, COLOR.fire);
    decals.add(x, z, Mark.Scorch, RADIUS * 1.35, POOL + 1.5, SCORCH);
    lights.add(_p.setY(2), COLOR.fire, 24, 1.1, 14);
    shake(0.1);
  }

  /** Dalles soulevées par la pression, puis renversées par la colonne. */
  private poseSlabs(s: Pillar, press: number, open: number, sink: number): void {
    for (let i = 0; i < SLABS; i++) {
      const h = Math.abs(Math.sin(i * 12.9 + s.uniforms.uSeed.value) * 43.7) % 1;
      const a = (i / SLABS) * Math.PI * 2 + h * 0.3;
      const r = RADIUS * (0.72 + 0.16 * h) + open * 0.14;
      const lift = -0.16 + press * (0.05 + 0.05 * h) + open * (0.2 + 0.12 * h) - sink * 0.55;
      _axis.set(-Math.sin(a), 0, Math.cos(a));
      _q.setFromAxisAngle(_axis, -(press * 0.12 + open * (0.55 + 0.35 * h)));
      _p.set(Math.cos(a) * r, lift, Math.sin(a) * r);
      _s.set(0.36 + 0.16 * h, 0.24, 0.3 + 0.12 * h);
      s.slabs.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    s.slabs.instanceMatrix.needsUpdate = true;
  }

  update(w: World, dt: number): void {
    for (const z of w.zones) {
      if (z.spell !== 'lavaPillar') continue;
      const s = claim(this.pillars, z.id);
      if (!s) continue;
      if (s.id === -1) {
        s.id = z.id;
        s.age = z.age - dt;
        s.erupted = false;
        s.uniforms.uSeed.value = Math.random() * 20;
        s.root.position.set(z.pos.x, 0, z.pos.z);
        s.root.rotation.y = Math.random() * 6;
      }
    }
    for (const s of this.pillars) {
      s.root.visible = s.id !== -1;
      if (s.id === -1) continue;
      s.age += dt;
      // Zone retirée avant la frappe : tout s'efface sans éruption.
      if (!s.erupted && s.age < DELAY && !has(w.zones, s.id)) {
        s.id = -1;
        s.root.visible = false;
        continue;
      }
      const after = s.age - DELAY;
      if (after >= 0 && !s.erupted) this.erupt(s);
      const k = clamp01(s.age / DELAY);
      const u = s.uniforms;
      u.uAge.value = Math.max(0, after);
      u.uCrack.value = 0.15 + 0.85 * k * k;
      u.uPool.value = smooth(0, 0.2, after);
      u.uRise.value = after < 0 ? 0 : 1 - (1 - clamp01(after / 0.2)) ** 3;
      // Quand le joueur est dedans, la colonne est plus mince et retombe plus tôt.
      const near =
        this.fx.lights.viewer.distanceTo(_p.setFromMatrixPosition(s.root.matrixWorld)) < 3;
      u.uNear.value = near ? 1 : 0;
      u.uFall.value = smooth(near ? 0.12 : 0.4, near ? 0.7 : COLUMN, after);
      s.sigil.show(clamp01(k * 2.2), smooth(0, 0.3, after), after < 0 ? k : 0);
      for (const c of s.column) c.visible = after >= 0 && u.uFall.value < 1;
      s.blobs.visible = after >= 0 && after < 1.8;
      this.poseSlabs(s, k * k, smooth(0, 0.12, after), smooth(POOL - 1.2, POOL, after));

      const { x, z } = s.root.position;
      if (after < COLUMN) {
        // Braises aspirées vers le haut, de plus en plus nombreuses.
        const n = after < 0 ? 1 + Math.round(k * 3) : 2;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * 6.28;
          const r = RADIUS * Math.sqrt(Math.random());
          const style = after < 0 || i ? RISING : FIRE_EMBER;
          const up = after < 0 ? 0.4 + k * 1.6 : rand(3, 7);
          this.fx.particles.emit(x + Math.cos(a) * r, 0.05, z + Math.sin(a) * r, 0, up, 0, style);
        }
        if (after < 0)
          this.fx.lights.add(_p.set(x + 0.9, 0.5, z + 0.9), COLOR.fire, 1.5 + 2.5 * k * k, 0, 6);
      }
      if (after > POOL) {
        s.id = -1;
        s.root.visible = false;
      }
    }
  }
}
