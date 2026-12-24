import * as THREE from 'three';
import { ELEMENTS, ELEMENT_ORDER } from '../sim/elements';
import { createAmbience } from './arena/ambience';
import { createCrystals } from './arena/crystals';
import { createFloor } from './arena/floor';
import { createLandscape } from './arena/landscape';
import { MOOD } from './arena/mood';
import { MONOLITH_RADIUS, createRuins, monolithAngle } from './arena/ruins';
import { MOON_DIRECTION, createSky } from './arena/sky';

/** Sanctuaire en ruines, de nuit. */
export interface Arena {
  scene: THREE.Scene;
  /** Animations du décor (cristaux, brume, ciel). */
  update(time: number, dt: number): void;
  /** Teinte le ciel et la lumière pendant une ultime (force de 0 à 1). */
  setMood(color: THREE.Color, amount: number): void;
}

function createLights(scene: THREE.Scene): (time: number) => void {
  const { uMoodColor, uMood } = MOOD;
  const hemisphere = new THREE.HemisphereLight('#a9c1ff', '#4a4668', 1.5);
  scene.add(hemisphere);

  // Clair de lune : même azimut que la lune dessinée, mais plus haut (ombres plus courtes).
  const moon = new THREE.DirectionalLight('#c4d6ff', 3.1);
  moon.position.set(MOON_DIRECTION.x - 0.35, 0.95, MOON_DIRECTION.z).normalize();
  moon.position.multiplyScalar(45);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, {
    left: -27,
    right: 27,
    top: 27,
    bottom: -27,
    near: 5,
    far: 85,
  });
  moon.shadow.normalBias = 0.04;
  moon.shadow.bias = -0.0004;
  // Remplissage opposé : la face des cibles tournée vers le joueur reste lisible.
  const fill = new THREE.DirectionalLight('#b4bff0', 1.7);
  fill.position.set(6, 8, -14);
  scene.add(moon, fill);

  // Trois lueurs fixes au pied des monolithes les plus vifs.
  const glows = [0, 2, 4].map((i) => {
    const light = new THREE.PointLight(ELEMENTS[ELEMENT_ORDER[i]].color, 17, 14, 1.7);
    const a = monolithAngle(i);
    const r = MONOLITH_RADIUS - 1.9;
    light.position.set(Math.sin(a) * r, 1.6, Math.cos(a) * r);
    scene.add(light);
    return { light, color: light.color.clone() };
  });
  const calm = [hemisphere, moon, fill].map((light) => ({
    light,
    color: light.color.clone(),
    intensity: light.intensity,
  }));
  return (time) => {
    const k = uMood.value;
    // La nuit s'assombrit un peu et prend la teinte de l'ultime, sans perdre les silhouettes.
    for (const { light, color, intensity } of calm) {
      light.color.lerpColors(color, uMoodColor.value, k * 0.5);
      light.intensity = intensity * (1 - 0.18 * k);
    }
    glows.forEach(({ light, color }, i) => {
      light.color.lerpColors(color, uMoodColor.value, k * 0.85);
      light.intensity = 17 + 12 * k + Math.sin(time * 0.9 + i * 2) * 4;
    });
  };
}

export function createArena(): Arena {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0d1530');
  const haze = new THREE.Color('#1b2b56');
  const fog = new THREE.Fog(haze, 30, 110);
  scene.fog = fog;
  createLandscape(scene);
  const animations = [
    createSky(scene),
    createFloor(scene),
    createRuins(scene),
    createCrystals(scene),
    createAmbience(scene),
    createLights(scene),
  ];
  return {
    scene,
    update: (time) => {
      for (const animate of animations) animate(time);
    },
    setMood: (color, amount) => {
      MOOD.uMoodColor.value.copy(color);
      MOOD.uMood.value = amount;
      fog.color
        .copy(color)
        .multiplyScalar(0.16)
        .lerp(haze, 1 - amount * 0.85);
      fog.near = 30 - 8 * amount;
    },
  };
}
