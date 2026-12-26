import * as THREE from 'three';
import { clamp, damp } from '../math';
import type { Skier } from '../skier/skier';
import type { Ground, Track } from '../world/track';
import type { Friends } from './friends';

type Camera = THREE.PerspectiveCamera;
/** How much of the way to go in `dt` seconds, for `lerp`. */
const share = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

function setFov(cam: Camera, fov: number) {
  cam.fov = fov;
  cam.updateProjectionMatrix();
}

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

  update(cam: Camera, skier: Skier, dt: number, time: number, beat: number) {
    const { speed, vel, crashed } = skier;
    const fast = clamp(speed / 34, 0, 1);
    const air = skier.grounded ? 0 : 1;
    const heading = (speed > 2 ? Math.atan2(vel.x, -vel.z) : skier.yaw) * 0.8;
    if (this.snap) {
      this.yaw = heading;
      this.distance = 5;
    }
    this.yaw = damp(this.yaw, heading, 4.2, dt);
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

  restart() {
    this.shot = 0;
    this.time = 0;
  }
  cut() {
    this.time = 0;
  }

  update(cam: Camera, friends: Friends, track: Track, dt: number) {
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
    const jump = track.jumps.find((j) => -eye.z > j.s - j.len - 6 && skier.s < j.s + 6);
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
      this.shot++;
      this.time = 0;
    }
  }
}

/** In the gear room: a portrait, leaving space for the panel. */
export function gearCamera(cam: Camera, at: THREE.Vector3, ground: Ground) {
  const wide = innerWidth > 760;
  cam.position.set(at.x + (wide ? 0.4 : 0), at.y + 1.32, at.z + 3.9);
  cam.position.y = Math.max(cam.position.y, ground(cam.position.x, -cam.position.z) + 0.6);
  setFov(cam, 40);
  cam.lookAt(at.x, at.y + 0.98, at.z);
  if (wide) {
    cam.rotateY(0.26);
  } else {
    cam.rotateX(-0.22);
  }
}

/** With the results: a slow circle around the cheering skier. */
export function resultCamera(cam: Camera, at: THREE.Vector3, time: number, ground: Ground) {
  const angle = time * 0.16;
  cam.position.set(at.x + Math.sin(angle) * 7, at.y + 2.4, at.z + Math.cos(angle) * 7);
  cam.position.y = Math.max(cam.position.y, ground(cam.position.x, -cam.position.z) + 1);
  setFov(cam, 44);
  cam.lookAt(at.x, at.y + 1.2, at.z);
  if (innerWidth > 900) {
    cam.rotateY(0.24);
  }
}
