/**
 * Objets instanciés redéposés à chaque image : begin(), add() pour chaque exemplaire,
 * end(). L'attribut aData (vec2) porte deux réglages libres par exemplaire.
 */
import * as THREE from 'three';

const _m = new THREE.Matrix4();

export class InstancePool {
  readonly mesh: THREE.InstancedMesh;
  private readonly data: THREE.InstancedBufferAttribute;
  private used = 0;

  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    private readonly max: number,
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.data = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2);
    this.data.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aData', this.data);
    this.begin();
    this.end();
  }

  begin(): void {
    this.used = 0;
  }

  add(p: THREE.Vector3, q: THREE.Quaternion, scale: THREE.Vector3, a: number, b: number): void {
    if (this.used >= this.max) return;
    this.data.setXY(this.used, a, b);
    this.mesh.setMatrixAt(this.used++, _m.compose(p, q, scale));
  }

  end(): void {
    this.mesh.visible = this.used > 0;
    // Au repos, un exemplaire de taille nulle : le shader est quand même compilé d'avance.
    if (this.used === 0) this.mesh.setMatrixAt(0, _m.makeScale(0, 0, 0));
    this.mesh.count = Math.max(1, this.used);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.data.needsUpdate = true;
  }
}
