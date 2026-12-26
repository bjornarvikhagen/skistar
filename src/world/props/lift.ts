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
  /** `t` runs from 0 to 1: up one side during the first half, down the other during the second */
  private chairs: { object: THREE.Object3D; t: number }[] = [];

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
    for (let i = 0; i < count; i++) {
      const object = new THREE.Group().add(new THREE.Mesh(frame, site.steel), new THREE.Mesh(seat, red));
      site.add(object);
      this.chairs.push({ object, t: i / count });
    }
  }

  update(dt: number, cam: THREE.Vector3) {
    for (const chair of this.chairs) {
      chair.t = (chair.t + dt * SPEED) % 1;
      const goesUp = chair.t < 0.5;
      const at = this.cable.getPointAt(goesUp ? 1 - chair.t * 2 : chair.t * 2 - 1);
      const { object } = chair;
      object.visible = Math.abs(at.z - cam.z) < VISIBLE_DISTANCE;
      object.position.set(at.x + (goesUp ? HALF_WIDTH : -HALF_WIDTH), at.y, at.z);
      object.rotation.set(Math.sin(U.uTime.value * 0.9 + chair.t * 90) * 0.035, goesUp ? 0 : Math.PI, 0);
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
