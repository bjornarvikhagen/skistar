import * as THREE from 'three';

/*
 * The lodge on paper, in its own directions: x to the right and z towards the back when you come in through the door,
 * y up from the floor, all in metres. The walls, the furniture and what a walker bumps into all come from here.
 */
export const ROOM_SHAPE = {
  /** half the width and half the depth inside */
  x: 9,
  z: 6,
  wall: 0.3,
  /** height of the side walls, and how steep the roof is */
  eaves: 3.2,
  pitch: 0.5,
  /** how far the porch reaches out from the front wall */
  porch: 2.9,
};
/** The floor is this high above the snow, which is three steps. */
export const FLOOR_ABOVE_SNOW = 0.5;
export const FRONT = -ROOM_SHAPE.z - ROOM_SHAPE.wall;
export const PORCH_EDGE = FRONT - ROOM_SHAPE.porch;
export const STEPS = { half: 1.9, deep: 0.36, count: 3 };
export const DOOR = { half: 1, height: 2.35 };

/** Height of the underside of the roof. */
export const roofAt = (x: number) => ROOM_SHAPE.eaves + (ROOM_SHAPE.x - Math.abs(x)) * ROOM_SHAPE.pitch;

/** Long tables stand along z with a bench on either side. */
export const TABLE = { width: 0.86, length: 4, height: 0.75, bench: 0.76, benchWidth: 0.32, seat: 0.45 };
export const TABLES = [
  { x: -6.75, z: -2.75 },
  { x: -3.55, z: -2.75 },
];
export const BAR = {
  x: 6.5,
  from: 0.9,
  to: 4.9,
  half: 0.33,
  height: 1.08,
  stool: 0.74,
  stools: [1.4, 2.35, 3.3, 4.25],
};
export const HEARTH = { half: 1.7, front: 5, slab: 4.3 };
export const SOFA = { x: 0, z: 1.35, half: 1.15, seat: 0.43 };
export const CHAIRS = [
  { x: -2.15, z: 2.9, turn: -2.35 },
  { x: 2.15, z: 2.9, turn: 2.35 },
];
export const ROCKER = { x: 3.35, z: 4.5, turn: 2.2 };
export const COFFEE_TABLE = { x: 0, z: 2.75 };
export const DANCE_FLOOR = { x0: 2.7, x1: 8.4, z0: -5.7, z1: -0.7 };
export const SPEAKERS = [
  { x: 8.45, z: -5.45, turn: 2.35 },
  { x: 8.45, z: -0.5, turn: 0.95 },
];
/** Barrels with a round top, to stand at. The last one is on the porch. */
export const BARRELS = [
  { x: 2.15, z: -4.9 },
  { x: 2.15, z: -1.1 },
  { x: 6.1, z: -7.9 },
];
export const MAP = { z: 2.6, y: 1.7, width: 2.7, height: 1.8 };
export const RACK = { x0: -7.7, x1: -3.2, z: 5.6 };
export const PORCH_BENCH = { x: 4.1, z: -6.75, half: 0.9 };
export const WOODPILE = { x0: -6.6, x1: -2.9, z: -6.62, height: 1.25 };
export const SKI_RACK = { x0: 6.4, x1: 8.7, z: -6.55 };
export const SIGN = { x: -2.55, z: -8.35, turn: Math.PI - 0.25, scale: 0.72 };

export interface Point {
  x: number;
  y: number;
  z: number;
}
/** Something you can't walk through: an upright box. */
export interface Solid {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y0: number;
  y1: number;
}
export const box = (x: number, z: number, halfX: number, halfZ: number, y0: number, y1: number): Solid => ({
  x0: x - halfX,
  x1: x + halfX,
  z0: z - halfZ,
  z1: z + halfZ,
  y0,
  y1,
});

function makeWalls(): Solid[] {
  const { x, z, wall, eaves } = ROOM_SHAPE;
  const deep = -3; // well into the snow
  const side = (at: number) => box(at * (x + wall / 2), 0, wall / 2, z + wall, deep, eaves + 0.2);
  const front = (at: number) => {
    const half = (x + wall - DOOR.half) / 2;
    return box(at * (DOOR.half + half), FRONT + wall / 2, half, wall / 2, deep, 8);
  };
  return [
    side(-1),
    side(1),
    front(-1),
    front(1),
    box(0, FRONT + wall / 2, DOOR.half, wall / 2, DOOR.height, 8),
    box(0, z + wall / 2, x + wall, wall / 2, deep, 8),
    box(0, (HEARTH.front + z) / 2, HEARTH.half, (z - HEARTH.front) / 2, 0, 8),
  ];
}

function makeFurniture(): Solid[] {
  const { x, wall } = ROOM_SHAPE;
  const railEnd = (x + wall + STEPS.half) / 2;
  const railHalf = (x + wall - STEPS.half) / 2;
  const middle = (FRONT + PORCH_EDGE) / 2;
  return [
    // the railing around the porch, down to the snow
    ...[-1, 1].flatMap((side) => [
      box(side * railEnd, PORCH_EDGE, railHalf, 0.08, -3, 1.05),
      box(side * (x + wall), middle, 0.08, ROOM_SHAPE.porch / 2, -3, 1.05),
    ]),
    ...TABLES.flatMap((at) => {
      const { width, length, height, bench, benchWidth, seat } = TABLE;
      return [
        box(at.x, at.z, width / 2, length / 2, 0, height),
        box(at.x - bench, at.z, benchWidth / 2, length / 2, 0, seat),
        box(at.x + bench, at.z, benchWidth / 2, length / 2, 0, seat),
      ];
    }),
    box(BAR.x, (BAR.from + BAR.to) / 2, BAR.half, (BAR.to - BAR.from) / 2, 0, BAR.height),
    box(BAR.x + 0.2, 5.5, BAR.half + 0.2, 0.6, 0, 1), // the barrels at the end of the bar
    box(8.7, (BAR.from + BAR.to) / 2, 0.3, 2.2, 0, 2.4),
    ...BAR.stools.map((z) => box(BAR.x - 0.85, z, 0.17, 0.17, 0, BAR.stool)),
    box(0, (HEARTH.slab + HEARTH.front) / 2, HEARTH.half + 0.15, (HEARTH.front - HEARTH.slab) / 2, 0, 0.3),
    box(SOFA.x, SOFA.z, SOFA.half, 0.45, 0, 0.8),
    ...[...CHAIRS, ROCKER].map(({ x, z }) => box(x, z, 0.36, 0.36, 0, 1)),
    box(COFFEE_TABLE.x, COFFEE_TABLE.z, 0.55, 0.32, 0, 0.42),
    ...SPEAKERS.map(({ x, z }) => box(x, z, 0.33, 0.33, 0, 1.6)),
    ...BARRELS.map(({ x, z }) => box(x, z, 0.36, 0.36, 0, 1.05)),
    box((RACK.x0 + RACK.x1) / 2, RACK.z + 0.1, (RACK.x1 - RACK.x0) / 2, 0.3, 0, 2),
    box(PORCH_BENCH.x, PORCH_BENCH.z, PORCH_BENCH.half, 0.24, 0, 0.45),
    box(
      (WOODPILE.x0 + WOODPILE.x1) / 2,
      WOODPILE.z,
      (WOODPILE.x1 - WOODPILE.x0) / 2,
      0.3,
      0,
      WOODPILE.height,
    ),
    box((SKI_RACK.x0 + SKI_RACK.x1) / 2, SKI_RACK.z, (SKI_RACK.x1 - SKI_RACK.x0) / 2, 0.25, 0, 1.8),
    box(SIGN.x, SIGN.z, 0.4, 0.3, 0, 1),
  ];
}

const WALLS = makeWalls();
const SOLIDS = [...WALLS, ...makeFurniture()];
/** For skiers the whole house is solid, with its porch and its steps. Tall, so that nobody lands inside. */
const HOUSE = [
  { x0: -9.5, x1: 9.5, z0: PORCH_EDGE - 0.12, z1: ROOM_SHAPE.z + ROOM_SHAPE.wall },
  { x0: -2, x1: 2, z0: PORCH_EDGE - STEPS.deep * STEPS.count, z1: 0 },
].map((box) => ({ ...box, y0: -50, y1: 50 }));
/** How tall a walker is, and how high they step without noticing. */
const WALKER = { height: 1.8, step: 0.25 };

export function isInside({ x, y, z }: THREE.Vector3) {
  return Math.abs(x) < ROOM_SHAPE.x && Math.abs(z) < ROOM_SHAPE.z && y > -0.3 && y < roofAt(x);
}

/** 0 out on the porch, 1 well inside the door, for things that should change on the way in. */
export function howFarIn({ x, y, z }: THREE.Vector3) {
  const { x: halfX, z: halfZ } = ROOM_SHAPE;
  if (Math.abs(x) > halfX || z > halfZ || y < -0.6 || y > roofAt(x)) {
    return 0;
  }
  return THREE.MathUtils.smoothstep(z, FRONT - 0.6, -halfZ + 1.6);
}

/** Height of the floor, the porch or a step, or null beside the lodge. */
export function floorAt(x: number, z: number): number | null {
  const { x: halfX, z: halfZ, wall } = ROOM_SHAPE;
  if (Math.abs(x) <= halfX + wall && z >= PORCH_EDGE && z <= halfZ + wall) {
    return 0;
  }
  const down = (PORCH_EDGE - z) / STEPS.deep;
  if (Math.abs(x) > STEPS.half || down < 0 || down >= STEPS.count - 1) {
    return null;
  }
  const rise = FLOOR_ABOVE_SNOW / STEPS.count;
  const step = Math.floor(down);
  // a short slope over the edge, so that feet don't jump
  const past = Math.min(1, (down - step) / 0.25);
  return -(step + past) * rise;
}

/** Moves a walker with their feet at `p` out of everything solid. */
export function push(p: THREE.Vector3, radius: number) {
  leave(SOLIDS, p, radius);
}
/** Moves anything out of the whole house, porch and steps included. Returns false if it was outside already. */
export function keepOut(p: THREE.Vector3, radius: number) {
  return leave(HOUSE, p, radius);
}

/** Moves `p` out of all of these. Returns false if it was outside already. */
export function leave(solids: Solid[], p: Point, radius: number) {
  for (let round = 0; round < 6; round++) {
    let moved = false;
    for (const { x0, x1, z0, z1, y0, y1 } of solids) {
      if (p.y + WALKER.step >= y1 || p.y + WALKER.height <= y0) {
        continue;
      }
      const dx = p.x - Math.max(x0, Math.min(x1, p.x));
      const dz = p.z - Math.max(z0, Math.min(z1, p.z));
      const away = Math.hypot(dx, dz);
      if (away >= radius - 1e-6) {
        continue;
      }
      moved = true;
      if (away > 1e-6) {
        p.x += (dx / away) * (radius - away);
        p.z += (dz / away) * (radius - away);
        continue;
      }
      // the middle is inside: leave by the nearest side
      const out = [p.x - x0, x1 - p.x, p.z - z0, z1 - p.z];
      const side = out.indexOf(Math.min(...out));
      p.x += [-(out[0] + radius), out[1] + radius, 0, 0][side];
      p.z += [0, 0, -(out[2] + radius), out[3] + radius][side];
    }
    if (!moved) {
      return round > 0;
    }
  }
  return true;
}

/** A gabled roof along z: half the width it rests on, its height there, how steep it is, and how far it reaches. */
export interface Shell {
  x: number;
  eaves: number;
  pitch: number;
  /** metres from the middle to its lower edge, and where it begins and ends along z */
  reach: number;
  from: number;
  to: number;
}
export interface Walls {
  shell: Shell;
  solids: Solid[];
}
const LODGE_WALLS: Walls = {
  shell: { ...ROOM_SHAPE, reach: ROOM_SHAPE.x + 1.1, from: PORCH_EDGE, to: ROOM_SHAPE.z + 0.7 },
  solids: WALLS,
};
export const sightLine = (from: Point, to: Point) => sightThrough(LODGE_WALLS, from, to);

/** How much of the way from one point to another is free of walls and roof, 0 to 1. */
export function sightThrough({ shell, solids }: Walls, from: Point, to: Point, space = 0.22): number {
  let free = 1;
  const a = [from.x, from.y, from.z];
  const d = [to.x - a[0], to.y - a[1], to.z - a[2]];
  for (const { x0, x1, z0, z1, y0, y1 } of solids) {
    const low = [x0 - space, y0 - space, z0 - space];
    const high = [x1 + space, y1 + space, z1 + space];
    let enter = 0;
    let leave = free;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) {
        if (a[i] < low[i] || a[i] > high[i]) {
          leave = -1;
        }
        continue;
      }
      const [t0, t1] = [(low[i] - a[i]) / d[i], (high[i] - a[i]) / d[i]];
      enter = Math.max(enter, Math.min(t0, t1));
      leave = Math.min(leave, Math.max(t0, t1));
    }
    // someone who leans on the wall may still look away from it
    if (enter <= leave && enter > 0) {
      free = enter;
    }
  }
  // each half of the roof is a plane; only the part above the lodge counts
  for (const side of [-1, 1]) {
    const above = (p: number[]) => p[1] - (shell.eaves + (shell.x - side * p[0]) * shell.pitch) + space;
    const start = above(a);
    const end = above([to.x, to.y, to.z]);
    if (start < 0 === end < 0) {
      continue;
    }
    const t = start / (start - end);
    const x = a[0] + d[0] * t;
    const z = a[2] + d[2] * t;
    const covered = x * side >= 0 && Math.abs(x) < shell.reach && z > shell.from && z < shell.to;
    if (covered && t < free) {
      free = Math.max(0, t);
    }
  }
  return free;
}

export interface Spot {
  kind: 'sit' | 'stand' | 'dance' | 'fire' | 'bar' | 'serve';
  x: number;
  z: number;
  /** 0 looks towards the front, positive turns right */
  yaw: number;
  /** height of the seat above the floor */
  seat?: number;
  /** something in front to put a mug on */
  table?: boolean;
}

const RIGHT = Math.PI / 2;
/** looking from one place towards another */
const towards = (x: number, z: number, atX: number, atZ: number) => Math.atan2(atX - x, -(atZ - z));

/** Where people can be. */
export const SPOTS: Spot[] = [
  ...TABLES.flatMap((table) =>
    [-1, 1].flatMap((side) =>
      [-1.45, -0.5, 0.45, 1.4].map((along) => ({
        kind: 'sit' as const,
        x: table.x + side * TABLE.bench,
        z: table.z + along,
        yaw: -side * RIGHT,
        seat: TABLE.seat,
        table: true,
      })),
    ),
  ),
  ...BAR.stools.map((z) => ({
    kind: 'bar' as const,
    x: BAR.x - 0.85,
    z,
    yaw: RIGHT,
    seat: BAR.stool,
    table: true,
  })),
  { kind: 'serve', x: 7.7, z: 1.9, yaw: -RIGHT, table: true },
  { kind: 'serve', x: 7.7, z: 3.8, yaw: -RIGHT, table: true },
  { kind: 'fire', x: -2.3, z: 4.6, yaw: towards(-2.3, 4.6, 0, 5) },
  { kind: 'fire', x: -0.75, z: 3.85, yaw: Math.PI },
  { kind: 'fire', x: 0.8, z: 3.85, yaw: Math.PI },
  ...[-0.62, 0.62].map((x) => ({
    kind: 'sit' as const,
    x: SOFA.x + x,
    z: SOFA.z + 0.1,
    yaw: Math.PI,
    seat: SOFA.seat,
  })),
  ...CHAIRS.map(({ x, z, turn }) => ({ kind: 'sit' as const, x, z, yaw: -turn, seat: 0.42 })),
  { kind: 'sit', x: ROCKER.x, z: ROCKER.z, yaw: -ROCKER.turn, seat: 0.43 },
  ...[
    [4.2, -4.4],
    [5.6, -3.4],
    [7.1, -4.3],
    [4.5, -2.1],
    [6.6, -1.9],
    [5.6, -5],
  ].map(([x, z]) => ({ kind: 'dance' as const, x, z, yaw: towards(x, z, 5.6, -3.1 + 0.01) })),
  ...BARRELS.flatMap(({ x, z }) =>
    [-1, 1].map((side) => ({
      kind: 'stand' as const,
      x,
      z: z + side * 0.72,
      yaw: side < 0 ? Math.PI : 0,
      table: true,
    })),
  ),
  ...[-0.45, 0.45].map((x) => ({
    kind: 'sit' as const,
    x: PORCH_BENCH.x + x,
    z: PORCH_BENCH.z - 0.02,
    yaw: 0,
    seat: 0.45,
  })),
];

/** Where to stand to use something. */
export const THINGS = [
  { kind: 'map' as const, x: -7.55, z: MAP.z, yaw: -RIGHT },
  { kind: 'gear' as const, x: (RACK.x0 + RACK.x1) / 2, z: 4.55, yaw: Math.PI },
];

/** How dark the floor is where little light gets in: under and beside whatever stands on it. 1 is unshaded. */
export function floorShade(x: number, z: number) {
  let light = 1;
  for (const { x0, x1, z0, z1, y0, y1 } of SOLIDS) {
    if (y0 > 0.5) {
      continue; // above the door
    }
    const dx = Math.max(x0 - x, 0, x - x1);
    const dz = Math.max(z0 - z, 0, z - z1);
    const reach = 0.1 + 0.16 * Math.min(1, y1);
    light *= 1 - 0.55 * Math.exp(-((Math.hypot(dx, dz) / reach) ** 1.3));
  }
  return light;
}
