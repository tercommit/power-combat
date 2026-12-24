/** Orbe de tempête : flotte au-dessus de la paume (+z), rubans tourbillonnants. */
import * as THREE from 'three';
import { ELEMENTS } from '../../sim/elements';
import { NOISE, Orbit, type Weapon, castPhase, disposeGroup, hdr, rand, smooth } from './common';

const { color, core } = ELEMENTS.wind;
/** Hauteur du centre de l'orbe au-dessus de la paume. */
const CENTER = 0.31;
const RADIUS = 0.19;
const RIBBONS = 15;
/** Les derniers rubans forment l'entonnoir entre la paume et l'orbe. */
const FUNNEL = 4;

/** Rubans placés entièrement dans le shader : un seul appel de dessin. */
function ribbons(shared: Record<string, THREE.IUniform>): THREE.Mesh {
  const strip = new THREE.PlaneGeometry(1, 1, 22, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = strip.index;
  geometry.setAttribute('position', strip.attributes.position);
  geometry.instanceCount = RIBBONS;
  const seeds = new Float32Array(RIBBONS * 4);
  const axes = new Float32Array(RIBBONS * 3);
  const axis = new THREE.Vector3();
  for (let i = 0; i < RIBBONS; i++) {
    const funnel = i >= RIBBONS - FUNNEL;
    seeds.set([rand(i), rand(i + 40), rand(i + 80), funnel ? 1 : 0], i * 4);
    axis.set(rand(i + 3) - 0.5, rand(i + 13) - 0.5, 0.55 + rand(i + 23) * 0.5).normalize();
    axis.toArray(axes, i * 3);
  }
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.setAttribute('axis', new THREE.InstancedBufferAttribute(axes, 3));
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: shared,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 seed;
        attribute vec3 axis;
        uniform float uTime, uSummon, uSpin, uRadius;
        varying float vAlong, vAlpha, vTint;
        void main() {
          float u = position.x + 0.5;
          vAlong = u;
          vTint = seed.y;
          // Chaque ruban arrive à son tour, de loin et en spirale.
          float k = clamp((uSummon - seed.x * 0.55) / 0.42, 0.0, 1.0);
          float ease = 1.0 - pow(1.0 - k, 3.0);
          vAlpha = smoothstep(0.0, 0.4, k);
          float angle = seed.y * 6.283 + uSpin * (0.7 + seed.z * 0.7) + u * (1.7 + seed.x * 1.6)
            - (1.0 - ease) * 5.0;
          float taper = sin(3.1416 * pow(u, 0.7));
          vec3 a, side, up;
          float r, h, width;
          if (seed.w > 0.5) {
            // Entonnoir : du creux de la main jusqu'au bas de l'orbe.
            a = vec3(0.0, 0.0, 1.0);
            float t = fract(seed.x + uTime * 0.5) * 0.5 + u * 0.5;
            h = -${CENTER.toFixed(2)} + 0.05 + t * 0.17;
            r = 0.02 + t * t * 0.11;
            width = 0.013;
            taper *= sin(3.1416 * clamp(t, 0.0, 1.0));
          } else {
            a = axis;
            float lat = (seed.z - 0.5) * 1.7 + sin(uTime * 1.3 + seed.x * 9.0) * 0.12;
            float wide = uRadius * (0.92 + seed.y * 0.42);
            h = sin(lat) * wide;
            r = cos(lat) * wide;
            width = 0.016 + seed.x * 0.02;
          }
          r += (1.0 - ease) * (0.9 + (1.0 - u) * 0.3);
          side = normalize(cross(a, vec3(0.31, 0.93, 0.17)));
          up = cross(a, side);
          vec3 p = side * cos(angle) * r + up * sin(angle) * r + a * h;
          // Le ruban vrille légèrement autour de sa trajectoire.
          vec3 outward = side * cos(angle) + up * sin(angle);
          vec3 across = normalize(a + outward * sin(u * 5.0 + uTime * 2.0 + seed.y * 6.0) * 0.6);
          p += across * position.y * 2.0 * width * taper * (1.0 + (1.0 - ease) * 1.5);
          p.z += ${CENTER.toFixed(2)};
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor, uCore;
        uniform float uGlow;
        varying float vAlong, vAlpha, vTint;
        void main() {
          // Bandes franches : la tête du ruban est la plus claire.
          float head = step(0.45, vAlong) * 0.5 + step(0.75, vAlong) * 0.5;
          vec3 c = mix(uColor, uCore, clamp(head * 0.75 + step(0.7, vTint) * 0.4, 0.0, 1.0));
          gl_FragColor = vec4(c * uGlow, vAlpha * (0.55 + 0.4 * head));
        }
      `,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

/** Bulle d'air : presque vide au centre, nuages qui tournent sur les bords. */
function bubble(shared: Record<string, THREE.IUniform>): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1, 2),
    new THREE.ShaderMaterial({
      uniforms: shared,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vView, vLocal;
        void main() {
          vLocal = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vView = mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        ${NOISE}
        uniform vec3 uColor, uCore;
        uniform float uSpin, uGlow, uSummon;
        varying vec3 vView, vLocal;
        void main() {
          vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
          float rim = pow(1.0 - abs(dot(n, normalize(vView))), 1.6);
          float a = uSpin * 0.8 + vLocal.z * 3.0;
          vec3 q = vec3(cos(a) * vLocal.x - sin(a) * vLocal.y, sin(a) * vLocal.x + cos(a) * vLocal.y, vLocal.z * 2.4);
          float cloud = smoothstep(0.5, 0.62, noise3(q * 2.6));
          vec3 c = mix(uColor * 0.5, uCore, cloud * 0.5 + rim * 0.4);
          gl_FragColor = vec4(c * uGlow * 0.8, (rim * 0.65 + cloud * 0.3) * smoothstep(0.5, 0.95, uSummon));
        }
      `,
    }),
  );
  mesh.position.z = CENTER;
  mesh.renderOrder = 2;
  return mesh;
}

export function createWindOrb(): Weapon {
  const root = new THREE.Group();
  const shared = {
    uTime: { value: 0 },
    uSummon: { value: 0 },
    uSpin: { value: 0 },
    uGlow: { value: 1 },
    uRadius: { value: RADIUS },
    uColor: { value: hdr('#35d6a4', 1.05) },
    uCore: { value: hdr('#b8ffe6', 1.05) },
  };
  const swirl = ribbons(shared);
  const shell = bubble(shared);
  const heart = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshBasicMaterial({ color: hdr(core, 1.6) }),
  );
  heart.position.z = CENTER;
  // Débris et feuilles emportés par le vent.
  const debris = new Orbit(
    new THREE.TetrahedronGeometry(1).scale(1, 0.35, 1.5),
    new THREE.MeshBasicMaterial({ color: hdr(color, 1.1) }),
    12,
    { z0: CENTER - 0.2, z1: CENTER + 0.18, radius: 0.32, size: 0.016, speed: 4.2 },
  );
  root.add(heart, shell, swirl, debris.mesh);

  const phase = { charge: 0, burst: 0 };
  return {
    root,
    update({ summon, cast, visible, time, dt }) {
      root.visible = visible;
      castPhase('wind', cast, phase);
      // L'orbe gonfle en chargeant, part avec le sort, puis se reforme.
      const since = phase.burst > 0 ? 1 - phase.burst : 1;
      const away = smooth(since / 0.16);
      const gone = phase.burst > 0 ? away * (1 - smooth((since - 0.35) / 0.6)) : 0;
      const formed = summon * (1 - gone);
      const swell = 1 + phase.charge * 0.55 + gone * 1.2;
      const fast = 5 + phase.charge * 14 + phase.burst * 9 + (1 - summon) * 6;
      // Poussé hors de la paume dans la direction du sort.
      const launch = since < 0.35 ? away * 0.9 : 0;
      shell.position.z = heart.position.z = CENTER + launch;
      swirl.position.z = debris.mesh.position.z = launch;
      shared.uTime.value = time;
      shared.uSummon.value = formed;
      shared.uSpin.value = (shared.uSpin.value + dt * fast) % 20000;
      shared.uGlow.value = 1 + phase.charge * 0.7 + phase.burst * 0.4;
      shared.uRadius.value = RADIUS * swell * (1 + 0.04 * Math.sin(time * 3));
      shell.scale.setScalar(Math.max(1e-4, RADIUS * 0.92 * swell * smooth(formed * 1.3 - 0.3)));
      const beat = 0.045 * (1 + 0.15 * Math.sin(time * 5)) * (1 + phase.charge * 0.8);
      heart.scale.setScalar(Math.max(1e-4, beat * smooth(formed * 2 - 0.8)));
      heart.rotation.set(time * 1.3, time * 1.9, 0);
      debris.update(formed, time, phase.charge * 0.6 - phase.burst * 0.7);
    },
    dispose: () => disposeGroup(root),
  };
}
