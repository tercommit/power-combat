/** Pierre veinée d'ambre : formes et matériau communs au rocher, au rempart et aux plaques. */
import * as THREE from 'three';
import { InstancePool } from '../guard/instancePool';

/** Déplace les sommets sans ouvrir la surface : même décalage pour les sommets confondus. */
function roughen(g: THREE.BufferGeometry, amount: number): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const n = (a: number, b: number, c: number) =>
      Math.sin(Math.round(x * 100) * a + Math.round(y * 100) * b + Math.round(z * 100) * c);
    p.setXYZ(
      i,
      x + n(4.1, 1.7, 2.9) * amount,
      y + n(1.3, 3.7, 5.1) * amount,
      z + n(2.7, 5.9, 1.1) * amount,
    );
  }
  g.computeVertexNormals();
  return g;
}

/** Rocher trapu, d'un mètre de diamètre. */
const boulder = () => roughen(new THREE.IcosahedronGeometry(0.5, 1), 0.055);

/** Pilier de basalte d'un mètre de haut, posé sur y = 0, au sommet taillé en biais. */
function pillar(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.44, 0.54, 1, 6, 3)
    .rotateY(Math.PI / 6)
    .toNonIndexed()
    .translate(0, 0.5, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++)
    if (p.getY(i) > 0.95) p.setY(i, 0.95 + p.getX(i) * 0.14 - p.getZ(i) * 0.09);
  return roughen(g, 0.035);
}

/** Plaque bombée : face extérieure vers +z. */
function plate(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.34, 0.5, 0.2, 6, 1)
    .rotateX(Math.PI / 2)
    .toNonIndexed()
    .scale(1, 1.15, 1);
  return roughen(g, 0.03);
}

/**
 * aData.x = éclat des veines, aData.y = fissuration (0 à 1). `peek` : point du monde qui
 * doit rester visible ; la pierre se crible de trous entre lui et la caméra.
 */
function material(peek?: { value: THREE.Vector3 }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: '#7d6a5c',
    roughness: 0.95,
    flatShading: true,
  });
  if (peek) m.defines = { ...m.defines, PEEK: '' };
  m.onBeforeCompile = (s) => {
    if (peek) s.uniforms.uPeek = peek;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec2 aData;
        varying vec2 vData;
        varying vec3 vRock;
        #ifdef PEEK
          uniform vec3 uPeek;
          varying vec4 vClip, vPeek;
        #endif`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        #ifdef PEEK
          vClip = gl_Position;
          vPeek = projectionMatrix * viewMatrix * vec4(uPeek, 1.0);
        #endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vData = aData;
        vRock = position;
        #ifdef USE_INSTANCING
          // En mètres, et décalé d'un bloc à l'autre : jamais deux fois les mêmes veines.
          vRock *= vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vRock += float(gl_InstanceID) * 1.37;
        #endif`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vData;
        varying vec3 vRock;
        #ifdef PEEK
          uniform mat4 projectionMatrix;
          varying vec4 vClip, vPeek;
        #endif
        float hash31(vec3 p) {
          p = fract(p * vec3(0.1031, 0.1030, 0.0973));
          p += dot(p, p.yxz + 33.33);
          return fract((p.x + p.y) * p.z);
        }
        float noise3(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y),
            f.z);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        #ifdef PEEK
          if (vPeek.w > vClip.w + 0.3) {
            // Hublot tramé autour de l'adversaire, en hauteurs d'écran à sa distance.
            vec2 away = (vClip.xy / vClip.w - vPeek.xy / vPeek.w) * vPeek.w / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
            float open = smoothstep(1.35, 0.55, length(away * vec2(1.3, 0.8)));
            ivec2 cell = ivec2(gl_FragCoord.xy) & 3;
            const float bayer[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
            if ((bayer[cell.x + cell.y * 4] + 0.5) / 16.0 < open * 0.72) discard;
          }
        #endif
        float grain = noise3(vRock * 7.0);
        // Distances en mètres jusqu'aux lignes du bruit : largeur régulière des veines.
        float metre = length(fwidth(vRock)) + 1e-5;
        float n1 = noise3(vRock * 3.1 + grain * 0.35) - 0.5, n2 = noise3(vRock * 2.3 + 17.0 + grain * 0.5) - 0.5;
        float net = abs(n1) / max(fwidth(n1) / metre, 0.9);
        float split = abs(n2) / max(fwidth(n2) / metre, 0.9);
        float width = 0.004 + 0.028 * vData.y;
        float gap = smoothstep(width, width * 0.5, split) * smoothstep(0.0, 0.12, vData.y);
        diffuseColor.rgb *= (0.78 + 0.4 * grain) * (1.0 - 0.92 * gap);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float vein = smoothstep(0.013, 0.004, net) + 0.16 * smoothstep(0.06, 0.0, net);
        vein *= smoothstep(0.35, 0.6, noise3(vRock * 1.3 + 5.0));
        totalEmissiveRadiance += vec3(1.0, 0.42, 0.08) * vein * vData.x * 2.6;
        float core = smoothstep(width * 0.4, 0.0, split) * gap;
        totalEmissiveRadiance += vec3(1.0, 0.34, 0.05) * core * (0.5 + vData.x) * vData.y;`,
      );
  };
  return m;
}

/** Toutes les pierres des sorts de terre : trois appels de dessin. */
export class Stones {
  /** Point à garder visible à travers le rempart : le buste de l'adversaire du joueur. */
  readonly peek = { value: new THREE.Vector3(0, -50, 0) };
  readonly boulders: InstancePool;
  readonly pillars: InstancePool;
  readonly plates: InstancePool;

  constructor() {
    const stone = material();
    this.boulders = new InstancePool(boulder(), stone, 140);
    this.pillars = new InstancePool(pillar(), material(this.peek), 72);
    this.plates = new InstancePool(plate(), stone, 40);
    for (const { mesh } of this.pools) mesh.castShadow = mesh.receiveShadow = true;
  }

  get pools(): InstancePool[] {
    return [this.boulders, this.pillars, this.plates];
  }
}
