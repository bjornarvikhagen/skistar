import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { snowBank } from '../lodge/building';
import { about, timber } from '../lodge/parts';
import { Things } from '../lodge/things';
import { LENGTH } from '../pistes';
import { Boards } from './boards';
import { type Builder, WARM } from './builder';
import { addStall, STALL } from './stalls';
import { BENCHES, LANTERNS, PARKING, STALLS, STRINGS, TABLES, type Trade } from './streets';

const IRON = '#1d2025';
/** how high the strings of bulbs hang on the lanterns */
const HOOK = 4.45;

/** A stall as the people around it see it, in the world. */
export interface Stall {
  sells: Trade;
  /** the middle of the counter */
  counter: THREE.Vector3;
  /** where the seller stands, and the way they look; customers look the other way */
  behind: THREE.Vector3;
  yaw: number;
  /** a place on the snow in front, to the right and further out */
  front(right: number, out: number): THREE.Vector3;
}

/** The market, the lanterns, and places to sit. */
export function addStreets(build: Builder, gltf: GLTF): Stall[] {
  const { parts, site, lamps } = build;
  addLanterns(build);
  addSeats(build);
  const things = new Things(parts, gltf);
  return STALLS.map((def) => {
    const { x, s, turn, sells } = def;
    build.moveTo(x, s, turn);
    addStall(parts, things, def);
    site.obstacles.push({ x, z: -s, r: 1.55, top: Infinity, hitBy: 'Straight into the waffles' });
    site.shade(x, s, 3, 1.4);
    lamps.add(x - Math.sin(turn) * 1.6, s + Math.cos(turn) * 1.6, 7, WARM, 3);
    const frame = parts.origin.clone();
    const place = (right: number, up: number, z: number) =>
      new THREE.Vector3(right, up, z).applyMatrix4(frame);
    return {
      sells,
      counter: place(0, STALL.counter + 0.35, -STALL.depth / 2),
      behind: place(0.15, 0, 0.2),
      yaw: -turn,
      front(right: number, out: number) {
        const at = place(right, 0, -STALL.depth / 2 - out);
        return at.setY(site.mountain.ground(at.x, -at.z));
      },
    };
  });
}

/** Iron lanterns along the streets, with strings of bulbs from one to the next. */
function addLanterns(build: Builder) {
  const { parts, site, lamps } = build;
  for (const { x, s } of LANTERNS) {
    build.moveTo(x, s, 0);
    const iron = (shape: THREE.BufferGeometry, y: number) =>
      parts.add('paint', shape, { at: [0, y, 0], tint: IRON });
    iron(new THREE.CylinderGeometry(0.045, 0.07, 3.1, 10), 1.4);
    iron(new THREE.CylinderGeometry(0.13, 0.15, 0.25, 10), 0.1);
    iron(new THREE.ConeGeometry(0.24, 0.2, 6), 3.4);
    iron(new THREE.CylinderGeometry(0.018, 0.022, 1.05, 6), 3.95);
    parts.add('glow', new THREE.CylinderGeometry(0.13, 0.09, 0.32, 6), {
      at: [0, 3.14, 0],
      tint: '#ffb45e',
      strength: 2.6,
    });
    parts.add('settledSnow', snowBank(0.4, 0.17, 0.1), { at: [0, 3.42, 0] });
    site.obstacles.push({ x, z: -s, r: 0.22, top: Infinity, hitBy: 'Met a lantern' });
    lamps.add(x, s, 10, WARM, 3);
  }
  for (const [a, b] of STRINGS.map((pair) => pair.map((i) => LANTERNS[i]))) {
    build.bulbs(site.spot(a.x, a.s, HOOK), site.spot(b.x, b.s, HOOK), 0.8);
  }
}

/** Benches along the street, and tables in front of the bakery. */
function addSeats(build: Builder) {
  const { parts, site } = build;
  for (const { x, s, yaw } of BENCHES) {
    build.moveTo(x, s, -yaw);
    parts.add('wood', timber('wood', 1.8, 0.06, 0.2), { at: [0, 0.43, -0.12] });
    parts.add('wood', timber('wood', 1.8, 0.06, 0.2), { at: [0, 0.43, 0.11] });
    parts.add('wood', timber('wood', 1.8, 0.16, 0.05), { at: [0, 0.74, 0.27], turn: [0.16, 0, 0] });
    for (const side of [-1, 1]) {
      const at = (y: number, z: number): [number, number, number] => [side * 0.72, y, z];
      parts.add('paint', timber('beam', 0.06, 0.7, 0.06), { at: at(0.08, -0.18), tint: IRON });
      parts.add('paint', timber('beam', 0.06, 1.1, 0.06), {
        at: at(0.3, 0.23),
        turn: [0.12, 0, 0],
        tint: IRON,
      });
      parts.add('paint', timber('beam', 0.06, 0.05, 0.44), { at: at(0.38, 0.02), tint: IRON });
    }
    parts.add('settledSnow', snowBank(0.75, 0.17, 0.1), { at: [side(x) * 0.5, 0.455, 0] });
    site.obstacles.push({ x, z: -s, r: 0.45, top: site.spot(x, s).y + 0.8, hitBy: 'Took a seat' });
  }
  for (const { x, s, turn } of TABLES) {
    build.moveTo(x, s, turn);
    parts.add('wood', new THREE.CylinderGeometry(0.42, 0.42, 0.045, 28), {
      at: [0, 0.74, 0],
      tint: '#e2c7a4',
    });
    parts.add('paint', new THREE.CylinderGeometry(0.035, 0.035, 0.8, 10), { at: [0, 0.36, 0], tint: IRON });
    parts.add('paint', new THREE.CylinderGeometry(0.24, 0.26, 0.04, 20), { at: [0, 0.03, 0], tint: IRON });
    for (const right of [-0.92, 0.92]) {
      parts.add('wood', new THREE.CylinderGeometry(0.19, 0.19, 0.05, 20), { at: [right, 0.43, 0] });
      for (let i = 0; i < 3; i++) {
        const angle = (i / 3) * Math.PI * 2;
        const leg = new THREE.CylinderGeometry(0.018, 0.018, 0.5, 6);
        parts.add('paint', leg, {
          at: [right + Math.sin(angle) * 0.14, 0.18, Math.cos(angle) * 0.14],
          tint: IRON,
        });
      }
    }
    // a parasol over it, striped like the awning of the bakery
    parts.add('beam', new THREE.CylinderGeometry(0.025, 0.025, 1.9, 8), { at: [0, 1.65, 0] });
    for (let i = 0; i < 8; i++) {
      const slice = new THREE.ConeGeometry(1.35, 0.42, 1, 1, true, (i / 8) * Math.PI * 2, Math.PI / 4);
      parts.add('cloth', slice, { at: [0, 2.5, 0], tint: i % 2 ? '#f6ecdc' : '#c8452f' });
    }
    parts.add('settledSnow', new THREE.SphereGeometry(0.5, 16, 8, 0, 7, 0, 1.2), {
      at: [0, 2.5, 0],
      scale: [1.3, 0.48, 1.3],
    });
    site.obstacles.push({ x, z: -s, r: 0.42, top: Infinity, hitBy: 'Crashed a coffee break' });
    site.shade(x, s, 2.5, 1.2);
  }
}
/** Which end of a bench still has snow on it. */
const side = (x: number) => (Math.sin(x * 9) > 0 ? 1 : -1);

const NAMES: Record<Trade, string> = {
  waffles: 'Waffles',
  cocoa: 'Hot cocoa',
  head: 'Hats',
  mask: 'Scarves',
  lens: 'Goggles',
  gloves: 'Gloves',
};
const SHOPS = { bakery: 'Bakery', workshop: 'Ski workshop', bunks: 'Bunkhouse' };

/** What the stalls and houses are called, and which way everything is. */
export function addSigns(build: Builder) {
  const { parts, site } = build;
  const boards = new Boards();
  const board = (text: string, width: number, x: number, y: number, z: number, turn = 0) => {
    const at = new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z).premultiply(parts.origin);
    parts.add('wood', timber('wood', width + 0.06, width * 0.1875 + 0.06, 0.04), {
      at: [x + Math.sin(turn) * 0.026, y, z + Math.cos(turn) * 0.026],
      turn: [0, turn, 0],
    });
    boards.add(text, at, width);
  };
  for (const { sells, x, s, turn } of STALLS) {
    build.moveTo(x, s, turn);
    board(NAMES[sells], 1.5, 0, 0.55, -STALL.depth / 2 - 0.075);
  }
  for (const plan of site.mountain.cabins) {
    const name = SHOPS[plan.kind as keyof typeof SHOPS];
    if (name) {
      build.moveTo(plan.x, plan.s, plan.turn, plan.y - plan.ground);
      board(
        name,
        plan.kind === 'workshop' ? 2 : 1.7,
        0,
        plan.kind === 'bakery' ? 3.42 : 3.25,
        -plan.outer.z - 0.09,
      );
    }
  }
  // a post where the streets meet
  const posts: { x: number; m: number; arrows: [text: string, turn: number][] }[] = [
    {
      x: 6.2,
      m: 103.6,
      arrows: [
        ['↑ Lift', 0.1],
        ['Lodge →', 0.35],
        ['← Bakery', -0.25],
      ],
    },
    {
      x: 46.5,
      m: 100.6,
      arrows: [
        ['Parking ↓', 0.5],
        ['← Village', -0.2],
        ['Lift →', 0.25],
      ],
    },
  ];
  for (const { x, m, arrows } of posts) {
    build.moveTo(x, LENGTH + m, 0);
    parts.add('beam', timber('beam', 0.11, 3, 0.11), { at: [0, 1.25, 0] });
    arrows.forEach(([text, turn], i) => {
      board(text, 1.25, 0, 2.45 - i * 0.33, -0.09, turn);
    });
    parts.add('settledSnow', snowBank(0.3, 0.12, 0.08), { at: [0, 2.74, 0] });
    site.obstacles.push({ x, z: -LENGTH - m, r: 0.25, top: Infinity, hitBy: 'Asked for directions' });
  }
  build.moveTo(PARKING.left + 0.6, LENGTH + PARKING.from + 0.4, Math.PI / 4 + about(0, 0.01));
  parts.add('paint', new THREE.CylinderGeometry(0.035, 0.035, 2.9, 8), {
    at: [0, 1.2, 0.06],
    tint: '#9aa1a7',
  });
  board('P', 0.9, 0, 2.4, 0);
  site.group.add(boards.build());
}
