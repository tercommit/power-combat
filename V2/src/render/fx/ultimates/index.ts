/** Les cinq ultimes : préparation commune, une créature ou un phénomène chacun, et l'ambiance. */
import * as THREE from 'three';
import type { ElementId } from '../../../sim/elements';
import { SPELLS } from '../../../sim/spells';
import type { SimEvent, World } from '../../../sim/world';
import type { Fx, FxModule } from '../context';
import { hdr, rand, smooth } from '../shared';
import { BlizzardView, blizzardShapes } from './blizzard';
import { Bolts } from './bolts';
import { SummonCircle } from './circle';
import { ColossusView, colossusShapes } from './colossus';
import { UltimateView } from './common';
import { DragonView, dragonShapes } from './dragon';
import { HurricaneView, hurricaneShapes } from './hurricane';
import { PhoenixView, phoenixShapes } from './phoenix';

/** Teinte du ciel et de la lumière pour chaque élément. */
const MOOD: Record<ElementId, THREE.Color> = {
  fire: hdr('#ff4a14', 0.95),
  lightning: hdr('#8456ff', 0.95),
  ice: hdr('#5fb4f0', 0.9),
  earth: hdr('#e08a2c', 0.8),
  wind: hdr('#3fc79c', 0.75),
};

/** Ce qui appartient à un mage : deux ultimes peuvent se chevaucher. */
interface Side {
  circle: SummonCircle;
  views: UltimateView[];
  /** Force de son ambiance, lissée, et sa couleur. */
  amount: number;
  color: THREE.Color;
  storm: number;
}

const _heart = new THREE.Vector3();

export class UltimatesFx implements FxModule {
  readonly root = new THREE.Group();
  /** Ambiance du ciel et de la lumière, lue par le décor : couleur et force (0 à 1). */
  readonly mood = { color: new THREE.Color('#ffffff'), amount: 0 };
  private readonly bolts = new Bolts();
  private readonly sides: Side[];

  constructor(private readonly fx: Fx) {
    // Géométries communes aux deux exemplaires.
    const bird = phoenixShapes();
    const serpent = dragonShapes();
    const frost = blizzardShapes();
    const giant = colossusShapes();
    const storm = hurricaneShapes();
    this.sides = Array.from({ length: 2 }, () => ({
      circle: new SummonCircle(),
      views: [
        new PhoenixView(fx, bird),
        new DragonView(fx, serpent, this.bolts),
        new BlizzardView(fx, frost),
        new ColossusView(fx, giant),
        new HurricaneView(fx, storm),
      ],
      amount: 0,
      color: new THREE.Color(),
      storm: 0,
    }));
    this.root.add(this.bolts.mesh);
    for (const s of this.sides) this.root.add(s.circle.root, ...s.views.map((v) => v.root));
  }

  handle(e: SimEvent, w: World): void {
    if (e.type === 'erupt') this.sides[e.by]?.views.find((v) => v.spell === e.spell)?.erupt?.(e, w);
    else if (e.type === 'hit' && e.spell === 'phoenix') {
      const view = this.sides[e.by]?.views[0];
      if (view instanceof PhoenixView) view.hit(e);
    }
  }

  update(w: World, dt: number): void {
    const { mood } = this;
    mood.color.setRGB(0, 0, 0);
    let total = 0;
    let strongest = 0;
    this.sides.forEach((side, id) => {
      const by = w.mages[id];
      const cast = by?.cast;
      const charging = cast?.slot === 3 && !cast.released ? cast : null;
      const windup = charging ? Math.min(1, charging.time / SPELLS[charging.spell].windup) : 0;
      if (by) {
        _heart.set(by.pos.x, by.pos.y + 1.25, by.pos.z);
        side.circle.update(by.element, by.pos, windup, _heart, dt);
        if (windup > 0) this.gather(side, by.element, windup, dt);
        for (const view of side.views)
          view.tick(w, by, by.cast?.spell === view.spell ? windup : 0, dt);
      }
      const active = w.zones.some((z) => z.owner === id && SPELLS[z.spell].slot === 3);
      const goal = active ? 1 : smooth(0, 1, windup) * 0.85;
      side.amount += (goal - side.amount) * (1 - Math.exp(-(goal > side.amount ? 5 : 2.2) * dt));
      if (side.amount < 0.003) side.amount = 0;
      if (by && goal > 0) side.color.copy(MOOD[by.element]);
      total += side.amount;
      strongest = Math.max(strongest, side.amount);
      mood.color.r += side.color.r * side.amount;
      mood.color.g += side.color.g * side.amount;
      mood.color.b += side.color.b * side.amount;
    });
    if (total > 0) mood.color.multiplyScalar(1 / total);
    mood.amount = strongest;
  }

  /** Pendant la préparation : lueur montante ; la foudre appelle déjà l'orage. */
  private gather(side: Side, element: ElementId, windup: number, dt: number): void {
    this.fx.lights.add(_heart, MOOD[element], 6 + 20 * windup * windup, 0, 11);
    if (element !== 'lightning') return;
    side.storm -= dt;
    if (side.storm > 0) return;
    side.storm = 0.16;
    const a = rand(0, Math.PI * 2);
    const foot = {
      x: _heart.x + Math.cos(a) * 3.2,
      y: 0.08,
      z: _heart.z + Math.sin(a) * 3.2,
    };
    this.bolts.add(
      { x: foot.x + rand(-3, 3), y: 12, z: foot.z + rand(-3, 3) },
      foot,
      0.13,
      0.35,
      1.5,
    );
    this.bolts.add(foot, _heart, 0.07, 0.3, 0.5);
  }

  reset(): void {
    this.mood.amount = 0;
    this.bolts.reset();
    for (const s of this.sides) {
      s.amount = 0;
      s.circle.reset();
      for (const v of s.views) v.reset();
    }
  }
}
