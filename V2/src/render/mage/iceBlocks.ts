/** Bloc de cristal translucide autour d'un mage gelé, et ses éclats au dégel. */
import * as THREE from 'three';
import { createRandom } from '../arena/geometry';
import { NOISE } from '../arena/glsl';

const CHIPS = 20;
const _matrix = new THREE.Matrix4();
const _scale = new THREE.Vector3();
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/** Cristaux à facettes ; aEdge = coordonnées barycentriques, diagonales masquées. */
class FacetBuilder {
  private readonly position: number[] = [];
  private readonly edge: number[] = [];

  private triangle(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, hide: number): void {
    [a, b, c].forEach((p, i) => {
      this.position.push(p.x, p.y, p.z);
      for (let k = 0; k < 3; k++) this.edge.push((i === k ? 1 : 0) + (k === hide ? 1 : 0));
    });
  }

  /** Prisme irrégulier : profil [rayon, hauteur], la dernière entrée est la pointe. */
  prism(profile: [number, number][], sides: number, matrix: THREE.Matrix4, seed: number): this {
    const random = createRandom(seed);
    const wobble = Array.from({ length: sides }, () => [random(-0.2, 0.2), random(0.88, 1.1)]);
    const rings = profile.slice(0, -1).map(([r, y], ring) =>
      wobble.map(([da, k], i) => {
        const a = ((i + da) / sides) * Math.PI * 2;
        const top = ring === profile.length - 2 ? random(-0.12, 0.12) : 0;
        return new THREE.Vector3(Math.sin(a) * r * k, y + top, Math.cos(a) * r * k).applyMatrix4(
          matrix,
        );
      }),
    );
    const [offset, height] = profile[profile.length - 1];
    const tip = new THREE.Vector3(offset, height, 0).applyMatrix4(matrix);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      for (let ring = 0; ring + 1 < rings.length; ring++) {
        const [a, b] = [rings[ring][i], rings[ring][j]];
        const [d, c] = [rings[ring + 1][i], rings[ring + 1][j]];
        this.triangle(a, b, c, 1);
        this.triangle(a, c, d, 2);
      }
      const last = rings[rings.length - 1];
      this.triangle(last[i], last[j], tip, -1);
    }
    return this;
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('aEdge', new THREE.Float32BufferAttribute(this.edge, 3));
    geometry.computeVertexNormals();
    return geometry;
  }
}

const VERTEX = /* glsl */ `
attribute vec3 aEdge;
attribute vec2 aState; // opacité, fissures
varying vec3 vEdge;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vView;
varying vec2 vState;
void main() {
  vEdge = aEdge;
  vLocal = position;
  vState = aState;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vNormal = mat3(modelViewMatrix) * mat3(instanceMatrix) * normal;
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */ `
varying vec3 vEdge;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vView;
varying vec2 vState;
${NOISE}
void main() {
  vec3 n = normalize(vNormal);
  float facing = min(1.0, abs(dot(n, normalize(vView))));
  float rim = pow(1.0 - facing, 2.0);
  float shine = pow(max(dot(n, normalize(vec3(-0.35, 0.75, 0.55))), 0.0), 6.0);
  // Arêtes nettes, plus un léger halo vers l'intérieur.
  // Avec le MSAA, la valeur peut déborder du triangle : on la borne.
  float e = max(0.0, min(vEdge.x, min(vEdge.y, vEdge.z)));
  float px = max(fwidth(e), 1e-4);
  float edge = 1.0 - smoothstep(px * 0.8, px * 2.2, e);
  float inner = exp(-e * 14.0);
  // Voiles laiteux figés dans la glace.
  float veil = smoothstep(0.45, 0.8, noise3(vLocal * vec3(3.0, 1.7, 3.0)));
  float crackField = abs(noise3(vLocal * 5.0) - 0.5) + abs(noise3(vLocal * 11.0) - 0.5) * 0.35;
  float crack = smoothstep(0.13, 0.06, crackField) * vState.y;
  vec3 color = mix(vec3(0.05, 0.22, 0.5), vec3(0.3, 0.58, 0.82), rim * 0.8 + veil * 0.4);
  color += vec3(0.25, 0.38, 0.5) * shine;
  color += vec3(0.45, 0.75, 0.95) * edge * 0.4 + vec3(0.06, 0.16, 0.26) * inner;
  color = mix(color, vec3(1.0, 1.25, 1.4), crack);
  float facet = 0.5 + 0.5 * dot(n, normalize(vec3(-0.6, 0.5, 0.4)));
  color = mix(color * 0.65, color * 1.25, facet);
  float alpha = 0.2 + facet * 0.16 + rim * 0.4 + veil * 0.12 + shine * 0.3 + inner * 0.15;
  gl_FragColor = vec4(color, clamp(max(alpha, max(edge * 0.6, crack * 0.95)), 0.0, 1.0) * vState.x);
}`;

interface Chip {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  spin: THREE.Euler;
  life: number;
  size: number;
}

export class IceBlock {
  private readonly mesh: THREE.InstancedMesh;
  private readonly state: THREE.InstancedBufferAttribute;
  private readonly chipMesh: THREE.InstancedMesh;
  private readonly chipState: THREE.InstancedBufferAttribute;
  private readonly chips: Chip[];
  private readonly object = new THREE.Object3D();
  private readonly random = createRandom(9);
  private cursor = 0;
  private shown = false;

  constructor(parent: THREE.Object3D) {
    const o = new THREE.Object3D();
    const place = (x: number, z: number, lean: number, a: number) => {
      o.position.set(x, 0, z);
      o.rotation.set(0, a, 0);
      o.rotateX(lean);
      o.updateMatrix();
      return o.matrix;
    };
    const block = new FacetBuilder().prism(
      [
        [0.56, 0],
        [0.68, 0.5],
        [0.66, 1.35],
        [0.4, 1.92],
        [0.08, 2.2],
      ],
      7,
      place(0, 0, 0, 0),
      4,
    );
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const h = 0.55 + ((i * 7) % 5) * 0.13;
      block.prism(
        [
          [0.13, 0],
          [0.17, h * 0.3],
          [0.14, h * 0.75],
          [0, h],
        ],
        5,
        place(Math.sin(a) * 0.62, Math.cos(a) * 0.62, 0.4, a),
        i,
      );
    }
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
    });
    const create = (geometry: THREE.BufferGeometry, n: number) => {
      const state = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
      state.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('aState', state);
      const mesh = new THREE.InstancedMesh(geometry, material, n);
      for (let i = 0; i < n; i++) mesh.setMatrixAt(i, HIDDEN);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      mesh.visible = false;
      parent.add(mesh);
      return { mesh, state };
    };
    ({ mesh: this.mesh, state: this.state } = create(block.build(), 1));
    const chip = new FacetBuilder().prism(
      [
        [0.02, -0.12],
        [0.08, -0.02],
        [0.05, 0.06],
        [0, 0.16],
      ],
      4,
      place(0, 0, 0, 0),
      1,
    );
    ({ mesh: this.chipMesh, state: this.chipState } = create(chip.build(), CHIPS));
    this.chips = Array.from({ length: CHIPS }, () => ({
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      spin: new THREE.Euler(),
      life: 0,
      size: 1,
    }));
  }

  /** `grow` : 0 à 1 à la prise ; `cracks` : 0 à 1 avant la rupture. */
  set(root: THREE.Matrix4 | null, grow: number, cracks: number): void {
    this.shown = root !== null;
    if (!root) {
      this.mesh.setMatrixAt(0, HIDDEN);
      return;
    }
    const k = 1 - (1 - grow) ** 3;
    _matrix.copy(root).scale(_scale.set(0.7 + 0.5 * k, 1.04 * k, 0.7 + 0.5 * k));
    this.mesh.setMatrixAt(0, _matrix);
    this.state.setXY(0, 1, cracks);
  }

  reset(): void {
    this.shown = false;
    for (const chip of this.chips) chip.life = 0;
  }

  /** Le bloc cède : quelques éclats retombent. */
  break(at: { x: number; y: number; z: number }): void {
    const { random } = this;
    for (let i = 0; i < 14; i++) {
      const chip = this.chips[this.cursor++ % CHIPS];
      const a = random(0, Math.PI * 2);
      chip.pos.set(at.x + Math.sin(a) * 0.5, at.y + random(0.2, 1.9), at.z + Math.cos(a) * 0.5);
      chip.vel.set(
        Math.sin(a) * random(0.8, 2.2),
        random(0.6, 2.6),
        Math.cos(a) * random(0.8, 2.2),
      );
      chip.spin.set(random(0, 6), random(0, 6), 0);
      chip.size = random(0.8, 2);
      chip.life = random(0.6, 1);
    }
  }

  /** `all` : tout dessiner, pour compiler les shaders. */
  update(dt: number, all: boolean): void {
    let flying = false;
    this.chips.forEach((chip, i) => {
      if (chip.life <= 0) {
        this.chipMesh.setMatrixAt(i, HIDDEN);
        return;
      }
      flying = true;
      chip.life -= dt;
      chip.vel.y -= 9 * dt;
      chip.pos.addScaledVector(chip.vel, dt);
      if (chip.pos.y < 0.06) {
        chip.pos.y = 0.06;
        chip.vel.multiplyScalar(0.4).setY(0);
      } else {
        chip.spin.x += dt * 7;
        chip.spin.y += dt * 4;
      }
      this.object.position.copy(chip.pos);
      this.object.rotation.copy(chip.spin);
      this.object.scale.setScalar(chip.size * Math.min(1, Math.max(0, chip.life) * 4));
      this.object.updateMatrix();
      this.chipMesh.setMatrixAt(i, this.object.matrix);
      this.chipState.setXY(i, 1, 0);
    });
    this.chipMesh.visible = flying || all;
    if (flying) this.chipMesh.instanceMatrix.needsUpdate = this.chipState.needsUpdate = true;
    this.mesh.visible = this.shown || all;
    if (this.shown) this.mesh.instanceMatrix.needsUpdate = this.state.needsUpdate = true;
  }
}
