import { describe, expect, it } from 'vitest';
import { ELEMENTS, ELEMENT_ORDER, type ElementId } from '../src/sim/elements';
import { RESPAWN_TIME, centerOf } from '../src/sim/targets';
import { type Vec3, normalize, sub } from '../src/sim/vec';
import {
  ARENA_RADIUS,
  NEUTRAL,
  STEP,
  TORNADO_LIFE,
  aimPoint,
  cameraRig,
  createWorld,
  stepWorld,
  type Input,
  type SimEvent,
  type World,
} from '../src/sim/world';

function run(w: World, seconds: number, input: Partial<Input> = {}): SimEvent[] {
  const events: SimEvent[] = [];
  const base = { ...NEUTRAL, yaw: w.player.yaw, pitch: w.player.pitch };
  for (let i = 0; i < Math.round(seconds / STEP); i++)
    events.push(...stepWorld(w, { ...base, ...input }));
  return events;
}

const equip = (w: World, element: ElementId) => run(w, 0.8, { summon: element });
const hitsOf = (events: SimEvent[]) => events.filter((e) => e.type === 'hit');
const combosOf = (events: SimEvent[]) =>
  events.flatMap((e) => (e.type === 'combo' ? [e.combo] : []));

/** Lance le sort une seule fois, puis laisse passer du temps. */
function castOnce(w: World, seconds = 1): SimEvent[] {
  return [...run(w, STEP, { use: true }), ...run(w, seconds)];
}

/** Tourne le personnage jusqu'à ce que le réticule soit sur `point`. */
function lookAt(w: World, point: Vec3): void {
  for (let i = 0; i < 30; i++) {
    const d = normalize(sub(point, cameraRig(w.player).pos));
    w.player.yaw = Math.atan2(d.x, d.z);
    w.player.pitch = Math.asin(d.y);
  }
}

describe('invocation', () => {
  it.each(ELEMENT_ORDER)('invoque puis lance le sort : %s', (id) => {
    const w = createWorld();
    expect(equip(w, id)).toContainEqual({ type: 'summon', element: id });
    expect(w.player.summon).toBe(1);
    expect(castOnce(w)).toContainEqual({ type: 'cast', element: id });
  });

  it("ne lance rien à mains nues ni pendant l'invocation", () => {
    const w = createWorld();
    expect(run(w, 0.5, { use: true })).toEqual([]);
    expect(run(w, 0.5, { summon: 'fire', use: true }).some((e) => e.type === 'cast')).toBe(false);
  });

  it('réinvoque la lance après le lancer, et dissipe sur demande', () => {
    const w = createWorld();
    equip(w, 'ice');
    expect(castOnce(w)).toContainEqual({ type: 'summon', element: 'ice' });
    expect(run(w, STEP, { summon: null })).toContainEqual({ type: 'dismiss', element: 'ice' });
    expect(w.player.element).toBeNull();
  });
});

describe('sorts', () => {
  it.each(['ice', 'lightning'] as const)('%s touche ce que montre le réticule', (id) => {
    for (const index of [0, 1, 2, 4, 5]) {
      const w = createWorld();
      equip(w, id);
      lookAt(w, centerOf(w.targets[index]));
      expect(aimPoint(w).targetId).toBe(index);
      expect(hitsOf(castOnce(w)).some((e) => e.type === 'hit' && e.targetId === index)).toBe(true);
    }
  });

  it('le feu ne touche qu’à portée, puis brûle dans la durée', () => {
    const w = createWorld();
    equip(w, 'fire');
    expect(hitsOf(castOnce(w))).toEqual([]);
    w.player.pos.z = 3.3;
    castOnce(w, 4);
    expect(w.targets[0].hp).toBe(100 - ELEMENTS.fire.damage - 6 * 5);
    expect(w.targets[0].burn).toBe(0);
  });

  it('la glace gèle sur place, et la tête compte double', () => {
    const w = createWorld();
    equip(w, 'ice');
    lookAt(w, { x: 0, y: 1.65, z: 5 });
    const events = castOnce(w, 0.6);
    expect(hitsOf(events)[0]).toMatchObject({ head: true, damage: ELEMENTS.ice.damage * 2 });
    expect(w.targets[0].freeze).toBeGreaterThan(0);
  });

  it('la foudre saute sur les cibles voisines', () => {
    const w = createWorld();
    equip(w, 'lightning');
    lookAt(w, centerOf(w.targets[0]));
    const events = castOnce(w);
    const bolt = events.find((e) => e.type === 'bolt');
    expect(bolt?.type === 'bolt' && bolt.points.length).toBeGreaterThanOrEqual(4);
    expect(new Set(hitsOf(events).map((e) => e.type === 'hit' && e.targetId)).size).toBeGreaterThan(
      2,
    );
  });

  it('la terre projette en l’air, puis la cible retombe', () => {
    const w = createWorld();
    equip(w, 'earth');
    w.player.pos.z = 2;
    castOnce(w, 0.7);
    expect(w.targets[0].pos.y).toBeGreaterThan(0.5);
    run(w, 1.5);
    expect(w.targets[0].pos.y).toBe(0);
  });

  it('la tornade regroupe les cibles, qui reviennent ensuite à leur place', () => {
    const w = createWorld();
    equip(w, 'wind');
    lookAt(w, { x: 0, y: 0, z: 9 });
    castOnce(w, 2);
    const gap = Math.hypot(
      w.targets[1].pos.x - w.targets[2].pos.x,
      w.targets[1].pos.z - w.targets[2].pos.z,
    );
    expect(gap).toBeLessThan(4);
    run(w, TORNADO_LIFE + 8);
    expect(w.tornadoes).toEqual([]);
    expect(w.targets[1].pos.x).toBeCloseTo(w.targets[1].home.x, 3);
  });
});

describe('combos', () => {
  const frozen = () => {
    const w = createWorld();
    w.player.pos.z = 3;
    w.targets[0].freeze = 3;
    return w;
  };

  it('brisure : le marteau pulvérise une cible gelée', () => {
    const w = frozen();
    equip(w, 'earth');
    expect(combosOf(castOnce(w))).toEqual(['shatter']);
    expect(w.targets[0].hp).toBe(0);
  });

  it('vapeur : le feu fait fondre une cible gelée', () => {
    const w = frozen();
    equip(w, 'fire');
    expect(combosOf(castOnce(w))).toEqual(['steam']);
    expect(w.targets[0].freeze).toBe(0);
  });

  it('tornade de feu : au contact d’une cible en feu, une seule fois', () => {
    const w = createWorld();
    equip(w, 'wind');
    w.targets[0].burn = 3;
    expect(combosOf(castOnce(w, 2.5))).toEqual(['firestorm']);
  });

  it('tornade de feu : d’un coup d’épée', () => {
    const w = createWorld();
    equip(w, 'fire');
    w.tornadoes.push({
      id: 99,
      pos: { x: 0, y: 0, z: 2 },
      vel: { x: 0, y: 0, z: 0 },
      age: 0,
      fire: false,
    });
    w.targets.length = 0;
    expect(combosOf(castOnce(w))).toEqual(['firestorm']);
  });
});

describe('monde', () => {
  it('une cible au sol se relève sans aucun état', () => {
    const w = createWorld();
    w.player.pos.z = 3;
    w.targets[0].hp = 10;
    equip(w, 'fire');
    castOnce(w);
    expect(w.targets[0].hp).toBe(0);
    run(w, RESPAWN_TIME);
    expect(w.targets[0]).toMatchObject({ hp: 100, burn: 0, freeze: 0, shock: 0 });
  });

  it('le mage reste dans le terrain et ne traverse pas les mannequins', () => {
    const w = createWorld();
    run(w, 3, { moveForward: 1 });
    const t = w.targets[0].pos;
    expect(Math.hypot(w.player.pos.x - t.x, w.player.pos.z - t.z)).toBeGreaterThan(0.69);
    run(w, 12, { moveForward: -1 });
    expect(Math.hypot(w.player.pos.x, w.player.pos.z)).toBeLessThanOrEqual(ARENA_RADIUS + 1e-6);
  });

  it('la caméra ne passe jamais sous le sol', () => {
    const w = createWorld();
    run(w, STEP, { pitch: 1.1 });
    expect(cameraRig(w.player).pos.y).toBeGreaterThan(0.2);
  });
});
