/** Choix du mage, de l'adversaire et de la difficulté. */
import { type Difficulty, SKILLS, randomElement } from '../sim/ai';
import { ELEMENTS, ELEMENT_ORDER, type ElementId } from '../sim/elements';
import { SPELLBOOK } from '../sim/spells';
import type { World } from '../sim/world';
import { ICONS, ROLES } from './icons';

export interface Setup {
  mode: World['mode'];
  player: ElementId;
  rival: ElementId;
  difficulty: Difficulty;
}

const RANKS = ['Simple', 'Moyenne', 'Élaborée', 'Ultime'];

export class Menu {
  private player: ElementId = 'fire';
  private rival: ElementId | 'random' = 'random';
  private difficulty: Difficulty = 'normal';

  constructor(
    private readonly root: HTMLElement,
    /** Le mage présenté derrière le menu change avec le choix. */
    private readonly preview: (id: ElementId) => void,
    private readonly start: (setup: Setup) => void,
  ) {
    root.className = 'menu';
    root.innerHTML = `
      <h1>Invocateur</h1>
      <div class="panel">
        <div class="tabs" role="group" aria-label="Ton mage">${ELEMENT_ORDER.map(
          (id) =>
            `<button data-player="${id}" style="--c:${ELEMENTS[id].color}"><i>${ICONS[id]}</i>${ELEMENTS[id].name}</button>`,
        ).join('')}</div>
        <div class="sheet"></div>
        <div class="options">
          <label>Adversaire
            <select name="rival"><option value="random">Au hasard</option>${ELEMENT_ORDER.map(
              (id) => `<option value="${id}">${ICONS[id]} ${ELEMENTS[id].name}</option>`,
            ).join('')}</select>
          </label>
          <label>Niveau
            <select name="difficulty">${Object.entries(SKILLS)
              .map(([id, s]) => `<option value="${id}">${s.name}</option>`)
              .join('')}</select>
          </label>
        </div>
        <div class="go">
          <button class="training">Entraînement</button>
          <button class="duel">Duel</button>
        </div>
      </div>`;
    const select = (name: string) => root.querySelector<HTMLSelectElement>(`[name=${name}]`)!;
    select('difficulty').value = this.difficulty;
    select('difficulty').onchange = (e) =>
      (this.difficulty = (e.target as HTMLSelectElement).value as Difficulty);
    select('rival').onchange = (e) =>
      (this.rival = (e.target as HTMLSelectElement).value as ElementId | 'random');
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-player]'))
      b.onclick = () => this.choose(b.dataset.player as ElementId);
    root.querySelector<HTMLButtonElement>('.duel')!.onclick = () => this.go('duel');
    root.querySelector<HTMLButtonElement>('.training')!.onclick = () => this.go('training');
  }

  show(): void {
    this.root.hidden = false;
    this.choose(this.player);
  }

  hide(): void {
    this.root.hidden = true;
  }

  private go(mode: World['mode']): void {
    const { player, difficulty } = this;
    // À l'entraînement, le mannequin tire des boules de feu : faciles à lire et à parer.
    const rival =
      mode === 'training' ? 'fire' : this.rival === 'random' ? randomElement() : this.rival;
    this.start({ mode, player, rival, difficulty });
  }

  private choose(id: ElementId): void {
    this.player = id;
    const data = ELEMENTS[id];
    this.root.style.setProperty('--c', data.color);
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-player]')) {
      const selected = b.dataset.player === id;
      b.classList.toggle('selected', selected);
      b.setAttribute('aria-pressed', String(selected));
    }
    this.root.querySelector('.sheet')!.innerHTML = `
      <p class="role"><b>${ROLES[data.role]}</b> ${data.style}</p>
      <ul>${SPELLBOOK[id]
        .map(
          (s) =>
            `<li class="${s.slot === 3 ? 'ultimate' : ''}"><small>${RANKS[s.slot]}${s.cost ? ` · ${s.cost}` : ''}</small><b>${s.name}</b><span>${s.hint}</span></li>`,
        )
        .join('')}</ul>`;
    this.preview(id);
  }
}
