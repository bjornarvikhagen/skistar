import * as THREE from 'three';
import { clamp, damp, smooth } from '../math';
import { facing, headingOn } from '../skier/directions';
import type { SkierModel } from '../skier/model';
import { stance, tilt } from '../skier/step-in';

/** What a walker needs to know about where they walk. */
export interface Place {
  /** the height of the floor or the snow */
  height(x: number, z: number): number;
  /** moves `p` out of walls, trees and people */
  push?(p: THREE.Vector3, radius: number): void;
  /** how deep the snow is that you sink into, 0 (packed) to 1 */
  deep?(x: number, z: number): number;
}
export interface Wish {
  /** the way to go, in the world; as long as 1 for full pace */
  x: number;
  z: number;
  run: boolean;
}

const WALK = 1.55; // metres per second
const RUN = 3.5;
const RADIUS = 0.3;
/** Metres up per metre ahead: from here it gets slower, and from here nobody gets up. */
const HARD = 0.35;
const TOO_STEEP = 1.0;

/** Drives a model on foot. A yaw of 0 faces -z, positive turns right, the same as for `Skier`. */
export class Walker {
  readonly pos = new THREE.Vector3();
  yaw = 0;
  /** metres per second over the ground */
  speed = 0;

  readonly velocity = new THREE.Vector3();
  private place_: Place | null = null;
  private before = new THREE.Vector3();
  private upright = new THREE.Quaternion();
  private ground = (x: number, z: number) => this.place_?.height(x, z) ?? this.pos.y;

  constructor(readonly model: SkierModel) {}

  /** Puts the walker somewhere, standing still. Someone who is already there, on skis, straightens up over a moment. */
  place(at: THREE.Vector3, yaw: number) {
    const { root } = this.model;
    const isHere = root.position.distanceTo(at) < 2;
    this.pos.copy(at);
    this.yaw = yaw;
    this.speed = 0;
    this.velocity.set(0, 0, 0);
    if (!isHere) {
      this.stand(1);
      this.model.settle();
    }
    root.position.copy(at);
  }

  step(dt: number, wish: Wish, place: Place) {
    const { pos, velocity, before } = this;
    this.place_ = place;
    const length = Math.hypot(wish.x, wish.z);
    const full = Math.min(1, length);
    const ahead = length > 0.02 ? { x: wish.x / length, z: wish.z / length } : null;
    let pace = full * (wish.run ? RUN : WALK);
    if (ahead) {
      const rise = this.steepness(place, ahead.x, ahead.z);
      const climb = smooth(HARD * 0.3, TOO_STEEP * 0.8, rise);
      const descent = smooth(0.3, 1.1, -rise);
      const depth = clamp(place.deep?.(pos.x, pos.z) ?? 0, 0, 1);
      pace *= (1 - climb * 0.65) * (1 - descent * 0.45) * (1 - depth * 0.45);
      this.turn(Math.atan2(ahead.x, -ahead.z), dt);
      // turn on the spot first when the way is behind
      const off = Math.abs(angle(Math.atan2(ahead.x, -ahead.z) - this.yaw));
      pace *= 1 - smooth(0.7, 2.2, off) * 0.9;
    }
    // walk where you look: speed runs along the way you face, mixed with the way you want to go
    const wantedX = ahead ? (Math.sin(this.yaw) * 0.6 + ahead.x * 0.4) * pace : 0;
    const wantedZ = ahead ? (-Math.cos(this.yaw) * 0.6 + ahead.z * 0.4) * pace : 0;
    const rate = ahead ? 5.5 : 8;
    velocity.x = damp(velocity.x, wantedX, rate, dt);
    velocity.z = damp(velocity.z, wantedZ, rate, dt);
    if (!ahead && Math.hypot(velocity.x, velocity.z) < 0.03) {
      velocity.set(0, 0, 0);
    }

    before.copy(pos);
    this.move(dt, place);
    place.push?.(pos, RADIUS);
    const floor = place.height(pos.x, pos.z);
    // steps and kerbs are climbed over a few frames
    pos.y = Math.abs(floor - pos.y) > 1.2 ? floor : damp(pos.y, floor, 16, dt);
    this.speed = dt > 0 ? Math.hypot(pos.x - before.x, pos.z - before.z) / dt : this.speed;

    this.stand(1 - Math.exp(-9 * dt));
    this.model.root.position.copy(pos);
    this.model.ground = this.ground;
    this.model.ease(RESTING, 8, dt);
    this.model.update(dt);
  }

  /** Metres up per metre in a direction. */
  private steepness(place: Place, x: number, z: number) {
    const { pos } = this;
    const near = place.height(pos.x + x * 0.45, pos.z + z * 0.45);
    return (near - place.height(pos.x - x * 0.1, pos.z - z * 0.1)) / 0.55;
  }

  /** The way up, square to the ground. */
  private slope() {
    const { x, z } = this.pos;
    const e = 0.5;
    const across = this.ground(x - e, z) - this.ground(x + e, z);
    const along = this.ground(x, z - e) - this.ground(x, z + e);
    return new THREE.Vector3(across, 2 * e, along).normalize();
  }

  /** Goes on, but not up a wall: what is too steep only lets you slip along it. */
  private move(dt: number, place: Place) {
    const { pos, velocity } = this;
    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed < 1e-4) {
      return;
    }
    const rise = this.steepness(place, velocity.x / speed, velocity.z / speed);
    // a step in a staircase is steep too, but not high
    const isStep =
      place.height(pos.x + (velocity.x / speed) * 0.45, pos.z + (velocity.z / speed) * 0.45) - pos.y < 0.28;
    if (rise > TOO_STEEP && !isStep) {
      const e = 0.4;
      const gx = place.height(pos.x + e, pos.z) - place.height(pos.x - e, pos.z);
      const gz = place.height(pos.x, pos.z + e) - place.height(pos.x, pos.z - e);
      const g = Math.hypot(gx, gz) || 1;
      const into = (velocity.x * gx + velocity.z * gz) / g;
      if (into > 0) {
        velocity.x -= (gx / g) * into;
        velocity.z -= (gz / g) * into;
      }
    }
    pos.x += velocity.x * dt;
    pos.z += velocity.z * dt;
  }

  private turn(to: number, dt: number) {
    const off = angle(to - this.yaw);
    const most = (this.speed > 2.2 ? 6 : 4.6) * dt;
    this.yaw = angle(this.yaw + clamp(off * (1 - Math.exp(-9 * dt)), -most, most));
  }

  /** Straightens up from however the rider was tilted, and faces the right way. */
  private stand(share: number) {
    const { model, upright, yaw } = this;
    upright.setFromAxisAngle(UP, -yaw);
    const { changing } = model;
    if (changing !== null) {
      // on skis the body stands square to the slope
      const up = this.slope();
      model.root.quaternion.copy(upright.slerp(facing(headingOn(up, yaw), up), tilt(changing)));
      model.pose.walk = 1 - stance(changing);
      return;
    }
    model.root.quaternion.slerp(upright, share);
    model.pose.walk = Math.min(1, model.pose.walk + share);
  }
}

const UP = new THREE.Vector3(0, 1, 0);
/** What is left of the skiing pose fades out. */
const RESTING = {
  crouch: 0.05,
  lean: 0,
  twist: 0,
  speed: 0,
  idle: 0,
  push: 0,
  tuck: 0,
  climb: 0,
  brake: 0,
  cheer: 0,
  wobble: 0,
  air: 0,
  wrap: 0,
  ball: 0,
  reach: 0,
  land: 0,
  grab: 0,
  sit: 0,
};
/** Brings an angle back to between half a turn left and half a turn right. */
const angle = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
