export interface Tree {
  x: number;
  y: number;
  z: number;
  /** which way it faces, in radians */
  turn: number;
  scale: number;
  /** index into `KINDS` */
  kind: number;
  /** metres, with the scale */
  height: number;
}

/** From the biggest to the smallest, in the order of the models in `trees.glb` and the rows of `trees_far.webp`. */
export const KINDS = [
  { height: 13, trunk: 0.34 },
  { height: 10, trunk: 0.3 },
  { height: 8, trunk: 0.26 },
  { height: 4.6, trunk: 0.2 },
];

/** Metres from the camera: real branches up to the first, flat pictures from the second, a blend in between. */
export const NEAR_UNTIL = 24;
export const FAR_FROM = 33;

/** Which square of a map with squares this big a place is in. */
export const keyOf = (x: number, z: number, size: number) =>
  Math.floor(-z / size) * 4096 + Math.floor(x / size) + 2048;

export function groupTrees(trees: Tree[], size: number) {
  const groups = new Map<number, Tree[]>();
  for (const tree of trees) {
    const key = keyOf(tree.x, tree.z, size);
    const group = groups.get(key);
    if (group) {
      group.push(tree);
    } else {
      groups.set(key, [tree]);
    }
  }
  return groups;
}
