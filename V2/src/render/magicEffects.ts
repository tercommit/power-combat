import * as THREE from 'three';
import { ELEMENTS } from '../sim/elements';
import {
  FISSURE_LENGTH,
  ICE_RADIUS,
  type SimEvent,
  TORNADO_RADIUS,
  type World,
} from '../sim/world';

const POOL_SIZE = 260;
const GRAVITY = -7;
const _color = new THREE.Color();
const _matrix = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _axis = new THREE.Vector3(0.6, 0.8, 0).normalize();

interface Wave {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  age: number;
  life: number;
  from: number;
  to: number;
}

/** Tous les effets de sorts (version provisoire : éclats et anneaux). */
export class MagicEffects {
  readonly shake = new THREE.Vector3();
  private shakeAmount = 0;
  private cursor = 0;
  private waves: Wave[] = [];
  private readonly shards = Array.from({ length: POOL_SIZE }, () => ({
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    life: 0,
    maxLife: 1,
    size: 1,
  }));
  private readonly mesh = new THREE.InstancedMesh(
    new THREE.TetrahedronGeometry(0.06),
    new THREE.MeshBasicMaterial(),
    POOL_SIZE,
  );

  constructor(private readonly scene: THREE.Scene) {
    this.mesh.frustumCulled = false;
    for (let i = 0; i < POOL_SIZE; i++) this.mesh.setColorAt(i, _color);
    scene.add(this.mesh);
  }

  /** `hand` : position monde de la main droite au moment de l'événement. */
  handle(e: SimEvent, w: World, hand: THREE.Vector3): void {
    const color = 'element' in e ? ELEMENTS[e.element].color : '#ffffff';
    if (e.type === 'summon') this.wave(w.player.pos, color, 0.2, 1.4, 0.7);
    else if (e.type === 'cast' || e.type === 'dismiss') this.burst(hand, color, 14, 2);
    else if (e.type === 'hit') this.burst(e.pos, color, e.dot ? 3 : 14, 3.5);
    else if (e.type === 'iceBurst') this.wave(e.pos, ELEMENTS.ice.color, 0.2, ICE_RADIUS, 0.5);
    else if (e.type === 'bolt')
      for (const p of e.points) this.burst(p, ELEMENTS.lightning.color, 12, 3);
    else if (e.type === 'fissure')
      this.wave(e.pos, ELEMENTS.earth.color, 0.3, FISSURE_LENGTH / 2, 0.5);
    else if (e.type === 'combo') this.wave(e.pos, '#ffffff', 0.3, TORNADO_RADIUS, 0.4, true);
  }

  private burst(
    pos: THREE.Vector3Like,
    color: string,
    count: number,
    speed: number,
    size = 1,
  ): void {
    for (let i = 0; i < count; i++) {
      const s = this.shards[this.cursor];
      s.pos.copy(pos);
      s.vel.randomDirection().multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      s.vel.y += speed * 0.3;
      s.maxLife = s.life = 0.25 + Math.random() * 0.35;
      s.size = size * (0.6 + Math.random() * 0.8);
      this.mesh.setColorAt(this.cursor, _color.set(color));
      this.cursor = (this.cursor + 1) % POOL_SIZE;
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  /** Anneau au sol, ou sphère si `ball`, qui passe du rayon `from` à `to`. */
  wave(
    pos: THREE.Vector3Like,
    color: string,
    from: number,
    to: number,
    life: number,
    ball = false,
  ) {
    const geometry = ball
      ? new THREE.IcosahedronGeometry(1, 1)
      : new THREE.RingGeometry(0.82, 1, 32).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(pos);
    mesh.scale.setScalar(from);
    this.scene.add(mesh);
    this.waves.push({ mesh, age: 0, life, from, to });
  }

  /** À appeler à chaque image, après la pose du personnage. */
  update(_w: World, _hand: THREE.Vector3, dt: number): void {
    this.shards.forEach((s, i) => {
      s.life = Math.max(0, s.life - dt);
      s.vel.y += GRAVITY * dt;
      s.pos.addScaledVector(s.vel, dt);
      _q.setFromAxisAngle(_axis, s.life * 14 + i);
      _scale.setScalar((s.life / s.maxLife) * s.size);
      this.mesh.setMatrixAt(i, _matrix.compose(s.pos, _q, _scale));
    });
    this.mesh.instanceMatrix.needsUpdate = true;

    this.waves = this.waves.filter((w) => {
      w.age += dt;
      const k = Math.min(1, w.age / w.life);
      w.mesh.scale.setScalar(w.from + (w.to - w.from) * (1 - (1 - k) ** 3));
      w.mesh.material.opacity = (1 - k) * 0.8;
      if (k < 1) return true;
      this.scene.remove(w.mesh);
      w.mesh.geometry.dispose();
      w.mesh.material.dispose();
      return false;
    });

    this.shakeAmount *= Math.exp(-9 * dt);
    this.shake.randomDirection().multiplyScalar(this.shakeAmount);
  }
}
