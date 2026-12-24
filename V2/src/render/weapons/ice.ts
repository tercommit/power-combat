/** Lance de cristal : segments facettés translucides, givre et éclats flottants. */
import * as THREE from 'three';
import { ELEMENTS } from '../../sim/elements';
import {
  Motes,
  NOISE,
  Orbit,
  type Piece,
  Pieces,
  type Weapon,
  castPhase,
  disposeGroup,
  hdr,
} from './common';

const { color, core } = ELEMENTS.ice;

/** Prisme hexagonal terminé par deux pointes, inscrit dans un cube unité le long de z. */
function crystal(taper: number, sides = 6): THREE.BufferGeometry {
  const profile = [
    [0, -0.5],
    [0.36, -0.5 + taper * 0.5],
    [0.5, 0.5 - taper],
    [0, 0.5],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(profile, sides).rotateX(Math.PI / 2);
}

/** Cristal : facettes franches, bords lumineux, veines internes et reflets. */
export function iceMaterial(glow: { value: number }, time: { value: number }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uGlow: glow,
      uTime: time,
      uDeep: { value: new THREE.Color('#1553a8') },
      uColor: { value: new THREE.Color(color) },
      uCore: { value: hdr(core, 1) },
    },
    transparent: true,
    vertexShader: /* glsl */ `
      varying vec3 vView;
      varying vec3 vLocal;
      void main() {
        vec4 p = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        vLocal = p.xyz;
        vec4 mv = modelViewMatrix * p;
        vView = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      uniform float uGlow, uTime;
      uniform vec3 uDeep, uColor, uCore;
      varying vec3 vView, vLocal;
      void main() {
        vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
        vec3 v = normalize(-vView);
        float facing = abs(dot(n, v));
        float light = 0.5 + 0.5 * dot(n, normalize(vec3(-0.45, 0.8, 0.4)));
        vec3 c = mix(uDeep, uColor * 0.95, smoothstep(0.2, 0.95, light));
        // Veines de givre prises dans la masse.
        float vein = noise3(vLocal * vec3(26.0, 26.0, 9.0));
        c = mix(c, uCore, smoothstep(0.62, 0.8, vein) * 0.55);
        float rim = pow(1.0 - facing, 2.0);
        c += uColor * rim * (0.7 + uGlow);
        // Un reflet glisse le long de la lance.
        float sweep = fract(vLocal.z * 0.45 - uTime * 0.28);
        c += uCore * smoothstep(0.93, 1.0, sweep) * smoothstep(0.35, 0.9, light) * 1.6;
        c += uCore * pow(max(0.0, light), 14.0) * 0.9 + uColor * uGlow * 0.6;
        gl_FragColor = vec4(c, mix(0.68, 0.96, max(rim, light * 0.7)));
      }
    `,
  });
}

/** Hampe : cristaux qui se chevauchent, de la queue vers la pointe. */
const SHAFT: Piece[] = [
  { pos: [0, 0, -0.72], scale: [0.05, 0.05, 0.46], rot: [Math.PI, 0, 0.2], delay: 0.1 },
  { pos: [0, 0, -0.34], scale: [0.052, 0.052, 0.52], rot: [0, 0, 0.7], delay: 0.04 },
  { pos: [0, 0, 0], scale: [0.056, 0.056, 0.5], rot: [0, 0, 0.1], delay: 0 },
  { pos: [0, 0, 0.34], scale: [0.058, 0.058, 0.52], rot: [0, 0, 0.5], delay: 0.1 },
  { pos: [0, 0, 0.66], scale: [0.068, 0.068, 0.46], rot: [0, 0, 0.9], delay: 0.2 },
];
/** Fer de lance et couronne d'éclats. */
const HEAD: Piece[] = [
  { pos: [0, 0, 1.12], scale: [0.09, 0.2, 0.72], delay: 0.5, open: 0 },
  ...[0, 1, 2, 3, 4].map((i): Piece => {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const long = i % 2 ? 0.2 : 0.3;
    return {
      pos: [Math.cos(a) * 0.075, Math.sin(a) * 0.075, 0.82 + long * 0.15],
      scale: [0.05, 0.05, long],
      rot: [-Math.sin(a) * 0.55, Math.cos(a) * 0.55, 0],
      delay: 0.36 + i * 0.05,
      open: 0.05,
    };
  }),
  // Petites pousses près de la main et à la queue.
  { pos: [0.035, 0.02, 0.3], scale: [0.03, 0.03, 0.15], rot: [0, 0.6, 0], delay: 0.44 },
  { pos: [-0.03, 0.03, 0.44], scale: [0.03, 0.03, 0.14], rot: [-0.5, -0.5, 0], delay: 0.48 },
  {
    pos: [0.02, -0.04, -0.5],
    scale: [0.035, 0.035, 0.17],
    rot: [0.6 + Math.PI, 0, 0],
    delay: 0.52,
  },
];

export function createIceLance(): Weapon {
  const root = new THREE.Group();
  const glow = { value: 0 };
  const time = { value: 0 };
  const shaft = new Pieces(crystal(0.22), iceMaterial(glow, time), SHAFT);
  const head = new Pieces(crystal(0.62), iceMaterial(glow, time), HEAD, 0.9);

  // Filament lumineux qui se devine à travers la glace.
  const filament = new THREE.Mesh(
    crystal(0.5, 4).scale(0.02, 0.045, 1.9).translate(0, 0, 0.33),
    new THREE.MeshBasicMaterial({ color: hdr(color, 1.6) }),
  );
  filament.frustumCulled = false;
  filament.renderOrder = -1;

  const shards = new Orbit(new THREE.OctahedronGeometry(1), iceMaterial(glow, time), 9, {
    z0: 0.55,
    z1: 1.35,
    radius: 0.2,
    size: 0.026,
    speed: 1.1,
  });
  // Givre : flocons qui tombent doucement de la lance.
  const frost = new Motes(
    new THREE.TetrahedronGeometry(1),
    new THREE.MeshBasicMaterial({ color: hdr(core, 1.3) }),
    40,
    {
      z0: -0.5,
      z1: 1.35,
      radius: 0.07,
      rise: -0.45,
      drift: 0.12,
      life: 1.3,
      size: 0.011,
      rate: 20,
    },
  );
  root.add(filament, shaft.mesh, head.mesh, shards.mesh, frost.mesh);

  const phase = { charge: 0, burst: 0 };
  return {
    root,
    update({ summon, cast, visible, time: t, dt }) {
      root.visible = visible;
      castPhase('ice', cast, phase);
      time.value = t;
      // Éclat blanc quand les morceaux se soudent, puis pulsation lente.
      const weld = Math.max(0, 1 - Math.abs(summon - 0.9) * 7) * 0.8;
      glow.value = 0.18 + 0.1 * Math.sin(t * 2) + weld + phase.charge * 0.9;
      shaft.update(summon);
      head.update(summon, phase.charge);
      filament.scale.setScalar(Math.max(1e-4, (summon - 0.35) / 0.65));
      shards.update(summon, t, phase.charge);
      frost.update(root, summon, summon < 1 ? 2.5 : 1 + phase.charge * 3, dt);
    },
    dispose: () => disposeGroup(root),
  };
}
