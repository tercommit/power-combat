/**
 * Mannequin riggé de la V1 (Universal Animation Library, CC0), pour le joueur et
 * pour les cibles. Chaque frame repart de la pose de repos, échantillonne les
 * clips demandés, puis oriente le buste et le bras droit par-dessus.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { type ArmPose, mix } from './armPoses';

export interface CharacterAssets {
  scene: THREE.Object3D;
  clips: Map<string, THREE.AnimationClip>;
}

export async function loadCharacterAssets(): Promise<CharacterAssets> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}assets/models/character.glb`);
  const clips = new Map(gltf.animations.map((c) => [c.name, c]));
  const part = (source: string, name: string, bones: RegExp) => {
    const clip = clips.get(source)!;
    const tracks = clip.tracks.filter((t) => bones.test(t.name.split('.')[0]));
    clips.set(name, new THREE.AnimationClip(name, clip.duration, tracks));
  };
  // Poing droit fermé sur l'objet tenu.
  part('Punch_Jab', 'Fist_R', /^(index|middle|pinky|ring|thumb)_.*_r$/);
  return { scene: gltf.scene, clips };
}

export interface Layer {
  clip: string;
  time: number;
}

interface BoneState {
  q: THREE.Quaternion;
  p: THREE.Vector3;
}

const UP = new THREE.Vector3(0, 1, 0);
const _zero = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _f = new THREE.Vector3();
const _g = new THREE.Vector3();
const _h = new THREE.Vector3();
const _side = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _q4 = new THREE.Quaternion();
const _neutral = new THREE.Quaternion();
const _frame = new THREE.Quaternion();
const _world = new THREE.Quaternion();
const _parent = new THREE.Quaternion();
const _identity = new THREE.Quaternion();
const _matrix = new THREE.Matrix4();

/** Le poignet ne plie pas davantage. */
const WRIST_LIMIT = 0.95;

/** Main fermée sur un manche d'axe `item` : doigts (y) vers l'avant, pouce (z) vers la pointe. */
function handGrip(forearm: THREE.Vector3, item: THREE.Vector3, out: THREE.Quaternion) {
  const along = forearm.dot(item);
  // Un peu de « vers le haut » garde la prise stable quand le manche s'aligne sur le bras.
  _z.copy(item).addScaledVector(UP, 0.6);
  _z.addScaledVector(forearm, -_z.dot(forearm)).normalize();
  _x.crossVectors(forearm, _z);
  _neutral.setFromRotationMatrix(_matrix.makeBasis(_x, forearm, _z));
  _x.addScaledVector(item, -_x.dot(item)).normalize();
  out.setFromRotationMatrix(_matrix.makeBasis(_x, _y.crossVectors(item, _x), item));
  const bend = Math.asin(Math.min(1, Math.abs(along)));
  if (bend > WRIST_LIMIT) out.slerpQuaternions(_neutral, _q4.copy(out), WRIST_LIMIT / bend);
  return out;
}

/** Main ouverte, paume vers `palm` ; `side` = 1 pour la gauche, -1 pour la droite. */
function handPalm(
  forearm: THREE.Vector3,
  palm: THREE.Vector3,
  side: 1 | -1,
  out: THREE.Quaternion,
): THREE.Quaternion {
  const along = forearm.dot(palm);
  // Paume dans l'axe du bras (poussée) : les doigts se lèvent.
  _y.copy(forearm).addScaledVector(palm, -along);
  _y.addScaledVector(_z.copy(UP).addScaledVector(palm, -palm.y), 0.15 + Math.max(0, along) * 0.6);
  _y.normalize();
  // On ne casse pas complètement le poignet.
  _y.addScaledVector(forearm, 0.45).normalize();
  _x.copy(palm).multiplyScalar(side);
  _x.addScaledVector(_y, -_x.dot(_y)).normalize();
  return out.setFromRotationMatrix(_matrix.makeBasis(_x, _y, _z.crossVectors(_x, _y)));
}

export class CharacterModel {
  readonly root = new THREE.Group();
  /** Objet tenu : placé dans la main et orienté à chaque frame. */
  readonly hand = new THREE.Group();
  private readonly bones: THREE.Bone[] = [];
  private readonly byName = new Map<string, THREE.Bone>();
  private readonly clips = new Map<
    string,
    { target: THREE.Vector3 | THREE.Quaternion; interpolant: THREE.Interpolant }[]
  >();
  private readonly rest: BoneState[] = [];
  private readonly last: BoneState[] = [];
  private readonly from: BoneState[] = [];
  private readonly materials: THREE.MeshStandardMaterial[] = [];
  private key = '';
  private fade = 1;
  private armPose: ArmPose | null = null;
  private armWeight = 0;
  /** Paume droite ouverte sous l'objet, au lieu du poing fermé dessus. */
  palmUp = false;
  private palmWeight = 0;
  private readonly roll = { l: 0, r: 0 };
  private readonly fingers: Record<'l' | 'r', [THREE.Bone, number][]>;
  private readonly legs;

  constructor(assets: CharacterAssets, colors: { main: string; joints: string }) {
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
      const material = (mesh.material as THREE.MeshStandardMaterial).clone();
      material.color.set(material.name === 'M_Joints' ? colors.joints : colors.main);
      material.flatShading = true;
      material.roughness = 0.8;
      material.metalness = 0;
      mesh.material = material;
      this.materials.push(material);
    });
    this.root.add(model);

    for (const [name, clip] of assets.clips) {
      const tracks = [];
      for (const track of clip.tracks) {
        const [boneName, property] = track.name.split('.');
        const bone = this.byName.get(boneName);
        if (!bone || (property !== 'quaternion' && property !== 'position')) continue;
        // createInterpolant existe à l'exécution mais n'est pas typé par @types/three.
        const { createInterpolant } = track as unknown as {
          createInterpolant(): THREE.Interpolant;
        };
        tracks.push({ target: bone[property], interpolant: createInterpolant.call(track) });
      }
      this.clips.set(name, tracks);
    }
    const snapshot = () =>
      this.bones.map((b) => ({ q: b.quaternion.clone(), p: b.position.clone() }));
    this.rest = snapshot();
    this.last = snapshot();
    this.from = snapshot();
    const fingers = (side: string) =>
      this.bones.flatMap((b, i): [THREE.Bone, number][] =>
        new RegExp(`^(index|middle|pinky|ring|thumb)_.*_${side}$`).test(b.name) ? [[b, i]] : [],
      );
    this.fingers = { l: fingers('l'), r: fingers('r') };
    this.legs = ['l', 'r'].map((side) => ({
      hip: this.bone(`thigh_${side}`),
      knee: this.bone(`calf_${side}`),
      foot: this.bone(`foot_${side}`),
      target: new THREE.Vector3(),
      pole: new THREE.Vector3(),
      turn: new THREE.Quaternion(),
    }));
  }

  /** Pose de base ; un changement de `key` déclenche un fondu depuis la pose précédente. */
  pose(key: string, layers: Layer[], dt: number, fadeTime = 0.15): void {
    if (key !== this.key) {
      this.key = key;
      this.fade = 0;
      this.last.forEach((s, i) => {
        this.from[i].q.copy(s.q);
        this.from[i].p.copy(s.p);
      });
    }
    this.fade = Math.min(1, this.fade + dt / fadeTime);
    this.bones.forEach((b, i) => {
      b.quaternion.copy(this.rest[i].q);
      b.position.copy(this.rest[i].p);
    });
    for (const { clip, time } of layers)
      for (const t of this.clips.get(clip)!) t.target.fromArray(t.interpolant.evaluate(time));
    this.bones.forEach((b, i) => {
      if (this.fade < 1) {
        // slerp écrase sa cible : on garde une copie de la pose visée.
        _q.copy(b.quaternion);
        b.quaternion.copy(this.from[i].q).slerp(_q, this.fade);
        b.position.lerpVectors(this.from[i].p, b.position, this.fade);
      }
      this.last[i].q.copy(b.quaternion);
      this.last[i].p.copy(b.position);
    });
    this.root.updateMatrixWorld(true);
  }

  bone(name: string): THREE.Bone {
    return this.byName.get(name)!;
  }

  /** Accroche un objet, donné dans le repère du personnage au repos (bras en T). */
  attach(name: string, object: THREE.Object3D): void {
    this.root.updateMatrixWorld(true);
    object.updateMatrixWorld(true);
    this.bone(name).attach(object);
  }

  /** Détend les doigts vers une main ouverte (weight = 1), après `pose`. */
  openHand(side: 'l' | 'r', weight: number): void {
    if (weight < 0.001) return;
    for (const [bone, i] of this.fingers[side]) {
      _q.copy(this.rest[i].q);
      bone.quaternion.slerp(_q, weight);
    }
  }

  /** Lévitation : jambes relâchées et pieds pointés vers le sol. */
  hover(weight: number, time: number): void {
    if (weight < 0.001) return;
    const sway = Math.sin(time * 2.6) * 0.05;
    _frame.setFromAxisAngle(UP, this.root.rotation.y);
    for (const [side, x, z] of [
      ['l', 0.1, 0.16 + sway],
      ['r', -0.1, -0.02 - sway],
    ] as const) {
      this.aim(`thigh_${side}`, `calf_${side}`, [x, -1, z], _frame, weight);
      this.aim(`calf_${side}`, `foot_${side}`, [x * 0.4, -1, z - 0.42], _frame, weight);
      this.aim(`foot_${side}`, `ball_${side}`, [0, -1, 0.3], _frame, weight);
    }
  }

  /**
   * Buste tourné vers `yaw` quelle que soit l'orientation des jambes, puis bras
   * et objet placés selon la pose (null = bras le long du corps).
   */
  aimUpperBody(yaw: number, pose: ArmPose | null, dt: number, fast: boolean): void {
    this.armWeight = THREE.MathUtils.damp(this.armWeight, pose ? 1 : 0, 14, dt);
    if (pose) {
      const k = this.armPose ? 1 - Math.exp(-(fast ? 90 : 16) * dt) : 1;
      this.armPose = this.armPose ? mix(this.armPose, pose, k) : pose;
    }
    this.palmWeight = THREE.MathUtils.damp(this.palmWeight, this.palmUp ? 1 : 0, 14, dt);
    const arm = this.armPose;
    const w = this.armWeight;
    const frame = _frame.setFromAxisAngle(UP, yaw);
    if (arm && w > 0.001) this.moveHips(arm.hips, frame, w);

    const twist = arm ? arm.twist * w : 0;
    const lean = arm ? arm.lean * w : 0;
    const turn = THREE.MathUtils.euclideanModulo(yaw - this.root.rotation.y + Math.PI, 2 * Math.PI);
    // Le buste plie sur deux vertèbres ; la tête reste tournée vers la cible.
    _side.set(1, 0, 0).applyQuaternion(frame);
    _q.setFromAxisAngle(UP, turn - Math.PI + twist * 0.6);
    this.rotateWorld(this.bone('spine_01'), _q);
    for (const [name, bend, spin] of [
      ['spine_01', lean * 0.5, 0],
      ['spine_03', lean * 0.5, twist * 0.4],
      ['neck_01', -lean * 0.75, -twist * 0.8],
    ] as const) {
      if (Math.abs(bend) + Math.abs(spin) < 1e-4) continue;
      _q.setFromAxisAngle(_side, bend).multiply(_q2.setFromAxisAngle(UP, spin));
      this.rotateWorld(this.bone(name), _q);
    }

    if (arm && w > 0.001) this.poseArms(arm, frame, w);
    // La main reste suivie même sans arme : les effets en partent.
    const hand = this.bone('hand_r');
    hand.getWorldQuaternion(_world);
    hand.getWorldPosition(this.hand.position);
    this.hand.position
      .addScaledVector(_a.set(0, 1, 0).applyQuaternion(_world), 0.095)
      .addScaledVector(_a.set(-1, 0, 0).applyQuaternion(_world), 0.025);
    if (!arm) return;

    // Le dos de l'arme suit celui de la main : tranchant et tête du marteau vers l'avant.
    const dir = _b
      .set(...arm.item)
      .normalize()
      .applyQuaternion(frame);
    hand.getWorldQuaternion(_world);
    _c.set(0, -1, 0).applyQuaternion(_world);
    _matrix.lookAt(dir, _zero, _c);
    this.hand.quaternion.setFromRotationMatrix(_matrix);
    if (arm.leftGrip > 0.001) this.gripLeft(arm.leftGrip * w, frame);
  }

  private poseArms(arm: ArmPose, frame: THREE.Quaternion, w: number): void {
    this.aim('upperarm_r', 'lowerarm_r', arm.upper, frame, w);
    this.aim('lowerarm_r', 'hand_r', arm.lower, frame, w);
    const forearm = _d
      .set(...arm.lower)
      .normalize()
      .applyQuaternion(frame);
    const item = _e
      .set(...arm.item)
      .normalize()
      .applyQuaternion(frame);
    handGrip(forearm, item, _q3);
    if (this.palmWeight > 0.001) _q3.slerp(handPalm(forearm, item, -1, _q4), this.palmWeight);
    this.orientHand('r', forearm, _q3, w);

    const left = arm.leftWeight * w;
    if (left < 0.001) return;
    this.aim('upperarm_l', 'lowerarm_l', arm.leftUpper, frame, left);
    this.aim('lowerarm_l', 'hand_l', arm.leftLower, frame, left);
    forearm
      .set(...arm.leftLower)
      .normalize()
      .applyQuaternion(frame);
    item
      .set(...arm.leftPalm)
      .normalize()
      .applyQuaternion(frame);
    this.orientHand('l', forearm, handPalm(forearm, item, 1, _q3), left);
  }

  /** La main gauche rejoint le manche, sous la main droite. */
  private gripLeft(weight: number, frame: THREE.Quaternion): void {
    const item = _e.set(0, 0, 1).applyQuaternion(this.hand.quaternion);
    const target = _f.copy(this.hand.position).addScaledVector(item, -0.27);
    const pole = _g.set(0.8, -0.7, 0.1).applyQuaternion(frame);
    this.reach('upperarm_l', 'lowerarm_l', 'hand_l', target, pole, 0.095, weight);
    const forearm = _d.copy(target).sub(this.bone('lowerarm_l').getWorldPosition(_a)).normalize();
    this.orientHand('l', forearm, handGrip(forearm, item, _q3), weight);
  }

  /** Décale le bassin en gardant les pieds plantés. */
  private moveHips(offset: ArmPose['hips'], frame: THREE.Quaternion, weight: number): void {
    const move = _d.set(...offset).multiplyScalar(weight);
    if (move.lengthSq() < 1e-6) return;
    move.applyQuaternion(frame);
    const legs = this.legs;
    for (const leg of legs) {
      leg.foot.getWorldPosition(leg.target);
      leg.foot.getWorldQuaternion(leg.turn);
      // Le genou garde sa direction, un peu ouvert vers l'avant.
      leg.knee.getWorldPosition(leg.pole);
      leg.hip.getWorldPosition(_a).add(leg.target).multiplyScalar(0.5);
      leg.pole.sub(_a).add(_a.set(0, 0, 0.05).applyQuaternion(this.root.quaternion));
    }
    const pelvis = this.bone('pelvis');
    pelvis.getWorldPosition(_a).add(move);
    pelvis.position.copy(pelvis.parent!.worldToLocal(_a));
    pelvis.updateMatrixWorld(true);
    for (const leg of legs) {
      this.reach(leg.hip.name, leg.knee.name, leg.foot.name, leg.target, leg.pole, 0, 1);
      leg.foot.parent!.getWorldQuaternion(_parent);
      leg.foot.quaternion.copy(_parent.invert().multiply(leg.turn));
      leg.foot.updateMatrixWorld(true);
    }
  }

  /** Cinématique inverse à deux os ; `extra` prolonge le second (poignet → paume). */
  private reach(
    upper: string,
    lower: string,
    end: string,
    target: THREE.Vector3,
    pole: THREE.Vector3,
    extra: number,
    weight: number,
  ): void {
    const from = this.bone(upper).getWorldPosition(new THREE.Vector3());
    const a = this.bone(lower).position.length();
    const b = this.bone(end).position.length() + extra;
    const to = new THREE.Vector3().subVectors(target, from);
    const length = THREE.MathUtils.clamp(to.length(), 0.08, (a + b) * 0.998);
    to.normalize();
    const along = (a * a - b * b + length * length) / (2 * length);
    const out = Math.sqrt(Math.max(0, a * a - along * along));
    const side = new THREE.Vector3().copy(pole).addScaledVector(to, -pole.dot(to)).normalize();
    const elbow = new THREE.Vector3()
      .copy(from)
      .addScaledVector(to, along)
      .addScaledVector(side, out);
    this.aimWorld(upper, lower, side.subVectors(elbow, from).normalize(), weight);
    this.bone(lower).getWorldPosition(from);
    this.aimWorld(lower, end, side.subVectors(target, from).normalize(), weight);
  }

  /** Oriente la main ; l'avant-bras prend une partie de la torsion. */
  private orientHand(
    side: 'l' | 'r',
    forearm: THREE.Vector3,
    turn: THREE.Quaternion,
    weight: number,
  ) {
    const lower = this.bone(`lowerarm_${side}`);
    const hand = this.bone(`hand_${side}`);
    // Roulis neutre donné par la charnière du coude, indépendant de l'animation de base.
    const z = lower.getWorldPosition(_a);
    z.subVectors(this.bone(`upperarm_${side}`).getWorldPosition(_b), z).normalize();
    z.addScaledVector(UP, 0.2).addScaledVector(forearm, -z.dot(forearm));
    z.addScaledVector(forearm, -z.dot(forearm)).normalize();
    const wanted = _b.set(0, 0, 1).applyQuaternion(turn);
    wanted.addScaledVector(forearm, -wanted.dot(forearm));
    let angle = Math.atan2(_h.crossVectors(z, wanted).dot(forearm), z.dot(wanted));
    // On reste du même côté d'une image à l'autre, sinon l'avant-bras ferait un tour.
    const last = this.roll[side];
    if (angle - last > Math.PI) angle -= 2 * Math.PI;
    else if (angle - last < -Math.PI) angle += 2 * Math.PI;
    angle = this.roll[side] = THREE.MathUtils.clamp(angle, -4, 4);
    z.applyAxisAngle(forearm, angle * 0.6);
    _q.setFromRotationMatrix(_matrix.makeBasis(_x.crossVectors(forearm, z), forearm, z));
    lower.getWorldQuaternion(_world).slerp(_q, weight);
    lower.parent!.getWorldQuaternion(_parent);
    lower.quaternion.copy(_parent.invert().multiply(_world));
    lower.updateMatrixWorld(true);

    hand.getWorldQuaternion(_world).slerp(turn, weight);
    hand.parent!.getWorldQuaternion(_parent);
    hand.quaternion.copy(_parent.invert().multiply(_world));
    hand.updateMatrixWorld(true);
  }

  /** Lueur des articulations à la couleur de l'élément. */
  glow(color: THREE.Color, amount: number): void {
    for (const m of this.materials)
      if (m.name === 'M_Joints') m.emissive.copy(color).multiplyScalar(amount);
  }

  flash(amount: number): void {
    for (const m of this.materials) m.emissive.setScalar(amount);
  }

  private aim(
    bone: string,
    child: string,
    dir: [number, number, number],
    frame: THREE.Quaternion,
    weight: number,
  ): void {
    this.aimWorld(
      bone,
      child,
      _h
        .set(...dir)
        .normalize()
        .applyQuaternion(frame),
      weight,
    );
  }

  private aimWorld(bone: string, child: string, wanted: THREE.Vector3, weight: number): void {
    const b = this.bone(bone);
    const current = this.bone(child).getWorldPosition(_a).sub(b.getWorldPosition(_b));
    _q.setFromUnitVectors(current.normalize(), wanted);
    if (weight < 0.999) _q.slerpQuaternions(_identity, _q2.copy(_q), weight);
    this.rotateWorld(b, _q);
  }

  /** Applique une rotation exprimée en coordonnées monde. */
  private rotateWorld(bone: THREE.Bone, rotation: THREE.Quaternion): void {
    bone.getWorldQuaternion(_world).premultiply(rotation);
    bone.parent!.getWorldQuaternion(_parent);
    bone.quaternion.copy(_parent.invert().multiply(_world));
    bone.updateMatrixWorld(true);
  }
}
