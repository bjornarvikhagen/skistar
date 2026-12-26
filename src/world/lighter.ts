import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

/** Wait for this before calling `lighter`. */
export const lighterReady = MeshoptSimplifier.ready;

const made = new WeakMap<THREE.BufferGeometry, Map<number, THREE.BufferGeometry>>();

/** The same shape with about `share` of its triangles, for things far away. It uses the same points, so it costs little memory. */
export function lighter(geometry: THREE.BufferGeometry, share: number) {
  const known = made.get(geometry) ?? new Map<number, THREE.BufferGeometry>();
  made.set(geometry, known);
  const ready = known.get(share);
  if (ready) {
    return ready;
  }
  const { position } = geometry.attributes;
  const points = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    points.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3);
  }
  const index = Uint32Array.from(geometry.index!.array);
  const wanted = Math.floor((index.length * share) / 3) * 3;
  const [fewer] = MeshoptSimplifier.simplify(index, points, 3, wanted, 0.1);
  const result = new THREE.BufferGeometry();
  Object.assign(result.attributes, geometry.attributes);
  result.setIndex(new THREE.BufferAttribute(position.count < 65536 ? Uint16Array.from(fewer) : fewer, 1));
  known.set(share, result);
  return result;
}
