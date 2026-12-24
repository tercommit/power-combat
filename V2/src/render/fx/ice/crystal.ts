/** Matière commune de la glace : cristaux à facettes et particules de givre. */
import * as THREE from 'three';
import { Shape, type Style } from '../particles';
import { fxTime, hdr } from '../shared';

export const ICE_FLAKE: Style = {
  shape: Shape.Flake,
  color: hdr('#8fdcff', 2.2),
  opacity: 0.2,
  life: 0.9,
  size: [0.05, 0.02],
  gravity: 3,
  drag: 1.5,
};
export const ICE_GLINT: Style = {
  shape: Shape.Glint,
  color: hdr('#8fd8ff', 1.5),
  life: 0.7,
  size: [0.16, 0.02],
  gravity: 0.3,
  drag: 2,
};
export const ICE_MIST: Style = {
  shape: Shape.Smoke,
  color: hdr('#8cc4e6', 0.34),
  opacity: 0.3,
  life: 2,
  size: [0.4, 1.15],
  gravity: 0,
  drag: 1.8,
};

/** Couleur d'une facette ; attend vView, et h = hauteur dans le cristal. */
export const CRYSTAL = /* glsl */ `
vec3 crystal(vec3 view, float h, out float facing) {
  vec3 n = normalize(cross(dFdx(view), dFdy(view)));
  vec3 e = normalize(-view);
  facing = clamp(abs(dot(n, e)), 0.0, 1.0);
  vec3 light = normalize(vec3(-0.4, 0.8, 0.45));
  float diffuse = 0.5 + 0.5 * dot(n, light);
  float spec = pow(max(0.0, dot(reflect(-light, n), e)), 14.0);
  vec3 color = mix(vec3(0.012, 0.10, 0.30), vec3(0.12, 0.46, 0.85), diffuse * diffuse * 0.85);
  color += vec3(0.07, 0.38, 0.75) * pow(1.0 - facing, 2.0);
  color += vec3(0.8, 0.95, 1.0) * spec * 0.9;
  return color + vec3(0.10, 0.45, 0.9) * smoothstep(0.35, 1.0, h) * 0.45;
}`;

/**
 * Cristal opaque, sans éclairage de scène. `animated` : chaque instance porte aBirth
 * (naissance, durée) et jaillit puis disparaît. Avec aGlow, elle s'illumine (0 à 1).
 */
export const crystalMaterial = (animated: boolean, glow = false): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    defines: { ...(animated ? { ANIMATED: '' } : {}), ...(glow ? { GLOW: '' } : {}) },
    uniforms: { uTime: fxTime },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vView;
      varying float vH;
      varying float vFlash;
      #ifdef ANIMATED
        attribute vec2 aBirth;
      #endif
      #ifdef GLOW
        attribute float aGlow;
      #endif
      void main() {
        vec3 p = position;
        vH = position.y;
        vFlash = 0.0;
        #ifdef GLOW
          vFlash = aGlow;
        #endif
        #ifdef ANIMATED
          float t = uTime - aBirth.x;
          if (t < 0.0 || t > aBirth.y) { gl_Position = vec4(2, 2, 2, 1); return; }
          float k = min(1.0, t / 0.17) - 1.0;
          p *= max(0.02, 1.0 + 2.7 * k * k * k + 1.7 * k * k);
          p *= smoothstep(0.0, 0.2, aBirth.y - t);
          vFlash = exp(-t * 6.0);
        #endif
        #ifdef USE_INSTANCING
          p = (instanceMatrix * vec4(p, 1.0)).xyz;
        #endif
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vView = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vView;
      varying float vH;
      varying float vFlash;
      ${CRYSTAL}
      void main() {
        float facing;
        vec3 color = crystal(vView, vH, facing);
        gl_FragColor = vec4(color + vec3(0.10, 0.5, 1.0) * vFlash * 0.7, 1.0);
      }`,
  });

const lathe = (points: [number, number][], sides: number) =>
  new THREE.LatheGeometry(
    points.map(([x, y]) => new THREE.Vector2(x, y)),
    sides,
  );

/** Pic planté au sol (base en y = 0, pointe en y = 1). */
export const spikeGeometry = () =>
  lathe(
    [
      [0.3, -0.12],
      [0.5, 0.3],
      [0.36, 0.72],
      [0, 1],
    ],
    5,
  );
/** Prisme hexagonal pointu, pour les murs. */
export const prismGeometry = () =>
  lathe(
    [
      [0.9, -0.05],
      [1, 0.2],
      [0.88, 0.76],
      [0.4, 0.94],
      [0, 1],
    ],
    6,
  );
/** Éclat à deux pointes, centré, orienté vers +y. */
export const shardGeometry = () =>
  lathe(
    [
      [0, -0.5],
      [0.16, -0.12],
      [0.19, 0.12],
      [0, 0.62],
    ],
    5,
  );
