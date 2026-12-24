/** Ruines en bordure : arches, colonnes brisées, monolithes gravés, gravats, rochers flottants. */
import * as THREE from 'three';
import { ELEMENTS, ELEMENT_ORDER } from '../../sim/elements';
import { ARENA_RADIUS } from '../../sim/world';
import { Builder, createRandom, facingCenter, roughen } from './geometry';
import { NOISE, RUNES } from './glsl';

const STONE = ['#8b91a6', '#7a8299', '#959aad', '#6f7890'];
const MOSS = '#5d7a68';
const FIFTH = (Math.PI * 2) / 5;
/** Angle du monolithe de l'élément i (les voies du sigle y mènent). */
export const monolithAngle = (i: number) => (i + 0.5) * FIFTH;
export const MONOLITH_RADIUS = 24.6;

const random = createRandom(23);
const block = (seed: number) => roughen(new THREE.BoxGeometry(1, 1, 1, 2, 2, 2), 0.035, seed);
const stone = () => STONE[Math.floor(random(0, STONE.length))];

/** Pilier de blocs empilés jusqu'à la hauteur h. */
function pillar(b: Builder, parent: THREE.Matrix4, x: number, h: number, w: number) {
  b.add(block(x), stone(), { at: [x, 0.2, 0], scale: [w * 1.5, 0.5, w * 1.5] }, parent);
  let y = 0.45;
  while (y < h) {
    const size = Math.min(random(0.6, 0.95), Math.max(h - y, 0.35));
    b.add(
      block(y + x),
      stone(),
      {
        at: [x + random(-0.03, 0.03), y + size / 2, random(-0.03, 0.03)],
        rotation: [0, random(-0.05, 0.05), 0],
        scale: [w * random(0.96, 1.04), size * 0.98, w],
      },
      parent,
      random(0.85, 1.05),
    );
    y += size;
  }
}

/** Arche en plein cintre ; `keep` dit quels claveaux tiennent encore. */
function arch(b: Builder, parent: THREE.Matrix4, span: number, h: number, keep: number[]) {
  const w = 1.15;
  const half = span / 2;
  pillar(b, parent, -half, keep.includes(0) ? h : h * 0.55, w);
  pillar(b, parent, half, keep.includes(10) ? h : h * 0.4, w);
  if (keep.includes(0))
    b.add(block(1), stone(), { at: [-half, h + 0.15, 0], scale: [1.55, 0.32, 1.5] }, parent);
  if (keep.includes(10))
    b.add(block(2), stone(), { at: [half, h + 0.15, 0], scale: [1.55, 0.32, 1.5] }, parent);
  for (const i of keep) {
    const a = Math.PI - (i / 10) * Math.PI;
    const key = i === 5;
    b.add(
      block(i),
      stone(),
      {
        at: [Math.cos(a) * half, h + 0.3 + Math.sin(a) * half, 0],
        rotation: [0, 0, a],
        scale: [key ? 1.45 : 1.1, (Math.PI / 10) * half * 1.06, key ? 1.35 : 1.05],
      },
      parent,
      random(0.88, 1.05),
    );
  }
}

const shaft = (seed: number) =>
  roughen(new THREE.CylinderGeometry(0.5, 0.52, 1, 10, 2), 0.02, seed);

function column(b: Builder, parent: THREE.Matrix4, h: number, whole: boolean) {
  b.add(block(5), stone(), { at: [0, 0.15, 0], scale: [1.6, 0.4, 1.6] }, parent);
  let y = 0.35;
  for (let i = 0; y < h; i++) {
    const size = random(0.9, 1.2);
    b.add(
      shaft(i + h),
      stone(),
      {
        at: [random(-0.04, 0.04), y + size / 2, random(-0.04, 0.04)],
        rotation: [0, random(0, 3), 0],
        scale: [1.05 - y * 0.02, size * 0.98, 1.05 - y * 0.02],
      },
      parent,
      random(0.85, 1.05),
    );
    y += size;
  }
  if (whole) {
    b.add(block(8), stone(), { at: [0, y + 0.15, 0], scale: [1.35, 0.3, 1.35] }, parent);
    b.add(block(9), stone(), { at: [0, y + 0.42, 0], scale: [1.7, 0.28, 1.7] }, parent);
  } else {
    // Cassure en biseau.
    b.add(
      roughen(new THREE.ConeGeometry(0.5, 0.7, 7), 0.09, h),
      stone(),
      { at: [0.08, y + 0.2, 0], rotation: [0, h, 0.35] },
      parent,
    );
  }
}

function fallenColumn(b: Builder, a: number, r: number, turn: number) {
  const parent = facingCenter(a, r, 0, turn);
  for (let i = 0; i < 4; i++)
    b.add(
      shaft(i + a),
      stone(),
      {
        at: [i * 1.25 - 2 + random(-0.05, 0.05), 0.42, random(-0.15, 0.15)],
        rotation: [random(0, 3), 0, Math.PI / 2 + random(-0.08, 0.08)],
        scale: [0.95, 1.05, 0.95],
      },
      parent,
    );
}

/** Rune lumineuse plaquée sur la pierre. */
function createGlyphs(): { mesh: THREE.Mesh; time: { value: number } } {
  const time = { value: 0 };
  const position: number[] = [];
  const uv: number[] = [];
  const tint: number[] = [];
  const v = new THREE.Vector3();
  const color = new THREE.Color();
  const addQuad = (m: THREE.Matrix4, y: number, z: number, w: number, h: number, seed: number) => {
    for (const [x, t] of [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ]) {
      v.set(x * w, y + t * h, z).applyMatrix4(m);
      position.push(v.x, v.y, v.z);
      uv.push(x, t, seed);
      tint.push(color.r, color.g, color.b);
    }
  };
  ELEMENT_ORDER.forEach((id, i) => {
    color.set(ELEMENTS[id].color);
    const m = facingCenter(monolithAngle(i), MONOLITH_RADIUS);
    // Le grand sceau reprend la rune du sol, puis une colonne de petites runes.
    addQuad(m, 4.35, 0.6, 1.15, 1.15, i * 7 + 3);
    for (let k = 0; k < 4; k++) addQuad(m, 3.2 - k * 0.62, 0.66, 0.5, 0.52, i * 11 + k + 40);
  });
  // Runes argentées sur l'arche principale.
  color.set('#6fa8ff');
  const gate = facingCenter(0, 26.5);
  for (let i = 1; i < 10; i++) {
    const a = Math.PI - (i / 10) * Math.PI;
    const m = gate
      .clone()
      .multiply(
        new THREE.Matrix4()
          .makeRotationZ(a - Math.PI / 2)
          .setPosition(Math.cos(a) * 3.6, 5.3 + Math.sin(a) * 3.6, 0),
      );
    addQuad(m, 0, i === 5 ? 0.71 : 0.57, 0.62, 0.66, i + 70);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: { uTime: time },
      vertexShader: /* glsl */ `
      attribute vec3 aUv;
      attribute vec3 color;
      varying vec3 vUv;
      varying vec3 vColor;
      void main() {
        vUv = aUv;
        vColor = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
      fragmentShader: /* glsl */ `
      varying vec3 vUv;
      varying vec3 vColor;
      uniform float uTime;
      ${NOISE}
      ${RUNES}
      void main() {
        float n = floor(vUv.z + 0.5);
        float d = rune(vUv.xy, n);
        float core = stroke(d, 0.05);
        float pulse = 0.75 + 0.25 * sin(uTime * 0.8 + n * 1.7);
        float edge = smoothstep(0.5, 0.3, max(abs(vUv.x), abs(vUv.y)));
        vec3 glow = vColor * (core * 2.1 + exp(-d * 13.0) * 0.4 * edge) + core * 0.25;
        gl_FragColor = vec4(glow * pulse, 1.0);
      }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  return { mesh, time };
}

export function createRuins(scene: THREE.Scene): (time: number) => void {
  const b = new Builder();

  // Cinq arches, de la mieux conservée (face au départ) aux plus ruinées.
  arch(b, facingCenter(0, 26.5), 7.2, 5, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  arch(b, facingCenter(FIFTH, 26.5), 6, 4.2, [0, 1, 2, 3, 10]);
  arch(b, facingCenter(FIFTH * 2, 26.5), 6.4, 4.6, [0, 1, 2, 3, 4, 5, 6, 8, 9, 10]);
  arch(b, facingCenter(FIFTH * 3, 26.5), 6, 4.4, [7, 8, 9, 10]);
  arch(b, facingCenter(FIFTH * 4, 26.5), 6.4, 4.6, [0, 1, 2, 8, 9, 10]);

  // Colonnes de part et d'autre, hauteurs variées.
  const heights = [5.4, 2.6, 3.8, 6, 1.4, 4.6, 5.6, 2.2, 3.2, 5];
  heights.forEach((h, i) => {
    const a = Math.floor((i + 1) / 2) * FIFTH + (i % 2 ? -1 : 1) * 0.29;
    column(b, facingCenter(a, 25.2 + (i % 3) * 0.5), h, h > 5);
  });
  fallenColumn(b, 0.95, 24.8, 0.5);
  fallenColumn(b, 2.2, 25, -0.3);
  fallenColumn(b, -2.75, 24.6, 0.2);

  // Monolithes : obélisques trapus sur une marche.
  ELEMENT_ORDER.forEach((_, i) => {
    const m = facingCenter(monolithAngle(i), MONOLITH_RADIUS);
    b.add(block(i), stone(), { at: [0, 0.15, 0], scale: [3, 0.4, 2.6] }, m);
    b.add(block(i + 9), stone(), { at: [0, 0.45, 0], scale: [2.3, 0.35, 2] }, m);
    const body = new THREE.CylinderGeometry(0.74, 1.02, 5, 4, 1);
    body.rotateY(Math.PI / 4);
    b.add(body, '#525b78', { at: [0, 3, 0], scale: [1.1, 1, 0.92] }, m);
    const tip = new THREE.ConeGeometry(0.76, 0.9, 4);
    tip.rotateY(Math.PI / 4);
    b.add(tip, '#6a7494', { at: [0, 5.95, 0], scale: [1.1, 1, 0.92] }, m);
  });

  // Margelle basse, ébréchée, juste après la limite de jeu.
  for (let i = 0; i < 64; i++) {
    if (random() < 0.24) continue;
    const m = facingCenter((i / 64) * Math.PI * 2, ARENA_RADIUS + 1.45);
    const h = random(0.22, 0.42);
    b.add(
      block(i),
      random() < 0.2 ? MOSS : stone(),
      {
        at: [0, h / 2 - 0.08, random(-0.06, 0.06)],
        rotation: [random(-0.05, 0.05), random(-0.06, 0.06), random(-0.05, 0.05)],
        scale: [random(1.7, 2.05), h, 0.75],
      },
      m,
      random(0.8, 1),
    );
  }
  // Gravats.
  for (let i = 0; i < 90; i++) {
    const a = random(0, Math.PI * 2);
    const r = random(22.6, 31);
    const s = random(0.15, 0.6);
    b.add(
      roughen(new THREE.IcosahedronGeometry(s, 0), s * 0.25, i),
      random() < 0.3 ? MOSS : stone(),
      {
        at: [Math.sin(a) * r, s * 0.3, Math.cos(a) * r],
        rotation: [random(0, 3), random(0, 3), 0],
        scale: [1, 0.7, 1],
      },
      undefined,
      0.85,
    );
  }
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.9,
  });
  const ruins = new THREE.Mesh(b.build(), material);
  ruins.castShadow = ruins.receiveShadow = true;
  scene.add(ruins);

  const glyphs = createGlyphs();
  scene.add(glyphs.mesh);

  // Rochers flottants : dessus plat et moussu, dessous en pointe.
  const rock = new Builder();
  const under = new THREE.CylinderGeometry(1, 0.22, 1.25, 8, 3);
  rock.add(roughen(under, 0.17, 3), '#79819a', { at: [0, -0.62, 0] });
  rock.add(roughen(new THREE.CylinderGeometry(0.82, 1.05, 0.34, 7), 0.07, 4), '#62806f', {
    at: [0, 0.1, 0],
  });
  const count = 16;
  const rocks = new THREE.InstancedMesh(rock.build(), material, count);
  rocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rocks.frustumCulled = false;
  const spots = Array.from({ length: count }, (_, i) => {
    const near = i % 3 === 0;
    const a = (i / count) * Math.PI * 2 + random(-0.12, 0.12) + 0.2;
    const r = near ? random(28, 33) : random(36, 55);
    return {
      a,
      r,
      y: near ? random(7, 10) : random(9, 21),
      s: near ? random(0.7, 1.3) : random(1.5, 3.4),
      phase: random(0, 6),
    };
  });
  scene.add(rocks);
  const o = new THREE.Object3D();
  return (time) => {
    glyphs.time.value = time;
    spots.forEach(({ a, r, y, s, phase }, i) => {
      o.position.set(
        Math.sin(a) * r,
        y + Math.sin(time * 0.35 + phase) * 0.35 * s,
        Math.cos(a) * r,
      );
      o.rotation.set(
        Math.sin(time * 0.2 + phase) * 0.08,
        phase + time * 0.03,
        Math.cos(time * 0.17 + phase) * 0.08,
      );
      o.scale.set(s, s * (1 + (i % 3) * 0.25), s);
      o.updateMatrix();
      rocks.setMatrixAt(i, o.matrix);
    });
    rocks.instanceMatrix.needsUpdate = true;
  };
}
