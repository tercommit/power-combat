/** Tous les effets de sorts : relie les événements de la simulation aux familles d'effets. */
import * as THREE from 'three';
import type { SimEvent, World } from '../sim/world';
import type { Fx } from './fx/context';
import { Decals } from './fx/decals';
import { EarthFx, rockGeometry } from './fx/earth';
import { FireFx } from './fx/fire';
import { IceFx, crystalMaterial } from './fx/ice';
import { comboBurst, dissolve, handFlash, impact } from './fx/impacts';
import { LightningFx } from './fx/lightning';
import { FxLights } from './fx/lights';
import { Particles } from './fx/particles';
import { RuneCircles } from './fx/runeCircle';
import { COLOR, clamp01, fxTime } from './fx/shared';
import { Shards } from './fx/shards';
import { WindFx } from './fx/wind';

const MAX_SHAKE = 0.1;
const _front = new THREE.Vector3();

export class MagicEffects {
  readonly shake = new THREE.Vector3();
  private shakeAmount = 0;
  private readonly root = new THREE.Group();
  /** Les premières images dessinent tout hors champ, pour compiler les shaders d'avance. */
  private warmup = 2;
  private lastSummon = 1;
  private readonly fx: Fx;
  private readonly circles = new RuneCircles();
  private readonly fire: FireFx;
  private readonly ice: IceFx;
  private readonly lightning: LightningFx;
  private readonly earth: EarthFx;
  private readonly wind: WindFx;

  constructor(scene: THREE.Scene) {
    const rock = new THREE.MeshStandardMaterial({
      color: '#7a6a62',
      roughness: 0.95,
      flatShading: true,
    });
    const shard = new THREE.OctahedronGeometry(0.5);
    this.fx = {
      particles: new Particles(),
      lights: new FxLights(scene),
      decals: new Decals(),
      ice: new Shards(110, shard, crystalMaterial(false), 2.1),
      rocks: new Shards(60, rockGeometry(), rock, 1),
      shake: (amount) => {
        this.shakeAmount = Math.min(MAX_SHAKE, Math.max(this.shakeAmount, amount));
      },
    };
    this.fire = new FireFx(this.fx);
    this.ice = new IceFx(this.fx);
    this.lightning = new LightningFx(this.fx);
    this.earth = new EarthFx(this.fx, rock);
    this.wind = new WindFx(this.fx);
    this.fx.rocks.mesh.castShadow = true;
    this.root.add(
      this.fx.particles.mesh,
      this.fx.decals.mesh,
      this.fx.ice.mesh,
      this.fx.rocks.mesh,
      this.circles.root,
      ...[this.fire, this.ice, this.lightning, this.earth, this.wind].map((f) => f.root),
    );
    // Les positions sont calculées dans les shaders : le tri par champ de vision serait faux.
    this.root.traverse((o) => (o.frustumCulled = false));
    scene.add(this.root);
  }

  /** `hand` : position monde de la main droite au moment de l'événement. */
  handle(e: SimEvent, w: World, hand: THREE.Vector3): void {
    if (e.type === 'summon') {
      this.circles.start(e.element, w.player.pos);
      this.lastSummon = 0;
    } else if (e.type === 'dismiss') {
      this.circles.start(e.element, w.player.pos, true);
      dissolve(this.fx, e.element, hand);
    } else if (e.type === 'cast') handFlash(this.fx, e.element, hand, 1);
    else if (e.type === 'slash') this.fire.slash(e.pos, e.yaw);
    else if (e.type === 'iceBurst') this.ice.burst(e.pos);
    else if (e.type === 'bolt') this.lightning.bolt(e.points, hand);
    else if (e.type === 'fissure') this.earth.fissure(e.pos, e.yaw);
    else if (e.type === 'hit') impact(this.fx, e.element, e.pos, e.dot, e.ko);
    else if (e.type === 'combo') comboBurst(this.fx, e.combo, e.pos);
  }

  /** À appeler à chaque image, après la pose du personnage. */
  update(w: World, hand: THREE.Vector3, dt: number): void {
    fxTime.value += dt;
    const p = w.player;
    this.fx.lights.viewer.copy(p.pos);
    this.circles.update(p.pos, p.summon, hand, dt);
    if (p.element && p.summon < 1)
      this.fx.lights.add(
        _front.set(p.pos.x + Math.sin(p.yaw), p.pos.y + 0.6, p.pos.z + Math.cos(p.yaw)),
        COLOR[p.element],
        5 * clamp01(p.summon * 4),
        0,
        6,
      );
    if (p.element && this.lastSummon < 1 && p.summon >= 1) handFlash(this.fx, p.element, hand, 1.6);
    this.lastSummon = p.summon;

    this.fire.update(dt);
    this.ice.update(w, dt);
    this.lightning.update(dt);
    this.earth.update(dt);
    this.wind.update(w, dt);
    this.fx.ice.update(dt);
    this.fx.rocks.update(dt);
    this.fx.lights.update(dt);

    this.root.position.y = this.warmup > 0 ? -200 : 0;
    if (this.warmup > 0) {
      this.warmup--;
      this.root.traverse((o) => (o.visible = true));
    }

    // Tremblement continu (sinus) plutôt que des sauts au hasard à chaque image.
    this.shakeAmount *= Math.exp(-6.5 * dt);
    const t = fxTime.value;
    this.shake
      .set(Math.sin(t * 71), Math.sin(t * 83 + 1), Math.sin(t * 67 + 2))
      .multiplyScalar(this.shakeAmount);
  }
}
