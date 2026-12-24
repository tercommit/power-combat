/**
 * État d'un duel (ou d'un entraînement) et événements envoyés au rendu.
 * Tout est à pas fixe et sans rendu ; la logique est dans mage.ts, combat.ts,
 * entities.ts et step.ts.
 */
import { ELEMENTS, type ElementId, type ReactionId } from './elements';
import type { ProjectileSpell, Slot, SpellId, WallSpell, ZoneSpell } from './spells';
import { type Vec3, vec } from './vec';

export const STEP = 1 / 60;
export const ARENA_RADIUS = 18;
export const MAX_ENERGY = 100;
export const MAX_ULTIMATE = 100;
export const DUMMY_HP = 150;
export const DODGE_TIME = 0.36;
/** Intouchable pendant cette première partie de l'esquive. */
export const DODGE_SAFE = 0.3;
export const PARRY_RECOVERY = 0.38;
export const PARRY_COST = 8;
export const INTRO_TIME = 2.4;
export const ROUND_END_TIME = 3.2;
export const ROUND_TIME = 99;
export const WINS_NEEDED = 2;

export interface Cast {
  spell: SpellId;
  slot: Slot;
  time: number;
  /** L'effet du sort a déjà eu lieu. */
  released: boolean;
}

export interface Mage {
  id: number;
  /** 'dummy' = mannequin d'entraînement : ne bouge pas et se relève. */
  kind: 'mage' | 'dummy';
  team: 0 | 1;
  element: ElementId;
  home: Vec3;
  pos: Vec3;
  velocityY: number;
  /** Recul subi, en m/s, qui s'amortit. */
  push: Vec3;
  yaw: number;
  pitch: number;
  /** Déplacement effectif dans le repère du mage, repris par l'animation. */
  moveForward: number;
  moveRight: number;
  hp: number;
  maxHp: number;
  energy: number;
  ultimate: number;
  cast: Cast | null;
  /** Temps depuis le début de la parade ; active jusqu'à parryWindow, puis à découvert. */
  parry: number | null;
  /** Esquive en cours : temps écoulé et direction. */
  dodge: { time: number; dir: Vec3 } | null;
  /** États subis : temps restant en secondes (0 = inactif). */
  burn: number;
  slow: number;
  freeze: number;
  shock: number;
  disoriented: number;
  /** Projeté en l'air par un sort : ne contrôle rien jusqu'à l'atterrissage. */
  launched: boolean;
  /** Immunité temporaire au contrôle (gel, choc, désorientation), contre l'acharnement. */
  steady: number;
  /** Protections : temps restant ; frostHp = dégâts que l'armure peut encore absorber. */
  frostArmor: number;
  frostHp: number;
  stoneSkin: number;
  /** Protégé par son ultime (blizzard, colosse) : dégâts réduits. */
  guarded: number;
  /** Insaisissable (ouragan). */
  evasive: number;
  sinceHit: number;
  /** Temps écoulé depuis le K.O. (si hp = 0). */
  downTime: number;
  /** Caméra : recul supplémentaire pendant les ultimes. */
  zoom: number;
}

export interface Projectile {
  id: number;
  spell: ProjectileSpell;
  owner: number;
  pos: Vec3;
  vel: Vec3;
  age: number;
  power: number;
  /** Nombre de renvois (parade ou bourrasque). */
  bounces: number;
}

export interface Zone {
  id: number;
  spell: ZoneSpell;
  owner: number;
  /** Au sol (y = 0), sauf l'orbe foudroyante (y = 1,3). */
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  age: number;
  /** Mages déjà touchés (ou ayant esquivé) : une zone ne frappe qu'une fois. */
  struck: number[];
  /** Tornade embrasée : elle blesse alors tout le monde. */
  fire: boolean;
  /** Colosse : point de la prochaine frappe pendant son annonce, sinon null. */
  mark: Vec3 | null;
}

export interface Wall {
  id: number;
  spell: WallSpell;
  owner: number;
  pos: Vec3;
  /** Direction de la face avant. */
  yaw: number;
  hp: number;
  age: number;
}

/** Nuage de vapeur : cache ceux qui sont dedans. */
export interface Cloud {
  id: number;
  pos: Vec3;
  age: number;
}
export const CLOUD_LIFE = 5;
export const CLOUD_RADIUS = 3.5;

export type SimEvent =
  /** Début du geste, puis moment où le sort part. */
  | { type: 'windup' | 'cast'; mage: number; spell: SpellId }
  | {
      type: 'hit';
      mage: number;
      by: number;
      spell: SpellId;
      pos: Vec3;
      damage: number;
      /** Dégâts répétés (brûlure, tornade…), à montrer discrètement. */
      dot: boolean;
      /** Absorbé par l'armure de givre. */
      absorbed: boolean;
      ko: boolean;
    }
  /** Un projectile s'écrase sur le décor, un mur ou une tornade. */
  | { type: 'impact'; spell: ProjectileSpell; pos: Vec3 }
  /** Éclairs instantanés, de point en point (`fromHand` : le premier est la main du mage). */
  | { type: 'bolt'; spell: 'chain' | 'stormOrb'; by: number; points: Vec3[]; fromHand: boolean }
  /** Frappe annoncée qui se produit : pilier, dragon, poing du colosse, fin du blizzard. */
  | { type: 'erupt'; spell: ZoneSpell; zone: number; by: number; pos: Vec3 }
  | {
      type: 'wall';
      wall: number;
      spell: WallSpell;
      pos: Vec3;
      yaw: number;
      state: 'up' | 'down' | 'broken';
    }
  | { type: 'parryStart' | 'parryMiss' | 'dodge' | 'evade'; mage: number }
  /** Parade réussie : sort renvoyé (reflected) ou lanceur `by` désorienté. */
  | { type: 'parry'; mage: number; by: number; reflected: boolean; pos: Vec3 }
  | { type: 'reaction'; reaction: ReactionId; pos: Vec3 }
  | { type: 'ultimateReady'; mage: number }
  | { type: 'frozen' | 'disoriented'; mage: number }
  | { type: 'round'; state: 'intro' | 'fight' | 'end' | 'match'; winner: 0 | 1 | null };

export interface Phase {
  name: 'intro' | 'fight' | 'end' | 'match';
  time: number;
  /** Vainqueur de la manche ou du match, null en cas d'égalité. */
  winner: 0 | 1 | null;
}

export interface World {
  mode: 'duel' | 'training';
  time: number;
  phase: Phase;
  round: number;
  wins: [number, number];
  /** mages[0] est toujours le joueur. */
  mages: Mage[];
  projectiles: Projectile[];
  zones: Zone[];
  walls: Wall[];
  clouds: Cloud[];
  nextId: number;
}

function createMage(
  id: number,
  kind: Mage['kind'],
  team: 0 | 1,
  element: ElementId,
  home: Vec3,
): Mage {
  const hp = kind === 'dummy' ? DUMMY_HP : ELEMENTS[element].hp;
  return {
    id,
    kind,
    team,
    element,
    home,
    pos: { ...home },
    velocityY: 0,
    push: vec(),
    yaw: team === 0 ? 0 : Math.PI,
    pitch: 0,
    moveForward: 0,
    moveRight: 0,
    hp,
    maxHp: hp,
    energy: MAX_ENERGY,
    ultimate: 0,
    cast: null,
    parry: null,
    dodge: null,
    burn: 0,
    slow: 0,
    freeze: 0,
    shock: 0,
    disoriented: 0,
    launched: false,
    steady: 0,
    frostArmor: 0,
    frostHp: 0,
    stoneSkin: 0,
    guarded: 0,
    evasive: 0,
    sinceHit: 99,
    downTime: 0,
    zoom: 0,
  };
}

export interface MatchOptions {
  mode: World['mode'];
  player: ElementId;
  rival: ElementId;
}

function createMages({ mode, player, rival }: MatchOptions): Mage[] {
  const me = createMage(0, 'mage', 0, player, vec(0, 0, -6));
  if (mode === 'duel') return [me, createMage(1, 'mage', 1, rival, vec(0, 0, 6))];
  const dummy = (id: number, x: number, z: number) =>
    createMage(id, 'dummy', 1, rival, vec(x, 0, z));
  // Le mannequin 1 tire régulièrement, pour s'entraîner à parer et à esquiver.
  return [me, dummy(1, 0, 6), dummy(2, -4, 3), dummy(3, 4, 3)];
}

export const createWorld = (options: MatchOptions): World => ({
  mode: options.mode,
  time: 0,
  phase: { name: options.mode === 'duel' ? 'intro' : 'fight', time: 0, winner: null },
  round: 1,
  wins: [0, 0],
  mages: createMages(options),
  projectiles: [],
  zones: [],
  walls: [],
  clouds: [],
  nextId: 0,
});

/** Remet les mages en place pour la manche suivante ; l'ultime est conservée. */
export function resetRound(w: World): void {
  w.mages = w.mages.map((m) => ({
    ...createMage(m.id, m.kind, m.team, m.element, m.home),
    ultimate: m.ultimate,
  }));
  w.projectiles = [];
  w.zones = [];
  w.walls = [];
  w.clouds = [];
}

export const isUp = (m: Mage): boolean => m.hp > 0;
export const centerOf = (m: Mage): Vec3 => vec(m.pos.x, m.pos.y + 1.1, m.pos.z);
/** Ne peut ni bouger ni agir. */
export const isHelpless = (m: Mage): boolean =>
  !isUp(m) || m.freeze > 0 || m.shock > 0 || m.disoriented > 0 || m.launched;
export const foesOf = (w: World, team: 0 | 1): Mage[] =>
  w.mages.filter((m) => m.team !== team && isUp(m));
