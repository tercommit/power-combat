/** Éclats solides qui retombent et rebondissent (glace, roche). */
import * as THREE from 'three';
import { rand } from './shared';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

interface Shard {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  axis: THREE.Vector3;
  spin: number;
  angle: number;
  size: number;
  life: number;
}

export class Shards {
  readonly mesh: THREE.InstancedMesh;
  private readonly shards: Shard[];
  private cursor = 0;
  private alive = false;

  constructor(
    count: number,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    private readonly stretch: number,
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shards = Array.from({ length: count }, (_, i) => {
      this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
      return {
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        axis: new THREE.Vector3(0, 1, 0),
        spin: 0,
        angle: 0,
        size: 1,
        life: 0,
      };
    });
  }

  reset(): void {
    for (const s of this.shards) s.life = Math.min(s.life, 1e-3);
  }

  /** Projette `n` éclats de taille `size` depuis un point entouré d'un rayon `spread`. */
  burst(p: THREE.Vector3Like, n: number, speed: number, up: number, size: number, spread = 0.2) {
    for (let i = 0; i < n; i++) {
      const s = this.shards[this.cursor];
      this.cursor = (this.cursor + 1) % this.shards.length;
      s.vel.randomDirection();
      s.pos.copy(p).addScaledVector(s.vel, spread * Math.random());
      s.pos.y = Math.max(0.06, s.pos.y);
      s.vel.multiplyScalar(speed * rand(0.4, 1.2));
      s.vel.y = Math.abs(s.vel.y) * 0.6 + up * rand(0.5, 1.2);
      s.axis.randomDirection();
      s.spin = rand(-14, 14);
      s.angle = rand(0, 6);
      s.size = size * rand(0.4, 1.3);
      s.life = rand(0.7, 1.5);
    }
    this.alive = true;
  }

  update(dt: number): void {
    this.mesh.visible = this.alive;
    if (!this.alive) return;
    this.alive = false;
    for (let i = 0; i < this.shards.length; i++) {
      const s = this.shards[i];
      if (s.life <= 0) continue;
      this.alive = true;
      s.life -= dt;
      s.vel.y -= 12 * dt;
      s.pos.addScaledVector(s.vel, dt);
      const floor = s.size * 0.35;
      if (s.pos.y < floor) {
        s.pos.y = floor;
        s.vel.y *= -0.32;
        s.vel.x *= 0.6;
        s.vel.z *= 0.6;
        s.spin *= 0.5;
      }
      s.angle += s.spin * dt;
      const size = Math.max(0, s.size * Math.min(1, s.life * 4));
      _s.set(size, size * this.stretch, size);
      this.mesh.setMatrixAt(i, _m.compose(s.pos, _q.setFromAxisAngle(s.axis, s.angle), _s));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
