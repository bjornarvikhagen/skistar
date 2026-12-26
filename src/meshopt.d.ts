/** three.js includes this library, but its types don't. */
declare module 'three/addons/libs/meshopt_simplifier.module.js' {
  export const MeshoptSimplifier: {
    ready: Promise<void>;
    /** Returns the new index and how far the surface moved, as a share of the size of the shape. */
    simplify(
      index: Uint32Array,
      points: Float32Array,
      numbersPerPoint: number,
      wantedLength: number,
      mostError: number,
    ): [index: Uint32Array, error: number];
    /** The same, but it also tries not to change other numbers of the points, such as normals. */
    simplifyWithAttributes(
      index: Uint32Array,
      points: Float32Array,
      numbersPerPoint: number,
      attributes: Float32Array,
      attributesPerPoint: number,
      weights: number[],
      locked: Uint8Array | null,
      wantedLength: number,
      mostError: number,
      flags?: 'Prune'[],
    ): [index: Uint32Array, error: number];
  };
}
