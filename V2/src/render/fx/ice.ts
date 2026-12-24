/** Glace : éclats, mur de cristal et armure de givre. */
import * as THREE from 'three';
import type { SimEvent, World } from '../../sim/world';
import type { Fx, FxModule } from './context';
import { Mark } from './decals';
import { CastSigils } from './fire/sigil';
import { crystalMaterial, spikeGeometry } from './ice/crystal';
import { CrystalSwarm } from './ice/swarm';
import { IceWalls } from './ice/walls';
import { COLOR, fxTime, rand } from './shared';

export { ICE_FLAKE, ICE_GLINT, ICE_MIST, crystalMaterial } from './ice/crystal';

/** Petites gerbes de cristal qui poussent là où un éclat s'est planté. */
const SPROUTS = 8;
const PER_SPROUT = 5;

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _dir = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class IceFx implements FxModule {
  readonly root = new THREE.Group();
  private readonly swarm: CrystalSwarm;
  private readonly walls: IceWalls;
  private readonly sigils: CastSigils;
  private readonly sprouts: THREE.InstancedMesh;
  private readonly births = new THREE.InstancedBufferAttribute(
    new Float32Array(SPROUTS * PER_SPROUT * 2),
    2,
  );
  private next = 0;
  private sproutsUntil = 0;

  constructor(private readonly fx: Fx) {
    this.swarm = new CrystalSwarm(fx);
    this.walls = new IceWalls(fx);
    this.sigils = new CastSigils('ice');
    this.sprouts = new THREE.InstancedMesh(
      spikeGeometry().setAttribute('aBirth', this.births),
      crystalMaterial(true),
      SPROUTS * PER_SPROUT,
    );
    this.root.add(this.swarm.root, this.walls.root, this.sigils.root, this.sprouts);
  }

  private sprout(p: THREE.Vector3Like): void {
    for (let i = 0; i < PER_SPROUT; i++) {
      const n = this.next * PER_SPROUT + i;
      const a = i * 2.4 + rand(0, 1);
      const tilt = i === 0 ? 0.1 : 0.7;
      _dir.set(Math.cos(a) * tilt, 1, Math.sin(a) * tilt).normalize();
      _q.setFromUnitVectors(UP, _dir);
      const h = i === 0 ? 0.5 : rand(0.22, 0.38);
      _p.set(p.x + Math.cos(a) * 0.1 * tilt, 0, p.z + Math.sin(a) * 0.1 * tilt);
      this.sprouts.setMatrixAt(n, _m.compose(_p, _q, _s.set(h * 0.32, h, h * 0.32)));
      this.births.setXY(n, fxTime.value + i * 0.02, 1.1);
    }
    this.next = (this.next + 1) % SPROUTS;
    this.sproutsUntil = fxTime.value + 1.3;
    this.sprouts.instanceMatrix.needsUpdate = this.births.needsUpdate = true;
    this.fx.decals.add(p.x, p.z, Mark.Frost, 0.6, 2.2, COLOR.ice);
  }

  handle(e: SimEvent): void {
    this.walls.handle(e);
    // Contre un mur, l'éclat se brise sans rien laisser au sol.
    if (e.type === 'impact' && e.spell === 'shards' && e.pos.y < 0.3) this.sprout(e.pos);
  }

  reset(): void {
    this.swarm.reset();
    this.walls.reset();
    this.sigils.reset();
    this.sproutsUntil = 0;
  }

  update(w: World, dt: number): void {
    this.swarm.update(w, dt);
    this.walls.update(w, dt);
    this.sigils.update(w, dt);
    this.sprouts.visible = fxTime.value < this.sproutsUntil;
  }
}
