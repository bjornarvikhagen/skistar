import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { type Lamp, Lighting } from '../lodge/light';
import type { LodgeMaterials } from '../lodge/materials';
import { Parts } from '../lodge/parts';
import { Furnishing } from './furnish';
import { makeDoor } from './houses';
import { type CabinPlan, type CabinSpot, DOOR, PITCH, WALL } from './plan';

/** Metres from where the room behind the door is there, and from where the door is. */
const SEEN = 42;
const DOOR_SEEN = 130;

/** A cabin that people can walk into. */
export class Cabin {
  /** the furniture and the inside of the walls */
  readonly inside: THREE.Group;
  /** in the middle of the door */
  readonly doorway: THREE.Vector3;
  /** just outside, below the steps, looking in */
  readonly door: { at: THREE.Vector3; yaw: number };
  readonly fire: THREE.Vector3;
  readonly people: { activity: CabinSpot['activity']; at: THREE.Vector3; yaw: number; seat?: number }[];
  /** opens the door; set it before `update` */
  someoneAtDoor = false;
  readonly leaf: THREE.Object3D;
  private open = 0;

  constructor(
    readonly plan: CabinPlan,
    room: Parts,
    materials: LodgeMaterials,
    things: GLTF,
  ) {
    const { lamps } = new Furnishing(room, things, plan);
    this.lamps = lamps;
    this.inside = room.build(materials, ['paint', 'cloth', 'steel', 'things']);
    const place = (x: number, z: number, y = 0) => plan.out(new THREE.Vector3(x, y, z));
    const { turn, layout, outer } = plan;
    this.doorway = place(plan.door, -outer.z);
    this.door = { at: place(plan.door, -outer.z - 2, plan.ground - plan.y), yaw: Math.PI - turn };
    this.fire = place(layout.stove.x, layout.stove.z, 0.5);
    this.people = layout.people.map(({ activity, x, z, yaw, seat }) => ({
      activity,
      at: place(x, z),
      yaw: yaw - turn,
      seat,
    }));
    const door = new Parts();
    makeDoor(door, plan.shutters);
    const [leaf] = door.build(materials).children;
    this.leaf = new THREE.Group();
    this.leaf.add(leaf);
    this.leaf.position.copy(place(plan.door - DOOR.half + 0.05, -outer.z + WALL / 2, 0.02));
    this.swing();
  }
  readonly lamps: Lamp[];

  /** Turns the door; it opens into the room. */
  private swing() {
    this.leaf.rotation.y = this.plan.turn - this.open * 1.75;
  }

  away(p: THREE.Vector3) {
    return this.doorway.distanceTo(p);
  }

  update(dt: number, away: number) {
    this.inside.visible = away < SEEN;
    this.leaf.visible = away < DOOR_SEEN;
    const wanted = this.someoneAtDoor ? 1 : 0;
    if (Math.abs(this.open - wanted) > 1e-3) {
      this.open += (wanted - this.open) * (1 - Math.exp(-dt * 5));
      this.swing();
    }
  }
}

/** All cabins: what is solid, where the floors are, and the light in the closest one. */
export class Cabins {
  readonly group = new THREE.Group();
  readonly list: Cabin[] = [];
  private light = new Lighting(1);
  private lit?: Cabin;

  add(cabin: Cabin) {
    this.list.push(cabin);
    this.group.add(cabin.inside, cabin.leaf);
  }

  /** Height of the floor or a step here, or null outside. */
  floorAt(x: number, z: number) {
    for (const { plan } of this.list) {
      const floor = plan.floorAt(x, z);
      if (floor !== null) {
        return floor;
      }
    }
    return null;
  }
  push(p: THREE.Vector3, radius: number) {
    for (const { plan } of this.list) {
      plan.push(p, radius);
    }
  }
  keepOut(p: THREE.Vector3, radius: number) {
    return this.list.some(({ plan }) => plan.keepOut(p, radius));
  }
  isInside(p: THREE.Vector3) {
    return this.list.some(({ plan }) => plan.isNear(p.x, p.z) && plan.isInside(p));
  }
  howFarIn(p: THREE.Vector3) {
    return this.list.reduce(
      (most, { plan }) => (plan.isNear(p.x, p.z) ? Math.max(most, plan.howFarIn(p)) : most),
      0,
    );
  }
  sightLine(from: THREE.Vector3, to: THREE.Vector3) {
    return this.list.reduce(
      (free, { plan }) => (plan.isNear(from.x, from.z, 16) ? Math.min(free, plan.sightLine(from, to)) : free),
      1,
    );
  }
  /** The closest one, to a camera or a person. */
  nearest(p: THREE.Vector3) {
    return this.list.reduce((best, cabin) => (cabin.away(p) < best.away(p) ? cabin : best));
  }

  update(dt: number, cam: THREE.Vector3) {
    for (const cabin of this.list) {
      cabin.update(dt, cabin.away(cam));
    }
    const nearest = this.nearest(cam);
    if (nearest !== this.lit) {
      this.lit = nearest;
      const { x, s, y, turn, inner, walls } = nearest.plan;
      this.light.move({
        at: new THREE.Vector3(x, y, -s),
        turn,
        shape: [inner.x, inner.z, walls + WALL * PITCH, PITCH],
        lamps: nearest.lamps,
      });
    }
    this.light.flicker(dt);
  }

  dispose() {
    this.light.dispose();
  }
}
