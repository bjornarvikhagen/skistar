import { clamp } from '../math';
import { type Input, noInput } from '../skier/input';

export interface ControlEvents {
  /** any click or key: browsers only allow sound after one */
  touched(): void;
  key(e: KeyboardEvent): void;
  /** the player went to another window */
  left(): void;
  /** whether keys and fingers move the game rather than press buttons */
  playing(): boolean;
  /** on foot and on the lift, a finger looks around */
  looking(): boolean;
}

/** Radians the view turns for every pixel a finger moves, and a second with the arrow keys. */
const LOOK_SPEED = 0.0042;
const KEY_LOOK_SPEED = 1.7;
/** pixels from where a finger landed to full walking speed */
const STICK = 60;

/** Y does what E does, B takes the skis off and on, A skips. */
const PAD_KEYS: [button: number, key: string][] = [
  [3, 'E'],
  [1, 'F'],
  [0, 'Space'],
];
/** -1, 0 or 1 from two keys. */
const axis = (minus: boolean, plus: boolean) => (plus ? 1 : 0) - (minus ? 1 : 0);

/** Keyboard, touch and gamepad, turned into what the skier should do. */
export class Controls {
  readonly keys = new Set<string>();
  private padHeld: string[] = [];
  private touch: { steer?: number; jump?: boolean } = {};
  /** how far a finger moved the view since it was last asked for */
  private dragged = { x: 0, y: 0 };
  /** the finger that walks, and where it landed */
  private stick?: { id: number; x: number; y: number; dx: number; dy: number };

  constructor(on: ControlEvents) {
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      on.touched();
      if (!e.repeat) {
        this.keys.add(e.code);
      }
      on.key(e);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      on.left();
    });
    addEventListener('pointerdown', (e) => {
      on.touched();
      if (!on.playing() || (e.target as HTMLElement).closest?.('button')) {
        return;
      }
      if (on.looking()) {
        if (e.pointerType !== 'mouse' && e.clientX < innerWidth * 0.45) {
          this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
        }
        return;
      }
      if (e.pointerType === 'mouse') {
        return;
      }
      // the upper part of the screen jumps, the lower part steers
      if (e.clientY < innerHeight * 0.45) {
        this.touch.jump = true;
      } else {
        this.touch.steer = e.clientX < innerWidth / 2 ? -1 : 1;
      }
    });
    addEventListener('pointermove', (e) => {
      if (!on.playing() || !on.looking() || e.pointerType === 'mouse') {
        return;
      }
      if (this.stick?.id === e.pointerId) {
        this.stick.dx = clamp((e.clientX - this.stick.x) / STICK, -1, 1);
        this.stick.dy = clamp((e.clientY - this.stick.y) / STICK, -1, 1);
      } else {
        this.dragged.x += e.movementX * LOOK_SPEED;
        this.dragged.y += e.movementY * LOOK_SPEED;
      }
    });
    const release = () => {
      this.touch = {};
      this.stick = undefined;
    };
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
  }

  read(inTheAir: boolean): Input {
    const input = noInput();
    this.readKeys(input);
    this.readGamepad(input);
    input.steer = this.touch.steer || input.steer;
    input.jump ||= !!this.touch.jump;
    if (inTheAir) {
      input.tuck = input.brake = false;
    }
    return input;
  }

  /** Where to walk, as seen by the camera: right and ahead, -1 to 1. */
  walk() {
    const { up, down, left, right } = this.arrows();
    let x = axis(left, right);
    let ahead = axis(down, up);
    const pad = this.pad();
    if (pad && Math.hypot(pad.axes[0] ?? 0, pad.axes[1] ?? 0) > 0.18) {
      x = pad.axes[0];
      ahead = -pad.axes[1];
    }
    if (this.stick) {
      x = this.stick.dx;
      ahead = -this.stick.dy;
    }
    const reach = Math.hypot(x, ahead);
    // runs, unless Shift is held or the stick is only pushed halfway
    const run = !this.held('ShiftLeft', 'ShiftRight') && !pad?.buttons[7]?.pressed && reach > 0.75;
    const length = Math.max(1, reach);
    return { x: x / length, ahead: ahead / length, run };
  }

  /** W, A, S or D: enough to get up from a seat, where the arrow keys look around. */
  wantsUp() {
    const pad = this.pad();
    const pushes = !!pad && Math.hypot(pad.axes[0] ?? 0, pad.axes[1] ?? 0) > 0.6;
    return this.held('KeyW', 'KeyA', 'KeyS', 'KeyD') || pushes || !!this.stick;
  }

  /** How far the player turned the view since the last call, in radians. */
  look(dt: number) {
    const { x, y } = this.dragged;
    this.dragged = { x: 0, y: 0 };
    const [, , padX = 0, padY = 0] = this.pad()?.axes ?? [];
    const steady = (v: number) => (Math.abs(v) > 0.16 ? v * 2.4 * dt : 0);
    return { x: x + steady(padX), y: y + steady(padY) };
  }

  /** The same with the arrow keys as well, for when there is nowhere to walk. */
  lookWithKeys(dt: number) {
    const { x, y } = this.look(dt);
    const { up, down, left, right } = this.arrows();
    const step = KEY_LOOK_SPEED * dt;
    return { x: x + axis(left, right) * step, y: y + axis(up, down) * step * 0.6 };
  }

  /** Buttons on the gamepad pressed since the last call, by the key they stand for. */
  padKeys() {
    const buttons = this.pad()?.buttons ?? [];
    const now = PAD_KEYS.filter(([button]) => buttons[button]?.pressed).map(([, key]) => key);
    const fresh = now.filter((key) => !this.padHeld.includes(key));
    this.padHeld = now;
    return fresh;
  }

  private held(...codes: string[]) {
    return codes.some((code) => this.keys.has(code));
  }
  private arrows() {
    return {
      up: this.held('ArrowUp', 'KeyW'),
      down: this.held('ArrowDown', 'KeyS'),
      left: this.held('ArrowLeft', 'KeyA'),
      right: this.held('ArrowRight', 'KeyD'),
    };
  }
  private pad() {
    return navigator.getGamepads?.().find((p) => p?.connected);
  }

  private readKeys(input: Input) {
    const { up, down, left, right } = this.arrows();
    input.steer = axis(left, right);
    input.flip = axis(up, down);
    input.tuck = up;
    input.brake = down;
    input.jump = this.held('Space');
    input.grab = this.held('ShiftLeft', 'ShiftRight', 'KeyX');
  }

  private readGamepad(input: Input) {
    const pad = this.pad();
    if (!pad) {
      return;
    }
    const [x = 0, y = 0] = pad.axes;
    const pressed = (button: number) => !!pad.buttons[button]?.pressed;
    if (Math.abs(x) > 0.16) {
      input.steer = clamp(x * 1.15, -1, 1);
    }
    if (Math.abs(y) > 0.5) {
      input.flip = Math.sign(y);
    }
    // in the order of a standard pad: A, X, right shoulder, left trigger, right trigger
    input.jump ||= pressed(0);
    input.grab ||= pressed(2) || pressed(5);
    input.brake ||= pressed(6) || y > 0.75;
    input.tuck ||= pressed(7) || y < -0.6;
  }
}
