import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Lamp } from '../lodge/light';
import { GLOW } from '../lodge/light';
import { about, type Parts, rod, timber, turned, wrap } from '../lodge/parts';
import { pickFrom, Things } from '../lodge/things';
import { BED, type CabinPlan, COUNTER, SEAT, TABLE } from './plan';

const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const IRON = '#1d1c1e';
const PALE = '#f2e0ca';
const LEGS = '#dcc6ac';

/** Everything in one cabin. The places come from its plan; this decides what they look like. */
export class Furnishing extends Things {
  readonly lamps: Lamp[] = [];

  constructor(
    inside: Parts,
    gltf: GLTF,
    private cabin: CabinPlan,
  ) {
    super(inside, gltf);
    const { stove, tables, stools, benches, beds, counters, rocker } = cabin.layout;
    this.stove(stove.x, stove.z);
    for (const { x, z, halfX, halfZ } of tables) {
      this.table(x, z, halfX, halfZ);
      this.lamp(x, z);
    }
    for (const { x, z, halfX, halfZ } of counters) {
      this.counter(x, z, halfX, halfZ);
    }
    for (const { x, z } of stools) {
      this.stool(x, z);
    }
    for (const { x, z, length } of benches) {
      inside.add('pine', timber('pine', 0.42, 0.06, length), { at: [x, SEAT - 0.03, z], tint: PALE });
      for (const end of [-1, 1]) {
        const leg = timber('pine', 0.36, SEAT - 0.06, 0.07);
        inside.add('pine', leg, { at: [x, SEAT / 2 - 0.03, z + end * (length / 2 - 0.2)], tint: LEGS });
      }
      this.sheepskin({ at: [x, SEAT, z + 0.5] }, (_, dz) => [0, dz]);
    }
    for (const { x, z, bunk } of beds) {
      this.bed(x, z, bunk);
    }
    if (rocker) {
      this.put('Rockingchair_01', { at: [rocker.x, 0, rocker.z], turn: [0, rocker.turn + Math.PI, 0] });
    }
    this[cabin.kind]();
    // a lantern under the roof, for the corners
    this.put('wooden_lantern_01', { at: [0, cabin.walls - 0.42, -cabin.depth * 0.34], scale: 0.95 });
    this.candle(0, cabin.walls - 0.38, -cabin.depth * 0.34, 0.1);
    this.lamps.push({ at: [0, cabin.walls - 0.3, -cabin.depth * 0.2], colour: '#ffcb90', power: 7 });
  }

  // --- what more than one has ---

  /** An iron stove with a fire behind its window, on a stone slab. */
  private stove(x: number, z: number) {
    const { inside, cabin } = this;
    // the fire looks into the room
    const turn: [number, number, number] = [0, Math.abs(x) < 0.5 ? 0 : (x > 0 ? 1 : -1) * 0.45, 0];
    const at: [number, number, number] = [x, 0, z];
    const add = (name: 'paint' | 'glow' | 'steel', shape: THREE.BufferGeometry, tint: string, strength = 1) =>
      inside.add(name, shape, { at, turn, tint, strength });
    const slab = wrap(new THREE.BoxGeometry(1.06, 0.06, 1.06), 1.4, 'x');
    inside.add('stone', slab, { at: [x, 0.03, z] });
    add('paint', timber('beam', 0.56, 0.62, 0.46, 0.03).translate(0, 0.55, 0), IRON);
    add('paint', timber('beam', 0.64, 0.05, 0.54, 0.015).translate(0, 0.88, 0), IRON);
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        add('paint', timber('beam', 0.05, 0.22, 0.05).translate(side * 0.23, 0.14, end * 0.18), IRON);
      }
      add('paint', timber('beam', 0.04, 0.4, 0.03).translate(side * 0.2, 0.55, -0.24), '#2c2a2c');
      add('paint', timber('beam', 0.44, 0.04, 0.03).translate(0, 0.55 + side * 0.18, -0.24), '#2c2a2c');
    }
    add(
      'glow',
      new THREE.PlaneGeometry(0.38, 0.33).rotateY(Math.PI).translate(0, 0.55, -0.236),
      '#ff7a2a',
      2.4,
    );
    for (const [lean, height, dx] of [
      [0.5, 0.05, -0.06],
      [-0.4, 0.09, 0.05],
    ]) {
      const log = new THREE.CylinderGeometry(0.035, 0.035, 0.3, 7).rotateZ(Math.PI / 2 + lean * 0.4);
      add('paint', log.translate(dx, 0.4 + height, -0.25), '#170d08');
    }
    const handle = rod(vec(0.24, 0.48, -0.28), vec(0.24, 0.62, -0.28), 0.01, 8);
    add('steel', handle, '#fff');
    const top = cabin.roofAt(x) + 0.1;
    inside.add('paint', new THREE.CylinderGeometry(0.075, 0.075, top - 0.9, 16), {
      at: [x, (top + 0.9) / 2, z],
      tint: IRON,
    });
    this.put('pot_enamel_01', { at: [x - 0.1, 0.905, z - 0.03], turn: [0, 0.6, 0], scale: 1.2 });
    const [sin, cos] = [Math.sin(turn[1]), Math.cos(turn[1])];
    this.lamps.unshift({ at: [x - sin * 0.45, 0.6, z - cos * 0.45], colour: '#ff9a52', power: 6 });
  }

  /** A lamp on a cord over a table. */
  private lamp(x: number, z: number, y = 1.95) {
    const { inside, cabin } = this;
    // the model hangs down from where it is fixed
    const top = y + 0.87;
    this.put('hanging_industrial_lamp', { at: [x, top, z], scale: 0.7, tint: '#e8d8d0' });
    const cord = rod(vec(x, top - 0.05, z), vec(x, cabin.roofAt(x), z), 0.006, 5);
    inside.add('cloth', cord, { tint: '#15130f' });
    const bulb = new THREE.SphereGeometry(0.042, 12, 8);
    inside.add('glow', bulb, { at: [x, y - 0.035, z], tint: '#ffb765', strength: 9 });
    this.lamps.push({ at: [x, y - 0.05, z], colour: GLOW, power: 10, shade: true });
  }

  private table(x: number, z: number, halfX: number, halfZ: number) {
    const { inside } = this;
    const boards = Math.max(2, Math.round((halfX * 2) / 0.24));
    for (let i = 0; i < boards; i++) {
      const wide = (halfX * 2) / boards;
      inside.add('pine', timber('pine', wide - 0.004, 0.05, halfZ * 2), {
        at: [x - halfX + (i + 0.5) * wide, TABLE - 0.025, z],
        tint: i % 2 ? '#fbeedd' : PALE,
      });
    }
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        inside.add('pine', timber('pine', 0.07, TABLE - 0.05, 0.07), {
          at: [x + side * (halfX - 0.07), (TABLE - 0.05) / 2, z + end * (halfZ - 0.08)],
          tint: LEGS,
        });
      }
    }
    this.mug(x - halfX * 0.45, TABLE, z + halfZ * 0.3);
  }

  private stool(x: number, z: number) {
    this.put('wooden_stool_02', { at: [x, 0, z], turn: [0, about(0, 1), 0], scale: [1.75, 2.46, 1.9] });
  }

  /** A mattress, a quilt that is folded back, and a pillow; the second one is over the first. */
  private bed(x: number, z: number, bunk: boolean) {
    const { inside } = this;
    const { halfX, halfZ } = BED;
    const wall = Math.sign(x);
    const cover = pickFrom(['#b5352a', '#31465f', '#3f6a5a', '#c98a2e']);
    for (const [level, y] of (bunk ? [0.36, 1.38] : [0.36]).entries()) {
      for (const side of [-1, 1]) {
        inside.add('pine', timber('pine', 0.045, 0.2, halfZ * 2), {
          at: [x + side * (halfX - 0.02), y - 0.04, z],
          tint: PALE,
        });
        inside.add('pine', timber('pine', halfX * 2, 0.2, 0.045), {
          at: [x, y - 0.04, z + side * (halfZ - 0.02)],
          tint: PALE,
        });
      }
      const soft = (w: number, h: number, d: number, dy: number, dz: number, tint: string, round = 0.05) =>
        inside.add('cloth', timber('beam', w, h, d, round), { at: [x, y + dy, z + dz], tint });
      soft(halfX * 2 - 0.1, 0.16, halfZ * 2 - 0.1, 0.02, 0, '#efe8da');
      soft(halfX * 2 - 0.04, 0.12, halfZ * 1.3, 0.09, -0.3, level ? '#c98a2e' : cover);
      soft(halfX * 2 - 0.05, 0.13, 0.22, 0.1, 0.44, '#f4efe4');
      soft(0.62, 0.13, 0.36, 0.14, halfZ - 0.28, '#f7f2e8', 0.06);
    }
    if (bunk) {
      for (const side of [-1, 1]) {
        for (const end of [-1, 1]) {
          inside.add('pine', timber('pine', 0.08, BED.bunk, 0.08), {
            at: [x + side * (halfX - 0.03), BED.bunk / 2, z + end * (halfZ - 0.03)],
            tint: LEGS,
          });
        }
      }
      // the ladder, and a rail against rolling out
      const face = x - wall * halfX;
      for (const dz of [-0.75, -0.4]) {
        inside.add('pine', timber('pine', 0.05, 1.55, 0.05), { at: [face, 0.78, z + dz], tint: PALE });
      }
      for (let i = 1; i < 5; i++) {
        inside.add('pine', timber('pine', 0.04, 0.04, 0.36), { at: [face, i * 0.3, z - 0.575], tint: PALE });
      }
      inside.add('pine', timber('pine', 0.03, 0.11, 1.2), { at: [face, 1.66, z + 0.35], tint: PALE });
    } else {
      for (const end of [-1, 1]) {
        const board = timber('pine', halfX * 2, end > 0 ? 0.95 : 0.6, 0.05);
        const height = end > 0 ? 0.47 : 0.3;
        inside.add('pine', board, { at: [x, height, z + end * (halfZ - 0.02)], tint: LEGS });
      }
    }
  }

  /** A counter or a workbench: boards all round and a thick top. */
  private counter(x: number, z: number, halfX: number, halfZ: number) {
    const { inside } = this;
    const body = wrap(new THREE.BoxGeometry(halfX * 2 - 0.1, COUNTER - 0.06, halfZ * 2 - 0.1), 2.1, 'y');
    inside.add('planks', body, { at: [x, (COUNTER - 0.06) / 2, z], tint: '#e6d0b8' });
    inside.add('pine', timber('pine', halfX * 2, 0.06, halfZ * 2, 0.02), {
      at: [x, COUNTER - 0.03, z],
      tint: '#f4e2cc',
    });
  }

  /** A board on the back wall, `x` to the right of its middle. Things stand on `y`. */
  private shelf(x: number, y: number, length: number) {
    const { inside, cabin } = this;
    const z = cabin.inner.z;
    inside.add('pine', timber('pine', length, 0.035, 0.26), { at: [x, y - 0.018, z - 0.13], tint: PALE });
    for (const side of [-1, 1]) {
      const under = timber('beam', 0.04, 0.16, 0.2);
      inside.add('beam', under, { at: [x + side * (length / 2 - 0.15), y - 0.11, z - 0.1], tint: LEGS });
    }
    return z - 0.13;
  }

  /** Hooks with jackets on the wall beside the door. */
  private jackets(tints: string[]) {
    const { inside, cabin } = this;
    const [x, z] = [cabin.inner.x, 0.35];
    const length = tints.length * 0.42;
    inside.add('beam', timber('beam', 0.05, 0.14, length + 0.1), { at: [x - 0.03, 1.8, z], tint: LEGS });
    tints.forEach((tint, i) => {
      const along = z - length / 2 + (i + 0.5) * 0.42;
      this.put('jacket', { at: [x - 0.17, 1.77, along], turn: [0, Math.PI / 2 + about(0, 0.2), 0], tint });
    });
  }

  /** A woven rug with stripes. */
  private rug(x: number, z: number, width: number, depth: number, colours: string[]) {
    const { inside } = this;
    const stripes = 9;
    for (let i = 0; i < stripes; i++) {
      const wide = depth / stripes;
      const stripe = new THREE.BoxGeometry(width, 0.012, wide);
      inside.add('cloth', stripe, {
        at: [x, 0.008, z - depth / 2 + (i + 0.5) * wide],
        tint: colours[i % colours.length],
      });
    }
  }

  /** A framed picture of mountains on a side wall. */
  private picture(side: -1 | 1, z: number, sky: string) {
    const { inside, cabin } = this;
    const x = side * (cabin.inner.x - 0.02);
    const turn: [number, number, number] = [0, (-side * Math.PI) / 2, 0];
    inside.add('beam', timber('beam', 0.72, 0.54, 0.035), { at: [x, 1.6, z], turn, tint: LEGS });
    const inFront = x - side * 0.02;
    inside.add('cloth', new THREE.PlaneGeometry(0.6, 0.42), { at: [inFront, 1.6, z], turn, tint: sky });
    const peak = (dx: number, w: number, h: number) =>
      new THREE.ShapeGeometry(
        new THREE.Shape([
          new THREE.Vector2(dx - w, -0.21),
          new THREE.Vector2(dx + w, -0.21),
          new THREE.Vector2(dx, h),
        ]),
      );
    const layers: [THREE.BufferGeometry, string][] = [
      [peak(0.08, 0.2, 0.12), '#e8eef4'],
      [peak(-0.1, 0.18, 0.03), '#6f8ea6'],
      [peak(0.12, 0.17, -0.06), '#2f4a5e'],
    ];
    layers.forEach(([shape, tint], i) => {
      inside.add('cloth', shape, { at: [inFront - side * (0.003 + i * 0.003), 1.6, z], turn, tint });
    });
  }

  // --- one for each kind ---

  protected home() {
    const { x, z } = this.cabin.inner;
    this.rug(-0.1, 0.3, 2.1, 1.5, ['#a8402f', '#e6d3b0', '#a8402f', '#33506a']);
    const table = this.cabin.layout.tables[0];
    this.put('chess_set', { at: [table.x, TABLE, table.z + 0.15], turn: [0, 0.2, 0], scale: 0.7 });
    this.put('wicker_basket_01', { at: [table.x, TABLE, table.z - 0.45], scale: 0.7 });
    for (let i = 0; i < 3; i++) {
      this.put('food_apple_01', {
        at: [table.x + about(0, 0.07), TABLE + 0.05, table.z - 0.45 + about(0, 0.05)],
      });
    }
    this.jackets(['#c8452e', '#3b5a4b']);
    const back = this.shelf(-x * 0.55, 1.95, 1.5);
    this.put('book_encyclopedia_set_01', {
      at: [-x * 0.55 - 0.3, 1.95, back],
      turn: [0, Math.PI, 0],
      scale: 0.85,
    });
    this.put('jug_01', { at: [-x * 0.55 + 0.45, 1.95, back] });
    this.picture(-1, z * 0.45, '#e9b48c');
    this.put('Ukulele_01', { at: [x - 0.12, 0.02, 1.35], turn: [0.17, -Math.PI / 2, 0], scale: 1.2 });
    this.put('wicker_basket_01', { at: [x - 1.35, 0, z - 0.4], scale: 1.2 });
  }

  protected bakery() {
    const { x, z } = this.cabin.inner;
    const [counter] = this.cabin.layout.counters;
    const top = COUNTER;
    this.plate(counter.x - 1.3, top, counter.z, 0.17);
    this.put('strawberry_chocolate_cake', { at: [counter.x - 1.3, top + 0.01, counter.z] });
    this.plate(counter.x - 0.75, top, counter.z, 0.16);
    this.put('carrot_cake', { at: [counter.x - 0.75, top + 0.008, counter.z] });
    for (const [i, dx] of [0.1, 0.65].entries()) {
      this.put('wicker_basket_01', {
        at: [counter.x + dx, top, counter.z],
        turn: [0, 0.3 + i, 0],
        scale: 0.95,
      });
      for (let k = 0; k < 6; k++) {
        this.put('croissant', {
          at: [counter.x + dx + about(0, 0.09), top + 0.035 + k * 0.012, counter.z + about(0, 0.07)],
          turn: [about(0, 0.4), k * 1.7, 0],
        });
      }
    }
    // loaves and buns behind the counter
    for (const [row, y] of [1.95, 2.35].entries()) {
      const back = this.shelf(-x * 0.6, y, 1.9);
      for (let i = 0; i < 5; i++) {
        const long = (i + row) % 2 === 0;
        const loaf = new THREE.SphereGeometry(0.1, 14, 9);
        this.inside.add('cloth', loaf, {
          at: [-x * 0.6 - 0.72 + i * 0.36, y + 0.05, back],
          scale: long ? [1.45, 0.75, 0.8] : [0.95, 0.75, 0.95],
          tint: pickFrom(['#b9743a', '#a55f2b', '#cf9250', '#8a4c22']),
        });
      }
    }
    const [table] = this.cabin.layout.tables;
    this.plate(table.x + 0.1, TABLE, table.z - 0.1);
    this.put('croissant', { at: [table.x + 0.1, TABLE + 0.005, table.z - 0.1], scale: 0.8 });
    this.lamp(counter.x - 0.6, counter.z, 2);
    this.lamp(counter.x + 0.9, counter.z, 2);
    this.put('jug_01', { at: [counter.x + 1.2, top, counter.z], scale: 1.1 });
    this.put('wooden_bucket_01', { at: [-x + 0.35, 0, z - 0.4], scale: 0.8 });
    this.picture(-1, -0.1, '#8fb4cc');
  }

  protected workshop() {
    const { inside } = this;
    const { x, z } = this.cabin.inner;
    const [bench] = this.cabin.layout.counters;
    // a pair being waxed, on two blocks
    for (const dz of [-0.55, 0.55]) {
      inside.add('beam', timber('beam', 0.26, 0.09, 0.08), {
        at: [bench.x - 0.05, COUNTER + 0.045, bench.z + dz],
        tint: '#c8452e',
      });
    }
    for (const side of [-1, 1]) {
      const ski = timber('beam', 0.1, 0.018, 1.7, 0.008);
      inside.add('paint', ski, {
        at: [bench.x - 0.05 + side * 0.065, COUNTER + 0.1, bench.z],
        tint: side < 0 ? '#2f7f8f' : '#f4ead2',
      });
    }
    ['#f2b632', '#c8452e', '#3f7f6a', '#d8dce0'].forEach((tint, i) => {
      const block = timber('beam', 0.09, 0.05, 0.13, 0.012);
      inside.add('paint', block, { at: [bench.x + 0.24, COUNTER + 0.025, bench.z - 1.1 + i * 0.17], tint });
    });
    // skis for sale along the back wall
    const pairs: [string, string][] = [
      ['#f26a4a', '#ffd23e'],
      ['#22252b', '#e0a02a'],
      ['#2f7f8f', '#f4ead2'],
      ['#e9e2d2', '#c8452e'],
      ['#3b5a4b', '#f2b632'],
      ['#31465f', '#f26a4a'],
    ];
    const from = 0.95;
    for (const y of [0.24, 1.2]) {
      const bar = timber('beam', x - from + 0.1, 0.08, 0.1);
      inside.add('beam', bar, { at: [(from + x) / 2, y, z - 0.18], tint: LEGS });
    }
    pairs.forEach(([tint, stripe], i) => {
      this.skis(
        inside,
        vec(from + 0.15 + i * 0.36, 0, z - 0.34),
        0,
        0.12,
        tint,
        stripe,
        1.6 + (i % 3) * 0.08,
      );
    });
    // helmets over them
    const back = this.shelf((from + x) / 2, 2.2, x - from);
    ['#d9d5cb', '#c8452e', '#2d2f33', '#e0a02a', '#5d7f8f'].forEach((tint, i) => {
      this.put('helmet', { at: [from + 0.3 + i * 0.44, 2.37, back], turn: [0, about(0, 0.6), 0], tint });
    });
    // tools over the bench
    inside.add('planks', timber('planks', 0.03, 0.6, 1.5), { at: [x - 0.02, 1.75, 0.9], tint: '#c89a72' });
    for (let i = 0; i < 6; i++) {
      const at = 0.3 + i * 0.23;
      inside.add('steel', timber('beam', 0.02, 0.26 - (i % 3) * 0.05, 0.03), { at: [x - 0.05, 1.82, at] });
      inside.add('paint', timber('beam', 0.035, 0.12, 0.04, 0.012), {
        at: [x - 0.05, 1.64, at],
        tint: i % 2 ? '#c8452e' : '#e0a02a',
      });
    }
    this.lamp(bench.x - 0.1, bench.z, 1.95);
    this.lamp(-0.6, 1.2, 2.1);
    this.rug(-0.5, -0.2, 1.6, 2.2, ['#31465f', '#d8c39a']);
    this.put('boombox', {
      at: [bench.x + 0.12, COUNTER, bench.z + 1.05],
      turn: [0, -Math.PI / 2, 0],
      scale: 0.8,
    });
    this.put('wooden_axe_02', { at: [-x + 0.18, 0.42, 1.2], turn: [-0.2, 1.4, 0], scale: 1.3 });
    this.picture(-1, 0.6, '#f0c987');
  }

  protected bunks() {
    const { x } = this.cabin.inner;
    this.rug(0, 0.2, 2, 1.7, ['#33506a', '#e6d3b0', '#3f6a5a', '#e6d3b0']);
    this.jackets(['#e0a02a', '#31465f']);
    const [table] = this.cabin.layout.tables;
    this.put('boombox', { at: [table.x + 0.05, TABLE, table.z - 0.4], turn: [0, -1.2, 0], scale: 0.75 });
    this.mug(table.x + 0.15, TABLE, table.z + 0.1);
    this.plate(table.x - 0.1, TABLE, table.z - 0.05);
    this.put('croissant', { at: [table.x - 0.1, TABLE + 0.005, table.z - 0.05], scale: 0.8 });
    this.picture(-1, 0.4, '#d98f7a');
    this.skis(this.inside, vec(-x + 0.3, 0, -0.1), 0, 0.1, '#c8452e', '#f4ead2');
  }

  protected hut() {
    const { x } = this.cabin.inner;
    const [table] = this.cabin.layout.tables;
    this.candle(table.x, TABLE, table.z - 0.35);
    this.put('metal_jug', { at: [table.x + 0.08, TABLE, table.z + 0.4], scale: 1 });
    this.mug(table.x + 0.12, TABLE, table.z - 0.1);
    this.put('wooden_axe_02', { at: [x - 0.12, 0.42, 0.55], turn: [-0.2, -1.4, 0], scale: 1.3 });
    for (let row = 0; row < 4; row++) {
      for (let i = 0; i < 5; i++) {
        const log = new THREE.CylinderGeometry(0.065, 0.065, 0.34, 7).rotateZ(Math.PI / 2);
        this.inside.add('beam', log, {
          at: [x - 0.2, 0.07 + row * 0.12, 0.35 + (i + (row % 2) / 2) * 0.14 - 0.35],
          tint: pickFrom(['#fff1dc', '#f0d3ac', '#d9b48c']),
        });
      }
    }
    const back = this.shelf(-x * 0.62, 1.95, 1.3);
    this.put('jug_01', { at: [-x * 0.62 - 0.3, 1.95, back] });
    this.put('brass_pot_01', { at: [-x * 0.62 + 0.25, 1.95, back], turn: [0, 0.4, 0], scale: 0.8 });
    this.picture(-1, 0.9, '#9fc0d4');
    const cup = turned(
      [
        [0.001, 0],
        [0.05, 0],
        [0.055, 0.1],
      ],
      12,
    );
    this.inside.add('paint', cup, { at: [-x * 0.62, 1.95, back], tint: '#c8452f' });
  }
}
