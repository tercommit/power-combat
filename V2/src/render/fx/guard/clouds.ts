/** Nuages de vapeur : bouffées éclairées par la lune, transparentes au ras de la caméra. */
import * as THREE from 'three';
import { CLOUD_LIFE, CLOUD_RADIUS, type Cloud, type World } from '../../../sim/world';
import { NOISE, PREMULTIPLIED, clamp01, fxTime, smooth } from '../shared';

const POOL = 3;
const PUFFS = 22;

const VERTEX = /* glsl */ `
attribute vec4 aPuff;
uniform float uTime, uGrow, uAlpha;
varying vec2 vUv;
varying vec3 vInfo;
void main() {
  // aPuff : direction (angle), distance, hauteur, hasard.
  float a = aPuff.x + uTime * 0.07 * (0.5 + aPuff.w);
  float r = aPuff.y * ${(CLOUD_RADIUS - 0.9).toFixed(1)} * uGrow;
  float size = (1.05 + 0.65 * aPuff.w) * (0.35 + 0.65 * uGrow);
  vec3 p = vec3(cos(a) * r, 0.45 + aPuff.z * 1.9 * uGrow + 0.12 * sin(uTime * 0.8 + aPuff.w * 30.0), sin(a) * r);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  // La brume s'ouvre devant l'objectif : on reste gêné, jamais aveuglé.
  float near = smoothstep(1.4, 4.6, -mv.z);
  float spin = aPuff.w * 6.28 + uTime * 0.12 * (aPuff.w - 0.5);
  mv.xy += mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * position.xy * size;
  vUv = position.xy;
  vInfo = vec3(uAlpha * near, aPuff.w, clamp((p.y + (position.x * sin(spin) + position.y * cos(spin)) * size) / 3.2, 0.0, 1.0));
  gl_Position = projectionMatrix * mv;
}`;
const FRAGMENT = /* glsl */ `
uniform float uTime, uHeat;
varying vec2 vUv;
varying vec3 vInfo;
${NOISE}
void main() {
  float d = length(vUv);
  if (d > 1.0 || vInfo.x < 0.004) discard;
  float n = fbm(vUv * 1.6 + vInfo.y * 31.0 + uTime * 0.09);
  float a = smoothstep(0.95, 0.25, d + (n - 0.5) * 1.1) * smoothstep(1.0, 0.7, d) * vInfo.x;
  // Dessous bleuté, dessus clair ; tiède juste après la rencontre du feu et de la glace.
  vec3 color = mix(vec3(0.09, 0.14, 0.27), vec3(0.5, 0.63, 0.82), clamp(vInfo.z * 1.15 - 0.1 + (n - 0.5) * 1.3 + (vInfo.y - 0.5) * 0.35, 0.0, 1.0));
  color = mix(color, vec3(0.95, 0.52, 0.3), uHeat * (1.0 - vInfo.z) * 0.7);
  gl_FragColor = vec4(color * a, a);
}`;

function puffs(): THREE.BufferGeometry {
  const plane = new THREE.PlaneGeometry(2, 2);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', plane.getAttribute('position'));
  g.setIndex(plane.getIndex());
  const data = new Float32Array(PUFFS * 4);
  for (let i = 0; i < PUFFS; i++) {
    // Spirale dorée : répartition régulière sans motif visible.
    const r = Math.sqrt((i + 0.5) / PUFFS);
    const low = i % 2;
    data.set([i * 2.4, r, low ? 0.08 : (1 - r * 0.6) * 0.8, (i * 0.618) % 1], i * 4);
  }
  g.setAttribute('aPuff', new THREE.InstancedBufferAttribute(data, 4));
  g.instanceCount = PUFFS;
  return g;
}

class CloudView {
  readonly mesh: THREE.Mesh;
  id = -1;
  private readonly uniforms = {
    uTime: fxTime,
    uGrow: { value: 0 },
    uAlpha: { value: 0 },
    uHeat: { value: 0 },
  };

  constructor(geometry: THREE.BufferGeometry) {
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        uniforms: this.uniforms,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      }),
    );
    this.mesh.renderOrder = 7;
  }

  update(c: Cloud | undefined): void {
    this.mesh.visible = c !== undefined;
    if (!c) {
      this.id = -1;
      return;
    }
    this.id = c.id;
    this.mesh.position.set(c.pos.x, 0, c.pos.z);
    const u = this.uniforms;
    u.uGrow.value = 1 - (1 - clamp01(c.age / 0.9)) ** 3 + 0.06 * (c.age / CLOUD_LIFE);
    u.uAlpha.value =
      0.55 * smooth(0, 0.35, c.age) * (1 - smooth(CLOUD_LIFE - 1.6, CLOUD_LIFE, c.age));
    u.uHeat.value = Math.exp(-c.age * 1.8);
  }
}

export class Clouds {
  readonly root = new THREE.Group();
  private readonly views: CloudView[];

  constructor() {
    const g = puffs();
    this.views = Array.from({ length: POOL }, () => new CloudView(g));
    this.root.add(...this.views.map((v) => v.mesh));
  }

  update(w: World): void {
    for (const v of this.views) v.update(w.clouds.find((c) => c.id === v.id));
    for (const c of w.clouds)
      if (!this.views.some((v) => v.id === c.id)) this.views.find((v) => v.id === -1)?.update(c);
  }
}
