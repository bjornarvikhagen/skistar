import type { Vector3 } from 'three';
import { clamp, lerp, smooth } from '../math';
import { makeNoise, rng } from './noise';
import { PARTY, terrace } from './party/plan';
import {
  AREAS,
  type AreaDef,
  GRADE,
  LENGTH,
  LIFT_BOTTOM,
  LIFT_TOP,
  LIFT_X,
  LIMITS,
  LINKS,
  type LinkDef,
  PARK,
  PISTES,
  type PisteDef,
  SEED,
  SUMMIT,
  VILLAGE,
} from './pistes';
import { RAIL_HEIGHT, Rail } from './rails';
import { type CabinDef, CabinPlan, HUTS, IN_VILLAGE, TO_THE_LEFT, TO_THE_RIGHT } from './village/plan';

/** Small, medium and big: height, length and width in metres. */
const KICK = [
  { h: 0.6, len: 7.5, w: 6 },
  { h: 0.9, len: 9.5, w: 7 },
  { h: 1.3, len: 12, w: 8 },
];
/** how the jumps bend upwards */
const CURVE = 2.1;
export interface Jump {
  /** which piste it is on, or -1 in the park */
  piste: number;
  s: number;
  x: number;
  h: number;
  len: number;
  w: number;
  size: number;
  /** how much steeper it gets towards the end: 1 for a straight ramp */
  curve: number;
}
export interface Gate {
  piste: number;
  s: number;
  x: number;
  gap: number;
  colour: number;
}

/** The snow that exists, in metres. `s` is metres down the mountain (world z = -s) and x is world x. */
export const BOUNDS = { left: -336, right: 432, top: -128, bottom: 2432 };

/** The height of the snow at a place. */
export type Ground = (x: number, s: number) => number;

/** The part of the mountain that skiers need. */
export interface Slope {
  height: Ground;
  /** upward surface normal in world axes */
  normal(x: number, s: number, out: Vector3): Vector3;
  /** height of the jump at this place, or 0 */
  kicker: Ground;
  /** metres from the nearest groomed snow, or 0 on it */
  deep: Ground;
  /** x of the middle of the nearest run */
  middle: Ground;
  /** what can be slid on */
  readonly rails: readonly Rail[];
  /** metres past the edge of the ski area: negative to the left, positive to the right, 0 inside */
  beside: Ground;
  /** On the edge of a half-pipe: 1 on the right wall, -1 on the left, otherwise 0. */
  lip?(x: number, s: number): number;
}
/** Somewhere to stand until the mountain is loaded. */
export const FLAT: Slope = {
  height: () => 0,
  normal: (_x, _s, out) => out.set(0, 1, 0),
  kicker: () => 0,
  deep: () => 0,
  middle: () => 0,
  beside: () => 0,
  rails: [],
};

/** One value for every metre down the mountain, read smoothly in between. */
class Profile {
  readonly values = new Float32Array(BOUNDS.bottom - BOUNDS.top + 1);

  fill(value: (s: number) => number) {
    for (let i = 0; i < this.values.length; i++) {
      this.values[i] = value(i + BOUNDS.top);
    }
    return this;
  }
  at(s: number) {
    const { values } = this;
    const f = clamp(s - BOUNDS.top, 0, values.length - 1.001);
    const i = Math.floor(f);
    const t = f - i;
    // Catmull-Rom keeps the slope continuous, which skis feel immediately
    const p0 = values[Math.max(i - 1, 0)];
    const p1 = values[i];
    const p2 = values[i + 1];
    const p3 = values[Math.min(i + 2, values.length - 1)];
    return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  }
}

/** A smooth curve through points, level at both ends. */
function through(points: [number, number][]) {
  const slope = points.map((_, i) => {
    const [s0, x0] = points[Math.max(i - 1, 0)];
    const [s1, x1] = points[Math.min(i + 1, points.length - 1)];
    return i === 0 || i === points.length - 1 ? 0 : (x1 - x0) / (s1 - s0);
  });
  return (s: number) => {
    const i = clamp(points.findIndex(([end]) => end > s) - 1, 0, points.length - 2);
    const [s0, x0] = points[i];
    const [s1, x1] = points[i + 1];
    if (s <= points[0][0]) {
      return points[0][1];
    }
    if (s >= points[points.length - 1][0]) {
      return points[points.length - 1][1];
    }
    const span = s1 - s0;
    const t = (s - s0) / span;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * x0 +
      (t3 - 2 * t2 + t) * span * slope[i] +
      (3 * t2 - 2 * t3) * x1 +
      (t3 - t2) * span * slope[i + 1]
    );
  };
}

/** A strip of groomed snow: a run, or a trail between two of them. */
class Strip {
  protected middles = new Profile();
  protected halves = new Profile();
  /** height of the snow along the middle */
  readonly heights = new Profile();

  centre(s: number) {
    return this.middles.at(s);
  }
  half(s: number) {
    return this.halves.at(s);
  }
  /** extra distance that makes a strip fade out where it doesn't exist */
  missing(_s: number) {
    return 0;
  }
}

/** One of the runs from the summit to the village. */
export class Piste extends Strip {
  jumps: Jump[];
  gates: Gate[] = [];

  constructor(
    readonly def: PisteDef,
    readonly index: number,
    base: Profile,
  ) {
    super();
    const line = through(def.line);
    this.middles.fill((s) => {
      const ease = smooth(40, 330, s) * (1 - smooth(1640, 1900, s));
      return (
        line(s) +
        ease * def.bends.reduce((x, [amp, len, ph]) => x + amp * Math.sin((s / len) * Math.PI * 2 + ph), 0)
      );
    });
    const noise = makeNoise(def.seed);
    this.halves.fill((s) => def.half * (1 + 0.16 * noise(s / 130, 9.1)));
    this.shape(base, noise);
    this.jumps = def.jumps.map(([s, off, size]) => ({
      piste: index,
      s,
      x: this.centre(s) + off,
      ...KICK[size],
      size,
      curve: CURVE,
    }));
    this.placeGates();
  }

  /** Runs begin on the summit and end in the village. */
  missing(s: number) {
    return 200 * (1 - smooth(-20, 24, s) * (1 - smooth(LENGTH - 18, LENGTH + 30, s)));
  }

  /** Runs share the top and the bottom of the mountain; in between each has its own ups and downs. */
  private shape(base: Profile, noise: ReturnType<typeof makeNoise>) {
    const from = 60;
    const to = LENGTH - 180;
    const [much, wavelength, phase] = this.def.swing;
    let off = 0;
    this.heights.fill((s) => {
      const own = smooth(from, 200, s) * (1 - smooth(to - 150, to, s));
      let grade =
        much * Math.sin((s / wavelength) * Math.PI * 2 + phase) + this.def.roll * 1.4 * noise(s / 95, 3.3);
      for (const [js, , size] of this.def.jumps) {
        const k = [0.7, 1, 1.3][size];
        grade -= 0.09 * k * smooth(js - 55, js - 22, s) * (1 - smooth(js - 6, js + 4, s)); // run-in eases off
        grade += 0.09 * k * smooth(js + 6, js + 20, s) * (1 - smooth(js + 46, js + 82, s)); // landing drops away
      }
      off -= grade * own;
      return off;
    });
    const excess = off;
    const { values } = this.heights;
    values.forEach((height, i) => {
      const s = i + BOUNDS.top;
      values[i] = base.values[i] + height - excess * clamp((s - from) / (to - from), 0, 1);
    });
  }

  private placeGates() {
    const random = rng(this.def.seed + 5);
    let side = 1;
    let colour = 0;
    for (let s = 90; s < LENGTH - 60; s += 38 + random() * 16) {
      if (this.jumps.some((jump) => s > jump.s - 30 && s < jump.s + 85)) {
        continue;
      }
      side = -side;
      this.gates.push({
        piste: this.index,
        s,
        x: this.centre(s) + side * this.half(s) * (0.22 + 0.33 * random()),
        gap: 5.2,
        colour: colour++ % 3,
      });
    }
  }
}

/** A trail from one run to another. */
class Link extends Strip {
  constructor(
    readonly def: LinkDef,
    pistes: Piste[],
  ) {
    super();
    const [a, b] = def.between.map((i) => pistes[i]);
    const across = (s: number) => smooth(def.from, def.to, s);
    this.middles.fill((s) => lerp(a.centre(s), b.centre(s), across(s)));
    this.heights.fill((s) => lerp(a.heights.at(s), b.heights.at(s), across(s)));
    this.halves.fill(() => def.half);
  }
  missing(s: number) {
    const { from, to } = this.def;
    return 200 * (1 - smooth(from, from + 45, s) * (1 - smooth(to - 45, to, s)));
  }
}

/** The strip with the rails. */
class Park extends Strip {
  constructor(run: Piste) {
    super();
    const line = through(PARK.line);
    this.middles.fill(line);
    this.halves.fill(() => PARK.half);
    // as steep as the run beside it, without that run's bumps
    const reach = 55;
    this.heights.fill((s) => {
      let sum = 0;
      for (let d = -reach; d <= reach; d += 5) {
        sum += run.heights.at(s + d);
      }
      return sum / ((2 * reach) / 5 + 1);
    });
  }
  /** How much the walls of the half-pipe add, this far from its middle. */
  pipe(x: number, s: number) {
    const { from, to, height, floor, lip } = PARK.pipe;
    if (s <= from || s >= to) {
      return 0;
    }
    const out = Math.abs(x - this.centre(s));
    if (out <= floor || out > lip + 9) {
      return 0;
    }
    const there = smooth(from, from + 22, s) * (1 - smooth(to - 16, to, s));
    const wall = Math.min(1, (out - floor) / (lip - floor)) ** 2;
    return height * there * wall * (1 - smooth(lip + 1.4, lip + 9, out));
  }
  missing(s: number) {
    const { from, to } = PARK;
    return 200 * (1 - smooth(from, from + 45, s) * (1 - smooth(to - 45, to, s)));
  }
}

/** Distance to an open place: negative inside. */
function outside({ left, right, from, to }: AreaDef, x: number, s: number) {
  const dx = Math.max(left - x, x - right);
  const ds = Math.max(from - s, s - to);
  return dx > 0 && ds > 0 ? Math.hypot(dx, ds) : Math.max(dx, ds);
}

/** The whole mountain as pure maths: the height of the snow anywhere, and what is where. */
export class Mountain implements Slope {
  readonly pistes: Piste[];
  readonly links: Link[];
  readonly park: Park;
  readonly rails: Rail[];
  readonly jumps: Jump[];
  readonly gates: Gate[];
  /** the cabins, each on a level place */
  readonly cabins: CabinPlan[] = [];
  private strips: Strip[];
  private base = new Profile();
  private n1 = makeNoise(SEED);
  private n2 = makeNoise(SEED + 1);

  // the answers of the last `survey`
  private edge = 0;
  private away = 0;
  private level = 0;

  constructor() {
    let height = 0;
    this.base.fill((s) => {
      const now = height;
      let grade = lerp(0.04, GRADE + 0.03 * this.n1(s / 150, 3.3), smooth(-6, 46, s));
      grade = lerp(grade, 0.014, smooth(LENGTH - 55, LENGTH + 22, s));
      height -= lerp(grade, 0.62, smooth(LENGTH + 172, LENGTH + 260, s)); // the village ends in a view
      return now;
    });
    this.pistes = PISTES.map((def, i) => new Piste(def, i, this.base));
    this.links = LINKS.map((def) => new Link(def, this.pistes));
    this.park = new Park(this.pistes[PARK.beside]);
    this.strips = [...this.pistes, ...this.links, this.park];
    const huts = HUTS.map(({ piste: index, s, side, ...colours }): CabinDef => {
      const piste = this.pistes[index];
      const x = piste.centre(s) + side * (piste.half(s) + 11);
      const turn = side > 0 ? TO_THE_LEFT : TO_THE_RIGHT;
      return { kind: 'hut', x, s, turn, width: 5.6, depth: 6, walls: 2.6, ...colours };
    });
    for (const def of [...IN_VILLAGE, ...huts]) {
      this.cabins.push(new CabinPlan(def, this.slope(def.x, def.s)));
    }
    this.rails = PARK.rails.map((def) => {
      const end = (s: number) => {
        const x = this.park.centre(s) + def.off;
        return { x, y: this.ground(x, s) + RAIL_HEIGHT, s };
      };
      return new Rail(def, end(def.s), end(def.s + def.length));
    });
    const inPark = { piste: -1, size: 2 };
    this.jumps = [
      ...this.pistes.flatMap((piste) => piste.jumps),
      { ...inPark, ...PARK.jump, x: this.park.centre(PARK.jump.s), curve: CURVE },
      // a small ramp in front of every rail
      ...this.rails.map(({ from, kind }) => {
        const w = kind === 'box' ? 1.7 : 1.3;
        return { ...inPark, s: from.s - 0.35, x: from.x, h: RAIL_HEIGHT + 0.05, len: 6.5, w, curve: 1.2 };
      }),
    ];
    this.gates = this.pistes.flatMap((piste) => piste.gates);
  }

  /**
   * Measures a place: `edge` is metres from groomed snow (negative on it), `away` the same but never negative and
   * smooth where two runs are equally far, and `level` the height the runs around it suggest.
   */
  private survey(x: number, s: number) {
    let edge = Infinity;
    let nearness = 0;
    let weights = 0;
    let level = 0;
    const add = (distance: number, height: number) => {
      const out = Math.max(0, distance);
      const weight = 1 / (out * out + 0.5);
      edge = Math.min(edge, distance);
      nearness += Math.exp(-out / 5);
      weights += weight;
      level += weight * height;
    };
    for (const strip of this.strips) {
      const missing = strip.missing(s);
      if (missing < 200) {
        add(Math.abs(x - strip.centre(s)) - strip.half(s) + missing, strip.heights.at(s));
      }
    }
    for (const area of AREAS) {
      add(outside(area, x, s), this.base.at(s));
    }
    this.edge = edge;
    this.away = Math.max(0, Math.min(edge, -5 * Math.log(nearness)));
    this.level = level / weights;
  }

  /** The run closest to a place. */
  nearest(x: number, s: number) {
    let best = this.pistes[0];
    let least = Infinity;
    for (const piste of this.pistes) {
      const distance = Math.abs(x - piste.centre(s)) - piste.half(s);
      if (distance < least) {
        least = distance;
        best = piste;
      }
    }
    return best;
  }
  middle(x: number, s: number) {
    return this.nearest(x, s).centre(s);
  }

  /** Metres from groomed snow; negative on it. */
  edgeAt(x: number, s: number) {
    this.survey(x, s);
    return this.edge;
  }
  deep(x: number, s: number) {
    this.survey(x, s);
    return Math.max(0, this.edge);
  }
  beside(x: number, s: number) {
    const left = this.pistes[0];
    const right = this.pistes[this.pistes.length - 1];
    const tooFarLeft = Math.min(left.centre(s) - left.half(s), -92) - LIMITS.beside - x;
    const tooFarRight = x - Math.max(right.centre(s) + right.half(s), 118) - LIMITS.beside;
    return Math.max(tooFarRight, 0) - Math.max(tooFarLeft, 0);
  }
  /** Metres from the line of the chairlift, which is kept free of trees. */
  fromLift(x: number, s: number) {
    const past = Math.max(LIFT_TOP - s, s - LIFT_BOTTOM, 0);
    return Math.hypot(x - LIFT_X, past);
  }

  /** Snow surface without jumps. */
  ground(x: number, s: number) {
    for (const cabin of this.cabins) {
      if (Math.abs(s - cabin.s) < CabinPlan.reach && Math.abs(x - cabin.x) < CabinPlan.reach) {
        return cabin.level(x, s, this.slope(x, s));
      }
    }
    return this.slope(x, s);
  }
  /** The hillside before anything was built on it. */
  private slope(x: number, s: number) {
    this.survey(x, s);
    let e = this.away;
    let y = this.level;
    const flat = smooth(24, 70, s) * (1 - smooth(LENGTH - 70, LENGTH - 15, s));
    y += 0.16 * this.n2(x / 13, s / 17) * flat;
    const d = x - this.middle(x, s);
    y += 0.0016 * Math.min(d * d, 400) * flat;
    y += this.park.pipe(x, s);
    if (Math.abs(s - PARTY.s) < 36 && Math.abs(x - PARTY.x) < 36) {
      const level = terrace(x, s);
      y = lerp(y, this.base.at(PARTY.s), level);
      e *= 1 - level;
    }
    if (e <= 0) {
      return y;
    }
    const first = this.pistes[0].centre(s);
    const last = this.pistes[this.pistes.length - 1].centre(s);
    // the outer hillsides: down to the view on the left, up to a ridge on the right; low ridges between the runs
    const side = x < first ? -0.16 : x > last ? 0.3 : 0.12;
    const k = side + 0.16 * this.n1(s / 210, x < first ? 31 : x > last ? 57 : 44);
    const wild = 0.25 + 0.75 * smooth(5, 26, Math.abs(x - LIFT_X)); // calmer under the lift
    y += k * (Math.sqrt(e * e + 90) - 9.49);
    y += 0.33 * smooth(0, 4, e) * (1 - smooth(4, 12, e)); // ploughed edge
    y += 1.5 * smooth(2, 16, e) * this.n2(x / 21, s / 21) * wild;
    y += 0.5 * smooth(1, 7, e) * this.n1(x / 7.5, s / 7.5) * wild;
    y += 9 * smooth(18, 70, e) * this.n1(x / 85 + 7, s / 85) * wild;
    const isOutside = x < first || x > last || s < SUMMIT.from || s > VILLAGE.to;
    const far = isOutside ? Math.max(0, e - 72) : 0;
    return y - 0.011 * far * far;
  }
  kicker(x: number, s: number) {
    for (const j of this.jumps) {
      if (s <= j.s && s >= j.s - j.len && Math.abs(x - j.x) <= j.w / 2) {
        return j.h * ((s - j.s + j.len) / j.len) ** j.curve;
      }
    }
    return 0;
  }
  lip(x: number, s: number) {
    const { from, to, lip } = PARK.pipe;
    if (s < from + 16 || s > to - 10) {
      return 0;
    }
    const out = x - this.park.centre(s);
    return Math.abs(out) > lip - 0.1 && Math.abs(out) < lip + 0.7 ? Math.sign(out) : 0;
  }
  height(x: number, s: number) {
    return this.ground(x, s) + this.kicker(x, s);
  }
  normal(x: number, s: number, out: Vector3) {
    const e = 0.35;
    const onK = this.kicker(x, s) > 0;
    const h = (a: number, b: number) => (onK ? this.height(a, b) : this.ground(a, b));
    const dx = (h(x + e, s) - h(x - e, s)) / (2 * e);
    // look back only on a jump, so the lip doesn't pull the normal over its edge
    const ds = onK ? (h(x, s) - h(x, s - e)) / e : (h(x, s + e) - h(x, s - e)) / (2 * e);
    const l = 1 / Math.hypot(dx, 1, ds);
    return out.set(-dx * l, l, ds * l);
  }
}
