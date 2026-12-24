import * as THREE from 'three';
import { ELEMENTS, ELEMENT_ORDER } from '../sim/elements';
import { createAmbience } from './arena/ambience';
import { createCrystals } from './arena/crystals';
import { createFloor } from './arena/floor';
import { createLandscape } from './arena/landscape';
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
  scene.add(new THREE.HemisphereLight('#a9c1ff', '#4a4668', 1.5));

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
    return light;
  });
  return (time) =>
    glows.forEach((light, i) => {
      light.intensity = 17 + Math.sin(time * 0.9 + i * 2) * 4;
    });
}

export function createArena(): Arena {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0d1530');
  scene.fog = new THREE.Fog('#1b2b56', 30, 110);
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
    setMood: () => undefined,
  };
}
