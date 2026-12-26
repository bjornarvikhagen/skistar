import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch, U } from '../../gfx';
import type { Site } from './site';

const TOWER_HEIGHT = 11.5;
const TOWER_SPACING = 92;
/** from the middle of a tower to each cable */
const HALF_WIDTH = 2.6;
/** share of the round trip per second */
const SPEED = 0.0011;
const VISIBLE_DISTANCE = 420;

/** The chairlift beside the piste. */
export class Lift {
  private cable: THREE.CatmullRomCurve3;
  /** where each chair is, from 0 to 1: up one side during the first half, down the other during the second */
  private chairs: number[];
  /** all chairs at once: frames and seats */
  private meshes: THREE.InstancedMesh[];
  /** used to work out where one chair goes */
  private chair = new THREE.Object3D();

  constructor(site: Site) {
    const points = addTowers(site);
    this.cable = new THREE.CatmullRomCurve3(points);
    for (const side of [-1, 1]) {
      const offset = new THREE.Vector3(side * HALF_WIDTH, 0, 0);
      const path = new THREE.CatmullRomCurve3(points.map((p) => p.clone().add(offset)));
      const cable = new THREE.TubeGeometry(path, points.length * 6, 0.028, 5);
      site.group.add(new THREE.Mesh(cable, site.steel)); // too thin for shadows
    }
    const { frame, seat } = chairShapes();
    const red = patch(new THREE.MeshStandardMaterial({ color: '#f4553a', roughness: 0.6 }));
    const count = Math.floor(this.cable.getLength() / 24) * 2;
    this.chairs = Array.from({ length: count }, (_, i) => i / count);
    this.meshes = [
      new THREE.InstancedMesh(frame, site.steel, count),
      new THREE.InstancedMesh(seat, red, count),
    ];
    for (const mesh of this.meshes) {
      mesh.frustumCulled = false; // they are spread along the whole track
      site.add(mesh);
    }
  }

  update(dt: number, cam: THREE.Vector3) {
    this.chairs = this.chairs.map((t) => (t + dt * SPEED) % 1);
    const { chair } = this;
    let shown = 0;
    for (const t of this.chairs) {
      const goesUp = t < 0.5;
      const at = this.cable.getPointAt(goesUp ? 1 - t * 2 : t * 2 - 1);
      if (Math.abs(at.z - cam.z) >= VISIBLE_DISTANCE) {
        continue;
      }
      chair.position.set(at.x + (goesUp ? HALF_WIDTH : -HALF_WIDTH), at.y, at.z);
      chair.rotation.set(Math.sin(U.uTime.value * 0.9 + t * 90) * 0.035, goesUp ? 0 : Math.PI, 0);
      chair.updateMatrix();
      for (const mesh of this.meshes) {
        mesh.setMatrixAt(shown, chair.matrix);
      }
      shown++;
    }
    for (const mesh of this.meshes) {
      mesh.count = shown;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

/** Returns the points the cable runs through, sagging a little between towers. */
function addTowers(site: Site) {
  const { track } = site;
  const points: THREE.Vector3[] = [];
  for (let s = -30; s <= track.def.length + 70; s += TOWER_SPACING) {
    const x = track.centre(s) + site.openSide * (track.half(s) + 15);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, TOWER_HEIGHT + 2, 16), site.steel);
    mast.position.y = TOWER_HEIGHT / 2 - 1;
    const arm = new THREE.Mesh(new RoundedBoxGeometry(5.6, 0.32, 0.4, 2, 0.06), site.steel);
    arm.position.y = TOWER_HEIGHT - 0.1;
    const tower = new THREE.Group().add(mast, arm);
    for (const side of [-1, 1]) {
      const wheels = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.3, 2.6, 2, 0.05), site.steel);
      wheels.position.set(side * HALF_WIDTH, TOWER_HEIGHT + 0.2, 0);
      tower.add(wheels);
    }
    tower.position.copy(site.spot(x, s));
    site.add(tower);
    site.shade(x, s, TOWER_HEIGHT, 0.5);
    const top = tower.position.y + TOWER_HEIGHT;
    site.obstacles.push({ x, z: -s, r: 0.42, top, hitBy: 'Met a lift tower' });

    const next = new THREE.Vector3(x, top + 0.4, -s);
    const last = points.at(-1);
    if (last) {
      for (const k of [0.25, 0.5, 0.75]) {
        const point = last.clone().lerp(next, k);
        point.y -= 5.28 * k * (1 - k);
        points.push(point);
      }
    }
    points.push(next);
  }
  return points;
}

function chairShapes() {
  const plain = (shape: THREE.BufferGeometry) => (shape.index ? shape.toNonIndexed() : shape);
  const bar = (y: number, z: number) =>
    new THREE.CylinderGeometry(0.025, 0.025, 2, 8).rotateZ(Math.PI / 2).translate(0, y, z);
  const hanger = new THREE.CylinderGeometry(0.03, 0.03, 2.3, 8).translate(0, -1.15, 0);
  const bench = new RoundedBoxGeometry(2, 0.1, 0.5, 2, 0.04).translate(0, -2.85, -0.1);
  const back = new RoundedBoxGeometry(2, 0.5, 0.08, 2, 0.04).rotateX(-0.15).translate(0, -2.5, 0.2);
  return {
    frame: mergeGeometries([hanger, bar(-2.3, 0.3), bar(-2.35, -0.55)].map(plain)),
    seat: mergeGeometries([bench, back].map(plain)),
  };
}
