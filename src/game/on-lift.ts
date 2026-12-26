import * as THREE from 'three';
import { damp, lerp, smooth } from '../math';
import type { SkierModel } from '../skier/model';
import type { Ground } from '../world/mountain';
import { type ChairPlace, type Lift, SEAT_BELOW, SEATS } from '../world/props/lift';
import { type Look, OrbitCamera } from './cameras';

/** from the seat down to the skis */
export const SEAT_TO_SKIS = 0.5;
/** seconds to shuffle into place, at least */
const SHUFFLE = 1.4;
/** the way off at the top: half a circle, this many metres to the side, in this many seconds */
const TURN = { radius: 5, seconds: 3.4 };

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
      const { boarding } = this.lift;
      const there = smooth(0, SHUFFLE, this.time);
      pos.set(
        lerp(this.from.x, boarding.x - SEATS[this.seat], there),
        0,
        lerp(this.from.z, boarding.z, there),
      );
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
      // up out of the seat, and round to face the valley
      const { radius, seconds } = TURN;
      const done = Math.min(1, this.time / seconds);
      const angle = done * Math.PI;
      pos.set(this.from.x + radius * (1 - Math.cos(angle)), 0, this.from.z + radius * Math.sin(angle));
      pos.y = lerp(this.from.y, this.ground(pos.x, -pos.z), smooth(0, 0.12, done));
      this.yaw = Math.PI - angle;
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

  /** On the way up the camera sits in front of the chair, with the valley behind you. */
  private film(dt: number, look: Look, time: number, cam: THREE.PerspectiveCamera) {
    const isUp = this.phase === 'riding';
    this.looked ||= isUp && (look.x !== 0 || look.y !== 0);
    this.model.root.visible = !(isUp && this.ownEyes);
    if (isUp && this.ownEyes) {
      const eyes = EYES.clone().applyQuaternion(this.turn).add(this.pos);
      this.camera.lookFrom(cam, eyes, look);
      return;
    }
    this.distance = damp(this.distance, isUp ? 3.5 : 4.6, 1.5, dt);
    this.camera.update(
      cam,
      {
        at: this.pos.clone().setY(this.pos.y + (isUp ? 0.95 : 1.3)),
        distance: this.distance,
        // drifts slowly over the valley until you look around yourself
        behind: isUp ? (this.looked ? undefined : Math.sin(time * 0.07) * 0.6 + 0.25) : this.yaw,
        rate: isUp ? 0.5 : 2,
        fov: 56,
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
