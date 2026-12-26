import * as THREE from 'three';
import { damp, lerp, smooth } from '../math';
import type { SkierModel } from '../skier/model';
import type { Ground } from '../world/mountain';
import { PARTY } from '../world/party/plan';
import { type ChairPlace, type Lift, SEAT_BELOW, SEATS } from '../world/props/lift';
import { type Look, OrbitCamera } from './cameras';

/** from the seat down to the skis */
export const SEAT_TO_SKIS = 0.5;
/** seconds to shuffle into place, at least */
export const SHUFFLE = 1.4;
/** The way off at the top is half a circle: how wide, in metres, for each seat, so that nobody gets in the way. */
const TURN = [3.6, 5, 6.6, 8.2];
/** seconds for every metre of that */
const TURN_TIME = 0.68;

/** from the skis to the eyes when sitting; a little forward, clear of the backrest */
const EYES = new THREE.Vector3(0, 1.32, -0.12);

const UP = new THREE.Vector3(0, 1, 0);

/** Where someone on a chair has their feet, and which way they are turned. */
export function onChair(place: ChairPlace, seat: number, at: THREE.Vector3, turn: THREE.Quaternion) {
  turn.setFromEuler(new THREE.Euler(place.swing, -place.yaw, 0, 'YXZ'));
  at.set(SEATS[seat], -SEAT_BELOW - SEAT_TO_SKIS, -0.05)
    .applyQuaternion(turn)
    .add(place.at);
}

/** Where someone stands to be picked up by a seat. */
export function waitFor(lift: Lift, seat: number, ground: Ground, out: THREE.Vector3) {
  const { x, z } = lift.boarding;
  return out.set(x - SEATS[seat], ground(x - SEATS[seat], -z), z);
}

/**
 * Up out of the seat at the top, and round to face the valley. Moves `pos`, and returns the direction and how far
 * they have come, 0 to 1.
 */
export function getOff(from: THREE.Vector3, seat: number, time: number, ground: Ground, pos: THREE.Vector3) {
  const radius = TURN[seat];
  const done = Math.min(1, time / (radius * TURN_TIME));
  const angle = done * Math.PI;
  pos.set(from.x + radius * (1 - Math.cos(angle)), 0, from.z + radius * Math.sin(angle));
  pos.y = lerp(from.y, ground(pos.x, -pos.z), smooth(0, 0.12, done));
  return { yaw: Math.PI - angle, done };
}

/** A ride on the chairlift, from standing in line to gliding off at the top. */
export class OnLift {
  phase: 'waiting' | 'riding' | 'leaving' = 'waiting';
  readonly pos = new THREE.Vector3();
  yaw = Math.PI;
  chair = 0;
  seat = 1;
  private camera = new OrbitCamera();
  private place: ChairPlace = { at: new THREE.Vector3(), yaw: Math.PI, swing: 0 };
  private from = new THREE.Vector3();
  private fromYaw = 0;
  /** seconds in this phase, and until the chair is here */
  private time = 0;
  private wait = 0;
  private turn = new THREE.Quaternion();

  constructor(
    private lift: Lift,
    private model: SkierModel,
    private ground: Ground,
  ) {}

  start(at: THREE.Vector3, yaw: number) {
    this.phase = 'waiting';
    this.looked = this.ownEyes = false;
    this.time = 0;
    this.pos.copy(at);
    this.from.copy(at);
    this.yaw = this.fromYaw = yaw;
    this.chair = this.lift.nextChair();
    if (this.lift.untilBoarding(this.chair) < SHUFFLE) {
      this.chair = (this.chair - 1 + this.lift.count) % this.lift.count;
    }
    this.wait = this.lift.untilBoarding(this.chair);
    this.camera.start(at.clone().setY(at.y + 1.3), yaw);
  }

  /** seconds until the top, once on the way */
  get left() {
    return this.lift.untilLeaving(this.chair);
  }

  /** High enough above the snow, and clear of the stations, to let go of the chair. */
  get canJump() {
    return this.phase === 'riding' && this.pos.y - this.ground(this.pos.x, -this.pos.z) > 1.2;
  }
  /** How fast the chair goes right now, and which way. */
  speed(out: THREE.Vector3) {
    return this.lift.speed(this.chair, out);
  }

  /** Goes straight to the last seconds before the top. */
  skip() {
    this.lift.skip(Math.max(0, this.left - 5));
    onChair(this.lift.where(this.chair, this.place), this.seat, this.pos, this.turn);
    this.camera.start(this.pos.clone().setY(this.pos.y + 0.95), this.ownEyes ? this.yaw : 0.25);
  }

  /** Returns true when the rider is off the lift again. */
  tick(dt: number, look: Look, time: number, cam: THREE.PerspectiveCamera) {
    const { pos, model, turn } = this;
    this.time += dt;
    let sit = 1;
    if (this.phase === 'waiting') {
      const there = smooth(0, SHUFFLE, this.time);
      waitFor(this.lift, this.seat, this.ground, pos).lerp(this.from, 1 - there);
      pos.y = this.ground(pos.x, -pos.z);
      this.yaw = lerp(this.fromYaw, this.fromYaw > 0 ? Math.PI : -Math.PI, there);
      turn.setFromAxisAngle(UP, -this.yaw);
      this.wait -= dt;
      sit = smooth(0.45, 0, this.wait);
      if (this.wait <= 0) {
        this.phase = 'riding';
      }
    } else if (this.phase === 'riding') {
      onChair(this.lift.where(this.chair, this.place), this.seat, pos, turn);
      this.yaw = this.place.yaw;
      if (this.left <= 0) {
        this.phase = 'leaving';
        this.time = 0;
        this.from.copy(pos);
      }
    } else {
      const { yaw, done } = getOff(this.from, this.seat, this.time, this.ground, pos);
      this.yaw = yaw;
      turn.setFromAxisAngle(UP, -this.yaw);
      sit = smooth(0.16, 0, done);
      if (done === 1) {
        model.pose.sit = 0;
        return true;
      }
    }
    model.root.position.copy(pos);
    model.root.quaternion.copy(turn);
    model.pose.sit = sit;
    model.seat = SEAT_TO_SKIS;
    model.ease(
      { crouch: 0.2, lean: 0, twist: 0, air: 0, tuck: 0, brake: 0, push: 0, speed: 0, cheer: 0, idle: 1 },
      6,
      dt,
    );
    model.update(dt);
    this.film(dt, look, time, cam);
    return false;
  }

  /** Across the unloading lane, towards the stage. */
  get arrivalYaw() {
    return Math.atan2(PARTY.x - this.pos.x, this.pos.z + PARTY.s);
  }

  /** On the way up the camera sits in front of the chair, with the valley behind you. */
  private film(dt: number, look: Look, time: number, cam: THREE.PerspectiveCamera) {
    const isUp = this.phase === 'riding';
    this.looked ||= this.phase !== 'waiting' && (look.x !== 0 || look.y !== 0);
    this.model.root.visible = !(isUp && this.ownEyes);
    if (isUp && this.ownEyes) {
      const eyes = EYES.clone().applyQuaternion(this.turn).add(this.pos);
      this.camera.lookFrom(cam, eyes, look);
      return;
    }
    // Frame the full roofline as the chair turns in. Leave the view alone after manual input.
    const leaving = this.phase === 'leaving';
    const reveal = !this.looked && leaving ? smooth(0, 1.35, this.time) : 0;
    const valley = Math.sin(time * 0.07) * 0.6 + 0.25;
    let behind: number | undefined = this.yaw;
    if (isUp) {
      behind = this.looked ? undefined : lerp(valley, 0.28, smooth(13, 5, this.left));
    } else if (reveal) {
      behind = lerp(0.28, this.arrivalYaw, reveal);
    }
    if (reveal > 0) {
      this.camera.pitch = damp(this.camera.pitch, lerp(0.16, -0.115, reveal), 2, dt);
    }
    this.distance = damp(this.distance, isUp ? 3.5 : 4.6, 1.5, dt);
    this.camera.update(
      cam,
      {
        at: this.pos.clone().setY(this.pos.y + (isUp ? 0.95 : 1.3) + reveal * 0.75),
        distance: this.distance,
        // drifts slowly over the valley until you look around yourself
        behind,
        rate: isUp ? 0.5 : 2.6,
        fov: 56 + 5 * reveal,
        floor: this.ground,
      },
      look,
      dt,
    );
  }
  private distance = 4.6;
  /** Changes between seeing yourself on the chair and seeing what you see. */
  switchView() {
    this.ownEyes = !this.ownEyes;
    this.looked = true;
    this.camera.start(this.pos.clone().setY(this.pos.y + 0.95), this.ownEyes ? this.yaw : 0.25, 0.12);
  }
  /** seen from your own seat */
  ownEyes = false;
  /** the player took over the camera */
  looked = false;
}
