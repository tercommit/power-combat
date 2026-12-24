/** Phénix : grand oiseau de feu articulé, et bande de sol embrasée derrière lui. */
import * as THREE from 'three';
import { ZONES } from '../../../sim/spells';
import { ARENA_RADIUS, type SimEvent, type Zone } from '../../../sim/world';
import type { Fx } from '../context';
import { FIRE_EMBER, FIRE_FLOAT } from './styles';
import { Shape, type Style } from '../particles';
import { COLOR, NOISE, clamp01, fxTime, hdr, rand, smooth } from '../shared';
import { type Frame, HASH, UltimateView, seeded, shader } from './common';

const { life: LIFE, radius: HALF_WIDTH } = ZONES.phoenix;
/** Vitesse de la zone dans la simulation (zones.ts, openZone). */
const SPEED = 14;
const LENGTH = SPEED * LIFE;
const BURN = 2.1;
const TONGUES = 150;

const WAKE: Style = {
  shape: Shape.Flame,
  color: hdr('#ff4a0e', 0.7),
  opacity: 0.5,
  life: 0.45,
  size: [0.18, 0.4],
  gravity: -2,
  drag: 2,
};

type P = [number, number, number];

/**
 * Plumes et facettes. aPlume : x = 0 à la racine et 1 à la pointe, y = 1 pour la
 * queue, z = teinte propre à la plume, w = chaleur du corps.
 */
class BirdBuilder {
  private readonly position: number[] = [];
  private readonly plume: number[] = [];

  private vertex(p: P, info: number[]): void {
    this.position.push(...p);
    this.plume.push(...info);
  }

  /** Plume pliée le long de son axe : deux pans qui accrochent différemment la lumière. */
  feather(root: P, tip: P, width: number, tail: number, tint: number, heat = 0, from = 0): void {
    const a = new THREE.Vector3(...root);
    const d = new THREE.Vector3(...tip).sub(a);
    const side = new THREE.Vector3(d.z, 0, -d.x).normalize().multiplyScalar(width);
    const profile = tail ? [0.35, 0.3, 0.26, 0.24, 0.3, 0.9, 0] : [0.45, 0.85, 1, 0.92, 0.62, 0];
    const at = (i: number, s: number): [P, number[]] => {
      const k = i / (profile.length - 1);
      const w = profile[i] * s;
      return [
        [
          a.x + d.x * k + side.x * w,
          a.y + d.y * k - Math.abs(s) * width * 0.25,
          a.z + d.z * k + side.z * w,
        ],
        [from + (1 - from) * k, tail, tint, heat],
      ];
    };
    for (let i = 0; i < profile.length - 1; i++)
      for (const s of [-1, 1])
        for (const [j, side_] of [
          [i, 0],
          [i, s],
          [i + 1, s],
          [i, 0],
          [i + 1, s],
          [i + 1, 0],
        ])
          this.vertex(...at(j, side_));
  }

  solid(g: THREE.BufferGeometry, tint: number, heat: number): void {
    const part = g.index ? g.toNonIndexed() : g;
    const p = part.getAttribute('position');
    for (let i = 0; i < p.count; i++)
      this.vertex([p.getX(i), p.getY(i), p.getZ(i)], [0, 0, tint, heat]);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('aPlume', new THREE.Float32BufferAttribute(this.plume, 4));
    return g;
  }
}

/** Oiseau tourné vers +z, ailes étendues sur x, envergure d'environ 7 m. */
function birdGeometry(): THREE.BufferGeometry {
  const b = new BirdBuilder();
  const tube = (points: P[], radii: number[], sides = 7) => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const steps = 10;
    const g = new THREE.TubeGeometry(curve, steps, 1, sides);
    const p = g.getAttribute('position');
    const center = new THREE.Vector3();
    for (let i = 0; i <= steps; i++) {
      const k = (i / steps) * (radii.length - 1);
      const j = Math.min(radii.length - 2, Math.floor(k));
      const r = radii[j] + (radii[j + 1] - radii[j]) * (k - j);
      curve.getPointAt(i / steps, center);
      for (let s = 0; s <= sides; s++) {
        const n = i * (sides + 1) + s;
        p.setXYZ(
          n,
          center.x + (p.getX(n) - center.x) * r,
          center.y + (p.getY(n) - center.y) * r,
          center.z + (p.getZ(n) - center.z) * r,
        );
      }
    }
    return g;
  };
  b.solid(
    tube(
      [
        [0, 0.02, -1.15],
        [0, -0.04, -0.4],
        [0, -0.02, 0.35],
        [0, 0.12, 0.95],
        [0, 0.42, 1.35],
        [0, 0.62, 1.7],
      ],
      [0.05, 0.3, 0.44, 0.4, 0.2, 0.17, 0.14],
    ),
    0.4,
    1,
  );
  b.solid(
    new THREE.IcosahedronGeometry(0.235, 0).scale(0.85, 0.9, 1.2).translate(0, 0.68, 1.8),
    0.9,
    1,
  );
  // Bec crochu : deux cônes.
  b.solid(new THREE.ConeGeometry(0.12, 0.42, 4).rotateX(1.75).translate(0, 0.66, 2.2), 0, 2);
  b.solid(new THREE.ConeGeometry(0.07, 0.22, 4).rotateX(2.7).translate(0, 0.56, 2.38), 0, 2);
  for (const s of [-1, 1])
    b.solid(
      new THREE.OctahedronGeometry(0.06).scale(0.5, 0.8, 1.5).translate(s * 0.19, 0.74, 1.93),
      0,
      3,
    );
  for (let i = 0; i < 7; i++) {
    const s = i / 3 - 1;
    b.feather(
      [s * 0.08, 0.84, 1.75],
      [s * 0.5, 1.5 - Math.abs(s) * 0.25, 0.85 - (1 - Math.abs(s)) * 0.35],
      0.07,
      0,
      0.5 + 0.4 * (i % 2),
      0.3,
    );
  }

  const shoulder = new THREE.Vector3(0.22, 0.1, 0.55);
  const elbow = new THREE.Vector3(1.15, 0.1, 0.95);
  const hand = new THREE.Vector3(2.15, 0.1, 0.6);
  const v = new THREE.Vector3();
  for (const s of [-1, 1]) {
    b.solid(
      tube(
        [shoulder, elbow, hand].map((p) => [p.x * s, p.y, p.z] as P),
        [0.24, 0.17, 0.12, 0.05],
        5,
      ),
      0.6,
      0.9,
    );
    // Trois rangs : rémiges, secondaires, couvertures (plus courtes, plus claires).
    const rows: [number, number, number, number, number][] = [
      [15, 1.75, 0.2, 0, 0],
      [13, 1.0, 0.17, 0.05, 0.25],
      [11, 0.5, 0.14, 0.1, 0.5],
    ];
    for (const [count, length, width, y, heat] of rows)
      for (let i = 0; i < count; i++) {
        const k = i / (count - 1);
        if (k < 0.5) v.lerpVectors(shoulder, elbow, k * 2);
        else v.lerpVectors(elbow, hand, k * 2 - 1);
        // Les plumes s'ouvrent en éventail vers le bout de l'aile.
        const fan = 0.12 + 1.35 * k ** 2.2;
        const l = length * (0.72 + 0.5 * Math.sin(k * 2.4));
        b.feather(
          [v.x * s, v.y + y, v.z + 0.05],
          [(v.x + Math.sin(fan) * l) * s, v.y + y * 0.4, v.z - Math.cos(fan) * l],
          width,
          0,
          i % 2 ? 0.75 : 0.25,
          heat,
        );
      }
  }
  // Longues plumes de queue terminées par un œil.
  for (let i = 0; i < 9; i++) {
    const s = i / 4 - 1;
    const long = i % 2 === 0;
    const l = (long ? 4.3 : 2.6) * (1 - 0.22 * Math.abs(s));
    b.feather(
      [s * 0.1, 0.02 + (i % 2) * 0.03, -0.95],
      [Math.sin(s * 0.5) * l, 0.05, -0.95 - Math.cos(s * 0.5) * l],
      long ? 0.22 : 0.17,
      1,
      long ? 0.8 : 0.3,
      0.1,
    );
  }
  return b.build();
}

const BIRD_VERTEX = /* glsl */ `
attribute vec4 aPlume;
uniform float uTime, uFlap, uSpread, uTail;
varying vec4 vPlume;
varying vec3 vView, vLocal;
void main() {
  vec3 p = position;
  // Aile à deux articulations ; le bout suit avec un léger retard.
  float side = sign(p.x), s = max(0.0, abs(p.x) - 0.22);
  if (aPlume.y < 0.5 && s > 0.0) {
    float inner = min(s, 0.95), outer = s - inner;
    float a = 0.18 + 0.62 * sin(uFlap);
    float b = a + 0.12 + 0.7 * sin(uFlap - 1.15) - 0.25 * aPlume.x;
    a = mix(1.35, a, uSpread);
    b = mix(2.6, b, uSpread);
    float lift = p.y;
    p.x = side * (0.22 + inner * cos(a) + outer * cos(b));
    p.y = inner * sin(a) + outer * sin(b) + lift;
    p.z -= outer * 0.12 * sin(uFlap - 1.0) + (1.0 - uSpread) * s * 0.5;
  }
  if (aPlume.y > 0.5) {
    float k = aPlume.x * aPlume.x;
    // Repliée au décollage : elle ne balaie pas la caméra.
    p.z = -0.95 + (p.z + 0.95) * uTail;
    p.x *= 0.4 + 0.6 * uTail;
    p.y += sin(uTime * 5.0 + p.z * 1.1 + p.x) * 0.4 * k + 0.15 * k;
    p.x += sin(uTime * 3.7 + p.z * 0.9) * 0.35 * k;
  }
  // Le corps réagit aux battements.
  p.y -= 0.16 * sin(uFlap);
  vLocal = position;
  vPlume = aPlume;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const BIRD_FRAGMENT = /* glsl */ `
uniform float uTime, uForm;
varying vec4 vPlume;
varying vec3 vView, vLocal;
${NOISE}
void main() {
  float t = clamp(vPlume.x, 0.0, 1.0), heat = vPlume.w;
  float n = fbm(vLocal.xz * 2.6 + vec2(vPlume.z * 7.0, uTime * 5.0));
  // Pointes rongées par les flammes ; formation et dissolution par le même bruit.
  if (heat < 1.5 && t + n * 0.55 > 1.22) discard;
  if (n * 0.8 + 0.1 > uForm) discard;
  // Trop près de la caméra, l'oiseau s'efface par petits trous.
  if (hash21(floor(gl_FragCoord.xy)) > smoothstep(0.6, 2.2, -vView.z)) discard;
  vec3 normal = normalize(cross(dFdx(vView), dFdy(vView)));
  float facet = 0.5 + 0.5 * pow(abs(dot(normal, normalize(vec3(0.3, 0.8, 0.45)))), 1.5);
  float glow = clamp(1.0 - t * 1.05 + (n - 0.5) * 0.5 + heat * 0.25, 0.0, 1.2);
  vec3 color = mix(vec3(0.4, 0.015, 0.006), vec3(0.95, 0.1, 0.01), smoothstep(0.0, 0.4, glow));
  color = mix(color, vec3(1.25, 0.3, 0.02), smoothstep(0.35, 0.85, glow));
  color = mix(color, vec3(1.35, 0.55, 0.07), smoothstep(0.85, 1.25, glow));
  // Poitrail : plumage dégradé, plus sombre dessous.
  if (heat > 0.8 && heat < 1.5) color *= mix(vec3(0.7, 0.2, 0.1), vec3(1.1, 0.95, 0.9), smoothstep(-0.25, 0.75, vLocal.y - vLocal.z * 0.2 + n * 0.3));
  color *= 0.75 + 0.5 * vPlume.z;
  if (vPlume.y > 0.5) {
    // Œil des plumes de queue.
    float eye = smoothstep(0.1, 0.03, abs(t - 0.84));
    color = mix(color, vec3(1.8, 0.8, 0.12), eye);
  }
  if (heat > 1.5) color = vec3(0.95, 0.55, 0.12);
  if (heat > 2.5) color = vec3(4.0, 3.6, 2.4);
  // Liseré incandescent au bord de la dissolution.
  color += vec3(1.8, 0.6, 0.08) * smoothstep(0.08, 0.0, uForm - n * 0.8 - 0.1);
  gl_FragColor = vec4(color * facet, 1.0);
}`;

/** Sol embrasé : x = travers, y = distance parcourue depuis le départ. */
const TRAIL_VERTEX = /* glsl */ `
varying vec2 vT;
void main() {
  vT = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const TRAIL_FRAGMENT = /* glsl */ `
uniform float uTime, uFront, uFade;
varying vec2 vT;
${NOISE}
void main() {
  float since = (uFront - vT.y) / ${SPEED.toFixed(1)};
  if (since < 0.0) discard;
  float n = fbm(vT * 1.1), fine = fbm(vT * 3.2 + vec2(0.0, uTime * 0.4));
  float edge = ${HALF_WIDTH.toFixed(2)} * (0.86 + 0.3 * n);
  float body = smoothstep(edge, edge - 0.45, abs(vT.x)) * smoothstep(0.0, 2.0, vT.y) * smoothstep(${LENGTH.toFixed(1)}, ${(LENGTH - 4).toFixed(1)}, vT.y);
  float life = max(0.0, 1.0 - since / ${BURN.toFixed(2)});
  float vein = smoothstep(0.1, 0.0, abs(fine - 0.48));
  float pool = smoothstep(0.42, 0.7, fine + life * 0.22);
  vec3 glow = vec3(1.5, 0.26, 0.02) * (vein * 0.9 * life + pool * life * life * 0.9);
  glow += vec3(1.9, 0.75, 0.1) * exp(-since * 12.0) * (0.1 + 0.6 * fine);
  glow += vec3(1.4, 0.3, 0.03) * smoothstep(0.35, 0.0, abs(abs(vT.x) - edge + 0.2)) * life * 0.8;
  float out_ = body * (1.0 - uFade);
  gl_FragColor = vec4(glow * out_, 0.72 * out_ * smoothstep(0.0, 0.1, since));
}`;

/** Langues de feu dressées sur la bande. */
const TONGUE_VERTEX = /* glsl */ `
attribute float aSeed;
uniform float uTime, uFront;
varying vec4 vF;
${HASH}
void main() {
  float d = h1(aSeed) * ${LENGTH.toFixed(1)} + 0.5;
  float x = h1(aSeed + 3.0) * 2.0 - 1.0;
  // Plus nombreuses au bord : le chemin de l'oiseau reste dessiné, le milieu reste lisible.
  x = sign(x) * pow(abs(x), 0.45) * ${(HALF_WIDTH - 0.15).toFixed(2)};
  float since = (uFront - d) / ${SPEED.toFixed(1)};
  float k = since / (${BURN.toFixed(2)} * (0.55 + 0.45 * h1(aSeed + 5.0)));
  if (k <= 0.0 || k >= 1.0) { gl_Position = vec4(2, 2, 2, 1); return; }
  float grow = smoothstep(0.0, 0.08, k) * (1.0 - k);
  float h = (0.55 + 0.75 * h1(aSeed + 7.0)) * (0.35 + 0.65 * grow) * smoothstep(0.0, 0.05, k) * smoothstep(1.0, 0.75, k);
  vec4 mv = modelViewMatrix * vec4(x, 0.0, d, 1.0);
  mv.xy += vec2(position.x * 0.34 * h, position.y * h);
  gl_Position = projectionMatrix * mv;
  vF = vec4(position.xy, aSeed, k);
}`;
const TONGUE_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec4 vF;
${NOISE}
void main() {
  float y = clamp(vF.y, 0.0, 1.0);
  float sway = (vnoise(vec2(vF.z * 3.0, y * 2.2 - uTime * 4.5)) - 0.5) * 1.3 * y;
  float w = sqrt(min(1.0, y * 6.0)) * (1.0 - y) * 0.95;
  float body = w - abs(vF.x + sway);
  float a = smoothstep(0.0, 0.12, body);
  if (a < 0.01) discard;
  vec3 c = mix(vec3(1.2, 0.12, 0.01), vec3(1.8, 0.62, 0.06), smoothstep(0.0, 0.4, body));
  c = mix(c, vec3(2.0, 1.2, 0.35), smoothstep(0.35, 0.75, body));
  gl_FragColor = vec4(c * a * 0.8, a * 0.7);
}`;

export function phoenixShapes() {
  return {
    bird: birdGeometry(),
    trail: new THREE.PlaneGeometry(HALF_WIDTH * 2.5, LENGTH, 6, 48)
      .rotateX(-Math.PI / 2)
      .translate(0, 0, LENGTH / 2),
    tongues: seeded(new THREE.PlaneGeometry(2, 1, 2, 5).translate(0, 0.5, 0), TONGUES),
  };
}

const _p = new THREE.Vector3();

export class PhoenixView extends UltimateView {
  readonly spell = 'phoenix';
  protected readonly outro = BURN;
  protected override readonly forming = true;
  private readonly bird: THREE.Mesh;
  private readonly ground = new THREE.Group();
  private readonly uniforms = {
    uTime: fxTime,
    uFlap: { value: 0 },
    uSpread: { value: 1 },
    uForm: { value: 1 },
    uTail: { value: 1 },
    uFront: { value: 0 },
    uFade: { value: 0 },
  };
  /** Point de départ de la zone, à l'âge 0. */
  private readonly origin = new THREE.Vector3();
  private emit = 0;

  constructor(fx: Fx, shapes: ReturnType<typeof phoenixShapes>) {
    super(fx);
    const { uniforms } = this;
    this.bird = new THREE.Mesh(shapes.bird, shader(uniforms, BIRD_VERTEX, BIRD_FRAGMENT, true));
    const trail = new THREE.Mesh(shapes.trail, shader(uniforms, TRAIL_VERTEX, TRAIL_FRAGMENT));
    trail.position.y = 0.045;
    trail.renderOrder = 1;
    const tongues = new THREE.Mesh(
      shapes.tongues,
      shader(uniforms, TONGUE_VERTEX, TONGUE_FRAGMENT),
    );
    tongues.renderOrder = 4;
    this.ground.add(trail, tongues);
    this.root.add(this.bird, this.ground);
  }

  protected start(z: Zone): void {
    this.origin.set(z.pos.x - z.vel.x * z.age, 0, z.pos.z - z.vel.z * z.age);
    this.ground.position.copy(this.origin);
    this.ground.rotation.y = z.yaw;
    this.fx.shake(0.06);
  }

  hit(e: Extract<SimEvent, { type: 'hit' }>): void {
    const { particles, lights } = this.fx;
    particles.burst(e.pos, FIRE_EMBER, 50, 8, 3, 0.4);
    particles.burst(e.pos, WAKE, 14, 3.5, 1.5, 0.5);
    lights.add(e.pos, COLOR.fire, 40, 0.7, 14);
    this.fx.shake(0.12);
  }

  protected animate({ by, windup, zone, age, dt }: Frame): void {
    const u = this.uniforms;
    const { bird } = this;
    const flying = zone !== undefined;
    bird.visible = flying || windup > 0.25;
    this.ground.visible = age > 0 && this.leaving < 1;
    u.uFront.value = age * SPEED;
    u.uFade.value = smooth(0.7, 1, this.leaving);
    if (!bird.visible) return;

    // Né au-dessus du mage ailes repliées, il se déploie puis plonge sur sa trajectoire.
    const yaw = zone?.yaw ?? by.yaw;
    const born = clamp01((windup - 0.25) / 0.75);
    const above = 3.3 + 0.35 * Math.sin(born * Math.PI);
    bird.position.set(by.pos.x, by.pos.y + (flying ? 3.3 : above), by.pos.z);
    let pitch = -0.5;
    let scale = 0.35 + 0.65 * smooth(0, 1, born);
    if (zone) {
      const join = smooth(0, 0.36, age);
      // Il ne remonte vers le ciel qu'en quittant l'arène : au-dedans, il frappe encore.
      const out = (zone.pos.x * zone.vel.x + zone.pos.z * zone.vel.z) / SPEED;
      const climb = smooth(ARENA_RADIUS - 2, ARENA_RADIUS + 9, out);
      _p.set(zone.pos.x, 1.75 + 7 * climb * climb, zone.pos.z);
      bird.position.lerp(_p, join);
      pitch = 0.2 * Math.sin(join * Math.PI) - 0.55 * climb;
      scale = 1;
    }
    u.uForm.value = zone ? 1.1 - 1.1 * smooth(LIFE - 0.45, LIFE, age) : 0.1 + born;
    u.uSpread.value = zone ? 1 : smooth(0.35, 0.95, born);
    u.uFlap.value += dt * (flying ? 11 : 7);
    u.uTail.value = zone ? 0.3 + 0.7 * smooth(0.25, 0.6, age) : 0.75 - 0.45 * smooth(0.7, 1, born);
    bird.scale.setScalar(scale);
    bird.rotation.set(pitch, yaw, 0, 'YXZ');

    const { particles, lights } = this.fx;
    lights.add(bird.position, COLOR.fire, flying ? 22 : 4 + 10 * born, 0, 15);
    this.emit += dt * (flying ? 170 : 50);
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    while (this.emit > 1) {
      this.emit--;
      const x = rand(-1, 1) * 2.6 * u.uSpread.value * scale;
      const back = rand(-0.8, 2.2);
      const style = Math.random() < 0.3 ? WAKE : Math.random() < 0.6 ? FIRE_EMBER : FIRE_FLOAT;
      particles.emit(
        bird.position.x + cos * x - sin * back,
        bird.position.y + rand(-0.4, 0.6),
        bird.position.z - sin * x - cos * back,
        (flying ? sin * 4 : 0) + rand(-0.6, 0.6),
        rand(-0.8, 0.8),
        (flying ? cos * 4 : 0) + rand(-0.6, 0.6),
        style,
      );
    }
  }
}
