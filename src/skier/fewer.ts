import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const made = new WeakMap<THREE.BufferGeometry, Map<number, THREE.BufferGeometry>>();

/**
 * The same shape with about `wanted` triangles, for people who are not the rider. `lighter` in `src/world` is for trees
 * and rocks and only looks at places; this one also keeps the light on curved things such as helmets smooth. Everyone
 * who asks for the same gets the same geometry. `rough` is for shapes seen from afar: only the outline counts, and loose
 * bits are left out. Await `lighterReady` first.
 */
export function withFewer(shape: THREE.BufferGeometry, wanted: number, rough = false): THREE.BufferGeometry {
  const known = made.get(shape) ?? new Map<number, THREE.BufferGeometry>();
  made.set(shape, known);
  const ready = known.get(wanted);
  if (ready) {
    return ready;
  }
  const source = shape.index ? shape : joined(shape);
  const triangles = source.index!.count / 3;
  let result = triangles <= wanted * 1.1 ? source : reduce(source, wanted, rough);
  if (rough && result.index!.count / 3 > wanted * 1.3) {
    // seams in the texture are in the way, and far away nobody sees the texture
    result = reduce(joined(source), wanted, rough);
  }
  known.set(wanted, result);
  return result;
}

/** Shares the points of a shape in which every triangle has its own. */
function joined(shape: THREE.BufferGeometry) {
  const bare = shape.clone().deleteAttribute('normal').deleteAttribute('tangent');
  if (shape.index) {
    bare.deleteAttribute('uv').deleteAttribute('color');
  }
  const g = mergeVertices(bare, 1e-4);
  g.computeVertexNormals();
  return g;
}

function reduce(shape: THREE.BufferGeometry, wanted: number, rough: boolean) {
  const { position, normal } = shape.attributes;
  const points = numbers(position);
  const [index] = MeshoptSimplifier.simplifyWithAttributes(
    Uint32Array.from(shape.index!.array),
    points,
    3,
    numbers(normal),
    3,
    rough ? [0.01, 0.01, 0.01] : [0.35, 0.35, 0.35],
    null,
    Math.floor(wanted) * 3,
    rough ? 0.2 : 0.1,
    rough ? ['Prune'] : [],
  );
  const result = new THREE.BufferGeometry();
  Object.assign(result.attributes, shape.attributes);
  result.setIndex(new THREE.BufferAttribute(position.count < 65536 ? Uint16Array.from(index) : index, 1));
  return result;
}

function numbers(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  const out = new Float32Array(attribute.count * 3);
  for (let i = 0; i < attribute.count; i++) {
    out.set([attribute.getX(i), attribute.getY(i), attribute.getZ(i)], i * 3);
  }
  return out;
}
