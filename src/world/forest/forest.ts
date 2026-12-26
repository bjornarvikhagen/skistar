import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { smooth } from '../../math';
import { rng } from '../noise';
import type { Terrain } from '../terrain';
import type { Track } from '../track';
import { makeFarTrees } from './far';
import { NearTrees } from './near';
import { bucketBy, bucketOf, KINDS, type Tree } from './tree';

/** metres of track per bucket, for finding trees quickly */
const BUCKET = 20;
/** one tree at most in every square of this size */
const SPACING = 4.6;

export class Forest {
  readonly group = new THREE.Group();
  private near: NearTrees;
  private buckets: Map<number, Tree[]>;
  private frame = 0;

  constructor(track: Track, terrain: Terrain, gltf: GLTF, toSun: THREE.Vector3) {
    const trees = plant(track);
    for (const tree of trees) {
      terrain.shade(tree.x, -tree.z, tree.height, tree.height * 0.17, toSun);
    }
    this.buckets = bucketBy(trees, BUCKET);
    this.near = new NearTrees(gltf, KINDS.length);
    this.group.add(this.near.group, makeFarTrees(trees));
  }

  private *treesNear(z: number, buckets: number) {
    const middle = bucketOf(z, BUCKET);
    for (let i = middle - buckets; i <= middle + buckets; i++) {
      yield* this.buckets.get(i) ?? [];
    }
  }

  /** Visits the trees along the skier's line, for collisions and close shaves. */
  around(z: number, visit: (tree: Tree, radius: number) => void) {
    for (const tree of this.treesNear(z, 1)) {
      visit(tree, KINDS[tree.kind].trunk * tree.scale);
    }
  }

  update(cam: THREE.Vector3) {
    if (this.frame++ % 3 === 0) {
      this.near.show(this.treesNear(cam.z, 3), cam);
    }
  }

  dispose() {
    this.group.traverse((object) => {
      const mesh = object as THREE.InstancedMesh;
      if (!mesh.isMesh) {
        return;
      }
      if (!mesh.isInstancedMesh) {
        mesh.geometry.dispose(); // instanced ones share theirs with the loaded models
      }
      (mesh.material as THREE.Material).dispose();
    });
  }
}

/** Woods in stands with clearings between them, never on the piste. */
function plant(track: Track) {
  const { def } = track;
  const random = rng(def.seed + 99);
  const trees: Tree[] = [];
  for (let row = track.from + 6; row < def.length + 330; row += SPACING) {
    for (let column = -128; column < 128; column += SPACING) {
      const s = row + random() * SPACING;
      const across = column + random() * SPACING;
      const chance = random();
      const size = random();
      const turn = random() * Math.PI * 2;
      const scale = 0.78 + random() * 0.45;
      const fromEdge = Math.abs(across) - track.half(s);
      if (fromEdge < 3.2 || chance > density(track, s, across, fromEdge)) {
        continue;
      }
      const x = track.centre(s) + across;
      const kind = size < 0.24 ? 3 : size < 0.55 ? 2 : size < 0.82 ? 1 : 0;
      trees.push({
        x,
        y: track.ground(x, s) - 0.35,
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
function density({ def }: Track, s: number, across: number, fromEdge: number) {
  const stand =
    0.5 +
    0.5 * Math.sin(s / 47 + def.seed) * Math.cos(s / 83 + (across < 0 ? 2 : 0)) +
    0.35 * Math.sin(across / 19 + s / 31);
  let chance =
    def.forest * smooth(0.12, 0.75, stand + def.forest * 0.3) * (0.24 + 0.5 * smooth(5, 26, fromEdge));
  const atStart = s > -40 && s < 14;
  const atFinish = s > def.length - 40 && s < def.length + 120;
  if (atStart) {
    chance *= 0.25;
  }
  if (atFinish) {
    chance *= smooth(8, 26, fromEdge) * 0.8;
  }
  return chance;
}
