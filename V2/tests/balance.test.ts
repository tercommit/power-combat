/** Duels entre ordinateurs : aucun mage ne doit écraser ou subir tous les autres. */
import { expect, it } from 'vitest';
import { type Difficulty, RivalAi } from '../src/sim/ai';
import { ELEMENT_ORDER, type ElementId } from '../src/sim/elements';
import { stepWorld } from '../src/sim/step';
import { STEP, createWorld } from '../src/sim/world';

const DUELS = 20;

function duel(
  a: ElementId,
  b: ElementId,
  seed: number,
  levels: [Difficulty, Difficulty] = ['normal', 'normal'],
): { winner: 0 | 1 | null; time: number } {
  const w = createWorld({ mode: 'duel', player: a, rival: b });
  const ais = [new RivalAi(0, levels[0], seed), new RivalAi(1, levels[1], seed + 500)];
  while (w.phase.name !== 'end' && w.time < 110)
    stepWorld(
      w,
      ais.map((ai) => ai.update(w)),
    );
  return { winner: w.phase.winner, time: w.time - w.phase.time * STEP };
}

it('les cinq mages ont des chances comparables', () => {
  const rows: string[] = [];
  const rates: number[] = [];
  for (const a of ELEMENT_ORDER) {
    let wins = 0;
    let games = 0;
    let time = 0;
    const cells = ELEMENT_ORDER.filter((b) => b !== a).map((b) => {
      let won = 0;
      for (let s = 0; s < DUELS; s++) {
        // Chaque mage joue des deux côtés.
        const r = s % 2 ? duel(a, b, s + 1) : duel(b, a, s + 1);
        if (r.winner === (s % 2 ? 0 : 1)) won++;
        time += r.time;
        games++;
      }
      wins += won;
      return `${b} ${Math.round((won / DUELS) * 100)}%`;
    });
    rates.push(wins / games);
    rows.push(
      `${a}: ${Math.round((wins / games) * 100)}% ~${Math.round(time / games)}s | ${cells.join(' ')}`,
    );
  }
  for (const r of rates) {
    expect(r, rows.join('\n')).toBeGreaterThan(0.33);
    expect(r, rows.join('\n')).toBeLessThan(0.67);
  }
}, 60000);

it('un rival de niveau supérieur gagne nettement plus souvent', () => {
  for (const levels of [
    ['easy', 'normal'],
    ['normal', 'hard'],
  ] as [Difficulty, Difficulty][]) {
    let wins = 0;
    for (let s = 0; s < 50; s++) {
      const id = ELEMENT_ORDER[s % 5];
      if (duel(id, id, s + 1, levels).winner === 1) wins++;
    }
    expect(wins / 50, levels.join(' / ')).toBeGreaterThan(0.6);
  }
}, 60000);
