/** Ambiance d'une ultime, partagée par tous les shaders du décor : couleur et force (0 à 1). */
import * as THREE from 'three';

export const MOOD = { uMoodColor: { value: new THREE.Color() }, uMood: { value: 0 } };

export const MOOD_UNIFORMS = /* glsl */ `
uniform vec3 uMoodColor;
uniform float uMood;
`;
