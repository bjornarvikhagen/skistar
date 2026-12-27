import { smooth } from '../../math';
import { makeNoise } from '../noise';
import { LENGTH, ROAD } from '../pistes';

/*
 * The village from above: where people walk, drive and park. Everything along the streets takes its place from here,
 * so nothing else has to know where a street runs. Numbers are [x, metres past the finish line].
 */

type Spot = [x: number, m: number];

/** A line through the village with a width. */
export class Street {
  readonly length: number;
  private starts: number[] = [];

  constructor(
    readonly corners: Spot[],
    /** half the width in metres */
    readonly half: number,
  ) {
    let length = 0;
    for (let i = 1; i < corners.length; i++) {
      this.starts.push(length);
      length += Math.hypot(corners[i][0] - corners[i - 1][0], corners[i][1] - corners[i - 1][1]);
    }
    this.length = length;
  }

  /**
   * The place `d` metres along and `off` to the side; positive is the downhill side when the street goes to the left.
   * `yaw` looks straight across, towards the middle from a positive side.
   */
  at(d: number, off = 0) {
    let i = this.starts.length - 1;
    while (i > 0 && this.starts[i] > d) {
      i--;
    }
    const [x0, m0] = this.corners[i];
    const [x1, m1] = this.corners[i + 1];
    const long = Math.hypot(x1 - x0, m1 - m0);
    const [dx, dm] = [(x1 - x0) / long, (m1 - m0) / long];
    const on = d - this.starts[i];
    const x = x0 + dx * on + dm * off;
    const s = LENGTH + m0 + dm * on - dx * off;
    return { x, s, yaw: Math.atan2(-dm * Math.sign(off || 1), dx * Math.sign(off || 1)) };
  }

  /** Metres from the edge, negative on the street. */
  outside(x: number, m: number) {
    let least = Infinity;
    for (let i = 1; i < this.corners.length; i++) {
      const [x0, m0] = this.corners[i - 1];
      const [dx, dm] = [this.corners[i][0] - x0, this.corners[i][1] - m0];
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (m - m0) * dm) / (dx * dx + dm * dm)));
      least = Math.min(least, Math.hypot(x - x0 - dx * t, m - m0 - dm * t));
    }
    return least - this.half;
  }
}

/** From the lodge past the shops, round the big tree, to the bunkhouse. */
export const MAIN = new Street(
  [
    [60, 87],
    [44, 95],
    [24, 104],
    [0, 109],
    [-26, 111],
    [-44, 114.5],
    [-60, 110],
    [-79, 104],
  ],
  4.4,
);
/** From the lift down to the shops, from the lodge to the lift, and to the parked cars. */
export const TO_LIFT = new Street(
  [
    [3, 78],
    [2, 92],
    [-1, 108],
  ],
  3,
);
export const LODGE_TO_LIFT = new Street(
  [
    [59, 85],
    [36, 81],
    [8, 80],
  ],
  2.8,
);
export const TO_CARS = new Street(
  [
    [40, 98],
    [55, 110],
    [68, 122],
    [70, 131],
  ],
  2.8,
);
const STREETS = [MAIN, TO_LIFT, LODGE_TO_LIFT, TO_CARS];

/** Paved round places: the big tree, the fire, the tables of the bakery, the lift and the door of the lodge. */
export const TREE_SQUARE = { x: -44, m: 105, r: 13.5 };
export const FIRE = { x: -21, m: 101 };
export const TERRACE = { x: -22.5, m: 119 };
const SQUARES = [
  TREE_SQUARE,
  { ...FIRE, r: 4.6 },
  { ...TERRACE, r: 5.6 },
  { x: 5, m: 80, r: 5 },
  { x: 58, m: 87, r: 7 },
];

/** Where cars stand: the lane between the rows lies in line with the road. */
export const PARKING = { left: 67, right: 113, from: 118, to: 147, lane: 132.5 };

const rectangle = (left: number, right: number, from: number, to: number) => (x: number, m: number) => {
  const [dx, dm] = [Math.max(left - x, x - right), Math.max(from - m, m - to)];
  return dx > 0 && dm > 0 ? Math.hypot(dx, dm) : Math.max(dx, dm);
};
const DRIVEN = [
  rectangle(PARKING.left, PARKING.right, PARKING.from, PARKING.to),
  ...ROAD.map(({ left, right, from, to }) => rectangle(left + 0.6, right - 0.6, from - LENGTH, to - LENGTH)),
];

/** Metres from the closest paving, and from the closest place for cars; negative on it. */
export function toPaving(x: number, m: number) {
  let least = Infinity;
  for (const street of STREETS) {
    least = Math.min(least, street.outside(x, m));
  }
  for (const { x: cx, m: cm, r } of SQUARES) {
    least = Math.min(least, Math.hypot(x - cx, m - cm) - r);
  }
  return least;
}
export const toCars = (x: number, m: number) => Math.min(...DRIVEN.map((outside) => outside(x, m)));

/** The part of the village in the picture below, and how many pixels a metre has there. */
export const MAPPED = { left: -98, right: 212, from: 36, to: 152 };
const PIXELS = 4;

/**
 * A picture of the village from above for the snow: red is paving, green is where cars drive, and blue is snow that
 * people have trampled.
 */
export function drawStreets() {
  const { left, right, from, to } = MAPPED;
  const [width, height] = [(right - left) * PIXELS, (to - from) * PIXELS];
  const pixels = new Uint8Array(width * height * 4);
  const noise = makeNoise(91);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const [x, m] = [left + (i + 0.5) / PIXELS, from + (j + 0.5) / PIXELS];
      const [walked, driven] = [toPaving(x, m), toCars(x, m)];
      const near = Math.min(walked, driven);
      if (near > 6) {
        continue;
      }
      // nobody shovels in a perfectly straight line
      const uneven = 0.35 * noise(x / 1.9, m / 1.9) + 0.2 * noise(x / 0.6, m / 0.6);
      const at = (j * width + i) * 4;
      pixels[at] = 255 * (1 - smooth(-0.9, 0.5, walked + uneven));
      pixels[at + 1] = 255 * (1 - smooth(-0.8, 0.6, driven + uneven));
      pixels[at + 2] = 255 * (1 - smooth(0.6, 5, near + uneven * 4));
      pixels[at + 3] = 255;
    }
  }
  return { pixels, width, height };
}

// --- what stands along them ---

/** What a stall sells: something warm, or something to wear. */
export type Trade = 'waffles' | 'cocoa' | 'head' | 'mask' | 'lens' | 'gloves';
export interface StallDef {
  sells: Trade;
  x: number;
  s: number;
  /** which way its counter looks: 0 is down the mountain */
  turn: number;
  colour: string;
}
/** At the edge of the square, looking at the tree. */
const roundTree = (sells: Trade, x: number, m: number, colour: string): StallDef => ({
  ...{ sells, x, s: LENGTH + m, colour },
  turn: Math.atan2(x - TREE_SQUARE.x, TREE_SQUARE.m - m),
});
export const STALLS: StallDef[] = [
  roundTree('waffles', -54.5, 98.5, '#c8452f'),
  roundTree('cocoa', -47.8, 93.6, '#d99a2c'),
  roundTree('head', -39.6, 93.8, '#3f7f6a'),
  roundTree('mask', -32.8, 98.6, '#8c3f52'),
  { sells: 'lens', x: -9.5, s: LENGTH + 103.6, turn: -0.05, colour: '#2f6f94' },
  { sells: 'gloves', x: 11.5, s: LENGTH + 100.4, turn: 0.2, colour: '#c8452f' },
];

/** Metres along a street, and which side. */
type Beside = [street: Street, d: number, side: -1 | 1];
export const LANTERNS: { x: number; s: number }[] = [
  ...(
    [
      [MAIN, 11, 1],
      [MAIN, 23, -1],
      [MAIN, 36, 1],
      [MAIN, 45.5, -1],
      [MAIN, 55, 1],
      [MAIN, 69, -1],
      [MAIN, 80.5, 1],
      [MAIN, 129, 1],
      [MAIN, 134, -1],
      [TO_CARS, 13, 1],
      [TO_CARS, 26, -1],
      [LODGE_TO_LIFT, 16, -1],
      [LODGE_TO_LIFT, 35, -1],
    ] as Beside[]
  ).map(([street, d, side]) => street.at(d, side * (street.half + 0.55))),
  { x: -30, s: LENGTH + 104.5 },
  { x: -35.8, s: LENGTH + 94.2 },
  { x: -52, s: LENGTH + 94.4 },
  { x: -58.6, s: LENGTH + 102.5 },
];
/** Strings of bulbs hang between these lanterns, by their place in the list. */
export const STRINGS: [number, number][] = [
  ...Array.from({ length: 6 }, (_, i): [number, number] => [i, i + 1]),
  [6, 13],
  [7, 8],
];
/** and from the big tree to these */
export const FROM_TREE = [13, 14, 15, 16];

export interface Bench {
  x: number;
  s: number;
  /** the way people on it look */
  yaw: number;
}
export const BENCHES: Bench[] = (
  [
    [MAIN, 29, 1],
    [MAIN, 17, -1],
    [MAIN, 61, 1],
    [MAIN, 39, -1],
    [MAIN, 125, -1],
    [MAIN, 136, 1],
    [LODGE_TO_LIFT, 25, -1],
    [LODGE_TO_LIFT, 31, 1],
  ] as Beside[]
).map(([street, d, side]) => street.at(d, side * (street.half + 0.6)));

/** The tables in front of the bakery, with a stool on each side. */
export const TABLES = [
  { x: -19.6, s: LENGTH + 117.2, turn: 0.3 },
  { x: -24.6, s: LENGTH + 116.6, turn: -0.5 },
  { x: -22.4, s: LENGTH + 121.2, turn: 0.1 },
  { x: -18.6, s: LENGTH + 121.6, turn: 1.1 },
];
export const TABLE_SEATS = [-1, 1].flatMap((side) =>
  TABLES.map(({ x, s, turn }) => ({
    x: x + side * Math.cos(turn) * 0.92,
    s: s + side * Math.sin(turn) * 0.92,
    yaw: Math.atan2(-side * Math.cos(turn), -side * Math.sin(turn)),
  })),
);

/** A parked car: its nose looks along `yaw`. */
export interface Parked {
  x: number;
  s: number;
  yaw: number;
}
const BAY = 3.05;
const row = (m: number, from: number, yaw: number, empty: number[]): Parked[] =>
  Array.from({ length: Math.floor((PARKING.right - 1.6 - from) / BAY) + 1 }, (_, i) => ({
    x: from + i * BAY + 0.12 * Math.sin(i * 7.3 + m),
    s: LENGTH + m + 0.25 * Math.sin(i * 4.1 + m),
    yaw: yaw + 0.03 * Math.sin(i * 5.7 + m),
  })).filter((_, i) => !empty.includes(i));
export const CARS: Parked[] = [...row(122, 77, Math.PI, [3, 8]), ...row(143, 86, 0, [2, 6])];
export const BUS: Parked = { x: 75.5, s: LENGTH + 141.5, yaw: Math.PI / 2 };

/** People who stand together and talk: the middle of the group, and how many. */
export const GROUPS: { x: number; s: number; people: number }[] = [
  ...(
    [
      [MAIN, 13, -2.7, 4],
      [MAIN, 30, 2.4, 3],
      [MAIN, 40, -2.5, 5],
      [MAIN, 63, 2.7, 4],
      [MAIN, 91, 2.6, 4],
      [MAIN, 137, -2.4, 3],
      [LODGE_TO_LIFT, 40, -1.9, 3],
      [TO_CARS, 34, 1.7, 3],
    ] as const
  ).map(([street, d, off, people]) => ({ ...street.at(d, off), people })),
  ...(
    [
      [-37.6, 101.8, 5],
      [-49.6, 100.8, 4],
      [-53.4, 107.4, 3],
      [-36.4, 108.8, 4],
      [-43.4, 99.4, 3],
      [-1.8, 84.5, 3],
      [11.5, 84, 4],
      [53.6, 82.2, 4],
      [82, 128.4, 3],
      [98, 137, 3],
    ] as const
  ).map(([x, m, people]) => ({ x, s: LENGTH + m, people })),
];

/** A walk along a street and back on the other side. `lane` is metres to the right of the middle. */
export interface Walk {
  points: { x: number; s: number }[];
  /** the numbers of the points where they stop for a while */
  stops: number[];
}
export function walk(street: Street, from: number, to: number, lane: number): Walk {
  const steps = Math.max(1, Math.round((to - from) / 7));
  const along = (i: number) => from + ((to - from) * i) / steps;
  const out = Array.from({ length: steps + 1 }, (_, i) => street.at(along(i), -lane));
  const back = Array.from({ length: steps + 1 }, (_, i) => street.at(along(steps - i), lane));
  return { points: [...out, ...back], stops: [steps, 2 * steps + 1] };
}
