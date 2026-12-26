import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from '../gfx';
import { plain } from '../world/props/merge';

const boundsOf = (shape: THREE.BufferGeometry) =>
  new THREE.Box3().setFromBufferAttribute(shape.attributes.position as THREE.BufferAttribute);

/** Dark glasses that fit a pair of eyes. */
export function makeSunglasses(eyes: THREE.BufferGeometry, face: THREE.BufferGeometry) {
  const { min, max } = boundsOf(eyes);
  const middle = (min.y + max.y) / 2;
  const width = (max.x - min.x) / 2;
  const front = min.z - 0.014;
  const back = (boundsOf(face).min.z + boundsOf(face).max.z) / 2 + 0.03;
  const shapes: THREE.BufferGeometry[] = [];
  const bar = (w: number, h: number, d: number, x: number, y: number, z: number, turn = 0) =>
    shapes.push(new THREE.BoxGeometry(w, h, d).rotateY(turn).translate(x, y, z));
  for (const side of [-1, 1]) {
    // a rounded, slightly drooping lens
    const lens = new THREE.Shape();
    lens.absellipse(0, 0, 0.0235, 0.0205, 0, Math.PI * 2, false, 0);
    const glass = new THREE.ExtrudeGeometry(lens, {
      depth: 0.0035,
      bevelSize: 0.0025,
      bevelThickness: 0.0015,
      bevelSegments: 2,
      curveSegments: 20,
    });
    shapes.push(glass.rotateY(-side * 0.12).translate(side * width * 0.6, middle - 0.004, front));
    const [hinge, ear] = [width * 0.6 + 0.026, width + 0.024];
    const length = Math.hypot(back - front, ear - hinge);
    const lean = Math.atan2(side * (ear - hinge), back - front);
    bar(0.003, 0.006, length, (side * (hinge + ear)) / 2, middle + 0.006, (front + back) / 2, lean);
  }
  bar(0.02, 0.004, 0.004, 0, middle + 0.004, front);
  const material = patch(
    new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.08, metalness: 0.2 }),
  );
  return new THREE.Mesh(mergeGeometries(shapes.map(plain)), material);
}

/** Big headphones over the ears, a little back on the head. */
export function makeHeadphones(face: THREE.BufferGeometry, eyes: THREE.BufferGeometry) {
  const head = boundsOf(face);
  const y = boundsOf(eyes).min.y - 0.005;
  const z = (head.min.z + head.max.z) / 2 + 0.02;
  const reach = (head.max.x - head.min.x) / 2 + 0.012;
  const top = head.max.y - y + 0.035;
  const band = new THREE.TorusGeometry(1, 0.011 / reach, 8, 28, Math.PI);
  const shapes: THREE.BufferGeometry[] = [band.scale(reach, top, reach * 1.6).translate(0, y, z)];
  for (const side of [-1, 1]) {
    const cup = new THREE.CylinderGeometry(0.036, 0.041, 0.03, 22).rotateZ(-side * (Math.PI / 2));
    shapes.push(cup.translate(side * (reach + 0.004), y, z));
    const cushion = new THREE.TorusGeometry(0.03, 0.011, 8, 22).rotateY(Math.PI / 2);
    shapes.push(cushion.translate(side * (reach - 0.012), y, z));
  }
  const material = patch(new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.45 }));
  return new THREE.Mesh(mergeGeometries(shapes.map(plain)), material);
}
