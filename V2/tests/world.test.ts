import { describe, expect, it } from 'vitest';
import { aimPoint, cameraRig } from '../src/sim/aim';
import { ELEMENTS, ELEMENT_ORDER, type ElementId } from '../src/sim/elements';
import { SPELLBOOK, SPELLS, type Slot } from '../src/sim/spells';
import { type Input, NEUTRAL, lookAt, stepWorld } from '../src/sim/step';
import {
  ARENA_RADIUS,
  INTRO_TIME,
  STEP,
  type SimEvent,
  type World,
  centerOf,
  createWorld,
  resetRound,
} from '../src/sim/world';

/** Duel en cours, les deux mages face à face à `gap` mètres. */
function duel(player: ElementId, rival: ElementId, gap = 8): World {
  const w = createWorld({ mode: 'duel', player, rival });
  w.phase = { name: 'fight', time: 0, winner: null };
  w.mages[0].pos.z = -gap / 2;
  w.mages[1].pos.z = gap / 2;
  return w;
}

type Order = Partial<Input>;

/** Avance le temps ; chaque mage regarde l'autre. Les ordres ponctuels ne durent qu'un pas. */
function run(w: World, seconds: number, a: Order = {}, b: Order = {}): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    const inputs = [a, b].map((order, id) => ({
      ...NEUTRAL,
      ...lookAt(w.mages[id], centerOf(w.mages[1 - id])),
      ...order,
      ...(i > 0 && { cast: null, parry: false, dodge: false, jump: false }),
    }));
    events.push(...stepWorld(w, inputs));
  }
  return events;
}

const of = <T extends SimEvent['type']>(events: SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const cast = (slot: Slot): Order => ({ cast: slot });
/** Laisse le projectile de A arriver à `distance` de B. */
function until(w: World, test: () => boolean): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < 300 && !test(); i++) events.push(...run(w, STEP));
  expect(test()).toBe(true);
  return events;
}
const incoming = (w: World, d: number) => () =>
  w.projectiles.some((p) => Math.abs(p.pos.z - w.mages[1].pos.z) < d);

describe('sorts', () => {
  const all = ELEMENT_ORDER.flatMap((e) => SPELLBOOK[e].map((s) => [s.name, s] as const));

  it.each(all)('%s : part, coûte son énergie et agit', (_, spell) => {
    const w = duel(spell.element, 'wind', spell.id === 'rampart' ? 3 : 6);
    w.mages[0].ultimate = 100;
    const events = run(w, STEP, cast(spell.slot));
    expect(events).toContainEqual({ type: 'windup', mage: 0, spell: spell.id });
    if (spell.slot === 3) expect(w.mages[0].ultimate).toBe(0);
    else expect(w.mages[0].energy).toBeCloseTo(100 - spell.cost, 0);
    events.push(...run(w, 7));
    expect(events).toContainEqual({ type: 'cast', mage: 0, spell: spell.id });
    if (spell.damage > 0)
      expect(of(events, 'hit').some((e) => e.mage === 1 && e.spell === spell.id)).toBe(true);
  });

  it('refuse un sort sans énergie, et une ultime sans jauge pleine', () => {
    const w = duel('fire', 'ice');
    w.mages[0].energy = 5;
    w.mages[0].ultimate = 99;
    expect(run(w, STEP, cast(0))).toEqual([]);
    expect(run(w, STEP, cast(3))).toEqual([]);
  });

  it('la vague de flammes passe sous un saut', () => {
    const w = duel('fire', 'earth', 6);
    run(w, SPELLS.flameWave.windup + 0.15, cast(1));
    const events = run(w, 1, {}, { jump: true });
    expect(of(events, 'hit')).toEqual([]);
  });

  it('l’armure de givre absorbe et gèle un attaquant proche', () => {
    const w = duel('ice', 'fire', 3);
    run(w, 1.2, cast(2));
    const events = run(w, 0.6, {}, cast(0));
    expect(of(events, 'hit')[0]).toMatchObject({ mage: 0, absorbed: true });
    expect(w.mages[0].hp).toBe(ELEMENTS.ice.hp);
    expect(w.mages[1].freeze).toBeGreaterThan(0);
  });
});

describe('parade et esquive', () => {
  it('une parade au bon moment renvoie le projectile, plus fort', () => {
    const w = duel('fire', 'lightning');
    run(w, SPELLS.fireball.windup + 0.05, cast(0));
    until(w, incoming(w, 2));
    const events = run(w, 1.5, {}, { parry: true });
    expect(of(events, 'parry')[0]).toMatchObject({ mage: 1, by: 0, reflected: true });
    expect(w.mages[1].hp).toBe(ELEMENTS.lightning.hp);
    const hit = of(events, 'hit').find((e) => !e.dot)!;
    expect(hit).toMatchObject({ mage: 0, by: 1, spell: 'fireball' });
    expect(hit.damage).toBeGreaterThan(SPELLS.fireball.damage);
  });

  it('parer une attaque directe désoriente l’adversaire', () => {
    const w = duel('wind', 'earth', 5);
    run(w, SPELLS.gust.windup - 0.1, cast(1));
    const events = run(w, 0.4, {}, { parry: true });
    expect(of(events, 'parry')[0]).toMatchObject({ mage: 1, reflected: false });
    expect(w.mages[0].disoriented).toBeGreaterThan(1.5);
    expect(run(w, STEP, cast(0))).toEqual([]);
  });

  it('une parade trop tôt laisse à découvert', () => {
    const w = duel('fire', 'lightning');
    const events = run(w, 0.4, {}, { parry: true });
    expect(of(events, 'parryMiss')).toHaveLength(1);
    expect(w.mages[1].parry).not.toBeNull();
    expect(run(w, STEP, {}, cast(0))).toEqual([]);
  });

  it('les défensifs ont une parade plus longue que les offensifs', () => {
    for (const d of ['ice', 'earth'] as const)
      for (const o of ['fire', 'lightning'] as const) {
        expect(ELEMENTS[d].parryWindow).toBeGreaterThan(ELEMENTS[o].parryWindow);
        expect(ELEMENTS[d].parryStun).toBeGreaterThan(ELEMENTS[o].parryStun);
        expect(ELEMENTS[o].reflectPower).toBeGreaterThan(ELEMENTS[d].reflectPower);
      }
  });

  it('l’esquive rend intouchable et coûte de l’énergie', () => {
    const w = duel('fire', 'wind');
    run(w, SPELLS.fireball.windup + 0.05, cast(0));
    until(w, incoming(w, 1.6));
    const before = w.mages[1].energy;
    const events = run(w, 0.6, {}, { dodge: true, moveRight: 1 });
    expect(of(events, 'hit')).toEqual([]);
    expect(Math.abs(w.mages[1].pos.x)).toBeGreaterThan(2);
    expect(before - w.mages[1].energy).toBeLessThan(ELEMENTS.fire.dodgeCost);
  });
});

describe('réactions', () => {
  const wallThen = (attacker: ElementId, defender: ElementId, slot: Slot) => {
    const w = duel(attacker, defender);
    run(w, 1, {}, cast(1));
    expect(w.walls).toHaveLength(1);
    return { w, events: run(w, 1.2, cast(slot)) };
  };
  const names = (events: SimEvent[]) => of(events, 'reaction').map((e) => e.reaction);

  it.each([0, 1] as const)('feu contre mur de glace : vapeur (attaque %i)', (slot) => {
    const { w, events } = wallThen('fire', 'ice', slot);
    expect(names(events)).toEqual(['steam']);
    expect(w.walls).toEqual([]);
    expect(w.clouds).toHaveLength(1);
    expect(of(events, 'hit')).toEqual([]);
  });

  it('rocher contre mur de glace : éclats qui blessent', () => {
    const { events } = wallThen('earth', 'ice', 0);
    expect(names(events)).toEqual(['shatter']);
    expect(of(events, 'hit').some((e) => e.mage === 1 && e.spell === 'shards')).toBe(true);
  });

  it('foudre contre rempart : absorbée', () => {
    const { w, events } = wallThen('lightning', 'earth', 0);
    expect(names(events)).toEqual(['absorb']);
    expect(w.mages[1].hp).toBe(ELEMENTS.earth.hp);
  });

  it('la bourrasque renvoie une boule de feu', () => {
    const w = duel('wind', 'fire', 9);
    run(w, SPELLS.fireball.windup - 0.1, {}, cast(0));
    const events = run(w, 1.5, cast(1));
    expect(names(events)).toContain('deflect');
    expect(of(events, 'hit').some((e) => e.mage === 1 && e.spell === 'fireball')).toBe(true);
  });

  it('le feu embrase une tornade, qui blesse aussi son créateur', () => {
    const w = duel('fire', 'wind', 7);
    run(w, SPELLS.tornado.windup + 0.1, {}, cast(2));
    const events = run(w, 0.8, cast(0));
    expect(names(events)).toEqual(['firestorm']);
    w.mages[1].pos = { ...w.zones[0].pos };
    expect(of(run(w, 0.6), 'hit').some((e) => e.mage === 1)).toBe(true);
  });
});

describe('manches', () => {
  it('commence par une annonce, puis se gagne en deux manches', () => {
    const w = createWorld({ mode: 'duel', player: 'fire', rival: 'ice' });
    expect(run(w, 1, cast(0))).toEqual([]);
    run(w, INTRO_TIME);
    expect(w.phase.name).toBe('fight');
    w.mages[1].hp = 0;
    run(w, STEP);
    expect(w.wins).toEqual([1, 0]);
    run(w, 7);
    expect(w).toMatchObject({ round: 2, phase: { name: 'fight' } });
    expect(w.mages[1].hp).toBe(ELEMENTS.ice.hp);
    w.mages[1].hp = 0;
    run(w, 4);
    expect(w.phase).toMatchObject({ name: 'match', winner: 0 });
  });

  it('garde l’ultime d’une manche à l’autre', () => {
    const w = duel('fire', 'ice');
    w.mages[0].ultimate = 60;
    resetRound(w);
    expect(w.mages[0].ultimate).toBe(60);
  });

  it('à l’entraînement, un mannequin tire et les autres se relèvent', () => {
    const w = createWorld({ mode: 'training', player: 'fire', rival: 'fire' });
    expect(run(w, 4)).toContainEqual({ type: 'cast', mage: 1, spell: 'fireball' });
    w.mages[2].hp = 0;
    run(w, 3);
    expect(w.mages[2].hp).toBe(w.mages[2].maxHp);
  });
});

describe('déplacement et visée', () => {
  it('reste dans l’arène et ne traverse ni mur ni adversaire', () => {
    const w = duel('ice', 'fire', 4);
    run(w, 2, { moveForward: 1 });
    const [a, b] = w.mages.map((m) => m.pos);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.75);
    expect(a.z).toBeLessThan(b.z);
    run(w, 14, { moveForward: -1 });
    const { x, z } = w.mages[0].pos;
    expect(Math.hypot(x, z)).toBeLessThanOrEqual(ARENA_RADIUS + 1e-6);
  });

  it('le verrouillage place l’adversaire sous le réticule, à toute distance', () => {
    for (const gap of [1.5, 3, 8, 20]) {
      const w = duel('fire', 'ice', gap);
      run(w, STEP);
      expect(aimPoint(w, w.mages[0]).target?.id).toBe(1);
    }
  });

  it('la caméra ne passe jamais sous le sol', () => {
    const w = duel('fire', 'ice');
    run(w, STEP, { pitch: 1.1 });
    expect(cameraRig(w.mages[0]).pos.y).toBeGreaterThan(0.2);
  });
});
