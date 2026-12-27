import * as THREE from 'three';
import { snowBank } from '../lodge/building';
import { type Parts, type Placing, pickFrom, random, rod, timber } from '../lodge/parts';

/*
 * Parked cars and the ski bus, made of nobody's brand. A car's own directions: the nose is at -z, x is to its right,
 * and y goes up from the ground, in metres.
 */

/** One slice across a body: where along the car, half its width, and its lower and upper edge. */
type Slice = [z: number, half: number, low: number, high: number];

/** A skin over slices with rounded corners; `lean` makes the top narrower than the bottom. */
function skin(slices: Slice[], lean = 0, corner = 5) {
  const around = 36;
  const position: number[] = [];
  const index: number[] = [];
  for (const [z, half, low, high] of slices) {
    for (let i = 0; i < around; i++) {
      const angle = (i / around) * Math.PI * 2;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const round = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / corner);
      const up = round(s) * 0.5 + 0.5;
      position.push(round(c) * half * (1 - lean * up), low + (high - low) * up, z);
    }
  }
  const last = slices.length - 1;
  for (let j = 0; j < last; j++) {
    for (let i = 0; i < around; i++) {
      const [a, b] = [j * around + i, j * around + ((i + 1) % around)];
      index.push(a, b, a + around, b, b + around, a + around);
    }
  }
  for (const [j, flip] of [
    [0, true],
    [last, false],
  ] as const) {
    const [z, , low, high] = slices[j];
    const middle = position.length / 3;
    position.push(0, (low + high) / 2, z);
    for (let i = 0; i < around; i++) {
      const [a, b] = [j * around + i, j * around + ((i + 1) % around)];
      index.push(...(flip ? [middle, b, a] : [middle, a, b]));
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return shape;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const RUBBER = '#141416';
const TRIM = '#1a1c1f';
const CHROME = '#aab0b6';

function addWheel(parts: Parts, x: number, z: number, radius: number, arch: number) {
  const out = Math.sign(x);
  const side: Placing['turn'] = [0, 0, Math.PI / 2];
  // the dark of the wheel arch, only above the sill
  const dark = new THREE.CircleGeometry(arch, 28, -0.32, Math.PI + 0.64).rotateY((out * Math.PI) / 2);
  parts.add('paint', dark, { at: [x + out * 0.012, radius, z], tint: '#08090a' });
  parts.add('paint', new THREE.CylinderGeometry(radius, radius, 0.2, 30), {
    at: [x - out * 0.075, radius, z],
    turn: side,
    tint: RUBBER,
  });
  parts.add('paint', new THREE.TorusGeometry(radius - 0.045, 0.05, 8, 30).rotateY(Math.PI / 2), {
    at: [x + out * 0.005, radius, z],
    tint: RUBBER,
  });
  parts.add('paint', new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, 0.02, 24), {
    at: [x + out * 0.02, radius, z],
    turn: side,
    tint: '#3b3f44',
  });
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 + 0.3;
    const [cos, sin] = [Math.cos(angle) * radius * 0.6, Math.sin(angle) * radius * 0.6];
    parts.add('paint', rod(v(0, 0, 0), v(0, sin, cos), 0.032, 6), {
      at: [x + out * 0.035, radius, z],
      tint: CHROME,
    });
  }
  parts.add('paint', new THREE.TorusGeometry(radius * 0.64, 0.018, 6, 26).rotateY(Math.PI / 2), {
    at: [x + out * 0.032, radius, z],
    tint: CHROME,
  });
}

const PAINTS = [
  '#8d9499',
  '#1d2226',
  '#e4e6e6',
  '#7c1f1c',
  '#27405c',
  '#4b5a4a',
  '#b9bcbd',
  '#33363a',
  '#c9c2b2',
  '#8a4a22',
];
const LOADS = ['none', 'box', 'skis', 'skis', 'none'] as const;

/** A station wagon. `snowed` 0 to 1 is how long it has been standing here. */
function addCar(parts: Parts, tall: number, snowed: number) {
  const tint = pickFrom(PAINTS);
  const load = pickFrom([...LOADS]);
  const roof = 1.47 + tall;
  const belt = 0.96 + tall * 0.55;
  parts.add(
    'lacquer',
    skin([
      [-2.29, 0.62, 0.4, 0.62],
      [-2.25, 0.77, 0.31, 0.7],
      [-2.1, 0.88, 0.25, 0.77 + tall * 0.3],
      [-1.7, 0.915, 0.22, 0.85 + tall * 0.4],
      [-1.0, 0.925, 0.21, belt - 0.03],
      [0, 0.925, 0.21, belt],
      [1.2, 0.92, 0.21, belt + 0.02],
      [1.9, 0.905, 0.23, belt + 0.03],
      [2.17, 0.86, 0.29, belt],
      [2.27, 0.76, 0.4, belt - 0.08],
    ]),
    { tint },
  );
  // the windows are one dark shape, and the roof and the pillars lie on it
  const cabin: Slice[] = [
    [-1.12, 0.8, belt - 0.12, belt - 0.02],
    [-0.4, 0.83, belt - 0.12, roof - 0.13],
    [-0.12, 0.835, belt - 0.12, roof - 0.045],
    [0.5, 0.835, belt - 0.12, roof - 0.02],
    [1.5, 0.82, belt - 0.12, roof - 0.055],
    [1.86, 0.8, belt - 0.12, roof - 0.13],
    [2.19, 0.76, belt - 0.12, belt + 0.02],
  ];
  parts.add('pane', skin(cabin, 0.2));
  parts.add(
    'lacquer',
    skin(
      [
        [-0.38, 0.6, roof - 0.15, roof - 0.12],
        [-0.1, 0.675, roof - 0.12, roof - 0.03],
        [0.5, 0.69, roof - 0.1, roof],
        [1.5, 0.68, roof - 0.12, roof - 0.035],
        [1.93, 0.63, roof - 0.17, roof - 0.11],
      ],
      0.06,
      3.4,
    ),
    { tint },
  );
  for (const side of [-1, 1]) {
    const pillar = (z0: number, z1: number, thick: number, colour = tint, top = roof - 0.12) =>
      parts.add('lacquer', rod(v(side * 0.83, belt - 0.05, z0), v(side * 0.672, top, z1), thick, 6), {
        tint: colour,
      });
    pillar(-1.05, -0.36, 0.034);
    pillar(0.28, 0.32, 0.036, TRIM);
    pillar(1.18, 1.12, 0.04, TRIM);
    pillar(2.1, 1.84, 0.055);
    // gaps around the doors, handles, the sill and the mirror
    for (const z of [-0.86, 0.3, 1.3]) {
      parts.add('paint', new THREE.BoxGeometry(0.008, belt - 0.4, 0.009), {
        at: [side * 0.921, belt / 2 + 0.17, z],
        tint: '#0b0c0d',
      });
    }
    for (const z of [0.06, 1.05]) {
      parts.add('paint', timber('beam', 0.03, 0.028, 0.19), {
        at: [side * 0.93, belt - 0.16, z],
        tint: TRIM,
      });
    }
    parts.add('paint', timber('beam', 0.05, 0.1, 2.5, 0.02), { at: [side * 0.905, 0.25, 0.02], tint: TRIM });
    parts.add('lacquer', new THREE.SphereGeometry(0.1, 12, 8), {
      at: [side * 1.0, belt + 0.06, -0.72],
      scale: [1, 0.72, 0.6],
      tint,
    });
    addWheel(parts, side * 0.905, -1.42, 0.335, 0.4);
    addWheel(parts, side * 0.9, 1.36, 0.335, 0.4);
    // lights
    const lamp = new THREE.SphereGeometry(0.13, 14, 8);
    parts.add('paint', lamp, {
      at: [side * 0.66, 0.66 + tall * 0.2, -2.15],
      scale: [1.35, 0.5, 0.75],
      tint: '#dfe6ea',
    });
    parts.add('paint', lamp, {
      at: [side * 0.77, belt - 0.13, 2.17],
      scale: [0.6, 1.25, 0.65],
      tint: '#9c1216',
    });
    parts.add('beam', rod(v(side * 0.62, roof + 0.03, -0.1), v(side * 0.6, roof, 1.55), 0.016, 6), {
      tint: TRIM,
    });
  }
  parts.add('paint', timber('beam', 0.95, 0.13, 0.06, 0.03), { at: [0, 0.6, -2.27], tint: '#101113' });
  parts.add('paint', timber('beam', 1.5, 0.15, 0.1, 0.04), { at: [0, 0.37, -2.23], tint: TRIM });
  parts.add('paint', timber('beam', 1.52, 0.17, 0.1, 0.04), { at: [0, 0.38, 2.21], tint: TRIM });
  for (const z of [-2.315, 2.292]) {
    parts.add('paint', timber('beam', 0.52, 0.11, 0.012), {
      at: [0, z < 0 ? 0.45 : 0.66, z],
      tint: '#eceeee',
    });
  }
  if (load === 'box') {
    const box: Slice[] = [
      [-0.55, 0.2, roof + 0.1, roof + 0.2],
      [-0.35, 0.36, roof + 0.08, roof + 0.36],
      [0.6, 0.4, roof + 0.08, roof + 0.44],
      [1.5, 0.37, roof + 0.08, roof + 0.4],
      [1.62, 0.3, roof + 0.1, roof + 0.33],
    ];
    parts.add('paint', skin(box, 0.12), { tint: '#202326' });
  } else if (load === 'skis') {
    for (const z of [0.1, 1.15]) {
      parts.add('paint', timber('beam', 1.3, 0.035, 0.06), { at: [0, roof + 0.07, z], tint: TRIM });
    }
    for (let i = 0; i < 4; i++) {
      const ski = new THREE.BoxGeometry(0.085, 0.02, 1.72, 1, 1, 14);
      const { position } = ski.attributes;
      for (let k = 0; k < position.count; k++) {
        const tip = Math.max(0, -position.getZ(k) - 0.62);
        position.setY(k, position.getY(k) + tip * tip * 2.4);
      }
      ski.computeVertexNormals();
      parts.add('paint', ski, {
        at: [-0.42 + i * 0.24, roof + 0.1, 0.55],
        tint: pickFrom(['#e8553b', '#2f9fd6', '#f2c230', '#efe8da']),
      });
    }
  }
  // snow on the roof, the bonnet and in front of the windscreen
  if (snowed > 0.25) {
    const deep = 0.05 + snowed * 0.17;
    if (load === 'none') {
      parts.add('settledSnow', snowBank(1.95, 0.7, deep * 1.25), {
        at: [0, roof - 0.055, 0.72],
        turn: [0, Math.PI / 2, 0],
      });
    } else if (load === 'box') {
      parts.add('settledSnow', snowBank(1.8, 0.33, deep), {
        at: [0, roof + 0.4, 0.6],
        turn: [0, Math.PI / 2, 0],
      });
    }
    parts.add('settledSnow', snowBank(1.5, 0.45, deep * 0.8), {
      at: [0, belt - 0.115, -1.45],
      turn: [0.13, 0, 0],
    });
  }
}

const RED = '#b5352a';
const CREAM = '#efe6d3';

/** The bus that brings people up from the valley. Its door is on the right, at the front. */
export function addBus(parts: Parts) {
  const [half, long] = [1.24, 5.4];
  const body = (low: number, high: number, wide: number, tint: string) =>
    parts.add(
      'lacquer',
      skin(
        [
          [-long, wide - 0.14, low + 0.05, high - 0.1],
          [-long + 0.12, wide - 0.03, low, high - 0.02],
          [-long + 0.5, wide, low, high],
          [long - 0.4, wide, low, high],
          [long - 0.08, wide - 0.04, low, high - 0.03],
          [long, wide - 0.14, low + 0.05, high - 0.1],
        ],
        0,
        9,
      ),
      { tint },
    );
  body(0.34, 1.4, half, RED);
  body(1.32, 3.02, half - 0.015, CREAM);
  body(0.3, 0.52, half + 0.01, TRIM);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const z = -3.35 + i * 1.55;
      parts.add('pane', timber('beam', 0.03, 1.02, 1.4, 0.012), { at: [side * (half - 0.005), 2.02, z] });
    }
    for (const z of [-3.6, 3.2]) {
      addWheel(parts, side * (half - 0.01), z, 0.48, 0.58);
    }
    parts.add('paint', new THREE.SphereGeometry(0.13, 14, 8), {
      at: [side * 0.88, 0.82, -long - 0.005],
      scale: [1.2, 0.85, 0.35],
      tint: '#e4eaee',
    });
    parts.add('paint', timber('beam', 0.14, 0.42, 0.05), { at: [side * 1.02, 1.0, long], tint: '#9c1216' });
    parts.add('paint', rod(v(side * 1.15, 2.7, -long + 0.2), v(side * 1.42, 2.45, -long - 0.18), 0.02, 6), {
      tint: TRIM,
    });
    parts.add('paint', timber('beam', 0.2, 0.36, 0.09, 0.03), {
      at: [side * 1.44, 2.25, -long - 0.18],
      tint: TRIM,
    });
  }
  parts.add('pane', timber('beam', 2.1, 1.15, 0.05), { at: [0, 1.98, -long + 0.012] });
  parts.add('pane', timber('beam', 1.9, 0.8, 0.05), { at: [0, 2.1, long - 0.005] });
  parts.add('pane', timber('beam', 0.05, 2.2, 1.05), { at: [half, 1.6, -4.62] });
  parts.add('paint', new THREE.BoxGeometry(0.012, 2.2, 0.03), { at: [half + 0.03, 1.6, -4.62], tint: TRIM });
  // where it goes, in lights
  parts.add('paint', timber('beam', 1.7, 0.27, 0.05), { at: [0, 2.77, -long - 0.012], tint: '#0c0d0e' });
  for (let i = 0; i < 17; i++) {
    const high = [0.12, 0.06, 0.12, 0.09][i % 4];
    parts.add('glow', new THREE.BoxGeometry(0.045, high, 0.01), {
      at: [-0.66 + i * 0.082, 2.77, -long - 0.04],
      tint: '#ffab3d',
      strength: 1.7,
    });
  }
  parts.add('paint', timber('beam', 2.2, 0.2, 0.12, 0.05), { at: [0, 0.45, -long - 0.02], tint: TRIM });
  // a rack for skis on the back
  for (const y of [1.0, 1.75]) {
    parts.add('paint', timber('beam', 1.5, 0.05, 0.22), { at: [0, y, long + 0.13], tint: TRIM });
  }
  parts.add('settledSnow', snowBank(10.2, 1.12, 0.2), { at: [0, 2.96, 0], turn: [0, Math.PI / 2, 0] });
}

/** One of the parked cars, each a little different. */
export function addParked(parts: Parts) {
  addCar(parts, pickFrom([0, 0, 0.06, 0.17]), random());
}
