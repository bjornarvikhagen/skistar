import * as THREE from 'three';
import { patch } from '../../gfx';
import { rng } from '../noise';
import { LENGTH, LODGE } from '../pistes';
import { addBunting } from './bunting';
import { merge } from './merge';
import { makeInstructions } from './signs';
import type { Site } from './site';

const SKI_COLOURS = ['#f4553a', '#ffc22e', '#2f9fd6', '#1c2b3a', '#ff8fa8', '#3f9f7f', '#fff4e0'];

/** What makes the square feel lived in: racks full of skis, benches, and bunting between the lodge and the lift. */
export function addVillage(site: Site) {
  const random = rng(77);
  const skis = SKI_COLOURS.map((color) => patch(new THREE.MeshStandardMaterial({ color, roughness: 0.35 })));
  const put = (made: THREE.Group, x: number, s: number, turn: number, r: number) => {
    const thing = merge(made);
    thing.position.copy(site.spot(x, s));
    thing.rotation.y = turn;
    site.add(thing);
    site.obstacles.push({ x, z: -s, r, top: thing.position.y + 1.5, hitBy: 'Tidied the ski rack' });
  };
  const near = (right: number, ahead: number) => {
    // the lodge's own directions: `ahead` is out of the door
    const [sin, cos] = [Math.sin(LODGE.turn), Math.cos(LODGE.turn)];
    return [LODGE.x + right * cos - ahead * sin, LODGE.s + right * sin + ahead * cos] as const;
  };
  for (const right of [-7.5, 7.5]) {
    const [x, s] = near(right, 14.5);
    put(makeRack(site, skis, random), x, s, LODGE.turn, 1.5);
  }
  const board = makeInstructions(site, false);
  const [boardX, boardS] = near(9.6, 18.5);
  board.position.copy(site.spot(boardX, boardS));
  board.rotation.y = LODGE.turn - 0.25;
  site.add(board);
  site.obstacles.push({ x: boardX, z: -boardS, r: 1.3, top: Infinity, hitBy: 'Read the sign up close' });
  put(makeRack(site, skis, random), -5.5, LENGTH + 77, 0.2, 1.5);
  put(makeBench(site), 22, LENGTH + 88, 0.1, 0.9);
  put(makeBench(site), 30, LENGTH + 90, -0.25, 0.9);
  put(makeBench(site), 30, -30, 0.1, 0.9);
  const [doorX, doorS] = near(-10, 19);
  addBunting(site, site.spot(doorX, doorS, 5), site.spot(17, LENGTH + 82, 5));
}

/** A rail with skis leaning against both sides. */
function makeRack({ wood }: Site, skis: THREE.Material[], random: () => number) {
  const rack = new THREE.Group();
  const add = (shape: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.set(x, y, z);
    rack.add(mesh);
    return mesh;
  };
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(0.1, 1.7, 0.1), wood, side * 1.5, 0.45, 0);
  }
  add(new THREE.BoxGeometry(3.2, 0.09, 0.14), wood, 0, 1.18, 0);
  const ski = skiShape();
  for (const side of [-1, 1]) {
    for (let x = -1.25; x < 1.3; x += 0.36) {
      if (random() < 0.25) {
        continue;
      }
      const material = skis[Math.floor(random() * skis.length)];
      for (const half of [-0.055, 0.055]) {
        const one = add(ski, material, x + half, -0.12, side * 0.42);
        one.rotation.set(-side * 0.27, side < 0 ? Math.PI : 0, (random() - 0.5) * 0.06);
      }
    }
  }
  return rack;
}

/** A ski standing on its tail, its base towards -z. */
function skiShape() {
  const outline = new THREE.Shape();
  outline.moveTo(-0.045, 0);
  outline.lineTo(-0.036, 0.8);
  outline.lineTo(-0.05, 1.55);
  outline.quadraticCurveTo(-0.045, 1.72, 0, 1.75);
  outline.quadraticCurveTo(0.045, 1.72, 0.05, 1.55);
  outline.lineTo(0.036, 0.8);
  outline.lineTo(0.045, 0);
  const ski = new THREE.ExtrudeGeometry(outline, { depth: 0.014, bevelEnabled: false, curveSegments: 4 });
  const { position } = ski.attributes;
  for (let i = 0; i < position.count; i++) {
    const over = Math.max(0, position.getY(i) - 1.45);
    position.setZ(i, position.getZ(i) + over * over * 1.3); // the tip curves up
  }
  ski.computeVertexNormals();
  return ski;
}

/** A plank on two logs, with snow left on one end. */
function makeBench({ wood, settledSnow }: Site) {
  const bench = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.09, 0.42), wood);
  seat.position.y = 0.46;
  bench.add(seat);
  for (const side of [-1, 1]) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.62, 12), wood);
    log.position.set(side * 0.68, 0.14, 0);
    bench.add(log);
  }
  const snow = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 8).scale(1.5, 0.28, 0.8), settledSnow);
  snow.position.set(0.55, 0.51, 0);
  bench.add(snow);
  return bench;
}
