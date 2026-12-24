/** Clavier + souris (pointeur capturé) et tactile, réunis en une seule entrée. */
import type { Slot } from '../sim/spells';
import { type Input, canCast, lookAt } from '../sim/step';
import { clamp } from '../sim/vec';
import { STEP, type World, centerOf, foesOf } from '../sim/world';

const MOUSE_SPEED = 0.0024;
const TOUCH_SPEED = 0.006;
const STICK_RADIUS = 50;
/** Un appui un peu trop tôt reste valable ce temps-là, en secondes. */
const BUFFER = 0.3;
/** Après un glissement manuel, délai avant que le verrouillage reprenne. */
const LOCK_PAUSE = 0.7;

type Action = Slot | 'parry' | 'dodge' | 'jump';

const KEYS: Record<string, Action> = {
  KeyE: 2,
  KeyR: 3,
  KeyF: 'parry',
  ShiftLeft: 'dodge',
  ShiftRight: 'dodge',
  Space: 'jump',
};

export class Controls {
  /** Hors combat, les entrées sont ignorées et la souris reste libre. */
  enabled = false;
  /** La caméra suit l'adversaire (par défaut au doigt, Tab à la souris). */
  locked = matchMedia('(pointer: coarse)').matches;
  yaw = 0;
  pitch = 0;
  /** Décalage du joystick tactile, pour l'affichage (null = relâché). */
  stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
  private readonly keys = new Set<string>();
  private readonly held = new Set<Slot>();
  private queued: { action: Action; left: number } | null = null;
  private look: { id: number; x: number; y: number } | null = null;
  private lockPause = 0;

  constructor(private readonly canvas: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Tab') this.locked = !this.locked;
      if (e.code in KEYS) this.press(KEYS[e.code]);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.clear());
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    window.addEventListener('pointercancel', (e) => this.onUp(e));
    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Début de combat : regard vers l'adversaire, plus aucun appui en cours. */
  start(yaw: number): void {
    this.clear();
    this.yaw = yaw;
    this.pitch = -0.05;
    this.enabled = true;
  }

  stop(): void {
    this.clear();
    this.enabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
  }

  press(action: Action): void {
    if (!this.enabled) return;
    this.queued = { action, left: BUFFER };
    // Seule l'attaque simple se répète en restant appuyé.
    if (action === 0) this.held.add(0);
  }

  release(slot: Slot): void {
    this.held.delete(slot);
  }

  private clear(): void {
    this.keys.clear();
    this.held.clear();
    this.queued = this.stick = this.look = null;
  }

  private turn(dx: number, dy: number, speed: number): void {
    this.yaw -= dx * speed;
    this.pitch = clamp(this.pitch - dy * speed, -1.1, 1.1);
    this.lockPause = LOCK_PAUSE;
  }

  private onDown(e: PointerEvent): void {
    if (!this.enabled) return;
    if (e.pointerType === 'mouse') {
      if (document.pointerLockElement === this.canvas) {
        if (e.button === 0) this.press(0);
        else if (e.button === 2) this.press(1);
        else this.locked = !this.locked;
      } else {
        // Certains navigateurs refusent la capture un court instant après Échap.
        void Promise.resolve(this.canvas.requestPointerLock()).catch(() => undefined);
      }
      return;
    }
    if (e.clientX < window.innerWidth / 2 && !this.stick)
      this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    else if (!this.look) this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }

  private onMove(e: PointerEvent): void {
    if (e.pointerType === 'mouse') {
      if (document.pointerLockElement === this.canvas)
        this.turn(e.movementX, e.movementY, MOUSE_SPEED);
    } else if (this.stick && e.pointerId === this.stick.id) {
      const dx = (e.clientX - this.stick.x) / STICK_RADIUS;
      const dy = (e.clientY - this.stick.y) / STICK_RADIUS;
      const k = 1 / Math.max(1, Math.hypot(dx, dy));
      this.stick.dx = dx * k;
      this.stick.dy = dy * k;
    } else if (this.look && e.pointerId === this.look.id) {
      this.turn(e.clientX - this.look.x, e.clientY - this.look.y, TOUCH_SPEED);
      this.look.x = e.clientX;
      this.look.y = e.clientY;
    }
  }

  private onUp(e: PointerEvent): void {
    if (e.pointerType === 'mouse') {
      if (e.button === 0) this.release(0);
    } else if (e.pointerId === this.stick?.id) this.stick = null;
    else if (e.pointerId === this.look?.id) this.look = null;
  }

  /** Tourne doucement le regard vers l'adversaire le plus proche du réticule. */
  private follow(w: World): void {
    this.lockPause = Math.max(0, this.lockPause - STEP);
    if (!this.locked || this.lockPause > 0) return;
    const me = w.mages[0];
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    const looks = foesOf(w, me.team).map((f) => lookAt(me, centerOf(f)));
    if (!looks.length) return;
    const best = looks.reduce((a, b) =>
      Math.abs(wrap(a.yaw - this.yaw)) <= Math.abs(wrap(b.yaw - this.yaw)) ? a : b,
    );
    const k = 1 - Math.exp(-9 * STEP);
    this.yaw += wrap(best.yaw - this.yaw) * k;
    this.pitch += (best.pitch - this.pitch) * k;
  }

  /** Entrée du prochain pas ; consomme les appuis ponctuels. */
  next(w: World): Input {
    // e.code désigne la position physique : ZQSD et WASD marchent tous les deux.
    const axis = (plus: string[], minus: string[]) =>
      +plus.some((k) => this.keys.has(k)) - +minus.some((k) => this.keys.has(k));
    this.follow(w);
    const input: Input = {
      moveForward: axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']) - (this.stick?.dy ?? 0),
      moveRight: axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']) + (this.stick?.dx ?? 0),
      yaw: this.yaw,
      pitch: this.pitch,
      jump: false,
      cast: null,
      parry: false,
      dodge: false,
    };
    const me = w.mages[0];
    const q = this.queued;
    if (q) {
      q.left -= STEP;
      if (typeof q.action === 'number') {
        if (canCast(me, q.action)) {
          input.cast = q.action;
          this.queued = null;
        }
      } else {
        input[q.action] = true;
        this.queued = null;
      }
      if (q.left <= 0) this.queued = null;
    } else if (this.held.has(0) && canCast(me, 0)) input.cast = 0;
    return input;
  }
}
