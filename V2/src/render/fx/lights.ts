/** Quatre lumières toujours présentes, attribuées aux effets les plus intenses. */
import * as THREE from 'three';

const LIGHTS = 4;
const MAX_REQUESTS = 24;

const _toward = new THREE.Vector3();

interface Request {
  pos: THREE.Vector3;
  color: THREE.Color;
  peak: number;
  range: number;
  age: number;
  life: number;
  now: number;
}

export class FxLights {
  private readonly lights: THREE.PointLight[] = [];
  private readonly requests: Request[] = [];
  private readonly sorted: Request[] = [];
  /** Position du mage : les lueurs se placent de son côté, pas dans le corps touché. */
  readonly viewer = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < LIGHTS; i++) {
      const light = new THREE.PointLight('#ffffff', 0, 9, 2);
      this.lights.push(light);
      scene.add(light);
    }
    for (let i = 0; i < MAX_REQUESTS; i++)
      this.requests.push({
        pos: new THREE.Vector3(),
        color: new THREE.Color(),
        peak: 0,
        range: 9,
        age: 1,
        life: 0,
        now: 0,
      });
    this.sorted.push(...this.requests);
  }

  /** Lueur qui s'éteint en `life` secondes (0 : cette image seulement, pour un effet continu). */
  add(p: THREE.Vector3Like, color: THREE.Color, peak: number, life = 0, range = 9): void {
    let slot = this.requests[0];
    for (const r of this.requests) if (r.now < slot.now) slot = r;
    slot.pos.copy(p);
    _toward.copy(this.viewer).sub(slot.pos).setY(0);
    if (_toward.lengthSq() > 1.8)
      slot.pos.add(_toward.setLength(0.8)).setY(Math.max(slot.pos.y, 0.6) + 0.3);
    else {
      // Tout contre le mage : au-dessus de lui et adoucie, sinon elle le blanchit.
      slot.pos.y = Math.max(slot.pos.y, 2.1);
      peak *= 0.3;
    }
    slot.color.copy(color);
    slot.peak = slot.now = peak;
    slot.range = range;
    slot.age = 0;
    slot.life = life;
  }

  reset(): void {
    for (const r of this.requests) {
      r.now = r.peak = 0;
      r.age = r.life = 1;
    }
  }

  update(dt: number): void {
    for (const r of this.requests) {
      const k = r.life > 0 ? r.age / r.life : r.age > 0 ? 1 : 0;
      // Montée très courte puis extinction douce : pas de flash sec.
      r.now = k >= 1 ? 0 : r.peak * (1 - k) ** 2 * (r.life > 0 ? Math.min(1, 0.5 + r.age * 12) : 1);
      r.age += Math.max(dt, 1e-4);
    }
    this.sorted.sort((a, b) => b.now - a.now);
    this.lights.forEach((light, i) => {
      const r = this.sorted[i];
      light.intensity = r.now;
      if (r.now === 0) return;
      light.position.copy(r.pos);
      light.color.copy(r.color);
      light.distance = r.range;
    });
  }
}
