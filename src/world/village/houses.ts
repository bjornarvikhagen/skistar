import * as THREE from 'three';
import { roofSnow, snowBank } from '../lodge/building';
import { about, type Parts, random, rod, sheet, timber, wrap } from '../lodge/parts';
import { type CabinPlan, DOOR, FLOOR, PITCH, STEPS, WALL } from './plan';

type Corners = [number, number][];
type Side = 'front' | 'back' | 'left' | 'right';
const FACING: Record<Side, number> = { front: Math.PI, back: 0, left: -Math.PI / 2, right: Math.PI / 2 };

const SLOPE = Math.atan(PITCH);
const EAVES = 0.75;
/** the boards of the roof reach this far past the walls in front and behind */
const PORCH = 1.35;
const BEHIND = 0.6;
const DARK = '#c9b29c';
const DEEP = 2.4;
/** the picture of the boards is dark; painted ones are lighter */
const BRIGHT = 2.3;

/**
 * Adds a cabin to `parts`, whose `origin` has to be its place: the middle of the floor, with the front towards -z.
 * `room` gets what is only seen inside. Returns where smoke comes out.
 */
export function addCabin(parts: Parts, room: Parts, cabin: CabinPlan) {
  const { width, depth, walls, shutters, awning, door, outer, inner, layout } = cabin;
  const openings = openingsOf(cabin);
  addWalls(parts, room, cabin, openings);

  // stones below, and timber at the corners
  const stone = wrap(new THREE.BoxGeometry(width + 0.16, DEEP, depth + 0.16), 2, 'x');
  parts.add('stone', stone, { at: [0, -0.12 - DEEP / 2, 0] });
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const post = timber('beam', 0.26, walls + 0.12, 0.26, 0.03);
      parts.add('beam', post, { at: [x * outer.x, walls / 2 - 0.06, z * outer.z], tint: DARK });
    }
  }
  addRoof(parts, cabin);
  for (const opening of openings) {
    addWindow(parts, outer, shutters, opening);
  }
  addDoorway(parts, door, -outer.z);
  if (awning) {
    addAwning(parts, outer.x * 0.36, 2.62, -outer.z, width * 0.54, awning);
  }

  const floor = new THREE.BoxGeometry(inner.x * 2, 0.1, inner.z * 2 + WALL * 2);
  room.add('floor', wrap(floor, 2, 'z'), { at: [0, -0.05, 0] });
  for (const z of [-0.34, 0.34]) {
    const tie = timber('beam', inner.x * 2, 0.18, 0.15, 0.02);
    room.add('beam', tie, { at: [0, walls + 0.05, z * depth], tint: DARK });
    room.add('beam', timber('beam', 0.13, cabin.roofAt(0) - walls - 0.2, 0.13, 0.02), {
      at: [0, (walls + cabin.roofAt(0)) / 2, z * depth],
      tint: DARK,
    });
  }

  addDrifts(parts, outer.x, outer.z);
  addWoodpile(parts, outer.x + 0.32, 0.4, depth * 0.34);
  const { x, z } = layout.stove;
  return addChimney(parts, x, cabin.roofAt(x), z);
}

/** The windows. In front there is room for one beside the door. */
function openingsOf({ outer, walls, awning, door }: CabinPlan): Opening[] {
  const { x, z } = outer;
  const attic = { x: 0, y: walls + 0.5, w: 0.9, h: 0.85, plain: true };
  const wide = awning ? { x: x * 0.36, w: x, h: 1.5, y: 1.45, bars: 3, plain: true } : null;
  return [
    { side: 'front', ...(wide ?? { x: (x + door + DOOR.half) / 2, y: 1.5, w: 1.3, h: 1.2 }) },
    { side: 'front', ...attic },
    { side: 'back', ...attic },
    { side: 'back', x: 0, y: 1.5, w: 1.1, h: 1.1 },
    { side: 'left', x: -z * 0.3, y: 1.5, w: 1.2, h: 1.1 },
    { side: 'right', x: -z * 0.42, y: 1.5, w: 1.2, h: 1.1 },
  ];
}

const rectangle = (x: number, y: number, w: number, h: number): Corners => [
  [x - w / 2, y - h / 2],
  [x + w / 2, y - h / 2],
  [x + w / 2, y + h / 2],
  [x - w / 2, y + h / 2],
];

/** Painted boards outside and planks inside, with holes for the windows and the door. */
function addWalls(parts: Parts, room: Parts, cabin: CabinPlan, openings: Opening[]) {
  const { outer, inner, walls, door, paint } = cabin;
  const gable = (half: number): Corners => [
    [-half, 0],
    [half, 0],
    [half, cabin.roofAt(half) + 0.04],
    [0, cabin.roofAt(0) + 0.04],
    [-half, cabin.roofAt(half) + 0.04],
  ];
  const plain = (half: number): Corners => [
    [-half, 0],
    [half, 0],
    [half, walls + 0.14],
    [-half, walls + 0.14],
  ];
  for (const side of ['front', 'back', 'left', 'right'] as const) {
    const isGable = side === 'front' || side === 'back';
    const holes = openings.filter((o) => o.side === side).map(({ x, y, w, h }) => ({ x, y, w, h }));
    if (side === 'front') {
      holes.push({ x: door, y: DOOR.height / 2, w: DOOR.half * 2, h: DOOR.height });
    }
    const turn = FACING[side];
    // seen from outside, the wall's own x runs along that of the cabin or its z, or against it
    const flip = side === 'front' || side === 'right' ? -1 : 1;
    const cut = (way: number) => holes.map(({ x, y, w, h }) => rectangle(x * way, y, w, h));
    const place = (half: { x: number; z: number }): [number, number, number] => {
      const out = isGable ? half.z : half.x;
      return [Math.round(Math.sin(turn)) * out, 0, Math.round(Math.cos(turn)) * out];
    };
    const outside = isGable ? gable(outer.x) : plain(outer.z);
    parts.add('cladding', sheet('cladding', outside, cut(flip)), {
      at: place(outer),
      turn: [0, turn, 0],
      tint: paint,
      strength: BRIGHT,
    });
    const inside = isGable ? gable(inner.x) : plain(inner.z);
    room.add('planks', sheet('planks', inside, cut(-flip)), {
      at: place(inner),
      turn: [0, turn + Math.PI, 0],
      tint: '#f3dcc0',
    });
  }
}

function addRoof(parts: Parts, cabin: CabinPlan) {
  const { width, depth } = cabin;
  const roofAt = (x: number) => cabin.roofAt(x);
  const reach = width / 2 + EAVES;
  const [front, back] = [-depth / 2 - PORCH, depth / 2 + BEHIND];
  const length = back - front;
  const middle = (front + back) / 2;
  const slant = reach / Math.cos(SLOPE);
  for (const side of [-1, 1]) {
    const boards = wrap(new THREE.BoxGeometry(slant, 0.12, length), 1.7, 'z');
    parts.add('planks', boards, {
      at: [(side * reach) / 2, roofAt(reach / 2) + 0.07, middle],
      turn: [0, 0, -side * SLOPE],
    });
    // the shadow map forgives anything close to what casts the shadow, so a layer higher up, inside the snow, helps
    const lid = new THREE.PlaneGeometry(slant - 0.5, length - 0.5).rotateX(-Math.PI / 2);
    parts.add('cladding', lid, {
      at: [(side * (reach - 0.4)) / 2, roofAt((reach - 0.4) / 2) + 0.36, middle],
      turn: [0, 0, -side * SLOPE],
    });
    for (const z of [front, back]) {
      parts.add('beam', timber('beam', slant + 0.06, 0.24, 0.07), {
        at: [(side * reach) / 2, roofAt(reach / 2) + 0.04, z],
        turn: [0, 0, -side * SLOPE],
        tint: '#e6d2bc',
      });
    }
    // beams that carry the roof out over the front, with a brace under the lowest
    for (const x of [width / 2 - 0.12, width / 4]) {
      parts.add('beam', timber('beam', 0.16, 0.2, PORCH, 0.02), {
        at: [side * x, roofAt(x) - 0.12, front + PORCH / 2 + 0.05],
        tint: DARK,
      });
    }
    parts.add('beam', timber('beam', 0.12, 1.25, 0.12, 0.02), {
      at: [side * (width / 2 - 0.12), roofAt(width / 2) - 0.6, front + PORCH * 0.62],
      turn: [-0.75, 0, 0],
      tint: DARK,
    });
    for (let z = front + 0.2; z < back; z += 0.25 + random() * 0.5) {
      const size = 0.08 + random() ** 2.2 * 0.42;
      parts.add('ice', new THREE.ConeGeometry(0.012 + size * 0.035, size, 5, 1, true).rotateX(Math.PI), {
        at: [side * (reach + 0.02), roofAt(reach) - 0.03 - size / 2, z],
      });
    }
  }
  parts.add('beam', timber('beam', 0.2, 0.26, length, 0.02), {
    at: [0, roofAt(0) - 0.14, middle],
    tint: DARK,
  });
  const snow = roofSnow({
    reach: reach + 0.1,
    front: front - 0.08,
    back: back + 0.08,
    top: (x) => roofAt(x) + 0.13,
    thick: 0.42,
    columns: 28,
    rows: 18,
  });
  parts.add('settledSnow', snow);
}

interface Opening {
  side: Side;
  /** middle along the wall, in the cabin's own x or z, and height */
  x: number;
  y: number;
  w: number;
  h: number;
  bars?: number;
  /** without shutters */
  plain?: boolean;
}

/**
 * A window in a frame, with shutters and snow on the sill. From outside the glass shows a lit room; from inside you see
 * right through it, because it only has a front.
 */
function addWindow(parts: Parts, outer: CabinPlan['outer'], colour: string, opening: Opening) {
  const { side: wall, x, y, w, h, bars = 2, plain = false } = opening;
  const turn = FACING[wall];
  const z = { front: -outer.z, back: outer.z, left: -outer.x, right: outer.x }[wall];
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  /** from the wall's own x and depth to the house */
  const at = (dx: number, dy: number, out: number): [number, number, number] => {
    const isSide = Math.abs(sin) > 0.5;
    const along = isSide ? dx : x * cos + dx;
    return isSide ? [z + sin * out, y + dy, x - sin * along] : [along * cos, y + dy, z + cos * out];
  };
  const pane = new THREE.PlaneGeometry(w, h);
  const { uv } = pane.attributes;
  // metres, so that windows next to each other look into the same room
  const [shiftX, shiftY] = [x + z * 7.3 + 40, y + 20 - 0.9];
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (uv.getX(i) - 0.5) * w + shiftX, (uv.getY(i) - 0.5) * h + shiftY);
  }
  const turned: [number, number, number] = [0, turn, 0];
  parts.add('rooms', pane, { at: at(0, 0, 0.03), turn: turned });
  const board = (dx: number, dy: number, bw: number, bh: number, deep = WALL + 0.14, out = -WALL / 2) =>
    parts.add('beam', timber('beam', bw, bh, deep, 0.01), {
      at: at(dx, dy, out),
      turn: turned,
      tint: '#f3e4d0',
    });
  for (const side of [-1, 1]) {
    board((side * (w + 0.09)) / 2, 0, 0.1, h + 0.18);
    board(0, (side * (h + 0.09)) / 2, w + 0.18, 0.1);
    if (!plain) {
      const shutter = timber('planks', w * 0.42, h + 0.08, 0.045);
      parts.add('planks', shutter, {
        at: at(side * (w * 0.72 + 0.1), 0, 0.045),
        turn: turned,
        tint: colour,
        strength: 1.7,
      });
    }
  }
  for (let i = 1; i < bars; i++) {
    board(-w / 2 + (w * i) / bars, 0, 0.045, h, 0.05, 0.045);
  }
  board(0, h * 0.14, w, 0.04, 0.05, 0.045);
  parts.add('settledSnow', snowBank(w + 0.1, 0.07, 0.07), { at: at(0, -h / 2 - 0.045, 0.1), turn: turned });
}

/** The frame of the door, the steps up to it, and a lantern. The door itself moves, so it is not in here. */
function addDoorway(parts: Parts, x: number, z: number) {
  const { half, height } = DOOR;
  const deep = WALL + 0.16;
  for (const side of [-1, 1]) {
    parts.add('beam', timber('beam', 0.12, height + 0.1, deep, 0.01), {
      at: [x + side * (half + 0.02), height / 2, z + WALL / 2],
      tint: '#f3e4d0',
    });
  }
  parts.add('beam', timber('beam', half * 2 + 0.26, 0.13, deep + 0.02, 0.01), {
    at: [x, height + 0.03, z + WALL / 2],
    tint: '#f3e4d0',
  });
  const landing = timber('wood', STEPS.half * 2, 1, STEPS.landing, 0.015);
  parts.add('wood', landing, { at: [x, -0.51, z - STEPS.landing / 2] });
  for (let i = 1; i < STEPS.count; i++) {
    parts.add('wood', timber('wood', STEPS.half * 2, 0.9, STEPS.deep + 0.04, 0.015), {
      at: [x, (-i * FLOOR) / STEPS.count - 0.45, z - STEPS.landing - (i - 0.5) * STEPS.deep],
    });
  }
  const end = z - STEPS.landing - STEPS.deep + 0.04;
  for (const side of [-1, 1]) {
    const rail = x + side * STEPS.half;
    for (const [at, foot] of [
      [z - 0.1, -0.1],
      [end, -0.5],
    ]) {
      const post = timber('wood', 0.08, 0.9 - foot, 0.08);
      parts.add('wood', post, { at: [rail, (0.9 + foot) / 2, at], tint: '#e2c4a4' });
    }
    for (const y of [0.45, 0.88]) {
      const bar = timber('wood', 0.055, 0.075, z - end, 0.015);
      parts.add('wood', bar, { at: [rail, y, (z + end) / 2], tint: '#e2c4a4' });
    }
    parts.add('settledSnow', snowBank(z - end, 0.05, 0.05), {
      at: [rail, 0.91, (z + end) / 2],
      turn: [0, Math.PI / 2, 0],
    });
  }
  // a lantern beside it
  parts.add('paint', new THREE.BoxGeometry(0.13, 0.03, 0.13), {
    at: [x + 0.92, 2.0, z - 0.13],
    tint: '#22252a',
  });
  parts.add('glow', new THREE.BoxGeometry(0.09, 0.17, 0.09), {
    at: [x + 0.92, 1.9, z - 0.13],
    tint: '#ffb45e',
    strength: 2.4,
  });
}

function addAwning(parts: Parts, x: number, y: number, z: number, width: number, colour: string) {
  const stripes = Math.round(width / 0.42);
  for (let i = 0; i < stripes; i++) {
    const strip = new THREE.PlaneGeometry(width / stripes, 1.25).rotateX(-Math.PI / 2);
    parts.add('cloth', strip, {
      at: [x - width / 2 + ((i + 0.5) * width) / stripes, y, z - 0.58],
      turn: [-0.42, 0, 0],
      tint: i % 2 ? '#f6ecdc' : colour,
    });
  }
}

function addChimney(parts: Parts, x: number, roof: number, z: number) {
  const top = roof + 1.55;
  parts.add('stone', wrap(new THREE.BoxGeometry(0.75, 1.75, 0.75), 2, 'y'), { at: [x, top - 0.875, z] });
  parts.add('stone', wrap(new THREE.BoxGeometry(0.95, 0.12, 0.95), 2, 'x'), { at: [x, top, z] });
  parts.add('settledSnow', snowBank(0.9, 0.42, 0.2), { at: [x, top + 0.05, z] });
  return new THREE.Vector3(x, top + 0.3, z).applyMatrix4(parts.origin);
}

/** Split logs under the eaves. */
function addWoodpile(parts: Parts, x: number, z: number, length: number) {
  const across = Math.floor(length / 0.17);
  for (let row = 0; row < 7; row++) {
    for (let i = 0; i < across; i++) {
      const r = about(0.078, 0.014);
      parts.add('beam', new THREE.CylinderGeometry(r, r, 0.42, 6).rotateZ(Math.PI / 2), {
        at: [x, 0.05 + row * 0.145, z - length / 2 + (i + (row % 2) / 2) * 0.17],
        turn: [random() * 6, 0, 0],
        tint: ['#fff1dc', '#f0d3ac', '#d9b48c'][Math.floor(random() * 3)],
      });
    }
  }
  parts.add('settledSnow', snowBank(length + 0.1, 0.22, 0.13), {
    at: [x, 1.02, z],
    turn: [0, Math.PI / 2, 0],
  });
}

function addDrifts(parts: Parts, hx: number, hz: number) {
  for (const side of [-1, 1]) {
    parts.add('settledSnow', snowBank(hz * 2 + 1, 0.8, about(0.5, 0.12)), {
      at: [side * (hx + 0.85), -0.44, 0],
      turn: [0, Math.PI / 2, 0],
    });
  }
  parts.add('settledSnow', snowBank(hx * 2 + 1, 0.85, 0.6), { at: [0, -0.44, hz + 0.95] });
}

/** The door, with its hinges at x = 0 and the rest of it to the right. */
export function makeDoor(parts: Parts, colour: string) {
  const [width, height] = [DOOR.half * 2 - 0.1, DOOR.height - 0.07];
  for (let i = 0; i < 5; i++) {
    parts.add('beam', timber('beam', width / 5 - 0.004, height, 0.05), {
      at: [(width * (i + 0.5)) / 5, height / 2, 0],
      tint: colour,
      strength: 1.8,
    });
  }
  for (const face of [-1, 1]) {
    for (const y of [0.3, height - 0.3]) {
      parts.add('beam', timber('beam', width - 0.06, 0.14, 0.03), {
        at: [width / 2, y, face * 0.036],
        tint: '#e6d2bc',
      });
    }
    const grip = rod(
      new THREE.Vector3(width - 0.1, 0.92, face * 0.08),
      new THREE.Vector3(width - 0.1, 1.2, face * 0.08),
      0.014,
      8,
    );
    parts.add('beam', grip, { tint: '#1a1614' });
  }
}
