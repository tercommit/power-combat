/** Clavier + souris (capture du pointeur) et tactile, réunis en une seule entrée. */
import { ELEMENT_ORDER, type ElementId } from '../sim/elements';
import type { Input } from '../sim/world';
import { clamp } from '../sim/vec';

const MOUSE_SPEED = 0.0024;
const TOUCH_SPEED = 0.006;
const STICK_RADIUS = 55;

export class Controls {
  private readonly keys = new Set<string>();
  private yaw = 0;
  private pitch = -0.05;
  private held = false;
  /** Appui bref mémorisé pour ne pas être perdu entre deux pas de simulation. */
  private pressed = false;
  private jump = false;
  private summon: ElementId | null | undefined;
  private current: ElementId | null = null;
  private stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
  private look: { id: number; x: number; y: number } | null = null;

  constructor(private readonly canvas: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space') this.jump = true;
      if (e.code === 'KeyF') this.press();
      if (e.code === 'KeyX') this.select(null);
      const slot = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
      if (slot && ELEMENT_ORDER[+slot[1] - 1]) this.select(ELEMENT_ORDER[+slot[1] - 1]);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyF') this.release();
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.release();
    });

    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    window.addEventListener('pointercancel', (e) => this.onUp(e));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (e.deltaY) this.cycle(Math.sign(e.deltaY));
      },
      { passive: false },
    );
  }

  press(): void {
    this.held = this.pressed = true;
  }

  release(): void {
    this.held = false;
  }

  requestJump(): void {
    this.jump = true;
  }

  /** Invoque une arme ; redemander la même la dissipe. */
  select(id: ElementId | null): void {
    this.current = id === this.current ? null : id;
    this.summon = this.current;
  }

  private cycle(step: number): void {
    const n = ELEMENT_ORDER.length;
    const i = this.current ? ELEMENT_ORDER.indexOf(this.current) : step > 0 ? -1 : 0;
    this.select(ELEMENT_ORDER[(i + step + n) % n]);
  }

  private turn(dx: number, dy: number, speed: number): void {
    this.yaw -= dx * speed;
    this.pitch = clamp(this.pitch - dy * speed, -1.1, 1.1);
  }

  private onDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse') {
      if (document.pointerLockElement === this.canvas) {
        if (e.button === 0) this.press();
      } else {
        // Le premier clic capture la souris. Certains navigateurs refusent un court instant.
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
    } else if (e.pointerId === this.stick?.id) {
      this.stick.dx = clamp((e.clientX - this.stick.x) / STICK_RADIUS, -1, 1);
      this.stick.dy = clamp((e.clientY - this.stick.y) / STICK_RADIUS, -1, 1);
    } else if (e.pointerId === this.look?.id) {
      this.turn(e.clientX - this.look.x, e.clientY - this.look.y, TOUCH_SPEED);
      this.look.x = e.clientX;
      this.look.y = e.clientY;
    }
  }

  private onUp(e: PointerEvent): void {
    if (e.pointerType === 'mouse') {
      if (e.button === 0) this.release();
    } else if (e.pointerId === this.stick?.id) this.stick = null;
    else if (e.pointerId === this.look?.id) this.look = null;
  }

  /** Entrée du prochain pas ; consomme les appuis ponctuels. */
  next(): Input {
    // e.code désigne la position physique : ZQSD et WASD marchent tous les deux.
    const axis = (plus: string[], minus: string[]) =>
      +plus.some((k) => this.keys.has(k)) - +minus.some((k) => this.keys.has(k));
    const input: Input = {
      moveForward: axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']) - (this.stick?.dy ?? 0),
      moveRight: axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']) + (this.stick?.dx ?? 0),
      yaw: this.yaw,
      pitch: this.pitch,
      jump: this.jump,
      use: this.held || this.pressed,
      summon: this.summon,
    };
    this.jump = this.pressed = false;
    this.summon = undefined;
    return input;
  }
}
