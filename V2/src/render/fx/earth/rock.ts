/** Jet de rocher : arraché du sol pendant le geste, puis lancé avec ses gravats. */
import * as THREE from 'three';
import { SPELLS } from '../../../sim/spells';
import type { Mage, SimEvent, World } from '../../../sim/world';
import type { Fx } from '../context';
import { Mark } from '../decals';
import { COLOR, clamp01, easeOutBack, fxTime, rand, smooth } from '../shared';
import { EARTH_DUST, EARTH_MOTE, EARTH_SPARK } from './styles';
import type { Stones } from './stone';

const SIZE = 0.8;
const PEBBLES = 6;

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _v = new THREE.Vector3();
const _axis = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

export class Rocks {
  private emission = 0;

  constructor(
    private readonly fx: Fx,
    private readonly stones: Stones,
  ) {}

  handle(e: SimEvent, w: World): void {
    const { particles, decals, rocks } = this.fx;
    if (e.type === 'windup' && e.spell === 'rock') {
      const p = groundPoint(w.mages[e.mage], _p);
      particles.ring(p, EARTH_DUST, 8, 0.25, 1.4, 0.7, 0.1);
      particles.burst(p, EARTH_SPARK, 10, 1.6, 3, 0.2);
      decals.add(p.x, p.z, Mark.Scorch, 0.9, 2.5, COLOR.earth);
      rocks.burst(p, 5, 1.2, 3, 0.09);
    } else if (e.type === 'cast' && e.spell === 'rock') {
      particles.ring(w.mages[e.mage].pos, EARTH_DUST, 7, 0.3, 2.2, 0.3, 0.1);
    } else if ((e.type === 'hit' || e.type === 'impact') && e.spell === 'rock') {
      // Le rocher vole en éclats, en plus de l'impact commun.
      rocks.burst(e.pos, 9, 3.4, 2.6, 0.24, 0.25);
      particles.ring(e.pos, EARTH_DUST, 6, 0.5, 3.2, 0.3, 0.15);
    }
  }

  update(w: World, dt: number): void {
    const t = fxTime.value;
    for (const m of w.mages) {
      if (m.cast?.spell !== 'rock' || m.cast.released) continue;
      const k = clamp01(m.cast.time / SPELLS.rock.windup);
      groundPoint(m, _p).y = -0.3;
      _v.copy(this.fx.hand(m.id, 'both'));
      _v.x += Math.sin(m.yaw) * 0.35;
      _v.z += Math.cos(m.yaw) * 0.35;
      _p.lerp(_v, smooth(0, 1, k));
      this.draw(m.id, _p, SIZE * (0.45 + 0.55 * easeOutBack(k)), t * 5, 0.4 + k, 0.62);
    }

    this.emission += dt * 60;
    const puffs = Math.floor(this.emission);
    this.emission -= puffs;
    for (const r of w.projectiles) {
      if (r.spell !== 'rock') continue;
      _p.copy(r.pos as THREE.Vector3);
      _axis.set(r.vel.z, 0, -r.vel.x).normalize();
      // Renvoyé, il est chauffé à blanc.
      const heat = r.bounces > 0 ? 2.4 : 1;
      this.draw(r.id, _p, SIZE, r.age * 11, heat, 0.42 + Math.min(0.25, r.age));
      const { particles, lights } = this.fx;
      lights.add(_p, COLOR.earth, 5 * heat, 0, 6);
      for (let i = 0; i < puffs; i++) {
        const back = Math.random() * dt;
        const x = r.pos.x - r.vel.x * back;
        const y = r.pos.y - r.vel.y * back;
        const z = r.pos.z - r.vel.z * back;
        const j = () => rand(-0.9, 0.9);
        const style = i % 2 ? EARTH_DUST : Math.random() < 0.5 ? EARTH_SPARK : EARTH_MOTE;
        particles.emit(
          x + j() * 0.2,
          y + j() * 0.2,
          z + j() * 0.2,
          r.vel.x * 0.12 + j(),
          j() + 0.3,
          r.vel.z * 0.12 + j(),
          style,
          0,
          style === EARTH_DUST ? 0.75 : 1,
        );
      }
    }
  }

  /** Le rocher et sa ceinture de cailloux. */
  private draw(
    id: number,
    p: THREE.Vector3,
    size: number,
    spin: number,
    heat: number,
    orbit: number,
  ): void {
    const { boulders } = this.stones;
    if (_axis.lengthSq() < 0.5) _axis.copy(X);
    boulders.add(p, _q.setFromAxisAngle(_axis, spin), _s.setScalar(size), heat, 0.35);
    for (let i = 0; i < PEBBLES; i++) {
      const a = fxTime.value * (5 + (i % 3)) + i * 2.1 + id;
      const r = orbit * (0.9 + 0.3 * Math.sin(i * 4.7));
      const tilt = Math.sin(i * 2.7) * 0.9;
      _v.set(Math.cos(a) * r, Math.sin(a) * r * tilt, Math.sin(a) * r * (1 - tilt * 0.4)).add(p);
      _s.setScalar(size * (0.12 + 0.05 * (i % 3)));
      boulders.add(_v, _q.setFromAxisAngle(UP, a * 2), _s, heat * 0.8, 0);
    }
  }
}

/** Endroit du sol d'où le rocher est arraché. */
function groundPoint(m: Mage, out: THREE.Vector3): THREE.Vector3 {
  return out.set(m.pos.x + Math.sin(m.yaw) * 0.85, 0.05, m.pos.z + Math.cos(m.yaw) * 0.85);
}
