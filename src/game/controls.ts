import { clamp } from '../math';
import { type Input, noInput } from '../skier/input';

export interface ControlEvents {
  /** any click or key: browsers only allow sound after one */
  touched(): void;
  key(e: KeyboardEvent): void;
  /** the player went to another window */
  left(): void;
  riding(): boolean;
}

/** Keyboard, touch and gamepad, turned into what the skier should do. */
export class Controls {
  readonly keys = new Set<string>();
  private touch: { steer?: number; jump?: boolean } = {};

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
      if (!on.riding() || e.pointerType === 'mouse') {
        return;
      }
      // the upper part of the screen jumps, the lower part steers
      if (e.clientY < innerHeight * 0.45) {
        this.touch.jump = true;
      } else {
        this.touch.steer = e.clientX < innerWidth / 2 ? -1 : 1;
      }
    });
    const release = () => {
      this.touch = {};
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

  private readKeys(input: Input) {
    const held = (...codes: string[]) => codes.some((code) => this.keys.has(code));
    const axis = (minus: boolean, plus: boolean) => (plus ? 1 : 0) - (minus ? 1 : 0);
    const up = held('ArrowUp', 'KeyW');
    const down = held('ArrowDown', 'KeyS');
    input.steer = axis(held('ArrowLeft', 'KeyA'), held('ArrowRight', 'KeyD'));
    input.flip = axis(up, down);
    input.tuck = up;
    input.brake = down;
    input.jump = held('Space');
    input.grab = held('ShiftLeft', 'ShiftRight', 'KeyX');
  }

  private readGamepad(input: Input) {
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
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
