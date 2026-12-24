/** Assemble les combattants et les effets, et place la caméra. */
import * as THREE from 'three';
import { cameraRig } from '../sim/aim';
import type { SimEvent, World } from '../sim/world';
import { MagicEffects } from './magicEffects';
import type { CharacterAssets } from './mage/characterModel';
import { MageView } from './mage/mageView';

const _look = new THREE.Vector3();
const _hand = new THREE.Vector3();

export class WorldView {
  readonly effects: MagicEffects;
  /** Deux mages et trois mannequins, créés une fois pour toutes. */
  private readonly pool: MageView[];
  private readonly views: MageView[] = [];
  /** Vue de présentation du menu : la caméra tourne devant le mage du joueur. */
  showcase = false;
  private orbit = 0;

  constructor(scene: THREE.Scene, assets: CharacterAssets, world: World) {
    this.pool = (['mage', 'mage', 'dummy', 'dummy', 'dummy'] as const).map(
      (kind) => new MageView(scene, assets, kind),
    );
    this.effects = new MagicEffects(scene, (id, side = 'r') => {
      const view = this.views[id] ?? this.pool[0];
      if (side === 'both') return _hand.addVectors(view.rightHand, view.leftHand).divideScalar(2);
      return side === 'r' ? view.rightHand : view.leftHand;
    });
    this.bind(world);
  }

  /** À appeler quand le monde change (nouveau match, autre élément). */
  bind(w: World): void {
    this.views.length = 0;
    for (const v of this.pool) v.setVisible(false);
    for (const m of w.mages) {
      const view = this.pool.find((v) => v.kind === m.kind && !this.views.includes(v))!;
      view.setElement(m.element);
      view.setVisible(true);
      this.views.push(view);
    }
    this.reset();
  }

  private reset(): void {
    for (const v of this.views) v.reset();
    this.effects.reset();
  }

  handle(e: SimEvent, w: World): void {
    if (e.type === 'round' && e.state === 'intro') this.reset();
    for (const v of this.views) v.handle(e, w);
    this.effects.handle(e, w);
  }

  update(w: World, camera: THREE.PerspectiveCamera, dt: number): void {
    w.mages.forEach((m, i) => this.views[i].update(m, w, dt));
    this.effects.update(w, dt);
    const me = w.mages[0];
    if (this.showcase) {
      this.orbit += dt;
      const angle = me.yaw + Math.sin(this.orbit * 0.4) * 0.45;
      // Sur un écran étroit, on recule et on laisse le bas de l'écran au menu.
      const portrait = camera.aspect < 1;
      const d = portrait ? 5.4 : 3.6;
      camera.position.set(me.pos.x + Math.sin(angle) * d, 1.5, me.pos.z + Math.cos(angle) * d);
      // Mage au-dessus du menu en portrait, à sa gauche sinon.
      const side = portrait ? 0 : 0.42 * camera.aspect;
      _look.set(me.pos.x + Math.cos(angle) * side, 1.05, me.pos.z - Math.sin(angle) * side);
      if (portrait) _look.y = -1.2;
      camera.lookAt(_look);
      return;
    }
    const { pos, dir } = cameraRig(me);
    camera.position.set(pos.x, pos.y, pos.z);
    camera.lookAt(_look.set(pos.x + dir.x, pos.y + dir.y, pos.z + dir.z));
    camera.position.add(this.effects.shake);
  }
}
