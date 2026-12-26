import * as THREE from 'three';
import { roofSnow, snowBank } from '../lodge/building';
import { about, type Parts, random, sheet, timber, wrap } from '../lodge/parts';

/** A timber house. Its gable with the door looks along `turn`: 0 is down the mountain. */
export interface House {
  x: number;
  s: number;
  turn: number;
  /** metres; `walls` is from the floor to the eaves */
  width: number;
  depth: number;
  walls: number;
  /** the colour of its boards and of its shutters */
  paint: string;
  shutters: string;
  /** a second floor with a balcony */
  tall?: boolean;
  /** a bell tower on the ridge, at the front */
  tower?: boolean;
  /** large windows below, and an awning in this colour */
  shop?: string;
}

const PITCH = 0.66;
const SLOPE = Math.atan(PITCH);
const EAVES = 0.75;
/** the boards of the roof reach this far past the walls in front and behind */
const PORCH = 1.35;
const BEHIND = 0.6;
const DARK = '#c9b29c';
const DEEP = 2.4;
/** the picture of the boards is dark; painted ones are lighter */
const BRIGHT = 2.3;

type Corners = [number, number][];

/**
 * Adds a house to `parts`, whose `origin` has to be its place: the middle of the floor, with the front towards -z.
 * Returns where smoke comes out.
 */
export function addHouse(parts: Parts, house: House) {
  const { width, depth, walls, paint, shutters, tall = false } = house;
  const [hx, hz] = [width / 2, depth / 2];
  /** the underside of the roof, this far from the middle */
  const roofAt = (x: number) => walls + (hx - x) * PITCH;
  const gable: Corners = [
    [-hx, 0],
    [hx, 0],
    [hx, walls],
    [0, roofAt(0)],
    [-hx, walls],
  ];
  const side: Corners = [
    [-hz, 0],
    [hz, 0],
    [hz, walls],
    [-hz, walls],
  ];
  const wall = (corners: Corners, at: [number, number, number], turn: number) =>
    parts.add('cladding', sheet('cladding', corners), {
      at,
      turn: [0, turn, 0],
      tint: paint,
      strength: BRIGHT,
    });
  wall(gable, [0, 0, -hz], Math.PI);
  wall(gable, [0, 0, hz], 0);
  wall(side, [hx, 0, 0], Math.PI / 2);
  wall(side, [-hx, 0, 0], -Math.PI / 2);

  // stones below, and timber at the corners
  const stone = wrap(new THREE.BoxGeometry(width + 0.16, DEEP + 0.5, depth + 0.16), 2, 'x');
  parts.add('stone', stone, { at: [0, 0.5 - (DEEP + 0.5) / 2, 0] });
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const post = timber('beam', 0.26, walls, 0.26, 0.03);
      parts.add('beam', post, { at: [x * hx, walls / 2, z * hz], tint: DARK });
    }
  }
  if (tall) {
    for (const z of [-1, 1]) {
      const band = timber('beam', width + 0.2, 0.24, 0.12);
      parts.add('beam', band, { at: [0, FLOOR, z * (hz + 0.02)], tint: DARK });
    }
  }
  addRoof(parts, house, roofAt);

  // the front: a door on the left and windows beside it
  const opening = (shape: Opening) => addWindow(parts, shutters, shape);
  const front = { z: -hz, turn: Math.PI };
  if (house.shop) {
    addDoor(parts, -hx * 0.58, -hz);
    opening({ ...front, x: hx * 0.32, y: 1.35, w: width * 0.5, h: 1.55, bars: 3, plain: true });
    addAwning(parts, hx * 0.32, 2.55, -hz, width * 0.56, house.shop);
  } else if (width > 7) {
    addDoor(parts, 0, -hz);
    for (const x of [-0.6, 0.6]) {
      opening({ ...front, x: x * hx, y: 1.5, w: 1.15, h: 1.25 });
    }
  } else {
    addDoor(parts, -hx * 0.42, -hz);
    opening({ ...front, x: hx * 0.42, y: 1.5, w: 1.2, h: 1.2 });
  }
  const attic = tall ? FLOOR + 1.35 : walls + 0.45;
  for (const z of [front, { z: hz, turn: 0 }]) {
    for (const x of tall && width > 7 ? [-0.42, 0.42] : [0]) {
      opening({ ...z, x: x * hx, y: attic, w: 1, h: tall ? 1.3 : 0.95, plain: !tall });
    }
  }
  opening({ z: hz, turn: 0, x: -hx * 0.45, y: 1.5, w: 1.1, h: 1.15 });
  opening({ z: hz, turn: 0, x: hx * 0.45, y: 1.5, w: 1.1, h: 1.15 });
  for (const out of [-1, 1]) {
    const across = Math.max(1, Math.round(depth / 4.4));
    for (let i = 0; i < across; i++) {
      const x = (((i + 0.5) / across) * 2 - 1) * hz;
      for (const y of tall ? [1.5, attic] : [1.5]) {
        opening({ x, y, z: out * hx, turn: (out * Math.PI) / 2, w: 1.1, h: 1.15 });
      }
    }
  }
  if (tall) {
    addBalcony(parts, hx, -hz);
  }

  addDrifts(parts, hx, hz);
  if (house.tower) {
    addTower(parts, roofAt(0), -hz + 1.6, paint);
    return null;
  }
  if (random() < 0.6) {
    addWoodpile(parts, hx + 0.32, about(0.6, 0.6), depth * 0.34);
  }
  return addChimney(parts, hx * 0.42, roofAt(hx * 0.42), hz * 0.35);
}

/** height of the second floor */
const FLOOR = 2.75;

function addRoof(parts: Parts, { width, depth }: House, roofAt: (x: number) => number) {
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
  /** middle along the wall and height, then where the wall is, and which way it looks */
  x: number;
  y: number;
  z: number;
  turn: number;
  w: number;
  h: number;
  bars?: number;
  /** without shutters */
  plain?: boolean;
}

/** A window in a frame, with a lit room behind it, shutters, and snow on the sill. */
function addWindow(parts: Parts, colour: string, { x, y, z, turn, w, h, bars = 2, plain = false }: Opening) {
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
  const board = (dx: number, dy: number, bw: number, bh: number, deep = 0.09) =>
    parts.add('beam', timber('beam', bw, bh, deep, 0.01), {
      at: at(dx, dy, 0.05),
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
    board(-w / 2 + (w * i) / bars, 0, 0.045, h, 0.05);
  }
  board(0, h * 0.14, w, 0.04, 0.05);
  parts.add('settledSnow', snowBank(w + 0.1, 0.07, 0.07), { at: at(0, -h / 2 - 0.045, 0.1), turn: turned });
}

function addDoor(parts: Parts, x: number, z: number) {
  parts.add('planks', timber('planks', 1, 2.05, 0.07), { at: [x, 1.05, z - 0.02], tint: '#b98f6a' });
  for (const side of [-1, 1]) {
    parts.add('beam', timber('beam', 0.12, 2.2, 0.14, 0.01), {
      at: [x + side * 0.56, 1.1, z - 0.03],
      tint: '#f3e4d0',
    });
  }
  parts.add('beam', timber('beam', 1.3, 0.13, 0.16, 0.01), { at: [x, 2.16, z - 0.03], tint: '#f3e4d0' });
  parts.add('paint', new THREE.SphereGeometry(0.035, 8, 6), {
    at: [x + 0.38, 1.05, z - 0.09],
    tint: '#c8a24a',
  });
  const step = wrap(new THREE.BoxGeometry(1.6, 1.4, 0.9), 2, 'x');
  parts.add('stone', step, { at: [x, -0.7, z - 0.45] });
  // a lantern beside it
  parts.add('paint', new THREE.BoxGeometry(0.13, 0.03, 0.13), {
    at: [x + 0.82, 2.0, z - 0.13],
    tint: '#22252a',
  });
  parts.add('glow', new THREE.BoxGeometry(0.09, 0.17, 0.09), {
    at: [x + 0.82, 1.9, z - 0.13],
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

/** Across the whole front, with a railing of boards. */
function addBalcony(parts: Parts, hx: number, z: number) {
  const deep = PORCH - 0.2;
  parts.add('wood', timber('wood', hx * 2 + 0.1, 0.1, deep), { at: [0, FLOOR - 0.02, z - deep / 2] });
  const edge = z - deep + 0.05;
  for (let x = -hx + 0.08; x <= hx; x += 0.19) {
    parts.add('wood', timber('wood', 0.13, 0.86, 0.035), { at: [x, FLOOR + 0.48, edge], tint: '#e2c4a4' });
  }
  parts.add('wood', timber('wood', hx * 2 + 0.24, 0.08, 0.15), { at: [0, FLOOR + 0.95, edge] });
  parts.add('settledSnow', snowBank(hx * 2 + 0.1, 0.1, 0.1), { at: [0, FLOOR + 0.98, edge] });
  for (const side of [-1, 1]) {
    parts.add('beam', timber('beam', 0.16, 4.2, 0.16, 0.02), {
      at: [side * (hx - 0.05), FLOOR - 1.1, edge],
      tint: DARK,
    });
  }
}

function addChimney(parts: Parts, x: number, roof: number, z: number) {
  const top = roof + 1.55;
  parts.add('stone', wrap(new THREE.BoxGeometry(0.75, 2.6, 0.75), 2, 'y'), { at: [x, top - 1.3, z] });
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
      at: [side * (hx + 0.4), -0.42, 0],
      turn: [0, Math.PI / 2, 0],
    });
  }
  parts.add('settledSnow', snowBank(hx * 2 + 1, 0.85, 0.6), { at: [0, -0.42, hz + 0.45] });
}

/** A small tower with a bell and a pointed roof. */
function addTower(parts: Parts, ridge: number, z: number, paint: string) {
  const size = 2.1;
  parts.add('cladding', wrap(new THREE.BoxGeometry(size, 3.4, size), 1.3, 'x'), {
    at: [0, ridge + 0.7, z],
    tint: paint,
    strength: BRIGHT,
  });
  const loft = ridge + 2.4;
  for (const x of [-1, 1]) {
    for (const dz of [-1, 1]) {
      parts.add('beam', timber('beam', 0.18, 1.5, 0.18), {
        at: [x * (size / 2 - 0.1), loft + 0.7, z + dz * (size / 2 - 0.1)],
        tint: '#f3e4d0',
      });
    }
  }
  parts.add('paint', new THREE.CylinderGeometry(0.16, 0.36, 0.55, 16), {
    at: [0, loft + 0.85, z],
    tint: '#b8893a',
  });
  const spire = new THREE.ConeGeometry(size * 0.86, 4.6, 4).rotateY(Math.PI / 4);
  parts.add('settledSnow', spire, { at: [0, loft + 1.4 + 2.3, z] });
  parts.add('paint', new THREE.SphereGeometry(0.13, 12, 8), { at: [0, loft + 6.1, z], tint: '#e0b04a' });
}
