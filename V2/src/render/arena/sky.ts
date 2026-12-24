/** Ciel nocturne : dégradé, voie lactée, aurore, lune et étoiles. */
import * as THREE from 'three';
import { createRandom } from './geometry';
import { NOISE } from './glsl';
import { MOOD, MOOD_UNIFORMS } from './mood';

/** La grande lune : en vue de face, un peu à droite de l'arche principale. */
export const MOON_DIRECTION = new THREE.Vector3(-0.4, 0.33, 0.92).normalize();

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  // Toujours centré sur la caméra, et au plus loin.
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position.z = gl_Position.w * 0.99999;
}`;

const SKY_FRAGMENT = /* glsl */ `
varying vec3 vDir;
uniform float uTime;
uniform vec3 uMoon;
${MOOD_UNIFORMS}
${NOISE}
void main() {
  vec3 dir = normalize(vDir);
  float up = max(dir.y, 0.0);
  vec3 color = mix(vec3(0.10, 0.17, 0.34), vec3(0.035, 0.05, 0.16), smoothstep(0.0, 0.35, up));
  color = mix(color, vec3(0.012, 0.014, 0.06), smoothstep(0.3, 0.95, up));

  // Voie lactée : une bande nuageuse inclinée.
  float band = dot(dir, normalize(vec3(0.75, 0.45, 0.35)));
  float milky = exp(-band * band * 16.0);
  if (milky > 0.02) {
    float cloud = noise3(dir * 5.0) * 0.6 + noise3(dir * 13.0) * 0.4;
    color += milky * cloud * cloud * vec3(0.13, 0.11, 0.26);
  }

  // Aurore : voiles verticaux qui ondulent, vert d'eau en bas, violets en haut.
  if (dir.y > 0.05 && dir.y < 0.75) {
    vec2 flow = dir.xz / (dir.y + 0.35);
    float wave = noise2(flow * 1.3 + vec2(uTime * 0.02, 0.0));
    float fold = abs(noise2(flow * vec2(1.8, 2.4) + wave * 1.6 - uTime * 0.015) - 0.5) * 2.0;
    float veil = pow(1.0 - fold, 5.0) * smoothstep(0.35, 0.75, wave + 0.12);
    float rays = 0.65 + 0.35 * noise2(vec2(atan(dir.x, dir.z) * 34.0, uTime * 0.12));
    float height = smoothstep(0.08, 0.2, dir.y) * smoothstep(0.75, 0.25, dir.y);
    vec3 tint = mix(vec3(0.12, 0.75, 0.55), vec3(0.5, 0.25, 0.85), smoothstep(0.18, 0.5, dir.y));
    tint = mix(tint, uMoodColor * 1.5, uMood);
    color += tint * veil * rays * height * (0.42 + 0.3 * uMood);
  }

  // Ultime : nuées d'orage teintées qui s'enroulent autour du zénith.
  if (uMood > 0.002) {
    float turn = uTime * 0.05 + 1.6 * up;
    vec2 q = dir.xz / (max(dir.y, 0.0) + 0.3);
    q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * q;
    float n = noise2(q * 1.5 + 3.0) * 0.55 + noise2(q * 3.4 - uTime * 0.1) * 0.3 + noise2(q * 7.5) * 0.15;
    float lit = smoothstep(0.38, 0.74, n);
    vec3 storm = uMoodColor * (0.03 + 0.3 * lit * lit + 0.2 * exp(-up * 7.0));
    color = mix(color, storm, uMood * (0.55 + 0.35 * lit));
  }

  // Lune : disque à mers sombres, juste sous le seuil du halo pour garder son relief.
  float angle = acos(clamp(dot(dir, uMoon), -1.0, 1.0));
  const float RADIUS = 0.088;
  color += mix(vec3(0.30, 0.42, 0.75), uMoodColor, uMood * 0.7) * (exp(-max(angle - RADIUS, 0.0) * 9.0) * 0.4);
  float disc = smoothstep(RADIUS, RADIUS - 0.003, angle);
  if (disc > 0.0) {
    vec3 side = normalize(cross(vec3(0, 1, 0), uMoon));
    vec2 p = vec2(dot(dir, side), dot(dir, cross(uMoon, side))) / RADIUS;
    float seas = smoothstep(0.42, 0.68, noise2(p * 2.1 + 4.0) * 0.7 + noise2(p * 5.0) * 0.3);
    float craters = smoothstep(0.62, 0.8, noise2(p * 9.0 + 20.0));
    vec3 surface = mix(vec3(0.98, 1.0, 1.06), vec3(0.3, 0.38, 0.6), seas * 0.75 + craters * 0.25);
    surface *= 0.6 + 0.4 * sqrt(max(0.0, 1.0 - dot(p, p)));
    surface = mix(surface, surface * (uMoodColor * 0.8 + 0.2), uMood * 0.75);
    color = mix(color, surface, disc);
  }
  // Tramage : évite les bandes dans les dégradés sombres.
  color += (hash2(gl_FragCoord.xy) - 0.5) * 0.006;
  gl_FragColor = vec4(color, 1.0);
}`;

const STAR_VERTEX = /* glsl */ `
attribute vec4 aStar; // taille, éclat, phase, teinte
uniform float uTime;
uniform float uPixelRatio;
uniform float uMood;
varying vec3 vColor;
void main() {
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position.z = gl_Position.w * 0.99998;
  gl_PointSize = aStar.x * uPixelRatio;
  float twinkle = 0.8 + 0.2 * sin(uTime * (0.6 + aStar.z) + aStar.z * 40.0);
  vec3 tint = mix(vec3(0.7, 0.82, 1.0), vec3(1.0, 0.86, 0.7), aStar.w);
  vColor = tint * aStar.y * twinkle * smoothstep(0.02, 0.25, normalize(position).y) * (1.0 - 0.8 * uMood);
}`;

const STAR_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(vColor * smoothstep(1.0, 0.1, d), 1.0);
}`;

export function createSky(scene: THREE.Scene): (time: number) => void {
  const time = { value: 0 };
  const dome = new THREE.Mesh(
    new THREE.IcosahedronGeometry(100, 4),
    new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      uniforms: { ...MOOD, uTime: time, uMoon: { value: MOON_DIRECTION } },
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  dome.frustumCulled = false;
  // Après les objets opaques : seuls les pixels de ciel visibles sont calculés.
  dome.renderOrder = 10;

  const random = createRandom(11);
  const count = 1100;
  const position = new Float32Array(count * 3);
  const star = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const y = random(0.02, 1);
    const a = random(0, Math.PI * 2);
    const r = Math.sqrt(1 - y * y);
    const dir = new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r);
    // Pas d'étoile devant la lune.
    const hidden = dir.angleTo(MOON_DIRECTION) < 0.13;
    const bright = random() ** 5;
    dir.multiplyScalar(100).toArray(position, i * 3);
    star.set(
      [1.8 + bright * 3.4, hidden ? 0 : 0.35 + bright * 2.4, random(), random() > 0.75 ? 1 : 0],
      i * 4,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aStar', new THREE.BufferAttribute(star, 4));
  const stars = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      uniforms: {
        ...MOOD,
        uTime: time,
        uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
      },
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  stars.frustumCulled = false;
  stars.renderOrder = -10;
  scene.add(dome, stars);
  return (t) => {
    time.value = t;
  };
}
