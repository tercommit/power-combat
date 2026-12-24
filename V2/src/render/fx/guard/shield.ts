/** Parade : bouclier de runes hexagonal, vif tant qu'il protège, terne une fois à découvert. */
import * as THREE from 'three';
import { ELEMENTS } from '../../../sim/elements';
import { type Mage, PARRY_RECOVERY, type World } from '../../../sim/world';
import type { Fx } from '../context';
import { RUNES, runeUniforms, setRuneElement } from '../runeCircle';
import { COLOR, NOISE, PREMULTIPLIED, clamp01, easeOutBack, smooth } from '../shared';

const RADIUS = 1.12;
const DISTANCE = 0.75;
const BURST = 0.42;

const VERTEX = /* glsl */ `
uniform float uBurst;
varying vec2 vP;
varying float vRim;
void main() {
  vP = position.xy;
  // Léger bombé vers l'avant, qui s'aplatit quand le bouclier renvoie.
  vec3 p = vec3(position.xy * (1.0 + 0.35 * uBurst), (1.0 - dot(position.xy, position.xy)) * 0.2 * (1.0 - uBurst));
  vec3 n = normalize(vec3(position.xy * 0.4, 1.0));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vRim = 1.0 - abs(dot(normalize(normalMatrix * n), normalize(mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`;
const FRAGMENT = /* glsl */ `
uniform float uTime, uOpen, uDull, uBurst;
uniform vec3 uColor, uCore;
varying vec2 vP;
varying float vRim;
${NOISE}
${RUNES}
// Pavage hexagonal : distance au centre de la cellule, et identité de la cellule.
vec3 comb(vec2 p) {
  vec2 s = vec2(1.0, 1.732);
  vec4 c = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
  vec4 h = vec4(p - c.xy * s, p - (c.zw + 0.5) * s);
  bool first = dot(h.xy, h.xy) < dot(h.zw, h.zw);
  vec2 q = abs(first ? h.xy : h.zw);
  return vec3(max(dot(q, s * 0.5), q.x), first ? c.xy : c.zw + 9.73);
}
void main() {
  vec2 p = vP;
  float r = length(p), hex = fold(rot(1.5708) * p, 6.0).x;
  if (hex > 0.9) discard;
  float open = clamp(uOpen, 0.0, 1.0);
  // Déploiement du centre vers les bords.
  float shown = smoothstep(open * 1.1, open * 1.1 - 0.12, hex);
  vec3 cell = comb(p * 5.2);
  float id = hash21(cell.yz + 3.7);
  float alive = smoothstep(uDull * 1.25 - 0.2, uDull * 1.25, id + 0.02);
  float web = smoothstep(0.455, 0.49, cell.x);

  float v = line(abs(hex - 0.855), 0.014) * 1.5 + line(abs(hex - 0.79), 0.005);
  v += line(band(rot(uTime * 0.9) * p, r, 0.66, 18.0), 0.009) * smoothstep(0.1, 0.08, abs(r - 0.66)) * 1.1;
  v += line(abs(r - 0.56), 0.007) + line(abs(r - 0.755), 0.004) * step(hex, 0.79);
  float m = line(motif(rot(-uTime * 0.6) * p * 1.35, r * 1.35), 0.016) * step(r, 0.55);
  v += m;
  v += web * (0.12 + 0.3 * smoothstep(0.3, 0.85, hex));
  // Reflet qui balaie la surface à l'ouverture.
  v += 0.5 * exp(-abs(p.y - p.x * 0.4 + 1.6 - uTime * 0.0 - open * 1.9) * 7.0) * (1.0 - uDull);
  float fill = 0.1 + 0.2 * vRim + 0.22 * smoothstep(0.55, 0.86, hex);

  // Renvoi : onde blanche du centre vers les bords.
  float wave = uBurst > 0.0 ? smoothstep(0.22, 0.0, abs(r - uBurst * 1.15)) * (1.0 - uBurst) : 0.0;
  float bright = 1.0 + 1.4 * wave;
  vec3 tint = mix(uColor, uCore, clamp(m * 0.15 + wave * 0.5, 0.0, 0.6));
  vec3 color = tint * (v * 1.5 * bright + fill + wave * 1.2);
  // À découvert : couleur éteinte, cellules qui tombent une à une.
  float dull = smoothstep(0.0, 0.12, uDull);
  color = mix(color, vec3(0.22, 0.25, 0.32) * (v * 0.75 + fill * 0.8), dull);
  float a = shown * alive * (1.0 - uBurst * uBurst) * (1.0 - smoothstep(0.7, 1.0, uDull));
  gl_FragColor = vec4(color * a, (0.1 + 0.12 * dull) * a);
}`;

const _ahead = new THREE.Vector3();
const _dir = new THREE.Vector3();

type Phase = 'off' | 'guard' | 'burst' | 'cancel';

class ShieldView {
  readonly mesh: THREE.Mesh;
  private phase: Phase = 'off';
  private time = 0;
  private readonly uniforms = {
    ...runeUniforms(),
    uOpen: { value: 0 },
    uDull: { value: 0 },
    uBurst: { value: 0 },
  };

  constructor(geometry: THREE.BufferGeometry) {
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        ...PREMULTIPLIED,
        side: THREE.DoubleSide,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: this.uniforms,
      }),
    );
    this.mesh.renderOrder = 4;
  }

  /** Parade réussie : le bouclier éclate vers l'avant au lieu de s'éteindre. */
  burst(m: Mage): void {
    this.phase = 'burst';
    this.time = 0;
    this.uniforms.uOpen.value = 1;
    this.uniforms.uDull.value = 0;
    // Parade réussie dès la première image : le bouclier n'a pas encore été placé.
    setRuneElement(this.uniforms, m.element);
    this.place(m);
  }

  clear(): void {
    this.phase = 'off';
  }

  update(m: Mage | undefined, fx: Fx, dt: number): void {
    const u = this.uniforms;
    if (m && m.parry !== null) {
      this.phase = 'guard';
      const { parryWindow } = ELEMENTS[m.element];
      setRuneElement(u, m.element);
      u.uOpen.value = clamp01((m.parry + dt) / 0.075);
      u.uDull.value = clamp01((m.parry - parryWindow) / PARRY_RECOVERY);
      u.uBurst.value = 0;
      this.place(m);
      if (u.uDull.value === 0)
        fx.lights.add(
          _ahead
            .copy(this.mesh.position)
            .setY(m.pos.y + 0.4)
            .addScaledVector(_dir.set(Math.sin(m.yaw), 0, Math.cos(m.yaw)), 0.9),
          COLOR[m.element],
          6,
          0,
          6,
        );
    } else if (this.phase === 'guard') {
      // Disparu sans événement (touché, esquive) : il se brise tout de suite.
      this.phase = u.uDull.value > 0.6 ? 'off' : 'cancel';
    }
    if (this.phase === 'burst') {
      this.time += dt;
      u.uBurst.value = clamp01(this.time / BURST);
      if (this.time >= BURST) this.phase = 'off';
    } else if (this.phase === 'cancel') {
      u.uDull.value += dt * 6;
      if (u.uDull.value >= 1) this.phase = 'off';
    }
    this.mesh.visible = this.phase !== 'off';
  }

  private place(m: Mage): void {
    const open = easeOutBack(clamp01(this.uniforms.uOpen.value));
    const sag = smooth(0, 1, this.uniforms.uDull.value);
    this.mesh.position.set(
      m.pos.x + Math.sin(m.yaw) * DISTANCE,
      m.pos.y + 1.16 - 0.12 * sag,
      m.pos.z + Math.cos(m.yaw) * DISTANCE,
    );
    this.mesh.rotation.set(0.12 * sag - m.pitch * 0.4, m.yaw, 0, 'YXZ');
    this.mesh.scale.setScalar(RADIUS * (0.55 + 0.45 * open));
  }
}

export class Shields {
  readonly root = new THREE.Group();
  private readonly views: ShieldView[];

  constructor(private readonly fx: Fx) {
    const disc = new THREE.RingGeometry(0, 1.05, 36, 5);
    this.views = [new ShieldView(disc), new ShieldView(disc)];
    this.root.add(...this.views.map((v) => v.mesh));
  }

  burst(m: Mage): void {
    this.views[m.id]?.burst(m);
  }

  update(w: World, dt: number): void {
    this.views.forEach((v, i) => v.update(w.mages[i], this.fx, dt));
  }

  reset(): void {
    for (const v of this.views) v.clear();
  }
}
