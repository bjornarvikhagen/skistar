import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Only what every shape has, so that different kinds can be merged. */
export function plain(shape: THREE.BufferGeometry) {
  const flat = shape.index ? shape.toNonIndexed() : shape;
  for (const name of Object.keys(flat.attributes)) {
    if (!['position', 'normal', 'uv'].includes(name)) {
      flat.deleteAttribute(name);
    }
  }
  return flat;
}

/** Turns everything in a group into one mesh for each material, which is much faster to draw. */
export function merge(group: THREE.Group) {
  const shapes = new Map<THREE.Material, THREE.BufferGeometry[]>();
  group.updateMatrixWorld(true);
  const toGroup = group.matrixWorld.clone().invert();
  group.traverse((part) => {
    const mesh = part as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    if (mesh.isMesh) {
      const shape = plain(mesh.geometry.clone());
      shape.applyMatrix4(toGroup.clone().multiply(mesh.matrixWorld));
      shapes.set(mesh.material, [...(shapes.get(mesh.material) ?? []), shape]);
    }
  });
  const merged = new THREE.Group();
  for (const [material, parts] of shapes) {
    merged.add(new THREE.Mesh(mergeGeometries(parts), material));
  }
  return merged;
}
