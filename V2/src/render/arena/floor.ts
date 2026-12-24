/** Sol du sanctuaire : dalles en anneaux, grand sigle gravé et repères de distance. */
import * as THREE from 'three';
import { ELEMENTS, ELEMENT_ORDER } from '../../sim/elements';
import { ARENA_RADIUS } from '../../sim/world';
import { createRandom } from './geometry';
import { NOISE, RUNES } from './glsl';
import { MOOD, MOOD_UNIFORMS } from './mood';

const RING = 1.25;
/** Dalle centrale ; ce décalage place les repères de distance au milieu des dalles. */
const CORE = 1.85;
const JOINT = 0.022;
/** Les dalles restent sous y = 0 : les effets posés au sol ne sont jamais enterrés. */
const TOP = -0.004;

function createSlabs(): THREE.BufferGeometry {
  const random = createRandom(7);
  const position: number[] = [];
  const color: number[] = [];
  const base = new THREE.Color();
  const push = (r: number, a: number, y: number, c: THREE.Color, k: number) => {
    position.push(Math.sin(a) * r, y, Math.cos(a) * r);
    color.push(c.r * k, c.g * k, c.b * k);
  };
  const tones = ['#6a7088', '#5c637c', '#747a90', '#555d78', '#646a80'];
  for (let ring = 0; CORE + (ring - 1) * RING < ARENA_RADIUS; ring++) {
    const r0 = ring === 0 ? 0 : CORE + (ring - 1) * RING;
    const r1 = CORE + ring * RING;
    const count = ring === 0 ? 5 : Math.round((Math.PI * 2 * ((r0 + r1) / 2)) / 1.75);
    const offset = random(0, 6);
    for (let i = 0; i < count; i++) {
      const y = TOP - random(0, 0.028);
      const mossy = random() < 0.1 + ring * 0.012;
      base.set(mossy ? '#48645a' : tones[Math.floor(random(0, 5))]).multiplyScalar(random(0.8, 1));
      const steps = ring < 2 ? 5 : 2;
      const from = offset + (i / count) * Math.PI * 2;
      const size = (Math.PI * 2) / count;
      const bevel = 0.05;
      // Coins : rayon intérieur/extérieur, au bas de la dalle puis au bord du dessus.
      const inner = Math.max(r0 + JOINT, 0.001);
      const outer = r1 - JOINT;
      for (let s = 0; s < steps; s++) {
        const at = (k: number, r: number, inset: number) => {
          const pad = (JOINT + inset) / Math.max(r, 0.3);
          return from + pad + (size - 2 * pad) * (k / steps);
        };
        const quad = (p: [number, number, number][], k: number) => {
          for (const j of [0, 1, 2, 0, 2, 3]) push(p[j][0], p[j][1], p[j][2], base, k);
        };
        const ri = inner + bevel;
        const ro = outer - bevel;
        const low = y - 0.05;
        const a0 = at(s, ro, bevel);
        const a1 = at(s + 1, ro, bevel);
        const b0 = at(s, ri, bevel);
        const b1 = at(s + 1, ri, bevel);
        quad(
          [
            [ri, b0, y],
            [ro, a0, y],
            [ro, a1, y],
            [ri, b1, y],
          ],
          1,
        );
        quad(
          [
            [ro, a0, y],
            [outer, at(s, outer, 0), low],
            [outer, at(s + 1, outer, 0), low],
            [ro, a1, y],
          ],
          1.1,
        );
        quad(
          [
            [inner, at(s, inner, 0), low],
            [ri, b0, y],
            [ri, b1, y],
            [inner, at(s + 1, inner, 0), low],
          ],
          1.1,
        );
        if (s === 0)
          quad(
            [
              [inner, at(0, inner, 0), low],
              [outer, at(0, outer, 0), low],
              [ro, a0, y],
              [ri, b0, y],
            ],
            1.1,
          );
        if (s === steps - 1)
          quad(
            [
              [ri, b1, y],
              [ro, a1, y],
              [outer, at(steps, outer, 0), low],
              [inner, at(steps, inner, 0), low],
            ],
            1.1,
          );
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const SIGIL = /* glsl */ `
${NOISE}
${RUNES}
${MOOD_UNIFORMS}
varying vec2 vGround;
uniform float uTime;
uniform vec3 uElements[5];

/** Angle replié en miroir autour des multiples de step : continu, donc sans couture. */
vec2 fold(float a, float r, float step) {
  float k = abs(mod(a + step * 0.5, step) - step * 0.5);
  return r * vec2(cos(k), sin(k));
}
float ringLine(float r, float at, float w) { return stroke(abs(r - at), w); }
/** Chiffre romain : V, X ou XV, lu depuis le centre. */
float numeral(vec2 p, int kind) {
  float d = 10.0;
  float x = kind == 2 ? 0.2 : 0.0;
  if (kind > 0) {
    d = min(d, segment(p, vec2(-0.16 - x, -0.24), vec2(0.16 - x, 0.24)));
    d = min(d, segment(p, vec2(0.16 - x, -0.24), vec2(-0.16 - x, 0.24)));
  }
  if (kind != 1) {
    d = min(d, segment(p, vec2(x, -0.24), vec2(-0.16 + x, 0.24)));
    d = min(d, segment(p, vec2(x, -0.24), vec2(0.16 + x, 0.24)));
  }
  return d;
}
/** rgb : lueur ; a : creux de la gravure. */
vec4 sigil(vec2 g) {
  const float FIFTH = 1.2566371;
  float r = length(g);
  float a = atan(g.x, g.y);
  float lines = 0.0;

  // Étoile centrale à dix branches.
  lines += ringLine(r, 0.95, 0.03) + ringLine(r, 3.72, 0.03);
  if (r < 3.72) {
    vec2 p = fold(a, r, FIFTH * 0.5);
    float d = abs(dot(p, vec2(cos(0.9424778), sin(0.9424778))) - 3.72 * 0.5877853);
    d = min(d, abs(dot(p, vec2(cos(0.3141593), sin(0.3141593))) - 3.72 * 0.5877853));
    d = min(d, abs(dot(p, vec2(cos(0.3141593), -sin(0.3141593))) - 3.72 * 0.5877853));
    d = min(d, p.y + step(1.95, r) * 9.0 + step(r, 0.95) * 9.0);
    lines += stroke(d, 0.022);
  }

  // Repères : 5, 10 et 15 m, puis le bord.
  float marks = ringLine(r, 5.0, 0.055) + ringLine(r, 10.0, 0.055) + ringLine(r, 15.0, 0.055);
  lines += ringLine(r, 4.62, 0.018) + ringLine(r, 9.1, 0.02) + ringLine(r, 14.8, 0.02);
  lines += ringLine(r, 19.75, 0.05);

  // Bande de runes.
  if (r > 9.1 && r < 10.0) {
    float cell = a / 6.2831853 * 60.0;
    vec2 uv = vec2((0.5 - fract(cell)) * 0.98, (r - 9.55) / 0.72);
    float d = min(rune(uv, floor(cell)), 0.08);
    lines += stroke(d, 0.045) * 0.8;
  }
  float rn = r > 12.5 ? 15.0 : r > 7.5 ? 10.0 : 5.0;
  if (abs(r - rn - 0.5) < 0.4) {
    float an = mod(a - 0.2 + FIFTH * 0.5, FIFTH) - FIFTH * 0.5;
    vec2 p = vec2(-an * r, r - rn - 0.5);
    marks += stroke(min(numeral(p, rn < 6.0 ? 0 : rn < 11.0 ? 1 : 2), 0.2), 0.04);
  }

  // Cinq voies vers les monolithes, chacune à la couleur de son élément.
  vec3 way = vec3(0.0);
  float sector = mod(a, 6.2831853) / FIFTH;
  vec3 tint = uElements[int(min(sector, 4.0))];
  float toWay = mod(a, FIFTH) - FIFTH * 0.5;
  vec2 q = r * vec2(cos(toWay), abs(sin(toWay)));
  if (r > 5.0) {
    float circle = length(vec2(q.x - 17.4, q.y));
    float spoke = stroke(abs(q.y - 0.14), 0.02);
    spoke *= step(1.15, circle) * step(r, 19.7) * (1.0 - step(9.1, r) * step(r, 10.9));
    float seal = stroke(abs(circle - 1.15), 0.035) + stroke(abs(circle - 0.9), 0.018);
    vec2 u = vec2(-r * sin(toWay), r * cos(toWay) - 17.4);
    seal += stroke(min(rune(u / 1.3, floor(sector) * 7.0 + 3.0), 0.2), 0.05);
    way = tint * (spoke * 0.7 + seal);
  }

  float carve = clamp(lines + marks + way.r + way.g + way.b, 0.0, 1.0);
  // Gravure usée par endroits, et lente pulsation qui part du centre.
  float worn = 0.5 + 0.5 * smoothstep(0.25, 0.6, noise2(g * 0.9 + 3.0));
  float pulse = 0.72 + 0.28 * sin(r * 0.55 - uTime * 0.9);
  vec3 glow = vec3(0.24, 0.55, 1.0) * lines * 1.05 + vec3(0.42, 0.75, 1.0) * marks * 1.35;
  glow = (glow + way * 1.15) * worn * pulse;
  // Pendant une ultime, toute la gravure prend sa couleur.
  glow = mix(glow, uMoodColor * max(glow.r, max(glow.g, glow.b)) * 1.1, uMood * 0.85);
  // Lueur diffuse autour du cœur et des sceaux.
  glow += vec3(0.05, 0.12, 0.3) * exp(-abs(r - 3.7) * 1.5) * pulse * 0.9;
  return vec4(glow, carve);
}`;

export function createFloor(scene: THREE.Scene): (time: number) => void {
  const time = { value: 0 };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, MOOD);
    shader.uniforms.uTime = time;
    shader.uniforms.uElements = {
      value: ELEMENT_ORDER.map((id) => new THREE.Color(ELEMENTS[id].color)),
    };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SIGIL}`)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        vec4 carved = sigil(vGround);
        diffuseColor.rgb *= 0.78 + 0.34 * noise2(vGround * 2.3);
        diffuseColor.rgb *= 1.0 - 0.6 * carved.a;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += carved.rgb;',
      );
  };
  const slabs = new THREE.Mesh(createSlabs(), material);
  slabs.receiveShadow = true;
  // Mortier sombre dans les joints.
  const bed = new THREE.Mesh(
    new THREE.RingGeometry(0, ARENA_RADIUS + 1.6, 40, 14),
    new THREE.MeshStandardMaterial({ color: '#20283a', roughness: 1 }),
  );
  bed.rotation.x = -Math.PI / 2;
  bed.position.y = -0.07;
  bed.receiveShadow = true;
  scene.add(slabs, bed);
  return (t) => {
    time.value = t;
  };
}
