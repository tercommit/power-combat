/** Éclair brut : zigzag solide, halo violet et arcs qui sautent sans cesse. */
import * as THREE from 'three';
import { ELEMENTS } from '../../sim/elements';
import { type Weapon, castPhase, clamp01, disposeGroup, hdr, rand, smooth } from './common';

const { color, core } = ELEMENTS.lightning;

/** Silhouette de foudre : z le long de l'arme, y en zigzag. */
const NODES: [y: number, z: number, width: number][] = [
  [0.02, -0.62, 0.004],
  [-0.07, -0.36, 0.026],
  [0.05, -0.27, 0.034],
  [0, 0, 0.036],
  [-0.05, 0.22, 0.042],
  [0.11, 0.34, 0.052],
  [-0.09, 0.66, 0.05],
  [0.08, 0.76, 0.044],
  [-0.03, 1.16, 0.003],
];
const N = NODES.length;
const ARCS = 7;
const ARC_POINTS = 6;
/** Rangs de sommets par nœud : prisme à quatre faces. */
const SIDES = 4;

/**
 * Bandes tournées vers la caméra : halo du zigzag et arcs, dans un seul maillage.
 * Chaque point porte sa tangente, la largeur et l'éclat.
 */
class Strips {
  readonly mesh: THREE.Mesh;
  private readonly position: THREE.BufferAttribute;
  private readonly tangent: THREE.BufferAttribute;
  private readonly shape: THREE.BufferAttribute;
  private vertex = 0;

  constructor(strips: number[]) {
    const points = strips.reduce((a, b) => a + b, 0);
    const attribute = (size: number) => {
      const a = new THREE.BufferAttribute(new Float32Array(points * 2 * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.position = attribute(3);
    this.tangent = attribute(3);
    this.shape = attribute(3);
    const index: number[] = [];
    let v = 0;
    for (const n of strips) {
      for (let i = 0; i < n - 1; i++, v += 2) index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
      v += 2;
    }
    const geometry = new THREE.BufferGeometry()
      .setAttribute('position', this.position)
      .setAttribute('along', this.tangent)
      .setAttribute('shape', this.shape)
      .setIndex(index);
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: { uCore: { value: hdr(core, 1.8) }, uColor: { value: hdr(color, 0.9) } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec3 along;
          attribute vec3 shape;
          varying vec2 vShape;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vec3 side = normalize(cross(mat3(modelViewMatrix) * along, mv.xyz) + 1e-6);
            mv.xyz += side * shape.x * shape.y;
            vShape = vec2(shape.x, shape.z);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uCore, uColor;
          varying vec2 vShape;
          void main() {
            float d = abs(vShape.x);
            float halo = pow(1.0 - d, 2.2);
            // vShape.y > 1 : bande avec un cœur blanc (arcs) ; sinon halo seul.
            float hot = smoothstep(0.34, 0.2, d) * step(1.0, vShape.y);
            gl_FragColor = vec4(mix(uColor * halo, uCore, hot) * fract(vShape.y), 1.0);
          }
        `,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  begin(): void {
    this.vertex = 0;
  }

  /** `level` : éclat dans [0, 1[ ; `cored` ajoute un cœur blanc. */
  point(p: THREE.Vector3, dir: THREE.Vector3, width: number, level: number, cored: boolean): void {
    const l = Math.min(0.99, Math.max(0, level)) + (cored ? 1 : 0);
    for (const side of [-1, 1]) {
      this.position.setXYZ(this.vertex, p.x, p.y, p.z);
      this.tangent.setXYZ(this.vertex, dir.x, dir.y, dir.z);
      this.shape.setXYZ(this.vertex++, side, width, l);
    }
  }

  end(): void {
    this.position.needsUpdate = this.tangent.needsUpdate = this.shape.needsUpdate = true;
  }
}

const vectors = (n: number) => Array.from({ length: n }, () => new THREE.Vector3());

export function createLightningBolt(): Weapon {
  const root = new THREE.Group();

  const bodyPosition = new THREE.BufferAttribute(new Float32Array(N * SIDES * 3), 3);
  bodyPosition.setUsage(THREE.DynamicDrawUsage);
  const index: number[] = [];
  for (let i = 0; i < N - 1; i++)
    for (let s = 0; s < SIDES; s++) {
      const a = i * SIDES + s;
      const b = i * SIDES + ((s + 1) % SIDES);
      index.push(a, b, a + SIDES, a + SIDES, b, b + SIDES);
    }
  const bodyMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uCore: { value: hdr('#f0e6ff', 1.2) },
      uColor: { value: hdr('#8a5cff', 1.9) },
      uHeat: { value: 0 },
    },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vView;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uCore, uColor;
      uniform float uHeat;
      varying vec3 vView;
      void main() {
        vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
        float facet = clamp(abs(n.y) * 1.3 - 0.15, 0.0, 1.0);
        gl_FragColor = vec4(mix(uCore, uColor, facet * (1.0 - uHeat * 0.5)), 1.0);
      }
    `,
  });
  const body = new THREE.Mesh(
    new THREE.BufferGeometry().setAttribute('position', bodyPosition).setIndex(index),
    bodyMaterial,
  );
  body.frustumCulled = false;

  const strips = new Strips([N, ...Array<number>(ARCS).fill(ARC_POINTS)]);
  root.add(body, strips.mesh);

  const nodes = vectors(N);
  const targets = vectors(N);
  const arcs = Array.from({ length: ARCS }, () => ({
    points: vectors(ARC_POINTS),
    age: 1,
    life: 0.1,
  }));
  const dir = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const phase = { charge: 0, burst: 0 };
  let nextJitter = 0;

  /** Nouvel arc entre deux points du zigzag, ou qui s'échappe dans l'air. */
  const spawnArc = (arc: (typeof arcs)[number], energy: number, reach: number) => {
    const from = Math.floor(Math.random() * N * reach);
    const jump = 1 + Math.floor(Math.random() * 3);
    a.copy(nodes[from]);
    if (Math.random() < 0.55 && from + jump < N * reach) b.copy(nodes[from + jump]);
    else
      b.randomDirection()
        .multiplyScalar(0.16 + Math.random() * 0.2 + energy * 0.25)
        .add(a);
    const bow = 0.05 + Math.random() * 0.08;
    dir.randomDirection();
    arc.points.forEach((p, i) => {
      const k = i / (ARC_POINTS - 1);
      const middle = Math.sin(k * Math.PI);
      p.lerpVectors(a, b, k).addScaledVector(dir, middle * bow);
      p.x += (Math.random() - 0.5) * 0.08 * middle;
      p.y += (Math.random() - 0.5) * 0.08 * middle;
      p.z += (Math.random() - 0.5) * 0.08 * middle;
    });
    arc.age = 0;
    arc.life = 0.07 + Math.random() * 0.13;
  };

  return {
    root,
    update({ summon, cast, visible, time, dt }) {
      root.visible = visible;
      castPhase('lightning', cast, phase);
      const energy = Math.max(phase.charge, phase.burst);
      bodyMaterial.uniforms.uHeat.value = energy;

      // Le tracé change par à-coups ; les nœuds rejoignent vite leur nouvelle place.
      if (time > nextJitter || nextJitter - time > 1) {
        nextJitter = time + 0.07;
        const wild = 0.018 + energy * 0.03 + (1 - summon) * 0.12;
        targets.forEach((t, i) => {
          t.set(0, NODES[i][0], NODES[i][1]);
          // La prise en main reste calme.
          const free = i === 3 ? 0.15 : 1;
          t.x += (Math.random() - 0.5) * 2 * wild * free;
          t.y += (Math.random() - 0.5) * 2 * wild * free;
          t.z += (Math.random() - 0.5) * wild * free;
        });
      }
      const follow = 1 - Math.exp(-40 * dt);
      nodes.forEach((n, i) => n.lerp(targets[i], follow));

      strips.begin();
      for (let i = 0; i < N; i++) {
        // Segment par segment, de la main vers les deux extrémités.
        const order = Math.abs(i - 3) / 5;
        const show = smooth((summon * 1.25 - order * 0.85 - 0.1) / 0.18);
        const pulse = 1 + 0.12 * Math.sin(time * 13 - i) + phase.charge * 0.5 - phase.burst * 0.35;
        const w = NODES[i][2] * show * pulse;
        dir.subVectors(nodes[Math.min(N - 1, i + 1)], nodes[Math.max(0, i - 1)]).normalize();
        for (let s = 0; s < SIDES; s++) {
          const angle = (s / SIDES) * Math.PI * 2;
          bodyPosition.setXYZ(
            i * SIDES + s,
            nodes[i].x + Math.cos(angle) * w * 0.7,
            nodes[i].y + Math.sin(angle) * w * 1.25 * Math.abs(dir.z),
            nodes[i].z - Math.sin(angle) * w * 1.25 * dir.y,
          );
        }
        strips.point(nodes[i], dir, 0.05 + w * 3.2, show * (0.42 + energy * 0.25), false);
      }
      bodyPosition.needsUpdate = true;

      arcs.forEach((arc, i) => {
        arc.age += dt;
        // Au repos, seule une partie des arcs est active ; tous pendant un sort.
        const active = summon < 1 || energy > 0.05 || i < 4;
        if (arc.age > arc.life + rand(i) * 0.08 && active)
          spawnArc(arc, energy + (1 - summon) * 0.8, clamp01(0.4 + summon * 0.6));
        const k = clamp01(1 - arc.age / arc.life);
        arc.points.forEach((p, j) => {
          dir
            .subVectors(arc.points[Math.min(ARC_POINTS - 1, j + 1)], arc.points[Math.max(0, j - 1)])
            .normalize();
          const taper = 1 - (j / (ARC_POINTS - 1)) * 0.75;
          strips.point(
            p,
            dir,
            0.022 * taper * (1 + energy * 0.5),
            k > 0 ? 0.35 + k * 0.6 : 0,
            true,
          );
        });
      });
      strips.end();
    },
    dispose: () => disposeGroup(root),
  };
}
