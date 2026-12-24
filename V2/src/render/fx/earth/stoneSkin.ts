/** Peau de pierre : plaques qui montent du sol, se fixent autour du mage et s'effritent. */
import * as THREE from 'three';
import { BUFF_TIME, SPELLS } from '../../../sim/spells';
import type { Mage, World } from '../../../sim/world';
import type { Fx } from '../context';
import { Mark } from '../decals';
import { COLOR, clamp01, fxTime, rand, smooth } from '../shared';
import { EARTH_DUST, EARTH_MOTE, EARTH_SPARK } from './styles';
import type { Stones } from './stone';

/**
 * Angle autour du corps (0 = devant), hauteur, distance et taille. Les épaules suivent
 * le corps ; les plaques libres (dernier champ à 1) tournent lentement autour de lui.
 */
const PLATES: [number, number, number, number, 0 | 1][] = [
  [1.45, 1.5, 0.27, 0.3, 0],
  [-1.45, 1.5, 0.27, 0.3, 0],
  [0.32, 1.3, 0.27, 0.24, 0],
  [-0.32, 1.27, 0.27, 0.24, 0],
  [Math.PI, 1.28, 0.27, 0.32, 0],
  [0.55, 0.62, 0.3, 0.2, 0],
  [-0.55, 0.6, 0.3, 0.2, 0],
  [0, 0.95, 0.56, 0.2, 1],
  [1.05, 0.72, 0.6, 0.23, 1],
  [2.09, 1.05, 0.57, 0.18, 1],
  [3.14, 0.68, 0.6, 0.22, 1],
  [4.19, 0.98, 0.58, 0.2, 1],
  [5.24, 0.7, 0.6, 0.24, 1],
];
const CRUMBLE = 0.8;

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

class SkinView {
  /** 0 = plaques au sol, 1 = en place. */
  private worn = 0;
  private before = 0;
  private fall = 1;
  private hit = 0;

  constructor(
    private readonly fx: Fx,
    private readonly stones: Stones,
  ) {}

  clear(): void {
    this.worn = this.before = 0;
    this.fall = 1;
  }

  update(m: Mage, dt: number): void {
    const { cast } = m;
    const preparing = cast?.spell === 'stoneSkin' && !cast.released;
    const active = m.stoneSkin > 0 && m.hp > 0;
    if (preparing && !active) {
      this.worn = 0.62 * clamp01(cast.time / SPELLS.stoneSkin.windup);
      this.fall = 0;
    } else if (active) {
      if (m.stoneSkin > this.before) this.lock(m);
      this.worn = Math.min(1, this.worn + dt * 6);
      this.fall = 0;
      this.hit = m.sinceHit < 0.3 ? 1 : Math.max(0, this.hit - dt * 4);
    } else if (this.fall < 1) {
      if (this.fall === 0) this.crumble(m);
      this.fall = Math.min(1, this.fall + dt / 0.5);
    }
    this.before = m.stoneSkin;
    if (this.fall >= 1) {
      this.worn = 0;
      return;
    }

    // Les veines pâlissent et les plaques tremblent avant de lâcher.
    const ending = active ? 1 - smooth(0, CRUMBLE, m.stoneSkin) : 0;
    const fresh = active ? smooth(BUFF_TIME.stoneSkin - 0.6, BUFF_TIME.stoneSkin, m.stoneSkin) : 0;
    const heat = 0.45 + fresh * 0.9 + this.hit * 1.3 + (preparing ? 0.6 : 0);
    const t = fxTime.value;
    const k = smooth(0, 1, this.worn);
    PLATES.forEach(([angle, height, distance, size, free], i) => {
      const sway = Math.sin(t * 2.1 + i * 1.9);
      const swirl = (1 - k) * (4 + (i % 3)) + (free ? t * 0.7 : 0);
      const a = m.yaw + angle + swirl;
      const r = distance + (1 - k) * 0.75 + this.fall * 0.35 + (free ? 0.03 * sway : 0);
      const shiver = ending * 0.025 * Math.sin(t * 60 + i * 7);
      const y = height * (0.1 + 0.9 * k) + (free ? 0.05 * sway : 0) - this.fall * this.fall * 1.4;
      _p.set(
        m.pos.x + Math.sin(a) * r + shiver,
        m.pos.y + Math.max(0.05, y),
        m.pos.z + Math.cos(a) * r - shiver,
      );
      const lean = height > 1.4 ? -0.75 : free ? 0.15 * sway : 0;
      const tumble = this.fall * 3 + (1 - k) * 2;
      _q.setFromEuler(_e.set(lean + tumble, a, (i % 5) * 0.5 + tumble * 0.6, 'YXZ'));
      _s.setScalar(size * 1.25 * Math.min(1, this.worn * 4) * (1 - this.fall * 0.7));
      this.stones.plates.add(_p, _q, _s, heat * (1 - 0.6 * ending), ending);
    });
    if (active && Math.random() < dt * 7) {
      _p.set(m.pos.x + rand(-0.4, 0.4), m.pos.y + rand(0.2, 1.4), m.pos.z + rand(-0.4, 0.4));
      this.fx.particles.burst(_p, EARTH_MOTE, 1, 0.15);
    }
  }

  /** Les plaques claquent en place. */
  private lock(m: Mage): void {
    const { particles, decals, lights, shake } = this.fx;
    _p.set(m.pos.x, m.pos.y + 1.1, m.pos.z);
    particles.burst(_p, EARTH_SPARK, 22, 3, 1, 0.5);
    particles.ring(m.pos, EARTH_DUST, 12, 0.5, 2.6, 0.4, 0.15);
    decals.add(m.pos.x, m.pos.z, Mark.Shock, 2.2, 0.5, COLOR.earth);
    lights.add(_p, COLOR.earth, 6, 0.5, 7);
    shake(0.04);
  }

  private crumble(m: Mage): void {
    _p.set(m.pos.x, m.pos.y + 0.9, m.pos.z);
    this.fx.rocks.burst(_p, 9, 1.6, 1, 0.12, 0.5);
    this.fx.particles.burst(_p, EARTH_DUST, 6, 0.8, 0, 0.5);
  }
}

export class StoneSkins {
  private readonly views: SkinView[];

  constructor(fx: Fx, stones: Stones) {
    this.views = [new SkinView(fx, stones), new SkinView(fx, stones)];
  }

  update(w: World, dt: number): void {
    this.views.forEach((v, i) => w.mages[i] && v.update(w.mages[i], dt));
  }

  reset(): void {
    for (const v of this.views) v.clear();
  }
}
