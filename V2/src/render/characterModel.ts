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
const RIGHT = new THREE.Vector3(-1, 0, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _world = new THREE.Quaternion();
const _parent = new THREE.Quaternion();
const _identity = new THREE.Quaternion();
const _matrix = new THREE.Matrix4();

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

  /**
   * Buste tourné vers `yaw` quelle que soit l'orientation des jambes, puis bras
   * droit et objet placés selon la pose (null = bras le long du corps).
   */
  aimUpperBody(yaw: number, pose: ArmPose | null, dt: number, fast: boolean): void {
    this.armWeight = THREE.MathUtils.damp(this.armWeight, pose ? 1 : 0, 14, dt);
    if (pose) {
      const k = this.armPose ? 1 - Math.exp(-(fast ? 45 : 16) * dt) : 1;
      this.armPose = this.armPose ? mix(this.armPose, pose, k) : pose;
    }
    const arm = this.armPose;
    const twist = arm ? arm.twist * this.armWeight : 0;
    const turn = THREE.MathUtils.euclideanModulo(yaw - this.root.rotation.y + Math.PI, 2 * Math.PI);
    _q.setFromAxisAngle(UP, turn - Math.PI + twist);
    this.rotateWorld(this.byName.get('spine_01')!, _q);
    // La tête reste tournée vers la cible.
    _q.setFromAxisAngle(UP, -twist * 0.8);
    this.rotateWorld(this.byName.get('neck_01')!, _q);

    if (!arm) return;
    const frame = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    this.aim('upperarm_r', 'lowerarm_r', arm.upper, frame);
    this.aim('lowerarm_r', 'hand_r', arm.lower, frame);

    // Paume : un peu au-delà du poignet, dans l'axe de l'avant-bras.
    const wrist = this.byName.get('hand_r')!.getWorldPosition(_a);
    const forearm = _b
      .set(...arm.lower)
      .normalize()
      .applyQuaternion(frame);
    this.hand.position.copy(wrist).addScaledVector(forearm, 0.08);
    const dir = new THREE.Vector3(...arm.item).normalize();
    const up = new THREE.Vector3().crossVectors(RIGHT, dir);
    _matrix.lookAt(dir, new THREE.Vector3(), up);
    this.hand.quaternion.setFromRotationMatrix(_matrix).premultiply(frame);
  }

  flash(amount: number): void {
    for (const m of this.materials) m.emissive.setScalar(amount);
  }

  private aim(bone: string, child: string, dir: [number, number, number], frame: THREE.Quaternion) {
    const b = this.byName.get(bone)!;
    const current = this.byName.get(child)!.getWorldPosition(_a).sub(b.getWorldPosition(_b));
    const wanted = _b
      .set(...dir)
      .normalize()
      .applyQuaternion(frame);
    _q.setFromUnitVectors(current.normalize(), wanted);
    if (this.armWeight < 0.999) _q.slerpQuaternions(_identity, _q.clone(), this.armWeight);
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
