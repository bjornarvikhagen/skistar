import { clamp, damp, lerp } from '../math';

/** What to slide on: where it begins and how it is shaped. */
export interface RailDef {
  /** metres down the mountain */
  s: number;
  /** metres to the right of the middle of the park */
  off: number;
  length: number;
  kind: 'rail' | 'box';
  shape: 'straight' | 'kink' | 'rainbow';
}

/** Metres above the snow at both ends; the ramp in front ends a little higher. */
export const RAIL_HEIGHT = 0.46;
/** how far to the side the skis still land on it */
const REACH = { rail: 0.55, box: 0.75 };
/** half of what they are wide */
const HALF = { rail: 0.06, box: 0.34 };

/** Something in the park to slide on. It runs straight from one place to another. */
export class Rail {
  readonly reach: number;
  readonly half: number;
  /** the way it points, like the yaw of a skier */
  readonly yaw: number;
  /** metres on the map, which is what `along` counts */
  readonly length: number;
  readonly kind: RailDef['kind'];
  readonly shape: RailDef['shape'];

  constructor(
    { kind, shape }: RailDef,
    readonly from: { x: number; y: number; s: number },
    readonly to: { x: number; y: number; s: number },
  ) {
    this.kind = kind;
    this.shape = shape;
    this.reach = REACH[kind];
    this.half = HALF[kind];
    const [dx, ds] = [to.x - from.x, to.s - from.s];
    this.length = Math.hypot(dx, ds);
    this.yaw = Math.atan2(dx, ds);
  }

  /** The height of the top. */
  top(along: number) {
    const { from, to, length, shape } = this;
    const t = clamp(along / length, 0, 1);
    const y = lerp(from.y, to.y, t);
    if (shape === 'rainbow') {
      return y + 0.75 * Math.sin(t * Math.PI);
    }
    if (shape === 'kink') {
      // level for a while, then down again
      const after = (at: number) => 0.5 * (t - at + Math.hypot(t - at, 0.03));
      return y + 1.6 * (t - 2 * after(0.4) + after(0.8)) * Math.min(1, (1 - t) * 20);
    }
    return y;
  }
  /** How steeply it climbs there: metres up for every metre ahead. */
  climb(along: number) {
    const e = 0.15;
    return (this.top(along + e) - this.top(along - e)) / (2 * e);
  }

  /** Metres along it, and metres to its right. */
  measure(x: number, s: number) {
    const [dx, ds] = [x - this.from.x, s - this.from.s];
    const [sin, cos] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    return { along: dx * sin + ds * cos, side: dx * cos - ds * sin };
  }
  place(along: number, side: number) {
    const [sin, cos] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    return {
      x: this.from.x + along * sin + side * cos,
      y: this.top(along),
      s: this.from.s + along * cos - side * sin,
    };
  }
}

/** Something under the skis that isn't snow, while it lasts. */
export class Slide {
  along: number;
  /** metres off the middle; the skis settle on it */
  side: number;
  /** turned since it began, in radians */
  turned = 0;
  metres = 0;
  /** radians per second */
  turning = 0;

  constructor(
    readonly rail: Rail,
    x: number,
    s: number,
    public speed: number,
    /** half turns on the way onto it */
    readonly spinsOn: number,
  ) {
    const { along, side } = rail.measure(x, s);
    this.along = along;
    this.side = side;
  }

  /** Moves on. Returns false at the end, or when it got too slow to stay on. */
  step(dt: number, steer: number, agility: number) {
    const { rail } = this;
    this.speed += (-9.81 * rail.climb(this.along) * 0.95 - 0.35 - 0.0035 * this.speed ** 2) * dt;
    this.along += this.speed * dt;
    this.metres += this.speed * dt;
    this.side = damp(this.side, 0, 7, dt);
    this.turning = damp(this.turning, steer * agility, steer ? 9 : 7, dt);
    this.turned += this.turning * dt;
    return this.along < rail.length && this.speed > 0.7;
  }
}
