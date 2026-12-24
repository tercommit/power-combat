import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { loadCharacterAssets } from './render/characterModel';
import { createArena } from './render/scene';
import { WorldView } from './render/worldView';
import { STEP, createWorld, stepWorld } from './sim/world';
import { Hud } from './ui/hud';
import { Controls } from './ui/input';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const canvas = renderer.domElement;
document.getElementById('app')!.append(canvas);

const loading = document.getElementById('loading')!;
const assets = await loadCharacterAssets().catch((err: unknown) => {
  loading.textContent = 'Impossible de charger le personnage.';
  throw err;
});
loading.remove();

const { scene, update: updateArena } = createArena();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
const world = createWorld();
const view = new WorldView(scene, assets, world);
const controls = new Controls(canvas);
const hud = new Hud(document.getElementById('ui')!, world, controls, canvas);

// Halo lumineux : seules les couleurs plus vives que 1 (magie, cristaux) débordent.
const composer = new EffectComposer(
  renderer,
  new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }),
);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 1));
composer.addPass(new OutputPass());

function resize(): void {
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

let last = performance.now();
let pending = 0;
renderer.setAnimationLoop((now) => {
  // Au-delà de 100 ms (onglet en pause), on ne rattrape pas le retard.
  const dt = Math.min(Math.max(now - last, 0) / 1000, 0.1);
  last = now;
  pending += dt;
  while (pending >= STEP) {
    pending -= STEP;
    for (const event of stepWorld(world, controls.next())) {
      view.handle(event, world);
      hud.handle(event, camera);
    }
  }
  updateArena(world.time, dt);
  view.update(world, camera, dt);
  camera.updateMatrixWorld();
  hud.update(world, camera);
  composer.render(dt);
});

// Accès depuis la console et les vérifications automatiques en développement.
if (import.meta.env.DEV) Object.assign(window, { world, controls });
