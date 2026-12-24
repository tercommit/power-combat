/** Tissus d'une tenue (capes, pans, écharpes) : points et distances, en un seul maillage. */
import * as THREE from 'three';
import type { CharacterModel } from './characterModel';
import type { Role } from './lookMaterial';

const STEP = 1 / 60;
const ITERATIONS = 4;
/** Au-delà, l'attache a été téléportée. */
const JUMP = 1.5;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _side = new THREE.Vector3();

export interface PanelShape {
  bone: string;
  /** Bord supérieur, dans le repère du personnage au repos (bras en T). */
  from: [number, number, number];
  to: [number, number, number];
  columns: number;
  rows: number;
  length: number;
  /** Largeur du bas par rapport au haut. */
  flare: number;
  /** -1 : dans le dos, 1 : devant. */
  facing: 1 | -1;
  role: Role;
  /** Déchirure du bas, largeur de l'ourlet (part de la longueur) et lueur du bas. */
  ragged?: number;
  hem?: number;
  glow?: number;
  /** Écharpe portée par l'air : poids (1 = normal), dérive vers l'arrière et ondulation. */
  weight?: number;
  drift?: number;
  flutter?: number;
  /** Suit la main : pas de collision avec le corps. */
  free?: boolean;
}

export interface Capsule {
  a: THREE.Vector3;
  b: THREE.Vector3;
  radius: number;
}

class Panel {
  readonly now: THREE.Vector3[] = [];
  readonly index: number[] = [];
  readonly uv: number[] = [];
  private readonly before: THREE.Vector3[] = [];
  /** Attaches et pose de départ, dans le repère de l'os. */
  private readonly rest: THREE.Vector3[] = [];
  /** Bord supérieur en monde, à l'image précédente et à celle-ci. */
  private readonly pinned: THREE.Vector3[] = [];
  private readonly target: THREE.Vector3[] = [];
  private readonly links: [number, number, number, number][] = [];
  private readonly bone: THREE.Bone;
  private started = false;

  constructor(
    model: CharacterModel,
    readonly shape: PanelShape,
  ) {
    const { from, to, columns, rows, length, flare } = shape;
    this.bone = model.bone(shape.bone);
    const toBone = this.bone.matrixWorld.clone().invert();
    const origin: THREE.Vector3[] = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < columns; c++) {
        const k = c / (columns - 1);
        const v = r / (rows - 1);
        const p = new THREE.Vector3().lerpVectors(_a.set(...from), _b.set(...to), k);
        // Le tissu s'évase vers le bas, autour de son milieu.
        p.x += (k - 0.5) * (to[0] - from[0]) * (flare - 1) * v;
        p.y -= v * length;
        origin.push(p);
        this.now.push(p.clone());
        this.before.push(p.clone());
        this.rest.push(p.clone().applyMatrix4(toBone));
        this.uv.push(k, v);
        if (r > 0) continue;
        this.pinned.push(p.clone());
        this.target.push(p.clone());
      }
    const link = (i: number, j: number, stiffness: number) =>
      this.links.push([i, j, origin[i].distanceTo(origin[j]), stiffness]);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < columns; c++) {
        const i = r * columns + c;
        const n = i + columns;
        if (r < rows - 1) link(i, n, 1);
        if (c < columns - 1) link(i, i + 1, 0.8);
        if (r < rows - 2) link(i, n + columns, 0.25);
        if (r === rows - 1 || c === columns - 1) continue;
        link(i, n + 1, 0.4);
        link(i + 1, n, 0.4);
        // Diagonales alternées : les plis restent facettés.
        if ((r + c) % 2) this.index.push(i, n, i + 1, i + 1, n, n + 1);
        else this.index.push(i, n, n + 1, i, n + 1, i + 1);
      }
  }

  /** Relève les attaches ; vrai si le tissu vient d'être replacé d'un bloc. */
  follow(): void {
    const { matrixWorld } = this.bone;
    this.target.forEach((t, c) => {
      this.pinned[c].copy(t);
      t.copy(this.rest[c]).applyMatrix4(matrixWorld);
    });
    if (this.started && this.target[0].distanceTo(this.pinned[0]) < JUMP) return;
    this.started = true;
    this.target.forEach((t, c) => this.pinned[c].copy(t));
    this.now.forEach((p, i) => {
      p.copy(this.rest[i]).applyMatrix4(matrixWorld);
      this.before[i].copy(p);
    });
  }

  restart(): void {
    this.started = false;
  }

  move(by: THREE.Vector3): void {
    for (const list of [this.now, this.before, this.pinned, this.target])
      for (const p of list) p.add(by);
  }

  step(
    capsules: Capsule[],
    hips: THREE.Vector3,
    forward: THREE.Vector3,
    time: number,
    lift: number,
    h: number,
    ratio: number,
    k: number,
  ): void {
    const { columns, facing, weight = 1, drift = 0.35, flutter = 0.35, free } = this.shape;
    const { now, before } = this;
    const drag = Math.pow(facing > 0 ? 0.9 : 0.968, h / STEP) * ratio;
    const gravity = -9 * weight * (1 - lift * 0.8);
    now.forEach((p, i) => {
      const r = Math.floor(i / columns);
      const old = before[i];
      _a.subVectors(p, old).multiplyScalar(drag).clampLength(0, 0.12);
      old.copy(p);
      if (r === 0) return;
      p.add(_a);
      const wave = Math.sin(time * 2.1 + r * 0.7 + i) + Math.sin(time * 3.7 + i * 1.9) * 0.6;
      const push = facing * (drift + lift * 3 + wave * (flutter + lift * 1.6));
      p.y += (gravity + Math.sin(time * 1.7 + r * 0.9) * flutter * (1 - weight) * 3) * h * h;
      p.addScaledVector(forward, push * h * h);
      if (weight < 0.6) {
        // Une écharpe serpente aussi sur les côtés.
        _side.set(forward.z, 0, -forward.x);
        p.addScaledVector(_side, Math.sin(time * 1.9 - r * 0.8) * flutter * 2 * h * h);
      }
    });
    for (let iteration = 0; iteration < ITERATIONS; iteration++) {
      for (let c = 0; c < columns; c++) now[c].lerpVectors(this.pinned[c], this.target[c], k);
      for (const [i, j, length, stiffness] of this.links) {
        _a.subVectors(now[j], now[i]);
        const d = _a.length() || 1;
        const gap = ((d - length) / d) * stiffness;
        const pinned = i < columns;
        if (!pinned) now[i].addScaledVector(_a, gap * 0.5);
        if (j >= columns) now[j].addScaledVector(_a, pinned ? -gap : -gap * 0.5);
      }
      for (let i = columns; i < now.length; i++)
        if (free) now[i].y = Math.max(0.03, now[i].y);
        else this.collide(now[i], before[i], capsules, hips, forward);
    }
  }

  private collide(
    p: THREE.Vector3,
    old: THREE.Vector3,
    capsules: Capsule[],
    hips: THREE.Vector3,
    forward: THREE.Vector3,
  ): void {
    const { facing } = this.shape;
    for (const { a, b, radius } of capsules) {
      _a.subVectors(b, a);
      _b.subVectors(p, a);
      const k = Math.min(1, Math.max(0, _b.dot(_a) / (_a.lengthSq() || 1)));
      _b.addScaledVector(_a, -k);
      const d = _b.length();
      if (d >= radius) continue;
      // Repoussé surtout vers son côté du corps, jamais à travers.
      _b.multiplyScalar(1 / (d || 1))
        .addScaledVector(forward, facing * 0.8)
        .normalize();
      p.addScaledVector(_b, radius - d);
      // Frottement : sans lui, la jambe catapulterait le tissu.
      old.lerp(p, 0.35);
    }
    // Le tissu reste de son côté du bassin.
    const depth = _b.subVectors(p, hips).dot(forward) * facing;
    const least = Math.abs(p.y - hips.y) < 0.6 ? 0.05 : -0.1;
    if (depth < least) p.addScaledVector(forward, (least - depth) * facing);
    if (facing > 0) {
      // Le pan avant ne s'échappe pas sur les côtés quand une cuisse le pousse.
      _a.set(forward.z, 0, -forward.x);
      const lateral = _b.subVectors(p, hips).dot(_a);
      p.addScaledVector(_a, Math.max(-0.17, Math.min(0.17, lateral)) - lateral);
    }
    if (p.y < 0.03) p.y = 0.03;
  }
}

/** Tous les tissus d'une tenue : un appel de dessin. */
export class Cloth {
  readonly mesh: THREE.Mesh;
  private readonly panels: Panel[];
  private readonly position: THREE.BufferAttribute;
  private lastStep = STEP;

  constructor(model: CharacterModel, shapes: PanelShape[], material: THREE.Material) {
    this.panels = shapes.map((s) => new Panel(model, s));
    const uv: number[] = [];
    const style: number[] = [];
    const seed: number[] = [];
    const index: number[] = [];
    this.panels.forEach((panel, n) => {
      const start = seed.length;
      const { role, ragged = 0, hem = 0, glow = 0 } = panel.shape;
      index.push(...panel.index.map((i) => i + start));
      uv.push(...panel.uv);
      for (let i = 0; i < panel.now.length; i++) {
        style.push(role, ragged, hem, glow);
        seed.push(n * 0.37);
      }
    });
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(seed.length * 3), 3);
    this.position.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setAttribute('aStyle', new THREE.Float32BufferAttribute(style, 4));
    geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }

  restart(): void {
    for (const p of this.panels) p.restart();
  }

  follow(): void {
    for (const p of this.panels) p.follow();
  }

  /** Déplace tout d'un bloc (mage gelé). */
  move(by: THREE.Vector3): void {
    for (const p of this.panels) p.move(by);
    this.write();
  }

  /** Un sous-pas de `h` secondes ; `k` : avancement dans l'image. */
  step(
    capsules: Capsule[],
    hips: THREE.Vector3,
    forward: THREE.Vector3,
    time: number,
    lift: number,
    h: number,
    k: number,
  ): void {
    const ratio = Math.min(2, h / this.lastStep);
    this.lastStep = h;
    for (const p of this.panels) p.step(capsules, hips, forward, time, lift, h, ratio, k);
  }

  write(): void {
    let i = 0;
    for (const panel of this.panels)
      for (const p of panel.now) this.position.setXYZ(i++, p.x, p.y, p.z);
    this.position.needsUpdate = true;
  }
}
