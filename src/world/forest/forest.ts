import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { smooth } from '../../math';
import { BOUNDS, type Mountain } from '../mountain';
import { rng } from '../noise';
import { LENGTH, SEED, SUMMIT, VILLAGE } from '../pistes';
import type { Terrain } from '../terrain';
import { makeFarTrees } from './far';
import { NearTrees } from './near';
import { FAR_FROM, groupTrees, KINDS, keyOf, type Tree } from './tree';

/** size in metres of the squares used for finding trees quickly */
const SQUARE = 20;
/** one tree at most in every square of this size */
const SPACING = 4.8;
/** metres without trees on each side of the lift */
const LIFT_CUT = 8;

/** A place that has to stay open, such as the ground around the lodge. */
export interface Clearing {
  x: number;
  s: number;
  radius: number;
}

export class Forest {
  readonly group = new THREE.Group();
  private near: NearTrees;
  private squares: Map<number, Tree[]>;
  private frame = 0;

  constructor(
    mountain: Mountain,
    terrain: Terrain,
    gltf: GLTF,
    clearings: Clearing[],
    planted: { x: number; s: number; height: number }[] = [],
  ) {
    const trees = plant(mountain, clearings);
    for (const { x, s, height } of planted) {
      const scale = height / KINDS[0].height;
      trees.push({ x, y: mountain.ground(x, s) - 0.1, z: -s, turn: 1, scale, kind: 0, height });
    }
    for (const tree of trees) {
      terrain.addShade(tree.x, -tree.z, tree.height, tree.height * 0.17);
    }
    this.squares = groupTrees(trees, SQUARE);
    this.near = new NearTrees(gltf, KINDS.length);
    this.group.add(this.near.group, makeFarTrees(trees));
  }

  private *treesNear(x: number, z: number, reach: number) {
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dz = -reach; dz <= reach; dz++) {
        yield* this.squares.get(keyOf(x + dx * SQUARE, z + dz * SQUARE, SQUARE)) ?? [];
      }
    }
  }

  /** Visits the trees around a skier, for collisions and close shaves. */
  around(x: number, z: number, visit: (tree: Tree, radius: number) => void) {
    for (const tree of this.treesNear(x, z, 1)) {
      visit(tree, KINDS[tree.kind].trunk * tree.scale);
    }
  }

  update(cam: THREE.Vector3) {
    if (this.frame++ % 3 === 0) {
      this.near.show(this.treesNear(cam.x, cam.z, Math.ceil(FAR_FROM / SQUARE)), cam);
    }
  }
}

/** Woods in stands with clearings between them, never on groomed snow. */
function plant(mountain: Mountain, clearings: Clearing[]) {
  const random = rng(SEED + 99);
  const trees: Tree[] = [];
  for (let row = BOUNDS.top + 6; row < LENGTH + 330; row += SPACING) {
    for (let column = BOUNDS.left + 4; column < BOUNDS.right - 8; column += SPACING) {
      const s = row + random() * SPACING;
      const x = column + random() * SPACING;
      const chance = random();
      const size = random();
      const turn = random() * Math.PI * 2;
      const scale = 0.78 + random() * 0.45;
      const fromEdge = mountain.edgeAt(x, s);
      if (
        fromEdge < 3.2 ||
        fromEdge > 125 ||
        mountain.fromLift(x, s) < LIFT_CUT ||
        clearings.some((open) => Math.hypot(open.x - x, open.s - s) < open.radius) ||
        chance > density(mountain, x, s, fromEdge)
      ) {
        continue;
      }
      const kind = size < 0.24 ? 3 : size < 0.55 ? 2 : size < 0.82 ? 1 : 0;
      trees.push({
        x,
        y: mountain.ground(x, s) - 0.35,
        z: -s,
        turn,
        scale,
        kind,
        height: KINDS[kind].height * scale,
      });
    }
  }
  return trees;
}

/** The chance that a tree stands here. */
function density(mountain: Mountain, x: number, s: number, fromEdge: number) {
  const { forest, seed } = mountain.nearest(x, s).def;
  const stand =
    0.5 + 0.5 * Math.sin(s / 47 + seed) * Math.cos(s / 83 + x / 60) + 0.35 * Math.sin(x / 19 + s / 31);
  let chance = forest * smooth(0.12, 0.75, stand + forest * 0.3) * (0.24 + 0.4 * smooth(5, 26, fromEdge));
  // bare around the summit, open around the village
  const fromTop = s - SUMMIT.to;
  chance *= smooth(-10, 230, fromTop) * 0.85 + 0.03;
  if (s > VILLAGE.from - 20) {
    chance *= smooth(8, 26, fromEdge) * 0.8;
  }
  return chance;
}
