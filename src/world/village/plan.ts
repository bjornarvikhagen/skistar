import { clamp, lerp, smooth } from '../../math';
import { type Shell, sightThrough, type Walls } from '../lodge/plan';
import { LENGTH } from '../pistes';
import { box, leave, type Point, type Solid } from '../solids';

/*
 * The cabins on paper. Each has its own directions, like the lodge: the door is in the front, at -z, and x is to the
 * right when you stand in the back and look at it; y goes up from the floor, in metres. The walls, the furniture and what a walker bumps into all come
 * from here.
 */

export type CabinKind = 'home' | 'bakery' | 'workshop' | 'bunks' | 'hut';

/** Where a cabin stands and what it looks like. */
export interface CabinDef {
  kind: CabinKind;
  x: number;
  s: number;
  /** which way its gable with the door looks: 0 is down the mountain */
  turn: number;
  /** outside; `walls` is from the floor to the eaves */
  width: number;
  depth: number;
  walls: number;
  /** the colour of its boards and of its shutters */
  paint: string;
  shutters: string;
  /** a large window, and an awning in this colour */
  awning?: string;
}

const UPHILL = Math.PI;
export const TO_THE_RIGHT = -Math.PI / 2;
export const TO_THE_LEFT = Math.PI / 2;

/** Around the square in the village. */
export const IN_VILLAGE: CabinDef[] = [
  {
    kind: 'home',
    ...{ x: -51, s: LENGTH + 128, turn: UPHILL + 0.1, width: 7, depth: 7.6, walls: 2.7 },
    ...{ paint: '#a5795a', shutters: '#c9573c' },
  },
  {
    kind: 'bakery',
    ...{ x: -11, s: LENGTH + 120.5, turn: UPHILL, width: 7.4, depth: 7.8, walls: 2.8 },
    ...{ paint: '#b4584a', shutters: '#e8dcc6', awning: '#c8452f' },
  },
  {
    kind: 'workshop',
    ...{ x: 17, s: LENGTH + 116.5, turn: UPHILL - 0.2, width: 7, depth: 7.6, walls: 2.7 },
    ...{ paint: '#ffe0b0', shutters: '#7d9a86' },
  },
  {
    kind: 'bunks',
    ...{ x: -86.5, s: LENGTH + 102.5, turn: TO_THE_RIGHT - 0.2, width: 6.8, depth: 7.4, walls: 2.7 },
    ...{ paint: '#93a68c', shutters: '#e9dcc0' },
  },
];
/** Beside the runs, with a fire in front: which run, metres down, which side, and the colours. */
export const HUTS: { piste: number; s: number; side: -1 | 1; paint: string; shutters: string }[] = [
  { piste: 0, s: 690, side: -1, paint: '#6d5848', shutters: '#d9a441' },
  { piste: 1, s: 1385, side: 1, paint: '#b4584a', shutters: '#e8dcc6' },
  { piste: 2, s: 980, side: 1, paint: '#ffe0b0', shutters: '#7d9a86' },
];

export const WALL = 0.2;
export const PITCH = 0.66;
/** the floor is this high above the snow, which is three steps */
export const FLOOR = 0.42;
export const DOOR = { half: 0.62, height: 2.1 };
/** a handrail stands on both sides, up to the second step */
export const STEPS = { half: 0.95, landing: 0.75, deep: 0.34, count: 3 };
/** the snow is level this far from the middle, and reaches the slope around it further out */
const LEVEL = { all: 5.6, none: 10 };

/** Where someone can be. */
export interface CabinSpot {
  activity: 'sit' | 'warm' | 'serve' | 'mug' | 'stand';
  x: number;
  z: number;
  /** 0 looks towards the front, positive turns right */
  yaw: number;
  seat?: number;
}

/** What stands in a cabin. Every place is the middle of the thing, on the floor. */
export interface Layout {
  stove: { x: number; z: number };
  tables: { x: number; z: number; halfX: number; halfZ: number }[];
  stools: { x: number; z: number }[];
  benches: { x: number; z: number; length: number }[];
  beds: { x: number; z: number; bunk: boolean }[];
  counters: { x: number; z: number; halfX: number; halfZ: number }[];
  rocker?: { x: number; z: number; turn: number };
  people: CabinSpot[];
}
export const TABLE = 0.74;
export const COUNTER = 0.94;
export const SEAT = 0.45;
export const BED = { halfX: 0.48, halfZ: 1.02, height: 0.5, bunk: 1.75 };

const RIGHT = Math.PI / 2;
const NOTHING = { tables: [], stools: [], benches: [], beds: [], counters: [], people: [] };

/** `x` and `z` are half of the room. */
const LAYOUTS: Record<CabinKind, (x: number, z: number) => Layout> = {
  home: (x, z) => ({
    ...NOTHING,
    stove: { x: x - 0.55, z: z - 0.6 },
    tables: [{ x: x - 0.95, z: -z + 1.7, halfX: 0.42, halfZ: 0.75 }],
    stools: [
      { x: x - 0.95, z: -z + 0.55 },
      { x: x - 1.8, z: -z + 1.9 },
    ],
    beds: [{ x: -x + BED.halfX, z: z - BED.halfZ, bunk: false }],
    rocker: { x: 0.75, z: z - 1.35, turn: 2.1 },
    people: [{ activity: 'sit', x: x - 1.8, z: -z + 1.9, yaw: RIGHT, seat: SEAT }],
  }),
  bakery: (x, z) => ({
    ...NOTHING,
    stove: { x: x - 0.55, z: z - 0.55 },
    counters: [{ x: x / 2 - 0.35, z: 0.7, halfX: x / 2 + 0.35, halfZ: 0.32 }],
    tables: [{ x: x - 0.8, z: -z + 1.35, halfX: 0.36, halfZ: 0.36 }],
    stools: [{ x: x - 0.8, z: -z + 2.15 }],
    people: [
      { activity: 'serve', x: 0.9, z: 1.5, yaw: 0 },
      { activity: 'mug', x: x - 1.6, z: -z + 1.35, yaw: RIGHT },
    ],
  }),
  workshop: (x, z) => ({
    ...NOTHING,
    stove: { x: -x + 0.55, z: z - 0.6 },
    counters: [{ x: x - 0.36, z: 0.1, halfX: 0.36, halfZ: 1.35 }],
    stools: [{ x: x - 1.1, z: 1.9 }],
    people: [{ activity: 'serve', x: x - 1.12, z: 0.1, yaw: RIGHT }],
  }),
  bunks: (x, z) => ({
    ...NOTHING,
    stove: { x: 0, z: z - 0.55 },
    beds: [
      { x: -x + BED.halfX, z: z - BED.halfZ, bunk: true },
      { x: x - BED.halfX, z: z - BED.halfZ, bunk: true },
    ],
    tables: [{ x: x - 0.85, z: -z + 1.6, halfX: 0.4, halfZ: 0.65 }],
    stools: [
      { x: x - 0.85, z: -z + 0.55 },
      { x: x - 1.65, z: -z + 1.6 },
    ],
    people: [{ activity: 'warm', x: 0.1, z: z - 1.55, yaw: Math.PI }],
  }),
  hut: (x, z) => ({
    ...NOTHING,
    stove: { x: x - 0.5, z: z - 0.55 },
    benches: [{ x: -x + 0.24, z: 0.85, length: 2.6 }],
    tables: [{ x: -x + 1, z: 0.85, halfX: 0.36, halfZ: 0.7 }],
    stools: [{ x: x - 0.9, z: -z + 0.8 }],
    people: [{ activity: 'sit', x: -x + 0.24, z: 0.6, yaw: RIGHT, seat: SEAT }],
  }),
};

/** One cabin on its spot: its shape, and what a walker, a skier and a camera meet there. */
export class CabinPlan implements CabinDef {
  readonly kind: CabinKind;
  readonly x: number;
  readonly s: number;
  readonly turn: number;
  readonly width: number;
  readonly depth: number;
  readonly walls: number;
  readonly paint: string;
  readonly shutters: string;
  readonly awning?: string;
  /** half the size, outside and inside */
  readonly outer: { x: number; z: number };
  readonly inner: { x: number; z: number };
  /** the middle of the door along the front */
  readonly door: number;
  readonly layout: Layout;
  /** height of the floor in the world */
  readonly y: number;
  private readonly shell: Shell;
  private readonly shellWalls: Solid[];
  private readonly solids: Solid[];
  private readonly block: Solid[];
  private readonly cos: number;
  private readonly sin: number;

  /** `ground` is the height of the snow in the middle. */
  constructor(
    def: CabinDef,
    readonly ground: number,
  ) {
    this.kind = def.kind;
    this.x = def.x;
    this.s = def.s;
    this.turn = def.turn;
    this.width = def.width;
    this.depth = def.depth;
    this.walls = def.walls;
    this.paint = def.paint;
    this.shutters = def.shutters;
    this.awning = def.awning;
    this.cos = Math.cos(def.turn);
    this.sin = Math.sin(def.turn);
    this.y = ground + FLOOR;
    const outer = { x: def.width / 2, z: def.depth / 2 };
    const inner = { x: outer.x - WALL, z: outer.z - WALL };
    this.outer = outer;
    this.inner = inner;
    this.door = -outer.x * (def.awning ? 0.58 : 0.42);
    this.layout = LAYOUTS[def.kind](inner.x, inner.z);
    this.shell = {
      ...{ x: outer.x, eaves: def.walls, pitch: PITCH },
      ...{ reach: outer.x + 0.75, from: -outer.z - 1.35, to: outer.z + 0.6 },
    };
    this.shellWalls = this.makeWalls();
    this.solids = [...this.shellWalls, ...this.makeFurniture()];
    const out = -outer.z - STEPS.landing;
    this.block = [
      { x0: -outer.x, x1: outer.x, z0: -outer.z, z1: outer.z, y0: -50, y1: 50 },
      {
        ...{ x0: this.door - STEPS.half, x1: this.door + STEPS.half },
        ...{ z0: out - STEPS.deep * (STEPS.count - 1), z1: 0, y0: -50, y1: 50 },
      },
    ];
  }

  private makeWalls(): Solid[] {
    const { outer, door } = this;
    const [deep, high, thin] = [-3, 8, WALL / 2];
    const front = -outer.z + thin;
    const [left, right] = [door - DOOR.half, door + DOOR.half];
    return [
      box(-outer.x + thin, 0, thin, outer.z, deep, this.walls + 0.2),
      box(outer.x - thin, 0, thin, outer.z, deep, this.walls + 0.2),
      box(0, outer.z - thin, outer.x, thin, deep, high),
      box((left - outer.x) / 2, front, (left + outer.x) / 2, thin, deep, high),
      box((right + outer.x) / 2, front, (outer.x - right) / 2, thin, deep, high),
      box(door, front, DOOR.half, thin, DOOR.height, high),
    ];
  }

  private makeFurniture(): Solid[] {
    const { stove, tables, stools, benches, beds, counters, rocker } = this.layout;
    const { half, landing, deep } = STEPS;
    const middle = -this.outer.z - (landing + deep) / 2;
    return [
      ...[-1, 1].map((side) => box(this.door + side * half, middle, 0.05, (landing + deep) / 2, -3, 0.9)),
      box(stove.x, stove.z, 0.42, 0.42, 0, 8),
      ...tables.map((t) => box(t.x, t.z, t.halfX, t.halfZ, 0, TABLE)),
      ...counters.map((c) => box(c.x, c.z, c.halfX, c.halfZ, 0, COUNTER)),
      ...stools.map(({ x, z }) => box(x, z, 0.17, 0.17, 0, SEAT)),
      ...benches.map(({ x, z, length }) => box(x, z, 0.22, length / 2, 0, SEAT)),
      ...beds.map(({ x, z, bunk }) => box(x, z, BED.halfX, BED.halfZ, 0, bunk ? BED.bunk : BED.height)),
      ...(rocker ? [box(rocker.x, rocker.z, 0.34, 0.34, 0, 1)] : []),
    ];
  }

  /** The underside of the roof, this far from the middle. */
  roofAt(x: number) {
    return this.walls + (this.outer.x - Math.abs(x)) * PITCH;
  }

  // --- in the world ---

  /** From the world to the cabin's own directions, in place. */
  into<P extends Point>(p: P): P {
    const [dx, dz] = [p.x - this.x, p.z + this.s];
    p.x = dx * this.cos - dz * this.sin;
    p.z = dx * this.sin + dz * this.cos;
    p.y -= this.y;
    return p;
  }
  out<P extends Point>(p: P): P {
    const { x, z } = p;
    p.x = this.x + x * this.cos + z * this.sin;
    p.z = -this.s - x * this.sin + z * this.cos;
    p.y += this.y;
    return p;
  }
  /** Whether a place is close enough to matter at all. */
  isNear(x: number, z: number, reach = 9) {
    return Math.abs(x - this.x) < reach && Math.abs(z + this.s) < reach;
  }

  /** Height of the snow with a level place for the cabin cut into it. */
  level(x: number, s: number, slope: number) {
    const away = Math.hypot(x - this.x, s - this.s);
    return lerp(this.ground, slope, smooth(LEVEL.all, LEVEL.none, away));
  }
  /** no closer than this to a cabin, the snow is what it was */
  static readonly reach = LEVEL.none;

  /** Height of the floor or a step under a place in the world, or null beside the cabin. */
  floorAt(worldX: number, worldZ: number): number | null {
    if (!this.isNear(worldX, worldZ)) {
      return null;
    }
    const { x, z } = this.into({ x: worldX, y: 0, z: worldZ });
    const { outer, door, y } = this;
    if (Math.abs(x) <= outer.x && Math.abs(z) <= outer.z) {
      return y;
    }
    const edge = -outer.z - STEPS.landing;
    if (Math.abs(x - door) > STEPS.half || z > 0) {
      return null;
    }
    if (z >= edge) {
      return y;
    }
    const down = (edge - z) / STEPS.deep;
    if (down >= STEPS.count - 1) {
      return null;
    }
    const step = Math.floor(down);
    // a short slope over the edge, so that feet don't jump
    return y - (step + clamp((down - step) / 0.25, 0, 1)) * (FLOOR / STEPS.count);
  }

  /** Moves a walker out of walls and furniture. */
  push(p: Point, radius: number) {
    if (this.isNear(p.x, p.z)) {
      this.into(p);
      leave(this.solids, p, radius);
      this.out(p);
    }
  }
  /** Keeps skis, and people who fall, out of the cabin and its steps. Returns false if `p` was outside. */
  keepOut(p: Point, radius: number) {
    if (!this.isNear(p.x, p.z)) {
      return false;
    }
    this.into(p);
    const wasIn = leave(this.block, p, radius);
    this.out(p);
    return wasIn;
  }

  isInside(at: Point) {
    const { x, y, z } = this.into({ x: at.x, y: at.y, z: at.z });
    const { inner } = this;
    return Math.abs(x) < inner.x && Math.abs(z) < inner.z && y > -0.3 && y < this.roofAt(x);
  }
  /** 0 outside, 1 well inside the door. */
  howFarIn(at: Point) {
    const { x, y, z } = this.into({ x: at.x, y: at.y, z: at.z });
    const { inner, outer } = this;
    if (Math.abs(x) > inner.x || z > inner.z || y < -0.6 || y > this.roofAt(x)) {
      return 0;
    }
    return smooth(-outer.z - 0.4, -inner.z + 1, z);
  }
  /** How much of the way from one point to another a camera can go before a wall or the roof, 0 to 1. */
  sightLine(from: Point, to: Point) {
    const walls: Walls = { shell: this.shell, solids: this.shellWalls };
    return sightThrough(
      walls,
      this.into({ x: from.x, y: from.y, z: from.z }),
      this.into({ x: to.x, y: to.y, z: to.z }),
    );
  }
}
