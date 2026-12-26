import type { Vector3 } from 'three';
import { clamp, lerp, smooth } from '../math';
import { makeNoise, rng } from './noise';

export type SkyKey = 'day' | 'golden' | 'dusk';
export interface TrackDef {
  id: string;
  name: string;
  level: string;
  blurb: string;
  /** metres */
  length: number;
  /** decides where trees, rocks and bumps end up */
  seed: number;
  sky: SkyKey;
  /** where the sun is, in radians: 0 is straight down the track, positive to the right */
  sunAz: number;
  grade: number;
  roll: number;
  /** half the width of the piste in metres */
  half: number;
  /** [amplitude m, wavelength m, phase] */
  bends: [number, number, number][];
  /** hillside slope left and right; negative falls away to a view */
  sides: [number, number];
  forest: number;
  rocks: number;
  /** [distance, offset from centre, size 0 small, 1 medium, 2 big] */
  jumps: [number, number, 0 | 1 | 2][];
  /** where on the real map we are (0..1 across 47.7 km), which way is downhill (radians from north), start altitude */
  map: { x: number; y: number; heading: number; altitude: number };
  /** points for bronze, silver and gold */
  medals: [number, number, number];
}

export const TRACKS: TrackDef[] = [
  {
    id: 'sunny',
    name: 'Sunny Side',
    level: 'Easy',
    blurb: 'Wide, bright and rolling, with the fjord laid out below.',
    length: 1650,
    seed: 11,
    sky: 'day',
    sunAz: 0.95,
    grade: 0.235,
    roll: 0.05,
    half: 16,
    bends: [
      [34, 620, 0.4],
      [10, 230, 2],
    ],
    sides: [-0.16, 0.3],
    forest: 0.55,
    rocks: 0.5,
    jumps: [
      [190, 0, 0],
      [390, -4, 0],
      [585, 3, 1],
      [800, 0, 0],
      [985, 4, 1],
      [1190, -3, 1],
      [1400, 0, 1],
    ],
    map: { x: 0.735, y: 0.715, heading: -1.35, altitude: 820 },
    medals: [3500, 8000, 14000],
  },
  {
    id: 'sweet',
    name: 'Sweet Talk',
    level: 'Medium',
    blurb: 'Golden hour through the spruces, one kicker after another.',
    length: 1850,
    seed: 23,
    sky: 'golden',
    sunAz: -0.62,
    grade: 0.285,
    roll: 0.07,
    half: 12,
    bends: [
      [42, 520, 1.1],
      [13, 210, 0.3],
    ],
    sides: [0.24, 0.2],
    forest: 1,
    rocks: 0.6,
    jumps: [
      [170, 0, 0],
      [350, 3, 1],
      [520, -3, 1],
      [715, 0, 1],
      [900, 3, 0],
      [1075, -2, 2],
      [1290, 0, 1],
      [1490, 2, 1],
      [1660, 0, 2],
    ],
    map: { x: 0.6, y: 0.69, heading: 1.25, altitude: 860 },
    medals: [6000, 14000, 26000],
  },
  {
    id: 'crush',
    name: 'Big Crush',
    level: 'Hard',
    blurb: 'Steep, pink and enormous. Heart in your mouth all the way down.',
    length: 2150,
    seed: 37,
    sky: 'dusk',
    sunAz: 0.5,
    grade: 0.35,
    roll: 0.09,
    half: 14,
    bends: [
      [48, 640, 2.2],
      [15, 260, 1.4],
    ],
    sides: [-0.2, 0.42],
    forest: 0.4,
    rocks: 1.4,
    jumps: [
      [180, 0, 1],
      [385, -3, 1],
      [590, 3, 2],
      [830, 0, 2],
      [1060, -4, 1],
      [1265, 2, 2],
      [1520, 0, 2],
      [1755, 3, 1],
      [1950, 0, 2],
    ],
    map: { x: 0.735, y: 0.66, heading: -1.75, altitude: 1180 },
    medals: [12000, 32000, 60000],
  },
];

const KICK = [
  { h: 0.6, len: 7.5, w: 6 },
  { h: 0.9, len: 9.5, w: 7 },
  { h: 1.3, len: 12, w: 8 },
];
export interface Jump {
  s: number;
  x: number;
  h: number;
  len: number;
  w: number;
  size: number;
}
export interface Gate {
  s: number;
  x: number;
  gap: number;
  colour: number;
}

const PRE = 90;
const POST = 620;

/** The height of the snow at a place. */
export type Ground = (x: number, s: number) => number;
/** The part of a track that skiers need. */
export type Slope = Pick<Track, 'height' | 'normal' | 'kicker' | 'centre' | 'half'>;
/** Somewhere to stand until the first track is loaded. */
export const FLAT: Slope = {
  height: () => 0,
  normal: (_x, _s, out) => out.set(0, 1, 0),
  kicker: () => 0,
  centre: () => 0,
  half: () => 10,
};

/** How many medals a score is worth, 0 to 3. */
export const medalsFor = (def: TrackDef, score: number) => def.medals.filter((goal) => score >= goal).length;

/** The mountain as pure maths. s is metres downhill (world z = -s), x is world x. */
export class Track {
  jumps: Jump[];
  gates: Gate[] = [];
  private cx: Float32Array;
  private by: Float32Array;
  private n1;
  private n2;
  readonly from = -PRE;
  readonly to: number;

  constructor(readonly def: TrackDef) {
    this.n1 = makeNoise(def.seed);
    this.n2 = makeNoise(def.seed + 1);
    this.to = def.length + POST;
    const N = PRE + this.to + 2;
    this.cx = new Float32Array(N);
    this.by = new Float32Array(N);
    const jumps = def.jumps;
    let y = 0;
    for (let i = 0; i < N; i++) {
      const s = i - PRE;
      const ease = smooth(0, 160, s) * (1 - 0.7 * smooth(def.length - 60, def.length + 120, s));
      this.cx[i] =
        ease *
        def.bends.reduce(
          (a, [amp, len, ph]) => a + amp * (Math.sin((s / len) * Math.PI * 2 + ph) - Math.sin(ph) * 0.6),
          0,
        );
      let g = def.grade + def.roll * this.n1(s / 95, 3.3) * 1.4;
      for (const [js, , size] of jumps) {
        const k = [0.7, 1, 1.3][size];
        g -= 0.09 * k * smooth(js - 55, js - 22, s) * (1 - smooth(js - 6, js + 4, s)); // run-in eases off
        g += 0.09 * k * smooth(js + 6, js + 20, s) * (1 - smooth(js + 46, js + 82, s)); // landing drops away
      }
      g = lerp(0.05, g, smooth(-14, 26, s));
      g = lerp(g, 0.03, smooth(def.length - 45, def.length + 25, s));
      g = lerp(g, 0.62, smooth(def.length + 120, def.length + 210, s)); // the plateau ends in a view
      this.by[i] = y;
      y -= g;
    }
    this.jumps = jumps.map(([s, off, size]) => ({ s, x: this.centre(s) + off, ...KICK[size], size }));
    const r = rng(def.seed + 5);
    let side = 1;
    let c = 0;
    for (let s = 70; s < def.length - 60; s += 38 + r() * 16) {
      if (this.jumps.some((j) => s > j.s - 30 && s < j.s + 85)) {
        continue;
      }
      side = -side;
      this.gates.push({
        s,
        x: this.centre(s) + side * this.half(s) * (0.22 + 0.33 * r()),
        gap: 5.2,
        colour: c++ % 3,
      });
    }
  }

  private at(a: Float32Array, s: number) {
    const f = clamp(s + PRE, 0, a.length - 2);
    const i = Math.floor(f);
    const t = f - i;
    // Catmull-Rom keeps the slope continuous, which skis feel immediately
    const p0 = a[Math.max(i - 1, 0)];
    const p1 = a[i];
    const p2 = a[i + 1];
    const p3 = a[Math.min(i + 2, a.length - 1)];
    return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  }
  centre(s: number) {
    return this.at(this.cx, s);
  }
  half(s: number) {
    const w = this.def.half * (1 + 0.16 * this.n1(s / 130, 9.1));
    return lerp(w, 19, Math.max(1 - smooth(0, 60, s), smooth(this.def.length - 80, this.def.length, s)));
  }

  /** Snow surface without kickers. */
  ground(x: number, s: number) {
    const d = x - this.centre(s);
    const e = Math.max(0, Math.abs(d) - this.half(s));
    let y = this.at(this.by, s);
    const flat = smooth(0, 40, s) * (1 - smooth(this.def.length - 60, this.def.length, s));
    y += 0.16 * this.n2(x / 13, s / 17) * flat + 0.0016 * Math.min(d * d, 400) * flat;
    if (e > 0) {
      const base = this.def.sides[d < 0 ? 0 : 1];
      const k = base + 0.2 * this.n1(s / 210, d < 0 ? 31 : 57);
      y += k * (Math.sqrt(e * e + 90) - 9.49);
      y += 0.55 * smooth(0, 4, e) * (1 - smooth(4, 12, e)) * 0.6; // ploughed edge
      y +=
        1.5 * smooth(2, 16, e) * this.n2(x / 21, s / 21) + 0.5 * smooth(1, 7, e) * this.n1(x / 7.5, s / 7.5);
      y += 9 * smooth(18, 70, e) * this.n1(x / 85 + 7, s / 85);
      const far = Math.max(0, e - 72);
      y -= 0.011 * far * far;
    }
    return y;
  }
  kicker(x: number, s: number) {
    for (const j of this.jumps) {
      if (s > j.s || s < j.s - j.len) {
        continue;
      }
      if (Math.abs(x - j.x) > j.w / 2) {
        continue;
      }
      return j.h * ((s - j.s + j.len) / j.len) ** 2.1;
    }
    return 0;
  }
  height(x: number, s: number) {
    return this.ground(x, s) + this.kicker(x, s);
  }
  /** Upward surface normal in world axes. */
  normal(x: number, s: number, out: Vector3) {
    const e = 0.35;
    const onK = this.kicker(x, s) > 0;
    const h = (a: number, b: number) => (onK ? this.height(a, b) : this.ground(a, b));
    const dx = (h(x + e, s) - h(x - e, s)) / (2 * e);
    // look back only on a kicker, so the lip doesn't pull the normal over its edge
    const ds = onK ? (h(x, s) - h(x, s - e)) / e : (h(x, s + e) - h(x, s - e)) / (2 * e);
    const l = 1 / Math.hypot(dx, 1, ds);
    return out.set(-dx * l, l, ds * l);
  }
}
