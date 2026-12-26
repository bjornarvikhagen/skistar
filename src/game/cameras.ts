import * as THREE from 'three';
import { clamp, damp, lerp, smooth } from '../math';
import type { Skier } from '../skier/skier';
import type { Ground, Mountain } from '../world/mountain';
import type { Friends } from './friends';

type Camera = THREE.PerspectiveCamera;
/** How much of the way to go in `dt` seconds, for `lerp`. */
const share = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

function setFov(cam: Camera, fov: number) {
  cam.fov = fov;
  cam.updateProjectionMatrix();
}

/** The shortest way round from one direction to another, in radians. */
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** While riding: sits low behind, swings wide in turns, and looks where you're about to be. */
export class ChaseCamera {
  /** jump straight to the skier on the next frame instead of gliding there */
  snap = true;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private fov = 62;
  private yaw = 0;
  private roll = 0;
  private shake = 0;
  private distance = 5;
  /** 0 riding, 1 watching a fall */
  private fall = 0;

  bump(amount: number) {
    this.shake = Math.min(1, this.shake + amount);
  }

  /** Goes on from where another camera was, without a cut. */
  takeOver(cam: Camera, yaw: number, at: THREE.Vector3) {
    this.snap = false;
    this.pos.copy(cam.position);
    this.look
      .copy(cam.position)
      .addScaledVector(cam.getWorldDirection(new THREE.Vector3()), cam.position.distanceTo(at));
    this.yaw = yaw;
    this.fov = cam.fov;
    this.roll = this.shake = this.fall = 0;
    this.distance = 4.5;
  }

  update(cam: Camera, skier: Skier, dt: number, time: number, beat: number) {
    const { speed, vel, crashed } = skier;
    const fast = clamp(speed / 34, 0, 1);
    const air = skier.grounded ? 0 : 1;
    const goes = speed > 2.6 ? Math.atan2(vel.x, -vel.z) : skier.yaw;
    // on the way down it looks a little more straight down than you do
    const heading = goes * lerp(0.8, 1, smooth(1.1, 2.2, Math.abs(goes)));
    if (this.snap) {
      this.yaw = heading;
      this.distance = 5;
    }
    this.yaw += turnTo(this.yaw, heading) * share(Math.abs(goes) > 1.75 ? 2.6 : 4.2, dt);
    this.distance = damp(this.distance, crashed ? 3.7 : 4.5 + fast * 1.5 + air * 1.4, 3, dt);
    this.fall = damp(this.fall, crashed ? 1 : 0, crashed ? 5 : 2.5, dt);

    const slope = speed > 3 ? clamp(vel.y / Math.max(speed, 1), -0.7, 0.3) : -0.22;
    const forward = new THREE.Vector3(Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, Math.sin(this.yaw));

    const eye = skier.pos
      .clone()
      .addScaledVector(forward, -this.distance)
      .addScaledVector(right, -skier.edge * 0.7 * fast + this.fall * 2.1);
    eye.y = skier.pos.y - slope * this.distance * 0.72 + 1.75 + air * 0.35 - this.fall * 0.35;
    eye.y = Math.max(eye.y, skier.track.height(eye.x, -eye.z) + 0.7);

    const ahead = 6 + fast * 5;
    const target = skier.pos.clone().addScaledVector(forward, ahead);
    target.y = skier.pos.y + slope * ahead * 0.8 + 1.15;
    // stay with the body when it tumbles
    const body = new THREE.Vector3(skier.pos.x, skier.pos.y + 0.35, skier.pos.z);
    target.lerp(body.addScaledVector(forward, 0.8), this.fall * 0.9);

    if (this.snap) {
      this.pos.copy(eye);
      this.look.copy(target);
      this.snap = false;
    }
    this.pos.x += (eye.x - this.pos.x) * share(17, dt);
    this.pos.y += (eye.y - this.pos.y) * share(air ? 7 : 11, dt);
    this.pos.z += (eye.z - this.pos.z) * share(26, dt);
    this.pos.y = Math.max(this.pos.y, skier.track.height(this.pos.x, -this.pos.z) + 0.55);
    this.look.lerp(target, share(13, dt));

    this.shake *= Math.exp(-5 * dt);
    const shake = this.shake * 0.12 + fast * fast * 0.007 * (1 - air);
    cam.position
      .copy(this.pos)
      .add(new THREE.Vector3(Math.sin(time * 47) * shake, Math.sin(time * 59 + 1) * shake, 0));
    cam.lookAt(this.look);
    this.roll = damp(this.roll, -skier.edge * 0.075 * fast, 4, dt);
    cam.rotateZ(this.roll);
    this.fov = damp(this.fov, crashed ? 52 : 58 + fast * 22 + air * 3, 3, dt);
    setFov(cam, this.fov - beat * 0.7 * fast);
  }
}

const SHOT_LENGTH = 9;

/** Behind the menu: slow drone shots of the friends, cut every few seconds. */
export class MenuCamera {
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private shot = 0;
  private time = 0;

  /** Starts a new shot, of a certain friend if you like. */
  cut(friend?: number) {
    this.shot = friend ?? this.shot;
    this.time = 0;
  }
  /** The friend in the picture. */
  get subject() {
    return this.shot % 3;
  }

  update(cam: Camera, friends: Friends, track: Mountain, dt: number) {
    const time = this.time;
    this.time += dt;
    const skier = friends.skiers[this.shot % friends.skiers.length];
    const { x, y, z } = skier.pos;
    const eye = new THREE.Vector3();
    const target = skier.pos.clone();
    switch (this.shot % 3) {
      case 0: // low, ahead of the skier
        eye.set(x + 5.5 - time * 0.3, 0, z - 13 + time * 0.7);
        eye.y = track.height(eye.x, -eye.z) + 2.6;
        target.y -= 0.5;
        break;
      case 1: // high behind, looking down the valley
        eye.set(x - 8 + time * 0.5, y + 7.2, z + 13);
        target.y -= 5;
        target.z -= 24;
        break;
      default: // from the side
        eye.set(x + 9, 0, z + 4 - time * 0.6);
        eye.y = Math.max(track.height(eye.x, -eye.z) + 1.6, y + 2.4);
        target.y -= 0.5;
    }
    // step aside for a jump that would block the view
    const jump = track.jumps.find(
      (j) => Math.abs(j.x - x) < 25 && -eye.z > j.s - j.len - 6 && skier.s < j.s + 6,
    );
    if (jump && Math.abs(eye.x - jump.x) < 11) {
      eye.x = jump.x + (eye.x < jump.x ? -11 : 11);
      eye.y = Math.max(eye.y, track.height(eye.x, -eye.z) + 3.4);
    }
    if (time < dt * 0.5) {
      this.pos.copy(eye);
      this.look.copy(target);
    }
    this.pos.lerp(eye, share(5, dt));
    this.look.lerp(target, share(7, dt));
    this.pos.y = Math.max(this.pos.y, track.height(this.pos.x, -this.pos.z) + 1);
    cam.position.copy(this.pos);
    cam.lookAt(this.look);
    setFov(cam, 46);
    if (this.time > SHOT_LENGTH) {
      this.cut(this.shot + 1);
    }
  }
}

/** In the gear room: a portrait from the front, leaving space for the panel. `yaw` is the way the skier faces. */
export function gearCamera(cam: Camera, at: THREE.Vector3, yaw: number, ground: Ground) {
  const wide = innerWidth > 760;
  const [ahead, right] = [3.9, wide ? -0.4 : 0];
  cam.position.set(
    at.x + Math.sin(yaw) * ahead + Math.cos(yaw) * right,
    at.y + 1.32,
    at.z - Math.cos(yaw) * ahead + Math.sin(yaw) * right,
  );
  cam.position.y = Math.max(cam.position.y, ground(cam.position.x, -cam.position.z) + 0.6);
  setFov(cam, 40);
  cam.lookAt(at.x, at.y + 0.98, at.z);
  if (wide) {
    cam.rotateY(0.26);
  } else {
    cam.rotateX(-0.22);
  }
}

/** A bigger angle than this doesn't make a camera follow faster, so that holding left or right makes a calm curve. */
const FOLLOW = 0.65;

/** How the player looks around: radians since the last frame. */
export interface Look {
  x: number;
  y: number;
}
interface Orbit {
  /** what is in the middle of the picture */
  at: THREE.Vector3;
  distance: number;
  /** drifts round to look this way when the player doesn't look around; leave it out to stay put */
  behind?: number;
  /** how fast it drifts */
  rate?: number;
  fov?: number;
  /** lowest the camera may be at a place */
  floor: Ground;
  /** how far from `at` the camera can go before a wall, 0 to 1 */
  sight?(from: THREE.Vector3, to: THREE.Vector3): number;
}

/** On foot and on the lift: circles around you, and you can look anywhere. */
export class OrbitCamera {
  /** the way it looks: 0 is down the mountain, positive to the right */
  yaw = 0;
  pitch = 0.16;
  private at = new THREE.Vector3();
  private reach = 1;
  /** seconds since the player looked around */
  private rested = 9;

  /** Cuts to a new view. */
  start(at: THREE.Vector3, yaw: number, pitch = 0.16) {
    this.at.copy(at);
    this.yaw = yaw;
    this.pitch = pitch;
    this.reach = 1;
    this.rested = 9;
  }

  update(cam: Camera, orbit: Orbit, look: Look, dt: number) {
    const { at, behind, floor } = orbit;
    this.rested = look.x || look.y ? 0 : this.rested + dt;
    this.yaw += look.x;
    this.pitch = clamp(this.pitch + look.y, -0.6, 1.25);
    if (behind !== undefined) {
      this.yaw +=
        clamp(turnTo(this.yaw, behind), -FOLLOW, FOLLOW) *
        share((orbit.rate ?? 1.6) * clamp(this.rested - 1.2, 0, 1), dt);
    }
    this.at.lerp(at, share(14, dt));
    const level = Math.cos(this.pitch) * orbit.distance;
    const wanted = new THREE.Vector3(
      this.at.x - Math.sin(this.yaw) * level,
      this.at.y + Math.sin(this.pitch) * orbit.distance,
      this.at.z + Math.cos(this.yaw) * level,
    );
    wanted.y = Math.max(wanted.y, floor(wanted.x, -wanted.z) + 0.35);
    // come closer at once when something is in the way, and go back slowly
    const free = orbit.sight?.(this.at, wanted) ?? 1;
    this.reach = free < this.reach ? free : damp(this.reach, free, 3, dt);
    cam.position.copy(this.at).lerp(wanted, Math.max(0.12, this.reach));
    cam.lookAt(this.at);
    setFov(cam, orbit.fov ?? 52);
  }

  /** Looks from a point instead of circling around it. */
  lookFrom(cam: Camera, eyes: THREE.Vector3, look: Look) {
    this.yaw += look.x;
    this.pitch = clamp(this.pitch + look.y, -0.9, 1.1);
    const level = Math.cos(this.pitch);
    cam.position.copy(eyes);
    cam.lookAt(
      eyes.x + Math.sin(this.yaw) * level,
      eyes.y - Math.sin(this.pitch),
      eyes.z - Math.cos(this.yaw) * level,
    );
    setFov(cam, 66);
  }
}
