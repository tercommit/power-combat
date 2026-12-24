/**
 * Annonce au sol d'une zone sur le point de frapper, pendant la préparation :
 * cône de la bourrasque, couloir de la tornade ou emprise du rempart.
 */
import * as THREE from 'three';
import { flatAim } from '../../../sim/aim';
import { SPELLS, type SpellId, WALL_SIZE, ZONES } from '../../../sim/spells';
import type { World } from '../../../sim/world';
import { COLOR, NOISE, PREMULTIPLIED, clamp01, fxTime } from '../shared';

const SHAPE: Partial<Record<SpellId, number>> = { gust: 0, tornado: 1, rampart: 2 };
/** Largeur et longueur du plan, puis recul de son bord par rapport au mage. */
const SIZE = [
  [ZONES.gust.radius * 1.3, ZONES.gust.radius + 0.4, 0],
  [ZONES.tornado.radius * 2, 9, 0],
  [WALL_SIZE.halfWidth * 2 + 0.6, 1.4, 1.4],
];

const VERTEX = /* glsl */ `
uniform vec2 uSize;
varying vec2 vP;
void main() {
  vP = vec2(position.x * uSize.x, position.z * uSize.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vP.x, 0.0, vP.y, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform float uTime, uShape, uCharge, uFade;
uniform vec2 uSize;
uniform vec3 uColor;
varying vec2 vP;
${NOISE}
float edge(float d, float w) { return smoothstep(w + 0.03, w, abs(d)) + 0.35 * exp(-abs(d) * 7.0); }
void main() {
  float x = vP.x, z = vP.y, v = 0.0, shade = 0.0;
  if (uShape < 0.5) {
    // Cône : bord net, remplissage qui avance avec la charge, filets d'air vers l'avant.
    float r = length(vP), a = atan(x, z), h = 0.6761;
    float side = (h - abs(a)) * max(r, 0.3);
    float inside = step(0.0, side) * step(r, ${ZONES.gust.radius.toFixed(1)});
    float front = ${ZONES.gust.radius.toFixed(1)} * uCharge;
    v = inside * (edge(side, 0.03) + edge(${ZONES.gust.radius.toFixed(1)} - r, 0.04)) * 0.55;
    float lanes = smoothstep(0.62, 0.8, vnoise(vec2(a * 16.0, r * 0.8 - uTime * 7.0)));
    v += inside * step(r, front) * (0.07 + 0.3 * lanes + 0.8 * exp(-(front - r) * 3.0));
    v *= smoothstep(0.6, 1.4, r);
    shade = inside * 0.25;
  } else if (uShape < 1.5) {
    // Couloir : chevrons qui défilent dans la largeur dangereuse.
    float k = clamp(z / uSize.y, 0.0, 1.0);
    float half_ = 1.2 + 0.5 * k;
    float s = abs(fract(z * 0.55 + abs(x) * 0.4 - uTime * 2.4) - 0.5);
    v = smoothstep(0.17, 0.1, s) * smoothstep(half_, half_ - 0.3, abs(x)) * 0.6;
    v += edge(abs(x) - half_, 0.025) * 0.4;
    v *= smoothstep(1.0, 0.35, k) * smoothstep(0.7, 1.3, z) * smoothstep(0.0, 0.12, uCharge * 1.1 - k);
    shade = 0.0;
  } else {
    // Emprise du mur : le sol se craquelle dans un rectangle.
    vec2 q = abs(vec2(x, z - uSize.y * 0.5)) - vec2(uSize.x * 0.5 - 0.3, 0.32);
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    float crack = smoothstep(0.05, 0.0, abs(fbm(vP * 3.0) - 0.45));
    v = (edge(d, 0.025) * 0.7 + step(d, 0.0) * (0.25 + 1.4 * crack)) * step(abs(x), uSize.x * 0.5 * uCharge * 1.2);
    shade = step(d, 0.0) * 0.45;
  }
  v *= 0.5 + 0.5 * uCharge;
  gl_FragColor = vec4(uColor * v * uFade, shade * uFade);
}`;

export class GroundMarks {
  readonly root = new THREE.Group();
  /** Une annonce par mage. */
  private readonly marks;

  constructor(private readonly spells: SpellId[]) {
    const plane = new THREE.PlaneGeometry(1, 1, 8, 12).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
    this.marks = [0, 1].map(() => {
      const uniforms = {
        uTime: fxTime,
        uShape: { value: 0 },
        uCharge: { value: 0 },
        uFade: { value: 0 },
        uSize: { value: new THREE.Vector2(1, 1) },
        uColor: { value: new THREE.Color() },
      };
      const mesh = new THREE.Mesh(
        plane,
        new THREE.ShaderMaterial({
          ...PREMULTIPLIED,
          vertexShader: VERTEX,
          fragmentShader: FRAGMENT,
          uniforms,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        }),
      );
      mesh.renderOrder = 2;
      this.root.add(mesh);
      return { mesh, uniforms };
    });
  }

  update(w: World, dt: number): void {
    this.marks.forEach(({ mesh, uniforms: u }, i) => {
      const m = w.mages[i];
      const cast = m?.cast;
      const shape = cast && !cast.released && this.spells.includes(cast.spell) && SHAPE[cast.spell];
      if (typeof shape === 'number') {
        const [width, length, start] = SIZE[shape];
        const dir = flatAim(w, m);
        mesh.position.set(m.pos.x + dir.x * start, 0.055, m.pos.z + dir.z * start);
        mesh.rotation.y = Math.atan2(dir.x, dir.z);
        u.uShape.value = shape;
        u.uSize.value.set(width, length);
        u.uColor.value.copy(COLOR[m.element]);
        u.uCharge.value = clamp01(cast!.time / SPELLS[cast!.spell].windup);
        u.uFade.value = 1;
      } else u.uFade.value = Math.max(0, u.uFade.value - dt * 6);
      mesh.visible = u.uFade.value > 0;
    });
  }

  reset(): void {
    for (const { uniforms } of this.marks) uniforms.uFade.value = 0;
  }
}
