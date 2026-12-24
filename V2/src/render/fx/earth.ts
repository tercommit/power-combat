/** Terre : rocher arraché du sol, rempart de basalte et peau de pierre. */
import * as THREE from 'three';
import { SPELLS } from '../../sim/spells';
import type { SimEvent, World } from '../../sim/world';
import type { Fx, FxModule } from './context';
import { Fissures } from './earth/fissure';
import { Ramparts } from './earth/rampart';
import { Rocks } from './earth/rock';
import { Stones } from './earth/stone';
import { StoneSkins } from './earth/stoneSkin';
import { EARTH_MOTE } from './earth/styles';
import { GroundMarks } from './guard/groundMark';
import { CastSeals } from './runeCircle';
import { COLOR, clamp01, fxTime } from './shared';

export { EARTH_DUST, EARTH_MOTE, EARTH_SPARK } from './earth/styles';

/** Cailloux en orbite autour de chaque main pendant la charge. */
const PEBBLES = 5;

/** Bloc irrégulier, plus large à la base. */
export function rockGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.5, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    // Même décalage pour les sommets confondus : la surface reste fermée.
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const n = Math.sin(x * 41.3 + y * 17.7 + z * 29.1) * 0.16;
    const taper = 1.12 - y * 0.55;
    p.setXYZ(i, x * (1 + n) * taper, y * (1 - n), z * (1 + n) * taper);
  }
  g.computeVertexNormals();
  return g;
}

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _axis = new THREE.Vector3(0.6, 0.8, 0);

export class EarthFx implements FxModule {
  readonly root = new THREE.Group();
  private readonly stones = new Stones();
  private readonly rocks: Rocks;
  private readonly ramparts: Ramparts;
  private readonly skins: StoneSkins;
  private readonly fissures: Fissures;
  private readonly marks = new GroundMarks(['rampart']);
  private readonly seals = new CastSeals('earth');

  constructor(private readonly fx: Fx) {
    this.rocks = new Rocks(fx, this.stones);
    this.ramparts = new Ramparts(fx, this.stones);
    this.skins = new StoneSkins(fx, this.stones);
    this.fissures = new Fissures(fx);
    this.root.add(
      ...this.stones.pools.map((p) => p.mesh),
      this.fissures.root,
      this.marks.root,
      this.seals.root,
    );
  }

  handle(e: SimEvent, w: World): void {
    this.rocks.handle(e, w);
    this.ramparts.handle(e, w);
    this.fissures.handle(e);
  }

  update(w: World, dt: number): void {
    const { pools } = this.stones;
    for (const p of pools) p.begin();
    const foe = w.mages.find((m) => m.team === 1);
    if (foe) this.stones.peek.value.set(foe.pos.x, foe.pos.y + 1, foe.pos.z);
    this.rocks.update(w, dt);
    this.ramparts.update(w, dt);
    this.skins.update(w, dt);
    for (const m of w.mages)
      if (m.cast && !m.cast.released && m.element === 'earth' && m.cast.slot < 3)
        this.charge(m.id, clamp01(m.cast.time / SPELLS[m.cast.spell].windup), dt);
    for (const p of pools) p.end();
    this.fissures.update(w, dt);
    this.marks.update(w, dt);
    this.seals.update(w, dt);
  }

  private charge(id: number, k: number, dt: number): void {
    const { particles, lights, hand } = this.fx;
    for (const side of ['r', 'l'] as const) {
      _hand.copy(hand(id, side));
      for (let i = 0; i < PEBBLES; i++) {
        const a = fxTime.value * 7 + i * ((Math.PI * 2) / PEBBLES);
        // Les cailloux arrivent de loin et se resserrent sur le poing.
        const r = 0.17 + 0.5 * (1 - k) ** 2;
        _p.set(Math.cos(a) * r, Math.sin(a * 1.3 + i) * 0.1 - (1 - k) * 0.5, Math.sin(a) * r);
        _s.setScalar((0.05 + 0.02 * (i % 3)) * (0.3 + k));
        this.stones.boulders.add(_p.add(_hand), _q.setFromAxisAngle(_axis, a), _s, 1 + k * 2, 0);
      }
      if (Math.random() < dt * 24) particles.burst(_hand, EARTH_MOTE, 1, 0.4, 0.2, 0.15);
    }
    lights.add(_hand.copy(hand(id, 'both')), COLOR.earth, 6 * k, 0, 6);
  }

  reset(): void {
    this.ramparts.reset();
    this.skins.reset();
    this.fissures.reset();
    this.marks.reset();
    this.seals.reset();
  }
}
