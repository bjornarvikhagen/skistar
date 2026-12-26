import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { patch } from '../../gfx';
import { LENGTH, LIFT_BOTTOM, LIFT_X } from '../pistes';
import { addBunting } from './bunting';
import { merge } from './merge';
import type { Site } from './site';

/** Small wooden cabins on the summit and in the village, with bunting across the starts and finishes. */
export function addCabins(site: Site) {
  const put = (cabin: THREE.Group, x: number, s: number, turn: number, height: number, r: number) => {
    cabin.position.copy(site.spot(x, s, 0.1));
    cabin.rotation.y = turn;
    site.add(cabin);
    site.shade(x, s, height, r);
    site.obstacles.push({ x, z: -s, r, top: Infinity, hitBy: 'Knocked on the cabin' });
  };
  put(makeCabin(site, 7, 6, 2.9), 40, -34, 0.35, 5, 3.6);
  put(makeCabin(site, 6, 5, 2.7), -74, LENGTH + 92, -0.9, 5, 3.4);
  put(makeCabin(site, 7, 6, 2.9), -52, LENGTH + 128, 0.3, 5, 3.6);
  put(makeCabin(site, 5, 4.4, 2.5), -84, LENGTH + 58, Math.PI / 2 - 0.2, 4, 2.9);
  put(makeCabin(site, 6, 5, 2.7), 26, LENGTH + 134, -0.35, 5, 3.4);
  put(makeCabin(site, 3.2, 3, 2.3), LIFT_X - 8, LIFT_BOTTOM - 5, Math.PI / 2, 3, 1.9);
  for (const piste of site.mountain.pistes) {
    for (const s of [14, LENGTH + 22]) {
      const x = piste.centre(s);
      addBunting(site, site.spot(x - 13, s, 5), site.spot(x + 13, s, 5));
    }
  }
}

/** A box whose texture keeps the same scale whatever its size. */
function timber(width: number, height: number, depth: number) {
  const box = new THREE.BoxGeometry(width, height, depth);
  const { position, normal, uv } = box.attributes;
  for (let i = 0; i < position.count; i++) {
    const facesSideways = Math.abs(normal.getX(i)) > 0.5;
    uv.setXY(i, (facesSideways ? position.getZ(i) : position.getX(i)) * 0.45, position.getY(i) * 0.45);
  }
  return box;
}

function makeCabin({ wood, settledSnow }: Site, width: number, depth: number, height: number) {
  const cabin = new THREE.Group();
  const add = (shape: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.set(x, y, z);
    cabin.add(mesh);
    return mesh;
  };
  // walls go down into the snow
  add(timber(width, height + 1.6, depth), wood, 0, height / 2 - 0.8, 0);
  const gable = new THREE.Shape([
    new THREE.Vector2(-width / 2, 0),
    new THREE.Vector2(width / 2, 0),
    new THREE.Vector2(0, width * 0.32),
  ]);
  const gables = new THREE.ExtrudeGeometry(gable, { depth, bevelEnabled: false });
  add(gables.translate(0, height, -depth / 2), wood, 0, 0, 0);

  // roof: eaves, then half a metre of settled snow
  const pitch = Math.atan(0.64);
  const slope = width / 2 / Math.cos(pitch) + 0.7;
  const roofY = height + width * 0.16;
  for (const side of [-1, 1]) {
    const boards = timber(slope, 0.12, depth + 1.4);
    const snow = new RoundedBoxGeometry(slope + 0.12, 0.52, depth + 1.5, 6, 0.24);
    add(boards, wood, side * (width / 4 + 0.16), roofY - 0.05, 0).rotation.z = -side * pitch;
    add(snow, settledSnow, side * (width / 4 + 0.05), roofY + 0.28, 0).rotation.z = -side * pitch;
  }

  // lit windows: two on each gable end, one on each side
  const light = patch(
    new THREE.MeshStandardMaterial({
      color: '#3a2410',
      emissive: '#ffb04a',
      emissiveIntensity: 2.2,
      roughness: 0.2,
    }),
  );
  const trim = patch(new THREE.MeshStandardMaterial({ color: '#f3ead9', roughness: 0.7 }));
  const y = height * 0.55;
  for (const side of [-1, 1]) {
    const z = side * (depth / 2 + 0.01);
    for (const x of [-width * 0.28, width * 0.28]) {
      add(timber(1.25, 1.15, 0.08), trim, x, y, z);
      add(timber(0.48, 0.95, 0.1), light, x - 0.28, y, z + side * 0.01);
      add(timber(0.48, 0.95, 0.1), light, x + 0.28, y, z + side * 0.01);
    }
    const x = side * (width / 2 + 0.01);
    add(timber(0.08, 1.15, 1.3), trim, x, y, 0);
    add(timber(0.1, 0.95, 1.05), light, x + side * 0.01, y, 0);
  }
  return merge(cabin);
}
