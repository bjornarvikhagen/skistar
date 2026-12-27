/** The mountain in numbers: where the runs, the trails between them and the open places are. */

import type { RailDef } from './rails';

/** metres from the start line at the top to the finish line in the village */
export const LENGTH = 2000;
/** the chairlift goes straight up this line */
export const LIFT_X = 0;
export const LIFT_BOTTOM = LENGTH + 66;
export const LIFT_TOP = -34;
/** the lodge in the village, with its door towards the lift: which way it is turned, in radians */
export const LODGE = { x: 74, s: LENGTH + 92, turn: Math.PI / 2 + 0.3 };
/** average steepness */
export const GRADE = 0.272;
/** decides where trees, rocks and bumps end up */
export const SEED = 23;

export interface PisteDef {
  id: string;
  name: string;
  level: string;
  blurb: string;
  colour: string;
  seed: number;
  /** half the width in metres */
  half: number;
  /** [metres down, metres to the right] of the middle; a smooth line is drawn through these */
  line: [number, number][];
  /** on top of that: [amplitude m, wavelength m, phase] */
  bends: [number, number, number][];
  /** steep and flat stretches in turn: [how much, wavelength m, phase] */
  swing: [number, number, number];
  /** smaller bumps in the slope */
  roll: number;
  /** how thick the woods beside it are, and how many rocks there are */
  forest: number;
  rocks: number;
  /** [distance, offset from the middle, size 0 small, 1 medium, 2 big] */
  jumps: [number, number, 0 | 1 | 2][];
  /** points for bronze, silver and gold */
  medals: [number, number, number];
}

/** From left to right, seen from the top. */
export const PISTES: PisteDef[] = [
  {
    id: 'sunny',
    name: 'Sunny Side',
    level: 'Easy',
    blurb: 'Wide, bright and rolling, with the fjord laid out below.',
    colour: '#ffc22e',
    seed: 11,
    half: 16,
    line: [
      [0, -30],
      [130, -58],
      [420, -138],
      [800, -158],
      [1200, -140],
      [1600, -156],
      [1850, -104],
      [LENGTH, -66],
    ],
    bends: [
      [22, 620, 0.4],
      [8, 230, 2],
    ],
    swing: [0.03, 520, 1],
    roll: 0.04,
    forest: 0.55,
    rocks: 0.5,
    jumps: [
      [215, 0, 0],
      [400, -4, 0],
      [590, 3, 1],
      [800, 0, 0],
      [985, 4, 1],
      [1190, -3, 1],
      [1400, 0, 1],
      [1610, 2, 0],
    ],
    medals: [5000, 13000, 24000],
  },
  {
    id: 'sweet',
    name: 'Sweet Talk',
    level: 'Medium',
    blurb: 'Down the middle through the spruces, one kicker after another.',
    colour: '#f4553a',
    seed: 23,
    half: 12,
    line: [
      [0, 26],
      [130, 40],
      [420, 72],
      [800, 66],
      [1200, 80],
      [1600, 68],
      [1850, 50],
      [LENGTH, 32],
    ],
    bends: [
      [20, 470, 1.1],
      [9, 210, 0.3],
    ],
    swing: [0.05, 410, 4],
    roll: 0.06,
    forest: 1,
    rocks: 0.6,
    jumps: [
      [200, 0, 0],
      [360, 3, 1],
      [530, -3, 1],
      [720, 0, 1],
      [900, 3, 0],
      [1075, -2, 2],
      [1290, 0, 1],
      [1490, 2, 1],
      [1680, 0, 2],
    ],
    medals: [6000, 15000, 28000],
  },
  {
    id: 'crush',
    name: 'Big Crush',
    level: 'Hard',
    blurb: 'Out along the ridge, then straight off the edge. Heart in your mouth all the way down.',
    colour: '#ff9db2',
    seed: 37,
    half: 14,
    line: [
      [0, 82],
      [130, 118],
      [420, 226],
      [800, 246],
      [1200, 226],
      [1600, 240],
      [1850, 158],
      [LENGTH, 96],
    ],
    bends: [
      [24, 560, 2.2],
      [10, 260, 1.4],
    ],
    swing: [0.13, 500, 3.4],
    roll: 0.075,
    forest: 0.45,
    rocks: 1.4,
    jumps: [
      [215, 0, 1],
      [395, -3, 1],
      [590, 3, 2],
      [830, 0, 2],
      [1060, -4, 1],
      [1265, 2, 2],
      [1520, 0, 2],
      [1735, 3, 1],
    ],
    medals: [8000, 20000, 36000],
  },
];

/** A narrow groomed trail from one run to another. */
export interface LinkDef {
  /** which piste it leaves and which it joins */
  between: [number, number];
  /** metres down where it leaves and joins */
  from: number;
  to: number;
  half: number;
}
export const LINKS: LinkDef[] = [
  { between: [1, 0], from: 600, to: 980, half: 5.5 },
  { between: [1, 2], from: 720, to: 1080, half: 5.5 },
  { between: [2, 1], from: 1250, to: 1590, half: 5.5 },
];

/** The terrain park: a strip that goes straight on where the run beside it swings out, with things to slide on. */
export const PARK = {
  name: 'The Playground',
  colour: '#28b8a8',
  /** the run it leaves and comes back to */
  beside: 0,
  from: 1290,
  to: 1905,
  half: 10,
  /** [metres down, metres to the right], as for the runs */
  line: [
    [1290, -128],
    [1390, -104],
    [1690, -92],
    [1755, -72],
    [1845, -66],
    [1905, -86],
  ] as [number, number][],
  rails: [
    { s: 1405, off: -4.4, length: 11, kind: 'box', shape: 'straight' },
    { s: 1405, off: 4.4, length: 12, kind: 'rail', shape: 'straight' },
    { s: 1466, off: -4.4, length: 13, kind: 'rail', shape: 'kink' },
    { s: 1466, off: 4.4, length: 11, kind: 'box', shape: 'rainbow' },
    { s: 1530, off: -4.4, length: 19, kind: 'rail', shape: 'straight' },
    { s: 1530, off: 4.4, length: 15, kind: 'box', shape: 'kink' },
    { s: 1676, off: 0, length: 12, kind: 'box', shape: 'straight' },
  ] as RailDef[],
  /** the big jump: metres down, height, length and width */
  jump: { s: 1604, h: 1.5, len: 13, w: 9 },
  /** the half-pipe at the bottom: from the middle, `floor` metres are flat, and the walls end `lip` metres out */
  pipe: { from: 1738, to: 1856, height: 3, floor: 2, lip: 7.8 },
};

/** Open groomed ground: the summit, and the square in the village. */
export interface AreaDef {
  left: number;
  right: number;
  from: number;
  to: number;
}
export const SUMMIT: AreaDef = { left: -46, right: 98, from: -46, to: 26 };
export const VILLAGE: AreaDef = { left: -92, right: 118, from: LENGTH - 20, to: LENGTH + 150 };
/** The road out of the village: past the parked cars to the right, then behind the hill. */
export const ROAD: AreaDef[] = [
  { left: 112, right: 206, from: LENGTH + 129, to: LENGTH + 136 },
  { left: 199, right: 206, from: LENGTH + 44, to: LENGTH + 136 },
];
export const AREAS = [SUMMIT, VILLAGE, ...ROAD];

/** Where the skier can go: past this, a gentle hand leads back. */
export const LIMITS = { top: -58, bottom: LENGTH + 158, beside: 48 };

/** How many medals a score is worth, 0 to 3. */
export const medalsFor = (def: PisteDef, score: number) => def.medals.filter((goal) => score >= goal).length;
