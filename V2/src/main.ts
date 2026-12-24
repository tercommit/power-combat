import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { loadCharacterAssets } from './render/mage/characterModel';
import { createArena } from './render/scene';
import { WorldView } from './render/worldView';
import { RivalAi } from './sim/ai';
import type { ElementId } from './sim/elements';
import { NEUTRAL, stepWorld } from './sim/step';
import { STEP, type World, createWorld } from './sim/world';
import { Hud } from './ui/hud';
import { Controls } from './ui/input';
import { Menu, type Setup } from './ui/menu';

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

const params = new URLSearchParams(location.search);
const arena = createArena();
const { scene } = arena;
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);

let world: World = createWorld({ mode: 'duel', player: 'fire', rival: 'ice' });
let setup: Setup | null = null;
let rival: RivalAi | null = null;
const view = new WorldView(scene, assets, world);
const controls = new Controls(canvas);
const ui = document.getElementById('ui')!;
const section = () => ui.appendChild(document.createElement('div'));
const hud = new Hud(section(), controls, canvas, {
  menu: openMenu,
  again: () => setup && startMatch(setup),
});
const menu = new Menu(section(), preview, startMatch);

/** Mage présenté derrière le menu. */
function preview(player: ElementId): void {
  world = createWorld({ mode: 'duel', player, rival: 'ice' });
  view.bind(world);
}

function openMenu(): void {
  setup = rival = null;
  controls.stop();
  hud.hide();
  view.showcase = true;
  menu.show();
}

function startMatch(next: Setup): void {
  setup = next;
  world = createWorld(next);
  rival = next.mode === 'duel' ? new RivalAi(1, next.difficulty, Date.now() % 1e6) : null;
  view.showcase = false;
  view.bind(world);
  menu.hide();
  hud.bind(world);
  controls.start(world.mages[0].yaw);
}
openMenu();

// Halo lumineux : seules les couleurs plus vives que 1 (magie, cristaux) débordent.
const composer = new EffectComposer(
  renderer,
  new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }),
);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 1));
composer.addPass(new OutputPass());

// Résolution adaptative : baisse par paliers si la machine ne suit pas (?q=max pour la figer).
const adaptive = params.get('q') !== 'max';
const MIN_RATIO = 0.6;
let slowTime = 0;
function adaptResolution(dt: number): void {
  // Moyenne glissante : on tolère les à-coups isolés, pas moins de 45 images/s durablement.
  slowTime = Math.max(0, slowTime + (dt > 1 / 45 ? dt : -dt * 2));
  if (!adaptive || slowTime < 1.5 || renderer.getPixelRatio() <= MIN_RATIO) return;
  slowTime = 0;
  renderer.setPixelRatio(Math.max(MIN_RATIO, renderer.getPixelRatio() * 0.8));
  resize();
}

function resize(): void {
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  // En portrait, on élargit le champ pour garder l'adversaire à l'écran.
  camera.fov = camera.aspect < 1 ? 72 : 60;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

let pending = 0;
let clock = 0;
/** Fait avancer le jeu et la scène de `dt` secondes, sans dessiner. */
function advance(dt: number): void {
  clock += dt;
  if (setup) {
    pending += dt;
    while (pending >= STEP) {
      pending -= STEP;
      const inputs = [
        controls.enabled ? controls.next(world) : { ...NEUTRAL, yaw: controls.yaw },
        rival ? rival.update(world) : { ...NEUTRAL, yaw: world.mages[1].yaw },
      ];
      for (const event of stepWorld(world, inputs)) {
        view.handle(event, world);
        hud.handle(event, world, camera);
      }
    }
  } else world.time += dt;
  const { mood } = view.effects.ultimates;
  arena.setMood(mood.color, mood.amount);
  arena.update(clock, dt);
  view.update(world, camera, dt);
  camera.updateMatrixWorld();
  if (setup) hud.update(world, camera, dt);
}

let last = performance.now();
let paused = false;
renderer.setAnimationLoop((now) => {
  // Au-delà de 100 ms (onglet en pause), on ne rattrape pas le retard.
  const dt = Math.min(Math.max(now - last, 0) / 1000, 0.1);
  last = now;
  if (paused) return;
  advance(dt);
  composer.render(dt);
  adaptResolution(dt);
});

// Accès depuis la console et les vérifications automatiques en développement.
if (import.meta.env.DEV)
  Object.assign(window, {
    game: {
      controls,
      view,
      camera,
      start: startMatch,
      get world() {
        return world;
      },
      /** Rival immobile, pour observer un sort. */
      freezeRival: () => (rival = null),
      /** Fige la boucle normale : le temps n'avance plus que par `advance`. */
      pause: () => (paused = true),
      advance: (seconds: number) => {
        for (let t = 0; t < seconds - 1e-6; t += 1 / 30) advance(1 / 30);
      },
      /** Dessine l'image courante, éventuellement depuis une caméra libre. */
      render: (from?: number[], to?: number[]) => {
        if (from) camera.position.set(from[0], from[1], from[2]);
        if (to) camera.lookAt(to[0], to[1], to[2]);
        composer.render(1 / 30);
      },
    },
  });
