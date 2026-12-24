/**
 * Corps riggé (Universal Animation Library, CC0). Chaque image repart d'un clip
 * de base (repos ou chute), puis place les jambes, le buste et les bras.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CURL, LEAN, LOOK, type Pose, ROLL, TWIST } from './pose';

export interface CharacterAssets {
  scene: THREE.Object3D;
  clips: Map<string, THREE.AnimationClip>;
}

export async function loadCharacterAssets(): Promise<CharacterAssets> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}assets/models/character.glb`);
  return { scene: gltf.scene, clips: new Map(gltf.animations.map((c) => [c.name, c])) };
}

/** Cible d'un pied dans le repère du corps ; `pitch` > 0 : pointe vers le bas. */
export interface Foot {
  pos: THREE.Vector3;
  pitch: number;
}
export type BaseClip = 'Idle_Loop' | 'Death01';

interface BoneState {
  q: THREE.Quaternion;
  p: THREE.Vector3;
}
interface Track {
  target: THREE.Vector3 | THREE.Quaternion;
  interpolant: THREE.Interpolant;
}
type Side = 'l' | 'r';
const SIDES = ['r', 'l'] as const;

const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _roll = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _goal = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _hand = new THREE.Quaternion();
const _world = new THREE.Quaternion();
const _parent = new THREE.Quaternion();
const _identity = new THREE.Quaternion();
const _matrix = new THREE.Matrix4();

/** Orientation de la main, paume vers `palm` ; side = 1 à gauche, -1 à droite. */
function handPalm(forearm: THREE.Vector3, palm: THREE.Vector3, side: 1 | -1): THREE.Quaternion {
  const along = forearm.dot(palm);
  // Paume dans l'axe du bras (poussée) : les doigts se lèvent.
  _y.copy(forearm).addScaledVector(palm, -along);
  _y.addScaledVector(_z.copy(UP).addScaledVector(palm, -palm.y), 0.15 + Math.max(0, along) * 0.6);
  _y.normalize();
  // On ne casse pas complètement le poignet.
  _y.addScaledVector(forearm, 0.45).normalize();
  _x.copy(palm).multiplyScalar(side);
  _x.addScaledVector(_y, -_x.dot(_y)).normalize();
  return _hand.setFromRotationMatrix(_matrix.makeBasis(_x, _y, _z.crossVectors(_x, _y)));
}

export class CharacterModel {
  readonly root = new THREE.Group();
  readonly meshes: THREE.SkinnedMesh[] = [];
  /** Orientation du corps, sans le pivotement des jambes. */
  readonly body = new THREE.Quaternion();
  /** Creux des paumes, en monde. */
  readonly palms = { r: new THREE.Vector3(), l: new THREE.Vector3() };
  private readonly bones: THREE.Bone[] = [];
  private readonly byName = new Map<string, THREE.Bone>();
  private readonly clips: Record<BaseClip, Track[]>;
  private readonly rest: BoneState[];
  private readonly from: BoneState[];
  private clip: BaseClip = 'Idle_Loop';
  private fade = 1;
  private readonly rolls = { l: 0, r: 0 };
  private readonly fingers: Record<
    Side,
    { bone: THREE.Bone; open: THREE.Quaternion; fist: THREE.Quaternion }[]
  >;

  constructor(assets: CharacterAssets) {
    const model = SkeletonUtils.clone(assets.scene);
    model.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        this.bones.push(o as THREE.Bone);
        this.byName.set(o.name, o as THREE.Bone);
      }
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      this.meshes.push(mesh);
    });
    this.root.add(model);
    this.root.rotation.order = 'YXZ';
    this.root.updateMatrixWorld(true);

    const tracks = (name: string): Track[] =>
      assets.clips.get(name)!.tracks.flatMap((track) => {
        const [boneName, property] = track.name.split('.');
        const bone = this.byName.get(boneName);
        if (!bone || (property !== 'quaternion' && property !== 'position')) return [];
        // createInterpolant existe à l'exécution mais n'est pas typé par @types/three.
        const { createInterpolant } = track as unknown as {
          createInterpolant(): THREE.Interpolant;
        };
        return [{ target: bone[property], interpolant: createInterpolant.call(track) }];
      });
    const snapshot = () =>
      this.bones.map((b) => ({ q: b.quaternion.clone(), p: b.position.clone() }));
    this.rest = snapshot();
    this.from = snapshot();
    this.clips = { Idle_Loop: tracks('Idle_Loop'), Death01: tracks('Death01') };

    // Les poings viennent du premier instant du direct ; la main ouverte, du repos.
    for (const t of tracks('Punch_Jab')) t.target.fromArray(t.interpolant.evaluate(0));
    const fingers = (side: Side) =>
      this.bones.flatMap((bone, i) =>
        new RegExp(`^(index|middle|pinky|ring|thumb)_.*_${side}$`).test(bone.name)
          ? [{ bone, open: this.rest[i].q, fist: bone.quaternion.clone() }]
          : [],
      );
    this.fingers = { l: fingers('l'), r: fingers('r') };
    this.restore();
  }

  bone(name: string): THREE.Bone {
    return this.byName.get(name)!;
  }

  /** Remet le squelette en T, sa pose de construction. */
  private restore(): void {
    this.bones.forEach((b, i) => {
      b.quaternion.copy(this.rest[i].q);
      b.position.copy(this.rest[i].p);
    });
    this.root.updateMatrixWorld(true);
  }

  /** Animation de base ; un changement de clip se fond depuis la pose affichée. */
  base(clip: BaseClip, time: number, dt: number, fadeTime: number): void {
    if (clip !== this.clip) {
      this.clip = clip;
      this.fade = 0;
      this.bones.forEach((b, i) => {
        this.from[i].q.copy(b.quaternion);
        this.from[i].p.copy(b.position);
      });
    }
    this.fade = Math.min(1, this.fade + dt / fadeTime);
    this.bones.forEach((b, i) => {
      b.quaternion.copy(this.rest[i].q);
      b.position.copy(this.rest[i].p);
    });
    for (const t of this.clips[clip]) t.target.fromArray(t.interpolant.evaluate(time));
    if (this.fade < 1)
      this.bones.forEach((b, i) => {
        _q.copy(b.quaternion);
        b.quaternion.copy(this.from[i].q).slerp(_q, this.fade);
        b.position.lerpVectors(this.from[i].p, b.position, this.fade);
      });
    this.root.updateMatrixWorld(true);
  }

  /** Déplace le bassin (repère du corps, x = sa gauche) et pose chaque pied sur sa cible. */
  legs(hips: THREE.Vector3, feet: Record<Side, Foot>): void {
    const pelvis = this.bone('pelvis');
    pelvis.getWorldPosition(_a).add(_b.copy(hips).applyQuaternion(this.body));
    pelvis.position.copy(pelvis.parent!.worldToLocal(_a));
    pelvis.updateMatrixWorld(true);
    for (const side of SIDES) {
      const { pos, pitch } = feet[side];
      const foot = this.bone(`foot_${side}`);
      foot.getWorldQuaternion(_q2);
      _dir.copy(RIGHT).applyQuaternion(this.root.quaternion);
      _q2.premultiply(_q.setFromAxisAngle(_dir, pitch));
      const turn = _hand.copy(_q2);
      _goal.copy(pos).applyQuaternion(this.body).add(this.root.position);
      // Genoux vers l'avant des jambes, légèrement ouverts.
      _pole.set(side === 'l' ? 0.22 : -0.22, 0.1, 1).applyQuaternion(this.root.quaternion);
      this.reach(`thigh_${side}`, `calf_${side}`, `foot_${side}`, _goal, _pole);
      foot.parent!.getWorldQuaternion(_parent);
      foot.quaternion.copy(_parent.invert().multiply(turn));
      foot.updateMatrixWorld(true);
    }
  }

  /** Buste, tête, bras et doigts ; `legYaw` : pivotement des jambes à compenser. */
  upperBody(p: Pose, legYaw: number): void {
    const up = _y.copy(UP).applyQuaternion(this.body);
    const side = _x.copy(RIGHT).applyQuaternion(this.body);
    const front = _z.crossVectors(side, up);
    const bend = (name: string, spin: number, lean: number, roll: number) => {
      _q.setFromAxisAngle(side, lean);
      _q.multiply(_q2.setFromAxisAngle(front, -roll)).multiply(_q2.setFromAxisAngle(up, spin));
      this.rotateWorld(this.bone(name), _q);
    };
    const [twist, lean, roll] = [p[TWIST], p[LEAN], p[ROLL]];
    bend('spine_01', -legYaw + twist * 0.6, lean * 0.5, roll * 0.6);
    bend('spine_03', twist * 0.4, lean * 0.5, roll * 0.4);
    // La tête reste tournée vers la cible.
    bend('neck_01', -twist * 0.85, -lean * 0.75 - p[LOOK], -roll * 0.5);

    for (const s of SIDES) {
      const sign = s === 'l' ? 1 : -1;
      const at = s === 'l' ? 9 : 0;
      const read = (i: number, out: THREE.Vector3) =>
        out
          .set(p[at + i] * sign, p[at + i + 1], p[at + i + 2])
          .normalize()
          .applyQuaternion(this.body);
      this.aim(`upperarm_${s}`, `lowerarm_${s}`, read(0, _dir));
      this.aim(`lowerarm_${s}`, `hand_${s}`, read(3, _dir));
      this.orientHand(s, _dir, handPalm(_dir, read(6, _palm), sign));
      const curl = p[CURL + (s === 'l' ? 1 : 0)];
      for (const { bone, open, fist } of this.fingers[s])
        bone.quaternion.slerpQuaternions(open, fist, curl);
      this.bone(`hand_${s}`).updateMatrixWorld(true);
    }
  }

  /** Relève les paumes ; à appeler en dernier. */
  readPalms(): void {
    for (const s of SIDES)
      this.palms[s]
        .set(s === 'l' ? 0.05 : -0.05, 0.1, 0)
        .applyMatrix4(this.bone(`hand_${s}`).matrixWorld);
  }

  /** Cinématique inverse à deux os. */
  private reach(
    upper: string,
    lower: string,
    end: string,
    target: THREE.Vector3,
    pole: THREE.Vector3,
  ): void {
    this.bone(upper).getWorldPosition(_from);
    const a = this.bone(lower).position.length();
    const b = this.bone(end).position.length();
    _to.subVectors(target, _from);
    const length = THREE.MathUtils.clamp(_to.length(), 0.12, (a + b) * 0.995);
    _to.normalize();
    const along = (a * a - b * b + length * length) / (2 * length);
    const out = Math.sqrt(Math.max(0, a * a - along * along));
    pole.addScaledVector(_to, -pole.dot(_to)).normalize();
    _elbow.copy(_from).addScaledVector(_to, along).addScaledVector(pole, out);
    this.aim(upper, lower, _elbow.sub(_from).normalize());
    this.bone(lower).getWorldPosition(_from);
    this.aim(lower, end, _elbow.subVectors(target, _from).normalize());
  }

  /** Oriente la main ; l'avant-bras prend une partie de la torsion. */
  private orientHand(side: Side, forearm: THREE.Vector3, turn: THREE.Quaternion): void {
    const lower = this.bone(`lowerarm_${side}`);
    const hand = this.bone(`hand_${side}`);
    // Roulis neutre donné par la charnière du coude.
    const z = lower.getWorldPosition(_a);
    z.subVectors(this.bone(`upperarm_${side}`).getWorldPosition(_b), z).normalize();
    z.addScaledVector(UP, 0.2);
    z.addScaledVector(forearm, -z.dot(forearm)).normalize();
    const wanted = _b.set(0, 0, 1).applyQuaternion(turn);
    wanted.addScaledVector(forearm, -wanted.dot(forearm));
    let angle = Math.atan2(_roll.crossVectors(z, wanted).dot(forearm), z.dot(wanted));
    // On reste du même côté d'une image à l'autre, sinon l'avant-bras ferait un tour.
    const last = this.rolls[side];
    if (angle - last > Math.PI) angle -= 2 * Math.PI;
    else if (angle - last < -Math.PI) angle += 2 * Math.PI;
    angle = this.rolls[side] = THREE.MathUtils.clamp(angle, -4, 4);
    z.applyAxisAngle(forearm, angle * 0.6);
    _world.setFromRotationMatrix(_matrix.makeBasis(_x.crossVectors(forearm, z), forearm, z));
    lower.parent!.getWorldQuaternion(_parent);
    lower.quaternion.copy(_parent.invert().multiply(_world));
    lower.updateMatrixWorld(true);

    lower.getWorldQuaternion(_parent);
    hand.quaternion.copy(_parent.invert().multiply(turn));
    hand.updateMatrixWorld(true);
  }

  private aim(bone: string, child: string, wanted: THREE.Vector3): void {
    const b = this.bone(bone);
    const current = this.bone(child).getWorldPosition(_a).sub(b.getWorldPosition(_b));
    this.rotateWorld(b, _q.setFromUnitVectors(current.normalize(), wanted));
  }

  /** Applique une rotation exprimée en coordonnées monde. */
  private rotateWorld(bone: THREE.Bone, rotation: THREE.Quaternion): void {
    bone.getWorldQuaternion(_world).premultiply(rotation);
    bone.parent!.getWorldQuaternion(_parent);
    bone.quaternion.copy(_parent.invert().multiply(_world));
    bone.updateMatrixWorld(true);
  }

  /** Nouvelle manche : repart du repos, sans fondu. */
  reset(): void {
    this.clip = 'Idle_Loop';
    this.fade = 1;
    this.rolls.l = this.rolls.r = 0;
    this.body.copy(_identity);
  }
}
