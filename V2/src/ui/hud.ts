/** Interface de combat : vies, énergie, sorts, annonces et boutons tactiles. */
import * as THREE from 'three';
import { aimPoint } from '../sim/aim';
import { ELEMENTS, REACTIONS } from '../sim/elements';
import { SPELLBOOK, SPELLS, type Slot, type SpellId } from '../sim/spells';
import { canCast } from '../sim/step';
import {
  MAX_ENERGY,
  MAX_ULTIMATE,
  type Mage,
  PARRY_COST,
  ROUND_TIME,
  type SimEvent,
  WINS_NEEDED,
  type World,
  isUp,
} from '../sim/world';
import { ICONS } from './icons';
import type { Controls } from './input';

const _v = new THREE.Vector3();
/** Noms courts pour les petits boutons ronds du téléphone. */
const SHORT: Partial<Record<SpellId, string>> = {
  fireball: 'Boule',
  flameWave: 'Vague',
  lavaPillar: 'Lave',
  spark: 'Décharge',
  chain: 'Éclair',
  stormOrb: 'Orbe',
  dragon: 'Dragon',
  shards: 'Éclats',
  iceWall: 'Mur',
  frostArmor: 'Armure',
  rock: 'Rocher',
  stoneSkin: 'Peau',
  airBlade: 'Lame',
  gust: 'Rafale',
};
const KEYS = ['Clic', 'Clic droit', 'E', 'R'];

export class Hud {
  private readonly get: <T extends HTMLElement>(selector: string) => T;
  private readonly spells: HTMLButtonElement[];
  private readonly trail = [1, 1];
  private names: HTMLElement[] = [];

  constructor(
    private readonly root: HTMLElement,
    private readonly controls: Controls,
    canvas: HTMLElement,
    actions: { menu: () => void; again: () => void },
  ) {
    root.className = 'hud';
    const side = (n: number) => `
      <div class="side s${n}">
        <div class="who"></div>
        <div class="hp"><i class="trail"></i><i class="fill"></i></div>
        <div class="pips"></div>
      </div>`;
    root.innerHTML = `
      <div class="floating"></div>
      <div class="top">${side(0)}<div class="clock"></div>${side(1)}</div>
      <button class="quit" aria-label="Menu">☰</button>
      <div class="crosshair"></div>
      <div class="banner"></div>
      <div class="notice"></div>
      <div class="help">
        <span class="grab"><b>Clique pour prendre le contrôle</b></span>
        <span><b>ZQSD</b> bouger · <b>Espace</b> sauter · <b>Tab</b> verrouiller</span>
      </div>
      <div class="state"></div>
      <div class="stick"><i></i></div>
      <div class="pad">
        <div class="energy"><i></i></div>
        <button class="spell p3" data-slot="3"></button>
        <button class="spell p2" data-slot="2"></button>
        <button class="spell p1" data-slot="1"></button>
        <button class="spell p0" data-slot="0"></button>
        <button class="guard parry" data-do="parry"><b>Parade</b><small>F</small></button>
        <button class="guard dodge" data-do="dodge"><b>Esquive</b><small>Maj</small></button>
        <button class="guard jump" data-do="jump"><b>Saut</b></button>
      </div>
      <div class="result" hidden>
        <h2></h2>
        <p></p>
        <div class="go"><button class="leave">Menu</button><button class="again">Rejouer</button></div>
      </div>`;
    this.get = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
    this.spells = [0, 1, 2, 3].map((i) => this.get<HTMLButtonElement>(`.p${i}`));
    this.spells.forEach((b, i) => {
      b.addEventListener('pointerdown', () => controls.press(i as Slot));
      for (const type of ['pointerup', 'pointercancel', 'pointerleave'])
        b.addEventListener(type, () => controls.release(i as Slot));
    });
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-do]'))
      b.addEventListener('pointerdown', () =>
        controls.press(b.dataset.do as 'parry' | 'dodge' | 'jump'),
      );
    this.get('.quit').onclick = this.get('.leave').onclick = actions.menu;
    this.get('.again').onclick = actions.again;
    document.addEventListener('pointerlockchange', () =>
      root.classList.toggle('locked', document.pointerLockElement === canvas),
    );
  }

  hide(): void {
    this.root.hidden = true;
  }

  bind(w: World): void {
    const [me, rival] = w.mages;
    this.root.hidden = false;
    this.root.classList.toggle('training', w.mode === 'training');
    this.root.style.setProperty('--c', ELEMENTS[me.element].color);
    this.get('.result').hidden = true;
    this.root.classList.remove('over');
    this.get('.floating').innerHTML = '';
    this.names = w.mages.map(() => {
      const el = document.createElement('div');
      el.className = 'tag';
      this.get('.floating').append(el);
      return el;
    });
    for (const [i, m] of [me, rival].entries()) {
      const el = this.get(`.s${i}`);
      el.style.setProperty('--c', ELEMENTS[m.element].color);
      const name = `${ICONS[m.element]} ${ELEMENTS[m.element].name}`;
      el.querySelector('.who')!.textContent = i === 0 ? `${name} · Toi` : `Rival · ${name}`;
      this.trail[i] = 1;
    }
    for (const s of SPELLBOOK[me.element]) {
      const label = s.slot === 3 ? 'Ultime' : s.cost;
      this.spells[s.slot].innerHTML =
        `<b data-short="${SHORT[s.id] ?? s.name}"><span>${s.name}</span></b><small>${KEYS[s.slot]}</small><em>${label}</em>`;
    }
    if (w.phase.name === 'intro') this.announce(w);
  }

  private announce(w: World): void {
    this.banner(`Manche ${w.round}`, 1300);
  }

  private banner(text: string, duration: number, color = '#fff', ultimate = false): void {
    const el = this.get('.banner');
    // Le nom d'une ultime laisse le centre de l'écran à la créature.
    el.classList.toggle('ultimate', ultimate);
    el.textContent = text;
    el.style.color = color;
    for (const a of el.getAnimations()) a.cancel();
    el.animate(
      [
        { opacity: 0, transform: 'translate(-50%, -50%) scale(1.7)' },
        { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 0.12 },
        { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 0.75 },
        { opacity: 0, transform: 'translate(-50%, -50%) scale(0.95)' },
      ],
      duration,
    );
  }

  private notice(text: string, color: string): void {
    const box = this.get('.notice');
    // Un sort à plusieurs impacts ne répète pas la même annonce.
    for (const old of box.children) if (old.textContent === text) old.remove();
    const el = document.createElement('div');
    el.textContent = text;
    el.style.color = color;
    box.append(el);
    while (box.children.length > 3) box.firstChild!.remove();
    el.addEventListener('animationend', () => el.remove());
  }

  /** Place un élément au-dessus d'un point 3D ; false s'il est derrière la caméra. */
  private place(el: HTMLElement, camera: THREE.Camera, x: number, y: number, z: number): boolean {
    _v.set(x, y, z).project(camera);
    el.style.left = `${(_v.x + 1) * 50}%`;
    el.style.top = `${(1 - _v.y) * 50}%`;
    return _v.z < 1;
  }

  handle(e: SimEvent, w: World, camera: THREE.Camera): void {
    switch (e.type) {
      case 'hit': {
        const el = document.createElement('div');
        el.className = `number${e.dot ? ' dot' : ''}${e.mage === 0 ? ' mine' : ''}`;
        el.style.color = e.absorbed ? '#bfefff' : ELEMENTS[SPELLS[e.spell].element].core;
        el.textContent = String(e.damage);
        const jitter = (Math.random() - 0.5) * 0.6;
        if (!this.place(el, camera, e.pos.x + jitter, e.pos.y + 0.4, e.pos.z)) return;
        el.addEventListener('animationend', () => el.remove());
        this.get('.floating').append(el);
        break;
      }
      case 'parry': {
        const text = e.reflected ? 'Sort renvoyé !' : 'Parade !';
        if (e.mage === 0) this.notice(text, '#fff3c4');
        else if (e.by === 0)
          this.notice(e.reflected ? 'Il renvoie ton sort' : 'Il pare', '#ff9d8a');
        break;
      }
      case 'disoriented':
        // Pour le joueur, l'état est déjà affiché en bas de l'écran.
        if (e.mage !== 0) this.notice('Adversaire désorienté', '#fff3c4');
        break;
      case 'reaction':
        this.notice(REACTIONS[e.reaction], '#ffffff');
        break;
      case 'ultimateReady':
        if (e.mage === 0) this.notice('Ultime prête !', ELEMENTS[w.mages[0].element].core);
        break;
      case 'cast':
        if (SPELLS[e.spell].slot === 3)
          this.banner(SPELLS[e.spell].name, 1500, ELEMENTS[SPELLS[e.spell].element].core, true);
        break;
      case 'round':
        if (e.state === 'intro') this.announce(w);
        else if (e.state === 'fight') this.banner('Combat !', 800);
        else if (e.state === 'end')
          this.banner(
            e.winner === null ? 'Égalité' : e.winner === 0 ? 'Manche gagnée' : 'Manche perdue',
            2600,
          );
        else this.showResult(w, e.winner === 0);
        break;
    }
  }

  private showResult(w: World, won: boolean): void {
    this.controls.stop();
    this.get('.result').hidden = false;
    this.root.classList.add('over');
    this.get('.result h2').textContent = won ? 'Victoire' : 'Défaite';
    this.get('.result p').textContent =
      `${w.wins[0]} manche${w.wins[0] > 1 ? 's' : ''} à ${w.wins[1]}`;
  }

  private static stateOf(m: Mage): string {
    if (m.freeze > 0) return 'Gelé';
    if (m.disoriented > 0) return 'Désorienté';
    if (m.shock > 0) return 'Étourdi';
    if (m.stoneSkin > 0) return `Peau de pierre ${Math.ceil(m.stoneSkin)}`;
    if (m.frostArmor > 0) return `Armure ${Math.ceil(m.frostHp)}`;
    if (m.evasive > 0) return 'Insaisissable';
    if (m.slow > 0) return 'Ralenti';
    return '';
  }

  update(w: World, camera: THREE.Camera, dt: number): void {
    const me = w.mages[0];
    for (let i = 0; i < 2; i++) {
      const m = w.mages[i];
      const k = m.hp / m.maxHp;
      this.trail[i] = k > this.trail[i] ? k : Math.max(k, this.trail[i] - dt * 0.35);
      const el = this.get(`.s${i}`);
      el.style.setProperty('--hp', String(k));
      el.style.setProperty('--trail', String(this.trail[i]));
      const pips = '●'.repeat(w.wins[i]) + '○'.repeat(Math.max(0, WINS_NEEDED - w.wins[i]));
      const box = el.querySelector('.pips')!;
      if (box.textContent !== pips) box.textContent = pips;
    }
    this.get('.clock').textContent =
      w.mode === 'training'
        ? '∞'
        : String(Math.ceil(w.phase.name === 'fight' ? ROUND_TIME - w.phase.time : ROUND_TIME));

    const pad = this.get('.pad');
    pad.style.setProperty('--energy', String(me.energy / MAX_ENERGY));
    pad.style.setProperty('--ultimate', String(me.ultimate / MAX_ULTIMATE));
    this.spells.forEach((b, i) => {
      const slot = i as Slot;
      const enough =
        slot === 3 ? me.ultimate >= MAX_ULTIMATE : me.energy >= SPELLBOOK[me.element][slot].cost;
      b.classList.toggle('off', !enough);
      b.classList.toggle('active', me.cast?.slot === slot);
      b.classList.toggle('ready', slot === 3 && canCast(me, 3));
    });
    this.get('.parry').classList.toggle('off', me.energy < PARRY_COST);
    this.get('.parry').classList.toggle('active', me.parry !== null);
    this.get('.dodge').classList.toggle('off', me.energy < ELEMENTS[me.element].dodgeCost);

    const { stick } = this.controls;
    const pad2 = this.get('.stick');
    pad2.classList.toggle('on', stick !== null);
    if (stick) {
      pad2.style.left = `${stick.x}px`;
      pad2.style.top = `${stick.y}px`;
      pad2.style.setProperty('--x', String(stick.dx));
      pad2.style.setProperty('--y', String(stick.dy));
    }

    this.get('.state').textContent = isUp(me) ? Hud.stateOf(me) : '';
    this.get('.crosshair').classList.toggle('on', aimPoint(w, me).target !== null);
    this.get('.crosshair').classList.toggle('lock', this.controls.locked);
    this.updateTags(w, camera);
  }

  /** Au-dessus de l'adversaire : le sort qu'il prépare, ou son état. */
  private updateTags(w: World, camera: THREE.Camera): void {
    w.mages.forEach((m, i) => {
      const el = this.names[i];
      if (i === 0) return;
      const casting = m.cast && !m.cast.released ? SPELLS[m.cast.spell].name : '';
      const text = isUp(m) ? casting || Hud.stateOf(m) : '';
      const life = m.kind === 'dummy' && isUp(m) && m.hp < m.maxHp;
      const visible = this.place(el, camera, m.pos.x, m.pos.y + 2.25, m.pos.z);
      el.hidden = !visible || (!text && !life);
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('casting', casting !== '');
      el.classList.toggle('life', life);
      el.style.setProperty('--c', ELEMENTS[m.element].color);
      el.style.setProperty('--hp', String(m.hp / m.maxHp));
    });
  }
}
