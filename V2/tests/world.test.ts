import { describe, expect, it } from 'vitest';
import { ITEMS, ITEM_ORDER, type ItemId } from '../src/sim/items';
import {
  ARENA_RADIUS,
  NEUTRAL,
  STEP,
  aimPoint,
  cameraRig,
  createWorld,
  stepWorld,
  type Input,
  type SimEvent,
  type World,
} from '../src/sim/world';
import { RESPAWN_TIME, centerOf } from '../src/sim/targets';
import { type Vec3, normalize, sub } from '../src/sim/vec';

function run(w: World, seconds: number, input: Partial<Input> = {}): SimEvent[] {
  const events: SimEvent[] = [];
  const base = { ...NEUTRAL, yaw: w.player.yaw, pitch: w.player.pitch };
  for (let i = 0; i < Math.round(seconds / STEP); i++)
    events.push(...stepWorld(w, { ...base, ...input }));
  return events;
}

const equip = (w: World, item: ItemId) => run(w, 0.6, { summon: item });

/** Tourne le personnage jusqu'à ce que le réticule soit sur `point`. */
function lookAt(w: World, point: Vec3): void {
  for (let i = 0; i < 30; i++) {
    const d = normalize(sub(point, cameraRig(w.player).pos));
    w.player.yaw = Math.atan2(d.x, d.z);
    w.player.pitch = Math.asin(d.y);
  }
}

describe('apparition des objets', () => {
  it.each(ITEM_ORDER)('fait apparaître puis utilise : %s', (id) => {
    const w = createWorld();
    expect(equip(w, id)).toContainEqual({ type: 'summon', item: id });
    expect(w.player.summon).toBe(1);
    expect(run(w, 1, { use: true }).some((e) => e.type === 'use' && e.item === id)).toBe(true);
  });

  it("n'utilise rien à mains nues ni pendant l'apparition", () => {
    const w = createWorld();
    expect(run(w, 0.5, { use: true })).toEqual([]);
    expect(run(w, 0.3, { summon: 'sword', use: true }).some((e) => e.type === 'use')).toBe(false);
  });

  it('fait réapparaître un objet lancé', () => {
    const w = createWorld();
    equip(w, 'spear');
    run(w, STEP, { use: true });
    expect(run(w, 0.6)).toContainEqual({ type: 'summon', item: 'spear' });
    run(w, 0.6);
    expect(w.player.summon).toBe(1);
  });

  it("range l'objet", () => {
    const w = createWorld();
    equip(w, 'sword');
    expect(run(w, STEP, { summon: null })).toContainEqual({ type: 'dismiss', item: 'sword' });
    expect(w.player.item).toBeNull();
  });
});

describe('toucher les cibles', () => {
  it.each(['spear', 'blaster'] as const)('%s touche ce que montre le réticule', (id) => {
    for (const index of [0, 1, 2, 4, 5]) {
      const w = createWorld();
      equip(w, id);
      const target = w.targets[index];
      lookAt(w, centerOf(target));
      expect(aimPoint(w).targetId).toBe(index);
      run(w, STEP, { use: true });
      run(w, 0.8);
      expect(target.sinceHit).toBeLessThan(1);
    }
  });

  it('la tête fait deux fois plus mal', () => {
    const w = createWorld();
    equip(w, 'blaster');
    lookAt(w, { x: 0, y: 1.65, z: 5 });
    run(w, STEP, { use: true });
    const hit = run(w, 0.5).find((e) => e.type === 'hit');
    expect(hit).toMatchObject({ head: true, damage: ITEMS.blaster.damage * 2 });
  });

  it('la bombe explose sur plusieurs mannequins', () => {
    const w = createWorld();
    equip(w, 'bomb');
    lookAt(w, { x: -1.4, y: 0, z: 6.6 });
    run(w, STEP, { use: true });
    const events = run(w, 2.5);
    expect(events.filter((e) => e.type === 'explosion')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'hit').length).toBeGreaterThan(1);
  });

  it("l'épée ne touche qu'à portée", () => {
    const w = createWorld();
    equip(w, 'sword');
    expect(run(w, 0.5, { use: true }).some((e) => e.type === 'hit')).toBe(false);
    w.player.pos.z = 3.5;
    expect(run(w, 0.5, { use: true }).some((e) => e.type === 'hit')).toBe(true);
  });

  it('un mannequin au sol se relève', () => {
    const w = createWorld();
    equip(w, 'hammer');
    w.player.pos.z = 3;
    run(w, 2.2, { use: true });
    expect(w.targets[0].hp).toBe(0);
    expect(w.stats.kos).toBe(1);
    run(w, RESPAWN_TIME + 0.1);
    expect(w.targets[0].hp).toBe(100);
  });
});

describe('déplacement', () => {
  it('reste dans le terrain et ne traverse pas les mannequins', () => {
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
