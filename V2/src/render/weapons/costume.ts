/**
 * Tenue de mage de Kai : capuche, mantelet, épaulières, manches et tissus
 * animés (cape fendue et pan avant), simulés par points et distances.
 */
import * as THREE from 'three';
import type { CharacterModel } from '../characterModel';

const RED = '#c8402f';
const DARK_RED = '#8f2a24';
const WHITE = '#f2ede2';
const STEP = 1 / 60;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _forward = new THREE.Vector3();

interface PanelShape {
  bone: string;
  /** Bord supérieur dans le repère du personnage au repos. */
  from: [number, number, number];
  to: [number, number, number];
  columns: number;
  rows: number;
  length: number;
  /** Largeur du bas par rapport au haut. */
  flare: number;
  /** -1 : dans le dos, 1 : devant. */
  facing: 1 | -1;
}

interface Capsule {
  a: THREE.Vector3;
  b: THREE.Vector3;
  radius: number;
}

/** Pan de tissu en espace monde, accroché à un os par son bord supérieur. */
class Panel {
  readonly mesh: THREE.Mesh;
  private readonly now: THREE.Vector3[] = [];
  private readonly before: THREE.Vector3[] = [];
  private readonly anchors: THREE.Vector3[] = [];
  /** Bord supérieur en monde, à l'image précédente et à celle-ci. */
  private readonly pinned: THREE.Vector3[] = [];
  private readonly target: THREE.Vector3[] = [];
  /** Pose de départ, dans le repère de l'os. */
  private readonly rest: THREE.Vector3[] = [];
  private readonly links: [number, number, number, number][] = [];
  private readonly bone: THREE.Bone;
  private started = false;

  constructor(
    model: CharacterModel,
    private readonly shape: PanelShape,
    cloth: THREE.Material,
    trim: THREE.Material,
  ) {
    const { from, to, columns, rows, length, flare } = shape;
    this.bone = model.bone(shape.bone);
    const toBone = this.bone.matrixWorld.clone().invert();
    const row = length / (rows - 1);
    const origin: THREE.Vector3[] = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < columns; c++) {
        const k = c / (columns - 1);
        const p = new THREE.Vector3().lerpVectors(_a.set(...from), _b.set(...to), k);
        // Le tissu s'évase vers le bas, autour de son milieu.
        p.x += (k - 0.5) * (to[0] - from[0]) * (flare - 1) * (r / (rows - 1));
        p.y -= r * row;
        origin.push(p);
        this.now.push(p.clone());
        this.before.push(p.clone());
        this.rest.push(p.clone().applyMatrix4(toBone));
        if (r > 0) continue;
        this.anchors.push(p.clone().applyMatrix4(toBone));
        this.pinned.push(p.clone());
        this.target.push(p.clone());
      }
    const link = (i: number, j: number, stiffness: number) =>
      this.links.push([i, j, origin[i].distanceTo(origin[j]), stiffness]);
    const index: number[] = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < columns; c++) {
        const i = r * columns + c;
        if (r < rows - 1) link(i, i + columns, 1);
        if (c < columns - 1) link(i, i + 1, 0.8);
        if (r < rows - 2) link(i, i + columns * 2, 0.25);
        if (r === rows - 1 || c === columns - 1) continue;
        link(i, i + columns + 1, 0.4);
        link(i + 1, i + columns, 0.4);
        const n = i + columns;
        // Diagonales alternées : les plis restent facettés.
        if ((r + c) % 2) index.push(i, n, i + 1, i + 1, n, n + 1);
        else index.push(i, n, n + 1, i, n + 1, i + 1);
      }
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(new Float32Array(this.now.length * 3), 3);
    position.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', position);
    geometry.setIndex(index);
    const hem = (columns - 1) * 6;
    geometry.addGroup(0, index.length - hem, 0);
    geometry.addGroup(index.length - hem, hem, 1);
    this.mesh = new THREE.Mesh(geometry, [cloth, trim]);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }

  /** Relève la position des attaches pour l'image en cours. */
  follow(): void {
    const { matrixWorld } = this.bone;
    this.anchors.forEach((anchor, c) => {
      this.pinned[c].copy(this.target[c]);
      this.target[c].copy(anchor).applyMatrix4(matrixWorld);
    });
    // Première image ou téléportation : on repart de la pose de repos.
    if (this.started && this.target[0].distanceTo(this.pinned[0]) < 1.5) return;
    this.started = true;
    this.target.forEach((t, c) => this.pinned[c].copy(t));
    this.now.forEach((p, i) => {
      p.copy(this.rest[i]).applyMatrix4(matrixWorld);
      this.before[i].copy(p);
    });
  }

  /**
   * Un sous-pas de `h` secondes ; `k` : avancement dans l'image, `ratio` : h / pas
   * précédent. `lift` : souffle ascendant de l'invocation.
   */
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
    const { columns, facing } = this.shape;
    const { now, before } = this;
    const drag = Math.pow(facing > 0 ? 0.9 : 0.968, h / STEP) * ratio;
    const gravity = -9 * (1 - lift * 0.75);
    now.forEach((p, i) => {
      const r = Math.floor(i / columns);
      const old = before[i];
      _a.subVectors(p, old).multiplyScalar(drag).clampLength(0, 0.12);
      old.copy(p);
      if (r === 0) return;
      p.add(_a);
      const flutter = Math.sin(time * 2.1 + r * 0.7 + i) + Math.sin(time * 3.7 + i * 1.9) * 0.6;
      const push = facing * (0.35 + lift * 3.4 + flutter * (0.35 + lift * 1.6));
      p.y += gravity * h * h;
      p.addScaledVector(forward, push * h * h);
    });
    for (let iteration = 0; iteration < 5; iteration++) {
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
        this.collide(now[i], before[i], capsules, hips, forward);
    }
  }

  private collide(
    p: THREE.Vector3,
    old: THREE.Vector3,
    capsules: Capsule[],
    hips: THREE.Vector3,
    forward: THREE.Vector3,
  ) {
    const { facing } = this.shape;
    for (const { a, b, radius } of capsules) {
      _a.subVectors(b, a);
      _b.subVectors(p, a);
      const k = Math.min(1, Math.max(0, _b.dot(_a) / _a.lengthSq()));
      _b.addScaledVector(_a, -k);
      const d = _b.length();
      if (d < radius) {
        // Repoussé surtout vers son côté du corps, jamais à travers.
        _b.multiplyScalar(1 / (d || 1))
          .addScaledVector(forward, facing * 0.8)
          .normalize();
        p.addScaledVector(_b, radius - d);
        // Frottement : sans lui, la jambe catapulterait le tissu.
        old.lerp(p, 0.35);
      }
    }
    // Le tissu reste de son côté du bassin.
    const depth = _b.subVectors(p, hips).dot(forward) * facing;
    const least = Math.abs(p.y - hips.y) < 0.6 ? 0.05 : -0.1;
    if (depth < least) p.addScaledVector(forward, (least - depth) * facing);
    if (facing > 0) {
      // Le pan avant ne s'échappe pas sur les côtés quand une cuisse le pousse.
      _a.set(forward.z, 0, -forward.x);
      const lateral = _b.subVectors(p, hips).dot(_a);
      p.addScaledVector(_a, Math.max(-0.14, Math.min(0.14, lateral)) - lateral);
    }
    if (p.y < 0.03) p.y = 0.03;
  }

  write(): void {
    const position = this.mesh.geometry.attributes.position;
    this.now.forEach((p, i) => position.setXYZ(i, p.x, p.y, p.z));
    position.needsUpdate = true;
  }
}

const cloth = (color: string) =>
  new THREE.MeshStandardMaterial({
    color,
    roughness: 0.9,
    flatShading: true,
    side: THREE.DoubleSide,
  });

/** Capuche : arches successives du bord du visage jusqu'à une pointe tombante à l'arrière. */
function hoodGeometry(): THREE.BufferGeometry {
  /** Demi-arche du bas du cou au sommet : x, y, avancée du bord. */
  const arch = [
    [0.085, 1.5, 0.075],
    [0.118, 1.6, 0.098],
    [0.126, 1.71, 0.108],
    [0.1, 1.81, 0.118],
    [0.052, 1.865, 0.13],
    [0, 1.882, 0.138],
  ];
  const outline = [
    ...arch,
    ...arch
      .slice(0, -1)
      .reverse()
      .map(([x, y, z]) => [-x, y, z]),
  ];
  /** Largeur, hausse et recul de chaque arche. */
  const rings = [
    [0.94, -0.006, 0],
    [1.12, 0.012, 0.06],
    [1.14, 0.014, 0.16],
    [0.86, -0.004, 0.25],
    [0, -0.05, 0.31],
  ];
  const position: number[] = [];
  const index: number[] = [];
  rings.forEach(([width, up, back], r) => {
    outline.forEach(([x, y, z], c) => {
      const high = Math.max(0, (y - 1.62) / 0.26);
      // La dernière arche se referme : pointe en haut, nuque en bas.
      const tip = r === rings.length - 1 ? high * 0.05 : 0;
      position.push(x * width, y + up * high * 2, z - back * (0.85 + 0.15 * high) - tip);
      if (r === 0 || c === 0) return;
      const i = r * outline.length + c;
      const n = i - outline.length;
      index.push(n - 1, i - 1, n, n, i - 1, i);
    });
  });
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    .setIndex(index);
}

/** Anneau facetté elliptique entre deux hauteurs (mantelet, ceinture, liserés). */
function band(
  bottom: [y: number, rx: number, rz: number, z: number],
  top: [y: number, rx: number, rz: number, z: number],
  sides = 12,
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, sides, 1, true);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [y, rx, rz, z] = p.getY(i) > 0 ? top : bottom;
    // Bord inférieur légèrement dentelé.
    const drop = p.getY(i) > 0 ? 0 : (i % 2) * 0.018;
    p.setXYZ(i, p.getX(i) * rx, y - drop, p.getZ(i) * rz + z);
  }
  return g;
}

export class Costume {
  private readonly panels: Panel[];
  private readonly capsules: Capsule[] = [];
  private readonly segments: [string, string][] = [];
  private readonly trim = cloth(WHITE);
  private readonly gem = new THREE.MeshBasicMaterial({ color: '#40302c' });
  private readonly eyes = new THREE.MeshBasicMaterial({ color: '#000000' });
  private readonly dim = new THREE.Color('#e8b9a0');
  private readonly tint = new THREE.Color();
  private readonly starts: Capsule[];
  private readonly goals: Capsule[];
  private lastStep = STEP;
  private clock = 0;

  /** À construire avant la première pose : les pièces sont placées sur le corps au repos. */
  constructor(
    scene: THREE.Scene,
    private readonly model: CharacterModel,
  ) {
    model.root.updateMatrixWorld(true);
    const red = cloth(RED);
    const dark = cloth(DARK_RED);
    const plate = cloth(WHITE);
    const add = (bone: string, geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      model.attach(bone, mesh);
      return mesh;
    };

    add('Head', hoodGeometry(), red);
    // Yeux : deux fentes lumineuses dans l'ombre de la capuche.
    for (const x of [-0.036, 0.036])
      add(
        'Head',
        new THREE.BoxGeometry(0.034, 0.011, 0.012)
          .rotateZ(Math.sign(x) * 0.22)
          .translate(x, 1.725, 0.116),
        this.eyes,
      );
    add('spine_03', band([1.39, 0.255, 0.205, -0.035], [1.56, 0.115, 0.125, -0.015]), red);
    add('spine_03', band([1.365, 0.266, 0.216, -0.035], [1.4, 0.254, 0.204, -0.035]), this.trim);
    add('neck_01', band([1.5, 0.135, 0.14, -0.012], [1.59, 0.112, 0.115, 0], 9), dark);
    add('spine_01', band([0.99, 0.175, 0.135, 0], [1.08, 0.165, 0.128, 0.0]), dark);
    // Gemmes : agrafe du mantelet, ceinture, et entre les omoplates (vue de dos).
    for (const [bone, y, z, s] of [
      ['spine_03', 1.45, 0.155, 0.032],
      ['spine_03', 1.445, -0.235, 0.042],
      ['spine_01', 1.03, 0.14, 0.024],
    ] as const)
      add(bone, new THREE.OctahedronGeometry(s).scale(0.8, 1.25, 0.6).translate(0, y, z), this.gem);

    for (const [side, x] of [
      ['l', 1],
      ['r', -1],
    ] as const) {
      // Épaulières en deux plaques, solidaires du bras.
      const shell = (r: number, h: number) =>
        new THREE.SphereGeometry(1, 7, 3, 0, Math.PI * 2, 0, 1.45).scale(r, h, r * 0.95);
      add(`upperarm_${side}`, shell(0.118, 0.1).translate(x * 0.235, 1.455, -0.065), plate);
      add(`upperarm_${side}`, shell(0.1, 0.075).translate(x * 0.305, 1.445, -0.065), red);
      // Manches évasées sur l'avant-bras.
      const sleeve = new THREE.CylinderGeometry(0.092, 0.052, 0.21, 8, 1, true)
        .rotateZ((-x * Math.PI) / 2)
        .translate(x * 0.61, 1.44, -0.07);
      add(`lowerarm_${side}`, sleeve, red);
      const cuff = new THREE.CylinderGeometry(0.097, 0.092, 0.022, 8, 1, true)
        .rotateZ((-x * Math.PI) / 2)
        .translate(x * 0.722, 1.44, -0.07);
      add(`lowerarm_${side}`, cuff, this.trim);
      this.segments.push([`thigh_${side}`, `calf_${side}`], [`calf_${side}`, `foot_${side}`]);
    }
    this.segments.push(['pelvis', 'spine_03']);
    for (const [from] of this.segments)
      this.capsules.push({
        a: new THREE.Vector3(),
        b: new THREE.Vector3(),
        radius: from === 'pelvis' ? 0.17 : from.startsWith('thigh') ? 0.115 : 0.085,
      });

    const copy = () => this.capsules.map((c) => ({ ...c, a: c.a.clone(), b: c.b.clone() }));
    this.starts = copy();
    this.goals = copy();

    const back = { bone: 'spine_03', columns: 4, rows: 9, length: 1.02, flare: 1.55, facing: -1 };
    this.panels = [
      { ...back, from: [0.01, 1.4, -0.225], to: [0.2, 1.4, -0.15] },
      { ...back, from: [-0.2, 1.4, -0.15], to: [-0.01, 1.4, -0.225] },
      {
        bone: 'spine_01',
        from: [-0.075, 1.0, 0.14],
        to: [0.075, 1.0, 0.14],
        columns: 3,
        rows: 6,
        length: 0.5,
        flare: 1.35,
        facing: 1,
      },
    ].map((shape) => new Panel(model, shape as PanelShape, red, this.trim));
    scene.add(...this.panels.map((p) => p.mesh));
  }

  /** À appeler après la pose complète. `amount` : lueur de l'élément tenu. */
  update(yaw: number, color: THREE.Color, amount: number, lift: number, dt: number): void {
    this.eyes.color.copy(this.dim).lerp(this.tint.copy(color).multiplyScalar(3.2), amount);
    this.gem.color.setRGB(0.25, 0.08, 0.06).lerp(this.tint.copy(color).multiplyScalar(1.8), amount);
    this.trim.emissive.copy(color).multiplyScalar(amount * 0.5);

    if (dt <= 0) return;
    this.segments.forEach(([from, to], i) => {
      const { a, b } = this.goals[i];
      this.starts[i].a.copy(a);
      this.starts[i].b.copy(b);
      this.model.bone(from).getWorldPosition(a);
      this.model.bone(to).getWorldPosition(b);
    });
    _forward.set(Math.sin(yaw), 0, Math.cos(yaw));
    for (const p of this.panels) p.follow();
    // Sous-pas réguliers : le corps avance par interpolation, même à faible cadence.
    const steps = Math.max(1, Math.round(dt / STEP));
    const h = dt / steps;
    for (let n = 1; n <= steps; n++) {
      const k = n / steps;
      this.clock += h;
      this.capsules.forEach(({ a, b }, i) => {
        a.lerpVectors(this.starts[i].a, this.goals[i].a, k);
        b.lerpVectors(this.starts[i].b, this.goals[i].b, k);
      });
      // La dernière capsule part du bassin.
      const hips = this.capsules[this.capsules.length - 1].a;
      const ratio = Math.min(2, h / this.lastStep);
      this.lastStep = h;
      for (const p of this.panels)
        p.step(this.capsules, hips, _forward, this.clock, lift, h, ratio, k);
    }
    for (const p of this.panels) p.write();
  }
}
