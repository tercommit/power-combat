/** Rempart : piliers de basalte qui jaillissent, se fissurent, puis s'effondrent. */
import * as THREE from 'three';
import { WALLS, WALL_SIZE } from '../../../sim/spells';
import type { SimEvent, Wall, World } from '../../../sim/world';
import type { Fx } from '../context';
import { Mark } from '../decals';
import { COLOR, clamp01, easeOutBack, rand, smooth } from '../shared';
import { EARTH_DUST, EARTH_MOTE, EARTH_SPARK } from './styles';
import type { Stones } from './stone';

/** Un mur debout par mage, plus ceux qui s'effondrent. */
const POOL = 4;
const MAIN = 7;
const BUTTRESS = 7;
const RUBBLE = 9;
/** Braises discrètes au pied du mur. */
const EMBER = COLOR.earth.clone().multiplyScalar(0.45);
const RISE = 0.17;
const FALL = 1.1;

interface Block {
  boulder: boolean;
  /** Place dans le repère du mur. */
  x: number;
  z: number;
  size: THREE.Vector3;
  tilt: THREE.Quaternion;
  delay: number;
  /** Fissuration à partir de laquelle le sommet se brise. */
  limit: number;
  chipped: boolean;
  /** Chute libre, une fois le mur brisé. */
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
}

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0);

class RampartView {
  id = -1;
  private state: 'up' | 'down' | 'broken' = 'up';
  private age = 0;
  private hp = 0;
  private crack = 0;
  private pulse = 0;
  private readonly origin = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly blocks: Block[];

  constructor(
    private readonly fx: Fx,
    private readonly stones: Stones,
  ) {
    this.blocks = Array.from({ length: MAIN + BUTTRESS + RUBBLE }, (_, i) => ({
      boulder: i >= MAIN + BUTTRESS,
      x: 0,
      z: 0,
      size: new THREE.Vector3(),
      tilt: new THREE.Quaternion(),
      delay: 0,
      limit: 1,
      chipped: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      spin: new THREE.Vector3(),
    }));
  }

  start(wall: Wall): void {
    this.id = wall.id;
    this.state = 'up';
    this.age = 0;
    this.hp = wall.hp;
    this.crack = 0;
    this.pulse = 1;
    this.origin.set(wall.pos.x, 0, wall.pos.z);
    this.turn.setFromAxisAngle(UP, wall.yaw);
    const { halfWidth, height } = WALL_SIZE;
    this.blocks.forEach((b, i) => {
      b.chipped = false;
      b.limit = rand(0.3, 0.95);
      if (i < MAIN) {
        // Rideau principal, sans trou : c'est la zone qui arrête les sorts.
        const step = (halfWidth * 2) / MAIN;
        b.x = -halfWidth + step * (i + 0.5);
        b.z = (i % 2 ? 1 : -1) * 0.05;
        const middle = 1 - Math.abs(b.x) / halfWidth;
        b.size.set(step * 1.2, height * (0.88 + 0.1 * middle + rand(-0.05, 0.05)), 0.56);
        b.tilt.setFromEuler(_e.set(rand(-0.04, 0.04), rand(-0.2, 0.2), b.x * -0.035));
      } else if (i < MAIN + BUTTRESS) {
        const k = i - MAIN;
        const side = k % 2 ? 1 : -1;
        b.x = -halfWidth + ((k + 0.5) / BUTTRESS) * halfWidth * 2 + rand(-0.1, 0.1);
        b.z = side * 0.3;
        b.size.set(rand(0.38, 0.5), height * rand(0.35, 0.62), rand(0.35, 0.45));
        b.tilt.setFromEuler(_e.set(side * rand(0.18, 0.34), rand(0, 1), b.x * -0.1));
      } else {
        const side = i % 2 ? 1 : -1;
        b.x = rand(-1, 1) * halfWidth;
        b.z = side * rand(0.45, 0.75);
        const s = rand(0.2, 0.42);
        b.size.set(s, s * 0.8, s);
        b.tilt.setFromEuler(_e.set(rand(0, 6), rand(0, 6), 0));
      }
      b.delay = Math.abs(b.x) * 0.05 + (i < MAIN ? 0 : 0.05);
    });

    const { particles, decals, rocks, lights, shake } = this.fx;
    for (let i = 0; i < 16; i++) {
      const x = rand(-1, 1) * halfWidth;
      this.world(x, 0.15, rand(-0.2, 0.4), _p);
      // La poussière part vers l'avant : le mur repousse.
      const f = rand(1, 4.5);
      const sx = Math.sin(wall.yaw);
      const cz = Math.cos(wall.yaw);
      const style = i % 3 ? EARTH_DUST : EARTH_SPARK;
      particles.emit(_p.x, _p.y, _p.z, sx * f, rand(0.4, 2.6), cz * f, style, Math.abs(x) * 0.05);
    }
    for (let i = 0; i < 3; i++) {
      this.world((i - 1) * 1.2, 0.3, 0.2, _p);
      rocks.burst(_p, 5, 2.4, 4.2, 0.17, 0.3);
      decals.add(_p.x, _p.z, Mark.Scorch, 1.15, 5, EMBER);
    }
    decals.add(wall.pos.x, wall.pos.z, Mark.Shock, 2.9, 0.5, COLOR.earth);
    lights.add(this.world(0, 0.8, 0.9, _p), COLOR.earth, 16, 0.6, 9);
    shake(0.08);
  }

  /** Sort absorbé : les veines s'illuminent. */
  glow(): void {
    this.pulse = 1.8;
  }

  leave(state: 'down' | 'broken'): void {
    this.state = state;
    this.age = 0;
    const { particles, rocks, lights, shake } = this.fx;
    for (let i = 0; i < 9; i++) {
      this.world(rand(-1.6, 1.6), rand(0.1, state === 'broken' ? 1.8 : 0.3), 0, _p);
      particles.burst(_p, EARTH_DUST, 1, 1.4, 0.4, 0.2);
    }
    if (state === 'down') return;
    for (const b of this.blocks) {
      this.world(b.x, 0, b.z, b.pos);
      b.vel.set(b.x * rand(0.6, 1.6), rand(0.5, 3.2), rand(-1, 1) * 2.4).applyQuaternion(this.turn);
      b.spin.set(rand(-5, 5), rand(-2, 2), rand(-5, 5));
    }
    for (let i = 0; i < 4; i++) {
      this.world(-1.2 + i * 0.8, 1.2, 0, _p);
      rocks.burst(_p, 6, 3.4, 2.4, 0.2, 0.5);
      particles.burst(_p, EARTH_SPARK, 5, 3.5, 1.5, 0.4);
    }
    lights.add(this.world(0, 1.2, 0, _p), COLOR.earth, 14, 0.5, 9);
    shake(0.06);
  }

  private world(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(x, y, z).applyQuaternion(this.turn).add(this.origin);
  }

  update(wall: Wall | undefined, dt: number): void {
    if (this.id === -1) return;
    if (!wall && this.state === 'up') this.leave('down');
    this.age += dt;
    this.pulse *= Math.exp(-dt * 3.2);
    if (wall && wall.hp < this.hp) {
      this.hp = wall.hp;
      this.pulse = 1.2;
      this.crack = 1 - clamp01(wall.hp / WALLS.rampart.hp);
    }
    const heat = 0.35 + this.pulse * 0.8;
    if (wall && Math.random() < dt * 5) {
      this.world(rand(-1.6, 1.6), rand(0.1, 1.6), 0.4, _p);
      this.fx.particles.burst(_p, EARTH_MOTE, 1, 0.2);
    }

    let present = false;
    for (const b of this.blocks) {
      let size = 1;
      if (this.state === 'broken') {
        size = 1 - smooth(FALL * 0.65, FALL, this.age);
        this.fall(b, dt);
        _p.copy(b.pos);
        _q.setFromEuler(_e.set(b.spin.x * this.age * 0.4, 0, b.spin.z * this.age * 0.4));
        _q.multiply(this.turn).multiply(b.tilt);
      } else {
        const t = this.age - b.delay;
        const up =
          this.state === 'up'
            ? t <= 0
              ? 0
              : easeOutBack(clamp01(t / RISE))
            : 1 - smooth(0, 0.6, t);
        if (up <= 0) {
          present ||= this.state === 'up';
          continue;
        }
        const buried = b.boulder ? b.size.y * 0.15 : -0.12;
        this.world(b.x, (up - 1) * b.size.y * 1.1 + buried, b.z, _p);
        _q.copy(this.turn).multiply(b.tilt);
        if (!b.boulder && !b.chipped && this.crack > b.limit) this.chip(b);
      }
      present ||= size > 0;
      _s.copy(b.size).multiplyScalar(size);
      if (b.chipped) _s.y *= 0.58 + 0.32 * b.limit;
      if (this.state === 'broken' && !b.boulder) _s.y *= 0.5;
      const pool = b.boulder ? this.stones.boulders : this.stones.pillars;
      pool.add(_p, _q, _s, heat, this.state === 'broken' ? 1 : this.crack);
    }
    if (!present) this.id = -1;
  }

  private fall(b: Block, dt: number): void {
    b.vel.y -= 12 * dt;
    b.pos.addScaledVector(b.vel, dt);
    if (b.pos.y > 0.08) return;
    b.pos.y = 0.08;
    b.vel.set(b.vel.x * 0.7, Math.abs(b.vel.y) * 0.2, b.vel.z * 0.7);
  }

  /** Le sommet d'un pilier se détache. */
  private chip(b: Block): void {
    b.chipped = true;
    this.world(b.x, b.size.y * 0.85, b.z, _p);
    this.fx.rocks.burst(_p, 4, 1.8, 1.6, 0.2, 0.2);
    this.fx.particles.burst(_p, EARTH_DUST, 2, 0.8, 0.2, 0.2);
  }
}

export class Ramparts {
  private readonly views: RampartView[];

  constructor(fx: Fx, stones: Stones) {
    this.views = Array.from({ length: POOL }, () => new RampartView(fx, stones));
  }

  handle(e: SimEvent, w: World): void {
    if (e.type === 'wall' && e.spell === 'rampart') {
      if (e.state !== 'up') this.views.find((v) => v.id === e.wall)?.leave(e.state);
    } else if (e.type === 'reaction' && e.reaction === 'absorb') {
      const near = w.walls.find(
        (o) => o.spell === 'rampart' && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < 2.5,
      );
      this.views.find((v) => v.id === near?.id)?.glow();
    }
  }

  update(w: World, dt: number): void {
    for (const wall of w.walls)
      if (wall.spell === 'rampart' && !this.views.some((v) => v.id === wall.id))
        this.views.find((v) => v.id === -1)?.start(wall);
    for (const v of this.views)
      v.update(
        w.walls.find((o) => o.id === v.id),
        dt,
      );
  }

  reset(): void {
    for (const v of this.views) v.id = -1;
  }
}
