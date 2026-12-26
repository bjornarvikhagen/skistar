import * as THREE from 'three';
import { makeNoise } from '../noise';
import { about, type Parts, random, rod, roughen, sheet, timber, wrap } from './parts';
import { DOOR, FLOOR_ABOVE_SNOW, FRONT, HEARTH, PORCH_EDGE, ROOM_SHAPE, roofAt, STEPS } from './plan';

const { x: HALF_X, z: HALF_Z, wall: WALL, eaves: EAVES, pitch: PITCH } = ROOM_SHAPE;
const SLOPE = Math.atan(PITCH);
const OUTER = HALF_X + WALL;
/** how far the roof reaches out over the side walls and the back */
const OVERHANG = 1.05;
const BACK_EDGE = HALF_Z + WALL + 0.7;
const FRONT_EDGE = PORCH_EDGE - 0.35;
/** walls and posts go this far down into the snow */
const DEEP = 2.6;
const DARK = '#d8c4b0';

type Corners = [number, number][];
const rectangle = (x0: number, x1: number, y0: number, y1: number): Corners => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mirrored = (corners: Corners): Corners =>
  corners.map(([x, y]) => [-x, y] as [number, number]).reverse();

/** Under the big beam, and following the roof above it. */
const FRONT_WINDOWS: Corners[] = [
  ...[rectangle(1.4, 4.65, 0.7, 2.85), rectangle(4.95, 8.55, 0.7, 2.85)].flatMap((w) => [w, mirrored(w)]),
  ...[
    [0.16, 3.0],
    [3.24, 6.9],
  ].flatMap(([from, to]) => {
    const pane: Corners = [
      [from, 3.4],
      [to, 3.4],
      [to, roofAt(to) - 0.42],
      [from, roofAt(from) - 0.42],
    ];
    return [pane, mirrored(pane)];
  }),
];
const DOORWAY = rectangle(-DOOR.half, DOOR.half, 0, DOOR.height);
/** In the side walls: from and to along z. Left first. */
const SIDE_WINDOWS = [rectangle(-4.6, -0.9, 0.85, 2.6), rectangle(-4.7, -1.5, 0.85, 2.6)];

/** Walls, roof, porch and everything fixed to them. What can only be seen in the room goes into `inside`. */
export function addBuilding(outside: Parts, inside: Parts) {
  addWalls(outside, inside);
  addRoof(outside);
  addTrusses(outside);
  addPorch(outside);
  addSnow(outside);
  addFireplace(outside, inside);
}

function addWalls(outside: Parts, inside: Parts) {
  const holes = [DOORWAY, ...FRONT_WINDOWS];
  const gable = (half: number, top: number): Corners => [
    [-half, 0],
    [half, 0],
    [half, roofAt(half) + top],
    [0, roofAt(0) + top],
    [-half, roofAt(half) + top],
  ];
  inside.add('planks', sheet('planks', gable(HALF_X, 0.05), holes), { at: [0, 0, -HALF_Z] });
  outside.add('cladding', sheet('cladding', gable(OUTER, 0.05), holes), {
    at: [0, 0, FRONT],
    tint: '#ffffff',
  });
  // looking at the back wall from inside, and at each wall from its own side
  inside.add('planks', sheet('planks', gable(HALF_X, 0.05)), { at: [0, 0, HALF_Z], turn: [0, Math.PI, 0] });
  outside.add('cladding', sheet('cladding', gable(OUTER, 0.05)), {
    at: [0, 0, HALF_Z + WALL],
    tint: '#ffffff',
  });
  [-1, 1].forEach((side, i) => {
    const window = SIDE_WINDOWS[i];
    // seen along x, the wall's own x is z or its opposite
    const turn = -Math.PI / 2;
    const face = (half: number): Corners => rectangle(-half, half, 0, EAVES + 0.1);
    inside.add('planks', sheet('planks', face(HALF_Z), [side < 0 ? mirrored(window) : window]), {
      at: [side * HALF_X, 0, 0],
      turn: [0, side * turn, 0],
    });
    outside.add('cladding', sheet('cladding', face(HALF_Z + WALL), [window]), {
      at: [side * OUTER, 0, 0],
      turn: [0, turn, 0],
      tint: '#ffffff',
    });
    addWindow(outside, window, (x, y, z) => vec(side * (HALF_X + WALL / 2) - z, y, x));
  });
  for (const window of FRONT_WINDOWS) {
    addWindow(outside, window, (x, y, z) => vec(x, y, FRONT + WALL / 2 + z));
  }
  addFrame(outside, DOORWAY, (x, y, z) => vec(x, y, FRONT + WALL / 2 + z), 0.17);

  // log corners and the stone foundation
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const post = timber('beam', 0.42, EAVES + 0.2, 0.42, 0.04);
      outside.add('beam', post, { at: [x * OUTER, EAVES / 2, z * (HALF_Z + WALL)], tint: DARK });
    }
  }
  const stone = (w: number, d: number, x: number, z: number) =>
    outside.add('stone', wrap(new THREE.BoxGeometry(w, DEEP, d), 2, 'x'), { at: [x, -DEEP / 2 - 0.02, z] });
  stone(OUTER * 2 + 0.16, 0.4, 0, HALF_Z + WALL - 0.12);
  for (const side of [-1, 1]) {
    stone(0.4, (HALF_Z + WALL) * 2, side * (OUTER - 0.12), 0);
  }
  // skirting boards
  for (const side of [-1, 1]) {
    inside.add('beam', timber('beam', 0.04, 0.16, HALF_Z * 2), {
      at: [side * (HALF_X - 0.02), 0.08, 0],
      tint: DARK,
    });
    for (const z of [-1, 1]) {
      const length = HALF_X - (z < 0 ? DOOR.half + 0.1 : HEARTH.half);
      inside.add('beam', timber('beam', length, 0.16, 0.04), {
        at: [side * (HALF_X - length / 2), 0.08, z * (HALF_Z - 0.02)],
        tint: DARK,
      });
    }
  }
  // the floor, thick enough to be seen on the threshold
  const floor = new THREE.BoxGeometry(HALF_X * 2, 0.1, HALF_Z * 2 + WALL + 0.1);
  inside.add('floor', wrap(floor, 2, 'x'), { at: [0, -0.05, -0.05] });
}

type Place = (x: number, y: number, z: number) => THREE.Vector3;

/** Boards around an opening. `place` turns its own x, y and depth into those of the lodge. */
function addFrame(parts: Parts, corners: Corners, place: Place, width = 0.11) {
  corners.forEach((from, i) => {
    const to = corners[(i + 1) % corners.length];
    if (from[1] === 0 && to[1] === 0) {
      return; // no board across the doorstep
    }
    board(parts, from, to, place, width, WALL + 0.12);
  });
}

function board(
  parts: Parts,
  from: [number, number],
  to: [number, number],
  place: Place,
  width: number,
  depth: number,
) {
  const a = place(from[0], from[1], 0);
  const b = place(to[0], to[1], 0);
  const inwards = place(from[0], from[1], 1).sub(a);
  const along = b.clone().sub(a);
  const length = along.length();
  along.normalize();
  const shape = timber('beam', width, length + width * 0.9, depth, 0.015);
  const across = new THREE.Vector3().crossVectors(along, inwards);
  shape.applyMatrix4(new THREE.Matrix4().makeBasis(across, along, inwards).setPosition(a.lerp(b, 0.5)));
  parts.add('beam', shape, { tint: '#f0dcc4' });
}

/** Glass, frame and bars. */
function addWindow(parts: Parts, corners: Corners, place: Place) {
  addFrame(parts, corners, place);
  const pane = sheet('planks', corners);
  const { position } = pane.attributes;
  for (let i = 0; i < position.count; i++) {
    const at = place(position.getX(i), position.getY(i), 0);
    position.setXYZ(i, at.x, at.y, at.z);
  }
  pane.computeVertexNormals();
  parts.add('glass', pane);
  const [left, right] = [Math.min(...corners.map(([x]) => x)), Math.max(...corners.map(([x]) => x))];
  const bottom = Math.min(...corners.map(([, y]) => y));
  const topAt = (x: number) => {
    const [[x0, y0], [x1, y1]] = corners.filter(([, y]) => y !== bottom).sort((a, b) => a[0] - b[0]);
    return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  };
  const bars = Math.round((right - left) / 1.25);
  for (let i = 1; i < bars; i++) {
    const x = left + ((right - left) * i) / bars;
    board(parts, [x, bottom], [x, topAt(x)], place, 0.055, 0.1);
  }
}

function addRoof(outside: Parts) {
  const reach = OUTER + OVERHANG;
  const length = BACK_EDGE - FRONT_EDGE;
  const middle = (BACK_EDGE + FRONT_EDGE) / 2;
  const width = reach / Math.cos(SLOPE);
  for (const side of [-1, 1]) {
    const boards = wrap(new THREE.BoxGeometry(width, 0.12, length, 1, 1, 1), 1.7, 'z');
    const lift = 0.06 / Math.cos(SLOPE);
    outside.add('planks', boards, {
      at: [(side * reach) / 2, roofAt(reach / 2) + lift, middle],
      turn: [0, 0, -side * SLOPE],
    });
    // The shadow map forgives anything within 20 cm of what casts the shadow, so the roof needs a layer higher up. It
    // hides in the snow.
    const lid = new THREE.PlaneGeometry(width - 0.45, length - 0.8).rotateX(-Math.PI / 2);
    outside.add('cladding', lid, {
      at: [(side * (reach - 0.4)) / 2, roofAt((reach - 0.4) / 2) + 0.4, middle],
      turn: [0, 0, -side * SLOPE],
    });
    // boards along the edges
    for (const z of [FRONT_EDGE, BACK_EDGE]) {
      outside.add('beam', timber('beam', width + 0.08, 0.26, 0.07), {
        at: [(side * reach) / 2, roofAt(reach / 2) + 0.05, z],
        turn: [0, 0, -side * SLOPE],
        tint: '#e6d2bc',
      });
    }
    outside.add('beam', timber('beam', 0.06, 0.24, length), {
      at: [side * reach, roofAt(reach) + 0.04, middle],
      tint: '#e6d2bc',
    });
    // purlins carry the roof out over the porch
    for (const x of [3, 6, HALF_X + 0.1]) {
      outside.add('beam', timber('beam', 0.18, 0.26, length - 0.1, 0.03), {
        at: [side * x, roofAt(x) - 0.13, middle],
        turn: [0, 0, -side * SLOPE * 0.6],
        tint: DARK,
      });
    }
  }
  outside.add('beam', timber('beam', 0.24, 0.34, length - 0.1, 0.03), {
    at: [0, roofAt(0) - 0.2, middle],
    tint: DARK,
  });
}

/** The timber frames across the room, and an open one at the front of the porch. */
function addTrusses(outside: Parts) {
  const stick = (from: THREE.Vector3, to: THREE.Vector3, size: number, z: number) => {
    const length = from.distanceTo(to);
    const angle = Math.atan2(to.x - from.x, to.y - from.y);
    outside.add('beam', timber('beam', size, length, size * 0.86, 0.03), {
      at: [(from.x + to.x) / 2, (from.y + to.y) / 2, z],
      turn: [0, 0, -angle],
      tint: DARK,
    });
  };
  for (const z of [-2.9, 0.5, 3.7, FRONT_EDGE + 0.3]) {
    const isPorch = z < FRONT;
    const y = 3.42;
    const half = isPorch ? OUTER : HALF_X + 0.05;
    stick(vec(-half, y, z), vec(half, y, z), 0.27, z);
    stick(vec(0, y, z), vec(0, roofAt(0) - 0.3, z), 0.22, z);
    for (const side of [-1, 1]) {
      stick(vec(side * half, roofAt(half) - 0.12, z), vec(0, roofAt(0) - 0.14, z), 0.2, z);
      stick(vec(side * 0.15, y + 0.2, z), vec(side * 3.4, roofAt(3.4) - 0.2, z), 0.16, z);
      stick(vec(side * 5.6, y + 0.1, z), vec(side * 5.6, roofAt(5.6) - 0.2, z), 0.16, z);
    }
  }
}

function addPorch(outside: Parts) {
  const middle = (FRONT + PORCH_EDGE) / 2;
  const boards = 15;
  const width = (FRONT - PORCH_EDGE) / boards;
  for (let i = 0; i < boards; i++) {
    outside.add('wood', timber('wood', OUTER * 2 + 0.3, 0.06, width - 0.012, 0.008), {
      at: [0, -0.03 + about(0, 0.002), PORCH_EDGE + (i + 0.5) * width],
    });
  }
  // what it stands on
  const skirt = wrap(new THREE.BoxGeometry(OUTER * 2 + 0.1, DEEP, FRONT - PORCH_EDGE - 0.1), 2, 'x');
  outside.add('stone', skirt, { at: [0, -DEEP / 2 - 0.07, middle] });
  const rise = FLOOR_ABOVE_SNOW / STEPS.count;
  for (let i = 1; i < STEPS.count; i++) {
    const height = 1.2;
    outside.add('wood', timber('wood', STEPS.half * 2, height, STEPS.deep + 0.06, 0.015), {
      at: [0, -i * rise - height / 2, PORCH_EDGE - (i - 0.5) * STEPS.deep],
    });
  }

  // posts under the front frame, with braces
  const line = FRONT_EDGE + 0.3;
  for (const side of [-1, 1]) {
    for (const x of [2.05, 5.6, OUTER - 0.05]) {
      outside.add('beam', timber('beam', 0.26, 3.4 + 1.4, 0.26, 0.03), {
        at: [side * x, 1, line],
        tint: DARK,
      });
      for (const lean of x > OUTER - 1 ? [-1] : [-1, 1]) {
        outside.add('beam', timber('beam', 0.13, 0.95, 0.13), {
          at: [side * (x + lean * 0.36), 2.96, line],
          turn: [0, 0, -side * lean * 0.8],
          tint: DARK,
        });
      }
    }
    addRailing(
      outside,
      vec(side * (STEPS.half + 0.1), 0, PORCH_EDGE + 0.02),
      vec(side * (OUTER + 0.05), 0, PORCH_EDGE + 0.02),
    );
    addRailing(
      outside,
      vec(side * (OUTER + 0.05), 0, PORCH_EDGE + 0.05),
      vec(side * (OUTER + 0.05), 0, FRONT),
    );
  }
}

/** Posts, two rails and crosses between them, with snow along the top. */
function addRailing(outside: Parts, from: THREE.Vector3, to: THREE.Vector3) {
  const length = from.distanceTo(to);
  const alongX = Math.abs(to.x - from.x) > 0.5;
  const turn: [number, number, number] = [0, alongX ? 0 : Math.PI / 2, 0];
  const at = (t: number, y: number): [number, number, number] => [
    from.x + (to.x - from.x) * t,
    y,
    from.z + (to.z - from.z) * t,
  ];
  outside.add('wood', timber('wood', length, 0.07, 0.12), { at: at(0.5, 0.95), turn });
  outside.add('wood', timber('wood', length, 0.06, 0.06), { at: at(0.5, 0.16), turn });
  const fields = Math.max(1, Math.round(length / 1.3));
  const wide = length / fields;
  for (let i = 0; i <= fields; i++) {
    outside.add('wood', timber('wood', 0.1, 0.96, 0.1), { at: at(i / fields, 0.46), turn });
    if (i < fields) {
      for (const lean of [-1, 1]) {
        const shape = timber('wood', Math.hypot(wide, 0.74), 0.06, 0.035);
        outside.add('wood', shape.rotateZ(lean * Math.atan2(0.74, wide)), {
          at: at((i + 0.5) / fields, 0.55),
          turn,
        });
      }
    }
  }
  const cap = snowBank(length, 0.13, 0.1);
  outside.add('settledSnow', cap, { at: at(0.5, 0.97), turn });
}

const lumps = makeNoise(77);

/** A soft ridge of snow along x, standing on y = 0. */
export function snowBank(length: number, halfWidth: number, height: number) {
  const steps = Math.max(4, Math.round(length / 0.35));
  const bank = new THREE.PlaneGeometry(length, 2, steps, 10);
  const { position } = bank.attributes;
  const shift = random() * 50;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const across = position.getY(i); // -1 to 1
    const end = Math.min(1, (length / 2 - Math.abs(x)) / Math.min(height, length / 3) + 0.15);
    const round = Math.sqrt(Math.max(0, 1 - across ** 4)) * Math.sqrt(end);
    const bump = 0.78 + 0.35 * lumps(x * 1.1 + shift, across);
    const uneven = 0.92 + 0.5 * lumps(x * 0.8 + shift, across > 0 ? 3 : 8);
    const wide = halfWidth * (0.55 + 0.45 * Math.sqrt(end)) * uneven;
    position.setXYZ(i, x, round * height * bump - 0.01, -across * wide);
  }
  bank.computeVertexNormals();
  return bank;
}

/** The snow on a roof whose ridge runs along z. `top` is the height of the roof this far from the ridge. */
export function roofSnow(size: {
  reach: number;
  front: number;
  back: number;
  top: (x: number) => number;
  thick?: number;
  columns?: number;
  rows?: number;
}) {
  const { reach, front, back, top, thick: most = 0.46, columns = 72, rows = 44 } = size;
  const roof = new THREE.PlaneGeometry(1, 1, columns, rows);
  const { position } = roof.attributes;
  /** 0 at an edge, 1 from half a metre in; steep at first like the side of a loaf */
  const loaf = (d: number) => Math.sqrt(1 - (1 - Math.min(1, Math.max(0, d / 0.5))) ** 2);
  for (let i = 0; i < position.count; i++) {
    // points closer together towards the edges
    const ease = (t: number) => Math.sign(t) * (1 - Math.max(0, 1 - Math.abs(t)) ** 1.6);
    const u = ease(position.getX(i) * 2);
    const v = ease(position.getY(i) * 2);
    const x = u * reach;
    const z = (front + back) / 2 + (v * (back - front)) / 2;
    const d = Math.min(reach - Math.abs(x), z - front, back - z);
    const thick = most * loaf(d) * (1 + 0.2 * lumps(x * 0.35, z * 0.35) + 0.06 * lumps(x * 1.7, z * 1.7));
    const hang = d < 0.02 ? -0.1 : 0;
    // the ridge is worn round by the wind
    position.setXYZ(i, x + Math.sign(x) * 0.05 * loaf(d), top(Math.hypot(x, 0.45)) + thick + hang, z);
  }
  roof.computeVertexNormals();
  // the plane was seen from the front, now it is seen from above
  const { normal } = roof.attributes;
  if (normal.getY(Math.floor(normal.count / 2)) < 0) {
    roof.index!.array.reverse();
    roof.computeVertexNormals();
  }
  return roof;
}

/** Half a metre on the roof that rolls over the edges, icicles below it, and drifts along the walls. */
function addSnow(outside: Parts) {
  const roof = roofSnow({
    reach: OUTER + OVERHANG + 0.12,
    front: FRONT_EDGE - 0.1,
    back: BACK_EDGE + 0.1,
    top: (x) => EAVES + (HALF_X - x + 0.42) * PITCH + 0.1,
  });
  outside.add('settledSnow', roof);

  for (const side of [-1, 1]) {
    const x = side * (OUTER + OVERHANG);
    for (let z = FRONT_EDGE + 0.2; z < BACK_EDGE; z += 0.07 + random() * 0.24) {
      const length = 0.06 + random() ** 2.4 * 0.62;
      const icicle = new THREE.ConeGeometry(0.012 + length * 0.035, length, 6, 1, true).rotateX(Math.PI);
      outside.add('ice', icicle, {
        at: [x + about(0, 0.03), roofAt(OUTER + OVERHANG) - 0.05 - length / 2, z],
      });
    }
    const drift = snowBank(HALF_Z * 2 + 1, 0.9, 0.62);
    outside.add('settledSnow', drift, {
      at: [side * (OUTER + 0.5), -FLOOR_ABOVE_SNOW - 0.12, 0.3],
      turn: [0, Math.PI / 2, 0],
    });
    const corner = snowBank(OUTER - STEPS.half - 0.2, 0.75, 0.42);
    outside.add('settledSnow', corner, {
      at: [side * ((OUTER + STEPS.half) / 2 + 0.2), -FLOOR_ABOVE_SNOW - 0.08, PORCH_EDGE - 0.25],
    });
    // blown in onto the porch
    outside.add('settledSnow', snowBank(5.2, 0.3, 0.07), { at: [side * 5.9, 0, PORCH_EDGE + 0.3] });
  }
  outside.add('settledSnow', snowBank(OUTER * 2 + 1, 0.9, 0.7), {
    at: [0, -FLOOR_ABOVE_SNOW - 0.12, HALF_Z + WALL + 0.5],
  });
}

/** Rough stones up through the roof, an open hearth, and a heavy shelf across it. */
function addFireplace(outside: Parts, inside: Parts) {
  const uneven = (x: number, y: number, z: number) =>
    0.028 * lumps(x * 3.1 + z * 2.3, y * 4.2) + 0.02 * lumps(x * 7 + z * 6 + 9, y * 8.5);
  const masonry = (
    parts: Parts,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    tint = '#fff',
  ) => {
    const [w, h, d] = [x1 - x0, y1 - y0, z1 - z0];
    const steps = (metres: number) => Math.max(1, Math.round(metres / 0.12));
    const block = new THREE.BoxGeometry(w, h, d, steps(w), steps(h), steps(d));
    block.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    parts.add('stone', roughen(wrap(block, 1.7, 'x'), uneven), { tint });
  };
  const { half, front, slab } = HEARTH;
  const back = HALF_Z + 0.1;
  for (const side of [-1, 1]) {
    masonry(inside, side < 0 ? -half : 0.72, side < 0 ? -0.72 : half, 0, 1.36, front, back);
  }
  masonry(inside, -half, half, 1.3, 2.25, front, back);
  masonry(inside, -0.75, 0.75, 0, 0.34, front + 0.02, back);
  masonry(inside, -0.76, 0.76, 0.3, 1.32, front + 0.72, back, '#2a211c'); // sooty
  for (const side of [-1, 1]) {
    masonry(inside, side * 0.74 - 0.04, side * 0.74 + 0.04, 0.3, 1.32, front + 0.12, back, '#4a3a30');
  }
  masonry(inside, -half - 0.1, half + 0.1, -0.05, 0.29, slab, front + 0.05, '#cfc6bd');
  // the breast narrows towards the roof
  for (let i = 0; i < 5; i++) {
    const w = half - 0.1 - i * 0.12;
    masonry(inside, -w, w, 2.2 + i * 0.16, 2.4 + i * 0.16, front + 0.06 + i * 0.05, back);
  }
  masonry(inside, -1.05, 1.05, 2.95, roofAt(0), front + 0.3, back);
  masonry(outside, -0.85, 0.85, roofAt(0) - 0.4, roofAt(0) + 1.5, front + 0.35, back - 0.05);
  outside.add('settledSnow', snowBank(1.7, 0.42, 0.2), { at: [0, roofAt(0) + 1.5, front + 0.68] });
  inside.add('beam', timber('beam', half * 2 + 0.36, 0.2, 0.42, 0.035), {
    at: [0, 1.66, front - 0.08],
    tint: '#f0dcc8',
  });
  for (const side of [-1, 1]) {
    inside.add('beam', timber('beam', 0.16, 0.26, 0.26, 0.03), {
      at: [side * 1.25, 1.44, front - 0.06],
      tint: '#f0dcc8',
    });
  }
}

/** A cable or cord sagging between two points. */
export function hanging(from: THREE.Vector3, to: THREE.Vector3, sag: number, steps = 14) {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const p = from.clone().lerp(to, t);
    p.y -= sag * 4 * t * (1 - t);
    return p;
  });
}

/** Little coloured bulbs on a cord. */
export function addStringLights(parts: Parts, points: THREE.Vector3[], strength: number) {
  const colours = ['#ffb45a', '#ff5a3c', '#ffc22e', '#ff8fa0', '#5fc0ff'];
  points.slice(1).forEach((point, i) => {
    parts.add('cloth', rod(points[i], point, 0.006, 4), { tint: '#15130f' });
    const bulb = new THREE.SphereGeometry(0.026, 8, 6);
    parts.add('glow', bulb, {
      at: [point.x, point.y - 0.045, point.z],
      tint: colours[i % colours.length],
      strength,
    });
  });
}
