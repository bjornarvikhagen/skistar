import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { addStringLights, hanging, snowBank } from './building';
import { TILE } from './materials';
import { about, type Parts, type Placing, random, rod, timber, turned, wrap } from './parts';
import {
  BAR,
  BARRELS,
  CHAIRS,
  COFFEE_TABLE,
  DANCE_FLOOR,
  FRONT,
  HEARTH,
  MAP,
  PORCH_BENCH,
  PORCH_EDGE,
  RACK,
  ROCKER,
  ROOM_SHAPE,
  roofAt,
  SIGN,
  SKI_RACK,
  SOFA,
  SPEAKERS,
  TABLE,
  TABLES,
  WOODPILE,
} from './plan';

const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const pickFrom = <T>(list: T[]) => list[Math.floor(random() * list.length)];

/** Where the mirror ball hangs. */
export const BALL = vec(5.6, 3, -2.9);
/** Lamps over things: where their light comes from, in the order they are hung. */
export const PENDANTS = [
  ...TABLES.flatMap(({ x, z }) => [vec(x, 1.98, z - 1), vec(x, 1.98, z + 1)]),
  ...[1.5, 2.9, 4.3].map((z) => vec(BAR.x, 2.05, z)),
];

type Model =
  | 'Rockingchair_01'
  | 'Ukulele_01'
  | 'book_encyclopedia_set_01'
  | 'boombox'
  | 'brass_pot_01'
  | 'carrot_cake'
  | 'chess_set'
  | 'croissant'
  | 'dartboard'
  | 'food_apple_01'
  | 'hanging_industrial_lamp'
  | 'helmet'
  | 'jacket'
  | 'jug_01'
  | 'metal_jug'
  | 'mid_century_lounge_chair'
  | 'pot_enamel_01'
  | 'standing_chalkboard_01'
  | 'strawberry_chocolate_cake'
  | 'throw_pillows_01'
  | 'wicker_basket_01'
  | 'wine_barrel_01'
  | 'wooden_axe_02'
  | 'wooden_bucket_01'
  | 'wooden_lantern_01'
  | 'wooden_stool_02';

/** Fills the lodge. `outside` stays visible from afar, `inside` doesn't. */
export class Furniture {
  private models = new Map<string, THREE.BufferGeometry>();

  constructor(
    private outside: Parts,
    private inside: Parts,
    gltf: GLTF,
  ) {
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        this.models.set(o.name, (o as THREE.Mesh).geometry);
      }
    });
    for (const table of TABLES) {
      this.table(table.x, table.z);
    }
    this.bar();
    this.lounge();
    this.danceFloor();
    this.gearRack();
    this.walls();
    this.lights();
    this.porch();
  }

  private put(model: Model, placing: Placing, parts = this.inside) {
    const material = model === 'jacket' ? 'cloth' : model === 'helmet' ? 'paint' : 'things';
    parts.add(material, this.models.get(model)!, placing);
  }

  // --- small things ---

  /** A mug of cocoa, sometimes with cream. */
  private mug(x: number, y: number, z: number, parts = this.inside) {
    const tint = pickFrom(['#b5352a', '#e9e2d2', '#2f5d57', '#d9962b', '#31465f', '#e9e2d2']);
    const turn = random() * 6.28;
    const cup = turned(
      [
        [0.001, 0],
        [0.036, 0],
        [0.041, 0.006],
        [0.042, 0.09],
        [0.0405, 0.093],
        [0.038, 0.09],
        [0.037, 0.02],
      ],
      16,
    );
    parts.add('paint', cup, { at: [x, y, z], tint });
    const ear = new THREE.TorusGeometry(0.026, 0.0058, 6, 12, Math.PI * 1.15).rotateZ(-Math.PI * 0.57);
    parts.add('paint', ear, {
      at: [x + Math.cos(turn) * 0.041, y + 0.048, z - Math.sin(turn) * 0.041],
      turn: [0, turn, 0],
      tint,
    });
    const cocoa = new THREE.CircleGeometry(0.038, 14).rotateX(-Math.PI / 2);
    parts.add('paint', cocoa, { at: [x, y + 0.076, z], tint: '#3c1c0e' });
    if (random() < 0.5) {
      const cream = new THREE.SphereGeometry(0.027, 10, 6, 0, 6.29, 0, 1.6);
      parts.add('cloth', cream, { at: [x, y + 0.075, z], scale: [1, 0.8, 1], tint: '#fff6e8' });
    }
  }

  private plate(x: number, y: number, z: number, radius = 0.11) {
    const profile: [number, number][] = [
      [0.001, 0.004],
      [radius * 0.62, 0.004],
      [radius, 0.017],
      [radius * 0.99, 0.012],
      [radius * 0.6, 0],
    ];
    this.inside.add('paint', turned(profile, 24), { at: [x, y, z], tint: '#efe9dc' });
  }

  private candle(x: number, y: number, z: number, height = about(0.12, 0.05), parts = this.inside) {
    const wax = turned([
      [0.026, 0],
      [0.026, height],
      [0.018, height - 0.006],
      [0.001, height - 0.008],
    ]);
    parts.add('cloth', wax, { at: [x, y, z], tint: '#f6e6c4' });
    const flame = new THREE.SphereGeometry(0.009, 8, 8);
    parts.add('glow', flame, {
      at: [x, y + height + 0.018, z],
      scale: [1, 2.3, 1],
      tint: '#ffa03c',
      strength: 9,
    });
  }

  private bottle(x: number, y: number, z: number) {
    const [r, h] = [about(0.036, 0.006), about(0.28, 0.05)];
    const glass = turned(
      [
        [0.001, 0],
        [r, 0],
        [r, h * 0.6],
        [r * 0.8, h * 0.7],
        [0.013, h * 0.8],
        [0.013, h],
        [0.016, h],
        [0.016, h * 1.03],
        [0.001, h * 1.03],
      ],
      12,
    );
    const tint = pickFrom(['#16311c', '#3d1a0b', '#6b3208', '#10222b', '#7d5a1c', '#3f0f12', '#c7bfa8']);
    this.inside.add('paint', glass, { at: [x, y, z], tint });
    // a plain paper label
    if (random() < 0.7) {
      const label = new THREE.CylinderGeometry(r * 1.015, r * 1.015, h * 0.24, 12, 1, true);
      const paper = pickFrom(['#e7dcc0', '#d8c39a', '#b9462f', '#e7dcc0']);
      this.inside.add('cloth', label, { at: [x, y + h * 0.3, z], tint: paper });
    }
  }

  /** A sheepskin of about 0.65 by 0.95 m lying on y = 0, or bent over an edge by `bend`. */
  private sheepskin(
    placing: Placing,
    bend?: (x: number, z: number) => [y: number, z: number],
    parts = this.inside,
  ) {
    const skin = new THREE.CircleGeometry(1, 40, 0, Math.PI * 2);
    const rings = new THREE.RingGeometry(0.001, 1, 40, 9);
    skin.dispose();
    const { position, uv } = rings.attributes;
    const seed = random() * 9;
    for (let i = 0; i < position.count; i++) {
      const [px, py] = [position.getX(i), position.getY(i)];
      const angle = Math.atan2(py, px);
      const r = Math.min(1, Math.hypot(px, py));
      // four stubby legs and a neck
      const outline =
        0.86 + 0.13 * Math.cos(4 * angle + 0.4 * Math.sin(angle)) + 0.03 * Math.sin(angle * 9 + seed);
      const x = Math.cos(angle) * r * outline * 0.36;
      const z = Math.sin(angle) * r * outline * 0.52;
      const thick = 0.035 * Math.sqrt(1 - r ** 6) + 0.006 * Math.sin(x * 40 + seed) * Math.cos(z * 37);
      const [y, along] = bend?.(x, z) ?? [0, z];
      position.setXYZ(i, x, y + thick + 0.004, along);
      uv.setXY(i, x / TILE.fur, z / TILE.fur);
    }
    rings.index!.array.reverse();
    rings.computeVertexNormals();
    parts.add('fur', rings, { tint: pickFrom(['#fffaf0', '#efe2cb', '#e6d2b4']), ...placing });
  }

  // --- the long tables ---

  private table(x: number, z: number) {
    const { inside } = this;
    const { width, length, height, bench, benchWidth, seat } = TABLE;
    for (const [i, side] of [-1, 0, 1].entries()) {
      const plank = timber('pine', width / 3 - 0.004, 0.055, length, 0.012);
      inside.add('pine', plank, {
        at: [x + (side * width) / 3, height - 0.028, z],
        tint: ['#fbeedd', '#f2e0ca', '#fff4e6'][i],
      });
    }
    for (const end of [-1, 1]) {
      const legs = z + end * (length / 2 - 0.55);
      for (const lean of [-1, 1]) {
        const leg = timber('pine', 0.1, 0.83, 0.09).rotateZ(lean * 0.42);
        inside.add('pine', leg, { at: [x + lean * 0.02, 0.35, legs + lean * 0.045], tint: '#e0ccb4' });
      }
      inside.add('pine', timber('pine', width - 0.12, 0.08, 0.07), {
        at: [x, height - 0.09, legs],
        tint: '#e0ccb4',
      });
      for (const side of [-1, 1]) {
        inside.add('pine', timber('pine', 0.26, seat - 0.05, 0.07), {
          at: [x + side * bench, (seat - 0.05) / 2, legs],
          tint: '#e0ccb4',
        });
      }
    }
    inside.add('pine', timber('pine', 0.06, 0.1, length - 1.1), { at: [x, 0.36, z], tint: '#e0ccb4' });
    for (const side of [-1, 1]) {
      inside.add('pine', timber('pine', benchWidth, 0.05, length, 0.012), {
        at: [x + side * bench, seat - 0.025, z],
        tint: '#f2e0ca',
      });
      const along = z + about(0, 1.2);
      this.sheepskin({ at: [x + side * bench, seat, along] }, (_, dz) => [0, dz]);
    }

    // what people left on it
    for (const at of [-1.45, -0.5, 0.45, 1.4]) {
      for (const side of [-1, 1]) {
        if (random() < 0.75) {
          this.mug(x + side * about(0.25, 0.05), height, z + at + about(0.12, 0.08));
        }
        if (random() < 0.4) {
          const plateX = x + side * 0.27;
          this.plate(plateX, height, z + at - 0.13);
          this.put('croissant', {
            at: [plateX, height + 0.005, z + at - 0.13],
            turn: [0, random() * 6, 0],
            scale: 0.8,
          });
        }
      }
    }
    if (x < -5) {
      this.put('strawberry_chocolate_cake', { at: [x, height + 0.01, z - 0.1] });
      this.plate(x, height, z - 0.1, 0.17);
      this.put('wooden_lantern_01', { at: [x, height, z + 1.1], turn: [0, 0.5, 0], scale: 0.85 });
      this.candle(x, height + 0.03, z + 1.1, 0.12);
    } else {
      this.put('chess_set', { at: [x, height, z + 0.5], turn: [0, Math.PI / 2, 0], scale: 0.8 });
      this.put('wicker_basket_01', { at: [x, height, z - 0.95], turn: [0, 0.2, 0], scale: 0.95 });
      for (let i = 0; i < 5; i++) {
        this.put('croissant', {
          at: [x + about(0, 0.08), height + 0.035 + i * 0.012, z - 0.95 + about(0, 0.07)],
          turn: [about(0, 0.4), random() * 6, 0],
        });
      }
      for (const dz of [-0.2, -0.12]) {
        this.candle(x + about(0, 0.05), height, z + dz);
      }
    }
  }

  // --- the bar ---

  private bar() {
    const { inside } = this;
    const middle = (BAR.from + BAR.to) / 2;
    const length = BAR.to - BAR.from;
    const { x, half, height } = BAR;
    const front = wrap(
      new THREE.BoxGeometry(half * 2 - 0.12, height - 0.06, length - 0.08),
      TILE.planks,
      'y',
    );
    inside.add('planks', front, { at: [x + 0.03, (height - 0.06) / 2, middle], tint: '#e6d0b8' });
    inside.add('pine', timber('pine', half * 2 + 0.1, 0.07, length + 0.1, 0.02), {
      at: [x, height - 0.035, middle],
      tint: '#f4e2cc',
    });
    for (const y of [0.1, height - 0.16]) {
      inside.add('beam', timber('beam', 0.05, 0.14, length), {
        at: [x - half + 0.07, y, middle],
        tint: '#d8c4b0',
      });
    }
    for (let i = 0; i <= 4; i++) {
      inside.add('beam', timber('beam', 0.06, height - 0.1, 0.1), {
        at: [x - half + 0.06, height / 2, BAR.from + 0.06 + ((length - 0.12) * i) / 4],
        tint: '#d8c4b0',
      });
    }
    // foot rail
    inside.add(
      'steel',
      rod(vec(x - half - 0.12, 0.2, BAR.from + 0.1), vec(x - half - 0.12, 0.2, BAR.to - 0.1), 0.02, 10),
    );

    // the wall behind it
    const wall = ROOM_SHAPE.x;
    inside.add('planks', wrap(new THREE.BoxGeometry(0.55, 0.9, 4.3), TILE.planks, 'y'), {
      at: [wall - 0.28, 0.45, middle],
      tint: '#e6d0b8',
    });
    inside.add('pine', timber('pine', 0.62, 0.05, 4.4), {
      at: [wall - 0.31, 0.925, middle],
      tint: '#f4e2cc',
    });
    for (const y of [1.32, 1.72, 2.12]) {
      inside.add('pine', timber('pine', 0.26, 0.04, 4.2), { at: [wall - 0.15, y, middle], tint: '#f0dcc4' });
      for (const z of [-2, -0.7, 0.7, 2]) {
        inside.add('beam', timber('beam', 0.05, 0.4, 0.05), {
          at: [wall - 0.05, y - 0.18, middle + z],
          tint: '#d8c4b0',
        });
      }
      for (let z = -2; z < 2; z += 0.09 + random() * 0.05) {
        if (y > 2 ? random() < 0.35 : random() < 0.82) {
          this.bottle(wall - 0.15 + about(0, 0.03), y + 0.02, middle + z);
        }
      }
    }
    for (let i = 0; i < 9; i++) {
      this.mug(wall - 0.14 + about(0, 0.05), 2.14, middle - 1.9 + i * 0.13 + (i > 4 ? 2.3 : 0));
    }
    this.put('boombox', {
      at: [wall - 0.3, 0.95, BAR.from + 0.75],
      turn: [0, -Math.PI / 2 - 0.15, 0],
      scale: 0.85,
    });
    this.put('jug_01', { at: [wall - 0.3, 0.95, 2.35], turn: [0, 2, 0], scale: 1.1 });
    this.put('pot_enamel_01', { at: [wall - 0.32, 0.95, 2.95], turn: [0, 1.7, 0], scale: 1.5 });
    this.put('brass_pot_01', { at: [wall - 0.3, 0.95, 3.6], turn: [0, 0.4, 0] });
    this.put('wooden_bucket_01', { at: [x + 0.25, 1, 5.45], turn: [0, 0.6, 0], scale: 0.7 });
    this.put('wine_barrel_01', { at: [x + 0.3, 0, 5.45], scale: [1.05, 1.14, 1.05] });

    // on the counter
    this.plate(x + 0.02, height, 1.25, 0.16);
    this.put('carrot_cake', { at: [x + 0.02, height + 0.008, 1.25] });
    this.put('wicker_basket_01', { at: [x + 0.05, height, 4.55], turn: [0, 1.4, 0], scale: 0.85 });
    for (let i = 0; i < 9; i++) {
      this.put('food_apple_01', {
        at: [x + 0.05 + about(0, 0.09), height + 0.03 + (i > 5 ? 0.06 : 0), 4.55 + about(0, 0.12)],
        turn: [about(0, 0.5), random() * 6, 0],
        tint: pickFrom(['#ffffff', '#ffd9a0', '#d6ff9a']),
      });
    }
    for (const z of [1.75, 2.2, 3.05, 3.7, 4.1]) {
      this.mug(x + about(-0.1, 0.08), height, z);
    }
    // taps
    const post = turned([
      [0.055, 0],
      [0.05, 0.02],
      [0.028, 0.05],
      [0.028, 0.34],
      [0.001, 0.36],
    ]);
    inside.add('steel', post, { at: [x + 0.12, height, 2.62] });
    inside.add('steel', rod(vec(x + 0.12, height + 0.3, 2.4), vec(x + 0.12, height + 0.3, 2.84), 0.026, 12));
    for (const [i, z] of [2.45, 2.62, 2.79].entries()) {
      inside.add('steel', rod(vec(x + 0.12, height + 0.29, z), vec(x + 0.24, height + 0.2, z), 0.012, 8));
      const handle = turned(
        [
          [0.001, 0],
          [0.012, 0],
          [0.018, 0.12],
          [0.001, 0.14],
        ],
        10,
      );
      inside.add('paint', handle, {
        at: [x + 0.12, height + 0.32, z],
        tint: ['#c9442f', '#e2ab33', '#2f6f63'][i],
      });
    }

    for (const z of BAR.stools) {
      this.put('wooden_stool_02', {
        at: [x - 0.85, 0, z],
        turn: [0, Math.PI / 2 + about(0, 0.15), 0],
        scale: [1.75, 4.05, 1.9],
      });
    }
  }

  // --- around the fire ---

  private lounge() {
    const { inside } = this;
    for (const { x, z, turn } of CHAIRS) {
      this.put('mid_century_lounge_chair', { at: [x, 0, z], turn: [0, turn + Math.PI, 0], scale: 0.95 });
    }
    this.put('Rockingchair_01', { at: [ROCKER.x, 0, ROCKER.z], turn: [0, ROCKER.turn + Math.PI, 0] });

    // a leather sofa looking at the fire
    const { x, z, half, seat } = SOFA;
    const cushion = (w: number, h: number, d: number, at: [number, number, number], tilt = 0) => {
      const soft = new THREE.BoxGeometry(w, h, d, 12, 6, 8);
      const { position } = soft.attributes;
      for (let i = 0; i < position.count; i++) {
        const [a, b, c] = [position.getX(i) / w, position.getY(i) / h, position.getZ(i) / d].map(
          (v) => v * 2,
        );
        const puff = (p: number, q: number) => 1 - 0.13 * Math.max(Math.abs(p), Math.abs(q)) ** 5;
        position.setXYZ(
          i,
          position.getX(i) * puff(b, c),
          position.getY(i) * (0.84 + 0.22 * (1 - a * a) * (1 - c * c)),
          position.getZ(i) * puff(a, b),
        );
      }
      soft.computeVertexNormals();
      inside.add('leather', wrap(soft, TILE.leather, 'x'), { at, turn: [tilt, 0, 0], tint: '#ffffff' });
    };
    cushion(half * 2, 0.26, 0.86, [x, 0.2, z]);
    for (const side of [-1, 1]) {
      cushion(half - 0.16, 0.2, 0.68, [x + side * (half / 2 - 0.08), seat - 0.06, z + 0.09]);
      cushion(half - 0.14, 0.5, 0.2, [x + side * (half / 2 - 0.08), 0.68, z - 0.27], -0.2);
      cushion(0.2, 0.52, 0.86, [x + side * (half - 0.08), 0.38, z]);
      inside.add('beam', timber('beam', 0.07, 0.1, 0.7), {
        at: [x + side * (half - 0.2), 0.05, z],
        tint: '#c4b09c',
      });
    }
    this.put('throw_pillows_01', { at: [x + 0.55, seat + 0.03, z - 0.02], turn: [-0.18, 0, 0], scale: 0.8 });
    // thrown over the back rest
    this.sheepskin({ at: [x - 0.55, 0.93, z - 0.3] }, (_, dz) => {
      const over = Math.abs(dz) - 0.1;
      return over > 0 ? [-over * 0.92, Math.sign(dz) * (0.1 + over * 0.26)] : [0.02 - dz * dz, dz];
    });

    // a slab of wood for a table
    const { x: tableX, z: tableZ } = COFFEE_TABLE;
    inside.add('pine', timber('pine', 1.1, 0.07, 0.62, 0.025), {
      at: [tableX, 0.385, tableZ],
      tint: '#ecd6bc',
    });
    for (const side of [-1, 1]) {
      inside.add('beam', timber('beam', 0.1, 0.35, 0.44), {
        at: [tableX + side * 0.38, 0.175, tableZ],
        tint: '#cdb8a4',
      });
    }
    this.mug(tableX - 0.3, 0.42, tableZ - 0.12);
    this.mug(tableX + 0.2, 0.42, tableZ - 0.17);
    this.plate(tableX + 0.02, 0.42, tableZ + 0.08, 0.13);
    for (const [dx, dz] of [
      [-0.03, 0.06],
      [0.05, 0.1],
    ]) {
      this.put('croissant', {
        at: [tableX + 0.02 + dx, 0.425, tableZ + dz],
        turn: [0, dx * 40, 0],
        scale: 0.85,
      });
    }
    this.candle(tableX + 0.4, 0.42, tableZ + 0.1, 0.1);
    this.candle(tableX + 0.33, 0.42, tableZ + 0.17, 0.06);
    this.sheepskin({ at: [-0.35, 0, 3.72], turn: [0, 1.25, 0], scale: [1.5, 1, 1.5] });
    this.put('Ukulele_01', { at: [2.62, 0.02, 5.72], turn: [0.17, 0.35, 0], scale: 1.25 });

    // logs for the fire, and the fire's own
    this.put('wicker_basket_01', { at: [-1.52, 0.3, 4.62], turn: [0, 0.3, 0], scale: 1.2 });
    for (let i = 0; i < 6; i++) {
      this.log(
        inside,
        vec(-1.52 + about(0, 0.1), 0.38 + i * 0.03, 4.62),
        [0.2, about(0.4, 0.3), Math.PI / 2 + about(0, 0.2)],
        0.36,
        0.045,
      );
    }
    const hearthY = 0.37;
    for (const [dx, dz, turn, y] of [
      [0, 0.05, 0.12, 0],
      [0.02, 0.25, -0.1, 0],
      [-0.05, 0.14, 0.5, 0.1],
      [0.08, 0.17, -0.55, 0.16],
    ]) {
      this.log(
        inside,
        vec(dx, hearthY + 0.05 + y, HEARTH.front + 0.22 + dz),
        [0, turn, Math.PI / 2],
        0.72,
        0.055,
        '#2b1a12',
      );
    }
    for (let i = 0; i < 46; i++) {
      const ember = new THREE.IcosahedronGeometry(about(0.014, 0.007), 0);
      inside.add('glow', ember, {
        at: [about(0, 0.42), hearthY + random() * 0.05, HEARTH.front + 0.36 + about(0, 0.2)],
        turn: [random() * 3, random() * 3, 0],
        tint: pickFrom(['#ff5a14', '#ff3a08', '#8a1c04', '#2a0a02']),
        strength: 3,
      });
    }

    // on the shelf above
    const shelf = 1.77;
    this.put('book_encyclopedia_set_01', { at: [0.72, shelf, 4.93], turn: [0, Math.PI, 0], scale: 0.9 });
    this.candle(-1.55, shelf, 4.9, 0.2);
    this.candle(-1.44, shelf, 4.98, 0.13);
    this.candle(-1.36, shelf, 4.88, 0.08);
    this.candle(1.6, shelf, 4.92, 0.15);
    this.put('jug_01', { at: [-0.85, shelf, 4.94], turn: [0, 2.6, 0] });
    this.skis(inside, vec(-0.42, 2.75, 5.22), 0.62, 0, '#c4452d', '#f2e4c4', 1.55);
    this.skis(inside, vec(0.42, 2.75, 5.19), -0.62, 0, '#c4452d', '#f2e4c4', 1.55);
  }

  /** A split log with pale ends. */
  private log(
    parts: Parts,
    at: THREE.Vector3,
    turn: [number, number, number],
    length: number,
    radius: number,
    tint = '#6d4a33',
  ) {
    const spin = random() * 6;
    const bark = new THREE.CylinderGeometry(radius, radius * 1.05, length, 9, 1, true).rotateY(spin);
    parts.add('beam', bark, { at: [at.x, at.y, at.z], turn, tint });
    const isBurnt = tint !== '#6d4a33';
    for (const end of [-1, 1]) {
      const cut = new THREE.CircleGeometry(radius, 9)
        .rotateX((-end * Math.PI) / 2)
        .translate(0, (end * length) / 2, 0)
        .rotateY(spin);
      parts.add('beam', cut, {
        at: [at.x, at.y, at.z],
        turn,
        tint: isBurnt ? '#2a1a12' : '#ffd9a4',
        strength: isBurnt ? 1 : 1.5,
      });
    }
  }

  // --- music ---

  private danceFloor() {
    const { inside } = this;
    const { x0, x1, z0, z1 } = DANCE_FLOOR;
    const [columns, rows] = [9, 8];
    const [w, d] = [(x1 - x0) / columns, (z1 - z0) / rows];
    for (let i = 0; i < columns * rows; i++) {
      const [column, row] = [i % columns, Math.floor(i / columns)];
      const along = (column + row) % 2 ? 'x' : 'z';
      const tile = wrap(new THREE.BoxGeometry(w - 0.004, 0.02, d - 0.004), TILE.pine, along);
      inside.add('pine', tile, {
        at: [x0 + (column + 0.5) * w, 0.006, z0 + (row + 0.5) * d],
        tint: along === 'x' ? '#fff0dc' : '#b8a28c',
      });
    }
    for (const { x, z, turn } of SPEAKERS) {
      this.speaker(x, 0, z, turn, 1);
      this.speaker(x, 1.02, z, turn, 0.62);
    }
    // the mirror ball
    const ball = new THREE.IcosahedronGeometry(0.21, 3); // every facet on its own
    const { position } = ball.attributes;
    const shades = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i += 3) {
      const shade = random() < 0.12 ? 3 : 0.08 + 0.5 * random() ** 2;
      shades.fill(shade, i * 3, i * 3 + 9);
    }
    ball.setAttribute('color', new THREE.BufferAttribute(shades, 3));
    inside.add('glow', ball, { at: BALL.toArray() });
    inside.add('steel', rod(BALL, vec(BALL.x, roofAt(BALL.x), BALL.z), 0.008));
  }

  private speaker(x: number, y: number, z: number, turn: number, size: number) {
    const { inside } = this;
    const at: [number, number, number] = [x, y, z];
    const local = (shape: THREE.BufferGeometry, tint: string) =>
      inside.add('paint', shape, { at, turn: [0, turn + Math.PI, 0], scale: size, tint });
    const box = timber('beam', 0.52, 1, 0.44, 0.02).translate(0, 0.5, 0);
    inside.add('beam', box, { at, turn: [0, turn, 0], scale: size, tint: '#6e5a4c' });
    const cone = (radius: number, cy: number) => {
      const profile: [number, number][] = [
        [0.001, -0.02],
        [radius * 0.3, -0.005],
        [radius * 0.34, -0.03],
        [radius * 0.84, 0.004],
        [radius * 0.93, 0.012],
        [radius * 1.02, 0.004],
        [radius * 1.12, 0.006],
        [radius * 1.12, -0.02],
      ];
      local(
        turned(profile, 24)
          .rotateX(Math.PI / 2)
          .translate(0, cy, 0.222),
        '#4a4d55',
      );
      const rim = new THREE.TorusGeometry(radius * 1.05, 0.012, 6, 28).translate(0, cy, 0.226);
      inside.add('steel', rim, { at, turn: [0, turn + Math.PI, 0], scale: size });
    };
    cone(0.19, 0.33);
    cone(0.13, 0.7);
    cone(0.045, 0.9);
  }

  // --- gear ---

  /** A pair of skis standing up, tips on top, leaning by `lean` to the side and `back` towards the wall. */
  private skis(
    parts: Parts,
    at: THREE.Vector3,
    lean: number,
    back: number,
    tint: string,
    stripe: string,
    length = 1.72,
  ) {
    for (const side of [-1, 1]) {
      const [across, along] = [2, 24];
      const ski = new THREE.PlaneGeometry(1, 1, across, along);
      const { position } = ski.attributes;
      const shades = new Float32Array(position.count * 3);
      const [a, b] = [new THREE.Color(tint), new THREE.Color(stripe)];
      for (let i = 0; i < position.count; i++) {
        const t = position.getY(i) + 0.5;
        const waist = 0.044 + 0.014 * (2 * t - 1) ** 2;
        const tip = Math.sqrt(Math.max(0, Math.min(1, (1 - t) / 0.07)));
        const curl = Math.max(0, t - 0.86) ** 2 * 6;
        position.setXYZ(i, position.getX(i) * 2 * waist * tip, t * length, curl + 0.012);
        const isStripe = (t > 0.62 && t < 0.7) || (t > 0.18 && t < 0.24) || t > 0.93;
        (isStripe ? b : a).toArray(shades, i * 3);
      }
      ski.setAttribute('color', new THREE.BufferAttribute(shades, 3));
      ski.computeVertexNormals();
      const placing: Placing = { at: [at.x, at.y, at.z], turn: [back, Math.PI, lean] };
      const dx = side * 0.056;
      parts.add('paint', ski.clone().translate(dx, lean && !back ? -length / 2 : 0, 0), placing);
      parts.add('cloth', ski.translate(dx, lean && !back ? -length / 2 : 0, -0.016), {
        ...placing,
        tint: '#554b46',
      });
      const y = length * 0.44 - (lean && !back ? length / 2 : 0);
      for (const [dy, h] of [
        [0, 0.11],
        [0.3, 0.09],
      ]) {
        parts.add('paint', timber('beam', 0.06, h, 0.055, 0.015).translate(dx, y + dy, 0.045), {
          ...placing,
          tint: '#24262a',
        });
      }
    }
  }

  private gearRack() {
    const { inside } = this;
    const { x0, x1 } = RACK;
    const wall = ROOM_SHAPE.z;
    const hooks = x1 - 1.05;
    inside.add('beam', timber('beam', hooks - x0 + 0.2, 0.16, 0.05), {
      at: [(x0 + hooks) / 2, 1.83, wall - 0.03],
      tint: '#d8c4b0',
    });
    inside.add('pine', timber('pine', hooks - x0 + 0.3, 0.04, 0.34), {
      at: [(x0 + hooks) / 2, 2.02, wall - 0.17],
      tint: '#f0dcc4',
    });
    inside.add('pine', timber('pine', hooks - x0 + 0.2, 0.05, 0.36), {
      at: [(x0 + hooks) / 2, 0.42, wall - 0.2],
      tint: '#f0dcc4',
    });
    for (const x of [x0, (x0 + hooks) / 2, hooks]) {
      inside.add('beam', timber('beam', 0.06, 0.4, 0.32), { at: [x, 0.2, wall - 0.2], tint: '#cdb8a4' });
    }
    const jackets = ['#c8452e', '#d8cdb8', '#e0a02a', '#3b5a4b', '#31465f', '#b9643b'];
    jackets.forEach((tint, i) => {
      const x = x0 + 0.3 + (i * (hooks - x0 - 0.6)) / (jackets.length - 1);
      this.put('jacket', { at: [x, 1.8, wall - 0.17], turn: [0, about(0, 0.35), 0], tint });
      inside.add('steel', rod(vec(x, 1.77, wall - 0.17), vec(x, 1.83, wall - 0.05), 0.008));
    });
    ['#d9d5cb', '#2d2f33', '#c8452e', '#e0a02a', '#5d7f8f'].forEach((tint, i) => {
      this.put('helmet', { at: [x0 + 0.35 + i * 0.6, 2.19, wall - 0.18], turn: [0, about(0, 0.7), 0], tint });
    });
    this.put('wicker_basket_01', { at: [x0 + 0.35, 0.445, wall - 0.2], scale: 0.95 });
    this.sheepskin({ at: [x0 + 1.9, 0.44, wall - 0.2], turn: [0, Math.PI / 2, 0], scale: 0.85 });

    // skis in a stand, one pair for every kind
    const from = hooks + 0.28;
    for (const y of [0.24, 1.2]) {
      inside.add('beam', timber('beam', x1 - from + 0.24, 0.08, 0.1), {
        at: [(from + x1) / 2, y, wall - 0.2],
        tint: '#d8c4b0',
      });
    }
    const pairs: [string, string][] = [
      ['#f26a4a', '#ffd23e'],
      ['#2f7f8f', '#f4ead2'],
      ['#22252b', '#e0a02a'],
    ];
    pairs.forEach(([tint, stripe], i) => {
      this.skis(inside, vec(from + 0.12 + i * 0.29, 0, wall - 0.36), 0, 0.12, tint, stripe);
    });
  }

  // --- on the walls ---

  private walls() {
    const { inside } = this;
    // the frame of the map
    const x = -ROOM_SHAPE.x;
    const { z, y, width, height } = MAP;
    for (const side of [-1, 1]) {
      inside.add('beam', timber('beam', 0.07, 0.13, width + 0.26), {
        at: [x + 0.04, y + side * (height / 2 + 0.06), z],
        tint: '#d8b08a',
      });
      inside.add('beam', timber('beam', 0.07, height, 0.13), {
        at: [x + 0.04, y, z + side * (width / 2 + 0.06)],
        tint: '#d8b08a',
      });
    }
    this.put('dartboard', { at: [x + 0.03, 1.475, 0.2], turn: [0, Math.PI / 2, 0] });
    const backing = new THREE.CylinderGeometry(0.34, 0.34, 0.02, 28).rotateZ(Math.PI / 2);
    inside.add('cloth', backing, { at: [x + 0.012, 1.7, 0.2], tint: '#3c2a1e' });
    // old skis above the bar and beside the chimney
    this.skis(inside, vec(3.3, 2.7, 5.95), 1.2, 0, '#7a4a2a', '#c99a62', 2);
    this.skis(inside, vec(3.3, 2.7, 5.9), -1.2, 0, '#7a4a2a', '#c99a62', 2);
    // round tops on the barrels
    for (const [i, at] of BARRELS.entries()) {
      const isOutside = i === BARRELS.length - 1;
      const parts = isOutside ? this.outside : inside;
      this.put(
        'wine_barrel_01',
        { at: [at.x, 0, at.z], turn: [0, i * 2, 0], scale: [0.82, 1.13, 0.82] },
        parts,
      );
      const top = turned(
        [
          [0.001, 0.05],
          [0.37, 0.05],
          [0.385, 0.04],
          [0.385, 0.01],
          [0.37, 0],
          [0.001, 0],
        ],
        32,
      );
      parts.add(isOutside ? 'wood' : 'pine', wrap(top, TILE.pine, 'x'), {
        at: [at.x, 1, at.z],
        tint: '#f0dcc8',
      });
      this.mug(at.x + 0.12, 1.05, at.z - 0.2, parts);
      this.mug(at.x - 0.16, 1.05, at.z + 0.17, parts);
      this.candle(at.x, 1.05, at.z, 0.09, parts);
    }
  }

  private lights() {
    const { inside } = this;
    for (const { x, y, z } of PENDANTS) {
      // the model hangs down 1.34 m from where it is fixed; a cord goes on up to the roof
      const top = y + 1.12;
      this.put('hanging_industrial_lamp', {
        at: [x, top, z],
        turn: [0, random() * 6, 0],
        scale: 0.9,
        tint: '#e8d8d0',
      });
      inside.add('cloth', rod(vec(x, top - 0.05, z), vec(x, roofAt(x), z), 0.007, 5), { tint: '#15130f' });
      const bulb = new THREE.SphereGeometry(0.055, 12, 10);
      inside.add('glow', bulb, { at: [x, y - 0.045, z], tint: '#ffb765', strength: 9 });
    }
    for (const z of [-2.9, 0.5]) {
      for (const side of [-1, 1]) {
        addStringLights(inside, hanging(vec(side * 8.9, 3.25, z), vec(0, 3.25, z), 0.42, 22), 3.4);
      }
    }
    addStringLights(inside, hanging(vec(8.9, 3.25, 0.5), vec(0.1, 4.2, 4.9), 0.5, 26), 3.4);
    addStringLights(inside, hanging(vec(-8.9, 3.25, 0.5), vec(-0.1, 4.2, 4.9), 0.5, 26), 3.4);
  }

  // --- outside ---

  private porch() {
    const { outside } = this;
    const line = PORCH_EDGE - 0.12;
    const posts = [-9.2, -5.6, -2.05, 2.05, 5.6, 9.2];
    posts.slice(1).forEach((x, i) => {
      addStringLights(outside, hanging(vec(posts[i], 3.2, line), vec(x, 3.2, line), 0.22, 11), 4.5);
    });
    // lanterns beside the door
    for (const side of [-1, 1]) {
      const x = side * 1.2;
      outside.add('steel', rod(vec(x, 2.42, FRONT), vec(x, 2.42, FRONT - 0.3), 0.014));
      this.put('wooden_lantern_01', { at: [x, 1.92, FRONT - 0.26], scale: 0.95 }, outside);
      outside.add('glow', new THREE.SphereGeometry(0.035, 10, 8), {
        at: [x, 2.06, FRONT - 0.26],
        tint: '#ffad55',
        strength: 9,
      });
    }

    // firewood
    const { x0, x1, z, height } = WOODPILE;
    let y = 0.09;
    for (let row = 0; y < height; row++) {
      for (let x = x0 + 0.1 + (row % 2) * 0.09; x < x1 - 0.08; x += 0.182) {
        this.log(
          outside,
          vec(x + about(0, 0.012), y, z + about(0, 0.03)),
          [Math.PI / 2 + about(0, 0.05), about(0, 0.07), 0],
          0.46,
          about(0.087, 0.008),
        );
      }
      y += 0.155;
    }
    outside.add('settledSnow', snowBank(x1 - x0, 0.17, 0.06), { at: [(x0 + x1) / 2, y - 0.06, z - 0.08] });
    for (const x of [x0, x1]) {
      outside.add('wood', timber('wood', 0.08, height + 0.25, 0.5), { at: [x, height / 2 + 0.1, z] });
    }
    this.put('wooden_axe_02', { at: [x1 + 0.2, 0.42, z + 0.12], turn: [-0.2, 2.8, 0], scale: 1.45 }, outside);

    // skis left by the guests
    const rack = SKI_RACK;
    for (const railY of [0.55, 1.25]) {
      outside.add('wood', timber('wood', rack.x1 - rack.x0, 0.07, 0.09), {
        at: [(rack.x0 + rack.x1) / 2, railY, rack.z + 0.02],
      });
    }
    for (const x of [rack.x0, rack.x1]) {
      outside.add('wood', timber('wood', 0.09, 1.4, 0.09), { at: [x, 0.7, rack.z + 0.04] });
      outside.add('wood', timber('wood', 0.09, 0.07, 0.6), { at: [x, 0.035, rack.z - 0.05] });
    }
    const colours: [string, string][] = [
      ['#e8553b', '#fff2d8'],
      ['#2d3a4c', '#58b4c9'],
      ['#f2c230', '#30322f'],
      ['#efe8da', '#d9446c'],
      ['#3d7a66', '#f2c230'],
      ['#7f4bb0', '#f7d7e8'],
    ];
    colours.forEach(([tint, stripe], i) => {
      this.skis(
        outside,
        vec(rack.x0 + 0.25 + i * 0.36, 0, rack.z - 0.26),
        about(0, 0.02) || 0.001,
        0.16,
        tint,
        stripe,
        about(1.7, 0.08),
      );
    });

    // a bench in the sun
    const bench = PORCH_BENCH;
    outside.add('wood', timber('wood', bench.half * 2, 0.06, 0.4), { at: [bench.x, 0.42, bench.z] });
    for (const side of [-1, 1]) {
      outside.add('wood', timber('wood', 0.08, 0.4, 0.36), {
        at: [bench.x + side * (bench.half - 0.15), 0.2, bench.z],
      });
    }
    this.sheepskin(
      { at: [bench.x - 0.4, 0.45, bench.z], turn: [0, Math.PI / 2, 0], scale: 0.95 },
      undefined,
      outside,
    );

    this.put(
      'standing_chalkboard_01',
      { at: [SIGN.x, 0, SIGN.z], turn: [0, SIGN.turn, 0], scale: SIGN.scale },
      outside,
    );
    this.put('metal_jug', { at: [-1.75, 0, FRONT - 0.3], scale: 1.9 }, outside);
    this.put('wooden_bucket_01', { at: [2.4, 0, FRONT - 0.32], turn: [0, 0.5, 0], scale: 0.75 }, outside);
  }
}
