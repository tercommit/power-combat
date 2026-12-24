import * as THREE from 'three';
import { COMBOS, ELEMENTS, ELEMENT_ORDER } from '../sim/elements';
import { TARGET_HP, isUp } from '../sim/targets';
import { type SimEvent, type World, aimPoint } from '../sim/world';
import type { Controls } from './input';

const _v = new THREE.Vector3();

export class Hud {
  private readonly slots: HTMLButtonElement[];
  private readonly crosshair: HTMLElement;
  private readonly stats: HTMLElement;
  private readonly numbers: HTMLElement;
  private readonly combo: HTMLElement;
  private readonly bars = new Map<number, HTMLElement>();

  constructor(root: HTMLElement, world: World, controls: Controls, canvas: HTMLElement) {
    root.innerHTML = `
      <div class="numbers"></div>
      <div class="crosshair"></div>
      <div class="stats"></div>
      <div class="help">
        <span><b>Clic</b> capturer la souris, puis lancer le sort</span>
        <span><b>1-5</b> ou <b>molette</b> invoquer</span>
        <span><b>X</b> dissiper</span>
        <span><b>ZQSD</b> bouger</span>
        <span><b>Espace</b> sauter</span>
      </div>
      <div class="combo"></div>
      <div class="slots">${ELEMENT_ORDER.map(
        (id, i) =>
          `<button data-id="${id}" style="--c:${ELEMENTS[id].color}" title="${ELEMENTS[id].hint}"><kbd>${i + 1}</kbd>${ELEMENTS[id].name}<small>${ELEMENTS[id].weapon}</small></button>`,
      ).join('')}</div>
      <div class="touch"><button class="jump">Sauter</button><button class="use">Sort</button></div>`;
    const get = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
    this.crosshair = get('.crosshair');
    this.stats = get('.stats');
    this.numbers = get('.numbers');
    this.combo = get('.combo');
    this.slots = [...root.querySelectorAll<HTMLButtonElement>('.slots button')];
    this.slots.forEach((b, i) => {
      b.addEventListener('click', () => {
        controls.select(ELEMENT_ORDER[i]);
        b.blur();
      });
    });
    const use = get('.use');
    use.addEventListener('pointerdown', () => controls.press());
    for (const type of ['pointerup', 'pointercancel', 'pointerleave'])
      use.addEventListener(type, () => controls.release());
    get('.jump').addEventListener('pointerdown', () => controls.requestJump());
    document.addEventListener('pointerlockchange', () =>
      root.classList.toggle('locked', document.pointerLockElement === canvas),
    );
    for (const t of world.targets) {
      if (t.kind !== 'dummy') continue;
      const bar = document.createElement('div');
      bar.className = 'bar';
      bar.innerHTML = '<i></i>';
      this.numbers.append(bar);
      this.bars.set(t.id, bar);
    }
  }

  /** Place un élément au-dessus d'un point 3D ; false s'il est derrière la caméra. */
  private place(el: HTMLElement, camera: THREE.Camera, x: number, y: number, z: number): boolean {
    _v.set(x, y, z).project(camera);
    el.style.left = `${(_v.x + 1) * 50}%`;
    el.style.top = `${(1 - _v.y) * 50}%`;
    return _v.z < 1;
  }

  handle(e: SimEvent, camera: THREE.Camera): void {
    if (e.type === 'combo') {
      this.combo.textContent = COMBOS[e.combo].name;
      this.combo.animate(
        [
          { opacity: 0, transform: 'translateX(-50%) scale(1.8)' },
          { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.15 },
          { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.7 },
          { opacity: 0, transform: 'translateX(-50%) scale(0.95)' },
        ],
        1500,
      );
      return;
    }
    if (e.type !== 'hit') return;
    const el = document.createElement('div');
    el.className = `number${e.head ? ' head' : ''}${e.ko ? ' ko' : ''}${e.dot ? ' dot' : ''}`;
    el.style.color = ELEMENTS[e.element].core;
    el.textContent = `${e.damage}${e.ko ? ' K.O.' : ''}`;
    const jitter = (Math.random() - 0.5) * 0.5;
    if (!this.place(el, camera, e.pos.x + jitter, e.pos.y + 0.3, e.pos.z)) return;
    el.addEventListener('animationend', () => el.remove());
    this.numbers.append(el);
  }

  update(w: World, camera: THREE.Camera): void {
    const p = w.player;
    this.slots.forEach((b, i) => {
      const selected = ELEMENT_ORDER[i] === p.element;
      b.classList.toggle('selected', selected);
      b.style.setProperty('--k', String(selected ? p.summon : 0));
    });
    this.crosshair.classList.toggle('on', aimPoint(w).targetId !== null);
    this.crosshair.style.setProperty('--c', p.element ? ELEMENTS[p.element].color : '#fff');
    this.stats.textContent = `Touches ${w.stats.hits} · K.O. ${w.stats.kos} · Combos ${w.stats.combos}`;
    for (const t of w.targets) {
      const bar = this.bars.get(t.id);
      if (!bar) continue;
      const visible = this.place(bar, camera, t.pos.x, t.pos.y + 2.05, t.pos.z);
      bar.hidden = !visible || !isUp(t) || t.hp === TARGET_HP;
      (bar.firstElementChild as HTMLElement).style.width = `${(t.hp / TARGET_HP) * 100}%`;
    }
  }
}
